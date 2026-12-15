import '../styles/shell.css';
import '../styles/chat.css';
import '../dock/dock.css';
import '../styles/dock-tokens.css';
import '../styles/assistant.css';
import { Dock } from '../dock/dock';
import type { DockAppTab } from '../dock/adapter';
import { mountAssistant } from './assistant';
import { providersSection } from './providers-prefs';
import { onAndroid } from './android';
import { mountTermux } from './termux';
import { mountOllama } from './ollama-tab';
import { formsurfaceDock, type AgentKind } from './dock-adapter';
import { api } from './api';
import { Commands, comboOf, formatKeys, type Command } from './commands';
import { el, isMac, q, revealApp, setClass, setHidden, setText } from './dom';
import { events } from './events';
import { icon } from './icons';
import { MenuBar, type MenuDef, type MenuItem } from './menu';
import { NativeMenus, isMacDesktop, textFieldFocused, wantsNativeMenus } from './native-menu';
import { Titlebar, onLinuxDesktop } from './titlebar';
import { toast } from './toast';
import { CommandPalette } from './command-palette';
import { Dialog } from './dialog';
import { DEMOS } from './demos';
import { homePrefs, isHomeOpen, showHome } from './home';
import { currentTheme, pickerThemes, setTheme } from './themes';
import { language, languages, onLanguage, setLanguage, t, type Lang } from '../i18n';
import { mountColorWheel } from '../ui/color-wheel';
import { thirdPartyNotices } from './notices';
import { VERSION } from '../version';
import { UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS, readScale, setScale, syncScale, zoomIn, zoomOut, zoomReset } from './ui-scale';

const SHORTCUTS_KEY = 'formsurface.shortcuts';
const TAB_KEY = 'formsurface.panelTab';
const FOLD_KEY = 'formsurface.folded';
const PANEL_KEY = 'formsurface.panel';
const SWATCH_KEY = 'formsurface.swatches';
const SWATCH_LOCK_KEY = 'formsurface.swatchesLocked';
const SWATCHES = 12;
const HOME_MENU = new Set(['file.home', 'file.open', 'file.preferences', 'file.exit', 'edit.palette', 'edit.shortcuts', 'view.zoomIn', 'view.zoomOut', 'view.actualSize', 'agent.connect', 'help.about']);
const FIELD_KEYS = new Set(['edit.cut', 'edit.copy', 'edit.paste', 'edit.selectAll']);
const ANDROID_OFF = /^(view\.newTerminal|agent\.(claude|chat|codex|opencode|grok|cursor|antigravity|ollama|link|connect|install\.))/;
const ANDROID_WHY = 'Not available on Android: agents run in Termux, from the Termux tab of the dock';
const ANDROID_EXTERNAL = 'Not available on Android: FormSurface cannot open a layer in another app there';
const inTauri = (): boolean => '__TAURI_INTERNALS__' in window;

interface DesktopEntry { outcome: string; appimage: boolean; enabled: boolean; path: string }

async function desktopEntry(): Promise<DesktopEntry | null> {
  if (!inTauri()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<DesktopEntry>('desktop_entry_status');
  } catch { return null; }
}

async function setDesktopEntry(on: boolean): Promise<DesktopEntry> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopEntry>('desktop_entry_set', { on });
}

const byId = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
const click = (id: string): void => { byId(id)?.click(); };
const pressed = (id: string): boolean => byId(id)?.getAttribute('aria-pressed') === 'true';

function read<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { return; }
}

function setSelect(id: string, value: string): void {
  const s = byId<HTMLSelectElement>(id);
  if (!s || s.value === value) return;
  s.value = value;
  s.dispatchEvent(new Event('change', { bubbles: true }));
}

