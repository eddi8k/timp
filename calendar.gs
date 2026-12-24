// Legătura dintre aplicația Timp și Google Calendar.
// Rulează în contul tău Google. Adresa primită la Deploy e ca o parolă: nu o da nimănui.
// Scriptul scrie doar în calendarul „Timp”. Din celelalte calendare doar citește.

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    const q = JSON.parse(e.postData.contents);
    const from = new Date(q.from), show = new Date(q.show), to = new Date(q.to);
    const mine = timpCalendar();
    push(mine, q.tasks, from, to);
    return json({ ok: true, events: read(mine.getId(), from, show) });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// Ca să poți verifica în browser că adresa merge.
function doGet() {
  return ContentService.createTextOutput('Merge. Lipește adresa asta în Timp, la Setări, Google Calendar.');
}

function timpCalendar() {
  const props = PropertiesService.getScriptProperties(), id = props.getProperty('cal');
  let c = id && CalendarApp.getOwnedCalendarById(id);
  if (!c) {
    c = CalendarApp.createCalendar('Timp', { timeZone: CalendarApp.getDefaultCalendar().getTimeZone() });
    props.setProperty('cal', c.getId());
  }
  return c;
}

// Trece sarcinile în calendarul „Timp”. Atinge doar evenimentele făcute de aplicație.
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
