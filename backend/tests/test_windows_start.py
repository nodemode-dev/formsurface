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


REFUSED = ["two\nlines", "tab\tand\x07bell", "nul\x00", "del\x7f", "50%", "%PATH%", "a&b", "a|b", "a<b", "a>b", "a^b", "a(b", "a)b", "hi!",
           'six" wide', "gold & worn", "make it shine! now", "a (b) c", '"quoted"']


def unreadable(folder, name="claude.cmd"):
    folder.mkdir(parents=True, exist_ok=True)
    shim = folder / name
    shim.write_text("@echo off\r\nsomething else\r\n", encoding="utf-8")
    return shim


@pytest.mark.parametrize("word", REFUSED)
def test_an_unreadable_launcher_refuses_interpreter_characters_in_any_argument(tmp_path, word):
    shim = unreadable(tmp_path)
    with pytest.raises(ValueError, match="standard input or a file"):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


@pytest.mark.parametrize("word", REFUSED)
def test_a_bat_file_refuses_interpreter_characters_with_or_without_spaces(tmp_path, word):
    shim = unreadable(tmp_path, "claude.bat")
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), word], ENV, "win32")
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "--x=" + word.replace(" ", "")], ENV, "win32")


@pytest.mark.parametrize("folder", ["a&b", "50%", "x!y", "(x86)"])
def test_an_unreadable_launcher_refuses_interpreter_characters_in_its_path(tmp_path, folder):
    shim = unreadable(tmp_path / folder)
    with pytest.raises(ValueError, match="program path"):
        agent_lookup.start_argv([str(shim), "--version"], ENV, "win32")


def test_an_unreadable_launcher_keeps_plain_words_with_spaces(tmp_path):
    shim = unreadable(tmp_path, "claude.bat")
    argv = agent_lookup.start_argv([str(shim), "-p", "make the rim gold, worn lightly"], ENV, "win32")
    assert argv == ["cmd.exe", "/c", str(shim), "-p", "make the rim gold, worn lightly"]


def test_the_interpreter_named_by_comspec_is_used(tmp_path):
    shim = unreadable(tmp_path, "claude.bat")
    argv = agent_lookup.start_argv([str(shim), "--version"], {"COMSPEC": "C:\\Windows\\System32\\cmd.exe", "PATH": ""}, "win32")
    assert argv[:2] == ["C:\\Windows\\System32\\cmd.exe", "/c"]


@pytest.mark.parametrize("word", REFUSED)
def test_a_launcher_in_a_folder_with_a_space_refuses_interpreter_characters(tmp_path, word):
    shim = unreadable(tmp_path / "Program Files", "claude.bat")
    with pytest.raises(ValueError):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


@pytest.mark.parametrize("word", ["make it gold", ""])
def test_a_launcher_in_a_folder_with_a_space_refuses_a_second_quoted_word(tmp_path, word):
    shim = unreadable(tmp_path / "Program Files", "claude.bat")
    with pytest.raises(ValueError, match="standard input or a file"):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


def test_a_launcher_in_a_folder_with_a_space_keeps_plain_words(tmp_path):
    shim = unreadable(tmp_path / "Program Files", "claude.bat")
    assert agent_lookup.start_argv([str(shim), "-p", "gold"], ENV, "win32") == ["cmd.exe", "/c", str(shim), "-p", "gold"]


def test_a_readable_launcher_passes_every_character_through_directly(tmp_path):
    shim, script = npm_install(tmp_path)
    words = ["-p", *REFUSED]
    argv = agent_lookup.start_argv([str(shim), *words], ENV, "win32")
    assert argv == [str(tmp_path / "node.exe"), str(script), *words] and "cmd.exe" not in argv


def test_a_readable_launcher_without_node_beside_it_finds_node_on_path(tmp_path):
    (tmp_path / "shim").mkdir()
    shim, script = npm_install(tmp_path / "shim", with_node=False)
    (tmp_path / "bin").mkdir()
    node = tmp_path / "bin" / "node"
    node.write_bytes(b"")
    node.chmod(0o755)
    argv = agent_lookup.start_argv([str(shim), "-p", "a & b"], {"COMSPEC": "cmd.exe", "PATH": str(tmp_path / "bin")}, "win32")
    assert argv == [str(node), str(script), "-p", "a & b"]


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
