/* Tests for slice S9 of saathi-next-owner-yes: next/sheets/company.js (By company billing: byCompany, companyBill,
 * busCompany, the moneyMore and busTop slot rows) and the moneyMore host in next/screens/money.js.
 * Run: node test_next_s9.js   (plain node, no browser; exits non-zero on any failure)
 *
 * The claims, on one fixture (November 2026 as the period, the garage's own cache, fuel present to prove it is ignored):
 *   - grouping is trim + case-fold, labelled with the earliest-created bus's spelling
 *   - the basis is repairs + fuel + AdBlue (owner's answer, 7 Dec): a fuel or AdBlue fill moves its company's figure, a fill
 *     outside the period or on another bus does not, and a fill with no rupee, litre or date figure withholds the company
 *   - a company with one bus that could not be totalled is WITHHELD (null), never a smaller number, and it is counted
 *   - ranking: totalled by amount, withheld after, then "No company recorded"; shares are whole percents of the fleet
 *   - the bill text is fixed English, ASCII but for the rupee sign, no symbol or bullet even when a problem carries one,
 *     a problem is cut at 60, and a withheld company or the no-company group has no bill text and no Copy button
 *   - Copy bill: share sheet when there is one (AbortError says nothing), clipboard otherwise, the fallback box on refusal
 *   - setting a company re-reads the bus from IndexedDB, changes only `company`, keeps an existing spelling
 *   - the moneyMore row shows to the owner and the supervisor only, carries Money's period, and a tap in the supervisor's
 *     Money segment (Money.wire + a handler of the host's own on the same element) opens the sheet ONCE
 *   - every co word has English and Hindi, every sheet has its adPl_ label, no emoji / hex / inset in the files
 *   - the days on the bill's screen are in the language of the app, in the text that goes out they stay English
 * and of Money's own sheets, here because test_next_owner.js is red for another reason and a red suite cannot go red:
 *   - what is listed under Trip cash says what each expense was for, as every app writes it (`cat`), in both languages
 *   - while the first copy of the records is arriving, Today, Inbox, Money and Money's lists give no figure, no count and no
 *     "nothing": what has come is drawn, and none of it that the rest could still contradict
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e && e.message).split('\n').slice(0, 6).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
['fmt', 'night', 'odo', 'cost', 'outside', 'seats', 'caps'].forEach((n) => { global[{ fmt: 'fmt', night: 'Night', odo: 'Odo', cost: 'Cost', outside: 'Outside', seats: 'Seats', caps: 'Caps' }[n]] = require(path.join(V2, n + '.js')); });
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));
global.NextMoney = require(path.join(NEXT, 'screens', 'money.js'));
global.NextChallan = require(path.join(NEXT, 'sheets', 'challan.js'));     // the plates Money's Challans matches by
global.NextTripCash = require(path.join(NEXT, 'sheets', 'tripcash.js'));   // the sheet Money's Trip cash row opens
global.NextFleet = require(path.join(NEXT, 'screens', 'fleet.js'));
global.NextInbox = require(path.join(NEXT, 'screens', 'inbox.js'));
const CO = require(path.join(NEXT, 'sheets', 'company.js'));
const first = require('./next_first_copy.js');

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const at = (y, m, d) => new Date(y, m, d, 10, 0).getTime();
const clone = (o) => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

/* ------------------------------------------------------------------ fixture */

