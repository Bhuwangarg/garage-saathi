/* Garage Saathi v2 -- round 3, returned: a tyre and a battery fitted, in a REAL Chrome against the REAL server, and
 * the old app (live beside the new one) reading the tyre.
 *   evidence/round3-check/RETURN-ORDER.md, point 2: "A tyre just fitted is not on the Pieces list unless its label
 *   sorts early", and point 3: "A tyre fitted with no reading typed shows as '100% worn' in the old app".
 * Run: node test_v2_fit_browser.js     Exits non-zero on any failure.
 *
 *   1. On a fleet with more pieces than the 200 drawn (210 alternators sort before batteries and tyres): a new tyre
 *      fitted at RR and a new battery, the reading left blank, are each first on Fuel & tyres, Pieces at once and
 *      after a reload; on the server each is fitted at the bus's own reading, in installedOdo and in its history line.
 *   2. The old app, signed in on another device, shows that tyre on its bus's page as 0% worn.
 *
 * EVERY TOUCH IS REAL INPUT in the new app; the old app is signed in by its own tiles and PIN pad, and its bus page is
 * opened with its own navigation functions, from script, to be read.
 *
 * RED ON THE COMMIT THIS STARTED FROM: git archive 098fe5b | tar -x -C <dir> && V2FIT_ROOT=<dir> V2FIT_KEEPGOING=1
 * node test_v2_fit_browser.js. Knobs: V2FIT_PORT, V2FIT_ROOT, V2FIT_ONLY, V2FIT_KEEPGOING, CHROME_BIN, PYTHON. No PIN is
 * printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js).
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
rec("buses", "b-t-01", {"regNo": "RJ14 PB 8117", "routeLabel": "Jaipur - Delhi", "status": "active", "odometer": 362063,
                       "serviceIntervalKm": 10000})
rec("buses", "b-t-02", {"regNo": "RJ14 PB 8118", "routeLabel": "Jaipur - Delhi", "status": "active", "odometer": 120000,
                       "serviceIntervalKm": 10000})
for i in range(1, 211):
    rec("components", "cmp-alt-%03d" % i, {"kind": "alternator", "label": "Alternator %03d" % i, "serial": "ALT-%03d" % i,
        "busId": "b-t-02", "position": "Engine", "state": "in-service", "installedAt": now - 30 * 86400000, "installedOdo": 100000,
        "history": [{"type": "install", "at": now - 30 * 86400000, "odo": 100000, "busId": "b-t-02", "position": "Engine"}]})
`;

const K = kit({ prefix: 'V2FIT', tag: 'fit', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE });
const { check, device, signIn, go, sleep, assert, fail, noteSaid } = K;
const inSheet = K.inSheet;
const D = {};

async function piecesTab(t) {
  await go(t, 'fuel');
  await t.pressFor('[data-act="ftTab"][data-tab="pieces"]', '!!document.querySelector(\'[data-act="ftTab"][data-tab="pieces"][aria-selected="true"]\')', 'the Pieces tab');
  await t.waitFor('document.querySelectorAll(".ft-piece").length > 0', 10000, 'the Pieces list');
}
const firstPieces = (t, n) => t.eval('Array.prototype.slice.call(document.querySelectorAll(".ft-piece"), 0, ' + n + ').map(function(e){ return (e.innerText || "").replace(/\\s+/g, " ").trim(); })');

async function fitNew(t, kind, o) {
  await t.pressFor('[data-act="ftFit"][data-kind="' + kind + '"]', '!!' + inSheet('[data-sheet="fit"]'), 'Fit ' + kind);
  await t.choose(inSheet('[data-field="pieceId"]'), 'A new', 'the new ' + kind);
  assert((await t.eval(inSheet('[data-field="pieceId"]') + '.value')) === '__new', 'typing did not choose the new ' + kind);
  await t.waitFor('!' + inSheet('[data-newpiece]') + '.hidden', 4000, 'the new ' + kind + '\'s fields');
  await t.fill(inSheet('[data-field="serial"]'), o.serial, 'the number on it');
  await t.fill(inSheet('[data-field="cost"]'), o.cost, 'what it cost');
  await t.pressEl('Array.prototype.filter.call(document.querySelectorAll("dialog.ov-sheet[open] .ft-pick"), function(r){ return /' + o.reg + '/.test(r.textContent); })[0]', 'the bus ' + o.reg);
  await t.fill(inSheet('[data-field="position"]'), o.pos, 'the position');
  // The odometer is left blank, as the sheet allows.
  assert((await t.eval('(' + inSheet('[data-field="odometer"]') + ' || {}).value || ""')) === '', 'the reading was not blank');
  await t.waitFor('!' + inSheet('[data-act="ftSaveFit"]') + '.hasAttribute("aria-disabled")', 4000, 'Fit pressable');
  /* CHANGED ON PURPOSE, round 5 returned: the fit is pressed once the note of the fit before it has gone. The same
   * note said again while it is still on screen is the same note, kept longer (v2/ui/overlay.js, TOASTS), and the
   * recorder counts notes as they appear: under the whole suite's load the battery came less than four seconds after
   * the tyre, the one "Fitted" stayed up, and the check said the battery's was never said (the suite, 27 Nov, runs 1
   * and 2; alone it passed: evidence/round5/returned/diag). Each fit must still be said once. */
  await t.waitFor('!Array.prototype.some.call(document.querySelectorAll("dialog.ov-toast"), function(x){ return /Fitted/.test(x.textContent || ""); })', 12000, 'the note of the fit before this one to have gone');
  const n0 = (await t.notes()).length;
  await t.press('dialog.ov-sheet[open] [data-act="ftSaveFit"]', 'Fit');
  await noteSaid(t, /^Fitted$/, n0, 'the fit of the ' + kind);
  await sleep(600);
}

