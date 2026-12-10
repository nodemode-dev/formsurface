const HEADER = 'X-Formsurface-Window-Key';
const STORE = 'formsurface-window-key';
const CODE_STORE = 'formsurface-claim-code';
const CLAIM = /(?:^#|&)claim=([A-Za-z0-9_-]{16,200})(?:&|$)/;
const NO_CLAIM = 'Open FormSurface from the claim link printed in the terminal that started the service. This tab has no window key, so the editor cannot load or save.';
const inPage = typeof window !== 'undefined' && typeof window.fetch === 'function';
const plain: typeof fetch = inPage ? window.fetch.bind(window) : (...args: Parameters<typeof fetch>) => fetch(...args);

let key = '';

function remembered(): string {
  try { return sessionStorage.getItem(STORE) ?? ''; } catch { return ''; }
}

function remember(value: string): void {
  try { sessionStorage.setItem(STORE, value); } catch { return; }
}

async function keyWorks(value: string): Promise<boolean> {
  try { return (await plain('/api/commands/prefs.get', { method: 'POST', headers: { [HEADER]: value, 'content-type': 'application/json' }, body: '{}' })).ok; } catch { return false; }
}

function claimCode(): string {
  const found = CLAIM.exec(location.hash);
  if (found) {
    history.replaceState(history.state, '', location.pathname + location.search);
    try { sessionStorage.setItem(CODE_STORE, found[1]); } catch { return found[1]; }
    return found[1];
  }
  try { return sessionStorage.getItem(CODE_STORE) ?? ''; } catch { return ''; }
}

async function claim(code: string): Promise<string> {
  if (!code) return '';
  try {
    const res = await plain('/api/window/key', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) });
    const body = res.ok ? await res.json() as { key?: unknown } : {};
    return typeof body.key === 'string' ? body.key : '';
  } catch { return ''; }
}

function sayNoClaim(): void {
  const show = (): void => {
    const note = document.createElement('div');
    note.setAttribute('role', 'alert');
    note.className = 'fs-claim-needed';
    note.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;max-width:560px;padding:10px 14px;border-radius:8px;background:#2b1d1d;color:#f4dede;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4)';
    note.textContent = NO_CLAIM;
    document.body.append(note);
  };
  if (document.body) show(); else window.addEventListener('DOMContentLoaded', show, { once: true });
}

async function load(): Promise<void> {
  const holder = window as unknown as { __FORMSURFACE_WINDOW_KEY?: unknown };
  const given = holder.__FORMSURFACE_WINDOW_KEY;
  delete holder.__FORMSURFACE_WINDOW_KEY;
  if (typeof given === 'string' && given) { key = given; return; }
  const code = claimCode();
  const kept = remembered();
  if (kept && await keyWorks(kept)) { key = kept; return; }
  key = await claim(code);
  if (key) { remember(key); return; }
  sayNoClaim();
}

const ready: Promise<void> = inPage ? load() : Promise.resolve();

function ours(input: RequestInfo | URL): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try { return new URL(url, location.href).origin === location.origin; } catch { return false; }
}

if (inPage) {
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!ours(input)) return plain(input, init);
    await ready;
    if (!key) return plain(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(HEADER, key);
    return plain(input, { ...init, headers });
  };
}

export const windowKeyReady = (): Promise<void> => ready;

export const keyMessage = (): string => JSON.stringify({ type: 'key', key });

export async function streamTicket(): Promise<string> {
  await ready;
  try {
    const res = await window.fetch('/api/window/ticket', { method: 'POST' });
    const body = res.ok ? await res.json() as { ticket?: unknown } : {};
    return typeof body.ticket === 'string' ? body.ticket : '';
  } catch { return ''; }
}
