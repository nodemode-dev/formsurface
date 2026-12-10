import asyncio
import json
import os
import stat
import threading
import time
import urllib.error
import urllib.request

import pytest
from websockets.asyncio.client import connect

from conftest import WS_PATH, window_headers

AGENT = "x-formsurface-agent-key"


def agent_headers():
    from app import outside_agents

    return {outside_agents.HEADER: outside_agents.KEY}


def test_the_service_writes_a_private_agent_key_that_is_not_the_window_key(client):
    from app import outside_agents, window_key

    path = outside_agents.key_path()
    assert path.read_text(encoding="utf-8") == outside_agents.KEY
    assert outside_agents.KEY != window_key.KEY
    if os.name != "nt":
        assert stat.S_IMODE(path.stat().st_mode) == 0o600


@pytest.mark.parametrize("headers", [{}, {AGENT: "w" * 43}, {"x-formsurface-window-key": "w" * 43}])
def test_the_relay_refuses_a_caller_without_the_agent_key(bare, headers):
    r = bare.post("/api/agent", json={"command": "save_project", "args": {}}, headers=headers)
    assert r.status_code == 401


def test_the_agent_key_opens_no_window_route(bare):
    assert bare.post("/api/commands/prefs.get", json={}, headers=agent_headers()).status_code == 403
    assert bare.get("/api/agent/consent", headers=agent_headers()).status_code == 403
    assert bare.post("/api/agent/consent/anything", json={"answer": "once"}, headers=agent_headers()).status_code == 403
    assert bare.post("/api/window/ticket", headers=agent_headers()).status_code == 403


@pytest.mark.parametrize("path", ["/api/meshes/a.glb", "/api/images/a.png", "/api/scripts/a.py", "/api/environments/a.hdr",
                                  "/api/projects/a/file", "/api/projects/a/mesh", "/api/projects/a", "/api/external/a/image"])
def test_workspace_files_are_served_to_the_window_only(bare, client, path):
    for headers in ({}, agent_headers()):
        assert bare.get(path, headers=headers).status_code == 403
    assert client.get(path).status_code != 403


def test_a_write_without_a_linked_window_is_refused_before_it_runs(bare):
    from app import outside_agents

    r = bare.post("/api/agent", json={"command": "remove_layer", "args": {"id": 1}}, headers=agent_headers())
    assert r.status_code == 403 and r.json()["detail"] == outside_agents.NO_WINDOW


def test_nobody_answering_within_the_time_refuses(bare, monkeypatch):
    from app import main, outside_agents

    monkeypatch.setattr(outside_agents, "ASK_SECONDS", 0.3)
    monkeypatch.setattr(main.relay, "socket", object())
    r = bare.post("/api/agent", json={"command": "remove_layer", "args": {"id": 1}}, headers=agent_headers())
    assert r.status_code == 403 and r.json()["detail"] == outside_agents.NO_ANSWER


def test_headless_allow_skips_the_question(bare, monkeypatch):
    from app import outside_agents

    monkeypatch.setenv(outside_agents.HEADLESS_ENV, "allow")
    r = bare.post("/api/agent", json={"command": "remove_layer", "args": {"id": 1}}, headers=agent_headers())
    assert r.status_code == 409


def test_the_question_shows_every_argument_in_full():
    from app import outside_agents

    notes = outside_agents.describe_args({"name": "crate", "points": list(range(200))})
    assert notes == ['name: "crate"', "points: " + json.dumps(list(range(200)))]


def test_arguments_too_long_to_show_are_refused_not_cut(bare, monkeypatch):
    from app import main, outside_agents

    assert isinstance(outside_agents.describe_args({"points": [[n, n] for n in range(2000)]}), str)
    assert isinstance(outside_agents.describe_args({f"a{n}": "x" * 1500 for n in range(8)}), str)
    monkeypatch.setattr(main.relay, "socket", object())
    monkeypatch.setattr(outside_agents, "ASK_SECONDS", 0.3)
    r = bare.post("/api/agent", json={"command": "stroke", "args": {"points": [[n, n] for n in range(2000)]}}, headers=agent_headers())
    assert r.status_code == 403 and "too long to show in full" in r.json()["detail"]
    assert not outside_agents.pending()


