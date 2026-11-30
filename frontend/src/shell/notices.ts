import { t } from '../i18n';
import { el, setText } from './dom';

export const NOTICES_FAILED = 'The notices could not be loaded. THIRD-PARTY-NOTICES.txt beside the app holds the same text.';

async function noticesText(): Promise<string> {
  const res = await fetch('/api/notices');
  if (!res.ok) throw new Error(`notices: ${res.status}`);
  return res.text();
}

/** The About dialog's Third-Party Notices disclosure. The text (about a megabyte) is fetched the first time it opens,
 * into a box whose height is fixed from the start, so its arrival moves nothing; a failed fetch is retried on the next
 * opening. */
export function thirdPartyNotices(): HTMLElement {
  const section = el<HTMLDetailsElement>('<details class="fs-notices"><summary>Third-Party Notices</summary><pre class="fs-code fs-notices-text" tabindex="0"></pre></details>');
  const text = section.querySelector<HTMLElement>('.fs-notices-text');
  let asked = false;
  section.addEventListener('toggle', () => {
    if (!section.open || asked || !text) return;
    asked = true;
    noticesText()
      .then((body) => setText(text, body))
      .catch(() => {
        asked = false;
        setText(text, t(NOTICES_FAILED));
      });
  });
  return section;
}
