import { language, languages, setLanguage, t, type Lang } from '../i18n';
import { onAndroid } from './android';
import { api } from './api';
import { desktopEntry, setDesktopEntry, type DesktopEntry } from './desktop-entry';
import { tourAgain } from './dock-tour';
import { el, q, setHidden, setText } from './dom';
import { homePrefs } from './home';
import { loadProviders } from './providers';
import { providersSection } from './providers-prefs';
import { SettingsWindow } from './settings-window';
import { currentTheme, familyThemes, ownThemes, setTheme, THEME_EVENT } from './themes';
import { readScale, setScale, syncScale, UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS } from './ui-scale';

const FIELDS = { claudeBin: '.fs-claude-bin', claudeFolder: '.fs-claude-folder', claudeFirstMessage: '.fs-claude-first', externalEditor: '.fs-external' } as const;

export interface PreferencesHooks {
  shortcuts(): void;
  fail(err: unknown): void;
}

export class Preferences {
  private readonly frame: SettingsWindow;
  private readonly themes: HTMLElement;
  private readonly interface: HTMLElement;
  private readonly home: HTMLElement;
  private readonly agents: HTMLElement;
  private readonly other: HTMLElement;
  private saved: Record<string, string> = {};
  private entry: DesktopEntry | null = null;

  constructor(private readonly hooks: PreferencesHooks) {
    this.themes = el(`<div class="fs-form"><div class="fs-pw-swatches" role="group" aria-label="Theme">${familyThemes().map(([id, label, , c]) => `<button class="fs-swatch-theme" type="button" data-theme-id="${id}" aria-pressed="false" aria-label="${label}" title="${label}" style="background:${c[1]};border-color:${c[3]}"></button>`).join('')}</div>
<p class="fs-pw-note fs-swatch-name" role="status" data-no-i18n></p>
<h3 class="fs-pw-looks">More looks</h3>
<div class="fs-pw-chips">${ownThemes().map(([id, label]) => `<button class="btn" type="button" data-theme-id="${id}" aria-pressed="false">${label}</button>`).join('')}</div></div>`);
    this.interface = el(`<div class="fs-form">
<label class="fs-field"><span>Language</span><select class="fs-lang" translate="no"></select></label>
<div class="fs-field"><span>Interface size</span><span class="fs-scale-row"><select class="fs-scale" aria-label="Interface size">${UI_SCALE_PRESETS.map((p) => `<option value="${p}">${Math.round(p * 100)}%</option>`).join('')}<option value="custom">Custom</option></select><input class="fs-scale-custom" type="number" min="${UI_SCALE_MIN * 100}" max="${UI_SCALE_MAX * 100}" step="5" aria-label="Custom"></span></div>
<label class="check" hidden><input class="fs-menu-entry" type="checkbox">Add to the applications menu (AppImage)</label>
</div>`);
    this.home = el(`<div class="fs-form">
<label class="check"><input class="fs-home-launch" type="checkbox">Show Home screen at launch</label>
<label class="check"><input class="fs-home-close" type="checkbox">Show Home screen when the last document closes</label>
</div>`);
    this.agents = el(`<div class="fs-form">
<label class="fs-field"><span>Claude Code program</span><input class="fs-claude-bin" type="text" spellcheck="false" placeholder="Found automatically"></label>
<label class="fs-field"><span>Starts in folder</span><input class="fs-claude-folder" type="text" spellcheck="false" placeholder="FormSurface Agent folder"></label>
<label class="fs-field"><span>Start with message</span><input class="fs-claude-first" type="text" spellcheck="false" placeholder="Nothing"></label>
<p class="cv-note fs-claude-state"></p>
<div class="fs-pw-line"><span>Agent dock tour</span><button class="btn fs-tour-again" type="button">Show agent dock tour again</button></div>
<p class="fs-pw-note fs-tour-note" role="status"></p>
</div>`);
    this.other = el('<div class="fs-form"><label class="fs-field"><span>External image editor</span><input class="fs-external" type="text" spellcheck="false" placeholder="The default app for PNG files"></label></div>');
    const keys = el('<div class="fs-pw-line"><button class="btn" type="button">Keyboard Shortcuts</button></div>');
    const lang = q<HTMLSelectElement>(this.interface, '.fs-lang');
    for (const [code, name] of languages()) {
      const o = document.createElement('option');
      o.value = code;
      o.textContent = name;
      lang.appendChild(o);
    }
    const providers = providersSection();
    this.frame = new SettingsWindow([
      { id: 'theme', title: 'Theme', glyph: 'theme', body: this.themes },
      { id: 'interface', title: 'Interface', glyph: 'window', body: this.interface },
      { id: 'home', title: 'Home', glyph: 'home', body: this.home },
      ...(onAndroid() ? [] : [{ id: 'agents', title: 'AI agents', glyph: 'agent', body: this.agents }]),
      { id: 'providers', title: 'Providers', glyph: 'agentChat', body: providers.node },
      { id: 'other', title: 'Other apps', glyph: 'link', body: this.other },
      { id: 'keys', title: 'Keyboard Shortcuts', glyph: 'keyboard', body: keys },
    ]);
    this.frame.onOpen = () => this.fill();
    this.themes.addEventListener('click', (e) => {
      const id = (e.target as Element).closest<HTMLElement>('[data-theme-id]')?.dataset.themeId;
      if (id) setTheme(id);
    });
    document.addEventListener(THEME_EVENT, () => this.showTheme());
    q(keys, 'button').addEventListener('click', () => {
      this.frame.close();
      this.hooks.shortcuts();
    });
    q(this.agents, '.fs-tour-again').addEventListener('click', () => {
      if (tourAgain()) this.frame.close();
      else setText(q(this.agents, '.fs-tour-note'), t('The tour starts the next time you open the agent dock.'));
    });
    lang.addEventListener('change', () => {
      if (lang.value !== language()) setLanguage(lang.value as Lang);
    });
    this.listen();
  }

