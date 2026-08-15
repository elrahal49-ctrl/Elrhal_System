const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite'); // مدمجة جوه Node.js نفسه (Node 22+) — مفيش أي بناء/تثبيت ملحقات مطلوب

const DB_FILE = path.join(__dirname, 'alrahal.sqlite');
const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL');

// ---------------------------------------------------------------------
// الجداول
// ---------------------------------------------------------------------
// app_state: صف واحد ثابت (id=1) يحمل كامل بيانات التطبيق كـ JSON.
// نفس الطريقة اللي كانت متبعة في localStorage، لكن الآن محفوظة في SQLite
// على السيرفر بدل المتصفح، وخلف تسجيل دخول حقيقي.
db.exec(`
  CREATE TABLE IF NOT EXISTS app_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    data TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    username TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );
`);

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2);
}

// نفس هيكل seed() الموجود في الواجهة الأمامية بالضبط، عشان التطبيق يشتغل زي ما هو
function seedData() {
  return {
    users: [{ id: uid(), username: 'admin', password: '00', isAdmin: true, active: true, permissions: {} }],
    motorcycleNames: [
      { id: uid(), name: 'CG125', type: 'دراجة', company: 'هوندا', deleted: false },
      { id: uid(), name: 'XR150', type: 'موتوكروس', company: 'سوزوكي', deleted: false },
      { id: uid(), name: 'TVS200', type: 'دراجة', company: 'TVS', deleted: false }
    ],
    suppliers: [{ id: uid(), name: 'الوكيل الرئيسي', type: 'شركة', phone: '01000000000', notes: '', deleted: false }],
    companies: [
      { id: uid(), name: 'هوندا', notes: '', deleted: false },
      { id: uid(), name: 'سوزوكي', notes: '', deleted: false }
    ],
    units: [],
    purchaseOrders: [],
    customers: [],
    dealerOut: [],
    usedRecords: [],
    missingContracts: [],
    receivedContracts: [],
    swaps: [],
    shortages: [],
    dailyLog: [],
    treasury: { balance: 0 },
    treasuryLog: [],
    supplierPayments: [],
    expenses: [],
    seq: { shortage: 0 }
  };
}

// تجهيز الصف الوحيد لأول مرة فقط
const existing = db.prepare('SELECT id FROM app_state WHERE id = 1').get();
if (!existing) {
  db.prepare('INSERT INTO app_state (id, data, updated_at) VALUES (1, ?, ?)').run(
    JSON.stringify(seedData()),
    new Date().toISOString()
  );
  console.log('✔ تم إنشاء قاعدة بيانات جديدة وزرع بيانات افتراضية (admin / 00)');
}

module.exports = { db, uid };
