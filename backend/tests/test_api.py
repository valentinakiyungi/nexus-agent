from tests.conftest import FakeLLM, receive_message, receive_until


def new_ws(client, name="Launch plan"):
    r = client.post("/api/v1/workspaces", json={"name": name})
    assert r.status_code == 201
    return r.json()["id"]


def test_health_and_config(client):
    h = client.get("/health").json()
    assert h["status"] == "healthy"
    assert h["store"] == {"kind": "memory", "ok": True}
    assert h["sandbox"]["mode"] == "local"
    assert client.get("/api/v1/config").json()["gemini"] is False


def test_workspaces(client):
    ws = new_ws(client, "  Q3   planning ")
    got = client.get(f"/api/v1/workspaces/{ws}").json()
    assert got["workspace"]["name"] == "Q3 planning"
    assert got["messages"] == []
    assert client.get("/api/v1/workspaces/nope").status_code == 404
    assert client.post("/api/v1/workspaces", json={}).json()["name"] == "Untitled workspace"


def test_unknown_workspace_and_foreign_origin_are_refused(client):
    import pytest
    from starlette.websockets import WebSocketDisconnect

    # The socket is accepted, then closed with a code the page can explain (no data first).
    with client.websocket_connect("/ws/workspaces/nope") as sock:
        with pytest.raises(WebSocketDisconnect) as e:
            sock.receive_json()
    assert e.value.code == 4404
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}", headers={"origin": "https://evil.example"}) as sock:
        with pytest.raises(WebSocketDisconnect) as e:
            sock.receive_json()
    assert e.value.code == 4403


def test_two_people_chat_live(client):
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}?name=Ada") as a:
        snap = a.receive_json()
        assert snap["type"] == "snapshot" and snap["you"]["name"] == "Ada"
        with client.websocket_connect(f"/ws/workspaces/{ws}?name=Grace") as b:
            snap_b = b.receive_json()
            assert {m["name"] for m in snap_b["members"]} == {"Ada", "Grace"}
            joined, _ = receive_until(a, "member_joined")
            if joined["member"]["name"] == "Ada":  # Ada first hears her own arrival
                joined, _ = receive_until(a, "member_joined")
            assert joined["member"]["name"] == "Grace"

            a.send_json({"type": "message", "text": "Hi Grace"})
            msg = receive_message(b, lambda m: m["text"] == "Hi Grace")
            assert msg["author"]["name"] == "Ada" and msg["author"]["kind"] == "human"

            b.send_json({"type": "typing"})
            typing, _ = receive_until(a, "typing")
            assert typing["member"]["name"] == "Grace"
        left, _ = receive_until(a, "member_left")
        assert left["member"]["name"] == "Grace"

    # history persists for people who join later
    history = client.get(f"/api/v1/workspaces/{ws}").json()["messages"]
    assert [m["text"] for m in history] == ["Hi Grace"]


def test_run_code_without_gemini(client):
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}?name=Ada") as a:
        a.receive_json()
        a.send_json({"type": "message", "text": "/run\n```python\nprint(sum(range(101)))\n```"})
        out = receive_message(a, lambda m: m["author"]["kind"] == "sandbox")
        assert out["result"]["stdout"].strip() == "5050"
        assert out["code"] == "print(sum(range(101)))"


def test_crew_needs_a_key(client):
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}?name=Ada") as a:
        a.receive_json()
        a.send_json({"type": "message", "text": "@crew how big is the moon"})
        note = receive_message(a, lambda m: m["author"]["kind"] == "system")
        assert "GEMINI_API_KEY" in note["text"]


def test_crew_run_streams_to_everyone(client, with_llm):
    llm = with_llm(FakeLLM())
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}?name=Ada") as a, \
            client.websocket_connect(f"/ws/workspaces/{ws}?name=Grace") as b:
        a.receive_json(), b.receive_json()
        a.send_json({"type": "message", "text": "What does $1000 become at 5% for 10 years?", "crew": True})
        done, seen = receive_until(b, "run_finished")
        types = [e["type"] for e in seen]
        for t in ["run_started", "plan", "agent_status", "token", "code", "code_result", "step_done"]:
            assert t in types, t
        results = [e for e in seen if e["type"] == "code_result"]
        assert results[0]["exit_code"] != 0 and results[1]["exit_code"] == 0  # the coder fixed its bug
        assert llm.code_calls == 2
        final = receive_message(b, lambda m: m["author"]["kind"] == "agent") if not any(
            e["type"] == "message" and e["message"]["author"]["kind"] == "agent" for e in seen) else next(
            e["message"] for e in seen if e["type"] == "message" and e["message"]["author"]["kind"] == "agent")
        assert final["author"]["name"] == "Reviewer"
        assert "1628.89" in final["text"]
        assert [s["agent"] for s in final["run"]["steps"]] == ["researcher", "coder"]
        assert final["run"]["steps"][1]["attempts"] == 2


def test_late_joiner_sees_the_run_in_progress_and_stop_works(client, with_llm):
    with_llm(FakeLLM(slow=True))
    ws = new_ws(client)
    with client.websocket_connect(f"/ws/workspaces/{ws}?name=Ada") as a:
        a.receive_json()
        a.send_json({"type": "message", "text": "@crew explain compound interest"})
        receive_until(a, "token")
        with client.websocket_connect(f"/ws/workspaces/{ws}?name=Late") as late:
            snap = late.receive_json()
            assert any(e["type"] == "plan" for e in snap["run_events"])
            # a second run is refused while one is going
            late.send_json({"type": "message", "text": "@crew something else"})
            busy = receive_message(late, lambda m: m["author"]["kind"] == "system")
            assert "already working" in busy["text"]
            late.send_json({"type": "stop"})
            receive_until(a, "run_stopped")
            note = receive_message(a, lambda m: m["author"]["kind"] == "system" and "stopped" in m["text"])
            assert note
