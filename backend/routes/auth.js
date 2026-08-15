const express = require('express');
const crypto = require('crypto');
const { db, uid } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';
const SESSION_HOURS = Number(process.env.SESSION_HOURS || 12);

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: SESSION_HOURS * 60 * 60 * 1000
  };
}

// POST /api/auth/login
router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ ok: false, error: 'اكتب اسم المستخدم وكلمة المرور' });
  }

  const row = db.prepare('SELECT data FROM app_state WHERE id = 1').get();
  const data = JSON.parse(row.data);
  const user = (data.users || []).find(
    u => u.username === username && u.password === password && u.active !== false
  );

  if (!user) {
    return res.status(401).json({ ok: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
  }

  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_HOURS * 60 * 60 * 1000);

  db.prepare(
    'INSERT INTO sessions (token, user_id, username, created_at, expires_at) VALUES (?, ?, ?, ?, ?)'
  ).run(token, user.id, user.username, now.toISOString(), expires.toISOString());

  res.cookie('sid', token, cookieOptions());
  res.json({ ok: true, userId: user.id, username: user.username, isAdmin: !!user.isAdmin });
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  const token = req.cookies && req.cookies.sid;
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  res.clearCookie('sid');
  res.json({ ok: true });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ ok: true, userId: req.userId, username: req.username });
});

module.exports = router;
