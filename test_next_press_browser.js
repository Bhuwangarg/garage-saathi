/* A press is never lost because the page drew the button again under it: a real Chrome against the real server, pressed
 * with the mouse and with a finger.
 *
 * Everything in the app is drawn with innerHTML. A redraw that landed between the finger coming down and the click took
 * the button away, and the click went to nothing (mouse) or to whatever was under the finger by then (22 Dec 2026).
 * What draws for a reason of its own (a save, a photo, a colleague's change) now waits for the press (next/kit.js
 * afterPress), and the writes of a gate check stand in a line.
 *   P1  gate check: what is wrong with one item is typed and the next item pressed at once, all ten, and Send pressed
 *       from inside the last note: every note, every answer and the sending are on the server. A note typed and the
 *       sheet left by its X, by Back or by the page above it is saved.
 *   P2  gate check: nine answers as fast as they can be tapped are all kept, and one that could not be saved holds up none
 *   P3  gate check: the tenth, and hold to release at once, while a better photo is still being saved: released, with ten
 *       answers and that photo. One of ten put to "not right" and the hold at once: not released
 *   P4  a list drawn inside a sheet (who is on the card, which bus, another driver) stays, ticks and all, when a photo
 *       lands behind it, and the photo is there when the list is left
 *   P5  a colleague's change that arrives while a row of the Yard is held down is drawn after the click, and the row
 *       that was pressed is the card that opens; the same for one that waited for the search box
 *   P6  Kit.afterPress itself, on a page of its own, the space bar too
 *   P7  each other place that draws by itself: held down on one of its buttons, its draw is made to land. The button
 *       stands until its click, and the draw comes then.
 *   P8  two quick taps on a Save that closes its sheet, on a question's answer and beside a sheet, on the phone and at the
 *       desk: the second does nothing to what stands in that place by then. Taken are a tap on another place, one half a
 *       second later, one after Escape, and one on the close button of the sheet below.
 *   R6c (small rules) the Inbox is being scrolled, a report arrives and the finger comes down 200 ms later: the row under
 *       the finger opens, also where the signal goes in that moment, and where the page is told late that it is being
 *       scrolled. A page nobody touches draws what arrived at once, and one scrolled without a stop within 3 s.
 *   R6d the Inbox opened for the first time, before all of it has been read: its list does not move when the counts come.
 *
 * The people work side by side, each on a device of their own, so the run is as long as the longest of them.
 *
 * Run: node test_next_press_browser.js        (exits non-zero on any failure)
 * Env: NEXTPRESS_PORT  port for the server (default 8793; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTPRESS_ROOT  the tree under test, by default this one. On one from before afterPress every P is red: what stays
 *                      green there is what was right before (a note typed and the sheet left, a save that failed)
 *      NEXTPRESS_ONLY  a pattern: only the people whose name it finds (notes, phone, desk, kit, places, inbox)
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTPRESS_ROOT || __dirname);
const PORT = Number(process.env.NEXTPRESS_PORT || 8793);
const ONLY = new RegExp(process.env.NEXTPRESS_ONLY || '.');
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
/* the ten things of a gate check, in the order they are drawn; the first three need a photo before they pass */
const ITEMS = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'];

const SEED = `
c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
def put(store, id, rec):
    global rev
    rev = S._upsert_record(c, store, id, dict(rec, id=id), now, rev)
day = time.strftime("%Y-%m-%d", time.gmtime((now + 19800000) / 1000))
for n, b in enumerate(("mouse", "finger", "x", "back", "above", "phone", "desk", "own", "list", "yard", "phone-2", "desk-2")):
    put("buses", b, {"regNo": "XX00 PR %04d" % n, "model": "Test", "status": "active", "odometer": 100000})
    for i in (1, 2, 3):
        put("drivers", "%s-%d" % (b, i), {"name": "Driver %s %d" % (b, i), "crewRole": "driver", "status": "active", "busId": b, "driverSlot": i if i < 3 else None, "docs": {}})
    if b not in ("list", "yard"):
        put("gatechecks", "g-" + b, {"busId": b, "regNo": "XX00 PR %04d" % n, "driverId": b + "-1", "driverName": "Driver %s 1" % b, "startedAt": now - 600000, "date": day, "selfie": "/uploads/old.png",
            "faceVerified": False, "lat": None, "lng": None, "onDutyBoard": True, "status": "open", "userId": "u-owner" if b == "own" else "u-sup",
            "items": {k: {"ok": b != "own" or k != "uniform", "photo": "/uploads/old.png", "note": "torn"} for k in ${JSON.stringify(ITEMS)}} if b in ("own", "phone-2", "desk-2") else {k: {"photo": "/uploads/old.png"} for k in ("ac", "blankets", "cabin")}})
def card(id, age, problem, more={}):
    put("jobcards", id, dict({"busId": "yard", "problem": problem, "priority": "medium", "type": "general", "status": "open", "assignedTo": "", "assignees": [], "beforePhotos": [], "afterPhotos": [],
        "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - age * DAY, "createdBy": "u-sup"}, **more))
for i, w in enumerate(("phone", "desk")):
    for n in range(1, 10): card("%s-%d" % (w, n), 60 - 10 * i - n, "Card %s %d" % (w, n))
    card("crew-" + w, 2, "Brake noise " + w)
shut = {"status": "done", "closedAt": now - DAY, "closedBy": "u-sup", "beforePhotos": ["/uploads/old.png"] * 2, "afterPhotos": ["/uploads/old.png"] * 2, "labourHours": 1}
card("j-done", 3, "Horn", shut)
card("j-out", 3, "Door", dict(shut, status="verified", verifiedBy="u-owner", verifiedAt=now - DAY))
card("j-away", 3, "Gearbox", {"outside": True, "outsideCity": "Test town"})
card("j-bill", 3, "Radiator", {"outside": True, "outsideCity": "Test town", "billPhotos": ["/uploads/old.png"]})
for n in (1, 2): put("components", "c-%d" % n, {"label": "Tyre %d" % n, "serial": "PR%d" % n, "kind": "tyre", "state": "in-service", "busId": "yard", "position": "FL", "history": []})
put("components", "c-out", {"label": "Tyre out", "serial": "PR9", "kind": "tyre", "state": "sent-out", "busId": None, "history": [{"type": "send-out", "at": now - DAY, "busId": "yard"}]})
put("gatepasses", "gp-1", {"no": "GP-1", "busId": "yard", "regNo": "XX00 PR 0009", "vendorName": "Test Works", "unitName": "Tyre", "unitSerial": "PR9", "componentId": "c-out", "status": "issued", "issuedAt": now - DAY, "issuedBy": "u-sup"})
put("routes", "r-1", {"busId": "yard", "stops": [{"id": "s%d" % n, "name": "Stop %d" % n, "lat": 26.9 + n / 10.0, "lng": 75.8, "radiusM": 150, "schedTime": ""} for n in (1, 2, 3, 4)]})
put("fuel", "f-1", {"busId": "yard", "litres": 100, "cost": 9000, "odometer": 100100, "at": now - DAY, "full": True, "by": "u-sup"})
put("rbassign", "rb-1", {"obs": [{"vehicleNo": "XX00PR0009", "driver1": "Name %s" % x} for x in "abcd"]})
c.commit(); c.close()
def done(id):
    c = S.db(); rec = json.loads(c.execute("SELECT data FROM records WHERE store='jobcards' AND id=?", (id,)).fetchone()[0])
    S._upsert_record(c, "jobcards", id, dict(rec, status="done", closedAt=S.now_ms(), closedBy="u-owner"), S.now_ms(), S._base_rev(c)); c.commit(); c.close()
S.done = done`;

/* In the page. __hold(o, name, answer): a call of o[name] is kept waiting (__asked: how many), and __photo(): a picture
   chosen is not opened, until __land() lets them all go, in the order they came; with an `answer` that is what they get. So
   a save, a photo or an answer comes when the check says so, however fast the machine is. __full: the next save fails.
   __watch(sel): the button about to be pressed; its click is counted and goes no further, and what is drawn in its sheet
   (or on the page) from the press on is counted: what a sync of a page just opened drew before it took nothing from anybody. __open: the sheets opened, on the phone and in the desk's pane. */
