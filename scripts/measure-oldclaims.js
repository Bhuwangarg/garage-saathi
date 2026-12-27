#!/usr/bin/env node
/* The Claims list's first draw, with old claims in it: an INSTRUMENT. It measures; it does not judge.
 *
 * WHY THIS EXISTS. old-claims-in-app-ui.md 8.3 says what is not known: how long Insurance claims takes to draw with 120 old claims
 * and 120 notes on an office PC (a Core 2 Duo, Chrome 109). The list never draws more than 200 rows (2.3): open claims whole, the
 * closed ones 20, group 4 the rest. The budget it is set against is the desk's 200-row figure in predeploy-gate.sh (250 ms, still a
 * placeholder). If a figure is over it, group 4's share is lowered and this is run again; that is a decision for a person who has
 * the figure, not for this script. scripts/measure-policies.js is the model, its stance included.
 *
 * WHAT IT DOES. The real Next on the real server (next_seam_kit.js: a temp database, the owner's login made here with a PIN drawn
 * and typed, never printed), in the installed Chrome, headless, signed in as the owner, over a fleet-sized bed:
 *     the fleet     the row mix of scripts/measure-pull.py's 80,700-row fixture (40,000 GPS events and the rest) in the stores
 *                   the Claims list does not read, written as that script writes them
 *     the claims    60 open claims with their incidents, 30 closed, and 120 MADE-UP old claims (cl-old- ids, a `before` block each,
 *                   no real data) with 120 notes: the draw is then 60 + 20 + 120 = 200 rows, the cap
 * THREE RUNS at 1280 x 800 (the desk: Claims in the detail pane) and three at 360 x 740 (the phone), printed in the order taken,
 * never only the best. Each run is a page just opened (a reload, signed in, its copy synced) that has not shown Claims yet:
 * "first draw" means first, so the device's read of its stores is in the figure. Timed in the page:
 *     rows     App.sheet('claims') to the rows laid out: they are in the page and the sheet's offsetHeight has been read
 *     layout   the part of that which is the forced style and layout, after the rows were in the page
 *
 * WHAT IT ASSERTS. NO TIME THRESHOLD, for the reason measure-v2-rows.sh gives.
 *   exit 1   a run drew other than min(200, n) claim rows (n: what the list holds, closed counted at its 20), or a group 4 row's
 *            height differs from the others' (UI 2.3: every row one fixed height; the hairline between rows is not counted, the
 *            last of a group has none): the times would then time something else, or the rows are not the rows that were designed
 *   exit 2   it cannot run (no Chrome, no python, the server or the page fails)
 *   exit 0   otherwise, INCLUDING when the machine is too busy or will not hold still: that run then says NOT MEASURED and
 *            prints no figures, which is neither a pass nor a fail
 *
 * Knobs: CHROME_BIN, MEASURE_OLDCLAIMS_PORT (default 8992); MEASURE_OLDCLAIMS_MACHINE (the name to print);
 * MEASURE_OLDCLAIMS_MAX_BUSY (the share of all cores in use over 3 s, above which a bed is refused; default 0.35);
 * MEASURE_OLDCLAIMS_FORCE=1 (measure anyway, stamped as taken under load); MEASURE_OLDCLAIMS_ROOT (another copy of the tree to
 * serve: how this script is shown to be able to fail).
 *
 * Usage: node scripts/measure-oldclaims.js */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const os = require('os');
const path = require('path');
const REPO = path.resolve(__dirname, '..');
const { launch } = require(path.join(REPO, 'next_cdp.js'));
const K = require(path.join(REPO, 'next_seam_kit.js'));

const ROOT = path.resolve(process.env.MEASURE_OLDCLAIMS_ROOT || REPO);
const PORT = Number(process.env.MEASURE_OLDCLAIMS_PORT || 8992);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const MAX_BUSY = Number(process.env.MEASURE_OLDCLAIMS_MAX_BUSY || 0.35);
const FORCE = process.env.MEASURE_OLDCLAIMS_FORCE === '1';
const THROTTLE = Math.max(1, Number(process.env.MEASURE_OLDCLAIMS_THROTTLE || 1));         // CDP CPU slowdown, set after the machine check, before the runs
const VIEWS = [{ name: 'desk', width: 1280, height: 800 }, { name: 'phone', width: 360, height: 740 }]
  .filter((v) => !process.env.MEASURE_OLDCLAIMS_VIEWS || process.env.MEASURE_OLDCLAIMS_VIEWS.split(',').indexOf(v.name) >= 0);
