"""The language model behind the crew.

`CrewLLM` is the interface the crew uses; `GeminiLLM` implements it with the
google-genai SDK (structured JSON for plans and code, streaming text for
research and the final answer, optional Google Search grounding for research).
Tests use a fake implementation.
"""
from __future__ import annotations

import asyncio
from typing import Awaitable, Callable, Literal

from pydantic import BaseModel, Field, ValidationError

from app.crew import prompts

OnToken = Callable[[str], Awaitable[None]]


class PlanStep(BaseModel):
    agent: Literal["researcher", "coder"]
    task: str = Field(min_length=1)


class Plan(BaseModel):
    steps: list[PlanStep]


class CodeDraft(BaseModel):
    code: str
    explanation: str = ""


class LLMError(RuntimeError):
    pass


class CrewLLM:
    name = "base"

    async def plan(self, goal: str, context: str, max_steps: int) -> Plan: ...
    async def research(self, task: str, goal: str, notes: str, on_token: OnToken) -> str: ...
    async def write_code(self, task: str, goal: str, notes: str, previous: str | None) -> CodeDraft: ...
    async def review(self, goal: str, notes: str, context: str, on_token: OnToken) -> str: ...


BUSY = {429, 500, 502, 503, 504}


class GeminiLLM(CrewLLM):
    def __init__(self, api_key: str, models: list[str], search: bool = True) -> None:
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.models = models
        self.search = search
        self.name = f"gemini:{models[0]}"

    async def _json(self, prompt: str, schema: type[BaseModel]) -> BaseModel:
        from google.genai import errors, types

        last = "no response"
        for model in self.models:
            for attempt in range(3):
                try:
                    resp = await self.client.aio.models.generate_content(
                        model=model,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            response_mime_type="application/json", response_schema=schema, temperature=0.2
                        ),
                    )
                    return schema.model_validate_json(resp.text or "")
                except errors.APIError as e:
                    last = f"{model}: {e.code} {e.message}"
                    if e.code in BUSY:
                        await asyncio.sleep(2 ** (attempt + 1))
                        continue
                    break
                except (ValidationError, ValueError) as e:
                    last = f"{model}: unreadable answer ({e})"
                except Exception as e:  # noqa: BLE001 - network errors, timeouts
                    last = f"{model}: {type(e).__name__}: {e}"
                    break
        raise LLMError(f"Gemini didn't answer: {last}")

    async def _stream(self, prompt: str, on_token: OnToken, search: bool = False) -> str:
        from google.genai import errors, types

        last = "no response"
        for model in self.models:
            tool_options = [True, False] if search else [False]
            for use_search in tool_options:
                config = types.GenerateContentConfig(
                    temperature=0.4,
                    tools=[types.Tool(google_search=types.GoogleSearch())] if use_search else None,
                )
                parts: list[str] = []
                chunk = None
                try:
                    stream = await self.client.aio.models.generate_content_stream(model=model, contents=prompt, config=config)
                    async for chunk in stream:
                        text = chunk.text or ""
                        if text:
                            parts.append(text)
                            await on_token(text)
                    sources = _grounding_sources(chunk) if use_search else []
                    out = "".join(parts)
                    if sources:
                        tail = "\n\nSources: " + ", ".join(f"[{t}]({u})" for t, u in sources)
                        await on_token(tail)
                        out += tail
                    return out
                except errors.APIError as e:
                    last = f"{model}: {e.code} {e.message}"
                    if parts:  # failed mid-answer: keep what we have
                        return "".join(parts)
                    if e.code in BUSY:
                        await asyncio.sleep(2)
                        break  # next model
                    continue  # retry without search, then next model
                except Exception as e:  # noqa: BLE001 - network errors, timeouts
                    last = f"{model}: {type(e).__name__}: {e}"
                    if parts:
                        return "".join(parts)
                    break
        raise LLMError(f"Gemini didn't answer: {last}")

    async def plan(self, goal: str, context: str, max_steps: int) -> Plan:
        plan = await self._json(prompts.planner(goal, context, max_steps), Plan)
        return Plan(steps=plan.steps[:max_steps])

    async def research(self, task: str, goal: str, notes: str, on_token: OnToken) -> str:
        return await self._stream(prompts.researcher(task, goal, notes), on_token, search=self.search)

    async def write_code(self, task: str, goal: str, notes: str, previous: str | None) -> CodeDraft:
        return await self._json(prompts.coder(task, goal, notes, previous), CodeDraft)

    async def review(self, goal: str, notes: str, context: str, on_token: OnToken) -> str:
        return await self._stream(prompts.reviewer(goal, notes, context), on_token)


def _grounding_sources(chunk) -> list[tuple[str, str]]:
    """Web sources Gemini used, from the last streamed chunk."""
    out: list[tuple[str, str]] = []
    try:
        meta = chunk.candidates[0].grounding_metadata
        for c in (meta.grounding_chunks or [])[:5]:
            if c.web and c.web.uri:
                out.append(((c.web.title or c.web.uri).strip(), c.web.uri))
    except (AttributeError, IndexError, TypeError):
        pass
    return out
