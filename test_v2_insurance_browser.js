/* Garage Saathi v2 -- the insurance tracker in a REAL Chrome against the REAL server (insurance-tracker-frontend-slices.md,
 * IN7), on the fleet the plan was written on -- 30 buses whose Insurance paper lapsed months ago with no number, 243 with
 * no Insurance paper -- and one bus whose policy ran out ten days ago. Run: node test_v2_insurance_browser.js
 * Exits non-zero on any failure.
 *
 *   1. THE RENEWAL IN FOUR PRESSES (insurance-tracker-ux.md 3 C, "4 taps plus typing"), as the owner: Attention says the
 *      one lapsed bus and the 273 with nothing in one row each. The bus's row (press 1) opens Renew over Policies with the
 *      number focused -- the insurer is known, so it is already chosen -- and the dates worked out from the old policy. The
 *      number is typed, the keyboard goes on to the premium, the policy's PDF is attached (the attach control, press 2,
 *      and the file, press 3), and Save is press 4. The policy sheet comes back with the new policy in force; on the
 *      server the bus's Insurance paper has the new number and day, the old paper is still there and not removed, the
 *      record holds the premium and the PDF, and the number is linked to the insurer. The row is gone from Attention.
 *   2. THE WALK BY KEYBOARD ALONE (insurance-tracker-ui.md 3.5): opened from Attention's counted row, then not one press.
 *      Tab goes insurer, number, start, runs out, premium, IDV, cover, attach, Save and next, Skip, Not on the road, the
 *      Drive link, in that order; Enter in the number saves bus 1 and draws "Bus 2 of 273" with the focus on the number
 *      and the insurer, cover and dates carried.
 *
 * A PRESS IS A MOUSE PRESS OR A FILE CHOSEN in the file window; keys (typing, Tab, Enter) are typing. Every one of them is
 * real input (v2_browser_kit.js); the page is only READ from script.
 *
 * PROVED BY BREAKING (15 Dec 2026, on a copy of the tree given as V2INS_ROOT, the repo untouched): a Policies screen that
 * ignores the route's `sheet` opens the policy and not Renew -> check 1 is red; a Renew sheet that opens with the focus on
 * the insurer though one is chosen -> check 1 is red; a walk that puts bus 2's focus on the carried insurer -> check 2 is
 * red.
 * And on 17 Dec 2026: a form that draws the reason's box red whatever was typed -> check 3 is red; a press of Save and next
 * that does not draw the empty number red -> check 3 is red.
 *
 * With no Chrome to start it prints NOT MEASURED and exits 0, as the other browser checks do. Knobs: V2INS_PORT (any free
 * port unless said), V2INS_ROOT, V2INS_ONLY, V2INS_KEEPGOING, CHROME_BIN, PYTHON. No PIN is printed or kept: the kit gives
 * random ones. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');
// The kit looks for Chrome where a Mac and Linux keep it; on Windows this names the installed one, so the check runs here
// and is not passed over. A CHROME_BIN already set is left alone.
if (process.platform === 'win32' && !process.env.CHROME_BIN) {
  const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((f) => fs.existsSync(f));
  if (exe) process.env.CHROME_BIN = exe;
}
const kit = require('./v2_browser_kit.js');

/* Invented, every one: no real registration, policy or person. Policy numbers are what the office types; the link to an
 * insurer is kept under the number as claims.js keys it (upper case, no spaces). */
