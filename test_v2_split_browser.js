/* Garage Saathi v2 -- the SPLIT VIEW (the Desk canvas) in a REAL Chrome against the REAL server: at desk density in a
 * window of 1280px or more, Jobs and Buses show the list beside the thing a row opens (People already did, from 1024), and a press is the ROUTE
 * to the detail as ever (a history entry, Back, a reload on the same card) with the list kept beside it and its row
 * tinted; narrower, the same press opens the detail's own screen alone, exactly as before.
 * Run: node test_v2_split_browser.js     Exits non-zero on any failure.
 * Knobs: V2SPLIT_PORT, V2SPLIT_ROOT. Every touch is real input; the page is only read.
 * The detail's own handlers work beside the list: a press on the card's Change (crew) opens the crew sheet, which is the
 * job card's handler running beside the Jobs list's.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
for i in range(1, 9):
    rec("buses", "b-s-%02d" % i, {"regNo": "RJ14 SP %04d" % (4000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 60000 + i * 10, "serviceIntervalKm": 10000})
for k in range(1, 7):
    rec("jobcards", "j-s-%02d" % k, {"busId": "b-s-%02d" % k, "problem": "Split fault %02d" % k, "priority": "medium",
        "status": "open", "assignedTo": None, "assignees": [], "enterAt": now - k * 600000, "startAt": None,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [],
        "coreReturns": [], "createdAt": now - k * 600000})
for i in range(1, 7):
    rec("drivers", "c-s-%02d" % i, {"name": "Split Person %02d" % i, "crewRole": "driver", "phone": "98293%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
`;

const K = kit({ prefix: 'V2SPLIT', tag: 'split', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE });
const { check, device, signIn, go, sleep, assert } = K;
const D = {};

// What the page shows: the route, the rows tinted, the first row, the pane's words, a Back control, the history's length.
const READ = `JSON.stringify((function () {
  var c = (window.Router && Router.current()) || {};
  var pane = document.querySelector('#gs-pane');
  var cur = document.querySelectorAll('.split-list [aria-current="true"], .pe-master [aria-current="true"]');
  var first = document.querySelector('.split-list .v2row, .pe-master .v2row');
  var words = function (e) { return e ? String(e.innerText || '').replace(/\\s+/g, ' ').trim() : ''; };
  var t = cur[0] ? cur[0].querySelector('.t') : null;
  var slave = document.querySelector('.pe-slave');
  var side = pane || slave;
  return { route: c.id || null, params: c.params || null, pane: !!pane, slave: !!slave, tinted: cur.length,
           firstTinted: !!(first && first.getAttribute('aria-current') === 'true'), sel: words(t).split(' ').slice(0, 3).join(' '),
           paneHas: !!(t && side && words(side).indexOf(words(t).split(' ').slice(0, 3).join(' ')) >= 0),
           back: !!document.querySelector('.apphead-back'), card: !!(pane && pane.querySelector('.jc')),
           hist: history.length };
})())`;
const read = async (t) => JSON.parse(await t.eval(READ));
const rowAt = (sel, n) => '(document.querySelectorAll(' + JSON.stringify(sel) + ')[' + n + '] || null)';

async function pressExpr(t, expr, what) { const p = await t.at(expr, what); await t.pressAt(p); }
async function wide(t) { await t.send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(300); }
async function narrow(t) { await t.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(300); }

check('1366: Jobs shows the first card beside the list; a press on another row is a ROUTE to that card, drawn beside the list', async () => {
  const t = D.t = await device('split');
  await wide(t);
  await signIn(t, 'owner', 'u-owner');
  await go(t, 'jobs');
  await t.waitFor('!!document.querySelector("#gs-pane .jc")', 15000, 'the first card in the pane');
  let r = await read(t);
  assert(r.route === 'jobs' && r.pane && r.card, 'no card beside the list: ' + JSON.stringify(r));
  assert(r.tinted === 1 && r.firstTinted, 'the first row is not the one selected: ' + JSON.stringify(r));
  assert(r.paneHas, 'the pane does not show the selected row: ' + JSON.stringify(r));
  const h0 = r.hist;
  await pressExpr(t, rowAt('.split-list button.v2row[data-card]', 1), 'the second card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the route to move to the card');
  await t.waitFor('!!document.querySelector("#gs-pane .jc")', 8000, 'the card beside the list');
  await sleep(300);
  r = await read(t);
  assert(r.route === 'jobcard' && r.params && r.params.id, 'the press did not navigate: ' + JSON.stringify(r));
  assert(r.tinted === 1 && !r.firstTinted && r.paneHas && r.card, 'the second row is not the one shown: ' + JSON.stringify(r));
  assert(r.back, 'the card has no Back control');
  assert(r.hist === h0 + 1, 'the press did not add one history entry (' + h0 + ' -> ' + r.hist + ')');
  const id = r.params.id;
  // Back returns to the list; Forward and a reload return to the same card.
  await t.eval('history.back()');
  await t.waitFor('Router.current().id === "jobs"', 8000, 'Back to the list');
  await t.eval('history.forward()');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'Forward to the card');
  await t.eval('location.reload()');
  await t.waitFor('!!document.querySelector("#gs-pane .jc") && Router.current().id === "jobcard"', 20000, 'the same card after a reload');
  r = await read(t);
  assert(r.params.id === id && r.tinted === 1 && r.paneHas, 'the reload did not return to the same card: ' + JSON.stringify(r));
});

check('1366: the card on its route works beside the list -- its own Change (crew) opens the crew sheet', async () => {
  const t = D.t;
  await t.pressFor('#gs-pane [data-act="jobCrew"]', '!!document.querySelector("dialog.ov-sheet[open]")', 'the crew sheet from the card');
  await t.press('dialog.ov-sheet[open] .ov-close', 'the sheet\'s Close');
  await sleep(400);
  const r = await read(t);
  assert(r.route === 'jobcard' && r.pane && r.card, 'the card is gone after the sheet: ' + JSON.stringify(r));
  // A press on the list's own row, beside the card, still works: the Jobs handlers are live on the card's page.
  const was = r.params.id;
  await pressExpr(t, rowAt('.split-list button.v2row[data-card]', 3), 'the fourth card');
  await t.waitFor('Router.current().params && Router.current().params.id !== ' + JSON.stringify(was), 8000, 'the route to the fourth card');
});

check('1366: Buses: the first bus is shown; a press on a bus is a route to it, beside the register. People: a person is a route with the list beside', async () => {
  const t = D.t;
  await go(t, 'buses');
  await t.waitFor('!!document.querySelector("#gs-pane .bs-one")', 15000, 'the first bus in the pane');
  let r = await read(t);
  assert(r.tinted === 1 && r.firstTinted && r.paneHas, 'Buses: the first bus is not shown: ' + JSON.stringify(r));
  // The register's preview has no page of its own to go Back from: a Back there would leave the screen, not the bus.
  assert(!(await t.eval('!!document.querySelector("#gs-pane [data-act=busBack]")')), 'the previewed bus carries a Back control');
  await pressExpr(t, rowAt('.split-list a.bs-row[data-bs-open]', 2), 'the third bus');
  await t.waitFor('Router.current().params && !!Router.current().params.busId', 8000, 'the route to the bus');
  await sleep(500);
  r = await read(t);
  assert(r.route === 'buses' && r.params && r.params.busId, 'Buses: the press did not navigate: ' + JSON.stringify(r));
  assert(r.pane && r.tinted === 1 && !r.firstTinted && r.paneHas, 'Buses: the third bus is not the one shown beside the register: ' + JSON.stringify(r));
  // People keeps its own route-based list and person (desk >= 1024); a person is a route as ever, with the list beside.
  await go(t, 'people');
  await t.waitFor('!!document.querySelector(".pe-list .pe-person, .pe-master .pe-person")', 15000, 'the crew list');
  await pressExpr(t, '(document.querySelectorAll(".pe-person")[1] || null)', 'the second person');
  await t.waitFor('Router.current().params && !!Router.current().params.id', 8000, 'the route to the person');
  await t.waitFor('!!document.querySelector(".pe-slave .pe-detail")', 8000, 'the person beside the list');
  r = await read(t);
  assert(r.route === 'people' && r.tinted === 1 && r.paneHas, 'People: the person is not shown beside the list: ' + JSON.stringify(r));
});

check('1100: the same presses OPEN THE DETAIL SCREEN with Back, as they always did', async () => {
  const t = D.t;
  await narrow(t);
  await go(t, 'jobs');
  await t.waitFor('!!document.querySelector(".jb-list [data-card]")', 15000, 'the list');
  let r = await read(t);
  assert(!r.pane && r.tinted === 0, 'a pane at 1100: ' + JSON.stringify(r));
  await t.press('.jb-list button.v2row[data-card]', 'a card');
  await t.waitFor('Router.current().id === "jobcard"', 8000, 'the card screen');
  r = await read(t);
  assert(r.back && !r.pane, 'the card screen has no Back at 1100: ' + JSON.stringify(r));
  await go(t, 'buses');
  await t.press('a.bs-row[data-bs-open]', 'a bus');
  await sleep(500);
  r = await read(t);
  assert(r.route === 'buses' && r.params && r.params.busId && !r.pane, 'a bus did not open as its own page at 1100: ' + JSON.stringify(r));
});

check('the window crossing 1280 redraws the list screen: the pane comes and goes', async () => {
  const t = D.t;
  await go(t, 'jobs');
  await t.waitFor('!!document.querySelector(".jb-list [data-card]")', 15000, 'the list');
  await wide(t);
  await t.waitFor('!!document.querySelector("#gs-pane .jc")', 8000, 'the pane after widening');
  await narrow(t);
  await t.waitFor('!document.querySelector("#gs-pane")', 8000, 'the pane gone after narrowing');
  const r = await read(t);
  assert(r.route === 'jobs' && r.tinted === 0, 'narrowed list: ' + JSON.stringify(r));
});

K.run({ independent: false });
