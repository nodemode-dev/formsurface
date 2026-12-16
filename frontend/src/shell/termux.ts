import { ask, bridge } from './android';
import { escapeHtml, patchList, q, setHidden, setText } from './dom';
import { t } from '../i18n';

const fill = (text: string, name: string, value: string): string => text.split(`{${name}}`).join(value);
const TX = {
  lead: () => t('Claude Code, Codex, OpenCode and Grok Build run on this device inside Termux. Each one Termux has gets a Start button here and opens in a Termux session. The Assistant tab works without Termux, with the provider chosen in Preferences, Providers.'),
  checking: () => t('Asking Termux which agents it has.'),
  none: () => t('Termux answered, and none of Claude Code, Codex, OpenCode or Grok Build is installed in it. Install one inside Termux (for example pkg install nodejs, then npm install -g @anthropic-ai/claude-code), then Check again.'),
  noTermux: () => t('Termux is not installed. Install it from F-Droid or GitHub, then come back.'),
  noBridge: () => t('This window is not inside FormSurface for Android.'),
  allow: () => t('Allow running commands in Termux'),
  again: () => t('Check again'),
};

interface Agent { id: string; program: string; label: string }
interface State { installed: boolean; permitted: boolean; answered: boolean; agents: Agent[]; steps: string[]; note: string }

export function mountTermux(host: HTMLElement): void {
  host.innerHTML = `<div class="fs-termux">
<p class="cv-note">${escapeHtml(TX.lead())}</p>
<p class="cv-note" data-t="said" role="status">&nbsp;</p>
<ol class="fs-termux-steps" hidden></ol>
<div class="fs-termux-acts"><button type="button" class="btn" data-a="allow" hidden>${escapeHtml(TX.allow())}</button><button type="button" class="btn" data-a="again">${escapeHtml(TX.again())}</button></div>
<div class="fs-termux-acts" data-t="agents"></div>
</div>`;
  const said = q(host, '[data-t="said"]');
  const steps = q<HTMLOListElement>(host, '.fs-termux-steps');
  const allow = q<HTMLButtonElement>(host, '[data-a="allow"]');
  const again = q<HTMLButtonElement>(host, '[data-a="again"]');
  const list = q(host, '[data-t="agents"]');
  const b = bridge();

  const paint = (st: State | null): void => {
    if (!st) {
      setText(said, b ? TX.checking() : TX.noBridge());
      return;
    }
    setText(said, !st.installed ? TX.noTermux() : st.note ? t(st.note) : st.answered && !st.agents.length ? TX.none() : ' ');
    setHidden(steps, !st.installed || !st.steps.length);
    patchList(steps, st.steps, {
      key: (s) => s,
      create: (s) => { const li = document.createElement('li'); li.textContent = t(s); return li; },
      update: () => undefined,
    });
    setHidden(allow, !st.installed || st.permitted);
    patchList(list, st.agents, {
      key: (a) => a.id,
      create: (a) => {
        const go = document.createElement('button');
        go.type = 'button';
        go.className = 'btn primary';
        go.textContent = fill(t('Start {name}'), 'name', a.label);
        go.addEventListener('click', () => {
          if (b) void ask((token) => b.termuxStart(token, a.id), 20000).then((ok) => setText(said, fill(ok ? t('{name} opened in Termux.') : t('Termux did not start {name}.'), 'name', a.label)));
        });
        return go;
      },
      update: () => undefined,
    });
  };

  const probe = (): void => {
    paint(null);
    if (!b) return;
    void ask((token) => b.termuxProbe(token), 20000).then((text) => {
      try {
        paint(JSON.parse(text) as State);
      } catch {
        paint({ installed: true, permitted: true, answered: false, agents: [], steps: [], note: 'Termux did not answer the check.' });
      }
    });
  };
  allow.addEventListener('click', () => { if (b) void ask((token) => b.termuxAllow(token)).then(probe); });
  again.addEventListener('click', probe);
  probe();
}
