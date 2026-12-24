// The drawing pad: a freehand pencil plus simple shapes for sketches and
// wireframes. A drawing is a list of items on a white page, so it can be
// reopened and edited; a PNG is made from it for the board and the AI.
//
//   pen:                              { t, c, s, p: [x, y, x, y, …] }
//   square, rect, circle, line, arrow: { t, c, s, x1, y1, x2, y2 }
//   text:                             { t, c, s, x, y, text }   (s = font size)
//
// Items are never changed in place, so undo only has to keep old lists.

import { ask } from './dialog.js';

const COLORS = [
  ['#24212a', 'Black'],
  ['#d93a2f', 'Red'],
  ['#2467d1', 'Blue'],
  ['#1f8f4d', 'Green'],
  ['#e08a00', 'Orange'],
];
const SIZES = [
  [2, 'Thin'],
  [4, 'Medium'],
  [9, 'Thick'],
];
const TOOLS = [
  ['move', 'Move', 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3'],
  ['pen', 'Pencil', 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4'],
  ['square', 'Square', 'M5 5h14v14H5z'],
  ['rect', 'Rectangle', 'M2 7h20v10H2z'],
  ['circle', 'Circle', 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16'],
  ['line', 'Line', 'M4 20L20 4'],
  ['arrow', 'Arrow', 'M4 20L20 4M11 4h9v9'],
  ['text', 'Text', 'M5 6V4h14v2M12 4v16M9 20h6'],
  ['erase', 'Eraser', 'M8 20l-5-5L14 4l7 7-9 9zM8 20h13M9 9l7 7'],
];
const BOXES = new Set(['square', 'rect', 'circle']);
const LINES = new Set(['line', 'arrow']);
const FONT = '-apple-system, system-ui, sans-serif';
const MAX_JSON = 150_000; // the server refuses records over 200,000 characters

const round = (n) => Math.round(n * 10) / 10;

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  e.append(...children);
  return e;
}

function icon(path) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}

// ---------- geometry ----------

const measure = document.createElement('canvas').getContext('2d');

function bounds(it) {
  if (it.t === 'pen') {
    let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < it.p.length; i += 2) {
      x1 = Math.min(x1, it.p[i]);
      x2 = Math.max(x2, it.p[i]);
      y1 = Math.min(y1, it.p[i + 1]);
      y2 = Math.max(y2, it.p[i + 1]);
    }
    return { x1, y1, x2, y2 };
  }
  if (it.t === 'text') {
    measure.font = `600 ${it.s}px ${FONT}`;
    return { x1: it.x, y1: it.y, x2: it.x + measure.measureText(it.text).width, y2: it.y + it.s * 1.2 };
  }
  return { x1: Math.min(it.x1, it.x2), y1: Math.min(it.y1, it.y2), x2: Math.max(it.x1, it.x2), y2: Math.max(it.y1, it.y2) };
}

function segmentDistance(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / len)) : 0;
  return Math.hypot(x - x1 - t * dx, y - y1 - t * dy);
}

/** Distance from a point to the ink of an item (0 anywhere on a text). */
function inkDistance(it, x, y) {
  if (it.t === 'pen') {
    let d = Math.hypot(x - it.p[0], y - it.p[1]);
    for (let i = 2; i < it.p.length; i += 2) d = Math.min(d, segmentDistance(x, y, it.p[i - 2], it.p[i - 1], it.p[i], it.p[i + 1]));
    return d;
  }
  if (LINES.has(it.t)) return segmentDistance(x, y, it.x1, it.y1, it.x2, it.y2);
  const b = bounds(it);
  const inside = x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2;
  if (it.t === 'text') return inside ? 0 : Math.hypot(Math.max(b.x1 - x, 0, x - b.x2), Math.max(b.y1 - y, 0, y - b.y2));
  if (it.t === 'circle') return Math.abs(Math.hypot(x - (b.x1 + b.x2) / 2, y - (b.y1 + b.y2) / 2) - (b.x2 - b.x1) / 2);
  return Math.min(
    segmentDistance(x, y, b.x1, b.y1, b.x2, b.y1),
    segmentDistance(x, y, b.x2, b.y1, b.x2, b.y2),
    segmentDistance(x, y, b.x2, b.y2, b.x1, b.y2),
    segmentDistance(x, y, b.x1, b.y2, b.x1, b.y1)
  );
}

