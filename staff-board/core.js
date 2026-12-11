// TGP Staff Board - shared logic for the PC app and the phone page.
(function (G) {
  'use strict';
  const C = {};
  C.TAGS = {
    fridge: { name: 'Fridge', bg: '#4CC9F0', fg: '#0C1230' },
    delivery: { name: 'Delivery', bg: '#B48CFF', fg: '#0C1230' },
    cash: { name: 'Cash', bg: '#C4F135', fg: '#0C1230' },
    stock: { name: 'Stock', bg: '#FFB84D', fg: '#0C1230' },
    clean: { name: 'Cleaning', bg: '#7BE0C3', fg: '#0C1230' },
    other: { name: 'Other', bg: '#3D4A85', fg: '#F2F5FF' }
  };
  C.COLORS = ['#3D7BFF', '#C4F135', '#FF5C8A', '#B48CFF', '#4CC9F0', '#FFB84D', '#7BE0C3', '#FF8A5C', '#F2F5FF', '#9FB4FF'];
  C.DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  C.MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  C.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  C.uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = n => (n < 10 ? '0' : '') + n;
  C.ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  C.parse = s => { const p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  C.today = () => C.ymd(new Date());
  C.addDays = (s, n) => { const d = C.parse(s); d.setDate(d.getDate() + n); return C.ymd(d); };
  C.monday = s => { const d = C.parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return C.ymd(d); };
  C.weekDates = mon => [0, 1, 2, 3, 4, 5, 6].map(i => C.addDays(mon, i));
  C.dow = s => C.parse(s).getDay();
  C.nice = s => { const d = C.parse(s); return C.DAYS[d.getDay()] + ', ' + C.MONTHS[d.getMonth()] + ' ' + d.getDate(); };
  C.short = s => { const d = C.parse(s); return C.MONTHS[d.getMonth()] + ' ' + d.getDate(); };
  C.weekLabel = mon => { const e = C.addDays(mon, 6), a = C.parse(mon), b = C.parse(e); return C.MONTHS[a.getMonth()] + ' ' + a.getDate() + ' – ' + (a.getMonth() === b.getMonth() ? '' : C.MONTHS[b.getMonth()] + ' ') + b.getDate() + ', ' + b.getFullYear(); };
  C.validDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
  C.validTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  C.mins = t => C.validTime(t) ? (+t.slice(0, 2)) * 60 + (+t.slice(3)) : null;
  C.t12 = t => { if (!C.validTime(t)) return ''; let h = +t.slice(0, 2); const m = t.slice(3), ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; return h + (m === '00' ? '' : ':' + m) + ' ' + ap; };
  C.t12s = t => C.t12(t).replace(' AM', 'a').replace(' PM', 'p');
  C.range = (s, e) => { const a = C.t12(s), b = C.t12(e); return (a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a) + ' – ' + b; };
  C.clock = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; return C.t12(pad(d.getHours()) + ':' + pad(d.getMinutes())); };
  C.nowHM = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };

  C.newBoard = function () {
    return {
      v: 1, opsUpto: 0, created: new Date().toISOString(),
      staff: [],
      shiftTypes: [
        { id: 'am', name: 'Morning', s: '07:00', e: '15:00', color: '#3D7BFF' },
        { id: 'mid', name: 'Mid', s: '10:00', e: '18:00', color: '#4CC9F0' },
        { id: 'pm', name: 'Closing', s: '13:00', e: '21:00', color: '#B48CFF' }
      ],
      sched: {}, pub: {},
      duties: [
        { id: 'd1', title: 'Open store, count cash float', tag: 'cash', due: '07:00', who: 'shift:am', rep: { k: 'daily' }, from: C.today(), on: true },
        { id: 'd2', title: 'Fridge temperature check (morning)', tag: 'fridge', due: '07:15', who: 'shift:am', rep: { k: 'daily' }, from: C.today(), on: true, temp: true },
        { id: 'd3', title: 'Wipe counters and shelves', tag: 'clean', due: '12:00', who: 'any', rep: { k: 'daily' }, from: C.today(), on: true },
        { id: 'd4', title: 'Fridge temperature check (evening)', tag: 'fridge', due: '17:00', who: 'shift:pm', rep: { k: 'daily' }, from: C.today(), on: true, temp: true },
        { id: 'd5', title: 'Close, cash count, log sales', tag: 'cash', due: '21:00', who: 'shift:pm', rep: { k: 'daily' }, from: C.today(), on: true },
        { id: 'd6', title: 'Near-expiry shelf check', tag: 'stock', due: '14:00', who: 'any', rep: { k: 'weekly', days: [1] }, from: C.today(), on: true }
      ],
      tasks: [], st: {}, skip: {}, reqs: []
    };
  };

  C.staffById = (b, id) => (b.staff || []).find(s => s.id === id);
  C.typeById = (b, id) => (b.shiftTypes || []).find(t => t.id === id);
  C.activeStaff = b => (b.staff || []).filter(s => s.on !== false);

  // A schedule cell: "OFF", a shift type id, or {s,e} custom hours. Returns {kind,name,s,e,color} or null.
  C.cell = function (b, v) {
    if (!v) return null;
    if (v === 'OFF') return { kind: 'off', name: 'Off', s: '', e: '', color: '#1F2A5C' };
    if (typeof v === 'object' && C.validTime(v.s) && C.validTime(v.e)) return { kind: 'custom', name: 'Custom', s: v.s, e: v.e, color: '#FFB84D' };
    const t = C.typeById(b, v);
    if (t) return { kind: 'shift', id: t.id, name: t.name, s: t.s, e: t.e, color: t.color, oncall: !!t.oncall };
    return { kind: 'unknown', name: '?', s: '', e: '', color: '#3D4A85' };
  };
  C.hours = c => { if (!c || !c.s || !c.e) return 0; let a = C.mins(c.s), z = C.mins(c.e); if (z <= a) z += 1440; return (z - a) / 60; };
  // Which schedule to use: draft (PC) or the published copy (phones).
  C.schedDay = function (b, date, published) {
    if (published) { const p = (b.pub || {})[C.monday(date)]; return p && p.sched ? (p.sched[date] || {}) : null; }
    return (b.sched || {})[date] || {};
  };
  C.onDuty = function (b, date, published) {
    const day = C.schedDay(b, date, published) || {};
    const out = [];
    for (const s of C.activeStaff(b)) { const c = C.cell(b, day[s.id]); if (c && c.kind !== 'off' && c.s && !c.oncall) out.push({ staff: s, cell: c }); }
    out.sort((x, y) => C.mins(x.cell.s) - C.mins(y.cell.s));
    return out;
  };
  // Back-up / on-call people (not in the shop unless called in).
  C.onCall = function (b, date, published) {
    const day = C.schedDay(b, date, published) || {};
    const out = [];
    for (const s of C.activeStaff(b)) { const c = C.cell(b, day[s.id]); if (c && c.oncall) out.push({ staff: s, cell: c }); }
    return out;
  };
  C.canTake = (t, sid) => !t || !t.oncall || !(t.allow || []).length || t.allow.indexOf(sid) >= 0;
  C.REASONS = { line: 'Long line', counsel: 'Patient needs pharmacist counselling', refund: 'Return / refund dispute', other: 'Other' };

  C.dutyOn = function (d, date) {
    if (!d) return false;
    if (d.on === false && date >= (d.offFrom || '0')) return false;
    if (d.from && date < d.from) return false;
    if (d.until && date > d.until) return false;
    const r = d.rep || { k: 'daily' };
    if (r.k === 'daily') return true;
    if (r.k === 'weekly') return (r.days || []).indexOf(C.dow(date)) >= 0;
    if (r.k === 'monthly') return C.parse(date).getDate() === +r.day;
    return false;
  };
  C.repText = function (r) {
    r = r || { k: 'daily' };
    if (r.k === 'daily') return 'Every day';
    if (r.k === 'weekly') return 'Every ' + (r.days || []).slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => C.DAYS[d]).join(', ');
    if (r.k === 'monthly') return 'Every month, day ' + r.day;
    return '';
  };
  // Who a task is for, on that date: list of staff.
  C.whoStaff = function (b, who, date, published) {
    if (!who || who === 'any') return [];
    if (who.indexOf('shift:') === 0) { const id = who.slice(6); return C.onDuty(b, date, published).concat(C.onCall(b, date, published)).filter(x => x.cell.kind === 'shift' && x.cell.id === id).map(x => x.staff); }
    const s = C.staffById(b, who); return s ? [s] : [];
  };
  C.whoText = function (b, who) {
    if (!who || who === 'any') return 'Anyone on duty';
    if (who.indexOf('shift:') === 0) { const t = C.typeById(b, who.slice(6)); return 'Whoever works ' + (t ? t.name : 'that shift'); }
    const s = C.staffById(b, who); return s ? s.name : 'Removed staff';
  };
  // All tasks for one day: repeating duties + one-off tasks, with their status.
  C.tasksFor = function (b, date, published) {
    const out = [];
    for (const d of b.duties || []) {
      if (!C.dutyOn(d, date)) continue;
      const id = 'd:' + d.id + '@' + date;
      if ((b.skip || {})[id]) continue;
      out.push({ id, date, title: d.title, tag: d.tag, due: d.due, who: d.who, temp: !!d.temp || d.tag === 'fridge', duty: d.id, rep: d.rep });
    }
    for (const t of b.tasks || []) if (t.date === date) out.push({ id: t.id, date, title: t.title, tag: t.tag, due: t.due, who: t.who, temp: !!t.temp || t.tag === 'fridge', note0: t.note });
    const now = C.today(), hm = C.nowHM();
    for (const t of out) {
      const s = (b.st || {})[t.id] || {};
      t.s = s.s || 'todo'; t.by = s.by; t.at = s.at; t.startAt = s.startAt; t.note = s.note; t.tempv = s.temp;
      t.staff = C.whoStaff(b, t.who, date, published);
      t.late = t.s !== 'done' && ((date < now) || (date === now && t.due && hm > t.due));
    }
    out.sort((x, y) => (x.due || '99') < (y.due || '99') ? -1 : (x.due || '99') > (y.due || '99') ? 1 : x.title.localeCompare(y.title));
    return out;
  };

  // Fold the ticks/requests sent by phones into the board. Phones can only do these three things.
  C.applyOps = function (b, ops) {
    let changed = false;
    b.st = b.st || {}; b.reqs = b.reqs || [];
    for (const o of ops || []) {
      if (!o || typeof o.seq !== 'number' || o.seq <= (b.opsUpto || 0)) continue;
      b.opsUpto = o.seq; changed = true;
      const by = o.by, op = o.op || {};
      if (!C.staffById(b, by)) continue;
      if (op.t === 'status') {
        if (typeof op.task !== 'string' || op.task.length > 120 || ['todo', 'doing', 'done'].indexOf(op.s) < 0) continue;
        if (!C.validDate(op.date) || !C.tasksFor(b, op.date, false).some(t => t.id === op.task)) continue;
        if (op.s === 'todo') { delete b.st[op.task]; continue; }
        const prev = b.st[op.task] || {};
        const rec = { s: op.s, by, at: o.at, startAt: op.s === 'doing' ? o.at : prev.startAt };
        const note = typeof op.note === 'string' ? op.note.slice(0, 300) : prev.note; if (note) rec.note = note;
        const tv = parseFloat(op.temp); if (isFinite(tv) && tv > -30 && tv < 60) rec.temp = Math.round(tv * 10) / 10; else if (prev.temp != null) rec.temp = prev.temp;
        b.st[op.task] = rec;
      } else if (op.t === 'req') {
        if (typeof op.id !== 'string' || op.id.length > 40 || b.reqs.some(r => r.id === op.id)) continue;
        if (['swap', 'off'].indexOf(op.kind) < 0 || !C.validDate(op.date)) continue;
        if (op.kind === 'swap' && (!C.staffById(b, op.with) || op.with === by)) continue;
        b.reqs.push({ id: op.id, kind: op.kind, date: op.date, from: by, with: op.kind === 'swap' ? op.with : '', reason: String(op.reason || '').slice(0, 200), status: 'pending', at: o.at });
      } else if (op.t === 'stale') {
        b.alerts = b.alerts || [];
        if (typeof op.id !== 'string' || op.id.length > 40 || b.alerts.some(a => a.id === op.id)) continue;
        b.alerts.push({ id: op.id, by, at: o.at, kind: ['shift', 'tasks', 'other'].indexOf(op.kind) >= 0 ? op.kind : 'other', note: String(op.note || '').slice(0, 200), seen: false });
        if (b.alerts.length > 40) b.alerts.splice(0, b.alerts.length - 40);
      } else if (op.t === 'callin') {
        b.callins = b.callins || [];
        if (typeof op.id !== 'string' || op.id.length > 40 || b.callins.some(c => c.id === op.id)) continue;
        const need = op.need === 'any' || C.staffById(b, op.need) ? op.need : 'any';
        b.callins.push({ id: op.id, by, at: o.at, need, reason: C.REASONS[op.reason] ? op.reason : 'other', note: String(op.note || '').slice(0, 200), status: 'open' });
        if (b.callins.length > 60) b.callins.splice(0, b.callins.length - 60);
      } else if (op.t === 'callinResp') {
        const c = (b.callins || []).find(x => x.id === op.id); if (!c) continue;
        if (op.s === 'coming' && c.status === 'open') { c.status = 'coming'; c.respBy = by; c.respAt = o.at; }
        else if (op.s === 'done' && c.status !== 'done') { c.status = 'done'; c.doneBy = by; c.doneAt = o.at; }
        else if (op.s === 'cancel' && c.by === by && c.status === 'open') { c.status = 'done'; c.doneBy = by; c.doneAt = o.at; c.cancelled = true; }
      } else if (op.t === 'cancelReq') {
        const i = b.reqs.findIndex(r => r.id === op.id && r.from === by && r.status === 'pending');
        if (i >= 0) b.reqs.splice(i, 1);
      }
    }
    return changed;
  };

  // Hours per staff for a week.
  C.weekHours = function (b, mon, published) {
    const h = {};
    for (const s of b.staff || []) h[s.id] = 0;
    for (const d of C.weekDates(mon)) { const day = C.schedDay(b, d, published) || {}; for (const s of b.staff || []) { const c = C.cell(b, day[s.id]); if (c && !c.oncall) h[s.id] += C.hours(c); } }
    return h;
  };
  C.weekOncall = function (b, mon, published) {
    const h = {};
    for (const s of b.staff || []) h[s.id] = 0;
    for (const d of C.weekDates(mon)) { const day = C.schedDay(b, d, published) || {}; for (const s of b.staff || []) { const c = C.cell(b, day[s.id]); if (c && c.oncall) h[s.id] += C.hours(c); } }
    return h;
  };
  C.weekChangedSincePub = function (b, mon) {
    const p = (b.pub || {})[mon]; if (!p) return true;
    for (const d of C.weekDates(mon)) {
      const a = (b.sched || {})[d] || {}, z = (p.sched || {})[d] || {};
      const keys = new Set(Object.keys(a).concat(Object.keys(z)));
      for (const k of keys) if (JSON.stringify(a[k] || null) !== JSON.stringify(z[k] || null)) return true;
    }
    return false;
  };
  C.STALE = { shift: 'The schedule looks old or is not posted yet', tasks: 'My tasks look old or wrong', other: 'Something looks out of date' };
  C.ago = iso => { if (!iso) return ''; const d = new Date(iso); if (isNaN(d)) return ''; const m = Math.round((Date.now() - d) / 60000); if (m < 1) return 'just now'; if (m < 60) return m + ' min ago'; const h = Math.round(m / 60); if (h < 24) return h + ' h ago'; return C.short(C.ymd(d)) + ' ' + C.clock(iso); };
  C.initials = n => String(n || '?').trim().charAt(0).toUpperCase() || '?';
  C.textOn = hex => { const h = String(hex || '#000').replace('#', ''); const r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b2 = parseInt(h.substr(4, 2), 16); return (r * 299 + g * 587 + b2 * 114) / 1000 > 150 ? '#0C1230' : '#FFFFFF'; };
  C.avatar = (s, px) => `<span class="av" style="width:${px || 30}px;height:${px || 30}px;font-size:${Math.round((px || 30) * .44)}px;background:${C.esc(s ? s.color : '#3D4A85')};color:${C.textOn(s ? s.color : '#3D4A85')}">${C.esc(C.initials(s ? s.name : '?'))}</span>`;

  G.SB = C;
})(typeof window !== 'undefined' ? window : globalThis);
