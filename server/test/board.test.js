import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookHere } from '../../related.js';
import { TYPES, boardOf, matchByWords, noteIdsOn, openSuggestions, projectsByNote } from '../../board.js';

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
    notes: [note('a', 'one', { projectId: 'p', imageIds: ['i'] }), note('b', 'two')],
    images: [{ id: 'i', projectId: 'p' }, { id: 'loose', projectId: 'p' }],
    suggestions: ['a', 'b', 'gone'].map((noteId) => ({ id: `q:${noteId}`, projectId: 'q', noteId, state: 'new', createdAt: 1 })),
  };
  const board = boardOf(project, data);
  assert.deepEqual(board.map((m) => m.kind), ['collection', 'text', 'whiteboard']);
  assert.deepEqual([...noteIdsOn(board)], ['a']);
  assert.deepEqual(board[0].content.items.filter((i) => i.type === 'image').map((i) => i.imageId), ['loose']);
  // One note on two boards; suggestions leave out what is on the board or deleted.
  assert.deepEqual(projectsByNote(data).a.map((p) => p.id), ['p', 'q']);
  assert.deepEqual(openSuggestions(data.projects[1], boardOf(data.projects[1], data), data).map((s) => s.noteId), ['b']);
  assert.equal(TYPES.length, 5);
});
