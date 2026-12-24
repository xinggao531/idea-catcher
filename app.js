import * as db from './db.js';
import * as sync from './sync.js';
import { openSketch, clearSketchDraft } from './sketch.js';
import * as settings from './settings.js';
import { ask } from './dialog.js';
import { TRAINS, avatar, photoOf } from './avatar.js';
import { train } from './train.js';
import { CATEGORIES, KINDS, categoryById, organizeOffline } from './ai.js';
import { PROVIDERS, aiName, getKey, getModel, getProvider, hasKey, listModels, organizeWithAI, suggestModel } from './ai.js';

const PENDING = '__pending'; // saved, being sorted
const DRAFT = '__draft'; // attached to the note being written
const stagedFor = (noteId) => `__edit:${noteId}`; // added while editing a note, not saved yet
const MAX_FILE = 8 * 1024 * 1024; // the server's limit
const app = document.getElementById('app');

// ---------- tiny DOM helper (all user text goes through textContent) ----------

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || (k in el && typeof v !== 'string')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

// Line icons, on a 24 × 24 grid.
const ICONS = {
  back: 'M15 5l-7 7 7 7',
  notes: 'M6 5h12a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 3v4M12 3v4M15.5 3v4M8.5 11h7M8.5 14h7M8.5 17h7',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  plus: 'M12 4v16M4 12h16',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L21 21',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  file: 'M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L10 17a1.7 1.7 0 0 1-2.4-2.4L15 7.3',
  draw: 'M4 20l1-4.5L16.5 4a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.500 19z',
  list: 'M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 9h8M8 12h8M8 15h5',
  bookmark: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4.500L6 20V5a1 1 0 0 1 1-1z',
  gear: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM10.300 3h3.400l.5 2.600 2 1.150 2.500-.9 1.700 2.900-2 1.750v2.300l2 1.750-1.700 2.900-2.500-.9-2 1.150-.5 2.600h-3.400l-.5-2.600-2-1.150-2.500.9-1.700-2.900 2-1.750v-2.300l-2-1.750 1.700-2.900 2.500.9 2-1.150z',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M10 11v6M14 11v6',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `i i-${name}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function toast(msg, ms = 2600) {
  document.querySelectorAll('.toast').forEach((old) => old.remove());
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------- formatting ----------

const fmtClock = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function fmtDay(ts) {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  if (new Date(now - 864e5).toDateString() === d.toDateString()) return 'Yesterday';
  const opts = { weekday: 'short', month: 'short', day: 'numeric' };
  if (d.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString([], opts);
}

function fmtTime(ts) {
  return `${fmtDay(ts)} · ${fmtClock(ts)}`;
}

// Laptops show three columns: the sidebar, a list, and the open page. Phones show one screen.
const wide = matchMedia('(min-width: 1024px)');

const KIND_LABEL = { idea: 'Idea', todo: 'To-do', reference: 'Reference', question: 'Question', journal: 'Journal' };

// ---------- data helpers ----------

async function loadAll() {
  const [projects, notes, images] = await Promise.all([db.getAll('projects'), db.getAll('notes'), db.getAll('images')]);
  return { projects, notes, images };
}

async function touchProject(id) {
  const p = await db.get('projects', id);
  if (p) await db.put('projects', { ...p, updatedAt: Date.now() });
}

async function deleteProject(id) {
  for (const n of await db.byProject('notes', id)) await db.remove('notes', n.id);
  for (const i of await db.byProject('images', id)) await db.remove('images', i.id);
  await db.remove('projects', id);
}

// ---------- images ----------

async function resizeImage(file, max = 1568) {
  const bitmap = await createImageBitmap(file).catch(async () => {
    const img = new Image();
    img.src = URL.createObjectURL(file);
    await img.decode();
    return img;
  });
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // JPEG has no transparency
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

const urlCache = new Map();
// Drawings can be edited, so the picture behind an image id can change (`blobAt`).
function imgURL(image) {
  const cached = urlCache.get(image.id);
  if (cached && cached.at === image.blobAt) return cached.url;
  forgetURL(image.id);
  const url = URL.createObjectURL(image.blob);
  urlCache.set(image.id, { url, at: image.blobAt });
  return url;
}
function forgetURL(id) {
  const cached = urlCache.get(id);
  if (cached) URL.revokeObjectURL(cached.url);
  urlCache.delete(id);
}
// iPhones drop these links while the app is in the background, and Safari can lose
// a stored picture. So a picture that fails to load is read again from this
// device, then downloaded from the account, before giving up.
function picture(image, attrs = {}) {
  const img = h('img', { alt: '', ...attrs });
  const sources = [
    async () => {
      const now = await db.get('images', image.id);
      if (!now?.blob?.size) return null;
      return new Blob([await now.blob.arrayBuffer()], { type: now.blob.type }); // a copy in memory
    },
    () => sync.restoreImage(image),
  ];
  const recover = async () => {
    while (sources.length) {
      const blob = await sources.shift()().catch(() => null);
      if (!blob) continue;
      forgetURL(image.id);
      img.src = imgURL({ ...image, blob });
      return;
    }
    img.replaceWith(h('span', { class: 'tile-icon', role: 'img', 'aria-label': 'Picture not available' }, '🖼'));
  };
  img.addEventListener('error', recover);
  if (image.blob) img.src = imgURL(image);
  else recover();
  return img;
}
const imgLabel = (image) => image.caption || image.file?.name || (image.drawing ? 'Drawing' : 'Picture');

function pickFiles({ accept, capture, multiple = true } = {}) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, capture, multiple, style: { display: 'none' } });
    input.addEventListener('change', () => {
      resolve([...input.files]);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}

// Pictures are shrunk and shown; any other file is kept as it is. Both live in
// the `images` store, and a non-picture has `file: { name, type, size }`.
async function addFiles(files, projectId, extra = {}) {
  let added = 0;
  for (const f of files) {
    const rec = { id: db.uid(), projectId, createdAt: Date.now() + added, caption: '', ...extra };
    // Some browsers give iPhone photos (HEIC) no type.
    if (f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)) rec.blob = await resizeImage(f).catch(() => null);
    if (!rec.blob) {
      if (f.size > MAX_FILE) {
        toast(`“${f.name}” is too big. Files can be up to 8 MB.`, 4000);
        continue;
      }
      rec.blob = f.slice(0, f.size, 'application/octet-stream');
      rec.file = { name: f.name, type: f.type, size: f.size };
    }
    await db.put('images', rec);
    added++;
  }
  return added;
}

const fmtSize = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

// Hands the file to iOS (or the browser) to open or save. It is never opened
// inside the app, so a file can't run code here.
async function openFile({ blob, file }) {
  const f = new File([blob], file.name, { type: file.type || 'application/octet-stream' });
  if (navigator.canShare?.({ files: [f] })) return navigator.share({ files: [f] }).catch(() => {});
  const url = URL.createObjectURL(new Blob([blob], { type: 'application/octet-stream' }));
  h('a', { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A small square for a picture, drawing or file. */
function tile(image, onclick = () => openImage(image)) {
  return h(
    'button',
    { class: 'tile', type: 'button', 'aria-label': imgLabel(image), onclick },
    image.file ? [h('span', { class: 'tile-icon' }, '📄'), h('span', { class: 'tile-name' }, image.file.name)] : picture(image)
  );
}

// ---------- notes and their attachments ----------

const attachmentIds = (note) => note.imageIds || (note.imageId ? [note.imageId] : []);
const attachmentsOf = async (note) => (await Promise.all(attachmentIds(note).map((id) => db.get('images', id)))).filter(Boolean);

async function askDeleteNote(note) {
  const attached = await attachmentsOf(note);
  if (!(await ask(attached.length ? `Delete this note and its ${attached.length === 1 ? 'attachment' : `${attached.length} attachments`}?` : 'Delete this note?', 'Delete'))) return false;
  await db.remove('notes', note.id);
  for (const i of attached) await deleteImageOnly(i.id);
  await discardEdit(note.id);
  toast('Note deleted');
  render();
  return true;
}

// Unsaved edits, by note id: { title, text, removed: [image ids] }.
function readEdits() {
  try {
    return JSON.parse(localStorage.getItem('ic.edits')) || {};
  } catch {
    return {};
  }
}
function keepEdit(id, edit) {
  const { [id]: _, ...rest } = readEdits();
  localStorage.setItem('ic.edits', JSON.stringify(edit ? { ...rest, [id]: edit } : rest));
}
async function discardEdit(id) {
  keepEdit(id, null);
  clearSketchDraft(`edit:${id}`);
  for (const i of await db.byProject('images', stagedFor(id))) await deleteImageOnly(i.id);
}

async function deleteImageOnly(id) {
  await db.remove('images', id);
  forgetURL(id);
}

async function deleteImage(id) {
  await deleteImageOnly(id);
  for (const n of await db.getAll('notes')) {
    if (!attachmentIds(n).includes(id)) continue;
    const { imageId: _, ...rest } = n;
    const imageIds = attachmentIds(n).filter((x) => x !== id);
    // A note without words only existed to hold its attachments.
    if (n.wordless && !imageIds.length) await db.remove('notes', n.id);
    else await db.put('notes', { ...rest, imageIds });
  }
}

// ---------- filing: raw note -> organized notes in projects ----------

let filing = Promise.resolve();

// Saves the raw capture first (so nothing is lost if the phone locks mid-way),
// then sorts it. Captures are filed one at a time so a new project created by
// one note is visible when the next note is sorted.
async function capture(text, attachments) {
  const createdAt = Date.now();
  const pending = await db.put('notes', { id: db.uid(), projectId: PENDING, text, raw: text, imageIds: attachments.map((i) => i.id), createdAt });
  for (const i of attachments) await db.put('images', { ...i, projectId: PENDING, createdAt });
  render();
  filing = filing.then(() => fileNote(pending)).catch((e) => console.error(e));
  return filing;
}

async function resolveProject(item, projects) {
  let project = item.project_id && projects.find((p) => p.id === item.project_id);
  if (!project && item.new_project_name) {
    const name = item.new_project_name.trim().toLowerCase();
    project = projects.find((p) => p.name.trim().toLowerCase() === name);
  }
  if (!project) {
    project = {
      id: db.uid(),
      name: item.new_project_name || 'Untitled project',
      category: item.new_project_category,
      summary: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    projects.push(project);
  }
  if (item.project_summary) project.summary = item.project_summary;
  if (!CATEGORIES.some((c) => c.id === project.category)) project.category = item.new_project_category;
  project.updatedAt = Date.now();
  await db.put('projects', project);
  return project;
}

// What the AI gets to see: up to five pictures, and the names of other files.
async function aiInput({ text, attachments, createdAt, projects }) {
  const images = [];
  for (const i of attachments.filter((a) => !a.file && a.blob).slice(0, 5)) {
    images.push({ base64: await blobToBase64(i.blob), mediaType: i.blob.type || 'image/jpeg', isDrawing: !!i.drawing });
  }
  return { text, images, files: attachments.filter((a) => a.file).map((a) => a.file.name), projects, when: new Date(createdAt) };
}

async function sortText({ text, attachments, createdAt, projects }) {
  if (navigator.onLine) await settingsReady();
  if (hasKey() && navigator.onLine) {
    try {
      return { items: await organizeWithAI(await aiInput({ text, attachments, createdAt, projects })), by: 'ai' };
    } catch (e) {
      console.error(e);
      toast(`Couldn't reach ${PROVIDERS[getProvider()].short} (${e.message || e}). Filed by keywords for now.`, 5000);
    }
  }
  const [first] = attachments;
  const items = organizeOffline({ text: text || (first ? imgLabel(first) : ''), projects });
  if (!text.trim()) items[0].note = ''; // the title says it all
  return { items, by: 'keywords' };
}

/** Saves the sorted items as notes. Attachments stay with the first one. */
async function saveItems({ note, attachments, items, by, projects }) {
  const names = new Set();
  for (const [i, item] of items.entries()) {
    const project = await resolveProject(item, projects);
    names.add(project.name);
    await db.put('notes', {
      id: i === 0 ? note.id : db.uid(),
      projectId: project.id,
      title: item.title,
      text: item.note,
      raw: note.raw,
      kind: KINDS.includes(item.kind) ? item.kind : 'idea',
      tags: item.tags || [],
      createdAt: note.createdAt,
      organizedBy: by,
      ...(note.updatedAt && i === 0 ? { updatedAt: note.updatedAt } : {}),
      ...(note.board && i === 0 ? { board: note.board } : {}),
      ...(attachments.length && i === 0 ? { imageIds: attachments.map((a) => a.id), ...(note.raw?.trim() ? {} : { wordless: true }) } : {}),
    });
    if (i > 0) continue;
    for (const a of attachments) {
      await db.put('images', {
        ...a,
        projectId: project.id,
        caption: a.file ? a.caption : item.title,
        description: attachments.length === 1 && !a.file ? item.note : '',
        organizedBy: by,
      });
    }
  }
  return names;
}

async function fileNote(pending) {
  setBusy(true);
  try {
    const projects = await db.getAll('projects');
    const attachments = await attachmentsOf(pending);
    if (!pending.text.trim() && !attachments.length) return await db.remove('notes', pending.id);
    const { items, by } = await sortText({ text: pending.text, attachments, createdAt: pending.createdAt, projects });
    const names = await saveItems({ note: pending, attachments, items, by, projects });
    toast(`Filed under ${[...names].join(', ')}${by === 'ai' ? ' ✨' : ''}`);
  } finally {
    setBusy(false);
    render();
  }
}

/** Notes, and board pictures that belong to no note, that were only filed by keywords. */
async function keywordFiled() {
  const allNotes = await db.getAll('notes');
  const attached = new Set(allNotes.flatMap(attachmentIds));
  return {
    notes: allNotes.filter((n) => n.organizedBy === 'keywords'),
    images: (await db.getAll('images')).filter((i) => i.organizedBy === 'keywords' && !attached.has(i.id)),
  };
}