function card(id, busId, date, problem, o) {
  return Object.assign({ id, busId, problem, status: 'done', jobDate: date, labourHours: 0, externalCost: 0, partsUsed: [], createdAt: at(2026, 10, 1), updatedAt: at(2026, 10, 1) }, o || {});
}
function fixture() {
  const buses = [
    { id: 'b1', regNo: 'RJ14 PB 8117', company: 'Rathore Travels', createdAt: 1 },
    { id: 'b2', regNo: 'RJ14 PB 9021', company: '  rathore   TRAVELS ', createdAt: 2 },
    { id: 'b3', regNo: 'RJ14 PB 7001', company: 'Sharma', createdAt: 3 },
    { id: 'b4', regNo: 'RJ14 PB 7002', company: '', createdAt: 4 },
    { id: 'b5', regNo: 'RJ14 PB 7003', company: 'Gupta', createdAt: 5 },
    { id: 'b6', regNo: 'RJ14 PB 7004', company: 'Sharma', createdAt: 6 }
  ];
  const long = 'AC repair ' + 'x'.repeat(70);
  const jobcards = [
    card('j1', 'b1', '2026-11-03', 'Clutch plate replaced', { labourHours: 2.5, partsUsed: [{ partId: 'p1', qty: 1, cost: 4000 }] }),   // 4000 + 250
    card('j2', 'b1', '2026-11-18', 'Brake shoes', { partsUsed: [{ partId: 'p2', qty: 4, cost: 5000 }], externalCost: 550 }),            // 5550
    card('j3', 'b2', '2026-11-10', 'Gearbox oil', { labourHours: 2, partsUsed: [{ partId: 'p3', qty: 1, cost: 800 }] }),                // 1000
    card('j4', 'b3', '2026-11-12', long + ' ☀ • wiper', { partsUsed: [{ partId: 'p4', qty: 1, cost: 3000 }] }),               // 3000
    card('j5', 'b4', '2026-11-14', 'Wiper', { partsUsed: [{ partId: 'p5', qty: 1, cost: 1500 }] }),                                    // 1500
    card('j6', 'b5', '2026-11-15', 'Radiator', { partsUsed: [{ partId: 'p6', qty: 1, cost: null }] }),             // a part with no price: not totalled
    card('j7', 'b1', '2026-10-30', 'October job, outside the period', { partsUsed: [{ partId: 'p7', qty: 1, cost: 777 }] })
  ];
  const fuel = [
    { id: 'f1', busId: 'b1', at: at(2026, 10, 5), cost: 9999, litres: 100, odometer: 1000 },
    { id: 'f2', busId: 'b1', at: at(2026, 9, 28), cost: 5555, litres: 60, odometer: 900 }     // October: outside the period
  ];
  const def = [{ id: 'd1', busId: 'b1', at: at(2026, 10, 9), cost: 700, litres: 11.5, odometer: 1100 }];
  return {
    buses, jobcards, fuel, def, ledger: [], trips: [], incidents: [], components: [], purchases: [], challans: [],
    meta: [{ id: 'garage', key: 'garage', biz: 'Mahalaxmi Travels', labourRate: 100 }]
  };
}
function env(role, seed) {
  const cache = clone(seed || fixture());
  const db = { buses: new Map(cache.buses.map((b) => [b.id, clone(b)])) };
  const log = [];
  global.DB = {
    get: async (s, id) => clone(db[s].get(id)),
    put: async (s, o) => { log.push(['put', s, o.id]); db[s].set(o.id, clone(o)); return o; }
  };
  global.Sync = { pendingIds: () => [] };
  global.S.cache = cache;
  const opened = [];
  const ctx = {
    user: { id: 'u-' + role, role }, role, desk: false,
    can: (c) => Caps.can(role, c),
    rows: (s) => global.S.cache[s] || [],
    now: () => NOW,
    load: async () => {},
    write: async (s, o) => { await global.DB.put(s, o); global.S.cache[s] = [...db[s].values()].map(clone); return o; },
    open: (n, a) => { opened.push([n, a]); }, redraw: () => {}, go: () => {}
  };
  return { ctx, db, log, opened };
}
const Billing = (period) => CO.billing(global.S.cache, period || 'last', NOW, NextMoney);

/* ------------------------------------------------------------------ words, files */

test('every co word and adPl_ label has English and Hindi; no symbol, hex colour or inset in the files', () => {
  const all = W.all();
  const ids = Object.keys(all).filter((k) => /^co[A-Z]/.test(k));
  assert(ids.length >= 40, 'only ' + ids.length + ' co words');
  ids.concat(['adPl_byCompany', 'adPl_companyBill', 'adPl_busCompany']).forEach((id) => {
    assert(all[id] && all[id].en && all[id].hi, id + ' lacks English or Hindi');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(all[id].en + all[id].hi), id + ' has a symbol character');
  });
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'company.js'), 'utf8');
  assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(src), 'company.js carries an emoji or symbol character');
  assert(!/v2\/screens|v2\/ui|require\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'company.js requires or names a v2 screen');
  const css = fs.readFileSync(path.join(NEXT, 'sheets', 'company.css'), 'utf8');
  assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|\binset\s*:/.test(css), 'company.css has a hex colour, rgba(), oklch, color-mix or inset');
});

test('the three sheets are defined and declare their caps; the busTop and moneyMore rows are in the registry', () => {
  const reg = App.registry(), ctl = App.controls();
  ['byCompany', 'companyBill', 'busCompany'].forEach((n) => assert.strictEqual(typeof reg.sheets[n], 'function', n));
  assert(ctl.byCompany.viewCompanyBilling && ctl.companyBill.viewCompanyBilling, 'viewCompanyBilling');
  assert(ctl.busCompany.addBus, 'addBus');
});

/* ------------------------------------------------------------------ grouping and the basis */

test('grouping: trim + case-fold into one company, labelled by the earliest-created bus, blanks apart', () => {
  const e = env('owner');
  const g = CO.grouping(e.ctx.rows('buses'));
  assert.deepStrictEqual(g.list.map((x) => [x.label, x.buses.length]), [['Rathore Travels', 2], ['Sharma', 2], ['Gupta', 1]]);
  assert.strictEqual(g.none.length, 1);
  // the label is the earliest bus's, even when the later one is listed first
  const rev = CO.grouping(e.ctx.rows('buses').slice().reverse());
  assert.strictEqual(rev.list.filter((x) => x.key === 'rathore travels')[0].label, 'Rathore Travels');
});

