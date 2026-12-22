/* Saathi Next, slice S4: gate passes, tyres and batteries (next/sheets/passes.js, passes.css).
 * Run: node test_next_s4.js   (plain node, no browser; exits non-zero on any failure)
 * Spec: docs/v2/plan/saathi-next-gaps-ui.md section 7, ux.md F10 and F11.
 *
 * What is checked: the register rules (counts, order, the 14 and 30 day lines, the 200 cap), the writes (issue, return,
 * fit, remove) as pure functions and then through the real flows against a fake database (one putMany, re-read before
 * the put, a second save of one pass is one row), the vendor money rule (D12), the print copy (two copies, English
 * whatever the app language, D10), the slot rows and who is drawn them, the words, and the stylesheet's floor. And that
 * neither register is said to be empty, or counted, while the first copy of the records is still arriving. The
 * sheets' taps need a browser and are test_next_browser.js's. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Outside = require(path.join(V2, 'outside.js'));
global.Cost = require(path.join(V2, 'cost.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.App = require(path.join(NEXT, 'app.js'));
const P = require(path.join(NEXT, 'sheets', 'passes.js'));
const first = require('./next_first_copy.js');

let fails = 0;
const queue = [];
function test(name, fn) { queue.push({ name, fn }); }

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 12, 0, 0).getTime();
const ago = (d) => NOW - d * DAY;

const buses = [
  { id: 'b1', regNo: 'RJ14 PB 8117', engine: 'ENG-1', chassis: 'CH-1', odometer: 120500 },
  { id: 'b2', regNo: 'RJ14 PB 9001', engine: '', chassis: '' }
];
const pass = (id, o) => Object.assign({ id, no: 'OJ-' + id, status: 'out', vendorName: 'Sharma Electricals', busId: 'b1', unitName: 'Alternator',
  unitSerial: 'ALT-77', regNo: 'RJ14 PB 8117', issuedAt: ago(2), issuedBy: 'u1' }, o || {});

function ctxFor(role, rows, extra) {
  const data = rows || {};
  const c = {
    user: { id: 'u1', name: 'Asha', role },
    role, desk: false,
    can: (cap) => Caps.can(role, cap),
    now: () => NOW,
    rows: (s) => data[s] || [],
    load: () => Promise.resolve(),
    write: () => Promise.resolve(),
    redraw: () => {},
    open: () => {}
  };
  return Object.assign(c, extra || {});
}

/* ---------------------------------------------------------------------------------------------- the register */

test('passes: the four counts, and the 14 day line is red at 14 and not before', () => {
  const rows = [pass('a', { issuedAt: ago(0.2) }), pass('b', { issuedAt: ago(13.5) }), pass('c', { issuedAt: ago(14.1) }),
    pass('d', { status: 'returned', returnedAt: ago(3) }), pass('e', { status: 'returned', returnedAt: ago(40) })];
  const m = P.passModel(rows, buses, NOW, 'vendor', '');
  assert.deepStrictEqual(m.counts, { vendor: 3, old: 1, back: 1, all: 5 });
  assert.strictEqual(P.ageTone(0), 'green'); assert.strictEqual(P.ageTone(6), 'green');
  assert.strictEqual(P.ageTone(7), 'amber'); assert.strictEqual(P.ageTone(13), 'amber');
  assert.strictEqual(P.ageTone(14), 'red'); assert.strictEqual(P.ageTone(40), 'red');
});

test('passes: open oldest first, then returned newest first; "Back" is the last 30 days only (D11)', () => {
  const rows = [pass('n', { issuedAt: ago(1) }), pass('o', { issuedAt: ago(9) }),
    pass('r1', { status: 'returned', returnedAt: ago(20) }), pass('r2', { status: 'returned', returnedAt: ago(2) }), pass('old', { status: 'returned', returnedAt: ago(45) })];
  assert.deepStrictEqual(P.passModel(rows, buses, NOW, 'all', '').rows.map((p) => p.id), ['o', 'n', 'r2', 'r1', 'old']);
  assert.deepStrictEqual(P.passModel(rows, buses, NOW, 'back', '').rows.map((p) => p.id), ['r2', 'r1']);
  assert.deepStrictEqual(P.passModel(rows, buses, NOW, 'old', '').rows.map((p) => p.id), []);
});

test('passes: search finds vendor, part, serial, bus and pass number, ignoring case and spaces', () => {
  const rows = [pass('a'), pass('b', { vendorName: 'Gupta Rewinding', unitName: 'Starter', unitSerial: 'ST-1', busId: 'b2', regNo: 'RJ14 PB 9001' })];
  const ids = (q) => P.passModel(rows, buses, NOW, 'all', q).rows.map((p) => p.id);
  assert.deepStrictEqual(ids('gupta'), ['b']); assert.deepStrictEqual(ids('alt-77'), ['a']); assert.deepStrictEqual(ids('starter'), ['b']);
  assert.deepStrictEqual(ids('rj14pb9001'), ['b']); assert.deepStrictEqual(ids('OJ-a'), ['a']); assert.deepStrictEqual(ids('zzz'), []);
});

test('passes: a deleted pass is not counted, a pass with no issue time has no day count (never 0)', () => {
  const m = P.passModel([pass('a', { _deleted: true }), pass('b', { issuedAt: undefined })], buses, NOW, 'vendor', '');
  assert.strictEqual(m.rows.length, 1);
  assert.strictEqual(P.daysOut(m.rows[0], NOW), null);
});

test('passes register: 200 rows drawn, then "Show 50 more"; empty and filter-empty lines', () => {
  const rows = []; for (let i = 0; i < 250; i++) rows.push(pass('p' + i, { issuedAt: ago(1) - i }));
  const ctx = ctxFor('supervisor', { gatepasses: rows, buses });
  const html = P.passesBody({ view: 'vendor', q: '', shown: 200 }, ctx, { gatepasses: rows, buses, components: [], jobcards: [], users: [], meta: [] });
  assert.strictEqual((html.match(/data-act="gpOpen"/g) || []).length, 200);
  assert(/Show 50 more/.test(html), 'no Show 50 more');
  const none = P.passesBody({ view: 'vendor', q: '', shown: 200 }, ctx, { gatepasses: [], buses, components: [], jobcards: [], users: [], meta: [] });
  assert(/No gate passes yet/.test(none));
  const back = P.passesBody({ view: 'back', q: '', shown: 200 }, ctx, { gatepasses: [pass('a')], buses, components: [], jobcards: [], users: [], meta: [] });
  assert(/Nothing came back in 30 days/.test(back));
});