const RUNS = 3;
const CAP = 200, N_OPEN = 60, N_CLOSED = 30, SHOWN_CLOSED = 20, N_OLD = 120;     // claims.js LIST_MAX and CLOSED_ROWS
const OLD_FIRST = Number(process.env.MEASURE_OLDCLAIMS_OLD_FIRST || 40);   // claims.js OLD_FIRST: the old claims drawn before "Show more"
const PLACEHOLDER = 250;                           // predeploy-gate.sh, the desk's 200 rows: said beside the figures, never asserted
const STEADY_SPREAD = 1.5, DISAGREE = 1.5;         // measure-policies.js's two ratios, with its meanings

const line = (s) => process.stdout.write((s === undefined ? '' : s) + '\n');
const rule = () => line('='.repeat(78));
const ms = (x) => (Math.round(x * 10) / 10).toFixed(1).padStart(7) + ' ms';
const spread = (v) => Math.max.apply(null, v) / Math.max(Math.min.apply(null, v), 0.001);
const pct = (x) => Math.round(x * 100) + '%';
const sleep = K.sleep;

/* ---------- the bed ---------- */
// scripts/measure-pull.py's mix, less the stores the app's own screens need to be real records (buses, drivers, users, meta,
// incidents): those are made below, as made-up records. 40,000 of them are GPS events.
const FLEET = [['gpsevents', 40000, 60], ['triplog', 12000, 50], ['ledger', 6000, 80], ['attendance', 6000, 70], ['rbreviews', 4000, 120],
  ['stockmoves', 3000, 80], ['usage', 2500, 40], ['jobcards', 1680, 600], ['purchases', 1200, 300], ['parts', 1200, 150], ['fuel', 1000, 70],
  ['audits', 500, 100], ['trips', 400, 90], ['driverreports', 250, 150], ['gatechecks', 250, 200], ['challans', 120, 90], ['breakdowns', 80, 150],
  ['components', 50, 80], ['vendors', 40, 80], ['routes', 30, 100]];
const DAY = 86400000;
const day = (off) => new Date(Date.now() + off * DAY).toISOString().slice(0, 10);
const INSURERS = ['Test Insurer One', 'Test National General Insurance Company Limited', 'Test Insurer', '', 'Test Oriental Assurance Company Limited, Test Branch Office, Test City',
  'टेस्ट जनरल बीमा कंपनी लिमिटेड नमूना शाखा कार्यालय परीक्षण बीमा टेस्ट जनरल बीमा कंपनी लिमिटेड नमूना शाखा कार्यालय'.slice(0, 90)];
const STAGES = ['survey', 'estimate', 'approved', 'documents', 'claim no'];

