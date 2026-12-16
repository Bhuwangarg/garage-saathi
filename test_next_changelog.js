/* The owner's change log page (next/sheets/changelog.js; docs/v2/plan/saathi-next-changelog-ui.md 3-4).
 * Node, no browser: the sheet's text for each kind of change, the query each filter asks the server, the 200 cap,
 * the offline and failed states, the owner-only gate, and the two entry points.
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

S.cache = {
  users: [{ id: 'u-vajid', name: 'Vajid' }, { id: 'u-owner', name: 'Owner' }],
  buses: [{ id: 'bus-1', regNo: 'MP44ZF2198' }]
};
const AT = new Date(2026, 11, 16, 14, 38).getTime();
const owner = { can: (c) => c === 'viewAdoption', now: () => AT };
const crew = { can: () => false, now: () => AT };
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');

const edit = { id: 'cl-1', at: AT, store: 'fuel', recId: 'f-1', action: 'edit', by: 'u-vajid', byRole: 'crewmanager',
  fields: { litres: [375, 357], odometer: [239965, 239956], busId: ['bus-1', 'bus-1'], pump: ['A', 'B'], full: [true, false] } };

test('an edit says who changed which fill, and the first three fields with old and new', () => {
  const t = text(CL.rowFor(edit, S.cache, false));
  assert.ok(/Vajid changed a diesel fill MP44ZF2198/.test(t), t);
  assert.ok(/Litres: 375 → 357/.test(t), t);
  assert.ok(/\+2 more/.test(t), t);
  assert.ok(/14:38/.test(t), t);
});

test('tapped open, every changed field is on a line of its own', () => {
  const t = text(CL.rowFor(edit, S.cache, true));
  ['Litres: 375 → 357', 'Pump: A → B', 'Full tank: yes → no'].forEach((s) => assert.ok(t.indexOf(s) >= 0, s + ' in ' + t));
  assert.ok(!/more/.test(t));
});

test('an add shows only the new values; delete and restore say so', () => {
  const add = { id: 'cl-2', at: AT, store: 'buses', recId: 'bus-9', action: 'add', by: 'u-owner', fields: { regNo: [null, 'MP09AB1234'] } };
  const t = text(CL.rowFor(add, S.cache, false));
  assert.ok(/Owner added bus MP09AB1234/.test(t), t);
  assert.ok(/Registration: MP09AB1234/.test(t) && !/→/.test(t), t);
  assert.ok(/Vajid deleted a diesel fill/.test(text(CL.rowFor(Object.assign({}, edit, { action: 'delete' }), S.cache, false))));
  assert.ok(/Vajid restored a diesel fill/.test(text(CL.rowFor(Object.assign({}, edit, { action: 'restore' }), S.cache, false))));
});

test('a field with no word of its own shows its key; a record of another kind shows its store and id', () => {
  const r = { id: 'cl-3', at: AT, store: 'gatepasses', recId: 'gp-123', action: 'edit', by: 'u-x', fields: { vendorRef: ['a', 'b'] } };
  const t = text(CL.rowFor(r, S.cache, false));
  assert.ok(/u-x changed gatepasses gp-123/.test(t), t);
  assert.ok(/vendorRef: a → b/.test(t), t);
});

test('the query: one record, or the kind and the person chosen', () => {
  assert.deepStrictEqual(CL.query({ one: { store: 'fuel', recId: 'f-1' }, ui: { kind: 'all', by: '' } }), { limit: 200, store: 'fuel', id: 'f-1' });
  assert.deepStrictEqual(CL.query({ one: null, ui: { kind: 'def', by: 'u-vajid' } }), { limit: 200, store: 'def', by: 'u-vajid' });
  assert.deepStrictEqual(CL.query({ one: null, ui: { kind: 'all', by: '' } }), { limit: 200 });
});

test('the list is grouped by day, capped at 200 with a foot', () => {
  const rows = [];
  for (let i = 0; i < 230; i++) rows.push(Object.assign({}, edit, { id: 'cl-r' + i, at: AT - i * 3600000 }));
  const html = CL.bodyHtml({ state: 'ready', rows, more: true, ui: { kind: 'all', by: '', open: null }, one: null }, owner);
  assert.strictEqual((html.match(/data-act="clRow"/g) || []).length, 200);
  assert.ok(/Showing the latest 200/.test(text(html)));
  assert.ok(/16 Dec/.test(text(html)) && /15 Dec/.test(text(html)));
});

test('offline and failed each say so with a row to try again; nothing found says when the log started', () => {
  const base = { rows: [], ui: { kind: 'all', by: '', open: null }, one: null };
  assert.ok(/No signal/.test(text(CL.bodyHtml(Object.assign({ state: 'offline' }, base), owner))));
  const f = CL.bodyHtml(Object.assign({ state: 'failed', code: 403 }, base), owner);
  assert.ok(/Could not load the change log \(403\)/.test(text(f)) && /data-act="clRetry"/.test(f));
  assert.ok(/No changes yet/.test(text(CL.bodyHtml(Object.assign({ state: 'ready' }, base), owner))));
  assert.ok(/No changes match/.test(text(CL.bodyHtml(Object.assign({ state: 'ready' }, base, { ui: { kind: 'fuel', by: '', open: null } }), owner))));
});

test('only the owner opens it', () => {
  assert.ok(/You cannot open this/.test(text(CL.changesSpec(undefined, crew).body)));
  const sp = CL.changesSpec({ store: 'fuel', recId: 'f-1' }, owner);
  assert.strictEqual(sp.title, 'Changes to this record');
  assert.ok(!/clKind/.test(sp.body), 'one record has no kind chips');
  assert.ok(/clKind/.test(CL.changesSpec(undefined, owner).body));
});

test('entry points: Me has the row for the owner, the fill sheet slot is the owner\'s, and the file is in the shell', () => {
  const prof = fs.readFileSync(path.join(NEXT, 'screens', 'profile.js'), 'utf8');
  assert.ok(/ctx\.can\('viewAdoption'\)\) extra\.push\(K\.row\(\{ act: 'pfOpen', args: 'changes'/.test(prof));
  const rows = App.slotRows ? App.slotRows('fillActions', owner, { kind: 'fuel', id: 'f-1' }) : [];
  assert.ok(rows.some((r) => /Show changes/.test(r)), 'owner sees Show changes');
  const none = App.slotRows ? App.slotRows('fillActions', crew, { kind: 'fuel', id: 'f-1' }) : ['x'];
  assert.ok(!none.some((r) => /Show changes/.test(r)), 'crew manager does not');
  assert.ok(/sheets\/changelog\.js/.test(fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8')));
  assert.ok(/'sheets\/changelog\.js'/.test(fs.readFileSync(path.join(NEXT, 'sw.js'), 'utf8')));
});

test('Sync.changelog asks /v2/data/changelog, and the server answers that path', () => {
  const sync = fs.readFileSync(path.join(ROOT, 'v2', 'sync.js'), 'utf8');
  assert.ok(/ownAnswer\('\/changelog'/.test(sync) && /crewReviews, changelog,/.test(sync));
  assert.ok(/"\/changelog",/.test(fs.readFileSync(path.join(ROOT, 'sync_server.py'), 'utf8')));
});

test('every word has Hindi, and no rendered string holds an emoji', () => {
  const src = fs.readFileSync(path.join(NEXT, 'sheets', 'changelog.js'), 'utf8');
  assert.deepStrictEqual(W.missing().filter((k) => /^cl|^pfChangelog|^adPl_changes/.test(k)), []);
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src));
});

console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