test('passes register row: unit and reg, vendor and number wrap, a badge for the days, text for a return', () => {
  const rows = [pass('a', { issuedAt: ago(15) }), pass('z', { status: 'returned', returnedAt: new Date(2026, 11, 6).getTime() })];
  const html = P.passesBody({ view: 'all', q: '', shown: 200 }, ctxFor('owner'), { gatepasses: rows, buses, components: [], jobcards: [], users: [], meta: [] });
  assert(/Alternator · RJ14 PB 8117/.test(html));
  assert(/Sharma Electricals · Pass OJ-a/.test(html));
  assert(/k-b-red[^>]*>15 d out</.test(html), '15 days out should be a red badge');
  assert(/Back 6 Dec/.test(html));
  assert(/gp-wrap/.test(html), 'the sub line must be allowed to wrap');
});

/* -------------------------------------------------------------------------------------------------- issue */

test('issue: the pass carries the frozen identifiers, the piece goes out, the card points at the slip (one entry list)', () => {
  const piece = { id: 'c1', kind: 'battery', label: 'Battery', serial: 'BAT-9', busId: 'b1', position: 'Battery 1', state: 'in-service', history: [] };
  const card = { id: 'j1', busId: 'b1', problem: 'No charge', status: 'open' };
  const r = P.buildIssue({ id: 'gp-x', no: 'OJ-261207-0001', hid: 'h-1', vals: { vendor: ' Sharma  Electricals ', part: 'Battery', serial: 'BAT-9', remark: 'Recharge' },
    bus: buses[0], card, piece, existing: null, me: { id: 'u1' }, now: NOW });
  assert(r.ok);
  assert.deepStrictEqual(r.entries.map((e) => e.store), ['gatepasses', 'components', 'jobcards']);
  assert.strictEqual(r.pass.vendorName, 'Sharma Electricals');
  assert.strictEqual(r.pass.engineNo, 'ENG-1'); assert.strictEqual(r.pass.chassisNo, 'CH-1'); assert.strictEqual(r.pass.regNo, 'RJ14 PB 8117');
  assert.strictEqual(r.pass.status, 'out'); assert.strictEqual(r.pass.componentId, 'c1'); assert.strictEqual(r.pass.jobId, 'j1');
  assert.strictEqual(r.piece.state, 'sent-out');
  assert.strictEqual(r.piece.history[0].type, 'send-out'); assert.strictEqual(r.piece.history[0].id, 'h-1'); assert.strictEqual(r.piece.history[0].passId, 'gp-x');
  assert.strictEqual(r.card.gatePassId, 'gp-x'); assert.strictEqual(r.card.externalVendor, 'Sharma Electricals');
  assert.strictEqual(piece.state, 'in-service', 'the input row must not be mutated');
});

test('issue: vendor then part are the first things missing; no bus is refused', () => {
  const base = { id: 'g', no: 'n', hid: 'h', bus: buses[0], me: { id: 'u1' }, now: NOW };
  assert.strictEqual(P.buildIssue(Object.assign({ vals: { vendor: '', part: '' } }, base)).reason, 'vendor');
  assert.strictEqual(P.buildIssue(Object.assign({ vals: { vendor: 'V', part: '  ' } }, base)).reason, 'part');
  assert.strictEqual(P.buildIssue(Object.assign({ vals: { vendor: 'V', part: 'P' } }, base, { bus: null })).reason, 'bus');
});

test('issue: a second save under one id updates the same row and keeps its number and time; a returned pass is not touched', () => {
  const first = P.buildIssue({ id: 'g', no: 'N1', hid: 'h', vals: { vendor: 'V', part: 'P' }, bus: buses[0], me: { id: 'u1' }, now: NOW });
  const again = P.buildIssue({ id: 'g', no: 'N1', hid: 'h', vals: { vendor: 'V2', part: 'P' }, bus: buses[0], existing: first.pass, me: { id: 'u2' }, now: NOW + 5000 });
  assert.strictEqual(again.pass.id, 'g'); assert.strictEqual(again.pass.issuedAt, NOW); assert.strictEqual(again.pass.issuedBy, 'u1'); assert.strictEqual(again.pass.vendorName, 'V2');
  const back = P.buildIssue({ id: 'g', no: 'N1', hid: 'h', vals: { vendor: 'V3', part: 'P' }, bus: buses[0], existing: Object.assign({}, first.pass, { status: 'returned' }), now: NOW });
  assert(back.replay); assert.strictEqual(back.entries.length, 0);
});

test('issue: a piece that is already out or scrapped stops the save', () => {
  const r = P.buildIssue({ id: 'g', no: 'n', hid: 'h2', vals: { vendor: 'V', part: 'P' }, bus: buses[0], piece: { id: 'c', state: 'sent-out', history: [] }, now: NOW });
  assert.strictEqual(r.reason, 'changed');
});

/* -------------------------------------------------------------------------------------------------- return */

const outPiece = () => ({ id: 'c1', kind: 'battery', label: 'Battery', serial: 'BAT-9', busId: null, state: 'sent-out', refurbCount: 0,
  history: [{ id: 'h-1', type: 'send-out', at: ago(5), busId: 'b1', position: 'Battery 1', vendor: 'Sharma Electricals', passId: 'gp-x' }] });

test('return: a matching serial, back on the bus: pass returned, piece in service on the old position, money recorded', () => {
  const p = pass('gp-x', { jobId: 'j1', componentId: 'c1', unitSerial: 'BAT-9' });
  const r = P.buildReturn({ pass: p, piece: outPiece(), card: { id: 'j1' }, passes: [p, pass('other', { jobId: 'j1', status: 'returned', cost: 500 })],
    serial: 'bat 9', cost: '1200', bill: 'data:image/jpeg;base64,xx', remark: ' rewound ', where: 'back', hid: 'h-2', me: { id: 'u1' }, mayCost: true, now: NOW });
  assert(r.ok);
  assert.strictEqual(r.pass.status, 'returned'); assert.strictEqual(r.pass.serialMismatch, false); assert.strictEqual(r.pass.cost, 1200);
  assert.strictEqual(r.pass.returnRemark, 'rewound'); assert.strictEqual(r.pass.returnedBy, 'u1');
  assert.strictEqual(r.piece.state, 'in-service'); assert.strictEqual(r.piece.busId, 'b1'); assert.strictEqual(r.piece.position, 'Battery 1'); assert.strictEqual(r.piece.refurbCount, 1);
  assert.strictEqual(r.card.externalCost, 1700, 'the card total is the other returned passes plus this one');
  assert.deepStrictEqual(r.entries.map((e) => e.store), ['gatepasses', 'components', 'jobcards']);
});

