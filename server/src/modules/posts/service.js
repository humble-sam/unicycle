/**
 * Post loading and serialization (round 2). Callers restrict rows to communities the viewer may read
 * (access.visibleCommunitySql). Authors are exposed only through identity.publicAuthor (alias or display name,
 * opaque per-community handle) — never user ids, usernames, emails or avatar URLs. Community posts carry no media.
 */
const db = require('../../config/database');
const identity = require('../identity');
const { canViewProduct } = require('../marketplace/scope');
const { parseJson } = require('../core/http');

const POST_SELECT = `
  p.*, ap.full_name AS author_name, (au.deleted_at IS NOT NULL) AS author_deleted,
  c.slug AS c_slug, c.name AS c_name, c.accent AS c_accent, c.icon AS c_icon, c.template AS c_template`;

const POST_JOINS = `
  JOIN communities c ON c.id = p.community_id
  JOIN profiles ap ON ap.user_id = p.author_id
  JOIN users au ON au.id = p.author_id`;

async function moderatedCommunityIds(userId) {
  if (!userId) return new Set();
  const [rows] = await db.query(
    `SELECT community_id FROM community_members WHERE user_id = ? AND status = 'active' AND role IN ('moderator','admin')`,
    [userId]
  );
  return new Set(rows.map((r) => r.community_id));
}

async function blockedUserIds(userId) {
  if (!userId) return new Set();
  const [rows] = await db.query(
    'SELECT blocked_id AS id FROM blocks WHERE blocker_id = ? UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?',
    [userId, userId]
  );
  return new Set(rows.map((r) => r.id));
}

/** viewer = req.user (with id, collegeId, cityId, onboarded) or null */
async function hydrate(rows, viewer) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const viewerId = viewer ? viewer.id : null;

  const [votes, saves, mods, polls, products] = await Promise.all([
    viewerId ? db.query('SELECT post_id, value FROM post_votes WHERE user_id = ? AND post_id IN (?)', [viewerId, ids]).then((r) => r[0]) : [],
    viewerId ? db.query('SELECT post_id FROM saved_posts WHERE user_id = ? AND post_id IN (?)', [viewerId, ids]).then((r) => r[0]) : [],
    moderatedCommunityIds(viewerId),
    (async () => {
      const pollIds = rows.filter((r) => r.type === 'poll').map((r) => r.id);
      if (!pollIds.length) return { options: [], mine: [] };
      const [options] = await db.query('SELECT id, post_id, position, label, vote_count FROM poll_options WHERE post_id IN (?) ORDER BY position', [pollIds]);
      const mine = viewerId ? (await db.query('SELECT post_id, option_id FROM poll_votes WHERE user_id = ? AND post_id IN (?)', [viewerId, pollIds]))[0] : [];
      return { options, mine };
    })(),
    (async () => {
      const productIds = [...new Set(rows.map((r) => r.product_id).filter(Boolean))];
      if (!productIds.length) return [];
      const [prods] = await db.query(
        `SELECT pr.id, pr.user_id, pr.title, pr.price, pr.category, pr.\`condition\`, pr.negotiable, pr.images, pr.is_active,
                pr.is_flagged, pr.college_id, pr.city_id, pr.visibility, co.name AS college_name
         FROM products pr LEFT JOIN colleges co ON co.id = pr.college_id WHERE pr.id IN (?)`,
        [productIds]
      );
      return prods;
    })(),
  ]);

  const voteMap = new Map(votes.map((v) => [v.post_id, v.value]));
  const saveSet = new Set(saves.map((s) => s.post_id));
  const productMap = new Map(products.map((p) => [p.id, p]));

  return rows.map((r) => {
    const author = identity.publicAuthor(r, { contextType: 'community', contextId: r.community_id, viewerId });
    let poll = null;
    if (r.type === 'poll') {
      const options = polls.options.filter((o) => o.post_id === r.id);
      const mine = polls.mine.find((m) => m.post_id === r.id);
      poll = {
        options: options.map((o) => ({ id: o.id, label: o.label, votes: o.vote_count })),
        totalVotes: options.reduce((s, o) => s + o.vote_count, 0),
        myOptionId: mine ? mine.option_id : null,
      };
    }
    let listing = null;
    const pr = r.product_id && productMap.get(r.product_id);
    if (pr) {
      // Listing cards respect marketplace scope; out-of-scope viewers see nothing about the listing.
      listing = canViewProduct(viewer, pr)
        ? { id: pr.id, title: pr.title, price: pr.price, category: pr.category, condition: pr.condition, negotiable: Boolean(pr.negotiable), image: parseJson(pr.images, [])[0] || null, college: pr.college_name }
        : { unavailable: true };
    }
    const removed = r.status === 'removed' || r.status === 'deleted';
    const canModerate = mods.has(r.community_id);
    return {
      id: r.id,
      community: { id: r.community_id, slug: r.c_slug, name: r.c_name, accent: r.c_accent, icon: r.c_icon, template: r.c_template },
      author,
      isAnonymous: author.isAnonymous,
      type: r.type,
      title: removed ? `[${r.status}]` : r.title,
      body: removed ? null : r.body,
      url: removed ? null : r.url,
      link: r.url && !removed ? { url: r.url, title: r.link_title, description: r.link_description, image: null } : null,
      media: [],
      listing: removed ? null : listing,
      poll,
      score: r.score, upvotes: r.upvotes, downvotes: r.downvotes, commentCount: r.comment_count,
      isPinned: Boolean(r.is_pinned), isAnnouncement: Boolean(r.is_announcement), isLocked: Boolean(r.is_locked),
      status: r.status, removedReason: canModerate ? r.removed_reason : null,
      editedAt: r.edited_at, createdAt: r.created_at,
      viewer: { vote: voteMap.get(r.id) || 0, saved: saveSet.has(r.id), canModerate, isAuthor: author.isMine },
    };
  });
}

async function loadPost(postId) {
  const [rows] = await db.query(`SELECT ${POST_SELECT} FROM posts p ${POST_JOINS} WHERE p.id = ?`, [postId]);
  return rows[0] || null;
}

module.exports = { POST_SELECT, POST_JOINS, hydrate, loadPost, moderatedCommunityIds, blockedUserIds };
