/* The diesel calendar (next/sheets/dieselcal.js): the month's maths, what marks a day, the chosen day, the figures,
 * and what each sheet draws for whom. Spec: saathi-next-diesel-calendar-ui.md sections 5 to 8, checks C1, C7, C8,
 * C10, C11 and C13 (C12 and everything that needs a page is test_next_dieselcal_browser.js).
 * Run: node test_next_dieselcal.js   (plain node, no browser; exits non-zero on any failure) */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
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
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextBusAdmin = require(path.join(NEXT, 'sheets', 'busadmin.js'));
const D = require(path.join(NEXT, 'sheets', 'dieselcal.js'));
const F = global.NextFleet;

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const at = (y, m, d, h) => new Date(y, m - 1, d, h === undefined ? 12 : h).getTime();
const NOW = at(2026, 12, 25, 15);
let n = 0;
const fill = (day, odo, litres, more) => Object.assign({ id: 'f' + (++n), busId: 'b1', at: at(2026, 12, day), odometer: odo, litres: litres || 100, cost: (litres || 100) * 90, full: true }, more || {});
const marksOf = (fills, refused, removed) => D.marks(fills, F.trips(fills), refused || {}, removed || []);

test('C7: every month of 2025 to 2027 has 42 cells, the 1st under its weekday, Sunday first', () => {
  for (let y = 2025; y <= 2027; y++) for (let m = 0; m < 12; m++) {
    const cells = D.cells(y * 12 + m, at(2028, 1, 1));
    assert.strictEqual(cells.length, 42, y + '-' + (m + 1));
    const days = cells.filter(Boolean);
    assert.strictEqual(days.length, new Date(y, m + 1, 0).getDate(), y + '-' + (m + 1) + ' days');
    assert.strictEqual(cells.indexOf(days[0]), new Date(y, m, 1).getDay(), 'the 1st of ' + y + '-' + (m + 1));
    days.forEach((c, i) => { assert.strictEqual(c.day, i + 1); assert.strictEqual(cells.indexOf(c) % 7, new Date(y, m, i + 1).getDay()); });
  }
});

test('C7: a day after today has not come; today is today', () => {
  const days = D.cells(D.monthNo(NOW), NOW).filter(Boolean);
  assert.deepStrictEqual(days.filter((c) => c.future).map((c) => c.day), [26, 27, 28, 29, 30, 31]);
  assert.deepStrictEqual(days.filter((c) => c.today).map((c) => c.key), ['2026-12-25']);
});

test('C8: a lower, a standing and an impossible reading mark their day; part, no reading, first reading and a passed warning do not', () => {
  const marked = (fills) => Object.keys(marksOf(fills).byDay).sort();
  assert.deepStrictEqual(marked([fill(1, 1000), fill(3, 900)]), ['2026-12-03'], 'lower');
  assert.deepStrictEqual(marked([fill(1, 1000), fill(3, 1000)]), ['2026-12-03'], 'did not move');
  assert.deepStrictEqual(marked([fill(1, 1000), fill(3, 9000)]), ['2026-12-03'], 'does not fit');
  assert.deepStrictEqual(marked([fill(1, 1000), fill(3, 1150, 50, { full: false }), fill(5, 1400)]), [], 'first reading and a part fill');
  assert.deepStrictEqual(marked([fill(1, 1000), fill(3, 0, 50, { noKm: true }), fill(5, 1400)]), [], 'no reading');
  assert.deepStrictEqual(marked([fill(1, 1000, 100), fill(3, 1400, 100, { odoBelowLast: 2000, odoAboveNext: 1 })]), [], 'a warning that was passed');
});

test('C8: two fills that look like one mark both; litres 0.2 apart, or one with a reading, do not', () => {
  const pair = (a, b) => { const fills = [fill(1, 1000), a, b]; return { days: marksOf(fills).byDay, copy: marksOf(fills).copy }; };
  let a = fill(4, 1400, 100), b = fill(4, 1400, 100.1), r = pair(a, b);
  assert.ok(r.copy[a.id] && r.copy[b.id] && r.days['2026-12-04'], 'same reading, 0.1 L apart');
  a = fill(4, 0, 100); b = fill(4, 0, 100);
  assert.ok(pair(a, b).copy[a.id], 'neither has a reading');
  a = fill(4, 1400, 100); b = fill(4, 1500, 100);
  assert.ok(!pair(a, b).copy[a.id], 'two readings that differ');
  a = fill(4, 0, 100); b = fill(4, 0, 100.3);
  assert.ok(!pair(a, b).copy[a.id], '0.3 L apart');
  a = fill(4, 1400, 100); b = fill(5, 1400, 100);
  assert.ok(!pair(a, b).copy[a.id], 'two days');
});

