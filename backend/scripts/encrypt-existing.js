// One-off: encrypts documents and Aadhaar numbers stored before encryption existed. Safe to re-run.
// Back up first, and keep DATA_ENCRYPTION_KEY safe: without it nothing can be read again.
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../src/config.js';
import { db } from '../src/db.js';
import { decrypt, encrypt, encryptText, encryptionEnabled, isEncrypted, isEncryptedText } from '../src/lib/crypto.js';

if (!encryptionEnabled) {
  console.error('Set DATA_ENCRYPTION_KEY first.');
  process.exit(1);
}
let files = 0;
const dirs = [...['records', 'prescriptions', 'qualifications'].map((k) => path.join(config.uploadDir, k)), ...config.legacyUploadDirs];
for (const dir of dirs) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
    const file = path.join(dir, entry.name);
    const plain = await fs.readFile(file);
    if (isEncrypted(plain)) continue;
    const sealed = encrypt(plain, entry.name);
    if (!decrypt(sealed, entry.name).equals(plain)) throw new Error(`Verification failed for ${file}`);
    await fs.writeFile(`${file}.tmp`, sealed, { mode: 0o600 });
    const { uid, gid } = await fs.stat(file);
    await fs.chown(`${file}.tmp`, uid, gid); // keep it readable for the app when this is run as root
    await fs.rename(`${file}.tmp`, file);
    files += 1;
  }
}
let numbers = 0;
for (const row of await db.query('SELECT record_id, aadhaar_number FROM medical_records WHERE aadhaar_number IS NOT NULL')) {
  if (!row.aadhaar_number || isEncryptedText(row.aadhaar_number)) continue;
  await db.query('UPDATE medical_records SET aadhaar_number = ? WHERE record_id = ?', [encryptText(row.aadhaar_number, 'aadhaar'), row.record_id]);
  numbers += 1;
}
console.log(`Encrypted ${files} document(s) and ${numbers} Aadhaar number(s).`);
await db.close();
