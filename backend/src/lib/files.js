import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { config } from '../config.js';
import { db } from '../db.js';
import { decrypt, encrypt } from './crypto.js';
import { badRequest, notFound } from './http.js';

const TYPES = {
  pdf: { mime: 'application/pdf', matches: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  jpg: { mime: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
};
const detect = (buffer) => Object.keys(TYPES).find((ext) => TYPES[ext].matches(buffer));

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 40, fieldSize: 20_000, parts: 45 },
}).single('file');

const PART = 1024 * 1024;
/** Where the encrypted bytes are kept: a folder, or the database for hosts that lose their disk at every restart. */
const STORES = {
  disk: {
    async write(stored, bytes) {
      const file = path.join(config.uploadDir, stored);
      await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await fs.writeFile(file, bytes, { mode: 0o600, flag: 'wx' });
    },
    read: (stored) => fs.readFile(path.join(config.uploadDir, stored)).catch(() => null),
    remove: (stored) => fs.rm(path.join(config.uploadDir, stored), { force: true }),
  },
  database: {
    write: (stored, bytes) => db.tx(async (t) => {
      for (let part = 0; part * PART < bytes.length; part += 1) {
        await t.query('INSERT INTO stored_files (name, part, data) VALUES (?,?,?)', [stored, part, bytes.subarray(part * PART, (part + 1) * PART)]);
      }
    }),
    async read(stored) {
      const parts = await db.query('SELECT data FROM stored_files WHERE name = ? ORDER BY part', [stored]);
      return parts.length ? Buffer.concat(parts.map((p) => p.data)) : null;
    },
    remove: (stored) => db.query('DELETE FROM stored_files WHERE name = ?', [stored]),
  },
};
const store = STORES[config.FILE_STORE];
export const readStored = store.read;

/** Type comes from the bytes and the name is ours: client filenames and content types are never used. */
export async function storeUpload(file, kind, allowed = ['pdf', 'jpg']) {
  if (!file?.buffer?.length) throw badRequest('File is required.');
  const ext = detect(file.buffer);
  if (!allowed.includes(ext)) throw badRequest(`Invalid file. Allowed types: ${allowed.join(', ').toUpperCase()}.`);
  const name = `${crypto.randomUUID()}.${ext}`;
  await store.write(`${kind}/${name}`, encrypt(file.buffer, name));
  return `${kind}/${name}`;
}

export const discardUpload = store.remove;

/** basename() means a stored path, old or new, can only ever resolve inside the configured folders. */
export async function sendStored(res, stored, kind) {
  const name = path.basename((stored ?? '').replaceAll('\\', '/'));
  if (!name) throw notFound('This record has no document.');
  const places = [() => store.read(`${kind}/${name}`), ...config.legacyUploadDirs.map((dir) => () => fs.readFile(path.join(dir, name)).catch(() => null))];
  for (const read of places) {
    const raw = await read();
    if (!raw) continue;
    const buffer = decrypt(raw, name);
    const ext = detect(buffer);
    if (!ext) throw notFound('Document is not viewable.');
    res.set({
      'Content-Type': TYPES[ext].mime,
      'Content-Disposition': `inline; filename="ashlar-document.${ext}"`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    });
    return res.send(buffer);
  }
  throw notFound('Document not found.');
}

/** Clients get an authorised URL, never a disk path. */
export const fileUrl = (kind, id, stored) => {
  if (!stored) return null;
  const ext = path.extname(stored).toLowerCase() === '.pdf' ? 'pdf' : 'jpg';
  return `/api/files/${kind}/${id}/document.${ext}`;
};
