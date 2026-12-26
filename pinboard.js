// The board of a project: stickers that can be dragged anywhere, and strings between
// their pins. It only draws and reports; projects.js decides what is on it and saves.

import { STICKER_W } from './board.js';
import { h } from './ui.js';

const ZOOMS = [0.35, 0.5, 0.75, 1];
const NS = 'http://www.w3.org/2000/svg';
const pinOf = (i) => ({ x: i.x + STICKER_W / 2, y: i.y + 9 });
/** A string hangs a little between its two pins. */
const string = (a, b) => `M${a.x} ${a.y}Q${(a.x + b.x) / 2} ${(a.y + b.y) / 2 + Math.min(60, 14 + Math.hypot(a.x - b.x, a.y - b.y) / 9)} ${b.x} ${b.y}`;

/**
 * `view` ({ left, top, zoom }) is kept by the caller, so the board opens where it was.
 * `on`: move(id, x, y), open(id), connect(a, b), string(a, b), files(files, at), link(url, at).
 */
export function pinBoard({ view, on }) {
  let items = []; // { id, x, y, name, el }
  let links = [];
  let from = ''; // the sticker a string is being tied from
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'strings');
  const canvas = h('div', { class: 'pin-canvas' });
  const size = h('div', { class: 'pin-size' }, canvas);
  const scroller = h('div', { class: 'pin-scroll', tabindex: '-1' }, size);
  const hint = h('p', { class: 'pin-hint', role: 'status', hidden: true });
  const out = h('button', { class: 'icon', type: 'button', 'aria-label': 'Zoom out', onclick: () => zoomBy(-1) }, h('span', { 'aria-hidden': 'true' }, '−'));
  const into = h('button', { class: 'icon', type: 'button', 'aria-label': 'Zoom in', onclick: () => zoomBy(1) }, h('span', { 'aria-hidden': 'true' }, '+'));
  const percent = h('span', { class: 'zoom-now' });
  const el = h('div', { class: 'pinboard' }, scroller, hint, h('div', { class: 'zoom' }, out, percent, into));
  view.zoom ||= 1;

  const find = (id) => items.find((i) => i.id === id);
  /** Where a point of the screen is on the board. */
  const at = (clientX, clientY) => {
    const box = canvas.getBoundingClientRect();
    return { x: (clientX - box.left) / view.zoom, y: (clientY - box.top) / view.zoom };
  };
  const keepIn = (x, y) => ({ x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) });

  function fit() {
    const w = Math.max(scroller.clientWidth / view.zoom, ...items.map((i) => i.x + STICKER_W + 260));
    const t = Math.max(scroller.clientHeight / view.zoom, ...items.map((i) => i.y + 520));
    Object.assign(canvas.style, { width: `${w}px`, height: `${t}px`, transform: `scale(${view.zoom})` });
    Object.assign(size.style, { width: `${Math.floor(w * view.zoom)}px`, height: `${Math.floor(t * view.zoom)}px` });
  }
  function zoomBy(step) {
    const next = ZOOMS[ZOOMS.indexOf(view.zoom) + step];
    if (!next) return;
    const middle = { x: (scroller.scrollLeft + scroller.clientWidth / 2) / view.zoom, y: (scroller.scrollTop + scroller.clientHeight / 2) / view.zoom };
    view.zoom = next;
    fit();
    showZoom();
    scroller.scrollTo(middle.x * next - scroller.clientWidth / 2, middle.y * next - scroller.clientHeight / 2);
  }
  function showZoom() {
    percent.textContent = `${Math.round(view.zoom * 100)}%`;
    out.disabled = view.zoom === ZOOMS[0];
    into.disabled = view.zoom === ZOOMS.at(-1);
  }

  // ---------- strings ----------

  const pathOf = (d, className) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    p.setAttribute('class', className);
    return p;
  };
  function drawStrings(loose) {
    const all = links.map(([a, b]) => [find(a), find(b)]).filter(([a, b]) => a && b);
    const focused = document.activeElement?.closest?.('.string')?.dataset.key;
    svg.replaceChildren(
      ...all.map(([a, b]) => {
        const g = document.createElementNS(NS, 'g');
        const d = string(pinOf(a), pinOf(b));
        g.setAttribute('class', 'string');
        g.setAttribute('role', 'button');
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', `String between ${a.name} and ${b.name}`);
        g.dataset.key = `${a.id} ${b.id}`;
        g.append(pathOf(d, 'string-hit'), pathOf(d, 'string-line'));
        const choose = () => on.string(a.id, b.id);
        g.addEventListener('click', choose);
        g.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), choose()));
        return g;
      }),
      ...(loose ? [pathOf(string(pinOf(loose.item), loose.to), 'string-line loose')] : [])
    );
    if (focused) [...svg.children].find((g) => g.dataset.key === focused)?.focus();
  }

  function tieFrom(id) {
    from = id;
    for (const i of items) i.el.classList.toggle('tying', i.id === id);
    el.classList.toggle('is-tying', !!id);
    hint.hidden = !id;
    hint.textContent = id ? 'Now tap the sticker to connect it to' : '';
  }
  const tieTo = (id) => {
    const start = from;
    tieFrom('');
    if (id && id !== start) on.connect(start, id);
  };
  scroller.addEventListener('keydown', (e) => e.key === 'Escape' && from && (e.stopPropagation(), tieFrom('')));
  scroller.addEventListener('click', (e) => from && !e.target.closest('.sticker') && tieFrom(''));

  function pin(item) {
    const button = h('button', { class: 'pin', type: 'button', 'aria-label': `Connect ${item.name} to another sticker` }, h('span', {}));
    let start = null;
    button.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      e.stopPropagation();
      start = { x: e.clientX, y: e.clientY, moved: false };
      button.setPointerCapture(e.pointerId);
    });
    button.addEventListener('pointermove', (e) => {
      if (!start || (!start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6)) return;
      start.moved = true;
      item.el.classList.add('moving');
      drawStrings({ item, to: at(e.clientX, e.clientY) });
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.sticker');
      for (const i of items) i.el.classList.toggle('drop-here', i.el === over && i !== item);
    });
    const end = (e) => {
      if (!start) return;
      const { moved } = start;
      start = null;
      item.el.classList.remove('moving');
      for (const i of items) i.el.classList.remove('drop-here');
      if (!moved) return;
      drawStrings();
      const over = e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY)?.closest('.sticker');
      const to = over && items.find((i) => i.el === over);
      dragged = true;
      setTimeout(() => (dragged = false));
      if (to && to !== item) on.connect(item.id, to.id);
    };
    button.addEventListener('pointerup', end);
    button.addEventListener('pointercancel', end);
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (dragged) return;
      if (from) tieTo(item.id);
      else tieFrom(item.id);
    });
    return button;
  }

  // ---------- stickers ----------

  let dragged = false; // a click right after dragging isn't a tap
  function movable(item) {
    const node = item.el;
    let start = null;
    const place = () => {
      node.style.left = `${item.x}px`;
      node.style.top = `${item.y}px`;
    };
    place();
    node.addEventListener('pointerdown', (e) => {
      if (e.button || from) return;
      const p = at(e.clientX, e.clientY);
      start = { x: e.clientX, y: e.clientY, dx: p.x - item.x, dy: p.y - item.y, was: { x: item.x, y: item.y }, id: e.pointerId, moved: false };
    });
    node.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      if (!start.moved) {
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) return;
        start.moved = true;
        node.setPointerCapture(e.pointerId);
        node.classList.add('moving');
      }
      // Near an edge the board moves along.
      const box = scroller.getBoundingClientRect();
      const push = (v, low, high) => (v < low + 36 ? -14 : v > high - 36 ? 14 : 0);
      scroller.scrollBy(push(e.clientX, box.left, box.right), push(e.clientY, box.top, box.bottom));
      const p = at(e.clientX, e.clientY);
      Object.assign(item, keepIn(p.x - start.dx, p.y - start.dy));
      place();
      fit();
      drawStrings();
    });
    const end = (e) => {
      if (!start || e.pointerId !== start.id) return;
      const { moved, was } = start;
      start = null;
      if (!moved) return;
      node.classList.remove('moving');
      dragged = true;
      setTimeout(() => (dragged = false));
      if (e.type === 'pointercancel') {
        Object.assign(item, was);
        place();
        drawStrings();
        return;
      }
      canvas.append(node); // on top of the others from now on
      on.move(item.id, item.x, item.y);
    };
    node.addEventListener('pointerup', end);
    node.addEventListener('pointercancel', end);
    node.addEventListener('click', (e) => {
      if (dragged) return e.preventDefault();
      if (from) {
        e.preventDefault();
        return tieTo(item.id);
      }
      if (!e.target.closest('a')) on.open(item.id);
    });
    let saving;
    node.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step || !e.target.closest('.sticker-open')) return;
      e.preventDefault();
      Object.assign(item, keepIn(item.x + step[0] * 22, item.y + step[1] * 22));
      place();
      fit();
      drawStrings();
      clearTimeout(saving);
      saving = setTimeout(() => on.move(item.id, item.x, item.y), 400);
    });
  }

  // With a mouse, the empty board can be dragged around.
  scroller.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button || e.target.closest('.sticker, .string') || e.offsetX > scroller.clientWidth || from) return;
    const start = { x: e.clientX + scroller.scrollLeft, y: e.clientY + scroller.scrollTop };
    const box = scroller.getBoundingClientRect();
    if (e.clientX > box.left + scroller.clientWidth || e.clientY > box.top + scroller.clientHeight) return; // the scroll bars
    const move = (m) => scroller.scrollTo(start.x - m.clientX, start.y - m.clientY);
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', stop);
      scroller.classList.remove('panning');
    };
    scroller.classList.add('panning');
    addEventListener('pointermove', move);
    addEventListener('pointerup', stop);
  });
  scroller.addEventListener('scroll', () => Object.assign(view, { left: scroller.scrollLeft, top: scroller.scrollTop }));

  // Files and links dragged in from the computer or another window.
  const brings = (e) => ['Files', 'text/uri-list'].some((t) => e.dataTransfer.types.includes(t));
  el.addEventListener('dragover', (e) => {
    if (!brings(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    el.classList.add('drop-here');
  });
  el.addEventListener('dragleave', (e) => !el.contains(e.relatedTarget) && el.classList.remove('drop-here'));
  el.addEventListener('drop', (e) => {
    el.classList.remove('drop-here');
    if (!brings(e)) return;
    e.preventDefault();
    const where = api.spotAt(e.clientX, e.clientY);
    const files = [...e.dataTransfer.files];
    const url = e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find((l) => l && !l.startsWith('#'));
    if (files.length) on.files(files, where);
    else if (url) on.link(url, where);
  });

  const api = {
    el,
    /** `list`: [{ id, x, y, name, body, className }] */
    draw(list, strings) {
      const focused = canvas.contains(document.activeElement) && document.activeElement.closest('.sticker')?.dataset.id;
      from = '';
      links = strings;
      items = list.map(({ body, className, ...item }) => {
        item.el = h('article', { class: `sticker ${className}`, 'data-id': item.id }, body);
        item.el.prepend(pin(item));
        movable(item);
        return item;
      });
      tieFrom('');
      canvas.replaceChildren(svg, ...items.map((i) => i.el));
      if (!items.length) canvas.append(h('p', { class: 'pin-empty' }, 'Drag thoughts, photos and files here, or use Add.'));
      drawStrings();
      fit();
      showZoom();
      if (focused) canvas.querySelector(`.sticker[data-id="${CSS.escape(focused)}"] .sticker-open`)?.focus({ preventScroll: true });
    },
    /** Once it is on screen: back to where it was. */
    ready() {
      fit();
      scroller.scrollTo(view.left || 0, view.top || 0);
    },
    spotAt: (clientX, clientY) => {
      const p = at(clientX, clientY);
      return keepIn(p.x - STICKER_W / 2, p.y - 24);
    },
    visible: () => ({ x: scroller.scrollLeft / view.zoom, y: scroller.scrollTop / view.zoom, width: (scroller.clientWidth || 700) / view.zoom }),
    show(id) {
      const item = find(id);
      if (!item) return;
      const z = view.zoom;
      const seen = item.x * z >= scroller.scrollLeft && (item.x + STICKER_W) * z <= scroller.scrollLeft + scroller.clientWidth && item.y * z >= scroller.scrollTop && (item.y + 120) * z <= scroller.scrollTop + scroller.clientHeight;
      if (!seen) scroller.scrollTo(item.x * z - scroller.clientWidth / 2 + (STICKER_W * z) / 2, item.y * z - 40);
      item.el.classList.add('found-it');
      setTimeout(() => item.el.classList.remove('found-it'), 1200);
    },
  };
  new ResizeObserver(() => el.isConnected && fit()).observe(scroller);
  return api;
}
