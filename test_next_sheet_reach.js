/* Every row of a medium sheet can be reached on a short window. 16 Dec: on the Windows 7 desk (a window about 620px
 * tall) the diesel fill sheet rested at half the window and "Edit this fill" sat below it, where no scrolling reaches
 * (next/kit.js restingTransform). Opens the fill sheet as the supervisor at 390x620, 1366x620 and 390x900, scrolls its
 * body to the end, and checks the last row is inside the window.
 *
 * Run: node test_next_sheet_reach.js     Env: NEXT_PORT (default 8797)
 * The PIN is the published demo PIN; the server runs with ENABLE_DEMO_SEED=1 on a throwaway database. */
const path = __dirname + '/';
const { launch } = require(path + 'next_cdp.js');
const { spawn } = require('child_process'); const fs = require('fs'), os = require('os');
const PORT = Number(process.env.NEXT_PORT || 8797), ORIGIN = 'http://127.0.0.1:' + PORT;

(async () => {
  const dd = fs.mkdtempSync(os.tmpdir() + '/rp-');
  const env = Object.assign({}, process.env, { DB_PATH: dd + '/g.db', UPLOADS_DIR: dd + '/u', ENABLE_DEMO_SEED: '1', DEMO_FLEET: '1', PORT: String(PORT) });
  env.DATABASE_URL = ''; env.NEXT_AT_ROOT = ''; env.VERCEL = '';
  const srv = spawn('python3', ['sync_server.py'], { cwd: path, env, stdio: 'ignore' });
  for (let i = 0; i < 200; i++) { try { await new Promise((r, j) => require('http').get(ORIGIN + '/health', x => { x.resume(); r(); }).on('error', j)); break; } catch (e) { await new Promise(r => setTimeout(r, 250)); } }
  const b = await launch(); let fails = 0;
  try { for (const [W, H] of [[390, 620], [1000, 620], [390, 900]]) {
  const ctx = await b.newContext({ viewport: { width: W, height: H } });
  await ctx.addInitScript(u => { localStorage.setItem('v2SyncUrl', u); }, ORIGIN);
  const p = await ctx.newPage(); p.on('pageerror', e => console.log('ERR', e.message));
  {
    await p.goto(ORIGIN + '/next/');
    await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
    if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
    const face = '.si [data-act="face"][data-args="u-sup"]';
    await p.waitForSelector(face + ', .si [data-act="all"]'); if (!(await p.$(face))) await p.click('.si [data-act="all"]');
    await p.click(face); await p.waitForSelector('.si-pad');
    for (const d of '2222') await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
    await p.waitForSelector('.k-tabbar'); await p.waitForTimeout(1500);
    await p.evaluate(() => { [...document.querySelectorAll('.k-tabbar .k-tab')].find(t => /Fleet/.test(t.textContent)).click(); }); await p.waitForTimeout(800);
    await p.evaluate(() => { [...document.querySelectorAll('button,[role=tab],[data-act]')].find(t => t.textContent.trim() === 'Fuel').click(); }); await p.waitForTimeout(800);
    /* waited for, not slept on: a loaded CI runner drew the Fuel list after a fixed 800ms (16 Dec) */
    await p.waitForSelector('[data-act="n4Fill"]', { timeout: 30000 });
    await p.evaluate(() => { const r = document.querySelectorAll('[data-act="n4Fill"]'); r[Math.min(3, r.length - 1)].click(); });
    await p.waitForSelector('.k-sheet[data-sheet="fuelFill"] .k-sheet-body .k-row', { timeout: 15000 }); await p.waitForTimeout(900);
    const info = await p.evaluate(() => {
      const s = document.querySelector('.k-sheet[data-sheet="fuelFill"]'); const bd = s.querySelector('.k-sheet-body');
      bd.scrollTop = 1e6; const all = [...bd.querySelectorAll('.k-row')]; const last = all[all.length - 1]; const r = last.getBoundingClientRect();
      return { vh: innerHeight, transform: s.style.transform, sheetH: s.offsetHeight, bodyScroll: bd.scrollHeight, bodyClient: bd.clientHeight, lastRowText: last.textContent.trim().slice(0, 40), lastTop: Math.round(r.top), lastBottom: Math.round(r.bottom) };
    });
    const okk = info.lastBottom <= info.vh;
    console.log((okk ? '  ok  ' : ' FAIL ') + W + 'x' + H + ': the fill sheet\'s last row ("' + info.lastRowText + '") ends at ' + info.lastBottom + 'px, window ' + info.vh + 'px');
    if (!okk) fails++;
    await ctx.close();
  } } } finally { await b.close(); srv.kill(); }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok'); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
