import asyncio
import json
import re
import subprocess
import sys
import urllib.request

import pytest
from mcp import Client
from mcp.client.stdio import StdioServerParameters
from websockets.asyncio.client import connect

from conftest import MCP_SERVER, REPO, WS_PATH


def params(base):
    return StdioServerParameters(command=sys.executable, args=["-I", str(MCP_SERVER)], env={"FORMSURFACE_SERVICE": base}, cwd=str(REPO))


def declared_tools():
    return re.findall(r"^@server\.tool\([^\n]*\)\ndef (\w+)\(", MCP_SERVER.read_text(encoding="utf-8"), re.MULTILINE)


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 90))


def text_of(result):
    return "".join(getattr(part, "text", "") for part in result.content)


def linked(engine):
    with urllib.request.urlopen(engine["base"] + "/api/health", timeout=2) as r:
        return json.loads(r.read())["editor_linked"]


async def call_with_editor(engine, reply, tool="formsurface_status", arguments=None):
    seen = []
    ready = asyncio.Event()

    async def editor():
        async with connect(f"ws://127.0.0.1:{engine['port']}{WS_PATH}") as ws:
            await ws.send(json.dumps({"type": "key", "key": engine["key"]}))
            await asyncio.sleep(0.2)
            ready.set()
            message = json.loads(await ws.recv())
            seen.append(message)
            await ws.send(json.dumps({"id": message["id"], **reply}))
            await asyncio.sleep(0.2)

    async def allow_once():
        while True:
            for request in await asyncio.to_thread(waiting, engine):
                await asyncio.to_thread(answer, engine, request["id"], "once")
            await asyncio.sleep(0.1)

    task = asyncio.create_task(editor())
    await ready.wait()
    for _ in range(50):
        if await asyncio.to_thread(linked, engine):
            break
        await asyncio.sleep(0.1)
    window = asyncio.create_task(allow_once())
    try:
        async with Client(params(engine["base"])) as client:
            result = await client.call_tool(tool, arguments or {})
    finally:
        window.cancel()
    await task
    return result, seen


def waiting(engine):
    request = urllib.request.Request(engine["base"] + "/api/agent/consent", headers={"x-formsurface-window-key": engine["key"]})
    with urllib.request.urlopen(request, timeout=2) as r:
        return json.loads(r.read())["requests"]


def answer(engine, rid, choice):
    request = urllib.request.Request(f"{engine['base']}/api/agent/consent/{rid}", data=json.dumps({"answer": choice}).encode(), method="POST",
                                     headers={"content-type": "application/json", "x-formsurface-window-key": engine["key"]})
    with urllib.request.urlopen(request, timeout=2) as r:
        return json.loads(r.read())


def test_tools_list_names_exactly_the_declared_catalogue(engine):
    async def go():
        async with Client(params(engine["base"])) as client:
            return (await client.list_tools()).tools

    tools = run(go())
    names = [t.name for t in tools]
    declared = declared_tools()
    assert len(declared) >= 60
    assert sorted(names) == sorted(declared)
    assert len(set(names)) == len(names)
    for tool in tools:
        assert tool.name.startswith("formsurface_")
        assert tool.description
        assert tool.input_schema.get("type") == "object"


def test_status_without_a_linked_editor_is_a_tool_error_that_says_so(engine):
    async def go():
        async with Client(params(engine["base"])) as client:
            return await client.call_tool("formsurface_status", {})

    result = run(go())
    assert result.is_error
    assert "No FormSurface editor is linked" in text_of(result)


def test_status_reaches_a_linked_editor_and_returns_its_answer(engine):
    result, seen = run(call_with_editor(engine, {"ok": True, "result": {"layers": 3, "size": 2048}}))
    assert not result.is_error
    assert json.loads(text_of(result)) == {"layers": 3, "size": 2048}
    assert seen[0]["command"] == "status"


def test_editor_refusal_comes_back_as_a_tool_error(engine):
    result, _ = run(call_with_editor(engine, {"ok": False, "error": "no mesh is loaded"}))
    assert result.is_error
    assert "no mesh is loaded" in text_of(result)


