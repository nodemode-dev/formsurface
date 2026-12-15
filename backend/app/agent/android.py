"""What FormSurface for Android does not run, and the sentence it answers instead (CONTRACTS.md C5). Android does not let
an app start programs it downloads, so the terminal, Claude Code, Chat and the agent programs stay desktop only; agents
run in Termux from the dock's Termux tab, and the Assistant works with a provider."""

from app.agent import config

DESKTOP_ONLY = frozenset({"terminal.open", "terminal.restart", "claudecode.open", "chat.send", "chat.adopt", "agents.open", "agents.install"})
REFUSAL = ("FormSurface for Android has no terminal of its own, and Claude Code, Chat and the agent programs do not run inside it. "
           "Claude Code, Codex, OpenCode and Grok Build run in Termux: the Termux tab of the dock lists the ones it finds there, "
           "and the Assistant tab works with the provider chosen in Preferences, Providers.")


def refused(cid: str) -> str | None:
    return REFUSAL if config.android() and cid in DESKTOP_ONLY else None
