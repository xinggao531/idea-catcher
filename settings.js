// The settings on the Account screen: AI provider, API keys, models, voice
// language, theme and whether thoughts get a location. Signed in, they always live in the account, whatever the user chose
// for their notes. This device keeps a copy of everything except the API keys,
// so recording also works offline; the keys are only held in memory while the
// app is open. Without an account there is just the copy on this device.

import { PROVIDERS, useSessionKeys, getKey } from './ai.js';
import * as sync from './sync.js';

const SAVED = 'ic.settings.saved'; // { email, settings }: the account's copy as last seen here, without keys
const IDS = Object.keys(PROVIDERS);

const put = (k, v) => (v ? localStorage.setItem(k, v) : localStorage.removeItem(k));
const pick = (read) => Object.fromEntries(IDS.map((p) => [p, read(p) || '']).filter(([, v]) => v));
const storedKeys = () => pick((p) => localStorage.getItem(`ic.key.${p}`));
const storeKeys = (keys) => IDS.forEach((p) => put(`ic.key.${p}`, keys[p]));

/** What this device uses now. Empty values are left out of `keys` and `models`. */
export const current = () => ({
  provider: localStorage.getItem('ic.provider') || '',
  keys: pick(getKey),
  models: pick((p) => localStorage.getItem(`ic.model.${p}`)),
  lang: localStorage.getItem('ic.lang') || '',
  theme: localStorage.getItem('ic.theme') || '',
  location: localStorage.getItem('ic.location') || '', // 'off', or on
});

function storePrefs(s) {
  put('ic.provider', s.provider);
  put('ic.lang', s.lang);
  put('ic.theme', s.theme);
  put('ic.location', s.location);
  for (const p of IDS) put(`ic.model.${p}`, s.models?.[p]);
}

const text = (s) => JSON.stringify([s?.provider || '', s?.lang || '', s?.theme || '', s?.location || '', IDS.map((p) => s?.models?.[p] || '')]);
const samePrefs = (a, b) => text(a) === text(b);
const same = (a, b) => samePrefs(a, b) && IDS.every((p) => (a?.keys?.[p] || '') === (b?.keys?.[p] || ''));

function lastSaved() {
  try {
    return JSON.parse(localStorage.getItem(SAVED));
  } catch {
    return null;
  }
}

let owner = null; // email of the account whose settings are loaded
sync.onAccountChange((account) => {
  if (account?.email === owner) return;
  owner = null;
  useSessionKeys(null);
});

/** False while a signed-in user's settings, and so their keys, haven't arrived yet. */
export const loaded = () => !sync.getAccount() || owner === sync.getAccount().email;

/** Use the account's settings here: keys in memory, the rest also on the device. */
function useAccount(email, s) {
  owner = email;
  useSessionKeys(s.keys);
  storePrefs(s);
  localStorage.setItem(SAVED, JSON.stringify({ email, settings: { ...s, keys: undefined } }));
}

let version = 0; // a download that started before a save must not undo it

/** Save to the account, or on this device without one. Throws, changing nothing, if the account can't be reached. */
export async function save(s) {
  const email = sync.getAccount()?.email;
  version++;
  if (!email) {
    storePrefs(s);
    storeKeys(s.keys);
    return;
  }
  await sync.putSettings(s);
  version++;
  if (sync.getAccount()?.email !== email) return;
  useAccount(email, s);
  storeKeys({});
}

/**
 * Bring this device up to date with the account, and move settings the account
 * doesn't have yet into it. Returns true if the screen should be redrawn.
 */
export async function refresh() {
  const email = sync.getAccount()?.email;
  if (!email) return false;
  const started = ++version;
  const remote = await sync.getSettings();
  if (started !== version || sync.getAccount()?.email !== email) return false;
  const first = !loaded();
  const before = current();
  const saved = lastSaved();
  // Settings that came from an account (this one or another) are replaced. Ones
  // never saved to an account are added to it, but give way where they clash.
  const replace = saved && samePrefs(before, saved.settings) && (remote || saved.email !== email);
  const local = replace ? null : before;
  // Earlier versions kept keys on the device, with a copy in SAVED if they came from an account.
  const stored = storedKeys();
  const unsavedKeys = pick((p) => (stored[p] !== saved?.settings?.keys?.[p] ? stored[p] : ''));
  const now = {
    provider: remote?.provider || local?.provider || '',
    lang: remote?.lang || local?.lang || '',
    theme: remote?.theme || local?.theme || '',
    location: remote?.location || local?.location || '',
    keys: { ...(remote ? {} : before.keys), ...unsavedKeys, ...remote?.keys },
    models: { ...local?.models, ...remote?.models },
  };
  if (!remote && saved && saved.email !== email) now.keys = unsavedKeys; // another account's keys stay out
  let moved = true;
  if (!same(now, remote)) moved = await sync.putSettings(now).then(() => true, () => false);
  if (started !== version || sync.getAccount()?.email !== email) return false;
  useAccount(email, now);
  if (moved) storeKeys({}); // otherwise keep them here, and try again next time
  localStorage.removeItem('ic.settings.device'); // from an earlier version
  return first || !same(before, now);
}

/** On sign-out: take the account's settings off this device. Ones that never reached the account stay. */
export function forget({ all = false } = {}) {
  version++;
  const saved = lastSaved();
  if (all || (saved && samePrefs(current(), saved.settings))) {
    storePrefs({});
    for (const p of IDS) localStorage.removeItem(`ic.models.${p}`);
  }
  if (all) storeKeys({});
  localStorage.removeItem(SAVED);
}
