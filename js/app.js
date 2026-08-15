
/* =====================================================================
   0. UTILITIES
===================================================================== */
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-'+Date.now()+'-'+Math.random().toString(16).slice(2));
const todayStr = () => new Date().toISOString().slice(0,10);
const nowTime = () => new Date().toTimeString().slice(0,5);
const fmt = n => (Number(n)||0).toLocaleString('en-US');
const esc = s => (s===undefined||s===null) ? '' : String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function toast(message, type='info'){
  const container = document.getElementById('toastContainer');
  const colors = {info:'bg-blue-600',success:'bg-green-600',error:'bg-red-600',warning:'bg-amber-500'};
  const icons = {info:'circle-info',success:'circle-check',error:'circle-exclamation',warning:'triangle-exclamation'};
  const el = document.createElement('div');
  el.className = `toast ${colors[type]||'bg-gray-700'} text-white px-5 py-3 rounded-xl shadow-lg flex items-center gap-3 text-sm max-w-xs`;
  el.innerHTML = `<i class="fas fa-${icons[type]||'circle-info'}"></i><span>${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(()=>{ el.style.opacity='0'; el.style.transform='translateY(8px)'; setTimeout(()=>el.remove(),250); }, 3500);
}

function confirmAction(message, onYes){
  Modal.open('تأكيد العملية', `<p class="text-sm text-gray-600 dark:text-gray-300 mb-5">${esc(message)}</p>
    <div class="flex justify-end gap-2">
      <button class="btn btn-gray" onclick="Modal.close()">إلغاء</button>
      <button class="btn btn-red" id="confirmYesBtn">تأكيد</button>
    </div>`);
  document.getElementById('confirmYesBtn').onclick = () => { Modal.close(); onYes(); };
}

const Modal = {
  open(title, bodyHtml, wide=false){
    document.getElementById('modalRoot').innerHTML = `
      <div class="modal-overlay" id="modalOverlay">
        <div class="modal-box ${wide?'max-w-3xl':''}">
          <div class="flex justify-between items-center p-4 border-b border-gray-200 dark:border-slate-700">
            <h3 class="font-bold text-lg">${esc(title)}</h3>
            <button onclick="Modal.close()" class="text-gray-400 hover:text-gray-600"><i class="fas fa-times"></i></button>
          </div>
          <div class="p-5">${bodyHtml}</div>
        </div>
      </div>`;
    document.getElementById('modalOverlay').addEventListener('click', e => { if(e.target.id==='modalOverlay') Modal.close(); });
  },
  close(){ document.getElementById('modalRoot').innerHTML = ''; }
};

function exportCSV(filename, headers, rows){
  let csv = '\uFEFF' + headers.join(',') + '\n';
  rows.forEach(r => { csv += r.map(c => `"${String(c===undefined||c===null?'':c).replace(/"/g,'""')}"`).join(',') + '\n'; });
  const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename.endsWith('.csv') ? filename : filename + '.csv';
  link.click();
  toast('تم تصدير الملف بنجاح', 'success');
}

function printSection(title, innerHtml){
  let area = document.getElementById('printArea');
  if(!area){ area = document.createElement('div'); area.id='printArea'; document.body.appendChild(area); }
  area.innerHTML = `<h2 style="font-size:20px;font-weight:bold;margin-bottom:10px">${esc(title)}</h2>${innerHtml}`;
  window.print();
}

/* =====================================================================
   1. DATABASE LAYER (يتصل الآن بالباك إند Node.js + SQLite بدل localStorage)
===================================================================== */
const DB = {
  data: null,
  _saveTimer: null,
  // يحمّل البيانات من السيرفر (يُستدعى بعد تسجيل الدخول بنجاح)
  async init(){
    this.data = await Api.getState();
    this.migrate();
    return this.data;
  },
  // يحفظ محليًا فورًا ثم يرسل نسخة للسيرفر (مع تأخير بسيط لتجميع الحفظات المتتالية)
  save(){
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => { Api.saveState(this.data); }, 300);
  },
  // يحفظ فورًا بدون تأخير (يُستخدم قبل عمليات حساسة مثل تسجيل الخروج)
  async flush(){
    clearTimeout(this._saveTimer);
    await Api.saveState(this.data);
  },
  seed(){
    const d = {
      users: [{id:uid(), username:'admin', password:'00', isAdmin:true, active:true, permissions:{}}],
      motorcycleNames: [
        {id:uid(), name:'CG125', type:'دراجة', company:'هوندا', deleted:false},
        {id:uid(), name:'XR150', type:'موتوكروس', company:'سوزوكي', deleted:false},
        {id:uid(), name:'TVS200', type:'دراجة', company:'TVS', deleted:false}
      ],
      suppliers: [{id:uid(), name:'الوكيل الرئيسي', type:'شركة', phone:'01000000000', notes:'', deleted:false}],
      companies: [{id:uid(), name:'هوندا', notes:'', deleted:false},{id:uid(), name:'سوزوكي', notes:'', deleted:false}],
      units: [], // legacy: physical motorcycles once tracked individually in stock (kept for historical sold/dealer records)
      purchaseOrders: [], // bulk requested/received tracking (batches) — قيمة قيمة الوحدة (سعر الشراء) + سجل استلام بتواريخ + كميات (مخزن/معرض/تاجر/مباع)
      customers: [], // sold new units -> customer record
      dealerOut: [],
      usedRecords: [],
      missingContracts: [],
      receivedContracts: [],
      swaps: [],
      shortages: [],
      dailyLog: [],
      treasury: {balance:0},
      treasuryLog: [], // كل حركات الخزنة: إيداع/سحب
      supplierPayments: [], // دفعات تم صرفها للموردين من الخزنة
      expenses: [], // المصاريف: بند / بيان / مبلغ / تاريخ — تخصم من الخزنة تلقائياً
      seq: {shortage:0}
    };
    return d;
  },
  migrate(){
    const d = this.data;
    if(d.treasury===undefined) d.treasury = {balance:0};
    if(!d.treasuryLog) d.treasuryLog = [];
    if(!d.supplierPayments) d.supplierPayments = [];
    if(!Array.isArray(d.purchaseOrders)) d.purchaseOrders = [];
    d.purchaseOrders.forEach(o=>{
      if(!o.receipts) o.receipts = o.receivedQty ? [{id:uid(), date:o.date||todayStr(), qty:o.receivedQty}] : [];
      if(o.purchasePrice===undefined) o.purchasePrice = 0;
      if(o.qtyWarehouse===undefined) o.qtyWarehouse = o.receivedQty||0;
      if(o.qtyShowroom===undefined) o.qtyShowroom = 0;
      if(o.qtyDealer===undefined) o.qtyDealer = 0;
      if(o.qtySold===undefined) o.qtySold = 0;
      if(o.deleted===undefined) o.deleted = false;
      if(o.receivedQty===undefined) o.receivedQty = o.receipts.reduce((s,r)=>s+(Number(r.qty)||0),0);
    });
    // ترحيل الوحدات الفردية القديمة (لو كانت موجودة من نسخة سابقة) إلى نظام الدفعات الجديد بدون فقد بيانات
    if(Array.isArray(d.units) && d.units.length){
      const legacy = d.units.filter(u=>!u._migrated && (u.status==='warehouse'||u.status==='showroom'));
      legacy.forEach(u=>{
        d.purchaseOrders.push({
          id:uid(), date:u.dateIn||todayStr(), supplierId:u.supplierId||'', motorcycleId:u.motorcycleId||'',
          motorcycleName:u.motorcycleName||'', type:u.type||'', company:u.company||'',
          requestedQty:1, purchasePrice:Number(u.purchasePrice)||0, notes:u.notes||'',
          receipts:[{id:uid(), date:u.dateIn||todayStr(), qty:1}], receivedQty:1,
          qtyWarehouse: u.status==='warehouse'?1:0, qtyShowroom: u.status==='showroom'?1:0,
          qtyDealer:0, qtySold:0, deleted:false
        });
        u._migrated = true; u.deleted = true;
      });
    }
    if(!Array.isArray(d.usedRecords)) d.usedRecords = [];
    d.usedRecords.forEach(r=>{ if(r.inStock===undefined) r.inStock = (r.op==='buy'); if(r.method===undefined) r.method='كاش'; if(r.paid===undefined) r.paid = r.amount||0; });
    if(!Array.isArray(d.customers)) d.customers = [];
    d.customers.forEach(c=>{ if(c.paid===undefined) c.paid = c.salePrice||0; });
    if(!Array.isArray(d.expenses)) d.expenses = [];
    if(Array.isArray(d.users)){
      d.users.forEach(u=>{
        if(u.permissions && u.permissions.used && !u.permissions.usedBuy) u.permissions.usedBuy = {...u.permissions.used};
        // ضمان وجود صلاحية "مبيعات المستعمل" منفصلة (لو مش موجودة، نديها نفس صلاحية المشتريات)
        if(u.permissions && u.permissions.usedBuy && !u.permissions.usedSell) u.permissions.usedSell = {...u.permissions.usedBuy};
        if(u.permissions && !u.permissions.expenses) u.permissions.expenses = u.isAdmin ? {view:true,add:true,edit:true,delete:true} : {view:false,add:false,edit:false,delete:false};
      });
    }
    this.save();
  },
  log(user, action, details){
    this.data.dailyLog.push({id:uid(), date:todayStr(), time:nowTime(), user, action, details});
    this.save();
  }
};
/* ملاحظة: DB.init() لم يعد يُستدعى هنا مباشرة — يتم استدعاؤه في initApp()
   بعد التأكد من وجود جلسة (Session) صالحة على السيرفر، أو مباشرة بعد تسجيل الدخول. */

/* =====================================================================
   1B. TREASURY HELPERS (الخزنة)
===================================================================== */
const PAY_METHODS = [{v:'كاش', l:'كاش'}, {v:'فودافون كاش', l:'فودافون كاش'}, {v:'انستاباي', l:'إنستاباي'}];
function payMethodOptions(selected){
  return PAY_METHODS.map(m=>`<option value="${m.v}" ${m.v===selected?'selected':''}>${m.l}</option>`).join('');
}
const Treasury = {
  balance(){ return Number(DB.data.treasury.balance)||0; },
  deposit(amount, method, note){
    amount = Number(amount)||0;
    if(amount<=0) return true;
    DB.data.treasury.balance = this.balance() + amount;
    DB.data.treasuryLog.push({id:uid(), date:todayStr(), time:nowTime(), type:'إيداع', amount, method:method||'كاش', note:note||'', by:Auth.currentUser()?Auth.currentUser().username:''});
    DB.save();
    return true;
  },
  withdraw(amount, method, note){
    amount = Number(amount)||0;
    if(amount<=0) return true;
    if(amount > this.balance()){
      toast('مفيش فلوس كفاية في الخزنة لإتمام هذه العملية','error');
      return false;
    }
    DB.data.treasury.balance = this.balance() - amount;
    DB.data.treasuryLog.push({id:uid(), date:todayStr(), time:nowTime(), type:'سحب', amount, method:method||'كاش', note:note||'', by:Auth.currentUser()?Auth.currentUser().username:''});
    DB.save();
    return true;
  }
};

/* =====================================================================
   2. AUTH & PERMISSIONS
===================================================================== */
const PAGES = [
  {id:'dashboard', label:'لوحة التحكم', icon:'fa-chart-pie'},
  {id:'settings', label:'الإعدادات', icon:'fa-gear'},
  {id:'warehouse', label:'المخزن', icon:'fa-warehouse'},
  {id:'showroom', label:'المعرض', icon:'fa-store'},
  {id:'suppliers', label:'الموردين', icon:'fa-truck'},
  {id:'treasury', label:'الخزنة', icon:'fa-cash-register'},
  {id:'expenses', label:'المصاريف', icon:'fa-money-bill-wave'},
  {id:'customers', label:'العملاء', icon:'fa-users'},
  {id:'dealers', label:'خروج للتاجر', icon:'fa-truck-fast'},
  {id:'usedBuy', label:'مشتريات المستعمل', icon:'fa-hand-holding'},
  {id:'usedSell', label:'مبيعات المستعمل', icon:'fa-hand-holding-dollar'},
  {id:'swap', label:'تبديل البضاعة', icon:'fa-right-left'},
  {id:'shortages', label:'النواقص', icon:'fa-triangle-exclamation'},
  {id:'missingContracts', label:'العقود المفقودة', icon:'fa-file-circle-question'},
  {id:'receivedContracts', label:'العقود المستلمة', icon:'fa-file-circle-check'},
  {id:'daily', label:'اليومية', icon:'fa-calendar-day'},
  {id:'users', label:'المستخدمون', icon:'fa-user-shield'},
  {id:'reports', label:'التقارير', icon:'fa-chart-column'},
];
const SESSION_KEY = 'alrahal_session_v1';
const Auth = {
  // تسجيل الدخول الآن يتحقق من السيرفر (وليس من بيانات محلية) — هذا ما يحمي بياناتك عند رفعها على host
  async login(username, password){
    const res = await Api.login(username, password);
    if(!res || !res.ok) return false;
    localStorage.setItem(SESSION_KEY, JSON.stringify({username:res.username, userId:res.userId}));
    await DB.init();
    return true;
  },
  async logout(){
    await Api.logout();
    localStorage.removeItem(SESSION_KEY);
  },
  session(){ try{ return JSON.parse(localStorage.getItem(SESSION_KEY)); }catch(e){ return null; } },
  isLoggedIn(){ return !!this.session(); },
  currentUser(){
    const s = this.session(); if(!s || !DB.data) return null;
    return DB.data.users.find(u=>u.id===s.userId) || null;
  },
  can(pageId, action='view'){
    const u = this.currentUser();
    if(!u) return false;
    if(u.isAdmin) return true;
    const p = u.permissions && u.permissions[pageId];
    return !!(p && p[action]);
  }
};

/* =====================================================================
   3. ROUTER + SIDEBAR
===================================================================== */
const Router = {
  current:'dashboard',
  navigate(page, keepDebtFilter){
    if(!Auth.can(page,'view')){ toast('لا تملك صلاحية الوصول لهذه الصفحة','error'); return; }
    if(!keepDebtFilter){
      if(typeof Customers!=='undefined') Customers.debtOnly = false;
      if(typeof UsedBuy!=='undefined') UsedBuy.debtOnly = false;
      if(typeof UsedSell!=='undefined') UsedSell.debtOnly = false;
    }
    document.querySelectorAll('.section').forEach(s=>s.classList.remove('active'));
    const sec = document.getElementById('section'+page.charAt(0).toUpperCase()+page.slice(1));
    if(sec) sec.classList.add('active');
    this.current = page;
    document.getElementById('pageTitle').textContent = (PAGES.find(p=>p.id===page)||{}).label || page;
    this.render(page);
    document.getElementById('sidebar').classList.add('sidebar-closed');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  },
  render(page){
    const map = {dashboard:Dashboard, settings:Settings, warehouse:Warehouse, showroom:Showroom, suppliers:SuppliersPage, treasury:TreasuryPage, customers:Customers,
      dealers:Dealers, usedBuy:UsedBuy, usedSell:UsedSell, expenses:Expenses, swap:Swap, shortages:Shortages, missingContracts:MissingContracts,
      receivedContracts:ReceivedContracts, daily:Daily, users:UsersPage, reports:Reports};
    if(map[page]) map[page].render();
  }
};

function buildSidebar(){
  const nav = document.getElementById('sidebarNav');
  nav.innerHTML = '';
  PAGES.forEach(item=>{
    if(!Auth.can(item.id,'view')) return;
    const a = document.createElement('a');
    a.href='javascript:void(0)';
    a.className = 'flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-indigo-50 dark:hover:bg-slate-700 cursor-pointer transition text-gray-700 dark:text-gray-200';
    a.dataset.page = item.id;
    a.innerHTML = `<i class="fas ${item.icon} w-5 text-center text-indigo-600 dark:text-indigo-400"></i><span>${item.label}</span>`;
    a.addEventListener('click', ()=>{
      document.querySelectorAll('#sidebarNav a').forEach(x=>x.classList.remove('bg-indigo-50','dark:bg-slate-700','font-semibold'));
      a.classList.add('bg-indigo-50','dark:bg-slate-700','font-semibold');
      Router.navigate(item.id);
    });
    nav.appendChild(a);
  });
}

/* =====================================================================
   4. SHARED DATA HELPERS
===================================================================== */
const activeList = arr => arr.filter(x=>!x.deleted);
const findName = (arr,id) => { const it = arr.find(x=>x.id===id); return it? it.name : ''; };
function motoOptions(selectedId){
  return activeList(DB.data.motorcycleNames).map(m=>`<option value="${m.id}" ${m.id===selectedId?'selected':''}>${esc(m.name)} — ${esc(m.type)} (${esc(m.company)})</option>`).join('');
}
function supplierOptions(selectedId){
  return activeList(DB.data.suppliers).map(s=>`<option value="${s.id}" ${s.id===selectedId?'selected':''}>${esc(s.name)}</option>`).join('');
}
function unitsInStatus(status){ return DB.data.units.filter(u=>!u.deleted && u.status===status); }
function goToDebts(type){
  if(type==='new'){ Customers.debtOnly = true; Router.navigate('customers', true); }
  else if(type==='usedBuy'){ UsedBuy.debtOnly = true; Router.navigate('usedBuy', true); }
  else if(type==='usedSell'){ UsedSell.debtOnly = true; Router.navigate('usedSell', true); }
}

