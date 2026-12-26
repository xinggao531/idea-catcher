// Starts the real server on a temporary database and exercises the API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const PORT = 18000 + Math.floor(Math.random() * 1000);
const BASE = `http://localhost:${PORT}`;
const dir = mkdtempSync(join(tmpdir(), 'ic-test-'));
let proc;
let log = '';

before(async () => {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(here, '..', 'src', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: join(dir, 'test.db'), RESEND_API_KEY: '' },
  });
  proc.stdout.on('data', (d) => (log += d));
  proc.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start\n${log}`);
});

after(() => {
  proc.kill();
  rmSync(dir, { recursive: true, force: true });
});

// A tiny cookie-keeping client, one per "device".
let ipCounter = 1;
function client() {
  let cookie = '';
  const ip = `10.0.0.${ipCounter++}`;
  return async (method, path, body, headers = {}) => {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body !== undefined && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'X-Idea-Catcher': '1' } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        'Fly-Client-IP': ip,
        ...headers,
      },
      body: body instanceof Uint8Array ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), headers: res.headers };
  };
}

const lastLink = (kind) => {
  const m = [...log.matchAll(new RegExp(`#/${kind}/([\\w-]+)`, 'g'))];
  return m.at(-1)?.[1];
};

test('serves the app but never server files', async () => {
  const api = client();
  assert.equal((await api('GET', '/')).status, 200);
  assert.equal((await api('GET', '/app.js')).status, 200);
  assert.equal((await api('GET', '/server/src/index.js')).status, 404);
  assert.equal((await api('GET', '/.git/config')).status, 404);
  assert.equal((await api('GET', '/../server/package.json')).status, 404);
  assert.match((await api('GET', '/')).headers.get('content-security-policy'), /default-src 'self'/);
});

test('every offline app file is in the Docker image', async () => {
  const root = new URL('../../', import.meta.url);
  const shell = (await readFile(new URL('sw.js', root), 'utf8')).match(/SHELL = \[([^\]]*)\]/)[1];
  const docker = await readFile(new URL('Dockerfile', root), 'utf8');
  for (const [, file] of shell.matchAll(/'([\w-]+\.\w+)'/g)) assert.ok(docker.includes(` ${file} `), `${file} is missing from the Dockerfile`);
});