function claims() {
  const out = [], at = Date.now() - 6 * 3600000;
  for (let i = 1; i <= N_OPEN + 10; i++) out.push(['buses', { id: 'mb-' + i, regNo: 'ZZ01 MB ' + String(i).padStart(4, '0'), model: 'Test Model', company: 'Test Make', status: 'active', docs: [] }]);
  for (let i = 1; i <= N_OPEN + N_CLOSED; i++) {
    const closed = i > N_OPEN, bus = 'mb-' + (1 + (i % (N_OPEN + 10)));
    out.push(['incidents', { id: 'mi-' + i, type: 'accident', busId: bus, driverId: 'md-1', at: Date.now() - (20 + i) * DAY, photos: [], note: '' }]);
    const c = { id: 'cl-mi-' + i, incidentId: 'mi-' + i, busId: bus, sentAt: Date.now() - (15 + i) * DAY, sentBy: 'u-imp', updatedAt: Date.now() - (i % 9) * DAY,
      estimate: { amount: 10000 + i * 100, date: day(-10) } };
    if (closed) c.closed = { how: 'settled', date: day(-3), by: 'u-imp', at: Date.now() - 3 * DAY };
    out.push(['claims', c]);
  }
  for (let i = 1; i <= N_OLD; i++) {
    const tid = 'M' + String(i).padStart(3, '0'), bus = i % 3 === 0 ? 'mb-' + (1 + (i % 50)) : null;
    const claim = { id: 'cl-old-' + tid, incidentId: 'old-' + tid, toldOtherWayAt: Date.now() - (300 + i) * DAY, toldHow: 'before', toldOtherWayBy: null, updatedAt: at,
      accidentAt: Date.now() - (320 + i) * DAY, before: { trackerId: tid, vehicle: bus ? '' : 'ZZ99 OD ' + String(i).padStart(4, '0'), insurer: INSURERS[i % INSURERS.length],
        office: 'Test Office Town', policyNo: 'MPOL-' + tid, driver: 'Test Old Driver ' + i, mode: ['od'], workshop: 'Test Workshop ' + i, stage: STAGES[i % STAGES.length],
        docsPending: ['Test document one', 'Test document two'], lastMailOn: i % 7 === 0 ? null : day(-(10 + i)),
        fileId: 'TestFileId_' + tid + '_abcdef', folderId: 'TestFolderId_' + tid + '_abcdef', by: 'u-imp', at } };
    if (bus) claim.busId = bus;
    if (i % 4) { claim.claimNo = 'TCL/' + i; claim.claimNoBy = 'u-imp'; claim.claimNoAt = at; }
    out.push(['claims', claim]);
    out.push(['claimnotes', { id: 'cn-old-' + tid, claimId: claim.id, incidentId: claim.incidentId, text: 'Test next action ' + tid, lookAgain: i % 8 === 0 ? day(i % 16 === 0 ? 0 : 5) : null,
      from: 'before', by: 'u-imp', at }]);
  }
  out.push(['users', { id: 'u-imp', name: 'Test Importer', role: 'owner' }]);
  out.push(['drivers', { id: 'md-1', name: 'Test Driver', docs: {} }]);
  return out;
}
const SEED = `
import random
rng = random.Random(7)
now = S.now_ms()
fleet = json.loads(${JSON.stringify(JSON.stringify(FLEET))})
rows, rev, k = [], 0, 0
for st, n, pad in fleet:
    for i in range(n):
        if i % 40 == 0: rev += 1
        at = now - rng.randrange(0, 20 * 86400000)
        d = {"id": "%s-%d" % (st[:3], i), "at": at, "updatedAt": at, "busId": "b%d" % rng.randrange(60), "n": "x" * pad}
        rows.append((st, d["id"], json.dumps(d, separators=(",", ":")), at, rev))
with S._lock:
    c = S.db()
    c.executemany("INSERT OR REPLACE INTO records(store,id,data,updatedAt,rev) VALUES(?,?,?,?,?)", rows)
    c.commit(); c.close()
    c = S.db(); rev = S._base_rev(c)
    mine = json.loads(${JSON.stringify(JSON.stringify(claims()))})
    for store, rec in mine:
        rev = S._upsert_record(c, store, rec["id"], rec, now, rev)
    c.commit()
    out["rows"] = c.execute("SELECT COUNT(*) FROM records").fetchone()[0]
    out["old"] = c.execute("SELECT COUNT(*) FROM records WHERE store='claims' AND id LIKE 'cl-old-%'").fetchone()[0]
    out["notes"] = c.execute("SELECT COUNT(*) FROM records WHERE store='claimnotes'").fetchone()[0]
    c.close()`;

/* ---------- the machine ---------- */
function machine() {
  const cpus = os.cpus() || [];
  const name = (process.env.MEASURE_OLDCLAIMS_MACHINE || process.env.COMPUTERNAME || os.hostname()).replace(/[^\x20-\x7e]/g, '').trim();
  return { name: name || 'unnamed machine', cpu: cpus.length ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'unknown CPU', cores: cpus.length || 1,
    ram: (os.totalmem() / 1073741824).toFixed(1), os: os.version() + ' (' + os.release() + ' ' + os.arch() + ')', load: os.loadavg().map((x) => x.toFixed(2)).join(' ') };
}
// The share of all cores in use over `span` ms. Not the load average: Windows reports that as 0 always.
async function busyShare(span) {
  const sum = () => os.cpus().reduce((a, c) => { const t = c.times, all = t.user + t.nice + t.sys + t.idle + t.irq; return [a[0] + all - t.idle, a[1] + all]; }, [0, 0]);
  const a = sum();
  await sleep(span);
  const b = sum();
  return (b[0] - a[0]) / Math.max(1, b[1] - a[1]);
}
// A fixed piece of arithmetic, eight times, the first three let go. It says nothing about speed, only whether the machine holds still.
const STEADY = '(function(){ var out = [], x = 0; for (var r = 0; r < 8; r++) { var t = performance.now(); for (var i = 0; i < 8000000; i++) x += Math.sqrt(i) * 1.0000001;'
  + ' out.push(Math.round((performance.now() - t) * 10) / 10); } window.__sink = x; return out.slice(3); })()';

/* ONE RUN. The clock starts just before App.sheet and stops in the same turn the rows arrive, once their layout has been forced. The
 * rows come in one insert (the sheet paints a whole body), so the first mutation that has any has them all; a run that has fewer than
 * it should is caught by the count, not waited out. What is read after the clock has stopped: the rows, and the height of each of
 * group 4's, less the hairline under it. */
