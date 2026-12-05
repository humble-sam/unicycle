/**
 * Freelancer profiles (round 3, change 12) — validation, scope, loading and identity-safe serialization.
 *
 * One optional profile per user. The owner chooses how it appears: their single permanent anonymous name
 * (identity.userAlias) or their display name. The college tag is shown only in real-name mode.
 * Payloads never contain user ids, usernames, emails or phone numbers. Contact happens only through DMs.
 *
 * Scope (same idea as tasks): a viewer with a city sees published profiles from their city; a viewer without a
 * supported city ("Other city") sees all published profiles. The owner always sees their own profile (even hidden).
 * Hidden (is_published = 0), deleted (deleted_at) and admin-removed (removed_at) profiles are 404 for everyone else.
 */
const db = require('../../config/database');
const identity = require('../identity');
const { cleanText } = require('../moderation/filter');
const { notFound, badRequest } = require('../core/http');

const MAX_SKILLS = 15;
const MAX_LINKS = 5;
const MAX_RATE = 1000000;
const RATE_TYPES = ['hour', 'project'];
const AVAILABILITY = ['available', 'busy'];
const EXPERIENCE = ['student', 'beginner', 'intermediate', 'experienced'];

const PROFILE_SELECT = `fp.*, pr.full_name AS owner_name, co.name AS college_name, ci.name AS city_name, u.anon_alias AS owner_alias,
  (u.deleted_at IS NOT NULL) AS owner_deleted`;
const PROFILE_JOINS = `JOIN users u ON u.id = fp.user_id JOIN profiles pr ON pr.user_id = fp.user_id
  LEFT JOIN colleges co ON co.id = fp.college_id LEFT JOIN cities ci ON ci.id = fp.city_id`;

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// 10+ digits possibly separated by spaces/dashes/dots, or +91 style numbers.
const PHONE_RE = /(\+?\d[\d\s().-]{8,}\d)/;
const CONTACT_WORDS = /\b(whats\s?app|telegram|insta(gram)?\s*[:@]|call me|dm me on|wa\.me|t\.me)\b/i;

function hasContactDetails(text) {
  if (!text) return false;
  if (EMAIL_RE.test(text) || CONTACT_WORDS.test(text)) return true;
  const m = text.match(PHONE_RE);
  return Boolean(m && m[1].replace(/\D/g, '').length >= 10);
}

const parseList = (v) => {
  if (Array.isArray(v)) return v;
  try { return v ? JSON.parse(v) : []; } catch { return []; }
};

const normSkill = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9+#.\- ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

function cleanLink(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || !u.hostname.includes('.') || u.username || u.password) return null;
  const href = u.toString();
  return href.length <= 300 ? href : null;
}

/**
 * Validates a PUT /me body. Returns the column values to store. Throws badRequest with a user-facing message.
 */
async function validateInput(b, defaultMode) {
  const headline = cleanText(b.headline, 120);
  if (!headline || headline.length < 5) throw badRequest('Headline must be 5–120 characters', 'headline');
  if (b.bio !== undefined && b.bio !== null && String(b.bio).length > 2000) throw badRequest('Bio can be up to 2,000 characters', 'bio');
  const bio = cleanText(b.bio, 2000) || null;
  if (hasContactDetails(headline) || hasContactDetails(bio)) {
    throw badRequest('Do not put phone numbers, emails or other contact details here — people contact you through Unicycle messages', 'contact_details');
  }

  if (!Array.isArray(b.skills)) throw badRequest('Add at least one skill', 'skills');
  const skills = [...new Set(b.skills.map(normSkill).filter((s) => s.length >= 1))];
  if (!skills.length) throw badRequest('Add at least one skill', 'skills');
  if (skills.length > MAX_SKILLS) throw badRequest(`Up to ${MAX_SKILLS} skills`, 'skills');

  let categories = [];
  if (b.categories !== undefined && b.categories !== null) {
    if (!Array.isArray(b.categories) || b.categories.length > 10) throw badRequest('Choose up to 10 categories', 'categories');
    categories = [...new Set(b.categories.map(String))];
    if (categories.length) {
      const [rows] = await db.query('SELECT slug FROM task_categories WHERE is_active = 1 AND slug IN (?)', [categories]);
      if (rows.length !== categories.length) throw badRequest('Unknown category', 'categories');
    }
  }

  const rateType = b.rateType || 'project';
  if (!RATE_TYPES.includes(rateType)) throw badRequest('Rate type must be per hour or per project', 'rateType');
  const rate = (v, field) => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > MAX_RATE) throw badRequest('Rates are whole rupees between ₹0 and ₹10,00,000', field);
    return n;
  };
  const rateMin = rate(b.rateMin, 'rateMin');
  const rateMax = rate(b.rateMax, 'rateMax');
  if (rateMin !== null && rateMax !== null && rateMin > rateMax) throw badRequest('Minimum rate cannot be more than the maximum', 'rateMax');

  const availability = b.availability || 'available';
  if (!AVAILABILITY.includes(availability)) throw badRequest('Availability must be available or busy', 'availability');
  const experience = b.experience || 'student';
  if (!EXPERIENCE.includes(experience)) throw badRequest('Choose an experience level', 'experience');

  let links = [];
  if (b.portfolioLinks !== undefined && b.portfolioLinks !== null) {
    if (!Array.isArray(b.portfolioLinks)) throw badRequest('Portfolio links must be a list', 'portfolioLinks');
    const raw = b.portfolioLinks.map((l) => String(l || '').trim()).filter(Boolean);
    if (raw.length > MAX_LINKS) throw badRequest(`Up to ${MAX_LINKS} portfolio links`, 'portfolioLinks');
    links = raw.map(cleanLink);
    if (links.some((l) => !l)) throw badRequest('Portfolio links must be full http(s) web addresses', 'portfolioLinks');
    links = [...new Set(links)];
  }

  const identityMode = identity.normalizeMode(b.identityMode, defaultMode);
  const isPublished = b.isPublished === undefined ? true : Boolean(b.isPublished);
  return { headline, bio, skills, categories, rateType, rateMin, rateMax, availability, experience, links, identityMode, isPublished };
}