def test_hidden_characters_are_shown_escaped():
    from app import outside_agents

    assert "\\u0301" in outside_agents.describe_args({"name": "e\u0301\u0301"})[0]
    assert "\\u00a0" in outside_agents.describe_args({"name": "a\u00a0b"})[0] and "\\u3164" in outside_agents.describe_args({"name": "\u3164"})[0]
    assert outside_agents.describe_args({"name": "a b"}) == ['name: "a b"']
    notes = outside_agents.describe_args({"name": "safe\u202eexe.png\x1b[2J\nnext"})
    assert len(notes) == 1
    line = notes[0]
    assert "\u202e" not in line and "\x1b" not in line and "\n" not in line
    assert "\\u202e" in line and "\\u001b" in line and "\\n" in line


@pytest.mark.parametrize(("command", "args", "expected"), [
    ("remove_layer", {"id": 1, "also": 2}, "remove_layer does not take also"),
    ("remove_layer", {"Bad Name": 1}, "not a plain lower-case identifier"),
    ("remove_layer", {"a" * 41: 1}, "not a plain lower-case identifier"),
    ("erase_everything", {}, "has no command by that name"),
])
def test_arguments_are_checked_against_the_command_before_anyone_is_asked(bare, monkeypatch, command, args, expected):
    from app import main, outside_agents

    monkeypatch.setattr(main.relay, "socket", object())
    monkeypatch.setenv(outside_agents.HEADLESS_ENV, "allow")
    r = bare.post("/api/agent", json={"command": command, "args": args}, headers=agent_headers())
    assert r.status_code == 403 and expected in r.json()["detail"]
    assert not outside_agents.pending()


def test_the_relay_table_matches_what_the_mcp_server_sends():
    import ast
    from pathlib import Path

    from app.relay_args import RELAY_ARGS

    tree = ast.parse((Path(__file__).resolve().parents[2] / "mcp" / "server.py").read_text(encoding="utf-8"))
    sent: dict[str, set] = {}
    for node in ast.walk(tree):
        if not (isinstance(node, ast.Call) and getattr(node.func, "id", None) == "call" and node.args and isinstance(node.args[0], ast.Constant)):
            continue
        given = node.args[1] if len(node.args) > 1 else None
        names = sent.setdefault(node.args[0].value, set())
        if isinstance(given, ast.Dict):
            names.update(k.value for k in given.keys if isinstance(k, ast.Constant))
            if any(k is None for k in given.keys):
                fn = next(f for f in ast.walk(tree) if isinstance(f, ast.FunctionDef) and node in ast.walk(f))
                names.update(a.arg for a in fn.args.args)
        elif isinstance(given, ast.Call) and getattr(given.func, "id", None) == "drop_none":
            names.update(k.arg for k in given.keywords)
        else:
            assert given is None, ast.unparse(node)
    assert {k: frozenset(v) for k, v in sent.items()} == RELAY_ARGS


