#!/usr/bin/env node
/* The Policies register's first draw: an INSTRUMENT. It measures; it does not judge.
 *
 * WHY THIS EXISTS. insurance-tracker-ui.md 2.4 draws at most 200 rows and calls that cap "the one knob", set against the
 * desk budget Attention's own 200 was set against, and says plainly the draw was not measured there. This measures it, at
 * the fleet the plan was written on (273 bus records) and at three times that (819), so that whether the cap must drop is
 * decided on a figure. (The 273 counted deleted records; 105 are live, insurance-tracker-owner-answers.md 0. So both beds
 * are larger than the fleet, and both fill the cap, which is the case to time.) scripts/measure-v2-rows.sh is the model,
 * its stance included.
 *
 * WHAT IT DOES. The real /v2 on the real server (v2_browser_kit.js: a temp database, random PINs never printed), in the
 * installed Chrome, headless, at 1024 x 768 as the owner at a desk. Four beds, each a server, a database and a browser of
 * its own:
 *     a   273 buses, the plan's shape: 30 with an Insurance paper lapsed months ago and no number, 243 with none
 *     b   273 buses, each with a paper and a policy record, the states mixed and the rows as long as they get: a long
 *         insurer's name, in hand by whom and since when, details missing, dates changed in the old app
 *     c   819 buses, a's shape            d   819 buses, b's shape
 * THREE RUNS a bed, printed in the order taken, never only the best. Each run is a page just opened (a reload, signed in,
 * its copy synced, Today on screen) that has not shown Policies yet: "first draw" means first, so the device's read of
 * the stores is in the figure. Timed in the page:
 *     rows      Router.go('policies') to the rows laid out: they are in the page and #screen's offsetHeight has been read
 *     layout    the part of that which is the forced style and layout, after the rows were in the page
 *     model     Policy.listOf on its own, over the same rows: every bus judged, counted and sorted
 *
 * WHAT IT ASSERTS. NO TIME THRESHOLD, for the reason measure-v2-rows.sh gives.
 *   exit 1   a run drew other than min(200, buses) rows, or a row lacks its shield, its badge or its words, or the bed is
 *            not the one described (its counts): the times would then time something else
 *   exit 2   it cannot run (no Chrome, no python, the server or the page fails)
 *   exit 0   otherwise, INCLUDING when the machine is too busy or will not hold still: that bed then says NOT MEASURED and
 *            prints no figures, which is neither a pass nor a fail
 *
 * Knobs: CHROME_BIN, PYTHON (as the kit's); MEASURE_POLICIES_MACHINE (the name to print);
 * MEASURE_POLICIES_MAX_BUSY (the share of all cores in use over 3 s, above which a bed is refused; default 0.35);
 * MEASURE_POLICIES_FORCE=1 (measure anyway, every bed stamped as taken under load); MEASURE_POLICIES_ROOT (another copy of
 * the tree to serve: how this script is shown to be able to fail).
 *
 * Usage: node scripts/measure-policies.js */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const os = require('os');
const path = require('path');
const REPO = path.resolve(__dirname, '..');

// The kit looks for Chrome where a Mac and Linux keep it; on Windows this names the installed one.
if (process.platform === 'win32' && !process.env.CHROME_BIN) {
  const exe = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((f) => fs.existsSync(f));
  if (exe) process.env.CHROME_BIN = exe;
}
if (process.env.MEASURE_POLICIES_ROOT) process.env.MPOL_ROOT = process.env.MEASURE_POLICIES_ROOT;
const kit = require('../v2_browser_kit.js');

const MAX_BUSY = Number(process.env.MEASURE_POLICIES_MAX_BUSY || 0.35);
const FORCE = process.env.MEASURE_POLICIES_FORCE === '1';
const VIEW = { width: 1024, height: 768 };
const CAP = 200;                                    // UI 2.4: the rows drawn before "Show {n} more"
const RUNS = 3;
const PLACEHOLDER = 250;                            // DECISIONS.md section 9, 200 rows at a desk: said beside the figures, never asserted
const STEADY_SPREAD = 1.5, DISAGREE = 1.5;          // measure-v2-rows.sh's two ratios, with its meanings