// Re-sort notes that were filed by keywords (no key / offline at the time) with the chosen AI.
async function resortWithAI() {
  const { notes, images } = await keywordFiled();
  if (!notes.length && !images.length) return toast('Nothing to re-sort.');
  setBusy(true);
  let done = 0;
  try {
    const projects = await db.getAll('projects');
    const autoProjects = new Set();
    for (const n of notes) {
      const attachments = await attachmentsOf(n);
      const text = n.wordless ? '' : n.raw || n.text;
      const items = await organizeWithAI(await aiInput({ text, attachments, createdAt: n.createdAt, projects }));
      autoProjects.add(n.projectId);
      await saveItems({ note: { ...n, raw: text }, attachments, items, by: 'ai', projects });
      done++;
    }
    for (const img of images) {
      const items = await organizeWithAI(await aiInput({ text: '', attachments: [img], createdAt: img.createdAt, projects }));
      autoProjects.add(img.projectId);
      const project = await resolveProject(items[0], projects);
      await db.put('images', { ...img, projectId: project.id, caption: items[0].title, description: items[0].note, organizedBy: 'ai' });
      done++;
    }
    // Drop keyword "inbox" projects that are now empty.
    for (const id of autoProjects) {
      const [n, i] = await Promise.all([db.byProject('notes', id), db.byProject('images', id)]);
      if (!n.length && !i.length) await db.remove('projects', id);
    }
    toast(`Re-sorted ${done} item${done === 1 ? '' : 's'} ✨`);
  } catch (e) {
    toast(`Stopped after ${done}: ${e.message || e}`, 4000);
  } finally {
    setBusy(false);
    render();
  }
}

// Anything left pending (app closed mid-sort) gets filed on the next launch.
// A signed-in user's API key arrives from their account shortly after the app
// opens. Sorting waits for it, but not forever.
let boot = null;
let lastRefresh = null;
const settingsReady = () => Promise.race([Promise.resolve(boot).then(() => lastRefresh), new Promise((r) => setTimeout(r, 8000))]);

async function resumePending() {
  for (const n of await db.byProject('notes', PENDING)) filing = filing.then(() => fileNote(n));
}

let busyCount = 0;
function setBusy(on) {
  busyCount += on ? 1 : -1;
  document.body.classList.toggle('busy', busyCount > 0);
}

// ---------- voice ----------

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = { on: false, recognizer: null, finalText: '', interim: '', base: '' };

/** Why listening stopped, in plain words. The code at the end tells us more when someone sends a screenshot. */
function listenProblem(code) {
  const why =
    {
      'not-allowed': 'The microphone or speech recognition is blocked. Allow it in the iPhone Settings, under Apps › Safari › Microphone.',
      'service-not-allowed': 'The iPhone refused speech recognition. Check that Siri or Dictation is turned on in the iPhone Settings.',
      'language-not-supported': `Voice typing isn't available for ${languageName(localStorage.getItem('ic.lang') || '')}. Choose another spoken language in Account.`,
      network: "Speech recognition couldn't connect. Check your internet connection.",
      'audio-capture': "The microphone couldn't start. Another app or a call may be using it.",
    }[code] || 'Listening stopped. Close the app completely, open it again and retry.';
  return `${why} You can also use the 🎤 on the keyboard. (${code})`;
}

function startListening(textarea, onChange) {
  if (!SR) {
    textarea.focus();
    toast('Tap the 🎤 on your keyboard to dictate.', 3500);
    return false;
  }
  rec.on = true;
  rec.base = textarea.value ? textarea.value.trimEnd() + ' ' : '';
  rec.finalText = '';
  rec.interim = '';
  const session = (rec.session = {}); // a new recording replaces this one
  const active = () => rec.on && rec.session === session;
  let failures = 0; // in a row, without hearing anything
  let started = false; // the microphone is allowed and on
  const giveUp = (code) => {
    rec.on = false;
    toast(listenProblem(code), 9000);
    onChange(textarea.value, true);
  };
  const begin = () => {
    const r = new SR();
    r.lang = localStorage.getItem('ic.lang') || navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = true;
    let sessionFinal = '';
    let error = '';
    r.onresult = (e) => {
      if (rec.recognizer !== r) return;
      started = true;
      failures = 0;
      let interim = '';
      sessionFinal = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) sessionFinal += res[0].transcript;
        else interim += res[0].transcript;
      }
      rec.interim = sessionFinal + interim;
      onChange(rec.base + rec.finalText + rec.interim);
    };
    r.onstart = r.onaudiostart = () => (started = true);
    r.onerror = (e) => {
      if (e.error === 'no-speech') return; // just a pause
      error = e.error || 'unknown';
      if (active() && rec.recognizer === r && ['not-allowed', 'service-not-allowed', 'language-not-supported'].includes(error)) giveUp(error);
    };
    // iOS stops listening after a pause; keep going until the user taps stop.
    r.onend = () => {
      // Late news from an earlier recording must not start a second recognizer: they would cut each other off.
      if (rec.recognizer !== r) return;
      rec.ended = true;
      rec.finalText += rec.interim ? rec.interim + ' ' : '';
      rec.interim = '';
      if (!rec.on) rec.settled?.();
      if (!active()) return;
      if (error && ++failures >= 3) return giveUp(error);
      if (error) setTimeout(restart, 400);
      else restart();
    };
    rec.recognizer = r;
    rec.ended = false;
    r.start();
  };
  const restart = () => {
    if (!active()) return;
    try {
      begin();
    } catch (e) {
      giveUp(e.name || 'unknown');
    }
  };
  // Only when the microphone never came on: a quiet moment while it listens is fine.
  setTimeout(() => {
    if (active() && !started) toast("The microphone hasn't started. Close the app completely and open it again, or use the 🎤 on the keyboard.", 7000);
  }, 10000);
  if (rec.recognizer && !rec.ended) {
    // The last recording is still finishing. Its words are already in the note.
    const old = rec.recognizer;
    let going = false;
    const go = () => {
      if (going) return;
      going = true;
      rec.ended = true;
      restart();
    };
    old.onresult = null;
    old.onerror = null;
    old.onend = go;
    setTimeout(go, 1000);
    return true;
  }
  try {
    begin();
  } catch (e) {
    rec.on = false;
    toast(listenProblem(e.name || 'unknown'), 9000);
    return false;
  }
  return true;
}

function stopListening() {
  rec.on = false;
  // The last words can arrive a moment after stopping.
  rec.settling = new Promise((resolve) => {
    rec.settled = resolve;
    setTimeout(resolve, 600);
  });
  try {
    rec.recognizer?.stop();
  } catch {}
}

// ---------- views ----------

// Guests see "Log in" where the profile photo goes. Both open the Account screen,
// which also holds the settings. A copy without a server has nothing to log in to.
const accountLink = () => {
  const account = sync.getAccount();
  if (account || sync.isServerAvailable() === false) return h('a', { class: 'account-link', href: '#/account', 'aria-label': 'Account' }, avatar(account));
  return h('a', { class: 'account-link log-in', href: '#/account', onclick: () => localStorage.setItem('ic.authMode', 'signin') }, 'Log in');
};

function header(title, back, ...right) {
  return h('header', { class: 'top' }, h('a', { class: 'icon', href: back, 'aria-label': 'Back' }, icon('back')), h('h1', {}, title), h('div', { class: 'top-actions' }, ...right));
}

// ---------- where notes are saved (sign-up prompts for guests, and per-note labels) ----------

const usesCloud = () => sync.getAccount()?.storage === 'cloud';

// On the list only a note still waiting to upload says so; the rest is in the note's ••• menu.
function savedLabel(note) {
  const [text, title] = !usesCloud()
    ? ['On this device', 'Saved on this device only']
    : note._dirty || note.updatedAt == null
      ? ['Waiting to upload', 'Saved on this device, not in your account yet']
      : ['In your account', 'Saved to your account'];
  return h('span', { class: `saved-label ${text.startsWith('Waiting') ? 'waiting' : ''}`, 'data-note': note.id, title }, text);
}

function openAuth(mode) {
  overlay((close) =>
    h(
      'div',
      { class: 'viewer' },
      h('h3', {}, 'Keep your notes safe'),
      h('p', { class: 'muted small' }, 'A free account saves your notes and lets you use them on your other devices. Notes already on this device are added to your account.'),
      authForm({ mode, onDone: close })
    )
  );
}

// Guests are offered an account; nothing is shown once signed in. Until the server
// answers (or when there isn't one), don't offer a sign-up that can't work.
const canSignUp = () => !sync.getAccount() && sync.isServerAvailable() === true;

function guestCard() {
  return h(
    'section',
    { class: 'save-status', 'aria-label': 'Account', hidden: !!sync.getAccount() },
    h('span', { class: 'save-icon', 'aria-hidden': 'true' }, '📱'),
    h('div', { class: 'save-text' }, h('strong', {}, canSignUp() ? 'Not signed in' : 'Saved on this device'), h('span', { class: 'muted small' }, 'Notes are saved on this device only.')),
    canSignUp() &&
      h(
        'div',
        { class: 'save-actions' },
        h('button', { class: 'primary', onclick: () => openAuth('signup') }, 'Sign up free'),
        h('button', { class: 'secondary', onclick: () => openAuth('signin') }, 'Log in')
      )
  );
}

// Account's one line about syncing.
function syncLine() {
  const st = sync.syncState;
  const text = !navigator.onLine
    ? 'Offline. New notes will upload when you reconnect.'
    : st.error
      ? `Sync problem: ${st.error} Your notes are safe on this device and will retry.`
      : st.syncing && !st.lastSync
        ? 'Syncing…'
        : `Last synced ${ago(st.lastSync)}`;
  return h('span', { class: 'small muted sync-line' }, text);
}

// Updates the prompts and labels in place, so nothing the user is typing is disturbed.
let statusRun = 0;
async function refreshSaveStatus() {
  const mine = ++statusRun;
  const labels = [...app.querySelectorAll('.saved-label')];
  const notes = await Promise.all(labels.map((el) => db.get('notes', el.dataset.note)));
  const syncButton = app.querySelector('.sync-now');
  const upToDate = syncButton && (await sync.isUpToDate());
  if (mine !== statusRun) return;
  syncButton?.classList.toggle('synced', upToDate); // grey when there is nothing to do
  app.querySelector('.save-status')?.replaceWith(guestCard());
  app.querySelector('.sync-line')?.replaceWith(syncLine());
  labels.forEach((el, i) => notes[i] && el.replaceWith(savedLabel(notes[i])));
}

/** What ••• on a note offers. */
function noteMenu(note, projectsById) {
  const others = Object.values(projectsById)
    .filter((p) => p.id !== note.projectId)
    .sort((a, b) => a.name.localeCompare(b.name));
  overlay((close) => {
    const move = async (e) => {
      const id = e.target.value;
      if (!id) return;
      close();
      const latest = (await db.get('notes', note.id)) || note;
      await db.put('notes', { ...latest, projectId: id, organizedBy: 'manual' });
      for (const { board: _, ...i } of await attachmentsOf(latest)) await db.put('images', { ...i, projectId: id, organizedBy: 'manual' });
      await touchProject(id);
      toast(`Moved to ${projectsById[id].name}`);
      render({ keepScroll: true });
    };
    return h(
      'div',
      { class: 'note-menu' },
      h('h3', {}, note.title || note.text.slice(0, 60) || 'Thought'),
      h('p', { class: 'muted small' }, `${fmtTime(note.createdAt)} · `, savedLabel(note)),
      h(
        'section',
        { class: 'group' },
        !(wide.matches && desk.page === `note/${note.id}`) && actionRow('Edit', () => {
          close();
          location.hash = `#/note/${note.id}`;
        }),
        others.length > 0 &&
          h(
            'label',
            { class: 'group-row' },
            h('span', { class: 'row-name' }, 'Move to'),
            h('select', { class: 'move', 'aria-label': 'Move to project', onchange: move }, h('option', { value: '' }, 'Choose a project'), others.map((p) => h('option', { value: p.id }, `${categoryById(p.category).emoji} ${p.name}`)))
          ),
        actionRow('Delete', async () => {
          if (await askDeleteNote(note)) close();
        }, true)
      )
    );
  });
}

/** `dated`: the card says which day it's from; without it, the list has a heading for each day. */
function noteCard(note, projectsById, imagesById, { showProject = true, dated = false } = {}) {
  const attachments = attachmentIds(note).map((id) => imagesById[id]).filter(Boolean);
  const project = showProject && projectsById[note.projectId];
  const name = note.title || 'note';
  return h(
    'article',
    {
      class: `note kind-${note.kind || 'idea'}`,
      'data-id': note.id,
      onclick: (e) => {
        if (!e.target.closest('a, button, select') && !String(getSelection())) location.hash = `#/note/${note.id}`;
      },
    },
    h(
      'a',
      { class: 'note-open', href: `#/note/${note.id}`, 'aria-label': `Edit ${name}` },
      h('div', { class: 'note-meta' }, h('span', { class: 'kind' }, KIND_LABEL[note.kind] || KIND_LABEL.idea), ' · ', h('time', { datetime: new Date(note.createdAt).toISOString() }, (dated ? fmtTime : fmtClock)(note.createdAt))),
      note.title && h('h3', {}, note.title),
      note.text && h('p', { class: 'note-text' }, note.text)
    ),
    h('button', { class: 'icon note-more', type: 'button', 'aria-label': `More for ${name}`, 'aria-haspopup': 'dialog', onclick: () => noteMenu(note, projectsById) }, icon('more')),
    attachments.length ? h('div', { class: 'tiles' }, attachments.map((i) => tile(i))) : null,
    (project || note.tags?.length > 0) &&
      h(
        'div',
        { class: 'note-foot' },
        project && h('a', { class: 'chip', href: `#/project/${project.id}` }, icon('folder'), h('span', {}, project.name)),
        (note.tags || []).map((t) => h('span', { class: 'tag' }, `#${t}`))
      ),
    savedLabel(note)
  );
}