def _post(base, body, headers, timeout=30):
    request = urllib.request.Request(base + "/api/agent", data=json.dumps(body).encode(), method="POST",
                                     headers={"content-type": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read())


def _get(base, path, headers):
    with urllib.request.urlopen(urllib.request.Request(base + path, headers=headers), timeout=5) as r:
        return json.loads(r.read())


def _answer(base, key, rid, choice):
    request = urllib.request.Request(f"{base}/api/agent/consent/{rid}", data=json.dumps({"answer": choice}).encode(), method="POST",
                                     headers={"content-type": "application/json", "x-formsurface-window-key": key})
    with urllib.request.urlopen(request, timeout=5) as r:
        return json.loads(r.read())


def _engine_agent_key(engine):
    return (engine["data"] / "agent" / "outside-agent.key").read_text(encoding="utf-8").strip()


def _with_editor(engine, steps):
    seen = []

    async def editor():
        async with connect(f"ws://127.0.0.1:{engine['port']}{WS_PATH}") as ws:
            await ws.send(json.dumps({"type": "key", "key": engine["key"]}))
            for _ in range(steps):
                message = json.loads(await ws.recv())
                seen.append(message)
                await ws.send(json.dumps({"id": message["id"], "ok": True, "result": {"done": message["command"]}}))

    thread = threading.Thread(target=lambda: asyncio.run(asyncio.wait_for(editor(), 60)), daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not _get(engine["base"], "/api/health", {})["editor_linked"] and time.monotonic() < deadline:
        time.sleep(0.05)
    return thread, seen


def _ask_then(engine, command, args, choice):
    result = {}
    caller = threading.Thread(target=lambda: result.update(answer=_post(engine["base"], {"command": command, "args": args}, {AGENT: _engine_agent_key(engine)})))
    caller.start()
    window = {"x-formsurface-window-key": engine["key"]}
    asked = []
    deadline = time.monotonic() + 10
    while not asked and time.monotonic() < deadline:
        asked = _get(engine["base"], "/api/agent/consent", window)["requests"]
        time.sleep(0.05)
    assert asked, "the window was never asked"
    _answer(engine["base"], engine["key"], asked[0]["id"], choice)
    caller.join(30)
    return asked[0], result["answer"]


def test_the_window_decides_each_write_and_always_covers_only_that_action(engine):
    thread, seen = _with_editor(engine, 3)
    key = _engine_agent_key(engine)
    assert _post(engine["base"], {"command": "status", "args": {}}, {AGENT: key}) == (200, {"command": "status", "result": {"done": "status"}})
    question, (status, body) = _ask_then(engine, "remove_layer", {"id": 7}, "deny")
    assert status == 403 and "declined" in body["detail"]
    assert question["notes"] == ["id: 7"] and question["offers"] == ["deny", "once", "always"] and question["agent"] == ""
    question, (status, body) = _ask_then(engine, "remove_layer", {"id": 7}, "always")
    assert status == 200 and body["result"] == {"done": "remove_layer"}
    assert _post(engine["base"], {"command": "remove_layer", "args": {"id": 8}}, {AGENT: key})[0] == 200
    assert [m["command"] for m in seen] == ["status", "remove_layer", "remove_layer"]
    thread.join(10)


def test_always_is_per_tool_and_never_offered_for_run_command(bare, monkeypatch):
    from app import main, outside_agents

    assert outside_agents.offers("run_command") == ["deny", "once"]
    assert outside_agents.offers("remove_layer") == ["deny", "once", "always"]
    monkeypatch.setattr(main.relay, "socket", object())
    monkeypatch.setattr(outside_agents, "ASK_SECONDS", 5)
    result = {}
    caller = threading.Thread(target=lambda: result.update(r=bare.post("/api/agent", json={"command": "run_command", "args": {"id": "file.close"}},
                                                                          headers=agent_headers())))
    caller.start()
    deadline = time.monotonic() + 5
    while not outside_agents.pending() and time.monotonic() < deadline:
        time.sleep(0.02)
    question = outside_agents.pending()[0]
    assert question["offers"] == ["deny", "once"] and question["notes"] == ['id: "file.close"']
    with pytest.raises(Exception) as refused:
        outside_agents.answer(question["id"], "always")
    assert getattr(refused.value, "status_code", None) == 400
    outside_agents.answer(question["id"], "deny")
    caller.join(10)
    assert result["r"].status_code == 403 and "run_command" not in outside_agents._always


def test_waiting_requests_are_capped(bare, monkeypatch):
    from app import main, outside_agents

    monkeypatch.setattr(main.relay, "socket", object())
    monkeypatch.setattr(outside_agents, "_waiting", {str(n): {} for n in range(outside_agents.WAITING_LIMIT)})
    r = bare.post("/api/agent", json={"command": "remove_layer", "args": {"id": 1}}, headers=agent_headers())
    assert r.status_code == 403 and r.json()["detail"] == outside_agents.BUSY