/* =====================================================================
   5. DASHBOARD
===================================================================== */
const Dashboard = {
  render(){
    const el = document.getElementById('sectionDashboard');
    const d = DB.data;
    const orders = activeList(d.purchaseOrders);
    const whQty = orders.reduce((s,o)=>s+(Number(o.qtyWarehouse)||0),0);
    const shQty = orders.reduce((s,o)=>s+(Number(o.qtyShowroom)||0),0);
    const totalSalesNew = d.customers.length;
    const totalSalesUsed = d.usedRecords.filter(u=>u.op==='sell').length;
    const profitNew = d.customers.reduce((s,c)=>s+(Number(c.profit)||0),0);
    // تكلفة البضاعة الجديدة الموجودة حالياً (بالمخزن + بالمعرض) بسعر الشراء للوحدة
    const newStockCost = orders.reduce((s,o)=>s+((Number(o.qtyWarehouse)||0)+(Number(o.qtyShowroom)||0))*(Number(o.purchasePrice)||0),0);
    // تكلفة البضاعة المستعملة الموجودة حالياً (لم تُباع بعد)
    const usedStockCost = d.usedRecords.filter(r=>r.op==='buy' && r.inStock).reduce((s,r)=>s+(Number(r.amount)||0),0);
    const treasuryBalance = Treasury.balance();
    const supplierDebt = activeList(d.suppliers).reduce((s,sup)=>s+SuppliersPage.debtOf(sup.id),0);
    // إجمالي المتبقي على العملاء من مبيعات الموتوسيكلات الجديدة
    const remainingNew = d.customers.reduce((s,c)=>s+Math.max(0,(Number(c.salePrice)||0)-(Number(c.paid)||0)),0);
    // إجمالي المتبقي في عمليات شراء المستعمل (مستحق للبائعين) وبيع المستعمل (تحصيله من العملاء)
    const remainingUsedBuy = d.usedRecords.filter(r=>r.op==='buy').reduce((s,r)=>s+Math.max(0,(Number(r.amount)||0)-(Number(r.paid)||0)),0);
    const remainingUsedSell = d.usedRecords.filter(r=>r.op==='sell').reduce((s,r)=>s+Math.max(0,(Number(r.amount)||0)-(Number(r.paid)||0)),0);
    const totalExpenses = d.expenses.reduce((s,e)=>s+(Number(e.amount)||0),0);
    // رأس المال المتاح = تكلفة المخزون (جديد + مستعمل) + رصيد الخزنة - مديونيات الموردين ومستحقات بائعي المستعمل - متبقي (غير محصّل) من الجديد والمستعمل
    const availableCapital = (newStockCost + usedStockCost) + treasuryBalance - (supplierDebt + remainingUsedBuy) - (remainingNew + remainingUsedSell);
    const isAdmin = Auth.currentUser().isAdmin;
    const stats = [
      {label:'إجمالي المبيعات', value: totalSalesNew+totalSalesUsed, icon:'fa-cart-shopping', color:'indigo'},
      {label:'مبيعات جديد', value: totalSalesNew, icon:'fa-motorcycle', color:'blue'},
      {label:'مبيعات مستعمل', value: totalSalesUsed, icon:'fa-arrows-rotate', color:'cyan'},
      ...(isAdmin?[{label:'إجمالي الأرباح', value: fmt(profitNew), icon:'fa-sack-dollar', color:'green'}]:[]),
      ...(isAdmin?[{label:'تكلفة البضاعة الجديدة الحالية', value: fmt(newStockCost), icon:'fa-coins', color:'amber'}]:[]),
      ...(isAdmin?[{label:'تكلفة البضاعة المستعملة الحالية', value: fmt(usedStockCost), icon:'fa-recycle', color:'rose'}]:[]),
      {label:'متبقي مبيعات الجديد', value: fmt(remainingNew), icon:'fa-file-invoice-dollar', color:'red', onClick:"goToDebts('new')"},
      ...(isAdmin?[{label:'متبقي شراء المستعمل', value: fmt(remainingUsedBuy), icon:'fa-file-invoice-dollar', color:'red', onClick:"goToDebts('usedBuy')"}]:[]),
      {label:'متبقي بيع المستعمل', value: fmt(remainingUsedSell), icon:'fa-file-invoice-dollar', color:'red', onClick:"goToDebts('usedSell')"},
      {label:'رصيد الخزنة', value: fmt(treasuryBalance), icon:'fa-cash-register', color:'green'},
      {label:'إجمالي المصاريف', value: fmt(totalExpenses), icon:'fa-money-bill-wave', color:'red'},
      ...(isAdmin?[{label:'مديونيات الموردين', value: fmt(supplierDebt), icon:'fa-truck', color:'red'}]:[]),
      {label:'بالمخزن (عدد)', value: whQty, icon:'fa-warehouse', color:'slate'},
      {label:'بالمعرض (عدد)', value: shQty, icon:'fa-store', color:'purple'},
      {label:'سجلات المستعمل', value: d.usedRecords.length, icon:'fa-recycle', color:'teal'},
      {label:'عقود مفقودة', value: d.missingContracts.length, icon:'fa-file-circle-question', color:'red'},
      {label:'عقود مستلمة', value: d.receivedContracts.length, icon:'fa-file-circle-check', color:'green'},
      {label:'النواقص', value: activeList(d.shortages).length, icon:'fa-triangle-exclamation', color:'amber'},
      {label:'عمليات التبديل', value: activeList(d.swaps).length, icon:'fa-right-left', color:'indigo'},
      {label:'إجمالي العملاء', value: d.customers.length, icon:'fa-users', color:'blue'},
      {label:'إجمالي الموردين', value: activeList(d.suppliers).length, icon:'fa-truck', color:'slate'},
    ];
    // top / least selling types
    const typeCounts = {};
    d.customers.forEach(c=>{ typeCounts[c.type||'غير محدد'] = (typeCounts[c.type||'غير محدد']||0)+1; });
    const sortedTypes = Object.entries(typeCounts).sort((a,b)=>b[1]-a[1]);
    const topType = sortedTypes[0] ? sortedTypes[0][0] : '—';
    const leastType = sortedTypes.length ? sortedTypes[sortedTypes.length-1][0] : '—';
    const companyCounts = {};
    d.customers.forEach(c=>{
      const comp = c.company || (d.units.find(u=>u.engineNo===c.engineNo)||{}).company || 'غير محدد';
      companyCounts[comp] = (companyCounts[comp]||0)+1;
    });
    const topCompany = Object.entries(companyCounts).sort((a,b)=>b[1]-a[1])[0];

    el.innerHTML = `
      ${isAdmin?`<div class="bg-gradient-to-l from-indigo-600 to-indigo-500 text-white rounded-2xl shadow-sm p-5 mb-5 flex items-center justify-between flex-wrap gap-3">
        <div>
          <p class="text-indigo-100 text-sm">رأس المال المتاح حالياً</p>
          <p class="text-3xl font-bold mt-1">${fmt(availableCapital)}</p>
          <p class="text-indigo-100 text-xs mt-2">= (تكلفة المخزون جديد + مستعمل) + رصيد الخزنة − مديونيات الموردين والمستعمل − المتبقي غير المحصّل من الجديد والمستعمل</p>
        </div>
        <i class="fas fa-vault text-5xl text-indigo-200 opacity-70"></i>
      </div>`:''}
      <div class="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-4">
        ${stats.map(s=>`
          <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm card-hover border border-gray-100 dark:border-slate-700 ${s.onClick?'cursor-pointer':''}" ${s.onClick?`onclick="${s.onClick}"`:''}>
            <div class="flex items-center justify-between mb-2">
              <span class="w-9 h-9 rounded-xl bg-${s.color}-100 dark:bg-${s.color}-900/30 text-${s.color}-600 dark:text-${s.color}-400 flex items-center justify-center"><i class="fas ${s.icon}"></i></span>
            </div>
            <p class="text-gray-500 dark:text-gray-400 text-xs">${s.label}</p>
            <p class="text-xl font-bold mt-1">${s.value}</p>
          </div>`).join('')}
      </div>
      <div class="grid md:grid-cols-2 gap-4 mt-6">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700">
          <h3 class="font-bold mb-3 text-sm text-gray-600 dark:text-gray-300">مبيعات حسب النوع</h3>
          <canvas id="chartTypes" height="200"></canvas>
        </div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700">
          <h3 class="font-bold mb-3 text-sm text-gray-600 dark:text-gray-300">توزيع المخزون</h3>
          <canvas id="chartStock" height="200"></canvas>
        </div>
      </div>
      <div class="grid md:grid-cols-3 gap-4 mt-6">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">أكثر الأنواع مبيعاً</p><p class="font-bold mt-1">${esc(topType)}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">أقل الأنواع مبيعاً</p><p class="font-bold mt-1">${esc(leastType)}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">أكثر الشركات مبيعاً</p><p class="font-bold mt-1">${topCompany?esc(topCompany[0]):'—'}</p></div>
      </div>
    `;
    setTimeout(()=>{
      const ctx1 = document.getElementById('chartTypes');
      if(ctx1){ new Chart(ctx1, {type:'bar', data:{labels:Object.keys(typeCounts), datasets:[{label:'عدد المبيعات', data:Object.values(typeCounts), backgroundColor:'#4f46e5', borderRadius:6}]}, options:{plugins:{legend:{display:false}}, scales:{y:{beginAtZero:true}}}}); }
      const ctx2 = document.getElementById('chartStock');
      if(ctx2){ new Chart(ctx2, {type:'doughnut', data:{labels:['بالمخزن','بالمعرض'], datasets:[{data:[whQty, shQty], backgroundColor:['#f59e0b','#8b5cf6']}]}}); }
    }, 30);
  }
};

