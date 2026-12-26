// The project screens: the gallery, starting a project, and a project itself: a text,
// a board of stickers, and Inspiration, the thoughts that belong to it (see board.js).

import * as db from './db.js';
import * as boards from './board.js';
import { STICKER_W, TYPES, typeOf } from './board.js';
import { pinBoard } from './pinboard.js';
import { hasKey } from './ai.js';
import { findMore, look, lookHere, onProgress, progress } from './related.js';
import { ask, askText } from './dialog.js';
import { copyText, plainText, richText } from './richtext.js';
import { KIND_LABEL, app, h, icon, menuSheet, overlay, toast } from './ui.js';

const phone = matchMedia('(max-width: 767px)');
const byId = (list) => Object.fromEntries(list.map((r) => [r.id, r]));
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const attached = (note) => note.imageIds || (note.imageId ? [note.imageId] : []);
const START = 'ic.start'; // a project being described, kept until it is created or cancelled

/** `tools` are the parts of app.js these screens need. */
export function projectScreens(tools) {
  const { accountLink, addFiles, imgLabel, newDrawing, openFile, openImage, pickFiles, picture, wordmark, render } = tools;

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
    const heading = h('h2', { class: 'step', hidden: true }, 'Related thoughts'); // until there is something to show
    const showHeading = () => (heading.hidden = !status.textContent && !results.children.length);
    const say = (text) => {
      status.textContent = text;
      showHeading();
    };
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
      showHeading();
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
      heading,
      status,
      results,
      h('div', { class: 'start-bar' }, create, h('a', { class: 'quiet', href: back, onclick: () => localStorage.removeItem(START) }, 'Cancel'))
    );
  }

  // ---------- board ----------

  // The project on screen: { data, project, parts: { text, refs, board }, notes, images, root, text, board, view }
  let now = null;
  const views = {}; // project id → where its board was scrolled to, and the open tab on phones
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
    if (!project) return null;
    const all = boards.boardOf(project, data);
    const [text, refs, board] = all.map((m) => m.content);
    return { data, project, all, parts: { text, refs, board }, notes: byId(data.notes), images: byId(data.images) };
  }
  /** Reads everything again and redraws what changed. */
  async function refresh() {
    if (!now) return;
    await flushAll();
    const { root, project } = now;
    const next = await load(project.id);
    if (!next || !root.isConnected || now.root !== root) return;
    const rewritten = JSON.stringify(next.parts.text.doc) !== JSON.stringify(now.parts.text.doc);
    Object.assign(now, next);
    if (rewritten && !waiting.size && document.activeElement !== now.text.area && JSON.stringify(now.text.doc()) !== JSON.stringify(next.parts.text.doc)) now.text.replace(next.parts.text.doc);
    drawBoard();
    drawRefs();
  }
  const edit = (slug, fn) => saving(() => boards.editPart(now.project.id, slug, fn));

  /** What an item shows: its own words first, else its thought's. */
  function shown(item) {
    const note = now.notes[item.noteId];
    const images = item.type === 'image' ? [now.images[item.imageId]].filter(Boolean) : note ? attached(note).map((id) => now.images[id]).filter(Boolean) : [];
    if (item.type === 'note' && !note) return null; // deleted
    if (item.type === 'image' && !images.length) return null;
    return { note, images, title: item.title || note?.title || (item.type === 'image' ? images[0].caption || images[0].file?.name || '' : ''), text: item.text || (item.title && note ? '' : note?.text) || '' };
  }
  const webLink = (url) => (/^https?:\/\//i.test(url || '') ? url : '');
  const nameOf = (item, s = shown(item)) => s?.title || s?.text.slice(0, 40) || (item.type === 'link' && webLink(item.url) ? new URL(item.url).host : '') || (item.type === 'image' ? 'Picture' : 'Card');
  const nameOfNote = (n) => n.title || n.text.slice(0, 50) || 'Thought';

  // ----- the text -----

  const saveText = (doc) => later('text', () => boards.editPart(now.project.id, 'text', (c) => void (c.doc = doc)));
  /** Adds a thought's words to the text: where it was dropped, or at the end. */
  function writeIn(words, clientY) {
    const lines = words.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return toast('There are no words in this one.');
    now.text.insert(lines.map((l) => ({ t: 'p', s: [[l, '']] })), clientY);
    toast('Added to the text');
  }
  const wordsOf = (note) => note.text.trim() || note.title || '';
  async function copy() {
    const doc = now.text.doc();
    if (!plainText(doc)) return toast('There is no text to copy yet.');
    await copyText(doc).then(() => toast('Copied. Paste it into ChatGPT, Claude or any other app.', 3500), (e) => toast(`Couldn't copy: ${e.message || e}`, 4000));
  }

  // ----- the board -----

  function drawBoard() {
    const list = now.parts.board.items.map((item) => {
      const s = shown(item);
      if (!s) return null;
      const image = s.images.find((i) => !i.file);
      const file = !image && s.images[0];
      const link = item.type === 'link' && webLink(item.url);
      const name = nameOf(item, s);
      return {
        id: item.id,
        x: item.x,
        y: item.y,
        name,
        className: `sticker-${item.type} ${s.note ? `kind-${s.note.kind || 'idea'}` : ''} ${image ? 'has-picture' : ''}`,
        body: [
          h(
            'button',
            { class: 'sticker-open', type: 'button', 'aria-label': `Open ${name}. Move it with the arrow keys.` },
            image && h('span', { class: 'sticker-picture' }, picture(image, { draggable: false }), s.images.length > 1 && h('span', { class: 'more-pictures' }, `+${s.images.length - 1}`)),
            file && h('span', { class: 'sticker-file' }, icon('file'), h('span', {}, imgLabel(file))),
            s.title && !file && h('strong', {}, s.title),
            s.text && h('span', { class: 'sticker-text' }, s.text),
            !s.title && !s.text && !image && !file && h('span', { class: 'muted' }, link ? 'Tap to add a title' : 'Tap to write'),
            item.annotation && h('span', { class: 'annotation' }, item.annotation)
          ),
          link && h('a', { class: 'sticker-url', href: link, target: '_blank', rel: 'noopener noreferrer', draggable: 'false' }, icon('link'), h('span', {}, new URL(link).host)),
        ],
      };
    });
    now.board.draw(list.filter(Boolean), now.parts.board.links || []);
  }
  // After dragging, the screen is already right; only the data needs reading again.
  async function sync() {
    const next = now && (await load(now.project.id));
    if (next && now?.project.id === next.project.id) Object.assign(now, next);
  }

  /** Puts things on the board: where they were dropped, or in a free place. A thought is there once; dropping it again moves it. */
  async function stick(items, at) {
    let last;
    const area = now.board.visible();
    const ok = await edit('board', (c) => {
      items.forEach((item, n) => {
        const there = item.type === 'note' && c.items.find((i) => i.noteId === item.noteId);
        if (there && !at) return (last = there.id);
        const spot = at ? { x: at.x + n * (STICKER_W + 24), y: at.y } : boards.freeSpot(c.items.filter((i) => shown(i)), area);
        if (there) c.items = c.items.filter((i) => i !== there);
        c.items.push({ id: db.uid(), ...(there || item), ...spot });
        last = c.items.at(-1).id;
      });
    });
    if (!ok) return;
    await refresh();
    now.board.show(last);
  }
  /** Files kept with the project; what was added is found by what is new. */
  async function stickFiles(add, at) {
    const { id } = now.project;
    const before = new Set((await db.byProject('images', id)).map((i) => i.id));
    await add(id);
    const fresh = (await db.byProject('images', id)).filter((i) => !before.has(i.id)).sort((a, b) => a.createdAt - b.createdAt);
    if (fresh.length) await stick(fresh.map((i) => ({ type: 'image', imageId: i.id })), at);
  }
  async function stickLink(url, at) {
    const full = /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
    if (!URL.canParse?.(full) || !webLink(full)) return toast("That doesn't look like a web address.");
    await stick([{ type: 'link', title: '', url: full, text: '' }], at);
  }

  const boardEvents = {
    move: (id, x, y) =>
      edit('board', (c) => {
        const item = c.items.find((i) => i.id === id);
        if (!item) return false;
        c.items = [...c.items.filter((i) => i !== item), { ...item, x, y }];
      }).then(sync),
    open: (id) => stickerSheet(id),
    async connect(a, b) {
      let fresh = true;
      await edit('board', (c) => (fresh = boards.connect(c, a, b)));
      if (fresh === false) toast('These are already connected.');
      await refresh();
    },
    string(a, b) {
      const name = (id) => nameOf(now.parts.board.items.find((i) => i.id === id));
      menuSheet(`${name(a)} and ${name(b)}`, [['Remove the string', () => cut(a, b), true]]);
    },
    files: (files, at) => stickFiles((id) => addFiles(files, id), at),
    link: stickLink,
  };
  const cut = (a, b) => edit('board', (c) => boards.disconnect(c, a, b)).then(refresh);

  /** Everything about one sticker. Changes here belong to this board, never to the thought. */
  function stickerSheet(id) {
    const item = now.parts.board.items.find((i) => i.id === id);
    const s = item && shown(item);
    if (!s) return;
    const key = `item:${id}`;
    const draft = {};
    const change = (field, value) => {
      draft[field] = value;
      later(key, () =>
        boards.editPart(now.project.id, 'board', (c) => {
          const it = c.items.find((i) => i.id === id);
          if (!it) return false;
          Object.assign(it, draft);
        })
      );
    };
    const field = (label, name, { long, ...attrs } = {}) =>
      h('label', { class: 'sheet-field' }, h('span', {}, label), h(long ? 'textarea' : 'input', { ...(long ? { rows: '3' } : { type: 'text' }), ...attrs, value: item[name] || '', oninput: (e) => change(name, e.target.value) }));
    const own = item.type === 'card' || item.type === 'link';
    const others = now.parts.board.items.filter((i) => i.id !== id && shown(i));
    const tied = (now.parts.board.links || []).filter((l) => l.includes(id)).map((l) => others.find((i) => l.includes(i.id))).filter(Boolean);
    const free = others.filter((i) => !tied.includes(i));
    overlay(
      (close) => {
        const go = (fn) => async () => {
          close();
          await flush(key);
          await fn();
        };
        const row = (label, fn, className = '') => h('button', { class: `group-row action ${className}`, type: 'button', onclick: go(fn) }, label);
        return h(
          'div',
          { class: 'item-sheet' },
          s.images.length > 0 && h('div', { class: 'tiles' }, s.images.map((i) => h('button', { class: 'tile', type: 'button', 'aria-label': imgLabel(i), onclick: go(() => openImage(i)) }, i.file ? [icon('file'), h('span', { class: 'tile-name' }, i.file.name)] : picture(i)))),
          own
            ? [field('Title', 'title'), item.type === 'link' && field('Web address', 'url', { type: 'url', placeholder: 'https://', inputmode: 'url', autocapitalize: 'off' }), field('Text', 'text', { long: true })]
            : [h('h3', {}, nameOf(item, s)), s.text && s.text !== nameOf(item, s) && h('p', { class: 'source-text' }, s.text)],
          field('Note for this project', 'annotation', { long: true, placeholder: 'Only shown on this board' }),
          h(
            'section',
            { class: 'group' },
            s.note && !String(s.note.projectId).startsWith('__') && h('a', { class: 'group-row action', href: `#/note/${s.note.id}` }, 'Open the thought'),
            s.images[0]?.file && row('Open the file', () => openFile(s.images[0])),
            item.type !== 'image' && row('Add the words to the text', () => {
              const it = now.parts.board.items.find((i) => i.id === id) || item;
              const latest = { ...it, ...draft };
              writeIn(own ? [latest.title, latest.text].filter(Boolean).join('\n') : s.text || s.title);
            }),
            tied.map((i) => h('div', { class: 'group-row' }, h('span', { class: 'row-name' }, `Connected to ${nameOf(i)}`), h('button', { class: 'link', type: 'button', 'aria-label': `Remove the string to ${nameOf(i)}`, onclick: go(() => cut(id, i.id)) }, 'Remove'))),
            free.length > 0 &&
              h('label', { class: 'group-row' }, h('span', { class: 'row-name' }, 'Connect to'), h('select', { class: 'move', 'aria-label': 'Connect to another sticker', onchange: (e) => {
                const to = e.target.value;
                if (to) go(() => boardEvents.connect(id, to))();
              } }, h('option', { value: '' }, 'Choose a sticker'), free.map((i) => h('option', { value: i.id }, nameOf(i))))),
            row('Remove from the board', async () => {
              const only = item.type === 'image' && (await boards.usedOnce(item.imageId));
              if (only && !(await ask(`Delete this ${s.images[0].file ? 'file' : 'picture'}?`, 'Delete', { detail: "It isn't used anywhere else." }))) return;
              await edit('board', (c) => boards.takeOff(c, id));
              if (only) await db.remove('images', item.imageId);
              if (item.type === 'note') toast('Taken off the board. The thought is still in your list.');
              await refresh();
            }, 'danger')
          )
        );
      },
      { label: nameOf(item, s), onClose: () => flush(key).then(refresh) }
    );
  }

  /** What can be added to the board that isn't a thought. */
  function addToBoard() {
    overlay(
      (close) => {
        const act = (image, label, fn) =>
          h('button', { type: 'button', onclick: async () => {
            // Opening the file picker has to come straight from the tap.
            const done = fn();
            close();
            await done;
          } }, icon(image), label);
        return h(
          'div',
          { class: 'add-sheet' },
          h('h3', {}, 'Add to the board'),
          h(
            'div',
            { class: 'add-actions' },
            act('image', 'Photos or files', () => pickFiles().then((files) => stickFiles((id) => addFiles(files, id)))),
            act('link', 'Link', async () => {
              const url = await askText('Add a link', { yes: 'Add', placeholder: 'https://' });
              if (url) await stickLink(url);
            }),
            act('text', 'Sticky note', async () => {
              const text = await askText('Write a sticky note', { long: true, yes: 'Add' });
              if (text) await stick([{ type: 'card', title: '', text }]);
            }),
            act('draw', 'Drawing', () => stickFiles((id) => newDrawing(id, `project:${id}`)))
          ),
          h('p', { class: 'muted small' }, phone.matches ? 'To add a thought, open Inspiration and tap Board.' : 'You can also drag files and links from your computer onto the board.')
        );
      },
      { label: 'Add to the board' }
    );
  }

  // ----- inspiration -----

  /** Picks thoughts from the whole library. */
  function addThoughts() {
    const list = h('div', { class: 'pick-list' });
    let q = '';
    const draw = () => {
      const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
      const here = new Set(now.parts.refs.items.map((i) => i.noteId));
      const notes = now.data.notes
        .filter((n) => !String(n.projectId).startsWith('__') && terms.every((t) => boards.noteText(n, now.images).toLowerCase().includes(t)))
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 40);
      list.replaceChildren(
        ...notes.map((n) => {
          const name = nameOfNote(n);
          const on = here.has(n.id);
          return h(
            'div',
            { class: 'pick' },
            thumb(attached(n).map((id) => now.images[id]).filter(Boolean), n),
            h('span', { class: 'pick-words' }, h('strong', {}, name), h('span', { class: 'muted small' }, n.title ? n.text : KIND_LABEL[n.kind] || '')),
            h('button', { class: 'soft', type: 'button', disabled: on, 'aria-label': on ? `Added: ${name}` : `Add ${name}`, onclick: async (e) => {
              e.currentTarget.disabled = true;
              const next = e.currentTarget.closest('.pick').nextElementSibling?.querySelector('button');
              await saving(() => boards.addNote(now.project.id, n.id));
              await refresh();
              draw();
              if (document.activeElement === document.body) next?.focus();
            } }, icon(on ? 'check' : 'plus'), on ? 'Added' : 'Add')
          );
        })
      );
      if (!notes.length) list.append(h('p', { class: 'muted center' }, q ? 'No thoughts match.' : 'No thoughts at the moment'));
    };
    draw();
    overlay(
      (close) =>
        h(
          'div',
          { class: 'add-sheet' },
          h('h3', {}, 'Find more thoughts'),
          h('button', { class: 'primary new-for suggest-more', type: 'button', onclick: () => {
            close();
            findMore(now.project.id);
          } }, icon('sparkle'), 'Suggest more for me'),
          h('a', { class: 'soft new-for', href: `#/for/${now.project.id}` }, icon('mic'), 'New thought for this project'),
          h('label', { class: 'search-box' }, icon('search'), h('input', { type: 'search', 'aria-label': 'Search your thoughts', placeholder: 'Search your thoughts', oninput: (e) => {
            q = e.target.value;
            draw();
          } })),
          list
        ),
      { label: 'Find more thoughts', className: 'tall' }
    );
  }

  /**
   * Lets something in Inspiration be dragged onto the board or into the text. A finger drags
   * sideways, so the list still scrolls. Phones show one part at a time and have buttons instead.
   */
  function draggable(el, { item, words = '', before }) {
    el.classList.add('drags');
    el.addEventListener('dragstart', (e) => e.preventDefault()); // the browser's own dragging
    el.addEventListener('pointerdown', (e) => {
      if (phone.matches || e.button || e.target.closest('.no-drag')) return;
      e.stopPropagation(); // a picture inside a thought is dragged by itself
      const from = { x: e.clientX, y: e.clientY };
      const box = el.getBoundingClientRect();
      const [board, text] = [now.board.el, now.text.el];
      let ghost = null;
      const over = (m) => {
        const hit = document.elementFromPoint(m.clientX, m.clientY);
        return board.contains(hit) ? board : words && text.contains(hit) ? text : null;
      };
      const move = (m) => {
        if (m.pointerId !== e.pointerId) return;
        if (!ghost) {
          if (Math.hypot(m.clientX - from.x, m.clientY - from.y) < 6) return;
          ghost = el.cloneNode(true);
          ghost.classList.add('drag-ghost', 'moving');
          ghost.style.width = `${Math.min(box.width, 220)}px`;
          now.root.querySelector('.paper').append(ghost);
          document.body.classList.add('dragging-out');
        }
        ghost.style.left = `${m.clientX - Math.min(from.x - box.left, 200)}px`;
        ghost.style.top = `${m.clientY - Math.min(from.y - box.top, 60)}px`;
        const target = over(m);
        for (const t of [board, text]) t.classList.toggle('drop-here', t === target);
      };
      const stop = () => {
        for (const [type, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', stop], ['keydown', key]]) removeEventListener(type, fn, true);
        for (const t of [board, text]) t.classList.remove('drop-here');
        document.body.classList.remove('dragging-out');
        ghost?.remove();
      };
      const key = (k) => k.key === 'Escape' && stop();
      const end = async (m) => {
        if (m.pointerId !== e.pointerId) return;
        const target = ghost && over(m);
        const dragged = !!ghost;
        stop();
        if (!dragged) return;
        // The click that follows isn't a tap on what was dragged.
        const swallow = (c) => (c.preventDefault(), c.stopPropagation());
        addEventListener('click', swallow, true);
        setTimeout(() => removeEventListener('click', swallow, true));
        if (!target) return;
        const at = now.board.spotAt(m.clientX, m.clientY);
        if (before) await before();
        if (target === text) {
          writeIn(words, m.clientY);
          if (before) await refresh();
        } else await stick([item], at);
      };
      for (const [type, fn] of [['pointermove', move], ['pointerup', end], ['pointercancel', stop], ['keydown', key]]) addEventListener(type, fn, true);
    });
    return el;
  }

  function goTab(tab) {
    now.view.tab = tab;
    showTab();
  }
  function showTab() {
    const { root, view } = now;
    root.querySelector('.board-page').dataset.tab = view.tab;
    root.querySelectorAll('.part-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === view.tab)));
    if (view.tab === 'board') now.board.ready();
  }

  // How the text and the board share the page. Remembered on this device; phones show one part at a time.
  const LAYOUTS = [
    ['stacked', 'Text above the board', 'stacked'],
    ['beside', 'Text beside the board', 'beside'],
    ['text', 'Only the text', 'text'],
    ['board', 'Only the board', 'board'],
  ];
  const layout = () => LAYOUTS.find(([id]) => id === localStorage.getItem('ic.layout'))?.[0] || 'stacked';
  function setLayout(id) {
    localStorage.setItem('ic.layout', id);
    if (id === 'stacked' || id === 'beside') localStorage.setItem('ic.layout.both', id);
    showLayout();
    now.board.ready();
  }
  function showLayout() {
    const { root, split } = now;
    root.querySelector('.board-page').dataset.layout = layout();
    root.querySelectorAll('.layouts button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === layout())));
    split.show();
  }
  /** Before showing something on the board: bring the board back if only the text is on the page. */
  function revealBoard() {
    if (phone.matches) goTab('board');
    else if (layout() === 'text') setLayout(localStorage.getItem('ic.layout.both') || 'stacked');
  }
  const boardIsHidden = () => !phone.matches && layout() === 'text';

  // Beside the text and board, Inspiration can be closed. Remembered on this device; phones have a tab for it.
  const refsClosed = () => !phone.matches && localStorage.getItem('ic.refs') === 'closed';
  function showRefs(open) {
    if (open) localStorage.removeItem('ic.refs');
    else localStorage.setItem('ic.refs', 'closed');
    now.root.querySelector('.board-page').classList.toggle('refs-closed', !open);
    drawRefs();
    now.root.querySelector(open ? '.close-refs' : '.open-refs').focus({ preventScroll: true });
  }

  function drawInspiration() {
    const onBoard = new Set(now.parts.board.items.map((i) => i.noteId || i.imageId));
    const refs = now.parts.refs.items.map((item) => ({ item, note: now.notes[item.noteId] })).filter((r) => r.note);
    return [
      h('div', { class: 'refs-head' }, h('h2', {}, 'Inspiration'), h('button', { class: 'icon close-refs', type: 'button', 'aria-label': 'Close Inspiration', title: 'Close Inspiration', onclick: () => showRefs(false) }, icon('close'))),
      !refs.length && h('p', { class: 'muted' }, 'Use Find more to add thoughts that belong to this project. Then put them on the board or in the text.'),
      ...refs.map(({ item, note }) => {
        const name = nameOfNote(note);
        const images = attached(note).map((id) => now.images[id]).filter(Boolean);
        const there = onBoard.has(note.id);
        const card = h(
          'article',
          { class: `ref kind-${note.kind || 'idea'}`, 'data-note': note.id },
          h('div', { class: 'ref-top' }, h('a', { class: 'ref-words', href: `#/note/${note.id}`, draggable: 'false' }, note.title && h('strong', {}, note.title), note.text && h('span', { class: 'excerpt' }, note.text), !note.title && !note.text && h('strong', {}, name)), h('button', { class: 'icon no-drag', type: 'button', 'aria-label': `More for ${name}`, onclick: () =>
            menuSheet(name, [
              ['Open the thought', () => (location.hash = `#/note/${note.id}`)],
              ['Remove from this project', async () => {
                await edit('refs', (c) => void (c.items = c.items.filter((i) => i.noteId !== note.id)));
                await refresh();
                toast('Removed. The thought is still in your list.');
              }, true],
            ]) }, icon('more'))),
          images.length > 0 &&
            h('div', { class: 'ref-files' }, images.map((i) => {
              const own = h('button', { class: `ref-file ${i.file ? 'is-file' : ''}`, type: 'button', 'aria-label': imgLabel(i), onclick: () => pictureMenu(i) }, i.file ? [icon('file'), h('span', {}, i.file.name)] : picture(i, { draggable: false }));
              return draggable(own, { item: { type: 'image', imageId: i.id } });
            })),
          item.annotation && h('p', { class: 'annotation' }, item.annotation),
          h(
            'div',
            { class: 'ref-actions no-drag' },
            h('button', { class: 'soft', type: 'button', 'aria-label': there ? `Show ${name} on the board` : `Put ${name} on the board`, onclick: async () => {
              if (phone.matches || there) revealBoard();
              await stick([{ type: 'note', noteId: note.id }]);
              if (boardIsHidden()) toast('Added to the board');
            } }, icon(there ? 'check' : 'board'), there ? 'On board' : 'Board'),
            wordsOf(note) && h('button', { class: 'soft', type: 'button', 'aria-label': `Add the words of ${name} to the text`, onclick: () => writeIn(wordsOf(note)) }, icon('text'), 'Text')
          )
        );
        return draggable(card, { item: { type: 'note', noteId: note.id }, words: wordsOf(note) });
      }),
    ];
  }
  /** A photo or file of a thought can be on the board by itself. */
  const pictureMenu = (image) =>
    menuSheet(imgLabel(image), [
      ['Put it on the board', () => {
        if (phone.matches) goTab('board');
        stick([{ type: 'image', imageId: image.id }]).then(() => boardIsHidden() && toast('Added to the board'));
      }],
      [image.file ? 'Open the file' : 'See the picture', () => openImage(image)],
    ]);

  // ----- related thoughts -----

  const waitingFor = () => boards.openSuggestions(now.project, now.all, now.data);

  /** Seen once they have been on screen. The dots stay until the next visit. */
  async function markSeen(list) {
    for (const s of list) if (s.state === 'new') await boards.markSuggestion(s.projectId, s.noteId, 'seen').catch(() => {});
  }

  function drawRelated() {
    const { project } = now;
    const list = waitingFor();
    const state = progress[project.id] || {};
    const fresh = (now.fresh ||= new Set());
    for (const s of list) if (s.state === 'new') fresh.add(s.noteId);
    const decide = async (e, fn) => {
      const at = [...now.root.querySelectorAll('.related .suggestion')].indexOf(e.currentTarget.closest('.suggestion'));
      e.currentTarget.disabled = true;
      await saving(fn);
      await refresh();
      const panel = now?.root.querySelector('.related');
      (panel?.querySelectorAll('.suggestion')[at]?.querySelector('button') || panel?.querySelector('.find-more'))?.focus({ preventScroll: true });
    };
    if (list.length && !refsClosed() && (!phone.matches || now.view.tab === 'refs')) setTimeout(() => markSeen(list), 800);
    return h(
      'div',
      { class: 'related' },
      h('div', { class: 'related-head' }, icon('sparkle'), h('div', {}, h('h2', {}, 'Related thoughts'), h('p', { class: 'muted small' }, state.busy ? 'Looking…' : list.length ? count(list.length, 'suggestion') : 'Ideas from your library'))),
      list.map((s) => {
        const n = now.notes[s.noteId];
        const name = nameOfNote(n);
        const add = () => saving(() => boards.addNote(project.id, n.id));
        return draggable(
          h(
            'article',
            { class: 'suggestion' },
            thumb(attached(n).map((id) => now.images[id]).filter(Boolean), n),
            h('div', { class: 'suggestion-words' }, h('h3', {}, fresh.has(n.id) && h('span', { class: 'new-dot', role: 'img', 'aria-label': 'New' }), name), n.title && n.text && h('p', { class: 'excerpt' }, n.text), s.reason && h('p', { class: 'reason' }, s.reason)),
            h(
              'div',
              { class: 'suggestion-actions no-drag' },
              h('button', { class: 'soft', type: 'button', 'aria-label': `Add ${name}`, onclick: (e) => decide(e, () => boards.addNote(project.id, n.id)) }, icon('plus'), 'Add'),
              h('button', { class: 'quiet', type: 'button', 'aria-label': `Dismiss ${name}`, onclick: (e) => decide(e, () => boards.markSuggestion(project.id, n.id, 'dismissed')) }, 'Dismiss')
            )
          ),
          { item: { type: 'note', noteId: n.id }, words: wordsOf(n), before: add }
        );
      }),
      !list.length && !state.busy && h('p', { class: 'muted related-empty' }, state.found === 0 ? 'Nothing more found for now. New thoughts that fit will show up here.' : 'No suggestions right now. New thoughts that fit will show up here.'),
      state.problem && h('p', { class: 'form-error', role: 'status' }, `The AI couldn't be reached, so only shared words were compared. (${state.problem})`),
      h('button', { class: 'find-more', type: 'button', 'aria-disabled': String(!!state.busy), onclick: () => !state.busy && addThoughts() }, icon('search'), state.busy ? 'Looking through your thoughts…' : 'Find more')
    );
  }

  function drawRefs() {
    const box = now.root.querySelector('.part-refs');
    const { scrollTop } = box;
    box.replaceChildren(...[...drawInspiration(), drawRelated()].filter(Boolean));
    box.scrollTop = scrollTop;
    const waitingNow = waitingFor();
    now.root.querySelectorAll('.part-tabs [data-tab="refs"], .open-refs').forEach((b) => b.classList.toggle('has-new', waitingNow.some((s) => s.state === 'new')));
  }
  onProgress((id) => isOn(id) && refresh());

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
        await saving(() => boards.updateProject(now.project.id, { type: t.id }));
        render();
      }])
    );

  /** The line between the text and the board, stacked or side by side: drag it, or use the arrow keys. */
  function divider() {
    const beside = () => layout() === 'beside';
    const key = () => (beside() ? 'ic.split.beside' : 'ic.split');
    const size = () => Math.min(75, Math.max(beside() ? 25 : 15, Number(localStorage.getItem(key())) || (beside() ? 45 : 36)));
    const set = (n) => {
      localStorage.setItem(key(), String(Math.round(Math.min(75, Math.max(15, n)))));
      show();
    };
    const show = () => {
      line.closest('.work-main')?.style.setProperty('--text', `${size()}%`);
      line.setAttribute('aria-valuenow', String(size()));
      line.setAttribute('aria-orientation', beside() ? 'vertical' : 'horizontal');
      line.setAttribute('aria-label', `${beside() ? 'Width' : 'Height'} of the text. Use the arrow keys.`);
    };
    const line = h('div', { class: 'split', role: 'separator', tabindex: '0', 'aria-valuemin': '15', 'aria-valuemax': '75', onkeydown: (e) => {
      const step = (beside() ? { ArrowLeft: -5, ArrowRight: 5 } : { ArrowUp: -5, ArrowDown: 5 })[e.key];
      if (!step) return;
      e.preventDefault();
      set(size() + step);
    }, onpointerdown: (e) => {
      e.preventDefault();
      line.setPointerCapture(e.pointerId);
      line.onpointermove = (m) => {
        const box = line.closest('.work-main').getBoundingClientRect();
        set((beside() ? (m.clientX - box.left) / box.width : (m.clientY - box.top) / box.height) * 100);
      };
      line.onpointerup = line.onpointercancel = () => (line.onpointermove = null);
    } });
    return { line, show };
  }

  async function board(id, tab) {
    await flushAll();
    const next = await load(id);
    if (!next) return page('missing-page', '#/projects', h('div', { class: 'page-head' }, h('h1', {}, 'Project not found')), h('p', { class: 'muted' }, 'It may have been deleted on another device.'), h('p', {}, h('a', { class: 'text-link', href: '#/projects' }, 'Back to projects')));
    if (tab === 'related') localStorage.removeItem('ic.refs');
    const { project } = next;
    const brief = project.description ?? project.summary ?? '';
    const view = (views[id] ||= { tab: 'text' });
    const text = richText(next.parts.text.doc, {
      label: 'Project text',
      placeholder: phone.matches ? 'Write here…' : 'Write here, or drag a thought in…',
      onChange: saveText,
      onDone: () => flush('text').then(sync),
      tools: [h('button', { class: 'copy-text', type: 'button', onclick: copy }, icon('copy'), 'Copy text')],
    });
    const pins = pinBoard({ view, on: boardEvents });
    const split = divider();
    const root = page(
      'board-screen',
      '#/projects',
      h(
        'div',
        { class: `board-page ${localStorage.getItem('ic.refs') === 'closed' ? 'refs-closed' : ''}` },
        h(
          'div',
          { class: 'board-head' },
          typeTile(project),
          h('div', { class: 'board-name' }, h('h1', {}, project.name), h('button', { class: 'brief', type: 'button', 'aria-label': 'Edit description', onclick: editBrief }, brief || 'Describe this project to find related thoughts')),
          h('span', { class: 'save-state', role: 'status', 'data-state': 'saved' }, 'Saved'),
          h('div', { class: 'layouts', role: 'group', 'aria-label': 'Arrange the text and board' }, LAYOUTS.map(([id, label, image]) => h('button', { type: 'button', 'data-id': id, 'aria-label': label, title: label, onclick: () => setLayout(id) }, icon(image)))),
          h('button', { class: 'soft open-refs', type: 'button', onclick: () => showRefs(true) }, icon('bookmark'), 'Inspiration'),
          h('button', { class: 'icon', type: 'button', 'aria-label': 'More for this project', onclick: () => menuSheet(project.name, [['Copy text', copy], ['Rename', () => rename(project)], ['Edit description', editBrief], ['Change type', typeSheet], statusRow(project), ['Delete project', () => remove(project), true]]) }, icon('more'))
        ),
        h('div', { class: 'part-tabs', role: 'group', 'aria-label': 'Part of the project' }, [['text', 'Text'], ['board', 'Board'], ['refs', 'Inspiration']].map(([slug, label]) => h('button', { type: 'button', 'data-tab': slug, onclick: () => {
          goTab(slug);
          if (slug === 'refs') drawRefs();
        } }, label))),
        h(
          'div',
          { class: 'workspace' },
          h(
            'div',
            { class: 'work-main' },
            h('section', { class: 'part-text', 'aria-label': 'Text' }, text.el),
            split.line,
            h('section', { class: 'part-board', 'aria-label': 'Board' }, pins.el, h('button', { class: 'primary go add-to-board', type: 'button', 'aria-label': 'Add to the board', onclick: addToBoard }, icon('plus'), 'Add'))
          ),
          h('aside', { class: 'part-refs', 'aria-label': 'Inspiration' })
        )
      )
    );
    // A file dropped beside the board would otherwise open in place of the app.
    for (const type of ['dragover', 'drop']) root.addEventListener(type, (e) => e.dataTransfer?.types.includes('Files') && e.preventDefault());
    now = { ...next, root, text, board: pins, split, view, fresh: now?.project.id === id ? now.fresh : new Set() };
    if (tab === 'related') {
      history.replaceState(null, '', `#/project/${id}`);
      view.tab = 'refs';
    }
    drawBoard();
    drawRefs();
    showLayout();
    showTab();
    const mine = root;
    requestAnimationFrame(() => {
      if (now.root !== mine || !mine.isConnected) return;
      pins.ready();
      if (tab === 'related' && !phone.matches) root.querySelector('.related')?.scrollIntoView({ block: 'nearest' });
    });
    return root;
  }

  // Inspiration has buttons on phones and dragging elsewhere.
  phone.addEventListener('change', () => now?.root.isConnected && refresh());

  return { gallery, start, startFrom, board };
}