test('C8: a save the server refused marks its day, a removed fill too', () => {
  const fills = [fill(1, 1000), fill(3, 1400)];
  const gone = fill(9, 1500, 100, { _deleted: true });
  const m = marksOf(fills, { [fills[1].id]: 'no', [gone.id]: 'no' }, [gone]);
  assert.deepStrictEqual(m.days, ['2026-12-03', '2026-12-09']);
});

test('the month before or after opens on its first day with a fill, else the 1st; this month on today', () => {
  const fills = [Object.assign(fill(1, 10), { at: at(2026, 11, 7) }), Object.assign(fill(1, 10), { at: at(2026, 11, 3) })];
  assert.strictEqual(D.choose(D.monthNo(at(2026, 11, 1)), fills, NOW), '2026-11-03');
  assert.strictEqual(D.choose(D.monthNo(at(2026, 10, 1)), fills, NOW), '2026-10-01');
  assert.strictEqual(D.choose(D.monthNo(NOW), fills, NOW), '2026-12-25');
});

test('Earlier and Later go to the nearest marked day, in any month', () => {
  const days = ['2026-10-30', '2026-12-03', '2026-12-09'];
  assert.strictEqual(D.jump(days, '2026-12-03', -1), '2026-10-30');
  assert.strictEqual(D.jump(days, '2026-12-03', 1), '2026-12-09');
  assert.strictEqual(D.jump(days, '2026-12-05', -1), '2026-12-03');
  assert.strictEqual(D.jump(days, '2026-12-09', 1), null);
  assert.strictEqual(D.jump(days, '2026-10-30', -1), null);
});

test('the keys: a day, a week, the ends of the month, the month before; nothing past today or before the log', () => {
  const start = D.monthNo(at(2026, 11, 1));
  const step = (from, k) => D.step(from, k, NOW, start, []);
  assert.strictEqual(step('2026-12-10', 'ArrowLeft'), '2026-12-09');
  assert.strictEqual(step('2026-12-10', 'ArrowDown'), '2026-12-17');
  assert.strictEqual(step('2026-12-01', 'ArrowUp'), '2026-11-24');
  assert.strictEqual(step('2026-12-10', 'Home'), '2026-12-01');
  assert.strictEqual(step('2026-12-10', 'End'), '2026-12-25');
  assert.strictEqual(step('2026-11-10', 'End'), '2026-11-30');
  assert.strictEqual(step('2026-12-10', 'PageUp'), '2026-11-01');
  assert.strictEqual(step('2026-11-10', 'PageDown'), '2026-12-25');
  assert.strictEqual(step('2026-12-25', 'ArrowRight'), null);
  assert.strictEqual(step('2026-12-20', 'ArrowDown'), null);
  assert.strictEqual(step('2026-11-03', 'ArrowUp'), null);
  assert.strictEqual(step('2026-11-03', 'PageUp'), null);
  assert.strictEqual(step('2026-12-03', 'PageDown'), null);
  assert.strictEqual(step('2026-12-03', 'a'), null);
});

test('the first month of the log is the earliest live fill of any bus, this month with none', () => {
  const f = [Object.assign(fill(1, 1), { at: at(2026, 6, 9), busId: 'b2' }), Object.assign(fill(1, 1), { at: at(2026, 3, 1), _deleted: true }), fill(1, 1)];
  assert.strictEqual(D.logStart(f, NOW), D.monthNo(at(2026, 6, 1)));
  assert.strictEqual(D.logStart([], NOW), D.monthNo(NOW));
});

test('the figures of a month: its fills and rupees, and km/l over the trips that close in it', () => {
  const fills = [Object.assign(fill(1, 700, 100), { at: at(2026, 11, 26) }), Object.assign(fill(1, 1000, 100), { at: at(2026, 11, 28) }), fill(2, 1300, 100), fill(8, 1800, 100), fill(9, 1800, 50)];
  const g = D.figures(fills, F.trips(fills).byBus.b1, D.monthNo(NOW));
  assert.strictEqual(g.n, 3);
  assert.strictEqual(g.litres, 250);
  assert.strictEqual(g.cost, 250 * 90);
  assert.strictEqual(g.kmpl, 800 / 200);
  assert.strictEqual(D.figures(fills, F.trips(fills).byBus.b1, D.monthNo(at(2026, 10, 1))).n, 0);
});