/** Notes, newest first, under a heading for each day. */
function byDay(notes, card) {
  const days = new Map();
  for (const n of notes) {
    const day = fmtDay(n.createdAt);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(n);
  }
  return [...days].map(([day, list]) => h('section', { class: 'day' }, h('h2', { class: 'day-title' }, day), h('div', { class: 'notes' }, list.map(card))));
}

// Redraws the attachments of the note being written, wherever the screen is now.
async function showDrafts(box = app.querySelector('.draft-tiles')) {
  if (!box) return;
  const noteId = box.dataset.note;
  const note = noteId && (await db.get('notes', noteId));
  const removed = (noteId && readEdits()[noteId]?.removed) || [];
  const added = (await db.byProject('images', noteId ? stagedFor(noteId) : DRAFT)).sort((a, b) => a.createdAt - b.createdAt);
  const drafts = [...(note ? await attachmentsOf(note) : []).filter((i) => !removed.includes(i.id)), ...added];
  box.replaceChildren(
    ...drafts.map((image) =>
      h(
        'div',
        { class: `draft-tile ${noteId && added.includes(image) ? 'added' : ''}` },
        tile(image, async () => {
          if (!image.drawing) return openImage(image);
          await editDrawing(image);
          showDrafts();
        }),
        h(
          'button',
          {
            class: 'icon remove',
            type: 'button',
            'aria-label': `Remove ${image.file ? 'file' : image.drawing ? 'drawing' : 'picture'}`,
            onclick: async () => {
              if (image.drawing && !(await ask('Remove this drawing?', 'Remove'))) return;
              if (noteId && !added.includes(image)) {
                // Part of the saved note: only gone once the edit is saved.
                const edit = readEdits()[noteId] || app.querySelector('.capture').readEdit();
                keepEdit(noteId, { ...edit, removed: [...(edit.removed || []), image.id] });
              } else await deleteImageOnly(image.id);
              showDrafts();
            },
          },
          '✕'
        )
      )
    )
  );
  updateSaveButton();
}

async function editDrawing(image) {
  const result = await openSketch({ drawing: image.drawing, draftKey: image.id });
  if (!result) return false;
  // Start from the latest copy: it may have been moved or synced meanwhile.
  const { drawing: _, ...latest } = (await db.get('images', image.id)) || image;
  await db.put('images', { ...latest, blob: result.blob, blobAt: Date.now(), ...(result.drawing ? { drawing: result.drawing } : {}) });
  clearSketchDraft(image.id);
  return true;
}

/** Opens a blank drawing pad and stores the result. */
async function newDrawing(projectId, draftKey, extra = {}) {
  const result = await openSketch({ draftKey });
  if (!result) return false;
  await db.put('images', { id: db.uid(), projectId, blob: result.blob, ...(result.drawing ? { drawing: result.drawing } : {}), createdAt: Date.now(), caption: '', ...extra });
  clearSketchDraft(draftKey);
  return true;
}

function plusMenu(projectId, sketchKey) {
  const wrap = h('div', { class: 'plus-wrap' });
  const plus = h('button', { class: 'plus', type: 'button', 'aria-label': 'Attach to this note', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => toggle() }, icon('plus'), h('span', { class: 'cam-label' }, 'Attach'));
  let menu = null;
  const outside = (e) => !wrap.contains(e.target) && toggle(false);
  const escape = (e) => {
    if (e.key !== 'Escape') return;
    toggle(false);
    plus.focus();
  };
  const toggle = (open = !menu) => {
    menu?.remove();
    menu = null;
    document.removeEventListener('pointerdown', outside);
    document.removeEventListener('keydown', escape);
    plus.setAttribute('aria-expanded', String(open));
    if (!open) return;
    const item = (image, label, action) =>
      h('button', { type: 'button', role: 'menuitem', onclick: () => {
        toggle(false);
        action();
      } }, icon(image), label);
    menu = h(
      'div',
      { class: 'plus-menu', role: 'menu' },
      item('camera', 'Take photo', async () => {
        // On a phone this opens the camera; on a computer, the file picker.
        await addFiles(await pickFiles({ accept: 'image/*', capture: 'environment', multiple: false }), projectId);
        showDrafts();
      }),
      item('file', 'Upload files', async () => {
        await addFiles(await pickFiles(), projectId);
        showDrafts();
      }),
      item('draw', 'Draw', async () => {
        if (await newDrawing(projectId, sketchKey)) showDrafts();
      })
    );
    wrap.append(menu);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
  };
  wrap.append(plus);
  return wrap;
}

// Save is offered once there is something (new) to save and the recording is over.
function updateSaveButton() {
  const screen = app.querySelector('.capture');
  if (!screen) return;
  const something = screen.querySelector('.draft').value.trim() || screen.querySelector('.draft-tile');
  const save = screen.querySelector('.save-note');
  const unchanged = !!screen.dataset.note && !screen.isChanged();
  if (!screen.classList.contains('page')) {
    save.hidden = rec.on || !something || unchanged;
    return;
  }
  // On a laptop the button stays in place, grey until it can be used, or says "Saved".
  save.disabled = rec.on || !something;
  save.hidden = unchanged;
  screen.querySelector('.saved-mark')?.toggleAttribute('hidden', !unchanged);
  screen.querySelector('.undo-edit')?.toggleAttribute('hidden', unchanged);
}

/** The way to all thoughts, bottom left. It pulses while one is being sorted. */
async function notesButton() {
  const notes = await db.getAll('notes');
  const latest = notes.reduce((a, b) => (a && a.createdAt >= b.createdAt ? a : b), null);
  return h('a', { class: `notes-link ${notes.some((n) => n.projectId === PENDING) ? 'sorting' : ''}`, href: '#/notes', 'data-latest': latest?.id || '' }, icon('notes'), h('span', { class: 'cam-label' }, 'Thoughts'));
}

// Keeps the open capture screen current without touching what's being written or said.
async function refreshCapture() {
  const [fresh] = await Promise.all([notesButton(), showDrafts(), refreshSaveStatus()]);
  const old = app.querySelector('.notes-link');
  if (!old) return;
  if (fresh.dataset.latest !== old.dataset.latest) fresh.classList.add('pop');
  old.replaceWith(fresh);
}

// The iPhone keyboard covers the page instead of shrinking it, so fit the
// screen into what is left and keep the controls above the keyboard.
function fitCapture() {
  const screen = app.querySelector('.capture');
  const view = window.visualViewport;
  if (!screen || !view || wide.matches) return;
  const typing = document.activeElement?.matches('.draft, .draft-title') && window.innerHeight - view.height > 120;
  screen.classList.toggle('typing', typing);
  screen.style.height = typing ? `${view.height}px` : '';
  screen.style.transform = typing ? `translateY(${view.offsetTop}px)` : '';
}

let saving = false; // a double tap must not save twice

const autoTitle = (text) => organizeOffline({ text, projects: [] })[0].title;

// The app's name as artwork. CSS shows the one that suits the theme.
const wordmark = () => ['wordmark', 'wordmark-dark'].map((name) => h('img', { class: name, src: `icons/${name}.png`, alt: 'Train of Thought', width: '720', height: '139', decoding: 'sync' }));

/** The new thought screen. With a note, the same screen edits it. */
async function captureView(note) {
  const id = note?.id;
  const kept = id && readEdits()[id];
  // A title made from the note's first words isn't shown as one; it follows the text.
  const ownTitle = note && note.title && !(note.wordless && note.organizedBy === 'keywords') && note.title !== autoTitle(note.text) ? note.title : '';
  const base = { title: ownTitle, text: note?.text || '' };

  const keep = () => {
    fit();
    if (!id) localStorage.setItem('ic.draft', textarea.value);
    else keepEdit(id, readEdit());
    updateSaveButton();
  };
  // On a laptop the text and title grow with what's in them (see .grows in styles.css),
  // and a title that follows the text is shown as the title's placeholder.
  const fit = () => {
    if (!wide.matches) return;
    if (title) {
      title.placeholder = (textarea.value.trim() && autoTitle(textarea.value)) || 'Title';
      title.parentElement?.setAttribute('data-text', title.value || title.placeholder);
    }
    textarea.parentElement?.setAttribute('data-text', textarea.value);
  };
  const textarea = h('textarea', {
    class: 'draft',
    'aria-label': 'Note',
    placeholder: id ? 'Write or speak freely.' : ' ', // a new note shows `prompt` instead
    value: id ? (kept || base).text : localStorage.getItem('ic.draft') || '',
    oninput: () => {
      if (!rec.on && rec.recognizer) rec.recognizer.onresult = null; // late words must not undo typing
      keep();
    },
    onfocus: fitCapture,
    onblur: fitCapture,
  });
  const invite = h('p', {}, 'Write or speak freely.');
  const prompt = !id && h('div', { class: 'prompt' }, h('h1', {}, 'What’s on your mind?'), invite); // hidden by CSS once there is text
  const title = id && h(wide.matches ? 'textarea' : 'input', { ...(wide.matches ? { rows: 1 } : { type: 'text' }), class: 'draft-title', 'aria-label': 'Title', placeholder: 'Title', value: (kept || base).title, oninput: keep, onfocus: fitCapture, onblur: fitCapture });
  let screen;
  const readEdit = () => ({ title: title.value, text: textarea.value, removed: readEdits()[id]?.removed || [] });
  const isChanged = () => {
    const now = readEdit();
    return now.title.trim() !== base.title || now.text.trim() !== base.text.trim() || now.removed.length > 0 || !!screen.querySelector('.draft-tile.added');
  };
  const draftTiles = h('div', { class: 'tiles draft-tiles', 'data-note': id });
  const micLabel = h('span', { class: 'cam-label' }, 'Record');
  const mic = h('button', { class: 'shutter', type: 'button', 'aria-label': 'Record' }, h('span', { class: 'shutter-disc' }, icon('mic')), micLabel);
  const timer = h('span', { class: 'rec-time', role: 'timer', hidden: true });
  const hint = h('span', { class: 'rec-hint', role: 'status' });

  const save = async () => {
    if (saving) return;
    saving = true;
    let filed;
    try {
      await rec.settling;
      if (rec.recognizer) rec.recognizer.onresult = null;
      const text = textarea.value.trim();
      if (id) {
        await saveEdit(id, title.value.trim().replace(/\s*\n\s*/g, ' '), text);
        if (wide.matches) {
          desk.redraw = true;
          await render();
        } else location.hash = editBack;
        return;
      }
      const attachments = (await db.byProject('images', DRAFT)).sort((a, b) => a.createdAt - b.createdAt);
      if (!text && !attachments.length) return toast('Nothing to save yet.');
      textarea.value = '';
      fit();
      localStorage.removeItem('ic.draft');
      draftTiles.replaceChildren();
      updateSaveButton();
      toast(hasKey() ? 'Saved — sorting it out…' : 'Saved');
      filed = capture(text, attachments);
    } catch (e) {
      toast(`Couldn't save: ${e.message || e}`, 4000);
    } finally {
      saving = false;
    }
    await filed;
  };

  let ticking;
  const setListeningUI = (on) => {
    screen.classList.toggle('recording', on);
    mic.classList.toggle('on', on);
    mic.setAttribute('aria-label', on ? 'Stop recording' : 'Record');
    micLabel.textContent = on ? 'Stop' : 'Record';
    invite.textContent = on ? 'Listening…' : 'Write or speak freely.';
    hint.textContent = on ? (wide.matches ? 'Listening…' : 'Listening… tap ■ to stop') : '';
    timer.hidden = !on;
    clearInterval(ticking);
    updateSaveButton();
    if (!on) return;
    const start = Date.now();
    const tick = () => {
      if (!rec.on) return clearInterval(ticking);
      const s = Math.floor((Date.now() - start) / 1000);
      timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    tick();
    ticking = setInterval(tick, 1000);
  };

  // Stopping doesn't save: there may be more to say, type or attach.
  mic.addEventListener('click', () => {
    if (rec.on) {
      stopListening();
      setListeningUI(false);
    } else if (startListening(textarea, (t, stopped) => {
      textarea.value = t;
      textarea.scrollTop = textarea.scrollHeight;
      keep();
      if (stopped) setListeningUI(false);
    })) {
      document.activeElement?.blur(); // puts the keyboard away
      setListeningUI(true);
      navigator.vibrate?.(20);
    }
  });

  const leave = async (e) => {
    e.preventDefault();
    if (rec.on) return;
    if (isChanged() && !(await ask('Discard your changes to this note?', 'Discard'))) return;
    await discardEdit(id);
    location.hash = editBack;
  };
  const remove = async () => {
    const latest = (await db.get('notes', id)) || note;
    if (await askDeleteNote(latest)) location.hash = editBack;
  };
  const project = id && (await db.get('projects', note.projectId));
  if (wide.matches) return pageLayout();
  const thumb = await notesButton();

  screen = h(
    'main',
    { class: 'capture', 'data-note': id || '' },
    h(
      'div',
      { class: 'cam-top' },
      h(
        'div',
        { class: 'cam-brand' },
        id ? h('button', { class: 'cam-back', type: 'button', 'aria-label': 'Back to thoughts', onclick: leave }, icon('back'), wordmark()) : wordmark()
      ),
      timer,
      accountLink()
    ),
    h(
      'section',
      { class: 'canvas', 'aria-label': id ? 'Edit note' : 'New note' },
      project && h('p', { class: 'in-project' }, h('span', { class: 'chip' }, `${categoryById(project.category).emoji} ${project.name}`)),
      title,
      h('div', { class: 'draft-box' }, textarea, prompt),
      draftTiles,
      h(
        'div',
        { class: 'cam-strip' },
        hint,
        h('button', { class: 'save-note', type: 'button', hidden: true, onclick: save }, 'Save note'),
        id && h('button', { class: 'icon danger', type: 'button', 'aria-label': 'Delete note', onclick: remove }, icon('trash'))
      )
    ),
    h('div', { class: 'cam-bar' }, thumb, mic, plusMenu(id ? stagedFor(id) : DRAFT, id ? `edit:${id}` : 'capture'))
  );
  Object.assign(screen, { readEdit, isChanged });
  return screen;

  // The same pieces, arranged as the page on the right of a laptop screen.
  function pageLayout() {
    const stop = () => {
      if (!rec.on) return;
      stopListening();
      setListeningUI(false);
    };
    const undo = async () => {
      stop();
      if (isChanged() && !(await ask('Discard your changes to this note?', 'Discard'))) return;
      await discardEdit(id);
      desk.redraw = true;
      render();
    };
    // Leaves the new thought for the one that was open before, or else the newest.
    const cancel = async () => {
      stop();
      const staged = await db.byProject('images', DRAFT);
      if ((textarea.value.trim() || staged.length) && !(await ask('Discard this thought?', 'Discard'))) return;
      await rec.settling;
      if (rec.recognizer) rec.recognizer.onresult = null;
      textarea.value = '';
      fit();
      localStorage.removeItem('ic.draft');
      clearSketchDraft('capture');
      for (const i of staged) await deleteImageOnly(i.id);
      await showDrafts();
      const notes = (await db.getAll('notes')).filter((n) => n.projectId !== PENDING).sort((a, b) => b.createdAt - a.createdAt);
      const next = notes.find((n) => n.id === desk.lastNote) || notes[0];
      if (next) location.hash = `#/note/${next.id}`;
    };
    const more = async () => noteMenu((await db.get('notes', id)) || note, Object.fromEntries((await db.getAll('projects')).map((p) => [p.id, p])));
    const meta = (n, p) =>
      h('p', { class: `page-meta kind-${n.kind || 'idea'}` }, h('span', { class: 'dot' }), h('span', {}, `${KIND_LABEL[n.kind] || KIND_LABEL.idea} · ${fmtTime(n.createdAt)}`), p && h('a', { class: 'chip', href: `#/project/${p.id}` }, icon('folder'), h('span', {}, p.name)));
    const tags = (n) => h('div', { class: 'page-tags' }, (n.tags || []).map((t) => h('span', {}, `#${t}`)));
    if (title) {
      title.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        textarea.focus();
      });
    }
    const canvas = h(
      'section',
      { class: 'canvas', 'aria-label': id ? 'Edit note' : 'New note', onclick: (e) => e.target === canvas && textarea.focus() },
      title && h('div', { class: 'grows title-box' }, title),
      id && meta(note, project),
      h('div', { class: 'grows draft-box' }, textarea, prompt),
      draftTiles,
      id && tags(note)
    );
    const screen_ = h(
      'main',
      { class: 'capture page', 'data-note': id || '' },
      h('div', { class: 'page-top' }, id ? h('button', { class: 'icon', type: 'button', 'aria-label': 'More for this note', 'aria-haspopup': 'dialog', onclick: more }, icon('more')) : h('button', { class: 'page-cancel', type: 'button', onclick: cancel }, 'Cancel')),
      canvas,
      h(
        'div',
        { class: 'page-bar' },
        mic,
        plusMenu(id ? stagedFor(id) : DRAFT, id ? `edit:${id}` : 'capture'),
        timer,
        hint,
        h('span', { class: 'page-space' }),
        id && h('button', { class: 'undo-edit', type: 'button', hidden: true, onclick: undo }, 'Cancel'),
        id && h('span', { class: 'saved-mark' }, icon('check'), 'Saved'),
        h('button', { class: 'save-note', type: 'button', disabled: true, hidden: !!id, onclick: save }, 'Save thought')
      )
    );
    screen = screen_;
    fit();
    // What another screen or device may have changed since this page was drawn.
    const shape = (n) => JSON.stringify([n.title || '', n.text, attachmentIds(n)]);
    const isOutdated = (n) => shape(n) !== shape(note);
    const refresh = (n, p) => {
      canvas.querySelector('.page-meta').replaceWith(meta(n, p));
      canvas.querySelector('.page-tags').replaceWith(tags(n));
    };
    return Object.assign(screen, { readEdit, isChanged, isOutdated, refresh });
  }
}

