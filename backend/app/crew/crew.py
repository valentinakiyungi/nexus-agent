"""The crew: Planner -> Researcher / Coder steps -> Reviewer.

Every stage reports progress through `emit`, which the workspace broadcasts
to everyone connected, so people watch the agents work in real time.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Awaitable, Callable

from app.crew.llm import CrewLLM, LLMError, Plan, PlanStep
from app.sandbox.client import Sandbox

Emit = Callable[[dict], Awaitable[None]]
StopCheck = Callable[[], Awaitable[bool]]

AGENTS = {
    "planner": "Planner",
    "researcher": "Researcher",
    "coder": "Coder",
    "reviewer": "Reviewer",
}


class Stopped(Exception):
    pass


@dataclass
class StepResult:
    n: int
    agent: str
    task: str
    output: str = ""
    code: str | None = None
    result: dict | None = None
    attempts: int = 0
    ok: bool = True

    def as_note(self) -> str:
        head = f"Step {self.n} ({AGENTS[self.agent]}): {self.task}"
        if self.agent == "coder":
            body = f"Script output:\n{self.output or '(no output)'}"
            if not self.ok:
                body = f"The script failed:\n{self.output}"
            return f"{head}\n{body}"
        return f"{head}\n{self.output}"

    def to_dict(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if v is not None}


@dataclass
class CrewResult:
    answer: str
    plan: list[dict]
    steps: list[StepResult] = field(default_factory=list)
    duration_ms: int = 0


class TokenBuffer:
    """Batch streamed text so clients get a few events per second, not one per token."""

    def __init__(self, emit: Emit, base: dict, stopped: StopCheck) -> None:
        self.emit, self.base, self.stopped = emit, base, stopped
        self.buf: list[str] = []
        self.last = time.monotonic()
        self.checks = 0

    async def add(self, text: str) -> None:
        self.buf.append(text)
        if time.monotonic() - self.last > 0.08 or sum(map(len, self.buf)) > 160:
            await self.flush()
        self.checks += 1
        if self.checks % 5 == 0 and await self.stopped():
            raise Stopped()

    async def flush(self) -> None:
        if self.buf:
            await self.emit({**self.base, "type": "token", "text": "".join(self.buf)})
            self.buf = []
        self.last = time.monotonic()


def _clip(text: str, limit: int = 4000) -> str:
    return text if len(text) <= limit else text[:limit] + "\n… (truncated)"


async def run_crew(
    goal: str,
    context: str,
    llm: CrewLLM,
    sandbox: Sandbox,
    emit: Emit,
    stopped: StopCheck,
    max_steps: int = 5,
    max_code_attempts: int = 3,
) -> CrewResult:
    started = time.monotonic()

    async def check() -> None:
        if await stopped():
            raise Stopped()

    # 1. Plan
    await emit({"type": "agent_status", "agent": "planner", "status": "working"})
    try:
        plan = await llm.plan(goal, context, max_steps)
        if not plan.steps:
            raise LLMError("empty plan")
    except LLMError:
        plan = Plan(steps=[PlanStep(agent="researcher", task=goal)])
    steps = [{"n": i + 1, "agent": s.agent, "task": s.task} for i, s in enumerate(plan.steps)]
    await emit({"type": "plan", "steps": steps})
    await emit({"type": "agent_status", "agent": "planner", "status": "done"})

    # 2. Work through the steps
    results: list[StepResult] = []
    for s in steps:
        await check()
        notes = "\n\n".join(r.as_note() for r in results)
        step = StepResult(n=s["n"], agent=s["agent"], task=s["task"])
        await emit({"type": "agent_status", "agent": step.agent, "status": "working", "step": step.n})

        if step.agent == "researcher":
            buf = TokenBuffer(emit, {"agent": "researcher", "step": step.n}, stopped)
            step.output = await llm.research(step.task, goal, notes, buf.add)
            await buf.flush()
        else:
            previous = None
            for attempt in range(1, max_code_attempts + 1):
                await check()
                draft = await llm.write_code(step.task, goal, notes, previous)
                step.code, step.attempts = draft.code, attempt
                await emit({"type": "code", "step": step.n, "attempt": attempt, "code": draft.code, "explanation": draft.explanation})
                result = await sandbox.run(draft.code)
                step.result = result
                await emit({"type": "code_result", "step": step.n, "attempt": attempt, **result})
                step.ok = result["exit_code"] == 0
                step.output = _clip(result["stdout"] if step.ok else (result["stderr"] or result["stdout"]))
                if step.ok:
                    break
                previous = f"Code:\n{draft.code}\n\nError:\n{_clip(result['stderr'], 2000)}"

        results.append(step)
        await emit({"type": "step_done", "step": step.n, "agent": step.agent, "ok": step.ok, "output": step.output})
        await emit({"type": "agent_status", "agent": step.agent, "status": "done" if step.ok else "error", "step": step.n})

    # 3. Review
    await check()
    await emit({"type": "agent_status", "agent": "reviewer", "status": "working"})
    notes = "\n\n".join(r.as_note() for r in results)
    buf = TokenBuffer(emit, {"agent": "reviewer", "step": 0}, stopped)
    answer = await llm.review(goal, notes, context, buf.add)
    await buf.flush()
    await emit({"type": "agent_status", "agent": "reviewer", "status": "done"})

    return CrewResult(answer=answer.strip(), plan=steps, steps=results, duration_ms=round((time.monotonic() - started) * 1000))