test('return: a different serial is flagged and still recorded (a mismatch never refuses)', () => {
  const p = pass('gp-x', { componentId: 'c1', unitSerial: 'BAT-9' });
  assert(P.buildReturn({ pass: p, piece: outPiece(), serial: 'XYZ', where: 'shelf', hid: 'h-2', now: NOW }).pass.serialMismatch === true);
  const r = P.buildReturn({ pass: p, piece: outPiece(), serial: 'XYZ', where: 'shelf', hid: 'h-2', now: NOW });
  assert(r.ok); assert.strictEqual(r.piece.state, 'refurbished'); assert.strictEqual(r.piece.busId, null);
});

test('return: D12, without outsideJob the cost stays null and the job card is not written', () => {
  const p = pass('gp-x', { jobId: 'j1', componentId: 'c1' });
  const r = P.buildReturn({ pass: p, piece: outPiece(), card: { id: 'j1' }, passes: [p], serial: 'BAT-9', cost: '900', where: 'back', hid: 'h-2', mayCost: false, now: NOW });
  assert.strictEqual(r.pass.cost, null); assert.strictEqual(r.card, null);
  assert(!r.entries.some((e) => e.store === 'jobcards'));
});

test('return: a pass returned on another phone is refused, and the same sheet saving twice is a replay, not a second return', () => {
  const p = pass('gp-x', { componentId: 'c1' });
  const done = P.buildReturn({ pass: p, piece: outPiece(), serial: '', where: 'shelf', hid: 'h-2', now: NOW });
  assert.strictEqual(P.buildReturn({ pass: done.pass, piece: outPiece(), serial: '', where: 'shelf', hid: 'h-3', now: NOW }).reason, 'returned');
  const replay = P.buildReturn({ pass: done.pass, piece: done.piece, serial: '', where: 'shelf', hid: 'h-2', now: NOW });
  assert(replay.ok && replay.replay);
  assert.strictEqual(replay.piece.history.length, done.piece.history.length);
});

test('return: no serial was recorded going out, so nothing can mismatch', () => {
  const p = pass('gp-x', { unitSerial: '' });
  assert.strictEqual(P.buildReturn({ pass: p, piece: null, serial: 'anything', hid: 'h', now: NOW }).pass.serialMismatch, false);
});

/* ------------------------------------------------------------------------------------------------- pieces */

const comps = () => [
  { id: 'c1', kind: 'tyre', label: 'Tyre FL', serial: 'T-1', busId: 'b1', position: 'FL', state: 'in-service', partId: 'p-tyre', history: [{ type: 'install', at: ago(30) }] },
  { id: 'c2', kind: 'battery', label: 'Battery', serial: 'B-1', busId: 'b1', position: 'Battery 1', state: 'in-service', history: [{ type: 'install', at: ago(3) }] },
  { id: 'c3', kind: 'tyre', label: 'Tyre', serial: 'T-3', busId: null, state: 'removed', partId: 'p-tyre', history: [{ type: 'remove', at: ago(10) }] },
  { id: 'c4', kind: 'tyre', label: 'Tyre', serial: 'T-4', busId: null, state: 'scrapped', history: [] }
];

test('pieces: counts per state, newest change first, search piece serial or bus, filter by part', () => {
  const m = P.pieceModel(comps(), buses, 'in-service', '', '');
  assert.deepStrictEqual(m.counts, { 'in-service': 2, removed: 1, 'sent-out': 0, refurbished: 0, scrapped: 1 });
  assert.deepStrictEqual(m.rows.map((c) => c.id), ['c2', 'c1']);
  assert.deepStrictEqual(P.pieceModel(comps(), buses, 'in-service', 'rj14pb8117', '').rows.length, 2);
  assert.deepStrictEqual(P.pieceModel(comps(), buses, 'in-service', 'b-1', '').rows.map((c) => c.id), ['c2']);
  assert.deepStrictEqual(P.pieceModel(comps(), buses, 'in-service', '', 'p-tyre').rows.map((c) => c.id), ['c1']);
});

test('pieces register: icons by kind, row text, cap of 200, empty line', () => {
  const rows = []; for (let i = 0; i < 230; i++) rows.push({ id: 'x' + i, kind: i % 2 ? 'battery' : 'tyre', label: 'Piece', serial: 'S' + i, busId: 'b1', position: 'FL', state: 'in-service', history: [{ at: ago(1) - i }] });
  const ctx = ctxFor('store'), cache = { components: rows, buses, gatepasses: [], jobcards: [], users: [], meta: [] };
  const html = P.piecesBody({ state: 'in-service', q: '', shown: 200, partId: '' }, ctx, cache);
  assert.strictEqual((html.match(/data-act="gpOpenPiece"/g) || []).length, 200);
  assert(/Show 30 more/.test(html)); assert(/k-t-grey/.test(html)); assert(/Piece · S1</.test(html)); assert(/RJ14 PB 8117 · FL/.test(html));
  assert(/No tyres or batteries recorded/.test(P.piecesBody({ state: 'in-service', q: '', shown: 200, partId: '' }, ctx, { components: [], buses, gatepasses: [], jobcards: [], users: [], meta: [] })));
});

