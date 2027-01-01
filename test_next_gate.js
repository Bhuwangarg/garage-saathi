/* Saathi Next: go or hold on a gate check is about the check the person looked at, in a real Chrome against the real server.
 *
 * A bus whose departure check failed waits for the owner or a supervisor to say Allow out or Hold. Held, it is checked
 * again by the one who ran the check and sent to the office again: the same record, still "waiting", with other items
 * failing perhaps. A sheet that had been open since the first sending read the check again at the tap, saw that it
 * waits, and wrote the decision made on the first one ("AC is fine for one trip") onto the second, with a tyre worn to
 * the wire that nobody in the office had seen. What tells the two apart is `sentAt`, which the server stamps each time a
 * check is sent (sync_server.py _guard_gatecheck). Each sheet here is left open across the second sending, which arrives
 * by the device's own sync:
 *   G1  the Inbox's sheet on the phone, the reason typed before the second sending and Allow out tapped after it
 *   G2  the Inbox's sheet in the desk's pane, under the bus opened from it: the desk draws it again from what it was
 *       opened with when the bus is closed (next/desk.js showTop)
 *   G3  Tonight's gate sheet on the phone, held by the second supervisor
 * In each the decision made after reading the new sending is then saved, and read back from the server.
 *
 * And the other side of a hold: the one who ran the check goes over it again.
 *   G4  an answer changed on a held check opens it again, which is how the server takes it (still "held" it is refused,
 *       "invalid gate check status"); the owner who held it has it in the Inbox again only once it is sent again, and
 *       a held check that was only looked at stays held
 *
 * Run: node test_next_gate.js
 * Env: NEXTGATE_PORT  the server's port (8980 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                     8800-8919)
 *      CHROME_BIN     the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTGATE_ONLY  a pattern: only the checks whose name it matches run
 *      NEXTGATE_SHOTS a folder: what each sheet looks like when it says so is written there, at its size
 * The records are v2_real_records.js's (everything invented), plus a bus and its driver per check. The server is
 * sync_server.py from this tree on a throwaway database (v2_browser_kit.js); the checks are started, held and sent
 * again through its own /push by the logins that do so. Every login gets a random PIN there, never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTGATE_PORT = process.env.NEXTGATE_PORT || '8980';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* This suite's own buses, invented like the rest ("XX00": no state has that code), each with the driver who takes it out. */
const BUS = { phone: 'b-gate-1', desk: 'b-gate-2', tonight: 'b-gate-3', again: 'b-gate-4' };
const REG = { phone: 'XX00 RR 0401', desk: 'XX00 RR 0402', tonight: 'XX00 RR 0403', again: 'XX00 RR 0404' };
const CREW = { phone: 'c-gate-1', desk: 'c-gate-2', tonight: 'c-gate-3', again: 'c-gate-4' };
const FIXTURE = '\n# ---- test_next_gate.js: a bus and its driver per check, on tonight\'s list ----\n' +
  'for bid, reg, cid in ' + JSON.stringify(Object.keys(BUS).map((k) => [BUS[k], REG[k], CREW[k]])) + ':\n' +
  '    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 100000})\n' +
  '    rec("drivers", cid, {"name": "Test Driver " + reg[-4:], "phone": "00000 00000", "crewRole": "driver", "status": "active",\n' +
  '        "busId": bid, "driverSlot": 1, "docs": {}, "userId": None})\n' +
  /* the list is filed under the hazri night (06:00 to 06:00 IST), as Tonight reads it: by the calendar day these four were
     not on tonight's list between midnight and six */
  'tonight = time.strftime("%Y-%m-%d", time.gmtime(now / 1000 + 19800 - 6 * 3600))\n' +
  'rec("nightlist", "nl-" + tonight, {"date": tonight, "buses": {bid: {"running": True} for bid in ' + JSON.stringify(Object.values(BUS)) + '}})\n' +
  'make_user("sup2", "Test Second Supervisor", "supervisor")\n';
