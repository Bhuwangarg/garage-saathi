/* The duty log's index (duty.js `index` and `seatHoldersIn`): who held a bus's seat between two moments, asked many times of
 * one log. It must say what `seatHoldersDuring` says, row for row, because the first app asks that one and Saathi Next asks
 * this one, of the same log. Run: node test_duty_index.js   (DUTY_ROOT=<folder> takes duty.js from another copy)
 *
 * C16 of docs/v2/plan/saathi-next-parity-ui.md: every day of a big random log, at both midnights, before the log starts and
 * on the day it starts. */
const assert = require('assert');
const path = require('path');
const Duty = require(path.join(process.env.DUTY_ROOT || __dirname, 'duty.js'));

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { failed++; console.log(' FAIL ' + name + '\n        ' + String((e && e.message) || e).split('\n').slice(0, 12).join('\n        ')); }
}

/* numbers that are the same on every run */
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const midnight = (y, m, d) => new Date(y, m, d).getTime();
const Y = 2026, DAYS = 120;
const BUSES = Array.from({ length: 8 }, (_, i) => 'b' + i);
const LOG_STARTS = midnight(Y, 0, 10) + 9.5 * 3600000;      // 10 January, 09:30

/* A log as the board writes it: people move between buses, seats and the bench; some moves fall on midnight to the
   millisecond, some two at one moment; rows are deleted, are for no bus, or carry no time. In no order. */
function bigLog(seed) {
  const r = rng(seed), out = [];
  const pick = (a) => a[Math.floor(r() * a.length)];
  const row = (at, o) => Object.assign({ id: 'd' + String(Math.floor(r() * 1e9)) + '-' + out.length, crewId: 'c' + Math.floor(r() * 40), busId: r() < 0.1 ? null : pick(BUSES),
    role: r() < 0.7 ? 'driver' : 'conductor', at }, o);
  out.push(row(LOG_STARTS, { crewId: 'c0', busId: 'b0', role: 'driver' }));
  for (let i = 0; i < 1500; i++) {
    const day = 9 + Math.floor(r() * DAYS), how = r();
    let at = midnight(Y, 0, 1 + day) + Math.floor(r() * 86400000);
    if (how < 0.15) at = midnight(Y, 0, 1 + day);                       // to the millisecond on midnight
    else if (how < 0.2) at = midnight(Y, 0, 1 + day) - 1;               // the last one before it
    if (at < LOG_STARTS) at = LOG_STARTS + Math.floor(r() * 3600000);
    out.push(row(at, r() < 0.03 ? { _deleted: true } : {}));
    if (r() < 0.05) out.push(row(at, { crewId: out[out.length - 1].crewId }));      // two moves of one person at one moment
  }
  ['5', null, undefined].forEach((at) => out.push(row(at)));
  out.push(null);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); const x = out[i]; out[i] = out[j]; out[j] = x; }
  out.forEach((x, i) => { if (x) x.crewName = 'Crew ' + x.crewId + ' as of row ' + i; });
  return out;
}

