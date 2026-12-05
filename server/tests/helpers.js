/**
 * Integration test harness: points the app at a disposable test database, rebuilds it from the marketplace
 * base schema + all migrations, and provides small helpers. Never run against a real database:
 * the DB name must contain "test".
 *
 * Configure with TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD / TEST_DB_NAME
 * (defaults match the local dev setup in README).
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

process.env.NODE_ENV = 'test';
process.env.DB_HOST = process.env.TEST_DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || '3307';
process.env.DB_USER = process.env.TEST_DB_USER || 'unicycle';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD ?? '';
process.env.DB_NAME = process.env.TEST_DB_NAME || 'unicycle_test';
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
process.env.STORAGE_LOCAL_DIR = path.join(__dirname, '..', '..', 'storage-local', 'test');
process.env.ENV_FILE = '.env.test.does-not-exist';
process.env.REALTIME_WEBSOCKET = 'on';

if (!/test/.test(process.env.DB_NAME)) throw new Error('Refusing to run tests against a non-test database');

const mysql = require('mysql2/promise');
const request = require('supertest');

let app;
let rebuilt = false;

async function rebuildDatabase() {
  if (rebuilt) return;
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT), user: process.env.DB_USER,
    password: process.env.DB_PASSWORD, database: process.env.DB_NAME, multipleStatements: true,
  });
  const [tables] = await conn.query('SHOW TABLES');
  await conn.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const t of tables) await conn.query(`DROP TABLE IF EXISTS \`${Object.values(t)[0]}\``);
  await conn.query('SET FOREIGN_KEY_CHECKS = 1');
  await conn.query(fs.readFileSync(path.join(__dirname, 'fixtures', 'base-schema.sql'), 'utf8'));
  await conn.end();
  const { main } = require('../database/migrate');
  const argv = process.argv;
  process.argv = [argv[0], argv[1], '--quiet'];
  await main();
  process.argv = argv;
  rebuilt = true;
}

async function setup() {
  await rebuildDatabase();
  app = require('../src/app');
  return app;
}

const db = () => require('../src/config/database');
const api = () => request(app);

/** College id by (exact) name from the seeded colleges list. */
async function collegeId(name = 'IIIT Bhopal') {
  const [[c]] = await db().query('SELECT id FROM colleges WHERE name = ?', [name]);
  if (!c) throw new Error(`college not seeded: ${name}`);
  return c.id;
}

let counter = 0;
let phoneSeq = 0;
const phoneBase = String(Date.now() % 100000).padStart(5, '0'); // per test process
/** A unique valid Indian mobile number for tests: 9 + 5-digit process base + 4-digit sequence. */
function uniquePhone() {
  phoneSeq += 1;
  return `9${phoneBase}${String(phoneSeq).padStart(4, '0')}`;
}
/** Signs up an onboarded user. extra.college = college name (default IIIT Bhopal). */
async function signup(name = 'Test User', extra = {}) {
  counter += 1;
  const email = `${name.toLowerCase().replace(/[^a-z]/g, '')}${counter}${Date.now() % 100000}@example.test`;
  const college = extra.other
    ? { collegeId: 'other', collegeOtherName: extra.other.name, cityId: extra.other.cityId, cityOtherName: extra.other.cityText }
    : { collegeId: await collegeId(extra.college || 'IIIT Bhopal') };
  const phone = extra.phone || uniquePhone();
  const testPass = crypto.randomBytes(8).toString('hex');
  const res = await api().post('/api/auth/signup').send({
    email, password: testPass, fullName: name, phone, ...college, consent: 'true',
  });
  if (res.status !== 201) throw new Error(`signup failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.accessToken, user: res.body.user, id: res.body.user.id, username: res.body.user.profile.username, email, phone };
}

const auth = (u) => ({ Authorization: `Bearer ${u.token}` });

async function communityId(slug) {
  const [[c]] = await db().query('SELECT id FROM communities WHERE slug = ?', [slug]);
  return c.id;
}

async function setRole(slug, userId, role) {
  const id = await communityId(slug);
  await db().query(
    `INSERT INTO community_members (community_id, user_id, role, status, is_verified) VALUES (?, ?, ?, 'active', 1)
     ON DUPLICATE KEY UPDATE role = VALUES(role), status = 'active'`,
    [id, userId, role]
  );
}

async function createPrivateCommunity(slug = `private-${Date.now()}`) {
  const { v4: uuidv4 } = require('uuid');
  const id = uuidv4();
  await db().query(
    `INSERT INTO communities (id, slug, name, type, visibility, description) VALUES (?, ?, ?, 'interest', 'private', 'secret stuff')`,
    [id, slug, `Private ${slug}`]
  );
  await db().query(`INSERT INTO channels (id, community_id, slug, name, type) VALUES (?, ?, 'general', 'general', 'text')`, [uuidv4(), id]);
  return { id, slug };
}

async function teardown() {
  require('../src/modules/realtime/bus').stopTailer();
  await db().end().catch(() => {});
}

module.exports = {
  uniquePhone, setup, teardown, api, db, signup, auth, communityId, collegeId, setRole, createPrivateCommunity };
