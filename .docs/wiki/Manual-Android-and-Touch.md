# Manual: Android, Touch and Pen

Using FormSurface with a pen or a finger, and the Android app. Back to [[User-Manual]].

The Android app is **in testing**: it is built from the same code as the desktop app, and a v0.72.1 APK is in the formai.tools download index, but it has not yet been checked on a physical Android device. Expect rough edges.

## Pen and touch

- A pen's pressure drives the brush when Pen pressure controls size or Pen pressure controls flow is on (Paint tab, Brush). A mouse paints at full pressure.
- One finger or a pen on the model paints with the current tool.
- **There is no touch gesture to orbit, pan or zoom the view in this version.** The view turns with the right mouse button or Alt-drag, pans with the middle button or Alt-right-drag, and zooms with the wheel. On a touch-only device, View > Frame Mesh (F, or from the View menu) and the Zoom In and Zoom Out commands are the ways to move the view; a mouse or trackpad makes it much easier.

## The Android app

**Requirements:** Android 14 or later, 64-bit Arm (`arm64-v8a`), and an Android System WebView that is up to date. FormSurface paints on the GPU through WebGPU where the WebView offers it, and WebGL 2 otherwise.

**Install:** download `formsurface-<version>-android-arm64.apk` from formai.tools or the formcompiler release, open it on the device, and allow installs from that source.

**Layouts:** a wide window with a mouse gets the desktop layout, a tablet a touch-sized one, and a phone a single column. The full menu row is there on every size and scrolls sideways on a narrow phone.

### Opening meshes

- Open a mesh from the Files app, or Share it to FormSurface from another app. glTF, GLB, OBJ, USDZ and Collada are offered by type; FBX, USD and PLY open by name. A mesh is copied into the app (1 GB at most).
- File > Open Mesh... uses Android's file picker.

### Saving and exporting

- **Single files** (Save Screenshot, Export Layer, Export Mask, a shared intelligent material) go through Android's create-document sheet (ACTION_CREATE_DOCUMENT): the sheet opens with the name filled in, you pick the place (the device, an SD card or a cloud provider), and the file is written there.
- **Export Texture Maps** writes several files, so the app asks you for a folder instead and copies every map there; a notice says how many files were copied.
- **Save Project** keeps the project in the app's own library, listed on Home.

### What is different on Android

- On WebGL 2 the path tracer and the ray-traced bake are off (the window says so on hover), and large textures are slower; the status bar says so.
- The terminal, Claude Code, Chat and the other desktop agent programs are not in the app. The dock has the **Assistant** (with a provider from Preferences, Providers), a **Termux** tab that starts Claude Code, Codex, OpenCode or Grok Build inside Termux, and **Ollama by Address**.
- For Termux: give FormSurface Termux's Run commands permission and add `allow-external-apps=true` to `~/.termux/termux.properties`; the tab shows whichever step is missing.
- OpenColorIO configs and Edit Layer in External App... are not available; commands that cannot run say "Not available on Android" with the reason.
- Patina materials cannot be made on Android: Layer > Patina Materials... says so. A project that already has them opens and paints as it does on a computer.
- Outside agents cannot connect over MCP on Android.

## Related

[[Manual-Agents-and-Assistant]] · [[Manual-Export]] · [[Android]]