let editBack = '#/notes'; // the list the note was opened from

async function saveEdit(id, title, text) {
  const added = (await db.byProject('images', stagedFor(id))).sort((a, b) => a.createdAt - b.createdAt);
  const note = await db.get('notes', id);
  if (!note) {
    // Deleted on another device meanwhile: keep the words as a new note.
    keepEdit(id, null);
    toast('Saved as a new note');
    capture([title, text].filter(Boolean).join('\n'), added);
    return;
  }
  const removed = readEdits()[id]?.removed || [];
  const { imageId: _, wordless: __, ...rest } = note;
  const imageIds = [...attachmentIds(note).filter((x) => !removed.includes(x)), ...added.map((i) => i.id)];
  const newTitle = title || (text && note.title ? autoTitle(text) : note.title);
  await db.put('notes', {
    ...rest,
    title: newTitle,
    text,
    // Notes waiting to be sorted again with AI are sorted from `raw`.
    ...(note.organizedBy === 'keywords' ? { raw: text } : {}),
    imageIds,
    ...(!text && imageIds.length ? { wordless: true } : {}),
  });
  for (const i of added) await db.put('images', { ...i, projectId: note.projectId, caption: i.file ? i.caption : newTitle, organizedBy: note.organizedBy });
  for (const x of removed) await deleteImageOnly(x);
  await discardEdit(id);
  await touchProject(note.projectId);
  toast('Saved');
}

// The Thoughts screen: every note, newest first, or grouped into projects.
const notesTabs = (tab) =>
  h(
    'div',
    { class: 'tabs', role: 'tablist' },
    [['notes', 'All thoughts'], ['projects', 'By project']].map(([id, label]) => h('a', { class: `tab ${id === tab ? 'active' : ''}`, href: `#/${id}`, role: 'tab', 'aria-selected': String(id === tab) }, label))
  );

// The search field sits below the tabs; matches replace what's under it.
const search = { q: '' };

function searchable(header, above, ...list) {
  const results = h('div', { class: 'notes search-results' });
  const normal = h('div', {}, ...list);
  const run = searchInto(results);
  const update = () => {
    const active = !!search.q.trim();
    clear.hidden = !search.q;
    normal.hidden = active;
    results.hidden = !active;
    view.ready = run(active ? search.q : '');
  };
  const set = (q) => {
    search.q = input.value = q;
    update();
  };
  const input = h('input', {
    type: 'search',
    'aria-label': 'Search thoughts',
    placeholder: wide.matches ? 'Search thoughts…' : 'Search',
    enterkeyhint: 'search',
    value: search.q,
    oninput: () => set(input.value),
    onkeydown: (e) => {
      if (e.key === 'Escape') set('');
      if (e.key === 'Enter') input.blur(); // puts the keyboard away
    },
  });
  const clear = h('button', { class: 'icon', type: 'button', 'aria-label': 'Clear search', onclick: () => {
    set('');
    input.blur();
  } }, '✕');
  const box = h('label', { class: 'search-box' }, icon('search'), input, clear);
  const view = h('main', { class: 'view' }, header, ...above, box, normal, results);
  update();
  return view;
}

// One wagon for each of the three latest notes.
const noteTrain = (notes) => train([...notes].sort((a, b) => b.createdAt - a.createdAt).slice(0, 3).map((n) => n.kind));

let notesShown = 50;
const KIND_LISTS = { journal: 'Journal', reference: 'References' }; // in the laptop's sidebar

/** Every note, or only those of one kind. */
async function notesView(kind) {
  const { projects, notes, images } = await loadAll();
  const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
  const imagesById = Object.fromEntries(images.map((i) => [i.id, i]));
  const pendingCount = notes.filter((n) => n.projectId === PENDING).length;
  const all = notes.filter((n) => n.projectId !== PENDING && (!kind || n.kind === kind)).sort((a, b) => b.createdAt - a.createdAt);
  return searchable(
    kind ? header(KIND_LISTS[kind], '#/notes') : header('Thoughts', '#/', !wide.matches && accountLink()),
    [noteTrain(notes), !wide.matches && !kind && notesTabs('notes')],
    guestCard(),
    settings.loaded() && !hasKey() && h('a', { class: 'banner', href: '#/account' }, aiNeedsLogin() ? 'Notes are filed by keywords for now. Log in to sort them with AI.' : 'Notes are filed by keywords for now. Connect Claude, ChatGPT or Gemini in Account to sort them with AI.'),
    pendingCount ? h('p', { class: 'muted center' }, `Sorting ${pendingCount} note${pendingCount > 1 ? 's' : ''}…`) : null,
    all.length ? h('div', {}, byDay(all.slice(0, notesShown), (n) => noteCard(n, byId, imagesById))) : h('p', { class: 'muted center empty' }, kind ? 'Nothing here yet. Thoughts are added here as they are sorted.' : 'Your thoughts will show up here, with the time you said them.'),
    all.length > notesShown &&
      h('p', { class: 'center' }, h('button', { class: 'link', onclick: () => {
        notesShown += 50;
        render({ keepScroll: true });
      } }, `Show more (${all.length - notesShown} older)`))
  );
}

async function projectsView() {
  const { projects, notes, images } = await loadAll();
  const counts = {};
  for (const n of notes) counts[n.projectId] = (counts[n.projectId] || 0) + 1;
  const imgCounts = {};
  const pictures = {};
  for (const i of images.sort((a, b) => b.createdAt - a.createdAt)) {
    imgCounts[i.projectId] = (imgCounts[i.projectId] || 0) + 1;
    if (!i.file) (pictures[i.projectId] ||= []).push(i);
  }

  const groups = {};
  for (const c of CATEGORIES) (groups[c.group] ||= []).push(c);

  const sections = Object.entries(groups).map(([group, cats]) => {
    const blocks = cats
      .map((c) => {
        const list = projects.filter((p) => p.category === c.id).sort((a, b) => b.updatedAt - a.updatedAt);
        if (!list.length) return null;
        return h(
          'div',
          { class: 'cat' },
          h('h3', { class: 'cat-title' }, `${c.emoji} ${c.label}`),
          list.map((p) =>
            h(
              'a',
              { class: 'project-card', href: `#/project/${p.id}` },
              h('div', { class: 'pc-name' }, p.name),
              p.summary && h('div', { class: 'pc-summary' }, p.summary),
              pictures[p.id] && h('div', { class: 'pc-pictures' }, pictures[p.id].slice(0, 4).map((i) => h('span', { class: 'tile' }, picture(i)))),
              h(
                'div',
                { class: 'pc-meta' },
                `${counts[p.id] || 0} note${counts[p.id] === 1 ? '' : 's'}`,
                imgCounts[p.id] ? ` · ${imgCounts[p.id]} attachment${imgCounts[p.id] === 1 ? '' : 's'}` : '',
                ` · ${fmtTime(p.updatedAt)}`
              )
            )
          )
        );
      })
      .filter(Boolean);
    return h('section', {}, h('h2', { class: 'section-title' }, group), blocks.length ? blocks : h('p', { class: 'muted' }, 'Nothing here yet.'));
  });

  return searchable(
    header(
      wide.matches ? 'Projects' : 'Thoughts',
      '#/',
      h(
        'button',
        {
          class: 'icon',
          'aria-label': 'New project',
          onclick: async () => {
            const name = prompt('Project name');
            if (!name?.trim()) return;
            const p = { id: db.uid(), name: name.trim(), category: 'other-project', summary: '', createdAt: Date.now(), updatedAt: Date.now() };
            await db.put('projects', p);
            location.hash = `#/project/${p.id}`;
          },
        },
        icon('plus')
      ),
      !wide.matches && accountLink()
    ),
    [noteTrain(notes), !wide.matches && notesTabs('projects')],
    projects.length ? sections : h('p', { class: 'muted center empty' }, 'Projects appear here as you talk. Try: “For the living room, a sage green accent wall with a walnut shelf.”')
  );
}