const TOOLS = `(() => {
  let kept = [], pictures = false;
  window.__hold = (o, name, answer) => { const real = o[name]; window.__asked = 0; kept.push(() => { o[name] = real; });
    o[name] = function () { window.__asked++; return new Promise((go) => kept.push(() => go(answer === undefined ? real.apply(this, arguments) : answer))); }; return true; };
  window.__photo = () => { pictures = true; return true; };
  window.__land = () => { const all = kept; kept = []; pictures = false; all.forEach((go) => go()); return true; };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: src.get, set(v) {
    if (pictures && String(v).indexOf('blob:') === 0) kept.push(() => src.set.call(this, v)); else src.set.call(this, v); } });
  const put = DB.put, open = Kit.sheet.open;
  window.__open = [];
  window.__press = {};
  ['pointerdown', 'pointerup', 'click'].forEach((n) => document.addEventListener(n, (ev) => { const on = ev.target.closest('[data-act]'); window.__press[n] = performance.now(); window.__press.on = n + ' on ' + (on ? on.getAttribute('data-act') : ev.target.tagName); }, true));
  Kit.sheet.open = function () { const h = open.apply(this, arguments); window.__open.push(h); return h; };
  DB.put = function () { if (window.__full) { window.__full = false; return Promise.reject(new Error('told to')); } return put.apply(DB, arguments); };
  window.__watch = (sel) => {
    const e = document.querySelector(sel), w = window.__seen = { clicks: 0, drawn: 0, before: null };
    e.addEventListener('click', (ev) => { w.clicks++; w.before = w.drawn; ev.stopPropagation(); ev.preventDefault(); });
    w.here = () => e.isConnected;
    const seen = new MutationObserver((l) => { w.drawn += l.filter((m) => m.type === 'childList').length; });
    seen.observe(e.closest('[data-sheet]') || document.getElementById('screen'), { childList: true, subtree: true });
    document.addEventListener('pointerdown', () => { seen.takeRecords(); w.drawn = 0; w.at = performance.now(); }, { capture: true, once: true });
    return true; };
  return true; })()`;

/* The mouse, and one finger on the screen. */
const HAND = {
  mouse: { down: async (p, q) => { await p.mouse.move(q.x, q.y); await p.mouse.down(); }, up: (p) => p.mouse.up() },
  finger: { down: (p, q) => p.touch.start(q.x, q.y), up: (p) => p.touch.end() }
};
/* Where somebody would press: the middle of the first match (or just inside its upper edge), scrolled to and lying still. */
const spot = (p, sel, edge) => p.evaluate((a) => new Promise((go, no) => {
  const end = performance.now() + 8000;
  let was = '', still = 0;
  (function look() {
    const e = document.querySelector(a.sel), r = e && e.getBoundingClientRect(), is = r && r.width ? [r.left, r.top, r.width, r.height].join() : '';
    if (is && is === was) still++; else { still = 0; if (e) e.scrollIntoView({ block: 'nearest' }); }
    was = is;
    if (still > 2) {
      const q = { x: r.left + r.width / 2, y: a.edge ? r.top + 5 : r.top + r.height / 2 }, on = document.elementFromPoint(q.x, q.y);
      if (on && (e === on || e.contains(on))) { go(q); return; }
      e.scrollIntoView({ block: 'center' });               // under the phone's row of tabs, or a toast
    }
    if (performance.now() > end) { no(new Error('nothing to press at ' + a.sel)); return; }
    requestAnimationFrame(look);
  })();
}), { sel, edge: !!edge });
/* and once it has been seen that a sheet over it is gone (next_cdp.js, look): only P8 is after the second of two quick taps */
const seen = async (p, sel, edge) => { const q = await spot(p, sel, edge); return await p.look(q.x, q.y) ? spot(p, sel, edge) : q; };
const press = async (p, how, sel, ms) => { const q = await seen(p, sel); await HAND[how].down(p, q); await sleep(ms || 60); await HAND[how].up(p); };
const sheet = (p, name, args) => p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args: args || {} });
const land = (p) => p.evaluate(() => window.__land());
/* a photo taken for the box of `sel`, and not opened by the page until land() */
const snap = async (p, sel, file) => { await p.evaluate(() => window.__photo()); await (await p.camera(sel)).take(file); };
const online = (p) => p.evaluate(() => { window.dispatchEvent(new Event('online')); return true; });
const shut = async (p) => {
  await p.evaluate(() => { window.__open.splice(0).reverse().forEach((h) => h.close()); return true; });
  await until(() => p.evaluate(() => !document.querySelector('[data-sheet]')), 3000);
  await p.evaluate(() => { const x = document.querySelector('.k-note-x'); if (x) x.click(); return true; });      // a change refused, in a run that is red: its note lies over the next sheet
};

const item = (k, v) => '[data-act="gItem"][data-args="' + k + ':' + v + '"]';
const note = (k) => '[data-gnote="' + k + '"]';
const box = (attr, v) => 'label:has(> [' + attr + '="' + v + '"])';

/* ---- P1: the notes of a gate check, on a phone */
async function notes(say, { person, s }) {
  const p = await person('u-sup', K.PHONE);
  for (const how of ['mouse', 'finger']) {
    const want = {}, last = ITEMS[ITEMS.length - 1];
    let taken = 0;
    await sheet(p, 'gate', { busId: how });
    await press(p, how, item(ITEMS[0], 'fail'));
    for (let i = 0; i < ITEMS.length; i++) {
      const next = ITEMS[i + 1];
      want[ITEMS[i]] = ITEMS[i] + ' is wrong, ' + how;
      await p.waitForSelector(note(ITEMS[i]), { timeout: 8000 });
      await p.type(note(ITEMS[i]), want[ITEMS[i]]);
      if (!next) break;
      await press(p, how, item(next, 'fail'));
      if (await until(() => p.$(note(next)), 8000)) taken++; else await press(p, how, item(next, 'fail'));      // a press that was lost never comes, one on a busy machine comes late
    }
    await press(p, how, '.fl-gbus');                       // out of the last box, onto nothing
    const kept = async () => { const it = (await s.rec('gatechecks', 'g-' + how)).items || {}; return ITEMS.filter((k) => (it[k] || {}).ok === false && it[k].note === want[k]).length; };
    await until(async () => await kept() === 10, 15000);
    const n = await kept(), send = '[data-act="gSend"]:not([aria-disabled="true"])';
    say('P1 ' + how + ': the next item pressed from inside a note is taken, nine times of nine', taken === 9, taken + ' of 9 taken');
    say('P1 ' + how + ': all ten answers and what was typed under them are on the server', n === 10, n + ' of 10 kept');
    let went = false;
    if (await p.$(send)) {
      await p.type(note(last), ', badly');
      want[last] = await p.evaluate((sel) => document.querySelector(sel).value, note(last));
      await press(p, how, send);
      went = await until(async () => (await s.rec('gatechecks', 'g-' + how)).status === 'awaiting', 15000);
    }
    say('P1 ' + how + ': Send pressed from inside a note sends the check, with that note as it was left', went && await kept() === 10, { went, kept: await kept() });
    await shut(p);
  }
  for (const [bus, leave] of [['x', () => press(p, 'finger', '[data-sheet="gate"] .k-close')], ['back', () => p.goBack()], ['above', async () => { const q = { x: 180, y: 12 }; await p.touch.start(q.x, q.y); await sleep(60); await p.touch.end(); }]]) {
    await sheet(p, 'gate', { busId: bus });
    await press(p, 'finger', item('tyres', 'fail'));
    await p.waitForSelector(note('tyres'), { timeout: 8000 });
    await p.type(note('tyres'), 'worn, ' + bus);
    await leave();
    const asked = await until(() => p.$('.k-dialog [data-v="1"]'), 3000);
    if (asked) await p.click('.k-dialog [data-v="1"]');
    const gone = await until(() => p.evaluate(() => !document.querySelector('[data-sheet="gate"]')), 3000);
    const saved = await until(async () => (((await s.rec('gatechecks', 'g-' + bus)).items || {}).tyres || {}).note === 'worn, ' + bus, 15000);
    say('P1 a note typed and the sheet left by ' + { x: 'its X', back: 'Back', above: 'the page above it' }[bus] + ' is saved', asked && gone && saved, { asked: !!asked, gone, saved });
    if (!gone) await shut(p);
  }
  return p;
}