test('sign up, verify, log out, log in', async () => {
  const api = client();
  assert.equal((await api('POST', '/api/signup', { email: 'Eva@Example.com', password: 'short' })).status, 400);
  const r = await api('POST', '/api/signup', { email: 'Eva@Example.com', password: 'correct horse battery' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.verified, false);
  assert.equal((await api('POST', '/api/signup', { email: 'eva@example.com', password: 'another password' })).status, 409);

  const token = lastLink('verify');
  assert.ok(token, 'verification link logged');
  assert.equal((await api('POST', '/api/verify', { token })).status, 200);
  assert.equal((await api('POST', '/api/verify', { token })).status, 400, 'link is single-use');
  assert.equal((await api('GET', '/api/me')).body.user.verified, true);

  await api('POST', '/api/logout', {});
  assert.equal((await api('GET', '/api/me')).body.user, null);
  assert.equal((await api('POST', '/api/login', { email: 'eva@example.com', password: 'wrong password!' })).status, 401);
  assert.equal((await api('POST', '/api/login', { email: 'nobody@example.com', password: 'whatever123' })).status, 401);
  assert.equal((await api('POST', '/api/login', { email: 'EVA@example.com', password: 'correct horse battery' })).status, 200);
});

test('requests from other sites are refused', async () => {
  const api = client();
  assert.equal((await api('POST', '/api/login', { email: 'a@b.co', password: 'x' }, { 'X-Idea-Catcher': '' })).status, 403);
  assert.equal((await api('POST', '/api/login', { email: 'a@b.co', password: 'x' }, { Origin: 'https://evil.example' })).status, 403);
});

test('sync between two devices, with images, deletes and last-write-wins', async () => {
  const phone = client();
  const laptop = client();
  await phone('POST', '/api/signup', { email: 'sync@example.com', password: 'sync password 1' });
  await laptop('POST', '/api/login', { email: 'sync@example.com', password: 'sync password 1' });

  const push = await phone('POST', '/api/sync/push', {
    changes: [
      { store: 'projects', id: 'p1', updatedAt: 1000, deleted: false, data: { id: 'p1', name: 'Wedding' } },
      { store: 'notes', id: 'n1', updatedAt: 1000, deleted: false, data: { id: 'n1', projectId: 'p1', text: 'peonies' } },
      { store: 'images', id: 'i1', updatedAt: 1000, deleted: false, data: { id: 'i1', projectId: 'p1' } },
      { store: 'secrets', id: 'x', updatedAt: 1, data: {} },
    ],
  });
  assert.equal(push.body.accepted, 3, 'unknown store ignored');
  const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  assert.equal((await phone('PUT', '/api/images/i1', png, { 'Content-Type': 'image/png' })).status, 200);

  const pull = await laptop('GET', '/api/sync/pull?since=0');
  assert.equal(pull.body.changes.length, 3);
  const img = await laptop('GET', '/api/images/i1');
  assert.deepEqual([...img.body], [...png]);

  // An older edit loses; a newer one wins.
  await laptop('POST', '/api/sync/push', { changes: [{ store: 'notes', id: 'n1', updatedAt: 500, data: { id: 'n1', text: 'old' } }] });
  await laptop('POST', '/api/sync/push', { changes: [{ store: 'notes', id: 'n1', updatedAt: 2000, data: { id: 'n1', text: 'roses' } }] });
  const next = await phone('GET', `/api/sync/pull?since=${pull.body.cursor}`);
  assert.equal(next.body.changes.length, 1);
  assert.equal(next.body.changes[0].data.text, 'roses');

  // Deleting an image removes its file too.
  await phone('POST', '/api/sync/push', { changes: [{ store: 'images', id: 'i1', updatedAt: 3000, deleted: true }] });
  assert.equal((await laptop('GET', '/api/images/i1')).status, 404);

  // Another account sees nothing.
  const other = client();
  await other('POST', '/api/signup', { email: 'other@example.com', password: 'other password' });
  assert.equal((await other('GET', '/api/sync/pull?since=0')).body.changes.length, 0);
  assert.equal((await other('GET', '/api/images/i1')).status, 404);
  assert.equal((await client()('GET', '/api/sync/pull?since=0')).status, 401, 'signed-out request refused');
});

test('project boards and suggestions sync, and older apps are not sent them', async () => {
  const phone = client();
  const laptop = client();
  const other = client();
  await phone('POST', '/api/signup', { email: 'boards@example.com', password: 'correct horse battery' });
  await laptop('POST', '/api/login', { email: 'boards@example.com', password: 'correct horse battery' });
  await other('POST', '/api/signup', { email: 'other-boards@example.com', password: 'correct horse battery' });
  const changes = [
    { store: 'projects', id: 'p1', updatedAt: 10, data: { id: 'p1', name: 'France', type: 'video' } },
    { store: 'modules', id: 'p1:refs', updatedAt: 10, data: { id: 'p1:refs', projectId: 'p1', content: { items: [{ id: 'x', type: 'note', noteId: 'n1' }] } } },
    { store: 'suggestions', id: 'p1:n1', updatedAt: 10, data: { id: 'p1:n1', projectId: 'p1', noteId: 'n1', state: 'dismissed' } },
  ];
  assert.equal((await phone('POST', '/api/sync/push', { changes })).status, 200);
  const stores = (r) => r.body.changes.map((c) => c.store).sort();
  assert.deepEqual(stores(await laptop('GET', '/api/sync/pull?since=0&format=2')), ['modules', 'projects', 'suggestions']);
  assert.deepEqual(stores(await laptop('GET', '/api/sync/pull?since=0')), ['projects']);
  assert.deepEqual(stores(await other('GET', '/api/sync/pull?since=0&format=2')), []);
  assert.equal((await client()('GET', '/api/sync/pull?since=0&format=2')).status, 401);
  assert.equal((await phone('POST', '/api/sync/push', { changes: [{ store: 'users', id: 'x', updatedAt: 1, data: {} }] })).body.applied?.length || 0, 0);
});

test('forgot password does not reveal accounts, reset signs out other devices', async () => {
  const a = client();
  const b = client();
  await a('POST', '/api/signup', { email: 'reset@example.com', password: 'first password' });
  await b('POST', '/api/login', { email: 'reset@example.com', password: 'first password' });
  assert.deepEqual((await client()('POST', '/api/password/forgot', { email: 'missing@example.com' })).body, { ok: true });
  assert.deepEqual((await client()('POST', '/api/password/forgot', { email: 'reset@example.com' })).body, { ok: true });
  const token = lastLink('reset');
  const c = client();
  assert.equal((await c('POST', '/api/password/reset', { token, password: 'second password' })).status, 200);
  assert.equal((await b('GET', '/api/me')).body.user, null, 'other device signed out');
  assert.equal((await c('GET', '/api/me')).body.user.email, 'reset@example.com');
  assert.equal((await client()('POST', '/api/login', { email: 'reset@example.com', password: 'second password' })).status, 200);
});

test('export and delete account', async () => {
  const api = client();
  await api('POST', '/api/signup', { email: 'bye@example.com', password: 'goodbye password' });
  await api('POST', '/api/sync/push', { changes: [{ store: 'notes', id: 'n9', updatedAt: 1, data: { id: 'n9', text: 'mine' } }] });
  assert.equal((await api('POST', '/api/account/delete', { password: 'nope nope nope' })).status, 401);
  assert.equal((await api('POST', '/api/account/delete', { password: 'goodbye password' })).status, 200);
  assert.equal((await client()('POST', '/api/login', { email: 'bye@example.com', password: 'goodbye password' })).status, 401);
});

test('profile photo', async () => {
  const api = client();
  await api('POST', '/api/signup', { email: 'photo@example.com', password: 'smile for me please' });
  const photo = 'data:image/jpeg;base64,/9j/4AAQ';
  assert.equal((await api('POST', '/api/account/photo', { photo })).body.user.photo, photo);
  assert.equal((await api('GET', '/api/me')).body.user.photo, photo);
  for (const bad of ['data:image/svg+xml;base64,AAAA', 'https://example.com/a.jpg', 5, undefined, `data:image/jpeg;base64,${'A'.repeat(150_000)}`]) {
    assert.equal((await api('POST', '/api/account/photo', { photo: bad })).status, 400);
  }
  const train = 'icons/train-9.png';
  assert.equal((await api('POST', '/api/account/photo', { photo: train })).body.user.photo, train);
  for (const bad of ['icons/train-10.png', 'icons/train-0.png', '/icons/train-1.png', 'icons/train-1.png?x', 'https://example.com/icons/train-1.png', 'icons/../train-1.png']) {
    assert.equal((await api('POST', '/api/account/photo', { photo: bad })).status, 400);
  }
  assert.equal((await api('POST', '/api/account/photo', { photo: null })).body.user.photo, null);
  assert.equal((await client()('POST', '/api/account/photo', { photo })).status, 401);
});

test('settings are saved per account, encrypted', async () => {
  const api = client();
  assert.equal((await api('GET', '/api/account/settings')).status, 401);
  assert.equal((await api('POST', '/api/account/settings', { settings: {} })).status, 401);
  const who = { email: 'settings@example.com', password: 'remember my settings' };
  await api('POST', '/api/signup', who);
  assert.equal((await api('GET', '/api/account/settings')).body.settings, null);
  const settings = { provider: 'openai', keys: { openai: 'sk-very-secret-1234' }, models: { openai: 'gpt-x' }, lang: 'zh-CN', theme: 'plum', location: 'off' };
  assert.equal((await api('POST', '/api/account/settings', { settings: { ...settings, extra: 'dropped' } })).status, 200);
  const other = client();
  await other('POST', '/api/login', who);
  const got = await other('GET', '/api/account/settings');
  assert.deepEqual(got.body.settings, settings);
  assert.equal(got.headers.get('cache-control'), 'no-store');
  for (const bad of [null, 'x', { provider: 'nope' }, { keys: { openai: 'has space' } }, { keys: { openai: 'x'.repeat(501) } }, { lang: '<b>' }, { theme: 'neon' }, { location: 'on' }, { models: { gemini: 5 } }]) {
    assert.equal((await api('POST', '/api/account/settings', { settings: bad })).status, 400);
  }
  assert.deepEqual((await api('GET', '/api/account/settings')).body.settings, settings);

  const stranger = client();
  await stranger('POST', '/api/signup', { email: 'stranger@example.com', password: 'not my settings' });
  assert.equal((await stranger('GET', '/api/account/settings')).body.settings, null);

  for (const f of readdirSync(dir)) assert.ok(!readFileSync(join(dir, f)).includes('sk-very-secret'), `${f} shows the key`);
  assert.ok(!log.includes('sk-very-secret') && !JSON.stringify((await api('GET', '/api/me')).body).includes('sk-very-secret'));
  assert.equal(statSync(join(dir, 'settings.key')).mode & 0o777, 0o600);

  // Removing everything works, and deleting the account removes the row.
  await api('POST', '/api/account/settings', { settings: {} });
  assert.deepEqual((await api('GET', '/api/account/settings')).body.settings, { provider: '', keys: {}, models: {}, lang: '', theme: '', location: '' });
  await api('POST', '/api/account/delete', { password: who.password });
  await api('POST', '/api/signup', who);
  assert.equal((await api('GET', '/api/account/settings')).body.settings, null);
});

test('settings encryption survives adding SETTINGS_KEY later', async () => {
  const { openSecrets } = await import('../src/secrets.js');
  const f = join(dir, 'other.key');
  const old = openSecrets(f).seal('hello', 'me');
  assert.equal(openSecrets(f).open(old, 'me'), 'hello');
  assert.equal(openSecrets(f).open(old, 'you'), null);
  process.env.SETTINGS_KEY = 'a long secret';
  const both = openSecrets(f);
  assert.equal(both.open(old, 'me'), 'hello');
  const fresh = both.seal('again', 'me');
  assert.equal(both.open(fresh, 'me'), 'again');
  delete process.env.SETTINGS_KEY;
  assert.equal(openSecrets(f).open(fresh, 'me'), null);
});

test('files other than pictures are only served as downloads', async () => {
  const api = client();
  await api('POST', '/api/signup', { email: 'files@example.com', password: 'keep my files safe' });
  assert.equal((await api('PUT', '/api/images/f1', Buffer.from('<script>'), { 'Content-Type': 'text/html' })).status, 415);
  assert.equal((await api('PUT', '/api/images/f1', Buffer.from('<script>'), { 'Content-Type': 'application/octet-stream' })).status, 200);
  const res = await api('GET', '/api/images/f1');
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.equal(res.headers.get('content-disposition'), 'attachment');
});

test('login is rate limited', async () => {
  const api = client();
  let last;
  for (let i = 0; i < 10; i++) last = await api('POST', '/api/login', { email: 'limit@example.com', password: `guess number ${i}` });
  assert.equal(last.status, 429);
});
