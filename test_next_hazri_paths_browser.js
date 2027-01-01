/* The ways through the crew hazri that cross its sheets, on the assembled app: Chrome against the real server.
 * Spec: docs/v2/plan/crew-hazri-ui.md 3 (paths, the two-sheet rule), 5.6 (focus), 13 (motion) and checks C6, C19, C21.
 * What one sheet draws and writes is that sheet's own test_next_hazri_*.
 *
 *   C6   the crew manager on a 360 by 740 phone: Tonight's Hazri row, the night, a person, "Put somebody on his seat",
 *        and Back. The app's clock turns a minute while the seat picker is open, as it does for anybody who reads it.
 *   C21  the owner on the desk at 1366 by 768, by keyboard alone, from the side bar to a changed mark. Every key is a
 *        real one, given to the page as an input event.
 *   C19  "reduce motion" asked of the browser: nothing of the hazri's fades in or shrinks under a finger.
 *
 * Run: node test_next_hazri_paths_browser.js     (NEXTHZP_PORT unset: a port the system picks)
 * Env: NEXTHZP_ONLY  part of a check's name: the run stops after that check · CHROME_BIN
 *      NEXTHZP_BREAK  the feature broken inside the page, to see the check that covers it go red (no file is edited):
 *        nopage   the seat picker opened without `page`                  (C6)
 *        clock    a running night's board said at the minute it is drawn  (C6)
 *        nofocus  no control gets the cursor back after a redraw          (C21)
 *        motion   the stylesheet's reduced-motion block deleted          (C19)
 *        split    a Leave written in two transactions, half its nights each (the-floor-1)
 * Every login gets a random PIN, never printed. Every name and number here is invented. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const BREAK = process.env.NEXTHZP_BREAK || '';

/* The nights are the server's own (hazri_rules.night_of): a run at 05:00 IST is still the evening before. */
const FIXTURE = `
import hazri_rules
night = hazri_rules.night_of(now)
os.environ["HAZRI_FIRST_NIGHT"] = hazri_rules.add_nights(night, -3)
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
for i in (1, 2):
    rec("buses", "b-hz-%d" % i, {"regNo": "XX00 HZ 000%d" % i, "model": "Test Coach", "status": "active", "odometer": 1000, "company": "Test Company"})
def crew(rid, name, role, bus=None, slot=None):
    rec("drivers", rid, {"name": name, "phone": "9000000001", "crewRole": role, "status": "active", "busId": bus, "driverSlot": slot, "docs": {}, "userId": None})
crew("c-hz-holder", "Test Holder", "driver", "b-hz-1", 1)
crew("c-hz-second", "Test Second", "driver", "b-hz-1", 2)
crew("c-hz-extra", "Test Extra", "driver", "b-hz-1")
crew("c-hz-con", "Test Conductor", "conductor", "b-hz-1")
crew("c-hz-free", "Test Free", "driver")
rec("nightlist", "nl-" + night, {"date": night, "buses": {"b-hz-1": {"running": True}}})
make_user("cm", "Test Crew Manager", "crewmanager")
`;
/* The last three nights stored as the server's night-end stores them, everybody on duty or off and nothing to settle. */
const AFTER = `
c = S.db()
top = c.execute("SELECT MAX(rev) FROM records").fetchone()[0] or 0
for back in (1, 2, 3):
    date = hazri_rules.add_nights(night, -back)
    people = {}
    for cid, seat in (("c-hz-holder", "d1"), ("c-hz-second", "d2"), ("c-hz-con", "con")):
        people[cid] = {"mark": "duty", "rests": "end", "busId": "b-hz-1", "seat": seat}
    for cid in ("c-hz-extra", "c-hz-free"):
        people[cid] = {"mark": "off", "rests": "none"}
    S._upsert_record(c, "hazri", "hn-" + date, {"id": "hn-" + date, "night": date, "rules": 1, "entries": [], "people": people,
        "items": [], "list": ["b-hz-1"], "listSet": True, "buses": {"b-hz-1": {"reg": "XX00 HZ 0001", "checks": []}},
        "busCounts": {"noGate": 1, "emptySeat": 0}}, now, top + back)
c.commit()
c.close()
`;
const K = kit({ prefix: 'NEXTHZP', tag: 'hzp', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { assert, sleep } = K;
const json = (v) => JSON.stringify(v);

async function signedIn(uid, w, h) {
  const t = await K.device('hzp');
  await t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise */
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.setItem("v2SyncUrl", location.origin); } catch (e) {}' });
  await t.goto('/next/');
  await t.waitFor('!!document.querySelector(\'.si [data-act="start"], .si [data-act="face"]\')', 30000, 'the sign-in');
  if (await t.eval('!!document.querySelector(\'.si [data-act="start"]\')')) await t.press('.si [data-act="start"]', 'start');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await t.waitFor('!!document.querySelector(\'' + face + ', .si [data-act="all"]\')', 20000, 'the faces');
  if (!(await t.eval('!!document.querySelector(\'' + face + '\')'))) await t.press('.si [data-act="all"]', 'everybody');
  await t.press(face, 'the face');
  await t.waitFor('!!document.querySelector(".si-pad")', 10000, 'the PIN pad');
  for (const d of K.pinOf(uid)) await t.press('.si-pad [data-act="key"][data-args="' + d + '"]', 'a key');
  await t.waitFor('(function(){ var f = document.querySelector("#frame"); if (!f || f.hidden) return false; try { var r = Session.replica(); return !!r && !r.filling && r.complete; } catch (e) { return false; } })()', 90000, 'the first copy');
  await t.waitFor('(function(){ Cache.load(NextHazri.STORES); return (S.cache.hazri || []).length >= 3; })()', 30000, 'the stored nights');
  return t;
}

/* every sheet on the phone, bottom first, with whether it is a page and whether a finger can reach it */
const LAYERS = '(function(){ return Array.prototype.map.call(document.querySelectorAll(".k-sheet"), function (e) {'
  + ' var t = e.querySelector(".k-sheet-title"), r = t.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);'
  + ' return { name: e.getAttribute("data-sheet"), page: e.classList.contains("k-page"), inert: e.hasAttribute("inert"),'
  + '   z: Number(getComputedStyle(e).zIndex) || 0, takes: !!hit && e.contains(hit) }; })'
  + ' .sort(function (a, b) { return a.z - b.z; }); })()';

const NAMES = 'JSON.stringify(Array.prototype.map.call(document.querySelectorAll(".k-sheet"), function (e) { return e.getAttribute("data-sheet"); }))';
async function layers(t, names, step) {
  const end = Date.now() + 8000;
  for (;;) {
    const open = JSON.parse(await t.eval(NAMES));
    if (open.length === names.length && open[open.length - 1] === names[names.length - 1]) break;
    assert(Date.now() < end, step + ': the sheets open are ' + json(open) + ', not ' + json(names));
    await sleep(150);
  }
  await sleep(500);
  const got = await t.eval(LAYERS);
  assert(json(got.map((l) => l.name)) === json(names), step + ': the sheets are ' + json(got));
  assert(got.filter((l) => !l.page).length <= 2, step + ': more than two sheets that are not pages: ' + json(got));
  got.forEach((l, i) => {
    const top = i === got.length - 1;
    assert(top ? !l.inert : l.inert, step + ': ' + l.name + (top ? ' on top is inert' : ' under another still takes taps'));
    if (!top) assert(!l.takes, step + ': a finger reaches ' + l.name + ' under another');
  });
  return got;
}

/* the person's night as a reader has it: what it says, how far it is scrolled, and where the cursor is */
const SEEN = '(function(){ var s = document.querySelector(\'.k-sheet[data-sheet="hazriPerson"]\'); if (!s) return null;'
  + ' var a = document.activeElement; return { title: s.querySelector(".k-sheet-title").textContent, sub: (s.querySelector(".k-sheet-sub") || {}).textContent,'
  + ' body: s.querySelector(".k-sheet-body").innerText, scroll: s.querySelector(".k-sheet-body").scrollTop,'
  + ' cursor: a && s.contains(a) ? a.getAttribute("data-act") : null }; })()';

/* ================================================================= C6 */

K.check('C6 Tonight, the night, a person, "Put somebody on his seat": two sheets at most, the top one alone takes taps, Back is the night as it was', async () => {
  const t = await signedIn(K.idOf('cm'), 360, 740);
  const night = await t.eval('NextHazri.nightOf(Sync.now())');
  /* he did not come, and is still on his seat: the one state in which a person's night offers the seat to somebody */
  await t.eval('NextHazri.write(App.context(false), { crewId: "c-hz-holder", date: ' + json(night) + ', mark: "absent" }).then(function () { Session.redraw(); return true; })');
  await t.waitFor('!!document.querySelector(\'[data-control="hazri-night"]\')', 20000, 'the Hazri row on Tonight');
  if (BREAK === 'nopage') {
    await t.eval('(function(){ var reg = App.registry().sheets, was = reg.seatPicker; reg.seatPicker = function (a, ctx) { var b = {}, k; for (k in a) if (k !== "page") b[k] = a[k]; return was(b, ctx); }; return true; })()');
  }
  if (BREAK === 'clock') {        // the board of a night still running said at the minute it is drawn, as it was until 27 Dec
    await t.eval('(function(){ var was = NextHazri.night; NextHazri.night = function (c, d, now) { var n = was.apply(this, arguments);'
      + ' (n.items || []).forEach(function (i) { if (i.kind === "seated" && !i.facts.gate && i.facts.readAt === null) i.facts.readAt = now; }); return n; }; return true; })()');
  }
  await sleep(600);
  await t.press('[data-control="hazri-night"]', 'Tonight\'s Hazri row');
  await layers(t, ['hazriNight'], 'the night');
  await t.press('.k-sheet[data-sheet="hazriNight"] [data-act="hzPerson"][data-args="c-hz-holder"]', 'his row');
  await layers(t, ['hazriNight', 'hazriPerson'], 'the person');
  await t.waitFor('!!document.querySelector(\'[data-act="hzPutSeat"]\')', 8000, '"Put somebody on his seat"');
  await t.eval('document.querySelector(\'[data-act="hzPutSeat"]\').scrollIntoView({ block: "center" }); true');
  await sleep(400);
  const was = await t.eval(SEEN);

  const asItWas = async (how) => {
    await layers(t, ['hazriNight', 'hazriPerson'], 'after ' + how);
    const is = await t.eval(SEEN);
    ['title', 'sub', 'body'].forEach((k) => assert(is[k] === was[k], 'after ' + how + ' the ' + k + ' changed: ' + json([was[k], is[k]])));
    assert(Math.abs(is.scroll - was.scroll) <= 1, 'after ' + how + ' the scroll went from ' + was.scroll + ' to ' + is.scroll);
  };
  /* Somebody reads the list of who could take the seat, and a minute turns meanwhile. The app's clock (Sync.now, which
     every sheet reads) goes a minute on, or back where on would end the night. Until 27 Dec the person's night said
     "On the board at 21:43" with the minute it was drawn: Back drew it again saying 21:44, the body was made anew, and
     the cursor left "Put somebody on his seat" for the page. Red only when a real minute turned between the two reads
     (CI on 2f7fa3d); now every run. */
  const minuteOn = '(function(){ var was = Sync.now, d = NextHazri.nightOf(was() + 60000) === NextHazri.nightOf(was()) ? 60000 : -60000;'
    + ' Sync.now = function () { return was() + d; }; return d; })()';
  const seat = async () => {
    await t.press('[data-act="hzPutSeat"]', 'put somebody on his seat');
    await t.waitFor('!!document.querySelector("#fl-sp-body")', 8000, 'the seat picker');
    const got = await layers(t, ['hazriNight', 'hazriPerson', 'seatPicker'], 'the seat picker');
    assert(got[2].page, 'the seat picker is not a page: ' + json(got));
    assert(Math.abs(await t.eval(minuteOn)) === 60000, 'the app\'s clock did not move');
    await sleep(300);
  };
  await seat();
  await t.eval('history.back(); true');                       // the phone's Back
  await asItWas('the phone\'s Back');
  await seat();
  await t.press('.k-sheet[data-sheet="seatPicker"] .k-pageback', 'the page\'s back row');
  await asItWas('the page\'s back row');
  assert((await t.eval(SEEN)).cursor === 'hzPutSeat', 'the cursor did not go back to "Put somebody on his seat"');
  await t.close();
});

/* ================================================================= C21 */

const AT = '(function(){ var a = document.activeElement; if (!a || a === document.body) return "the page itself";'
  + ' return a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") + (a.getAttribute("data-act") ? "[" + a.getAttribute("data-act") + " " + a.getAttribute("data-args") + "]" : "." + String(a.className).split(" ")[0]); })()';

/* Tab until the cursor is on `sel`, as somebody without a mouse gets there. */
async function tabTo(t, sel, what) {
  const on = '!!(document.activeElement && document.activeElement.matches(' + json(sel) + '))';
  const seen = [];
  for (let i = 0; i < 160; i++) {
    if (await t.eval(on)) return;
    await t.tab();
    seen.push(await t.eval(AT));
  }
  assert(false, 'Tab never reached ' + what + ' (' + sel + '); the last places: ' + seen.slice(-12).join(' | '));
}
const stays = async (t, sel, after) => {
  await sleep(600);
  assert(await t.eval('!!(document.activeElement && document.activeElement.matches(' + json(sel) + '))'),
    'after ' + after + ' the cursor is on ' + (await t.eval(AT)) + ', not ' + sel);
};
const pane = (name) => '.dk-detail .dk-d[data-sheet="' + name + '"]';
const paneIs = (t, name) => t.waitFor('!!document.querySelector(' + json(pane(name)) + ')', 10000, name + ' in the pane');

K.check('C21 on the desk by keyboard alone: the month, a person, a night, a mark, a reason, Save, and the night shows it', async () => {
  const t = await signedIn('u-owner', 1366, 768);
  if (BREAK === 'nofocus') {
    /* kit.js keepPlace gives the cursor back only to a control the keyboard reached: told that none was, it restores nothing */
    await t.eval('(function(){ var was = Element.prototype.matches; Element.prototype.matches = function (s) { return s === ":focus-visible" ? false : was.call(this, s); }; return true; })()');
  }
  const when = await t.eval('(function(){ var n = NextHazri.nightOf(Sync.now()), y = NextHazri.nightOf(NextHazri.nightBounds(n).start - 3600000); return { night: y, older: y.slice(0, 7) !== n.slice(0, 7) }; })()');

  await tabTo(t, '.dk-side [data-args="people"]', 'People in the side bar');
  await t.enter();
  await t.waitFor('!!document.querySelector(\'[data-control="hazri-month"]\')', 10000, 'the row "Hazri for the month"');
  await tabTo(t, '[data-control="hazri-month"]', '"Hazri for the month"');
  await t.enter();
  await paneIs(t, 'hazriMonth');
  /* on the first night of a month the last night that ended is in the month before */
  if (when.older) {
    await tabTo(t, pane('hazriMonth') + ' [data-act="hzPrev"]', 'the month before');
    await t.enter();
  }
  const row = pane('hazriMonth') + ' [data-act="hzPm"][data-args="c-hz-second"]';
  await t.waitFor('!!document.querySelector(' + json(row) + ')', 10000, 'his row in the month');
  await tabTo(t, row, 'his row');
  await t.enter();
  await paneIs(t, 'hazriPersonMonth');
  const nightRow = pane('hazriPersonMonth') + ' [data-act="hzNight"][data-args="' + when.night + '"]';
  await t.waitFor('!!document.querySelector(' + json(nightRow) + ')', 10000, 'the night in his month');
  await tabTo(t, nightRow, 'the night');
  await t.enter();
  await paneIs(t, 'hazriPerson');
  const mark = pane('hazriPerson') + ' [data-act="hzMark"][data-args="absent"]';
  await t.waitFor('!!document.querySelector(' + json(mark) + ')', 10000, 'the mark rows');
  assert((await t.eval('document.querySelector(' + json(pane('hazriPerson') + ' .hz-now-m') + ').textContent')) === 'On duty', 'he was not On duty to begin with');
  await tabTo(t, mark, 'Absent');
  await t.enter();
  /* the night has ended, so the sheet is drawn again with a reason box: the cursor stays on the mark it was on */
  await t.waitFor('!!document.querySelector("#hz-why")', 8000, 'the reason box');
  await stays(t, mark, 'choosing the mark');
  await tabTo(t, '#hz-why', 'the reason box');
  await t.type('Test reason', 20);
  const save = pane('hazriPerson') + ' [data-act="hzSave"]';
  await tabTo(t, save, 'Save');
  await t.enter();

  const got = await K.srvWait('the mark', () => { const m = K.srvRows('hazri').filter((r) => r.crewId === 'c-hz-second' && r.night === when.night); return m.length && m; });
  assert(got.length === 1 && got[0].mark === 'absent' && got[0].reason === 'Test reason', 'the server holds ' + json(got));
  await t.waitFor('(function(){ var s = document.querySelector(' + json(pane('hazriPerson')) + '); return !!s && s.querySelector(".hz-now-m").textContent === "Absent" && !s.querySelector("#hz-why"); })()',
    10000, 'his night, reading Absent');
  await t.close();
});

/* ================================================================= C19 */

const STYLE = (sel) => '(function(){ var e = document.querySelector(' + json(sel) + '), s = getComputedStyle(e); return { transform: s.transform, animation: s.animationName }; })()';

/* The finger held down on an answer, read, then slid off before it lifts, so that nothing is answered. */
async function held(t, sel) {
  const p = await t.at('document.querySelector(' + json(sel) + ')', 'an answer');
  await sleep(500);
  const at = await t.aimed('document.querySelector(' + json(sel) + ')');
  await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x || p.x, y: at.y || p.y });
  await t.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: at.x, y: at.y, button: 'left', buttons: 1, clickCount: 1 });
  await sleep(500);
  assert(await t.eval('document.querySelector(' + json(sel) + ').matches(":active")'), 'the answer is not being pressed');
  const got = await t.eval(STYLE(sel));
  await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2, button: 'left', buttons: 1 });
  await t.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(200);
  return got;
}

