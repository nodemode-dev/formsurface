use crate::shaders;
use fs_core::{dot, BrushSettings, ChannelValues, FilterSettings, LayerInfo, LayerKind, Mesh, StrokeMode, Vec3};
use wasm_bindgen::prelude::*;

const LAYER_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Rgba16Float;
const DEPTH_FORMAT: wgpu::TextureFormat = wgpu::TextureFormat::Depth32Float;
const UNDO_LIMIT: usize = 24;
/// GPU memory one texture set's undo history may use (bytes); the step count follows from the set's resolution.
const UNDO_BUDGET: u64 = 1 << 30;
/// Spare snapshot sets kept for reuse after strokes; more are destroyed.
const POOL_LIMIT: usize = 2;

struct Set {
    color: wgpu::Texture,
    val: wgpu::Texture,
    cov: wgpu::Texture,
    mask: wgpu::Texture,
    aux: wgpu::Texture,
}

struct LayerTex {
    id: u32,
    set: Set,
    effects: Vec<Effect>,
    fx: Option<[wgpu::Texture; 2]>,
    /// True only while the mask is known to be all black (set by a black mask, cleared by any write that may reach
    /// the mask). With no mask effects such a layer adds nothing on this texture set, so its fill and composite are skipped.
    blank: bool,
    /// The fill uniform not yet rendered because the mask was blank; rendered as soon as the mask is touched.
    pending_fill: Option<fs_core::FillUniform>,
}

#[derive(Clone)]
pub struct Effect {
    pub params: [f32; 8],
    pub fill: Option<fs_core::FillUniform>,
    pub source: u32,
    pub spec: fs_core::MaskEffect,
}

struct Snapshot {
    layer: u32,
    set: Set,
    /// Unique across texture sets, so one stroke that painted several sets can be undone in all of them together.
    serial: u64,
}

struct Pair {
    color: wgpu::Texture,
    mat: wgpu::Texture,
    aux: wgpu::Texture,
}

struct PathScene {
    nodes: wgpu::Buffer,
    tris: wgpu::Buffer,
    attrs: wgpu::Buffer,
    roles: wgpu::Buffer,
    arrays: Option<[wgpu::Texture; 3]>,
    accum: Option<[wgpu::Texture; 6]>,
    filtered: Option<[wgpu::Texture; 2]>,
    cur: usize,
    samples: u32,
    seed: u32,
}

struct SetState {
    size: u32,
    extra_role: f32,
    aux_roles: [f32; 2],
    base: [f32; 5],
    range: (u32, u32),
    layers: Vec<LayerTex>,
    undo_stack: Vec<Snapshot>,
    redo_stack: Vec<Snapshot>,
    final_set: Pair,
    coverage: wgpu::Texture,
    geometry: Option<(wgpu::Texture, wgpu::Texture)>,
    bake: wgpu::Texture,
    baked: bool,
    baked_normal: wgpu::Texture,
    baked_id: wgpu::Texture,
    high_baked: bool,
    quick: wgpu::Texture,
    mask: wgpu::Texture,
    stroke: Option<(usize, Snapshot)>,
    paged: Option<Vec<Vec<u8>>>,
}

struct ExportScale {
    size: u32,
    final_set: Pair,
    coverage: wgpu::Texture,
    geometry: Option<(wgpu::Texture, wgpu::Texture)>,
    bake: wgpu::Texture,
}

fn stack_sets(state: &SetState) -> Vec<&Set> {
    let mut sets: Vec<&Set> = state.layers.iter().map(|l| &l.set).collect();
    sets.extend(state.undo_stack.iter().map(|s| &s.set));
    sets.extend(state.redo_stack.iter().map(|s| &s.set));
    sets
}

fn stack_sets_mut(state: &mut SetState) -> Vec<&mut Set> {
    let mut sets: Vec<&mut Set> = state.layers.iter_mut().map(|l| &mut l.set).collect();
    sets.extend(state.undo_stack.iter_mut().map(|s| &mut s.set));
    sets.extend(state.redo_stack.iter_mut().map(|s| &mut s.set));
    sets
}

fn set_bytes(set: &Set) -> u64 {
    [&set.color, &set.val, &set.cov, &set.mask, &set.aux].iter().map(|t| t.width() as u64 * t.height() as u64 * 8).sum()
}

fn destroy_set(set: &Set) {
    for t in [&set.color, &set.val, &set.cov, &set.mask, &set.aux] {
        t.destroy();
    }
}

pub struct Gpu {
    pub backend: String,
    pub size: u32,
    default_size: u32,
    resample_pipe: wgpu::RenderPipeline,
    resample_one_pipe: wgpu::RenderPipeline,
    pub base: [f32; 5],
    pub extra_role: f32,
    pub aux_roles: [f32; 2],
    _instance: wgpu::Instance,
    /// Per texture set: UV1 at every UV0 texel (Rgba32Float u1, v1, 0, coverage), read by fills projected through UV1.
    uv1_maps: std::collections::HashMap<usize, wgpu::Texture>,
    serial: u64,
    _adapter: wgpu::Adapter,
    device: wgpu::Device,
    queue: wgpu::Queue,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    depth: wgpu::Texture,
    sampler: wgpu::Sampler,
    camera: wgpu::Buffer,
    stamp_buffer: wgpu::Buffer,
    fill_uniform: wgpu::Buffer,
    bake: wgpu::Texture,
    pub baked: bool,
    baked_normal: wgpu::Texture,
    baked_id: wgpu::Texture,
    pub high_baked: bool,
    light_uniform: wgpu::Buffer,
    bake_depth_pipe: wgpu::RenderPipeline,
    occlusion_pipe: wgpu::RenderPipeline,
    bake_depth_color_pipe: wgpu::RenderPipeline,
    /// WebGL 2 only: viewport depth as R32Float plus its own depth buffer, read by painting and path cover.
    occlusion: Option<(wgpu::Texture, wgpu::Texture)>,
    bake_accum_pipe: wgpu::RenderPipeline,
    bake_final_pipe: wgpu::RenderPipeline,
    fill_pipe: wgpu::RenderPipeline,
    apply_mask_pipe: wgpu::RenderPipeline,
    mask_mul_pipe: wgpu::RenderPipeline,
    invert_pipe: wgpu::RenderPipeline,
    mask_image_pipe: wgpu::RenderPipeline,
    mask_id_pipe: wgpu::RenderPipeline,
    flatten_pipe: wgpu::RenderPipeline,
    merge_pipe: wgpu::RenderPipeline,
    merge_uniform: wgpu::Buffer,
    layer_export_pipe: wgpu::RenderPipeline,
    mask_export_pipe: wgpu::RenderPipeline,
    group_mask: wgpu::Texture,
    quick: wgpu::Texture,
    pub quick_mode: u32,
    pub clone_offset: Option<[i32; 2]>,
    pub clone_layer: Option<usize>,
    pub flat: bool,
    pub flat_channel: u32,
    geometry_pipe: wgpu::RenderPipeline,
    geometry: Option<(wgpu::Texture, wgpu::Texture)>,
    patterns: std::collections::HashMap<u32, wgpu::Texture>,
    tile_patterns: std::collections::HashMap<(usize, u32), wgpu::Texture>,
    /// A fill layer's image maps: roughness, metallic, height and ambient occlusion in red, green, blue and alpha.
    fill_maps: std::collections::HashMap<u32, wgpu::Texture>,
    lost: std::sync::Arc<std::sync::Mutex<Option<String>>>,
    context_lost: Option<(web_sys::HtmlCanvasElement, Closure<dyn FnMut()>)>,
    white: wgpu::Texture,
    clamp_sampler: wgpu::Sampler,
    alpha_tex: wgpu::Texture,
    stencil_tex: wgpu::Texture,
    paint_uniform: wgpu::Buffer,
    layer_uniform: wgpu::Buffer,
    export_uniform: wgpu::Buffer,
    view_pipe: wgpu::RenderPipeline,
    background_pipe: wgpu::RenderPipeline,
    env_uniform: wgpu::Buffer,
    env_textures: [wgpu::Texture; 3],
    pub env_params: [f32; 20],
    post_pipe: wgpu::RenderPipeline,
    bloom_pipe: wgpu::RenderPipeline,
    reproject_pipe: wgpu::RenderPipeline,
    trace_pipe: wgpu::RenderPipeline,
    trace_job: Option<(wgpu::BindGroup, u32)>,
    path_pipe: wgpu::RenderPipeline,
    path_show_pipe: wgpu::RenderPipeline,
    path_gather_pipe: wgpu::RenderPipeline,
    path_uniform: wgpu::Buffer,
    path_show_uniform: wgpu::Buffer,
    path: Option<PathScene>,
    pub path_view: bool,
    pub path_denoise: bool,
    page_jobs: std::collections::HashMap<usize, std::rc::Rc<std::cell::RefCell<Vec<Option<Vec<u8>>>>>>,
    export_scale: Option<ExportScale>,
    pub ap1: bool,
    color_matrix_pipe: wgpu::RenderPipeline,
    display_lut: wgpu::Texture,
    pub path_lens: [f32; 2],
    pub path_scatter: f32,
    pub path_size: Option<(u32, u32)>,
    path_filter_pipe: wgpu::RenderPipeline,
    path_filter_uniforms: [wgpu::Buffer; 4],
    env_cdf: wgpu::Buffer,
    path_inflight: std::sync::Arc<std::sync::atomic::AtomicU32>,
    post_uniform: wgpu::Buffer,
    pub post_params: [f32; 24],
    scene: wgpu::Texture,
    bloom: wgpu::Texture,
    paint_pipe: wgpu::RenderPipeline,
    apply_pipe: wgpu::RenderPipeline,
    composite_pipe: wgpu::RenderPipeline,
    dilate_pipe: wgpu::RenderPipeline,
    coverage_pipe: wgpu::RenderPipeline,
    export_pipe: wgpu::RenderPipeline,
    export16_pipe: wgpu::RenderPipeline,
    region_pipe: wgpu::RenderPipeline,
    fx_pipe: wgpu::RenderPipeline,
    fx_uniform: wgpu::Buffer,
    cover_pipe: wgpu::RenderPipeline,
    vertices: Option<wgpu::Buffer>,
    indices: Option<wgpu::Buffer>,
    view_indices: Option<wgpu::Buffer>,
    range: (u32, u32),
    total: u32,
    parked: Vec<Option<SetState>>,
    current: usize,
    coverage: wgpu::Texture,
    mask: wgpu::Texture,
    ping: Pair,
    pong: Pair,
    final_set: Pair,
    scratch: Set,
    layers: Vec<LayerTex>,
    stroke: Option<(usize, Snapshot)>,
    undo_stack: Vec<Snapshot>,
    redo_stack: Vec<Snapshot>,
    pool: Vec<Set>,
}

fn view_of(t: &wgpu::Texture) -> wgpu::TextureView {
    t.create_view(&wgpu::TextureViewDescriptor::default())
}

fn texture(device: &wgpu::Device, size: u32, format: wgpu::TextureFormat, label: &str) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    })
}

fn new_set(device: &wgpu::Device, size: u32) -> Set {
    Set {
        color: texture(device, size, LAYER_FORMAT, "layer color"),
        val: texture(device, size, LAYER_FORMAT, "layer values"),
        cov: texture(device, size, LAYER_FORMAT, "layer coverage"),
        mask: texture(device, size, LAYER_FORMAT, "layer mask"),
        aux: texture(device, size, LAYER_FORMAT, "layer extra channels"),
    }
}

fn new_pair(device: &wgpu::Device, size: u32) -> Pair {
    Pair { color: texture(device, size, LAYER_FORMAT, "composite color"), mat: texture(device, size, LAYER_FORMAT, "composite material"), aux: texture(device, size, LAYER_FORMAT, "composite extra channels") }
}

fn rgba_texture(device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, bytes: &[u8]) -> wgpu::Texture {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("baked image"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(texture.as_image_copy(), bytes, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) }, wgpu::Extent3d { width, height, depth_or_array_layers: 1 });
    texture
}

fn half_bits(value: f32) -> u16 {
    let x = value.max(0.0).min(65000.0).to_bits();
    let exp = ((x >> 23) & 0xff) as i32 - 127 + 15;
    let mant = x & 0x7f_ffff;
    if exp <= 0 {
        if exp < -10 {
            return 0;
        }
        let m = mant | 0x80_0000;
        return (m >> (14 - exp)) as u16;
    }
    ((exp as u32) << 10 | (mant >> 13)) as u16
}

/// The extra channel's role number for ambient occlusion (`Engine::extra_channel` lists them in order).
const ROLE_AO: f32 = 3.0;

fn half_texture(device: &wgpu::Device, queue: &wgpu::Queue, width: u32, height: u32, rgb: &[f32]) -> wgpu::Texture {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("environment"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: LAYER_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let mut halves = Vec::with_capacity((width * height * 4) as usize);
    for p in rgb.chunks_exact(3) {
        halves.extend_from_slice(&[half_bits(p[0]), half_bits(p[1]), half_bits(p[2]), half_bits(1.0)]);
    }
    queue.write_texture(texture.as_image_copy(), bytemuck::cast_slice(&halves), wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 8), rows_per_image: Some(height) }, wgpu::Extent3d { width, height, depth_or_array_layers: 1 });
    texture
}

const TO_AP1: [f32; 9] = [0.6130974293, 0.3395231366, 0.0473794527, 0.0701937228, 0.9163538814, 0.0134523986, 0.0206155926, 0.1095697731, 0.8698146343];
const FROM_AP1: [f32; 9] = [1.7050509453, -0.6217921376, -0.0832588747, -0.1302564144, 1.1408047676, -0.0105483187, -0.0240033567, -0.128968969, 1.1529723406];

fn mat3(m: &[f32; 9], c: [f32; 3]) -> [f32; 3] {
    [m[0] * c[0] + m[1] * c[1] + m[2] * c[2], m[3] * c[0] + m[4] * c[1] + m[5] * c[2], m[6] * c[0] + m[7] * c[1] + m[8] * c[2]]
}

fn lut_texture(device: &wgpu::Device, queue: &wgpu::Queue, size: u32, rgb: &[f32]) -> wgpu::Texture {
    let extent = wgpu::Extent3d { width: size, height: size, depth_or_array_layers: size };
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("display lut"),
        size: extent,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D3,
        format: LAYER_FORMAT,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    let mut halves = Vec::with_capacity((size * size * size * 4) as usize);
    for p in rgb.chunks_exact(3) {
        halves.extend_from_slice(&[half_bits(p[0]), half_bits(p[1]), half_bits(p[2]), half_bits(1.0)]);
    }
    queue.write_texture(texture.as_image_copy(), bytemuck::cast_slice(&halves), wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 8), rows_per_image: Some(size) }, extent);
    texture
}

fn shrink(rgb: &[f32], width: usize, height: usize, to_w: usize, to_h: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; to_w * to_h * 3];
    for y in 0..to_h {
        let (y0, y1) = (y * height / to_h, ((y + 1) * height / to_h).max(y * height / to_h + 1));
        for x in 0..to_w {
            let (x0, x1) = (x * width / to_w, ((x + 1) * width / to_w).max(x * width / to_w + 1));
            let mut sum = [0.0f32; 3];
            for sy in y0..y1.min(height) {
                for sx in x0..x1.min(width) {
                    let i = (sy * width + sx) * 3;
                    for c in 0..3 {
                        sum[c] += rgb[i + c];
                    }
                }
            }
            let n = ((y1.min(height) - y0) * (x1.min(width) - x0)).max(1) as f32;
            for c in 0..3 {
                out[(y * to_w + x) * 3 + c] = sum[c] / n;
            }
        }
    }
    out
}

fn blur_wrap(rgb: &[f32], width: usize, height: usize, passes: usize) -> Vec<f32> {
    let mut cur = rgb.to_vec();
    for _ in 0..passes {
        let mut next = vec![0.0f32; cur.len()];
        for y in 0..height {
            for x in 0..width {
                let mut sum = [0.0f32; 3];
                let mut n = 0.0;
                for dy in -1i32..=1 {
                    let yy = y as i32 + dy;
                    if yy < 0 || yy >= height as i32 {
                        continue;
                    }
                    for dx in -1i32..=1 {
                        let xx = (x as i32 + dx).rem_euclid(width as i32) as usize;
                        let i = (yy as usize * width + xx) * 3;
                        for c in 0..3 {
                            sum[c] += cur[i + c];
                        }
                        n += 1.0;
                    }
                }
                for c in 0..3 {
                    next[(y * width + x) * 3 + c] = sum[c] / n;
                }
            }
        }
        cur = next;
    }
    cur
}

fn depth_only_pipeline(device: &wgpu::Device) -> wgpu::RenderPipeline {
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("bake depth"), source: wgpu::ShaderSource::Wgsl(shaders::BAKE_DEPTH.into()) });
    let buffers = [Some(mesh_layout())];
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("bake depth"),
        layout: None,
        vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &buffers },
        primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
        depth_stencil: Some(wgpu::DepthStencilState {
            format: DEPTH_FORMAT,
            depth_write_enabled: Some(true),
            depth_compare: Some(wgpu::CompareFunction::Less),
            stencil: Default::default(),
            bias: Default::default(),
        }),
        multisample: Default::default(),
        fragment: None,
        multiview_mask: None,
        cache: None,
    })
}

fn white_texture(device: &wgpu::Device, queue: &wgpu::Queue) -> wgpu::Texture {
    let texture = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("white"),
        size: wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(texture.as_image_copy(), &[255, 255, 255, 255], wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(4), rows_per_image: Some(1) }, wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 });
    texture
}

fn depth_texture(device: &wgpu::Device, width: u32, height: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("view depth"),
        size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: DEPTH_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

fn scene_texture(device: &wgpu::Device, format: wgpu::TextureFormat, width: u32, height: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("post scene"),
        size: wgpu::Extent3d { width: width.max(1), height: height.max(1), depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

fn bloom_texture(device: &wgpu::Device, width: u32, height: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("post bloom"),
        size: wgpu::Extent3d { width: (width / 4).max(1), height: (height / 4).max(1), depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: LAYER_FORMAT,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    })
}

fn mesh_layout() -> wgpu::VertexBufferLayout<'static> {
    const ATTRS: [wgpu::VertexAttribute; 3] = wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x2];
    wgpu::VertexBufferLayout { array_stride: 32, step_mode: wgpu::VertexStepMode::Vertex, attributes: &ATTRS }
}

fn targets(formats: &[wgpu::TextureFormat], blend: Option<wgpu::BlendState>) -> Vec<Option<wgpu::ColorTargetState>> {
    formats.iter().map(|f| Some(wgpu::ColorTargetState { format: *f, blend, write_mask: wgpu::ColorWrites::ALL })).collect()
}

