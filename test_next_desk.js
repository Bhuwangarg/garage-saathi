/* Tests for next/ slice N7: desk.js (the three-pane desk the owner, supervisor and office get from 1280px).
 * Run: node test_next_desk.js   (part 1 needs no browser; part 2 drives a real Chrome over the DevTools protocol (next_cdp.js) on a page
 * it builds itself -- no server, no port -- and exits non-zero on any failure)
 *
 * What the slice cut (saathi-next-frontend-slices.md, N7) asks this file to hold:
 *   1. places per role come from caps: the office has People, Insurance and Reviews and nothing else under today's caps
 *      (Insurance: insurance-tracker-next-ui.md section 3 and 11.6, changed on purpose in slice 5b; the item sits right
 *      after People for the owner, the supervisor and the office, and its count is the screen's own count(), with the
 *      dark pill the Inbox has)
 *   2. a sheet opened while the desk is mounted renders into the detail pane, not as a sheet over the page
 *   3. unmounting puts sheets back
 * and what the desk has to get right and nothing else would notice:
 *   - the owner and the supervisor have their places, and only the places their caps reach (a place whose cap is
 *     taken away is gone)
 *   - every place opens a screen some slice registered (a typo in a screen id is a sidebar item that draws nothing)
 *   - the picker stays a modal (it asks a question and resolves a promise; drawn in the detail it would replace the
 *     form it was asked from)
 *   - a second sheet opened from inside the detail puts a "Back to ..." above it, and back brings the first one again
 *   - close() on a sheet empties the pane; a redraw keeps the chosen row and the open sheet; 220 / 400 / the rest
 *
 * Each claim was broken once, alone, and watched go red; the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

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

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
const Desk = require(path.join(NEXT, 'desk.js'));
/* the On time place's word (btTitle) is registered by the slice that draws it, as the other places' are by words.js */
require(path.join(NEXT, 'screens', 'ontime.js'));

const ids = (role) => Desk.places(role).map((p) => p.id);

/* ================================================================= part 1: places */

test('owner: Today, Inbox, Money, Buses, On time, People, Insurance, Fuel, Reviews', () => {
  assert.deepStrictEqual(ids('owner'), ['today', 'inbox', 'money', 'buses', 'ontime', 'people', 'insurance', 'fuel', 'stock', 'reviews']);
});

test('supervisor: Yard, Tonight, Inbox, Buses, On time, People, Insurance, Fuel, Stock, Reviews, Money (Money as a Fleet segment)', () => {
  assert.deepStrictEqual(ids('supervisor'), ['yard', 'tonight', 'inbox', 'buses', 'ontime', 'people', 'insurance', 'fuel', 'stock', 'reviews', 'fmoney']);
  const m = Desk.places('supervisor').filter((p) => p.id === 'fmoney')[0];
  assert.strictEqual(m.screen, 'fleet');
  assert.strictEqual(m.seg, 'money');
});

test('office sees only People, Insurance and Reviews under today\'s caps (ux.md "Office", insurance ui section 3)', () => {
  assert.deepStrictEqual(ids('office'), ['people', 'insurance', 'reviews']);
});

test('the Insurance place: the insurance screen, shield, under Fleet for all three, urgent (the dark pill), only with the insurance cap', () => {
  ['owner', 'supervisor', 'office'].forEach((r) => {
    const p = Desk.places(r).filter((x) => x.id === 'insurance')[0];
    assert.ok(p, r + ' has no Insurance place');
    assert.deepStrictEqual({ screen: p.screen, word: p.word, icon: p.icon, section: p.section, urgent: p.urgent },
      { screen: 'insurance', word: 'insurance', icon: 'shield', section: 'fleet', urgent: true }, r);
  });
  const real = global.Caps.can;
  try {
    global.Caps.can = (role, cap) => cap !== 'insurance' && real(role, cap);
    ['owner', 'supervisor', 'office'].forEach((r) => assert.ok(ids(r).indexOf('insurance') < 0, r + ' keeps Insurance without the cap'));
  } finally { global.Caps.can = real; }
});

test('the roles that keep the phone layout have no desk places', () => {
  ['crewmanager', 'store', 'mechanic', 'driver', 'conductor', '', undefined].forEach((r) => assert.deepStrictEqual(ids(r), [], String(r)));
});

