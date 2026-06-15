import bcrypt from 'bcryptjs';
import { z } from 'zod';

const COST = 12;
const MIN_LENGTH = 12;
const COMMON = ['password', 'qwerty', '123456', 'ashlar', 'medvault', 'letmein', 'welcome', 'admin'];

export const newPassword = z.string()
  .min(MIN_LENGTH, `must be at least ${MIN_LENGTH} characters`)
  // bcrypt silently ignores everything past 72 bytes
  .refine((p) => Buffer.byteLength(p) <= 72, 'must be at most 72 bytes')
  .refine((p) => new Set(p).size >= 5, 'is too repetitive')
  .refine((p) => {
    const rest = COMMON.reduce((s, word) => s.replaceAll(word, ''), p.toLowerCase());
    return rest.length >= 6;
  }, 'is too easy to guess');

export const hashPassword = (password) => bcrypt.hash(password, COST);
export const needsRehash = (hash) => bcrypt.getRounds(hash) < COST;

const DUMMY_HASH = bcrypt.hashSync('no-such-user', COST);
/** Does the same amount of work when the account does not exist, so timing does not reveal it. */
export async function verifyPassword(password, hash) {
  const ok = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return Boolean(hash) && ok;
}
