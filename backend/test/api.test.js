import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { ORIGIN, PASSWORD, PDF, createAdmin, day, db, form, readStored, signUp, startServer } from './helpers.js';

let app; let alice; let mallory; let doc; let otherDoc; let admin;
const book = (patient, doctor, at) => patient.post('/appointments/book', { doctorId: doctor.user.doctorId, appointmentDateTime: at, reason: 'Checkup' });

before(async () => {
  app = await startServer();
  [alice, mallory, doc, otherDoc, admin] = await Promise.all([
    signUp(app, 'patient', 'Alice'), signUp(app, 'patient', 'Mallory'), signUp(app, 'doctor', 'Dora'), signUp(app, 'doctor', 'Otto'), createAdmin(app),
  ]);
  assert.equal((await admin.put(`/admin/doctors/${doc.user.doctorId}/verify`)).status, 200);
  assert.equal((await admin.put(`/admin/doctors/${otherDoc.user.doctorId}/verify`)).status, 200);
});
after(() => app.stop());

describe('authentication', () => {
  test('administrators cannot be self-registered', async () => {
    const res = await app.client().post('/auth/register/admin', { email: 'evil@example.com', password: PASSWORD, firstName: 'E', lastName: 'V' });
    assert.equal(res.status, 404);
  });

  test('a role cannot be smuggled into registration', async () => {
    const c = app.client();
    const email = `smuggle-${Date.now()}@example.com`;
    await c.post('/auth/register/patient', { email, password: PASSWORD, firstName: 'S', lastName: 'M', phone: '+911234567890', dateOfBirth: '1990-01-01', role: 'admin', isVerified: true });
    assert.equal((await c.login(email)).body.role, 'patient');
  });

  test('every data endpoint needs a session', async () => {
    const anon = app.client();
    const id = alice.user.patientId;
    for (const url of [
      `/patients/${id}`, `/patients/${id}/export`, `/appointments/patient/${id}`, `/records/patient/${id}`, `/medications/patient/${id}`,
      `/medical-conditions/patient/${id}`, `/emergency-requests/patient/${id}`, '/consent-requests/pending', `/notifications/user/${alice.user.userId}`, '/issues/mine',
      `/reviews/patient/${id}`, `/qualifications/doctor/${doc.user.doctorId}`, '/files/records/1/x.pdf',
      '/admin/stats', '/admin/patients', '/admin/audit-logs', '/auth/me',
    ]) assert.equal((await anon.get(url)).status, 401, url);
  });

  test('the cookie is HttpOnly and SameSite=Strict, and only its hash is stored', async () => {
    const c = app.client();
    const { setCookie } = await c.login(alice.user.email);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const token = c.cookie.split('=')[1];
    assert.equal(await db.one('SELECT 1 FROM sessions WHERE token_hash = ?', [token]), null);
  });

  test('logout revokes the session on the server', async () => {
    const c = app.client();
    await c.login(alice.user.email);
    const stolen = c.cookie;
    await c.post('/auth/logout');
    c.cookie = stolen;
    assert.equal((await c.get('/auth/me')).status, 401);
  });

  test('idle sessions expire, and background polling does not keep them alive', async () => {
    const c = app.client();
    await c.login(mallory.user.email);
    const age = (minutes) => db.query('UPDATE sessions SET last_seen_at = last_seen_at - ? WHERE user_id = ?', [minutes * 60_000, mallory.user.userId]);
    await age(20);
    assert.equal((await c.get('/auth/me', { 'x-background': '1' })).status, 200);
    await age(20);
    assert.equal((await c.get('/auth/me')).status, 401);
    await mallory.login(mallory.user.email);
  });

  test('changing the password signs out other devices', async () => {
    const c = await signUp(app, 'patient', 'Pat');
    const other = app.client();
    await other.login(c.user.email);
    assert.equal((await c.post('/auth/change-password', { currentPassword: 'nope', newPassword: 'another-long-secret' })).status, 403);
    assert.equal((await c.post('/auth/change-password', { currentPassword: PASSWORD, newPassword: 'another-long-secret' })).status, 200);
    assert.equal((await c.get('/auth/me')).status, 200);
    assert.equal((await other.get('/auth/me')).status, 401);
    assert.equal((await other.login(c.user.email)).status, 401);
  });

  test('weak passwords are refused', async () => {
    for (const password of ['short', 'password1234', 'aaaaaaaaaaaaaaaa']) {
      const res = await app.client().post('/auth/register/patient', { email: 'w@example.com', password, firstName: 'W', lastName: 'P', phone: '+911234567890', dateOfBirth: '1990-01-01' });
      assert.equal(res.status, 400, password);
    }
  });

  test('a session is not created through the wrong portal', async () => {
    const c = app.client();
    assert.equal((await c.login(alice.user.email, PASSWORD, 'doctor')).status, 403);
    assert.equal((await c.get('/auth/me')).status, 401);
  });

  test('repeated failures are throttled, even with the right password afterwards', async () => {
    const victim = await signUp(app, 'patient', 'Vic');
    const c = app.client();
    for (let i = 0; i < 8; i += 1) assert.equal((await c.login(victim.user.email, `wrong-${i}`)).status, 401);
    assert.equal((await c.login(victim.user.email)).status, 429);
  });

  test('cross-site and header-less writes are blocked', async () => {
    const url = `/patients/${alice.user.patientId}`;
    assert.equal((await alice.put(url, { city: 'X' }, { origin: 'https://evil.example' })).status, 403);
    assert.equal((await alice.put(url, { city: 'X' }, { 'x-requested-with': '' })).status, 403);
    const preflight = await alice.request('OPTIONS', url, undefined, { origin: 'https://evil.example', 'access-control-request-method': 'PUT' });
    assert.equal(preflight.headers.get('access-control-allow-origin'), null);
  });

  test('no response ever contains a password hash', async () => {
    for (const [c, url] of [[alice, '/doctors'], [alice, `/doctors/${doc.user.doctorId}`], [app.client(), '/doctors'], [admin, '/admin/doctors'], [admin, '/admin/patients'], [doc, '/auth/me']]) {
      assert.doesNotMatch((await c.get(url)).raw.toString(), /\$2[aby]\$|passwordHash|password_hash/);
    }
  });
});