test('billing: repairs + fuel + AdBlue, the rows, the shares, the fleet figure; the October fill is out', () => {
  const e = env('owner');
  const b = Billing('last');
  const row = (l) => b.rows.filter((r) => r.label === l)[0];
  assert.strictEqual(row('Rathore Travels').total, 21499, 'Rathore: repairs 10800 + fuel 9999 + AdBlue 700, no October card or fill');
  const r1 = row('Rathore Travels').buses.find((x) => x.busId === 'b1');
  assert.deepStrictEqual([r1.repair, r1.fuel.cost, r1.fuel.litres, r1.def.cost, r1.def.litres], [9800, 9999, 100, 700, 11.5]);
  assert.strictEqual(row('Sharma').total, 3000, 'Sharma has a bus with no repairs: that is a zero, not a gap');
  assert.strictEqual(b.none.total, 1500);
  assert.strictEqual(b.fleet, 25999);
  assert.strictEqual(row('Rathore Travels').share, 83);
  assert.strictEqual(row('Sharma').share, 12);
  assert.strictEqual(b.none.share, 6);
  assert.strictEqual(row('Sharma').n, 2);
  e.ctx.rows('fuel')[0].cost = 1;   // the fuel cost is in the figure now
  assert.strictEqual(Billing('last').rows.filter((r) => r.label === 'Rathore Travels')[0].total, 11501);
  e.ctx.rows('fuel').push({ id: 'f9', busId: 'b3', at: at(2026, 10, 6), cost: 400, litres: 5, odometer: 1 });
  assert.strictEqual(Billing('last').rows.filter((r) => r.label === 'Sharma')[0].total, 3400, 'a fill on a bus of the company counts');
  e.ctx.rows('def').push({ id: 'd9', busId: 'b3', at: at(2026, 10, 6), cost: 100, litres: 2 });
  assert.strictEqual(Billing('last').rows.filter((r) => r.label === 'Sharma')[0].total, 3500);
});

test('billing: a fuel or AdBlue fill with no cost, no litres or no date withholds the company, never a smaller figure', () => {
  [['fuel', { cost: null }], ['fuel', { litres: undefined }], ['def', { at: undefined }], ['def', { cost: 'x' }]].forEach((c) => {
    const e = env('owner');
    Object.assign(e.ctx.rows(c[0])[0], c[1]);
    const row = Billing('last').rows.filter((r) => r.label === 'Rathore Travels')[0];
    assert.strictEqual(row.total, null, JSON.stringify(c) + ' must withhold');
    assert.strictEqual(row.complete, false);
  });
  const e = env('owner');
  e.ctx.rows('def')[0].busId = 'b9';   // another bus's fill: not ours, nothing withheld
  assert.strictEqual(Billing('last').rows.filter((r) => r.label === 'Rathore Travels')[0].total, 20799);
});

test('billing: a company with an untotalled bus is withheld (null), counted, ranked after the totalled, and out of the shares', () => {
  env('owner');
  const b = Billing('last');
  assert.deepStrictEqual(b.rows.map((r) => r.label), ['Rathore Travels', 'Sharma', 'Gupta']);
  const g = b.rows[2];
  assert.strictEqual(g.total, null);
  assert.strictEqual(g.complete, false);
  assert.strictEqual(g.share, null);
  assert.strictEqual(b.incomplete, 1);
  assert.strictEqual(b.fleet, 25999, 'the withheld bus adds nothing to the fleet figure');
  // a bus whose one card is untotalled must not drag a SECOND bus of its company down to a smaller figure either
  const e2 = env('owner');
  e2.ctx.rows('buses').find((x) => x.id === 'b6').company = 'Gupta';
  const b2 = Billing('last');
  assert.strictEqual(b2.rows.filter((r) => r.label === 'Gupta')[0].total, null, 'still null with a totalled second bus');
});

test('billing: nothing recorded in the period is "any: false", and every bus blank is one no-company row', () => {
  const e = env('owner');
  e.ctx.rows('jobcards').length = 0; e.ctx.rows('fuel').length = 0; e.ctx.rows('def').length = 0;
  const b = Billing('last');
  assert.strictEqual(b.any, false);
  const e2 = env('owner');
  e2.ctx.rows('buses').forEach((x) => { x.company = ''; });
  const b2 = Billing('last');
  assert.strictEqual(b2.rows.length, 0);
  assert.strictEqual(b2.none.n, 6);
});

test('billing: a store not read yet gives no figures, only the names of what is missing', () => {
  const e = env('owner');
  delete global.S.cache.ledger;
  const b = Billing('last');
  assert.deepStrictEqual(b.missing, ['ledger']);
  assert.strictEqual(b.rows.length, 0);
  void e;
});

/* a window whose start is no date reached W.t('kitMon' + NaN), an unregistered word, and threw (client sweep, L1) */
test('periodName: a month window whose start is no date names no month and never throws (L1)', () => {
  let name;
  assert.doesNotThrow(() => { name = CO.periodName('this', { from: NaN, to: NaN }); });
  assert.ok(!/NaN|undefined|Invalid/.test(name), JSON.stringify(name));
  assert.strictEqual(CO.periodName('last', { from: new Date(2026, 10, 1).getTime(), to: new Date(2026, 10, 30).getTime() }), W.t('coMonth', [W.t('kitMon10'), 2026]));
});

test('percent: under one percent is "<1%", zero is zero', () => {
  assert.strictEqual(CO.percent(1, 1000), -1);
  assert.strictEqual(CO.percent(0, 1000), 0);
  assert.strictEqual(CO.percent(500, 1000), 50);
});

/* ------------------------------------------------------------------ the bill and its text */

test('companyBill: cards in the period only, oldest first, with the parts of each; the bus total is the sum', () => {
  env('owner');
  const x = CO.bill(global.S.cache, 'last', NOW, 'rathore travels', NextMoney);
  const b1 = x.buses.find((b) => b.busId === 'b1');
  assert.deepStrictEqual(b1.cards.map((c) => [c.problem, c.total]), [['Clutch plate replaced', 4250], ['Brake shoes', 5550]]);
  assert.strictEqual(b1.repair, 9800);
  assert.strictEqual(b1.total, 20499, 'repairs 9800 + fuel 9999 + AdBlue 700');
  assert.strictEqual(b1.other, 0);
  assert.strictEqual(x.group.total, 21499);
});

