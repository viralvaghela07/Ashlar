// Empties the browser tests' database, so every run starts from the same place.
import mysql from 'mysql2/promise';
import { config } from '../../src/config.js';
import { connectionOptions } from '../../src/db.js';

if (!config.DB_NAME.includes('test') || config.isProduction) {
  console.error('Refusing to drop a database that is not named *test*.');
  process.exit(1);
}
const { DB_ADMIN_USER: user, DB_ADMIN_PASSWORD: password } = process.env;
const conn = await mysql.createConnection({ ...connectionOptions, ...(user ? { user, password } : {}), database: undefined });
await conn.query(`DROP DATABASE IF EXISTS ${conn.escapeId(config.DB_NAME)}`);
await conn.end();
process.exit();
