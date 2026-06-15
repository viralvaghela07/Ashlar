// For someone who lost both their phone and their recovery codes: npm run reset-2fa -- person@example.com
import { db } from '../src/db.js';
import { disable } from '../src/lib/twoFactor.js';
import { endAllSessions } from '../src/lib/sessions.js';

const user = await db.one('SELECT user_id FROM users WHERE email = ?', [process.argv[2] ?? '']);
if (user) {
  await disable(user.user_id);
  await endAllSessions(user.user_id);
  await db.query("INSERT INTO audit_logs (user_id, action, target_type, target_id, created_at) VALUES (NULL, '2FA_RESET', 'user', ?, NOW())", [user.user_id]);
}
console.log(user ? 'Two-factor authentication removed and all sessions ended.' : 'No such user.');
await db.close();
