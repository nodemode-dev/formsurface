import '../styles/select-list.css';
import { el, q, setHidden, setText } from './dom';
import { icon } from './icons';
import { t } from '../i18n';

const PAD = 4;
const SEARCH_FROM = 16;
const TYPED_MS = 700;

let pop: HTMLElement | null = null;
let find: HTMLInputElement;
let list: HTMLElement;
let owner: HTMLSelectElement | null = null;
let picked = 0;
let typed = '';
let typedAt = 0;

const listed = (n: EventTarget | null): n is HTMLSelectElement => n instanceof HTMLSelectElement && !n.multiple && n.size < 2 && !n.disabled && !n.hasAttribute('data-native');
const rows = (): HTMLButtonElement[] => Array.from(list.querySelectorAll<HTMLButtonElement>('.fs-dd-item:not(:disabled)'));

function mark(to: number): void {
  const all = rows();
  if (!all.length) return;
  picked = (to + all.length) % all.length;
  all.forEach((n, i) => n.classList.toggle('is-picked', i === picked));
  all[picked].scrollIntoView({ block: 'nearest' });
}

function close(focus: boolean): void {
  if (!pop || !owner) return;
  const back = owner;
  owner = null;
  setHidden(pop, true);
  back.removeAttribute('aria-expanded');
  if (focus && back.isConnected) back.focus({ preventScroll: true });
}

function choose(value: string): void {
  const select = owner;
  close(true);
  if (!select || select.value === value) return;
  select.value = value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function fill(): void {
  if (!owner) return;
  const want = find.value.trim().toLowerCase();
  const made: HTMLElement[] = [];
  let heading: string | null = null;
  for (const o of Array.from(owner.options)) {
    const text = (o.textContent ?? '').trim();
    if (o.hidden || (want && !text.toLowerCase().includes(want))) continue;
    const group = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : '';
    if (group && group !== heading && !want) {
      const head = el('<div class="fs-dd-head" role="presentation"></div>');
      setText(head, group);
      made.push(head);
    }
    heading = group;
    const on = o.index === owner.selectedIndex;
    const row = el<HTMLButtonElement>(`<button class="fs-dd-item" type="button" role="option" tabindex="-1" aria-selected="${on}"><span class="fs-dd-tick">${icon('check', 14)}</span><span class="fs-dd-label"></span></button>`);
    setText(q(row, '.fs-dd-label'), text);
    row.disabled = o.disabled;
    row.addEventListener('click', () => choose(o.value));
    row.addEventListener('pointerenter', () => mark(rows().indexOf(row)));
    made.push(row);
  }
  list.replaceChildren(...made);
  mark(want ? 0 : Math.max(0, rows().findIndex((n) => n.getAttribute('aria-selected') === 'true')));
}

function place(select: HTMLSelectElement, card: HTMLElement): void {
  const r = select.getBoundingClientRect();
  const zoom = card.offsetWidth ? card.getBoundingClientRect().width / card.offsetWidth : 1;
  card.style.minWidth = `${Math.round(r.width / zoom)}px`;
  const box = card.getBoundingClientRect();
  const under = r.bottom + PAD;
  const top = under + box.height <= window.innerHeight - PAD ? under : Math.max(PAD, r.top - PAD - box.height);
  const left = Math.max(PAD, Math.min(r.left, window.innerWidth - box.width - PAD));
  card.style.left = `${Math.round(left / zoom)}px`;
  card.style.top = `${Math.round(top / zoom)}px`;
}

function build(): HTMLElement {
  const card = el(`<div class="fs-dd-pop" translate="no" hidden><input class="fs-dd-search" type="search" spellcheck="false" autocomplete="off"><div class="fs-dd-list" role="listbox" tabindex="-1"></div></div>`);
  find = q<HTMLInputElement>(card, '.fs-dd-search');
  list = q(card, '.fs-dd-list');
  find.addEventListener('input', fill);
  card.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      close(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      mark(picked + (e.key === 'ArrowDown' ? 1 : -1));
    } else if (e.key === 'Enter' || (e.key === ' ' && find.hidden)) {
      e.preventDefault();
      rows()[picked]?.click();
    } else if (find.hidden && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      mark(e.key === 'Home' ? 0 : -1);
    } else if (find.hidden && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = performance.now();
      typed = now - typedAt < TYPED_MS ? typed + e.key.toLowerCase() : e.key.toLowerCase();
      typedAt = now;
      const all = rows();
      const from = typed.length === 1 ? picked + 1 : picked;
      for (let k = 0; k < all.length; k++) {
        const at = (from + k) % all.length;
        if ((all[at].textContent ?? '').trim().toLowerCase().startsWith(typed)) {
          mark(at);
          break;
        }
      }
    }
  });
  document.getElementById('overlay-root')?.appendChild(card);
  return card;
}

function open(select: HTMLSelectElement): void {
  pop ??= build();
  if (owner) close(false);
  owner = select;
  find.value = '';
  find.placeholder = t('Search');
  find.setAttribute('aria-label', t('Search'));
  setHidden(find, select.options.length < SEARCH_FROM);
  list.setAttribute('aria-label', select.getAttribute('aria-label') ?? select.labels?.[0]?.textContent?.trim() ?? '');
  pop.style.visibility = 'hidden';
  pop.style.minWidth = '';
  setHidden(pop, false);
  fill();
  place(select, pop);
  pop.style.visibility = '';
  mark(picked);
  select.setAttribute('aria-expanded', 'true');
  (find.hidden ? list : find).focus({ preventScroll: true });
}

export function startSelectLists(): void {
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !listed(e.target)) return;
    e.preventDefault();
    if (owner === e.target) close(true);
    else open(e.target);
  }, true);
  document.addEventListener('pointerdown', (e) => {
    if (owner && e.target !== owner && !pop?.contains(e.target as Node)) close(false);
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!listed(e.target) || e.ctrlKey || e.metaKey) return;
    if (e.key !== ' ' && e.key !== 'Enter' && e.key !== 'F4' && !(e.altKey && e.key === 'ArrowDown')) return;
    e.preventDefault();
    e.stopPropagation();
    open(e.target);
  }, true);
  document.addEventListener('scroll', (e) => {
    if (owner && !pop?.contains(e.target as Node)) close(false);
  }, true);
  window.addEventListener('blur', () => close(false));
  window.addEventListener('resize', () => close(false));
}
