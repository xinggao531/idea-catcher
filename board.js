// The data behind Projects: types, their starting sections, and what is on a board.
// No screens here (see projects.js).
//
//   project     { id, name, type, description, status: 'active' | 'done', … }
//   modules     one section of a board: { id, projectId, kind, title, order, half, content }
//   suggestions { id: '<project>:<note>', projectId, noteId, reason, state }
//               state: 'new' → 'seen' → 'added' or 'dismissed'
//
// Boards refer to notes by id, so a note can be on any number of them and is never
// changed by one. Sections are separate records so two devices can edit different
// sections of the same board without overwriting each other.

import * as db from './db.js';

export const TYPES = [
  { id: 'post', label: 'Post', icon: 'post', outline: 'Draft' },
  { id: 'video', label: 'Video', icon: 'video', outline: 'Outline' },
  { id: 'app', label: 'App', icon: 'code', outline: 'Outline' },
  { id: 'physical', label: '3D / physical', icon: 'cube', outline: 'Outline' },
  { id: 'open', label: 'Open canvas', icon: 'sparkle', outline: 'Outline' },
];
export const typeOf = (project) => TYPES.find((t) => t.id === project.type) || TYPES.at(-1);

/** The building blocks. `items` kinds hold thoughts, pictures, files, cards and links in order. */
export const KINDS_OF_SECTION = {
  collection: { label: 'Thoughts and pictures', icon: 'image', items: true },
  sequence: { label: 'Sequence', icon: 'film', items: true },
  compare: { label: 'Comparison', icon: 'compare', items: true },
  links: { label: 'Links and files', icon: 'link', items: true },
  text: { label: 'Text', icon: 'text' },
  specs: { label: 'Specifications', icon: 'list' },
  whiteboard: { label: 'Whiteboard', icon: 'draw' },
};
export const holdsItems = (m) => !!KINDS_OF_SECTION[m.kind]?.items;

const card = (title) => ({ id: title.toLowerCase(), type: 'card', title, text: '', seed: true });
// [slug, kind, title, extra]. `refs` is where chosen thoughts go, whatever it is called.
const TEMPLATES = {
  post: [['refs', 'collection', 'Inspiration'], ['sequence', 'sequence', 'Post sequence'], ['draft', 'text', 'Caption draft']],
  video: [
    ['refs', 'collection', 'Mood & references'],
    ['storyboard', 'sequence', 'Storyboard', { content: { timed: true, items: [] } }],
    ['script', 'text', 'Voiceover', { half: true }],
    ['sound', 'text', 'Sound direction', { half: true }],
  ],
  app: [
    ['problem', 'collection', 'Problem & audience', { content: { items: [card('Problem'), card('Audience')] } }],
    ['refs', 'collection', 'Design direction'],
    ['features', 'collection', 'Feature concepts'],
    ['prototype', 'links', 'Prototype'],
  ],
  physical: [
    ['refs', 'collection', 'Visual references'],
    ['forms', 'compare', 'Form explorations'],
    ['specs', 'specs', 'Specifications', { half: true, content: { rows: ['Dimensions', 'Material', 'Finish'].map((k) => ({ id: k.toLowerCase(), k, v: '' })) } }],
    ['prototype-notes', 'text', 'Prototype notes', { half: true }],
  ],
  open: [['refs', 'collection', 'Inspiration'], ['freeform', 'text', 'Notes']],
};
const REFS_TITLES = Object.values(TEMPLATES).map((t) => t.find(([slug]) => slug === 'refs')[2]);

export const emptyContent = (kind) => (KINDS_OF_SECTION[kind].items ? { items: [] } : kind === 'specs' ? { rows: [] } : kind === 'text' ? { doc: [] } : { pos: {} });

/** Default sections have ids both devices agree on, so opening a board twice can't double them. */
const section = (projectId, [slug, kind, title, extra = {}], order) => ({
  id: `${projectId}:${slug}`,
  projectId,
  kind,
  title,
  order,
  half: false,
  createdAt: Date.now(),
  ...extra,
  content: structuredClone(extra.content || emptyContent(kind)),
});
const template = (projectId, type) => (TEMPLATES[type] || TEMPLATES.open).map((t, i) => section(projectId, t, i));

const attached = (note) => note.imageIds || (note.imageId ? [note.imageId] : []);
const noteItem = (id) => ({ id: db.uid(), type: 'note', noteId: id });
const imageItem = (id) => ({ id: db.uid(), type: 'image', imageId: id });

/**
 * The sections of a board, in order. A project from before boards has none saved:
 * it is shown with its notes and whiteboard, and only written once it is changed.
 */