test('a place is drawn only while its cap is held', () => {
  const real = global.Caps.can;
  try {
    global.Caps.can = (role, cap) => cap !== 'viewAttention' && real(role, cap);
    assert.ok(ids('owner').indexOf('inbox') < 0, 'Inbox still there without viewAttention');
    assert.ok(ids('owner').indexOf('money') >= 0);
    global.Caps.can = (role, cap) => cap !== 'crewReviews' && real(role, cap);
    assert.deepStrictEqual(ids('office'), ['people', 'insurance']);
    global.Caps.can = () => false;
    assert.deepStrictEqual(ids('owner'), []);
  } finally { global.Caps.can = real; }
});

test('every place opens a screen some slice registers', () => {
  const src = fs.readdirSync(path.join(NEXT, 'screens')).filter((f) => /\.js$/.test(f))
    .map((f) => read(path.join(NEXT, 'screens', f))).join('\n');
  const reg = {};
  src.replace(/App\.screen\('([a-z]+)'/g, (m, id) => { reg[id] = true; return m; });
  Desk.ITEMS.forEach((it) => assert.ok(reg[it.screen], it.id + ' opens screen "' + it.screen + '" and nobody registers it'));
});

test('every place has a word with English and Hindi, and an icon', () => {
  Desk.ITEMS.forEach((it) => {
    assert.ok(W.t(it.word) && W.t(it.word) !== it.word, 'no word ' + it.word);
    assert.ok(Icon.names().indexOf(it.icon) >= 0, 'no icon ' + it.icon);
  });
  ['dkWorkshop', 'dkNothing', 'dkMenu', 'dkBack'].forEach((id) => {
    assert.ok(W.missing().indexOf(id) < 0, id + ' has no Hindi');
    assert.ok(W.t(id) && W.t(id) !== id, id + ' is not registered');
  });
});

test('desk.css: 220 / 400 / the rest; tokens only; nothing blurs; no desk rule outside .dk', () => {
  const css = read(path.join(NEXT, 'desk.css'));
  assert.ok(/grid-template-columns:\s*220px 400px minmax\(0, 1fr\)/.test(css), 'sidebar 220, list 400, detail the rest');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'hex literal');
  assert.ok(!/rgba?\(/.test(css), 'rgba literal');
  assert.ok(!/backdrop-filter|blur\(/.test(css), 'blur on a mouse PC');
  css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').forEach((rule) => {
    const sel = rule.split('{')[0].trim();
    if (!sel || /^@/.test(sel)) return;
    sel.split(',').forEach((s) => assert.ok(/\.dk\b|\.dk-/.test(s), 'selector outside the desk: ' + s.trim()));
  });
});

test('the pane\'s handle has the three names a sheet reads: pane is true, clean() does nothing, dirty() is false', () => {
  /* the kit's handle has the same two methods (next/kit.js handleOf), so a caller need not know where it is */
  const kit = read(path.join(NEXT, 'kit.js')), kh = kit.slice(kit.indexOf('function handleOf'));
  ['clean', 'dirty'].forEach((n) => assert.ok(new RegExp('\\b' + n + ': function').test(kh), 'the kit has no ' + n));
  const h = Desk._handleFor({ h: { el: null }, spec: {} });
  ['update', 'close', 'clean', 'dirty'].forEach((n) => assert.strictEqual(typeof h[n], 'function', 'the pane\'s handle has no ' + n));
  assert.strictEqual(h.pane, true, 'a sheet cannot tell it is in the pane');
  assert.strictEqual(h.clean(), undefined);
  assert.strictEqual(h.dirty(), false);
});

/* ================================================================= part 2: a real page */

