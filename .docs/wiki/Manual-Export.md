# Manual: Export

The Export tab (Alt+5): texture maps for engines and renderers, the mesh, screenshots, single layers, and the Python panel. Back to [[User-Manual]].

## Export texture maps

1. Open the Export tab.
2. **Template:** a built-in set of maps, or one of your own (below). Built in: PBR metallic roughness (separate maps); glTF 2.0 (packed occlusion, roughness, metallic); Unreal Engine (ORM, DirectX normal); Unity HDRP (mask map); Unity URP (metallic smoothness); Unity Standard (specular setup); Godot 4 (ORM, OpenGL normal); Blender (Principled BSDF); Arnold (aiStandardSurface); Redshift (Standard Material); USD Preview Surface; Sketchfab (metalness); PBR specular glossiness.
3. **Format:** PNG, TIFF, OpenEXR, Radiance HDR, JPEG or Photoshop PSD. **Bit depth:** 8-bit, 16-bit (half float in EXR) or 32-bit float.
4. **Size:** the texture set's size, or 512 to 8192. Very large sizes need a GPU with the memory for them.
5. **Padding:** Dilation infinite, Dilation + transparent, Dilation + color (with Pad color) or Dilation + diffusion, and the Dilation width. Padding fills past the UV islands so seams do not show at a distance.
6. Optional: **Merge texture sets into one map set**, the **UV channel** (UV0 or UV1), and **File names**.
7. File > **Export Texture Maps** (Shift+Ctrl+E), or Export maps in the top bar.

One set of maps is written per texture set (and per UDIM tile), into the exports folder of the workspace. On Android the app then asks for a folder and copies the files there ([[Manual-Android-and-Touch]]).

## Your own templates

**Edit templates** opens the template editor: give the template a Name, then add maps, each with a Suffix and a source for R (or RGB), G, B and A. **From selected** starts from the template chosen above; **Save** keeps it, marked "(saved)" in the list. A built-in name cannot be reused.

## Export the mesh

File > **Export Mesh (OBJ)**, or the button in the Export tab: Keep quads and n-gons, Tessellate (Off, 1 level (4x), 2 levels (16x), 3 levels (64x)) and Displacement from the Height channel.

## Other exports

- File > **Save Screenshot** (Shift+Ctrl+S): a picture of the viewport.
- Layer > **Export Layer** and **Export Mask**: the active layer or its mask as an image.
- View > **Render to File**: a rendered picture ([[Manual-Display-and-Render]]).

## The Python panel

The Export tab's Python section runs Python scripts against the open project, in the window (it runs on Pyodide, in the browser's own Python): type a script, Run, and Clear output. Scripts import `formsurface_api` (project, textureset, layerstack, baking, export, resource, display, event, ui; for example `from formsurface_api import project, layerstack`). **Run scripts** runs every Python file in the workspace's scripts folder, such as plugins that add buttons (they appear under the panel) and event handlers. The same API runs outside the window with `./formsurface script FILE` ([[Agents-and-MCP]]).

## Related

[[Manual-Layers-and-Materials]] · [[Manual-Home-and-Files]]