const RUN = `new Promise(function (done) {
  var ROWS = '[data-control="cl-row"]', t0, back, tIn, tLaid, mo, to, over = false;
  if (document.querySelector('[data-sheet]')) { done({ error: 'a sheet was already open' }); return; }
  function finish() {
    if (over) return;
    over = true; mo.disconnect(); clearTimeout(to);
    var list = document.querySelectorAll(ROWS), hs = [], i, titles = 0;
    for (i = 0; i < list.length; i++) {
      if (!list[i].querySelector('.oc-l')) continue;
      hs.push(list[i].offsetHeight - parseFloat(getComputedStyle(list[i]).borderBottomWidth));
      if (list[i].querySelector('.k-row-title').offsetHeight > 30) titles++;
    }
    done({ rows: tLaid - t0, layout: tLaid - tIn, returned: back - t0, drawn: list.length, old: hs.length, heights: hs, wrapped: titles, density: document.documentElement.className });
  }
  function look() {
    if (over || !document.querySelector(ROWS)) return;
    tIn = performance.now();
    var top = Kit.sheet.top();
    void (top ? top.el : document.body).offsetHeight;
    tLaid = performance.now();
    finish();
  }
  mo = new MutationObserver(look);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  to = setTimeout(function () { if (!over) { tIn = tLaid = performance.now(); finish(); } }, 30000);
  t0 = performance.now();
  App.sheet('claims', {});
  back = performance.now();
  look();
})`;

