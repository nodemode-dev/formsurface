import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import pytest
from starlette.websockets import WebSocketDisconnect

from conftest import BACKEND, CLAIM_CODE, ENGINE_PORT, free_port, window_headers

READS = {"GET", "HEAD", "OPTIONS"}
OPEN = {("POST", "/api/agent"), ("POST", "/api/window/key"), ("GET", "/api/health"), ("GET", "/api/notices")}
TICKETED = {("GET", "/api/events"), ("GET", "/api/chat/image")}
LOOPBACK = {"host": f"127.0.0.1:{ENGINE_PORT}"}
SENTENCE = "Only the formsurface window can do this"
REFUSED = {"detail": SENTENCE}
WRONG = {"x-formsurface-window-key": "x" * 43}
TAB = {"x-formsurface-tab": "t" * 43}
SOCKET_WAIT = 20


def receive_within(ws, seconds=SOCKET_WAIT):
    import anyio

    async def take():
        with anyio.fail_after(seconds):
            return await ws._send_rx.receive()

    message = ws.portal.call(take)
    ws._raise_on_close(message)
    return message


def write_operations(app):
    found = [(m.upper(), path) for path, item in app.openapi()["paths"].items() for m in item if m.upper() not in READS]
    found += [("POST", r.path) for r in app.routes if getattr(r, "path", "") == "/api/shutdown"]
    return found


def test_the_open_list_is_short_and_named():
    from app import window_key

    assert set(window_key.OPEN) == {"/api/agent", "/api/window/key", "/api/health", "/api/notices"}
    assert set(window_key.TICKETED) == {"/api/events", "/api/chat/image"}


def api_reads(app):
    return [(m.upper(), path) for path, item in app.openapi()["paths"].items() for m in item
            if m.upper() in READS and path.startswith("/api/") and (m.upper(), path) not in OPEN | TICKETED]


def test_every_api_read_needs_the_window_key(app, bare):
    reads = api_reads(app)
    assert ("GET", "/api/projects/{name}/thumb") in reads and len(reads) > 20
    answered = []
    for method, path in reads:
        url = re.sub(r"\{[^}]+\}", "x", path)
        for headers in ({}, WRONG, TAB):
            r = bare.request(method, url, headers=headers)
            if r.status_code != 403:
                answered.append(f"{method} {path} {r.status_code}")
    assert not answered, "reads that answer without the window key: " + ", ".join(answered)


def test_a_project_thumb_needs_the_window_key(bare, client):
    pid = client.post("/api/projects", json={"template": "sphere", "title": "thumb guard"}).json()["id"]
    assert client.put(f"/api/projects/{pid}/thumb", content=b"\x89PNG\r\n\x1a\n" + b"0" * 32).status_code == 200
    r = bare.get(f"/api/projects/{pid}/thumb")
    assert r.status_code == 403 and r.json() == REFUSED
    assert client.get(f"/api/projects/{pid}/thumb").status_code == 200


def test_a_route_added_later_is_guarded_without_listing_it(app, bare, client):
    app.add_api_route("/api/added-later", lambda: {"ok": True}, methods=["GET"])
    route = app.router.routes.pop()
    app.router.routes.insert(0, route)
    try:
        assert bare.get("/api/added-later").status_code == 403
        assert client.get("/api/added-later").json() == {"ok": True}
    finally:
        app.router.routes.remove(route)


def test_pages_outside_the_api_stay_open(bare):
    from app import window_key

    assert window_key.guarded("/", "GET") is False
    assert window_key.guarded("/assets/app.js", "GET") is False
    assert window_key.guarded("/api", "GET") is True
    assert window_key.guarded("/api/events", "POST") is True


def test_every_write_route_needs_the_window_key(app, bare):
    ops = write_operations(app)
    assert len(ops) > 20
    answered = []
    for method, path in ops:
        if (method, path) in OPEN:
            continue
        url = re.sub(r"\{[^}]+\}", "x", path)
        for headers in ({}, WRONG, TAB):
            r = bare.request(method, url, json={}, headers=headers)
            if r.status_code != 403 or r.json() != REFUSED:
                answered.append(f"{method} {path} {r.status_code}")
    assert not answered, "write routes that answer without the window key: " + ", ".join(answered)


def test_a_command_with_the_key_reaches_the_route(client):
    r = client.post("/api/commands/prefs.get", json={})
    assert r.status_code == 200 and r.json()["ok"] is True


def test_an_agent_tab_with_its_header_and_the_key_is_still_refused(client):
    r = client.post("/api/commands/prefs.get", json={}, headers=TAB)
    assert r.status_code == 403


def test_the_mcp_relay_needs_the_outside_agent_key(bare):
    from app import outside_agents

    r = bare.post("/api/agent", json={"command": "status", "args": {}, "timeout": 1})
    assert r.status_code == 401 and r.json()["detail"] == outside_agents.NEEDS_KEY
    r = bare.post("/api/agent", json={"command": "status", "args": {}, "timeout": 1}, headers={outside_agents.HEADER: outside_agents.KEY})
    assert r.status_code == 409