const line = (s) => process.stdout.write((s === undefined ? '' : s) + '\n');
const rule = () => line('='.repeat(78));
const ms = (x) => (Math.round(x * 10) / 10).toFixed(1).padStart(7) + ' ms';
const spread = (v) => Math.max.apply(null, v) / Math.max(Math.min.apply(null, v), 0.001);

/* ---------- the beds ---------- */
// Every bus has a fill two days ago, so it is in service however the tracker comes to ask that (owner-answers 1: GPS,
// redBus or a fill in 30 days), and no bus leaves the list.
const COMMON = `
import datetime as _dt
IST, DAY = 19800000, 86400000
_today = (now + IST) // DAY
def ist_midnight(days):
    return (_today + days) * DAY - IST
def ist_day(days):
    return (_dt.date(1970, 1, 1) + _dt.timedelta(days=_today + days)).isoformat()
def bus(bid, reg, docs):
    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 90000,
        "serviceIntervalKm": 10000, "company": "Test Travels", "model": "Volvo 9600 Sleeper", "docs": docs})
    rec("fuel", "fu-" + bid, {"busId": bid, "litres": 200, "cost": 18400, "odometer": 90000, "full": True, "pump": "Test Pump",
        "at": now - 2 * DAY, "by": "u-sup"}, at=now - 2 * DAY)
`;
const bare = (n, lapsed) => COMMON + `
for i in range(1, ${n} + 1):
    old = i <= ${lapsed}
    bus("b-%04d" % i, "XX00 AB %04d" % i, [{"type": "Insurance", "number": "", "expiry": ist_midnight(-(100 + i)), "photo": ""}] if old else [])
`;
// The mix repeats every five buses: lapsed 20 days, lapsed 120 days, 10 days left (urgent), 30 days left, insured. Every
// second record says a day the paper does not, as after a change in the old app.
const mixed = (n) => COMMON + `
NAMES = ["Test National General Insurance Company Limited", "Test Oriental Assurance Company Limited", "Test United General Insurance Company"]
links = {}
for i in range(1, ${n} + 1):
    bid, no = "b-%04d" % i, "TEST/OD/%05d/2026" % i
    left = [-20, -120, 10, 30, 200][i % 5]
    bus(bid, "XX00 AB %04d" % i, [{"type": "Insurance", "number": no, "expiry": ist_midnight(left), "photo": ""}])
    day = left - 3 if i % 2 else left
    rec("policies", "po-%s-%s" % (bid, ist_day(day)), {"kind": "policy", "busId": bid, "number": no, "start": ist_day(day - 364),
        "expiry": ist_day(day), "premium": None, "idv": 1450000, "cover": "comp", "pdf": []})
    if left <= 45:
        rec("policies", "hand-" + bid, {"kind": "hand", "busId": bid, "on": True, "note": "agent asked for quotes"})
    links[no] = "ins-%d" % (i % 3)
rec("meta", "garage", {"key": "garage", "name": "Test Garage", "biz": "Test Garage",
    "insurers": [{"id": "ins-%d" % k, "name": NAMES[k]} for k in range(3)], "policyInsurer": links})
`;
const mixCounts = (n) => {
  const c = { expired: 0, none: 0, soon: 0, insured: 0, offroad: 0 };
  for (let i = 1; i <= n; i++) c[['expired', 'expired', 'soon', 'soon', 'insured'][i % 5]]++;
  return c;
};
const bareCounts = (n, lapsed) => ({ expired: lapsed, none: n - lapsed, soon: 0, insured: 0, offroad: 0 });
const BEDS = [
  { key: 'a', n: 273, title: 'BED A   273 buses, the plan\'s shape', note: '30 papers lapsed months ago, 243 buses with no policy', fixture: bare(273, 30), counts: bareCounts(273, 30) },
  { key: 'b', n: 273, title: 'BED B   273 buses, each with a policy, states mixed', note: 'the longest row text', fixture: mixed(273), counts: mixCounts(273) },
  { key: 'c', n: 819, title: 'BED C   819 buses, the plan\'s shape (3x)', note: '90 papers lapsed months ago, 729 buses with no policy', fixture: bare(819, 90), counts: bareCounts(819, 90) },
  { key: 'd', n: 819, title: 'BED D   819 buses, each with a policy, states mixed (3x)', note: 'the longest row text', fixture: mixed(819), counts: mixCounts(819) },
];

