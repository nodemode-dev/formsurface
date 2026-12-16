import hmac
import json
import os
import secrets
import shlex
import shutil
import subprocess
import threading
import time
import uuid
from pathlib import Path

from app.agent import agent_extra, agent_lookup, claude_code, config, providers, terminal

agent_extra.register(agent_lookup)
CONTRACT = "2.3.0"
NOT_INSTALLED = 424
PROGRAMS = {
    "codex": {"title": "Codex", "override": "FORMSURFACE_CODEX_BIN"},
    "opencode": {"title": "OpenCode", "override": "FORMSURFACE_OPENCODE_BIN"},
    "grok": {"title": "Grok Build", "override": "FORMSURFACE_GROK_BIN"},
    "cursor": {"title": "Cursor", "override": "FORMSURFACE_CURSOR_BIN"},
    "antigravity": {"title": "Antigravity", "override": "FORMSURFACE_ANTIGRAVITY_BIN"},
    "ollama": {"title": "Ollama", "override": "FORMSURFACE_OLLAMA_BIN"},
}
TAB_FILES = {"antigravity": Path(".agents") / "mcp_config.json", "grok": Path(".mcp.json"), "opencode": Path("opencode.json")}
OPENCODE_VAR = "OPENCODE_CONFIG"
OLLAMA_WAIT = 15.0
TAB_ENTRY = "formsurface_tab"
TOKEN_VAR = "FORMSURFACE_TAB_TOKEN"
TOKEN_HEADER = "x-formsurface-tab"
CLOSED_REPLY = "This FormSurface tab has closed, so its access has ended."
TOKENS: set[str] = set()
_cache: dict = {"at": 0.0, "value": None}


def issue() -> str:
    token = secrets.token_urlsafe(32)
    TOKENS.add(token)
    return token


def revoke(token: str | None) -> None:
    TOKENS.discard(token or "")


def valid(token: str | None) -> bool:
    return isinstance(token, str) and bool(token) and any(hmac.compare_digest(token.encode(), t.encode()) for t in list(TOKENS))


def _write_private(path: Path, text: str) -> None:
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    part = path.with_name(path.name + f".part-{os.getpid()}")
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w", encoding="utf-8") as fh:
        fh.write(text)
    os.replace(part, path)


def tab_folder(kind: str, tab: str = "") -> Path:
    folder = config.data_dir() / "agent-tabs" / kind
    if tab:
        folder = folder / tab
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def remove_tab_folder(folder: Path, token: str) -> None:
    remove_tab_entry(folder, token)
    shutil.rmtree(folder, ignore_errors=True)


def private_file(kind: str, text: str) -> Path:
    path = tab_folder(kind) / f"mcp-{uuid.uuid4().hex[:12]}.json"
    _write_private(path, text)
    return path


def _env(path: str, token: str) -> dict:
    base = claude_code.child_env()
    return agent_lookup.child_env(path, base=base, front=[str(config.REPO_DIR)] if not config.FROZEN else [],
                                  extra={"FORMSURFACE_SERVICE": config.service_url(), TOKEN_VAR: token})


def _located(kind: str, fresh: bool = False) -> agent_lookup.Found:
    found = agent_lookup.find(kind, setting=None, override_vars=(PROGRAMS[kind]["override"],), fresh=fresh)
    return agent_lookup.check(found, agent_lookup.child_env(found.path), 15.0, fresh)


def _program(kind: str, fresh: bool) -> dict:
    found = _located(kind, fresh)
    install = agent_lookup.install(kind)
    out = {"installed": found.state == "runs", "version": found.version, "install": "" if found.state == "runs" else install,
           "signedIn": None, "label": PROGRAMS[kind]["title"]}
    if found.state == "broken":
        out["note"] = agent_lookup.sentence(found, install)
    if kind == "ollama" and found.state != "runs":
        address = ollama_entry().get("base_url") or ""
        if address and providers.answers({**ollama_entry(), "name": "Ollama"}):
            out["note"] = f"An Ollama server answers at {address}. Choose Ollama in Preferences, Providers to use its models in the Assistant tab."
    return out


