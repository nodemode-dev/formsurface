# Manual: Baking

The Bake tab (Alt+3) and the Bake menu: maps read from the mesh, which masks and generators use to place dirt, wear and edges. Back to [[User-Manual]].

## Bake mesh maps

1. Open the Bake tab.
2. Choose **Samples** (32, 64 or 128 directions) and how **AO and thickness** are found: Depth maps, or Ray traced (GPU) with **Rays per texel**. Ray traced needs WebGPU.
3. Bake > **Bake Mesh Maps** (Shift+Ctrl+B). The state line changes from Not baked to what was baked.

This bakes ambient occlusion, curvature and thickness. Bake once per mesh; bake again after loading a changed mesh.

## Bake from a high-poly model

To carry detail from a high-poly model onto the low-poly mesh you paint:
1. Bake > **Load High-Poly Mesh...** (or the Bumpy sample, to try it).
2. Set the cage: **Cage front** and **Cage rear** distances, or load a **Cage mesh**; **Cage offset** can come from User channel 2 or 3.
3. **Match by mesh name** (`_low` and `_high`) pairs parts by name when the files hold several.
4. **High AO rays** sets the quality of the high-poly occlusion.
5. Bake > **Bake Maps from High-Poly**. This bakes normals and IDs.

The ID map lets a mask pick a part by its color: Mask from > ID color (click the mesh) in the Layers tab.

## Base material

The material the mesh shows under every layer: Color, Roughness and Metallic.

## Related

[[Manual-Layers-and-Materials]] · [[Manual-Display-and-Render]]
