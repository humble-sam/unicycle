// Colleges: lookup, grouped list for the signup dropdown, and assigning a college to a user.
const db = require('../../config/database');
const eligibility = require('../communities/eligibility');
const { v4: uuidv4 } = require('uuid');
const { getSettingValue } = require('../../middleware/settings');
const { cleanText } = require('../moderation/filter');

async function getActiveCollege(collegeId, conn = db) {
  if (!collegeId) return null;
  const [[c]] = await conn.query(
    `SELECT co.id, co.name, co.city_id, ci.name AS city_name FROM colleges co JOIN cities ci ON ci.id = co.city_id
     WHERE co.id = ? AND co.is_active = 1 AND ci.is_active = 1`,
    [collegeId]
  );
  return c || null;
}

/** Active colleges grouped by city (only cities that have a city community). */
async function listGrouped() {
  const [rows] = await db.query(
    `SELECT ci.id AS city_id, ci.name AS city_name, co.id, co.name FROM cities ci
     JOIN colleges co ON co.city_id = ci.id AND co.is_active = 1
     WHERE ci.is_active = 1 AND EXISTS (SELECT 1 FROM communities c WHERE c.scope_type = 'city' AND c.city_id = ci.id AND c.deleted_at IS NULL)
     ORDER BY ci.name, co.name`
  );
  const cities = [];
  for (const r of rows) {
    let city = cities.find((c) => c.id === r.city_id);
    if (!city) { city = { id: r.city_id, name: r.city_name, colleges: [] }; cities.push(city); }
    city.colleges.push({ id: r.id, name: r.name });
  }
  return cities;
}

/**
 * Assign a college (onboarding, college change, admin). Sets users.college_id/city_id (city is derived, never
 * user-entered), mirrors the name into profiles.college for the marketplace, auto-joins Unicycle General + the
 * college community (round 3: existing memberships are never removed), and moves the user's listings to the new scope.
 */
async function assignCollege(conn, userId, college, { onboarding = false, byAdmin = false } = {}) {
  await conn.query(
    `UPDATE users SET college_id = ?, city_id = ?, ${onboarding ? 'onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()),' : ''}
       college_changed_at = ${onboarding && !byAdmin ? 'college_changed_at' : 'NOW()'} WHERE id = ?`,
    [college.id, college.city_id, userId]
  );
  await conn.query('UPDATE profiles SET college = ? WHERE user_id = ?', [college.name, userId]);
  await conn.query('UPDATE products SET college_id = ?, city_id = ? WHERE user_id = ?', [college.id, college.city_id, userId]);
  await eligibility.autoJoin(conn, userId);
}

/**
 * "Other" college (round 3, change 8): the user types a college name and picks a city (one with communities) or
 * "Other city" + free text. Stored on the user (college_id stays NULL) and queued in college_suggestions for admins.
 * Auto-join: Unicycle General only (there is no community for an unknown college).
 */
async function assignOther(conn, userId, other, { onboarding = false } = {}) {
  await conn.query(
    `UPDATE users SET college_id = NULL, city_id = ?, college_other_name = ?, city_other_name = ?,
       ${onboarding ? 'onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()),' : ''}
       college_changed_at = ${onboarding ? 'college_changed_at' : 'NOW()'} WHERE id = ?`,
    [other.cityId, other.name, other.cityText, userId]
  );
  await conn.query('UPDATE profiles SET college = ? WHERE user_id = ?', [other.name, userId]);
  // Listings follow the user: no college; city-visible in their city (or nowhere if they chose "Other city").
  await conn.query(`UPDATE products SET college_id = NULL, city_id = ?, visibility = 'city' WHERE user_id = ?`, [other.cityId, userId]);
  const [[dup]] = await conn.query(
    `SELECT id FROM college_suggestions WHERE user_id = ? AND normalized_name = ? AND status = 'pending'`, [userId, normalizeName(other.name)]
  );
  if (!dup) {
    await conn.query(
      'INSERT INTO college_suggestions (id, name, normalized_name, city_id, city_text, user_id) VALUES (?, ?, ?, ?, ?, ?)',
      [uuidv4(), other.name, normalizeName(other.name), other.cityId, other.cityText, userId]
    );
  }
  await eligibility.autoJoin(conn, userId);
}

const normalizeName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);

/** Strip markup/control characters, collapse whitespace, bound the length. Returns '' if nothing usable is left. */
function cleanFreeText(v, max) {
  const t = cleanText(String(v || '').replace(/<[^>]*>/g, ' ').replace(/[<>]/g, ''), max) || '';
  return t.replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Cities that have a city community (the "Other" city dropdown; also the grouped college list). */
async function listCities() {
  const [rows] = await db.query(
    `SELECT ci.id, ci.name FROM cities ci WHERE ci.is_active = 1
       AND EXISTS (SELECT 1 FROM communities c WHERE c.scope_type = 'city' AND c.city_id = ci.id AND c.deleted_at IS NULL)
     ORDER BY ci.name`
  );
  return rows;
}

/**
 * Validates a college choice from a signup/onboarding/profile body:
 *   { collegeId: <uuid> }                                                 a listed college
 *   { collegeId: 'other', collegeOtherName, cityId: <uuid> | 'other', cityOtherName }
 * Returns { college } | { other: { name, cityId, cityText } } | { error, field }.
 */
async function resolveChoice(body) {
  const b = body || {};
  if (b.collegeId !== 'other') {
    const college = /^[0-9a-f-]{36}$/i.test(String(b.collegeId || '')) ? await getActiveCollege(b.collegeId) : null;
    return college ? { college } : { error: 'Choose your college from the list', field: 'collegeId' };
  }
  const name = cleanFreeText(b.collegeOtherName, 120);
  if (name.length < 3) return { error: 'Enter your college name', field: 'collegeOtherName' };
  if (b.cityId === 'other') {
    const cityText = cleanFreeText(b.cityOtherName, 80);
    if (cityText.length < 2) return { error: 'Enter your city', field: 'cityOtherName' };
    return { other: { name, cityId: null, cityText } };
  }
  const cities = await listCities();
  const city = cities.find((c) => c.id === b.cityId);
  if (!city) return { error: 'Choose your city', field: 'cityId' };
  return { other: { name, cityId: city.id, cityText: null } };
}

/** Applies a resolved choice (see resolveChoice). */
async function applyChoice(conn, userId, choice, opts = {}) {
  if (choice.college) {
    await conn.query('UPDATE users SET college_other_name = NULL, city_other_name = NULL WHERE id = ?', [userId]);
    return assignCollege(conn, userId, choice.college, opts);
  }
  return assignOther(conn, userId, choice.other, opts);
}

async function cooldownDays() {
  return Number(await getSettingValue('college_change_cooldown_days', 30)) || 30;
}

module.exports = { getActiveCollege, listGrouped, listCities, assignCollege, assignOther, resolveChoice, applyChoice, normalizeName, cooldownDays };
