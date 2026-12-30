<p align="center">
  <img src="assets/app-icon/formsurface-256.png" width="128" height="128" alt="FormSurface icon: a sculpted head bust in the Form family icon style">
</p>

<h1 align="center">FormSurface</h1>

<p align="center">
  <b>3D texture painting; paint straight onto the model, layer by layer.</b><br>
  Projection painting, fill layers, generators and baking,<br>
  with PBR export for game engines and renderers. Local-first, no account, and agents can paint too.
</p>

<p align="center">
  <img alt="version 0.76.0" src="https://img.shields.io/badge/version-v0.76.0-eef0f4?style=flat-square">
  <img alt="Rust and wgpu" src="https://img.shields.io/badge/engine-Rust%20%2B%20wgpu-b7410e?style=flat-square&logo=rust&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/editor-TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="macOS, Windows, Linux" src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-native-2f7bf5?style=flat-square">
  <img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-3a3a3a?style=flat-square">
  <img alt="Status: Live - v0.76.0" src="https://img.shields.io/badge/status-Live%20--%20v0.76.0-2ea043?style=flat-square">
</p>

<p align="center">
  <a href="https://formsurface.formai.tools/"><b>Download FormSurface on formai.tools</b></a> ·
  <a href="#run-it-from-source">Run it from source</a>
</p>

<br>

<p align="center">
  <img src="docs/images/formsurface-hero.webp" alt="A soft grey plaster head bust with an orange, coral and crimson paint over the back of the hair, a magenta to violet band with thin drips across the lower face and a violet patch on the plinth corner, lit in a soft dark studio against a charcoal-navy backdrop, with the Layers tab open on the right" width="100%">
  <br>
  <sub>The FormSurface icon recreated in the app: the icon's own paint projected from the camera onto a grey plaster bust as one fill layer, lit by a soft dark studio environment. The Layers tab lists the stack.</sub>
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#everything-in-the-box">In the box</a> ·
  <a href="#built-for-agents">Agents</a> ·
  <a href="#under-the-hood">Under the hood</a> ·
  <a href="#download">Download</a> ·
  <a href="#run-it-from-source">Run from source</a>
</p>

<br>

<table>
  <tr>
    <td width="25%" valign="top">
      <h3>Paint in 3D</h3>
      The brush hits the mesh in world space and writes into the UV textures, so strokes cross seams without stretching.
    </td>
    <td width="25%" valign="top">
      <h3>Layers that stay editable</h3>
      Paint, fill and filter layers with masks, folders, generators and blend modes, all undoable.
    </td>
    <td width="25%" valign="top">
      <h3>Export for any engine</h3>
      PBR map templates for Unreal, Unity, Godot, Blender, glTF and more, in PNG, TIFF, EXR, PSD and others.
    </td>
    <td width="25%" valign="top">
      <h3>Agent-ready</h3>
      The same editor is driven by an MCP server, a JSON batch runner and a Python API.
    </td>
  </tr>
</table>

<br>

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/formsurface-knot.jpg" alt="A chrome torus knot painted with red, orange and yellow layers over a sea backdrop, with the Filter Layer sliders open" width="100%">
      <br><sub>A torus knot with painted layers and a filter layer, against a sea HDRI.</sub>
      <h3>Filter layers and generators</h3>
      Filter layers apply blur, levels, hue, posterize and more over the stack. Generators drive fills and masks from the mesh itself.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/formsurface-display.webp" alt="The Display tab with exposure, view transform, environment, path tracing and post effects beside a painted bust in a dark studio" width="100%">
      <br><sub>The Display tab: view transform, HDR environment, path tracer and post effects.</sub>
      <h3>Lit like the final render</h3>
      Judge the paint under an HDR environment, with ACES, AgX or OpenColorIO view transforms and an optional path tracer.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/formsurface-export.webp" alt="The Export tab with template, format, bit depth and padding settings beside a painted bust in a dark studio" width="100%">
      <br><sub>The Export tab, with the Python panel above it.</sub>
      <h3>Export templates</h3>
      Pick an engine template or build your own from any source per channel, then write one set of maps per texture set.
    </td>
    <td width="50%" valign="top">
      <h3>Texture sets, UDIM and baking</h3>
      One texture set per material, split per UDIM tile, each with its own layers and undo. Bake ambient occlusion, curvature and thickness from the mesh, or normals and IDs from a high-poly model.
    </td>
  </tr>
</table>

## Everything in the box

