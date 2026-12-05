// Platform auth helpers (same rules as the marketplace; see core/session.js).
const { requireSession, optionalSession, userFromToken } = require('./session');

module.exports = { requireUser: requireSession, optionalUser: optionalSession, userFromToken };