/* ---- P2 to P5: the supervisor's work, on the phone with a finger and at the desk with the mouse */
async function work(where, how, say, { person, s, pics }) {
  const p = await person('u-sup', where === 'desk' ? K.DESK : K.PHONE);
  const said = (name) => name + ', ' + where + ': ';

  /* P2. Not one of the nine is saved before the last has been tapped. */
  const gate = 'g-' + where, hold = '[data-hold]:not([aria-disabled="true"])';
  const kept = (id) => p.evaluate((x) => DB.get('gatechecks', x).then((r) => ({ status: r.status, ok: Object.keys(r.items).filter((k) => r.items[k].ok === true), no: Object.keys(r.items).filter((k) => r.items[k].ok === false), ac: r.items.ac.photo })), id);
  const saves = () => p.evaluate(() => window.__hold(DB, 'put'));
  await sheet(p, 'gate', { busId: where });
  await p.evaluate(() => { window.__full = true; return true; });
  await press(p, how, item('ac', 'pass'), 30); await press(p, how, item('water', 'pass'), 30);
  await until(async () => (await kept(gate)).ok.length, 15000);
  const past = (await kept(gate)).ok.join();
  say(said('P2') + 'an answer that could not be saved does not stop the next one', past === 'water', past);
  await saves();
  for (const k of ITEMS.slice(0, 9)) await press(p, how, item(k, 'pass'), 30);
  await land(p);
  await until(async () => (await kept(gate)).ok.length === 9, 15000);
  const nine = (await kept(gate)).ok.length;
  say(said('P2') + 'nine answers, each tapped while the ones before it are still being saved, are all kept', nine === 9, nine + ' of 9 kept');
  for (const k of ITEMS.slice(0, 9)) if (!(await p.$(item(k, 'pass') + '.fl-ib-pass'))) { await press(p, how, item(k, 'pass')); await p.waitForSelector(item(k, 'pass') + '.fl-ib-pass', { timeout: 5000 }); }

  /* P3. A better photo of an item that has passed is being saved as the hold begins. On the phone it is saved early in the
     hold, at the desk not before the hold is over and the button says "Releasing". */
  await snap(p, box('data-gphoto', 'ac'), pics[0]);
  await press(p, how, item(ITEMS[9], 'pass'), 30);
  await p.waitForSelector(hold, { timeout: 8000 });
  await p.evaluate(() => { window.__land(); return window.__hold(DB, 'put'); });
  await until(() => p.evaluate(() => window.__asked > 0), 8000);
  const over = (ms) => until(() => p.evaluate((sel) => !document.querySelector(sel), hold), ms);
  await HAND[how].down(p, await spot(p, hold));
  if (where === 'desk') await over(3000); else await sleep(200);
  await land(p);
  await over(3000);
  await HAND[how].up(p);
  const out = await until(async () => { const r = await s.rec('gatechecks', gate); return r.status === 'released' ? r : null; }, 5000) || await s.rec('gatechecks', gate);
  const ok = ITEMS.filter((k) => ((out.items || {})[k] || {}).ok === true).length, shot = ((out.items || {}).ac || {}).photo;
  say(said('P3') + 'the tenth and the hold at once, a photo being saved as it begins: released, with ten answers and that photo', out.status === 'released' && ok === 10 && shot && shot !== '/uploads/old.png', { status: out.status, ok, photo: shot });
  await shut(p);
  await sheet(p, 'gate', { busId: where + '-2' });
  const at = await spot(p, hold);
  await saves();
  await press(p, how, item(ITEMS[9], 'fail'), 30);
  await HAND[how].down(p, at);                             // the button still says that all ten are right
  await over(3000);                                        // now it says "Releasing"
  await land(p);
  await sleep(250);                                        // it is not released: "Send" is what comes there, and not under the finger
  await HAND[how].up(p);
  await until(() => p.evaluate(() => !document.querySelector('[data-hold]')), 5000);
  await sleep(300);
  const not = await kept(gate + '-2');
  say(said('P3') + 'one that is not right after all, and the hold at once: not released, and it is on the check', not.status === 'open' && not.no.join() === ITEMS[9], not);
  await shut(p);

  /* P4: the job card */
  const id = 'crew-' + where, tick = '[data-act="mpToggle"][data-args="u-m1"]';
  const cached = () => p.evaluate((x) => { const c = S.cache.jobcards.filter((r) => r.id === x)[0] || {}; return (c.beforePhotos || []).length; }, id);
  await p.evaluate(() => window.__hold(Cache, 'load'));    // the gate passes the card asks for as it opens: they come behind the list as well
  await sheet(p, 'job', { id });
  await p.waitForSelector(box('data-photo', 'beforePhotos'), { timeout: 8000 });
  await snap(p, box('data-photo', 'beforePhotos'), pics[1]);
  await press(p, how, '[data-act="jCrew"]');
  await press(p, how, tick);
  await p.waitForSelector(tick + ' .fl-check', { timeout: 5000 });
  await land(p);
  const back = await until(async () => await cached() === 1, 5000);
  await sleep(250);
  const list = await p.evaluate((sel) => ({ open: !!document.querySelector('#fl-mp-q'), ticked: !!document.querySelector(sel) }), tick + ' .fl-check');
  if (list.open) await press(p, how, '[data-act="mpDone"]');
  const both = await until(async () => { const r = await s.rec('jobcards', id); return (r.assignees || []).length === 1 && (r.beforePhotos || []).length === 1; }, 6000);
  const drawn = await until(() => p.evaluate(() => { const b = document.querySelector('[data-sheet="job"]'); return !!b && !b.querySelector('.fl-backrow') && !!b.querySelector('img'); }), 3000);
  say(said('P4') + 'a photo that comes back while the crew is being picked leaves the list and its tick', back && list.open && list.ticked, { back, list });
  say(said('P4') + 'the crew and the photo are both on the card, on the server and as it is drawn', both && drawn, { both, drawn });
  await shut(p);

  for (const [what, name, args, camera, act] of [['bus', 'newJob', {}, box('data-photo', 'before'), 'njBus'], ['driver', 'gate', { busId: 'list' }, box('data-gphoto', 'selfie'), 'gElse']]) {
    await sheet(p, name, args);
    await snap(p, camera, pics[0]);
    await press(p, how, '[data-act="' + act + '"]');
    await p.type('#fl-ip-q', 'r');
    await land(p);
    await sleep(500);
    const stays = await p.evaluate(() => { const q = document.querySelector('#fl-ip-q'); return !!q && q.value === 'r'; });
    if (stays) await press(p, how, '[data-act="ipBack"]');
    const there = await until(() => p.$('[data-sheet] img.fl-thumb'), 3000);
    say(said('P4') + 'the list of ' + what + (what === 'bus' ? 'es of a new card' : 's of a gate check') + ' stays, and the photo is there when it is left', stays && there, { stays, there: !!there });
    await shut(p);
  }

  /* P5 */
  const row = (n) => '.fl-card[data-act="flOpen"][data-args="' + where + '-' + n + '"]', opened = (n) => until(() => p.evaluate((t) => Array.from(document.querySelectorAll('[data-sheet="job"]')).some((e) => e.innerText.indexOf(t) >= 0), 'Card ' + where + ' ' + n), 2500);
  const colleague = async (n) => {
    await s.py('S.done("' + where + '-' + n + '")');
    await p.evaluate(() => { Sync.tick(); return true; });
    return until(() => p.evaluate((x) => (S.cache.jobcards.filter((r) => r.id === x)[0] || {}).status === 'done', where + '-' + n), 15000);
  };
  /* The page waits 2 s for a press and no longer (kit.js PRESS_MS). One that this machine itself drew out to more, beside
     other suites, says nothing about that wait: it is made again, on the next two cards, and three such are a red check. */
  let held = {};
  for (const n of [2, 7, 9]) {
    await HAND[how].down(p, await spot(p, row(n)));
    const came = await colleague(n - 1);
    await sleep(300);
    const stood = !!(await p.$(row(n - 1)));
    await HAND[how].up(p);
    const right = await opened(n), after = await until(async () => !(await p.$(row(n - 1))), 3000);
    const ms = await p.evaluate(() => Math.round(window.__press.pointerup - window.__press.pointerdown));
    held = { card: n, came, stood, right, after, ms };
    await shut(p);
    if (ms < 1700) break;
  }
  say(said('P5') + 'a colleague\'s change that arrives while a row is held down is drawn after its click, and that row\'s card opens', held.came && held.stood && held.right && held.after && held.ms < 1700, held);
  if (how !== 'mouse') return p;                            // a finger leaves the box as it lifts, and its click is there before the draw
  await p.type('#fl-yard-q', 'card ' + where);
  const later = await colleague(3);
  await sleep(300);
  const waited = !!(await p.$(row(3)));
  await press(p, how, row(4), 350);
  const right2 = await opened(4), after2 = await until(async () => !(await p.$(row(3))), 3000);
  say(said('P5') + 'one that waited for the search box waits for the press that leaves it', later && waited && right2 && after2, { later, waited, right2, after2 });
  return p;
}

