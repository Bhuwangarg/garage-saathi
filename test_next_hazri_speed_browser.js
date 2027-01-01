/* The crew hazri's speed budgets on a crew bank the size of the real one with a year behind it: Chrome against the real
 * server, the processor slowed six times for the office's Core 2 Duos.
 * Spec: docs/v2/plan/crew-hazri-ui.md 15 (method, budgets B1 to B8) and check C4; crew-hazri-ux.md 6.
 *
 * THE FIXTURE: 164 people (107 drivers, 57 conductors) on 55 buses, and the 365 nights before tonight stored as the
 * server's night-end stores them (59,860 marks less the unrecorded), in the server's own records table. A night is On
 * duty 70%, Off 19%, Leave 5%, Absent 4.5% and To settle 1.5% (2 or 3 items); every 37th person has 9 nights of each
 * month not recorded. The phone is sent the 70 days the live server sends; B7 is given the whole year.
 *
 * A FIGURE is the fastest of five after one warm-up, from the tap to the next frame (requestAnimationFrame, then a task).
 * It is judged only while the machine's load is under 6 (the house rule, test_next_changelog_browser.js): otherwise it
 * is printed and said not to be judged. What a draw must hold (164 rows, 3 cards) is asserted whatever the load.
 * Two checks compare rather than take one figure (UI 15): B3 is also taken less the kit opening an empty sheet over the
 * same month, and B8 is the median of 24 differences between a pair taken one after the other.
 *
 * Run: node test_next_hazri_speed_browser.js     (NEXTHZS_PORT unset: a port the system picks)
 * Env: NEXTHZS_ONLY  part of a check's name: the run stops after that check · CHROME_BIN
 *      NEXTHZS_BREAK     the feature slowed or changed inside the page, to see a budget go red (no file is edited):
 *        cv     the rows' content-visibility taken off (B1: the figure doubles. B4 does not go red by it: on the desk the
 *               scroll is faster without it)
 *        slow   work added where B3, B4, B5, B6 and B8 look: in the person month's draw, at each scroll, at an answer, at
 *               the question, in the duty nights row
 * Every login gets a random PIN, never printed. Every name and number here is invented. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const os = require('os');
const kit = require('./v2_browser_kit.js');

const BREAK = process.env.NEXTHZS_BREAK || '';
const PEOPLE = 164, NIGHTS = 365, RATE = 6, BUSY = 6;

const FIXTURE = `
import hazri_rules
night = hazri_rules.night_of(now)
os.environ["HAZRI_FIRST_NIGHT"] = hazri_rules.add_nights(night, -${NIGHTS})
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
for b in range(1, 56):
    rec("buses", "b-hz-%02d" % b, {"regNo": "XX00 HZ %04d" % b, "model": "Test Coach", "status": "active", "odometer": 1000, "company": "Test Company"})
CREW = []
for i in range(1, ${PEOPLE} + 1):
    driver = i <= 107
    bus, seat = None, None
    if driver and i <= 106:
        bus, seat = "b-hz-%02d" % ((i + 1) // 2), "d1" if i % 2 else "d2"
    if not driver and i - 107 <= 53:
        bus, seat = "b-hz-%02d" % (i - 107), "con"
    cid = "c-hz-%03d" % i
    CREW.append((i, cid, bus, seat))
    rec("drivers", cid, {"name": "Test %s %03d" % ("Driver" if driver else "Conductor", i), "phone": "9000000001",
        "crewRole": "driver" if driver else "conductor", "status": "active", "busId": bus,
        "driverSlot": {"d1": 1, "d2": 2}.get(seat), "docs": {}, "userId": None})
rec("nightlist", "nl-" + night, {"date": night, "buses": dict(("b-hz-%02d" % b, {"running": True, "at": now - 1000}) for b in range(1, 54))})
make_user("cm", "Test Crew Manager", "crewmanager")
`;
/* Person i on the night \`back\` nights ago takes one of 200 places by a fixed sum: 140 On duty, 38 Off, 10 Leave and
 * 9 Absent are UI 15's 70, 19, 5 and 4.5 per cent; the 1.5 To settle is 2 items on an odd night and 3 on an even one. */
