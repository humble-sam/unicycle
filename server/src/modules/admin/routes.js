/**
 * Platform admin API, mounted inside the existing admin API at /api/admin/platform. Uses the admin JWT and the
 * admin roles (super_admin / admin / moderator). Each area lives in its own file; the per-route role is set where
 * the route is defined. The full permission matrix is documented in docs/ADMIN_AUDIT.md and enforced by
 * server/tests/admin.test.js.
 *
 * Removed in round 2 (tables kept): college email domains, verification queue, channel/flair management,
 * per-community member lists (members are a count only).
 */
const express = require('express');
const { authenticateAdmin } = require('../../middleware/adminAuth');
const { errorHandler } = require('../core/http');

const router = express.Router();
router.use(authenticateAdmin);

router.use(require('./communities').router);
router.use(require('./places').router);
router.use(require('./suggestions').router);
router.use(require('./moderation').router);
router.use(require('./tasks').router);
router.use(require('./freelancers').router);
router.use(require('./insights').router);

router.use(errorHandler);

module.exports = router;
