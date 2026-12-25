/* The kit's pages (next/kit.js spec.page, the diesel calendar UI 2.1 K1) and backAs (K2), in a real Chrome: a sheet drawn
 * in the place of the one on top, which stays under it as it was. (test_next_pages_browser.js is another thing: the sheets
 * app.js draws again when a record changes.)
 * Run: node test_next_kitpages_browser.js       (exits non-zero on any failure. No Chrome: NOT MEASURED, exits 0)
 *
 * The page it drives is its own: next/'s real kit, app and desk, served from this tree on a port the system picks. Nothing
 * of a garage is in it. A phone at 360 x 740, pressed with the mouse and the browser's own Back; the desk at 1366 x 768.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const CDP = require('./next_cdp.js');

const ROOT = __dirname;
const FILES = ['next/words.js', 'next/icons.js', 'next/kit.js', 'v2/caps.js', 'next/app.js', 'next/desk.js'];
const CSS = ['next/tokens.css', 'next/kit.css', 'next/frame.css', 'next/desk.css'];
const HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="icon" href="data:,">' +
  CSS.map((f) => '<link rel="stylesheet" href="/' + f + '">').join('') + '</head><body><main id="under">under</main>' +
  '<script>window.S = { user: { id: "u-test", name: "Test Owner", role: "owner" }, cache: {}, route: "inbox" };</script>' +
  FILES.map((f) => '<script src="/' + f + '"></script>').join('') + '</body></html>';

/* what the checks call, defined in the page */
const HELPERS = `
  window.__log = [];
  window.rows = function (n) { var s = ''; for (var i = 0; i < n; i++) s += Kit.row({ act: 'open', args: String(i), title: 'Bus ' + i, sub: 'row', chevron: true }); return s; };
  window.boxed = function (id, label) { return '<div class="k-group">' + Kit.field({ id: id, label: label }) + '</div>'; };
  window.sheet = function (name, o) {
    var h = Kit.sheet.open(Object.assign({ name: name, title: name, body: boxed(name + '-in', 'Litres') + '<div class="k-group">' + rows(40) + '</div>',
      actions: Kit.button({ label: 'Save', act: 'save' }), onClose: function () { __log.push(name + ' closed'); } }, o || {}));
    if (h) Kit.on(h.el, 'open', function (b) { __row = b; __scroll = h.el.querySelector('.k-sheet-body').scrollTop; page('pageA', { origin: b }); });
    window['h_' + name] = h;
    return !!h;
  };
  window.page = function (name, o) {
    o = o || {};
    var origin = o.origin;
    var h = Kit.sheet.open(Object.assign({ name: name, page: true, title: 'The ' + name, sub: 'Diesel calendar',
      body: boxed(name + '-in', 'Km reading') + '<div class="k-group">' + rows(30) + '</div>', actions: Kit.button({ label: 'Save the change', act: 'psave' }),
      /* what stands when onClose runs: the page gone, what it covered usable, the cursor back where it came from */
      onClose: function () { __log.push(name + ' closed: gone=' + !el(name) + ' inert=' + !!document.querySelector('.k-sheet[inert]:last-of-type') + ' focus=' + (!origin || document.activeElement === origin)); } }, o));
    Kit.on(h.el, 'open', function (b) { __row2 = b; page('pageB', { origin: b }); });
    window['h_' + name] = h;
    return !!h;
  };
  window.el = function (name) { return document.querySelector('.k-sheet[data-sheet="' + name + '"]'); };
  window.sheets = function () { return Array.prototype.map.call(document.querySelectorAll('.k-sheet'), function (e) { return e.getAttribute('data-sheet') + (e.classList.contains('k-page') ? ':page' : '') + (e.hasAttribute('inert') ? ':inert' : ''); }); };
  window.scrollOf = function (name) { return el(name).querySelector('.k-sheet-body').scrollTop; };
  window.val = function (id) { var e = document.getElementById(id); return e ? e.value : null; };
  window.z = function (name) { return Number(getComputedStyle(el(name)).zIndex); };
  window.asked = function () { var d = document.querySelector('.k-dialog.in .k-dialog-t'); return d ? d.textContent : null; };
  window.esc = function () { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); };
  true;
`;

let browser = null, server = null, ORIGIN = '';
const QUEUE = [];
function check(name, fn, vp) { QUEUE.push({ name, fn, vp: vp || { width: 360, height: 740 } }); }

