/* =====================================================================
   API LAYER — الجسر بين الواجهة والسيرفر (Node.js + SQLite)
   كل التواصل مع الباك إند يمر من هنا فقط.
===================================================================== */
const Api = {
  base: 'api',

  async login(username, password) {
    const res = await fetch(`${this.base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ username, password })
    });
    if (!res.ok) return null;
    return res.json();
  },

  async logout() {
    try {
      await fetch(`${this.base}/auth/logout`, { method: 'POST', credentials: 'same-origin' });
    } catch (e) { /* ignore network errors on logout */ }
  },

  async me() {
    const res = await fetch(`${this.base}/auth/me`, { credentials: 'same-origin' });
    if (!res.ok) return null;
    return res.json();
  },

  async getState() {
    const res = await fetch(`${this.base}/state`, { credentials: 'same-origin' });
    if (!res.ok) throw new Error('unauthorized');
    return res.json();
  },

  async saveState(data) {
    try {
      const res = await fetch(`${this.base}/state`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(data)
      });
      if (!res.ok) console.error('فشل حفظ البيانات على السيرفر:', res.status);
    } catch (e) {
      console.error('تعذر الاتصال بالسيرفر لحفظ البيانات:', e);
    }
  }
};
