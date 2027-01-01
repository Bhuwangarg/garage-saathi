/* A page of Saathi Next that nobody closes: a real Chrome, the real server, and new versions that land while it is open.
 *
 * The office PC stands with the app open for days. A new version was run by the next open and by nothing else, so that page
 * ran the code of 24 Dec 2026 until somebody loaded it again on the 27th, through eight releases: what had been repaired
 * for the office was not there for the office.
 *
 *   O1  nobody has touched it for ten minutes: it runs the new version, the same person signed in, at the same place, and it
 *       does so once. A day at rest asks the server one small question each half hour and reads no data for it.
 *   O2  a touch, a key, the wheel or the mouse: not until ten minutes after the last of them
 *   O3  out of sight two minutes are enough. A phone stops the clock of a page in its pocket: that one moves as it comes back
 *       into sight, in front of somebody, so only after an hour, and it stays when a finger was quicker
 *   O4  something is typed, in a sheet, under another one or in the desk's pane: it stays, for as long as it takes, and the
 *       browser asks nobody "Leave site?". Let go, it moves, and stands at the list of Fleet that was chosen, as at a tab
 *   O5  a sheet nobody typed in, a row chosen at the desk, a search: an hour
 *   O6  a tapped alert brings it back into sight: it stays for what was tapped
 *   O7  it stays when the answer comes late or not at all, when a page loaded again would ask for the PIN, and when it has
 *       moved for this version once
 *   O8  a version that adds a file to the app, which the worker in charge cannot keep (next/sw.js)
 *   O9  the sign-in page; and a version that is taken back
 *
 * The time that passes is the page's own clock put forward (CLOCK). Everything else is as it is: the worker, its caches, the
 * reload, the server's answers. Every "it stays" is asked of a device that has the new version whole already, so that a page
 * which should not stay is gone at once; and is followed by the same page moving when what held it is over.
 *
 * Run: node test_next_left_open_browser.js     (exits non-zero on any failure)
 * Env: NEXTOPEN_PORT  port for the server (default 8796; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTOPEN_ROOT  the tree under test, by default this one
 *      NEXTOPEN_ONLY  a pattern: only the parts whose name it matches run
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTOPEN_ROOT || __dirname);
const PORT = Number(process.env.NEXTOPEN_PORT || 8796);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const ONLY = process.env.NEXTOPEN_ONLY ? new RegExp(process.env.NEXTOPEN_ONLY) : null;
const { sleep, until } = K;
const MIN = 60000, HOUR = 60 * MIN;

/* The page's clock and its sight, as the check says: __later(ms) lets the time pass and runs what the page does each minute;
 * __frozen(ms) lets it pass with nothing run, as on a phone in a pocket; __sight(false) puts the page out of sight. */
const CLOCK = () => {
  const real = Date.now.bind(Date), every = window.setInterval.bind(window), slow = [];
  let ahead = 0, seen = true;
  Date.now = () => real() + ahead;
  window.setInterval = function (fn, ms) { if (ms >= 30000) slow.push(fn); return every(fn, ms); };
  window.__frozen = (ms) => { ahead += ms; return true; };
  window.__later = (ms) => { ahead += ms; slow.forEach((fn) => fn()); return true; };
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => !seen });
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (seen ? 'visible' : 'hidden') });
  window.__sight = (on) => { seen = on; document.dispatchEvent(new Event('visibilitychange')); return true; };
};

