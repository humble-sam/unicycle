/**
 * Content safety helpers: plain-text normalisation, banned-word filter, link controls, mention parsing.
 * User content is stored as plain text (markdown subset) and rendered safely on the client —
 * we strip any HTML here as defence in depth.
 */
const db = require('../../config/database');
const { badRequest } = require('../core/http');

const TAGS = /<\/?[a-z][^>]*>/gi;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanText(value, maxLength) {
  if (value === undefined || value === null) return null;
  let s = String(value).replace(CONTROL, '').replace(TAGS, '').trim();
  if (maxLength && s.length > maxLength) s = s.slice(0, maxLength);
  return s;
}

// ---- Banned words (cached 60 s) ------------------------------------------------------------
let cache = { at: 0, rows: [] };
async function loadBannedWords() {
  if (Date.now() - cache.at < 60000) return cache.rows;
  try {
    const [rows] = await db.query('SELECT community_id, word, action FROM banned_words');
    cache = { at: Date.now(), rows };
  } catch {
    // Table may not exist yet during first deploy; fail open but keep previous cache.
  }
  return cache.rows;
}
const clearBannedWordCache = () => { cache = { at: 0, rows: [] }; };

const escapeRe = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Returns { blocked: string|null, flagged: boolean } for the given text in a community. */
async function checkBannedWords(text, communityId) {
  if (!text) return { blocked: null, flagged: false };
  const rows = await loadBannedWords();
  const lower = text.toLowerCase();
  let flagged = false;
  for (const r of rows) {
    if (r.community_id && r.community_id !== communityId) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(r.word.toLowerCase())}($|[^\\p{L}\\p{N}])`, 'u');
    if (re.test(lower)) {
      if (r.action === 'block') return { blocked: r.word, flagged: true };
      flagged = true;
    }
  }
  return { blocked: null, flagged };
}

async function assertAllowed(texts, communityId) {
  for (const t of texts) {
    const res = await checkBannedWords(t, communityId);
    if (res.blocked) throw badRequest('Your post contains language that is not allowed here', 'banned_word');
  }
}

// ---- Links -----------------------------------------------------------------------------------
const URL_RE = /\bhttps?:\/\/[^\s<>"')]+/gi;
const MAX_LINKS_NEW_ACCOUNT = 2;

function countLinks(text) {
  return (String(text || '').match(URL_RE) || []).length;
}

/** New accounts (< 24 h) may include at most a couple of links — a cheap, effective spam brake. */
function assertLinkPolicy(text, accountCreatedAt) {
  const ageMs = Date.now() - new Date(accountCreatedAt).getTime();
  if (ageMs < 24 * 3600 * 1000 && countLinks(text) > MAX_LINKS_NEW_ACCOUNT) {
    throw badRequest('New accounts can share up to 2 links per post for the first day', 'link_limit');
  }
}

function isSafeHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

// ---- Mentions --------------------------------------------------------------------------------
const MENTION_RE = /(^|[^\w@])@([a-z0-9_]{3,30})\b/gi;
const ROLE_MENTIONS = new Set(['moderators', 'mods', 'admins']);

function extractMentions(text) {
  const users = new Set();
  const roles = new Set();
  let m;
  const s = String(text || '');
  MENTION_RE.lastIndex = 0;
  while ((m = MENTION_RE.exec(s)) && users.size < 20) {
    const name = m[2].toLowerCase();
    if (ROLE_MENTIONS.has(name)) roles.add(name === 'admins' ? 'admin' : 'moderator');
    else users.add(name);
  }
  return { usernames: [...users], roles: [...roles] };
}

module.exports = {
  cleanText, checkBannedWords, assertAllowed, clearBannedWordCache, countLinks, assertLinkPolicy,
  isSafeHttpUrl, extractMentions, URL_RE,
};
