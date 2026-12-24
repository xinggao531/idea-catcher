// Train of Thought server: serves the web app and a small JSON API for accounts
// and "Train of Thought cloud" sync. Plain node:http, no framework.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, extname, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, tx } from './db.js';
import * as auth from './auth.js';
import { openSecrets } from './secrets.js';
import { sendEmail, linkEmail } from './email.js';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const PUBLIC_DIR = resolve(process.env.PUBLIC_DIR || join(here, '..', '..'));
const DB_PATH = process.env.DB_PATH || join(here, '..', 'data', 'idea-catcher.db');
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const PROD = process.env.NODE_ENV === 'production';

const db = openDb(DB_PATH);
const secrets = openSecrets(join(dirname(DB_PATH), 'settings.key'));
const STORES = new Set(['projects', 'notes', 'images']);
const COOKIE = 'ic_session';

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "connect-src 'self' https://api.anthropic.com https://api.openai.com https://generativelanguage.googleapis.com",
    "manifest-src 'self'",
    "worker-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; '),
  ...(PROD ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
};

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...(isBuf || typeof body === 'string' ? {} : { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }),
    ...headers,
  });
  res.end(payload);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'That upload is too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, limit = 64 * 1024) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'Expected JSON.');
  try {
    return JSON.parse((await readBody(req, limit)).toString('utf8') || '{}');
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, 'Invalid JSON.');
  }
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function sessionCookie(token, maxAgeSec) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${PROD ? '; Secure' : ''}`;
}

const clientIp = (req) =>
  req.headers['fly-client-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;

function limit(key, n, windowMs) {
  if (!auth.rateLimit(key, n, windowMs)) throw new HttpError(429, 'Too many attempts. Please wait a few minutes and try again.');
}

const publicUser = (u) => ({
  email: u.email,
  verified: !!u.email_verified_at,
  storage: u.storage,
  createdAt: u.created_at,
  photo: u.photo || null,
  emailConfigured: !!process.env.RESEND_API_KEY,
});

const AI_PROVIDERS = ['anthropic', 'openai', 'gemini'];

/** Keeps only known settings, and refuses values that can't be real ones. */
function cleanSettings(s) {
  const bad = () => new HttpError(400, "Those settings can't be saved. Check the API key and model, then try again.");
  if (!s || typeof s !== 'object') throw bad();
  const value = (v, pattern) => {
    if (v === undefined || v === null || v === '') return '';
    if (typeof v !== 'string' || !pattern.test(v)) throw bad();
    return v;
  };
  const perProvider = (o, pattern) => Object.fromEntries(AI_PROVIDERS.map((p) => [p, value(o?.[p], pattern)]).filter(([, v]) => v));
  return {
    provider: value(s.provider, new RegExp(`^(${AI_PROVIDERS.join('|')})$`)),
    keys: perProvider(s.keys, /^[\x21-\x7e]{1,500}$/),
    models: perProvider(s.models, /^[\x21-\x7e]{1,200}$/),
    lang: value(s.lang, /^[A-Za-z0-9-]{2,35}$/),
  };
}

function savedSettings(userId) {
  const row = db.prepare('SELECT sealed FROM user_settings WHERE user_id = ?').get(userId);
  const text = row && secrets.open(row.sealed, userId);
  if (row && !text) console.error('Saved settings could not be decrypted; was SETTINGS_KEY or settings.key changed?');
  return text ? JSON.parse(text) : null;
}

async function sendVerification(user) {
  const token = auth.createEmailToken(db, user.id, 'verify', 48 * 3600e3);
  const link = `${APP_URL}/#/verify/${token}`;
  return sendEmail({
    to: user.email,
    subject: 'Confirm your email for Train of Thought',
    ...linkEmail({
      heading: 'Confirm your email',
      body: 'Tap the button to confirm this email address for your Train of Thought account. The link works for 48 hours.',
      link,
      button: 'Confirm email',
      footer: "If you didn't create a Train of Thought account, you can ignore this email.",
    }),
  });
}

// ---------- API ----------