describe('one user cannot reach another', () => {
  test('patients', async () => {
    const id = alice.user.patientId;
    for (const url of [`/patients/${id}`, `/appointments/patient/${id}`, `/records/patient/${id}`, `/medications/patient/${id}`, `/medical-conditions/patient/${id}`,
      `/emergency-requests/patient/${id}`, `/reviews/patient/${id}`, `/consent-requests/pending?patientId=${id}`, `/notifications/user/${alice.user.userId}`]) {
      assert.equal((await mallory.get(url)).status, 403, url);
    }
    assert.equal((await mallory.put(`/patients/${id}`, { city: 'Hacked' })).status, 403);
  });

  test('only admins use the admin API', async () => {
    for (const c of [alice, doc]) {
      assert.equal((await c.get('/admin/patients')).status, 403);
      assert.equal((await c.put(`/admin/doctors/${doc.user.doctorId}/verify`)).status, 403);
      assert.equal((await c.del(`/admin/patients/${alice.user.patientId}`)).status, 403);
    }
  });

  test('medical conditions', async () => {
    const { body } = await alice.post('/medical-conditions', { conditionName: 'Asthma', patientId: mallory.user.patientId });
    assert.equal(body.patientId, alice.user.patientId); // the id in the body is ignored
    assert.equal((await mallory.put(`/medical-conditions/${body.conditionId}`, { conditionName: 'x' })).status, 404);
    assert.equal((await mallory.del(`/medical-conditions/${body.conditionId}`)).status, 404);
    assert.equal((await alice.put(`/medical-conditions/${body.conditionId}`, { conditionName: 'Mild asthma' })).body.conditionName, 'Mild asthma');
  });

  test('patients do not see doctors’ private details', async () => {
    const { body } = await alice.get(`/doctors/${doc.user.doctorId}`);
    for (const key of ['email', 'phone', 'licenseNumber', 'address']) assert.equal(body[key], undefined);
  });
});