test('billText: fixed English, the exact lines, ASCII but for the rupee sign, a problem cut at 60 with no symbol or bullet', () => {
  env('owner');
  const x = CO.bill(global.S.cache, 'last', NOW, 'rathore travels', NextMoney);
  const text = CO.billText({ biz: 'Mahalaxmi Travels', company: x.group.label, period: 'last', win: x.win, buses: x.buses });
  assert.strictEqual(text, [
    'Mahalaxmi Travels',
    'Bill for Rathore Travels',
    'November 2026: 1 Nov 2026 to 30 Nov 2026',
    '',
    'RJ14 PB 8117',
    '- 03 Nov Clutch plate replaced: ₹4,250',
    '- 18 Nov Brake shoes: ₹5,550',
    'Repairs: ₹9,800',
    'Fuel: 100 L, ₹9,999',
    'AdBlue: 11.5 L, ₹700',
    'Bus total: ₹20,499',
    '',
    'RJ14 PB 9021',
    '- 10 Nov Gearbox oil: ₹1,000',
    'Bus total: ₹1,000',
    '',
    'Repairs ₹10,800, fuel ₹9,999, AdBlue ₹700',
    'Total: ₹21,499 for 2 buses, 3 job cards'
  ].join('\n'));
  const y = CO.bill(global.S.cache, 'last', NOW, 'sharma', NextMoney);
  const t2 = CO.billText({ biz: '', company: y.group.label, period: 'last', win: y.win, buses: y.buses });
  assert(!/[☀-➿•]/.test(t2), 'a symbol or bullet reached the text');
  assert(/^Bill for Sharma\n/.test(t2), 'no business line when there is no business name');
  const line = t2.split('\n').filter((l) => /AC repair/.test(l))[0];
  const prob = line.replace(/^- \d\d \w+ /, '').replace(/: ₹3,000$/, '');
  assert.strictEqual(prob.length, 63, 'cut at 60 plus "..."');
  assert(/\.\.\.$/.test(prob));
  assert(!/[^\x00-\x7F₹]/.test(t2), 'non-ASCII outside the rupee sign');
});

test('a year-crossing period writes the year on each date; the withheld company has no text', () => {
  const win = { from: new Date(2026, 9, 1).getTime(), to: new Date(2027, 0, 5).getTime() };
  const buses = [{ busId: 'b', reg: 'X 1', total: 100, complete: true, other: 0, cards: [{ day: '2026-12-30', problem: 'A', total: 100 }] }];
  const t = CO.billText({ biz: 'B', company: 'C', period: 'm3', win, buses });
  assert(/- 30 Dec 2026 A: ₹100/.test(t) && /Last 3 months: 1 Oct 2026 to 5 Jan 2027/.test(t), t);
  buses[0].complete = false;
  assert.strictEqual(CO.billText({ biz: 'B', company: 'C', period: 'm3', win, buses }), null);
});

test('companyBill sheet: Copy bill only for a company with every bus totalled; not for Gupta, not for no-company', () => {
  const e = env('owner');
  const spec = (key) => CO.sheets.companyBill({ key, period: 'last' }, e.ctx);
  assert(spec('rathore travels').actions && /coCopy/.test(spec('rathore travels').actions.join('')), 'Rathore has Copy bill');
  assert.strictEqual(spec('gupta').actions, undefined, 'withheld company: no Copy');
  assert.strictEqual(spec('').actions, undefined, 'no-company bill: no Copy');
  assert(/Not totalled/.test(spec('gupta').body), 'the withheld bill says so');
  const rb = spec('rathore travels').body;
  assert(/Fuel/.test(rb) && /100 L/.test(rb) && /₹9,999/.test(rb) && /AdBlue/.test(rb) && /11\.5 L/.test(rb) && /₹20,499/.test(rb), 'fuel and AdBlue are their own rows with litres and rupees');
  const e2 = env('owner'); e2.ctx.rows('def')[0].cost = null;
  const wb = CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e2.ctx);
  assert(wb.actions === undefined && /Not totalled/.test(wb.body), 'an AdBlue fill with no cost withholds the bill and its Copy');
  assert.strictEqual(spec('').title, 'No company recorded');
  assert(/RJ14 PB 7001/.test(spec('sharma').body) && /1 bus had no costs/.test(spec('sharma').body));
  const locked = CO.sheets.companyBill({ key: 'sharma', period: 'last' }, env('mechanic').ctx);
  assert(/cannot open/.test(locked.body) && !locked.actions, 'a login without the cap gets the lock');
});