const P = {
  bus: 'b-ins-10', reg: 'XX00 IN 0010', oldNo: 'TEST/OD/2025/0010', newNo: 'TEST/OD/2026/0777', premium: '43900',
  insurer: 'ins-t-new', insurerName: 'Test National Insurance',
  lapsed: 30, none: 243,
};
const FIXTURE = `
import datetime as _dt
IST = 19800000                  # India's clock, in ms ahead of UTC: the days below are India's, whatever this machine's is
DAY = 86400000
_today = (now + IST) // DAY
def ist_midnight(days):         # a paper's expiry as round 9 keeps it: the ms of that day's local midnight
    return (_today + days) * DAY - IST
def ist_day(days):              # and a policy record's, 'YYYY-MM-DD'
    return (_dt.date(1970, 1, 1) + _dt.timedelta(days=_today + days)).isoformat()
rec("meta", "garage", {"key": "garage", "name": "Test Garage", "biz": "Test Garage", "radiusM": 200,
    "insurers": [{"id": "${P.insurer}", "name": "${P.insurerName}"}, {"id": "ins-t-uni", "name": "Test United Insurance"}],
    "policyInsurer": {"${P.oldNo}": "${P.insurer}"}})
def bus(bid, reg, docs, **extra):
    d = {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 90000, "serviceIntervalKm": 10000,
         "company": "Test Travels", "model": "Volvo 9600", "docs": docs}
    d.update(extra)
    rec("buses", bid, d)
    # seen in the last 30 days, so the tracker is about it (insurance-tracker-owner-answers.md 1: GPS, redBus or a fill)
    rec("fuel", "fu-" + bid, {"busId": bid, "litres": 200, "cost": 18400, "odometer": 90000, "full": True, "pump": "Test Pump",
        "at": now - 2 * DAY, "by": "u-sup"}, at=now - 2 * DAY)
# the plan's shape: 30 papers lapsed more than 60 days ago, with no number, and 243 buses with no Insurance paper at all
for i in range(1, ${P.lapsed} + 1):
    bus("b-lp-%02d" % i, "XX00 LP %04d" % i, [{"type": "Insurance", "number": "", "expiry": ist_midnight(-(100 + 7 * i)), "photo": ""}],
        docsFolderId="TEST-FOLDER-%02d" % i)
for i in range(1, ${P.none} + 1):
    bus("b-no-%03d" % i, "XX00 NO %04d" % i, [{"type": "Fitness", "number": "TEST-FIT-%03d" % i, "expiry": ist_midnight(200), "photo": ""}] if i % 3 else [])
# and one bus ten days past its policy, whose insurer the garage knows
bus("${P.bus}", "${P.reg}", [{"type": "Insurance", "number": "${P.oldNo}", "expiry": ist_midnight(-10), "photo": ""}])
rec("policies", "po-${P.bus}-" + ist_day(-10), {"kind": "policy", "busId": "${P.bus}", "number": "${P.oldNo}", "start": ist_day(-374),
    "expiry": ist_day(-10), "premium": 41250, "idv": 1450000, "cover": "comp", "pdf": []})
`;

const K = kit({ prefix: 'V2INS', tag: 'ins', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE });
const { check, device, signIn, go, sleep, assert, fail, srvWait, srvRec } = K;
const D = { presses: 0 };

/* ---------- reading what the page holds ---------- */
// The name of what has the cursor: a policy field, the attach box, a button, or the bus card's Drive link.
const FOCUS = '(function(){ var a = document.activeElement; if (!a || a === document.body) return "body"; var g = function(k){ return a.getAttribute(k); };'
  + ' return g("data-po-f") || (a.type === "file" ? g("name") : null) || g("data-po") || g("data-act") || (g("data-po-drive") !== null ? "drive" : null)'
  + ' || a.tagName.toLowerCase() + "." + String(a.className || "").split(" ")[0]; })()';
const FOCUS_IN = (sel, want) => '(function(){ var a = document.activeElement; return !!a && !!a.closest(' + JSON.stringify(sel) + ') && a.getAttribute("data-po-f") === ' + JSON.stringify(want) + '; })()';
const field = (form, k) => 'document.querySelector(' + JSON.stringify(form + ' [data-po-f="' + k + '"]') + ')';
const value = (t, form, k) => t.eval('(function(){ var e = ' + field(form, k) + '; return e ? e.value : null; })()');
const text = (t, sel) => t.eval('(function(){ var e = document.querySelector(' + JSON.stringify(sel) + '); return e ? e.innerText.replace(/\\s+/g, " ").trim() : null; })()');

// An India day, `days` from today (the server's fixture counts the same way).
function istDay(days) { return new Date(Date.now() + 19800000 + (days || 0) * 86400000).toISOString().slice(0, 10); }
function plusYearLessDay(day) { const d = new Date(Date.UTC(+day.slice(0, 4) + 1, +day.slice(5, 7) - 1, +day.slice(8, 10) - 1)); return d.toISOString().slice(0, 10); }
// A paper's expiry on the server (round 9's ms of local midnight) as its India day.
const dayOfMs = (ms) => new Date(ms + 19800000).toISOString().slice(0, 10);
const keyOf = (n) => String(n).replace(/\s+/g, '').toUpperCase();

