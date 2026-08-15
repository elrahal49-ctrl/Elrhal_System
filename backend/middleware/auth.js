const { db } = require('../db/database');

function requireAuth(req, res, next) {
  const token = req.cookies && req.cookies.sid;
  if (!token) return res.status(401).json({ ok: false, error: 'غير مسجل دخول' });

  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return res.status(401).json({ ok: false, error: 'الجلسة غير صالحة' });

  if (new Date(session.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ ok: false, error: 'انتهت صلاحية الجلسة' });
  }

  req.userId = session.user_id;
  req.username = session.username;
  next();
}

module.exports = { requireAuth };