const routes = {
  'GET /api/health': () => ({ ok: true }),

  'GET /api/me': ({ user }) => ({ user: user ? publicUser(user) : null }),

  'POST /api/signup': async ({ req, res }) => {
    limit(`signup:${clientIp(req)}`, 5, 3600e3);
    const { email, password } = await readJson(req);
    const cleanEmail = String(email || '').trim();
    if (!auth.validEmail(cleanEmail)) throw new HttpError(400, 'Please enter a valid email address.');
    const problem = auth.passwordProblem(password);
    if (problem) throw new HttpError(400, problem);
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(cleanEmail)) {
      throw new HttpError(409, 'An account with this email already exists. Try signing in, or reset your password.');
    }
    const user = { id: auth.newId(), email: cleanEmail, pass_hash: await auth.hashPassword(password), storage: 'cloud', created_at: Date.now() };
    db.prepare('INSERT INTO users (id, email, pass_hash, storage, created_at) VALUES (?, ?, ?, ?, ?)').run(
      user.id,
      user.email,
      user.pass_hash,
      user.storage,
      user.created_at
    );
    await sendVerification(user);
    const token = auth.createSession(db, user.id);
    res.setHeader('Set-Cookie', sessionCookie(token, auth.SESSION_DAYS * 86400));
    return { user: publicUser(user) };
  },

  'POST /api/login': async ({ req, res }) => {
    const { email, password } = await readJson(req);
    const cleanEmail = String(email || '').trim().toLowerCase();
    limit(`login-ip:${clientIp(req)}`, 20, 15 * 60e3);
    limit(`login-email:${cleanEmail}`, 8, 15 * 60e3);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    if (!user) {
      await auth.burnPasswordCheck(String(password || 'x'));
      throw new HttpError(401, 'Wrong email or password.');
    }
    if (!(await auth.verifyPassword(String(password || ''), user.pass_hash))) throw new HttpError(401, 'Wrong email or password.');
    const token = auth.createSession(db, user.id);
    res.setHeader('Set-Cookie', sessionCookie(token, auth.SESSION_DAYS * 86400));
    return { user: publicUser(user) };
  },

  'POST /api/logout': ({ req, res }) => {
    auth.deleteSession(db, cookies(req)[COOKIE]);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return { ok: true };
  },

  'POST /api/verify/send': async ({ user, req }) => {
    requireUser(user);
    limit(`verify-send:${user.id}`, 3, 3600e3);
    if (user.email_verified_at) return { ok: true, alreadyVerified: true };
    const { sent } = await sendVerification(user);
    return { ok: true, sent };
  },

  'POST /api/verify': async ({ req }) => {
    limit(`verify:${clientIp(req)}`, 20, 3600e3);
    const { token } = await readJson(req);
    const userId = auth.consumeEmailToken(db, token, 'verify');
    if (!userId) throw new HttpError(400, 'This link has expired or was already used. Send a new one from your Account page.');
    db.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?').run(Date.now(), userId);
    return { ok: true };
  },

  'POST /api/password/forgot': async ({ req }) => {
    limit(`forgot-ip:${clientIp(req)}`, 10, 3600e3);
    const { email } = await readJson(req);
    const cleanEmail = String(email || '').trim().toLowerCase();
    limit(`forgot:${cleanEmail}`, 3, 3600e3);
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
    // Same answer whether or not the account exists, so this can't be used to
    // find out who has an account.
    if (user) {
      const token = auth.createEmailToken(db, user.id, 'reset', 3600e3);
      await sendEmail({
        to: user.email,
        subject: 'Reset your Train of Thought password',
        ...linkEmail({
          heading: 'Reset your password',
          body: 'Tap the button to choose a new password. The link works for 1 hour.',
          link: `${APP_URL}/#/reset/${token}`,
          button: 'Choose a new password',
          footer: "If you didn't ask for this, you can ignore this email; your password hasn't changed.",
        }),
      });
    }
    return { ok: true };
  },

  'POST /api/password/reset': async ({ req, res }) => {
    limit(`reset:${clientIp(req)}`, 10, 3600e3);
    const { token, password } = await readJson(req);
    const problem = auth.passwordProblem(password);
    if (problem) throw new HttpError(400, problem);
    const userId = auth.consumeEmailToken(db, token, 'reset');
    if (!userId) throw new HttpError(400, 'This link has expired or was already used. Ask for a new one.');
    const hash = await auth.hashPassword(password);
    tx(db, () => {
      db.prepare('UPDATE users SET pass_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?').run(hash, Date.now(), userId);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId); // sign out everywhere
    });
    const session = auth.createSession(db, userId);
    res.setHeader('Set-Cookie', sessionCookie(session, auth.SESSION_DAYS * 86400));
    return { user: publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId)) };
  },

  'POST /api/password/change': async ({ user, req, res }) => {
    requireUser(user);
    limit(`change:${user.id}`, 5, 15 * 60e3);
    const { current, password } = await readJson(req);
    if (!(await auth.verifyPassword(String(current || ''), user.pass_hash))) throw new HttpError(401, 'Your current password is wrong.');
    const problem = auth.passwordProblem(password);
    if (problem) throw new HttpError(400, problem);
    const hash = await auth.hashPassword(password);
    tx(db, () => {
      db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hash, user.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    });
    res.setHeader('Set-Cookie', sessionCookie(auth.createSession(db, user.id), auth.SESSION_DAYS * 86400));
    return { ok: true };
  },

  'POST /api/account/storage': async ({ user, req }) => {
    requireUser(user);
    const { storage } = await readJson(req);
    if (!['cloud', 'device'].includes(storage)) throw new HttpError(400, 'Unknown storage option.');
    db.prepare('UPDATE users SET storage = ? WHERE id = ?').run(storage, user.id);
    return { user: publicUser({ ...user, storage }) };
  },

  'POST /api/account/photo': async ({ user, req }) => {
    requireUser(user);
    const { photo } = await readJson(req, 200 * 1024);
    // Their own small picture, or the path of one of the app's nine trains.
    if (photo !== null && !(typeof photo === 'string' && photo.length <= 150_000 && /^(data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}|icons\/train-[1-9]\.png)$/.test(photo))) {
      throw new HttpError(400, "That photo can't be used. Try another one.");
    }
    db.prepare('UPDATE users SET photo = ? WHERE id = ?').run(photo, user.id);
    return { user: publicUser({ ...user, photo }) };
  },

  // The app calls the AI companies from the browser, so it needs the keys back.
  'GET /api/account/settings': ({ user }) => {
    requireUser(user);
    return { settings: savedSettings(user.id) };
  },

  'POST /api/account/settings': async ({ user, req }) => {
    requireUser(user);
    const settings = cleanSettings((await readJson(req)).settings);
    db.prepare(
      'INSERT INTO user_settings (user_id, sealed, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET sealed = excluded.sealed, updated_at = excluded.updated_at'
    ).run(user.id, secrets.seal(JSON.stringify(settings), user.id), Date.now());
    return { ok: true };
  },

  'GET /api/account/export': ({ user, res }) => {
    requireUser(user);
    const records = db.prepare('SELECT store, id, updated_at, data FROM records WHERE user_id = ? AND deleted = 0').all(user.id);
    const images = db.prepare('SELECT id, mime, bytes FROM image_blobs WHERE user_id = ?').all(user.id);
    const { keys, ...settings } = savedSettings(user.id) || {}; // keys stay out: this file gets shared and stored anywhere
    const out = {
      app: 'idea-catcher',
      version: 1,
      exportedAt: new Date().toISOString(),
      account: { email: user.email, createdAt: new Date(user.created_at).toISOString(), photo: user.photo || null },
      settings: { ...settings, apiKeysSavedFor: Object.keys(keys || {}) },
      projects: [],
      notes: [],
      images: [],
    };
    const blobs = new Map(images.map((i) => [i.id, i]));
    for (const r of records) {
      const data = JSON.parse(r.data);
      if (r.store === 'images') {
        const b = blobs.get(r.id);
        out.images.push({ ...data, dataURL: b ? `data:${b.mime};base64,${Buffer.from(b.bytes).toString('base64')}` : null });
      } else out[r.store].push(data);
    }
    res.setHeader('Content-Disposition', `attachment; filename="train-of-thought-account-${new Date().toISOString().slice(0, 10)}.json"`);
    return out;
  },

  'POST /api/account/delete': async ({ user, req, res }) => {
    requireUser(user);
    limit(`delete:${user.id}`, 5, 15 * 60e3);
    const { password } = await readJson(req);
    if (!(await auth.verifyPassword(String(password || ''), user.pass_hash))) throw new HttpError(401, 'Your password is wrong.');
    // ON DELETE CASCADE removes sessions, tokens, notes and images.
    db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    return { ok: true };
  },

  // ----- sync: last write wins per record, by the device's updatedAt -----

  'GET /api/sync/pull': ({ user, url }) => {
    requireUser(user);
    const since = Number(url.searchParams.get('since') || 0);
    const rows = db
      .prepare('SELECT store, id, updated_at, deleted, data, seq FROM records WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT 501')
      .all(user.id, since);
    const more = rows.length > 500;
    const page = rows.slice(0, 500);
    return {
      changes: page.map((r) => ({ store: r.store, id: r.id, updatedAt: r.updated_at, deleted: !!r.deleted, data: r.data ? JSON.parse(r.data) : null })),
      cursor: page.length ? page[page.length - 1].seq : since,
      more,
    };
  },

  'POST /api/sync/push': async ({ user, req }) => {
    requireUser(user);
    const { changes } = await readJson(req, 4 * 1024 * 1024);
    if (!Array.isArray(changes) || changes.length > 500) throw new HttpError(400, 'Send between 1 and 500 changes at a time.');
    let accepted = 0;
    tx(db, () => {
      const get = db.prepare('SELECT updated_at FROM records WHERE user_id = ? AND store = ? AND id = ?');
      const upsert = db.prepare(
        `INSERT INTO records (user_id, store, id, updated_at, deleted, data, seq) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, store, id) DO UPDATE SET updated_at = excluded.updated_at, deleted = excluded.deleted, data = excluded.data, seq = excluded.seq`
      );
      const bump = db.prepare("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value");
      for (const c of changes) {
        if (!STORES.has(c.store) || typeof c.id !== 'string' || c.id.length > 100 || !Number.isFinite(c.updatedAt)) continue;
        const data = c.deleted ? null : JSON.stringify(c.data ?? {});
        if (data && data.length > 200_000) continue;
        const existing = get.get(user.id, c.store, c.id);
        if (existing && existing.updated_at > c.updatedAt) continue; // a newer edit already won
        upsert.run(user.id, c.store, c.id, c.updatedAt, c.deleted ? 1 : 0, data, bump.get().value);
        if (c.deleted && c.store === 'images') db.prepare('DELETE FROM image_blobs WHERE user_id = ? AND id = ?').run(user.id, c.id);
        accepted++;
      }
    });
    return { accepted };
  },
};

