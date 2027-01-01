/* A person's night (hazriPerson) pressed as a person presses it, in Chrome against the real server: what a tap writes
 * before and after the night has ended, a closed month, Leave until, the bus and the seat, the seat picker's door, and
 * nothing cut off in either language. Spec: docs/v2/plan/crew-hazri-ui.md section 6, checks C11, C12 and C5; the slice is
 * HZ5 of crew-hazri-frontend-slices.md. The roles' rows, the Call row and the words are test_next_hazri_person.js (node).
 *
 * Run: node test_next_hazri_person_browser.js
 * Env: NEXTHZP_PORT    unset: the server takes a port the system picks
 *      NEXTHZP_ONLY    a pattern: only the checks whose name it matches run
 *      NEXTHZP_SHOTS   a folder: the pages are photographed into it
 *      CHROME_BIN      the Chrome to drive
 * Every record is invented ("XX00": no state has that code); every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* The month before yesterday's is closed and yesterday stays open: on the first night of a month yesterday is the last
 * night of last month, so it is not last month that is closed then. The hazri began late in the month before the closed
 * one. The server stores those nights itself, as it would on their mornings. */
const FIXTURE = `
import datetime
ist = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(minutes=330)
tonight = (ist - datetime.timedelta(hours=6)).date()
yesterday = tonight - datetime.timedelta(days=1)
last = yesterday.replace(day=1) - datetime.timedelta(days=1)
first = (last.replace(day=1) - datetime.timedelta(days=1)).replace(day=25)
def night_ms(d, hours):
    return int((datetime.datetime(d.year, d.month, d.day) - datetime.datetime(1970, 1, 1)).total_seconds() * 1000) - 19800000 + hours * 3600000
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
rec("buses", "b1", {"regNo": "XX00 HZ 0001", "model": "Test Coach", "status": "active", "odometer": 100})
rec("buses", "b2", {"regNo": "XX00 HZ 0002", "model": "Test Coach", "status": "active", "odometer": 100})
FACE = "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs="
def person(rid, name, role, bus, slot, phone, **more):
    d = {"name": name, "crewRole": role, "busId": bus, "driverSlot": slot, "status": "active", "phone": phone}
    d.update(more)
    rec("drivers", rid, d)
person("a", "Test Arun", "driver", "b1", 1, "9000000001")
person("b", "Test Bala", "driver", "b1", 2, "9000000002")
person("c", "Test Chet", "conductor", "b1", 0, "9000000003")
person("d", "Test Devendra Pratap Singh Shekhawat", "driver", "b2", 1, "9000000004", photo=FACE)
person("s", "Test Sur", "driver", "", 0, "9000000005")
person("t", "Test Tej", "conductor", "", 0, "9000000003")
d = first
while d <= tonight:
    rec("nightlist", "nl-" + d.isoformat(), {"date": d.isoformat(), "buses": {b: {"running": True, "at": night_ms(d, 18) if d < tonight else now} for b in ("b1", "b2")}})
    d += datetime.timedelta(days=1)
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const AFTER = `
# a tick is stamped as it arrives, and these nights are long over: each past list is put back to its own evening
c = S.db()
for rid, raw in c.execute("SELECT id,data FROM records WHERE store='nightlist'").fetchall():
    d = json.loads(raw)
    when = datetime.date.fromisoformat(d["date"])
    if when < tonight:
        for tick in d["buses"].values():
            tick["at"] = night_ms(when, 18)
        c.execute("UPDATE records SET data=? WHERE store='nightlist' AND id=?", (json.dumps(d), rid))
c.commit()
c.close()
os.environ["HAZRI_FIRST_NIGHT"] = first.isoformat()
S._hazri_memo = S.hazri_close.Memo()
for i in range(20):
    S._hazri_close_now()
