import '../styles/settings-window.css';
import { onLanguage, t } from '../i18n';
import { el, q, setClass, setHidden, setText } from './dom';
import { icon } from './icons';

const setAttr = (node: Element, name: string, value: string): void => { if (node.getAttribute(name) !== value) node.setAttribute(name, value); };

const RAIL_KEY = 'formsurface.prefsRailCollapsed';
const SPOT_KEY = 'formsurface.dialogSpots';
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface SettingsSection {
  id: string;
  title: string;
  glyph: string;
  body: HTMLElement;
}

interface Placed {
  title: string;
  tab: HTMLButtonElement;
  sec: HTMLElement;
  body: HTMLElement;
}

export class SettingsWindow {
  private readonly scrim: HTMLElement;
  private readonly frame: HTMLElement;
  private readonly head: HTMLElement;
  private readonly rail: HTMLElement;
  private readonly nav: HTMLElement;
  private readonly pages: HTMLElement;
  private readonly port: HTMLElement;
  private readonly shade: SVGPathElement;
  private readonly line: SVGPathElement;
  private readonly sections = new Map<string, Placed>();
  private readonly offset = { x: 0, y: 0 };
  private before: Element | null = null;
  private current = '';
  private wireRaf = 0;
  private spyRaf = 0;
  private spyMuted = 0;
  private wireD = '';
  private portY = Number.NaN;
  onOpen: (() => void) | null = null;

  constructor(sections: SettingsSection[]) {
    this.scrim = el(`<div class="cv-scrim fs-pw-scrim" hidden><div class="fs-pw" role="dialog" aria-modal="true" aria-labelledby="fs-pw-title">
<header class="fs-pw-head"><span class="fs-pw-headicon">${icon('settings', 16)}</span><h2 class="fs-pw-title" id="fs-pw-title">Preferences</h2><button type="button" class="icon-btn fs-pw-x" data-w="close" title="Close" aria-label="Close">${icon('close', 16)}</button></header>
<div class="fs-pw-pages"></div>
<footer class="fs-pw-foot"><button type="button" class="btn primary" data-w="close">Done</button></footer>
<div class="fs-pw-rail"><nav class="fs-pw-nav" role="tablist" aria-orientation="vertical" aria-label="Preferences"></nav><button type="button" class="fs-pw-fold" data-w="fold">${icon('foldRail', 16)}</button></div>
<svg class="fs-pw-wire" aria-hidden="true"><path class="fs-pw-wire-shade"></path><path class="fs-pw-wire-line"></path></svg>
<span class="fs-pw-port" aria-hidden="true"></span>
</div></div>`);
    this.frame = q(this.scrim, '.fs-pw');
    this.head = q(this.scrim, '.fs-pw-head');
    this.rail = q(this.scrim, '.fs-pw-rail');
    this.nav = q(this.scrim, '.fs-pw-nav');
    this.pages = q(this.scrim, '.fs-pw-pages');
    this.port = q(this.scrim, '.fs-pw-port');
    this.shade = q<SVGPathElement>(this.scrim, '.fs-pw-wire-shade');
    this.line = q<SVGPathElement>(this.scrim, '.fs-pw-wire-line');
    for (const s of sections) this.add(s);
    this.mark(sections[0].id);
    this.listen();
    this.bindMove();
    this.paintRail();
    document.getElementById('overlay-root')?.appendChild(this.scrim);
    onLanguage(() => {
      for (const s of this.sections.values()) s.tab.title = t(s.title);
      this.paintRail();
    });
  }

  get isOpen(): boolean {
    return !this.scrim.hidden;
  }

  open(section = ''): void {
    if (!this.isOpen) {
      this.before = document.activeElement;
      setHidden(this.scrim, false);
      this.expandGears(true);
      const { x, y } = this.offset;
      this.offset.x = 0;
      this.offset.y = 0;
      this.frame.style.translate = '';
      if (x || y) this.moveFrame(x, y);
      this.onOpen?.();
    }
    if (this.sections.has(section)) this.show(section, 'auto');
    this.sections.get(this.current)?.tab.focus({ preventScroll: true });
    this.queueWire();
  }

  close(): void {
    if (!this.isOpen) return;
    setHidden(this.scrim, true);
    this.expandGears(false);
    const back = this.before;
    this.before = null;
    if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  }

  private expandGears(on: boolean): void {
    for (const b of Array.from(document.querySelectorAll('[data-prefs-open]'))) setAttr(b, 'aria-expanded', String(on));
  }