function requireUser(user) {
  if (!user) throw new HttpError(401, 'Please sign in.');
}

const IMAGE_ROUTE = /^\/api\/images\/([\w-]{1,100})$/;

async function imageRoute({ req, res, user, id }) {
  requireUser(user);
  if (req.method === 'PUT') {
    const mime = String(req.headers['content-type'] || '');
    // Pictures keep their type; every other file arrives, and is served, as plain bytes the browser won't open.
    if (!/^(image\/(jpeg|png|webp|gif)|application\/octet-stream)$/.test(mime)) throw new HttpError(415, 'Unsupported file type.');
    const bytes = await readBody(req, 8 * 1024 * 1024);
    db.prepare(
      'INSERT INTO image_blobs (user_id, id, mime, bytes) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, id) DO UPDATE SET mime = excluded.mime, bytes = excluded.bytes'
    ).run(user.id, id, mime, bytes);
    return send(res, 200, { ok: true });
  }
  if (req.method === 'GET') {
    const row = db.prepare('SELECT mime, bytes FROM image_blobs WHERE user_id = ? AND id = ?').get(user.id, id);
    if (!row) throw new HttpError(404, 'Not found.');
    return send(res, 200, Buffer.from(row.bytes), {
      'Content-Type': row.mime,
      'Cache-Control': 'private, max-age=31536000, immutable',
      ...(row.mime.startsWith('image/') ? {} : { 'Content-Disposition': 'attachment' }),
    });
  }
  throw new HttpError(405, 'Method not allowed.');
}