/* every check has a tab of its own, so what one leaves open is not the next one's */
async function open(vp) {
  const p = await browser.newPage({ viewport: vp });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
  await p.goto(ORIGIN + '/');
  await p.evaluate(HELPERS);
  return { p, errors };
}
const ev = (p, s) => p.evaluate(s);
const wait = (p, s) => p.waitForFunction(s, null, { timeout: 4000 });
/* a sheet has slid in and is where it will stay */
const settled = async (p) => { await p.waitForTimeout(100); await wait(p, 'document.getAnimations().length === 0'); };
/* a sheet that is closing stays on the page while it slides out: what is said to stay is read after that */
const stays = async (p) => { await p.waitForTimeout(500); return p.evaluate('sheets()'); };
/* a sheet that was closed leaves on a timer of its own: waited for, not timed */
const gone = (p, name) => wait(p, '!el("' + name + '")');
/* the browser's own Back, as a phone's button makes it */
async function back(p) { await p.goBack(); await p.waitForTimeout(150); }
/* a press outside the sheets: above them, where the scrim is */
async function tapOutside(p) { await p.mouse.move(180, 30); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(80); }
async function openBase(p) {
  await ev(p, 'sheet("base")');
  await settled(p);
}
async function openFromRow(p, n) {
  await p.click('.k-sheet[data-sheet="base"] [data-act="open"][data-args="' + n + '"]');
  await wait(p, '!!el("pageA")');
}

check('a page is drawn in the place of the top sheet: its box, one layer up, a back row for the grab bar and the X, no scrim, no motion', async (p) => {
  await openBase(p);
  await p.type('#base-in', '12.5');
  const before = await ev(p, '({ n: history.length, scrims: document.querySelectorAll(".k-scrim").length })');
  await openFromRow(p, 20);
  /* read at once: nothing slides, so the page is where it will be */
  const s = await ev(p, `(function () {
    var a = el('base'), b = el('pageA'), cs = getComputedStyle(b), ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(), back = b.querySelector('.k-pageback');
    return { cls: b.className, same: [rb.top - ra.top, rb.left - ra.left, rb.width - ra.width, rb.height - ra.height], z: z('pageA') - z('base'),
      scrims: document.querySelectorAll('.k-scrim').length, x: !!b.querySelector('.k-close'), grab: !!b.querySelector('.k-grab'),
      back: back && back.textContent, first: b.firstElementChild === back, h: back && back.getBoundingClientRect().height, gap: back && back.getBoundingClientRect().top - rb.top,
      move: cs.transform, slide: cs.transitionDuration, shadow: cs.boxShadow, title: document.activeElement === b.querySelector('.k-sheet-title'),
      foot: !!b.querySelector('.k-sheet-act [data-act="psave"]'), inert: a.hasAttribute('inert'), n: history.length,
      scroll: scrollOf('base') === __scroll && __scroll > 0, typed: val('base-in'), modal: b.getAttribute('aria-modal'), named: b.getAttribute('aria-labelledby') === b.querySelector('.k-sheet-title').id };
  })()`);
  assert.strictEqual(s.cls, 'k-layer k-sheet k-sheet-large k-page');
  assert.deepStrictEqual(s.same.map(Math.round), [0, 0, 0, 0], 'the box of the sheet it covers');
  assert.strictEqual(s.z, 1, 'one layer above it');
  assert.strictEqual(s.scrims, before.scrims, 'no scrim of its own');
  assert.deepStrictEqual([s.x, s.grab, s.first], [false, false, true], 'no X, no grab bar, the back row first');
  assert.strictEqual(s.back, 'Back to base');
  assert.ok(s.h >= 44 && Math.round(s.gap) === 8, 'the back row is ' + s.h + ' tall, ' + s.gap + ' from the top');
  assert.deepStrictEqual([s.move, s.slide, s.shadow], ['none', '0s', 'none']);
  assert.ok(s.title && s.foot && s.modal === 'true' && s.named, JSON.stringify(s));
  assert.ok(s.inert, 'the covered sheet is inert');
  assert.ok(s.scroll, 'the covered sheet\'s scroll stays');
  assert.strictEqual(s.typed, '12.5', 'and what was typed in it');
  assert.strictEqual(s.n, before.n + 1, 'one history entry');
});

