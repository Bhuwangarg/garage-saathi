/* Garage Saathi v2 — screen #3, Jobs. Plain script, no module system.
 * Test: test_v2_work.js. Spec: docs/v2/plan/screens-work.md section 2.
 *
 * "What is standing in the yard, for how long, and has it been started?" A row
 * answers three things — which bus, how long, started or not — and the fourth
 * tap opens the card. The card's contents are not on this screen.
 *
 * THE MECHANIC'S OWN-CARDS RULE IS NOT IN THIS FILE, AND THAT IS THE POINT.
 * It is `Jobcard.guard(card, me)`, and this screen's list builder calls it —
 * inside the function that produces the array, before any markup exists, which
 * is v2-ux.md section 4.3's "narrowed in the query, not in the view". The rule
 * leaked once because it was written twice (`c5c11a1`: `mine` was computed and
 * never enforced), so this file deliberately contains no idea of its own about
 * who is on a job: it does not read the crew fields and it does not compare an
 * id. If the guard is wrong, both screens are wrong together, which is the only
 * failure mode worth having.
 *
 * ONE DELEGATED LISTENER, returning early on
 * `closest('input, select, textarea, label, .num')` BEFORE it reads [data-act]
 * or [data-nav] — the new-card sheet carries an odometer .num, and
 * predeploy-gate.sh:508-511 already tests this regression.
 */
