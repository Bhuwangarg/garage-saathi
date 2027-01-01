/* Tests for v2's boot, device cache, retention and script order.
 * Run: node test_v2_boot.js
 *
 * At the repo ROOT and not in v2/, because run-tests.py auto-discovers test_*.js
 * at the root only and does not recurse: a test in v2/ would never run, and a
 * test nobody runs is not a test.
 *
 * Four of the cases here guard things that are invisible when they are right:
 *
 *   - the retention table, because a store with no row is never pruned and that
 *     is a bug whose first symptom arrives after a year;
 *   - the ABSENCE of the callback that counted discarded local edits, because an
 *     absence is the one kind of defect nothing else notices coming back;
 *   - the script order, because these are classic scripts declaring top-level
 *     `const`s and a file above its dependency is one console error and a blank
 *     page;
 *   - index.html's list and sw.js's precache list being THE SAME LIST, because a
 *     file served but not precached works perfectly until the yard is offline.
 */
process.env.TZ = process.env.TZ || 'UTC';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = path.join(ROOT, 'v2');
const read = (p) => fs.readFileSync(path.join(V2, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(V2, p));

let fails = 0;
function check(name, cond) { console.log((cond ? '  ok  ' : ' FAIL ') + name); if (!cond) fails++; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DAY = 86400000;

/* ===== The declared load order =========================================== */

/* The canonical dependency order. THIS is the contract; v2/index.html is the
 * implementation of it, and sw.js's precache is the same list again.
 *
 * Entries not yet on disk are listed at the position their dependencies put
 * them, so the slice that lands one has somewhere to put it rather than a
 * guess. The comparisons below filter this list to what exists, which is what
 * makes a landed-but-unwired file red rather than invisible.
 *
 * SCREENS_SLOT is where v2/screens/*.js go: after shell.js, so Router and the
 * ui builders have declared themselves, and BEFORE boot.js, because a screen
 * registers itself at load and boot.js is the only script that calls anything.
 * (The brief's order block prints the screens below boot.js and says in the
 * next sentence that boot.js is last; both cannot hold, and "boot.js is last"
 * is the one with a reason attached — a screen that registers after the first
 * mount is a blank body.) */
const SCREENS_SLOT = '<screens>';
const ORDER = [
  'ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/overlay.js', 'ui/photos.js',
  /* CHANGED ON PURPOSE, round 3 (27 Nov 2026): the one type-to-search picker (order item 3), a ui/ builder like
   * photos.js, used by the Job card and by Store and meant for every list of more than about ten (audit D4). */
  'ui/picker.js',
  /* The outside-repair gate-pass sheets: markup around an icon, a word, a photo
   * capture and a sheet, so they follow all four. Reached from the Job card AND
   * from a piece on Fuel & tyres, which is why they are a ui/ builder and not
   * jobcard.js (docs/v2/plan/outside-repair-frontend-slices.md, slice OR2). */
  'ui/passes.js',
  'ui/nav.js',
  'db.js', 'sync.js', 'pullapply.js', 'night.js',
  /* outside.js is pure, like the three above it: rows and `now` go in, a number
   * or a boolean comes out. The away days, the close gate, the pass number and
   * the 14-day threshold, each one expression in one place (slice OR1). */
  'fmt.js', 'odo.js', 'cost.js', 'outside.js',
  /* CHANGED ON PURPOSE, round 6 (item 11; the audit's D11): seats.js, pure like the four above it, is who sits on
   * which seat, read in one place by every screen that names a driver; the screens call it, so it comes before them. */
  'seats.js',
  /* CHANGED ON PURPOSE, round 6b (items 1, 3 to 5): crewrv.js holds the server's crew-review answer for the page
   * (GET /crew/reviews). It reads Sync at CALL time and the screens read it, so it comes after sync.js and before
   * them; at load it declares `CrewRv` and nothing else, so it has no entry in DEPS (as passes.js has none). */
  'crewrv.js',
  'caps.js', 'router.js',
  /* CHANGED ON PURPOSE, round 5 (27 Nov 2026): the trail -- Back, reload and scroll on the tab's own history
   * (audit D7; docs/v2/plan/round5-back-and-sheets-ui.md). It listens to the router, so it comes after it, and the
   * frame and boot call it, so it comes before them. */
  'history.js',
  'cache.js',
  /* CHANGED ON PURPOSE, insurance-tracker (15 Dec 2026): the rules and the writes of a claim and of a policy, moved out
   * of the two sheet files so that Saathi Next can load them. Data modules: each resolves its neighbours at call time
   * and at load declares one name, so neither has an entry in DEPS. */
  'claimrules.js', 'insure.js',
  /* CHANGED ON PURPOSE, insurance-claim-mail (5 Dec 2026): the claim's sheets -- the claim, "told another way" and
   * the insurers -- reached from People, Attention, a bus's page and Me, so a ui/ builder like passes.js and not a
   * screen. At load it takes its rules from ClaimRules, registers its words and declares `Claim`.
   * CHANGED ON PURPOSE, insurance-tracker (15 Dec 2026): it stood after ui/passes.js, and follows its rules now. */
  'ui/claims.js',
  /* CHANGED ON PURPOSE, insurance-tracker (15 Dec 2026): the policy sheets (insurance-tracker-frontend-slices.md
   * section 4). At load it takes its rules from Insure; it calls Claim.* for its words at call time. */
  'ui/policy.js',
  'shell.js',
  /* The login, which is NOT a screen and is deliberately not in screens/: it
   * must be reachable holding no capability, so it can never appear in
   * Caps.SCREENS -- the list SCREENS_SLOT is checked against. It sits with the
   * frame rather than inside the slot so the thirteen stay contiguous. */
  'login.js',
  SCREENS_SLOT,
  'boot.js',
];

// The stylesheets. Order is free between them (every selector is [data-v2]
// scoped and none of them overrides another), so this is a SET check.
const STYLES = ['ui/tokens.css', 'ui/components.css', 'ui/screens.css', 'ui/login.css',
                'ui/shell.css',
                // One per screen slice. This list is a SET CHECK in both directions:
                // a stylesheet linked but not named here fails, and one named but not
                // linked fails too -- which is what caught all seven screens arriving
                // on disk wired to nothing.
                'ui/today.css', 'ui/attention.css', 'ui/work.css', 'ui/duty.css', 'ui/gate.css',
                'ui/buses.css', 'ui/fuel.css', 'ui/money.css', 'ui/people.css', 'ui/reviews.css',
                // CHANGED ON PURPOSE, insurance-claim-mail: the claim's sheets' own stylesheet (v2/ui/claims.js).
                'ui/claims.css',
                // CHANGED ON PURPOSE, insurance-tracker: the Policies register, the walk and the policy sheets.
                'ui/insurance.css',
                'ui/store.css', 'ui/me.css',
                // The Saathi design system (docs/v2/plan/saathi-design-ui.md), linked last.
                'ui/saathi.css'];

/* What must already have run when a file runs. Not "what it imports" — there are
 * no imports — but what has to have declared itself before this file's own
 * declarations are usable by anything.
 *
 * Every v2 module resolves its neighbours at CALL time (v2/night.js's db(),
 * v2/router.js's caps(), v2/boot.js's pick()), which is deliberate and is why a
 * single ordering mistake is recoverable instead of fatal. It also means a wrong
 * order does NOT throw at load: that is exactly why this table exists and is
 * checked statically as well as at load. The brief asks that swapping any
 * adjacent pair throw; it cannot, without introducing the load-time coupling the
 * codebase spent effort removing, so the swap is caught here instead. */
const DEPS = {
  // The claim's sheets take the rules by name as they load, and register their words.
  'ui/claims.js': ['ui/words.js', 'claimrules.js'],
  /* insurance-tracker: the policy sheets build on the photo viewer, the overlay, the claim's words and their own rules. */
  'ui/policy.js': ['ui/icons.js', 'ui/words.js', 'ui/overlay.js', 'ui/photos.js', 'insure.js', 'ui/claims.js'],
  'ui/states.js': ['ui/icons.js'],
  'ui/overlay.js': ['ui/icons.js'],
  'ui/photos.js': ['ui/icons.js'],
  /* `ui/passes.js` has NO entry here, deliberately. It builds markup around an
   * icon and a word, puts a photo capture cell in it and hands the result to
   * V2.openSheet — but every one of those, `Outside` included, is resolved at
   * CALL time (`root.icon`, `root.w`, `root.photoGrid`, `root.V2`), the way
   * night.js resolves `DB`. At LOAD it declares `Passes` and adds two document
   * listeners, and nothing else, so no load order can break it and a swap of it
   * against a neighbour cannot be caught by the mutation check below. Claiming
   * the dependency anyway made that check red with nothing wrong in the code,
   * which is a check asserting a falsehood rather than a bug. Its PLACE in the
   * document is still pinned, by ORDER above and the entry-for-entry comparison
   * against index.html — not by this table.
   */
  'ui/nav.js': ['ui/icons.js', 'ui/words.js'],
  // Round 3: it registers its words with W as it loads (and draws its marks at call time).
  'ui/picker.js': ['ui/words.js'],
  'sync.js': ['db.js'],
  'pullapply.js': ['db.js'],
  'night.js': ['db.js'],
  'router.js': ['caps.js'],
  // Round 5: it hears the router's moves and the overlay's sheets (both resolved at start(), from boot).
  'history.js': ['router.js', 'ui/overlay.js'],
  'cache.js': ['db.js'],
  'shell.js': ['ui/icons.js', 'ui/states.js', 'caps.js', 'router.js', 'cache.js'],
  // The login draws with the ui builders, authenticates through Sync and asks
  // the frame for its own re-mount. It needs NEITHER caps.js nor router.js --
  // it registers with no route and reads no capability -- and not boot.js
  // either, which loads after it and is resolved at call time.
  'login.js': ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'sync.js', 'shell.js'],
  'boot.js': ['db.js', 'sync.js', 'pullapply.js', 'caps.js', 'router.js', 'cache.js'],
};

/* The global names a file declares, read OUT OF THE FILE rather than from a
 * table here. A table would be a second place to forget, and the first time a
 * slice named its export something else this suite would have gone green on a
 * file it never actually loaded.
 *
 * `=(?!=)` IS LOAD-BEARING AND WAS MISSING. Every v2 module resolves a
 * neighbour by testing for it — `typeof root.icon === 'function'` — and an
 * assignment pattern that stops at the first `=` reads the `===` in that test
 * as one. So shell.js was credited with DECLARING `icon`, `skeleton`,
 * `emptyState`, `errorState`, `offlineState`, `nav` and `getComputedStyle`,
 * all seven of which it only ever READS. Six of those seven are declared
 * earlier in the order by ui/icons.js and ui/states.js, so the swap check
 * below — which asks whether ANY of a dependency's names was already defined —
 * found one and reported the swap as fine. Any new dependency edge onto
 * shell.js was therefore untestable, and the existing cache.js <-> shell.js
 * edge was one such `typeof` line in cache.js away from going quiet too.
 * Strengthened here rather than worked around in the load order. */
function providedBy(src) {
  const names = new Set();
  const pats = [
    /\broot\.([A-Za-z][A-Za-z0-9]*)\s*=(?!=)\s*/g,
    /\bwindow\.([A-Za-z][A-Za-z0-9]*)\s*=(?!=)\s*/g,
    /^const ([A-Z][A-Za-z0-9]*) = [{(]/gm,
  ];
  for (const re of pats) { let m; while ((m = re.exec(src))) names.add(m[1]); }
  return [...names];
}

/* ===== A stub window ====================================================== */

/* Deliberately thin: a stub that answered everything would let a module that
 * touches the DOM at load pass here and fail in a browser. Nothing in v2 may
 * do more than declare at load, and this is the shape that proves it.
 *
 * getElementById returns null, which is also what keeps boot.js from booting:
 * it starts only when there is an #app to mount into. */
function stubWindow(extra) {
  const w = Object.assign({
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', origin: 'http://localhost', pathname: '/v2/' },
    document: {
      documentElement: { dataset: {}, style: {}, setAttribute() {}, getAttribute() { return null; } },
      addEventListener() {}, getElementById() { return null; },
      querySelector() { return null; }, querySelectorAll() { return []; },
      createElement() { return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }; },
      head: { appendChild() {} }, body: null,
    },
    addEventListener() {}, removeEventListener() {},
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    localStorage: { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; },
                    setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    indexedDB: { open() { return { addEventListener() {} }; } },
    fetch: () => Promise.reject(new Error('no network in this suite')),
    requestAnimationFrame: (f) => setTimeout(f, 0),
    console,
  }, extra || {});
  w.window = w; w.self = w;
  return vm.createContext(w);
}

function runFile(ctx, rel) { vm.runInContext(read(rel), ctx, { filename: 'v2/' + rel }); }

/* ===== index.html and sw.js, as lists ==================================== */

const HTML = read('index.html');
const SW = read('sw.js');

const htmlScripts = [...HTML.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
const htmlStyles = [...HTML.matchAll(/<link\s+rel="stylesheet"\s+href="([^"]+)"/g)].map((m) => m[1]);
const swShell = (() => {
  const m = SW.match(/const SHELL = \[([\s\S]*?)\];/);
  if (!m) return null;
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
})();

const screensOnDisk = fs.existsSync(path.join(V2, 'screens'))
  ? fs.readdirSync(path.join(V2, 'screens')).filter((f) => f.endsWith('.js')).sort().map((f) => 'screens/' + f)
  : [];

// ORDER, with the screens slot expanded, filtered to what is on disk. This is
// what index.html must say, exactly and in this sequence.
const expectedScripts = ORDER
  .reduce((acc, e) => acc.concat(e === SCREENS_SLOT ? screensOnDisk : [e]), [])
  .filter(exists);

async function main() {
  /* ---- 1. retention ----------------------------------------------------- */

  const CacheSrc = read('cache.js');
  const cctx = stubWindow();
  const fdb = fakeDB();
  cctx.DB = fdb;
  cctx.S = { user: null, route: null, stack: [], cache: {} };
  runFile(cctx, 'cache.js');
  const Cache = cctx.Cache;

  const T = Cache.LOCAL_HISTORY_DAYS;
  const WANT = { gpsevents: 60, triplog: 150, stockmoves: 210, usage: 120,
                 audits: 395, dutylog: 395, nightlist: 395, hazri: 100 };
  check('LOCAL_HISTORY_DAYS holds all eight rows and nothing else',
        Object.keys(T).sort().join() === Object.keys(WANT).sort().join());
  check('…every window is the server\'s send window plus 30 days',
        Object.keys(WANT).every((k) => T[k] === WANT[k]));
  // Named on its own: this is the row v2 did not have at all, and 365 here would
  // delete rows the next pull puts straight back, every night, for ever.
  check('…and nightlist is 395, not the server\'s 365', T.nightlist === 395);

  const now = Date.now();
  fdb.seed('nightlist', [
    { id: 'nl-old', at: now - 400 * DAY },
    { id: 'nl-edge', at: now - 390 * DAY },
    { id: 'nl-mid', at: now - 370 * DAY },      // inside 395, outside the server's 365
  ]);
  const dropped = await Cache.prune();
  const left = fdb.ids('nightlist');
  check('prune() drops a 400-day-old nightlist row', dropped === 1 && left.indexOf('nl-old') < 0);
  check('…keeps the 390-day-old one', left.indexOf('nl-edge') >= 0);
  check('…and keeps a 370-day-old one, which pruning on 365 would not',
        left.indexOf('nl-mid') >= 0);

  // Housekeeping, not a transaction: a store that throws must not take the rest
  // of the table down with it.
  fdb.failOn('audits');
  fdb.seed('dutylog', [{ id: 'd1', at: now - 400 * DAY }]);
  const dropped2 = await Cache.prune();
  check('a store that fails to prune is skipped, not fatal',
        dropped2 === 1 && fdb.ids('dutylog').length === 0);
  fdb.failOn(null);

  /* ---- 2. one getAll per store ----------------------------------------- */

  fdb.seed('buses', [{ id: 'b1', updatedAt: now }]);
  fdb.seed('parts', [{ id: 'p1', updatedAt: now }]);
  fdb.resetReads();
  await Cache.load(['buses', 'parts']);
  await Cache.load(['buses', 'parts']);
  check('Cache.load twice with no write between does ONE getAll per store',
        fdb.reads('buses') === 1 && fdb.reads('parts') === 1);
  check('…and Cache.reads() reports the same count', Cache.reads() >= 2);
  check('…the rows are in S.cache', cctx.S.cache.buses.length === 1);

  const held = cctx.S.cache.buses;
  await Cache.load(['buses']);
  check('a clean store is not even re-read, so the array identity survives',
        cctx.S.cache.buses === held);

  fdb.put('buses', { id: 'b2', updatedAt: now + 1 });    // marks it dirty
  await Cache.load(['buses', 'parts']);
  check('a written store IS re-read on the next load',
        fdb.reads('buses') === 2 && cctx.S.cache.buses.length === 2);
  check('…and the store nobody wrote is not', fdb.reads('parts') === 1);

  /* ---- 3. the callback that must not be wired -------------------------- */

  const BootSrc = read('boot.js');
  // The forbidden name is assembled rather than written, so this file can say
  // which name it is checking for without the check tripping on itself.
  const FORBIDDEN = 'on' + 'Conflict';
  check('boot.js wires no ' + FORBIDDEN + ' — it can no longer fire at all',
        BootSrc.indexOf(FORBIDDEN) < 0);
  check('…and neither does cache.js', CacheSrc.indexOf(FORBIDDEN) < 0);

  const booted = await bootWith({});
  const opts = booted.syncOpts;
  check('Sync.start is wired', !!opts);
  check('…with onRefused, which is what replaced it', typeof opts.onRefused === 'function');
  check('…and onStatus, onApplied, onStoreFail',
        typeof opts.onStatus === 'function' && typeof opts.onApplied === 'function'
        && typeof opts.onStoreFail === 'function');
  /* FIVE since 23 Nov 2026, deliberately: onNoSession is how a person signed in on
   * the PIN this device keeps, with no session, gets one once the server answers
   * (review gap 1, STAGE-1-CHECK.md). The list stays exact, so a sixth -- or the
   * forbidden one above coming back under any name -- still turns this red. */
  check('…and onNoSession, which gets a session for a sign-in on the kept PIN',
        typeof opts.onNoSession === 'function');
  /* CHANGED ON PURPOSE, round 3 returned (27 Nov 2026): SIX, deliberately. onPhotos is how the person is told,
   * once, that this phone will not keep more photos waiting to be sent, and the tile of a photo the server will never
   * take says so (v2/sync.js savePhotoQ, refusePhoto); still an exact list. */
  check('…and onPhotos, which says once that the phone will not keep more photos waiting, and draws a refused one',
        typeof opts.onPhotos === 'function');
  check('…and exactly those six, no seventh callback',
        Object.keys(opts).sort().join() === 'onApplied,onNoSession,onPhotos,onRefused,onStatus,onStoreFail');

  /* Round 3, returned twice (RETURN-ORDER-2, small thing 1): a photo sent puts its link on the card in this device's
   * database, and the screen draws from S.cache. So 'sent' reads the stores again before it draws: a redraw from the
   * memory alone drew the bytes again, and the tile said "Sending" until something else drew the card. */
  const sentB = await bootWith({ cacheLoad: (S) => { S.cache = Object.assign({}, S.cache, { jobcards: [{ id: 'j1', updatedAt: 2 }] }); } });
  const sentLoads = sentB.loads(), sentMounts = sentB.mounted.length;
  sentB.syncOpts.onPhotos('sent');
  await new Promise((r) => setTimeout(r, 400));
  check('a photo sent: the stores are read again, then the screen is drawn',
        sentB.loads() > sentLoads && sentB.mounted.length > sentMounts);

  /* Round 3, returned a third time (RETURN-ORDER-3, small thing 1): a photo refused after it was made small again is
   * not the one the screen holds in memory, so 'refused' reads the stores too, and draws whatever the read finds. */
  const refB = await bootWith({});
  const refLoads = refB.loads(), refMounts = refB.mounted.length;
  refB.syncOpts.onPhotos('refused');
  await new Promise((r) => setTimeout(r, 400));
  check('a photo refused: the stores are read again, and the screen is drawn even when nothing moved',
        refB.loads() > refLoads && refB.mounted.length > refMounts);

  /* ---- 4. density ------------------------------------------------------- */

  // Both clauses, each for a reason: width alone puts a desk rail on a tablet in
  // landscape (also 1024x768, held in two hands); pointer alone puts 32px rows
  // on a 1366x768 touchscreen laptop.
  check('1024 + fine  => desk', (await densityFor(1024, 'fine')) === 'desk');
  check('1024 + coarse => yard (a tablet in landscape)', (await densityFor(1024, 'coarse')) === 'yard');
  check('1023 + fine   => yard', (await densityFor(1023, 'fine')) === 'yard');
  check('no matchMedia at all => yard, the safe failure',
        (await densityFor(null, null)) === 'yard');

  const d = await bootWith({ width: 1024, pointer: 'fine' });
  check('boot installs exactly one resize listener',
        d.listeners.filter((l) => l[0] === 'resize').length === 1);
  check('…and it set data-density on <html>', d.densityAttr === 'desk');

  const before = d.evals();
  const fire = d.listeners.find((l) => l[0] === 'resize')[1];
  for (let i = 0; i < 12; i++) fire();
  check('twelve resizes inside the window evaluate nothing yet', d.evals() === before);
  await sleep(400);
  check('…and exactly one evaluation lands after the 250 ms debounce',
        d.evals() === before + 1);

  /* ---- 5. the replica, from one place ---------------------------------- */

  const r1 = await bootWith({ info: { lastRev: 10, tableMax: 40, notStored: 0 } });
  check('Boot.replica() reports behind from Sync.info and PullApply',
        r1.Boot.replica().behind === 30 && r1.Boot.replica().complete === false);
  const r2 = await bootWith({ info: { lastRev: 40, tableMax: 40, notStored: 0 } });
  check('…and complete only when caught up with nothing skipped',
        r2.Boot.replica().complete === true);
  const r3 = await bootWith({ info: { lastRev: 40, tableMax: 40, notStored: 1 } });
  check('…a record that would not store counts against completeness',
        r3.Boot.replica().complete === false);

  /* ---- 6. the script order --------------------------------------------- */

  check('index.html lists every script, in the declared dependency order',
        htmlScripts.join(' | ') === expectedScripts.join(' | '));
  check('every script index.html lists exists on disk',
        htmlScripts.every(exists));
  check('every stylesheet index.html lists exists, and is one of the declared five',
        htmlStyles.every((s) => exists(s) && STYLES.indexOf(s) >= 0));
  check('…and every declared stylesheet that exists is listed',
        STYLES.filter(exists).every((s) => htmlStyles.indexOf(s) >= 0));

  // ORDER itself has to be a topological order of DEPS, so that "fix" the check
  // by reordering ORDER to match a broken index.html is also red.
  let topoBad = [];
  const flat = ORDER.filter((e) => e !== SCREENS_SLOT);
  for (const f of flat) {
    for (const dep of (DEPS[f] || [])) {
      if (flat.indexOf(dep) > flat.indexOf(f)) topoBad.push(f + ' before ' + dep);
    }
  }
  check('the declared order is a topological order of the dependency table',
        topoBad.length === 0, topoBad);

  // Each file declares something, and it declares it by the time anything that
  // depends on it runs. Loaded for real, in index.html's own order.
  const inOrder = loadSequence(htmlScripts);
  check('index.html\'s scripts load in order with no error',
        inOrder.error === null, inOrder.error);
  check('…every one of them declares at least one global',
        inOrder.silent.length === 0, inOrder.silent);
  check('…and nothing runs before a module it depends on has declared itself',
        inOrder.violations.length === 0, inOrder.violations);

  // The mutation this check exists for. Every adjacent pair in index.html that
  // the table says has a dependency must break when swapped.
  const pairs = [];
  for (let i = 0; i < htmlScripts.length - 1; i++) {
    const a = htmlScripts[i], b = htmlScripts[i + 1];
    const edge = (DEPS[b] || []).indexOf(a) >= 0 || (DEPS[a] || []).indexOf(b) >= 0;
    if (!edge) continue;
    const swapped = htmlScripts.slice();
    swapped[i] = b; swapped[i + 1] = a;
    const res = loadSequence(swapped);
    pairs.push([a + ' <-> ' + b, res.violations.length > 0 || res.error !== null]);
  }
  check('there are adjacent pairs with a real dependency to swap', pairs.length >= 3);
  check('swapping any dependent adjacent pair is caught',
        pairs.every((p) => p[1]), pairs.filter((p) => !p[1]).map((p) => p[0]));

  /* ---- 7. the precache list is the same list --------------------------- */

  check('sw.js has a SHELL list', Array.isArray(swShell));
  const swFiles = (swShell || []).filter((u) => u !== './' && u !== 'index.html');
  check('sw.js precaches the document itself',
        (swShell || []).indexOf('./') >= 0 && (swShell || []).indexOf('index.html') >= 0);
  check('sw.js\'s precache is index.html\'s list, entry for entry and in order',
        swFiles.join(' | ') === htmlStyles.concat(htmlScripts).join(' | '));
  check('every precached file exists on disk', swFiles.every(exists));
  check('sw.js does not precache itself — a device could pin an old worker',
        (swShell || []).every((u) => path.basename(u) !== 'sw.js'));
  check('every v2/screens/*.js on disk is in BOTH lists',
        screensOnDisk.every((s) => htmlScripts.indexOf(s) >= 0 && swFiles.indexOf(s) >= 0));

  /* ---- 7b. the document's relative URLs do not depend on its address --- */

  /* The cutover serves THIS file at "/". Every href and src in it is relative,
   * and v1 has files of the same name at the root -- db.js, sync.js,
   * ui/tokens.css are in both -- so without a <base> the app would come up as
   * v2's markup over v1's data layer, with no error to show for it. */
  const baseM = HTML.match(/<base\s+href="([^"]+)"/);
  check('index.html declares a <base>', !!baseM);
  check('…pointing at /v2/, so a relative src resolves there from any address',
        !!baseM && baseM[1] === '/v2/', baseM && baseM[1]);
  check('…before the first relative URL it has to govern, or it governs nothing',
        !!baseM && HTML.indexOf(baseM[0]) < Math.min(
          HTML.indexOf('<link rel="stylesheet"'), HTML.indexOf('<script src=')));
  /* A <base> makes the worker registration relative to /v2/ too, which is what
   * keeps `register('sw.js')` pointing at v2's worker and not v1's. */
  /* The point is the path, not the argument list: a RELATIVE 'sw.js' resolves
   * against the base to v2's worker, where '/sw.js' would be v1's. Written with
   * a closing paren first, which made adding the scope argument look like a
   * regression in the thing it does not test. What the registration may ask for
   * is check-v2-isolation.sh's, which pins it to exactly one. */
  check('the worker is still registered by a relative path, under that base',
        /serviceWorker\.register\(\s*'sw\.js'/.test(HTML));
  check('…and never by a root path, which would be v1\'s worker',
        !/serviceWorker\.register\(\s*'\/sw\.js'/.test(HTML));

  /* ---- 8. the worker opens offline, and keeps its scope ---------------- */

  check('sw.js has a fetch handler at last', /addEventListener\('fetch'/.test(SW));
  check('…answering the shell from the cache first', /caches\.match\(/.test(SW));
  check('…and a navigation anywhere under /v2/ resolves to the one document',
        /mode === 'navigate'/.test(SW) && /INDEX_PATH/.test(SW));
  /* After the cutover this worker controls "/", and v1's document is then
   * inside its scope without being its business. Assets look after themselves
   * (not in SHELL_PATHS, so they fall through); a navigation does not, because
   * every navigation resolves to INDEX_PATH, which IS in the shell. */
  check('…and a navigation outside /v2/ and "/" is not this worker\'s to answer',
        /function isOurs/.test(SW) && /nav && !isOurs\(/.test(SW));
  check('…with the guard placed before the shell lookup, or it never runs',
        SW.indexOf('!isOurs(') > 0 && SW.indexOf('!isOurs(') < SW.indexOf('SHELL_PATHS.has(key)'));

  /* CHANGED 26 Nov 2026, on purpose (round 2b of the audit). This pinned a hand-numbered name
   * ('garage-saathi-v2-1'). The cache is now named for the BUILD the worker serves, which the server writes into
   * this file as it serves it, so a device holds every file of one build whole and each deploy is a new worker
   * (test_v2_one_build.js holds the behaviour). The prefix is what the clean-up below and the hold rely on, and it
   * stays. */
  check('the cache name still carries the garage-saathi-v2- prefix, followed by the build the server writes in',
        /const PREFIX = 'garage-saathi-v2-';/.test(SW) && /const CACHE = PREFIX \+ BUILD;/.test(SW)
        && /const BUILD = '__GS_BUILD__';/.test(SW));
  check('activate still drops only v2\'s own older caches',
        SW.indexOf("k.startsWith('garage-saathi-v2-')") > 0);
  /* The scope cap is check-v2-isolation.sh's, in thirteen invariants, and this
   * suite must not restate it badly. One half of it is worth repeating here
   * because it is about THIS file's own contents: a `scope:` option. The other
   * half — the Service-Worker-Allowed header — is only ever set by the server or
   * the platform config and is checked there; grepping for the NAME here would
   * trip on the comment at the top of sw.js that explains why the header must
   * never appear, and a check that trips on prose about itself teaches people to
   * delete checks. */
  check('the worker still passes no scope option', !/\bscope\s*:/.test(SW));
  check('a cross-origin or non-GET request is never intercepted',
        /request\.method !== 'GET'/.test(SW) && /url\.origin !== self\.location\.origin/.test(SW));

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ===== helpers =========================================================== */

/* A stand-in for v2/db.js, faithful in the ways this suite depends on:
 *  - all() is ONE read and is counted, because the whole point of Cache.load is
 *    how many of them happen;
 *  - the dirty marks behave as v2/db.js's do — set by a write, cleared only for
 *    the names the reader says it finished;
 *  - pruneBefore reads `at`, `lastAt` then `updatedAt`, in that order, because
 *    the history stores disagree about which field they carry;
 *  - every read and write is a clone, because IndexedDB stores a copy. */
function fakeDB() {
  const data = {};
  const dirty = new Set();
  const counts = {};
  let failing = null;
  const clone = (o) => JSON.parse(JSON.stringify(o));
  return {
    seed(store, rows) { data[store] = {}; rows.forEach((r) => { data[store][r.id] = clone(r); }); dirty.add(store); },
    ids(store) { return Object.keys(data[store] || {}); },
    reads(store) { return counts[store] || 0; },
    resetReads() { Object.keys(counts).forEach((k) => delete counts[k]); },
    failOn(store) { failing = store; },
    dirtySnapshot() { return new Set(dirty); },
    clearDirty(names) { (names || new Set(dirty)).forEach((n) => dirty.delete(n)); },
    markDirty(store) { dirty.add(store); },
    async all(store) {
      counts[store] = (counts[store] || 0) + 1;
      return Object.values(data[store] || {}).map(clone);
    },
    async get(store, id) { const v = (data[store] || {})[id]; return v ? clone(v) : null; },
    async put(store, obj) { obj.updatedAt = Date.now(); (data[store] || (data[store] = {}))[obj.id] = clone(obj); dirty.add(store); return obj; },
    async pruneBefore(store, cutoff) {
      if (failing === store) throw new Error('pruneBefore ' + store + ' failed');
      const rows = data[store] || {};
      let n = 0;
      for (const k of Object.keys(rows)) {
        const at = Number((rows[k].at || rows[k].lastAt || rows[k].updatedAt) || 0);
        if (!at || at >= cutoff) continue;              // no date is not an old date
        delete rows[k]; n++;
      }
      if (n) dirty.add(store);
      return n;
    },
  };
}

/* Boot, in a stub window, against stubs for everything it calls. boot.js
 * resolves every dependency at call time, which is exactly what makes this
 * possible without loading the real data layer. */
async function bootWith(o) {
  const listeners = [];
  let evals = 0;
  const ctx = stubWindow({
    addEventListener(ev, fn) { listeners.push([ev, fn]); },
    matchMedia: o.width == null ? undefined : function (q) {
      evals++;
      const m = /min-width: (\d+)px/.exec(q);
      return { matches: m ? o.width >= Number(m[1]) : q === '(pointer: ' + (o.pointer || 'coarse') + ')',
               addEventListener() {}, addListener() {} };
    },
  });
  let densityAttr = null;
  ctx.document.documentElement.setAttribute = (k, v) => { if (k === 'data-density') densityAttr = v; };
  const info = o.info || { lastRev: 0, tableMax: 0, notStored: 0 };
  let syncOpts = null;
  const mounted = [];
  ctx.DB = { get: async () => (o.user === undefined ? { id: 'u1', role: 'owner' } : o.user) };
  ctx.Sync = { start(opts) { syncOpts = opts; }, info: () => info, tokenUser: () => 'u1' };
  ctx.Caps = { screensFor: () => ['today', 'me'] };
  ctx.Router = { go: () => true, onChange() {}, current: () => ({ id: 'today', params: null }) };
  let loads = 0;
  ctx.Cache = { load: async () => { loads++; if (o.cacheLoad) o.cacheLoad(ctx.S); return {}; }, prune: async () => 0 };
  ctx.PullApply = { FIRST_STORES: ['buses'], replicaState: require('./v2/pullapply.js').replicaState };
  ctx.Shell = { mount(id) { mounted.push(id); } };
  runFile(ctx, 'boot.js');
  await ctx.Boot.start();
  return { Boot: ctx.Boot, S: ctx.S, syncOpts, listeners, mounted, densityAttr,
           evals: () => Math.floor(evals / 2), loads: () => loads };
}

async function densityFor(width, pointer) {
  const ctx = stubWindow({
    matchMedia: width == null ? undefined : function (q) {
      if (/min-width: (\d+)px/.test(q)) return { matches: width >= Number(/min-width: (\d+)px/.exec(q)[1]) };
      return { matches: q === '(pointer: ' + pointer + ')' };
    },
  });
  runFile(ctx, 'boot.js');
  return ctx.Boot.density();
}

/* Load a list of scripts into one stub window, in the given order, and report
 * what went wrong: an error, a file that declared nothing at all, or a file that
 * ran before something it depends on had declared itself. */
function loadSequence(files) {
  const ctx = stubWindow();
  const defined = new Set();
  const violations = [];
  const silent = [];
  for (const f of files) {
    for (const dep of (DEPS[f] || [])) {
      if (!files.includes(dep)) continue;              // not built yet: not this check's business
      const names = providedBy(read(dep));
      if (!names.some((n) => defined.has(n))) violations.push(f + ' ran before ' + dep);
    }
    try { runFile(ctx, f); } catch (e) {
      return { error: f + ': ' + e.constructor.name + ': ' + e.message, violations, silent };
    }
    const mine = providedBy(read(f)).filter((n) => ctx[n] !== undefined || vmHas(ctx, n));
    if (!mine.length) silent.push(f);
    mine.forEach((n) => defined.add(n));
  }
  return { error: null, violations, silent };
}

// A top-level `const` in a classic script is a lexical global, not a property of
// the global object, so `ctx[name]` cannot see it. db.js and sync.js both
// declare theirs that way.
function vmHas(ctx, name) {
  try { return vm.runInContext('typeof ' + name + ' !== "undefined"', ctx); } catch (e) { return false; }
}

main().catch((e) => { console.error(e); process.exit(1); });