/** The item under a finger: the nearest ink first, else the smallest shape around it. */
function pick(items, x, y, reach, { insideToo = true } = {}) {
  let found = null;
  let best = reach;
  for (const it of items) {
    const d = inkDistance(it, x, y) - (it.t === 'text' ? 0 : it.s / 2);
    if (d <= best) {
      best = Math.max(d, 0);
      found = it;
    }
  }
  if (found || !insideToo) return found;
  let area = Infinity;
  for (const it of items) {
    if (!BOXES.has(it.t)) continue;
    const b = bounds(it);
    const a = (b.x2 - b.x1) * (b.y2 - b.y1);
    if (x >= b.x1 && x <= b.x2 && y >= b.y1 && y <= b.y2 && a <= area) {
      area = a;
      found = it;
    }
  }
  return found;
}

function moved(it, dx, dy) {
  if (it.t === 'pen') return { ...it, p: it.p.map((v, i) => round(v + (i % 2 ? dy : dx))) };
  if (it.t === 'text') return { ...it, x: round(it.x + dx), y: round(it.y + dy) };
  return { ...it, x1: round(it.x1 + dx), y1: round(it.y1 + dy), x2: round(it.x2 + dx), y2: round(it.y2 + dy) };
}

/** Squares and circles keep equal sides, in whichever direction the finger went. */
function boxTo(t, x1, y1, x2, y2) {
  if (t === 'rect' || LINES.has(t)) return { x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2) };
  const side = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
  return { x1: round(x1), y1: round(y1), x2: round(x1 + (x2 < x1 ? -side : side)), y2: round(y1 + (y2 < y1 ? -side : side)) };
}

/** Drag points of the selected item: both ends of a line, or the bottom-right corner. */
function handles(it) {
  if (LINES.has(it.t)) return [{ k: 'start', x: it.x1, y: it.y1 }, { k: 'end', x: it.x2, y: it.y2 }];
  const b = bounds(it);
  return [{ k: 'corner', x: b.x2, y: b.y2 }];
}

function resized(it, k, x, y) {
  if (k === 'start') return { ...it, x1: round(x), y1: round(y) };
  if (k === 'end') return { ...it, x2: round(x), y2: round(y) };
  const b = bounds(it);
  const w = Math.max(x - b.x1, 12);
  const h = Math.max(y - b.y1, 12);
  if (BOXES.has(it.t)) return { ...it, ...boxTo(it.t, b.x1, b.y1, b.x1 + w, b.y1 + h) };
  if (it.t === 'text') return { ...it, s: round(Math.min(200, Math.max(10, h / 1.2))) };
  const sx = b.x2 - b.x1 > 1 ? w / (b.x2 - b.x1) : 1;
  const sy = b.y2 - b.y1 > 1 ? h / (b.y2 - b.y1) : 1;
  return { ...it, p: it.p.map((v, i) => round(i % 2 ? b.y1 + (v - b.y1) * sy : b.x1 + (v - b.x1) * sx)) };
}

/** Drop points that barely bend the line (Ramer-Douglas-Peucker). */
function simplify(p, tolerance) {
  const n = p.length / 2;
  if (n < 3) return p;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = 0;
    let at = 0;
    for (let i = a + 1; i < b; i++) {
      const d = segmentDistance(p[i * 2], p[i * 2 + 1], p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1]);
      if (d > far) [far, at] = [d, i];
    }
    if (far > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return p.filter((_, i) => keep[i >> 1]);
}

// ---------- painting ----------

function paint(ctx, it) {
  ctx.strokeStyle = ctx.fillStyle = it.c;
  ctx.lineWidth = it.s;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  if (it.t === 'pen') {
    const { p } = it;
    if (p.length < 4) {
      ctx.arc(p[0], p[1], it.s / 2, 0, Math.PI * 2);
      return ctx.fill();
    }
    ctx.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length - 2; i += 2) ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
    ctx.lineTo(p[p.length - 2], p[p.length - 1]);
  } else if (it.t === 'text') {
    ctx.font = `600 ${it.s}px ${FONT}`;
    ctx.textBaseline = 'top';
    return ctx.fillText(it.text, it.x, it.y + it.s * 0.1);
  } else if (LINES.has(it.t)) {
    ctx.moveTo(it.x1, it.y1);
    ctx.lineTo(it.x2, it.y2);
    if (it.t === 'arrow') {
      const angle = Math.atan2(it.y2 - it.y1, it.x2 - it.x1);
      const size = 10 + it.s * 2;
      for (const side of [-1, 1]) {
        ctx.moveTo(it.x2, it.y2);
        ctx.lineTo(it.x2 - size * Math.cos(angle + side * 0.5), it.y2 - size * Math.sin(angle + side * 0.5));
      }
    }
  } else {
    const b = bounds(it);
    if (it.t === 'circle') ctx.arc((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2, (b.x2 - b.x1) / 2, 0, Math.PI * 2);
    else ctx.rect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
  }
  ctx.stroke();
}

