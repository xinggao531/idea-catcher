import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookHere } from '../../related.js';
import { TYPES, boardOf, connect, disconnect, freeSpot, matchByWords, noteIdsOn, openSuggestions, picturesOn, projectsByNote, takeOff } from '../../board.js';

const note = (id, text, extra = {}) => ({ id, text, title: '', projectId: '', createdAt: 1, ...extra });

test('matching finds shared words, in any language, and leaves the rest', () => {
  const notes = [note('a', 'Golden light over the vineyards in France'), note('b', 'Buy oat milk and dog treats'), note('c', '海边的日落很安静')];
  assert.deepEqual(matchByWords('A film about France', notes).map((m) => m.noteId), ['a']);
  assert.deepEqual(matchByWords('一个关于日落的视频', notes).map((m) => m.noteId), ['c']);
  assert.match(matchByWords('A film about France', notes)[0].reason, /France/);
});

test('one or two notes are enough to find a match', () => {
  const lavender = note('a', 'Golden light over the lavender fields');
  const milk = note('b', 'Buy oat milk and dog treats');
  for (const notes of [[lavender], [lavender, milk]]) assert.deepEqual(lookHere('A dreamy film about lavender', { notes, images: [] }).map((m) => m.noteId), ['a']);
});

test('a project from before boards shows its notes and keeps their places', () => {
  const project = { id: 'p', name: 'Old' };
  const data = {
    projects: [project, { id: 'q', name: 'New', type: 'video' }],
    modules: [{ id: 'q:refs', projectId: 'q', kind: 'collection', order: 0, content: { items: [{ id: '1', type: 'note', noteId: 'a' }] } }],
    notes: [note('a', 'one', { projectId: 'p', imageIds: ['i'], board: { x: 40, y: 60 } }), note('b', 'two')],
    images: [{ id: 'i', projectId: 'p' }, { id: 'loose', projectId: 'p' }],
    suggestions: ['a', 'b', 'gone'].map((noteId) => ({ id: `q:${noteId}`, projectId: 'q', noteId, state: 'new', createdAt: 1 })),
  };
  const board = boardOf(project, data);
  assert.deepEqual(board.map((m) => m.id), ['p:text', 'p:refs', 'p:board']);
  assert.deepEqual([...noteIdsOn(board)], ['a']);
  const at = (id) => board[2].content.items.filter((i) => (i.noteId || i.imageId) === id).map((i) => [i.x, i.y]);
  assert.deepEqual(at('a'), [[40, 60]]);
  assert.equal(at('loose').length, 1);
  // One note on two boards; suggestions leave out what is on the board or deleted.
  assert.deepEqual(projectsByNote(data).a.map((p) => p.id), ['p', 'q']);
  assert.deepEqual(openSuggestions(data.projects[1], boardOf(data.projects[1], data), data).map((s) => s.noteId), ['b']);
  assert.equal(TYPES.length, 5);
});