/* A register of half a copy: a pass or a piece that is not in it may only not have come. */
test('both registers, while the first copy is arriving: nothing is said to be none and nothing is counted, and what has come is drawn', () => {
  const reg = App.registry().sheets;
  const books = (o) => Object.assign({ gatepasses: [], components: [], buses, jobcards: [], users: [], meta: [] }, o);
  const passes = (rows, st) => (over) => {
    const cache = books({ gatepasses: rows }), ctx = ctxFor('supervisor', cache, over);
    return '<p>' + reg.passes({}, ctx).sub + '</p>' + P.passesBody(Object.assign({ view: 'vendor', q: '', shown: 200 }, st), ctx, cache);
  };
  first.bothWays(passes([]), { whole: () => [W.t('gpAtVendorN', [0]), W.t('gpNone')] });
  first.bothWays(passes([pass('a')]), { whole: () => [W.t('gpAtVendorN', [1]), W.t('gpOld') + ' 0', W.t('gpAll') + ' 1'], drawn: () => ['Alternator · RJ14 PB 8117'] });
  first.bothWays(passes([pass('a')], { view: 'old' }), { whole: () => [W.t('gpNoneOld')] });
  first.bothWays(passes([pass('a')], { view: 'back' }), { whole: () => [W.t('gpNoneBack')] });
  first.bothWays(passes([pass('a', { status: 'returned', returnedAt: ago(3) })]), { whole: () => [W.t('gpNoneVendor')] });
  first.bothWays(passes([pass('a')], { q: 'zzz' }), { whole: () => [W.t('shNothing', ['zzz'])] });
  const pieces = (rows, st) => (over) => {
    const cache = books({ components: rows }), ctx = ctxFor('store', cache, over);
    return '<p>' + reg.pieces({}, ctx).sub + '</p>' + P.piecesBody(Object.assign({ state: 'in-service', q: '', shown: 200, partId: '' }, st), ctx, cache);
  };
  first.bothWays(pieces([]), { whole: () => [W.t('gpPiecesN', [0]), W.t('gpNoPieces')] });
  first.bothWays(pieces(comps().slice(0, 1)), { whole: () => [W.t('gpPiecesOne'), W.t('gpStInService') + ' 1', W.t('gpStRemoved') + ' 0'], drawn: () => ['Tyre FL · T-1'] });
  first.bothWays(pieces(comps(), { state: 'sent-out' }), { whole: () => [W.t('gpPiecesN', [4]), W.t('gpStScrapped') + ' 1'] });
  first.bothWays(pieces(comps(), { q: 'zzz' }), { whole: () => [W.t('shNothing', ['zzz'])] });
  const row = (over) => App.slotRows('yardAway', ctxFor('supervisor', books({ gatepasses: [pass('a')] }), over)).join('');
  assert(!/>1</.test(row({ arriving: () => 'Loading' })), 'the row counts the passes that have come so far');
  assert(/k-row-r">1</.test(row({ arriving: () => '' })));
});

test('warranty: in warranty, ended, and none recorded is never "ended"', () => {
  const at = new Date(2026, 5, 1).getTime();
  assert.strictEqual(P.warrantyOf({ boughtAt: at, warrantyMonths: 24 }, NOW).active, true);
  assert.strictEqual(P.warrantyOf({ boughtAt: at, warrantyMonths: 3 }, NOW).active, false);
  assert.strictEqual(P.warrantyOf({ boughtAt: at, warrantyMonths: 0 }, NOW), null);
  assert.strictEqual(P.warrantyOf({ warrantyMonths: 12 }, NOW), null);
});

/* A bought-on date out of the calendar's range (a typing slip into milliseconds) or a history date that is text gave an
   Invalid Date, whose month reached t('kitMon' + NaN), an unregistered word: the piece sheet threw (client sweep, L1).
   A return stamp out of range is a number, so the register's row drew it, and threw the same way. */
test('piece sheet: a bought-on date out of range or a history date that is text draws no month and never throws (L1)', () => {
  const ctx = ctxFor('supervisor', { buses, components: comps(), gatepasses: [] });
  const odd = Object.assign({}, comps()[0], { boughtAt: 1e16, warrantyMonths: 12, history: [{ type: 'install', at: 'last week' }] });
  let html;
  assert.doesNotThrow(() => { html = P.pieceBody(odd, ctx); });
  assert(/Remove from RJ14 PB 8117/.test(html) && !/NaN|undefined|Invalid/.test(html), (html.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
  const rows = [pass('a'), pass('z', { status: 'returned', returnedAt: 1e16 })];
  assert.doesNotThrow(() => { html = P.passesBody({ view: 'all', q: '', shown: 200 }, ctxFor('owner'), { gatepasses: rows, buses, components: [], jobcards: [], users: [], meta: [] }); }, 'the register');
  assert(/Pass OJ-z/.test(html) && !/NaN|undefined|Invalid/.test(html), (html.match(/.{30}(NaN|undefined|Invalid).{10}/) || [''])[0]);
});

test('piece sheet: actions by state (remove and send out / fit and send out / back from the vendor)', () => {
  const ctx = ctxFor('supervisor', { buses, components: comps(), gatepasses: [] });
  const body = (c) => P.pieceBody(c, ctx);
  assert(/Remove from RJ14 PB 8117/.test(body(comps()[0]))); assert(/Send out for repair/.test(body(comps()[0])));
  assert(/Fit on a bus/.test(body(comps()[2]))); assert(!/Remove from/.test(body(comps()[2])));
  const out = Object.assign({}, comps()[2], { state: 'sent-out' });
  assert(/Back from the vendor/.test(body(out))); assert(!/Fit on a bus/.test(body(out)));
  assert(/Not recorded/.test(body(comps()[0])), 'a piece with no warranty says so');
});

test('fit: a shelf piece goes on the bus at the bus reading; a taken position comes off first, both in one entry list', () => {
  const shelf = comps()[2], taken = comps()[0];
  const r = P.buildFit({ bus: buses[0], piece: shelf, position: 'FL', taken, now: NOW });
  assert(r.ok);
  assert.deepStrictEqual(r.entries.map((e) => e.obj.id), ['c1', 'c3']);
  assert.strictEqual(r.entries[0].obj.state, 'removed'); assert.strictEqual(r.entries[0].obj.busId, null);
  assert.strictEqual(r.piece.state, 'in-service'); assert.strictEqual(r.piece.busId, 'b1'); assert.strictEqual(r.piece.installedOdo, 120500);
  assert.strictEqual(shelf.state, 'removed', 'the input row must not be mutated');
  assert.strictEqual(P.buildFit({ bus: buses[0], piece: comps()[0], position: 'FR', now: NOW }).reason, 'changed', 'an in-service piece cannot be fitted again');
});

test('fit: a new battery is the old app\'s record, with warranty months; a new tyre has none', () => {
  const b = P.buildFit({ bus: buses[0], newKind: 'battery', number: ' bat 5 ', cost: '8000', months: '24', position: 'Battery 2', now: NOW }).piece;
  assert.strictEqual(b.kind, 'battery'); assert.strictEqual(b.serial, 'bat 5'); assert.strictEqual(b.warrantyMonths, 24); assert.strictEqual(b.lifeMonths, 36);
  assert.strictEqual(b.cost, 8000); assert.strictEqual(b.state, 'in-service'); assert.strictEqual(b.history[0].type, 'install');
  const t = P.buildFit({ bus: buses[1], newKind: 'tyre', number: 'T9', cost: '', months: '12', position: 'FR', now: NOW }).piece;
  assert.strictEqual(t.warrantyMonths, 0); assert.strictEqual(t.lifeKm, 60000); assert.strictEqual(t.label, 'Tyre FR'); assert.strictEqual(t.installedOdo, 0);
});

test('fit date (owner, 12 Dec): a back-dated fitting is dated that day at noon, with the diesel reading of that day', () => {
  const day = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const d10 = new Date(new Date(ago(10)).setHours(0, 0, 0, 0)).getTime();
  const fills = [{ id: 'f1', busId: 'b1', at: ago(15), odometer: 110000 }, { id: 'f2', busId: 'b1', at: d10 + 3600000 * 20, odometer: 112000 },
    { id: 'f3', busId: 'b1', at: ago(5), odometer: 115000 }, { id: 'f4', busId: 'b2', at: ago(10), odometer: 99000 }];
  const t = P.buildFit({ bus: buses[0], newKind: 'tyre', number: 'T1', position: 'FR', now: NOW, day: day(ago(10)), fills }).piece;
  assert.strictEqual(t.installedAt, d10 + 12 * 3600000, 'noon of the chosen day');
  assert.strictEqual(t.history[0].at, t.installedAt); assert.strictEqual(t.history[0].loggedAt, NOW, 'when it was entered is kept');
  assert.strictEqual(t.installedOdo, 112000, 'the last reading of that bus on or before that day');
  const today = P.buildFit({ bus: buses[0], newKind: 'tyre', number: 'T2', position: 'FR', now: NOW, day: day(NOW), fills }).piece;
  assert.strictEqual(today.installedAt, NOW); assert.strictEqual(today.installedOdo, 120500); assert.strictEqual(today.history[0].loggedAt, undefined);
  const none = P.buildFit({ bus: buses[0], newKind: 'tyre', number: 'T3', position: 'FR', now: NOW, day: day(ago(40)), fills }).piece;
  assert.strictEqual(none.installedOdo, 120500, 'no reading that old: the bus reading now');
  const shelf = comps()[2], taken = comps()[0];
  const r = P.buildFit({ bus: buses[0], piece: shelf, position: 'FL', taken, now: NOW, day: day(ago(10)), fills });
  assert.strictEqual(r.entries[0].obj.history.slice(-1)[0].at, d10 + 12 * 3600000, 'the piece in the way comes off that day too');
  assert.strictEqual(r.piece.installedAt, d10 + 12 * 3600000);
});

test('fit date: the reason the Fit it button gives', () => {
  const day = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const cache = { components: comps(), buses };
  const st = (o) => Object.assign({ newKind: 'tyre', number: 'T1', busId: 'b1', position: 'FR', day: day(NOW) }, o);
  assert.strictEqual(P.fitReason(st(), cache, NOW), '');
  assert.strictEqual(P.fitReason(st({ day: day(ago(400)) }), cache, NOW), '', 'a tyre fitted a year ago can be entered');
  assert.strictEqual(P.fitReason(st({ day: day(NOW + 2 * DAY) }), cache, NOW), 'The date cannot be after today');
  assert.strictEqual(P.fitReason(st({ day: '' }), cache, NOW), 'Choose the date it was fitted');
  const shelf = comps()[2], moved = Math.max.apply(null, (shelf.history || []).map((h) => h.at).concat([shelf.installedAt || 0]));
  if (moved) assert(/^This piece came off on /.test(P.fitReason(st({ newKind: '', pieceId: shelf.id, day: day(moved - 3 * DAY) }), cache, NOW)), 'not before it came off');
});

test('fit: a remould tyre (owner, 12 Dec) is a tyre with its number, marked remould and named so', () => {
  const r = P.buildFit({ bus: buses[0], newKind: 'remould', number: ' z6r 418501 ', cost: '9000', position: 'RR-outer', now: NOW }).piece;
  assert.strictEqual(r.kind, 'tyre'); assert.strictEqual(r.remould, true); assert.strictEqual(r.serial, 'z6r 418501');
  assert.strictEqual(r.label, 'Remould tyre RR-outer'); assert.strictEqual(r.lifeKm, 60000); assert.strictEqual(r.history[0].note, 'Fitted (remould)');
  assert.strictEqual(r.refurbCount, 0, 'the server derives refurbCount from return entries; a remould bought in has none');
  const n = P.buildFit({ bus: buses[0], newKind: 'tyre', number: 'T', position: 'FR', now: NOW }).piece;
  assert.strictEqual(n.remould, undefined); assert.strictEqual(n.label, 'Tyre FR');
  const st = { newKind: 'remould', number: '', busId: 'b1', position: 'FR', day: '2026-12-07' };
  assert.strictEqual(P.fitReason(st, { components: [], buses }, NOW), 'Type the number on it', 'the number is asked for a remould too');
  const body = P.fitBody(Object.assign({}, st, { number: 'X' }), { components: [], buses });
  assert(/A remould tyre, not on the list/.test(body)); assert(/RR-outer/.test(body), 'a remould gets the tyre positions'); assert(/gp-number/.test(body));
});

test('positions: the old app\'s lists, tyre and battery; other kinds have none', () => {
  assert.deepStrictEqual(P.positionsFor('tyre'), ['FR', 'FL', 'RR-outer', 'RR-inner', 'RL-outer', 'RL-inner', 'Spare']);
  assert.deepStrictEqual(P.positionsFor('battery'), ['Battery 1', 'Battery 2', 'Spare']);
  assert.strictEqual(P.positionsFor('alternator'), null);
});

test('remove: goes on the shelf, off the bus, with a remove entry', () => {
  const r = P.buildRemove({ piece: comps()[0], bus: buses[0], now: NOW });
  assert.strictEqual(r.piece.state, 'removed'); assert.strictEqual(r.piece.busId, null); assert.strictEqual(r.piece.history.slice(-1)[0].type, 'remove');
  assert.strictEqual(P.buildRemove({ piece: comps()[2], bus: null, now: NOW }).reason, 'changed');
});

/* ------------------------------------------------------------------------------------------------ the slip */

test('slip: every label, the job, the vendor money for outsideJob holders only and only once returned', () => {
  const cache = { buses, users: [{ id: 'u1', name: 'Asha' }], meta: [{ key: 'garage', biz: 'Mahalaxmi Travels' }],
    jobcards: [{ id: 'j1', problem: 'No charge', enterAt: ago(4) }] };
  const open = pass('gp-x', { jobId: 'j1' });
  const L = (id, a) => W.t(id, a);
  const html = (p, can) => P.slipHtml(P.slipModel(p, cache, NOW), L, { blank: '—', date: (ms) => '7 Dec', charged: can });
  const h = html(open, true);
  ['Mahalaxmi Travels', 'No. OJ-gp-x', 'Gate pass', 'Registration', 'Engine no.', 'Chassis no.', 'Part', 'Serial no.', 'Vendor', 'Remark', 'For job card',
    'No charge · 7 Dec', 'Issued by', 'Asha', 'Received by', 'Auth. Sig', 'RJ14 PB 8117', 'Alternator', 'ALT-77'].forEach((s) => assert(h.indexOf(s) >= 0, 'slip lacks ' + s));
  assert(!/Vendor charged/.test(h), 'not before it is back');
  const back = Object.assign({}, open, { status: 'returned', cost: 1500 });
  assert(/Vendor charged[\s\S]*₹1500/.test(html(back, true)));
  assert(!/Vendor charged/.test(html(back, false)) && !/1500/.test(html(back, false)), 'a holder without outsideJob must not get the money');
  assert(/<dd>—<\/dd>/.test(html(pass('q', { remark: '' }), false)), 'an empty value reads as a dash on screen');
});

test('print: two copies, office then vendor, English whatever the app language (D10), nothing from W', () => {
  W.setLang('hi');
  try {
    const m = P.slipModel(pass('gp-x'), { buses, users: [{ id: 'u1', name: 'Asha' }], meta: [], jobcards: [] }, NOW);
    const html = P.printHtml(m);
    assert.strictEqual((html.match(/class="gp-copy"/g) || []).length, 2);
    assert(html.indexOf('Office copy') < html.indexOf('Vendor copy'));
    assert.strictEqual((html.match(/class="gp-slip"/g) || []).length, 2);
    ['Gate pass', 'Registration', 'Engine no.', 'Chassis no.', 'Serial no.', 'Issued by', 'Received by', 'Auth. Sig'].forEach((s) => assert(html.indexOf(s) >= 0, 'print lacks ' + s));
    assert(!/[ऀ-ॿ]/.test(html), 'a Devanagari letter reached the printed copy');
    assert(/5 Dec 2026/.test(html), 'English date with its year');
    const screen = P.slipHtml(m, (id, a) => W.t(id, a), { blank: '—', date: () => 'x' });
    assert(/[ऀ-ॿ]/.test(screen), 'the on-screen slip follows the app language');
  } finally { W.setLang('en'); }
});

/* ----------------------------------------------------------------------------------------- flows, fake database */

function fakeDb(seed) {
  const s = JSON.parse(JSON.stringify(seed));
  const db = { s, puts: [], manys: [],
    get: (st, id) => Promise.resolve(((s[st] || []).filter((r) => r.id === id)[0]) || null),
    all: (st) => Promise.resolve(s[st] || []),
    putMany: (entries) => { db.manys.push(entries.map((e) => e.store)); entries.forEach((e) => { s[e.store] = (s[e.store] || []).filter((r) => r.id !== e.obj.id).concat([JSON.parse(JSON.stringify(e.obj))]); }); return Promise.resolve(); } };
  return db;
}

test('flow: issue is ONE putMany; a second save of the same sheet is the same row, not a second slip', async () => {
  const db = fakeDb({ components: [{ id: 'c1', kind: 'tyre', serial: 'T1', busId: 'b1', position: 'FL', state: 'in-service', history: [] }], jobcards: [], gatepasses: [] });
  global.DB = db;
  try {
    const ctx = ctxFor('supervisor', { buses });
    const st = { id: 'gp-1', no: 'OJ-1', hid: 'h-1', bus: buses[0], card: null, piece: { id: 'c1' }, vals: { vendor: 'V', part: 'Tyre', serial: 'T1', remark: '' } };
    const a = await P.issueFlow(ctx, st);
    assert(a.ok); assert.deepStrictEqual(db.manys, [['gatepasses', 'components']]);
    st.vals.remark = 'retread';
    const b = await P.issueFlow(ctx, st);
    assert(b.ok);
    assert.strictEqual(db.s.gatepasses.length, 1, 'two slips for one sheet');
    assert.strictEqual(db.s.gatepasses[0].remark, 'retread');
    assert.strictEqual(db.s.components[0].history.filter((h) => h.type === 'send-out').length, 1, 'two send-out entries');
  } finally { delete global.DB; }
});

test('flow: return re-reads the pass first, so one returned on another phone is refused', async () => {
  const returned = pass('gp-1', { status: 'returned', returnedAt: ago(1), returnedBy: 'u2' });
  const db = fakeDb({ gatepasses: [returned], components: [], jobcards: [] });
  global.DB = db;
  try {
    const ctx = ctxFor('store', { gatepasses: [pass('gp-1')], buses });   // this phone still thinks it is out
    const r = await P.returnFlow(ctx, { pass: pass('gp-1'), piece: null, serial: 'ALT-77', cost: '', photo: '', remark: '', where: '', hid: 'h-9' });
    assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, 'returned');
    assert.deepStrictEqual(db.manys, []);
  } finally { delete global.DB; }
});

test('flow: return writes pass, piece and card in one putMany for an outsideJob holder, and not the card for a store keeper', async () => {
  const seed = () => ({ gatepasses: [pass('gp-1', { jobId: 'j1', componentId: 'c1', unitSerial: 'BAT-9' })], components: [outPiece()], jobcards: [{ id: 'j1' }] });
  for (const [role, stores] of [['supervisor', ['gatepasses', 'components', 'jobcards']], ['store', ['gatepasses', 'components']]]) {
    const db = fakeDb(seed());
    global.DB = db;
    try {
      const ctx = ctxFor(role, { buses });
      const r = await P.returnFlow(ctx, { pass: { id: 'gp-1' }, piece: { id: 'c1' }, serial: 'BAT-9', cost: '700', photo: '', remark: '', where: 'back', hid: 'h-9' });
      assert(r.ok, role);
      assert.deepStrictEqual(db.manys, [stores], role);
      assert.strictEqual(db.s.gatepasses[0].cost, role === 'store' ? null : 700, role + ' cost');
    } finally { delete global.DB; }
  }
});

test('flow: fit with a taken position writes both pieces in one putMany; remove writes one', async () => {
  const db = fakeDb({ buses, components: comps() });
  global.DB = db;
  try {
    const ctx = ctxFor('crewmanager', { buses });
    const f = await P.fitFlow(ctx, { busId: 'b1', pieceId: 'c3', takenId: 'c1', position: 'FL', newKind: '' });
    assert(f.ok); assert.deepStrictEqual(db.manys, [['components', 'components']]);
    assert.strictEqual(db.s.components.filter((c) => c.id === 'c1')[0].state, 'removed');
    assert.strictEqual(db.s.components.filter((c) => c.id === 'c3')[0].busId, 'b1');
    const r = await P.removeFlow(ctx, 'c2');
    assert(r.ok); assert.strictEqual(db.s.components.filter((c) => c.id === 'c2')[0].state, 'removed');
    const stale = await P.fitFlow(ctx, { busId: 'b1', pieceId: 'c1', takenId: '', position: 'FR', newKind: '' });
    assert.strictEqual(stale.ok, true, 'c1 is on the shelf now, so it can be fitted');
    const twice = await P.fitFlow(ctx, { busId: 'b1', pieceId: 'c1', takenId: '', position: 'FR', newKind: '' });
    assert.strictEqual(twice.reason, 'changed', 'a piece already in service stops the second fit');
  } finally { delete global.DB; }
});

/* ------------------------------------------------------------------------------------------ slots and caps */

test('slots: the rows each role is drawn, in the spec\'s orders', () => {
  const rows = (slot, role, rec) => App.slotRows(slot, ctxFor(role, { gatepasses: [pass('a'), pass('b')], buses }), rec).join('');
  assert(/Gate passes/.test(rows('yardAway', 'supervisor')));
  assert(/k-row-r">2</.test(rows('yardAway', 'supervisor')), 'the open count is the right-hand text');
  assert.strictEqual(rows('yardAway', 'mechanic'), '', 'a mechanic is not drawn the row');
  assert(/Tyres and batteries/.test(rows('fuelFoot', 'owner'))); assert.strictEqual(rows('fuelFoot', 'mechanic'), '');
  ['owner', 'supervisor', 'store', 'crewmanager'].forEach((r) => { assert(/Gate passes/.test(rows('counterMore', r)), r); assert(/Tyres and batteries/.test(rows('tonightFoot', r)), r); });
  const more = rows('counterMore', 'store');
  assert(more.indexOf('Tyres and batteries') < more.indexOf('Gate passes'), 'counterMore order: Tyres (20) before Gate passes (30)');
  const tf = rows('tonightFoot', 'crewmanager');
  assert(tf.indexOf('Tyres and batteries') < tf.indexOf('Gate passes'), 'tonightFoot order: Tyres (10) before Gate passes (20)');
});

test('slots: "Send a unit out" needs gatePass AND outsideJob and an open card; "Fit, remove or send out" carries the part', () => {
  const card = { id: 'j7', status: 'open' };
  const send = (role, c) => App.slotRows('jobActions', ctxFor(role), c).join('');
  assert(/Send a unit out/.test(send('supervisor', card)));
  assert(/&quot;jobId&quot;:&quot;j7&quot;/.test(send('supervisor', card)));
  assert.strictEqual(send('supervisor', { id: 'j7', status: 'done' }), '', 'a closed card does not send a unit out');
  assert.strictEqual(send('store', card), '', 'the store holds gatePass but not outsideJob');
  assert.strictEqual(send('mechanic', card), '');
  const part = App.slotRows('partActions', ctxFor('store'), { id: 'p-tyre' }).join('');
  assert(/Fit, remove or send out/.test(part)); assert(/&quot;partId&quot;:&quot;p-tyre&quot;/.test(part));
  assert.strictEqual(App.slotRows('partActions', ctxFor('mechanic'), { id: 'p-tyre' }).join(''), '');
});

test('caps: the seven sheets are defined and declare gatePass and manageComponents with real controls', () => {
  const reg = App.registry().sheets, ctl = App.controls();
  ['passes', 'passNew', 'pass', 'passBack'].forEach((n) => { assert(reg[n], n); assert(ctl[n].gatePass && ctl[n].gatePass.id, n + ' gatePass'); assert.strictEqual(ctl[n].gatePass.where, 'sheet:' + n); });
  ['pieces', 'gpPiece', 'gpFit'].forEach((n) => { assert(reg[n], n); assert(ctl[n].manageComponents && ctl[n].manageComponents.id, n + ' manageComponents'); });
});

test('permission: each sheet checks its own cap first and says so', () => {
  const reg = App.registry().sheets;
  ['passes', 'passNew', 'pass', 'passBack'].forEach((n) => { const s = reg[n]({}, ctxFor('mechanic')); assert(/You cannot open this/.test(s.body), n); assert(!s.actions, n); });
  ['pieces', 'gpPiece', 'gpFit'].forEach((n) => { const s = reg[n]({}, ctxFor('mechanic')); assert(/You cannot open this/.test(s.body), n); });
  assert(!/You cannot open this/.test(reg.passes({}, ctxFor('store', { gatepasses: [pass('a')] })).body));
});

test('sheets: passNew has one disabled primary naming the first thing missing; passBack asks for the serial when one went out', () => {
  const reg = App.registry().sheets;
  const spec = reg.passNew({ jobId: 'j1' }, ctxFor('supervisor', { buses, jobcards: [{ id: 'j1', busId: 'b1', problem: 'x', status: 'open' }] }));
  assert(/Gate pass OJ-/.test(spec.title)); assert.strictEqual(spec.sub, 'RJ14 PB 8117');
  assert(spec.actions.length === 1 && /aria-disabled="true"/.test(spec.actions[0]) && /Type the vendor/.test(spec.actions[0]));
  assert(/Engine number/.test(spec.body) && /ENG-1/.test(spec.body) && /CH-1/.test(spec.body));
  const bare = reg.passNew({ jobId: 'j2' }, ctxFor('supervisor', { buses: [buses[1]], jobcards: [{ id: 'j2', busId: 'b2', status: 'open' }] }));
  assert((bare.body.match(/Not on the register/g) || []).length === 2, 'a bus with no engine or chassis says so, twice');
  const back = reg.passBack({ passId: 'gp-1' }, ctxFor('store', { buses, gatepasses: [pass('gp-1')] }));
  assert(/Sent out with serial ALT-77/.test(back.body)); assert(/Type the serial on the part/.test(back.actions[0]));
  assert(!/What they charged/.test(back.body), 'D12: a store keeper is not asked what the vendor charged');
  const owner = reg.passBack({ passId: 'gp-1' }, ctxFor('owner', { buses, gatepasses: [pass('gp-1')] }));
  assert(/What they charged/.test(owner.body));
  const done = reg.passBack({ passId: 'gp-1' }, ctxFor('owner', { buses, users: [{ id: 'u2', name: 'Ravi' }], gatepasses: [pass('gp-1', { status: 'returned', returnedAt: ago(1), returnedBy: 'u2' })] }));
  assert(/fl-callout-ok/.test(done.body) && /Ravi/.test(done.body) && !done.actions, 'already returned: a callout and no footer');
});

test('sheets: the pass sheet offers Print always and "Received back" only for an open pass', () => {
  const reg = App.registry().sheets;
  const open = reg.pass({ id: 'a' }, ctxFor('store', { buses, gatepasses: [pass('a')] }));
  assert(/Print/.test(open.actions.join('')) && /Received back/.test(open.actions.join('')));
  const shut = reg.pass({ id: 'a' }, ctxFor('store', { buses, gatepasses: [pass('a', { status: 'returned', returnedAt: ago(1), serialMismatch: true, returnSerial: 'ZZ' })] }));
  assert(/Print/.test(shut.actions.join('')) && !/Received back/.test(shut.actions.join('')));
  assert(/Did not match/.test(shut.body) && /k-b-red/.test(shut.body));
});

/* ----------------------------------------------------------------------------------- words, css, source rules */

const SRC = fs.readFileSync(path.join(NEXT, 'sheets', 'passes.js'), 'utf8');
const CSS = fs.readFileSync(path.join(NEXT, 'sheets', 'passes.css'), 'utf8');

test('words: every id the file asks for is registered, every gp word has English and Hindi', () => {
  const ids = {}; let m; const re = /\bt\('([A-Za-z0-9]+)'/g;
  while ((m = re.exec(SRC))) if (m[1] !== 'kitMon') ids[m[1]] = 1;   // kitMon0..11 is built, not named
  Object.keys(ids).forEach((id) => { assert.doesNotThrow(() => W.t(id, ['x', 'x', 'x']), id + ' is not registered'); });
  Object.keys(P.WORDS).forEach((id) => {
    assert(/^gp[A-Z]/.test(id), id + ' lacks the gp prefix');
    assert(P.WORDS[id].en, id + ' English');
    assert(P.WORDS[id].hi, id + ' Hindi is empty');
  });
});

/* A word whose Hindi slot holds its English (letters, not a format or a name the two languages share) is drawn in
   English on a Hindi screen (gaps sweep, A12). The print's labels are English by D10 and live in the print table. */
test('words: no gp word carries its English in the Hindi slot (A12)', () => {
  Object.keys(P.WORDS).forEach((id) => {
    const w = P.WORDS[id];
    assert(!(w.hi === w.en && /[A-Za-z]/.test(w.en.replace(/\{\d\}/g, ''))), id + ' has its English in the Hindi slot: ' + w.hi);
  });
});

test('words: no emoji or symbol in any string the file draws (U+2600-27BF); the rupee sign is allowed', () => {
  assert(!/[☀-➿\u{1F300}-\u{1FAFF}]/u.test(SRC), 'a banned symbol is in passes.js');
  assert(!/[☀-➿\u{1F300}-\u{1FAFF}]/u.test(CSS));
});

test('css: print stylesheet (separate element, A4, two copies, cut line), Hindi stack, tokens only, floor-safe', () => {
  assert(/\.gp-print \{ display: none; \}/.test(CSS));
  assert(/@media print/.test(CSS) && /@page \{ size: A4 portrait; margin: 12mm; \}/.test(CSS));
  assert(/body > \* \{ display: none !important; \}/.test(CSS) && /body > \.gp-print \{ display: block !important;/.test(CSS));
  assert(/\.gp-copy \+ \.gp-copy \{ border-top: 1px dashed var\(--ink\); \}/.test(CSS));
  assert(/height: 128mm/.test(CSS));
  assert(/:lang\(hi\) \.k-sheet\[data-sheet="pass"\] \.k-sheet-act \{ grid-template-columns: 1fr; \}/.test(CSS));
  const code = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  assert(!/#[0-9a-fA-F]{3,8}\b/.test(code), 'a hex colour');
  assert(!/rgba?\(/.test(code) && !/oklch|color-mix|inset:|@starting-style/.test(code));
  (code.match(/transition[^;]*;/g) || []).forEach((x) => assert(!/\b(?:[4-9]\d\d|\d{4,})ms/.test(x) && /transform|opacity/.test(x), x));
});

test('print: the slip is copied to its own element, not printed from the sheet; removed on afterprint and after 60 s', () => {
  assert(/createElement\('div'\)/.test(SRC) && /className = 'gp-print'/.test(SRC) && /appendChild\(host\)/.test(SRC));
  assert(/'afterprint'/.test(SRC) && /setTimeout\(clean, 60000\)/.test(SRC));
});

test('floor: a register draws at most 200 rows and the file keeps to ES5 (no arrow, let, const, template string)', () => {
  assert(/\bCAP = 200\b/.test(SRC));
  const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert(!/=>/.test(code) && !/\blet\b|\bconst\b/.test(code) && !/`/.test(code), 'ES6 syntax in passes.js');
});

/* ------------------------------------------------------------------------------------------------------ run */

(async () => {
  for (const q of queue) {
    try { await q.fn(); console.log('  ok  ' + q.name); }
    catch (e) { console.log(' FAIL ' + q.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok (' + queue.length + ')');
  process.exit(fails ? 1 : 0);
})();
