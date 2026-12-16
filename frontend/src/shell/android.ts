import { t } from '../i18n';
import { toast } from './toast';

export type FormFactor = 'desktop' | 'tablet' | 'phone';

interface Platform { os?: string; form?: string; keyboard?: boolean }

interface Bridge {
  save(token: string, path: string, name: string, mime: string): void;
  saveData(token: string, name: string, mime: string, data: string): void;
  saveFolder(token: string, path: string): void;
  termuxProbe(token: string): void;
  termuxAllow(token: string): void;
  termuxStart(token: string, id: string): void;
}

type Win = Window & {
  __FORM_PLATFORM__?: Platform;
  FormsurfaceAndroid?: Bridge;
  __formsurfaceAndroidDone?: (token: string, text: string) => void;
  __formsurfaceOpen?: (names: string[]) => void;
};

const WAIT_MS = 600000;
const waiting = new Map<string, (text: string) => void>();
let serial = 0;
const fill = (text: string, name: string, value: string): string => text.split(`{${name}}`).join(value);

const platform = (): Platform | undefined => (window as Win).__FORM_PLATFORM__;

export const onAndroid = (): boolean => platform()?.os === 'android';

export function formFactor(): FormFactor {
  const form = platform()?.form;
  return form === 'desktop' || form === 'tablet' ? form : 'phone';
}

export const bridge = (): Bridge | undefined => (window as Win).FormsurfaceAndroid;

export function ask(send: (token: string) => void, wait = WAIT_MS): Promise<string> {
  const token = `t${++serial}`;
  return new Promise((done) => {
    const timer = window.setTimeout(() => { waiting.delete(token); done(''); }, wait);
    waiting.set(token, (text) => { window.clearTimeout(timer); done(text); });
    send(token);
  });
}

export async function offerFolder(folder: string): Promise<void> {
  const b = bridge();
  if (!b || !folder) return;
  const copied = await ask((token) => b.saveFolder(token, folder));
  if (copied) toast(fill(t('{n} files copied to the folder you chose.'), 'n', copied), 'info');
}

function base64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

async function offerBlob(href: string, name: string): Promise<void> {
  const b = bridge();
  if (!b) return;
  try {
    const blob = await (await fetch(href)).blob();
    const data = base64(new Uint8Array(await blob.arrayBuffer()));
    const kept = await ask((token) => b.saveData(token, name, blob.type || 'application/octet-stream', data));
    if (kept) toast(fill(t('Saved {name}.'), 'name', kept), 'info');
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), 'error');
  }
}

function paint(): void {
  const root = document.documentElement;
  const form = formFactor();
  if (root.getAttribute('data-platform') !== 'android') root.setAttribute('data-platform', 'android');
  if (root.getAttribute('data-form') !== form) root.setAttribute('data-form', form);
  root.toggleAttribute('data-keys', platform()?.keyboard === true);
}

export function mountAndroid(open: (name: string) => void): void {
  if (!onAndroid()) return;
  const w = window as Win;
  w.__formsurfaceAndroidDone = (token, text) => {
    const cb = waiting.get(token);
    waiting.delete(token);
    cb?.(text);
  };
  w.__formsurfaceOpen = (names) => { for (const name of names) open(name); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement): void {
    if (this.download && this.href.startsWith('blob:')) { void offerBlob(this.href, this.download); return; }
    click.call(this);
  };
  paint();
  window.addEventListener('form-platform', paint);
}