test('a project made of sections keeps everything in its text, board and inspiration', () => {
  const project = { id: 'v', name: 'Film', type: 'video' };
  const p = (t) => [{ t: 'p', s: [[t, '']] }];
  const mod = (slug, kind, title, order, content) => ({ id: `v:${slug}`, projectId: 'v', kind, title, order, content });
  const data = {
    modules: [
      mod('refs', 'collection', 'Mood', 0, { items: [{ id: '1', type: 'note', noteId: 'a', annotation: 'keep me' }, { id: '2', type: 'image', imageId: 'pic' }, { id: '9', type: 'link', url: 'https://example.com' }] }),
      mod('storyboard', 'sequence', 'Storyboard', 1, { timed: true, items: [{ id: '3', type: 'note', noteId: 'b', title: 'Opening', seconds: 65 }, { id: '4', type: 'card', title: 'End', text: 'Fade' }, { id: '5', type: 'card', title: 'Empty', text: '', seed: true }] }),
      mod('script', 'text', 'Voiceover', 2, { doc: p('A summer in France') }),
      mod('empty', 'text', 'Sound', 3, { doc: [] }),
      mod('specs', 'specs', 'Specifications', 4, { rows: [{ id: 'd', k: 'Size', v: '20 cm' }, { id: 'm', k: 'Material', v: '' }] }),
      mod('wb', 'whiteboard', 'Whiteboard', 5, { pos: { a: { x: 300, y: 500 } } }),
    ],
    notes: [note('a', 'one'), note('b', 'two')],
    images: [{ id: 'pic' }],
  };
  const before = structuredClone(data);
  const [text, refs, board] = boardOf(project, data);
  assert.deepEqual(data, before);
  assert.deepEqual(text.content.doc.map((b) => [b.t, b.s[0][0]]), [['h', 'Voiceover'], ['p', 'A summer in France'], ['h', 'Specifications'], ['li', 'Size: 20 cm'], ['li', 'Material']]);
  assert.deepEqual(refs.content.items.map((i) => i.noteId), ['a', 'b']);
  assert.equal(refs.content.items[0].annotation, 'keep me');
  const { items, links } = board.content;
  assert.deepEqual(items.filter((i) => i.noteId === 'a').map((i) => [i.x, i.y, i.annotation]), [[300, 500, 'keep me']]);
  assert.ok(items.some((i) => i.imageId === 'pic') && items.some((i) => i.url === 'https://example.com') && items.some((i) => i.title === 'Storyboard'));
  assert.equal(items.find((i) => i.id === '3').annotation, '1:05');
  assert.ok(!items.some((i) => i.title === 'Empty'));
  assert.deepEqual(links, [['3', '4']]);
  assert.ok(items.every((i) => Number.isFinite(i.x) && Number.isFinite(i.y)));
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  // The same every time, so two devices agree. Once converted, the old sections no longer show.
  assert.deepEqual(boardOf(project, data)[2].content, board.content);
  const now = { ...project, layout: 2 };
  assert.deepEqual(boardOf(now, { ...data, modules: [...data.modules.filter((m) => m.id !== 'v:refs'), text, refs, board] }).map((m) => m.content), [text, refs, board].map((m) => m.content));
  assert.deepEqual(boardOf(now, { modules: [] }).map((m) => m.kind), ['text', 'collection', 'board']);
  assert.deepEqual(picturesOn([text, refs, board], {}, { pic: { id: 'pic' } }).map((i) => i.id), ['pic']);
});

test('strings connect two stickers once and go when a sticker goes', () => {
  const c = { items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
  assert.notEqual(connect(c, 'a', 'b'), false);
  assert.equal(connect(c, 'b', 'a'), false);
  assert.equal(connect(c, 'a', 'a'), false);
  assert.equal(connect(c, 'a', 'gone'), false);
  connect(c, 'b', 'c');
  disconnect(c, 'c', 'b');
  assert.deepEqual(c.links, [['a', 'b']]);
  takeOff(c, 'a');
  assert.deepEqual([c.items.map((i) => i.id), c.links], [['b', 'c'], []]);
});

test('new stickers find a free place, also on a narrow screen', () => {
  const items = [];
  for (let i = 0; i < 12; i++) items.push(freeSpot(items, { x: 0, y: 100, width: 300 }));
  for (const [n, a] of items.entries()) for (const b of items.slice(n + 1)) assert.ok(Math.abs(a.x - b.x) >= 176 || Math.abs(a.y - b.y) >= 200);
  assert.ok(items.every((i) => i.y >= 100));
});

test('the nearest town is found, and a big city reaches further', async () => {
  const { gunzipSync } = await import('node:zlib');
  const { readFile } = await import('node:fs/promises');
  const { nearest } = await import('../../places.js');
  const list = gunzipSync(await readFile(new URL('../../places.bin', import.meta.url))).toString();
  const at = (...p) => nearest(list, ...p);
  assert.deepEqual(at(42.3736, -71.1097), { name: 'Cambridge', area: 'US|MA' });
  assert.deepEqual(at(37.7694, -122.4862), { name: 'San Francisco', area: 'US|CA' });
  assert.deepEqual(at(48.8606, 2.3376), { name: 'Paris', area: 'FR' });
  assert.equal(at(31.2304, 121.4737).name, 'Shanghai');
  assert.equal(at(30, -40), null); // the middle of the ocean
});