describe('appointments', () => {
  test('unverified doctors are hidden and cannot be booked', async () => {
    const quack = await signUp(app, 'doctor', 'Quack');
    const { body } = await alice.get('/doctors');
    assert.ok(body.some((d) => d.id === doc.user.doctorId));
    assert.ok(!body.some((d) => d.id === quack.user.doctorId));
    assert.equal((await app.client().get(`/doctors/${quack.user.doctorId}`)).status, 404);
    assert.equal((await book(alice, quack, `${day(5)}T10:00:00`)).status, 404);
  });

  test('a slot can be booked once, even when requests race', async () => {
    const slotDate = day(10);
    assert.equal((await doc.post('/slots/create', { slotDate, slotTimes: ['10:00', '10:30'] })).status, 201);
    assert.equal((await doc.post('/slots/create', { slotDate, slotTimes: ['10:00'] })).status, 409);
    const results = await Promise.all([alice, mallory, alice, mallory].map((p) => book(p, doc, `${slotDate}T10:00:00`)));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409, 409]);
    assert.equal((await book(alice, doc, `${slotDate}T11:00:00`)).status, 400); // not a published slot

    // moving and cancelling give the slot back
    const winner = results.findIndex((r) => r.status === 201) % 2 === 0 ? alice : mallory;
    const { appointmentId } = results.find((r) => r.status === 201).body;
    const available = async () => (await alice.get(`/slots/doctor/${doc.user.doctorId}`)).body.filter((s) => s.slotDate === slotDate && s.isAvailable).map((s) => s.slotTime);
    assert.equal((await winner.put(`/appointments/${appointmentId}`, { appointmentDateTime: `${slotDate}T10:30:00` })).status, 200);
    assert.deepEqual(await available(), ['10:00:00']);
    assert.equal((await winner.put(`/appointments/${appointmentId}/status`, { status: 'CANCELLED' })).status, 200);
    assert.deepEqual(await available(), ['10:00:00', '10:30:00']);
    assert.equal((await winner.put(`/appointments/${appointmentId}`, { appointmentDateTime: `${slotDate}T10:30:00` })).status, 400);

    // free times can be taken back, by their owner only
    const [free] = (await doc.get(`/slots/doctor/${doc.user.doctorId}`)).body.filter((s) => s.slotDate === slotDate);
    assert.equal((await otherDoc.del(`/slots/${free.slotId}`)).status, 404);
    assert.equal((await doc.del(`/slots/${free.slotId}`)).status, 204);
  });

  test('past dates and nonsense are refused', async () => {
    assert.equal((await book(alice, doc, `${day(-2)}T10:00:00`)).status, 400);
    assert.equal((await book(alice, doc, '2030-02-31T10:00:00')).status, 400);
    assert.equal((await book(alice, doc, "2030-01-01T10:00:00' OR 1=1")).status, 400);
  });

  test('only the right person can change the status', async () => {
    const at = `${day(11)}T09:00:00`;
    const { body: a } = await book(alice, doc, at);
    assert.equal(a.appointmentDateTime, at); // wall-clock time survives the round trip
    const url = `/appointments/${a.appointmentId}`;
    assert.equal((await alice.put(`${url}/status`, { status: 'APPROVED' })).status, 400); // no self-approval
    assert.equal((await mallory.put(`${url}/status`, { status: 'CANCELLED' })).status, 404);
    assert.equal((await otherDoc.put(`${url}/status`, { status: 'APPROVED' })).status, 404);
    assert.equal((await mallory.get(url)).status, 404);
    assert.equal((await mallory.put(url, { appointmentDateTime: `${day(12)}T09:00:00` })).status, 404);
    assert.equal((await doc.put(`${url}/status`, { status: 'APPROVED' })).body.status, 'APPROVED');
    assert.equal((await doc.put(`${url}/status`, { status: 'REJECTED' })).status, 400);
  });
});