/* The sheet drew the days of the text it copies, "03 Nov 2026" with the app in Hindi (review, 22 Dec 2026). */
test('companyBill sheet: the days are the app\'s own, in its language, and the text that goes out keeps its English', () => {
  const e = env('owner');
  const DAYS = { en: ['3 Nov 2026', '10 Nov 2026', '18 Nov 2026'], hi: ['3 नव॰ 2026', '10 नव॰ 2026', '18 नव॰ 2026'] };
  Object.keys(DAYS).forEach((lang) => {
    W.setLang(lang);
    try {
      const html = CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e.ctx).body;
      const drawn = [...html.matchAll(/<span class="sh-wrap">([^·<]*) · /g)].map((m) => m[1]);
      assert.deepStrictEqual(drawn.sort((a, b) => parseInt(a, 10) - parseInt(b, 10)), DAYS[lang], lang);
      const x = CO.bill(global.S.cache, 'last', NOW, 'rathore travels', NextMoney);
      const text = CO.billText({ biz: 'B', company: x.group.label, period: 'last', win: x.win, buses: x.buses });
      assert(/\n- 03 Nov Clutch plate replaced: /.test(text) && !/नव॰/.test(text), lang + ': ' + text);
    } finally { W.setLang('en'); }
  });
});

test('byCompany sheet: the ranked rows, the foot that names the basis, the untotalled-buses group, the lock', () => {
  const e = env('owner');
  const s = CO.sheets.byCompany({ period: 'last' }, e.ctx);
  const html = s.body;
  assert(html.indexOf('Rathore Travels') < html.indexOf('Sharma') && html.indexOf('Sharma') < html.indexOf('Gupta') && html.indexOf('Gupta') < html.indexOf('No company recorded (1 bus)'));
  assert(/₹21,499/.test(html) && /83% of all bills/.test(html) && /2 buses/.test(html));
  assert(/1 bus could not be totalled/.test(html));
  assert(/Repairs \(parts, labour, outside work\), fuel and AdBlue/.test(html));
  assert.strictEqual(s.sub, 'Nov 2026');
  assert(/cannot open/.test(CO.sheets.byCompany({ period: 'last' }, env('store').ctx).body));
});

/* ------------------------------------------------------------------ Copy bill */

function fakeSheet(spec) {
  const listeners = [], nodes = {};
  const label = { textContent: 'Copy bill' };
  const el = {
    addEventListener: (t, f) => listeners.push([t, f]),
    contains: () => true,
    querySelector: (sel) => (/coCopy.*span/.test(sel) ? label : (sel === '#co-text' ? nodes.ta || null : null))
  };
  const h = { el, update: (html) => { h.html = html; if (/co-text/.test(html)) nodes.ta = { focus() { h.focused = true; }, select() { h.selected = true; } }; }, close() {} };
  spec.onOpen(h);
  const tap = (act) => {
    const btn = { getAttribute: (n) => (n === 'data-act' ? act : null), parentElement: null, args: undefined };
    listeners.filter((l) => l[0] === 'click').forEach((l) => l[1]({ target: { closest: () => btn } }));
  };
  return { h, label, tap };
}
function withNav(nav, fn) {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true, writable: true });
  const toasts = [], realToast = Kit.toast;
  Kit.toast = (t) => toasts.push(t);
  const reset = () => { Kit.toast = realToast; if (had) Object.defineProperty(globalThis, 'navigator', had); else delete globalThis.navigator; };
  return Promise.resolve().then(() => fn(toasts)).then((r) => { reset(); return r; }, (e) => { reset(); throw e; });
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test('Copy bill: the share sheet when there is one, and the person cancelling says nothing and copies nothing', async () => {
  const e = env('owner');
  const shared = [], clip = [];
  await withNav({ share: async (o) => { shared.push(o); }, clipboard: { writeText: async (t) => { clip.push(t); } } }, async (toasts) => {
    const f = fakeSheet(CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e.ctx));
    f.tap('coCopy'); await tick();
    assert.strictEqual(shared.length, 1);
    assert.strictEqual(shared[0].title, 'Bill: Rathore Travels');
    assert(/^Mahalaxmi Travels\nBill for Rathore Travels/.test(shared[0].text));
    assert.strictEqual(clip.length, 0);
    assert.strictEqual(toasts.length, 0, 'the share sheet was the feedback');
    W.setLang('hi');
    try { f.tap('coCopy'); await tick(); } finally { W.setLang('en'); }
    assert.strictEqual(shared[1].title, 'बिल: Rathore Travels', 'the title in the person\'s language');
  });
  const clip2 = [];
  await withNav({ share: async () => { const x = new Error('cancelled'); x.name = 'AbortError'; throw x; }, clipboard: { writeText: async (t) => { clip2.push(t); } } }, async (toasts) => {
    const f = fakeSheet(CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e.ctx));
    f.tap('coCopy'); await tick();
    assert.strictEqual(clip2.length, 0, 'AbortError must not fall through to the clipboard');
    assert.strictEqual(toasts.length, 0);
  });
});

test('Copy bill: the clipboard otherwise ("Copied", toast), and a refused clipboard draws the select-it-all box', async () => {
  const e = env('owner');
  const clip = [];
  await withNav({ clipboard: { writeText: async (t) => { clip.push(t); } } }, async (toasts) => {
    const f = fakeSheet(CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e.ctx));
    f.tap('coCopy'); await tick();
    assert.strictEqual(clip.length, 1);
    assert.strictEqual(f.label.textContent, 'Copied');
    assert.deepStrictEqual(toasts, ['Bill copied. Paste it in WhatsApp.']);
  });
  await withNav({ clipboard: { writeText: async () => { throw new Error('denied'); } } }, async (toasts) => {
    const f = fakeSheet(CO.sheets.companyBill({ key: 'rathore travels', period: 'last' }, e.ctx));
    f.tap('coCopy'); await tick();
    assert(/<textarea[^>]*readonly/.test(f.h.html) && /Select it all and copy\./.test(f.h.html), 'fallback box drawn');
    assert(f.h.focused && f.h.selected, 'focused and selected');
    assert.strictEqual(toasts.length, 0);
  });
});

