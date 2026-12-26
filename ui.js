// Small pieces every screen uses: building elements, icons, messages, sheets, dates.

export const app = document.getElementById('app');

// ---------- tiny DOM helper (all user text goes through textContent) ----------

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Line icons, on a 24 × 24 grid.
const ICONS = {
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  post: 'M6 4h12a1.500 1.500 0 0 1 1.500 1.500v13A1.500 1.500 0 0 1 18 20H6a1.500 1.500 0 0 1-1.500-1.500v-13A1.500 1.500 0 0 1 6 4zM8 8.500h8M8 12h8M8 15.500h5',
  video: 'M4.500 6.500h9A1.500 1.500 0 0 1 15 8v8a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 3 16V8a1.500 1.500 0 0 1 1.500-1.500zM15 11l6-3.500v9L15 13',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.500 5l-3 14',
  cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  sparkle: 'M11 5l1.800 5.200L18 12l-5.200 1.800L11 19l-1.800-5.200L4 12l5.200-1.800zM19 3v4M17 5h4',
  image: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4 16l5-5 5 5 2.500-2.500L20 17M15.500 8.500h.01',
  film: 'M4 5h16v14H4zM4 9.500h16M8 5l-1.500 4.500M13 5l-1.500 4.500M18 5l-1.500 4.500',
  compare: 'M4 5h6.500v14H4zM13.500 5H20v14h-6.500z',
  link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300',
  text: 'M5 6h14M12 6v13M9 19h6',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM16 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3',
  board: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  panel: 'M5 4.500h14a1.500 1.500 0 0 1 1.500 1.500v12a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 18V6A1.500 1.500 0 0 1 5 4.500zM9.500 4.500v15',
  stacked: 'M5 4.500h14a1.500 1.500 0 0 1 1.500 1.500v12a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 18V6A1.500 1.500 0 0 1 5 4.500zM3.500 12h17',
  beside: 'M5 4.500h14a1.500 1.500 0 0 1 1.500 1.500v12a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 18V6A1.500 1.500 0 0 1 5 4.500zM12 4.500v15',
  down: 'M6 9l6 6 6-6',
  next: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  notes: 'M6 5h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 3v4M12 3v4M15.5 3v4M8.5 11h7M8.5 14h7M8.5 17h7',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  plus: 'M12 4v16M4 12h16',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L21 21',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  file: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 17a1.7 1.7 0 0 1-2.4-2.4L15 7.3',
  draw: 'M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.500 19z',
  list: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 9h8M8 12h8M8 15h5',
  bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4.500L6 20V5a1 1 0 0 1 1-1z',
  gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM10.300 3h3.400l.5 2.600 2 1.150 2.500-.9 1.700 2.900-2 1.750v2.300l2 1.750-1.700 2.900-2.500-.9-2 1.150-.5 2.600h-3.400l-.5-2.600-2-1.150-2.500.9-1.700-2.900 2-1.750v-2.300l-2-1.750 1.700-2.900 2.500.9 2-1.150z',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M10 11v6M14 11v6',
};
export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `i i-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach((old) => old.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------- formatting ----------

export const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function fmtDay(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (new Date(now - 864e5).toDateString() === d.toDateString()) return 'Yesterday';
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString([], opts);
}

export function fmtTime(ts) {
  return `${fmtDay(ts)} · ${fmtClock(ts)}`;
}

// Laptops show three columns: the sidebar, a list, and the open page. Phones show one screen.
export const wide = matchMedia('(min-width: 1024px)');

export const KIND_LABEL = { idea: 'Idea', todo: 'To-do', reference: 'Reference', question: 'Question', journal: 'Journal' };

const sheets = [];
/**
 * Opens a sheet over the screen. `content` gets a function that closes it.
 * @param {(close: () => void) => Node} content
 * @param {{ className?: string, label?: string, onClose?: () => void }} [options]
 */
export function overlay(content, { className = '', label, onClose } = {}) {
  const back = document.activeElement;
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    sheets.splice(sheets.indexOf(wrap), 1);
    removeEventListener('hashchange', close);
    wrap.remove();
    onClose?.();
    if (back?.isConnected) back.focus({ preventScroll: true });
  };
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' }, h('button', { class: 'icon close', type: 'button', 'aria-label': 'Close', onclick: close }, '✕'), content(close));
  const wrap = h('div', { class: `overlay ${className}`, onclick: (e) => e.target === wrap && close() }, sheet);
  if (document.querySelector('.project-page')) wrap.dataset.theme = 'cream'; // like the page behind it
  wrap.close = close;
  sheets.push(wrap);
  addEventListener('hashchange', close); // e.g. a back swipe
  document.body.append(wrap);
  if (!sheet.contains(document.activeElement)) sheet.focus({ preventScroll: true });
  return close;
}
addEventListener('keydown', (e) => {
  const top = sheets.at(-1);
  // A question or the drawing pad on top of the sheet goes first.
  if (!top || document.querySelector('dialog[open], .sketch')) return;
  if (e.key === 'Escape') return top.close();
  if (e.key !== 'Tab') return;
  // Keep Tab inside the sheet.
  const stops = [...top.querySelectorAll('a[href], button, input, select, textarea, [contenteditable="true"]')].filter((el) => !el.disabled && el.offsetParent);
  const edge = e.shiftKey ? stops[0] : stops.at(-1);
  if (document.activeElement === edge || !top.contains(document.activeElement)) {
    e.preventDefault();
    (e.shiftKey ? stops.at(-1) : stops[0])?.focus();
  }
});

/** A sheet with a list of actions: [label, action, danger?] */
export function menuSheet(title, rows) {
  overlay(
    (close) =>
      h(
        'div',
        { class: 'note-menu' },
        h('h3', {}, title),
        h(
          'section',
          { class: 'group' },
          rows.filter(Boolean).map(([label, action, danger]) => h('button', { class: `group-row action ${danger ? 'danger' : ''}`, type: 'button', onclick: () => {
            close();
            action();
          } }, label))
        )
      ),
    { label: title }
  );
}