def test_open_project_gives_the_person_a_time_to_answer_about_unsaved_changes(engine):
    _, seen = run(call_with_editor(engine, {"ok": True, "result": {}}, "formsurface_open_project", {"name": "crate"}))
    assert seen[0]["command"] == "open_project"
    assert seen[0]["args"] == {"name": "crate", "answer_within": 120}
    _, seen = run(call_with_editor(engine, {"ok": True, "result": {}}, "formsurface_open_project", {"name": "crate", "answer_within_seconds": 30}))
    assert seen[0]["args"] == {"name": "crate", "answer_within": 30}


def test_open_project_refuses_an_answer_time_out_of_range(engine):
    async def go():
        async with Client(params(engine["base"])) as client:
            return await client.call_tool("formsurface_open_project", {"name": "crate", "answer_within_seconds": 1})

    result = run(go())
    assert result.is_error


@pytest.mark.parametrize("service", ["http://evil.example:8766", "http://192.168.1.10:8766"])
def test_mcp_server_refuses_to_talk_to_a_non_local_service(service):
    done = subprocess.run([sys.executable, "-I", str(MCP_SERVER)], env={"FORMSURFACE_SERVICE": service}, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    assert done.returncode != 0
    assert "local FormSurface service" in done.stderr


HINT_NAMES = ("readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint")


def listed_tools(engine):
    async def go():
        async with Client(params(engine["base"])) as client:
            return (await client.list_tools()).tools

    return run(go())


def test_every_tool_has_a_title_and_four_boolean_hints(engine):
    for tool in listed_tools(engine):
        hints = tool.annotations.model_dump(by_alias=True, exclude_none=True)
        assert tool.title and hints.get("title") == tool.title, tool.name
        assert all(isinstance(hints.get(h), bool) for h in HINT_NAMES), tool.name
        assert not (hints["readOnlyHint"] and hints["destructiveHint"]), tool.name
        assert tool.input_schema.get("additionalProperties") is False, tool.name


def test_file_writers_and_run_command_are_destructive_and_undo_is_not(engine):
    hints = {t.name: t.annotations for t in listed_tools(engine)}
    for name in ("formsurface_save_project", "formsurface_export_maps", "formsurface_export_mesh", "formsurface_run_command", "formsurface_flatten_stack"):
        assert hints[name].destructive_hint is True, name
    for name in ("formsurface_undo", "formsurface_redo", "formsurface_status", "formsurface_screenshot"):
        assert hints[name].destructive_hint is False, name
    assert all(h.open_world_hint is False for h in hints.values())


def test_an_unknown_argument_is_a_tool_error_that_names_what_the_tool_takes(engine):
    async def go():
        async with Client(params(engine["base"])) as client:
            return await client.call_tool("formsurface_set_camera", {"yaw_degrees": 10, "path": "/tmp/x"})

    result = run(go())
    assert result.is_error
    text = text_of(result)
    assert "does not take path" in text and "yaw_degrees" in text and "zoom" in text


def load_server_module():
    import importlib.util
    import os

    os.environ.setdefault("FORMSURFACE_SERVICE", "http://127.0.0.1:1")
    spec = importlib.util.spec_from_file_location("formsurface_mcp_server_under_test", MCP_SERVER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.mark.parametrize("hints", [
    {"readOnlyHint": True, "destructiveHint": True, "idempotentHint": True, "openWorldHint": False},
    {"readOnlyHint": 1, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False},
    {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True},
])
def test_the_tool_helper_refuses_a_bad_definition_at_load(hints):
    module = load_server_module()
    with pytest.raises(TypeError):
        module.FormSurfaceServer("probe").tool(title="Probe", **hints)
    with pytest.raises(TypeError):
        module.FormSurfaceServer("probe").tool(title=" ", readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False)


def test_screenshot_asks_for_a_capped_size(engine):
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    result, seen = run(call_with_editor(engine, {"ok": True, "result": {"png_base64": png}}, "formsurface_screenshot"))
    assert not result.is_error
    assert seen[0]["args"] == {"max_side": 768}