describe('medical data', () => {
  test('a doctor needs the patient’s consent, and the patient can withdraw it', async () => {
    const pat = await signUp(app, 'patient', 'Priya');
    const id = pat.user.patientId;
    const recordUrl = `/records/patient/${id}`;
    const upload = await pat.post(`/records/uploads/${id}`, form({ recordType: 'Lab Report', title: 'CBC', recordDate: day(-1), aadhaarNumber: '1234 5678 9012', weightKg: '70', heightCm: '175' }, PDF, '../../../evil.html', 'text/html'));
    assert.equal(upload.status, 201, JSON.stringify(upload.body));
    assert.equal(upload.body.aadhaarNumber, 'XXXX XXXX 9012');
    assert.equal(upload.body.bmi, 22.86);
    // encrypted at rest: neither the file nor the number is readable in storage
    const row = await db.one('SELECT file_url, aadhaar_number FROM medical_records WHERE record_id = ?', [upload.body.recordId]);
    assert.ok(row.aadhaar_number.startsWith('enc:v1:'));
    const atRest = await readStored(row.file_url);
    assert.ok(atRest.length > PDF.length && !atRest.includes(PDF));
    const fileUrl = upload.body.fileUrl.replace('/api', '');

    // no visit: the doctor can neither read nor even ask
    assert.equal((await doc.get(recordUrl)).status, 403);
    assert.equal((await doc.post('/consent-requests', { patientId: id })).status, 403);

    const { body: appt } = await book(pat, doc, `${day(13)}T09:00:00`);
    await doc.put(`/appointments/${appt.appointmentId}/status`, { status: 'APPROVED' });
    assert.equal((await doc.get(recordUrl)).status, 403); // a visit alone is not consent
    assert.equal((await otherDoc.post('/consent-requests', { patientId: id, appointmentId: appt.appointmentId })).status, 403);
    const ask = await doc.post('/consent-requests', { patientId: id, appointmentId: appt.appointmentId });
    assert.equal(ask.status, 201);
    assert.equal((await doc.post('/consent-requests', { patientId: id, appointmentId: appt.appointmentId })).status, 409);
    assert.equal((await doc.put(`/consent-requests/${ask.body.id}`, { status: 'APPROVED' })).status, 403); // doctors cannot approve themselves
    assert.equal((await mallory.put(`/consent-requests/${ask.body.id}`, { status: 'APPROVED' })).status, 404);
    assert.equal((await doc.get(fileUrl)).status, 404);

    assert.equal((await pat.put(`/consent-requests/${ask.body.id}`, { status: 'APPROVED' })).status, 200);
    assert.deepEqual((await doc.get(`/consent-requests/status?patientId=${id}&appointmentId=${appt.appointmentId}`)).body, { hasPermission: true, hasPendingRequest: false });
    assert.equal((await doc.get(recordUrl)).body.length, 1);
    const file = await doc.get(fileUrl);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'application/pdf');
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(file.raw.equals(PDF));
    assert.equal((await otherDoc.get(fileUrl)).status, 404);
    assert.equal((await mallory.get(fileUrl)).status, 404);

    // administrators run accounts; they do not read records
    for (const url of [recordUrl, `/patients/${id}`, `/medications/patient/${id}`, `/appointments/patient/${id}`]) assert.equal((await admin.get(url)).status, 403, url);
    assert.equal((await admin.get(fileUrl)).status, 404);

    const logs = (await admin.get('/admin/audit-logs')).body;
    assert.ok(logs.some((l) => l.action === 'VIEW_RECORDS' && l.targetId === id && l.user === doc.user.email));

    assert.equal((await pat.get('/consent-requests/approved')).body.length, 1);
    assert.equal((await doc.get('/consent-requests/approved')).status, 403);
    assert.equal((await pat.put(`/consent-requests/${ask.body.id}`, { status: 'REJECTED' })).status, 200);
    assert.equal((await doc.get(recordUrl)).status, 403);
    assert.equal((await doc.get(fileUrl)).status, 404);
  });

  test('uploads are checked by content, not by name', async () => {
    const id = alice.user.patientId;
    const fields = { recordType: 'Lab Report', title: 'X', recordDate: day(-1) };
    const html = Buffer.from('<script>alert(1)</script>');
    assert.equal((await alice.post(`/records/uploads/${id}`, form(fields, html, 'scan.pdf', 'application/pdf'))).status, 400);
    assert.equal((await alice.post(`/records/uploads/${id}`, form(fields, null))).status, 400);
    assert.equal((await alice.post(`/records/uploads/${id}`, form(fields, Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)])))).status, 413);
    assert.equal((await mallory.post(`/records/uploads/${id}`, form(fields))).status, 403);
    const stored = (await db.query('SELECT file_url FROM medical_records WHERE file_url IS NOT NULL AND patient_id = ?', [id])).map((r) => r.file_url);
    assert.ok(stored.every((name) => /^records\/[0-9a-f-]{36}\.(pdf|jpg)$/.test(name)));

    // a big document comes back exactly as it was, and is really gone once deleted
    const big = Buffer.concat([PDF, crypto.randomBytes(9 * 1024 * 1024)]);
    const { body } = await alice.post(`/records/uploads/${id}`, form(fields, big));
    const res = await fetch(`${app.base}${body.fileUrl}`, { headers: { cookie: alice.cookie } });
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(big));
    const { file_url: name } = await db.one('SELECT file_url FROM medical_records WHERE record_id = ?', [body.recordId]);
    assert.equal((await alice.del(`/records/${body.recordId}`)).status, 204);
    assert.equal(await readStored(name), null);
  });

  test('prescriptions come only from the treating doctor, under their own name', async () => {
    const { body: appt } = await book(alice, doc, `${day(14)}T09:00:00`);
    const fields = { patientId: alice.user.patientId, medicationName: 'Metformin', dosage: '500mg', frequency: 'Daily', startDate: day(0), endDate: day(30), prescribedBy: 'Dr. Somebody Else' };
    assert.equal((await otherDoc.post('/medications/uploads', form(fields))).status, 403);
    assert.equal((await alice.post('/medications/uploads', form(fields))).status, 403);
    await doc.put(`/appointments/${appt.appointmentId}/status`, { status: 'APPROVED' });
    const made = await doc.post('/medications/uploads', form(fields));
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.equal(made.body.prescribedBy, 'Dr. Dora Test');
    assert.equal((await alice.get(made.body.documentPath.replace('/api', ''))).status, 200);
    assert.equal((await doc.get(`/prescriptions/doctor/${doc.user.doctorId}`)).body.length, 1);
  });

  test('files from the old application open, and stored paths cannot escape the upload folders', async () => {
    const legacy = path.join(process.env.UPLOAD_DIR, 'legacy');
    await fs.mkdir(legacy, { recursive: true });
    await fs.writeFile(path.join(legacy, '1762_old.pdf'), PDF);
    const add = async (filePath) => (await db.query(
      "INSERT INTO medical_records (patient_id, record_type, title, created_by, is_archived, file_url) VALUES (?, 'Lab', 'Old', 'x', 0, ?)", [alice.user.patientId, filePath])).insertId;
    assert.equal((await alice.get(`/files/records/${await add('MedVault/MedVal/uploads/1762_old.pdf')}/document.pdf`)).status, 200);
    assert.equal((await alice.get(`/files/records/${await add('../../../../etc/passwd')}/document.pdf`)).status, 404);
  });
});

