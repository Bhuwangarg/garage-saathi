/* What only a real page can say of next/sheets/hazriui.js and hazri.css: the seat question in a real sheet answers a
 * real tap, puts the list and the search box back on "Back to the list", answers nothing when its sheet is closed, and
 * shows its search box again when the picker draws the list back over it; an item card's two answers are held from the
 * tap until the write resolves, and are two across on a wide screen. Spec: docs/v2/plan/crew-hazri-ui.md 5.2 and 10.
 * The words, the markup and the rest are test_next_hazri_ui.js (node).
 * Run: node test_next_hazri_ui_browser.js     (NEXTHZUI_PORT unset: a port the system picks) */
'use strict';
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'NEXTHZUI', tag: 'hzui', root: __dirname, pinUsers: [], fixture: '' });
const { assert, sleep } = K;

let t = null;
/* a sheet with the seat picker's two parts, under its ids; what the question answered lands in window.HZ.got */
const OPEN = 'window.HZ = { got: "none" }; HZ.h = Kit.sheet.open({ name: "seatPicker", title: "Seat", detent: "large",'
  + ' body: Kit.search({ id: "fl-sp-q", placeholder: "Search" }) + "<div id=\\"fl-sp-body\\"><p id=\\"the-list\\">list</p></div>",'
  + ' }); NextHazriUi.askWhy(HZ.h, { name: "Ramesh Kumar", seatWord: "Driver 1", reg: "XX00 ST 0001" }).then(function (v) { HZ.got = v; }); true';
const SEARCH_SHOWN = '(function(){ var q = document.querySelector("#fl-sp-q"); return !!q && q.getBoundingClientRect().height > 0; })()';
const shut = async () => { await t.eval('Kit.sheet.close(); true'); await t.waitFor('!document.querySelector("[data-sheet]")', 4000, 'the sheet gone'); };
const open = async () => { await t.eval(OPEN); await t.waitFor('!!document.querySelector(".hz-q-t")', 4000, 'the question'); await sleep(400); };

K.check('the question: drawn in the sheet, the search hidden, its heading focused', async () => {
  t = await K.device('hzui');
  await t.goto('/next/');
  await t.waitFor('!!window.NextHazriUi && !!window.Kit && !!W.all().flTSeatD1', 20000, 'the app');
  await open();
  assert(!(await t.eval(SEARCH_SHOWN)), 'the search box is still on show');
  assert(await t.eval('document.activeElement === document.querySelector(".hz-q-t")'), 'the heading has not the focus');
  assert(await t.eval('getComputedStyle(document.querySelector(".hz-q-t")).fontSize === getComputedStyle(document.documentElement).getPropertyValue("--fs-18").trim()'), 'hazri.css is not applied');
});

K.check('Back to the list: the list and the search are back, the search focused, and the answer is nothing', async () => {
  await t.press('[data-act="hzQBack"]', 'Back to the list');
  await t.waitFor('HZ.got === null', 4000, 'no answer');
  assert(await t.eval('!!document.querySelector("#the-list") && document.activeElement === document.querySelector("#fl-sp-q")'), 'the list or the focus is not back');
  assert(await t.eval(SEARCH_SHOWN), 'the search box is not back');
  await shut();
});

K.check('a tap answers, and a picker that draws its list back gets its search box back', async () => {
  await open();
  await t.press('[data-act="hzQ"][data-args="leave"]', 'on leave');
  await t.waitFor('HZ.got === "leave"', 4000, 'the answer');
  assert(await t.eval('document.querySelectorAll(\'[data-act="hzQ"][aria-disabled="true"]\').length === 3'), 'the rows are not all held');
  await t.eval('HZ.h.el.querySelector("#fl-sp-body").innerHTML = "<p>list</p>"; true');
  await t.waitFor(SEARCH_SHOWN, 4000, 'the search box again');
  await shut();
});

K.check('closing the sheet answers nothing', async () => {
  await open();
  await shut();
  await t.waitFor('HZ.got === null', 4000, 'no answer at the close');
});

K.check('an item card: two answers across on a wide screen, held from the tap until the write resolves', async () => {
  await t.eval('window.HZ = { ran: 0 }; var h = Kit.sheet.open({ name: "hzCard", title: "Card", detent: "large", body: NextHazriUi.itemCard('
    + '{ id: "late:hz-2026-12-14-a", kind: "late", crewId: "d1", title: "Ramesh Kumar", facts: {}, answers: [{ mark: "off", stored: true }, { mark: "absent", byName: "Mohan", madeAt: 1, receivedAt: 2 }] }, {}),'
    + ' }); Kit.on(h.el, "hzAns", function () { HZ.ran++; NextHazriUi.answerItem({}, h.el.querySelector(".hz-item"),'
    + ' function () { return new Promise(function (r) { HZ.go = r; }); }, "Saved it"); }); true');
  await t.waitFor('!!document.querySelector(".hz-a")', 4000, 'the card');
  await sleep(400);
  assert(await t.eval('(function(){ var a = document.querySelectorAll(".hz-a"); return a[0].getBoundingClientRect().top === a[1].getBoundingClientRect().top; })()'), 'not two across at 1366');
  await t.press('[data-act="hzAns"][data-args$=":0"]', 'the first answer');
  await t.waitFor('document.querySelectorAll(\'.hz-a[aria-disabled="true"]\').length === 2', 4000, 'both held');
  await t.press('[data-act="hzAns"][data-args$=":1"]', 'the other answer, held');
  assert(await t.eval('HZ.ran === 1'), 'a held answer ran');
  await t.eval('HZ.go(); true');
  await t.waitFor('document.querySelector(".hz-item").classList.contains("sh-gone")', 4000, 'the card faded');
});

K.run();
