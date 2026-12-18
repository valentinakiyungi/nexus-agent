from app.sandbox.runner import execute


def test_runs_code_and_reports_errors():
    assert execute("print(6 * 7)")["stdout"] == "42\n"
    r = execute("raise ValueError('boom')")
    assert r["exit_code"] == 1 and "ValueError: boom" in r["stderr"]


def test_limits():
    r = execute("while True: pass", timeout=2)
    assert r["timed_out"] and r["exit_code"] == 124
    r = execute("x = bytearray(3 * 1024 ** 3)")
    assert r["exit_code"] != 0 and "MemoryError" in r["stderr"]
    r = execute("print('x' * 200_000)")
    assert "truncated" in r["stdout"]
    assert "too long" in execute("#" * 200_000)["stderr"]
