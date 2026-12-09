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


def test_the_question_lists_the_arguments():
    from app import outside_agents

    notes = outside_agents.describe_args({"name": "crate", "points": list(range(200))})
    assert notes[0] == "name: crate"
    assert notes[1].startswith("points: [0, 1") and notes[1].endswith("...")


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


def test_always_for_run_command_covers_only_that_menu_id():
    from app import outside_agents

    assert outside_agents.action("run_command", {"id": "file.close"}) == "run_command:file.close"
    assert outside_agents.action("remove_layer", {"id": 3}) == "remove_layer"


def test_waiting_requests_are_capped(bare, monkeypatch):
    from app import main, outside_agents

    monkeypatch.setattr(main.relay, "socket", object())
    monkeypatch.setattr(outside_agents, "_waiting", {str(n): {} for n in range(outside_agents.WAITING_LIMIT)})
    r = bare.post("/api/agent", json={"command": "remove_layer", "args": {"id": 1}}, headers=agent_headers())
    assert r.status_code == 403 and r.json()["detail"] == outside_agents.BUSY