async function projectView(id, tab = 'notes') {
  const project = await db.get('projects', id);
  if (!project) return h('main', { class: 'view' }, header('Not found', '#/projects'), h('p', {}, h('a', { href: '#/projects' }, 'Back to projects')));
  const [notes, allImages, allProjects] = await Promise.all([db.byProject('notes', id), db.getAll('images'), db.getAll('projects')]);
  const images = allImages.filter((i) => i.projectId === id);
  const byId = Object.fromEntries(allProjects.map((p) => [p.id, p]));
  const imagesById = Object.fromEntries(allImages.map((i) => [i.id, i]));
  const boardNotes = notes.filter((n) => !(n.wordless && attachmentIds(n).some((x) => imagesById[x]?.projectId === id))); // their pictures are already on the board
  const cat = categoryById(project.category);

  const catSelect = h(
    'select',
    {
      class: 'cat-select',
      'aria-label': 'Category',
      onchange: async (e) => {
        await db.put('projects', { ...project, category: e.target.value, updatedAt: Date.now() });
        render();
      },
    },
    CATEGORIES.map((c) => h('option', { value: c.id, selected: c.id === project.category }, `${c.emoji} ${c.label}`))
  );

  const tabs = h(
    'div',
    { class: 'tabs', role: 'tablist' },
    ['notes', 'board'].map((t) =>
      h('a', { class: `tab ${t === tab ? 'active' : ''}`, href: `#/project/${id}/${t}`, role: 'tab' }, t === 'notes' ? `Notes (${notes.length})` : `Board (${boardNotes.length + images.length})`)
    )
  );

  const addNote = async () => {
    const text = prompt('Add a note to this project');
    if (!text?.trim()) return;
    await db.put('notes', { id: db.uid(), projectId: id, title: '', text: text.trim(), raw: text.trim(), kind: 'idea', tags: [], createdAt: Date.now(), organizedBy: 'manual' });
    await touchProject(id);
    render();
  };

  const showBoard = async (message) => {
    await touchProject(id);
    toast(message);
    location.hash = `#/project/${id}/board`;
    render();
  };
  const uploadFiles = async () => {
    const n = await addFiles(await pickFiles(), id, { organizedBy: 'manual' });
    if (n) await showBoard(`Added ${n} file${n > 1 ? 's' : ''} to the board`);
  };
  const addDrawing = async () => {
    if (await newDrawing(id, `project:${id}`, { organizedBy: 'manual' })) await showBoard('Drawing added to the board');
  };

  // On a laptop the board opens on the right, and the notes stay in the list.
  const board = tab === 'board' && boardView(project, boardNotes, images);
  const body =
    board && !wide.matches
      ? board
      : h(
          'div',
          {},
          notes.length
            ? byDay(notes.sort((a, b) => b.createdAt - a.createdAt), (n) => noteCard(n, byId, imagesById, { showProject: false }))
            : h('p', { class: 'muted center empty' }, 'No notes yet.')
        );

  const view = h(
    'main',
    { class: `view project ${tab === 'board' ? 'wide' : ''}` },
    h(
      'header',
      { class: 'top' },
      h('a', { class: 'icon', href: '#/projects', 'aria-label': 'Back' }, icon('back')),
      h(
        'h1',
        {
          class: 'editable',
          title: 'Tap to rename',
          onclick: async () => {
            const name = prompt('Rename project', project.name);
            if (!name?.trim()) return;
            await db.put('projects', { ...project, name: name.trim() });
            render();
          },
        },
        `${cat.emoji} ${project.name}`
      ),
      h(
        'div',
        { class: 'top-actions' },
        h(
          'button',
          {
            class: 'icon danger',
            'aria-label': 'Delete project',
            onclick: async () => {
              if (!(await ask(`Delete “${project.name}”?`, 'Delete', { detail: `Its ${notes.length} note${notes.length === 1 ? '' : 's'} and ${images.length} attachment${images.length === 1 ? '' : 's'} are deleted too.` }))) return;
              await deleteProject(id);
              toast('Project deleted');
              location.hash = '#/projects';
            },
          },
          icon('trash')
        )
      )
    ),
    h('div', { class: 'project-head' }, catSelect, project.summary && h('p', { class: 'summary' }, project.summary)),
    h('div', { class: 'row project-actions' }, h('button', { class: 'secondary', onclick: addNote }, icon('plus'), 'Note'), h('button', { class: 'secondary', onclick: uploadFiles }, icon('file'), 'Files'), h('button', { class: 'secondary', onclick: addDrawing }, icon('draw'), 'Draw')),
    tabs,
    body
  );
  return Object.assign(view, { board: wide.matches && board && h('main', { class: 'view board-page' }, h('h1', {}, project.name), board) });
}

// ---------- whiteboard ----------

const CARD_W = 160;
const GAP = 16;

function boardView(project, notes, images) {
  const items = [
    ...images.map((i) => ({ type: 'image', rec: i })),
    ...notes.map((n) => ({ type: 'note', rec: n })),
  ].sort((a, b) => a.rec.createdAt - b.rec.createdAt);

  // Auto-place anything that hasn't been dragged yet in a grid below the placed ones.
  const placed = items.filter((it) => it.rec.board);
  let y0 = placed.reduce((m, it) => Math.max(m, it.rec.board.y + 220), GAP);
  let col = 0;
  const cols = Math.max(2, Math.floor((Math.min(wide.matches ? window.innerWidth * 0.55 - 90 : window.innerWidth, 900) - GAP) / (CARD_W + GAP)));
  for (const it of items) {
    if (it.rec.board) continue;
    it.pos = { x: GAP + col * (CARD_W + GAP), y: y0 };
    col++;
    if (col >= cols) {
      col = 0;
      y0 += 220;
    }
  }

  const height = Math.max(900, ...items.map((it) => (it.rec.board || it.pos).y + 400));
  const canvas = h('div', { class: 'board-canvas', style: { height: `${height}px` } });
  const board = h('div', { class: 'board' }, canvas);

  for (const it of items) {
    const pos = it.rec.board || it.pos;
    const store = it.type === 'image' ? 'images' : 'notes';
    const card =
      it.type === 'image'
        ? h('div', { class: 'card card-image' }, it.rec.file ? h('div', { class: 'card-file' }, '📄') : picture(it.rec, { alt: imgLabel(it.rec), draggable: false }), (it.rec.caption || it.rec.file) && h('div', { class: 'card-caption' }, imgLabel(it.rec)))
        : h('div', { class: `card card-note kind-${it.rec.kind || 'idea'}` }, it.rec.title && h('strong', {}, it.rec.title), h('div', { class: 'card-text' }, it.rec.text));
    card.style.left = `${pos.x}px`;
    card.style.top = `${pos.y}px`;
    card.append(h('time', { class: 'card-time' }, fmtTime(it.rec.createdAt)));
    makeDraggable(card, async (x, y) => {
      it.rec.board = { x, y };
      await db.put(store, it.rec);
    }, () => (it.type === 'image' ? openImage(it.rec) : (location.hash = `#/note/${it.rec.id}`)));
    canvas.append(card);
  }

  if (!items.length) canvas.append(h('p', { class: 'muted center empty' }, 'Add notes, files or drawings and arrange them here.'));

  return h(
    'div',
    {},
    h(
      'div',
      { class: 'row board-tools' },
      h('span', { class: 'muted small' }, 'Drag cards to arrange · tap to open'),
      h(
        'button',
        {
          class: 'link',
          onclick: async () => {
            for (const it of items) {
              delete it.rec.board;
              await db.put(it.type === 'image' ? 'images' : 'notes', it.rec);
            }
            render();
          },
        },
        'Tidy up'
      )
    ),
    board
  );
}

