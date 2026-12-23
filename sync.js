// Accounts and "Train of Thought cloud" sync.
//
// Guests: nothing here runs; notes stay in this browser.
// Signed in with cloud storage: local changes upload a couple of seconds after
// they happen, and other devices' changes download when the app opens, comes
// back to the foreground, goes online, and every minute while open. Conflicts
// are settled per record: the most recent edit wins.

import * as db from './db.js';

const STORES = ['projects', 'notes', 'images'];
// Raw captures still being sorted (__pending) and attachments not saved yet (__draft, __edit:…).
// Uploaded once they belong to a real project.
export const isLocalOnly = (r) => String(r.projectId).startsWith('__');

let account = null; // { email, verified, storage, emailConfigured }
let serverAvailable = null; // false when the app is hosted without the server (e.g. GitHub Pages)
const listeners = new Set();

export const getAccount = () => account;
export const isServerAvailable = () => serverAvailable;
export const onAccountChange = (fn) => listeners.add(fn);
const notify = () => listeners.forEach((fn) => fn(account));

const stateListeners = new Set();
/** Called after every sync attempt, so the screen can show what is saved where. */
export const onSyncState = (fn) => stateListeners.add(fn);

export const syncState = { syncing: false, lastSync: Number(localStorage.getItem('ic.sync.last')) || 0, error: '' };

// ---------- API ----------

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-Idea-Catcher': '1' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await res.json() : null;
  if (!data && path === '/me') throw Object.assign(new Error('no server'), { noServer: true });
  if (!res.ok) throw Object.assign(new Error(data?.error || `Server error ${res.status}`), { status: res.status });
  return data;
}

function setAccount(user) {
  const wasCloud = account?.storage === 'cloud';
  account = user;
  if (user) localStorage.setItem('ic.account', JSON.stringify(user));
  else localStorage.removeItem('ic.account');
  notify();
  if (user?.storage === 'cloud' && !wasCloud) syncSoon(0);
}

/** Find out whether we're signed in. Works offline from the last known state. */
export async function loadAccount() {
  try {
    account = JSON.parse(localStorage.getItem('ic.account')) || null;
  } catch {
    account = null;
  }
  try {
    const { user } = await api('GET', '/me');
    serverAvailable = true;
    setAccount(user);
  } catch (e) {
    if (e.noServer) {
      serverAvailable = false;
      account = null;
    } else if (account) serverAvailable = true; // offline: keep the last known account
    notify();
  }
  return account;
}

export async function signUp(email, password) {
  const { user } = await api('POST', '/signup', { email, password });
  await startFresh();
  setAccount(user);
}

export async function signIn(email, password) {
  const { user } = await api('POST', '/login', { email, password });
  await startFresh();
  setAccount(user);
}

/** Notes already on this device count as new, so they're added to the account. */
async function startFresh() {
  localStorage.removeItem('ic.sync.cursor');
  for (const s of STORES) for (const r of await db.getAll(s)) await db.putRaw(s, { ...r, _dirty: 1 });
}

/** Signing out uploads anything unsaved, then removes the notes from this device. */
export async function signOut({ keepLocal = false } = {}) {
  if (account?.storage === 'cloud') await syncNow({ throwOnError: true });
  await api('POST', '/logout', {});
  if (!keepLocal) await db.clearAll();
  localStorage.removeItem('ic.sync.cursor');
  localStorage.removeItem('ic.sync.last');
  syncState.lastSync = 0;
  setAccount(null);
}

export const resendVerification = () => api('POST', '/verify/send', {});
export const verifyEmail = (token) => api('POST', '/verify', { token });
export const forgotPassword = (email) => api('POST', '/password/forgot', { email });
export async function resetPassword(token, password) {
  const { user } = await api('POST', '/password/reset', { token, password });
  await startFresh();
  setAccount(user);
}
export const changePassword = (current, password) => api('POST', '/password/change', { current, password });

export async function setStorage(storage) {
  const { user } = await api('POST', '/account/storage', { storage });
  setAccount(user);
}

/** @param {string|null} photo a small JPEG data URL, or null to remove it */
export async function setPhoto(photo) {
  const { user } = await api('POST', '/account/photo', { photo });
  setAccount(user);
}

export async function deleteAccount(password) {
  await api('POST', '/account/delete', { password });
  await db.clearAll();
  localStorage.removeItem('ic.sync.cursor');
  setAccount(null);
}