/* ---------- the keyboard ---------- */
async function tabOnce(t, stops) {
  await t.tab();
  const f = await t.eval(FOCUS);
  // A date box is one stop of the reading order however many parts of it Tab goes through (day, month, year).
  if (f !== stops[stops.length - 1]) stops.push(f);
  return f;
}
async function tabTo(t, want, stops, most) {
  for (let i = 0; i < (most || 14); i++) if (await tabOnce(t, stops) === want) return;
  fail('[' + t.tag + '] Tab did not reach ' + want + '; it went ' + stops.join(', '));
}
async function backTabTo(t, want) {
  for (let i = 0; i < 40; i++) { await t.key('Tab', 'Tab', 9, 8); if (await t.eval(FOCUS) === want) return; }
  fail('[' + t.tag + '] Shift+Tab did not come back to ' + want + '; it is on ' + await t.eval(FOCUS));
}
// A day typed into the date box with the cursor in its first part, as the office types one: day, month, year.
async function typeDay(t, form, k, day) {
  await t.type(day.slice(8, 10) + day.slice(5, 7) + day.slice(0, 4), 40);
  const v = await value(t, form, k);
  assert(v === day, '[' + t.tag + '] ' + day + ' typed day first into the ' + k + ' box reads ' + JSON.stringify(v));
}
async function holdsFocus(t, sel, want, what) {
  await t.waitFor(FOCUS_IN(sel, want), 8000, what);
  await sleep(400);                                        // and keeps it: a late focus move is a focus a person loses
  assert(await t.eval(FOCUS_IN(sel, want)), '[' + t.tag + '] ' + what + ': the focus then went to ' + await t.eval(FOCUS));
}

/* ---------- 1: the renewal in four presses ---------- */
const RENEW = 'dialog.ov-sheet[open] [data-sheet="renew"] form[data-po-form="renew"]';

check('Attention\'s lapsed bus, renewed in four presses and typing: Renew opens on its number, and the new policy is in force', async () => {
  const t = D.owner = await device('owner');
  await t.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' });   // the office's clock, whatever this machine's
  const pressAt = t.pressAt;
  t.pressAt = (p) => { D.presses++; return pressAt(p); };
  await signIn(t, 'owner', 'u-owner');

  const oldDoc = srvRec('buses', P.bus).docs[0];
  const start = (() => { const d = new Date(Date.UTC(+dayOfMs(oldDoc.expiry).slice(0, 4), +dayOfMs(oldDoc.expiry).slice(5, 7) - 1, +dayOfMs(oldDoc.expiry).slice(8, 10) + 1)); return d.toISOString().slice(0, 10); })();
  const expiry = plusYearLessDay(start);

  await go(t, 'attention');
  const row = 'a.v2row[data-act="go"][data-i="insurance:' + P.bus + '"]';
  await t.waitFor('!!document.querySelector(' + JSON.stringify(row) + ')', 20000, 'the lapsed bus on Attention');
  const says = await text(t, row), counted = await text(t, 'a.v2row[data-i="insurance:none"]');
  assert(says.indexOf(P.reg) === 0 && says.indexOf('expired 10 days ago') > 0, 'the lapsed bus reads: ' + says);
  assert(counted && counted.indexOf((P.lapsed + P.none) + ' buses') >= 0, 'the counted row reads: ' + counted);
  const rows = await t.eval('document.querySelectorAll(\'a.v2row[data-i^="insurance:"]\').length');
  assert(rows === 2, 'insurance has ' + rows + ' rows on Attention, not one for the lapsed bus and one for the 273');

  D.presses = 0;
  await t.press(row, 'the lapsed bus on Attention');                                    // press 1
  await t.waitFor('!!document.querySelector(' + JSON.stringify(RENEW) + ')', 8000, 'the Renew sheet for ' + P.reg);
  const route = await t.eval('JSON.stringify(Router.current())');
  assert(JSON.parse(route).id === 'policies', 'the row led to ' + route);
  await holdsFocus(t, RENEW, 'number', 'Renew open with the cursor in the policy number');
  const opened = { insurer: await value(t, RENEW, 'insurer'), number: await value(t, RENEW, 'number'), start: await value(t, RENEW, 'start'),
                   expiry: await value(t, RENEW, 'expiry'), premium: await value(t, RENEW, 'premium'), idv: await value(t, RENEW, 'idv') };
  const want = { insurer: P.insurer, number: '', start: start, expiry: expiry, premium: '', idv: '' };
  assert(JSON.stringify(opened) === JSON.stringify(want), 'Renew opened holding ' + JSON.stringify(opened) + ', not ' + JSON.stringify(want));

  await t.type(P.newNo, 40);
  const stops = ['number'];
  await tabTo(t, 'premium', stops);
  assert(stops.join() === 'number,start,expiry,premium', 'Tab from the number went ' + stops.join(', '));
  await t.type(P.premium, 40);
  // A one-page PDF, as a phone's scanner writes one; the server takes what begins %PDF- and no other PDF.
  const pdf = path.join(K.DATA, 'policy-2026.pdf');
  fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  await t.photo('document.querySelector(' + JSON.stringify(RENEW + ' [data-po-doc] label.btn') + ')', pdf, 'Attach the policy');   // press 2
  D.presses++;                                                                             // press 3: the file, in the file window
  await t.waitFor('(function(){ var b = document.querySelector(' + JSON.stringify(RENEW + ' [data-po-doc]') + '); return !!b && b.innerText.indexOf("policy-2026.pdf") >= 0'
    + ' && !!b.querySelector(\'[data-po="poDocRemove"]\') && !b.querySelector(".photo-note"); })()', 20000, 'the PDF sent and shown as attached');
  await t.press(RENEW + ' button[data-po="poRenewSave"]', 'Save the new policy');           // press 4
  const IN_FORCE = 'dialog.ov-sheet[open] [data-sheet="policy"][data-bus="' + P.bus + '"]';
  await t.waitFor('(function(){ var e = document.querySelector(' + JSON.stringify(IN_FORCE) + '); return !!e && e.innerText.indexOf(' + JSON.stringify(P.newNo) + ') >= 0; })()',
    10000, 'the policy sheet again, with ' + P.newNo + ' in force');
  assert(D.presses === 4, 'the renewal took ' + D.presses + ' presses, not 4');

  const bus = await srvWait('the bus with the new Insurance paper', () => {
    const b = srvRec('buses', P.bus);
    return b && (b.docs || []).some((d) => d.number === P.newNo) ? b : null;
  });
  const papers = bus.docs.filter((d) => d.type === 'Insurance');
  const nu = papers.find((d) => d.number === P.newNo), old = papers.find((d) => d.number === P.oldNo);
  assert(dayOfMs(nu.expiry) === expiry && !nu.removedAt, 'the new paper is ' + JSON.stringify(nu) + ', to run out ' + expiry);
  assert(old && !old.removedAt && old.expiry === oldDoc.expiry, 'the old paper is ' + JSON.stringify(old) + ': a renewal keeps it as it was');
  const id = 'po-' + P.bus + '-' + expiry;
  const pol = await srvWait('the policy record ' + id, () => srvRec('policies', id));
  assert(pol.number === P.newNo && pol.start === start && pol.premium === Number(P.premium) && pol.idv == null,
    'the record is ' + JSON.stringify(pol));
  assert(Array.isArray(pol.pdf) && pol.pdf.length === 1 && /\.pdf$/.test(pol.pdf[0]) && !nu.photo, 'the PDF is not on the record alone: ' + JSON.stringify([pol.pdf, nu.photo]));
  await srvWait('the new number linked to ' + P.insurerName, () => ((srvRec('meta', 'garage') || {}).policyInsurer || {})[keyOf(P.newNo)] === P.insurer);
});

