import { createApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';

await db.query('SELECT 1 FROM sessions LIMIT 1').catch((err) => {
  console.error(`Database check failed (${err.code}). Check DB_* in .env and run "npm run migrate".`);
  process.exit(1);
});

if (!await db.one("SELECT 1 FROM users WHERE LOWER(role) = 'admin' AND is_active = 1 LIMIT 1")) {
  console.warn('\nNo administrator yet: doctors who register stay hidden, because nobody can check their documents.\nSet ADMIN_EMAIL and ADMIN_PASSWORD (locally in backend/.env) and start again.\n');
}

const server = createApp().listen(config.PORT, config.isProduction ? '::' : '127.0.0.1', () => console.log(`Ashlar API listening on port ${config.PORT}`));

server.keepAliveTimeout = 65_000; // longer than the proxy in front, which otherwise reuses closed connections

async function completePastAppointments() {
  try {
    await db.query("UPDATE appointments SET status = 'COMPLETED', updated_at = NOW() WHERE status = 'APPROVED' AND appointment_date_time < NOW()");
  } catch (err) {
    console.error('Completing past appointments failed:', err.code ?? err.name);
  }
}
completePastAppointments();
const timer = setInterval(completePastAppointments, 30_000);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => db.close().then(() => process.exit(0)));
    server.closeIdleConnections();
  });
}