K.check('C19 reduce motion: what fades in (.hz-in) has no animation, and an answer held down (.hz-a) does not shrink', async () => {
  const t = await signedIn(K.idOf('cm'), 360, 740);
  const night = await t.eval('NextHazri.nightOf(Sync.now())');
  if (BREAK === 'motion') {
    const n = await t.eval('(function(){ var n = 0; Array.prototype.forEach.call(document.styleSheets, function (s) { if (!/hazri\\.css/.test(s.href || "")) return;'
      + ' for (var i = s.cssRules.length - 1; i >= 0; i--) if (/prefers-reduced-motion/.test(s.cssRules[i].conditionText || "")) { s.deleteRule(i); n++; } }); return n; })()');
    assert(n === 1, 'the break deleted ' + n + ' blocks');
  }
  const reduce = (on) => t.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] });
  const card = '.k-sheet[data-sheet="hazriNight"] .hz-item .hz-a';
  /* Leave on a night that is running draws "Leave until", which fades in */
  const until = '.k-sheet[data-sheet="hazriPerson"] .hz-until.hz-in';
  await t.eval('NextHazri.write(App.context(false), { crewId: "c-hz-free", date: ' + json(night) + ', mark: "leave" }).then(function () { return true; })');
  const read = async () => {
    await t.eval('App.context(false).open("hazriNight", { date: ' + json(night) + ' }); true');
    await t.waitFor('!!document.querySelector(' + json(card) + ')', 10000, 'an item with answers (the extra driver)');
    await sleep(600);
    const answer = await held(t, card);
    await t.eval('App.context(false).open("hazriPerson", { crewId: "c-hz-free", date: ' + json(night) + ' }); true');
    await t.waitFor('!!document.querySelector(' + json(until) + ')', 10000, '"Leave until"');
    const fade = await t.eval(STYLE(until));
    for (let i = 0; i < 2; i++) { await t.eval('Kit.sheet.close(); true'); await sleep(500); }
    await t.waitFor('!document.querySelector(".k-sheet")', 8000, 'the sheets closed');
    return { answer, fade };
  };
  /* with motion allowed both move, or the reading below would prove nothing */
  await reduce(false);
  const moving = await read();
  assert(/^matrix\(0\.97/.test(moving.answer.transform) && moving.fade.animation === 'hz-in', 'with motion allowed: ' + json(moving));
  await reduce(true);
  assert(await t.eval('matchMedia("(prefers-reduced-motion: reduce)").matches'), 'the browser was not told to reduce motion');
  const still = await read();
  assert(still.answer.transform === 'none', 'the answer still moves under the finger: ' + still.answer.transform);
  assert(still.fade.animation === 'none', '"Leave until" still animates: ' + still.fade.animation);
  await t.close();
});

