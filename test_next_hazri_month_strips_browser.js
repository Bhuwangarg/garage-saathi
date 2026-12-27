/* The month's strips (next/sheets/hazrimonth.js) in a real Chrome: a strip is not given its gradient in the markup but
 * when it is first laid out, by a ResizeObserver, because 164 rows of 124 stops were 800 KB of markup at every draw and
 * content-visibility shows a screenful of them (crew-hazri-ui.md 15, B1). What this file holds the sheet to:
 *
 *   1. a strip that is laid out with a width is given its gradient in the same frame, before that frame is painted.
 *      The page's ResizeObserver is wrapped so that, straight after the sheet's own callback has run for a strip, the
 *      strip is looked at: still without its gradient, it would be painted bare (the WITNESS below).
 *   2. every row a person can see has the gradient of that person's nights in the month shown: the model's marks put
 *      through NextHazriMonth.stripStyle (UI 8.1, 8.2), never another person's or another month's. After a jump down
 *      the month, a step to the next month and back, a filter and a search, on the phone and the desk.
 *   3. what is painted is what the old markup painted: at six places down the month, the page as it is and the page
 *      with every strip given its gradient at once (NextHazriMonth.fillStrips) are the same picture.
 *   4. every strip, once all are filled, is the model's (the rows nobody scrolled to as well).
 *
 * THE FIXTURE: test_next_hazri_speed_browser.js's crew bank (164 people, 55 buses, a night On duty 70%, Off 19%, Leave
 * 5%, Absent 4.5%, To settle 1.5%; every 37th person has 9 nights of each month not recorded), 75 nights of it: this
 * month and the whole of the month before. Nothing here is timed.
 *
 * Run: node test_next_hazri_month_strips_browser.js     (NEXTHZST_PORT unset: a port the system picks)
 * Env: NEXTHZST_ONLY  part of a check's name: the run stops after that check · NEXTHZST_ROOT · CHROME_BIN
 *      NEXTHZST_BREAK the strips' filling broken inside the page, to see these checks go red (no file is edited):
 *        none   the page's ResizeObserver never reports: no strip is given its gradient (2 and 3 go red)
 *        late   it reports a task late, after the frame has been painted with the strips bare (1 goes red)
 * Every login gets a random PIN, never printed. Every name and number here is invented. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const BREAK = process.env.NEXTHZST_BREAK || '';
const PEOPLE = 164, NIGHTS = 75;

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
    rec("drivers", cid, {"name": "Test %s %03d" % ("Driver" if driver else "Conductor", i),
        "crewRole": "driver" if driver else "conductor", "status": "active", "busId": bus,
        "driverSlot": {"d1": 1, "d2": 2}.get(seat), "docs": {}, "userId": None})
make_user("cm", "Test Crew Manager", "crewmanager")
`;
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
const K = kit({ prefix: 'NEXTHZST', tag: 'hzst', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { assert, sleep } = K;
const json = (v) => JSON.stringify(v);
const PHONE = [360, 740], DESK = [1366, 768];
const PLACES = [0, 1600, 2600, 6000, 9000, 99999];

/* In the page, before the sheet is first opened. THE WITNESS: every ResizeObserver the page makes is one whose callback,
 * when the page's own has run, looks at each strip it was told of with a width: one still without its gradient
 * (data-m still on it) is noted, by the row's person. Chrome runs the observers after layout and before paint, so a
 * strip noted here is a strip painted bare in that frame. */
const WITNESS = '(function(){ var Real = window.ResizeObserver; window.__bare = [];'
  + ' window.ResizeObserver = function (cb) { return new Real(function (list, o) { cb(list, o);'
  + '   list.forEach(function (e) { if (e.contentRect.width > 0 && e.target.hasAttribute && e.target.hasAttribute("data-m")) {'
  + '     var r = e.target.closest(".hz-mrow"); window.__bare.push(r ? r.getAttribute("data-args") : "?"); } }); }); };'
  + ' return true; })()';
