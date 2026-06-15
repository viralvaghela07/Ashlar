// The locks that are on in production: origin secret and mandatory two-factor for administrators.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

process.env.ORIGIN_SECRET = 'test-origin-secret-'.padEnd(40, 'x');
process.env.REQUIRE_ADMIN_2FA = 'true';
const { PASSWORD, createAdmin, db, signUp, startServer } = await import('./helpers.js');
const { totp } = await import('../src/lib/twoFactor.js');
const { decrypt, encrypt } = await import('../src/lib/crypto.js');

const edge = (ip = '203.0.113.7') => ({ 'x-origin-secret': process.env.ORIGIN_SECRET, 'x-forwarded-for': `${ip}, 10.0.0.1` });
let app;
before(async () => {
  app = await startServer();
  // Every client goes through the "edge", as it would behind Vercel.
  const plain = app.client;
  app.direct = plain;
  app.client = () => {
    const c = plain();
    const request = c.request.bind(c);
    c.request = (method, url, body, headers = {}) => request(method, url, body, { ...edge(), ...headers });
    return c;
  };
});
after(() => app.stop());

test('the backend ignores anyone who does not come through the site', async () => {
  assert.equal((await app.direct().login('a@example.com')).status, 403);
  assert.equal((await app.direct().get('/auth/me', { 'x-origin-secret': 'wrong' })).status, 403);
  assert.equal((await app.client().get('/auth/me')).status, 401);
  assert.equal((await app.direct().get('/health')).status, 200); // for the host's health check
});

test('the visitor address from the edge is what gets logged', async () => {
  const p = await signUp(app, 'patient', 'Ip');
  const log = await db.one("SELECT ip FROM audit_logs WHERE user_id = ? AND action = 'LOGIN' LIMIT 1", [p.user.userId]);
  assert.equal(log.ip, '203.0.113.7');
});

test('TOTP matches RFC 6238', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(totp(secret, 1), '287082');
  assert.equal(totp(secret, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totp(secret, Math.floor(2000000000 / 30)), '279037');
});

test('administrators: no second factor, no data; codes work once; recovery codes work once', async () => {
  const admin = await createAdmin(app);
  const { email, userId } = admin.user;
  assert.equal(admin.user.mustSetupTwoFactor, true);
  assert.equal((await admin.get('/admin/patients')).status, 403);
  assert.equal((await admin.get('/issues/mine')).status, 403);

  assert.equal((await admin.post('/auth/2fa/setup', { currentPassword: 'wrong' })).status, 403);
  const { body: setup } = await admin.post('/auth/2fa/setup', { currentPassword: PASSWORD });
  const stored = await db.one('SELECT totp_pending FROM users WHERE user_id = ?', [userId]);
  assert.ok(!stored.totp_pending.includes(setup.secret)); // encrypted at rest
  assert.equal((await admin.post('/auth/2fa/enable', { code: '000000' })).status, 400);
  const used = totp(setup.secret);
  const { body: enabled } = await admin.post('/auth/2fa/enable', { code: used });
  assert.equal(enabled.recoveryCodes.length, 8);
  assert.equal((await admin.get('/admin/patients')).status, 200);

  const c = app.client();
  assert.deepEqual((await c.login(email)).body, { twoFactorRequired: true });
  assert.equal((await c.get('/auth/me')).status, 401); // the password alone opens nothing
  const withCode = (code) => c.post('/auth/login', { email, password: PASSWORD, code });
  assert.equal((await withCode(used)).status, 401); // already used for enabling
  const next = totp(setup.secret, Math.floor(Date.now() / 30_000) + 1);
  assert.equal((await withCode(next)).status, 200);
  assert.equal((await withCode(next)).status, 401);
  const [recovery] = enabled.recoveryCodes;
  assert.equal((await withCode(recovery)).status, 200);
  assert.equal((await withCode(recovery)).status, 401);

  for (let i = 0; i < 4; i += 1) await withCode('123456');
  assert.equal((await withCode(enabled.recoveryCodes[1])).status, 429); // locked after five misses in a row
});

test('encrypted data cannot be altered or moved', () => {
  const sealed = encrypt(Buffer.from('secret'), 'a.pdf');
  assert.equal(decrypt(sealed, 'a.pdf').toString(), 'secret');
  assert.throws(() => decrypt(sealed, 'b.pdf'));
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => decrypt(sealed, 'a.pdf'));
  assert.equal(decrypt(Buffer.from('%PDF-old'), 'a.pdf').toString(), '%PDF-old');
});