describe('emergencies, reviews, issues and admin', () => {
  test('emergency flow', async () => {
    const payload = { doctorId: doc.user.doctorId, conditionDescription: 'Severe pain', urgencyLevel: 'HIGH - Immediate attention needed', currentLocation: 'Home', requestDateTime: `${day(1)}T09:00` };
    const { status, body } = await alice.post('/emergency-requests/create', payload);
    assert.equal(status, 201, JSON.stringify(body));
    assert.equal(body.urgencyLevel, 'HIGH');
    assert.equal((await otherDoc.put(`/emergency-requests/${body.requestId}/status`, { status: 'APPROVED' })).status, 404);
    assert.equal((await alice.put(`/emergency-requests/${body.requestId}/status`, { status: 'APPROVED' })).status, 403);
    assert.equal((await doc.put(`/emergency-requests/${body.requestId}/status`, { status: 'APPROVED' })).body.status, 'APPROVED');
    assert.equal((await admin.post(`/admin/emergency-requests/${body.requestId}/remind`)).status, 200);
    const ask = await doc.post('/consent-requests', { patientId: alice.user.patientId, emergencyRequestId: String(body.requestId) });
    assert.equal(ask.status, 201);
  });

  test('a review needs a finished visit of one’s own, once', async () => {
    const { body: appt } = await book(alice, doc, `${day(15)}T09:00:00`);
    const review = { appointmentId: appt.appointmentId, doctorId: otherDoc.user.doctorId, rating: 5, feedbackText: 'Great' };
    assert.equal((await alice.post('/reviews', review)).status, 400);
    await db.query("UPDATE appointments SET status = 'COMPLETED' WHERE appointment_id = ?", [appt.appointmentId]);
    assert.equal((await mallory.post('/reviews', review)).status, 404);
    assert.equal((await alice.post('/reviews', { ...review, rating: 6 })).status, 400);
    const made = await alice.post('/reviews', review);
    assert.equal(made.body.doctorId, doc.user.doctorId); // not the doctor named in the request
    assert.equal((await alice.post('/reviews', review)).status, 409);
    assert.doesNotMatch((await mallory.get(`/reviews/doctor/${doc.user.doctorId}`)).raw.toString(), /Alice/);
    assert.equal((await alice.get(`/appointments/${appt.appointmentId}`)).body.review.rating, 5);
  });

  test('issues: guests may report; signed-in identity cannot be forged', async () => {
    assert.equal((await app.client().post('/issues', { name: 'Guest', email: 'g@example.com', message: 'Help' })).status, 201);
    await mallory.post('/issues', { name: 'Alice', email: alice.user.email, userId: alice.user.userId, subject: 'Hi', message: 'Forged' });
    assert.equal((await alice.get('/issues/mine')).body.length, 0);
    const [issue] = (await mallory.get('/issues/mine')).body;
    assert.equal(issue.email, mallory.user.email);
    assert.equal((await admin.put(`/admin/issues/${issue.issueId}/status`, { status: 'resolved', adminMessage: 'Done' })).body.status, 'resolved');
  });

  test('verified credentials are locked; contact details are not', async () => {
    const url = `/doctors/${doc.user.doctorId}`;
    assert.equal((await doc.put(url, { licenseNumber: 'FAKE' })).status, 400);
    assert.equal((await doc.put(url, { consultationFee: '900', city: 'Ranchi' })).body.consultationFee, 900);
    assert.equal((await otherDoc.put(url, { city: 'X' })).status, 403);
  });

  test('approving the last document verifies the doctor', async () => {
    const fresh = await signUp(app, 'doctor', 'Fresh');
    const { body: q } = await fresh.post('/qualifications/uploads', form({ documentType: 'Degree', documentName: 'MBBS' }));
    assert.equal((await alice.get(q.documentPath.replace('/api', ''))).status, 404);
    assert.equal((await admin.get(q.documentPath.replace('/api', ''))).status, 200);
    assert.equal((await admin.put(`/admin/doctors/qualifications/${q.qualificationId}/verify`)).body.doctorVerified, true);
    assert.equal((await fresh.get('/auth/me')).body.isVerified, true);
  });

  test('closing an account ends its sessions but keeps the history', async () => {
    const leaver = await signUp(app, 'patient', 'Leaver');
    assert.equal((await admin.del(`/admin/patients/${leaver.user.patientId}`)).status, 204);
    assert.equal((await leaver.get('/auth/me')).status, 401);
    assert.equal((await leaver.login(leaver.user.email)).status, 401);
    assert.ok(await db.one('SELECT 1 FROM patients WHERE patient_id = ?', [leaver.user.patientId]));
  });

  test('closing an account cancels what others were waiting for', async () => {
    const leaver = await signUp(app, 'patient', 'Closer');
    const { body: appt } = await book(leaver, doc, `${day(17)}T09:00:00`);
    assert.equal((await leaver.post('/auth/close-account', { currentPassword: 'nope' })).status, 403);
    assert.equal((await leaver.post('/auth/close-account', { currentPassword: PASSWORD })).status, 204);
    assert.equal((await doc.get(`/appointments/${appt.appointmentId}`)).body.status, 'CANCELLED');
    assert.equal((await leaver.login(leaver.user.email)).status, 401);
    assert.equal((await admin.put(`/admin/users/patients/${leaver.user.patientId}/reopen`)).status, 200);
    assert.equal((await leaver.login(leaver.user.email)).status, 200);
  });

  test('password reset links work once and end every session', async () => {
    const { issueResetToken } = await import('../src/lib/accounts.js');
    const p = await signUp(app, 'patient', 'Forgot');
    assert.equal((await app.client().post('/auth/forgot-password', { email: p.user.email })).status, 503); // no mail server in tests: said openly
    const token = await issueResetToken(p.user.userId);
    const reset = (t, newPassword) => app.client().post('/auth/reset-password', { token: t, newPassword });
    assert.equal((await reset('x'.repeat(43), 'a-brand-new-secret')).status, 400);
    assert.equal((await reset(token, 'short')).status, 400);
    assert.equal((await reset(token, 'a-brand-new-secret')).status, 200);
    assert.equal((await reset(token, 'another-new-secret')).status, 400);
    assert.equal((await p.get('/auth/me')).status, 401);
    assert.equal((await p.login(p.user.email, 'a-brand-new-secret')).status, 200);
    const expired = await issueResetToken(p.user.userId);
    await db.query('UPDATE password_resets SET expires_at = 1 WHERE user_id = ?', [p.user.userId]);
    assert.equal((await reset(expired, 'yet-another-secret')).status, 400);
  });

  test('patients can take their data with them and delete a record', async () => {
    const id = alice.user.patientId;
    const { body: made } = await alice.post(`/records/uploads/${id}`, form({ recordType: 'Scan', title: 'Mine', recordDate: day(-1), aadhaarNumber: '123456789012' }));
    const { body: file } = await alice.get(`/patients/${id}/export`);
    assert.equal(file.records.find((x) => x.title === 'Mine').aadhaar_number, '123456789012');
    assert.equal((await mallory.get(`/patients/${id}/export`)).status, 403);
    assert.equal((await mallory.del(`/records/${made.recordId}`)).status, 404);
    assert.equal((await alice.del(`/records/${made.recordId}`)).status, 204);
    assert.equal((await alice.get(made.fileUrl.replace('/api', ''))).status, 404);
  });

  test('search: by specialty, name, city and day; photos are public, links to other sites are not', async () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
    await db.query("UPDATE healthcare_professionals SET profile_picture_url = 'https://tracker.example/x.jpg', city = 'Ranchi' WHERE professional_id = ?", [doc.user.doctorId]);
    const anon = app.client();
    const search = async (q) => (await anon.get(`/doctors?${new URLSearchParams(q)}`)).body.find((d) => d.id === doc.user.doctorId);
    assert.equal((await search({ q: 'Dr. Dora Test', city: 'Ranchi', specialty: 'Cardiologist' })).photoUrl, null);
    assert.equal(await search({ q: '%' }), undefined);
    assert.equal(await search({ date: day(90) }), undefined);
    const { body } = await doc.post('/doctors/me/photo', form({}, jpg, 'me.jpg', 'image/jpeg'));
    assert.equal((await anon.get(body.photoUrl.replace('/api', ''))).headers.get('content-type'), 'image/jpeg');
    const free = async () => (await anon.get('/doctors/availability')).body.find((x) => x.day === day(60))?.free ?? 0;
    const before = await free();
    await doc.post('/slots/create', { slotDate: day(60), slotTimes: ['09:00', '09:30'] });
    assert.equal(await free(), before + 2);
    assert.ok((await anon.get('/doctors/facets')).body.cities.some((c) => c.name === 'Ranchi'));
  });

  test('every admin screen loads', async () => {
    for (const url of ['profile', 'stats', 'patients', 'doctors', 'qualifications/all', 'appointments', 'emergency-requests', 'issues']) {
      assert.equal((await admin.get(`/admin/${url}`)).status, 200, url);
    }
  });

  test('errors do not leak internals; security headers are set', async () => {
    const res = await fetch(`${app.base}/api/auth/login`, { method: 'POST', headers: { origin: ORIGIN, 'x-requested-with': 'ashlar', 'content-type': 'application/json' }, body: '{bad' });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { message: 'Invalid request.' });
    assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-powered-by'), null);
  });
});