- **Brush and tools:** Paint · Eraser · Polygon fill · Clone · Path · Mirror and radial symmetry · Stencil · Quick mask · Lasso fill · 2D UV view
- **Layers and materials:** Paint, fill and filter layers · Folders · Masks and mask effects · Generators · Intelligent materials and masks · Layer instances
- **FormMaterials:** 3,000 seamless material presets on 25 shelves (stone, wood, tiles, brick, cloth, metal, ground and more) as fill layers with every map. Change one with sliders, colours, depth and scale, save it as your own preset, share it as a file, or start from a photo. The program that draws them is downloaded when you press its button; every Form app shares the one copy. Not on Android
- **Formats:** opens glTF, GLB, OBJ, FBX, USD, PLY, Collada (meshes need UVs) · saves PNG, TIFF, EXR, HDR, JPEG, PSD
- **Home and projects:** Home with recent projects and their previews · seven starting templates · a project library with duplicate, Trash and restore · projects keep their mesh

The interface is available in English and 25 more languages, with the family's 26 themes (FORM-DARK first), 13 more looks and an interface size from 50 to 200%, and every command is in one registry shared by the menus, the palette, the keyboard and the Assistant.

### Menus and the titlebar

- **Linux and Windows:** FormSurface draws its own titlebar: the app icon, the menus, the project's name in the middle, and minimise, maximise or restore and close at the right. Drag it by its empty space, double-click to maximise, and on Linux resize from any edge.
- **Linux:** View, Use the Desktop's Titlebar puts your desktop's own titlebar back, with the menus in a row under it; it takes effect for the window being built.
- **macOS:** the menus live only in the menu bar at the top of the screen, never inside the window.

### Providers and the Assistant

Preferences, Providers holds the language model providers: OpenCode, OpenCode Go, Anthropic, OpenAI, xAI, Google, OpenRouter, Ollama and LM Studio, and any OpenAI-compatible address of your own, each with its model (typed, or picked from its list) and its key. Keys stay in your system's password store; where there is none, in an encrypted file only your account can read, with its key kept apart in your config folder. A key is sent only to its own provider's address.

The Assistant (Window, Assistant) is a tab of the agent dock: ask it in words and it runs FormSurface's own commands, the ones in the menus, in the open window, where you see every change and can undo it. It is off until you turn it on in Preferences, Providers.

### FormSurface for Android

FormSurface runs on Android 14 and newer (arm64): the same window and engine, in an Android app. Wide windows with a mouse get the desktop layout, tablets a touch-sized one, phones a single column; the full menu row is there on every size and scrolls sideways on a narrow phone. Painting runs on the GPU through WebGPU where the Android System WebView offers it and WebGL 2 otherwise; on WebGL 2 the path tracer and the ray-traced bake are off, large textures are slower, and the status bar says so. Meshes open from the Files app or from Share, exports are copied to a folder you pick, and screenshots and single files are saved where you choose. Claude Code, Codex, OpenCode and Grok Build run in Termux, started from the dock's Termux tab once Termux allows it (the tab shows the two steps); Ollama is reached by its address. The terminal, Chat, OpenColorIO configs and the MCP server are desktop only. Build it with `setup/build_android`; see [`android/README.md`](android/README.md).

## Built for agents

An MCP server with 71 `formsurface_*` tools drives the editor you have open; a JSON batch runner and a Python API reach the same tools.

```sh
./formsurface batch job.json                 # run a list of tool calls against the linked editor
./formsurface batch --headless job.json      # start the service, editor and a windowless browser, run, stop
./formsurface script job.py                  # Python with the formsurface_api package importable
./formsurface run mcp                        # MCP server on stdio for Claude Code and other clients (./formsurface mcp is the same)
./formsurface run mcp --check                # one line of JSON: that server's name, version, tool count and transports
```

The installed desktop app answers the same way: `formsurface run mcp` (`FormSurface.app/Contents/MacOS/formsurface run mcp` on a Mac) starts its MCP server on stdio with no window.

`.mcp.json`, `.codex/config.toml` and `.cursor/mcp.json` are already wired in this repo, and the skills live in `.claude/skills` and `.agents/skills`. Press **Agent link** in the editor to let agents in; it is off by default. See [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md).

The agent dock (Agent, Terminal, or Ctrl+J; Cmd+J on a Mac) holds a shell, Chat, the Assistant and tabs that run the real Claude Code, Codex, OpenCode, Grok Build, Cursor and Antigravity programs installed on your computer, each already connected to FormSurface's MCP server with a token that ends when its tab closes, and Ollama with the model chosen in Preferences, Providers. Opening one of them turns Agent link on. A program that is not installed shows its install line and an Install button, which runs its maker's installer in a new tab and opens the program when it is done; the Agent menu and the palette have Install commands too. The dock sits at the bottom of the window or in a column at its right.

```sh
./formsurface agents install --dry-run       # say what registering the MCP server would change
./formsurface agents install                 # register it with Claude Code, Codex, OpenCode, Cursor, Antigravity and Grok Build
./formsurface agents sync                    # mirror .claude/skills into .agents/skills, write agents/manifest.json
./formsurface agents check                   # check the skills, the MCP configs, the manifest and the dock module
```

`install` keeps every other entry in each program's settings, changes nothing on a second run and leaves alone a `formsurface` server it did not write.

