/**
 * Shared author/user projection and anonymity handling, so every endpoint exposes the same public fields
 * and anonymous authors are hidden consistently.
 */

// SELECT fragment for an author joined as `alias` (profiles table).
const authorColumns = (alias = 'ap') => `
  ${alias}.user_id AS author_user_id, ${alias}.username AS author_username, ${alias}.full_name AS author_name,
  ${alias}.avatar_url AS author_avatar, ${alias}.is_verified_student AS author_verified,
  ${alias}.verified_college AS author_college, (${alias}.post_karma + ${alias}.comment_karma) AS author_karma`;

function authorFromRow(row) {
  if (!row.author_user_id) return null;
  return {
    id: row.author_user_id,
    username: row.author_username,
    name: row.author_name,
    avatarUrl: row.author_avatar,
    isVerifiedStudent: Boolean(row.author_verified),
    college: row.author_college || null,
    karma: Number(row.author_karma || 0),
  };
}

/**
 * Returns the author object to expose. Anonymous content shows no identity unless the viewer moderates
 * the community (moderators see who posted, flagged as anonymous) or is the author.
 */
function visibleAuthor(row, { viewerId, canModerate }) {
  const author = authorFromRow(row);
  if (!row.is_anonymous) return { author, isAnonymous: false };
  const isSelf = viewerId && author && author.id === viewerId;
  if (canModerate || isSelf) return { author, isAnonymous: true, revealedToYou: true };
  return { author: null, isAnonymous: true };
}

const publicUser = (p) => p && ({
  id: p.user_id,
  username: p.username,
  name: p.full_name,
  avatarUrl: p.avatar_url,
  isVerifiedStudent: Boolean(p.is_verified_student),
  college: p.verified_college || p.college || null,
});

module.exports = { authorColumns, authorFromRow, visibleAuthor, publicUser };