  open(section = ''): void {
    this.frame.open(section);
  }

  private get launch(): HTMLInputElement { return q(this.home, '.fs-home-launch'); }
  private get lastClose(): HTMLInputElement { return q(this.home, '.fs-home-close'); }
  private get menuEntry(): HTMLInputElement { return q(this.interface, '.fs-menu-entry'); }

  private field(key: keyof typeof FIELDS): HTMLInputElement {
    return q(key === 'externalEditor' ? this.other : this.agents, FIELDS[key]);
  }

  private listen(): void {
    const pick = q<HTMLSelectElement>(this.interface, '.fs-scale');
    const custom = q<HTMLInputElement>(this.interface, '.fs-scale-custom');
    pick.addEventListener('change', () => {
      if (pick.value === 'custom') custom.focus();
      else void setScale(Number(pick.value)).then((s) => this.showScale(s));
    });
    custom.addEventListener('change', () => {
      const v = Number(custom.value);
      if (!Number.isFinite(v) || v <= 0) return;
      void setScale(v / 100).then((s) => {
        custom.value = String(Math.round(s * 100));
        this.showScale(s);
      });
    });
    this.launch.addEventListener('change', () => homePrefs.setAutoShow(this.launch.checked));
    this.lastClose.addEventListener('change', () => homePrefs.setAfterClose(this.lastClose.checked));
    this.menuEntry.addEventListener('change', () => {
      void setDesktopEntry(this.menuEntry.checked).then((s) => {
        this.entry = s;
        this.menuEntry.checked = s.enabled;
      }).catch((err: unknown) => {
        this.menuEntry.checked = this.entry?.enabled === true;
        this.hooks.fail(err);
      });
    });
    for (const key of Object.keys(FIELDS) as Array<keyof typeof FIELDS>) {
      const input = this.field(key);
      input.addEventListener('change', () => {
        const value = input.value.trim();
        api.cmd('prefs.set', { values: { [key]: value } }).then(() => {
          this.saved[key] = value;
          if (key === 'claudeBin' || key === 'claudeFolder') this.claudeState();
        }).catch((err: unknown) => {
          input.value = this.saved[key] ?? '';
          this.hooks.fail(err);
        });
      });
    }
  }

  private fill(): void {
    this.showTheme();
    this.showScale(readScale());
    void syncScale().then((s) => this.showScale(s));
    q<HTMLSelectElement>(this.interface, '.fs-lang').value = language();
    this.launch.checked = homePrefs.autoShow();
    this.lastClose.checked = homePrefs.afterClose();
    setText(q(this.agents, '.fs-tour-note'), '');
    void desktopEntry().then((entry) => {
      this.entry = entry;
      setHidden(this.menuEntry.parentElement as HTMLElement, !entry?.appimage);
      this.menuEntry.checked = entry?.enabled === true;
    });
    void api.cmd<Record<string, string>>('prefs.get').then((prefs) => {
      this.saved = prefs;
      for (const key of Object.keys(FIELDS) as Array<keyof typeof FIELDS>) {
        const input = this.field(key);
        if (document.activeElement !== input && input.value !== (prefs[key] ?? '')) input.value = prefs[key] ?? '';
      }
    }).catch(() => undefined);
    this.claudeState();
    void loadProviders(true).catch(() => undefined);
  }

  private claudeState(): void {
    void api.cmd<{ installed: boolean; path: string | null; version: string | null; folder: string }>('claudecode.status').then((s) => {
      setText(q(this.agents, '.fs-claude-state'), s.installed ? `${t('Claude Code')} ${s.version ?? ''} · ${s.path ?? ''} · ${s.folder}` : t('Claude Code was not found on this computer: install it from claude.com/claude-code and sign in once in a terminal.'));
    }).catch(() => undefined);
  }

  private showTheme(): void {
    const now = currentTheme();
    for (const b of Array.from(this.themes.querySelectorAll<HTMLElement>('[data-theme-id]'))) {
      const on = String(b.dataset.themeId === now);
      if (b.getAttribute('aria-pressed') !== on) b.setAttribute('aria-pressed', on);
    }
    setText(q(this.themes, '.fs-swatch-name'), t([...familyThemes(), ...ownThemes()].find(([id]) => id === now)?.[1] ?? ''));
  }

  private showScale(scale: number): void {
    const pick = q<HTMLSelectElement>(this.interface, '.fs-scale');
    const custom = q<HTMLInputElement>(this.interface, '.fs-scale-custom');
    const preset = UI_SCALE_PRESETS.find((p) => Math.abs(p - scale) < 0.001);
    pick.value = preset === undefined ? 'custom' : String(preset);
    if (document.activeElement !== custom) custom.value = String(Math.round(scale * 100));
  }
}
