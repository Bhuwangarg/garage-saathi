/* Saathi Next's service worker (next/sw.js) in a real Chrome against the real server: a warm open, the very next open
 * after a deploy (one that changes a file, and one that adds a file to the shell), and an open with no signal. The
 * rules one by one, each broken alone and watched go red, are test_next_sw.js; this file is the paths a person meets.
 *
 * Run: node test_next_sw_browser.js            (exits non-zero on any failure)
 * Env: NEXTSW_PORT  port for the server (default 8797; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTSW_ROOT  the tree under test, by default this one: its sync_server.py serves a copy of its next/, v2/ and
 *                   icons/, so a deploy can change a file without touching the tree
 *
 * The server and the device are next_sw_kit.js's. A deploy here changes one file: next/kit.js says which build it is
 * (window.__nextSwBuild). The device keeps everything it has (one browser context: its worker and its caches).
 *
 * RED BEFORE THE CHANGE (17 Dec speed audit, #5a): NEXTSW_ROOT=<a tree of the commit before> node test_next_sw_browser.js
 * Its worker asked the network first for every file, through the browser's own cache, and the server's words for
 * that cache are max-age=0, stale-while-revalidate. Measured there (Chrome 158, 18-19 Dec): check 1 red, the warm open
 * asked the server for files of the shell 76 times in one run and 120 in another -- each file once or twice, the
 * worker's request and Chrome's own behind the page, past the worker, as the timing fell; check 2 red, the very next
 * open after a deploy ran the build before it (the browser's cache answered with the stale copy and fetched the new
 * one behind it, for the open after); check 3's "one build" red (its one cache is named for no build) and check 4 red;
 * check 5 red, the very next open after a deploy that adds a shell file ran the build before, the same way (and its
 * "keeps the build whole" red, there being no build kept). The open with no signal, no error on any page, and in
 * check 5 the deploy's own worker taking charge and the app opening with no signal with the new file, hold there too:
 * GUARDS, what the fast open must not give up. Each check was also watched go red with its own rule broken in
 * next/sw.js alone; the commits that added and changed this file name the breaks.
 * Against the first version of this change, which kept such a deploy with the list it had, check 5's "keeps the build
 * whole" was red (19 Dec: no build on the device held the new file) while its open with no signal still ran the new
 * file -- no cache of the worker held it, so the browser's own copy, left by the open before, is what answered. So
 * that part reads Cache Storage itself.
 * Checks 6, 7 and 8 against the worker before they were written (22 Dec): 6 red in every line -- the page changed on the
 * disk, the open never ended (30 s and no load), every open after it downloaded the shell again, and none opened with no
 * signal; 7 red, both opens ran the build before the deploy; 8 red, neither open of "/" ended while "/" did not answer.
 *
 * No PIN is typed or written: nobody signs in. If no Chrome can be started the checks are reported NOT MEASURED and
 * the suite exits 0 saying so, the stance test_v2_signin_browser.js takes. A server that will not start is a FAILURE. */
