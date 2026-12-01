/* Garage Saathi v2 -- round 7, item 0: the layout sweep (evidence/round7-check/ORDER.md, "Measure first" and item 0).
 * Not a check itself (no `test_` prefix). FIFTEEN check files run it, five at each width (360, 1024, 1366): the owner in
 * English, the owner in Hindi, the supervisor in English, the supervisor in Hindi, and the six other logins in both
 * (test_v2_layout_<width>_<part>_browser.js). So a run that fails says which width and which logins, and no one run
 * holds the heavy lock for long: one width's whole sweep held it for minutes, with other sessions' runs waiting (the
 * audit, 28 Nov: "split it, by login, say"). The owner's and the supervisor's are split by language too: each is
 * twice as long as the other six together (157 s and 154 s at 360 against 73 s for the longest of the rest), and in
 * the whole suite the 360 file took 243 to 274 s of the 300 s a file is given.
 *
 * WHAT IT DOES. In a REAL Chrome against the REAL server, on round 6's real-shaped records (test_v2_real_records_browser.js:
 * long names, Hindi names, archived crew, old-style photos, the states the invented fleet does not reach) and the
 * audit's fleet on top of them (v2_layout_fleet.py: 100 buses, 2,400 parts, 110 crew, 300 job cards, 1,500 fills, 600
 * reviews), it signs in as each of the eight logins on a device of its own at the file's width, and visits every
 * screen that login has, every tab, one opened row of each list, and every sheet that login can open (v2_layout_stops.js
 * lists them, with where each comes from in the code), in English and then in Hindi, switched on Me as a person
 * switches it. The sign-in screen is measured before signing in and again after signing out.
 *
 * AT EACH STOP it runs the audit's probe (v2_audit_probe.js, a byte copy of the audit's repro/audit-probe.js) and its
 * own measures (v2_layout_measure.js), and writes down every fault with the width, the language, the login and the
 * stop. A stop with a sheet open measures the sheet. The rules (section 7's row, and the order's items 1 to 4):
 *   overlap   text drawn on top of text (probe `overlaps`)               sidescroll  the page scrolls sideways (`sideScrollPx`)
 *   offright  something runs off the right edge outside a scroller        centre      a one-line row's title > 1 px off its centre
 *   markup    a row that is not the one documented markup                 lines       a two-line row squeezed or sharing a line
 *   heights   one list's one-line rows of two heights                     textout     text outside its own button, tab or tile
 *   under     at the end of the page, a control under the bottom bar      wide        a desk button or search box over its limit,
 *   tabs      a tab strip that hides a tab                                            or a desk sheet that is not a dialog
 *   twice     one action drawn twice (two controls with the same data-act and data)
 *   columns   at desk, one column of a two-column page left blank beside the other
 *   gap       in a sheet, two controls one under the other with less than 4 px between them
 *   toast     a note lying over a control
 *   name      a bus number, a person's name or a part's name cut (item 4's rule: where there is no room, the row
 *             takes a second line), or cut so short that two different ones read the same
 * The probe's `sideScrollPx` is measured against window.innerWidth, and a phone zooms a page wider than itself out
 * to fit, which grows innerWidth with the page: the probe then reads 0 (found by breaking it on purpose, round 7).
 * So `sidescroll` is also measured here against the width this sweep gave the window, and against the zoom itself.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses, keys, wheel turns); the page is only READ from script. Nothing is written
 * on purpose: the sweep opens sheets and closes them with their Close, and never presses Save.
 *
 * Knobs: <PREFIX>_PORT, <PREFIX>_ROOT (an export of another commit: its server and app, with this file, the kit, the
 * stops and the records from here; V2LAYOUT_ROOT says it once for every file), <PREFIX>_ONLY (a login's name: stop
 * after it), V2LAYOUT_LOGINS (a comma list of logins: of the file's, only these), V2LAYOUT_SCREENS (a comma list of
 * screen ids to visit, all when unset: for a short run on one or two screens; the sign-in screen is always measured),
 * V2LAYOUT_LANGS ("en", "hi": of the file's languages, only these), V2LAYOUT_OUT (a folder: every fault of the run as
 * JSON, one file per login, or per login and language where a file measures one), V2LAYOUT_SHOTS (a folder: a screenshot at each stop the stops list names for the
 * owner's before-and-after pictures), V2LAYOUT_CUTS=1 (every cut text at every stop, into the JSON: the note's figures
 * after, not a rule). No PIN is printed or kept: the accounts get random PINs when the server starts
 * (v2_browser_kit.js). Every heavy run goes through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');

const ROUND6 = require('./test_v2_real_records_browser.js');
const { PAGE } = require('./v2_layout_measure.js');
const STOPS = require('./v2_layout_stops.js');
const PROBE = fs.readFileSync(path.join(__dirname, 'v2_audit_probe.js'), 'utf8');
const FLEETPY = path.join(__dirname, 'v2_layout_fleet.py');
const FLEET = '\n# ======== round 7: the audit\'s fleet, on top of round 6\'s records (v2_layout_fleet.py) ========\n'
  + 'exec(compile(open(' + JSON.stringify(FLEETPY) + ', encoding="utf-8").read(), ' + JSON.stringify(FLEETPY) + ', "exec"), dict(globals()))\n';

/* The UI note's limits (docs/v2/plan/round7-desk-layout-ui.md): at desk width a button is as wide as what it holds and
 * no wider than BTN_MAX, a search box no wider than SEARCH_MAX. */