export function boardOf(project, { modules, notes, images }) {
  if (project.type) return modules.filter((m) => m.projectId === project.id).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const mine = notes.filter((n) => n.projectId === project.id).sort((a, b) => b.createdAt - a.createdAt);
  const inNotes = new Set(mine.flatMap(attached));
  const loose = images.filter((i) => i.projectId === project.id && !inNotes.has(i.id));
  const board = template(project.id, 'open');
  board[0].content.items = [...mine.map((n) => ({ ...noteItem(n.id), id: n.id })), ...loose.map((i) => ({ ...imageItem(i.id), id: i.id }))];
  if (mine.length || loose.length) board.push(section(project.id, ['whiteboard', 'whiteboard', 'Whiteboard'], 2));
  return board;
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

export const hasContent = (m) =>
  (m.content.items || []).some((i) => !i.seed || i.text) || (m.content.rows || []).some((r) => r.v) || !!docText(m.content.doc) || Object.keys(m.content.pos || {}).length > 0;

/** What the project is about, in words, for finding related thoughts. */
export function briefOf(project, board = [], notesById = {}) {
  const parts = [project.name, project.description || project.summary || ''];
  for (const m of board) {
    parts.push(docText(m.content.doc), ...(m.content.rows || []).map((r) => r.v));
    for (const i of m.content.items || []) {
      const n = notesById[i.noteId];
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

/** Writes the sections of a project from before boards. */
async function settle(projectId) {
  const project = await db.get('projects', projectId);
  if (!project) throw new Error('This project was deleted.');
  if (project.type) return project;
  const [notes, images] = await Promise.all([db.getAll('notes'), db.getAll('images')]);
  for (const m of boardOf(project, { modules: [], notes, images })) await db.put('modules', m);
  return db.put('projects', { ...project, type: 'open', status: project.status || 'active', description: project.description ?? project.summary ?? '' });
}

export const updateProject = (id, change) =>
  inTurn(async () => {
    const project = await settle(id);
    return db.put('projects', { ...project, ...change });
  });

/** `fn` changes the section it is given. */
export const editSection = (projectId, id, fn) =>
  inTurn(async () => {
    await settle(projectId);
    const m = await db.get('modules', id);
    if (!m) throw new Error('This section was removed on another device.');
    const next = structuredClone(m);
    if (fn(next) === false) return m;
    return db.put('modules', next);
  });

export const addSection = (projectId, kind, title) =>
  inTurn(async () => {
    await settle(projectId);
    const all = await db.byProject('modules', projectId);
    const order = Math.max(-1, ...all.map((m) => m.order)) + 1;
    return db.put('modules', { ...section(projectId, [db.uid(), kind, title || KINDS_OF_SECTION[kind].label], order) });
  });

export const removeSection = (projectId, id) =>
  inTurn(async () => {
    await settle(projectId);
    await db.remove('modules', id);
  });

export const orderSections = (projectId, ids) =>
  inTurn(async () => {
    await settle(projectId);
    for (const [order, id] of ids.entries()) {
      const m = await db.get('modules', id);
      if (m && m.order !== order) await db.put('modules', { ...m, order });
    }
  });

export async function createProject({ type, name, description, noteIds = [] }) {
  const id = db.uid();
  const project = { id, name, type, description, status: 'active', category: 'other-project', summary: '', createdAt: Date.now() };
  const board = template(id, type);
  board.find((m) => m.id === `${id}:refs`).content.items = noteIds.map(noteItem);
  for (const m of board) await db.put('modules', m);
  return db.put('projects', project);
}

/** Another type: sections with something in them stay, untouched empty ones make way. */
export const changeType = (projectId, type) =>
  inTurn(async () => {
    const project = await settle(projectId);
    const now = boardOf(project, { modules: await db.byProject('modules', projectId) });
    const wanted = template(projectId, type);
    const byId = Object.fromEntries(now.map((m) => [m.id, m]));
    const isDefault = (m) => Object.values(TEMPLATES).some((t) => t.some(([slug]) => m.id === `${projectId}:${slug}`));
    const next = wanted.map((m) => {
      const old = byId[m.id];
      if (!old) return m;
      return REFS_TITLES.includes(old.title) && m.id.endsWith(':refs') ? { ...old, title: m.title } : old;
    });
    const wantedIds = new Set(wanted.map((m) => m.id));
    for (const m of now) {
      if (wantedIds.has(m.id)) continue;
      if (hasContent(m) || !isDefault(m)) next.push(m);
      else await db.remove('modules', m.id);
    }
    for (const [order, m] of next.entries()) await db.put('modules', { ...m, order });
    return db.put('projects', { ...project, type });
  });

/** Puts a thought in a section once. Returns false when it was there already. */
export async function addNote(projectId, noteId, { sectionId, anywhere = false } = {}) {
  await inTurn(() => settle(projectId));
  const board = (await db.byProject('modules', projectId)).sort((a, b) => a.order - b.order);
  if (anywhere && noteIdsOn(board).has(noteId)) return false;
  const target = board.find((m) => m.id === sectionId) || board.find((m) => m.id === `${projectId}:refs`) || board.find(holdsItems) || (await addSection(projectId, 'collection', 'Inspiration'));
  let added = true;
  await editSection(projectId, target.id, (m) => {
    if (m.content.items.some((i) => i.noteId === noteId)) return (added = false);
    m.content.items.push(noteItem(noteId));
  });
  await markSuggestion(projectId, noteId, 'added');
  return added;
}

export const addItems = (projectId, sectionId, items) => editSection(projectId, sectionId, (m) => void m.content.items.push(...items.map((i) => ({ id: db.uid(), ...i }))));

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

/** Pictures and files added straight to this board: part of no thought, and on no other board. */
export async function boardOnlyImages(id) {
  const [notes, modules, mine] = await Promise.all([db.getAll('notes'), db.getAll('modules'), db.byProject('images', id)]);
  const used = new Set([...notes.flatMap(attached), ...modules.filter((m) => m.projectId !== id).flatMap((m) => (m.content.items || []).map((i) => i.imageId))]);
  return mine.filter((i) => !used.has(i.id));
}

/** Is this picture or file on one board only, and in no thought? */
export async function usedOnce(imageId) {
  const [notes, modules] = await Promise.all([db.getAll('notes'), db.getAll('modules')]);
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
