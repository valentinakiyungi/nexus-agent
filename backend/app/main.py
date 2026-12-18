import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import workspaces, ws
from app.core.config import settings
from app.core.store import connect_store
from app.crew.llm import GeminiLLM
from app.sandbox.client import default_sandbox
from app.services.workspace import WorkspaceService

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("nexus")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.store = await connect_store(settings.REDIS_URL)
    if app.state.store.kind == "memory":
        log.warning("Redis not reachable at %s; using in-memory state (single process, lost on restart)", settings.REDIS_URL)
    app.state.sandbox = default_sandbox()
    app.state.llm = (
        GeminiLLM(settings.GEMINI_API_KEY, settings.gemini_models, settings.RESEARCH_WITH_SEARCH)
        if settings.GEMINI_API_KEY.strip()
        else None
    )
    if app.state.llm is None:
        log.warning("GEMINI_API_KEY is not set: the crew is off; chat and /run still work")
    app.state.service = WorkspaceService(app.state.store, app.state.sandbox, app.state.llm)
    yield
    for task in list(app.state.service.tasks):
        task.cancel()
    await app.state.store.close()


app = FastAPI(
    title="NexusAgent API",
    description="Real-Time Collaborative Multi-Agent Workspace API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(workspaces.router, prefix=settings.API_V1_STR)
app.include_router(ws.router)


@app.get("/")
async def root():
    return {"message": "Welcome to NexusAgent API", "status": "active", "docs": "/docs"}


@app.get("/health")
async def health_check():
    s = app.state
    return {
        "status": "healthy",
        "store": {"kind": s.store.kind, "ok": await s.store.ping()},
        "gemini": s.llm is not None,
        "sandbox": {"mode": s.sandbox.mode, "ok": await s.sandbox.healthy()},
    }