const BTN_MAX = 320;
const SEARCH_MAX = 480;

module.exports = function sweep(o) {
  const PREFIX = o.prefix;
  process.env[PREFIX + '_PORT'] = process.env[PREFIX + '_PORT'] || String(o.port);
  // One knob for every file of the sweep: an export of another commit to serve (a file's own <PREFIX>_ROOT wins).
  if (process.env.V2LAYOUT_ROOT && !process.env[PREFIX + '_ROOT']) process.env[PREFIX + '_ROOT'] = process.env.V2LAYOUT_ROOT;
  const W = o.width, H = o.height;
  /* This file's logins and languages (o.logins, o.langs: all eight, both, when it names none), narrowed by the knobs
   * V2LAYOUT_LOGINS and V2LAYOUT_LANGS for a short run. A file the knobs leave nothing of starts no server. */
  const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);
  const FILE_LANGS = o.langs || ['en', 'hi'];
  const LANGS = process.env.V2LAYOUT_LANGS ? FILE_LANGS.filter((l) => list(process.env.V2LAYOUT_LANGS).indexOf(l) >= 0) : FILE_LANGS;
  const ONLY_LOGINS = list(process.env.V2LAYOUT_LOGINS);
  const logins = STOPS.LOGINS.filter((L) => (!o.logins || o.logins.indexOf(L.key) >= 0)
    && (!ONLY_LOGINS.length || ONLY_LOGINS.indexOf(L.key) >= 0));
  if (!logins.length || !LANGS.length) {
    console.log('NOT RUN  ' + W + 'x' + H + ' ' + (o.logins || ['every login']).join(', ') + ' in ' + FILE_LANGS.join(' and ')
      + ': V2LAYOUT_LOGINS / V2LAYOUT_LANGS leave none of them');
    return;
  }
  const kit = require('./v2_browser_kit.js');
  const K = kit({ prefix: PREFIX, tag: o.tag, root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store', 'u-m2', 'u-d1'],
                  fixture: ROUND6.FIXTURE + FLEET, after: ROUND6.AFTER });
  const { check, device, sleep, fail } = K;
  const OUT = process.env.V2LAYOUT_OUT || '';
  const SHOTS = process.env.V2LAYOUT_SHOTS || '';
  if (OUT) fs.mkdirSync(OUT, { recursive: true });
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  // Evidence only: every cut text at every stop, written into the JSON with the stop (v2_layout_measure.js, opts.cuts).
  const CUTS = !!process.env.V2LAYOUT_CUTS;

  /* ---------- measuring a stop ---------- */
  // The page's measures come after the probe's three; 'pinpad', 'scroll' and 'held' are measured by the stops
  // (v2_layout_stops.js). Round 7 returned added the seven after 'toast' (v2_layout_measure.js says what each holds), and
  // the audit's look at 5b65063 (round 7's branch, 29 Nov) the six after 'scroll': beside2, touch, searchbox, catstack
  // and catname on the page, and held by the stops.
  const RULES = ['overlap', 'sidescroll', 'offright', 'centre', 'markup', 'lines', 'heights', 'textout', 'under', 'wide', 'tabs', 'twice', 'columns', 'name', 'gap', 'toast',
                 'words', 'barslot', 'found', 'inset', 'cut2', 'wrap', 'room', 'hidden', 'pinpad', 'scroll',
                 'beside2', 'touch', 'searchbox', 'catstack', 'catname', 'held'];
  async function measure(t, ctx, stop, opts) {
    opts = opts || {};
    const t0 = Date.now();
    if (ctx.lastAt) ctx.between += t0 - ctx.lastAt;
    // Let a redraw that the press started finish: two frames, then whatever the screen is still drawing.
    await t.eval('new Promise(function(r){ requestAnimationFrame(function(){ requestAnimationFrame(function(){ r(1); }); }); })').catch(() => {});
    await sleep(opts.settle == null ? 60 : opts.settle);
    const raw = await t.eval('(function(){ var p0 = performance.now(); var a = window.__audit ? window.__audit({ max: 8, maxCut: 0 }) : null;'
      + ' var p1 = performance.now(); var l = window.__layout ? window.__layout(' + JSON.stringify({ btnMax: BTN_MAX, searchMax: SEARCH_MAX, atEnd: !!opts.atEnd, cuts: CUTS, found: opts.found || null, foundBox: opts.foundBox || null, shows: opts.shows || null }) + ') : null;'
      + ' if (l && l.facts && l.facts.ms) l.facts.ms.probe = Math.round(p1 - p0); return JSON.stringify({ a: a, l: l }); })()');
    const m = JSON.parse(raw);
    if (!m.a || !m.l) fail('[' + t.tag + '] the probe was not on the page at ' + stop);
    const f = [];
    const add = (rule, list) => { for (const x of list) f.push({ rule, x }); };
    if (m.a.overlapCount) add('overlap', m.a.overlaps);
    if (m.a.sideScrollPx) add('sidescroll', [{ px: m.a.sideScrollPx }]);
    // The probe measures a side scroll against window.innerWidth. A phone zooms a page that is wider than itself out
    // to fit, and then innerWidth grows with the page: the probe reads 0 while the person has a page too wide for the
    // phone, drawn smaller, with every press landing somewhere else. So it is measured here too, against the width
    // this sweep gave the window, and against the zoom itself.
    const v = m.l.facts.view;
    if (!m.a.sideScrollPx && v && (v.sw > W + 1 || (v.scale != null && v.scale < 0.99)))
      add('sidescroll', [{ px: Math.round(v.sw - W), innerWidth: v.iw, scale: v.scale,
        why: 'the page is ' + v.sw + ' px wide in a ' + W + ' px window, and the window grew to ' + v.iw + ' px to hold it' }]);
    if (m.a.offRight.length) add('offright', m.a.offRight);
    for (const r of RULES.slice(3)) if (m.l[r] && m.l[r].length) add(r, m.l[r]);
    ctx.stops++;
    ctx.visited.push({ stop: ctx.lang + ' ' + stop, rows: m.l.rows, facts: m.l.facts });
    ctx.rows += m.l.rows;
    ctx.measuring += Date.now() - t0;
    ctx.lastAt = Date.now();
    for (const x of f) ctx.faults.push({ width: W, lang: ctx.lang, login: ctx.login, stop, rule: x.rule, what: x.x });
    if (SHOTS && opts.shot && ctx.login === 'owner') {      // the owner's, so a before and an after are the same login's
      // A sheet fades in (250 ms, kept under reduced motion): the picture waits for it, or the page shows through the
      // sheet in it. The measures above do not wait: a fade changes no box.
      const OPAQUE = '(function(){ var p = document.querySelectorAll("dialog[open] .ov-panel"); for (var i = 0; i < p.length; i++)'
        + ' if (getComputedStyle(p[i]).opacity !== "1") return false; return true; })()';
      for (let i = 0; i < 40 && !await t.eval(OPAQUE); i++) await sleep(50);
      const png = await t.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SHOTS, W + '-' + ctx.lang + '-' + opts.shot + '.png'), Buffer.from(png.data, 'base64'));
    }
    return m;
  }

  /* The names item 4's rule is about -- "a bus number, a person's name and a part's name are never cut while there is
   * room on the row, and never cut so short that two different ones read the same" -- read once from the server's
   * database (read-only): every bus's number, every crew member's and login's name, every part's name. The page's
   * `name` measure looks for them in text that is cut. */
  let NAMES = null;
  function names() {
    if (NAMES) return NAMES;
    const seen = new Set();
    const add = (v) => { const x = String(v == null ? '' : v).trim(); if (x.length >= 3) seen.add(x); };
    for (const r of K.sql("SELECT data FROM records WHERE store IN ('buses','drivers','parts')")) {
      try { const d = JSON.parse(r[0]); add(d.regNo); add(d.name); } catch (e) { /* a record that is not JSON names nothing */ }
    }
    for (const r of K.sql('SELECT name FROM users')) add(r[0]);
    NAMES = Array.from(seen);
    return NAMES;
  }

  /* ---------- the run, one check per login ---------- */
  function summary(ctx) {
    const by = {};
    for (const x of ctx.faults) (by[x.rule] = by[x.rule] || []).push(x);
    const lines = [];
    // Every rule that has a fault is named, any not in the list included: a summary that left the stops' two rules out
    // said "126 fault(s)" and named 125 of them (round 7, found by breaking the PIN pad on purpose).
    for (const r of RULES.concat(Object.keys(by).filter((k) => RULES.indexOf(k) < 0))) {
      if (!by[r]) continue;
      const stops = {};
      for (const x of by[r]) stops[x.lang + ' ' + x.stop] = (stops[x.lang + ' ' + x.stop] || 0) + 1;
      const first = by[r][0];
      lines.push(r + ': ' + by[r].length + ' at ' + Object.keys(stops).length + ' stop(s), e.g. [' + first.lang + ' ' + first.stop + '] '
        + JSON.stringify(first.what).slice(0, 260));
    }
    return lines;
  }

  /* One check per file, its logins FOUR AT A TIME, each on a device (an origin, a tab) of its own: the suite gives a
   * file 300 s, and the eight one after another took 15 minutes at 1366. Each login's faults stay its own and are
   * written down under its name; one login's trouble does not stop the others. */
  const POOL = Number(process.env.V2LAYOUT_POOL || 4);
  async function oneLogin(L) {
    const ctx = { login: L.key, lang: LANGS[0], faults: [], stops: 0, rows: 0, skipped: [], visited: [], measuring: 0, between: 0, lastAt: 0, began: Date.now() };
    const t = await device(L.key, true);                  // a window of its own: it draws frames while the others work
    await t.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE + '\n;' + PAGE + '\n;window.__names = ' + JSON.stringify(names()) + ';' });
    // The person prefers reduced motion: the app honours it with the same layout and no movement, so a sheet is
    // measured where it stops, as soon as it is open.
    await t.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await t.viewport(W, H);
    const api = { K, t, ctx, W, H, measure: (stop, opts) => measure(t, ctx, stop, opts), uid: L.uid(K) };
    let threw = null;
    try {
      await STOPS.signInScreen(api, L);                    // the sign-in screen, measured on the way in, and signing in
      for (let li = 0; li < LANGS.length; li++) {
        ctx.lang = LANGS[li];
        if (li > 0 || ctx.lang !== 'en') await STOPS.setLang(api, ctx.lang);
        await STOPS.visit(api, L);
      }
      await STOPS.signOut(api, L);                         // and the sign-in screen after signing out
    } catch (e) { threw = String((e && e.message) || e); }
    await t.close();
    // A login measured in one language (the owner's and the supervisor's files) is written under it: "360-owner-en".
    if (OUT) fs.writeFileSync(path.join(OUT, W + '-' + L.key + (LANGS.length === 1 ? '-' + LANGS[0] : '') + '.json'), JSON.stringify({ width: W, height: H, login: L.key, langs: LANGS,
      stops: ctx.stops, rows: ctx.rows, seconds: Math.round((Date.now() - ctx.began) / 1000), visited: ctx.visited,
      skipped: ctx.skipped, threw: threw, faults: ctx.faults }, null, 1));
    return { L, ctx, threw };
  }

  check(W + 'x' + H + ': ' + logins.map((L) => L.key).join(', ') + ' -- every screen, tab, opened row and sheet, in ' + LANGS.join(' and '), async () => {
    const queue = logins.slice(), done = [];
    async function worker() { while (queue.length) done.push(await oneLogin(queue.shift())); }
    await Promise.all(Array.from({ length: Math.min(POOL, queue.length) }, worker));
    const secs = (ms) => (ms / 1000).toFixed(1) + ' s';
    const bad = [];
    for (const L of logins) {
      const r = done.find((x) => x.L === L);
      const c = r.ctx;
      console.log('        ' + L.key + ': ' + c.stops + ' stops, ' + c.rows + ' rows in ' + secs(Date.now() - c.began < 0 ? 0 : c.measuring + c.between)
        + ' (measuring ' + secs(c.measuring) + ')' + (c.skipped.length ? '; not offered: ' + c.skipped.length : '')
        + (r.threw ? '; STOPPED: ' + r.threw.split('\n')[0] : '') + (c.faults.length ? '; ' + c.faults.length + ' fault(s)' : ''));
      if (r.threw) bad.push(L.key + ' stopped: ' + r.threw.split('\n')[0]);
      if (c.faults.length) bad.push(L.key + ', ' + c.faults.length + ' fault(s):\n  ' + summary(c).join('\n  '));
    }
    if (bad.length) fail(bad.join('\n'));
  });
  K.run({ independent: true });
};