/* ---- P6: afterPress on a page with nothing else on it. `did` keeps what happened on the page, in order. */
async function kit(say, { browser }) {
  const p = await K.pageOn(await browser.newContext(K.PHONE));
  await p.setContent('<!DOCTYPE html><body style="margin:0"><textarea id="t" style="position:absolute;top:10px;left:10px;width:200px;height:60px"></textarea>' +
    '<div id="b" style="position:absolute;top:100px;left:10px"><button id="go" style="width:200px;height:60px">Next</button></div><div style="height:3000px"></div></body>');
  for (const f of ['words.js', 'icons.js', 'kit.js']) await p.addScriptTag({ content: fs.readFileSync(path.join(ROOT, 'next', f), 'utf8') });
  if (!(await p.evaluate(() => typeof Kit.afterPress === 'function'))) { say('P6 Kit.afterPress is there', false, 'no such function'); return p; }
  await p.evaluate(() => {
    const b = document.getElementById('b'), full = b.innerHTML, one = (n) => () => { did.push(n); at[n] = performance.now(); };
    window.did = []; window.at = {}; window.a = one('a'); window.b = one('b'); window.onUp = window.onClick = null;
    window.draw = (none) => { b.innerHTML = none ? '' : full; if (!none) b.firstChild.addEventListener('click', () => { did.push('click'); if (onClick) onClick(); onClick = null; }); };
    draw();
    const again = () => { did.push('drawn'); draw(); };
    document.getElementById('t').addEventListener('change', () => { did.push('change'); Kit.afterPress(again); });
    document.addEventListener('pointerdown', () => { at.down = performance.now(); }, true);
    document.addEventListener('pointerup', () => { at.up = performance.now(); if (onUp) onUp(); onUp = null; }, true);
    document.addEventListener('pointercancel', () => { did.push('cancel'); }, true);
    return true;
  });
  /* what has happened since it was asked last, once there are n of them */
  const did = async (n) => { if (n) await until(() => p.evaluate((k) => did.length >= k, n), 4000); return p.evaluate(() => did.splice(0).join(' ')); };
  const button = { x: 100, y: 130 }, beside = { x: 100, y: 300 };

  await p.evaluate(() => {
    const down = (o) => document.body.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ bubbles: true, isPrimary: true, pointerId: 7 }, o)));
    Kit.afterPress(a); did.push('back');
    down({ button: 2 }); down({ isPrimary: false });
    Kit.afterPress(b); did.push('back');
    return true;
  });
  const none = await did();
  say('P6 no press on: what asks runs before afterPress returns; the mouse\'s other button and a second finger are none', none === 'a back b back', none);

  for (const how of ['mouse', 'finger']) {
    let held, then;
    /* made again when the machine stood still in the middle, and the press lasted longer than anything waits (2 s, below) */
    for (let turn = 0, long = true; long && turn < 4; turn++) {
      await p.type('#t', 'x');
      await did();
      await HAND[how].down(p, button);
      await p.evaluate(() => { Kit.afterPress(a); Kit.afterPress(b); Kit.afterPress(a); return true; });
      await sleep(150);
      held = await did();
      await HAND[how].up(p);
      long = await p.evaluate(() => at.up - at.down > 1900);
      then = await did(long ? 0 : how === 'mouse' ? 4 : 5);
      if (long) { await sleep(500); await did(); }
    }
    say('P6 ' + how + ': what asks during a press runs once it has had its click, once each and in order, and the field that was left is drawn then too',
      how === 'mouse' ? held === 'change' && then === 'click drawn a b' : held === '' && then === 'change click a b drawn', { held, then });
  }

  await HAND.mouse.down(p, button);
  await p.evaluate(() => { Kit.afterPress(a); onClick = () => Kit.afterPress(b); return true; });
  await HAND.mouse.up(p);
  const own = await did(3);
  say('P6 what the click itself asks for is not held: it runs before what waited', own === 'click b a', own);

  await HAND.finger.down(p, button);
  await p.evaluate(() => { Kit.afterPress(a); return true; });
  for (let y = 120; y > 0; y -= 20) { await p.touch.move(100, y); await sleep(16); }
  const scrolled = await did(2);
  await sleep(200);                                        // still before it lifts, so that the page does not run on
  await HAND.finger.up(p);
  say('P6 a press the browser took for a scroll is over at once, the finger still down', scrolled === 'a cancel', scrolled);
  await p.evaluate(() => { window.scrollTo(0, 0); return true; });
  await until(() => p.evaluate((q) => document.elementFromPoint(q.x, q.y).id === 'go', button), 3000);

  await HAND.mouse.down(p, button);
  await p.evaluate(() => { draw('none'); onUp = () => { Kit.afterPress(a); Kit.afterPress(() => { throw new Error('told to'); }); Kit.afterPress(b); }; return true; });
  await HAND.mouse.up(p);
  const lost = { did: await did(2), ms: await p.evaluate(() => Math.round(at.a - at.up)), threw: await until(() => p.wrong.splice(0).join().indexOf('told to') >= 0, 2000) };
  say('P6 a press that ends in no click is waited for 0.4 s after the lift; one that throws does not stop the next', lost.did === 'a b' && lost.ms > 250 && lost.ms < 1500 && lost.threw, lost);

  await p.evaluate(() => { draw(); return true; });
  await HAND.mouse.down(p, button);
  await p.evaluate(() => { draw('none'); return true; });
  await HAND.mouse.up(p);                                  // no click again, and its 0.4 s are running
  await p.evaluate(() => { draw(); return true; });
  await HAND.mouse.down(p, button);
  await p.evaluate(() => { Kit.afterPress(a); return true; });
  await sleep(500);
  const second = await did();
  await HAND.mouse.up(p);
  const its = await did(2);
  say('P6 a press that begins before the last one is over is waited for itself', second === '' && its === 'click a', { second, its });

  await HAND.finger.down(p, beside);
  await p.evaluate(() => { at.asked = performance.now(); Kit.afterPress(a); return true; });
  const end = { did: await did(1), ms: await p.evaluate(() => Math.round(at.a - at.asked)) };
  await HAND.finger.up(p);
  say('P6 nothing waits longer than 2 s, and no less than the gate\'s hold (1.5 s)', end.did === 'a' && end.ms > 1900 && end.ms < 3500, end);

  await p.evaluate(() => { document.getElementById('go').focus(); return true; });
  await p.space.down();
  await p.evaluate(() => { Kit.afterPress(() => { did.push('drawn'); draw(); }); return true; });
  await sleep(150);
  const under = await did();
  await p.space.up();
  const bar = await did(2);
  say('P6 the space bar held down on a button is a press: the page is drawn after its click', under === '' && bar === 'click drawn', { under, bar });

  await p.evaluate(() => { document.body.innerHTML = ''; return true; });
  await p.addStyleTag({ content: ['tokens.css', 'kit.css'].map((f) => fs.readFileSync(path.join(ROOT, 'next', f), 'utf8')).join('\n') });
  for (const how of ['mouse', 'finger']) await twoTaps(p, how, say, 'on the phone, ' + how, true, (which) => p.evaluate((w) => {
    const s = window.__sheet(w);
    s.onOpen(Kit.sheet.open(s));                           // what App does for a sheet of the app
    return true;
  }, which));
  return p;
}

/* Two sheets, one over the other, with their buttons in the same place: `below` counts what is pressed on it, and `above`
   closes a twentieth of a second after its Save was pressed, as a save on this device takes. `open(which)` opens one. */
