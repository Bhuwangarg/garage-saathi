/* Garage Saathi v2 — Today (#1). Spec: screens-shell.md §2 (lines 492–747).
 *
 * "What needs me, now?" — the only screen all roles have except the two that
 * have none, and SIX DIFFERENT SCREENS WEARING ONE NAME. The per-role tables in
 * §2.3 are transcribed here one by one rather than merged into a clever
 * generator, because "Today is role-shaped" is the sentence that lets a reader
 * guess, and the guesses are what made v1's 69 `view*` functions.
 *
 * THE TWO RULES A BUILDER WILL WANT TO BREAK, and neither is a preference.
 *
 *  1. AT MOST FOUR BLOCKS, for every role (§2.1 "The cap"). Five cards each
 *     linking to a different ranked list is what Attention replaced, and the
 *     owner's Today is close to a doorway already. `BLOCKS` holds at most four
 *     builders per role, so the cap is structural rather than remembered, and
 *     `model()` still trims and warns if somebody adds a fifth — a cap that is
 *     only a comment is not a cap.
 *
 *  2. NO COUNT THAT CANNOT REACH ZERO. Two live defects are behind this: "110
 *     of 110 missing documents" (5eb8c6e) and "67 buses need a driver" against
 *     54 drivers (ba274f6). A number that can never be zero teaches people to
 *     scroll past red, which is how a real red row stops being read. So:
 *       - low stock counts only a part with a reorder level actually SET
 *         (v1's `isLow`, app.js:1647 — the seed's 2,384 parts are all level 0
 *         and are not low, they were never stocked);
 *       - the departure block counts the checks STILL OUTSTANDING, not tonight's
 *         departures, because buses always go out and that number never falls;
 *       - every seat count is taken over TONIGHT'S buses only, and reads a dash
 *         rather than a number when tonight has not been picked.
 *     Each count below says, at the point it is computed, how it reaches zero.
 *
 * THE OTHER FOUR, from the cut, each with a commit behind it:
 *   - a row a person may not act on is not drawn; a block whose capability the
 *     reader lacks is ABSENT — no heading, not greyed, not empty;
 *   - NO `at` ON A FIGURE INSIDE A ROW. The screen states its freshness once,
 *     in the line at the top. `at` inside a row adds `.figure-note` as a block
 *     element, triples the row height and runs the age words once per row
 *     (foundation §2.3 rule 4). Four tiles carry `at`; no row does;
 *   - one string, one insert, and nothing measures a row;
 *   - no screen asks a person to adjudicate a clock.
 *
 * WHAT IS NOT A TASK. The supervisor's block 3 is the cards HE closed that are
 * waiting for a second signature: `div.v2row`, no href, no press, not in the
 * tab order. They are off his plate and waiting on somebody else, so a row that
 * moved under his thumb and then did nothing would be the feedback failure
 * inverted. v1's copy for it already exists in both languages
 * (`hmWaitingSignoff`) and is reused rather than rewritten.
 *
 * THE FIELDS THIS SCREEN READS, in one place, because they are the integration
 * surface and a reader should not have to grep for them:
 *   jobcards   status, busId, problem, enterAt, createdAt, startAt, startedAt,
 *              closedAt, closedBy, outside, priority, reworkCount, assignees[],
 *              assignedTo, partRequests[] {id, partName, qty, status, by, at}
 *   buses      id, regNo
 *   parts      id, name, qty, reorderLevel
 *   purchases  paymentStatus === 'pending', amount
 *   gatechecks busId, status (open|released|awaiting|approved|held), releasedAt
 *   nightlist  id = nl-<YYYY-MM-DD>, buses {busId: {running}}
 *   drivers    id, name, busId, crewRole, driverSlot, status
 *   users      id, name
 *   coachai    crewId, status === 'draft', week, at
 *   rbreviews  id, stars, at, busId, crewId
 *   digest     week, headline, sections[] {title, lines[]}, actions[], at
 * All of them are v1's own names; this screen invents no field and writes
 * nothing.
 */
