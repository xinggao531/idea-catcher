// Reordering by hand: drag a handle, or press the arrow keys on it.

const items = (el) => [...el.parentElement.children].filter((c) => c.dataset.sort !== undefined);
const idsOf = (el) => items(el).map((c) => c.dataset.id);

let live;
function announce(text) {
  if (!live) {
    live = document.createElement('div');
    live.className = 'visually-hidden';
    live.setAttribute('aria-live', 'polite');
    document.body.append(live);
  }
  live.textContent = text;
}

/** Puts `el` where `other` is by moving the ones in between, so `el` itself never leaves the page. */
function swapTo(el, other) {
  const all = items(el);
  const [from, to] = [all.indexOf(el), all.indexOf(other)];
  if (from < to) for (const s of all.slice(from + 1, to + 1)) el.before(s);
  else for (const s of all.slice(to, from).reverse()) el.after(s);
}

const scroller = (el, axis) => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p)[`overflow${axis}`];
    if (/auto|scroll/.test(o) && (axis === 'X' ? p.scrollWidth > p.clientWidth : p.scrollHeight > p.clientHeight)) return p;
  }
  return axis === 'Y' ? document.scrollingElement : null;
};

/**
 * @param {HTMLElement} handle
 * @param {HTMLElement} el the thing that moves; it and its neighbors have data-sort and data-id
 * @param {(ids: string[]) => void} onOrder
 */
export function sortable(handle, el, onOrder) {
  handle.addEventListener('keydown', (e) => {
    const by = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = items(el);
    const other = all[all.indexOf(el) + by];
    if (!other) return;
    swapTo(el, other);
    handle.focus();
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    announce(`Moved to ${items(el).indexOf(el) + 1} of ${all.length}`);
    onOrder(idsOf(el));
  });

  handle.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    const before = idsOf(el).join();
    let last = null; // the neighbor just passed: ignored until the pointer leaves it
    let point = e;
    let frame;
    const [sideways, down] = [scroller(el, 'X'), scroller(el, 'Y')];
    const step = () => {
      const { clientX: x, clientY: y } = point;
      const near = (at, from, to) => (at < from + 50 ? -9 : at > to - 50 ? 9 : 0);
      if (sideways) {
        const r = sideways.getBoundingClientRect();
        sideways.scrollLeft += near(x, r.left, r.right);
      }
      if (down) {
        const r = down === document.scrollingElement ? { top: 0, bottom: innerHeight } : down.getBoundingClientRect();
        down.scrollTop += near(y, r.top, r.bottom);
      }
      const other = items(el).find((s) => {
        const r = s.getBoundingClientRect();
        return s !== el && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
      });
      if (other && other !== last) swapTo(el, other);
      last = other || null;
      frame = requestAnimationFrame(step);
    };
    const move = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!frame && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
      point = ev;
      if (frame) return;
      el.classList.add('moving');
      frame = requestAnimationFrame(step);
    };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(frame);
      el.classList.remove('moving');
      for (const [name, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]]) document.removeEventListener(name, fn);
      if (idsOf(el).join() !== before) onOrder(idsOf(el));
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  });
}