  private add(s: SettingsSection): void {
    const tab = el<HTMLButtonElement>(`<button class="fs-pw-tab" type="button" role="tab" id="fs-pw-tab-${s.id}" aria-selected="false" tabindex="-1" data-section="${s.id}"><span class="fs-pw-tabicon">${icon(s.glyph, 18)}</span><span class="fs-pw-tablabel"></span></button>`);
    const sec = el(`<section class="fs-pw-sec" role="tabpanel" aria-labelledby="fs-pw-tab-${s.id}" data-section="${s.id}"><button class="fs-pw-sechead" type="button" aria-expanded="true"><span class="fs-pw-secicon">${icon(s.glyph, 16)}</span><span class="fs-pw-seclabel"></span><span class="fs-pw-chev">${icon('chevronRight', 16)}</span></button><div class="fs-pw-secbody"></div></section>`);
    setText(q(tab, '.fs-pw-tablabel'), t(s.title));
    setText(q(sec, '.fs-pw-seclabel'), t(s.title));
    tab.title = t(s.title);
    const body = q(sec, '.fs-pw-secbody');
    body.appendChild(s.body);
    q(sec, '.fs-pw-sechead').addEventListener('click', () => this.fold(s.id));
    this.nav.appendChild(tab);
    this.pages.appendChild(sec);
    this.sections.set(s.id, { title: s.title, tab, sec, body });
  }