/* ================================================================= the-floor-1 and the-floor-3 */

/* A Leave until a far date is one act. Night by night it was a transaction and a whole read of the store again for each
 * night: a power cut part way kept the first nights only, and the PC answered late for seconds after (61 nights: 63 reads
 * of the store, long tasks summing 6.3 s at 6x). Counted with no signal, so that no pull writes the store meanwhile.
 *
 * What is counted is the transactions that carry the Leave's own entries, not every readwrite transaction over hazri
 * while the check looks. The store has other writers, and one of them is not a pull: the housekeeping prune
 * (Cache.prune, 8 s after the page starts, next/session.js) is a readwrite transaction over hazri, and on a loaded box it
 * fell inside the 3 s this check waits. That was every red run of "readwrite transactions over hazri for the Leave: 2"
 * (27 Dec 2026, 8 of 26 at 16 suites at once, the page keeping each transaction's stack: DB.putMany for the Leave, then
 * DB.pruneBefore from Cache.prune 2.2 to 3.0 s later); the Leave was one transaction in all 40 runs. So the prune is run
 * here beside the Leave every time, and the check holds with it there: counted the old way, it is red on every run. */
K.check('a Leave of 31 nights is one transaction and one read of the store again, and all 31 go out', async () => {
  const t = await signedIn(K.idOf('cm'), 360, 740);
  const night = await t.eval('NextHazri.nightOf(Sync.now())');
  const until = await t.eval('NextHazri.nightOf(NextHazri.nightBounds(' + json(night) + ').start + 30 * 86400000 + 3600000)');
  await t.send('Network.enable');
  await t.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await t.waitFor('navigator.onLine === false', 5000, 'no signal');
  await sleep(500);
  /* every readwrite transaction over hazri, each with the ids put into hazri on it */
  await t.eval('(function(){ var c = window.__hzc = { txs: [], reads: 0 }, tx = IDBDatabase.prototype.transaction, put = IDBObjectStore.prototype.put, all = DB.all;'
    + ' IDBDatabase.prototype.transaction = function (names, mode) { var x = tx.apply(this, arguments);'
    + ' if (mode === "readwrite" && [].concat(names).indexOf("hazri") >= 0) { x.__hzc = []; c.txs.push(x.__hzc); } return x; };'
    + ' IDBObjectStore.prototype.put = function (v) { if (this.name === "hazri" && this.transaction.__hzc) this.transaction.__hzc.push(v && v.id); return put.apply(this, arguments); };'
    + ' DB.all = function (s) { if (s === "hazri") c.reads++; return all.apply(this, arguments); }; return true; })()');
  if (BREAK === 'split') {
    await t.eval('(function(){ var many = DB.putMany; DB.putMany = function (list) { if (list.length < 2) return many.apply(DB, arguments);'
      + ' var h = Math.ceil(list.length / 2); return many.call(DB, list.slice(0, h)).then(function () { return many.call(DB, list.slice(h)); }); }; return true; })()');
  }
  await t.eval('Promise.all([NextHazri.writeLeave(App.context(false), "c-hz-free", ' + json(night) + ', ' + json(until) + '), Cache.prune()]).then(function () { return true; })');
  await sleep(3000);
  const c = await t.eval('window.__hzc');
  const ids = await t.eval('S.cache.hazri.filter(function (r) { return r.crewId === "c-hz-free" && r.mark === "leave" && r.until === ' + json(until) + '; })'
    + '.map(function (r) { return r.id; })');
  assert(ids.length === 31, 'the nights of the Leave on the device: ' + ids.length);
  const carried = c.txs.filter((put) => put.some((id) => ids.indexOf(id) >= 0));
  assert(carried.length === 1, 'readwrite transactions over hazri that carry the Leave: ' + carried.length + ' (its nights in each: '
    + json(carried.map((put) => put.filter((id) => ids.indexOf(id) >= 0).length)) + ')');
  assert(ids.every((id) => carried[0].indexOf(id) >= 0), 'nights of the Leave not in its transaction: ' + ids.filter((id) => carried[0].indexOf(id) < 0).length);
  assert(c.txs.length >= 2, 'the prune opened no readwrite transaction over hazri beside the Leave: ' + c.txs.length + ' in all');
  assert(c.reads <= 2, 'whole reads of the hazri store after it: ' + c.reads);
  const listed = await t.eval('Sync.pendingIds("hazri")');
  assert(ids.every((id) => listed.indexOf(id) >= 0), 'not all 31 are listed to send: ' + ids.filter((id) => listed.indexOf(id) < 0).length + ' missing');
  await t.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  await t.waitFor('(function(){ var l = Sync.pendingIds("hazri"); return ' + json(ids) + '.every(function (id) { return l.indexOf(id) < 0; }); })()', 30000, 'the 31 nights sent');
  await t.close();
});

K.run({ independent: true });
