/**
 * Single token → user resolution for every route (marketplace, platform, realtime).
 * Checks: signature, account exists and not deleted, token version (bumped on deletion / forced logout),
 * suspension, and onboarding (round 3: a mobile number and a college — listed or "Other" — are required).
 * Attaches the user's college/city scope (city may be NULL for "Other city" users).
 */
const jwt = require('jsonwebtoken');
const db = require('../../config/database');

// Paths a signed-in user may call before finishing onboarding (relative to /api).
const ONBOARDING_ALLOWED = [
  /^\/auth\/(me|logout|onboarding|google)(\/|$)/,
  /^\/colleges(\/|$)/,
  /^\/platform\/status$/,
  /^\/account(\/|$)/, // a user may always delete their account
];

const isOnboardingAllowed = (originalUrl) => {
  const p = String(originalUrl || '').split('?')[0].replace(/^\/api/, '');
  return ONBOARDING_ALLOWED.some((re) => re.test(p));
};

const bearer = (req) => {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.slice(7) : null;
};

/**
 * Returns { user } or { error: { status, body } }.
 * user = { id, email, collegeId, cityId, onboarded, tokenVersion }
 */
async function resolveToken(token) {
  if (!token) return { error: { status: 401, body: { error: 'Access token required' } } };
  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') return { error: { status: 401, body: { error: 'Token expired' } } };
    return { error: { status: 401, body: { error: 'Invalid token' } } };
  }
  const [rows] = await db.query(
    `SELECT id, email, is_suspended, deleted_at, token_version, college_id, city_id, onboarding_completed_at,
            (phone IS NOT NULL) AS has_phone, college_other_name
     FROM users WHERE id = ?`,
    [decoded.userId]
  );
  const u = rows[0];
  if (!u || u.deleted_at) return { error: { status: 401, body: { error: 'User not found' } } };
  if (Number(decoded.tv || 0) !== Number(u.token_version || 0)) return { error: { status: 401, body: { error: 'Session expired. Please sign in again.' } } };
  if (u.is_suspended) return { error: { status: 403, body: { error: 'Your account has been suspended' } } };
  return {
    user: {
      id: u.id, email: u.email, collegeId: u.college_id, cityId: u.city_id, collegeIsOther: Boolean(!u.college_id && u.college_other_name),
      onboarded: Boolean(u.onboarding_completed_at && Number(u.has_phone) && (u.college_id || u.college_other_name)),
      tokenVersion: u.token_version,
    },
  };
}

const onboardingError = { status: 403, body: { error: 'Please complete your profile (mobile number and college) to continue', code: 'ONBOARDING_REQUIRED' } };

/** Express middleware: requires a valid, onboarded user (except on onboarding-allowed paths). */
async function requireSession(req, res, next) {
  try {
    const { user, error } = await resolveToken(bearer(req));
    if (error) return res.status(error.status).json(error.body);
    if (!user.onboarded && !isOnboardingAllowed(req.originalUrl)) return res.status(onboardingError.status).json(onboardingError.body);
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Express middleware: user if a valid token is present; guests continue. Incomplete onboarding → 403. */
async function optionalSession(req, res, next) {
  const token = bearer(req);
  if (!token) { req.user = null; return next(); }
  try {
    const { user, error } = await resolveToken(token);
    if (error) { req.user = null; return next(); } // bad/expired token on a public route: treat as guest
    if (!user.onboarded && !isOnboardingAllowed(req.originalUrl)) return res.status(onboardingError.status).json(onboardingError.body);
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** For WebSocket / non-HTTP use: a usable (onboarded) user or null. */
async function userFromToken(token) {
  const { user } = await resolveToken(token).catch(() => ({}));
  return user && user.onboarded ? user : null;
}

function signToken(userId, tokenVersion = 0) {
  return jwt.sign({ userId, tv: tokenVersion }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });
}

module.exports = { resolveToken, requireSession, optionalSession, userFromToken, signToken, isOnboardingAllowed, bearer };
