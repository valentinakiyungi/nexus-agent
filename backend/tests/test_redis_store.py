"""Runs against a real Redis when REDIS_TEST_URL is set (CI and docker compose)."""
import asyncio
import os

import pytest

from app.core.store import RedisStore

URL = os.environ.get("REDIS_TEST_URL")
pytestmark = pytest.mark.skipif(not URL, reason="set REDIS_TEST_URL to run Redis tests")


async def test_redis_store_round_trip():
    store = RedisStore(URL)
    assert await store.ping()
    ws = await store.create_workspace("Redis test")
    assert (await store.get_workspace(ws["id"]))["name"] == "Redis test"

    await store.add_message(ws["id"], {"id": "1", "text": "hello"})
    assert [m["text"] for m in await store.messages(ws["id"])] == ["hello"]

    await store.set_member(ws["id"], "c1", {"id": "c1", "name": "Ada"})
    assert [m["name"] for m in await store.members(ws["id"])] == ["Ada"]
    await store.remove_member(ws["id"], "c1")
    assert await store.members(ws["id"]) == []

    assert await store.try_start_run(ws["id"], "r1")
    assert not await store.try_start_run(ws["id"], "r2")
    await store.request_stop(ws["id"], "r1")
    assert await store.stop_requested(ws["id"], "r1")
    await store.end_run(ws["id"], "r1")
    assert await store.active_run(ws["id"]) is None

    received = []

    async def listen():
        async for ev in store.subscribe(ws["id"]):
            received.append(ev)
            return

    task = asyncio.create_task(listen())
    await asyncio.sleep(0.2)
    await store.publish(ws["id"], {"type": "ping"})
    await asyncio.wait_for(task, 3)
    assert received == [{"type": "ping"}]
    await store.close()