ym = last.isoformat()[:7]
code, body = S.hazri_close_month(ym, actor)
assert code == 200, (code, body)
sup = row("u-sup")
sup = {"id": sup[0], "name": sup[1], "role": sup[2]}
def mark(night, crew, what, **more):
    rid = "hz-%s-test-%s0000" % (night.isoformat(), crew)
    d = {"id": rid, "night": night.isoformat(), "crewId": crew, "mark": what, "busId": None, "seat": None, "over": [], "via": "night", "madeAt": now, "updatedAt": now}
    d.update(more)
    out = S.push([{"store": "hazri", "id": rid, "data": d, "updatedAt": now}], sup)
    assert not out.get("refused"), out["refused"]
mark(tonight, "d", "absent")
mark(last, "a", "absent")
# late marks on yesterday (made at 23:00, arriving after the night was stored): two the supervisor's own, one not
cm = row(IDS["cm"])
cm = {"id": cm[0], "name": cm[1], "role": cm[2]}
mark(yesterday, "c", "absent", madeAt=night_ms(yesterday, 23))
mark(yesterday, "d", "absent", madeAt=night_ms(yesterday, 23))
def mark_as(who, night, crew, what):
    rid = "hz-%s-test-%s0000" % (night.isoformat(), crew)
    d = {"id": rid, "night": night.isoformat(), "crewId": crew, "mark": what, "busId": None, "seat": None, "over": [], "via": "night", "madeAt": night_ms(night, 23), "updatedAt": now}
    out = S.push([{"store": "hazri", "id": rid, "data": d, "updatedAt": now}], who)
    assert not out.get("refused"), out["refused"]
