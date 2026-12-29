import './shell/window-key';
import init, { create_engine, type Engine } from './engine/pkg/fs_engine.js';
import { loadHighPoly, loadMeshFile, sampleHighPoly, sampleMesh, type FlatMesh } from './engine/meshes';
import type { BakeJob, BakeResult } from './engine/bake-worker';
import { VERSION } from './version';
import { LayerList, type LayerInfo } from './ui/layers';
import { TextureSetList, type TextureSetInfo } from './ui/sets';
import { COLOR_SOURCES, TEMPLATES, emptyPixels, encodePng, halfToFloat, halfToUnit16, pack, sourcesOf, validateMaps, type MapSpec, type Pixels, type Template } from './ui/export-templates';
import { FORMAT_ALPHA, FORMAT_DEPTHS, checkFormat, encodeImage, gammaToLinear, sampleMax, type Format } from './ui/image-formats';
import { PADDING_MODES, applyPadding, nearestSource, uvMask, type Padding, type PaddingMode } from './ui/padding';
import { transferToUv1 } from './ui/uv-transfer';
import { sharedUvShare } from './ui/uv-overlap';
import { checkNameTemplate, fileName } from './ui/export-names';
import { TemplateEditor, loadTemplates, saveTemplate } from './ui/template-editor';
import { api, exportedName, safeStem } from './ui/api';
import { AgentLink } from './ui/agent-link';
import { AssetBrowser, builtInThumb, slug, type AssetItem, type AssetKind } from './ui/asset-browser';
import { BUILT_IN_MATERIALS, MASK_THUMBS, SMART_MASKS, generatorPart, saveMask, saveMaterial, savedMasks, savedMaterials, type SmartMaterial } from './ui/smart';
import { parseHdr, type HdrImage } from './ui/hdr';
import { clearOverlay, drawPath, filledCover, pathSamples, ribbonCover, type Vec3 } from './ui/path';
import { newEffect, renderEffects, type MaskEffectSpec } from './ui/mask-effects';
import { PYTHON_UNSUPPORTED, clickPythonButton, emitPython, pythonLoaded, pythonSupported, runPython, setPythonOutput } from './ui/python';
import { applyPatina, askPatina, patinaWindow, renderPatina, type PatinaDeps } from './ui/patina';
import { fontLabel, loadFont, textImage } from './ui/text';
import { startLanguage, startPageTranslator, t } from './i18n';
import { mountAndroid, onAndroid } from './shell/android';
import { startShell } from './shell/app-shell';
import { hideBrowserMenu } from './shell/browser-menu';
import { DEMOS } from './shell/demos';
import { Dialog } from './shell/dialog';
import { el, setText } from './shell/dom';
import { isHomeOpen, mountHome } from './shell/home';
import { library as projects } from './shell/project-library';
import { toast } from './shell/toast';
import { bootScale } from './shell/ui-scale';

bootScale();
hideBrowserMenu();
await startLanguage();
const shell = startShell();
let currentProject: { id: string; title: string } | null = null;
let updatedProject: string | null = null;
let documentOpen = false;
let revision = 0;
let savedRevision = 0;
shell.unsavedWork = () => changed();
let quietMesh = false;
let meshSource: { name: string; file: File } | null = null;
const storedMeshes = new Set<string>();
let engineStarted: () => void = () => undefined;
const engineReady = new Promise<void>((resolve) => { engineStarted = resolve; });
const home = mountHome({
  openProject: (id) => openLibraryProject(id),
  closeProject: (id) => { if (currentProject?.id === id) closeDocument(); },
  createProject: (template, title) => createFromTemplate(template, title),
  openFiles: (files) => { void openMeshFiles(files); },
  pickMesh: () => { shell.commands.run('file.open'); },
  preferences: () => { shell.commands.run('file.preferences'); },
  agents: () => { shell.commands.run('agent.connect'); },
  demo: (id) => { const demo = DEMOS.find((d) => d.id === id); if (demo) shell.commands.run(demo.command); },
  hasDocument: () => documentOpen,
  onVisible: (open) => { if (!open) adoptWorkspace(); },
});
home.sync();
startPageTranslator();

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('canvas');
const notice = $('notice');
const statusEl = $('status');
let engine: Engine | undefined;
let mesh: FlatMesh | undefined;
let meshName = 'sphere';
type Tool = 'paint' | 'erase' | 'polyfill' | 'clone' | 'path';
let tool: Tool = 'paint';
const pathOverlay = $<HTMLCanvasElement>('path-overlay');
const pathPoints: Vec3[] = [];
let pathDrag = -1;
let brushAlpha: ImageData | undefined;
let mirror = false;
let painting = false;
let nav: 'orbit' | 'pan' | undefined;
let lastX = 0;
let lastY = 0;
let booting = false;

$('version').textContent = `v${VERSION}`;

function status(text: string, error = false): void {
  statusEl.textContent = text;
  statusEl.classList.toggle('error', error);
}

function num(id: string): number {
  return Number($<HTMLInputElement>(id).value);
}

function checked(id: string): boolean {
  return $<HTMLInputElement>(id).checked;
}

