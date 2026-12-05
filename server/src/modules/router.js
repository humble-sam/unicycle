/**
 * Community & chat platform API, mounted at /api by app.js (after the marketplace routes, which keep priority).
 * Each feature lives in its own module; this file only wires paths.
 */
const express = require('express');
const { errorHandler } = require('./core/http');

const router = express.Router();

const communities = require('./communities/routes');
const posts = require('./posts/routes');
const comments = require('./posts/comments');
const channels = require('./chat/channels');
const profiles = require('./profiles/routes');
const moderation = require('./moderation/routes');
const discovery = require('./discovery/routes');

router.use('/communities', communities.router);
router.use('/invites', communities.invites);
router.use('/posts/:postId/comments', comments.postComments);
router.use('/posts', posts.router);
router.use('/comments', comments.comments);
router.use('/channels', channels.channels);
router.use('/messages', channels.messages);
router.use('/conversations', require('./chat/dms').router);
router.use('/inbox', require('./chat/inbox').router);
router.use('/media', require('./storage/routes').router);
router.use('/users', profiles.users);
router.use('/me', profiles.me);
router.use('/notifications', require('./notifications/routes'));
router.use('/reports/community', moderation.reports); // /api/reports is the marketplace's product-report API
router.use('/mod', moderation.mod);
router.use('/events', require('./events/routes'));
router.use('/freelancers', require('./freelancers/routes'));
router.use('/tasks', require('./tasks/routes'));
router.use('/realtime', require('./realtime/routes'));
router.use('/', discovery.router);

// Feature status for the UI (so it can say plainly what is and isn't configured).
router.get('/platform/status', (req, res) => {
  res.json({
    push: require('./notifications/push').isConfigured(),
    imageSafety: require('./moderation/imageSafety').isConfigured(),
    storage: require('./storage/providers').s3Configured() ? 's3' : 'local',
    captcha: require('./core/captcha').isConfigured() ? { provider: process.env.CAPTCHA_PROVIDER, siteKey: process.env.CAPTCHA_SITE_KEY } : null,
    demoMode: process.env.NODE_ENV !== 'production' && process.env.DEMO_MODE === 'true',
    googleClientId: process.env.GOOGLE_CLIENT_ID || null, // public by design (used by the browser)
  });
});

router.use(errorHandler);

module.exports = router;
