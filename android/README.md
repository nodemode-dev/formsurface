# FormSurface for Android

The Android app is the desktop app's window and engine in an Android shell, built the way FormPDF's is:

- `app/src/main/java/ai/nodemode/formsurface/MainActivity.kt` shows the window in a WebView. It injects `window.__FORM_PLATFORM__` (`os`, `form`: desktop, tablet or phone, `keyboard`) and the window key at document start, and passes files to and from the window through the `FormsurfaceAndroid` bridge.
- `Engine.kt` starts the engine's Python (`backend/formsurface_android.py`) with Chaquopy on a free loopback port. The data key for saved provider keys comes from `SecretKey.kt` (an Android Keystore key wraps it); if it cannot be unwrapped, the engine does not start and the app shows why.
- `EngineProvider.kt` (the family's engine discovery, C9), `Termux.kt` (the family's Termux bridge) and `SecretKey.kt` are the shared copies with only the package line changed.
- `Files.kt` copies a mesh shared or opened from another app (`content:` only, 1 GB at most) into the workspace's `meshes` folder, and copies exports out to a folder or file the person picks.

Paint and the 3D viewport run on the GPU in the WebView: WebGPU where the Android System WebView offers it, WebGL 2 otherwise. On WebGL 2 the path tracer and the ray-traced bake are off (the window says so on hover); everything else paints, bakes and exports.

Not in the Android app: the terminal, Claude Code, Chat and the agent programs (they run in Termux; the dock's Termux tab starts the ones it finds), OpenColorIO configs, and FormSurface's MCP server (it is a desktop stdio server).

Build from the repository root with `setup/build_android [VERSION]`; the APK lands in `release-dist/formsurface-VERSION-android-arm64.apk`. It needs Java 17, the Android SDK, Node 22, Python 3.13, Rust with `wasm32-unknown-unknown` and `aarch64-linux-android`, and wasm-bindgen 0.2.129. minSdk 34, targetSdk 35, arm64-v8a.