function makeDraggable(el, onDrop, onTap) {
  let start = null;
  el.addEventListener('pointerdown', (e) => {
    start = { px: e.clientX, py: e.clientY, x: el.offsetLeft, y: el.offsetTop, moved: false, id: e.pointerId };
    el.setPointerCapture(e.pointerId);
    el.classList.add('lifted');
  });
  el.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.px;
    const dy = e.clientY - start.py;
    if (!start.moved && Math.hypot(dx, dy) < 6) return;
    start.moved = true;
    el.style.left = `${Math.max(0, start.x + dx)}px`;
    el.style.top = `${Math.max(0, start.y + dy)}px`;
  });
  const end = (e) => {
    if (!start || e.pointerId !== start.id) return;
    el.classList.remove('lifted');
    const s = start;
    start = null;
    if (s.moved) onDrop(el.offsetLeft, el.offsetTop);
    else if (e.type === 'pointerup') onTap();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

function overlay(content) {
  const close = () => wrap.remove();
  const wrap = h('div', { class: 'overlay', onclick: (e) => e.target === wrap && close() }, h('div', { class: 'sheet' }, h('button', { class: 'icon close', 'aria-label': 'Close', onclick: close }, '✕'), content(close)));
  document.body.append(wrap);
}

function openImage(image) {
  overlay((close) =>
    h(
      'div',
      { class: 'viewer' },
      image.file
        ? h('div', { class: 'viewer-file' }, h('span', { class: 'tile-icon' }, '📄'), h('strong', {}, image.file.name), h('span', { class: 'muted small' }, fmtSize(image.file.size)))
        : picture(image, { alt: imgLabel(image) }),
      h('time', { class: 'muted small' }, fmtTime(image.createdAt)),
      image.caption && h('h3', {}, image.caption),
      image.description && h('p', {}, image.description),
      h(
        'div',
        { class: 'row' },
        image.file && image.blob && h('button', { class: 'primary', onclick: () => openFile(image) }, 'Open or save'),
        image.drawing &&
          h(
            'button',
            {
              class: 'primary',
              onclick: async () => {
                close();
                if (!(await editDrawing(image))) return;
                toast('Drawing saved');
                render();
              },
            },
            'Edit drawing'
          ),
        h(
          'button',
          {
            class: 'secondary',
            onclick: async () => {
              const caption = prompt('Caption', image.caption || '');
              if (caption == null) return;
              await db.put('images', { ...image, caption });
              close();
              render();
            },
          },
          'Edit caption'
        ),
        h(
          'button',
          {
            class: 'danger-btn',
            onclick: async () => {
              if (!(await ask(image.file ? 'Delete this file?' : 'Delete this picture?', 'Delete'))) return;
              await deleteImage(image.id);
              close();
              toast('Deleted');
              render();
            },
          },
          'Delete'
        )
      )
    )
  );
}

// Returns a function that searches everything and shows the matches in `results`.
function searchInto(results) {
  let runId = 0;

  // Reads fresh data on every search, so notes synced from other devices show up.
  return async (q) => {
    const mine = ++runId;
    if (!q.trim()) return results.replaceChildren();
    const { projects, notes, images } = await loadAll();
    if (mine !== runId) return;
    const byId = Object.fromEntries(projects.map((p) => [p.id, p]));
    const imagesById = Object.fromEntries(images.map((i) => [i.id, i]));
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    results.replaceChildren();
    const match = (s) => terms.every((t) => s.toLowerCase().includes(t));
    const ps = projects.filter((p) => match(`${p.name} ${p.summary} ${categoryById(p.category).label}`));
    const ns = notes
      .filter((n) => n.projectId !== PENDING && match(`${n.title || ''} ${n.text} ${(n.tags || []).join(' ')} ${byId[n.projectId]?.name || ''}`))
      .sort((a, b) => b.createdAt - a.createdAt);
    const is = images.filter((i) => !sync.isLocalOnly(i) && match(`${imgLabel(i)} ${i.description || ''} ${(i.drawing?.items || []).map((d) => d.text || '').join(' ')}`));
    if (!ps.length && !ns.length && !is.length) return results.append(h('p', { class: 'muted center' }, 'No matches.'));
    if (ps.length)
      results.append(
        h('h2', { class: 'section-title' }, 'Projects'),
        ...ps.map((p) => h('a', { class: 'project-card', href: `#/project/${p.id}` }, h('div', { class: 'pc-name' }, `${categoryById(p.category).emoji} ${p.name}`), p.summary && h('div', { class: 'pc-summary' }, p.summary)))
      );
    if (is.length)
      results.append(
        h('h2', { class: 'section-title' }, 'Pictures, drawings and files'),
        h('div', { class: 'tiles' }, is.map((i) => tile(i)))
      );
    if (ns.length) results.append(h('h2', { class: 'section-title' }, `Thoughts (${ns.length})`), ...ns.map((n) => noteCard(n, byId, imagesById, { dated: true })));
  };
}

// ---------- settings (shown on the Account screen) ----------

const cachedModels = (p) => {
  if (PROVIDERS[p].models) return PROVIDERS[p].models;
  try {
    return JSON.parse(localStorage.getItem(`ic.models.${p}`)) || [];
  } catch {
    return [];
  }
};

// Pick the AI provider, its key and its model.
// [code for speech recognition, name in its own language, name in English]
const LANGUAGES = [
  ['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-AU', 'English (Australia)'], ['en-CA', 'English (Canada)'], ['en-IN', 'English (India)'],
  ['zh-CN', '普通话（简体）', 'Mandarin, Simplified'], ['zh-TW', '國語（繁體）', 'Mandarin, Traditional'], ['zh-HK', '廣東話', 'Cantonese'],
  ['ar-SA', 'العربية', 'Arabic'], ['ca-ES', 'Català', 'Catalan'], ['cs-CZ', 'Čeština', 'Czech'], ['da-DK', 'Dansk', 'Danish'], ['nl-NL', 'Nederlands', 'Dutch'],
  ['fi-FI', 'Suomi', 'Finnish'], ['fr-FR', 'Français', 'French'], ['fr-CA', 'Français (Canada)', 'French, Canada'], ['de-DE', 'Deutsch', 'German'],
  ['el-GR', 'Ελληνικά', 'Greek'], ['he-IL', 'עברית', 'Hebrew'], ['hi-IN', 'हिन्दी', 'Hindi'], ['hu-HU', 'Magyar', 'Hungarian'], ['id-ID', 'Bahasa Indonesia', 'Indonesian'],
  ['it-IT', 'Italiano', 'Italian'], ['ja-JP', '日本語', 'Japanese'], ['ko-KR', '한국어', 'Korean'], ['ms-MY', 'Bahasa Melayu', 'Malay'], ['nb-NO', 'Norsk', 'Norwegian'],
  ['pl-PL', 'Polski', 'Polish'], ['pt-BR', 'Português (Brasil)', 'Portuguese, Brazil'], ['pt-PT', 'Português (Portugal)', 'Portuguese, Portugal'], ['ro-RO', 'Română', 'Romanian'],
  ['ru-RU', 'Русский', 'Russian'], ['es-ES', 'Español (España)', 'Spanish, Spain'], ['es-MX', 'Español (México)', 'Spanish, Mexico'], ['es-US', 'Español (EE. UU.)', 'Spanish, US'],
  ['sv-SE', 'Svenska', 'Swedish'], ['th-TH', 'ไทย', 'Thai'], ['tr-TR', 'Türkçe', 'Turkish'], ['uk-UA', 'Українська', 'Ukrainian'], ['vi-VN', 'Tiếng Việt', 'Vietnamese'],
];

const languageLabel = ([, own, english]) => (english ? `${english} · ${own}` : own);
const findLanguage = (code) => LANGUAGES.find(([c]) => c.toLowerCase() === code.toLowerCase());
function languageName(code) {
  const device = navigator.language || 'en-US';
  const named = (c) => (findLanguage(c) ? languageLabel(findLanguage(c)) : c);
  return code ? named(code) : `Device default · ${named(device)}`;
}

function languageSelect(draft) {
  const known = findLanguage(draft.lang);
  const option = (value, text) => h('option', { value, selected: value === (known?.[0] ?? draft.lang) }, text);
  return h(
    'select',
    { id: 'speech-language', onchange: (e) => (draft.lang = e.target.value) },
    option('', languageName('')),
    LANGUAGES.map((l) => option(l[0], languageLabel(l))),
    draft.lang && !known && option(draft.lang, draft.lang) // typed by hand in an earlier version
  );
}

// Unsaved changes on the Edit preferences page; null when there are none.
// Kept only in memory, never written to storage.
let settingsDraft = null;

const EDIT_PREFS = '#/account/edit';
const THEMES = { pine: 'Pine', cream: 'Cream', plum: 'Plum' };
const STORAGE_NAMES = { cloud: 'Train of Thought cloud', device: 'This device only' };

function newDraft() {
  const s = settings.current();
  const account = sync.getAccount();
  const draft = { ...s, provider: getProvider(), storage: account?.storage };
  return { draft, original: JSON.stringify(draft) };
}
const draftChanged = () => !!settingsDraft && JSON.stringify(settingsDraft.draft) !== settingsDraft.original;

/** A titled group of rows. */
const group = (title, action, ...rows) => [
  h('div', { class: 'group-head' }, h('h2', { class: 'section-title' }, title), action),
  h('section', { class: 'group' }, ...rows),
];
const infoRow = (name, ...value) => h('div', { class: 'group-row' }, h('span', { class: 'row-name' }, name), h('span', { class: 'row-value' }, ...value));
const actionRow = (label, onclick, danger) => h('button', { type: 'button', class: `group-row action ${danger ? 'danger' : ''}`, onclick }, label);
const keyState = (key, text) => h('span', { class: `key-state ${key ? 'on' : ''}` }, text);

/** AI settings need an account. A copy of the app without a server has no accounts, so there they stay open. */
const aiNeedsLogin = () => !sync.getAccount() && sync.isServerAvailable() !== false;

/** What guests see instead of the AI settings. A key added before accounts were required keeps working. */
function guestAI() {
  const logIn = () => {
    const email = app.querySelector('.auth-form input[type="email"]');
    email?.scrollIntoView({ block: 'center' });
    email?.focus({ preventScroll: true });
  };
  const removeKeys = async () => {
    if (!(await ask('Remove the AI key from this device?', 'Remove', { detail: 'Thoughts will be sorted by keywords.' }))) return;
    await settings.save({ ...settings.current(), keys: {} });
    toast('Key removed');
    render({ keepScroll: true });
  };
  const anyKey = Object.keys(PROVIDERS).some((p) => getKey(p));
  return [
    ...group(
      'AI organization',
      null,
      infoRow('Sorting thoughts', hasKey() ? `With ${aiName()}` : 'By keywords'),
      actionRow(hasKey() ? 'Log in to change AI settings' : 'Log in to sort with AI', logIn),
      anyKey && actionRow('Remove AI key', removeKeys, true)
    ),
    !hasKey() && h('p', { class: 'group-note' }, 'With a free account, Claude, ChatGPT or Gemini can sort your thoughts into projects, using your own API key.'),
  ];
}

/** What the preferences are now. Changing them happens on the Edit preferences page. */
function preferencesSummary(keywordCount) {
  const p = getProvider();
  const key = getKey(p);
  const loaded = settings.loaded();
  const account = sync.getAccount();

  return h(
    'div',
    { class: 'prefs' },
    h('div', { class: 'prefs-head' }, h('h2', {}, 'Preferences'), h('a', { class: 'secondary btn-link', href: EDIT_PREFS, 'aria-label': 'Edit preferences' }, 'Edit')),
    ...(aiNeedsLogin()
      ? guestAI()
      : [
        ...group(
          'AI organization',
          null,
          infoRow('AI provider', PROVIDERS[p].short),
          infoRow('Model', getModel(p) ? aiName().replace(`${PROVIDERS[p].short} · `, '') : 'Not chosen yet'),
          infoRow('API key', !loaded ? (navigator.onLine ? 'Loading…' : 'Needs internet') : keyState(key, key ? `Key saved${key.length > 12 ? ` · ${key.slice(-4)}` : ''}` : 'No key yet')),
          keywordCount && hasKey() ? actionRow(`Re-sort ${keywordCount} with ${PROVIDERS[p].short}`, resortWithAI) : null
        ),
        loaded && !key && h('p', { class: 'group-note' }, 'Without a key, notes are sorted by keywords.'),
        ]),
    ...group('Appearance', null, infoRow('Theme', THEMES[window.theme.resolve(localStorage.getItem('ic.theme') || '')])),
    ...group('Language', null, infoRow('Spoken language', languageName(localStorage.getItem('ic.lang') || ''))),
    ...(account
      ? group(
          'Storage & sync',
          null,
          infoRow('Note storage', STORAGE_NAMES[account.storage]),
          account.storage === 'cloud' &&
            h('div', { class: 'group-row' }, syncLine(), h('button', { class: 'link sync-now', type: 'button', onclick: async () => {
              await sync.syncNow();
              toast(sync.syncState.error ? `Sync problem: ${sync.syncState.error}` : 'Up to date');
              render({ keepScroll: true });
            } }, 'Sync now'))
        )
      : [h('p', { class: 'group-note' }, 'Preferences are saved on this device only. Log in to keep them in your account.')])
  );
}

/** The Edit preferences page. Nothing changes until Save changes. */
function editPreferencesView() {
  if (!settings.loaded()) {
    // Editing before the account's settings are here could overwrite them.
    return h('main', { class: 'view settings' }, header('Edit preferences', '#/account'), h('p', { class: 'muted', role: 'status' }, navigator.onLine ? 'Loading your preferences…' : 'Your preferences are in your account. Connect to the internet to edit them.'));
  }
  settingsDraft ||= newDraft();
  const { draft } = settingsDraft;
  const account = sync.getAccount();
  const form = h('form', { class: 'prefs', onsubmit: (e) => {
    e.preventDefault();
    save();
  } });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const saveButton = h('button', { class: 'primary', type: 'submit' }, 'Save changes');
  const leave = () => {
    settingsDraft = null;
    location.hash = '#/account';
  };
  let typingModel = false;

  /** Loads the models a key can use, which also checks the key works. */
  async function loadModels(p, key) {
    const list = await listModels(p, key);
    localStorage.setItem(`ic.models.${p}`, JSON.stringify(list));
    if (!draft.models[p]) draft.models[p] = suggestModel(p, list); // never replaces a choice
  }

  async function save() {
    const { storage, ...next } = draft;
    if (account && storage === 'device' && account.storage !== 'device' && !(await ask('Stop syncing?', 'Stop syncing', { detail: 'New thoughts stay on this device. Thoughts already in the cloud stay there until you delete your account.', danger: false }))) return;
    saveButton.disabled = true;
    saveButton.textContent = 'Saving…';
    error.textContent = '';
    const filled = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v));
    try {
      await settings.save({ ...next, keys: filled(next.keys), models: filled(next.models) });
      if (account && storage !== account.storage) await sync.setStorage(storage);
    } catch (e) {
      error.textContent = `Not saved: ${navigator.onLine ? e.message : 'you seem to be offline'}. Your changes are still here, so you can try again.`;
      saveButton.disabled = false;
      saveButton.textContent = 'Save changes';
      return;
    }
    toast(hasKey() ? `Saved. Sorting with ${aiName()}` : 'Saved');
    if (settingsDraft?.draft !== draft) return;
    if (onEditPrefs()) leave();
    else settingsDraft = null;
  }

  function manageKey() {
    const p = draft.provider;
    const info = PROVIDERS[p];
    const company = info.label.match(/\((.*)\)/)[1];
    overlay((close) => {
      const input = h('input', { id: 'api-key', type: 'password', autocomplete: 'off', placeholder: info.keyHint, 'aria-label': `${info.short} API key`, required: true });
      const problem = h('p', { class: 'form-error', role: 'alert' });
      const button = h('button', { class: 'primary', type: 'submit' }, 'Use this key');
      let tried = '';
      return h(
        'form',
        { class: 'viewer', onsubmit: async (e) => {
          e.preventDefault();
          const key = input.value.trim();
          if (!key) return;
          if (!info.models && tried !== key) {
            button.disabled = true;
            problem.textContent = '';
            try {
              await loadModels(p, key);
            } catch (err) {
              tried = key;
              problem.textContent = `${info.short} didn't accept this key or couldn't be reached: ${err.message}`;
              button.textContent = 'Use it anyway';
              button.disabled = false;
              return;
            }
          }
          draft.keys[p] = key;
          close();
          draw();
        } },
        h('h3', {}, `${info.short} API key`),
        h('p', { class: 'muted small' }, draft.keys[p] ? 'A key is set. Paste a new one to replace it.' : `Paste your key from ${company}.`),
        input,
        problem,
        button,
        draft.keys[p] && h('button', { class: 'danger-btn', type: 'button', onclick: () => {
          draft.keys[p] = '';
          close();
          draw();
        } }, 'Remove key'),
        h('p', { class: 'muted small' }, 'Get a key at ', h('a', { class: 'text-link', href: `https://${info.keyUrl}`, target: '_blank', rel: 'noopener' }, info.keyUrl), `. Each note is one small request billed to your key, sent straight from this device to ${company}. ${account ? 'The key is saved encrypted in your account, not on this device.' : 'The key is saved on this device only.'}`)
      );
    });
  }

  const field = (id, label, ...control) => h('div', { class: 'field' }, h('label', { for: id }, label), ...control);
  const choices = (id, value, options, onpick) =>
    h('select', { id, onchange: (e) => onpick(e.target.value) }, options.map(([v, text, disabled]) => h('option', { value: v, selected: v === value, disabled: !!disabled }, text)));

  function modelField() {
    const p = draft.provider;
    const info = PROVIDERS[p];
    const models = cachedModels(p).map((m) => [m.id, m.label.split(' · ')[0]]);
    const chosen = draft.models[p] || info.defaultModel;
    const about = cachedModels(p).find((m) => m.id === chosen)?.label.split(' · ')[1]; // e.g. "fast, about half the cost"
    if (chosen && !models.some(([id]) => id === chosen)) models.push([chosen, chosen]);
    if (!chosen) models.unshift(['', draft.keys[p] ? 'Choose a model' : 'Add a key to see the models']);
    if (!info.models) models.push(['__type', 'Type a model ID…']);
    const typed = h('input', {
      type: 'text',
      value: chosen,
      placeholder: 'Model ID',
      autocapitalize: 'off',
      autocorrect: 'off',
      spellcheck: false,
      'aria-label': 'Model ID',
      oninput: (e) => (draft.models[p] = e.target.value.trim()),
    });
    return field(
      'ai-model',
      'Model',
      choices('ai-model', typingModel ? '__type' : chosen, models, (v) => {
        typingModel = v === '__type';
        if (!typingModel) draft.models[p] = v;
        draw();
        if (typingModel) form.querySelector('[aria-label="Model ID"]').select();
      }),
      typingModel && typed,
      !typingModel && about && h('p', { class: 'muted small' }, `${about[0].toUpperCase()}${about.slice(1)}.`)
    );
  }

  const checked = new Set();
  function draw() {
    const p = draft.provider;
    const key = draft.keys[p];
    const keyText = !key ? 'No key yet' : key === getKey(p) ? 'Key saved' : 'New key, not saved yet';
    form.replaceChildren(
      ...[
        ...(aiNeedsLogin()
          ? []
          : group(
              'AI organization',
              null,
              field('ai-provider', 'AI provider', choices('ai-provider', p, Object.entries(PROVIDERS).map(([id, info]) => [id, info.short]), (v) => {
                draft.provider = v;
                typingModel = false;
                draw();
              })),
              modelField(),
              h('div', { class: 'field' }, h('span', { class: 'field-name' }, 'API key'), h('div', { class: 'key-box' }, keyState(key, keyText), h('button', { class: 'link', type: 'button', onclick: manageKey }, key ? 'Manage key' : 'Add key')))
            )),
        ...group(
          'Appearance',
          null,
          h(
            'div',
            { class: 'field' },
            h('span', { class: 'field-name', id: 'theme-name' }, 'Theme'),
            h('div', { class: 'theme-picks', role: 'group', 'aria-labelledby': 'theme-name' }, Object.entries(THEMES).map(([name, label]) =>
              h('button', { class: 'theme-pick', type: 'button', 'data-theme': name, 'aria-pressed': String(name === window.theme.resolve(draft.theme)), onclick: () => {
                draft.theme = name;
                window.theme.apply(name);
                draw();
                form.querySelector(`[data-theme="${name}"]`).focus();
              } }, h('span', { class: 'theme-sample', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', {}, label))
            ))
          )
        ),
        ...group('Language', null, field('speech-language', 'Spoken language', languageSelect(draft), h('p', { class: 'muted small' }, SR ? 'Used for voice transcription.' : 'Live transcription is not available here, so use the 🎤 on the iPhone keyboard.'))),
        ...(account
          ? group(
              'Storage & sync',
              null,
              field('note-storage', 'Note storage', choices('note-storage', draft.storage, [...Object.entries(STORAGE_NAMES), ['', 'Google Drive, Supabase, Notion: coming later', true]], (v) => {
                draft.storage = v;
                draw();
              }))
            )
          : []),
        account &&
          h('p', { class: 'group-note with-icon' }, h('span', { class: 'info-icon', 'aria-hidden': 'true' }, 'i'), h('span', {}, draft.storage === 'device'
            ? 'Thoughts stay on this device. Any already in your account stay there. Preferences are always saved in your account.'
            : 'Thoughts are saved in your account, so all your devices can use them. Preferences are always saved there.')),
        error,
        h('div', { class: 'prefs-actions' }, h('button', { class: 'secondary', type: 'button', onclick: leave }, 'Cancel'), saveButton),
      ].filter(Boolean)
    );
    // Bring the model list up to date once per provider; a failure keeps the old list.
    if (!aiNeedsLogin() && !PROVIDERS[p].models && key && !checked.has(p)) {
      checked.add(p);
      loadModels(p, key)
        .then(() => draft.provider === p && !typingModel && !form.contains(document.activeElement) && draw())
        .catch(() => {});
    }
  }
  draw();

  const top = header('Edit preferences', '#/account');
  top.querySelector('a').onclick = async (e) => {
    e.preventDefault();
    if (!draftChanged() || (await ask('Leave without saving your changes?', 'Leave'))) leave();
  };
  return h('main', { class: 'view settings' }, top, form);
}

async function accountView() {
  const unsorted = await keywordFiled();
  const keywordCount = unsorted.notes.length + unsorted.images.length;
  const account = sync.getAccount();
  const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

  return h(
    'main',
    { class: 'view settings' },
    header('Account', accountBack),
    accountSection(),
    preferencesSummary(keywordCount),
    ...group('Backup', null, actionRow('Export thoughts', async () => {
      const data = await db.exportAll();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const name = `train-of-thought-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] }).catch(() => {});
      } else {
        const a = h('a', { href: URL.createObjectURL(blob), download: name });
        a.click();
      }
    }), actionRow('Import thoughts', () => {
      const input = h('input', { type: 'file', accept: 'application/json,.json' });
      input.addEventListener('change', async () => {
        try {
          await db.importAll(JSON.parse(await input.files[0].text()));
          toast('Thoughts imported');
          render();
        } catch (e) {
          toast(e.message, 4000);
        }
      });
      input.click();
    })),
    h(
      'p',
      { class: 'group-note' },
      account?.storage === 'cloud'
        ? 'Your thoughts are synced to your account. Export saves a file with everything on this device, which you can import later.'
        : 'Your thoughts live on this device only. Export them now and then, and save the file to Files or iCloud Drive.'
    ),
    ...group(
      'Delete',
      null,
      actionRow('Delete all notes', async () => {
        const cloud = sync.getAccount()?.storage === 'cloud';
        if (!(await ask('Delete everything?', 'Delete', { detail: cloud ? 'All projects, notes and images, here and on all your devices.' : 'All projects, notes and images on this device.' }))) return;
        if (!(await ask('Really delete everything?', 'Delete everything', { detail: 'This cannot be undone.' }))) return;
        if (cloud) {
          // Tombstones, so the deletes sync to the cloud and other devices.
          for (const store of ['projects', 'notes', 'images']) for (const r of await db.getAll(store)) await db.remove(store, r.id);
        } else await db.clearAll();
        toast('Everything deleted');
        render();
      }, true),
      account && actionRow('Delete account', deleteAccountSheet, true)
    ),
    !isStandalone &&
      h(
        'div',
        {},
        ...group(
          'Put it on your Home Screen',
          null,
          h('ol', { class: 'steps' }, h('li', {}, 'Open this page in Safari.'), h('li', {}, 'Tap the Share button, then “Add to Home Screen”.'), h('li', {}, 'Open Train of Thought from its icon; it runs full screen like an app.'))
        )
      ),
    h('p', { class: 'muted small center legal' }, h('a', { href: 'privacy.html' }, 'Privacy'), ' · ', h('a', { href: 'terms.html' }, 'Terms'))
  );
}

// ---------- account ----------

function ago(ts) {
  if (!ts) return 'not yet';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return fmtTime(ts);
}

function passwordSheet({ title, fields, submit, danger, onSubmit }) {
  overlay((close) => {
    const inputs = fields.map((f) => h('input', { type: 'password', autocomplete: f.autocomplete, placeholder: f.label, 'aria-label': f.label, required: true }));
    const error = h('p', { class: 'form-error', role: 'alert' });
    const button = h('button', { class: danger ? 'danger-btn' : 'primary', type: 'submit' }, submit);
    return h(
      'form',
      {
        class: 'viewer',
        onsubmit: async (e) => {
          e.preventDefault();
          button.disabled = true;
          error.textContent = '';
          try {
            await onSubmit(inputs.map((i) => i.value));
            close();
          } catch (err) {
            error.textContent = err.message;
            button.disabled = false;
          }
        },
      },
      h('h3', {}, title),
      inputs,
      error,
      button
    );
  });
}

function authForm({ mode = localStorage.getItem('ic.authMode') || 'signup', onDone } = {}) {
  const wrap = h('div', { class: 'auth' });
  const draw = () => {
    const email = h('input', { type: 'email', autocomplete: 'username', placeholder: 'Email', 'aria-label': 'Email', required: true, autocapitalize: 'off' });
    const password = h('input', {
      type: 'password',
      autocomplete: mode === 'signup' ? 'new-password' : 'current-password',
      placeholder: mode === 'signup' ? 'Password (at least 10 characters)' : 'Password',
      'aria-label': 'Password',
      required: true,
      minlength: mode === 'signup' ? '10' : null,
    });
    const error = h('p', { class: 'form-error', role: 'alert' });
    const button = h('button', { class: 'primary', type: 'submit' }, mode === 'signup' ? 'Create account' : 'Log in');
    const switchMode = (m) => {
      mode = m;
      localStorage.setItem('ic.authMode', m);
      draw();
    };
    wrap.replaceChildren(
      h(
        'div',
        { class: 'tabs', role: 'tablist' },
        h('button', { type: 'button', class: `tab ${mode === 'signup' ? 'active' : ''}`, onclick: () => switchMode('signup') }, 'Create account'),
        h('button', { type: 'button', class: `tab ${mode === 'signin' ? 'active' : ''}`, onclick: () => switchMode('signin') }, 'Log in')
      ),
      h(
        'form',
        {
          class: 'auth-form',
          onsubmit: async (e) => {
            e.preventDefault();
            button.disabled = true;
            error.textContent = '';
            try {
              const before = await db.countLive();
              if (mode === 'signup') await sync.signUp(email.value.trim(), password.value);
              else await sync.signIn(email.value.trim(), password.value);
              toast(before ? `Signed in. Adding ${before} item${before === 1 ? '' : 's'} from this device to your account…` : 'Signed in', 4000);
              onDone?.();
              render();
            } catch (err) {
              error.textContent = err.message;
              button.disabled = false;
            }
          },
        },
        email,
        password,
        error,
        button,
        mode === 'signup'
          ? h('p', { class: 'muted small' }, 'By creating an account you agree to the ', h('a', { href: 'terms.html' }, 'Terms'), ' and ', h('a', { href: 'privacy.html' }, 'Privacy policy'), '.')
          : h(
              'button',
              {
                type: 'button',
                class: 'link',
                onclick: async () => {
                  const addr = email.value.trim() || prompt('Your account email');
                  if (!addr) return;
                  try {
                    await sync.forgotPassword(addr);
                    toast('If that email has an account, a reset link is on its way.', 4000);
                  } catch (err) {
                    toast(err.message, 4000);
                  }
                },
              },
              'Forgot password?'
            ),
        mode === 'signin' && h('p', { class: 'center' }, 'New here? ', h('button', { type: 'button', class: 'link', onclick: () => switchMode('signup') }, 'Sign up instead'))
      )
    );
  };
  draw();
  return wrap;
}

function choosePhoto() {
  const current = photoOf(sync.getAccount());
  overlay((close) => {
    const pick = async (src, tile) => {
      tile.closest('.train-grid').inert = true;
      try {
        await sync.setPhoto(src);
        toast('Photo saved');
        close();
        render();
      } catch (e) {
        tile.closest('.train-grid').inert = false;
        toast(`Couldn't save that: ${e.message || e}`, 4000);
      }
    };
    return h(
      'div',
      { class: 'viewer' },
      h('h3', {}, 'Choose your profile photo'),
      h(
        'div',
        { class: 'train-grid' },
        TRAINS.map(({ name, src }) =>
          h('button', { type: 'button', class: 'train-pick', 'aria-label': `${name} train`, 'aria-pressed': String(src === current), onclick: (e) => pick(src, e.currentTarget) }, h('img', { src, alt: '' }))
        )
      ),
      h('button', { class: 'secondary', type: 'button', onclick: () => {
        close();
        uploadPhoto();
      } }, 'Use my own photo')
    );
  });
}

async function uploadPhoto() {
  const [file] = await pickFiles({ accept: 'image/*', multiple: false });
  if (!file) return;
  try {
    // A small square from the middle of the picture is plenty for the profile photo.
    const blob = await resizeImage(file, 1024);
    const img = h('img', { src: URL.createObjectURL(blob) });
    await img.decode();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const canvas = h('canvas');
    canvas.width = canvas.height = 256;
    canvas.getContext('2d').drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
    URL.revokeObjectURL(img.src);
    await sync.setPhoto(canvas.toDataURL('image/jpeg', 0.85));
    toast('Photo saved');
  } catch (e) {
    toast(`Couldn't save that photo: ${e.message || 'try another one'}`, 4000);
  }
  render();
}

function accountSection() {
  const available = sync.isServerAvailable();
  const account = sync.getAccount();
  if (available === false) {
    return h(
      'section',
      { class: 'card-section' },
      h('h2', {}, 'Your account'),
      h('p', { class: 'muted small' }, 'Accounts and cloud sync work when Train of Thought is opened from its own server address. This copy keeps notes in this browser only.')
    );
  }
  if (!account) {
    return h(
      'section',
      { class: 'card-section' },
      h('div', { class: 'profile' }, avatar(null, 'big'), h('h2', {}, 'Your account')),
      h(
        'p',
        { class: 'muted small' },
        "You're using Train of Thought as a guest: notes are saved in this browser only. Create a free account to keep them safe and use them on your other devices. Notes and preferences already here, including AI keys, are added to your account."
      ),
      authForm()
    );
  }

  return h(
    'section',
    { class: 'card-section' },
    h(
      'div',
      { class: 'profile' },
      h('button', { class: 'photo-btn', 'aria-label': 'Change profile photo', onclick: choosePhoto }, avatar(account, 'big')),
      h(
        'div',
        { class: 'profile-text' },
        h('h2', {}, 'Your account'),
        h('span', { class: 'muted small profile-email' }, account.email),
        h(
          'div',
          { class: 'row' },
          h('button', { class: 'link', onclick: choosePhoto }, 'Change photo'),
          account.photo?.startsWith('data:') &&
            h('button', { class: 'link', onclick: async () => {
              try {
                await sync.setPhoto(null);
              } catch (e) {
                toast(e.message, 4000);
              }
              render();
            } }, 'Remove')
        )
      )
    ),
    // Without email sending there is no link to wait for, so nothing to ask.
    account.verified
      ? h('p', { class: 'small muted' }, '✓ Email confirmed')
      : account.emailConfigured &&
          h('p', { class: 'small' }, 'Please confirm your email: we sent you a link. ', h('button', { class: 'link', type: 'button', onclick: async () => {
            try {
              const r = await sync.resendVerification();
              toast(r.alreadyVerified ? 'Already confirmed' : r.sent === false ? "The server couldn't send email yet." : 'Link sent. Check your inbox.', 4000);
            } catch (e) {
              toast(e.message, 4000);
            }
          } }, 'Send it again')),
    accountActions(account)
  );
}

/** Buttons in the top card: password and signing out. */
function accountActions(account) {
  const changePassword = () =>
    passwordSheet({
      title: 'Change password',
      fields: [
        { label: 'Current password', autocomplete: 'current-password' },
        { label: 'New password (at least 10 characters)', autocomplete: 'new-password' },
      ],
      submit: 'Change password',
      onSubmit: async ([current, next]) => {
        await sync.changePassword(current, next);
        toast('Password changed. Other devices were signed out.', 4000);
      },
    });
  const signOut = async () => {
    const cloud = account.storage === 'cloud';
    if (!(await ask('Sign out?', 'Sign out', { detail: cloud ? 'Notes and preferences saved in your account will be removed from this device.' : 'Your notes stay on this device. Your preferences are saved in your account.', danger: false }))) return;
    try {
      await sync.signOut({ keepLocal: !cloud });
      settings.forget();
      toast('Signed out');
    } catch (e) {
      toast(`Couldn't finish syncing, so you're still signed in: ${e.message}`, 5000);
    }
    render();
  };
  return h(
    'div',
    { class: 'account-actions' },
    h('button', { class: 'secondary', type: 'button', onclick: changePassword }, 'Change password'),
    h('button', { class: 'secondary', type: 'button', onclick: signOut }, 'Sign out')
  );
}

const deleteAccountSheet = () =>
  passwordSheet({
    title: 'Delete your account?',
    fields: [{ label: 'Your password', autocomplete: 'current-password' }],
    submit: 'Delete account and all its notes',
    danger: true,
    onSubmit: async ([password]) => {
      await sync.deleteAccount(password);
      settings.forget({ all: true });
      toast('Your account and its notes were deleted.', 4000);
      render();
    },
  });

async function verifyView(token) {
  const msg = h('p', {}, 'Confirming your email…');
  sync
    .verifyEmail(token)
    .then(async () => {
      await sync.loadAccount();
      toast('Email confirmed ✓');
      location.hash = '#/account';
    })
    .catch((e) => (msg.textContent = e.message));
  return h('main', { class: 'view' }, header('Confirm email', '#/'), msg, h('a', { class: 'link', href: '#/account' }, 'Go to Account'));
}

function resetView(token) {
  const password = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (at least 10 characters)', 'aria-label': 'New password', required: true, minlength: '10' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const button = h('button', { class: 'primary', type: 'submit' }, 'Save new password');
  return h(
    'main',
    { class: 'view' },
    header('New password', '#/'),
    h(
      'form',
      {
        class: 'card-section',
        onsubmit: async (e) => {
          e.preventDefault();
          button.disabled = true;
          try {
            await sync.resetPassword(token, password.value);
            toast('Password saved. You are signed in.', 4000);
            location.hash = '#/account';
          } catch (err) {
            error.textContent = err.message;
            button.disabled = false;
          }
        },
      },
      h('p', { class: 'muted small' }, 'Choose a new password. Other devices will be signed out.'),
      password,
      error,
      button
    )
  );
}

// ---------- router ----------

let accountBack = '#/'; // Account opens from several screens; go back to the right one

const onEditPrefs = () => location.hash === EDIT_PREFS;
const onAccountScreen = () => /^#\/(account|settings)/.test(location.hash);
let renderToken = 0;
async function render({ keepScroll = false, scrollTo } = {}) {
  if (wide.matches) return renderDesk();
  const token = ++renderToken;
  const [, route, id, tab] = (location.hash || '#/').split('/');
  let view;
  if (route === 'notes') {
    view = await notesView();
  } else if (route === 'kind' && KIND_LISTS[id]) {
    view = await notesView(id);
  } else if (route === 'projects') {
    view = await projectsView();
  } else if (route === 'project' && id) {
    view = await projectView(id, tab || 'notes');
  } else if (route === 'search') {
    // Old address of the search screen, now part of the list.
    view = await notesView();
  } else if (route === 'account' || route === 'settings') {
    // '#/settings' is the screen's old address; links to it still work.
    view = id === 'edit' ? editPreferencesView() : await accountView();
  } else if (route === 'verify' && id) {
    view = await verifyView(id);
  } else if (route === 'reset' && id) {
    view = resetView(id);
  } else {
    // Rebuilding the screen would interrupt typing or recording.
    const noteId = (route === 'note' && id) || '';
    if (app.querySelector('.capture')?.dataset.note === noteId) return refreshCapture();
    const note = noteId && (await db.get('notes', noteId));
    if (noteId && !note) {
      location.replace('#/notes');
      return;
    }
    view = await captureView(note || undefined);
  }
  if (token !== renderToken) return;
  const scroll = scrollTo ?? (keepScroll || route === 'project' ? window.scrollY : 0);
  const capturing = view.classList.contains('capture');
  document.body.classList.toggle('camera', capturing);
  // The Edit preferences page previews a theme before it is saved.
  window.theme.apply(route === 'account' && id === 'edit' && settingsDraft ? settingsDraft.draft.theme : undefined);
  const newNote = ['notes', 'kind', 'projects', 'project', 'search'].includes(route) && h('a', { class: 'new-note', href: '#/', 'aria-label': 'New note' }, icon('plus'));
  app.replaceChildren(...[view, newNote].filter(Boolean));
  // The account may have loaded while this screen was being built.
  app.querySelector('.account-link')?.replaceWith(accountLink());
  refreshSaveStatus();
  if (capturing) showDrafts();
  window.scrollTo(0, scroll);
}

// ---------- laptop layout ----------

// The list and the page are drawn separately, so opening a note leaves the list
// where it is, and choosing another list leaves the page (and a recording) alone.
// `list` is an address; `page` is 'new', 'note/<id>', 'board/<project>' or an address.
const desk = { list: '#/notes', page: '', lastNote: '', drawnList: '', redraw: false, listRun: 0, pageRun: 0, sideRun: 0 };

function readDeskAddress() {
  const [, route, id, tab] = (location.hash || '#/').split('/');
  const list = { notes: '#/notes', search: '#/notes', projects: '#/projects', kind: KIND_LISTS[id] ? `#/kind/${id}` : '#/notes', project: id ? `#/project/${id}` : '#/projects' }[route];
  if (list && list !== desk.list) {
    desk.list = list;
    search.q = '';
  }
  if (route === 'project' && tab === 'board') desk.page = `board/${id}`;
  else if (list) desk.page = /^(new|note\/)/.test(desk.page) ? desk.page : 'new';
  else if (route === 'note' && id) desk.page = `note/${id}`;
  else desk.page = ['account', 'settings', 'verify', 'reset'].includes(route) ? location.hash : 'new';
  if (route === 'note') desk.lastNote = id;
}

/** After the address changed: draws only the part that is different. */
function goDesk() {
  const { list, page } = desk;
  readDeskAddress();
  if (rec.on && desk.page !== page) stopListening();
  const board = /^board/;
  if (desk.list !== list || board.test(desk.page) !== board.test(page) || !app.querySelector('.desk')) return renderDesk();
  return drawPage().then(markOpen);
}

async function renderDesk() {
  readDeskAddress();
  document.body.classList.remove('camera');
  if (!app.querySelector('.desk')) {
    desk.drawnList = '';
    // The page is cream paper in every theme.
    app.replaceChildren(h('div', { class: 'desk' }, h('nav', { class: 'desk-side', 'aria-label': 'Main' }), h('div', { class: 'desk-list' }), h('div', { class: 'desk-page', 'data-theme': 'cream' })));
  }
  await Promise.all([drawSide(), drawList(), drawPage()]);
  markOpen();
  refreshSaveStatus();
}

function markOpen() {
  const id = desk.page.startsWith('note/') ? desk.page.slice(5) : '';
  app.querySelectorAll('.desk-list .note').forEach((el) => el.classList.toggle('open', el.dataset.id === id));
  app.querySelectorAll('.desk-side a[href]').forEach((el) => {
    const here = el.getAttribute('href') === (/^#\/(account|settings)/.test(desk.page) ? '#/account' : desk.list);
    if (here) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
}

async function drawSide() {
  const mine = ++desk.sideRun;
  const { projects, notes } = await loadAll();
  const pane = app.querySelector('.desk-side');
  if (mine !== desk.sideRun || !pane) return;
  // A project's dot has the color of the kind of note it mostly holds.
  const mainKind = (id) => {
    const counts = {};
    for (const n of notes) if (n.projectId === id) counts[n.kind || 'idea'] = (counts[n.kind || 'idea'] || 0) + 1;
    return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || 'idea';
  };
  const writeNew = () => {
    if (desk.page === 'new') app.querySelector('.page .draft')?.focus();
    else desk.focus = true;
  };
  const link = (href, image, label) => h('a', { class: 'side-link', href }, icon(image), h('span', {}, label));
  const scroll = pane.querySelector('.side-projects')?.scrollTop || 0;
  pane.replaceChildren(
    h('div', { class: 'side-brand' }, wordmark()),
    h('a', { class: 'side-new', href: '#/', onclick: writeNew }, icon('plus'), 'New thought'),
    h('div', { class: 'side-links' }, link('#/notes', 'list', 'All thoughts'), link('#/projects', 'folder', 'Projects'), link('#/kind/journal', 'notes', KIND_LISTS.journal), link('#/kind/reference', 'bookmark', KIND_LISTS.reference)),
    h(
      'div',
      { class: 'side-projects' },
      projects.length > 0 && h('h2', {}, 'Projects'),
      projects.sort((a, b) => b.updatedAt - a.updatedAt).map((p) => h('a', { class: `side-project kind-${mainKind(p.id)}`, href: `#/project/${p.id}`, title: p.name }, h('span', { class: 'dot' }), h('span', {}, p.name)))
    ),
    h('div', { class: 'side-foot' }, accountLink(), link('#/account', 'gear', 'Settings'))
  );
  pane.querySelector('.side-projects').scrollTop = scroll;
}

async function drawList() {
  const mine = ++desk.listRun;
  const address = desk.list;
  const [, route, id] = address.split('/');
  const view = route === 'projects' ? await projectsView() : route === 'project' ? await projectView(id, desk.page === `board/${id}` ? 'board' : 'notes') : await notesView(route === 'kind' ? id : undefined);
  await view.ready;
  const pane = app.querySelector('.desk-list');
  if (mine !== desk.listRun || !pane) return;
  const same = desk.drawnList === address;
  const scroll = same ? pane.scrollTop : 0;
  const typing = same && document.activeElement?.closest('.desk-list .search-box input');
  pane.replaceChildren(view);
  desk.drawnList = address;
  pane.scrollTop = scroll;
  if (typing) {
    const input = pane.querySelector('.search-box input');
    input.focus({ preventScroll: true });
    input.setSelectionRange(typing.selectionStart, typing.selectionEnd);
  }
  if (view.board && desk.page === `board/${id}`) {
    desk.pageRun++;
    showPage(view.board);
  }
}

function showPage(view) {
  const pane = app.querySelector('.desk-page');
  const same = pane.dataset.page === desk.page;
  const scroll = same ? pane.scrollTop : 0;
  pane.dataset.page = desk.page;
  pane.replaceChildren(view);
  pane.scrollTop = scroll;
  // Edit preferences previews a theme before it is saved.
  window.theme.apply(onEditPrefs() && settingsDraft ? settingsDraft.draft.theme : undefined);
}

async function drawPage() {
  const mine = ++desk.pageRun;
  const { page } = desk;
  if (page.startsWith('board/')) return; // comes with its project, in drawList()
  const [, route, id] = page.split('/');
  if (page.startsWith('#')) {
    const view = route === 'verify' ? await verifyView(id) : route === 'reset' ? resetView(id) : id === 'edit' ? editPreferencesView() : await accountView();
    if (mine === desk.pageRun) showPage(view);
    return;
  }
  const noteId = page.startsWith('note/') ? page.slice(5) : '';
  const note = noteId && (await db.get('notes', noteId));
  if (mine !== desk.pageRun) return;
  if (noteId && !note) {
    // Deleted, here or on another device.
    if (rec.on) stopListening();
    desk.page = 'new';
    if (location.hash.startsWith('#/note/')) location.replace(desk.list);
    return drawPage();
  }
  const shown = app.querySelector('.desk-page > .capture');
  if (shown?.dataset.note === noteId && !desk.redraw) {
    // Redrawing would interrupt typing or recording.
    const busy = rec.on || document.activeElement?.matches('.page textarea') || (noteId && shown.isChanged());
    if (!noteId || busy || !shown.isOutdated(note)) {
      if (noteId) shown.refresh(note, await db.get('projects', note.projectId));
      await showDrafts();
      return;
    }
  }
  desk.redraw = false;
  const view = await captureView(note || undefined);
  if (mine !== desk.pageRun) return;
  showPage(view);
  await showDrafts();
  if (desk.focus && !noteId) view.querySelector('.draft').focus();
  desk.focus = false;
}

window.visualViewport?.addEventListener('resize', fitCapture);
window.visualViewport?.addEventListener('scroll', fitCapture);
const scrolls = {}; // list address → scroll position
window.addEventListener('hashchange', (e) => {
  const from = new URL(e.oldURL).hash;
  const list = /^#\/(notes|kind|project|search)/;
  if (list.test(from)) scrolls[from] = window.scrollY;
  if (/^#\/account/.test(location.hash) && !/^#\/account/.test(from)) accountBack = list.test(from) || /^#\/note\//.test(from) ? from : '#/';
  if (/^#\/note\//.test(location.hash) && list.test(from)) editBack = from;
  if (wide.matches) return goDesk();
  if (/^(#\/?)?$/.test(from)) search.q = '';
  if (rec.on) stopListening();
  // Back from editing: the list is where you left it.
  render({ scrollTo: /^#\/note\//.test(from) ? scrolls[location.hash] : undefined });
});

// Turning an iPad or resizing the window: draw the other layout. Unsaved words are kept.
wide.addEventListener('change', () => {
  if (rec.on) stopListening();
  desk.page = '';
  app.replaceChildren();
  render();
});

render();
resumePending();

// Accounts: find out whether we're signed in, then keep notes in sync. When
// another device's changes arrive, redraw, unless the user is typing in a form.
let settingsFor; // the account the settings on screen belong to
sync.onAccountChange((account) => {
  if (settingsFor !== account?.email) {
    settingsFor = account?.email;
    settingsDraft = null;
    refreshSettings();
  }
  app.querySelector('.account-link')?.replaceWith(accountLink());
  if (onAccountScreen()) {
    if (!(onEditPrefs() && draftChanged()) && !document.activeElement?.matches('input, textarea')) render();
  } else refreshSaveStatus();
});
// Pick up settings saved on another device.
function refreshSettings() {
  lastRefresh = settings
    .refresh()
    .then((changed) => {
      if (!changed || draftChanged()) return;
      settingsDraft = null; // start again from the newer preferences
      window.theme.apply();
      // The Thoughts list offers AI sorting once it is known that there is no key.
      if (onAccountScreen() || (!hasKey() && /^#\/(notes|projects)/.test(location.hash))) render({ keepScroll: true });
    })
    .catch(() => {}); // offline: tried again when the connection is back
}
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refreshSettings());
addEventListener('online', refreshSettings);
sync.onSyncState(refreshSaveStatus);
addEventListener('online', refreshSaveStatus);
addEventListener('offline', refreshSaveStatus);
sync.onSynced(() => {
  const el = document.activeElement;
  if (el?.matches('input, textarea') && !el.classList.contains('draft')) return;
  if (onEditPrefs()) return;
  render();
});
boot = sync.loadAccount();
boot.then(() => sync.startAutoSync());

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
navigator.storage?.persist?.();