def test_the_event_stream_needs_the_key_or_a_ticket(bare, client):
    for headers in ({}, WRONG):
        assert bare.get("/api/events", headers=headers).status_code == 403
    assert bare.get("/api/events?ticket=nothing").status_code == 403
    assert bare.post("/api/window/ticket").status_code == 403


def test_a_ticket_opens_the_stream_once(client):
    from app import window_key

    ticket = client.post("/api/window/ticket").json()["ticket"]
    assert window_key.redeem(ticket) is True
    assert window_key.redeem(ticket) is False


def test_a_chat_picture_needs_the_key_or_a_ticket_spent_once(bare, client):
    from app.agent import config

    folder = config.data_dir() / "Chat"
    folder.mkdir(parents=True, exist_ok=True)
    picture = folder / "seen.png"
    picture.write_bytes(b"\x89PNG\r\n\x1a\nfs")
    url = "/api/chat/image?path=" + urllib.parse.quote(str(picture))
    for headers in ({}, WRONG):
        r = bare.get(url, headers=headers)
        assert r.status_code == 403 and r.json() == REFUSED
    assert bare.get(url, headers=TAB).status_code == 403
    assert bare.get(url + "&ticket=nothing").status_code == 403
    assert client.get(url).content == picture.read_bytes()
    ticket = client.post("/api/window/ticket").json()["ticket"]
    assert bare.get(url + "&ticket=" + ticket).content == picture.read_bytes()
    assert bare.get(url + "&ticket=" + ticket).status_code == 403


def claim(bare, body):
    return bare.post("/api/window/key", json=body) if body is not None else bare.post("/api/window/key")


def test_an_unauthenticated_claim_gets_no_key(bare, monkeypatch):
    from app import window_key

    monkeypatch.setattr(window_key, "CLAIM", dict(window_key.CLAIM))
    window_key.set_claim_code(CLAIM_CODE)
    for body in (None, {}, {"code": ""}, {"code": "wrong-" + CLAIM_CODE}, {"code": 7}, {"code": CLAIM_CODE + "x" * 300}):
        r = claim(bare, body)
        assert r.status_code == 403 and "key" not in r.json(), body
    assert r.json()["detail"] == window_key.NO_CLAIM


def test_the_launcher_code_claims_the_key_once_and_is_not_first_come(bare, monkeypatch):
    from app import window_key

    monkeypatch.setattr(window_key, "CLAIM", dict(window_key.CLAIM))
    window_key.set_claim_code(CLAIM_CODE)
    assert claim(bare, {"code": "someone-else"}).status_code == 403
    r = claim(bare, {"code": CLAIM_CODE})
    assert r.status_code == 200 and r.json()["key"] == window_key.KEY
    assert claim(bare, {"code": CLAIM_CODE}).status_code == 403


def test_the_claim_code_is_kept_as_a_digest_and_leaves_the_environment():
    from app import window_key

    assert len(window_key.CLAIM["digest"]) == 32
    assert window_key.CLAIM_ENV not in os.environ


def test_bootstrap_does_not_exist_when_the_shell_reads_the_key(bare, monkeypatch):
    from app import window_key

    monkeypatch.setenv(window_key.STDOUT_ENV, "1")
    monkeypatch.setattr(window_key, "CLAIM", dict(window_key.CLAIM))
    window_key.set_claim_code(CLAIM_CODE)
    assert claim(bare, {"code": CLAIM_CODE}).status_code == 404


class Stream:
    def __init__(self, terminal):
        self.terminal, self.text = terminal, ""

    def isatty(self):
        return self.terminal

    def write(self, text):
        self.text += text

    def flush(self):
        return None


@pytest.mark.parametrize("terminal", [True, False])
def test_the_claim_link_is_printed_only_to_a_terminal(monkeypatch, terminal):
    from app import window_key

    monkeypatch.setattr(window_key, "CLAIM", {"digest": b"", "code": "printed-code-" + "p" * 20, "given": False})
    monkeypatch.delenv(window_key.STDOUT_ENV, raising=False)
    out = Stream(terminal)
    window_key.announce(out)
    assert ("printed-code-" in out.text) is terminal
    assert (out.text.strip() == window_key.TERMINAL_ONLY) is not terminal
    assert "code" not in window_key.CLAIM
    again = Stream(True)
    window_key.announce(again)
    assert again.text == ""


def test_a_code_the_launcher_chose_is_never_printed(monkeypatch):
    from app import window_key

    monkeypatch.setattr(window_key, "CLAIM", {"digest": b"", "code": "chosen-" + "q" * 20, "given": True})
    out = Stream(True)
    window_key.announce(out)
    assert out.text == ""


