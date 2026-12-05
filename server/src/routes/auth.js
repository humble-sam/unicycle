/**
 * Authentication (round 3).
 *  - Email signup: name, email, password, mobile number, college (from the list, or "Other" + name + city), consent.
 *  - Google sign-in: new accounts start un-onboarded; they must complete /auth/onboarding
 *    (name + mobile number + college + consent).
 *  - Users without a phone number or a college (incl. existing accounts) get 403 ONBOARDING_REQUIRED everywhere else
 *    until they finish onboarding (enforced in core/session.js).
 *  - The phone number is private: responses only ever carry a masked form (core/phone.js).
 */
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { body, validationResult } = require('express-validator');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const { checkRegistrationEnabled, checkLoginEnabled, getSettingValue } = require('../middleware/settings');
const google = require('../modules/core/google');
const { requireCaptcha } = require('../modules/core/captcha');
const { signToken } = require('../modules/core/session');
const { assignUsername } = require('../modules/profiles/onboarding');
const colleges = require('../modules/colleges/service');
const { normalizePhone, maskPhone, phoneTaken, PHONE_ERROR } = require('../modules/core/phone');
const identity = require('../modules/identity');

const CONSENT_VERSION = '2026-11-11';

const firstError = (req, res) => {
  const errors = validationResult(req);
  if (errors.isEmpty()) return false;
  res.status(400).json({ error: errors.array()[0].msg, field: errors.array()[0].path });
  return true;
};

const isOnboarded = (u) => Boolean(u.onboarding_completed_at && u.phone && (u.college_id || u.college_other_name));

/** Validates the mobile number in a body; returns { phone } or { error, field }. */
async function resolvePhone(raw, exceptUserId = null) {
  const phone = normalizePhone(raw);
  if (!phone) return { error: PHONE_ERROR, field: 'phone' };
  if (await phoneTaken(phone, exceptUserId)) return { error: 'This mobile number is already registered with another account', field: 'phone' };
  return { phone };
}

/** Shape of the signed-in user used by the frontend (sent to the owner only). */
async function sessionUser(userId) {
  const [[u]] = await db.query(
    `SELECT u.id, u.email, u.onboarding_completed_at, u.college_id, u.created_at, u.google_sub, u.phone,
            u.college_other_name, u.city_other_name, u.anon_alias,
            p.id AS profile_id, p.full_name, p.username, p.avatar_url, p.default_identity_mode,
            co.name AS college_name, ci.name AS city_name, ci.id AS city_id
     FROM users u JOIN profiles p ON p.user_id = u.id
     LEFT JOIN colleges co ON co.id = u.college_id LEFT JOIN cities ci ON ci.id = u.city_id
     WHERE u.id = ?`,
    [userId]
  );
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    onboarded: isOnboarded(u),
    // What the "Complete your profile" screen still needs (existing users without a phone, etc.)
    missing: [!u.phone && 'phone', !(u.college_id || u.college_other_name) && 'college', !u.onboarding_completed_at && 'profile'].filter(Boolean),
    phoneMasked: maskPhone(u.phone),
    // The user's own permanent anonymous name (only ever sent to its owner).
    anonAlias: u.anon_alias || null,
    profile: {
      id: u.profile_id, user_id: u.id, full_name: u.full_name, username: u.username, avatar_url: u.avatar_url,
      college: u.college_name || u.college_other_name || null, college_id: u.college_id,
      city: u.city_name || u.city_other_name || null, city_id: u.city_id,
      college_is_other: Boolean(!u.college_id && u.college_other_name),
      default_identity_mode: u.default_identity_mode, created_at: u.created_at,
    },
    googleConnected: Boolean(u.google_sub),
  };
}

const isCollegeId = (v) => v === 'other' || /^[0-9a-f-]{36}$/i.test(String(v || ''));
const otherCollegeValidators = [
  body('collegeOtherName').optional({ nullable: true }).isString().isLength({ max: 200 }),
  body('cityId').optional({ nullable: true }).isString().isLength({ max: 36 }),
  body('cityOtherName').optional({ nullable: true }).isString().isLength({ max: 200 }),
];