/* ---------- 2: the walk by keyboard alone ---------- */
const WALK = '[data-po-walk-main] form[data-po-form="walk"]';
const ORDER = ['insurer', 'number', 'start', 'expiry', 'premium', 'idv', 'cover', 'poDoc', 'poSaveNext', 'poSkip', 'poOffBtn', 'drive'];

check('the walk by keyboard alone: Tab in the reading order, and Enter in the number saves bus 1 and opens bus 2 on its number', async () => {
  const t = D.owner;
  const M = P.lapsed + P.none, first = 'b-lp-01', firstReg = 'XX00 LP 0001', number = 'TEST/WALK/0001';
  const start = istDay(0), expiry = plusYearLessDay(start);
  await t.esc();
  await t.waitFor('!document.querySelector("dialog.ov-sheet[open]")', 6000, 'the policy sheet closed');
  await go(t, 'attention');
  await t.waitFor('!!document.querySelector(\'a.v2row[data-i="insurance:none"]\')', 15000, 'the counted row on Attention');
  await t.waitFor('!document.querySelector(\'a.v2row[data-i="insurance:' + P.bus + '"]\')', 10000, 'the renewed bus gone from Attention');
  await t.press('a.v2row[data-i="insurance:none"]', 'the counted row on Attention');
  const n = (k) => '(function(){ var e = document.querySelector("[data-po-walk-n]"); return !!e && e.textContent.trim() === "Bus ' + k + ' of ' + M + '"; })()';
  await t.waitFor(n(1), 10000, '"Bus 1 of ' + M + '" in the walk');
  const before = D.presses;

  await holdsFocus(t, WALK, 'insurer', 'the walk open with the cursor in the insurer (none carried yet)');
  await t.type(P.insurerName.slice(0, 7), 40);                          // "Test Na": the select chooses as its letters are typed
  assert(await value(t, WALK, 'insurer') === P.insurer, 'the insurer select holds ' + await value(t, WALK, 'insurer'));
  const stops = ['insurer'];
  await tabTo(t, 'number', stops);
  await t.type(number, 40);
  await tabTo(t, 'start', stops);
  await typeDay(t, WALK, 'start', start);
  await tabTo(t, 'expiry', stops);
  await typeDay(t, WALK, 'expiry', expiry);
  await tabTo(t, 'cover', stops);
  await t.type('Comp', 40);                                             // "Comprehensive (own damage and third party)"
  await tabTo(t, 'drive', stops, 20);
  assert(stops.join() === ORDER.join(), 'Tab went ' + stops.join(', ') + '\n          not ' + ORDER.join(', '));

  await backTabTo(t, 'number');
  assert(await value(t, WALK, 'number') === number, 'the number box holds ' + JSON.stringify(await value(t, WALK, 'number')));
  await t.enter();
  await t.waitFor(n(2), 10000, '"Bus 2 of ' + M + '" after Enter in the number');
  await t.waitFor('(function(){ var f = document.querySelector(' + JSON.stringify(WALK) + '); return !!f && f.getAttribute("data-po-bus") !== "' + first + '"; })()', 5000, 'bus 2\'s form');
  await holdsFocus(t, WALK, 'number', 'bus 2 opened with the cursor in its number');
  const next = { number: await value(t, WALK, 'number'), insurer: await value(t, WALK, 'insurer'), cover: await value(t, WALK, 'cover'),
                 start: await value(t, WALK, 'start'), expiry: await value(t, WALK, 'expiry') };
  assert(JSON.stringify(next) === JSON.stringify({ number: '', insurer: P.insurer, cover: 'comp', start: start, expiry: expiry }), 'bus 2 opened holding ' + JSON.stringify(next));
  const line = await text(t, '[data-po-walk-line]');
  assert(line === 'Saved ' + firstReg + '.', 'the walk\'s line says ' + JSON.stringify(line));
  assert(D.presses === before, (D.presses - before) + ' presses in a walk by keyboard alone');

  const pol = await srvWait('bus 1\'s policy record', () => srvRec('policies', 'po-' + first + '-' + expiry));
  assert(pol.number === number && pol.start === start && pol.cover === 'comp', 'bus 1\'s record is ' + JSON.stringify(pol));
  const bus = await srvWait('bus 1\'s new Insurance paper', () => { const b = srvRec('buses', first); return b && b.docs.some((d) => d.number === number) ? b : null; });
  assert(dayOfMs(bus.docs.find((d) => d.number === number).expiry) === expiry, 'bus 1\'s paper is ' + JSON.stringify(bus.docs));
});

