// The data behind Projects: what a project is made of, and what is in it.
// No screens here (see projects.js).
//
//   project     { id, name, type, description, status: 'active' | 'done', layout: 2, … }
//   modules     the three parts of a project: { id, projectId, kind, content }
//     <project>:text   what is written          { doc }            (see richtext.js)
//     <project>:refs   Inspiration: thoughts    { items: [{ id, type: 'note', noteId }] }
//     <project>:board  stickers and strings     { items: [{ id, type, x, y, … }], links: [[id, id]] }
//   suggestions { id: '<project>:<note>', projectId, noteId, reason, state }
//               state: 'new' → 'seen' → 'added' or 'dismissed'
//
// Projects refer to notes by id, so a note can be in any number of them and is never
// changed by one. The parts are separate records, so writing on one device and arranging
// the board on another don't overwrite each other.
//
// Until 26 December 2026 a project was a list of sections. fromSections() turns those
// into the three parts; the old records stay in storage, unused.

import * as db from './db.js';

export const TYPES = [
  { id: 'post', label: 'Post', icon: 'post' },
  { id: 'video', label: 'Video', icon: 'video' },
  { id: 'app', label: 'App', icon: 'code' },
  { id: 'physical', label: '3D / physical', icon: 'cube' },
  { id: 'open', label: 'Open canvas', icon: 'sparkle' },
];
export const typeOf = (project) => TYPES.find((t) => t.id === project.type) || TYPES.at(-1);

const KIND = { text: 'text', refs: 'collection', board: 'board' };
const PARTS = Object.keys(KIND);
/** Ids are the same on every device, so opening a project twice can't double its parts. */
const part = (projectId, slug, content) => ({
  id: `${projectId}:${slug}`,
  projectId,
  kind: KIND[slug],
  title: slug,
  order: PARTS.indexOf(slug),
  createdAt: Date.now(),
  content: content || (slug === 'text' ? { doc: [] } : slug === 'refs' ? { items: [] } : { items: [], links: [] }),
});

const attached = (note) => note.imageIds || (note.imageId ? [note.imageId] : []);
const noteItem = (id) => ({ id: db.uid(), type: 'note', noteId: id });

/** The three parts of a project: [text, refs, board]. One from before is converted, and only written once it is changed. */
export function boardOf(project, data) {
  if (project.layout !== 2) return fromSections(project, data);
  const byId = Object.fromEntries(data.modules.filter((m) => m.projectId === project.id).map((m) => [m.id, m]));
  return PARTS.map((slug) => byId[`${project.id}:${slug}`] || part(project.id, slug));
}

// ---------- stickers ----------

export const STICKER_W = 176;
const STICKER_H = 230; // about; it depends on the words
const GAP = 24;

/** The first free place from the top left of what is on screen. */
export function freeSpot(items, { x = 0, y = 0, width = 700 } = {}) {
  for (let row = 0; ; row++) {
    for (let at = x + GAP; at === x + GAP || at + STICKER_W <= x + width; at += STICKER_W + GAP) {
      const spot = { x: Math.round(at), y: Math.round(y + GAP + row * 60) };
      if (!items.some((i) => Math.abs(i.x - spot.x) < STICKER_W + 8 && Math.abs(i.y - spot.y) < STICKER_H)) return spot;
    }
  }
}

const sameString = ([a, b], c, d) => (a === c && b === d) || (a === d && b === c);
/** Ties a string between two stickers. Returns false when there is one already. */
export function connect(content, a, b) {
  const has = (id) => content.items.some((i) => i.id === id);
  if (a === b || !has(a) || !has(b) || (content.links ||= []).some((l) => sameString(l, a, b))) return false;
  content.links.push([a, b]);
}
export const disconnect = (content, a, b) => void (content.links = (content.links || []).filter((l) => !sameString(l, a, b)));
export function takeOff(content, id) {
  content.items = content.items.filter((i) => i.id !== id);
  content.links = (content.links || []).filter((l) => !l.includes(id));
}

// ---------- projects made of sections ----------

