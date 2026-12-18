"""Real-time workspace connection.

Client -> server:
  {"type": "message", "text": "...", "crew": false}   (text starting "@crew" also asks the crew,
                                                       "/run <code>" runs Python)
  {"type": "stop"}                                     stop the crew
  {"type": "typing"}

Server -> client: a "snapshot" first, then every workspace event as it happens
("message", "member_joined", "member_left", "typing", "run_started", "plan",
"agent_status", "token", "code", "code_result", "step_done", "run_finished",
"run_failed", "run_stopped", "stopping").
"""
import asyncio
import contextlib
import json

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.core.config import settings
from app.core.store import new_id
from app.services.workspace import make_member

router = APIRouter()


def origin_allowed(origin: str | None) -> bool:
    allowed = settings.allowed_origins
    return origin is None or "*" in allowed or origin in allowed


@router.websocket("/ws/workspaces/{ws}")
async def workspace_socket(websocket: WebSocket, ws: str, name: str = "Guest"):
    state = websocket.app.state
    store, service = state.store, state.service
    # Accept before refusing: a socket closed during the handshake reaches browsers as a bare
    # 1006 with no code, so the page couldn't tell "wrong link" from "server down". Nothing is
    # sent before the close, so a foreign origin still learns nothing.
    await websocket.accept()
    if not origin_allowed(websocket.headers.get("origin")):
        await websocket.close(code=4403, reason="Origin not allowed")
        return
    workspace = await store.get_workspace(ws)
    if not workspace:
        await websocket.close(code=4404, reason="Workspace not found")
        return

    member = make_member(new_id(6), name)
    await store.set_member(ws, member["id"], member)
    subscription = store.subscribe(ws)
    events: asyncio.Queue = asyncio.Queue()

    async def pump() -> None:
        async for event in subscription:
            await events.put(event)

    pump_task = asyncio.create_task(pump())
    await asyncio.sleep(0)  # let the subscription register before we announce ourselves

    active = await store.active_run(ws)
    await websocket.send_json({
        "type": "snapshot",
        "you": member,
        "workspace": workspace,
        "messages": await store.messages(ws),
        "members": await store.members(ws),
        "run_events": await store.run_events(ws) if active else [],
        "config": {"gemini": service.llm is not None, "sandbox": service.sandbox.mode},
    })
    await store.publish(ws, {"type": "member_joined", "member": member})

    async def sender() -> None:
        while True:
            event = await events.get()
            await websocket.send_json(event)

    async def receiver() -> None:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except ValueError:
                continue
            kind = data.get("type")
            if kind == "message" and isinstance(data.get("text"), str):
                await service.handle_text(ws, member, data["text"], crew=bool(data.get("crew")))
            elif kind == "stop":
                await service.stop_run(ws, member)
            elif kind == "typing":
                await store.publish(ws, {"type": "typing", "member": member})

    send_task = asyncio.create_task(sender())
    try:
        await receiver()
    except WebSocketDisconnect:
        pass
    finally:
        send_task.cancel()
        pump_task.cancel()
        for t in (send_task, pump_task):
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await t
        await store.remove_member(ws, member["id"])
        await store.publish(ws, {"type": "member_left", "member": member})