(function (root) {
  'use strict';

  var ID = 'jobs';

  /* The yard cap. Over this the list draws the oldest 200 and says so, because
   * at yard the row is two lines on purpose and windowing needs a row height it
   * can compute without measuring. The number is sized against a PLACEHOLDER
   * set on a developer's Mac — the office PC (Windows 7, Chrome 109, Core 2
   * Duo) has not been measured, DECISIONS.md section 9 says so, and
   * v2-frontend-slices.md section 5 names this slice as one whose design rests
   * on that reading. Tighten or loosen it when the reading exists. */
  var YARD_CAP = 200;
  var STALE_H = 48;                    // hours standing before the mark turns --bad

  var WORDS = {
    /* THE SCREEN'S OWN NAME. `Caps.SCREENS` names this id in its `word` field beside the English
     * `title`, and nothing registered it, so `Shell`'s nameOf() fell through to the title and the
     * nav, the header and every cross-reference to this screen drew UNMARKED English in Hindi mode.
     * Ten of the thirteen were like this. test_v2_words.js now fails on a `word` nobody registers. */
    scJobs: { en: 'Jobs', hi: 'काम' },  // FROM i18n-hi.js line 11 (jobs)
    jbNewCard: { en: 'New job card', hi: '' },
    jbTabOpen: { en: 'Open', hi: '' },
    /* The lists a count on Today opens (round 6, item 11), named as the card that opens them is; the Hindi of the
     * first is Today's card's own (i18n-hi.js hmWaitingSignoff), the rest drafted for the owner to correct. */
    jbListWaiting: { en: 'Waiting for someone else', hi: 'किसी और पर बाकी' },
    jbListParts: { en: 'Jobs waiting for parts', hi: 'पुर्जों का इंतज़ार करते काम' },
    jbListAll: { en: 'Show every job', hi: 'सारे काम दिखाएँ' },
    jbTabDone: { en: 'Completed', hi: '' },
    jbTabAway: { en: 'Away for repair', hi: '' },
    jbTabWorkload: { en: 'Mechanic workload', hi: '' },
    /* The strip's own, shorter words: four long ones made a segmented control two lines tall at 360. The long ones stay
     * for the places that name the tab (a sub-line, a list's name). */
    jbTabAwayS: { en: 'Away', hi: 'बाहर' },
    jbTabWorkS: { en: 'Mechanics', hi: 'मैकेनिक' },
    jbStanding: { en: '{n} standing', hi: '' },
    jbOpenBtn: { en: 'Open', hi: '' },
    jbNotStarted: { en: 'not started', hi: '' },
    jbStartedAt: { en: 'started {time}', hi: '' },
    jbNobodyYet: { en: 'Nobody on it yet', hi: '' },
    jbEnterMissing: { en: 'Enter time not recorded', hi: '' },
    jbBadgeNotStarted: { en: 'Not started', hi: '' },
    jbBadgeStarted: { en: 'Started', hi: '' },
    // Round 6, item 1: a card's stage read from what the old app writes (Jobcard.stage), with its Hindi.
    jbWorking: { en: 'being worked on', hi: 'चालू' },
    jbSignedOn: { en: 'signed off {date}', hi: '{date} को जाँचा गया' },
    jbSignedNoDate: { en: 'signed off', hi: 'जाँचा गया' },
    jbWaitingSince: { en: 'waiting for sign-off since {date}', hi: '{date} से जाँच बाकी' },
    jbWaitingNoDate: { en: 'waiting for sign-off', hi: 'जाँच बाकी' },
    jbBadgeSigned: { en: 'Signed off', hi: 'जाँचा गया' },
    jbBadgeWaiting: { en: 'Waiting for sign-off', hi: 'जाँच बाकी' },
    jbNoCloseDate: { en: 'No closing date is recorded on {n} of these cards.', hi: 'इनमें से {n} कार्ड पर बंद होने की तारीख़ दर्ज नहीं।' },
    jbCapLine: { en: '{shown} of {total} shown, oldest first. Use a filter to narrow this.', hi: '' },
    // Round 5 (audit D4, order item 1): a search over every card of the tab, Completed newest first, and the rest.
    jbCapLineNewest: { en: '{shown} of {total} shown, newest first.', hi: '{total} में से {shown} दिख रहे, सबसे नए पहले।' },
    jbSearch: { en: 'Find a bus, a name or a word', hi: 'बस, नाम या कोई शब्द खोजें…' },
    jbMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },
    jbNoMatch: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },
    // Round 5 (order item 2): the bus on a new card is the type-to-search picker, and Save says what is missing.
    jbFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },
    jbNeedBus: { en: 'Choose the bus first.', hi: 'पहले बस चुनिए।' },
    jbNeedFault: { en: 'Write what is wrong with it.', hi: 'क्या खराबी है, लिखिए।' },
    jbNoConn: { en: 'No connection since {time}', hi: '' },
    /* AND THE SAME SENTENCE WITH NO TIME IN IT, because a phone that has never
     * sent anything has no "since". REV-FLOW F6 was `lastSyncAt` seeded to 0
     * rather than null, so the epoch rendered as a clock time and this read
     * "No connection since 05:30" on a device that had never synced. With the honest
     * null the one above would render with an empty slot instead — a dangling
     * sentence, which is the same defect wearing better manners — so there are
     * two words for the two facts. */
    jbNoConnEver: { en: 'This phone has not sent anything yet', hi: '' },
    /* THE AWAY ROW'S SUB: the place and the vendor, never "Nobody on it yet". An away card has no
     * crew by design, so that sentence would be a complaint about a decision the app made. */
    jbAwayWhere: { en: 'In {place} \u00b7 {vendor}', hi: '' },
    jbAwayNoVendor: { en: 'In {place} \u00b7 no vendor recorded yet', hi: '' },
    jbHoursShort: { en: '{h} h', hi: '' },
    jbDaysShort: { en: '{d} d', hi: '' },
    jbWorkSub: { en: '{open} open · {rework} rework · {days} days average turnaround', hi: '' },
    // Round 8's branch, the audit's early look at 02c4504 (item 4): a mechanic's cards away for repair are not in his
    // list (the Open list is what stands in the yard), so they are counted apart and said where his count is.
    jbWorkSubAway: { en: '{open} open · {away} away for repair · {rework} rework · {days} days average turnaround', hi: '' },
    // Round 8, item 4 (round8-old-app-features-ui.md section 4).
    jbListMech: { en: 'Open cards of {name}', hi: '{name} के खुले कार्ड' },  // NEW (draft)
    jbListMechAway: { en: 'Not in this list: {n} more of {name}\'s cards, away for repair.',
                      hi: 'इस सूची में नहीं: {name} के {n} और कार्ड, बाहर मरम्मत पर।' },  // NEW (draft; बाहर मरम्मत पर is the old app's owAway)
    jbDaysUnknown: { en: 'Days could not be worked out for {n} closed cards: no time they came in or were closed.',
                     hi: '{n} बंद कार्ड के दिन नहीं निकल सके: उनके आने या बंद होने का समय नहीं है।' },  // NEW (draft)

    jbEmptyOpen: { en: 'Nothing standing in the yard', hi: '' },
    jbEmptyOpenHint: { en: 'Every bus is on the road.', hi: '' },
    jbEmptyDone: { en: 'No cards completed yet', hi: '' },
    jbEmptyAway: { en: 'No cards away for repair', hi: '' },
    jbEmptyWorkload: { en: 'No mechanics on the roll', hi: '' },
    jbEmptyWorkloadHint: { en: 'Add people in People.', hi: '' },
    jbEmptyMine: { en: 'No cards for you', hi: '' },
    jbEmptyMineHint: { en: 'The supervisor will put your name on one.', hi: '' },

    jbSheetTitle: { en: 'New job card', hi: '' },
    jbChooseBus: { en: 'Choose the bus', hi: '' },
    jbFault: { en: 'What is wrong?', hi: '' },
    jbPriority: { en: 'How urgent?', hi: '' },
    jbPrioHigh: { en: 'High', hi: '' },
    jbPrioMedium: { en: 'Medium', hi: '' },
    jbPrioLow: { en: 'Low', hi: '' },
    jbCrew: { en: 'Who is on it?', hi: '' },
    jbNobody: { en: 'Nobody yet', hi: '' },
    jbOdo: { en: 'Odometer reading', hi: '' },
    jbOdoNotWorking: { en: 'Odometer not working on this bus', hi: 'इस बस का ओडोमीटर काम नहीं कर रहा' },  // NEW round 8, the old app's odoBroken
    jbSave: { en: 'Save', hi: '' },
    jbSaving: { en: 'Saving...', hi: '' },

    jbThMechanic: { en: 'Mechanic', hi: '' },
    jbThOpen: { en: 'Open', hi: '' },
    jbThRework: { en: 'Rework', hi: '' },
    jbThDays: { en: 'Days', hi: '' },
    jbThAway: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' }  // NEW, the old app's owAway (i18n-hi.js)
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
    /* A count named in the values is the count (round 9): w() takes the count as its second argument and strips a
     * {n} it was not given, so "Show {n} more" read "Show  more" wherever the count came in the values, as the job
     * card's say() already knew (measured: evidence/round9/tools/countword9.js in the audit's folder). */
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s;
    if (registered && typeof root.w === 'function') s = root.w(id, n);
    else {
      var e = WORDS[id].en;
      s = typeof e === 'string' ? e : (n === 1 ? e.one : e.other);
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : s;
  }

  function jc() { return root.Jobcard || null; }
  function caps() { return root.Caps || null; }
  function can(role, cap) { var c = caps(); return !!(c && c.can(role, cap)); }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : ''; }

  function rowsOf(m, name) { return (m && m.cache && m.cache[name]) || []; }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function regOf(buses, id) { var b = byId(buses, id); return b ? (b.regNo || b.id) : String(id || ''); }
  function nameOf(users, id) { var u = byId(users, id); return u ? (u.name || u.id) : ''; }

  function hhmm(ms) {
    if (ms == null) return '';
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(), mi = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi;
  }

  /* "20 h" under 48 hours and "3 d" over, so the number is never "72 h". Given
   * to figure() as a `format`, never applied before it: formatting first is
   * exactly how an unknown reads as a zero. */
  function idleWords(ms) {
    var h = Math.floor(Number(ms) / 3600000);
    if (h < STALE_H) return say('jbHoursShort', { h: h });
    return say('jbDaysShort', { d: Math.floor(h / 24) });
  }

  function lastSyncAt() {
    var s = root.Sync;
    if (!s || typeof s.info !== 'function') return null;
    try { var i = s.info(); return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }

  /* ====================================================================== *
   * THE QUERY. Everything a row needs, and nothing a row may not have.
   * ====================================================================== */

  var FILTERS = ['open', 'done', 'away', 'workload'];
  var current = 'open';                // local, never a route: a back press must leave the screen

  function filter(id) {
    if (FILTERS.indexOf(String(id)) >= 0) current = String(id);
    return current;
  }

  function closed(c) { return c.status === 'done' || c.status === 'verified'; }
  /* AWAY IS WHERE THE BUS IS, NOT WHO DID THE WORK, and this tested the wrong field.
   *
   * It was `!!c.externalVendor` -- the vendor's NAME. The two are different facts and the tab got
   * both of them wrong, in opposite directions:
   *   - a bus standing IN OUR OWN YARD with a vendor's name typed on its card was counted as away,
   *     so `matches()` below removed it from Open. The work is in the bay, the card is not on the
   *     board, and nobody is looking at it.
   *   - a bus that really IS away, in another town, with no vendor name typed yet, was not counted
   *     as away and never reached this tab at all.
   * v1's own test is `isOutside = (j) => !!(j && j.outside)` (app.js:2927), and `v2-ux.md:628`
   * already recorded the decision: the away tick "is also overloaded onto the vendor field today
   * and gets its own state". `outside` is that state. */
  function away(c) { return !!c.outside; }

  function matches(c, which) {
    if (which === 'done') return closed(c);
    if (which === 'away') return away(c) && !closed(c);
    // Open is what is standing IN THE YARD, so a card away for repair is not in
    // it — that is what the Away tab is for, and "Every bus is on the road" is
    // the empty line this tab promises.
    return !closed(c) && !away(c);
  }

  /* THE LISTS A COUNT OPENS (round 6, item 11; the audit's D11: "the mechanic's Today says 10 open jobs and his Jobs
   * list shows 4, and 'See all (10)' opens Completed"). A count on Today and the rows its "See all" opens come from ONE
   * function, this one: Today counts with listCards, and this screen draws exactly those rows when it is opened with
   * `params.list`, with nothing typed in the search. Every list is narrowed by the one own-cards rule first
   * (visible, Jobcard.guard), as the tabs are.
   *   open     the Open tab: standing in the yard, not away. The supervisor's "Standing in the yard", and the
   *            mechanic's "Your jobs", which is the Open tab as he sees it.
   *   waiting  closed by me, waiting for somebody else's sign-off (the supervisor's "Waiting for someone else").
   *   parts    not closed, with a part asked for and not issued yet (the store's "Jobs waiting for parts"). */
  function hasRequested(c) {
    var pr = Array.isArray(c.partRequests) ? c.partRequests : [];
    for (var i = 0; i < pr.length; i++) if (pr[i] && pr[i].status === 'requested') return true;
    return false;
  }
  var LISTS = {
    open: function (c) { return matches(c, 'open'); },
    away: function (c) { return matches(c, 'away'); },
    waiting: function (c, me) { var g = jc(); return !!(g && typeof g.waitingOnOther === 'function' && g.waitingOnOther(c, me)); },
    parts: function (c) { return !closed(c) && hasRequested(c); }
  };
  var LIST_WORD = { waiting: 'jbListWaiting', parts: 'jbListParts' };
  /* The buses a list's cards stand for, one each; a card with no bus stands for none (round 6, item 11: Today's "In
   * shop" counted buses and this screen's "{n} standing" counted cards, so 27 and 30 were both drawn for one yard). */
  function busesOf(cards) {
    var seen = {}, out = [], i;
    for (i = 0; i < (cards || []).length; i++) {
      var b = cards[i] && cards[i].busId;
      if (b == null || b === '' || seen[String(b)]) continue;
      seen[String(b)] = true;
      out.push(String(b));
    }
    return out;
  }
  function listCards(key, m) {
    if (!Object.prototype.hasOwnProperty.call(LISTS, String(key))) return null;
    var me = (m && m.user) || null, all = visible(m), out = [], i;
    for (i = 0; i < all.length; i++) if (LISTS[key](all[i], me)) out.push(all[i]);
    return out;
  }
  function listOf(m) {
    var k = m && m.params && m.params.list;
    return k != null && Object.prototype.hasOwnProperty.call(LISTS, String(k)) ? String(k) : null;
  }
  /* Opened from a count: the search a person typed last time is not what the count counted, so it goes, once, when
   * the screen arrives with the list (not on every redraw, or nothing could be typed while it is open). */
  var listArrived = null;
  /* ARRIVED FROM A COUNT, ONCE PER ARRIVAL (round 6 returned, point 1). Which arrival this is: the history entry the
   * tab stands on (GsHistory.arrival: a new one for each step, the same through every redraw and on Back), else -- no
   * history, a node check -- this visit of the screen and the params it came with. Never the params object itself:
   * the router hands back a new copy of it on every redraw. */
  var visits = 0;
  function arrivalOf(params) {
    var H = root.GsHistory, k = H && typeof H.arrival === 'function' ? H.arrival() : null;
    return k !== null && k !== undefined ? 'h' + k : 'v' + visits + ':' + JSON.stringify(params == null ? null : params);
  }

  /* The list, narrowed and ordered. THE NARROWING IS HERE, inside the function
   * that produces the array: `Jobcard.guard` is the one own-cards rule and this
   * is one of its two call sites. */
  function visible(m) {
    var me = (m && m.user) || null;
    var all = rowsOf(m, 'jobcards');
    var g = jc();
    var out = [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i] || all[i]._deleted) continue;
      if (g && !g.guard(all[i], me)) continue;    // the rule, once, for both screens
      out.push(all[i]);
    }
    return out;
  }

  /* enterAt ascending, nulls LAST and flagged. A card with no enter time is not
   * a zero-hour card: "unknown" and "zero" must never look alike, so it sorts
   * to the end and its figure is a dash. */
  function byEnter(a, b) {
    var x = a.enterAt, y = b.enterAt;
    if (x == null && y == null) return String(a.id).localeCompare(String(b.id));
    if (x == null) return 1;
    if (y == null) return -1;
    return x - y || String(a.id).localeCompare(String(b.id));
  }

  /* COMPLETED IS NEWEST FIRST (order item 1). Every tab sorted by enterAt, oldest first: right for a card standing
   * in the yard (the bus standing longest comes first) and wrong for a closed one, where the card closed a minute ago
   * was the last row and, past 200, not drawn at all. A closed card is ordered by when it closed (signed off, else
   * closed, else the work done), newest first; one with no such time goes last. */
  function closedAt(c) { return c.verifiedAt || c.closedAt || c.completeAt || c.outAt || null; }
  function byClosedNewest(a, b) {
    var x = closedAt(a), y = closedAt(b);
    if (x == null && y == null) return byEnter(a, b);
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x || String(a.id).localeCompare(String(b.id));
  }

  /* THE SEARCH, over every card of the tab and not only the rows drawn: the bus, the fault, each mechanic on it and
   * what they are doing, the place it is away in and its vendor. Case ignored, anywhere in it (the catalogue's rule). */
  var query = '';
  var limit = YARD_CAP;              // how many rows the list draws: 200, and 200 more per "Show more"
  function setQuery(q) { query = q == null ? '' : String(q); limit = YARD_CAP; return query; }
  function cardText(c, users, buses) {
    var crew = jc() ? jc().crew(c) : [];
    var parts = [regOf(buses, c.busId), c.problem, c.outsideCity, c.externalVendor, c.id];
    for (var i = 0; i < crew.length; i++) parts.push(nameOf(users, crew[i].userId), crew[i].task);
    return parts.join(' ').toLowerCase();
  }

  function out() { return root.Outside || null; }

  /* The days a bus has been away, whole, from the ONE rule (Outside.awayDays: the same fields v1's
   * jobDownDays reads) and null until the reached-the-workshop time exists. Floored, so the number on
   * the row can never read 14 before the --bad threshold (OVERDUE_DAYS, tested on the unrounded value)
   * has been crossed. */
  function awayDaysOf(c, now) {
    var O = out();
    var d = O ? O.awayDays(c, now) : null;
    return d == null ? null : Math.floor(d);
  }

  /* The day a stage began, "12 Nov". */
  function dayName(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return null;
    return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
  /* A card's stage, from Jobcard.stage (round 6, item 1): read from `status` and the old app's dates, not from
   * `startAt`, which the old app does not write. Without the card module, as before. */
  function stageOf(c) {
    var J = jc();
    if (J && typeof J.stage === 'function') return J.stage(c);
    if (closed(c)) return { key: c.status === 'verified' ? 'verified' : 'done', closed: true, at: null };
    return c.startAt != null ? { key: 'working', closed: false, at: c.startAt } : { key: 'notStarted', closed: false, at: null };
  }
  function stageWords(st) {
    var day = dayName(st.at);
    if (st.key === 'verified') return day ? say('jbSignedOn', { date: day }) : say('jbSignedNoDate');
    if (st.key === 'done') return day ? say('jbWaitingSince', { date: day }) : say('jbWaitingNoDate');
    if (st.key === 'working') return st.at != null ? say('jbStartedAt', { time: hhmm(st.at) }) : say('jbWorking');
    return say('jbNotStarted');
  }

  function viewRow(c, m, users, buses, now) {
    var st = stageOf(c);
    var started = st.key !== 'notStarted';
    // A closed card runs no clock: what it shows is the day it was closed or signed off (round 6, item 1).
    var idle = (st.closed || c.enterAt == null) ? null : now - c.enterAt;
    var tone = st.closed ? 'dim' : started ? 'dim' : (idle != null && idle > STALE_H * 3600000 ? 'bad' : 'warn');
    var crew = jc() ? jc().crew(c) : [];
    var who = crew.length ? nameOf(users, crew[0].userId) : '';
    var task = crew.length ? crew[0].task : '';
    var sub;
    /* AN AWAY ROW ANSWERS "WHERE", NOT "HOW LONG IT HAS STOOD IN OUR YARD". Its sub is the place and the
     * vendor, its days come from the away arithmetic, and its tone is the days' (--warn under the
     * overdue limit, --bad at it), because the yard-standing tone would colour a bus that is not in the
     * yard. */
    if (away(c) && !closed(c)) {
      var raw = out() ? out().awayDays(c, now) : null;
      var place = String(c.outsideCity || '').replace(/^\s+|\s+$/g, '');
      var vendor = String(c.externalVendor || '').replace(/^\s+|\s+$/g, '');
      sub = !place ? (vendor || say('jbTabAway'))
        : vendor ? say('jbAwayWhere', { place: place, vendor: vendor })
          : say('jbAwayNoVendor', { place: place });
      var limit = out() ? out().OVERDUE_DAYS : 14;
      return { id: c.id, reg: regOf(buses, c.busId), fault: c.problem || '', who: '', task: '',
               idle: idle, tone: 'warn', started: started, sub: sub, away: true,
               days: awayDaysOf(c, now), daysTone: raw != null && raw >= limit ? 'bad' : 'warn' };
    }
    if (st.closed) sub = (who ? who + (task ? ' — ' + task : '') + ' · ' : '') + stageWords(st);
    else if (c.enterAt == null) sub = say('jbEnterMissing');
    else if (!who) sub = say('jbNobodyYet');
    else sub = who + (task ? ' — ' + task : '') + ' · ' + stageWords(st);
    return { id: c.id, reg: regOf(buses, c.busId), fault: c.problem || '', who: who, task: task,
             idle: idle, tone: tone, started: started, sub: sub, stage: st.key, closed: st.closed, day: dayName(st.at) };
  }

  /* WHICH TABS A ROLE MAY SEE, absent rather than empty. Away needs `outsideJob`: a mechanic has no
   * business knowing which vendor holds the unit, and this used to be `FILTERS.slice(0, 3)`, which is
   * ['open','done','away'] and handed the mechanic exactly that. Workload needs the scoreboard and is
   * never a mechanic's. Owner and supervisor hold both, so for them the strip is still four. */
  function tabsFor(role) {
    var out = [], i;
    for (i = 0; i < FILTERS.length; i++) {
      var f = FILTERS[i];
      if (f === 'away' && !can(role, 'outsideJob')) continue;
      if (f === 'workload' && (role === 'mechanic' || !can(role, 'viewScoreboard'))) continue;
      out.push(f);
    }
    return out;
  }

  function model(m) {
    register();
    var me = (m && m.user) || null;
    var role = me ? String(me.role) : null;
    var loading = !(m && m.cache) || m.cache.jobcards === undefined;
    var list = listOf(m);
    /* A mechanic's own Open list (round 8, item 4): the workload's row opens the Open list for him alone, by the one
     * crew rule (Jobcard.onJob), named for him. The Workload tab stays the current one, so Back comes back to it. */
    var who = list === 'open' && m.params && m.params.who != null && m.params.who !== '' ? String(m.params.who) : null;
    if (list && arrivalOf(m.params) !== listArrived) {
      listArrived = arrivalOf(m.params);
      setQuery('');
      if (list === 'open' && !who) filter('open');
    }
    var which = filter(m && m.filter);
    /* A tab this role does not have cannot be the current one: the strip remembers its last choice in a
     * module variable, so a mechanic who signs in on a phone an owner left on Away must not be shown it. */
    if (tabsFor(role).indexOf(which) < 0) which = filter('open');
    // The Open list IS the Open tab; the other lists are drawn under their own name, with no tab and no search.
    var named = list && list !== 'open' ? list : (who ? 'mech' : null);
    var users = rowsOf(m, 'users'), buses = rowsOf(m, 'buses');
    var now = Date.now();

    var mine = loading ? [] : visible(m);
    var i;
    // "{n} standing" is buses, as its word says: the buses the Open list stands for, Today's "In shop" (round 6).
    var open = loading ? 0 : busesOf(listCards('open', m)).length;

    var picked = [];
    var q = query.toLowerCase().replace(/^\s+|\s+$/g, '');
    var whoAway = 0;
    if (named === 'mech') {
      /* Not `open`: that name is the function's own count above, "{n} standing", and a `var` here wrote this array
       * over it, so his list's line read "— No data" (round 8's branch, found fixing the audit's item 4). */
      var g = jc(), inYard = loading ? [] : listCards('open', m), k;
      for (k = 0; k < inYard.length; k++) if (g && typeof g.onJob === 'function' && g.onJob(inYard[k], who)) picked.push(inYard[k]);
      picked.sort(byEnter);
      // ...and his cards away for repair, not in it: said once, under the list's name (the audit's early look, item 4).
      var gone = loading ? [] : listCards('away', m);
      for (k = 0; k < gone.length; k++) if (g && typeof g.onJob === 'function' && g.onJob(gone[k], who)) whoAway++;
    } else if (named) {
      picked = loading ? [] : listCards(named, m);
      picked.sort(named === 'waiting' ? byClosedNewest : byEnter);
    } else {
      for (i = 0; i < mine.length; i++) {
        if (!matches(mine[i], which)) continue;
        if (q && cardText(mine[i], users, buses).indexOf(q) < 0) continue;
        picked.push(mine[i]);
      }
      picked.sort(which === 'done' ? byClosedNewest : byEnter);
    }

    var total = picked.length;
    var shown = picked.slice(0, limit);
    var out = [];
    for (i = 0; i < shown.length; i++) out.push(viewRow(shown[i], m, users, buses, now));

    return {
      loading: loading, filter: which, role: role, me: me, list: named, who: who,
      whoName: who ? nameOf(users, who) : '', whoAway: whoAway,
      density: (m && m.density) || 'yard',
      // The card the desk's detail pane is showing (the split view, shell.js), so its row can be tinted.
      sel: m && m.sel != null ? String(m.sel) : null,
      offline: !!(m && m.offline), stale: !!(m && m.stale),
      at: lastSyncAt(),
      rows: out, total: total, open: open, capped: total > shown.length, more: Math.min(YARD_CAP, total - shown.length),
      query: query, newest: which === 'done',
      hasAny: mine.length > 0,
      workload: which === 'workload' ? workload(mine, users) : [],
      // The Mechanic workload tab is ABSENT for a mechanic — not empty, not
      // showing only themselves. It answers "who should take this job", which
      // is not a mechanic's question, and one row would read as a list of their
      // colleagues with the colleagues removed.
      tabs: tabsFor(role),
      mayAdd: can(role, 'addJob')
    };
  }

  /* Three numbers, never blended into one score — [E] 38e1914: "who should take
   * this job" is not a question one score answers. */
  /* A closed card's turnaround, the old app's (jobDownDays, mechanicScore): out minus enter when the card carries
   * both, else closed minus created. null for a card not closed, or one that carries neither pair (round 8, item 4:
   * "Days" read only out minus enter, which almost no card has, so it was a dash). */
  function turnaround(c) {
    if (!c || !closed(c)) return null;
    var n = function (x) { return typeof x === 'number' && isFinite(x) ? x : null; };
    var enter = n(c.enterAt), out = n(c.outAt), done = n(c.closedAt), made = n(c.createdAt);
    if (enter !== null && out !== null && out >= enter) return out - enter;
    if (made !== null && done !== null && done >= made) return done - made;
    return null;
  }

  function workload(cards, users) {
    var by = {}, g = jc(), i, j, unknownDays = 0;
    for (i = 0; i < cards.length; i++) {
      var crew = g ? g.crew(cards[i]) : [];
      for (j = 0; j < crew.length; j++) {
        var k = crew[j].userId;
        if (!by[k]) by[k] = { id: k, name: nameOf(users, k), open: 0, away: 0, rework: 0, spanMs: 0, spans: 0 };
        /* OPEN IS WHAT HIS ROW OPENS (round 8's branch, the audit's early look at 02c4504, item 4): "Vijay 11" opened
         * "Open cards of Vijay (9)"; the two were his cards away for repair, which the Open list leaves out by its own
         * rule (standing in the yard). They are counted apart, and said beside his count, never in it. */
        if (matches(cards[i], 'open')) by[k].open++;
        else if (matches(cards[i], 'away')) by[k].away++;
        // Rework is the old app's own count of times a card was sent back (rejectJob writes reworkCount, round 8).
        var rw = Number(cards[i].reworkCount);
        if (isFinite(rw) && rw > 0) by[k].rework += rw;
        var span = turnaround(cards[i]);
        if (span !== null) { by[k].spanMs += span; by[k].spans++; }
      }
      if (closed(cards[i]) && crew.length && turnaround(cards[i]) === null) unknownDays++;
    }
    var out = [];
    Object.keys(by).forEach(function (k) {
      var e = by[k];
      e.days = e.spans ? Math.round(e.spanMs / e.spans / 8640000) / 10 : null;   // days, one decimal
      out.push(e);
    });
    out.unknownDays = unknownDays;
    out.sort(function (a, b) { return b.open - a.open || String(a.name).localeCompare(String(b.name)); });
    return out;
  }

  /* ====================================================================== *
   * render
   * ====================================================================== */

  function tabs(v) {
    var out = '', i;
    var label = { open: 'jbTabOpen', done: 'jbTabDone', away: 'jbTabAwayS', workload: 'jbTabWorkS' };
    for (i = 0; i < v.tabs.length; i++) {
      var id = v.tabs[i], on = id === v.filter;
      out += '<button type="button" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"'
        + ' data-filter="' + id + '">' + esc(say(label[id])) + '</button>';
    }
    return '<div class="tabs jb-tabs" role="tablist">' + out + '</div>';
  }

  /* The freshness line, and the ONLY place on this screen an age appears. A
   * list states its freshness ONCE, in its header: `at` on a figure inside a
   * row adds .figure-note as a block element, triples the row height and runs
   * the age words once per row (foundation section 2.3 rule 4).
   *
   * This is also the screen's one AGGREGATE, so it is the one figure that
   * carries `stale` while the device is still filling. A row's standing time is
   * a per-record reading and is not made stale by a short replica — and marking
   * it so would put a .figure-note in every row, which is the rule above. */
  function fresh(v) {
    if (v.loading) {
      return '<p class="jb-fresh">' + esc(typeof root.w === 'function' ? root.w('loading') : '') + '</p>';
    }
    var count = fig(v.open, { at: v.offline ? null : v.at, stale: v.stale,
                              format: function (n) { return say('jbStanding', null, n).replace('{n}', n); } });
    var when = hhmm(v.at);
    var tail = v.offline
      ? ' <span class="jb-off">' + draw('offline', 14) + ' '
        + esc(when === '' ? say('jbNoConnEver') : say('jbNoConn', { time: when })) + '</span>'
      : '';
    return '<p class="jb-fresh">' + count + tail + '</p>';
  }

  /* The row. At yard it is two lines and `.act` carries EXACTLY ONE thing — the
   * standing time. At desk the row is one line (foundation section 2.1: a
   * two-line desk row is 49.3px in Hindi and breaks windowing's only
   * assumption), the `.sub` is not rendered at all, and what it said moves into
   * `.act` beside the badge and an Open control — because a 32px row is a small
   * thing to hit with a mouse and the office reads with a mouse.
   *
   * The mechanic's NAME is not on a desk row. It is behind the Mechanic
   * workload tab, which is the one place density pays. */
  function listRows(v) {
    var desk = v.density === 'desk';
    var out = '', i;
    for (i = 0; i < v.rows.length; i++) {
      var r = v.rows[i];
      /* A closed card's figure is its day, said once when it has none (listNote) -- never a dash per row, and never
       * a clock (round 6, item 1). */
      var act = r.away ? fig(r.days, { unit: 'd' })
        : r.closed ? (r.day ? '<span class="jb-day">' + esc(r.day) + '</span>' : '')
          : fig(r.idle, { format: idleWords });
      if (desk && r.away) {
        act += '<span class="btn btn-quiet jb-open">' + esc(say('jbOpenBtn')) + '</span>';
      } else if (desk) {
        var bk = r.stage === 'verified' ? ['ok', 'ok', 'jbBadgeSigned'] : r.stage === 'done' ? ['warn', 'clock', 'jbBadgeWaiting']
          : r.started ? ['ok', 'ok', 'jbBadgeStarted'] : ['warn', 'clock', 'jbBadgeNotStarted'];
        act += '<span class="badge badge-' + bk[0] + '">' + draw(bk[1], 14) + ' ' + esc(say(bk[2])) + '</span>'
          + '<span class="btn btn-quiet jb-open">' + esc(say('jbOpenBtn')) + '</span>';
      }
      /* The tile's tint (data-tone, which work.css draws) is the row's state, read at a glance down the list: not started red or orange by how long it
       * has stood, started green, closed grey (the canvas's Yard). The words still say it too, in the second line. */
      var tint = r.away ? 'warn' : r.closed ? 'dim' : r.started ? 'ok' : r.tone;
      /* At yard the title is the plate alone and the fault leads the second line, above who has it: beside the wait a
       * title may take two lines at most, and a plate with a long fault under it took three. At desk (one line, no second
       * line) the plate and the fault are the one title, as before. */
      out += '<button class="v2row" type="button" data-card="' + esc(r.id) + '" data-tone="' + tint + '"'
        + (v.sel !== null && v.sel === String(r.id) ? ' aria-current="true"' : '') + '>'
        + '<span class="lead jb-' + r.tone + '">' + draw(r.away ? 'map' : 'job', desk ? 16 : 20) + '</span>'
        + '<div class="txt"><div class="t"><span class="jb-reg">' + esc(r.reg) + '</span>'
        + (desk ? '<span class="jb-dash"> — </span><span class="jb-fault">' + esc(r.fault) + '</span>' : '') + '</div>'
        + (desk ? '' : '<div class="sub"><span class="jb-fault">' + esc(r.fault) + '</span><span class="jb-who">' + esc(r.sub) + '</span></div>') + '</div>'
      + '<div class="act' + (r.away ? ' jb-' + r.daysTone : r.tone === 'bad' && !r.closed && !r.started ? ' jb-bad' : '') + '">'
        + act + '</div></button>';
    }
    return out;
  }

  /* Mechanic workload at desk is a .table, because that is the one place
   * density pays and the office reads tables. Three numbers, right-aligned in
   * td.fig, NEVER blended into one score — [E] 38e1914: "who should take this
   * job" is not a question one score answers. */
  function workloadTable(v) {
    var out = '<tr><th>' + esc(say('jbThMechanic')) + '</th>'
      + '<th class="fig">' + esc(say('jbThOpen')) + '</th>'
      + '<th class="fig">' + esc(say('jbThAway')) + '</th>'
      + '<th class="fig">' + esc(say('jbThRework')) + '</th>'
      + '<th class="fig">' + esc(say('jbThDays')) + '</th></tr>';
    for (var i = 0; i < v.workload.length; i++) {
      var e = v.workload[i];
      // Pressable at a desk too (round 8, item 4): the same act as the phone's row, his own Open list.
      out += '<tr class="jb-work-r" data-act="jobsMechanic" data-who="' + esc(e.id) + '" tabindex="0">'
        + '<td>' + esc(e.name) + '</td>'
        + '<td class="fig">' + fig(e.open) + '</td>'
        + '<td class="fig">' + fig(e.away) + '</td>'
        + '<td class="fig">' + fig(e.rework) + '</td>'
        + '<td class="fig">' + fig(e.days, { format: oneDecimalOf }) + '</td></tr>';
    }
    return '<table class="table jb-work">' + out + '</table>' + unknownLine(v);
  }

  function oneDecimalOf(n) { var F = root.fmt; return F && typeof F.oneDecimal === 'function' ? F.oneDecimal(n) : String(n); }
  // Once, under the list: the closed cards whose days could not be worked out (round 8, item 4).
  function unknownLine(v) {
    var n = v.workload && v.workload.unknownDays;
    return n ? '<p class="jb-dim">' + esc(say('jbDaysUnknown', null, n)) + '</p>' : '';
  }

  function workloadRows(v) {
    if (v.density === 'desk') return workloadTable(v);
    var out = '', i;
    for (i = 0; i < v.workload.length; i++) {
      var e = v.workload[i];
      out += '<button class="v2row" type="button" data-act="jobsMechanic" data-who="' + esc(e.id) + '">'
        + '<span class="lead">' + draw('person', 20) + '</span>'
        + '<div class="txt"><div class="t">' + esc(e.name) + '</div>'
        + '<div class="sub">' + esc(say(e.away ? 'jbWorkSubAway' : 'jbWorkSub', { open: e.open, away: e.away, rework: e.rework,
                                                        days: e.days == null ? '—' : oneDecimalOf(e.days) })) + '</div></div>'
        + '<div class="act">' + fig(e.open) + '</div></button>';
    }
    return out + unknownLine(v);
  }

  function empty(v) {
    if (typeof root.emptyState !== 'function') return '';
    if (v.query && String(v.query).replace(/\s+/g, '') !== '' && v.filter !== 'workload' && v.hasAny) {
      return root.emptyState(say('jbNoMatch', { q: '"' + String(v.query).replace(/^\s+|\s+$/g, '') + '"' }), { icon: 'search' });
    }
    if (v.filter === 'workload') {
      return root.emptyState(say('jbEmptyWorkload'), { icon: 'person', hint: say('jbEmptyWorkloadHint') });
    }
    if (v.filter === 'done') return root.emptyState(say('jbEmptyDone'), { icon: 'job' });
    if (v.filter === 'away') return root.emptyState(say('jbEmptyAway'), { icon: 'map' });
    if (v.role === 'mechanic') {
      return root.emptyState(say('jbEmptyMine'), { icon: 'ok', hint: say('jbEmptyMineHint') });
    }
    return root.emptyState(say('jbEmptyOpen'), { icon: 'ok', hint: say('jbEmptyOpenHint') });
  }

  function body(v) {
    if (v.loading) return typeof root.skeleton === 'function' ? root.skeleton(8) : '';
    /* Offline KEEPS the rows — they are from the local database and they are
     * real; only their age is in question, and the freshness line carries that.
     * offlineState replaces the list only when there is no local data at all. */
    if (!v.hasAny && v.offline) {
      return typeof root.offlineState === 'function' ? root.offlineState() : '';
    }
    /* A named list is its rows whatever tab is current: a mechanic's own list is opened FROM the Workload tab, which
     * stays the current one so Back comes back to it (round 8, item 4) -- and the list drew the workload again. */
    if (v.filter === 'workload' && !v.list) return v.workload.length ? workloadRows(v) : empty(v);
    if (!v.rows.length) return empty(v);
    /* Closed cards with no day recorded: said once, above the rows, not as a dash on each (round 6, item 1). */
    var undated = 0, k;
    for (k = 0; k < v.rows.length; k++) if (v.rows[k].closed && !v.rows[k].day) undated++;
    var out = undated ? '<p class="jb-cap">' + esc(say('jbNoCloseDate', { n: undated })) + '</p>' : '';
    out += listRows(v);
    // At yard the row is two lines on purpose, so over the cap the list says so.
    // At desk it is one line and the cap line is not drawn.
    if (v.capped && v.density !== 'desk') {
      out += '<p class="jb-cap">' + esc(say(v.newest ? 'jbCapLineNewest' : 'jbCapLine', { shown: v.rows.length, total: v.total })) + '</p>';
    }
    // EVERY CARD CAN BE REACHED (order item 1): past the cap, at yard and at desk alike, the next 200 are a press away.
    if (v.capped && v.more > 0) {
      out += '<button type="button" class="btn jb-more" data-act="jobsMore">' + esc(say('jbMore', { n: v.more })) + '</button>';
    }
    return out;
  }

  function render(m) {
    var v = model(m);
    // The New job button is absent — not disabled — without addJob. The server
    // also lets `store` create a card (`inventory/02 section 4.4`, "where the
    // server is looser"), so the client is the only thing stopping a
    // storekeeper, and that is worth knowing rather than relying on.
    var add = v.mayAdd
      ? '<button type="button" class="btn btn-primary jb-new" data-act="jobNew">'
        + draw('add', 20) + ' ' + esc(say('jbNewCard')) + '</button>'
      : '';
    if (v.list) {
      // Exactly the rows the count counted, under the count's own name, and the way back to every job.
      return '<div class="jb">' + fresh(v)
        + '<h3 class="jb-listh" data-jb-listname="' + esc(v.list) + '">'
        + esc(v.list === 'mech' ? say('jbListMech', { name: v.whoName || v.who }) : say(LIST_WORD[v.list]))
        + ' (' + esc(String(v.total)) + ')</h3>'
        + (v.list === 'mech' && v.whoAway ? '<p class="jb-dim" data-jb-away>'
          + esc(say('jbListMechAway', { name: v.whoName || v.who }, v.whoAway)) + '</p>' : '')
        + '<button type="button" class="btn btn-quiet" data-act="jobListAll">' + esc(say('jbListAll')) + '</button>'
        + '<div class="jb-list" data-jb-list>' + body(v) + '</div></div>';
    }
    var find = v.filter === 'workload' ? ''
      : '<label class="field jb-find"><span class="sr-only">' + esc(say('jbSearch')) + '</span>'
        + '<input type="search" autocomplete="off" data-jb-find value="' + esc(v.query) + '" placeholder="'
        + esc(say('jbSearch')) + '"></label>';
    return '<div class="jb">' + fresh(v) + add + tabs(v) + find
      + '<div class="jb-list" data-jb-list>' + body(v) + '</div></div>';
  }

  /* A letter in the search, or "Show more": the list under the box is drawn again, from the model the screen is
   * drawn with, and the box is not (audit D4: the box that has the cursor is never rebuilt). */
  function repaintList() {
    var Sh = root.Shell;
    // The route's own params, so "Show more" in a list a count opened stays in that list (round 6, item 11).
    var cur = root.Router && typeof root.Router.current === 'function' ? root.Router.current() : null;
    var params = cur && cur.id === ID ? (cur.params || null) : null;
    if (!Sh || typeof Sh.model !== 'function' || typeof Sh.into !== 'function' || !Sh.into('[data-jb-list]', body(model(Sh.model(ID, params))))) {
      if (Sh && typeof Sh.mount === 'function') Sh.mount(ID, params);
    }
  }
  function onInput(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.getAttribute !== 'function') return;
    if (t.getAttribute('data-jb-odotick') !== null) { odoShown(); return; }
    if (t.getAttribute('data-jb-find') === null) return;
    setQuery(t.value);
    repaintList();
  }
  /* `change` is for the tick alone (round 8's branch, the audit's look of 29 Nov). The search box fires `change` too,
   * as it loses the cursor, and it loses it at the very press on a card it found (the button going down): drawing the
   * list again then put a new row under the press before it came up, and the first press after a search opened
   * nothing. Every letter has come as `input` already, so the search takes nothing from `change`. */
  function onChange(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.getAttribute !== 'function') return;
    if (t.getAttribute('data-jb-odotick') !== null) odoShown();
  }

  /* Round 8, item 2: the new card sheet's reading is not asked while "Odometer not working" is ticked. */
  function odoShown() {
    var d = root.document, form = d && d.querySelector ? d.querySelector('[data-sheet="newjob"]') : null;
    if (!form) return;
    var tick = form.querySelector('[data-jb-odotick]'), field = form.querySelector('[data-jb-odo]');
    if (field) field.hidden = !!(tick && tick.checked);
  }

  // A bus chosen in the new card sheet puts its mark on the tick (round 8, item 2), as the old app's sheet did.
  function onPick(ev) {
    var dt = ev && ev.detail;
    if (!dt || dt.name !== BUS_PICK) return;
    var d = root.document, form = d && d.querySelector ? d.querySelector('[data-sheet="newjob"]') : null;
    var tick = form ? form.querySelector('[data-jb-odotick]') : null;
    if (!tick) return;
    var bus = busById(dt.id);
    tick.checked = !!(bus && bus.odoBroken === true);
    odoShown();
  }

  function busById(id) {
    var c = (root.S && root.S.cache) || {}, list = c.buses || [], i;
    for (i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
    return null;
  }

  /* The new-card sheet. The card is created on the FIRST screen, so an
   * interrupted entry leaves a card and not a draft ([E] 4f0691e) — which is
   * why a card with a bus and a fault and nothing else is a real row on this
   * list rather than a draft state.
   *
   * The bus select's first option is a disabled prompt and nothing is
   * pre-selected; the odometer is never pre-filled with 0, because a default 0
   * on an odometer is a wrong reading nobody typed. */
  /* THE BUS IS THE TYPE-TO-SEARCH PICKER (audit D4, order item 2). It was a drop-down of every bus in the order the
   * database holds them, and the first bus was chosen already: the disabled prompt carried no `selected`, so the
   * browser chose the first bus there was (jobcard.js:1594 states that rule). The picker opens with nothing chosen,
   * finds a bus by any part of its number, and is worked by keyboard alone (picker.js: Enter, ArrowDown). */
  var BUS_PICK = 'jbBus';
  function busItems(buses) {
    var out = [], i, b;
    for (i = 0; i < (buses || []).length; i++) {
      b = buses[i];
      if (!b || b._deleted) continue;
      out.push({ id: String(b.id), label: String(b.regNo || b.id), sub: [b.model, b.company].filter(Boolean).join(' · '), find: String(b.id) });
    }
    return out;
  }

  /* `mayMark`: the login writes a bus (the owner and the supervisor), so it gets "Odometer not working on this bus"
   * (round 8, item 2): the old app's tick, set from the chosen bus's mark (onPick) and saved onto the bus. */
  function newSheet(buses, users, mayMark) {
    var P = root.Picker, i;
    if (P && typeof P.source === 'function') P.source(BUS_PICK, busItems(buses));
    var c = '<option value="">' + esc(say('jbNobody')) + '</option>';
    for (i = 0; i < (users || []).length; i++) {
      if (users[i].role !== 'mechanic') continue;
      c += '<option value="' + esc(users[i].id) + '">' + esc(users[i].name || users[i].id) + '</option>';
    }
    var p = '';
    var prio = [['high', 'jbPrioHigh'], ['medium', 'jbPrioMedium'], ['low', 'jbPrioLow']];
    // Medium is chosen, as create() already assumes: the first option, High, was chosen by default before (round 5).
    for (i = 0; i < prio.length; i++) {
      p += '<option value="' + prio[i][0] + '"' + (prio[i][0] === 'medium' ? ' selected' : '') + '>' + esc(say(prio[i][1])) + '</option>';
    }
    var bus = P && typeof P.html === 'function'
      ? '<div class="num"><span class="num-l">' + esc(say('jbChooseBus')) + '</span>' + P.html({ name: BUS_PICK, label: say('jbFindBus') }) + '</div>'
      : '';
    return '<form class="jb-sheet" data-sheet="newjob">'
      + bus
      + '<label class="num"><span class="num-l">' + esc(say('jbFault')) + '</span>'
      + '<textarea class="field" rows="3" data-field="problem"></textarea></label>'
      + '<label class="num"><span class="num-l">' + esc(say('jbPriority')) + '</span>'
      + '<select class="select" data-field="priority">' + p + '</select></label>'
      + '<label class="num"><span class="num-l">' + esc(say('jbCrew')) + '</span>'
      + '<select class="select" data-field="crew">' + c + '</select></label>'
      + '<label class="num" data-jb-odo><span class="num-l">' + esc(say('jbOdo')) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"'
      + ' enterkeyhint="done" data-kind="whole" data-field="odometer">'
      + '</label>'
      + (mayMark ? '<label class="num jb-odotick"><input type="checkbox" data-field="odoBroken" data-jb-odotick> '
          + esc(say('jbOdoNotWorking')) + '</label>' : '')
      + '<button type="button" class="btn btn-primary jb-wide" data-act="jobNewSave">'
      + esc(say('jbSave')) + '</button></form>';
  }

  /* ====================================================================== *
   * ONE delegated listener
   * ====================================================================== */

  var handler = null;

  /* THE STORES THIS SCREEN READS. All three are in `PullApply.FIRST_STORES`, so
   * unlike Today, Money, the Duty board and five others this screen was NOT
   * among REV-FLOW F3's casualties — its rows arrive behind the first paint.
   *
   * IT ASKS ANYWAY, AND THAT IS THE POINT. "Every screen reads its own stores
   * when the frame mounts it" is a rule a check can hold all thirteen to;
   * "every screen that happens to need it does" is a rule whose exceptions have
   * to be remembered, and the eight screens that were missing a read were
   * missing it because nobody was holding a list. `Cache.load` skips a store
   * that cannot have changed since the last read (`v2/db.js`'s dirty marks), so
   * for a screen whose stores are already in hand this costs a dirty-flag
   * lookup and no `getAll` at all. */
  var STORES = ['jobcards', 'buses', 'users'];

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
    var cur = root.Router && root.Router.current ? root.Router.current() : null;
    // Beside a card at wide desk (the split view) the list is the column of a card's page: it alone is drawn again.
    if (cur && cur.id !== ID && root.Shell && typeof root.Shell.redrawList === 'function' && root.Shell.redrawList(ID)) return;
    if (!cur || cur.id !== ID) return;
    if (root.Shell && typeof root.Shell.mount === 'function') root.Shell.mount(ID, cur.params || null);
  }

  function mount() {
    // The read is the first statement, above the listener guard. `duty.js`'s
    // mount says why the position and not the guard is the point.
    load();
    if (handler) return handler;
    handler = onClick;
    if (root.document && typeof root.document.addEventListener === 'function') {
      root.document.addEventListener('click', handler);
      root.document.addEventListener('input', onInput);
      root.document.addEventListener('change', onChange);
      root.document.addEventListener('picker-change', onPick);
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
    if (handler && root.document && typeof root.document.removeEventListener === 'function') {
      root.document.removeEventListener('click', handler);
      root.document.removeEventListener('input', onInput);
      root.document.removeEventListener('change', onChange);
      root.document.removeEventListener('picker-change', onPick);
    }
    handler = null;
    visits++;                        // the next time the screen is drawn is another visit
    return true;
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;

    /* THE EARLY RETURN, before [data-act] or [data-nav] is read. The new-card
     * sheet holds a .num and two selects, and a field whose click reached the
     * row handler is what threw the storekeeper off the screen mid-count. */
    if (t.closest('input, select, textarea, label, .num')) return;

    var tab = t.closest('[data-filter]');
    if (tab) {
      // A filter changes what is drawn and NEVER pushes a route: a back press
      // must leave the screen, not walk back through filters.
      if (ev.preventDefault) ev.preventDefault();
      filter(tab.getAttribute('data-filter'));
      limit = YARD_CAP;
      if (root.Shell && typeof root.Shell.mount === 'function') root.Shell.mount(ID, null);
      return;
    }
    /* A ROW, not any element that carries a card's id: beside the list at wide desk the job card's own buttons (Issue a
     * part) and its sheets carry data-card too, and they are not a press on a row. */
    var open = t.closest('.v2row[data-card]');
    if (open) {
      if (ev.preventDefault) ev.preventDefault();
      if (root.Router && root.Router.go) root.Router.go('jobcard', { id: open.getAttribute('data-card') });
      return;
    }
    var el = t.closest('[data-act]');
    if (!el) return;
    if (el.getAttribute('data-act') === 'jobsMore') { limit += YARD_CAP; return repaintList(); }
    // Out of a list a count opened, to every job: the screen with no list, as a tab press is (round 6, item 11).
    if (el.getAttribute('data-act') === 'jobListAll') {
      if (ev.preventDefault) ev.preventDefault();
      if (root.Router && typeof root.Router.go === 'function') root.Router.go(ID, null);
      else if (root.Shell && typeof root.Shell.mount === 'function') root.Shell.mount(ID, null);
      return;
    }
    if (el.getAttribute('data-act') === 'jobNew') return openNew();
    if (el.getAttribute('data-act') === 'jobNewSave') return saveNew(el);
    if (el.getAttribute('data-act') === 'jobsMechanic') {
      // Tapping a mechanic opens THEIR cards as the Open list pre-filtered, not a scorecard (screens-work.md,
      // "Mechanic workload"). It opened everybody's: data-who was written and read nowhere (round 8, item 4).
      if (ev.preventDefault) ev.preventDefault();
      var who = el.getAttribute('data-who');
      if (root.Router && typeof root.Router.go === 'function') root.Router.go(ID, { list: 'open', who: who });
    }
  }

  /* ROUND 9, item 8: the new card's reading is checked as the fuel form checks a fill's -- refused below the bus's last
   * reading, asked about once far above it -- against the fuel form's own last reading (Fuel.lastReading over the
   * bus's fills), read when the sheet opens. */
  var newFills = null;
  function lastFor(busId) {
    var F = root.Fuel, cache = (root.S && root.S.cache) || {};
    var bus = (cache.buses || []).filter(function (b) { return b && String(b.id) === String(busId); })[0];
    if (!bus || !F || typeof F.lastReading !== 'function') return null;
    return F.lastReading(bus, newFills || cache.fuel || []);
  }
  function odoWords(id, params) {
    var O = root.Odo, t = typeof root.w === 'function' ? root.w(id) : (O && O.COPY && O.COPY[id] ? O.COPY[id].en : '');
    return String(t).replace(/\{(\w+)\}/g, function (_, k) { return params && params[k] != null ? params[k] : ''; });
  }
  function focusOdo() {
    var d = root.document, f = d && d.querySelector ? d.querySelector('[data-sheet="newjob"] [data-field="odometer"]') : null;
    if (f && typeof f.focus === 'function') f.focus();
  }
  // -> true to go on: no reading, a broken odometer, or a reading the person stands by.
  async function readingOk(vals) {
    if (!vals || vals.odoBroken === true || vals.odometer === '' || vals.odometer == null) return true;
    var n = Number(vals.odometer), O = root.Odo, last = lastFor(vals.busId);
    if (!isFinite(n) || !last || !O) return true;
    var low = typeof O.check === 'function' ? O.check(last.km, n, Date.now()) : null;
    if (low) {
      if (root.V2 && root.V2.toast) root.V2.toast(odoWords('odoLower', low.params), { kind: 'warn' });
      focusOdo();
      return false;
    }
    var far = typeof O.far === 'function' ? O.far(last.km, last.at, n, Date.now()) : null;
    if (!far) return true;
    // "Change it" puts the cursor back in the reading: the question gives it there as it closes (focusOnNo).
    var d0 = root.document, box = d0 && d0.querySelector ? d0.querySelector('[data-sheet="newjob"] [data-field="odometer"]') : null;
    var yes = root.V2 && typeof root.V2.confirmDialog === 'function'
      ? await root.V2.confirmDialog(O.farText(far), { yes: O.farWord('odoFarYes'), no: O.farWord('odoFarNo'), focusOnNo: box }) : false;
    if (!yes && !box) focusOdo();
    return !!yes;
  }

  function openNew() {
    var v = root.V2, s = root.S;
    if (!v || typeof v.openSheet !== 'function') return;
    newFills = null;
    if (root.DB && typeof root.DB.all === 'function') {
      Promise.resolve(root.DB.all('fuel')).then(function (rows) { newFills = rows || []; }, function () { newFills = null; });
    }
    var cache = (s && s.cache) || {};
    var role = root.S && root.S.user ? root.S.user.role : null;
    v.openSheet(say('jbSheetTitle'), newSheet(cache.buses || [], cache.users || [], can(role, 'writeBusOdometer')));
    // The bus is the first thing to enter: the cursor starts in its search box, so the sheet is worked by keyboard.
    var d = root.document, box = d && d.querySelector ? d.querySelector('[data-sheet="newjob"] [data-picker="' + BUS_PICK + '"] [data-pk-q]') : null;
    if (box && typeof box.focus === 'function') box.focus();
  }

  /* THE CREATE. A local write, and creating one offline is most of what this
   * app is for — so nothing here waits for a connection and nothing says
   * "could not send".
   *
   * The card is created with whatever the first screen had. A card with a bus
   * and a fault and nothing else is a REAL row on this list, not a draft ([E]
   * 4f0691e): there is no draft state, no "finish this entry" badge, and the
   * card itself says what it still needs. The four times are deliberately NOT
   * set from here — `enterAt` is the supervisor's, asked for one field at a
   * time on the card. */
  function create(fields, who) {
    var f = fields || {};
    if (!f.busId || !String(f.problem || '').trim()) return null;
    var now = Date.now();
    var rec = {
      id: 'j-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      busId: String(f.busId), problem: String(f.problem).trim(),
      priority: f.priority ? String(f.priority) : 'medium',
      status: 'open', reportedBy: who && who.id ? who.id : null,
      assignedTo: f.crew ? String(f.crew) : null,
      assignees: f.crew ? [{ userId: String(f.crew), task: '' }] : [],
      enterAt: null, startAt: null, completeAt: null, outAt: null,
      odometer: f.odoBroken === true || f.odometer === '' || f.odometer == null ? null : Number(f.odometer),
      beforePhotos: [], afterPhotos: [], partsUsed: [], partRequests: [], coreReturns: [],
      externalVendor: '', externalCost: 0,
      closedAt: null, closedBy: null, verifiedBy: null, verifiedAt: null,
      createdAt: now, updatedAt: now
    };
    if (rec.odometer != null && !isFinite(rec.odometer)) rec.odometer = null;
    return rec;
  }

  function formVals() {
    var d = root.document;
    var form = d && d.querySelector ? d.querySelector('[data-sheet="newjob"]') : null;
    if (!form || !form.querySelectorAll) return null;
    var nodes = form.querySelectorAll('[data-field]'), out = {}, i;
    for (i = 0; i < nodes.length; i++) {
      out[nodes[i].getAttribute('data-field')] = nodes[i].type === 'checkbox' ? !!nodes[i].checked : nodes[i].value;
    }
    var P = root.Picker, pk = form.querySelector('[data-picker="' + BUS_PICK + '"]');
    out.busId = P && pk ? P.value(pk) : '';
    return out;
  }

  async function saveNew(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var vals = formVals();
    // What is missing is said, and the cursor goes there (a Save that did nothing was the old behaviour).
    var why = !vals || !vals.busId ? 'jbNeedBus' : (!String(vals.problem || '').trim() ? 'jbNeedFault' : '');
    if (why) {
      if (root.V2 && root.V2.toast) root.V2.toast(say(why), { kind: 'warn' });
      var d = root.document, f = d && d.querySelector ? d.querySelector(why === 'jbNeedBus'
        ? '[data-sheet="newjob"] [data-picker="' + BUS_PICK + '"] [data-pk-q]' : '[data-sheet="newjob"] [data-field="problem"]') : null;
      if (f && typeof f.focus === 'function') f.focus();
      return;
    }
    if (!(await readingOk(vals))) return;
    var rec = create(vals, (root.S && root.S.user) || null);
    if (!rec || !root.DB) return;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jbSaving');
    try { await root.DB.put('jobcards', rec); } catch (e) { el.removeAttribute('aria-disabled'); return; }
    /* The tick onto the bus (round 8, item 2): marked with the time, or cleared, and only when it changes the mark.
     * Only a login that writes a bus has the tick (the server refuses a bus from anybody else). */
    if (typeof vals.odoBroken === 'boolean') {
      try {
        var bus = await root.DB.get('buses', rec.busId);
        if (bus && (bus.odoBroken === true) !== vals.odoBroken) {
          bus.odoBroken = vals.odoBroken;
          bus.odoBrokenAt = vals.odoBroken ? rec.createdAt : null;
          await root.DB.put('buses', bus);
        }
      } catch (e) { /* the card is saved; the bus keeps its mark, and the card says what the bus says */ }
    }
    if (root.V2 && root.V2.closeSheet) root.V2.closeSheet();
    if (root.Router && root.Router.go) root.Router.go('jobcard', { id: rec.id });
  }

  /* ====================================================================== */

  register();

  var api = { render: render, model: model, mount: mount, unmount: unmount, filter: filter, setQuery: setQuery,
              newSheet: newSheet, create: create, idleWords: idleWords, readingOk: readingOk,
              // Round 8, item 4: the mechanics' figures and the turnaround they average.
              workload: workload, turnaround: turnaround,
              // Round 6 (item 11): the rows each count on Today opens, for Today to count with.
              listCards: listCards, busesOf: busesOf };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Jobs = api;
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