function nudgeBrush(factor: number): void {
  const input = byId<HTMLInputElement>('b-size');
  if (!input) return;
  input.value = String(Math.max(2, Math.min(400, Math.round(Number(input.value) * factor))));
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function select(kind: 'lasso' | 'rect', limit: boolean): void {
  byId('canvas')?.dispatchEvent(new CustomEvent('fs-select', { detail: { kind, limit } }));
}

function hidePart(mode: number, isolate: boolean): void {
  byId('canvas')?.dispatchEvent(new CustomEvent('fs-hide-part', { detail: { mode, isolate } }));
}

async function pickColor(): Promise<void> {
  const Picker = (window as unknown as { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper;
  const input = byId<HTMLInputElement>('c-color');
  if (!Picker || !input) return;
  try {
    const { sRGBHex } = await new Picker().open();
    input.value = sRGBHex;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  } catch { return; }
}

function fail(err: unknown): void {
  const msg = byId('status');
  if (!msg) return;
  setText(msg, err instanceof Error ? err.message : String(err));
  setClass(msg, 'error', true);
}

const SAMPLES: Array<[string, string]> = [
  ['sphere', 'Sphere'], ['knot', 'Torus Knot'], ['torus', 'Torus'], ['capsule', 'Capsule'],
  ['sets', 'Figure with Three Texture Sets'], ['pair', 'Sphere Pair with High-Poly'], ['uv2', 'Sphere with a second UV channel'],
];

const INSTALLS: Array<[string, string]> = [['claude', 'Claude Code'], ['codex', 'Codex'], ['opencode', 'OpenCode'], ['grok', 'Grok Build'], ['cursor', 'Cursor'], ['antigravity', 'Antigravity'], ['ollama', 'Ollama']];

const PANEL_TABS: Array<{ id: string; label: string; sections: string[] }> = [
  { id: 'paint', label: 'Paint', sections: ['Brush', 'Symmetry', 'Stencil', 'Path', 'Text', 'Material'] },
  { id: 'layers', label: 'Layers', sections: ['Texture sets', 'Layers', 'Intelligent materials', 'Fill layer', 'Filter layer'] },
  { id: 'bake', label: 'Bake', sections: ['Baking', 'Base material'] },
  { id: 'display', label: 'Display', sections: ['Display', 'Post effects', 'Resources'] },
  { id: 'export', label: 'Export', sections: ['Export', 'Python'] },
];

export class Shell {
  readonly commands = new Commands();
  private readonly dock: Dock<AgentKind>;
  private readonly app: HTMLElement;
  private palette: CommandPalette | null = null;
  private tab = read<string>(TAB_KEY, 'paint');
  private readonly folded = new Set(read<string[]>(FOLD_KEY, []));
  private readonly sections = new Map<string, { node: HTMLElement; tab: string }>();
  private readonly tabButtons = new Map<string, HTMLButtonElement>();
  private readonly menuList: MenuDef[];
  private readonly menuBar: MenuBar;
  private native: NativeMenus | null = null;
  private quitDialog: Dialog | null = null;
  private readonly ownTabs: DockAppTab[];
  private readonly titlebar: Titlebar;
  unsavedWork: () => boolean = () => false;

  constructor() {
    this.app = q(document, '.app');
    this.titlebar = new Titlebar(q(this.app, '.topbar'));
    this.ownTabs = [{ id: 'assistant', label: t('Assistant'), icon: icon('sparkle', 14), mount: (host) => mountAssistant(host, this.commands, () => this.menuList, () => void this.preferences()) }];
    if (onAndroid()) {
      this.ownTabs.push({ id: 'termux', label: 'Termux', icon: icon('terminal', 14), mount: mountTermux },
        { id: 'ollama', label: 'Ollama', icon: icon('agent', 14), mount: (host) => mountOllama(host, () => void this.preferences()) });
      this.commands.blocked = (cmd) => (ANDROID_OFF.test(cmd.id) ? t(ANDROID_WHY) : cmd.id === 'layer.editExternal' ? t(ANDROID_EXTERNAL) : '');
    }
    this.dock = new Dock(formsurfaceDock({
      ownTabs: () => this.ownTabs,
      linkAgent: () => this.linkAgent(),
      context: () => {
        const set = document.querySelector('.set-row.active .name')?.textContent ?? '';
        const layer = document.querySelector('.layer.active .name')?.textContent ?? '';
        const parts = [set && `texture set ${set}`, layer && `active layer ${layer}`].filter(Boolean).join(', ');
        return parts ? `FormSurface window: ${parts}` : '';
      },
      fail,
      claude: (prompt, resume) => this.dock.claude(prompt, resume),
    }));
    this.dock.onTab = () => this.native?.refresh();
    this.dock.mount(this.app, q(this.app, ':scope > .status'));
    this.register();
    this.registerShell();
    this.loadKeys();
    this.buildPanel();
    this.menuList = this.menus();
    this.menuBar = new MenuBar(q(document, '.cv-menubar'), this.commands, this.menuList);
    this.startNativeMenus();
    void this.listenShell();
    document.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd]');
      if (b?.dataset.cmd) { e.preventDefault(); this.commands.run(b.dataset.cmd); }
    });
    document.addEventListener('keydown', (e) => {
      const b = e.target instanceof HTMLElement && e.target.matches('[data-cmd][role="button"]') ? e.target : null;
      if (b?.dataset.cmd && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.commands.run(b.dataset.cmd); }
    });
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    events.start();
    void this.desktopEntryNotice();
  }

  private async desktopEntryNotice(): Promise<void> {
    const entry = await desktopEntry();
    if (entry?.outcome !== 'added') return;
    toast(t('FormSurface was added to your applications menu. You can remove it now or turn this off at any time in Preferences.'), 'info',
      { label: t('Remove'), run: () => { void setDesktopEntry(false).catch(fail); } });
  }

  private menus(): MenuDef[] {
    const sample: MenuItem = { label: 'Sample Mesh', items: SAMPLES.map(([id]) => `file.sample.${id}`) };
    const exit: MenuItem[] = inTauri() ? ['-', 'file.exit'] : [];
    const titlebar: MenuItem[] = onLinuxDesktop() ? ['-', 'view.desktopTitlebar'] : [];
    const demos: MenuItem[] = DEMOS.length ? [{ label: 'Demos', items: DEMOS.map((d) => d.command) }] : [];
    return [
      { label: 'File', items: ['file.home', '-', 'file.open', sample, '-', 'file.save', 'file.screenshot', '-', 'file.exportMaps', 'file.exportMesh', '-', 'file.close', ...exit] },
      { label: 'Edit', items: ['edit.undo', 'edit.redo', '-', 'edit.cut', 'edit.copy', 'edit.paste', 'edit.selectAll', '-', 'edit.palette', 'edit.shortcuts', 'file.preferences'] },
      { label: 'Tools', items: ['tool.paint', 'tool.erase', 'tool.clone', 'tool.polyfill', 'tool.path', '-', 'tool.mirror', 'tool.quickMask', '-', 'tool.lassoFill', 'tool.rectFill', 'tool.lassoLimit', 'tool.rectLimit', '-', 'tool.brushBigger', 'tool.brushSmaller', 'tool.pickColor'] },
      { label: 'Layer', items: ['layer.addPaint', 'layer.addFill', 'layer.addFillBlack', 'layer.addFilter', 'layer.addFolder', '-', 'layer.maskBlack', 'layer.maskWhite', 'layer.maskNone', '-', 'layer.pickUnderCursor', '-', 'layer.mergeDown', 'layer.flattenFolder', 'layer.flatten', '-', 'layer.export', 'layer.exportMask', 'layer.editExternal', '-', 'layer.delete'] },
      { label: 'Bake', items: ['bake.mesh', 'bake.loadHigh', 'bake.high'] },
      { label: 'Agent', items: ['view.terminal', 'view.newTerminal', 'agent.claude', 'agent.chat', 'agent.codex', 'agent.opencode', 'agent.grok', 'agent.cursor', 'agent.antigravity', 'agent.ollama', '-', 'agent.link', 'agent.connect', '-', ...INSTALLS.map(([kind]) => `agent.install.${kind}`)] },
      { label: 'View', items: ['view.frame', 'view.2d', '-', 'view.hidePart', 'view.hideIsland', 'view.isolatePart', 'view.showParts', '-', 'view.render', '-', 'view.zoomIn', 'view.zoomOut', 'view.actualSize', ...titlebar] },
      { label: 'Window', items: [...PANEL_TABS.map((p) => `view.tab.${p.id}`), 'view.panel', '-', 'window.assistant', ...(onAndroid() ? ['window.termux', 'window.ollama'] : []), '-', { label: 'Theme', items: pickerThemes().map(([id]) => `window.theme.${id}`) }] },
      { label: 'Help', items: [...demos, 'edit.shortcuts', 'agent.connect', '-', 'help.about'] },
    ];
  }

  private registerShell(): void {
    const edit = (action: 'cut' | 'copy' | 'selectAll'): void => { document.execCommand(action); };
    const paste = (): void => {
      if (document.execCommand('paste')) return;
      void navigator.clipboard?.readText().then((text) => { if (text && textFieldFocused()) document.execCommand('insertText', false, text); }).catch(() => undefined);
    };
    const selected = (): boolean => textFieldFocused() || !(document.getSelection()?.isCollapsed ?? true);
    this.commands.add(
      { id: 'edit.cut', label: 'Cut', keys: ['Mod+X'], enabled: textFieldFocused, run: () => edit('cut') },
      { id: 'edit.copy', label: 'Copy', keys: ['Mod+C'], enabled: selected, run: () => edit('copy') },
      { id: 'edit.paste', label: 'Paste', keys: ['Mod+V'], enabled: textFieldFocused, run: paste },
      { id: 'edit.selectAll', label: 'Select All', keys: ['Mod+A'], enabled: textFieldFocused, run: () => edit('selectAll') },
      { id: 'file.exit', label: 'Exit', keys: inTauri() && !isMacDesktop() ? ['Mod+Q'] : [], enabled: inTauri, run: () => { void import('@tauri-apps/api/window').then((m) => m.getCurrentWindow().close()).catch(fail); } },
      { id: 'view.desktopTitlebar', label: "Use the Desktop's Titlebar", enabled: () => this.titlebar.state.setting, checked: () => this.titlebar.state.desktop,
        run: () => { void this.titlebar.useDesktopTitlebar(!this.titlebar.state.desktop); } },
      ...pickerThemes().map(([id, label]) => ({ id: `window.theme.${id}`, label, checked: () => currentTheme() === id, run: () => setTheme(id) })),
    );
  }

  private startNativeMenus(): void {
    if (!wantsNativeMenus()) return;
    const native = new NativeMenus(this.commands, () => this.menuList);
    native.allow = (id) => !isHomeOpen() || HOME_MENU.has(id) || id.startsWith('window.theme.') || DEMOS.some((d) => d.command === id);
    this.native = native;
    void native.build().catch(() => undefined);
    onLanguage(() => { void native.build(true).catch(() => undefined); });
  }

  private async listenShell(): Promise<void> {
    if (!inTauri()) return;
    try {
      const { listen } = await import('@tauri-apps/api/event');
      const { invoke } = await import('@tauri-apps/api/core');
      await listen('formsurface://exit-requested', () => this.exitRequested());
      await invoke('listen_for_exit');
    } catch { return; }
  }

  private exitRequested(): void {
    const leave = (): void => { void import('@tauri-apps/api/core').then((m) => m.invoke('confirm_exit', {})).catch(fail); };
    if (!this.unsavedWork()) { leave(); return; }
    if (this.quitDialog?.scrim.isConnected) return;
    const d = new Dialog('Exit');
    d.body.appendChild(el('<div class="fs-form"><p>Painting that is not saved is lost.</p></div>'));
    d.action('Cancel', () => d.close(), false);
    d.action('Exit', () => { d.close(); leave(); }, true);
    this.quitDialog = d;
    d.open();
  }

  private register(): void {
    const c = this.commands;
    const btn = (id: string, label: string, target: string, keys?: string[], extra: Partial<Command> = {}): Command => ({ id, label, keys, run: () => click(target), ...extra });
    c.add(
      { id: 'file.home', label: 'Home', keys: ['Alt+Mod+H'], icon: 'home', run: () => showHome() },
      { id: 'file.close', label: 'Close Project', keys: inTauri() ? ['Mod+W'] : [], run: () => { byId('canvas')?.dispatchEvent(new Event('fs-close-project')); } },
      { id: 'home.showAtLaunch', label: 'Show Home Screen at Launch', checked: () => homePrefs.autoShow(), run: () => homePrefs.setAutoShow(!homePrefs.autoShow()) },
      { id: 'home.showOnLastClose', label: 'Show Home Screen When the Last Document Closes', checked: () => homePrefs.afterClose(), run: () => homePrefs.setAfterClose(!homePrefs.afterClose()) },
      ...DEMOS.map((d) => ({ id: d.command, label: d.label, run: () => { byId('canvas')?.dispatchEvent(new CustomEvent('fs-demo', { detail: d.id })); } })),
      btn('file.open', 'Open Mesh...', 'open-mesh', ['Mod+O']),
      ...SAMPLES.map(([id, label]) => ({ id: `file.sample.${id}`, label, run: () => (document.querySelector<HTMLElement>(`[data-sample="${id}"]`))?.click() })),
      btn('file.save', 'Save Project', 'save-project', ['Mod+S']),
      btn('file.screenshot', 'Save Screenshot', 'screenshot', ['Shift+Mod+S']),
      btn('file.exportMaps', 'Export Texture Maps', 'export', ['Shift+Mod+E']),
      btn('file.exportMesh', 'Export Mesh (OBJ)', 'x-mesh'),
      { id: 'file.preferences', label: 'Preferences...', keys: ['Mod+,'], run: () => void this.preferences() },
      btn('edit.undo', 'Undo', 'undo', ['Mod+Z']),
      btn('edit.redo', 'Redo', 'redo', ['Shift+Mod+Z', 'Mod+Y']),
      { id: 'edit.palette', label: 'Command Palette...', keys: ['Mod+K', 'Shift+Mod+P'], run: () => this.openPalette() },
      { id: 'edit.shortcuts', label: 'Keyboard Shortcuts...', keys: ['Mod+/'], run: () => this.shortcuts() },
      btn('tool.paint', 'Paint', 'tool-paint', ['B'], { checked: () => pressed('tool-paint') }),
      btn('tool.erase', 'Eraser', 'tool-erase', ['E'], { checked: () => pressed('tool-erase') }),
      btn('tool.clone', 'Clone', 'tool-clone', ['C'], { checked: () => pressed('tool-clone') }),
      btn('tool.polyfill', 'Polygon Fill', 'tool-polyfill', ['P'], { checked: () => pressed('tool-polyfill') }),
      btn('tool.path', 'Path', 'tool-path', ['L'], { checked: () => pressed('tool-path') }),
      btn('tool.mirror', 'Mirror X Symmetry', 'tool-mirror', ['M'], { checked: () => pressed('tool-mirror') }),
      { id: 'tool.quickMask', label: 'Toggle Quick Mask', keys: ['T'], run: () => setSelect('qm-mode', byId<HTMLSelectElement>('qm-mode')?.value === '1' ? '2' : '1') },
      { id: 'tool.brushBigger', label: 'Increase Brush Size', keys: [']'], run: () => nudgeBrush(1.15) },
      { id: 'tool.brushSmaller', label: 'Decrease Brush Size', keys: ['['], run: () => nudgeBrush(0.87) },
      { id: 'tool.lassoFill', label: 'Lasso Fill', keys: ['Q'], run: () => select('lasso', false) },
      { id: 'tool.rectFill', label: 'Rectangle Fill', keys: ['Shift+Q'], run: () => select('rect', false) },
      { id: 'tool.lassoLimit', label: 'Limit Strokes to Lasso', keys: ['Alt+Q'], run: () => select('lasso', true) },
      { id: 'tool.rectLimit', label: 'Limit Strokes to Rectangle', keys: ['Alt+Shift+Q'], run: () => select('rect', true) },
      { id: 'tool.pickColor', label: 'Pick Paint Color from Screen', keys: ['I'], enabled: () => 'EyeDropper' in window, run: () => void pickColor() },
      btn('layer.addPaint', 'Add Paint Layer', 'layer-add', ['Shift+Mod+N']),
      btn('layer.addFill', 'Add Fill Layer', 'layer-add-fill', ['Shift+Mod+F']),
      { id: 'layer.addFillBlack', label: 'Add Fill Layer with Black Mask', keys: ['Alt+Shift+Mod+F'], run: () => { click('layer-add-fill'); setSelect('l-mask', 'black'); } },
      btn('layer.addFilter', 'Add Filter Layer', 'layer-add-filter'),
      btn('layer.addFolder', 'Add Folder', 'layer-add-folder', ['Mod+G']),
      { id: 'layer.maskBlack', label: 'Add Black Mask', keys: ['Alt+Mod+M'], run: () => setSelect('l-mask', 'black') },
      { id: 'layer.maskWhite', label: 'Add White Mask', run: () => setSelect('l-mask', 'white') },
      { id: 'layer.maskNone', label: 'Remove Mask', run: () => setSelect('l-mask', 'none') },
      btn('layer.mergeDown', 'Merge Down', 'l-merge', ['Mod+E']),
      btn('layer.flattenFolder', 'Flatten Folder', 'l-flatten-folder'),
      btn('layer.flatten', 'Flatten Stack', 'l-flatten'),
      btn('layer.export', 'Export Layer', 'l-export'),
      btn('layer.exportMask', 'Export Mask', 'l-mask-export'),
      btn('layer.delete', 'Delete Layer', 'layer-delete', ['Mod+Backspace']),
      { id: 'layer.editExternal', label: 'Edit Layer in External App...', keys: ['Alt+Mod+E'], run: () => { byId('canvas')?.dispatchEvent(new Event('fs-edit-external')); } },
      { id: 'layer.pickUnderCursor', label: 'Select Layer Under Cursor', keys: ['Shift+S'], run: () => { byId('canvas')?.dispatchEvent(new Event('fs-pick-layer')); } },
      btn('bake.mesh', 'Bake Mesh Maps', 'k-bake', ['Shift+Mod+B']),
      btn('bake.loadHigh', 'Load High-Poly Mesh...', 'k-high-load'),
      btn('bake.high', 'Bake Maps from High-Poly', 'k-bake-high'),
      btn('view.frame', 'Frame Mesh', 'frame', ['F']),
      btn('view.2d', '2D View', 'view-2d', ['U'], { checked: () => pressed('view-2d') }),
      btn('view.render', 'Render to File', 'd-render'),
      { id: 'view.hidePart', label: 'Hide Part Under Cursor', keys: ['H'], run: () => hidePart(2, false) },
      { id: 'view.hideIsland', label: 'Hide UV Island Under Cursor', keys: ['Shift+H'], run: () => hidePart(3, false) },
      { id: 'view.isolatePart', label: 'Isolate Part Under Cursor', keys: ['Alt+Shift+H'], run: () => hidePart(2, true) },
      { id: 'view.showParts', label: 'Show All Parts', keys: ['Alt+H'], run: () => { byId('canvas')?.dispatchEvent(new Event('fs-show-parts')); } },
      { id: 'view.zoomIn', label: 'Zoom In', keys: ['Mod+=', 'Shift+Mod+='], run: () => void zoomIn() },
      { id: 'view.zoomOut', label: 'Zoom Out', keys: ['Mod+-'], run: () => void zoomOut() },
      { id: 'view.actualSize', label: 'Actual Size', keys: ['Mod+0'], run: () => void zoomReset() },
      ...PANEL_TABS.map((p, i) => ({ id: `view.tab.${p.id}`, label: `${p.label} Panel`, keys: [`Alt+${i + 1}`], checked: () => this.tab === p.id, run: () => this.showTab(p.id) })),
      { id: 'view.panel', label: 'Show Properties Panel', keys: ['Mod+\\'], checked: () => !this.app.classList.contains('is-panel-hidden'), run: () => this.togglePanel() },
      { id: 'view.terminal', label: 'Terminal', keys: ['Mod+J'], checked: () => this.dock.isOpen(), run: () => this.dock.toggle() },
      { id: 'view.newTerminal', label: 'New Terminal', run: () => void this.dock.newTerminal() },
      { id: 'agent.claude', label: 'Claude Code', keys: ['Shift+Mod+J'], checked: () => this.dock.isShowing('claude'), run: () => void this.dock.show('claude') },
      { id: 'agent.chat', label: 'Chat with Claude', keys: ['Alt+Mod+J'], checked: () => this.dock.isShowing('chat'), run: () => { this.linkAgent(); void this.dock.show('chat'); } },
      { id: 'agent.codex', label: 'Codex', checked: () => this.dock.isShowing('codex'), run: () => void this.dock.show('codex') },
      { id: 'agent.cursor', label: 'Cursor', checked: () => this.dock.isShowing('cursor'), run: () => void this.dock.show('cursor') },
      { id: 'agent.antigravity', label: 'Antigravity', checked: () => this.dock.isShowing('antigravity'), run: () => void this.dock.show('antigravity') },
      { id: 'agent.grok', label: 'Grok Build', checked: () => this.dock.isShowing('grok'), run: () => void this.dock.show('grok') },
      { id: 'agent.opencode', label: 'OpenCode', checked: () => this.dock.isShowing('opencode'), run: () => void this.dock.show('opencode') },
      { id: 'agent.ollama', label: 'Ollama', checked: () => this.dock.isShowing('ollama'), run: () => void this.dock.show('ollama') },
      ...INSTALLS.map(([kind, name]) => ({ id: `agent.install.${kind}`, label: `Install ${name}`, run: () => void this.dock.install(kind) })),
      btn('agent.link', 'Agent Link', 'agent-link', undefined, { checked: () => pressed('agent-link') }),
      { id: 'agent.connect', label: 'Connect an Outside Agent...', run: () => this.connectHelp() },
      { id: 'window.termux', label: 'Termux Agents', enabled: onAndroid, run: () => this.showOwnTab('termux') },
      { id: 'window.ollama', label: 'Ollama by Address', enabled: onAndroid, run: () => this.showOwnTab('ollama') },
      { id: 'window.assistant', label: 'Assistant', description: "Opens the Assistant in the agent dock: it runs FormSurface's own commands with the provider chosen in Preferences, Providers.", run: () => this.showOwnTab('assistant') },
      { id: 'help.about', label: 'About FormSurface', run: () => this.about() },
    );
  }

  private loadKeys(): void {
    const saved = read<Record<string, string[]>>(SHORTCUTS_KEY, {});
    for (const [id, keys] of Object.entries(saved)) if (Array.isArray(keys)) this.commands.setKeys(id, keys);
    this.syncTitles();
  }

  private syncTitles(): void {
    for (const node of document.querySelectorAll<HTMLElement>('[data-cmd]')) {
      const cmd = this.commands.get(node.dataset.cmd ?? '');
      if (!cmd) continue;
      const keys = this.commands.keyLabel(cmd);
      const label = t(this.commands.label(cmd));
      node.title = keys ? `${label} (${keys})` : label;
      node.setAttribute('aria-label', label);
    }
  }

  private linkAgent(): void {
    if (!pressed('agent-link')) click('agent-link');
  }

  private showOwnTab(id: string): void {
    const at = this.ownTabs.findIndex((tab) => tab.id === id);
    if (at < 0) return;
    if (!this.dock.isOpen()) this.dock.toggle(true, 'none');
    this.app.querySelectorAll<HTMLElement>('.ft-dock-tab.is-app')[at]?.click();
  }

  private typing(e: KeyboardEvent): boolean {
    const target = e.target as HTMLElement | null;
    if (!target) return false;
    if (target.closest('.cv-dialog, .cv-palette')) return true;
    if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
    return target.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'color', 'button'].includes((target as HTMLInputElement).type);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.isComposing || ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
    if (this.dock.keeps(e)) return;
    if (this.menuBar.isOpen || (e.target instanceof Element && e.target.closest('.cv-menubar'))) return;
    const cmd = this.commands.forEvent(e);
    if (!cmd || FIELD_KEYS.has(cmd.id)) return;
    if (isHomeOpen() && !['file.home', 'file.open', 'file.preferences', 'edit.palette', 'edit.shortcuts', 'view.zoomIn', 'view.zoomOut', 'view.actualSize'].includes(cmd.id)) return;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (this.typing(e) && (plain || !['edit.palette', 'view.terminal', 'agent.claude', 'agent.chat'].includes(cmd.id))) return;
    if (document.querySelector('.cv-scrim:not([hidden])') && cmd.id !== 'edit.palette') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat && !['edit.undo', 'edit.redo', 'tool.brushBigger', 'tool.brushSmaller'].includes(cmd.id)) return;
    this.commands.run(cmd.id);
    this.native?.refresh();
  }

  private buildPanel(): void {
    const panel = q(document, '.panel');
    const strip = el<HTMLElement>('<div class="fs-tabs" role="tablist" aria-label="Panels"></div>');
    for (const p of PANEL_TABS) {
      const b = el<HTMLButtonElement>(`<button type="button" class="fs-tab" role="tab" data-tab="${p.id}"></button>`);
      setText(b, p.label);
      b.addEventListener('click', () => this.showTab(p.id));
      this.tabButtons.set(p.id, b);
      strip.appendChild(b);
    }
    panel.prepend(strip);
    const tabOf = new Map<string, string>();
    for (const p of PANEL_TABS) for (const s of p.sections) tabOf.set(s, p.id);
    for (const section of panel.querySelectorAll<HTMLElement>(':scope > .section')) {
      const head = section.querySelector('h2');
      const name = (head?.firstChild?.textContent ?? '').trim();
      const tab = tabOf.get(name) ?? 'export';
      this.sections.set(name, { node: section, tab });
      if (!head) continue;
      const fold = el<HTMLButtonElement>(`<button type="button" class="fs-fold" aria-expanded="true">${icon('chevronDown', 12)}</button>`);
      fold.setAttribute('aria-label', name);
      head.prepend(fold);
      fold.addEventListener('click', () => this.fold(name, !this.folded.has(name)));
      head.addEventListener('dblclick', (e) => { if (!(e.target as HTMLElement).closest('button:not(.fs-fold), select, input')) this.fold(name, !this.folded.has(name)); });
      if (this.folded.has(name)) this.applyFold(section, fold, true);
    }
    this.buildSwatches();
    if (!PANEL_TABS.some((p) => p.id === this.tab)) this.tab = 'paint';
    this.showTab(this.tab);
    if (read<boolean>(PANEL_KEY, true) === false) this.app.classList.add('is-panel-hidden');
  }

  private buildSwatches(): void {
    const input = byId<HTMLInputElement>('c-color');
    const row = input?.closest('.channel');
    if (!input || !row) return;
    let colors = read<string[]>(SWATCH_KEY, []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, SWATCHES);
    let locked = read<boolean>(SWATCH_LOCK_KEY, false);
    const strip = el<HTMLElement>(`<div class="fs-swatches" role="group" aria-label="Recent colors"></div>`);
    const chips: HTMLButtonElement[] = [];
    for (let i = 0; i < SWATCHES; i++) {
      const chip = el<HTMLButtonElement>('<button type="button" class="fs-swatch" aria-label="Recent color"></button>');
      chip.addEventListener('click', () => {
        const c = colors[i];
        if (!c) return;
        input.value = c;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
      chips.push(chip);
      strip.appendChild(chip);
    }
    const lock = el<HTMLButtonElement>(`<button type="button" class="fs-swatch-lock" aria-pressed="false" title="Lock the palette: picked colors no longer replace these">${icon('lock', 12)}</button>`);
    strip.appendChild(lock);
    const sync = () => {
      chips.forEach((chip, i) => {
        const c = colors[i] ?? '';
        if (chip.style.backgroundColor !== c) chip.style.backgroundColor = c;
        setClass(chip, 'is-empty', !c);
        chip.title = c;
      });
      lock.setAttribute('aria-pressed', String(locked));
    };
    lock.addEventListener('click', () => { locked = !locked; write(SWATCH_LOCK_KEY, locked); sync(); });
    input.addEventListener('change', () => {
      if (locked) return;
      const c = input.value.toLowerCase();
      colors = [c, ...colors.filter((x) => x !== c)].slice(0, SWATCHES);
      write(SWATCH_KEY, colors);
      sync();
    });
    row.after(strip);
    sync();
    mountColorWheel(input, strip);
  }

  private applyFold(section: HTMLElement, fold: HTMLElement, on: boolean): void {
    setClass(section, 'is-folded', on);
    fold.setAttribute('aria-expanded', String(!on));
  }

  private fold(name: string, on: boolean): void {
    const s = this.sections.get(name);
    if (!s) return;
    if (on) this.folded.add(name); else this.folded.delete(name);
    this.applyFold(s.node, q(s.node, '.fs-fold'), on);
    write(FOLD_KEY, [...this.folded]);
  }

  showTab(id: string): void {
    this.tab = id;
    write(TAB_KEY, id);
    for (const [tid, b] of this.tabButtons) { setClass(b, 'is-on', tid === id); b.setAttribute('aria-selected', String(tid === id)); }
    for (const s of this.sections.values()) setHidden(s.node, s.tab !== id);
    const panel = q(document, '.panel');
    if (this.app.classList.contains('is-panel-hidden')) this.togglePanel();
    panel.scrollTop = 0;
  }

  private togglePanel(): void {
    const hidden = !this.app.classList.contains('is-panel-hidden');
    setClass(this.app, 'is-panel-hidden', hidden);
    write(PANEL_KEY, !hidden);
    window.dispatchEvent(new Event('resize'));
  }

  private openPalette(): void {
    if (!this.palette) this.palette = new CommandPalette(this.commands, () => this.menuList);
    this.palette.open();
  }

  private shortcuts(): void {
    const d = new Dialog('Keyboard Shortcuts', 'wide');
    const list = el<HTMLElement>('<div class="fs-keys"></div>');
    const note = el<HTMLElement>('<p class="cv-note">Click a shortcut, then press the new keys. Escape cancels, Backspace clears.</p>');
    d.body.append(note, list);
    const rows = this.commands.all().filter((c) => !c.id.startsWith('file.sample.'));
    let release: (() => void) | null = null;
    for (const cmd of rows) {
      const row = el<HTMLElement>('<div class="fs-keys-row"><span class="fs-keys-label"></span><button type="button" class="fs-keys-combo"></button></div>');
      setText(q(row, '.fs-keys-label'), t(this.commands.label(cmd)));
      const combo = q<HTMLButtonElement>(row, '.fs-keys-combo');
      const show = () => setText(combo, (cmd.keys ?? []).map(formatKeys).join(', ') || t('None'));
      show();
      combo.addEventListener('click', () => {
        release?.();
        setText(combo, t('Press keys'));
        const grab = (e: KeyboardEvent) => {
          if (!list.isConnected) { release?.(); return; }
          if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
          e.preventDefault(); e.stopPropagation();
          release?.();
          if (e.key === 'Escape') return;
          this.commands.setKeys(cmd.id, e.key === 'Backspace' ? [] : [comboOf(e)]);
          write(SHORTCUTS_KEY, this.commands.overrides());
          this.syncTitles();
          for (const b of list.querySelectorAll<HTMLButtonElement>('.fs-keys-combo')) b.dispatchEvent(new Event('fs-refresh'));
        };
        release = () => { window.removeEventListener('keydown', grab, true); release = null; show(); };
        window.addEventListener('keydown', grab, true);
      });
      combo.addEventListener('fs-refresh', show);
      list.appendChild(row);
    }
    d.action('Reset All', () => { this.commands.resetKeys(); write(SHORTCUTS_KEY, {}); this.syncTitles(); for (const b of list.querySelectorAll<HTMLButtonElement>('.fs-keys-combo')) b.dispatchEvent(new Event('fs-refresh')); }, false);
    d.action('Done', () => d.close(), true);
    d.open();
  }

  private async preferences(): Promise<void> {
    const d = new Dialog('Preferences');
    const prefs = await api.cmd<Record<string, string>>('prefs.get').catch(() => ({} as Record<string, string>));
    const entry = await desktopEntry();
    const form = el<HTMLElement>(`<div class="fs-form">
<h3>Interface</h3>
<label class="fs-field"><span>Language</span><select class="fs-lang" translate="no"></select></label>
<label class="fs-field"><span>Theme</span><select class="fs-theme"></select></label>
<div class="fs-field"><span>Interface size</span><span class="fs-scale-row"><select class="fs-scale" aria-label="Interface size"></select><input class="fs-scale-custom" type="number" min="${UI_SCALE_MIN * 100}" max="${UI_SCALE_MAX * 100}" step="5" aria-label="Custom"></span></div>
<label class="check"><input class="fs-home-launch" type="checkbox">Show Home screen at launch</label>
<label class="check"><input class="fs-home-close" type="checkbox">Show Home screen when the last document closes</label>
${entry?.appimage ? '<label class="check"><input class="fs-menu-entry" type="checkbox">Add to the applications menu (AppImage)</label>' : ''}
<h3>AI agents</h3>
<label class="fs-field"><span>Claude Code program</span><input class="fs-claude-bin" type="text" spellcheck="false" placeholder="Found automatically"></label>
<label class="fs-field"><span>Starts in folder</span><input class="fs-claude-folder" type="text" spellcheck="false" placeholder="FormSurface Agent folder"></label>
<label class="fs-field"><span>Start with message</span><input class="fs-claude-first" type="text" spellcheck="false" placeholder="Nothing"></label>
<h3>Providers</h3>
<div class="fs-pv-host"></div>
<h3>Other apps</h3>
<label class="fs-field"><span>External image editor</span><input class="fs-external" type="text" spellcheck="false" placeholder="The default app for PNG files"></label>
<p class="cv-note fs-claude-state"></p>
</div>`);
    const lang = q<HTMLSelectElement>(form, '.fs-lang');
    for (const [code, name] of languages()) { const o = document.createElement('option'); o.value = code; o.textContent = name; lang.appendChild(o); }
    lang.value = language();
    const themePick = q<HTMLSelectElement>(form, '.fs-theme');
    for (const [id, label] of pickerThemes()) { const o = document.createElement('option'); o.value = id; o.textContent = label; themePick.appendChild(o); }
    themePick.value = currentTheme();
    themePick.addEventListener('change', () => setTheme(themePick.value));
    const scalePick = q<HTMLSelectElement>(form, '.fs-scale');
    const scaleCustom = q<HTMLInputElement>(form, '.fs-scale-custom');
    for (const p of UI_SCALE_PRESETS) { const o = document.createElement('option'); o.value = String(p); o.textContent = `${Math.round(p * 100)}%`; scalePick.appendChild(o); }
    const custom = document.createElement('option');
    custom.value = 'custom';
    custom.textContent = 'Custom';
    scalePick.appendChild(custom);
    const showScale = (scale: number): void => {
      const preset = UI_SCALE_PRESETS.find((p) => Math.abs(p - scale) < 0.001);
      scalePick.value = preset === undefined ? 'custom' : String(preset);
      if (document.activeElement !== scaleCustom) scaleCustom.value = String(Math.round(scale * 100));
    };
    showScale(readScale());
    void syncScale().then(showScale);
    scalePick.addEventListener('change', () => { if (scalePick.value !== 'custom') void setScale(Number(scalePick.value)).then(showScale); else scaleCustom.focus(); });
    scaleCustom.addEventListener('change', () => { const v = Number(scaleCustom.value); if (Number.isFinite(v) && v > 0) void setScale(v / 100).then((s) => { scaleCustom.value = String(Math.round(s * 100)); showScale(s); }); });
    const homeLaunch = q<HTMLInputElement>(form, '.fs-home-launch');
    const homeClose = q<HTMLInputElement>(form, '.fs-home-close');
    homeLaunch.checked = homePrefs.autoShow();
    homeClose.checked = homePrefs.afterClose();
    const menuEntry = form.querySelector<HTMLInputElement>('.fs-menu-entry');
    if (menuEntry) menuEntry.checked = entry?.enabled === true;
    q<HTMLInputElement>(form, '.fs-claude-bin').value = prefs.claudeBin ?? '';
    q<HTMLInputElement>(form, '.fs-claude-folder').value = prefs.claudeFolder ?? '';
    q<HTMLInputElement>(form, '.fs-claude-first').value = prefs.claudeFirstMessage ?? '';
    q<HTMLInputElement>(form, '.fs-external').value = prefs.externalEditor ?? '';
    const providers = providersSection();
    q(form, '.fs-pv-host').replaceWith(providers.node);
    d.onClose = providers.stop;
    d.body.appendChild(form);
    void api.cmd<{ installed: boolean; path: string | null; version: string | null; folder: string }>('claudecode.status').then((s) => {
      setText(q(form, '.fs-claude-state'), s.installed ? `${t('Claude Code')} ${s.version ?? ''} · ${s.path ?? ''} · ${s.folder}` : t('Claude Code was not found on this computer: install it from claude.com/claude-code and sign in once in a terminal.'));
    }).catch(() => undefined);
    d.action('Cancel', () => d.close(), false);
    d.action('Save', async () => {
      try {
        await api.cmd('prefs.set', { values: {
          claudeBin: q<HTMLInputElement>(form, '.fs-claude-bin').value.trim(),
          claudeFolder: q<HTMLInputElement>(form, '.fs-claude-folder').value.trim(),
          claudeFirstMessage: q<HTMLInputElement>(form, '.fs-claude-first').value.trim(),
          externalEditor: q<HTMLInputElement>(form, '.fs-external').value.trim(),
        } });
      } catch (err) { fail(err); }
      d.close();
      if (homeLaunch.checked !== homePrefs.autoShow()) homePrefs.setAutoShow(homeLaunch.checked);
      if (homeClose.checked !== homePrefs.afterClose()) homePrefs.setAfterClose(homeClose.checked);
      if (menuEntry && menuEntry.checked !== (entry?.enabled === true)) void setDesktopEntry(menuEntry.checked).catch(fail);
      if (lang.value !== language()) setLanguage(lang.value as Lang);
    }, true);
    d.open();
  }

  private connectHelp(): void {
    const d = new Dialog('Connect an Outside Agent');
    const body = el<HTMLElement>(`<div class="fs-form">
<p>Claude Code, Codex, OpenCode, Grok Build, Cursor and Antigravity drive FormSurface through its MCP server. Turn on Agent Link in this window, then register the server once:</p>
<pre class="fs-code" translate="no">claude mcp add --scope user formsurface -- /path/to/formsurface/formsurface mcp</pre>
<p>Inside this repo, the .mcp.json file already registers it for Claude Code. The Terminal, Claude Code and Chat buttons in the title bar start Claude Code right here, already connected.</p>
</div>`);
    d.body.appendChild(body);
    d.action('Turn On Agent Link', () => { this.linkAgent(); d.close(); }, false);
    d.action('Done', () => d.close(), true);
    d.open();
  }

  private about(): void {
    const d = new Dialog('About FormSurface');
    const body = el<HTMLElement>('<div class="fs-form"><p class="fs-about-version"></p><p translate="no">by nodemode.ai</p><p>3D texture painting on a Rust and WebGPU engine. Apache License 2.0.</p></div>');
    setText(q(body, '.fs-about-version'), `FormSurface v${VERSION}`);
    body.appendChild(thirdPartyNotices());
    d.body.appendChild(body);
    d.action('Done', () => d.close(), true);
    d.open();
  }
}

export function startShell(): Shell {
  const shell = new Shell();
  void Promise.race([
    (document.fonts?.ready ?? Promise.resolve()).catch(() => undefined),
    new Promise((resolve) => setTimeout(resolve, 2500)),
  ]).then(revealApp);
  return shell;
}

export const MOD_LABEL = isMac ? 'Cmd' : 'Ctrl';