/* ---------- 3: an empty number is not drawn red before anyone has typed it ---------- */
const RED = (k) => '(function(){ var e = ' + field(WALK, k) + '; return !!e && e.getAttribute("aria-invalid") === "true"; })()';

check('bus 2\'s empty number is not drawn red on open nor when another box is typed in; a press of Save and next draws it red', async () => {
  const t = D.owner;
  const M = P.lapsed + P.none;
  await t.waitFor('(function(){ var e = document.querySelector("[data-po-walk-n]"); return !!e && e.textContent.trim() === "Bus 2 of ' + M + '"; })()', 8000, 'bus 2 in the walk');
  assert(await value(t, WALK, 'number') === '', 'bus 2\'s number is not empty');
  assert(await text(t, WALK + ' [data-po-why]') === 'Type the policy number.', 'Save and next does not say why it is held');
  assert(!(await t.eval(RED('number'))), 'bus 2 opened with its empty number drawn red');
  await tabTo(t, 'premium', ['number']);
  await t.type('5', 40);                                   // a box redrawn by another's input (refreshForm)
  await sleep(300);
  assert(!(await t.eval(RED('number'))), 'typing the premium drew the empty number red');
  await t.press(WALK + ' button[data-po="poSaveNext"]', 'Save and next, with no number');
  await t.waitFor(RED('number'), 4000, 'the number drawn red after Save and next was pressed without it');
  const n = await t.eval('document.querySelector("[data-po-walk-n]").textContent.trim()');
  assert(n === 'Bus 2 of ' + M, 'a press with no number moved the walk on: ' + n);
});

K.run();
