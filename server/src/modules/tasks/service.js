/**
 * Freelancing task marketplace (round 2) — scope, loading and identity-safe serialization.
 *
 * Scope: a task is visible to onboarded users in the task's city (all colleges there), plus always to its poster
 * and acceptor. Removed tasks are visible only to the poster. Out of scope → 404.
 * Identity: poster and acceptor each appear in the mode they chose (per-task alias or display name). Payloads never
 * contain user ids; the acceptor's identity is shown only to the poster and the acceptor.
 */
const db = require('../../config/database');
const identity = require('../identity');
const { notFound } = require('../core/http');

const TASK_SELECT = `t.*, tc.slug AS category_slug, tc.name AS category_name, co.name AS college_name,
  pp.full_name AS poster_name, (pu.deleted_at IS NOT NULL) AS poster_deleted,
  ap.full_name AS acceptor_name`;
const TASK_JOINS = `LEFT JOIN task_categories tc ON tc.id = t.category_id
  JOIN colleges co ON co.id = t.college_id
  JOIN profiles pp ON pp.user_id = t.poster_id JOIN users pu ON pu.id = t.poster_id
  LEFT JOIN profiles ap ON ap.user_id = t.acceptor_id`;

/** Lazily expire open tasks whose deadline has passed (also run by the hourly job). */
async function expireOverdue() {
  await db.query(`UPDATE tasks SET status = 'expired' WHERE status = 'open' AND deadline IS NOT NULL AND deadline < CURDATE()`);
}

function canView(t, viewer) {
  if (!viewer) return false;
  if (t.poster_id === viewer.id) return true;
  if (t.removed_at) return false;
  if (t.acceptor_id && t.acceptor_id === viewer.id) return true;
  return Boolean(viewer.onboarded && viewer.cityId && t.city_id === viewer.cityId);
}

async function loadTask(id) {
  const [rows] = await db.query(`SELECT ${TASK_SELECT} FROM tasks t ${TASK_JOINS} WHERE t.id = ?`, [id]);
  return rows[0] || null;
}

async function loadTaskForViewer(id, viewer) {
  const t = await loadTask(id);
  if (!t || !canView(t, viewer)) throw notFound('Task not found');
  return t;
}

function person(t, who, viewerId) {
  const userId = who === 'poster' ? t.poster_id : t.acceptor_id;
  const mode = who === 'poster' ? t.poster_mode : t.acceptor_mode;
  const alias = who === 'poster' ? t.poster_alias : t.acceptor_alias;
  const name = who === 'poster' ? t.poster_name : t.acceptor_name;
  if (who === 'poster' && t.poster_deleted) return { handle: 'deleted', name: 'Deleted user', isAnonymous: false, isMine: false };
  return {
    handle: identity.handleFor('task', t.id, userId, mode, alias || ''),
    name: mode === 'anonymous' ? (alias || 'Anonymous') : (name || 'Student'),
    isAnonymous: mode === 'anonymous',
    isMine: Boolean(viewerId && userId === viewerId),
  };
}

function serialize(t, viewer) {
  const viewerId = viewer ? viewer.id : null;
  const isPoster = viewerId === t.poster_id;
  const isAcceptor = Boolean(t.acceptor_id) && viewerId === t.acceptor_id;
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    budget: Number(t.budget),
    currency: 'INR',
    deadline: t.deadline,
    isUrgent: Boolean(t.is_urgent),
    status: t.removed_at ? 'removed' : t.status,
    category: t.category_slug ? { slug: t.category_slug, name: t.category_name } : null,
    college: { name: t.college_name },
    poster: person(t, 'poster', viewerId),
    acceptor: t.acceptor_id && (isPoster || isAcceptor) ? person(t, 'acceptor', viewerId) : null,
    viewer: {
      isPoster, isAcceptor,
      canAccept: Boolean(viewer && !isPoster && t.status === 'open' && !t.removed_at),
      canMessage: Boolean(viewer && !t.removed_at && (isPoster ? Boolean(t.acceptor_id) : true)),
    },
    removedReason: isPoster ? t.removed_reason : null,
    acceptedAt: t.accepted_at, completedAt: t.completed_at, cancelledAt: t.cancelled_at,
    lastActivityAt: t.last_activity_at, createdAt: t.created_at,
  };
}

module.exports = { TASK_SELECT, TASK_JOINS, expireOverdue, canView, loadTask, loadTaskForViewer, serialize };