fn pipeline(device: &wgpu::Device, label: &str, source: &str, mesh: bool, formats: &[wgpu::TextureFormat], blend: Option<wgpu::BlendState>, depth: bool) -> wgpu::RenderPipeline {
    let code = if mesh { source.to_string() } else { format!("{}\n{}", shaders::FULLSCREEN, source) };
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some(label), source: wgpu::ShaderSource::Wgsl(code.into()) });
    let buffers = if mesh { vec![Some(mesh_layout())] } else { vec![] };
    let color_targets = targets(formats, blend);
    device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some(label),
        layout: None,
        vertex: wgpu::VertexState { module: &module, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &buffers },
        primitive: wgpu::PrimitiveState { cull_mode: None, ..Default::default() },
        depth_stencil: if depth {
            Some(wgpu::DepthStencilState {
                format: DEPTH_FORMAT,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: Default::default(),
                bias: Default::default(),
            })
        } else {
            None
        },
        multisample: Default::default(),
        fragment: Some(wgpu::FragmentState { module: &module, entry_point: Some("fs"), compilation_options: Default::default(), targets: &color_targets }),
        multiview_mask: None,
        cache: None,
    })
}

fn attach<'a>(view: &'a wgpu::TextureView, load: wgpu::LoadOp<wgpu::Color>) -> Option<wgpu::RenderPassColorAttachment<'a>> {
    Some(wgpu::RenderPassColorAttachment { view, depth_slice: None, resolve_target: None, ops: wgpu::Operations { load, store: wgpu::StoreOp::Store } })
}

fn bind(device: &wgpu::Device, pipe: &wgpu::RenderPipeline, entries: &[wgpu::BindingResource]) -> wgpu::BindGroup {
    let entries: Vec<wgpu::BindGroupEntry> = entries.iter().enumerate().map(|(i, r)| wgpu::BindGroupEntry { binding: i as u32, resource: r.clone() }).collect();
    device.create_bind_group(&wgpu::BindGroupDescriptor { label: None, layout: &pipe.get_bind_group_layout(0), entries: &entries })
}

pub fn view_projection(eye: Vec3, forward: Vec3, right: Vec3, up: Vec3, fov: f32, aspect: f32, near: f32, far: f32) -> [f32; 16] {
    let f = 1.0 / (fov * 0.5).tan();
    let a = far / (near - far);
    let b = near * far / (near - far);
    let view_row = |axis: Vec3, sign: f32| [axis[0] * sign, axis[1] * sign, axis[2] * sign, -dot(axis, eye) * sign];
    let r = view_row(right, 1.0);
    let u = view_row(up, 1.0);
    let z = view_row(forward, -1.0);
    let rows = [
        [r[0] * f / aspect, r[1] * f / aspect, r[2] * f / aspect, r[3] * f / aspect],
        [u[0] * f, u[1] * f, u[2] * f, u[3] * f],
        [z[0] * a, z[1] * a, z[2] * a, z[3] * a + b],
        [-z[0], -z[1], -z[2], -z[3]],
    ];
    let mut m = [0.0f32; 16];
    for c in 0..4 {
        for r in 0..4 {
            m[c * 4 + r] = rows[r][c];
        }
    }
    m
}

fn half_to_f32(h: u16) -> f32 {
    let sign = if h & 0x8000 != 0 { -1.0 } else { 1.0 };
    let exp = ((h >> 10) & 0x1f) as i32;
    let frac = (h & 0x3ff) as f32;
    match exp {
        0 => sign * frac * 2f32.powi(-24),
        31 => if frac == 0.0 { sign * f32::INFINITY } else { f32::NAN },
        _ => sign * (1.0 + frac / 1024.0) * 2f32.powi(exp - 15),
    }
}

/// Maps a readback buffer and resolves with all of its bytes.
fn read_bytes(buffer: wgpu::Buffer) -> js_sys::Promise {
    js_sys::Promise::new(&mut |resolve, reject| {
        let readback = buffer.clone();
        buffer.slice(..).map_async(wgpu::MapMode::Read, move |result| {
            if let Err(e) = result {
                let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Layer readback failed: {e}")));
                return;
            }
            let bytes = match readback.slice(..).get_mapped_range() {
                Ok(view) => js_sys::Uint8Array::from(&view[..]),
                Err(e) => {
                    let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Layer readback failed: {e}")));
                    return;
                }
            };
            readback.unmap();
            readback.destroy();
            let _ = resolve.call1(&JsValue::NULL, &bytes);
        });
    })
}

fn read_rgba(buffer: wgpu::Buffer, width: u32, height: u32, row: u32, bgra: bool, keep_alpha: bool) -> js_sys::Promise {
    js_sys::Promise::new(&mut |resolve, reject| {
        let readback = buffer.clone();
        buffer.slice(..).map_async(wgpu::MapMode::Read, move |result| {
            let fail = |e: String| {
                let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Viewport readback failed: {e}")));
            };
            if let Err(e) = result {
                return fail(e.to_string());
            }
            let pixels = match readback.slice(..).get_mapped_range() {
                Ok(view) => {
                    let mut out = Vec::new();
                    if out.try_reserve_exact((width * height * 4) as usize).is_err() {
                        return fail(format!("{width} x {height} pixels do not fit in the engine's memory"));
                    }
                    for y in 0..height as usize {
                        let line = &view[y * row as usize..y * row as usize + width as usize * 4];
                        for px in line.chunks_exact(4) {
                            let a = if keep_alpha { px[3] } else { 255 };
                            if bgra { out.extend_from_slice(&[px[2], px[1], px[0], a]) } else { out.extend_from_slice(&[px[0], px[1], px[2], a]) }
                        }
                    }
                    out
                }
                Err(e) => return fail(e.to_string()),
            };
            readback.unmap();
            readback.destroy();
            let _ = resolve.call1(&JsValue::NULL, &js_sys::Uint8Array::from(&pixels[..]));
        });
    })
}

fn camera_bytes(view_proj: [f32; 16], eye: Vec3, cursor: Option<(Vec3, Vec3, f32)>, exposure: f32, normal_strength: f32, overlay: f32) -> Vec<f32> {
    let mut data = view_proj.to_vec();
    data.extend_from_slice(&[eye[0], eye[1], eye[2], 1.0]);
    match cursor {
        Some((p, n, r)) => {
            data.extend_from_slice(&[p[0], p[1], p[2], r]);
            data.extend_from_slice(&[n[0], n[1], n[2], 0.0]);
        }
        None => data.extend_from_slice(&[0.0; 8]),
    }
    data.extend_from_slice(&[exposure, normal_strength, overlay, 0.0]);
    data
}

impl Drop for Gpu {
    fn drop(&mut self) {
        if self.backend != "Gl" {
            self.device.destroy();
        }
        if let Some((canvas, listener)) = self.context_lost.take() {
            let _ = canvas.remove_event_listener_with_callback("webglcontextlost", listener.as_ref().unchecked_ref());
        }
    }
}

impl Gpu {
    pub fn lost(&self) -> Option<String> {
        self.lost.lock().ok().and_then(|l| l.clone())
    }