function fromSections(project, { modules = [], notes = [], images = [] }) {
  const { id } = project;
  let old = modules.filter((m) => m.projectId === id && m.content).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const notesById = Object.fromEntries(notes.map((n) => [n.id, n]));
  const recs = { ...Object.fromEntries(images.map((i) => [i.id, i])), ...notesById };
  if (!project.type) {
    // Older still: notes and pictures belonged to one project and had a place on its whiteboard.
    const mine = notes.filter((n) => n.projectId === id).sort((a, b) => b.createdAt - a.createdAt);
    const inNotes = new Set(mine.flatMap(attached));
    const loose = images.filter((i) => i.projectId === id && !inNotes.has(i.id));
    old = [
      { id: `${id}:refs`, kind: 'collection', content: { items: [...mine.map((n) => ({ id: n.id, type: 'note', noteId: n.id })), ...loose.map((i) => ({ id: i.id, type: 'image', imageId: i.id }))] } },
      { id: `${id}:whiteboard`, kind: 'whiteboard', content: { pos: {} } },
    ];
  }
  const listed = old.flatMap((m) => m.content.items || []);

  // Every thought is kept as inspiration.
  const refs = [];
  for (const m of old) for (const i of m.content.items || []) if (i.type === 'note' && !refs.some((r) => r.noteId === i.noteId)) refs.push(m.id === `${id}:refs` ? { ...i } : { id: `${i.id}:ref`, type: 'note', noteId: i.noteId });

  // What had been arranged on a whiteboard keeps its place.
  const stickers = [];
  const links = [];
  const placed = new Set();
  for (const { content } of old.filter((m) => m.kind === 'whiteboard')) {
    const pos = content.pos || {};
    for (const recId of [...new Set(listed.flatMap((i) => (i.type === 'note' ? [i.noteId, ...(notesById[i.noteId] ? attached(notesById[i.noteId]) : [])] : i.type === 'image' ? [i.imageId] : [])))]) {
      const at = pos[recId] || (!pos.tidy && recs[recId]?.board);
      if (!at || placed.has(recId)) continue;
      placed.add(recId);
      const own = listed.find((i) => (i.noteId || i.imageId) === recId);
      stickers.push({ ...own, seconds: undefined, ...(notesById[recId] ? { type: 'note', noteId: recId } : { type: 'image', imageId: recId }), id: `${recId}:sticker`, x: at.x, y: at.y });
    }
  }

  // The rest goes below, a group for each section, in its order.
  let y = Math.max(0, ...stickers.map((i) => i.y + STICKER_H)) + GAP;
  for (const m of old) {
    const isRefs = m.id === `${id}:refs`;
    const list = (m.content.items || []).filter((i) => !(i.seed && !i.text) && !(isRefs && i.type === 'note') && !(i.type === 'image' && placed.has(i.imageId)));
    if (!list.length) continue;
    if (!isRefs) {
      stickers.push({ id: `${m.id}:label`, type: 'card', title: m.title, text: '', x: GAP, y });
      y += 90;
    }
    list.forEach(({ seed, seconds, ...i }, n) => {
      const length = seconds ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}` : '';
      stickers.push({ ...i, ...(length ? { annotation: [length, i.annotation].filter(Boolean).join(' · ') } : {}), x: GAP + (n % 4) * (STICKER_W + GAP), y: y + Math.floor(n / 4) * (STICKER_H + GAP) });
      if (m.kind === 'sequence' && n) links.push([list[n - 1].id, i.id]);
    });
    y += Math.ceil(list.length / 4) * (STICKER_H + GAP);
  }

  // Everything written, under the name of its section.
  const written = old
    .map((m) => ({
      m,
      doc: docText(m.content.doc) ? m.content.doc : (m.content.rows || []).some((r) => r.v) ? m.content.rows.filter((r) => r.k || r.v).map((r) => ({ t: 'li', s: [[r.v ? `${r.k ? `${r.k}: ` : ''}${r.v}` : r.k, '']] })) : [],
    }))
    .filter((w) => w.doc.length);
  const doc = written.flatMap(({ m, doc: words }) => [...(written.length > 1 || m.title !== 'Notes' ? [{ t: 'h', s: [[m.title, '']] }] : []), ...words]);
  return [part(id, 'text', { doc }), part(id, 'refs', { items: refs }), part(id, 'board', { items: stickers, links })];
}

export const noteIdsOn = (board) => new Set(board.flatMap((m) => m.content.items || []).filter((i) => i.type === 'note').map((i) => i.noteId));

/** note id → the projects it is on. */
export function projectsByNote(data) {
  const map = {};
  for (const p of data.projects) for (const id of noteIdsOn(boardOf(p, data))) (map[id] ||= []).push(p);
  return map;
}

/** The pictures (not other files) on a board, in order, for covers and the whiteboard. */
export function picturesOn(board, notesById, imagesById) {
  const ids = board.flatMap((m) => m.content.items || []).flatMap((i) => (i.type === 'image' ? [i.imageId] : i.type === 'note' && notesById[i.noteId] ? attached(notesById[i.noteId]) : []));
  return [...new Set(ids)].map((id) => imagesById[id]).filter(Boolean);
}

const docText = (doc) => (doc || []).map((b) => b.s.map(([t]) => t).join('')).join('\n').trim();

/** What the project is about, in words, for finding related thoughts. */
export function briefOf(project, board = [], notesById = {}) {
  const parts = [project.name, project.description || project.summary || ''];
  const told = new Set(); // a thought can be inspiration and a sticker
  for (const m of board) {
    parts.push(docText(m.content.doc));
    for (const i of m.content.items || []) {
      const n = !told.has(i.noteId) && notesById[i.noteId];
      if (n) told.add(n.id);
      parts.push(n ? `${n.title || ''} ${(n.tags || []).join(' ')} ${n.text.slice(0, 160)}` : `${i.title || ''} ${i.text || ''}`, i.annotation || '');
    }
  }
  return parts.map((s) => s.trim()).filter(Boolean).join('\n').slice(0, 3000);
}

// ---------- changes ----------

export async function loadBoardData() {
  const [projects, modules, notes, images, suggestions] = await Promise.all(['projects', 'modules', 'notes', 'images', 'suggestions'].map((s) => db.getAll(s)));
  return { projects, modules, notes, images, suggestions };
}

// One change at a time, each starting from what is stored, so quick edits can't undo each other.
let queue = Promise.resolve();
const inTurn = (fn) => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};

/** Writes the three parts of a project that was made of sections. */
async function settle(projectId) {
  const project = await db.get('projects', projectId);
  if (!project) throw new Error('This project was deleted.');
  if (project.layout === 2) return project;
  const [modules, notes, images] = await Promise.all([db.byProject('modules', projectId), db.getAll('notes'), db.getAll('images')]);
  for (const m of fromSections(project, { modules, notes, images })) await db.put('modules', m);
  return db.put('projects', { ...project, type: project.type || 'open', layout: 2, status: project.status || 'active', description: project.description ?? project.summary ?? '' });
}

export const updateProject = (id, change) =>
  inTurn(async () => {
    const project = await settle(id);
    return db.put('projects', { ...project, ...change });
  });

/** `fn` changes the part it is given ('text', 'refs' or 'board'). Nothing is written when it returns false. */
export const editPart = (projectId, slug, fn) =>
  inTurn(async () => {
    await settle(projectId);
    const m = (await db.get('modules', `${projectId}:${slug}`)) || part(projectId, slug);
    const next = structuredClone(m);
    if (fn(next.content) === false) return m;
    return db.put('modules', next);
  });

export async function createProject({ type, name, description, noteIds = [] }) {
  const id = db.uid();
  for (const slug of PARTS) await db.put('modules', part(id, slug, slug === 'refs' ? { items: noteIds.map(noteItem) } : undefined));
  return db.put('projects', { id, name, type, description, layout: 2, status: 'active', category: 'other-project', summary: '', createdAt: Date.now() });
}

/** Puts a thought in a project's Inspiration once. Returns false when it was there already. */
export async function addNote(projectId, noteId) {
  let added = true;
  await editPart(projectId, 'refs', (c) => {
    if (c.items.some((i) => i.noteId === noteId)) return (added = false);
    c.items.push(noteItem(noteId));
  });
  await markSuggestion(projectId, noteId, 'added');
  return added;
}

/** Deletes a project. Its thoughts stay; files that were only ever on this board go. */
export async function deleteProject(id) {
  const only = await boardOnlyImages(id);
  await inTurn(async () => {
    for (const i of only) await db.remove('images', i.id);
    for (const store of ['notes', 'images']) for (const r of await db.byProject(store, id)) await db.put(store, { ...r, projectId: '' });
    for (const store of ['modules', 'suggestions']) for (const r of await db.byProject(store, id)) await db.remove(store, r.id);
    await db.remove('projects', id);
  });
}

/** Sections of a project that has its three parts are only kept as a copy and don't count. */
async function partsInUse() {
  const [projects, modules] = await Promise.all([db.getAll('projects'), db.getAll('modules')]);
  const converted = new Set(projects.filter((p) => p.layout === 2).map((p) => p.id));
  return modules.filter((m) => !converted.has(m.projectId) || PARTS.some((slug) => m.id === `${m.projectId}:${slug}`));
}

/** Pictures and files added straight to this board: part of no thought, and on no other board. */
export async function boardOnlyImages(id) {
  const [notes, modules, mine] = await Promise.all([db.getAll('notes'), partsInUse(), db.byProject('images', id)]);
  const used = new Set([...notes.flatMap(attached), ...modules.filter((m) => m.projectId !== id).flatMap((m) => (m.content.items || []).map((i) => i.imageId))]);
  return mine.filter((i) => !used.has(i.id));
}

/** Is this picture or file on one board only, and in no thought? */
export async function usedOnce(imageId) {
  const [notes, modules] = await Promise.all([db.getAll('notes'), partsInUse()]);
  return !notes.some((n) => attached(n).includes(imageId)) && modules.flatMap((m) => m.content.items || []).filter((i) => i.imageId === imageId).length <= 1;
}

// ---------- suggestions ----------

const suggestionId = (projectId, noteId) => `${projectId}:${noteId}`;

/** Adds suggestions that were never made before. Returns how many are new. */
export async function suggest(projectId, list, state = 'new') {
  let made = 0;
  for (const { noteId, reason } of list) {
    const id = suggestionId(projectId, noteId);
    if (await db.get('suggestions', id)) continue;
    await db.put('suggestions', { id, projectId, noteId, reason: String(reason || '').slice(0, 300), state, createdAt: Date.now() });
    made++;
  }
  return made;
}

export async function markSuggestion(projectId, noteId, state) {
  const s = await db.get('suggestions', suggestionId(projectId, noteId));
  if (s ? s.state !== state : state === 'dismissed') await db.put('suggestions', { reason: '', createdAt: Date.now(), ...s, id: suggestionId(projectId, noteId), projectId, noteId, state });
}

/** Suggestions still waiting for a decision, newest first. */
export function openSuggestions(project, board, { suggestions, notes }) {
  const on = noteIdsOn(board);
  const exists = new Set(notes.map((n) => n.id));
  return suggestions.filter((s) => s.projectId === project.id && (s.state === 'new' || s.state === 'seen') && !on.has(s.noteId) && exists.has(s.noteId)).sort((a, b) => b.createdAt - a.createdAt);
}

// ---------- matching on this device ----------

const COMMON = new Set(
  'the a an and or but to of for in on at with my our your i we you it its this that these those is are was were be been about some any maybe think should would could want like just from into over more very little lot really have has had not can will make making made idea ideas thing things note notes new one two project projects create something short long good great'.split(' ')
);
const IS_HAN = /\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}/u;
const HAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;

/** The words of a text that say something. Chinese and Japanese have no spaces, so pairs of characters stand in. */
export function keywords(text) {
  const out = new Set();
  const s = text.toLowerCase();
  for (const run of s.match(HAN) || []) for (let i = 0; i < run.length - 1; i++) out.add(run.slice(i, i + 2));
  for (const w of s.replace(HAN, ' ').match(/[\p{L}\p{N}]+/gu) || []) {
    if (w.length < 3 || COMMON.has(w)) continue;
    out.add(w.length > 4 ? w.replace(/(?:ies|y|s)$/, '') : w.replace(/s$/, ''));
  }
  return out;
}

export function noteText(note, imagesById = {}) {
  const files = attached(note).map((id) => imagesById[id]).filter(Boolean);
  return [note.title, note.text, (note.tags || []).join(' '), ...files.map((i) => `${i.caption || ''} ${i.description || ''} ${i.file?.name || ''}`)].filter(Boolean).join('\n');
}

/** Notes that share telling words with a brief, best first: [{ noteId, reason, score }]. */
export function matchByWords(brief, notes, imagesById = {}) {
  const wanted = keywords(brief);
  const docs = notes.map((n) => ({ n, text: noteText(n, imagesById) })).map((d) => ({ ...d, words: keywords(d.text) }));
  const count = {};
  for (const d of docs) for (const w of d.words) if (wanted.has(w)) count[w] = (count[w] || 0) + 1;
  // With only a few notes, how rare a word is says nothing yet.
  const size = Math.max(docs.length, 20);
  const found = [];
  for (const { n, text, words } of docs) {
    // A word that is in most notes says little about any of them.
    const hits = [...words].filter((w) => wanted.has(w) && (docs.length < 6 || count[w] <= docs.length * 0.5));
    if (!hits.length) continue;
    const score = hits.reduce((s, w) => s + Math.log(1 + size / count[w]) * (w.length >= 4 || IS_HAN.test(w) ? 1 : 0.6), 0);
    const shown = hits.sort((a, b) => count[a] - count[b]).slice(0, 2).map((w) => (text.match(/[\p{L}\p{N}]+/gu) || []).find((t) => t.toLowerCase().startsWith(w) && t.length <= 24) || w);
    found.push({ noteId: n.id, score, reason: `Also mentions ${[...new Set(shown.map((w) => `“${w}”`))].join(' and ')}` });
  }
  return found.sort((a, b) => b.score - a.score);
}