const SHEETS = () => {
  window.__got = []; window.__up = []; window.__shut = window.__tapped = 0;
  const gone = () => { window.__shut = performance.now(); };
  window.__sheet = (which) => ({
    name: 'two-' + which, title: which, detent: 'large', body: '<p style="height:80px"></p><button type="button" class="k-btn" data-act="other" style="height:48px;width:200px">Other</button>',
    actions: ['<button type="button" class="k-btn k-btn-p" data-act="go" style="width:100%;height:50px">' + which + '</button>'],
    onOpen: (h) => {
      if (window.__up.indexOf(h) < 0) window.__up.push(h);
      Kit.on(h.el, 'other', () => { window.__got.push('other ' + which); });
      Kit.on(h.el, 'go', () => {
        window.__got.push(which);
        if (which === 'above') setTimeout(() => { gone(); h.close(); }, 50);
        else if (which === 'asks') Kit.dialog({ title: 'Sure?', ok: 'Yes' }).then((v) => { gone(); window.__got.push('answer ' + v); });
      });
    }
  });
  window.addEventListener('click', () => { window.__tapped = performance.now(); }, true);
  return true;
};
async function twoTaps(p, how, say, where, keys, open) {
  const got = () => p.evaluate(() => window.__got.splice(0).join(', '));
  const tap = async (q) => { await HAND[how].down(p, q); await HAND[how].up(p); };
  const middle = (sel) => spot(p, sel);
  /* off the page, seen as the page itself sees it: the next tap comes at once */
  const gone = (sel) => p.evaluate((q) => new Promise((go, no) => {
    const end = performance.now() + 4000;
    (function look() { if (!document.querySelector(q)) go(true); else if (performance.now() > end) no(new Error('still there: ' + q)); else requestAnimationFrame(look); })();
  }), sel);
  const of = (which, act) => '[data-sheet="two-' + which + '"] [data-act="' + act + '"]';
  /* a tap on `first`, and one on `then` as soon as nothing matches `over` any more (null: after `ms`). Done again when the
     machine stood still in between, and the second came too late to be one of two. */
  const twice = async (start, first, then, over, ms) => {
    for (let turn = 0; turn < 20; turn++) {
      await start();
      const q = await middle(first), at = then ? await middle(then) : q;
      await got();
      await tap(q);
      if (over) await gone(over); else await sleep(ms);
      await tap(at);
      const late = await p.evaluate(() => Math.round(window.__tapped - window.__shut));
      await sleep(450);
      const did = await got();
      if (late < 430) return did;
    }
    return 'never two quick taps, the machine is too busy';
  };
  await p.evaluate(SHEETS);
  await open('below');
  const under = await middle(of('below', 'go')), other = await middle(of('below', 'other'));
  const above = () => open('above'), GONE = '[data-sheet="two-above"]';
  const same = await twice(above, of('above', 'go'), null, GONE), there = await middle(of('below', 'go'));
  say('P8 ' + where + ': two quick taps on a Save, and the button of the sheet below in that place is not pressed', same === 'above' && Math.abs(under.y - there.y) < 2 && Math.abs(under.x - there.x) < 2, { same, under, there });
  const soon = await twice(above, of('above', 'go'), null, null, 120);
  say('P8 ' + where + ': nor is its own Save pressed again while the sheet goes', soon === 'above', soon);
  await sleep(200); await tap(under); await sleep(100);
  const next = await got();
  say('P8 ' + where + ': the same place half a second later is taken', next === 'below', next);
  await open('above'); await tap(await middle(of('above', 'go')));
  await gone(GONE);
  await tap(other); await sleep(100);
  const beside = await got();
  say('P8 ' + where + ': the next tap on another place is taken at once', beside === 'above, other below', beside);
  /* gone by a key (a sheet of the phone's; the desk's pane has none): that was no tap, and the next one is taken at once */
  if (keys) {
    await open('above');
    const key = await middle(of('above', 'other'));
    await tap(key); await p.press('Escape');
    await gone(GONE);
    await tap(key); await sleep(100);
    const esc = await got();
    say('P8 ' + where + ': a sheet that went by Escape leaves the next tap alone', esc === 'other above, other below', esc);
  }
  /* the close buttons of two sheets stand in one place, and who closes both presses there twice (the desk: the Back of two
     sheets that stand on a third) */
  if (!keys) await open('asks');
  await open('above');
  const X = keys ? ' .k-close' : ' .dk-back', left = () => p.evaluate(() => Array.prototype.map.call(document.querySelectorAll('[data-sheet^="two-"]'), (e) => e.getAttribute('data-sheet')).join());
  const x = await middle(GONE + X);
  await tap(x); await gone(GONE); await tap(x); await sleep(400);
  const both = await left();
  say('P8 ' + where + ': two sheets are closed with two quick taps on their close buttons', both === (keys ? '' : 'two-below'), both);
  /* a question over a sheet: its Yes, twice, with a button of the sheet in that place */
  await open('asks');
  const asked = await twice(async () => {
    await p.evaluate(() => { const b = document.getElementById('two-under'); if (b) b.remove(); return true; });
    await tap(await middle(of('asks', 'go')));
    const q = await middle('.k-dialog [data-v="1"]');
    await p.evaluate((x) => {
      const b = document.createElement('button');
      b.id = 'two-under'; b.style.cssText = 'position:fixed;z-index:50;left:' + (x.x - 60) + 'px;top:' + (x.y - 25) + 'px;width:120px;height:50px';
      b.addEventListener('click', () => window.__got.push('under the question'));
      document.querySelector('[data-sheet="two-asks"]').appendChild(b);
      return true;
    }, q);
  }, '.k-dialog [data-v="1"]', null, '.k-dialog');
  say('P8 ' + where + ': two quick taps on a question\'s Yes are one answer', asked === 'answer true', asked);
  await p.evaluate(() => { document.getElementById('two-under').remove(); return true; });
  await p.evaluate(() => { window.__up.splice(0).reverse().forEach((h) => { try { h.close(); } catch (e) { /* gone already */ } }); return true; });
  await sleep(400);
}
/* the same at the office's desk, where a sheet stands in the pane beside the list */
async function deskTaps(say, { person }) {
  const p = await person('u-sup', K.DESK);
  await twoTaps(p, 'mouse', say, 'at the desk', false, (which) => p.evaluate((w) => {
    if (!window.__two) { window.__two = true; ['below', 'above', 'asks'].forEach((n) => App.defineSheet('two-' + n, () => window.__sheet(n))); }
    App.context().open('two-' + w);
    return true;
  }, which));
  return p;
}

/* ---- P7: [what draws, how it is opened (answers the button to press), what makes it draw (null: the press itself, leaving
   a field), and { edge: pressed just inside its upper edge, how: 'finger' }]. The mouse, unless it says otherwise: a finger
   loses a press only where things move, a mouse wherever they are drawn. */
const job = (id, act, yes) => async (p) => {                 // a job card, one of its own buttons pressed and the save still under way
  await sheet(p, 'job', { id });
  await p.waitForSelector('[data-act="' + act + '"]', { timeout: 5000 });
  await p.evaluate(() => window.__hold(DB, 'put'));
  await press(p, 'mouse', '[data-act="' + act + '"]');
  if (yes) { await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 5000 }); await p.click('.k-dialog [data-v="1"]'); await until(() => p.evaluate(() => !document.querySelector('.k-dialog')), 3000); }
  return '[data-sheet="job"] [data-act="jMove"]';
};
/* two trips of today and two matches to look at, as the office's answer has them */
const trips = (p) => p.evaluate(() => {
  const at = Date.now(), trip = (n) => ({ serviceId: 's' + n, date: '2026-01-0' + n, route: 'Route ' + n, dep: null, depSched: at - 36e5, state: 'late', delayMin: 30 + n, reg: 'XX00PR0009', regText: 'XX00 PR 0009', source: 'office', lastPing: at, stops: [] });
  Sync.busRead = (which) => Promise.resolve({ ok: true, body: which === 'fix' ? { daysMeasured: 9, matches: [1, 2].map((n) => ({ rbId: 'r' + n, itsId: 'i' + n, rbName: 'One ' + n, itsName: 'Two ' + n })) } : { services: 2, trips: [trip(1), trip(2)], computedAt: at } });
  return true;
});
/* another bus chosen for the first trip on the list, and what the office answers kept back. The list of buses did not come
   once, in a run of every suite (26 Dec 2026), and in 162 more runs on a busy machine it always did: the next time the
   check says whether the press was a click, and what became of it. */
