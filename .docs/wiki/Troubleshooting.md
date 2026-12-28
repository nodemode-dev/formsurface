# Troubleshooting

Real failure modes, taken from `CHANGELOG.md`, the HASHOUT logs and the Android notes, each with its fix.

## Running from source

| Symptom | Cause | Fix |
| --- | --- | --- |
| The editor says the window was not opened from the claim link | Only the tab opened from the claim link the service prints holds the window key | Open the `http://localhost:5176/#claim=...` link printed in the terminal that started `./formsurface`; the link is printed only to a terminal, never to a log or a pipe. Started without a terminal, set `FORMSURFACE_CLAIM_CODE` |
| The editor shows nothing or the engine is missing | The WebAssembly engine has not been built | `./formsurface engine` (or `./formsurface install` on a fresh checkout); `./formsurface doctor` checks the toolchain, the builds and the running service |
| `./formsurface batch` or `script` says to run install first | The service's virtual environment does not exist yet | `./formsurface install` |
| An agent's tools answer that no editor is linked | Agent link is off | Press Agent link in the top bar (opening a program tab in the dock also turns it on) |
| An agent's call to open a project waits, then is refused | The open document has unsaved changes and nobody answered the Discard Changes dialog within `answer_within_seconds` (120 by default) | Answer the dialog in the window, or save first |
| The service suite fails on versions | A version site disagrees with the others | Bump every site in [[Releasing]] in one commit |
| The path tracer or the ray-traced bake is greyed out | The browser has no WebGPU, so the engine runs on WebGL 2 | Use a browser with WebGPU (Chrome, Edge, Safari 26, Firefox on Windows or macOS) |
| The engine stops after a GPU reset | The GPU device was lost | Since v0.62.0 the engine reports it and the editor starts the engine again. The layers and bakes of every texture set are cleared, and since v0.73.2 a dialog says so; open the saved project to get back what was saved |
| Exporting texture maps failed with "Unexpected map file" | The file name template held a character such as `#`, or the finished name was longer than 80 characters | Since v0.73.2 such characters become underscores and a name that is too long is named in the message; shorten the template, the material name or the mesh name |
| An agent's call to save a project is refused because the name already exists | Another saved project has that name | Since v0.73.2 an agent cannot save over a project that is not open; have it save under a new name, or open that project first |

## Desktop app

| Symptom | Cause | Fix |
| --- | --- | --- |
| The Linux AppImage crashed at start on a Wayland desktop | It loaded its own bundled Wayland libraries | Fixed in v0.70.0: it uses the system's; `FORMSURFACE_BUNDLED_WAYLAND=1` keeps the bundled copies |
| Windows: Claude Code, Codex or Chat failed when a message had line breaks, quotes or percent signs | The command interpreter changed the words | Fixed in v0.70.0 |
| Windows: the Terminal tab did not start a shell | COMSPEC was quoted or missing | Fixed in v0.70.0 |
| Windows: installing or removing FormSurface stopped on the engine's files | The engine was still running | Fixed in v0.70.0: the installer ends the engine first |
| Windows: the build stopped at the engine's start check | The engine was packed without the third-party licence notices | Fixed in v0.69.1 |
| The desktop window opened blank on a slow start | The window opened before the engine listened | Fixed in v0.61.0 |
| Export, Save Project or Render failed for a mesh named with a bracket or an accent | The file name was not handled | Fixed in v0.61.0 |
| Changing the texture size cleared every layer | It did not ask | Since v0.62.0 it asks first and says the cleared layers cannot be recovered |

## Android

| Symptom | Cause | Fix |
| --- | --- | --- |
| `setup/build_android` stopped with 429 Too Many Requests | Maven Central turned away the Chaquopy runtime download | Fixed in v0.72.1: Google's mirror is tried next, checked against the pinned SHA-256 |
| `setup/build_android` stopped: "wasm-bindgen is not on PATH" | A clean machine without the engine's tools | Fixed in v0.72.1: the build runs `setup/install_engine` itself |
| The app says the engine could not start because of the secrets key | The Keystore-wrapped key could not be unwrapped | The message is shown as it is and nothing deletes the key or the Keystore entry; report the message as shown |
| A command says "Not available on Android" | Terminals, the desktop agent programs and Edit Layer in External App... do not run on Android | Use the Termux tab for agents ([[Android]]) |

The Android app has not been checked on a physical device.

## Related

[[Getting-Started]] · [[Development-Workflow]] · [[Android]]