// POST /api/auth/signup
//   { fullName, email, password, phone, collegeId | 'other' (+ collegeOtherName, cityId | 'other', cityOtherName), consent }
router.post('/signup', checkRegistrationEnabled, requireCaptcha, [
  body('email').isEmail().withMessage('Enter a valid email').normalizeEmail(),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('fullName').trim().isLength({ min: 2, max: 80 }).withMessage('Enter your name'),
  body('phone').isString().withMessage(PHONE_ERROR).isLength({ max: 20 }).withMessage(PHONE_ERROR),
  body('collegeId').custom(isCollegeId).withMessage('Choose your college'),
  ...otherCollegeValidators,
  body('consent').equals('true').withMessage('Please accept the Privacy Policy and Disclaimer'),
], async (req, res) => {
  if (firstError(req, res)) return;
  try {
    const { email, password, fullName } = req.body;
    const p = await resolvePhone(req.body.phone);
    if (p.error) return res.status(400).json(p);
    const choice = await colleges.resolveChoice(req.body);
    if (choice.error) return res.status(400).json(choice);
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length) return res.status(400).json({ error: 'Email already registered' });

    const userId = uuidv4();
    const passwordHash = await bcrypt.hash(password, 12);
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        'INSERT INTO users (id, email, password_hash, consent_at, consent_version, phone, phone_updated_at) VALUES (?, ?, ?, NOW(), ?, ?, NOW())',
        [userId, email, passwordHash, CONSENT_VERSION, p.phone]
      );
      await conn.query('INSERT INTO profiles (id, user_id, full_name, college) VALUES (?, ?, ?, NULL)', [uuidv4(), userId, fullName.trim()]);
      await colleges.applyChoice(conn, userId, choice, { onboarding: true });
      await identity.userAlias(userId, conn);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      if (err.code === 'ER_DUP_ENTRY') return res.status(400).json({ error: 'Email already registered' });
      throw err;
    } finally {
      conn.release();
    }
    await assignUsername(userId, fullName);
    res.status(201).json({ message: 'Account created successfully', user: await sessionUser(userId), accessToken: signToken(userId, 0) });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ error: 'Failed to create account. Please try again.' });
  }
});

