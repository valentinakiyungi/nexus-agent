"""Workspace state and live events.

`RedisStore` keeps state in Redis and fans events out with Redis pub/sub, so
several backend processes can serve the same workspace. `MemoryStore` does the
same inside one process; it is used for tests and when Redis is unreachable.
"""
from __future__ import annotations

import asyncio
import json
import secrets
import time
from collections import defaultdict
from typing import Any, AsyncIterator

MAX_MESSAGES = 500
MAX_RUN_EVENTS = 2000
RUN_TTL_SECONDS = 15 * 60


def new_id(n: int = 9) -> str:
    """Unguessable id: knowing a workspace's link is what gives access to it."""
    return secrets.token_urlsafe(n).replace("-", "x").replace("_", "y")


def now() -> float:
    return time.time()


class Store:
    kind = "base"

    async def ping(self) -> bool: ...
    async def close(self) -> None: ...

    async def create_workspace(self, name: str) -> dict: ...
    async def get_workspace(self, ws: str) -> dict | None: ...
    async def add_message(self, ws: str, message: dict) -> None: ...
    async def messages(self, ws: str, limit: int = 200) -> list[dict]: ...

    async def set_member(self, ws: str, conn_id: str, member: dict) -> None: ...
    async def remove_member(self, ws: str, conn_id: str) -> None: ...
    async def members(self, ws: str) -> list[dict]: ...

    async def try_start_run(self, ws: str, run_id: str) -> bool: ...
    async def end_run(self, ws: str, run_id: str) -> None: ...
    async def active_run(self, ws: str) -> str | None: ...
    async def append_run_event(self, ws: str, event: dict) -> None: ...
    async def run_events(self, ws: str) -> list[dict]: ...
    async def request_stop(self, ws: str, run_id: str) -> None: ...
    async def stop_requested(self, ws: str, run_id: str) -> bool: ...
    async def count_run(self, ws: str) -> int: ...

    async def publish(self, ws: str, event: dict) -> None: ...
    def subscribe(self, ws: str) -> AsyncIterator[dict]: ...


class MemoryStore(Store):
    kind = "memory"

    def __init__(self) -> None:
        self._workspaces: dict[str, dict] = {}
        self._messages: dict[str, list[dict]] = defaultdict(list)
        self._members: dict[str, dict[str, dict]] = defaultdict(dict)
        self._active: dict[str, tuple[str, float]] = {}
        self._events: dict[str, list[dict]] = defaultdict(list)
        self._stops: set[tuple[str, str]] = set()
        self._runs: dict[str, list[float]] = defaultdict(list)
        self._subscribers: dict[str, set[asyncio.Queue]] = defaultdict(set)

    async def ping(self) -> bool:
        return True

    async def close(self) -> None:
        pass

    async def create_workspace(self, name: str) -> dict:
        ws = {"id": new_id(), "name": name, "created_at": now()}
        self._workspaces[ws["id"]] = ws
        return dict(ws)

    async def get_workspace(self, ws: str) -> dict | None:
        w = self._workspaces.get(ws)
        return dict(w) if w else None

    async def add_message(self, ws: str, message: dict) -> None:
        msgs = self._messages[ws]
        msgs.append(message)
        del msgs[:-MAX_MESSAGES]

    async def messages(self, ws: str, limit: int = 200) -> list[dict]:
        return list(self._messages[ws][-limit:])

    async def set_member(self, ws: str, conn_id: str, member: dict) -> None:
        self._members[ws][conn_id] = member

    async def remove_member(self, ws: str, conn_id: str) -> None:
        self._members[ws].pop(conn_id, None)

    async def members(self, ws: str) -> list[dict]:
        return list(self._members[ws].values())

    async def try_start_run(self, ws: str, run_id: str) -> bool:
        current = self._active.get(ws)
        if current and current[1] > now():
            return False
        self._active[ws] = (run_id, now() + RUN_TTL_SECONDS)
        self._events[ws] = []
        return True

    async def end_run(self, ws: str, run_id: str) -> None:
        if self._active.get(ws, ("", 0))[0] == run_id:
            self._active.pop(ws, None)
        self._stops.discard((ws, run_id))

    async def active_run(self, ws: str) -> str | None:
        current = self._active.get(ws)
        return current[0] if current and current[1] > now() else None

    async def append_run_event(self, ws: str, event: dict) -> None:
        ev = self._events[ws]
        ev.append(event)
        del ev[:-MAX_RUN_EVENTS]

    async def run_events(self, ws: str) -> list[dict]:
        return list(self._events[ws])

    async def request_stop(self, ws: str, run_id: str) -> None:
        self._stops.add((ws, run_id))

    async def stop_requested(self, ws: str, run_id: str) -> bool:
        return (ws, run_id) in self._stops

    async def count_run(self, ws: str) -> int:
        cutoff = now() - 3600
        runs = [t for t in self._runs[ws] if t > cutoff] + [now()]
        self._runs[ws] = runs
        return len(runs)

    async def publish(self, ws: str, event: dict) -> None:
        for q in list(self._subscribers[ws]):
            q.put_nowait(event)

    async def subscribe(self, ws: str) -> AsyncIterator[dict]:
        q: asyncio.Queue = asyncio.Queue()
        self._subscribers[ws].add(q)
        try:
            while True:
                yield await q.get()
        finally:
            self._subscribers[ws].discard(q)


