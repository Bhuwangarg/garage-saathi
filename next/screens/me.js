/* Saathi Next -- Me, the one place a driver or a conductor has. Plain script, ES5; global NextMe, the screen `me` and the
 * sheet `reportProblem`. Styles: next/screens/counter.css (shared with the Counter: the two screens are one slice).
 * Test: test_next_counter.js. Spec: saathi-next-ui.md 7.8, ux.md "Driver and conductor"; the look is Juice's
 * desk-driver-tonight.html (Driver, Me): the person's name for a title, one wide Check in button, the bus card, two
 * action tiles, the seven-day attendance.
 *
 * WHAT A DRIVER CAME FOR. One press at the start of the shift (Check in), one when something is wrong with the bus.
 * Everything else here answers "is it recorded?": the bus I am on, the days I was marked present, the reports I sent.
 *
 * RULES FROM v2 (v2/screens/me.js), re-implemented; nothing is copied:
 *   - Attendance: the selfie, the location and the record are Profile's (next/screens/profile.js, which re-implements
 *     me.js checkSheet / saveCheck). This file does not draw a second selfie sheet: it calls Profile.checkIn(ctx) and
 *     Profile.checkOut(ctx), and reads who is in with Profile.state (v2 checkedIn(): the newest of MY records dated
 *     today decides).
 *   - The bus: seatBlock() and myCrew(). The crew record whose userId is mine, active only (left and archived crew sit
 *     nowhere), and the seat from the one seat rule (v2/seats.js).
 *   - The report: sendReport(). One `driverreports` record, the same fields; the area's stored value is v2's stable
 *     English ('Brakes', 'AC', ...), 'Other' when none was chosen; sent with text or a photo, not with nothing.
 *   - My reports: myReports() and reportState(): mine only (by me, or my crew record), newest first.
 *
 * WHAT THE SERVER SENDS A DRIVER decides what "your bus tonight" can say. A driver's phone is sent his own crew
 * record, the buses, his own attendance and reports; it is NOT sent the routes, tonight's running list or his
 * colleagues (sync_server read scope: routes and nightlist are managers', drivers is own-record only). So the card
 * names the bus, its model and his seat, and draws a route, a departure time or a co-driver only where a record on
 * his phone says one: today none does. */
