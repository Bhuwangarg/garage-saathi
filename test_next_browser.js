/* Saathi Next in a real browser, against the real server: every demo login through the face grid and the keypad,
 * lands on its home with the right tabs, opens one sheet, with no console error and no failed same-origin request;
 * a wrong PIN shakes and does not sign in; and with NEXT_AT_ROOT=1 "/" is the new sign-in.
 *
 * Run: node test_next_browser.js
 * Env: NEXT_PORT   port for the server (default 8795; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXT_SHOTS  a directory: each role's home is screenshotted there at 390x844
 *
 * The PINs below are the published demo PINs (sync_server.py SEED_USERS). They are valid only because this test
 * starts the server with ENABLE_DEMO_SEED=1 on a throwaway database; against any other server they are refused.
 *
 * Phone width only. From 1280px owner, supervisor and office get the desk (next/desk.js, its own suite), so this
 * file's viewport is 390x844 for every check. */
const { launch } = require('./next_cdp.js');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = Number(process.env.NEXT_PORT || 8795);
const SHOTS = process.env.NEXT_SHOTS || '';
const ROOT = __dirname;
const ORIGIN = 'http://127.0.0.1:' + PORT;

/* role -> login, PIN, the tabs the home must show (null = no tab bar), and the screen the home is. */
const LOGINS = [
  { id: 'u-owner', pin: '1111', role: 'owner', tabs: ['Today', 'Inbox', 'Money', 'Fleet'] },
  { id: 'u-sup', pin: '2222', role: 'supervisor', tabs: ['Yard', 'Tonight', 'Inbox', 'Fleet'] },
  { id: 'u-store', pin: '3333', role: 'store', tabs: null },
  { id: 'u-m1', pin: '0001', role: 'mechanic', tabs: null },
  { id: 'u-d1', pin: '0010', role: 'driver', tabs: null }
];

/* Declared screen controls that are not drawn for a reason that is not a bug, each checked in the screen's code.
 * Anything not named here and not drawn is red. */
const EXEMPT = {
  /* tonight.js:466: a button on each bus's row of tonight's board; the demo fleet has no bus on the board to start a check on */
  'tonight-gate': 'one per bus row, only when a bus is on tonight\'s board',
  /* tonight.js:523: the "Add fuel" button is the crew manager's Tonight only (ctx.role === 'crewmanager'); the supervisor
     holds addFuel and reaches it in Fleet's Fuel segment, where fleet-fuel is drawn */
  'tonight-fuel': 'crew manager only; supervisor adds fuel from Fleet',
  /* fleet.js:182: the Reviews segment is the owner's; the supervisor's Fleet is Buses, People, Fuel, Money (UX, Fleet) */
  'fleet-reviews': 'owner Fleet segment only'
};

let fails = 0;
const ok = (name) => console.log('  ok  ' + name);
const bad = (name, why) => { console.log(' FAIL ' + name + '\n        ' + why); fails++; };
function check(name, cond, why) { if (cond) ok(name); else bad(name, why || 'false'); }

let server = null, dataDir = null;
function startServer(extraEnv) {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-browser-'));
  const env = Object.assign({}, process.env, {
    DB_PATH: path.join(dataDir, 'g.db'), UPLOADS_DIR: path.join(dataDir, 'uploads'),
    ENABLE_DEMO_SEED: '1', DEMO_FLEET: '1', PORT: String(PORT)
  }, extraEnv || {});
  /* Nothing here may reach a real database. */
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN', 'VERCEL', 'SESSION_TTL_SEC', 'ALLOWED_ORIGIN',
   'ANTHROPIC_API_KEY', 'ECHALLAN_API_KEY'].forEach((k) => { delete env[k]; });
  if (!extraEnv || !extraEnv.NEXT_AT_ROOT) delete env.NEXT_AT_ROOT;
  server = spawn('python3', ['sync_server.py'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let err = '';
  server.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  server.stdout.on('data', () => {});
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    server.on('exit', (c) => reject(new Error('server exited ' + c + ': ' + err.slice(-600))));
    (function poll() {
      require('http').get(ORIGIN + '/health', (r) => { r.resume(); resolve(); })
        .on('error', () => { if (Date.now() - t0 > 60000) reject(new Error('server did not start')); else setTimeout(poll, 250); });
    })();
  });
}
function stopServer() {
  return new Promise((resolve) => {
    if (!server) return resolve();
    const s = server; server = null;
    s.removeAllListeners('exit');
    s.once('exit', () => { try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch (e) { /* tmp */ } resolve(); });
    s.kill();
  });
}

