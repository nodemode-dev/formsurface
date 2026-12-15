from app.agent import agent_programs, config
from app.agent.commands import CommandError, command

KINDS = ", ".join(agent_programs.PROGRAMS)


@command("agents.status", "Agent Programs", {"fresh": {"type": "boolean"}}, mutates=False,
         description="Whether Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity and Ollama are installed on this computer, each with its version and an install line, and the dock contract version.")
def status(fresh: bool | None = None) -> dict:
    if config.android():
        return {"contract": agent_programs.CONTRACT}
    return agent_programs.status(bool(fresh))


@command("agents.open", "Open an Agent Program", {"kind": {"type": "string", "description": KINDS}, "cols": {"type": "integer"}, "rows": {"type": "integer"}}, mutates=False,
         description="Starts Codex, OpenCode, Grok Build, Cursor or Antigravity in a terminal tab of FormSurface's dock, connected to FormSurface's MCP tools with a token that ends when the tab closes, or Ollama with the model chosen in Preferences, Providers. The window only.")
def open_(kind: str, cols: int | None = None, rows: int | None = None) -> dict:
    try:
        return agent_programs.open_terminal(kind, max(10, min(int(cols or 100), 500)), max(4, min(int(rows or 30), 200)))
    except KeyError:
        raise CommandError(f"No agent program called {kind}; the dock offers {KINDS}", 400) from None
    except LookupError as exc:
        raise CommandError(str(exc), agent_programs.NOT_INSTALLED) from None
    except (OSError, ValueError) as exc:
        raise CommandError(str(exc), 400) from None


@command("agents.install", "Install an Agent Program", {"kind": {"type": "string", "description": "claude, " + KINDS}, "cols": {"type": "integer"}, "rows": {"type": "integer"}}, mutates=False,
         description="Runs the maker's install command for Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity or Ollama in a new terminal tab of FormSurface's dock (PowerShell on Windows, the login shell elsewhere), showing the command first. The window only.")
def install(kind: str, cols: int | None = None, rows: int | None = None) -> dict:
    try:
        return agent_programs.install_tab(kind, max(10, min(int(cols or 100), 500)), max(4, min(int(rows or 30), 200)))
    except KeyError:
        raise CommandError(f"No agent program called {kind}; the dock installs claude, {KINDS}", 400) from None
    except LookupError as exc:
        raise CommandError(str(exc), 404) from None
    except (OSError, ValueError) as exc:
        raise CommandError(str(exc), 400) from None