check('the back row closes the page at once: the sheet under it usable, scrolled and typed in as before, the cursor back on the row, then onClose', async (p) => {
  await openBase(p);
  await p.type('#base-in', '7');
  await openFromRow(p, 20);
  await p.click('.k-pageback');
  const s = await ev(p, '({ sheets: sheets(), focus: document.activeElement === __row, scroll: scrollOf("base") === __scroll, typed: val("base-in"), log: __log.slice(), asked: asked() })');
  assert.deepStrictEqual(s.sheets, ['base'], 'gone without a slide, and the base is not inert');
  assert.deepStrictEqual([s.focus, s.scroll, s.typed, s.asked], [true, true, '7', null]);
  assert.deepStrictEqual(s.log, ['pageA closed: gone=true inert=false focus=true']);
});

check('Escape closes the page alone, and the phone\'s Back does; a second Back closes the sheet, and the app is still there', async (p) => {
  await openBase(p);
  await openFromRow(p, 3);
  await ev(p, 'esc()');
  assert.deepStrictEqual(await stays(p), ['base'], 'Escape');
  await openFromRow(p, 3);
  await back(p);
  assert.deepStrictEqual(await stays(p), ['base'], 'Back');
  await back(p);
  await wait(p, '!el("base")');
  assert.strictEqual(await ev(p, 'location.href'), ORIGIN + '/', 'the app was not left');
});

check('a tap on the scrim closes the page first, then the sheet', async (p) => {
  await openBase(p);
  await openFromRow(p, 3);
  await tapOutside(p);
  assert.deepStrictEqual(await stays(p), ['base']);
  await tapOutside(p);
  await wait(p, '!el("base")');
});

check('a tap on the scrim of a sheet that is still fading away closes nothing under it', async (p) => {
  await openBase(p);
  await ev(p, 'sheet("second")');
  await settled(p);
  /* in one go: on a busy machine the fading scrim is gone before a press from outside the page can reach it */
  await ev(p, 'var s = document.querySelectorAll(".k-scrim"), over = s[s.length - 1]; h_second.close(); over.click()');
  assert.deepStrictEqual(await stays(p), ['base']);
});

check('typing in a page, then leaving it any way, asks first; Keep editing keeps it; Discard closes the page and nothing is asked of the sheet', async (p) => {
  await openBase(p);
  await openFromRow(p, 3);
  await p.type('#pageA-in', '4567');
  const ways = [['the back row', () => p.click('.k-pageback')], ['Escape', () => ev(p, 'esc()')], ['the scrim', () => tapOutside(p)], ['Back', () => back(p)], ['Back again', () => back(p)]];
  for (const [what, leave] of ways) {
    await leave();
    await wait(p, 'asked() === "Discard this?"').catch(() => { throw new Error(what + ' did not ask'); });
    await p.click('.k-dialog [data-v="0"]');
    await wait(p, '!document.querySelector(".k-dialog")');
    assert.deepStrictEqual(await ev(p, '[sheets(), val("pageA-in")]'), [['base:inert', 'pageA:page'], '4567'], what + ', then Keep editing');
  }
  await p.click('.k-pageback');
  await wait(p, 'asked() === "Discard this?"');
  await p.click('.k-dialog [data-v="1"]');
  await wait(p, '!document.querySelector(".k-dialog") && !el("pageA")');
  await p.click('.k-sheet[data-sheet="base"] .k-close');
  await p.waitForTimeout(100);
  assert.strictEqual(await ev(p, 'asked()'), null, 'the page\'s typing is not the sheet\'s');
  await gone(p, 'base');
});

check('a page stands on a page: one more layer, one scrim, "Back to" its backAs, and each Back takes one off', async (p) => {
  await openBase(p);
  await ev(p, 'page("pageA", { backAs: "the calendar" })');
  await p.type('#pageA-in', '1');
  await ev(p, 'h_pageA.dirty(false)');
  await p.click('.k-sheet[data-sheet="pageA"] [data-act="open"][data-args="15"]');
  await wait(p, '!!el("pageB")');
  const s = await ev(p, '({ sheets: sheets(), back: el("pageB").querySelector(".k-pageback").textContent, z: z("pageB") - z("base"), scrims: document.querySelectorAll(".k-scrim").length, y: (window.__y = scrollOf("pageA")) })');
  assert.deepStrictEqual(s.sheets, ['base:inert', 'pageA:page:inert', 'pageB:page']);
  assert.deepStrictEqual([s.back, s.z, s.scrims], ['Back to the calendar', 2, 1]);
  assert.ok(s.y > 0);
  await back(p);
  assert.deepStrictEqual(await ev(p, '[sheets(), scrollOf("pageA") === __y, val("pageA-in"), document.activeElement === __row2]'), [['base:inert', 'pageA:page'], true, '1', true]);
  await ev(p, 'page("pageC")');
  assert.strictEqual(await ev(p, 'el("pageC").querySelector(".k-pageback").textContent'), 'Back to the calendar');
  await back(p);
  await back(p);
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base']);
});