/** Scope check (excluding the owner shortcut and the published/removed flags). */
function inScope(fp, viewer) {
  if (!viewer || !viewer.onboarded) return false;
  if (!viewer.cityId) return true; // no supported city: see all
  return fp.city_id === viewer.cityId;
}

function canView(fp, viewer) {
  if (!fp || fp.deleted_at || fp.owner_deleted) return false;
  if (viewer && fp.user_id === viewer.id) return true;
  if (fp.removed_at || !fp.is_published) return false;
  return inScope(fp, viewer);
}

async function loadProfile(id) {
  const [rows] = await db.query(`SELECT ${PROFILE_SELECT} FROM freelancer_profiles fp ${PROFILE_JOINS} WHERE fp.id = ?`, [id]);
  return rows[0] || null;
}

async function loadProfileForViewer(id, viewer) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) throw notFound('Freelancer profile not found');
  const fp = await loadProfile(id);
  if (!canView(fp, viewer)) throw notFound('Freelancer profile not found');
  return fp;
}

async function loadMine(userId) {
  const [rows] = await db.query(
    `SELECT ${PROFILE_SELECT} FROM freelancer_profiles fp ${PROFILE_JOINS} WHERE fp.user_id = ? AND fp.deleted_at IS NULL ORDER BY fp.created_at DESC LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

/** Public person object for a profile, per its identity mode. Never a user id. */
function person(fp, viewerId) {
  if (fp.owner_deleted) return { handle: 'deleted', name: 'Deleted user', isAnonymous: false, isMine: false, college: null };
  const anonymous = fp.identity_mode === 'anonymous';
  const alias = fp.owner_alias || 'Anonymous';
  return {
    handle: identity.handleFor('freelancer', fp.id, fp.user_id, fp.identity_mode, anonymous ? alias : ''),
    name: anonymous ? alias : (fp.owner_name || 'Student'),
    isAnonymous: anonymous,
    isMine: Boolean(viewerId && fp.user_id === viewerId),
    college: anonymous ? null : (fp.college_name || null),
  };
}

function serialize(fp, viewer, { categoryNames = null } = {}) {
  const viewerId = viewer ? viewer.id : null;
  const isOwner = viewerId === fp.user_id;
  const categories = parseList(fp.categories);
  return {
    id: fp.id,
    headline: fp.headline,
    bio: fp.bio,
    skills: parseList(fp.skills),
    categories: categories.map((slug) => ({ slug, name: (categoryNames && categoryNames.get(slug)) || slug })),
    rate: { type: fp.rate_type, min: fp.rate_min, max: fp.rate_max, currency: 'INR' },
    availability: fp.availability,
    experience: fp.experience,
    portfolioLinks: parseList(fp.portfolio_links),
    identityMode: fp.identity_mode,
    person: person(fp, viewerId),
    city: fp.identity_mode === 'real' ? (fp.city_name || null) : null,
    isPublished: Boolean(fp.is_published),
    status: fp.removed_at ? 'removed' : fp.is_published ? 'published' : 'hidden',
    removedReason: isOwner ? fp.removed_reason || null : null,
    viewer: { isOwner, canMessage: Boolean(viewer && !isOwner), canInvite: Boolean(viewer && !isOwner) },
    lastActivityAt: fp.last_activity_at,
    createdAt: fp.created_at,
    updatedAt: fp.updated_at,
  };
}

async function categoryNameMap() {
  const [rows] = await db.query('SELECT slug, name FROM task_categories');
  return new Map(rows.map((r) => [r.slug, r.name]));
}

module.exports = {
  MAX_SKILLS, MAX_LINKS, RATE_TYPES, AVAILABILITY, EXPERIENCE, PROFILE_SELECT, PROFILE_JOINS,
  hasContactDetails, normSkill, cleanLink, validateInput, inScope, canView, loadProfile, loadProfileForViewer, loadMine,
  person, serialize, categoryNameMap,
};