/* ------------------------------------------------------------------ setting a company */

test('busCompany: re-reads the bus from IndexedDB, changes company only, keeps an existing spelling, empty clears', async () => {
  const e = env('owner');
  // IndexedDB moved on after the cache was read: the model changed
  const row = await global.DB.get('buses', 'b4'); row.model = 'Volvo 9400'; e.db.buses.set('b4', row);
  const r = await CO.doSaveCompany(e.ctx, { busId: 'b4', value: ' sharma ' });
  assert.strictEqual(r.value, 'Sharma');
  assert.strictEqual(r.existing, 'Sharma');
  const after = await global.DB.get('buses', 'b4');
  assert.strictEqual(after.company, 'Sharma');
  assert.strictEqual(after.model, 'Volvo 9400', 'a field the cache did not have survived: the row was re-read');
  assert.strictEqual(after.regNo, 'RJ14 PB 7002');
  const n = await CO.doSaveCompany(e.ctx, { busId: 'b4', value: 'Brand New Co' });
  assert.strictEqual(n.value, 'Brand New Co');
  assert.strictEqual(n.existing, null);
  const c = await CO.doSaveCompany(e.ctx, { busId: 'b4', value: '   ' });
  assert.strictEqual((await global.DB.get('buses', 'b4')).company, '');
  assert.strictEqual(c.value, '');
  await assert.rejects(CO.doSaveCompany(e.ctx, { busId: 'nope', value: 'X' }));
});

test('busCompany sheet: needs addBus, draws the datalist A-Z, and Save starts disabled with "No change yet"', () => {
  const e = env('owner');
  const s = CO.sheets.busCompany({ busId: 'b1' }, e.ctx);
  assert(/list="co-names"/.test(s.body) && /maxlength="60"/.test(s.body));
  const opts = [...s.body.matchAll(/<option value="([^"]*)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(opts, ['Gupta', 'Rathore Travels', 'Sharma']);
  assert(/aria-disabled="true"/.test(s.actions.join('')) && /No change yet/.test(s.actions.join('')));
  assert(/cannot open/.test(CO.sheets.busCompany({ busId: 'b1' }, env('supervisor').ctx).body) === false, 'the supervisor holds addBus');
  assert(/cannot open/.test(CO.sheets.busCompany({ busId: 'b1' }, env('mechanic').ctx).body));
});

/* ------------------------------------------------------------------ slots */

test('slot rows: By company to the owner and the supervisor only, Money\'s period in its args; busTop Company row per addBus', () => {
  const rowsOf = (role, slot, rec) => { const e = env(role); return App.slotRows(slot, e.ctx, rec).join(''); };
  ['owner', 'supervisor'].forEach((r) => assert(/By company/.test(rowsOf(r, 'moneyMore')), r));
  ['store', 'mechanic', 'crewmanager', 'office'].forEach((r) => assert(!/By company/.test(rowsOf(r, 'moneyMore')), r + ' must not see By company'));
  NextMoney._state.period = 'last';
  const html = rowsOf('owner', 'moneyMore');
  assert(/data-args="[^"]*&quot;period&quot;:&quot;last&quot;|data-args="\{[^"]*last/.test(html), html);
  NextMoney._state.period = 'this';
  const bus = { id: 'b1', company: 'Rathore Travels' }, none = { id: 'b4', company: '' };
  assert(/Company/.test(rowsOf('owner', 'busTop', bus)) && /Rathore Travels/.test(rowsOf('owner', 'busTop', bus)));
  assert(/Not recorded/.test(rowsOf('supervisor', 'busTop', none)));
  assert(!/Not recorded/.test(rowsOf('mechanic', 'busTop', none)));
});

test('Money draws the row in its lower group (owner tab and the supervisor\'s segment: the same body), once all of it is read', async () => {
  for (const r of ['owner', 'supervisor']) {
    const e = env(r);
    /* the claims are not in memory yet: what stands at the foot waits for them, or it goes down under a finger */
    assert(!/By company/.test(NextMoney.body(e.ctx)), r + ': the row is drawn while the claims are being read');
    await new Promise((go) => setImmediate(go));
    const html = NextMoney.body(e.ctx);
    assert(/By company/.test(html), r + ' Money body lacks the row');
    assert(/data-act="slot"/.test(html));
  }
  assert(!/By company/.test(NextMoney.body(env('store').ctx)));
});

/* It read `category`, which no app writes, so an owner looking for what a driver had spent on the road saw "Trip expense"
   on every row (review, 22 Dec 2026). The kinds are read out of the two forms that write them. */
