/* The seat picker's "Why?" walked by the crew manager on a 360 by 740 phone, in Chrome against the real server, and the
 * supervisor's desk. Spec: docs/v2/plan/crew-hazri-ui.md 10, checks C5, C7, C8, C9 (16). The rules of the night, the
 * words and the Inbox row are test_next_hazri_tonight.js (node).
 * Run: node test_next_hazri_tonight_browser.js     (NEXTHZTN_PORT unset: a port the system picks)
 * Every login gets a random PIN, never printed. Every name and number here is invented.
 *
 * Broken once each, alone, and watched go red: fillSeat without emptySeat before it (C8); the running test dropped from
 * the question (C7). */
'use strict';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
night = time.strftime("%Y-%m-%d", time.gmtime(now / 1000 + 19800 - 6 * 3600))
for i, reg in ((1, "XX00 HZ 0001"), (2, "XX00 HZ 0002")):
    rec("buses", "b-hz-%d" % i, {"regNo": reg, "status": "active", "odometer": 100000})
for cid, name, bus, slot, role in (
        ("c-hz-holder", "Test Holder Ramprasad Vishwakarma", "b-hz-1", 1, "driver"),
        ("c-hz-con", "Test Conductor", "b-hz-1", None, "conductor"),
        ("c-hz-off", "Test Offlist", "b-hz-2", 1, "driver"),
        ("c-hz-one", "Test Free One", None, None, "driver"),
        ("c-hz-two", "Test Free Two Balasubramanian", None, None, "driver")):
    rec("drivers", cid, {"name": name, "phone": "9000000001", "crewRole": role, "status": "active", "busId": bus, "driverSlot": slot, "docs": {}, "userId": None})
rec("nightlist", "nl-" + night, {"date": night, "buses": {"b-hz-1": {"running": True}}})
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const K = kit({ prefix: 'NEXTHZTN', tag: 'hztn', root: __dirname, pinUsers: ['u-sup'], fixture: FIXTURE });
const { assert, sleep } = K;

let phone = null, desk = null;
const SIZE = (t, w, h) => t.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });

async function signedIn(uid, w, h) {
  const t = await K.device('hztn');
  await SIZE(t, w, h);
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
  return t;
}

const seat = (bus, key) => '[data-act="flSeat"][data-args*="' + bus + '"][data-args*="' + key + '"]';
const PICKER = '!!document.querySelector("#fl-sp-body")';
const Q = '!!document.querySelector(".hz-q-t")';
const gone = (t) => t.waitFor('!' + PICKER, 8000, 'the picker closed');
const open = async (t, args) => { await t.eval('App.sheet("seatPicker", ' + JSON.stringify(args) + '); true'); await t.waitFor(PICKER, 6000, 'the picker'); await sleep(400); };
/* on the desk a sheet is the pane, which has no close: going to another place and back clears it */
const shut = async (t) => {
  if (await t.eval('App.isDesk()')) {
    for (const place of ['yard', 'tonight']) { await t.press('.dk-side [data-act="dkGo"][data-args="' + place + '"]', place + ' in the side bar'); await sleep(300); }
    await t.waitFor('!!document.querySelector(\'[data-act="flSeat"]\')', 8000, 'Tonight again');
  } else await t.eval('Kit.sheet.close(); true');
  await gone(t); await sleep(300);
};
const NAME = { holder: 'Test Holder Ramprasad Vishwakarma' };
const driver = (id) => K.srvRec('drivers', id);
const marks = (id) => K.srvRows('hazri').filter((r) => r.crewId === id).sort((a, b) => a.madeAt - b.madeAt);
const seatIs = (id, bus, slot) => K.srvWait(id + ' on ' + bus + ' ' + slot, () => { const d = driver(id); return (d.busId || null) === bus && (d.driverSlot || null) === slot; });

