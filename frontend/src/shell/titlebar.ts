import { setClass, setText, setTitle } from './dom';
import { t } from '../i18n';

type Win = ReturnType<typeof import('@tauri-apps/api/window').getCurrentWindow>;
type Edge = 'North' | 'South' | 'East' | 'West' | 'NorthEast' | 'NorthWest' | 'SouthEast' | 'SouthWest';
interface TitlebarState { own: boolean; desktop: boolean; setting: boolean }

const inTauri = (): boolean => '__TAURI_INTERNALS__' in window;
export const onLinuxDesktop = (): boolean => inTauri() && /Linux/.test(navigator.platform) && !/Android/.test(navigator.userAgent);

export class Titlebar {
  readonly state: TitlebarState = { own: document.documentElement.classList.contains('has-own-titlebar'), desktop: false, setting: false };
  private win: Promise<Win> | null = null;
  private maximized = false;
  onChange: () => void = () => undefined;

  constructor(private readonly bar: HTMLElement) {
    const caption = bar.querySelector<HTMLElement>('.fs-caption');
    caption?.addEventListener('click', (e) => {
      const act = (e.target as Element).closest<HTMLElement>('[data-cap]')?.dataset.cap;
      if (act === 'min') void this.use((w) => w.minimize());
      else if (act === 'max') void this.use((w) => w.toggleMaximize());
      else if (act === 'close') void this.use((w) => w.close());
    });
    document.querySelector('.fs-resize-edges')?.addEventListener('mousedown', (e) => {
      const edge = (e.target as Element).closest<HTMLElement>('[data-edge]');
      if (!edge || (e as MouseEvent).button !== 0) return;
      e.preventDefault();
      void this.use((w) => w.startResizeDragging(edge.dataset.edge as Edge));
    });
    const title = bar.querySelector<HTMLElement>('.fs-tb-title');
    const head = document.querySelector('title');
    if (title && head) {
      const sync = (): void => setText(title, document.title || 'FormSurface');
      new MutationObserver(sync).observe(head, { childList: true, characterData: true, subtree: true });
      sync();
    }
    for (const b of bar.querySelectorAll<HTMLElement>('.fs-caption-btn')) {
      const label = t(b.getAttribute('aria-label') ?? '');
      setTitle(b, label);
      b.setAttribute('aria-label', label);
    }
    window.addEventListener('resize', () => { if (this.state.own) void this.look(); });
    if (this.state.own) void this.look();
    if (inTauri() && !/Mac/.test(navigator.platform)) void this.ask('titlebar_get');
  }

  useDesktopTitlebar(on: boolean): Promise<void> { return this.ask('titlebar_set', { desktop: on }); }

  private async ask(cmd: string, args?: Record<string, unknown>): Promise<void> {
    try {
      const core = await import('@tauri-apps/api/core');
      Object.assign(this.state, await core.invoke<TitlebarState>(cmd, args));
    } catch { return; }
    const root = document.documentElement;
    setClass(root, 'has-own-titlebar', this.state.own);
    setClass(root, 'has-resize-edges', this.state.own && onLinuxDesktop());
    if (this.state.own) void this.look();
    this.onChange();
  }

  private use(act: (w: Win) => Promise<unknown>): Promise<void> {
    this.win ??= import('@tauri-apps/api/window').then((m) => m.getCurrentWindow());
    return this.win.then(act).then(() => undefined, () => undefined);
  }

  private async look(): Promise<void> {
    await this.use(async (w) => {
      const now = await w.isMaximized();
      if (now === this.maximized) return;
      this.maximized = now;
      setClass(document.documentElement, 'is-maximized', now);
      const max = this.bar.querySelector<HTMLElement>('[data-cap="max"]');
      if (!max) return;
      const label = t(now ? 'Restore' : 'Maximize');
      setTitle(max, label);
      max.setAttribute('aria-label', label);
    });
  }
}