const BREAKS = {
  none: '(function(){ window.ResizeObserver = function () { return { observe: function () {}, unobserve: function () {}, disconnect: function () {} }; }; return true; })()',
  late: '(function(){ var Was = window.ResizeObserver; window.ResizeObserver = function (cb) { return new Was(function (l, o) { setTimeout(function () { cb(l, o); }, 0); }); }; return true; })()'
};
/* the strip each person should have in the month `ym`, as the old markup gave it: UI 8.1's style="{stripStyle(marks)}" */
const TOOLS = 'window.__hzs = {'
  + ' body: function () { var r = document.querySelector(".hz-mrow"); return r && r.closest(".k-sheet-body, .dk-d-body"); },'
  + ' want: function (ym) { Cache.load(NextHazri.STORES); var m = NextHazri.month(S.cache, ym, Sync.now()), w = {};'
  + '   m.people.forEach(function (p) { w[p.crewId] = NextHazriMonth.stripStyle(p.nights.map(function (x) { return x.open ? "settle" : x.s; })); }); return w; },'
  + ' frames: function () { return new Promise(function (ok) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () { ok(true); }, 0); }); }); }); },'
  /* the rows that stand in the scrolled box, each against the model: "bare" has no gradient, "other" has the wrong one */
  + ' seen: function (ym, every) { var b = this.body(), w = this.want(ym), box = b.getBoundingClientRect(), bad = [], n = 0, kinds = {};'
  + '   Array.prototype.forEach.call(b.querySelectorAll(".hz-mrow"), function (r) { var q = r.getBoundingClientRect();'
  + '     if (!every && (q.bottom <= box.top || q.top >= box.bottom)) return; n++;'
  + '     var s = r.querySelector(".hz-strip"), id = r.getAttribute("data-args"), st = s.getAttribute("style");'
  + '     if (st !== w[id]) bad.push(id + (s.hasAttribute("data-m") ? " bare" : " other")); });'
  + '   return { n: n, rows: b.querySelectorAll(".hz-mrow").length, bad: bad.slice(0, 8), nBad: bad.length }; },'
  + ' go: function (y) { var b = this.body(); b.scrollTop = y; return this.frames(); } }; true';

async function signedIn(uid, vp) {
  const t = await K.device('hzst');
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
  await t.waitFor('(function(){ Cache.load(NextHazri.STORES); if (!(S.cache.hazri && S.cache.hazri.length)) return false; var n = NextHazri.nightOf(Sync.now()), p = NextHazri.nightOf(NextHazri.nightBounds(n.slice(0, 7) + "-01").start - 3600000);'
    + ' return NextHazri.month(S.cache, p.slice(0, 7), Sync.now()).state === "ok" && NextHazri.month(S.cache, n.slice(0, 7), Sync.now()).state === "ok"; })()', 180000, 'two months of nights');
  await t.eval(WITNESS);
  if (BREAK) { assert(BREAKS[BREAK], 'NEXTHZST_BREAK is none or late'); await t.eval(BREAKS[BREAK]); }
  await t.eval(TOOLS);
  await sleep(800);
  return t;
}
let phone = null, desk = null;
const onPhone = async () => phone || (phone = await signedIn('u-owner', PHONE));
const onDesk = async () => desk || (desk = await signedIn('u-owner', DESK));

