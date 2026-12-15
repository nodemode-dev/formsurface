---
name: android-providers-menus
description: FormSurface for Android, the language model providers and the Assistant, the agent dock's programs, and the titlebar and menus on each system. Load for android/, setup/build_android, backend/formsurface_android.py, Preferences Providers, the Assistant tab, OpenCode, Ollama or Grok Build in the dock, Termux agents, the own titlebar on Linux and Windows, the Linux desktop titlebar setting, or the macOS global menu.
---

# Android, providers and menus

## Android (group A)

- `android/` is FormPDF's shell with FormSurface's names (`ai.nodemode.formsurface`, minSdk 34, arm64-v8a). Chaquopy runs `backend/formsurface_android.py`, which starts the engine on a free loopback port in the app's process and answers its address and window key; `MainActivity.kt` shows the window in a WebView and injects `window.__FORM_PLATFORM__` and the window key at document start.
- `Termux.kt`, `EngineProvider.kt` and `SecretKey.kt` are the family's shared files. Change only their package line; fixes go to the shared copies first. `EngineProvider.clear()` runs on stop, failed start and engine exit; the manifest declares no permission of its own.
- The paint engine is the same WebAssembly build: WebGPU where the WebView offers it, WebGL 2 otherwise. On WebGL 2 the path tracer and ray-traced bake are off and the GPU line says so; do not add a CPU painter.
- Desktop-only commands are refused by the engine (`app/agent/android.py`, 501 with one sentence) and shown off with the reason in menus (`ANDROID_OFF` in `shell/app-shell.ts`). The dock on Android has no program tabs: Assistant, Termux (only the agents Termux reports, or the two setup steps) and Ollama by address.
- Files: VIEW and SEND take `content:` only, 1 GB cap, copied into the workspace `meshes` folder and opened through `__formsurfaceOpen`. Exports are copied out through the `saveFolder` bridge; blob downloads go through `saveData`.
- Build with `setup/build_android [VERSION]`; pydantic-core is built by `setup/android_wheels.py`.

## Providers and the Assistant (C2)

- `backend/app/agent/providers.py` holds the nine presets and custom entries; stored as `providers` and `assistant` in `prefs.json`. Keys only through `app/agent/keys.py` (the shared `form_secrets.py`), never in prefs, logs or child environments.
- OpenCode's preset is `https://opencode.ai/inference/openai/v1`; `gpt-` models use `/responses`, models the list marks Anthropic-compatible use `/inference/anthropic/v1/messages`, the rest chat completions. A stored `https://opencode.ai/zen/v1` keeps working.
- The window talks to it through the command bus: `providers.get`, `providers.set`, `providers.key`, `providers.models`, `providers.answers`, `assistant.ask`. The Assistant tab (`shell/assistant.ts`) turns the menu commands into tools and runs the ones the model asks for; it is off until Preferences, Providers turns it on.

## Agent dock (C3)

- The shared finder and dock module are hash-locked. OpenCode and Ollama are registered at run time in `app/agent/agent_extra.py`; Grok's label is Grok Build (adapter `strings`). OpenCode tabs get `formsurface_tab` in an `opencode.json` of their own folder through `OPENCODE_CONFIG`.

## Titlebar and menus (C4)

- One command list in `shell/app-shell.ts` feeds the in-window menu bar, the macOS menu bar, the palette, shortcuts and the Assistant.
- macOS: global menu only, decided in the boot script in `index.html` before the first paint. Never draw a menu bar in a macOS window.
- Linux and Windows: the window is built undecorated (`src-tauri/src/titlebar.rs`); the topbar is the titlebar with the caption buttons and resize edges from `index.html` and `shell/titlebar.ts`. Linux has View, Use the Desktop's Titlebar, saved in `titlebar.json` and read before the window is built.
- Android: the full menu row on every form factor, scrolling sideways on a narrow phone.
