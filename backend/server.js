require('dotenv').config();
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');

const authRoutes = require('./routes/auth');
const stateRoutes = require('./routes/state');

const app = express();
const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

// أمان أساسي — CSP مفتوحة شوية عشان الـ CDNs المستخدمة (Tailwind, FontAwesome, Chart.js)
app.use(
  helmet({
    contentSecurityPolicy: false // شغّلها وضبطها لاحقًا لو حبيت أمان أشد بعد ما تراجع مصادر الـ CDN المستخدمة
  })
);

app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

// ملفات الواجهة الأمامية (HTML / CSS / JS)
app.use(express.static(FRONTEND_DIR));

// مسارات الـ API
app.use('/api/auth', authRoutes);
app.use('/api/state', stateRoutes);

// أي مسار تاني (غير API) يرجّع صفحة التطبيق الرئيسية
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'غير موجود' });
});

app.listen(PORT, () => {
  console.log(`✔ نظام الرحال شغال على: http://localhost:${PORT}`);
});