const AFTER = `
c = S.db()
top = c.execute("SELECT MAX(rev) FROM records").fetchone()[0] or 0
for back in range(1, ${NIGHTS} + 1):
    date = hazri_rules.add_nights(night, -back)
    asked = set(1 + (back * 7 + k * 41) % ${PEOPLE} for k in range(3 if back % 2 == 0 else 2))
    people, items = {}, []
    for i, cid, bus, seat in CREW:
        if i % 37 == 0 and int(date[8:]) <= 9:
            continue
        place = (i * 37 + back * 13) % 197
        mark = "duty" if place < 140 else "off" if place < 178 else "leave" if place < 188 else "absent"
        on = bus or "b-hz-54"
        if i in asked:
            people[cid] = {"mark": "off", "rests": "none", "item": "over:" + cid}
            items.append({"id": "over:" + cid, "kind": "over", "crewId": cid, "ref": {"busId": on}, "answers": [
                {"effects": [{"crewId": cid, "mark": "off"}]},
                {"effects": [{"crewId": cid, "mark": "duty", "busId": on, "seat": "extra"}]}]})
        elif mark == "duty":
            people[cid] = {"mark": "duty", "rests": "end", "busId": on, "seat": seat}
        else:
            people[cid] = {"mark": mark, "rests": "none"}
    S._upsert_record(c, "hazri", "hn-" + date, {"id": "hn-" + date, "night": date, "rules": 1,
        "endAt": hazri_rules.night_end(date), "entries": [], "people": people, "items": items,
        "list": ["b-hz-%02d" % b for b in range(1, 54)], "listSet": True,
        "buses": dict(("b-hz-%02d" % b, {"reg": "XX00 HZ %04d" % b, "checks": []}) for b in range(1, 54)),
        "busCounts": {"noGate": 53, "emptySeat": 0}}, now, top + back)
c.commit()
c.close()
`;
const K = kit({ prefix: 'NEXTHZS', tag: 'hzs', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { assert, sleep } = K;
const json = (v) => JSON.stringify(v);
const load = () => os.loadavg()[0];
const PHONE = [360, 740], DESK = [1366, 768];
const FIGURES = [], UNJUDGED = [];

/* ================================================================= the measuring */

/* In the page. timed(act, done): from just before `act` to the frame after `done` first says so, asked when the page's
 * DOM has changed, and then a task. A draw that is made in the tap's own task is done at once. */
const TOOLS = 'window.__hz = { timed: function (act, done) { return new Promise(function (ok, no) {'
  + ' var seen = false, mo = null, t0 = 0, late = setTimeout(function () { if (mo) mo.disconnect(); no(new Error("nothing was drawn in 20 s")); }, 20000);'
  + ' var look = function () { if (seen || !done()) return; seen = true; if (mo) mo.disconnect(); clearTimeout(late);'
  + '   requestAnimationFrame(function () { setTimeout(function () { ok(performance.now() - t0); }, 0); }); };'
  + ' mo = new MutationObserver(look); mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });'
  /* from the start of a frame, so that the wait for the next one is not a matter of when the check happened to ask */
  + ' requestAnimationFrame(function () { setTimeout(function () { t0 = performance.now(); try { act(); } catch (e) { no(e); return; } look(); }, 0); }); }); },'
  + ' one: function (s) { return document.querySelector(s); }, all: function (s) { return document.querySelectorAll(s).length; },'
  + ' top: function (n) { var d = document.querySelector(\'.dk-d[data-sheet="\' + n + \'"]\'); if (d) return d; var s = document.querySelectorAll(".k-sheet"); var l = s[s.length - 1]; return l && l.getAttribute("data-sheet") === n ? l : null; } }; true';

let phone = null, desk = null;
async function signedIn(uid, vp) {
  const t = await K.device('hzs');
  await t.send('Emulation.setDeviceMetricsOverride', { width: vp[0], height: vp[1], deviceScaleFactor: 1, mobile: false });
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
  await t.waitFor('(function(){ var f = document.querySelector("#frame"); if (!f || f.hidden) return false; try { var r = Session.replica(); return !!r && !r.filling && r.complete; } catch (e) { return false; } })()', 180000, 'the first copy');
  /* the two months the checks draw are on the device before anything is timed */
  await t.waitFor('(function(){ Cache.load(NextHazri.STORES); if (!(S.cache.hazri && S.cache.hazri.length)) return false; var n = NextHazri.nightOf(Sync.now()), p = NextHazri.nightOf(NextHazri.nightBounds(n.slice(0, 7) + "-01").start - 3600000);'
    + ' return NextHazri.month(S.cache, p.slice(0, 7), Sync.now()).state === "ok" && NextHazri.month(S.cache, n.slice(0, 7), Sync.now()).state === "ok"; })()', 180000, 'two months of nights');
  await t.eval(TOOLS);
  if (BREAK === 'slow') {
    /* wall-clock waits, which the processor's throttle does not stretch */
    await t.eval('(function(){ var wait = function (ms) { var end = performance.now() + ms; while (performance.now() < end) {} };'
      + ' var slow = function (o, k, ms, only) { var was = o[k]; o[k] = function (a) { if (!only || a === only) wait(ms); return was.apply(this, arguments); }; };'
      + ' slow(NextHazri, "answer", 150); slow(NextHazriUi, "askWhy", 80); slow(App, "slotRows", 60, "personHazri");'
      + ' var reg = App.registry().sheets, pm = reg.hazriPersonMonth; reg.hazriPersonMonth = function () { wait(100); return pm.apply(this, arguments); };'
      + ' document.addEventListener("scroll", function () { wait(80); }, true); return true; })()');
  }
  if (BREAK === 'cv') {
    await t.eval('(function(){ var s = document.createElement("style"); s.textContent = ".hz-mrow { content-visibility: visible !important; }"; document.head.appendChild(s); return true; })()');
  }
  await sleep(1500);
  return t;
}
/* The phone and the desk, each signed in once: a second copy of 70 nights takes longer than any figure here. */
const onPhone = async () => phone || (phone = await signedIn('u-owner', PHONE));
const onDesk = async () => desk || (desk = await signedIn('u-owner', DESK));

/* The fastest of five after one warm-up, the processor slowed six times. `ready` puts the page back where the draw starts
 * from, untimed and at full speed; `run` is an expression for a promise of ms. */
async function measure(t, o) {
  const got = [];
  await t.send('Page.bringToFront');
  for (let i = 0; i <= 5; i++) {
    if (o.ready) await o.ready(i);
    await sleep(350);
    await t.throttle(RATE);
    let ms;
    try { ms = await t.eval(typeof o.run === 'function' ? o.run(i) : o.run); } finally { await t.throttle(1); }
    if (o.after) await o.after(i);
    if (i) got.push(ms);
  }
  return got;
}
const show = (v) => v.toFixed(1);
/* One figure against its budget, at the load it was taken under. */
function judge(id, what, ms, budget, all) {
  const l = load();
  const line = id + ' ' + what + ': ' + show(ms) + ' ms (budget ' + budget + '; runs ' + all.map(show).join(', ') + '; load ' + l.toFixed(1) + ')';
  FIGURES.push(line);
  console.log('      ' + line);
  if (l >= BUSY) { UNJUDGED.push(id + ' ' + what); console.log('      not judged: the machine is too busy (load ' + l.toFixed(1) + ')'); return null; }
  return ms <= budget ? null : line;
}
const best = (id, what, got, budget) => judge(id, what, Math.min.apply(null, got), budget, got);
const none = (bad) => { const b = bad.filter(Boolean); assert(!b.length, 'over budget: ' + b.join(' | ')); };

const closeAll = async (t) => {
  if (await t.eval('App.isDesk()')) {
    for (const place of ['inbox', 'today']) { await t.eval('document.querySelector(\'.dk-side [data-args="' + place + '"]\').click(); true'); await sleep(250); }
  } else {
    for (let i = 0; i < 4 && await t.eval('!!document.querySelector(".k-sheet")'); i++) { await t.eval('Kit.sheet.close(); true'); await sleep(450); }
  }
  await t.waitFor('!document.querySelector(".k-sheet, .dk-d[data-sheet]")', 8000, 'no sheet open');
};
const open = (name, args) => 'App.context(App.isDesk()).open(' + json(name) + ', ' + json(args) + ')';

/* the months, and a night of the month before with 3 items (an even number of nights back, after its 9th day) */
const dates = (t) => t.eval('(function(){ var n = NextHazri.nightOf(Sync.now()), day = function (k) { return new Date(Date.parse(n + "T00:00:00Z") - k * 86400000).toISOString().slice(0, 10); };'
  + ' for (var back = 2; back < 62; back += 2) { var d = day(back); if (d.slice(0, 7) < n.slice(0, 7) && Number(d.slice(8)) > 10) return { night: n, ym: n.slice(0, 7), prev: d.slice(0, 7), three: d, after: day(back - 1) }; } return null; })()');

/* ================================================================= B7: the model, from a year */

K.check('B7 NextHazri.month built for one month from a year of stored marks', async () => {
  const t = await onPhone();
  const year = K.srvRows('hazri');
  const marks = year.reduce((n, r) => n + Object.keys(r.people || {}).length, 0);
  assert(year.length >= NIGHTS && marks > 58000, 'the server holds ' + year.length + ' records and ' + marks + ' marks');
  const d = await dates(t);
  await t.eval('window.__year = ' + json(year) + '; true');
  console.log('      ' + year.length + ' stored nights, ' + marks + ' marks; the month is ' + d.prev);
  const calls = [];
  const got = await measure(t, {
    /* a new array each time, as after a sync: what the model remembers about the old one does not count */
    ready: () => t.eval('window.__cache = {}; NextHazri.STORES.forEach(function (n) { window.__cache[n] = S.cache[n] || []; }); window.__cache.hazri = window.__year.slice(); true'),
    run: '(function(){ return window.__hz.timed(function () { var a = performance.now(); window.__month = NextHazri.month(window.__cache, ' + json(d.prev) + ', Sync.now()); window.__call = performance.now() - a; }, function () { return true; }); })()',
    after: async (i) => { if (i) calls.push(await t.eval('window.__call')); }
  });
  const built = await t.eval('({ state: window.__month.state, people: window.__month.people.length })');
  assert(built.state === 'ok' && built.people === PEOPLE, 'the month built is ' + json(built));
  await t.eval('window.__year = window.__cache = window.__month = null; true');
  console.log('      B7 the call alone, without the wait for the frame: ' + show(Math.min.apply(null, calls)) + ' ms');
  none([best('B7', 'the month model from a year, to the next frame', got, 50)]);
});

/* ================================================================= B1: the month stepped */

/* §15's B1 has "the model already built". The app builds it at every draw, so two figures are taken: with each month's
 * model kept, which is what B1 judges, and as the app is, the wait a person has, which is printed. */
async function monthStepped(t, where) {
  await closeAll(t);
  const d = await dates(t);
  await t.eval(open('hazriMonth', { ym: d.ym }) + '; true');
  await t.waitFor('document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 30000, 'the month');
  const title = '((document.querySelector(\'[data-sheet="hazriMonth"] .hz-bn\') || {}).textContent)';
  const names = await t.eval('[NextHazriUi.monthName(' + json(d.ym) + '), NextHazriUi.monthName(' + json(d.prev) + ')]');
  const step = (act, name) => 'window.__hz.timed(function () { document.querySelector(\'[data-sheet="hazriMonth"] [data-act="' + act + '"]\').click(); },'
    + ' function () { return ' + title + ' === ' + json(name) + ' && window.__hz.all(".hz-mrow") === ' + PEOPLE + '; })';
  const both = async () => {
    const got = [];
    /* there and back: both months are stepped to, and each step is a figure */
    const back = await measure(t, { run: step('hzPrev', names[1]), after: () => t.eval(step('hzNext', names[0])) });
    const on = await measure(t, { ready: () => t.eval(step('hzPrev', names[1])), run: step('hzNext', names[0]) });
    for (let i = 0; i < 5; i++) got.push(Math.max(back[i], on[i]));
    return got;
  };
  const asIs = await both();
  console.log('      B1 ' + where + ', as the app is (the model built at the step): ' + show(Math.min.apply(null, asIs)) + ' ms, load ' + load().toFixed(1));
  await t.eval('(function(){ var was = NextHazri.month, kept = {}; window.__unkeep = function () { NextHazri.month = was; };'
    + ' NextHazri.month = function (c, ym, now) { return kept[ym] || (kept[ym] = was(c, ym, now)); }; return true; })()');
  let got;
  try { got = await both(); } finally { await t.eval('window.__unkeep(); true'); }
  await closeAll(t);
  return best('B1', where + ', a month stepped to 164 rows (the model built; the slower of the two directions)', got, 150);
}
K.check('B1 a month stepped, to its 164 rows drawn', async () => {
  none([await monthStepped(await onPhone(), 'phone 360'), await monthStepped(await onDesk(), 'desk 1366')]);
});

/* ================================================================= B4: the month scrolled */

async function scrolled(t, where) {
  await closeAll(t);
  const d = await dates(t);
  await t.eval(open('hazriMonth', { ym: d.prev }) + '; true');
  await t.waitFor('document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 30000, 'the month');
  await sleep(600);
  /* 60 steps of 600px, turning at either end, each from setting scrollTop to the next frame; the 90th percentile */
  const RUN = '(function(){ var b = document.querySelector(".hz-mrow").closest(".k-sheet-body, .dk-d-body"), times = [], dir = 1;'
    + ' b.scrollTop = 0;'
    + ' return new Promise(function (ok) { var i = 0; function step() {'
    + '   var max = b.scrollHeight - b.clientHeight, to = b.scrollTop + dir * 600; if (to >= max) { to = max; dir = -1; } else if (to <= 0) { to = 0; dir = 1; }'
    + '   var t0 = performance.now(); b.scrollTop = to;'
    + '   requestAnimationFrame(function () { setTimeout(function () { times.push(performance.now() - t0); if (++i < 60) step(); else { times.sort(function (x, y) { return x - y; }); ok(times[53]); } }, 0); }); }'
    + ' requestAnimationFrame(function () { setTimeout(step, 0); }); }); })()';
  const got = await measure(t, { run: RUN });
  await closeAll(t);
  return best('B4', where + ', a 600px scroll step, 90th percentile of 60', got, 60);
}
K.check('B4 a 600px scroll step of the month', async () => {
  none([await scrolled(await onPhone(), 'phone 360'), await scrolled(await onDesk(), 'desk 1366')]);
});

/* ================================================================= B2: a night */

const nightDrawn = (name) => '(function () { var s = window.__hz.top("hazriNight"); return !!s && s.querySelector(".hz-bn").textContent.indexOf(' + json(name) + ') >= 0'
  + ' && s.querySelectorAll(\'[data-act="hzPerson"]\').length === ' + PEOPLE + ' && s.querySelectorAll(".hz-item").length === 3; })';

async function nights(t, where) {
  await closeAll(t);
  const d = await dates(t);
  const name = await t.eval('NextHazri.nightName(' + json(d.three) + ')');
  const openRun = 'window.__hz.timed(function () { ' + open('hazriNight', { date: d.three }) + '; }, ' + nightDrawn(name) + ')';
  const opened = await measure(t, { ready: () => closeAll(t), run: openRun });
  /* from the night after, by its arrow */
  const arrow = (by) => 'document.querySelector(\'[data-sheet="hazriNight"] .hz-arrow[data-args="' + by + '"]\').click()';
  await closeAll(t);
  await t.eval(open('hazriNight', { date: d.after }) + '; true');
  await t.waitFor('!!window.__hz.top("hazriNight")', 10000, 'the night after');
  await sleep(600);
  const stepped = await measure(t, {
    run: 'window.__hz.timed(function () { ' + arrow(-1) + '; }, ' + nightDrawn(name) + ')',
    after: () => t.eval(arrow(1) + '; true')
  });
  await closeAll(t);
  return [best('B2', where + ', a night opened (164 people, 3 items)', opened, 200), best('B2', where + ', a night stepped to (164 people, 3 items)', stepped, 200)];
}
K.check('B2 a night opened or stepped, with 164 people and 3 items', async () => {
  none((await nights(await onPhone(), 'phone 360')).concat(await nights(await onDesk(), 'desk 1366')));
});

/* ================================================================= B3: a person's month */

/* What the sheet costs is judged over a floor: the kit opening an EMPTY sheet over the same 164-row month, by the same
 * tap, which alone is over the 50 ms (the month under it is made inert and restyled). So his month less the floor is at
 * most 50 ms, and his month itself at most 150 ms, so that a kit that gets slower still turns this red. */
K.check('B3 a person\'s month drawn', async () => {
  const t = await onPhone();
  await closeAll(t);
  const d = await dates(t);
  await t.eval(open('hazriMonth', { ym: d.prev }) + '; true');
  await t.waitFor('document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 30000, 'the month');
  await sleep(600);
  const opening = (done) => measure(t, {
    run: 'window.__hz.timed(function () { document.querySelector(\'.hz-mrow[data-args="c-hz-005"]\').click(); }, ' + done + ')',
    after: async () => { await t.eval('Kit.sheet.close(); true'); await t.waitFor('!window.__hz.top("hazriPersonMonth")', 8000, 'his month closed'); await sleep(350); }
  });
  const drawn = '(function () { var s = window.__hz.top("hazriPersonMonth"); return !!s && !!s.querySelector(".hz-tiles") && s.querySelectorAll(\'[data-act="hzNight"]\').length > 15; })';
  const got = await opening(drawn);
  /* the same tap, handler and App.sheet, with nothing in the sheet it asks for */
  await t.eval('(function(){ var reg = App.registry().sheets; window.__pm = reg.hazriPersonMonth;'
    + ' reg.hazriPersonMonth = function () { return { name: "hazriPersonMonth", title: "", detent: "large", body: "<i data-hz-empty></i>" }; }; return true; })()');
  let floor;
  try { floor = await opening('(function () { var s = window.__hz.top("hazriPersonMonth"); return !!s && !!s.querySelector("[data-hz-empty]") && !s.querySelector(".hz-tiles"); })'); }
  finally { await t.eval('App.registry().sheets.hazriPersonMonth = window.__pm; true'); }
  await closeAll(t);
  const whole = Math.min.apply(null, got), empty = Math.min.apply(null, floor);
  console.log('      B3 his month ' + show(whole) + ' ms, an empty sheet over the same month ' + show(empty) + ' ms (' + floor.map(show).join(', ') + '), his month less the empty sheet ' + show(whole - empty) + ' ms');
  none([judge('B3', 'phone 360, his month less an empty sheet opened the same way', whole - empty, 50, [whole - empty]),
    best('B3', 'phone 360, his month opened from the month', got, 150)]);
});

/* ================================================================= B6: the seat picker's question */

K.check('B6 the seat picker\'s "Why?" drawn', async () => {
  const t = await onPhone();
  await closeAll(t);
  await t.eval(open('seatPicker', { busId: 'b-hz-01', seat: 'd1' }) + '; true');
  await t.waitFor('!!document.querySelector(\'[data-act="flOff"]\')', 10000, 'the seat picker');
  await sleep(600);
  const got = await measure(t, {
    run: 'window.__hz.timed(function () { document.querySelector(\'[data-act="flOff"]\').click(); }, function () { return !!document.querySelector(".hz-q-t"); })',
    after: async () => { await t.eval('document.querySelector(\'[data-act="hzQBack"]\').click(); true'); await t.waitFor('!!document.querySelector(\'[data-act="flOff"]\')', 8000, 'the list again'); }
  });
  await closeAll(t);
  none([best('B6', 'phone 360, the question drawn', got, 50)]);
});

/* ================================================================= B8: the person sheet, with and without its row */

K.check('B8 the person sheet opened with and without the duty nights row', async () => {
  const t = await onPhone();
  await closeAll(t);
  await t.eval('(function(){ var was = App.slotRows; window.__without = false; App.slotRows = function (name) { return window.__without && name === "personHazri" ? [] : was.apply(this, arguments); }; return true; })()');
  const run = 'window.__hz.timed(function () { ' + open('person', { id: 'c-hz-005' }) + '; }, function () { return !!window.__hz.top("person"); })';
  const opening = async (without) => {
    await closeAll(t);
    await t.eval('window.__without = ' + without + '; true');
    await sleep(300);
    await t.throttle(RATE);
    let ms;
    try { ms = await t.eval(run); } finally { await t.throttle(1); }
    const row = await t.eval('!!window.__hz.top("person").querySelector(\'[data-control="hazri-person-month"]\')');
    assert(row === !without, (without ? 'without' : 'with') + ' the row, it is ' + (row ? 'drawn' : 'not drawn'));
    return ms;
  };
  /* 24 pairs after a warm-up pair, each with and without one after the other, so that a machine that slows down slows
     both of a pair; which of the two goes first alternates. The runs swing by tens of ms and the row costs a few: the
     median of the differences is judged, and only the row costing more can fail it. */
  const PAIRS = 24, diffs = [];
  await t.send('Page.bringToFront');
  for (let i = 0; i <= PAIRS; i++) {
    const got = {};
    for (const without of (i % 2 ? [false, true] : [true, false])) got[without] = await opening(without);
    if (i) diffs.push(got[false] - got[true]);
  }
  await closeAll(t);
  const sorted = diffs.slice().sort((x, y) => x - y), median = (sorted[PAIRS / 2 - 1] + sorted[PAIRS / 2]) / 2;
  console.log('      B8 with the row less without it, ' + PAIRS + ' pairs: median ' + show(median) + ' ms, fastest ' + show(sorted[0]) + ' ms, slowest ' + show(sorted[PAIRS - 1]) + ' ms');
  none([judge('B8', 'what the row adds to opening the person sheet (median of ' + PAIRS + ' pairs)', median, 5, diffs)]);
});

/* ================================================================= B5: an answer. Last: it writes. */

K.check('B5 an answer tapped, to its card starting to fade', async () => {
  const t = await onPhone();
  const d = await dates(t);
  const got = await measure(t, {
    /* a night of the month before for each run, each with its items still open */
    ready: async (i) => {
      await closeAll(t);
      const date = d.prev + '-' + String(12 + i).padStart(2, '0');
      await t.eval(open('hazriNight', { date }) + '; true');
      await t.waitFor('(function(){ var s = window.__hz.top("hazriNight"); return !!s && !!s.querySelector(\'.hz-a:not([aria-disabled="true"])\'); })()', 15000, 'an item to answer on ' + date);
      await sleep(300);
    },
    run: '(function(){ var a = window.__hz.top("hazriNight").querySelector(".hz-a"), card = a.closest(".hz-item"); return window.__hz.timed(function () { a.click(); }, function () { return card.classList.contains("sh-gone"); }); })()',
    after: () => sleep(400)
  });
  await closeAll(t);
  none([best('B5', 'phone 360, an answer to its card fading', got, 100)]);
});

/* ================================================================= */

K.check('the figures, and the machine they were taken on', async () => {
  const t = await onPhone();
  const ua = await t.eval('(navigator.userAgent.match(/Chrome\\/[\\d.]+/) || ["Chrome"])[0]');
  console.log('      ' + os.cpus().length + ' cores, ' + os.cpus()[0].model + ', ' + os.platform() + ', node ' + process.version + ', ' + ua + ', processor slowed ' + RATE + ' times; not an office PC');
  FIGURES.forEach((f) => console.log('      ' + f));
  console.log('      not judged: ' + (UNJUDGED.length ? UNJUDGED.join('; ') : 'none'));
});

K.run({ independent: true });