    pub async fn new(canvas: web_sys::HtmlCanvasElement, width: u32, height: u32, size: u32) -> Result<Gpu, String> {
        let size = size.clamp(256, 4096).next_power_of_two();
        let navigator = js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("navigator")).unwrap_or(JsValue::UNDEFINED);
        let has_webgpu = !navigator.is_undefined() && js_sys::Reflect::get(&navigator, &JsValue::from_str("gpu")).map(|g| !g.is_undefined() && !g.is_null()).unwrap_or(false);
        // WebGPU first, asking for an adapter before touching the canvas: a canvas that has handed out a WebGPU
        // context can never give a WebGL 2 one, so when navigator.gpu exists but has no adapter (blocklisted GPU,
        // WebGPU switched off) the WebGL 2 path still gets a clean canvas.
        let mut chosen = None;
        if has_webgpu {
            let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
            descriptor.backends = wgpu::Backends::BROWSER_WEBGPU;
            let instance = wgpu::Instance::new(descriptor);
            let options = wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, compatible_surface: None, force_fallback_adapter: false, apply_limit_buckets: false };
            if let Ok(adapter) = instance.request_adapter(&options).await {
                let surface = instance.create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone())).map_err(|e| format!("Could not create a drawing surface: {e}"))?;
                chosen = Some((instance, surface, adapter));
            } else {
                web_sys::console::warn_1(&JsValue::from_str("FormSurface: WebGPU has no adapter here; using WebGL 2"));
            }
        }
        let (instance, surface, adapter) = match chosen {
            Some(found) => found,
            None => {
                let mut descriptor = wgpu::InstanceDescriptor::new_without_display_handle();
                descriptor.backends = wgpu::Backends::GL;
                let instance = wgpu::Instance::new(descriptor);
                let surface = instance.create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone())).map_err(|e| format!("Could not create a drawing surface: {e}"))?;
                let adapter = instance
                    .request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, compatible_surface: Some(&surface), force_fallback_adapter: false, apply_limit_buckets: false })
                    .await
                    .map_err(|e| format!("No GPU adapter is available: {e}"))?;
                (instance, surface, adapter)
            }
        };
        let backend = format!("{:?}", adapter.get_info().backend);
        let webgl = backend == "Gl";
        let (device, queue) = adapter
            .request_device(&wgpu::DeviceDescriptor { label: Some("formsurface"), required_limits: adapter.limits(), ..Default::default() })
            .await
            .map_err(|e| format!("The GPU device could not be opened: {e}"))?;
        let size = size.min(device.limits().max_texture_dimension_2d);
        let lost = std::sync::Arc::new(std::sync::Mutex::new(None::<String>));
        let quiet = lost.clone();
        device.on_uncaptured_error(std::sync::Arc::new(move |error| {
            if quiet.lock().map(|l| l.is_none()).unwrap_or(true) {
                web_sys::console::error_1(&JsValue::from_str(&format!("FormSurface GPU error: {error}")));
            }
        }));
        let flag = lost.clone();
        device.set_device_lost_callback(move |reason, message| {
            if let Ok(mut l) = flag.lock() {
                l.get_or_insert(format!("{reason:?}: {message}"));
            }
        });
        let context_lost = webgl.then(|| {
            let flag = lost.clone();
            let listener = Closure::<dyn FnMut()>::new(move || {
                if let Ok(mut l) = flag.lock() {
                    l.get_or_insert("WebGL context lost".to_string());
                }
            });
            let _ = canvas.add_event_listener_with_callback("webglcontextlost", listener.as_ref().unchecked_ref());
            (canvas.clone(), listener)
        });
        let caps = surface.get_capabilities(&adapter);
        let format = caps.formats.iter().copied().find(|f| !f.is_srgb()).unwrap_or(caps.formats[0]);
        let config = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format,
            width,
            height,
            present_mode: wgpu::PresentMode::Fifo,
            desired_maximum_frame_latency: 2,
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
            color_space: wgpu::SurfaceColorSpace::Auto,
        };
        surface.configure(&device, &config);
        let uniform = |label: &str, bytes: u64| device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: bytes, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let union = wgpu::BlendState {
            color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::OneMinusDst, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
            alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::OneMinusDstAlpha, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
        };
        let gpu = Gpu {
            backend,
            size,
            default_size: size,
            resample_pipe: pipeline(&device, "resample layer", shaders::RESAMPLE, false, &[LAYER_FORMAT; 4], None, false),
            resample_one_pipe: pipeline(&device, "resample texture", shaders::RESAMPLE_ONE, false, &[LAYER_FORMAT], None, false),
            base: [0.5, 0.5, 0.5, 0.6, 0.0],
            view_pipe: pipeline(&device, "view", &format!("{}{}", shaders::ENV_COMMON, shaders::VIEW), true, &[format], None, true),
            background_pipe: pipeline(&device, "background", &format!("{}{}", shaders::ENV_COMMON, shaders::BACKGROUND), false, &[format], None, true),
            env_uniform: uniform("environment", 80),
            env_textures: [half_texture(&device, &queue, 1, 1, &[0.0; 3]), half_texture(&device, &queue, 1, 1, &[0.0; 3]), half_texture(&device, &queue, 1, 1, &[0.0; 3])],
            env_params: [0.0; 20],
            post_pipe: pipeline(&device, "post", &format!("{}{}", shaders::POST_COMMON, shaders::POST), false, &[format], None, false),
            bloom_pipe: pipeline(&device, "bloom", &format!("{}{}", shaders::POST_COMMON, shaders::BLOOM), false, &[LAYER_FORMAT], None, false),
            reproject_pipe: pipeline(&device, "reproject", shaders::REPROJECT, false, &[LAYER_FORMAT; 4], None, false),
            trace_pipe: pipeline(&device, "ray traced bake", if webgl { shaders::STUB_ONE } else { shaders::TRACE }, false, &[LAYER_FORMAT], None, false),
            trace_job: None,
            path_pipe: pipeline(&device, "path trace", &if webgl { shaders::STUB_THREE.to_string() } else { format!("{}{}", shaders::ENV_COMMON, shaders::PATH) }, false, &[wgpu::TextureFormat::Rgba32Float, LAYER_FORMAT, LAYER_FORMAT], None, false),
            path_filter_pipe: pipeline(&device, "path denoise", shaders::PATH_FILTER, false, &[wgpu::TextureFormat::Rgba32Float], None, false),
            path_filter_uniforms: [uniform("path denoise", 16), uniform("path denoise", 16), uniform("path denoise", 16), uniform("path denoise", 16)],
            path_denoise: false,
            page_jobs: std::collections::HashMap::new(),
            export_scale: None,
            ap1: false,
            color_matrix_pipe: pipeline(&device, "color matrix", shaders::COLOR_MATRIX, false, &[LAYER_FORMAT], None, false),
            display_lut: lut_texture(&device, &queue, 2, &[0.0; 24]),
            path_lens: [0.0, 1.0],
            path_scatter: 0.05,
            path_size: None,
            env_cdf: {
                let buffer = device.create_buffer(&wgpu::BufferDescriptor { label: Some("environment distribution"), size: 32, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
                queue.write_buffer(&buffer, 0, bytemuck::cast_slice(&[1.0f32, 1.0, 1.0, 0.0, 1.0, 1.0, 0.0, 0.0]));
                buffer
            },
            path_show_pipe: pipeline(&device, "path show", &format!("{}{}", shaders::ENV_COMMON, shaders::PATH_SHOW), false, &[format], None, false),
            path_gather_pipe: pipeline(&device, "path gather", shaders::PATH_GATHER, false, &[LAYER_FORMAT; 3], None, false),
            path_uniform: uniform("path trace", 48),
            path_show_uniform: uniform("path show", 32),
            path: None,
            path_view: false,
            path_inflight: std::sync::Arc::new(std::sync::atomic::AtomicU32::new(0)),
            post_uniform: uniform("post", 96),
            post_params: [0.0; 24],
            scene: scene_texture(&device, format, width, height),
            bloom: bloom_texture(&device, width, height),
            paint_pipe: pipeline(&device, "paint", shaders::PAINT, true, &[LAYER_FORMAT], Some(union), false),
            apply_pipe: pipeline(&device, "apply", shaders::APPLY, false, &[LAYER_FORMAT; 4], None, false),
            composite_pipe: pipeline(&device, "composite", &format!("{}{}", shaders::BLEND, shaders::COMPOSITE), false, &[LAYER_FORMAT; 3], None, false),
            dilate_pipe: pipeline(&device, "dilate", shaders::DILATE, false, &[LAYER_FORMAT; 3], None, false),
            coverage_pipe: pipeline(&device, "coverage", shaders::COVERAGE, true, &[wgpu::TextureFormat::R8Unorm], None, false),
            export_pipe: pipeline(&device, "export", shaders::EXPORT, false, &[wgpu::TextureFormat::Rgba8Unorm], None, false),
            export16_pipe: pipeline(&device, "export 16-bit", shaders::EXPORT, false, &[LAYER_FORMAT], None, false),
            region_pipe: pipeline(&device, "polygon fill", shaders::COVERAGE, true, &[LAYER_FORMAT], None, false),
            fx_pipe: pipeline(&device, "mask effect", shaders::MASK_FX, false, &[LAYER_FORMAT], None, false),
            fx_uniform: uniform("mask effect", 32),
            cover_pipe: pipeline(&device, "path cover", shaders::PATH_COVER, true, &[LAYER_FORMAT], None, false),
            depth: depth_texture(&device, width, height),
            sampler: device.create_sampler(&wgpu::SamplerDescriptor {
                mag_filter: wgpu::FilterMode::Linear,
                min_filter: wgpu::FilterMode::Linear,
                address_mode_u: wgpu::AddressMode::Repeat,
                address_mode_v: wgpu::AddressMode::Repeat,
                ..Default::default()
            }),
            camera: uniform("camera", 128),
            stamp_buffer: uniform("stamps", 64 + 32 * 64),
            fill_uniform: uniform("fill", std::mem::size_of::<fs_core::FillUniform>() as u64),
            bake: texture(&device, size, LAYER_FORMAT, "baked maps"),
            baked: false,
            baked_normal: rgba_texture(&device, &queue, 1, 1, &[128, 128, 255, 255]),
            baked_id: rgba_texture(&device, &queue, 1, 1, &[128, 128, 128, 255]),
            high_baked: false,
            light_uniform: uniform("bake light", 96),
            bake_depth_pipe: depth_only_pipeline(&device),
            occlusion_pipe: pipeline(&device, "occlusion depth", shaders::OCCLUSION, true, &[wgpu::TextureFormat::R32Float], None, true),
            occlusion: None,
            bake_depth_color_pipe: pipeline(&device, "bake depth color", shaders::BAKE_DEPTH, true, &[wgpu::TextureFormat::R32Float], None, true),
            bake_accum_pipe: pipeline(&device, "bake accumulate", shaders::BAKE_ACCUM, false, &[LAYER_FORMAT], Some(wgpu::BlendState {
                color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
                alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::One, operation: wgpu::BlendOperation::Add },
            }), false),
            bake_final_pipe: pipeline(&device, "bake final", shaders::BAKE_FINAL, false, &[LAYER_FORMAT], None, false),
            fill_pipe: pipeline(&device, "fill", shaders::FILL, false, &[LAYER_FORMAT; 4], None, false),
            apply_mask_pipe: pipeline(&device, "apply mask", shaders::APPLY_MASK, false, &[LAYER_FORMAT], None, false),
            mask_mul_pipe: pipeline(&device, "folder mask", shaders::MASK_MUL, false, &[LAYER_FORMAT], Some(wgpu::BlendState {
                color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::Dst, dst_factor: wgpu::BlendFactor::Zero, operation: wgpu::BlendOperation::Add },
                alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::Zero, operation: wgpu::BlendOperation::Add },
            }), false),
            invert_pipe: pipeline(&device, "invert mask", shaders::WHITE, false, &[LAYER_FORMAT], Some(wgpu::BlendState {
                color: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::OneMinusDst, dst_factor: wgpu::BlendFactor::Zero, operation: wgpu::BlendOperation::Add },
                alpha: wgpu::BlendComponent { src_factor: wgpu::BlendFactor::One, dst_factor: wgpu::BlendFactor::Zero, operation: wgpu::BlendOperation::Add },
            }), false),
            mask_image_pipe: pipeline(&device, "mask from image", shaders::MASK_IMAGE, false, &[LAYER_FORMAT], None, false),
            mask_id_pipe: pipeline(&device, "mask from id", shaders::MASK_ID, false, &[LAYER_FORMAT], None, false),
            flatten_pipe: pipeline(&device, "flatten", shaders::PAIR_TO_SET, false, &[LAYER_FORMAT; 4], None, false),
            merge_pipe: pipeline(&device, "merge", &format!("{}{}", shaders::BLEND, shaders::MERGE), false, &[LAYER_FORMAT; 4], None, false),
            merge_uniform: uniform("merge", 48),
            layer_export_pipe: pipeline(&device, "layer export", shaders::LAYER_EXPORT, false, &[wgpu::TextureFormat::Rgba8Unorm], None, false),
            mask_export_pipe: pipeline(&device, "mask export", shaders::MASK_MUL, false, &[wgpu::TextureFormat::Rgba8Unorm], None, false),
            group_mask: texture(&device, size, LAYER_FORMAT, "folder mask"),
            quick: texture(&device, size, LAYER_FORMAT, "quick mask"),
            quick_mode: 0,
            clone_offset: None,
            clone_layer: None,
            flat: false,
            flat_channel: 0,
            geometry_pipe: pipeline(&device, "geometry", shaders::GEOMETRY, true, &[wgpu::TextureFormat::Rgba32Float, LAYER_FORMAT], None, false),
            geometry: None,
            patterns: std::collections::HashMap::new(),
            tile_patterns: std::collections::HashMap::new(),
            fill_maps: std::collections::HashMap::new(),
            lost,
            context_lost,
            white: white_texture(&device, &queue),
            clamp_sampler: device.create_sampler(&wgpu::SamplerDescriptor { mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default() }),
            alpha_tex: white_texture(&device, &queue),
            stencil_tex: white_texture(&device, &queue),
            paint_uniform: uniform("paint", 96),
            extra_role: 0.0,
            aux_roles: [0.0; 2],
            layer_uniform: uniform("layer", 96),
            export_uniform: uniform("export", 32),
            vertices: None,
            indices: None,
            view_indices: None,
            range: (0, 0),
            total: 0,
            parked: vec![None],
            current: 0,
            coverage: texture(&device, size, wgpu::TextureFormat::R8Unorm, "uv coverage"),
            mask: texture(&device, size, LAYER_FORMAT, "stroke mask"),
            ping: new_pair(&device, size),
            pong: new_pair(&device, size),
            final_set: new_pair(&device, size),
            scratch: new_set(&device, size),
            layers: Vec::new(),
            stroke: None,
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            pool: Vec::new(),
            surface,
            config,
            _instance: instance,
            uv1_maps: Default::default(),
            serial: 0,
            _adapter: adapter,
            device,
            queue,
        };
        Ok(gpu)
    }

    pub fn resize(&mut self, width: u32, height: u32) {
        self.config.width = width;
        self.config.height = height;
        self.surface.configure(&self.device, &self.config);
        self.depth = depth_texture(&self.device, width, height);
        self.scene = scene_texture(&self.device, self.config.format, width, height);
        self.bloom = bloom_texture(&self.device, width, height);
    }

    pub fn upload_mesh(&mut self, mesh: &Mesh, ranges: &[(u32, u32)], carry: &[Option<usize>]) {
        self.tile_patterns.clear();
        self.path = None;
        let data = mesh.interleaved();
        let upload = |label: &str, bytes: &[u8], usage: wgpu::BufferUsages| {
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: bytes.len().next_multiple_of(4) as u64, usage: usage | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&buffer, 0, bytes);
            buffer
        };
        self.vertices = Some(upload("vertices", bytemuck::cast_slice(&data), wgpu::BufferUsages::VERTEX));
        self.indices = Some(upload("indices", bytemuck::cast_slice(&mesh.indices), wgpu::BufferUsages::INDEX));
        self.view_indices = None;
        self.total = mesh.indices.len() as u32;
        let ranges: Vec<(u32, u32)> = if ranges.is_empty() { vec![(0, self.total)] } else { ranges.to_vec() };
        self.select_set(0);
        let mut old: Vec<Option<SetState>> = std::mem::take(&mut self.parked);
        let mut live = self.new_state(self.range);
        self.exchange(&mut live);
        if old.is_empty() {
            old.push(None);
        }
        old[0] = Some(live);
        let mut fresh: Vec<Option<SetState>> = Vec::with_capacity(ranges.len());
        for (k, range) in ranges.iter().enumerate() {
            let kept = carry.get(k).copied().flatten().and_then(|j| old.get_mut(j).and_then(|s| s.take()));
            let state = match kept {
                Some(mut s) => {
                    s.range = *range;
                    s.geometry = None;
                    s.baked = false;
                    s.high_baked = false;
                    s
                }
                None => self.new_state(*range),
            };
            fresh.push(Some(state));
        }
        self.parked = fresh;
        let mut first = self.parked[0].take().unwrap_or_else(|| self.new_state(ranges[0]));
        self.page_jobs.clear();
        self.page_in(&mut first);
        self.exchange(&mut first);
        self.current = 0;
        self.fit_shared();
        self.range = ranges[0];
        for k in 0..ranges.len() {
            self.select_set(k);
            self.prepare_set();
        }
        self.select_set(0);
    }

    fn new_state(&self, range: (u32, u32)) -> SetState {
        let size = self.default_size;
        SetState {
            size,
            extra_role: 0.0,
            aux_roles: [0.0; 2],
            base: self.base,
            range,
            layers: Vec::new(),
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            final_set: new_pair(&self.device, size),
            coverage: texture(&self.device, size, wgpu::TextureFormat::R8Unorm, "uv coverage"),
            geometry: None,
            bake: texture(&self.device, size, LAYER_FORMAT, "baked maps"),
            baked: false,
            baked_normal: rgba_texture(&self.device, &self.queue, 1, 1, &[128, 128, 255, 255]),
            baked_id: rgba_texture(&self.device, &self.queue, 1, 1, &[128, 128, 128, 255]),
            high_baked: false,
            quick: texture(&self.device, size, LAYER_FORMAT, "quick mask"),
            mask: texture(&self.device, size, LAYER_FORMAT, "stroke mask"),
            stroke: None,
            paged: None,
        }
    }

    fn page_in(&self, state: &mut SetState) {
        let Some(data) = state.paged.take() else { return };
        let size = state.size;
        let extent = wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 };
        let mut chunks = data.into_iter();
        for set in stack_sets_mut(state) {
            let fresh = new_set(&self.device, size);
            for texture in [&fresh.color, &fresh.val, &fresh.cov, &fresh.mask, &fresh.aux] {
                if let Some(bytes) = chunks.next() {
                    self.queue.write_texture(texture.as_image_copy(), &bytes, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 8), rows_per_image: Some(size) }, extent);
                }
            }
            *set = fresh;
        }
    }

    pub fn page_out(&mut self, index: usize) -> Option<js_sys::Promise> {
        if index == self.current || self.page_jobs.contains_key(&index) {
            return None;
        }
        let state = self.parked.get(index)?.as_ref()?;
        if state.paged.is_some() {
            return None;
        }
        let size = state.size;
        let textures: Vec<&wgpu::Texture> = stack_sets(state).into_iter().flat_map(|s| [&s.color, &s.val, &s.cov, &s.mask, &s.aux]).collect();
        if textures.is_empty() || size < 32 {
            return None;
        }
        let total = textures.len();
        let row = size * 8;
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let mut buffers = Vec::with_capacity(total);
        for texture in textures {
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("page out"), size: (row * size) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
            encoder.copy_texture_to_buffer(
                texture.as_image_copy(),
                wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(size) } },
                wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            );
            buffers.push(buffer);
        }
        self.queue.submit([encoder.finish()]);
        let slots = std::rc::Rc::new(std::cell::RefCell::new(vec![None; total]));
        self.page_jobs.insert(index, slots.clone());
        let mut pending = Some(buffers);
        Some(js_sys::Promise::new(&mut |resolve, reject| {
            let done = std::rc::Rc::new(std::cell::Cell::new(0usize));
            let resolve = std::rc::Rc::new(resolve);
            let reject = std::rc::Rc::new(reject);
            for (k, buffer) in pending.take().unwrap_or_default().into_iter().enumerate() {
                let (slots, done, resolve, reject, readback) = (slots.clone(), done.clone(), resolve.clone(), reject.clone(), buffer.clone());
                buffer.slice(..).map_async(wgpu::MapMode::Read, move |result| {
                    if let Err(e) = result {
                        let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Paging out failed: {e}")));
                        return;
                    }
                    let bytes = match readback.slice(..).get_mapped_range() {
                        Ok(view) => {
                            let mut bytes = Vec::new();
                            if bytes.try_reserve_exact(view.len()).is_err() {
                                slots.borrow_mut().clear();
                                let _ = reject.call1(&JsValue::NULL, &JsValue::from_str("Paging out failed: the engine's memory is full"));
                                return;
                            }
                            bytes.extend_from_slice(&view);
                            bytes
                        }
                        Err(e) => {
                            let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Paging out failed: {e}")));
                            return;
                        }
                    };
                    readback.unmap();
                    readback.destroy();
                    if let Some(slot) = slots.borrow_mut().get_mut(k) {
                        *slot = Some(bytes);
                    }
                    done.set(done.get() + 1);
                    if done.get() == total {
                        let _ = resolve.call1(&JsValue::NULL, &JsValue::from_f64(total as f64));
                    }
                });
            }
        }))
    }

    pub fn page_out_finish(&mut self, index: usize) -> u64 {
        let Some(slots) = self.page_jobs.remove(&index) else { return 0 };
        if index == self.current {
            return 0;
        }
        let data: Option<Vec<Vec<u8>>> = slots.borrow_mut().drain(..).collect();
        let Some(data) = data else { return 0 };
        let device = &self.device;
        let Some(Some(state)) = self.parked.get_mut(index) else { return 0 };
        if data.len() != stack_sets(state).len() * 5 {
            return 0;
        }
        let freed: u64 = stack_sets(state).into_iter().map(set_bytes).sum();
        for set in stack_sets_mut(state) {
            destroy_set(set);
            *set = new_set(device, 1);
        }
        state.paged = Some(data);
        freed
    }

    pub fn page_in_all(&mut self) {
        let mut parked = std::mem::take(&mut self.parked);
        for state in parked.iter_mut().flatten() {
            self.page_in(state);
        }
        self.parked = parked;
        self.page_jobs.clear();
    }

    pub fn memory(&self) -> Vec<(usize, u32, usize, u64, u64, bool)> {
        let mut out = Vec::new();
        for k in 0..self.parked.len().max(1) {
            if k == self.current {
                let resident = self.layers.iter().map(|l| set_bytes(&l.set)).sum::<u64>() + self.undo_stack.iter().chain(self.redo_stack.iter()).map(|s| set_bytes(&s.set)).sum::<u64>();
                out.push((k, self.size, self.layers.len(), resident, 0, true));
            } else if let Some(Some(state)) = self.parked.get(k) {
                let resident = stack_sets(state).into_iter().map(set_bytes).sum::<u64>();
                let paged = state.paged.as_ref().map(|d| d.iter().map(|b| b.len() as u64).sum()).unwrap_or(0);
                out.push((k, state.size, state.layers.len(), resident, paged, false));
            }
        }
        out
    }

    fn fit_shared(&mut self) {
        if self.group_mask.width() == self.size {
            return;
        }
        for t in [&self.group_mask, &self.ping.color, &self.ping.mat, &self.ping.aux, &self.pong.color, &self.pong.mat, &self.pong.aux] {
            t.destroy();
        }
        destroy_set(&self.scratch);
        self.group_mask = texture(&self.device, self.size, LAYER_FORMAT, "folder mask");
        self.ping = new_pair(&self.device, self.size);
        self.pong = new_pair(&self.device, self.size);
        self.scratch = new_set(&self.device, self.size);
    }

    pub fn set_aux_roles(&self, index: usize) -> [f32; 2] {
        if index == self.current {
            return self.aux_roles;
        }
        self.parked.get(index).and_then(|s| s.as_ref()).map(|s| s.aux_roles).unwrap_or([0.0; 2])
    }

    pub fn set_extra_role(&self, index: usize) -> f32 {
        if index == self.current {
            return self.extra_role;
        }
        self.parked.get(index).and_then(|s| s.as_ref()).map(|s| s.extra_role).unwrap_or(0.0)
    }

    pub fn set_size(&self, index: usize) -> u32 {
        if index == self.current {
            return self.size;
        }
        self.parked.get(index).and_then(|s| s.as_ref()).map(|s| s.size).unwrap_or(self.default_size)
    }

    pub fn resize_current(&mut self, size: u32) {
        if size == self.size {
            return;
        }
        self.size = size;
        self.fit_shared();
        let layers = std::mem::take(&mut self.layers);
        let mut resized = Vec::with_capacity(layers.len());
        for layer in layers {
            let next = new_set(&self.device, size);
            self.resample_set(&layer.set, &next);
            let fx = layer.fx.as_ref().map(|_| [texture(&self.device, size, LAYER_FORMAT, "mask effects"), texture(&self.device, size, LAYER_FORMAT, "mask effects")]);
            destroy_set(&layer.set);
            for t in layer.fx.iter().flatten() {
                t.destroy();
            }
            resized.push(LayerTex { id: layer.id, set: next, effects: layer.effects.clone(), fx, blank: layer.blank, pending_fill: layer.pending_fill });
        }
        self.layers = resized;
        let quick = texture(&self.device, size, LAYER_FORMAT, "quick mask");
        self.resample_one(&self.quick, &quick);
        for old in self.undo_stack.iter().chain(self.redo_stack.iter()) {
            destroy_set(&old.set);
        }
        for old in &self.pool {
            destroy_set(old);
        }
        self.undo_stack.clear();
        self.redo_stack.clear();
        self.pool.clear();
        for t in [&self.final_set.color, &self.final_set.mat, &self.final_set.aux, &self.coverage, &self.bake, &self.mask] {
            t.destroy();
        }
        self.final_set = new_pair(&self.device, size);
        self.coverage = texture(&self.device, size, wgpu::TextureFormat::R8Unorm, "uv coverage");
        self.bake = texture(&self.device, size, LAYER_FORMAT, "baked maps");
        self.mask = texture(&self.device, size, LAYER_FORMAT, "stroke mask");
        self.prepare_set();
        self.quick = quick;
    }

    pub fn max_texture_size(&self) -> u32 {
        self.device.limits().max_texture_dimension_2d
    }

    pub fn export_scaled(&self) -> bool {
        self.export_scale.is_some()
    }

    pub fn export_scale_begin(&mut self, size: u32) {
        if self.export_scale.is_some() || size == self.size {
            return;
        }
        let saved = ExportScale {
            size: self.size,
            final_set: std::mem::replace(&mut self.final_set, new_pair(&self.device, size)),
            coverage: std::mem::replace(&mut self.coverage, texture(&self.device, size, wgpu::TextureFormat::R8Unorm, "uv coverage")),
            geometry: self.geometry.take(),
            bake: std::mem::replace(&mut self.bake, texture(&self.device, size, LAYER_FORMAT, "baked maps")),
        };
        self.size = size;
        self.fit_shared();
        self.rasterize_set();
        self.resample_one(&saved.bake, &self.bake);
        self.export_scale = Some(saved);
    }

    pub fn export_scale_end(&mut self) {
        let Some(saved) = self.export_scale.take() else { return };
        self.size = saved.size;
        for t in [&self.final_set.color, &self.final_set.mat, &self.final_set.aux, &self.coverage, &self.bake] {
            t.destroy();
        }
        if let Some((p, n)) = &self.geometry {
            p.destroy();
            n.destroy();
        }
        self.final_set = saved.final_set;
        self.coverage = saved.coverage;
        self.geometry = saved.geometry;
        self.bake = saved.bake;
        for t in [&self.group_mask, &self.ping.color, &self.ping.mat, &self.ping.aux, &self.pong.color, &self.pong.mat, &self.pong.aux, &self.scratch.color, &self.scratch.val, &self.scratch.cov, &self.scratch.mask, &self.scratch.aux] {
            t.destroy();
        }
        self.fit_shared();
    }

    fn resample_set(&self, from: &Set, to: &Set) {
        let views = [view_of(&from.color), view_of(&from.val), view_of(&from.cov), view_of(&from.mask)];
        let group = bind(&self.device, &self.resample_pipe, &[
            wgpu::BindingResource::TextureView(&views[0]),
            wgpu::BindingResource::TextureView(&views[1]),
            wgpu::BindingResource::TextureView(&views[2]),
            wgpu::BindingResource::TextureView(&views[3]),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let targets = [view_of(&to.color), view_of(&to.val), view_of(&to.cov), view_of(&to.mask)];
        let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[attach(&targets[0], clear), attach(&targets[1], clear), attach(&targets[2], clear), attach(&targets[3], clear)],
                ..Default::default()
            });
            pass.set_pipeline(&self.resample_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        self.resample_one(&from.aux, &to.aux);
    }

    fn resample_one(&self, from: &wgpu::Texture, to: &wgpu::Texture) {
        let view = view_of(from);
        let group = bind(&self.device, &self.resample_one_pipe, &[wgpu::BindingResource::TextureView(&view), wgpu::BindingResource::Sampler(&self.clamp_sampler)]);
        let target = view_of(to);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
            pass.set_pipeline(&self.resample_one_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    fn exchange(&mut self, s: &mut SetState) {
        std::mem::swap(&mut self.size, &mut s.size);
        std::mem::swap(&mut self.extra_role, &mut s.extra_role);
        std::mem::swap(&mut self.aux_roles, &mut s.aux_roles);
        std::mem::swap(&mut self.base, &mut s.base);
        std::mem::swap(&mut self.range, &mut s.range);
        std::mem::swap(&mut self.layers, &mut s.layers);
        std::mem::swap(&mut self.undo_stack, &mut s.undo_stack);
        std::mem::swap(&mut self.redo_stack, &mut s.redo_stack);
        std::mem::swap(&mut self.final_set, &mut s.final_set);
        std::mem::swap(&mut self.coverage, &mut s.coverage);
        std::mem::swap(&mut self.geometry, &mut s.geometry);
        std::mem::swap(&mut self.bake, &mut s.bake);
        std::mem::swap(&mut self.baked, &mut s.baked);
        std::mem::swap(&mut self.baked_normal, &mut s.baked_normal);
        std::mem::swap(&mut self.baked_id, &mut s.baked_id);
        std::mem::swap(&mut self.high_baked, &mut s.high_baked);
        std::mem::swap(&mut self.quick, &mut s.quick);
        std::mem::swap(&mut self.mask, &mut s.mask);
        std::mem::swap(&mut self.stroke, &mut s.stroke);
    }

    pub fn quick_fill(&self, value: f64) {
        let view = view_of(&self.quick);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color { r: value, g: value, b: value, a: 1.0 }))], ..Default::default() });
        self.queue.submit([encoder.finish()]);
    }

    pub fn quick_invert(&self) {
        let view = view_of(&self.quick);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.invert_pipe);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn select_set(&mut self, to: usize) {
        if to == self.current || to >= self.parked.len() {
            return;
        }
        let Some(mut state) = self.parked[to].take() else { return };
        self.page_jobs.remove(&to);
        self.page_in(&mut state);
        self.exchange(&mut state);
        self.parked[self.current] = Some(state);
        self.current = to;
        self.fit_shared();
    }

    fn prepare_set(&mut self) {
        self.rasterize_set();
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let bv = view_of(&self.bake);
            encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&bv, wgpu::LoadOp::Clear(wgpu::Color { r: 1.0, g: 0.5, b: 0.5, a: 1.0 }))], ..Default::default() });
        }
        self.queue.submit([encoder.finish()]);
        self.baked = false;
        self.baked_normal = rgba_texture(&self.device, &self.queue, 1, 1, &[128, 128, 255, 255]);
        self.baked_id = rgba_texture(&self.device, &self.queue, 1, 1, &[128, 128, 128, 255]);
        self.high_baked = false;
        self.quick_fill(0.0);
    }

    fn rasterize_set(&mut self) {
        let view = view_of(&self.coverage);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
            pass.set_pipeline(&self.coverage_pipe);
            self.draw_mesh(&mut pass);
        }
        let pos = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("uv position map"),
            size: wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        });
        let normal = texture(&self.device, self.size, LAYER_FORMAT, "uv normal map");
        {
            let (pv, nv) = (view_of(&pos), view_of(&normal));
            let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&pv, clear), attach(&nv, clear)], ..Default::default() });
            pass.set_pipeline(&self.geometry_pipe);
            self.draw_mesh(&mut pass);
        }
        self.queue.submit([encoder.finish()]);
        self.geometry = Some((pos, normal));
    }

    pub fn set_high_bake_for(&mut self, index: usize, size: u32, normal: &[u8], id: &[u8]) {
        if index == self.current {
            return self.set_high_bake(size, normal, id);
        }
        let (n, i) = (rgba_texture(&self.device, &self.queue, size, size, normal), rgba_texture(&self.device, &self.queue, size, size, id));
        if let Some(Some(state)) = self.parked.get_mut(index) {
            state.baked_normal = n;
            state.baked_id = i;
            state.high_baked = true;
        }
    }

    pub fn set_high_bake(&mut self, size: u32, normal: &[u8], id: &[u8]) {
        self.baked_normal = rgba_texture(&self.device, &self.queue, size, size, normal);
        self.baked_id = rgba_texture(&self.device, &self.queue, size, size, id);
        self.high_baked = true;
    }

    pub fn set_view_indices(&mut self, indices: Option<&[u32]>) {
        self.view_indices = indices.map(|data| {
            let bytes: &[u8] = bytemuck::cast_slice(data);
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("view indices"), size: bytes.len().next_multiple_of(4) as u64, usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&buffer, 0, bytes);
            buffer
        });
    }

    fn draw_mesh(&self, pass: &mut wgpu::RenderPass) {
        if let (Some(v), Some(i)) = (&self.vertices, &self.indices) {
            pass.set_vertex_buffer(0, v.slice(..));
            pass.set_index_buffer(i.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(self.range.0..self.range.0 + self.range.1, 0, 0..1);
        }
    }

    /// The viewport depth as a shader can read it. WebGPU reads the depth texture itself; WebGL 2 cannot (its reads
    /// return 0, so nothing would count as visible), so there the mesh is drawn once more into an R32Float target,
    /// with the camera already written and hidden parts left out as in the viewport.
    fn occlusion_view(&mut self) -> wgpu::TextureView {
        if !self.ensure_occlusion() {
            return self.depth.create_view(&wgpu::TextureViewDescriptor { aspect: wgpu::TextureAspect::DepthOnly, ..Default::default() });
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let view = self.encode_occlusion(&mut encoder).expect("occlusion targets exist after ensure_occlusion");
        self.queue.submit([encoder.finish()]);
        view
    }

    /// On WebGL 2, makes sure the occlusion targets exist at the viewport size; false on every other backend.
    fn ensure_occlusion(&mut self) -> bool {
        if self.backend != "Gl" {
            return false;
        }
        let (w, h) = (self.depth.width(), self.depth.height());
        if self.occlusion.as_ref().map(|(c, _)| c.width() != w || c.height() != h).unwrap_or(true) {
            let color = self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("occlusion depth"),
                size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::R32Float,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            self.occlusion = Some((color, depth_texture(&self.device, w, h)));
        }
        true
    }

    /// Records the R32Float viewport depth into `encoder` when the targets exist and match the viewport (WebGL 2 only).
    fn encode_occlusion(&self, encoder: &mut wgpu::CommandEncoder) -> Option<wgpu::TextureView> {
        let (color, depth) = self.occlusion.as_ref()?;
        if color.width() != self.depth.width() || color.height() != self.depth.height() {
            return None;
        }
        let (cv, dv) = (view_of(color), view_of(depth));
        let group = bind(&self.device, &self.occlusion_pipe, &[self.camera.as_entire_binding()]);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[attach(&cv, wgpu::LoadOp::Clear(wgpu::Color { r: 1.0, g: 0.0, b: 0.0, a: 1.0 }))],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment { view: &dv, depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }), stencil_ops: None }),
                ..Default::default()
            });
            pass.set_pipeline(&self.occlusion_pipe);
            pass.set_bind_group(0, &group, &[]);
            if let (Some(v), Some(i)) = (&self.vertices, self.view_indices.as_ref().or(self.indices.as_ref())) {
                pass.set_vertex_buffer(0, v.slice(..));
                pass.set_index_buffer(i.slice(..), wgpu::IndexFormat::Uint32);
                pass.draw_indexed(0..self.total, 0, 0..1);
            }
        }
        Some(view_of(color))
    }

    fn draw_all(&self, pass: &mut wgpu::RenderPass) {
        if let (Some(v), Some(i)) = (&self.vertices, &self.indices) {
            pass.set_vertex_buffer(0, v.slice(..));
            pass.set_index_buffer(i.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..self.total, 0, 0..1);
        }
    }

    fn clear_set(&self, set: &Set) {
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for t in [&set.color, &set.val, &set.cov, &set.aux] {
            let view = view_of(t);
            encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
        }
        let mask = view_of(&set.mask);
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&mask, wgpu::LoadOp::Clear(wgpu::Color::WHITE))], ..Default::default() });
        self.queue.submit([encoder.finish()]);
    }

    pub fn fill_mask_value(&mut self, index: usize, value: f64) {
        if value == 0.0 {
            if let Some(layer) = self.layers.get_mut(index) {
                layer.blank = true;
            }
        } else {
            self.touched(index);
        }
        let view = view_of(&self.layers[index].set.mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color { r: value, g: value, b: value, a: 1.0 }))], ..Default::default() });
        self.queue.submit([encoder.finish()]);
    }

    /// Something may have written the layer's mask: it is no longer known blank, and a fill held back renders now.
    fn touched(&mut self, index: usize) {
        let Some(layer) = self.layers.get_mut(index) else { return };
        layer.blank = false;
        self.ensure_fill(index);
    }

    /// Renders a fill held back by a blank mask before anything reads the layer's own textures (export, merge, flatten).
    fn ensure_fill(&mut self, index: usize) {
        let Some(layer) = self.layers.get_mut(index) else { return };
        if let Some(uniform) = layer.pending_fill.take() {
            self.fill_into(self.layers[index].id, &self.layers[index].set, &uniform);
        }
    }

    fn touched_all(&mut self) {
        for index in 0..self.layers.len() {
            self.touched(index);
        }
    }

    /// Layers this texture set skips because their mask is known blank (no effects): counted for the status line.
    pub fn skipped_layers(&self) -> usize {
        self.layers.iter().filter(|l| l.blank && l.effects.is_empty()).count()
    }

    pub fn fill_layer_content(&mut self, index: usize, uniform: &fs_core::FillUniform) {
        if let Some(layer) = self.layers.get_mut(index) {
            if layer.blank && layer.effects.is_empty() {
                layer.pending_fill = Some(*uniform);
                return;
            }
            layer.pending_fill = None;
        }
        self.fill_into(self.layers[index].id, &self.layers[index].set, uniform);
    }

    fn fill_into(&self, id: u32, set: &Set, uniform: &fs_core::FillUniform) {
        let mut working = *uniform;
        let c = self.working_color([uniform[0], uniform[1], uniform[2]]);
        working[..3].copy_from_slice(&c);
        working[70] = if self.ap1 { 1.0 } else { 0.0 };
        working[71] = if uniform[71] > 0.5 && self.uv1_maps.contains_key(&self.current) { 1.0 } else { 0.0 };
        if self.aux_roles[0] < 0.5 {
            working[73] = 0.0;
        }
        if self.aux_roles[1] < 0.5 {
            working[75] = 0.0;
        }
        working[78] = if self.extra_role == ROLE_AO { 1.0 } else { 0.0 };
        self.fill_target(id, set, &working);
    }

    pub fn mask_from_fill(&mut self, index: usize, uniform: &fs_core::FillUniform) {
        self.touched(index);
        self.fill_target(self.layers[index].id, &self.scratch, uniform);
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_texture(self.scratch.cov.as_image_copy(), self.layers[index].set.mask.as_image_copy(), extent);
        self.queue.submit([encoder.finish()]);
    }

    fn mask_pass(&self, index: usize, pipe: &wgpu::RenderPipeline, group: &wgpu::BindGroup) {
        let target = view_of(&self.layers[index].set.mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
            pass.set_pipeline(pipe);
            pass.set_bind_group(0, group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn mask_from_image(&mut self, index: usize, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        self.touched(index);
        if width == 0 || height == 0 || width > 8192 || height > 8192 || rgba.len() != (width * height * 4) as usize {
            return Err("Mask images must be RGBA, 1 to 8192 pixels per side".into());
        }
        let image = rgba_texture(&self.device, &self.queue, width, height, rgba);
        let view = view_of(&image);
        let group = bind(&self.device, &self.mask_image_pipe, &[wgpu::BindingResource::TextureView(&view), wgpu::BindingResource::Sampler(&self.clamp_sampler)]);
        self.mask_pass(index, &self.mask_image_pipe, &group);
        Ok(())
    }

    pub fn mask_from_id(&mut self, index: usize, color: [f32; 3], tolerance: f32) -> Result<(), String> {
        if !self.high_baked {
            return Err("Bake normal and ID from a high-poly mesh first; color selection reads the ID map".into());
        }
        self.touched(index);
        self.queue.write_buffer(&self.export_uniform, 0, bytemuck::cast_slice(&[color[0], color[1], color[2], tolerance, 0.0, 0.0, 0.0, 0.0]));
        let view = view_of(&self.baked_id);
        let group = bind(&self.device, &self.mask_id_pipe, &[self.export_uniform.as_entire_binding(), wgpu::BindingResource::TextureView(&view)]);
        self.mask_pass(index, &self.mask_id_pipe, &group);
        Ok(())
    }

    pub fn flatten_into(&mut self, index: usize) {
        self.touched(index);
        let (fc, fm, fa) = (view_of(&self.final_set.color), view_of(&self.final_set.mat), view_of(&self.final_set.aux));
        let group = bind(&self.device, &self.flatten_pipe, &[wgpu::BindingResource::TextureView(&fc), wgpu::BindingResource::TextureView(&fm), wgpu::BindingResource::TextureView(&fa)]);
        let set = &self.layers[index].set;
        let (c, v, k, x) = (view_of(&set.color), view_of(&set.val), view_of(&set.cov), view_of(&set.aux));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&c, clear), attach(&v, clear), attach(&k, clear), attach(&x, clear)], ..Default::default() });
            pass.set_pipeline(&self.flatten_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn merge_layers(&mut self, top: usize, bottom: usize, target: usize, top_params: [f32; 2], bottom_params: [f32; 2], blend: u32) {
        self.ensure_fill(top);
        self.ensure_fill(bottom);
        self.touched(target);
        let data: [f32; 12] = [top_params[0], top_params[1], 0.0, 0.0, bottom_params[0], bottom_params[1], 0.0, 0.0, f32::from_bits(blend), 0.0, 0.0, 0.0];
        self.queue.write_buffer(&self.merge_uniform, 0, bytemuck::cast_slice(&data));
        let out = self.take_set();
        {
            let (t, b) = (&self.layers[top].set, &self.layers[bottom].set);
            let views = [&t.color, &t.val, &t.cov, &t.mask, &b.color, &b.val, &b.cov, &b.mask, &t.aux, &b.aux].map(view_of);
            let mut entries = vec![self.merge_uniform.as_entire_binding()];
            entries.extend(views.iter().map(wgpu::BindingResource::TextureView));
            let group = bind(&self.device, &self.merge_pipe, &entries);
            let (c, v, k, x) = (view_of(&out.color), view_of(&out.val), view_of(&out.cov), view_of(&out.aux));
            let mut encoder = self.device.create_command_encoder(&Default::default());
            {
                let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&c, clear), attach(&v, clear), attach(&k, clear), attach(&x, clear)], ..Default::default() });
                pass.set_pipeline(&self.merge_pipe);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
            let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
            let dest = &self.layers[target].set;
            for (a, b) in [(&out.color, &dest.color), (&out.val, &dest.val), (&out.cov, &dest.cov), (&out.aux, &dest.aux)] {
                encoder.copy_texture_to_texture(a.as_image_copy(), b.as_image_copy(), extent);
            }
            self.queue.submit([encoder.finish()]);
        }
        self.pool.push(out);
    }

    pub fn reproject_layers(&mut self, map: &[f32]) -> Result<(), String> {
        self.touched_all();
        let size = self.size;
        if map.len() != (size * size * 4) as usize {
            return Err("Reprojection map does not match the texture size".into());
        }
        let map_tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("reprojection map"),
            size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        self.queue.write_texture(map_tex.as_image_copy(), bytemuck::cast_slice(map), wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 16), rows_per_image: Some(size) }, wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 });
        let map_view = view_of(&map_tex);
        let extent = wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 };
        for index in 0..self.layers.len() {
            let out = self.take_set();
            {
                let s = &self.layers[index].set;
                let views = [&s.color, &s.val, &s.cov, &s.mask].map(view_of);
                let mut entries = vec![wgpu::BindingResource::TextureView(&map_view)];
                entries.extend(views.iter().map(wgpu::BindingResource::TextureView));
                entries.push(wgpu::BindingResource::Sampler(&self.clamp_sampler));
                let group = bind(&self.device, &self.reproject_pipe, &entries);
                let targets = [&out.color, &out.val, &out.cov, &out.mask].map(view_of);
                let mut encoder = self.device.create_command_encoder(&Default::default());
                {
                    let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
                    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&targets[0], clear), attach(&targets[1], clear), attach(&targets[2], clear), attach(&targets[3], clear)], ..Default::default() });
                    pass.set_pipeline(&self.reproject_pipe);
                    pass.set_bind_group(0, &group, &[]);
                    pass.draw(0..3, 0..1);
                }
                let dest = &self.layers[index].set;
                for (a, b) in [(&out.color, &dest.color), (&out.val, &dest.val), (&out.cov, &dest.cov), (&out.mask, &dest.mask)] {
                    encoder.copy_texture_to_texture(a.as_image_copy(), b.as_image_copy(), extent);
                }
                let aux_view = view_of(&s.aux);
                let mut aux_entries = vec![wgpu::BindingResource::TextureView(&map_view)];
                aux_entries.extend(std::iter::repeat_n(wgpu::BindingResource::TextureView(&aux_view), 4));
                aux_entries.push(wgpu::BindingResource::Sampler(&self.clamp_sampler));
                let aux_group = bind(&self.device, &self.reproject_pipe, &aux_entries);
                {
                    let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
                    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&targets[0], clear), attach(&targets[1], clear), attach(&targets[2], clear), attach(&targets[3], clear)], ..Default::default() });
                    pass.set_pipeline(&self.reproject_pipe);
                    pass.set_bind_group(0, &aux_group, &[]);
                    pass.draw(0..3, 0..1);
                }
                encoder.copy_texture_to_texture(out.color.as_image_copy(), dest.aux.as_image_copy(), extent);
                self.queue.submit([encoder.finish()]);
            }
            self.pool.push(out);
        }
        self.undo_stack.clear();
        self.redo_stack.clear();
        Ok(())
    }

    pub fn copy_mask(&mut self, from: usize, to: usize) {
        self.touched(to);
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_texture(self.layers[from].set.mask.as_image_copy(), self.layers[to].set.mask.as_image_copy(), extent);
        self.queue.submit([encoder.finish()]);
    }

    pub fn coverage_at(&mut self, u: f32, v: f32) -> js_sys::Promise {
        let n = self.layers.len();
        let size = self.size;
        let x = ((u.clamp(0.0, 1.0) * size as f32) as u32).min(size - 1);
        let y = ((v.clamp(0.0, 1.0) * size as f32) as u32).min(size - 1);
        let bytes = (n.max(1) * 512) as u64;
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("coverage probe"), size: bytes, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let texel = wgpu::Extent3d { width: 1, height: 1, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for (i, layer) in self.layers.iter().enumerate() {
            for (k, tex) in [&layer.set.cov, &layer.set.mask].into_iter().enumerate() {
                encoder.copy_texture_to_buffer(
                    wgpu::TexelCopyTextureInfo { texture: tex, mip_level: 0, origin: wgpu::Origin3d { x, y, z: 0 }, aspect: wgpu::TextureAspect::All },
                    wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: (i * 512 + k * 256) as u64, bytes_per_row: Some(256), rows_per_image: Some(1) } },
                    texel,
                );
            }
        }
        self.queue.submit([encoder.finish()]);
        js_sys::Promise::new(&mut |resolve, reject| {
            let readback = buffer.clone();
            buffer.slice(..).map_async(wgpu::MapMode::Read, move |result| {
                if let Err(e) = result {
                    let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Coverage readback failed: {e}")));
                    return;
                }
                let values: Vec<f32> = match readback.slice(..).get_mapped_range() {
                    Ok(view) => (0..n).map(|i| {
                        let half = |o: usize| half_to_f32(u16::from_le_bytes([view[o], view[o + 1]]));
                        let cov = (0..4).map(|c| half(i * 512 + c * 2)).fold(0.0f32, f32::max);
                        cov * half(i * 512 + 256).clamp(0.0, 1.0)
                    }).collect(),
                    Err(e) => {
                        let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Coverage readback failed: {e}")));
                        return;
                    }
                };
                readback.unmap();
                readback.destroy();
                let _ = resolve.call1(&JsValue::NULL, &js_sys::Float32Array::from(&values[..]));
            });
        })
    }

    pub fn export_layer(&mut self, index: usize, channel: u32) -> js_sys::Promise {
        self.ensure_fill(index);
        let size = self.size;
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("layer export"),
            size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let sel = [channel, u32::from(self.ap1), 0, 0];
        self.queue.write_buffer(&self.export_uniform, 0, bytemuck::cast_slice(&sel));
        let set = &self.layers[index].set;
        let (c, v, k) = (view_of(&set.color), view_of(&set.val), view_of(&set.cov));
        let group = bind(&self.device, &self.layer_export_pipe, &[
            self.export_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&c),
            wgpu::BindingResource::TextureView(&v),
            wgpu::BindingResource::TextureView(&k),
        ]);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("layer readback"), size: (size * size * 4) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let tv = view_of(&target);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&tv, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
            pass.set_pipeline(&self.layer_export_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        encoder.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 4), rows_per_image: Some(size) } },
            wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        target.destroy();
        read_rgba(buffer, size, size, size * 4, false, true)
    }

    pub fn export_mask(&mut self, index: usize) -> js_sys::Promise {
        let size = self.size;
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("mask export"),
            size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let source = view_of(&self.layers[index].set.mask);
        let group = bind(&self.device, &self.mask_export_pipe, &[wgpu::BindingResource::TextureView(&source)]);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("mask readback"), size: (size * size * 4) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let tv = view_of(&target);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&tv, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
            pass.set_pipeline(&self.mask_export_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        encoder.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 4), rows_per_image: Some(size) } },
            wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        target.destroy();
        read_rgba(buffer, size, size, size * 4, false, false)
    }

    /// Stores the UV1 lookup for texture set `set` (size by size RGBA floats from fs_core::uvmap::uv1_lookup).
    pub fn set_uv1_map(&mut self, set: usize, size: u32, data: &[f32]) {
        let map = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("uv1 lookup"),
            size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba32Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        self.queue.write_texture(map.as_image_copy(), bytemuck::cast_slice(data), wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * 16), rows_per_image: Some(size) }, wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 });
        if let Some(old) = self.uv1_maps.insert(set, map) {
            old.destroy();
        }
    }

    pub fn clear_uv1_maps(&mut self) {
        for (_, map) in self.uv1_maps.drain() {
            map.destroy();
        }
    }

    fn fill_target(&self, id: u32, set: &Set, uniform: &fs_core::FillUniform) {
        let Some(geometry) = &self.geometry else { return };
        let mut uniform = *uniform;
        if !self.uv1_maps.contains_key(&self.current) {
            uniform[71] = 0.0;
        }
        if !self.fill_maps.contains_key(&id) {
            uniform[76] = 0.0;
        }
        self.queue.write_buffer(&self.fill_uniform, 0, bytemuck::cast_slice(&uniform));
        let (pv, nv) = (view_of(&geometry.0), view_of(&geometry.1));
        let tile = if uniform[12] > 5.5 { self.tile_patterns.get(&(self.current, id)) } else { None };
        let pattern = view_of(tile.or(self.patterns.get(&id)).unwrap_or(&self.white));
        let bake = view_of(&self.bake);
        let uv1 = view_of(self.uv1_maps.get(&self.current).unwrap_or(&geometry.0));
        let maps = view_of(self.fill_maps.get(&id).unwrap_or(&self.white));
        let group = bind(&self.device, &self.fill_pipe, &[
            self.fill_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&pv),
            wgpu::BindingResource::TextureView(&nv),
            wgpu::BindingResource::TextureView(&pattern),
            wgpu::BindingResource::Sampler(&self.sampler),
            wgpu::BindingResource::TextureView(&bake),
            wgpu::BindingResource::TextureView(&uv1),
            wgpu::BindingResource::TextureView(&maps),
        ]);
        let (c, v, k, x) = (view_of(&set.color), view_of(&set.val), view_of(&set.cov), view_of(&set.aux));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&c, clear), attach(&v, clear), attach(&k, clear), attach(&x, clear)], ..Default::default() });
            pass.set_pipeline(&self.fill_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn bake_maps(&mut self, center: Vec3, radius: f32, directions: u32) -> Result<(), String> {
        let Some((pos, normal)) = &self.geometry else { return Err("Load a mesh before baking".into()) };
        let res = 1024;
        let depth = depth_texture(&self.device, res, res);
        let depth_view = view_of(&depth);
        let depth_sample = depth.create_view(&wgpu::TextureViewDescriptor { aspect: wgpu::TextureAspect::DepthOnly, ..Default::default() });
        // WebGL 2 cannot read a depth texture in a shader, so there the depth pass also writes it as R32Float.
        let gl = self.backend == "Gl";
        let depth_color = gl.then(|| {
            self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("bake depth color"),
                size: wgpu::Extent3d { width: res, height: res, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::R32Float,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
        });
        let depth_color_view = depth_color.as_ref().map(view_of);
        let depth_sample = depth_color_view.clone().unwrap_or(depth_sample);
        let depth_pipe = if gl { &self.bake_depth_color_pipe } else { &self.bake_depth_pipe };
        let accum = texture(&self.device, self.size, LAYER_FORMAT, "bake accumulation");
        let accum_view = view_of(&accum);
        let (pv, nv) = (view_of(pos), view_of(normal));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&accum_view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
        self.queue.submit([encoder.finish()]);
        let r = radius.max(1e-6);
        let golden = std::f32::consts::PI * (3.0 - 5.0f32.sqrt());
        let count = directions.clamp(8, 256);
        for k in 0..count {
            let y = 1.0 - 2.0 * (k as f32 + 0.5) / count as f32;
            let ring = (1.0 - y * y).max(0.0).sqrt();
            let theta = golden * k as f32;
            let dir = [theta.cos() * ring, y, theta.sin() * ring];
            let up = if dir[1].abs() > 0.9 { [1.0, 0.0, 0.0] } else { [0.0, 1.0, 0.0] };
            let right = fs_core::normalize(fs_core::cross(up, dir));
            let up = fs_core::cross(dir, right);
            let hs = r * 1.05;
            let range = 4.0 * r;
            let eye = fs_core::add(center, fs_core::scale(dir, 2.0 * r));
            let rows = [
                [right[0] / hs, right[1] / hs, right[2] / hs, -dot(right, center) / hs],
                [up[0] / hs, up[1] / hs, up[2] / hs, -dot(up, center) / hs],
                [-dir[0] / range, -dir[1] / range, -dir[2] / range, dot(dir, eye) / range],
                [0.0, 0.0, 0.0, 1.0],
            ];
            let mut data = [0.0f32; 24];
            for c in 0..4 {
                for row in 0..4 {
                    data[c * 4 + row] = rows[row][c];
                }
            }
            data[16..20].copy_from_slice(&[dir[0], dir[1], dir[2], 0.0]);
            data[20..24].copy_from_slice(&[0.003, range, r, 0.05 * r]);
            self.queue.write_buffer(&self.light_uniform, 0, bytemuck::cast_slice(&data));
            let depth_group = bind(&self.device, depth_pipe, &[self.light_uniform.as_entire_binding()]);
            let accum_group = bind(&self.device, &self.bake_accum_pipe, &[
                self.light_uniform.as_entire_binding(),
                wgpu::BindingResource::TextureView(&pv),
                wgpu::BindingResource::TextureView(&nv),
                wgpu::BindingResource::TextureView(&depth_sample),
            ]);
            let mut encoder = self.device.create_command_encoder(&Default::default());
            {
                let colors = match &depth_color_view {
                    Some(view) => vec![attach(view, wgpu::LoadOp::Clear(wgpu::Color { r: 1.0, g: 0.0, b: 0.0, a: 1.0 }))],
                    None => Vec::new(),
                };
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                    color_attachments: &colors,
                    depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment { view: &depth_view, depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }), stencil_ops: None }),
                    ..Default::default()
                });
                pass.set_pipeline(depth_pipe);
                pass.set_bind_group(0, &depth_group, &[]);
                self.draw_all(&mut pass);
            }
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&accum_view, wgpu::LoadOp::Load)], ..Default::default() });
                pass.set_pipeline(&self.bake_accum_pipe);
                pass.set_bind_group(0, &accum_group, &[]);
                pass.draw(0..3, 0..1);
            }
            self.queue.submit([encoder.finish()]);
        }
        let group = bind(&self.device, &self.bake_final_pipe, &[
            self.light_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&accum_view),
            wgpu::BindingResource::TextureView(&pv),
            wgpu::BindingResource::TextureView(&nv),
        ]);
        let bake_view = view_of(&self.bake);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&bake_view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
            pass.set_pipeline(&self.bake_final_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        self.baked = true;
        Ok(())
    }

    pub fn trace_begin(&mut self, nodes: &[f32], tris: &[f32], radius: f32, rays: u32) -> Result<(), String> {
        let Some((pos, normal)) = &self.geometry else { return Err("Load a mesh before baking".into()) };
        if !self.baked {
            return Err("Bake mesh maps before tracing".into());
        }
        let storage = |label: &str, data: &[f32]| {
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: (data.len() * 4) as u64, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&buffer, 0, bytemuck::cast_slice(data));
            buffer
        };
        let node_buffer = storage("bvh nodes", nodes);
        let tri_buffer = storage("bvh triangles", tris);
        let params = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("trace"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let r = radius.max(1e-6);
        self.queue.write_buffer(&params, 0, bytemuck::cast_slice(&[rays.clamp(4, 256) as f32, 2.0 * r, r, 0.0]));
        let previous = texture(&self.device, self.size, LAYER_FORMAT, "bake before tracing");
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_texture(self.bake.as_image_copy(), previous.as_image_copy(), extent);
        self.queue.submit([encoder.finish()]);
        let (pv, nv, prev_view) = (view_of(pos), view_of(normal), view_of(&previous));
        let group = bind(&self.device, &self.trace_pipe, &[
            params.as_entire_binding(),
            wgpu::BindingResource::TextureView(&pv),
            wgpu::BindingResource::TextureView(&nv),
            wgpu::BindingResource::TextureView(&prev_view),
            node_buffer.as_entire_binding(),
            tri_buffer.as_entire_binding(),
        ]);
        self.trace_job = Some((group, 0));
        Ok(())
    }

    pub fn trace_step(&mut self, rows: u32) -> bool {
        let Some((group, y)) = self.trace_job.take() else { return true };
        let rows = rows.max(1).min(self.size - y);
        let bake_view = view_of(&self.bake);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&bake_view, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.trace_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.set_scissor_rect(0, y, self.size, rows);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        if y + rows < self.size {
            self.trace_job = Some((group, y + rows));
            return false;
        }
        true
    }

    pub fn path_scene(&mut self, nodes: &[f32], tris: &[f32], attrs: &[f32]) {
        let storage = |label: &str, data: &[f32]| {
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some(label), size: (data.len().max(4) * 4) as u64, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&buffer, 0, bytemuck::cast_slice(data));
            buffer
        };
        let roles = storage("path roles", &vec![0.0f32; self.parked.len().max(4)]);
        self.path = Some(PathScene { nodes: storage("path nodes", nodes), tris: storage("path triangles", tris), attrs: storage("path attributes", attrs), roles, arrays: None, accum: None, filtered: None, cur: 0, samples: 0, seed: 0 });
    }

    pub fn working_color(&self, c: [f32; 3]) -> [f32; 3] {
        if self.ap1 { mat3(&TO_AP1, c) } else { c }
    }

    pub fn set_working_space(&mut self, ap1: bool) {
        if ap1 == self.ap1 {
            return;
        }
        self.page_in_all();
        let m = if ap1 { TO_AP1 } else { FROM_AP1 };
        let uniform = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("color matrix"), size: 48, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&uniform, 0, bytemuck::cast_slice(&[m[0], m[1], m[2], 0.0, m[3], m[4], m[5], 0.0, m[6], m[7], m[8], 0.0]));
        let mut targets: Vec<&wgpu::Texture> = self.layers.iter().map(|l| &l.set.color).collect();
        targets.push(&self.final_set.color);
        for state in self.parked.iter().flatten() {
            targets.extend(state.layers.iter().map(|l| &l.set.color));
            targets.push(&state.final_set.color);
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let mut temps = Vec::with_capacity(targets.len());
        for target in &targets {
            let temp = texture(&self.device, target.width(), LAYER_FORMAT, "color matrix source");
            encoder.copy_texture_to_texture(target.as_image_copy(), temp.as_image_copy(), wgpu::Extent3d { width: target.width(), height: target.height(), depth_or_array_layers: 1 });
            temps.push(temp);
        }
        for (target, temp) in targets.iter().zip(temps.iter()) {
            let source = view_of(temp);
            let group = bind(&self.device, &self.color_matrix_pipe, &[uniform.as_entire_binding(), wgpu::BindingResource::TextureView(&source)]);
            let out = view_of(target);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&out, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.color_matrix_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        self.undo_stack.clear();
        self.redo_stack.clear();
        for state in self.parked.iter_mut().flatten() {
            state.undo_stack.clear();
            state.redo_stack.clear();
        }
        self.ap1 = ap1;
    }

    pub fn set_display_lut(&mut self, size: u32, rgb: &[f32]) {
        self.display_lut = lut_texture(&self.device, &self.queue, size, rgb);
    }

    pub fn idle(&self) -> js_sys::Promise {
        js_sys::Promise::new(&mut |resolve, _| {
            self.queue.on_submitted_work_done(move || {
                let _ = resolve.call0(&JsValue::NULL);
            });
        })
    }

    pub fn has_path_scene(&self) -> bool {
        self.path.is_some()
    }

    pub fn drop_path(&mut self) {
        self.path = None;
    }

    pub fn path_samples(&self) -> u32 {
        self.path.as_ref().map(|p| p.samples).unwrap_or(0)
    }

    pub fn path_side(&self) -> u32 {
        self.path.as_ref().and_then(|p| p.arrays.as_ref()).map(|a| a[0].width()).unwrap_or(0)
    }

    pub fn path_reset(&mut self, normal_strength: f32) {
        let Some(mut scene) = self.path.take() else { return };
        let count = self.parked.len().max(1);
        let biggest = (0..count).map(|k| self.set_size(k)).max().unwrap_or(self.size);
        let side = biggest.min(if count <= 2 { 2048 } else { 1024 });
        let fits = scene.arrays.as_ref().map(|a| a[0].width() == side && a[0].depth_or_array_layers() == count as u32).unwrap_or(false);
        if !fits {
            let array = |label: &str| self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width: side, height: side, depth_or_array_layers: count as u32 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: LAYER_FORMAT,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            scene.arrays = Some([array("path color"), array("path material"), array("path normal")]);
        }
        let roles: Vec<f32> = (0..count).map(|k| self.set_extra_role(k)).collect();
        self.queue.write_buffer(&scene.roles, 0, bytemuck::cast_slice(&roles));
        let gather = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("path gather"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&gather, 0, bytemuck::cast_slice(&[normal_strength, 0.0f32, 0.0, 0.0]));
        let (width, height) = self.path_size.unwrap_or((self.config.width.max(1), self.config.height.max(1)));
        let sized = scene.accum.as_ref().map(|a| a[0].width() == width && a[0].height() == height).unwrap_or(false);
        if !sized {
            let accum = |label: &str, format: wgpu::TextureFormat| self.device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            });
            let wide = wgpu::TextureFormat::Rgba32Float;
            scene.accum = Some([accum("path color", wide), accum("path albedo", LAYER_FORMAT), accum("path normal", LAYER_FORMAT), accum("path color", wide), accum("path albedo", LAYER_FORMAT), accum("path normal", LAYER_FORMAT)]);
            scene.filtered = Some([accum("path filtered", wide), accum("path filtered", wide)]);
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        if let Some(arrays) = scene.arrays.as_ref() {
            for k in 0..count {
                let source = if k == self.current { Some((&self.final_set, &self.baked_normal)) } else { self.parked.get(k).and_then(|s| s.as_ref()).map(|s| (&s.final_set, &s.baked_normal)) };
                let Some((pair, normal)) = source else { continue };
                let (fc, fm, bn) = (view_of(&pair.color), view_of(&pair.mat), view_of(normal));
                let group = bind(&self.device, &self.path_gather_pipe, &[
                    gather.as_entire_binding(),
                    wgpu::BindingResource::TextureView(&fc),
                    wgpu::BindingResource::TextureView(&fm),
                    wgpu::BindingResource::TextureView(&bn),
                    wgpu::BindingResource::Sampler(&self.sampler),
                ]);
                let layer = |t: &wgpu::Texture| t.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2), base_array_layer: k as u32, array_layer_count: Some(1), ..Default::default() });
                let (lc, lm, ln) = (layer(&arrays[0]), layer(&arrays[1]), layer(&arrays[2]));
                let clear = wgpu::LoadOp::Clear(wgpu::Color::BLACK);
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&lc, clear), attach(&lm, clear), attach(&ln, clear)], ..Default::default() });
                pass.set_pipeline(&self.path_gather_pipe);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
        }
        if let Some(accum) = scene.accum.as_ref() {
            let (c, a, n) = (view_of(&accum[scene.cur * 3]), view_of(&accum[scene.cur * 3 + 1]), view_of(&accum[scene.cur * 3 + 2]));
            let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
            encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&c, clear), attach(&a, clear), attach(&n, clear)], ..Default::default() });
        }
        self.queue.submit([encoder.finish()]);
        scene.samples = 0;
        self.path = Some(scene);
    }

    pub fn path_sample(&mut self, eye: Vec3, bounces: u32, radius: f32) {
        let Some(scene) = self.path.as_mut() else { return };
        let (Some(arrays), Some(accum)) = (scene.arrays.as_ref(), scene.accum.as_ref()) else { return };
        scene.seed = scene.seed.wrapping_add(1) % 16_000_000;
        self.queue.write_buffer(&self.path_uniform, 0, bytemuck::cast_slice(&[eye[0], eye[1], eye[2], scene.seed as f32, bounces as f32, radius.max(1e-6) * 2e-4, self.path_lens[0], self.path_lens[1], self.path_scatter.max(1e-6), 0.0, 0.0, 0.0]));
        self.queue.write_buffer(&self.env_uniform, 0, bytemuck::cast_slice(&self.env_params));
        let (e0, e1, e2) = (view_of(&self.env_textures[0]), view_of(&self.env_textures[1]), view_of(&self.env_textures[2]));
        let array_view = |t: &wgpu::Texture| t.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2Array), ..Default::default() });
        let (ca, ma, na) = (array_view(&arrays[0]), array_view(&arrays[1]), array_view(&arrays[2]));
        let (from, to) = (scene.cur * 3, (1 - scene.cur) * 3);
        let (prev, prev_albedo, prev_normal) = (view_of(&accum[from]), view_of(&accum[from + 1]), view_of(&accum[from + 2]));
        let (next, next_albedo, next_normal) = (view_of(&accum[to]), view_of(&accum[to + 1]), view_of(&accum[to + 2]));
        let group = bind(&self.device, &self.path_pipe, &[
            self.path_uniform.as_entire_binding(),
            self.env_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&e0),
            wgpu::BindingResource::TextureView(&e1),
            wgpu::BindingResource::TextureView(&e2),
            wgpu::BindingResource::Sampler(&self.sampler),
            scene.nodes.as_entire_binding(),
            scene.tris.as_entire_binding(),
            scene.attrs.as_entire_binding(),
            scene.roles.as_entire_binding(),
            wgpu::BindingResource::TextureView(&ca),
            wgpu::BindingResource::TextureView(&ma),
            wgpu::BindingResource::TextureView(&na),
            wgpu::BindingResource::TextureView(&prev),
            wgpu::BindingResource::TextureView(&prev_albedo),
            wgpu::BindingResource::TextureView(&prev_normal),
            self.env_cdf.as_entire_binding(),
        ]);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let clear = wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&next, clear), attach(&next_albedo, clear), attach(&next_normal, clear)], ..Default::default() });
            pass.set_pipeline(&self.path_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
        scene.cur = 1 - scene.cur;
        scene.samples += 1;
        let inflight = self.path_inflight.clone();
        inflight.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        self.queue.on_submitted_work_done(move || {
            inflight.fetch_sub(1, std::sync::atomic::Ordering::Relaxed);
        });
    }

    pub fn path_read(&mut self) -> Result<js_sys::Promise, String> {
        let (width, height) = self.path.as_ref().and_then(|p| p.accum.as_ref()).map(|a| (a[0].width(), a[0].height())).ok_or("Nothing has been traced yet")?;
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("path render"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.config.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let row = (width * 4).next_multiple_of(256);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("path render readback"), size: (row * height) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        if !self.encode_path(&mut encoder, &target) {
            return Err("Nothing has been traced yet".into());
        }
        encoder.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(height) } },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        target.destroy();
        let bgra = matches!(self.config.format, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb);
        Ok(read_rgba(buffer, width, height, row, bgra, false))
    }

    pub fn path_ready(&self) -> bool {
        self.path_inflight.load(std::sync::atomic::Ordering::Relaxed) < 2
    }

    fn encode_path(&self, encoder: &mut wgpu::CommandEncoder, target: &wgpu::Texture) -> bool {
        let Some(scene) = self.path.as_ref() else { return false };
        let Some(accum) = scene.accum.as_ref() else { return false };
        if accum[0].width() != target.width() || accum[0].height() != target.height() {
            return false;
        }
        let (albedo, normal) = (view_of(&accum[scene.cur * 3 + 1]), view_of(&accum[scene.cur * 3 + 2]));
        let mut shown = view_of(&accum[scene.cur * 3]);
        let mut divisor = scene.samples as f32;
        if let (true, Some(filtered)) = (self.path_denoise && scene.samples > 0, scene.filtered.as_ref()) {
            let sigma = (2.0 / (scene.samples as f32).sqrt()).clamp(0.08, 1.5);
            for (pass_index, uniform) in self.path_filter_uniforms.iter().enumerate() {
                let input = if pass_index == 0 { view_of(&accum[scene.cur * 3]) } else { view_of(&filtered[(pass_index + 1) % 2]) };
                let output = view_of(&filtered[pass_index % 2]);
                let first = if pass_index == 0 { scene.samples as f32 } else { 1.0 };
                self.queue.write_buffer(uniform, 0, bytemuck::cast_slice(&[(1u32 << pass_index) as f32, first, 0.0, sigma * 0.7f32.powi(pass_index as i32)]));
                let group = bind(&self.device, &self.path_filter_pipe, &[
                    uniform.as_entire_binding(),
                    wgpu::BindingResource::TextureView(&input),
                    wgpu::BindingResource::TextureView(&albedo),
                    wgpu::BindingResource::TextureView(&normal),
                ]);
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&output, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
                pass.set_pipeline(&self.path_filter_pipe);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
            shown = view_of(&filtered[(self.path_filter_uniforms.len() - 1) % 2]);
            divisor = 1.0;
        }
        self.queue.write_buffer(&self.path_show_uniform, 0, bytemuck::cast_slice(&[divisor, 0.0f32, 0.0, 0.0, 0.075, 0.078, 0.086, 1.0]));
        self.queue.write_buffer(&self.env_uniform, 0, bytemuck::cast_slice(&self.env_params));
        let lut = view_of(&self.display_lut);
        let group = bind(&self.device, &self.path_show_pipe, &[
            self.path_show_uniform.as_entire_binding(),
            self.env_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&shown),
            wgpu::BindingResource::TextureView(&lut),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let post = self.post_params[19] > 0.5 && self.scene.width() == target.width() && self.scene.height() == target.height();
        let out = if post { view_of(&self.scene) } else { view_of(target) };
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&out, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
            pass.set_pipeline(&self.path_show_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        if post {
            let mut params = self.post_params;
            params[4] = 0.0;
            self.encode_post(encoder, target, params);
        }
        true
    }

    pub fn trace_progress(&self) -> f32 {
        self.trace_job.as_ref().map(|(_, y)| *y as f32 / self.size as f32).unwrap_or(1.0)
    }

    pub fn set_pattern(&mut self, id: u32, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        if width == 0 || height == 0 || width > 4096 || height > 4096 || rgba.len() != (width * height * 4) as usize {
            return Err("Fill images must be RGBA, 1 to 4096 pixels per side".into());
        }
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("fill pattern"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        self.queue.write_texture(texture.as_image_copy(), rgba, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) }, wgpu::Extent3d { width, height, depth_or_array_layers: 1 });
        self.patterns.insert(id, texture);
        Ok(())
    }

    fn pattern(&self, id: u32, tile: bool) -> Option<&wgpu::Texture> {
        if tile { self.tile_patterns.get(&(self.current, id)) } else { self.patterns.get(&id) }
    }

    pub fn pattern_size(&self, id: u32, tile: bool) -> Option<(u32, u32)> {
        self.pattern(id, tile).map(|t| (t.width(), t.height()))
    }

    /// Project save: a fill image's RGBA8 pixels, rows top to bottom, as `set_pattern` received them.
    pub fn read_pattern(&self, id: u32, tile: bool) -> Option<js_sys::Promise> {
        let texture = self.pattern(id, tile)?;
        let (width, height) = (texture.width(), texture.height());
        let row = (width * 4).next_multiple_of(256);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("fill image readback"), size: row as u64 * height as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(height) } },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        Some(read_rgba(buffer, width, height, row, false, true))
    }

    /// `halves`: RGBA half floats, little endian, rows top to bottom (roughness, metallic, height, ambient occlusion).
    pub fn set_fill_maps(&mut self, id: u32, width: u32, height: u32, halves: &[u8]) -> Result<(), String> {
        if width == 0 || height == 0 || width > 4096 || height > 4096 || halves.len() != width as usize * height as usize * 8 {
            return Err("Fill image maps must be RGBA half floats, 1 to 4096 pixels per side".into());
        }
        let extent = wgpu::Extent3d { width, height, depth_or_array_layers: 1 };
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("fill image maps"),
            size: extent,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: LAYER_FORMAT,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        self.queue.write_texture(texture.as_image_copy(), halves, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 8), rows_per_image: Some(height) }, extent);
        self.fill_maps.insert(id, texture);
        Ok(())
    }

    pub fn fill_maps_size(&self, id: u32) -> Option<(u32, u32)> {
        self.fill_maps.get(&id).map(|t| (t.width(), t.height()))
    }

    /// Project save: a fill layer's image maps as `set_fill_maps` received them.
    pub fn read_fill_maps(&self, id: u32) -> Option<js_sys::Promise> {
        let texture = self.fill_maps.get(&id)?;
        let (width, height) = (texture.width(), texture.height());
        let row = (width * 8).next_multiple_of(256);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("fill image maps readback"), size: row as u64 * height as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_buffer(
            texture.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(height) } },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        Some(read_rgba(buffer, width * 2, height, row, false, true))
    }

    pub fn set_tile_pattern(&mut self, id: u32, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        let shared = self.patterns.remove(&id);
        let result = self.set_pattern(id, width, height, rgba);
        if let Some(texture) = self.patterns.remove(&id) {
            self.tile_patterns.insert((self.current, id), texture);
        }
        if let Some(texture) = shared {
            self.patterns.insert(id, texture);
        }
        result
    }

    fn take_set(&mut self) -> Set {
        while let Some(set) = self.pool.pop() {
            if set.color.width() == self.size {
                return set;
            }
        }
        new_set(&self.device, self.size)
    }

    fn copy_set(&self, encoder: &mut wgpu::CommandEncoder, from: &Set, to: &Set) {
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        for (a, b) in [(&from.color, &to.color), (&from.val, &to.val), (&from.cov, &to.cov), (&from.mask, &to.mask), (&from.aux, &to.aux)] {
            encoder.copy_texture_to_texture(a.as_image_copy(), b.as_image_copy(), extent);
        }
    }

    pub fn insert_layer(&mut self, at: usize, id: u32) {
        let set = self.take_set();
        self.clear_set(&set);
        self.layers.insert(at, LayerTex { id, set, effects: Vec::new(), fx: None, blank: false, pending_fill: None });
    }

    pub fn remove_layer(&mut self, index: usize, id: u32) {
        let layer = self.layers.remove(index);
        self.patterns.remove(&id);
        self.fill_maps.remove(&id);
        self.tile_patterns.remove(&(self.current, id));
        self.pool.push(layer.set);
        let (keep_u, drop_u): (Vec<_>, Vec<_>) = std::mem::take(&mut self.undo_stack).into_iter().partition(|s| s.layer != id);
        let (keep_r, drop_r): (Vec<_>, Vec<_>) = std::mem::take(&mut self.redo_stack).into_iter().partition(|s| s.layer != id);
        self.undo_stack = keep_u;
        self.redo_stack = keep_r;
        self.pool.extend(drop_u.into_iter().chain(drop_r).map(|s| s.set));
    }

    pub fn has_layer(&self, id: u32) -> bool {
        self.layers.iter().any(|l| l.id == id)
    }

    /// Gives the current set's layer `from` the id `to`, keeping its textures, undo steps and tile image.
    pub fn relabel_layer(&mut self, from: u32, to: u32) {
        for layer in self.layers.iter_mut().filter(|l| l.id == from) {
            layer.id = to;
        }
        for step in self.undo_stack.iter_mut().chain(self.redo_stack.iter_mut()).filter(|s| s.layer == from) {
            step.layer = to;
        }
        if let Some(image) = self.tile_patterns.remove(&(self.current, from)) {
            self.tile_patterns.insert((self.current, to), image);
        }
    }

    pub fn reorder(&mut self, ids: &[u32]) {
        self.layers.sort_by_key(|l| ids.iter().position(|id| *id == l.id).unwrap_or(usize::MAX));
    }

    fn build_group_mask(&self, masks: &[&wgpu::Texture]) {
        let target = view_of(&self.group_mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Clear(wgpu::Color::WHITE))], ..Default::default() });
        for mask in masks {
            let source = view_of(mask);
            let group = bind(&self.device, &self.mask_mul_pipe, &[wgpu::BindingResource::TextureView(&source)]);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.mask_mul_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn begin_stroke(&mut self, index: usize) {
        self.touched(index);
        if let Some((_, snap)) = self.stroke.take() {
            self.pool.push(snap.set);
        }
        let set = self.take_set();
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.copy_set(&mut encoder, &self.layers[index].set, &set);
        {
            let view = view_of(&self.mask);
            encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
        }
        if self.quick_mode == 1 {
            let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
            encoder.copy_texture_to_texture(self.quick.as_image_copy(), set.mask.as_image_copy(), extent);
        }
        self.queue.submit([encoder.finish()]);
        self.serial += 1;
        self.stroke = Some((index, Snapshot { layer: self.layers[index].id, set, serial: self.serial }));
    }

    /// Serial of the step the next undo would revert on the current texture set.
    pub fn undo_top(&self) -> Option<u64> {
        self.undo_stack.last().map(|s| s.serial)
    }

    /// Serial of the step the next redo would restore on the current texture set.
    pub fn redo_top(&self) -> Option<u64> {
        self.redo_stack.last().map(|s| s.serial)
    }

    /// Serial of the stroke in progress on the current texture set.
    pub fn stroke_serial(&self) -> Option<u64> {
        self.stroke.as_ref().map(|(_, s)| s.serial)
    }

    pub fn mask_triangles(&self, indices: &[u32], triangles: &[u32]) {
        let view = view_of(&self.mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        let selected: Vec<u32> = triangles.iter().flat_map(|&t| indices[t as usize * 3..t as usize * 3 + 3].iter().copied()).collect();
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
        if let (Some(v), false) = (&self.vertices, selected.is_empty()) {
            let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("polygon fill indices"), size: (selected.len() * 4) as u64, usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&buffer, 0, bytemuck::cast_slice(&selected));
            pass.set_pipeline(&self.region_pipe);
            pass.set_vertex_buffer(0, v.slice(..));
            pass.set_index_buffer(buffer.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..selected.len() as u32, 0, 0..1);
        }
        drop(pass);
        self.queue.submit([encoder.finish()]);
    }

    pub fn mask_cover(&mut self, width: u32, height: u32, rgba: &[u8], bounds: [f32; 4], uv: bool, cull: bool, view_proj: [f32; 16], eye: Vec3) -> Result<(), String> {
        if width == 0 || height == 0 || width > 8192 || height > 8192 || rgba.len() != (width * height * 4) as usize {
            return Err("A path coverage image must be RGBA, 1 to 8192 pixels per side".into());
        }
        let extent = wgpu::Extent3d { width, height, depth_or_array_layers: 1 };
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("path coverage"),
            size: extent,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        self.queue.write_texture(texture.as_image_copy(), rgba, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) }, extent);
        self.queue.write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera_bytes(view_proj, eye, None, 1.0, 1.0, 0.0)));
        let params = [bounds[0], bounds[1], bounds[2], bounds[3], if uv { 1.0 } else { 0.0 }, if cull { 1.0 } else { 0.0 }, 0.0, 0.0];
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("path cover"), size: 32, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&buffer, 0, bytemuck::cast_slice(&params));
        let depth_view = self.occlusion_view();
        let cover_view = view_of(&texture);
        let group = bind(&self.device, &self.cover_pipe, &[
            self.camera.as_entire_binding(),
            buffer.as_entire_binding(),
            wgpu::BindingResource::TextureView(&depth_view),
            wgpu::BindingResource::TextureView(&cover_view),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let view = view_of(&self.mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT))], ..Default::default() });
            pass.set_pipeline(&self.cover_pipe);
            pass.set_bind_group(0, &group, &[]);
            self.draw_mesh(&mut pass);
        }
        self.queue.submit([encoder.finish()]);
        Ok(())
    }

    pub fn fill_mask(&self) {
        let view = view_of(&self.mask);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color::WHITE))], ..Default::default() });
        self.queue.submit([encoder.finish()]);
    }

    pub fn end_stroke(&mut self) {
        if self.quick_mode == 1 {
            if let Some((_, snap)) = self.stroke.take() {
                self.pool.push(snap.set);
            }
            return;
        }
        if let Some((_, snap)) = self.stroke.take() {
            self.undo_stack.push(snap);
            // Each step holds a full copy of one layer (five textures), so the depth follows a memory budget per
            // texture set rather than a fixed count: 24 steps at 1024, 6 at 2048, 4 at 4096 and above.
            let step = self.size as u64 * self.size as u64 * 8 * 5;
            let limit = ((UNDO_BUDGET / step.max(1)) as usize).clamp(4, UNDO_LIMIT);
            while self.undo_stack.len() > limit {
                let old = self.undo_stack.remove(0);
                self.pool.push(old.set);
            }
            let redo = std::mem::take(&mut self.redo_stack);
            self.pool.extend(redo.into_iter().map(|s| s.set));
        }
        // Spare snapshot textures are kept for reuse, but only a few: the rest are released at once.
        while self.pool.len() > POOL_LIMIT {
            if let Some(set) = self.pool.pop() {
                for t in [&set.color, &set.val, &set.cov, &set.mask, &set.aux] {
                    t.destroy();
                }
            }
        }
    }

    fn swap(&mut self, entry: &Snapshot, layer_ids: &[u32]) -> bool {
        let Some(index) = layer_ids.iter().position(|id| *id == entry.layer) else { return false };
        self.touched(index);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.copy_set(&mut encoder, &self.layers[index].set, &self.scratch);
        self.copy_set(&mut encoder, &entry.set, &self.layers[index].set);
        self.copy_set(&mut encoder, &self.scratch, &entry.set);
        self.queue.submit([encoder.finish()]);
        true
    }

    pub fn undo(&mut self, layer_ids: &[u32]) -> bool {
        let Some(entry) = self.undo_stack.pop() else { return false };
        let ok = self.swap(&entry, layer_ids);
        self.redo_stack.push(entry);
        ok
    }

    pub fn redo(&mut self, layer_ids: &[u32]) -> bool {
        let Some(entry) = self.redo_stack.pop() else { return false };
        let ok = self.swap(&entry, layer_ids);
        self.undo_stack.push(entry);
        ok
    }

    pub fn set_environment(&mut self, width: u32, height: u32, rgb: &[f32]) -> Result<(), String> {
        let (w, h) = (width as usize, height as usize);
        if w < 8 || h < 4 || w > 16384 || h > 8192 || rgb.len() != w * h * 3 {
            return Err("An environment is an equirectangular RGB float image, 8 to 16384 pixels wide".into());
        }
        let sw = w.min(2048);
        let sh = (sw / 2).max(1);
        let sharp = shrink(rgb, w, h, sw, sh);
        let mid = blur_wrap(&shrink(&sharp, sw, sh, 128, 64), 128, 64, 2);
        let small = blur_wrap(&shrink(&mid, 128, 64, 32, 16), 32, 16, 4);
        let (cw, ch) = (256usize, 128usize);
        let grid = shrink(&sharp, sw, sh, cw, ch);
        let mut rows = vec![0.0f32; ch];
        let mut cond = vec![0.0f32; cw * ch];
        for y in 0..ch {
            let sin = (((y as f32) + 0.5) / ch as f32 * std::f32::consts::PI).sin();
            let mut run = 0.0f32;
            for x in 0..cw {
                let k = (y * cw + x) * 3;
                run += (0.2126 * grid[k] + 0.7152 * grid[k + 1] + 0.0722 * grid[k + 2]).max(0.0) * sin + 1e-6;
                cond[y * cw + x] = run;
            }
            rows[y] = run;
            for x in 0..cw {
                cond[y * cw + x] /= run;
            }
        }
        let total: f32 = rows.iter().sum();
        let mut acc = 0.0f32;
        for r in rows.iter_mut() {
            acc += *r;
            *r = acc / total;
        }
        let mut table = vec![cw as f32, ch as f32, total, 0.0];
        table.extend_from_slice(&rows);
        table.extend_from_slice(&cond);
        self.env_cdf = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("environment distribution"), size: (table.len() * 4) as u64, usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&self.env_cdf, 0, bytemuck::cast_slice(&table));
        self.env_textures = [
            half_texture(&self.device, &self.queue, sw as u32, sh as u32, &sharp),
            half_texture(&self.device, &self.queue, 128, 64, &mid),
            half_texture(&self.device, &self.queue, 32, 16, &small),
        ];
        Ok(())
    }

    pub fn set_image(&mut self, stencil: bool, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        if width == 0 || height == 0 || width > 4096 || height > 4096 || rgba.len() != (width * height * 4) as usize {
            return Err("Brush images must be RGBA, 1 to 4096 pixels per side".into());
        }
        let texture = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some(if stencil { "stencil" } else { "brush alpha" }),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
        });
        self.queue.write_texture(
            texture.as_image_copy(),
            rgba,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(width * 4), rows_per_image: Some(height) },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        if stencil { self.stencil_tex = texture } else { self.alpha_tex = texture }
        Ok(())
    }

    pub fn paint(&mut self, stamps: &[[f32; 16]], view_proj: [f32; 16], eye: Vec3, brush: &BrushSettings, channels: &ChannelValues, index: usize, to_mask: bool) {
        let Some((stroke_index, _)) = self.stroke.as_ref() else { return };
        if *stroke_index != index || self.vertices.is_none() {
            return;
        }
        self.queue.write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera_bytes(view_proj, eye, None, 1.0, 1.0, 0.0)));
        let depth_view = self.occlusion_view();
        let (alpha_view, stencil_view) = (view_of(&self.alpha_tex), view_of(&self.stencil_tex));
        let group = bind(&self.device, &self.paint_pipe, &[
            self.camera.as_entire_binding(),
            self.stamp_buffer.as_entire_binding(),
            wgpu::BindingResource::TextureView(&depth_view),
            wgpu::BindingResource::TextureView(&alpha_view),
            wgpu::BindingResource::TextureView(&stencil_view),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let mask_view = view_of(&self.mask);
        for chunk in stamps.chunks(32) {
            let mut data: Vec<f32> = Vec::with_capacity(16 + 32 * 16);
            data.extend_from_slice(&[f32::from_bits(chunk.len() as u32), 0.0, 0.0, 0.0]);
            data.extend_from_slice(&[brush.hardness, brush.flow, if brush.backface_culling { 1.0 } else { 0.0 }, brush.alignment.code()]);
            data.extend_from_slice(&[brush.tip.code(), brush.spray_density, if brush.stencil { 1.0 } else { 0.0 }, 0.0]);
            data.extend_from_slice(&[brush.stencil_scale, brush.stencil_angle.to_radians(), brush.stencil_x, brush.stencil_y]);
            for s in chunk {
                data.extend_from_slice(s);
            }
            data.resize(16 + 32 * 16, 0.0);
            self.queue.write_buffer(&self.stamp_buffer, 0, bytemuck::cast_slice(&data));
            let mut encoder = self.device.create_command_encoder(&Default::default());
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&mask_view, wgpu::LoadOp::Load)], ..Default::default() });
                pass.set_pipeline(&self.paint_pipe);
                pass.set_bind_group(0, &group, &[]);
                self.draw_mesh(&mut pass);
            }
            self.queue.submit([encoder.finish()]);
        }
        let quick_edit = self.quick_mode == 1;
        let to_mask = to_mask || quick_edit;
        let restrict = self.quick_mode == 2 && !quick_edit;
        if restrict {
            self.build_group_mask(&[&self.mask, &self.quick]);
        }
        let stroke_tex = if restrict { &self.group_mask } else { &self.mask };
        let erase = brush.mode == StrokeMode::Erase;
        let flag = |b: bool| if b { 1.0 } else { 0.0 };
        let c = self.working_color(channels.base_color);
        let mut paint = [
            c[0], c[1], c[2], 1.0,
            channels.roughness, channels.metallic, channels.height, 0.0,
            flag(channels.use_color), flag(channels.use_roughness), flag(channels.use_metallic), flag(channels.use_height),
            flag(erase), brush.opacity, 0.0, 0.0,
            channels.extra.clamp(0.0, 1.0), flag(channels.use_extra && self.extra_role > 0.5), 0.0, 0.0,
            channels.extra2.clamp(0.0, 1.0), flag(channels.use_extra2 && self.aux_roles[0] > 0.5), channels.extra3.clamp(0.0, 1.0), flag(channels.use_extra3 && self.aux_roles[1] > 0.5),
        ];
        if to_mask {
            paint[0] = if quick_edit { 1.0 } else { (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]).max(0.0).powf(1.0 / 2.2) };
        }
        if let (Some([dx, dy]), StrokeMode::Clone, false) = (self.clone_offset, brush.mode, to_mask) {
            paint[3] = dx as f32;
            paint[7] = dy as f32;
            paint[14] = 1.0;
        }
        self.queue.write_buffer(&self.paint_uniform, 0, bytemuck::cast_slice(&paint));
        let (_, snap) = self.stroke.as_ref().unwrap();
        if to_mask {
            let (sm, mk) = (view_of(&snap.set.mask), view_of(stroke_tex));
            let group = bind(&self.device, &self.apply_mask_pipe, &[self.paint_uniform.as_entire_binding(), wgpu::BindingResource::TextureView(&sm), wgpu::BindingResource::TextureView(&mk)]);
            let target = view_of(if quick_edit { &self.quick } else { &self.layers[index].set.mask });
            let mut encoder = self.device.create_command_encoder(&Default::default());
            {
                let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Load)], ..Default::default() });
                pass.set_pipeline(&self.apply_mask_pipe);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
            self.queue.submit([encoder.finish()]);
            return;
        }
        let (sc, sv, sk, mk, sa) = (view_of(&snap.set.color), view_of(&snap.set.val), view_of(&snap.set.cov), view_of(stroke_tex), view_of(&snap.set.aux));
        let layer_source = self.clone_layer.filter(|&i| i < self.layers.len());
        let (cc, cm, ck) = match layer_source {
            Some(i) if i == index => (view_of(&snap.set.color), view_of(&snap.set.val), view_of(&snap.set.cov)),
            Some(i) => (view_of(&self.layers[i].set.color), view_of(&self.layers[i].set.val), view_of(&self.layers[i].set.cov)),
            None => (view_of(&self.final_set.color), view_of(&self.final_set.mat), view_of(&self.white)),
        };
        if layer_source.is_some() && paint[14] > 0.5 {
            paint[15] = 1.0;
            self.queue.write_buffer(&self.paint_uniform, 0, bytemuck::cast_slice(&paint));
        }
        let group = bind(&self.device, &self.apply_pipe, &[
            self.paint_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&sc),
            wgpu::BindingResource::TextureView(&sv),
            wgpu::BindingResource::TextureView(&sk),
            wgpu::BindingResource::TextureView(&mk),
            wgpu::BindingResource::TextureView(&cc),
            wgpu::BindingResource::TextureView(&cm),
            wgpu::BindingResource::TextureView(&ck),
            wgpu::BindingResource::TextureView(&sa),
        ]);
        let target = &self.layers[index].set;
        let (tc, tv, tk, ta) = (view_of(&target.color), view_of(&target.val), view_of(&target.cov), view_of(&target.aux));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[attach(&tc, wgpu::LoadOp::Load), attach(&tv, wgpu::LoadOp::Load), attach(&tk, wgpu::LoadOp::Load), attach(&ta, wgpu::LoadOp::Load)],
                ..Default::default()
            });
            pass.set_pipeline(&self.apply_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    fn layer_pass(&self, uniform: [f32; 24], prev: &Pair, out: &Pair, layer: &Set, mask: &wgpu::Texture) {
        self.queue.write_buffer(&self.layer_uniform, 0, bytemuck::cast_slice(&uniform));
        let (pc, pm, lc, lv, lk, lm) = (view_of(&prev.color), view_of(&prev.mat), view_of(&layer.color), view_of(&layer.val), view_of(&layer.cov), view_of(mask));
        let (pa, la) = (view_of(&prev.aux), view_of(&layer.aux));
        let cover = view_of(&self.coverage);
        let group = bind(&self.device, &self.composite_pipe, &[
            self.layer_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&pc),
            wgpu::BindingResource::TextureView(&pm),
            wgpu::BindingResource::TextureView(&lc),
            wgpu::BindingResource::TextureView(&lv),
            wgpu::BindingResource::TextureView(&lk),
            wgpu::BindingResource::TextureView(&lm),
            wgpu::BindingResource::TextureView(&cover),
            wgpu::BindingResource::TextureView(&pa),
            wgpu::BindingResource::TextureView(&la),
        ]);
        let (oc, om, oa) = (view_of(&out.color), view_of(&out.mat), view_of(&out.aux));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&oc, wgpu::LoadOp::Load), attach(&om, wgpu::LoadOp::Load), attach(&oa, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.composite_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn set_layer_effects(&mut self, index: usize, effects: Vec<Effect>) {
        if !effects.is_empty() {
            self.ensure_fill(index);
        }
        let size = self.size;
        let Some(layer) = self.layers.get_mut(index) else { return };
        for t in layer.fx.iter().flatten() {
            t.destroy();
        }
        layer.fx = if effects.is_empty() { None } else { Some([texture(&self.device, size, LAYER_FORMAT, "mask effects"), texture(&self.device, size, LAYER_FORMAT, "mask effects")]) };
        layer.effects = effects;
    }

    pub fn layer_effects(&self, index: usize) -> Vec<fs_core::MaskEffect> {
        self.layers.get(index).map(|l| l.effects.iter().map(|e| e.spec).collect()).unwrap_or_default()
    }

    /// Project save: a layer's five textures (color, values, coverage, mask, aux; Rgba16Float each) copied out one
    /// after another with tightly packed rows of size * 8 bytes, which is a multiple of 256 for every set size.
    pub fn read_layer_raw(&self, index: usize) -> Option<js_sys::Promise> {
        let layer = self.layers.get(index)?;
        let size = self.size;
        let row = size * 8;
        let plane = row as u64 * size as u64;
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("layer save"), size: plane * 5, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let mut encoder = self.device.create_command_encoder(&Default::default());
        for (k, t) in [&layer.set.color, &layer.set.val, &layer.set.cov, &layer.set.mask, &layer.set.aux].into_iter().enumerate() {
            encoder.copy_texture_to_buffer(
                t.as_image_copy(),
                wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: plane * k as u64, bytes_per_row: Some(row), rows_per_image: Some(size) } },
                wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            );
        }
        self.queue.submit([encoder.finish()]);
        Some(read_bytes(buffer))
    }

    /// Project load: writes bytes laid out as `read_layer_raw` returns them back into a layer's five textures.
    pub fn write_layer_raw(&mut self, index: usize, bytes: &[u8]) -> Result<(), String> {
        let size = self.size;
        let row = size * 8;
        let plane = row as usize * size as usize;
        if bytes.len() != plane * 5 {
            return Err(format!("The saved layer is {} bytes; a {size} px layer needs {}", bytes.len(), plane * 5));
        }
        let Some(layer) = self.layers.get_mut(index) else { return Err("No such layer".into()) };
        let extent = wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 };
        for (k, t) in [&layer.set.color, &layer.set.val, &layer.set.cov, &layer.set.mask, &layer.set.aux].into_iter().enumerate() {
            self.queue.write_texture(t.as_image_copy(), &bytes[k * plane..(k + 1) * plane], wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(size) }, extent);
        }
        layer.blank = false;
        layer.pending_fill = None;
        Ok(())
    }

    fn run_effects(&self, index: usize) -> Option<usize> {
        let layer = &self.layers[index];
        let fx = layer.fx.as_ref()?;
        if layer.effects.is_empty() {
            return None;
        }
        Some(self.effects_into(layer.id, &layer.effects, &layer.set.mask, fx))
    }

    fn effects_into(&self, id: u32, effects: &[Effect], mask: &wgpu::Texture, fx: &[wgpu::Texture; 2]) -> usize {
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_texture(mask.as_image_copy(), fx[0].as_image_copy(), extent);
        self.queue.submit([encoder.finish()]);
        let mut resized: Option<wgpu::Texture> = None;
        self.effect_chain(id, effects, fx, 0, &mut resized)
    }

    /// Runs `effects` over `fx[cur]`, ping-ponging between the two textures, and returns the index holding the result.
    /// A group effect owns the `count` effects after it: they run on their own black accumulator (nested groups recurse
    /// with a fresh pair), and the group's result then blends onto the outer accumulator with the group's blend and opacity.
    fn effect_chain(&self, id: u32, effects: &[Effect], fx: &[wgpu::Texture; 2], start: usize, resized: &mut Option<wgpu::Texture>) -> usize {
        let mut cur = start;
        let mut i = 0;
        while i < effects.len() {
            let effect = &effects[i];
            i += 1;
            if effect.spec.kind == fs_core::MaskEffectKind::Group {
                let end = (i + effect.spec.count as usize).min(effects.len());
                let children = &effects[i..end];
                i = end;
                if effect.params[0] > 8.0 {
                    continue;
                }
                let size = fx[0].width();
                let inner = [texture(&self.device, size, LAYER_FORMAT, "mask effect group"), texture(&self.device, size, LAYER_FORMAT, "mask effect group")];
                let mut encoder = self.device.create_command_encoder(&Default::default());
                encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&view_of(&inner[0]), wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
                self.queue.submit([encoder.finish()]);
                let k = self.effect_chain(id, children, &inner, 0, resized);
                let mut params = effect.params;
                params[0] = 1.0;
                self.queue.write_buffer(&self.fx_uniform, 0, bytemuck::cast_slice(&params));
                let (acc, src) = (view_of(&fx[cur]), view_of(&inner[k]));
                let group = bind(&self.device, &self.fx_pipe, &[self.fx_uniform.as_entire_binding(), wgpu::BindingResource::TextureView(&acc), wgpu::BindingResource::TextureView(&src)]);
                let target = view_of(&fx[1 - cur]);
                let mut encoder = self.device.create_command_encoder(&Default::default());
                {
                    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
                    pass.set_pipeline(&self.fx_pipe);
                    pass.set_bind_group(0, &group, &[]);
                    pass.draw(0..3, 0..1);
                }
                self.queue.submit([encoder.finish()]);
                for t in &inner {
                    t.destroy();
                }
                cur = 1 - cur;
                continue;
            }
            if effect.params[0] > 8.0 {
                continue;
            }
            let passes: &[f32] = if effect.params[0] == 4.0 { &[0.0, 1.0] } else { &[0.0] };
            for &pass in passes {
                if let Some(fill) = effect.fill.as_ref() {
                    self.fill_target(id, &self.scratch, fill);
                }
                let other = if effect.params[0] as u32 == 5 { self.layers.iter().find(|l| l.id == effect.source && l.id != id).map(|l| &l.set.mask) } else { None };
                if let Some(m) = other.filter(|m| m.width() != self.size) {
                    let target = resized.get_or_insert_with(|| texture(&self.device, self.size, LAYER_FORMAT, "effect source"));
                    self.resample_one(m, target);
                }
                let source = match effect.params[0] as u32 {
                    1 => Some(&self.scratch.cov),
                    5 => other.map(|m| if m.width() != self.size { resized.as_ref().unwrap_or(m) } else { m }),
                    _ => None,
                };
                let mut params = effect.params;
                if params[0] == 4.0 {
                    params[4] = pass;
                    if let Some(working) = self.export_scale.as_ref().map(|s| s.size) {
                        (params[3], params[5]) = fs_core::document::blur_at_size(params[3], working, fx[0].width());
                    }
                }
                if params[0] == 5.0 && source.is_none() {
                    continue;
                }
                self.queue.write_buffer(&self.fx_uniform, 0, bytemuck::cast_slice(&params));
                let (acc, src) = (view_of(&fx[cur]), view_of(source.unwrap_or(&fx[cur])));
                let group = bind(&self.device, &self.fx_pipe, &[self.fx_uniform.as_entire_binding(), wgpu::BindingResource::TextureView(&acc), wgpu::BindingResource::TextureView(&src)]);
                let target = view_of(&fx[1 - cur]);
                let mut encoder = self.device.create_command_encoder(&Default::default());
                {
                    let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&target, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
                    pass.set_pipeline(&self.fx_pipe);
                    pass.set_bind_group(0, &group, &[]);
                    pass.draw(0..3, 0..1);
                }
                self.queue.submit([encoder.finish()]);
                cur = 1 - cur;
            }
        }
        cur
    }

    fn effective_mask(&self, index: usize, results: &[Option<usize>]) -> &wgpu::Texture {
        match (results.get(index).copied().flatten(), self.layers[index].fx.as_ref()) {
            (Some(k), Some(fx)) => &fx[k],
            _ => &self.layers[index].set.mask,
        }
    }

    fn base_pass(&self) {
        let b = self.base;
        let bc = self.working_color([b[0], b[1], b[2]]);
        let extra_base = if self.extra_role > 1.5 && self.extra_role < 3.5 { 1.0 } else { 0.0 };
        let base_uniform = [0.0, 0.0, 0.0, 0.0, f32::from_bits(0), f32::from_bits(1), 0.0, 0.0, bc[0], bc[1], bc[2], 1.0, b[3], b[4], 0.5, extra_base, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];
        self.layer_pass(base_uniform, &self.pong, &self.ping, &self.scratch, &self.scratch.mask);
    }

    fn layer_uniform(&self, info: &LayerInfo, opacity: f32, masked: bool, f: FilterSettings) -> [f32; 24] {
        let filter = if info.kind == LayerKind::Filter { 1 } else { 0 };
        [
            opacity, if masked { 1.0 } else { 0.0 }, (f.blur.clamp(0.0, 32.0) * self.size as f32 / 1024.0), f.sharpen.clamp(0.0, 4.0),
            f32::from_bits(info.blend.code()), f32::from_bits(0), f32::from_bits(filter), 0.0,
            f.brightness, f.contrast, f.hue.to_radians(), f.saturation,
            f.gamma.max(0.05), f.roughness_offset, f.metallic_offset, 0.0,
            f.levels_in_low.clamp(0.0, 1.0), f.levels_in_high.clamp(0.0, 1.0).max(f.levels_in_low.clamp(0.0, 1.0) + 0.001), f.levels_out_low.clamp(0.0, 1.0), f.levels_out_high.clamp(0.0, 1.0),
            if f.posterize >= 2.0 { f.posterize.min(64.0).floor() } else { 0.0 }, (f.pixelate.clamp(0.0, 128.0) * self.size as f32 / 1024.0).floor(), if f.invert { 1.0 } else { 0.0 }, 0.0,
        ]
    }

    fn scaled_mask(&self, index: usize, mask_on: bool, gens: &std::collections::HashMap<u32, fs_core::FillUniform>, target: &wgpu::Texture, fx: &[wgpu::Texture; 2]) {
        let layer = &self.layers[index];
        self.resample_one(&layer.set.mask, target);
        if let Some(uniform) = gens.get(&layer.id) {
            self.fill_target(layer.id, &self.scratch, uniform);
            self.copy_full(&self.scratch.cov, target);
        }
        if mask_on && layer.fx.is_some() && !layer.effects.is_empty() {
            let k = self.effects_into(layer.id, &layer.effects, target, fx);
            self.copy_full(&fx[k], target);
        }
    }

    fn copy_full(&self, from: &wgpu::Texture, to: &wgpu::Texture) {
        let extent = wgpu::Extent3d { width: self.size, height: self.size, depth_or_array_layers: 1 };
        let mut encoder = self.device.create_command_encoder(&Default::default());
        encoder.copy_texture_to_texture(from.as_image_copy(), to.as_image_copy(), extent);
        self.queue.submit([encoder.finish()]);
    }

    /// A layer adds nothing on this texture set when its own mask, or a masked folder above it, is known blank with no effects.
    fn blank_masked(&self, infos: &[LayerInfo], chain: &[usize], info: &LayerInfo) -> bool {
        let blank = |id: u32| self.layers.iter().find(|l| l.id == id).map(|l| l.blank && l.effects.is_empty()).unwrap_or(false);
        (info.mask && blank(info.id)) || chain.iter().any(|&a| infos[a].mask && blank(infos[a].id))
    }

    pub fn composite_scaled(&mut self, infos: &[LayerInfo], filters: &std::collections::HashMap<u32, FilterSettings>, fills: &std::collections::HashMap<u32, fs_core::FillUniform>, gens: &std::collections::HashMap<u32, fs_core::FillUniform>) {
        if self.export_scale.is_none() {
            return;
        }
        let size = self.size;
        let own_mask = texture(&self.device, size, LAYER_FORMAT, "layer mask");
        let fx = [texture(&self.device, size, LAYER_FORMAT, "mask effects"), texture(&self.device, size, LAYER_FORMAT, "mask effects")];
        let mut folder_masks: Vec<wgpu::Texture> = Vec::new();
        self.base_pass();
        let mut current_is_ping = true;
        for (info, source) in infos.iter().zip(self.layers.iter()) {
            if !info.visible || info.kind == LayerKind::Folder {
                continue;
            }
            let chain = fs_core::ancestors(infos, info.id);
            if chain.iter().any(|&a| !infos[a].visible) || self.blank_masked(infos, &chain, info) {
                continue;
            }
            let opacity = chain.iter().fold(info.opacity, |o, &a| o * infos[a].opacity);
            let index = self.layers.iter().position(|l| l.id == source.id).unwrap_or(0);
            let masked_folders: Vec<usize> = chain.iter().copied().filter(|&a| infos[a].mask).collect();
            while folder_masks.len() < masked_folders.len() {
                folder_masks.push(texture(&self.device, size, LAYER_FORMAT, "folder mask"));
            }
            for (k, &a) in masked_folders.iter().enumerate() {
                self.scaled_mask(a, true, gens, &folder_masks[k], &fx);
            }
            self.scaled_mask(index, info.mask, gens, &own_mask, &fx);
            self.resample_set(&source.set, &self.scratch);
            if let Some(uniform) = fills.get(&source.id) {
                self.fill_into(source.id, &self.scratch, uniform);
            }
            let grouped = !masked_folders.is_empty();
            if grouped {
                let mut masks: Vec<&wgpu::Texture> = folder_masks[..masked_folders.len()].iter().collect();
                if info.mask {
                    masks.push(&own_mask);
                }
                self.build_group_mask(&masks);
            }
            let mask_texture = if grouped { &self.group_mask } else { &own_mask };
            let uniform = self.layer_uniform(info, opacity, info.mask || grouped, filters.get(&info.id).copied().unwrap_or_default());
            let (prev, out) = if current_is_ping { (&self.ping, &self.pong) } else { (&self.pong, &self.ping) };
            self.layer_pass(uniform, prev, out, &self.scratch, mask_texture);
            current_is_ping = !current_is_ping;
        }
        self.finish_composite(current_is_ping);
        for t in folder_masks.iter().chain(fx.iter()).chain([&own_mask]) {
            t.destroy();
        }
    }

    pub fn composite(&mut self, infos: &[LayerInfo], filters: &std::collections::HashMap<u32, FilterSettings>) {
        if self.export_scale.is_some() {
            return;
        }
        let results: Vec<Option<usize>> = (0..self.layers.len()).map(|i| if infos.get(i).map(|l| l.mask).unwrap_or(false) { self.run_effects(i) } else { None }).collect();
        self.base_pass();
        let mut current_is_ping = true;
        for (info, layer) in infos.iter().zip(self.layers.iter()) {
            if !info.visible || info.kind == LayerKind::Folder {
                continue;
            }
            let chain = fs_core::ancestors(infos, info.id);
            if chain.iter().any(|&a| !infos[a].visible) || self.blank_masked(infos, &chain, info) {
                continue;
            }
            let opacity = chain.iter().fold(info.opacity, |o, &a| o * infos[a].opacity);
            let index = self.layers.iter().position(|l| l.id == layer.id).unwrap_or(0);
            let mut masks: Vec<&wgpu::Texture> = chain.iter().filter(|&&a| infos[a].mask).map(|&a| self.effective_mask(a, &results)).collect();
            let grouped = !masks.is_empty();
            if grouped && info.mask {
                masks.push(self.effective_mask(index, &results));
            }
            if grouped {
                self.build_group_mask(&masks);
            }
            let mask_texture = if grouped { &self.group_mask } else { self.effective_mask(index, &results) };
            let uniform = self.layer_uniform(info, opacity, info.mask || grouped, filters.get(&info.id).copied().unwrap_or_default());
            let (prev, out) = if current_is_ping { (&self.ping, &self.pong) } else { (&self.pong, &self.ping) };
            self.layer_pass(uniform, prev, out, &layer.set, mask_texture);
            current_is_ping = !current_is_ping;
        }
        self.finish_composite(current_is_ping);
    }

    fn finish_composite(&self, current_is_ping: bool) {
        let src = if current_is_ping { &self.ping } else { &self.pong };
        let (sc, sm, cv, sa) = (view_of(&src.color), view_of(&src.mat), view_of(&self.coverage), view_of(&src.aux));
        let group = bind(&self.device, &self.dilate_pipe, &[wgpu::BindingResource::TextureView(&sc), wgpu::BindingResource::TextureView(&sm), wgpu::BindingResource::TextureView(&cv), wgpu::BindingResource::TextureView(&sa)]);
        let (fc, fm, fa) = (view_of(&self.final_set.color), view_of(&self.final_set.mat), view_of(&self.final_set.aux));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&fc, wgpu::LoadOp::Load), attach(&fm, wgpu::LoadOp::Load), attach(&fa, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(&self.dilate_pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        self.queue.submit([encoder.finish()]);
    }

    pub fn render(&mut self, view_proj: [f32; 16], eye: Vec3, cursor: Option<(Vec3, Vec3, f32)>, exposure: f32, normal_strength: f32) {
        let frame = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(f) | wgpu::CurrentSurfaceTexture::Suboptimal(f) => f,
            _ => {
                self.surface.configure(&self.device, &self.config);
                return;
            }
        };
        if self.post_params[9] >= 0.5 {
            self.ensure_occlusion();
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.encode_view(&mut encoder, &frame.texture, view_proj, eye, cursor, exposure, normal_strength);
        self.queue.submit([encoder.finish()]);
        self.queue.present(frame);
    }

    pub fn snapshot(&mut self, view_proj: [f32; 16], eye: Vec3, exposure: f32, normal_strength: f32) -> js_sys::Promise {
        let (width, height) = (self.config.width, self.config.height);
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("viewport snapshot"),
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.config.format,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let row = (width * 4).next_multiple_of(256);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("snapshot readback"), size: (row * height) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        if self.post_params[9] >= 0.5 {
            self.ensure_occlusion();
        }
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.encode_view(&mut encoder, &target, view_proj, eye, None, exposure, normal_strength);
        encoder.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: Some(height) } },
            wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        target.destroy();
        let bgra = matches!(self.config.format, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb);
        read_rgba(buffer, width, height, row, bgra, false)
    }

    fn encode_view(&self, encoder: &mut wgpu::CommandEncoder, target: &wgpu::Texture, view_proj: [f32; 16], eye: Vec3, cursor: Option<(Vec3, Vec3, f32)>, exposure: f32, normal_strength: f32) {
        if self.path_view && !self.flat && self.encode_path(encoder, target) {
            return;
        }
        let overlay = if self.quick_mode == 0 { 0.0 } else { 1.0 };
        let mut bytes = camera_bytes(view_proj, eye, cursor, exposure, normal_strength, overlay);
        if let Some(last) = bytes.last_mut() {
            *last = if self.flat { 1.0 } else { 0.0 };
        }
        if bytes.len() > 27 {
            bytes[27] = self.flat_channel as f32;
        }
        self.queue.write_buffer(&self.camera, 0, bytemuck::cast_slice(&bytes));
        self.queue.write_buffer(&self.env_uniform, 0, bytemuck::cast_slice(&self.env_params));
        let (e0, e1, e2) = (view_of(&self.env_textures[0]), view_of(&self.env_textures[1]), view_of(&self.env_textures[2]));
        let lut = view_of(&self.display_lut);
        let set_group = |final_set: &Pair, baked_normal: &wgpu::Texture, quick: &wgpu::Texture, role: f32| {
            let (fc, fm, bn, qm, fa) = (view_of(&final_set.color), view_of(&final_set.mat), view_of(baked_normal), view_of(quick), view_of(&final_set.aux));
            let look = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("set look"), size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
            self.queue.write_buffer(&look, 0, bytemuck::cast_slice(&[role, 0.0f32, 0.0, 0.0]));
            bind(&self.device, &self.view_pipe, &[
                self.camera.as_entire_binding(),
                wgpu::BindingResource::TextureView(&fc),
                wgpu::BindingResource::TextureView(&fm),
                wgpu::BindingResource::Sampler(&self.sampler),
                wgpu::BindingResource::TextureView(&bn),
                wgpu::BindingResource::TextureView(&qm),
                self.env_uniform.as_entire_binding(),
                wgpu::BindingResource::TextureView(&e0),
                wgpu::BindingResource::TextureView(&e1),
                wgpu::BindingResource::TextureView(&e2),
                look.as_entire_binding(),
                wgpu::BindingResource::TextureView(&lut),
                wgpu::BindingResource::Sampler(&self.clamp_sampler),
                wgpu::BindingResource::TextureView(&fa),
            ])
        };
        let background = bind(&self.device, &self.background_pipe, &[
            self.env_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&e0),
            wgpu::BindingResource::TextureView(&e1),
            wgpu::BindingResource::TextureView(&e2),
            wgpu::BindingResource::Sampler(&self.sampler),
            wgpu::BindingResource::TextureView(&lut),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let mut draws = vec![(set_group(&self.final_set, &self.baked_normal, &self.quick, self.extra_role), self.range)];
        for state in self.parked.iter().flatten().filter(|_| !self.flat) {
            draws.push((set_group(&state.final_set, &state.baked_normal, &self.white, state.extra_role), state.range));
        }
        let post = self.post_params[19] > 0.5 && !self.flat;
        let view = if post { view_of(&self.scene) } else { view_of(target) };
        let depth = view_of(&self.depth);
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                color_attachments: &[attach(&view, wgpu::LoadOp::Clear(wgpu::Color { r: 0.075, g: 0.078, b: 0.086, a: 1.0 }))],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &depth,
                    depth_ops: Some(wgpu::Operations { load: wgpu::LoadOp::Clear(1.0), store: wgpu::StoreOp::Store }),
                    stencil_ops: None,
                }),
                ..Default::default()
            });
            pass.set_pipeline(&self.view_pipe);
            if let (Some(v), Some(i)) = (&self.vertices, self.view_indices.as_ref().or(self.indices.as_ref())) {
                pass.set_vertex_buffer(0, v.slice(..));
                pass.set_index_buffer(i.slice(..), wgpu::IndexFormat::Uint32);
                for (group, (start, count)) in &draws {
                    pass.set_bind_group(0, group, &[]);
                    pass.draw_indexed(*start..*start + *count, 0, 0..1);
                }
            }
            if !self.flat && self.env_params[0] > 0.5 && self.env_params[3] > 0.5 {
                pass.set_pipeline(&self.background_pipe);
                pass.set_bind_group(0, &background, &[]);
                pass.draw(0..3, 0..1);
            }
        }
        if !post {
            return;
        }
        self.encode_post(encoder, target, self.post_params);
    }

    fn encode_post(&self, encoder: &mut wgpu::CommandEncoder, target: &wgpu::Texture, params: [f32; 24]) {
        self.queue.write_buffer(&self.post_uniform, 0, bytemuck::cast_slice(&params));
        let scene = view_of(&self.scene);
        let bloom = view_of(&self.bloom);
        let glow = params[0] > 0.0 || params[2] > 0.0 || params[3] > 0.0;
        {
            let group = bind(&self.device, &self.bloom_pipe, &[
                self.post_uniform.as_entire_binding(),
                wgpu::BindingResource::TextureView(&scene),
                wgpu::BindingResource::Sampler(&self.clamp_sampler),
            ]);
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&bloom, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
            if glow {
                pass.set_pipeline(&self.bloom_pipe);
                pass.set_bind_group(0, &group, &[]);
                pass.draw(0..3, 0..1);
            }
        }
        // Depth of field (params[9] is its aperture) reads depth; on WebGL 2 that comes from the R32Float copy.
        let copied = if params[9] >= 0.5 { self.encode_occlusion(encoder) } else { None };
        let depth_only = copied.unwrap_or_else(|| self.depth.create_view(&wgpu::TextureViewDescriptor { aspect: wgpu::TextureAspect::DepthOnly, ..Default::default() }));
        let group = bind(&self.device, &self.post_pipe, &[
            self.post_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&scene),
            wgpu::BindingResource::TextureView(&bloom),
            wgpu::BindingResource::TextureView(&depth_only),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
        ]);
        let out = view_of(target);
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&out, wgpu::LoadOp::Clear(wgpu::Color::BLACK))], ..Default::default() });
        pass.set_pipeline(&self.post_pipe);
        pass.set_bind_group(0, &group, &[]);
        pass.draw(0..3, 0..1);
    }

    pub fn export(&mut self, channel: u32, normal_strength: f32, center: Vec3, radius: f32, wide: bool) -> js_sys::Promise {
        let size = self.size;
        let texel = if wide { 8 } else { 4 };
        let pipe = if wide { &self.export16_pipe } else { &self.export_pipe };
        let target = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("export"),
            size: wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: if wide { LAYER_FORMAT } else { wgpu::TextureFormat::Rgba8Unorm },
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
        });
        let sel = [f32::from_bits(channel), radius, f32::from_bits(u32::from(self.ap1)), 0.0, normal_strength, center[0], center[1], center[2]];
        self.queue.write_buffer(&self.export_uniform, 0, bytemuck::cast_slice(&sel));
        let (fc, fm) = (view_of(&self.final_set.color), view_of(&self.final_set.mat));
        let bake = view_of(&self.bake);
        let (pv, nv) = match &self.geometry {
            Some((p, n)) => (view_of(p), view_of(n)),
            None => (view_of(&self.bake), view_of(&self.bake)),
        };
        let group = bind(&self.device, pipe, &[
            self.export_uniform.as_entire_binding(),
            wgpu::BindingResource::TextureView(&fc),
            wgpu::BindingResource::TextureView(&fm),
            wgpu::BindingResource::TextureView(&bake),
            wgpu::BindingResource::TextureView(&pv),
            wgpu::BindingResource::TextureView(&nv),
            wgpu::BindingResource::TextureView(&view_of(&self.baked_normal)),
            wgpu::BindingResource::TextureView(&view_of(&self.baked_id)),
            wgpu::BindingResource::Sampler(&self.clamp_sampler),
            wgpu::BindingResource::TextureView(&view_of(&self.final_set.aux)),
        ]);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: Some("readback"), size: (size * size * texel) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let tv = view_of(&target);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor { color_attachments: &[attach(&tv, wgpu::LoadOp::Load)], ..Default::default() });
            pass.set_pipeline(pipe);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
        encoder.copy_texture_to_buffer(
            target.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size * texel), rows_per_image: Some(size) } },
            wgpu::Extent3d { width: size, height: size, depth_or_array_layers: 1 },
        );
        self.queue.submit([encoder.finish()]);
        target.destroy();
        js_sys::Promise::new(&mut |resolve, reject| {
            let readback = buffer.clone();
            buffer.slice(..).map_async(wgpu::MapMode::Read, move |result| {
                if let Err(e) = result {
                    let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Texture readback failed: {e}")));
                    return;
                }
                let bytes = match readback.slice(..).get_mapped_range() {
                    Ok(view) => js_sys::Uint8Array::from(&view[..]),
                    Err(e) => {
                        let _ = reject.call1(&JsValue::NULL, &JsValue::from_str(&format!("Texture readback failed: {e}")));
                        return;
                    }
                };
                readback.unmap();
                readback.destroy();
                let _ = resolve.call1(&JsValue::NULL, &bytes);
            });
        })
    }
}