/* nothing under `root` is cut, and nothing scrolls sideways */
const CUT = '(function(){ var q = document.querySelector(".hz-q"); if (!q) return "no question"; var root = q.closest(".k-sheet, .dk-d") || document.body; var bad = [];'
  + ' [root].concat(Array.prototype.slice.call(root.querySelectorAll("*"))).forEach(function (e) { if (!e.clientWidth) return;'
  + ' var words = Array.prototype.some.call(e.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim(); });'
  + ' var scrolls = /auto|scroll/.test(getComputedStyle(e).overflowX);'
  + ' if ((words || scrolls) && e.scrollWidth > e.clientWidth + 1) bad.push(e.className + " " + e.scrollWidth + ">" + e.clientWidth); });'
  + ' if (document.documentElement.scrollWidth > window.innerWidth + 1) bad.push("the page " + document.documentElement.scrollWidth);'
  + ' return bad.join("; "); })()';
const question = async (t, where) => {
  for (const lang of ['en', 'hi']) {
    await t.eval('W.setLang("' + lang + '"); true');
    await open(t, { busId: 'b-hz-1', seat: 'd1' });
    await t.press('[data-act="flPick"]', 'a free name');
    await t.waitFor(Q, 6000, 'the question ' + where);
    await sleep(400);
    const bad = await t.eval(CUT);
    assert(bad === '', where + ' in ' + lang + ': ' + bad);
    await shut(t);
  }
  await t.eval('W.setLang("en"); true');
};

K.check('the crew manager on the phone: Tonight, on the night that is running', async () => {
  phone = await signedIn(K.idOf('cm'), 360, 740);
  await phone.waitFor('!!document.querySelector(\'' + seat('b-hz-1', 'd1') + '\')', 20000, 'the board');
  assert(await phone.eval('document.querySelector("#frame").innerText.indexOf(NextHazri.nightName(NextHazri.nightOf(Date.now()))) >= 0'), 'the header does not name the night');
});

K.check('C7 asked on Take off and on a name for a held seat of a bus on the list; Back writes nothing', async () => {
  await phone.press(seat('b-hz-1', 'd1'), 'Driver 1');
  await phone.waitFor(PICKER, 6000, 'the picker'); await sleep(400);
  await phone.press('[data-act="flOff"]', 'take off');
  await phone.waitFor(Q, 6000, 'no question on Take off');
  await phone.press('[data-act="hzQBack"]', 'back');
  await phone.waitFor('!' + Q + ' && !!document.querySelector(\'[data-act="flPick"]\')', 6000, 'the list again');
  await phone.press('[data-act="flPick"]', 'a free name');
  await phone.waitFor(Q, 6000, 'no question on a name');
  await shut(phone);
  assert(driver('c-hz-holder').busId === 'b-hz-1' && K.srvRows('hazri').length === 0, 'something was written');
});

K.check('C7 not asked: a bus off the list, an empty seat, args.why, a reader without hazri', async () => {
  const none = async (what) => { await gone(phone); assert(!(await phone.eval(Q)), what + ': asked'); await sleep(300); };
  await open(phone, { busId: 'b-hz-2', seat: 'd1' });
  await phone.press('[data-act="flOff"]', 'take off');
  await none('a bus off the list');
  await seatIs('c-hz-off', null, null);
  await open(phone, { busId: 'b-hz-1', seat: 'd2' });
  await phone.press('[data-act="flPick"][data-args="c-hz-one"]', 'a free name');
  await none('an empty seat');
  await seatIs('c-hz-one', 'b-hz-1', 2);
  await open(phone, { busId: 'b-hz-1', seat: 'con', why: 'absent' });
  await phone.press('[data-act="flOff"]', 'take off');
  await none('args.why');
  await seatIs('c-hz-con', null, null);
  /* every role that may crew a bus holds hazri today, so the right is taken away for this one tap */
  await phone.eval('window.__can = Caps.can; Caps.can = function (r, c) { return c !== "hazri" && window.__can(r, c); }; true');
  try {
    await open(phone, { busId: 'b-hz-1', seat: 'd2' });
    await phone.press('[data-act="flOff"]', 'take off');
    await none('without hazri');
  } finally { await phone.eval('Caps.can = window.__can; true'); }
  await seatIs('c-hz-one', null, null);
  assert(K.srvRows('hazri').length === 0, 'a mark was written');
});