/* One fresh context per sign-in: a signed-in person, a kept PIN or a roster from the last one must not help this one. */
async function newPage(browser, log) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  /* v2/sync.js defaults to port 8766 on a local host; the test's server is on NEXT_PORT (v2_browser_kit.js does the same). */
  await ctx.addInitScript((u) => {
    try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ }
    window.__shook = false;
    new MutationObserver((ms) => {
      ms.forEach((m) => { if (m.type === 'attributes' && m.target.classList && m.target.classList.contains('k-shake')) window.__shook = true; });
    }).observe(document, { attributes: true, attributeFilter: ['class'], subtree: true });
  }, ORIGIN);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push('console: ' + m.text()); });
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  /* net::ERR_ABORTED is the page itself cancelling a request (a health ping cut off by a navigation or a sync
     restart), not a request the server failed; GitHub's runner hit it on /v2/data/health. Everything else counts. */
  page.on('requestfailed', (r) => { if (r.url().indexOf(ORIGIN) === 0 && !/ERR_ABORTED/.test((r.failure() && r.failure().errorText) || '')) log.failed.push(r.url() + ' ' + (r.failure() && r.failure().errorText)); });
  page.on('response', (r) => { if (r.url().indexOf(ORIGIN) === 0 && r.status() >= 400) log.failed.push(r.url() + ' -> ' + r.status()); });
  return page;
}

/* welcome -> who -> face -> keypad. A device that is new to the app opens on the welcome step. */
async function pickFace(page, id) {
  await page.waitForSelector('.si [data-act="start"], .si [data-act="face"]', { timeout: 30000 });
  if (await page.$('.si [data-act="start"]')) await page.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + id + '"]';
  /* a person past the first few faces is behind "show all" */
  await page.waitForSelector(face + ', .si [data-act="all"]', { timeout: 30000 });
  if (!(await page.$(face))) await page.click('.si [data-act="all"]');
  await page.click(face);
  await page.waitForSelector('.si-pad', { timeout: 10000 });
}
async function typePin(page, pin) {
  for (const d of pin) await page.click('.si-pad [data-act="key"][data-args="' + d + '"]');
}

async function tabLabels(page) {
  return page.$$eval('.k-tabbar .k-tab-l', (els) => els.map((e) => e.textContent.trim()));
}