'use strict';
const { launch } = require('./next_cdp.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTSW_ROOT || __dirname);
const K = require('./next_sw_kit.js')(Number(process.env.NEXTSW_PORT || 8797));
const { ORIGIN, DATA, order, inCharge, check } = K;
const served = K.asked, stopServer = K.stop, device = K.device;
const A = K.sha('aa');
const B = K.sha('bb');
const C = K.sha('cc');

/* What a page of this app asks for: SHELL and ALSO, read out of the worker under test as test_next_frame.js reads them. */
const SRC = fs.readFileSync(path.join(ROOT, 'next', 'sw.js'), 'utf8');
const quoted = (m) => (m ? (m[1].match(/'([^']+)'/g) || []).map((q) => q.slice(1, -1)) : []);
const KEPT = new Set(quoted(/const SHELL = \[([\s\S]*?)\];/.exec(SRC)).concat(quoted(/const ALSO = \[([\s\S]*?)\];/.exec(SRC)))
  .map((u) => new URL(u, ORIGIN + '/next/sw.js').pathname));
const isShellFile = (p) => p.indexOf('?') < 0 && KEPT.has(p);

const APP = K.copyApp(ROOT, 'app');
const startServer = (build, extra) => K.start(ROOT, APP, build, extra);
const KIT = fs.readFileSync(path.join(ROOT, 'next', 'kit.js'), 'utf8');
/* The deploy's changed file: kit.js, saying which build it is. */
const ship = (name) => fs.writeFileSync(path.join(APP, 'next', 'kit.js'), KIT + '\n;self.__nextSwBuild = ' + JSON.stringify(name) + ';\n');
/* A deploy that adds a file to the shell, as a slice does: the file, its <script> in index.html, and its entry in
 * sw.js's SHELL (test_next_frame.js holds the two lists equal), so the deploy brings a worker of its own. */
const ADDED = 'sheets/swcheck.js';
function addShellFile(name) {
  const at = (f) => path.join(APP, 'next', f);
  fs.writeFileSync(at(ADDED), 'self.__nextSwAdded = ' + JSON.stringify(name) + ';\n');
  const html = fs.readFileSync(at('index.html'), 'utf8');
  const sw = fs.readFileSync(at('sw.js'), 'utf8');
  const tag = '<script src="desk.js"></script>';
  const entry = "  'desk.js',\n";
  if (html.split(tag).length !== 2 || sw.split(entry).length !== 2) throw new Error('index.html or sw.js is not as this check expects');
  fs.writeFileSync(at('index.html'), html.replace(tag, '<script src="' + ADDED + '"></script>\n' + tag));
  fs.writeFileSync(at('sw.js'), sw.replace(entry, "  '" + ADDED + "',\n" + entry));
}

/* One open of the app: which build kit.js says it is, and the file a deploy added. */
const open = (ctx, at) => K.open(ctx, at, () => ({ build: self.__nextSwBuild || null, added: self.__nextSwAdded || null }));
/* Chrome's copy of a file the worker keeps: `how` 'gone' takes it off the disk, 'changed' writes over some of its middle.
 * One file an entry (the simple cache, <hash>_0), its address written after a head of 24 bytes whose fourth number is the
 * address's length. False when no file there has that address: another Chrome may lay its cache out otherwise. */
function damage(dir, address, how) {
  const all = [];
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => { if (e.isDirectory()) walk(path.join(d, e.name)); else if (/_0$/.test(e.name)) all.push(path.join(d, e.name)); });
  try { walk(path.join(dir, 'Default', 'Service Worker', 'CacheStorage')); } catch (e) { return false; }
  const hit = all.filter((f) => { const b = fs.readFileSync(f); return b.length > 24 && b.subarray(24, 24 + b.readUInt32LE(12)).toString('latin1') === address; });
  hit.forEach((f) => {
    if (how === 'gone') { fs.unlinkSync(f); return; }
    const b = fs.readFileSync(f), at = Math.floor(b.length * 0.4);
    for (let i = at; i < at + 64; i++) b[i] ^= 0x15;
    fs.writeFileSync(f, b);
  });
  return hit.length > 0;
}

const shellIn = (log) => log.filter(isShellFile);
const twice = (log) => shellIn(log).filter((p, i, a) => a.indexOf(p) !== i);

(async () => {
  let browser = null;
  try {
    browser = await launch();
  } catch (e) {
    console.log('NOT MEASURED: no Chrome could be started (' + ((e && e.message) || e) + '); nothing below was checked');
    process.exit(0);
  }
  try {
    ship('A');
    await startServer(A);
    const dev = await device(browser);
    const first = await open(dev, '/next/');
    await inCharge(first.page);
    check('the first open runs build A and its worker takes charge', first.build === 'A' && first.drawn && first.app,
      JSON.stringify({ build: first.build, drawn: first.drawn, app: first.app, errors: first.log.errors }));

    /* 1. A warm open of the build the device keeps. */
    await served();
    const warm = await open(dev, '/next/');
    const warmLog = await served();
    check('1. a warm open of the build the device keeps runs it and downloads no file of the shell',
      warm.build === 'A' && warm.drawn && shellIn(warmLog).length === 0,
      'ran ' + warm.build + ', drawn ' + warm.drawn + '; shell files downloaded: ' + shellIn(warmLog).length + ' ' + JSON.stringify(shellIn(warmLog).slice(0, 6)));
    check('1. ...asking the server one question: which build it is', warmLog.indexOf('/v2/seats.js?build') >= 0,
      'the server was asked: ' + JSON.stringify(warmLog));
    check('1. ...with no error on the page', warm.log.errors.length === 0, warm.log.errors.join('\n        '));

    /* 2. A deploy, and the very next open. */
    ship('B');
    await order('build ' + B);
    const next = await open(dev, '/next/');
    const nextLog = await served();
    check('2. the very next open after a deploy runs the deploy (no second reload)', next.build === 'B' && next.drawn,
      'ran ' + next.build + ', drawn ' + next.drawn + '; errors: ' + next.log.errors.join(' | '));
    check('2. ...downloading each of its files once', shellIn(nextLog).length > 0 && twice(nextLog).length === 0,
      'shell files: ' + shellIn(nextLog).length + '; twice: ' + JSON.stringify(twice(nextLog).slice(0, 6)));
    check('2. ...with no error on the page', next.log.errors.length === 0, next.log.errors.join('\n        '));
    const again = await open(dev, '/next/');
    const againLog = await served();
    check('2. ...and the open after it is warm again', again.build === 'B' && shellIn(againLog).length === 0,
      'ran ' + again.build + '; shell files downloaded: ' + shellIn(againLog).length);

    /* 3. No signal. At an address the browser's own cache has never held (the query): that cache keeps the page as the
       first open loaded it and answers it stale (stale-while-revalidate) with the server gone, so at /next/ an open
       with the worker's kept page broken still drew -- seen. The worker takes /next/?... as the page; only it can
       answer this. */
    await stopServer();
    const off = await open(dev, '/next/?nosignal');
    check('3. with no signal the app opens, from the build it ran last', off.build === 'B' && off.app && off.drawn,
      JSON.stringify({ build: off.build, app: off.app, drawn: off.drawn, errors: off.log.errors }));
    const kept = off.drawn ? await off.page.evaluate(() => caches.keys()) : 'not read: the app did not open';
    check('3. ...and the device keeps that one build of the app', JSON.stringify(kept) === JSON.stringify(['garage-saathi-next-build-' + B.slice(0, 7)]),
      'caches: ' + JSON.stringify(kept));
    await dev.close();

    /* 4. At "/", the day Saathi Next is the app there. */
    ship('A');
    await startServer(A, { NEXT_AT_ROOT: '1' });
    const root = await device(browser);
    const r1 = await open(root, '/');
    await inCharge(r1.page);
    await served();
    const r2 = await open(root, '/');
    const r2Log = await served();
    check('4. NEXT_AT_ROOT=1: a warm open of "/" runs the build kept and downloads no file of the shell',
      r2.build === 'A' && r2.drawn && shellIn(r2Log).length === 0,
      'ran ' + r2.build + ', drawn ' + r2.drawn + '; shell files downloaded: ' + JSON.stringify(shellIn(r2Log).slice(0, 6)) + '; asked: ' + JSON.stringify(r2Log.slice(0, 8)));
    await root.close();

    /* 5. A deploy that adds a file to the shell, as each new sheet does: it brings a worker of its own. The worker in
       charge must run it at the very next open, from the server, past the browser's copies of the build before (they
       are what the network-first worker ran); and it must not keep it with the files IT names (the new file left
       out), or the deploy's worker may find it kept and keep it as it is, and the app opens with no signal without
       the new file. */
    await stopServer();
    ship('A');
    await startServer(A);
    const shelf = await device(browser);
    const s1 = await open(shelf, '/next/');
    await inCharge(s1.page);
    ship('C');
    addShellFile('C');
    await order('build ' + C);
    const s2 = await open(shelf, '/next/');
    check('5. a deploy that adds a shell file: the very next open runs it, the new file with it', s2.build === 'C' && s2.added === 'C' && s2.drawn,
      JSON.stringify({ build: s2.build, added: s2.added, drawn: s2.drawn, errors: s2.log.errors }));
    const tookOver = await s2.page.waitForFunction(() => self.__nextSwTakeovers > 0, null, { timeout: 60000 }).then(() => true, () => false);
    check('5. ...the deploy\'s own worker takes charge', tookOver, 'no other worker took charge of the page in 60 s');
    /* ...having kept the build with the new file in it. Read from Cache Storage, not from an open with no signal alone:
       that open can be answered by the browser's own copy of the file, which the open before left there. */
    const keptIn = await s2.page.evaluate(async (f) => {
      for (const n of await caches.keys()) {
        if (n.indexOf('garage-saathi-next-build-') === 0 && await (await caches.open(n)).match('/next/' + f)) return n;
      }
      return null;
    }, ADDED).catch((e) => 'error: ' + e.message);
    check('5. ...and keeps the build whole, the new file with it', !!keptIn && keptIn.indexOf('error') !== 0,
      'no build kept on the device holds ' + ADDED + ' (' + keptIn + ')');
    await stopServer();
    const s3 = await open(shelf, '/next/?nosignal5');
    check('5. ...and with no signal the app opens with the new file', s3.build === 'C' && s3.added === 'C' && s3.drawn && s3.app,
      JSON.stringify({ build: s3.build, added: s3.added, drawn: s3.drawn, app: s3.app, errors: s3.log.errors }));
    await shelf.close();

    /* 6. An office PC after a power cut: a file the worker keeps is gone from the disk, and its page is changed in the
       middle, which Chrome finds only at the page's last byte. The profile is one on the disk (a private window's Cache
       Storage is in memory), shut and opened again. */
    ship('A');
    await startServer(A);
    const pc = path.join(DATA, 'pc');
    const before = await launch({ dir: pc });
    let there = false;
    try {
      const p1 = await open(await device(before, { profile: true }), '/next/');
      await inCharge(p1.page);
    } finally { await before.close(); }
    there = damage(pc, ORIGIN + '/next/app.js', 'gone') && damage(pc, ORIGIN + '/next/index.html', 'changed');
    if (!there) console.log('NOT MEASURED  6. a kept file damaged on the disk: this Chrome keeps its copies another way than the check reads');
    else {
      const after = await launch({ dir: pc });
      try {
        const desk = await device(after, { profile: true });
        await served();
        const p2 = await open(desk, '/next/');
        const p2Log = shellIn(await served());
        check('6. with a file of the app gone from the disk and its page damaged there, the app opens',
          p2.build === 'A' && p2.app && p2.drawn, JSON.stringify({ build: p2.build, app: p2.app, drawn: p2.drawn, errors: p2.log.errors }));
        check('6. ...downloading those two and nothing else of the shell', JSON.stringify(p2Log.filter((p) => p !== '/next/').sort()) === JSON.stringify(['/next/app.js', '/next/index.html']),
          'shell files downloaded: ' + JSON.stringify(p2Log));
        const p3 = await open(desk, '/next/');
        const p3Log = shellIn(await served());
        check('6. ...and the open after that is warm again', p3.build === 'A' && p3.drawn && p3Log.length === 0,
          'ran ' + p3.build + ', drawn ' + p3.drawn + '; shell files downloaded: ' + JSON.stringify(p3Log));
        await stopServer();
        const p4 = await open(desk, '/next/?nosignal6');
        check('6. ...and with no signal the app opens', p4.build === 'A' && p4.app && p4.drawn,
          JSON.stringify({ build: p4.build, app: p4.app, drawn: p4.drawn, errors: p4.log.errors }));
      } finally { await after.close(); await stopServer(); }
      /* ...and scripts of it are changed in the middle, which Chrome finds only while the page reads them. The page was
         without them, a white one, until it was opened again (26 Dec, every Chrome). Three at once, as a power cut
         does it. Chrome 109, the office's, says nothing: a long script comes short, a short one empty. */
      const bad = ['/next/app.js', '/next/kit.js', '/v2/sync.js'];
      await startServer(A);
      there = bad.every((f) => damage(pc, ORIGIN + f, 'changed'));
      const again = await launch({ dir: pc });
      try {
        const desk = await device(again, { profile: true });
        await served();
        const q1 = await open(desk, '/next/');
        const q1Log = shellIn(await served());
        check('6. with three of its scripts damaged on the disk the app opens, by itself, and its data is there',
          there && q1.build === 'A' && q1.app && q1.drawn && await q1.page.evaluate(() => typeof Sync !== 'undefined'),
          JSON.stringify({ there, build: q1.build, app: q1.app, drawn: q1.drawn, errors: q1.log.errors }));
        check('6. ...downloading those three and nothing else of the shell', JSON.stringify(q1Log.filter((p) => p !== '/next/').sort()) === JSON.stringify(bad),
          'shell files downloaded: ' + JSON.stringify(q1Log));
      } finally { await again.close(); await stopServer(); }
    }

    /* 6b. The very first open on a phone, where nothing is kept yet, on a weak line that loses a file of the app: once,
       and then every time. */
    ship('A');
    await startServer(A);
    const weak = await device(browser);
    await order('lose /next/session.js');
    const l1 = await open(weak, '/next/');
    check('6b. a script lost on the way at the very first open: the app opens all the same, by itself', l1.build === 'A' && l1.app && l1.drawn,
      JSON.stringify({ build: l1.build, app: l1.app, drawn: l1.drawn, errors: l1.log.errors }));
    await weak.close();
    const never = await device(browser);
    for (let i = 0; i < 9; i++) await order('lose /next/session.js');
    await served();
    const l2 = await never.newPage();
    await l2.goto(ORIGIN + '/next/');
    await new Promise((r) => setTimeout(r, 4000));
    const times = (await served()).filter((p) => p === '/next/').length;
    check('6b. ...and one that never comes is asked for by a second open and no more', times === 2, 'opens: ' + times);
    await never.close();
    await stopServer();

    /* 7. A computer whose disk is full: a deploy there is no room to keep. */
    ship('A');
    await startServer(A);
    const full = await device(browser);
    const f1 = await open(full, '/next/');
    await inCharge(f1.page);
    await f1.page.room(ORIGIN, 1);
    ship('B');
    await order('build ' + B);
    for (const n of ['the very next open', 'the open after it']) {
      const f2 = await open(full, '/next/');
      check('7. a deploy there is no room to keep: ' + n + ' runs it', f2.build === 'B' && f2.app && f2.drawn,
        JSON.stringify({ build: f2.build, app: f2.app, drawn: f2.drawn, errors: f2.log.errors }));
    }
    await f1.page.room(ORIGIN);
    const f3 = await open(full, '/next/');
    await served();
    const f4 = await open(full, '/next/');
    const f4Log = shellIn(await served());
    check('7. ...and once there is room it is kept, and opens warm', f3.build === 'B' && f4.build === 'B' && f4.drawn && f4Log.length === 0,
      'ran ' + f3.build + ' and ' + f4.build + '; shell files downloaded by the second: ' + JSON.stringify(f4Log.slice(0, 6)));
    await full.close();
    await stopServer();

    /* 8. "/" is a page the server makes, and one that is starting takes half a minute; which build it is, Vercel's edge
       answers at once. */
    ship('A');
    await startServer(A, { NEXT_AT_ROOT: '1' });
    await order('edge');                                   // or the browser's own copy of "/" would answer, however old
    const slow = await device(browser);
    const w1 = await open(slow, '/');
    await inCharge(w1.page);
    await order('hold /');
    const w2 = await open(slow, '/');
    check('8. "/" does not answer: the build kept opens all the same', w2.build === 'A' && w2.drawn,
      JSON.stringify({ build: w2.build, drawn: w2.drawn, errors: w2.log.errors }));
    ship('B');
    await order('build ' + B);
    const w3 = await open(slow, '/');
    check('8. ...and a deploy, at the very next open', w3.build === 'B' && w3.drawn,
      JSON.stringify({ build: w3.build, drawn: w3.drawn, errors: w3.log.errors }));
    await order('free');
    await slow.close();
  } catch (e) {
    K.bad('the run', (e && e.stack) || e);
  } finally {
    await browser.close().catch(() => {});
    await stopServer().catch(() => {});
    try { fs.rmSync(DATA, { recursive: true, force: true }); } catch (e) { /* tmp */ }
  }
  console.log(K.fails ? '\n' + K.fails + ' FAILED (' + ROOT + ')' : '\nall ok');
  process.exit(K.fails ? 1 : 0);
})();
