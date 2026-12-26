// The project screens: the gallery, starting a project, and the board. Every type of
// project uses the same board; only its starting sections differ (see board.js).

import * as db from './db.js';
import * as boards from './board.js';
import { TYPES, KINDS_OF_SECTION, hasContent, holdsItems, typeOf } from './board.js';
import { hasKey } from './ai.js';
import { findMore, look, lookHere, onProgress, progress } from './related.js';
import { ask, askText } from './dialog.js';
import { plainText, richText, show } from './richtext.js';
import { sortable } from './sortable.js';
import { KIND_LABEL, app, h, icon, menuSheet, overlay, toast, wide } from './ui.js';

const phone = matchMedia('(max-width: 767px)');
const docked = matchMedia('(min-width: 1200px)');
const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const attached = (note) => note.imageIds || (note.imageId ? [note.imageId] : []);
const START = 'ic.start'; // a project being described, kept until it is created or cancelled

/** `tools` are the parts of app.js these screens need. */
export function projectScreens(tools) {
  const { accountLink, addFiles, boardView, imgLabel, newDrawing, openFile, openImage, pickFiles, picture, wordmark, render } = tools;

  // ---------- shared pieces ----------

  /** Cream pages under a strip in the theme's color. Laptops have the sidebar instead of the strip. */
  const page = (className, back, ...content) =>
    h(
      'div',
      { class: `project-page ${className}` },
      h('header', { class: 'project-strip' }, back ? h('a', { class: 'icon', href: back, 'aria-label': 'Back' }, icon('back')) : null, h('a', { class: 'strip-brand', href: '#/', 'aria-label': 'New thought' }, wordmark()), accountLink()),
      h('main', { class: 'paper', 'data-theme': 'cream' }, ...content)
    );
  const typeTile = (project) => h('span', { class: `type-tile type-${typeOf(project).id}`, 'aria-hidden': 'true' }, icon(typeOf(project).icon));
  const thumb = (images, note) => {
    const image = images.find((i) => !i.file);
    return h('span', { class: `thumb ${image ? '' : 'thumb-words'}`, 'aria-hidden': 'true' }, image ? picture(image) : icon(images.length ? 'file' : note?.kind === 'reference' ? 'bookmark' : 'list'));
  };

  const failed = (e) => {
    console.error(e);
    toast(`Couldn't save: ${e.message || e}`, 5000);
  };

  async function rename(project) {
    const name = await askText('Rename project', { value: project.name, label: 'Project name' });
    if (name) await boards.updateProject(project.id, { name }).then(() => render(), failed);
  }
  const setStatus = (project, status) =>
    boards.updateProject(project.id, { status }).then(() => {
      toast(status === 'done' ? 'Marked as completed' : 'Back in progress');
      render();
    }, failed);
  async function remove(project) {
    const files = (await boards.boardOnlyImages(project.id)).length;
    const detail = `Your thoughts are kept.${files ? ` ${count(files, 'picture or file', 'pictures and files')} added only to this board ${files === 1 ? 'is' : 'are'} deleted.` : ''}`;
    if (!(await ask(`Delete “${project.name}”?`, 'Delete', { detail }))) return;
    await boards.deleteProject(project.id).catch(failed);
    toast('Project deleted. Your thoughts are still here.');
    if (location.hash.startsWith('#/project/')) location.hash = '#/projects';
    else render();
  }
  const statusRow = (project) => (project.status === 'done' ? ['Reopen', () => setStatus(project, 'active')] : ['Mark as completed', () => setStatus(project, 'done')]);

  // ---------- gallery ----------

  const view = { filter: 'all', q: '' };

  function cover(project, pictures) {
    if (!pictures.length) return h('span', { class: `cover cover-empty type-${typeOf(project).id}` }, icon(typeOf(project).icon));
    const shown = pictures.slice(0, pictures.length >= 4 ? 4 : Math.min(2, pictures.length));
    return h('span', { class: `cover cover-${shown.length}` }, shown.map((i) => picture(i)));
  }

  async function gallery() {
    const data = await boards.loadBoardData();
    const notesById = byId(data.notes);
    const imagesById = byId(data.images);
    const all = data.projects
      .map((p) => {
        const board = boards.boardOf(p, data);
        const fresh = p.status === 'done' ? 0 : boards.openSuggestions(p, board, data).filter((s) => s.state === 'new').length;
        return { p, fresh, pictures: boards.picturesOn(board, notesById, imagesById).filter((i) => !i.file) };
      })
      .sort((a, b) => b.p.updatedAt - a.p.updatedAt);
    const newest = all.filter((x) => x.fresh);
    const grid = h('div', { class: 'gallery' });
    const draw = () => {
      const terms = view.q.toLowerCase().split(/\s+/).filter(Boolean);
      const shown = all.filter(({ p }) => (view.filter === 'all' || (view.filter === 'done') === (p.status === 'done')) && terms.every((t) => `${p.name} ${p.description || p.summary || ''} ${typeOf(p).label}`.toLowerCase().includes(t)));
      grid.replaceChildren(
        ...shown.map(({ p, fresh, pictures }) =>
          h(
            'article',
            { class: 'gallery-card', 'data-id': p.id },
            h(
              'a',
              { class: 'gallery-open', href: `#/project/${p.id}` },
              cover(p, pictures),
              h('span', { class: 'gallery-words' }, typeTile(p), h('span', { class: 'gallery-name' }, h('strong', {}, p.name), h('span', { class: 'muted' }, typeOf(p).label, p.status === 'done' && ' · Completed'))),
              fresh > 0 && h('span', { class: 'fresh' }, icon('link'), count(fresh, 'new connection'))
            ),
            h('button', { class: 'icon', type: 'button', 'aria-label': `More for ${p.name}`, onclick: () => menuSheet(p.name, [['Rename', () => rename(p)], statusRow(p), ['Delete project', () => remove(p), true]]) }, icon('more'))
          )
        )
      );
      if (!shown.length)
        grid.append(
          h('p', { class: 'muted empty gallery-empty' }, all.length ? (view.q ? 'No projects match your search.' : view.filter === 'done' ? 'Nothing completed yet.' : 'Nothing in progress.') : 'Start a project around an idea, and find the thoughts you already have for it.')
        );
      filters.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.filter === view.filter)));
    };
    const filters = h(
      'div',
      { class: 'chips', role: 'group', 'aria-label': 'Show' },
      [['all', 'All'], ['active', 'In progress'], ['done', 'Completed']].map(([id, label]) => h('button', { type: 'button', 'data-filter': id, onclick: () => {
        view.filter = id;
        draw();
      } }, label))
    );
    const total = newest.reduce((n, x) => n + x.fresh, 0);
    draw();
    return page(
      'gallery-page',
      null,
      h('div', { class: 'page-head' }, h('h1', {}, 'Projects'), h('a', { class: 'primary go', href: '#/projects/new' }, icon('plus'), 'New project')),
      h(
        'div',
        { class: 'gallery-tools' },
        filters,
        h('label', { class: 'search-box' }, icon('search'), h('input', { type: 'search', 'aria-label': 'Search projects', placeholder: 'Search projects', value: view.q, oninput: (e) => {
          view.q = e.target.value;
          draw();
        } }))
      ),
      total > 0 && h('a', { class: 'connections', href: `#/project/${newest[0].p.id}/related` }, icon('link'), h('span', {}, `${count(total, 'new connection')}${newest.length === 1 ? ` for ${newest[0].p.name}` : ''}`), icon('next')),
      grid
    );
  }

  // ---------- starting a project ----------

  /** A first name from the description; the user can change it. */
  function nameFrom(text) {
    const first = text.trim().split(/[.!?\n。！？，,;:]/)[0].replace(/^(i want to|i'd like to|let's|make|create|build|a|an|the|my)\s+/gi, '').replace(/^(make|create|build|a|an|the)\s+/i, '');
    const cut = first.split(/\s+(?:inspired|about|based|that|which|using|with|for|from)\s+/i)[0];
    const words = (cut.split(/\s+/).length >= 2 ? cut : first).split(/\s+/).slice(0, 5).join(' ').slice(0, 40);
    return words && words[0].toUpperCase() + words.slice(1);
  }

  const readStart = () => {
    try {
      return { type: 'open', text: '', name: '', chosen: [], skipped: [], ...JSON.parse(localStorage.getItem(START)) };
    } catch {
      return { type: 'open', text: '', name: '', chosen: [], skipped: [] };
    }
  };

  /** Opens the start screen filled in from a thought, which will be on the new board. */
  async function startFrom({ id, title, text }) {
    const s = readStart();
    const begun = s.touched !== false && (s.text.trim() || s.name.trim() || s.chosen.length);
    if (begun && s.from !== id && !(await ask('Replace the project you were starting?', 'Replace', { detail: 'You described another project but haven’t created it yet.' }))) return;
    if (!begun || s.from !== id) localStorage.setItem(START, JSON.stringify({ type: 'open', text, name: title, chosen: [id], skipped: [], from: id, touched: false }));
    location.hash = '#/projects/new';
  }

  async function start() {
    const data = await boards.loadBoardData();
    const notesById = byId(data.notes);
    const imagesById = byId(data.images);
    const s = readStart();
    const from = notesById[s.from] ? s.from : ''; // the thought this project starts from
    const back = from ? `#/note/${from}` : '#/projects';
    const keep = () => localStorage.setItem(START, JSON.stringify({ ...s, touched: true }));
    let found = []; // [{ noteId, reason }]
    let aiName = '';
    let asked = ''; // the description the AI was last asked about
    let run = 0;
    let timer;
    let making = false;
    const enough = () => s.text.trim().split(/\s+/).length >= 3 || s.text.trim().length >= 12;

    const status = h('p', { class: 'muted found-status', role: 'status' });
    const results = h('div', { class: 'found' });
    const say = (text) => (status.textContent = text);
    const drawFound = () => {
      const chosen = [...new Set([from, ...s.chosen])].filter((id) => notesById[id] && !found.some((f) => f.noteId === id)).map((id) => ({ noteId: id, reason: id === from ? 'You’re starting from this thought' : 'Chosen earlier' }));
      results.replaceChildren(
        ...[...chosen, ...found]
          .filter((f) => notesById[f.noteId] && !s.skipped.includes(f.noteId))
          .map((f) => {
            const n = notesById[f.noteId];
            const on = s.chosen.includes(n.id);
            const name = n.title || n.text.slice(0, 40) || 'Thought';
            return h(
              'article',
              { class: `suggestion ${on ? 'chosen' : ''}` },
              thumb(attached(n).map((id) => imagesById[id]).filter(Boolean), n),
              h('div', { class: 'suggestion-words' }, h('h3', {}, name), n.title && n.text && h('p', { class: 'excerpt' }, n.text), h('p', { class: 'reason' }, f.reason)),
              h(
                'div',
                { class: 'suggestion-actions' },
                h('button', { class: 'soft', type: 'button', 'aria-pressed': String(on), 'aria-label': on ? `Added: ${name}` : `Add ${name}`, onclick: (e) => {
                  s.chosen = on ? s.chosen.filter((id) => id !== n.id) : [...s.chosen, n.id];
                  keep();
                  const i = [...results.querySelectorAll('.soft')].indexOf(e.currentTarget);
                  drawFound();
                  results.querySelectorAll('.soft')[i]?.focus();
                } }, icon(on ? 'check' : 'plus'), on ? 'Added' : 'Add'),
                !on && h('button', { class: 'quiet', type: 'button', 'aria-label': `Skip ${name}`, onclick: () => {
                  s.skipped.push(n.id);
                  keep();
                  drawFound();
                } }, 'Skip')
              )
            );
          })
      );
    };
    const search = async (useAI) => {
      clearTimeout(timer);
      if (!s.text.trim()) return say('Describe your idea first.');
      const mine = ++run;
      const brief = s.text.trim();
      const skip = new Set([...s.skipped, from]);
      found = lookHere(brief, data, skip);
      drawFound();
      if (!useAI || !hasKey() || !navigator.onLine) return say(found.length ? '' : `No ${from ? 'other ' : ''}matching thoughts yet. You can create the project anyway.`);
      asked = brief;
      say('Looking through your thoughts…');
      const result = await look({ brief, type: typeOf({ type: s.type }).label }, data, skip);
      if (mine !== run) return;
      found = result.related;
      if (result.name && !s.name) {
        aiName = result.name;
        name.placeholder = aiName;
      }
      drawFound();
      say(result.problem ? `The AI couldn't be reached, so these share words with your idea. (${result.problem})` : found.length ? '' : `Nothing ${from ? 'else ' : ''}in your thoughts fits yet. You can create the project anyway.`);
    };

    const name = h('input', { type: 'text', 'aria-label': 'Project name', value: s.name, placeholder: nameFrom(s.text) || 'Named from your idea', maxlength: '80', oninput: () => {
      s.name = name.value;
      keep();
    } });
    const text = h('textarea', {
      id: 'idea',
      class: 'idea',
      rows: '4',
      placeholder: 'A short video from my photos of the coast. A little nostalgic, a little magical.',
      value: s.text,
      oninput: () => {
        s.text = text.value;
        keep();
        name.placeholder = nameFrom(s.text) || 'Named from your idea';
        create.disabled = !s.text.trim();
        clearTimeout(timer);
        // The AI is asked once by itself; after that, with the button.
        if (enough()) timer = setTimeout(() => text.isConnected && search(!asked), 1400);
      },
    });
    const types = h(
      'div',
      { class: 'types', role: 'group', 'aria-label': 'What are you making?' },
      TYPES.map((t) =>
        h('button', { type: 'button', 'aria-pressed': String(s.type === t.id), onclick: (e) => {
          s.type = t.id;
          keep();
          types.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
        } }, icon(t.icon), h('span', {}, t.label))
      )
    );
    const create = h('button', { class: 'primary', type: 'button', disabled: !s.text.trim(), onclick: async () => {
      if (making) return;
      making = true;
      create.disabled = true;
      clearTimeout(timer);
      run++;
      try {
        const description = s.text.trim();
        const project = await boards.createProject({ type: s.type, name: s.name.trim() || aiName || nameFrom(description) || 'Untitled project', description, noteIds: s.chosen.filter((id) => notesById[id]) });
        await boards.suggest(project.id, s.chosen.map((noteId) => ({ noteId, reason: found.find((f) => f.noteId === noteId)?.reason })), 'added');
        await boards.suggest(project.id, s.skipped.map((noteId) => ({ noteId, reason: '' })), 'dismissed');
        await boards.suggest(project.id, found, 'seen');
        localStorage.removeItem(START);
        location.hash = `#/project/${project.id}`;
        if (asked !== description) findMore(project.id);
      } catch (e) {
        making = false;
        create.disabled = false;
        failed(e);
      }
    } }, 'Create project');
    if (enough()) search(false);
    else drawFound();
    return page(
      'start-page',
      back,
      h('div', { class: 'page-head' }, h('h1', {}, 'Start a project')),
      h('h2', { class: 'step' }, 'What are you making?'),
      types,
      h('label', { class: 'step', for: 'idea' }, 'Describe your idea'),
      text,
      h('div', { class: 'start-row' }, h('button', { class: 'soft', type: 'button', onclick: () => search(true) }, icon('sparkle'), 'Find related thoughts'), h('label', { class: 'start-name' }, h('span', {}, 'Name'), name)),
      h('h2', { class: 'step' }, 'Related thoughts'),
      status,
      results,
      h('div', { class: 'start-bar' }, create, h('a', { class: 'quiet', href: back, onclick: () => localStorage.removeItem(START) }, 'Cancel'))
    );
  }

  // ---------- board ----------

  // The board on screen. `parts` are the drawn sections, by id.
  let now = null;
  const shut = new Set(); // sections folded away on this device
  const isOn = (id) => now?.project.id === id && now.root.isConnected;

  const waiting = new Map(); // typing that isn't saved yet: key → { timer, save }
  function later(key, save) {
    clearTimeout(waiting.get(key)?.timer);
    setState('saving');
    waiting.set(key, { save, timer: setTimeout(() => flush(key), 500) });
  }
  function flush(key) {
    const w = waiting.get(key);
    if (!w) return Promise.resolve();
    clearTimeout(w.timer);
    waiting.delete(key);
    return saving(w.save);
  }
  const flushAll = () => Promise.all([...waiting.keys()].map(flush));
  addEventListener('pagehide', flushAll);
  addEventListener('hashchange', flushAll);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flushAll());

  let open = 0;
  let retry = null;
  function setState(state, message = '') {
    const el = app.querySelector('.save-state');
    if (!el) return;
    el.dataset.state = state;
    el.replaceChildren(state === 'saving' ? 'Saving…' : state === 'error' ? h('button', { type: 'button', onclick: () => retry?.() }, `Couldn't save${message ? ` (${message})` : ''}. Try again`) : 'Saved');
  }
  /** Runs a change to the board and says how it went. Returns undefined when it failed. */
  async function saving(change) {
    open++;
    setState('saving');
    try {
      const result = await change();
      open--;
      if (!open && !waiting.size) setState('saved');
      return result ?? true;
    } catch (e) {
      console.error(e);
      open--;
      retry = () => saving(change).then((ok) => ok && refresh());
      setState('error', e.message);
      return undefined;
    }
  }

  async function load(id) {
    const data = await boards.loadBoardData();
    const project = data.projects.find((p) => p.id === id);
    return project && { data, project, sections: boards.boardOf(project, data), notes: byId(data.notes), images: byId(data.images) };
  }
  /** Reads everything again and redraws these sections, or all of them. */
  async function refresh(...ids) {
    if (!now) return;
    await flushAll();
    const { root, project } = now;
    const next = await load(project.id);
    if (!next || !root.isConnected || now.root !== root) return;
    Object.assign(now, next);
    const same = now.sections.map((m) => m.id).join() === [...root.querySelectorAll('.section')].map((el) => el.dataset.id).join();
    if (!same) drawSections();
    else for (const m of now.sections) if (!ids.length || ids.includes(m.id) || m.kind === 'whiteboard') root.querySelector(`.section[data-id="${CSS.escape(m.id)}"]`).replaceWith(drawSection(m));
    drawRelated();
  }
  const edit = (id, fn) => saving(() => boards.editSection(now.project.id, id, fn));

  /** What an item shows: its own words first, else its thought's. */
  function shown(item) {
    const note = now.notes[item.noteId];
    const images = item.type === 'image' ? [now.images[item.imageId]].filter(Boolean) : note ? attached(note).map((id) => now.images[id]).filter(Boolean) : [];
    if (item.type === 'note' && !note) return null; // deleted
    if (item.type === 'image' && !images.length) return null;
    return { note, images, title: item.title || note?.title || (item.type === 'image' ? images[0].caption || images[0].file?.name || '' : ''), text: item.text || (item.title && note ? '' : note?.text) || '' };
  }
  const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const webLink = (url) => (/^https?:\/\//i.test(url || '') ? url : '');
  const nameOf = (item, s = shown(item)) => s?.title || s?.text.slice(0, 40) || (item.type === 'link' ? webLink(item.url) : '') || (item.type === 'image' ? 'Picture' : 'Card');

  function drawItem(section, item) {
    const s = shown(item);
    if (!s) return null;
    const image = s.images.find((i) => !i.file);
    const file = !image && s.images[0];
    const words = !image && !file && item.type === 'note' && section.kind !== 'sequence';
    const el = h(
      'article',
      { class: `item ${image ? 'has-picture' : ''} ${words ? 'quote' : ''} item-${item.type}`, 'data-id': item.id, 'data-sort': '' },
      h(
        'button',
        { class: 'item-open', type: 'button', 'aria-label': `Open ${nameOf(item, s)}`, onclick: () => itemSheet(section.id, item.id) },
        image && h('span', { class: 'item-picture' }, picture(image), s.images.length > 1 && h('span', { class: 'more-pictures' }, `+${s.images.length - 1}`)),
        file && h('span', { class: 'item-file' }, icon('file'), h('span', {}, imgLabel(file))),
        !image && !file && section.kind === 'sequence' && h('span', { class: 'item-blank' }, icon('image')),
        section.content.timed && h('span', { class: 'seconds' }, icon('video'), clock(item.seconds || 0)),
        s.title && h('strong', {}, s.title),
        s.text && h('span', { class: `item-text ${image && section.kind !== 'sequence' ? 'outline-only' : ''}` }, s.text),
        !s.title && !s.text && !image && !file && h('span', { class: 'muted' }, 'Tap to write'),
        item.seed && !s.text && h('span', { class: 'muted' }, 'Tap to write'),
        item.annotation && h('span', { class: 'annotation' }, item.annotation)
      ),
      item.type === 'link' && webLink(item.url) && h('a', { class: 'item-url', href: webLink(item.url), target: '_blank', rel: 'noopener noreferrer' }, icon('link'), new URL(item.url).host)
    );
    const handle = h('button', { class: 'grip', type: 'button', 'aria-label': `Move ${nameOf(item, s)}. Use the arrow keys.` }, icon('grip'));
    el.append(handle);
    sortable(handle, el, (ids) => edit(section.id, (m) => void m.content.items.sort((a, b) => place(ids, a.id) - place(ids, b.id))).then(sync));
    return el;
  }
  const place = (ids, id) => (ids.includes(id) ? ids.indexOf(id) : ids.length); // hidden ones go last
  // After dragging, the screen is already right; only the data needs reading again.
  async function sync() {
    const next = now && (await load(now.project.id));
    if (next && now) Object.assign(now, next);
  }

  async function moveItem(sectionId, itemId, by) {
    await edit(sectionId, (m) => {
      const visible = m.content.items.filter((i) => shown(i));
      const other = visible[visible.findIndex((i) => i.id === itemId) + by];
      if (!other) return false;
      const items = m.content.items;
      const [a, b] = [items.findIndex((i) => i.id === itemId), items.indexOf(other)];
      items.splice(b, 0, items.splice(a, 1)[0]);
    });
    await refresh(sectionId);
  }

  /** Everything about one item. Changes here belong to this board, never to the thought. */
  function itemSheet(sectionId, itemId) {
    const section = now.sections.find((m) => m.id === sectionId);
    const item = section?.content.items.find((i) => i.id === itemId);
    const s = item && shown(item);
    if (!s) return;
    const key = `item:${itemId}`;
    const draft = {};
    const change = (field, value) => {
      draft[field] = value;
      later(key, () =>
        boards.editSection(now.project.id, sectionId, (m) => {
          const it = m.content.items.find((i) => i.id === itemId);
          if (!it) return false;
          Object.assign(it, draft);
        })
      );
    };
    const field = (label, name, { long, value = item[name] || '', ...attrs } = {}) =>
      h('label', { class: 'sheet-field' }, h('span', {}, label), h(long ? 'textarea' : 'input', { ...(long ? { rows: '3' } : { type: 'text' }), ...attrs, value, oninput: (e) => change(name, e.target.value) }));
    const own = section.kind === 'sequence' || item.type === 'card' || item.type === 'link';
    const others = now.sections.filter((m) => holdsItems(m) && m.id !== sectionId);
    const visible = section.content.items.filter((i) => shown(i));
    const at = visible.indexOf(item);
    overlay(
      (close) => {
        const go = (fn) => async () => {
          close();
          await flush(key);
          await fn();
        };
        return h(
          'div',
          { class: 'item-sheet' },
          s.images.length > 0 && h('div', { class: 'tiles' }, s.images.map((i) => h('button', { class: 'tile', type: 'button', 'aria-label': imgLabel(i), onclick: go(() => openImage(i)) }, i.file ? [icon('file'), h('span', { class: 'tile-name' }, i.file.name)] : picture(i)))),
          own
            ? [
                field(section.kind === 'sequence' ? (section.content.timed ? 'Scene' : 'Title') : 'Title', 'title', { value: item.title ?? s.title }),
                item.type === 'link' && field('Web address', 'url', { type: 'url', placeholder: 'https://', inputmode: 'url', autocapitalize: 'off' }),
                field(section.content.timed ? 'What happens' : 'Text', 'text', { long: true, value: item.text ?? s.text }),
                section.content.timed &&
                  h('label', { class: 'sheet-field' }, h('span', {}, 'Length in seconds'), h('input', { type: 'number', min: '0', max: '3600', inputmode: 'numeric', value: item.seconds ?? '', oninput: (e) => change('seconds', Math.min(3600, Math.max(0, Number(e.target.value) || 0))) })),
              ]
            : [h('h3', {}, nameOf(item, s)), s.text && s.text !== nameOf(item, s) && h('p', { class: 'source-text' }, s.text)],
          field('Note for this project', 'annotation', { long: true, placeholder: 'Only shown on this board' }),
          h(
            'section',
            { class: 'group' },
            s.note && !String(s.note.projectId).startsWith('__') && h('a', { class: 'group-row action', href: `#/note/${s.note.id}` }, 'Open the thought'),
            s.images[0]?.file && h('button', { class: 'group-row action', type: 'button', onclick: () => openFile(s.images[0]) }, 'Open the file'),
            at > 0 && h('button', { class: 'group-row action', type: 'button', onclick: go(() => moveItem(sectionId, itemId, -1)) }, 'Move earlier'),
            at < visible.length - 1 && h('button', { class: 'group-row action', type: 'button', onclick: go(() => moveItem(sectionId, itemId, 1)) }, 'Move later'),
            others.length > 0 &&
              h('label', { class: 'group-row' }, h('span', { class: 'row-name' }, 'Move to'), h('select', { class: 'move', 'aria-label': 'Move to another section', onchange: (e) => {
                const to = e.target.value;
                if (to) go(() => moveBetween(sectionId, to, itemId))();
              } }, h('option', { value: '' }, 'Choose a section'), others.map((m) => h('option', { value: m.id }, m.title)))),
            h('button', { class: 'group-row action danger', type: 'button', onclick: go(async () => {
              const only = item.type === 'image' && (await boards.usedOnce(item.imageId));
              if (only && !(await ask(`Delete this ${s.images[0].file ? 'file' : 'picture'}?`, 'Delete', { detail: "It isn't used anywhere else." }))) return;
              await edit(sectionId, (m) => void (m.content.items = m.content.items.filter((i) => i.id !== itemId)));
              if (only) await db.remove('images', item.imageId);
              if (item.type === 'note') toast('Removed from this board. The thought is still in your list.');
              await refresh(sectionId);
            }) }, 'Remove from board')
          )
        );
      },
      { label: nameOf(item, s), onClose: () => flush(key).then(() => refresh(sectionId)) }
    );
  }

  async function moveBetween(from, to, itemId) {
    const item = now.sections.find((m) => m.id === from).content.items.find((i) => i.id === itemId);
    // Added to the new place first, so it can't get lost in between.
    await edit(to, (m) => void (m.content.items.some((i) => item.noteId && i.noteId === item.noteId) || m.content.items.push({ ...item, seed: undefined })));
    await edit(from, (m) => void (m.content.items = m.content.items.filter((i) => i.id !== itemId)));
    await refresh(from, to);
  }

  // ----- adding things -----

  function addSheet(sectionId) {
    const targets = now.sections.filter(holdsItems);
    let to = targets.find((m) => m.id === sectionId) || targets.find((m) => m.id.endsWith(':refs')) || targets[0];
    const list = h('div', { class: 'pick-list' });
    let q = '';
    const draw = () => {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      const here = new Set((to ? now.sections.find((m) => m.id === to.id)?.content.items || [] : []).map((i) => i.noteId));
      const notes = now.data.notes
        .filter((n) => !String(n.projectId).startsWith('__') && terms.every((t) => boards.noteText(n, now.images).toLowerCase().includes(t)))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 40);
      list.replaceChildren(
        ...notes.map((n) => {
          const name = n.title || n.text.slice(0, 50) || 'Thought';
          const on = here.has(n.id);
          return h(
            'div',
            { class: 'pick' },
            thumb(attached(n).map((id) => now.images[id]).filter(Boolean), n),
            h('span', { class: 'pick-words' }, h('strong', {}, name), h('span', { class: 'muted small' }, n.title ? n.text : KIND_LABEL[n.kind] || '')),
            h('button', { class: 'soft', type: 'button', disabled: on, 'aria-label': on ? `Added: ${name}` : `Add ${name}`, onclick: async (e) => {
              e.currentTarget.disabled = true;
              const next = e.currentTarget.closest('.pick').nextElementSibling?.querySelector('button');
              await saving(() => boards.addNote(now.project.id, n.id, { sectionId: to?.id }));
              await refresh(...(to ? [to.id] : []));
              draw();
              if (document.activeElement === document.body) next?.focus();
            } }, icon(on ? 'check' : 'plus'), on ? 'Added' : 'Add')
          );
        })
      );
      if (!notes.length) list.append(h('p', { class: 'muted center' }, q ? 'No thoughts match.' : 'Your thoughts will show up here.'));
    };
    const put = async (items) => {
      if (!to) to = await saving(() => boards.addSection(now.project.id, 'collection', 'Inspiration'));
      if (!to || to === true) return;
      await saving(() => boards.addItems(now.project.id, to.id, items));
      await refresh(to.id);
    };
    /** Files kept with the project; what was added is found by what is new. */
    const putFiles = async (add) => {
      const { id } = now.project;
      const before = new Set((await db.byProject('images', id)).map((i) => i.id));
      await add(id);
      const fresh = (await db.byProject('images', id)).filter((i) => !before.has(i.id)).sort((a, b) => a.createdAt - b.createdAt);
      if (fresh.length) await put(fresh.map((i) => ({ type: 'image', imageId: i.id })));
    };
    overlay(
      (close) => {
        const act = (image, label, fn) =>
          h('button', { type: 'button', onclick: async () => {
            // Opening the file picker has to come straight from the tap.
            const done = fn();
            close();
            await done;
          } }, icon(image), label);
        draw();
        return h(
          'div',
          { class: 'add-sheet' },
          h('h3', {}, 'Add to the board'),
          targets.length > 1 &&
            h('label', { class: 'sheet-field' }, h('span', {}, 'Section'), h('select', { 'aria-label': 'Section', onchange: (e) => {
              to = targets.find((m) => m.id === e.target.value);
              draw();
            } }, targets.map((m) => h('option', { value: m.id, selected: m.id === to.id }, m.title)))),
          h(
            'div',
            { class: 'add-actions' },
            act('mic', 'New thought', async () => (location.hash = `#/for/${now.project.id}`)),
            act('image', 'Pictures or files', () => pickFiles().then((files) => putFiles((id) => addFiles(files, id)))),
            act('draw', 'Draw', () => putFiles((id) => newDrawing(id, `project:${id}`))),
            act('text', 'Written card', async () => {
              const text = await askText('Write a card', { long: true, yes: 'Add' });
              if (text) await put([{ type: 'card', title: '', text }]);
            }),
            act('link', 'Link', async () => {
              const url = await askText('Add a link', { yes: 'Add', placeholder: 'https://' });
              if (!url) return;
              const full = /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
              if (!URL.canParse?.(full) || !webLink(full)) return toast("That doesn't look like a web address.");
              await put([{ type: 'link', title: '', url: full, text: '' }]);
            })
          ),
          h('label', { class: 'search-box' }, icon('search'), h('input', { type: 'search', 'aria-label': 'Search your thoughts', placeholder: 'Search your thoughts', oninput: (e) => {
            q = e.target.value;
            draw();
          } })),
          list
        );
      },
      { label: 'Add to the board', className: 'tall' }
    );
  }

  const addSectionSheet = () =>
    menuSheet(
      'Add a section',
      Object.entries(KINDS_OF_SECTION).map(([kind, k]) => [k.label, async () => {
        const made = await saving(() => boards.addSection(now.project.id, kind));
        await refresh();
        if (made) now.root.querySelector(`.section[data-id="${CSS.escape(made.id)}"]`)?.scrollIntoView({ block: 'center' });
      }])
    );

  // ----- sections -----

  const bodies = {
    text(m) {
      const doc = m.content.doc;
      const write = (into, onDone) => richText(doc, { label: m.title, placeholder: 'Write here…', onDone, onChange: (next) => later(`text:${m.id}`, () => boards.editSection(now.project.id, m.id, (x) => void (x.content.doc = next))) });
      if (!phone.matches) return write(null, () => flush(`text:${m.id}`).then(sync));
      const preview = h('div', { class: 'rich-preview' });
      show(doc, preview);
      if (!plainText(doc)) preview.append(h('p', { class: 'muted' }, 'Tap to write'));
      return h('button', { class: 'text-open', type: 'button', 'aria-label': `Edit ${m.title}`, onclick: () => {
        const fit = () => {
          const v = visualViewport;
          full.style.height = `${v.height}px`;
          full.style.top = `${v.offsetTop}px`;
        };
        const stop = () => {
          visualViewport?.removeEventListener('resize', fit);
          visualViewport?.removeEventListener('scroll', fit);
        };
        overlay((close) => h('div', { class: 'full-text' }, h('div', { class: 'full-head' }, h('h3', {}, m.title), h('button', { class: 'primary', type: 'button', onclick: close }, 'Done')), write()), { className: 'full', label: m.title, onClose: () => {
          stop();
          flush(`text:${m.id}`).then(() => refresh(m.id));
        } });
        const full = document.querySelector('.overlay.full');
        visualViewport?.addEventListener('resize', fit);
        visualViewport?.addEventListener('scroll', fit);
        full.querySelector('.rich-text').focus();
      } }, preview, icon('draw'));
    },
    specs(m) {
      const list = h('div', { class: 'specs' });
      const change = (id, k, v) => later(`spec:${id}:${k}`, () => boards.editSection(now.project.id, m.id, (x) => {
        const row = x.content.rows.find((r) => r.id === id);
        if (!row) return false;
        row[k] = v;
      }));
      for (const r of m.content.rows) {
        const row = h(
          'div',
          { class: 'spec', 'data-sort': '', 'data-id': r.id },
          h('input', { type: 'text', class: 'spec-name', 'aria-label': 'Detail', placeholder: 'Detail', value: r.k, oninput: (e) => change(r.id, 'k', e.target.value) }),
          h('input', { type: 'text', 'aria-label': r.k || 'Value', placeholder: '—', value: r.v, oninput: (e) => change(r.id, 'v', e.target.value) }),
          h('button', { class: 'icon', type: 'button', 'aria-label': `Remove ${r.k || 'this line'}`, onclick: async () => {
            await flushAll();
            await edit(m.id, (x) => void (x.content.rows = x.content.rows.filter((y) => y.id !== r.id)));
            refresh(m.id);
          } }, icon('close'))
        );
        const grip = h('button', { class: 'grip', type: 'button', 'aria-label': `Move ${r.k || 'this line'}. Use the arrow keys.` }, icon('grip'));
        row.prepend(grip);
        sortable(grip, row, (ids) => edit(m.id, (x) => void x.content.rows.sort((a, b) => place(ids, a.id) - place(ids, b.id))).then(sync));
        list.append(row);
      }
      list.append(h('button', { class: 'quiet', type: 'button', onclick: async () => {
        await flushAll();
        await edit(m.id, (x) => void x.content.rows.push({ id: db.uid(), k: '', v: '' }));
        await refresh(m.id);
        now.root.querySelector(`.section[data-id="${CSS.escape(m.id)}"] .spec:last-of-type .spec-name`)?.focus();
      } }, icon('plus'), 'Add a line'));
      return list;
    },
    whiteboard(m) {
      const ids = boards.noteIdsOn(now.sections);
      const notes = [...ids].map((id) => now.notes[id]).filter(Boolean);
      const images = boards.picturesOn(now.sections, now.notes, now.images);
      const save = (fn, redraw) => edit(m.id, (x) => void fn(x.content.pos)).then(() => (redraw ? refresh(m.id) : sync()));
      return boardView({ notes: notes.filter((n) => !(n.wordless && attached(n).some((id) => now.images[id]))), images, pos: m.content.pos, save, open: (noteId) => {
        const section = now.sections.find((x) => x.content.items?.some((i) => i.noteId === noteId));
        itemSheet(section.id, section.content.items.find((i) => i.noteId === noteId).id);
      } });
    },
    items(m) {
      const items = m.content.items.map((i) => drawItem(m, i)).filter(Boolean);
      const add = h('button', { class: 'item-add', type: 'button', 'aria-label': `Add to ${m.title}`, onclick: () => addSheet(m.id) }, icon('plus'), h('span', {}, items.length ? 'Add' : m.kind === 'sequence' ? (m.content.timed ? 'Add the first shot' : 'Add the first picture') : 'Add thoughts, pictures or cards'));
      return h('div', { class: `items items-${m.kind}` }, items, add);
    },
  };

  function sectionMenu(m) {
    const at = now.sections.findIndex((x) => x.id === m.id);
    const move = (by) => async () => {
      const ids = now.sections.map((x) => x.id);
      ids.splice(at + by, 0, ids.splice(at, 1)[0]);
      await saving(() => boards.orderSections(now.project.id, ids));
      await refresh();
      now.root.querySelector(`.section[data-id="${CSS.escape(m.id)}"] .section-more`)?.focus();
    };
    menuSheet(m.title, [
      holdsItems(m) && ['Add to this section', () => addSheet(m.id)],
      ['Rename section', async () => {
        const title = await askText('Rename section', { value: m.title, label: 'Section name' });
        if (!title) return;
        await edit(m.id, (x) => void (x.title = title));
        refresh(m.id);
      }],
      m.kind === 'sequence' && [m.content.timed ? 'Hide lengths' : 'Show lengths', async () => {
        await edit(m.id, (x) => void (x.content.timed = !x.content.timed));
        refresh(m.id);
      }],
      !phone.matches && [m.half ? 'Make it full width' : 'Make it half width', async () => {
        await edit(m.id, (x) => void (x.half = !x.half));
        refresh(m.id);
      }],
      at > 0 && ['Move up', move(-1)],
      at < now.sections.length - 1 && ['Move down', move(1)],
      ['Remove section', async () => {
        if (hasContent(m) && !(await ask(`Remove “${m.title}”?`, 'Remove', { detail: holdsItems(m) ? 'Your thoughts are kept. Cards, and pictures added only here, are deleted.' : m.kind === 'whiteboard' ? 'Your thoughts are kept. Only the arrangement is lost.' : 'What is written here is deleted.' }))) return;
        const pictures = (m.content.items || []).filter((i) => i.type === 'image').map((i) => i.imageId);
        const only = [];
        for (const id of pictures) if (await boards.usedOnce(id)) only.push(id);
        if (await saving(() => boards.removeSection(now.project.id, m.id))) for (const id of only) await db.remove('images', id);
        refresh();
      }, true],
    ]);
  }

  function drawSection(m) {
    const folded = shut.has(m.id);
    const body = h('div', { class: 'section-body', id: `body-${m.id}`, hidden: folded }, (holdsItems(m) ? bodies.items : bodies[m.kind])(m));
    const fold = h('button', { class: 'section-title-button', type: 'button', 'aria-expanded': String(!folded), 'aria-controls': `body-${m.id}`, onclick: () => {
      body.hidden = !body.hidden;
      fold.setAttribute('aria-expanded', String(!body.hidden));
      if (body.hidden) shut.add(m.id);
      else shut.delete(m.id);
    } }, icon(KINDS_OF_SECTION[m.kind].icon), h('span', {}, m.title), icon('down'));
    const grip = h('button', { class: 'grip section-grip', type: 'button', 'aria-label': `Move ${m.title}. Use the arrow keys.` }, icon('grip'));
    const el = h(
      'section',
      { class: `section section-${m.kind} ${m.half ? 'half' : ''}`, 'data-id': m.id, 'data-sort': '', 'aria-label': m.title },
      h('div', { class: 'section-head' }, grip, h('h2', {}, fold), h('button', { class: 'icon section-more', type: 'button', 'aria-label': `More for ${m.title}`, onclick: () => sectionMenu(now.sections.find((x) => x.id === m.id) || m) }, icon('more'))),
      body
    );
    sortable(grip, el, (ids) => saving(() => boards.orderSections(now.project.id, ids)).then(sync));
    return el;
  }

  function drawSections() {
    const box = now.root.querySelector('.sections');
    box.replaceChildren(...now.sections.map(drawSection));
    if (!now.sections.length) box.append(h('p', { class: 'muted empty center' }, 'This board is empty. Add a section to begin.'));
  }

  // ----- related thoughts -----

  const waitingFor = () => boards.openSuggestions(now.project, now.sections, now.data);
  const dockOpen = () => localStorage.getItem('ic.dock') !== 'closed';

  /** Seen once they have been on screen. The dots stay until the next visit. */
  async function markSeen(list) {
    for (const s of list) if (s.state === 'new') await boards.markSuggestion(s.projectId, s.noteId, 'seen').catch(() => {});
  }

  function relatedPanel(close) {
    const { project } = now;
    const list = waitingFor();
    const state = progress[project.id] || {};
    const fresh = (now.fresh ||= new Set());
    for (const s of list) if (s.state === 'new') fresh.add(s.noteId);
    const decide = async (e, fn) => {
      const cards = [...e.currentTarget.closest('.related').querySelectorAll('.suggestion')];
      const at = cards.indexOf(e.currentTarget.closest('.suggestion'));
      e.currentTarget.disabled = true;
      await saving(fn);
      await refresh(`${project.id}:refs`);
      const panel = document.querySelector('.overlay .related') || now?.root.querySelector('.related');
      (panel?.querySelectorAll('.suggestion')[at]?.querySelector('button') || panel?.querySelector('.find-more'))?.focus({ preventScroll: true });
    };
    if (list.length) setTimeout(() => markSeen(list), 800);
    return h(
      'div',
      { class: 'related' },
      h('div', { class: 'related-head' }, icon('sparkle'), h('div', {}, h('h2', {}, 'Related thoughts'), h('p', { class: 'muted small' }, state.busy ? 'Looking…' : list.length ? count(list.length, 'suggestion') : 'Ideas from your library')), close),
      list.map((s) => {
        const n = now.notes[s.noteId];
        const name = n.title || n.text.slice(0, 50) || 'Thought';
        return h(
          'article',
          { class: 'suggestion' },
          thumb(attached(n).map((id) => now.images[id]).filter(Boolean), n),
          h('div', { class: 'suggestion-words' }, h('h3', {}, fresh.has(n.id) && h('span', { class: 'new-dot', role: 'img', 'aria-label': 'New' }), name), n.title && n.text && h('p', { class: 'excerpt' }, n.text), s.reason && h('p', { class: 'reason' }, s.reason)),
          h(
            'div',
            { class: 'suggestion-actions' },
            h('button', { class: 'soft', type: 'button', 'aria-label': `Add ${name}`, onclick: (e) => decide(e, () => boards.addNote(project.id, n.id, { anywhere: true })) }, icon('plus'), 'Add'),
            h('button', { class: 'quiet', type: 'button', 'aria-label': `Dismiss ${name}`, onclick: (e) => decide(e, () => boards.markSuggestion(project.id, n.id, 'dismissed')) }, 'Dismiss')
          )
        );
      }),
      !list.length && !state.busy && h('p', { class: 'muted related-empty' }, state.found === 0 ? 'Nothing more found for now. New thoughts that fit will show up here.' : 'No suggestions right now. New thoughts that fit will show up here.'),
      state.problem && h('p', { class: 'form-error', role: 'status' }, `The AI couldn't be reached, so only shared words were compared. (${state.problem})`),
      h('button', { class: 'find-more', type: 'button', 'aria-disabled': String(!!state.busy), onclick: () => findMore(project.id) }, icon('search'), state.busy ? 'Looking through your thoughts…' : 'Find more')
    );
  }

  function drawRelated() {
    if (!now) return;
    const list = waitingFor();
    const dock = now.root.querySelector('.dock');
    const inDock = docked.matches && dockOpen();
    now.root.querySelector('.board-page').classList.toggle('with-dock', inDock);
    const button = now.root.querySelector('.related-button');
    button.hidden = inDock;
    button.lastChild.textContent = list.length ? `Related · ${list.length}` : 'Related';
    button.classList.toggle('has-new', list.some((s) => s.state === 'new'));
    dock.replaceChildren(
      ...(inDock
        ? [relatedPanel(h('button', { class: 'icon', type: 'button', 'aria-label': 'Hide related thoughts', onclick: () => {
            localStorage.setItem('ic.dock', 'closed');
            drawRelated();
            button.focus();
          } }, icon('next')))]
        : [])
    );
    const sheet = document.querySelector('.overlay.side .related');
    if (sheet) {
      const box = sheet.closest('.sheet');
      const { scrollTop } = box;
      sheet.replaceWith(relatedPanel());
      box.scrollTop = scrollTop;
    }
  }
  function openRelated() {
    if (docked.matches) {
      localStorage.setItem('ic.dock', 'open');
      drawRelated();
      now.root.querySelector('.dock button')?.focus();
    } else overlay(() => relatedPanel(), { className: 'side', label: 'Related thoughts' });
  }
  onProgress((id) => isOn(id) && refresh('none'));

  // ----- the page -----

  async function editBrief() {
    const { project } = now;
    const description = await askText('What is this project about?', { value: project.description ?? project.summary ?? '', long: true, label: 'Description' });
    if (description == null || description === (project.description || '')) return;
    if (!(await saving(() => boards.updateProject(project.id, { description })))) return;
    await render();
    if (description) findMore(project.id, { fresh: true });
  }

  const typeSheet = () =>
    menuSheet(
      'Type of project',
      TYPES.map((t) => [`${t.label}${typeOf(now.project).id === t.id ? ' ✓' : ''}`, async () => {
        if (now.project.type === t.id) return;
        await flushAll();
        await saving(() => boards.changeType(now.project.id, t.id));
        toast('Changed. Everything you wrote or added is still here.');
        render();
      }])
    );

  async function board(id, tab) {
    await flushAll();
    const next = await load(id);
    if (!next) return page('board-screen', '#/projects', h('div', { class: 'page-head' }, h('h1', {}, 'Project not found')), h('p', { class: 'muted' }, 'It may have been deleted on another device.'), h('p', {}, h('a', { class: 'text-link', href: '#/projects' }, 'Back to projects')));
    const { project } = next;
    const outline = tab === 'outline';
    const type = typeOf(project);
    const brief = project.description ?? project.summary ?? '';
    const tabs = h('nav', { class: 'chips', 'aria-label': 'View' }, [['', 'Board'], ['/outline', type.outline]].map(([path, label]) => h('a', { href: `#/project/${id}${path}`, 'aria-current': (path === '/outline') === outline && 'page' }, label)));
    const root = page(
      'board-screen',
      '#/projects',
      h(
        'div',
        { class: `board-page ${outline ? 'outline' : ''}` },
        h(
          'div',
          { class: 'board-head' },
          typeTile(project),
          h('div', { class: 'board-name' }, h('h1', {}, project.name), h('p', { class: 'muted' }, type.label, project.status === 'done' && ' · Completed')),
          h('button', { class: 'primary go add-thought', type: 'button', onclick: () => addSheet() }, icon('plus'), 'Add thought'),
          h('button', { class: 'icon', type: 'button', 'aria-label': 'More for this project', onclick: () => menuSheet(project.name, [['Rename', () => rename(project)], ['Edit description', editBrief], ['Change type', typeSheet], ['Add a section', addSectionSheet], statusRow(project), ['Delete project', () => remove(project), true]]) }, icon('more'))
        ),
        h('button', { class: 'brief', type: 'button', 'aria-label': 'Edit description', onclick: editBrief }, brief || 'Describe this project to find related thoughts'),
        h('div', { class: 'board-tools-row' }, tabs, h('button', { class: 'related-button', type: 'button', onclick: openRelated }, icon('link'), 'Related'), h('span', { class: 'save-state', role: 'status', 'data-state': 'saved' }, 'Saved')),
        h('div', { class: 'board-columns' }, h('div', { class: 'board-main' }, h('div', { class: 'sections' }), h('button', { class: 'add-section', type: 'button', onclick: addSectionSheet }, icon('plus'), 'Add a section')), h('aside', { class: 'dock', 'aria-label': 'Related thoughts' }))
      ),
      h('div', { class: 'board-bar' }, h('button', { class: 'soft', type: 'button', onclick: () => addSheet() }, icon('plus'), 'Add thought'), h('a', { class: 'primary go', href: `#/for/${id}` }, icon('mic'), 'Capture'))
    );
    now = { ...next, root, fresh: now?.project.id === id ? now.fresh : new Set() };
    drawSections();
    drawRelated();
    if (tab === 'related') {
      history.replaceState(null, '', `#/project/${id}`);
      setTimeout(() => isOn(id) && !document.querySelector('.overlay') && openRelated());
    }
    return root;
  }

  // Sections and suggestions are drawn differently at each size.
  for (const q of [phone, docked]) q.addEventListener('change', () => now?.root.isConnected && flushAll().then(() => refresh()));

  return { gallery, start, startFrom, board };
}
