/* Garage Saathi v2 -- round 6b, sent back (evidence/round6b-check/RETURN-ORDER.md), in a REAL Chrome against the REAL
 * server, on round 6's records shaped like the garage's own and round 6b's review records (v2_real_records.js: 251
 * reviews, each with its journey's date and time).
 * Run: node test_v2_round6b_return_browser.js     Exits non-zero on any failure.
 *
 *   1. Point 1, THE OLD APP as the office, on this server: every review on its device carries the journey's date and
 *      time exactly as the server holds them, and its own reading of them (`rvBoard`, app.js) places every one in
 *      time; its home shows "Average rating · 90 days" and "One-star reviews" as the server's records give them.
 *   2. Point 1, the old app's Reviews, pressed from that home's "One-star reviews": "Last 7 days" as the records give
 *      it, and the rows dated, none "—".
 *   3. Point 2, People: "Find a person" typed into while the server's answer is on its way. When it arrives, the box
 *      keeps the words and the cursor, and the list stays narrowed. Then the box is let go of (a press on the page's
 *      heading) and the screen is drawn again: it keeps the words and the people they found, and a found person
 *      pressed opens that person.
 *   4. Point 2, Reviews: the search box typed into while the answer is on its way: the words, the cursor and the rows
 *      found stay when it arrives.
 *   5. Point 2, a sheet: "Write what was said" typed into while an answer is on its way: the sheet, its words and the
 *      cursor are untouched when it arrives, and the note saves.
 *
 * THE ANSWER ON ITS WAY, AND HELD THERE. While the file "r6br-hold" is in the run's folder, the test server holds each
 * /crew/reviews before it answers it (inside its own process, wrapping sync_server.crew_perf_answer; the server answers
 * in threads, so nothing else waits); the check takes the file away to let it through, and reads the server's log of
 * asks to know it was asked, and held, while it typed. The audit held it in the browser for 7 s; holding it until the
 * typing is done hits the same window every time. In 3 and 4 the held answer is the screen's first, asked on arriving
 * (one of the two windows the audit named); in 5 the check asks again from the page (`CrewRv.get(true)`, the same
 * question the next draw asks once the copy is a minute old), so as not to wait the minute.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses and keys, the old app's PIN pad included); the page is only READ from
 * script, except that one ask in 5. The server's database is read read-only. ITS and Claude are faked at the server's
 * edge, as test_v2_office_reviews_browser.js fakes them; neither is asked here.
 *
 * RED ON ROUND 6B AS SENT BACK: git -C <worktree> archive 465a085 | tar -x -C <dir>, then from the worktree
 * V2R6BR_ROOT=<dir> V2R6BR_KEEPGOING=1 node test_v2_round6b_return_browser.js (this file, the kit and
 * v2_real_records.js come from the worktree; the server and both apps from <dir>). Knobs: V2R6BR_PORT (8968 unless
 * said: the records' photo addresses carry the port; never 8766, 8794, 8797, 8798 or 8800-8919), V2R6BR_ROOT,
 * V2R6BR_ONLY, V2R6BR_KEEPGOING, CHROME_BIN, PYTHON. No PIN is printed or kept: the accounts get random PINs when the
 * server starts (v2_browser_kit.js), read only as they are pressed. Every heavy run goes through
 * ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2R6BR_PORT = process.env.V2R6BR_PORT || '8968';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const { R, DAY } = RR;

const NAME = R.rvNames;
const REG5 = R.rvRegs.b5;
const FIND = 'Test Review';                 // finds the four crew of round 6b's reviews, and nobody else
const SEARCH = 'brak';                      // one review: "Test: the driver braked hard all night ..."
const NOTE1 = 'Test office note: talked about braking hard';
const NOTE2 = ' at night, and he agreed to slow down in town';

/* ---------- the records: round 6's, the two logins, the fakes, and the hold ---------- */
const MORE = `
# ======== test_v2_round6b_return_browser.js: the two logins the demo set has nobody for ========
make_user("crew", "Test Crew Manager", "crewmanager")
make_user("office", "Test Office", "office")
`;
const MORE_AFTER = `
# ======== test_v2_round6b_return_browser.js, after the push: ITS and Claude faked at the server's edge ========
import functools, review_ai
import its_lookup as R6BR_ITS
R6BR_DIR = os.path.dirname(pinfile)
def r6br_log(what, x):
    with open(os.path.join(R6BR_DIR, "r6br-" + what + ".log"), "a") as f:
        f.write(json.dumps(x) + "\\n")
class R6brFakeIts:
    """ITS knows no booking here: nothing in this file asks it, and nothing may reach the real one."""
    def __init__(self, opener=None):
        pass
    def lookup(self, pnr):
        r6br_log("its", pnr)
        return {}
R6BR_ITS.Session = R6brFakeIts
R6BR_ITS.configured = lambda: True
def r6br_claude(method, path, payload):
    """Claude's reading, faked: nothing is anybody's fault (no figure moves). Nothing in this file asks for one."""
    r6br_log("claude", [method, path])
    if path != "/messages":
        raise AssertionError("the test's Claude answers one reading at a time: " + path)
    sent = json.loads(payload["messages"][0]["content"].split("\\n", 1)[1])
    items = [{"i": r["i"], "faults": [], "topics": [], "safety": False, "severity": 0,
              "en": "Test reading: nothing wrong", "hi": "टेस्ट: कुछ गलत नहीं"} for r in sent]
    return {"content": [{"type": "tool_use", "name": "record_reviews", "input": {"items": items}}]}
S.review_ai_tick = functools.partial(S.review_ai_tick, call=r6br_claude)
S.AI_REVIEW_BATCH_MIN = 100000
review_ai.CHUNK = 1000
# THE ANSWER ON ITS WAY: while "r6br-hold" is in the run's folder, each crew answer waits before it is worked out (at
# most a minute, so a check that dies cannot hold a thread for ever). Logged: asked (and whether it was held), answered.
_r6br_answer = getattr(S, "crew_perf_answer", None)
def r6br_answer(actor):
    hold = os.path.join(R6BR_DIR, "r6br-hold")
    held, t0 = os.path.exists(hold), time.time()
    r6br_log("asks", {"role": (actor or {}).get("role"), "held": held, "at": t0})
    while os.path.exists(hold) and time.time() - t0 < 60:
        time.sleep(0.05)
    out = _r6br_answer(actor)
    r6br_log("answers", {"role": (actor or {}).get("role"), "held": held, "at": time.time()})
    return out
if _r6br_answer:
    S.crew_perf_answer = r6br_answer
`;
const FIXTURE = RR.FIXTURE + MORE;
const AFTER = RR.AFTER + MORE_AFTER;

