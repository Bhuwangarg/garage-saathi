/* The day this service worker reaches a device that runs the one before it, the day it is taken back, and the day it
 * comes again, in a real Chrome against the two builds' own servers.
 *
 * Run: node test_next_sw_upgrade_browser.js            (exits non-zero on any failure)
 * Env: NEXTSWUP_PORT  port for the server (scripts/run-tests.py gives it one of its own)
 *      NEXTSWUP_OLD   a tree of the build before; without it, git's own copy, and where git has none every check is
 *                     reported NOT MEASURED
 *      NEXTSWUP_ROOT  another tree in the place of this one: how a break is shown to go red
 *
 * THE SEAM. next/sw.js of the build before (fc2a0e4, live until this one) asks the network first for every file and
 * keeps its copies in one cache; this one keeps whole builds, one cache each, and opens from them. Every device goes from
 * the one to the other in a single open, with nobody there to press reload, and if this build is taken back it goes the
 * other way the same way. The two workers do not know each other: each deletes the other's caches as it takes over, and
 * while one of them installs, the other one answers the page.
 *
 * WHAT MUST HOLD after each of the steps (first deploy, the next deploy, taken back, put forward again), at "/" and at
 * /next/:
 *   - the very next open runs what the server has now, every script and every stylesheet of the page and the page itself:
 *     nothing of the build before beside it. Each file says which build it is, a script in self.__b, a stylesheet in a
 *     custom property;
 *   - that build's own worker takes the page over, and with no signal after that the app opens whole, from that same build
 *     and no other;
 *   - no error on any page but the ones no signal makes;
 *   - a phone whose database a later build has moved on (a store more, a higher number) still opens it with this one, once
 *     that later build is taken back.
 *
 * RED, each with one line of next/sw.js taken out (22 Dec): without FRESH -- the build before names one shell file fewer --
 * the open after it is taken back still runs the build put away; without skipWaiting() in the install, an open with no
 * signal is the build before's page with the new build's 66 files at "/", which its worker never writes a page down for,
 * and at /next/ the new page without the file it adds; with an install that keeps nothing, no signal opens nothing, or
 * the wrong build once taken back.
 *
 * The kit is next_sw_kit.js. No PIN is typed or written: nobody signs in. */
'use strict';
const { launch } = require('./next_cdp.js');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BEFORE = 'fc2a0e4';
const NEW = path.resolve(process.env.NEXTSWUP_ROOT || __dirname);
let OLD = process.env.NEXTSWUP_OLD || '';
if (!OLD) {
  OLD = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sw-before-'));
  process.on('exit', () => fs.rmSync(OLD, { recursive: true, force: true }));
  try {
    const tar = execFileSync('git', ['archive', BEFORE], { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
    execFileSync('tar', ['-x', '-C', OLD], { input: tar });
  } catch (e) {
    console.log('NOT MEASURED  every check: the build before (' + BEFORE + ') could not be exported here: set NEXTSWUP_OLD to a tree of it');
    process.exit(0);
  }
}

const K = require('./next_sw_kit.js')(Number(process.env.NEXTSWUP_PORT || 8799));
const { check } = K;

/* A build: a tree's app with its name written into every script and stylesheet, and the page. Not into sw.js: a deploy
 * that does not change the worker does not bring one. */
function build(tree, name) {
  const app = K.copyApp(tree, name);
  const walk = (d, here) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
    const p = path.join(d, e.name), rel = path.relative(app, p);
    if (e.isDirectory()) { if (!here) walk(p); }
    else if (/\.js$/.test(p) && e.name !== 'sw.js') fs.appendFileSync(p, '\n;(self.__b = self.__b || {})[' + JSON.stringify(rel) + '] = ' + JSON.stringify(name) + ';\n');
    else if (/\.css$/.test(p)) fs.appendFileSync(p, '\n:root { --b-' + rel.replace(/[^a-z0-9]/gi, '-') + ': ' + name + '; }\n');
  });
  walk(path.join(app, 'next')); walk(path.join(app, 'v2')); walk(app, true);      // and the root's own files (/duty.js)
  const page = path.join(app, 'next', 'index.html'), html = fs.readFileSync(page, 'utf8');
  if (html.split('<head>').length !== 2) throw new Error('index.html is not as this check expects');
  fs.writeFileSync(page, html.replace('<head>', '<head>\n<meta name="x-build" content="' + name + '">'));
  return { tree, app, name, sha: K.sha(name === 'before' ? '01d' : name === 'first' ? 'a1' : 'b2') };
}

