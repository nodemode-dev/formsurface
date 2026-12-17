# Manual: Home, Projects and Files

Starting a project, opening meshes, saving, and the project library. Back to [[User-Manual]].

## Home

Home is the start screen over the project library. It shows at launch while no project is open, and again when you close a project (File > Close Project). File > Home (Alt+Ctrl+H, Alt+Cmd+H on a Mac) or the brand in the title bar brings it back; Esc leaves it when a project is open.

| Page | What is on it |
| --- | --- |
| Start | Open a mesh, drop a mesh, start from a template, recent projects |
| Recent | Saved projects with a preview, newest first. A card's menu has Open, Duplicate, Pin to list, Remove from list and Delete |
| Templates | New projects on meshes FormSurface makes itself |
| Trash | Deleted projects, with Restore and Delete permanently, and Empty Trash (both ask first) |

Delete moves a project to Trash and shows a notice with Undo.

**Templates and sample meshes** (also File > Sample Mesh): Sphere, Torus Knot (many UV seams), Torus, Capsule, Figure with Three Texture Sets (two materials, UDIM tiles 1001 and 1002), Sphere Pair with High-Poly (for baking, matched by name), Sphere with a second UV channel.

## Opening a mesh

1. File > Open Mesh... (Ctrl+O), or drop a file on the window or on Home.
2. FormSurface opens glTF, GLB, OBJ, FBX, USD, PLY and Collada. The mesh needs UVs.
3. It opens as a new, unsaved project. The texture size is in the top bar (1024, 2048 or 4096) and per texture set in the Layers tab.

Changing the texture size clears the layers, so FormSurface asks first and says the cleared layers cannot be recovered; Cancel keeps the old size.

## Saving

- **File > Save Project** (Ctrl+S) saves the project into the library, with the mesh, so it opens again later from Home.
- The window title marks a project with unsaved changes with a dot.
- In the desktop app, Quit, Cmd+Q or Ctrl+Q, and the window's close button ask first only when there are unsaved changes.
- On Android the project library stays inside the app; files you export leave it through Android's save sheet ([[Manual-Android-and-Touch]]).

## Where files live

Projects, meshes, images, environments and exports live in FormSurface's workspace folder. Run from source it is a folder named workspace in the repository; `FORMSURFACE_DATA` moves it. Each project is one folder in the projects folder, holding the project file, a summary, a preview and the mesh; Trash is a hidden folder beside them.

## Related

[[Manual-Export]] · [[Home-and-Projects]]