function hexColor(v: string): [number, number, number] {
  if (!/^#[0-9a-fA-F]{6}$/.test(v)) throw new Error('Colors are #rrggbb');
  return [1, 3, 5].map((i) => Math.pow(parseInt(v.slice(i, i + 2), 16) / 255, 2.2)) as [number, number, number];
}

function hex(id: string): [number, number, number] {
  const v = $<HTMLInputElement>(id).value;
  const c = [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  return c.map((x) => Math.pow(x, 2.2)) as [number, number, number];
}

function syncBrush(): void {
  engine?.set_brush(JSON.stringify({
    size_px: num('b-size'), hardness: num('b-hardness'), flow: num('b-flow'), opacity: num('b-opacity'), spacing: num('b-spacing'),
    mode: tool === 'erase' ? 'erase' : tool === 'clone' ? 'clone' : 'paint', mirror_x: false, backface_culling: checked('b-cull'), pressure_size: checked('b-psize'), pressure_flow: checked('b-pflow'),
    alignment: sel('b-align'), size_space: sel('b-space'), angle: num('b-angle'), follow_path: checked('b-follow'),
    jitter_size: num('b-jsize'), jitter_angle: num('b-jangle'), jitter_position: num('b-jpos'), jitter_flow: num('b-jflow'),
    lazy_px: num('b-lazy') * Math.min(window.devicePixelRatio || 1, 2), tip: sel('b-tip'), spray_density: num('b-density'),
    symmetry: sel('b-sym'), symmetry_axis: Number(sel('b-axis')), radial_count: num('b-radial'),
    stencil: checked('s-on'), stencil_scale: num('s-scale'), stencil_angle: num('s-angle'), stencil_x: num('s-x'), stencil_y: num('s-y'),
  }));
  mirror = sel('b-sym') === 'mirror';
  $('tool-mirror').setAttribute('aria-pressed', String(mirror));
}

function sel(id: string): string {
  return $<HTMLSelectElement>(id).value;
}

async function imageRgba(file: File, gray = true): Promise<{ w: number; h: number; data: Uint8Array }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const surface = new OffscreenCanvas(w, h);
  const context = surface.getContext('2d')!;
  context.drawImage(bitmap, 0, 0, w, h);
  const pixels = context.getImageData(0, 0, w, h).data;
  for (let i = 0; gray && i < pixels.length; i += 4) {
    const l = (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) * (pixels[i + 3] / 255);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = Math.round(l);
    pixels[i + 3] = 255;
  }
  return { w, h, data: new Uint8Array(pixels.buffer) };
}

function syncChannels(): void {
  engine?.set_channels(JSON.stringify({
    base_color: hex('c-color'), roughness: num('c-rough'), metallic: num('c-metal'), height: num('c-height'),
    use_color: checked('c-use-color'), use_roughness: checked('c-use-rough'), use_metallic: checked('c-use-metal'), use_height: checked('c-use-height'),
    extra: num('c-extra'), use_extra: checked('c-use-extra'),
    extra2: num('c-extra2'), use_extra2: checked('c-use-extra2'), extra3: num('c-extra3'), use_extra3: checked('c-use-extra3'),
  }));
}

const EXTRA_ROLES = ['off', 'user', 'opacity', 'ambient_occlusion', 'emissive', 'transmission', 'scattering'];

function extraLabel(index = engine?.active_texture_set() ?? 0): string {
  const role = engine?.extra_channel(index) ?? 'off';
  if (role === 'user') return extraNames.get(index) || 'user0';
  return role === 'ambient_occlusion' ? 'Ambient occlusion' : role === 'off' ? 'Extra channel' : role[0].toUpperCase() + role.slice(1);
}

const extraNames = new Map<number, string>();

function setExtraChannel(index: number, role: string, name?: string): string {
  if (!EXTRA_ROLES.includes(role)) throw new Error(`The extra channel is ${EXTRA_ROLES.join(', ')}`);
  requireEngine().set_extra_channel(index, role);
  if (name !== undefined) {
    if (!/^[A-Za-z0-9_]{1,24}$/.test(name)) throw new Error('A user channel name uses 1 to 24 letters, digits or underscores');
    extraNames.set(index, name);
  }
  syncExtraControls();
  return role;
}

function syncExtraControls(): void {
  if (!engine) return;
  const index = engine.active_texture_set();
  const role = engine.extra_channel(index);
  const select = $<HTMLSelectElement>('ts-extra');
  if (select.value !== role) select.value = role;
  const name = $<HTMLInputElement>('ts-extra-name');
  name.hidden = role !== 'user';
  const want = extraNames.get(index) ?? 'user0';
  if (document.activeElement !== name && name.value !== want) name.value = want;
  const label = extraLabel(index);
  for (const id of ['c-extra-label', 'f-extra-label']) if ($(id).textContent !== label) $(id).textContent = label;
  for (const id of ['c-use-extra', 'c-extra', 'f-use-extra', 'f-extra']) $<HTMLInputElement>(id).disabled = role === 'off';
  const on = engine.user_channels(index);
  for (const slot of [2, 3]) {
    const active = on.includes(slot);
    const box = $<HTMLInputElement>(`ts-user${slot}`);
    if (box.checked !== active) box.checked = active;
    const field = $<HTMLInputElement>(`ts-user${slot}-name`);
    const label = userName(index, slot);
    if (document.activeElement !== field && field.value !== label) field.value = label;
    for (const prefix of ['c', 'f']) {
      const row = $(`${prefix}-extra${slot}-row`);
      if (row.hidden === active) row.hidden = !active;
      const text = $(`${prefix}-extra${slot}-label`);
      if (text.textContent !== label) text.textContent = label;
    }
  }
}

const userNames = new Map<string, string>();

function userName(index: number, slot: number): string {
  return userNames.get(`${index}:${slot}`) || `user${slot - 1}`;
}

function setUserChannel(index: number, slot: number, on: boolean, name?: string): void {
  if (slot !== 2 && slot !== 3) throw new Error('User channel slots are 2 and 3');
  if (name !== undefined && !/^[A-Za-z0-9_]{1,24}$/.test(name)) throw new Error('A user channel name uses 1 to 24 letters, digits or underscores');
  requireEngine().set_user_channel(index, slot, on);
  if (name !== undefined) userNames.set(`${index}:${slot}`, name);
  syncExtraControls();
}

function userChannelInfo(index: number): { slot: number; name: string }[] {
  return engine ? [...engine.user_channels(index)].map((slot) => ({ slot, name: userName(index, slot) })) : [];
}

function syncBase(): void {
  const c = hex('m-color');
  engine?.set_base(c[0], c[1], c[2], num('m-rough'), num('m-metal'));
}

const POST_FIELDS = ['bloom', 'bloom_threshold', 'glare', 'lens_flare', 'dof_aperture', 'dof_focus', 'aberration', 'sharpen', 'vignette', 'vignette_softness', 'grain', 'gain', 'contrast', 'saturation', 'temperature', 'tint'];

function syncView(): void {
  engine?.set_view(num('d-exposure'), num('d-normal'));
  engine?.set_environment_view(num('d-env-rot'), num('d-env-blur'), checked('d-env-bg'));
  engine?.set_post(JSON.stringify(Object.fromEntries(POST_FIELDS.map((k) => [k, num(`p-${k}`)]))));
  engine?.set_reproject(checked('m-reproject'));
  if (sel('d-view') !== 'ocio') engine?.set_view_transform(sel('d-view'));
  else if (ocioInfo) applyOcio().catch(ocioFailed);
}

interface OcioInfo { displays: Record<string, string[]>; default_display: string; default_views: Record<string, string>; looks: string[]; color_spaces: string[]; viewport_space: string; name: string }
let ocioInfo: OcioInfo | undefined;

function ocioViewOption(): HTMLOptionElement {
  return [...$<HTMLSelectElement>('d-view').options].find((o) => o.value === 'ocio')!;
}

function fillSelect(id: string, values: string[], chosen: string, blank?: string): void {
  const select = $<HTMLSelectElement>(id);
  select.replaceChildren(...[...(blank !== undefined ? [['', blank]] : []), ...values.map((v) => [v, v])].map(([value, label]) => new Option(label, value, false, value === chosen)));
  select.disabled = !values.length;
}

async function refreshOcioConfigs(): Promise<{ available: boolean; builtin: string[]; files: string[]; version: string }> {
  const response = await fetch('/api/ocio');
  if (!response.ok) throw new Error('The FormSurface service is needed for OpenColorIO');
  const list = await response.json() as { available: boolean; builtin: string[]; files: string[]; version: string };
  const current = sel('d-ocio');
  fillSelect('d-ocio', [...list.builtin, ...list.files], current, 'None (built-in transforms)');
  $<HTMLSelectElement>('d-ocio').disabled = !list.available;
  if (!list.available) $('d-ocio-state').textContent = 'OpenColorIO is not installed in the service (pip install opencolorio)';
  return list;
}

async function chooseOcioConfig(name: string): Promise<void> {
  if (!name) {
    ocioInfo = undefined;
    engine?.clear_display_lut();
    for (const id of ['d-ocio-display', 'd-ocio-view']) fillSelect(id, [], '');
    fillSelect('d-ocio-look', [], '', 'None');
    ocioViewOption().disabled = true;
    if (sel('d-view') === 'ocio') setControl('d-view', 'aces', 'change');
    $('d-ocio-state').textContent = 'Color management: built-in view transforms';
    return;
  }
  const response = await fetch(`/api/ocio/${encodeURIComponent(name)}`);
  if (!response.ok) throw new Error((await response.json()).detail ?? `Could not read ${name}`);
  ocioInfo = await response.json() as OcioInfo;
  const display = ocioInfo.default_display;
  fillSelect('d-ocio-display', Object.keys(ocioInfo.displays), display);
  fillSelect('d-ocio-view', ocioInfo.displays[display] ?? [], ocioInfo.default_views[display]);
  fillSelect('d-ocio-look', ocioInfo.looks, '', 'None');
  renderResources();
}

async function applyOcio(): Promise<Record<string, unknown>> {
  const e = requireEngine();
  const name = sel('d-ocio');
  if (!name) return { config: null, view_transform: e.view_transform() };
  const query = new URLSearchParams({ display: sel('d-ocio-display'), view: sel('d-ocio-view'), look: sel('d-ocio-look'), source: ocioWorkingSpace() });
  const response = await fetch(`/api/ocio/${encodeURIComponent(name)}/lut?${query}`);
  if (!response.ok) throw new Error((await response.json()).detail ?? 'OpenColorIO could not build that view');
  const meta = JSON.parse(response.headers.get('X-Lut') ?? '{}') as { size: number; low: number; high: number; source: string };
  e.set_display_lut(meta.size, meta.low, meta.high, new Float32Array(await response.arrayBuffer()));
  ocioViewOption().disabled = false;
  $<HTMLSelectElement>('d-view').value = 'ocio';
  const state = { config: name, display: sel('d-ocio-display'), view: sel('d-ocio-view'), look: sel('d-ocio-look') || null, viewport_space: meta.source, lut_size: meta.size };
  $('d-ocio-state').textContent = `${ocioInfo?.name ?? name}: ${state.display}, ${state.view}${state.look ? `, look ${state.look}` : ''} (viewport read as ${meta.source})`;
  return state;
}

function ocioFailed(error: unknown): void {
  status(error instanceof Error ? error.message : String(error), true);
}

$('d-ocio').addEventListener('change', () => { chooseOcioConfig(sel('d-ocio')).then(() => applyOcio()).catch(ocioFailed); });
$('d-ocio-display').addEventListener('change', () => {
  if (!ocioInfo) return;
  const display = sel('d-ocio-display');
  fillSelect('d-ocio-view', ocioInfo.displays[display] ?? [], ocioInfo.default_views[display]);
  applyOcio().catch(ocioFailed);
});
for (const id of ['d-ocio-view', 'd-ocio-look']) $(id).addEventListener('change', () => { applyOcio().catch(ocioFailed); });

const environments = new Map<string, HdrImage>();

function useEnvironment(name: string): void {
  const e = requireEngine();
  if (!name) { e.clear_environment(); $<HTMLSelectElement>('d-env').value = ''; return; }
  const image = environments.get(name);
  if (!image) throw new Error(`Environment ${name} is not loaded`);
  e.set_environment(name, image.width, image.height, environmentRgb(name, image.rgb));
  const list = $<HTMLSelectElement>('d-env');
  if (![...list.options].some((o) => o.value === name)) list.add(new Option(name, name));
  list.value = name;
}

async function loadEnvironment(name: string, buffer: ArrayBuffer): Promise<{ width: number; height: number }> {
  const image = parseHdr(buffer);
  environments.set(name, image);
  if (!resources.some((r) => r.target === 'environment' && r.name === name)) addResource({ name, target: 'environment', layer: 0, space: 'linear', w: image.width, h: image.height });
  useEnvironment(name);
  return { width: image.width, height: image.height };
}

const layerList = new LayerList($('layers'), {
  select: (id) => { engine?.select_layer(id); refreshLayers(); },
  toggle: (layer) => { engine?.update_layer(JSON.stringify({ ...layer, visible: !layer.visible })); refreshLayers(); },
  move: (id, offset) => { engine?.move_layer(id, offset); refreshLayers(); },
});

function layers(): LayerInfo[] {
  return engine ? JSON.parse(engine.layers_json()) as LayerInfo[] : [];
}

function requireLayer(id: unknown): LayerInfo {
  const layer = layers().find((l) => l.id === Number(id));
  if (!layer) throw new Error(`No layer with id ${id}`);
  return layer;
}

function removeRefusal(id: number): string {
  const all = layers();
  const doomed = new Set<number>([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const l of all) if (l.parent && doomed.has(l.parent) && !doomed.has(l.id)) { doomed.add(l.id); grew = true; }
  }
  return all.length <= doomed.size ? 'A texture set keeps at least one layer' : 'Finish the stroke first';
}

function setRefusal(e: Engine, stroke: string): string {
  return e.tracing() ? 'Ray tracing ambient occlusion and thickness on the GPU, a band at a time' : stroke;
}

const setList = new TextureSetList($('texture-sets'), (index) => {
  try { refuseWhileBusy(); selectTextureSet(index); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});

// Shared UV area per texture set, measured once per mesh and set (see ui/uv-overlap.ts).
const uvShared = new Map<string, number>();
function uvSharedShare(e: Engine, s: TextureSetInfo): number {
  const key = `${meshName}|${s.index}|${s.triangles}`;
  let share = uvShared.get(key);
  if (share === undefined) {
    const [, , uvs, indices] = e.texture_set_mesh(s.index) as [Float32Array, Float32Array, Float32Array, Uint32Array, number];
    share = Math.round(sharedUvShare(uvs, indices) * 100) / 100;
    uvShared.set(key, share);
  }
  return share;
}

function textureSets(): (TextureSetInfo & { size: number; extra_channel: string; extra_name?: string; user_channels: { slot: number; name: string }[]; uv_shared: number })[] {
  const e = engine;
  return e ? (JSON.parse(e.texture_sets_json()) as TextureSetInfo[]).map((s) => {
    const role = e.extra_channel(s.index);
    return { ...s, size: e.texture_set_size(s.index), extra_channel: role, ...(role === 'user' ? { extra_name: extraNames.get(s.index) || 'user0' } : {}), user_channels: userChannelInfo(s.index), uv_shared: uvSharedShare(e, s) };
  }) : [];
}

function resizeTextureSet(index: number, size: number): string {
  const name = requireEngine().set_texture_set_size(index, size);
  refreshSets();
  refreshLayers();
  $('gpu-info').textContent = `${requireEngine().backend()} · ${requireEngine().texture_size()} px`;
  return name;
}

function refreshSets(): void {
  if (!engine) return;
  const sets = textureSets();
  const active = engine.active_texture_set();
  setList.render(sets, active);
  $<HTMLSelectElement>('ts-size').value = String(engine.texture_set_size(active));
  syncExtraControls();
  $('gpu-info').textContent = `${engine.backend()} · ${engine.texture_size()} px`;
  $<HTMLInputElement>('uv-tiles').checked = engine.uv_tiles();
  const select = $<HTMLSelectElement>('l-instance');
  const wanted = [['', 'Choose a texture set'], ...sets.filter((s) => s.index !== active).map((s) => [String(s.index), s.name])];
  if ([...select.options].map((o) => `${o.value}:${o.textContent}`).join('|') !== wanted.map(([v, t]) => `${v}:${t}`).join('|')) {
    select.replaceChildren(...wanted.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
  }
  select.disabled = sets.length < 2 || engine.is_instance_copy(engine.active_layer());
}

function instanceLayer(id: number, target: number): number {
  const created = requireEngine().instance_layer(id, target);
  refreshLayers();
  return created;
}

$('ts-size').addEventListener('change', () => {
  if (!engine) return;
  const size = Number(sel('ts-size'));
  try {
    refuseWhileBusy();
    const name = resizeTextureSet(engine.active_texture_set(), size);
    status(`${name} is now ${size} px: its layers were resampled, undo cleared; bake again for generators`);
  } catch (error) {
    $<HTMLSelectElement>('ts-size').value = String(engine.texture_size());
    status(error instanceof Error ? error.message : String(error), true);
  }
});

$('l-instance').addEventListener('change', () => {
  if (!engine) return;
  const value = sel('l-instance');
  $<HTMLSelectElement>('l-instance').value = '';
  if (!value) return;
  try {
    instanceLayer(engine.active_layer(), Number(value));
    status(`Instanced into ${textureSets().find((s) => s.index === Number(value))?.name}: settings, mask generator, name, opacity, blend and layers added inside a folder reach every copy; strokes stay on the source`);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

function setUvTiles(on: boolean): void {
  const e = requireEngine();
  if (!e.set_uv_tiles(on)) throw new Error('Finish the stroke first');
  refreshLayers();
  status(on ? 'UV tiles on: the UDIM tiles of each material share the active tile\'s layer stack and strokes paint across them; each tile keeps its own paint' : 'UV tiles off: every tile keeps its own layer stack from now on');
}

$('uv-tiles').addEventListener('change', () => {
  try { setUvTiles(checked('uv-tiles')); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});

// The export file name template is remembered per browser; an unreadable store just starts empty.
try { $<HTMLInputElement>('x-names').value = localStorage.getItem('formsurface.exportNames') ?? ''; } catch { /* storage unavailable */ }
$('x-names').addEventListener('change', () => {
  const input = $<HTMLInputElement>('x-names');
  try {
    checkNameTemplate(input.value);
    try { localStorage.setItem('formsurface.exportNames', input.value.trim()); } catch { /* storage unavailable */ }
    status(input.value.trim() ? `Maps will be named ${fileName(input.value.trim(), { mesh: meshName, textureSet: 'body', map: 'basecolor', udim: 1002, tiled: true, size: engine?.texture_size() ?? 2048 })}.png and so on` : 'Maps keep FormSurface\'s own names');
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

$('ts-cross').addEventListener('change', () => {
  engine?.set_cross_sets(checked('ts-cross'));
  status(checked('ts-cross') ? 'Strokes now paint across texture sets, into layers of the same name' : 'Strokes paint the active texture set only');
});

const MASK_GENERATORS = ['cavity', 'edges', 'thin', 'top', 'light', 'position', 'noise', 'mask_builder', 'dirt', 'metal_edge_wear'];
let pickingId = false;

function maskFromSettings(id: number, settings: Record<string, unknown>): void {
  const e = requireEngine();
  if (!MASK_GENERATORS.includes(String(settings.generator))) throw new Error(`generator is one of ${MASK_GENERATORS.join(', ')}`);
  e.mask_generator(id, JSON.stringify({ pattern: 'solid', use_color: true, use_roughness: false, use_metallic: false, use_height: false, opacity: 1, ...settings }));
  e.set_paint_target(true);
  refreshLayers();
}

function maskFromGenerator(id: number, generator: string, level = 0.5, softness = 0.1, invert = false): void {
  maskFromSettings(id, { generator, generator_level: level, generator_softness: softness, generator_invert: invert });
}

function maskFromId(id: number, color: string, tolerance = 0.06): void {
  const e = requireEngine();
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('color is a #rrggbb ID color');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  e.mask_from_id(id, r, g, b, tolerance);
  e.set_paint_target(true);
  refreshLayers();
}

$('l-msrc').addEventListener('change', () => {
  if (!engine) return;
  const source = sel('l-msrc');
  $<HTMLSelectElement>('l-msrc').value = '';
  try {
    if (MASK_GENERATORS.includes(source)) {
      maskFromGenerator(engine.active_layer(), source);
      status(`Mask generated from ${source}${engine.is_baked() ? '' : '; bake mesh maps for it to follow the shape'}. It updates after every bake; strokes on it last until then.`);
    } else if (source === 'id') {
      pickingId = true;
      status('Click the part whose ID color should become the mask');
    } else if (source === 'image') {
      imageTarget = 'mask';
      imageInput.click();
    }
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

function selectTextureSet(index: number): TextureSetInfo {
  const e = requireEngine();
  const set = textureSets().find((s) => s.index === index);
  if (!set) throw new Error(`No texture set ${index}`);
  if (!e.select_texture_set(index)) throw new Error(setRefusal(e, 'Finish the stroke before switching texture sets'));
  const base = JSON.parse(e.base_json()) as { base_color: number[]; roughness: number; metallic: number };
  $<HTMLInputElement>('m-color').value = `#${base.base_color.map((v) => Math.round(Math.pow(Math.max(0, v), 1 / 2.2) * 255).toString(16).padStart(2, '0')).join('')}`;
  $<HTMLInputElement>('m-rough').value = String(base.roughness);
  $<HTMLInputElement>('m-metal').value = String(base.metallic);
  setOutput('m-rough'); setOutput('m-metal');
  bakeState();
  refreshLayers();
  status(`Texture set ${set.name}: strokes, layers, bakes and the base material now apply to it`);
  emitPython('texture_set_changed', { index: set.index, name: set.name });
  if (checked('ts-page')) pageOutIdle().catch((error) => status(error instanceof Error ? error.message : String(error), true));
  else showTextureMemory();
  return set;
}

interface SetMemory { index: number; name: string; size: number; layers: number; resident_bytes: number; paged_bytes: number; active: boolean }
let paging = false;

function textureMemory(): SetMemory[] {
  return engine ? (JSON.parse(engine.texture_memory_json()) as { sets: SetMemory[] }).sets : [];
}

function showTextureMemory(): void {
  const sets = textureMemory();
  const mb = (b: number) => (b / 1048576).toFixed(1);
  const resident = sets.reduce((s, x) => s + x.resident_bytes, 0);
  const paged = sets.reduce((s, x) => s + x.paged_bytes, 0);
  const text = `Layer storage: ${mb(resident)} MB on the GPU, ${mb(paged)} MB paged out`;
  if ($('ts-memory').textContent !== text) $('ts-memory').textContent = text;
}

async function pageOutIdle(): Promise<number> {
  const e = requireEngine();
  if (paging) return 0;
  paging = true;
  let freed = 0;
  try {
    for (const set of textureSets()) {
      if (set.index === e.active_texture_set()) continue;
      const job = e.page_out_set(set.index) as Promise<number> | undefined;
      if (!job) continue;
      try { await job; } catch (error) { e.page_out_finish(set.index); throw error; }
      freed += e.page_out_finish(set.index);
    }
  } finally {
    paging = false;
    showTextureMemory();
  }
  return freed;
}

$('ts-page').addEventListener('change', () => {
  if (checked('ts-page')) pageOutIdle().then((freed) => status(`Paged ${(freed / 1048576).toFixed(1)} MB of idle texture sets out of GPU memory`), (error) => status(error instanceof Error ? error.message : String(error), true));
});

function syncCloneSources(all: LayerInfo[]): void {
  if (!engine) return;
  const select = $<HTMLSelectElement>('b-clone-src');
  const wanted: [string, string][] = [['0', 'All layers (what you see)'], ...all.filter((l) => l.kind === 'paint' || l.kind === 'fill').map((l) => [String(l.id), `Layer: ${l.name}`] as [string, string])];
  const same = select.options.length === wanted.length && wanted.every(([v, t], i) => select.options[i].value === v && select.options[i].text === t);
  if (!same) select.replaceChildren(...wanted.map(([v, t]) => new Option(t, v)));
  const current = String(engine.clone_layer());
  select.value = wanted.some(([v]) => v === current) ? current : '0';
  if (select.value !== current) engine.set_clone_layer(0);
}

function refreshLayers(): void {
  if (!engine) return;
  const all = layers();
  const active = engine.active_layer();
  layerList.render(all, active);
  showTextureMemory();
  refreshHidden();
  const stackKey = `${engine.active_texture_set()}|${all.map((l) => `${l.id}:${l.kind}:${l.parent}`).join(',')}`;
  if (stackKey !== lastStackKey) {
    if (lastStackKey) emitPython('layer_stack_changed', { texture_set: engine.active_texture_set(), layers: all.map((l) => ({ id: l.id, name: l.name, kind: l.kind })) });
    lastStackKey = stackKey;
  }
  const layer = all.find((l) => l.id === active);
  if (layer) {
    $<HTMLSelectElement>('l-blend').value = layer.blend;
    $<HTMLSelectElement>('l-blend').disabled = layer.kind === 'folder';
    $('l-blend').title = layer.kind === 'folder' ? 'Folders pass through: each layer inside keeps its own blend mode' : '';
    $<HTMLInputElement>('l-opacity').value = String(layer.opacity);
    setOutput('l-opacity');
    const maskSelect = $<HTMLSelectElement>('l-mask');
    maskSelect.value = layer.mask ? 'keep' : 'none';
    const target = $<HTMLSelectElement>('l-target');
    target.disabled = !layer.mask || layer.kind === 'fill';
    target.value = layer.kind === 'fill' ? 'mask' : engine.paint_target_is_mask() ? 'mask' : 'layer';
    const isFill = layer.kind === 'fill';
    $('fill-section').setAttribute('aria-disabled', String(!isFill));
    if (isFill) loadFillControls(JSON.parse(engine.fill_settings(layer.id)) as Record<string, unknown>);
    const isFilter = layer.kind === 'filter';
    $('filter-section').setAttribute('aria-disabled', String(!isFilter));
    if (isFilter) loadFilterControls(JSON.parse(engine.filter_settings(layer.id)) as Record<string, number>);
    if (isFilter) target.disabled = true;
    syncParentOptions(all, layer);
    syncMaskEffects(layer, all);
  }
  syncCloneSources(all);
  refreshSets();
}

let mfxShown = '';
let lastStackKey = '';

function syncMaskEffects(layer: LayerInfo, all: LayerInfo[]): void {
  const e = requireEngine();
  const raw = e.mask_effects(layer.id);
  const others = all.filter((l) => l.id !== layer.id && l.mask).map((l) => ({ id: l.id, name: l.name }));
  const key = `${layer.id}|${layer.mask}|${raw}|${others.map((o) => o.id).join(',')}`;
  $<HTMLButtonElement>('mfx-add').disabled = !layer.mask;
  if (key === mfxShown) return;
  mfxShown = key;
  if (mfxQuiet) return;
  const specs = JSON.parse(raw || '[]') as MaskEffectSpec[];
  renderEffects($('mfx-list'), specs, others, (next) => applyMaskEffects(layer.id, next));
}

let mfxQuiet = false;

function applyMaskEffects(id: number, specs: MaskEffectSpec[], rerender = false): void {
  try {
    requireEngine().set_mask_effects(id, JSON.stringify(specs));
    mfxQuiet = !rerender;
    refreshLayers();
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  } finally {
    mfxQuiet = false;
  }
}

$('mfx-add').addEventListener('click', () => {
  if (!engine) return;
  const id = engine.active_layer();
  const specs = JSON.parse(engine.mask_effects(id) || '[]') as MaskEffectSpec[];
  specs.push(newEffect(sel('mfx-kind')));
  applyMaskEffects(id, specs, true);
  status(`Mask effect added: ${specs.length} on this mask`);
});

function syncParentOptions(all: LayerInfo[], layer: LayerInfo): void {
  const select = $<HTMLSelectElement>('l-parent');
  const blocked = new Set<number>([layer.id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const l of all) if (l.parent && blocked.has(l.parent) && !blocked.has(l.id)) { blocked.add(l.id); grew = true; }
  }
  const wanted = [['0', 'None (top level)'], ...all.filter((l) => l.kind === 'folder' && !blocked.has(l.id)).map((f) => [String(f.id), f.name])];
  const current = [...select.options].map((o) => `${o.value}:${o.textContent}`).join('|');
  if (current !== wanted.map(([v, t]) => `${v}:${t}`).join('|')) {
    select.replaceChildren(...wanted.map(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; return o; }));
  }
  select.value = String(layer.parent ?? 0);
}

const FILL_FIELDS: [string, string][] = [
  ['f-proj', 'projection'], ['f-uvset', 'uv_set'], ['f-axis', 'axis'], ['f-pattern', 'pattern'], ['f-imgcolor', 'image_color'], ['f-imgmaps', 'image_maps'], ['f-relief', 'image_relief'], ['f-scale', 'scale'], ['f-rot', 'rotation'],
  ['f-ox', 'offset_x'], ['f-oy', 'offset_y'], ['f-sharp', 'sharpness'], ['f-rough', 'roughness'], ['f-metal', 'metallic'], ['f-height', 'height'],
  ['f-use-color', 'use_color'], ['f-use-rough', 'use_roughness'], ['f-use-metal', 'use_metallic'], ['f-use-height', 'use_height'], ['f-opacity', 'opacity'],
  ['f-extra', 'extra'], ['f-use-extra', 'use_extra'], ['f-extra2', 'extra2'], ['f-use-extra2', 'use_extra2'], ['f-extra3', 'extra3'], ['f-use-extra3', 'use_extra3'],
  ['f-gen', 'generator'], ['f-glevel', 'generator_level'], ['f-gsoft', 'generator_softness'], ['f-ginvert', 'generator_invert'],
  ['f-gnoise', 'generator_noise'], ['f-gscale', 'noise_scale'], ['f-bao', 'builder_ao'], ['f-bcurv', 'builder_curvature'], ['f-bnoise', 'builder_noise'],
];

function directionOf(yawDegrees: number, pitchDegrees: number): [number, number, number] {
  const [y, p] = [(yawDegrees * Math.PI) / 180, (pitchDegrees * Math.PI) / 180];
  return [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
}

const FILTER_FIELDS: [string, string][] = [
  ['x-bright', 'brightness'], ['x-contrast', 'contrast'], ['x-hue', 'hue'], ['x-sat', 'saturation'], ['x-gamma', 'gamma'], ['x-rough', 'roughness_offset'], ['x-metal', 'metallic_offset'],
  ['x-blur', 'blur'], ['x-sharp', 'sharpen'],
  ['x-lin-lo', 'levels_in_low'], ['x-lin-hi', 'levels_in_high'], ['x-lout-lo', 'levels_out_low'], ['x-lout-hi', 'levels_out_high'], ['x-poster', 'posterize'], ['x-pixel', 'pixelate'],
];

function syncFilter(): void {
  if (!engine) return;
  const layer = layers().find((l) => l.id === engine!.active_layer());
  if (!layer || layer.kind !== 'filter') return;
  const out: Record<string, number | boolean> = { invert: checked('x-invert') };
  for (const [id, key] of FILTER_FIELDS) out[key] = num(id);
  engine.set_filter(layer.id, JSON.stringify(out));
}

function loadFilterControls(settings: Record<string, number>): void {
  for (const [id, key] of FILTER_FIELDS) {
    if (settings[key] === undefined) continue;
    $<HTMLInputElement>(id).value = String(settings[key]);
    setOutput(id);
  }
  $<HTMLInputElement>('x-invert').checked = Boolean(settings.invert);
}

function bakeState(): void {
  const baked = !!engine?.is_baked();
  $('k-state').textContent = baked ? 'Baked: AO, curvature, thickness, position and world normal are available to generators and export' : 'Not baked: generators other than From top need baked maps';
}

function loadFillControls(settings: Record<string, unknown>): void {
  for (const [id, key] of FILL_FIELDS) {
    const input = $<HTMLInputElement>(id);
    const value = settings[key];
    if (value === undefined) continue;
    if (input.type === 'checkbox') input.checked = Boolean(value); else input.value = String(value);
    setOutput(id);
  }
  const d = settings.generator_direction as number[] | undefined;
  if (d && d.length === 3) {
    $<HTMLInputElement>('f-gyaw').value = String(Math.round((Math.atan2(d[0], d[2]) * 180) / Math.PI));
    $<HTMLInputElement>('f-gpitch').value = String(Math.round((Math.asin(Math.max(-1, Math.min(1, d[1]))) * 180) / Math.PI));
    setOutput('f-gyaw'); setOutput('f-gpitch');
  }
  const c = settings.base_color as number[] | undefined;
  if (c) $<HTMLInputElement>('f-color').value = `#${c.map((v) => Math.round(Math.pow(Math.max(0, v), 1 / 2.2) * 255).toString(16).padStart(2, '0')).join('')}`;
}

function fillPayload(): Record<string, unknown> {
  const out: Record<string, unknown> = { base_color: hex('f-color'), generator_direction: directionOf(num('f-gyaw'), num('f-gpitch')) };
  for (const [id, key] of FILL_FIELDS) {
    const input = $<HTMLInputElement>(id);
    out[key] = input.type === 'checkbox' ? input.checked : input.tagName === 'SELECT' && key !== 'axis' && key !== 'uv_set' ? input.value : Number(input.value);
  }
  return out;
}

function syncFill(): void {
  if (!engine) return;
  const layer = layers().find((l) => l.id === engine!.active_layer());
  if (!layer || layer.kind !== 'fill') return;
  const current = JSON.parse(engine.fill_settings(layer.id)) as Record<string, unknown>;
  engine.set_fill(layer.id, JSON.stringify({ ...fillPayload(), warp: current.warp }));
}

const WARP_REST = Array.from({ length: 16 }, (_, k) => [(k % 4) / 3, Math.floor(k / 4) / 3]).flat();
let warpDrag = -1;

function activeWarp(): { id: number; axis: number; grid: number[] } | undefined {
  if (!engine || !checked('f-warp-edit')) return undefined;
  const layer = layers().find((l) => l.id === engine!.active_layer());
  if (!layer || layer.kind !== 'fill') return undefined;
  const settings = JSON.parse(engine.fill_settings(layer.id)) as Record<string, unknown>;
  if (settings.projection !== 'warp') return undefined;
  return { id: layer.id, axis: Number(settings.axis ?? 2), grid: (settings.warp as number[]) ?? WARP_REST };
}

function setWarp(id: number, grid: number[]): void {
  const e = requireEngine();
  const current = JSON.parse(e.fill_settings(id)) as Record<string, unknown>;
  e.set_fill(id, JSON.stringify({ ...current, warp: grid }));
}

function warpHandleAt(x: number, y: number): number {
  const w = activeWarp();
  if (!w || !engine) return -1;
  const reach = 9 * Math.min(window.devicePixelRatio || 1, 2);
  let best = -1;
  let bestDistance = reach;
  for (let k = 0; k < 16; k++) {
    const s = engine.projection_plane_to_screen(w.grid[k * 2], w.grid[k * 2 + 1], w.axis);
    if (s.length !== 2) continue;
    const d = Math.hypot(s[0] - x, s[1] - y);
    if (d < bestDistance) { best = k; bestDistance = d; }
  }
  return best;
}

function drawWarpOverlay(): boolean {
  const w = activeWarp();
  if (!w || !engine) return false;
  const e = engine;
  const ratio = pathOverlay.getBoundingClientRect().width ? pathOverlay.getBoundingClientRect().width / canvas.getBoundingClientRect().width : 1;
  const point = (k: number): [number, number] | undefined => {
    const s = e.projection_plane_to_screen(w.grid[k * 2], w.grid[k * 2 + 1], w.axis);
    return s.length === 2 ? [s[0] * ratio, s[1] * ratio] : undefined;
  };
  const lines: ([number, number] | undefined)[] = [];
  for (let j = 0; j < 4; j++) { for (let i = 0; i < 4; i++) lines.push(point(j * 4 + i)); lines.push(undefined); }
  for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) lines.push(point(j * 4 + i)); lines.push(undefined); }
  drawPath(pathOverlay, lines, Array.from({ length: 16 }, (_, k) => point(k)));
  return true;
}

function setOutput(id: string): void {
  const input = $<HTMLInputElement>(id);
  const out = document.querySelector<HTMLOutputElement>(`output[for="${id}"]`);
  if (out) out.textContent = input.step && Number(input.step) < 1 ? Number(input.value).toFixed(2) : input.value;
}

function updateActiveLayer(patch: Partial<LayerInfo>): void {
  if (!engine) return;
  const layer = layers().find((l) => l.id === engine!.active_layer());
  if (layer) engine.update_layer(JSON.stringify({ ...layer, ...patch }));
  refreshLayers();
}

function setTool(next: Tool): void {
  tool = next;
  $('tool-paint').setAttribute('aria-pressed', String(next === 'paint'));
  $('tool-erase').setAttribute('aria-pressed', String(next === 'erase'));
  $('tool-polyfill').setAttribute('aria-pressed', String(next === 'polyfill'));
  $('tool-clone').setAttribute('aria-pressed', String(next === 'clone'));
  $('tool-path').setAttribute('aria-pressed', String(next === 'path'));
  if (next === 'clone' && engine && !engine.has_clone_source()) status('Clone: Ctrl+click the mesh to set the source, then paint where the copy should go');
  if (next === 'path') status('Path: click points on the surface, then Enter or Stroke path paints a curve through them with the current brush');
  if (next !== 'path') { pathPoints.length = 0; clearOverlay(pathOverlay); }
  syncBrush();
}

function setView2d(on: boolean): boolean {
  const e = requireEngine();
  if (!e.set_view_2d(on)) throw new Error('Finish the stroke first');
  $('view-2d').setAttribute('aria-pressed', String(on));
  pathPoints.length = 0;
  clearOverlay(pathOverlay);
  status(on ? '2D view: the active texture set\'s UV layout. Strokes paint straight into the texture; U returns to 3D' : '3D view');
  return on;
}

function pathPointAt(x: number, y: number): Vec3 | undefined {
  const e = requireEngine();
  if (e.view_2d()) {
    const uv = e.uv_at(x, y);
    return uv.length === 2 ? [uv[0], uv[1], 0] : undefined;
  }
  const p = e.surface_point(x, y);
  return p.length === 3 ? [p[0], p[1], p[2]] : undefined;
}

function addPathPoint(x: number, y: number): boolean {
  const p = pathPointAt(x, y);
  if (!p) return false;
  pathPoints.push(p);
  return true;
}

function pathHandleAt(x: number, y: number): number {
  const e = requireEngine();
  const reach = 9 * Math.min(window.devicePixelRatio || 1, 2);
  let best = -1;
  let bestDistance = reach;
  pathPoints.forEach((p, i) => {
    const s = pathToScreen(e, p);
    if (s.length !== 2) return;
    const d = Math.hypot(s[0] - x, s[1] - y);
    if (d < bestDistance) { best = i; bestDistance = d; }
  });
  return best;
}

function pathToScreen(e: Engine, p: Vec3): Float32Array {
  return e.view_2d() ? e.uv_to_screen(p[0], p[1]) : e.screen_point(p[0], p[1], p[2]);
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function coverPath(mode: string, closed: boolean, smooth: boolean, erase: boolean): number {
  const e = requireEngine();
  if (mode === 'filled' && pathPoints.length < 3) throw new Error('A filled path needs at least three points');
  const samples = pathSamples(pathPoints, mode === 'filled' || (closed && pathPoints.length > 2), smooth).map((p) => pathToScreen(e, p));
  if (samples.some((s) => s.length !== 2)) throw new Error('Part of the path is behind the camera');
  const points = samples.map((s) => [s[0], s[1]] as [number, number]);
  const cover = mode === 'filled' ? filledCover(points) : ribbonCover(points, num('b-size'), num('b-hardness'), sel('b-tip') === 'image' ? brushAlpha : undefined);
  let [x0, y0, x1, y1] = cover.bounds;
  if (e.view_2d()) {
    const a = e.uv_at(x0, y0);
    const b = e.uv_at(x1, y1);
    [x0, y0, x1, y1] = [a[0], a[1], b[0], b[1]];
  }
  const keep = tool;
  if (erase) { tool = 'erase'; syncBrush(); }
  try {
    e.path_cover(cover.width, cover.height, cover.rgba, x0, y0, x1, y1);
  } finally {
    if (erase) { tool = keep; syncBrush(); }
  }
  return samples.length;
}

async function strokePath(closed = checked('p-closed'), smooth = checked('p-smooth'), erase = checked('p-erase'), mode = sel('p-mode')): Promise<number> {
  const e = requireEngine();
  if (pathPoints.length < 2) throw new Error('A path needs at least two points on the surface');
  if (mode === 'ribbon' || mode === 'filled') return coverPath(mode, closed, smooth, erase);
  if (mode !== 'paint') throw new Error('Path mode is paint, ribbon or filled');
  const screen = pathSamples(pathPoints, closed && pathPoints.length > 2, smooth).map((p) => pathToScreen(e, p));
  const first = screen.findIndex((s) => s.length === 2);
  if (first < 0) throw new Error('The path is behind the camera');
  const keep = tool;
  if (erase) { tool = 'erase'; syncBrush(); }
  let landed = 0;
  let open = false;
  try {
    if (!e.stroke_begin(screen[first][0], screen[first][1], 1)) throw new Error('The active layer cannot take paint: pick a paint layer or a mask');
    open = true;
    for (const s of screen.slice(first + 1)) {
      if (s.length !== 2) continue;
      e.stroke_to(s[0], s[1], 1);
      landed++;
      if (landed % 12 === 0) await nextFrame();
    }
  } finally {
    // Close the stroke whatever happened, so a failure part way never leaves the document locked in a stroke.
    if (open) e.stroke_end();
    if (erase) { tool = keep; syncBrush(); }
  }
  return landed;
}

function resize(): void {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(rect.width * ratio));
  const h = Math.max(1, Math.round(rect.height * ratio));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    engine?.resize(w, h);
  }
}

function local(event: PointerEvent | WheelEvent): [number, number] {
  const rect = canvas.getBoundingClientRect();
  return [(event.clientX - rect.left) * (canvas.width / rect.width), (event.clientY - rect.top) * (canvas.height / rect.height)];
}

async function pickLayerAt(x: number, y: number): Promise<{ id: number; name: string } | null> {
  if (!engine) throw new Error('The GPU engine is not running');
  const coverage = await engine.layer_coverage_at(x, y) as Float32Array;
  const layers = JSON.parse(engine.layers_json()) as LayerInfo[];
  const hidden = (layer: LayerInfo): boolean => {
    for (let at: LayerInfo | undefined = layer, depth = 0; at && depth < 17; depth++) {
      if (!at.visible) return true;
      const parent: number = at.parent ?? 0;
      at = parent ? layers.find((l) => l.id === parent) : undefined;
    }
    return false;
  };
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i];
    if (layer.kind === 'folder' || layer.kind === 'filter' || hidden(layer) || (coverage[i] ?? 0) < 0.02) continue;
    engine.select_layer(layer.id);
    refreshLayers();
    return { id: layer.id, name: layer.name };
  }
  return null;
}

type Selecting = { kind: 'lasso' | 'rect'; limit: boolean; points: [number, number][]; active: boolean };
let selecting: Selecting | null = null;

function selectionCorners(s: Selecting): [number, number][] {
  if (s.kind === 'lasso' || s.points.length < 2) return s.points;
  const [a, b] = [s.points[0], s.points[s.points.length - 1]];
  return [a, [b[0], a[1]], b, [a[0], b[1]]];
}

function drawSelection(s: Selecting): void {
  const ratio = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
  const rect = pathOverlay.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * ratio)), h = Math.max(1, Math.round(rect.height * ratio));
  if (pathOverlay.width !== w || pathOverlay.height !== h) { pathOverlay.width = w; pathOverlay.height = h; }
  const ctx = pathOverlay.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const corners = selectionCorners(s);
  if (corners.length < 2) return;
  ctx.beginPath();
  corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = 'rgba(249, 115, 22, 0.14)';
  ctx.fill();
  ctx.setLineDash([6 * ratio, 4 * ratio]);
  ctx.lineWidth = 1.5 * ratio;
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f58f7c';
  ctx.stroke();
}

function fillSelection(corners: [number, number][], limit: boolean): number {
  const e = requireEngine();
  refuseWhileBusy();
  const cover = filledCover(corners);
  let [x0, y0, x1, y1] = cover.bounds;
  if (e.view_2d()) {
    const a = e.uv_at(x0, y0);
    const b = e.uv_at(x1, y1);
    [x0, y0, x1, y1] = [a[0], a[1], b[0], b[1]];
  }
  if (limit && e.quick_mask_mode() !== 1) setQuickMask(1);
  e.path_cover(cover.width, cover.height, cover.rgba, x0, y0, x1, y1);
  if (limit) setQuickMask(2);
  refreshLayers();
  return Math.round(Math.abs(corners.reduce((sum, [x, y], i) => {
    const [nx, ny] = corners[(i + 1) % corners.length];
    return sum + x * ny - nx * y;
  }, 0)) / 2);
}

canvas.addEventListener('fs-select', (event) => {
  const { kind, limit } = (event as CustomEvent<{ kind: 'lasso' | 'rect'; limit: boolean }>).detail;
  selecting = { kind, limit, points: [], active: false };
  status(`${kind === 'lasso' ? 'Lasso' : 'Rectangle'}: drag on the model${limit ? ' to limit strokes to that area' : ' to fill it with the paint material'}; Esc cancels`);
});

canvas.addEventListener('pointerdown', (event) => {
  if (!selecting || event.button !== 0 || event.altKey) return;
  event.stopImmediatePropagation();
  canvas.setPointerCapture(event.pointerId);
  selecting.active = true;
  selecting.points = [local(event)];
}, { capture: true });

canvas.addEventListener('pointermove', (event) => {
  if (!selecting?.active) return;
  event.stopImmediatePropagation();
  const p = local(event);
  if (selecting.kind === 'rect') selecting.points = [selecting.points[0], p];
  else {
    const last = selecting.points[selecting.points.length - 1];
    if (Math.hypot(p[0] - last[0], p[1] - last[1]) > 3) selecting.points.push(p);
  }
  drawSelection(selecting);
}, { capture: true });

canvas.addEventListener('pointerup', (event) => {
  if (!selecting?.active) return;
  event.stopImmediatePropagation();
  const s = selecting;
  selecting = null;
  clearOverlay(pathOverlay);
  const corners = selectionCorners(s);
  if (corners.length < 3) { status('The selection was too small', true); return; }
  try {
    fillSelection(corners, s.limit);
    status(s.limit ? 'Strokes now stay inside the selection; T or Quick mask Off lifts it' : 'Filled the selection with the paint material');
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
}, { capture: true });

window.addEventListener('keydown', (event) => {
  if (selecting && event.key === 'Escape') { selecting = null; clearOverlay(pathOverlay); status('Selection cancelled'); }
});

let hoverAt: [number, number] | null = null;
canvas.addEventListener('pointermove', (event) => { hoverAt = local(event); });
canvas.addEventListener('pointerleave', () => { hoverAt = null; });
canvas.addEventListener('fs-pick-layer', () => {
  if (hoverAt) void selectLayerUnder(hoverAt[0], hoverAt[1]);
  else status('Point at the model, then press the shortcut to select the layer under the cursor', true);
});

function hidePartAt(x: number, y: number, mode: number, isolate: boolean): number {
  if (!engine) throw new Error('The GPU engine is not running');
  const count = engine.hide_part(x, y, mode, isolate);
  refreshHidden();
  return count;
}

function refreshHidden(): void {
  const count = engine?.hidden_triangles() ?? 0;
  const info = $('hp-info');
  const text = count ? `${count} triangles hidden` : 'No parts hidden';
  if (info.textContent !== text) info.textContent = text;
  $<HTMLButtonElement>('hp-show').disabled = !count;
  $<HTMLButtonElement>('hp-undo').disabled = !(engine?.hide_steps() ?? 0);
}

$('hp-show').addEventListener('click', () => { engine?.show_all_parts(); refreshHidden(); status('Every part is visible'); });
$('hp-undo').addEventListener('click', () => { engine?.show_last_hidden(); refreshHidden(); });

canvas.addEventListener('fs-hide-part', (event) => {
  const { mode, isolate } = (event as CustomEvent<{ mode: number; isolate: boolean }>).detail;
  if (!hoverAt) { status('Point at the model, then press the shortcut to hide the part under the cursor', true); return; }
  try {
    const count = hidePartAt(hoverAt[0], hoverAt[1], mode, isolate);
    status(`${count} triangles hidden; brushes reach what was behind them; Alt+H shows everything`);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});
canvas.addEventListener('fs-show-parts', () => { engine?.show_all_parts(); refreshHidden(); status('Every part is visible'); });

async function selectLayerUnder(x: number, y: number): Promise<void> {
  try {
    const hit = await pickLayerAt(x, y);
    status(hit ? `Selected layer ${hit.name}` : 'No visible layer paints this point');
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
}

function pressure(event: PointerEvent): number {
  return event.pointerType === 'mouse' ? 1 : Math.max(0.05, event.pressure || 1);
}

let meshGeneration = 0;

/** UV1 export is offered only while the loaded mesh has a second UV channel. */
function syncUvChannel(): void {
  const has = !!engine?.has_uv1();
  $<HTMLOptionElement>('x-uv1').disabled = !has;
  if (!has) $<HTMLSelectElement>('x-uv').value = '0';
  $<HTMLOptionElement>('f-uvset1').disabled = !has;
}

function applyMesh(next: FlatMesh, name: string): void {
  if (!engine) return;
  const clean = !changed();
  const info = engine.set_mesh(next.positions, next.normals, next.uvs, next.indices, next.materials, JSON.stringify(next.materialNames));
  meshGeneration++;
  highMaps.clear();
  $('k-cage-state').textContent = 'Distance cage';
  mesh = next;
  meshName = name;
  let polygons = '';
  if (next.polygons) {
    try { polygons = `, ${engine.set_polygons(next.polygons)}`; } catch { polygons = ''; }
  }
  if (next.uvs1) {
    try { polygons += `, ${engine.set_uv1(next.uvs1, next.indices)}`; } catch (error) { polygons += `, ${error instanceof Error ? error.message : String(error)}`; }
  }
  syncUvChannel();
  $('mesh-info').textContent = `${name} · ${info}${polygons}`;
  bakeState();
  refreshLayers();
  status(next.skipped ? `Loaded ${name}. ${next.skipped} part(s) without UVs were skipped.` : `Loaded ${name}`);
  emitPython('mesh_loaded', { name, texture_sets: textureSets().map((s) => s.name) });
  noteDocument(clean);
}

function reportLostLayers(): void {
  const said = 'The GPU device was lost and the engine was started again. The layers and bakes of every texture set were cleared; only what was saved in a project can be opened again.';
  status(said, true);
  const d = new Dialog('GPU Device Lost');
  d.body.appendChild(el('<div class="fs-form"><p></p></div>'));
  setText(d.body.querySelector('p')!, t(said));
  d.action('Close', () => d.close(), true);
  d.open();
}

async function boot(): Promise<void> {
  if (booting) return;
  booting = true;
  try {
    resize();
    engine?.free();
    engine = undefined;
    stopExternalEdits();
    await init();
    engine = tracked(await create_engine(canvas, Number($<HTMLSelectElement>('tex-size').value)));
    lostSeen = false;
    const limit = engine.max_texture_size();
    for (const id of ['tex-size', 'ts-size']) for (const option of $<HTMLSelectElement>(id).options) option.disabled = Number(option.value) > limit;
    if (Number(sel('tex-size')) > limit) $<HTMLSelectElement>('tex-size').value = String(limit);
    texSize = $<HTMLSelectElement>('tex-size').value;
    $('gpu-info').textContent = `${engine.backend()} · ${engine.texture_size()} px`;
    // WebGL 2 has no storage buffers: the path tracer and the ray-traced bake stay off there, with the reason on hover.
    const webgl = engine.backend() === 'Gl';
    const needsWebGpu = 'Needs WebGPU; this window runs on WebGL 2';
    $<HTMLInputElement>('d-path').disabled = webgl;
    $<HTMLOptionElement>('k-method-traced').disabled = webgl;
    for (const id of ['d-path', 'k-method-traced']) $(id).title = webgl ? needsWebGpu : '';
    if (webgl && sel('k-method') === 'traced') $<HTMLSelectElement>('k-method').value = 'depth';
    if (webgl && onAndroid()) {
      const said = t('This Android WebView offers WebGL 2, not WebGPU: painting, baking and export work, the path tracer and the ray-traced bake are off, and large textures are slower.');
      $('gpu-info').title = said;
      status(said);
    }
    syncBrush(); syncChannels(); syncBase(); syncView();
    if (sel('d-working') === 'acescg') engine.set_working_space('acescg');
    engine.set_cross_sets(checked('ts-cross'));
    if (sel('d-env')) useEnvironment(sel('d-env'));
    if (!sel('d-ocio')) refreshOcioConfigs().catch(() => { $('d-ocio-state').textContent = 'OpenColorIO needs the FormSurface service'; });
    quietMesh = true;
    try { applyMesh(mesh ?? sampleMesh('sphere'), mesh ? meshName : 'sphere'); } finally { quietMesh = false; }
    refreshLayers();
    notice.hidden = true;
    if (lostCleared) { lostCleared = false; reportLostLayers(); }
    if (new URLSearchParams(location.search).get('agent') === '1' && $('agent-link').getAttribute('aria-pressed') !== 'true') agentLink.toggle();
  } catch (error) {
    notice.hidden = false;
    notice.textContent = onAndroid()
      ? `${t('The GPU engine could not start: FormSurface for Android paints with WebGPU or WebGL 2 in the Android System WebView, and neither started on this device. Update Android System WebView from the Play Store, then open FormSurface again.')} (${error instanceof Error ? error.message : String(error)})`
      : `The GPU engine could not start: ${error instanceof Error ? error.message : String(error)}. FormSurface needs a browser with WebGPU (Chrome, Edge, Safari 26 or Firefox on Windows and macOS).`;
    status('GPU engine unavailable', true);
  } finally {
    booting = false;
  }
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  engineLost();
});
canvas.addEventListener('webglcontextrestored', () => { void boot(); });
canvas.addEventListener('pointerdown', (event) => {
  if (!engine) return;
  canvas.focus();
  canvas.setPointerCapture(event.pointerId);
  [lastX, lastY] = [event.clientX, event.clientY];
  if (event.button === 0 && event.altKey && event.shiftKey) { const [x, y] = local(event); void selectLayerUnder(x, y); return; }
  if (event.button === 1 || (event.altKey && event.button === 2)) { nav = 'pan'; return; }
  if (event.button === 2 || (event.altKey && event.button === 0)) { nav = 'orbit'; return; }
  if (event.button !== 0) return;
  if (busy && !busyPaints) { status(BUSY_TEXT[busy], true); return; }
  const [x, y] = local(event);
  if (pickingId) {
    pickingId = false;
    try {
      const color = engine.id_color_at(x, y);
      maskFromId(engine.active_layer(), color);
      status(`Mask set to ID color ${color}`);
    } catch (error) {
      status(error instanceof Error ? error.message : String(error), true);
    }
    return;
  }
  if (tool === 'clone' && (event.ctrlKey || event.metaKey)) {
    try {
      engine.set_clone_source(x, y);
      status('Clone source set: the first stroke fixes the offset, later strokes keep it');
    } catch (error) {
      status(error instanceof Error ? error.message : String(error), true);
    }
    return;
  }
  warpDrag = warpHandleAt(x, y);
  if (warpDrag >= 0) { status(`Warp: moving grid point ${warpDrag + 1} of 16`); return; }
  if (tool === 'path') {
    pathDrag = pathHandleAt(x, y);
    if (pathDrag >= 0) { status(`Path: moving point ${pathDrag + 1}`); return; }
    if (addPathPoint(x, y)) status(`Path: ${pathPoints.length} point${pathPoints.length === 1 ? '' : 's'}; Enter strokes it, Backspace removes the last, Esc clears`);
    else status('Click on the mesh to place a path point', true);
    return;
  }
  if (tool === 'polyfill') {
    try {
      const count = engine.polygon_fill(x, y, Number(sel('pf-mode')));
      status(`Filled ${count} triangle${count === 1 ? '' : 's'} with the paint material (Ctrl+Z undoes it)`);
    } catch (error) {
      status(error instanceof Error ? error.message : String(error), true);
    }
    return;
  }
  painting = engine.stroke_begin(x, y, pressure(event));
  if (!painting && tool === 'clone' && !engine.has_clone_source()) { status('Ctrl+click the mesh to set a clone source first', true); return; }
  const activeKind = layers().find((l) => l.id === engine!.active_layer())?.kind;
  if (!painting && engine.is_instance_copy(engine.active_layer()) && engine.quick_mask_mode() !== 1) status('This layer is an instance: paint its source layer, in the texture set it was instanced from', true);
  else if (!painting && (activeKind === 'fill' || activeKind === 'filter' || activeKind === 'folder')) status(`A ${activeKind} is painted through its mask: choose a mask in the layer properties first.`, true);
});
canvas.addEventListener('pointermove', (event) => {
  if (!engine) return;
  if (nav) {
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    [lastX, lastY] = [event.clientX, event.clientY];
    if (nav === 'orbit') engine.orbit(dx, dy); else engine.pan(dx, dy);
    return;
  }
  if (warpDrag >= 0) {
    const w = activeWarp();
    const [x, y] = local(event);
    const q = w ? engine.projection_plane_at(x, y, w.axis) : [];
    if (w && q.length === 2) {
      const grid = w.grid.slice();
      grid[warpDrag * 2] = q[0];
      grid[warpDrag * 2 + 1] = q[1];
      setWarp(w.id, grid);
    }
    return;
  }
  if (pathDrag >= 0 && tool === 'path') {
    const [x, y] = local(event);
    const p = pathPointAt(x, y);
    if (p && pathDrag < pathPoints.length) pathPoints[pathDrag] = p;
    return;
  }
  if (painting) {
    for (const sample of event.getCoalescedEvents?.() ?? [event]) {
      const [x, y] = local(sample);
      engine.stroke_to(x, y, pressure(sample));
    }
  } else {
    const [x, y] = local(event);
    engine.hover(x, y);
  }
});
const endPointer = () => {
  if (pathDrag >= 0) status(`Path: ${pathPoints.length} points; Enter strokes it`);
  if (warpDrag >= 0) status('Warp grid point moved');
  pathDrag = -1;
  warpDrag = -1;
  if (painting) { engine?.stroke_end(); emitPython('stroke_end', { layer: engine?.active_layer() }); }
  painting = false;
  nav = undefined;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { if (!painting) engine?.clear_hover(); });
canvas.addEventListener('wheel', (event) => { event.preventDefault(); engine?.zoom(event.deltaY); }, { passive: false });

window.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  if (!engine || target.closest?.('textarea, .cv-scrim') || target.tagName === 'INPUT' && !['range', 'checkbox'].includes((target as HTMLInputElement).type)) return;
  const key = event.key.toLowerCase();
  if (tool === 'path' && pathPoints.length && (key === 'enter' || key === 'backspace' || key === 'escape')) {
    event.preventDefault();
    if (key === 'enter') runPathStroke();
    else if (key === 'backspace') pathPoints.pop();
    else pathPoints.length = 0;
    if (!pathPoints.length) clearOverlay(pathOverlay);
  }
});

for (const id of ['b-size', 'b-hardness', 'b-flow', 'b-opacity', 'b-spacing']) $(id).addEventListener('input', () => { setOutput(id); syncBrush(); });
for (const id of ['b-cull', 'b-psize', 'b-pflow']) $(id).addEventListener('change', syncBrush);
for (const id of ['c-rough', 'c-metal', 'c-height', 'c-extra', 'c-extra2', 'c-extra3']) $(id).addEventListener('input', () => { setOutput(id); syncChannels(); });
for (const id of ['c-color', 'c-use-color', 'c-use-rough', 'c-use-metal', 'c-use-height', 'c-use-extra', 'c-use-extra2', 'c-use-extra3']) $(id).addEventListener('input', syncChannels);
for (const slot of [2, 3]) {
  $(`ts-user${slot}`).addEventListener('change', () => {
    if (!engine) return;
    const on = checked(`ts-user${slot}`);
    try {
      setUserChannel(engine.active_texture_set(), slot, on);
      status(on ? `This texture set now has a ${userName(engine.active_texture_set(), slot)} channel: paint it from the paint material, fill it from fill layers, and it exports as its own map` : `User channel ${slot} off for this texture set`);
    } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
  });
  $(`ts-user${slot}-name`).addEventListener('change', () => {
    if (!engine) return;
    const index = engine.active_texture_set();
    try { setUserChannel(index, slot, engine.user_channels(index).includes(slot), $<HTMLInputElement>(`ts-user${slot}-name`).value.trim()); status(`User channel ${slot} renamed ${userName(index, slot)}`); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
  });
}
$('ts-extra').addEventListener('change', () => {
  if (!engine) return;
  try {
    const role = setExtraChannel(engine.active_texture_set(), sel('ts-extra'));
    status(role === 'off' ? 'Extra channel off for this texture set' : `This texture set now has a ${extraLabel()} channel: paint it with its checkbox in the paint material, fill it from fill layers, and it exports as its own map`);
  } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('ts-extra-name').addEventListener('change', () => {
  if (!engine) return;
  try { setExtraChannel(engine.active_texture_set(), 'user', $<HTMLInputElement>('ts-extra-name').value.trim()); status(`User channel renamed ${extraLabel()}`); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
for (const id of ['m-rough', 'm-metal']) $(id).addEventListener('input', () => { setOutput(id); syncBase(); });
$('m-color').addEventListener('input', syncBase);
for (const id of ['d-exposure', 'd-normal', 'd-env-rot', 'd-env-blur']) $(id).addEventListener('input', () => { setOutput(id); syncView(); });
$('d-env-bg').addEventListener('change', syncView);
$('m-reproject').addEventListener('change', syncView);
$('d-view').addEventListener('change', syncView);

function syncPath(): void {
  setOutput('d-path-bounces');
  try {
    engine?.set_path_trace(checked('d-path'), num('d-path-bounces'), Number(sel('d-path-max')));
    engine?.set_path_denoise(checked('d-path-denoise'));
    engine?.set_path_lens(num('d-path-aperture'), num('d-path-focus'));
    engine?.set_path_scatter(num('d-path-scatter'));
  } catch (error) {
    $<HTMLInputElement>('d-path').checked = false;
    status(error instanceof Error ? error.message : String(error), true);
  }
}

let pathText = '';
function showPathState(): void {
  if (!engine) return;
  const state = JSON.parse(engine.path_trace_json()) as { on: boolean; bounces: number; samples: number; max_samples: number };
  if (!state.on && checked('d-path')) $<HTMLInputElement>('d-path').checked = false;
  const text = state.on ? `${state.samples} of ${state.max_samples} samples, ${state.bounces} bounce${state.bounces === 1 ? '' : 's'}${state.samples >= state.max_samples ? ', converged' : ''}` : 'Raster viewport';
  if (text === pathText) return;
  pathText = text;
  $('d-path-state').textContent = text;
}

$('d-path').addEventListener('change', syncPath);
$('d-path-bounces').addEventListener('input', syncPath);
$('d-path-max').addEventListener('change', syncPath);
$('d-path-denoise').addEventListener('change', () => engine?.set_path_denoise(checked('d-path-denoise')));
for (const id of ['d-path-aperture', 'd-path-focus']) $(id).addEventListener('input', () => { setOutput(id); engine?.set_path_lens(num('d-path-aperture'), num('d-path-focus')); });
$('d-path-scatter').addEventListener('input', () => { setOutput('d-path-scatter'); engine?.set_path_scatter(num('d-path-scatter')); });
$('d-render').addEventListener('click', () => {
  if (!checked('d-path')) { status('Turn on path tracing first, then render', true); return; }
  exclusive('render', () => renderPath(num('d-render-w'), num('d-render-h'), Number(sel('d-render-samples')))).then((r) => status(`Render written to ${r.folder} as ${r.file}`), (error) => status(error instanceof Error ? error.message : String(error), true));
});
for (const k of POST_FIELDS) $(`p-${k}`).addEventListener('input', () => { setOutput(`p-${k}`); syncView(); });
function resetPost(): void {
  for (const k of POST_FIELDS) {
    const input = $<HTMLInputElement>(`p-${k}`);
    input.value = input.defaultValue;
    setOutput(`p-${k}`);
  }
  syncView();
}
$('p-reset').addEventListener('click', resetPost);
$('d-env').addEventListener('change', () => { try { useEnvironment(sel('d-env')); } catch (error) { status(error instanceof Error ? error.message : String(error), true); } });
const envInput = $<HTMLInputElement>('env-file');
$('d-env-load').addEventListener('click', () => envInput.click());
envInput.addEventListener('change', async () => {
  const file = envInput.files?.[0];
  envInput.value = '';
  if (!file) return;
  if (!engine) { status('The GPU engine is still starting; load the environment again in a moment', true); return; }
  try {
    const size = await loadEnvironment(file.name, await file.arrayBuffer());
    status(`Environment ${file.name} (${size.width} by ${size.height}) lights the model; rotate and blur it in Display`);
  } catch (error) {
    status(`Could not load ${file.name}: ${error instanceof Error ? error.message : String(error)}`, true);
  }
});
$('l-opacity').addEventListener('input', () => { setOutput('l-opacity'); updateActiveLayer({ opacity: num('l-opacity') }); });
$('l-blend').addEventListener('change', () => updateActiveLayer({ blend: $<HTMLSelectElement>('l-blend').value }));

$('tool-paint').addEventListener('click', () => setTool('paint'));
$('tool-erase').addEventListener('click', () => setTool('erase'));
$('tool-polyfill').addEventListener('click', () => setTool('polyfill'));
$('tool-clone').addEventListener('click', () => setTool('clone'));
$('tool-path').addEventListener('click', () => setTool('path'));
$('view-2d').addEventListener('click', () => { if (!engine) return; try { setView2d(!engine.view_2d()); } catch (error) { status(error instanceof Error ? error.message : String(error), true); } });

let pathBusy = false;

function runPathStroke(): void {
  if (pathBusy) return;
  pathBusy = true;
  strokePath().then((landed) => {
    pathPoints.length = 0;
    clearOverlay(pathOverlay);
    status(`Path stroked through ${landed} samples (Ctrl+Z undoes it)`);
  }, (error) => status(error instanceof Error ? error.message : String(error), true)).finally(() => { pathBusy = false; });
}
$('p-stroke').addEventListener('click', runPathStroke);
$('p-clear').addEventListener('click', () => { pathPoints.length = 0; clearOverlay(pathOverlay); status('Path cleared'); });
function tileOf(name: string): number | undefined {
  const m = /(?:^|[._\- ])(1\d{3})(?=[._\- ]|$)/.exec(name.replace(/\.[^.]+$/, ''));
  return m ? Number(m[1]) : undefined;
}

async function fillTileImages(files: { name: string; file: File }[]): Promise<{ tiles: Record<string, string>; skipped: string[] }> {
  const e = requireEngine();
  const layer = layers().find((l) => l.id === e.active_layer());
  if (!layer || layer.kind !== 'fill') throw new Error('Select a fill layer first');
  const tiles: Record<string, string> = {};
  const skipped: string[] = [];
  for (const { name, file } of files) {
    const udim = tileOf(name);
    if (udim === undefined) { skipped.push(`${name}: no UDIM number in the name`); continue; }
    const { w, h, data } = await imageRgba(file, false);
    try {
      tiles[String(udim)] = `${name} -> ${e.set_fill_image_tile(layer.id, udim, w, h, data)}`;
    } catch (error) {
      skipped.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (!Object.keys(tiles).length) throw new Error(`No tile image applied. ${skipped.join('; ')}`);
  const option = $<HTMLSelectElement>('f-pattern').querySelector<HTMLOptionElement>('option[value="image"]')!;
  option.disabled = false;
  $<HTMLSelectElement>('f-pattern').value = 'image';
  $<HTMLSelectElement>('f-proj').value = 'tile_match';
  $<HTMLInputElement>('f-imgcolor').checked = true;
  syncFill();
  refreshLayers();
  return { tiles, skipped };
}

$('f-tiles-load').addEventListener('click', () => $<HTMLInputElement>('tiles-file').click());
$('tiles-file').addEventListener('change', () => {
  const input = $<HTMLInputElement>('tiles-file');
  const files = Array.from(input.files ?? []).map((file) => ({ name: file.name, file }));
  input.value = '';
  if (!files.length) return;
  fillTileImages(files).then(({ tiles, skipped }) => status(`Tile images: ${Object.keys(tiles).sort().join(', ')}${skipped.length ? `; skipped ${skipped.length}` : ''}`, skipped.length > 0),
    (error) => status(error instanceof Error ? error.message : String(error), true));
});

$('f-warp-edit').addEventListener('change', () => {
  if (checked('f-warp-edit') && !activeWarp()) status('Select a fill layer with Warp projection to edit its grid', true);
  else if (checked('f-warp-edit')) status('Warp: drag the grid points on the model');
});
$('f-warp-reset').addEventListener('click', () => {
  const layer = layers().find((l) => l.id === engine?.active_layer());
  if (!engine || layer?.kind !== 'fill') { status('Select a fill layer first', true); return; }
  setWarp(layer.id, WARP_REST);
  status('Warp grid reset');
});

let warpShown = false;

function drawPathOverlay(): void {
  if (engine && !pathPoints.length) {
    const shown = drawWarpOverlay();
    if (warpShown && !shown) clearOverlay(pathOverlay);
    warpShown = shown;
  }
  if (!engine || !pathPoints.length) return;
  const e = engine;
  const ratio = pathOverlay.getBoundingClientRect().width ? pathOverlay.getBoundingClientRect().width / canvas.getBoundingClientRect().width : 1;
  const toOverlay = (p: Vec3): [number, number] | undefined => {
    const s = pathToScreen(e, p);
    return s.length === 2 ? [s[0] * ratio, s[1] * ratio] : undefined;
  };
  const closed = checked('p-closed') && pathPoints.length > 2;
  drawPath(pathOverlay, pathSamples(pathPoints, closed, checked('p-smooth'), 16).map(toOverlay), pathPoints.map(toOverlay));
}

function useImage(target: 'alpha' | 'stencil' | 'fill' | 'mask', w: number, h: number, data: Uint8Array, label: string, imageColor = true): void {
  const e = requireEngine();
  if (target === 'mask') {
    e.mask_from_image(e.active_layer(), w, h, data);
    e.set_paint_target(true);
    refreshLayers();
    status(`Mask loaded from ${label}: white shows the layer, mapped over the UV layout`);
    return;
  }
  if (target === 'fill') {
    const id = e.active_layer();
    if (layers().find((l) => l.id === id)?.kind !== 'fill') throw new Error('Select a fill layer first');
    e.set_fill_image(id, w, h, data);
    const option = $<HTMLSelectElement>('f-pattern').querySelector<HTMLOptionElement>('option[value="image"]')!;
    option.disabled = false;
    $<HTMLSelectElement>('f-pattern').value = 'image';
    $<HTMLInputElement>('f-imgcolor').checked = imageColor;
    syncFill();
    status(`Fill image ${label} loaded`);
    return;
  }
  if (target === 'alpha') {
    e.set_alpha(w, h, data);
    brushAlpha = new ImageData(new Uint8ClampedArray(data), w, h);
    const option = $<HTMLSelectElement>('b-tip').querySelector<HTMLOptionElement>('option[value="image"]')!;
    option.disabled = false;
    $<HTMLSelectElement>('b-tip').value = 'image';
    status(`Brush alpha ${label} loaded`);
  } else {
    e.set_stencil(w, h, data);
    const on = $<HTMLInputElement>('s-on');
    on.disabled = false;
    on.checked = true;
    status(`Stencil ${label} loaded and enabled`);
  }
  syncBrush();
}

function useText(target: 'alpha' | 'stencil' | 'fill', text = $<HTMLInputElement>('t-text').value, font = sel('t-font'), bold = checked('t-bold')): { width: number; height: number } {
  const image = textImage(text, font, bold, target);
  useImage(target, image.w, image.h, image.data, `text "${text.trim().slice(0, 24)}" in ${fontLabel(font)}`, false);
  return { width: image.w, height: image.h };
}

for (const target of ['alpha', 'stencil', 'fill'] as const) {
  $(`t-${target}`).addEventListener('click', () => { try { useText(target); } catch (error) { status(error instanceof Error ? error.message : String(error), true); } });
}
const fontInput = $<HTMLInputElement>('font-file');
$('t-font-load').addEventListener('click', () => fontInput.click());
fontInput.addEventListener('change', async () => {
  const file = fontInput.files?.[0];
  fontInput.value = '';
  if (!file) return;
  try {
    const family = await loadFont(file);
    const select = $<HTMLSelectElement>('t-font');
    if (!select.querySelector(`option[value="${CSS.escape(family)}"]`)) select.add(new Option(file.name, family));
    select.value = family;
    status(`Font ${file.name} loaded`);
  } catch (error) {
    status(`Could not load ${file.name}: ${error instanceof Error ? error.message : String(error)}`, true);
  }
});

function downloadBlob(blob: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 4000);
}

async function exportMesh(name = meshName.replace(/\.[^.]+$/, ''), ngons = checked('x-ngons'), subdivide = Number(sel('x-subdiv')), displacement = num('x-disp')): Promise<string> {
  const e = requireEngine();
  let heights = new Uint8Array();
  let size = 0;
  if (subdivide > 0 || displacement > 0) {
    const original = e.active_texture_set();
    const raw: [Uint8Array, number][] = [];
    try {
      for (const set of textureSets()) {
        if (!e.select_texture_set(set.index)) throw new Error(setRefusal(e, 'Finish the stroke before exporting'));
        raw.push([await e.export_channel(3) as Uint8Array, e.texture_size()]);
      }
    } finally {
      e.select_texture_set(original);
    }
    size = Math.max(...raw.map(([, s]) => s));
    const parts = raw.map(([p, s]) => {
      if (s === size) return p;
      const out = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) {
        const sy = Math.min(s - 1, Math.floor((y * s) / size));
        for (let x = 0; x < size; x++) {
          const sx = Math.min(s - 1, Math.floor((x * s) / size));
          out.set(p.subarray((sy * s + sx) * 4, (sy * s + sx) * 4 + 4), (y * size + x) * 4);
        }
      }
      return out;
    });
    heights = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { heights.set(p, at); at += p.length; }
  }
  const obj = e.mesh_obj_with(ngons, subdivide, displacement, size, heights);
  if (await api.alive()) return api.saveMesh(name, obj);
  downloadBlob(new Blob([obj], { type: 'text/plain' }), `${name}.obj`);
  return 'your downloads';
}

async function exportMask(id: number, name: string): Promise<string> {
  const e = requireEngine();
  const size = e.texture_size();
  const blob = await pngOf(await (e.export_layer_mask(id) as Promise<Uint8Array>), size);
  if (await api.alive()) return api.saveMaps(name, new Map([[`mask_${id}.png`, blob]]));
  downloadBlob(blob, `${name}_mask_${id}.png`);
  return 'your downloads';
}

function mergeDown(id: number): number {
  const merged = requireEngine().merge_down(id);
  if (!merged) throw new Error('Nothing was merged');
  refreshLayers();
  return merged;
}

function flattenFolder(id: number): number {
  const flat = requireEngine().flatten_folder(id);
  if (!flat) throw new Error('Nothing was flattened');
  refreshLayers();
  return flat;
}

async function exportLayer(id: number, name: string): Promise<string> {
  const e = requireEngine();
  const size = e.texture_size();
  const maps = new Map<string, Blob>();
  for (const [channel, label] of ['basecolor', 'roughness', 'metallic', 'height'].entries()) {
    maps.set(`layer_${id}_${label}.png`, await encodePng(await (e.export_layer(id, channel) as Promise<Uint8Array>), size, size, true));
  }
  if (await api.alive()) return api.saveMaps(name, maps);
  for (const [file, blob] of maps) downloadBlob(blob, `${name}_${file}`);
  return 'your downloads';
}

const externalEdits = new Map<number, { name: string; mtime: number; timer: number }>();

async function decodePng(blob: Blob): Promise<{ w: number; h: number; rgba: Uint8Array }> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = surface.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  return { w: bitmap.width, h: bitmap.height, rgba: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
}

function applyExternal(e: Engine, fillId: number, w: number, h: number, rgba: Uint8Array): void {
  const mask = new Uint8Array(rgba.length);
  for (let k = 0; k < rgba.length; k += 4) { const a = rgba[k + 3]; mask[k] = a; mask[k + 1] = a; mask[k + 2] = a; mask[k + 3] = 255; }
  e.set_fill_image(fillId, w, h, rgba);
  e.mask_from_image(fillId, w, h, mask);
}

function stopExternalEdits(): void {
  for (const watch of externalEdits.values()) window.clearInterval(watch.timer);
  externalEdits.clear();
}

async function editExternally(): Promise<string> {
  const e = requireEngine();
  if (!(await api.alive())) throw new Error('Editing in another app needs the FormSurface service; start it with ./formsurface');
  const source = layers().find((l) => l.id === e.active_layer());
  if (!source || source.kind === 'folder' || source.kind === 'filter') throw new Error('Select a paint or fill layer to edit in another app');
  const size = e.texture_size();
  const pixels = await (e.export_layer(source.id, 0) as Promise<Uint8Array>);
  const name = `${slug(meshName.replace(/\.[^.]+$/, ''))}_${slug(source.name)}_${source.id}`.slice(0, 80);
  const sent = await fetch(`/api/external/${encodeURIComponent(name)}`, { method: 'POST', body: await encodePng(pixels, size, size, true) });
  const reply = await sent.json() as { path?: string; mtime?: number; opened?: string; detail?: string };
  if (!sent.ok) throw new Error(reply.detail || 'The service could not save the image');
  $('layer-add-fill').click();
  const fillId = e.active_layer();
  useImage('fill', size, size, pixels, `${source.name} (external)`);
  applyExternal(e, fillId, size, size, pixels);
  const fill = layers().find((l) => l.id === fillId);
  if (fill) e.update_layer(JSON.stringify({ ...fill, name: `${source.name} (external)` }));
  e.update_layer(JSON.stringify({ ...source, visible: false }));
  refreshLayers();
  const watch = { name, mtime: reply.mtime ?? 0, timer: 0 };
  const onSet = e.active_texture_set();
  watch.timer = window.setInterval(async () => {
    if (!engine || !layers().some((l) => l.id === fillId)) {
      if (engine && engine.active_texture_set() !== onSet) return;
      window.clearInterval(watch.timer);
      externalEdits.delete(fillId);
      return;
    }
    try {
      const s = await fetch(`/api/external/${encodeURIComponent(name)}`);
      if (!s.ok) return;
      const { mtime } = await s.json() as { mtime: number };
      if (mtime === watch.mtime) return;
      watch.mtime = mtime;
      const img = await decodePng(await (await fetch(`/api/external/${encodeURIComponent(name)}/image`)).blob());
      if (!layers().some((l) => l.id === fillId)) { watch.mtime = 0; return; }
      applyExternal(engine, fillId, img.w, img.h, img.rgba);
      refreshLayers();
      status(`Updated ${source.name} (external) from the saved file`);
    } catch { return; }
  }, 1500);
  externalEdits.set(fillId, watch);
  return `${reply.path} is open in ${reply.opened}; save it there and the new fill layer above ${source.name} updates (the original is hidden, not changed)`;
}

canvas.addEventListener('fs-edit-external', () => {
  exclusive('export', editExternally).then((text) => status(text), (error) => status(error instanceof Error ? error.message : String(error), true));
});

$('l-merge').addEventListener('click', () => {
  if (!engine) return;
  if (!window.confirm('Merge down replaces the active layer and the one below with one paint layer (fill settings and masks are baked in). This cannot be undone. Merge?')) return;
  try { mergeDown(engine.active_layer()); status('Merged into one paint layer'); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('l-flatten-folder').addEventListener('click', () => {
  if (!engine) return;
  if (!window.confirm('Flatten folder turns the folder and its layers into one paint layer that keeps the folder opacity and mask. This cannot be undone. Flatten?')) return;
  try { flattenFolder(engine.active_layer()); status('Folder flattened into one paint layer'); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('l-export').addEventListener('click', () => {
  if (!engine) return;
  const id = engine.active_layer();
  exclusive('export', () => exportLayer(id, meshName.replace(/\.[^.]+$/, ''))).then((where) => status(`Layer written to ${where}`), (error) => status(error instanceof Error ? error.message : String(error), true));
});
$('b-clone-src').addEventListener('change', () => {
  try { engine?.set_clone_layer(Number(sel('b-clone-src'))); status(Number(sel('b-clone-src')) ? 'Clone copies only the chosen layer' : 'Clone copies everything visible'); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('d-2d-channel').addEventListener('change', () => engine?.set_view_2d_channel(Number(sel('d-2d-channel'))));

function flattenStack(name = 'Flattened'): number {
  const id = requireEngine().flatten_stack(name);
  if (!id) throw new Error('Finish the stroke first');
  refreshLayers();
  return id;
}

$('x-mesh').addEventListener('click', () => {
  exclusive('export', () => exportMesh()).then((where) => status(`Mesh written to ${where}`), (error) => status(error instanceof Error ? error.message : String(error), true));
});
$('l-mask-export').addEventListener('click', () => {
  if (!engine) return;
  const id = engine.active_layer();
  exclusive('export', () => exportMask(id, meshName.replace(/\.[^.]+$/, ''))).then((where) => status(`Mask written to ${where}`), (error) => status(error instanceof Error ? error.message : String(error), true));
});
$('l-flatten').addEventListener('click', () => {
  if (!window.confirm('Flatten replaces every layer of this texture set with one paint layer. Fill, filter and generator settings are lost and this cannot be undone. Flatten?')) return;
  try { flattenStack(); status('Flattened into one paint layer'); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});

const QUICK_STATUS = [
  'Quick mask off: painting is not limited',
  'Quick mask edit: strokes and fills mark where paint may land (red is protected); the eraser protects',
  'Quick mask on: paint only lands outside the red areas; press T to edit it',
];

function setQuickMask(mode: number): number {
  const e = requireEngine();
  if (!e.set_quick_mask(mode)) throw new Error('Finish the stroke first');
  $<HTMLSelectElement>('qm-mode').value = String(e.quick_mask_mode());
  status(QUICK_STATUS[e.quick_mask_mode()]);
  return e.quick_mask_mode();
}

$('qm-mode').addEventListener('change', () => { try { setQuickMask(Number(sel('qm-mode'))); } catch (error) { status(error instanceof Error ? error.message : String(error), true); } });
$('qm-clear').addEventListener('click', () => { engine?.quick_mask_fill(false); status('Quick mask cleared: everything is protected until you paint it'); });
$('qm-all').addEventListener('click', () => { engine?.quick_mask_fill(true); status('Quick mask allows painting everywhere'); });
$('qm-invert').addEventListener('click', () => { engine?.quick_mask_invert(); status('Quick mask inverted'); });
$('tool-mirror').addEventListener('click', () => {
  $<HTMLSelectElement>('b-sym').value = mirror ? 'off' : 'mirror';
  syncBrush();
});
for (const id of ['b-angle', 'b-density', 'b-lazy', 'b-jsize', 'b-jangle', 'b-jpos', 'b-jflow', 'b-radial', 's-scale', 's-angle', 's-x', 's-y']) $(id).addEventListener('input', () => { setOutput(id); syncBrush(); });
for (const id of ['b-align', 'b-space', 'b-tip', 'b-sym', 'b-axis', 'b-follow', 's-on']) $(id).addEventListener('change', syncBrush);
type BuiltinSpace = 'srgb' | 'linear' | 'raw';
type ColorSpace = BuiltinSpace | `ocio:${string}`;
type ImageTarget = 'alpha' | 'stencil' | 'fill' | 'mask';
const COLOR_SPACES: BuiltinSpace[] = ['srgb', 'linear', 'raw'];
const SPACE_LABEL: Record<BuiltinSpace, string> = { srgb: 'sRGB', linear: 'Linear', raw: 'Raw data' };

interface Resource {
  name: string;
  target: ImageTarget | 'environment';
  layer: number;
  space: ColorSpace;
  w: number;
  h: number;
  rgba?: Uint8Array;
  converted?: Uint8Array;
  envRgb?: Float32Array;
}

const resources: Resource[] = [];

function spaceLabel(space: ColorSpace): string {
  return space.startsWith('ocio:') ? `OCIO ${space.slice(5)}` : SPACE_LABEL[space as BuiltinSpace];
}

async function ocioConvert(src: string, rgb: Float32Array, dst = ''): Promise<Float32Array> {
  const config = sel('d-ocio');
  if (!config) throw new Error('Choose an OCIO config in the Display panel first');
  const response = await fetch(`/api/ocio/${encodeURIComponent(config)}/convert?${new URLSearchParams({ src, dst })}`, { method: 'POST', body: rgb.buffer as ArrayBuffer });
  if (!response.ok) throw new Error((await response.json()).detail ?? `OpenColorIO could not convert from ${src}`);
  return new Float32Array(await response.arrayBuffer());
}

async function ocioConvertResource(r: Resource): Promise<void> {
  const src = r.space.slice(5);
  if (r.target === 'environment') {
    const image = environments.get(r.name);
    if (!image) throw new Error(`${r.name} is not loaded`);
    r.envRgb = await ocioConvert(src, image.rgb, ocioWorkingSpace());
    return;
  }
  const rgba = r.rgba!;
  const rgb = new Float32Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) { rgb[j] = rgba[i] / 255; rgb[j + 1] = rgba[i + 1] / 255; rgb[j + 2] = rgba[i + 2] / 255; }
  const lin = await ocioConvert(src, rgb);
  const out = new Uint8Array(rgba.length);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(255 * Math.pow(Math.min(Math.max(lin[j + c], 0), 1), 1 / 2.2));
    out[i + 3] = rgba[i + 3];
  }
  r.converted = out;
}

function convertRgba(r: Resource): Uint8Array {
  if (r.space.startsWith('ocio:') && r.converted) return r.converted;
  const out = new Uint8Array(r.rgba!);
  const color = r.target === 'fill';
  const table = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    if (color && r.space === 'linear') table[v] = Math.round(255 * Math.pow(v / 255, 1 / 2.2));
    else if (!color && r.space === 'srgb') table[v] = Math.round(255 * Math.pow(v / 255, 2.2));
    else table[v] = v;
  }
  for (let i = 0; i < out.length; i += 4) {
    out[i] = table[out[i]];
    out[i + 1] = table[out[i + 1]];
    out[i + 2] = table[out[i + 2]];
    if (!color) {
      const l = (out[i] * 0.2126 + out[i + 1] * 0.7152 + out[i + 2] * 0.0722) * (out[i + 3] / 255);
      out[i] = out[i + 1] = out[i + 2] = Math.round(l);
      out[i + 3] = 255;
    }
  }
  return out;
}

const TO_AP1 = [0.6130974293, 0.3395231366, 0.0473794527, 0.0701937228, 0.9163538814, 0.0134523986, 0.0206155926, 0.1095697731, 0.8698146343];

function toWorking(rgb: Float32Array): Float32Array {
  if (sel('d-working') !== 'acescg') return rgb;
  const m = TO_AP1;
  const out = new Float32Array(rgb.length);
  for (let i = 0; i < rgb.length; i += 3) {
    const [r, g, b] = [rgb[i], rgb[i + 1], rgb[i + 2]];
    out[i] = m[0] * r + m[1] * g + m[2] * b;
    out[i + 1] = m[3] * r + m[4] * g + m[5] * b;
    out[i + 2] = m[6] * r + m[7] * g + m[8] * b;
  }
  return out;
}

function environmentRgb(name: string, rgb: Float32Array): Float32Array {
  const r = resources.find((x) => x.target === 'environment' && x.name === name);
  if (r && r.space.startsWith('ocio:') && r.envRgb) return r.envRgb;
  if (!r || r.space !== 'srgb') return toWorking(rgb);
  return toWorking(rgb.map((v) => Math.pow(Math.max(v, 0), 2.2)));
}

function ocioWorkingSpace(): string {
  if (sel('d-working') !== 'acescg') return '';
  const name = ocioInfo?.color_spaces.find((s) => s === 'ACEScg' || s.toLowerCase().includes('acescg'));
  if (!name) throw new Error(`${ocioInfo?.name ?? 'This config'} has no ACEScg color space for the ACEScg working space`);
  return name;
}

async function setWorkingSpace(space: string): Promise<string> {
  const e = requireEngine();
  const result = e.set_working_space(space);
  for (const r of resources) {
    if (r.target === 'environment' && r.space.startsWith('ocio:')) await ocioConvertResource(r);
  }
  if (sel('d-env')) useEnvironment(sel('d-env'));
  if (sel('d-ocio')) await applyOcio();
  refreshLayers();
  return result;
}

$('d-working').addEventListener('change', () => {
  setWorkingSpace(sel('d-working')).then((s) => status(`Working space is now ${s === 'acescg' ? 'ACEScg' : 'linear Rec.709'}; painted layers were converted and undo history cleared`), (error) => status(error instanceof Error ? error.message : String(error), true));
});

function addResource(next: Resource): Resource {
  const at = resources.findIndex((r) => r.name === next.name && r.target === next.target);
  if (at >= 0) resources.splice(at, 1, next); else resources.push(next);
  renderResources();
  return next;
}

function applyResource(r: Resource): void {
  const e = requireEngine();
  if (r.target === 'environment') {
    if (sel('d-env') === r.name) useEnvironment(r.name);
    return;
  }
  const data = convertRgba(r);
  if (r.target === 'fill') e.set_fill_image(r.layer, r.w, r.h, data);
  else if (r.target === 'mask') e.mask_from_image(r.layer, r.w, r.h, data);
  else if (r.target === 'alpha') { e.set_alpha(r.w, r.h, data); brushAlpha = new ImageData(new Uint8ClampedArray(data), r.w, r.h); }
  else e.set_stencil(r.w, r.h, data);
  refreshLayers();
}

async function setResourceSpace(key: string | number, space: string): Promise<Resource> {
  const ocioSpace = space.startsWith('ocio:');
  if (!ocioSpace && !COLOR_SPACES.includes(space as BuiltinSpace)) throw new Error(`color_space is one of ${COLOR_SPACES.join(', ')}, or ocio: followed by a color space of the active OCIO config`);
  if (ocioSpace && !ocioInfo?.color_spaces.includes(space.slice(5))) throw new Error(ocioInfo ? `${space.slice(5)} is not in ${ocioInfo.name}` : 'Choose an OCIO config in the Display panel first');
  const asIndex = typeof key === 'number' ? key : /^\d+$/.test(key) ? Number(key) : -1;
  const named = asIndex >= 0 ? [] : resources.filter((x) => x.name === key);
  if (named.length > 1) throw new Error(`${key} is loaded ${named.length} times (${named.map((x) => `${resources.indexOf(x)} as ${x.target}`).join(', ')}); pass its index`);
  const r = asIndex >= 0 ? resources[asIndex] : named[0];
  if (!r) throw new Error(`No resource ${key}. Resources: ${resources.map((x, i) => `${i} ${x.name} (${x.target})`).join(', ') || 'none loaded'}`);
  if (ocioSpace && r.target !== 'fill' && r.target !== 'environment') throw new Error('OCIO color spaces apply to fill images and environments; masks, alphas and stencils are data');
  const next = space as ColorSpace;
  if (ocioSpace) {
    const probe = { ...r, space: next };
    await ocioConvertResource(probe);
    r.converted = probe.converted;
    r.envRgb = probe.envRgb;
  }
  r.space = next;
  applyResource(r);
  renderResources();
  return r;
}

function resourceList(): Record<string, unknown>[] {
  return resources.map((r, index) => ({ index, name: r.name, target: r.target, layer: r.layer || undefined, color_space: r.space, size: [r.w, r.h] }));
}

function renderResources(): void {
  const list = $('res-list');
  list.replaceChildren(...resources.map((r, index) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.gridTemplateColumns = 'minmax(0,1fr) 112px';
    const label = document.createElement('span');
    label.textContent = `${r.name} · ${r.target}`;
    label.title = label.textContent;
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    label.style.whiteSpace = 'nowrap';
    const select = document.createElement('select');
    select.setAttribute('aria-label', `Color space of ${r.name}`);
    for (const s of COLOR_SPACES) select.add(new Option(SPACE_LABEL[s], s));
    if (ocioInfo && (r.target === 'fill' || r.target === 'environment')) for (const s of ocioInfo.color_spaces) select.add(new Option(`OCIO ${s}`, `ocio:${s}`));
    if (r.space.startsWith('ocio:') && ![...select.options].some((o) => o.value === r.space)) select.add(new Option(spaceLabel(r.space), r.space));
    select.value = r.space;
    select.addEventListener('change', () => {
      setResourceSpace(index, select.value).then(() => status(`${r.name} is now read as ${spaceLabel(r.space)}`), (error) => { select.value = r.space; status(error instanceof Error ? error.message : String(error), true); });
    });
    row.append(label, select);
    return row;
  }));
  $('res-empty').style.display = resources.length ? 'none' : '';
}

function importImage(target: ImageTarget, name: string, w: number, h: number, rgba: Uint8Array, space?: string): Resource {
  const e = requireEngine();
  const chosen = (space ?? (target === 'fill' ? 'srgb' : 'raw')) as BuiltinSpace;
  if (!COLOR_SPACES.includes(chosen)) throw new Error(`color_space is one of ${COLOR_SPACES.join(', ')} when loading; set an OCIO color space afterwards with the resource color space`);
  const r: Resource = { name, target, layer: target === 'fill' || target === 'mask' ? e.active_layer() : 0, space: chosen, w, h, rgba };
  useImage(target, w, h, convertRgba(r), name);
  return addResource(r);
}

const imageInput = $<HTMLInputElement>('image-file');
let imageTarget: ImageTarget = 'alpha';
$('b-alpha-load').addEventListener('click', () => { imageTarget = 'alpha'; imageInput.click(); });
$('s-load').addEventListener('click', () => { imageTarget = 'stencil'; imageInput.click(); });
imageInput.addEventListener('change', async () => {
  const file = imageInput.files?.[0];
  imageInput.value = '';
  if (!file || !engine) return;
  try {
    const { w, h, data } = await imageRgba(file, false);
    importImage(imageTarget, file.name, w, h, data);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});
$('undo').addEventListener('click', () => engine?.undo());
$('redo').addEventListener('click', () => engine?.redo());
$('frame').addEventListener('click', () => engine?.frame_mesh());
$('layer-add').addEventListener('click', () => {
  if (!engine) return;
  engine.add_layer(`Layer ${layers().length + 1}`);
  refreshLayers();
});
$('layer-add-fill').addEventListener('click', () => {
  if (!engine) return;
  engine.add_fill_layer(`Fill ${layers().length + 1}`);
  refreshLayers();
});
$('l-mask').addEventListener('change', () => {
  if (!engine) return;
  const id = engine.active_layer();
  const choice = sel('l-mask');
  if (choice === 'none') engine.set_mask(id, false);
  else if (choice === 'white' || choice === 'black') engine.fill_mask(id, choice === 'white');
  if (choice !== 'none') engine.set_paint_target(true);
  refreshLayers();
});
$('l-target').addEventListener('change', () => { engine?.set_paint_target(sel('l-target') === 'mask'); });
for (const id of ['f-gyaw', 'f-gpitch']) $(id).addEventListener('input', () => { setOutput(id); syncFill(); });
for (const [id] of FILL_FIELDS) $(id).addEventListener(id.startsWith('f-use') || id === 'f-imgcolor' || $(id).tagName === 'SELECT' ? 'change' : 'input', () => { setOutput(id); syncFill(); });
$('f-color').addEventListener('input', syncFill);
for (const [id] of FILTER_FIELDS) $(id).addEventListener('input', () => { setOutput(id); syncFilter(); });
$('x-invert').addEventListener('change', syncFilter);
$('layer-add-folder').addEventListener('click', () => {
  if (!engine) return;
  engine.add_folder(`Folder ${layers().filter((l) => l.kind === 'folder').length + 1}`);
  refreshLayers();
});
$('l-parent').addEventListener('change', () => {
  if (!engine) return;
  if (!engine.set_parent(engine.active_layer(), Number(sel('l-parent')))) status('A folder cannot go inside itself or its own subfolders.', true);
  refreshLayers();
});
$('layer-add-filter').addEventListener('click', () => {
  if (!engine) return;
  engine.add_filter_layer(`Filter ${layers().length + 1}`);
  refreshLayers();
});
let library: SmartMaterial[] = [...BUILT_IN_MATERIALS];

function fillOption(select: HTMLSelectElement, names: string[]): void {
  const existing = [...select.options].map((o) => o.value);
  for (const name of names) {
    if (existing.includes(name)) continue;
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    select.appendChild(option);
  }
}

async function refreshLibrary(): Promise<void> {
  const saved = await savedMaterials();
  library = [...BUILT_IN_MATERIALS, ...saved.filter((m) => !BUILT_IN_MATERIALS.some((b) => b.name === m.name))];
  fillOption($<HTMLSelectElement>('sm-list'), library.map((m) => m.name));
  refreshAssets();
}

const assets = new AssetBrowser($('ab-grid'), (item) => {
  if (item.kind === 'material') $<HTMLSelectElement>('sm-list').value = item.name;
  else $<HTMLSelectElement>('sm-mask').value = item.name;
  status(`${item.kind === 'material' ? 'Intelligent material' : 'Intelligent mask'} ${item.name} selected: Apply uses it, Share saves it to a file`);
});

function refreshAssets(): void {
  assets.setItems([
    ...library.map((m) => ({ kind: 'material' as const, name: m.name, thumbnail: m.thumbnail, builtIn: !!m.builtIn })),
    ...Object.keys(smartMasks).map((name) => ({ kind: 'mask' as const, name, thumbnail: MASK_THUMBS[name], builtIn: !!SMART_MASKS[name] })),
  ]);
}

async function viewportThumb(size = 96): Promise<string | undefined> {
  if (!engine) return undefined;
  try {
    const bitmap = await createImageBitmap(await viewportPng());
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(size, size);
    canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
    return await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  } catch {
    return undefined;
  }
}

interface SharedAsset { format: string; version: number; kind: AssetKind; name: string; layers?: SmartMaterial['layers']; settings?: Record<string, unknown>; thumbnail?: string }

function shareAsset(item: AssetItem): SharedAsset {
  const base = { format: 'formsurface-smart-asset', version: 1, kind: item.kind, name: item.name, thumbnail: item.thumbnail };
  if (item.kind === 'material') {
    const material = library.find((m) => m.name === item.name);
    if (!material) throw new Error(`No intelligent material ${item.name}`);
    return { ...base, layers: material.layers };
  }
  const settings = smartMasks[item.name];
  if (!settings) throw new Error(`No intelligent mask ${item.name}`);
  return { ...base, settings };
}

async function importAsset(text: string): Promise<string> {
  const data = JSON.parse(text) as SharedAsset;
  if (data?.format !== 'formsurface-smart-asset' || (data.kind !== 'material' && data.kind !== 'mask') || typeof data.name !== 'string') throw new Error('Not a FormSurface intelligent asset file');
  if (data.kind === 'material') {
    if (!Array.isArray(data.layers) || !data.layers.length) throw new Error(`${data.name}: an intelligent material needs layers`);
    await saveMaterial({ name: data.name, layers: data.layers, thumbnail: data.thumbnail });
    await refreshLibrary();
  } else {
    if (!data.settings || typeof data.settings !== 'object') throw new Error(`${data.name}: an intelligent mask needs settings`);
    if (SMART_MASKS[data.name]) throw new Error(`${data.name} is a built-in intelligent mask name`);
    await saveMask(data.name, data.settings, data.thumbnail);
    await refreshMasks(data.name);
  }
  return data.name;
}

$('ab-search').addEventListener('input', () => assets.filter($<HTMLInputElement>('ab-search').value, sel('ab-kind') as AssetKind | 'all'));
$('ab-kind').addEventListener('change', () => assets.filter($<HTMLInputElement>('ab-search').value, sel('ab-kind') as AssetKind | 'all'));
$('ab-apply').addEventListener('click', () => {
  const item = assets.selection;
  if (!item) { status('Pick an intelligent material or mask in the grid first', true); return; }
  try {
    if (item.kind === 'material') { const ids = applySmartMaterial(item.name); status(`Applied ${item.name}: ${ids.length} layers in a folder of that name${engine?.is_baked() ? '' : '. Bake mesh maps for its generators to take effect'}`); }
    else if (engine) { const r = applySmartMask(engine.active_layer(), item.name); status(`Applied intelligent mask ${item.name} as ${r.applied_as}`); }
  } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('ab-export').addEventListener('click', () => {
  const item = assets.selection;
  if (!item) { status('Pick an intelligent material or mask in the grid first', true); return; }
  try {
    const shared = shareAsset({ ...item, thumbnail: item.thumbnail });
    downloadBlob(new Blob([JSON.stringify(shared, null, 2)], { type: 'application/json' }), `${slug(item.name)}.fsasset.json`);
    status(`${item.name} saved as ${slug(item.name)}.fsasset.json; Import it in another FormSurface workspace`);
  } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('ab-import').addEventListener('click', () => $<HTMLInputElement>('ab-file').click());
$('ab-file').addEventListener('change', async () => {
  const input = $<HTMLInputElement>('ab-file');
  const files = Array.from(input.files ?? []);
  input.value = '';
  const done: string[] = [];
  for (const file of files) {
    try { done.push(await importAsset(await file.text())); } catch (error) { status(`${file.name}: ${error instanceof Error ? error.message : String(error)}`, true); return; }
  }
  if (done.length) status(`Imported ${done.join(', ')} into the workspace library`);
});
fillOption($<HTMLSelectElement>('sm-mask'), Object.keys(SMART_MASKS));
let savedTemplates: Template[] = [];
function addTemplateOption(template: Template): void {
  const list = $<HTMLSelectElement>('x-template');
  if ([...list.options].some((o) => o.value === template.name)) return;
  list.add(new Option(TEMPLATES.includes(template) ? template.label : `${template.label} (saved)`, template.name));
}
for (const template of TEMPLATES) addTemplateOption(template);
async function refreshTemplates(select?: string): Promise<void> {
  savedTemplates = await loadTemplates();
  for (const template of savedTemplates) addTemplateOption(template);
  if (select) { $<HTMLSelectElement>('x-template').value = select; describeTemplate(); }
}
const templateEditor = new TemplateEditor($('te-maps'));
$('te-add').addEventListener('click', () => { try { templateEditor.addMap(); } catch (error) { status(error instanceof Error ? error.message : String(error), true); } });
$('te-load').addEventListener('click', () => {
  const template = allTemplates().find((t) => t.name === sel('x-template'));
  if (!template || !template.maps.length) { status('Pick a packed template (not separate PBR maps) to start from', true); return; }
  templateEditor.load(template);
  $<HTMLInputElement>('te-name').value = TEMPLATES.includes(template) ? `${template.name}_custom` : template.name;
});
$('te-save').addEventListener('click', async () => {
  try {
    const name = $<HTMLInputElement>('te-name').value.trim();
    const template = { name, label: name, maps: validateMaps(templateEditor.maps()) };
    if (TEMPLATES.some((t) => t.name === name)) throw new Error(`${name} is a built-in template; choose another name`);
    const file = await saveTemplate(template);
    await refreshTemplates(name);
    status(`Template ${name} saved to ${file}`);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});
void refreshTemplates();
function syncDepths(): void {
  const format = sel('x-format') as Format;
  const allowed = FORMAT_DEPTHS[format] ?? [8];
  const depth = $<HTMLSelectElement>('x-depth');
  for (const option of depth.options) option.disabled = !allowed.includes(Number(option.value));
  if (!allowed.includes(Number(depth.value))) depth.value = String(allowed[allowed.length > 1 && allowed.includes(16) ? allowed.indexOf(16) : 0]);
  const transparent = $<HTMLSelectElement>('x-pad').querySelector<HTMLOptionElement>('option[value="transparent"]')!;
  transparent.disabled = !FORMAT_ALPHA[format];
  if (transparent.disabled && sel('x-pad') === 'transparent') $<HTMLSelectElement>('x-pad').value = 'infinite';
  $<HTMLInputElement>('x-pad-width').disabled = sel('x-pad') === 'infinite';
}
$('x-format').addEventListener('change', syncDepths);
$('x-pad').addEventListener('change', syncDepths);
$('x-pad-width').addEventListener('input', () => setOutput('x-pad-width'));
$('x-disp').addEventListener('input', () => setOutput('x-disp'));
syncDepths();
function describeTemplate(): void {
  const template = allTemplates().find((t) => t.name === sel('x-template'));
  $('x-maps').textContent = !template ? '' : template.maps.length
    ? `Writes ${template.maps.map((m) => m.suffix).join(', ')} per texture set; AO is white until baked.`
    : 'Writes basecolor, roughness, metallic, height and normal per texture set, plus every baked map.';
}
$('x-template').addEventListener('change', describeTemplate);
describeTemplate();
void refreshLibrary();

function applySmartMaterial(name: string): number[] {
  const e = requireEngine();
  const material = library.find((m) => m.name === name);
  if (!material) throw new Error(`No intelligent material named ${name}`);
  e.add_folder(material.name);
  const ids: number[] = [];
  for (const layer of material.layers) {
    const id = layer.kind === 'filter' ? e.add_filter_layer(layer.name) : e.add_fill_layer(layer.name);
    const current = JSON.parse(layer.kind === 'filter' ? e.filter_settings(id) : e.fill_settings(id)) as Record<string, unknown>;
    const merged = JSON.stringify({ ...current, ...layer.settings });
    if (layer.kind === 'filter') e.set_filter(id, merged); else e.set_fill(id, merged);
    if (layer.mask) e.fill_mask(id, layer.mask === 'white');
    const info = layers().find((l) => l.id === id);
    if (info && (layer.opacity !== undefined || layer.blend)) e.update_layer(JSON.stringify({ ...info, opacity: layer.opacity ?? info.opacity, blend: layer.blend ?? info.blend }));
    ids.push(id);
  }
  refreshLayers();
  return ids;
}

function captureSmartMaterial(name: string): SmartMaterial {
  const e = requireEngine();
  const captured = layers().filter((l) => l.kind === 'fill' || l.kind === 'filter').map((l) => ({
    kind: l.kind as 'fill' | 'filter',
    name: l.name,
    settings: JSON.parse(l.kind === 'filter' ? e.filter_settings(l.id) : e.fill_settings(l.id)) as Record<string, unknown>,
    opacity: l.opacity,
    blend: l.blend,
  }));
  if (!captured.length) throw new Error('Add fill or filter layers before saving an intelligent material');
  return { name, layers: captured };
}

let smartMasks: Record<string, Record<string, unknown>> = { ...SMART_MASKS };

async function refreshMasks(select?: string): Promise<void> {
  smartMasks = { ...SMART_MASKS, ...(await savedMasks()) };
  const list = $<HTMLSelectElement>('sm-mask');
  for (const name of Object.keys(smartMasks)) if (![...list.options].some((o) => o.value === name)) list.add(new Option(SMART_MASKS[name] ? name : `${name} (saved)`, name));
  if (select) list.value = select;
  refreshAssets();
}

function applySmartMask(id: number, name: string): Record<string, unknown> {
  const e = requireEngine();
  const preset = smartMasks[name];
  if (!preset) throw new Error(`No intelligent mask named ${name}. Intelligent masks: ${Object.keys(smartMasks).join(', ')}`);
  const raw = e.fill_settings(id);
  if (!raw) {
    maskFromSettings(id, preset);
    return { applied_as: 'layer mask', ...preset };
  }
  e.set_fill(id, JSON.stringify({ ...JSON.parse(raw), ...preset }));
  refreshLayers();
  return { applied_as: 'fill generator', ...(JSON.parse(e.fill_settings(id)) as Record<string, unknown>) };
}

function captureSmartMask(id: number): Record<string, unknown> {
  const e = requireEngine();
  const fill = e.fill_settings(id);
  const sources = [fill, e.mask_generator_settings(id)].filter((s) => s).map((s) => generatorPart(JSON.parse(s) as Record<string, unknown>));
  const found = sources.find((s) => s.generator && s.generator !== 'none');
  if (!found) throw new Error('Give the layer a generator (fill layer) or a generator mask (Mask from) first; that setup is what an intelligent mask saves');
  return found;
}

async function saveSmartMask(id: number, name: string): Promise<Record<string, unknown>> {
  const settings = captureSmartMask(id);
  if (SMART_MASKS[name]) throw new Error(`${name} is a built-in intelligent mask; choose another name`);
  const file = await saveMask(name, settings, await viewportThumb());
  await refreshMasks(name);
  return { file, settings };
}

$('sm-apply').addEventListener('click', () => {
  try { const ids = applySmartMaterial(sel('sm-list')); status(`Applied ${sel('sm-list')}: ${ids.length} layers in a folder of that name${engine?.is_baked() ? '' : '. Bake mesh maps for its generators to take effect'}`); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('sm-save').addEventListener('click', async () => {
  try {
    const name = $<HTMLInputElement>('sm-name').value.trim();
    if (!name) throw new Error('Name the intelligent material first');
    await saveMaterial({ ...captureSmartMaterial(name), thumbnail: await viewportThumb() });
    await refreshLibrary();
    status(`Saved intelligent material ${name}`);
  } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('sm-mask-apply').addEventListener('click', () => {
  try { if (engine) { const r = applySmartMask(engine.active_layer(), sel('sm-mask')); status(`Applied intelligent mask ${sel('sm-mask')} as ${r.applied_as}`); } } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('sm-mask-save').addEventListener('click', async () => {
  try {
    if (!engine) return;
    const name = $<HTMLInputElement>('sm-mask-name').value.trim();
    if (!name) throw new Error('Name the intelligent mask first');
    await saveSmartMask(engine.active_layer(), name);
    status(`Saved intelligent mask ${name}; it applies to any layer from the list`);
  } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
void refreshMasks();

let highMesh: FlatMesh | undefined;
let baking = false;

function setHigh(next: FlatMesh, name: string): string {
  const info = requireEngine().set_high_mesh(next.positions, next.normals, next.indices, next.parts);
  highMesh = next;
  $('k-high-state').textContent = `High-poly ${name}: ${info}`;
  return info;
}

const highMaps = new Map<number, BakeResult>();
const HIGH_SOURCES: Record<number, keyof BakeResult> = { 100: 'ao', 101: 'height', 102: 'opacity', 103: 'bent' };

function bakedPixels(setIndex: number, code: number, size: number, max: number): Pixels | undefined {
  const baked = highMaps.get(setIndex);
  const key = HIGH_SOURCES[code];
  if (!baked || !key) return undefined;
  const src = baked[key] as Uint8Array;
  const from = baked.size;
  const out = emptyPixels(max, size * size * 4);
  const k = max / 255;
  for (let y = 0; y < size; y++) {
    const sy = Math.min(from - 1, Math.floor(((y + 0.5) * from) / size));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(from - 1, Math.floor(((x + 0.5) * from) / size));
      const i = (sy * from + sx) * 4;
      const o = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) out[o + c] = max === 1 ? src[i + c] / 255 : Math.round(src[i + c] * k);
    }
  }
  return out;
}

function bakeInWorker(job: BakeJob): Promise<BakeResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./engine/bake-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data); else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => { worker.terminate(); reject(new Error(event.message || 'The bake worker failed to start')); };
    worker.postMessage(job);
  });
}

async function cageOffsets(e: Engine, sets: TextureSetInfo[]): Promise<Map<number, Float32Array>> {
  const out = new Map<number, Float32Array>();
  const slot = Number(sel('k-offset'));
  if (!slot) return out;
  const original = e.active_texture_set();
  try {
    for (const set of sets) {
      if (!e.user_channels(set.index).includes(slot)) continue;
      if (!e.select_texture_set(set.index)) throw new Error(setRefusal(e, 'Finish the stroke before baking'));
      const source = e.texture_size();
      const pixels = await e.export_channel(slot + 11) as Uint8Array;
      const size = (e.texture_set_mesh(set.index) as [Float32Array, Float32Array, Float32Array, Uint32Array, number])[4];
      const map = new Float32Array(size * size);
      for (let y = 0; y < size; y++) {
        const sy = Math.min(source - 1, Math.floor(((y + 0.5) / size) * source));
        for (let x = 0; x < size; x++) {
          const sx = Math.min(source - 1, Math.floor(((x + 0.5) / size) * source));
          map[y * size + x] = pixels[(sy * source + sx) * 4] / 255;
        }
      }
      out.set(set.index, map);
    }
  } finally {
    e.select_texture_set(original);
  }
  return out;
}

async function bakeHigh(): Promise<string> {
  const e = requireEngine();
  if (!highMesh) throw new Error('Load a high-poly mesh first');
  if (baking) throw new Error('A high-poly bake is already running');
  baking = true;
  const button = $<HTMLButtonElement>('k-bake-high');
  button.disabled = true;
  const generation = meshGeneration;
  const sets = textureSets();
  let hits = 0;
  let texels = 0;
  let matchNote = '';
  const started = performance.now();
  try {
    if (checked('k-match') && mesh) matchNote = `; ${e.set_match_names(mesh.parts, JSON.stringify(mesh.partNames), JSON.stringify(highMesh.partNames))}`;
    else e.clear_match_names();
    const offsets = await cageOffsets(e, sets);
    for (const set of sets) {
      const [positions, normals, uvs, indices, size] = e.texture_set_mesh(set.index) as [Float32Array, Float32Array, Float32Array, Uint32Array, number];
      $('k-high-state').textContent = `Baking ${set.name} in the background (${sets.indexOf(set) + 1} of ${sets.length}); you can keep working`;
      const high = { positions: highMesh.positions.slice(), normals: highMesh.normals.slice(), indices: highMesh.indices.slice(), parts: highMesh.parts.slice() };
      const keys = e.texture_set_match_keys(set.index) as Uint32Array[];
      const result = await bakeInWorker({ low: [positions, normals, uvs, indices], high, size, front: num('k-front'), rear: num('k-rear'), lowKeys: keys[0] ?? new Uint32Array(), highKeys: keys[1] ?? new Uint32Array(), aoRays: num('k-ao-rays'), cage: e.texture_set_cage(set.index), offset: offsets.get(set.index) ?? new Float32Array() });
      if (generation !== meshGeneration || engine !== e) throw new Error('The mesh changed during the bake; bake again');
      e.apply_high_bake(set.index, result.size, result.normal, result.id);
      highMaps.set(set.index, result);
      hits += result.hits;
      texels += result.texels;
    }
  } finally {
    baking = false;
    button.disabled = false;
    refreshLayers();
  }
  const text = `${hits} of ${texels} texels hit the high-poly mesh across ${sets.length} texture set${sets.length === 1 ? '' : 's'} in ${((performance.now() - started) / 1000).toFixed(1)} s, baked in a worker${e.has_cage() ? ' through the custom cage' : ''}${matchNote}`;
  $('k-high-state').textContent = `Baked normal, ID, height, opacity${num('k-ao-rays') ? ', AO and bent normal' : ''}: ${text}`;
  return text;
}
for (const id of ['k-front', 'k-rear', 'k-ao-rays', 'k-rays']) $(id).addEventListener('input', () => setOutput(id));
const highInput = $<HTMLInputElement>('high-file');
$('k-high-load').addEventListener('click', () => highInput.click());
highInput.addEventListener('change', async () => {
  const file = highInput.files?.[0];
  highInput.value = '';
  if (!file || !engine) return;
  try { setHigh(await loadHighPoly(file.name, await file.arrayBuffer()), file.name); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
function setCage(next: FlatMesh, name: string): string {
  const info = requireEngine().set_cage(next.positions, next.indices);
  $('k-cage-state').textContent = `Cage ${name}: ${info}`;
  return info;
}
function clearCage(): void {
  engine?.clear_cage();
  $('k-cage-state').textContent = 'Distance cage';
}
const cageInput = $<HTMLInputElement>('cage-file');
$('k-cage-load').addEventListener('click', () => cageInput.click());
cageInput.addEventListener('change', async () => {
  const file = cageInput.files?.[0];
  cageInput.value = '';
  if (!file || !engine) return;
  try { status(setCage(await loadMeshFile(file), file.name)); } catch (error) { status(error instanceof Error ? error.message : String(error), true); }
});
$('k-cage-clear').addEventListener('click', clearCage);
$('k-high-sample').addEventListener('click', () => {
  if (!engine) return;
  void askDiscard().then((go) => {
    if (!go) return;
    applyMesh(sampleMesh('sphere'), 'sphere');
    setHigh(sampleHighPoly(), 'bumpy sphere (two parts)');
    status('Low-poly sphere loaded with a bumpy two-part high-poly sphere; press Bake maps from high-poly');
  });
});
$('k-bake-high').addEventListener('click', () => {
  exclusive('bake', bakeHigh, true).then((text) => status(text), (error) => status(error instanceof Error ? error.message : String(error), true));
});
const TRACE_ROWS = 8;

async function bakeTraced(e: Engine, directions: number, rays: number): Promise<number> {
  const started = performance.now();
  const button = $<HTMLButtonElement>('k-bake');
  button.disabled = true;
  try {
    e.bake_traced_begin(directions, rays);
    let progress = 0;
    while (progress < 1) {
      progress = e.bake_traced_step(TRACE_ROWS);
      $('k-state').textContent = `Ray tracing AO and thickness: ${Math.round(progress * 100)}%`;
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  } finally {
    button.disabled = false;
  }
  bakeState();
  return (performance.now() - started) / 1000;
}

$('k-bake').addEventListener('click', () => {
  if (!engine) return;
  const e = engine;
  if (sel('k-method') === 'traced') {
    exclusive('bake', () => {
      status('Ray tracing ambient occlusion and thickness on the GPU, a band at a time');
      return bakeTraced(e, Number(sel('k-dirs')), Number(sel('k-rays')));
    }).then(
      (seconds) => status(`Mesh maps baked; AO and thickness ray traced in ${seconds.toFixed(1)} s`),
      (error) => status(error instanceof Error ? error.message : String(error), true),
    );
    return;
  }
  try {
    refuseWhileBusy();
    status('Baking mesh maps on the GPU');
    e.bake_maps(Number(sel('k-dirs')));
    bakeState();
    status('Mesh maps baked');
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});
$('f-image-load').addEventListener('click', () => { imageTarget = 'fill'; imageInput.click(); });
$('layer-delete').addEventListener('click', () => {
  if (!engine) return;
  const id = engine.active_layer();
  if (!engine.remove_layer(id)) status(removeRefusal(id), true);
  refreshLayers();
});

const sampleMenu = $('sample-menu');
$('sample-toggle').addEventListener('click', () => {
  sampleMenu.hidden = !sampleMenu.hidden;
  $('sample-toggle').setAttribute('aria-expanded', String(!sampleMenu.hidden));
});
sampleMenu.addEventListener('click', (event) => {
  const kind = (event.target as HTMLElement).dataset.sample;
  if (!kind) return;
  sampleMenu.hidden = true;
  $('sample-toggle').setAttribute('aria-expanded', 'false');
  void askDiscard().then((go) => {
    if (!go) return;
    applyMesh(sampleMesh(kind), kind);
    if (kind === 'pair') setHigh(sampleHighPoly('pair'), 'two bumpy spheres (left_high, right_high)');
  });
});
document.addEventListener('pointerdown', (event) => {
  if (!sampleMenu.hidden && !(event.target as HTMLElement).closest('.menu')) sampleMenu.hidden = true;
});

const fileInput = $<HTMLInputElement>('mesh-file');
$('open-mesh').addEventListener('click', () => { void askDiscard().then((go) => { if (go) fileInput.click(); }); });
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;
  await openMeshFile(file);
});

$('tex-size').addEventListener('change', () => {
  const select = $<HTMLSelectElement>('tex-size');
  const next = select.value;
  select.value = texSize;
  if (busy) { status(BUSY_TEXT[busy], true); return; }
  const blank = !changed() && !currentProject;
  const apply = (): void => {
    select.value = next;
    status('Texture size changed: the texture sets were rebuilt and their layers cleared.');
    void boot().then(() => { if (blank) markSaved(); });
  };
  if (blank) { apply(); return; }
  const d = new Dialog('Change Texture Size');
  d.body.appendChild(el('<div class="fs-form"><p>Changing the texture size restarts the GPU engine and clears every layer in every texture set. The cleared layers cannot be recovered.</p></div>'));
  d.action('Cancel', () => d.close(), false);
  d.action('Change Size', () => { d.close(); apply(); }, true);
  d.open();
});

const CHANNELS = ['basecolor', 'roughness', 'metallic', 'height', 'normal', 'ambient_occlusion', 'curvature', 'thickness', 'position', 'world_normal', 'id', 'normal_baked'];

async function pngOf(bytes: Uint8Array, size: number): Promise<Blob> {
  const surface = new OffscreenCanvas(size, size);
  const context = surface.getContext('2d')!;
  context.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), size, size), 0, 0);
  return surface.convertToBlob({ type: 'image/png' });
}

async function channelPixels(e: Engine, channel: number, max: number): Promise<Pixels> {
  if (max === 255) return await e.export_channel(channel) as Uint8Array;
  const raw = await e.export_channel_wide(channel) as Uint8Array;
  return max === 65535 ? halfToUnit16(raw) : halfToFloat(raw);
}

interface ExportChoice {
  format: Format;
  depth: number;
  padding: Padding;
  size: number;
  merge: boolean;
  uv: number;
  names: string;
}

const EXPORT_SIZES = [0, 128, 256, 512, 1024, 2048, 4096, 8192];

function exportChoice(format = sel('x-format'), depth = Number(sel('x-depth')), mode = sel('x-pad'), width = num('x-pad-width'), color = hex('x-pad-color'), size = Number(sel('x-size')), merge = checked('x-merge'), uv = Number(sel('x-uv')), names = $<HTMLInputElement>('x-names').value): ExportChoice {
  const checked = checkFormat(format, depth);
  const nameTemplate = checkNameTemplate(names);
  if (uv !== 0 && uv !== 1) throw new Error('uv_channel is 0 (the painted layout) or 1 (the second UV channel)');
  if (uv === 1 && !engine?.has_uv1()) throw new Error('This mesh has no second UV channel; load a glTF, FBX or Collada mesh with one (TEXCOORD_1), or export on UV0');
  if (!EXPORT_SIZES.includes(size)) throw new Error('size is 0 (each texture set\'s own) or 128, 256, 512, 1024, 2048, 4096 or 8192');
  const limit = engine?.max_texture_size() ?? 8192;
  if (size > limit) throw new Error(`This GPU's largest texture is ${limit} px, so ${size} px maps cannot be exported here`);
  if (!PADDING_MODES.includes(mode as PaddingMode)) throw new Error(`padding is one of ${PADDING_MODES.join(', ')}`);
  if (mode === 'transparent' && !FORMAT_ALPHA[checked]) throw new Error(`${checked.toUpperCase()} has no alpha channel, so transparent padding cannot be written; choose infinite, color or diffusion`);
  const gamma = color.map((v) => Math.pow(v, 1 / 2.2)) as [number, number, number];
  return { format: checked, depth, padding: { mode: mode as PaddingMode, width: Math.max(0, Math.min(256, Math.round(width))), color: gamma }, size, merge, uv, names: nameTemplate };
}

function allTemplates(): Template[] {
  return [...TEMPLATES, ...savedTemplates.filter((t) => !TEMPLATES.some((b) => b.name === t.name))];
}

async function renderMaps(templateName = sel('x-template'), custom?: MapSpec[], choice: ExportChoice = exportChoice()): Promise<Map<string, Blob>> {
  const { format, depth, padding } = choice;
  const max = sampleMax(format, depth);
  const maps = new Map<string, Blob>();
  if (!engine) return maps;
  const e = engine;
  const template = custom ? { name: 'custom', label: 'Custom', maps: custom } : allTemplates().find((t) => t.name === templateName);
  if (!template) throw new Error(`Unknown export template ${templateName}. Templates: ${allTemplates().map((t) => t.name).join(', ')}`);
  let size = e.texture_size();
  const sets = textureSets();
  const original = e.active_texture_set();
  const encode = async (name: string, px: Pixels, alpha: boolean, linearize: boolean, src: Int32Array) => {
    const transparent = applyPadding(px, size, src, padding, max);
    if (linearize && px instanceof Float32Array) gammaToLinear(px);
    if (maps.has(`${name}.${format}`)) throw new Error(`Two maps would both be named ${name}.${format}; add $textureSet (or $udim) to the file name template`);
    maps.set(`${name}.${format}`, await encodeImage(format, px, size, size, alpha || transparent, depth));
  };
  const merged = new Map<string, { px: Pixels; cover: Uint8Array; alpha: boolean; linearize: boolean; size: number }>();
  let cover: Uint8Array = new Uint8Array(0);
  let move: (px: Pixels) => Pixels = (px) => px;
  const write = async (name: string, painted: Pixels, alpha: boolean, linearize: boolean, src: Int32Array) => {
    const px = move(painted);
    if (!choice.merge || sets.length < 2) { await encode(name, px, alpha, linearize, src); return; }
    const into = merged.get(name);
    if (!into) { merged.set(name, { px: px.slice(), cover: cover.slice(), alpha, linearize, size }); return; }
    if (into.size !== size) throw new Error('Merging texture sets needs every set at the same size; choose an export size or match the set sizes');
    for (let i = 0; i < cover.length; i++) {
      if (!cover[i]) continue;
      into.cover[i] = 1;
      for (let k = 0; k < 4; k++) into.px[i * 4 + k] = px[i * 4 + k];
    }
  };
  try {
    for (const set of sets) {
      e.export_size_end();
      if (!e.select_texture_set(set.index)) throw new Error(setRefusal(e, 'Finish the stroke before exporting'));
      if (choice.size && choice.size !== e.texture_size()) {
        document.body.inert = true;
        e.export_size_begin(choice.size);
      }
      size = e.texture_size();
      const prefix = sets.length > 1 && !choice.merge ? `${set.material.replace(/[^A-Za-z0-9_-]/g, '_')}_` : '';
      const suffix = set.tiled ? `.${set.udim}` : '';
      const named = (map: string) => choice.names
        ? fileName(choice.names, { mesh: meshName, textureSet: choice.merge ? 'merged' : set.material, map, udim: set.udim, tiled: set.tiled, size })
        : `${prefix}${map}${suffix}`;
      const [, , uvs, indices] = e.texture_set_mesh(set.index) as [Float32Array, Float32Array, Float32Array, Uint32Array, number];
      const uv1 = choice.uv === 1 ? e.uv1() : undefined;
      cover = uvMask(uv1 ?? uvs, indices, size);
      const layoutCover = cover, layoutSize = size;
      move = uv1 ? (px) => transferToUv1(px, layoutSize, uvs, uv1, indices, max, layoutCover) : (px) => px;
      const src = nearestSource(cover, size, padding.mode === 'infinite' ? Infinity : padding.width);
      if (template.maps.length) {
        const channels = new Map<number, Pixels>();
        for (const c of sourcesOf(template.maps)) {
          if (c >= 100) {
            const baked = bakedPixels(set.index, c, size, max);
            if (baked) channels.set(c, baked);
            continue;
          }
          if (c >= 5 && c < 12 && !e.is_baked()) continue;
          channels.set(c, await channelPixels(e, c, max));
        }
        for (const map of template.maps) await write(named(map.suffix), pack(map, channels, size, max), !!map.a, !!map.rgb && COLOR_SOURCES.includes(map.rgb), src);
        // Engines read an emissive color map, so a set whose extra channel is emissive also exports one (base color
        // times the emissive strength, as without a template) unless the template already places the extra channel.
        if (e.extra_channel(set.index) === 'emissive' && !template.maps.some((m) => [m.r, m.g, m.b, m.a].includes('extra'))) {
          const base = channels.get(0) ?? await channelPixels(e, 0, max);
          const extra = await channelPixels(e, 12, max);
          const glow = emptyPixels(max, base.length);
          for (let k = 0; k < base.length; k += 4) {
            const s = extra[k] / max;
            glow[k] = base[k] * s; glow[k + 1] = base[k + 1] * s; glow[k + 2] = base[k + 2] * s; glow[k + 3] = max;
          }
          const upper = /^[A-Z]/.test(template.maps[0]?.suffix ?? '');
          await write(named(upper ? 'Emissive' : 'emissive'), glow, false, true, src);
        }
        continue;
      }
      const wanted = [0, 1, 2, 3, 4, ...(e.is_baked() ? [5, 6, 7, 8, 9] : []), ...(e.is_high_baked() ? [10, 11] : [])];
      for (const i of wanted) await write(named(CHANNELS[i]), await channelPixels(e, i, max), false, i === 0, src);
      const role = e.extra_channel(set.index);
      if (role !== 'off') {
        const extra = await channelPixels(e, 12, max);
        if (role === 'emissive') {
          const base = await channelPixels(e, 0, max);
          const out = emptyPixels(max, base.length);
          for (let k = 0; k < base.length; k += 4) {
            const s = extra[k] / max;
            out[k] = base[k] * s; out[k + 1] = base[k + 1] * s; out[k + 2] = base[k + 2] * s; out[k + 3] = max;
          }
          await write(named('emissive'), out, false, true, src);
        } else {
          const label = role === 'user' ? extraNames.get(set.index) || 'user0' : `channel_${role}`;
          await write(named(label), extra, false, false, src);
        }
      }
      for (const slot of e.user_channels(set.index)) await write(named(userName(set.index, slot)), await channelPixels(e, slot + 11, max), false, false, src);
      for (const [code, label] of [[100, 'ambient_occlusion_high'], [101, 'height_high'], [102, 'opacity'], [103, 'bent_normal']] as const) {
        const baked = bakedPixels(set.index, code, size, max);
        if (baked) await write(named(label), baked, false, false, src);
      }
    }
    for (const [name, m] of merged) {
      size = m.size;
      await encode(name, m.px, m.alpha, m.linearize, nearestSource(m.cover, m.size, padding.mode === 'infinite' ? Infinity : padding.width));
    }
  } finally {
    e.export_size_end();
    document.body.inert = false;
    e.select_texture_set(original);
  }
  return maps;
}

$('export').addEventListener('click', async () => {
  try {
    const maps = await exclusive('export', () => { status('Exporting maps'); return renderMaps(); });
    const stem = meshName.replace(/\.[^.]+$/, '');
    if (await api.alive()) {
      const folder = await api.saveMaps(stem, maps);
      status(`Exported ${maps.size} maps to ${folder}`);
      emitPython('export_finished', { folder, maps: [...maps.keys()] });
      return;
    }
    for (const [channel, blob] of maps) {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${stem}_${channel}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    }
    status(`Downloaded ${maps.size} maps (service not running)`);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

async function viewportPng(maxSide = 0): Promise<Blob> {
  if (!engine) throw new Error('The GPU engine is not running');
  const [w, h] = engine.viewport_size();
  const bytes = await engine.snapshot() as Uint8Array;
  const surface = new OffscreenCanvas(w, h);
  surface.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), w, h), 0, 0);
  const scale = maxSide > 0 ? Math.min(1, maxSide / Math.max(w, h)) : 1;
  if (scale >= 1) return surface.convertToBlob({ type: 'image/png' });
  const small = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  const pen = small.getContext('2d')!;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(surface, 0, 0, small.width, small.height);
  return small.convertToBlob({ type: 'image/png' });
}

let rendering = false;

// Software present: some software GPU setups (Mesa lavapipe under Xvfb, some remote desktops) render WebGPU correctly
// but the browser never shows the canvas, so the viewport stays white. With ?present=software the editor copies each
// finished frame onto a plain 2D canvas over the viewport a few times a second, so what the engine draws is what the
// person, or a screen recorder, sees. Input still reaches the real canvas underneath.
const softPresent = $<HTMLCanvasElement>('soft-present');
async function presentSoftware(): Promise<void> {
  for (;;) {
    const started = performance.now();
    if (engine && !rendering) {
      try {
        const [w, h] = engine.viewport_size();
        // One snapshot in flight at a time: each one is a full render, which takes seconds on a software GPU, so
        // starting another before the last returns only grows the GPU queue. A snapshot in flight while a mesh loads
        // never resolves (its resources are replaced), so it is abandoned when the engine changes or after 10 s.
        const asked = engine;
        const since = performance.now();
        let watch = 0;
        const bytes = await Promise.race([asked.snapshot() as Promise<Uint8Array>, new Promise<never>((_, reject) => {
          watch = window.setInterval(() => {
            if (engine !== asked || performance.now() - since > 10000) reject(new Error(engine !== asked ? 'engine replaced' : 'snapshot timed out'));
          }, 250);
        })]).finally(() => window.clearInterval(watch));
        if (bytes.length === w * h * 4) {
          if (softPresent.width !== w || softPresent.height !== h) { softPresent.width = w; softPresent.height = h; }
          softPresent.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), w, h), 0, 0);
        }
      } catch (error) {
        // The engine was busy or restarting; the next tick tries again.
        console.warn('software present:', error instanceof Error ? error.message : String(error));
      }
    }
    await new Promise((resolve) => setTimeout(resolve, Math.max(50, 250 - (performance.now() - started))));
  }
}
if (new URLSearchParams(location.search).get('present') === 'software') { softPresent.hidden = false; void presentSoftware(); }

async function renderPath(width: number, height: number, samples: number, name = meshName.replace(/\.[^.]+$/, '')): Promise<{ folder: string; file: string; samples: number }> {
  const e = requireEngine();
  if (rendering) throw new Error('A render is already running');
  rendering = true;
  try {
    e.path_render_begin(Math.round(width), Math.round(height));
    let done = 0;
    let last = -1;
    while (done < samples && done !== last) {
      last = done;
      done = e.path_trace_run(Math.min(samples, (JSON.parse(e.path_trace_json()) as { samples: number }).samples + 2));
      await e.gpu_idle();
      status(`Rendering ${Math.round(width)} by ${Math.round(height)}: ${done} of ${samples} samples`);
    }
    const bytes = await (e.path_render_read() as Promise<Uint8Array>);
    const surface = new OffscreenCanvas(Math.round(width), Math.round(height));
    surface.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), Math.round(width), Math.round(height)), 0, 0);
    const blob = await surface.convertToBlob({ type: 'image/png' });
    const file = `render_${Math.round(width)}x${Math.round(height)}_${done}spp.png`;
    if (await api.alive()) return { folder: await api.saveMaps(name, new Map([[file, blob]])), file: exportedName(name, file), samples: done };
    downloadBlob(blob, `${name}_${file}`);
    return { folder: 'your downloads', file: `${name}_${file}`, samples: done };
  } finally {
    e.path_render_end();
    rendering = false;
  }
}

$('screenshot').addEventListener('click', async () => {
  if (!engine) return;
  try {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await viewportPng());
    link.download = `${meshName.replace(/\.[^.]+$/, '')}_viewport.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    status('Viewport screenshot saved');
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

// Project files (.fsproj): the mesh name, then per texture set its size, channel roles and whole stack (layers with
// their ids, fill, filter and generator settings, mask effects, base material) and every layer's raw pixels, so a
// document reopens exactly, layers and all. Layout: "FSPJ", a little-endian u32 header length, the header JSON, then
// the layers' pixel blocks, each gzip-compressed on its own (mostly empty layers shrink to almost nothing, and no
// more than one uncompressed layer is ever held at once).
const PROJECT_MAGIC = [70, 83, 80, 74];

async function gzip(bytes: Uint8Array, mode: 'gzip-in' | 'gzip-out'): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(mode === 'gzip-in' ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function projectBlob(): Promise<{ blob: Blob; sets: number; layers: number }> {
  const e = requireEngine();
  if (!meshName) throw new Error('Load a mesh before saving a project');
  const start = e.active_texture_set();
  const blocks: Uint8Array[] = [];
  const sets: unknown[] = [];
  let offset = 0;
  let count = 0;
  const sharedImages = new Set<number>();
  const sharedMaps = new Set<number>();
  try {
    for (const s of textureSets()) {
      if (s.index !== e.active_texture_set()) selectTextureSet(s.index);
      const document = JSON.parse(e.set_document_json()) as { layers: { id: number }[] };
      const pixels: { id: number; offset: number; length: number }[] = [];
      const fill_images: { id: number; tile: boolean; width: number; height: number; offset: number; length: number }[] = [];
      const fill_maps: { id: number; width: number; height: number; offset: number; length: number }[] = [];
      for (const layer of document.layers) {
        const packed = await gzip(await (e.read_layer_raw(layer.id) as Promise<Uint8Array>), 'gzip-in');
        pixels.push({ id: layer.id, offset, length: packed.length });
        blocks.push(packed);
        offset += packed.length;
        count++;
        for (const tile of [false, true]) {
          const [width, height] = e.fill_image_size(layer.id, tile);
          if (!width || (!tile && sharedImages.has(layer.id))) continue;
          if (!tile) sharedImages.add(layer.id);
          const image = await gzip(await (e.fill_image(layer.id, tile) as Promise<Uint8Array>), 'gzip-in');
          fill_images.push({ id: layer.id, tile, width, height, offset, length: image.length });
          blocks.push(image);
          offset += image.length;
        }
        const [mapsWidth, mapsHeight] = e.fill_maps_size(layer.id);
        if (mapsWidth && !sharedMaps.has(layer.id)) {
          sharedMaps.add(layer.id);
          const image = await gzip(await (e.fill_maps(layer.id) as Promise<Uint8Array>), 'gzip-in');
          fill_maps.push({ id: layer.id, width: mapsWidth, height: mapsHeight, offset, length: image.length });
          blocks.push(image);
          offset += image.length;
        }
      }
      sets.push({ index: s.index, name: s.name, size: s.size, extra_channel: s.extra_channel, extra_name: s.extra_name, user_channels: s.user_channels, document, pixels, fill_images, fill_maps });
    }
  } finally {
    if (e.active_texture_set() !== start) selectTextureSet(start);
  }
  const header = new TextEncoder().encode(JSON.stringify({ format: 'formsurface-project', version: VERSION, mesh: meshName, active_set: start, sets }));
  const head = new Uint8Array(8);
  head.set(PROJECT_MAGIC);
  new DataView(head.buffer).setUint32(4, header.length, true);
  return { blob: new Blob([head, header, ...(blocks as Uint8Array<ArrayBuffer>[])]), sets: sets.length, layers: count };
}

async function saveProjectFile(name: string): Promise<{ folder: string; file: string; bytes: number; sets: number; layers: number }> {
  if (!/^[A-Za-z0-9 ._-]{1,80}$/.test(name)) throw new Error('A project name uses letters, digits, space, dot, dash and underscore');
  return exclusive('save', async () => {
    // never write over another project's work; names are folded as macOS and Windows fold folder names
    const folded = (id: string) => id.toLowerCase().replace(/[. ]+$/, '');
    if (name !== currentProject?.id && name !== updatedProject && (await projects.projects()).projects.some((p) => p.saved && folded(p.id) === folded(name))) {
      throw new Error(`A saved project ${name} already exists and is not the open one; it was not replaced. Save under a new name, or open that project first`);
    }
    const at = revision;
    const { blob, sets, layers: count } = await projectBlob();
    const response = await fetch(`/api/projects/${encodeURIComponent(name)}/file`, { method: 'POST', body: blob });
    if (!response.ok) throw new Error(`FormSurface service: ${response.status} ${await response.text()}`);
    const saved = await response.json() as { folder: string; file: string };
    await afterProjectSave(name, sets, count);
    markSaved(at);
    return { ...saved, bytes: blob.size, sets, layers: count };
  });
}

async function openProjectFile(name: string): Promise<{ mesh: string; sets: number; layers: number }> {
  const response = await fetch(`/api/projects/${encodeURIComponent(name)}/file`);
  if (!response.ok) throw new Error(`No saved project ${name} (save one with File > Save project or formsurface_save_project)`);
  const data = new Uint8Array(await response.arrayBuffer());
  if (PROJECT_MAGIC.some((b, i) => data[i] !== b)) throw new Error(`${name} is not a FormSurface project file`);
  const length = new DataView(data.buffer, data.byteOffset).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(data.subarray(8, 8 + length))) as {
    mesh: string; active_set: number;
    sets: { index: number; size: number; extra_channel: string; extra_name?: string; user_channels: { slot: number; name: string }[]; document: unknown; pixels: { id: number; offset: number; length: number }[]; fill_images?: { id: number; tile: boolean; width: number; height: number; offset: number; length: number }[]; fill_maps?: { id: number; width: number; height: number; offset: number; length: number }[] }[];
  };
  const body = data.subarray(8 + length);
  const limit = requireEngine().max_texture_size();
  if (header.sets.some((set) => set.size > limit)) throw new Error(`This GPU's largest texture is ${limit} px`);
  if (!/\.[^.]+$/.test(header.mesh)) applyMesh(sampleMesh(header.mesh), header.mesh);
  else {
    const stored = await fetch(projects.meshUrl(name)).catch(() => null);
    const meshResponse = stored?.ok ? stored : await fetch(`/api/meshes/${encodeURIComponent(header.mesh)}`);
    if (!meshResponse.ok) throw new Error(`The project's mesh ${header.mesh} is not in the workspace meshes folder`);
    const file = new File([await meshResponse.arrayBuffer()], header.mesh);
    applyMesh(await loadMeshFile(file), header.mesh);
    meshSource = { name: header.mesh, file };
    if (stored?.ok) storedMeshes.add(meshKey(name, file));
  }
  const e = requireEngine();
  stopExternalEdits();
  let count = 0;
  for (const set of header.sets) {
    selectTextureSet(set.index);
    if (e.texture_set_size(set.index) !== set.size) resizeTextureSet(set.index, set.size);
    setExtraChannel(set.index, set.extra_channel, set.extra_name);
    const slots = new Map(set.user_channels.map((c) => [c.slot, c.name]));
    for (const slot of [2, 3]) setUserChannel(set.index, slot, slots.has(slot), slots.get(slot));
    e.restore_set_document(JSON.stringify(set.document));
    for (const block of set.pixels) {
      e.write_layer_raw(block.id, await gzip(body.subarray(block.offset, block.offset + block.length), 'gzip-out'));
      count++;
    }
  }
  for (const set of header.sets) {
    if (!set.fill_images?.length && !set.fill_maps?.length) continue;
    const udim = selectTextureSet(set.index).udim;
    for (const maps of set.fill_maps ?? []) e.set_fill_maps(maps.id, maps.width, maps.height, await gzip(body.subarray(maps.offset, maps.offset + maps.length), 'gzip-out'));
    for (const image of set.fill_images ?? []) {
      const rgba = await gzip(body.subarray(image.offset, image.offset + image.length), 'gzip-out');
      if (image.tile) e.set_fill_image_tile(image.id, udim, image.width, image.height, rgba);
      else e.set_fill_image(image.id, image.width, image.height, rgba);
    }
  }
  selectTextureSet(header.active_set);
  refreshLayers();
  refreshSets();
  adoptProject(name);
  markSaved();
  return { mesh: header.mesh, sets: header.sets.length, layers: count };
}

const meshKey = (id: string, file: File): string => `${id}|${file.name}|${file.size}`;

function syncHomeDocument(): void {
  home.setOpenProjects(documentOpen ? [{ id: currentProject?.id ?? '', title: currentProject?.title ?? meshName }] : []);
  showDocumentTitle();
}

function noteDocument(clean: boolean): void {
  if (quietMesh) return;
  documentOpen = true;
  currentProject = null;
  updatedProject = null;
  if (clean) savedRevision = revision;
  syncHomeDocument();
  home.documentOpened();
}

function adoptProject(id: string, title?: string): void {
  currentProject = { id, title: title || (currentProject?.id === id ? currentProject.title : id) };
  updatedProject = null;
  documentOpen = true;
  syncHomeDocument();
}

function closeDocument(): void {
  quietMesh = true;
  try { applyMesh(sampleMesh('sphere'), 'sphere'); } finally { quietMesh = false; }
  documentOpen = false;
  currentProject = null;
  updatedProject = null;
  meshSource = null;
  stopExternalEdits();
  savedRevision = revision;
  syncHomeDocument();
  home.documentClosed();
  adoptWorkspace();
}

function adoptWorkspace(): void {
  if (documentOpen || isHomeOpen() || !engine) return;
  documentOpen = true;
  syncHomeDocument();
  home.documentOpened();
}

async function openMeshFile(file: File): Promise<void> {
  try {
    status(`Reading ${file.name}`);
    applyMesh(await loadMeshFile(file), file.name);
    meshSource = { name: file.name, file };
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    status(text, true);
    if (isHomeOpen()) toast(text, 'error');
  }
}

async function openMeshFiles(files: File[]): Promise<void> {
  const accept = fileInput.accept.split(',');
  const file = files.find((f) => accept.some((suffix) => f.name.toLowerCase().endsWith(suffix)));
  if (!file) { toast(`${files[0]?.name ?? ''}: ${$('open-mesh').title}`, 'error'); return; }
  await engineReady;
  if (!engine) { toast(notice.textContent ?? '', 'error'); return; }
  if (await askDiscard()) await openMeshFile(file);
}

async function projectThumb(): Promise<Blob> {
  const e = requireEngine();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const [w, h] = e.viewport_size();
  if (!w || !h) throw new Error('The viewport has no size');
  const bytes = await e.snapshot() as Uint8Array;
  const full = new OffscreenCanvas(w, h);
  full.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength), w, h), 0, 0);
  const scale = Math.min(480 / w, 270 / h);
  const dw = w * scale;
  const dh = h * scale;
  const out = new OffscreenCanvas(480, 270);
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = `rgb(${bytes[0]}, ${bytes[1]}, ${bytes[2]})`;
  ctx.fillRect(0, 0, 480, 270);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, w, h, (480 - dw) / 2, (270 - dh) / 2, dw, dh);
  const webp = await out.convertToBlob({ type: 'image/webp', quality: 0.82 });
  return webp.type === 'image/webp' ? webp : out.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
}

async function afterProjectSave(id: string, sets: number, layers: number): Promise<void> {
  const source = meshSource && meshSource.name === meshName ? meshSource.file : null;
  if (source && !storedMeshes.has(meshKey(id, source))) {
    await projects.putMesh(id, source);
    storedMeshes.add(meshKey(id, source));
  }
  const info = await projects.putInfo(id, { mesh: meshName, sets, layers }).catch(() => null);
  adoptProject(id, info?.title);
  void projectThumb().then((image) => projects.putThumb(id, image)).then(() => home.refresh()).catch(() => undefined);
}

async function projectIdForSave(): Promise<string> {
  if (currentProject) return currentProject.id;
  const stem = safeStem(meshName.replace(/\.[^.]+$/, ''));
  return (await projects.create({ title: stem, mesh: meshName })).id;
}

async function openLibraryProject(id: string): Promise<void> {
  await engineReady;
  requireEngine();
  if (documentOpen && currentProject?.id === id) { home.leave(); return; }
  if (!(await askDiscard())) return;
  await exclusive('open', () => openProjectFile(id));
  const info = await projects.opened(id).catch(() => null);
  adoptProject(id, info?.title);
}

async function createFromTemplate(template: string, title?: string): Promise<void> {
  await engineReady;
  requireEngine();
  if (!(await askDiscard())) return;
  const made = await projects.create({ template, title });
  applyMesh(sampleMesh(made.sample), made.sample);
  if (made.sample === 'pair') setHigh(sampleHighPoly('pair'), 'two bumpy spheres (left_high, right_high)');
  adoptProject(made.id, made.title);
  await saveProjectFile(made.id);
}

canvas.addEventListener('fs-close-project', () => {
  if (!documentOpen) return;
  if (busy) { status(BUSY_TEXT[busy], true); return; }
  if (!changed()) { closeDocument(); return; }
  const d = new Dialog('Close Project');
  d.body.appendChild(el('<div class="fs-form"><p>Painting that is not saved is lost.</p></div>'));
  d.action('Cancel', () => d.close(), false);
  d.action('Close Project', () => { d.close(); closeDocument(); }, true);
  d.open();
});

$('save-project').addEventListener('click', async () => {
  try {
    if (!(await api.alive())) { status('Start the FormSurface service (./formsurface) to save projects.', true); return; }
    const saved = await saveProjectFile(await projectIdForSave());
    status(`Saved ${saved.layers} layers in ${saved.sets} texture sets to ${saved.folder}`);
  } catch (error) {
    status(error instanceof Error ? error.message : String(error), true);
  }
});

function requireEngine(): Engine {
  if (!engine) throw new Error('The GPU engine is not running in the editor');
  return engine;
}

const READS = new Set([
  'free', 'active_layer', 'active_texture_set', 'backend', 'base_json', 'camera_json', 'clear_cage', 'clear_display_lut', 'clear_environment',
  'clear_high_mesh', 'clear_hover', 'clear_match_names', 'clone_layer', 'cross_sets', 'device_lost', 'device_lost_reason', 'environment_json',
  'export_channel', 'export_channel_wide', 'export_layer', 'export_layer_mask', 'export_size_begin', 'export_size_end', 'extra_channel', 'fill_image',
  'fill_image_size', 'fill_maps', 'fill_maps_size', 'fill_settings', 'filter_settings', 'mesh_radius', 'frame', 'frame_mesh', 'gpu_idle', 'has_cage', 'has_clone_source', 'has_polygons', 'has_uv1',
  'hidden_triangles', 'hide_part', 'hide_steps', 'hover', 'id_color_at', 'is_baked', 'is_high_baked', 'is_instance_copy', 'layer_coverage_at',
  'layers_json', 'mask_effects', 'mask_generator_settings', 'max_texture_size', 'mesh_obj', 'mesh_obj_with', 'orbit', 'page_out_finish', 'page_out_set',
  'paint_target_is_mask', 'pan', 'path_render_begin', 'path_render_end', 'path_render_read', 'path_trace_json', 'path_trace_run', 'post_json',
  'projection_plane_at', 'projection_plane_to_screen', 'quick_mask_fill', 'quick_mask_invert', 'quick_mask_mode', 'read_layer_raw', 'reproject_on',
  'reset_post', 'resize', 'screen_point', 'select_layer', 'select_texture_set', 'set_alpha', 'set_brush', 'set_cage', 'set_channels', 'set_clone_layer',
  'set_clone_source', 'set_cross_sets', 'set_display_lut', 'set_document_json', 'set_environment', 'set_environment_view', 'set_high_mesh',
  'set_match_names', 'set_orbit', 'set_paint_target', 'set_path_denoise', 'set_path_lens', 'set_path_scatter', 'set_path_trace', 'set_post',
  'set_quick_mask', 'set_reproject', 'set_stencil', 'set_view', 'set_view_2d', 'set_view_2d_channel', 'set_view_transform', 'show_all_parts',
  'show_last_hidden', 'skipped_layers', 'snapshot', 'stroke_end', 'stroke_to', 'surface_point', 'texture_memory_json', 'texture_set_cage',
  'texture_set_match_keys', 'texture_set_mesh', 'texture_set_size', 'texture_sets_json', 'texture_size', 'tracing', 'user_channels', 'uv1', 'uv_at',
  'uv_tiles', 'uv_to_screen', 'view_2d', 'view_transform', 'viewport_size', 'working_space', 'zoom', 'bake_traced_step',
]);

function tracked(raw: Engine): Engine {
  return new Proxy(raw, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      const fn = value as (...args: unknown[]) => unknown;
      if (typeof key !== 'string' || READS.has(key)) return fn.bind(target);
      return (...args: unknown[]) => {
        const out = fn.apply(target, args);
        if (out !== false && out !== 0) documentChanged();
        return out;
      };
    },
  });
}

function changed(): boolean {
  return documentOpen && revision !== savedRevision;
}

function documentChanged(): void {
  revision++;
  showDocumentTitle();
}

function markSaved(at = revision): void {
  savedRevision = at;
  showDocumentTitle();
}

let windowTitle = '';
let titleSent: Promise<unknown> = Promise.resolve();

function showDocumentTitle(): void {
  const name = documentOpen ? currentProject?.title ?? meshName : '';
  const title = name ? `${changed() ? '• ' : ''}${name} · FormSurface` : 'FormSurface';
  if (title === windowTitle) return;
  windowTitle = title;
  document.title = title;
  if ('__TAURI_INTERNALS__' in window) titleSent = titleSent.then(() => import('@tauri-apps/api/core')).then((m) => m.invoke('set_window_title', { title })).catch(() => undefined);
}

function askDiscard(): Promise<boolean> {
  if (busy) {
    status(BUSY_TEXT[busy], true);
    if (isHomeOpen()) toast(BUSY_TEXT[busy], 'error');
    return Promise.resolve(false);
  }
  if (!changed()) return Promise.resolve(true);
  return discardDialog().answer;
}

// One Discard Changes dialog; `note` is a line above the warning, `close` answers Cancel.
function discardDialog(note = ''): { answer: Promise<boolean>; close: () => void } {
  const d = new Dialog('Discard Changes');
  const form = el('<div class="fs-form"><p>Painting that is not saved is lost.</p></div>');
  if (note) {
    const line = document.createElement('p');
    line.textContent = note;
    form.prepend(line);
  }
  d.body.appendChild(form);
  const answer = new Promise<boolean>((resolve) => {
    d.onClose = () => resolve(false);
    d.action('Cancel', () => d.close(), false);
    d.action('Discard Changes', () => { resolve(true); d.close(); }, true);
  });
  d.open();
  return { answer, close: () => d.close() };
}

const AGENT_ANSWER_S = { least: 5, most: 600, usual: 120 };
let agentAsking = false;

// An agent that would replace unsaved painting waits for the person's answer; Cancel or no answer refuses the call.
// A project that is not saved in the library is refused before the person is asked.
async function agentMayDiscard(name: string, within: unknown): Promise<void> {
  refuseWhileBusy();
  if (!changed()) return;
  const listed = await projects.projects().catch(() => null);
  if (!listed?.projects.some((p) => p.id === name && p.saved)) throw new Error(`No saved project ${name} (save one with File > Save project or formsurface_save_project)`);
  if (agentAsking) throw new Error('The window is already asking the person about unsaved changes');
  const raw = within === undefined || within === null ? AGENT_ANSWER_S.usual : Number(within);
  if (!Number.isFinite(raw)) throw new Error(`answer_within is a number of seconds from ${AGENT_ANSWER_S.least} to ${AGENT_ANSWER_S.most}`);
  const seconds = Math.min(AGENT_ANSWER_S.most, Math.max(AGENT_ANSWER_S.least, raw));
  agentAsking = true;
  const ask = discardDialog(`An agent asks to open ${name}.`);
  let late = false;
  const timer = setTimeout(() => { late = true; ask.close(); }, seconds * 1000);
  try {
    if (await ask.answer) return;
  } finally {
    clearTimeout(timer);
    agentAsking = false;
  }
  throw new Error(late
    ? `No answer within ${seconds} s: the document has unsaved changes and was kept. Ask the person to save or discard them, then try again`
    : 'The person kept the unsaved changes; the project was not opened');
}

type Busy = 'export' | 'bake' | 'render' | 'save' | 'open';
const BUSY_TEXT: Record<Busy, string> = {
  export: 'An export is running; wait for it to finish',
  bake: 'A bake is running; wait for it to finish',
  render: 'A render is running; wait for it to finish',
  save: 'The project is being saved; wait for it to finish',
  open: 'A project is opening; wait for it to finish',
};
const BUSY_CONTROLS = ['export', 'x-mesh', 'l-export', 'l-mask-export', 'k-bake', 'k-bake-high', 'd-render', 'save-project', 'tex-size'];
const AGENT_READS = new Set(['status', 'list_commands', 'texture_sets', 'resources', 'export_templates', 'smart_list']);
let busy: Busy | null = null;
let busyPaints = false;
let lostSeen = false;
let lostCleared = false;
let texSize = $<HTMLSelectElement>('tex-size').value;

function refuseWhileBusy(): void {
  if (busy) throw new Error(BUSY_TEXT[busy]);
}

function agentRefusal(command: string): string {
  return busy && !AGENT_READS.has(command) ? BUSY_TEXT[busy] : '';
}

function showBusy(on: boolean): void {
  for (const id of BUSY_CONTROLS) {
    const node = $(id);
    if (on) node.setAttribute('aria-busy', 'true');
    else node.removeAttribute('aria-busy');
  }
}

async function exclusive<T>(kind: Busy, run: () => Promise<T>, paints = false): Promise<T> {
  refuseWhileBusy();
  busy = kind;
  busyPaints = paints;
  showBusy(true);
  try {
    return await run();
  } finally {
    busy = null;
    busyPaints = false;
    showBusy(false);
  }
}

function engineLost(): void {
  if (lostSeen) return;
  lostSeen = true;
  lostCleared = true;
  notice.textContent = 'The GPU engine is not running';
  notice.hidden = false;
  status('GPU engine unavailable', true);
  const reason = engine?.device_lost_reason();
  if (reason) console.warn(`FormSurface: ${reason}`);
  if (currentProject) { currentProject = null; syncHomeDocument(); }
  updatedProject = null;
  if (engine && engine.backend() !== 'Gl') void boot();
}

function setControl(id: string, value: unknown, event = 'input'): void {
  if (value === undefined || value === null) return;
  const input = $<HTMLInputElement>(id);
  if (input.type === 'checkbox') input.checked = Boolean(value);
  else input.value = String(value);
  setOutput(id);
  input.dispatchEvent(new Event(event));
}

function snapshotState(): Record<string, unknown> {
  const e = requireEngine();
  return {
    mesh: meshName,
    mesh_info: $('mesh-info').textContent,
    texture_size: e.texture_size(),
    texture_sets: textureSets(),
    active_texture_set: e.active_texture_set(),
    blank_mask_layers_skipped: e.skipped_layers(),
    paint_across_sets: e.cross_sets(),
    quick_mask: ['off', 'edit', 'on'][e.quick_mask_mode()],
    uv_tiles: e.uv_tiles(),
    view: e.view_2d() ? '2d' : '3d',
    path_points: pathPoints.length,
    layers: layers(),
    active_layer: e.active_layer(),
    tool,
    brush: {
      size_px: num('b-size'), hardness: num('b-hardness'), flow: num('b-flow'), stroke_opacity: num('b-opacity'), spacing: num('b-spacing'), mirror_x: mirror, backface_culling: checked('b-cull'),
      alignment: sel('b-align'), size_space: sel('b-space'), angle: num('b-angle'), follow_path: checked('b-follow'), tip: sel('b-tip'), spray_density: num('b-density'),
      lazy_px: num('b-lazy'), jitter_size: num('b-jsize'), jitter_angle: num('b-jangle'), jitter_position: num('b-jpos'), jitter_flow: num('b-jflow'),
      symmetry: sel('b-sym'), symmetry_axis: Number(sel('b-axis')), radial_count: num('b-radial'), stencil: checked('s-on'),
    },
    paint_material: { base_color: $<HTMLInputElement>('c-color').value, roughness: num('c-rough'), metallic: num('c-metal'), height: num('c-height'), paint_color: checked('c-use-color'), paint_roughness: checked('c-use-rough'), paint_metallic: checked('c-use-metal'), paint_height: checked('c-use-height'), extra: num('c-extra'), paint_extra: checked('c-use-extra'), extra2: num('c-extra2'), paint_extra2: checked('c-use-extra2'), extra3: num('c-extra3'), paint_extra3: checked('c-use-extra3') },
    camera: JSON.parse(e.camera_json()),
    viewport: e.viewport_size(),
  };
}

async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

const patinaDeps: PatinaDeps = { engine: requireEngine, layers, refresh: refreshLayers };
const openPatina = patinaWindow(patinaDeps);
canvas.addEventListener('fs-patina', () => openPatina());
canvas.addEventListener('fs-presets', () => openPatina(true));

const agentLink = new AgentLink({
  status: () => snapshotState(),
  list_commands: () => ({
    commands: shell.commands.all().map((c) => ({ id: c.id, label: shell.commands.label(c), keys: c.keys ?? [], enabled: shell.commands.enabled(c), checked: c.checked ? c.checked() : undefined })),
  }),
  run_command: async ({ id }) => {
    const cmd = shell.commands.get(String(id));
    if (!cmd) throw new Error(`Unknown command ${String(id)}; formsurface_list_commands gives the ids`);
    if (/^(file\.open|file\.preferences|layer\.patina|layer\.presets|bake\.loadHigh|edit\.|help\.|agent\.|view\.(terminal|newTerminal))/.test(cmd.id)) throw new Error(`${cmd.id} opens a window for the person and is not run by agents`);
    const { ran } = await shell.commands.call(cmd.id);
    if (!ran) throw new Error(`${cmd.id} is not available right now`);
    return { ran: cmd.id, checked: cmd.checked ? cmd.checked() : undefined };
  },
  hide_part: ({ x, y, mode, isolate }) => {
    const code = { triangle: 0, polygon: 1, mesh: 2, uv_island: 3 }[String(mode ?? 'mesh')];
    if (code === undefined) throw new Error('mode is triangle, polygon, mesh or uv_island');
    return { hidden_triangles: hidePartAt(Number(x) * canvas.width, Number(y) * canvas.height, code, Boolean(isolate)) };
  },
  show_all_parts: () => { engine?.show_all_parts(); refreshHidden(); return { hidden_triangles: 0 }; },
  select_region: ({ points, limit }) => {
    if (!Array.isArray(points) || points.length < 3) throw new Error('points is a list of at least three [x, y] pairs in normalized viewport coordinates');
    const corners = (points as unknown[]).map((p): [number, number] => {
      const [x, y] = p as [number, number];
      return [Number(x) * canvas.width, Number(y) * canvas.height];
    });
    return { screen_pixels: fillSelection(corners, Boolean(limit)), quick_mask: limit ? 'on' : undefined };
  },
  pick_layer: async ({ x, y }) => {
    const hit = await pickLayerAt(Number(x) * canvas.width, Number(y) * canvas.height);
    return hit ? { selected: hit } : { selected: null, note: 'No visible layer paints this point' };
  },
  save_project: async ({ name }) => saveProjectFile(name === undefined || name === null || name === '' ? await projectIdForSave() : String(name)),
  open_project: async ({ name, answer_within }) => {
    await agentMayDiscard(String(name), answer_within);
    return { ...(await exclusive('open', () => openProjectFile(String(name)))), ...snapshotState() };
  },
  load_mesh: async ({ file, reproject }) => {
    const name = String(file);
    if (reproject !== undefined && reproject !== null) setControl('m-reproject', Boolean(reproject), 'change');
    const response = await fetch(`/api/meshes/${encodeURIComponent(name)}`);
    if (!response.ok) throw new Error(`${name} is not in the workspace meshes folder`);
    const loaded = new File([await response.arrayBuffer()], name);
    const next = await loadMeshFile(loaded);
    const open = currentProject?.id ?? updatedProject;
    applyMesh(next, name);
    updatedProject = open;
    meshSource = { name, file: loaded };
    return snapshotState();
  },
  load_sample: ({ kind }) => { applyMesh(sampleMesh(String(kind)), String(kind)); return snapshotState(); },
  camera: ({ yaw, pitch, zoom }) => { requireEngine().set_orbit((Number(yaw) * Math.PI) / 180, (Number(pitch) * Math.PI) / 180, Number(zoom ?? 1)); return JSON.parse(requireEngine().camera_json()); },
  brush: (args) => {
    if (args.eraser !== undefined) setTool(args.eraser ? 'erase' : 'paint');
    if (args.tool === 'paint' || args.tool === 'erase' || args.tool === 'clone') setTool(args.tool);
    if (args.mirror_x !== undefined && Boolean(args.mirror_x) !== mirror) $('tool-mirror').click();
    if (args.across_sets !== undefined && args.across_sets !== null) setControl('ts-cross', Boolean(args.across_sets), 'change');
    setControl('b-size', args.size_px); setControl('b-hardness', args.hardness); setControl('b-flow', args.flow);
    setControl('b-opacity', args.opacity); setControl('b-spacing', args.spacing); setControl('b-cull', args.backface_culling, 'change');
    setControl('b-align', args.alignment, 'change'); setControl('b-space', args.size_space, 'change'); setControl('b-angle', args.angle);
    setControl('b-follow', args.follow_path, 'change'); setControl('b-tip', args.tip, 'change'); setControl('b-density', args.spray_density);
    setControl('b-lazy', args.lazy_px); setControl('b-jsize', args.jitter_size); setControl('b-jangle', args.jitter_angle);
    setControl('b-jpos', args.jitter_position); setControl('b-jflow', args.jitter_flow); setControl('b-sym', args.symmetry, 'change');
    setControl('b-axis', args.symmetry_axis, 'change'); setControl('b-radial', args.radial_count);
    return snapshotState().brush as Record<string, unknown>;
  },
  material: (args) => {
    setControl('c-color', args.base_color); setControl('c-rough', args.roughness); setControl('c-metal', args.metallic); setControl('c-height', args.height);
    setControl('c-use-color', args.use_color); setControl('c-use-rough', args.use_roughness); setControl('c-use-metal', args.use_metallic); setControl('c-use-height', args.use_height);
    setControl('c-extra', args.extra); setControl('c-use-extra', args.use_extra);
    setControl('c-extra2', args.extra2); setControl('c-use-extra2', args.use_extra2); setControl('c-extra3', args.extra3); setControl('c-use-extra3', args.use_extra3);
    return snapshotState().paint_material as Record<string, unknown>;
  },
  base: (args) => { setControl('m-color', args.base_color); setControl('m-rough', args.roughness); setControl('m-metal', args.metallic); return {}; },
  add_layer: ({ name }) => { const id = requireEngine().add_layer(String(name || `Layer ${layers().length + 1}`)); refreshLayers(); return { id, layers: layers() }; },
  update_layer: (args) => {
    const e = requireEngine();
    const layer = layers().find((l) => l.id === Number(args.id));
    if (!layer) throw new Error(`No layer with id ${args.id}`);
    const next = { ...layer, ...(args.name !== undefined ? { name: String(args.name) } : {}), ...(args.visible !== undefined ? { visible: Boolean(args.visible) } : {}), ...(args.opacity !== undefined ? { opacity: Number(args.opacity) } : {}), ...(args.blend !== undefined ? { blend: String(args.blend) } : {}) };
    e.update_layer(JSON.stringify(next));
    if (args.active) e.select_layer(layer.id);
    refreshLayers();
    return { layers: layers(), active_layer: e.active_layer() };
  },
  add_fill_layer: (args) => {
    const e = requireEngine();
    const id = e.add_fill_layer(String(args.name || `Fill ${layers().length + 1}`));
    const current = JSON.parse(e.fill_settings(id)) as Record<string, unknown>;
    const patch = (args.settings ?? {}) as Record<string, unknown>;
    if (typeof patch.base_color === 'string') patch.base_color = [1, 3, 5].map((i) => Math.pow(parseInt((patch.base_color as string).slice(i, i + 2), 16) / 255, 2.2));
    e.set_fill(id, JSON.stringify({ ...current, ...patch }));
    refreshLayers();
    return { id, settings: JSON.parse(e.fill_settings(id)), layers: layers() };
  },
  set_fill: (args) => {
    const e = requireEngine();
    const id = Number(args.id);
    const raw = e.fill_settings(id);
    if (!raw) throw new Error(`Layer ${id} is not a fill layer`);
    const patch = (args.settings ?? {}) as Record<string, unknown>;
    if (typeof patch.base_color === 'string') patch.base_color = [1, 3, 5].map((i) => Math.pow(parseInt((patch.base_color as string).slice(i, i + 2), 16) / 255, 2.2));
    e.set_fill(id, JSON.stringify({ ...JSON.parse(raw), ...patch }));
    refreshLayers();
    return { id, settings: JSON.parse(e.fill_settings(id)) };
  },
  smart_list: async () => { await refreshLibrary(); await refreshMasks(); return { materials: library.map((m) => ({ name: m.name, built_in: !!m.builtIn, layers: m.layers.map((l) => l.name), thumbnail: !!(m.thumbnail || builtInThumb('material', m.name)) })), masks: Object.keys(smartMasks), saved_masks: Object.keys(smartMasks).filter((n) => !SMART_MASKS[n]) }; },
  save_smart_mask: async ({ id, name }) => saveSmartMask(Number(id), String(name ?? '')),
  environment: async ({ file, studio, rotation_degrees, blur, background, exposure, view_transform }) => {
    const e = requireEngine();
    if (view_transform !== undefined && view_transform !== null) {
      if (![...$<HTMLSelectElement>('d-view').options].some((o) => o.value === view_transform)) throw new Error('view_transform is aces, standard, agx or filmic');
      setControl('d-view', view_transform, 'change');
    }
    if (studio) useEnvironment('');
    else if (file) {
      const name = String(file);
      if (environments.has(name)) useEnvironment(name);
      else {
        const response = await fetch(`/api/environments/${encodeURIComponent(name)}`);
        if (!response.ok) throw new Error(`${name} is not in the workspace environments folder (Radiance .hdr files)`);
        await loadEnvironment(name, await response.arrayBuffer());
      }
    }
    setControl('d-env-rot', rotation_degrees); setControl('d-env-blur', blur); setControl('d-env-bg', background, 'change'); setControl('d-exposure', exposure);
    return { ...(JSON.parse(e.environment_json()) as Record<string, unknown>), view_transform: e.view_transform() };
  },
  formmaterials_info: (args) => askPatina('formmaterials_info', args),
  formmaterials_preview: (args) => askPatina('formmaterials_preview', args),
  formmaterials_apply: async ({ id, size, projection, scale, layer_id, name }) => {
    requireEngine();
    const made = await renderPatina({ id: String(id ?? ''), size: Number(size ?? 2048), ...(name ? { name: String(name) } : {}) });
    const done = await applyPatina(patinaDeps, made, {
      ...(layer_id === undefined || layer_id === null ? {} : { layer_id: requireLayer(layer_id).id }),
      ...(projection ? { projection: String(projection) } : {}), ...(scale ? { scale: Number(scale) } : {}),
    });
    return { ...done, recipe: made.recipe, size_m: made.size_m, layers: layers() };
  },
  smart_apply: async ({ name }) => { await refreshLibrary(); return { layer_ids: applySmartMaterial(String(name)), baked: requireEngine().is_baked(), layers: layers() }; },
  smart_mask: ({ id, name }) => ({ settings: applySmartMask(Number(id), String(name)) }),
  smart_save: async ({ name }) => { const thumbnail = await viewportThumb(); const file = await saveMaterial({ ...captureSmartMaterial(String(name)), thumbnail }); await refreshLibrary(); return { file, thumbnail: !!thumbnail }; },
  bake_high: async (args) => {
    const { file, sample, front, rear } = args;
    if (args.match_by_name !== undefined && args.match_by_name !== null) $<HTMLInputElement>('k-match').checked = Boolean(args.match_by_name);
    setControl('k-ao-rays', args.ao_rays);
    if (sample === 'pair') {
      applyMesh(sampleMesh('pair'), 'pair');
      setHigh(sampleHighPoly('pair'), 'two bumpy spheres (left_high, right_high)');
    } else if (sample) {
      applyMesh(sampleMesh('sphere'), 'sphere');
      setHigh(sampleHighPoly(), 'bumpy sphere (two parts)');
    } else if (file) {
      const response = await fetch(`/api/meshes/${encodeURIComponent(String(file))}`);
      if (!response.ok) throw new Error(`High-poly ${file} is not in the workspace meshes folder`);
      setHigh(await loadHighPoly(String(file), await response.arrayBuffer()), String(file));
    }
    let cage = '';
    if (args.cage_file) {
      const response = await fetch(`/api/meshes/${encodeURIComponent(String(args.cage_file))}`);
      if (!response.ok) throw new Error(`Cage ${args.cage_file} is not in the workspace meshes folder`);
      cage = setCage(await loadMeshFile(new File([await response.arrayBuffer()], String(args.cage_file))), String(args.cage_file));
    } else if (args.distance_cage) clearCage();
    if (front !== undefined) setControl('k-front', front);
    if (rear !== undefined) setControl('k-rear', rear);
    return { result: await exclusive('bake', bakeHigh, true), cage: cage || (requireEngine().has_cage() ? 'custom cage kept' : 'distance cage'), maps: ['id', 'normal_baked', 'height_high', 'opacity', 'ambient_occlusion_high', 'bent_normal'] };
  },
  load_image: async ({ file, target, layer_id, color_space }) => {
    const e = requireEngine();
    const kind = String(target ?? 'fill') as ImageTarget;
    if (!['alpha', 'stencil', 'fill', 'mask'].includes(kind)) throw new Error('target is alpha, stencil, fill or mask');
    if (layer_id !== undefined && layer_id !== null) { e.select_layer(requireLayer(layer_id).id); refreshLayers(); }
    const response = await fetch(`/api/images/${encodeURIComponent(String(file))}`);
    if (!response.ok) throw new Error(`Image ${file} is not in the workspace images folder`);
    const blob = await response.blob();
    const { w, h, data } = await imageRgba(new File([blob], String(file)), false);
    const r = importImage(kind, String(file), w, h, data, color_space === undefined || color_space === null ? undefined : String(color_space));
    return { resource: resourceList()[resources.indexOf(r)], layers: layers() };
  },
  fill_tile_images: async ({ files, layer_id }) => {
    const e = requireEngine();
    if (!Array.isArray(files) || !files.length) throw new Error('files is a list of image names in the workspace images folder');
    if (layer_id !== undefined && layer_id !== null) { e.select_layer(requireLayer(layer_id).id); refreshLayers(); }
    const loaded: { name: string; file: File }[] = [];
    for (const name of files.map(String)) {
      const response = await fetch(`/api/images/${encodeURIComponent(name)}`);
      if (!response.ok) throw new Error(`Image ${name} is not in the workspace images folder`);
      loaded.push({ name, file: new File([await response.blob()], name) });
    }
    const result = await fillTileImages(loaded);
    return { ...result, settings: JSON.parse(e.fill_settings(e.active_layer())) as Record<string, unknown> };
  },
  resources: () => ({ resources: resourceList() }),
  resource_color_space: async ({ resource, color_space }) => {
    const key = typeof resource === 'number' ? resource : String(resource);
    const r = await setResourceSpace(key, String(color_space));
    return { resource: resourceList()[resources.indexOf(r)] };
  },
  set_post_effects: (args) => {
    if (args.reset) resetPost();
    for (const k of POST_FIELDS) setControl(`p-${k}`, args[k]);
    return JSON.parse(requireEngine().post_json()) as Record<string, unknown>;
  },
  bake: async ({ directions, method, rays }) => {
    const e = requireEngine();
    if (method !== undefined && method !== null) setControl('k-method', method, 'change');
    if (rays !== undefined && rays !== null) setControl('k-rays', rays, 'change');
    const traced = sel('k-method') === 'traced';
    let seconds: number | undefined;
    if (traced) seconds = await exclusive('bake', () => bakeTraced(e, Number(directions ?? 64), Number(sel('k-rays'))));
    else e.bake_maps(Number(directions ?? 64));
    bakeState();
    emitPython('bake_finished', { method: traced ? 'traced' : 'depth', seconds });
    return { baked: e.is_baked(), method: traced ? 'traced' : 'depth', seconds, maps: ['ambient_occlusion', 'curvature', 'thickness', 'position', 'world_normal'] };
  },
  add_filter_layer: (args) => {
    const e = requireEngine();
    const id = e.add_filter_layer(String(args.name || `Filter ${layers().length + 1}`));
    const patch = (args.settings ?? {}) as Record<string, unknown>;
    e.set_filter(id, JSON.stringify({ ...JSON.parse(e.filter_settings(id)), ...patch }));
    refreshLayers();
    return { id, settings: JSON.parse(e.filter_settings(id)), layers: layers() };
  },
  set_filter: (args) => {
    const e = requireEngine();
    const id = Number(args.id);
    const raw = e.filter_settings(id);
    if (!raw) throw new Error(`Layer ${id} is not a filter layer`);
    e.set_filter(id, JSON.stringify({ ...JSON.parse(raw), ...((args.settings ?? {}) as Record<string, unknown>) }));
    refreshLayers();
    return { id, settings: JSON.parse(e.filter_settings(id)) };
  },
  mask: ({ id, action, paint_target, effects }) => {
    const e = requireEngine();
    const layerId = requireLayer(id).id;
    if (action === 'remove') e.set_mask(layerId, false);
    else if (action === 'add_white' || action === 'add_black') e.fill_mask(layerId, action === 'add_white');
    if (paint_target === 'mask' || paint_target === 'layer') e.set_paint_target(paint_target === 'mask');
    if (Array.isArray(effects)) {
      const specs = effects.map((x) => ({ ...newEffect(String((x as Record<string, unknown>).kind ?? 'fill')), ...(x as Record<string, unknown>) }));
      e.set_mask_effects(layerId, JSON.stringify(specs));
    }
    mfxShown = '';
    refreshLayers();
    return { layers: layers(), paints_mask: e.paint_target_is_mask(), effects: JSON.parse(e.mask_effects(layerId) || '[]') };
  },
  instance_layer: ({ id, texture_set }) => {
    const sets = textureSets();
    const target = sets.find((s) => s.name === String(texture_set) || s.material === String(texture_set) || s.index === Number(texture_set));
    if (!target) throw new Error(`No texture set ${texture_set}. Sets: ${sets.map((s) => s.name).join(', ')}`);
    return { id: instanceLayer(Number(id), target.index), texture_set: target.name };
  },
  export_mesh: async ({ name, ngons, subdivide, displacement }) => {
    const e = requireEngine();
    const keep = ngons === undefined || ngons === null ? checked('x-ngons') : Boolean(ngons);
    const levels = subdivide === undefined || subdivide === null ? Number(sel('x-subdiv')) : Math.max(0, Math.min(3, Math.round(Number(subdivide))));
    const amount = displacement === undefined || displacement === null ? num('x-disp') : Math.max(0, Math.min(0.2, Number(displacement)));
    const folder = await exclusive('export', () => exportMesh(name ? String(name) : undefined, keep, levels, amount));
    return { folder, format: 'obj', ngons: keep && e.has_polygons() && levels === 0 && amount === 0, subdivide: levels, displacement: amount };
  },
  flatten: ({ name }) => ({ id: flattenStack(String(name || 'Flattened')), layers: layers() }),
  export_mask: async ({ id, name }) => ({ folder: await exclusive('export', () => exportMask(Number(id), String(name || meshName.replace(/\.[^.]+$/, '')))) }),
  clone_source: ({ x, y }) => {
    const e = requireEngine();
    const [w, h] = e.viewport_size();
    e.set_clone_source(Number(x) * w, Number(y) * h);
    setTool('clone');
    return { tool: 'clone', source_set: true };
  },
  merge_down: ({ id }) => ({ id: mergeDown(Number(id)), layers: layers() }),
  flatten_folder: ({ id }) => ({ id: flattenFolder(Number(id)), layers: layers() }),
  export_layer: async ({ id, name }) => ({ folder: await exclusive('export', () => exportLayer(Number(id), String(name || meshName.replace(/\.[^.]+$/, '')))) }),
  clone_layer: ({ id }) => { requireEngine().set_clone_layer(Number(id ?? 0)); refreshLayers(); return { clone_from: Number(id ?? 0) || 'all layers' }; },
  view_2d: ({ on, center_u, center_v, zoom, channel }) => {
    const e = requireEngine();
    if (channel !== undefined && channel !== null) {
      const code = ['base_color', 'roughness', 'metallic', 'height', 'extra', 'user2', 'user3'].indexOf(String(channel));
      if (code < 0) throw new Error('channel is base_color, roughness, metallic, height, extra, user2 or user3');
      setControl('d-2d-channel', code, 'change');
    }
    if (on !== undefined && on !== null && Boolean(on) !== e.view_2d()) setView2d(Boolean(on));
    if (e.view_2d() && (center_u !== undefined || center_v !== undefined || zoom !== undefined)) {
      e.frame_mesh();
      const [w, h] = e.viewport_size();
      const z = Math.max(0.25, Math.min(32, Number(zoom ?? 1)));
      if (z !== 1) e.zoom((1 - z) * 1000);
      const [u, v] = e.uv_at(w / 2, h / 2);
      const scale = (e.uv_at(w / 2 + 100, h / 2)[0] - u) / 100;
      e.pan(-(Number(center_u ?? 0.5) - u) / scale, -(Number(center_v ?? 0.5) - v) / scale);
    }
    return { view: e.view_2d() ? '2d' : '3d' };
  },
  paint_path: async ({ points, closed, smooth, erase, mode }) => {
    const e = requireEngine();
    if (!Array.isArray(points) || points.length < 2) throw new Error('points is a list of at least two [x, y] pairs in 0 to 1');
    const [w, h] = e.viewport_size();
    pathPoints.length = 0;
    let missed = 0;
    for (const p of points as unknown[]) {
      const [x, y] = Array.isArray(p) ? p.map(Number) : [NaN, NaN];
      if (!addPathPoint(x * w, y * h)) missed++;
    }
    try {
      const kind = mode === undefined ? 'paint' : String(mode);
      const samples = await strokePath(Boolean(closed), smooth === undefined ? true : Boolean(smooth), Boolean(erase), kind);
      return { control_points: pathPoints.length, missed_points: missed, samples, mode: kind, layer: e.active_layer() };
    } finally {
      pathPoints.length = 0;
      clearOverlay(pathOverlay);
    }
  },
  text_resource: ({ text, font, bold, target }) => {
    const where = String(target ?? 'alpha');
    if (where !== 'alpha' && where !== 'stencil' && where !== 'fill') throw new Error('target is alpha, stencil or fill');
    const family = String(font ?? 'sans-serif');
    if (!['sans-serif', 'serif', 'monospace'].includes(family) && !$<HTMLSelectElement>('t-font').querySelector(`option[value="${CSS.escape(family)}"]`)) throw new Error('font is sans-serif, serif, monospace or a font the person loaded in the Text section');
    const size = useText(where, String(text ?? ''), family, bold === undefined ? true : Boolean(bold));
    return { target: where, image: size, brush: snapshotState().brush };
  },
  uv_tiles: ({ on }) => {
    if (on !== undefined && on !== null) setUvTiles(Boolean(on));
    return { uv_tiles: requireEngine().uv_tiles(), texture_sets: textureSets() };
  },
  mask_source: ({ id, source, color, x, y, tolerance, level, softness, invert }) => {
    const e = requireEngine();
    const layerId = Number(id);
    if (MASK_GENERATORS.includes(String(source))) {
      maskFromGenerator(layerId, String(source), Number(level ?? 0.5), Number(softness ?? 0.1), Boolean(invert));
      return { layers: layers(), baked: e.is_baked() };
    }
    if (source === 'id_color') {
      let pick = color ? String(color) : '';
      if (!pick) {
        const [w, h] = e.viewport_size();
        pick = e.id_color_at(Number(x) * w, Number(y) * h);
      }
      maskFromId(layerId, pick, Number(tolerance ?? 0.06));
      return { color: pick, layers: layers() };
    }
    throw new Error(`source is one of ${[...MASK_GENERATORS, 'id_color'].join(', ')}`);
  },
  quick_mask: ({ mode, action }) => {
    const e = requireEngine();
    if (action === 'clear') e.quick_mask_fill(false);
    else if (action === 'allow_all') e.quick_mask_fill(true);
    else if (action === 'invert') e.quick_mask_invert();
    else if (action !== undefined && action !== null) throw new Error('action is clear, allow_all or invert');
    const modes = ['off', 'edit', 'on'];
    if (mode !== undefined && mode !== null) {
      const code = modes.indexOf(String(mode));
      if (code < 0) throw new Error('mode is off, edit or on');
      setQuickMask(code);
    }
    return { mode: modes[e.quick_mask_mode()] };
  },
  polygon_fill: ({ x, y, mode }) => {
    const e = requireEngine();
    const modes = ['triangle', 'polygon', 'mesh', 'uv_chunk'];
    const code = modes.indexOf(String(mode ?? 'mesh'));
    if (code < 0) throw new Error(`mode is one of ${modes.join(', ')}`);
    const [w, h] = e.viewport_size();
    const filled = e.polygon_fill(Number(x) * w, Number(y) * h, code);
    return { filled_triangles: filled, mode: modes[code], layer: e.active_layer() };
  },
  texture_sets: () => ({ texture_sets: textureSets(), active_texture_set: requireEngine().active_texture_set() }),
  select_texture_set: ({ index, name, size, extra_channel, extra_name, user_channels }) => {
    const all = textureSets();
    const match = name !== undefined && name !== null ? all.find((s) => s.name === String(name) || s.material === String(name)) : all.find((s) => s.index === Number(index));
    if (!match) throw new Error(`No texture set ${name ?? index}. Sets: ${all.map((s) => s.name).join(', ')}`);
    const set = selectTextureSet(match.index);
    if (size !== undefined && size !== null) resizeTextureSet(match.index, Number(size));
    if (extra_channel !== undefined && extra_channel !== null) setExtraChannel(match.index, String(extra_channel), extra_name === undefined || extra_name === null ? undefined : String(extra_name));
    if (Array.isArray(user_channels)) {
      const wanted = new Map<number, string | undefined>();
      for (const item of user_channels as { slot?: unknown; name?: unknown }[]) {
        const slot = Number(item.slot);
        if (slot !== 2 && slot !== 3) throw new Error('user_channels entries use slot 2 or 3');
        wanted.set(slot, item.name === undefined || item.name === null ? undefined : String(item.name));
      }
      for (const slot of [2, 3]) setUserChannel(match.index, slot, wanted.has(slot), wanted.get(slot));
    }
    const info = textureSets().find((s) => s.index === match.index);
    return { active_texture_set: set, size: requireEngine().texture_set_size(match.index), extra_channel: info?.extra_channel, extra_name: info?.extra_name, user_channels: info?.user_channels, layers: layers(), active_layer: requireEngine().active_layer() };
  },
  add_folder: ({ name, layer_ids }) => {
    const e = requireEngine();
    const id = e.add_folder(String(name || `Folder ${layers().filter((l) => l.kind === 'folder').length + 1}`));
    const moved = ((layer_ids ?? []) as number[]).filter((child) => e.set_parent(Number(child), id));
    e.select_layer(id);
    refreshLayers();
    return { id, moved, layers: layers() };
  },
  set_parent: ({ id, folder_id }) => {
    const e = requireEngine();
    if (!e.set_parent(Number(id), Number(folder_id ?? 0))) throw new Error('That folder does not exist, or it is the layer itself or one of its subfolders');
    refreshLayers();
    return { layers: layers() };
  },
  move_layer: ({ id, offset }) => { requireLayer(id); requireEngine().move_layer(Number(id), Number(offset)); refreshLayers(); return { layers: layers() }; },
  remove_layer: ({ id }) => {
    requireLayer(id);
    if (!requireEngine().remove_layer(Number(id))) throw new Error(removeRefusal(Number(id)));
    refreshLayers();
    return { layers: layers() };
  },
  fill: () => { if (!requireEngine().fill_layer()) throw new Error('Load a mesh before filling'); return { filled_layer: requireEngine().active_layer() }; },
  stroke: ({ points, pressure }) => {
    const e = requireEngine();
    const list = points as [number, number][];
    const [w, h] = e.viewport_size();
    const p = Number(pressure ?? 1);
    if (e.is_instance_copy(e.active_layer()) && e.quick_mask_mode() !== 1) throw new Error('This layer is an instance: paint actions only reach its source layer\'s texture set');
    let hits = 0;
    try {
      list.forEach(([u, v], i) => {
        const x = u * w;
        const y = v * h;
        if (e.hover(x, y)) hits++;
        if (i === 0) e.stroke_begin(x, y, p); else e.stroke_to(x, y, p);
      });
    } finally {
      e.stroke_end();
    }
    e.clear_hover();
    emitPython('stroke_end', { layer: e.active_layer() });
    return { points: list.length, points_on_surface: hits, layer: e.active_layer() };
  },
  undo: ({ steps }) => { let n = 0; for (let i = 0; i < Number(steps ?? 1); i++) if (requireEngine().undo()) n++; return { undone: n }; },
  redo: ({ steps }) => { let n = 0; for (let i = 0; i < Number(steps ?? 1); i++) if (requireEngine().redo()) n++; return { redone: n }; },
  screenshot: async ({ max_side }) => ({ png_base64: await blobBase64(await viewportPng(Number(max_side) || 0)) }),
  texture_memory: async ({ page_out_idle, auto }) => {
    if (auto !== undefined && auto !== null) $<HTMLInputElement>('ts-page').checked = Boolean(auto);
    const freed = page_out_idle ? await pageOutIdle() : 0;
    showTextureMemory();
    return { freed_bytes: freed, auto: checked('ts-page'), sets: textureMemory() };
  },
  color_management: async ({ config, display, view, look, working_space }) => {
    const list = await refreshOcioConfigs();
    if (working_space !== undefined && working_space !== null) {
      if (!['linear_rec709', 'acescg'].includes(String(working_space))) throw new Error('working_space is linear_rec709 or acescg');
      const previous = sel('d-working');
      $<HTMLSelectElement>('d-working').value = String(working_space);
      try { await setWorkingSpace(String(working_space)); } catch (error) { $<HTMLSelectElement>('d-working').value = previous; requireEngine().set_working_space(previous); throw error; }
    }
    if (config === undefined || config === null) return { ...list, active: sel('d-ocio') || null, view_transform: requireEngine().view_transform(), working_space: requireEngine().working_space() };
    const name = String(config);
    if (name && !list.available) throw new Error('OpenColorIO is not installed in the FormSurface service (pip install opencolorio)');
    if (name && !list.builtin.includes(name) && !list.files.includes(name)) throw new Error(`${name} is not a built-in config or an .ocio file in the workspace ocio folder. Built-in: ${list.builtin.join(', ')}`);
    $<HTMLSelectElement>('d-ocio').value = name;
    await chooseOcioConfig(name);
    if (!name) return { config: null, view_transform: requireEngine().view_transform(), working_space: requireEngine().working_space() };
    const info = ocioInfo!;
    if (display !== undefined && display !== null) {
      if (!info.displays[String(display)]) throw new Error(`Displays: ${Object.keys(info.displays).join(', ')}`);
      fillSelect('d-ocio-display', Object.keys(info.displays), String(display));
      fillSelect('d-ocio-view', info.displays[String(display)], info.default_views[String(display)]);
    }
    if (view !== undefined && view !== null) {
      const views = info.displays[sel('d-ocio-display')] ?? [];
      if (!views.includes(String(view))) throw new Error(`Views for ${sel('d-ocio-display')}: ${views.join(', ')}`);
      $<HTMLSelectElement>('d-ocio-view').value = String(view);
    }
    if (look !== undefined && look !== null) {
      if (look && !info.looks.includes(String(look))) throw new Error(`Looks: ${info.looks.join(', ') || 'none in this config'}`);
      $<HTMLSelectElement>('d-ocio-look').value = String(look);
    }
    return { ...(await applyOcio()), displays: info.displays, looks: info.looks, working_space: requireEngine().working_space() };
  },
  path_render: async ({ width, height, samples, name }) => {
    if (!JSON.parse(requireEngine().path_trace_json()).on) throw new Error('Turn path tracing on first (path_trace on true)');
    return { width: Number(width), height: Number(height), ...(await exclusive('render', () => renderPath(Number(width), Number(height), Number(samples ?? 256), name ? String(name) : undefined))) };
  },
  path_trace: async ({ on, bounces, max_samples, samples, denoise, aperture, focus, scatter_radius }) => {
    const e = requireEngine();
    setControl('d-path-scatter', scatter_radius);
    setControl('d-path-denoise', denoise, 'change');
    setControl('d-path-aperture', aperture);
    setControl('d-path-focus', focus);
    if (max_samples !== undefined && max_samples !== null) {
      if (![...$<HTMLSelectElement>('d-path-max').options].some((o) => o.value === String(max_samples))) throw new Error('max_samples is 64, 256, 1024 or 4096');
      setControl('d-path-max', String(max_samples), 'change');
    }
    setControl('d-path-bounces', bounces);
    setControl('d-path', on, 'change');
    const state = JSON.parse(e.path_trace_json()) as { on: boolean };
    if (on && !state.on) throw new Error(e.backend() === 'Gl' ? 'The path tracer needs WebGPU; this window runs on WebGL 2 (the Linux desktop app, or a browser without WebGPU)' : 'Load a mesh before path tracing');
    if (state.on && samples !== undefined && samples !== null) {
      const goal = Number(samples);
      let done = 0;
      let last = -1;
      while (done < goal && done !== last) {
        last = done;
        done = e.path_trace_run(Math.min(goal, (JSON.parse(e.path_trace_json()) as { samples: number }).samples + 2));
        await e.gpu_idle();
      }
    }
    return JSON.parse(e.path_trace_json());
  },
  export: async ({ name, template, maps: custom, bit_depth, format, padding, padding_width, padding_color, size, uv_channel, file_names }) => {
    const given = (v: unknown) => v !== undefined && v !== null;
    const choice = exportChoice(given(format) ? String(format) : sel('x-format'), given(bit_depth) ? Number(bit_depth) : Number(sel('x-depth')),
      given(padding) ? String(padding) : sel('x-pad'), given(padding_width) ? Number(padding_width) : num('x-pad-width'),
      given(padding_color) ? hexColor(String(padding_color)) : hex('x-pad-color'), given(size) ? Number(size) : Number(sel('x-size')),
      checked('x-merge'), given(uv_channel) ? Number(uv_channel) : Number(sel('x-uv')), given(file_names) ? String(file_names) : $<HTMLInputElement>('x-names').value);
    const maps = await exclusive('export', () => renderMaps(template ? String(template) : sel('x-template'), custom ? validateMaps(custom) : undefined, choice));
    const folder = await api.saveMaps(String(name || meshName.replace(/\.[^.]+$/, '')), maps);
    emitPython('export_finished', { folder, maps: [...maps.keys()] });
    return { folder, template: custom ? 'custom' : template ?? sel('x-template'), format: choice.format, bit_depth: choice.depth, size: choice.size || 'texture set', padding: choice.padding.mode, padding_width: choice.padding.width, uv_channel: choice.uv, file_names: choice.names || 'default', maps: [...maps.keys()].map((file) => exportedName(String(name || meshName.replace(/\.[^.]+$/, '')), file)) };
  },
  export_templates: () => ({ templates: allTemplates().map((t) => ({ name: t.name, label: t.label, maps: t.maps, saved: !TEMPLATES.includes(t) })) }),
  save_export_template: async ({ name, label, maps: list }) => {
    const template = { name: String(name ?? ''), label: String(label || name || ''), maps: validateMaps(list) };
    if (TEMPLATES.some((t) => t.name === template.name)) throw new Error(`${template.name} is a built-in template; choose another name`);
    const file = await saveTemplate(template);
    await refreshTemplates(template.name);
    return { file, templates: allTemplates().map((t) => t.name) };
  },
}, (state) => {
  $('agent-link').setAttribute('aria-pressed', String(state !== 'off'));
  $('agent-label').textContent = state === 'linked' ? 'Agent link on' : state === 'waiting' ? 'Agent link wait' : 'Agent link off';
  if (state === 'waiting') status('Agent link: waiting for the FormSurface service on 127.0.0.1:8766');
  if (state === 'linked') status('Agent link on: MCP agents can now edit this document');
});
agentLink.gate = agentRefusal;
$('agent-link').addEventListener('click', () => agentLink.toggle());

function pyLog(line: string, error = false): void {
  const out = $('py-out');
  const row = document.createElement('div');
  row.textContent = line;
  if (error) row.style.color = 'var(--danger)';
  out.append(row);
  while (out.childElementCount > 400) out.firstElementChild?.remove();
  out.scrollTop = out.scrollHeight;
}

function pyButtonsChanged(labels: string[]): void {
  const host = $('py-buttons');
  const have = [...host.querySelectorAll('button')].map((b) => b.textContent ?? '');
  if (have.join('\u0000') === labels.join('\u0000')) return;
  host.replaceChildren(...labels.map((label) => {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = label;
    b.addEventListener('click', () => clickPythonButton(label).catch((error) => pyLog(error instanceof Error ? error.message : String(error), true)));
    return b;
  }));
}

setPythonOutput(pyLog, pyButtonsChanged);
if (!pythonSupported()) {
  for (const id of ['py-run', 'py-plugins']) { $<HTMLButtonElement>(id).disabled = true; $(id).title = PYTHON_UNSUPPORTED; }
  const note = el<HTMLElement>('<p class="cv-note"></p>');
  note.textContent = PYTHON_UNSUPPORTED;
  $('py-buttons').before(note);
}

const pythonHandlers: Record<string, (args: Record<string, unknown>) => unknown> = Object.fromEntries(Object.entries(agentLink.handlers).map(([id, run]) => [id, (args: Record<string, unknown>) => {
  const refused = agentRefusal(id);
  if (refused) throw new Error(refused);
  return run(args);
}]));

async function runPythonCode(code: string): Promise<string> {
  $<HTMLButtonElement>('py-run').disabled = true;
  if (!pythonLoaded()) status('Python: loading the interpreter (first run only)');
  try {
    const result = await runPython(pythonHandlers, code);
    if (result) pyLog(result);
    status('Python script finished');
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    pyLog(message.split('\n').filter((l) => l.trim()).slice(-3).join('\n'), true);
    status('Python script failed: see the Python panel', true);
    throw error;
  } finally {
    $<HTMLButtonElement>('py-run').disabled = !pythonSupported();
  }
}

$('py-run').addEventListener('click', () => { runPythonCode($<HTMLTextAreaElement>('py-code').value).catch(() => undefined); });
$('py-clear').addEventListener('click', () => $('py-out').replaceChildren());
$('py-plugins').addEventListener('click', () => {
  api.listScripts().then(async (names) => {
    if (!names.length) { status('No scripts in the workspace scripts folder'); return; }
    for (const name of names) {
      pyLog(`Running ${name}`);
      await runPythonCode(await api.readScript(name)).catch(() => undefined);
    }
  }, (error) => status(error instanceof Error ? error.message : String(error), true));
});

let frames = 0;
let lastFps = performance.now();
function tick(now: number): void {
  resize();
  // In software present the snapshot loop is the only render: drawing every animation frame into a canvas the
  // browser never shows starved the readbacks on a software GPU.
  if (engine && !lostSeen && engine.device_lost()) engineLost();
  if (softPresent.hidden && !lostSeen) engine?.frame();
  drawPathOverlay();
  showPathState();
  frames++;
  if (now - lastFps > 1000) {
    setText($('fps'), `${Math.round((frames * 1000) / (now - lastFps))} fps`);
    frames = 0;
    lastFps = now;
  }
  requestAnimationFrame(tick);
}

const startSize = new URLSearchParams(location.search).get('size');
if (startSize && [...$<HTMLSelectElement>('tex-size').options].some((o) => o.value === startSize)) $<HTMLSelectElement>('tex-size').value = startSize;
await boot();
markSaved();
engineStarted();
adoptWorkspace();
mountAndroid((name) => {
  void fetch(`/api/meshes/${encodeURIComponent(name)}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      await openMeshFiles([new File([await response.arrayBuffer()], name)]);
    })
    .catch((error) => status(error instanceof Error ? error.message : String(error), true));
});
requestAnimationFrame(tick);
