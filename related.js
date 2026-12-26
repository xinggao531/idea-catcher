// Finds thoughts that belong with a project. With an AI key the project's
// description and short excerpts of notes go to the chosen AI; without one, or
// offline, words are compared on this device. The results are only suggestions.

import * as db from './db.js';
import { hasKey, findRelatedWithAI } from './ai.js';
import { boardOf, briefOf, loadBoardData, matchByWords, noteIdsOn, noteText, suggest, typeOf } from './board.js';

const MOST = 80; // notes sent to the AI at once
const EXCERPT = 240;
const ENOUGH = 1.2; // how telling the shared words must be

const sorted = (n) => !String(n.projectId).startsWith('__');
const good = (list) => list.filter((m) => m.score >= ENOUGH && m.score >= list[0].score * 0.3);

/** Shared words only: instant, and works offline. */
export function lookHere(brief, { notes, images }, skip = new Set()) {
  const byId = Object.fromEntries(images.map((i) => [i.id, i]));
  return good(matchByWords(brief, notes.filter((n) => sorted(n) && !skip.has(n.id)), byId)).slice(0, 6);
}

/**
 * The likeliest notes first, then the newest, so the AI can also find what shares no words.
 * @returns {Promise<{ name: string, related: { noteId: string, reason: string }[], looked: string[], problem?: string }>}
 */
export async function look({ brief, ownWords = brief, type }, data, skip = new Set()) {
  const here = lookHere(ownWords, data, skip);
  if (!hasKey() || !navigator.onLine) return { name: '', related: here, looked: [] };
  const byId = Object.fromEntries(data.images.map((i) => [i.id, i]));
  const rank = Object.fromEntries(here.map((m, i) => [m.noteId, i - 1000]));
  const notes = data.notes
    .filter((n) => sorted(n) && !skip.has(n.id))
    .sort((a, b) => (rank[a.id] || 0) - (rank[b.id] || 0) || b.createdAt - a.createdAt)
    .slice(0, MOST);
  if (!notes.length) return { name: '', related: [], looked: [] };
  try {
    const found = await findRelatedWithAI({ brief, type, notes: notes.map((n) => ({ id: n.id, text: noteText(n, byId).slice(0, EXCERPT) })) });
    return { ...found, looked: notes.map((n) => n.id) };
  } catch (e) {
    console.error(e);
    return { name: '', related: here, looked: [], problem: e.message || String(e) };
  }
}

// ---------- for a saved project ----------

const looked = {}; // project id → notes the AI has already seen for it, so "Find more" goes further
export const progress = {}; // project id → { busy, problem, found }
const listeners = new Set();
export const onProgress = (fn) => listeners.add(fn);
const tell = (id, state) => {
  progress[id] = state;
  listeners.forEach((fn) => fn(id));
};

/** Looks for more suggestions for a project. `fresh`: its description changed, so start over. */
export async function findMore(projectId, { fresh = false } = {}) {
  if (progress[projectId]?.busy) return 0;
  tell(projectId, { busy: true });
  try {
    const data = await loadBoardData();
    const project = data.projects.find((p) => p.id === projectId);
    if (!project) return 0;
    if (fresh) delete looked[projectId];
    const board = boardOf(project, data);
    const known = new Set([...noteIdsOn(board), ...data.suggestions.filter((s) => s.projectId === projectId).map((s) => s.noteId)]);
    const seen = (looked[projectId] ||= new Set());
    const notesById = Object.fromEntries(data.notes.map((n) => [n.id, n]));
    const result = await look({ brief: briefOf(project, board, notesById), ownWords: briefOf(project), type: typeOf(project).label }, data, new Set([...known, ...seen]));
    result.looked.forEach((id) => seen.add(id));
    // Everything has been looked at: the next search starts from the top.
    if (data.notes.every((n) => !sorted(n) || known.has(n.id) || seen.has(n.id))) delete looked[projectId];
    const found = await suggest(projectId, result.related);
    tell(projectId, { busy: false, problem: result.problem, found });
    return found;
  } catch (e) {
    console.error(e);
    tell(projectId, { busy: false, problem: e.message || String(e), found: 0 });
    return 0;
  }
}

/** A new note, sorted without AI: suggest it to the projects in progress it shares words with. */
export async function suggestByWords(noteIds) {
  const data = await loadBoardData();
  const names = [];
  for (const p of data.projects) {
    if (p.status === 'done') continue;
    const on = noteIdsOn(boardOf(p, data));
    const hits = lookHere(briefOf(p), data, on).filter((m) => noteIds.includes(m.noteId));
    if (await suggest(p.id, hits)) names.push(p.name);
  }
  return names;
}