## Under the hood

- **GPU engine in Rust:** wgpu on WebGPU in the browser, with a WebGL 2 fallback; painting and compositing stay on the GPU.
- **Editor in TypeScript:** Vite, with three.js used only for its file loaders.
- **Service in Python:** FastAPI saves projects and maps, runs OpenColorIO, keeps provider keys, and hosts terminals and the agent programs (Claude Code, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama).
- **Android app in Kotlin:** Chaquopy runs the same service inside the app and a WebView shows the window (`android/`).
- **Tested:** pytest suites for the service, MCP bridge, versions and release profiles, plus window tests for the editor.

<!-- formbench:start -->
## FormBench

<p>
  <a href="https://formai.tools/benchmarks/formsurface/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://formai.tools/benchmarks/formsurface/score-dark.svg">
      <img src="https://formai.tools/benchmarks/formsurface/score.svg" alt="FormSurface's current FormBench scores: Parity and Beyond" width="720">
    </picture>
  </a>
</p>

How FormSurface compares with what it replaces and with its open rivals, check by check: [formai.tools/benchmarks/formsurface](https://formai.tools/benchmarks/formsurface/). The picture always shows the newest scores.
<!-- formbench:end -->

## Download

| Platform | Download | Release |
|---|---|---|
| macOS | [Download FormSurface for macOS](https://formai.tools/get/formsurface/macos) | [FormSurface releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formsurface-v&expanded=true) |
| Windows | [Download FormSurface for Windows](https://formai.tools/get/formsurface/windows) | [FormSurface releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formsurface-v&expanded=true) |
| Linux | [Download FormSurface for Linux](https://formai.tools/get/formsurface/linux) | [FormSurface releases on FormCompiler](https://github.com/nodemode-dev/formcompiler/releases?q=formsurface-v&expanded=true) |

All FormSurface builds are compiled and released from [FormCompiler](https://github.com/nodemode-dev/formcompiler); this repo holds the source.

## Run it from source

Prefer it in your browser, or want to contribute? Run the web UI straight from this repo. **Requires:** Rust (rustup), Node 22.12+, Python 3.12+, and a browser with WebGPU (Chrome, Edge, Safari 26, Firefox on Windows or macOS) or WebGL 2.

```sh
git clone git@github.com:nodemode-dev/formsurface.git
cd formsurface
./formsurface install     # wasm target, wasm-bindgen, backend venv, npm packages, engine build
./formsurface             # backend and editor; open the claim link it prints (http://localhost:5176/#claim=...)
```

`./formsurface desktop dev` opens the desktop window instead, after `./formsurface install-desktop`.

On Windows run `formsurface_oc_install.bat`, then `formsurface.bat`. Open the editor from the claim link the service prints in its console (http://localhost:5176/#claim=...); the service is at http://127.0.0.1:8766; `FORMSURFACE_DATA` moves the workspace folder (meshes, images, environments, exports).

> [!IMPORTANT]
> **Status:** built and released for macOS, Windows and Linux. Coverage against its reference painter is tracked in [`docs/PARITY.md`](docs/PARITY.md); a few capabilities are partial.
**Contributing:** branch from `main`, keep changes to source here, and leave packaging and releases to formcompiler. See [`CONTRIBUTING.md`](CONTRIBUTING.md), [`.docs/BRANCHING.md`](.docs/BRANCHING.md) and [`CLAUDE.md`](CLAUDE.md).

Repository map: `native/` (Rust engine), `frontend/` (editor), `backend/` (service), `mcp/` (MCP, batch and Python API), `src-tauri/` (desktop shell), `android/` (Android shell). Docs: [`docs/PARITY.md`](docs/PARITY.md), [`.docs/wiki`](.docs/wiki), [`CHANGELOG.md`](CHANGELOG.md) · Agents: [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md)

<br>

---

## Maintainers

| Maintainer | Role |
|---|---|
| [@nodemode-ai](https://github.com/nodemode-ai) | Owner |
| [@gbarnai](https://github.com/gbarnai) | Co-owner |

Code owners are set in [`.github/CODEOWNERS`](.github/CODEOWNERS).

## License

FormSurface is licensed under the Apache License 2.0 ([`LICENSE`](LICENSE), SPDX `Apache-2.0`). Copyright 2026 NodeAgentc, Inc. Third-party notices: [`NOTICE`](NOTICE) (what each component is and why) and [`THIRD-PARTY-NOTICES.txt`](THIRD-PARTY-NOTICES.txt) (their full licence texts).

<sub>Screenshot content: the bust is the model the FormSurface icon is made from; the studio lighting and backdrop are a generated environment made for these shots, and the sea backdrop of the torus knot shot is a CC0 HDRI from Poly Haven. Adobe, Substance 3D Painter and Photoshop are trademarks of Adobe, named only for compatibility; FormSurface is not affiliated with or endorsed by Adobe.</sub>
