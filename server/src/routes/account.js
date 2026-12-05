/**
 * /api/account — account-level actions for the signed-in user.
 *   DELETE /api/account        { confirm: "DELETE", password? | googleCredential?, deleteContent?: boolean }
 *   GET    /api/account/reauth which re-authentication methods are available
 *   PUT    /api/account/college { collegeId | 'other' (+ collegeOtherName, cityId | 'other', cityOtherName) }
 *                              — once per cooldown period (default 30 days); auto-joins the new college community
 *   PUT    /api/account/phone  { phone } — change the private mobile number (response is masked)
 */
const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const db = require('../config/database');
const { authenticateToken } = require('../middleware/auth');
const google = require('../modules/core/google');
const colleges = require('../modules/colleges/service');
const { deleteAccount } = require('../modules/profiles/deletion');
const { maskPhone } = require('../modules/core/phone');

const router = express.Router();
router.use(authenticateToken);

const deleteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again later.' } });

router.get('/reauth', async (req, res) => {
  const [[u]] = await db.query('SELECT google_sub FROM users WHERE id = ?', [req.user.id]);
  res.json({ password: true, google: Boolean(u && u.google_sub && google.isConfigured()) });
});

router.delete('/', deleteLimiter, async (req, res) => {
  try {
    const { confirm, password, googleCredential, deleteContent } = req.body || {};
    if (confirm !== 'DELETE') return res.status(400).json({ error: 'Type DELETE to confirm' });
    const [[user]] = await db.query('SELECT id, password_hash, google_sub FROM users WHERE id = ?', [req.user.id]);
    if (password && typeof password === 'string') {
      const ok = await bcrypt.compare(password, user.password_hash).catch(() => false);
      // 403, not 401: a typo must not look like an expired session (the client logs out on 401)
      if (!ok) return res.status(403).json({ error: 'Incorrect password', code: 'wrong_password' });
    } else if (googleCredential && user.google_sub && google.isConfigured()) {
      let ok = false;
      try { ok = (await google.verifyIdToken(googleCredential)).sub === user.google_sub; } catch { ok = false; }
      if (!ok) return res.status(403).json({ error: 'Google confirmation did not match this account', code: 'wrong_google' });
    } else {
      return res.status(400).json({ error: 'Enter your password to confirm', code: 'reauth_required' });
    }
    const result = await deleteAccount(req.user.id, { deleteContent: deleteContent === true });
    res.json({ ok: true, ...result });
  } catch (err) {
    console.error('Account deletion error:', err);
    res.status(500).json({ error: 'Could not delete your account. Nothing was changed — please try again.' });
  }
});

router.put('/college', async (req, res) => {
  try {
    const choice = await colleges.resolveChoice(req.body);
    if (choice.error) return res.status(400).json(choice);
    const [[u]] = await db.query('SELECT college_id, college_other_name, city_id, college_changed_at FROM users WHERE id = ?', [req.user.id]);
    if (choice.college && u.college_id === choice.college.id) return res.json({ ok: true, unchanged: true });
    if (choice.other && !u.college_id && u.college_other_name === choice.other.name && u.city_id === choice.other.cityId) {
      return res.json({ ok: true, unchanged: true });
    }
    const days = await colleges.cooldownDays();
    if (u.college_changed_at && Date.now() - new Date(u.college_changed_at).getTime() < days * 86400000) {
      const next = new Date(new Date(u.college_changed_at).getTime() + days * 86400000);
      return res.status(429).json({ error: `You can change your college again on ${next.toDateString()}`, code: 'college_cooldown', nextChangeAt: next.toISOString() });
    }
    const conn = await db.getConnection();
    try {
      await conn.beginTransaction();
      await colleges.applyChoice(conn, req.user.id, choice);
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    const c = choice.college;
    res.json({ ok: true, college: c ? { id: c.id, name: c.name, city: c.city_name } : { id: null, name: choice.other.name, city: null, isOther: true } });
  } catch (err) {
    console.error('College change error:', err);
    res.status(500).json({ error: 'Could not change your college' });
  }
});

router.put('/phone', async (req, res) => {
  try {
    const { resolvePhone } = require('./auth');
    const p = await resolvePhone(req.body && req.body.phone, req.user.id);
    if (p.error) return res.status(400).json(p);
    await db.query('UPDATE users SET phone = ?, phone_updated_at = NOW() WHERE id = ?', [p.phone, req.user.id]);
    res.json({ ok: true, phoneMasked: maskPhone(p.phone) });
  } catch (err) {
    console.error('Phone change error:', err);
    res.status(500).json({ error: 'Could not save your mobile number' });
  }
});

module.exports = router;