export const exportUrl = '/api/account/export';

// ---------- sync ----------

const wire = ({ _dirty, blob, ...rest }) => rest;

async function push() {
  for (const store of STORES) {
    const dirty = (await db.dirty(store)).filter((r) => r.deleted || !isLocalOnly(r));
    for (let i = 0; i < dirty.length; i += 200) {
      const batch = dirty.slice(i, i + 200);
      // Upload screenshot files before the records that point at them.
      if (store === 'images') {
        for (const r of batch) {
          if (r.deleted || !r.blob) continue;
          const res = await fetch(`/api/images/${encodeURIComponent(r.id)}`, {
            method: 'PUT',
            credentials: 'same-origin',
            headers: { 'Content-Type': r.file ? 'application/octet-stream' : r.blob.type || 'image/jpeg', 'X-Idea-Catcher': '1' },
            body: r.blob,
          });
          if (!res.ok) throw new Error(`Image upload failed (${res.status})`);
        }
      }
      await api('POST', '/sync/push', {
        changes: batch.map((r) => ({ store, id: r.id, updatedAt: r.updatedAt || Date.now(), deleted: !!r.deleted, data: r.deleted ? null : wire(r) })),
      });
      // Clear the flag only if the record wasn't edited again meanwhile.
      for (const r of batch) {
        const now = await db.getRaw(store, r.id);
        if (now && now.updatedAt === r.updatedAt) await db.putRaw(store, { ...now, _dirty: 0, updatedAt: now.updatedAt || Date.now() });
      }
    }
  }
}

async function pull() {
  let cursor = Number(localStorage.getItem('ic.sync.cursor')) || 0;
  let applied = 0;
  for (;;) {
    const { changes, cursor: next, more } = await api('GET', `/sync/pull?since=${cursor}`);
    for (const c of changes) {
      const local = await db.getRaw(c.store, c.id);
      if (local?._dirty && local.updatedAt > c.updatedAt) continue; // our newer edit uploads next time
      if (c.deleted) {
        await db.putRaw(c.store, { id: c.id, projectId: local?.projectId, deleted: true, updatedAt: c.updatedAt, _dirty: 0 });
      } else {
        const rec = { ...c.data, updatedAt: c.updatedAt, _dirty: 0 };
        if (c.store === 'images') {
          rec.blob = local?.blob;
          // `blobAt` changes when a drawing is edited, so its picture is downloaded again.
          if (!rec.blob || local.blobAt !== rec.blobAt) {
            const res = await fetch(`/api/images/${encodeURIComponent(c.id)}?v=${rec.blobAt || 0}`, { credentials: 'same-origin' });
            if (res.ok) rec.blob = await res.blob();
            else if (res.status !== 404) throw new Error(`Image download failed (${res.status})`); // the next sync tries again
          }
        }
        await db.putRaw(c.store, rec);
      }
      applied++;
    }
    cursor = next;
    localStorage.setItem('ic.sync.cursor', String(cursor));
    if (!more) break;
  }
  return applied;
}

let running = null;
let onRemoteChange = () => {};
export const onSynced = (fn) => (onRemoteChange = fn);

export async function syncNow({ throwOnError = false } = {}) {
  if (!account || account.storage !== 'cloud' || !navigator.onLine) return;
  if (running) return running;
  syncState.syncing = true;
  running = (async () => {
    try {
      await push();
      const applied = await pull();
      syncState.lastSync = Date.now();
      syncState.error = '';
      localStorage.setItem('ic.sync.last', String(syncState.lastSync));
      if (applied) onRemoteChange(applied);
    } catch (e) {
      syncState.error = e.message || String(e);
      if (e.status === 401) setAccount(null); // signed out elsewhere (e.g. password reset)
      if (throwOnError) throw e;
    } finally {
      syncState.syncing = false;
      running = null;
      stateListeners.forEach((fn) => fn(syncState));
    }
  })();
  return running;
}

let timer;
export function syncSoon(ms = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow(), ms);
}

export function startAutoSync() {
  db.onChange(() => syncSoon());
  addEventListener('online', () => syncSoon(0));
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && syncSoon(0));
  setInterval(() => document.visibilityState === 'visible' && syncNow(), 60_000);
  syncSoon(0);
}
