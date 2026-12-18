"""Workspace actions shared by the WebSocket and REST endpoints."""
from __future__ import annotations

import asyncio
import hashlib
import logging
import re

from app.core.config import settings
from app.core.store import Store, new_id, now
from app.crew.crew import AGENTS, Stopped, run_crew
from app.crew.llm import CrewLLM, LLMError
from app.sandbox.client import Sandbox

log = logging.getLogger("nexus.workspace")

COLORS = ["#2563eb", "#db2777", "#059669", "#d97706", "#7c3aed", "#0891b2", "#dc2626", "#4d7c0f"]
CREW_PREFIX = re.compile(r"^\s*@crew\b[:,]?\s*", re.I)
RUN_PREFIX = re.compile(r"^\s*/run\b\s*", re.I)
FENCE = re.compile(r"^```(?:python|py)?\s*\n?|\n?```\s*$", re.I)


def make_member(conn_id: str, name: str) -> dict:
    name = re.sub(r"\s+", " ", (name or "").strip())[:40] or "Guest"
    color = COLORS[int(hashlib.sha1(name.lower().encode()).hexdigest(), 16) % len(COLORS)]
    return {"id": conn_id, "name": name, "color": color}


def human(member: dict) -> dict:
    return {"kind": "human", "name": member["name"], "member_id": member["id"], "color": member["color"]}


def agent(key: str) -> dict:
    return {"kind": "agent", "name": AGENTS[key], "agent": key}


SYSTEM = {"kind": "system", "name": "NexusAgent"}
SANDBOX = {"kind": "sandbox", "name": "Sandbox"}


class WorkspaceService:
    def __init__(self, store: Store, sandbox: Sandbox, llm: CrewLLM | None) -> None:
        self.store = store
        self.sandbox = sandbox
        self.llm = llm
        self.tasks: set[asyncio.Task] = set()

    # ---------- messages ----------

    async def post(self, ws: str, author: dict, text: str, **extra) -> dict:
        msg = {"id": new_id(6), "author": author, "text": text, "created_at": now(), **extra}
        await self.store.add_message(ws, msg)
        await self.store.publish(ws, {"type": "message", "message": msg})
        return msg

    async def system(self, ws: str, text: str) -> dict:
        return await self.post(ws, SYSTEM, text)

    async def context(self, ws: str, limit: int = 12) -> str:
        lines = []
        for m in (await self.store.messages(ws, limit)):
            if m["author"]["kind"] in ("human", "agent") and m.get("text"):
                text = m["text"] if len(m["text"]) < 600 else m["text"][:600] + "…"
                lines.append(f"{m['author']['name']}: {text}")
        return "\n".join(lines)

    async def handle_text(self, ws: str, member: dict, text: str, crew: bool = False) -> None:
        text = text.strip()[:8000]
        if not text:
            return
        if RUN_PREFIX.match(text):
            code = FENCE.sub("", RUN_PREFIX.sub("", text, count=1).strip()).strip()
            await self.post(ws, human(member), text)
            await self.run_code(ws, member, code)
            return
        await self.post(ws, human(member), text)
        if crew or CREW_PREFIX.match(text):
            await self.start_run(ws, member, CREW_PREFIX.sub("", text, count=1).strip())

    # ---------- code ----------

    async def run_code(self, ws: str, member: dict, code: str) -> None:
        if not code:
            await self.system(ws, "Add some Python after /run, e.g. `/run print(2 ** 10)`.")
            return
        result = await self.sandbox.run(code)
        await self.post(ws, SANDBOX, "", code=code, result=result, requested_by=member["name"])

    # ---------- crew runs ----------

    async def start_run(self, ws: str, member: dict, goal: str) -> str | None:
        if not goal:
            await self.system(ws, "Tell the crew what to do, e.g. “@crew compare the populations of Kenya and Uganda”.")
            return None
        if self.llm is None:
            await self.system(
                ws,
                "The crew needs a Gemini API key, and this server doesn't have one yet. Add GEMINI_API_KEY to "
                "backend/.env (free at aistudio.google.com) and restart. Meanwhile you can chat and run Python with /run.",
            )
            return None
        if await self.store.count_run(ws) > settings.RUNS_PER_HOUR_PER_WORKSPACE:
            await self.system(ws, "This workspace has reached its hourly limit for crew runs. Try again later.")
            return None
        run_id = new_id(6)
        if not await self.store.try_start_run(ws, run_id):
            await self.system(ws, "The crew is already working on something here. Wait for it to finish, or stop it first.")
            return None
        task = asyncio.create_task(self._run(ws, run_id, goal, member))
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)
        return run_id

    async def stop_run(self, ws: str, member: dict) -> None:
        run_id = await self.store.active_run(ws)
        if run_id:
            await self.store.request_stop(ws, run_id)
            await self.store.publish(ws, {"type": "stopping", "run_id": run_id, "by": member["name"]})

    async def _run(self, ws: str, run_id: str, goal: str, member: dict) -> None:
        async def emit(event: dict) -> None:
            event = {**event, "run_id": run_id, "ts": now()}
            await self.store.append_run_event(ws, event)
            await self.store.publish(ws, event)

        async def stopped() -> bool:
            return await self.store.stop_requested(ws, run_id)

        run_info = {"id": run_id, "goal": goal, "started_by": member["name"], "created_at": now()}
        await emit({"type": "run_started", "run": run_info})
        try:
            context = await self.context(ws)
            result = await run_crew(
                goal, context, self.llm, self.sandbox, emit, stopped,
                max_steps=settings.MAX_PLAN_STEPS, max_code_attempts=settings.MAX_CODE_ATTEMPTS,
            )
            await self.post(
                ws, agent("reviewer"), result.answer,
                run={**run_info, "plan": result.plan, "steps": [s.to_dict() for s in result.steps], "duration_ms": result.duration_ms, "status": "done"},
            )
            await emit({"type": "run_finished", "duration_ms": result.duration_ms})
        except Stopped:
            await emit({"type": "run_stopped"})
            await self.system(ws, "The crew stopped before finishing.")
        except LLMError as e:
            await emit({"type": "run_failed", "error": str(e)})
            await self.system(ws, f"The crew couldn't finish: {e}")
        except Exception as e:  # noqa: BLE001 - report every failure to the room
            log.exception("crew run failed")
            await emit({"type": "run_failed", "error": "unexpected error"})
            await self.system(ws, f"The crew hit an unexpected error ({type(e).__name__}).")
        finally:
            await self.store.end_run(ws, run_id)