var NextMe = (function (root) {
  'use strict';

  /* ===== Words (prefix me: this file's) ===================================================================== */

  W.register({
    meCheckIn: { en: 'Check in', hi: 'हाज़िरी लगाएं' },
    meCheckOut: { en: 'Check out', hi: 'ड्यूटी खत्म' },
    meNoteIn: { en: 'Takes a selfie and your location', hi: 'सेल्फ़ी और आपकी लोकेशन लेता है' },
    meNoteCheckedIn: { en: 'Checked in at {0}', hi: '{0} बजे हाज़िरी लगी' },
    meNoteCheckedInAt: { en: 'Checked in at {0} · {1}', hi: '{0} बजे हाज़िरी लगी · {1}' },
    meNoteCheckedOut: { en: 'Checked out at {0}', hi: '{0} बजे ड्यूटी खत्म हुई' },
    meBusTonight: { en: 'Your bus tonight', hi: 'आज रात आपकी बस' },
    meNoBus: { en: 'No bus for you tonight', hi: 'आज रात आपके लिए कोई बस नहीं' },
    meSeat1: { en: 'Driver 1', hi: 'ड्राइवर 1' },
    meSeat2: { en: 'Driver 2', hi: 'ड्राइवर 2' },
    meSeatCon: { en: 'Conductor', hi: 'कंडक्टर' },
    meReport: { en: 'Report a problem', hi: 'समस्या बताएं' },
    meReportSub: { en: 'Brakes, tyres, lights', hi: 'ब्रेक, टायर, लाइट' },
    meAddFuel: { en: 'Add fuel', hi: 'ईंधन जोड़ें' },
    meAddFuelSub: { en: 'Litres, amount and the meter', hi: 'लीटर, रकम और मीटर' },
    meAttendance: { en: 'Your attendance', hi: 'आपकी हाज़िरी' },
    meDaysOf: { en: '{0} of 7 days', hi: '7 में से {0} दिन' },
    mePresent: { en: 'P', hi: 'उ' },
    meDayPresent: { en: 'Present', hi: 'उपस्थित' },
    meDayLate: { en: 'Present, late', hi: 'उपस्थित, देर से' },
    meDayNone: { en: 'No check-in', hi: 'हाज़िरी नहीं' },
    meDayToday: { en: 'Today', hi: 'आज' },
    meMyReports: { en: 'My reports', hi: 'मेरी रिपोर्ट' },
    meSent: { en: 'Sent', hi: 'भेजी' },
    meJobMade: { en: 'Job card made', hi: 'जॉब कार्ड बना' },
    meCancelled: { en: 'Cancelled', hi: 'रद्द' },
    meTakeBack: { en: 'Take back', hi: 'वापस लें' },
    meTakeBackT: { en: 'Take back this report?', hi: 'यह रिपोर्ट वापस लें?' },
    meTakeBackMsg: { en: '{0}. The supervisor will no longer see it.', hi: '{0}। सुपरवाइज़र को यह अब नहीं दिखेगी।' },
    meTaken: { en: 'Report taken back', hi: 'रिपोर्ट वापस ली गई' },
    meTooLate: { en: 'This report is already being dealt with. It cannot be taken back now.', hi: 'इस रिपोर्ट पर काम शुरू हो चुका है। अब वापस नहीं ली जा सकती।' },
    meWhichPart: { en: 'Which part', hi: 'कौन सा हिस्सा' },
    meWrong: { en: 'What is wrong?', hi: 'क्या खराबी है?' },
    meWrongPh: { en: 'For example: brakes pull to the left', hi: 'जैसे: ब्रेक बाईं ओर खिंचते हैं' },
    mePhoto: { en: 'Photo', hi: 'फ़ोटो' },
    mePhotoBad: { en: 'This picture could not be opened. Take it again.', hi: 'यह फ़ोटो खुल नहीं सकी। फिर से लीजिए।' },
    meBus: { en: 'Bus', hi: 'बस' },
    meChooseBus: { en: 'Choose a bus', hi: 'बस चुनिए' },
    meSending: { en: 'Sending', hi: 'भेज रहे हैं' },
    meNeed: { en: 'Say what is wrong, or add a photo.', hi: 'क्या खराबी है यह बताइए, या फ़ोटो जोड़िए।' },
    meSavedOffline: { en: 'Saved. It sends when there is signal.', hi: 'दर्ज हुई। सिग्नल आने पर भेज दी जाएगी।' },
    meSendFailed: { en: 'Not sent. Try again.', hi: 'भेजी नहीं गई। फिर कोशिश करें।' },
    meFailed: { en: 'Could not load Me', hi: 'आपका पन्ना नहीं खुला' },
    meAreaBrakes: { en: 'Brakes', hi: 'ब्रेक' },
    meAreaEngine: { en: 'Engine', hi: 'इंजन' },
    meAreaAc: { en: 'AC', hi: 'एसी' },
    meAreaSuspension: { en: 'Suspension', hi: 'सस्पेंशन' },
    meAreaElectrical: { en: 'Electrical', hi: 'बिजली' },
    meAreaTyres: { en: 'Tyres', hi: 'टायर' },
    meAreaGearbox: { en: 'Gearbox', hi: 'गियरबॉक्स' },
    meAreaBody: { en: 'Body', hi: 'बॉडी' },
    meAreaOther: { en: 'Other', hi: 'दूसरा' },
    meUnsafe: { en: 'The bus is not safe to drive', hi: 'बस चलाना सुरक्षित नहीं है' },
    meUnsafeSub: { en: 'The office is told at once', hi: 'ऑफ़िस को तुरंत बताया जाएगा' }
  });

  /* ===== Small helpers ====================================================================================== */

  function arr(v) { return (v && typeof v.length === 'number') ? v : []; }
  function trim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function esc(s) { return root.Kit.esc(s); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ms) { var d = new Date(Number(ms)); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayKey(ms) { var d = new Date(Number(ms)); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. The bus and
     the week's check-ins may only not have come. Check in stays as it is: nobody at a gate waits for a sync (see html()). */
  function arriving(ctx) { return ctx.arriving ? ctx.arriving() : ''; }
  function byId(list, id) {
    var l = arr(list), i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(id)) return l[i];
    return null;
  }
  function locale() { return W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function fmtDate(ms, o) { try { return new Date(ms).toLocaleDateString(locale(), o); } catch (e) { return ''; } }

  /* ===== Pure rules (tested in node) ======================================================================== */

  /* v2 myCrew() + seatBlock(): the live crew record whose login is this person, active, with a bus. */
  function crewOf(cache, userId) {
    var l = arr(cache.drivers), i;
    for (i = 0; i < l.length; i++) if (l[i] && !l[i]._deleted && userId && l[i].userId === userId) return l[i];
    return null;
  }
  var SEAT_WORD = { d1: 'meSeat1', d2: 'meSeat2', con: 'meSeatCon' };
  function bus(cache, user) {
    var crew = crewOf(cache, user && user.id);
    if (!crew || !crew.busId || crew.status === 'left' || crew.status === 'archived') return null;
    var b = byId(cache.buses, crew.busId);
    var seats = root.Seats && typeof root.Seats.of === 'function' ? root.Seats.of([crew]) : null;
    var at = seats ? seats.where(crew.id) : null;
    return { crew: crew, id: crew.busId, reg: b ? String(b.regNo || b.id) : String(crew.busId), model: b && b.model ? String(b.model) : '',
             seat: at && SEAT_WORD[at.seat] ? SEAT_WORD[at.seat] : null };
  }

  /* The last seven days ending today, each one: nothing ('none'), present ('present', or 'late' by the record's own
     flag), or for today 'open' until I check in and 'in' after. Mine only. `present` counts the days I was in. */
  function week(rows, userId, now) {
    var mine = arr(rows).filter(function (a) { return a && a.userId === userId; }), days = [], present = 0, i;
    for (i = 6; i >= 0; i--) {
      var d = new Date(now);
      d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i, 12, 0);
      var key = dayKey(d.getTime()), today = i === 0;
      var ins = mine.filter(function (a) { return dayKey(a.at) === key && a.type === 'in'; }).sort(function (x, y) { return (x.at || 0) - (y.at || 0); });
      var state;
      if (today) state = ins.length ? 'in' : 'open';
      else state = ins.length ? (ins[0].late ? 'late' : 'present') : 'none';
      if (ins.length) present++;
      days.push({ ms: d.getTime(), today: today, state: state });
    }
    return { days: days, present: present };
  }

  /* v2 myReports(): mine (by me, or my crew record), newest first. */
  function reports(cache, user, crew) {
    return arr(cache.driverreports).filter(function (r) {
      return r && !r._deleted && ((user && user.id && r.by === user.id) || (crew && r.driverId === crew.id));
    }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
  }

  /* A report can be taken back while it is open and has no job card: what the server takes from its reporter. */
  function takeable(r) { return String(r.status || '') === 'open' && !r.jobId; }

  /* v2 AREAS: `value` is the stable English the record carries; the label beside it is a word. */
  var AREAS = [
    { key: 'brakes', word: 'meAreaBrakes', value: 'Brakes' }, { key: 'engine', word: 'meAreaEngine', value: 'Engine' },
    { key: 'ac', word: 'meAreaAc', value: 'AC' }, { key: 'suspension', word: 'meAreaSuspension', value: 'Suspension' },
    { key: 'electrical', word: 'meAreaElectrical', value: 'Electrical' }, { key: 'tyres', word: 'meAreaTyres', value: 'Tyres' },
    { key: 'gearbox', word: 'meAreaGearbox', value: 'Gearbox' }, { key: 'body', word: 'meAreaBody', value: 'Body' },
    { key: 'other', word: 'meAreaOther', value: 'Other' }
  ];
  function areaValue(key) {
    var i;
    for (i = 0; i < AREAS.length; i++) if (AREAS[i].key === key) return AREAS[i].value;
    return 'Other';
  }
  function areaWord(value) {
    var i;
    for (i = 0; i < AREAS.length; i++) if (AREAS[i].value === value) return W.t(AREAS[i].word);
    return String(value || '');
  }

  /* v2 sendReport()'s record. The server drafts a job card from it within ten minutes, so what this owes is a complete
     record and nothing clever. The bus is the one on my crew record, else the one the person picked. */
  function reportRecord(o) {
    var crew = o.crew || null;
    var rec = {
      id: o.id, driverId: (crew && crew.id) || null, busId: (crew && crew.busId) || o.busId || null,
      category: areaValue(o.area), problem: trim(o.text), photo: o.photo || '', at: o.at, status: 'open',
      jobId: null, resolvedAt: null, by: (o.user && o.user.id) || null
    };
    if (o.unsafe) rec.unsafe = true;            // the tick: there or not there, never false (it alerts people)
    return rec;
  }
  function reportReady(st) {
    var ok = !!trim(st.text) || !!st.photo;
    return { ok: ok, hint: ok ? '' : W.t('meNeed') };
  }

  /* ===== State =============================================================================================== */

  var ui = { key: null, ready: false, failed: false };
  var STORES = ['attendance', 'drivers', 'driverreports', 'buses', 'meta'];
  var cur = { ctx: null };

  function cacheOf(ctx) {
    var o = {}, i;
    for (i = 0; i < STORES.length; i++) o[STORES[i]] = ctx.rows(STORES[i]);
    return o;
  }
  function garageName(meta) {
    var m = arr(meta), i;
    for (i = 0; i < m.length; i++) if (m[i] && m[i].key === 'garage') return trim(m[i].biz || m[i].name);
    return '';
  }
  function profileState(rows, userId, now) {
    var P = root.Profile;
    return P && typeof P.state === 'function' ? P.state(rows, userId, now) : { checkedIn: false, at: null, type: null };
  }

  /* ===== The screen ========================================================================================== */

  function sectionHead(title, meta) {
    return '<div class="k-section"><h2 class="k-section-t">' + esc(title) + '</h2>' + (meta ? '<span class="ct-meta">' + esc(meta) + '</span>' : '') + '</div>';
  }

  function heroHtml(st, ctx, cache) {
    var kind = st.checkedIn ? 'out' : 'in', note;
    if (st.checkedIn) {
      var g = garageName(cache.meta);
      note = g ? W.t('meNoteCheckedInAt', [clock(st.at), g]) : W.t('meNoteCheckedIn', [clock(st.at)]);
    } else if (st.type === 'out') note = W.t('meNoteCheckedOut', [clock(st.at)]);
    else note = W.t('meNoteIn');
    return '<div class="me-hero"><button type="button" class="me-check' + (st.checkedIn ? ' me-check-on' : '') + '" data-act="meCheck" data-kind="' + kind + '">' +
      Icon(st.checkedIn ? 'power' : 'check', 22) + '<span>' + esc(W.t(st.checkedIn ? 'meCheckOut' : 'meCheckIn')) + '</span></button>' +
      '<p class="me-note' + '">' + esc(note) + '</p></div>';
  }

  function busHtml(b, coming) {
    var K = root.Kit;
    if (!b && coming) return sectionHead(W.t('meBusTonight'), coming) + K.skeleton(1);
    if (!b) return sectionHead(W.t('meBusTonight'), '') + K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('meNoBus')) + '</span>' } })] });
    var sub = [b.model, b.seat ? W.t(b.seat) : ''].filter(function (x) { return !!x; }).join(' · ');
    return sectionHead(W.t('meBusTonight'), '') + '<section class="me-card me-bus"><div class="me-bus-reg">' + esc(b.reg) + '</div>' +
      (sub ? '<div class="me-bus-model">' + esc(sub) + '</div>' : '') + '</section>';
  }

  function actionsHtml(ctx) {
    var out = '<button type="button" class="me-action" data-act="meReport" data-control="me-report"><span class="me-action-ic me-red">' + Icon('warning', 19) + '</span>' +
      '<span><span class="me-action-l">' + esc(W.t('meReport')) + '</span><span class="me-action-s">' + esc(W.t('meReportSub')) + '</span></span></button>';
    var fuel = ctx.can('addFuel');
    if (fuel) out += '<button type="button" class="me-action" data-act="meFuel" data-control="me-addfuel"><span class="me-action-ic me-amber">' + Icon('fuel', 19) + '</span>' +
      '<span><span class="me-action-l">' + esc(W.t('meAddFuel')) + '</span><span class="me-action-s">' + esc(W.t('meAddFuelSub')) + '</span></span></button>';
    return '<div class="me-actions' + (fuel ? '' : ' me-actions-one') + '">' + out + '</div>';
  }

  function weekHtml(rows, userId, now, coming) {
    if (coming) return sectionHead(W.t('meAttendance'), coming) + root.Kit.skeleton(1);
    var w = week(rows, userId, now);
    var cells = w.days.map(function (d) {
      var label, cls, title;
      if (d.state === 'in') { label = Icon('check', 14); cls = 'me-in'; title = W.t('meDayPresent'); }
      else if (d.state === 'open') { label = '—'; cls = 'me-open'; title = W.t('meDayToday'); }
      else if (d.state === 'present') { label = esc(W.t('mePresent')); cls = 'me-present'; title = W.t('meDayPresent'); }
      else if (d.state === 'late') { label = esc(W.t('mePresent')); cls = 'me-present me-late'; title = W.t('meDayLate'); }
      else { label = '–'; cls = 'me-none'; title = W.t('meDayNone'); }
      return '<div class="me-day"><span class="me-dow">' + esc(fmtDate(d.ms, { weekday: 'short' })) + '</span>' +
        '<span class="me-circle ' + cls + '" title="' + esc(title) + '">' + label + '</span><span class="me-date">' + new Date(d.ms).getDate() + '</span></div>';
    }).join('');
    return sectionHead(W.t('meAttendance'), W.t('meDaysOf', [w.present])) + '<section class="me-card me-att">' + cells + '</section>';
  }

  function reportsHtml(cache, user, crew, now) {
    var K = root.Kit, mine = reports(cache, user, crew);
    if (!mine.length) return '';
    return sectionHead(W.t('meMyReports'), '') + K.group({ rows: mine.slice(0, 5).map(function (r) {
      var cancelled = String(r.status || '') === 'cancelled', taken = r.jobId || String(r.status || '') === 'addressed';
      var badge = cancelled ? K.badge(W.t('meCancelled'), 'grey') : (taken ? K.badge(W.t('meJobMade'), 'green') : K.badge(W.t('meSent'), 'grey'));
      var row = { title: String(r.problem || '') || areaWord(r.category), sub: [areaWord(r.category), r.at ? K.ago(r.at, now) : ''].filter(function (x) { return !!x; }).join(' · '), badge: badge };
      if (takeable(r)) {
        row.act = 'meTakeBack'; row.args = String(r.id);
        row.right = { html: '<span class="ct-tint">' + esc(W.t('meTakeBack')) + '</span>' };
      }
      return K.row(row);
    }) });
  }

  /* Asks, then reads the report again in the one transaction that writes it: a report that got its job card while the
     question was up is left as it is. A report never sent yet goes once, already cancelled. */
  function takeBack(ctx, id) {
    var K = root.Kit, r = byId(ctx.rows('driverreports'), id);
    if (!r || !takeable(r)) return Promise.resolve();
    var what = (String(r.problem || '') || areaWord(r.category)).replace(/[\s.।]+$/, '');
    return K.dialog({ title: W.t('meTakeBackT'), body: W.t('meTakeBackMsg', [what]), ok: W.t('meTakeBack') }).then(function (yes) {
      if (!yes) return null;
      var already = false;
      return root.DB.patch('driverreports', r.id, function (row) {
        if (row.status === 'cancelled') { already = true; return false; }
        if (!takeable(row)) return false;
        row.status = 'cancelled';
        row.resolvedAt = ctx.now();
      }).then(function (saved) {
        K.toast(W.t(saved || already ? 'meTaken' : 'meTooLate'));
        return Promise.resolve(ctx.load(['driverreports'])).then(function () { ctx.redraw(); });
      }).then(null, function () { K.toast(W.t('shNotSaved')); });
    });
  }

  /* The whole Me, as one string. o.ready: the stores have been read (the check-in button is drawn before: a person at a
     gate must not wait for a sync to check in, and Check in is the right default for a device that has not read
     `attendance` yet -- v2 checkedIn()). */
  function html(ctx, o) {
    o = o || {};
    var K = root.Kit, now = ctx.now(), cache = cacheOf(ctx), u = ctx.user || {};
    var failed = o.failed === undefined ? ui.failed : o.failed;
    var st = profileState(cache.attendance, u.id, now);
    var b = bus(cache, u), crew = crewOf(cache, u.id), coming = arriving(ctx);
    var role = u.role === 'conductor' ? W.t('roleConductor') : W.t('roleDriver');
    var sub = [fmtDate(now, { weekday: 'long' }), fmtDate(now, { day: 'numeric', month: 'long' })].filter(function (x) { return !!x; }).join(', ');
    var out = K.header({ title: String(u.name || ''), sub: (sub ? sub + ' · ' : '') + role, avatar: { id: u.id, name: u.name } });
    out += heroHtml(st, ctx, cache);
    if (failed) return '<div class="ct-screen me-screen">' + out + K.error({ title: W.t('meFailed'), act: 'meRetry' }) + '</div>';
    out += busHtml(b, coming);
    out += actionsHtml(ctx);
    out += weekHtml(cache.attendance, u.id, now, coming);
    if (root.NextMine) out += root.NextMine.html(ctx, crew, coming);     // their papers, and what is said about them
    out += reportsHtml(cache, u, crew, now);
    return '<div class="ct-screen me-screen">' + out + '</div>';
  }

  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensure(ctx) {
    var key = (ctx.user && ctx.user.id) || '';
    /* of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow), the same person's too */
    if (ui.key === key && ui.of === copyNow()) return;
    ui.key = key; ui.ready = false; ui.failed = false;
    var load = Promise.resolve(ctx.load(STORES)), mine = ui.of = copyNow();      // after the asking: that begins a new copy itself when another person's was open
    load.then(function () { if (ui.of !== mine) return; ui.ready = true; ctx.redraw(); },
      function () { if (ui.of !== mine) return; ui.failed = true; ctx.redraw(); });
  }

  /* Resolves { ok, kind, at } when the selfie sheet has closed. The record, and the redraw that shows it, are Profile's
     (its write goes through ctx.write). */
  function check(kind, ctx) {
    var P = root.Profile;
    if (!P) return Promise.resolve({ ok: false, kind: kind });
    return kind === 'out' ? P.checkOut(ctx) : P.checkIn(ctx);
  }

  var busy = false;
  function wire(el) {
    if (el.__meWired) return;
    el.__meWired = true;
    var K = root.Kit;
    K.on(el, 'meCheck', function (b) {
      if (busy) return;
      busy = true;
      var kind = b.getAttribute('data-kind') === 'out' ? 'out' : 'in';
      check(kind, cur.ctx).then(function () { busy = false; cur.ctx.redraw(); }, function () { busy = false; });
    });
    K.on(el, 'meReport', function (b) { cur.ctx.open('reportProblem', undefined, b); });
    K.on(el, 'meFuel', function (b) { cur.ctx.open('fuelEntry', undefined, b); });
    K.on(el, 'meTakeBack', function (b) { takeBack(cur.ctx, b.args); });
    K.on(el, 'meRetry', function () { ui.key = null; ui.failed = false; cur.ctx.redraw(); });
    if (root.NextMine) root.NextMine.wire(el, function () { return cur.ctx; });
  }

  function render(el, ctx) {
    cur.ctx = ctx;
    ensure(ctx);
    el.innerHTML = html(ctx);
    wire(el);
  }

  /* ===== Report a problem ==================================================================================== */

  /* v2/ui/photos.js shrinkPhoto(): long side to 900 px, JPEG ('' when the file will not decode). */
  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file), img = new root.Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height)), c = root.document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* The tick "not safe to drive": a row that is on or off, with a check mark when on. */
  function unsafeHtml(on) {
    var K = root.Kit;
    return '<div id="me-unsafe"><div class="ct-gap"></div><div class="k-group">' + K.row({ act: 'meUnsafe', title: W.t('meUnsafe'), sub: W.t('meUnsafeSub'),
      right: { html: on ? '<span class="ct-red">' + Icon('check', 20) + '</span>' : '' } })
      .replace('<button ', '<button aria-pressed="' + !!on + '" ') + '</div></div>';
  }

  function reportBody(st, ctx, cache) {
    var K = root.Kit, b = bus(cache, ctx.user), out = '';
    if (b) out += '<h3 class="me-rep-bus">' + esc(b.reg) + '</h3>';
    else {
      var pick = st.busId ? byId(ctx.rows('buses'), st.busId) : null;
      out += K.group({ head: W.t('meBus'), rows: [K.row({ act: 'meBusPick', title: W.t('meBus'), chevron: true,
        right: { html: '<span class="ct-val' + (pick ? '' : ' ct-val-empty') + '">' + esc(pick ? String(pick.regNo || pick.id) : W.t('meChooseBus')) + '</span>' } })] });
    }
    out += '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('meWhichPart')) + '</h2></div>' +
      K.chips({ id: 'meArea', on: st.area, items: AREAS.map(function (a) { return { id: a.key, label: W.t(a.word) }; }) });
    out += '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('meWrong')) + '</h2></div>' +
      '<div class="k-group"><textarea class="me-text" id="me-what" rows="4" placeholder="' + esc(W.t('meWrongPh')) + '">' + esc(st.text) + '</textarea></div>' + unsafeHtml(st.unsafe);
    out += '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('mePhoto')) + '</h2></div>' + K.photo({ id: 'me-photo', label: '' }) +
      '<p class="sh-err" id="me-bad" role="alert" hidden></p>';
    return out;
  }

  function reportSpec(args, ctx) {
    var K = root.Kit, st = { area: '', text: '', photo: '', busId: '', unsafe: false, working: false };
    var cache = cacheOf(ctx), r = reportReady(st);
    return {
      name: 'reportProblem', title: W.t('meReport'), detent: 'large', body: reportBody(st, ctx, cache),
      actions: [K.button({ label: W.t('send'), kind: 'primary', act: 'meSend', disabled: true, control: 'report-send', hint: r.hint })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var rr = reportReady(st), ok = rr.ok && !st.working, bt = el.querySelector('[data-act="meSend"]'), hint = el.querySelector('.k-hint');
          if (bt) { if (ok) bt.removeAttribute('aria-disabled'); else bt.setAttribute('aria-disabled', 'true'); }
          if (hint) hint.hidden = rr.ok;
        };
        K.on(el, 'meArea', function (b) { st.area = String(b.args); });
        K.on(el, 'meUnsafe', function () {
          st.unsafe = !st.unsafe;
          var box = el.querySelector('#me-unsafe');            // this row only: the words and the photo stay as they are
          if (box) box.outerHTML = unsafeHtml(st.unsafe);
        });
        K.on(el, 'meBusPick', function () {
          var buses = ctx.rows('buses').filter(function (x) { return x && !x._deleted; }).map(function (x) { return { id: String(x.id), title: String(x.regNo || x.id), sub: String(x.model || '') }; });
          K.picker({ title: W.t('meBus'), items: buses, search: true }).then(function (it) {
            if (!it) return;
            st.busId = it.id;
            var keep = st.text;
            h.update(reportBody(st, ctx, cacheOf(ctx)));
            var box = el.querySelector('#me-what'); if (box) box.value = keep;
            foot();
          });
        });
        el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'me-what') { st.text = ev.target.value; foot(); }
        });
        /* The photo is made small first, then uploaded; the data URL stands if the upload cannot be made, so a capture is
           never thrown away for want of signal (v2 me.js: the photo and its fallback). */
        el.addEventListener('change', function (ev) {
          if (!ev.target || ev.target.id !== 'me-photo') return;
          var file = ev.target.files && ev.target.files[0];
          if (!file) return;
          var box = ev.target;
          shrink(file, 900).then(function (data) {
            var bad = el.querySelector('#me-bad');
            if (!data) {                    // said, and the box emptied so the same picture can be chosen again
              box.value = '';
              if (bad) { bad.textContent = W.t('mePhotoBad'); bad.hidden = false; }
              return;
            }
            if (bad) bad.hidden = true;
            st.photo = data;
            var slot = el.querySelector('.k-photo-slot');
            if (slot) { slot.style.backgroundImage = 'url(' + data + ')'; slot.classList.add('me-has'); }
            foot();
            var s = root.Sync;
            if (s && typeof s.uploadPhoto === 'function') Promise.resolve(s.uploadPhoto(data)).then(function (url) { if (url) st.photo = url; }, function () { /* the data URL stands */ });
          });
        });
        K.on(el, 'meSend', function () {
          if (st.working || !reportReady(st).ok) return;
          st.working = true; foot();
          var bt = el.querySelector('[data-act="meSend"]');
          if (bt) bt.querySelector('span').textContent = W.t('meSending');
          var c = cacheOf(ctx), crew = crewOf(c, ctx.user && ctx.user.id);
          var rec = reportRecord({ id: uid('dr-'), crew: crew, user: ctx.user, area: st.area, text: st.text, photo: st.photo, at: ctx.now(), busId: st.busId, unsafe: st.unsafe });
          ctx.write('driverreports', rec).then(function () {
            var off = root.navigator && root.navigator.onLine === false;
            K.toast(W.t(off ? 'meSavedOffline' : 'reportSent'));
            h.close();
          }, function () {
            st.working = false;
            if (bt) bt.querySelector('span').textContent = W.t('send');
            foot();
            K.toast(W.t('meSendFailed'));
          });
        });
      }
    };
  }

  /* ===== Registration ======================================================================================== */

  if (typeof App !== 'undefined') {
    App.screen('me', {
      word: 'roleDriver', icon: 'person', render: render,
      controls: { addFuel: { id: 'me-addfuel', where: 'screen' } }
    });
    App.defineSheet('reportProblem', reportSpec);
  }

  var api = { bus: bus, week: week, reports: reports, areaWord: areaWord, reportRecord: reportRecord, reportReady: reportReady, check: check, html: html, _reset: function () { ui = { key: null, ready: false, failed: false }; busy = false; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
