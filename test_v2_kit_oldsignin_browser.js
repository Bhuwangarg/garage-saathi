/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov, point 8's shape: the kit's sign-in to the old app starts
 * again when the old app's PIN pad goes away while it is typed in.
 *
 * Eight copies of test_v2_fit_browser.js at once failed 4 of 16 at "a key of the old app's PIN pad": the page's report
 * showed the old app back on its role list. The old app draws its sign-in screen again from the start (app.js
 * renderLogin: the last step of its boot, and after its roster when its people changed), and on a busy Mac that can
 * land while the pad is being typed in -- which of the two it was there, the report did not say. Here it is made to
 * land then, once, on purpose: a watcher in the old app's page
 * calls the old app's own renderLogin() the moment the first digit is in (its own `_pin`). In a REAL Chrome against
 * the REAL server, the old app at /index.html:
 *   1. the kit's oldSignIn still signs the supervisor in, and its record of presses made again names the pad that went;
 *   2. the same with the names, drawn over by the roles between being seen and pressed.
 * RED ON 6a2800b (the kit before this): from an export of 6a2800b with this file copied in, `node
 * test_v2_kit_oldsignin_browser.js` fails at "a key of the old app's PIN pad". Knobs: V2OSI_PORT, V2OSI_ROOT, CHROME_BIN,
 * PYTHON. No PIN is printed: the logins get random PINs when the server starts. Run it through
 * ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2OSI', tag: 'osi', root: __dirname, pinUsers: ['u-sup'], fixture: '' });
const { check, device, assert } = K;

// Once in the tab (sessionStorage), after the first digit: the old app's own sign-in screen drawn again from the start,
// as a late roster does it. Put on every page of the tab (the old app can load again while it settles).
const RESET_ONCE = '(function(){ var iv = setInterval(function () { try { if (sessionStorage.getItem("osiReset")) { clearInterval(iv); return; }'
  + ' if (typeof _pin === "string" && _pin.length >= 1 && document.querySelector(\'[data-k="1"]\')) {'
  + ' clearInterval(iv); sessionStorage.setItem("osiReset", String(Date.now())); renderLogin(); } } catch (e) {} }, 15); })();';

check('1. the old app\'s PIN pad drawn again from the start after the first digit: the kit\'s sign-in starts again and signs in, and says so', async () => {
  const t = await device('old');
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: RESET_ONCE });
  await t.goto('/index.html');
  await t.waitFor('typeof renderLogin === "function" && !!document.querySelector("[data-role]")', 60000, 'the old app\'s sign-in screen');
  const before = K.RETRIES.length;
  await K.oldSignIn(t, 'supervisor', 'u-sup', { goto: false });
  assert(await t.eval('!!sessionStorage.getItem("osiReset")'), 'the pad was never drawn again, so this check proves nothing');
  const said = K.RETRIES.slice(before).filter((x) => /PIN pad went while it was typed in/.test(x));
  assert(said.length === 1, 'the sign-in did not say the pad went once: ' + JSON.stringify(K.RETRIES.slice(before)));
});

/* And the names, between the kit seeing them and pressing one: as the first look finds the supervisor's row, the old app
 * draws the roles again. A run on GitHub on 25 Dec 2026 ended there: "waited 8000 ms for something on screen to press:
 * u-sup on the old app's name list", with "Who are you?" on the screen. */
const NAMES_ONCE = '(function(){ var find = Document.prototype.querySelector; Document.prototype.querySelector = function (s) {'
  + ' var e = find.call(this, s); try { if (e && s === \'[data-login="u-sup"]\' && !sessionStorage.getItem("osiNames")) {'
  + ' sessionStorage.setItem("osiNames", "1"); setTimeout(function () { renderLogin(); }, 0); } } catch (x) {} return e; }; })();';

check('2. the old app\'s names drawn over by its roles as one is about to be pressed: the kit\'s sign-in starts again and signs in, and says so', async () => {
  const t = await device('names');
  await t.send('Page.addScriptToEvaluateOnNewDocument', { source: NAMES_ONCE });
  await t.goto('/index.html');
  await t.waitFor('typeof renderLogin === "function" && !!document.querySelector("[data-role]")', 60000, 'the old app\'s sign-in screen');
  const before = K.RETRIES.length;
  await K.oldSignIn(t, 'supervisor', 'u-sup', { goto: false });
  assert(await t.eval('!!sessionStorage.getItem("osiNames")'), 'the names were never drawn over, so this check proves nothing');
  const said = K.RETRIES.slice(before).filter((x) => /name list went before it was pressed/.test(x));
  assert(said.length === 1, 'the sign-in did not say the names went once: ' + JSON.stringify(K.RETRIES.slice(before)));
});

K.run();
