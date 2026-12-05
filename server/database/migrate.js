#!/usr/bin/env node
/**
 * Numbered, idempotent migration runner.
 *
 *   node database/migrate.js            apply pending migrations
 *   node database/migrate.js status     list applied / pending
 *   node database/migrate.js --dry-run  show what would run
 *
 * Migrations live in database/migrations/NNN_name.sql or NNN_name.js and run in filename order.
 * Each file must be safe to re-run (CREATE TABLE IF NOT EXISTS, ADD COLUMN IF NOT EXISTS, INSERT IGNORE).
 * Applied files are recorded in `schema_migrations` with a checksum; an edited applied file is reported, not re-run.
 * Additive only: never DROP/TRUNCATE/DELETE existing marketplace data in a migration.
 *
 * MariaDB commits DDL implicitly, so .sql files cannot be wrapped in one transaction; .js migrations
 * that change data receive a connection and should use their own transaction.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
require('dotenv').config({ path: path.join(__dirname, '..', process.env.ENV_FILE || envFile) });
const mysql = require('mysql2/promise');

const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const FORBIDDEN = /\b(DROP\s+TABLE|DROP\s+DATABASE|TRUNCATE|DELETE\s+FROM\s+`?(users|profiles|products|wishlist|admins|product_reports)`?)\b/i;

const checksum = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);

async function connect() {
  return mysql.createConnection({
    // DB_SOCKET: use the local Unix socket (loopback TCP is blocked in Hostinger SSH sessions).
    ...(process.env.DB_SOCKET ? { socketPath: process.env.DB_SOCKET } : {}),
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: true,
    charset: 'utf8mb4_unicode_ci',
  });
}

function listMigrations() {
  return fs.readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{3}_[\w-]+\.(sql|js)$/.test(f))
    .sort();
}

async function ensureTable(conn) {
  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      checksum CHAR(16) NOT NULL,
      applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const statusOnly = args.includes('status');
  const quiet = args.includes('--quiet');
  const log = (...m) => { if (!quiet) console.log(...m); };

  const conn = await connect();
  try {
    await ensureTable(conn);
    const [rows] = await conn.query('SELECT filename, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.filename, r.checksum]));

    for (const file of listMigrations()) {
      const full = path.join(MIGRATIONS_DIR, file);
      const text = fs.readFileSync(full, 'utf8');
      const sum = checksum(text);

      if (applied.has(file)) {
        const note = applied.get(file) !== sum ? '  (WARNING: file changed since it was applied)' : '';
        log(`applied  ${file}${note}`);
        continue;
      }
      if (statusOnly || dryRun) {
        log(`pending  ${file}`);
        continue;
      }
      if (file.endsWith('.sql') && FORBIDDEN.test(text.replace(/--.*$/gm, ''))) {
        throw new Error(`${file} contains a destructive statement; migrations must be additive`);
      }

      log(`running  ${file}`);
      if (file.endsWith('.sql')) {
        await conn.query(text);
      } else {
        const migration = require(full);
        await migration.up(conn);
      }
      await conn.query('INSERT INTO schema_migrations (filename, checksum) VALUES (?, ?)', [file, sum]);
      log(`done     ${file}`);
    }
  } finally {
    await conn.end();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration failed:', err.message);
    process.exit(1);
  });
}

module.exports = { main, listMigrations };