function toBlob({ w, h, items }) {
  const scale = Math.min(3, 1568 / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  for (const it of items) paint(ctx, it);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't save the drawing."))), 'image/png'));
}

/** Keeps very long scribbles small enough to sync. Returns null if that isn't possible. */
function fitForSync(drawing) {
  for (let tolerance = 1; JSON.stringify(drawing).length > MAX_JSON; tolerance *= 2) {
    if (tolerance > 8) return null;
    drawing = { ...drawing, items: drawing.items.map((it) => (it.t === 'pen' ? { ...it, p: simplify(it.p, tolerance) } : it)) };
  }
  return drawing;
}

// ---------- unfinished drawings survive the app being closed ----------

const DRAFT = 'ic.sketch';

function readDraft(key) {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT));
    return d?.key === key && d.drawing?.items?.length ? d.drawing : null;
  } catch {
    return null;
  }
}

export function clearSketchDraft(key) {
  try {
    if (JSON.parse(localStorage.getItem(DRAFT))?.key === key) localStorage.removeItem(DRAFT);
  } catch {}
}

// ---------- the editor ----------

/**
 * Opens the full-screen drawing pad.
 * @param {{drawing?: object, draftKey: string}} options  `drawing` to edit an existing one
 * @returns {Promise<{blob: Blob, drawing: object|null} | null>} null when cancelled
 */
