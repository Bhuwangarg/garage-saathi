/* Saathi Next -- a road breakdown. Plain script, ES5; global NextBreakdown, the sheet `breakdown` and the bus sheet's
 * group. Words: prefix bd. No styles of its own (sheets.css sh-, floor.css fl-, counter.css ct- and me-text).
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 11, UX P5. Tests: test_next_breakdown.js (node),
 * test_next_supply_browser.js (Chrome).
 *
 * WHAT IT IS. The supervisor on shift writes down what failed on the road, from the bus's own sheet, and makes the job
 * card for it from the same place. The record is the old app's (v1 app.js, `breakdowns`), so both apps read one list,
 * with `createdAt` beside it: "Logged by {name}, 2 h ago" and the 12-hour line need when it was WRITTEN, and `at` is
 * when the bus stopped, which may be yesterday. A record of the old app has no createdAt, and there `at` stands in.
 *
 * WHAT IT NEVER DOES
 *   - It never moves the bus's own odometer. A km typed at the roadside is a note about that place; the bus's reading
 *     drives its service and its mileage, and is written where a reading is checked (parity UX section 5).
 *   - It deletes nothing.
 *   - It refuses nobody a second breakdown on one bus: it says that there is one, and opens it when asked.
 *
 * A SAVE OF A BREAKDOWN ALREADY LOGGED writes only what was changed here, onto the record read again at that moment:
 * a card linked on another phone while this one was open stays linked. */