  private listen(): void {
    this.scrim.addEventListener('click', (e) => {
      const what = (e.target as Element).closest<HTMLElement>('[data-w]')?.dataset.w;
      if (what === 'close') this.close();
      if (what === 'fold') {
        try {
          localStorage.setItem(RAIL_KEY, this.frame.classList.contains('is-rail-collapsed') ? '0' : '1');
        } catch {
          void 0;
        }
        this.paintRail();
      }
    });
    this.scrim.addEventListener('pointerdown', (e) => {
      if (e.target === this.scrim) this.close();
    });
    this.scrim.addEventListener('keydown', (e) => this.key(e));
    this.nav.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-section]')?.dataset.section;
      if (id) this.show(id, 'smooth');
    });
    this.nav.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
      e.preventDefault();
      const ids = [...this.sections.keys()];
      const at = ids.indexOf(this.current);
      const id = e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : ids[(at + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length];
      this.show(id, 'smooth');
      this.sections.get(id)?.tab.focus({ preventScroll: true });
    });
    this.pages.addEventListener('scroll', () => this.queueSpy(), { passive: true });
    new ResizeObserver(() => this.queueWire()).observe(this.frame);
    window.addEventListener('resize', () => {
      if (!this.isOpen) return;
      this.moveFrame(this.offset.x, this.offset.y);
      this.queueWire();
    });
  }

  private key(e: KeyboardEvent): void {
    if (e.key === 'Escape' || ((e.metaKey || e.ctrlKey) && e.key === ',')) {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    if (e.key === 'Tab') {
      const items = Array.from(this.frame.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((n) => n.offsetParent !== null);
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
    e.stopPropagation();
  }

  private paintRail(): void {
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(RAIL_KEY) === '1';
    } catch {
      collapsed = false;
    }
    setClass(this.frame, 'is-rail-collapsed', collapsed);
    const fold = q(this.scrim, '[data-w="fold"]');
    const text = collapsed ? t('Expand tabs') : t('Collapse tabs');
    setAttr(fold, 'title', text);
    setAttr(fold, 'aria-label', text);
    setAttr(fold, 'aria-expanded', String(!collapsed));
    this.queueWire();
  }

  private show(id: string, behavior: ScrollBehavior): void {
    const s = this.sections.get(id);
    if (!s) return;
    this.mark(id);
    if (s.body.hidden) this.fold(id);
    const zoom = this.zoom();
    const top = (s.sec.getBoundingClientRect().top - this.pages.getBoundingClientRect().top) / zoom + this.pages.scrollTop - 12;
    this.spyMuted = performance.now() + 700;
    this.pages.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : behavior });
  }

  private mark(id: string): void {
    if (this.current === id) return;
    this.current = id;
    for (const [sid, s] of this.sections) {
      const on = sid === id;
      setClass(s.sec, 'is-current', on);
      setClass(s.tab, 'is-active', on);
      setAttr(s.tab, 'aria-selected', String(on));
      setAttr(s.tab, 'tabindex', on ? '0' : '-1');
    }
    this.queueWire();
  }

  private fold(id: string): void {
    const s = this.sections.get(id);
    if (!s) return;
    const folded = !s.body.hidden;
    setHidden(s.body, folded);
    setClass(s.sec, 'is-folded', folded);
    setAttr(q(s.sec, '.fs-pw-sechead'), 'aria-expanded', String(!folded));
    this.queueWire();
    this.queueSpy();
  }

  private queueSpy(): void {
    if (this.spyRaf) return;
    this.spyRaf = requestAnimationFrame(() => {
      this.spyRaf = 0;
      const pages = this.pages;
      if (!pages.clientHeight || performance.now() < this.spyMuted) return;
      const list = [...this.sections.entries()];
      const edge = pages.getBoundingClientRect().top + 24;
      let best = list[0][0];
      for (const [id, s] of list) if (s.sec.getBoundingClientRect().top <= edge) best = id;
      if (pages.scrollHeight > pages.clientHeight + 4 && pages.scrollTop + pages.clientHeight >= pages.scrollHeight - 2) best = list[list.length - 1][0];
      this.mark(best);
    });
  }

  private zoom(): number {
    return this.frame.offsetWidth ? this.frame.getBoundingClientRect().width / this.frame.offsetWidth : 1;
  }

  private queueWire(): void {
    if (this.wireRaf) return;
    this.wireRaf = requestAnimationFrame(() => {
      this.wireRaf = 0;
      this.drawWire();
    });
  }

  private drawWire(): void {
    const tab = this.sections.get(this.current)?.tab;
    const F = this.frame.getBoundingClientRect();
    if (!this.isOpen || !tab || !F.width) return;
    const zoom = this.zoom();
    const N = this.nav.getBoundingClientRect();
    let T = tab.getBoundingClientRect();
    if (T.top < N.top || T.bottom > N.bottom) {
      this.nav.scrollTop += (T.top < N.top ? T.top - N.top : T.bottom - N.bottom) / zoom + (T.top < N.top ? -6 : 6);
      T = tab.getBoundingClientRect();
    }
    const R = this.rail.getBoundingClientRect();
    const portY = Math.round((this.head.getBoundingClientRect().bottom - F.top) / zoom);
    const sx = Math.round((T.right - F.left) / zoom);
    const ty = Math.round((T.top - F.top + T.height / 2) / zoom);
    const rr = (R.right - F.left) / zoom;
    const trunk = Math.round(rr - rr * 0.45);
    const dy = portY - ty;
    const r = 10;
    const dir = dy > 0 ? 1 : -1;
    const d = Math.abs(dy) < 2 * r
      ? `M ${sx} ${ty} H ${trunk} V ${portY} H -7`
      : `M ${sx} ${ty} H ${trunk - r} a ${r} ${r} 0 0 ${dir > 0 ? 1 : 0} ${r} ${dir * r} V ${portY - dir * r} a ${r} ${r} 0 0 ${dir > 0 ? 0 : 1} ${r} ${dir * r} H -7`;
    if (d !== this.wireD) {
      this.wireD = d;
      this.shade.setAttribute('d', d);
      this.line.setAttribute('d', d);
    }
    if (portY !== this.portY) {
      this.portY = portY;
      this.port.style.transform = `translateY(${portY}px)`;
    }
  }

  private bindMove(): void {
    try {
      const kept = JSON.parse(localStorage.getItem(SPOT_KEY) ?? 'null') as { x?: unknown; y?: unknown } | null;
      if (typeof kept?.x === 'number' && typeof kept.y === 'number') {
        this.offset.x = kept.x;
        this.offset.y = kept.y;
      }
    } catch {
      void 0;
    }
    this.head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
      const at = { ...this.offset };
      const zoom = this.zoom();
      const move = (ev: PointerEvent): void => this.moveFrame(at.x + (ev.clientX - e.clientX) / zoom, at.y + (ev.clientY - e.clientY) / zoom);
      const up = (): void => {
        this.head.removeEventListener('pointermove', move);
        this.head.removeEventListener('pointerup', up);
        this.head.removeEventListener('pointercancel', up);
        try {
          localStorage.setItem(SPOT_KEY, JSON.stringify(this.offset));
        } catch {
          return;
        }
      };
      this.head.setPointerCapture(e.pointerId);
      this.head.addEventListener('pointermove', move);
      this.head.addEventListener('pointerup', up);
      this.head.addEventListener('pointercancel', up);
    });
  }

  private moveFrame(x: number, y: number): void {
    const r = this.frame.getBoundingClientRect();
    if (!r.width) return;
    const zoom = this.zoom();
    const S = this.scrim.getBoundingClientRect();
    const left = (r.left - S.left) / zoom - this.offset.x;
    const top = (r.top - S.top) / zoom - this.offset.y;
    const nx = Math.min(Math.max(x, 48 - r.width / zoom - left), S.width / zoom - 48 - left);
    const ny = Math.min(Math.max(y, -top), S.height / zoom - 44 - top);
    this.offset.x = nx;
    this.offset.y = ny;
    this.frame.style.translate = nx || ny ? `${nx}px ${ny}px` : '';
  }
}
