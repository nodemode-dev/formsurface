# formsurface

formsurface is the Form family's 3D texture painting app. The brush hits the mesh in world space and paints into the UV textures on the GPU, in a stack of paint, fill and filter layers with masks, generators and baking, and it exports PBR maps for game engines and renderers. It runs in the browser, as a Tauri desktop app, and as an Android app that is still in testing, with a local service that holds projects and maps, and an MCP server so Claude Code, Codex, OpenCode, Grok Build, Cursor or Antigravity can paint in the editor you have open.

**Current version:** v0.76.0 · **Stack:** Rust and wgpu compiled to WebAssembly (engine), TypeScript and Vite (editor), Python and FastAPI (service), Tauri 2 (desktop shell), Kotlin with Chaquopy (Android shell) · **Platforms:** macOS, Windows, Linux, web (a browser with WebGPU or WebGL 2), Android (in testing)

## Where to go

| Page | What it covers |
| --- | --- |
| [[User-Manual]] | The user manual: every panel, menu and shortcut, and common tasks step by step, for people using FormSurface |
| [[Getting-Started]] | Install, boot, every launcher command, ports, the workspace folder, the download and the APK |
| [[Architecture]] | The engine, the editor, the service, the desktop and Android shells, with their source paths |
| [[Home-and-Projects]] | The Home screen, the project library, templates and Trash, the menu bar |
| [[Agents-and-MCP]] | Agent link, the MCP server and how each client connects, the dock, the batch runner and the Python API |
| [[Android]] | The Android shell, how the APK is built, what works and what does not |
| [[Development-Workflow]] | Repo rules, CI checks, commits and pull requests |
| [[Releasing]] | formcompiler, the version sites, the CHANGELOG |
| [[Troubleshooting]] | Known failure modes and their fixes |

The full documents live in the repository:

- [docs/PARITY.md](https://github.com/nodemode-dev/formsurface/blob/main/docs/PARITY.md): coverage against the reference painter, row by row.
- [README.md](https://github.com/nodemode-dev/formsurface/blob/main/README.md): what ships, and running from source.
- [CHANGELOG.md](https://github.com/nodemode-dev/formsurface/blob/main/CHANGELOG.md): what each version changed.

## Status at a glance

| Area | State | Note |
| --- | --- | --- |
| Painting, layers, masks, generators, baking | in use | on WebGPU, with a WebGL 2 path; path tracing and the ray-traced bake need WebGPU |
| Export, UDIM, texture sets | in use | very large export sizes need a GPU with the memory for them |
| Home, project library, menu bar | in use | in the browser and in the desktop app; the native menu bar on macOS |
| Desktop app | released | built and bundled for macOS (Apple silicon and Intel), Windows x64 and Linux x64 by formcompiler; no Linux or Windows arm64 build |
| Agents: MCP, batch, Python API | in use | Agent link is off by default; the MCP server is stdio only |
| Assistant and language model providers | in use, since v0.72.0 | off until turned on in Preferences, Providers |
| FormMaterials, 3,000 material presets (v0.76.0) | in use | not run on macOS, Windows or a graphics card |
| Android (Android 14 or later, arm64) | **in testing** | built by formcompiler's experimental job for each release and in the download index, but it has not been checked on a physical device |
| Parity with the reference painter | partial | check by check on https://formai.tools/benchmarks/formsurface/; this project's own list is `docs/PARITY.md` |
| Update checks in the desktop app | **not on** | the updater's public key is empty |

## Editing this wiki

The source of truth is `.docs/wiki/` in this repository. Edit pages there on a `docs/*` branch and merge them through a pull request. The `wiki` workflow (`.github/workflows/wiki.yml`) publishes the folder to the GitHub wiki on every push to `main` that touches `.docs/wiki/`, and can be run by hand. Direct edits in the GitHub wiki UI are overwritten at the next publish. The GitHub wiki must have one page created by hand once before the first publish; until then the workflow stops and says so.

Formatting rules for every page: full words, real paths, no emoji anywhere, no em dash (use the interpunct `·`, a comma, a colon or parentheses), versions written `v1.2.3` with dots, times in US Eastern.
