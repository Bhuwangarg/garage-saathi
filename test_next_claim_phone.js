/* The claim on a phone, in a real page: what a sheet opened from the claim shows when the claim is already the second
 * sheet. Run: node test_next_claim_phone.js   (Chrome, no server; exits non-zero on any failure)
 *
 * Why it exists (16 Dec review of saathi-next-claims, finding 1): the kit keeps at most two sheets, and a third took
 * the second's body and title but left the second's footer. On a phone the claim is always the second sheet (Inbox
 * item, then the claim; or the person page, then the claim), so "Told the insurer another way", "Add an insurer",
 * "Open {insurer}" and "Open the bus's papers" each drew their form under the claim's dead Send and Told, with no Save.
 * test_next_claim.js drives the sheets through a stub kit and could not see it.
 *
 * Held here:
 *   1. the kit: a third sheet brings its own footer and its own name; one with no actions leaves no footer behind
 *   2. the real claim over a first sheet: "Told the insurer another way" shows "Record as told", and the claim's
 *      Send and Told are gone; the told form saves, and the claim comes back when it closes
 *   3. the same for "Add an insurer": its Save is there
 *
 * Each claim was broken once and watched go red: the kit's footer swap taken out fails 1, 2 and 3. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

/* the records: one accident five hours ago on a bus with an Insurance paper; insurers as each test needs */
const HARNESS = `
  var NOW = Date.now(), sheets = {}, PUTS = [];
  window.cache = { incidents: [{ id: 'i1', driverId: 'd1', busId: 'b1', type: 'accident', at: NOW - 5 * 3600000 }], claims: [],
    buses: [{ id: 'b1', regNo: 'RJ14 PA 1023', docs: [{ type: 'Insurance', number: 'POL-1', expiry: '2027-06-01' }] }],
    drivers: [{ id: 'd1', name: 'Ramesh', docs: {} }], meta: [{ key: 'garage', insurers: [] }], users: [] };
  function byKey(s, r) { return s === 'meta' ? r.key : r.id; }
  window.DB = {
    get: function (s, id) { var r = (cache[s] || []).filter(function (x) { return byKey(s, x) === id; })[0]; return Promise.resolve(r ? JSON.parse(JSON.stringify(r)) : undefined); },
    put: function (s, o) { PUTS.push([s, o]); cache[s] = (cache[s] || []).filter(function (x) { return byKey(s, x) !== byKey(s, o); }).concat([o]); return Promise.resolve(o); },
    all: function (s) { return Promise.resolve((cache[s] || []).slice()); }
  };
  window.PUTS = PUTS;
  window.S = { user: { id: 'u1', role: 'owner', name: 'Owner' }, cache: cache };
  function ctx() {
    return { user: S.user, role: 'owner', can: function () { return true; }, now: function () { return Date.now(); },
      rows: function (s) { return cache[s] || []; }, load: function () { return Promise.resolve(); },
      write: function (s, o) { return DB.put(s, o); }, open: function (n, a, o) { return App.sheet(n, a, o); }, redraw: function () {}, go: function () {} };
  }
  /* App.sheet as next/app.js draws it: the spec opened by the kit, then onOpen with the handle */
  window.App = { defineSheet: function (n, f) { sheets[n] = f; }, screen: function () {},
    sheet: function (n, a) { var s = sheets[n](a, ctx()); if (!s) return null; var o = {}; for (var k in s) o[k] = s[k]; if (!o.name) o.name = n;
      var h = Kit.sheet.open(o); if (h && s.onOpen) s.onOpen(h); return h; } };
  /* the server: the preview never answers (Send stays off; nothing here is about Send) */
  window.Sync = { claimPreview: function () { return new Promise(function () {}); }, kick: function () {} };
  window.top2 = function () {
    var l = document.querySelectorAll('.k-layer.k-sheet'), tp = l[l.length - 1];
    return { n: l.length, name: tp.getAttribute('data-sheet'), title: tp.querySelector('.k-sheet-title').textContent,
      foot: Array.prototype.map.call(tp.querySelectorAll('.k-sheet-act [data-act]'), function (b) { return b.getAttribute('data-act'); }) };
  };
`;

