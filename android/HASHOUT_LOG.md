# android HASHOUT_LOG

Decisions, reasons and anything left out, newest first. Times are US Eastern.

## 0.72.1 (2026-12-16): the build on a clean runner

- `setup/android_wheels.py` takes the Chaquopy runtime zip from Maven Central and, when that fails, from Google's mirror of Maven Central, and checks it against a pinned SHA-256 for 3.13.16-0 either way. In the first formai-build run 37 Android builds asked Maven Central for the same zip at once and several got 429 Too Many Requests (once 404); the mirror serves the identical file, so the hash keeps the second source honest.
- `setup/build_android` runs `setup/install_engine` itself when the WebAssembly engine is not built and `wasm-bindgen` is missing, the way it adds the aarch64 Rust target and installs the NDK, and stops only if `wasm-bindgen` is still not on PATH after that. On formcompiler's clean runner it had stopped at "wasm-bindgen is not on PATH; run setup/install_engine first".

## 0.72.0 (2026-12-15): FormSurface for Android

- The shell is FormPDF's, as FormRig and FormPath carry it, with FormSurface's names: `ai.nodemode.formsurface` (the `catalog.identifier` in formcompiler's `apps/formsurface.json`), minSdk 34, targetSdk and compileSdk 35, arm64-v8a, AGP 8.13.2, Kotlin 2.2.21, Chaquopy 17.2.0 with Python 3.13, Gradle 8.14.3, Java 17.
- `Termux.kt`, `EngineProvider.kt` and `SecretKey.kt` are copied from the sprint's shared folder with only the package line changed. The manifest declares no permission of its own; the provider is exported with no permission and answers only callers signed with the same key. `EngineProvider.clear()` runs when the engine fails to start, when it stops and when its watcher sees it end.
- `FormSecretKey.load(context, "formsurface-secrets")` runs before Python starts; the key goes to `formsurface_android.start` and is zeroed after. A `SecretKeyError` is shown as it is and the engine does not start; nothing deletes the wrapped key or the Keystore entry.
- VIEW and SEND take `content:` URIs only, with the mesh types FormSurface opens (glTF, GLB, OBJ, USDZ, Collada by MIME type; FBX, USD, USDA, USDC and PLY by name under `application/octet-stream`). A file is copied with a 1 GB cap into the workspace's `meshes` folder under a name the engine's name rule accepts, and the window opens it from there.
- Exports go to the engine's workspace as on the desktop; on Android the window then asks for a folder (`ACTION_OPEN_DOCUMENT_TREE`) and copies the export folder's files there. A file the window would download (a screenshot, a layer, an intelligent asset) goes through `ACTION_CREATE_DOCUMENT`.
- The window is the desktop app's, so painting runs in the WebView on the GPU. `uses-feature glEsVersion 0x00030000` is required because WebGL 2 needs OpenGL ES 3; every Android 14 device has it.
- Nothing goes into `jniLibs`: FormSurface starts no separate program, so `useLegacyPackaging` stays false.