check('a page asked for with nothing open is a sheet like any other', async (p) => {
  await ev(p, 'page("pageA")');
  await settled(p);
  const s = await ev(p, '({ sheets: sheets(), x: !!el("pageA").querySelector(".k-close"), grab: !!el("pageA").querySelector(".k-grab"), back: !!el("pageA").querySelector(".k-pageback"), scrims: document.querySelectorAll(".k-scrim").length })');
  assert.deepStrictEqual(s, { sheets: ['pageA'], x: true, grab: true, back: false, scrims: 1 });
  await p.click('.k-sheet[data-sheet="pageA"] .k-close');
  await wait(p, '!el("pageA")');
});

check('pages do not count towards the two sheets: a sheet over a page is the second, and a third takes a page\'s place as a page', async (p) => {
  await openBase(p);
  await openFromRow(p, 3);
  await ev(p, 'sheet("second")');
  await settled(p);
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base:inert', 'pageA:page:inert', 'second'], 'the second sheet is laid over the page');
  assert.ok(await ev(p, 'z("second") > z("pageA")'));
  await ev(p, 'h_second.close()');
  await gone(p, 'second');
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base:inert', 'pageA:page']);
  await ev(p, 'h_pageA.close()');
  /* two sheets, then a page on the second; a third sheet over that */
  await ev(p, 'sheet("second")');
  await settled(p);
  await ev(p, 'page("pageA")');
  assert.strictEqual(await ev(p, 'el("pageA").querySelector(".k-pageback").textContent'), 'Back to second');
  await ev(p, 'sheet("third", { detent: "medium" })');
  const s = await ev(p, '({ sheets: sheets(), back: el("third").querySelector(".k-pageback").textContent, large: el("third").classList.contains("k-sheet-large"), z: z("third") - z("second") })');
  assert.deepStrictEqual(s, { sheets: ['base:inert', 'second:inert', 'third:page'], back: 'Back to second', large: true, z: 1 });
  await back(p);
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base:inert', 'second']);
});

check('the handle and Kit.sheet.top() are the page\'s: update, dirty, close', async (p) => {
  await openBase(p);
  await ev(p, 'page("pageA")');
  await ev(p, 'Kit.sheet.top().update("<p id=\\"new\\">new</p>")');
  assert.ok(await ev(p, '!!el("pageA").querySelector("#new") && !el("base").querySelector("#new")'));
  await ev(p, 'h_pageA.dirty(true)');
  await p.click('.k-pageback');
  await wait(p, 'asked() === "Discard this?"');
  await p.click('.k-dialog [data-v="0"]');
  await wait(p, '!document.querySelector(".k-dialog")');
  await ev(p, 'h_pageA.close()');
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base']);
});

check('a sheet closed by its own handle takes the pages on it with it, and several closes in one go leave the history whole', async (p) => {
  await openBase(p);
  await ev(p, 'sheet("second")');
  await settled(p);
  await ev(p, 'page("pageA"); page("pageB")');
  await ev(p, 'h_second.close()');
  await gone(p, 'second');
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['base']);
  await ev(p, 'page("pageA"); page("pageB"); Kit.sheet.close(); Kit.sheet.close(); Kit.sheet.close(); sheet("after")');
  await gone(p, 'base');
  await settled(p);
  assert.deepStrictEqual(await ev(p, 'sheets()'), ['after']);
  await back(p);
  await gone(p, 'after');
  assert.deepStrictEqual(await ev(p, '[sheets(), location.href]'), [[], ORIGIN + '/']);
});

check('a sign-out closes every sheet and every page on them', async (p) => {
  await openBase(p);
  await ev(p, 'page("pageA"); page("pageB"); page("pageC"); page("pageD"); page("pageE")');
  await ev(p, 'var a = document.createElement("div"); a.id = "app"; document.body.appendChild(a); App._askPin(null)');
  await gone(p, 'base');
  assert.deepStrictEqual(await ev(p, 'sheets()'), []);
});

