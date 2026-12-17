# Manual: Display and Render

The Display tab (Alt+4): how the model is lit and shown while you paint, post effects, and rendering a picture to a file. None of this changes the maps you export. Back to [[User-Manual]].

## Display

| Setting | What it does |
| --- | --- |
| Exposure | Brightness of the view |
| View transform | ACES (filmic fit), Standard (sRGB, clipped), AgX, Filmic (Hable), or OpenColorIO view |
| Working space | Linear Rec.709 (sRGB) or ACEScg |
| OCIO config, Display, View, Look | An OpenColorIO configuration and its display, view and look (desktop and browser; not on Android) |
| Height bump | How strongly the Height channel shows as bumps |
| Environment | The HDR light around the model: Studio sky (built in) or one you load, with Rotation, Background blur and Show environment as background |
| 2D view shows | Which channel the 2D View (U) shows: Base color, Roughness, Metallic, Height, the extra channel, User channel 2 or 3 |

## Path tracing

**Path trace the viewport** renders the view with real light bounces, to judge the paint as it will look in a final render: Bounces, Samples (64 to 4096), Denoise the traced image, Lens aperture, Focus offset and Scatter radius. It needs WebGPU; on WebGL 2 it is off and says so.

## Post effects

Bloom and Bloom threshold, Glare, Lens flare, Depth of field and Focus, Aberration, Sharpen, Vignette and Vignette softness, Film grain, Brightness, Contrast, Saturation, Temperature and Tint. **Reset post effects** clears them all.

## Render to file

View > **Render to File** (or the button in the Display tab) writes a picture of the view: choose the Render size (up to 3840 by 3840) and Render samples first. The state line above them reads Raster viewport while the view is not path traced.

## Resources

Images and environments you import are listed with the color space they are read in: sRGB, Linear or Raw data.

## Related

[[Manual-Export]] · [[Manual-Baking]]