test('Trip cash: each expense says what it was for, for every kind the apps write, in both languages', () => {
  const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
  const v1 = [...src('app.js').match(/const EXPENSE_CATS = \{([\s\S]*?)\n\};/)[1].matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]);
  const v2 = [...src('v2/screens/money.js').match(/var CATS = \[([\s\S]*?)\];/)[1].matchAll(/\['(\w+)', 'mo/g)].map((m) => m[1]);
  assert(v1.length >= 8 && /\bcat, mode: catMeta/.test(src('app.js')) && /\bcat: vals\.cat/.test(src('v2/screens/money.js')), 'both forms write the kind as cat: ' + v1);
  assert.deepStrictEqual(v2, v1, 'and offer the same ones');
  /* Saathi Next's own form (tripcash.js) offers the same kinds, and a kind has one word: the one on the button that wrote it
     is the one Money reads back ("Other" was अन्य on the button and और कुछ in the list, 22 Dec 2026) */
  const form = [...src('next/sheets/tripcash.js').match(/var KINDS = \[([\s\S]*?)\n {2}\];/)[1].matchAll(/id: '(\w+)', word: '(\w+)'/g)];
  assert.deepStrictEqual(form.map((m) => m[1]), v1, 'and so does the form of Saathi Next');
  const WORDS = {
    en: ['Diesel on the road', 'FASTag', 'Food', 'Breakdown', 'Police', 'RTO', 'Toll in cash', 'Other'],
    hi: ['रास्ते में डीज़ल', 'FASTag', 'खाना', 'ब्रेकडाउन', 'पुलिस', 'RTO', 'नकद टोल', 'अन्य']
  };
  const f = fixture();
  f.trips = [{ id: 't1', busId: 'b1', startedAt: at(2026, 11, 3), status: 'closed', closedAt: at(2026, 11, 4), allowance: 5000,
    expenses: v1.map((cat, i) => ({ id: 'e' + i, cat, mode: 'cash', amount: 100 + i })).concat([
      { id: 'e8', category: 'food', amount: 108 }, { id: 'e9', cat: 'parking', amount: 109 }, { id: 'e10', amount: 110 }]) }];
  const e = env('owner', f);
  Object.keys(WORDS).forEach((lang) => {
    W.setLang(lang);
    try {
      assert.deepStrictEqual(form.map((m) => W.t(m[2])), WORDS[lang], lang + ': the words on the buttons of the form');
      const html = App.registry().sheets.moneyCategory({ id: 'trip', period: 'this' }, e.ctx).body;
      const rows = [...html.matchAll(/k-row-title">([^<]*)<[\s\S]*?k-row-r[^>]*>₹(\d+)</g)].sort((a, b) => a[2] - b[2]).map((m) => m[1]);
      assert.deepStrictEqual(rows, WORDS[lang].concat([WORDS[lang][2], 'parking', W.t('n4MTripExp')]),
        lang + ': the eight kinds, one written under the other name, one there is no word for, one that says nothing');
    } finally { W.setLang('en'); }
  });
});

/* ------------------------------------------------------------------ the first copy of the records is still arriving */

/* a garage whose stores have been read and hold nothing, and one of the owner's screens drawn over a cache */
function none(over) {
  const c = {};
  NextToday.STORES.concat(NextMoney.STORES || [], NextInbox.stores('owner'), NextInbox.stores('supervisor'), Object.keys(fixture()), ['digest', 'drivers', 'dutylog']).forEach((s) => { c[s] = []; });
  return Object.assign(c, over);
}
const screen = (id, role, cache) => (over) => {
  const box = { value: '', addEventListener() {} }, el = { innerHTML: '', addEventListener() {}, contains: () => true, querySelector: (s) => (s.charAt(0) === '#' ? box : null) };
  App.registry().screens[id].render(el, Object.assign(env(role, cache).ctx, over));
  return el.innerHTML;
};
const sheet = (name, args, role, cache) => (over) => { const s = App.registry().sheets[name](args, Object.assign(env(role, cache).ctx, over)); return s.title + ' ' + (s.sub || '') + ' ' + s.body; };
/* a report that needs the owner whatever else is still to come, and a bus that runs tonight with nobody on it: true only
   when every crew record is here */
const waiting = () => none({
  buses: clone(fixture().buses), drivers: [{ id: 'd1', name: 'Test Driver', crewRole: 'driver', status: 'active' }],
  driverreports: [{ id: 'dr1', driverId: 'd1', busId: 'b1', category: 'Engine', problem: 'Overheating', at: NOW - 2 * DAY, status: 'open', jobId: null }],
  nightlist: [{ id: 'nl-2026-12-07', date: '2026-12-07', buses: { b3: { running: true } }, updatedAt: NOW - 3 * 3600000 }]
});

test('Today while the first copy is arriving: no figure, not "Nothing is waiting for you", not "No summary"; what does wait is listed', () => {
  first.bothWays(screen('today', 'owner', none()), { whole: () => [W.t('n4NothingWaiting'), W.t('n4NoSummary'), W.t('n4Eyebrow'), W.t('n4TileRoad'), W.t('n4TileOwed'), '₹0'] });
  first.bothWays(screen('today', 'owner', waiting()), { drawn: () => ['RJ14 PB 8117'], whole: () => ['RJ14 PB 7001', W.t('n4TileRoad'), W.t('n4TileOf', [6])] });
});
test('Inbox while the first copy is arriving: no "Nothing needs you", no count, and no row that only the whole of its records can bear out', () => {
  first.bothWays(screen('inbox', 'owner', none()), { whole: () => [W.t('n4IEmpty'), W.t('n4IWaitingN', [0]), W.t('n4CAll') + ' 0'] });
  first.bothWays(screen('inbox', 'supervisor', none()), { whole: () => [W.t('n4IEmpty'), W.t('n4NoSummary')] });
  first.bothWays(screen('inbox', 'owner', waiting()), { drawn: () => ['RJ14 PB 8117'], whole: () => ['RJ14 PB 7001', W.t('n4IWaitingN', [2])] });
  /* the kinds that are worked out over all of their records, and no other; the tab's badge and Today ask the same way */
  env('supervisor', waiting());
  const left = (coming) => NextInbox.index(S.cache, 'supervisor', NOW, 'u-sup', undefined, coming).skipped;
  /* 'hazri': the supervisor holds the cap and the kind is `whole` -- what a night has open is worked out over every record */
  assert.deepStrictEqual([left('Loading'), left('')], [['breakdown', 'claim', 'hazri', 'insurance', 'pilferage', 'quietClaim', 'seat', 'stock'], []]);
  /* the number beside Inbox in the desk's list of places */
  const beside = (coming) => App.registry().screens.inbox.count(Object.assign(env('owner', waiting()).ctx, { arriving: () => coming }));
  assert.deepStrictEqual([beside('Loading'), beside('')], [1, 2]);
  global.Cache = require(path.join(V2, 'cache.js'));             // the list is kept from one call to the next by its signatures
  try {
    const n = (coming) => NextInbox.rows(S.cache, 'owner', NOW, 'u-owner', coming).length;
    assert.deepStrictEqual([n('Loading'), n(''), n('Loading')], [1, 2, 1], 'what was made while it was coming is not handed out when it is here');
  } finally { delete global.Cache; }
});
test('Money while the first copy is arriving: no total, no rank, no "No spending recorded"; and none of its lists is called empty', () => {
  NextMoney._state.period = 'this';
  const december = () => new Date(NOW).toLocaleDateString(W.lang() === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long' });
  const nothing = () => [W.t('n4MUnpaid') + ' ₹0', W.t('n4MOver30') + ' 0'], lists = () => [W.t('n4MChallans'), W.t('n4MTrips')];
  first.bothWays(screen('money', 'owner', none()), { whole: () => [W.t('n4MCannotAdd')].concat(nothing()), drawn: lists });
  first.bothWays(screen('money', 'owner', none({ buses: clone(fixture().buses) })), { whole: () => [W.t('n4MNoSpend', [december()])].concat(nothing()), drawn: lists });
  NextMoney._state.period = 'last';
  try {
    const spent = Object.assign(none(), fixture());
    spent.jobcards = spent.jobcards.filter((j) => j.id !== 'j6');                 // the part with no price
    first.bothWays(screen('money', 'owner', spent), { whole: () => [W.t('n4MCostliest'), W.t('n4MPart_parts'), W.t('n4MOwed')], drawn: () => [W.t('n4MTrips')] });
    first.bothWays(sheet('byCompany', { period: 'last' }, 'owner', spent), { whole: () => ['Rathore Travels', 'Sharma'], silent: true });
  } finally { NextMoney._state.period = 'this'; }
  first.bothWays(sheet('byCompany', { period: 'this' }, 'owner', none()), { whole: () => [W.t('coEmpty')], silent: true });
  first.bothWays(sheet('n4Challans', undefined, 'owner', none()), { whole: () => [W.t('n4MNoChallans')] });
  first.bothWays(sheet('n4Trips', undefined, 'owner', none()), { whole: () => [W.t('n4MNoTrips')] });
  const one = none({ buses: clone(fixture().buses), challans: [{ id: 'c1', rc: 'RJ14 PB 8117', pendingCount: 2, pendingFine: 3000 }] });
  first.bothWays(sheet('n4Challans', undefined, 'owner', one), { drawn: () => ['RJ14 PB 8117', '₹3,000'] });
});

/* A tap on the By company row inside the supervisor's Money segment: fleet.js wires a 'slot' handler on the element and
   then Money.wire wires its own on the same element. Kit.on keeps one handler per act and one click listener per element,
   so this must open the sheet once. */
test('a tap in the Money segment opens byCompany ONCE, with fleet.js\'s slot handler and Money.wire on the same element', () => {
  const e = env('supervisor');
  const listeners = [];
  const el = { addEventListener: (t, f) => listeners.push([t, f]), contains: () => true };
  Kit.on(el, 'slot', App.slotOpen(e.ctx));       // the host's own (fleet.js wire)
  NextMoney.wire(el, e.ctx, () => {});            // Money's (the shared edit)
  const btn = {
    getAttribute: (n) => ({ 'data-act': 'slot', 'data-json': '1', 'data-args': JSON.stringify({ sheet: 'byCompany', args: { period: 'last' } }) }[n] || null),
    parentElement: null
  };
  listeners.filter((l) => l[0] === 'click').forEach((l) => l[1]({ target: { closest: () => btn } }));
  assert.strictEqual(listeners.filter((l) => l[0] === 'click').length, 1, 'one click listener on the element');
  assert.deepStrictEqual(e.opened, [['byCompany', { period: 'last' }]]);
  // Money alone (the owner's tab) wires it too
  const e2 = env('owner'), l2 = [];
  const el2 = { addEventListener: (t, f) => l2.push([t, f]), contains: () => true };
  NextMoney.wire(el2, e2.ctx, () => {});
  l2.forEach((l) => l[1]({ target: { closest: () => btn } }));
  assert.deepStrictEqual(e2.opened, [['byCompany', { period: 'last' }]]);
});

runAll();
