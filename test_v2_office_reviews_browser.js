/* Garage Saathi v2 -- round 6b, "the office login, and each person's reviews", in a REAL Chrome against the REAL server
 * (evidence/round6b-check/ORDER.md), on round 6's records shaped like the garage's own plus the review records round 6b
 * added to them (v2_real_records.js, R.rv*): reviews traced through a gate check and the duty log, through redBus's
 * assignment and a confirmed name, through an ITS match, and 233 traced to nobody.
 * Run: node test_v2_office_reviews_browser.js     Exits non-zero on any failure.
 *
 * THE SENTENCE IT CHECKS (the order's, word for word): "As office, on a device never used before: the home lists who
 * needs a talk, by name, with a figure. A person's page shows their reviews with the passenger's words. Each row of
 * Reviews names the bus and the crew. A note written about a talk shows at once and after a reload. As owner: the same
 * figures for the same person. And the office's device holds nothing the office may not hold."
 *
 *    1. Office, a device never used before: Today's "Needs a talk" lists the people the server's answer marks, by name,
 *       lowest figure first, each with its figure and how many reviews it stands on; the four tiles are the answer's.
 *    2. Office: the person's page (pressed from that row): "Their reviews" with the passenger's words in full, the bus,
 *       how each was traced and the day of the journey; the score's reviews part from the same answer; the face from
 *       the record; the conversation log's note in full.
 *    3. Office: each row of Reviews names the day, the bus, the crew and the first words; every review is reached by
 *       scrolling the list with the mouse wheel; the search finds by bus, by name and by a word.
 *    4. Office: "See them in Reviews" from the person's page: the same count as Today and the person's page.
 *    5. Office: an opened review names the bus by its number; "Write what was said" asks which of the two people,
 *       saves, shows under the review and on the person's page at once, and both after a reload.
 *    6. Office: the device holds no PNR, ticket number, seat, fare or amount; the journey's date and time exactly as the
 *       server holds them, as the live server sends them; and no copy of the server's crew answer (IndexedDB, Local and
 *       Session Storage, the service worker's cache).
 *    7. Owner, a device never used before: the same figures for the same person, on the person's page and in Reviews,
 *       and the same journey days as the office.
 *   CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md) for 1, 2, 3, 6 and 7: they held
 *   round 6b's office with no journey date (a server setting, off). The office is sent what the live server sends it,
 *   and the answer gives it the day as it gives the other three.
 *    8. Crew manager, a device never used before: the same figures again.
 *    9. Owner: "Look up in ITS" on two reviews traced to nobody: the one ITS knows names the crew member, on the review
 *       and on its row; the one it does not says "ITS had nothing for this booking." (ITS faked at the server's edge.)
 *   10. Owner: "Ask Claude to read this" still works: the reading is asked (Claude faked at the server's edge) and the
 *       review shows it.
 *   11. Office, no connection: Today says "Needs a connection" and draws no zero; the connection back, the list comes.
 *   12. Office, the server failing: Today's error, and its Retry asks the server again.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses, wheel turns, keys); the page is only READ from script. The server's database
 * is read read-only to see what reached it.
 *
 * ITS AND CLAUDE ARE FAKED AT THE SERVER'S EDGE, as test_its_lookup.py and test_review_ai.py fake them: inside the test
 * server's own process, its ITS client (its_lookup.Session, its_lookup.configured) and its Claude call
 * (review_ai_tick's `call`). Never the real ITS, never a paid call.
 *
 * RED ON THE COMMIT ROUND 6B STARTED FROM: git -C <worktree> archive 239db24 | tar -x -C <dir>, then from the worktree
 * V2RV6B_ROOT=<dir> V2RV6B_KEEPGOING=1 node test_v2_office_reviews_browser.js (this file, the kit and v2_real_records.js
 * come from the worktree; the server and the app from <dir>). Knobs: V2RV6B_PORT (8967 unless said: the old app's photo
 * addresses carry the port; never 8766, never 8800-8919), V2RV6B_ROOT, V2RV6B_ONLY, V2RV6B_KEEPGOING, CHROME_BIN,
 * PYTHON. No PIN is printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js). Every
 * heavy run goes through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2RV6B_PORT = process.env.V2RV6B_PORT || '8967';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const { R, DAY } = RR;

const D1 = R.rvCrew.driver, C1 = R.rvCrew.conductor, D2 = R.rvCrew.alias, D3 = R.rvCrew.its;
const NAME = R.rvNames;
const REG5 = R.rvRegs.b5, REG6 = R.rvRegs.b6;
// The rule the server writes once (crew_perf_answer, from the old app's RV_MIN_SAMPLE, rvCountsFor and overallFrom),
// worked out by hand from v2_real_records.js's D1_TRIPS: 12 traced reviews in 90 days; the AC review is the bus's
// (Claude's reading), so 11 count for the driver, average 2.0, score round((2.0 - 1) / 4 * 100) = 25 < 60. The
// conductor shares the trips (duty log): the driver's-phone review is the driver's alone, so 10 count, average 2.0.
const WANT = { d1: { n90: 12, counted: 11, avg: '2.0', score: 25 }, c1: { n90: 12, counted: 10, avg: '2.0', score: 25 } };
const LOOKUP_WORDS = 'Test: the driver shouted at a passenger';   // R.rvLookupPnr's review
const MISS_WORDS = 'Test: dirty blankets';                        // R.rvMissPnr's
const ASK_WORDS = 'Test: lovely trip';                            // the third untraced one: Claude reads it
const NOTE_WORDS = 'Test office note: talked about the rash overtaking, he agreed to slow down';
const LOG_TAIL = 'a check-in after two weeks.';                   // the end of R.rvNote's text, past one line

/* ---------- the records: round 6's, plus the two logins and the fakes ---------- */
const MORE = `
# ======== test_v2_office_reviews_browser.js: the two logins the demo set has nobody for ========
make_user("crew", "Test Crew Manager", "crewmanager")
make_user("office", "Test Office", "office")
`;
const MORE_AFTER = `
# ======== test_v2_office_reviews_browser.js, after the push: ITS and Claude faked at the server's edge ========
import functools, review_ai
import its_lookup as R6B_ITS
R6B_DIR = os.path.dirname(pinfile)
def r6b_log(what, x):
    with open(os.path.join(R6B_DIR, "r6b-" + what + ".log"), "a") as f:
        f.write(json.dumps(x) + "\\n")
class R6bFakeIts:
    """ITS's answer for a PNR, as its_lookup.trip_from gives it: the one booking it knows, driven by the crew member
    whose phone is 00000 00503 (R.rvCrew.its), and nothing for any other."""
    def __init__(self, opener=None):
        pass
    def lookup(self, pnr):
        r6b_log("its", pnr)
        if str(pnr) != "${R.rvLookupPnr}":
            return {}
        d = time.localtime(now / 1000 - 6 * 86400)
        return {"routeId": "rt-r-none", "timeId": "", "journeyDate": "%02d-%02d-%04d" % (d.tm_mday, d.tm_mon, d.tm_year),
                "startTime": "09:30 PM", "cityTime": "", "routeName": "Test City A-Test City B", "fromCity": "Test City A",
                "toCity": "Test City B", "ticketStatus": "Confirm", "driverPhone": "0000000503"}
R6B_ITS.Session = R6bFakeIts
R6B_ITS.configured = lambda: True
def r6b_claude(method, path, payload):
    """Claude's answer to a reading, as test_review_ai.py's FakeClaude gives it: the shouting is the driver's, the rest
    is nobody's (so no crew member's figure moves)."""
    r6b_log("claude", [method, path])
    if path != "/messages":
        raise AssertionError("the test's Claude answers one reading at a time: " + path)
    sent = json.loads(payload["messages"][0]["content"].split("\\n", 1)[1])
    items = []
    for r in sent:
        bad = "shouted" in (r.get("comment") or "")
        items.append({"i": r["i"], "faults": ["driver"] if bad else [], "topics": ["behaviour"] if bad else [],
                      "safety": False, "severity": 2 if bad else 0,
                      "en": "Test reading: " + ("the driver's manner" if bad else "nothing wrong"),
                      "hi": "टेस्ट: " + ("ड्राइवर का बर्ताव" if bad else "कुछ गलत नहीं")})
    return {"content": [{"type": "tool_use", "name": "record_reviews", "input": {"items": items}}]}
S.review_ai_tick = functools.partial(S.review_ai_tick, call=r6b_claude)
S.AI_REVIEW_BATCH_MIN = 100000                  # one direct reading, never a batch
review_ai.CHUNK = 1000                          # every review waiting for a reading, in that one call
# The server failing on request (check 12): while the file "r6b-fail" is in the run's folder, the crew answer is a 500.
# (Only where the server has the answer at all: on the commit round 6b started from there is none, and the checks
# say so by failing on what the screens draw, not by a server that will not start.)
_r6b_answer = getattr(S, "crew_perf_answer", None)
def r6b_answer(actor):
    if os.path.exists(os.path.join(R6B_DIR, "r6b-fail")):
        return 500, {"error": "test: the server failed on purpose"}
    return _r6b_answer(actor)
if _r6b_answer:
    S.crew_perf_answer = r6b_answer
`;
const FIXTURE = RR.FIXTURE + MORE;
const AFTER = RR.AFTER + MORE_AFTER;

