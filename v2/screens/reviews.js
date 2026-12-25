/* Garage Saathi v2 — screen #11, Reviews. Plain script, no module system.
 * Test: test_v2_reviews.js. Spec: docs/v2/plan/screens-money-people.md §3.
 *
 * "Which crew member did this passenger mean, and whose fault was it?" Three
 * things live here: the passenger reviews redBus wrote, the complaint cases,
 * and the typed-name queue that decides who a review is about at all.
 *
 * THIS IS THE OFFICE LOGIN'S WHOLE APP, NEARLY. The office reaches four
 * screens and exists for this one (`v2-ux.md §4.1` #11), which is why the
 * scoping below is written out rather than left to `Caps`: it has been wrong
 * twice, both times by a redaction rule rather than by a missing capability.
 *
 *   db6101f  the office received NO REVIEWS AT ALL, because one check gated the
 *            review stores and the crew documents together. The login whose
 *            only job is reading reviews got what a driver's phone gets.
 *   §18      and then, for a year, every office figure read zero: `redact_for`
 *            stripped `boardAt`, and a date is what every count, every
 *            scorecard and the trace itself are computed from. "Last 7 days 0"
 *            reads as "no complaints". That is the defect, not the dash.
 *
 * SO THIS SCREEN NEVER DRAWS A ZERO IT CANNOT STAND BEHIND. Nothing on it is
 * counted from a date on the device any more: who a review is about, the
 * Conflict and Untraced filters and every person's figures are the server's
 * trace (round 6b, GET /crew/reviews), ABSENT while it is on its way rather
 * than drawn as nought. A row's date is the review's own boarding time, else
 * the day the server's answer gives; a review whose date cannot be read shows
 * the dash, because unknown is the value. Every login that reads this screen
 * is sent the journey's date: the office's copies carry `boardAt` and `doj` as
 * the live server sends them (`v2_perms.py` FIELD_REDACT; `test_office.py`
 * holds it), and the old app's office home and Reviews are worked out from
 * them. Round 6b took them off the office once and blanked those screens; the
 * audit sent it back (round 6b returned, point 1). Whether the office should be
 * sent the date at all is `DECISIONS.md §18`, the owner's question, and while
 * the old app is live it cannot be taken away.
 *
 * AND IT NEVER NAMES A JOURNEY. No PNR, no ticket id, no seat, no fare, no
 * board point, no date of journey, for ANY role — §3.1's review sheet has no
 * journey block and this file reads no `itslookup`. A desk reading crew
 * performance has no business holding a passenger's travel record, and a
 * control that is absent cannot leak. For the office, where the server has
 * taken those fields out of the record, one line says so at the bottom of the
 * review so a reader stops looking rather than believing the data failed.
 *
 * 4,000 ROWS, WINDOWED, AND THAT IS A MEASUREMENT. `DECISIONS.md §20`: 2,384
 * rows drawn whole cost 410–619 ms on an i9 with sixteen cores, against 7–19 ms
 * windowed. The office runs Core 2 Duos, commonly five to ten times slower, so
 * the whole draw is plausibly seconds there. The list is therefore the ONE-LINE
 * `.v2row` and it windows on `rows × --row-h`, computed from the token and
 * never measured. The consequence the reader has to accept (§3.5): the reason
 * does not fit in the row. It is in the opened review, where there is room for
 * the passenger's words and Claude's evidence.
 *
 * ONE DELEGATED LISTENER, returning early on
 * `closest('input, select, textarea, label, .num')` BEFORE it reads [data-act]
 * or [data-nav] — the search field and the note sheet are both form controls on
 * this screen, and predeploy-gate.sh:1416 checks the ordering statically.
 */