check('App.sheet carries page and backAs from a module\'s spec to the kit', async (p) => {
  await ev(p, `App.defineSheet('t1', function () { return { title: 'XX00 AB 0001', backAs: 'the bus list', body: '<p>a</p>' }; });
    App.defineSheet('t2', function () { return { title: 'Fill', page: true, body: '<p>b</p>' }; });
    App.sheet('t1'); App.sheet('t2'); true`);
  assert.deepStrictEqual(await ev(p, '[sheets(), el("t2").querySelector(".k-pageback").textContent]'), [['t1:inert', 't2:page'], 'Back to the bus list']);
});

check('at 360 px in Hindi the back row says where it goes, on one line, and nothing scrolls sideways', async (p) => {
  await ev(p, 'W.setLang("hi")');
  await ev(p, 'sheet("base", { backAs: "बस सूची" })');
  await settled(p);
  await ev(p, 'page("pageA")');
  const s = await ev(p, `(function () {
    var b = el('pageA'), back = b.querySelector('.k-pageback'), out = [b].concat(Array.prototype.slice.call(b.querySelectorAll('.k-pageback, .k-pageback span, .k-sheet-head, .k-sheet-body, .k-sheet-act')))
      .filter(function (e) { return e.scrollWidth > e.clientWidth + 1; }).map(function (e) { return e.className; });
    return { text: back.textContent, h: back.getBoundingClientRect().height, width: b.getBoundingClientRect().width, out: out, page: document.documentElement.scrollWidth };
  })()`);
  assert.deepStrictEqual(s, { text: 'बस सूची पर वापस', h: 44, width: 360, out: [], page: 360 });
});

check('the desk does not draw a page: it is pushed in the pane, and "Back to" says backAs, else the title', async (p) => {
  /* the sidebar's words belong to screens that are not loaded here */
  await ev(p, `var say = W.t; W.t = function (id, a) { try { return say(id, a); } catch (e) { return id; } };
    App.screen('inbox', { render: function (node) {
      node.innerHTML = Kit.group({ rows: [Kit.row({ act: 'item', args: 'a', title: 'Row A' })] });
      Kit.on(node, 'item', function (b) { App.sheet('list', { as: window.__as }, b); });
    } });
    App.defineSheet('list', function (args) { return { title: 'Pick a bus', backAs: args.as, body: '<button type="button" class="k-btn" id="more" data-act="more">More</button>',
      onOpen: function (h) { Kit.on(h.el, 'more', function (b) { App.sheet('month', {}, b); }); } }; });
    App.defineSheet('month', function () { return { title: 'Month', page: true, body: '<p>m</p>' }; });
    var node = document.createElement('div'); document.body.appendChild(node); window.__as = 'the bus list';
    Desk.mount(node, App.context(true)); true`);
  const step = async () => {
    await p.click('.dk-list [data-args="a"]');
    await p.click('.dk-detail #more');
    return ev(p, '({ title: document.querySelector(".dk-detail .k-sheet-title").textContent, back: document.querySelector(".dk-back span").textContent, sheets: sheets() })');
  };
  assert.deepStrictEqual(await step(), { title: 'Month', back: 'Back to the bus list', sheets: [] });
  await ev(p, 'window.__as = undefined');
  assert.deepStrictEqual(await step(), { title: 'Month', back: 'Back to Pick a bus', sheets: [] });
}, { width: 1366, height: 768 });

(async () => {
  if (!CDP.chromePath()) { console.log('NOT MEASURED: no Chrome on this machine'); process.exit(0); }
  server = http.createServer((q, res) => {
    const u = q.url.split('?')[0];
    const f = u.slice(1);
    if (u === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
    if (FILES.indexOf(f) >= 0 || CSS.indexOf(f) >= 0 || /^next\/fonts\/[\w-]+\.woff2$/.test(f)) {
      res.writeHead(200, { 'content-type': /\.css$/.test(f) ? 'text/css; charset=utf-8' : /\.js$/.test(f) ? 'text/javascript; charset=utf-8' : 'font/woff2' });
      res.end(fs.readFileSync(path.join(ROOT, f)));
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  ORIGIN = 'http://127.0.0.1:' + server.address().port;
  browser = await CDP.launch();
  let fails = 0;
  for (const c of QUEUE) {
    let tab = null;
    try {
      tab = await open(c.vp);
      await c.fn(tab.p);
      assert.deepStrictEqual(tab.errors, [], 'the page said: ' + tab.errors.join(' | '));
      console.log('  ok  ' + c.name);
    } catch (e) { console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  await browser.close();
  server.close();
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
