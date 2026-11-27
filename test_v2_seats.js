/* Who sits on which seat, read in one place (round 6, item 11; the audit's D11): v2/seats.js.
 *
 * The rule is the old app's, which is still live and still writing, so the strongest check is against the old app's
 * own code: its Duty.driverSeats (duty.js:104-127, in this repo) over its activeDrivers (app.js:1753-1755), on two
 * thousand random crews. Then each rule on its own, and each rule broken once (MUTANTS) to see a check go red.
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const SRC = fs.readFileSync(path.join(ROOT, 'v2', 'seats.js'), 'utf8');
const OLD = require('./duty.js');                      // the old app's Duty module

function seatsFrom(src) {
  const box = { module: { exports: {} } };
  vm.runInNewContext(src, box, { filename: 'seats.js' });
  return box.module.exports;
}

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

const P = (id, over) => Object.assign({ id: id, name: id, status: 'active', crewRole: 'driver', busId: 'b1', driverSlot: null }, over || {});

// The old app's three answers for one bus (app.js:1738, :1746, :1753-1766).
function oldSeats(drivers, busId) {
  const active = drivers.filter((d) => d && !d._deleted && !(d.status === 'left' || d.status === 'archived'));
  const role = (d) => (d.crewRole === 'conductor' ? 'conductor' : 'driver');
  const two = OLD.driverSeats(active.filter((d) => role(d) === 'driver'), busId);
  const cons = active.filter((d) => d.busId === busId && role(d) === 'conductor')
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { d1: two[0] ? two[0].id : null, d2: two[1] ? two[1].id : null, con: cons[0] ? cons[0].id : null };
}
const ids = (s) => ({ d1: s.d1 ? s.d1.id : null, d2: s.d2 ? s.d2.id : null, con: s.con ? s.con.id : null });
// What the module returns was made in its own context (vm), so it is compared as data, not by prototype.
const J = (x) => JSON.parse(JSON.stringify(x));

test('Z1 on two thousand random crews, every bus\'s Driver 1, Driver 2 and conductor are the old app\'s own', (S) => {
  /* mulberry32. The textbook LCG this first used, in plain JS numbers, lost its low bits past 2^53: `seed % 4` came
   * out 0 in 19,915 of 20,000 draws, so its "random" crews held no conductor, nobody who had left, and one bus. */
  let a = 7;
  const rnd = (n) => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const seen = { conductor: 0, left: 0, archived: 0, b2: 0, textSlot: 0, deleted: 0 };
  for (let k = 0; k < 2000; k++) {
    const crew = [];
    const n = 1 + rnd(7);
    for (let i = 0; i < n; i++) {
      crew.push(P('c' + rnd(40) + '-' + i, {
        crewRole: [null, 'driver', 'driver', 'conductor'][rnd(4)],
        status: ['active', 'active', 'active', 'left', 'archived', undefined][rnd(6)],
        busId: ['b1', 'b1', 'b2', null][rnd(4)],
        driverSlot: [null, 1, 2, 1, 2, undefined, 3, '1', '2'][rnd(9)],   // a slot stored as text is no seat named (duty.js:117)
        _deleted: rnd(15) === 0 ? true : undefined,
      }));
    }
    crew.forEach((d) => {
      if (d.crewRole === 'conductor') seen.conductor++;
      if (d.status === 'left') seen.left++;
      if (d.status === 'archived') seen.archived++;
      if (d.busId === 'b2') seen.b2++;
      if (typeof d.driverSlot === 'string') seen.textSlot++;
      if (d._deleted) seen.deleted++;
    });
    const s = S.of(crew);
    for (const b of ['b1', 'b2']) {
      const want = oldSeats(crew, b), got = ids(s.bus(b));
      assert.deepStrictEqual(got, want, 'crew ' + JSON.stringify(crew) + ' on ' + b);
    }
  }
  // The crews must hold every kind of record the rule tells apart, or this check proves less than its name says.
  Object.keys(seen).forEach((k) => assert(seen[k] > 200, 'the random crews held too few of ' + k + ' (' + seen[k] + ')'));
});

