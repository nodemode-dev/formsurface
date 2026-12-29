# Agents and MCP

An agent paints in the editor the person has open. Nothing reaches the editor until the person presses Agent link in the top bar; it is off by default. `agents/manifest.json` is the generated summary of what FormSurface offers agents: 71 MCP tools (8 that only read, 63 held behind Agent link), one transport (stdio), the two skills (`formsurface-painting` and `formsurface-harness`) and the agent dock. There is no extension host.

## Transport

FormSurface's MCP server is stdio only. `./formsurface run mcp` (`mcp/launch`; `mcp` alone is the same) starts the service on 127.0.0.1:8766 when it is down and then runs `mcp/server.py`, which talks to the editor through the service. The installed desktop app answers `formsurface run mcp` the same way, with no window, and so does its engine, `formsurface-engine run mcp`. Adding `--check` prints the server's name, version, tool count and transports as one line of JSON and ends. There is no HTTP MCP endpoint, so nothing outside this computer can reach the tools, and the Android app has no MCP server.

## Connecting each client

| Client | Inside this repository | From any folder (`./formsurface agents install`) |
| --- | --- | --- |
| Claude Code | `.mcp.json`; `./formsurface claude` starts it already connected; `.claude-plugin/plugin.json` packs the server and skill as a plugin | registered for your user |
| Codex | `.codex/config.toml` (30 minute tool timeout) | `~/.codex/config.toml` |
| Cursor | `.cursor/mcp.json` | `~/.cursor/mcp.json` |
| OpenCode | the dock's OpenCode tab, connected on its own | `~/.config/opencode/opencode.json` (`$XDG_CONFIG_HOME` when set) |
| Grok Build | `.mcp.json`, which Grok Build reads too; the dock's Grok Build tab | `[mcp_servers.formsurface]` in `~/.grok/config.toml` (`$GROK_HOME/config.toml` when set) |
| Antigravity | the dock's Antigravity tab | `~/.gemini/config/mcp_config.json` |

`./formsurface agents install [claude codex opencode cursor antigravity grok]` sets up the named clients (all six by default), backs each file up first, keeps every other entry, and leaves alone a `formsurface` server it did not write; `--dry-run` says what it would change. `./formsurface agents sync` mirrors `.claude/skills` to `.agents/skills` and writes the manifest; `./formsurface agents check` fails on drift.

## The dock

The agent dock (`frontend/src/dock/`, the family's shared module, adapted by `frontend/src/shell/dock-adapter.ts`) opens at the bottom or on the right with Ctrl+J (Cmd+J on a Mac). Its tabs: Chat, Terminal, Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama and the Assistant. Each program tab is connected with a token that ends when the tab closes, and opening one turns Agent link on. A program that is missing has an Install button. On Android the dock has the Assistant, a Termux tab and Ollama by Address instead ([[Android]]).

| Where | What lives there |
| --- | --- |
| `mcp/server.py` | the MCP server: 71 `formsurface_*` tools over stdio |
| `mcp/launch` | what `./formsurface mcp` runs: starts the service on 127.0.0.1:8766 when it is down, then the server |
| `mcp/batch.py`, `mcp/headless.py` | the JSON batch runner and the headless run (service, editor and a windowless browser) |
| `mcp/formsurface_api`, `mcp/run_script.py` | the Python API and `./formsurface script` |
| `.mcp.json`, `.codex/config.toml`, `.cursor/mcp.json` | the MCP registration for Claude Code, Codex and Cursor |
| `.claude/skills/formsurface-painting`, `.agents/skills/formsurface-painting` | the painting skill and its tool reference |
| `.claude-plugin/plugin.json` | the same server and skill as a Claude Code plugin |

## Setting up

1. Run `./formsurface` and open the claim link it prints (http://localhost:5176/#claim=...).
2. Press Agent link in the top bar.
3. Start the agent in this folder. Claude Code reads `.mcp.json`, Codex reads `.codex/config.toml`, Cursor reads `.cursor/mcp.json`; each runs `./formsurface mcp`. `./formsurface claude` starts Claude Code already connected, with a 30 minute limit per tool call.

To use an agent outside this folder, `./formsurface agents install` registers the server for your user with Claude Code, Codex, OpenCode, Cursor, Antigravity and Grok Build (Grok's entry goes in `~/.grok/config.toml` and OpenCode's in `~/.config/opencode/opencode.json`, each backed up first; `--dry-run` first says what it would change). Inside the window, the agent dock (Ctrl+J, Cmd+J on a Mac) runs the same six programs in tabs, each connected with a token that ends when its tab closes, and opening one turns Agent link on; it also runs Ollama with the model chosen in Preferences, Providers, and holds the Assistant, which drives the window's own commands through a language model provider. On Android the dock offers the Assistant, the agents Termux has, and Ollama by its address.

## The flow

`formsurface_status` first: it reports the texture sets, layers, brush and camera, or says that no editor is linked. Then one idea per layer: set the base material, add a layer or a fill layer, bake the mesh maps once and drive wear with generators, take a screenshot, paint strokes with viewport points, check from a second angle, save the project, export the maps. The skill's tool reference, `.claude/skills/formsurface-painting/references/tools.md`, lists every tool with its arguments.

## FormMaterials

`formsurface_formmaterials_info` reads what FormMaterials has (the shelves of its 3,000 presets, the presets that have given words, guide and nodes), `formsurface_formmaterials_preview` draws a preset and answers the picture, and `formsurface_formmaterials_apply` puts one on the model as a fill layer or into a fill layer that is there. An agent may change a preset or write a recipe of its own: the preview answers mistakes with their line, and an id that `formsurface_formmaterials_apply` takes; with `name` it is saved on the person's shelf My presets. Only the person can download FormMaterials, from the window; until then the tools say so. The service answers the first two itself (`backend/app/patina.py`), so they work before a mesh is open.

## Unsaved painting

An agent never throws away painting the person has not saved. When `formsurface_open_project` would replace a document with unsaved changes, the window shows its Discard Changes dialog with a line naming the project the agent asked for, and the agent's call waits. Discard Changes opens the project. Cancel, or no answer within the call's `answer_within_seconds` (120 by default), refuses the call and leaves the document as it was. Other agent calls wait while the dialog is open. A document with no unsaved changes opens without asking. A name that is not a saved project is refused without asking.

## Without an open editor

`./formsurface batch --headless job.json` and `./formsurface script --headless job.py` start the service, the editor and a windowless Chrome, Chromium or Edge, run, and stop what they started.

## Contract for changes here

- Tool names, their arguments, routes such as `/api/smart-masks` and the `formsurface-smart-asset` file format stay as they are, so agents, scripts and shared files keep working.
- A new tool is added to `mcp/server.py` and to the tool reference in both skill folders in the same change, and its handler in the editor refuses an unknown layer id instead of reporting success.
- Commands run one at a time in the editor, and a stroke is always closed.
