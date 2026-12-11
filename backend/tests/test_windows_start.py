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
    with pytest.raises(agent_lookup.CommandLineRefused, match="standard input or a file"):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


@pytest.mark.parametrize("word", REFUSED)
def test_a_bat_file_refuses_interpreter_characters_with_or_without_spaces(tmp_path, word):
    shim = unreadable(tmp_path, "claude.bat")
    with pytest.raises(agent_lookup.CommandLineRefused):
        agent_lookup.start_argv([str(shim), word], ENV, "win32")
    with pytest.raises(agent_lookup.CommandLineRefused):
        agent_lookup.start_argv([str(shim), "--x=" + word.replace(" ", "")], ENV, "win32")


@pytest.mark.parametrize("folder", ["a&b", "50%", "x!y", "(x86)"])
def test_an_unreadable_launcher_refuses_interpreter_characters_in_its_path(tmp_path, folder):
    shim = unreadable(tmp_path / folder)
    with pytest.raises(agent_lookup.CommandLineRefused, match="path of this program"):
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
    with pytest.raises(agent_lookup.CommandLineRefused):
        agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")


@pytest.mark.parametrize("word", ["make it gold", ""])
def test_a_launcher_in_a_folder_with_a_space_takes_a_second_quoted_word_only_by_its_short_name(tmp_path, word):
    shim = unreadable(tmp_path / "Program Files", "claude.bat")
    short = agent_lookup.short_name(str(shim))
    if short == str(shim):
        with pytest.raises(agent_lookup.CommandLineRefused, match="standard input or a file"):
            agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32")
    else:
        assert agent_lookup.start_argv([str(shim), "-p", word], ENV, "win32") == ["cmd.exe", "/c", short, "-p", word]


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
    with pytest.raises(agent_lookup.CommandLineRefused):
        agent_lookup.start_argv([str(shim), "-p", "a & b\nc"], ENV, "win32")


def test_a_launcher_that_names_another_launcher_is_checked(tmp_path):
    (tmp_path / "inner.bat").write_text("@echo off\r\n", encoding="utf-8")
    shim = tmp_path / "claude.cmd"
    shim.write_text('@"%~dp0\\inner.bat"   %*\r\n', encoding="utf-8")
    assert agent_lookup.shim_target(shim, ENV) is None
    with pytest.raises(agent_lookup.CommandLineRefused):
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


PNPM_SHIM = ('@SETLOCAL\r\n@IF NOT DEFINED NODE_PATH (\r\n  @SET "NODE_PATH=C:\\pnpm\\global\\5\\node_modules"\r\n) ELSE (\r\n'
             '  @SET "NODE_PATH=%NODE_PATH%;C:\\pnpm\\global\\5\\node_modules"\r\n)\r\n@IF EXIST "%~dp0\\node.exe" (\r\n'
             '  "%~dp0\\node.exe"  "%~dp0\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n) ELSE (\r\n'
             '  @SET PATHEXT=%PATHEXT:;.JS;=;%\r\n  node  "%~dp0\\global\\5\\node_modules\\@anthropic-ai\\claude-code\\cli.js" %*\r\n)\r\n')


def test_a_pnpm_launcher_starts_its_script_with_node_and_no_command_interpreter(tmp_path):
    script = tmp_path / "global" / "5" / "node_modules" / "@anthropic-ai" / "claude-code" / "cli.js"
    script.parent.mkdir(parents=True)
    script.write_text("", encoding="utf-8")
    (tmp_path / "node.exe").write_bytes(b"")
    shim = tmp_path / "claude.CMD"
    shim.write_text(PNPM_SHIM, encoding="utf-8")
    argv = agent_lookup.start_argv([str(shim), "-p", "a & b\n50%"], ENV, "win32")
    assert argv == [str(tmp_path / "node.exe"), str(script), "-p", "a & b\n50%"]


def test_a_bun_launcher_starts_its_script_with_bun(tmp_path):
    script = tmp_path / "install" / "global" / "node_modules" / "tool" / "cli.js"
    script.parent.mkdir(parents=True)
    script.write_text("", encoding="utf-8")
    (tmp_path / "bun.exe").write_bytes(b"")
    shim = tmp_path / "tool.cmd"
    shim.write_text('@"%~dp0\\bun.exe" "%~dp0\\install\\global\\node_modules\\tool\\cli.js" %*\r\n', encoding="utf-8")
    assert agent_lookup.start_argv([str(shim), "a & b"], ENV, "win32") == [str(tmp_path / "bun.exe"), str(script), "a & b"]


@pytest.mark.parametrize("name, batch", [("a.cmd::$DATA", True), ("a.BAT", True), ("a.cmd. ", True), ("a.cmd.exe", False), ("a.exe", False)])
def test_a_stream_name_or_trailing_dots_do_not_hide_a_batch_file(name, batch):
    assert agent_lookup.batch_file("C:\\x\\" + name) is batch


def test_a_refusal_is_an_os_error_the_claude_tab_reports_as_a_bad_request(tmp_path, monkeypatch):
    from app.agent import agent_programs
    from app.agent.commands import CommandError

    shim = unreadable(tmp_path / "a&b", "claude.bat")
    assert issubclass(agent_lookup.CommandLineRefused, OSError)
    monkeypatch.setattr(claude_code, "os", SimpleNamespace(name="nt"))
    monkeypatch.setattr(agent_lookup.sys, "platform", "win32")
    monkeypatch.setattr(claude_code, "info", lambda fresh=False: {"installed": True, "path": str(shim)})
    monkeypatch.setattr(claude_code, "workdir", lambda: tmp_path)
    monkeypatch.setattr(claude_code, "_pref", lambda key: "")
    monkeypatch.setattr(agent_programs, "private_file", lambda kind, text: tmp_path / "mcp.json")
    with pytest.raises(CommandError, match="standard input or a file") as caught:
        claude_code.open_(prompt="gold & worn", fresh=True)
    assert caught.value.status == 400


def test_the_shared_finder_matches_the_hash_recorded_for_its_version():
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location("formsurface_agents_under_test", Path(__file__).resolve().parents[2] / "setup" / "agents.py")
    agents = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(agents)
    assert agent_lookup.VERSION == "1.2.0" and agents.lookup_problems() == []