def test_live_client_without_the_key_does_not_replace_the_window(client):
    from app.main import relay

    with client.websocket_connect("/api/live", headers=LOOPBACK) as window:
        window.send_json({"type": "key", "key": window_headers()["x-formsurface-window-key"]})
        deadline = time.monotonic() + 5
        while relay.socket is None and time.monotonic() < deadline:
            time.sleep(0.02)
        held = relay.socket
        assert held is not None
        with pytest.raises(WebSocketDisconnect) as refused:
            with client.websocket_connect("/api/live", headers=LOOPBACK) as other:
                other.send_json({"type": "key", "key": "y" * 43})
                receive_within(other)
        assert refused.value.code == 4403
        assert relay.socket is held


def test_terminal_socket_without_the_key_cannot_drive_the_shell(client):
    term = client.post("/api/commands/terminal.open", json={"cols": 80, "rows": 24}).json()["result"]
    sid = term["id"]
    try:
        with pytest.raises(WebSocketDisconnect) as refused:
            with client.websocket_connect(f"/api/terminal/{sid}", headers=LOOPBACK) as ws:
                ws.send_json({"type": "key", "key": "y" * 43})
                ws.send_json({"type": "input", "data": "true\r"})
                receive_within(ws)
        assert refused.value.code == 4403
        with client.websocket_connect(f"/api/terminal/{sid}", headers=LOOPBACK) as ws:
            ws.send_json({"type": "key", "key": window_headers()["x-formsurface-window-key"]})
            ws.send_json({"type": "resize", "cols": 90, "rows": 30})
            assert isinstance(receive_within(ws)["text"], str)
    finally:
        client.post("/api/commands/terminal.close", json={"id": sid})


def start_engine(tmp_path, stdout_key, code=None):
    port = free_port()
    env = {k: v for k, v in os.environ.items() if not k.startswith("FORMSURFACE_")}
    env.update(FORMSURFACE_DATA=str(tmp_path), FORMSURFACE_PORT=str(port), PYTHONUNBUFFERED="1")
    if code:
        env["FORMSURFACE_CLAIM_CODE"] = code
    if stdout_key:
        env["FORMSURFACE_WINDOW_KEY_STDOUT"] = "1"
    proc = subprocess.Popen([sys.executable, "formsurface_engine.py"], cwd=BACKEND, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    lines = []
    deadline = time.monotonic() + 60
    while not any("http://127.0.0.1:" in line for line in lines) and time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            break
        lines.append(line)
    return proc, port, lines


def stop_engine(proc):
    proc.terminate()
    try:
        proc.wait(timeout=10)
    except subprocess.TimeoutExpired:
        proc.kill()


def post(port, path, headers, body=None):
    request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", data=json.dumps(body or {}).encode("utf-8"), method="POST", headers={"content-type": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=5) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


def test_the_engine_tells_each_kind_of_caller_apart(tmp_path):
    proc, port, lines = start_engine(tmp_path, True)
    try:
        keyed = [line for line in lines if line.startswith("formsurface-window-key: ")]
        assert len(keyed) == 1, "".join(lines)
        key = keyed[0].split(": ", 1)[1].strip()
        assert len(key) >= 32
        assert lines.index(keyed[0]) < len(lines) - 1
        window = post(port, "/api/commands/prefs.get", {"x-formsurface-window-key": key})
        assert window[0] == 200 and window[1]["ok"] is True
        assert post(port, "/api/commands/prefs.get", {}) == (403, REFUSED)
        assert post(port, "/api/commands/prefs.get", TAB) == (403, REFUSED)
        assert post(port, "/api/commands/prefs.get", {"x-formsurface-window-key": "z" * 43}) == (403, REFUSED)
        assert post(port, "/api/shutdown", {}) == (403, REFUSED)
        assert post(port, "/api/window/key", {})[0] == 404
        assert post(port, "/api/window/key", {}, {"code": "anything"})[0] == 404
        assert proc.poll() is None
    finally:
        stop_engine(proc)


def test_engine_started_from_source_prints_no_key_and_no_code_to_a_pipe(tmp_path):
    proc, port, lines = start_engine(tmp_path, False)
    try:
        assert any("http://127.0.0.1:" in line for line in lines), "".join(lines)
        assert not any("window-key" in line or "#claim=" in line for line in lines), "".join(lines)
        status, body = post(port, "/api/window/key", {})
        assert status == 403 and "key" not in body
        assert post(port, "/api/window/key", {}, {"code": "guess"})[0] == 403
    finally:
        stop_engine(proc)


def test_engine_started_with_a_launcher_code_gives_the_key_to_its_holder(tmp_path):
    proc, port, lines = start_engine(tmp_path, False, CLAIM_CODE)
    try:
        assert not any(CLAIM_CODE in line for line in lines), "".join(lines)
        assert post(port, "/api/window/key", {})[0] == 403
        status, body = post(port, "/api/window/key", {}, {"code": CLAIM_CODE})
        assert status == 200 and len(body["key"]) >= 32
        assert post(port, "/api/commands/prefs.get", {"x-formsurface-window-key": body["key"]})[0] == 200
    finally:
        stop_engine(proc)
