/* The owner's change log page (next/sheets/changelog.js; docs/v2/plan/saathi-next-changelog-ui.md 3, 4 and 6).
 * Node, no browser: the sheet's text for each kind of change and each kind of value, a word for every store the server
 * logs (read out of sync_server.py), the query each filter asks, older pages, the offline and failed states, the
 * owner-only gate and the entry points. The page against the real server: test_next_changelog_browser.js.
 *
 * Run: node test_next_changelog.js */
const assert = require('assert');
const path = require('path');
const fs = require('fs');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.stack || e).split('\n').slice(0, 5).join('\n        ')); fails++; }
}

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.S = { user: null, route: null, stack: [], cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
const CL = require(path.join(NEXT, 'sheets', 'changelog.js'));

const AT = new Date(2026, 11, 16, 14, 38).getTime();
Kit.setClock(() => AT);                       // "another year says its year" is told by this
const C = S.cache = {
  users: [{ id: 'u-vajid', name: 'Test Vajid' }, { id: 'u-owner', name: 'Test Owner' }, { id: 'u-zed', name: 'Test Zed' },
    { id: 'u-gone', name: 'Test Removed', _deleted: true }, { id: 'u-asha', name: 'Test Asha' }],
  buses: [{ id: 'bus-1', regNo: 'XX00 LK 0001' }, { id: 'bus-2', regNo: 'XX00 LK 0002' }],
  incidents: [{ id: 'i-zz7', busId: 'bus-1' }],
  drivers: [{ id: 'd-1', name: 'Test Arun' }],
  parts: [{ id: 'p-1', name: 'Test brake pads' }],
  vendors: [{ id: 'v-1', name: 'Test Traders' }]
};
const owner = { can: (c) => c === 'viewAdoption', now: () => AT };
const crew = { can: () => false, now: () => AT };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const has = (t, s) => assert.ok(t.indexOf(s) >= 0, '"' + s + '" is not in: ' + t);
const hasNot = (t, s) => assert.ok(t.indexOf(s) < 0, '"' + s + '" is in: ' + t);
const line = (o) => Object.assign({ id: 'cl-1', at: AT, store: 'fuel', recId: 'rec-zz9', action: 'edit', by: 'u-vajid', byName: 'Test Then', byRole: 'crewmanager',
  about: { busId: 'bus-1', at: AT - 86400000 }, fields: {} }, o);
const row = (o, open) => text(CL.rowFor(line(o), C, !!open));
const pair = (k, was, now, side) => CL.pairText(k, [was, now], C, side);

const edit = { fields: { pump: ['Pump A', 'Pump B'], full: [true, false], odometer: [239965, 239956], litres: [375, 357], note: ['', 'seen'] } };

test('an edit says who, what (bus and day), the first three fields with old and new, how many more, and the time', () => {
  const t = row(edit);
  has(t, 'Test Vajid changed a diesel fill XX00 LK 0001 · 15 Dec');
  has(t, 'Litres: 375 → 357 · Km reading: 239965 → 239956 · Full tank: yes → no');
  has(t, '+2 more');
  has(t, '14:38');
  hasNot(t, 'Pump A'); hasNot(t, 'rec-zz9');
});

test('tapped open, every changed field has a line of its own', () => {
  const html = CL.rowFor(line(edit), C, true), t = text(html);
  assert.strictEqual((html.match(/sh-wrap/g) || []).length, 5, html);
  ['Litres: 375 → 357', 'Full tank: yes → no', 'Pump: Pump A → Pump B', 'Note: seen'].forEach((s) => has(t, s));
  hasNot(t, 'more');
});

test('add, delete and restore show one side; what the title says is not repeated, and a deleted fill still says its litres', () => {
  const held = { busId: ['bus-1', null], at: [AT, null], litres: [357, null], createdAt: [AT, null], loggedAt: [AT, null], by: ['u-vajid', null],
    driverId: ['d-unknown', null], deletedAt: [null, AT], deletedBy: [null, 'u-vajid'], deleteReason: [null, 'Entered twice'] };
  const d = row({ action: 'delete', fields: held }, true);
  has(d, 'Test Vajid removed a diesel fill XX00 LK 0001');
  has(d, 'Litres: 357'); has(d, 'Why it was deleted: Entered twice');
  ['→', 'Bus:', 'Date:', 'Created', 'Logged', 'Driver', 'Deleted:', 'Deleted by'].forEach((s) => hasNot(d, s));
  const a = row({ action: 'add', fields: { busId: [null, 'bus-1'], at: [null, AT], litres: [null, 120], createdAt: [null, AT], by: [null, 'u-vajid'] } }, true);
  has(a, 'Test Vajid added a diesel fill'); has(a, 'Litres: 120');
  ['→', 'Bus:', 'Date:', 'Created', 'Logged by'].forEach((s) => hasNot(a, s));
  const r = row({ action: 'restore', fields: { litres: [null, 357], deletedAt: [AT, null], deletedBy: ['u-owner', null] } }, true);
  has(r, 'Test Vajid put back a diesel fill'); has(r, 'Litres: 357'); hasNot(r, '→'); hasNot(r, 'Deleted');
  /* removed and put back are the diesel calendar's words, for a fill of diesel or DEF; everything else is deleted and restored */
  has(row({ store: 'def', action: 'delete', fields: { litres: [20, null] } }, true), 'Test Vajid removed ');
  has(row({ store: 'def', action: 'restore', fields: { litres: [null, 20] } }, true), 'Test Vajid put back ');
  has(row({ store: 'parts', action: 'delete', fields: { name: ['Air filter', null] } }, true), 'Test Vajid deleted ');
  has(row({ store: 'parts', action: 'restore', fields: { name: [null, 'Air filter'] } }, true), 'Test Vajid restored ');
  /* somebody else's name on a record is news; the writer's own is not */
  has(row({ action: 'add', fields: { by: [null, 'u-owner'] } }, true), 'Logged by: Test Owner');
});

test('who: the login\'s name now, else the name in the line, else "A login that is gone"', () => {
  has(row({ by: 'u-vajid', byName: 'Old Name' }), 'Test Vajid changed');
  has(row({ by: 'u-x', byName: 'Test Then' }), 'Test Then changed');
  const t = row({ by: 'u-x', byName: null });
  has(t, 'A login that is gone changed'); hasNot(t, 'u-x');
});

test('a job sent back, an Inbox row put away and the crew\'s tick read in words, in both languages', () => {
  const job = row({ store: 'jobcards', about: { busId: 'bus-1' }, fields: { reworks: [[], ['Test: still leaking']], reworkCount: [null, 1] } }, true);
  has(job, 'Why it was sent back: added Test: still leaking'); has(job, 'Times sent back: 1');
  const away = { store: 'meta', action: 'add', about: { kind: 'busPaper', busId: 'bus-1' }, fields: { state: [null, 'away'], until: [null, AT] } };
  const t = row(away, true);
  has(t, 'Test Vajid added an Inbox row'); has(t, 'bus paper'); has(t, 'State: put away'); has(t, 'Away until: 16 Dec'); hasNot(t, 'garage');
  const puc = row({ store: 'meta', about: { busId: 'bus-1', type: 'road tax', kind: 'busPaper' }, fields: {} });
  has(puc, 'XX00 LK 0001 · Road tax · bus paper');
  has(row({ store: 'meta', about: { kind: 'challan' }, fields: { state: ['away', 'back'] } }, true), 'State: put away → brought back');
  has(row({ store: 'meta', about: {}, fields: { labourRate: [400, 450] } }, true), 'the garage');
  has(row({ store: 'driverreports', about: {}, fields: { unsafe: [null, true] } }, true), 'Not safe to drive: yes');
});

test('the fields people ask about come first, the rest by the alphabet; an unknown one reads in plain letters', () => {
  const t = row({ fields: { zebraCount: [1, 2], vendorRef: ['a', 'b'], status: ['open', 'done'], litres: [1, 2] } }, true);
  const at = ['Litres:', 'Status:', 'Vendor ref: a → b', 'Zebra count:'].map((s) => t.indexOf(s));
  assert.ok(at.every((x, i) => x >= 0 && (!i || x > at[i - 1])), t);
});

/* the words of a paper, an item and a bus belong to other parts of the app: first without them, then with */
test('a path reads in plain letters where the part that has its word is not loaded', () => {
  assert.strictEqual(CL.fieldWord('docs/license/expiry', C), 'License, valid until');
  assert.strictEqual(CL.fieldWord('items/ac/ok', C), 'Ac, in order');
  assert.strictEqual(CL.fieldWord('items/tyres', C), 'Tyres');
});
global.fmt = require(path.join(ROOT, 'v2', 'fmt.js'));
['sheets/crew.js', 'screens/tonight.js', 'sheets/busadmin.js'].forEach((f) => require(path.join(NEXT, f)));
global.NextToday = require(path.join(NEXT, 'screens', 'today.js'));     // the app's grouping of a rupee figure
test('a path is named by its paper, item or bus, then the field', () => {
  assert.strictEqual(pair('docs/license/expiry', new Date(2027, 0, 3).getTime(), new Date(2032, 0, 3).getTime()), 'Licence, valid until: 3 Jan 2027 → 3 Jan 2032');
  assert.strictEqual(CL.fieldWord('docs/Insurance/expiry', C), 'Insurance, valid until');
  assert.strictEqual(pair('items/ac/ok', true, false), 'AC, in order: yes → no');
  assert.strictEqual(CL.fieldWord('buses/bus-2/running', C), 'XX00 LK 0002, runs that night');
  assert.strictEqual(CL.fieldWord('buses/bus-unknown/running', C), 'Bus, runs that night');
});

test('values: money, times and days', () => {
  assert.strictEqual(pair('cost', 123456, 1500.5), 'Amount: ₹1,23,456 → ₹1,500.50');
  assert.strictEqual(CL.valText('amount', 12.999, C), '₹13', 'paise that round up to a rupee');
  assert.strictEqual(CL.valText('amount', -40, C), '−₹40');
  assert.strictEqual(CL.valText('at', AT, C), '16 Dec 14:38');
  assert.strictEqual(CL.valText('closedAt', AT, C), '16 Dec 14:38');
  assert.strictEqual(CL.valText('at', new Date(2026, 11, 3).getTime(), C), '3 Dec', 'midnight is the day');
  assert.strictEqual(CL.valText('expiry', AT, C), '16 Dec');
  assert.strictEqual(CL.valText('dob', AT, C), '16 Dec');
  assert.strictEqual(CL.valText('billDate', '2026-12-31', C), '31 Dec');
  assert.strictEqual(CL.valText('at', new Date(2025, 11, 3).getTime(), C), '3 Dec 2025', 'another year says its year');
});

test('values: yes and no, codes, ids, photos, changed, and two that read the same', () => {
  assert.strictEqual(pair('towed', false, true), 'Towed: no → yes');
  assert.strictEqual(pair('status', 'open', 'in-progress'), 'Status: open → being worked on');
  assert.strictEqual(pair('priority', 'high', 'very_odd'), 'Priority: high → very odd');
  assert.strictEqual(pair('category', 'AC', 'Engine'), 'Group: AC → Engine', 'a word somebody typed keeps its capitals');
  assert.strictEqual(pair('busId', 'bus-1', 'bus-2'), 'Bus: XX00 LK 0001 → XX00 LK 0002');
  assert.strictEqual(pair('vendorId', '', 'v-1'), 'Supplier: Test Traders');
  assert.strictEqual(pair('jobId', 'j-abc123', 'j-def456'), 'Job card: changed');
  assert.strictEqual(pair('photo', '', '(photo)'), 'Photo: added');
  assert.strictEqual(pair('photo', '(photo)', null), 'Photo: removed');
  assert.strictEqual(pair('photo', '(photo)', '(photo)'), 'Photo: changed');
  assert.strictEqual(pair('photo', null, '(photo)', true), 'Photo: added', 'a new record too');
  assert.strictEqual(pair('photo', '(photo)', null, true), 'Photo: removed', 'and a deleted one');
  assert.strictEqual(pair('notes', '(changed)', '(changed)'), 'Notes: changed');
  assert.strictEqual(pair('at', AT, AT + 1000), 'Date: changed');
});

test('lists: what came, what went, both, names, amounts, status, three and more, counted photos', () => {
  const l = (was, now) => pair('partsUsed', was, now);
  assert.strictEqual(l([], [{ partId: 'p-1', qty: 2 }]), 'Parts used: added Test brake pads × 2');
  assert.strictEqual(l([{ name: 'Oil filter', qty: 1 }], []), 'Parts used: removed Oil filter × 1');
  assert.strictEqual(l([{ name: 'Oil filter' }], [{ partName: 'Belt' }]), 'Parts used: Oil filter → Belt');
  assert.strictEqual(pair('expenses', [], [{ cat: 'toll', amount: 450 }]), 'Expenses: added toll ₹450');
  assert.strictEqual(pair('partRequests', [], [{ name: 'Belt', status: 'requested' }]), 'Parts asked for: added Belt, asked for');
  assert.strictEqual(pair('assignees', [], [{ userId: 'u-asha' }, 'u-zed']), 'Mechanics: added Test Asha, Test Zed');
  const five = ['A', 'B', 'C', 'D', 'E'].map((n) => ({ name: n }));
  assert.strictEqual(l([], five), 'Parts used: added A, B, C, +2 more');
  const six = ['A', 'B', 'C', 'D', 'E', 'F'].map((n) => ({ name: n }));
  assert.strictEqual(l([], six.concat([4])), 'Parts used: added A, B, C, +7 more', 'six sent, four more said as a number');
  assert.strictEqual(pair('beforePhotos', [], ['(photo)', '(photo)']), 'Photos before: added 2 photos');
  assert.strictEqual(pair('stops', [], [{}, {}, {}]), 'Stops: added 3 items');
  assert.strictEqual(pair('stops', [], [5]), 'Stops: added 1 item', 'a number alone is an entry, not a count');
  assert.strictEqual(l(['(changed)'], ['(changed)']), 'Parts used: changed');
  assert.strictEqual(l(['(changed)', '(changed)'], ['(changed)', '(changed)']), 'Parts used: changed');
  assert.strictEqual(pair('partsUsed', [{ name: 'Belt' }], null, true), 'Parts used: Belt', 'one side of a deleted record');
});

/* ---- every store the server logs, read out of the server ---- */
const SERVER = fs.readFileSync(path.join(ROOT, 'sync_server.py'), 'utf8');
const block = (start, end) => { const a = SERVER.indexOf('\n' + start); assert.ok(a >= 0, start); return SERVER.slice(a + 1, SERVER.indexOf(end, a + 1)).replace(/#.*$/gm, ''); };
const quoted = (s) => (s.match(/"([^"]+)"/g) || []).map((x) => x.slice(1, -1));
const WRITTEN = (block('WRITE_ROLES = {', '\n}').match(/^ {4}"\w+"(?=:)/gm) || []).map((x) => x.trim().slice(1, -1));
const SKIP = new Set(quoted(block('CHANGELOG_SKIP = ', '\n')).concat(quoted(block('SERVER_INGEST_ONLY = {', '}'))));
const ABOUT = {};
(block('_CL_ABOUT = {', '\n}').match(/"\w+": \([^)]*\)/g) || []).forEach((m) => { const q = quoted(m); ABOUT[q[0]] = q.slice(1); });
const LOGGED = WRITTEN.filter((s) => !SKIP.has(s));
const DAYTIME = new Date(2026, 11, 3, 9, 15).getTime();
/* for each key of `about`: what the server would keep, and what the line must then say */
const GIVEN = { busId: ['bus-1', 'XX00 LK 0001'], driverId: ['d-1', 'Test Arun'], crewId: ['d-1', 'Test Arun'], userId: ['u-asha', 'Test Asha'],
  partId: ['p-1', 'Test brake pads'], at: [DAYTIME, '3 Dec'], startedAt: [DAYTIME, '3 Dec'], date: ['2026-12-04', '4 Dec'], day: ['2026-12-05', '5 Dec'],
  label: ['Test front left', 'Test front left'], kind: ['tyre', 'tyre'], problem: ['Test brake noise', 'Test brake noise'], crewName: ['Test Bhanu', 'Test Bhanu'],
  regNo: ['XX00 LK 0009', 'XX00 LK 0009'], name: ['Test Chetan', 'Test Chetan'], billNo: ['TB-44', 'TB-44'], supplier: ['Test Stores', 'Test Stores'],
  no: ['GP-7', 'GP-7'], unitName: ['Test turbo', 'Test turbo'], number: ['TEST/0001', 'TEST/0001'], incidentId: ['i-zz7', 'XX00 LK 0001'] };

test('the server\'s stores were read', () => {
  assert.ok(LOGGED.length >= 25 && LOGGED.indexOf('fuel') >= 0 && LOGGED.indexOf('users') >= 0 && LOGGED.indexOf('usage') < 0, LOGGED.join());
  assert.deepStrictEqual(ABOUT.components, ['label', 'kind', 'busId']);
  assert.ok(Object.keys(ABOUT).length >= 17, Object.keys(ABOUT).join());
});

test('every store that is logged has a word of its own, in both languages', () => {
  const bad = [];
  ['en', 'hi'].forEach((lang, i) => {
    W.setLang(lang);
    LOGGED.forEach((s) => {
      const own = CL.THINGS[s], t = row({ store: s, about: {} });
      if (!own || own[i] === CL.THINGS.other[i] || t.indexOf(own[i]) < 0 || (i === 1 && !/[\u0900-\u097F]|AdBlue/.test(own[i]))) bad.push(lang + ' ' + s + ': ' + t);
    });
  });
  W.setLang('en');
  assert.deepStrictEqual(bad, []);
});

test('a picture deleted for good: who, and that it was one; never the name of its file', () => {
  const o = { store: 'uploads', recId: 'ab12-t.jpg', action: 'delete', about: {}, fields: { photo: ['/uploads/ab12-t.jpg', null] } };
  has(row(o), 'Test Vajid deleted a stored photo or paper'); hasNot(row(o, true), 'ab12');
});

test('a line shows everything it is about, by name, and never the record\'s id', () => {
  const bad = [];
  LOGGED.forEach((s) => {
    const keys = ABOUT[s] || ['name', 'regNo'];
    /* two are left out on purpose: a part's kind where it has a label, a registration after a name */
    const dropped = (k, all) => (k === 'kind' && all.indexOf('label') >= 0) || (k === 'regNo' && !ABOUT[s] && all.indexOf('name') >= 0);
    [keys, keys.filter((k) => k !== 'label' && k !== 'name')].forEach((some) => {
      const about = {}; some.forEach((k) => { assert.ok(GIVEN[k], 'the test has no value for ' + k + ' of ' + s); about[k] = GIVEN[k][0]; });
      const t = row({ store: s, about: about });
      some.forEach((k) => { if (!dropped(k, some) && t.indexOf(GIVEN[k][1]) < 0) bad.push(s + ' ' + k + ': ' + t); });
      if (/rec-zz9|bus-1|d-1|p-1|u-asha|i-zz7|2026-|undefined/.test(t)) bad.push(s + ' says an id or a raw value: ' + t);
    });
  });
  assert.deepStrictEqual(bad, []);
  has(row({ store: 'jobcards', about: { problem: 'x'.repeat(60) } }), ' ' + 'x'.repeat(42) + '…');
  hasNot(row({ store: 'trips', about: { busId: 'bus-unknown' } }), 'bus-unknown');
});

/* ---- nothing reads as program text ---- */
const ODD = [[null, null], ['', ''], [0, false], [NaN, 1], [null, NaN], [Infinity, -Infinity], [{ a: { b: 1 } }, { a: 2 }], [[], []], [[[1, 2], [3]], [[null]]],
  [[1, 2, 3], [4]], [[null, {}], [undefined]], [[{ name: 'x', status: '(changed)', qty: 1 }], [{ type: '(changed)' }]], [[5], ['(photo)']], ['(photo)', '(changed)'],
  ['x'.repeat(5000), 'y'.repeat(5000)], [undefined, undefined], [true, {}], [1e15, -1],
  [['(changed)'], ['(changed)']], ['data:image/png;base64,AAAA', 'https://example.invalid/a.jpg']];
const KEYS = ['litres', 'cost', 'at', 'expiry', 'status', 'type', 'busId', 'by', 'jobId', 'partsUsed', 'stops', 'photo', 'docs/license/expiry', 'items/ac/ok',
  'buses/bus-9/running', 'made_up_key', 'constructor'];
const PROGRAM = /undefined|null|NaN|Infinity|\[object|\{|_|\(photo\)|\(changed\)|data:|u-unknown1|bus-unknown1|function/;

test('no odd value or key reads as program text', () => {
  const bad = [];
  const see = (t, what) => { if (PROGRAM.test(t) && bad.length < 8) bad.push(what + ' → ' + t.slice(0, 120)); };
  KEYS.forEach((k) => ODD.forEach((p, i) => {
    const what = k + ' odd ' + i;
    try {
      [false, true].forEach((side) => see(pair(k, p[0], p[1], side), what));
      p.forEach((v) => { const t = CL.valText(k, v, C); if (t !== null) see(String(t), what + ' valText'); });
      ['add', 'edit', 'delete', 'restore', 'some_action'].forEach((action) => {
        const f = {}; f[k] = p;
        [false, true].forEach((open) => see(row({ action: action, fields: f }, open), what + ' ' + action));
      });
    } catch (e) { if (bad.length < 8) bad.push(what + ' threw ' + e.message); }
  }));
  /* a code the page has no word for. Under any other key an underscore is something a person typed, and stays */
  ['status', 'priority', 'role', 'mode', 'type', 'kind'].forEach((k) => {
    see(pair(k, 'some_new_code', 'Other_Code'), k + ' unknown code');
    see(row({ store: 'components', about: { kind: 'some_new_kind' }, fields: { partsUsed: [[], [{ type: 'some_new_type', status: 'a_new_one' }]] } }, true), k + ' in a list');
  });
  ['by', 'jobId', 'busId', 'driverId', 'vendorId', 'partId', 'closedBy'].forEach((k) => {
    see(pair(k, 'u-unknown1', 'bus-unknown1'), k + ' unknown id');
    see(row({ action: 'add', about: {}, fields: { [k]: [null, 'u-unknown1'] } }, true), k + ' unknown id added');
  });
  /* what a line is about can be odd as well: one such line kept the owner's whole list on "Loading" (review of 22 Dec) */
  ['https://x', '', 0, null, true].forEach((v) => ['kind', 'label', 'name', 'busId', 'at', 'type', 'cat', 'no'].forEach((k) => {
    try { see(row({ store: 'components', about: { [k]: v }, fields: { serial: ['a', 'b'] } }), 'about ' + k + ' ' + v); } catch (e) { bad.push('about ' + k + ' ' + v + ' threw ' + e.message); }
  }));
  assert.deepStrictEqual(bad, []);
  assert.doesNotThrow(() => CL.rowFor({ id: 'cl-bare', at: AT, store: 'constructor' }, {}, true));
  see(row({ store: 'some_new_store', about: undefined, fields: undefined, action: undefined, by: undefined, byName: undefined }), 'a bare line');
  assert.deepStrictEqual(bad, []);
});

test('text from a record is escaped: a name, a value, a field key, what the line is about', () => {
  const evil = '<img src=x onerror=1>', f = { name: ['a', evil], lines: [[], [{ name: evil }]] };
  f[evil] = ['a', 'b'];
  f['docs/' + evil + '/expiry'] = [1, 2];
  const r = line({ store: 'buses', by: 'u-x', byName: evil, about: { name: evil }, fields: f });
  [false, true].forEach((open) => { const h = CL.rowFor(r, C, open); hasNot(h, '<img'); has(h, '&lt;img'); });
  hasNot(CL.bodyHtml({ state: 'ready', rows: [r], more: false, since: AT, one: null, ui: { kind: 'all', by: 'u-x', byName: evil, open: null } }), '<img');
});

/* ---- the query and the page ---- */
test('the query: one record; one kind; Money; Other; a person; an older page', () => {
  const q = (ui, one, last) => CL.query({ one: one || null, ui: Object.assign({ kind: 'all', by: '' }, ui) }, last);
  assert.deepStrictEqual(q({ kind: 'def', by: 'u-vajid' }, { store: 'fuel', recId: 'f-1' }), { limit: 200, store: 'fuel', id: 'f-1' });
  assert.deepStrictEqual(q({}), { limit: 200 });
  assert.deepStrictEqual(q({ kind: 'def' }), { limit: 200, store: 'def' });
  assert.deepStrictEqual(q({ kind: 'money' }), { limit: 200, store: 'purchases,vendors,trips' });
  const named = [];
  CL.KINDS.forEach((k) => (k.stores || []).forEach((s) => named.push(s)));
  assert.deepStrictEqual(q({ kind: 'other' }), { limit: 200, not: named.join(',') });
  assert.deepStrictEqual(named.slice().sort(), ['buses', 'def', 'drivers', 'fuel', 'jobcards', 'parts', 'purchases', 'trips', 'users', 'vendors']);
  assert.deepStrictEqual(q({ by: 'u-vajid' }), { limit: 200, by: 'u-vajid' });
  assert.deepStrictEqual(q({ kind: 'fuel' }, null, { at: 123, id: 'cl-z' }), { limit: 200, store: 'fuel', before: 123, last: 'cl-z' });
});

const state = (o) => Object.assign({ state: 'ready', older: '', rows: [], more: false, since: null, why: '', code: 0, one: null, ui: { kind: 'all', by: '', byName: '', open: null } }, o);
const page = (o) => CL.bodyHtml(state(o));
const rows = [];
for (let i = 0; i < 30; i++) rows.push(line(Object.assign({ id: 'cl-r' + i, at: AT - i * 3600000 }, edit)));

test('the list is grouped by day, newest first, every line once', () => {
  const t = text(page({ rows: rows, since: new Date(2026, 10, 2).getTime() })), html = page({ rows: rows });
  assert.strictEqual((html.match(/data-act="clRow"/g) || []).length, 30);
  assert.strictEqual((html.match(/k-section-t/g) || []).length, 2, 'two days, two heads');
  assert.ok(t.indexOf('16 Dec') >= 0 && t.indexOf('15 Dec Test', t.indexOf('16 Dec')) > 0, t.slice(0, 300));
  has(t, 'Changes are kept since 2 Nov.');
});

test('"Show older changes" only when there is more; while loading and after a failure the list is still there', () => {
  const lines = (h) => (h.match(/data-act="clRow"/g) || []).length;
  assert.ok(!/clOlder/.test(page({ rows: rows })));
  const more = page({ rows: rows, more: true, since: AT });
  assert.ok(/data-act="clOlder"/.test(more)); has(text(more), 'Show older changes'); hasNot(text(more), 'kept since'); hasNot(more, 'aria-disabled');
  const busy = page({ rows: rows, more: true, older: 'loading' });
  has(text(busy), 'Loading older changes'); has(busy, 'aria-disabled="true"'); assert.strictEqual(lines(busy), 30);
  const no = page({ rows: rows, more: true, older: 'trouble', why: 'offline' });
  has(text(no), 'No signal'); assert.ok(/data-act="clOlder"/.test(no)); assert.strictEqual(lines(no), 30);
});

test('empty, with and without a filter, says from when the log is kept', () => {
  const none = text(page({}));
  has(none, 'No changes yet'); has(none, 'The log starts with the next change.');
  has(text(page({ since: AT })), 'Changes are kept since 16 Dec.');
  has(text(page({ ui: { kind: 'fuel', by: '', open: null } })), 'No changes match');
  has(text(page({ ui: { kind: 'all', by: 'u-vajid', byName: 'Test Vajid', open: null } })), 'No changes match');
});

test('offline and failed each say so, with a row to try again', () => {
  const off = page({ state: 'trouble', why: 'offline' });
  has(text(off), 'No signal. The change log is on the server.'); assert.ok(/data-act="clRetry"/.test(off));
  const f = page({ state: 'trouble', why: 'failed', code: 500 });
  has(text(f), 'Could not load the change log (500)'); assert.ok(/data-act="clRetry"/.test(f));
});

test('the person list: those in the lines first, then the other logins by name, deleted ones not', () => {
  const list = CL.people([line({ by: 'u-zed' }), line({ by: 'u-left', byName: 'Test Left' }), line({ by: 'u-zed' })], C);
  assert.deepStrictEqual(list.map((p) => p.title), ['Test Zed', 'Test Left', 'Test Asha', 'Test Owner', 'Test Vajid']);
});

test('only the owner opens it', () => {
  has(text(CL.changesSpec(undefined, crew).body), 'You cannot open this');
  assert.ok(!/clKind/.test(CL.changesSpec(undefined, crew).body));
  const sp = CL.changesSpec({ store: 'fuel', recId: 'f-1' }, owner);
  assert.strictEqual(sp.title, 'Changes to this record');
  assert.ok(!/clKind|clWho/.test(sp.body), 'one record has no filters');
  const all = CL.changesSpec(undefined, owner);
  assert.strictEqual(all.title, 'Change log');
  assert.ok(/clKind/.test(all.body) && /clWho/.test(all.body));
});

test('entry points: Me has the row for the owner, the fill sheet slot is the owner\'s, and the file is in the shell', () => {
  const prof = fs.readFileSync(path.join(NEXT, 'screens', 'profile.js'), 'utf8');
  assert.ok(/ctx\.can\('viewAdoption'\)\) extra\.push\(K\.row\(\{ act: 'pfOpen', args: 'changes'/.test(prof));
  const slot = (ctx) => App.slotRows('fillActions', ctx, { kind: 'fuel', id: 'f-1' });
  assert.ok(slot(owner).some((r) => /Show changes/.test(r)), 'owner sees Show changes');
  assert.ok(!slot({ can: (c) => c !== 'viewAdoption', now: () => AT }).some((r) => /Show changes/.test(r)), 'nobody else does');
  assert.ok(/sheets\/changelog\.js/.test(fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8')));
  assert.ok(/'sheets\/changelog\.js'/.test(fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8')));
});

test('Sync.changelog asks /v2/data/changelog, and the server answers that path', () => {
  const sync = fs.readFileSync(path.join(ROOT, 'v2', 'sync.js'), 'utf8');
  assert.ok(/ownAnswer\('\/changelog'/.test(sync) && /return \{ start,[^}]*[ ,]changelog,/.test(sync));
  assert.ok(/"\/changelog",/.test(SERVER));
});

test('every word has Hindi, and no rendered string holds an emoji', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'changelog.js'), 'utf8');
  assert.deepStrictEqual(W.missing().filter((k) => /^cl|^pfChangelog|^adPl_changes/.test(k)), []);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src));
});

console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
