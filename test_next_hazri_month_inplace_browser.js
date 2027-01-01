/* The month drawn over the one before (next/sheets/hazrimonth.js inPlace) in a real Chrome. At a step, a chip or a sync,
 * the month's top (the bar, the lines, To settle, the legend, the counts, Download, the search and the chips) is not
 * drawn anew but brought, element by element, to what the new month draws, because drawing it anew was a third of what a
 * step cost (crew-hazri-ui.md 15, B1). What that skips must not show. What this file holds the sheet to:
 *
 *   1. a month stepped to in place is, element for element, the same month opened afresh: every tag, attribute and
 *      word, the strips filled on both sides (NextHazriMonth.fillStrips) and attributes taken in any order. Next and
 *      back, the conductors and everybody again, and a sync with a search typed, on the phone and the desk.
 *   2. it was in place: the month's bar is the same element after each of them, or 1 would only be the old drawing again.
 *      (Not the legend: between a month with a night To settle and one without, as every month is on its first night, the
 *      legend is brought to the element that To settle had.)
 *   3. the keyboard keeps its place as with a drawing anew (kit.js keepPlace): a night To settle reached with Tab stays
 *      the one reached when the night above it is settled by a sync, though its element now holds the next night; the
 *      search box that is typed in keeps the cursor and what was typed.
 *
 * THE FIXTURE: test_next_hazri_month_strips_browser.js's (164 people, 75 nights: this month and the whole of the month
 * before, a night or two of each To settle). Nothing here is timed.
 *
 * Run: node test_next_hazri_month_inplace_browser.js     (NEXTHZIP_PORT unset: a port the system picks)
 * Env: NEXTHZIP_ONLY  part of a check's name: the run stops after that check · NEXTHZIP_ROOT · CHROME_BIN
 *      NEXTHZIP_BREAK the drawing in place broken inside the page, to see these checks go red (no file is edited):
 *        text    a word in the month is never rewritten in place (1 goes red)
 *        attr    an attribute in the month's top is never rewritten in place (1 goes red)
 *        whole   the month is never found to draw over: every drawing is a whole one (2 goes red)
 *        blur    a control that became another keeps the focus (3 goes red)
 * Every login gets a random PIN, never printed. Every name and number here is invented. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');
const kit = require('./v2_browser_kit.js');

const BREAK = process.env.NEXTHZIP_BREAK || '';
const PEOPLE = 164;

/* the strips suite's crew bank, read from it so that the two stay one */
const strips = fs.readFileSync(path.join(__dirname, 'test_next_hazri_month_strips_browser.js'), 'utf8');
const NIGHTS = Number(/const PEOPLE = 164, NIGHTS = (\d+);/.exec(strips)[1]);
const FIXTURE = eval('`' + /const FIXTURE = `([\s\S]*?)`;/.exec(strips)[1] + '`');
const AFTER = eval('`' + /const AFTER = `([\s\S]*?)`;/.exec(strips)[1] + '`');