(function (root) {
  'use strict';

  var ID = 'today';
  var BLOCK_CAP = 4;                   // §2.1. Not negotiable; see the header.
  var ROW_CAP = { yard: 5, desk: 12 }; // §2.1 "Row cap per card"
  var FACE = 24;                       // a crew member's face in a row, in px (round 6b; the mark is 20)
  var DAY = 86400000;
  var HOUR = 3600000;
  var UP = '▲';                   // escapes, so no file encoding can corrupt them
  var DOWN = '▼';
  var SEP = ' — ';                // bus, then fault

  /* ---------- the neighbours, resolved at CALL time --------------------- *
   * Every v2 module does this (v2/night.js's db(), v2/router.js's caps()):
   * these are classic scripts and a reference captured at load would be
   * `undefined` for ever if index.html's order ever moved.
   * -------------------------------------------------------------------- */
  function caps() { return (typeof Caps !== 'undefined' && Caps) || (root && root.Caps) || null; }
  function router() { return (typeof Router !== 'undefined' && Router) || (root && root.Router) || null; }
  function cache() { return (typeof Cache !== 'undefined' && Cache) || (root && root.Cache) || null; }
  function cost() { return (typeof Cost !== 'undefined' && Cost) || (root && root.Cost) || null; }
  function attention() { return (typeof Attention !== 'undefined' && Attention) || (root && root.Attention) || null; }
  function sync() { return (typeof Sync !== 'undefined' && Sync) || (root && root.Sync) || null; }
  function f() { return (typeof fmt !== 'undefined' && fmt) || (root && root.fmt) || null; }
  function V() { return (root && root.V2) || null; }
  function doc() { return (root && root.document) || null; }

  function nowMs() { return Date.now(); }

  // A drawing, or nothing when icons.js is not on the page: the words never
  // depend on it, which is states.js's rule and the reason a node suite can
  // assert on this markup at all.
  function draw(name, size) {
    return typeof root.icon === 'function' ? root.icon(name, { size: size }) : '';
  }

  /* `w()` THROWS on an unregistered id by design, and a screen that threw
   * inside a render would hand the whole body to the frame's errorState. Every
   * id below is in the table, so this guard is for the case the table itself
   * failed to load (words.js absent in a test that only wants the markup). */
  function say(id, n) {
    try { return root.w(id, n); } catch (e) { return ''; }
  }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function list(v) { return Array.isArray(v) ? v : null; }
  function live(r) { return !!r && !r._deleted; }

  /* ---------------------------------------------------------------------- *
   * THE WORDS. §2.6, id for id.
   *
   * Nine of them take a value that already exists in v1's dictionary and are
   * copied rather than guessed — marked FROM i18n-hi.js with the line. The rest
   * read `hi: ''`, which is PENDING, not missing: words.js draws the English
   * with its id after it ("Standing in the yard [cardStanding]") in Hindi mode,
   * test_v2_words.js prints the pending list on every run, and the sitting that
   * empties it is the owner's. A builder guessing Hindi for a sentence a
   * supervisor acts on is how "Not sent yet" becomes a line nobody can parse.
   * -------------------------------------------------------------------- */
  var LABELS = {
    /* THE SCREEN'S OWN NAME. `Caps.SCREENS` names this id in its `word` field beside the English
     * `title`, and nothing registered it, so `Shell`'s nameOf() fell through to the title and the
     * nav, the header and every cross-reference to this screen drew UNMARKED English in Hindi mode.
     * Ten of the thirteen were like this. test_v2_words.js now fails on a `word` nobody registers. */
    scToday: { en: 'Today', hi: 'आज' },  // FROM i18n-hi.js line 18 (today)
    /* tiles */
    kpiRepair30: { en: 'Repair cost, 30 days', hi: 'मरम्मत खर्च (30 दिन)' },      // FROM i18n-hi.js: costMonth, line 13
    kpiOwed: { en: 'Owed to suppliers', hi: 'सप्लायर को देना है' },                 // FROM i18n-hi.js: hmOwed, line 115
    kpiOnRoad: { en: 'Buses on road', hi: 'सड़क पर' },                            // FROM i18n-hi.js: hmOnRoad, line 109
    kpiOnRoadValue: { en: '{0} of {1}', hi: '' },
    kpiInShop: { en: 'In shop', hi: 'वर्कशॉप में' },                              // FROM i18n-hi.js: hmInShopShort, line 109
    kpiLowStock: { en: 'Low stock', hi: '' },
    kpiSeatsTonight: { en: 'Seats to fill tonight', hi: '' },
    kpiFreeDrivers: { en: 'Free drivers', hi: '' },
    kpiNeedTalk: { en: 'Crew needing a talk', hi: 'जिनसे बात करनी है' },   // FROM hindi/HINDI-WORDS.md (round 6b)
    kpiStars: { en: 'Average stars, 30 days', hi: 'औसत स्टार (30 दिन)' },  // round 6b: the answer's 30 days; Hindi from the glossary's औसत स्टार + kpiRepair30's (30 दिन)
    kpiReviews30: { en: 'Reviews, 30 days', hi: 'रिव्यू (30 दिन)' },       // NEW, round 6b: रिव्यू from the glossary
    kpiLow30: { en: '1 or 2 stars, 30 days', hi: '1 या 2 स्टार (30 दिन)' },  // NEW, round 6b: स्टार from the glossary
    /* The hero's comparison line (the Saathi canvas: "6% more than November"). The window is the 30 days before the
     * last 30, which is what the chip below it has always compared. */
    kpiMore: { en: '{0}% more than the 30 days before', hi: 'पिछले 30 दिन से {0}% ज़्यादा' },
    kpiLess: { en: '{0}% less than the 30 days before', hi: 'पिछले 30 दिन से {0}% कम' },
    kpiSame: { en: 'Same as the 30 days before', hi: 'पिछले 30 दिन जितना ही' },
    kpiChart: { en: 'The last 30 days against the 30 days before', hi: 'पिछले 30 दिन और उससे पहले के 30 दिन' },
    trendUp: { en: 'up', hi: '' },
    trendDown: { en: 'down', hi: '' },

    /* card headings */
    cardNeedsYou: { en: 'What needs you', hi: 'अभी ध्यान दें' },                   // FROM i18n-hi.js: needsYouNow, line 20
    cardStanding: { en: 'Standing in the yard', hi: '' },
    cardTonight: { en: 'Going out tonight', hi: '' },
    cardWaitingOther: { en: 'Waiting for someone else', hi: 'किसी और पर बाकी' },   // FROM i18n-hi.js: hmWaitingSignoff, line 122
    cardYourJobs: { en: 'Your jobs', hi: 'आज के खुले काम' },                      // FROM i18n-hi.js: todayJobs, line 13
    cardYourScore: { en: 'Your score', hi: '' },
    cardPartsAsked: { en: 'Parts asked for', hi: '' },
    cardOrderSoon: { en: 'Order these soon', hi: 'कम स्टॉक पुर्जे' },              // FROM i18n-hi.js: lowStock, line 13
    cardJobsWaiting: { en: 'Jobs waiting for parts', hi: '' },
    cardEmptySeats: { en: "Tonight's buses with an empty seat", hi: '' },
    cardNotes: { en: 'Coaching notes to approve', hi: '' },
    cardNeedsTalk: { en: 'Needs a talk', hi: 'बात करनी है' },  // FROM hindi/HINDI-WORDS.md (round 6b)
    cardReviewsSort: { en: 'Reviews to sort out', hi: '' },
    cardThisWeek: { en: 'This week', hi: '' },

    /* row text */
    seeAll: { en: 'See all ({0})', hi: 'सभी देखें ({0})' },
    standingFor: { en: 'Standing {0}.', hi: '' },
    // Round 8, item 10: past two days the yard list says days, as Jobs and Store do ("Standing 39 days.").
    standingDays: { en: { one: '1 day', other: '{n} days' }, hi: '{n} दिन' },  // NEW (the glossary's दिन)
    notStarted: { en: 'Not started.', hi: '' },
    beingWorked: { en: 'Being worked on.', hi: 'चालू।' },  // round 6, item 1: the stage from `status` (Jobcard.stage)
    startedAgo: { en: 'Started {0}.', hi: '' },
    youStartedAt: { en: 'You started at {0}.', hi: '' },
    openedAgo: { en: 'Opened {0}.', hi: '' },
    /* The six departure words are prefixed `td` because `v2/screens/gate.js`
     * registers `gateWaiting`, `gateReleased`, `gateHeld` and `gateHeldSub` for
     * the gate round's own panels, and `W.register` THROWS when one id is given
     * the same half twice — which is the right behaviour (one word, one place)
     * and would otherwise be a blank app at load. Gate round's file is not this
     * slice's, so the rename is on this side. Reported: if the two screens want
     * one word for one state, the lead hoists these four into words.js and both
     * screens read them. */
    tdGateWaiting: { en: 'Waiting', hi: '' },
    tdGateReleased: { en: 'Released', hi: '' },
    tdGateHeld: { en: 'Held', hi: '' },
    tdGateNotOut: { en: 'Not checked out of the gate.', hi: '' },
    tdGateOutAt: { en: 'Released {0}.', hi: '' },
    tdGateHeldSub: { en: 'Held at the gate.', hi: '' },
    waitingSub: { en: 'Closed {0}. Somebody else has to check it.', hi: '' },
    stepStart: { en: 'Start', hi: '' },
    stepDone: { en: 'Done', hi: '' },
    scoreOpen: { en: 'Open work', hi: '' },
    scoreRework: { en: 'Sent back for rework', hi: '' },
    scoreBay: { en: 'Days in the bay, average', hi: '' },
    howCounted: { en: 'How this is counted', hi: '' },
    howCountedOpen: { en: 'Open work is every card you are on that is not closed.', hi: '' },
    howCountedRework: { en: 'Rework is a closed card somebody sent back to you.', hi: '' },
    howCountedBay: { en: 'Days in the bay is from the bus coming in to the card closing.', hi: '' },
    askedBy: { en: 'Asked by {0}, {1}. Card {2}.', hi: '' },
    leftReorder: { en: '{0} left. Reorder at {1}.', hi: '' },
    waitingPart: { en: 'Waiting for {0}.', hi: '' },
    notesLines: { en: '{0} lines, written {1}.', hi: '' },
    /* round 6b: under a person who needs a talk, from the server's answer (it replaces "{0} one-star reviews this
     * month", which no device could fill). */
    talkSub: { en: '{0} reviews in 90 days \u00b7 {1} with 1 or 2 stars in 30', hi: '90 दिन में {0} रिव्यू \u00b7 30 दिन में {1} पर 1 या 2 स्टार' },  // NEW
    unmatchedReview: { en: 'Could not be matched to a crew member.', hi: '' },
    starsOnBus: { en: '{0} star \u2014 {1}', hi: '' },
    unmatchedName: { en: '{0} \u2014 {1}', hi: '' },
    seatsEmpty: { en: 'seats', hi: '' },
    seatConductor: { en: 'No conductor.', hi: '' },
    seatDriverOne: { en: 'No first driver.', hi: '' },
    seatDriverTwo: { en: 'No relief driver.', hi: '' },
    readItAll: { en: 'Read it all', hi: '' },
    pickTonight: { en: "Pick tonight's buses", hi: '' },
    notSentYet: { en: 'Not sent yet', hi: '' },

    /* the freshness line, and the states */
    freshOffline: { en: 'No signal since {0}. What you see may be out of date.', hi: '' },
    /* Signed in on the PIN this phone keeps, with no session (review gap 1): the
     * figures are this phone's last copy and nothing entered has gone anywhere. */
    freshNoSession: { en: 'Not connected to the server. What you enter is saved on this phone and goes when it connects.', hi: 'सर्वर से नहीं जुड़ा। जो आप डालेंगे वह इस फ़ोन पर सेव है, जुड़ते ही भेजा जाएगा।' },  // NEW
    emptyStanding: { en: 'No bus is standing in the yard', hi: '' },
    emptyTonight: { en: 'Every bus tonight is checked out', hi: '' },
    emptyYourJobs: { en: 'You have no open jobs', hi: '' },
    emptyPartsAsked: { en: 'No parts asked for', hi: '' },
    emptyOrderSoon: { en: 'Nothing to order', hi: '' },
    emptyJobsWaiting: { en: 'No job is waiting for a part', hi: '' },
    emptySeatsFilled: { en: 'Every seat tonight is filled', hi: '' },
    emptyNotes: { en: 'No notes waiting', hi: '' },
    emptyNeedsTalk: { en: 'Nobody needs a talk', hi: 'किसी से बात करनी बाकी नहीं' },  // FROM hindi/HINDI-WORDS.md (round 6b)
    emptyReviewsSort: { en: 'No review is waiting to be sorted out', hi: '' },
    emptyNeedsYou: { en: 'Nothing needs you right now', hi: '' },
    tonightNotPicked: { en: "Tonight's buses are not picked yet", hi: '' },
    tonightNotPickedHint: { en: "Open the Duty board and tick tonight's buses off the register.", hi: '' },
    needsYouUnavailable: { en: 'This list could not be read on this device', hi: '' },
    /* round 6b: the server's crew answer (v2/crewrv.js) is not kept on the device. */
    crewRvNeedsConn: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },  // FROM hindi/HINDI-WORDS.md (rvNeedsConn)
    crewRvFailed: { en: 'The reviews could not be fetched from the server', hi: 'सर्वर से रिव्यू नहीं मिल सके' },  // NEW
    crewRvSomeone: { en: 'A crew member not on this device', hi: 'स्टाफ़ का कोई सदस्य जो इस डिवाइस पर नहीं है' }  // NEW
  };
  if (root.W && typeof root.W.register === 'function') root.W.register(LABELS);

  /* ---------------------------------------------------------------------- *
   * AGE IN WORDS.
   *
   * `ui/states.js` has exactly this and does not export it, so the choice is
   * this six-line copy or no freshness line at all. It reuses the SAME
   * registered ids (`justNow`, `minutesAgo`, `hoursAgo`, `daysAgo`,
   * `updatedAgo`), so there is one English and one Hindi for the phrase and
   * only the arithmetic is written twice. Reported for P3 to export; until it
   * does, this runs ONCE per render for the one line at the top, never per row.
   * -------------------------------------------------------------------- */
  function ageWords(ms) {
    var m = Math.floor(ms / 60000);
    if (m < 1) return say('justNow');
    if (m < 60) return say('minutesAgo', m);
    var h = Math.floor(m / 60);
    if (h < 24) return say('hoursAgo', h);
    return say('daysAgo', Math.floor(h / 24));
  }

  function agoFrom(now, at) {
    if (!isNum(at) || !isNum(now)) return null;
    var ms = now - at;
    return ageWords(ms < 0 ? 0 : ms);
  }

  // A wall clock, 24 hour, no locale: "Released 20:14." The office reads a
  // 24-hour clock on every other screen in the building.
  function hhmm(at) {
    if (!isNum(at)) return null;
    var d = new Date(at);
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function fill(id, a, b, c) {
    var s = say(id);
    if (a !== undefined) s = s.replace('{0}', a);
    if (b !== undefined) s = s.replace('{1}', b);
    if (c !== undefined) s = s.replace('{2}', c);
    return s;
  }

  function group(n) {
    var F = f();
    if (!isNum(n)) return '';
    try { return F ? F.groupIndian(n) : String(n); } catch (e) { return String(n); }
  }

  // `fmt.rupees` THROWS on anything that is not a finite number, which is the
  // point of it. figure() never reaches a formatter with "no value", so this is
  // only ever handed a number — the guard is for a caller that changes.
  function rupees(v) {
    var F = f();
    if (!F || !isNum(v)) return null;
    try { return F.rupees(v); } catch (e) { return null; }
  }
  // "6.0 h", from P2's own formatter, so the hours in a row's sub-line and the
  // hours in its figure are formatted by one function.
  function hoursWord(v) {
    var F = f();
    if (!F || !isNum(v)) return '';
    try { return F.hours(v); } catch (e) { return ''; }
  }

  /* A count, Indian-grouped. A four-figure count that reads "2384" is a count
   * nobody checks against the list it came from. */
  function count(v) {
    var F = f();
    if (!F || !isNum(v)) return null;
    try { return F.groupIndian(v); } catch (e) { return null; }
  }

  function oneDecimal(v) {
    var F = f();
    if (!F || !isNum(v)) return null;
    try { return F.oneDecimal(v); } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------------- *
   * THE CAPABILITY EACH BLOCK DECLARES.
   *
   * Today itself declares nothing — `Caps.SCREENS.today.declares` is
   * `OPEN_BY_DESIGN` and its contents are scoped block by block (v2-ux.md
   * §4.3). The names below are the spec's.
   *
   * TWO OF THEM ARE NOT IN `Caps.PERMS` AT HEAD, and that is a cut problem, not
   * a licence to invent: `mayCloseJob` was a FUNCTION in v1 (app.js:3878,
   * owner + supervisor) rather than a row of `PERMS`, so F1's transcription of
   * the 37 could not carry it; `manageSupplierBills` is the operational half of
   * the `bills` split that `DECISIONS.md §5` plans and F1 did not add. `caps.js`
   * is F1's file and not this slice's, so this resolves the spec's name against
   * the committed table and falls back to the existing name with the SAME role
   * set and the closest meaning — `verifyJob` (owner, supervisor: the two who
   * sign work off) and `bills` (owner, supervisor, store: caps.js's own comment
   * reads "store manages supplier bills"). The moment the lead adds the real
   * name, the first branch wins and the alias is dead. Reported, not hidden: a
   * capability that silently resolves to false would delete the supervisor's
   * block 3 and half the storekeeper's figure row, and nobody would be told.
   * -------------------------------------------------------------------- */
  var CAP_ALIAS = { mayCloseJob: 'verifyJob', manageSupplierBills: 'bills' };

  function can(role, cap) {
    var C = caps();
    if (!C || !role || !cap) return false;
    if (has(C.PERMS, cap)) return C.can(role, cap);
    var alt = CAP_ALIAS[cap];
    return alt ? C.can(role, alt) : false;
  }

  /* ---------------------------------------------------------------------- *
   * QUERIES. Each one narrows IN THE QUERY. §2.3's "narrowed to own cards in
   * the query, not in the view" is the rule that leaked once (02 §6.2): a row
   * that should not be there should never have been fetched.
   * -------------------------------------------------------------------- */

  function openCard(j) { return j.status === 'open' || j.status === 'in-progress'; }
  function cardAt(j) { return isNum(j.enterAt) ? j.enterAt : (isNum(j.createdAt) ? j.createdAt : null); }
  function startedAt(j) { return isNum(j.startAt) ? j.startAt : (isNum(j.startedAt) ? j.startedAt : null); }
  /* "Not started" only for a card that is not started (round 6, item 1; REPORT.md E1): the old app keeps a card's
   * place in `status` and almost never writes a start time, so an in-progress card with none is being worked on. One
   * reading of the stage, Jobcard.stage, for the list, the card and Today. */
  function working(j) {
    var J = root.Jobcard;
    var sg = J && typeof J.stage === 'function' ? J.stage(j) : null;
    return !!(sg && sg.key === 'working');
  }
  function notStartedWords(j) { return working(j) ? say('beingWorked') : say('notStarted'); }

  function crewOf(j) {
    var raw = (Array.isArray(j.assignees) && j.assignees.length)
      ? j.assignees
      : (j.assignedTo ? [{ userId: j.assignedTo }] : []);
    var out = [], seen = {}, i, a;
    for (i = 0; i < raw.length; i++) {
      a = raw[i];
      if (!a || !a.userId || seen[a.userId]) continue;
      seen[a.userId] = true;
      out.push(a);
    }
    return out;
  }
  function onCard(j, uid) {
    if (!uid) return false;
    var c = crewOf(j), i;
    for (i = 0; i < c.length; i++) if (c[i].userId === uid) return true;
    return false;
  }

  function busName(buses, id) {
    var i;
    if (!buses || id == null) return null;
    for (i = 0; i < buses.length; i++) if (buses[i] && buses[i].id === id) return buses[i].regNo || null;
    return null;
  }
  function personName(users, drivers, id) {
    var i;
    if (id == null) return null;
    if (users) for (i = 0; i < users.length; i++) if (users[i] && users[i].id === id) return users[i].name || null;
    if (drivers) for (i = 0; i < drivers.length; i++) if (drivers[i] && drivers[i].id === id) return drivers[i].name || null;
    return null;
  }

  // "Bus 14 — brake light": the bus, then the fault, truncating. A card with no
  // bus on it still has a fault, and a card with neither still has an id — the
  // row is the card (screens-work.md §2.4's half-finished rule), so it is never
  // dropped for being thin.
  function cardTitle(q, j) {
    var bus = busName(q.rows.buses, j.busId);
    var fault = j.problem ? String(j.problem) : '';
    if (bus && fault) return bus + SEP + fault;
    return bus || fault || String(j.id || '');
  }

  // A write still in the outbox keeps its place and says so. NEVER "Failed",
  // and never removed: it is in the record (§2.4 half-finished).
  function unsent(q, j) {
    return !!(q.pendingKeys && q.pendingKeys['jobcards:' + j.id]);
  }

  /* The low-stock rule is Store's (Store.isLow and Store.low, v1's isLow at app.js:1647 transcribed there): one rule,
   * one place, so the Catalogue's Low filter and this screen's figures cannot disagree (round 6, item 11). */

  /* Tonight's running list. `Night.get()` is async and a render is not, so the
   * record is read out of the cache the same way every other store is: one row,
   * `nl-<today>`. Three answers, and they are three different things —
   *   null   tonight has not been picked (the crew manager's whole block 2
   *          changes shape, §2.3, and the two tiles read a DASH, not 0);
   *   []     picked, and nothing runs;
   *   [ids]  the buses that run.
   * It is the first of those that the "67 buses need a driver" defect did not
   * have: it counted every bus in the yard because it had nothing to narrow by. */
  function tonight(q) {
    var rows = q.rows.nightlist;
    if (!rows) return null;
    var key = 'nl-' + dayKey(q.now), i, r, out = [], b;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r) || r.id !== key) continue;
      b = r.buses || {};
      for (var id in b) {
        if (!has(b, id)) continue;
        if (b[id] && b[id].running) out.push(id);
      }
      return out;
    }
    return null;
  }

  /* THE GARAGE'S DAY, NOT THE DEVICE'S. This builds the key `tonight()` looks up,
   * and that key is written by `v2/night.js`, whose `dayKey` is `UTC + 5:30`,
   * fixed, because the server's `_ist_day` is. This one used to read the DEVICE's
   * local date, so the two agreed only on a device set to IST -- which is every
   * phone in the garage, and not a phone whose timezone was never set, one set to
   * UTC, or one carried out of the country.
   *
   * On such a device the duty board writes `nl-<garage date>` and Today looks up
   * `nl-<device date>`, finds nothing, and tells the crew manager "Tonight's buses
   * are not picked yet" with a button to a board that is already full. That is the
   * same sentence the "67 buses need a driver" defect printed, from the other end:
   * there the list could not be narrowed, here it cannot be found.
   *
   * 5.5 hours a day on a UTC device, every day. Measured in test_v2_browserpath.js
   * F2, which only caught it once its own fixture stopped using the local clock
   * too -- both halves were wrong in the same direction, so they agreed. */
  function dayKey(now) {
    var IST_MS = (5 * 60 + 30) * 60000;
    return new Date((now == null ? Date.now() : Number(now)) + IST_MS).toISOString().slice(0, 10);
  }

  /* The newest gate check per bus. One pass, one map: the alternative is a scan
   * of the whole store per bus, which is §2.7's forbidden shape exactly. */
  function gateByBus(q) {
    var rows = q.rows.gatechecks, out = {}, i, r, at, cur;
    if (!rows) return null;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r) || r.busId == null) continue;
      at = isNum(r.startedAt) ? r.startedAt : (isNum(r.updatedAt) ? r.updatedAt : 0);
      cur = out[r.busId];
      if (!cur || at >= cur._at) { out[r.busId] = { rec: r, _at: at }; }
    }
    return out;
  }

  // open | awaiting | (nothing at all) -> waiting; released | approved ->
  // released; held -> held. Every one of the three carries a WORD and a mark;
  // none of them is a colour on its own (§2.1, foundation §3.8).
  function gateState(rec) {
    if (!rec) return 'waiting';
    if (rec.status === 'released' || rec.status === 'approved') return 'released';
    if (rec.status === 'held') return 'held';
    return 'waiting';
  }

  /* ---------------------------------------------------------------------- *
   * THE ONE COST BASIS, READ AND NOT RECOMPUTED.
   *
   * `Cost.forBus` is the only place a bus's cost is computed (money-people
   * §1.1), so the fleet's 30-day repair cost is the sum of what it answers, per
   * bus. It is read, never re-derived: v1 had five per-bus cost lenses and they
   * disagreed, so people stopped reading all of them.
   *
   * TWO THINGS MAKE IT AFFORDABLE HERE, and §2.7 is why they are not optional.
   *   1. The rows are BUCKETED BY BUS once, then each call sees only its own
   *      bus's records. Calling `Cost.forBus` 102 times with the whole ledger
   *      is "work proportional to the whole dataset, performed per item" — the
   *      exact shape §2.7 names, and 102 full passes over 20,000 ledger rows on
   *      a Core 2 Duo is the 386 ms `computeInsights()` bug again.
   *   2. The result is memoised on the CONTENT SIGNATURE of the stores it
   *      reads, so the 4-second sync tick costs nothing when nothing arrived.
   *
   * A store the device does not hold is passed through as `undefined`, NOT as
   * `[]`: an empty array is "read and found nothing", which is 0, and turning a
   * store that could not be read into a 0 is the `|| 0` that invents money.
   * The fleet's total is the sum of what each bus could read, and it is complete
   * only when every bus's is (round 6, item 3: it used to be withheld when any
   * one bus's was, and the owner's tile was a dash on every visit). What was
   * left out comes with it, merged across the buses, for the tile to name: a
   * smaller number is never presented as complete. A total whose parts do not
   * add up is still withheld for the whole fleet.
   * -------------------------------------------------------------------- */
  var COST_STORES = ['fuel', 'def', 'jobcards', 'ledger', 'trips', 'incidents', 'components'];

  function bucketByBus(q) {
    var out = {}, jobBus = {}, i, k, store, r, id;
    var cards = q.rows.jobcards;
    if (cards) for (i = 0; i < cards.length; i++) if (cards[i]) jobBus[cards[i].id] = cards[i].busId;
    for (k = 0; k < COST_STORES.length; k++) {
      store = q.rows[COST_STORES[k]];
      if (!store) { out[COST_STORES[k]] = null; continue; }   // absent stays absent
      var m = {};
      for (i = 0; i < store.length; i++) {
        r = store[i];
        if (!r) continue;
        id = COST_STORES[k] === 'ledger' ? jobBus[r.jobId] : r.busId;
        if (id == null) continue;
        (m[id] || (m[id] = [])).push(r);
      }
      out[COST_STORES[k]] = m;
    }
    return out;
  }

  /* Keyed by the content signature AND the window, because the owner's tile
   * asks for two windows on one render: a one-slot memo would miss on every
   * other call and compute both, every time, which is the opposite of a memo. A
   * signature this screen could not read is '' and is NOT memoised — a key that
   * cannot distinguish two row sets is a cache that answers the wrong one. */
  var _costMemo = {};

  function fleetCost(q, days) {
    var C = cost(), buses = q.rows.buses;
    if (!C || typeof C.forBus !== 'function' || !buses || !buses.length) return null;
    var key = q.sig === '' ? null : q.sig + '|' + days;
    if (key !== null && has(_costMemo, key)) return _costMemo[key];
    var buckets = bucketByBus(q);
    var total = null, complete = true, lefts = [], held = false, i, bus, per, out, sub;
    for (i = 0; i < buses.length; i++) {
      bus = buses[i];
      if (!live(bus)) continue;
      per = { garage: q.rows.garage };
      for (var k = 0; k < COST_STORES.length; k++) {
        var m = buckets[COST_STORES[k]];
        per[COST_STORES[k]] = m === null ? undefined : (m[bus.id] || []);
      }
      try { out = C.forBus(bus.id, days, per, q.now); } catch (e) { held = true; break; }
      if (out.why === 'mismatch') { held = true; break; }      // a wrong total is worse than no total
      /* THE REPAIR COST, NOT THE RUNNING COST (round 6 returned, point 3): parts, labour and outside work, the old
       * app's costLast30, read as three of the one module's six parts. Diesel, trip cash and misc are Money's
       * "Running cost", not this tile's. */
      sub = typeof C.subtotal === 'function' ? C.subtotal(out, C.REPAIR) : null;
      if (!sub) { held = true; break; }
      if (sub.total !== null) total = (total || 0) + sub.total;
      if (!sub.complete) complete = false;
      lefts.push(sub.left);
    }
    var answer = held ? null : { total: total, complete: complete && total !== null,
                                 left: typeof C.mergeLeft === 'function' ? C.mergeLeft(lefts) : [] };
    if (key !== null) _costMemo[key] = answer;
    return answer;
  }

  /* ---------------------------------------------------------------------- *
   * THE BLOCKS, role by role (§2.3).
   *
   * Each builder is handed `q` and answers a block or `null`. `null` means
   * ABSENT — no heading, not greyed, not an empty card — and it is the answer
   * for a capability the reader does not hold and for a block whose condition
   * is genuinely not met (the digest card, the supervisor's waiting closes).
   * -------------------------------------------------------------------- */

  function kpi(label, mark, value, opts) {
    opts = opts || {};
    return { label: label, mark: mark, value: value, format: opts.format,
             unit: opts.unit, at: opts.at, chip: opts.chip || null, note: opts.note || null,
             hero: opts.hero === true, chart: opts.chart || null };
  }

  /* "Not complete", and what was left out, one line each, in the cost module's own words (round 6, item 3): the
   * same lines Money and Buses say, for the same records. */
  function notComplete(c) {
    if (!c || c.complete) return null;
    var C = cost();
    var lines = C && typeof C.leftWords === 'function' ? C.leftWords(c.left, root && root.w) : [];
    return { head: say('costNotComplete'), lines: lines };
  }

  /* ---- owner, block 1: the four numbers (§2.3) ---- */
  function kpiOwner(q) {
    var tiles = [];
    var at = isNum(q.syncAt) && q.syncAt > 0 ? q.syncAt : null;
    /* money for the first two, fleet for the last two. The split is so a FUTURE
     * role cannot inherit money with an operational grant — an owner holds both,
     * so today it changes nothing, which is the point of writing it down. */
    if (can(q.role, 'money')) {
      var c30 = fleetCost(q, 30);
      var c60 = fleetCost(q, 60);
      var v30 = c30 ? c30.total : null, v60 = c60 ? c60.total : null;
      /* The chip is a comparison and needs BOTH windows, each COMPLETE. A missing
       * one makes it absent rather than 0%: "no change" and "we could not tell"
       * are two different statements and the second is the honest one here; and
       * two totals each missing something do not compare (round 6, item 3). */
      var both = !!(c30 && c60 && c30.complete && c60.complete);
      var prev = (both && isNum(v30) && isNum(v60)) ? v60 - v30 : null;
      var pct = (isNum(prev) && prev > 0 && isNum(v30)) ? Math.round((v30 - prev) / prev * 100) : null;
      tiles.push(kpi(say('kpiRepair30'), 'money', v30, {
        format: rupees, at: at,
        chip: pct === null ? null : { pct: pct, dir: pct <= 0 ? 'ok' : 'crit' },
        note: notComplete(c30),
        /* The owner's lead figure is drawn as the hero card. Its two bars are the two windows the chip already
         * compares, so the chart costs no second pass over the ledger; with either window incomplete there is no
         * comparison and so no chart, the same rule as the chip. */
        hero: true,
        chart: (prev !== null && prev > 0 && isNum(v30)) ? { prev: prev, cur: v30 } : null
      }));
      tiles.push(kpi(say('kpiOwed'), 'doc', owedToSuppliers(q), { format: rupees, at: at }));
    }
    if (can(q.role, 'fleet')) {
      var f2 = fleetStanding(q);
      /* "84 of 102" is ONE formatted string in one tile, not two figures: the
       * two numbers are read against each other and a tile holding a fraction
       * holds one fact. Unknown when the fleet itself is unknown — a dash, not
       * "0 of 0", which is the shape of "110 of 110". */
      tiles.push(kpi(say('kpiOnRoad'), 'bus', f2.total === null ? null
        : fill('kpiOnRoadValue', group(f2.onRoad), group(f2.total)), { at: at }));
      tiles.push(kpi(say('kpiInShop'), 'job', f2.inShop, { at: at, format: count }));
    }
    if (!tiles.length) return null;
    return { kind: 'kpi', id: 'kpi', tiles: tiles };
  }

  // Unpaid supplier bills. Reaches zero the day they are all paid, which is the
  // whole job the number exists to measure.
  /* WHAT IS OWED, AS MONEY COUNTS IT (Money.duesOf; round 6, item 11, the audit's D11): one figure, one way of counting
   * it. This counted only bills marked `pending` and Money counts every bill not `paid`; the old app writes nothing
   * else (app.js:6583), but two rules for one figure is how two figures happen. A bill with no money on it still makes
   * the figure a dash, never a smaller number. */
  function owedToSuppliers(q) {
    var M = root && root.Money;
    if (!q.rows.purchases || !M || typeof M.duesOf !== 'function') return null;
    var d = M.duesOf({ purchases: q.rows.purchases }, q.now);
    return d ? d.amount : null;
  }

  /* Buses, split three ways, counted by BUS and not by card.
   *
   * v1 counted job CARDS here and subtracted them from the fleet
   * (`Math.max(0, buses - inShop - away)`, app.js), so two cards on one bus
   * took a bus off the road twice and the clamp hid it. Counting distinct buses
   * makes the three add up to the fleet, which is the only version of this the
   * owner can check by looking out of the window. */
  function fleetStanding(q) {
    var buses = q.rows.buses, cards = q.rows.jobcards;
    /* A fleet of none is UNKNOWN and not a fleet of zero. "0 of 0" is the exact
     * shape of "110 of 110 missing documents" (5eb8c6e): a fraction whose two
     * halves are the same number tells the reader nothing and cannot improve. */
    if (!buses || !buses.length) return { onRoad: null, inShop: null, away: null, total: null };
    var total = 0, i, b;
    for (i = 0; i < buses.length; i++) if (live(buses[i])) total++;
    var J = root && root.Jobs;
    if (!cards || !J || typeof J.listCards !== 'function') return { onRoad: null, inShop: null, away: null, total: total };
    /* The buses Jobs' Open and Away lists stand for, one each (round 6, item 11; the audit's D11: "In shop 27" here
     * against "30 standing" on Jobs, which counted cards). One function, so the two cannot disagree. */
    var mm = { user: q.me, cache: { jobcards: cards } };
    var shop = J.busesOf(J.listCards('open', mm)), awayB = J.busesOf(J.listCards('away', mm));
    var nShop = shop.length, nAway = 0;
    for (i = 0; i < awayB.length; i++) if (shop.indexOf(awayB[i]) < 0) nAway++;
    var on = total - nShop - nAway;
    return { onRoad: on < 0 ? null : on, inShop: nShop, away: nAway, total: total };
  }

  /* ---- owner + supervisor: "What needs you" — the top of Attention ----
   *
   * BY ATTENTION'S OWN COMPARATOR, NOT A SECOND RANKING (§2.3). Today reads
   * `Attention.index(rows, me)` and takes the top of it; it does not rank
   * anything itself, because two rankings of the same list that disagree is how
   * five cost lenses happened in the money domain.
   *
   * `screens/attention.js` is a sibling slice built in the same wave, so it can
   * be absent at the moment this runs. That is not an empty list and must not
   * be drawn as one: the block says, in that block only and with a Retry, that
   * the list could not be read. §2.4's error state, per block — the other three
   * keep their rows, because a screen where one store failed is not a failed
   * screen. The branch is dead the moment A lands. */
  function needsYou(q) {
    var A = attention();
    if (!A || typeof A.index !== 'function' || typeof A.render !== 'function') {
      return { kind: 'card', id: 'needsyou', title: say('cardNeedsYou'), rows: [],
               state: 'error', text: say('needsYouUnavailable') };
    }
    /* ATTENTION'S OWN INDEX, OVER THE STORES ATTENTION READS (round 6, item 11; the audit's D11). This ran the index
     * over this screen's own bag of stores, which holds six fewer than Attention reads, so six kinds were dropped
     * without a word: "See all (100)" here opened 118 on Attention. It is the same index over the same stores now,
     * loading until every one of them is read (as Attention's own list does), and the count is what Attention's All
     * draws. */
    var me = q.me ? { id: q.me.id, role: q.me.role } : null;
    var need = typeof A.stores === 'function' ? A.stores(me) : [], k;
    var full = q.rows.cache;
    for (k = 0; k < need.length; k++) {
      if (!full || full[need[k]] === undefined) return loading('needsyou', say('cardNeedsYou'), q);
    }
    var idx;
    try { idx = A.index(full, me, q.now, q.rows.unread); } catch (e) { idx = null; }
    var all = idx ? (list(idx.rows) || []).concat(list(idx.unranked) || []) : [];
    if (!all.length) {
      return { kind: 'card', id: 'needsyou', title: say('cardNeedsYou'), rows: [],
               state: 'empty', text: say('emptyNeedsYou'), mark: 'ok' };
    }
    var rows = [], i, r;
    for (i = 0; i < all.length && rows.length < q.cap; i++) {
      r = adoptAttentionRow(all[i]);
      if (r) rows.push(r);
    }
    return { kind: 'card', id: 'needsyou', title: say('cardNeedsYou'), rows: rows,
             why: true, seeAll: { screen: 'attention', n: idx.counts.all, params: { filter: 'all' } } };
  }

  /* Attention's row is `{id, kind, band, mark, tone, t, sub, act, to, params}`
   * (its `row()` builder). This takes those fields and nothing else: a row with
   * no title is skipped rather than drawn as a blank line.
   *
   * `act` arrives as the MARKUP `figure()` already produced, which is the one
   * place this screen passes another module's string through — and it is
   * refused when it carries a `.figure-note`, because a note inside a `.v2row`
   * is the rule this whole screen is arranged around and Today is where it
   * would land. */
  function adoptAttentionRow(r) {
    if (!r) return null;
    var title = r.t || null;
    if (!title) return null;
    var tone = (r.tone === 'crit' || r.tone === 'warn' || r.tone === 'ok') ? r.tone : null;
    var act = null;
    if (typeof r.act === 'string' && r.act.indexOf('class="figure"') >= 0
        && r.act.indexOf('figure-note') < 0) act = { html: r.act };
    else if (r.act && typeof r.act === 'object' && (r.act.badge || has(r.act, 'figure'))) act = r.act;
    return { press: true, screen: r.to || 'attention', params: r.params || null,
             mark: r.mark || 'alert', tone: tone, t: title, sub: r.sub || '', act: act };
  }

  /* ---- owner, block 3: the Monday summary ----
   * Drawn when a record EXISTS for this week, absent entirely when there is
   * none. Not an empty card: "there is no digest yet" is not a thing the owner
   * has to be told every Tuesday. */
  function thisWeek(q) {
    var rows = q.rows.digest;
    if (!rows || !can(q.role, 'dashboard')) return null;
    var best = null, i, r;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r) || !r.week) continue;
      if (!best || String(r.week) > String(best.week)) best = r;
    }
    if (!best || String(best.week) !== weekKey(q.now)) return null;
    var lines = [], secs = list(best.sections) || [], k, s, n;
    for (k = 0; k < secs.length && lines.length < 3; k++) {
      s = secs[k];
      var ls = (s && list(s.lines)) || [];
      for (n = 0; n < ls.length && lines.length < 3; n++) if (ls[n]) lines.push(String(ls[n]));
    }
    return { kind: 'card', id: 'digest', title: say('cardThisWeek'), rows: [],
             lead: best.headline ? String(best.headline) : '', lines: lines,
             foot: { act: 'digest', label: say('readItAll') } };
  }

  /* The ISO-ish week key the server writes on a digest: Monday's date.
   *
   * THE GARAGE'S WEEKDAY, NOT THE DEVICE'S. `coach_ai.week_of` builds the key
   * entirely in IST -- `datetime.fromtimestamp(ms/1000, CT.IST)`, then
   * `d.weekday()` on that -- so which day of the week it is has to be asked of
   * the garage's clock, exactly like the date.
   *
   * This took `d.getDay()`, the DEVICE's weekday, and fed it to `dayKey`, which
   * is the garage's date: two clocks in three lines. On a device whose local
   * weekday had not yet caught up with IST's, `back` was off by one and the key
   * came back a day late -- NOT a Monday at all. Measured at 2026-11-08T06:18Z
   * on a Los Angeles device: `getDay()` said Saturday while IST was Sunday, and
   * weekKey returned `2026-11-03`, a TUESDAY, where the server had written
   * `2026-11-02`. `thisWeek` then fails its `best.week !== weekKey(q.now)` test
   * and returns null, so the owner's Monday summary silently leaves Today.
   *
   * 38.5 hours a week on a UTC device, 94.5 on US Pacific, 0 on IST -- measured
   * over a full week in half-hour steps in test_v2_daykeys.js, which pins it.
   *
   * The weekday is read back out of `dayKey` rather than from a second copy of
   * the 5.5-hour offset, so this file keeps ONE definition of the garage clock
   * and the two cannot drift apart. */
  function weekKey(now) {
    var ms = now == null ? Date.now() : Number(now);
    var back = (new Date(dayKey(ms) + 'T00:00:00Z').getUTCDay() + 6) % 7;   // Monday = 0, in IST
    return dayKey(ms - back * DAY);
  }

  /* ---- supervisor, block 1: standing in the yard (§2.3) ----
   * The most frequently drawn list in the product (§2.7). Oldest first by
   * `enterAt`: the bus nobody has looked at is the one at the top. */
  /* THE ROWS A COUNT OPENS ARE THE ROWS IT COUNTED (round 6, item 11; the audit's D11). The testers read 10 open jobs
   * on the mechanic's Today and 4 on his Jobs, with "See all (10)" opening Completed: this screen counted its own way
   * and "See all" opened Jobs on whatever tab was used last. Each count of job cards here is now the length of the list
   * Jobs draws when "See all" opens it, from Jobs' own function given the list's name, and "See all" opens Jobs on
   * that list. null while the cards or Jobs are not there yet. */
  function jobList(q, key) {
    var J = root && root.Jobs;
    if (!J || typeof J.listCards !== 'function' || !q.rows.jobcards) return null;
    return J.listCards(key, { user: q.me, cache: { jobcards: q.rows.jobcards } });
  }

  function standing(q) {
    if (!can(q.role, 'viewJobs')) return null;
    var open = jobList(q, 'open');
    if (open === null) return loading('standing', say('cardStanding'), q);
    var i;
    open.sort(function (a, b) { return oldestFirst(cardAt(a), cardAt(b)); });
    if (!open.length) {
      return empty('standing', say('cardStanding'), say('emptyStanding'), 'bus');
    }
    var rows = [];
    for (i = 0; i < open.length && i < q.cap; i++) rows.push(standingRow(q, open[i]));
    return { kind: 'card', id: 'standing', title: say('cardStanding'), rows: rows,
             seeAll: { screen: 'jobs', n: open.length, params: { list: 'open' } } };
  }

  // Nulls last, and never a guess: a card with no time sorts to the bottom and
  // its figure is a dash, which is screens-work.md §2.4's rule.
  function oldestFirst(a, b) {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a - b;
  }

  /* PAST TWO DAYS, DAYS (round 8, item 10; the audit's D14 "Standing 940.6 h"): under 48 hours the hours as before,
   * one decimal; from 48 hours whole days, the turn Jobs (`idleWords`) and Store (`ageWords`) already make at 48. */
  var STANDING_DAYS_FROM_H = 48;

  function standingRow(q, j) {
    var at = cardAt(j), st = startedAt(j);
    var hours = at === null ? null : (q.now - at) / HOUR;
    var days = hours !== null && hours >= STANDING_DAYS_FROM_H ? Math.floor(hours / 24) : null;
    var long = days === null ? '' : say('standingDays', days).replace('{n}', String(days));
    var sub = (hours === null ? '' : fill('standingFor', days === null ? hoursWord(hours) : long) + ' ')
      + (st === null ? notStartedWords(j) : fill('startedAgo', agoFrom(q.now, st)));
    return { press: true, screen: 'jobcard', params: { id: j.id }, mark: 'bus',
             /* The idle time is the row's second headline (the Yard canvas), red from four days. */
             cls: 'v2row-idle' + (hours !== null && hours >= 96 ? ' v2row-idle-long' : ''),
             t: cardTitle(q, j), sub: sub,
             // NO `at` on this figure. The screen said its age once, at the top.
             act: unsent(q, j) ? { badge: 'warn', label: say('notSentYet') }
                               : (days === null ? { figure: hours, unit: 'h', format: oneDecimal }
                                                : { figure: days, unit: 'd' }) };
  }

  /* ---- supervisor, block 2: going out tonight (§2.3) ----
   *
   * THE COUNT IS THE CHECKS STILL OUTSTANDING, AND THAT IS NOT A STYLE CHOICE.
   * Tonight's departures is a number that never falls — buses go out every
   * night — so "See all (18)" against it would be red for ever and would teach
   * the supervisor to stop reading it, which is ba274f6 and 5eb8c6e both. What
   * the block exists to empty is the departure checks, so that is what it
   * counts, and when it reaches zero the block says so in a sentence.
   *
   * Released and Held rows are still DRAWN when there is room, because
   * "Released 20:14" is the answer to the same question. They are just not the
   * count. After DECISIONS.md §15 the block links to Gate round, not Duty
   * board: the seat count belongs to the other screen and mixing them on one
   * screen is what §15 split. */
  function tonightOut(q) {
    if (!can(q.role, 'gateCheck')) return null;
    var gates = gateByBus(q);
    /* UNREAD AND NOT PICKED ARE TWO THINGS, and `tonight()` answers `null` to both -- it says so in
     * its own comment. Testing its answer first therefore read "nobody has ticked tonight yet" as
     * "the store has not arrived", and this card drew a LOADING SKELETON FOR THE WHOLE NIGHT, every
     * night, until somebody opened the Duty board. Measured on 9 Nov 2026 with the only nightlist row
     * dated the 8th: "Going out tonight" was a skeleton that never resolved, on the owner's and the
     * supervisor's first screen.
     *
     * So the STORE is tested first and `tonight()`'s answer second -- which is exactly the shape the
     * seats card below already uses (`if (!q.rows.nightlist || !q.rows.drivers) return loading(...)`),
     * and the words for the second state were already registered and already drawn there. This is the
     * same defect as F2 on the crew manager's block 2, in the one card F2 did not cover. */
    if (!q.rows.nightlist || gates === null) return loading('tonight', say('cardTonight'), q);
    /* ONE ANSWER FOR TONIGHT AND FOR ITS CHECKS (round 6, item 11; the audit's D11): the buses running tonight are the
     * Duty board's (Duty.tonight), and which of them still wait for the round is the Gate round's own rule
     * (Gate.outstanding: tonight's check, by tonight's date or a 20-hour window, not released, approved or held), the
     * rows "See all" opens on the board. This read the newest check a bus EVER had, so last night's release read as
     * done tonight, and the board then showed that bus unchecked. */
    var D = root && root.Duty, G = root && root.Gate;
    var tn = D && typeof D.tonight === 'function'
      ? D.tonight({ nightlist: q.rows.nightlist, drivers: q.rows.drivers || [], dutylog: q.rows.dutylog }, q.now) : null;
    var running = tn && tn.picked ? tn.running.slice() : null;
    if (running === null || !G || typeof G.outstanding !== 'function') {
      return { kind: 'card', id: 'tonight', title: say('cardTonight'), rows: [],
               state: 'empty', text: say('tonightNotPicked'), hint: say('tonightNotPickedHint'),
               mark: 'gate', primary: { screen: 'duty', label: say('pickTonight') } };
    }
    var waiting = [], decided = [], i, id, state, rec;
    var still = G.outstanding(q.rows.gatechecks, running, q.now);
    running.sort(function (a, b) { return byBusName(q, a, b); });
    for (i = 0; i < running.length; i++) {
      id = running[i];
      rec = G.currentCheck(q.rows.gatechecks, id, q.now);
      if (still.indexOf(String(id)) >= 0) { waiting.push({ id: id, state: 'waiting', rec: null }); continue; }
      state = gateState(rec);
      decided.push({ id: id, state: state, rec: rec });
    }
    if (!waiting.length) {
      return empty('tonight', say('cardTonight'), say('emptyTonight'), 'gate');
    }
    // Unchecked first, then by bus number — the order stated in the spec, and
    // the only order in which the top of the card is the work.
    var all = waiting.concat(decided), rows = [];
    for (i = 0; i < all.length && i < q.cap; i++) rows.push(gateRow(q, all[i]));
    return { kind: 'card', id: 'tonight', title: say('cardTonight'), rows: rows,
             seeAll: { screen: 'gate', n: waiting.length, params: { list: 'out' } } };
  }

  function byBusName(q, a, b) {
    var x = busName(q.rows.buses, a) || '', y = busName(q.rows.buses, b) || '';
    return x < y ? -1 : x > y ? 1 : 0;
  }

  function gateRow(q, e) {
    var sub, badge, label;
    if (e.state === 'released') {
      var t = hhmm(e.rec && e.rec.releasedAt);
      sub = t === null ? say('tdGateReleased') : fill('tdGateOutAt', t);
      badge = 'ok'; label = say('tdGateReleased');
    } else if (e.state === 'held') {
      sub = say('tdGateHeldSub'); badge = 'bad'; label = say('tdGateHeld');
    } else {
      sub = say('tdGateNotOut'); badge = 'warn'; label = say('tdGateWaiting');
    }
    return { press: true, screen: 'gate', params: { id: e.id }, mark: 'gate',
             t: busName(q.rows.buses, e.id) || String(e.id), sub: sub,
             act: { badge: badge, label: label } };
  }

  /* ---- supervisor, block 3: waiting for someone else (§2.3) ----
   *
   * INFORMATION, NOT A TASK. `div.v2row`: no href, no press, not focusable,
   * nothing in `.act` to tap. These are the cards HE closed, waiting on a
   * second signature, and they are off his plate — a row that depressed under
   * his thumb and then did nothing is the feedback failure inverted
   * (foundation §3.8).
   *
   * THE IDENTITY RULE, INVERTED: this block shows ONLY `closedBy === me.id`.
   * It is the mirror of Attention's row kind 2, which shows only the closes
   * that are NOT his, and the reason both exist is that he has to see this as
   * "waiting for sign-off" rather than discover it a week later.
   *
   * Absent when there are none — he does not need an empty card telling him
   * nothing is waiting. */
  function waitingOther(q) {
    if (!can(q.role, 'mayCloseJob')) return null;
    if (!q.me || !q.me.id) return null;
    var mine = jobList(q, 'waiting'), i, j;          // closed by me, waiting for sign-off: Jobs' own list
    if (!mine || !mine.length) return null;
    mine.sort(function (a, b) { return oldestFirst(a.closedAt || null, b.closedAt || null); });
    var rows = [];
    for (i = 0; i < mine.length && i < q.cap; i++) {
      j = mine[i];
      var days = isNum(j.closedAt) ? (q.now - j.closedAt) / DAY : null;
      rows.push({ press: false, mark: 'clock', markTone: 'warn', t: cardTitle(q, j),
                  sub: fill('waitingSub', agoFrom(q.now, j.closedAt)),
                  act: { figure: days, unit: 'd', format: oneDecimal } });
    }
    return { kind: 'card', id: 'waiting', title: say('cardWaitingOther'), rows: rows,
             seeAll: { screen: 'jobs', n: mine.length, params: { list: 'waiting' } } };
  }

  /* ---- mechanic, block 1: his own cards (§2.3) ----
   *
   * NARROWED IN THE QUERY, NOT IN THE VIEW. A mechanic must never see another
   * mechanic's card; it leaked once (02 §6.2) because the filter was a
   * condition on the row rather than on the fetch. `onCard` is the fetch here.
   *
   * Priority descending, then oldest first: an unfinished job does not stop
   * mattering at midnight (stage 1 §3.2), so there is no "today" filter.
   *
   * `.act` IS A BADGE, NOT A BUTTON. The two taps live on the Job card, where
   * the bus and the fault are in front of him. A one-tap write from a list row
   * is how a part gets charged to the wrong bus ([E] d738a6e). */
  function yourJobs(q) {
    if (!can(q.role, 'viewJobs')) return null;
    // His Open tab, as Jobs draws it for him: the one own-cards rule (Jobcard.guard) and Open's own test.
    var mine = jobList(q, 'open'), i, j;
    if (mine === null) return loading('yourjobs', say('cardYourJobs'), q);
    if (!mine.length) return empty('yourjobs', say('cardYourJobs'), say('emptyYourJobs'), 'job');
    mine.sort(function (a, b) {
      var d = prio(b) - prio(a);
      return d !== 0 ? d : oldestFirst(cardAt(a), cardAt(b));
    });
    var rows = [];
    for (i = 0; i < mine.length && i < q.cap; i++) {
      j = mine[i];
      var st = startedAt(j);
      rows.push({ press: true, screen: 'jobcard', params: { id: j.id }, mark: 'job',
                  /* The first row is the job in hand (the Mechanic canvas): drawn large, the rest are "after this". */
                  cls: i === 0 ? 'v2row-hand' : '',
                  t: cardTitle(q, j),
                  sub: st === null ? fill('openedAgo', agoFrom(q.now, cardAt(j))) + ' ' + notStartedWords(j)
                                   : fill('youStartedAt', hhmm(st)),
                  /* No "Start" or "Done" pill (round 7, phone/findings.md #24): it looked like a button and was a
                   * label, and the line under the title already says it ("not started", "you started at 10:15").
                   * The row is the press; the start and the finish are on the card. Its width goes to the job's
                   * own line, which was cut to a few letters. A change not yet sent still says so. */
                  act: unsent(q, j) ? { badge: 'warn', label: say('notSentYet') } : null });
    }
    return { kind: 'card', id: 'yourjobs', title: say('cardYourJobs'), rows: rows,
             seeAll: { screen: 'jobs', n: mine.length, params: { list: 'open' } } };
  }

  var PRIO = { high: 3, med: 2, medium: 2, low: 1 };
  function prio(j) { return PRIO[String(j.priority)] || 0; }

  /* ---- mechanic, block 2: his three numbers (§2.3) ----
   *
   * OWN ROW ONLY. The team leaderboard answers "who should take this card", so
   * it lives on the Job card and not here (stage 1 §5.1).
   *
   * Three facts, not a score. They are the three INPUTS v1's `mechanicScore`
   * already counts (app.js:7966–7975) rather than the 0–100 it blends them
   * into: a blended number cannot be acted on, and the three it is built from
   * can. All three reach zero — no open work, nothing sent back, nothing in the
   * bay — which is what a good month looks like. */
  function yourScore(q) {
    if (!can(q.role, 'viewScoreboard')) return null;
    var cards = q.rows.jobcards, me = q.me && q.me.id;
    if (!cards || !me) return loading('score', say('cardYourScore'), q);
    var since = q.now - 90 * DAY;
    var open = 0, rework = 0, bay = 0, bayN = 0, i, j, t;
    for (i = 0; i < cards.length; i++) {
      j = cards[i];
      if (!live(j) || !onCard(j, me)) continue;
      if (openCard(j)) { open++; continue; }
      t = isNum(j.closedAt) ? j.closedAt : cardAt(j);
      if (t === null || t < since) continue;
      rework += Number(j.reworkCount) || 0;
      if (isNum(j.closedAt) && cardAt(j) !== null) {
        bay += Math.max(0, (j.closedAt - cardAt(j)) / DAY);
        bayN++;
      }
    }
    return { kind: 'card', id: 'score', title: say('cardYourScore'), rows: [],
             facts: [
               { mark: 'job', label: say('scoreOpen'), value: open },
               { mark: 'warn', label: say('scoreRework'), value: rework },
               // No bay time recorded is UNKNOWN, not 0 days: zero days in the
               // bay would be a claim about turnaround nobody made.
               { mark: 'clock', label: say('scoreBay'), value: bayN ? bay / bayN : null, format: oneDecimal }
             ],
             foot: { act: 'howcounted', label: say('howCounted') } };
  }

  /* ---- storekeeper, block 1: the counter's two numbers (§2.3) ---- */
  function kpiStore(q) {
    var tiles = [], at = isNum(q.syncAt) && q.syncAt > 0 ? q.syncAt : null;
    if (can(q.role, 'viewStore')) {
      var low = lowParts(q);
      tiles.push(kpi(say('kpiLowStock'), 'part', low === null ? null : low.length, { at: at, format: count }));
    }
    // The fleet-wide spend total is NOT here — that is Money's. This half of
    // the `bills` split manages the bill; the other half reads the total.
    if (can(q.role, 'manageSupplierBills')) {
      tiles.push(kpi(say('kpiOwed'), 'doc', owedToSuppliers(q), { format: rupees, at: at }));
    }
    if (!tiles.length) return null;
    return { kind: 'kpi', id: 'kpi', tiles: tiles };
  }

  /* Store's own low parts (Store.low, round 6, item 11): the Catalogue's Low filter, which "Order these soon" opens,
   * is these rows, and the tile counts the same ones. */
  function lowParts(q) {
    var parts = q.rows.parts, St = root && root.Store;
    if (!parts || !St || typeof St.low !== 'function') return null;
    var out = St.low(parts);
    out.sort(function (a, b) {
      // Lowest against its OWN reorder level first: 1 of 2 is worse than 8 of 10.
      var ra = Number(a.qty) / Number(a.reorderLevel), rb = Number(b.qty) / Number(b.reorderLevel);
      return ra - rb;
    });
    return out;
  }

  /* ---- storekeeper, block 2: parts asked for (§2.3) ----
   * Oldest request first: the one waiting longest is the one holding up a bus.
   * Reaches zero when the counter is clear. */
  /* The Requests tab's own rows (Store.requestList, round 6, item 11): "See all" opens that tab, so the count is its
   * rows -- a request marked fulfilled with no part issued against it is one of them, as the tab draws it. */
  function partsAsked(q) {
    if (!can(q.role, 'issuePart')) return null;
    var St = root && root.Store;
    if (!q.rows.jobcards || !St || typeof St.requestList !== 'function') return loading('asked', say('cardPartsAsked'), q);
    var reqs = St.requestList({ jobcards: q.rows.jobcards, buses: q.rows.buses, users: q.rows.users,
                                parts: q.rows.parts, ledger: q.rows.ledger }), i;
    if (!reqs.length) return empty('asked', say('cardPartsAsked'), say('emptyPartsAsked'), 'part');
    reqs = reqs.slice().sort(function (a, b) { return oldestFirst(isNum(a.at) ? a.at : null, isNum(b.at) ? b.at : null); });
    var rows = [];
    for (i = 0; i < reqs.length && i < q.cap; i++) {
      var e = reqs[i];
      rows.push({ press: true, screen: 'store', params: { id: e.partId || null }, mark: 'part',
                  t: (e.name ? String(e.name) : '') + (e.reg ? SEP + e.reg : ''),
                  sub: fill('askedBy', e.who || '', agoFrom(q.now, e.at) || '', String(e.cardId || '')),
                  act: { figure: isNum(e.qty) ? e.qty : null } });
    }
    return { kind: 'card', id: 'asked', title: say('cardPartsAsked'), rows: rows,
             seeAll: { screen: 'store', n: reqs.length, params: { tab: 'requests' } } };
  }

  /* ---- storekeeper, block 3: order these soon (§2.3) ----
   * Store's own `low`, as the tile is, so the number and the list cannot disagree. */
  function orderSoon(q) {
    if (!can(q.role, 'viewStore')) return null;
    var low = lowParts(q);
    if (low === null) return loading('order', say('cardOrderSoon'), q);
    if (!low.length) return empty('order', say('cardOrderSoon'), say('emptyOrderSoon'), 'part');
    var rows = [], i, p;
    for (i = 0; i < low.length && i < q.cap; i++) {
      p = low[i];
      rows.push({ press: true, screen: 'store', params: { id: p.id }, mark: 'part',
                  t: String(p.name || p.id), sub: fill('leftReorder', group(Number(p.qty)), group(Number(p.reorderLevel))),
                  act: { figure: Number(p.qty) } });
    }
    return { kind: 'card', id: 'order', title: say('cardOrderSoon'), rows: rows,
             seeAll: { screen: 'store', n: low.length, params: { tab: 'catalogue', filter: 'low' } } };
  }

  /* ---- storekeeper, block 4: jobs waiting for parts (§2.3) ----
   * Blocks 2 and 4 link to two different screens (Store, Jobs), which is inside
   * "no block links to more than one screen" and at the edge of it. If a fifth
   * block is ever wanted here, one of these two goes. */
  function jobsWaiting(q) {
    if (!can(q.role, 'viewJobs')) return null;
    var cards = jobList(q, 'parts');                 // not closed, a part asked for and not issued: Jobs' own list
    if (cards === null) return loading('waitparts', say('cardJobsWaiting'), q);
    var held = [], i, k, j;
    for (i = 0; i < cards.length; i++) {
      j = cards[i];
      var pr = list(j.partRequests) || [], want = null;
      for (k = 0; k < pr.length; k++) {
        if (pr[k] && pr[k].status === 'requested') {
          if (want === null || (isNum(pr[k].at) && pr[k].at < want.at)) want = pr[k];
        }
      }
      if (want) held.push({ j: j, r: want });
    }
    if (!held.length) return empty('waitparts', say('cardJobsWaiting'), say('emptyJobsWaiting'), 'job');
    held.sort(function (a, b) { return oldestFirst(isNum(a.r.at) ? a.r.at : null, isNum(b.r.at) ? b.r.at : null); });
    var rows = [];
    for (i = 0; i < held.length && i < q.cap; i++) {
      var e = held[i];
      var days = isNum(e.r.at) ? (q.now - e.r.at) / DAY : null;
      rows.push({ press: true, screen: 'jobcard', params: { id: e.j.id }, mark: 'job',
                  t: cardTitle(q, e.j), sub: fill('waitingPart', String(e.r.partName || '')),
                  act: { figure: days, unit: 'd', format: oneDecimal } });
    }
    return { kind: 'card', id: 'waitparts', title: say('cardJobsWaiting'), rows: rows,
             seeAll: { screen: 'jobs', n: held.length, params: { list: 'parts' } } };
  }

  /* ---- crew manager, block 1: two numbers that can reach zero (§2.3) ----
   *
   * THE DEFECT THIS BLOCK IS WRITTEN AGAINST: "67 buses need a driver" against
   * 54 drivers ([E] ba274f6). It counted every bus in the yard, so it could
   * never be satisfied and it was never read.
   *
   * It can reach zero ONLY BECAUSE TONIGHT'S BUSES ARE PICKED FIRST. Before
   * that there is no list to be short against, and the tiles read a DASH rather
   * than 0 — 0 would be a claim that every seat is filled. */
  function kpiCrew(q) {
    if (!can(q.role, 'assignDriver')) return null;
    var at = isNum(q.syncAt) && q.syncAt > 0 ? q.syncAt : null;
    var s = seats(q);
    return { kind: 'kpi', id: 'kpi', tiles: [
      kpi(say('kpiSeatsTonight'), 'seat', s === null ? null : s.empty, { at: at, format: count }),
      kpi(say('kpiFreeDrivers'), 'person', s === null ? null : s.free, { at: at, format: count })
    ] };
  }

  /* Seats, over TONIGHT'S buses only, AS THE DUTY BOARD COUNTS THEM (round 6, item 11; the audit's D11): its own
   * answer, Duty.tonight, over the one seat rule (v2/seats.js), so these figures and the board they point at cannot
   * disagree. This used to count here, its own way: the relief seat as a seat to fill, and only a driver with no bus at
   * all as free; the tester read "Seats to fill tonight 1 / Free drivers 1" here while the board said every bus was
   * covered and listed 61 free drivers. A seat to fill is Driver 1 or the conductor empty on a bus running tonight; a
   * free driver is one who sits on no bus running tonight. */
  function seats(q) {
    var D = root && root.Duty;
    if (!D || typeof D.tonight !== 'function') return null;
    var t = D.tonight({ nightlist: q.rows.nightlist, drivers: q.rows.drivers, dutylog: q.rows.dutylog }, q.now);
    if (!t || !t.picked) return null;
    var per = [], i;
    for (i = 0; i < t.need.length; i++) {
      var st = t.need[i].seats, gaps = [];
      if (!st.d1) gaps.push('d1');
      if (!st.con) gaps.push('c');
      per.push({ id: t.need[i].busId, gaps: gaps });
    }
    return { empty: t.empty, free: t.free, per: per, picked: true };
  }

  /* ---- crew manager, block 2: tonight's empty seats (§2.3) ----
   *
   * When tonight's buses have NOT been picked this block cannot exist — there
   * is no list to be short against — so it becomes one empty state and a button
   * to the Duty board. Specified so it does not depend on the one data addition
   * in the whole plan: if `nightlist` had been refused, this block would be
   * removed and blocks 1 and 3 would stand unchanged. It was not refused
   * (§6.3), and the shape is kept anyway because the "not picked yet" state is
   * every day before somebody picks. */
  function emptySeats(q) {
    if (!can(q.role, 'assignDriver')) return null;
    /* NOT LOADED IS NOT NOT PICKED, and conflating them is REV-FLOW F2's second
     * half. `seats()` returns null for both, because `tonight(q)` returns null
     * when `q.rows.nightlist` is absent AND when there is no record for
     * tonight — three answers folded into two. So with six buses ticked for
     * tonight sitting on disk and nothing having read them, the crew
     * manager's own front door said:
     *
     *     "Tonight's buses are not picked yet"
     *     "Open the Duty board and tick tonight's buses off the register."
     *     [ Pick tonight's buses ]
     *
     * Every word false, and the button led to the Duty board's own permanent
     * skeleton. `notesToApprove` below already has the right shape for this —
     * `if (!rows) return loading(...)` — and this is the same one. The loading
     * card is a skeleton of the block's cap, which is honest: it says nothing
     * rather than saying the wrong thing, and the read is one tick away. */
    if (!q.rows.nightlist || !q.rows.drivers) return loading('seats', say('cardEmptySeats'), q);
    var s = seats(q);
    if (s === null) {
      return { kind: 'card', id: 'seats', title: say('cardEmptySeats'), rows: [],
               state: 'empty', text: say('tonightNotPicked'), hint: say('tonightNotPickedHint'),
               mark: 'seat', primary: { screen: 'duty', label: say('pickTonight') } };
    }
    // The board's own zero sentence (round 6, item 11): "every seat" was not true while a relief seat stood empty.
    if (!s.per.length) return empty('seats', say('cardEmptySeats'), say('dtCountZero'), 'seat');
    var per = s.per.slice();
    per.sort(function (a, b) {
      var d = b.gaps.length - a.gaps.length;
      return d !== 0 ? d : byBusName(q, a.id, b.id);
    });
    var rows = [], i;
    for (i = 0; i < per.length && i < q.cap; i++) {
      rows.push({ press: true, screen: 'duty', params: { id: per[i].id }, mark: 'seat',
                  t: busName(q.rows.buses, per[i].id) || String(per[i].id),
                  sub: gapWords(per[i].gaps),
                  act: { figure: per[i].gaps.length, unit: say('seatsEmpty') } });
    }
    return { kind: 'card', id: 'seats', title: say('cardEmptySeats'), rows: rows,
             seeAll: { screen: 'duty', n: per.length, params: { list: 'need' } } };
  }

  function gapWords(gaps) {
    var out = [], i;
    for (i = 0; i < gaps.length; i++) {
      if (gaps[i] === 'c') out.push(say('seatConductor'));
      else if (gaps[i] === 'd1') out.push(say('seatDriverOne'));
      else out.push(say('seatDriverTwo'));
    }
    return out.join(' ');
  }

  /* ---- crew manager, block 3: coaching notes to approve (§2.3) ----
   * Oldest draft first. Reaches zero when every draft has been read. */
  /* People's own list (round 6, item 11; the audit's D11): the people with a note waiting, one row each, the note their
   * own page shows; "See all" opens People on that list. Only for a reader People lets decide a note: the office holds
   * crewNote and may not decide one, and a count it could not act on is not drawn. */
  function notesToApprove(q) {
    var P = root && root.People;
    if (!can(q.role, 'crewNote') || !P || typeof P.notesWaiting !== 'function' || !P.mayDecideNotes(q.role)) return null;
    var pm = { cache: { drivers: q.rows.drivers, coachai: q.rows.coachai } };
    var people = (q.rows.drivers && q.rows.coachai) ? P.notesWaiting(pm) : null;
    if (people === null) return loading('notes', say('cardNotes'), q);
    var drafts = [], i, r;
    for (i = 0; i < people.length; i++) drafts.push(P.draftFor(pm, people[i]));
    if (!drafts.length) return empty('notes', say('cardNotes'), say('emptyNotes'), 'review');
    drafts.sort(function (a, b) { return oldestFirst(isNum(a.at) ? a.at : null, isNum(b.at) ? b.at : null); });
    var out = [];
    for (i = 0; i < drafts.length && i < q.cap; i++) {
      r = drafts[i];
      out.push({ press: true, screen: 'people', params: { id: r.crewId || null }, mark: 'review',
                 t: personName(q.rows.users, q.rows.drivers, r.crewId) || String(r.crewId || ''),
                 sub: fill('notesLines', group(countLines(r)), agoFrom(q.now, r.at) || '') });
    }
    return { kind: 'card', id: 'notes', title: say('cardNotes'), rows: out,
             seeAll: { screen: 'people', n: drafts.length, params: { list: 'notes' } } };
  }

  function countLines(r) {
    var en = r.en || r.hi || {}, n = 0, k;
    for (k in en) if (has(en, k) && en[k]) n++;
    return n;
  }

  /* ---- office: the server's crew answer (round 6b, items 1 and 3) ----
   *
   * WHO A REVIEW IS ABOUT IS WORKED OUT ON THE SERVER, ONCE. `rbreviews` carries no crew id; the attribution is the
   * server's trace over seven stores (`crew_trace`). `itslookup` reaches the owner and the supervisor only, and the
   * office holds `dutylog` and `gatechecks` only through the old app's compatibility rows (v2_perms.V1_COMPAT_READ,
   * which go at the cutover), so a device could only ever give each login its own answer for one person. Round 6b asks the server instead: GET /crew/reviews
   * (`sync_server.crew_perf_answer`), held in the page's memory by v2/crewrv.js and handed in here as
   * `q.rows.crewRv` ({ state, body, at }). The rule that marks a person is the server's, written once (`needsTalk`:
   * at least 10 reviews of the last 90 days count against them and their passenger score is below 60); this draws
   * the people it marks and works nothing out again, so the count here is the count on the person's page and in
   * Reviews.
   *
   * Not on the device (v2/crewrv.js): with no connection the block says "Needs a connection" and nothing else; while
   * the answer is on its way, the skeleton; and the error, whose Retry asks again, only when the request really
   * failed. Nothing reads as zero.
   *
   * NEVER a phone number, NEVER an identity document, NEVER the conversation log: none is read here. */
  function crewAnswer(q) {
    var a = q.rows.crewRv;
    return a && typeof a === 'object' ? a : { state: 'idle', body: null, at: 0 };
  }

  // The answer's state as a block that is not rows: null when there is an answer to draw from.
  function crewState(q, id, title) {
    var a = crewAnswer(q);
    if (a.body && a.body.crew && typeof a.body.crew === 'object') return null;
    if (a.state === 'offline') return { kind: 'card', id: id, title: title, rows: [], state: 'offline', text: say('crewRvNeedsConn') };
    if (a.state === 'failed') return { kind: 'card', id: id, title: title, rows: [], state: 'error', text: say('crewRvFailed'), retry: 'crewRv' };
    return loading(id, title, q);
  }

  /* ---- office, block 1: the figures (§2.3; round 6b) ----
   * From the answer's `fleet` (every review of the last 30 days, traced or not) and the count of people it marks.
   * Before there is an answer a tile is a loading bar, and with none to be had (no connection, a failed request) it
   * is the dash with the reason under it: "no reviews" and "this device cannot tell" are two different statements. */
  function kpiOffice(q) {
    if (!can(q.role, 'crewPerf')) return null;
    var a = crewAnswer(q), b = a.body, f = b && b.fleet ? b.fleet : null;
    var labels = [['kpiNeedTalk', 'warn'], ['kpiReviews30', 'review'], ['kpiStars', 'star'], ['kpiLow30', 'warn']];
    var tiles = [], i;
    if (!f) {
      var note = (a.state === 'offline' || a.state === 'failed')
        ? { head: say(a.state === 'offline' ? 'crewRvNeedsConn' : 'crewRvFailed'), lines: [] } : null;
      for (i = 0; i < labels.length; i++) {
        tiles.push(note ? kpi(say(labels[i][0]), labels[i][1], null, { note: note })
          : { label: say(labels[i][0]), mark: labels[i][1], loading: true });
      }
      return { kind: 'kpi', id: 'kpi', tiles: tiles };
    }
    var at = isNum(a.at) && a.at > 0 ? a.at : null, talk = needTalk(q);
    return { kind: 'kpi', id: 'kpi', tiles: [
      kpi(say('kpiNeedTalk'), 'warn', talk === null ? null : talk.length, { at: at, format: count }),
      kpi(say('kpiReviews30'), 'review', isNum(f.n30) ? f.n30 : null, { at: at, format: count }),
      kpi(say('kpiStars'), 'star', isNum(f.avg30) ? f.avg30 : null, { format: oneDecimal, at: at }),
      kpi(say('kpiLow30'), 'warn', isNum(f.low30) ? f.low30 : null, { at: at, format: count })
    ] };
  }

  /* ---- office, block 2: needs a talk (§2.3; round 6b, item 3) ----
   * The people the answer marks, lowest score first (the figure the row shows); a tie goes to more 1 or 2 star
   * reviews, then to the id, so two draws of one answer are one order. */
  function needTalk(q) {
    var b = crewAnswer(q).body;
    var crew = b && b.crew && typeof b.crew === 'object' ? b.crew : null;
    if (!crew) return null;
    var out = [], k, e;
    for (k in crew) {
      if (!has(crew, k)) continue;
      e = crew[k];
      if (!e || e.needsTalk !== true) continue;
      out.push({ crewId: k, score: isNum(e.score) ? e.score : null,
                 n90: isNum(e.n90) ? e.n90 : 0, low30: isNum(e.low30) ? e.low30 : 0 });
    }
    out.sort(function (x, y) {
      if (x.score !== y.score) {
        if (x.score === null) return 1;
        if (y.score === null) return -1;
        return x.score - y.score;
      }
      if (x.low30 !== y.low30) return y.low30 - x.low30;
      return x.crewId < y.crewId ? -1 : (x.crewId > y.crewId ? 1 : 0);
    });
    return out;
  }

  // The crew member's own record on this device, for the name and the face.
  function crewRec(q, id) {
    var all = q.rows.drivers || [], i;
    for (i = 0; i < all.length; i++) if (all[i] && String(all[i].id) === String(id)) return all[i];
    return null;
  }

  function needsTalk(q) {
    if (!can(q.role, 'crewPerf')) return null;
    var title = say('cardNeedsTalk');
    var st = crewState(q, 'talk', title);
    if (st) return st;
    var talk = needTalk(q);
    if (!talk.length) return empty('talk', title, say('emptyNeedsTalk'), 'person');
    var rows = [], i, e, d;
    for (i = 0; i < talk.length && i < q.cap; i++) {
      e = talk[i];
      d = crewRec(q, e.crewId);
      rows.push({ press: true, screen: 'people', params: { id: e.crewId }, mark: 'person',
                  face: typeof root.faceHtml === 'function' ? root.faceHtml(d, FACE) : '',
                  t: personName(q.rows.users, q.rows.drivers, e.crewId) || say('crewRvSomeone'),
                  sub: fill('talkSub', group(e.n90), group(e.low30)),
                  // How many reviews the figure stands on is part of the row at a desk too (round 6b, item 3).
                  joinSub: true,
                  act: { figure: e.score } });
    }
    return { kind: 'card', id: 'talk', title: title, rows: rows,
             // Opens exactly the people it counts (round 6's rule for every count): People's "Needs a talk" list.
             seeAll: { screen: 'people', n: talk.length, params: { list: 'talk' } } };
  }

  /* ---- office, block 3: reviews to sort out (§2.3) ----
   *
   * THE QUEUE IS THE TYPED NAMES, and that is the honest client-readable
   * version of "could not be matched to a crew member". `rbalias` is exactly
   * that record — "this redBus name on this bus is this crew member, confirmed
   * once by the office" — so a row still waiting for that confirmation is a row
   * the office has to sort out, and the count reaches zero the day they are all
   * confirmed. It is one store and one pass, with no trace and no second basis.
   *
   * NO PASSENGER JOURNEY FIELD FOR THIS ROLE. PNR, seat, fare and board point
   * are stripped by the server for `office` (sync_server.py:4338) and must not
   * be re-added ([E] bd11e75): none is read here and no label names one. An
   * alias row carries a crew NAME and a registration, which is what the office
   * is being asked about.
   *
   * Newest first. */
  /* REVIEWS' OWN NAMES QUEUE (round 6, item 11; the audit's D11): the typed redBus names nobody has answered, for a
   * login that may answer them, which is what "See all" opens (Reviews' Names tab). This counted `rbalias` rows not yet
   * confirmed -- another list -- and opened the Reviews tab; the office, which may not answer a name, was shown a count
   * it could open nothing of. A count a reader cannot act on is not drawn. */
  function reviewsSort(q) {
    if (!can(q.role, 'crewReviews')) return null;
    var R = root && root.Reviews;
    if (!R || typeof R.nameQueue !== 'function' || !can(q.role, 'manageDrivers')) return null;
    var c = q.rows.cache || {};
    var open = R.nameQueue({ user: q.me, cache: { rbassign: c.rbassign, rbalias: c.rbalias, rbaliasai: c.rbaliasai, drivers: c.drivers } });
    if (open === null) return loading('reviews', say('cardReviewsSort'), q);
    if (!open.length) return empty('reviews', say('cardReviewsSort'), say('emptyReviewsSort'), 'review');
    var rows = [], i, r;
    for (i = 0; i < open.length && i < q.cap; i++) {
      r = open[i];
      rows.push({ press: true, screen: 'reviews', params: { tab: 'names' }, mark: 'review',
                  t: fill('unmatchedName', String(r.typed || ''), String(r.reg || '')),
                  sub: say('unmatchedReview') });
    }
    return { kind: 'card', id: 'reviews', title: say('cardReviewsSort'), rows: rows,
             seeAll: { screen: 'reviews', n: open.length, params: { tab: 'names' } } };
  }

  /* ---- the two per-block states that are not rows ---- */

  // A store with no copy yet is LOADING, not empty: `undefined` is how a screen
  // tells "not loaded" from "nothing there" (v2/cache.js's rule), and drawing
  // "No bus is standing in the yard" over a store that has not been read is a
  // lie that looks exactly like good news.
  function loading(id, title, q) {
    return { kind: 'card', id: id, title: title, rows: [], state: 'loading', n: q.cap };
  }
  function empty(id, title, text, mark) {
    return { kind: 'card', id: id, title: title, rows: [], state: 'empty', text: text, mark: mark };
  }

  /* ---------------------------------------------------------------------- *
   * THE SIX SCREENS. At most four builders each — the cap is this table.
   *
   * DRIVER AND CONDUCTOR ARE NOT HERE AND IT IS NOT AN OMISSION. They land on
   * Me (§4). Today is not drawn, not linked and not in any nav, because for
   * them it would be a shell and a shell is the dead end that cost a month of
   * mechanics' time ([E] 8db78e7). `Caps.holds` already refuses them the screen
   * — Today is open `withCapability` and both hold none — so this table is the
   * second statement of the same fact, not the first.
   * -------------------------------------------------------------------- */
  var BLOCKS = {
    owner: [kpiOwner, needsYou, thisWeek],
    supervisor: [standing, tonightOut, waitingOther, needsYou],
    mechanic: [yourJobs, yourScore],
    store: [kpiStore, partsAsked, orderSoon, jobsWaiting],
    crewmanager: [kpiCrew, emptySeats, notesToApprove],
    office: [kpiOffice, needsTalk, reviewsSort]
  };

  /* The unsent writes, as a set of `store:id`. `Sync.info().pending` is a
   * count, and a count cannot say WHICH row is still in the outbox, so a row
   * only carries "Not sent yet" when the key list is there to say so. Never
   * "Failed", and never removed: it is in the record (§2.4). */
  function pendingSet(info) {
    var keys = info && (list(info.pendingKeys) || list(info.outbox));
    if (!keys) return null;
    var out = {}, i;
    for (i = 0; i < keys.length; i++) out[String(keys[i])] = true;
    return out;
  }

  /* One signature over every store this screen reads, so the cost memo above
   * and any caller that wants to know whether a redraw is needed read the same
   * answer. §2.7 rule 4: each store is read once per content signature, and a
   * redraw with no new records re-reads nothing. */
  var SIG_STORES = ['jobcards', 'buses', 'parts', 'purchases', 'gatechecks', 'nightlist',
                    'drivers', 'users', 'coachai', 'digest', 'rbreviews', 'rbalias',
                    'fuel', 'def', 'ledger', 'trips', 'incidents', 'components', 'meta'];

  function sigOf() {
    var C = cache();
    if (!C || typeof C.sigOf !== 'function') return '';
    try { return C.sigOf.apply(null, SIG_STORES); } catch (e) { return ''; }
  }

  /* `Today.model(role, rows)` — the whole screen as data, before any markup.
   *
   * `rows` is the store bag plus the four things a pure function cannot read
   * for itself: `me`, `now`, `density` and the sync facts. `render` fills it
   * from the frame's model; a node suite fills it by hand, which is the only
   * reason the rules above are checkable at all. */
  function model(role, rows) {
    rows = rows || {};
    var q = {
      role: role || null,
      me: rows.me || null,
      now: isNum(rows.now) ? rows.now : nowMs(),
      density: rows.density === 'desk' ? 'desk' : 'yard',
      stale: rows.stale === true,
      offline: rows.offline === true,
      filling: rows.filling === true,
      nosession: rows.nosession === true,
      syncAt: isNum(rows.syncAt) ? rows.syncAt : null,
      pendingKeys: rows.pendingKeys || null,
      sig: rows.sig == null ? sigOf() : String(rows.sig),
      rows: rows
    };
    q.cap = ROW_CAP[q.density];
    /* No session: the figures are this phone's last copy and will not move until
     * it connects, so no tile may say "Updated just now" -- that age stops being
     * true a minute later and nothing would redraw it (review gap 1). Each figure
     * says it may be out of date instead, and the freshness line says why. */
    if (q.nosession) { q.stale = true; q.syncAt = null; }

    var builders = BLOCKS[q.role] || [];
    var blocks = [], i, b;
    for (i = 0; i < builders.length; i++) {
      b = builders[i](q);
      if (b) blocks.push(b);
    }
    /* WHILE THE COPY IS STILL ARRIVING, EVERY BLOCK IS LOADING, and nothing else.
     *
     * Audit A5. Mid-download the owner's home said "Owed to suppliers ₹0" and
     * "Nothing needs you right now", then "Repair cost ₹15,450 ▲ 72%" and "Buses
     * on road 98 of 100", and a second later "66 of 100" -- figures worked out
     * from half a copy and drawn as facts, with "may be out of date" in small
     * type under them. An empty store that has not finished arriving is not an
     * empty yard. So until the copy is in (`filling`, from Boot.replica(): no
     * pull has come back yet, or the cursor is behind the server), a tile draws
     * a loading bar and a card draws its skeleton: no zero, no "nothing to do",
     * no figure. The builders still run, so the shape of the screen -- which
     * cards, in which order -- is the one that will fill in. */
    if (q.filling) {
      for (i = 0; i < blocks.length; i++) blocks[i] = asLoading(blocks[i], q);
    }
    /* The cap, enforced and not merely documented. `BLOCKS` holds at most four
     * per role so this cannot fire today; it fires the day somebody adds a
     * fifth, which is the day it matters, and it says so out loud rather than
     * quietly dropping a block somebody meant to add. */
    if (blocks.length > BLOCK_CAP) {
      warn('more than ' + BLOCK_CAP + ' blocks for role ' + q.role + ': this screen is a doorway (§2.1)');
      blocks.length = BLOCK_CAP;
    }
    return { role: q.role, density: q.density, stale: q.stale, offline: q.offline, filling: q.filling,
             nosession: q.nosession,
             now: q.now, syncAt: q.syncAt, cap: q.cap, blocks: blocks };
  }

  // A block as it is drawn while the copy is still arriving: the same block,
  // its title and its marks, and no value in it.
  function asLoading(b, q) {
    if (!b) return b;
    if (b.kind === 'kpi') {
      var tiles = [], i;
      for (i = 0; i < (b.tiles || []).length; i++) {
        tiles.push({ label: b.tiles[i].label, mark: b.tiles[i].mark, loading: true, hero: b.tiles[i].hero === true });
      }
      return { kind: 'kpi', id: b.id, tiles: tiles };
    }
    return loading(b.id, b.title, q);
  }

  var said = {};
  function warn(line) {
    if (has(said, line)) return false;
    said[line] = true;
    if (typeof console !== 'undefined' && console.warn) console.warn('[v2] today: ' + line);
    return true;
  }

  /* ---------------------------------------------------------------------- *
   * THE MARKUP. ONE STRING, and the frame does the single insert.
   *
   * No element here is built with createElement and nothing appends per row:
   * per-row appendChild is the shape that cost 277 ms a page (foundation §2.3
   * rule 1). Nothing measures a row either — no offsetHeight, no
   * getBoundingClientRect, no getComputedStyle anywhere in this file.
   * -------------------------------------------------------------------- */
  function render(m) {
    m = m || {};
    var mo = model(m.role, bagOf(m));
    if (!mo.blocks.length) {
      /* Unreachable: `Caps.holds` refuses Today to a role holding no
       * capability, and the six roles above each have at least two blocks
       * behind a capability they hold. If it ever happens, the nav and the
       * declaration disagree, which is LIVE-ISSUES 6 — hence the dev line
       * naming the role rather than a blank card with a heading over it. */
      warn('no block for role ' + mo.role + ': the nav and the declaration disagree');
      return '';
    }
    var out = freshLine(mo), i;
    for (i = 0; i < mo.blocks.length; i++) out += blockHtml(mo, mo.blocks[i]);
    return out;
  }

  // The frame's model, plus the three things it does not carry. `now`, `sync`
  // and the pending keys may be passed in (a test does), and are read from the
  // live app when they are not — which is what every other v2 module does with
  // its neighbours, and it keeps `render` assertable with no clock in it.
  function bagOf(m) {
    var c = m.cache || {};
    var info = m.sync || liveSync();
    return {
      me: m.user || null,
      now: isNum(m.now) ? m.now : nowMs(),
      density: m.density,
      stale: m.stale === true,
      offline: m.offline === true,
      filling: !!(m.replica && m.replica.filling === true),
      nosession: m.nosession === true || !!(info && info.nosession),
      syncAt: info && isNum(info.lastSyncAt) ? info.lastSyncAt : null,
      pendingKeys: pendingSet(info),
      sig: m.sig,
      jobcards: list(c.jobcards), buses: list(c.buses), parts: list(c.parts),
      purchases: list(c.purchases), gatechecks: list(c.gatechecks),
      nightlist: list(c.nightlist), drivers: list(c.drivers), users: list(c.users),
      coachai: list(c.coachai), digest: list(c.digest), rbreviews: list(c.rbreviews),
      rbalias: list(c.rbalias),
      fuel: list(c.fuel), def: list(c.def), ledger: list(c.ledger), trips: list(c.trips),
      incidents: list(c.incidents), components: list(c.components),
      garage: garageFrom(c),
      // The whole cache and what could not be read, for the one count that is another screen's (Attention's) index.
      cache: c, unread: Array.isArray(m.unread) ? m.unread : [],
      // The server's crew answer (round 6b), for a login that reads crew performance: handed in by a check, else what
      // the page holds.
      crewRv: crewRvOf(m)
    };
  }

  /* `ensure()` asks the SERVER, never IndexedDB, and only when nothing is held, what is held is a minute old, or a
   * connection is back (v2/crewrv.js; one question at a time). So it is asked from the draw -- which the frame repeats
   * on every background redraw, while `mount()` runs once per visit -- and `load()` stays the screen's only read. */
  function crewRvOf(m) {
    if (m.crewRv !== undefined) return m.crewRv;
    var C = root.CrewRv;
    if (!m.role || !drawsCrew(m.role) || !C || typeof C.ensure !== 'function') return null;
    try { return C.ensure(); } catch (e) { return null; }
  }

  /* Only a home that draws the answer asks for it: the office's ("Needs a talk" and its figures). The owner, the
   * supervisor and the crew manager read crew performance too, but their homes draw none of it, and the answer is a
   * megabyte at the garage's scale (4,012 reviews: 1.27 MB, measured), so their Today does not fetch it. */
  function drawsCrew(role) {
    if (!can(role, 'crewPerf')) return false;
    var bs = BLOCKS[role] || [], i;
    for (i = 0; i < bs.length; i++) if (bs[i] === needsTalk || bs[i] === kpiOffice) return true;
    return false;
  }

  // The garage's settings (its labour rate), found the one way Money and Buses find them too (round 6, item 3).
  function garageFrom(c) {
    var C = cost();
    return C && typeof C.garageOf === 'function' ? C.garageOf(c) : null;
  }

  // Under a figure that is not complete: "Not complete" and what was left out, a line each (round 6, item 3).
  function noteHtml(n) {
    if (!n) return '';
    var out = '<div class="kpi-n"><span class="kpi-nh">' + esc(n.head) + '</span>', i;
    for (i = 0; i < n.lines.length; i++) out += '<span>' + esc(n.lines[i]) + '</span>';
    return out + '</div>';
  }

  function liveSync() {
    var S = sync();
    if (!S || typeof S.info !== 'function') return null;
    try { return S.info(); } catch (e) { return null; }
  }

  /* THE SCREEN STATES ITS FRESHNESS ONCE, HERE. This is the one place on Today
   * that says how old what you are looking at is, and it is why no figure
   * inside a row carries `at`: `at` adds `.figure-note` as a block element,
   * triples the row height and runs the age words once per row. One line, one
   * age call; four tiles carry `at` and no row does. */
  function freshLine(mo) {
    if (mo.nosession) {
      return '<p class="today-fresh today-fresh-off" data-nosession>' + draw('warn', 16) + ' '
        + esc(say('freshNoSession')) + '</p>';
    }
    if (mo.offline) {
      var t = hhmm(mo.syncAt);
      return '<p class="today-fresh today-fresh-off">' + draw('offline', 16) + ' '
        + esc(t === null ? say('mayBeOld') : fill('freshOffline', t)) + '</p>';
    }
    // "Updated just now" over a copy that is still arriving is the A5 lie in
    // one line: it says loading, until there is something to be up to date.
    if (mo.filling) {
      return '<p class="today-fresh">' + draw('clock', 16) + ' ' + esc(say('loading')) + '</p>';
    }
    var age = agoFrom(mo.now, mo.syncAt);
    var text = age === null ? say('timeUnknown') : say('updatedAgo').replace('{0}', age);
    return '<p class="today-fresh">' + draw('clock', 16) + ' ' + esc(text) + '</p>';
  }

  function blockHtml(mo, b) {
    return b.kind === 'kpi' ? kpiHtml(mo, b) : cardHtml(mo, b);
  }

  /* A figure tile. `figure()` inside `.kpi-v` looks like a collision and is
   * not: `.kpi-v` sets --t2 and weight 650, and `.figure-u`/`.figure-note`
   * re-declare --t6 and weight 400 in components.css, so the unit and the age
   * do not inherit the headline size (§2.2).
   *
   * A TILE IS NOT A CONTROL. No href, no data-act, no press, not focusable.
   * Four tiles that each navigate is four cards to four lists, which is the
   * thing Today must not be. */
  function kpiHtml(mo, b) {
    var out = '<div class="kpirow' + (b.tiles.length === 1 ? ' one' : '') + (b.tiles[0].hero ? ' kpirow-hero' : '') + '">', i, t;
    for (i = 0; i < b.tiles.length; i++) {
      t = b.tiles[i];
      if (t.hero) { out += heroHtml(mo, t); continue; }
      out += '<div class="kpi"><span class="kpi-ic">' + draw(t.mark, 20) + '</span>'
        + '<div class="kpi-b ' + fitClass(t, false) + '"><div class="kpi-l">' + esc(t.label) + '</div>'
        + '<div class="kpi-v">' + (t.loading ? tileLoading()
          : fig(mo, t.value, { format: t.format, unit: t.unit, at: t.at, aggregate: true }) + chipHtml(t.chip))
        + '</div>' + (t.loading ? '' : noteHtml(t.note)) + '</div></div>';
    }
    return out + '</div>';
  }

  /* HOW WIDE THE FIGURE IS, from the words and not from the page. A long rupee figure ("20,56,450", or a crore, in
   * either language: the digits are the same) must never overflow or break across two lines inside a tile 126px wide
   * on a 360px phone, and nothing here may measure a row. So the number of characters picks one of three sizes, and
   * the stylesheet gives each its font size. Unknown (a dash) and loading keep the base size. */
  function fitClass(t, hero) {
    var text = '';
    if (t.loading) return '';
    if (typeof t.value === 'string') text = t.value;
    else if (isNum(t.value) && t.format === rupees) text = rupees(t.value) || '';
    else if (isNum(t.value) && t.format === count) text = count(t.value) || '';
    else if (isNum(t.value)) text = String(t.value);
    var n = text.length, small = hero ? 10 : 8, smaller = hero ? 12 : 11;
    return n >= smaller ? 'kpi-f3' : n >= small ? 'kpi-f2' : '';
  }

  /* The owner's lead figure: one wide card, the label, the big figure, the comparison in words, and the two windows
   * as two bars. Still not a control (no href, no act): it names a number and the Money tab is one tap away. */
  function heroHtml(mo, t) {
    var out = '<div class="kpi kpi-hero"><div class="kpi-b ' + fitClass(t, true) + '">'
      + '<div class="kpi-l">' + esc(t.label) + '</div>'
      + '<div class="kpi-v">' + (t.loading ? tileLoading()
        : fig(mo, t.value, { format: t.format, unit: t.unit, at: t.at, aggregate: true }) + chipHtml(t.chip))
      + '</div>' + (t.loading ? '' : noteHtml(t.note)) + '</div>';
    if (!t.loading && (t.chip || t.chart)) {
      out += '<div class="kpi-foot">' + cmpHtml(t.chip) + chartHtml(t.chart) + '</div>';
    }
    return out + '</div>';
  }

  function cmpHtml(chip) {
    if (!chip) return '<div class="kpi-cmp"></div>';
    var id = chip.pct === 0 ? 'kpiSame' : (chip.dir === 'ok' ? 'kpiLess' : 'kpiMore');
    return '<div class="kpi-cmp ' + (chip.pct === 0 ? '' : chip.dir) + '">'
      + esc(fill(id, String(Math.abs(chip.pct)))) + '</div>';
  }

  // Two bars, the window before and the last one, to one scale: the same two totals the chip's percentage is made of.
  function chartHtml(c) {
    if (!c) return '';
    var top = Math.max(c.prev, c.cur), H = 48, h1, h2;
    h1 = Math.max(4, Math.round(c.prev / top * H));
    h2 = Math.max(4, Math.round(c.cur / top * H));
    return '<svg class="kpi-chart" width="56" height="' + H + '" viewBox="0 0 56 ' + H + '" role="img" aria-label="'
      + esc(say('kpiChart')) + '"><rect class="kpi-bar-prev" x="2" y="' + (H - h1) + '" width="22" height="' + h1
      + '" rx="5"></rect><rect class="kpi-bar-cur" x="32" y="' + (H - h2) + '" width="22" height="' + h2
      + '" rx="5"></rect></svg>';
  }

  // Direction in colour AND in a word: the same arrow means the opposite thing
  // one tile along, so neither the colour nor the arrow carries it alone.
  function chipHtml(chip) {
    if (!chip) return '';
    var word = chip.dir === 'ok' ? say('trendDown') : say('trendUp');
    return '<span class="schip ' + chip.dir + '">' + (chip.dir === 'ok' ? DOWN : UP) + ' '
      + esc(String(Math.abs(chip.pct)) + '%') + '<span class="sr-only"> ' + esc(word) + '</span></span>';
  }

  function cardHtml(mo, b) {
    var out = '<section class="card"><h3>' + esc(b.title) + '</h3>';
    if (b.state === 'loading') out += skel(b.n);
    else if (b.state === 'error') out += errState(b.text, b.retry === 'crewRv' ? retryCrew : retry);
    else if (b.state === 'offline') out += offState(b.text);
    else if (b.state === 'empty') out += emptyBox(b.text, b.mark, b.hint);
    else {
      if (b.lead) out += '<p class="today-lead">' + esc(b.lead) + '</p>';
      if (b.lines) out += linesHtml(b.lines);
      if (b.facts) out += factsHtml(mo, b.facts);
      out += rowsHtml(mo, b);
    }
    if (b.primary) {
      out += '<a class="btn btn-primary" href="#" data-nav="' + esc(b.primary.screen) + '">'
        + esc(b.primary.label) + '</a>';
    }
    /* "See all (n)" IS ABSENT AT A COUNT OF 0 OR 1. A button that goes
     * somewhere to show the same one row is a button that lies about there
     * being more, and the heading carries no count either (§2.4 "one item"). */
    /* It opens the screen ON THE LIST IT COUNTED (round 6, item 11): the same press a row makes, with the list's name
     * in its params, which the frame's bare data-nav could not carry. */
    if (b.seeAll && b.seeAll.n > 1) {
      out += '<a class="btn btn-quiet today-all" href="#" data-act="open" data-screen="' + esc(b.seeAll.screen) + '"'
        + paramAttr(b.seeAll.params) + '>' + esc(say('seeAll').replace('{0}', group(b.seeAll.n))) + '</a>';
    }
    if (b.foot) {
      out += '<button type="button" class="btn btn-quiet" data-act="' + esc(b.foot.act) + '">'
        + esc(b.foot.label) + '</button>';
    }
    return out + '</section>';
  }

  function linesHtml(lines) {
    var out = '', i;
    for (i = 0; i < lines.length; i++) out += '<p class="today-line">' + esc(lines[i]) + '</p>';
    return out;
  }

  // The mechanic's three facts. `.drow` and not `.v2row`: they are facts in a
  // panel, they do not press, and they are not in the tab order.
  function factsHtml(mo, facts) {
    var out = '', i, x;
    for (i = 0; i < facts.length; i++) {
      x = facts[i];
      out += '<div class="drow"><span class="drow-i">' + draw(x.mark, 16) + '</span>'
        + '<span class="drow-l">' + esc(x.label) + '</span>'
        + '<span class="drow-v">' + fig(mo, x.value, { format: x.format, aggregate: true })
        + '</span></div>';
    }
    return out;
  }

  function rowsHtml(mo, b) {
    var out = '', i;
    for (i = 0; i < b.rows.length; i++) out += rowHtml(mo, b, b.rows[i]);
    return out;
  }

  /* A row.
   *
   * `a.v2row` when it opens something and `div.v2row` when it does not, and
   * the second is not a disabled first: it has no href, no data-act, no
   * tabindex and no role, so it is not a control and it is not in the tab
   * order. The supervisor's waiting closes and the mechanic's facts are the two
   * places that happens (§2.5).
   *
   * The grid is `auto minmax(0,1fr) auto` from components.css, so a long bus
   * number truncates instead of shrinking the action, and the WHOLE row is the
   * target. */
  function rowHtml(mo, b, r) {
    var cls = 'v2row' + (b.why ? ' v2row-why' : '') + (r.tone ? ' ' + r.tone : '') + (r.cls ? ' ' + r.cls : '');
    // A crew member's face where the device holds one (round 6b, item 4: the old app's crewFace), else the mark.
    var lead = '<span class="lead' + (r.markTone ? ' tone-' + r.markTone : '') + '">'
      + (r.face ? r.face : draw(r.mark, 20)) + '</span>';
    /* A row that marks its second line `joinSub` keeps it at a desk, on the one line, after the title: "Needs a
     * talk" says how many reviews a figure stands on (round 6b), and a desk row is still one line and 32px. */
    var title = mo.density === 'desk' && r.joinSub && r.sub ? r.t + ' \u00b7 ' + r.sub : r.t;
    var txt = '<div class="txt"><div class="t">' + esc(title) + '</div>'
      // The second line is NOT DRAWN at desk density -- a desk row is one line
      // and 32px (foundation §2.1), and Hindi is the reason it is dropped
      // rather than clamped.
      + (mo.density === 'desk' || !r.sub ? '' : '<div class="sub">' + esc(r.sub) + '</div>')
      + '</div>';
    var act = '<div class="act">' + actHtml(mo, r.act) + '</div>';
    if (!r.press) return '<div class="' + cls + '">' + lead + txt + act + '</div>';
    /* The whole params map, not only an id: Attention's rows point at a bus and
     * a check (`{busId, checkId}`) and a row that dropped half of that would
     * open the right screen on the wrong thing. */
    return '<a class="' + cls + '" href="#" data-act="open" data-screen="' + esc(r.screen)
      + '"' + paramAttr(r.params) + '>' + lead + txt + act + '</a>';
  }

  function paramAttr(p) {
    if (!p || typeof p !== 'object') return '';
    var keys = Object.keys(p);
    if (!keys.length) return '';
    var out = '', i;
    for (i = 0; i < keys.length; i++) {
      if (p[keys[i]] == null) continue;
      out += (out ? '&' : '') + encodeURIComponent(keys[i]) + '=' + encodeURIComponent(String(p[keys[i]]));
    }
    /* A query string rather than JSON: it needs no parser, it cannot throw, and
     * every value in it is a record id. `encodeURIComponent` plus `esc` is two
     * escapes for one attribute and both are needed — one for the URL grammar
     * and one for the HTML one. */
    return out ? ' data-params="' + esc(out) + '"' : '';
  }

  function readParams(el) {
    var raw = el.getAttribute('data-params');
    if (!raw) return null;
    var out = {}, parts = String(raw).split('&'), i, kv, n = 0;
    for (i = 0; i < parts.length; i++) {
      kv = parts[i].split('=');
      if (kv.length !== 2 || !kv[0]) continue;
      try { out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1]); n++; } catch (e) { continue; }
    }
    return n ? out : null;
  }

  function actHtml(mo, a) {
    if (!a) return '';
    if (a.html) return a.html;
    if (a.badge) return '<span class="badge badge-' + a.badge + '">' + esc(a.label) + '</span>';
    if (has(a, 'figure')) return fig(mo, a.figure, { unit: a.unit, format: a.format });
    return '';
  }

  /* `figure()`, with §1.8's rule applied in the one place it can be.
   *
   * An AGGREGATE drawn while this device is still filling its first copy is
   * marked `stale`, so it carries "may be out of date" in words beside it: a
   * partial total drawn as final is [E] 2170703 and it is the figure, not the
   * screen, that is wrong. A ROW's figure is one record's own value and not an
   * aggregate, and it is NOT marked — `stale` adds `.figure-note`, and a
   * `.figure-note` inside a `.v2row` adds a block element, triples the row
   * height and runs the age words per row, which is the rule this whole screen
   * is arranged around. */
  function fig(mo, v, o) {
    o = o || {};
    if (typeof root.figure !== 'function') return '';
    var opts = { unit: o.unit, format: o.format };
    if (o.aggregate) {
      opts.at = o.at;
      if (mo.stale) opts.stale = true;
    }
    return root.figure(v, opts);
  }

  function skel(n) { return typeof root.skeleton === 'function' ? root.skeleton(n) : ''; }
  /* One bar where a figure will be. `.skeleton` carries role="status" and the
   * word, so the tile says it is loading in words as well as in shape. */
  function tileLoading() {
    return '<span class="skeleton kpi-skel" role="status" aria-busy="true">'
      + '<span class="skeleton-label">' + esc(say('loading')) + '</span>'
      + '<span class="skeleton-bar skeleton-bar-short" aria-hidden="true"></span></span>';
  }
  function emptyBox(text, mark, hint) {
    return typeof root.emptyState === 'function'
      ? root.emptyState(text, { icon: mark || 'doc', hint: hint }) : '';
  }
  /* The retry is ONE hoisted function and not a fresh closure per render:
   * `ui/states.js` keys its handlers by function identity and caps the list at
   * 200, so an inline arrow on a screen that redraws every few seconds would
   * add an entry a tick — the leak that cap exists to bound rather than a use
   * of it. */
  /* THE SAME DEFECT AS MONEY'S FIVE RETRY BUTTONS, found by the gate check
   * written for those and not by the review that measured them.
   *
   * This called `Router.go(ID)` — a route to the screen the person is already
   * on, which `Shell.go` treats as a no-op (§1.11) and which `Router.go`
   * answers by re-notifying with no params. Either way the screen was redrawn
   * from the same in-memory cache, so a block that said "could not read this"
   * said it again, identically, and the only affordance under it did nothing.
   * REV-FLOW F5 named `money.js:862`; this is the same line on the screen four
   * of the eight roles land on.
   *
   * `load()` keeps the route alone and re-reads, and redraws itself when the
   * read lands. */
  function retry() { load(); }
  function errState(text, again) {
    return typeof root.errorState === 'function' ? root.errorState(text, again || retry) : '';
  }

  /* The crew answer's Retry asks the SERVER again (round 6b, item 3): the answer is not in IndexedDB, so re-reading
   * the stores, which is what `retry` does, would draw the same error over the same nothing. The screen is drawn
   * again at once so the block shows its skeleton while the question is out, and again when the answer lands
   * (v2/crewrv.js redraws the screen on the page). */
  function retryCrew() {
    var C = root.CrewRv;
    if (C && typeof C.get === 'function') C.get(true);
    reread();
  }

  // "Needs a connection" and nothing else (round 6b): a block whose answer only the server has, with no network.
  function offState(text) {
    return '<div class="state state-offline" role="status">' + draw('offline', 32)
      + '<p class="state-text">' + esc(text) + '</p></div>';
  }

  /* ---------------------------------------------------------------------- *
   * MOUNT — ONE delegated listener, and the first line of it is the one a
   * shipped regression was missing.
   *
   * `ev.target.closest('input, select, textarea, label, .num')` returns early
   * BEFORE anything reads `[data-act]`, so a tap inside a field never routes.
   * The regression it is written against: tapping a count field navigated away
   * instead of letting the storekeeper type, and the fix is this line in the
   * one listener rather than a stopPropagation on each field
   * (predeploy-gate.sh's stock-count block, foundation §3.7's rule 2).
   *
   * Today draws no field today, which is exactly why the line is written now:
   * the next person to add one will not know it is missing, and a listener that
   * is right only because the screen happens to be read-only is a listener that
   * breaks the day it stops being.
   *
   * `[data-nav]` is NOT read here. The frame already owns it (`v2/shell.js`'s
   * one document listener), and two handlers for one attribute is two places to
   * change it. This one handles `[data-act]`, which is the things only this
   * screen knows how to do.
   * -------------------------------------------------------------------- */
  var mounted = false;

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    // THE LINE. Before [data-act], before anything.
    if (t.closest('input, select, textarea, label, .num')) return;
    var el = t.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'open') {
      if (ev.preventDefault) ev.preventDefault();
      var screen = el.getAttribute('data-screen');
      var r = router();
      if (screen && r && typeof r.go === 'function') r.go(screen, readParams(el));
      return;
    }
    if (act === 'digest') { if (ev.preventDefault) ev.preventDefault(); openDigest(); return; }
    if (act === 'howcounted') { if (ev.preventDefault) ev.preventDefault(); openHowCounted(); }
  }

  /* THE READ, and the only place this screen asks IndexedDB for anything.
   *
   * `SIG_STORES` is reused and not retyped: its own comment calls it "one
   * signature over every store this screen reads", so it is already the answer
   * to "what should be loaded" and a second copy would be a second copy to
   * forget. Eight of its eighteen names are in no other load list in v2 —
   * `trips`, `coachai`, `digest`, `rbalias`, `nightlist`, `ledger`,
   * `purchases`, `def` — and that is REV-FLOW F3 on the screen four of the
   * eight roles land on. Measured at 6.40am as the owner:
   *
   *     Repair cost, 30 days  — No data   (needs ledger, trips, def)
   *     Owed to suppliers     — No data   (needs purchases)
   *     Buses on road  20 of 24           ✓
   *     In shop        4                  ✓
   *
   * Two of his four numbers, on the one screen he opens before anything else.
   * The supervisor's "Going out tonight" was a permanent skeleton unless he had
   * first tapped Attention, which loads `nightlist` for its own seat row.
   *
   * From `mount()` and nowhere else: `Cache.reads()` must not move between two
   * draws of the same data, which is the rule `computeInsights()` broke at
   * 386 ms a render. The `.then` is what fills the blocks without waiting for
   * `boot.js`'s next four-second tick, and `loadLatch` keeps a mount that lands
   * mid-read from stacking a second one over the first.
   *
   * NOT `loading`. This latch is declared in the same scope as the skeleton
   * builder `function loading(id, title, q)` above, so a `var loading` here is
   * the SAME binding: the function hoists, then this line assigns `false` over
   * it at load, and every `return loading(...)` in the builders above throws
   * `TypeError: loading is not a function`. That is not an edge case -- it is
   * the cold start, signed in with no store read yet, which is the only state
   * the skeleton exists for. Five of the six roles could not draw Today at all,
   * on any device in any timezone. Pinned by "every role draws a skeleton
   * before any store has been read" in test_v2_today.js. */
  var loadLatch = false;

  function load() {
    var c = cache();
    if (loadLatch || !c || typeof c.load !== 'function') return null;
    loadLatch = true;
    /* And Attention's stores, for the role that sees its list: "What needs you" counts Attention's own index (round 6,
     * item 11), which needs every store Attention reads. */
    var A = attention(), u = root && root.S && root.S.user, extra = [];
    // Only for a login that sees "What needs you": another login's screens read their own stores, as they should.
    try { if (A && typeof A.stores === 'function' && u && can(u.role, 'viewAttention')) extra = A.stores({ id: u.id, role: u.role }) || []; } catch (e) { extra = []; }
    return c.load(SIG_STORES.concat(extra)).then(function () { loadLatch = false; if (c.landed) c.landed(reread); else reread(); },
                                                 function () { loadLatch = false; });
  }

  // Only while Today is still the screen on the page: a read that settles after
  // the person has walked to another tab must not mount this one over theirs.
  function reread() {
    var R = router();
    var c = R && R.current ? R.current() : null;
    if (!c || c.id !== ID) return;
    var sh = root.Shell;
    if (sh && typeof sh.mount === 'function') sh.mount(ID, c.params || null);
  }

  function mount() {
    /* The read is the first statement, above the listener guard. See `duty.js`'s
     * mount: it runs on each entry either way because `unmount()` clears the
     * guard, and the position is what keeps it from depending on that. */
    load();
    var d = doc();
    if (mounted || !d || typeof d.addEventListener !== 'function') return false;
    mounted = true;
    d.addEventListener('click', onClick);
    return true;
  }

  /* The other half of `mount()`, and INTEGRATION-NOTES 17's step 2. `Shell.mount`
   * calls it when it mounts a different screen, so what `mount()` added comes
   * off exactly when this screen stops being the one on the page.
   *
   * It removes the SAME function references `mount()` registered — every handler
   * here is a named module-level function for that reason: `removeEventListener`
   * matches on identity, and a fresh closure per mount would remove nothing
   * while looking exactly like this. The flag goes back with them, or the screen
   * would never re-arm. */
  function unmount() {
    var d = doc();
    if (mounted && d && typeof d.removeEventListener === 'function') {
      d.removeEventListener('click', onClick);
    }
    mounted = false;
    return true;
  }

  function sheet(title, html) {
    var v = V();
    if (!v || typeof v.openSheet !== 'function') return false;
    v.openSheet(title, html);
    return true;
  }

  // The whole digest, in the sheet the "Read it all" row opens. Built from the
  // record, so a week with no sections is a short sheet and not an empty one.
  function openDigest() {
    var m = { role: null, cache: cacheOf(), user: userOf(), density: 'yard' };
    var rows = bagOf(m), best = null, i, r;
    var all = rows.digest || [];
    for (i = 0; i < all.length; i++) {
      r = all[i];
      if (!live(r) || !r.week) continue;
      if (!best || String(r.week) > String(best.week)) best = r;
    }
    if (!best) return false;
    var out = best.headline ? '<p class="today-lead">' + esc(String(best.headline)) + '</p>' : '';
    var secs = list(best.sections) || [], k, n;
    for (k = 0; k < secs.length; k++) {
      out += '<h3>' + esc(String(secs[k].title || '')) + '</h3>';
      var ls = list(secs[k].lines) || [];
      for (n = 0; n < ls.length; n++) out += '<p class="today-line">' + esc(String(ls[n])) + '</p>';
    }
    return sheet(say('cardThisWeek'), out);
  }

  // The three definitions, in words. Not a formula: the mechanic is being told
  // what is counted, not shown the arithmetic of a score he cannot check.
  function openHowCounted() {
    return sheet(say('howCounted'),
      '<p class="today-line">' + esc(say('howCountedOpen')) + '</p>'
      + '<p class="today-line">' + esc(say('howCountedRework')) + '</p>'
      + '<p class="today-line">' + esc(say('howCountedBay')) + '</p>');
  }

  /* `S` is a top-level const in a classic script, so it is resolved the two
   * ways every other v2 module resolves its neighbours — the bare name first,
   * the window second — rather than assumed to be a window property. */
  function appState() {
    return (typeof S !== 'undefined' && S) || (root && root.S) || null;
  }
  function cacheOf() { var a = appState(); return (a && a.cache) || {}; }
  function userOf() { var a = appState(); return (a && a.user) || null; }

  /* ---------------------------------------------------------------------- */
  var api = {
    render: render,
    model: model,
    mount: mount,
    unmount: unmount,
    /* The stores this screen declares it reads, for the suite that asks whether
     * everything it draws was actually asked for. Handed over rather than
     * retyped in the test, so a nineteenth store added to `SIG_STORES` and not
     * to the load is caught by the check rather than by a reviewer. Nothing in
     * the app reads it. */
    _stores: function () { return SIG_STORES.slice(); },
    // Test seams only, the shape of Router._reset and Shell._reset: a node
    // suite cannot reload a classic script per case.
    _reset: function () {
      mounted = false;
      loadLatch = false;
      _costMemo = {};
      Object.keys(said).forEach(function (k) { delete said[k]; });
    },
    _labels: LABELS,
    _blocks: BLOCKS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Today = api;
    // Registers itself at load and draws nothing until Shell.mount asks, which
    // is what index.html's script order says every screen module does.
    var R = router();
    if (R && typeof R.register === 'function') R.register(ID, api);
  }
})(typeof window !== 'undefined' ? window : this);