test('what was saved here stands until the cache has it: a record, a move to another bus, a removal', () => {
  const a = fill(1, 1000), b = fill(3, 1400);
  [a, b].forEach((r) => { r.updatedAt = 10; });
  const rows = () => [a, b];
  let over = { [a.id]: { rec: Object.assign({}, a, { litres: 7, updatedAt: 20 }) } };
  assert.strictEqual(D.laid(rows(), 'b1', over)[0].litres, 7);
  over = { [a.id]: { rec: Object.assign({}, a, { busId: 'b2', updatedAt: 20 }) } };
  assert.deepStrictEqual(D.laid(rows(), 'b1', over).map((r) => r.id), [b.id]);
  over = { [a.id]: { gone: true } };
  assert.deepStrictEqual(D.laid(rows(), 'b1', over).map((r) => r.id), [b.id]);
  over = { [a.id]: { rec: Object.assign({}, a, { litres: 7, updatedAt: 20 }) }, [b.id]: { gone: true } };
  D.settle([Object.assign({}, a, { updatedAt: 20 })], over);
  assert.deepStrictEqual(over, {}, 'the cache has caught up with both');
});

/* ---------- what the sheets draw, and for whom ---------- */

function cacheOf(fills) {
  return { fuel: fills, buses: [{ id: 'b1', regNo: 'XX00 AB 0001', model: 'Test Coach' }, { id: 'b2', regNo: 'XX00 AB 0002' }], users: [] };
}
function ctxOf(caps, more) {
  return Object.assign({ user: { id: 'u1' }, now: () => NOW, can: (c) => caps.indexOf(c) >= 0, load: () => Promise.resolve(), arriving: () => '' }, more || {});
}
const shown = (fills, caps, args, extra) => {
  global.S.cache = cacheOf(fills);
  return D.sheets.dieselCal(Object.assign({ busId: 'b1' }, args || {}), ctxOf(caps, extra));
};
const month = () => [fill(1, 1000, 100), fill(8, 1400, 100), fill(8, 0, 40, { noKm: true })];

test('the month draws its figures, the chosen day, its dots and marks', () => {
  const h = shown([fill(1, 1000, 100), fill(8, 1400, 100), fill(10, 900, 100)], ['editFuelFill', 'money'], { at: at(2026, 12, 10) }).body;
  assert.ok(/3 fills · 300 L · [\d.]+ km\/l · <span data-control="cal-rupees">₹27,000<\/span>/.test(h), 'figures: ' + (/<p class="dc-fig">.*?<\/p>/.exec(h) || [''])[0]);
  assert.strictEqual((h.match(/class="dc-d[ "]/g) || []).length, 31);
  assert.strictEqual((h.match(/class="dc-blank"/g) || []).length, 11);
  assert.ok(/dc-d dc-has dc-mark dc-sel" data-act="dcDay" data-args="2026-12-10" tabindex="0"/.test(h), 'the day of `at` is chosen and marked');
  assert.ok(h.indexOf('Reading lower than on 8 Dec: 1,400 km') > 0, 'the trip says what it ran from');
  assert.ok(h.indexOf('1 day to check') > 0);
  assert.ok(/data-act="dcMonth" data-args="1"[^>]*aria-disabled="true" data-why="The next month has not started\."/.test(h));
});

test('C11: without money no rupees in the figures; without editFuelFill neither sheet opens, and no row leads there', () => {
  const h = shown(month(), ['editFuelFill']).body;
  assert.ok(h.indexOf('cal-rupees') < 0 && /class="dc-fig">3 fills/.test(h), 'no rupees in the figures line');
  [D.sheets.dieselCal({ busId: 'b1' }, ctxOf(['money', 'addFuel'])), D.sheets.dieselBus({}, ctxOf(['addFuel']))].forEach((spec) => {
    assert.ok(spec.body.indexOf('You cannot open this') >= 0 && spec.body.indexOf('dcDay') < 0 && spec.body.indexOf('dcBus') < 0, spec.body.slice(0, 200));
  });
  const form = App.registry().sheets.fuelEntry({ from: 'calendar', busId: 'b1', day: '2026-12-01' }, ctxOf(['addFuel']));
  assert.ok(form.body.indexOf('n4-lit') < 0, 'the calendar\'s form is for who may correct');
  ['fuelTop', 'busTop'].forEach((slot) => {
    const rows = (caps) => App.slotRows(slot, ctxOf(caps), { id: 'b1' }).join('');
    assert.ok(rows(['editFuelFill']).indexOf('Diesel calendar') >= 0, slot);
    assert.ok(rows(['addFuel', 'money']).indexOf('Diesel calendar') < 0, slot + ' without the capability');
  });
});

test('a bus that is not on the register is said so, and no month is drawn', () => {
  global.S.cache = cacheOf(month());
  const gone = D.sheets.dieselCal({ busId: 'nope' }, ctxOf(['editFuelFill']));
  assert.ok(gone.body.indexOf('not on the register') > 0 && gone.body.indexOf('dcDay') < 0);
});