const K = kit({ prefix: 'NEXTHZIP', tag: 'hzip', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
const { assert, sleep } = K;
const json = (v) => JSON.stringify(v);
const PHONE = [360, 740], DESK = [1366, 768];

const MONTH = '[data-control="hazri-month"]';
const BREAKS = {
  text: '(function(){ var d = Object.getOwnPropertyDescriptor(Node.prototype, "nodeValue");'
    + ' Object.defineProperty(Node.prototype, "nodeValue", { configurable: true, get: d.get, set: function (v) {'
    + '   var p = this.parentElement; if (p && p.closest(\'' + MONTH + '\')) return; d.set.call(this, v); } }); return true; })()',
  attr: '(function(){ var was = Element.prototype.setAttribute; Element.prototype.setAttribute = function (k, v) {'
    + '   if (this.closest && this.closest(\'' + MONTH + '\') && !this.closest("#hz-rows")) return; return was.call(this, k, v); }; return true; })()',
  whole: '(function(){ var was = Element.prototype.querySelector; Element.prototype.querySelector = function (s) {'
    + '   return s === \'' + MONTH + '\' ? null : was.call(this, s); }; return true; })()',
  blur: '(function(){ HTMLElement.prototype.blur = function () {}; return true; })()'
};

/* In the page. canon: a subtree as text, attributes sorted by name, so that two drawings compare whatever order an
 * attribute was put on in. */
const TOOLS = 'window.__hzip = {'
  + ' month: function () { return document.querySelector(\'' + MONTH + '\'); },'
  + ' canon: function (el) { var out = []; (function walk(n) {'
  + '   if (n.nodeType === 3) { out.push("#" + n.nodeValue); return; } if (n.nodeType !== 1) return;'
  + '   var names = n.getAttributeNames().slice().sort();'
  + '   out.push("<" + n.nodeName + names.map(function (a) { return " " + a + "=" + JSON.stringify(n.getAttribute(a)); }).join("") + ">");'
  + '   for (var c = n.firstChild; c; c = c.nextSibling) walk(c); out.push("</" + n.nodeName + ">"); })(el); return out.join(""); },'
  /* the month as it stands, every strip filled */
  + ' now: function () { var m = this.month(); NextHazriMonth.fillStrips(m); return this.canon(m); },'
  + ' keep: {},'
  + ' save: function (k) { this.keep[k] = this.now(); return this.keep[k].length; },'
  /* where two drawings part, with what stands there in each */
  + ' differ: function (a, b) { if (a === b) return ""; var i = 0; while (i < a.length && a.charAt(i) === b.charAt(i)) i++;'
  + '   return "at " + i + " of " + a.length + "/" + b.length + ": " + JSON.stringify(a.slice(Math.max(0, i - 80), i + 80)) + " against " + JSON.stringify(b.slice(Math.max(0, i - 80), i + 80)); },'
  + ' same: function (k) { return this.differ(this.now(), this.keep[k]); },'
  + ' tag: function () { this.month().firstElementChild.__hzip = 1; return true; },'
  + ' tagged: function () { return !!this.month().firstElementChild.__hzip; },'
  + ' title: function () { return (this.month().querySelector(".hz-bn") || {}).textContent; },'
  + ' frames: function () { return new Promise(function (ok) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(function () { ok(true); }, 0); }); }); }); } }; true';

async function signedIn(uid, vp) {
  const t = await K.device('hzip');
  await t.send('Emulation.setDeviceMetricsOverride', { width: vp[0], height: vp[1], deviceScaleFactor: 1, mobile: false });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise */
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: 'try { localStorage.setItem("v2SyncUrl", location.origin); } catch (e) {}' });
  await t.goto('/next/');
  await t.waitFor('!!document.querySelector(\'.si [data-act="start"], .si [data-act="face"]\')', 30000, 'the sign-in');
  if (await t.eval('!!document.querySelector(\'.si [data-act="start"]\')')) await t.press('.si [data-act="start"]', 'start');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await t.waitFor('!!document.querySelector(\'' + face + ', .si [data-act="all"]\')', 20000, 'the faces');
  if (!(await t.eval('!!document.querySelector(\'' + face + '\')'))) await t.press('.si [data-act="all"]', 'everybody');
  await t.press(face, 'the face');
  await t.waitFor('!!document.querySelector(".si-pad")', 10000, 'the PIN pad');
  for (const d of K.pinOf(uid)) await t.press('.si-pad [data-act="key"][data-args="' + d + '"]', 'a key');
  await t.waitFor('(function(){ var f = document.querySelector("#frame"); if (!f || f.hidden) return false; try { var r = Session.replica(); return !!r && !r.filling && r.complete; } catch (e) { return false; } })()', 180000, 'the first copy');
  await t.waitFor('(function(){ Cache.load(NextHazri.STORES); if (!(S.cache.hazri && S.cache.hazri.length)) return false; var n = NextHazri.nightOf(Sync.now()), p = NextHazri.nightOf(NextHazri.nightBounds(n.slice(0, 7) + "-01").start - 3600000);'
    + ' return NextHazri.month(S.cache, p.slice(0, 7), Sync.now()).state === "ok" && NextHazri.month(S.cache, n.slice(0, 7), Sync.now()).state === "ok"; })()', 180000, 'two months of nights');
  if (BREAK) { assert(BREAKS[BREAK], 'NEXTHZIP_BREAK is text, attr, whole or blur'); await t.eval(BREAKS[BREAK]); }
  await t.eval(TOOLS);
  assert(await t.eval('!!(window.Session && Session.hooks && typeof Session.hooks.sheets === "function")'), 'the page has no Session.hooks.sheets to draw the open sheets with');
  await sleep(800);
  return t;
}
let phone = null, desk = null;
const onPhone = async () => phone || (phone = await signedIn('u-owner', PHONE));
const onDesk = async () => desk || (desk = await signedIn('u-owner', DESK));