K.check('C8 "Did not come" writes Absent for tonight and takes him off every seat', async () => {
  await phone.press(seat('b-hz-1', 'd1'), 'Driver 1');
  await phone.waitFor(PICKER, 6000, 'the picker'); await sleep(400);
  await phone.press('[data-act="flPick"][data-args="c-hz-two"]', 'a free name');
  await phone.waitFor(Q, 6000, 'the question');
  await sleep(400);
  await phone.press('[data-act="hzQ"][data-args="absent"]', 'did not come');
  await gone(phone);
  await seatIs('c-hz-two', 'b-hz-1', 1);
  await seatIs('c-hz-holder', null, null);
  const got = await K.srvWait('the mark', () => { const m = marks('c-hz-holder'); return m.length && m; });
  const night = await phone.eval('NextHazri.nightOf(Date.now())');
  assert(got.length === 1 && got[0].mark === 'absent' && got[0].night === night, 'the mark: ' + JSON.stringify(got));
  assert(await phone.eval('(function(){ var s = Seats.of(S.cache.drivers.filter(function (d) { return !d._deleted; })).bus("b-hz-1"); return !s.over.length && !s.d2; })()'), 'he is Driver 2 or in the overflow');
});

K.check('C9 seating the man marked Absent writes On duty by the seater, and the Absent stays', async () => {
  await open(phone, { busId: 'b-hz-1', seat: 'd2' });
  const last = await phone.eval('(function(){ var r = document.querySelectorAll(\'[data-act="flPick"]\'); var x = r[r.length - 1]; return x.getAttribute("data-args") + " " + x.innerText; })()');
  assert(last.indexOf('c-hz-holder') === 0 && last.indexOf('Marked Absent tonight') > 0, 'not last with his mark: ' + last);
  await phone.press('[data-act="flPick"][data-args="c-hz-holder"]', NAME.holder);
  await gone(phone);
  const got = await K.srvWait('On duty', () => { const m = marks('c-hz-holder'); return m.length === 2 && m; });
  assert(got[0].mark === 'absent' && got[1].mark === 'duty' && got[1].busId === 'b-hz-1' && got[1].seat === 'd2', JSON.stringify(got));
  assert(got[1].byName === 'Test Crew Manager' || got[1].by === K.idOf('cm'), 'not by the seater: ' + JSON.stringify(got[1]));
});

K.check('C5 the question is whole at 360 by 740, and as a sheet at 1366 by 768, in English and Hindi', async () => {
  await question(phone, 'the phone');
  await SIZE(phone, 1366, 768);
  await sleep(500);
  await question(phone, 'the sheet at 1366');
});

K.check('C5 the question is whole on the supervisor\'s desk at 1366 by 768 and 1280 by 720', async () => {
  desk = await signedIn('u-sup', 1366, 768);
  assert(await desk.eval('App.isDesk()'), 'not the desk');
  await desk.press('.dk-side [data-act="dkGo"][data-args="tonight"]', 'Tonight in the side bar');
  await desk.waitFor('!!document.querySelector(\'[data-act="flSeat"]\')', 20000, 'the desk\'s Tonight');
  await question(desk, 'the desk at 1366');
  await SIZE(desk, 1280, 720);
  await sleep(500);
  await question(desk, 'the desk at 1280');
});

K.check('the desk: an answer writes, and the pane closes', async () => {
  const before = marks('c-hz-holder').length;
  await desk.press(seat('b-hz-1', 'd2'), 'Driver 2');
  await desk.waitFor(PICKER, 6000, 'the picker'); await sleep(400);
  await desk.press('[data-act="flOff"]', 'take off');
  await desk.waitFor(Q, 6000, 'the question');
  await sleep(400);
  await desk.press('[data-act="hzQ"][data-args="leave"]', 'on leave');
  await gone(desk);
  await seatIs('c-hz-holder', null, null);
  await K.srvWait('the Leave', () => { const m = marks('c-hz-holder'); return m.length === before + 1 && m[m.length - 1].mark === 'leave'; });
});

K.run();