const another = async (p, answer) => {
  await press(p, 'mouse', '.bt-c [data-act="btTrip"]'); await press(p, 'mouse', '[data-act="btChange"]');
  try { await p.waitForSelector('.bt-pick', { timeout: 5000 }); } catch (e) {
    throw new Error(e.message + ' ' + JSON.stringify(await p.evaluate(() => { const t = NextOnTime._trip(); return { now: performance.now(), press: window.__press, trip: t && { mode: t.mode, open: t.open, buses: t.buses.length },
      sheets: Array.from(document.querySelectorAll('[data-sheet]')).map((x) => x.getAttribute('data-sheet')).join() }; })));
  }
  await p.evaluate((a) => window.__hold(Sync, 'busSave', a), answer); await press(p, 'mouse', '.bt-pick .k-row:nth-of-type(3)');
};
/* a login asked for in a person's sheet, and the server's answer to it kept back */
const login = async (p, id, fails) => {
  await sheet(p, 'person', { id }); await p.waitForSelector('[data-control="person-makepin"]', { timeout: 5000 });
  await p.evaluate((no) => window.__hold(Sync, 'registerRoster', no ? { then: (yes, not) => not(new Error('told to')) } : { pins: {} }), !!fails);
  await press(p, 'mouse', '[data-control="person-makepin"]');
  await until(() => p.evaluate(() => window.__asked > 0), 5000);
  /* the login's own record was written first, and the sheet is drawn for that: a moment later on a busy machine */
  await until(() => p.evaluate(() => !document.querySelector('[data-control="person-makepin"]')), 5000);
  return '[data-control="person-docs"] [data-act="slot"]';
};
const SAVED = { ok: true, body: { reg: 'XX00PR0001', regText: 'XX00 PR 0001', source: 'office' } };
const PLACES = (pics) => ({
  phone: [
    ['the passes, their stores read again', async (p) => {
      /* one more pass is there by then. What the second drawing changed was that nothing is called arriving any more, when the
         sheet had opened while it was: a moment earlier or later there was nothing to draw (Chrome 109, 5 runs of 21) */
      await p.evaluate(() => App.context().load(['gatepasses', 'components', 'buses', 'jobcards', 'users', 'meta']).then(() => {
        window.__hold(Cache, 'load');
        return DB.bulkPutRaw('gatepasses', [{ id: 'gp-late', no: 'GP-2', busId: 'yard', regNo: 'XX00 PR 0009', vendorName: 'Test Works', unitName: 'Pump', status: 'issued', issuedAt: Date.now(), updatedAt: Date.now() }]);
      }));
      await sheet(p, 'passes'); return '[data-act="gpView"][data-args="all"]';
    }, land],
    ['on time, read again after its two minutes', async (p) => { await trips(p); await sheet(p, 'ontime', { seg: 'now' }); return '.bt-c [data-act="btTrip"]'; },
      (p) => p.evaluate(() => { NextOnTime._view().nowAt = 0; window.dispatchEvent(new Event('online')); return true; })],
    ['on time, a match confirmed', async (p) => {
      await sheet(p, 'ontime', { seg: 'fix' }); await press(p, 'mouse', '[data-act="btMatchYes"]'); await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 5000 });
      await p.evaluate(() => window.__hold(Sync, 'busSave', { ok: true, body: {} })); await p.click('.k-dialog [data-v="1"]');
      await until(() => p.evaluate(() => !document.querySelector('.k-dialog')), 3000); return '.bt-match:last-child [data-act="btMatchNo"]';
    }, land],
    ['one trip, its bus saved', async (p) => { await sheet(p, 'ontime', { seg: 'now' }); await another(p, SAVED); return '[data-act="btBack"]'; }, land],
    ['one trip, its bus not saved', async (p) => { await sheet(p, 'ontime', { seg: 'now' }); await another(p, { ok: false, kind: 'server' }); return '[data-act="btBack"]'; }, land],
    ['the bus map, read again after its minute', async (p) => {
      await p.evaluate(() => { Sync.fleet = () => Promise.resolve([1, 2, 3].map((n) => ({ reg: 'XX00 PR 000' + n, lat: 26.9 + n / 100, lng: 75.8, lastPing: Date.now() - 60000, speedKph: 0, ignition: false }))); return true; });
      await sheet(p, 'busMap'); return '.bm-list .bm-go';
    }, (p) => p.evaluate(() => { NextBusMap._state().readAt = 0; window.dispatchEvent(new Event('online')); return true; })],
    ['a person, a login that was asked for and not made', (p) => login(p, 'yard-2', true), land],
    ['the staff logins, a new name saved after its sheet was left', async (p) => {
      await sheet(p, 'staffLogins'); await sheet(p, 'lgRename', { id: 'u-m1' }); await p.type('#lg-name', 'x'); await p.evaluate(() => window.__hold(Sync, 'renameStaff', {}));
      await press(p, 'mouse', '[data-act="lgSaveGo"]'); await press(p, 'mouse', '[data-sheet="lgRename"] .k-close'); await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 5000 }); await p.click('.k-dialog [data-v="1"]');
      await until(() => p.evaluate(() => !document.querySelector('.k-dialog, [data-sheet="lgRename"]')), 3000); return '[data-act="lgStaffOpen"]';
    }, land],
    ['stock arrived, its stores that could not be read', async (p) => { await p.evaluate(() => window.__hold(Cache, 'load', { then: (yes, no) => no(new Error('told to')) })); await sheet(p, 'stockIn'); return '[data-act="ctAddItem"]'; }, land],
    ['the pieces, one taken off its bus', async (p) => { await sheet(p, 'pieces'); return '[data-act="gpState"][data-args="removed"]'; }, (p) => p.evaluate(() => { NextPasses.removeFlow(App.context(), 'c-1'); return true; })],
    ['a unit received back, the photo of its bill', async (p) => { await sheet(p, 'passBack', { passId: 'gp-1' }); await snap(p, 'label:has(> #gp-bill-photo)', pics[0]); return '[data-act="gpWhere"][data-args="shelf"]'; }, land],
    ['the refused changes, their names read', async (p) => {
      await p.evaluate(() => { window.__refused = [{ key: 'jobcards|crew-phone', store: 'jobcards', id: 'crew-phone', reason: 'no', at: 1 }]; Sync.refused = () => window.__refused.slice(); return window.__hold(DB, '_rawGet'); });
      await sheet(p, 'pfRefused'); return '[data-act="pfFix"]';
    }, land],
    ['the refused changes, one more', async (p) => { await sheet(p, 'pfRefused'); await sleep(150); return '[data-act="pfFix"]'; },
      (p) => p.evaluate(() => { window.__refused.unshift({ key: 'jobcards|crew-desk', store: 'jobcards', id: 'crew-desk', reason: 'no', at: 2 }); Profile.refusedNow(1, []); return true; })]
  ],
  desk: [
    ['a paper of a bus, its photo', async (p) => { await sheet(p, 'busPaper', { busId: 'yard', kind: 'fitness' }); await snap(p, box('data-ba-photo', 'paper'), pics[0]); return box('data-ba-photo', 'paper'); }, land],
    ['a service, the photo before', async (p) => { await sheet(p, 'busService', { busId: 'yard' }); await snap(p, box('data-ba-photo', 'before'), pics[0]); return box('data-ba-photo', 'after'); }, land],
    ['a fill put right, a place that is none, left by the press', async (p) => { await sheet(p, 'fuelEdit', { id: 'f-1', kind: 'fuel' }); await p.type('#ba-place', 'the pump'); return 'label:has(> #n4-full)'; }, null, { edge: true }],
    ['the names on the passenger lists, the signal back', async (p) => {
      await p.evaluate(() => App.context().load(['rbassign', 'rbalias', 'rbaliasai']).then(() => true)); await sheet(p, 'rvNames'); return '[data-act="crNot"]';
    }, online],
    ['the names on the passenger lists, one answered and its card gone', async (p) => {
      await sheet(p, 'rvNames'); await p.waitForSelector('[data-act="crNot"]', { timeout: 5000 }); await p.evaluate(() => window.__hold(DB, 'put')); await press(p, 'finger', '[data-act="crNot"]');
      return '.fl-icard:not(:has([aria-disabled="true"])) [data-act="crNot"]';
    }, land, { how: 'finger' }],
    ['a paper of a person, the signal gone', async (p) => { await sheet(p, 'crewDoc', { crewId: 'yard-1', kind: 'license' }); return 'label:has(> #cr-docphoto)'; }, (p) => p.setOffline(true)],
    ['the import from Excel, the signal back', async (p) => { await sheet(p, 'importExcel'); return '.ix-pick'; }, online],
    ['a person, the answer about a login asked for', (p) => login(p, 'yard-1'), land],
    ['the staff logins, the signal back', async (p) => { await sheet(p, 'staffLogins'); return '[data-act="lgStaffOpen"]'; }, online],
    ['stock arrived, the photo of its bill', async (p) => { await sheet(p, 'stockIn'); await snap(p, 'label:has(> #ct-bill-photo)', pics[0]); return '[data-act="ctAddItem"]'; }, land],
    ['a stop of a route, moved', async (p) => { await sheet(p, 'routeStop', { busId: 'yard', stopId: 's3' }); await p.waitForSelector('[data-act="rtMove"]'); await p.evaluate(() => window.__hold(DB, 'put')); await press(p, 'mouse', '[data-act="rtMove"]'); return '[data-act="rtMove"]'; }, land],
    ['a new job card, its photo', async (p) => { await sheet(p, 'newJob', { busId: 'yard' }); await snap(p, box('data-photo', 'before'), pics[0]); return '[data-act="njPrio"][data-args="low"]'; }, land],
    ['the job done, its photo', async (p) => { await sheet(p, 'done', { id: 'crew-desk' }); await snap(p, box('data-photo', 'after'), pics[0]); return box('data-photo', 'after'); }, land],
    ['a job card, signed off', job('j-done', 'jVerify'), land],
    ['a job card, its bus gone out', job('j-out', 'jOut'), land],
    ['a job card, closed on the bill of the garage it is at', job('j-bill', 'jClose'), land],
    ['a job card, who is on it saved', async (p) => {
      await sheet(p, 'job', { id: 'j-away' }); await press(p, 'mouse', '[data-act="jCrew"]'); await press(p, 'mouse', '[data-act="mpToggle"][data-args="u-m1"]');
      await p.evaluate(() => window.__hold(DB, 'put')); await press(p, 'mouse', '[data-act="mpDone"]'); return '.fl-editbtn';
    }, land],
    ['a job card, its bus back in the yard', job('j-away', 'jBack', true), land],
    ['a gate check, the driver\'s photo', async (p) => { await sheet(p, 'gate', { busId: 'yard' }); await snap(p, box('data-gphoto', 'selfie'), pics[0]); return '[data-act="gDriver"]'; }, land],
    ['a gate check, started', async (p) => {
      await sheet(p, 'gate', { busId: 'yard' }); await snap(p, box('data-gphoto', 'selfie'), pics[0]); await land(p); await p.waitForSelector('[data-act="gStart"]:not([aria-disabled="true"])', { timeout: 5000 });
      await p.evaluate(() => window.__hold(DB, 'put')); await press(p, 'mouse', '[data-act="gStart"]'); return '[data-act="gDriver"]';
    }, land],
    ['a gate check, a photo that did not go', async (p) => { await sheet(p, 'gate', { busId: 'own' }); await snap(p, box('data-gphoto', 'ac'), pics[0]); return item('cabin', 'fail'); }, async (p) => { await p.setOffline(true); await land(p); }],
    ['a gate check, its sending not saved', async (p) => {
      await sheet(p, 'gate', { busId: 'own' }); await p.waitForSelector('[data-act="gSend"]', { timeout: 5000 });
      await p.evaluate(() => window.__hold(DB, 'put', { then: (yes, no) => no(new Error('told to')) })); await press(p, 'mouse', '[data-act="gSend"]'); return item('cabin', 'fail');
    }, land],
    ['the on-time page, the bus of the trip open beside it saved', async (p) => { await trips(p); await press(p, 'mouse', '.dk-side [data-act="dkGo"][data-args="ontime"]'); await another(p, SAVED); return '#screen .bt-c [data-act="btTrip"]'; }, land]
  ]
});
async function places(where, say, o) {
  const { person, pics } = o;
  const p = await person('u-owner', where === 'desk' ? K.DESK : K.PHONE);
  for (const [name, open, draws, more] of PLACES(pics)[where]) {
    const hand = HAND[(more && more.how) || 'mouse'];
    let got = null, held = null;
    /* Nothing waits longer than 2 s for a press (P6). One that a machine standing still made that long shows nothing of
       what is asked here, and is made again. */
    for (let turn = 0; turn < 4 && (!turn || held && held.long); turn++) { try {
      const sel = await open(p), q = await seen(p, sel, more && more.edge);
      await p.evaluate((x) => window.__watch(x), sel);
      await hand.down(p, q);
      if (draws) await draws(p);
      await sleep(220);
      held = await p.evaluate(() => ({ drawn: window.__seen.drawn, here: window.__seen.here(), long: performance.now() - window.__seen.at > 1900 }));
      await hand.up(p);
      await until(() => p.evaluate(() => window.__seen.clicks && window.__seen.drawn), 2500);
      got = await p.evaluate(() => ({ clicks: window.__seen.clicks, before: window.__seen.before, drawn: window.__seen.drawn }));
    } catch (e) { got = { error: e.message }; await hand.up(p).catch(() => {}); }
    await p.setOffline(false);
    await land(p);
    await shut(p);
    }
    say('P7 ' + name + ': the press is taken, and then it is drawn', !!held && held.here && held.drawn === 0 && got.clicks === 1 && got.before === 0 && got.drawn > 0, { held, got });
  }
  return p;
}