/* ---------- the machine ---------- */
function machine() {
  const cpus = os.cpus() || [];
  const name = (process.env.MEASURE_POLICIES_MACHINE || process.env.COMPUTERNAME || os.hostname()).replace(/[^\x20-\x7e]/g, '').trim();
  return { name: name || 'unnamed machine', cpu: cpus.length ? cpus[0].model.replace(/\s+/g, ' ').trim() : 'unknown CPU', cores: cpus.length || 1,
           ram: (os.totalmem() / 1073741824).toFixed(1), os: os.version() + ' (' + os.release() + ' ' + os.arch() + ')' };
}
// The share of all cores in use over `span` ms. Not the load average measure-v2-rows.sh reads: Windows reports that as 0
// always, so a busy Windows machine would look idle to it.
async function busyShare(span) {
  const sum = () => os.cpus().reduce((a, c) => { const t = c.times, all = t.user + t.nice + t.sys + t.idle + t.irq; return [a[0] + all - t.idle, a[1] + all]; }, [0, 0]);
  const a = sum();
  await new Promise((r) => setTimeout(r, span));
  const b = sum();
  return (b[0] - a[0]) / Math.max(1, b[1] - a[1]);
}
const pct = (x) => Math.round(x * 100) + '%';

/* ---------- in the page ---------- */
// gallery.html's probe: a fixed piece of arithmetic, eight times, the first three let go. It says nothing about speed.
const STEADY = '(function(){ var out = [], x = 0; for (var r = 0; r < 8; r++) { var t = performance.now(); for (var i = 0; i < 8000000; i++) x += Math.sqrt(i) * 1.0000001;'
  + ' out.push(Math.round((performance.now() - t) * 10) / 10); } window.__sink = x; return out.slice(3); })()';

/* ONE RUN. The clock starts just before Router.go and stops in the same turn the rows arrive, once their layout has been
 * forced. The rows come in one insert (UI 2.4), so the first mutation that has any has them all; a run that has fewer
 * than it should is caught by the count, not waited out. */
const RUN = `new Promise(function (done) {
  var ROWS = '#screen button.po-row', t0, back, tIn, tLaid, mo, to, over = false;
  if (document.querySelector(ROWS)) { done({ error: 'Policies was already on screen' }); return; }
  function finish() {
    if (over) return;
    over = true; mo.disconnect(); clearTimeout(to);
    var list = document.querySelectorAll(ROWS), miss = { shield: 0, badge: 0, sub: 0 }, i;
    for (i = 0; i < list.length; i++) {
      var mark = list[i].querySelector('.lead svg path'), b = list[i].querySelector('.act .badge'), s = list[i].querySelector('.txt .sub');
      if (!mark || mark.getAttribute('d') !== ICONS.shield) miss.shield++;
      if (!b || !b.textContent.trim()) miss.badge++;
      if (!s || !s.textContent.trim()) miss.sub++;
    }
    var out = { rows: tLaid - t0, layout: tLaid - tIn, returned: back - t0, drawn: list.length, miss: miss, density: Boot.density(), longest: 0,
                counts: null, model: null };
    for (i = 0; i < list.length; i++) out.longest = Math.max(out.longest, list[i].textContent.length);
    var m = Shell.model('policies', null), read = function (k) { return m.cache[k] || []; };
    var p0 = performance.now(), l = Policy.listOf(read, Date.now());
    out.model = performance.now() - p0;
    out.counts = l.counts;
    done(out);
  }
  function look() {
    if (over || !document.querySelector(ROWS)) return;
    tIn = performance.now();
    void document.getElementById('screen').offsetHeight;
    tLaid = performance.now();
    finish();
  }
  mo = new MutationObserver(look);
  mo.observe(document.documentElement, { childList: true, subtree: true });
  to = setTimeout(function () { if (!over) { tIn = tLaid = performance.now(); finish(); } }, 20000);
  t0 = performance.now();
  Router.go('policies');
  back = performance.now();
  look();
})`;