async function run() {
  await startServer();
  const browser = await launch();
  try {
    for (const L of LOGINS) {
      const log = { errors: [], failed: [] };
      const page = await newPage(browser, log);
      await page.goto(ORIGIN + '/next/', { waitUntil: 'load' });
      await pickFace(page, L.id);
      await typePin(page, L.pin);
      await page.waitForSelector('.k-title, .k-tabbar', { timeout: 30000 });
      /* The person's first copy of the data, waited for by name and not by the clock: until it is here a screen says
         "Loading" in place of its figures, and so without their controls (test_next_first_copy_browser.js). */
      await page.waitForFunction(() => { const r = Session.replica(); return !!r && !r.filling && r.complete; }, null, { timeout: 60000 });
      await page.waitForTimeout(500);        // the redraw that follows it
      const tabs = await tabLabels(page);
      check(L.role + ': lands on its home with ' + (L.tabs ? L.tabs.join('/') : 'no tab bar'),
        JSON.stringify(tabs) === JSON.stringify(L.tabs || []), 'tabs were ' + JSON.stringify(tabs));
      check(L.role + ': the sign-in is gone', (await page.$('.si-pad')) === null, 'the keypad is still up');

      /* every screen-level control declared for a capability this role holds is on one of the screens the role can
         reach from its home, as [data-control]. Read from the live registry, so a control renamed in a screen and not
         in its declaration is red here. "One of the role's screens", not "its own": a declaration on Fleet for
         money-bills is drawn on the owner's Money tab, and Fleet's Money segment is the supervisor's. */
      const homes = await page.evaluate((role) => App.homes(role), L.role);
      const want = [], have = [];
      for (const scr of (homes.tabs || [homes.home])) {
        if (homes.tabs) {
          await page.click('.k-tab[data-args="' + scr + '"]');
          await page.waitForFunction((t) => {
            const b = document.querySelector('.k-tab[data-args="' + t + '"]');
            return b && b.getAttribute('aria-current') === 'page';
          }, scr, { timeout: 8000 });
          await page.waitForTimeout(500);
        }
        (await page.evaluate((a) => {
          const c = App.controls()[a.scr] || {};
          return Object.keys(c).filter((cap) => c[cap].where === 'screen' && Caps.can(a.role, cap)).map((cap) => c[cap].id);
        }, { scr, role: L.role })).forEach((id) => want.push(id));
        /* A screen still loading draws skeletons where its controls go (Today's hero and tiles until its stores are in):
           wait for them to go, not a fixed time. GitHub's runner, with seventeen browser suites at once, had not loaded
           Today 500 ms after the tab (16 Dec). If they never go, the check below still names what is missing. */
        const settled = () => page.waitForFunction(() => !document.querySelector('#app .k-sk'), null, { timeout: 15000 }).catch(() => {});
        const grab = async () => { await settled(); (await page.$$eval('[data-control]', (els) => els.map((e) => e.getAttribute('data-control')))).forEach((c) => have.push(c)); };
        await grab();
        /* Fleet's Buses/People/Fuel/Reviews/Money are one screen's segments, each drawing its own controls: walk them. */
        if (scr === 'fleet') {
          for (const seg of await page.$$eval('#app .k-seg-b', (els) => els.map((e) => e.getAttribute('data-args')))) {
            await page.click('#app .k-seg-b[data-args="' + seg + '"]');
            /* Wait for the segment to be the selected one and its rows drawn, not a fixed time: a slow runner
               (GitHub's) had not drawn the Fuel segment 300 ms after the press. */
            await page.waitForFunction((g) => {
              const b = document.querySelector('#app .k-seg-b[data-args="' + g + '"]');
              return b && b.getAttribute('aria-selected') === 'true';
            }, seg, { timeout: 8000 });
            await page.waitForTimeout(400);
            await grab();
          }
        }
      }
      const missing = want.filter((id) => have.indexOf(id) < 0 && !(id in EXEMPT));
      check(L.role + ': every declared screen control is drawn (' + want.length + ')', missing.length === 0,
        'declared but not drawn anywhere on its tabs: ' + missing.join(', '));
      if (homes.tabs) { await page.click('.k-tab[data-args="' + homes.home + '"]'); await page.waitForTimeout(400); }

      if (SHOTS) {
        fs.mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: path.join(SHOTS, L.role + '-390.png') });
      }

      /* one sheet: the profile sheet, from the avatar in the header (every role's home has one) */
      const av = await page.$('.k-avatar-btn');
      if (av) {
        await av.click();
        const sheet = await page.waitForSelector('.k-sheet .k-sheet-title', { timeout: 10000 }).catch(() => null);
        check(L.role + ': the profile sheet opens', !!sheet, 'no .k-sheet-title after tapping the avatar');
      } else {
        bad(L.role + ': the profile sheet opens', 'no avatar button on the home');
      }
      await page.waitForTimeout(300);
      check(L.role + ': no console errors', log.errors.length === 0, log.errors.join('\n        '));
      check(L.role + ': no failed same-origin requests', log.failed.length === 0, log.failed.join('\n        '));
      await page.context().close();
    }

    /* a wrong PIN shakes, says so, and does not sign in */
    {
      const log = { errors: [], failed: [] };
      const page = await newPage(browser, log);
      await page.goto(ORIGIN + '/next/', { waitUntil: 'load' });
      await pickFace(page, 'u-owner');
      await typePin(page, '9876');
      /* the line is up at once and gone after two seconds (signin.js FADE_MS): read it first */
      const status = await page.waitForFunction(() => { const e = document.querySelector('.si-status'); return e && /wrong passcode/i.test(e.textContent) ? e.textContent : ''; }, null, { timeout: 3000 }).then((h) => h.jsonValue()).catch(() => '');
      await page.waitForFunction(() => window.__shook === true, null, { timeout: 3000 }).catch(() => {});
      check('wrong PIN: the dots shake', await page.evaluate(() => window.__shook === true), 'k-shake never appeared');
      check('wrong PIN: says Wrong passcode', /wrong passcode/i.test(status || ''), 'status was "' + status + '"');
      await page.waitForTimeout(700);
      check('wrong PIN: still on the keypad, not signed in', (await page.$('.si-pad')) !== null && (await tabLabels(page)).length === 0,
        'the keypad is gone or a tab bar appeared');
      check('wrong PIN: the dots cleared', (await page.$$('.si-dot.on')).length === 0, 'dots still filled');
      await page.context().close();
    }
  } finally {
    await browser.close();
    await stopServer();
  }

  /* NEXT_AT_ROOT=1: "/" is the new app */
  await startServer({ NEXT_AT_ROOT: '1' });
  const browser2 = await launch();
  try {
    const log = { errors: [], failed: [] };
    const page = await newPage(browser2, log);
    await page.goto(ORIGIN + '/', { waitUntil: 'load' });
    const found = await page.waitForSelector('.si [data-act="start"], .si [data-act="face"]', { timeout: 30000 }).catch(() => null);
    check('NEXT_AT_ROOT=1: "/" shows the new sign-in', !!found, 'no .si sign-in at /');
    check('NEXT_AT_ROOT=1: the new app, not v2 (k-* kit present)', await page.evaluate(() => typeof Kit !== 'undefined' && typeof App !== 'undefined'),
      'Kit/App missing');
    check('NEXT_AT_ROOT=1: no console errors', log.errors.length === 0, log.errors.join('\n        '));
    check('NEXT_AT_ROOT=1: no failed same-origin requests', log.failed.length === 0, log.failed.join('\n        '));
    await page.context().close();
  } finally {
    await browser2.close();
    await stopServer();
  }
}

run().then(() => {
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}, async (e) => {
  console.log(' FAIL harness\n        ' + (e && e.stack || e));
  await stopServer().catch(() => {});
  process.exit(1);
});
