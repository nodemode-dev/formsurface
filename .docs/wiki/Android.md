# Android

FormSurface for Android is the desktop app's window and engine in an Android shell, for Android 14 or later on 64-bit Arm. Chaquopy runs the service's Python inside the app on 127.0.0.1, and an Android WebView shows the window, whose paint engine is FormSurface's Rust engine compiled to WebAssembly: WebGPU where the Android System WebView offers it, WebGL 2 otherwise. The Android build is **in testing**: formcompiler's experimental Android job built a v0.72.1 APK, which is in the download index, but nobody has checked it on a physical device. `android/README.md` and `android/HASHOUT_LOG.md` are the shell's own notes.

## Layout

| Path | What lives there |
| --- | --- |
| `android/app/src/main/java/ai/nodemode/formsurface/MainActivity.kt` | The WebView, the platform script (`os`, `form`: desktop, tablet or phone, `keyboard`), the window key at document start, and the `FormsurfaceAndroid` bridge: `save`, `saveData`, `saveFolder` and the Termux calls |
| `android/app/src/main/java/ai/nodemode/formsurface/Engine.kt` | Starts `backend/formsurface_android.py` with Chaquopy on a free loopback port, with the secrets key |
| `android/app/src/main/java/ai/nodemode/formsurface/Files.kt` | Copies a mesh shared or opened from another app (`content:` only, 1 GB at most) into the workspace's meshes folder, and copies exports out |
| `android/app/src/main/java/ai/nodemode/formsurface/SecretKey.kt` | The Keystore-wrapped key that seals provider keys; if it cannot be unwrapped, the engine does not start and the app says why |
| `android/app/src/main/java/ai/nodemode/formsurface/EngineProvider.kt`, `Termux.kt` | The suite's shared engine discovery and Termux bridge, with only the package line changed |
| `android/app/build.gradle.kts` | minSdk 34, targetSdk 35, `arm64-v8a`, version from `src-tauri/tauri.conf.json`, signing, Chaquopy |
| `android/app/src/main/AndroidManifest.xml` | VIEW and SEND filters for glTF, GLB, OBJ, USDZ, Collada and application/octet-stream (FBX, USD and PLY by name); OpenGL ES 3 required |
| `backend/formsurface_android.py` | The service's Android entry |
| `backend/requirements_android.txt` | The service's packages for Android |
| `setup/build_android`, `setup/android_wheels.py` | The build, and the pydantic-core wheel for Android |
| `frontend/src/shell/android.ts`, `frontend/src/shell/termux.ts` | The window's side of the bridge |

## How the APK is built

```sh
setup/build_android 0.72.1
```

It needs Java 17, the Android SDK (`ANDROID_SDK_ROOT` or `ANDROID_HOME`), Node 22, Python 3.13 as `python3.13` and Rust. It installs what is missing: the `wasm32-unknown-unknown` target and wasm-bindgen 0.2.129 (through `setup/install_engine`), the `aarch64-linux-android` target for pydantic-core, and the NDK (unless `NDK_HOME` names one). `setup/android_wheels.py` takes the Chaquopy runtime from Maven Central, then Google's mirror, and accepts it only when its SHA-256 matches the pin. The result is `release-dist/formsurface-<version>-android-arm64.apk`, signed with the release key when `FORMAI_ANDROID_KEYSTORE`, `FORMAI_ANDROID_KEYSTORE_PASSWORD`, `FORMAI_ANDROID_KEY_ALIAS` and `FORMAI_ANDROID_KEY_PASSWORD` are set (the `FORMSURFACE_ANDROID_*` names also work), with Android's debug key otherwise. Nothing goes into `jniLibs`: FormSurface starts no separate program.

In a release, formcompiler's experimental Android extra runs the same script with the release version; a failure there does not block the desktop release ([[Releasing]]).

## What works and what does not

| In the Android app (as the code is written; untested on a device) | Not in the Android app |
| --- | --- |
| Painting, layers, masks, generators, baking and export, on the GPU in the WebView | The path tracer and the ray-traced bake on WebGL 2 (they need WebGPU; the window says so on hover) |
| Opening meshes from Files or Share | The terminal, Claude Code, Chat and the desktop agent programs in the dock (they run in Termux instead) |
| Saving a screenshot, a layer, a mask or an intelligent asset through ACTION_CREATE_DOCUMENT | OpenColorIO configs |
| Exporting a set of maps: copied to a folder you pick | The MCP server (it is a desktop stdio server) |
| The Assistant, with any provider in Preferences, Providers | Edit Layer in External App... |
| Claude Code, Codex, OpenCode and Grok Build in Termux | Cursor and Antigravity |
| Ollama by its address | |

Large textures are slower on WebGL 2, and the status bar says so.

## Saving

A single file the window would download (a screenshot, an exported layer or mask, an intelligent asset) goes through ACTION_CREATE_DOCUMENT: `MainActivity`'s `save` or `saveData` opens Android's create-document sheet with the file's name and type, and the app writes the file where the person chooses. **Export Texture Maps** writes a set of files, so it is the one exception: the window writes the set into the app's workspace, then asks for a folder (Android's folder picker, ACTION_OPEN_DOCUMENT_TREE) and copies every file there. Projects saved with Save Project stay in the app's own project library.

## Termux

The dock's Termux tab lists the agent programs Termux has (Claude Code, Codex, OpenCode, Grok Build) and starts them, or shows the two steps Termux needs first: the Run commands permission for FormSurface and `allow-external-apps=true` in `~/.termux/termux.properties`.

## The contract

1. The shell stays a copy of the suite's Android shell with FormSurface's names; change the shared files only in step with the other Form apps.
2. Commands that cannot run on Android are blocked with a reason in `frontend/src/shell/app-shell.ts` (`ANDROID_OFF`), never hidden silently.
3. A single file leaves the app only through ACTION_CREATE_DOCUMENT; a set of files only through the folder picker.
4. Nothing is downloaded and run at run time.

## Gotchas

- The viewport has no touch gestures: `frontend/src/main.ts` orbits on the right button or Alt with the left, pans on the middle button or Alt with the right, and zooms on the wheel, so on a touch-only tablet one finger always paints and the view can only be moved with Frame Mesh and the zoom commands. A mouse or trackpad is needed for real navigation until touch orbit and pan are added.
- The APK needs an Android System WebView that runs start-of-document scripts; WebGPU depends on the device's WebView.
- A debug-signed APK cannot see other Form apps' engines: the shared provider answers only callers signed with the same key.

## Related

[[Architecture]] · [[Releasing]] · [[Manual-Android-and-Touch]]