const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2RV6B', tag: 'rv6b', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { check, device, signIn, go, sleep, assert, fail, sees, inSheet } = K;
const logOf = (what) => { try { return fs.readFileSync(path.join(K.DATA, 'r6b-' + what + '.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };

/* ---------- the logins, one device each, signed in on first use ---------- */
const D = {};
const LOGINS = { off: ['office', () => K.idOf('office')], own: ['owner', () => 'u-owner'], crew: ['crewmanager', () => K.idOf('crew')] };
async function dev(key) {
  if (D[key]) return D[key];
  const t = await device(key);
  await signIn(t, LOGINS[key][0], LOGINS[key][1]());
  D[key] = t;
  return t;
}

/* ---------- reading the page (read only) ---------- */
const pf = (fn, ...args) => '(' + fn.toString() + ')(' + args.map((a) => JSON.stringify(a)).join(', ') + ')';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Read `expr` until it gives the same answer four times running, 250 ms apart (null is "not drawn yet"). */
async function settle(t, expr, what, ms) {
  const end = Date.now() + (ms || 30000);
  let last = null, same = 0;
  for (;;) {
    let v;
    try { v = await t.eval(expr); } catch (e) { v = null; }
    const k = v == null ? null : JSON.stringify(v);
    if (k !== null && k === last) { if (++same >= 4) return v; } else { same = 0; last = k; }
    if (Date.now() > end) fail('[' + t.tag + '] ' + what + ' never settled; the last read was ' + (last || '(nothing drawn)'));
    await sleep(250);
  }
}

/* Whether the words are on screen inside the element, readable: present, and not cut off by any box between them and
 * the element (a row's line is cut with an ellipsis elsewhere, so words can be in the page and not seen). */
function phraseSeen(sel, phrase) {
  var el = document.querySelector(sel);
  if (!el) return { found: false, seen: false, why: 'no element' };
  var want = phrase.toLowerCase(), tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n;
  while ((n = tw.nextNode())) {
    var at = n.nodeValue.toLowerCase().indexOf(want);
    if (at < 0) continue;
    var rg = document.createRange();
    rg.setStart(n, at); rg.setEnd(n, at + phrase.length);
    var rs = Array.prototype.filter.call(rg.getClientRects(), function (r) { return r.width > 0; });
    if (!rs.length) return { found: true, seen: false, why: 'not drawn' };
    for (var p = n.parentElement; p; p = p.parentElement) {
      var cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || p === el) {
        var b = p.getBoundingClientRect();
        for (var i = 0; i < rs.length; i++) {
          if (rs[i].left < b.left - 0.5 || rs[i].right > b.right + 0.5 || rs[i].top < b.top - 0.5 || rs[i].bottom > b.bottom + 0.5) {
            return { found: true, seen: false, why: 'cut off by its ' + p.tagName.toLowerCase() + '.' + String(p.className || '').split(' ')[0] };
          }
        }
      }
      if (p === el) break;
    }
    return { found: true, seen: true, why: '' };
  }
  return { found: false, seen: false, why: 'not in it' };
}

// A card by its heading: the <section class="card"> or <div class="card"> whose h3 reads `title`.
function cardRead(title) {
  var cards = document.querySelectorAll('#app .card');
  for (var i = 0; i < cards.length; i++) {
    var h = cards[i].querySelector('h3');
    if (!h || h.textContent.trim() !== title) continue;
    var c = cards[i];
    var state = c.querySelector('.state') ? c.querySelector('.state').className : (c.querySelector('.skeleton') ? 'skeleton' : '');
    var rows = Array.prototype.map.call(c.querySelectorAll('.v2row'), function (r) {
      var img = r.querySelector('.lead img.face');
      return { t: (r.querySelector('.t') || {}).textContent || '', sub: (r.querySelector('.sub') || {}).textContent || '',
               act: ((r.querySelector('.act') || {}).textContent || '').trim(), params: r.getAttribute('data-params') || '',
               screen: r.getAttribute('data-screen') || '',
               face: img ? { src: img.getAttribute('src').slice(0, 30), loaded: img.complete && img.naturalWidth > 0, ref: img.getAttribute('referrerpolicy') } : null };
    });
    return { state: state, text: c.innerText, rows: rows };
  }
  return null;
}

// Today's figure tiles: label -> what the tile says.
function tilesRead() {
  var out = {};
  Array.prototype.forEach.call(document.querySelectorAll('#app .kpi'), function (k) {
    var l = k.querySelector('.kpi-l'), v = k.querySelector('.kpi-v'), n = k.querySelector('.kpi-n');
    if (l) out[l.textContent.trim()] = { v: v ? v.innerText.trim() : '', note: n ? n.innerText.trim() : '', loading: !!(v && v.querySelector('.skeleton')) };
  });
  return out;
}

// The person's page: header face, the score's reviews part, Their reviews, the log.
function personRead() {
  var d = document.querySelector('#app .pe-detail');
  if (!d) return null;
  var av = d.querySelector('.greet-av img.face');
  var part = null;
  Array.prototype.forEach.call(d.querySelectorAll('.drow'), function (r) {
    var l = (r.querySelector('.drow-l') || {}).textContent || '';
    if (/^Reviews · /.test(l)) part = { l: l, v: ((r.querySelector('.drow-v') || {}).innerText || '').trim() };
  });
  var their = null, log = null;
  Array.prototype.forEach.call(d.querySelectorAll('.card'), function (c) {
    var h = c.querySelector('h3');
    if (!h) return;
    if (h.textContent.trim() === 'Their reviews') {
      their = { text: c.innerText, label: ((c.querySelector('.pe-label') || {}).textContent || '').trim(),
                rows: Array.prototype.map.call(c.querySelectorAll('.v2row.pe-rv'), function (r) {
                  return { id: r.getAttribute('data-rv'), t: r.querySelector('.t').textContent, sub: r.querySelector('.sub').textContent,
                           act: r.querySelector('.act').innerText.trim() };
                }), all: !!c.querySelector('[data-act="peRvAll"]') };
    }
    if (h.textContent.trim() === 'Conversation log') {
      log = Array.prototype.map.call(c.querySelectorAll('.v2row.pe-note .sub'), function (s) { return s.textContent; });
    }
  });
  var stat = d.querySelector('.stat .v');
  return { name: ((d.querySelector('.greet-hi') || {}).textContent || '').trim(),
           face: av ? { loaded: av.complete && av.naturalWidth > 0, data: /^data:/.test(av.getAttribute('src')), ref: av.getAttribute('referrerpolicy') } : null,
           score: stat ? stat.innerText.trim() : '', part: part, their: their, log: log,
           parts: ((d.querySelector('.pe-parts') || {}).textContent || '').trim() };
}

// Reviews: the lines above the list and the rows drawn in the list's window, with which of them are in view.
function reviewsRead() {
  var list = document.querySelector('#app [data-rv-scroll]');
  if (!list) return null;
  var box = list.getBoundingClientRect();
  var rows = Array.prototype.map.call(list.querySelectorAll('button.rv-row[data-review]'), function (r) {
    var b = r.getBoundingClientRect();
    return { id: r.getAttribute('data-review'), t: r.querySelector('.t').textContent,
             inView: b.bottom > box.top + 4 && b.top < box.bottom - 4 };
  });
  var person = document.querySelector('#app .rv-person');
  var count = document.querySelector('#app .rv-count:not(.rv-person)');
  var notes = Array.prototype.map.call(document.querySelectorAll('#app .rv-note'), function (n) { return n.textContent.trim(); });
  return { rows: rows, scrollTop: list.scrollTop, person: person ? person.textContent.trim() : '',
           count: count ? count.textContent.trim() : '', notes: notes,
           filters: Array.prototype.map.call(document.querySelectorAll('#app [data-filter]'), function (f) { return f.getAttribute('data-filter'); }),
           fresh: ((document.querySelector('#app .rv-fresh') || {}).textContent || '').trim() };
}

// The opened review, in the desk panel or in a sheet.
function openRead() {
  var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet');
  if (!s) return null;
  var lines = Array.prototype.map.call(s.querySelectorAll(':scope > p.drow'), function (p) { return p.textContent.trim(); });
  return { lines: lines, text: s.innerText, said: ((s.querySelector('.rv-said') || {}).textContent || '').trim(),
           notes: Array.prototype.map.call(s.querySelectorAll('.rv-notes .rv-noted-t'), function (n) { return n.textContent; }),
           buttons: Array.prototype.map.call(s.querySelectorAll('[data-act]'), function (b) { return b.getAttribute('data-act') + '=' + b.textContent.trim(); }),
           reading: !!s.querySelector('.rv-read .rv-label'), readingText: ((s.querySelector('.rv-read') || {}).innerText || '').trim() };
}

/* The server's own answer to this login, asked by the page through the app's own call (a read: it changes nothing). */
const ANSWER = '(async function(){ var r = await Sync.crewReviews(); return r && r.ok ? r.body : r; })()';

/* A turn of the wheel over the middle of an element: a person scrolling that list. */
async function wheelOver(t, sel, dy) {
  const p = await t.eval('(function(){ var e = document.querySelector(' + JSON.stringify(sel) + '); if (!e) return null; var r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 200) }; })()');
  if (!p) fail('[' + t.tag + '] nothing to scroll: ' + sel);
  await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await t.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY: dy });
  await sleep(350);
}

// Today's "Needs a talk", once drawn from an answer: the rows, settled.
async function talkRows(t) {
  return settle(t, pf(function () {
    var c = (function (title) {
      var cards = document.querySelectorAll('#app .card');
      for (var i = 0; i < cards.length; i++) { var h = cards[i].querySelector('h3'); if (h && h.textContent.trim() === title) return cards[i]; }
      return null;
    })('Needs a talk');
    if (!c || c.querySelector('.skeleton') || !c.querySelectorAll('.v2row').length) return null;
    return true;
  }), 'the Needs a talk rows', 40000).then(() => t.eval(pf(cardRead, 'Needs a talk')));
}

async function openPerson(t, id, name) {
  await go(t, 'people');
  await t.waitFor('!!document.querySelector("#app .pe-find input")', 20000, 'the Find box on People');
  await t.pressEl('document.querySelector("#app .pe-find input")', 'the Find box on People');
  await t.type(name, 20);
  await t.pressFor('#app a.pe-person[data-person="' + id + '"]', '!!document.querySelector("#app .pe-detail")', name + ' on the crew list');
}

async function personSettled(t) {
  return settle(t, pf(function () {
    var d = document.querySelector('#app .pe-detail');
    if (!d) return null;
    var c = null;
    Array.prototype.forEach.call(d.querySelectorAll('.card'), function (x) { var h = x.querySelector('h3'); if (h && h.textContent.trim() === 'Their reviews') c = x; });
    if (!c || c.querySelector('.skeleton')) return null;
    return c.innerText;
  }), 'Their reviews', 40000).then(() => t.eval(pf(personRead)));
}

async function reviewsSettled(t, what) {
  await settle(t, pf(function () {
    var l = document.querySelector('#app [data-rv-scroll]');
    if (!l || l.querySelector('.skeleton')) return null;
    if (Array.prototype.some.call(document.querySelectorAll('#app .rv-note'), function (n) { return /on its way from the server/.test(n.textContent); })) return null;
    return l.innerText.length + ':' + l.querySelectorAll('.rv-row').length;
  }), what || 'the Reviews list', 40000);
  return t.eval(pf(reviewsRead));
}

/* The search box emptied as a person empties it: the cursor to the end, then Backspace once per letter in it. */
async function clearFind(t) {
  await t.pressEl('document.querySelector("#app input[data-rv-find]")', 'the Reviews search box');
  const n = await t.eval('(document.querySelector("#app input[data-rv-find]") || {}).value.length || 0');
  await t.key('End', 'End', 35);
  for (let i = 0; i < n; i++) await t.key('Backspace', 'Backspace', 8);
}
async function findRows(t, q) {
  await clearFind(t);
  await t.type(q, 15);
  await sleep(400);
  return settle(t, pf(function () { return Array.prototype.map.call(document.querySelectorAll('#app button.rv-row[data-review]'), function (r) { return r.textContent; }); }), 'the rows for "' + q + '"');
}

async function openReviewByWords(t, words) {
  await clearFind(t);
  await t.type(words, 15);
  const id = await t.waitFor(pf(function (w) {
    var rows = document.querySelectorAll('#app button.rv-row[data-review]');
    return rows.length === 1 && rows[0].textContent.indexOf(w) >= 0 ? rows[0].getAttribute('data-review') : null;
  }, words), 15000, 'one row for "' + words + '"');
  await t.pressFor('#app button.rv-row[data-review="' + id + '"]', pf(function (rid) {
    var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet');
    return !!s;
  }, id), 'the row "' + words + '"');
  return id;
}

/* ======================================================================================================== */

let TALK = null;            // the office's Today rows (check 1), for the counts of check 4
let OFF_D1 = null;          // the office's person page for the driver (check 2)

check('1. office, a device never used before: Today lists who needs a talk, by name, with a figure', async () => {
  const t = await dev('off');
  await go(t, 'today');
  const card = await talkRows(t);
  const ans = await t.eval(ANSWER);
  assert(ans && ans.crew, '[off] the server gave the office no crew answer: ' + JSON.stringify(ans).slice(0, 200));
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the office is sent the day of every journey.
  assert(ans.reviews.length > 0 && ans.reviews.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(String(r.date))),
    '[off] a review in the office\'s answer has no day of its journey: ' + JSON.stringify(ans.reviews.find((r) => !/^\d{4}-\d{2}-\d{2}$/.test(String(r.date)))));
  const marked = Object.keys(ans.crew).filter((k) => ans.crew[k].needsTalk === true)
    .sort((a, b) => ans.crew[a].score - ans.crew[b].score || ans.crew[b].low30 - ans.crew[a].low30 || (a < b ? -1 : 1));
  assert(marked.length === 2 && marked.indexOf(D1) >= 0 && marked.indexOf(C1) >= 0,
    '[off] the answer marks ' + JSON.stringify(marked) + ', not the driver and the conductor of bus 0105 (the rule is 10 that count and below 60)');
  assert(card.rows.length === marked.length, '[off] Needs a talk has ' + card.rows.length + ' rows for ' + marked.length + ' people marked: ' + JSON.stringify(card.rows));
  const names = { [D1]: NAME.driver, [C1]: NAME.conductor };
  card.rows.forEach((r, i) => {
    const id = marked[i], e = ans.crew[id];
    // At a desk the row is one line: the name, then how many reviews the figure stands on (a phone puts that under).
    const line = r.t + (r.sub ? ' · ' + r.sub : '');
    assert(line.indexOf(names[id] + ' · ') === 0, '[off] row ' + (i + 1) + ' reads "' + line + '", not ' + names[id] + ' (lowest figure first)');
    assert(r.act === String(e.score), '[off] ' + names[id] + "'s figure is \"" + r.act + '", the answer says ' + e.score);
    assert(line === names[id] + ' · ' + e.n90 + ' reviews in 90 days · ' + e.low30 + ' with 1 or 2 stars in 30',
      '[off] ' + names[id] + "'s row reads \"" + line + '"');
    assert(r.screen === 'people' && r.params === 'id=' + id, '[off] ' + names[id] + "'s row does not open that person: " + r.screen + ' ' + r.params);
  });
  const d1 = ans.crew[D1];
  assert(d1.n90 === WANT.d1.n90 && d1.counted === WANT.d1.counted && d1.score === WANT.d1.score,
    '[off] the answer for the driver is ' + JSON.stringify(d1) + ', the rule on these records gives ' + JSON.stringify(WANT.d1));
  // The driver's face: his joining photo is a data: picture kept in the record, and it shows.
  const row1 = card.rows[marked.indexOf(D1)];
  assert(row1.face && row1.face.loaded && /^data:image/.test(row1.face.src) && row1.face.ref === 'no-referrer',
    '[off] the driver\'s face is not on his row: ' + JSON.stringify(row1.face));
  // The four tiles are the answer's fleet figures.
  const tiles = await t.eval(pf(tilesRead));
  const f = ans.fleet;
  assert(tiles['Crew needing a talk'] && tiles['Crew needing a talk'].v.indexOf(String(marked.length)) === 0, '[off] the talk tile reads ' + JSON.stringify(tiles['Crew needing a talk']));
  assert(tiles['Reviews, 30 days'] && tiles['Reviews, 30 days'].v.indexOf(String(f.n30)) === 0, '[off] the 30-day tile reads ' + JSON.stringify(tiles['Reviews, 30 days']) + ', the answer says ' + f.n30);
  assert(tiles['Average stars, 30 days'] && tiles['Average stars, 30 days'].v.indexOf(f.avg30.toFixed(1)) === 0, '[off] the average tile reads ' + JSON.stringify(tiles['Average stars, 30 days']) + ', the answer says ' + f.avg30);
  assert(tiles['1 or 2 stars, 30 days'] && tiles['1 or 2 stars, 30 days'].v.indexOf(String(f.low30)) === 0, '[off] the low tile reads ' + JSON.stringify(tiles['1 or 2 stars, 30 days']));
  TALK = { card, ans };
});

