import { api } from './api';

export interface Provider { id: string; kind: 'preset' | 'custom'; name: string; base_url: string; model: string; key_ref: string }
export interface ProviderKey { id: string; present: boolean; last4: string | null; error?: string }
export interface Preset { id: string; name: string; base_url: string; local: boolean }
export interface ProvidersView { providers: { active: string; list: Provider[] }; assistant: { enabled: boolean }; keys: ProviderKey[]; presets: Preset[]; kept: string }
export interface AssistantStep { session: string; text: string; calls: Array<{ id: string; name: string }>; provider: string; model: string }

type Listener = (view: ProvidersView) => void;

const listeners = new Set<Listener>();
let held: ProvidersView | null = null;
let asking: Promise<ProvidersView> | null = null;

function take(view: ProvidersView): ProvidersView {
  held = view;
  for (const fn of listeners) fn(view);
  return view;
}

export function loadProviders(settings = false): Promise<ProvidersView> {
  if (settings) return api.cmd<ProvidersView>('providers.get', { settings }).then(take);
  asking ??= api.cmd<ProvidersView>('providers.get').then(take).finally(() => { asking = null; });
  return asking;
}

export function watchProviders(fn: Listener): () => void {
  listeners.add(fn);
  if (held) fn(held);
  else void loadProviders().catch(() => undefined);
  return () => { listeners.delete(fn); };
}

export const heldProviders = (): ProvidersView | null => held;

export async function saveProviders(patch: { providers?: ProvidersView['providers']; assistant?: { enabled: boolean } }): Promise<ProvidersView> {
  return take(await api.cmd<ProvidersView>('providers.set', patch));
}

export async function saveKey(id: string, key: string): Promise<ProvidersView> {
  return take(await api.cmd<ProvidersView>('providers.key', { id, key }));
}

export async function listModels(id: string): Promise<Array<{ id: string; messages: boolean }>> {
  return (await api.cmd<{ models: Array<{ id: string; messages: boolean }> }>('providers.models', { id })).models;
}

export const providerAnswers = (id: string): Promise<{ id: string; address: string; answers: boolean }> => api.cmd('providers.answers', { id });

export function activeProvider(view: ProvidersView): Provider | undefined {
  return view.providers.list.find((p) => p.id === view.providers.active);
}

export const askAssistant = (body: { question?: string; tools?: Array<{ name: string; description: string }>; session?: string; results?: Array<{ id: string; text: string }> }): Promise<AssistantStep> =>
  api.cmd<AssistantStep>('assistant.ask', body);
