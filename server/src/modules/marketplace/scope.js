/**
 * Marketplace scope (round 2, extended in round 3): a viewer sees a listing iff
 *   - they own it (unless it was deleted), or
 *   - it is from their own college, or
 *   - it is city-visible and from their own city.
 * Round 3:
 *   - "Other" college users (no college_id) see city-visible listings in the city they chose; users who chose
 *     "Other city" have no marketplace yet (empty state) — see docs/DECISIONS.md.
 *   - Deleted listings (soft delete, deleted_at) are invisible to everyone, owner included (404).
 *   - Sold/rented listings (sold_at) leave public lists and search; the owner still sees them under "Sold", and
 *     in-scope viewers who open a direct link (e.g. from an enquiry) see them marked as sold.
 * Listings with neither a college nor a city (legacy, seller never onboarded) are visible to the owner only.
 * Guests see none. Admin routes bypass this module.
 */
function canViewProduct(viewer, p) {
  if (!p || p.deleted_at) return false;
  if (viewer && p.user_id === viewer.id) return true;
  if (!p.is_active || p.is_flagged) return false;
  if (!viewer || !viewer.onboarded) return false;
  if (p.college_id && p.college_id === viewer.collegeId) return true;
  return p.visibility === 'city' && Boolean(p.city_id) && p.city_id === viewer.cityId;
}

/** Can this viewer browse the marketplace at all? (False for guests and "Other city" users.) */
const hasMarketplace = (viewer) => Boolean(viewer && (viewer.collegeId || viewer.cityId));

/** SQL fragment for alias `p` (excluding the owner shortcut); params from scopeParams(viewer). NULLs never match. */
function scopeSql(alias = 'p', mode = 'all') {
  if (mode === 'college') return `(${alias}.college_id = ?)`;
  if (mode === 'city') return `(${alias}.visibility = 'city' AND ${alias}.city_id = ? AND (${alias}.college_id IS NULL OR ${alias}.college_id <> ?))`;
  return `(${alias}.college_id = ? OR (${alias}.visibility = 'city' AND ${alias}.city_id = ?))`;
}
function scopeParams(viewer, mode = 'all') {
  const college = (viewer && viewer.collegeId) || '__none__';
  const city = (viewer && viewer.cityId) || '__none__';
  if (mode === 'college') return [college];
  if (mode === 'city') return [city, college];
  return [college, city];
}

/** Live = not deleted, not sold, active, not flagged (public lists and search). */
const liveSql = (alias = 'p') => `(${alias}.deleted_at IS NULL AND ${alias}.sold_at IS NULL AND ${alias}.is_active = TRUE AND ${alias}.is_flagged = 0)`;

module.exports = { canViewProduct, hasMarketplace, scopeSql, scopeParams, liveSql };