K.run(() => launch({}), async ({ browser, dir, check, server }) => {
  /* ---- a server that new versions land on: a copy of the app, whose kit.js says which one it is */
  const APP = path.join(dir, 'app'), at = (f) => path.join(APP, 'next', f), read = (f) => fs.readFileSync(at(f), 'utf8');
  ['next', 'v2', 'icons'].forEach((d) => fs.cpSync(path.join(ROOT, d), path.join(APP, d), { recursive: true }));
  (read('sw.js').match(/'\/[\w-]+\.js'/g) || []).forEach((f) => fs.copyFileSync(path.join(ROOT, f.slice(2, -1)), path.join(APP, f.slice(2, -1))));
  const KIT = read('kit.js'), builds = {};
  const files = (name) => fs.writeFileSync(at('kit.js'), KIT + '\n;self.__build = ' + JSON.stringify(name) + ';\n');
  const shaOf = (name) => (builds[name] = builds[name] || K.sha('0' + name.toLowerCase() + '0'));
  files('A');
  const s = await server({ tree: ROOT, app: APP, port: PORT, dir, build: shaOf('A'), env: { NEXT_AT_ROOT: '1' } }).start();
  const deploy = async (name) => { files(name); await s.build(shaOf(name)); };
  const logins = await s.addLogins(['crewmanager', 'supervisor', 'owner']);

  const run = (name) => !ONLY || ONLY.test(name), wrong = [];
  const part = async (name, jobs) => { if (run(name)) await Promise.all(jobs.map((job) => job().catch((e) => check(name + ' the run', false, String((e && e.stack) || e))))); };

  /* ---- a device, and the page left open on it. Its other tab is there first: the tab in front is the one that is pressed */
  const open = async (size, who) => {
    const dev = await K.device(browser, ORIGIN, size);
    await dev.addInitScript(CLOCK);
    const two = await dev.newPage(), p = await K.pageOn(dev);
    p.dev = dev; p.two = two;
    await p.goto(ORIGIN + '/');
    if (who) { await K.signIn(p, who[0], who[1]); await K.synced(p); }
    else await p.waitForSelector('.si');
    await p.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !!(r && r.active)), null, { timeout: 60000 });
    await mark(p);
    return p;
  };
  /* the version is whole on the device before the page is asked: the other tab has opened it */
  const kept = async (p, name) => {
    await p.two.goto(ORIGIN + '/');
    const ran = await p.two.evaluate(() => self.__build);
    if (ran !== name) throw new Error('the other tab of the device ran ' + ran + ', not ' + name);
    await p.two.goto('about:blank');
  };
  const mark = (p) => p.evaluate(() => { self.__same = true; return true; });
  const later = (p, ms) => p.evaluate((n) => window.__later(n), ms);
  const sight = (p, on) => p.evaluate((n) => window.__sight(n), on);
  const pocket = (p, ms) => p.evaluate((n) => { window.__sight(false); return window.__frozen(n); }, ms);
  const how = (p) => p.evaluate(() => ({ runs: self.__build, same: !!self.__same, who: S.user ? S.user.id : null, at: S.route, sheets: document.querySelectorAll('.k-sheet, .dk-d').length }))
    .catch((e) => ({ gone: e.message }));
  /* it is the page it was: long enough for a page that has the version at hand to be gone */
  const stays = async (p, name, why) => {
    const gone = await until(async () => { const h = await how(p); return !h.same && h; }, 1500);
    return check(name, !gone, gone && (why || '') + ' it was loaded again: ' + JSON.stringify(gone));
  };
  const moves = async (p, name, to, as) => {
    const there = await until(async () => { const h = await how(p); return h.runs === to && !h.same && (!as || h.who === as) && h; }, 30000);
    check(name, !!there, 'still ' + JSON.stringify(await how(p)));
    return there;
  };
  const done = async (p) => { wrong.push(...K.threw(p)); await p.dev.close(); };
  const tab = async (p, id) => { await p.click('[data-act="tab"][data-args="' + id + '"]'); await until(() => p.evaluate((x) => S.route === x, id), 5000); };

  /* ---- O1 */
  await part('O1', [async () => {
    const cm = logins.crewmanager, p = await open(K.DESK, cm);
    await tab(p, 'diesel');
    await later(p, 11 * MIN);
    await stays(p, 'O1 eleven minutes, and no version is newer: the page stays');
    await later(p, 25 * MIN);          // the next question is due when it is left alone again
    await p.mouse.move(500, 400); await p.mouse.move(520, 420);
    await deploy('B');
    await later(p, 9 * MIN);
    await stays(p, 'O1 the office PC, nine minutes after the last touch: the page stays');
    await later(p, 2 * MIN);
    const now = await moves(p, 'O1 ...after ten it runs the version that landed while it was open', 'B', cm[0]);
    check('O1 ...the same person is signed in, at the page they were on', !!now && now.who === cm[0] && now.at === 'diesel', now);
    await K.synced(p); await mark(p); await s.asked();
    /* a day at rest, minute by minute; the page's own pulls go on beside it, one in four seconds by the real clock, and the
       browser looks once for a newer worker after an open */
    const t0 = Date.now();
    await p.evaluate(async () => { for (let i = 0; i < 1440; i++) { window.__later(60000); await new Promise((r) => setTimeout(r, 0)); } return true; });
    await stays(p, 'O1 ...and it is not loaded again for a version it runs already');
    const log = (await s.asked()).map((a) => a[1]), secs = (Date.now() - t0) / 1000, count = (re) => log.filter((a) => re.test(a)).length;
    const asks = count(/^\/v2\/seats\.js\?build$/), pulls = count(/^\/pull\?/), looks = count(/^\/next\/sw\.js$/);
    check('O1 a day at rest: one question each half hour (47 to 49)', asks >= 47 && asks <= 49, asks + ' questions');
    check('O1 ...and nothing else is asked of the server for it', looks <= 1 && pulls <= secs / 4 + 3 && log.length === asks + pulls + looks,
      pulls + ' pulls in ' + Math.round(secs) + ' s; ' + log.filter((a) => a !== '/v2/seats.js?build').slice(0, 12).join(' '));
    await done(p);
  }]);

  if (['O2', 'O3', 'O4', 'O5', 'O6'].some(run)) {
    const boss = ['u-owner'], sup = ['u-sup'], jobs = [];
    const left = async (size, who, work) => { const p = await open(size, who); jobs.push(async () => { await kept(p, 'C'); await work(p); await done(p); }); };
    await deploy('B');

    /* ---- O2 */
    if (run('O2')) await left(K.PHONE, sup, async (p) => {
      const ways = [
        ['the mouse over it', async () => { await p.mouse.move(100, 300); await p.mouse.move(130, 330); }],
        ['a key', () => p.press('ArrowDown')],
        ['the wheel', () => p.evaluate(() => { document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 })); return true; })],
        ['a finger', async () => { await p.touch.start(180, 300); await p.touch.end(); }]
      ];
      for (const [what, touch] of ways) { await later(p, 9 * MIN); await touch(); await later(p, 9 * MIN); await stays(p, 'O2 nine minutes after ' + what + ' the page stays'); await touch(); }
      await later(p, 11 * MIN);
      await moves(p, 'O2 ...and eleven minutes after the last of them it runs the new version', 'C', 'u-sup');
    });

    /* ---- O3 */
    if (run('O3')) {
      await left(K.PHONE, sup, async (p) => {
        await sight(p, false); await later(p, MIN);
        await stays(p, 'O3 out of sight for one minute: the page stays');
        await later(p, 1.5 * MIN);
        await moves(p, 'O3 ...for more than two: it runs the new version', 'C', 'u-sup');
      });
      await left(K.PHONE, sup, async (p) => {
        await pocket(p, 50 * MIN); await sight(p, true);
        await stays(p, 'O3 a phone looked at again after fifty minutes in a pocket: the page stays');
        await pocket(p, 61 * MIN);
        await p.evaluate(() => { window.__sight(true); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true; });
        await stays(p, 'O3 ...and after an hour, when a finger comes down as it is back in sight');
        await pocket(p, 61 * MIN); await sight(p, true);
        await moves(p, 'O3 ...and with no finger it runs the new version', 'C', 'u-sup');
      });
    }

    /* ---- O4 */
    if (run('O4')) {
      await left(K.PHONE, sup, async (p) => {
        await p.evaluate(() => { App.sheet('pfPin'); return true; });
        await p.type('#pf-pin-now', '12');
        await later(p, 5 * HOUR);
        await stays(p, 'O4 typed in a sheet, five hours: the page stays');
        await p.evaluate(() => { App.sheet('profile'); return true; });
        await p.waitForSelector('.k-sheet[data-sheet="profile"]');
        await later(p, 5 * HOUR);
        await stays(p, 'O4 ...with another sheet over it as well');
        check('O4 ...and what was typed is there', (await p.evaluate(() => (document.querySelector('#pf-pin-now') || {}).value)) === '12', 'the box is empty or gone');
        await p.evaluate(() => { Kit.sheet.close(); Kit.sheet.close(); return true; });
        await until(() => p.evaluate(() => !document.querySelector('.k-sheet')), 5000);
        await later(p, 11 * MIN);
        await moves(p, 'O4 ...the sheet closed, it runs the new version', 'C', 'u-sup');
      });
      await left(K.DESK, boss, async (p) => {
        await p.evaluate(() => { App.sheet('crewAdd'); return true; });
        const box = '.dk-detail input:not([type="file"]):not([type="date"])';
        await p.waitForSelector(box);
        await p.type(box, 'Test Name');
        await later(p, 5 * HOUR);
        await stays(p, 'O4 typed in the desk\'s pane, five hours: the page stays');
        check('O4 ...and the browser asked nobody whether to leave', p.dialogs.length === 0, p.dialogs);
        await p.click('.dk-side [data-act="dkGo"][data-args="fuel"]');
        await p.click('.k-dialog .k-dlg-ok');
        await until(() => p.evaluate(() => !document.querySelector('.dk-d, .k-dialog')), 5000);
        await later(p, 11 * MIN);
        await moves(p, 'O4 ...let go, it runs the new version', 'C', 'u-owner');
        const at = await p.evaluate(() => Array.from(document.querySelectorAll('.dk-side [aria-current]')).map((el) => el.dataset.args).join());
        check('O4 ...at the place that was chosen last', at === 'fuel', at);
        check('O4 ...and nobody was asked then either', p.dialogs.length === 0, p.dialogs);
      });
    }

    /* ---- O5 */
    if (run('O5')) {
      const held = async (p, what, sheets) => {
        await later(p, 11 * MIN);
        await stays(p, 'O5 ' + what + ', eleven minutes: the page stays');
        check('O5 ...as it was', (await how(p)).sheets === sheets, await how(p));
        await later(p, 50 * MIN);
        await moves(p, 'O5 ...after an hour it runs the new version', 'C');
      };
      await left(K.PHONE, sup, async (p) => {
        await p.evaluate(() => { App.sheet('profile'); return true; });
        await p.waitForSelector('.k-sheet[data-sheet="profile"]');
        /* a phone's camera, opened from a sheet, puts the page out of sight for as long as the photo takes */
        await sight(p, false); await later(p, 5 * MIN); await sight(p, true);
        await stays(p, 'O5 out of sight for five minutes with a sheet open, as while a photo is taken: the page stays');
        await held(p, 'a sheet that nobody typed in', 1);
      });
      await left(K.DESK, boss, async (p) => {
        await p.click('.dk-side [data-act="dkGo"][data-args="buses"]');
        await p.click('.dk-list .k-row'); await p.waitForSelector('.dk-d');
        await held(p, 'a bus chosen at the desk', 1);
      });
      await left(K.PHONE, sup, async (p) => {
        await tab(p, 'fleet'); await p.click('[data-control="fleet-segments"] [data-args="people"]');
        await p.type('#screen .k-search-in', 'RJ');
        await held(p, 'something searched for', 0);
        const at = await p.evaluate(() => document.querySelector('[data-control="fleet-segments"] [aria-selected="true"]').dataset.args);
        check('O5 ...at the list of Fleet that was chosen', at === 'people', at);
      });
    }

    /* ---- O6 */
    if (run('O6')) await left(K.PHONE, sup, async (p) => {
      await pocket(p, 61 * MIN);
      await p.evaluate(() => { window.__sight(true); navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'gs-alert', event: 'waiting', id: 'gc-not-here-yet' } })); return true; });
      await stays(p, 'O6 brought back by a tapped alert whose record is not here yet: the page stays for it');
      check('O6 ...and says that it is opening', !!(await p.$('.k-note.in')), 'no note');
    });

    await deploy('C');
    await Promise.all(jobs.map((job) => job().catch((e) => check('O2 to O6 the run', false, String((e && e.stack) || e)))));
  }

  /* ---- O7 */
  await part('O7', [async () => {
    await deploy('C');
    const p = await open(K.PHONE, ['u-m1']);
    await deploy('K'); await kept(p, 'K');
    await s.rule('late 4', '/v2/seats.js', 1);
    await pocket(p, 61 * MIN); await sight(p, true);
    await sleep(5000);
    await stays(p, 'O7 a slow line, the answer four seconds after the page is back in sight, when it is being read: the page stays');
    await s.stop(); files('D');
    await later(p, 11 * MIN);
    await stays(p, 'O7 no signal: the page stays');
    await s.start({ build: shaOf('D') });
    await later(p, 31 * MIN);
    await moves(p, 'O7 ...and with the signal back it runs the new version', 'D', 'u-m1');
    await mark(p);

    /* a session that ended, and the server not to be reached: the mechanic is let in by the PIN this phone keeps, and loaded
       again the page would have nobody signed in */
    const again = async () => {
      await p.evaluate(() => { Sync.logout(); Session.expire(); return true; });
      await p.waitForSelector('.si-pad');
      for (const d of K.PINS['u-m1']) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
      await K.inside(p);
      return p.evaluate(() => S.user.id + (Sync.info().authed ? ' with a session' : ' without a session'));
    };
    await deploy('E'); await kept(p, 'E');
    await s.rule('fail 500', '/auth/login');
    const let_in = await again();
    await later(p, 11 * MIN);
    await stays(p, 'O7 signed in without a session: the page stays');
    check('O7 ...(they were)', let_in === 'u-m1 without a session', let_in);
    await s.clear();
    await again();
    await later(p, 11 * MIN);
    await moves(p, 'O7 ...and with one it runs the new version', 'E', 'u-m1');
    await done(p);

    /* a page that says another version than the server's however often it is loaded: it must not go round */
    const html = read('index.html');
    fs.writeFileSync(at('index.html'), html.replace('__GS_BUILD__', 'fixed00'));
    await deploy('F');
    const q = await open(K.PHONE, ['u-sup']);
    await later(q, 11 * MIN);
    await moves(q, 'O7 a page that says another version than the server is loaded again', 'F', 'u-sup');
    await mark(q);
    await later(q, 11 * MIN); await later(q, 31 * MIN);
    await stays(q, 'O7 ...once, and not again for the same version');
    fs.writeFileSync(at('index.html'), html);
    await done(q);
  }]);

  /* ---- O8 */
  await part('O8', [async () => {
    await deploy('G');
    const p = await open(K.PHONE, ['u-sup']), html = read('index.html'), sw = read('sw.js');
    const tag = '<script src="desk.js"></script>', entry = "  'desk.js',\n";
    if (html.split(tag).length !== 2 || sw.split(entry).length !== 2) throw new Error('index.html or sw.js is not as this check expects');
    fs.writeFileSync(at('sheets/added.js'), 'self.__added = true;\n');
    fs.writeFileSync(at('index.html'), html.replace(tag, '<script src="sheets/added.js"></script>\n' + tag));
    fs.writeFileSync(at('sw.js'), sw.replace(entry, "  'sheets/added.js',\n" + entry));
    await deploy('H');
    await p.evaluate(() => { self.__took = 0; navigator.serviceWorker.addEventListener('controllerchange', () => { self.__took++; }); return true; });
    await later(p, 11 * MIN);
    const took = await until(() => p.evaluate(() => self.__took > 0), 30000);
    check('O8 a version with a file more: its own worker is fetched for a page that is left open', took, 'no other worker took charge in 30 s');
    await later(p, 31 * MIN);
    await moves(p, 'O8 ...and the page runs it', 'H', 'u-sup');
    check('O8 ...with the new file', await p.evaluate(() => self.__added === true), 'the file is not there');
    await done(p);
  }]);

  /* ---- O9 */
  await part('O9', [async () => {
    await deploy('I');
    const p = await open(K.PHONE, null);
    await deploy('J');
    await later(p, 11 * MIN);
    await moves(p, 'O9 the sign-in page runs the new version', 'J');
    await p.waitForSelector('.si'); await mark(p);
    await deploy('I');
    await later(p, 11 * MIN);
    await moves(p, 'O9 a version taken back: the page goes back with it', 'I');
    await done(p);
  }]);

  check('nothing went wrong on any page', wrong.length === 0, wrong.slice(0, 6).join(' | '));
});