async function page(browser) {
  const cx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const p = await cx.newPage();
  p.done = () => cx.close();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.setContent('<!doctype html><html lang="en"><head></head><body><div id="app"></div></body></html>');
  for (const css of ['tokens.css', 'kit.css']) await p.addStyleTag({ content: read(path.join(NEXT, css)).replace(/url\('fonts[^)]*\)/g, 'local(x)') });
  for (const js of [path.join(NEXT, 'words.js'), path.join(NEXT, 'icons.js'), path.join(NEXT, 'kit.js')]) await p.addScriptTag({ content: read(js) });
  await p.addScriptTag({ content: HARNESS });
  for (const js of [path.join(ROOT, 'v2', 'ui', 'claims.js'), path.join(NEXT, 'sheets', 'claim.js')]) await p.addScriptTag({ content: read(js) });
  p.errors = errors;
  return p;
}
const settle = (p, ms) => p.waitForTimeout(ms || 450);

test('the kit: a third sheet takes the second\'s place with its own footer and name; one with no actions leaves none', async (b) => {
  const p = await page(b);
  const r = await p.evaluate(() => {
    const btn = (a) => Kit.button({ label: a, act: a });
    Kit.sheet.open({ name: 'one', title: 'One', body: 'one', actions: [btn('oneGo')] });
    Kit.sheet.open({ name: 'two', title: 'Two', body: 'two', actions: [btn('twoSend'), btn('twoTold')] });
    const before = top2();
    Kit.sheet.open({ name: 'three', title: 'Three', body: 'three', actions: [btn('threeSave')] });
    const third = top2();
    Kit.sheet.open({ name: 'four', title: 'Four', body: 'four' });
    const fourth = top2();
    const acts = document.querySelectorAll('.k-layer.k-sheet')[1].querySelectorAll('.k-sheet-act').length;
    return { before, third, fourth, acts };
  });
  assert.deepStrictEqual(r.before, { n: 2, name: 'two', title: 'Two', foot: ['twoSend', 'twoTold'] });
  assert.deepStrictEqual(r.third, { n: 2, name: 'three', title: 'Three', foot: ['threeSave'] }, 'the third sheet kept the second\'s footer or name');
  assert.deepStrictEqual(r.fourth, { n: 2, name: 'four', title: 'Four', foot: [] }, 'a sheet with no actions shows the last one\'s buttons');
  assert.strictEqual(r.acts, 0, 'a footer left behind');
  assert.deepStrictEqual(p.errors, []);
  await p.done();
});

test('the claim as the second sheet: "Told the insurer another way" brings "Record as told"; it saves, and the claim comes back', async (b) => {
  const p = await page(b);
  await p.evaluate(() => { Kit.sheet.open({ name: 'inboxItem', title: 'Accident', body: 'item' }); App.sheet('claim', { incidentId: 'i1' }); });
  await settle(p);
  const claim = await p.evaluate(() => top2());
  assert.strictEqual(claim.name, 'claim');
  assert.ok(claim.foot.indexOf('clTold') >= 0, 'the claim has no Told: ' + claim.foot);
  await p.click('.k-layer.k-sheet[data-sheet="claim"] [data-act="clTold"]');
  await settle(p);
  const told = await p.evaluate(() => top2());
  assert.strictEqual(told.n, 2);
  assert.strictEqual(told.name, 'claimTold');
  assert.deepStrictEqual(told.foot, ['clToldSave'], 'the told form must carry its own Save, and not the claim\'s Send and Told');
  /* the form as a person fills it: a way, then Save */
  await p.evaluate(() => { const c = document.querySelector('.k-layer.k-sheet [data-act="clHow"], .k-layer.k-sheet .k-chip'); if (c) c.click(); });
  await settle(p, 150);
  const saveOn = await p.evaluate(() => document.querySelector('[data-act="clToldSave"]').getAttribute('aria-disabled') !== 'true');
  assert.ok(saveOn, 'Record as told stays off after a way is chosen');
  await p.click('[data-act="clToldSave"]');
  await settle(p, 900);
  const after = await p.evaluate(() => ({ told: PUTS.filter((x) => x[0] === 'claims' && x[1].toldOtherWayAt).length, top: top2() }));
  assert.strictEqual(after.told, 1, 'the told fields were not written');
  assert.strictEqual(after.top.name, 'claim', 'the claim did not come back after the told sheet closed');
  assert.deepStrictEqual(p.errors, []);
  await p.done();
});

test('the claim as the second sheet: "Add an insurer" brings the insurer form with its Save', async (b) => {
  const p = await page(b);
  await p.evaluate(() => { Kit.sheet.open({ name: 'person', title: 'Ramesh', body: 'person' }); App.sheet('claim', { incidentId: 'i1' }); });
  await settle(p);
  await p.click('.k-layer.k-sheet[data-sheet="claim"] [data-act="clAddInsurer"]');
  await settle(p);
  const ins = await p.evaluate(() => top2());
  assert.strictEqual(ins.name, 'insurer');
  assert.deepStrictEqual(ins.foot, ['clInsSave'], 'the insurer form must carry its own Save: ' + ins.foot);
  assert.deepStrictEqual(p.errors, []);
  await p.done();
});

(async () => {
  const browser = await require('./next_cdp.js').launch();
  try {
    for (const t of QUEUE) {
      try { await t.fn(browser); console.log('  ok  ' + t.name); }
      catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
    }
  } finally { await browser.close(); }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