test('in a real page: sheets go to the detail pane, the picker stays a modal, unmount restores sheets', async () => {
  const browser = await require('./next_cdp.js').launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.setContent('<!doctype html><html lang="en"><head><base href="/next/"></head><body><div id="app"><main id="screen"></main></div></body></html>');
    for (const css of ['tokens.css', 'kit.css', 'frame.css', 'desk.css']) await page.addStyleTag({ content: read(path.join(NEXT, css)).replace(/url\('fonts[^)]*\)/g, 'local(x)') });
    for (const js of ['kit.js', 'words.js', 'icons.js', 'screens/ontime.js'].map((f) => path.join(NEXT, f)).concat([path.join(ROOT, 'v2', 'caps.js'), path.join(NEXT, 'desk.js')])) await page.addScriptTag({ content: read(js) });
    await page.addScriptTag({ content: `
      window.S = { user: { id: 'u-test', name: 'Test Owner (owner)', role: 'owner' }, cache: {}, route: null };
      var rowsOf = function (el) {
        el.innerHTML = '<div class="k-header"><h1 class="k-title">Inbox</h1></div>' + Kit.group({ rows: [
          Kit.row({ act: 'item', args: 'a', title: 'Row A', sub: 'first' }), Kit.row({ act: 'item', args: 'b', title: 'Row B', sub: 'second' })] });
        Kit.on(el, 'item', function (b) {
          var name = b.args === 'a' ? 'Row A' : 'Row B';
          window.__h = Kit.sheet.open({ name: 'inboxItem', title: name, body: '<button class="k-btn" data-act="more" id="more">More</button>', origin: b,
            actions: Kit.button({ label: 'Go', kind: 'primary', act: 'go' }), onClose: function () { window.__closed = (window.__closed || 0) + 1; } });
          Kit.on(window.__h.el, 'more', function (m) { window.__h2 = Kit.sheet.open({ name: 'second', title: 'Second', body: 'two', origin: m }); });
        });
      };
      var plain = function (t) { return function (el) { el.innerHTML = '<div class="k-header"><h1 class="k-title">' + t + '</h1></div>'; }; };
      var defs = { inbox: { render: rowsOf, count: function () { return 7; } }, today: { render: plain('Today') }, money: { render: plain('Money') },
        fleet: { render: plain('Fleet') }, people: { render: plain('People') }, reviews: { render: plain('Reviews') },
        insurance: { render: plain('Insurance'), count: function () { return window.__insN; } } };
      window.__insN = 3;
      window.App = { registry: function () { return { screens: defs, sheets: {} }; } };
      window.mk = function (role) { return { user: { id: 'u-test', name: 'Test Owner (owner)', role: role }, role: role, can: function (c) { return Caps.can(role, c); },
        now: function () { return Date.now(); }, rows: function () { return []; }, redraw: function () {}, desk: true }; };
    ` });

    const q = (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);
    const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);

    /* office first: three places, no more (Insurance after People, insurance ui 11.6) */
    await page.evaluate(() => Desk.mount(document.getElementById('screen'), mk('office')));
    assert.deepStrictEqual(await page.$$eval('.dk-item', (e) => e.map((x) => x.querySelector('span span').textContent)), ['People', 'Insurance', 'Reviews']);
    assert.strictEqual(await text('.dk-item.on'), 'People', 'the office\'s desk no longer opens on People');
    assert.strictEqual(await text('.dk-nav .dk-item[data-args="insurance"] .dk-count.dk-count-ink'), '3', 'the Insurance count is the screen\'s own count(), in the dark pill');
    await page.evaluate(() => { window.__insN = null; Desk.redraw(mk('office')); });
    assert.strictEqual(await q('.dk-nav .dk-item[data-args="insurance"] .dk-count'), 0, 'a count of null (data not read) drew a number');
    await page.evaluate(() => { Desk.unmount(); S.route = null; });

    /* owner */
    await page.evaluate(() => Desk.mount(document.getElementById('screen'), mk('owner')));
    const items = await page.$$eval('.dk-item', (e) => e.map((x) => x.querySelector('span span').textContent));
    assert.deepStrictEqual(items, ['Today', 'Inbox', 'Money', 'Buses', 'On time', 'People', 'Insurance', 'Fuel', 'Stock', 'Reviews']);
    assert.strictEqual(await text('.dk-item.on'), 'Today');
    assert.strictEqual(await text('.dk-nav .dk-item[data-args="inbox"] .dk-count'), '7', 'the Inbox count is the screen\'s own count()');

    const w = await page.evaluate(() => ({ s: document.querySelector('.dk-side').offsetWidth, d: document.querySelector('.dk-detail').offsetWidth }));
    assert.strictEqual(w.s, 220);
    assert.strictEqual(w.d, 1366 - 220, 'Today has no list: the detail is the rest');

    await page.click('.dk-item[data-args="inbox"]');
    const w2 = await page.evaluate(() => ({ l: document.querySelector('.dk-list').offsetWidth, d: document.querySelector('.dk-detail').offsetWidth }));
    assert.strictEqual(w2.l, 400);
    assert.strictEqual(w2.d, 1366 - 220 - 400);
    assert.strictEqual(await text('.dk-detail'), 'Nothing selected');

    /* a sheet opened while mounted is the detail, not a sheet */
    await page.click('.dk-list [data-args="a"]');
    assert.strictEqual(await q('.k-sheet'), 0, 'a sheet was drawn over the page');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row A');
    assert.strictEqual(await q('.dk-list .k-row.dk-sel'), 1);
    assert.strictEqual(await q('.dk-back'), 0, 'the first sheet has nothing to go back to');
    assert.ok(await q('.dk-detail .k-sheet-act [data-act="go"]') === 1, 'the footer buttons are in the pane');

    /* a second sheet from inside the detail: back above it, and back brings the first */
    await page.click('.dk-detail #more');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Second');
    assert.strictEqual(await text('.dk-back'), 'Back to Row A');
    await page.click('.dk-back');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row A');

    /* another row replaces it */
    await page.click('.dk-list [data-args="b"]');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row B');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.dk-list .dk-sel .k-row-title').textContent), 'Row B');
    assert.strictEqual(await q('.dk-back'), 0);

    /* the picker is the one sheet that stays a modal, and the form under it stays */
    await page.evaluate(() => { window.__pick = null; Kit.picker({ title: 'Pick a bus', items: [{ id: 'x', title: 'Bus X' }] }).then(function (it) { window.__pick = it; }); });
    assert.strictEqual(await q('.k-sheet[data-sheet="picker"]'), 1, 'the picker is not a modal');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row B', 'the picker replaced the detail');
    await page.click('.k-sheet[data-sheet="picker"] [data-act="pick"]');
    await page.waitForFunction(() => window.__pick && window.__pick.id === 'x');
    await page.waitForTimeout(400);

    /* spec.modal (decision D3: a shown PIN) is drawn as a real sheet over the desk and the pane keeps what it had, so
       nothing the sheet shows lands in the pane's back stack. spec.confirmClose makes it ask, in its own words, on every
       way out except its own handle.close(). */
    await page.evaluate(() => { window.__m = Kit.sheet.open({ name: 'pinOnce', title: 'Modal one', body: 'shown once', modal: true,
      confirmClose: { title: 'Close without noting it?', body: 'It cannot be shown again.', ok: 'Close it', cancel: 'Keep it open' } }); });
    assert.strictEqual(await q('.k-sheet[data-sheet="pinOnce"]'), 1, 'a modal sheet was not drawn as a sheet');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row B', 'a modal sheet replaced the detail');
    await page.click('.k-sheet[data-sheet="pinOnce"] .k-close');
    assert.strictEqual(await text('.k-dialog-t'), 'Close without noting it?', 'confirmClose did not ask, or asked in the kit\'s words');
    assert.strictEqual(await text('.k-dlg-ok'), 'Close it');
    assert.strictEqual(await text('.k-dlg-b[data-v="0"]'), 'Keep it open');
    await page.click('.k-dlg-b[data-v="0"]');
    await page.waitForTimeout(400);
    assert.strictEqual(await q('.k-sheet[data-sheet="pinOnce"]'), 1, 'keeping it open closed it');
    await page.evaluate(() => window.__m.close());
    await page.waitForTimeout(400);
    assert.strictEqual(await q('.k-sheet[data-sheet="pinOnce"]'), 0, 'the sheet\'s own close() must not ask');
    assert.strictEqual(await q('.k-dialog'), 0);

    /* a redraw keeps the chosen row and the open sheet */
    await page.evaluate(() => Desk.redraw(mk('owner')));
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row B');
    assert.strictEqual(await q('.dk-list .k-row.dk-sel'), 1, 'the chosen row was forgotten by a redraw');

    /* the sheet's own close() empties the pane and unmarks the row */
    await page.evaluate(() => window.__h.close());
    assert.strictEqual(await text('.dk-detail'), 'Nothing selected');
    assert.strictEqual(await q('.dk-list .k-row.dk-sel'), 0);

    /* unmount puts the sheets back */
    await page.click('.dk-list [data-args="a"]');
    await page.evaluate(() => Desk.unmount());
    assert.strictEqual(await q('.dk'), 0);
    assert.strictEqual(await q('body.dk-on'), 0);
    await page.evaluate(() => { window.__h = Kit.sheet.open({ name: 'inboxItem', title: 'After', body: 'x' }); });
    assert.strictEqual(await q('.k-sheet'), 1, 'after unmount a sheet is a sheet again');
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
  } finally { await browser.close(); }
});

