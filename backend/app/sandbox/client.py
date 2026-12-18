"""Run Python for the Coder agent and for /run in the chat."""
from __future__ import annotations

import asyncio

import httpx

from app.core.config import settings
from app.sandbox import runner


class Sandbox:
    def __init__(self, url: str = "", timeout: int = 20, enabled: bool = True) -> None:
        self.url = url.rstrip("/")
        self.timeout = timeout
        self.enabled = enabled

    @property
    def mode(self) -> str:
        if not self.enabled:
            return "disabled"
        return "container" if self.url else "local"

    async def healthy(self) -> bool:
        if self.mode != "container":
            return self.enabled
        try:
            async with httpx.AsyncClient(timeout=3) as c:
                return (await c.get(f"{self.url}/health")).status_code == 200
        except httpx.HTTPError:
            return False

    async def run(self, code: str) -> dict:
        if not self.enabled:
            return {"stdout": "", "stderr": "Code execution is turned off on this server.", "exit_code": 1, "duration_ms": 0, "timed_out": False}
        if self.mode == "local":
            return await asyncio.to_thread(runner.execute, code, self.timeout)
        try:
            async with httpx.AsyncClient(timeout=self.timeout + 10) as c:
                r = await c.post(f"{self.url}/run", json={"code": code, "timeout": self.timeout})
                r.raise_for_status()
                return r.json()
        except httpx.HTTPError as e:
            return {"stdout": "", "stderr": f"The sandbox could not be reached: {e}", "exit_code": 1, "duration_ms": 0, "timed_out": False}


def default_sandbox() -> Sandbox:
    return Sandbox(settings.SANDBOX_URL, settings.SANDBOX_TIMEOUT_SECONDS, settings.SANDBOX_ENABLED)