async function main() {
  const m = machine();
  rule();
  line(' Claims: the list\'s first draw with old claims in it (an instrument, with no threshold)');
  rule();
  line(' machine   : ' + m.name + ', ' + m.cpu + ', ' + m.cores + ' logical cores, ' + m.ram + ' GB, load average ' + m.load);
  line('             ' + m.os);
  line(' taken     : ' + new Date().toString());
  if (process.env.MEASURE_OLDCLAIMS_ROOT) line(' served    : ' + ROOT + '   (not this checkout)');
  const own = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-oc-'));
  let browser = null, srv = null;
  const problems = [];
  let measured = 0, taken = 0;
  try {
    browser = await launch({ dir: path.join(own, 'chrome') });
    const dir = path.join(own, 'data');
    fs.mkdirSync(dir);
    srv = new K.Server({ tree: ROOT, port: PORT, dir });
    await srv.start();
    const made = (await srv.py(SEED));
    if (made.err) throw new Error(made.err);
    const [uid, pin] = (await srv.addLogins(['owner'])).owner;
    line(' bed       : ' + (made.rows !== undefined ? made.rows : '?') + ' rows in the server (' + FLEET.reduce((a, f) => a + f[1], 0) + ' of them the fleet\'s, 40,000 GPS events among them), ' + made.old + ' old claims, ' + made.notes + ' notes');
    line('             the draw is ' + N_OPEN + ' open + ' + SHOWN_CLOSED + ' closed + ' + Math.min(N_OLD, OLD_FIRST) + ' old (of ' + N_OLD + ') = ' + Math.min(CAP, N_OPEN + SHOWN_CLOSED + Math.min(N_OLD, OLD_FIRST)) + ' rows' + (THROTTLE > 1 ? '   CPU THROTTLED ' + THROTTLE + 'x (CDP)' : ''));
    line();
    let said = false;
    for (const v of VIEWS) {
      const p = await K.pageOn(await K.device(browser, ORIGIN, { viewport: { width: v.width, height: v.height }, deviceScaleFactor: 1 }));
      await p.goto(ORIGIN + '/next/');
      await K.signIn(p, uid, pin);
      await K.synced(p, 180000);
      if (!said) {
        said = true;
        line(' browser   : ' + await p.evaluate('navigator.userAgent.replace(/^.*(HeadlessChrome|Chrome)\\/([\\d.]+).*$/, "$1 $2")') + ' (GPU off, 1x)');
        line('             *** NOT the office browser unless this is Chrome 109 (the office runs it on Windows 7). ***');
        line();
      }
      line('  ' + v.name.toUpperCase() + ' ' + v.width + ' x ' + v.height);
      let busy = 0, steady = null, why = '';
      for (let i = 0; i < 3; i++) {
        busy = await busyShare(3000);
        steady = await p.evaluate(STEADY);
        why = busy > MAX_BUSY ? pct(busy) + ' of this machine\'s cores were in use over 3 s, above the ' + pct(MAX_BUSY) + ' this measures under'
          : spread(steady) > STEADY_SPREAD ? 'a fixed piece of arithmetic timed five times varied ' + spread(steady).toFixed(1) + 'x (' + steady.join(', ') + ' ms)' : '';
        if (!why) break;
        if (i < 2) await sleep(5000);
      }
      taken++;
      if (why && !FORCE) {
        line('    NOT MEASURED. This machine is too busy to time anything on: ' + why + '.');
        line('    No figures are printed, because none would be believed. Run it again when the machine is quiet, or set');
        line('    MEASURE_OLDCLAIMS_FORCE=1 to take the reading anyway.');
        line();
        continue;
      }
      line('    machine before: ' + pct(busy) + ' of its cores in use; a fixed loop timed 5 times varied ' + spread(steady).toFixed(2) + 'x' + (why ? '   *** TAKEN UNDER LOAD (forced): ' + why + ' ***' : ''));
      const runs = [], shownOld = Math.min(N_OLD, OLD_FIRST), want = Math.min(CAP, N_OPEN + SHOWN_CLOSED + shownOld);
      if (THROTTLE > 1) await p.throttleCpu(THROTTLE);
      for (let i = 1; i <= RUNS; i++) {
        await p.goto(ORIGIN + '/next/');
        await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
        await K.synced(p, 180000);
        await sleep(2000);                           // what follows a sync has run before the clock starts
        const r = await p.evaluate(RUN);
        if (r.error) throw new Error(r.error);
        runs.push(r);
        line('    run ' + i + '   rows ' + ms(r.rows) + '   of which layout ' + ms(r.layout) + '      drew ' + r.drawn + ' rows, ' + r.old + ' in group 4');
        if (r.drawn !== want) problems.push(v.name + ', run ' + i + ': drew ' + r.drawn + ' claim rows, not ' + want);
        if (r.old !== shownOld) problems.push(v.name + ', run ' + i + ': ' + r.old + ' rows in group 4, not ' + shownOld);
        const hs = Array.from(new Set(r.heights)).sort((a, b) => a - b);
        if (hs.length > 1) problems.push(v.name + ', run ' + i + ': group 4 rows are not one height: ' + hs.join(', ') + ' px (' + r.wrapped + ' of ' + r.old + ' have a title of two lines)');
      }
      const sp = spread(runs.map((r) => r.rows));
      line('    the slowest run is ' + sp.toFixed(1) + 'x the fastest' + (sp > DISAGREE ? '.  *** THE RUNS DISAGREE: quote the three, never one. ***' : '') + '; group 4 rows are '
        + Array.from(new Set(runs[0].heights)).join(' and ') + ' px high');
      const best = Math.min.apply(null, runs.map((r) => r.rows));
      line('    against the ' + PLACEHOLDER + ' ms placeholder: ' + (best > PLACEHOLDER ? 'EVEN THE FASTEST RUN IS OVER IT (' + best.toFixed(1) + ' ms), on this machine'
        : runs.filter((r) => r.rows > PLACEHOLDER).length + ' of ' + RUNS + ' runs over it, on this machine'));
      line('    App.sheet itself returned after ' + runs.map((r) => r.returned.toFixed(1)).join(', ') + ' ms' + (runs.every((r) => r.returned < r.rows - 1) ? ' (the rows came later, once the device\'s stores were read)' : ' (the rows were drawn within the call)'));
      line();
      measured++;
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (srv) await srv.stop().catch(() => {});
    try { fs.rmSync(own, { recursive: true, force: true }); } catch (e) { /* the server may still hold its database */ }
  }
  rule();
  line(' WHAT THIS DOES NOT MODEL');
  [
    'The office machine or its browser: Chrome 109 on Windows 7, some of it on a Core 2 Duo. The ratio to this one is unknown.',
    'Painting. The clock stops at a forced layout; the GPU is off and nothing is shown.',
    'Hindi, or a sync landing while the list is drawn.',
    'The fleet\'s real records: its rows are the shape and count of measure-pull.py\'s, not any garage\'s own.',
    'Whether it is fast enough. predeploy-gate.sh\'s 250 ms for 200 desk rows is a placeholder; this does not judge by it.',
  ].forEach((s) => line(' - ' + s));
  rule();
  if (problems.length) {
    line('FAILED: the rows are not the rows this claims to time.');
    problems.forEach((p) => line(' x ' + p));
    return 1;
  }
  line(measured === taken ? 'Every run drew the rows it should, and group 4\'s rows were one height. No threshold asserted.'
    : measured + ' of ' + taken + ' views measured; the rest are NOT MEASURED, which is neither a pass nor a fail.');
  return 0;
}

main().then((code) => { process.exitCode = code; }, (e) => {
  line();
  line('measure-oldclaims: could not take the measurement: ' + ((e && e.message) || e));
  process.exitCode = 2;
});
