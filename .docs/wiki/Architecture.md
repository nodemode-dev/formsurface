# Architecture

formsurface is five parts: a Rust engine that owns the GPU, a TypeScript editor around it, a Python service for files, a Tauri shell for the desktop, and an Android shell that carries the same service and window. Agents reach the editor through an MCP server, a batch runner and a Python API in `mcp/`.

## Top-level folders

| Folder | What it holds |
| --- | --- |
| `native/` | The Rust engine crates (`fs-core`, `fs-engine`), built to WebAssembly |
| `frontend/` | The editor (Vite, TypeScript): `frontend/src/main.ts`, `frontend/src/shell/`, `frontend/src/dock/`, `frontend/src/i18n/`, `frontend/src/styles/`, and the window smoke tests in `frontend/tests/window/` |
| `backend/` | The FastAPI service, its tests and requirements, and `backend/formsurface_android.py` |
| `mcp/` | The MCP server, the batch runner, the headless run and the Python API |
| `src-tauri/` | The desktop shell |
| `android/` | The Android shell ([[Android]]) |
| `setup/` | The scripts behind `./formsurface` and `formsurface.bat` |
| `agents/` | `agents/manifest.json`, the generated summary for agents |
| `.claude/skills/`, `.agents/skills/` | The painting and harness skills |
| `docs/` | `docs/PARITY.md` and the README images |

## Source paths

| Where | What lives there |
| --- | --- |
| `native/fs-core` | mesh, BVH and document types; no GPU code; has the engine's tests |
| `native/fs-engine` | every GPU resource, on wgpu; exposes the `Engine` class to JavaScript through wasm-bindgen; WebAssembly only |
| `frontend/src/engine/` | where `setup/build_engine` writes the engine's WebAssembly build (a git-ignored pkg folder) |
| `frontend/src/main.ts` | the editor: canvas, pointer handling, panels, document state |
| `frontend/src/shell` | commands, menus, palette, Home, dialogs, the dock adapter, Chat, themes, icons |
| `frontend/src/dock` | the Form family's shared agent dock module 2.3.1, copied unchanged from FormVis (hashes in `MANIFEST.json`) |
| `frontend/src/patina`, `backend/app/form_patina.py`, `backend/app/form_patina_routes.py`, `backend/app/form_presets` | FormMaterials: its window with the preset maker, installer, runner, routes and the 2,978 presets of the Form apps. The files keep the name of the program that draws, Patina by Kim2091. Family files, the same bytes in FormSurface, FormSculpt, FormShot and FormCraft |
| `frontend/src/ui/patina.ts`, `backend/app/patina.py` | what FormSurface does with a FormMaterials preset: the fill layer and the agent tools |
| `frontend/src/i18n` | English source strings and the language tables |
| `backend/app/main.py` | the FastAPI service: projects, maps, meshes, exports, version |
| `backend/app/project_library.py`, `backend/app/projects.py` | the project library behind Home |
| `backend/app/agent` | the command bus: terminals, the agent programs (Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama), Chat, preferences, the language model providers and the Assistant, keys through the shared `form_secrets.py`, events |
| `android/` | the Android app: Kotlin shell, Chaquopy runs `backend/formsurface_android.py`, a WebView shows the window |
| `backend/app/local_guard.py` | the loopback, Host and Origin checks on every request |
| `backend/app/ocio.py`, `backend/app/environments.py` | OpenColorIO and HDR environments |
| `mcp` | the MCP server, the batch runner and the Python API |
| `src-tauri/src` | the desktop shell: splash and reveal, the engine sidecar, the quit gate, text-field Edit routing |

## How painting flows

The editor never paints itself. It sends pointer positions to the engine's `stroke_begin`, `stroke_to` and `stroke_end`; the engine raycasts onto the mesh, spaces the stamps in world space and paints in UV space on the GPU. Compositing of the layer stack stays on the GPU too. The engine runs on WebGPU in the browser, with a WebGL 2 path; path tracing and the ray-traced bake need WebGPU.

## How a command or an agent call flows

1. A menu item, a key, the command palette or the Assistant names a command id; `frontend/src/shell/commands.ts` runs it, and the command changes the document through the engine. Every editor action is a command in `frontend/src/shell/app-shell.ts`.
2. File work (open a mesh, save a project, export maps, OpenColorIO, environments) goes to the service on 127.0.0.1:8766, which checks the loopback, Host and Origin on every request (`backend/app/local_guard.py`).
3. An agent calls a tool on the stdio MCP server (`mcp/server.py`). The server reaches the editor through the service, and only while Agent link is on; each tool runs as editor commands, one at a time, in the open window ([[Agents-and-MCP]]).

## How the desktop app starts

The shell shows the splash, starts the frozen service (a PyInstaller program built by `setup/freeze_backend`), waits until it listens, then opens the main window on the service's own page. A second launch is handed to the running window. Quit, Cmd+Q and the close button ask the page first; on quit the shell asks the service to stop before it ends it.

## Contract for changes here

- `fs-core` stays free of GPU code, and `fs-engine` is checked with `--target wasm32-unknown-unknown` only.
- The service binds 127.0.0.1 only, and every route passes the local guard.
- A file name from a request is validated before it touches the disk, and writes are atomic.
- Every editor action is a command in `frontend/src/shell/app-shell.ts`.

## Related

[[Getting-Started]] · [[Home-and-Projects]] · [[Agents-and-MCP]] · [[Android]] · [[Development-Workflow]]
