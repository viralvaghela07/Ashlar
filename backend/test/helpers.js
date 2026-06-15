import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Needs a disposable MySQL/MariaDB database whose name contains "test" (see README).
process.env.NODE_ENV = 'test';
process.env.DB_NAME ??= 'ashlar_test';
assert.match(process.env.DB_NAME, /test/, 'refusing to run tests against a database not named *test*');
process.env.UPLOAD_DIR = await fs.mkdtemp(path.join(os.tmpdir(), 'ashlar-test-'));
process.env.DATA_ENCRYPTION_KEY ??= crypto.randomBytes(32).toString('base64');
process.env.LEGACY_UPLOAD_DIRS = path.join(process.env.UPLOAD_DIR, 'legacy');

const { createApp } = await import('../src/app.js');
export const { db } = await import('../src/db.js');
export const { readStored } = await import('../src/lib/files.js');
export const ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'correct-horse-battery';

export async function startServer() {
  const server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    client: () => new Client(base),
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await db.close();
      await fs.rm(process.env.UPLOAD_DIR, { recursive: true, force: true });
    },
  };
}

class Client {
  constructor(base) { this.base = base; this.cookie = ''; }

  async request(method, url, body, headers = {}) {
    const isForm = body instanceof FormData;
    const res = await fetch(`${this.base}/api${url}`, {
      method,
      headers: {
        origin: ORIGIN, 'x-requested-with': 'ashlar', cookie: this.cookie,
        ...(body && !isForm ? { 'content-type': 'application/json' } : {}), ...headers,
      },
      body: isForm ? body : body && JSON.stringify(body),
    });
    const setCookie = res.headers.getSetCookie().at(-1);
    if (setCookie) this.cookie = setCookie.split(';')[0];
    const raw = Buffer.from(await res.arrayBuffer());
    const json = res.headers.get('content-type')?.includes('json');
    return { status: res.status, headers: res.headers, setCookie, raw, body: json ? JSON.parse(raw) : null };
  }

  get(url, headers) { return this.request('GET', url, undefined, headers); }
  post(url, body, headers) { return this.request('POST', url, body, headers); }
  put(url, body, headers) { return this.request('PUT', url, body, headers); }
  del(url) { return this.request('DELETE', url); }
  async login(email, password = PASSWORD, role) { return this.post('/auth/login', { email, password, role }); }
}

const unique = () => crypto.randomBytes(6).toString('hex');

export async function signUp(app, role, firstName) {
  const c = app.client();
  const email = `${role}-${unique()}@example.com`;
  const extra = role === 'patient' ? { dateOfBirth: '1990-02-03' } : { specialization: 'Cardiologist', licenseNumber: `LIC-${unique()}`, consultationFee: '700' };
  const reg = await c.post(`/auth/register/${role}`, { email, password: PASSWORD, firstName, lastName: 'Test', phone: '+91 1234567890', ...extra });
  assert.equal(reg.status, 201, JSON.stringify(reg.body));
  const login = await c.login(email);
  assert.equal(login.status, 200);
  c.user = login.body;
  return c;
}

export async function createAdmin(app) {
  const { hashPassword } = await import('../src/lib/passwords.js');
  const userId = crypto.randomUUID();
  const email = `admin-${unique()}@example.com`;
  await db.query("INSERT INTO users (user_id, email, password_hash, role, is_active, is_verified, created_at) VALUES (?,?,?,'admin',1,1,NOW())", [userId, email, await hashPassword(PASSWORD)]);
  await db.query('INSERT INTO admins (admin_id, user_id, first_name, last_name) VALUES (?,?,?,?)', [crypto.randomUUID(), userId, 'Ada', 'Admin']);
  const c = app.client();
  const login = await c.login(email);
  assert.equal(login.status, 200);
  c.user = login.body;
  return c;
}

export const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
export const PDF = Buffer.from('%PDF-1.4\n%test\n');
export function form(fields, file = PDF, name = 'scan.pdf', type = 'application/pdf') {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.append(k, v);
  if (file) f.append('file', new Blob([file], { type }), name);
  return f;
}