(function (root) {
  'use strict';

  var ID = 'reviews';

  /* The window. 200 rows in the DOM at a time, the number §3.1's count line
   * states out loud, and the number §20 measured as comfortable (~43 ms on the
   * i9 against a 250 ms placeholder). Over the window the list does not cap —
   * it scrolls — because a cap of 200 on a list somebody searches is a list
   * that hides the answer (§3.5). */
  var WINDOW = 200;
  var OVERSCAN = 20;                 // rows kept drawn either side of the window

  /* Claude's own high-confidence picks are the only ones a group confirm will
   * take, and `conf` of anything less puts "Choose the crew member" in the
   * primary button instead. A confident wrong guess that takes one tap to
   * accept is worse than no guess (§3.3). */
  var HIGH = 'high';

  var FIELDS = 'input, select, textarea, label, .num';

  var TABS = ['reviews', 'complaints', 'names'];
  var FILTERS = ['all', 'low', 'conflict', 'untraced'];
  var DATED_FILTERS = ['conflict', 'untraced'];   // computed from a boarding time

  var WORDS = {
    /* The screen's one name, under the id the frame and the nav read
     * (`Caps.SCREENS.reviews.word`), so the nav label, the header and More are
     * one word and not three synonyms. */
    scReviews: { en: 'Reviews', hi: 'रिव्यू' },                 // FROM i18n-hi.js line 85 (coReviewsWord)

    rvTabReviews: { en: 'Reviews', hi: 'रिव्यू' },               // FROM i18n-hi.js line 325 (rvTabReviews)
    rvTabComplaints: { en: 'Complaints', hi: 'शिकायतें' },       // FROM i18n-hi.js line 325 (rvTabComplaints)
    rvTabNames: { en: 'Names to confirm', hi: '' },
    rvAll: { en: 'All', hi: 'सभी' },                            // FROM i18n-hi.js line 325 (rvAll)
    rvLow: { en: 'Low (1–2 stars)', hi: '' },                   // v1's rvLow is 1-3 stars: a different filter, not reused
    rvConflict: { en: 'Conflict', hi: 'फ़र्क' },                 // FROM i18n-hi.js line 325 (rvConflict)
    rvUntraced: { en: 'Untraced', hi: 'बस पता नहीं' },           // FROM i18n-hi.js line 325 (rvUnresolved)
    rvSearch: { en: 'Find a bus, a name or a word', hi: '' },

    /* The twelve short month names as ONE value. Twelve ids would be twelve
     * separate things for the one Hindi speaker on this project to miss
     * (`DECISIONS.md §21`); one string is one translation, and the row's date
     * is `rvDate` so Hindi word order is not English word order. */
    rvMonths: { en: 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec', hi: '' },
    rvDate: { en: '{d} {mon}', hi: '' },
    rvStars: { en: { one: '{n} star', other: '{n} stars' }, hi: '' },
    rvStarUnit: { en: 'star', hi: '' },
    /* Round 6b (item 5): every review is reached by scrolling; the window is how it is drawn, not a cap. */
    rvCount: { en: '{total} reviews. Scroll for more, or narrow with a filter.', hi: '{total} रिव्यू। और देखने के लिए नीचे जाएँ, या फ़िल्टर से छाँटें।' },  // NEW

    /* Round 6b (item 6): the bus by its number, never an internal id ("service r-3"). */
    rvHead: { en: 'Bus {reg} · {route}', hi: 'बस {reg} · {route}' },  // CHANGED: बस from the glossary
    rvHeadNoBus: { en: 'No bus traced · {route}', hi: 'बस का पता नहीं · {route}' },  // NEW
    rvCrew: { en: 'Crew: {who}', hi: '' },
    rvSeatDriver: { en: 'driver', hi: 'ड्राइवर' },               // FROM i18n-hi.js line 230 (roleDriver)
    rvSeatConductor: { en: 'conductor', hi: 'कंडक्टर' },         // FROM i18n-hi.js line 230 (roleConductor)

    rvReading: { en: "Claude's reading, not a finding.", hi: '' },
    rvFault: { en: 'Fault: {who}', hi: '' },
    rvSafety: { en: 'Safety: {yn}', hi: '' },
    rvYes: { en: 'yes', hi: 'हाँ' },
    rvNo: { en: 'no', hi: 'नहीं' },
    rvSeverity: { en: 'Severity {n} of 3', hi: '' },
    rvWhy: { en: 'Why: {text}', hi: '' },
    rvNotRead: { en: 'Claude has not read this one yet', hi: '' },

    rvConfirmOne: { en: 'Yes, {name}', hi: '' },
    rvSomeoneElse: { en: 'Someone else', hi: '' },
    rvNotPerson: { en: 'Not a person', hi: '' },
    rvChoose: { en: 'Choose the crew member', hi: '' },
    rvByClaude: { en: 'Decided by Claude', hi: '' },
    /* The brief's one addition to §3.8, and the reason is in §3.3: one tap
     * spreads a wrong attribution, and `rbalias.history` makes it reversible —
     * so the way back has to be in front of the reader rather than inferred
     * from a badge. One sentence, no new control. */
    rvChangeable: { en: 'A row that Claude decided can be changed here.', hi: '' },
    rvGroup: { en: 'Confirm {n} high-confidence names on {reg}', hi: '' },
    rvLeft: { en: '{n} left on this bus', hi: '' },
    rvEvidence: { en: 'Claude: {name} — {n} nights on this bus', hi: '' },

    rvWriteSaid: { en: 'Write what was said', hi: '' },
    rvLogIncident: { en: 'Log an incident', hi: '' },
    rvWrongCrew: { en: 'This is the wrong crew member', hi: '' },
    rvNoteLabel: { en: 'Office record. {name} never sees this.', hi: '' },
    rvNoteOnce: { en: 'Once saved, this cannot be changed or deleted. Author and time are recorded.', hi: '' },
    rvNoteText: { en: 'What was said', hi: '' },
    rvIncidentWhat: { en: 'What happened', hi: '' },
    /* The four kinds v1 already records. A fifth would be a new value in a
     * field v1 reads to apply a penalty, which is a record-shape change in all
     * but name, so the list is transcribed and not extended. */
    rvIncKind: { en: 'What kind?', hi: '' },
    rvIncScratch: { en: 'Scratch', hi: '' },
    rvIncDent: { en: 'Dent', hi: '' },
    rvIncHarsh: { en: 'Harsh braking', hi: '' },
    rvIncAccident: { en: 'Accident', hi: '' },
    rvSave: { en: 'Save', hi: '' },
    rvSaving: { en: 'Saving...', hi: '' },
    rvSavingN: { en: 'Saving {n}...', hi: '' },
    rvNotSavedYet: { en: 'Not saved until you press Save', hi: '' },

    rvOfficeLine: { en: 'Passenger ticket details are not part of this screen.', hi: '' },

    /* Round 6b: who each review is about is the server's answer (GET /crew/reviews, v2/crewrv.js). Hindi: drafts for
     * the owner, from hindi/HINDI-WORDS.md where the word is there (रिव्यू, बस, स्टाफ़, गेट चेक, ड्यूटी बोर्ड, कनेक्शन). */
    rvNobody: { en: 'Nobody traced yet', hi: 'अभी किसी से नहीं जुड़ा' },  // NEW
    rvDisagree: { en: 'The sources disagree', hi: 'स्रोत आपस में मेल नहीं खाते' },  // NEW
    rvSomeone: { en: 'a crew member not on this device', hi: 'स्टाफ़ का कोई सदस्य जो इस डिवाइस पर नहीं है' },  // NEW
    rvTraceAsking: { en: 'Who each review is about is on its way from the server.', hi: 'हर रिव्यू किसके बारे में है, यह सर्वर से आ रहा है।' },  // NEW
    rvTraceNeedsConn: { en: 'Who each review is about needs a connection.', hi: 'हर रिव्यू किसके बारे में है, यह देखने के लिए कनेक्शन चाहिए।' },  // NEW
    rvTraceFailed: { en: 'Who each review is about could not be fetched from the server.', hi: 'हर रिव्यू किसके बारे में है, यह सर्वर से नहीं मिल सका।' },  // NEW
    rvViaGate: { en: 'Gate check', hi: 'गेट चेक' },        // FROM hindi/HINDI-WORDS.md
    rvViaDuty: { en: 'Duty board', hi: 'ड्यूटी बोर्ड' },    // FROM hindi/HINDI-WORDS.md
    rvViaRedpro: { en: 'redBus name', hi: 'redBus नाम' },   // NEW
    rvViaIts: { en: 'ITS driver', hi: 'ITS ड्राइवर' },      // NEW
    /* Reviews filtered to one person, from their page (round 6b, item 4): the count is the answer's, the one their
     * page and Today say. */
    rvPersonCount: { en: '{n} reviews of {name} in the last 90 days', hi: 'पिछले 90 दिन में {name} के {n} रिव्यू' },  // NEW
    rvPersonAll: { en: 'Show every review', hi: 'सब रिव्यू दिखाएँ' },  // NEW
    rvPersonNone: { en: 'No reviews of {name} in the last 90 days', hi: 'पिछले 90 दिन में {name} का कोई रिव्यू नहीं' },  // NEW
    /* The notes written about this review (round 6b, item 6), and who a talk was with when two people are traced. */
    rvNotesHead: { en: 'Written about this review', hi: 'इस रिव्यू के बारे में लिखा गया' },  // NEW
    rvNoteWho: { en: 'Who was this talk with?', hi: 'यह बात किससे हुई?' },  // NEW
    rvNoteChoose: { en: 'Choose who the talk was with, then press Save.', hi: 'बात किससे हुई, यह चुनें, फिर सेव दबाएँ।' },  // NEW
    rvNoteFailed: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर से कोशिश करें।' },  // NEW
    /* Look up in ITS (round 6b, item 7; group G row 19): the owner and the supervisor, on a review that traces to
     * nobody. ITS is asked by the server (POST /its/lookup), and the answer is read again afterwards. */
    rvLookup: { en: 'Look up in ITS', hi: 'ITS में देखें' },  // NEW
    rvLookingUp: { en: 'Asking ITS...', hi: 'ITS से पूछ रहे हैं...' },  // NEW
    rvItsNothing: { en: 'ITS had nothing for this booking.', hi: 'इस बुकिंग के लिए ITS में कुछ नहीं मिला।' },  // NEW
    rvItsFound: { en: 'ITS found: {who}', hi: 'ITS में मिला: {who}' },  // NEW
    rvItsFailed: { en: 'ITS could not be asked. Try again.', hi: 'ITS से पूछा नहीं जा सका। फिर से कोशिश करें।' },  // NEW

    rvEmptyLow: { en: 'No reviews with 1 or 2 stars', hi: '' },
    rvEmptyLowHint: { en: 'Try All, or another month.', hi: '' },
    rvEmptyAll: { en: 'No reviews yet', hi: '' },
    rvEmptyComplaints: { en: 'No complaint cases', hi: '' },
    rvEmptyConflict: { en: 'No reviews where the records disagree', hi: '' },
    /* A zero this screen CAN reach, and the reason the name queue exists. */
    rvEmptyUntraced: { en: 'Every review traces to somebody', hi: '' },
    rvEmptyNames: { en: 'Every name is matched', hi: '' },
    rvEmptyNamesHint: { en: 'Checked just now.', hi: '' },
    rvError: { en: 'Could not read the reviews', hi: '' },
    rvNoNew: { en: 'No new reviews since {time}.', hi: '' },
    /* AND THE SAME SENTENCE WITH NO TIME IN IT. REV-FLOW F6 was `lastSyncAt`
     * seeded to 0 rather than null, so the epoch rendered as a clock time and
     * this read "No new reviews since 05:30" on a device that had never synced.
     * With the honest null the one above renders with an empty slot instead --
     * observed in a real browser as "No new reviews since ." -- which is the
     * same defect with better manners. Two words for the two facts, as on
     * Attention, Money, Jobs, the Job card and People. */
    rvNoNewEver: { en: 'This phone has not sent anything yet.', hi: '' },
    rvNeedsConn: { en: 'Needs a connection', hi: '' },
    rvAskRead: { en: 'Ask Claude to read this', hi: '' },
    rvAskName: { en: 'Ask Claude about this name', hi: '' },

    rvSavedName: { en: 'Name confirmed', hi: '' },
    rvSavedGroup: { en: '{n} names confirmed', hi: '' },
    rvSavedNote: { en: 'Note saved', hi: '' },
    rvSavedIncident: { en: 'Incident logged', hi: '' },
    rvNotSent: { en: 'Not sent. The name is saved on this phone. It will send when there is signal.', hi: '' }
  };

  var registered = false;
  function register() {
    if (registered || !root.W || typeof root.W.register !== 'function') return;
    root.W.register(WORDS);
    registered = true;
  }

  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && Object.prototype.hasOwnProperty.call(vals, k) ? String(vals[k]) : '';
    });
  }

  function say(id, vals, n) {
    register();
    var s;
    if (registered && typeof root.w === 'function') s = root.w(id, n);
    else {
      var e = WORDS[id].en;
      s = typeof e === 'string' ? e : (n === 1 ? e.one : e.other);
    }
    if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    return vals ? put(s, vals) : s;
  }

  function caps() { return root.Caps || null; }
  function can(role, cap) { var c = caps(); return !!(c && c.can(role, cap)); }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : ''; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function group(v) { return isNum(v) && root.fmt ? root.fmt.groupIndian(v) : String(v); }

  function rowsOf(m, name) { return (m && m.cache && m.cache[name]) || []; }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function nameOf(crew, id) { var c = byId(crew, id); return c ? (c.name || c.id) : ''; }

  function lastSyncAt() {
    var s = root.Sync;
    if (!s || typeof s.info !== 'function') return null;
    try { var i = s.info(); return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }

  function hhmm(ms) {
    if (!isNum(ms)) return '';
    var d = new Date(ms), h = d.getHours(), mi = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /* ====================================================================== *
   * THE ID RULE, AND WHY IT IS COPIED HERE
   *
   * `rbalias`'s id IS the record's key: `_guard_rbalias` refuses a push whose
   * id is not `_alias_id(name, regNo)` ("this name and bus already have their
   * own record"), so a screen that writes an alias must build the id exactly as
   * the server does. There are already two copies kept in step by
   * `test_rbalias.py` — `trace.js` and `sync_server.py` — and v2 may not reach
   * outside `v2/` to read the first. So this is a THIRD copy, and
   * test_v2_reviews.js pins it to `trace.js`'s own export rather than to a
   * hand-written expectation: if the rule ever changes, the check names it.
   * ====================================================================== */

  function normReg(s) {
    var r = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(r);
    if (!m) return r;
    return m[1] + (m[2].length < 2 ? '0' + m[2] : m[2]) + m[3]
      + new Array(5 - m[4].length).join('0') + m[4];
  }

  function normName(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/^ | $/g, '');
  }

  function aliasId(name, reg) {
    return 'al-' + normReg(reg) + '-' + normName(name).replace(/ /g, '_');
  }

  /* "2026-10-07 06:15:00" (IST wall clock) -> epoch ms, as `trace.js`
   * parseLocal. A boarding time that cannot be read is NULL and not now: a
   * review with an unreadable date is unknown, which is the whole of §18. */
  /* And the day alone, "2026-10-07" -> that day's local midnight (round 6b): what the server's answer carries. */
  function parseLocal(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?(?![\d:])/.exec(String(s || ''));
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)).getTime();
  }

  function dayKey(ts) {
    var d = new Date(ts);
    var mo = d.getMonth() + 1, da = d.getDate();
    return d.getFullYear() + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da;
  }

  function dateWords(ts) {
    if (!isNum(ts)) return '';
    var d = new Date(ts);
    var mon = String(say('rvMonths')).split(/\s+/)[d.getMonth()] || '';
    return say('rvDate', { d: d.getDate(), mon: mon });
  }

  /* ====================================================================== *
   * WHO A REVIEW IS ABOUT — THE SERVER'S ANSWER (round 6b, items 1 and 5)
   *
   * `rbreviews` carries NO crewId. The attribution is a seven-store server
   * trace (`crew_trace.index_by_crew` and `resolve`, over `_CREW_RV_STORES`):
   * review -> service -> that night's departure -> the bus, from the gate
   * check, redPro's assignment and an ITS match -> the crew on it that night
   * (`dutylog`), with a confirmed redBus name (`rbalias`) beside them.
   * `itslookup` reaches the owner and the supervisor only, and the office holds
   * `gatechecks` and `dutylog` only through the old app's compatibility rows
   * (v2_perms.V1_COMPAT_READ, which go at the cutover), so a trace on the
   * device would give each login its own answer for one person.
   *
   * Until round 6b this screen read the one via it could (the confirmed redBus
   * name) and said so. Now it asks the server once (GET /crew/reviews, held for
   * the page by v2/crewrv.js) and draws what the server says for each review:
   * the bus, the crew and how they were found, that nobody was, or that the
   * sources disagree. It works nothing out again, so a person's count here is
   * the count on Today and on their page. The names queue keeps its own
   * question -- who a typed name is -- which is not a trace, and reads its own
   * three stores below.
   *
   * Not on the device: while the answer is on its way, or with no connection,
   * a row shows what the device holds and one line says who each review is
   * about will follow; the two filters worked out from the trace (Conflict,
   * Untraced) are absent until it is here.
   * ====================================================================== */

  var NO_ANSWER = { state: 'idle', body: null, at: 0 };

  // The server's answer, as a check hands it in (`m.crewRv`), else as the page holds it, asked for when nothing is
  // held or it is a minute old (v2/crewrv.js decides; one question at a time).
  function crewAnswer(m) {
    if (m && m.crewRv !== undefined) return m.crewRv || NO_ANSWER;
    var C = root.CrewRv, role = m && m.user ? String(m.user.role) : null;
    if (!C || typeof C.ensure !== 'function' || !can(role, 'crewPerf')) return NO_ANSWER;
    try { return C.ensure() || NO_ANSWER; } catch (e) { return NO_ANSWER; }
  }
  function held(a) { return !!(a && a.body && Array.isArray(a.body.reviews)); }
  function traceOf(a, id) {
    var C = root.CrewRv;
    return held(a) && C && typeof C.reviewOf === 'function' ? C.reviewOf(a.body, id) : null;
  }
  function personOf(a, id) {
    var C = root.CrewRv;
    return held(a) && C && typeof C.personOf === 'function' ? C.personOf(a.body, id) : null;
  }
  // Whether the screen says anything about the answer at all: it does when it was handed one or the page can ask.
  function asksAnswer(m) {
    if (m && m.crewRv !== undefined) return true;
    var role = m && m.user ? String(m.user.role) : null;
    return !!(root.CrewRv && can(role, 'crewPerf'));
  }

  var VIA_WORD = { gate: 'rvViaGate', duty: 'rvViaDuty', redpro: 'rvViaRedpro', its: 'rvViaIts' };

  /* The names queue's own three indexes: which service a route is, what redPro typed on a night, and the answer a
   * person (or Claude) gave for a typed name. */
  function serviceIndex(services) {
    var ix = {}, i, j, r;
    for (i = 0; i < services.length; i++) {
      if (!services[i] || services[i]._deleted) continue;
      var ids = services[i].routeIds || [];
      for (j = 0; j < ids.length; j++) {
        r = String(ids[j]);
        if (!has(ix, r)) ix[r] = String(services[i].id);
      }
    }
    return ix;
  }

  /* (serviceId, day) -> the observations redPro recorded. Built ONCE per model
   * call, never per row: a per-row scan of `rbassign` is §2.7's forbidden shape
   * multiplied by four thousand. */
  function assignIndex(assign) {
    var ix = {}, i, k;
    for (i = 0; i < assign.length; i++) {
      if (!assign[i] || assign[i]._deleted) continue;
      k = String(assign[i].serviceId) + '|' + String(assign[i].date);
      if (!ix[k]) ix[k] = [];
      ix[k] = ix[k].concat(assign[i].obs || []);
    }
    return ix;
  }

  /* Every live alias by its pair id. The STATUS is read where it matters, in
   * the queue: an `unsure` or `generic` alias points at nobody on purpose, and
   * a suggestion (`rbaliasai`) is not an answer at all. */
  function aliasIndex(aliases) {
    var ix = {}, i, a;
    for (i = 0; i < aliases.length; i++) {
      a = aliases[i];
      if (!a || a._deleted) continue;
      ix[a.id] = a;
    }
    return ix;
  }

  var SEATS = [['driver1', 'driver'], ['driver2', 'driver'], ['cro', 'conductor']];

  /* Reviews.crewIndex IS NOT EXPORTED, AND THAT STAYS THE RECORDED ANSWER. Today (#1) once asked this module for
   * `crewIndex(rows, me, now)` and drew an error with a Retry when nobody provided it. It still cannot be built here
   * -- `itslookup`, one of the trace's seven stores, reaches only two of the four logins on this screen, and a
   * device-side copy of `resolve()`
   * would be a second basis for "how is this crew member doing" -- and since round 6b it does not need to be: the
   * server's own `index_by_crew`, worked out once over the seven stores, is what Today, People and this screen draw
   * (GET /crew/reviews, v2/crewrv.js). */

  /* ====================================================================== *
   * THE QUERY
   * ====================================================================== */

  var tab = 'reviews';
  var current = 'all';
  var query = '';
  var first = 0;                     // the window's first row; mount() moves it
  /* WHERE THE LIST WAS SCROLLED TO, kept across a redraw (round 6b, item 5). A redraw builds the scroll container
   * afresh, and a new element starts at the top: the list jumped back to its first rows on every window move and on
   * every background redraw, so nobody could scroll past the first window (the audit: "stops at 200 of 600"). The
   * screen puts the container back where it was after the frame draws it. Reset with the window. */
  var scrollAt = 0;
  var busFilter = null;              // the name queue, narrowed to one bus
  var openId = null;                 // the review open in the desk panel
  /* The density the last draw used. A click has to know whether it is opening a
   * sheet or filling a panel, and density is the shell's and arrives through
   * the model rather than through a global. */
  var density = 'yard';

  function pick(id) {
    if (TABS.indexOf(String(id)) >= 0 && tab !== String(id)) {
      tab = String(id); first = 0; scrollAt = 0;
      openId = null;                 // the open review is not on the other tab
    }
    return tab;
  }
  function filter(id) {
    if (FILTERS.indexOf(String(id)) >= 0 && current !== String(id)) { current = String(id); first = 0; scrollAt = 0; }
    return current;
  }
  function search(s) {
    if (s !== undefined && s !== null && String(s) !== query) { query = String(s); first = 0; scrollAt = 0; }
    return query;
  }
  function window_(n) {
    if (isNum(n)) first = Math.max(0, Math.floor(n));
    return first;
  }

  function hit(text, q) { return !q || String(text || '').toLowerCase().indexOf(q) >= 0; }

  /* One review as a row: what the device holds (`rv`, or the answer's copy when the device has not got it yet) and
   * who it is about from the server's answer (`tr`, null when there is no answer, or none for this review yet).
   * `known` is whether the server's trace is here at all: "nobody traced" is a finding only when it is. */
  function viewRow(rv, tr, crewBank, rank) {
    var at = parseLocal(rv.boardAt);
    if (at === null && rv.date) at = parseLocal(rv.date);      // an answer's copy carries the day of the journey
    var crew = tr && Array.isArray(tr.crew) ? tr.crew : [], who = '', ids = [], i;
    for (i = 0; i < crew.length; i++) {
      ids.push(String(crew[i].crewId));
      who += (who ? ', ' : '') + (nameOf(crewBank, crew[i].crewId) || say('rvSomeone'));
    }
    return {
      id: rv.id, stars: isNum(rv.stars) ? rv.stars : null,
      reg: tr ? (tr.regNo || '') : '', at: at, date: dateWords(at), who: who, crewIds: ids,
      known: !!tr, conflict: !!tr && tr.confidence === 'conflict', traced: ids.length > 0,
      rank: isNum(rank) ? rank : null,
      comment: rv.comment || '', route: routeWords(rv)
    };
  }

  // The answer's order (newest journey first, the server's) by review id, once per answer.
  var rankMemo = { body: null, by: null };
  function ranks(a) {
    if (!held(a)) return {};
    if (rankMemo.body !== a.body) {
      var by = {}, i, r;
      for (i = 0; i < a.body.reviews.length; i++) { r = a.body.reviews[i]; if (r && r.id != null) by[String(r.id)] = i; }
      rankMemo = { body: a.body, by: by };
    }
    return rankMemo.by;
  }

  // The first words of what was said, for a one-line row: cut at a word, with an ellipsis; the row's CSS cuts the
  // rest. The whole text is in the opened review.
  var FIRST_WORDS = 60;
  function firstWords(text) {
    var t = String(text || '').replace(/\s+/g, ' ').replace(/^ | $/g, '');
    if (t.length <= FIRST_WORDS) return t;
    var cut = t.slice(0, FIRST_WORDS), sp = cut.lastIndexOf(' ');
    return (sp > 20 ? cut.slice(0, sp) : cut) + '\u2026';
  }

  function routeWords(rv) {
    var s = rv.source || '', d = rv.dest || '';
    return s && d ? s + ' → ' + d : (s || d);
  }

  // Conflict and Untraced are the server's findings, so a row counts under them only when its trace is here.
  function matches(r, which) {
    if (which === 'low') return r.stars !== null && r.stars <= 2;
    if (which === 'conflict') return r.conflict;
    if (which === 'untraced') return r.known && !r.traced && !r.conflict;
    return true;
  }

  /* Newest first. A review with no readable boarding time sorts LAST and keeps
   * its dash: unknown and oldest are not the same thing. Two without one go in
   * the server's order when its answer is here (a login without dates still
   * reads newest first: round 6b), else by id so the order is at least stable. */
  function byDate(a, b) {
    if (a.at === null && b.at === null) {
      if (a.rank !== null && b.rank !== null && a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank !== null && b.rank === null) return -1;
      if (a.rank === null && b.rank !== null) return 1;
      return String(a.id).localeCompare(String(b.id));
    }
    if (a.at === null) return 1;
    if (b.at === null) return -1;
    return b.at - a.at || String(a.id).localeCompare(String(b.id));
  }

  /* THE DATE ON A COMPLAINT IS THE CASE'S OWN, NOT THE PASSENGER'S JOURNEY.
   * §3.2 lists `doj` among the journey fields the office must not hold, and
   * `v2_perms.py`'s FIELD_REDACT strips five of the seven — so `doj` arrives
   * and is deliberately not read here. `createdAt` is when redBus opened the
   * case, which is the date a desk reading complaints actually wants. */
  function complaintRow(cp) {
    var at = parseLocal(cp.createdAt);
    return { id: cp.id, caseNumber: cp.caseNumber || cp.id, at: at, date: dateWords(at),
             issue: cp.issue || '', status: cp.status || '', route: routeWords(cp),
             notes: (cp.notes || []).length, resolution: cp.resolution || '',
             refund: cp.refundStatus || '' };
  }

  /* THE NAME QUEUE. One row per typed name per bus, which is one `rbalias`
   * pair id. Two kinds are in it and no others:
   *   - a pair redPro has typed that nobody has answered yet (no `rbalias`, or
   *     one whose status is 'unsure'), and
   *   - a pair CLAUDE answered (`decidedBy: 'claude'`), which stays in the
   *     queue with the badge and the same three buttons, because that is the
   *     one row kind where the undo matters and burying it is how a wrong
   *     attribution spreads (§3.3).
   * A pair a person decided is gone from the queue, which is what lets the
   * count reach zero — and reaching zero is the whole point of the screen
   * (`v2-ux.md §2.3`: 2–6 hours a week, mid 4, second only to the job card). */
  function queueRows(m, ix, crewBank) {
    var assign = rowsOf(m, 'rbassign'), ai = rowsOf(m, 'rbaliasai');
    var aiBy = {}, out = [], seen = {}, i, j, o, seat, typed, pid, al, sug;
    for (i = 0; i < ai.length; i++) if (ai[i] && !ai[i]._deleted) aiBy[ai[i].id] = ai[i];
    for (i = 0; i < assign.length; i++) {
      if (!assign[i] || assign[i]._deleted) continue;
      var obs = assign[i].obs || [];
      for (j = 0; j < obs.length; j++) {
        o = obs[j] || {};
        if (!o.vehicleNo) continue;
        for (var k = 0; k < SEATS.length; k++) {
          seat = SEATS[k];
          typed = o[seat[0]];
          if (!typed || !normName(typed)) continue;
          pid = aliasId(typed, o.vehicleNo);
          if (seen[pid]) continue;
          seen[pid] = true;
          al = ix.alias[pid];
          if (al && al.decidedBy !== 'claude') continue;      // a person has answered it
          sug = aiBy[pid] || null;
          out.push({
            id: pid, typed: typed, reg: o.vehicleNo, role: seat[1],
            byClaude: !!(al && al.decidedBy === 'claude'),
            status: al ? al.status : null,
            crewId: al ? al.crewId : null,
            /* Claude's pick is PRE-FILLED INTO THE LABEL, never pre-committed:
             * the row is not selected and nothing is written until a press.
             * `conf` below 'high' puts "Choose the crew member" in the primary
             * button and the suggestion in the sub-line instead. */
            pick: sug && sug.conf === HIGH && sug.pick ? sug.pick : null,
            pickName: sug && sug.pick ? nameOf(crewBank, sug.pick) : '',
            conf: sug ? sug.conf : null,
            reason: sug ? sug.reason : '',
            nights: sug && isNum(sug.nights) ? sug.nights : null,
            history: al && al.history ? al.history.length : 0
          });
        }
      }
    }
    out.sort(function (a, b) {
      // The confirmable ones first, because the queue is designed for one tap.
      if (!!a.pick !== !!b.pick) return a.pick ? -1 : 1;
      return String(a.reg).localeCompare(String(b.reg)) || String(a.typed).localeCompare(String(b.typed));
    });
    return out;
  }

  /* THE LIST TODAY'S "Reviews to sort out (n)" OPENS (round 6, item 11; the audit's D11): the names queue, the typed
   * redBus names nobody has answered, for a login that may answer them (manageDrivers). Today counts with this and
   * opens this screen on the Names tab (`params.tab`, taken once, when the screen arrives with it); it counted a
   * different store and opened the Reviews tab, and for the office, which may not answer a name, opened nothing it
   * counted. null while a store is not read. */
  function nameQueue(m) {
    var me = (m && m.user) || null, c = (m && m.cache) || {};
    if (!me || !can(String(me.role), 'manageDrivers')) return null;
    if (c.rbassign === undefined || c.rbalias === undefined) return null;
    return queueRows(m, { route: {}, assign: {}, alias: aliasIndex(rowsOf(m, 'rbalias')) }, rowsOf(m, 'drivers'));
  }
  var tabArrived = null;
  /* ARRIVED FROM A COUNT, ONCE PER ARRIVAL (round 6 returned, point 1). Which arrival this is: the history entry the
   * tab stands on (GsHistory.arrival: a new one for each step, the same through every redraw and on Back), else -- no
   * history, a node check -- this visit of the screen and the params it came with. Never the params object itself:
   * the router hands back a new copy of it on every redraw. */
  var visits = 0;
  function arrivalOf(params) {
    var H = root.GsHistory, k = H && typeof H.arrival === 'function' ? H.arrival() : null;
    return k !== null && k !== undefined ? 'h' + k : 'v' + visits + ':' + JSON.stringify(params == null ? null : params);
  }

  function model(m) {
    register();
    var me = (m && m.user) || null;
    var role = me ? String(me.role) : null;
    var loading = !(m && m.cache) || m.cache.rbreviews === undefined;
    if (m && m.params && TABS.indexOf(String(m.params.tab)) >= 0 && arrivalOf(m.params) !== tabArrived) {
      tabArrived = arrivalOf(m.params);
      pick(String(m.params.tab));
    }
    var which = pick(m && m.tab);
    var filt = filter(m && m.filter);
    var q = String(m && m.q !== undefined && m.q !== null ? search(m.q) : query).toLowerCase();
    var crewBank = rowsOf(m, 'drivers');
    var ix = { route: {}, assign: {}, alias: {} };
    var rows = [], queue = [], complaints = [], reviews = [], i;
    // The server's answer (who each review is about) and, from a person's page, the one person it is narrowed to.
    var ans = crewAnswer(m), traceHeld = held(ans), rk = ranks(ans);
    var person = m && m.params && m.params.crew != null && m.params.crew !== '' ? String(m.params.crew) : null;
    var them = person ? personOf(ans, person) : null;

    if (!loading) {
      ix.alias = aliasIndex(rowsOf(m, 'rbalias'));
      var raw = rowsOf(m, 'rbreviews'), mine = {};
      if (them) {
        /* Reviews of one person: exactly the reviews the answer traced to them in its 90 days, the count their page
         * and Today say. The device's record where it has it, else the answer's copy, so the count cannot drift. */
        for (i = 0; i < raw.length; i++) if (raw[i] && !raw[i]._deleted) mine[String(raw[i].id)] = raw[i];
        for (i = 0; i < them.reviews.length; i++) {
          var cp = them.reviews[i];
          reviews.push(viewRow(mine[String(cp.id)] || cp, cp, crewBank, rk[String(cp.id)]));
        }
      } else if (!person) {
        for (i = 0; i < raw.length; i++) {
          if (!raw[i] || raw[i]._deleted) continue;
          reviews.push(viewRow(raw[i], traceOf(ans, raw[i].id), crewBank, rk[String(raw[i].id)]));
        }
      }
      var cps = rowsOf(m, 'rbcomplaints');
      for (i = 0; i < cps.length; i++) {
        if (!cps[i] || cps[i]._deleted) continue;
        complaints.push(complaintRow(cps[i]));
      }
      complaints.sort(byDate);
      if (can(role, 'manageDrivers')) queue = queueRows(m, ix, crewBank);
    }

    density = (m && m.density) || 'yard';
    // Conflict and Untraced are the server's findings: offered while its answer is here, and only then.
    var offered = traceHeld ? FILTERS : undated(FILTERS);
    if (offered.indexOf(filt) < 0 || person) filt = 'all';
    var pool = which === 'complaints' ? complaints : reviews;
    var picked = [];
    for (i = 0; i < pool.length; i++) {
      if (which === 'reviews' && !matches(pool[i], filt)) continue;
      if (q && !rowHit(pool[i], q)) continue;
      picked.push(pool[i]);
    }
    if (which !== 'complaints') picked.sort(byDate);

    var qrows = queue;
    if (busFilter) {
      qrows = [];
      for (i = 0; i < queue.length; i++) if (normReg(queue[i].reg) === normReg(busFilter)) qrows.push(queue[i]);
    }

    var total = which === 'names' ? qrows.length : picked.length;
    var start = Math.max(0, Math.min(first, Math.max(0, total - 1)));
    var end = Math.min(total, start + WINDOW + OVERSCAN);

    return {
      loading: loading, role: role, me: me, tab: which, filter: filt, q: q,
      density: density,
      // The desk panel. Only built where there is a column to put it in.
      panel: density === 'desk' && openId && !loading ? openView(m, openId) : null,
      offline: !!(m && m.offline), stale: !!(m && m.stale), at: lastSyncAt(),
      // The shell passes this when the device could not read the stores at all.
      error: !!(m && m.error),
      // A tab a person may not use is ABSENT, never disabled (§3.7).
      tabs: can(role, 'manageDrivers') ? TABS : TABS.slice(0, 2),
      /* Conflict and Untraced are the server's trace (round 6b), so without its answer they are absent rather than
       * a pair of zeroes -- §18's "say plainly rather than show zero", in the shape a filter row can carry it. On a
       * person's reviews there is no filter row: the list is theirs. */
      filters: person ? [] : offered,
      // The server's answer: whether it is here, and if not, what the screen says instead (round 6b).
      trace: asksAnswer(m) ? (traceHeld ? 'ready' : String(ans.state || 'idle')) : null,
      person: person, personName: person ? (nameOf(crewBank, person) || say('rvSomeone')) : '',
      personN: them ? (isNum(them.n90) ? them.n90 : them.reviews.length) : null,
      mayName: can(role, 'manageDrivers'),
      mayNote: can(role, 'crewNote'),
      mayIncident: can(role, 'logIncident'),
      rows: which === 'names' ? qrows.slice(start, end) : picked.slice(start, end),
      first: start, before: start, after: Math.max(0, total - end),
      total: total, windowed: total > WINDOW + OVERSCAN,
      names: total, busFilter: busFilter,
      queueTotal: can(role, 'manageDrivers') ? (loading ? null : queue.length) : null,
      reviewTotal: loading ? null : reviews.length,
      complaintTotal: loading ? null : complaints.length,
      highOnBus: highOn(qrows)
    };
  }

  // The filters left once the ones computed from a boarding time are taken out.
  function undated(list) {
    var out = [], i;
    for (i = 0; i < list.length; i++) if (DATED_FILTERS.indexOf(list[i]) < 0) out.push(list[i]);
    return out;
  }

  function rowHit(r, q) {
    return hit(r.reg, q) || hit(r.who, q) || hit(r.comment, q) || hit(r.date, q)
      || hit(r.route, q) || hit(r.issue, q) || hit(r.caseNumber, q) || hit(r.typed, q)
      || hit(r.pickName, q);
  }

  /* The group confirm, per bus: only Claude's HIGH-confidence picks, and only
   * when there are at least two — one row does not need a group. */
  function highOn(qrows) {
    var by = {}, i, k, out = null, best = 0;
    for (i = 0; i < qrows.length; i++) {
      if (!qrows[i].pick || qrows[i].byClaude) continue;
      k = qrows[i].reg;
      if (!by[k]) by[k] = [];
      by[k].push(qrows[i].id);
    }
    for (k in by) if (has(by, k) && by[k].length > best && by[k].length > 1) { best = by[k].length; out = { reg: k, ids: by[k] }; }
    return out;
  }

  /* ====================================================================== *
   * render
   * ====================================================================== */

  function tabsOf(v) {
    var label = { reviews: 'rvTabReviews', complaints: 'rvTabComplaints', names: 'rvTabNames' };
    var count = { reviews: v.reviewTotal, complaints: v.complaintTotal, names: v.queueTotal };
    var out = '', i, id;
    for (i = 0; i < v.tabs.length; i++) {
      id = v.tabs[i];
      /* The count is `figure(null)` while it reads, which is a dash — because
       * "14 names to confirm" and "0 names to confirm" must not look alike for
       * the second the device is still filling (§3.6). */
      out += '<button type="button" role="tab" aria-selected="' + (id === v.tab ? 'true' : 'false') + '"'
        + ' data-tab="' + id + '">' + esc(say(label[id])) + ' '
        + fig(v.loading ? null : count[id], { format: group }) + '</button>';
    }
    return '<div class="tabs rv-tabs" role="tablist">' + out + '</div>';
  }

  function filtersOf(v) {
    if (v.tab !== 'reviews') return '';
    var label = { all: 'rvAll', low: 'rvLow', conflict: 'rvConflict', untraced: 'rvUntraced' };
    var out = '', i, id;
    for (i = 0; i < v.filters.length; i++) {
      id = v.filters[i];
      out += '<button type="button" role="tab" aria-selected="' + (id === v.filter ? 'true' : 'false') + '"'
        + ' data-filter="' + id + '">' + esc(say(label[id])) + '</button>';
    }
    return '<div class="tabs rv-filters" role="tablist">' + out + '</div>';
  }

  function searchField(v) {
    return '<label class="rv-find"><span class="rv-find-i">' + draw('search', 20) + '</span>'
      + '<input class="field" type="search" autocomplete="off" data-rv-find'
      + ' placeholder="' + esc(say('rvSearch')) + '" value="' + esc(v.q) + '"></label>';
  }

  /* The freshness line, and the ONLY place on this screen an age appears. A
   * list states its freshness ONCE in its header: `at` on a figure inside a row
   * adds `.figure-note` as a block element, triples the row height and runs the
   * age words once per row — and this list has four thousand rows.
   *
   * The collector is server-side, so offline this says "No new reviews since
   * 06:40" rather than implying the list is complete (§3.6). */
  function head(v) {
    if (v.loading) {
      return '<p class="rv-fresh">' + esc(typeof root.w === 'function' ? root.w('loading') : '') + '</p>';
    }
    var count = fig(v.tab === 'names' ? v.queueTotal : (v.tab === 'complaints' ? v.complaintTotal : v.reviewTotal),
                    { at: v.offline ? null : v.at, stale: v.stale, format: group });
    var when = hhmm(v.at);
    var tail = v.offline
      ? ' <span class="rv-off">' + draw('offline', 14) + ' '
        + esc(when === '' ? say('rvNoNewEver') : say('rvNoNew', { time: when })) + '</span>'
      : '';
    return '<p class="rv-fresh">' + count + tail + '</p>';
  }

  /* THE ONE-LINE ROW, and it is one line at BOTH densities because that is what
   * windowing needs: a row whose height is not `--row-h` cannot be positioned
   * from `rows × --row-h` without measuring it, and nothing here measures a row
   * (`v2-foundation-ui.md §2.3` rules 2 and 6).
   *
   * `.act` carries exactly one thing, the stars, and NO `at`. */
  /* The star's tile reads the rating before the words do (the Reviews artboard tints a low rating red and a good one
   * green): one or two stars red, three orange, four and five green, and none given the default. */
  function toneOf(stars) {
    if (!isNum(stars)) return '';
    return stars <= 2 ? ' tone-bad' : (stars === 3 ? ' tone-warn' : ' tone-ok');
  }

  function reviewRows(v) {
    var out = '', i, r, t;
    for (i = 0; i < v.rows.length; i++) {
      r = v.rows[i];
      /* Joined from the parts that EXIST. The separator used to be written in by hand between the
       * stars and the bus, so a review whose bus was never traced -- which is most of them until the
       * duty log catches up -- drew "1 star -  - 7 Nov" with a separator standing either side of
       * nothing. A dangling separator reads as a value that failed to load, and this row already has
       * little enough on it. The date keeps its em dash when it is unknown: that IS the value. */
      /* Round 6b (item 5): the stars, the day, the bus, the crew and the first words of what was said. The day
       * comes second so the cut at the end of the line never takes it, for every login alike (round 6b returned: the
       * office is sent the day as the other three are). Who it is about is the server's answer: "Nobody traced yet"
       * and "The sources disagree" are its findings, drawn only when it is here. */
      /* Round 7: the stars are no longer written at the head of the line: they are the row's figure, on its right,
       * and the words "1 star" spent 60 px of a one-line desk row that the crew's names needed (the round's sweep,
       * "name": a conductor's name cut at 571 of 607 px). The day still leads. */
      /* Round 7: who it is about comes before the bus. On a phone the row is one fixed height with two lines of title
       * (it is windowed), and the crew's names after the day and the bus fell on a third line, out of sight
       * ("Test Review Conductor One": the round's sweep, "name"); the bus's number is twelve letters. */
      t = esc([r.date || '—',
               r.who || (r.known ? say(r.conflict ? 'rvDisagree' : 'rvNobody') : null),
               r.reg || null,
               firstWords(r.comment) || null].filter(function (x) { return x; }).join(' · '));
      out += '<button class="v2row rv-row" type="button" data-review="' + esc(r.id) + '">'
        + '<span class="lead' + toneOf(r.stars) + '">' + draw('star', v.density === 'desk' ? 16 : 20) + '</span>'
        + '<div class="txt"><div class="t">' + t + '</div></div>'
        + '<div class="act">' + fig(r.stars, { unit: say('rvStarUnit') }) + '</div></button>';
    }
    return out;
  }

  function complaintRows(v) {
    var out = '', i, r;
    for (i = 0; i < v.rows.length; i++) {
      r = v.rows[i];
      out += '<button class="v2row rv-row" type="button" data-case="' + esc(r.id) + '">'
        + '<span class="lead">' + draw('review', v.density === 'desk' ? 16 : 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc(r.caseNumber + ' · ' + (r.date || '—')
          + (r.issue ? ' · ' + r.issue : '')) + '</div></div>'
        + '<div class="act"><span class="badge badge-warn">' + draw('alert', 14) + ' '
        + esc(r.status || '') + '</span></div></button>';
    }
    return out;
  }

  /* A WINDOWED LIST IS A ONE-LINE LIST. The evidence sub-line is §3.3's yard
   * extra, and it is drawn only while the queue is small enough not to window:
   * a row that is sometimes two lines cannot be positioned from
   * `rows x --row-h` without measuring it, and nothing here measures a row. */
  function queueRowsHtml(v) {
    var oneLine = v.windowed || v.density === 'desk';
    var out = '', i, r, primary, sub;
    for (i = 0; i < v.rows.length; i++) {
      r = v.rows[i];
      primary = r.pick
        ? say('rvConfirmOne', { name: r.pickName || r.typed })
        : say('rvChoose');
      sub = r.nights !== null && r.pickName
        ? say('rvEvidence', { name: r.pickName }, r.nights)
        : (r.reason || '');
      out += '<div class="v2row rv-q" data-pair="' + esc(r.id) + '">'
        + '<span class="lead">' + draw('person', v.density === 'desk' ? 16 : 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc('"' + r.typed + '"  ·  ' + r.reg + '  ·  '
          + say(r.role === 'conductor' ? 'rvSeatConductor' : 'rvSeatDriver')) + '</div>'
        + (oneLine || !sub ? '' : '<div class="sub">' + esc(sub) + '</div>') + '</div>'
        + '<div class="act">'
        + (r.byClaude ? '<span class="badge badge-warn">' + draw('alert', 14) + ' '
            + esc(say('rvByClaude')) + '</span>' : '')
        + '<button type="button" class="btn btn-primary" data-act="rvConfirm"'
        + (r.pick ? ' data-crew="' + esc(r.pick) + '"' : '') + '>' + esc(primary) + '</button>'
        + '<button type="button" class="btn" data-act="rvElse">' + esc(say('rvSomeoneElse')) + '</button>'
        + '<button type="button" class="btn btn-quiet" data-act="rvGeneric">'
        + esc(say('rvNotPerson')) + '</button>'
        + '</div></div>';
    }
    return out;
  }

  /* THE WINDOW. The spacing above and below is `rows × --row-h` in a `calc()`,
   * so it follows the density token and no px literal is written by hand —
   * and, more to the point, nothing is measured to compute it (§20, §3.5). */
  function windowed(v, inner) {
    if (!v.windowed) return inner;
    return '<div class="rv-win" style="padding: calc(var(--row-h) * ' + v.before
      + ') 0 calc(var(--row-h) * ' + v.after + ')">' + inner + '</div>';
  }

  function countLine(v) {
    if (!v.windowed) return '';
    return '<p class="rv-count">' + esc(say('rvCount', { total: group(v.total) })) + '</p>';
  }

  /* Above the list, never inside the scroll container (the window is positioned by arithmetic from its top): what
   * the reviews are narrowed to, and what the screen is still waiting for from the server. */
  function reviewsHead(v) {
    if (v.tab !== 'reviews' || v.loading) return '';
    var out = '';
    if (v.person) {
      if (v.personN !== null) {
        out += '<p class="rv-count rv-person">' + esc(say('rvPersonCount', { name: v.personName }, v.personN)) + '</p>';
      }
      out += '<button type="button" class="btn btn-quiet" data-act="rvPersonAll">' + esc(say('rvPersonAll')) + '</button>';
    }
    if (v.trace && v.trace !== 'ready') {
      if (v.trace === 'offline') {
        out += '<p class="rv-note">' + draw('offline', 16) + ' ' + esc(say('rvTraceNeedsConn')) + '</p>';
      } else if (v.trace === 'failed') {
        out += '<p class="rv-note">' + draw('alert', 16) + ' ' + esc(say('rvTraceFailed')) + '</p>'
          + '<button type="button" class="btn" data-act="rvTraceRetry">'
          + esc(typeof root.w === 'function' ? root.w('retry') : '') + '</button>';
      } else {
        out += '<p class="rv-note">' + esc(say('rvTraceAsking')) + '</p>';
      }
    }
    return out;
  }

  function empty(v) {
    if (typeof root.emptyState !== 'function') return '';
    if (v.tab === 'names') {
      // THE STATE THE SCREEN EXISTS TO REACH.
      return root.emptyState(say('rvEmptyNames'), { icon: 'ok', hint: say('rvEmptyNamesHint') });
    }
    if (v.tab === 'complaints') return root.emptyState(say('rvEmptyComplaints'), { icon: 'review' });
    // The filter is NAMED in the empty line, so the reader knows what to undo.
    if (v.filter === 'low') {
      return root.emptyState(say('rvEmptyLow'), { icon: 'star', hint: say('rvEmptyLowHint') });
    }
    if (v.filter === 'conflict') {
      return root.emptyState(say('rvEmptyConflict'), { icon: 'ok', hint: say('rvEmptyLowHint') });
    }
    if (v.filter === 'untraced') {
      return root.emptyState(say('rvEmptyUntraced'), { icon: 'ok', hint: say('rvEmptyNamesHint') });
    }
    return root.emptyState(say('rvEmptyAll'), { icon: 'star' });
  }

  /* "Ask Claude to read this" and "Ask Claude about this name" are the two
   * things on this screen that need the server: everything else — the reviews,
   * the complaints, the aliases and Claude's stored readings — is a local
   * record and works offline. So offline they are ABSENT, with the line saying
   * why, rather than a button that fails when pressed (§3.6). */
  function ask(v, which) {
    if (v.offline) {
      return '<p class="rv-note">' + draw('offline', 16) + ' ' + esc(say('rvNeedsConn')) + '</p>';
    }
    return '<button type="button" class="btn btn-quiet" data-act="' + which + '">'
      + esc(say(which === 'rvAskRead' ? 'rvAskRead' : 'rvAskName')) + '</button>';
  }

  function body(v) {
    if (v.loading) return typeof root.skeleton === 'function' ? root.skeleton(12) : '';
    /* The list could not be read at all: a named refusal with a reason and a
     * Retry, never a dialog about a clock and never an empty list pretending
     * there are none (`v2-contract.md §4.0`). */
    if (v.error) {
      return typeof root.errorState === 'function' ? root.errorState(say('rvError'), redraw) : '';
    }
    /* Offline KEEPS the rows: reviews, complaints, aliases and Claude's stored
     * readings are local records and they are real. Only their age is in
     * question and the header carries that. `offlineState` replaces the list
     * only when there is no local data at all. */
    if (!v.total && v.offline) {
      return typeof root.offlineState === 'function' ? root.offlineState() : '';
    }
    // One person's reviews are the server's answer: until it is here the line above says why, and the list waits.
    if (v.person && v.tab === 'reviews' && v.trace && v.trace !== 'ready') {
      return v.trace === 'offline' || v.trace === 'failed' ? ''
        : (typeof root.skeleton === 'function' ? root.skeleton(6) : '');
    }
    if (!v.total && v.person && v.tab === 'reviews' && !v.q) {
      return typeof root.emptyState === 'function'
        ? root.emptyState(say('rvPersonNone', { name: v.personName }), { icon: 'star' }) : '';
    }
    if (!v.total) return empty(v);
    if (v.tab === 'names') {
      /* §3.7: the group confirm is `aria-disabled` UNTIL the rows it will write
       * are the list — which is the one place on this screen aria-disabled is
       * not a write in flight. It is in the markup and not only in the handler,
       * so a reader with a screen reader hears it too. */
      var grp = v.highOnBus
        ? '<button type="button" class="btn rv-group" data-act="rvGroup"'
          + (v.busFilter === v.highOnBus.reg ? '' : ' aria-disabled="true"')
          + ' data-reg="' + esc(v.highOnBus.reg) + '">'
          + esc(say('rvGroup', { reg: v.highOnBus.reg }, v.highOnBus.ids.length)) + '</button>'
        : '';
      return windowed(v, queueRowsHtml(v)) + grp + countLine(v) + ask(v, 'rvAskName');
    }
    var inner = v.tab === 'complaints' ? complaintRows(v) : reviewRows(v);
    return windowed(v, inner) + countLine(v);
  }

  /* The queue's two standing lines sit ABOVE the scroll container and not
   * inside it: anything drawn above the window inside `.rv-list` shifts
   * scrollTop off the row grid, and the window's offset is `scrollTop /
   * --row-h` with nothing measured to correct it. */
  function queueHead(v) {
    if (v.tab !== 'names' || v.loading || !v.total) return '';
    return '<p class="rv-note">' + esc(say('rvChangeable')) + '</p>'
      + (v.busFilter ? '<p class="rv-count">' + esc(say('rvLeft', null, v.total)) + '</p>' : '');
  }

  function render(m) {
    var v = model(m);
    return '<div class="rv">' + head(v) + tabsOf(v) + filtersOf(v) + searchField(v)
      + '<div class="rv-results" data-rv-results>' + results(v) + '</div>'
      + (v.panel ? '<div class="rv-panel">' + v.panel.html + '</div>' : '')
      + '</div>';
  }

  // What the search narrows, in a box of its own: a letter typed in the search draws THIS again, never the box.
  function results(v) {
    if (scrollAt > 0) later(restoreScroll);
    return queueHead(v) + reviewsHead(v) + '<div class="rv-list" data-rv-scroll>' + body(v) + '</div>';
  }

  /* THE LIST BACK WHERE IT WAS (round 6b, item 5). The frame puts the markup in after this returns, so the scroll
   * position goes back on a microtask: after the insert, before the next paint. Setting it fires one scroll event,
   * which finds the window already where it should be and does nothing. */
  function later(fn) { if (typeof Promise === 'function') Promise.resolve().then(fn, function () {}); }
  function scrollEl() {
    var d = root.document;
    return d && typeof d.querySelector === 'function' ? d.querySelector('[data-rv-scroll]') : null;
  }
  function restoreScroll() {
    var el = scrollEl();
    if (el && scrollAt > 0 && Math.abs((el.scrollTop || 0) - scrollAt) > 1) el.scrollTop = scrollAt;
  }

  /* A window move draws the rows INSIDE the scroll container and leaves the container -- and so its scroll
   * position -- where it is. The whole screen is drawn again only when that part is not on the page. */
  function repaintList() {
    var Sh = root.Shell;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function') return false;
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!Sh.into('[data-rv-scroll]', body(model(Sh.model(ID, c ? c.params : null))))) return false;
    restoreScroll();
    return true;
  }

  /* AUDIT D4: each letter re-mounted the whole screen, the search box with it, so the cursor was gone after one
   * letter. Now a letter draws only the results under the box, from the model the screen is drawn with. */
  function repaintResults() {
    var Sh = root.Shell;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function') return redraw();
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (!Sh.into('[data-rv-results]', results(model(Sh.model(ID, c ? c.params : null))))) return redraw();
    return true;
  }

  /* ====================================================================== *
   * THE OPENED REVIEW — a sheet at yard, a panel at desk, same markup
   *
   * NO JOURNEY BLOCK. §3.1's sheet is the bus, the route, the service, the
   * crew, the passenger's words, Claude's reading and the buttons — and that is
   * the whole of it, for every role. No PNR, no ticket id, no seat, no fare, no
   * board point, no date of journey, and no label naming one. There is no
   * "look up this ticket" control to gate, because there is no lookup.
   *
   * Where the office's record HAS had those fields taken out, one line says so,
   * once, at the bottom (§3.2) — keyed on the record's own `_redacted` mark
   * first and the role second, so it follows the data rather than a guess about
   * who is reading.
   * ====================================================================== */

  /* The bus by its number (round 6b, item 6): "Bus XX00 RR 0105 · Jaipur → Indore". Never the service or route id,
   * which is the server's key and means nothing at a desk ("service r-3"). */
  function reviewSheet(rv, ai, crewLine, opts) {
    opts = opts || {};
    var body2 = '<p class="drow">' + esc(rv.reg ? say('rvHead', { reg: rv.reg, route: rv.route || '' })
                                           : say('rvHeadNoBus', { route: rv.route || '' })) + '</p>'
      + '<p class="drow">' + esc(say('rvCrew', { who: crewLine || '' })) + '</p>'
      + (opts.lookup || '')
      + '<blockquote class="card rv-said">' + esc(rv.comment || '') + '</blockquote>'
      + readingCard(ai)
      + (opts.ai ? '' : (opts.ask || ''))
      + (opts.notes || '')
      + (opts.mayNote ? '<button type="button" class="btn btn-primary" data-act="rvNote">'
          + esc(say('rvWriteSaid')) + '</button>' : '')
      + (opts.mayIncident ? '<button type="button" class="btn" data-act="rvIncident">'
          + esc(say('rvLogIncident')) + '</button>' : '')
      + (opts.mayName ? '<button type="button" class="btn btn-quiet" data-act="rvWrongCrew"'
          + ' data-reg="' + esc(rv.reg || '') + '">' + esc(say('rvWrongCrew')) + '</button>' : '')
      + (opts.redacted ? '<p class="rv-note">' + esc(say('rvOfficeLine')) + '</p>' : '');
    return '<div class="rv-sheet">' + body2 + '</div>';
  }

  /* Claude's reading, with three rules and no fourth. Labelled "Claude's
   * reading, not a finding."; the EVIDENCE SENTENCE beside the verdict, never
   * the verdict alone; and the Hindi taken from the record's own `hi` rather
   * than translated here.
   *
   * A reading that is missing keeps the review and says so. Never a blank card
   * and never a fabricated verdict (§3.6).
   *
   * There is NOWHERE TO RECORD "Claude was wrong about fault", and that is
   * named rather than quietly dropped (§3.4): `rbreviewai` is
   * SERVER_INGEST_ONLY and v2 may add neither a field nor a store. So a
   * disagreement is recorded through what exists — a conversation note, an
   * incident, or reassigning the crew member — and the buttons above say so in
   * their own words instead of an "I disagree" control that writes nothing. */
  function readingCard(ai) {
    if (!ai) {
      return '<div class="card rv-read"><p class="drow">' + esc(say('rvNotRead')) + '</p></div>';
    }
    var hi = typeof root.document !== 'undefined' && root.document && root.document.documentElement
      && String(root.document.documentElement.lang || '').toLowerCase().indexOf('hi') === 0;
    var why = hi ? (ai.hi || ai.en || '') : (ai.en || '');
    var faults = (ai.faults || []).join(', ');
    var topics = (ai.topics || []).join(', ');
    return '<div class="card rv-read">'
      + '<p class="drow rv-label">' + esc(say('rvReading')) + '</p>'
      + '<p class="drow">' + esc(say('rvFault', { who: faults })
        + (topics ? ' · ' + topics : '')
        + ' · ' + say('rvSafety', { yn: say(ai.safety ? 'rvYes' : 'rvNo') })
        + ' · ' + say('rvSeverity', null, isNum(ai.severity) ? ai.severity : 0)) + '</p>'
      + (why ? '<p class="drow">' + esc(say('rvWhy', { text: why })) + '</p>' : '')
      + '</div>';
  }

  /* The conversation-note sheet. The label is the same as People's, in the same
   * words, and it is drawn ABOVE the box: the reader has to know what kind of
   * writing this is before they write ([E] 4a42e38, §2.6). Append-only in the
   * store, so there is no edit and no delete control — absent, not disabled —
   * and the sheet says so before the text box. */
  /* Round 6b (item 6): the note says whom it is about and which review it is about. One person traced: theirs. Two
   * or more (a driver and a conductor that night): the sheet asks which, and nothing is preset -- a talk written
   * against the wrong person is a record nobody can take back. `choices` is [{id, name}]. */
  function noteSheet(who, crewId, choices, reviewId) {
    var pickOne = '', i;
    if (choices && choices.length > 1) {
      pickOne = '<fieldset class="rv-who"><legend class="rv-label">' + esc(say('rvNoteWho')) + '</legend>';
      for (i = 0; i < choices.length; i++) {
        pickOne += '<label class="rv-who-o"><input type="radio" name="rv-who" data-field="who" value="'
          + esc(choices[i].id) + '"> ' + esc(choices[i].name) + '</label>';
      }
      pickOne += '</fieldset>';
    }
    return '<form class="rv-note-sheet" data-sheet="rvnote" data-crew="' + esc(pickOne ? '' : (crewId || '')) + '"'
      + ' data-review="' + esc(reviewId || '') + '">'
      + '<p class="rv-label">' + esc(say('rvNoteLabel', { name: pickOne ? '' : (who || '') })) + '</p>'
      + '<p class="drow">' + esc(say('rvNoteOnce')) + '</p>'
      + pickOne
      + '<label class="num"><span class="num-l">' + esc(say('rvNoteText')) + '</span>'
      + '<textarea class="field" rows="4" data-field="text"></textarea></label>'
      + '<p class="drow">' + esc(say('rvNotSavedYet')) + '</p>'
      + '<p class="drow rv-note-why" data-note-why hidden>' + esc(say('rvNoteChoose')) + '</p>'
      /* §3.7: aria-disabled until there IS text, which is a write that cannot
       * be made yet rather than one the person may not make — so this one is a
       * disabled control and not an absent one. The label keeps saying Save,
       * because nothing is happening. */
      + '<button type="button" class="btn btn-primary" aria-disabled="true" data-act="rvNoteSave">'
      + esc(say('rvSave')) + '</button></form>';
  }

  function incidentSheet(crewId, busId) {
    var kinds = [['scratch', 'rvIncScratch'], ['dent', 'rvIncDent'],
                 ['harsh-brake', 'rvIncHarsh'], ['accident', 'rvIncAccident']], opts = '', i;
    for (i = 0; i < kinds.length; i++) {
      opts += '<option value="' + kinds[i][0] + '">' + esc(say(kinds[i][1])) + '</option>';
    }
    return '<form class="rv-inc-sheet" data-sheet="rvinc" data-crew="' + esc(crewId || '') + '"'
      + ' data-bus="' + esc(busId || '') + '">'
      + '<label class="num"><span class="num-l">' + esc(say('rvIncKind')) + '</span>'
      + '<select class="select" data-field="type">' + opts + '</select></label>'
      + '<label class="num"><span class="num-l">' + esc(say('rvIncidentWhat')) + '</span>'
      + '<textarea class="field" rows="3" data-field="note"></textarea></label>'
      + '<p class="drow">' + esc(say('rvNotSavedYet')) + '</p>'
      + '<button type="button" class="btn btn-primary" aria-disabled="true" data-act="rvIncSave">'
      + esc(say('rvSave')) + '</button></form>';
  }

  /* "Someone else": that bus's own crew FIRST, then the whole roll. The bus's
   * crew comes from what redPro observed on that bus, which is the evidence the
   * reader already has in front of them. */
  function chooseSheet(pairId, crewBank, onBus) {
    var out = '', i, seen = {};
    for (i = 0; i < (onBus || []).length; i++) {
      if (seen[onBus[i]]) continue;
      seen[onBus[i]] = true;
      out += '<button type="button" class="v2row" data-act="rvPickCrew" data-pair="' + esc(pairId) + '"'
        + ' data-crew="' + esc(onBus[i]) + '"><span class="lead">' + draw('bus', 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc(nameOf(crewBank, onBus[i]) || onBus[i]) + '</div></div></button>';
    }
    for (i = 0; i < (crewBank || []).length; i++) {
      if (!crewBank[i] || crewBank[i]._deleted || seen[crewBank[i].id]) continue;
      out += '<button type="button" class="v2row" data-act="rvPickCrew" data-pair="' + esc(pairId) + '"'
        + ' data-crew="' + esc(crewBank[i].id) + '"><span class="lead">' + draw('person', 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc(crewBank[i].name || crewBank[i].id) + '</div></div></button>';
    }
    return '<div class="rv-choose">' + out + '</div>';
  }

  /* ====================================================================== *
   * THE WRITES. `rbalias` only, and only four fields on it: `status`,
   * `crewId`, `decidedBy`, `decidedAt`. A human write STRIPS Claude's `auto`,
   * `reason` and `evidence`, as v1 already does and as `_guard_rbalias`
   * enforces — and the server keeps the previous answer in `history` (last 20),
   * which is what makes every one of these reversible. NO NEW FIELD.
   * ====================================================================== */

  function aliasRecord(pair, status, crewId, me) {
    return {
      id: pair.id, name: pair.typed, regNo: pair.reg, role: pair.role,
      status: status, crewId: status === 'crew' ? crewId : null,
      decidedBy: me && me.id ? me.id : null, decidedAt: Date.now()
    };
  }

  /* ====================================================================== *
   * ONE delegated listener
   * ====================================================================== */

  var handler = null;
  var scroller = null;

  /* THE STORES THIS SCREEN READS, and six of the nine are in no load list in
   * all of v2 — REV-FLOW F3 on this screen. Measured on the owner's Reviews:
   * `Complaints 0` and `Names to confirm 0`, drawn as HARD ZEROS over
   * `rbcomplaints` and `rbalias` that nothing had ever asked IndexedDB for.
   * Those two counts reaching a real zero is the point of the screen, so a
   * zero that means "never read" is the whole of §4.1 #7 in two numbers.
   *
   * `crewnotes` is written here (the office's conversation log) and `buses` and
   * `drivers` are read for names; both of the latter are in FIRST_STORES and
   * are in this list anyway, because what a screen reads is one list and not
   * two. `itslookup` is NOT here and must never be: the comment above
   * `aliasIndex` says why. */
  var STORES = ['rbservices', 'rbreviews', 'rbcomplaints', 'rbassign', 'rbalias',
                'rbreviewai', 'rbaliasai', 'buses', 'drivers', 'incidents', 'crewnotes'];

  /* The read, and the only place this screen asks IndexedDB for anything. From
   * `mount()` and nowhere else; the `.then` is what puts the rows on screen
   * without waiting for `boot.js`'s next four-second tick, and `loading` keeps
   * a mount that lands mid-read from stacking a second one over the first. */
  var loading = false;

  function load() {
    var c = root.Cache;
    if (loading || !c || typeof c.load !== 'function') return null;
    loading = true;
    return c.load(STORES).then(function () { loading = false; if (c.landed) c.landed(reread); else reread(); },
                               function () { loading = false; });
  }

  // Only while this is still the screen on the page.
  function reread() {
    var R = root.Router;
    var c = R && R.current ? R.current() : null;
    if (!c || c.id !== ID) return;
    redraw();
  }

  function mount() {
    // The read is the first statement, above the listener guard. `duty.js`'s
    // mount says why the position and not the guard is the point.
    load();
    if (handler) return handler;
    handler = onClick;
    if (root.document && typeof root.document.addEventListener === 'function') {
      root.document.addEventListener('click', handler);
      /* The search box and the scroll container are the two things a click
       * listener cannot carry. Both are registered here rather than inline, so
       * the click path stays the single delegated listener the gate checks. */
      root.document.addEventListener('input', onInput);
      scroller = onScroll;
      root.document.addEventListener('scroll', scroller, true);
    }
    return handler;
  }

  /* The other half of `mount()`, and INTEGRATION-NOTES 17's step 2. `Shell.mount`
   * calls it when it mounts a different screen, so what `mount()` added comes
   * off exactly when this screen stops being the one on the page.
   *
   * It removes the SAME function reference `mount()` registered — every handler
   * here is a named module-level function for that reason: `removeEventListener`
   * matches on identity, and a fresh closure per mount would remove nothing
   * while looking exactly like this. `handler` goes back to null with it, or the
   * screen would never re-arm. */
  function unmount() {
    var d = root.document;
    if (handler && d && typeof d.removeEventListener === 'function') {
      d.removeEventListener('click', handler);
      d.removeEventListener('input', onInput);
      /* `true` AGAIN. The scroll listener was registered in the CAPTURE phase,
       * and a removal that leaves the third argument off is matching a
       * different listener: it removes nothing and reports nothing. */
      if (scroller) d.removeEventListener('scroll', scroller, true);
    }
    handler = null;
    scroller = null;
    visits++;                        // the next time the screen is drawn is another visit (round 6 returned)
    return true;
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;

    /* THE EARLY RETURN, before [data-act] or [data-nav] is read. The search
     * field is a form control on every state of this screen and the note sheet
     * is another; a field whose click reached the row handler is what threw the
     * storekeeper off the screen mid-count (predeploy-gate.sh:1416). */
    if (t.closest(FIELDS)) return;

    var el = t.closest('[data-act]');
    if (el) return act(ev, el.getAttribute('data-act'), el);

    var tb = t.closest('[data-tab]');
    if (tb) {
      // A tab changes what is drawn and NEVER pushes a route: a back press must
      // leave the screen, not walk back through tabs.
      if (ev.preventDefault) ev.preventDefault();
      pick(tb.getAttribute('data-tab'));
      return redraw();
    }
    var fl = t.closest('[data-filter]');
    if (fl) {
      if (ev.preventDefault) ev.preventDefault();
      filter(fl.getAttribute('data-filter'));
      return redraw();
    }
    var rv = t.closest('[data-review]');
    if (rv) {
      if (ev.preventDefault) ev.preventDefault();
      return openReview(rv.getAttribute('data-review'));
    }
    var cs = t.closest('[data-case]');
    if (cs) {
      if (ev.preventDefault) ev.preventDefault();
      return openCase(cs.getAttribute('data-case'));
    }
  }

  function act(ev, what, el) {
    if (ev && ev.preventDefault) ev.preventDefault();
    if (what === 'rvConfirm') return confirmPair(el);
    if (what === 'rvGeneric') return genericPair(el);
    if (what === 'rvElse') return openChoose(el);
    if (what === 'rvPickCrew') return pickCrew(el);
    if (what === 'rvGroup') return groupConfirm(el);
    if (what === 'rvNote') return openNote(el);
    if (what === 'rvNoteSave') return saveNote(el);
    if (what === 'rvIncident') return openIncident(el);
    if (what === 'rvIncSave') return saveIncident(el);
    if (what === 'rvAskRead') return askServer(el, 'aiReviews');
    if (what === 'rvLookup') return lookup(el);
    if (what === 'rvTraceRetry') {
      // Ask the server again for who each review is about, and draw the waiting line while it is out.
      if (root.CrewRv && typeof root.CrewRv.get === 'function') root.CrewRv.get(true);
      return redraw();
    }
    if (what === 'rvPersonAll') {
      // Out of one person's reviews, to every review: a step, so Back returns to that person's list.
      var R = root.Router;
      if (R && typeof R.go === 'function') return R.go(ID, null);
      return redraw();
    }
    if (what === 'rvAskName') return askServer(el, 'aiNames');
    if (what === 'rvWrongCrew') {
      // Jumps to the name queue filtered to that bus. Still this screen, so
      // still not a route.
      busFilter = el.getAttribute('data-reg') || null;
      pick('names');
      if (root.V2 && root.V2.closeSheet) root.V2.closeSheet();
      return redraw();
    }
  }

  function onInput(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.getAttribute !== 'function') return;
    if (t.getAttribute('data-rv-find') !== null) {
      search(t.value);
      return repaintResults();
    }
    /* A sheet's Save becomes pressable the moment there is something to save.
     * No redraw: a sheet redrawn under a typing hand loses what was typed, and
     * §3.6's "Not saved until you press Save" is only true if the text stays. */
    if (t.getAttribute('data-field') !== null) armSave(t);
  }

  function armSave(field) {
    var form = typeof field.closest === 'function' ? field.closest('[data-sheet]') : null;
    if (!form || typeof form.querySelector !== 'function') return;
    var text = form.querySelector('textarea[data-field]');
    var save = form.querySelector('[data-act="rvNoteSave"], [data-act="rvIncSave"]');
    if (!save) return;
    if (text && String(text.value || '').trim()) save.removeAttribute('aria-disabled');
    else save.setAttribute('aria-disabled', 'true');
  }

  /* The window moves on scroll, and `--row-h` is read ONCE off the container —
   * not once per row. Measuring a row is the rule this screen would break
   * first and it is the rule windowing cannot survive. */
  function onScroll(ev) {
    var el = ev && ev.target;
    if (!el || typeof el.getAttribute !== 'function') return;
    if (el.getAttribute('data-rv-scroll') === null) return;
    scrollAt = el.scrollTop || 0;
    var h = rowHeight(el);
    if (!(h > 0)) return;
    var want = Math.max(0, Math.floor(el.scrollTop / h) - OVERSCAN);
    if (want === first) return;
    window_(want);
    if (!repaintList()) redraw();
  }

  function rowHeight(el) {
    var g = root.getComputedStyle;
    if (typeof g !== 'function') return 0;
    try { return parseFloat(g(el).getPropertyValue('--row-h')) || 0; } catch (e) { return 0; }
  }

  // The route's own params go with it: Reviews narrowed to one person stays narrowed after a redraw (round 6b).
  function redraw() {
    var c = root.Router && root.Router.current ? root.Router.current() : null;
    if (root.Shell && typeof root.Shell.mount === 'function') {
      root.Shell.mount(ID, c && c.id === ID ? (c.params || null) : null);
    }
  }

  function state() { return root.S || null; }
  function cacheOf(name) { var s = state(); return (s && s.cache && s.cache[name]) || []; }

  function indexes() {
    return { route: serviceIndex(cacheOf('rbservices')), assign: assignIndex(cacheOf('rbassign')),
             alias: aliasIndex(cacheOf('rbalias')) };
  }

  /* Which crew members and which bus the OPEN review is about, so the note and
   * incident sheets write against the people the reader is looking at rather
   * than asking them to pick the name again. */
  var openCrew = [];               // [{id, name}] the server traced the open review to
  var openBusId = null;
  var openReviewId = null;
  /* This page's ITS asks, by review id (round 6b, item 7): 'asking', then 'found', 'nothing' or 'failed'. In memory
   * only; the answer itself is the server's and arrives through the crew answer and the pull. */
  var looked = {};

  // The notes written about one review (round 6b, item 6), newest first, from the office's conversation log.
  function notesAbout(m, id) {
    var all = rowsOf(m, 'crewnotes'), out = [], i;
    for (i = 0; i < all.length; i++) if (all[i] && !all[i]._deleted && all[i].reviewId === id) out.push(all[i]);
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out;
  }
  function notesHtml(m, notes) {
    if (!notes.length) return '';
    var users = rowsOf(m, 'users'), crewBank = rowsOf(m, 'drivers'), out = '', i, n, when;
    for (i = 0; i < notes.length; i++) {
      n = notes[i];
      when = isNum(n.at) ? dateWords(n.at) + ' ' + hhmm(n.at) : '';
      out += '<div class="rv-noted"><p class="rv-label">' + esc([nameOf(crewBank, n.crewId), when,
        nameOf(users, n.by)].filter(function (x) { return x; }).join(' · ')) + '</p>'
        + '<p class="rv-noted-t">' + esc(n.text || '') + '</p></div>';
    }
    return '<div class="card rv-notes"><p class="drow rv-label">' + esc(say('rvNotesHead')) + '</p>' + out + '</div>';
  }

  // Who the open review is about, in words: the server's crew and how each was found, or what it found instead.
  function crewWords(tr, ans, crewBank) {
    if (!tr) {
      if (!held(ans)) {
        return say(ans && ans.state === 'offline' ? 'rvTraceNeedsConn'
          : (ans && ans.state === 'failed' ? 'rvTraceFailed' : 'rvTraceAsking'));
      }
      return say('rvNobody');
    }
    if (tr.confidence === 'conflict') return say('rvDisagree');
    var crew = Array.isArray(tr.crew) ? tr.crew : [], line = '', i, j, how;
    for (i = 0; i < crew.length; i++) {
      how = [];
      for (j = 0; j < (crew[i].vias || []).length; j++) if (VIA_WORD[crew[i].vias[j]]) how.push(say(VIA_WORD[crew[i].vias[j]]));
      line += (line ? ' · ' : '') + (nameOf(crewBank, crew[i].crewId) || say('rvSomeone'))
        + ' (' + say(crew[i].role === 'conductor' ? 'rvSeatConductor' : 'rvSeatDriver')
        + (how.length ? ', ' + how.join(', ') : '') + ')';
    }
    return line || say('rvNobody');
  }

  /* LOOK UP IN ITS (round 6b, item 7; group G row 19). The owner and the supervisor -- the two logins the server
   * lets ask ITS -- on a review the server traced to nobody, with the booking's reference on this device (it is
   * sent to these two logins and is never drawn). Absent offline, with the reason. While asking: "Asking ITS...".
   * After: the crew ITS found (the answer is read again, so the row names them too), or that ITS had nothing. */
  /* The two asks of the server on an opened review -- Claude's reading and the ITS lookup -- are the owner's and the
   * supervisor's: the server refuses everybody else (/ai/reviews, /its/lookup), and the old app offered both only
   * to them (`aiReviewsCard`, `itsCard`: can(role, 'dashboard')). Offered to the office, the reading's button met a
   * 403 the screen reported as "Needs a connection" (round 6b, item 7). */
  function mayLookup(role) { return can(role, 'dashboard'); }
  function lookupHtml(m, rec, tr, role) {
    var id = rec.id, st = looked[id] || null;
    if (st === 'asking') return '<p class="rv-note" role="status">' + esc(say('rvLookingUp')) + '</p>';
    if (st === 'nothing') return '<p class="rv-note">' + esc(say('rvItsNothing')) + '</p>';
    if (st === 'found' && tr && tr.crew && tr.crew.length) {
      return '<p class="rv-note">' + esc(say('rvItsFound', { who: crewWords(tr, null, rowsOf(m, 'drivers')) })) + '</p>';
    }
    if (!mayLookup(role) || !tr || tr.confidence !== 'none' || !hasRef(rec)) return '';
    var again = st === 'failed' ? '<p class="rv-note">' + esc(say('rvItsFailed')) + '</p>' : '';
    if (m && m.offline) {
      return again + '<p class="rv-note">' + draw('offline', 16) + ' ' + esc(say('rvNeedsConn')) + '</p>';
    }
    return again + '<button type="button" class="btn" data-act="rvLookup" data-review="' + esc(id) + '">'
      + esc(say('rvLookup')) + '</button>';
  }
  /* The booking reference, read in this one place and only to hand to our own server's ITS ask: never drawn, never
   * in a label. The office is not sent it (v2_perms.FIELD_REDACT) and is not offered the ask. */
  function refOf(rec) { var p = rec ? rec.pnr : null; return p == null ? '' : String(p).replace(/\D/g, ''); }
  function hasRef(rec) { return refOf(rec).length >= 5; }

  /* THE OPENED REVIEW, BUILT ONCE FOR BOTH PLACES IT IS DRAWN. §3.1: at yard it
   * is a sheet and at desk it is a panel in the remaining column — "same
   * markup, no <dialog>, because at desk the list and the review are read
   * together". One builder, so the two cannot drift. Who it is about is the
   * server's answer (round 6b), as on the row it was opened from. */
  function openView(m, id) {
    var ans = crewAnswer(m), tr = traceOf(ans, id);
    var rec = byId(rowsOf(m, 'rbreviews'), id) || tr;
    if (!rec) return null;
    var crewBank = rowsOf(m, 'drivers');
    var crew = tr && Array.isArray(tr.crew) ? tr.crew : [], people = [], i;
    for (i = 0; i < crew.length; i++) people.push({ id: String(crew[i].crewId), name: nameOf(crewBank, crew[i].crewId) || say('rvSomeone') });
    var ai = byId(rowsOf(m, 'rbreviewai'), 'ai-' + id) || (tr && tr.ai) || null;
    var role = m && m.user ? String(m.user.role) : null;
    var at = parseLocal(rec.boardAt);
    if (at === null && rec.date) at = parseLocal(rec.date);
    var reg = tr ? (tr.regNo || '') : '';
    return {
      id: id,
      crew: people,
      busId: (tr && tr.busId) || busIdIn(rowsOf(m, 'buses'), reg),
      title: (isNum(rec.stars) ? say('rvStars', null, rec.stars) : '')
        + (at === null ? '' : ' · ' + dateWords(at)),
      html: reviewSheet({ reg: reg, route: routeWords(rec), comment: rec.comment }, ai, crewWords(tr, ans, crewBank), {
        // A note is about somebody: offered when the server traced the review to at least one person.
        mayNote: can(role, 'crewNote') && people.length > 0, mayIncident: can(role, 'logIncident') && people.length > 0,
        mayName: can(role, 'manageDrivers'),
        // The ask is offered only where there is nothing to read yet, only to the two logins the server lets ask,
        // and only when there is a connection to ask over.
        ai: !!ai, ask: mayLookup(role) ? ask({ offline: !!(m && m.offline) }, 'rvAskRead') : '',
        lookup: lookupHtml(m, rec, tr, role),
        notes: notesHtml(m, notesAbout(m, id)),
        // The record's own mark first: the server sets `_redacted` when it takes
        // the journey out, so the line follows the data.
        redacted: rec._redacted === true || role === 'office'
      })
    };
  }

  function openReview(id) {
    var s = state();
    var view = openView(modelOf(s), id);
    if (!view) return;
    openCrew = view.crew;
    openBusId = view.busId;
    openReviewId = id;
    /* At desk the review is a PANEL beside the list and not a dialog, so the
     * press sets which one is open and the screen redraws. At yard there is no
     * room for two columns, so it is a sheet. */
    if (density === 'desk') {
      openId = id;
      return redraw();
    }
    if (root.V2 && typeof root.V2.openSheet === 'function') root.V2.openSheet(view.title, view.html);
  }

  /* What a press works from: the frame's own model when it is there (so the answer and the cache are the ones the
   * screen was drawn with), else the session state. */
  function modelOf(s) {
    var Sh = root.Shell, c = root.Router && root.Router.current ? root.Router.current() : null;
    if (Sh && typeof Sh.model === 'function') {
      try { return Sh.model(ID, c ? c.params : null); } catch (e) { /* the session state stands */ }
    }
    return s || {};
  }

  // The review carries a registration; `buses` is the one store that turns it
  // into the id an `incidents` record is keyed by.
  function busIdIn(buses, reg) {
    if (!reg) return null;
    for (var i = 0; i < buses.length; i++) {
      if (buses[i] && !buses[i]._deleted && normReg(buses[i].regNo) === normReg(reg)) return buses[i].id;
    }
    return null;
  }

  function openCase(id) {
    var v = root.V2;
    if (!v || typeof v.openSheet !== 'function') return;
    var rec = byId(cacheOf('rbcomplaints'), id);
    if (!rec) return;
    var r = complaintRow(rec);
    var notes = '', i, list = rec.notes || [];
    for (i = 0; i < list.length; i++) {
      notes += '<p class="drow">' + esc(String(list[i].at || '') + ' · ' + String(list[i].text || '')) + '</p>';
    }
    v.openSheet(r.caseNumber, '<div class="rv-sheet">'
      + '<p class="drow">' + esc((r.route || '') + (r.date ? ' · ' + r.date : '')) + '</p>'
      + '<blockquote class="card rv-said">' + esc(r.issue) + '</blockquote>'
      + (r.resolution ? '<p class="drow">' + esc(r.resolution) + '</p>' : '')
      + (notes ? '<div class="card">' + notes + '</div>' : '')
      + '</div>');
  }

  function pairFrom(el) {
    var row = el && typeof el.closest === 'function' ? el.closest('[data-pair]') : null;
    var id = row ? row.getAttribute('data-pair') : (el ? el.getAttribute('data-pair') : null);
    if (!id) return null;
    var s = state();
    var qrows = queueRows({ cache: (s && s.cache) || {} }, indexes(), cacheOf('drivers'));
    return byId(qrows, id);
  }

  async function writeAlias(el, pair, status, crewId, word) {
    if (!pair || !root.DB) return;
    if (el && el.getAttribute('aria-disabled') === 'true') return;
    if (el) {
      el.setAttribute('aria-disabled', 'true');
      if ('textContent' in el) el.textContent = say('rvSaving');
    }
    var me = (state() || {}).user || null;
    try { await root.DB.put('rbalias', aliasRecord(pair, status, crewId, me)); }
    catch (e) {
      if (el) el.removeAttribute('aria-disabled');
      if (root.V2 && root.V2.toast) root.V2.toast(say('rvNotSent'), { kind: 'warn' });
      return;
    }
    if (root.V2 && root.V2.toast) root.V2.toast(say(word), { kind: 'ok' });
    redraw();
  }

  function confirmPair(el) {
    var pair = pairFrom(el);
    if (!pair) return;
    // No pick means the label said "Choose the crew member", so the press opens
    // the list rather than writing a name nobody chose.
    var crewId = el.getAttribute('data-crew') || pair.pick;
    if (!crewId) return openChoose(el);
    return writeAlias(el, pair, 'crew', crewId, 'rvSavedName');
  }

  function genericPair(el) {
    var pair = pairFrom(el);
    if (!pair) return;
    return writeAlias(el, pair, 'generic', null, 'rvSavedName');
  }

  function openChoose(el) {
    var pair = pairFrom(el), v = root.V2;
    if (!pair || !v || typeof v.openSheet !== 'function') return;
    v.openSheet(say('rvSomeoneElse'), chooseSheet(pair.id, cacheOf('drivers'), onBusCrew(pair)));
  }

  // The crew the duty log and the confirmed names already put on that bus.
  function onBusCrew(pair) {
    var ix = indexes(), out = [], k, al;
    for (k in ix.alias) {
      if (!has(ix.alias, k)) continue;
      al = ix.alias[k];
      if (al.status === 'crew' && al.crewId && normReg(al.regNo) === normReg(pair.reg)) out.push(al.crewId);
    }
    return out;
  }

  function pickCrew(el) {
    var pair = pairFrom(el);
    var crewId = el.getAttribute('data-crew');
    if (!pair || !crewId) return;
    if (root.V2 && root.V2.closeSheet) root.V2.closeSheet();
    return writeAlias(null, pair, 'crew', crewId, 'rvSavedName');
  }

  /* THE GROUP CONFIRM, AND IT SHOWS ITS WORK. The first press REVEALS the rows
   * — the queue is narrowed to that bus and the button is `aria-disabled` until
   * they are on screen — and only the second press writes. No bulk action
   * without the list in front of the reader (§3.3). */
  async function groupConfirm(el) {
    var s = state(), reg = el.getAttribute('data-reg');
    if (!reg) return;
    if (busFilter !== reg) {
      busFilter = reg;
      el.setAttribute('aria-disabled', 'true');
      return redraw();
    }
    var qrows = queueRows({ cache: (s && s.cache) || {} }, indexes(), cacheOf('drivers'));
    var me = (s || {}).user || null, done = 0, i;
    el.setAttribute('aria-disabled', 'true');
    for (i = 0; i < qrows.length; i++) {
      if (normReg(qrows[i].reg) !== normReg(reg) || !qrows[i].pick || qrows[i].byClaude) continue;
      if ('textContent' in el) el.textContent = say('rvSavingN', null, qrows.length - done);
      try { await root.DB.put('rbalias', aliasRecord(qrows[i], 'crew', qrows[i].pick, me)); done++; }
      catch (e) { break; }
    }
    // One toast naming the number, after the writes, never one per row.
    if (root.V2 && root.V2.toast) {
      root.V2.toast(done ? say('rvSavedGroup', null, done) : say('rvNotSent'),
                    { kind: done ? 'ok' : 'warn' });
    }
    redraw();
  }

  /* The one server call on this screen, and it is the collector's and not a
   * write of ours: it asks the server to read reviews, or to match typed names,
   * and the answers arrive as `rbreviewai` / `rbaliasai` records on the next
   * pull. SERVER_INGEST_ONLY both of them, so nothing here writes either. */
  async function askServer(el, fn) {
    var sy = root.Sync;
    if (!sy || typeof sy[fn] !== 'function') return;
    if (el.getAttribute('aria-disabled') === 'true') return;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('rvSaving');
    var out;
    try { out = await sy[fn](); } catch (e) { out = { error: 'failed' }; }
    el.removeAttribute('aria-disabled');
    if (root.V2 && root.V2.toast && out && out.error) {
      root.V2.toast(say('rvNeedsConn'), { kind: 'warn' });
    }
    redraw();
  }

  function openNote(el) {
    var v = root.V2;
    if (!v || typeof v.openSheet !== 'function' || !openCrew.length) return;
    var one = openCrew.length === 1 ? openCrew[0] : null;
    v.openSheet(say('rvWriteSaid'), noteSheet(one ? one.name : '', one ? one.id : null, openCrew, openReviewId));
  }

  // A form's fields by their data-field name; of a set of radio buttons, the one chosen (round 6b).
  function formVals(sheet) {
    var d = root.document;
    var form = d && d.querySelector ? d.querySelector('[data-sheet="' + sheet + '"]') : null;
    if (!form || !form.querySelectorAll) return null;
    var nodes = form.querySelectorAll('[data-field]'), out = { _form: form }, i, f;
    for (i = 0; i < nodes.length; i++) {
      f = nodes[i];
      if (String(f.type || '').toLowerCase() === 'radio') {
        if (f.checked) out[f.getAttribute('data-field')] = f.value;
        continue;
      }
      out[f.getAttribute('data-field')] = f.value;
    }
    return out;
  }

  /* "WRITE WHAT WAS SAID" SAVES (round 6b, item 6). Pressed, it did nothing: the sheet wrote against the crew member
   * the device-side trace found, the office's device found nobody, and the save returned without a word. Now the
   * person is the server's (one traced: theirs; two: the one chosen, and Save says so when nobody is), the note is
   * the old app's own shape (`saveCrewNote`, app.js) with the score as it stood, plus the review it is about
   * (`reviewId`, the review record's id: a note is written once and never rewritten, so no older device can drop a
   * field it does not know). Then the copy is read again and the review drawn again, so the note is under it at once,
   * on the person's page too, and after a reload (it is in the outbox and goes to the server like every write). */
  async function saveNote(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var vals = formVals('rvnote');
    if (!vals || !String(vals.text || '').trim() || !root.DB) return;
    var crewId = vals.who || vals._form.getAttribute('data-crew');
    var why = vals._form.querySelector ? vals._form.querySelector('[data-note-why]') : null;
    if (!crewId) {
      if (why) why.removeAttribute('hidden');
      return;
    }
    if (why) why.setAttribute('hidden', '');
    var reviewId = vals._form.getAttribute('data-review') || null;
    var s = state() || {}, me = s.user || null, now = Date.now();
    var p = personOf(crewAnswer(modelOf(s)), crewId);
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('rvSaving');
    try {
      await root.DB.put('crewnotes', {
        id: 'cn-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        crewId: String(crewId), at: now, by: me && me.id ? me.id : null,
        kind: 'talked', text: String(vals.text).trim(),
        // The score as it stood when the conversation happened (the old app's own three fields).
        scoreAt: p && isNum(p.score) ? p.score : null,
        starsAt: p && isNum(p.avg) ? Number(p.avg.toFixed(2)) : null,
        reviewsAt: p && isNum(p.counted) ? p.counted : 0,
        reviewId: reviewId, createdAt: now, updatedAt: now
      });
    } catch (e) {
      el.removeAttribute('aria-disabled');
      if ('textContent' in el) el.textContent = say('rvSave');
      if (root.V2 && root.V2.toast) root.V2.toast(say('rvNoteFailed'), { kind: 'bad' });
      return;
    }
    if (root.V2 && root.V2.closeSheet) root.V2.closeSheet();
    await reread_('crewnotes');
    if (reviewId) openReview(reviewId);
    if (root.V2 && root.V2.toast) root.V2.toast(say('rvSavedNote'), { kind: 'ok' });
  }

  // One store read again from IndexedDB into the session copy, whatever read is already on its way.
  function reread_(store) {
    var c = root.Cache;
    if (!c || typeof c.load !== 'function') return Promise.resolve();
    return Promise.resolve(c.load([store])).then(function () {}, function () {});
  }

  function openIncident(el) {
    var v = root.V2;
    if (!v || typeof v.openSheet !== 'function' || !openCrew.length) return;
    v.openSheet(say('rvLogIncident'), incidentSheet(openCrew[0].id, openBusId));
  }

  /* The ITS ask itself. The server asks ITS, keeps what it found, and traces again; this then reads the answer again
   * (CrewRv.get(true)) and says what came of it. Nothing is written here. */
  async function lookup(el) {
    var id = el && el.getAttribute ? el.getAttribute('data-review') : null;
    var s = state() || {}, sy = root.Sync, C = root.CrewRv;
    var rec = id ? byId(cacheOf('rbreviews'), id) : null;
    var role = s.user ? String(s.user.role) : null;
    if (!rec || !hasRef(rec) || !mayLookup(role) || !sy || typeof sy.itsLookup !== 'function') return;
    if (el.getAttribute('aria-disabled') === 'true' || looked[id] === 'asking') return;
    looked[id] = 'asking';
    openReview(id);
    var out;
    try { out = await sy.itsLookup([refOf(rec)]); } catch (e) { out = { error: 'failed' }; }
    if (!out || (out.error && !out.lookedUp && !out.skipped)) {
      looked[id] = 'failed';
      return openReview(id);
    }
    var body = null;
    if (C && typeof C.get === 'function') { try { body = await C.get(true); } catch (e) { body = null; } }
    var tr = body && C.reviewOf ? C.reviewOf(body, id) : null;
    looked[id] = tr && tr.crew && tr.crew.length ? 'found' : 'nothing';
    openReview(id);
  }

  async function saveIncident(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var vals = formVals('rvinc');
    if (!vals || !String(vals.note || '').trim() || !root.DB) return;
    var crewId = vals._form.getAttribute('data-crew');
    if (!crewId) return;
    var me = (state() || {}).user || null, now = Date.now();
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('rvSaving');
    try {
      await root.DB.put('incidents', {
        id: 'inc-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        driverId: String(crewId), busId: vals._form.getAttribute('data-bus') || null,
        type: String(vals.type || 'scratch'), note: String(vals.note).trim(), photo: '', cost: 0,
        at: now, by: me && me.id ? me.id : null
      });
    } catch (e) { el.removeAttribute('aria-disabled'); return; }
    if (root.V2 && root.V2.closeSheet) root.V2.closeSheet();
    if (root.V2 && root.V2.toast) root.V2.toast(say('rvSavedIncident'), { kind: 'ok' });
  }

  /* ====================================================================== */

  register();

  var api = {
    render: render, model: model, mount: mount, unmount: unmount,
    tab: pick, filter: filter, search: search, windowFirst: window_, nameQueue: nameQueue,
    aliasId: aliasId, normReg: normReg, normName: normName, parseLocal: parseLocal,
    openAt: function (id) { if (id !== undefined) openId = id; return openId; },
    queueRows: queueRows, aliasRecord: aliasRecord, firstWords: firstWords,
    reviewSheet: reviewSheet, readingCard: readingCard, noteSheet: noteSheet,
    chooseSheet: chooseSheet, incidentSheet: incidentSheet,
    WINDOW: WINDOW,
    busFilter: function (reg) { if (reg !== undefined) busFilter = reg; return busFilter; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Reviews = api;
    if (root.Router && typeof root.Router.register === 'function') root.Router.register(ID, api);
    /* NO `mount()` here. The listener used to go on at script load, which was
     * the only thing that ever installed it (`Shell.mount` rendered and nothing
     * else), and it then outlived the screen for the whole session —
     * INTEGRATION-NOTES 17. `Shell.mount` now calls `mount()` on the way in and
     * `unmount()` on the way out, so a screen's listeners exist exactly while
     * the screen is the one on the page. A screen's load registers and nothing
     * more, which is what `index.html`'s script order has always claimed. */
  }
})(typeof window !== 'undefined' ? window : this);