const months = (t) => t.eval('(function(){ var n = NextHazri.nightOf(Sync.now()), p = NextHazri.nightOf(NextHazri.nightBounds(n.slice(0, 7) + "-01").start - 3600000); return { ym: n.slice(0, 7), prev: p.slice(0, 7) }; })()');
const closeAll = async (t) => {
  if (await t.eval('App.isDesk()')) {
    for (const place of ['inbox', 'today']) { await t.eval('document.querySelector(\'.dk-side [data-args="' + place + '"]\').click(); true'); await sleep(250); }
  } else {
    for (let i = 0; i < 4 && await t.eval('!!document.querySelector(".k-sheet")'); i++) { await t.eval('Kit.sheet.close(); true'); await sleep(450); }
  }
  await t.waitFor('!document.querySelector(".k-sheet, .dk-d[data-sheet]")', 8000, 'no sheet open');
};
const openMonth = async (t, ym) => {
  await closeAll(t);
  await t.eval('App.context(App.isDesk()).open("hazriMonth", ' + json({ ym }) + '); true');
  await t.waitFor('document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 30000, 'the month ' + ym);
  await t.eval('window.__hzs.frames()');
};
const rowsOf = (t, n, what) => t.waitFor('document.querySelectorAll(".hz-mrow").length ' + n, 15000, what);
const press = (t, sel) => t.eval('(function(){ var b = document.querySelector(' + json(sel) + '); b.click(); return true; })()');

/* the rows in view are each the model's, and no strip was laid out bare since the last look */
async function looked(t, ym, what) {
  const r = await t.eval('window.__hzs.seen(' + json(ym) + ')');
  const bare = await t.eval('window.__bare.splice(0)');
  assert(!r.nBad, what + ': ' + r.nBad + ' of the ' + r.n + ' rows in view are not the model\'s strip: ' + r.bad.join(', '));
  assert(!bare.length, what + ': ' + bare.length + ' strips were laid out and painted without their gradient: ' + bare.slice(0, 8).join(', '));
  return r.n;
}
async function down(t, ym, where) {
  let n = 0;
  for (const y of PLACES) { await t.eval('window.__hzs.go(' + y + ')'); n += await looked(t, ym, where + ', ' + ym + ' scrolled to ' + y); }
  await t.eval('window.__hzs.go(0)');
  /* the top of the month is its bar, tiles and the items to settle; the places below it are rows */
  assert(n > 0, where + ', ' + ym + ': no row was in view at any place down the month');
  return n;
}

async function strips(t, where) {
  const m = await months(t);
  await openMonth(t, m.prev);
  let n = await looked(t, m.prev, where + ', ' + m.prev + ' opened');
  n += await down(t, m.prev, where);
  await press(t, '[data-act="hzNext"]');
  await rowsOf(t, '=== ' + PEOPLE, 'the next month');
  await t.eval('window.__hzs.frames()');
  n += await looked(t, m.ym, where + ', stepped to ' + m.ym);
  n += await down(t, m.ym, where);
  await press(t, '[data-act="hzPrev"]');
  await t.eval('window.__hzs.frames()');
  n += await looked(t, m.prev, where + ', stepped back to ' + m.prev);
  await press(t, '[data-act="hzWho"][data-args="conductor"]');
  await rowsOf(t, '=== 57', 'the conductors');
  await t.eval('window.__hzs.frames()');
  n += await looked(t, m.prev, where + ', the conductors');
  n += await down(t, m.prev, where + ', the conductors');
  await press(t, '[data-act="hzWho"][data-args="all"]');
  await rowsOf(t, '=== ' + PEOPLE, 'everybody again');
  await t.eval('(function(){ var i = document.querySelector("#hz-mq"); i.value = "driver 0"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  await rowsOf(t, '=== 99', 'the search "driver 0"');
  await t.eval('window.__hzs.frames()');
  n += await looked(t, m.prev, where + ', the search "driver 0"');
  n += await down(t, m.prev, where + ', the search "driver 0"');
  await t.eval('(function(){ var i = document.querySelector("#hz-mq"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); i.blur(); return true; })()');
  await rowsOf(t, '=== ' + PEOPLE, 'the search emptied');
  await t.eval('window.__hzs.frames()');
  n += await looked(t, m.prev, where + ', the search emptied');
  /* every strip, the ones nobody scrolled to as well, once all are filled */
  await t.eval('NextHazriMonth.fillStrips(window.__hzs.body()); window.__hzs.frames()');
  const all = await t.eval('window.__hzs.seen(' + json(m.prev) + ', true)');
  assert(all.n === PEOPLE && !all.nBad, where + ': with every strip filled, ' + all.nBad + ' of ' + all.n + ' are not the model\'s: ' + all.bad.join(', '));
  console.log('      ' + where + ': ' + n + ' rows in view looked at, each the model\'s strip; every strip the model\'s once all were filled');
  await closeAll(t);
}

/* the same five places down the month, the page as it is, then the same page with every strip filled at once */
async function pictures(t, where) {
  const m = await months(t);
  await openMonth(t, m.prev);
  const shot = async () => { await t.eval('window.__hzs.frames()'); await sleep(250); return (await t.send('Page.captureScreenshot', { format: 'png' })).data; };
  const lazy = [];
  for (const y of PLACES) { await t.eval('window.__hzs.go(' + y + ')'); lazy.push(await shot()); }
  const bare = await t.eval('window.__bare.splice(0)');
  await t.eval('window.__hzs.go(0)');
  await t.eval('NextHazriMonth.fillStrips(window.__hzs.body()); true');
  const differ = [];
  for (let i = 0; i < PLACES.length; i++) { await t.eval('window.__hzs.go(' + PLACES[i] + ')'); if ((await shot()) !== lazy[i]) differ.push(PLACES[i]); }
  await closeAll(t);
  assert(!differ.length, where + ': the month as drawn is not the month with every strip filled, scrolled to ' + differ.join(', '));
  assert(!bare.length, where + ': ' + bare.length + ' strips were painted without their gradient: ' + bare.slice(0, 8).join(', '));
  console.log('      ' + where + ': ' + PLACES.length + ' places down ' + m.prev + ', the same picture either way');
}

K.check('phone 360: every strip in view is its person\'s nights in the month shown, given before it is painted', async () => strips(await onPhone(), 'phone 360'));
K.check('desk 1366: every strip in view is its person\'s nights in the month shown, given before it is painted', async () => strips(await onDesk(), 'desk 1366'));
K.check('phone 360: the month as drawn is the month with every strip filled at once', async () => pictures(await onPhone(), 'phone 360'));
K.check('desk 1366: the month as drawn is the month with every strip filled at once', async () => pictures(await onDesk(), 'desk 1366'));

K.run({ independent: true });