/* Client sweep, 17 Dec, F6: a click in the list or the sidebar took a half-typed form out of the pane without a word.
   test_next_desk_browser.js presses the sweep's paths on the real app; these are the rules under them that its screens
   do not reach: a sheet that opened with confirmClose counts as typed and asks in its own words, typing in a sheet under
   the top one counts, and a sheet asked for and never opened is told so through its onClose. */
test('in a real page: typing in the pane, or a sheet that opened with confirmClose, is asked about before a row or a place takes it', async () => {
  const browser = await require('./next_cdp.js').launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setContent('<!doctype html><html lang="en"><head><base href="/next/"></head><body><div id="app"><main id="screen"></main></div></body></html>');
    for (const css of ['tokens.css', 'kit.css', 'frame.css', 'desk.css']) await page.addStyleTag({ content: read(path.join(NEXT, css)).replace(/url\('fonts[^)]*\)/g, 'local(x)') });
    for (const js of ['kit.js', 'words.js', 'icons.js', 'screens/ontime.js'].map((f) => path.join(NEXT, f)).concat([path.join(ROOT, 'v2', 'caps.js'), path.join(NEXT, 'desk.js')])) await page.addScriptTag({ content: read(js) });
    /* rows open their sheets the way App.sheet does: the handle wired in spec.onOpen, a null handle taken as nothing opened */
    await page.addScriptTag({ content: `
      window.S = { user: { id: 'u-test', name: 'Test Owner (owner)', role: 'owner' }, cache: {}, route: null };
      window.shut = {};
      var open = function (spec) { var h = Kit.sheet.open(spec); if (h && spec.onOpen) spec.onOpen(h); return h; };
      var specOf = function (id, origin) {
        var s = { name: 'row' + id, title: 'Row ' + id, origin: origin, onClose: function () { shut[id] = (shut[id] || 0) + 1; },
          body: '<input class="k-input" id="in' + id + '"><button class="k-btn" data-act="more" id="more' + id + '">More</button>',
          onOpen: function (h) { Kit.on(h.el, 'more', function (m) { open({ name: 'second', title: 'Second', body: 'two', origin: m }); }); } };
        if (id === 'C') s.confirmClose = { title: 'Leave the count?', body: 'The count so far goes.', ok: 'Leave it', cancel: 'Stay' };
        return s;
      };
      var defs = { inbox: { render: function (el) {
          el.innerHTML = Kit.group({ rows: ['A', 'B', 'C'].map(function (id) { return Kit.row({ act: 'item', args: id, title: 'Row ' + id }); }) });
          Kit.on(el, 'item', function (b) { window.got = open(specOf(String(b.args), b)); });
        } }, today: { render: function () {} }, money: { render: function (el) { el.innerHTML = '<h1 class="k-title">Money</h1>'; } } };
      window.App = { registry: function () { return { screens: defs, sheets: {} }; } };
      Desk.mount(document.getElementById('screen'), { user: S.user, role: 'owner', can: function (c) { return Caps.can('owner', c); },
        now: function () { return Date.now(); }, rows: function () { return []; }, redraw: function () {}, desk: true });
    ` });
    const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);
    const shows = () => page.evaluate(() => ({ title: (document.querySelector('.dk-detail .k-sheet-title') || {}).textContent || null,
      a: (document.querySelector('.dk-detail #inA') || { value: null }).value, place: document.querySelector('.dk-item.on').getAttribute('data-args'),
      marked: Array.from(document.querySelectorAll('.dk-list .dk-sel')).map((r) => r.getAttribute('data-args')), shut: window.shut }));
    const asks = async (what) => {
      try { await page.waitForSelector('.k-dialog', { timeout: 3000 }); } catch (e) { throw new Error(what + ' did not ask first; the desk shows ' + JSON.stringify(await shows())); }
    };
    const answer = async (v) => { await page.click('.k-dialog [data-v="' + v + '"]'); await page.waitForFunction(() => !document.querySelector('.k-dialog'), null, { timeout: 3000 }); };
    await page.click('.dk-item[data-args="inbox"]');

    /* typed, then another row: asked in the kit's words; "Keep editing" keeps it all, and the sheet that never opened
       is told; Discard opens the row and closes the typed one */
    await page.click('.dk-list [data-args="A"]');
    await page.type('.dk-detail #inA', 'half');
    await page.click('.dk-list [data-args="B"]');
    await asks('Row B, with Row A typed in,');
    assert.strictEqual(await text('.k-dialog-t'), 'Discard this?');
    assert.strictEqual(await page.evaluate(() => window.got), null, 'while it asks, Kit.sheet.open handed back a sheet that is not open');
    await answer(0);
    assert.deepStrictEqual(await shows(), { title: 'Row A', a: 'half', place: 'inbox', marked: ['A'], shut: { B: 1 } }, '"Keep editing"');
    await page.click('.dk-list [data-args="B"]');
    await asks('Row B clicked again');
    await answer(1);
    assert.deepStrictEqual(await shows(), { title: 'Row B', a: null, place: 'inbox', marked: ['B'], shut: { A: 1, B: 1 } }, 'Discard');
    await page.click('.dk-list [data-args="A"]');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row A', 'nothing was typed in Row B, and it asked');

    /* typed in a sheet under the top one: a row still asks */
    await page.type('.dk-detail #inA', 'under');
    await page.click('.dk-detail #moreA');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Second');
    await page.click('.dk-list [data-args="B"]');
    await asks('Row B, with Row A typed in under Second,');
    await answer(1);
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row B');

    /* opened with confirmClose, nothing typed: another place asks, in the sheet's own words */
    await page.click('.dk-list [data-args="C"]');
    await page.click('.dk-item[data-args="money"]');
    await asks('Money, with Row C open (confirmClose),');
    assert.deepStrictEqual([await text('.k-dialog-t'), await text('.k-dialog-m'), await text('.k-dlg-b[data-v="0"]'), await text('.k-dlg-ok')],
      ['Leave the count?', 'The count so far goes.', 'Stay', 'Leave it'], 'not asked in the sheet\'s own words');
    await answer(0);
    assert.strictEqual((await shows()).place, 'inbox', '"Stay" left Inbox');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Row C');
    await page.click('.dk-item[data-args="money"]');
    await asks('Money clicked again');
    await answer(1);
    assert.strictEqual((await shows()).place, 'money');
    assert.strictEqual(await text('.dk-detail'), 'Nothing selected');
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
  } finally { await browser.close(); }
});

/* Review of the F6 change, 19 Dec: every `input` in the pane counted as typing, so a sheet whose only typing was in its
   own search box (Tonight's "Which buses run tonight?", the bills, Under warranty, the gate passes) asked "Discard
   this?" before every row, place, Back and reload after a search, with nothing to lose. A search box (Kit.search) is
   not typing; a field beside it still is. test_next_desk_browser.js presses the supervisor's path on the real app. */
test('in a real page: a search typed in the pane is not typing: a row, a place, the pane\'s Back and leaving the page do not ask', async () => {
  const browser = await require('./next_cdp.js').launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setContent('<!doctype html><html lang="en"><head><base href="/next/"></head><body><div id="app"><main id="screen"></main></div></body></html>');
    for (const css of ['tokens.css', 'kit.css', 'frame.css', 'desk.css']) await page.addStyleTag({ content: read(path.join(NEXT, css)).replace(/url\('fonts[^)]*\)/g, 'local(x)') });
    for (const js of ['kit.js', 'words.js', 'icons.js', 'screens/ontime.js'].map((f) => path.join(NEXT, f)).concat([path.join(ROOT, 'v2', 'caps.js'), path.join(NEXT, 'desk.js')])) await page.addScriptTag({ content: read(js) });
    /* each sheet holds a search box and a field, and "More" opens a second sheet with a search box of its own */
    await page.addScriptTag({ content: `
      window.S = { user: { id: 'u-test', name: 'Test Owner (owner)', role: 'owner' }, cache: {}, route: null };
      var open = function (spec) { var h = Kit.sheet.open(spec); if (h && spec.onOpen) spec.onOpen(h); return h; };
      var specOf = function (id, origin) {
        return { name: 'row' + id, title: 'Row ' + id, origin: origin,
          body: Kit.search({ id: 'q' + id, placeholder: 'Find' }) + '<input class="k-input" id="in' + id + '"><button class="k-btn" data-act="more" id="more' + id + '">More</button>',
          onOpen: function (h) { Kit.on(h.el, 'more', function (m) { open({ name: 'second', title: 'Second', body: Kit.search({ id: 'q2', placeholder: 'Find' }), origin: m }); }); } };
      };
      var defs = { inbox: { render: function (el) {
          el.innerHTML = Kit.group({ rows: ['A', 'B'].map(function (id) { return Kit.row({ act: 'item', args: id, title: 'Row ' + id }); }) });
          Kit.on(el, 'item', function (b) { open(specOf(String(b.args), b)); });
        } }, today: { render: function () {} }, money: { render: function (el) { el.innerHTML = '<h1 class="k-title">Money</h1>'; } } };
      window.App = { registry: function () { return { screens: defs, sheets: {} }; } };
      Desk.mount(document.getElementById('screen'), { user: S.user, role: 'owner', can: function (c) { return Caps.can('owner', c); },
        now: function () { return Date.now(); }, rows: function () { return []; }, redraw: function () {}, desk: true });
    ` });
    const text = (sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.textContent.trim() : null; }, sel);
    const pane = () => page.evaluate(() => ({ title: (document.querySelector('.dk-detail .k-sheet-title') || {}).textContent || null,
      place: document.querySelector('.dk-item.on').getAttribute('data-args'), asked: !!document.querySelector('.k-dialog') }));
    /* nothing asks: give a question the time it takes to come, then read the desk */
    const noQuestion = async (what, want) => {
      await page.waitForTimeout(400);
      const s = await pane();
      assert.ok(!s.asked, what + ' asked "' + await text('.k-dialog-t') + '" after a search, and nothing was typed: ' + JSON.stringify(s));
      assert.deepStrictEqual(s, Object.assign({ asked: false }, want), what);
    };
    const leaveAsks = () => page.evaluate(() => { const ev = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(ev); return ev.defaultPrevented; });
    await page.click('.dk-item[data-args="inbox"]');

    /* a search in Row A, then Row B in the list: Row B opens at once */
    await page.click('.dk-list [data-args="A"]');
    await page.type('.dk-detail #qA', 'brake');
    assert.strictEqual(await page.evaluate(() => document.querySelector('.dk-detail #qA').value), 'brake', 'the search box did not take the typing');
    assert.strictEqual(await leaveAsks(), false, 'with a search typed in the pane, leaving the page asks first');
    await page.click('.dk-list [data-args="B"]');
    await noQuestion('Row B, with a search typed in Row A,', { title: 'Row B', place: 'inbox' });

    /* a search in Row B, then another place: it goes there at once */
    await page.type('.dk-detail #qB', 'pad');
    await page.click('.dk-item[data-args="money"]');
    await noQuestion('Money, with a search typed in Row B,', { title: null, place: 'money' });

    /* a search in a second sheet and in the one under it, then the pane's Back: Row A comes back at once */
    await page.click('.dk-item[data-args="inbox"]');
    await page.click('.dk-list [data-args="A"]');
    await page.type('.dk-detail #qA', 'oil');
    await page.click('.dk-detail #moreA');
    assert.strictEqual(await text('.dk-detail .k-sheet-title'), 'Second');
    await page.type('.dk-detail #q2', 'bulb');
    await page.click('.dk-detail .dk-back');
    await noQuestion('"Back to" Row A, with a search typed in Second,', { title: 'Row A', place: 'inbox' });

    /* the field beside the search is still typing: the same row asks (the rule is the box, not the sheet) */
    await page.type('.dk-detail #inA', 'half');
    assert.strictEqual(await leaveAsks(), true, 'with a field typed in the pane, leaving the page did not ask');
    await page.click('.dk-list [data-args="B"]');
    await page.waitForSelector('.k-dialog', { timeout: 3000 });
    assert.strictEqual(await text('.k-dialog-t'), 'Discard this?');
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
  } finally { await browser.close(); }
});

runAll();