const months = (t) => t.eval('(function(){ var n = NextHazri.nightOf(Sync.now()), p = NextHazri.nightOf(NextHazri.nightBounds(n.slice(0, 7) + "-01").start - 3600000);'
  + ' return { ym: n.slice(0, 7), prev: p.slice(0, 7), names: [NextHazriUi.monthName(n.slice(0, 7)), NextHazriUi.monthName(p.slice(0, 7))] }; })()');
const closeAll = async (t) => {
  if (await t.eval('App.isDesk()')) {
    for (const place of ['inbox', 'today']) { await t.eval('document.querySelector(\'.dk-side [data-args="' + place + '"]\').click(); true'); await sleep(250); }
  } else {
    for (let i = 0; i < 4 && await t.eval('!!document.querySelector(".k-sheet")'); i++) { await t.eval('Kit.sheet.close(); true'); await sleep(450); }
  }
  await t.waitFor('!document.querySelector(".k-sheet, .dk-d[data-sheet]")', 8000, 'no sheet open');
};
const opened = async (t, ym, name) => {
  await closeAll(t);
  await t.eval('App.context(App.isDesk()).open("hazriMonth", ' + json({ ym }) + '); true');
  await t.waitFor('window.__hzip.month() && window.__hzip.title() === ' + json(name) + ' && document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 30000, 'the month ' + ym);
  await t.eval('window.__hzip.frames()');
};
const press = (t, sel) => t.eval('(function(){ var b = document.querySelector(' + json(sel) + '); b.click(); return true; })()');
const rows = (t, n, what) => t.waitFor('document.querySelectorAll(".hz-mrow").length === ' + n, 15000, what);
/* the sheet has drawn the month `name`, by what it says it drew (kit.js said), whatever became of the elements */
const drew = (t, name, what) => t.waitFor('(window.__hzip.month().parentNode.__said || "").indexOf(' + json('<h3 class="hz-bn">' + name + '</h3>') + ') >= 0 && document.querySelectorAll(".hz-mrow").length === ' + PEOPLE, 15000, what);

/* the month as it stands against one kept, and the legend still the element it was */
async function same(t, k, what) {
  const d = await t.eval('window.__hzip.same(' + json(k) + ')');
  assert(!d, what + ': the month drawn in place is not the month drawn afresh, ' + d);
  assert(await t.eval('window.__hzip.tagged()'), what + ': the month was drawn whole, not in place, so this says nothing of the drawing in place');
}

async function drawings(t, where) {
  const m = await months(t);
  /* the two months, each opened afresh */
  await opened(t, m.ym, m.names[0]);
  await t.eval('window.__hzip.save("ym")');
  await opened(t, m.prev, m.names[1]);
  const size = await t.eval('window.__hzip.save("prev")');
  assert(size > 100000, where + ': the month opened afresh is ' + size + ' characters, too little to hold 164 rows');
  await t.eval('window.__hzip.tag()');
  let n = 0;
  await press(t, '[data-act="hzNext"]');
  await drew(t, m.names[0], 'the next month');
  await same(t, 'ym', where + ', ' + m.prev + ' stepped on to ' + m.ym); n++;
  await press(t, '[data-act="hzPrev"]');
  await drew(t, m.names[1], 'the month before');
  await same(t, 'prev', where + ', stepped back to ' + m.prev); n++;
  /* the conductors, against the conductors opened afresh: the month opened again and the chip pressed on a whole drawing */
  await press(t, '[data-act="hzWho"][data-args="conductor"]');
  await rows(t, 57, 'the conductors');
  await t.eval('window.__hzip.save("con.inplace")');
  await opened(t, m.prev, m.names[1]);
  /* the sheet's month no longer found, so that the chip draws it whole */
  await t.eval('(function(){ window.__hzip.tag(); var e = window.__hzip.month(); e.parentNode.__said = null; e.removeAttribute("data-control"); return true; })()');
  await press(t, '[data-act="hzWho"][data-args="conductor"]');
  await rows(t, 57, 'the conductors drawn whole');
  assert(!(await t.eval('window.__hzip.tagged()')), where + ': the conductors were to be drawn whole here, and were drawn in place');
  await t.eval('window.__hzip.save("con")');
  const d = await t.eval('window.__hzip.differ(window.__hzip.keep["con.inplace"], window.__hzip.keep.con)');
  assert(!d, where + ', the conductors: the month drawn in place is not the month drawn afresh, ' + d); n++;
  await opened(t, m.prev, m.names[1]);
  await t.eval('window.__hzip.tag()');
  await press(t, '[data-act="hzWho"][data-args="conductor"]');
  await rows(t, 57, 'the conductors');
  await press(t, '[data-act="hzWho"][data-args="all"]');
  await rows(t, PEOPLE, 'everybody again');
  await same(t, 'prev', where + ', the conductors and then everybody'); n++;
  console.log('      ' + where + ': ' + n + ' drawings in place, each the month drawn afresh, element for element');
  await closeAll(t);
}

/* a sync that draws the sheet again: the night above the one Tab reached is settled, and a search box keeps its words */
async function keyboard(t, where) {
  const m = await months(t);
  await opened(t, m.prev, m.names[1]);
  await t.eval('window.__hzip.tag()');
  const nights = await t.eval('Array.prototype.map.call(window.__hzip.month().querySelectorAll(\'[data-act="hzNight"]\'), function (b) { return b.getAttribute("data-args"); })');
  assert(nights.length >= 4, where + ': ' + nights.length + ' nights To settle in ' + m.prev + ', too few to move one up');
  /* the second night is focused, and Tab goes on to the third */
  await t.eval('(function(){ var b = window.__hzip.month().querySelectorAll(\'[data-act="hzNight"]\')[1]; b.focus(); return true; })()');
  await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  const reached = await t.eval('(function(){ var a = document.activeElement; return { args: a.getAttribute("data-args"), seen: a.matches(":focus-visible") }; })()');
  assert(reached.args === nights[2] && reached.seen, where + ': Tab did not reach the third night To settle as the keyboard does: ' + json(reached));
  /* the second night settled: the model gives it no more, and the sheet is drawn again as a sync draws it */
  await t.eval('(function(){ var was = NextHazri.month, gone = ' + json(nights[1]) + '; window.__hzipUnsettle = function () { NextHazri.month = was; };'
    + ' NextHazri.month = function (c, ym, now) { var r = was(c, ym, now), o = {}, k; for (k in r) o[k] = r[k]; if (r.open) o.open = r.open.filter(function (x) { return x.date !== gone; }); return o; };'
    + ' Session.hooks.sheets(); return true; })()');
  try {
    await t.waitFor('!window.__hzip.month().querySelector(\'[data-act="hzNight"][data-args="' + nights[1] + '"]\')', 8000, 'the night settled');
    const now = await t.eval('(function(){ var a = document.activeElement; return { args: a && a.getAttribute("data-args"), act: a && a.getAttribute("data-act") }; })()');
    assert(await t.eval('window.__hzip.tagged()'), where + ': the sheet was drawn whole at the sync, so this says nothing of the drawing in place');
    assert(now.act === 'hzNight' && now.args === nights[2], where + ': the keyboard had reached the night of ' + nights[2] + ', and after the night above it was settled the focus is on ' + json(now));
  } finally { await t.eval('window.__hzipUnsettle(); true'); }
  /* the search box: typed in, and the sheet drawn again under it */
  await t.eval('(function(){ var i = document.querySelector("#hz-mq"); i.focus(); i.value = "driver 0"; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  await rows(t, 99, 'the search "driver 0"');
  await t.eval('Session.hooks.sheets(); true');
  await t.eval('window.__hzip.frames()');
  const box = await t.eval('(function(){ var a = document.activeElement; return { id: a && a.id, value: a && a.value, rows: document.querySelectorAll(".hz-mrow").length }; })()');
  assert(box.id === 'hz-mq' && box.value === 'driver 0' && box.rows === 99, where + ': the search box lost the cursor or the words at a sync: ' + json(box));
  assert(await t.eval('window.__hzip.tagged()'), where + ': the sheet was drawn whole at the sync with a search typed');
  console.log('      ' + where + ': the night Tab reached kept the focus when the one above it went; the search box kept the cursor and "driver 0"');
  await t.eval('(function(){ var i = document.querySelector("#hz-mq"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
  await closeAll(t);
}

K.check('phone 360: a month drawn in place is the month drawn afresh, element for element', async () => drawings(await onPhone(), 'phone 360'));
K.check('desk 1366: a month drawn in place is the month drawn afresh, element for element', async () => drawings(await onDesk(), 'desk 1366'));
K.check('phone 360: the keyboard and the search box keep their place through a drawing in place', async () => keyboard(await onPhone(), 'phone 360'));
K.check('desk 1366: the keyboard and the search box keep their place through a drawing in place', async () => keyboard(await onDesk(), 'desk 1366'));

K.run({ independent: true });
