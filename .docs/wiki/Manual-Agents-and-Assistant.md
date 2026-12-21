# Manual: Agents, the Assistant and the Dock

Asking an AI to paint for you: the Assistant, the agent dock, Agent link and outside agents. Back to [[User-Manual]].

## Agent link

**Agent link**, in the top bar (also Agent > Agent Link), is off by default. While it is off, nothing an agent sends reaches the open window. Opening an agent program's tab in the dock turns it on. Everything an agent does runs as FormSurface's own commands in the open window, where you see each change and can undo it.

## The agent dock

**Agent > Terminal** (Ctrl+J, Cmd+J on a Mac) opens the dock at the bottom of the window; it can also sit on the right.

| Tab | How to open it | What it is |
| --- | --- | --- |
| Terminal | Agent > Terminal, New Terminal | A shell |
| Claude Code | Agent > Claude Code (Shift+Ctrl+J) | Claude Code, connected to FormSurface's tools |
| Chat | Agent > Chat with Claude (Alt+Ctrl+J) | A chat that paints through the same tools |
| Codex, OpenCode, Grok Build, Cursor, Antigravity | The Agent menu | Each program, connected with a token that ends when the tab closes |
| Ollama | Agent > Ollama | Runs the model chosen for Ollama in Preferences, Providers |
| Assistant | Window > Assistant | FormSurface's own assistant (below) |

A program that is not installed has an Install command in the Agent menu (Install Claude Code, Install Codex, Install OpenCode, Install Grok Build, Install Cursor, Install Antigravity, Install Ollama): it runs the maker's installer in a new terminal tab, with the command shown, and opens the program when it is done.

Preferences > AI agents sets the Claude Code program, the folder it starts in, and a first message. The dock's short tour shows once, the first time you open the dock; **Show agent dock tour again** in the same section brings it back.

## The Assistant

The Assistant is a tab of the dock: ask it in words, and it runs FormSurface's own commands, the ones in the menus, in the open window. It is off until you set up a provider in **Preferences > Providers**:
1. Edit > Preferences... (Ctrl+comma).
2. Under Providers, choose OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama, LM Studio, or your own OpenAI-compatible address.
3. Pick or type the model and paste the key.

Keys stay in your system's password store (or, where there is none, an encrypted file only your account can read) and are sent only to their own provider.

## Outside agents

Claude Code, Codex, OpenCode, Grok Build, Cursor and Antigravity started outside FormSurface can paint in the window you have open.
1. Run FormSurface and press Agent link.
2. In the FormSurface folder, run `./formsurface agents install` once; it registers FormSurface with all six programs for your account. Inside the FormSurface folder they are already set up.
3. Ask the agent to paint. It checks the window first, then works one idea per layer.

**Agent > Connect an Outside Agent...** (also in Help) shows how to connect a program by hand. The installed desktop app answers `formsurface mcp`, so an agent can start its tools with no window.

If an agent asks to open another project while yours has unsaved changes, FormSurface shows its Discard Changes dialog naming the project the agent asked for. Discard Changes opens it; Cancel, or no answer within two minutes, refuses the agent's request and keeps your work.

## Batches and scripts

`./formsurface batch job.json` runs a list of tool calls; `./formsurface script job.py` runs a Python script. Both take `--headless` to run with no open window. See [[Agents-and-MCP]].

## On Android

The dock has the Assistant, a Termux tab that starts Claude Code, Codex, OpenCode or Grok Build inside Termux, and Ollama by Address. The other programs, the terminal and Chat are desktop only ([[Manual-Android-and-Touch]]).

## Related

[[Agents-and-MCP]] · [[Manual-Settings-and-Shortcuts]]
