/* Garage Saathi v2 -- round 7's branch, the audit's point 13 of 30 Nov 2026: the test kit's 12-megapixel pictures are
 * made in a tab of their own, not on the app's page (v2_browser_kit.js bigPhoto, pictureSide).
 *
 * What happened: test_v2_phone_photos_browser.js failed now and then, under load, with "Inspected target navigated or
 * closed" before its close, the page gone somewhere between sign-in and the fourth photo. A v2 page that cannot answer
 * its worker's "which build?" within 1.5 s at the worker's first-ever activation on a device is reloaded (v2/sw.js
 * moveWindows, ASK_MS); each run is a fresh device, so its first activation is a first-ever one; and the kit made each
 * picture on the app's own page -- a 4000 x 3000 canvas, 48 million values and a JPEG, seconds of its main thread,
 * right after sign-in. Measured: the audit folder's evidence/round7/returned/p13/ (a page held 2.5 s as its worker
 * first activates is reloaded, 3 of 3; a page left free is not, 3 of 3).
 *
 * Held here, in a real Chrome:
 *   1. the new app's page, its worker on its way, while pictures are made: none is drawn on that page (its canvases'
 *      toDataURL counted: 0), its main thread is never held for a second (a timer of its own, every 50 ms, read for its
 *      longest gap; inside the 1.5 s its worker waits), and it is the same page before and after (its load id). The
 *      count is what tells the two kits apart on any machine: one picture holds a page under half a second on this Mac
 *      when nothing else runs, seconds only under load. The browser's long-task record cannot be used: it does not see
 *      work started from the debugging protocol, and read 0 with the pictures drawn on the page itself.
 *   2. the pictures are what the photo checks need: four JPEGs of over 4 MB, 4000 x 3000;
 *   3. broken once: this file run with a copy of the kit that makes the pictures on the app's page again: check 1 red.
 * Run: node test_v2_kit_picture_browser.js     Exits non-zero on any failure. A browser: through tools/heavy.sh.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const KIT_FILE = process.env.V2PIC_KIT || './v2_browser_kit.js';
const kit = require(KIT_FILE.startsWith('.') ? KIT_FILE : path.resolve(KIT_FILE));
const K = kit({ prefix: 'V2PIC', tag: 'pic', root: __dirname, pinUsers: [], fixture: '' });
const { check, device, assert } = K;
const ONE = !!process.env.V2PIC_KIT;            // the run of the break: check 1 only

let pics = [];
check('1. pictures made while the new app\'s page waits on its worker: none drawn on that page, its main thread never held a second, and the same page after', async () => {
  const t = await device('app');
  await t.goto('/');
  await t.waitFor('!!document.querySelector(\'[data-act="role"]\')', 60000, 'the new app\'s sign-in screen');
  pics.push(await K.bigPhoto(t));                    // the first, unmeasured: it opens the kit's picture tab
  await t.send('Page.bringToFront');                  // a tab behind others has its timers slowed, which would read as held
  const load0 = await t.eval('window.__dw.load');
  await t.eval('window.__beat = [Date.now()]; window.__beatT = setInterval(function () { window.__beat.push(Date.now()); }, 50);'
    + ' window.__drawn = 0; var dataUrl = HTMLCanvasElement.prototype.toDataURL;'
    + ' HTMLCanvasElement.prototype.toDataURL = function () { window.__drawn++; return dataUrl.apply(this, arguments); }; true');
  for (let i = 0; i < 3; i++) pics.push(await K.bigPhoto(t));
  const gap = await t.eval('(function () { clearInterval(window.__beatT); var b = window.__beat, end = Date.now(), g = 0;'
    + ' for (var i = 1; i < b.length; i++) g = Math.max(g, b[i] - b[i - 1]); return { gap: Math.max(g, end - b[b.length - 1]), beats: b.length }; })()');
  const load1 = await t.eval('window.__dw.load'), drawn = await t.eval('window.__drawn');
  console.log('        the app\'s page while three pictures were made: ' + drawn + ' drawn on it; its timer ran ' + gap.beats + ' times, its longest gap ' + gap.gap + ' ms');
  assert(drawn === 0, drawn + ' of the pictures were drawn on the app\'s page (its main thread is the one its worker asks)');
  assert(gap.gap < 1000, 'the app\'s page was held ' + gap.gap + ' ms at a time while the pictures were made (its worker waits 1.5 s)');
  assert(load1 === load0, 'the app\'s page was loaded again while the pictures were made');
});

if (!ONE) {
  check('2. the pictures are what the photo checks need: four JPEGs of over 4 MB, 4000 x 3000', async () => {
    assert(pics.length === 4, 'check 1 made ' + pics.length + ' pictures');
    for (const p of pics) {
      const buf = fs.readFileSync(p.file), sz = K.jpegSize(buf);
      assert(buf.length > 4 * 1024 * 1024 && sz && sz.w === 4000 && sz.h === 3000, 'a picture is ' + buf.length + ' bytes, ' + JSON.stringify(sz));
    }
  });

  check('3. broken once: the pictures made on the app\'s page again -- check 1 goes red', async () => {
    const src = fs.readFileSync(path.join(__dirname, 'v2_browser_kit.js'), 'utf8');
    const from = '    const pt = await pictureSide();\n';
    assert(src.split(from).length === 2, 'the picture tab is not where this break expects it in v2_browser_kit.js');
    const a = src.indexOf(from), b = src.indexOf('\n  }\n', a);
    const body = src.slice(a, b);
    assert(/pt\.eval\(/.test(body), 'the picture maker no longer uses its own tab where this break expects it');
    const copy = path.join(__dirname, '.v2_kit_old_pictures_' + process.pid + '.js');
    fs.writeFileSync(copy, src.slice(0, a) + body.replace(from, '    const pt = t;\n') + src.slice(b));
    let r;
    try {
      r = spawnSync(process.execPath, [__filename], { cwd: __dirname, encoding: 'utf8', timeout: 180000,
        env: Object.assign({}, process.env, { V2PIC_KIT: copy, V2PIC_PORT: '' }) });
    } finally { fs.rmSync(copy, { force: true }); }
    const out = (r.stdout || '') + (r.stderr || '');
    assert(r.status !== 0 && /drawn on the app's page|the app's page was held|loaded again|navigated or closed/.test(out),
      'with the pictures on the app\'s page check 1 did not go red for its own reason (exit ' + r.status + '): '
      + out.split('\n').filter((l) => /FAIL|held|again|navigated|long task/.test(l)).slice(0, 4).join(' | '));
  });
}

K.run();