mark_as(cm, yesterday, "a", "absent")
`;
const K = kit({ prefix: 'NEXTHZP', tag: 'hzp', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE, after: AFTER });

const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const TONIGHT = iso(Date.now() + 19800000 - 6 * 3600000);
const plus = (date, n) => iso(Date.parse(date + 'T00:00:00Z') + n * 86400000);
const YESTERDAY = plus(TONIGHT, -1);
const CLOSED = plus(YESTERDAY.slice(0, 7) + '-01', -1);         // the last night of the closed month
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 }, SMALL = { width: 1280, height: 720 };
const SHOTS = process.env.NEXTHZP_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (cond, why) => { if (!cond) throw new Error(why); };
const S_ = '[data-sheet="hazriPerson"]';

let browser = null, ORIGIN = '';
const CHECKS = [];
const check = (name, who, vp, fn) => CHECKS.push({ name, who, vp, fn });

async function fresh(uid, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((a) => { try { localStorage.setItem('v2SyncUrl', a.u); } catch (e) { /* none */ } }, { u: ORIGIN });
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
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt; } catch (e) { return false; } }, null, { timeout: 90000 });
  await sleep(700);
  await p.evaluate(() => {
    window.__toasts = [];
    const was = Kit.toast;
    Kit.toast = function (m) { window.__toasts.push(String(m)); return was.apply(this, arguments); };
    /* the seat picker's door: what it was opened with */
    const sheets = App.registry().sheets, picker = sheets.seatPicker;
    sheets.seatPicker = function (args, ctx) { window.__seat = JSON.parse(JSON.stringify(args)); return picker(args, ctx); };
    return true;
  });
  return { ctx, p, errors };
}

async function until(p, fn, arg, why, ms) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
const text = (p, sel) => p.evaluate((s) => Array.from(document.querySelectorAll(s)).map((e) => e.innerText).join(' | ').replace(/\s+/g, ' '), sel);
const anyOf = (list, re) => (list || []).some((x) => re.test(x));
const count = (p, sel) => p.evaluate((s) => document.querySelectorAll(s).length, sel);
const attr = (p, sel, name) => p.evaluate((a) => { const e = document.querySelector(a.s); return e ? e.getAttribute(a.n) : null; }, { s: sel, n: name });
async function open(p, crewId, date) {
  await p.evaluate((a) => { App.sheet('hazriPerson', a); return true; }, { crewId, date });
  await until(p, (s) => !!document.querySelector(s + ' .hz-now'), S_, 'the person\'s night did not draw');
  await sleep(450);
}
async function shut(p) {
  await p.evaluate(() => { Kit.sheet.close(); return true; });
  await until(p, () => !document.querySelector('[data-sheet="hazriPerson"]'), null, 'the sheet stays');
}
async function tap(p, sel) {
  await p.evaluate((s) => { document.querySelector(s).scrollIntoView({ block: 'center' }); return true; }, sel);
  await p.click(sel);
  await sleep(150);
}
const markRow = (m) => S_ + ' [data-act="hzMark"][data-args="' + m + '"]';
const SAVE = S_ + ' [data-act="hzSave"]';
/* what this phone holds of one night: the hand mark, and how many entries */
const held = (p, crewId, date) => p.evaluate((a) => ({ mark: NextHazri.markOf(S.cache, a.c, a.d), n: S.cache.hazri.filter((r) => r.id.indexOf('hz-' + a.d) === 0 && r.crewId === a.c).length }), { c: crewId, d: date });
const waitMark = (p, crewId, date, mark) => until(p, (a) => NextHazri.markOf(S.cache, a.c, a.d) === a.m, { c: crewId, d: date, m: mark },
  async () => crewId + ' on ' + date + ' is not ' + mark + ': ' + JSON.stringify(await held(p, crewId, date)));
const srvEntry = (what, crewId, date, fn) => K.srvWait(what, () => K.srvRows('hazri').find((r) => r.night === date && r.crewId === crewId && fn(r)));
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };
/* nothing on it cut or spilling sideways */
const cut = (p) => p.evaluate((s) => {
  const out = [];
  const roots = document.querySelectorAll(s);
  if (!roots.length) out.push('nothing to measure');
  roots.forEach((root) => [root].concat(Array.from(root.querySelectorAll('*'))).forEach((e) => {
    if (!e.offsetParent || e.closest('.k-vh, svg') || !e.clientWidth || e.matches('input, textarea')) return;
    if (e.scrollWidth > e.clientWidth + 1) out.push((e.className || e.tagName) + ': ' + e.textContent.slice(0, 40));
  }));
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('the page scrolls sideways');
  return out;
}, S_);

/* ================================================================= the night still running */

check('before the end a tap writes at once; a later Leave chip writes each night, and a shorter end clears the later', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'a', TONIGHT);
  must(!(await count(p, SAVE)), 'a footer on a night still running');
  await tap(p, markRow('off'));
  await waitMark(p, 'a', TONIGHT, 'off');
  must(!(await count(p, S_ + ' .hz-reason')), 'a reason was asked before the night ended');
  await srvEntry('the Off', 'a', TONIGHT, (r) => r.mark === 'off');
  await tap(p, markRow('leave'));
  await waitMark(p, 'a', TONIGHT, 'leave');
  await until(p, (s) => !!document.querySelector(s + ' .hz-until .k-chip.on'), S_, 'no "Leave until"');
  must(/Tonight only/.test(await text(p, S_ + ' .hz-until .k-chip.on')), 'Tonight only is not on');
  await tap(p, S_ + ' .k-chip[data-args="' + plus(TONIGHT, 3) + '"]');
  for (let i = 1; i <= 3; i++) await waitMark(p, 'a', plus(TONIGHT, i), 'leave');
  await until(p, (s) => /Until /.test(document.querySelector(s + ' .hz-now').innerText), S_, 'the mark card does not say until');
  must(anyOf(await p.evaluate(() => window.__toasts), /Test Arun: Leave until /), 'no toast of the last night');
  await tap(p, S_ + ' .k-chip[data-args="' + plus(TONIGHT, 1) + '"]');
  await waitMark(p, 'a', plus(TONIGHT, 2), null);
  await waitMark(p, 'a', plus(TONIGHT, 3), null);
  await waitMark(p, 'a', plus(TONIGHT, 1), 'leave');
  await waitMark(p, 'a', TONIGHT, 'leave');
  await tap(p, S_ + ' .k-chip[data-args="other"]');
  await until(p, (s) => !!document.querySelector(s + ' #hz-date'), S_, 'no date box');
  must(await attr(p, S_ + ' #hz-date', 'min') === plus(TONIGHT, 1) && await attr(p, S_ + ' #hz-date', 'max') === plus(TONIGHT, 60), 'the date box bounds');
  await p.evaluate((a) => { const e = document.querySelector(a.s); e.value = a.v; e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, { s: S_ + ' #hz-date', v: plus(TONIGHT, 9) });
  await waitMark(p, 'a', plus(TONIGHT, 9), 'leave');
});

check('On duty asks which bus, then a driver\'s seat; a conductor is not asked a seat', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  await open(p, 's', TONIGHT);
  await tap(p, markRow('duty'));
  await until(p, (s) => /Which bus\?/.test(document.querySelector(s).innerText), S_, 'no bus list');
  await tap(p, S_ + ' [data-act="ipPick"][data-args="b2"]');
  await until(p, (s) => /Which seat on XX00 HZ 0002\?/.test(document.querySelector(s).innerText), S_, 'no seat list');
  must((await held(p, 's', TONIGHT)).n === 0, 'written before the seat was chosen');
  await tap(p, S_ + ' [data-act="ipPick"][data-args="d2"]');
  await waitMark(p, 's', TONIGHT, 'duty');
  await srvEntry('On duty', 's', TONIGHT, (r) => r.mark === 'duty' && r.busId === 'b2' && r.seat === 'd2');
  await until(p, (s) => /XX00 HZ 0002 · Driver 2/.test(document.querySelector(s + ' .hz-now').innerText), S_, 'the mark card');
  await shut(p);
  await open(p, 't', TONIGHT);
  await tap(p, markRow('duty'));
  await tap(p, S_ + ' [data-act="ipPick"][data-args="b1"]');
  await srvEntry('the conductor\'s', 't', TONIGHT, (r) => r.mark === 'duty' && r.busId === 'b1' && r.seat === 'con');
});

check('"Put somebody on his seat" opens the seat picker as a page with why given; his item is answered where it is', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'd', TONIGHT);
  must(/To settle/.test(await text(p, S_ + ' .hz-now-m')), 'he is an item');
  must(/Was on XX00 HZ 0002 · Driver 1/.test(await text(p, S_ + ' .hz-now')), 'the seat he holds');
  must(await count(p, S_ + ' .hz-pics figure img') === 1 && /No gate check photo/.test(await text(p, S_ + ' .hz-pics')), 'the photos');
  await tap(p, S_ + ' [data-act="hzPutSeat"]');
  await until(p, () => !!window.__seat, null, 'the seat picker was not asked for');
  const seat = await p.evaluate(() => window.__seat);
  must(JSON.stringify(seat) === JSON.stringify({ busId: 'b2', seat: 'd1', why: 'absent', page: true, backAs: 'Test Devendra Pratap Singh Shekhawat' }), 'opened with ' + JSON.stringify(seat));
  await until(p, () => !!document.querySelector('.k-page[data-sheet="seatPicker"]'), null, 'the seat picker is not a page');
  await p.evaluate(() => { Kit.sheet.close(); return true; });
  await until(p, () => !document.querySelector('[data-sheet="seatPicker"]'), null, 'the seat picker stays');
  await sleep(400);
  await tap(p, S_ + ' .hz-item .hz-a[data-args$=":0"]');
  await until(p, (s) => !document.querySelector(s + ' .hz-item'), S_, 'the card stays');
  await until(p, (s) => /^Absent/.test(document.querySelector(s + ' .hz-now-m').innerText), S_, 'the mark card did not redraw');
  await srvEntry('the answer', 'd', TONIGHT, (r) => r.item === 'seated:d' && r.mark === 'absent');
});

/* ================================================================= C11 and C12: an ended night */

check('C11: on an ended night a mark row only chooses; Save waits for another mark and a reason, then writes the reason', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'b', YESTERDAY);
  must(/Rests on the board at 06:00/.test(await text(p, S_ + ' .hz-now')), 'it has not the stored night');
  const off = async (why) => {
    must(await attr(p, SAVE, 'aria-disabled') === 'true', 'Save is enabled: ' + why);
    must((await text(p, S_ + ' .k-sheet-act .k-hint')).indexOf(why) >= 0, 'the hint is not "' + why + '"');
  };
  await off('Pick another mark first.');
  await tap(p, markRow('absent'));
  await sleep(600);
  must((await held(p, 'b', YESTERDAY)).n === 0, 'the mark row wrote');
  await until(p, (s) => !!document.querySelector(s + ' .hz-reason'), S_, 'no reason box');
  must(await count(p, markRow('absent') + ' .hz-cur') === 1, 'the check did not move');
  await off('Write why first.');
  await tap(p, SAVE);
  await sleep(400);
  must((await held(p, 'b', YESTERDAY)).n === 0, 'a disabled Save wrote');
  await tap(p, markRow('duty'));                       // the mark that stands, on the same bus and seat: nothing to change
  await tap(p, S_ + ' [data-act="ipPick"][data-args="b1"]');
  await tap(p, S_ + ' [data-act="ipPick"][data-args="d2"]');
  await off('Pick another mark first.');
  await tap(p, markRow('absent'));
  await tap(p, S_ + ' .hz-reason');
  await p.evaluate((s) => { const b = document.querySelector(s); b.value = '...'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; }, S_ + ' .hz-reason');
  await off('Write why first.');
  await p.evaluate((s) => { const b = document.querySelector(s); b.value = 'came at 23:00 on the next bus'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; }, S_ + ' .hz-reason');
  must(await attr(p, SAVE, 'aria-disabled') === null, 'Save is still disabled');
  /* typed and not saved: closing asks */
  await tap(p, S_ + ' .k-close');
  await until(p, () => !!document.querySelector('.k-dlg-ok'), null, 'closed without asking');
  await p.click('.k-dialog-act button:not(.k-dlg-ok)');
  await until(p, () => !document.querySelector('.k-dlg-ok'), null, 'the question stays');
  await sleep(350);
  await tap(p, SAVE);
  await srvEntry('the change', 'b', YESTERDAY, (r) => r.mark === 'absent' && r.reason === 'came at 23:00 on the next bus');
  await until(p, (s) => /^Absent/.test(document.querySelector(s + ' .hz-now-m').innerText), S_, 'the new mark is not drawn');
  must(/Why: came at 23:00 on the next bus/.test(await text(p, S_)) && !(await count(p, S_ + ' .hz-reason')), 'the history, or the box stays');
  must(await attr(p, SAVE, 'aria-disabled') === 'true', 'Save after saving');
  await tap(p, S_ + ' .k-close');
  await until(p, (s) => !document.querySelector(s), S_, 'a saved sheet asks to discard');
});

check('C12: in a closed month a supervisor has no mark rows and nothing to answer', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'a', CLOSED);
  must(await count(p, S_ + ' [data-act="hzMark"]') === 0, 'mark rows');
  must(await count(p, S_ + ' .hz-a:not([aria-disabled])') === 0, 'an answer is enabled');
  must(!(await count(p, SAVE)) && /is closed\. Only the owner can change it\./.test(await text(p, S_)), 'the footer or the lock row');
});

check('C12: the owner changes a closed month, with a reason; the late mark can be taken or left', 'u-owner', DESK, async (t) => {
  const p = t.p;
  await open(p, 'a', CLOSED);
  must(await count(p, S_ + ' [data-act="hzMark"]') === 4, 'no mark rows');
  must(/Arrived after .* was closed/.test(await text(p, S_)), 'no late card');
  must(/Test Arun's number: 90000 00001/.test(await text(p, S_)), 'the desk reads the number');
  await tap(p, markRow('leave'));
  await sleep(500);
  must((await held(p, 'a', CLOSED)).n === 1, 'the mark row wrote');
  must(await attr(p, SAVE, 'aria-disabled') === 'true', 'Save without a reason');
  await tap(p, S_ + ' [data-act="hzLateTake"]');
  await until(p, (s) => !!document.querySelector(s + ' [data-args="absent"] .hz-cur'), S_, '"Take it" did not choose');
  await p.evaluate((s) => { const b = document.querySelector(s); b.value = 'he phoned in'; b.dispatchEvent(new Event('input', { bubbles: true })); return true; }, S_ + ' .hz-reason');
  await tap(p, SAVE);
  await srvEntry('the owner\'s', 'a', CLOSED, (r) => r.reason === 'he phoned in' && r.mark === 'absent' && String(r.item).indexOf('late:') === 0);
  await until(p, (s) => !document.querySelector(s + ' [data-act="hzLateTake"]'), S_, 'the late card stays');
});

check('a supervisor takes his own late mark only with a reason; cancelled writes nothing; another\'s asks none', 'u-sup', PHONE, async (t) => {
  const p = t.p;
  const OWN = 'Your own late mark: give a reason to take it.';
  const takes = (crewId) => K.srvRows('hazri').filter((r) => r.night === YESTERDAY && r.crewId === crewId && r.item);
  const TAKE = ' .hz-item .hz-a[data-args$=":1"]';
  const typeIn = (v) => p.evaluate((a) => { const b = document.querySelector(a.s); b.value = a.v; b.dispatchEvent(new Event('input', { bubbles: true })); return true; }, { s: S_ + ' .hz-reason', v });
  const asked = () => until(p, (s) => document.activeElement === document.querySelector(s + ' .hz-reason') && !!document.querySelector(s + ' .hz-reason'), S_, 'no reason box with the cursor in it');
  const late = K.srvRows('hazri').filter((r) => r.night === YESTERDAY && r.late).map((r) => r.crewId).sort().join();
  must(late === 'a,c,d', 'the fixture\'s late marks: ' + late);

  /* from his night: another's card says nothing of a reason, his own does */
  await open(p, 'a', YESTERDAY);
  must((await text(p, S_ + ' .hz-item')).indexOf(OWN) < 0, 'another\'s mark is called his own');
  await shut(p);
  await open(p, 'c', YESTERDAY);
  must((await text(p, S_ + ' .hz-item')).indexOf(OWN) >= 0, 'his own card does not say so');
  const n = (await held(p, 'c', YESTERDAY)).n;
  await tap(p, S_ + TAKE);
  await asked();
  must(await attr(p, SAVE, 'aria-disabled') === 'true', 'Save without a reason');
  for (const lang of ['hi', 'en']) {
    await p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
    await sleep(600);
    await shot(p, 'own-late-' + lang);
    const bad = await cut(p);
    must(!bad.length, 'cut at 360px in ' + lang + ': ' + bad.join(' | '));
  }
  await typeIn('saw him leave');
  await tap(p, S_ + ' .k-close');
  await until(p, () => !!document.querySelector('.k-dlg-ok'), null, 'closed without asking');
  await p.click('.k-dlg-ok');
  await until(p, (s) => !document.querySelector(s), S_, 'the sheet stays');
  await sleep(1500);
  must((await held(p, 'c', YESTERDAY)).n === n && takes('c').length === 0, 'a cancelled take was written');

  /* from the night: the same tap opens his night at the reason, and Save sends it */
  await p.evaluate((d) => { App.sheet('hazriNight', { date: d }); return true; }, YESTERDAY);
  const N = '[data-sheet="hazriNight"]';
  const card = (c) => N + ' .hz-item[data-item^="late:hz-' + YESTERDAY + '-test-' + c + '"]';
  await until(p, (s) => !!document.querySelector(s), card('c'), 'no card on the night');
  await sleep(500);
  must((await text(p, card('c'))).indexOf(OWN) >= 0 && (await text(p, card('a'))).indexOf(OWN) < 0, 'the night\'s cards');
  await tap(p, card('c') + ' .hz-a[data-args$=":1"]');
  await asked();
  must((await held(p, 'c', YESTERDAY)).n === n, 'written before the reason');
  await typeIn('saw him leave at 23:00');
  await tap(p, SAVE);
  const sent = await srvEntry('the take', 'c', YESTERDAY, (r) => r.item && r.reason === 'saw him leave at 23:00');
  must(sent.answer === 1 && sent.mark === 'absent' && sent.item === 'late:hz-' + YESTERDAY + '-test-c0000' && !sent.late, 'sent ' + JSON.stringify(sent));
  await until(p, (s) => !document.querySelector(s + ' .hz-item') && !document.querySelector(s + ' .hz-reason'), S_, 'the card or the box stays');
  await shut(p);
  await until(p, (s) => !document.querySelector(s), card('c'), 'the night still shows the card');

  /* another's is taken at once, with no reason */
  await tap(p, card('a') + ' .hz-a[data-args$=":1"]');
  const other = await srvEntry('another\'s take', 'a', YESTERDAY, (r) => !!r.item);
  must(other.answer === 1 && other.reason === undefined && !(await count(p, S_)), 'another\'s take asked: ' + JSON.stringify(other));
  await p.evaluate(() => { Kit.sheet.close(); return true; });
  await until(p, (s) => !document.querySelector(s), N, 'the night stays');

  /* keeping the stored mark asks none, and lets go of a take that was waiting for its reason */
  await open(p, 'd', YESTERDAY);
  await tap(p, S_ + TAKE);
  await asked();
  await tap(p, S_ + ' .hz-item .hz-a[data-args$=":0"]');
  await until(p, (s) => !document.querySelector(s + ' .hz-item') && !document.querySelector(s + ' .hz-reason') && !document.querySelector(s + ' [data-act="hzSave"]:not([aria-disabled])'), S_, 'the card or the box stays');
  const kept = await srvEntry('the keep', 'd', YESTERDAY, (r) => !!r.item);
  must(kept.answer === 0 && kept.reason === undefined && takes('d').length === 1, 'kept ' + JSON.stringify(kept));
  must(!(await p.evaluate(() => window.__toasts)).some((x) => /Could not|not sent/i.test(x)), 'a toast of a failure');
});

/* ================================================================= C5 */

async function measure(p, where) {
  for (const lang of ['en', 'hi']) {
    await p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
    await sleep(500);
    const views = [['a', TONIGHT], ['d', TONIGHT], ['b', YESTERDAY], ['a', CLOSED], ['t', CLOSED]];
    for (const v of views) {
      await open(p, v[0], v[1]);
      if (v[1] === YESTERDAY && await count(p, markRow('leave'))) { await tap(p, markRow('leave')); await sleep(200); }
      const bad = await cut(p);
      await shot(p, where + '-' + lang + '-' + v[0] + '-' + v[1]);
      must(!bad.length, where + ' ' + lang + ' ' + v[0] + ' ' + v[1] + ': ' + bad.join(' | '));
      if (v[1] === YESTERDAY && await count(p, markRow('duty'))) {
        await tap(p, markRow('duty'));
        const list = await cut(p);
        must(!list.length, where + ' ' + lang + ' the bus list: ' + list.join(' | '));
      }
      /* a fresh page for the next night: no sheet, no typed words */
      await p.goto(await p.evaluate(() => location.href));
      await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
      await p.waitForFunction(() => { try { return !!Session.replica() && !Session.replica().filling && !!S.cache.drivers; } catch (e) { return false; } }, null, { timeout: 60000 });
      await sleep(400);
    }
  }
}
check('C5: nothing is cut on a phone at 360x740', 'u-owner', PHONE, async (t) => measure(t.p, 'phone'));
check('C5: nothing is cut in the 600px sheet at 1366x768', 'cm', DESK, async (t) => measure(t.p, 'sheet'));
check('C5: nothing is cut on the desk at 1366x768', 'u-owner', DESK, async (t) => measure(t.p, 'desk'));
check('C5: nothing is cut on the desk at 1280x720', 'u-sup', SMALL, async (t) => measure(t.p, 'desk-small'));

async function main() {
  try {
    const srv = await K.startServer();
    ORIGIN = 'http://127.0.0.1:' + srv.info.port;
    if (srv.info.refused && srv.info.refused.length) throw new Error('the fixture was refused: ' + JSON.stringify(srv.info.refused.slice(0, 3)));
  } catch (e) { console.log(' FAIL the server did not start: ' + e.message); await K.stopServer().catch(() => {}); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTHZP_ONLY || new RegExp(process.env.NEXTHZP_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
        if (t) await shot(t.p, 'fail-' + fails).catch(() => {});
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