/* ---------- one bed ---------- */
async function bed(b, said) {
  const K = kit({ prefix: 'MPOL', tag: 'mpol' + b.key, root: REPO, pinUsers: ['u-owner'], window: VIEW.width + ',' + VIEW.height, fixture: b.fixture });
  try {
    const srv = await K.startServer();
    if (srv.info.refused && srv.info.refused.length) throw new Error('the server refused ' + srv.info.refused.length + ' of the bed\'s records: ' + JSON.stringify(srv.info.refused.slice(0, 2)));
    const t = await K.device('owner');
    await t.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Kolkata' });
    await t.viewport(VIEW.width, VIEW.height);
    await K.signIn(t, 'owner', 'u-owner');
    if (!said.browser) { said.browser = await t.eval('navigator.userAgent.replace(/^.*(HeadlessChrome|Chrome)\\/([\\d.]+).*$/, "$1 $2")'); line(' browser   : ' + said.browser + ' (GPU off, ' + VIEW.width + 'x' + VIEW.height + ' at 1x)'); line('             *** NOT the office browser: the office runs Chrome 109 on Windows 7. ***'); line(); }

    const settle = async () => {
      await t.eval('Router.go("today")');
      await t.reload();
      await t.waitFor(K.SIGNED_IN('u-owner'), 30000, 'signed in again');
      await t.waitFor(K.SYNCED, 120000, 'the copy synced');
      await t.waitFor('Router.current().id === "today" && !!document.querySelector("#screen > *") && !document.querySelector("#screen .skeleton")', 30000, 'Today on screen');
      await K.sleep(2000);                          // what follows a sync has run before the clock starts
    };
    await settle();
    line('  ' + b.title);
    line('  (' + b.note + ')');
    let busy = 0, steady = null, why = '';
    for (let i = 0; i < 3; i++) {
      busy = await busyShare(3000);
      steady = await t.eval(STEADY);
      why = busy > MAX_BUSY ? pct(busy) + ' of this machine\'s cores were in use over 3 s, above the ' + pct(MAX_BUSY) + ' this measures under'
        : spread(steady) > STEADY_SPREAD ? 'a fixed piece of arithmetic timed five times varied ' + spread(steady).toFixed(1) + 'x (' + steady.join(', ') + ' ms)' : '';
      if (!why) break;
      if (i < 2) await K.sleep(5000);
    }
    if (why && !FORCE) {
      line('    NOT MEASURED. This machine is too busy to time anything on: ' + why + '.');
      line('    No figures are printed, because none would be believed. Run it again when the machine is quiet, or set');
      line('    MEASURE_POLICIES_FORCE=1 to take the reading anyway.');
      line();
      return { problems: [], measured: false };
    }
    line('    machine before: ' + pct(busy) + ' of its cores in use; a fixed loop timed 5 times varied ' + spread(steady).toFixed(2) + 'x' + (why ? '   *** TAKEN UNDER LOAD (forced): ' + why + ' ***' : ''));

    const runs = [], problems = [], want = Math.min(CAP, b.n);
    for (let i = 1; i <= RUNS; i++) {
      if (i > 1) await settle();
      const r = await t.eval(RUN);
      if (r.error) throw new Error(r.error);
      runs.push(r);
      line('    run ' + i + '   rows ' + ms(r.rows) + '   of which layout ' + ms(r.layout) + '      model (listOf) ' + ms(r.model) + '   drew ' + r.drawn + ' rows');
      if (r.density !== 'desk') throw new Error('the page drew itself as a ' + r.density + ', not a desk');
      if (r.drawn !== want) problems.push(b.title + ', run ' + i + ': drew ' + r.drawn + ' rows, not ' + want);
      const lacks = Object.keys(r.miss).filter((k) => r.miss[k]).map((k) => r.miss[k] + ' without ' + (k === 'sub' ? 'their words' : 'a ' + k));
      if (lacks.length) problems.push(b.title + ', run ' + i + ': of ' + r.drawn + ' rows, ' + lacks.join(', '));
      if (JSON.stringify(r.counts) !== JSON.stringify(b.counts)) problems.push(b.title + ', run ' + i + ': its counts are ' + JSON.stringify(r.counts) + ', not ' + JSON.stringify(b.counts));
    }
    const sp = spread(runs.map((r) => r.rows));
    line('    the slowest run is ' + sp.toFixed(1) + 'x the fastest' + (sp > DISAGREE ? '.  *** THE RUNS DISAGREE: quote the three, never one. ***' : '')
      + '; the longest row holds ' + Math.max.apply(null, runs.map((r) => r.longest)) + ' characters');
    const best = Math.min.apply(null, runs.map((r) => r.rows));
    line('    against the ' + PLACEHOLDER + ' ms placeholder: ' + (best > PLACEHOLDER ? 'EVEN THE FASTEST RUN IS OVER IT (' + best.toFixed(1) + ' ms), on this machine'
      : runs.filter((r) => r.rows > PLACEHOLDER).length + ' of ' + RUNS + ' runs over it, on this machine'));
    line('    Router.go itself returned after ' + runs.map((r) => r.returned.toFixed(1)).join(', ') + ' ms' + (runs.every((r) => r.returned < r.rows - 1) ? ' (the rows came later, once the device\'s stores were read)' : ''));
    line();
    return { problems, measured: true };
  } finally {
    await K.closeBrowser().catch(() => {});
    await K.stopServer().catch(() => {});
    try { fs.rmSync(K.DATA, { recursive: true, force: true }); } catch (e) { /* the server may still hold its database */ }
  }
}