check('2. office: the person\'s page shows their reviews with the passenger\'s words, the bus and how each was traced', async () => {
  const t = await dev('off');
  await go(t, 'today');
  await talkRows(t);
  await t.pressFor('#app a.v2row[data-screen="people"][data-params="id=' + D1 + '"]', '!!document.querySelector("#app .pe-detail")', NAME.driver + ' on Needs a talk');
  const p = await personSettled(t);
  assert(p.name === NAME.driver, '[off] the row opened ' + p.name);
  assert(p.face && p.face.loaded && p.face.data && p.face.ref === 'no-referrer', '[off] the header has no face: ' + JSON.stringify(p.face));
  assert(p.their.label === WANT.d1.n90 + ' reviews in the last 90 days', '[off] Their reviews says "' + p.their.label + '"');
  assert(p.their.rows.length === WANT.d1.n90, '[off] Their reviews lists ' + p.their.rows.length + ' rows for ' + WANT.d1.n90 + ' reviews');
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): every row carries its day, and nothing says otherwise.
  assert(!/Dates are not shown/.test(p.their.text), '[off] the office is told it is not shown dates');
  for (const r of p.their.rows) {
    assert(r.sub.indexOf('Bus ' + REG5) === 0, '[off] a review row does not name the bus by its number: "' + r.sub + '"');
    assert(/Gate check/.test(r.sub) && /Duty board/.test(r.sub), '[off] a review row does not say how it was traced: "' + r.sub + '"');
    assert(/ · \d{2}\/\d{2}\/\d{4}$/.test(r.sub), '[off] a review row does not carry the day of its journey: "' + r.sub + '"');
  }
  const long = 'Test: the driver was on the phone while driving';
  const seen = await t.eval(pf(phraseSeen, '#app .pe-detail', long));
  assert(seen.seen, '[off] the passenger\'s words are not readable in full on the page: ' + JSON.stringify(seen));
  // The score's reviews part, from the same answer.
  assert(p.part && p.part.l === 'Reviews · ' + WANT.d1.counted + ' reviews count · average ' + WANT.d1.avg && p.part.v.indexOf(String(WANT.d1.score)) === 0,
    '[off] the score\'s reviews part reads ' + JSON.stringify(p.part));
  // The conversation log's note, in full.
  const tail = await t.eval(pf(phraseSeen, '#app .pe-detail', LOG_TAIL));
  assert(tail.seen, '[off] the saved note is cut: its end "' + LOG_TAIL + '" is ' + JSON.stringify(tail));
  OFF_D1 = p;
});