test('C16: seatHoldersIn says what seatHoldersDuring says: every bus, both seats, every day from before the log to after it', () => {
  let asked = 0, held = 0;
  [1, 2].forEach((seed) => {
    const log = bigLog(seed), ix = Duty.index(log);
    for (let d = 5; d < DAYS + 14; d++) {
      const from = midnight(Y, 0, 1 + d), to = midnight(Y, 0, 2 + d);
      BUSES.concat('b-none').forEach((bus) => ['driver', 'conductor'].forEach((role) => {
        const want = Duty.seatHoldersDuring(log, bus, role, from, to), got = Duty.seatHoldersIn(ix, bus, role, from, to);
        assert.deepStrictEqual(got, want, 'seed ' + seed + ', ' + bus + ' ' + role + ' on day ' + d);
        asked++; held += want.length;
      }));
    }
  });
  assert.ok(asked > 4000 && held > 3000, asked + ' asked, ' + held + ' rows: the log is too thin to prove anything');
});
test('C16: at the two midnights a stretch that ends as the day begins, or begins as it ends, is no part of the day', () => {
  const a = midnight(Y, 5, 1), b = midnight(Y, 5, 2);
  const at = (id, crewId, busId, when) => ({ id, crewId, crewName: crewId, busId, role: 'driver', at: when });
  const log = [at('1', 'before', 'b', a - 5000), at('2', 'before', null, a), at('3', 'day', 'b', a), at('4', 'day', null, b), at('5', 'after', 'b', b), at('6', 'last', 'b', b - 1)];
  const got = Duty.seatHoldersIn(Duty.index(log), 'b', 'driver', a, b);
  assert.deepStrictEqual(got.map((h) => [h.crewId, h.since, h.until]), [['day', a, b], ['last', b - 1, b]]);
  assert.deepStrictEqual(got, Duty.seatHoldersDuring(log, 'b', 'driver', a, b));
});
test('C16: any two moments, not only midnights', () => {
  const log = bigLog(4), ix = Duty.index(log), r = rng(99);
  for (let i = 0; i < 300; i++) {
    const from = midnight(Y, 0, 8) + Math.floor(r() * (DAYS + 4) * 86400000), to = from + Math.floor(r() * 5 * 86400000), bus = BUSES[i % BUSES.length], role = i % 3 ? 'driver' : 'conductor';
    assert.deepStrictEqual(Duty.seatHoldersIn(ix, bus, role, from, to), Duty.seatHoldersDuring(log, bus, role, from, to), i);
  }
});
test('the index says from when the log can speak, as coveredFrom does; an empty log, or no list at all, says null and nobody', () => {
  [1, 2].forEach((seed) => { const log = bigLog(seed); assert.strictEqual(Duty.index(log).from, Duty.coveredFrom(log)); });
  assert.strictEqual(Duty.index(bigLog(1)).from, LOG_STARTS);
  [[], null, undefined, [null], [{ id: 'x', crewId: 'c', at: 5, _deleted: true }]].forEach((log) => {
    const ix = Duty.index(log);
    assert.strictEqual(ix.from, null);
    assert.deepStrictEqual(Duty.seatHoldersIn(ix, 'b', 'driver', 0, 1e15), []);
  });
});
test('a row whose time is no time does not spoil the rest', () => {
  const log = [{ id: '1', crewId: 'c', busId: 'b', role: 'driver', at: 100 }, { id: '2', crewId: 'c', busId: 'b2', role: 'driver', at: NaN }, { id: '3', crewId: 'c', busId: null, role: 'driver', at: 200 }];
  assert.deepStrictEqual(Duty.seatHoldersIn(Duty.index(log), 'b', 'driver', 0, 1000).map((h) => [h.since, h.until]), [[100, 200]]);
  assert.strictEqual(Duty.index(log).from, 100);
});
test('asking changes neither the log nor the index', () => {
  const log = bigLog(5), before = JSON.stringify(log), ix = Duty.index(log);
  const one = JSON.stringify(Duty.seatHoldersIn(ix, 'b1', 'driver', midnight(Y, 1, 1), midnight(Y, 1, 2)));
  assert.strictEqual(JSON.stringify(Duty.seatHoldersIn(ix, 'b1', 'driver', midnight(Y, 1, 1), midnight(Y, 1, 2))), one);
  assert.strictEqual(JSON.stringify(log), before);
});
test('what duty.js had is all there still, under the same names (the first app loads the same file)', () => {
  ['driverSeats', 'dutyRow', 'baselineRow', 'timelineOf', 'stateAt', 'seatHoldersDuring', 'coveredFrom', 'missingBaselines'].forEach((n) => assert.strictEqual(typeof Duty[n], 'function', n));
  assert.ok(Array.isArray(Duty.DUTY_REASONS) || typeof Duty.DUTY_REASONS === 'object');
  /* and as the first app has it: a plain script that leaves one global, Duty, where there is no `module` */
  const win = {};
  require('vm').runInNewContext(require('fs').readFileSync(path.join(process.env.DUTY_ROOT || __dirname, 'duty.js'), 'utf8'), { window: win });
  assert.deepStrictEqual(Object.keys(win), ['Duty']);
  assert.deepStrictEqual(Object.keys(win.Duty).sort(), Object.keys(Duty).sort());
});

console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
process.exit(failed ? 1 : 0);