var NextBreakdown = (function (root) {
  'use strict';

  W.register({
    bdTitle: { en: 'Breakdown', hi: 'ब्रेकडाउन' },
    bdWhat: { en: 'the breakdowns', hi: 'ब्रेकडाउन' },
    bdLog: { en: 'Log a breakdown', hi: 'ब्रेकडाउन दर्ज कीजिए' },
    bdHead: { en: 'Breakdowns, last 90 days', hi: 'ब्रेकडाउन, पिछले 90 दिन' },
    bdNone: { en: 'No breakdowns in 90 days', hi: '90 दिन में कोई ब्रेकडाउन नहीं' },
    bdLoggedBy: { en: 'Logged by {0}, {1}', hi: '{0} ने दर्ज किया, {1}' },
    bdRecent: { en: 'This bus has a breakdown logged {0}: {1}.', hi: 'इस बस का ब्रेकडाउन {0} दर्ज हुआ है: {1}।' },
    bdJobCard: { en: 'Job card', hi: 'जॉब कार्ड' },
    bdNoJob: { en: 'No job card', hi: 'जॉब कार्ड नहीं' },
    bdMakeJob: { en: 'Make the job card for this', hi: 'इसका जॉब कार्ड बनाइए' },
    bdWhatFailed: { en: 'What failed', hi: 'क्या खराब हुआ' },
    bdSysEngine: { en: 'Engine', hi: 'इंजन' },
    bdSysBrakes: { en: 'Brakes', hi: 'ब्रेक' },
    bdSysTyre: { en: 'Tyre', hi: 'टायर' },
    bdSysGearbox: { en: 'Gearbox', hi: 'गियरबॉक्स' },
    bdSysElectrical: { en: 'Electrical', hi: 'बिजली' },
    bdSysSuspension: { en: 'Suspension', hi: 'सस्पेंशन' },
    bdSysAc: { en: 'AC', hi: 'एसी' },
    bdSysFuel: { en: 'Fuel', hi: 'ईंधन' },
    bdSysOther: { en: 'Other', hi: 'अन्य' },
    bdWhatHappened: { en: 'What happened', hi: 'क्या हुआ' },
    bdDescHint: { en: 'e.g. clutch plate gave way on the Jaipur–Delhi run', hi: 'जैसे: जयपुर–दिल्ली रास्ते में क्लच प्लेट फेल' },
    bdWhen: { en: 'When', hi: 'कब' },
    bdDay: { en: 'Day', hi: 'दिन' },
    bdTime: { en: 'Time', hi: 'समय' },
    bdWhere: { en: 'Where', hi: 'कहाँ' },
    bdWhereHint: { en: 'e.g. NH48 near Shahpura', hi: 'जैसे: NH48, शाहपुरा के पास' },
    bdOdo: { en: 'Odometer, km', hi: 'ओडोमीटर (किमी)' },
    bdHours: { en: 'Hours off the road', hi: 'कितने घंटे बंद' },
    bdTowed: { en: 'Had to be towed', hi: 'टो करवाना पड़ा' },
    bdSave: { en: 'Save the breakdown', hi: 'ब्रेकडाउन दर्ज कीजिए' },
    bdSaveChanges: { en: 'Save the changes', hi: 'बदलाव दर्ज कीजिए' },
    bdNeedWhat: { en: 'Type what happened', hi: 'क्या हुआ यह बताइए' },
    bdNoChange: { en: 'Nothing has changed.', hi: 'कुछ नहीं बदला।' },
    bdBadOdo: { en: 'Type the km as a whole number.', hi: 'किमी पूरी संख्या में लिखिए।' },
    bdBadHours: { en: 'Type the hours as a number.', hi: 'घंटे संख्या में लिखिए।' },
    bdFuture: { en: 'That time is later than now.', hi: 'यह समय अभी आया नहीं।' },
    bdSaved: { en: 'Breakdown saved', hi: 'ब्रेकडाउन दर्ज हुआ' },
    bdChangesSaved: { en: 'Changes saved', hi: 'बदलाव दर्ज हुए' },
    bdGone: { en: 'This breakdown is no longer here.', hi: 'यह ब्रेकडाउन अब यहाँ नहीं है।' },
    bdHoursOff: { en: '{0} h off the road', hi: '{0} घंटे बंद' },
    bdTowedShort: { en: 'towed', hi: 'टो हुई' }
  });

  var MIN = 60000, HOUR = 3600000, DAY = 86400000;
  var RECENT = 12 * HOUR, SPAN = 90 * DAY, ROWS = 20, MOST_HOURS = 720;
  /* What is stored, in the order of the chips. The codes are the old app's. */
  var SYSTEMS = [['engine', 'bdSysEngine'], ['brakes', 'bdSysBrakes'], ['tyre', 'bdSysTyre'], ['gearbox', 'bdSysGearbox'],
    ['electrical', 'bdSysElectrical'], ['suspension', 'bdSysSuspension'], ['ac', 'bdSysAc'], ['fuel', 'bdSysFuel'], ['other', 'bdSysOther']];
  var STORES = ['breakdowns', 'jobcards', 'users'];
  var SOON = 1500, watched = {};                    // busId -> the timer that looks whether its rows are sent
  var opened = {};                                  // busId -> true once "Show n more" was tapped on its sheet

  function K() { return root.Kit; }
  function J() { return root.NextJob; }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function text(v) { return v === null || v === undefined || typeof v === 'object' ? '' : String(v).replace(/^\s+|\s+$/g, ''); }
  function live(l) { return (Array.isArray(l) ? l : []).filter(function (x) { return x && !x._deleted; }); }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function nothing() { /* the bus sheet is drawn again as a whole when the first copy is here (fleet.js asks for that) */ }

  /* A read that failed leaves an empty list and the store's name (v2/cache.js unread): no rows is not "none". */
  function unread(store) {
    var C = root.Cache;
    try { return !!(C && C.unread && C.unread().indexOf(store) >= 0); } catch (e) { return false; }
  }
  function here(store) { return Array.isArray(cacheNow()[store]) && !unread(store); }

  /* ===== Pure rules (tested in node) ======================================================================= */

  function systemAt(code) { for (var i = 0; i < SYSTEMS.length; i++) if (SYSTEMS[i][0] === code) return i; return -1; }
  /* What failed, in words. A code nobody knows is Other: a stored code is never shown to a person. */
  function systemWord(code) { var i = systemAt(code); return tt(SYSTEMS[i < 0 ? SYSTEMS.length - 1 : i][1]); }

  /* "brakes, engine": what failed in these breakdowns, the most frequent first, then as the chips stand. Lower case in
     English, inside a sentence; AC stays AC. */
  function systemsText(list) {
    var n = SYSTEMS.map(function () { return 0; });
    (list || []).forEach(function (b) { var i = systemAt(b && b.system); n[i < 0 ? n.length - 1 : i]++; });
    return SYSTEMS.map(function (s, i) { return i; }).filter(function (i) { return n[i] > 0; })
      .sort(function (a, b) { return n[b] - n[a] || a - b; })
      .map(function (i) {
        var w = tt(SYSTEMS[i][1]);
        return W.lang() === 'hi' || SYSTEMS[i][0] === 'ac' ? w : w.toLowerCase();
      }).join(', ');
  }

  /* "Brakes: pedal went soft near Shahpura" */
  function lineOf(b) { var what = text(b.description); return systemWord(b.system) + (what ? ': ' + what : ''); }

  function loggedAt(b) { var c = num(b.createdAt); return c !== null ? c : num(b.at); }

  /* The bus's breakdowns of the last 90 days, newest first. */
  function ofBus(list, busId, now) {
    return live(list).filter(function (b) { return String(b.busId) === String(busId) && num(b.at) !== null && b.at >= now - SPAN; })
      .sort(function (a, b) { return b.at - a.at || (String(a.id) < String(b.id) ? -1 : 1); });
  }

  /* The newest one of this bus written down in the last 12 hours, or null. */
  function recentOf(list, busId, now) {
    var best = null;
    live(list).forEach(function (b) {
      var at = loggedAt(b);
      if (String(b.busId) === String(busId) && at !== null && at >= now - RECENT && at <= now + MIN && (!best || at > loggedAt(best))) best = b;
    });
    return best;
  }

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function dayIn(ts) { var d = new Date(ts); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  function timeIn(ts) { var d = new Date(ts); return two(d.getHours()) + ':' + two(d.getMinutes()); }
  /* The moment the two boxes say, or null when they say none. A year before 2000 is a year half typed. */
  function momentOf(day, time) {
    var a = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day), b = /^(\d\d):(\d\d)/.exec(time);
    if (!a || !b || Number(a[1]) < 2000) return null;
    return num(new Date(Number(a[1]), Number(a[2]) - 1, Number(a[3]), Number(b[1]), Number(b[2])).getTime());
  }
  /* A Hindi keyboard types its own digits. */
  function latin(s) { return text(s).replace(/[\u0966-\u096f]/g, function (c) { return String(c.charCodeAt(0) - 0x966); }); }

  /* The form of a record; of null, a blank one that begins now. The old app stored an empty odometer or hours as 0. */
  function formOf(rec, now) {
    if (!rec) return { system: '', what: '', day: dayIn(now), time: timeIn(now), place: '', odo: '', hours: '', towed: false };
    var at = num(rec.at), odo = Number(rec.odometer) || 0, h = rec.downtimeHours === '' || typeof rec.downtimeHours === 'boolean' ? null : rec.downtimeHours;
    var hours = h === null || h === undefined || !isFinite(Number(h)) || (Number(h) === 0 && !odo) ? '' : String(Number(h));
    return { system: rec.system ? (systemAt(rec.system) < 0 ? 'other' : rec.system) : '', what: text(rec.description),
      day: at === null ? '' : dayIn(at), time: at === null ? '' : timeIn(at), place: text(rec.place),
      odo: odo > 0 ? String(odo) : '', hours: hours, towed: rec.towed === true };
  }

  /* What was typed, read against the form it began as: `set` has only the record's fields that changed (all of them for
     a new one, `rec` null), `bad` the word for each box that cannot be saved. A box of the When group left empty keeps
     what it began with: a breakdown always has a time. */
  function readForm(f, base, rec, now) {
    var set = {}, bad = {}, all = !rec;
    function differs(k) { return all || text(f[k]) !== text(base[k]); }
    if (all || f.system !== base.system) set.system = f.system || 'other';
    if (differs('what')) set.description = text(f.what);
    if (differs('day') || differs('time')) {
      var at = momentOf(text(f.day) || base.day, text(f.time) || base.time);
      if (at === null) at = momentOf(base.day, base.time);
      if (at !== null && Math.floor(at / MIN) > Math.floor(now / MIN)) bad.when = 'bdFuture';
      else if (at !== null && (all || Math.floor(at / MIN) !== Math.floor((num(rec.at) || 0) / MIN))) set.at = at;
    }
    if (differs('place')) set.place = text(f.place);
    if (differs('odo')) {
      var km = latin(f.odo).replace(/[,\s]/g, '');
      if (!km) set.odometer = null;
      else if (/^\d{1,9}$/.test(km) && Number(km) > 0) set.odometer = Number(km);
      else bad.odo = 'bdBadOdo';
    }
    if (differs('hours')) {
      var h = latin(f.hours).replace(/\s/g, '');
      if (!h) set.downtimeHours = null;
      else if (/^(\d+(\.\d*)?|\.\d+)$/.test(h) && Number(h) <= MOST_HOURS) set.downtimeHours = Number(h);
      else bad.hours = 'bdBadHours';
    }
    if (all || f.towed !== base.towed) set.towed = f.towed === true;
    return { set: set, bad: bad };
  }
  function sameForm(a, b) {
    return a.system === b.system && a.towed === b.towed && ['what', 'day', 'time', 'place', 'odo', 'hours'].every(function (k) { return text(a[k]) === text(b[k]); });
  }

  /* The job card of a breakdown: the card; { id } alone while the cards are not all here to look in; null for none, or
     for one that is no longer there. */
  function cardOf(b, cards, whole) {
    var id = text(b && b.jobId);
    if (!id) return null;
    for (var i = 0; i < cards.length; i++) if (cards[i] && String(cards[i].id) === id && !cards[i]._deleted) return cards[i];
    return whole ? null : { id: id };
  }

  function newId() { return 'bd-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36); }

  /* ===== The bus sheet's group ============================================================================= */

  function dayText(ts, now) { return K().day(ts, new Date(ts).getFullYear() !== new Date(now).getFullYear()); }
  function muted(s) { return K().row({ title: { html: '<span class="k-muted">' + esc(s) + '</span>' } }); }
  function pendingOf() {
    var Sy = root.Sync;
    try { return (Sy && Sy.pendingIds ? Sy.pendingIds('breakdowns') : []).map(String); } catch (e) { return []; }
  }

  function busRow(b, card, waits, now) {
    var h = Number(b.downtimeHours), parts = [dayText(b.at, now), text(b.place)];
    if (isFinite(h) && h > 0) parts.push(tt('bdHoursOff', [h]));
    if (b.towed === true) parts.push(tt('bdTowedShort'));
    if (waits) parts.push(tt('shNotSent'));
    return K().row({
      act: 'slot', args: { sheet: 'breakdown', args: { id: String(b.id) } }, title: lineOf(b),
      sub: { html: '<span class="sh-wrap">' + esc(parts.filter(Boolean).join(' \u00b7 ')) + '</span>' },
      right: { html: card ? K().badge(tt('bdJobCard'), 'green') : K().badge(tt('bdNoJob'), 'grey') }, chevron: true
    });
  }

  function groupHtml(ctx, busId) {
    var now = ctx.now(), coming = ctx.arriving ? ctx.arriving(nothing) : '', c = cacheNow();
    var rows = [K().row({ act: 'slot', args: { sheet: 'breakdown', args: { busId: busId } }, icon: { name: 'plus', tone: 'grey' },
      title: { html: '<span class="ct-tint">' + esc(tt('bdLog')) + '</span>' }, control: 'bus-breakdown-log' })];
    var list = ofBus(c.breakdowns, busId, now), more = opened[busId] ? 0 : list.length - ROWS;
    if (!list.length) {
      rows.push(muted(unread('breakdowns') ? tt('shCouldNot', [tt('bdWhat')]) : (coming || (here('breakdowns') ? tt('bdNone') : tt('kitLoading')))));
    } else {
      var shown = more > 0 ? list.slice(0, ROWS) : list, waits = pendingOf(), want = {}, cards = [];
      shown.forEach(function (b) { if (b.jobId) want[String(b.jobId)] = true; });
      (c.jobcards || []).forEach(function (j) { if (j && want[j.id]) cards.push(j); });      // the store once, not once a row
      shown.forEach(function (b) { rows.push(busRow(b, cardOf(b, cards, here('jobcards') && !coming), waits.indexOf(String(b.id)) >= 0, now)); });
      if (more > 0) rows.push(K().row({ act: 'bdMore', args: busId, title: tt('shMore', [more]) }));
      if (coming) rows.push(muted(coming));
    }
    return K().group({ head: tt('bdHead'), rows: rows });
  }

  /* fleet.js busSpec draws this under the bus's History. '' for a login that may not log a breakdown. */
  function busGroup(ctx, bus) {
    if (!bus || !ctx.can('logIncident')) return '';
    return '<div data-bd-bus="' + esc(bus.id) + '">' + groupHtml(ctx, String(bus.id)) + '</div>';
  }

  /* The group again, wherever this bus's sheet stands: under the breakdown on a phone. */
  function groupsOf(busId) {
    var doc = root.document, all = doc && doc.querySelectorAll ? doc.querySelectorAll('[data-bd-bus]') : [];
    return Array.prototype.filter.call(all, function (n) { return n.getAttribute('data-bd-bus') === String(busId); });
  }
  function paintBus(ctx, busId) {
    groupsOf(busId).forEach(function (n) { n.innerHTML = groupHtml(ctx, String(busId)); });
    watch(ctx, String(busId));
  }

  /* "Not sent yet" goes when it is sent, which nothing tells a sheet: while a row of this bus says it, the list of what
     waits is looked at again (it is in memory), and the group is drawn once it is another one. Not under a press. */
  function waiting(ctx, busId) {
    var p = pendingOf();
    return p.length ? ofBus(cacheNow().breakdowns, busId, ctx.now()).filter(function (b) { return p.indexOf(String(b.id)) >= 0; }).length : 0;
  }
  function watch(ctx, busId) {
    var n = waiting(ctx, busId);
    if (!n || watched[busId]) return;
    watched[busId] = setTimeout(function () {
      watched[busId] = 0;
      if (!groupsOf(busId).length) return;
      if (waiting(ctx, busId) === n) watch(ctx, busId);
      else K().afterPress(function () { paintBus(ctx, busId); });
    }, SOON);
  }

  /* fleet.js calls this when the bus sheet opens, and the desk again each time it comes back to it. */
  function wireBus(h, ctx, bus) {
    if (!bus || !ctx.can('logIncident')) return;
    var id = String(bus.id);
    function paint() { paintBus(ctx, id); }
    K().on(h.el, 'bdMore', function () { opened[id] = true; paint(); });
    if (here('breakdowns') && here('jobcards')) { paint(); return; }      // drawn on the desk from the body it had at first
    Promise.resolve(ctx.load(['breakdowns', 'jobcards'])).then(paint, paint);
  }

  /* ===== The sheet ========================================================================================= */

  /* The number of the card made for a breakdown, written on it. It runs after the sheet has gone (parity UI 11.2), so it
     reads the record again. A card somebody else linked meanwhile stays, if it is still there. */
  function linkCard(ctx, id, cardId) {
    var D = root.DB;
    return Promise.resolve(D.get('breakdowns', id)).then(function (b) {
      if (!b || b._deleted || String(b.jobId) === String(cardId)) return null;
      return Promise.resolve(b.jobId ? D.get('jobcards', b.jobId) : null).then(function (other) {
        if (other && !other._deleted) return null;
        b.jobId = String(cardId);
        return ctx.write('breakdowns', b);
      }).then(function () { paintBus(ctx, b.busId); });
    }).catch(function () { K().toast(tt('shNotSaved')); });
  }

  function breakdownSpec(args, ctx) {
    var KT = K(), a = args || {};
    if (!ctx.can('logIncident')) {
      return { name: 'breakdown', title: tt('bdTitle'), detent: 'medium', body: KT.empty({ icon: 'lock', title: tt('shNoOpen'), sub: tt('shAsk') }) };
    }
    /* rec: the breakdown as last read, null for a new one. base: the form it began as. form: as typed now. id: made once
       for a new one, so a save tried again after a failure is the same breakdown. */
    var st = { id: a.id ? String(a.id) : null, busId: a.busId ? String(a.busId) : '', fresh: newId(), rec: null, base: null, form: null, saving: false, failed: false };
    var hh = null;

    function find(id) { return live(cacheNow().breakdowns).filter(function (b) { return String(b.id) === String(id); })[0] || null; }
    function coming() { return ctx.arriving ? ctx.arriving(arrived) : ''; }
    function begin(rec) {
      st.rec = rec;
      if (rec) { st.id = String(rec.id); st.busId = text(rec.busId); }
      st.base = formOf(rec, ctx.now());
      st.form = formOf(rec, ctx.now());
    }
    if (!st.id) { if (st.busId) begin(null); } else if (find(st.id)) begin(find(st.id));

    /* The part above the form: the bus, who logged it, what else was logged, the job card. Drawn again by itself when the
       lists change, so nothing typed under it is touched. */
    function topHtml() {
      var c = cacheNow(), now = ctx.now(), rec = st.rec, wait = coming();
      var out = KT.group({ rows: [KT.row({ title: tt('flJBus'), right: { text: J().regOf(live(c.buses), st.busId) } })] });
      if (!rec) {
        var r = recentOf(c.breakdowns, st.busId, now);
        if (r) {
          out += '<p class="fl-warn">' + esc(tt('bdRecent', [KT.ago(loggedAt(r), now), systemWord(r.system)])) + '</p>' +
            KT.group({ rows: [KT.row({ act: 'bdOpenRecent', args: String(r.id), title: { html: '<span class="fl-tinttext">' + esc(tt('flJOpenIt')) + '</span>' }, chevron: true })] });
        }
        return out;
      }
      var who = rec.reportedBy ? J().nameOf(live(c.users), rec.reportedBy) : '', at = loggedAt(rec);
      if (who) out += '<p class="sh-fact">' + esc(tt('bdLoggedBy', [who, at === null ? '' : KT.ago(at, now)]).replace(/,\s*$/, '')) + '</p>';
      var card = cardOf(rec, c.jobcards || [], here('jobcards') && !wait);
      out += '<div class="sh-gap"></div>';
      if (card) out += KT.group({ rows: [KT.row({ act: 'bdJob', args: String(card.id), title: tt('bdJobCard'), sub: text(card.problem) || undefined, chevron: true })] });
      else if (ctx.can('addJob')) out += '<div class="ct-more">' + KT.button({ label: tt('bdMakeJob'), kind: 'secondary', act: 'bdMakeJob', control: 'breakdown-makejob' }) + '</div>';
      return out;
    }
    function chipsHtml() {
      return KT.chips({ id: 'bdSys', on: st.form.system, items: SYSTEMS.map(function (s) { return { id: s[0], label: tt(s[1]) }; }) });
    }
    function err(id) { return '<p class="sh-err" id="' + id + '" role="alert" hidden></p>'; }
    function body() {
      if (!st.form) {
        if (st.failed) return KT.error({ title: tt('shCouldNot', [tt('bdWhat')]), act: 'bdRetry' });
        if (st.id && (coming() || !here('breakdowns'))) return KT.skeleton(4);
        return KT.empty({ icon: 'warning', title: tt('bdGone') });
      }
      var f = st.form;
      return '<div id="bd-top">' + topHtml() + '</div>' +
        '<p class="fl-lab-t">' + esc(tt('bdWhatFailed')) + '</p><div id="bd-sys">' + chipsHtml() + '</div>' +
        '<p class="fl-lab-t">' + esc(tt('bdWhatHappened')) + '</p><div class="k-group"><textarea class="me-text" id="bd-what" rows="3" maxlength="500" aria-label="' +
          esc(tt('bdWhatHappened')) + '" placeholder="' + esc(tt('bdDescHint')) + '">' + esc(f.what) + '</textarea></div>' +
        KT.group({ head: tt('bdWhen'), rows: [KT.field({ id: 'bd-day', label: tt('bdDay'), type: 'date', value: f.day }), KT.field({ id: 'bd-time', label: tt('bdTime'), type: 'time', value: f.time })] }) + err('bd-e-when') +
        '<div class="sh-gap"></div>' +
        KT.group({ rows: [KT.field({ id: 'bd-place', label: tt('bdWhere'), stack: true, maxlength: 80, placeholder: tt('bdWhereHint'), value: f.place })] }) +
        '<div class="sh-gap"></div>' +
        KT.group({ rows: [KT.field({ id: 'bd-odo', label: tt('bdOdo'), inputmode: 'numeric', maxlength: 12, value: f.odo }), KT.field({ id: 'bd-hours', label: tt('bdHours'), inputmode: 'decimal', maxlength: 8, value: f.hours })] }) + err('bd-e-odo') + err('bd-e-hours') +
        '<label class="fl-switch"><input type="checkbox" id="bd-towed"' + (f.towed ? ' checked' : '') + '><span>' + esc(tt('bdTowed')) + '</span></label>';
    }

    /* Why Save cannot be tapped, in words, or ''. */
    function need() {
      if (!text(st.form.what)) return tt('bdNeedWhat');
      return st.rec && sameForm(st.form, st.base) ? tt('bdNoChange') : '';
    }
    function foot() {
      if (!st.form) { J().setFooter(hh, ''); return; }
      var why = st.saving ? '' : need();
      J().setFooter(hh, KT.button({ label: st.saving ? tt('shSaving') : tt(st.rec ? 'bdSaveChanges' : 'bdSave'), kind: 'primary', act: 'bdSave', disabled: st.saving || !!why, hint: why, control: 'breakdown-save' }), 1);
    }
    function box(id) { return hh && hh.el ? hh.el.querySelector('#' + id) : null; }
    function read() {
      [['what', 'bd-what'], ['day', 'bd-day'], ['time', 'bd-time'], ['place', 'bd-place'], ['odo', 'bd-odo'], ['hours', 'bd-hours']].forEach(function (p) { var n = box(p[1]); if (n) st.form[p[0]] = n.value; });
      var t = box('bd-towed');
      if (t) st.form.towed = !!t.checked;
    }
    function draw() {
      if (!hh || !hh.el) return;
      hh.update(body());
      var d = box('bd-day');
      if (d) { d.setAttribute('max', dayIn(ctx.now())); d.setAttribute('min', '2000-01-01'); }
      foot();
    }
    function paintTop() { var t = box('bd-top'); if (t) t.innerHTML = topHtml(); }
    /* The lists were read, or the rest of the first copy is here. */
    function arrived() {
      if (st.form) { paintTop(); return; }
      if (st.id && find(st.id)) begin(find(st.id));
      draw();
    }
    function says(errs) {
      var first = null;
      [['when', 'bd-e-when', 'bd-day'], ['odo', 'bd-e-odo', 'bd-odo'], ['hours', 'bd-e-hours', 'bd-hours']].forEach(function (x) {
        var p = box(x[1]), n = box(x[2]), word = errs[x[0]];
        if (p) { p.textContent = word ? tt(word) : ''; p.hidden = !word; }
        if (n) { if (word) { n.setAttribute('aria-invalid', 'true'); n.setAttribute('aria-describedby', x[1]); if (!first) first = n; } else n.removeAttribute('aria-invalid'); }
      });
      if (first && first.focus) first.focus();
    }
    function changed() { hh.dirty(!sameForm(st.form, st.base)); foot(); }
    /* What was typed goes with a step away from this form, so it is asked first, in the kit's own words. */
    function leaving(go) {
      read();
      if (sameForm(st.form, st.base)) { go(); return; }
      KT.dialog({ title: tt('kitDiscardTitle'), body: tt('kitDiscardMsg'), ok: tt('kitDiscard'), cancel: tt('kitKeepEditing'), danger: true }).then(function (yes) { if (yes) go(); });
    }

    function save() {
      if (st.saving) return;
      read();
      if (need()) return;
      var was = JSON.stringify(st.form), got = readForm(st.form, st.base, st.rec, ctx.now()), D = root.DB, fresh = !st.rec;
      says(got.bad);
      if (Object.keys(got.bad).length) return;
      st.saving = true;
      foot();
      var going = fresh ? Promise.resolve({ id: st.fresh, busId: st.busId, jobId: null, reportedBy: ctx.user && ctx.user.id ? ctx.user.id : null, createdAt: ctx.now() })
        : Promise.resolve(D.get('breakdowns', st.id));
      going.then(function (cur) {
        if (!cur || cur._deleted) return null;
        Object.keys(got.set).forEach(function (k) { cur[k] = got.set[k]; });
        return ctx.write('breakdowns', cur).then(function () { return cur; });
      }).then(function (rec) {
        st.saving = false;
        if (!rec) { KT.toast(tt('bdGone')); foot(); return; }      // what was typed stays to be read
        KT.toast(tt(offline() ? 'shSavedPhone' : (fresh ? 'bdSaved' : 'bdChangesSaved')));
        paintBus(ctx, st.busId);
        read();
        var typed = JSON.stringify(st.form) === was ? null : st.form;      // typed while it was being saved
        begin(rec);
        if (typed) st.form = typed;
        hh.dirty(!!typed);
        /* Drawn again as the breakdown just logged, from its top, where "Make the job card for this" now is. Not under a
           press (kit.js afterPress). */
        KT.afterPress(function () {
          if (!hh.el) return;
          if (typed) read();
          draw();
          if (!fresh || typed) return;
          var b = hh.el.querySelector('.k-sheet-body'), t = hh.el.querySelector('.k-sheet-title');
          if (b) b.scrollTop = 0;
          if (t && t.focus) t.focus({ preventScroll: true });
        });
      }).catch(function () { st.saving = false; KT.toast(tt('shNotSaved')); foot(); });
    }

    /* The breakdown closes and the new card's form takes its place 300ms later: the kit keeps two sheets at most, and one
       opened in the breath another closes in has its history entry undone (counter.js swap). */
    function makeJob() {
      var b = st.rec, id = String(b.id), h = hh;
      h.close();
      setTimeout(function () {
        ctx.open('newJob', { busId: st.busId, problem: lineOf(b), priority: 'high', onDone: function (cardId) { linkCard(ctx, id, cardId); } });
      }, 300);
    }

    function load() {
      Promise.resolve(ctx.load(STORES)).then(function () { st.failed = !!(st.id && !st.form && unread('breakdowns')); arrived(); },
        function () { st.failed = true; arrived(); });
    }

    return {
      name: 'breakdown', title: tt('bdTitle'), detent: 'large', body: body(),
      onOpen: function (h) {
        hh = h;
        var el = h.el;
        el.addEventListener('input', function () { if (st.form) { read(); changed(); } });
        KT.on(el, 'bdSys', function (b) {
          if (!st.form) return;
          st.form.system = st.form.system === String(b.args) ? '' : String(b.args);
          /* the kit marks a tapped chip as the one that is on, and here a second tap turns it off: the row is drawn again */
          var s = box('bd-sys');
          s.innerHTML = chipsHtml();
          var n = s.querySelector('[data-args="' + String(b.args) + '"]');
          if (n) n.focus({ preventScroll: true });
          changed();
        });
        KT.on(el, 'bdOpenRecent', function (b) {
          leaving(function () {
            var r = find(b.args);
            if (!r) { paintTop(); return; }
            begin(r);
            h.dirty(false);
            draw();
            var o = h.el.querySelector('.k-sheet-body');
            if (o) o.scrollTop = 0;
          });
        });
        KT.on(el, 'bdJob', function (b) { ctx.open('job', { id: String(b.args) }, b); });
        KT.on(el, 'bdMakeJob', function () { if (!st.saving) leaving(makeJob); });
        KT.on(el, 'bdSave', save);
        KT.on(el, 'bdRetry', function () { st.failed = false; draw(); load(); });
        draw();
        if (st.form && !sameForm(st.form, st.base)) h.dirty(true);
        if (!STORES.every(here)) load();
      }
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('breakdown', breakdownSpec, { logIncident: { id: 'breakdown-save', where: 'sheet:breakdown' } });
  }

  var api = { busGroup: busGroup, wireBus: wireBus, systemWord: systemWord, systemsText: systemsText, formOf: formOf, readForm: readForm,
    recentOf: recentOf, ofBus: ofBus, cardOf: cardOf, linkCard: linkCard, momentOf: momentOf, ROWS: ROWS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
