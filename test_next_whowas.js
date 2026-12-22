/* Tests for next/sheets/whowas.js: who was on a bus that day (the sheet `whoWas`), and its two ways in.
 * Run: node test_next_whowas.js   (needs no browser; exits non-zero on any failure)
 * Spec: docs/v2/plan/saathi-next-parity-ui.md section 10. What this file holds:
 *   1. the day: the device's own midnights, whatever clock it is set to (run again under two other time zones, one with a
 *      day of 23 hours), and what is no day
 *   2. the answer: the drivers and the conductor in the order they took the seat, with their times; somebody logged again,
 *      somebody who came back; before the log, on its first day, an empty log; the gate checks; a person who is gone
 *   3. the sheet: the lock sheet, the states, which rows open a person; the log put in order once
 *   4. the two rows that open it, and the words
 * That the log itself is read right is test_duty_index.js (C16). The taps are test_next_lookups_browser.js. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = process.env.NEXT_ROOT || __dirname;         // NEXT_ROOT=<folder> runs it against another copy of the app
const NEXT = path.join(ROOT, 'next');
const V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------ the page's globals, as index.html loads them */

global.W = require(path.join(NEXT, 'words.js'));
const REGISTERED = {};
const realRegister = global.W.register;
global.W.register = function (o) { Object.keys(o).forEach((k) => { REGISTERED[k] = o[k]; }); return realRegister.call(global.W, o); };
/* the sh words and ctChoose are app.js's and counter.js's; neither is loaded here, so they are registered as those do */
realRegister.call(global.W, {
  shMore: { en: 'Show {0} more', hi: '{0} और दिखाएँ' },
  shUpdated: { en: 'Updated {0}', hi: '{0} अपडेट हुआ' },
  shNothing: { en: 'Nothing matches {0}', hi: '{0} से कुछ नहीं मिला' },
  shCouldNot: { en: 'Could not load {0}', hi: '{0} लोड नहीं हुआ' },
  shNoOpen: { en: 'You cannot open this', hi: 'आप इसे नहीं खोल सकते' },
  shAsk: { en: 'Ask the owner if you need it.', hi: 'ज़रूरत हो तो मालिक से पूछें।' },
  ctChoose: { en: 'Choose', hi: 'चुनिए' }
});
const DAY = 86400000, MIN = 60000, HOUR = 3600000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();   // 7 December 2026, noon, the device's own day