class RedisStore(Store):
    kind = "redis"

    def __init__(self, url: str) -> None:
        import redis.asyncio as redis

        self.r = redis.from_url(url, decode_responses=True)

    async def ping(self) -> bool:
        try:
            return bool(await self.r.ping())
        except Exception:  # noqa: BLE001
            return False

    async def close(self) -> None:
        await self.r.aclose()

    @staticmethod
    def _k(ws: str, part: str = "") -> str:
        return f"nexus:ws:{ws}{':' + part if part else ''}"

    async def create_workspace(self, name: str) -> dict:
        ws = {"id": new_id(), "name": name, "created_at": now()}
        await self.r.set(self._k(ws["id"]), json.dumps(ws))
        return ws

    async def get_workspace(self, ws: str) -> dict | None:
        raw = await self.r.get(self._k(ws))
        return json.loads(raw) if raw else None

    async def add_message(self, ws: str, message: dict) -> None:
        key = self._k(ws, "messages")
        async with self.r.pipeline(transaction=True) as p:
            p.rpush(key, json.dumps(message))
            p.ltrim(key, -MAX_MESSAGES, -1)
            await p.execute()

    async def messages(self, ws: str, limit: int = 200) -> list[dict]:
        return [json.loads(m) for m in await self.r.lrange(self._k(ws, "messages"), -limit, -1)]

    async def set_member(self, ws: str, conn_id: str, member: dict) -> None:
        key = self._k(ws, "members")
        await self.r.hset(key, conn_id, json.dumps(member))
        await self.r.expire(key, 24 * 3600)

    async def remove_member(self, ws: str, conn_id: str) -> None:
        await self.r.hdel(self._k(ws, "members"), conn_id)

    async def members(self, ws: str) -> list[dict]:
        return [json.loads(m) for m in (await self.r.hgetall(self._k(ws, "members"))).values()]

    async def try_start_run(self, ws: str, run_id: str) -> bool:
        ok = await self.r.set(self._k(ws, "active"), run_id, nx=True, ex=RUN_TTL_SECONDS)
        if ok:
            await self.r.delete(self._k(ws, "events"))
        return bool(ok)

    async def end_run(self, ws: str, run_id: str) -> None:
        if await self.r.get(self._k(ws, "active")) == run_id:
            await self.r.delete(self._k(ws, "active"))
        await self.r.delete(self._k(ws, f"stop:{run_id}"))

    async def active_run(self, ws: str) -> str | None:
        return await self.r.get(self._k(ws, "active"))

    async def append_run_event(self, ws: str, event: dict) -> None:
        key = self._k(ws, "events")
        async with self.r.pipeline(transaction=True) as p:
            p.rpush(key, json.dumps(event))
            p.ltrim(key, -MAX_RUN_EVENTS, -1)
            p.expire(key, 24 * 3600)
            await p.execute()

    async def run_events(self, ws: str) -> list[dict]:
        return [json.loads(e) for e in await self.r.lrange(self._k(ws, "events"), 0, -1)]

    async def request_stop(self, ws: str, run_id: str) -> None:
        await self.r.set(self._k(ws, f"stop:{run_id}"), "1", ex=RUN_TTL_SECONDS)

    async def stop_requested(self, ws: str, run_id: str) -> bool:
        return bool(await self.r.exists(self._k(ws, f"stop:{run_id}")))

    async def count_run(self, ws: str) -> int:
        key = self._k(ws, f"runs:{int(now() // 3600)}")
        n = await self.r.incr(key)
        await self.r.expire(key, 3700)
        return int(n)

    async def publish(self, ws: str, event: dict) -> None:
        await self.r.publish(self._k(ws, "events-channel"), json.dumps(event))

    async def subscribe(self, ws: str) -> AsyncIterator[dict]:
        pubsub = self.r.pubsub()
        await pubsub.subscribe(self._k(ws, "events-channel"))
        try:
            async for msg in pubsub.listen():
                if msg.get("type") == "message":
                    yield json.loads(msg["data"])
        finally:
            await pubsub.unsubscribe()
            await pubsub.aclose()


async def connect_store(url: str) -> Store:
    """Redis if reachable, otherwise in-memory."""
    if url:
        store = RedisStore(url)
        for _ in range(5):
            if await store.ping():
                return store
            await asyncio.sleep(0.5)
        await store.close()
    return MemoryStore()


def dumps(obj: Any) -> str:
    return json.dumps(obj, ensure_ascii=False)