async function main() {
  const m = machine(), said = {};
  rule();
  line(' Policies: the register\'s first draw (an instrument, with no threshold)');
  rule();
  line(' machine   : ' + m.name + ', ' + m.cpu + ', ' + m.cores + ' logical cores, ' + m.ram + ' GB');
  line('             ' + m.os);
  line(' taken     : ' + new Date().toString());
  if (process.env.MPOL_ROOT) line(' served    : ' + path.resolve(process.env.MPOL_ROOT) + '   (not this checkout)');
  const problems = [];
  let measured = 0;
  for (const b of BEDS) {
    const r = await bed(b, said);
    problems.push.apply(problems, r.problems);
    if (r.measured) measured++;
  }
  rule();
  line(' WHAT THIS DOES NOT MODEL');
  [
    'The office machine or its browser: Chrome 109 on Windows 7, some of it on a Core 2 Duo. The ratio to this one is unknown.',
    'Painting. The clock stops at a forced layout; the GPU is off and nothing is shown.',
    'A phone, Hindi, or a sync landing while the list is drawn.',
    'Whether it is fast enough. DECISIONS.md section 9\'s 250 ms for 200 desk rows is a placeholder; this does not judge by it.',
  ].forEach((s) => line(' - ' + s));
  rule();
  if (problems.length) {
    line('FAILED: the rows are not the rows this claims to time.');
    problems.forEach((p) => line(' x ' + p));
    return 1;
  }
  line(measured === BEDS.length ? 'Every run drew the rows it should, each with its shield, badge and words. No threshold asserted.'
    : measured + ' of ' + BEDS.length + ' beds measured; the rest are NOT MEASURED, which is neither a pass nor a fail.');
  return 0;
}

main().then((code) => { process.exitCode = code; }, (e) => {
  line();
  line('measure-policies: could not take the measurement: ' + ((e && e.message) || e));
  process.exitCode = 2;
});
