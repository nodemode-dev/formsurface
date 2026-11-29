from types import SimpleNamespace

import pytest

from app.agent import agent_lookup, claude_code, cmd_chat

NPM_SHIM = (
    "@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n\r\n"
    'IF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n) ELSE (\r\n  SET "_prog=node"\r\n  SET PATHEXT=%PATHEXT:;.JS;=;%\r\n)\r\n\r\n'
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n'
)
ENV = {"COMSPEC": "cmd.exe", "PATH": ""}


def npm_install(tmp_path, with_node=True):
    (tmp_path / "node_modules" / "@anthropic-ai" / "claude-code").mkdir(parents=True)
    script = tmp_path / "node_modules" / "@anthropic-ai" / "claude-code" / "cli.js"
    script.write_text("", encoding="utf-8")
    if with_node:
        (tmp_path / "node.exe").write_bytes(b"")
    shim = tmp_path / "claude.cmd"
    shim.write_text(NPM_SHIM, encoding="utf-8")
    return shim, script


def test_an_npm_launcher_starts_its_script_with_node_and_no_command_interpreter(tmp_path):
    shim, script = npm_install(tmp_path)
    argv = agent_lookup.start_argv([str(shim), "-p", 'make it 6" wide & add rust\nsecond line 50%'], ENV, "win32")
    assert argv == [str(tmp_path / "node.exe"), str(script), "-p", 'make it 6" wide & add rust\nsecond line 50%']


def test_a_launcher_for_a_program_starts_that_program(tmp_path):
    (tmp_path / "bin").mkdir()
    exe = tmp_path / "bin" / "codex.exe"
    exe.write_bytes(b"")
    shim = tmp_path / "codex.cmd"
    shim.write_text('@"%~dp0\\bin\\codex.exe"   %*\r\n', encoding="utf-8")
    assert agent_lookup.start_argv([str(shim), "--version"], ENV, "win32") == [str(exe), "--version"]


@pytest.mark.parametrize("word", ["two\nlines", "tab\tand\x07bell", "50%", "%PATH%", "a&b", "a|b", "a>b", "a^b", 'six" wide & more'])
def test_an_unreadable_launcher_refuses_words_the_interpreter_would_read(tmp_path, word):
    shim = tmp_path / "claude.cmd"
    shim.write_text("@echo off\r\nsomething else\r\n", encoding="utf-8")
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


def test_an_unreadable_launcher_keeps_plain_and_quoted_words(tmp_path):
    shim = tmp_path / "claude.bat"
    shim.write_text("@echo off\r\n", encoding="utf-8")
    argv = agent_lookup.start_argv([str(shim), "-p", "make the rim gold & worn (lightly)"], ENV, "win32")
    assert argv == ["cmd.exe", "/c", str(shim), "-p", "make the rim gold & worn (lightly)"]


@pytest.mark.parametrize("word", ["gold & worn", "make it shine! now", "a (b) c"])
def test_a_launcher_in_a_folder_with_a_space_refuses_words_the_interpreter_would_read(tmp_path, word):
    (tmp_path / "Program Files").mkdir()
    shim = tmp_path / "Program Files" / "claude.bat"
    shim.write_text("@echo off\r\n", encoding="utf-8")
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


def test_a_launcher_in_a_folder_with_a_space_keeps_plain_words(tmp_path):
    (tmp_path / "Program Files").mkdir()
    shim = tmp_path / "Program Files" / "claude.bat"
    shim.write_text("@echo off\r\n", encoding="utf-8")
    assert agent_lookup.start_argv([str(shim), "-p", "make it gold"], ENV, "win32") == ["cmd.exe", "/c", str(shim), "-p", "make it gold"]


@pytest.mark.parametrize("name", ["claude.cmd.", "claude.CMD", "claude.bat .", "claude.Bat"])
def test_launcher_names_in_any_case_or_with_trailing_dots_are_checked(tmp_path, name):
    shim = tmp_path / "x" / name
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "-p", "a & b\nc"], ENV, "win32")


def test_a_launcher_that_names_another_launcher_is_checked(tmp_path):
    (tmp_path / "inner.bat").write_text("@echo off\r\n", encoding="utf-8")
    shim = tmp_path / "claude.cmd"
    shim.write_text('@"%~dp0\\inner.bat"   %*\r\n', encoding="utf-8")
    assert agent_lookup.shim_target(shim, ENV) is None
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "-p", "a&b"], ENV, "win32")


def test_a_program_that_is_not_a_launcher_starts_directly():
    assert agent_lookup.start_argv(["C:\\tools\\claude.exe", "-p", "a & b\n50%"], ENV, "win32") == ["C:\\tools\\claude.exe", "-p", "a & b\n50%"]


def test_chat_and_the_claude_tab_start_through_the_same_path_on_windows(tmp_path, monkeypatch):
    shim, script = npm_install(tmp_path)
    monkeypatch.setattr(cmd_chat, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(claude_code, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(agent_lookup.sys, "platform", "win32")
    monkeypatch.setattr(claude_code, "mcp_config", lambda token=None: "{}")
    chat = cmd_chat._argv(str(shim), "line one\nline two", None)
    assert chat[:3] == [str(tmp_path / "node.exe"), str(script), "-p"] and chat[3] == "line one\nline two"
    tab = claude_code.argv(str(shim), "hello", None, "config.json")
    assert tab[:2] == [str(tmp_path / "node.exe"), str(script)] and tab[-1] == "hello"
