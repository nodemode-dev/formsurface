pub mod bake;
pub mod bvh;
pub mod document;
pub mod mesh;
pub mod regions;
pub mod sets;
pub mod uvmap;

pub use bvh::{Bvh, Hit};
pub use document::{ancestors, descendants, tree_order, Alignment, BlendMode, BrushSettings, ChannelValues, ExtraRole, FillSettings, FillUniform, FilterSettings, Generator, LayerInfo, MaskBlend, MaskEffect, MaskEffectKind, LayerKind, Pattern, Projection, SizeSpace, StrokeMode, Symmetry, Tip};
pub use mesh::Mesh;

pub type Vec3 = [f32; 3];

pub fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub fn add(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

pub fn scale(a: Vec3, s: f32) -> Vec3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

pub fn dot(a: Vec3, b: Vec3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

pub fn length(a: Vec3) -> f32 {
    dot(a, a).sqrt()
}

pub fn normalize(a: Vec3) -> Vec3 {
    let l = length(a);
    if l > 1e-12 { scale(a, 1.0 / l) } else { [0.0, 1.0, 0.0] }
}
