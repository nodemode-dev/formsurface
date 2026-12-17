# Getting Started

## Requirements

Rust through rustup, Node 22.12 or later, Python (the README's "Run it from source" section names the version), and a browser with WebGPU or WebGL 2. `./formsurface doctor` checks the toolchain, the builds and the running service.

## Install and boot

```
./formsurface install      # wasm target, wasm-bindgen, service venv, editor packages, engine build
./formsurface              # service on 127.0.0.1:8766; open the claim link it prints (http://localhost:5176/#claim=...)
```

Windows: `formsurface_oc_install.bat`, then `formsurface.bat`.

## Every command

| Command | What it does |
| --- | --- |
| `./formsurface` or `./formsurface boot` | builds the engine if needed, then the service and the editor together |
| `./formsurface backend`, `./formsurface frontend` | one half only |
| `./formsurface engine` | rebuild the Rust engine into the git-ignored pkg folder under `frontend/src/engine/` |
| `./formsurface build`, `./formsurface serve` | build the engine and the editor, serve the built editor from the service |
| `./formsurface mcp` | the MCP server over stdio |
| `./formsurface batch FILE` | run a JSON list of tool calls against the linked editor (`--headless` runs without an open editor) |
| `./formsurface script FILE` | run a Python script that imports `formsurface_api` |
| `./formsurface claude` | Claude Code in this terminal, connected to the MCP server |
| `./formsurface install-desktop`, `./formsurface desktop dev`, `./formsurface desktop build` | the Tauri desktop app (`desktop build` is `./build_app`) |
| `./formsurface freeze` | freeze the service into the desktop sidecar |
| `./formsurface doctor` | checks |
| `./formsurface agents install`, `agents sync`, `agents check` | set up Claude Code, Codex, OpenCode, Cursor, Antigravity and Grok Build for your user; mirror the skills and write the manifest; check them ([[Agents-and-MCP]]) |

The Windows twin, `formsurface.bat`, takes the same commands (`boot`, `install`, `engine`, `backend`, `frontend`, `build`, `serve`, `mcp`, `batch`, `script`, `claude`, `agents`, `install-desktop`, `desktop dev`, `desktop build`, `freeze`, `doctor`).

## Building the desktop app

```sh
./formsurface install-desktop   # Tauri toolchain and the service's desktop packages
./formsurface desktop dev       # the desktop window from source
./build_app                     # build and bundle the desktop app here (same as ./formsurface desktop build)
```

On Windows: `formsurface.bat install-desktop`, then `formsurface.bat desktop build`.

## Download the app

People who only want to use FormSurface download it: the README's Download table links the macOS, Windows and Linux builds on formai.tools (https://formai.tools/get/formsurface/macos, and the same address ending in windows or linux). Every build is compiled and released from formcompiler.

## The Android APK

formcompiler's experimental Android job builds `formsurface-<version>-android-arm64.apk` for Android 14 or later on 64-bit Arm (`arm64-v8a`); the v0.72.1 APK is in the download index beside the desktop files. Install it by opening it on the device and allowing installs from that source. It has not been checked on a physical device. To build it yourself, see [[Android]].

## Ports and folders

The service listens on 127.0.0.1:8766 (`FORMSURFACE_PORT`), the Vite editor on localhost:5176. Open the editor from the claim link the service prints in the terminal: the code in it is what lets that tab hold the window key, and it is printed only to a terminal, never to a log or a pipe. From source the workspace folder is a folder named workspace in the repository, created on first run; `FORMSURFACE_DATA` moves it. It holds meshes, images, environments, exports and the projects folder, the project library that Home lists.

## First paint

On Home choose a template, or drop a mesh with UVs (glTF, GLB, OBJ, FBX, USD, PLY or Collada). Paint on the model, add layers in the Layers tab, then File, Save Project. The project appears under Recent on Home with a preview. See [[Home-and-Projects]] next, and the [[User-Manual]] for every panel and menu.
