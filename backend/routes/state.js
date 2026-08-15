const express = require('express');
const { db } = require('../db/database');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// GET /api/state — يرجّع كامل بيانات التطبيق (يتطلب تسجيل دخول)
router.get('/', requireAuth, (req, res) => {
  const row = db.prepare('SELECT data FROM app_state WHERE id = 1').get();
  res.json(JSON.parse(row.data));
});

// PUT /api/state — يحفظ كامل بيانات التطبيق (يتطلب تسجيل دخول)
router.put('/', requireAuth, (req, res) => {
  const data = req.body;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return res.status(400).json({ ok: false, error: 'صيغة بيانات غير صحيحة' });
  }
  db.prepare('UPDATE app_state SET data = ?, updated_at = ? WHERE id = 1').run(
    JSON.stringify(data),
    new Date().toISOString()
  );
  res.json({ ok: true });
});

module.exports = router;
