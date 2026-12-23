// The train logo, and the pixel train that crosses the top of the Thoughts screen. It pulls one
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
  idea: ['#f7d548', '#c9a51e'],
  todo: ['#7ccb82', '#3f9a4d'],
  reference: ['#7fb2ea', '#4a7fbd'],
  question: ['#d59be8', '#9d5fb5'],
  journal: ['#c99a6b', '#8a5a38'],
};
const LAP = 18_000; // milliseconds to cross the screen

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
  const wagons = kinds.length * 13;
  const width = wagons + 21;
  const svg = shape('svg', { viewBox: `0 0 ${width} 22`, width: width * 2, height: 44, 'shape-rendering': 'crispEdges' });
  // The newest note rides right behind the engine.
  kinds.forEach((kind, i) => {
    const x = wagons - (i + 1) * 13;
    const [c, s] = KINDS[kind] || KINDS.idea;
    shape('rect', { x: x + 12, y: top + 9, width: 1, height: 1, fill: COLORS.o }, svg);
    draw(svg, WAGON, x, top, { ...COLORS, c, s });
    wheel(svg, x + 3, 20, 1.5);
    wheel(svg, x + 9, 20, 1.5);
  });
  draw(svg, ENGINE, wagons, top, COLORS);
  wheel(svg, wagons + 4, 19.5, 2);
  wheel(svg, wagons + 10.5, 20, 1.5);
  wheel(svg, wagons + 15.5, 20, 1.5);
  for (let i = 0; i < 3; i++) shape('circle', { cx: wagons + 15.5, cy: 7, r: 1.8, class: `train-smoke puff-${i}` }, svg);

  const cars = document.createElement('div');
  cars.className = 'train-cars';
  cars.append(svg);
  const run = document.createElement('div');
  run.className = 'train-run';
  run.append(cars);
  const track = document.createElement('div');
  track.className = 'train-track';
  track.setAttribute('aria-hidden', 'true');
  track.append(run);
  // Keep rolling from the same place when the list is redrawn.
  const delay = `-${Math.round(performance.now() % LAP)}ms`;
  for (const el of [run, cars]) {
    el.style.animationDuration = `${LAP}ms`;
    el.style.animationDelay = delay;
  }
  return track;
}

// Letters are 7 squares tall; an eighth row is for the tail of the g.
const LETTERS = {
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  r: ['', '', '#.##', '##..', '#...', '#...', '#...'],
  a: ['', '', '.###.', '....#', '.####', '#...#', '.####'],
  i: ['#', '', '#', '#', '#', '#', '#'],
  n: ['', '', '####.', '#...#', '#...#', '#...#', '#...#'],
  o: ['', '', '.###.', '#...#', '#...#', '#...#', '.###.'],
  f: ['.##', '#..', '###', '#..', '#..', '#..', '#..'],
  h: ['#....', '#....', '####.', '#...#', '#...#', '#...#', '#...#'],
  u: ['', '', '#...#', '#...#', '#...#', '#...#', '.####'],
  g: ['', '', '.####', '#...#', '#...#', '.####', '....#', '.###.'],
  t: ['.#.', '.#.', '###', '.#.', '.#.', '.#.', '.##'],
};
// Top to bottom, like the sun going down on the logo's yellow and orange.
const SUNSET = ['#ffe08a', '#ffd15c', '#ffc452', '#f9b14c', '#f29d48', '#ea8a45', '#e27a42', '#e27a42'];

/** The app's name in pixel letters, on two lines. */
export function wordmark() {
  const svg = shape('svg', { class: 'wordmark', role: 'img', 'aria-label': 'Train of Thought', 'shape-rendering': 'crispEdges' });
  let widest = 0;
  ['Train of', 'Thought'].forEach((line, l) => {
    let x = 0;
    for (const ch of line) {
      const rows = LETTERS[ch];
      if (rows) rows.forEach((row, y) => draw(svg, [row.replaceAll('#', 'c')], x, l * 8 + y, { c: SUNSET[y] }));
      x += rows ? Math.max(...rows.map((r) => r.length)) + 1 : 2;
    }
    widest = Math.max(widest, x - 1);
  });
  svg.setAttribute('viewBox', `0 0 ${widest} 16`);
  svg.setAttribute('width', widest * 3);
  svg.setAttribute('height', 48);
  return svg;
}

/** The app's logo: a smiling engine with a thought cloud for smoke. */
export function logo() {
  const svg = shape('svg', { viewBox: '14 4 242 326', class: 'logo', role: 'img', 'aria-label': 'Train of Thought' });
  const [amber, orange, yellow, navy] = ['#e8a24f', '#e18845', '#eebd5f', '#1d2a44'];
  const circle = (cx, cy, r, fill) => shape('circle', { cx, cy, r, fill }, svg);
  const path = (d, attrs) => shape('path', { d, ...attrs }, svg);
  // cloud and puffs
  path('M41 97a26 26 0 1 1 14-48a42 42 0 0 1 83-10a30 30 0 1 1 10 58z', { fill: amber });
  path('M144 49q14 3 16 18', { fill: 'none', stroke: '#f3c988', 'stroke-width': 7, 'stroke-linecap': 'round' });
  circle(155, 122, 15.5, amber);
  circle(178.5, 149.5, 10.5, amber);
  // chimney, boiler, cab
  path('M178 173h36a4 4 0 0 1 4 4q0 7-6 8l-1 21h-31l-1-21q-6-1-6-8a4 4 0 0 1 4-4z', { fill: '#dc7f40' });
  path('M130 204h100a22 22 0 0 1 22 22v51a22 22 0 0 1-22 22h-100z', { fill: yellow });
  path('M133 204h7v95h-7z', { fill: '#d99a4c' });
  path('M140 240h112v10h-112z', { fill: '#dc7f40' });
  path('M57 155h35a38 38 0 0 1 38 38v106h-91a20 20 0 0 1-20-20v-86a38 38 0 0 1 38-38z', { fill: yellow });
  // window and face
  path('M56 176h34a16 16 0 0 1 16 16v20a8 8 0 0 1-8 8h-50a8 8 0 0 1-8-8v-20a16 16 0 0 1 16-16z', { fill: navy });
  circle(51, 243, 6.2, navy);
  circle(99, 243, 6.2, navy);
  path('M68.5 248.5q6 7 12 0', { fill: 'none', stroke: navy, 'stroke-width': 3, 'stroke-linecap': 'round' });
  for (const x of [66.5, 137, 205]) {
    circle(x, 300, 27.5, orange);
    circle(x, 300, 10, navy);
  }
  return svg;
}
