# User Manual

This is the FormSurface user manual: how to paint 3D models with it, written for the person painting rather than for a developer. FormSurface paints straight onto a model: the brush hits the mesh in 3D and writes into its textures, in a stack of paint, fill and filter layers, and it exports the maps (base color, roughness, metallic, normal and the rest) for game engines and renderers. It runs as a desktop app on macOS, Windows and Linux, in a browser, and (in testing) on Android.

The manual is in these wiki pages; the repository has no separate manual file. `docs/PARITY.md` lists, row by row, what FormSurface covers compared with the reference texture painter.

## The window

| Part | What it is |
| --- | --- |
| Menu bar | File, Edit, Tools, Layer, Bake, Agent, View, Window, Help (on a Mac, in the menu bar at the top of the screen) |
| Top bar | Open mesh, Sample mesh, texture size, the tool buttons, Agent link, Screenshot, Save, Export maps |
| Viewport | The model. Paint with the left button; right-drag (or Alt-drag) orbits, middle-drag (or Alt-right-drag) pans, the wheel zooms |
| Properties panel | Five tabs: **Paint**, **Layers**, **Bake**, **Display**, **Export** (Alt+1 to Alt+5); Ctrl+\ hides the panel |
| Agent dock | Terminal, agent programs, Chat and the Assistant, at the bottom or on the right (Ctrl+J) |
| Status bar | What just happened, and warnings such as "WebGL 2: the path tracer is off" |

**Edit > Command Palette...** (Ctrl+K, or Shift+Ctrl+P) finds any command by name. On a Mac read Cmd for Ctrl and Option for Alt.

## The menus

| Menu | Items |
| --- | --- |
| File | Home, Open Mesh..., Sample Mesh, Save Project, Save Screenshot, Export Texture Maps, Export Mesh (OBJ), Close Project, Exit (desktop) |
| Edit | Undo, Redo, Cut, Copy, Paste, Select All, Command Palette..., Keyboard Shortcuts..., Preferences... |
| Tools | Paint, Eraser, Clone, Polygon Fill, Path, Mirror X Symmetry, Toggle Quick Mask, Lasso Fill, Rectangle Fill, Limit Strokes to Lasso, Limit Strokes to Rectangle, Increase and Decrease Brush Size, Pick Paint Color from Screen |
| Layer | Add Paint Layer, Add Fill Layer, Add Fill Layer with Black Mask, Add Filter Layer, Add Folder, FormMaterials..., My Presets..., Add Black Mask, Add White Mask, Remove Mask, Select Layer Under Cursor, Merge Down, Flatten Folder, Flatten Stack, Export Layer, Export Mask, Edit Layer in External App..., Delete Layer |
| Bake | Bake Mesh Maps, Load High-Poly Mesh..., Bake Maps from High-Poly |
| Agent | Terminal, New Terminal, Claude Code, Chat with Claude, Codex, OpenCode, Grok Build, Cursor, Antigravity, Ollama, Agent Link, Connect an Outside Agent..., and an Install command for each program |
| View | Frame Mesh, 2D View, Hide Part Under Cursor, Hide UV Island Under Cursor, Isolate Part Under Cursor, Show All Parts, Render to File, Zoom In, Zoom Out, Actual Size, Use the Desktop's Titlebar (Linux) |
| Window | Paint Panel, Layers Panel, Bake Panel, Display Panel, Export Panel, Show Properties Panel, Assistant, Termux Agents and Ollama by Address (Android), Theme |
| Help | Demos (when there are any), Keyboard Shortcuts..., Connect an Outside Agent..., About FormSurface |

## Pages of this manual

- [[Manual-Home-and-Files]]: Home, templates, opening meshes, saving projects, Trash
- [[Manual-Painting]]: the tools, the brush, symmetry, stencils, paths, text, the paint material
- [[Manual-Layers-and-Materials]]: texture sets, layers, masks, fill and filter layers, generators, intelligent materials
- [[Manual-Baking]]: mesh maps and high-poly baking
- [[Manual-Display-and-Render]]: lighting, view transforms, the path tracer, post effects, rendering a picture
- [[Manual-Export]]: texture maps, templates, the mesh, screenshots, the Python panel
- [[Manual-Agents-and-Assistant]]: the dock, Agent link, outside agents, the Assistant and providers
- [[Manual-Settings-and-Shortcuts]]: Preferences, themes, languages, every shortcut
- [[Manual-Android-and-Touch]]: the Android app, touch and pen

## Common tasks

**Paint a model and save it**
1. On Home, pick a template, or File > Open Mesh... (Ctrl+O) and choose a mesh with UVs (glTF, GLB, OBJ, FBX, USD, PLY or Collada).
2. Press B for the Paint tool, set the color and size in the Paint tab, and paint on the model.
3. Layer > Add Paint Layer (Shift+Ctrl+N) before each new idea, so it stays editable.
4. File > Save Project (Ctrl+S). The project appears under Recent on Home.

**Add worn edges with a generator**
1. Bake > Bake Mesh Maps (Shift+Ctrl+B) once.
2. Layer > Add Fill Layer with Black Mask (Alt+Shift+Ctrl+F).
3. In the Layers tab, Fill layer: set the material (for example a bright metal).
4. Choose a mask source of Edges (baked curvature), or a Generator of Edge wear (curvature), and adjust Level and Softness.

**Export maps for a game engine**
1. Open the Export tab (Alt+5).
2. Pick a Template (for example Unreal Engine, Unity HDRP, Godot 4 or glTF 2.0), a Format, Bit depth and Size.
3. File > Export Texture Maps (Shift+Ctrl+E).

**Undo**
Ctrl+Z undoes and Shift+Ctrl+Z (or Ctrl+Y) redoes. Each texture set keeps its own undo.

## Browser and desktop

| | Desktop app | Browser |
| --- | --- | --- |
| Opening | It opens straight into the window | Open the claim link the service prints (http://localhost:5176/#claim=...) |
| Menus | macOS: the system menu bar. Windows and Linux: FormSurface's own titlebar (Linux: View > Use the Desktop's Titlebar) | In the window |
| Close Project | Ctrl+W | No shortcut (the browser keeps Ctrl+W) |
| Quit | Asks first only when there are unsaved changes | Close the tab |

## When something goes wrong

- The path tracer or the ray-traced bake is off: the browser or device has no WebGPU, so FormSurface uses WebGL 2. Everything else works.
- "This window was not opened from the claim link": open the link printed in the terminal that started FormSurface.
- An agent says no editor is linked: press Agent link in the top bar.

More, for developers, on [[Troubleshooting]].
