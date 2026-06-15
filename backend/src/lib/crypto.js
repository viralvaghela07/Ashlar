import crypto from 'node:crypto';
import { config } from '../config.js';

// AES-256-GCM. `context` is authenticated too, so ciphertext moved to another file or column is rejected.
const MAGIC = Buffer.from('MVE1');
const TEXT_PREFIX = 'enc:v1:';
const key = config.DATA_ENCRYPTION_KEY;
export const encryptionEnabled = Boolean(key);

export const isEncrypted = (buffer) => buffer.subarray(0, 4).equals(MAGIC);

export function encrypt(buffer, context) {
  if (!key) return buffer; // development without a key; production refuses to start
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(buffer), cipher.final()]);
  return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

/** Data written before encryption was introduced is returned as it is. */
export function decrypt(buffer, context) {
  if (!isEncrypted(buffer)) return buffer;
  if (!key) throw new Error('DATA_ENCRYPTION_KEY is required to read encrypted data');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, buffer.subarray(4, 16), { authTagLength: 16 })
    .setAAD(Buffer.from(context)).setAuthTag(buffer.subarray(16, 32));
  return Buffer.concat([decipher.update(buffer.subarray(32)), decipher.final()]);
}

export const isEncryptedText = (value) => Boolean(value?.startsWith(TEXT_PREFIX));
export const encryptText = (value, context) => (value && key ? TEXT_PREFIX + encrypt(Buffer.from(value), context).toString('base64') : value ?? null);
export const decryptText = (value, context) =>
  (isEncryptedText(value) ? decrypt(Buffer.from(value.slice(TEXT_PREFIX.length), 'base64'), context).toString() : value);

export const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
/** Compares without revealing, through timing, how much matched. */
export const safeEqual = (a, b) => crypto.timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));