export function openSketch({ drawing, draftKey }) {
  return new Promise((resolve) => {
    const start = readDraft(draftKey) || drawing || { v: 1, w: 0, h: 0, items: [] };
    let { w, h } = start;
    let items = start.items;
    const original = JSON.stringify(drawing?.items || []);
    let undoList = [];
    let redoList = [];
    let tool = 'pen';
    let color = COLORS[0][0];
    let size = SIZES[1][0];
    let selected = null; // index in items
    let live = null; // the item being drawn
    let gesture = null;
    let view = { scale: 1, ratio: 1 };

    const canvas = el('canvas', { class: 'sketch-page', role: 'img', 'aria-label': 'Drawing page' });
    const ctx = canvas.getContext('2d');
    const stage = el('div', { class: 'sketch-stage' }, canvas);

    const button = (label, content, onclick, cls = 'icon') => el('button', { type: 'button', class: cls, 'aria-label': label, title: label, onclick }, content);
    const undoBtn = button('Undo', '↩︎', () => step(undoList, redoList));
    const redoBtn = button('Redo', '↪︎', () => step(redoList, undoList));
    const doneBtn = button('Done', 'Done', () => finish(), 'primary');
    const toolBtns = TOOLS.map(([id, label, path]) => button(label, icon(path), () => setTool(id), 'sketch-tool'));
    const colorBtns = COLORS.map(([c, label]) => {
      const b = button(label, '', () => setColor(c), 'sketch-color');
      b.style.setProperty('--ink', c);
      return b;
    });
    const sizeBtn = button('Line thickness', '', () => nextSize(), 'sketch-size');
    const deleteBtn = button('Delete', '', () => remove(), 'link');
    const hint = el('p', { class: 'sketch-hint', role: 'status' });

    const wrap = el(
      'div',
      { class: 'sketch', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Drawing' },
      el('div', { class: 'sketch-top' }, button('Cancel', 'Cancel', () => cancel(), 'link'), el('div', { class: 'row' }, undoBtn, redoBtn), doneBtn),
      stage,
      hint,
      el('div', { class: 'sketch-tools', role: 'group', 'aria-label': 'Tools' }, ...toolBtns),
      el('div', { class: 'sketch-tools' }, ...colorBtns, sizeBtn, deleteBtn)
    );

    // ----- state changes -----

    const saveDraft = () => {
      try {
        localStorage.setItem(DRAFT, JSON.stringify({ key: draftKey, drawing: { v: 1, w, h, items } }));
      } catch {} // full storage only costs us the safety copy
    };
    const commit = (next, before = items) => {
      undoList.push(before);
      if (undoList.length > 100) undoList.shift();
      redoList = [];
      items = next;
      saveDraft();
      refresh();
    };
    const step = (from, to) => {
      if (!from.length) return;
      to.push(items);
      items = from.pop();
      selected = null;
      saveDraft();
      refresh();
    };
    const replaceAt = (list, i, it) => list.map((old, j) => (j === i ? it : old));
    const setTool = (id) => {
      tool = id;
      selected = null;
      refresh();
    };
    const setColor = (c) => {
      color = c;
      if (selected != null && items[selected].c !== c) commit(replaceAt(items, selected, { ...items[selected], c }));
      refresh();
    };
    const nextSize = () => {
      const i = SIZES.findIndex(([s]) => s === size);
      size = SIZES[(i + 1) % SIZES.length][0];
      const it = items[selected];
      if (it && it.t !== 'text') commit(replaceAt(items, selected, { ...it, s: size }));
      refresh();
    };
    const remove = () => {
      if (selected != null) {
        const i = selected;
        selected = null;
        commit(items.filter((_, j) => j !== i));
      } else if (items.length) commit([]);
    };

    const refresh = () => {
      toolBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(TOOLS[i][0] === tool)));
      const shown = items[selected]?.c || color;
      colorBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(COLORS[i][0] === shown)));
      const [px, label] = SIZES.find(([s]) => s === size);
      sizeBtn.style.setProperty('--size', `${px}px`);
      sizeBtn.setAttribute('aria-label', `Line thickness: ${label}`);
      undoBtn.disabled = !undoList.length;
      redoBtn.disabled = !redoList.length;
      doneBtn.disabled = !items.length;
      deleteBtn.textContent = selected != null ? 'Delete' : 'Clear all';
      deleteBtn.setAttribute('aria-label', deleteBtn.textContent);
      deleteBtn.disabled = !items.length;
      hint.textContent =
        selected != null
          ? `Drag to move · drag a dot to resize${items[selected].t === 'text' ? ' · tap again to edit' : ''}`
          : { move: 'Tap something to select it', pen: 'Draw with your finger', text: 'Tap where the text should go', erase: 'Rub over things to remove them', line: 'Drag to draw a line', arrow: 'Drag to draw an arrow' }[tool] || 'Drag to draw, or tap to drop one';
      draw();
    };

    const draw = () => {
      const k = view.scale * view.ratio;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      for (const it of items) paint(ctx, it);
      if (live) paint(ctx, live);
      if (selected == null) return;
      const it = items[selected];
      const b = bounds(it);
      const pad = 6 / view.scale;
      ctx.lineWidth = 1.5 / view.scale;
      ctx.strokeStyle = ctx.fillStyle = '#2467d1';
      if (!LINES.has(it.t)) {
        ctx.setLineDash([5 / view.scale, 4 / view.scale]);
        ctx.strokeRect(b.x1 - pad, b.y1 - pad, b.x2 - b.x1 + pad * 2, b.y2 - b.y1 + pad * 2);
        ctx.setLineDash([]);
      }
      for (const p of handles(it)) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 7 / view.scale, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    // Fit the page to the space available (it may come from a bigger or smaller screen).
    const fit = () => {
      const { clientWidth: sw, clientHeight: sh } = stage;
      if (!sw || !sh) return;
      if (!w) [w, h] = [sw, sh];
      const scale = Math.min(sw / w, sh / h);
      const ratio = window.devicePixelRatio || 1;
      view = { scale, ratio };
      canvas.style.width = `${w * scale}px`;
      canvas.style.height = `${h * scale}px`;
      canvas.width = Math.round(w * scale * ratio);
      canvas.height = Math.round(h * scale * ratio);
      draw();
    };

    // ----- fingers, pencils and mice -----

    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) / view.scale, y: (e.clientY - r.top) / view.scale };
    };
    const reach = () => 16 / view.scale;

    const eraseAt = (x, y) => {
      const hit = pick(items, x, y, reach(), { insideToo: false });
      if (!hit) return;
      items = items.filter((it) => it !== hit);
      draw();
    };

    const askText = (text = '') => prompt('Text', text)?.trim();

    canvas.addEventListener('pointerdown', (e) => {
      if (gesture || e.button > 0) return; // ignore a second finger or a resting palm
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const { x, y } = at(e);
      gesture = { id: e.pointerId, x, y, before: items, moved: false };
      if (tool === 'pen') live = { t: 'pen', c: color, s: size, p: [round(x), round(y)] };
      else if (tool === 'erase') eraseAt(x, y);
      else if (tool === 'move') {
        const handle = selected != null && handles(items[selected]).find((p) => Math.hypot(p.x - x, p.y - y) <= 22 / view.scale);
        if (handle) gesture.handle = handle.k;
        else {
          const hit = pick(items, x, y, reach());
          gesture.again = hit && items.indexOf(hit) === selected;
          selected = hit ? items.indexOf(hit) : null;
        }
        gesture.item = items[selected];
        refresh();
      }
      if (live) draw();
    });

    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== gesture?.id) return;
      const { x, y } = at(e);
      const g = gesture;
      if (Math.hypot(x - g.x, y - g.y) * view.scale > 5) g.moved = true;
      if (tool === 'pen') {
        const events = e.getCoalescedEvents?.() || [];
        for (const ev of events.length ? events : [e]) {
          const p = at(ev);
          live.p.push(round(p.x), round(p.y));
        }
      } else if (tool === 'erase') return eraseAt(x, y);
      else if (tool === 'move') {
        if (!g.moved || !g.item) return;
        items = replaceAt(items, selected, g.handle ? resized(g.item, g.handle, x, y) : moved(g.item, x - g.x, y - g.y));
      } else if (tool !== 'text' && g.moved) live = { t: tool, c: color, s: size, ...boxTo(tool, g.x, g.y, x, y) };
      draw();
    });

    const end = (e) => {
      if (e.pointerId !== gesture?.id) return;
      const g = gesture;
      const done = live;
      gesture = live = null;
      if (e.type === 'pointercancel') {
        items = g.before; // iOS took over (a call, a system swipe): drop the half-made change
        if (selected != null && !items[selected]) selected = null;
        return refresh();
      }
      if (tool === 'pen') commit([...items, { ...done, p: simplify(done.p, 0.5) }]);
      else if (tool === 'erase' || tool === 'move') {
        if (items !== g.before) commit(items, g.before);
        else if (tool === 'move' && g.again && !g.moved && g.item?.t === 'text') {
          const text = askText(g.item.text);
          if (text && text !== g.item.text) commit(replaceAt(items, selected, { ...g.item, text }));
        }
      } else if (tool === 'text') {
        const text = askText();
        if (text) commit([...items, { t: 'text', c: color, s: 22, x: round(g.x), y: round(g.y - 13), text }]);
      } else if (done) commit([...items, done]);
      else if (BOXES.has(tool)) {
        // A tap drops a ready-made shape around the finger.
        const hw = tool === 'rect' ? 60 : 40;
        const hh = tool === 'rect' ? 30 : 40;
        commit([...items, { t: tool, c: color, s: size, ...boxTo(tool, g.x - hw, g.y - hh, g.x + hw, g.y + hh) }]);
      }
      refresh();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    // Stops iOS from scrolling or bouncing the page behind the pad.
    wrap.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

    // ----- opening and closing -----

    const close = (result) => {
      observer.disconnect();
      removeEventListener('keydown', onKey);
      removeEventListener('hashchange', leave);
      wrap.remove();
      resolve(result);
    };
    const leave = () => close(null); // e.g. a back swipe; the draft is kept
    const cancel = async () => {
      if (JSON.stringify(items) !== original && !(await ask(drawing ? 'Discard your changes?' : 'Discard this drawing?', 'Discard'))) return;
      clearSketchDraft(draftKey);
      close(null);
    };
    const finish = async () => {
      doneBtn.disabled = true;
      try {
        const full = { v: 1, w: round(w), h: round(h), items };
        close({ blob: await toBlob(full), drawing: fitForSync(full) });
      } catch (e) {
        hint.textContent = e.message;
        doneBtn.disabled = false;
      }
    };
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) step(redoList, undoList);
        else step(undoList, redoList);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected != null) remove();
      else if (e.key === 'Escape') cancel();
    };

    addEventListener('keydown', onKey);
    addEventListener('hashchange', leave);
    document.body.append(wrap);
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    refresh();
    fit();
  });
}