/* Which build the page is, and what of it is another build's or did not run. */
const read = () => {
  const m = document.querySelector('meta[name="x-build"]'), me = m && m.content, b = self.__b || {}, odd = [];
  const root = getComputedStyle(document.documentElement);
  const rel = (u) => new URL(u, location.href).pathname.slice(1);
  Array.from(document.querySelectorAll('script[src]')).forEach((s) => { const f = rel(s.src); if (b[f] !== me) odd.push(f + ': ' + (b[f] || 'did not run')); });
  Array.from(document.querySelectorAll('link[rel="stylesheet"]')).forEach((l) => {
    const f = rel(l.href), v = root.getPropertyValue('--b-' + f.replace(/[^a-z0-9]/gi, '-')).trim();
    if (v !== me) odd.push(f + ': ' + (v || 'not there'));
  });
  return { is: me, odd, scripts: document.querySelectorAll('script[src]').length };
};
const whole = (o, b) => o.is === b.name && o.drawn && o.app && o.scripts > 40 && o.odd.length === 0;
const show = (o) => JSON.stringify({ is: o.is, drawn: o.drawn, app: o.app, odd: (o.odd || []).slice(0, 5), n: (o.odd || []).length, errors: o.log.errors.slice(0, 4) });

let up = null;                                 // the build the server runs now, and the address of the app there
async function serve(b, at) {
  await K.stop();
  await K.start(b.tree, b.app, b.sha, Object.assign({ AS_EDGE: '1' }, at === '/' ? { NEXT_AT_ROOT: '1' } : {}));
  up = b;
}

(async () => {
  let browser = null;
  try {
    browser = await launch();
  } catch (e) {
    console.log('NOT MEASURED: no Chrome could be started (' + ((e && e.message) || e) + '); nothing below was checked');
    process.exit(0);
  }
  try {
    const before = build(OLD, 'before'), first = build(NEW, 'first'), second = build(NEW, 'second');
    for (const at of ['/', '/next/']) {
      await serve(before, at);
      const phone = await K.device(browser);
      const p0 = await K.open(phone, at, read);
      await K.inCharge(p0.page);
      const p1 = await K.open(phone, at, read);
      check(at + '  the build before runs on the device, its worker in charge', whole(p0, before) && whole(p1, before), show(p1));

      // the third of each: the deploy brings another worker, which takes the page over once it has kept that build
      const steps = [[first, 'the first deploy of this worker', true], [second, 'the deploy after it', false], [before, 'taken back to the build before', true], [second, 'put forward again', true]];
      for (const [b, what, other] of steps) {
        await serve(b, at);
        const o = await K.open(phone, at, read);
        check(at + '  ' + what + ': the very next open runs it, every file of it', whole(o, b), show(o));
        check(at + '  ' + what + ': ...with no error on the page', o.log.errors.length === 0, o.log.errors.slice(0, 6).join('\n        '));
        // the signal goes once that build's own worker has taken over (before that, no signal opens the build before it)
        if (other) {
          const took = await o.page.waitForFunction(() => self.__nextSwTakeovers > 0, null, { timeout: 60000 }).then(() => true, () => false);
          check(at + '  ' + what + ': ...and its own worker takes the page over', took, 'no other worker took charge of the page in 60 s');
        }
        await K.stop();
        const off = await K.open(phone, at + '?nosignal', read);
        check(at + '  ' + what + ': with no signal after that open the app opens, every file of that build', whole(off, b), show(off));
        await serve(b, at);
        const next = await K.open(phone, at, read);
        check(at + '  ' + what + ': and the open after runs it too', whole(next, b), show(next));
      }
      /* A build after this one moves the phone's database on and is taken back. A browser never opens a database at a lower
       * number than it has: without openNamed()'s second try (v2/db.js) this build has no copy at all on that phone. */
      const later = await K.open(phone, at, read);
      const was = await later.page.evaluate(async () => {
        const name = DB.name(), all = await DB.all('meta');            // opened by this build: every store is there
        const now = (await indexedDB.databases()).find((d) => d.name === name).version;
        await new Promise((res, rej) => {
          const q = indexedDB.open(name, now + 1);
          q.onupgradeneeded = () => q.result.createObjectStore('later', { keyPath: 'id' });
          q.onsuccess = () => { q.result.close(); res(); };
          q.onerror = () => rej(q.error);
        });
        return { now, rows: all.length };
      }).catch((e) => ({ error: String(e) }));
      const after = await K.open(phone, at, read);
      const got = await after.page.evaluate(async () => {
        await DB.put('usage', { id: 'back-1', n: 1 });
        const db = await new Promise((res, rej) => { const q = indexedDB.open(DB.name()); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
        const is = db.version; db.close();
        return { is, rows: (await DB.all('meta')).length, kept: !!(await DB.get('usage', 'back-1')) };
      }).catch((e) => ({ error: String(e) }));
      check(at + '  a phone whose database a later build moved on: this build opens it, reads it and writes to it',
        was.now > 0 && got.is === was.now + 1 && got.kept === true && got.rows === was.rows, JSON.stringify({ was, got }));
      await phone.close();
    }
  } catch (e) {
    K.bad('the run', (e && e.stack) || e);
  } finally {
    await browser.close().catch(() => {});
    await K.stop().catch(() => {});
    try { fs.rmSync(K.DATA, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
  console.log(K.fails ? '\n' + K.fails + ' FAILED (' + NEW + ')' : '\nall ok');
  process.exit(K.fails ? 1 : 0);
})();