def ollama_entry() -> dict:
    return providers.find(providers.normalised(config.section("providers")), "ollama") or {}


def ollama_words(path: str, env: dict) -> list[str]:
    chosen = ollama_entry().get("model")
    if chosen:
        return [path, "run", chosen]
    try:
        out = agent_lookup.run([path, "list"], env, OLLAMA_WAIT)
    except (OSError, ValueError, subprocess.SubprocessError, agent_lookup.CommandLineRefused):
        return [path, "list"]
    rows = [line.split()[0] for line in (out.stdout or "").splitlines()[1:] if line.strip()]
    return [path, "run", rows[0]] if rows else [path, "list"]


def status(fresh: bool = False) -> dict:
    if fresh or _cache["value"] is None or time.time() - _cache["at"] >= 60:
        _cache.update(at=time.time(), value={kind: _program(kind, fresh) for kind in PROGRAMS})
    claude = claude_code.info(fresh=fresh)
    return {"claude": {"installed": claude["installed"], "version": claude["version"], "signedIn": None,
                       "install": "" if claude["installed"] else agent_lookup.install("claude")}, **_cache["value"], "contract": CONTRACT}


def _servers(path: Path) -> dict:
    data = json.loads(path.read_text(encoding="utf-8") or "{}") if path.exists() else {}
    if not isinstance(data, dict) or not isinstance(data.get("mcpServers", {}), dict):
        raise OSError(f"{path} is not an MCP servers file FormSurface can read, so it was left alone")
    return data


def _entry(env: dict) -> dict:
    command, args = claude_code.launcher()
    return {"command": command, "args": args, "env": env}


def tab_file(folder: Path) -> Path:
    return folder / TAB_FILES[folder.parent.name]


def write_tab_entry(folder: Path, token: str) -> None:
    path = tab_file(folder)
    if folder.parent.name == "opencode":
        command, args = claude_code.launcher()
        server = {"type": "local", "command": [command, *args], "environment": {"FORMSURFACE_SERVICE": config.service_url(), TOKEN_VAR: token}, "enabled": True}
        _write_private(path, json.dumps({"$schema": "https://opencode.ai/config.json", "mcp": {TAB_ENTRY: server}}, indent=2) + "\n")
        return
    data = _servers(path)
    data.setdefault("mcpServers", {})[TAB_ENTRY] = _entry({"FORMSURFACE_SERVICE": config.service_url(), TOKEN_VAR: token})
    _write_private(path, json.dumps(data, indent=2) + "\n")


def remove_tab_entry(folder: Path, token: str) -> None:
    path = tab_file(folder)
    try:
        data = _servers(path)
        entry = data.get("mcpServers", {}).get(TAB_ENTRY)
        if not isinstance(entry, dict) or (entry.get("env") or {}).get(TOKEN_VAR) != token:
            return
        del data["mcpServers"][TAB_ENTRY]
        _write_private(path, json.dumps(data, indent=2) + "\n")
    except (OSError, ValueError):
        return


def cursor_config(folder: Path) -> None:
    path = folder / ".cursor" / "mcp.json"
    entry = _entry({"FORMSURFACE_SERVICE": "${env:FORMSURFACE_SERVICE}", TOKEN_VAR: "${env:" + TOKEN_VAR + "}"})
    try:
        data = _servers(path)
    except (OSError, ValueError):
        return
    if data.get("mcpServers", {}).get(TAB_ENTRY) == entry:
        return
    data.setdefault("mcpServers", {})[TAB_ENTRY] = entry
    _write_private(path, json.dumps(data, indent=2) + "\n")


