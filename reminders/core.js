// TGP Reminders - shared logic (used by the page AND the service worker).
// Everything is stored on the phone itself (IndexedDB). Nothing is sent anywhere.
(function (G) {
  const DB_NAME = 'tgp-reminders', DB_VER = 1;
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('inbox')) d.createObjectStore('inbox', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'k' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  function tx(store, mode, fn) {
    return db().then(d => new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store);
      let out;
      const r = fn(s);
      if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    }));
  }
  const Store = {
    all: s => tx(s, 'readonly', st => st.getAll()),
    get: (s, k) => tx(s, 'readonly', st => st.get(k)),
    put: (s, v) => tx(s, 'readwrite', st => st.put(v)),
    del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
    clear: s => tx(s, 'readwrite', st => st.clear()),
    async kv(k, dflt) { const r = await Store.get('kv', k); return r ? r.v : dflt; },
    setKv: (k, v) => Store.put('kv', { k, v })
  };

  // ---------- dates (local phone time) ----------
  const pad = n => String(n).padStart(2, '0');
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const dayDiff = (a, b) => Math.round((parseDay(ymd(b)) - parseDay(ymd(a))) / 864e5); // b - a in days
  const at = (dayStr, hhmm) => { const d = parseDay(dayStr); const [h, m] = (hhmm || '00:00').split(':').map(Number); d.setHours(h, m, 0, 0); return d; };

  const PRIO = {
    1: { name: 'Urgent', key: 'urgent' },
    2: { name: 'High', key: 'high' },
    3: { name: 'Normal', key: 'normal' },
    4: { name: 'Low', key: 'low' }
  };

  // Where does this item stand today?  Returns {group, rank, text, days}
  //   group: overdue | today | now | soon | later | nodate | done
  function status(it, now) {
    now = now || new Date();
    const today = ymd(now);
    if (it.done) return { group: 'done', text: 'Done', days: 0 };
    if (it.kind === 'deadline' && it.due) {
      const due = it.dueTime ? at(it.due, it.dueTime) : at(it.due, '23:59');
      const d = dayDiff(now, parseDay(it.due));
      if (due < now) return { group: 'overdue', days: -d, text: d === 0 ? 'Overdue (was due ' + nice12(it.dueTime) + ')' : 'Overdue by ' + (-d) + (d === -1 ? ' day' : ' days') };
      if (d === 0) return { group: 'today', days: 0, text: 'Due today' + (it.dueTime ? ' at ' + nice12(it.dueTime) : '') };
      if (d === 1) return { group: 'soon', days: 1, text: 'Due tomorrow' + (it.dueTime ? ' at ' + nice12(it.dueTime) : '') };
      return { group: d <= 14 ? 'soon' : 'later', days: d, text: 'Due in ' + d + ' days' };
    }
    if (it.kind === 'range' && it.start && it.end) {
      const s = dayDiff(now, parseDay(it.start)), e = dayDiff(now, parseDay(it.end));
      if (e < 0) return { group: 'overdue', days: -e, text: 'Window ended ' + (-e) + (e === -1 ? ' day ago' : ' days ago') };
      if (s <= 0) {
        if (e === 0) return { group: 'today', days: 0, text: 'Last day of the window' };
        return { group: 'now', days: e, text: (e + 1) + ' days left to work on it' };
      }
      if (s === 1) return { group: 'soon', days: 1, text: 'Starts tomorrow' };
      return { group: s <= 14 ? 'soon' : 'later', days: s, text: 'Starts in ' + s + ' days' };
    }
    return { group: 'nodate', days: 0, text: 'No date' };
  }
  function nice12(hhmm) {
    if (!hhmm) return '';
    let [h, m] = hhmm.split(':').map(Number);
    const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
    return h + ':' + pad(m) + ' ' + ap;
  }

  // When should the phone buzz for this item?  Returns [{key, when:Date, title, body}]
  function alerts(it, settings) {
    const out = [];
    if (it.done) return out;
    const morning = (settings && settings.morning) || '07:30';
    const leads = it.remind && it.remind.length ? it.remind : [0];
    const P = PRIO[it.prio] ? PRIO[it.prio].name.toUpperCase() + ' · ' : '';
    if (it.kind === 'deadline' && it.due) {
      leads.forEach(L => {
        const day = ymd(addDays(parseDay(it.due), -L));
        out.push({ key: it.id + '|d|' + L + '|' + it.due, when: at(day, morning), title: P + it.title,
          body: L === 0 ? 'Due today' + (it.dueTime ? ' at ' + nice12(it.dueTime) : '') : 'Due in ' + L + (L === 1 ? ' day' : ' days') + ' (' + prettyDay(it.due) + ')' });
      });
      if (it.dueTime) {
        const due = at(it.due, it.dueTime);
        out.push({ key: it.id + '|h|' + it.due + it.dueTime, when: new Date(due - 60 * 60e3), title: P + it.title, body: 'Due in 1 hour (' + nice12(it.dueTime) + ')' });
        out.push({ key: it.id + '|t|' + it.due + it.dueTime, when: due, title: P + it.title, body: 'Due NOW' });
      }
      const over = it.dueTime ? at(ymd(addDays(parseDay(it.due), 1)), morning) : at(ymd(addDays(parseDay(it.due), 1)), morning);
      out.push({ key: it.id + '|o|' + it.due, when: over, title: P + it.title, body: 'OVERDUE: was due ' + prettyDay(it.due) });
    }
    if (it.kind === 'range' && it.start && it.end) {
      leads.filter(L => L > 0).forEach(L => {
        out.push({ key: it.id + '|s' + L + '|' + it.start, when: at(ymd(addDays(parseDay(it.start), -L)), morning), title: P + it.title, body: 'Work window opens in ' + L + (L === 1 ? ' day' : ' days') + ' (' + prettyDay(it.start) + ' to ' + prettyDay(it.end) + ')' });
      });
      out.push({ key: it.id + '|s|' + it.start, when: at(it.start, morning), title: P + it.title, body: 'Start today. Window: ' + prettyDay(it.start) + ' to ' + prettyDay(it.end) });
      if (it.end !== it.start) {
        out.push({ key: it.id + '|e1|' + it.end, when: at(ymd(addDays(parseDay(it.end), -1)), morning), title: P + it.title, body: 'Window closes tomorrow (' + prettyDay(it.end) + ')' });
        out.push({ key: it.id + '|e|' + it.end, when: at(it.end, morning), title: P + it.title, body: 'LAST DAY to work on this' });
      }
      out.push({ key: it.id + '|o|' + it.end, when: at(ymd(addDays(parseDay(it.end), 1)), morning), title: P + it.title, body: 'OVERDUE: window ended ' + prettyDay(it.end) });
    }
    return out;
  }
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function prettyDay(s) { const d = parseDay(s); return DAYS[d.getDay()] + ' ' + MONTHS[d.getMonth()] + ' ' + d.getDate(); }

  // Show every alert whose time has come (within the last 36 h) and that was not shown before.
  // reg = ServiceWorkerRegistration. Returns number shown.
  async function fireDue(reg, now) {
    now = now || new Date();
    const settings = await Store.kv('settings', {});
    if (settings.notify === false) return 0;
    const items = await Store.all('items');
    const shown = await Store.kv('shown', {});
    const due = [];
    items.forEach(it => {
      // only the newest alert per reminder pops up (no pile of old ones after the phone was asleep);
      // the "overdue" alert keeps coming back once, even if it was missed for days
      let best = null;
      alerts(it, settings).forEach(a => {
        const maxAge = a.key.includes('|o|') ? 30 * 864e5 : 36 * 3600e3;
        if (a.when <= now && now - a.when < maxAge && !shown[a.key]) {
          shown[a.key] = now.getTime();
          if (!best || a.when > best.when) best = a;
        }
      });
      if (best) due.push({ a: best, it });
    });
    due.sort((x, y) => (x.it.prio || 3) - (y.it.prio || 3) || x.a.when - y.a.when);
    let n = 0;
    for (const { a, it } of due) {
      if (n < 5) {
        try {
          await reg.showNotification(a.title, {
            body: a.body, tag: a.key, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
            data: { id: it.id }, requireInteraction: it.prio === 1, vibrate: it.prio === 1 ? [300, 120, 300, 120, 300] : [200, 100, 200]
          });
          n++;
        } catch (e) { /* no permission */ }
      }
    }
    if (due.length > 5) {
      try { await reg.showNotification('TGP Reminders', { body: (due.length - 5) + ' more reminders. Open the app to see them all.', tag: 'more', icon: 'icons/icon-192.png', badge: 'icons/badge-96.png' }); } catch (e) {}
    }
    // forget keys older than 60 days
    const cut = now.getTime() - 60 * 864e5;
    Object.keys(shown).forEach(k => { if (shown[k] < cut) delete shown[k]; });
    await Store.setKv('shown', shown);
    await Store.setKv('lastCheck', now.getTime());
    // red number on the app icon = overdue + due today + urgent open
    try {
      const cnt = items.filter(it => { const s = status(it, now).group; return !it.done && (s === 'overdue' || s === 'today' || (it.prio === 1 && s !== 'later')); }).length;
      if (G.navigator && G.navigator.setAppBadge) cnt ? G.navigator.setAppBadge(cnt) : G.navigator.clearAppBadge();
    } catch (e) {}
    return n;
  }

  G.R = { Store, status, alerts, fireDue, PRIO, ymd, parseDay, addDays, dayDiff, at, nice12, prettyDay, MONTHS, DAYS, pad };
})(typeof self !== 'undefined' ? self : window);
