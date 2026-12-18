"""Run untrusted Python with time, memory, process and output limits.

Standard library only. Used two ways:

* inside the sandbox container (infrastructure/docker/Dockerfile.sandbox), as a
  small HTTP service:  python runner.py --serve 8080
* by the backend directly when no SANDBOX_URL is set (local development).

The container adds the real isolation: no network, read-only filesystem,
an unprivileged user, and CPU/memory/process caps from docker-compose.
Each run also gets its own temporary directory and a fresh interpreter.
"""
from __future__ import annotations

import json
import os
import resource
import subprocess
import sys
import tempfile
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MAX_CODE_BYTES = 100_000
MAX_OUTPUT_BYTES = 64_000
DEFAULT_TIMEOUT = 20
MEMORY_MB = int(os.environ.get("SANDBOX_MEMORY_MB", "512"))


def _limit_resources(timeout: int) -> None:
    """Runs in the child process before Python starts."""
    resource.setrlimit(resource.RLIMIT_CPU, (timeout, timeout + 1))
    mem = MEMORY_MB * 1024 * 1024
    try:
        resource.setrlimit(resource.RLIMIT_AS, (mem, mem))
    except (ValueError, OSError):
        pass
    resource.setrlimit(resource.RLIMIT_FSIZE, (10 * 1024 * 1024, 10 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.setsid()


def _clip(data: bytes) -> str:
    text = data[:MAX_OUTPUT_BYTES].decode("utf-8", errors="replace")
    if len(data) > MAX_OUTPUT_BYTES:
        text += f"\n… output truncated ({len(data):,} bytes)"
    return text


def execute(code: str, timeout: int = DEFAULT_TIMEOUT) -> dict:
    """Run `code` in a fresh interpreter and return stdout, stderr and the exit code."""
    if len(code.encode("utf-8")) > MAX_CODE_BYTES:
        return {"stdout": "", "stderr": "Code is too long (limit 100 KB).", "exit_code": 1, "duration_ms": 0, "timed_out": False}
    timeout = max(1, min(int(timeout), 120))
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="run-") as workdir:
        env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": workdir, "TMPDIR": workdir, "PYTHONIOENCODING": "utf-8", "MPLBACKEND": "Agg"}
        proc = subprocess.Popen(
            [sys.executable, "-I", "-c", code],
            cwd=workdir,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            preexec_fn=lambda: _limit_resources(timeout),
        )
        try:
            out, err = proc.communicate(timeout=timeout)
            code_ = proc.returncode
            timed_out = False
        except subprocess.TimeoutExpired:
            # Kill the whole process group, including anything the code started.
            try:
                os.killpg(proc.pid, 9)
            except ProcessLookupError:
                pass
            out, err = proc.communicate()
            err += f"\nStopped: the code ran longer than {timeout} seconds.".encode()
            code_, timed_out = 124, True
    if code_ in (-9, -24) and not timed_out:  # killed by the CPU limit
        err += f"\nStopped: the code used more than {timeout} seconds of CPU.".encode()
        timed_out = True
    return {
        "stdout": _clip(out),
        "stderr": _clip(err),
        "exit_code": code_,
        "duration_ms": round((time.monotonic() - started) * 1000),
        "timed_out": timed_out,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "nexus-sandbox"

    def log_message(self, fmt, *args):  # keep container logs short
        sys.stderr.write("sandbox: " + (fmt % args) + "\n")

    def _send(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            return self._send(200, {"status": "ok", "python": sys.version.split()[0]})
        self._send(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/run":
            return self._send(404, {"error": "not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_CODE_BYTES * 2:
            return self._send(413, {"error": "request too large"})
        try:
            req = json.loads(self.rfile.read(length) or b"{}")
            code = str(req["code"])
        except (ValueError, KeyError):
            return self._send(400, {"error": "send JSON {\"code\": \"...\"}"})
        self._send(200, execute(code, int(req.get("timeout", DEFAULT_TIMEOUT))))


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "--serve":
        port = int(sys.argv[2])
        print(f"sandbox listening on :{port}", flush=True)
        ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
    else:
        print(json.dumps(execute(sys.stdin.read())))