// POST /api/auth/login
router.post('/login', checkLoginEnabled, [body('email').isEmail().normalizeEmail(), body('password').notEmpty()], async (req, res) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) return res.status(400).json({ error: 'Invalid email or password' });
  try {
    const { email, password } = req.body;
    const [[user]] = await db.query('SELECT id, password_hash, is_suspended, suspension_reason, deleted_at, token_version FROM users WHERE email = ?', [email]);
    if (!user || user.deleted_at) return res.status(401).json({ error: 'Invalid email or password' });
    const ok = await bcrypt.compare(password, user.password_hash).catch(() => false);
    if (!ok) return res.status(401).json({ error: 'Invalid email or password' });
    if (user.is_suspended) return res.status(403).json({ error: 'Your account has been suspended', reason: user.suspension_reason || 'Contact administrator for more information' });
    await db.query('UPDATE users SET last_sign_in = NOW() WHERE id = ?', [user.id]);
    res.json({ user: await sessionUser(user.id), accessToken: signToken(user.id, user.token_version) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /api/auth/google { credential } — sign in or create; new accounts must then complete onboarding.
router.post('/google', checkLoginEnabled, async (req, res) => {
  if (!google.isConfigured()) return res.status(503).json({ error: 'Google sign-in is not configured', code: 'google_not_configured' });
  let g;
  try { g = await google.verifyIdToken(req.body && req.body.credential); } catch { return res.status(401).json({ error: 'Google sign-in failed. Please try again.' }); }
  try {
    let [[user]] = await db.query('SELECT id, google_sub, email_verified, is_suspended, suspension_reason, deleted_at, token_version FROM users WHERE google_sub = ?', [g.sub]);
    let isNew = false;
    if (!user) {
      [[user]] = await db.query('SELECT id, google_sub, email_verified, is_suspended, suspension_reason, deleted_at, token_version FROM users WHERE email = ?', [g.email]);
      if (user) {
        if (user.google_sub && user.google_sub !== g.sub) return res.status(409).json({ error: 'This email is linked to a different Google account' });
        // Only auto-link verified emails (prevents pre-registration takeover); others link from Settings.
        if (!user.email_verified) {
          return res.status(409).json({ error: 'An account with this email already exists. Sign in with your password, then connect Google in Settings.', code: 'link_required' });
        }
        await db.query('UPDATE users SET google_sub = ? WHERE id = ?', [g.sub, user.id]);
      }
    }
    if (!user) {
      if (!(await getSettingValue('registration_enabled', true))) return res.status(403).json({ error: 'New registrations are currently closed' });
      const userId = uuidv4();
      const unusableHash = await bcrypt.hash(require('crypto').randomBytes(32).toString('hex'), 10);
      const conn = await db.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query('INSERT INTO users (id, email, password_hash, google_sub, email_verified) VALUES (?, ?, ?, ?, 1)', [userId, g.email, unusableHash, g.sub]);
        // Name is prefilled from Google and confirmed during onboarding; no photo is copied (avatars are initials).
        await conn.query('INSERT INTO profiles (id, user_id, full_name, college) VALUES (?, ?, ?, NULL)', [uuidv4(), userId, (g.name || g.email.split('@')[0]).slice(0, 80)]);
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Account already exists. Try signing in again.' });
        throw err;
      } finally {
        conn.release();
      }
      user = { id: userId, token_version: 0, is_suspended: 0 };
      isNew = true;
    }
    if (user.deleted_at) return res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
    if (user.is_suspended) return res.status(403).json({ error: 'Your account has been suspended', reason: user.suspension_reason || 'Contact administrator for more information' });
    await db.query('UPDATE users SET last_sign_in = NOW() WHERE id = ?', [user.id]);
    const su = await sessionUser(user.id);
    res.json({ user: su, accessToken: signToken(user.id, user.token_version || 0), isNew, needsOnboarding: !su.onboarded });
  } catch (err) {
    console.error('Google sign-in error:', err);
    res.status(500).json({ error: 'Google sign-in failed. Please try again.' });
  }
});

/**
 * POST /api/auth/onboarding { fullName, phone, collegeId | 'other' (+ ...), consent } — required before using the app.
 * Also the blocking "Complete your profile" step for existing users: fields they already have may be omitted
 * (their college is kept when collegeId is absent; their phone when phone is absent).
 */
router.post('/onboarding', authenticateToken, [
  body('fullName').trim().isLength({ min: 2, max: 80 }).withMessage('Enter your name'),
  body('phone').optional({ nullable: true }).isString().isLength({ max: 20 }).withMessage(PHONE_ERROR),
  body('collegeId').optional({ nullable: true }).custom(isCollegeId).withMessage('Choose your college'),
  ...otherCollegeValidators,
  body('consent').equals('true').withMessage('Please accept the Privacy Policy and Disclaimer'),
], async (req, res) => {
  if (firstError(req, res)) return;
  try {
    const [[u]] = await db.query('SELECT phone, college_id, college_other_name FROM users WHERE id = ?', [req.user.id]);
    let phone = null;
    if (req.body.phone || !u.phone) {
      const p = await resolvePhone(req.body.phone, req.user.id);
      if (p.error) return res.status(400).json(p);
      phone = p.phone;
    }
    let choice = null;
    if (req.body.collegeId || !(u.college_id || u.college_other_name)) {
      choice = await colleges.resolveChoice(req.body);
      if (choice.error) return res.status(400).json(choice);
    }
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query('UPDATE profiles SET full_name = ? WHERE user_id = ?', [req.body.fullName.trim(), req.user.id]);
      await conn.query('UPDATE users SET consent_at = NOW(), consent_version = ? WHERE id = ?', [CONSENT_VERSION, req.user.id]);
      if (phone && phone !== u.phone) await conn.query('UPDATE users SET phone = ?, phone_updated_at = NOW() WHERE id = ?', [phone, req.user.id]);
      if (choice) await colleges.applyChoice(conn, req.user.id, choice, { onboarding: true });
      await conn.query('UPDATE users SET onboarding_completed_at = COALESCE(onboarding_completed_at, NOW()) WHERE id = ?', [req.user.id]);
      await identity.userAlias(req.user.id, conn);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    await assignUsername(req.user.id, req.body.fullName);
    res.json({ user: await sessionUser(req.user.id) });
  } catch (err) {
    console.error('Onboarding error:', err);
    res.status(500).json({ error: 'Could not save. Please try again.' });
  }
});

// POST /api/auth/google/link { credential } — connect Google to the signed-in account (emails must match)
router.post('/google/link', authenticateToken, async (req, res) => {
  if (!google.isConfigured()) return res.status(503).json({ error: 'Google sign-in is not configured', code: 'google_not_configured' });
  let g;
  try { g = await google.verifyIdToken(req.body && req.body.credential); } catch { return res.status(403).json({ error: 'Google verification failed' }); }
  if (g.email !== String(req.user.email).toLowerCase()) return res.status(400).json({ error: `Use the Google account for ${req.user.email}` });
  const [[other]] = await db.query('SELECT id FROM users WHERE google_sub = ? AND id <> ?', [g.sub, req.user.id]);
  if (other) return res.status(409).json({ error: 'That Google account is already connected to another Unicycle account' });
  await db.query('UPDATE users SET google_sub = ?, email_verified = 1 WHERE id = ?', [g.sub, req.user.id]);
  res.json({ ok: true, connected: true });
});

router.get('/google/status', authenticateToken, async (req, res) => {
  const [[u]] = await db.query('SELECT google_sub FROM users WHERE id = ?', [req.user.id]);
  res.json({ configured: google.isConfigured(), connected: Boolean(u && u.google_sub) });
});

// Account deletion moved to /api/account (kept here as an alias for older clients)
router.delete('/account', (req, res, next) => { req.url = '/'; require('./account').handle(req, res, next); });
router.get('/account/reauth', (req, res, next) => { req.url = '/reauth'; require('./account').handle(req, res, next); });

// GET /api/auth/me
router.get('/me', authenticateToken, async (req, res) => {
  const u = await sessionUser(req.user.id);
  if (!u) return res.status(404).json({ error: 'User not found' });
  res.json(u);
});

router.post('/logout', authenticateToken, (req, res) => res.json({ message: 'Logged out successfully' }));

module.exports = router;
module.exports.sessionUser = sessionUser;
module.exports.CONSENT_VERSION = CONSENT_VERSION;
module.exports.resolvePhone = resolvePhone;
module.exports.isOnboarded = isOnboarded;
