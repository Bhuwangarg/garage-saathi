/* A person's night (next/sheets/hazriperson.js, the sheet hazriPerson): what each role is drawn, the Call row, and its
 * words. Spec: docs/v2/plan/crew-hazri-ui.md section 6; the slice is HZ5 of crew-hazri-frontend-slices.md. What needs a
 * real page (the taps, the writes, the widths) is test_next_hazri_person_browser.js.
 * Run: node test_next_hazri_person.js   (plain node, no browser; exits non-zero on any failure) */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'], ['CrewRv', 'crewrv'], ['Caps', 'caps']]
  .forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));
global.S = { cache: {} };
require(path.join(NEXT, 'screens', 'tonight.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextHazri = require(path.join(NEXT, 'sheets', 'hazri.js'));
global.NextHazriUi = require(path.join(NEXT, 'sheets', 'hazriui.js'));
const P = require(path.join(NEXT, 'sheets', 'hazriperson.js'));
const H = global.NextHazri;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const at = (date, h) => Date.parse(date + 'T00:00:00Z') + h * 3600000 - 19800000;
const OLD = '2026-11-10', NOW = at('2026-12-26', 20);
const location = { href: '' };
Object.defineProperty(global, 'location', { value: location, configurable: true, writable: true });

/* a closed November, with a mark that arrived after the close */
function fleet(phones) {
  const crew = (id, name, slot, phone) => ({ id, name, crewRole: 'driver', busId: 'b1', driverSlot: slot, status: 'active', phone });
  const drivers = [crew('a', 'Test Arun', 1, phones ? phones[0] : '9000000001'), crew('b', 'Test Bala', 2, phones ? phones[1] : '9000000002')];
  const buses = [{ id: 'b1', regNo: 'XX00 HZ 0001' }];
  const nightlist = [{ id: 'nl-' + OLD, date: OLD, buses: { b1: { running: true, at: at(OLD, 18) } } }];
  const stored = H.rules.propose({ night: OLD, ended: true, at: H.nightBounds(OLD).end, crew: drivers, logins: {}, buses, list: nightlist[0], checks: [], entries: [] });
  Object.assign(stored, { id: 'hn-' + OLD, storedAt: H.nightBounds(OLD).end + 60000, entries: [] });
  const late = { id: 'hz-' + OLD + '-late1', night: OLD, crewId: 'a', mark: 'absent', over: [], madeAt: at(OLD, 22), receivedAt: at('2026-12-02', 10), byName: 'Test Mohan', late: true, afterClose: true };
  const closed = { id: 'hm-2026-11', month: '2026-11', closedByName: 'Test Owner', closedAt: at('2026-12-01', 10) };
  return { drivers, buses, nightlist, gatechecks: [], users: [], hazri: [stored, late, closed] };
}

function ctxFor(role, desk) {
  return {
    role, desk: !!desk, user: { id: 'u-' + role, name: 'Test ' + role },
    can: (cap) => Caps.can(role, cap),
    now: () => NOW,
    rows: (s) => global.S.cache[s] || [],
    load: () => Promise.resolve(), arriving: () => '', open: () => null, write: () => Promise.reject(new Error('no write here'))
  };
}
const sheet = (ctx, crewId) => P.spec({ crewId: crewId || 'a', date: OLD }, ctx);
const marks = (html) => (html.match(/data-act="hzMark"/g) || []).length;

/* the sheet's element, as far as wiring it needs one: the handlers the kit hangs on it are pressed by name */
function press(spec, act) {
  const el = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
  spec.onOpen({ el, renew() {}, dirty() {} });
  el.__kitActs[act]({ args: undefined });
}

test('a supervisor in a closed month: no mark rows, one locked row, no late card', () => {
  global.S.cache = fleet();
  const html = sheet(ctxFor('supervisor')).body;
  assert.strictEqual(marks(html), 0);
  assert(html.includes('November 2026 is closed. Only the owner can change it.'), 'the lock row');
  assert(!/data-act="hzLate|hz-reason|data-act="hzPutSeat/.test(html));
  assert(html.includes('data-control="hazri-person"'));
  assert(html.includes('Marks for this night') && html.includes('Stored at 06:00') && html.includes('No marks made by hand.') === false, 'the late mark is in the history');
});

test('the owner in a closed month: the four rows and the late card', () => {
  global.S.cache = fleet();
  const spec = sheet(ctxFor('owner'));
  assert.strictEqual(marks(spec.body), 4);
  assert(!spec.body.includes('Only the owner can change it'));
  assert(spec.body.includes('Arrived after November 2026 was closed'));
  assert(spec.body.includes('Leave it as stored') && spec.body.includes('Take it: Absent'));
  assert.strictEqual(spec.title, 'Test Arun');
  assert.strictEqual(spec.sub, 'Night of ' + H.nightName(OLD));
  assert.strictEqual(spec.page, false);
  assert.strictEqual(P.spec({ crewId: 'a', date: OLD, page: true }, ctxFor('owner')).page, true);
});

test('the office is told it cannot open this, and nothing else', () => {
  global.S.cache = fleet();
  const spec = sheet(ctxFor('office'));
  assert(spec.body.includes(W.t('shNoOpen')));
  assert.strictEqual(marks(spec.body), 0);
  assert(!/Test Arun|9000000001|Marks for this night/.test(spec.body + spec.title + spec.sub));
});

test('not on the hazri that night, and not in the crew bank', () => {
  global.S.cache = fleet();
  global.S.cache.drivers.push({ id: 'z', name: 'Test Zed', crewRole: 'driver', status: 'active' });
  const html = sheet(ctxFor('supervisor'), 'z').body;
  assert(html.includes('Test Zed was not on the hazri this night.'));
  assert(marks(html) === 0 && !html.includes('Marks for this night') && !html.includes('data-act="hzCall"'));
  assert(sheet(ctxFor('supervisor'), 'nobody').body.includes(W.t('n4FlLoadError')));
});

test('Call: his number alone is a row on a phone, and dials; the desk reads it', () => {
  global.S.cache = fleet();
  const phone = sheet(ctxFor('supervisor'));
  assert(phone.body.includes('data-act="hzCall"') && phone.body.includes('Call Test Arun'));
  assert(!phone.body.includes('90000 00001'), 'a phone is not shown the number');
  location.href = '';
  press(phone, 'hzCall');
  assert.strictEqual(location.href, 'tel:+919000000001');
  const desk = sheet(ctxFor('supervisor', true)).body;
  assert(desk.includes('Test Arun&#39;s number: 90000 00001') && !desk.includes('data-act="hzCall"'));
});

test('Call: a shared number names the other, and no number says so', () => {
  global.S.cache = fleet(['+91 90000 00001', '09000000001']);
  [false, true].forEach((d) => {
    const html = sheet(ctxFor('owner', d)).body;
    assert(html.includes('This number is also on Test Bala&#39;s record. Fix it in the crew bank.'));
    assert(!html.includes('data-act="hzCall"') && !html.includes('00001'));
  });
  global.S.cache = fleet(['', '9000000002']);
  const none = sheet(ctxFor('owner')).body;
  assert(none.includes('No number in the crew bank.') && !none.includes('data-act="hzCall"'));
});

test('the 38 words and the usage label: English and Hindi, no emoji, no exclamation mark', () => {
  const ids = ('hzWasOn hzRestsGate hzRestsEnd hzRestsNow hzRestsMark hzRestsNothing hzPicGate hzPicBank hzPicNoGate hzPicNoBank hzMarkHead hzDutySub hzOffSub hzLeaveSub hzAbsentSub hzNow hzWhichBus hzWhichSeat hzUntil hzTonightOnly hzThisNightOnly hzOtherDate hzLeaveSaved hzWhyQ hzWhyPh hzSaveChange hzPickFirst hzWriteWhy hzPutSeat hzCall hzNumber hzHistory hzHistWhy hzHistNone hzNotOnNight hzLateT hzLeaveIt hzTakeIt').split(' ');
  assert.strictEqual(ids.length, 38);
  assert.deepStrictEqual(Object.keys(P.WORDS).sort(), ids.concat('adPl_hazriPerson').sort());
  Object.keys(P.WORDS).forEach((id) => {
    const w = P.WORDS[id];
    assert(w.en && w.hi && /[\u0900-\u097F]/.test(w.hi), id + ' has English and Hindi');
    assert(!/!|\p{Extended_Pictographic}/u.test(w.en + w.hi), id);
  });
});

test('the sheet is registered under hazri', () => {
  assert.strictEqual(typeof App.registry().sheets.hazriPerson, 'function');
  assert.deepStrictEqual(App.controls().hazriPerson, { hazri: { id: 'hazri-person', where: 'sheet:hazriPerson' } });
});

let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log('  ok  ' + t.name); } catch (e) { failed++; console.log(' FAIL ' + t.name + '\n        ' + (e && e.message)); }
}
console.log(failed ? '\n' + failed + ' failed' : '\nall ok (' + tests.length + ')');
process.exit(failed ? 1 : 0);
