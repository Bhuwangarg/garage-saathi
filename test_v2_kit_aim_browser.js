/* Garage Saathi v2 -- round 7's branch, the audit's point 12 of 30 Nov 2026: the kit's press aims where the element is
 * when it presses, not where it was when the press began (v2_browser_kit.js, t.aimed and t.pressEl).
 *
 * What happened: the whole suite on 849f9dc failed one run in three in test_v2_phone_photos_browser.js, "the close was
 * never said". The hours sheet slides 48 px up over 250 ms as it opens (ui/components.css, .ov-sheet .ov-panel); its
 * Close was aimed at as the sheet appeared and, under the suite's load, pressed up to 400 ms later: the press landed
 * below the button, on the sheet's own body or the dimmed page, and closed nothing. The button was drawn once and
 * never replaced. The old cover check asked what was under the element's middle as it then was, not under the point the
 * press would use, so it could not see that the button had moved. Measured: the audit folder's
 * evidence/round7/returned/aim/ (the same check, 260 ms put between the aim and the press: red with the old aim, green
 * with this one).
 *
 * Held here, in a real Chrome, on a page of its own (the kit's server's "not found" page, written over; no app):
 *   1. a button that moves 120 px just after it is first read -- the slide ending between the aim and the press, at
 *      any speed of machine: one press, the button is clicked once, and nothing else is;
 *   2. a sheet of the app's own shape (a panel sliding 48 px up over 250 ms, ease-out, a 32 px button): pressed as soon
 *      as it is there, it is clicked once;
 *   3. a button that never stops moving: the press still happens (where it was last read; the settle gives up after
 *      1.5 s), so a press can never hang;
 *   5. a sheet that has not begun to slide, because the machine has drawn no frame yet: the press waits for a frame.
 *      Two CI runs on 22 Dec were red for it in test_v2_phone_photos_2_browser.js, "the close was never said": two
 *      reads 150 ms apart agreed, no frame lay between them, and the sheet slid 48 px before the press came;
 *   4. broken once: this file run again with a copy of the kit that has the old aim (the point read when the press
 *      began, the cover check at the element's middle as it then was): check 1 goes red.
 * Run: node test_v2_kit_aim_browser.js     Exits non-zero on any failure. A browser: through tools/heavy.sh.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const KIT_FILE = process.env.V2AIM_KIT || './v2_browser_kit.js';
const kit = require(KIT_FILE.startsWith('.') ? KIT_FILE : path.resolve(KIT_FILE));
const K = kit({ prefix: 'V2AIM', tag: 'aim', root: __dirname, pinUsers: [], fixture: '' });
const { check, device, sleep, assert } = K;
const ONE = !!process.env.V2AIM_KIT;            // the run of the break: check 1 only

let T = null;
async function page(html, setup) {
  if (!T) T = await device('aim');
  await T.goto('/aim-check-not-found');
  await T.eval('(function(){ document.open(); document.write(' + JSON.stringify('<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font:16px sans-serif">' + html + '</body></html>') + '); document.close();'
    + ' window.__hits = 0; window.__else = 0; var b = document.getElementById("b");'
    + ' document.addEventListener("click", function (e) { if (e.target === b) window.__hits++; else window.__else++; }, true);'
    + (setup || '') + ' return true; })()');
  return T;
}
const clicks = async (t) => t.eval('({ hits: window.__hits, other: window.__else })');

check('1. a button that moves 120 px just after it is first read is pressed where it is: clicked once, nothing else', async () => {
  const t = await page('<button id="b" style="position:fixed;left:200px;top:300px;width:120px;height:32px">Close</button>',
    ' var real = b.getBoundingClientRect.bind(b), moved = false;'
    + ' b.getBoundingClientRect = function () { var r = real(); if (!moved) { moved = true; setTimeout(function () { b.style.top = "180px"; }, 0); } return r; };');
  await t.press('#b', 'the button that moves after it is read');
  await sleep(300);
  const c = await clicks(t);
  assert(c.hits === 1 && c.other === 0, 'the press missed the button that had moved: ' + c.hits + ' on it, ' + c.other + ' elsewhere');
});

if (!ONE) {
  check('2. a sheet of the app\'s own shape (48 px up over 250 ms, ease-out, a 32 px button), pressed as soon as it is there: clicked once', async () => {
    const t = await page('<div id="panel" style="position:fixed;left:0;right:0;bottom:0;height:220px;background:#eee;transform:translateY(48px);transition:transform 250ms ease-out">'
      + '<p style="margin:16px">Labour hours worked</p><button id="b" style="margin:16px;width:160px;height:32px">Close this card</button></div>',
      ' var p = document.getElementById("panel"); void p.offsetHeight; p.style.transform = "none";');
    await t.press('#b', 'the sliding sheet\'s button');
    await sleep(300);
    const c = await clicks(t);
    assert(c.hits === 1 && c.other === 0, 'the sliding sheet\'s button was not clicked once: ' + c.hits + ' on it, ' + c.other + ' elsewhere');
  });

  check('3. a button that never stops moving is still pressed, within 4 s: a press never hangs', async () => {
    const t = await page('<style>@keyframes roam { from { transform: translateX(0) } to { transform: translateX(300px) } }</style>'
      + '<button id="b" style="position:fixed;left:100px;top:300px;width:120px;height:32px;animation:roam 700ms linear infinite alternate">Roaming</button>');
    const t0 = Date.now();
    await t.press('#b', 'the roaming button');
    const ms = Date.now() - t0;
    assert(ms < 4000, 'the press on a button that never stops took ' + ms + ' ms');
    await sleep(200);
    const c = await clicks(t);
    assert(c.hits + c.other === 1, 'the press on a roaming button did not happen once: ' + JSON.stringify(c));
  });

  check('5. a sheet that has not begun to slide, because no frame has been drawn yet, is pressed where it comes to rest: clicked once', async () => {
    const t = await page('<button id="b" style="position:fixed;left:200px;top:348px;width:160px;height:32px">Close this card</button>',
      // Frames come 400 ms late, and the button is up where it belongs from the first of them; a pointer that gets there
      // before it sees it go too.
      ' var up = function () { b.style.top = "300px"; }; var late = function (f) { return setTimeout(function () { up(); f(performance.now()); }, 400); };'
      + ' window.requestAnimationFrame = late; document.addEventListener("mousemove", up, true);');
    await t.press('#b', 'the button of a sheet that waits for its first frame');
    await sleep(300);
    const c = await clicks(t);
    assert(c.hits === 1 && c.other === 0, 'the press came before the first frame and missed: ' + c.hits + ' on it, ' + c.other + ' elsewhere');
  });

  check('4. broken once: the old aim (the point read when the press began, the cover check at the element\'s middle as it then was) -- check 1 goes red', async () => {
    const src = fs.readFileSync(path.join(__dirname, 'v2_browser_kit.js'), 'utf8');
    const from = src.slice(src.indexOf('    t.pressEl = async (expr, what, opts) => {'), src.indexOf('    t.press = (sel, what, opts) =>'));
    assert(from.length > 100 && src.split(from).length === 2, 'the press is not where this break expects it in v2_browser_kit.js');
    const OLD = "    t.pressEl = async (expr, what, opts) => {\n"
      + "      await t.send('Page.bringToFront');\n"
      + "      let p = await t.at(expr, what);\n"
      + "      if (!opts || opts.wait !== false) {\n"
      + "        let over = await t.covered(expr), waited = 0;\n"
      + "        while (over && over !== 'absent' && waited < 12000) { await sleep(250); waited += 250; p = await t.at(expr, what); over = await t.covered(expr); }\n"
      + "      }\n"
      + "      await t.pressAt(p);\n"
      + "    };\n";
    const copy = path.join(__dirname, '.v2_kit_old_aim_' + process.pid + '.js');
    fs.writeFileSync(copy, src.replace(from, OLD));
    let r;
    try {
      r = spawnSync(process.execPath, [__filename], { cwd: __dirname, encoding: 'utf8', timeout: 120000,
        env: Object.assign({}, process.env, { V2AIM_KIT: copy, V2AIM_PORT: '' }) });
    } finally { fs.rmSync(copy, { force: true }); }
    const out = (r.stdout || '') + (r.stderr || '');
    assert(r.status !== 0 && /the press missed the button that had moved/.test(out),
      'with the old aim check 1 did not go red for its own reason (exit ' + r.status + '): ' + out.split('\n').filter((l) => /FAIL|missed|Error/.test(l)).slice(0, 4).join(' | '));
  });
}

K.run();
