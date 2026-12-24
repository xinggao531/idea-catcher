// Encrypts saved settings (they contain people's AI keys) with AES-256-GCM, so
// a copy of the database alone doesn't reveal them. The encryption key comes
// from the SETTINGS_KEY secret if set, otherwise from a file made on first use
// next to the database.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

export function openSecrets(file) {
  try {
    writeFileSync(file, randomBytes(32), { flag: 'wx', mode: 0o600 });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
  }
  const fileKey = readFileSync(file);
  if (fileKey.length !== 32) throw new Error(`${file} is damaged`);
  const envKey = process.env.SETTINGS_KEY && createHash('sha256').update(process.env.SETTINGS_KEY).digest();
  const keys = envKey ? [envKey, fileKey] : [fileKey]; // the first encrypts; all are tried to decrypt

  return {
    /** `owner` ties the text to one user, so it can't be moved to another's row. */
    seal(text, owner) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', keys[0], iv).setAAD(Buffer.from(owner));
      const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]);
    },
    open(sealed, owner) {
      const b = Buffer.from(sealed);
      for (const key of keys) {
        try {
          const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)).setAAD(Buffer.from(owner)).setAuthTag(b.subarray(12, 28));
          return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
        } catch {}
      }
      return null;
    },
  };
}