def codex_args(literal: bool = False) -> list[str]:
    command, args = claude_code.launcher()
    key = f"mcp_servers.{TAB_ENTRY}"
    if literal:
        words = [claude_code.plain(command), *(claude_code.plain(a) for a in args)]
        if any("'" in w for w in words):
            raise agent_lookup.CommandLineRefused(f"The engine's path has a ' in it. {agent_lookup.REFUSAL}")
        listed = ",".join(f"'{a}'" for a in words[1:])
        return ["-c", f"{key}.command='{words[0]}'", "-c", f"{key}.args=[{listed}]",
                "-c", f"{key}.env_vars=['FORMSURFACE_SERVICE','{TOKEN_VAR}']", "-c", f"{key}.tool_timeout_sec=1800"]
    return ["-c", f"{key}.command={json.dumps(command)}", "-c", f"{key}.args={json.dumps(args)}",
            "-c", f'{key}.env_vars=["FORMSURFACE_SERVICE","{TOKEN_VAR}"]', "-c", f"{key}.tool_timeout_sec=1800"]


def start_words(kind: str, path: str) -> list[str]:
    try:
        return agent_lookup.start_argv([path] + (codex_args() if kind == "codex" else []))
    except agent_lookup.CommandLineRefused:
        if kind != "codex" or not agent_lookup.windows():
            raise
    return agent_lookup.start_argv([claude_code.plain(path)] + codex_args(literal=True))


def open_terminal(kind: str, cols: int, rows: int) -> dict:
    if kind not in PROGRAMS:
        raise KeyError(kind)
    found = _located(kind)
    if found.state != "runs":
        found = _located(kind, fresh=True)
    if found.state != "runs":
        raise LookupError(agent_lookup.sentence(found, agent_lookup.install(kind)))
    own = tab_folder(kind, secrets.token_hex(6)) if kind in TAB_FILES else None
    folder = own or claude_code.workdir()
    if kind == "cursor":
        cursor_config(folder)
    token = issue()
    try:
        env = _env(found.path, token)
        argv = agent_lookup.start_argv(ollama_words(found.path, env)) if kind == "ollama" else start_words(kind, found.path)
        if own:
            write_tab_entry(own, token)
        if kind == "opencode" and own:
            env[OPENCODE_VAR] = str(tab_file(own))
        session = terminal.open_session(str(folder), cols, rows, PROGRAMS[kind]["title"], argv, env, kind)
    except BaseException:
        revoke(token)
        if own:
            remove_tab_folder(own, token)
        raise
    session.on_close.append(lambda: revoke(token))
    if own:
        session.on_close.append(lambda: remove_tab_folder(own, token))
    return session.describe()


def title(kind: str) -> str:
    return "Claude Code" if kind == "claude" else PROGRAMS[kind]["title"]


def install_words(kind: str) -> list[str]:
    words = agent_lookup.install_argv(kind)
    if not words:
        raise LookupError(f"FormSurface has no install command for {title(kind)} on this computer")
    line = words[-1]
    if agent_lookup.windows():
        return words[:-1] + [f"Write-Host '> {line.replace(chr(39), chr(39) * 2)}'; {line}"]
    return words[:-1] + [f"printf '%s\\n' {shlex.quote('$ ' + line)}; {line}"]


def _forget_when_done(session: terminal.Session) -> None:
    def wait() -> None:
        while session.alive and session.id in terminal.SESSIONS:
            time.sleep(1.0)
        agent_lookup.forget()
        _cache["value"] = None
        claude_code._cache["value"] = None
    threading.Thread(target=wait, name=f"install-{session.id}", daemon=True).start()


def install_tab(kind: str, cols: int, rows: int) -> dict:
    if kind != "claude" and kind not in PROGRAMS:
        raise KeyError(kind)
    name = f"Install {title(kind)}"
    running = next((s for s in terminal.SESSIONS.values() if s.kind == "shell" and s.alive and s.title == name), None)
    if running is not None:
        return running.describe()
    session = terminal.open_session(str(Path.home()), cols, rows, name, install_words(kind), terminal.base_env(), "shell")
    _forget_when_done(session)
    return session.describe() | {"install": agent_lookup.install(kind)}