check('a new tyre at RR and a new battery, fitted with no reading typed, are each first on the Pieces list at once and after a reload, and are fitted at the bus\'s own reading', async () => {
  const t = D.sup = await device('sup');
  await signIn(t, 'supervisor', 'u-sup');
  await piecesTab(t);
  await fitNew(t, 'tyre', { serial: 'AUD TYRE 7781', cost: '17500', reg: 'RJ14 PB 8117', pos: 'RR' });
  let first = await firstPieces(t, 2);
  assert(/^Tyre RR · AUD TYRE 7781/.test(first[0] || ''), 'after "Fitted" the first piece is ' + JSON.stringify(first[0]) + ', not the tyre just fitted at RR');
  await fitNew(t, 'battery', { serial: 'EXIDE 9911', cost: '9500', reg: 'RJ14 PB 8117', pos: 'Main' });
  first = await firstPieces(t, 2);
  assert(/^Battery Main · EXIDE 9911/.test(first[0] || '') && /^Tyre RR · AUD TYRE 7781/.test(first[1] || ''), 'after the battery the first pieces are ' + JSON.stringify(first));
  await t.reload();
  await t.waitFor(K.SIGNED_IN('u-sup'), 20000, 'signed in after the reload');
  await piecesTab(t);
  first = await firstPieces(t, 2);
  assert(/^Battery Main · EXIDE 9911/.test(first[0] || '') && /^Tyre RR · AUD TYRE 7781/.test(first[1] || ''), 'after a reload the first pieces are ' + JSON.stringify(first));
  for (const serial of ['AUD TYRE 7781', 'EXIDE 9911']) {
    const c = await K.srvWait(serial + ' on the server', () => K.srvRows('components').filter((x) => x.serial === serial)[0]);
    const line = (c.history || [])[0] || {};
    assert(c.installedOdo === 362063 && line.odo === 362063, serial + ' was fitted at ' + c.installedOdo + ' (its line: ' + line.odo + '), not at the bus\'s 3,62,063 km');
  }
});

check('the old app, signed in on another device, shows that tyre on its bus\'s page as 0% worn', async () => {
  const v = await device('v1');
  await v.goto('/index.html');
  const ready = '(!!document.querySelector("[data-role]") || (typeof S !== "undefined" && S && S.user))';
  await v.waitFor(ready, 60000, 'the old app');
  // It takes the page over with its own worker once and reloads: wait for that, then for the page to settle.
  await v.eval('Promise.race([navigator.serviceWorker ? navigator.serviceWorker.ready.then(function(){ return true; }) : Promise.resolve(true), new Promise(function(r){ setTimeout(function(){ r(false); }, 8000); })])').catch(() => {});
  await sleep(2500);
  await v.waitFor('document.readyState === "complete" && ' + ready, 60000, 'the old app, settled');
  let last = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await v.waitFor('!!document.querySelector(\'[data-role="supervisor"]\')', 30000, 'the old app\'s supervisor tile');
      await v.press('[data-role="supervisor"]', 'the supervisor tile');
      await v.waitFor('!!document.querySelector(\'[data-login="u-sup"]\')', 15000, 'the supervisor in the old app\'s list');
      await v.press('[data-login="u-sup"]', 'the supervisor');
      for (const ch of String(K.pinOf('u-sup'))) {
        await v.waitFor('!!document.querySelector(\'[data-k="' + ch + '"]\')', 6000, 'the old app\'s PIN pad');
        await v.press('[data-k="' + ch + '"]', 'a key of the PIN pad');
        await sleep(90);
      }
      last = null; break;
    } catch (e) { last = e; await sleep(1500); }            // the page reloaded under the presses: again
  }
  if (last) throw last;
  await v.waitFor('typeof S !== "undefined" && S && S.user && S.user.id === "u-sup"', 40000, 'the supervisor signed in to the old app');
  await v.waitFor('(S.cache.components || []).some(function(c){ return c.serial === "AUD TYRE 7781"; })', 120000, 'the new tyre in the old app');
  await v.eval('navTab("buses")'); await sleep(600);
  await v.eval('push({ name: "buses", id: "b-t-01" })'); await sleep(1800);
  const text = await v.eval('(document.body.innerText || "").replace(/[ \\t]+/g, " ")');
  const m = /Tyre RR[^\n]*?(\d+)% worn[^\n]*/.exec(text) || /Tyre RR[\s\S]{0,120}?(\d+)% worn/.exec(text);
  assert(m, 'the old app\'s page for RJ14 PB 8117 does not show the tyre at RR with its wear: ' + JSON.stringify(text.slice(0, 600)));
  assert(m[1] === '0', 'the old app shows the tyre fitted today at RR as ' + m[1] + '% worn: ' + JSON.stringify(m[0].slice(0, 120)));
});

K.run({ independent: true });
