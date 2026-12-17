# Manual: Painting

The tools and the Paint tab: Brush, Symmetry, Stencil, Path, Text and Material. Back to [[User-Manual]].

## Tools

| Tool | Key | What it does |
| --- | --- | --- |
| Paint | B | Paints the paint material onto the active layer |
| Eraser | E | Erases the active layer |
| Clone | C | Ctrl-click (Cmd-click) the mesh to set a source, then paint; the first stroke fixes the offset and later strokes keep it. Clone from: All layers (what you see) or a layer |
| Polygon Fill | P | Click to fill a Triangle, a Polygon (flat faces), a Mesh part or a UV chunk with the paint material |
| Path | L | Click points on the mesh, then Stroke path (or Enter); Backspace removes the last point, Esc clears. Mode: Paint, Ribbon or Filled; Closed loop; Smooth curve through the points; Erase along the path |
| Mirror X Symmetry | M | Mirror strokes across X (the Symmetry section has more) |
| Pick Paint Color from Screen | I | The system's color picker, where the browser offers one |

Brush size: `]` bigger, `[` smaller.

## Navigating the view

- Right-drag, or Alt-drag, orbits. Middle-drag, or Alt-right-drag, pans. The wheel zooms.
- View > Frame Mesh (F) fits the model; View > Actual Size (Ctrl+0), Zoom In (Ctrl+=), Zoom Out (Ctrl+-).
- View > 2D View (U) shows the UV layout flat; the Display tab chooses which channel it shows.
- View > Hide Part Under Cursor (H), Hide UV Island Under Cursor (Shift+H), Isolate Part Under Cursor (Alt+Shift+H), Show All Parts (Alt+H). Brushes reach the surface behind a hidden part, and exports keep it.
- Alt+Shift+click, or Layer > Select Layer Under Cursor (Shift+S), selects the layer that shows under the pointer.

## Brush

| Setting | What it does |
| --- | --- |
| Size, Hardness, Flow, Stroke opacity, Spacing | The basics |
| Alignment | Camera, Tangent wrap, Tangent planar or UV: how the brush lies on the surface |
| Size space | Screen or Object: whether size follows the view |
| Angle, Follow path | The tip's angle, or along the stroke |
| Tip | Round, Square, Spray or Image alpha; Spray density for Spray |
| Lazy mouse | Steadies the stroke behind the pointer |
| Size, Angle, Position and Flow jitter | Random variation |
| Backface culling | Do not paint faces turned away |
| Pen pressure controls size, Pen pressure controls flow | A pen's pressure; a mouse paints at full pressure |

## Quick mask and selections

- **Quick mask** (T toggles): Off; Edit (paint where paint may land); On (limits painting). Clear, Allow all and Invert set it at once.
- **Lasso Fill** (Q) and **Rectangle Fill** (Shift+Q) fill a drawn area with the paint material.
- **Limit Strokes to Lasso** (Alt+Q) and **Limit Strokes to Rectangle** (Alt+Shift+Q) keep strokes inside a drawn area.

## Symmetry

Mode: Off, Mirror or Radial. Axis: X, Y, Z or any pair, or all three. Radial count sets how many copies go round.

## Stencil

Use stencil projects an image over the view as you paint: Scale, Rotation, Offset X and Offset Y.

## Text

Paints text: type it, choose a Font (Sans serif, Serif or Monospace) and Bold, and use it as a Brush, a Stencil or a Fill.

## Material

The paint material is what the brush lays down, in every channel at once: Base color, Roughness, Metallic, Height, and the extra channel and user channels the texture set has, each with its own value.

## Related

[[Manual-Layers-and-Materials]] · [[Manual-Settings-and-Shortcuts]]