check('3. office: each row of Reviews names the bus, the crew and the first words; every review is reached; the search finds', async () => {
  const t = await dev('off');
  await go(t, 'reviews');
  let v = await reviewsSettled(t);
  const all = Number((/^(\d[\d,]*)/.exec(v.fresh) || [])[1].replace(/,/g, ''));
  const server = K.srvRows('rbreviews').filter((r) => !r._deleted).length;
  assert(all === server, '[off] Reviews counts ' + all + ', the server holds ' + server);
  // A traced row: stars, the bus, the crew, the first words. An untraced one says so.
  const d1row = v.rows.find((r) => r.t.indexOf(REG5) >= 0);
  assert(d1row && d1row.t.indexOf(NAME.driver) >= 0 && d1row.t.indexOf(NAME.conductor) >= 0 && /Test: /.test(d1row.t),
    '[off] a review of bus 0105 does not name the bus, the crew and its first words: ' + JSON.stringify(d1row));
  const none = v.rows.find((r) => /Test: comfortable trip/.test(r.t));
  assert(none && /Nobody traced yet/.test(none.t), '[off] an untraced review does not say so: ' + JSON.stringify(none));
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): every row carries the day of its journey (the fixture dates every review), and nothing says otherwise.
  // Round 7: the day leads the row's line (the stars are its figure), so the day is first or after a separator.
  const dayRe = new RegExp('(^| · )\\d{1,2} (' + MON.join('|') + ') · ');
  assert(v.rows.length > 0 && v.rows.every((r) => dayRe.test(r.t)), '[off] a row of Reviews has no day: ' + JSON.stringify(v.rows.find((r) => !dayRe.test(r.t))));
  assert(!v.notes.some((n) => /Dates are not shown/.test(n)), '[off] the list says dates are not shown: ' + JSON.stringify(v.notes));
  // Every review, by the wheel. Each turn moves less than the list shows, so no row can be skipped over.
  const seen = new Set();
  let still = 0, turns = 0;
  for (;;) {
    v = await t.eval(pf(reviewsRead));
    v.rows.filter((r) => r.inView).forEach((r) => seen.add(r.id));
    if (seen.size >= all) break;
    const before = v.scrollTop;
    await wheelOver(t, '#app [data-rv-scroll]', 360);
    await sleep(150);
    const after = (await t.eval(pf(reviewsRead))).scrollTop;
    still = after <= before ? still + 1 : 0;
    if (still >= 3 || ++turns > 120) break;
  }
  assert(seen.size === all, '[off] scrolling the list with the wheel brought ' + seen.size + ' of ' + all + ' reviews into view in ' + turns + ' turns');
  // The search: by bus, by name, by a word.
  const by6 = await findRows(t, '0106');
  assert(by6.length === 4 && by6.every((x) => x.indexOf(REG6) >= 0 && x.indexOf(NAME.alias) >= 0), '[off] "0106" finds ' + JSON.stringify(by6));
  const by3 = await findRows(t, NAME.its);
  assert(by3.length === 2 && by3.every((x) => x.indexOf(NAME.its) >= 0), '[off] "' + NAME.its + '" finds ' + JSON.stringify(by3));
  const byWord = await findRows(t, 'shouted');
  assert(byWord.length === 1 && byWord[0].indexOf(LOOKUP_WORDS) >= 0, '[off] "shouted" finds ' + JSON.stringify(byWord));
  await clearFind(t);
});

