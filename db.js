// Local storage for Train of Thought. Everything lives in IndexedDB on the phone:
// projects, notes and screenshots (stored as Blobs so they stay full quality),
// the sections of project boards (modules) and suggested thoughts (see board.js).
//
// Every local write stamps `updatedAt` and marks the record `_dirty` so the
// sync code (sync.js) knows what to upload. Deletes keep a small "tombstone"
// ({id, deleted: true}) so the delete can reach other devices; reads hide them.

const DB_NAME = 'idea-catcher';
const DB_VERSION = 2; // 2: project boards (modules) and suggestions
export const STORES = ['projects', 'notes', 'images', 'modules', 'suggestions'];

let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const store = db.createObjectStore(name, { keyPath: 'id' });
          if (name !== 'projects') store.createIndex('projectId', 'projectId');
        }
      }
    };
    req.onsuccess = () => {
      // A newer version of the app, open in another tab, needs this one to let go.
      req.result.onversionchange = () => {
        req.result.close();
        location.reload();
      };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
    // An older version is still open in another tab.
    req.onblocked = () => dispatchEvent(new Event('ic-blocked'));
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode = 'readonly') {
  const db = await open();
  return db.transaction(store, mode).objectStore(store);
}

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

const live = (r) => r && !r.deleted;

const listeners = new Set();
/** Called after every local change (not for changes applied from sync). */
export const onChange = (fn) => listeners.add(fn);
const changed = (store) => listeners.forEach((fn) => fn(store));

export async function getAll(store) {
  return (await wrap((await tx(store)).getAll())).filter(live);
}

export async function get(store, id) {
  const r = await wrap((await tx(store)).get(id));
  return live(r) ? r : undefined;
}

export async function put(store, value) {
  value.updatedAt = Math.max(Date.now(), (value.updatedAt || 0) + 1);
  value._dirty = 1;
  await wrap((await tx(store, 'readwrite')).put(value));
  changed(store);
  return value;
}

/** Change a record in one step from what is stored now, as a change made here. `fn` returns the new record, or nothing to leave it. */
export async function edit(store, id, fn) {
  const done = await change(store, id, (r) => {
    const next = live(r) && fn(r);
    return next && { ...next, updatedAt: Math.max(Date.now(), (r.updatedAt || 0) + 1), _dirty: 1 };
  });
  if (done) changed(store);
  return done;
}

export async function remove(store, id) {
  const existing = await wrap((await tx(store)).get(id));
  if (!existing) return;
  await put(store, { id, projectId: existing.projectId, deleted: true, updatedAt: existing.updatedAt });
}

export async function byProject(store, projectId) {
  return (await wrap((await tx(store)).index('projectId').getAll(projectId))).filter(live);
}

export async function clearAll() {
  for (const s of STORES) await wrap((await tx(s, 'readwrite')).clear());
  changed();
}

// ---------- for sync.js ----------

/** Records changed on this device that haven't been uploaded yet (tombstones included). */
export async function dirty(store) {
  return (await wrap((await tx(store)).getAll())).filter((r) => r._dirty || r.updatedAt == null);
}

/** Raw read, tombstones included. */
export async function getRaw(store, id) {
  return wrap((await tx(store)).get(id));
}

/** Store a record exactly as given (from the server, or to clear `_dirty`). */
export async function putRaw(store, value) {
  return wrap((await tx(store, 'readwrite')).put(value));
}

/**
 * Read, decide and write in one step, so nothing can change in between.
 * `fn` gets the stored record and returns the new one, or nothing to leave it.
 */
export async function change(store, id, fn) {
  const os = await tx(store, 'readwrite');
  return new Promise((resolve, reject) => {
    const req = os.get(id);
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const next = fn(req.result);
      if (!next) return resolve(false);
      const write = os.put(next);
      write.onsuccess = () => resolve(true);
      write.onerror = () => reject(write.error);
    };
  });
}

/** Count of real (non-deleted) records, for "upload N notes" messages. */
export async function countLive() {
  let n = 0;
  for (const s of ['projects', 'notes', 'images']) n += (await getAll(s)).length;
  return n;
}

// ---------- Backup ----------

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

// Not fetch(dataURL): the server's security policy blocks that.
function dataURLToBlob(url) {
  const [head, data] = url.split(',');
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: head.slice(5).split(';')[0] });
}

export async function exportAll() {
  const images = await getAll('images');
  return {
    app: 'idea-catcher',
    version: 1,
    exportedAt: new Date().toISOString(),
    projects: (await getAll('projects')).map(({ _dirty, ...r }) => r),
    notes: (await getAll('notes')).map(({ _dirty, ...r }) => r),
    modules: (await getAll('modules')).map(({ _dirty, ...r }) => r),
    suggestions: (await getAll('suggestions')).map(({ _dirty, ...r }) => r),
    images: await Promise.all(
      images.map(async ({ blob, _dirty, ...rest }) => ({ ...rest, dataURL: blob ? await blobToDataURL(blob) : null }))
    ),
  };
}

export async function importAll(data) {
  if (!data || data.app !== 'idea-catcher') throw new Error('This is not a Train of Thought backup file.');
  for (const p of data.projects || []) await put('projects', p);
  for (const store of ['notes', 'modules', 'suggestions']) for (const r of data[store] || []) await put(store, r);
  for (const { dataURL, ...rest } of data.images || []) {
    if (!dataURL) continue;
    const blob = dataURLToBlob(dataURL);
    await put('images', { ...rest, blob });
  }
}
