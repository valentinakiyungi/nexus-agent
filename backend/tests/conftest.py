import asyncio
import os

os.environ["REDIS_URL"] = ""  # in-memory store for most tests
os.environ["GEMINI_API_KEY"] = ""
os.environ["SANDBOX_URL"] = ""
os.environ["ALLOWED_ORIGINS"] = "http://localhost:3000"

import pytest
from fastapi.testclient import TestClient

from app.crew.llm import CodeDraft, CrewLLM, Plan, PlanStep
from app.main import app


class FakeLLM(CrewLLM):
    """Plans a research step and a coding step; the first script fails, the second works."""

    name = "fake"

    def __init__(self, slow: bool = False):
        self.slow = slow
        self.code_calls = 0

    async def plan(self, goal, context, max_steps):
        return Plan(steps=[PlanStep(agent="researcher", task="Explain compound interest"),
                           PlanStep(agent="coder", task="Compute 1000 at 5% for 10 years")])

    async def research(self, task, goal, notes, on_token):
        words = ["Compound ", "interest ", "grows ", "on ", "itself."]
        for w in words * (40 if self.slow else 1):
            await on_token(w)
            if self.slow:
                await asyncio.sleep(0.05)
        return "".join(words)

    async def write_code(self, task, goal, notes, previous):
        self.code_calls += 1
        if previous is None:
            return CodeDraft(code="print(1000 * 1.05 ** 10", explanation="first try (broken)")
        assert "SyntaxError" in previous
        return CodeDraft(code="print(round(1000 * 1.05 ** 10, 2))", explanation="fixed")

    async def review(self, goal, notes, context, on_token):
        assert "1628.89" in notes
        await on_token("After 10 years you have ")
        await on_token("1628.89.")
        return "After 10 years you have 1628.89."


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


@pytest.fixture()
def with_llm(client):
    def install(llm):
        app.state.llm = llm
        app.state.service.llm = llm
        return llm
    yield install
    app.state.llm = None
    app.state.service.llm = None


def receive_until(ws, kind, limit=400):
    """Read events until one of `kind` arrives; return (event, everything seen)."""
    seen = []
    for _ in range(limit):
        ev = ws.receive_json()
        seen.append(ev)
        if ev["type"] == kind:
            return ev, seen
    raise AssertionError(f"never got {kind}; saw {[e['type'] for e in seen]}")


def receive_message(ws, predicate, limit=400):
    for _ in range(limit):
        ev = ws.receive_json()
        if ev["type"] == "message" and predicate(ev["message"]):
            return ev["message"]
    raise AssertionError("message never arrived")