check('4. office: "See them in Reviews" shows the same count as Today and the person\'s page', async () => {
  const t = await dev('off');
  await openPerson(t, D1, NAME.driver);
  const p = await personSettled(t);
  assert(p.their.all, '[off] no "See them in Reviews" on the person\'s page');
  await t.pressFor('#app [data-act="peRvAll"]', 'window.Router && Router.current().id === "reviews"', 'See them in Reviews');
  const v = await reviewsSettled(t, 'Reviews filtered to the driver');
  const n = TALK.ans.crew[D1].n90;
  assert(v.person === n + ' reviews of ' + NAME.driver + ' in the last 90 days', '[off] the filtered list says "' + v.person + '"');
  assert(v.rows.length === n && v.rows.every((r) => r.t.indexOf(NAME.driver) >= 0), '[off] the filtered list has ' + v.rows.length + ' rows');
  // Round 7 draws a row one way: the name is the row's title and the figure its second line, so the title is the name
  // alone. A title that still carries the figure after " · " is taken too.
  const hr = TALK.card.rows.find((r) => r.t === NAME.driver || r.t.indexOf(NAME.driver + ' · ') === 0);
  assert(hr, '[off] Today has no row for ' + NAME.driver + ': ' + JSON.stringify(TALK.card.rows.map((r) => r.t)));
  const home = hr.t + (hr.sub ? ' · ' + hr.sub : '');
  assert(home.indexOf(NAME.driver + ' · ' + n + ' reviews in 90 days') === 0 && OFF_D1.their.label === n + ' reviews in the last 90 days',
    '[off] three counts for one person: Today "' + home + '", page "' + OFF_D1.their.label + '", Reviews ' + v.rows.length);
  await t.pressFor('#app [data-act="rvPersonAll"]', '!document.querySelector("#app .rv-person")', 'Show every review');
});

