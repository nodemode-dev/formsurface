# Manual: Layers, Masks and Materials

The Layers tab (Alt+2): texture sets, the layer stack, masks, fill and filter layers, generators and intelligent materials. Back to [[User-Manual]].

## Texture sets

A texture set is one material of the mesh, with its own layers, its own undo and its own maps on export.
- **UV tiles:** one layer stack per material, split per UDIM tile.
- **Paint across texture sets** lets one stroke cross from one set into the next.
- **Set size:** 256 to 4096.
- **Extra channel:** Off, User (named), Opacity, Ambient occlusion, Emissive, Transmission or Scattering; User 2 and User 3 add more.
- **Reproject layers on mesh reload** keeps the paint when the mesh changes. **Page out idle texture sets** frees GPU memory; the line under it says how much the layers hold on the GPU and how much is paged out.
- Hidden parts are listed here, with Step back and Show all.

## The layer stack

| Command | Key |
| --- | --- |
| Layer > Add Paint Layer | Shift+Ctrl+N |
| Layer > Add Fill Layer | Shift+Ctrl+F |
| Layer > Add Fill Layer with Black Mask | Alt+Shift+Ctrl+F |
| Layer > Add Filter Layer | |
| Layer > Add Folder | Ctrl+G |
| Layer > Merge Down | Ctrl+E |
| Layer > Flatten Folder, Flatten Stack | |
| Layer > Delete Layer | Ctrl+Backspace |
| Layer > Export Layer, Export Mask | |
| Layer > Edit Layer in External App... | Alt+Ctrl+E (desktop only; the editor is set in Preferences) |

Each layer has a **Blend** mode (Normal, Multiply, Screen, Overlay, Linear dodge, Subtract, Darken, Lighten, Replace, Divide, Difference, Exclusion, Linear burn, Color burn, Color dodge, Soft light, Hard light, Vivid light, Linear light, Pin light, Tint, Saturation, Color, Value, the three normal map combines, and more) and an **Opacity**.

## Masks

- **Mask:** No mask, White mask (shows all), Black mask (hides all), Mask on. Layer > Add Black Mask (Alt+Ctrl+M), Add White Mask, Remove Mask.
- **Paint into:** Layer or Mask. A fill, filter or folder is painted through its mask, so choose a mask first.
- **Mask from:** Cavity (baked AO), Edges (baked curvature), Thin parts, From top, Light (direction), Position gradient, Noise (3D), Mask builder, Dirt, Metal edge wear, ID color (click the mesh), or Image file. The baked sources need [[Manual-Baking]] first.
- **Mask effects** stack on a mask: Fill, Generator, Levels, Invert, Blur, Compare mask, Group. Choose one and Add.

## Fill layer

A fill layer covers its mask with a material.
- **Projection:** UV, Tri-planar, Planar, Spherical, Cylindrical, Warp (with Edit warp grid and Reset grid) or Fill (match per UV tile). UV set: UV0 or UV1. Tile images takes one image per UDIM tile, named with its tile (`wood.1001.png`).
- **Pattern:** Solid, Checker, Stripes, Noise or Image (Use image color), with Scale, Rotation, Offset U and V, and Blend sharpness.
- **Material:** Base color, Roughness, Metallic, Height, the extra and user channels, and Fill amount.
- **Generator:** None, Cavity dirt (AO), Edge wear (curvature), Thin areas (thickness), From top (position), Light (from a direction), Position gradient, Noise (3D), Mask builder, Dirt, Metal edge wear; with Level, Softness, Invert generator, Noise breakup, Noise scale, Direction yaw and pitch.

## Filter layer

A filter layer changes everything below it: Brightness, Contrast, Hue, Saturation, Gamma, Roughness +, Metallic +, Blur, Sharpen, Levels (in and out, black and white), Posterize, Pixelate and Invert color.

## Intelligent materials

Saved materials and masks that adapt to each mesh. Filter by All, Materials or Masks; Apply puts one on the active layer; Save keeps the current material or mask; Share and Import move them between computers as files.

## Related

[[Manual-Painting]] · [[Manual-Baking]] · [[Manual-Export]]