test('Z2 a person who has left, or whose papers are archived, sits nowhere, though the record keeps the bus', (S) => {
  const s = S.of([P('a', { status: 'archived' }), P('b', { status: 'left', crewRole: 'conductor' }), P('c')]);
  assert.strictEqual(ids(s.bus('b1')).d1, 'c', 'an archived driver took Driver 1');
  assert.strictEqual(s.bus('b1').con, null, 'somebody who has left is the conductor');
  assert.strictEqual(s.where('a'), null, 'an archived person is seated');
});

test('Z3 a record with no crewRole is a driver', (S) => {
  assert.strictEqual(ids(S.of([P('a', { crewRole: undefined })]).bus('b1')).d1, 'a');
});

test('Z4 a seat named is taken; of two naming one seat the lower id keeps it and the other takes the free seat; a third overflows', (S) => {
  const s = S.of([P('z', { driverSlot: 1 }), P('m', { driverSlot: 1 }), P('q'), P('a', { driverSlot: 2 })]);
  assert.deepStrictEqual(ids(s.bus('b1')), { d1: 'm', d2: 'a', con: null }, 'the seats are wrong: ' + JSON.stringify(ids(s.bus('b1'))));
  assert.deepStrictEqual(J(s.bus('b1').over.map((d) => d.id)), ['q', 'z'], 'the overflow is wrong');
  assert.deepStrictEqual(J(s.where('z')), { busId: 'b1', seat: 'over' });
});

test('Z5 the conductor is the first active conductor by id; a second is not the conductor', (S) => {
  const s = S.of([P('k2', { crewRole: 'conductor' }), P('k1', { crewRole: 'conductor' })]);
  assert.strictEqual(ids(s.bus('b1')).con, 'k1');
  assert.deepStrictEqual(J(s.where('k2')), { busId: 'b1', seat: 'over' });
});

test('Z6 a deleted record sits nowhere, and a bus nobody sits on has three empty seats', (S) => {
  const s = S.of([P('a', { _deleted: true })]);
  assert.deepStrictEqual(ids(s.bus('b1')), { d1: null, d2: null, con: null });
  assert.deepStrictEqual(ids(s.bus('nobody')), { d1: null, d2: null, con: null });
});

const MUTANTS = [
  ['archived crew sit again', "return s !== 'left' && s !== 'archived';", "return s !== 'left';", /^Z(1|2) /],
  ['a record with no crewRole is a conductor', "return d && d.crewRole === 'conductor' ? 'conductor' : 'driver';", "return d && d.crewRole === 'driver' ? 'driver' : 'conductor';", /^Z(1|3) /],
  ['the higher id keeps a seat two claim', "var x = String(a.id), y = String(b.id); return x < y ? -1 : x > y ? 1 : 0;", "var x = String(a.id), y = String(b.id); return x < y ? 1 : x > y ? -1 : 0;", /^Z(1|4|5) /],
  ['a driver with no seat named is not seated', "        if (!s.d1) s.d1 = d; else if (!s.d2) s.d2 = d; else s.over.push(d);", "        s.over.push(d);", /^Z(1|3|4) /],
  ['the last conductor is the conductor', "if (!s.con) s.con = d; else s.over.push(d); return;", "s.con = d; return;", /^Z(1|5) /],
  ['a slot stored loosely counts as named', "return d.driverSlot === 1 || d.driverSlot === 2 ? d.driverSlot : 0;", "return Number(d.driverSlot) === 1 || Number(d.driverSlot) === 2 ? Number(d.driverSlot) : 0;", /^Z1 /],
];

function run(S, filter) {
  let red = 0;
  for (const t of QUEUE) {
    if (filter && !filter.test(t.name)) continue;
    try { t.fn(S); if (!filter) console.log('  ok  ' + t.name); } catch (e) {
      red++;
      if (!filter) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message || e).slice(0, 400)); }
    }
  }
  return red;
}

run(seatsFrom(SRC), null);
for (const [what, from, to, which] of MUTANTS) {
  if (SRC.indexOf(from) < 0) { fails++; console.log(' FAIL MUTANT ' + what + ': its text is not in v2/seats.js, so it proves nothing'); continue; }
  const red = run(seatsFrom(SRC.replace(from, to)), which);
  if (red) console.log('  ok  MUTANT must fail: ' + what);
  else { fails++; console.log(' FAIL MUTANT ' + what + ': no check went red'); }
}
console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