test('while the fills are arriving a day is not called empty, and Add waits', () => {
  const h = shown([], ['editFuelFill'], {}, { arriving: () => 'Loading' }).body;
  assert.ok(h.indexOf('Fills are still arriving. This day may not be empty.') > 0);
  assert.ok(/data-act="dcAdd"[^>]*aria-disabled="true"/.test(h) && h.indexOf('Wait until all the fills have arrived.') > 0);
});

test('C10: Put back writes _deleted false, the key present, on the fill as the device holds it now', async () => {
  const held = { id: 'x', busId: 'b1', at: 1, litres: 5, _deleted: true };
  const writes = [], seen = [];
  global.DB = { _rawGet: async () => Object.assign({}, held, { litres: 6 }) };
  const ctx = { write: async (store, obj, o) => { writes.push([store, obj]); o.early(obj); return obj; } };
  try {
    await D.putBack(ctx, held, (r) => seen.push(r));
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0][0], 'fuel');
    assert.ok(Object.prototype.hasOwnProperty.call(writes[0][1], '_deleted') && writes[0][1]._deleted === false, JSON.stringify(writes[0][1]));
    assert.strictEqual(writes[0][1].litres, 6, 'the record read now, not the one drawn');
    assert.strictEqual(seen.length, 1);
    /* one already put back elsewhere is not written over */
    global.DB = { _rawGet: async () => ({ id: 'x', litres: 9 }) };
    await D.putBack(ctx, held, (r) => seen.push(r));
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(seen[1].litres, 9);
  } finally { delete global.DB; }
});

test('the fill form from a day is diesel on a fixed bus, from the first day of the log to today, with the bill line above Save', () => {
  global.S.cache = cacheOf(month());
  const was = global.NextBusAdmin.billLine, asked = [];
  global.NextBusAdmin.billLine = (ctx, list) => { asked.push(list); return '<p class="k-foot">THE BILL</p>'; };
  global.NextDieselCal = D;
  try {
    const spec = App.registry().sheets.fuelEntry({ from: 'calendar', busId: 'b1', day: '2026-12-03', page: true }, ctxOf(['addFuel', 'editFuelFill']));
    const h = spec.body;
    assert.strictEqual(spec.page, true);
    assert.ok(h.indexOf('data-act="n4Kind"') < 0 && h.indexOf('data-act="n4PickBus"') < 0 && h.indexOf('XX00 AB 0001') > 0, 'diesel, this bus, fixed');
    assert.ok(/id="n4-day"[^>]*value="2026-12-03"[^>]*min="2026-12-01" max="2026-12-25"/.test(h), (/<input[^>]*n4-day[^>]*>/.exec(h) || [''])[0]);
    assert.ok(/id="n4-odo"[^>]*value="1000"/.test(h), 'the reading of the fill before that day, not the highest');
    assert.ok(h.indexOf('THE BILL') > 0 && h.indexOf('THE BILL') < h.indexOf('data-act="n4Save"'), 'the line above Save');
    assert.strictEqual(asked[0][0].busId, 'b1');
    delete global.NextBusAdmin.billLine;
    assert.ok(App.registry().sheets.fuelEntry({ from: 'calendar', busId: 'b1', day: '2026-12-03' }, ctxOf(['addFuel', 'editFuelFill'])).body.indexOf('dc-bill') > 0, 'and it stands without that function');
  } finally { global.NextBusAdmin.billLine = was; delete global.NextDieselCal; }
});

test('C13: every word of the calendar has English and Hindi and no emoji', () => {
  /* the correction form's are in busadmin.js, under the same prefix */
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'dieselcal.js'), 'utf8') + fs.readFileSync(path.join(NEXT, 'sheets', 'busadmin.js'), 'utf8');
  const ids = src.match(/^ +(dc\w+|adPl_diesel\w+): \{/gm).map((x) => x.trim().replace(/:.*/, ''));
  assert.ok(ids.length > 80 && ids.indexOf('dcBill') >= 0, ids.length);
  ids.forEach((id) => {
    const w = W.all()[id];
    assert.ok(w && w.en && w.hi, id + ' needs both');
    assert.ok(!/[\u{1F000}-\u{1FAFF}\u2600-\u27BF]/u.test(w.en + w.hi), id + ' has a symbol');
  });
});

test('C1: dieselcal.css has tokens only: no hex, no rgba(), no inset shorthand', () => {
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'dieselcal.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|(^|[\s;{])inset\s*:/.test(css));
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ok   ' + t.name); }
    catch (e) { failed++; console.log('  FAIL ' + t.name + '\n       ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n       ')); }
  }
  console.log('\n' + (tests.length - failed) + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
