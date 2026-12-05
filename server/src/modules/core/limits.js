/**
 * Per-user (or per-IP for guests) rate limits for write actions. In-memory per process: adequate for a
 * single Passenger process; with several processes the effective limit scales with process count
 * (documented in docs/DEPLOYMENT.md). The global /api limiter in app.js still applies.
 */
const rateLimit = require('express-rate-limit');

const keyByUser = (req) => (req.user ? `u:${req.user.id}` : `ip:${req.ip}`);

const make = (windowMs, limit, message) => rateLimit({
  windowMs,
  limit,
  keyGenerator: keyByUser,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: message, code: 'rate_limited' },
  skip: () => process.env.NODE_ENV === 'test' && !process.env.TEST_RATE_LIMITS,
});

module.exports = {
  postLimiter: make(10 * 60 * 1000, 10, 'You are posting very fast. Try again in a few minutes.'),
  commentLimiter: make(60 * 1000, 12, 'You are commenting very fast. Take a breather.'),
  voteLimiter: make(60 * 1000, 90, 'Too many votes in a short time.'),
  messageLimiter: make(10 * 1000, 15, 'You are sending messages too quickly.'),
  reportLimiter: make(60 * 60 * 1000, 30, 'Too many reports in an hour.'),
  uploadLimiter: make(10 * 60 * 1000, 30, 'Too many uploads. Try again later.'),
  followLimiter: make(60 * 60 * 1000, 120, 'Too many follow actions.'),
  verifyLimiter: make(60 * 60 * 1000, 8, 'Too many verification attempts. Try again later.'),
  searchLimiter: make(60 * 1000, 60, 'Too many searches. Slow down a little.'),
  keyByUser,
};