/* =====================================================================
   6. SETTINGS (motorcycle names / suppliers / companies)
===================================================================== */
const Settings = {
  render(){
    const el = document.getElementById('sectionSettings');
    const d = DB.data;
    const canAdd = Auth.can('settings','add'), canEdit = Auth.can('settings','edit'), canDel = Auth.can('settings','delete');
    el.innerHTML = `
      <div class="grid lg:grid-cols-3 gap-4">
        <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
          <div class="flex justify-between items-center mb-3">
            <h3 class="font-bold">أسماء الموتوسيكلات</h3>
            ${canAdd?'<button class="btn btn-primary text-xs" onclick="Settings.motoForm()"><i class="fas fa-plus"></i> إضافة</button>':''}
          </div>
          <div class="space-y-2 max-h-96 overflow-y-auto">
            ${activeList(d.motorcycleNames).map(m=>`
              <div class="flex justify-between items-center border border-gray-100 dark:border-slate-700 rounded-lg p-2 text-sm">
                <div><b>${esc(m.name)}</b><div class="text-xs text-gray-400">${esc(m.type)} · ${esc(m.company)}</div></div>
                <div class="flex gap-1">
                  ${canEdit?`<button onclick="Settings.motoForm('${m.id}')" class="text-blue-500 px-2"><i class="fas fa-pen"></i></button>`:''}
                  ${canDel?`<button onclick="Settings.remove('motorcycleNames','${m.id}')" class="text-red-500 px-2"><i class="fas fa-trash"></i></button>`:''}
                </div>
              </div>`).join('') || '<p class="empty-state">لا توجد بيانات</p>'}
          </div>
        </div>
        <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
          <div class="flex justify-between items-center mb-3">
            <h3 class="font-bold">الموردون</h3>
            ${canAdd?'<button class="btn btn-primary text-xs" onclick="Settings.supplierForm()"><i class="fas fa-plus"></i> إضافة</button>':''}
          </div>
          <div class="space-y-2 max-h-96 overflow-y-auto">
            ${activeList(d.suppliers).map(s=>`
              <div class="flex justify-between items-center border border-gray-100 dark:border-slate-700 rounded-lg p-2 text-sm">
                <div><b>${esc(s.name)}</b><div class="text-xs text-gray-400">${esc(s.type)} · ${esc(s.phone)}</div></div>
                <div class="flex gap-1">
                  ${canEdit?`<button onclick="Settings.supplierForm('${s.id}')" class="text-blue-500 px-2"><i class="fas fa-pen"></i></button>`:''}
                  ${canDel?`<button onclick="Settings.remove('suppliers','${s.id}')" class="text-red-500 px-2"><i class="fas fa-trash"></i></button>`:''}
                </div>
              </div>`).join('') || '<p class="empty-state">لا توجد بيانات</p>'}
          </div>
        </div>
        <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
          <div class="flex justify-between items-center mb-3">
            <h3 class="font-bold">الشركات</h3>
            ${canAdd?'<button class="btn btn-primary text-xs" onclick="Settings.companyForm()"><i class="fas fa-plus"></i> إضافة</button>':''}
          </div>
          <div class="space-y-2 max-h-96 overflow-y-auto">
            ${activeList(d.companies).map(c=>`
              <div class="flex justify-between items-center border border-gray-100 dark:border-slate-700 rounded-lg p-2 text-sm">
                <div><b>${esc(c.name)}</b><div class="text-xs text-gray-400">${esc(c.notes||'')}</div></div>
                <div class="flex gap-1">
                  ${canEdit?`<button onclick="Settings.companyForm('${c.id}')" class="text-blue-500 px-2"><i class="fas fa-pen"></i></button>`:''}
                  ${canDel?`<button onclick="Settings.remove('companies','${c.id}')" class="text-red-500 px-2"><i class="fas fa-trash"></i></button>`:''}
                </div>
              </div>`).join('') || '<p class="empty-state">لا توجد بيانات</p>'}
          </div>
        </div>
      </div>`;
  },
  motoForm(id){
    const item = id ? DB.data.motorcycleNames.find(x=>x.id===id) : null;
    Modal.open(item?'تعديل ماكينة':'إضافة اسم ماكينة', `
      <div class="space-y-3">
        <div><label class="field-label">اسم المكنة</label><input id="mName" class="inp" value="${item?esc(item.name):''}"></div>
        <div><label class="field-label">النوع</label><input id="mType" class="inp" value="${item?esc(item.type):''}"></div>
        <div><label class="field-label">الشركة</label><input id="mCompany" class="inp" list="companyList" value="${item?esc(item.company):''}">
          <datalist id="companyList">${activeList(DB.data.companies).map(c=>`<option value="${esc(c.name)}">`).join('')}</datalist>
        </div>
        <button class="btn btn-primary w-full mt-2" onclick="Settings.saveMoto('${id||''}')">${item?'حفظ':'إضافة'}</button>
      </div>`);
  },
  saveMoto(id){
    const name = document.getElementById('mName').value.trim();
    const type = document.getElementById('mType').value.trim();
    const company = document.getElementById('mCompany').value.trim();
    if(!name){ toast('اسم المكنة مطلوب','error'); return; }
    if(id){
      const it = DB.data.motorcycleNames.find(x=>x.id===id);
      Object.assign(it, {name,type,company});
      DB.log(Auth.currentUser().username,'تعديل إعداد','تعديل اسم مكنة: '+name);
    } else {
      DB.data.motorcycleNames.push({id:uid(), name, type, company, deleted:false});
      DB.log(Auth.currentUser().username,'إضافة إعداد','إضافة اسم مكنة: '+name);
    }
    DB.save(); Modal.close(); Settings.render(); toast('تم الحفظ بنجاح','success');
  },
  supplierForm(id){
    const item = id ? DB.data.suppliers.find(x=>x.id===id) : null;
    Modal.open(item?'تعديل مورد':'إضافة مورد', `
      <div class="space-y-3">
        <div><label class="field-label">اسم المورد</label><input id="sName" class="inp" value="${item?esc(item.name):''}"></div>
        <div><label class="field-label">النوع</label><select id="sType" class="inp"><option value="شركة" ${item&&item.type==='شركة'?'selected':''}>شركة</option><option value="تاجر" ${item&&item.type==='تاجر'?'selected':''}>تاجر</option></select></div>
        <div><label class="field-label">رقم الهاتف</label><input id="sPhone" class="inp" value="${item?esc(item.phone):''}"></div>
        <div><label class="field-label">ملاحظات</label><textarea id="sNotes" class="inp">${item?esc(item.notes||''):''}</textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Settings.saveSupplier('${id||''}')">${item?'حفظ':'إضافة'}</button>
      </div>`);
  },
  saveSupplier(id){
    const name = document.getElementById('sName').value.trim();
    if(!name){ toast('اسم المورد مطلوب','error'); return; }
    const obj = {name, type:document.getElementById('sType').value, phone:document.getElementById('sPhone').value.trim(), notes:document.getElementById('sNotes').value.trim()};
    if(id){ Object.assign(DB.data.suppliers.find(x=>x.id===id), obj); DB.log(Auth.currentUser().username,'تعديل إعداد','تعديل مورد: '+name); }
    else { DB.data.suppliers.push({id:uid(), ...obj, deleted:false}); DB.log(Auth.currentUser().username,'إضافة إعداد','إضافة مورد: '+name); }
    DB.save(); Modal.close(); Settings.render(); toast('تم الحفظ بنجاح','success');
  },
  companyForm(id){
    const item = id ? DB.data.companies.find(x=>x.id===id) : null;
    Modal.open(item?'تعديل شركة':'إضافة شركة', `
      <div class="space-y-3">
        <div><label class="field-label">اسم الشركة</label><input id="cName" class="inp" value="${item?esc(item.name):''}"></div>
        <div><label class="field-label">ملاحظات</label><textarea id="cNotes" class="inp">${item?esc(item.notes||''):''}</textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Settings.saveCompany('${id||''}')">${item?'حفظ':'إضافة'}</button>
      </div>`);
  },
  saveCompany(id){
    const name = document.getElementById('cName').value.trim();
    if(!name){ toast('اسم الشركة مطلوب','error'); return; }
    const obj = {name, notes:document.getElementById('cNotes').value.trim()};
    if(id){ Object.assign(DB.data.companies.find(x=>x.id===id), obj); DB.log(Auth.currentUser().username,'تعديل إعداد','تعديل شركة: '+name); }
    else { DB.data.companies.push({id:uid(), ...obj, deleted:false}); DB.log(Auth.currentUser().username,'إضافة إعداد','إضافة شركة: '+name); }
    DB.save(); Modal.close(); Settings.render(); toast('تم الحفظ بنجاح','success');
  },
  remove(collection, id){
    confirmAction('سيتم نقل العنصر إلى المحذوفات (Soft Delete). هل تريد المتابعة؟', ()=>{
      const it = DB.data[collection].find(x=>x.id===id);
      if(it){ it.deleted = true; DB.log(Auth.currentUser().username,'حذف إعداد','حذف: '+(it.name||id)); DB.save(); }
      Settings.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   7. WAREHOUSE (طلبيات الشراء + الوحدات الفعلية بالمخزن)
===================================================================== */
const Warehouse = {
  render(){
    const el = document.getElementById('sectionWarehouse');
    const d = DB.data;
    const isAdmin = Auth.currentUser().isAdmin;
    const canAdd = Auth.can('warehouse','add'), canEdit = Auth.can('warehouse','edit'), canDel = Auth.can('warehouse','delete');
    const orders = activeList(d.purchaseOrders);
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">طلبيات الشراء (المطلوب / المستلم / المعلق) — الوحدات الموجودة بالمخزن (${orders.reduce((s,o)=>s+(Number(o.qtyWarehouse)||0),0)})</h3>
          <div class="flex gap-2">
            <input id="whSearch" oninput="Warehouse.filter()" placeholder="بحث باسم المكنة/المورد" class="inp text-xs w-56">
            ${canAdd?'<button class="btn btn-primary text-xs" onclick="Warehouse.orderForm()"><i class="fas fa-plus"></i> طلبية جديدة</button>':''}
          </div>
        </div>
        <div class="overflow-x-auto"><table class="tbl" id="whOrdersTable">
          <thead><tr><th>تاريخ الطلب</th><th>المورد</th><th>المكنة</th><th>النوع</th><th>المطلوب</th><th>المستلم</th><th>المعلق</th>${isAdmin?'<th>سعر الشراء</th>':''}<th>بالمخزن</th><th>بالمعرض</th><th>للتاجر</th><th>مباع</th><th>إجراءات</th></tr></thead>
          <tbody>${Warehouse.rows(orders, isAdmin, canAdd, canEdit, canDel)}</tbody>
        </table></div>
      </div>`;
  },
  rows(orders, isAdmin, canAdd, canEdit, canDel){
    const d = DB.data;
    if(!orders.length) return `<tr><td colspan="13" class="empty-state">لا توجد طلبيات</td></tr>`;
    return orders.map(o=>{
      const pending = (Number(o.requestedQty)||0) - (Number(o.receivedQty)||0);
      return `<tr>
        <td>${o.date}</td><td>${esc(findName(d.suppliers,o.supplierId))}</td>
        <td>${esc(o.motorcycleName||findName(d.motorcycleNames,o.motorcycleId))}</td><td>${esc(o.type||'')}</td>
        <td>${o.requestedQty}</td><td>${o.receivedQty}</td>
        <td><span class="badge ${pending>0?'bg-amber-100 text-amber-700':'bg-green-100 text-green-700'}">${pending}</span></td>
        ${isAdmin?`<td>${fmt(o.purchasePrice)}</td>`:''}
        <td class="font-bold">${o.qtyWarehouse}</td><td>${o.qtyShowroom}</td><td>${o.qtyDealer}</td><td>${o.qtySold}</td>
        <td class="flex gap-1">
          ${(canEdit && pending>0)?`<button class="btn btn-gray text-xs" onclick="Warehouse.receiveForm('${o.id}')"><i class="fas fa-truck-loading"></i> استلام</button>`:''}
          <button class="btn btn-gray text-xs" onclick="Warehouse.history('${o.id}')"><i class="fas fa-clock-rotate-left"></i> سجل الاستلام</button>
          ${(canEdit && o.qtyWarehouse>0)?`<button class="btn btn-green text-xs" onclick="Warehouse.transferForm('${o.id}')"><i class="fas fa-store"></i> اطلع للمعرض</button>`:''}
          ${(canEdit && o.qtyWarehouse>0)?`<button class="btn btn-gray text-xs" onclick="Dealers.outForm('${o.id}')"><i class="fas fa-truck-fast"></i> للتاجر</button>`:''}
          ${canDel?`<button class="btn btn-red text-xs" onclick="Warehouse.removeOrder('${o.id}')"><i class="fas fa-trash"></i></button>`:''}
        </td>
      </tr>`;
    }).join('');
  },
  filter(){
    const q = document.getElementById('whSearch').value.trim().toLowerCase();
    const d = DB.data;
    const orders = activeList(d.purchaseOrders).filter(o=>{
      if(!q) return true;
      const moto = (o.motorcycleName||findName(d.motorcycleNames,o.motorcycleId)||'').toLowerCase();
      const sup = findName(d.suppliers,o.supplierId).toLowerCase();
      return moto.includes(q) || sup.includes(q);
    });
    const isAdmin = Auth.currentUser().isAdmin;
    document.querySelector('#whOrdersTable tbody').innerHTML = Warehouse.rows(orders, isAdmin, Auth.can('warehouse','add'), Auth.can('warehouse','edit'), Auth.can('warehouse','delete'));
  },
  orderForm(){
    const isAdmin = Auth.currentUser().isAdmin;
    Modal.open('طلبية شراء جديدة', `
      <div class="space-y-3">
        <div><label class="field-label">تاريخ الطلب</label><input id="poDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">المورد / الشركة</label><select id="poSupplier" class="inp">${supplierOptions()}</select></div>
        <div><label class="field-label">اسم المكنة</label><select id="poMoto" class="inp">${motoOptions()}</select></div>
        <div><label class="field-label">عدد المطلوب</label><input id="poRequested" type="number" min="1" class="inp" value="1"></div>
        ${isAdmin?`<div><label class="field-label">سعر الشراء للوحدة (يظهر للأدمن فقط)</label><input id="poPrice" type="number" min="0" class="inp" value="0"></div>`:''}
        <div><label class="field-label">ملاحظات</label><textarea id="poNotes" class="inp"></textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Warehouse.saveOrder()">حفظ الطلبية</button>
      </div>`);
  },
  saveOrder(){
    const requested = Number(document.getElementById('poRequested').value)||0;
    if(requested<=0){ toast('عدد المطلوب غير صحيح','error'); return; }
    const motoId = document.getElementById('poMoto').value;
    const moto = DB.data.motorcycleNames.find(m=>m.id===motoId) || {};
    const priceEl = document.getElementById('poPrice');
    DB.data.purchaseOrders.push({
      id:uid(), date:document.getElementById('poDate').value||todayStr(),
      supplierId:document.getElementById('poSupplier').value, motorcycleId:motoId,
      motorcycleName: moto.name||'', type: moto.type||'', company: moto.company||'',
      requestedQty:requested, receivedQty:0, purchasePrice: priceEl?Number(priceEl.value)||0:0,
      notes:document.getElementById('poNotes').value.trim(),
      receipts:[], qtyWarehouse:0, qtyShowroom:0, qtyDealer:0, qtySold:0, deleted:false
    });
    DB.log(Auth.currentUser().username,'طلبية شراء','طلب '+requested+' وحدة '+(moto.name||''));
    DB.save(); Modal.close(); Warehouse.render(); toast('تم إنشاء الطلبية','success');
  },
  receiveForm(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const pending = o.requestedQty - o.receivedQty;
    Modal.open('استلام من الطلبية — '+(o.motorcycleName||''), `
      <p class="text-sm text-gray-500 mb-3">المتبقي في الطلبية: <b>${pending}</b></p>
      <div class="space-y-3">
        <div><label class="field-label">تاريخ الاستلام</label><input id="recDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">عدد المستلم الآن</label><input id="recQty" type="number" min="1" max="${pending}" class="inp" value="${pending}"></div>
        <p class="text-xs text-gray-400">تقدر تستلم الطلبية على أكثر من مرة وبتواريخ مختلفة، وكل استلام هيدخل تكلفته للمخزن تلقائياً بسعر الشراء.</p>
        <button class="btn btn-primary w-full mt-2" onclick="Warehouse.saveReceive('${orderId}')">تأكيد الاستلام</button>
      </div>`);
  },
  saveReceive(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const qty = Number(document.getElementById('recQty').value)||0;
    const date = document.getElementById('recDate').value||todayStr();
    const pending = o.requestedQty - o.receivedQty;
    if(qty<=0 || qty>pending){ toast('عدد غير صحيح','error'); return; }
    o.receipts.push({id:uid(), date, qty});
    o.receivedQty += qty; o.qtyWarehouse += qty;
    DB.log(Auth.currentUser().username,'استلام طلبية','استلام '+qty+' وحدة '+(o.motorcycleName||'')+' بتاريخ '+date);
    DB.save(); Modal.close(); Warehouse.render(); toast('تم تحديث الطلبية وإضافة الكمية للمخزن','success');
  },
  history(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const rows = (o.receipts||[]).map(r=>`<tr><td>${r.date}</td><td>${r.qty}</td></tr>`).join('') || `<tr><td colspan="2" class="empty-state">لا يوجد استلامات مسجلة بعد</td></tr>`;
    Modal.open('سجل استلام الطلبية — '+(o.motorcycleName||''), `
      <table class="tbl"><thead><tr><th>تاريخ الاستلام</th><th>الكمية</th></tr></thead><tbody>${rows}</tbody></table>`);
  },
  transferForm(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    Modal.open('اطلع للمعرض — '+(o.motorcycleName||''), `
      <p class="text-sm text-gray-500 mb-3">المتاح بالمخزن: <b>${o.qtyWarehouse}</b></p>
      <div class="space-y-3">
        <div><label class="field-label">التاريخ</label><input id="trDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">العدد</label><input id="trQty" type="number" min="1" max="${o.qtyWarehouse}" class="inp" value="${o.qtyWarehouse}"></div>
        <div><label class="field-label">اسم المستلم</label><input id="trRecipient" class="inp"></div>
        <button class="btn btn-green w-full mt-2" onclick="Warehouse.saveTransfer('${orderId}')"><i class="fas fa-store"></i> تأكيد الخروج للمعرض</button>
      </div>`);
  },
  saveTransfer(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const qty = Number(document.getElementById('trQty').value)||0;
    const date = document.getElementById('trDate').value||todayStr();
    const recipient = document.getElementById('trRecipient').value.trim();
    if(qty<=0 || qty>o.qtyWarehouse){ toast('عدد غير صحيح','error'); return; }
    if(!recipient){ toast('اسم المستلم مطلوب','error'); return; }
    o.qtyWarehouse -= qty; o.qtyShowroom += qty;
    if(!o.showroomTransfers) o.showroomTransfers = [];
    o.showroomTransfers.push({id:uid(), date, qty, recipient});
    DB.log(Auth.currentUser().username,'تحويل للمعرض', qty+' × '+(o.motorcycleName||'')+' ('+(o.type||'')+') — المستلم: '+recipient+' — بتاريخ '+date);
    DB.save(); Modal.close(); Warehouse.render(); toast('تم تحويل الكمية للمعرض','success');
  },
  removeOrder(orderId){
    confirmAction('حذف هذه الطلبية (Soft Delete)؟', ()=>{
      const o = DB.data.purchaseOrders.find(x=>x.id===orderId); o.deleted = true;
      DB.log(Auth.currentUser().username,'حذف طلبية','حذف طلبية '+(o.motorcycleName||''));
      DB.save(); Warehouse.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   8. SHOWROOM + SALE FLOW
===================================================================== */
const Showroom = {
  render(){
    const el = document.getElementById('sectionShowroom');
    const isAdmin = Auth.currentUser().isAdmin;
    const canAdd = Auth.can('showroom','add'), canDel = Auth.can('showroom','delete');
    const orders = activeList(DB.data.purchaseOrders).filter(o=>o.qtyShowroom>0);
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">الكميات الموجودة بالمعرض (${orders.reduce((s,o)=>s+o.qtyShowroom,0)})</h3>
          <input id="shSearch" oninput="Showroom.filter()" placeholder="بحث باسم المكنة" class="inp text-xs w-56">
        </div>
        <div class="overflow-x-auto"><table class="tbl" id="shUnitsTable">
          <thead><tr><th>المكنة</th><th>النوع</th><th>الكمية المتاحة</th>${isAdmin?'<th>سعر الشراء</th>':''}<th>إجراءات</th></tr></thead>
          <tbody>${Showroom.rows(orders, isAdmin, canAdd, canDel)}</tbody>
        </table></div>
      </div>`;
  },
  rows(orders, isAdmin, canAdd, canDel){
    if(!orders.length) return `<tr><td colspan="5" class="empty-state">لا توجد كميات بالمعرض</td></tr>`;
    return orders.map(o=>`<tr>
      <td class="font-bold">${esc(o.motorcycleName)}</td><td>${esc(o.type||'')}</td><td>${o.qtyShowroom}</td>
      ${isAdmin?`<td>${fmt(o.purchasePrice)}</td>`:''}
      <td class="flex gap-1">
        ${canAdd?`<button class="btn btn-green text-xs" onclick="Showroom.sellForm('${o.id}')"><i class="fas fa-hand-holding-dollar"></i> بيع</button>`:''}
        ${canDel?`<button class="btn btn-gray text-xs" onclick="Showroom.backToWarehouse('${o.id}')">إرجاع للمخزن</button>`:''}
      </td>
    </tr>`).join('');
  },
  filter(){
    const q = document.getElementById('shSearch').value.trim().toLowerCase();
    const orders = activeList(DB.data.purchaseOrders).filter(o=>o.qtyShowroom>0 && (!q || (o.motorcycleName||'').toLowerCase().includes(q)));
    document.querySelector('#shUnitsTable tbody').innerHTML = Showroom.rows(orders, Auth.currentUser().isAdmin, Auth.can('showroom','add'), Auth.can('showroom','delete'));
  },
  backToWarehouse(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    Modal.open('إرجاع كمية للمخزن — '+(o.motorcycleName||''), `
      <div class="space-y-3">
        <div><label class="field-label">العدد</label><input id="btwQty" type="number" min="1" max="${o.qtyShowroom}" class="inp" value="1"></div>
        <button class="btn btn-primary w-full mt-2" onclick="Showroom.saveBackToWarehouse('${orderId}')">تأكيد الإرجاع</button>
      </div>`);
  },
  saveBackToWarehouse(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const qty = Number(document.getElementById('btwQty').value)||0;
    if(qty<=0 || qty>o.qtyShowroom){ toast('عدد غير صحيح','error'); return; }
    o.qtyShowroom -= qty; o.qtyWarehouse += qty;
    DB.log(Auth.currentUser().username,'إرجاع للمخزن', qty+' × '+(o.motorcycleName||''));
    DB.save(); Modal.close(); Showroom.render(); toast('تم الإرجاع للمخزن','success');
  },
  sellForm(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const isAdmin = Auth.currentUser().isAdmin;
    Modal.open('بيع — '+(o.motorcycleName||''), `
      <div class="grid grid-cols-2 gap-3 text-sm mb-3 bg-gray-50 dark:bg-slate-700 p-3 rounded-lg">
        <div><span class="text-gray-400">المكنة:</span> <b>${esc(o.motorcycleName)}</b></div>
        <div><span class="text-gray-400">النوع:</span> <b>${esc(o.type||'')}</b></div>
        <div><span class="text-gray-400">المتاح بالمعرض:</span> <b>${o.qtyShowroom}</b></div>
        ${isAdmin?`<div><span class="text-gray-400">سعر الشراء:</span> <b>${fmt(o.purchasePrice)}</b></div>`:''}
      </div>
      <div class="space-y-3">
        <div><label class="field-label">اسم العميل</label><input id="saleCustomer" class="inp"></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">رقم البطاقة</label><input id="saleCard" class="inp"></div>
          <div><label class="field-label">رقم الهاتف</label><input id="salePhone" class="inp"></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">رقم الماتور</label><input id="saleEngine" class="inp"></div>
          <div><label class="field-label">رقم الشاسيه</label><input id="saleChassis" class="inp"></div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div><label class="field-label">المبلغ (سعر البيع)</label><input id="salePrice" type="number" class="inp" oninput="Showroom.calcRemaining()"></div>
          <div><label class="field-label">المدفوع الآن</label><input id="salePaid" type="number" class="inp" value="0" oninput="Showroom.calcRemaining()"></div>
          <div><label class="field-label">المتبقي</label><input id="saleRemaining" type="number" class="inp" value="0" disabled></div>
        </div>
        <div><label class="field-label">طريقة الدفع (للمدفوع الآن)</label><select id="salePayMethod" class="inp">${payMethodOptions()}</select></div>
        <div><label class="field-label">ملاحظات</label><textarea id="saleNotes" class="inp"></textarea></div>
        <button class="btn btn-green w-full mt-2" onclick="Showroom.confirmSale('${orderId}')"><i class="fas fa-check"></i> تأكيد البيع</button>
      </div>`);
  },
  calcRemaining(){
    const price = Number(document.getElementById('salePrice').value)||0;
    const paid = Number(document.getElementById('salePaid').value)||0;
    document.getElementById('saleRemaining').value = Math.max(0, price-paid);
  },
  confirmSale(orderId){
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    const customer = document.getElementById('saleCustomer').value.trim();
    const engineNo = document.getElementById('saleEngine').value.trim();
    const chassisNo = document.getElementById('saleChassis').value.trim();
    const price = Number(document.getElementById('salePrice').value)||0;
    const paid = Number(document.getElementById('salePaid').value)||0;
    const method = document.getElementById('salePayMethod').value;
    if(!customer){ toast('اسم العميل مطلوب','error'); return; }
    if(!engineNo || !chassisNo){ toast('رقم الماتور والشاسيه مطلوبان','error'); return; }
    if(price<=0){ toast('سعر البيع غير صحيح','error'); return; }
    if(paid>price){ toast('المدفوع أكبر من المبلغ الإجمالي','error'); return; }
    if(o.qtyShowroom<=0){ toast('لا توجد كمية متاحة بالمعرض','error'); return; }
    const profit = price - (Number(o.purchasePrice)||0);
    o.qtyShowroom -= 1; o.qtySold += 1;
    const customerRec = {
      id: uid(), date: todayStr(), name: customer, engineNo, chassisNo,
      motorcycleName: o.motorcycleName, type: o.type, company: o.company||'', idCard: document.getElementById('saleCard').value.trim(),
      phone: document.getElementById('salePhone').value.trim(), notes: document.getElementById('saleNotes').value.trim(),
      category: 'عميل', salePrice: price, paid, purchasePrice: o.purchasePrice, profit, method
    };
    DB.data.customers.push(customerRec);
    DB.data.missingContracts.push({id:uid(), date:todayStr(), customerName:customer, phone:customerRec.phone, motorcycleName:o.motorcycleName, engineNo, notes:'تم إنشاؤه تلقائياً عند البيع'});
    if(paid>0) Treasury.deposit(paid, method, 'بيع جديد — '+o.motorcycleName+' — '+engineNo+' — العميل: '+customer);
    DB.log(Auth.currentUser().username,'بيع جديد','بيع '+engineNo+' ('+o.motorcycleName+') للعميل '+customer+' بسعر '+price+' (مدفوع '+paid+')');
    DB.save(); Modal.close(); Showroom.render(); toast('تمت عملية البيع، وأُنشئ عقد مفقود تلقائياً','success');
  }
};

/* =====================================================================
   9. CUSTOMERS
===================================================================== */
const Customers = {
  debtOnly: false,
  unifiedList(){
    const d = DB.data;
    const newOnes = d.customers.map(c=>({...c, _kind:'new', _amount:c.salePrice}));
    const usedOnes = d.usedRecords.filter(r=>r.op==='sell').map(r=>({...r, _kind:'used', _amount:r.amount, name:r.customerName}));
    return [...newOnes, ...usedOnes].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  },
  render(){
    const el = document.getElementById('sectionCustomers');
    const all = Customers.unifiedList();
    const list = Customers.debtOnly ? all.filter(c=>((Number(c._amount)||0)-(Number(c.paid)||0))>0) : all;
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">العملاء — جديد ومستعمل (${list.length})</h3>
          <div class="flex gap-2 items-center">
            ${Customers.debtOnly?`<span class="badge bg-red-100 text-red-700">عرض المديونيات فقط</span><button class="btn btn-gray text-xs" onclick="Customers.clearFilter()">إلغاء الفلتر</button>`:''}
            <input id="custSearch" oninput="Customers.filter()" placeholder="بحث بالاسم / رقم الماتور" class="inp text-xs w-60">
            <button class="btn btn-gray text-xs" onclick="Customers.export()"><i class="fas fa-file-csv"></i> تصدير Excel</button>
          </div>
        </div>
        <div class="overflow-x-auto"><table class="tbl" id="custTable">
          <thead><tr><th>التاريخ</th><th>النوع</th><th>الاسم</th><th>المكنة</th><th>الفئة</th><th>رقم الماتور</th><th>رقم الشاسيه</th><th>الهاتف</th><th>المبلغ</th><th>المدفوع</th><th>المتبقي</th>${Auth.currentUser().isAdmin?'<th>الربح</th>':''}<th>إجراءات</th></tr></thead>
          <tbody>${Customers.rows(list)}</tbody>
        </table></div>
      </div>`;
  },
  filterDebts(){ Customers.debtOnly = true; Customers.render(); },
  clearFilter(){ Customers.debtOnly = false; Customers.render(); },
  rows(list){
    const isAdmin = Auth.currentUser().isAdmin;
    if(!list.length) return `<tr><td colspan="${isAdmin?13:12}" class="empty-state">لا يوجد عملاء بعد</td></tr>`;
    return list.map(c=>{
      const paid = Number(c.paid)||0, remaining = (Number(c._amount)||0) - paid;
      const isUsed = c._kind==='used';
      return `<tr class="${remaining>0?'bg-red-50 dark:bg-red-900/20':''}">
      <td>${c.date}</td>
      <td><span class="badge ${isUsed?'bg-purple-100 text-purple-700':'bg-blue-100 text-blue-700'}">${isUsed?'مستعمل':'جديد'}</span></td>
      <td class="font-bold">${esc(c.name)}</td><td>${esc(c.motorcycleName)}</td>
      <td><span class="badge bg-indigo-100 text-indigo-700">${esc(c.category||(isUsed?'عميل مستعمل':'عميل'))}</span></td>
      <td>${esc(c.engineNo||'')}</td><td>${esc(c.chassisNo||'')}</td><td>${esc(c.phone||'')}</td>
      <td>${fmt(c._amount)}</td><td>${fmt(paid)}</td>
      <td class="font-bold ${remaining>0?'text-red-600':'text-green-600'}">${fmt(remaining)}</td>
      ${isAdmin?`<td class="text-green-600 font-semibold">${c.profit!==undefined?fmt(c.profit):'—'}</td>`:''}
      <td>${remaining>0?`<button class="btn btn-green text-xs" onclick="${isUsed?`UsedSell.payForm('${c.id}')`:`Customers.payForm('${c.id}')`}"><i class="fas fa-hand-holding-dollar"></i> دفع المتبقي</button>`:'<span class="badge bg-green-100 text-green-700">مدفوع بالكامل</span>'}</td>
    </tr>`;
    }).join('');
  },
  filter(){
    const q = document.getElementById('custSearch').value.trim().toLowerCase();
    let list = Customers.debtOnly ? Customers.unifiedList().filter(c=>((Number(c._amount)||0)-(Number(c.paid)||0))>0) : Customers.unifiedList();
    list = list.filter(c=>!q||(c.name||'').toLowerCase().includes(q)||(c.engineNo||'').toLowerCase().includes(q));
    document.querySelector('#custTable tbody').innerHTML = Customers.rows(list);
  },
  payForm(id){
    const c = DB.data.customers.find(x=>x.id===id);
    const remaining = (Number(c.salePrice)||0) - (Number(c.paid)||0);
    Modal.open('دفع متبقي — '+c.name, `
      <p class="text-sm text-gray-500 mb-3">المتبقي على العميل: <b class="text-red-600">${fmt(remaining)}</b></p>
      <div class="space-y-3">
        <div><label class="field-label">المبلغ المدفوع الآن</label><input id="custPayAmount" type="number" min="1" max="${remaining}" class="inp" value="${remaining}"></div>
        <div><label class="field-label">طريقة الدفع</label><select id="custPayMethod" class="inp">${payMethodOptions()}</select></div>
        <button class="btn btn-green w-full mt-2" onclick="Customers.savePay('${id}')">تأكيد الدفع (يضاف للخزنة)</button>
      </div>`);
  },
  savePay(id){
    const c = DB.data.customers.find(x=>x.id===id);
    const remaining = (Number(c.salePrice)||0) - (Number(c.paid)||0);
    const amount = Number(document.getElementById('custPayAmount').value)||0;
    const method = document.getElementById('custPayMethod').value;
    if(amount<=0 || amount>remaining){ toast('مبلغ غير صحيح','error'); return; }
    c.paid = (Number(c.paid)||0) + amount;
    Treasury.deposit(amount, method, 'دفعة متبقي بيع جديد — '+c.motorcycleName+' — العميل: '+c.name);
    DB.log(Auth.currentUser().username,'دفعة عميل', fmt(amount)+' من '+c.name);
    DB.save(); Modal.close(); Customers.render(); toast('تم تسجيل الدفعة بنجاح','success');
  },
  export(){
    exportCSV('العملاء', ['التاريخ','النوع','الاسم','المكنة','رقم الماتور','رقم الشاسيه','الهاتف','المبلغ','المدفوع','المتبقي'],
      Customers.unifiedList().map(c=>[c.date, c._kind==='used'?'مستعمل':'جديد', c.name, c.motorcycleName, c.engineNo||'', c.chassisNo||'', c.phone||'', c._amount, c.paid||0, (Number(c._amount)||0)-(Number(c.paid)||0)]));
  }
};

/* =====================================================================
   10. DEALERS (خروج للتاجر)
===================================================================== */
const Dealers = {
  render(){
    const el = document.getElementById('sectionDealers');
    const d = DB.data;
    const canAdd = Auth.can('dealers','add');
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">خروج للتاجر (${d.dealerOut.length})</h3>
          ${canAdd?'<button class="btn btn-primary text-xs" onclick="Dealers.outForm()"><i class="fas fa-plus"></i> عملية جديدة</button>':''}
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>التاريخ</th><th>المكنة</th><th>النوع</th><th>العدد</th><th>اسم التاجر</th><th>ملاحظات</th></tr></thead>
          <tbody>${d.dealerOut.length? d.dealerOut.map(o=>`<tr><td>${o.date}</td><td>${esc(o.motorcycleName)}</td><td>${esc(o.type)}</td><td>${o.qty||1}</td><td>${esc(o.dealerName)}</td><td>${esc(o.notes||'')}</td></tr>`).join(''):'<tr><td colspan="6" class="empty-state">لا توجد عمليات</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  outForm(orderId){
    const orders = activeList(DB.data.purchaseOrders).filter(o=>o.qtyWarehouse>0);
    Modal.open('خروج للتاجر', `
      <div class="space-y-3">
        <div><label class="field-label">التاريخ</label><input id="doDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">المكنة</label>
          <select id="doOrder" class="inp" onchange="Dealers.updateMax()">${orders.map(o=>`<option value="${o.id}" ${o.id===orderId?'selected':''}>${esc(o.motorcycleName)} — متاح: ${o.qtyWarehouse}</option>`).join('') || '<option value="">لا توجد كميات بالمخزن</option>'}</select>
        </div>
        <div><label class="field-label">العدد</label><input id="doQty" type="number" min="1" class="inp" value="1"></div>
        <div><label class="field-label">اسم التاجر</label><input id="doDealer" class="inp"></div>
        <div><label class="field-label">ملاحظات</label><textarea id="doNotes" class="inp"></textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Dealers.save()">تأكيد الخروج</button>
      </div>`);
  },
  updateMax(){
    const o = DB.data.purchaseOrders.find(x=>x.id===document.getElementById('doOrder').value);
    if(o) document.getElementById('doQty').max = o.qtyWarehouse;
  },
  save(){
    const orderId = document.getElementById('doOrder').value;
    const dealerName = document.getElementById('doDealer').value.trim();
    const qty = Number(document.getElementById('doQty').value)||0;
    if(!orderId){ toast('اختر مكنة','error'); return; }
    if(!dealerName){ toast('اسم التاجر مطلوب','error'); return; }
    const o = DB.data.purchaseOrders.find(x=>x.id===orderId);
    if(qty<=0 || qty>o.qtyWarehouse){ toast('عدد غير صحيح','error'); return; }
    o.qtyWarehouse -= qty; o.qtyDealer += qty;
    DB.data.dealerOut.push({id:uid(), date:document.getElementById('doDate').value||todayStr(), motorcycleName:o.motorcycleName, type:o.type, qty, dealerName, notes:document.getElementById('doNotes').value.trim()});
    DB.log(Auth.currentUser().username,'خروج للتاجر', qty+' × '+o.motorcycleName+' للتاجر '+dealerName);
    DB.save(); Modal.close(); Dealers.render(); Warehouse.render(); toast('تم تسجيل الخروج للتاجر','success');
  }
};

/* =====================================================================
   11. USED BUY (شراء مستعمل)
===================================================================== */
const UsedBuy = {
  debtOnly: false,
  render(){
    const el = document.getElementById('sectionUsedBuy');
    const d = DB.data;
    const isAdmin = Auth.currentUser().isAdmin;
    const canAdd = Auth.can('usedBuy','add'), canDel = Auth.can('usedBuy','delete');
    const buys = d.usedRecords.filter(r=>r.op==='buy');
    const buyDebt = buys.reduce((s,r)=>s+Math.max(0,(Number(r.amount)||0)-(Number(r.paid)||0)),0);
    const buyList = UsedBuy.debtOnly ? buys.filter(r=>(Number(r.amount)||0)-(Number(r.paid)||0)>0) : buys;
    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4 mb-4">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">عدد عمليات الشراء</p><p class="text-xl font-bold">${buys.length}</p></div>
        ${isAdmin?`<div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 cursor-pointer" onclick="UsedBuy.filterDebts()"><p class="text-xs text-gray-400">متبقي مستحق للبائعين</p><p class="text-xl font-bold text-red-600">${fmt(buyDebt)}</p></div>`:'<div></div>'}
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 flex items-center justify-end">
          ${canAdd?'<button class="btn btn-primary text-xs" onclick="UsedBuy.form()"><i class="fas fa-plus"></i> شراء وحدة مستعملة</button>':''}
        </div>
      </div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">سجلات شراء المستعمل (${buyList.length})</h3>
          <div class="flex gap-2 items-center">
            ${isAdmin && UsedBuy.debtOnly?`<span class="badge bg-red-100 text-red-700">عرض المديونيات فقط</span><button class="btn btn-gray text-xs" onclick="UsedBuy.clearFilter()">إلغاء الفلتر</button>`:''}
            <input id="ubSearch" oninput="UsedBuy.filter()" placeholder="بحث بالاسم / رقم الماتور" class="inp text-xs w-56">
          </div>
        </div>
        <p class="text-xs text-gray-400 mb-2"><i class="fas fa-circle-info"></i> أي وحدة "بالمخزون" تظهر تلقائياً في صفحة "مبيعات المستعمل" جاهزة للبيع.</p>
        <div class="overflow-x-auto"><table class="tbl" id="usedBuyTable">
          <thead><tr><th>التاريخ</th><th>العميل (البائع)</th><th>الهاتف</th><th>المكنة</th><th>النوع</th><th>رقم الماتور</th><th>رقم الشاسيه</th>${isAdmin?'<th>المبلغ</th><th>المدفوع</th><th>طريقة الدفع</th><th>المتبقي</th>':''}<th>الحالة</th><th>إجراءات</th></tr></thead>
          <tbody>${UsedBuy.rows(buyList, canDel)}</tbody>
        </table></div>
      </div>`;
  },
  filterDebts(){ UsedBuy.debtOnly = true; UsedBuy.render(); },
  clearFilter(){ UsedBuy.debtOnly = false; UsedBuy.render(); },
  filter(){
    const q = document.getElementById('ubSearch').value.trim().toLowerCase();
    let list = DB.data.usedRecords.filter(r=>r.op==='buy');
    if(Auth.currentUser().isAdmin && UsedBuy.debtOnly) list = list.filter(r=>(Number(r.amount)||0)-(Number(r.paid)||0)>0);
    list = list.filter(r=>!q || r.customerName.toLowerCase().includes(q) || (r.engineNo||'').toLowerCase().includes(q));
    document.querySelector('#usedBuyTable tbody').innerHTML = UsedBuy.rows(list, Auth.can('usedBuy','delete'));
  },
  rows(list, canDel){
    const isAdmin = Auth.currentUser().isAdmin;
    const cols = isAdmin ? 13 : 9;
    if(!list.length) return `<tr><td colspan="${cols}" class="empty-state">لا توجد سجلات</td></tr>`;
    return list.map(r=>{
      const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
      return `<tr class="${isAdmin && remaining>0?'bg-red-50 dark:bg-red-900/20':''}">
        <td>${r.date}</td><td class="font-bold">${esc(r.customerName)}</td><td>${esc(r.phone)}</td><td>${esc(r.motorcycleName)}</td><td>${esc(r.type)}</td>
        <td>${esc(r.engineNo||'')}</td><td>${esc(r.chassisNo||'')}</td>
        ${isAdmin?`<td>${fmt(r.amount)}</td><td>${fmt(r.paid)}</td><td>${esc(r.method||'')}</td><td class="font-bold ${remaining>0?'text-red-600':'text-green-600'}">${fmt(remaining)}</td>`:''}
        <td>${r.inStock?'<span class="badge bg-blue-100 text-blue-700">بالمخزون</span>':'<span class="badge bg-gray-100 text-gray-600">تم بيعها</span>'}</td>
        <td class="flex gap-1">
          ${remaining>0?`<button class="btn btn-gray text-xs" onclick="UsedBuy.payForm('${r.id}')"><i class="fas fa-hand-holding-dollar"></i> دفع المتبقي</button>`:''}
          ${canDel?`<button class="btn btn-red text-xs" onclick="UsedBuy.remove('${r.id}')"><i class="fas fa-trash"></i></button>`:''}
        </td>
      </tr>`;
    }).join('');
  },
  form(){
    Modal.open('شراء وحدة مستعملة من عميل', `
      <div class="space-y-3">
        <div><label class="field-label">التاريخ</label><input id="ubDate" type="date" class="inp" value="${todayStr()}"></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">اسم العميل (البائع)</label><input id="ubCustomer" class="inp"></div>
          <div><label class="field-label">رقم الهاتف</label><input id="ubPhone" class="inp"></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">اسم الموتوسيكل</label><input id="ubMoto" class="inp" list="motoListBuy"><datalist id="motoListBuy">${activeList(DB.data.motorcycleNames).map(m=>`<option value="${esc(m.name)}">`).join('')}</datalist></div>
          <div><label class="field-label">النوع</label><input id="ubType" class="inp"></div>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">رقم الماتور</label><input id="ubEngine" class="inp"></div>
          <div><label class="field-label">رقم الشاسيه</label><input id="ubChassis" class="inp"></div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div><label class="field-label">المبلغ الإجمالي</label><input id="ubAmount" type="number" class="inp" value="0" oninput="UsedBuy.calcRemaining()"></div>
          <div><label class="field-label">المدفوع الآن</label><input id="ubPaid" type="number" class="inp" value="0" oninput="UsedBuy.calcRemaining()"></div>
          <div><label class="field-label">المتبقي</label><input id="ubRemaining" type="number" class="inp" value="0" disabled></div>
        </div>
        <div><label class="field-label">طريقة الدفع (للمبلغ المدفوع)</label><select id="ubMethod" class="inp">${payMethodOptions()}</select></div>
        <p class="text-xs text-gray-400">المدفوع يخرج من الخزنة فوراً، والمتبقي (لو فيه) تقدر تدفعه بعدين من نفس السجل. الوحدة هتظهر تلقائياً بصفحة "مبيعات المستعمل" جاهزة للبيع.</p>
        <button class="btn btn-primary w-full mt-2" onclick="UsedBuy.save()">حفظ</button>
      </div>`);
  },
  calcRemaining(){
    const amount = Number(document.getElementById('ubAmount').value)||0;
    const paid = Number(document.getElementById('ubPaid').value)||0;
    document.getElementById('ubRemaining').value = Math.max(0, amount-paid);
  },
  save(){
    const customerName = document.getElementById('ubCustomer').value.trim();
    if(!customerName){ toast('اسم العميل مطلوب','error'); return; }
    const amount = Number(document.getElementById('ubAmount').value)||0;
    const paid = Number(document.getElementById('ubPaid').value)||0;
    const method = document.getElementById('ubMethod').value;
    const motorcycleName = document.getElementById('ubMoto').value.trim();
    if(paid>amount){ toast('المدفوع أكبر من المبلغ الإجمالي','error'); return; }
    if(paid>0 && !Treasury.withdraw(paid, method, 'شراء مستعمل — '+motorcycleName+' — من: '+customerName)) return;
    const rec = {
      id: uid(), op:'buy', date: document.getElementById('ubDate').value||todayStr(),
      customerName, phone: document.getElementById('ubPhone').value.trim(),
      motorcycleName, type: document.getElementById('ubType').value.trim(),
      engineNo: document.getElementById('ubEngine').value.trim(), chassisNo: document.getElementById('ubChassis').value.trim(),
      amount, paid, method, inStock: true
    };
    DB.data.usedRecords.push(rec);
    DB.log(Auth.currentUser().username,'شراء مستعمل', motorcycleName+' - '+customerName);
    DB.save(); Modal.close(); UsedBuy.render(); toast('تم الحفظ، الوحدة أصبحت متاحة بصفحة مبيعات المستعمل','success');
  },
  payForm(id){
    const r = DB.data.usedRecords.find(x=>x.id===id);
    const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
    const isAdmin = Auth.currentUser().isAdmin;
    Modal.open('دفع المتبقي لـ — '+r.customerName, `
      ${isAdmin?`<p class="text-sm text-gray-500 mb-3">المتبقي: <b class="text-red-600">${fmt(remaining)}</b> (سيخصم من الخزنة) — رصيد الخزنة الحالي: <b class="text-green-600">${fmt(Treasury.balance())}</b></p>`:`<p class="text-sm text-gray-500 mb-3">أدخل المبلغ اللي هتدفعه دلوقتي للبائع.</p>`}
      <div class="space-y-3">
        <div><label class="field-label">المبلغ</label><input id="ubPayAmount" type="number" min="1" max="${remaining}" class="inp" value="${isAdmin?remaining:''}"></div>
        <div><label class="field-label">طريقة الدفع</label><select id="ubPayMethod" class="inp">${payMethodOptions()}</select></div>
        <button class="btn btn-primary w-full mt-2" onclick="UsedBuy.savePay('${id}')">تأكيد</button>
      </div>`);
  },
  savePay(id){
    const r = DB.data.usedRecords.find(x=>x.id===id);
    const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
    const amount = Number(document.getElementById('ubPayAmount').value)||0;
    const method = document.getElementById('ubPayMethod').value;
    if(amount<=0 || amount>remaining){ toast('مبلغ غير صحيح','error'); return; }
    if(!Treasury.withdraw(amount, method, 'دفعة متبقي شراء مستعمل — '+r.motorcycleName+' — إلى: '+r.customerName)) return;
    r.paid = (Number(r.paid)||0) + amount;
    DB.log(Auth.currentUser().username,'دفعة شراء مستعمل', fmt(amount)+' — '+r.customerName);
    DB.save(); Modal.close(); UsedBuy.render(); toast('تم تسجيل الدفعة بنجاح','success');
  },
  remove(id){
    confirmAction('حذف هذا السجل؟', ()=>{
      DB.data.usedRecords = DB.data.usedRecords.filter(r=>r.id!==id);
      DB.save(); UsedBuy.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   11D. USED SELL (مبيعات المستعمل)
===================================================================== */
const UsedSell = {
  debtOnly: false,
  render(){
    const el = document.getElementById('sectionUsedSell');
    const d = DB.data;
    const canAdd = Auth.can('usedSell','add'), canDel = Auth.can('usedSell','delete');
    const available = d.usedRecords.filter(r=>r.op==='buy' && r.inStock);
    const sells = d.usedRecords.filter(r=>r.op==='sell');
    const sellDebt = sells.reduce((s,r)=>s+Math.max(0,(Number(r.amount)||0)-(Number(r.paid)||0)),0);
    const sellList = UsedSell.debtOnly ? sells.filter(r=>(Number(r.amount)||0)-(Number(r.paid)||0)>0) : sells;
    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4 mb-4">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">متاح للبيع الآن</p><p class="text-xl font-bold text-blue-600">${available.length}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">عدد عمليات البيع</p><p class="text-xl font-bold">${sells.length}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 cursor-pointer" onclick="UsedSell.filterDebts()"><p class="text-xs text-gray-400">متبقي تحصيله من العملاء</p><p class="text-xl font-bold text-red-600">${fmt(sellDebt)}</p></div>
      </div>

      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4 mb-5">
        <h3 class="font-bold mb-3">الوحدات المتاحة للبيع (المشتراة ولسه بالمخزون) — ${available.length}</h3>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>تاريخ الشراء</th><th>اشتُريت من</th><th>المكنة</th><th>النوع</th><th>رقم الماتور</th><th>رقم الشاسيه</th><th>إجراءات</th></tr></thead>
          <tbody>${available.length? available.map(r=>`<tr>
            <td>${r.date}</td><td>${esc(r.customerName)}</td><td class="font-bold">${esc(r.motorcycleName)}</td><td>${esc(r.type)}</td>
            <td>${esc(r.engineNo||'')}</td><td>${esc(r.chassisNo||'')}</td>
            <td>${canAdd?`<button class="btn btn-green text-xs" onclick="UsedSell.sellForm('${r.id}')"><i class="fas fa-hand-holding-dollar"></i> بيع</button>`:''}</td>
          </tr>`).join('') : '<tr><td colspan="7" class="empty-state">لا توجد وحدات متاحة للبيع حالياً — اشترِ وحدة من صفحة "مشتريات المستعمل" أولاً</td></tr>'}</tbody>
        </table></div>
      </div>

      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">سجلات البيع (${sellList.length})</h3>
          <div class="flex gap-2 items-center">
            ${UsedSell.debtOnly?`<span class="badge bg-red-100 text-red-700">عرض المديونيات فقط</span><button class="btn btn-gray text-xs" onclick="UsedSell.clearFilter()">إلغاء الفلتر</button>`:''}
            <input id="usSearch" oninput="UsedSell.filter()" placeholder="بحث بالاسم / رقم الماتور" class="inp text-xs w-56">
          </div>
        </div>
        <div class="overflow-x-auto"><table class="tbl" id="usedSellTable">
          <thead><tr><th>التاريخ</th><th>العميل (المشتري)</th><th>الهاتف</th><th>المكنة</th><th>النوع</th><th>رقم الماتور</th><th>المبلغ</th><th>المدفوع</th><th>طريقة الدفع</th><th>المتبقي</th>${Auth.currentUser().isAdmin?'<th>الربح</th>':''}<th>إجراءات</th></tr></thead>
          <tbody>${UsedSell.rows(sellList, canDel)}</tbody>
        </table></div>
      </div>`;
  },
  filterDebts(){ UsedSell.debtOnly = true; UsedSell.render(); },
  clearFilter(){ UsedSell.debtOnly = false; UsedSell.render(); },
  filter(){
    const q = document.getElementById('usSearch').value.trim().toLowerCase();
    let list = DB.data.usedRecords.filter(r=>r.op==='sell');
    if(UsedSell.debtOnly) list = list.filter(r=>(Number(r.amount)||0)-(Number(r.paid)||0)>0);
    list = list.filter(r=>!q || r.customerName.toLowerCase().includes(q) || (r.engineNo||'').toLowerCase().includes(q));
    document.querySelector('#usedSellTable tbody').innerHTML = UsedSell.rows(list, Auth.can('usedSell','delete'));
  },
  rows(list, canDel){
    const isAdmin = Auth.currentUser().isAdmin;
    const cols = isAdmin ? 12 : 11;
    if(!list.length) return `<tr><td colspan="${cols}" class="empty-state">لا توجد سجلات بيع بعد</td></tr>`;
    return list.map(r=>{
      const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
      return `<tr class="${remaining>0?'bg-red-50 dark:bg-red-900/20':''}">
        <td>${r.date}</td><td class="font-bold">${esc(r.customerName)}</td><td>${esc(r.phone)}</td><td>${esc(r.motorcycleName)}</td><td>${esc(r.type)}</td>
        <td>${esc(r.engineNo||'')}</td>
        <td>${fmt(r.amount)}</td><td>${fmt(r.paid)}</td><td>${esc(r.method||'')}</td>
        <td class="font-bold ${remaining>0?'text-red-600':'text-green-600'}">${fmt(remaining)}</td>
        ${isAdmin?`<td class="text-green-600 font-semibold">${r.profit!==undefined?fmt(r.profit):'—'}</td>`:''}
        <td class="flex gap-1">
          ${remaining>0?`<button class="btn btn-green text-xs" onclick="UsedSell.payForm('${r.id}')"><i class="fas fa-hand-holding-dollar"></i> تحصيل المتبقي</button>`:''}
          ${canDel?`<button class="btn btn-red text-xs" onclick="UsedSell.remove('${r.id}')"><i class="fas fa-trash"></i></button>`:''}
        </td>
      </tr>`;
    }).join('');
  },
  sellForm(buyId){
    const b = DB.data.usedRecords.find(x=>x.id===buyId);
    if(!b || !b.inStock){ toast('هذه الوحدة غير متاحة للبيع','error'); return; }
    const isAdmin = Auth.currentUser().isAdmin;
    Modal.open('بيع — '+(b.motorcycleName||''), `
      <input type="hidden" id="usBuyId" value="${buyId}">
      <div class="grid grid-cols-2 gap-3 text-sm mb-3 bg-gray-50 dark:bg-slate-700 p-3 rounded-lg">
        <div><span class="text-gray-400">المكنة:</span> <b>${esc(b.motorcycleName)}</b></div>
        <div><span class="text-gray-400">النوع:</span> <b>${esc(b.type||'')}</b></div>
        <div><span class="text-gray-400">رقم الماتور:</span> <b>${esc(b.engineNo||'')}</b></div>
        <div><span class="text-gray-400">رقم الشاسيه:</span> <b>${esc(b.chassisNo||'')}</b></div>
        ${isAdmin?`<div class="col-span-2"><span class="text-gray-400">تكلفة الشراء:</span> <b>${fmt(b.amount)}</b></div>`:''}
      </div>
      <div class="space-y-3">
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">اسم العميل (المشتري)</label><input id="usCustomer" class="inp"></div>
          <div><label class="field-label">رقم الهاتف</label><input id="usPhone" class="inp"></div>
        </div>
        <div class="grid grid-cols-3 gap-3">
          <div><label class="field-label">سعر البيع</label><input id="usAmount" type="number" class="inp" value="0" oninput="UsedSell.calcRemaining()"></div>
          <div><label class="field-label">المدفوع الآن</label><input id="usPaid" type="number" class="inp" value="0" oninput="UsedSell.calcRemaining()"></div>
          <div><label class="field-label">المتبقي</label><input id="usRemaining" type="number" class="inp" value="0" disabled></div>
        </div>
        <div><label class="field-label">طريقة الدفع (للمبلغ المدفوع)</label><select id="usMethod" class="inp">${payMethodOptions()}</select></div>
        <div><label class="field-label">ملاحظات</label><textarea id="usNotes" class="inp"></textarea></div>
        <p class="text-xs text-gray-400">المدفوع يدخل للخزنة تلقائياً، والمتبقي (لو فيه) تقدر تحصّله بعدين من نفس السجل.</p>
        <button class="btn btn-green w-full mt-2" onclick="UsedSell.confirmLinkedSale()"><i class="fas fa-check"></i> تأكيد البيع</button>
      </div>`);
  },
  calcRemaining(){
    const amount = Number(document.getElementById('usAmount').value)||0;
    const paid = Number(document.getElementById('usPaid').value)||0;
    document.getElementById('usRemaining').value = Math.max(0, amount-paid);
  },
  confirmLinkedSale(){
    const buyId = document.getElementById('usBuyId').value;
    const b = DB.data.usedRecords.find(x=>x.id===buyId);
    const customerName = document.getElementById('usCustomer').value.trim();
    const amount = Number(document.getElementById('usAmount').value)||0;
    const paid = Number(document.getElementById('usPaid').value)||0;
    const method = document.getElementById('usMethod').value;
    if(!customerName){ toast('اسم العميل مطلوب','error'); return; }
    if(amount<=0){ toast('سعر البيع غير صحيح','error'); return; }
    if(paid>amount){ toast('المدفوع أكبر من المبلغ الإجمالي','error'); return; }
    if(!b || !b.inStock){ toast('هذه الوحدة غير متاحة للبيع','error'); return; }
    b.inStock = false;
    const rec = {
      id: uid(), op:'sell', date: todayStr(), buyId: b.id,
      customerName, phone: document.getElementById('usPhone').value.trim(),
      motorcycleName: b.motorcycleName, type: b.type, engineNo: b.engineNo||'', chassisNo: b.chassisNo||'',
      amount, paid, method, notes: document.getElementById('usNotes').value.trim(),
      profit: amount - (Number(b.amount)||0), inStock:false
    };
    DB.data.usedRecords.push(rec);
    if(paid>0) Treasury.deposit(paid, method, 'بيع مستعمل — '+b.motorcycleName+' — '+(b.engineNo||'')+' — للعميل: '+customerName);
    DB.log(Auth.currentUser().username,'بيع مستعمل', b.motorcycleName+' ('+(b.engineNo||'')+') - '+customerName);
    DB.save(); Modal.close(); UsedSell.render(); toast('تمت عملية البيع بنجاح','success');
  },
  payForm(id){
    const r = DB.data.usedRecords.find(x=>x.id===id);
    const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
    Modal.open('تحصيل المتبقي من — '+r.customerName, `
      <p class="text-sm text-gray-500 mb-3">المتبقي: <b class="text-red-600">${fmt(remaining)}</b> (سيضاف للخزنة)</p>
      <div class="space-y-3">
        <div><label class="field-label">المبلغ</label><input id="usPayAmount" type="number" min="1" max="${remaining}" class="inp" value="${remaining}"></div>
        <div><label class="field-label">طريقة الدفع</label><select id="usPayMethod" class="inp">${payMethodOptions()}</select></div>
        <button class="btn btn-primary w-full mt-2" onclick="UsedSell.savePay('${id}')">تأكيد</button>
      </div>`);
  },
  savePay(id){
    const r = DB.data.usedRecords.find(x=>x.id===id);
    const remaining = (Number(r.amount)||0)-(Number(r.paid)||0);
    const amount = Number(document.getElementById('usPayAmount').value)||0;
    const method = document.getElementById('usPayMethod').value;
    if(amount<=0 || amount>remaining){ toast('مبلغ غير صحيح','error'); return; }
    Treasury.deposit(amount, method, 'دفعة متبقي بيع مستعمل — '+r.motorcycleName+' — من: '+r.customerName);
    r.paid = (Number(r.paid)||0) + amount;
    DB.log(Auth.currentUser().username,'دفعة بيع مستعمل', fmt(amount)+' — '+r.customerName);
    DB.save(); Modal.close(); UsedSell.render(); toast('تم تسجيل الدفعة بنجاح','success');
  },
  remove(id){
    confirmAction('حذف هذا السجل؟', ()=>{
      const r = DB.data.usedRecords.find(x=>x.id===id);
      if(r && r.buyId){ const b = DB.data.usedRecords.find(x=>x.id===r.buyId); if(b) b.inStock = true; }
      DB.data.usedRecords = DB.data.usedRecords.filter(r=>r.id!==id);
      DB.save(); UsedSell.render(); toast('تم الحذف','success');
    });
  }
};


/* =====================================================================
   11B. SUPPLIERS (الموردين + مديونياتهم)
===================================================================== */
const SuppliersPage = {
  // إجمالي القيمة المستحقة لهذا المورد = (سعر الشراء × الكمية المستلمة فعلياً) لكل طلبياته - المدفوع له بالفعل
  receivedValueOf(supplierId){
    return DB.data.purchaseOrders.filter(o=>!o.deleted && o.supplierId===supplierId)
      .reduce((s,o)=>s+((Number(o.receivedQty)||0)*(Number(o.purchasePrice)||0)),0);
  },
  paidOf(supplierId){
    return DB.data.supplierPayments.filter(p=>p.supplierId===supplierId).reduce((s,p)=>s+(Number(p.amount)||0),0);
  },
  debtOf(supplierId){
    return Math.max(0, this.receivedValueOf(supplierId) - this.paidOf(supplierId));
  },
  render(){
    const el = document.getElementById('sectionSuppliers');
    const suppliers = activeList(DB.data.suppliers);
    const totalDebt = suppliers.reduce((s,sp)=>s+this.debtOf(sp.id),0);
    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4 mb-4">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">عدد الموردين</p><p class="text-xl font-bold">${suppliers.length}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">إجمالي المديونيات (للبضاعة التي جاءت)</p><p class="text-xl font-bold text-red-600">${fmt(totalDebt)}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">رصيد الخزنة الحالي</p><p class="text-xl font-bold text-green-600">${fmt(Treasury.balance())}</p></div>
      </div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <h3 class="font-bold mb-3">الموردون ومديونياتهم</h3>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>المورد</th><th>الهاتف</th><th>قيمة البضاعة المستلمة</th><th>المدفوع له</th><th>المتبقي (مديونية)</th><th>إجراءات</th></tr></thead>
          <tbody>${suppliers.length? suppliers.map(sp=>{
            const received = this.receivedValueOf(sp.id), paid = this.paidOf(sp.id), debt = this.debtOf(sp.id);
            return `<tr class="${debt>0?'bg-red-50 dark:bg-red-900/20':''}">
              <td class="font-bold">${esc(sp.name)}</td><td>${esc(sp.phone||'')}</td>
              <td>${fmt(received)}</td><td>${fmt(paid)}</td>
              <td class="font-bold ${debt>0?'text-red-600':'text-green-600'}">${fmt(debt)}</td>
              <td>${debt>0?`<button class="btn btn-green text-xs" onclick="SuppliersPage.payForm('${sp.id}')"><i class="fas fa-hand-holding-dollar"></i> دفع دفعة</button>`:'<span class="badge bg-green-100 text-green-700">لا يوجد مستحق</span>'}</td>
            </tr>`;
          }).join('') : '<tr><td colspan="6" class="empty-state">لا يوجد موردون</td></tr>'}</tbody>
        </table></div>
      </div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4 mt-4">
        <h3 class="font-bold mb-3">سجل الدفعات للموردين</h3>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>التاريخ</th><th>المورد</th><th>المبلغ</th><th>ملاحظات</th></tr></thead>
          <tbody>${DB.data.supplierPayments.length? [...DB.data.supplierPayments].reverse().map(p=>`<tr><td>${p.date}</td><td>${esc(findName(DB.data.suppliers,p.supplierId))}</td><td>${fmt(p.amount)}</td><td>${esc(p.note||'')}</td></tr>`).join('') : '<tr><td colspan="4" class="empty-state">لا توجد دفعات</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  payForm(supplierId){
    const debt = this.debtOf(supplierId);
    Modal.open('دفع دفعة لمورد — '+findName(DB.data.suppliers,supplierId), `
      <p class="text-sm text-gray-500 mb-3">المتبقي عليك لهذا المورد: <b class="text-red-600">${fmt(debt)}</b> — رصيد الخزنة الحالي: <b class="text-green-600">${fmt(Treasury.balance())}</b></p>
      <div class="space-y-3">
        <div><label class="field-label">التاريخ</label><input id="spDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">المبلغ</label><input id="spAmount" type="number" min="1" max="${debt}" class="inp" value="${debt}"></div>
        <div><label class="field-label">طريقة الدفع</label><select id="spMethod" class="inp">${payMethodOptions()}</select></div>
        <div><label class="field-label">ملاحظات</label><textarea id="spNotes" class="inp"></textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="SuppliersPage.savePay('${supplierId}')">تأكيد الدفع من الخزنة</button>
      </div>`);
  },
  savePay(supplierId){
    const amount = Number(document.getElementById('spAmount').value)||0;
    const date = document.getElementById('spDate').value||todayStr();
    const method = document.getElementById('spMethod').value;
    const note = document.getElementById('spNotes').value.trim();
    if(amount<=0){ toast('المبلغ غير صحيح','error'); return; }
    const supplierName = findName(DB.data.suppliers,supplierId);
    if(!Treasury.withdraw(amount, method, 'دفعة لمورد: '+supplierName+(note?(' — '+note):''))) return;
    DB.data.supplierPayments.push({id:uid(), date, supplierId, amount, method, note});
    DB.log(Auth.currentUser().username,'دفعة لمورد', fmt(amount)+' لـ '+supplierName);
    DB.save(); Modal.close(); SuppliersPage.render(); toast('تم صرف الدفعة من الخزنة بنجاح','success');
  }
};

/* =====================================================================
   11C. TREASURY (الخزنة)
===================================================================== */
const TreasuryPage = {
  render(){
    const el = document.getElementById('sectionTreasury');
    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4 mb-4">
        <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 md:col-span-1">
          <p class="text-xs text-gray-400">رصيد الخزنة الحالي</p>
          <p class="text-3xl font-bold text-green-600 mt-2">${fmt(Treasury.balance())}</p>
        </div>
        <div class="bg-white dark:bg-slate-800 p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 md:col-span-2 flex items-center gap-3 flex-wrap">
          <button class="btn btn-green" onclick="TreasuryPage.depositForm()"><i class="fas fa-plus"></i> إيداع فلوس</button>
          <button class="btn btn-red" onclick="TreasuryPage.withdrawForm()"><i class="fas fa-minus"></i> سحب / توريد</button>
        </div>
      </div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <h3 class="font-bold mb-3">سجل حركات الخزنة</h3>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>التاريخ</th><th>الوقت</th><th>النوع</th><th>طريقة الدفع</th><th>المبلغ</th><th>ملاحظات</th><th>بواسطة</th></tr></thead>
          <tbody>${DB.data.treasuryLog.length? [...DB.data.treasuryLog].reverse().map(t=>`<tr>
            <td>${t.date}</td><td>${t.time||''}</td>
            <td><span class="badge ${t.type==='إيداع'?'bg-green-100 text-green-700':'bg-red-100 text-red-700'}">${t.type}</span></td>
            <td>${esc(t.method||'')}</td><td class="font-bold ${t.type==='إيداع'?'text-green-600':'text-red-600'}">${t.type==='إيداع'?'+':'-'}${fmt(t.amount)}</td>
            <td>${esc(t.note||'')}</td><td>${esc(t.by||'')}</td>
          </tr>`).join('') : '<tr><td colspan="7" class="empty-state">لا توجد حركات بالخزنة</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  depositForm(){
    Modal.open('إيداع فلوس بالخزنة', `
      <div class="space-y-3">
        <div><label class="field-label">المبلغ</label><input id="trxAmount" type="number" min="1" class="inp" value="0"></div>
        <div><label class="field-label">طريقة الإيداع</label><select id="trxMethod" class="inp">${payMethodOptions()}</select></div>
        <div><label class="field-label">ملاحظات</label><textarea id="trxNotes" class="inp"></textarea></div>
        <button class="btn btn-green w-full mt-2" onclick="TreasuryPage.saveDeposit()">تأكيد الإيداع</button>
      </div>`);
  },
  saveDeposit(){
    const amount = Number(document.getElementById('trxAmount').value)||0;
    if(amount<=0){ toast('المبلغ غير صحيح','error'); return; }
    Treasury.deposit(amount, document.getElementById('trxMethod').value, document.getElementById('trxNotes').value.trim());
    DB.log(Auth.currentUser().username,'إيداع بالخزنة', fmt(amount));
    Modal.close(); TreasuryPage.render(); toast('تم الإيداع بنجاح','success');
  },
  withdrawForm(){
    Modal.open('سحب / توريد من الخزنة', `
      <p class="text-sm text-gray-500 mb-3">رصيد الخزنة الحالي: <b class="text-green-600">${fmt(Treasury.balance())}</b></p>
      <div class="space-y-3">
        <div><label class="field-label">المبلغ</label><input id="trxAmount2" type="number" min="1" class="inp" value="0"></div>
        <div><label class="field-label">طريقة السحب</label><select id="trxMethod2" class="inp">${payMethodOptions()}</select></div>
        <div><label class="field-label">ملاحظات (مثال: توريد)</label><textarea id="trxNotes2" class="inp" placeholder="توريد"></textarea></div>
        <button class="btn btn-red w-full mt-2" onclick="TreasuryPage.saveWithdraw()">تأكيد السحب</button>
      </div>`);
  },
  saveWithdraw(){
    const amount = Number(document.getElementById('trxAmount2').value)||0;
    if(amount<=0){ toast('المبلغ غير صحيح','error'); return; }
    const note = document.getElementById('trxNotes2').value.trim() || 'توريد';
    if(!Treasury.withdraw(amount, document.getElementById('trxMethod2').value, note)) return;
    DB.log(Auth.currentUser().username,'سحب من الخزنة', fmt(amount)+' — '+note);
    Modal.close(); TreasuryPage.render(); toast('تم السحب بنجاح','success');
  }
};

/* =====================================================================
   11E. EXPENSES (المصاريف)
===================================================================== */
const Expenses = {
  fromDate: '', toDate: '', category: '',
  categories(){
    const set = new Set(DB.data.expenses.map(e=>e.category).filter(Boolean));
    return ['إيجار','كهرباء وماء','مرتبات','صيانة','مواصلات','ضيافة','إنترنت واتصالات','أخرى', ...set].filter((v,i,a)=>a.indexOf(v)===i);
  },
  filtered(){
    return DB.data.expenses.filter(e=>{
      if(Expenses.fromDate && e.date < Expenses.fromDate) return false;
      if(Expenses.toDate && e.date > Expenses.toDate) return false;
      if(Expenses.category && e.category !== Expenses.category) return false;
      return true;
    }).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
  },
  render(){
    const el = document.getElementById('sectionExpenses');
    const canAdd = Auth.can('expenses','add'), canDel = Auth.can('expenses','delete');
    const list = Expenses.filtered();
    const total = list.reduce((s,e)=>s+(Number(e.amount)||0),0);
    const totalAll = DB.data.expenses.reduce((s,e)=>s+(Number(e.amount)||0),0);
    // إجمالي مجمّع حسب البند لعرضه كتقرير سريع للفترة المختارة
    const byCategory = {};
    list.forEach(e=>{ byCategory[e.category||'أخرى'] = (byCategory[e.category||'أخرى']||0) + (Number(e.amount)||0); });
    const catRows = Object.entries(byCategory).sort((a,b)=>b[1]-a[1]);
    el.innerHTML = `
      <div class="grid md:grid-cols-3 gap-4 mb-4">
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">إجمالي المصاريف (كل الأوقات)</p><p class="text-xl font-bold text-red-600">${fmt(totalAll)}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">إجمالي المصاريف بالفترة المحددة</p><p class="text-xl font-bold text-red-600">${fmt(total)}</p></div>
        <div class="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700"><p class="text-xs text-gray-400">رصيد الخزنة الحالي</p><p class="text-xl font-bold text-green-600">${fmt(Treasury.balance())}</p></div>
      </div>

      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4 mb-5">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">سجل المصاريف (${list.length})</h3>
          ${canAdd?'<button class="btn btn-primary text-xs" onclick="Expenses.form()"><i class="fas fa-plus"></i> إضافة مصروف</button>':''}
        </div>
        <div class="flex flex-wrap gap-2 items-end mb-3 bg-gray-50 dark:bg-slate-700 p-3 rounded-lg">
          <div><label class="field-label">من تاريخ</label><input id="expFrom" type="date" class="inp" value="${Expenses.fromDate}"></div>
          <div><label class="field-label">إلى تاريخ</label><input id="expTo" type="date" class="inp" value="${Expenses.toDate}"></div>
          <div><label class="field-label">البند</label><select id="expCatFilter" class="inp"><option value="">كل البنود</option>${Expenses.categories().map(c=>`<option value="${esc(c)}" ${c===Expenses.category?'selected':''}>${esc(c)}</option>`).join('')}</select></div>
          <button class="btn btn-gray text-xs" onclick="Expenses.applyFilter()"><i class="fas fa-filter"></i> تطبيق</button>
          <button class="btn btn-gray text-xs" onclick="Expenses.clearFilter()">إلغاء</button>
          <button class="btn btn-green text-xs" onclick="Expenses.exportRange()"><i class="fas fa-file-csv"></i> تصدير الفترة المحددة</button>
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>التاريخ</th><th>البند</th><th>البيان</th><th>المبلغ</th><th>إجراءات</th></tr></thead>
          <tbody>${list.length? list.map(e=>`<tr>
            <td>${e.date}</td><td><span class="badge bg-amber-100 text-amber-700">${esc(e.category)}</span></td><td>${esc(e.note||'')}</td>
            <td class="font-bold text-red-600">${fmt(e.amount)}</td>
            <td>${canDel?`<button class="btn btn-red text-xs" onclick="Expenses.remove('${e.id}')"><i class="fas fa-trash"></i></button>`:''}</td>
          </tr>`).join('') : '<tr><td colspan="5" class="empty-state">لا توجد مصاريف بهذه الفترة</td></tr>'}</tbody>
        </table></div>
      </div>

      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <h3 class="font-bold mb-3">تقرير المصاريف حسب البند (للفترة المحددة)</h3>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>البند</th><th>الإجمالي</th><th>النسبة</th></tr></thead>
          <tbody>${catRows.length? catRows.map(([cat,amt])=>`<tr>
            <td>${esc(cat)}</td><td class="font-bold">${fmt(amt)}</td><td>${total>0?((amt/total)*100).toFixed(1):'0'}%</td>
          </tr>`).join('') : '<tr><td colspan="3" class="empty-state">لا توجد بيانات</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  applyFilter(){
    Expenses.fromDate = document.getElementById('expFrom').value;
    Expenses.toDate = document.getElementById('expTo').value;
    Expenses.category = document.getElementById('expCatFilter').value;
    Expenses.render();
  },
  clearFilter(){
    Expenses.fromDate=''; Expenses.toDate=''; Expenses.category='';
    Expenses.render();
  },
  form(){
    Modal.open('إضافة مصروف جديد', `
      <div class="space-y-3">
        <div><label class="field-label">التاريخ</label><input id="expDate" type="date" class="inp" value="${todayStr()}"></div>
        <div><label class="field-label">البند</label><input id="expCategory" class="inp" list="expCatList" placeholder="مثال: إيجار، كهرباء، مرتبات..."><datalist id="expCatList">${Expenses.categories().map(c=>`<option value="${esc(c)}">`).join('')}</datalist></div>
        <div><label class="field-label">البيان</label><textarea id="expNote" class="inp" placeholder="تفاصيل المصروف"></textarea></div>
        <div><label class="field-label">المبلغ</label><input id="expAmount" type="number" min="1" class="inp" value="0"></div>
        <div><label class="field-label">طريقة الدفع</label><select id="expMethod" class="inp">${payMethodOptions()}</select></div>
        <p class="text-xs text-gray-400">هيتم خصم المبلغ من الخزنة تلقائياً فور الحفظ.</p>
        <button class="btn btn-primary w-full mt-2" onclick="Expenses.save()">حفظ وخصم من الخزنة</button>
      </div>`);
  },
  save(){
    const category = document.getElementById('expCategory').value.trim();
    const amount = Number(document.getElementById('expAmount').value)||0;
    const date = document.getElementById('expDate').value||todayStr();
    const note = document.getElementById('expNote').value.trim();
    const method = document.getElementById('expMethod').value;
    if(!category){ toast('البند مطلوب','error'); return; }
    if(amount<=0){ toast('المبلغ غير صحيح','error'); return; }
    if(!Treasury.withdraw(amount, method, 'مصروف: '+category+(note?(' — '+note):''))) return;
    DB.data.expenses.push({id:uid(), date, category, note, amount, method});
    DB.log(Auth.currentUser().username,'مصروف جديد', category+' — '+fmt(amount));
    DB.save(); Modal.close(); Expenses.render(); toast('تم تسجيل المصروف وخصمه من الخزنة','success');
  },
  remove(id){
    confirmAction('حذف هذا المصروف؟ (لن يتم إرجاع المبلغ للخزنة تلقائياً)', ()=>{
      DB.data.expenses = DB.data.expenses.filter(e=>e.id!==id);
      DB.log(Auth.currentUser().username,'حذف مصروف', id);
      DB.save(); Expenses.render(); toast('تم الحذف','success');
    });
  },
  exportRange(){
    const list = Expenses.filtered();
    if(!list.length){ toast('لا توجد بيانات للتصدير في هذه الفترة','error'); return; }
    exportCSV('المصاريف', ['التاريخ','البند','البيان','المبلغ','طريقة الدفع'],
      list.map(e=>[e.date, e.category, e.note||'', e.amount, e.method||'']));
  }
};
const Swap = {
  render(){
    const el = document.getElementById('sectionSwap');
    const d = DB.data;
    const canAdd = Auth.can('swap','add'), canEdit = Auth.can('swap','edit'), canDel = Auth.can('swap','delete');
    const list = activeList(d.swaps);
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">تبديل البضاعة (${list.length})</h3>
          ${canAdd?'<button class="btn btn-primary text-xs" onclick="Swap.form()"><i class="fas fa-plus"></i> إضافة</button>':''}
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>المكنة</th><th>القطعة</th><th>العدد</th><th>التاريخ</th><th>تاريخ الاستلام</th><th>المستلم</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
          <tbody>${list.length? list.map(s=>{
            const remaining = (Number(s.count)||0)-(Number(s.received)||0);
            const status = remaining<=0?'مكتمل':'معلق';
            return `<tr>
              <td>${esc(s.motorcycleName)}</td><td>${esc(s.partName)}</td><td>${s.count}</td><td>${s.date}</td><td>${s.receiveDate||'—'}</td>
              <td>${s.received||0}</td><td>${remaining}</td><td><span class="badge ${remaining<=0?'bg-green-100 text-green-700':'bg-amber-100 text-amber-700'}">${status}</span></td>
              <td class="flex gap-1">
                ${(canEdit && remaining>0)?`<button class="btn btn-gray text-xs" onclick="Swap.receive('${s.id}')">استلام</button>`:''}
                ${canDel?`<button class="btn btn-red text-xs" onclick="Swap.remove('${s.id}')"><i class="fas fa-trash"></i></button>`:''}
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="9" class="empty-state">لا توجد عمليات تبديل</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  form(){
    Modal.open('عملية تبديل بضاعة', `
      <div class="space-y-3">
        <div><label class="field-label">اسم المكنة</label><input id="swMoto" class="inp" list="motoListSwap"><datalist id="motoListSwap">${activeList(DB.data.motorcycleNames).map(m=>`<option value="${esc(m.name)}">`).join('')}</datalist></div>
        <div><label class="field-label">اسم القطعة</label><input id="swPart" class="inp"></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">العدد</label><input id="swCount" type="number" min="1" class="inp" value="1"></div>
          <div><label class="field-label">التاريخ</label><input id="swDate" type="date" class="inp" value="${todayStr()}"></div>
        </div>
        <div><label class="field-label">ملاحظات</label><textarea id="swNotes" class="inp"></textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Swap.save()">حفظ</button>
      </div>`);
  },
  save(){
    const motorcycleName = document.getElementById('swMoto').value.trim();
    if(!motorcycleName){ toast('اسم المكنة مطلوب','error'); return; }
    DB.data.swaps.push({id:uid(), motorcycleName, partName:document.getElementById('swPart').value.trim(), count:Number(document.getElementById('swCount').value)||1, date:document.getElementById('swDate').value||todayStr(), received:0, receiveDate:'', notes:document.getElementById('swNotes').value.trim(), deleted:false});
    DB.log(Auth.currentUser().username,'تبديل بضاعة',motorcycleName);
    DB.save(); Modal.close(); Swap.render(); toast('تم الحفظ','success');
  },
  receive(id){
    const s = DB.data.swaps.find(x=>x.id===id);
    const pending = s.count - s.received;
    Modal.open('استلام قطعة', `
      <p class="text-sm text-gray-500 mb-3">المتبقي: <b>${pending}</b></p>
      <div><label class="field-label">العدد المستلم الآن</label><input id="swRecQty" type="number" min="1" max="${pending}" class="inp" value="${pending}"></div>
      <button class="btn btn-primary w-full mt-3" onclick="Swap.saveReceive('${id}')">تأكيد</button>`);
  },
  saveReceive(id){
    const s = DB.data.swaps.find(x=>x.id===id);
    const qty = Number(document.getElementById('swRecQty').value)||0;
    if(qty<=0 || qty>(s.count-s.received)){ toast('عدد غير صحيح','error'); return; }
    s.received += qty; s.receiveDate = todayStr();
    DB.save(); Modal.close(); Swap.render(); toast('تم تحديث الاستلام','success');
  },
  remove(id){
    confirmAction('حذف عملية التبديل؟', ()=>{
      const s = DB.data.swaps.find(x=>x.id===id); s.deleted = true;
      DB.save(); Swap.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   13. SHORTAGES (النواقص)
===================================================================== */
const Shortages = {
  render(){
    const el = document.getElementById('sectionShortages');
    const d = DB.data;
    const canAdd = Auth.can('shortages','add'), canEdit = Auth.can('shortages','edit'), canDel = Auth.can('shortages','delete');
    const list = activeList(d.shortages);
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">النواقص (${list.length})</h3>
          ${canAdd?'<button class="btn btn-primary text-xs" onclick="Shortages.form()"><i class="fas fa-plus"></i> إضافة</button>':''}
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>رقم البيان</th><th>المكنة</th><th>القطعة</th><th>العدد</th><th>المورد</th><th>التاريخ</th><th>المستلم</th><th>المتبقي</th><th>الحالة</th><th>إجراءات</th></tr></thead>
          <tbody>${list.length? list.map(s=>{
            const remaining = (Number(s.count)||0)-(Number(s.received)||0);
            const status = remaining<=0?'مكتمل':'معلق';
            return `<tr>
              <td>${s.docNo}</td><td>${esc(s.motorcycleName)}</td><td>${esc(s.partName)}</td><td>${s.count}</td>
              <td>${esc(s.supplierName)}</td><td>${s.date}</td><td>${s.received||0}</td><td>${remaining}</td>
              <td><span class="badge ${remaining<=0?'bg-green-100 text-green-700':'bg-amber-100 text-amber-700'}">${status}</span></td>
              <td class="flex gap-1">
                ${(canEdit && remaining>0)?`<button class="btn btn-gray text-xs" onclick="Shortages.receive('${s.id}')">استلام</button>`:''}
                ${canDel?`<button class="btn btn-red text-xs" onclick="Shortages.remove('${s.id}')"><i class="fas fa-trash"></i></button>`:''}
              </td>
            </tr>`;
          }).join('') : '<tr><td colspan="10" class="empty-state">لا توجد نواقص</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  form(){
    DB.data.seq.shortage = (DB.data.seq.shortage||0)+1;
    Modal.open('تسجيل نقص جديد', `
      <div class="space-y-3">
        <p class="text-xs text-gray-400">رقم البيان: <b>${DB.data.seq.shortage}</b></p>
        <div><label class="field-label">اسم المكنة</label><input id="shMoto" class="inp" list="motoListSh"><datalist id="motoListSh">${activeList(DB.data.motorcycleNames).map(m=>`<option value="${esc(m.name)}">`).join('')}</datalist></div>
        <div><label class="field-label">اسم القطعة</label><input id="shPart" class="inp"></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="field-label">العدد</label><input id="shCount" type="number" min="1" class="inp" value="1"></div>
          <div><label class="field-label">التاريخ</label><input id="shDate" type="date" class="inp" value="${todayStr()}"></div>
        </div>
        <div><label class="field-label">المورد</label><select id="shSupplier" class="inp">${supplierOptions()}</select></div>
        <div><label class="field-label">ملاحظات</label><textarea id="shNotes" class="inp"></textarea></div>
        <button class="btn btn-primary w-full mt-2" onclick="Shortages.save(${DB.data.seq.shortage})">حفظ</button>
      </div>`);
  },
  save(docNo){
    const motorcycleName = document.getElementById('shMoto').value.trim();
    if(!motorcycleName){ toast('اسم المكنة مطلوب','error'); return; }
    const supplierId = document.getElementById('shSupplier').value;
    DB.data.shortages.push({id:uid(), docNo, motorcycleName, partName:document.getElementById('shPart').value.trim(),
      count:Number(document.getElementById('shCount').value)||1, supplierId, supplierName:findName(DB.data.suppliers,supplierId),
      date:document.getElementById('shDate').value||todayStr(), received:0, receiveDate:'', notes:document.getElementById('shNotes').value.trim(), deleted:false});
    DB.log(Auth.currentUser().username,'تسجيل نقص',motorcycleName);
    DB.save(); Modal.close(); Shortages.render(); toast('تم الحفظ','success');
  },
  receive(id){
    const s = DB.data.shortages.find(x=>x.id===id);
    const pending = s.count - s.received;
    Modal.open('استلام نقص', `
      <p class="text-sm text-gray-500 mb-3">المتبقي: <b>${pending}</b></p>
      <div><label class="field-label">العدد المستلم الآن</label><input id="shRecQty" type="number" min="1" max="${pending}" class="inp" value="${pending}"></div>
      <button class="btn btn-primary w-full mt-3" onclick="Shortages.saveReceive('${id}')">تأكيد</button>`);
  },
  saveReceive(id){
    const s = DB.data.shortages.find(x=>x.id===id);
    const qty = Number(document.getElementById('shRecQty').value)||0;
    if(qty<=0 || qty>(s.count-s.received)){ toast('عدد غير صحيح','error'); return; }
    s.received += qty; s.receiveDate = todayStr();
    DB.save(); Modal.close(); Shortages.render(); toast('تم تحديث الاستلام','success');
  },
  remove(id){
    confirmAction('حذف هذا النقص؟', ()=>{
      const s = DB.data.shortages.find(x=>x.id===id); s.deleted = true;
      DB.save(); Shortages.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   14. MISSING / RECEIVED CONTRACTS
===================================================================== */
const MissingContracts = {
  render(){
    const el = document.getElementById('sectionMissingContracts');
    const d = DB.data;
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">العقود المفقودة (${d.missingContracts.length})</h3>
          <input id="mcSearch" oninput="MissingContracts.filter()" placeholder="بحث برقم الماتور" class="inp text-xs w-56">
        </div>
        <div class="overflow-x-auto"><table class="tbl" id="mcTable">
          <thead><tr><th>التاريخ</th><th>اسم العميل</th><th>الهاتف</th><th>الموتوسيكل</th><th>رقم الماتور</th><th>ملاحظات</th></tr></thead>
          <tbody>${MissingContracts.rows(d.missingContracts)}</tbody>
        </table></div>
      </div>`;
  },
  rows(list){
    if(!list.length) return `<tr><td colspan="6" class="empty-state">لا توجد عقود مفقودة</td></tr>`;
    return list.map(m=>`<tr><td>${m.date}</td><td>${esc(m.customerName)}</td><td>${esc(m.phone)}</td><td>${esc(m.motorcycleName)}</td><td class="font-bold">${esc(m.engineNo)}</td><td>${esc(m.notes||'')}</td></tr>`).join('');
  },
  filter(){
    const q = document.getElementById('mcSearch').value.trim().toLowerCase();
    const list = DB.data.missingContracts.filter(m=>!q||m.engineNo.toLowerCase().includes(q));
    document.querySelector('#mcTable tbody').innerHTML = MissingContracts.rows(list);
  }
};

const ReceivedContracts = {
  render(){
    const el = document.getElementById('sectionReceivedContracts');
    const d = DB.data;
    const canAdd = Auth.can('receivedContracts','add');
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3 flex-wrap gap-2">
          <h3 class="font-bold">العقود المستلمة (${d.receivedContracts.length})</h3>
          ${canAdd?`<div class="flex gap-2"><input id="rcEngine" placeholder="رقم الماتور" class="inp text-xs w-48"><button class="btn btn-primary text-xs" onclick="ReceivedContracts.receive()"><i class="fas fa-check"></i> استلام العقد</button></div>`:''}
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>تاريخ البيع</th><th>تاريخ الاستلام</th><th>اسم العميل</th><th>الهاتف</th><th>الموتوسيكل</th><th>رقم الماتور</th></tr></thead>
          <tbody>${d.receivedContracts.length? d.receivedContracts.map(r=>`<tr><td>${r.date}</td><td>${r.receivedDate}</td><td>${esc(r.customerName)}</td><td>${esc(r.phone)}</td><td>${esc(r.motorcycleName)}</td><td class="font-bold">${esc(r.engineNo)}</td></tr>`).join('') : '<tr><td colspan="6" class="empty-state">لا توجد عقود مستلمة</td></tr>'}</tbody>
        </table></div>
      </div>`;
  },
  receive(){
    const engineNo = document.getElementById('rcEngine').value.trim();
    if(!engineNo){ toast('أدخل رقم الماتور','error'); return; }
    const idx = DB.data.missingContracts.findIndex(m=>m.engineNo===engineNo);
    if(idx===-1){ toast('لا يوجد عقد مفقود بهذا الرقم','error'); return; }
    const rec = DB.data.missingContracts[idx];
    rec.receivedDate = todayStr();
    DB.data.receivedContracts.push(rec);
    DB.data.missingContracts.splice(idx,1);
    DB.log(Auth.currentUser().username,'استلام عقد','استلام عقد '+engineNo);
    DB.save(); ReceivedContracts.render(); MissingContracts.render(); toast('تم نقل العقد إلى المستلمة','success');
  }
};

/* =====================================================================
   15. DAILY LOG (اليومية)
===================================================================== */
const Daily = {
  render(){
    const el = document.getElementById('sectionDaily');
    const today = todayStr();
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4 mb-4">
        <div class="flex items-center gap-3 flex-wrap">
          <label class="field-label mb-0">فلترة بالتاريخ:</label>
          <input id="dailyDate" type="date" class="inp w-48" value="${today}" onchange="Daily.filter()">
          <button class="btn btn-gray text-xs" onclick="document.getElementById('dailyDate').value='';Daily.filter()">إظهار الكل</button>
        </div>
      </div>
      <div id="dailySummary" class="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4"></div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="overflow-x-auto"><table class="tbl" id="dailyTable">
          <thead><tr><th>التاريخ</th><th>الوقت</th><th>الموظف</th><th>نوع العملية</th><th>التفاصيل</th></tr></thead>
          <tbody id="dailyTbody"></tbody>
        </table></div>
      </div>`;
    Daily.filter();
  },
  filter(){
    const date = document.getElementById('dailyDate').value;
    const list = DB.data.dailyLog.filter(l=> !date || l.date===date).slice().reverse();
    document.getElementById('dailyTbody').innerHTML = list.length? list.map(l=>`<tr><td>${l.date}</td><td>${l.time}</td><td>${esc(l.user)}</td><td><span class="badge bg-slate-100 text-slate-700">${esc(l.action)}</span></td><td>${esc(l.details||'')}</td></tr>`).join('') : `<tr><td colspan="5" class="empty-state">لا توجد عمليات</td></tr>`;

    const count = kw => list.filter(l=>l.action.includes(kw)).length;
    const byUser = {};
    list.forEach(l=>{ byUser[l.user] = (byUser[l.user]||0)+1; });
    const cards = [
      {label:'دخول للمخزن', value: count('إضافة للمخزن')},
      {label:'خروج للتاجر', value: count('خروج للتاجر')},
      {label:'دخول للمعرض', value: count('تحويل للمعرض')},
      {label:'مبيعات جديد', value: count('بيع جديد')},
      {label:'مبيعات مستعمل', value: count('بيع مستعمل')},
      {label:'مشتريات مستعمل', value: count('شراء مستعمل')},
      {label:'تبديل بضاعة', value: count('تبديل بضاعة')},
      {label:'استلام عقود', value: count('استلام عقد')},
    ];
    document.getElementById('dailySummary').innerHTML = cards.map(c=>`
      <div class="bg-white dark:bg-slate-800 p-3 rounded-xl shadow-sm border border-gray-100 dark:border-slate-700 text-center">
        <p class="text-xs text-gray-400">${c.label}</p><p class="font-bold text-lg">${c.value}</p>
      </div>`).join('') + `
      <div class="col-span-2 md:col-span-4 bg-white dark:bg-slate-800 p-3 rounded-xl shadow-sm border border-gray-100 dark:border-slate-700">
        <p class="text-xs text-gray-400 mb-1">عدد العمليات لكل موظف</p>
        <div class="flex flex-wrap gap-2">${Object.entries(byUser).map(([u,c])=>`<span class="badge bg-indigo-100 text-indigo-700">${esc(u)}: ${c}</span>`).join('') || '<span class="text-gray-400 text-sm">لا توجد بيانات</span>'}</div>
      </div>`;
  }
};

/* =====================================================================
   16. USERS & PERMISSIONS
===================================================================== */
const UsersPage = {
  render(){
    const el = document.getElementById('sectionUsers');
    const d = DB.data;
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="flex justify-between items-center mb-3">
          <h3 class="font-bold">المستخدمون (${d.users.length})</h3>
          <button class="btn btn-primary text-xs" onclick="UsersPage.form()"><i class="fas fa-plus"></i> مستخدم جديد</button>
        </div>
        <div class="overflow-x-auto"><table class="tbl">
          <thead><tr><th>اسم المستخدم</th><th>النوع</th><th>الحالة</th><th>الصلاحيات</th><th>إجراءات</th></tr></thead>
          <tbody>${d.users.map(u=>`<tr>
            <td class="font-bold">${esc(u.username)}</td>
            <td>${u.isAdmin?'<span class="badge bg-indigo-100 text-indigo-700">Admin</span>':'<span class="badge bg-gray-100 text-gray-700">مستخدم</span>'}</td>
            <td>${u.active!==false?'<span class="badge bg-green-100 text-green-700">مفعل</span>':'<span class="badge bg-red-100 text-red-700">موقوف</span>'}</td>
            <td class="text-xs text-gray-500">${u.isAdmin?'كل الصفحات':PAGES.filter(p=>u.permissions&&u.permissions[p.id]&&u.permissions[p.id].view).map(p=>p.label).join('، ')||'—'}</td>
            <td class="flex gap-1">
              ${!u.isAdmin?`<button class="btn btn-gray text-xs" onclick="UsersPage.form('${u.id}')"><i class="fas fa-pen"></i></button>
              <button class="btn btn-red text-xs" onclick="UsersPage.remove('${u.id}')"><i class="fas fa-trash"></i></button>`:''}
            </td>
          </tr>`).join('')}</tbody>
        </table></div>
      </div>`;
  },
  form(id){
    const u = id ? DB.data.users.find(x=>x.id===id) : null;
    const perms = (u && u.permissions) || {};
    Modal.open(u?'تعديل مستخدم':'مستخدم جديد', `
      <div class="grid grid-cols-2 gap-3 mb-3">
        <div><label class="field-label">اسم المستخدم</label><input id="usName" class="inp" value="${u?esc(u.username):''}" ${u?'disabled':''}></div>
        <div><label class="field-label">كلمة المرور</label><input id="usPass" type="text" class="inp" value="${u?esc(u.password):''}"></div>
      </div>
      <label class="field-label mb-2">الصلاحيات حسب الصفحة</label>
      <div class="max-h-72 overflow-y-auto border border-gray-100 dark:border-slate-700 rounded-lg">
        <table class="tbl"><thead><tr><th>الصفحة</th><th>عرض</th><th>إضافة</th><th>تعديل</th><th>حذف</th></tr></thead>
        <tbody>${PAGES.map(p=>{
          const pp = perms[p.id]||{};
          return `<tr>
            <td>${p.label}</td>
            <td><input type="checkbox" class="permCk" data-page="${p.id}" data-act="view" ${pp.view?'checked':''}></td>
            <td><input type="checkbox" class="permCk" data-page="${p.id}" data-act="add" ${pp.add?'checked':''}></td>
            <td><input type="checkbox" class="permCk" data-page="${p.id}" data-act="edit" ${pp.edit?'checked':''}></td>
            <td><input type="checkbox" class="permCk" data-page="${p.id}" data-act="delete" ${pp.delete?'checked':''}></td>
          </tr>`;
        }).join('')}</tbody></table>
      </div>
      <button class="btn btn-primary w-full mt-3" onclick="UsersPage.save('${id||''}')">${u?'حفظ':'إنشاء المستخدم'}</button>`, true);
  },
  save(id){
    const username = document.getElementById('usName').value.trim();
    const password = document.getElementById('usPass').value.trim();
    if(!username || !password){ toast('اسم المستخدم وكلمة المرور مطلوبان','error'); return; }
    if(!id && DB.data.users.some(u=>u.username===username)){ toast('اسم المستخدم موجود بالفعل','error'); return; }
    const permissions = {};
    document.querySelectorAll('.permCk').forEach(ck=>{
      const page = ck.dataset.page, act = ck.dataset.act;
      permissions[page] = permissions[page] || {view:false,add:false,edit:false,delete:false};
      permissions[page][act] = ck.checked;
    });
    if(id){
      const u = DB.data.users.find(x=>x.id===id);
      u.password = password; u.permissions = permissions;
      DB.log(Auth.currentUser().username,'تعديل مستخدم','تعديل صلاحيات '+u.username);
    } else {
      DB.data.users.push({id:uid(), username, password, isAdmin:false, active:true, permissions});
      DB.log(Auth.currentUser().username,'إضافة مستخدم','إنشاء مستخدم '+username);
    }
    DB.save(); Modal.close(); UsersPage.render(); toast('تم الحفظ بنجاح','success');
  },
  remove(id){
    confirmAction('حذف هذا المستخدم؟', ()=>{
      DB.data.users = DB.data.users.filter(u=>u.id!==id);
      DB.save(); UsersPage.render(); toast('تم الحذف','success');
    });
  }
};

/* =====================================================================
   17. REPORTS
===================================================================== */
const Reports = {
  render(){
    const el = document.getElementById('sectionReports');
    el.innerHTML = `
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4 mb-4">
        <h3 class="font-bold mb-3">تقرير المبيعات (قابل للفلترة والطباعة والتصدير)</h3>
        <div class="grid md:grid-cols-5 gap-3 mb-3">
          <div><label class="field-label">من تاريخ</label><input id="repFrom" type="date" class="inp"></div>
          <div><label class="field-label">إلى تاريخ</label><input id="repTo" type="date" class="inp"></div>
          <div><label class="field-label">الشركة</label><select id="repCompany" class="inp"><option value="">الكل</option>${activeList(DB.data.companies).map(c=>`<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select></div>
          <div><label class="field-label">اسم الموتوسيكل</label><select id="repMoto" class="inp"><option value="">الكل</option>${activeList(DB.data.motorcycleNames).map(m=>`<option value="${esc(m.name)}">${esc(m.name)}</option>`).join('')}</select></div>
          <div><label class="field-label">العميل</label><input id="repCustomer" class="inp" placeholder="اسم العميل"></div>
        </div>
        <div class="flex gap-2 flex-wrap">
          <button class="btn btn-primary text-xs" onclick="Reports.run()"><i class="fas fa-filter"></i> تطبيق الفلتر</button>
          <button class="btn btn-gray text-xs" onclick="Reports.print()"><i class="fas fa-print"></i> طباعة / PDF</button>
          <button class="btn btn-gray text-xs" onclick="Reports.exportCsv()"><i class="fas fa-file-csv"></i> تصدير Excel</button>
        </div>
      </div>
      <div class="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-gray-100 dark:border-slate-700 p-4">
        <div class="overflow-x-auto"><table class="tbl" id="repTable">
          <thead><tr><th>التاريخ</th><th>العميل</th><th>المكنة</th><th>النوع</th><th>رقم الماتور</th><th>سعر البيع</th></tr></thead>
          <tbody></tbody>
        </table></div>
      </div>`;
    Reports.run();
  },
  filtered(){
    const from = document.getElementById('repFrom').value;
    const to = document.getElementById('repTo').value;
    const company = document.getElementById('repCompany').value;
    const moto = document.getElementById('repMoto').value;
    const customer = document.getElementById('repCustomer').value.trim().toLowerCase();
    return DB.data.customers.filter(c=>{
      if(from && c.date<from) return false;
      if(to && c.date>to) return false;
      if(moto && c.motorcycleName!==moto) return false;
      if(customer && !c.name.toLowerCase().includes(customer)) return false;
      if(company){
        const comp = c.company || (DB.data.units.find(u=>u.engineNo===c.engineNo)||{}).company;
        if(comp!==company) return false;
      }
      return true;
    });
  },
  run(){
    const list = Reports.filtered();
    document.querySelector('#repTable tbody').innerHTML = list.length ? list.map(c=>`<tr><td>${c.date}</td><td>${esc(c.name)}</td><td>${esc(c.motorcycleName)}</td><td>${esc(c.type)}</td><td>${esc(c.engineNo)}</td><td>${fmt(c.salePrice)}</td></tr>`).join('') : `<tr><td colspan="6" class="empty-state">لا توجد نتائج مطابقة</td></tr>`;
  },
  print(){
    const list = Reports.filtered();
    const rows = list.map(c=>`<tr><td>${c.date}</td><td>${esc(c.name)}</td><td>${esc(c.motorcycleName)}</td><td>${esc(c.type)}</td><td>${esc(c.engineNo)}</td><td>${fmt(c.salePrice)}</td></tr>`).join('');
    printSection('تقرير المبيعات', `<table border="1" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:13px"><thead><tr><th>التاريخ</th><th>العميل</th><th>المكنة</th><th>النوع</th><th>رقم الماتور</th><th>سعر البيع</th></tr></thead><tbody>${rows}</tbody></table>`);
  },
  exportCsv(){
    const list = Reports.filtered();
    exportCSV('تقرير_المبيعات', ['التاريخ','العميل','المكنة','النوع','رقم الماتور','سعر البيع'], list.map(c=>[c.date,c.name,c.motorcycleName,c.type,c.engineNo,c.salePrice]));
  }
};

/* =====================================================================
   18. GLOBAL SEARCH (بحث سريع برقم الماتور)
===================================================================== */
function setupGlobalSearch(){
  const input = document.getElementById('globalSearch');
  const box = document.getElementById('globalSearchResults');
  input.addEventListener('input', ()=>{
    const q = input.value.trim().toLowerCase();
    if(!q){ box.classList.add('hidden'); return; }
    const legacyResults = DB.data.units.filter(u=>!u.deleted && u.engineNo && u.engineNo.toLowerCase().includes(q))
      .map(u=>({engineNo:u.engineNo, motorcycleName:u.motorcycleName, chassisNo:u.chassisNo, statusLabel:({warehouse:'بالمخزن', showroom:'بالمعرض', sold:'مباع', dealer:'خرج للتاجر'})[u.status]||u.status}));
    const soldResults = DB.data.customers.filter(c=>c.engineNo && c.engineNo.toLowerCase().includes(q))
      .map(c=>({engineNo:c.engineNo, motorcycleName:c.motorcycleName, chassisNo:c.chassisNo, statusLabel:'مباع (جديد) — '+c.name}));
    const usedResults = DB.data.usedRecords.filter(r=>r.engineNo && r.engineNo.toLowerCase().includes(q))
      .map(r=>({engineNo:r.engineNo, motorcycleName:r.motorcycleName, chassisNo:r.chassisNo, statusLabel: r.op==='buy' ? (r.inStock?'مستعمل — بالمخزون':'مستعمل — تم بيعها') : ('مستعمل — مباع لـ '+r.customerName)}));
    const results = [...soldResults, ...usedResults, ...legacyResults].slice(0,8);
    if(!results.length){ box.innerHTML = '<div class="p-3 text-sm text-gray-400">لا توجد نتائج</div>'; box.classList.remove('hidden'); return; }
    box.innerHTML = results.map(u=>`
      <div class="p-2.5 border-b border-gray-100 dark:border-slate-700 text-sm flex justify-between items-center">
        <div><b>${esc(u.engineNo)}</b><div class="text-xs text-gray-400">${esc(u.motorcycleName)} · ${esc(u.chassisNo)}</div></div>
        <span class="badge bg-indigo-100 text-indigo-700">${esc(u.statusLabel)}</span>
      </div>`).join('');
    box.classList.remove('hidden');
  });
  document.addEventListener('click', e=>{ if(!box.contains(e.target) && e.target!==input) box.classList.add('hidden'); });
}

/* =====================================================================
   19. APP INIT & EVENT BINDING
===================================================================== */
function enterApp(){
  document.getElementById('loginScreen').classList.add('hidden');
  document.getElementById('appMain').classList.remove('hidden');
  const user = Auth.currentUser();
  document.getElementById('userDisplay').textContent = user.username;
  document.getElementById('userAvatar').textContent = user.username.charAt(0).toUpperCase();
  buildSidebar();
  document.querySelector('#sidebarNav a')?.classList.add('bg-indigo-50','dark:bg-slate-700','font-semibold');
  Router.navigate('dashboard');
}

function initApp(){
  document.getElementById('loginForm').addEventListener('submit', async e=>{
    e.preventDefault();
    const user = document.getElementById('loginUser').value.trim();
    const pass = document.getElementById('loginPass').value;
    const submitBtn = e.target.querySelector('button[type=submit]');
    if(submitBtn) submitBtn.disabled = true;
    try{
      const ok = await Auth.login(user, pass);
      if(ok){
        document.getElementById('loginError').classList.add('hidden');
        enterApp();
        toast('مرحباً بك في نظام الرحال', 'success');
      } else {
        document.getElementById('loginError').classList.remove('hidden');
      }
    } catch(err){
      document.getElementById('loginError').textContent = 'تعذر الاتصال بالسيرفر. تأكد أن الباك إند يعمل.';
      document.getElementById('loginError').classList.remove('hidden');
    } finally {
      if(submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById('logoutBtn').addEventListener('click', async ()=>{
    await Auth.logout();
    document.getElementById('appMain').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');
    toast('تم تسجيل الخروج', 'info');
  });

  document.getElementById('themeToggle').addEventListener('click', ()=>{
    document.documentElement.classList.toggle('dark');
    localStorage.setItem('alrahal_theme', document.documentElement.classList.contains('dark')?'dark':'light');
  });
  if(localStorage.getItem('alrahal_theme')==='dark') document.documentElement.classList.add('dark');

  document.getElementById('openSidebarBtn').addEventListener('click', ()=>{
    document.getElementById('sidebar').classList.remove('sidebar-closed');
    document.getElementById('sidebarOverlay').classList.remove('hidden');
  });
  document.getElementById('closeSidebarBtn').addEventListener('click', ()=>{
    document.getElementById('sidebar').classList.add('sidebar-closed');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  });
  document.getElementById('sidebarOverlay').addEventListener('click', ()=>{
    document.getElementById('sidebar').classList.add('sidebar-closed');
    document.getElementById('sidebarOverlay').classList.add('hidden');
  });
  if(window.innerWidth < 768) document.getElementById('sidebar').classList.add('sidebar-closed');

  setupGlobalSearch();

  if(Auth.isLoggedIn()){
    // عنده جلسة محفوظة محليًا — نتأكد أنها لسه صالحة على السيرفر ونجيب البيانات
    DB.init().then(()=>{
      document.getElementById('splash').remove();
      enterApp();
    }).catch(()=>{
      localStorage.removeItem(SESSION_KEY);
      document.getElementById('splash').remove();
      document.getElementById('loginScreen').classList.remove('hidden');
    });
  } else {
    document.getElementById('splash').remove();
    document.getElementById('loginScreen').classList.remove('hidden');
  }
}

document.addEventListener('DOMContentLoaded', initApp);