global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.fmt = require(path.join(V2, 'fmt.js'));
global.Night = require(path.join(V2, 'night.js'));
global.Odo = require(path.join(V2, 'odo.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Seats = require(path.join(V2, 'seats.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.Duty = require(path.join(ROOT, 'duty.js'));
global.S = { user: null, cache: {} };
const reg = { screens: {}, sheets: {}, controls: {}, slots: [] };
global.App = {
  screen(id, def) { reg.screens[id] = def; },
  defineSheet(n, fn, c) { reg.sheets[n] = fn; if (c) reg.controls[n] = c; },
  slot(host, def) { reg.slots.push({ host, def }); }
};
['today', 'inbox', 'money', 'fleet', 'yard', 'jobcard', 'tonight'].forEach((f) => {
  global[{ today: 'NextToday', inbox: 'NextInbox', money: 'NextMoney', fleet: 'NextFleet', yard: 'NextYard', jobcard: 'NextJob', tonight: 'NextTonight' }[f]] = require(path.join(NEXT, 'screens', f + '.js'));
});
const first = require('./next_first_copy.js');
const can = (role) => (cap) => Caps.can(role, cap);
function ctxOf(role, cache, over) {
  global.S.user = { id: 'u-' + role, name: 'Vajid', role };
  global.S.cache = cache;
  const c = { user: global.S.user, role, can: can(role), now: () => NOW, rows: (n) => cache[n] || [], redraw() {}, desk: false, opened: [], loads: [],
    load(names) { c.loads.push(names); return Promise.resolve(); }, open(name, args) { c.opened.push({ name, args }); } };
  return Object.assign(c, over);
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const text = first.words;
const inHindi = (fn) => { W.setLang('hi'); try { return fn(); } finally { W.setLang('en'); } };
const BAD = /NaN|undefined|Invalid|\[object|>null</;
const WW = require(path.join(NEXT, 'sheets', 'whowas.js'));
global.NextWhoWas = WW;

/* ------------------------------------------------------------------ fixture */

const at = (d, h, m) => new Date(2026, 11, d, h || 0, m || 0).getTime();
let n = 0;
const sat = (crewId, busId, when, o) => Object.assign({ id: 'dl' + (++n), crewId, crewName: crewId + ' in the log', busId, role: 'driver', at: when }, o);
const drivers = [{ id: 'c1', name: 'Ramesh' }, { id: 'c2', name: 'Suresh', photo: 'data:image/png;base64,AA==' }, { id: 'c3', name: 'Dinesh', crewRole: 'conductor' }];
const buses = [{ id: 'b2', regNo: 'XX00 AB 0200', model: 'Model Two' }, { id: 'b1', regNo: 'XX00 AB 0100', model: 'Model One', company: 'Company A' }, { id: 'bx', regNo: 'XX00 AB 0999', _deleted: true }];
function fixture() {
  return { buses, drivers, gatechecks: [
      { id: 'g2', busId: 'b1', date: '2026-12-03', startedAt: at(3, 20, 30), status: 'released', driverName: 'Suresh' },
      { id: 'g1', busId: 'b1', date: '2026-12-03', startedAt: at(3, 19, 5), status: 'held', driverName: 'Ramesh' },
      { id: 'g3', busId: 'b1', date: '2026-12-02', startedAt: at(2, 20), status: 'approved', driverName: 'Ramesh' },
      { id: 'g4', busId: 'b2', date: '2026-12-03', startedAt: at(3, 20), status: 'released', driverName: 'Else' }
    ],
    dutylog: [
      sat('c1', 'b1', at(1, 9)), sat('c1', null, at(3, 14, 10)), sat('c2', 'b1', at(3, 14, 10)), sat('c2', null, at(5, 6)), sat('gone', 'b1', at(6, 6)),
      sat('c3', 'b1', at(1, 9), { role: 'conductor' })
    ] };
}
/* the answer as somebody reads it: each group's head and its rows' title and sub */
function read(html) {
  return html.split('<section').slice(1).map((s) => {
    const g = /<h2 class="k-section-t">([^<]*)</.exec(s);
    return [g ? text(g[1]) : null].concat(s.split(/<(?:div|button)[^>]*class="k-row(?: k-row-tap)?"/).slice(1).map((r) => {
      const t = /<span class="k-row-title">([\s\S]*?)<\/span>(?:<span|<\/)/.exec(r), sub = /<span class="sh-wrap">([^<]*)</.exec(r);
      return text(t[1]) + (sub ? ' | ' + text(sub[1]) : '');
    }));
  });
}
const ask = (day, cache, role) => { ctxOf(role || 'supervisor', cache || fixture()); return WW.answerHtml('b1', day, NOW, true); };

/* ------------------------------------------------------------------ 1. the day */

test('the day runs from this device\'s midnight to the next one, and what is no day is none', () => {
  assert.deepStrictEqual(WW.dayOf('2026-12-03'), { from: new Date(2026, 11, 3).getTime(), to: new Date(2026, 11, 4).getTime() });
  assert.deepStrictEqual(WW.dayOf('2026-12-31'), { from: new Date(2026, 11, 31).getTime(), to: new Date(2027, 0, 1).getTime() });
  ['', null, undefined, '2026-02-31', '2026-13-01', '3 Dec', '2026-12-3', 'NaN-NaN-NaN'].forEach((d) => assert.strictEqual(WW.dayOf(d), null, String(d)));
});
test('under another time zone too, and on a day of 23 hours: the day is that device\'s own, whole', () => {
  const run = (tz, code) => require('child_process').execFileSync(process.execPath, ['-e', code], { env: Object.assign({}, process.env, { TZ: tz }), encoding: 'utf8' });
  const code = (day) => 'global.W={register(){}};const w=require(' + JSON.stringify(path.join(NEXT, 'sheets', 'whowas.js')) + ');const d=w.dayOf("' + day + '");process.stdout.write([new Date(d.from).toTimeString().slice(0,5),new Date(d.to).toTimeString().slice(0,5),(d.to-d.from)/3600000].join(" "))';
  assert.strictEqual(run('Asia/Kolkata', code('2026-12-03')), '00:00 00:00 24');
  assert.strictEqual(run('America/New_York', code('2026-03-08')), '00:00 00:00 23');
  assert.strictEqual(run('America/New_York', code('2026-11-01')), '00:00 00:00 25');
});

/* ------------------------------------------------------------------ 2. the answer */

test('one person all day; the change-over; the seat left; nobody', () => {
  assert.deepStrictEqual(read(ask('2026-12-02')), [['Drivers', 'Ramesh | all day'], ['Conductor', 'Dinesh | all day'], ['Gate check', 'Ramesh | 20:00 · Allowed out by the office']]);
  assert.deepStrictEqual(read(ask('2026-12-03')), [['Drivers', 'Ramesh | until 14:10', 'Suresh | from 14:10'], ['Conductor', 'Dinesh | all day'],
    ['Gate check', 'Ramesh | 19:05 · Held', 'Suresh | 20:30 · Released']]);
  assert.deepStrictEqual(read(ask('2026-12-05'))[0], ['Drivers', 'Suresh | until 06:00']);
  const c = fixture(); c.dutylog.push(sat('gone', null, at(6, 7)));
  assert.deepStrictEqual(read(ask('2026-12-07', c))[0], ['Drivers', 'Nobody on this seat that day']);
  assert.deepStrictEqual(read(ask('2026-12-06', c))[0], ['Drivers', 'gone in the log | from 06:00 until 07:00'], 'somebody no longer in the crew list keeps the name the log kept');
});
test('before the log: not recorded, with the day it starts, and nothing else; on its first day it says from when', () => {
  const before = ask('2026-11-30');
  assert.ok(/<h2 class="k-empty-t">Not recorded\. The duty log starts on 1 Dec\.<\/h2>/.test(before), before);
  assert.ok(before.indexOf('k-row') < 0 && !/Nobody|Drivers/.test(before), 'before the log nobody is not what is known');
  const day1 = ask('2026-12-01');
  assert.ok(day1.indexOf('<p class="sh-fact">Recorded from 09:00. Before that, not known.</p>') === 0, day1.slice(0, 200));
  assert.deepStrictEqual(read(day1)[0], ['Drivers', 'Ramesh | from 09:00']);
  assert.ok(ask('2026-12-02').indexOf('sh-fact') < 0);
  const c = fixture(); c.dutylog = [];
  assert.ok(ask('2026-12-02', c).indexOf('The duty log starts on \u2014.') > 0);
  c.dutylog = [sat('c1', 'b1', new Date(2025, 5, 4, 8).getTime())];
  assert.ok(/starts on 4 Jun 2025\./.test(ask('2025-01-01', c)), 'another year says which');
  c.dutylog = [sat('c1', 'b1', at(3, 0))];
  assert.ok(/Not recorded/.test(ask('2026-12-02', c)) && !/Not recorded|sh-fact/.test(ask('2026-12-03', c)), 'a log that starts at midnight has the whole of its first day');
});
test('somebody logged again on the seat they hold is one stretch; somebody who came back has two, on one row', () => {
  const c = fixture();
  c.dutylog = [sat('c1', 'b1', at(1, 9)), sat('c1', 'b1', at(3, 8)), sat('c1', null, at(3, 10)), sat('c2', 'b1', at(3, 11)), sat('c2', null, at(3, 13)), sat('c1', 'b1', at(3, 15, 30))];
  assert.deepStrictEqual(read(ask('2026-12-03', c))[0], ['Drivers', 'Ramesh | until 10:00 · from 15:30', 'Suresh | from 11:00 until 13:00']);
});
test('no day chosen, a day that has not begun, no bus: no answer at all', () => {
  assert.strictEqual(ask(''), '');
  assert.strictEqual(ask('2026-12-08'), '');
  assert.strictEqual(WW.answerHtml('', '2026-12-02', NOW, true), '');
});
test('odd records: no throw, and nothing drawn wrong', () => {
  const c = { buses: [{ id: 'b1' }], drivers: [{ id: 'c1', name: { a: 1 }, photo: 7 }, null], gatechecks: [
      { id: 'g1', busId: 'b1', date: '2026-12-03', startedAt: 'late', status: 'toString', driverName: { a: 1 }, driverId: 'nobody' },
      { id: 'g2', busId: 'b1', date: '2026-12-03', status: 'open', driverId: 'c1' }, { id: 'g3', busId: 'b1', startedAt: at(3, 1) }, null],
    dutylog: [sat('c1', 'b1', at(1, 9), { crewName: undefined }), sat('c2', 'b1', NaN), sat('c2', 'b1', '5'), sat('c9', 'b1', at(3, 1), { crewName: { x: 1 } }), { id: 'z', at: at(3, 2) }, null] };
  const html = ask('2026-12-03', c);
  assert.ok(!BAD.test(html), html);
  assert.deepStrictEqual(read(html)[0], ['Drivers', 'c1 | all day', 'c9 | from 01:00']);
  assert.deepStrictEqual(read(html)[2], ['Gate check', '\u2014 | Not finished', '\u2014 | Not finished']);
  ['b1', 'b2'].forEach((b) => assert.ok(!BAD.test(WW.answerHtml(b, '2026-12-03', NOW, true))));
  [{}, 'x', 5].forEach((l) => { const o = fixture(); o.gatechecks = l; assert.ok(!BAD.test(ask('2026-12-03', o))); });
});
test('in Hindi it is Hindi', () => inHindi(() => {
  assert.deepStrictEqual(read(ask('2026-12-03')), [['ड्राइवर', 'Ramesh | 14:10 तक', 'Suresh | 14:10 से'], ['कंडक्टर', 'Dinesh | पूरा दिन'], ['गेट चेक', 'Ramesh | 19:05 · रोकी गई', 'Suresh | 20:30 · छोड़ी गई']]);
  assert.ok(ask('2026-11-30').indexOf('ड्यूटी लॉग 1 दिस॰ से शुरू होता है') > 0);
}));

/* ------------------------------------------------------------------ 3. the sheet */

/* the sheet as the host opens it, on an element that knows the parts by their ids */
function open(args, ctx) {
  const spec = reg.sheets.whoWas(args, ctx), acts = {}, parts = {};
  const h = { el: { querySelector: (sel) => parts[sel] || null }, html: spec.body, dirty: () => false, close() {},
    update(html) {
      h.html = html;
      ['#ww-answer', '#ww-day', '#ww-reg'].forEach((id) => { parts[id] = { value: (/id="ww-day"[^>]* value="([^"]*)"/.exec(html) || [])[1], on: {}, innerHTML: '', addEventListener(t, f) { this.on[t] = f; } }; });
      parts['#ww-answer'].innerHTML = html.split(/id="ww-answer"[^>]*>/)[1].replace(/<\/div>$/, '');
    } };
  const realOn = Kit.on;
  Kit.on = (root, act, fn) => { acts[act] = fn; };
  try { if (spec.onOpen) spec.onOpen(h); } finally { Kit.on = realOn; }
  return { spec, acts, h, answer: () => parts['#ww-answer'].innerHTML, reg: () => parts['#ww-reg'].innerHTML,
    day(v) { let stopped = 0; const b = parts['#ww-day']; b.value = v; ['input', 'change'].forEach((t) => b.on[t]({ stopPropagation() { stopped++; } })); return stopped; } };
}
test('declared for assignDriver, large, titled; from Tonight no bus is chosen and there is no answer; the day is today and no later', () => {
  assert.deepStrictEqual(reg.controls.whoWas, { assignDriver: { id: 'whowas-answer', where: 'sheet:whoWas' } });
  const s = open({}, ctxOf('owner', fixture()));
  assert.deepStrictEqual([s.spec.name, s.spec.title, s.spec.detent, s.spec.sub, s.spec.actions], ['whoWas', 'Who was on a bus that day', 'large', undefined, undefined]);
  assert.ok(/id="ww-day" type="date" max="2026-12-07" value="2026-12-07"/.test(s.h.html), s.h.html);
  assert.ok(/data-act="wwBus"[^>]*data-control="whowas-bus"/.test(s.h.html) && /<span class="ct-tint">Choose<\/span>/.test(s.h.html));
  assert.strictEqual(s.answer(), '');
});
test('from a bus: its number stands there, today is answered at once, another day as it is chosen, and choosing one is not typing', () => {
  const s = open({ busId: 'b1' }, ctxOf('owner', fixture()));
  assert.ok(s.h.html.indexOf('XX00 AB 0100') > 0);
  assert.deepStrictEqual(read(s.answer())[0], ['Drivers', 'gone in the log | all day']);
  assert.strictEqual(s.day('2026-12-02'), 2, 'the box keeps its own input and change');
  assert.deepStrictEqual(read(s.answer())[0], ['Drivers', 'Ramesh | all day']);
  s.day('');
  assert.strictEqual(s.answer(), '');
});
test('a person opens with crewPerf, and only somebody who is still in the crew list', () => {
  const opens = (role, day) => { const ctx = ctxOf(role, fixture()), s = open({ busId: 'b1' }, ctx); s.day(day); return [ctx, s]; };
  const [ctx, s] = opens('supervisor', '2026-12-03');
  assert.strictEqual((s.answer().match(/data-act="wwPerson"/g) || []).length, 3);
  s.acts.wwPerson({ args: 'c2' });
  assert.deepStrictEqual(ctx.opened, [{ name: 'person', args: { id: 'c2' } }]);
  assert.ok(s.answer().indexOf('data:image/png;base64,AA==') > 0, 'with their face');
  const gone = opens('supervisor', '2026-12-06')[1];
  assert.ok(/data-args="c3"/.test(gone.answer()) && !/data-args="gone"/.test(gone.answer()));
  const without = open({ busId: 'b1' }, ctxOf('supervisor', fixture(), { can: (c) => c !== 'crewPerf' && Caps.can('supervisor', c) }));
  assert.ok(!/wwPerson|k-chev/.test(without.answer()) && /k-row/.test(without.answer()));
});
test('without assignDriver: the lock sheet, whatever path reached it', () => {
  ['office', 'mechanic', 'store', 'storekeeper', 'driver'].filter((r) => !Caps.can(r, 'assignDriver')).concat('nobody').forEach((role) => {
    const spec = reg.sheets.whoWas({ busId: 'b1' }, ctxOf(role, fixture()));
    assert.ok(/You cannot open this/.test(spec.body) && !/ww-|XX00/.test(spec.body) && !spec.onOpen, role);
  });
});
test('loading, could not load and again; while the first copy is arriving nobody is called nobody', async () => {
  const cache = { buses };
  let fail = true;
  const ctx = ctxOf('owner', cache, { load() { if (fail) return Promise.reject(new Error('x')); Object.assign(cache, fixture()); return Promise.resolve(); } });
  const s = open({ busId: 'b1' }, ctx);
  assert.strictEqual((s.answer().match(/k-sk-row/g) || []).length, 3, s.answer());
  await tick();
  assert.ok(/data-act="wwRetry"[\s\S]*Could not load the duty log/.test(s.answer()), s.answer());
  fail = false; s.acts.wwRetry({});
  await tick();
  assert.ok(/Drivers/.test(s.answer()), s.answer());
  first.bothWays((over) => open({ busId: 'b2' }, ctxOf('owner', fixture(), over)).answer(), { whole: () => [W.t('wwNobody')] });
  let again = null, coming = true;
  const c = ctxOf('owner', fixture(), { arriving: (f) => { if (!coming) return ''; again = f; return 'Loading'; } });
  const w = open({ busId: 'b2' }, c);
  coming = false; again();
  assert.ok(/Nobody on this seat/.test(w.answer()), 'the sheet draws itself again when the copy is here');
});
test('the foot says when the phone last heard from the server', () => {
  const real = NextToday.util.lastSyncAt;
  try {
    NextToday.util.lastSyncAt = () => NOW - 5 * MIN;
    assert.ok(/<p class="k-foot">Updated 5 min ago<\/p>$/.test(open({ busId: 'b1' }, ctxOf('owner', fixture())).answer()));
    /* a new phone, the log here and the last of the first sync still coming: no line, and it is drawn when that ends */
    NextToday.util.lastSyncAt = () => null;
    let ended = null;
    const w = open({ busId: 'b1' }, ctxOf('owner', fixture(), { arriving: (fn, store) => { if (store !== 'gpsevents') return ''; ended = fn; return 'Loading'; } }));
    assert.ok(/gone in the log/.test(w.answer()) && w.answer().indexOf('k-foot') < 0, w.answer());
    NextToday.util.lastSyncAt = () => NOW;
    ended();
    assert.ok(/<p class="k-foot">Updated [^<]+<\/p>$/.test(w.answer()), w.answer());
  } finally { NextToday.util.lastSyncAt = real; }
});
test('the log is put in order once, and again only when it has been read again; never seatHoldersDuring', () => {
  const real = Duty.index, slow = Duty.seatHoldersDuring; let made = 0;
  Duty.index = (l) => { made++; return real(l); };
  Duty.seatHoldersDuring = () => { throw new Error('the slow one'); };
  try {
    const cache = fixture(), s = open({ busId: 'b1' }, ctxOf('owner', cache));
    ['2026-12-02', '2026-12-03', '2026-12-01'].forEach((d) => s.day(d));
    open({ busId: 'b2' }, ctxOf('owner', cache));
    assert.strictEqual(made, 1);
    cache.dutylog = cache.dutylog.slice(0, 1);
    s.day('2026-12-05');
    assert.strictEqual(made, 2);
    assert.deepStrictEqual(read(s.answer())[0], ['Drivers', 'Ramesh | all day']);
  } finally { Duty.index = real; Duty.seatHoldersDuring = slow; }
});
test('the bus finder: every live bus by number, spaces dropped on both sides', () => {
  ctxOf('owner', fixture());
  const ids = (q) => WW.findBus(q).map((b) => b.id);
  assert.deepStrictEqual(ids(''), ['b1', 'b2']);
  assert.deepStrictEqual(ids('ab0200'), ['b2']);
  assert.deepStrictEqual(ids(' X X 00 ab '), ['b1', 'b2']);
  assert.deepStrictEqual(ids('0999'), []);
});

/* ------------------------------------------------------------------ 4. the two ways in */

test('Tonight\'s foot and a bus\'s Crew group: a row each, behind assignDriver, the bus\'s with its bus', () => {
  const by = (host) => reg.slots.filter((x) => x.host === host && x.def.sheet === 'whoWas').map((x) => x.def);
  const [t] = by('tonightFoot'), [b] = by('busCrew');
  assert.deepStrictEqual([t.cap, t.icon, t.order, t.control, t.args({}), t.title({})], ['assignDriver', 'clock', 30, 'tonight-whowas', {}, 'Who was on a bus that day']);
  assert.deepStrictEqual([b.cap, b.icon, b.order, b.control, b.args({}, buses[1]), b.title({})], ['assignDriver', 'clock', 20, 'bus-onanotherday', { busId: 'b1' }, 'On another day']);
  assert.strictEqual(reg.slots.length >= 2 && by('tonightFoot').length + by('busCrew').length, 2);
});

/* ------------------------------------------------------------------ words and wiring */

test('every word whowas.js registers has English and Hindi, under its own prefix; nothing newer than the floor is drawn', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'whowas.js'), 'utf8');
  const mine = Object.keys(REGISTERED).filter((k) => /^ww[A-Z]/.test(k));
  assert.strictEqual(mine.length, 16, mine.join(', '));
  mine.forEach((k) => assert.ok(REGISTERED[k].en && REGISTERED[k].hi && /[\u0900-\u097F]/.test(REGISTERED[k].hi), k));
  assert.ok(!/[\u2600-\u27BF\u{1F000}-\u{1FFFF}\uFE0F]/u.test(src), 'an emoji in whowas.js');
});
test('index.html loads it after what it draws through and before the desk; sw.js keeps it', () => {
  const html = fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8'), sw = fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8');
  const at = (s) => html.indexOf('<script src="' + s + '"></script>');
  ['screens/fleet.js', 'screens/today.js'].forEach((f) => assert.ok(at(f) > 0 && at(f) < at('sheets/whowas.js'), f + ' loads after it'));
  assert.ok(at('sheets/whowas.js') < at('desk.js'));
  assert.ok(sw.indexOf("'sheets/whowas.js'") > 0, 'sw.js does not keep it offline');
});

runAll();
