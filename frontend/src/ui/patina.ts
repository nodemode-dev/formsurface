import type { Engine } from '../engine/pkg/fs_engine';
import { PatinaWindow, type PatinaMaps } from '../patina/patina-window';
import { toast } from '../shell/toast';
import { t } from '../i18n';
import { toHalf } from './image-formats';
import { readGrayPng } from './png-gray';

export interface PatinaDeps {
  engine: () => Engine;
  layers: () => { id: number; kind?: string; name: string }[];
  refresh: () => void;
}

export interface PatinaPlace { layer_id?: number; projection?: string; scale?: number }

const PROJECTIONS = ['uv', 'triplanar', 'planar', 'spherical', 'cylindrical'];
const RELIEF_PER_WIDTH = 128;

async function map(made: PatinaMaps, name: string | undefined): Promise<Blob | null> {
  if (!name) return null;
  const response = await fetch(`/api/patina/made/${made.key}/${name}`);
  if (!response.ok) throw new Error(`FormSurface service: ${response.status} ${name}`);
  return response.blob();
}

async function colour(blob: Blob): Promise<{ w: number; h: number; rgba: Uint8Array }> {
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const surface = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = surface.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
  return { w: bitmap.width, h: bitmap.height, rgba: new Uint8Array(data.buffer) };
}

/** Roughness, metallic, height and ambient occlusion as the half floats Engine.set_fill_maps takes. */
async function packed(made: PatinaMaps, w: number, h: number): Promise<Uint8Array> {
  const out = new Uint16Array(w * h * 4);
  const plain = [0.5, 0, 0.5, 1];
  const names = [made.maps.roughness, made.maps.metallic, made.maps.height, made.maps.ao];
  for (let c = 0; c < 4; c++) {
    const blob = await map(made, names[c]);
    const gray = blob ? await readGrayPng(blob) : null;
    if (gray && (gray.w !== w || gray.h !== h)) throw new Error(`${names[c]} is not the size of the colour map`);
    const flat = toHalf(plain[c]);
    for (let i = 0; i < w * h; i++) out[i * 4 + c] = gray ? toHalf(gray.data[i]) : flat;
  }
  return new Uint8Array(out.buffer);
}

/** How often the material repeats so that it has its real size on a mesh in metres; twice when the mesh cannot be in metres. */
export function repeats(across: number, radius: number): number {
  const times = (2 * radius) / across;
  return times >= 0.25 && times <= 16 ? Math.round(times * 4) / 4 : 2;
}

export async function applyPatina(deps: PatinaDeps, made: PatinaMaps, place: PatinaPlace = {}): Promise<{ id: number; name: string; settings: Record<string, unknown> }> {
  if (place.projection !== undefined && !PROJECTIONS.includes(place.projection)) throw new Error(`projection is one of ${PROJECTIONS.join(', ')}`);
  const albedo = await map(made, made.maps.albedo);
  if (!albedo) throw new Error('FormMaterials wrote no colour map');
  const { w, h, rgba } = await colour(albedo);
  const halves = await packed(made, w, h);
  const e = deps.engine();
  const target = place.layer_id === undefined ? undefined : deps.layers().find((l) => l.id === place.layer_id);
  if (place.layer_id !== undefined && target?.kind !== 'fill') throw new Error(`Layer ${place.layer_id} is not a fill layer`);
  const across = Array.isArray(made.size_m) ? made.size_m[0] : made.size_m ?? 1;
  const id = target?.id ?? e.add_fill_layer(made.title);
  try {
    e.set_fill_image(id, w, h, rgba);
    e.set_fill_maps(id, w, h, halves);
    const now = JSON.parse(e.fill_settings(id)) as Record<string, unknown>;
    const scale = place.scale ?? (target ? Number(now.scale) : repeats(across, e.mesh_radius()));
    const relief = (made.relief_m / (across * scale)) * RELIEF_PER_WIDTH;
    e.set_fill(id, JSON.stringify({
      ...now, pattern: 'image', image_color: true, image_maps: true, image_relief: Math.max(0.05, Math.min(4, Math.round(relief * 20) / 20)),
      projection: place.projection ?? (target ? now.projection : 'triplanar'), scale, sharpness: target ? now.sharpness : 12,
      use_color: true, use_roughness: true, use_metallic: true, use_height: true, use_extra: e.extra_channel(e.active_texture_set()) === 'ambient_occlusion' || now.use_extra,
    }));
  } catch (error) {
    if (!target) e.remove_layer(id);
    throw error;
  }
  e.select_layer(id);
  deps.refresh();
  return { id, name: target?.name ?? made.title, settings: JSON.parse(e.fill_settings(id)) as Record<string, unknown> };
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(`/api/patina/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const answer = await response.json() as T & { detail?: string };
  if (!response.ok) throw new Error(answer.detail ?? `FormSurface service: ${response.status}`);
  return answer;
}

export const renderPatina = (body: Record<string, unknown>): Promise<PatinaMaps> => post('render', body);

export const askPatina = (command: 'formmaterials_info' | 'formmaterials_preview', args: Record<string, unknown>): Promise<Record<string, unknown>> => post(`ask/${command}`, args);

/** Opens the one FormMaterials window; `mine` shows the person's own presets. */
export function patinaWindow(deps: PatinaDeps): (mine?: boolean) => void {
  let win: PatinaWindow | null = null;
  const fill = (): number | undefined => {
    const e = deps.engine();
    const layer = deps.layers().find((l) => l.id === e.active_layer());
    return layer?.kind === 'fill' ? layer.id : undefined;
  };
  return (mine = false) => {
    win ??= new PatinaWindow({
      overlay: () => document.getElementById('overlay-root')!,
      request: (path, init) => fetch(path, init),
      toast,
      t,
      materials: [
        {
          id: 'layer', label: 'Add as a fill layer',
          run: async (made) => t(`${(await applyPatina(deps, made)).name} is a new fill layer.`),
        },
        {
          id: 'into', label: 'Put into the active fill layer',
          before: async () => (fill() === undefined ? t('Select a fill layer first') : ''),
          run: async (made) => {
            const id = fill();
            if (id === undefined) throw new Error(t('Select a fill layer first'));
            return t(`${(await applyPatina(deps, made, { layer_id: id })).name} has the new maps.`);
          },
        },
      ],
      shapes: [],
    });
    void win.open('materials', mine);
  };
}
