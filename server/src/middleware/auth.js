// Marketplace auth middleware — delegates to the shared session resolver so every route applies the same
// rules (deleted/suspended accounts, token version, onboarding gate, college scope).
const { requireSession, optionalSession } = require('../modules/core/session');

module.exports = { authenticateToken: requireSession, optionalAuth: optionalSession };
