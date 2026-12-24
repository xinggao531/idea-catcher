// SQLite storage for accounts and "Train of Thought cloud" notes, using Node's
// built-in node:sqlite (no native modules to compile).

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      pass_hash TEXT NOT NULL,
      email_verified_at INTEGER,
      storage TEXT NOT NULL DEFAULT 'cloud',
      created_at INTEGER NOT NULL
    );

    -- Only a SHA-256 of each session token is stored, so a copy of the
    -- database cannot be used to log in.
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);

    -- One-time email links (verify email, reset password), hashed the same way.
    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );

    -- Synced projects, notes and image metadata. "seq" increases on every
    -- write so a device can ask for "everything after seq N".
    CREATE TABLE IF NOT EXISTS records (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      store TEXT NOT NULL,
      id TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      data TEXT,
      seq INTEGER NOT NULL,
      PRIMARY KEY (user_id, store, id)
    );
    CREATE INDEX IF NOT EXISTS records_seq ON records(user_id, seq);

    CREATE TABLE IF NOT EXISTS image_blobs (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      mime TEXT NOT NULL,
      bytes BLOB NOT NULL,
      PRIMARY KEY (user_id, id)
    );

    -- AI provider, keys, models and voice language, encrypted (see secrets.js).
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      sealed BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
    INSERT OR IGNORE INTO counters VALUES ('seq', 0);
  `);
  // Added after the first release: a small profile photo (JPEG data URL).
  if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'photo')) db.exec('ALTER TABLE users ADD COLUMN photo TEXT');
  return db;
}

/** Run fn inside a transaction. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