const K = kit({ prefix: 'NEXTGATE', tag: 'gate', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTGATE_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, fn) { CHECKS.push({ name, who, vp, fn }); }

/* ---------- the other people's devices: their own logins, over the server's own requests ---------- */
async function api(where, body, token) {
  const r = await fetch(ORIGIN + where, { method: 'POST', body: JSON.stringify(body),
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const tokens = {};
async function tokenFor(uid) {
  if (!tokens[uid]) {
    const r = await api('/auth/login', { userId: uid, pin: K.pinOf(uid) });
    must(r.status === 200 && r.json && r.json.token, 'could not sign ' + uid + ' in over HTTP: ' + r.status);
    tokens[uid] = r.json.token;
  }
  return tokens[uid];
}
/* `over` written onto the check as the server holds it, by this login; the check as the server then holds it */
async function write(uid, id, over) {
  const cur = K.srvRec('gatechecks', id) || {};
  const at = Math.max(Date.now(), (cur.updatedAt || 0) + 1);
  const data = Object.assign({}, cur, over, { id: id, updatedAt: at });
  const r = await api('/push', { deviceId: 'gate-' + uid, records: [{ store: 'gatechecks', id: id, updatedAt: at, data: data }] }, await tokenFor(uid));
  must(r.status === 200 && r.json && !(r.json.refused || []).length, 'the server did not take ' + uid + '\'s ' + json(over.status) + ': ' + r.status + ' ' + json(r.json));
  return K.srvRec('gatechecks', id);
}
const KEYS = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'];
const PHOTO = ['ac', 'blankets', 'cabin'];
const items = (bad) => KEYS.reduce((o, k) => { o[k] = k in bad ? { ok: false, note: bad[k], photo: '' } : { ok: true, note: '', photo: PHOTO.indexOf(k) >= 0 ? '/uploads/gate.jpg' : '' }; return o; }, {});
/* The supervisor starts a check, the AC fails, and it goes to the office. */
async function sendCheck(which, id) {
  const at = Date.now() - 60000;
  await write('u-sup', id, { busId: BUS[which], regNo: REG[which], driverId: CREW[which], startedAt: at, date: new Date(at + 19800000).toISOString().slice(0, 10),
    selfie: '/uploads/selfie.jpg', faceVerified: false, lat: null, lng: null, onDutyBoard: true, status: 'open', items: items({ ac: 'Not cold at the back' }) });
  return write('u-sup', id, { status: 'awaiting' });
}
/* `holder` holds it; the supervisor has the AC put right, finds a tyre worn, and sends it to the office again. */
async function holdAndSendAgain(id, holder) {
  await write(holder, id, { status: 'held', decision: { reason: 'Test: fix the AC first' } });
  return write('u-sup', id, { status: 'awaiting', items: items({ tyres: 'Rear left worn to the wire' }) });
}

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await p.waitForSelector(face + ', .si [data-act="all"]');
  if (!(await p.$(face))) await p.click('.si [data-act="all"]');
  await p.click(face);
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling; } catch (e) { return false; } }, null, { timeout: 90000 });
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }
/* this device holds this sending of the check, in its database and in what its screens draw from */
function holds(p, id, sent) {
  return waitFor(p, (a) => Promise.resolve(DB.get('gatechecks', a.id)).then((c) => {
    const s = ((S.cache && S.cache.gatechecks) || []).filter((x) => x && x.id === a.id)[0];
    return !!c && c.sentAt === a.sent && !!s && s.sentAt === a.sent;
  }), { id, sent }, 30000, 'the device never got the sending of ' + new Date(sent).toISOString());
}
const textOf = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : null; }, sel);
const said = (p, id) => p.evaluate((w) => W.t(w), id);
/* the sheet says the check was sent again: the sentence is on the screen, in the first `h` pixels, and nothing covers it */
async function saysSentAgain(p, scope, id) {
  const words = await said(p, 'gateSentAgain');
  await waitFor(p, (a) => { const e = document.querySelector(a.s); return !!e && e.innerText.indexOf(a.w) >= 0; }, { s: scope, w: words }, 8000, async () => {
    const c = await p.evaluate((i) => DB.get('gatechecks', i), id);
    return 'the sheet does not say the check was sent again; it reads: ' + json(String(await textOf(p, scope)).slice(0, 300)) + '. The check on this device is now "' + c.status + '"' +
      (c.status === 'awaiting' ? '' : ' ("' + (c.decision && c.decision.reason) + '")') + ', with this failing: ' + KEYS.filter((k) => c.items[k].ok === false).map((k) => k + ' (' + c.items[k].note + ')').join(', ');
  });
  const at = await p.evaluate((a) => {
    const e = Array.from(document.querySelectorAll(a.s + ' [role="alert"]')).filter((x) => x.innerText.indexOf(a.w) >= 0)[0];
    if (!e) return null;
    const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), seen: !!t && (t === e || e.contains(t)), view: innerHeight, gap: Math.round(e.nextElementSibling.getBoundingClientRect().top - r.bottom) };
  }, { s: scope, w: words });
  must(at && at.seen && at.top >= 0 && at.bottom <= at.view, 'the sentence is not where a person sees it: ' + json(at));
  must(at.gap >= 8, 'the sentence touches what is under it: ' + json(at));
}
async function shot(p, name) {
  if (!process.env.NEXTGATE_SHOTS) return;
  fs.mkdirSync(process.env.NEXTGATE_SHOTS, { recursive: true });
  await p.screenshot({ path: path.join(process.env.NEXTGATE_SHOTS, name + '.png') });
}
/* nothing of a decision left this device or is on it: the check waits, here and on the server */
async function undecided(p, id) {
  const dev = await p.evaluate((i) => DB.get('gatechecks', i), id), srv = K.srvRec('gatechecks', id);
  must(dev.status === 'awaiting', 'the decision was written on this device over the new sending: ' + json([dev.status, dev.decision]));
  must(srv.status === 'awaiting', 'the decision reached the server over the new sending: ' + json([srv.status, srv.decision]));
}
const decided = (id, status) => K.srvWait('the decision on ' + id, () => { const c = K.srvRec('gatechecks', id); return c && c.status === status ? c : null; }, 30000);
const btn = (scope, act, args) => scope + ' [data-act="' + act + '"]' + (args ? '[data-args="' + args + '"]' : '');
const live = (p, sel) => waitFor(p, (s) => { const b = document.querySelector(s); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, sel, 8000, 'the button never came on: ' + sel);

/* ================================================================= G1: the Inbox on the phone */

check('G1, owner, phone 360x640: Allow out tapped on a check held, checked again and sent again since: nothing is saved, the Inbox\'s sheet says so and shows what fails now', 'u-owner', PHONE, async (t) => {
  const p = t.p, id = 'gc-gate-phone', first = await sendCheck('phone', id);
  await holds(p, id, first.sentAt);
  await p.click('.k-tab[data-args="inbox"]');
  await p.click('#screen [data-act="n4Item"][data-args="gateDecide:' + id + '"]');
  const sheet = '.k-sheet[data-sheet="inboxItem"]';
  await p.waitForSelector(sheet);
  must(/\bac\b/i.test(await textOf(p, sheet)), 'the sheet does not open on the AC');
  await p.type(sheet + ' #n4-reason', 'Test: AC is fine for one trip');
  const again = await holdAndSendAgain(id, K.idOf('sup2'));
  await holds(p, id, again.sentAt);
  await p.click(btn(sheet, 'n4Go'));
  await saysSentAgain(p, sheet, id);
  await shot(p, 'inbox-phone');
  await undecided(p, id);
  const now = await textOf(p, sheet + ' .k-sheet-body');
  must(/tyres/i.test(now) && !/\bac\b/i.test(now.replace(/AC is fine/, '')), 'the sheet does not show what fails now: ' + json(now));
  must(await p.evaluate((s) => document.querySelector(s).value, sheet + ' #n4-reason') === 'Test: AC is fine for one trip', 'the typed reason is gone');
  /* read, and decided: that one goes */
  await live(p, btn(sheet, 'n4Go'));
  await p.click(btn(sheet, 'n4Go'));
  const srv = await decided(id, 'approved');
  must(srv.sentAt === again.sentAt && srv.items.tyres.ok === false && srv.decision.by === 'u-owner', 'the decision is not on the new sending: ' + json([srv.sentAt, srv.decision]));
  noErrors(t);
});

/* ================================================================= G2: the Inbox in the desk's pane */

check('G2, owner, desk 1366x768: the Inbox\'s sheet drawn again when the bus opened from it is closed shows the check as it now stands, and says so', 'u-owner', DESK, async (t) => {
  const p = t.p, id = 'gc-gate-desk', first = await sendCheck('desk', id);
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the owner at 1366x768 is not on the desk');
  await holds(p, id, first.sentAt);
  await p.click('.dk-side [data-act="dkGo"][data-args="inbox"]');
  await p.click('.dk-list [data-act="n4Item"][data-args="gateDecide:' + id + '"]');
  const pane = '.dk-detail .dk-d[data-sheet="inboxItem"]';
  await p.waitForSelector(pane);
  await p.type(pane + ' #n4-reason', 'Test: ');                         // the reason begun before the bus is looked at stays
  await p.click(btn(pane, 'n4Link'));
  await p.waitForSelector('.dk-detail .dk-d[data-sheet="bus"]');
  const again = await holdAndSendAgain(id, K.idOf('sup2'));
  await holds(p, id, again.sentAt);
  await p.click('.dk-detail [data-act="dkBack"]');
  await saysSentAgain(p, pane, id);
  await shot(p, 'inbox-desk');
  must(/tyres/i.test(await textOf(p, pane + ' .k-sheet-body')), 'the pane is back on the first sending: ' + json(await textOf(p, pane)));
  await p.type(pane + ' #n4-reason', 'tyre to be changed at the stop');
  await live(p, btn(pane, 'n4HoldIt'));
  await p.click(btn(pane, 'n4HoldIt'));
  await p.click('.k-dialog [data-v="1"]');
  const srv = await decided(id, 'held');
  must(srv.sentAt === again.sentAt && srv.decision.reason === 'Test: tyre to be changed at the stop', 'the hold is not on the new sending: ' + json([srv.sentAt, srv.decision]));
  noErrors(t);
});

/* ================================================================= G3: Tonight on the phone */

check('G3, second supervisor, phone 360x640: Tonight\'s gate sheet does the same, and the decision then made on the new sending goes', 'sup2', PHONE, async (t) => {
  const p = t.p, id = 'gc-gate-tonight', first = await sendCheck('tonight', id);
  await holds(p, id, first.sentAt);
  await p.evaluate((b) => { App.sheet('gate', { busId: b }); return true; }, BUS.tonight);
  const sheet = '.k-sheet[data-sheet="gate"]';
  await p.waitForSelector(sheet);
  must(/Not cold at the back/.test(await p.evaluate((s) => document.querySelector(s + ' .k-sheet-body').innerHTML, sheet)), 'the sheet does not open on the first sending');
  await p.click(btn(sheet, 'gDecide', 'go'));
  await p.type(sheet + ' #fl-g-reason', 'Test: AC is fine for one trip');
  await shot(p, 'tonight-phone-before');
  const again = await holdAndSendAgain(id, 'u-owner');
  await holds(p, id, again.sentAt);
  await p.click(btn(sheet, 'gDecideSave'));
  await saysSentAgain(p, sheet, id);
  await shot(p, 'tonight-phone');
  await undecided(p, id);
  const now = await p.evaluate((s) => document.querySelector(s + ' .k-sheet-body').innerHTML, sheet);
  must(/Rear left worn to the wire/.test(now) && !/Not cold at the back/.test(now), 'the sheet does not show what fails now');
  await p.click(btn(sheet, 'gDecide', 'hold'));
  await shot(p, 'tonight-phone-after');
  must(await p.evaluate((s) => document.querySelector(s).value, sheet + ' #fl-g-reason') === 'Test: AC is fine for one trip', 'the typed reason is gone');
  const box = await p.evaluate((s) => { const of = (q) => { const r = document.querySelector(s + q).getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }; return { reason: of(' #fl-g-reason'), body: of(' .k-sheet-body') }; }, sheet);
  must(box.reason[0] >= box.body[0] && box.reason[1] <= box.body[1], 'the reason typed for the first sending is still in the box, out of sight: ' + json(box));
  await p.click(btn(sheet, 'gDecideSave'));
  const srv = await decided(id, 'held');
  must(srv.sentAt === again.sentAt && srv.decision.by === K.idOf('sup2'), 'the hold is not on the new sending: ' + json([srv.sentAt, srv.decision]));
  noErrors(t);
});

/* ================================================================= G4: gone over again by the one who ran it */

check('G4, the one who ran it, phone 360x640: an answer changed on a held check opens it again and the server takes it; the owner sees it again only when it is sent again', 'u-sup', PHONE, async (t) => {
  const p = t.p, id = 'gc-gate-again';
  await sendCheck('again', id);
  const held = await write('u-owner', id, { status: 'held', decision: { reason: 'Test: fix the AC first' } });
  const office = await fresh('u-owner', PHONE), row = '#screen [data-act="n4Item"][data-args="gateDecide:' + id + '"]';
  try {
    const has = (page, status) => waitFor(page, (a) => Promise.resolve(DB.get('gatechecks', a.id)).then((c) => !!c && c.status === a.status), { id, status }, 30000, 'the device never had the check as "' + status + '"');
    await has(p, 'held');
    await office.p.click('.k-tab[data-args="inbox"]');
    await p.evaluate((b) => { App.sheet('gate', { busId: b }); return true; }, BUS.again);
    const sheet = '.k-sheet[data-sheet="gate"]', tyres = sheet + ' [data-gnote="tyres"]';
    await p.waitForSelector(sheet);
    must(/fix the AC first/.test(await textOf(p, sheet)), 'the sheet does not say what the office held it for');
    await p.evaluate(() => Sync.tick());
    const looked = K.srvRec('gatechecks', id);
    must(looked.status === 'held' && looked.updatedAt === held.updatedAt, 'a held check that was only looked at was written: ' + json([looked.status, looked.updatedAt - held.updatedAt]));
    /* another fault, found while the AC was looked at */
    await p.click(btn(sheet, 'gItem', 'tyres:fail'));
    await p.waitForSelector(tyres);
    await p.type(tyres, 'Test: rear left worn to the wire');
    await p.evaluate((s) => { document.querySelector(s).blur(); return true; }, tyres);
    const took = await K.srvWait('the changed answer', () => { const c = K.srvRec('gatechecks', id); return c.items.tyres.ok === false && /worn to the wire/.test(c.items.tyres.note) ? c : null; }, 15000)
      .catch(async (e) => { throw new Error('the server never took the answer changed on the held check. Refused on this phone: ' + json(await p.evaluate(() => Sync.refused().map((r) => r.reason))) + '; the check here: ' + (await p.evaluate((i) => DB.get('gatechecks', i).then((c) => c.status), id)) + ' (' + e.message + ')'); });
    must(took.status === 'open' && took.sentAt === held.sentAt && json(took.decision) === json(held.decision), 'the check is not opened again with the hold still on it: ' + json([took.status, took.sentAt, took.decision]));
    must(/fix the AC first/.test(await textOf(p, sheet)), 'what the office held it for went from the sheet with the first answer');
    await shot(p, 'gone-over-again');
    await has(office.p, 'open');
    must(!(await office.p.$(row)), 'the check is in the owner\'s Inbox before it was sent again');
    /* and sent again */
    await live(p, btn(sheet, 'gSend'));
    await p.click(btn(sheet, 'gSend'));
    const again = await decided(id, 'awaiting');
    must(again.sentAt > held.sentAt && again.items.ac.ok === false && again.items.tyres.ok === false, 'the second sending is not the check as it was left: ' + json([again.sentAt - held.sentAt, again.items.ac, again.items.tyres]));
    await waitFor(office.p, (s) => !!document.querySelector(s), row, 30000, 'the check sent again never came back into the owner\'s Inbox');
    must((await p.evaluate(() => Sync.refused().length)) === 0, 'something of it was refused');
    noErrors(t); noErrors(office);
  } finally { await office.ctx.close().catch(() => {}); }
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTGATE_ONLY || new RegExp(process.env.NEXTGATE_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'sup2' ? K.idOf('sup2') : c.who, c.vp);
        await c.fn(t);
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
      } finally {
        if (t) await t.ctx.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await K.stopServer().catch(() => {});
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}
main().catch(async (e) => { console.log(' FAIL harness\n        ' + (e && e.stack || e)); await K.stopServer().catch(() => {}); process.exit(1); });