const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2R6BR', tag: 'r6br', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { check, device, signIn, go, sleep, assert, fail } = K;

const HOLD = () => path.join(K.DATA, 'r6br-hold');
const hold = () => fs.writeFileSync(HOLD(), 'held by test_v2_round6b_return_browser.js\n');
const letGo = () => { try { fs.unlinkSync(HOLD()); } catch (e) { /* not held */ } };
const logOf = (what) => { try { return fs.readFileSync(path.join(K.DATA, 'r6br-' + what + '.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch (e) { return []; } };
const heldAsks = () => logOf('asks').filter((a) => a.held).length;
const heldAnswers = () => logOf('answers').filter((a) => a.held).length;
async function waitHeldAsk(before, what) {
  const end = Date.now() + 20000;
  while (heldAsks() <= before) {
    if (Date.now() > end) fail(what + ': the server was not asked for the crew answer while it was held (' + heldAsks() + ' held asks)');
    await sleep(100);
  }
}
/* The held answer let through, and drawn: the server answered it, the page holds it, and the frame has had time to
 * draw again (its redraw waits REDRAW_MS, 120 ms; a waiting one is drawn when the field lets go). */
async function release(t, answersBefore, what) {
  letGo();
  const end = Date.now() + 20000;
  while (heldAnswers() <= answersBefore) {
    if (Date.now() > end) fail(what + ': the held answer was never answered');
    await sleep(100);
  }
  await t.waitFor('window.CrewRv && CrewRv.state().state === "ready"', 15000, what + ': the answer on the page');
  await sleep(1500);
}

/* ---------- reading the page (read only) ---------- */
const BOX = (sel) => '(function(){ var b = document.querySelector(' + JSON.stringify(sel) + '); if (!b) return null;'
  + ' return { value: b.value, focused: document.activeElement === b, at: b.selectionStart, connected: b.isConnected }; })()';
const count = (t, sel) => t.eval('document.querySelectorAll(' + JSON.stringify(sel) + ').length');
const J = (x) => JSON.stringify(x);
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/* The server's own reviews, and what the old app's office screens must make of them: its rules (app.js
 * viewOfficeHome, viewReviews: rvBoard(r) >= now - N days; rvStats over the ones with stars), from the records. */
function fromRecords() {
  const rv = K.srvRows('rbreviews').filter((r) => !r._deleted);
  const at = (r) => { const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(r.boardAt || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime() : 0; };
  const now = Date.now();
  const in90 = rv.filter((r) => at(r) >= now - 90 * DAY), in7 = rv.filter((r) => at(r) >= now - 7 * DAY && r.stars);
  const rated = in90.filter((r) => r.stars);
  return { rv, n: rv.length, avg90: rated.length ? (rated.reduce((s, r) => s + r.stars, 0) / rated.length).toFixed(1) : '—',
           ones90: in90.filter((r) => r.stars === 1).length, n7: in7.length, timed: rv.filter((r) => String(r.boardAt || '').length > 10).length };
}

/* ---------- the old app, signed in through its own screens ---------- */
const OLD_READY = '(!!document.querySelector("[data-role]") || (typeof S !== "undefined" && S && S.user))';
async function oldAppAsOffice() {
  const t = await device('v1office');
  await t.goto('/index.html');
  await t.waitFor(OLD_READY, 60000, 'the old app');
  // It reloads itself once when its worker takes the page: wait for the worker, then for the page to settle again.
  await t.eval('Promise.race([navigator.serviceWorker ? navigator.serviceWorker.ready.then(function(){ return true; }) : Promise.resolve(true), new Promise(function(r){ setTimeout(function(){ r(false); }, 8000); })])').catch(() => {});
  await sleep(2500);
  await t.waitFor('document.readyState === "complete" && ' + OLD_READY, 60000, 'the old app, settled');
  const uid = K.idOf('office');
  await t.press('[data-role="office"]', 'the old app\'s office row');
  await t.waitFor('!!document.querySelector(\'[data-login="' + uid + '"]\')', 15000, 'the office on the old app\'s name list');
  await t.press('[data-login="' + uid + '"]', 'the office on the old app\'s name list');
  await t.waitFor('!!document.querySelector(\'[data-k="1"]\')', 8000, 'the old app\'s PIN pad');
  for (const ch of String(K.pinOf(uid))) { await t.press('[data-k="' + ch + '"]', 'a key of the old app\'s PIN pad'); await sleep(90); }
  await t.waitFor('typeof S !== "undefined" && S && S.user && S.user.id === ' + J(uid), 40000, 'the office signed in to the old app');
  return t;
}

let OLD = null;

check('1. point 1, the old app as the office on this server: every review dated as the server holds it, and its home\'s figures', async () => {
  const want = fromRecords();
  assert(want.n > 200 && want.timed === want.n, 'the records do not give every review a journey time, so this proves nothing: ' + want.timed + ' of ' + want.n);
  const t = await oldAppAsOffice();
  OLD = t;
  await t.waitFor('(S.cache.rbreviews || []).length >= ' + want.n, 180000, 'the reviews on the old app\'s office device');
  const held = await t.eval('(function(){ var rv = S.cache.rbreviews || []; var out = {}; rv.forEach(function(r){ out[r.id] = [r.boardAt == null ? null : r.boardAt, r.doj == null ? null : r.doj, (function(){ try { return rvBoard(r) || 0; } catch (e) { return 0; } })()]; }); return JSON.stringify(out); })()').then(JSON.parse);
  const differ = want.rv.filter((r) => !held[r.id] || held[r.id][0] !== (r.boardAt == null ? null : r.boardAt) || held[r.id][1] !== (r.doj == null ? null : r.doj));
  assert(!differ.length, 'the office\'s device does not hold the journey dates the server holds: ' + differ.length + ' of ' + want.n + ' differ, the first ' + J(differ[0] && { id: differ[0].id, server: [differ[0].boardAt, differ[0].doj], device: held[differ[0].id] }));
  const unplaced = want.rv.filter((r) => !(held[r.id] && held[r.id][2] > 0));
  assert(!unplaced.length, 'the old app cannot place ' + unplaced.length + ' of ' + want.n + ' reviews in time (rvBoard): ' + J(unplaced.slice(0, 2).map((r) => r.id)));
  await t.waitFor('document.body.innerText.indexOf("Average rating") >= 0', 20000, 'the old app\'s office home');
  await sleep(1500);
  const home = squash(await t.eval('document.body.innerText'));
  const avg = (/Average rating · 90 days\s+(\S+)\s*\/5/.exec(home) || [])[1];
  const ones = (/One-star reviews\s+(\d+)/.exec(home) || [])[1];
  assert(avg === want.avg90, 'the old app\'s office home says "Average rating · 90 days ' + avg + ' /5"; the records give ' + want.avg90 + ' | ' + J(home.slice(0, 400)));
  assert(Number(ones) === want.ones90 && want.ones90 > 0, 'the old app\'s office home says "One-star reviews ' + ones + '"; the records give ' + want.ones90);
});

check('2. point 1, the old app\'s Reviews from the home\'s "One-star reviews": "Last 7 days" as the records give it, and every row dated', async () => {
  const t = OLD || fail('check 1 did not sign the office in to the old app');
  const want = fromRecords();
  await t.press('[data-act="openReviews"]', 'One-star reviews on the old app\'s office home');
  await t.waitFor('document.body.innerText.indexOf("Last 7 days") >= 0', 15000, 'the old app\'s Reviews');
  await sleep(1500);
  const text = squash(await t.eval('document.body.innerText'));
  const n7 = (/Last 7 days\s+(\d+)/.exec(text) || [])[1];
  assert(Number(n7) === want.n7 && want.n7 > 0, 'the old app\'s Reviews says "Last 7 days ' + n7 + '"; the records give ' + want.n7 + ' | ' + J(text.slice(0, 300)));
  const MON = '(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
  const dated = (text.match(new RegExp('\\d{1,2} ' + MON + ', \\d{1,2}:\\d{2} [ap]m · ', 'g')) || []).length;
  const dashed = (text.match(/ — · /g) || []).length;
  assert(dated >= 10 && dashed === 0, 'the old app\'s Reviews rows: ' + dated + ' dated, ' + dashed + ' with "—" for a date | ' + J(text.slice(0, 500)));
  const errs = t.errors.slice(0, 3);
  assert(!errs.length, 'the old app threw: ' + J(errs));
});

check('3. point 2, People: "Find a person" typed while the answer is on its way keeps the words, the cursor and the list, through the redraw', async () => {
  hold();
  try {
    const asks0 = heldAsks(), answers0 = heldAnswers();
    const t = await device('ppl');
    await signIn(t, 'office', K.idOf('office'));
    await go(t, 'people');
    await t.waitFor('document.querySelectorAll("#app .pe-list [data-person]").length > 0 && !!document.querySelector("#app .pe-find input")', 20000, 'the crew list and its Find box');
    await waitHeldAsk(asks0, 'People');
    const all = await count(t, '#app .pe-list [data-person]');
    await t.press('#app .pe-find input', 'the Find a person box');
    await t.type(FIND, 70);
    await sleep(600);
    const mid = await t.eval(BOX('#app .pe-find input'));
    const rowsMid = await count(t, '#app .pe-list [data-person]');
    assert(mid && mid.value === FIND && mid.focused && rowsMid > 0 && rowsMid < all, 'typing did not narrow the list: ' + J(mid) + ', ' + rowsMid + ' of ' + all + ' rows');
    assert(heldAnswers() === answers0, 'the answer arrived before the typing was done, so this proves nothing');
    await release(t, answers0, 'People');
    const end = await t.eval(BOX('#app .pe-find input'));
    const rowsEnd = await count(t, '#app .pe-list [data-person]');
    assert(end && end.value === FIND && end.focused === true && end.at === FIND.length && rowsEnd === rowsMid,
      'the answer arrived while the office typed: just after typing the box was ' + J(mid) + ' over ' + rowsMid + ' rows; after it arrived ' + J(end) + ' over ' + rowsEnd + ' rows');
    // The box let go of: the frame's waiting redraw draws the screen again, and it keeps the words and their people.
    await t.eval('window.__r6brList = document.querySelector("#app .pe-list"); 0');
    await t.press('#app header.apphead h1', 'the page\'s heading');
    await sleep(1500);
    const after = await t.eval(BOX('#app .pe-find input'));
    const rowsAfter = await count(t, '#app .pe-list [data-person]');
    const redrawn = await t.eval('document.querySelector("#app .pe-list") !== window.__r6brList');
    assert(redrawn, 'the screen was not drawn again when the box let go, so this part proves nothing');
    assert(after && after.value === FIND && after.focused === false && rowsAfter === rowsMid,
      'drawn again after the box let go: the box ' + J(after) + ' over ' + rowsAfter + ' rows (it had "' + FIND + '" over ' + rowsMid + ')');
    // A found person, pressed: that person opens.
    const first = await t.eval('(function(){ var e = document.querySelector("#app .pe-list [data-person]"); return e ? { id: e.getAttribute("data-person"), t: (e.innerText || "").replace(/\\s+/g, " ").trim() } : null; })()');
    assert(first && first.t.indexOf(FIND) === 0, 'the first row is not one the words found: ' + J(first));
    await t.press('#app .pe-list [data-person]', 'the first person found');
    await t.waitFor('window.Router && Router.current().id === "people" && Router.current().params && Router.current().params.id === ' + J(first.id), 8000, first.t + ' opened');
    await t.waitFor('!!document.querySelector("#app .pe-detail")', 8000, 'the person\'s page');
    const name = await t.eval('(document.querySelector("#app .pe-detail .greet-hi") || {}).textContent || ""');
    assert(first.t.indexOf(name) === 0 && name.length > 0, 'the press opened "' + name + '", not ' + first.t);
  } finally { letGo(); }
});

let RV = null;
check('4. point 2, Reviews: the search box typed while the answer is on its way keeps the words, the cursor and the rows', async () => {
  hold();
  try {
    const asks0 = heldAsks(), answers0 = heldAnswers();
    const t = await device('rvw');
    RV = t;
    await signIn(t, 'office', K.idOf('office'));
    await go(t, 'reviews');
    await t.waitFor('document.querySelectorAll("#app [data-review]").length > 0 && !!document.querySelector("#app .rv-find input")', 20000, 'the review rows and the search box');
    await waitHeldAsk(asks0, 'Reviews');
    await t.press('#app .rv-find input', 'the search box on Reviews');
    await t.type(SEARCH, 90);
    await sleep(900);
    const mid = await t.eval(BOX('#app .rv-find input'));
    const rowsMid = await count(t, '#app [data-review]');
    assert(mid && mid.value === SEARCH && mid.focused && rowsMid === 1, 'typing did not find the one review: ' + J(mid) + ', ' + rowsMid + ' rows');
    assert(heldAnswers() === answers0, 'the answer arrived before the typing was done, so this proves nothing');
    await release(t, answers0, 'Reviews');
    const end = await t.eval(BOX('#app .rv-find input'));
    const rowsEnd = await count(t, '#app [data-review]');
    assert(end && end.value === SEARCH && end.focused === true && end.at === SEARCH.length && rowsEnd === rowsMid,
      'the answer arrived while the office typed: just after typing the box was ' + J(mid) + ' over ' + rowsMid + ' rows; after it arrived ' + J(end) + ' over ' + rowsEnd + ' rows');
    // And the next letter lands in the box.
    await t.type('e', 0);
    await sleep(700);
    const next = await t.eval(BOX('#app .rv-find input'));
    assert(next && next.value === SEARCH + 'e' && next.focused, 'the next letter did not land in the box: ' + J(next));
  } finally { letGo(); }
});

check('5. point 2, a sheet: "Write what was said" typed while an answer is on its way is untouched by it, and saves', async () => {
  const t = RV || fail('check 4 did not open Reviews');
  // The one review "braked hard" finds (bus 0105: the driver and the conductor), opened; its "Write what was said".
  await t.waitFor('document.querySelectorAll("#app [data-review]").length === 1', 8000, 'the one review found');
  await t.press('#app [data-review]', 'the review of bus ' + REG5);
  await t.waitFor('!!document.querySelector(\'[data-act="rvNote"]\')', 10000, '"Write what was said" on the opened review');
  await t.press('[data-act="rvNote"]', 'Write what was said');
  await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] textarea")', 8000, 'the note sheet');
  await t.press('dialog.ov-sheet[open] textarea', 'the note\'s words');
  await t.type(NOTE1, 25);
  await t.eval('window.__r6brSheet = document.querySelector("dialog.ov-sheet[open]"); window.__r6brTa = document.querySelector("dialog.ov-sheet[open] textarea"); 0');
  hold();
  try {
    const asks0 = heldAsks(), answers0 = heldAnswers();
    await t.eval('CrewRv.get(true); 0');
    await waitHeldAsk(asks0, 'the sheet');
    await t.type(NOTE2, 25);
    await sleep(400);
    assert(heldAnswers() === answers0, 'the answer arrived before the typing was done, so this proves nothing');
    await release(t, answers0, 'the sheet');
  } finally { letGo(); }
  const ta = await t.eval('(function(){ var d = document.querySelector("dialog.ov-sheet[open]"), a = d && d.querySelector("textarea"); return { open: !!d, same: d === window.__r6brSheet && a === window.__r6brTa, value: a ? a.value : null, focused: !!a && document.activeElement === a, at: a ? a.selectionStart : null }; })()');
  assert(ta.open && ta.same && ta.value === NOTE1 + NOTE2 && ta.focused && ta.at === (NOTE1 + NOTE2).length,
    'the note sheet after the answer arrived: ' + J(ta));
  // Who the talk was with (the driver), then Save: the note reaches the server.
  const before = K.srvRows('crewnotes').length;
  await t.press('dialog.ov-sheet[open] input[name="rv-who"][value="' + R.rvCrew.driver + '"]', 'the driver, in the note sheet');
  await t.press('dialog.ov-sheet[open] [data-act="rvNoteSave"]', 'Save in the note sheet');
  const saved = await K.srvWait('the note', () => K.srvRows('crewnotes').find((n) => n.text === NOTE1 + NOTE2));
  assert(saved && saved.crewId === R.rvCrew.driver && K.srvRows('crewnotes').length === before + 1, 'the note the server holds: ' + J(saved));
});

K.run({ independent: true });