/* Sixteen cards that wait to be signed off, so that the Inbox scrolls; and report(id), a driver's report, which stands
   above them all when it comes. Put in when the others are done: they count the cards of the yard. */
const INBOX = `
c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
for n in range(1, 17):
    rev = S._upsert_record(c, "jobcards", "iq-%02d" % n, {"id": "iq-%02d" % n, "busId": "yard", "problem": "Waiting %d" % n, "priority": "medium", "type": "general", "status": "done",
        "assignees": [], "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - 30 * DAY, "closedAt": now - (n + 1) * DAY, "closedBy": "u-owner"}, now, rev)
c.commit(); c.close()
def report(id):
    c = S.db(); S._upsert_record(c, "driverreports", id, {"id": id, "busId": "yard", "status": "open", "category": "Brakes", "problem": "Brakes " + id, "at": S.now_ms()}, S.now_ms(), S._base_rev(c)); c.commit(); c.close()
S.report = report`;

async function inbox(say, { person, s }) {
  await s.py(INBOX);
  const p = await person('u-sup', K.PHONE);
  /* R6d. Its first opening: some of the kinds have been read by the page before, the others are read now. The list drawn
     of the first ones, and the whole one, begin at the same height. In Hindi the buttons above it take two lines once
     their numbers are in, and the list went down by 60 pixels, under a finger on its way to the first row. */
  for (const lang of ['hi', 'en']) {
    await p.evaluate((l) => { localStorage.setItem('nextLang', l); return true; }, lang);
    await p.goto(ORIGIN + '/next/'); await K.synced(p); await p.evaluate(TOOLS);
    await until(() => p.evaluate(() => !!(S.cache.jobcards || []).length), 8000);
    await p.evaluate(() => window.__hold(Cache, 'load'));
    await press(p, 'finger', '[data-act="tab"][data-args="inbox"]');
    const at = () => p.evaluate(() => { const l = document.querySelector('[data-n4-list]'), n = Array.from(document.querySelectorAll('[data-act="n4Chip"] .k-chip-n')).map((e) => e.innerText.trim()).join('');
      return { top: l && Math.round(l.getBoundingClientRect().top), rows: l ? l.querySelectorAll('[data-act="n4Item"]').length : 0, counted: /[0-9]/.test(n) }; });
    await until(async () => (await at()).rows > 0, 8000);
    const first = await at();
    await land(p);
    await until(async () => (await at()).counted, 8000);
    const whole = await at();
    say('R6d the first list of the Inbox, ' + (lang === 'hi' ? 'in Hindi' : 'in English') + ', stays at its height when the rest has been read', first.rows > 0 && !first.counted && whole.counted && first.top === whole.top, { first, whole });
  }
  await press(p, 'finger', '[data-act="tab"][data-args="inbox"]');
  await until(() => p.evaluate(() => document.querySelectorAll('[data-act="n4Item"]').length >= 16), 10000);
  await p.evaluate(() => {
    window.__hit = []; window.__moved = window.__down = 0;
    document.addEventListener('click', (e) => { const r = e.target.closest('[data-act="n4Item"]'); if (r) window.__hit.push(r.getAttribute('data-args')); }, true);
    document.addEventListener('scroll', () => { window.__moved = performance.now(); }, true);
    document.addEventListener('pointerdown', () => { window.__down = performance.now(); }, true);
    document.querySelector('.fr-screen').scrollTop = 200;
    return true;
  });
  await sleep(900);
  /* a hand that goes on scrolling, a pixel to and fro; and when a report that was sent for is here, and when it is drawn */
  const scrolling = async () => { await p.evaluate(() => { let d = 1; window.__roll = setInterval(() => { document.querySelector('.fr-screen').scrollTop += d; d = -d; }, 80); return true; }); await sleep(300); };
  const stopped = () => p.evaluate(() => { clearInterval(window.__roll); return true; });
  const fetch = async (id, cut) => {
    await s.py('S.report("' + id + '")');
    await p.evaluate((a) => {
      const w = window.__t = { came: 0, drawn: 0, off: !a.cut }, row = '[data-act="n4Item"][data-args="unsafe:' + a.id + '"]', real = window.fetch;
      window.__back = () => { window.fetch = real; window.dispatchEvent(new Event('online')); };
      const look = setInterval(() => {
        if (!w.came && (S.cache.driverreports || []).some((r) => r.id === a.id)) { w.came = performance.now(); if (a.cut) window.fetch = () => Promise.reject(new TypeError('Failed to fetch')); }
        if (w.came && !w.off) { if (Sync.info().status === 'offline') w.off = true; else Sync.tick(); }      // its next question gets no answer, and it says so
        if (w.came && !w.drawn && document.querySelector(row)) w.drawn = performance.now();
        if (w.drawn && w.off) clearInterval(look);
      }, 10);
      Sync.tick();
      return true;
    }, { id, cut: !!cut });
  };
  const came = () => until(() => p.evaluate(() => !!window.__t.came && window.__t.off), 20000);
  const took = async () => { await until(() => p.evaluate(() => !!window.__t.drawn), 20000); return p.evaluate(() => (window.__t.drawn ? Math.round(window.__t.drawn - window.__t.came) : -1)); };

  const aimed = () => p.evaluate(() => { const r = document.elementFromPoint(120, 380).closest('[data-act="n4Item"]'), b = r.getBoundingClientRect(); window.__hit = []; return { x: 120, y: b.top + b.height / 2, id: r.getAttribute('data-args'), scrolled: document.querySelector('.fr-screen').scrollTop }; });
  const tap = async (aim) => { await sleep(200); await HAND.finger.down(p, aim); await sleep(60); await HAND.finger.up(p); return until(() => p.$('.k-sheet[data-sheet="inboxItem"]'), 3000); };
  /* The finger comes down while the page still waits for it (session.js STILL_MS, 600, and HELD_MS, 3000). One that this
     machine brought down later than that is another finger: the page may have moved by then, and it comes again.
     The second time the signal goes as the report is there. What the status draws took the report with it (25 Dec 2026). */
  for (const cut of [false, true]) for (let n = 1; ; n++) {
    const aim = await aimed();
    await scrolling();
    await fetch((cut ? 'r-cut-' : 'r-moving-') + n, cut);
    const there = await came();
    await stopped();
    const open = await tap(aim), hit = await p.evaluate(() => window.__hit), drawn = await took();
    const late = await p.evaluate(() => Math.max(window.__down - window.__moved, window.__down - window.__t.came - 2400));
    if (cut) await p.evaluate(() => { window.__back(); return true; });
    if (late > 550 && n < 5) { await shut(p); await sleep(900); continue; }
    say('R6c a report arrives while the Inbox is scrolled' + (cut ? ', the signal goes' : '') + ' and the finger comes down 200 ms later: the row under it opens', there && aim.scrolled > 0 && !!open && hit.join() === aim.id && drawn >= 0, { aim, hit, late, drawn, open: !!open });
    await shut(p);
    if (cut) await until(() => p.evaluate(() => Sync.info().status === 'synced'), 20000);
    break;
  }

  /* A page is told of a scroll with its next frame, and on a machine short of time that frame is late: here no frame comes
     until the report has been on the phone for 300 ms, and the finger 200 ms after it. */
  await sleep(900);
  {
    const aim = await aimed();
    await p.evaluate(() => {
      const raf = window.requestAnimationFrame, asked = [], box = document.querySelector('.fr-screen');
      const untold = (e) => e.stopImmediatePropagation();
      window.requestAnimationFrame = (fn) => { asked.push(fn); return asked.length; };
      window.addEventListener('scroll', untold, true);
      window.__frame = () => { window.removeEventListener('scroll', untold, true); window.requestAnimationFrame = raf; box.dispatchEvent(new Event('scroll')); asked.forEach((fn) => fn(performance.now())); };
      return true;
    });
    await scrolling();
    await fetch('r-late');
    const there = await came();
    await sleep(300);
    await stopped();
    await p.evaluate(() => { window.__frame(); return true; });
    const open = await tap(aim), hit = await p.evaluate(() => window.__hit), late = await p.evaluate(() => window.__down - window.__moved), drawn = await took();
    say('R6c the same on a machine that is late to say that the page is being scrolled', there && !!open && hit.join() === aim.id && drawn >= 300, { aim, hit, late, drawn, open: !!open });
    await shut(p);
  }

  /* at once: the fastest of three, for one of them can have been this machine's own waiting */
  const still = [];
  for (let n = 1; n < 4 && !still.some((ms) => ms >= 0 && ms < 500); n++) { await sleep(900); await fetch('r-still-' + n); still.push(await took()); }
  say('R6c on a page nobody touches, what arrives is drawn at once', still.some((ms) => ms >= 0 && ms < 500), { ms: still });

  await scrolling();
  await fetch('r-long');
  const long = await took();
  await stopped();
  say('R6c on a page scrolled without a stop, what arrives is drawn within 3 seconds all the same', long >= 2000 && long < 4000,
    { ms: long, there: await p.evaluate(() => ({ came: !!window.__t.came, sync: Sync.info().status, why: Sync.info().lastError })) });
  return p;
}

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const maker = await browser.newPage(), pics = [];
  for (const colour of ['#c33', '#3c3']) {
    const b64 = await maker.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png').split(',')[1]; }, colour);
    pics.push(path.join(dir, 'p' + pics.length + '.png'));
    fs.writeFileSync(pics[pics.length - 1], Buffer.from(b64, 'base64'));
  }
  const person = async (id, size) => {
    const p = await K.pageOn(await K.device(browser, ORIGIN, size));
    await p.goto(ORIGIN + '/next/'); await K.signIn(p, id); await K.synced(p); await p.evaluate(TOOLS);
    return p;
  };
  const all = { browser, person, s, pics };
  const people = [
    ['notes', (say) => notes(say, all)],
    ['phone', (say) => work('phone', 'finger', say, all)],
    ['desk', (say) => work('desk', 'mouse', say, all)],
    ['kit', (say) => kit(say, all)],
    ['kit, desk', (say) => deskTaps(say, all)],
    ['places, phone', (say) => places('phone', say, all)],
    ['places, desk', (say) => places('desk', say, all)]
  ].filter((x) => ONLY.test(x[0]));
  const found = await Promise.all(people.map(async ([name, work1]) => {
    const said = [], say = (n, ok, why) => { said.push([n, !!ok, why]); };
    let p = null;
    try { p = await work1(say); } catch (e) { say(name + ': the run', false, (e && e.stack) || String(e)); }
    const wrong = p ? K.threw(p) : [];
    say(name + ': nothing went wrong on the page', !wrong.length, wrong);
    return said;
  }));
  if (ONLY.test('inbox')) {                                  // alone, after the others: it puts cards of its own in the yard
    const said = [], say = (n, ok, why) => { said.push([n, !!ok, why]); };
    let p = null;
    try { p = await inbox(say, all); } catch (e) { say('inbox: the run', false, (e && e.stack) || String(e)); }
    const wrong = p ? K.threw(p) : [];
    say('inbox: nothing went wrong on the page', !wrong.length, wrong);
    found.push(said);
  }
  found.forEach((said) => said.forEach((x) => check(x[0], x[1], x[2])));
});
