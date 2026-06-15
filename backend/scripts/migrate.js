// Creates or upgrades the schema. With DB_ADMIN_USER/DB_ADMIN_PASSWORD set (Railway's root user, or the local
// container's) it also creates the restricted account the app itself runs as.
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import { connectionOptions } from '../src/db.js';
import { config } from '../src/config.js';

const { DB_ADMIN_USER: adminUser, DB_ADMIN_PASSWORD: adminPassword } = process.env;
const login = adminUser ? { user: adminUser, password: adminPassword } : {};

async function connect(attempts = 30) {
  try {
    return await mysql.createConnection({ ...connectionOptions, ...login, database: undefined });
  } catch (err) {
    const starting = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'PROTOCOL_CONNECTION_LOST'].includes(err.code);
    if (!starting || attempts <= 1) throw err;
    if (attempts === 30) console.log('Waiting for the database...');
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return connect(attempts - 1);
  }
}

const ADDED_COLUMNS = [
  ['medications', 'prescribed_by_doctor_id', 'VARCHAR(255) NULL'],
  ['healthcare_professionals', 'photo_path', 'VARCHAR(255) NULL'],
  ['users', 'totp_secret', 'VARCHAR(255) NULL'],
  ['users', 'totp_pending', 'VARCHAR(255) NULL'],
  ['users', 'totp_recovery', 'TEXT NULL'],
  ['users', 'totp_last_step', 'BIGINT NULL'],
  ['users', 'totp_failures', 'INT NOT NULL DEFAULT 0'],
  ['users', 'totp_locked_until', 'BIGINT NOT NULL DEFAULT 0'],
];

let conn;
try {
  conn = await connect();
  const name = conn.escapeId(config.DB_NAME);
  if (adminUser) await conn.query(`CREATE DATABASE IF NOT EXISTS ${name} CHARACTER SET utf8mb4`);
  await conn.query(`USE ${name}`);

  const sql = await fs.readFile(new URL('../src/schema.sql', import.meta.url), 'utf8');
  for (const statement of sql.replace(/^--.*$/gm, '').split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) await conn.query(statement);
  for (const [table, column, type] of ADDED_COLUMNS) {
    const [found] = await conn.query('SHOW COLUMNS FROM ?? LIKE ?', [table, column]);
    if (!found.length) await conn.query(`ALTER TABLE ?? ADD COLUMN ?? ${type}`, [table, column]);
  }

  if (adminUser && adminUser !== config.DB_USER) {
    const account = [config.DB_USER, config.DB_PASSWORD];
    await conn.query("CREATE USER IF NOT EXISTS ?@'%' IDENTIFIED BY ?", account);
    await conn.query("ALTER USER ?@'%' IDENTIFIED BY ?", account);
    const [tables] = await conn.query('SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?', [config.DB_NAME]);
    for (const table of tables) {
      // The app can add to the audit trail but not rewrite it, and it can never change the schema.
      const rights = table.name === 'audit_logs' ? 'SELECT, INSERT' : 'SELECT, INSERT, UPDATE, DELETE';
      await conn.query(`GRANT ${rights} ON ${name}.?? TO ?@'%'`, [table.name, config.DB_USER]);
    }
  }
  console.log(`Database "${config.DB_NAME}" is up to date.`);
} catch (err) {
  console.error(`Migration failed: ${err.code ?? ''} ${err.sqlMessage ?? err.message}`);
  process.exitCode = 1;
} finally {
  await conn?.end();
}
process.exit();
