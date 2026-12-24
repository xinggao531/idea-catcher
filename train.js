// The pixel train at the top of the Thoughts screen. It pulls one
// wagon for each of the latest notes, colored by the kind of note.

// r body · d dark trim · w window · y brass · o outline
const ENGINE = [
  'ooooooooo....ooooo..',
  '.rrrrrrr......ooo...',
  '.rwwwwrr..y...ooo...',
  '.rwwwwrr.yyy..ooo...',
  '.rwwwwrrrrrrrrrrrr..',
  '.rwwwwrrrrrrrrrrrrr.',
  '.rrrrrrrdrrrrrrrrryy',
  '.rrrrrrrdrrrrrrrrryy',
  '.ddddddddddddddddd..',
  'oooooooooooooooooooo',
];
const WAGON = [
  '...ppppppp..',
  '...pllllpp..',
  '...ppppppp..',
  '...plllppp..',
  '.cccccccccc.',
  '.cccccccccc.',
  '.cccccccccc.',
  '.cccccccccc.',
  '.ssssssssss.',
  'oooooooooooo',
];
const COLORS = { o: '#3a2f3f', r: '#e2574c', d: '#a8352d', w: '#cfe8ff', y: '#ffd15c', p: '#fffdf6', l: '#b9b0bf' };
// Wagon and its shade, by kind of note.
const KINDS = {
  idea: ['#c99a6b', '#8a5a38'],
  todo: ['#7ccb82', '#3f9a4d'],
  reference: ['#7fb2ea', '#4a7fbd'],
  question: ['#d59be8', '#9d5fb5'],
  journal: ['#f7d548', '#c9a51e'],
};
const TIE = 5; // from one railway tie to the next; the animation in styles.css moves them this far

const NS = 'http://www.w3.org/2000/svg';
function shape(tag, attrs, parent) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent?.append(el);
  return el;
}

function draw(svg, rows, left, top, palette) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      let end = x + 1;
      while (end < row.length && row[end] === row[x]) end++;
      if (row[x] !== '.') shape('rect', { x: left + x, y: top + y, width: end - x, height: 1, fill: palette[row[x]] }, svg);
      x = end;
    }
  });
}

function wheel(svg, cx, cy, r) {
  const g = shape('g', { class: 'train-wheel' }, svg);
  shape('circle', { cx, cy, r, fill: COLORS.o }, g);
  shape('rect', { x: cx - 0.5, y: cy - r + 0.5, width: 1, height: r * 2 - 1, fill: COLORS.l }, g);
}

/** @param {string[]} kinds the kinds of the latest notes, newest first */
export function train(kinds) {
  const top = 9; // room for smoke
  const left = 5; // rail showing at each end
  const engine = left + kinds.length * 13;
  const width = engine + 20 + left;
  const svg = shape('svg', { viewBox: `0 0 ${width} 25`, width: width * 3, height: 75, 'shape-rendering': 'crispEdges' });
  // It stays in the middle and the ties roll by underneath.
  const ties = shape('g', { class: 'train-ties' }, svg);
  for (let x = 0; x < width + TIE; x += TIE) shape('rect', { x, y: 23, width: 2, height: 1 }, ties);
  shape('rect', { x: 0, y: 22, width, height: 1, class: 'train-rail' }, svg);
  // The newest note rides right behind the engine.
  kinds.forEach((kind, i) => {
    const x = engine - (i + 1) * 13;
    const [c, s] = KINDS[kind] || KINDS.idea;
    shape('rect', { x: x + 12, y: top + 9, width: 1, height: 1, fill: COLORS.o }, svg);
    draw(svg, WAGON, x, top, { ...COLORS, c, s });
    wheel(svg, x + 3, 20.5, 1.5);
    wheel(svg, x + 9, 20.5, 1.5);
  });
  draw(svg, ENGINE, engine, top, COLORS);
  wheel(svg, engine + 4, 20, 2);
  wheel(svg, engine + 10.5, 20.5, 1.5);
  wheel(svg, engine + 15.5, 20.5, 1.5);
  for (let i = 0; i < 3; i++) shape('circle', { cx: engine + 15.5, cy: 7, r: 1.8, class: `train-smoke puff-${i}` }, svg);
  const track = document.createElement('div');
  track.className = 'train-track';
  track.setAttribute('aria-hidden', 'true');
  track.append(svg);
  return track;
}