check('5. office: an opened review names the bus by its number; "Write what was said" saves, shows at once and after a reload', async () => {
  const t = await dev('off');
  await go(t, 'reviews');
  await reviewsSettled(t);
  const id = await openReviewByWords(t, 'rash overtaking');
  let o = await t.eval(pf(openRead));
  assert(o.lines[0] === 'Bus ' + REG5 + ' · Test City A → Test City B', '[off] the opened review reads "' + o.lines[0] + '"');
  assert(!/service|rt-r-|svc-r-/.test(o.text), '[off] the opened review shows an internal id: ' + o.text.slice(0, 200));
  assert(o.lines[1].indexOf(NAME.driver) >= 0 && o.lines[1].indexOf(NAME.conductor) >= 0, '[off] the crew line reads "' + o.lines[1] + '"');
  const before = K.srvRows('crewnotes').length;
  await t.pressFor('#app [data-act="rvNote"]', '!!' + inSheet('form[data-sheet="rvnote"]'), 'Write what was said');
  // Two people that night: the sheet asks which, and nothing is chosen for the writer.
  const who = await t.eval('Array.prototype.map.call(document.querySelectorAll("dialog.ov-sheet[open] input[name=rv-who]"), function (r) { return r.value + (r.checked ? "*" : ""); })');
  assert(who.length === 2 && who.indexOf(D1) >= 0 && who.indexOf(C1) >= 0, '[off] the sheet offers ' + JSON.stringify(who) + ' (a chosen one has a *)');
  await t.press('dialog.ov-sheet[open] input[name="rv-who"][value="' + D1 + '"]', 'the driver in the note sheet');
  await t.pressEl(inSheet('textarea[data-field="text"]'), 'the note box');
  await t.type(NOTE_WORDS, 8);
  await t.pressFor('dialog.ov-sheet[open] [data-act="rvNoteSave"]', '!document.querySelector("dialog.ov-sheet[open] form[data-sheet=rvnote]")', 'Save');
  // At once: under the review.
  o = await settle(t, pf(function (w) { var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet'); if (!s) return null; var n = s.querySelectorAll('.rv-notes .rv-noted-t'); return Array.prototype.some.call(n, function (x) { return x.textContent === w; }) ? true : null; }, NOTE_WORDS), 'the note under the review', 10000)
    .then(() => t.eval(pf(openRead)));
  const srv = await K.srvWait('the note', () => K.srvRows('crewnotes').find((n) => n.text === NOTE_WORDS));
  assert(srv.crewId === D1 && srv.reviewId === id && srv.kind === 'talked' && srv.scoreAt === WANT.d1.score && K.srvRows('crewnotes').length === before + 1,
    '[off] the server holds ' + JSON.stringify(srv));
  // At once: on the person's page, in full.
  await openPerson(t, D1, NAME.driver);
  await personSettled(t);
  const onPage = await t.eval(pf(phraseSeen, '#app .pe-detail', NOTE_WORDS));
  assert(onPage.seen, '[off] the note is not on the person\'s page in full: ' + JSON.stringify(onPage));
  // After a reload: both.
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('office')), 30000, 'the office signed in after the reload');
  await t.waitFor(K.SYNCED, 60000, 'the copy after the reload');
  await openPerson(t, D1, NAME.driver);
  await personSettled(t);
  const again = await t.eval(pf(phraseSeen, '#app .pe-detail', NOTE_WORDS));
  assert(again.seen, '[off] after a reload the note is not on the person\'s page: ' + JSON.stringify(again));
  await go(t, 'reviews');
  await reviewsSettled(t);
  await openReviewByWords(t, 'rash overtaking');
  const o2 = await t.eval(pf(openRead));
  assert(o2.notes.indexOf(NOTE_WORDS) >= 0, '[off] after a reload the note is not under the review: ' + JSON.stringify(o2.notes));
});

check('6. office: the device holds no PNR, ticket, seat, fare or amount, the journey\'s date as the server holds it, and no copy of the crew answer', async () => {
  const t = await dev('off');
  const held = await t.eval(`(async function () {
    var db = await new Promise(function (ok, no) { var r = indexedDB.open('garage-saathi-v2'); r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; });
    var names = Array.prototype.slice.call(db.objectStoreNames);
    var read = function (s) { return new Promise(function (ok) { var q = db.transaction(s, 'readonly').objectStore(s).getAll(); q.onsuccess = function () { ok(q.result); }; q.onerror = function () { ok([]); }; }); };
    var out = { stores: names, fields: {}, answerLike: [], rv: 0 };
    var rv = await read('rbreviews');
    out.rv = rv.length;
    ['pnr', 'tin', 'seats', 'fare', 'amount'].forEach(function (f) { out.fields[f] = rv.filter(function (r) { var d = r && r.data ? r.data : r; return d && d[f] !== undefined; }).length; });
    out.dates = {}; rv.forEach(function (r) { var d = r && r.data ? r.data : r; if (d && d.id) out.dates[d.id] = [d.boardAt === undefined ? null : d.boardAt, d.doj === undefined ? null : d.doj]; });
    for (var i = 0; i < names.length; i++) {
      var rows = await read(names[i]);
      if (rows.some(function (r) { var s = JSON.stringify(r); return /"needsTalk"|"confidence":"(high|medium|none|conflict)"|"vias"/.test(s); })) out.answerLike.push(names[i]);
    }
    db.close();
    var ls = [], ss = [];
    for (var k = 0; k < localStorage.length; k++) { var key = localStorage.key(k); if (/needsTalk|"vias"|crew\\/reviews/.test(key + localStorage.getItem(key))) ls.push(key); }
    for (k = 0; k < sessionStorage.length; k++) { key = sessionStorage.key(k); if (/needsTalk|"vias"|crew\\/reviews/.test(key + sessionStorage.getItem(key))) ss.push(key); }
    var cached = [];
    if (window.caches) {
      var ks = await caches.keys();
      for (var j = 0; j < ks.length; j++) { var c = await caches.open(ks[j]); var reqs = await c.keys(); reqs.forEach(function (q) { if (/crew\\/reviews/.test(q.url)) cached.push(q.url); }); }
    }
    return { db: out, ls: ls, ss: ss, cached: cached };
  })()`);
  assert(held.db.rv > 0, '[off] the office holds no reviews at all, so this check would prove nothing');
  for (const f of Object.keys(held.db.fields)) assert(held.db.fields[f] === 0, '[off] ' + held.db.fields[f] + ' of ' + held.db.rv + ' reviews on the office\'s device carry ' + f);
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the journey's date and time, exactly as the server holds them.
  const srvRv = K.srvRows('rbreviews').filter((r) => !r._deleted);
  const differ = srvRv.filter((r) => JSON.stringify(held.db.dates[r.id]) !== JSON.stringify([r.boardAt === undefined ? null : r.boardAt, r.doj === undefined ? null : r.doj]));
  assert(srvRv.length === held.db.rv && !differ.length && srvRv.some((r) => String(r.boardAt || '').length > 10),
    '[off] the office\'s device does not hold the journey dates the server holds: ' + differ.length + ' of ' + srvRv.length + ' differ, the first ' + JSON.stringify(differ[0] && { id: differ[0].id, server: [differ[0].boardAt, differ[0].doj], device: held.db.dates[differ[0].id] }));
  assert(!held.db.answerLike.length, '[off] the crew answer is kept on the device in ' + JSON.stringify(held.db.answerLike));
  assert(!held.ls.length && !held.ss.length, '[off] the crew answer is kept in storage: ' + JSON.stringify(held.ls.concat(held.ss)));
  assert(!held.cached.length, '[off] the service worker cached the crew answer: ' + JSON.stringify(held.cached));
});

check('7. owner, a device never used before: the same figures for the same person, with the journey days', async () => {
  const t = await dev('own');
  const ans = await t.eval(ANSWER);
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the owner's days are the office's.
  const days = (a) => JSON.stringify((a.reviews || []).map((r) => [r.id, r.date || null]));
  assert(ans && ans.reviews && days(ans) === days(TALK.ans), '[own] the owner\'s journey days are not the office\'s');
  for (const k of ['n7', 'n30', 'n90', 'low30', 'counted', 'avg', 'score', 'needsTalk']) {
    assert(JSON.stringify(ans.crew[D1][k]) === JSON.stringify(TALK.ans.crew[D1][k]), '[own] the owner\'s ' + k + ' for the driver is ' + ans.crew[D1][k] + ', the office\'s ' + TALK.ans.crew[D1][k]);
  }
  await openPerson(t, D1, NAME.driver);
  const p = await personSettled(t);
  assert(p.their.label === OFF_D1.their.label && p.part.l === OFF_D1.part.l && p.part.v === OFF_D1.part.v,
    '[own] the owner\'s page says ' + JSON.stringify([p.their.label, p.part]) + ', the office\'s ' + JSON.stringify([OFF_D1.their.label, OFF_D1.part]));
  assert(p.their.rows.length === OFF_D1.their.rows.length, '[own] ' + p.their.rows.length + ' review rows, the office ' + OFF_D1.their.rows.length);
  assert(p.their.rows.every((r) => /\d{2}\/\d{2}\/\d{4}$/.test(r.sub)) && !/Dates are not shown/.test(p.their.text),
    '[own] the owner\'s rows do not carry the journey day: ' + JSON.stringify(p.their.rows.slice(0, 2)));
  await t.pressFor('#app [data-act="peRvAll"]', 'window.Router && Router.current().id === "reviews"', 'See them in Reviews');
  const v = await reviewsSettled(t, 'Reviews filtered to the driver');
  assert(v.rows.length === TALK.ans.crew[D1].n90 && v.person === TALK.ans.crew[D1].n90 + ' reviews of ' + NAME.driver + ' in the last 90 days',
    '[own] the owner\'s filtered list: ' + v.person + ' / ' + v.rows.length + ' rows');
  assert(v.filters.length === 0, '[own] a person\'s list grew a filter row');
  await t.pressFor('#app [data-act="rvPersonAll"]', '!document.querySelector("#app .rv-person")', 'Show every review');
  const all = await reviewsSettled(t);
  assert(all.filters.join() === 'all,low,conflict,untraced', '[own] the owner\'s filters are ' + JSON.stringify(all.filters));
  const dated = all.rows.find((r) => r.t.indexOf(REG5) >= 0);
  assert(dated && new RegExp('\\d{1,2} (' + MON.join('|') + ')').test(dated.t), '[own] a dated row has no day: ' + JSON.stringify(dated));
});

check('8. crew manager, a device never used before: the same figures again', async () => {
  const t = await dev('crew');
  await openPerson(t, D1, NAME.driver);
  const p = await personSettled(t);
  assert(p.their.label === OFF_D1.their.label && p.part.l === OFF_D1.part.l && p.part.v === OFF_D1.part.v,
    '[crew] the crew manager\'s page says ' + JSON.stringify([p.their.label, p.part]));
  assert(p.face && p.face.loaded, '[crew] the crew manager sees no face on the page: ' + JSON.stringify(p.face));
  await go(t, 'reviews');
  await reviewsSettled(t);
  const rows = await findRows(t, '0105');
  assert(rows.length === WANT.d1.n90 && rows.every((x) => x.indexOf(NAME.driver) >= 0 && x.indexOf(NAME.conductor) >= 0),
    '[crew] the rows of bus 0105 read ' + JSON.stringify(rows.slice(0, 3)) + ' (' + rows.length + ')');
  await clearFind(t);
});

check('9. owner: "Look up in ITS" names the crew ITS found, or says ITS had nothing (ITS faked at the server\'s edge)', async () => {
  const t = await dev('own');
  await go(t, 'reviews');
  await reviewsSettled(t);
  const id = await openReviewByWords(t, 'shouted');
  let o = await t.eval(pf(openRead));
  assert(o.lines[0].indexOf('No bus traced') === 0 && o.lines[1] === 'Crew: Nobody traced yet', '[own] the untraced review reads ' + JSON.stringify(o.lines));
  assert(o.buttons.some((b) => b === 'rvLookup=Look up in ITS'), '[own] no "Look up in ITS" on an untraced review: ' + JSON.stringify(o.buttons));
  const asked = logOf('its').length;
  await t.press('#app [data-act="rvLookup"]', 'Look up in ITS');
  o = await settle(t, pf(function () { var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet'); if (!s) return null; return /ITS found: /.test(s.innerText) ? true : null; }), 'what ITS found', 30000).then(() => t.eval(pf(openRead)));
  assert(o.text.indexOf('ITS found: ' + NAME.its) >= 0 && o.lines[1].indexOf(NAME.its) >= 0, '[own] after the lookup the review reads ' + o.text.slice(0, 300));
  const its = logOf('its').slice(asked);
  assert(its.length === 1 && its[0] === R.rvLookupPnr, '[own] the faked ITS was asked ' + JSON.stringify(its));
  const kept = K.srvRec('itslookup', 'it-' + R.rvLookupPnr);
  assert(kept && kept.crewId === D3, '[own] the server kept ' + JSON.stringify(kept));
  const row = await t.eval('(document.querySelector(\'#app button.rv-row[data-review="' + id + '"]\') || {}).textContent || ""');
  assert(row.indexOf(NAME.its) >= 0, '[own] the row does not name the crew ITS found: "' + row + '"');
  // And the one ITS does not know.
  await openReviewByWords(t, 'dirty blankets');
  await t.press('#app [data-act="rvLookup"]', 'Look up in ITS');
  await settle(t, pf(function () { var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet'); return s && /ITS had nothing for this booking\./.test(s.innerText) ? true : null; }), '"ITS had nothing"', 30000);
  assert(logOf('its').slice(asked).indexOf(R.rvMissPnr) >= 0, '[own] ITS was not asked about the second booking');
  // The office is not offered the ask at all.
  const o3 = await (async () => {
    const off = await dev('off');
    await go(off, 'reviews');
    await reviewsSettled(off);
    await openReviewByWords(off, MISS_WORDS.slice(6));
    return off.eval(pf(openRead));
  })();
  assert(!o3.buttons.some((b) => /rvLookup/.test(b)), '[off] the office is offered "Look up in ITS": ' + JSON.stringify(o3.buttons));
});

check('10. owner: "Ask Claude to read this" still works (Claude faked at the server\'s edge)', async () => {
  const t = await dev('own');
  await go(t, 'reviews');
  await reviewsSettled(t);
  const id = await openReviewByWords(t, ASK_WORDS.slice(6));
  let o = await t.eval(pf(openRead));
  assert(!o.reading && o.buttons.some((b) => b === 'rvAskRead=Ask Claude to read this'), '[own] the review has no ask: ' + JSON.stringify(o.buttons));
  assert(!K.srvRec('rbreviewai', 'ai-' + id), '[own] the review already had a reading, so this would prove nothing');
  const calls = logOf('claude').length;
  await t.press('#app [data-act="rvAskRead"]', 'Ask Claude to read this');
  const got = await K.srvWait('Claude\'s reading of that review on the server', () => K.srvRec('rbreviewai', 'ai-' + id), 30000);
  assert(got.en === 'Test reading: nothing wrong', '[own] the server kept ' + JSON.stringify(got));
  assert(logOf('claude').slice(calls).length >= 1, '[own] the faked Claude was never asked');
  await t.waitFor(K.SYNCED, 60000, 'the reading pulled');
  await openReviewByWords(t, ASK_WORDS.slice(6));
  o = await settle(t, pf(function () { var s = document.querySelector('#app .rv-panel .rv-sheet') || document.querySelector('dialog.ov-sheet[open] .rv-sheet'); return s && s.querySelector('.rv-read .rv-label') ? s.querySelector('.rv-read').innerText : null; }), 'Claude\'s reading on the review', 40000);
  assert(/Claude's reading, not a finding\./.test(o) && /Test reading: nothing wrong/.test(o), '[own] the reading reads ' + JSON.stringify(o));
});

check('11. office, no connection: Today says "Needs a connection" and draws no zero; the connection back, the list comes', async () => {
  const t = await device('off-net');
  await signIn(t, 'office', K.idOf('office'));
  await t.offline(true);
  await t.reload();
  await t.waitFor(K.SIGNED_IN(K.idOf('office')), 30000, 'the office signed in, offline');
  await go(t, 'today');
  const card = await settle(t, pf(cardRead, 'Needs a talk'), 'Needs a talk with no connection');
  assert(card && /state-offline/.test(card.state) && card.text.indexOf('Needs a connection') >= 0 && !card.rows.length,
    '[off-net] with no connection Needs a talk reads ' + JSON.stringify(card));
  const tiles = await t.eval(pf(tilesRead));
  for (const k of ['Crew needing a talk', 'Reviews, 30 days', 'Average stars, 30 days', '1 or 2 stars, 30 days']) {
    assert(tiles[k] && !/^0\b/.test(tiles[k].v) && /Needs a connection/.test(tiles[k].note), '[off-net] the tile ' + k + ' reads ' + JSON.stringify(tiles[k]));
  }
  await t.offline(false);
  const back = await talkRows(t);
  assert(back.rows.length === 2, '[off-net] with the connection back Needs a talk has ' + back.rows.length + ' rows');
});

check('12. office, the server failing: Today\'s error, and its Retry asks the server again', async () => {
  const flag = path.join(K.DATA, 'r6b-fail');
  fs.writeFileSync(flag, 'fail');
  let t;
  try {
    t = await device('off-fail');
    await signIn(t, 'office', K.idOf('office'));
    await go(t, 'today');
    const card = await settle(t, pf(cardRead, 'Needs a talk'), 'Needs a talk with the server failing');
    assert(card && /state-error/.test(card.state) && card.text.indexOf('The reviews could not be fetched from the server') >= 0,
      '[off-fail] with the server failing Needs a talk reads ' + JSON.stringify(card));
  } finally {
    fs.unlinkSync(flag);
  }
  await t.press('#app .card .state-error [data-state-retry]', 'Retry');
  const back = await talkRows(t);
  assert(back.rows.length === 2, '[off-fail] after Retry Needs a talk has ' + back.rows.length + ' rows');
});

K.run();