async function handleApi(req, res, url) {
  // State-changing requests must come from this site: a custom header (which
  // other sites can't send without permission) plus a matching Origin.
  if (req.method !== 'GET') {
    if (req.headers['x-idea-catcher'] !== '1') throw new HttpError(403, 'Forbidden.');
    const origin = req.headers.origin;
    if (origin && new URL(origin).host !== req.headers.host) throw new HttpError(403, 'Forbidden.');
  }
  const user = auth.userForSession(db, cookies(req)[COOKIE]);
  const img = url.pathname.match(IMAGE_ROUTE);
  if (img) return imageRoute({ req, res, user, id: img[1] });
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) throw new HttpError(404, 'Not found.');
  const out = await handler({ req, res, url, user });
  if (!res.headersSent) send(res, 200, out);
}

// ---------- static files (only the app's own files, never server code) ----------

const STATIC = /^\/(?:[\w-]+\.(?:html|js|css|webmanifest)|icons\/[\w.-]+\.png|vendor\/[\w.-]+\.js)$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};

async function handleStatic(req, res, url) {
  const path = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!STATIC.test(path)) throw new HttpError(404, 'Not found.');
  const file = join(PUBLIC_DIR, path);
  try {
    if (!(await stat(file)).isFile()) throw new Error();
  } catch {
    throw new HttpError(404, 'Not found.');
  }
  const ext = extname(file);
  send(res, 200, await readFile(file), {
    'Content-Type': TYPES[ext],
    'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache',
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else if (req.method === 'GET' || req.method === 'HEAD') await handleStatic(req, res, url);
    else throw new HttpError(405, 'Method not allowed.');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong on the server.' : e.message });
    else res.end();
  }
});

server.listen(PORT, () => console.log(`Train of Thought listening on :${PORT} (db ${DB_PATH})`));

// Remove expired sessions and email links once an hour.
setInterval(() => {
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare('DELETE FROM email_tokens WHERE expires_at < ?').run(now);
}, 3600e3).unref();

for (const sig of ['SIGTERM', 'SIGINT']) {
  process.on(sig, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
