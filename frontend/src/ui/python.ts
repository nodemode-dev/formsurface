import type { FromPython, ToPython } from './python-messages';

type Handler = (args: Record<string, unknown>) => unknown;
type Done = { resolve: (value: string) => void; reject: (error: Error) => void };

let worker: Worker | undefined;
let loading: Promise<void> | undefined;
let handlers: Record<string, Handler> = {};
let labels: string[] = [];
let nextId = 0;
const pending = new Map<number, Done>();
let log: (line: string, error?: boolean) => void = () => undefined;
let onButtons: (labels: string[]) => void = () => undefined;

const message = (error: unknown): string => error instanceof Error ? error.message : String(error);

function send(data: ToPython): void {
  worker?.postMessage(data);
}

function ask(make: (id: number) => ToPython): Promise<string> {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    send(make(id));
  });
}

async function answer(id: number, command: string, args: string): Promise<void> {
  try {
    const handler = Object.hasOwn(handlers, command) ? handlers[command] : undefined;
    if (!handler) throw new Error(`Unknown command ${command}`);
    const value = JSON.stringify(await handler(JSON.parse(args) as Record<string, unknown>) ?? null);
    send({ type: 'reply', id, ok: true, value });
  } catch (error) {
    send({ type: 'reply', id, ok: false, error: message(error) });
  }
}

function received(data: FromPython): void {
  if (data.type === 'call') { void answer(data.id, data.command, data.args); return; }
  if (data.type === 'log') { log(data.line, data.error); return; }
  if (data.type === 'buttons') { labels = data.labels.map(String); onButtons(pythonButtons()); return; }
  const done = pending.get(data.id);
  pending.delete(data.id);
  if (data.ok) done?.resolve(data.value); else done?.reject(new Error(data.error));
}

function stopped(reason: string): void {
  worker?.terminate();
  worker = undefined;
  loading = undefined;
  labels = [];
  onButtons([]);
  for (const done of pending.values()) done.reject(new Error(reason));
  pending.clear();
}

export function emitPython(name: string, details: Record<string, unknown> = {}): void {
  if (!worker) return;
  send({ type: 'event', name, payload: JSON.stringify(details) });
}

export function pythonButtons(): string[] {
  return [...labels];
}

export async function clickPythonButton(label: string): Promise<void> {
  if (!worker || !labels.includes(label)) throw new Error(`No plugin button ${label}`);
  await ask((id) => ({ type: 'click', id, label }));
}

export function setPythonOutput(write: (line: string, error?: boolean) => void, buttonsChanged: (labels: string[]) => void): void {
  log = write;
  onButtons = buttonsChanged;
}

export function pythonLoaded(): boolean {
  return loading !== undefined;
}

function boot(): Promise<void> {
  worker = new Worker(new URL('./python-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (event: MessageEvent<FromPython>) => received(event.data);
  worker.onerror = (event) => stopped(event.message || 'The Python interpreter stopped');
  const indexURL = import.meta.env.DEV ? new URL('/node_modules/pyodide/', location.origin).href : new URL('/pyodide/', location.origin).href;
  return ask((id) => ({ type: 'boot', id, indexURL })).then(() => undefined);
}

export const PYTHON_UNSUPPORTED = 'Python scripts need JavaScript Promise Integration (WebAssembly stack switching), which this window\'s web engine does not have. The formsurface MCP tools reach the same commands.';

export function pythonSupported(): boolean {
  try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); } catch { return false; }
  return 'Suspending' in WebAssembly || 'Suspender' in WebAssembly;
}

export function loadPython(given: Record<string, Handler>): Promise<void> {
  if (!pythonSupported()) return Promise.reject(new Error(PYTHON_UNSUPPORTED));
  handlers = given;
  loading ??= boot().catch((error) => { stopped(message(error)); throw error; });
  return loading;
}

export async function runPython(given: Record<string, Handler>, code: string): Promise<string> {
  await loadPython(given);
  return ask((id) => ({ type: 'run', id, code }));
}
