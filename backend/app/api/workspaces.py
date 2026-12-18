from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

router = APIRouter()


class CreateWorkspace(BaseModel):
    name: str = Field(default="", max_length=60)


@router.post("/workspaces", status_code=201)
async def create_workspace(body: CreateWorkspace, request: Request):
    name = " ".join(body.name.split()) or "Untitled workspace"
    return await request.app.state.store.create_workspace(name)


@router.get("/workspaces/{ws}")
async def get_workspace(ws: str, request: Request):
    store = request.app.state.store
    workspace = await store.get_workspace(ws)
    if not workspace:
        raise HTTPException(404, "Workspace not found. Check the link.")
    return {
        "workspace": workspace,
        "messages": await store.messages(ws),
        "members": await store.members(ws),
        "active_run": await store.active_run(ws),
    }


@router.get("/config")
async def config(request: Request):
    s = request.app.state
    return {
        "gemini": s.llm is not None,
        "model": s.llm.name if s.llm else None,
        "sandbox": s.sandbox.mode,
        "store": s.store.kind,
    }
