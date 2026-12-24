// Legătura dintre aplicația Timp și contul tău Google. Versiunea 3.
// Rulează în contul tău. Adresa primită la Deploy e ca o parolă: nu o da nimănui.
// 1. Trece sarcinile cu oră, examenele și orarul în calendarul „Timp”. Din celelalte calendare doar citește.
// 2. Ține datele aplicației, ca telefonul și laptopul să arate la fel, plus câte o copie pe zi.

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const q = JSON.parse(e.postData.contents);
    if (q.list) return json({ ok: true, v: 3, days: snaps().map(s => s.day).reverse() });
    if (q.get) return json({ ok: true, v: 3, doc: loadDoc('s' + q.get + '_') });

    const r = { ok: true, v: 3 };
    if (q.base !== undefined) {
      const have = Number(props().getProperty('rev') || 0);
      // Celălalt dispozitiv a scris între timp: trimitem ce avem, iar aplicația îmbină și revine.
      if (q.base !== have) return json({ ok: true, v: 3, conflict: true, rev: have, doc: loadDoc('d_') });
      r.rev = q.doc ? saveDoc(q.doc, q.day, have) : have;
    }
    if (q.tasks || q.read !== false) {
      const from = new Date(q.from), mine = timpCalendar();
      if (q.tasks) push(mine, q.tasks, from, new Date(q.to));
      if (q.read !== false) r.events = read(mine.getId(), from, new Date(q.show));
    }
    return json(r);
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// Ca să poți verifica în browser că adresa merge.
function doGet() {
  return ContentService.createTextOutput('Merge, versiunea 3. Lipește adresa asta în Timp, la Setări, Google Calendar și laptop.');
}

/* ---- Datele aplicației: împărțite în bucăți, fiindcă o proprietate ține cel mult 9 KB ---- */

function props() { return PropertiesService.getScriptProperties(); }

function loadDoc(key) {
  const all = props().getProperties(), n = Number(all[key + 'n'] || 0);
  let s = '';
  for (let i = 0; i < n; i++) s += all[key + i] || '';
  return s;
}

function pieces(key, s) {
  const o = {}, n = Math.ceil(s.length / 8000);
  for (let i = 0; i < n; i++) o[key + i] = s.substr(i * 8000, 8000);
  o[key + 'n'] = String(n);
  return o;
}

function drop(key, from) {
  const p = props();
  p.getKeys().forEach(k => {
    if (k.indexOf(key) !== 0) return;
    const i = k.slice(key.length);
    if (from ? i !== 'n' && Number(i) >= from : true) p.deleteProperty(k);
  });
}

function snaps() { return JSON.parse(props().getProperty('snaps') || '[]'); }

function saveDoc(doc, day, rev) {
  if (doc.length > 220000) throw new Error('datele au devenit prea mari pentru script');
  const p = props(), was = p.getProperty('day'), old = was && was !== day ? loadDoc('d_') : '';
  let list = snaps();
  if (old && !list.some(s => s.day === was)) {
    // Prima scriere dintr-o zi nouă: păstrăm cum erau datele la sfârșitul zilei trecute.
    list.push({ day: was, size: old.length });
    while (list.length > 7 || list.length > 1 && list.reduce((n, s) => n + s.size, 0) + doc.length > 400000) drop('s' + list.shift().day + '_');
    p.setProperties(pieces('s' + was + '_', old));
  }
  const o = pieces('d_', doc);
  o.rev = String(rev + 1);
  o.day = day;
  o.snaps = JSON.stringify(list);
  p.setProperties(o);
  drop('d_', Number(o.d_n));
  return rev + 1;
}

/* ---- Calendarul ---- */

function timpCalendar() {
  const id = props().getProperty('cal');
  let c = id && CalendarApp.getOwnedCalendarById(id);
  if (!c) {
    c = CalendarApp.createCalendar('Timp', { timeZone: CalendarApp.getDefaultCalendar().getTimeZone() });
    props().setProperty('cal', c.getId());
  }
  return c;
}

// Trece în calendarul „Timp” ce a trimis aplicația. Atinge doar evenimentele făcute de ea.
function push(cal, tasks, from, to) {
  const have = {};
  cal.getEvents(from, to).forEach(ev => {
    const id = ev.getTag('timp');
    if (!id || ev.getStartTime() < from) return;
    if (have[id]) ev.deleteEvent(); else have[id] = ev;
  });
  tasks.forEach(t => {
    const a = new Date(t.start), b = new Date(t.start + t.min * 60000);
    const title = (t.done ? '✓ ' : '') + t.text;
    let ev = have[t.id];
    delete have[t.id];
    if (!ev) {
      ev = cal.createEvent(title, a, b);
      ev.setTag('timp', t.id);
      remind(ev, t.done);
      return;
    }
    if (ev.getStartTime().getTime() !== a.getTime() || ev.getEndTime().getTime() !== b.getTime()) ev.setTime(a, b);
    if (ev.getTitle() !== title) { ev.setTitle(title); remind(ev, t.done); }
  });
  Object.keys(have).forEach(id => have[id].deleteEvent());
}

function remind(ev, done) {
  ev.removeAllReminders();
  if (!done) ev.addPopupReminder(10);
}

// Citește evenimentele din calendarele bifate în Google Calendar, fără cele refuzate.
function read(mineId, from, show) {
  const tz = Session.getScriptTimeZone(), day = d => Utilities.formatDate(d, tz, 'yyyy-MM-dd'), out = [];
  CalendarApp.getAllCalendars().forEach(c => {
    if (c.getId() === mineId || c.isHidden() || !c.isSelected()) return;
    c.getEvents(from, show).forEach(ev => {
      if (ev.getMyStatus() === CalendarApp.GuestStatus.NO) return;
      const t = ev.getTitle() || 'Ocupat';
      out.push(ev.isAllDayEvent()
        ? { t: t, d0: day(ev.getAllDayStartDate()), d1: day(ev.getAllDayEndDate()) }
        : { t: t, a: ev.getStartTime().getTime(), b: ev.getEndTime().getTime() });
    });
  });
  return out;
}

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
