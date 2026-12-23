// The round picture for the account, top right: the user's photo (or their initial)
// when signed in, and a pixel cat when not. Each cat color has its own look,
// and one is picked at random every time the app opens.

// Left half of a 16×16 cat, mirrored to make the whole face.
// o outline · f fur · i inner ear · e eye · n nose · w muzzle
const HALF = ['........', '..oo....', '..ofo...', '..ofio..', '..offooo', '..offfff', '.offffff', '.offffff', '.offeeff', '.offeeff', '.offffwn', '.offffww', '..offfww', '...offff', '....oooo', '........'];

// `marks` paint extra pixels on top: [row, first column, letters]; "." keeps what's there.
const CATS = {
  orange: {
    // tabby stripes
    colors: { f: '#f59a3c', s: '#c8641b', i: '#ffd0a6', bg: '#fde6cc' },
    marks: [[4, 6, 's..s'], [5, 6, 's..s'], [6, 7, 'ss'], [8, 2, 'ss........ss'], [11, 2, 'ss........ss']],
  },
  blue: {
    // fast asleep
    colors: { f: '#7fb2ea', s: '#a9cef5', i: '#d5e6fa', bg: '#dcebfb' },
    marks: [[8, 4, 'ff....ff'], [9, 3, 'ooo....ooo'], [5, 6, 'ssss']],
  },
  pink: {
    // a bow and rosy cheeks
    colors: { f: '#f7a8c4', s: '#ee6f9c', r: '#d92f66', i: '#fde0ea', bg: '#fde4ed' },
    marks: [[2, 9, 'rr.rr'], [3, 9, 'rrrrr'], [4, 9, 'rr.rr'], [10, 2, 'ss........ss']],
  },
  yellow: {
    // a patch over one eye
    colors: { f: '#f7d548', s: '#fff3bf', i: '#fff0b8', bg: '#fdf5cf' },
    marks: [[6, 9, 'ssss'], [7, 8, 'ssssss'], [8, 8, 'ss..ss'], [9, 8, 'ss..ss'], [10, 9, '.sss']],
  },
  green: {
    // a sprout on its head and a wink
    colors: { f: '#7ccb82', s: '#3f9a4d', i: '#cdeccf', bg: '#dff3e0' },
    marks: [[1, 5, 'ss..ss'], [2, 6, 'ssss'], [3, 7, 'ss'], [8, 10, 'ff'], [9, 9, 'ooo']],
  },
  brown: {
    // dark ears and mask
    colors: { f: '#c99a6b', s: '#6b4226', i: '#8a5a38', w: '#8a5a38', bg: '#f0e2d3' },
    marks: [[2, 3, 's........s'], [3, 3, 's........s'], [7, 4, 'ss....ss'], [8, 3, 's........s'], [9, 3, 's........s'], [10, 4, 'ss....ss'], [11, 5, 's....s']],
  },
};
const BASE = { o: '#3a2f3f', e: '#2b2330', n: '#e5677f', w: '#ffffff' };

const names = Object.keys(CATS);
const today = names[Math.floor(Math.random() * names.length)];

const SVG = 'http://www.w3.org/2000/svg';

export function pixelCat(name = today) {
  const { colors, marks } = CATS[name];
  const grid = HALF.map((row) => [...row, ...[...row].reverse()]);
  for (const [y, x, letters] of marks) [...letters].forEach((c, i) => c !== '.' && x + i < 16 && (grid[y][x + i] = c));
  const palette = { ...BASE, ...colors };
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '-1 -1 18 18');
  svg.setAttribute('shape-rendering', 'crispEdges');
  const rect = (x, y, width, height, fill) => {
    const r = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width, height, fill })) r.setAttribute(k, v);
    svg.append(r);
  };
  rect(-1, -1, 18, 18, colors.bg);
  grid.forEach((row, y) => {
    for (let x = 0; x < 16; ) {
      let end = x + 1;
      while (end < 16 && row[end] === row[x]) end++;
      if (row[x] !== '.') rect(x, y, end - x, 1, palette[row[x]]);
      x = end;
    }
  });
  return svg;
}

export function avatar(account, cls = '') {
  const el = document.createElement('span');
  el.className = `avatar ${cls}`;
  el.setAttribute('aria-hidden', 'true');
  if (!account) {
    el.dataset.cat = today;
    el.append(pixelCat());
  } else if (account.photo) {
    const img = document.createElement('img');
    img.src = account.photo;
    img.alt = '';
    el.append(img);
  } else el.textContent = account.email[0].toUpperCase();
  return el;
}
