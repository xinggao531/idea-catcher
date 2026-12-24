// The settings on the Account screen: AI provider, API keys, models and voice
// language. Signed in, the account's copy on the server is the one that counts;
// this device keeps a copy so sorting and recording also work offline. Guests
// only have the copy on this device.

import { PROVIDERS } from './ai.js';
import * as sync from './sync.js';

const SAVED = 'ic.settings.saved'; // { email, settings }: the account's copy as last seen here
const DEVICE = 'ic.settings.device'; // email of the account that keeps its settings on this device
const IDS = Object.keys(PROVIDERS);

const put = (k, v) => (v ? localStorage.setItem(k, v) : localStorage.removeItem(k));
const pick = (prefix) => Object.fromEntries(IDS.map((p) => [p, localStorage.getItem(prefix + p) || '']).filter(([, v]) => v));

/** What this device uses now. Empty values are left out of `keys` and `models`. */
export const current = () => ({
  provider: localStorage.getItem('ic.provider') || '',
  keys: pick('ic.key.'),
  models: pick('ic.model.'),
  lang: localStorage.getItem('ic.lang') || '',
});

function use(s) {
  put('ic.provider', s.provider);
  put('ic.lang', s.lang);
  for (const p of IDS) {
    put(`ic.key.${p}`, s.keys?.[p]);
    put(`ic.model.${p}`, s.models?.[p]);
  }
}

const text = (s) => JSON.stringify([s?.provider || '', s?.lang || '', IDS.map((p) => [s?.keys?.[p] || '', s?.models?.[p] || ''])]);
const same = (a, b) => text(a) === text(b);
const isEmpty = (s) => same(s, null);

function lastSaved() {
  try {
    return JSON.parse(localStorage.getItem(SAVED));
  } catch {
    return null;
  }
}

/** True when the signed-in user chose to keep settings on this device only. */
export function onDeviceOnly() {
  const email = sync.getAccount()?.email;
  return !!email && localStorage.getItem(DEVICE) === email;
}

/** True when the account has exactly what this device uses (or there is nothing to save). */
export function inAccount() {
  const saved = lastSaved();
  const mine = saved && saved.email === sync.getAccount()?.email ? saved.settings : null;
  return same(current(), mine);
}

let version = 0; // a download that started before a save must not undo it

/** Save to the account first, then use here. Throws, changing nothing, if the account can't be reached. */
export async function save(s, { deviceOnly = false } = {}) {
  const email = sync.getAccount()?.email;
  if (email && deviceOnly) {
    version++;
    localStorage.setItem(DEVICE, email);
    localStorage.removeItem(SAVED);
  } else if (email) {
    version++;
    await sync.putSettings(s);
    version++;
    if (sync.getAccount()?.email !== email) return;
    localStorage.setItem(SAVED, JSON.stringify({ email, settings: s }));
    localStorage.removeItem(DEVICE);
  }
  use(s);
}

/** Bring this device up to date with the account. Returns true if anything here changed. */
export async function refresh() {
  const email = sync.getAccount()?.email;
  if (!email || onDeviceOnly()) return false;
  const started = ++version;
  const remote = await sync.getSettings();
  if (started !== version || sync.getAccount()?.email !== email) return false;
  const before = current();
  const saved = lastSaved();
  // Settings that came from an account (this one or another) are replaced. Ones
  // typed here and never saved to an account only give way where they clash.
  // If the server has none, this account's copy here is kept so it can be saved again.
  const fromAccount = saved && same(before, saved.settings);
  const local = fromAccount && (remote || saved.email !== email) ? null : before;
  use({
    provider: remote?.provider || local?.provider,
    lang: remote?.lang || local?.lang,
    keys: { ...local?.keys, ...remote?.keys },
    models: { ...local?.models, ...remote?.models },
  });
  localStorage.setItem(SAVED, JSON.stringify({ email, settings: remote }));
  return !same(before, current());
}

/** On sign-out: take the account's settings off this device. Unsaved ones stay. */
export function forget({ all = false } = {}) {
  version++;
  const saved = lastSaved();
  if (all || (saved && !isEmpty(saved.settings) && same(current(), saved.settings))) {
    use({});
    for (const p of IDS) localStorage.removeItem(`ic.models.${p}`);
  }
  localStorage.removeItem(SAVED);
  if (all) localStorage.removeItem(DEVICE);
}
