/* Tests for v2 screen slice ST — Store (#6).
 * Run: node test_v2_store.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py discovers
 * test_*.js at the root only and does not recurse. A test in v2/ would never
 * run, and a test nobody runs is not a test.
 *
 * Node, no browser, in the shape of test_v2_work.js: the real v2/ui/icons.js,
 * v2/ui/words.js, v2/ui/states.js, v2/ui/photos.js, v2/fmt.js, v2/caps.js,
 * v2/router.js and v2/screens/store.js are loaded in a vm context holding a
 * stub window, and the assertions are on the markup STRING the screen returns.
 * That is why render(model) is pure: a screen whose rules can only be checked
 * in a browser is a screen whose rules are checked by nobody.
 *
 * THE THREE CHECKS THIS FILE EXISTS FOR, each with a shipped defect behind it:
 *
 *  1. THE CATALOGUE IS WINDOWED. DECISIONS.md §20 measured 2,384 rows drawn
 *     whole at 410-619 ms on a sixteen-core i9 and the same rows windowed at
 *     7-19 ms. The office runs Core 2 Duos, where this is commonly five to ten
 *     times slower. So the suite counts the rows in the STRING: a render that
 *     draws all 2,384 fails here, on a machine with no browser and no clock.
 *
 *  2. THE LOW COUNT REACHES ZERO ON THE SEEDED DATA. 0 of 2,384 seeded parts
 *     have a reorder level and all 2,384 have qty 0, so `qty <= reorderLevel`
 *     is true for every one of them — 2,384 red rows on a fresh device, a
 *     count that cannot fall (5eb8c6e, ba274f6).
 *
 *  3. A TAP ON A COUNT FIELD DOES NOT MOVE THE ROUTE. A count field inside a
 *     pressable row threw a storekeeper off the screen mid-count. The gate
 *     checks the ORDERING of the guard statically; this drives the handler.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

async function runAll() {
  for (const t of QUEUE) {
    try {
      await t.fn();
      console.log('  ok  ' + t.name);
    } catch (e) {
      console.log(' FAIL ' + t.name + '\n        ' + String(e.message).split('\n').join('\n        '));
      fails++;
    }
  }
}

/* The Saathi rules are written `:is(html, dialog)[data-v2] ...` (to outrank components.css) and `html[data-density="desk"] ...`:
 * both are scoped to [data-v2] / the v2 page, and both are read here as the `[data-v2]` they stand for, so every
 * check below still runs on every rule. */
const saathiScope = (css) => css.replace(/:is\(html, dialog\)\[data-v2\]/g, '[data-v2]').replace(/html\[data-density="desk"\] /g, '[data-v2][data-density="desk"] ');
const STORE_CSS = saathiScope(read(V2('ui', 'store.css')));
const STORE_JS = read(V2('screens', 'store.js'));

/* =====================================================================================================
 * A SMALL CSS READER (the brace-depth reader from test_v2_work.js / test_v2_shell.js)
 * ===================================================================================================== */
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const GROUPING = /^@(media|supports|layer|container)\b/;

function parseRules(text, ctx) {
  ctx = ctx || [];
  const rules = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const prelude = text.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    const body = text.slice(open + 1, j - 1);
    if (GROUPING.test(prelude)) rules.push(...parseRules(body, ctx.concat(prelude)));
    else {
      const list = [];
      for (const d of body.split(';')) {
        const k = d.indexOf(':');
        if (k > 0 && !d.slice(0, k).includes('{')) list.push([d.slice(0, k).trim(), d.slice(k + 1).trim()]);
      }
      rules.push({ ctx: ctx, selector: prelude, list: list });
    }
    i = j;
  }
  return rules;
}
const rulesOf = (css) => parseRules(stripComments(css));
const declsOf = (css) => rulesOf(css).reduce((a, r) => a.concat(r.list.map(([p, v]) => ({ sel: r.selector, ctx: r.ctx, prop: p, val: v }))), []);

const PX_OK_PROP = /^(?:border(?:-[a-z-]+)?|outline(?:-offset)?|box-shadow)$/;
function magicPx(css) {
  return declsOf(css)
    .filter((d) => /(?<![\w.-])-?\d*\.?\d+px\b/.test(d.val.replace(/var\(\s*--[\w-]+\s*,?/g, ' ')) && !PX_OK_PROP.test(d.prop))
    .map((d) => d.sel + ' { ' + d.prop + ': ' + d.val + ' }');
}
function literalColour(css) {
  return declsOf(css)
    .filter((d) => /(?:#[0-9a-fA-F]{3,8}\b|\b(?:hsla?|rgba?|oklch|oklab|color-mix)\s*\()/.test(d.val))
    .map((d) => d.sel + ' { ' + d.prop + ': ' + d.val + ' }');
}

test('the magic-px detector rejects a literal size and allows a border, an outline and a shadow', () => {
  for (const bad of ['height:56px', 'gap:8px', 'padding:0 16px'])
    assert(magicPx('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  for (const fine of ['height:calc(var(--row-h) * 18)', 'outline-offset:-2px',
    'box-shadow:inset 0 -1px 0 var(--line)', 'outline:2px solid var(--accent)'])
    assert.deepEqual(magicPx('.a{' + fine + '}'), [], 'false positive: ' + fine);
});

test('store.css has declarations to check at all: an empty file would pass every rule below vacuously', () => {
  assert(declsOf(STORE_CSS).length >= 40, 'only ' + declsOf(STORE_CSS).length + ' declarations');
});

test('store.css sizes everything from the tokens: no px literal outside border, outline and box-shadow', () => {
  assert.deepEqual(magicPx(STORE_CSS), []);
});

test('store.css declares no colour of its own — every colour is a token reference', () => {
  assert.deepEqual(literalColour(STORE_CSS), []);
});

test('every store.css selector is [data-v2] scoped, so nothing of v1 is reached', () => {
  const loose = rulesOf(STORE_CSS)
    .map((r) => r.selector)
    .reduce((a, s) => a.concat(s.split(',').map((x) => x.trim())), [])
    .filter((s) => s && !/^\[data-v2\]/.test(s) && !/^(from|to|\d+%)$/.test(s));
  assert.deepEqual(loose, []);
});

test('store.css animates transform and opacity only, and declares no new token of its own', () => {
  const moving = declsOf(STORE_CSS)
    .filter((d) => d.prop === 'transition' || d.prop === 'animation')
    .filter((d) => !/^(?:transform|opacity)\b/.test(d.val));
  assert.deepEqual(moving, [], 'something other than transform or opacity animates');
  const minted = declsOf(STORE_CSS).filter((d) => /^--/.test(d.prop));
  assert.deepEqual(minted, [], 'a new token was minted: tokens.css is the one place they live');
});

/* The window's height and the renderer's row count are one number in two
 * files. If they drift, the window draws fewer rows than the viewport shows
 * and the list ends in a blank strip — so the two are pinned to each other. */
test('the window height in store.css and VIEW_ROWS in store.js are the same eighteen rows', () => {
  const css = declsOf(STORE_CSS).filter((d) => d.sel.indexOf('.st-cat') >= 0 && d.prop === 'height');
  assert.strictEqual(css.length, 1, '.st-cat has no single height rule');
  const rows = /calc\(var\(--row-h\)\s*\*\s*(\d+)\)/.exec(css[0].val);
  assert(rows, '.st-cat height is not a multiple of --row-h: ' + css[0].val);
  const js = /var VIEW_ROWS = (\d+);/.exec(STORE_JS);
  assert(js, 'VIEW_ROWS is not declared in store.js');
  assert.strictEqual(rows[1], js[1], 'store.css says ' + rows[1] + ' rows and store.js says ' + js[1]);
});

/* =====================================================================================================
 * LOADING: the screen in a stub window, the way a page loads it
 * ===================================================================================================== */

function el(tag) {
  const e = {
    tag: tag, html: '', inserts: 0, attrs: {}, classes: {}, find: null, parentNode: null, value: '',
    setAttribute: function (k, v) { e.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(e.attrs, k) ? e.attrs[k] : null; },
    removeAttribute: function (k) { delete e.attrs[k]; },
    hasAttribute: function (k) { return Object.prototype.hasOwnProperty.call(e.attrs, k); },
    insertAdjacentHTML: function (pos, h) { e.inserts++; e.html += String(h); },
    addEventListener: function () {},
    querySelector: function (sel) { return e.find ? e.find(sel) : null; },
    querySelectorAll: function () { return []; },
    classList: { add: function (c) { e.classes[c] = true; }, remove: function (c) { delete e.classes[c]; },
                 contains: function (c) { return !!e.classes[c]; } }
  };
  Object.defineProperty(e, 'innerHTML', { get: () => e.html, set: (v) => { e.html = String(v); e.inserts++; } });
  Object.defineProperty(e, 'outerHTML', { get: () => e.html, set: (v) => { e.html = String(v); e.inserts++; } });
  return e;
}

const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js',
             'fmt.js', 'caps.js', 'router.js', 'screens/store.js'];

/* The screen file a context loads. A mutant case hands a PATCHED copy here, in
 * its own context: re-running a second copy of the screen into a context that
 * already holds one throws on W.register (one word, one place), so a mutant
 * that shared a context would "fail" for the wrong reason and prove nothing. */
function srcList(screenFile) {
  return SRC.map((f) => (f === 'screens/store.js' && screenFile ? screenFile : V2(f)));
}

function fakeDB() {
  return {
    puts: [],
    async put(name, obj) {
      this.puts.push({ store: name, obj: JSON.parse(JSON.stringify(obj)) });
      return obj;
    },
    async all() { return []; },
    async get() { return null; },
    markDirty() {}, dirtySnapshot() { return new Set(); }, clearDirty() {},
    order() { return this.puts.map((p) => p.store); }
  };
}

function load(o) {
  o = o || {};
  const html = el('html');
  html.lang = o.lang || 'en';
  html.setAttribute('data-v2', '');
  html.setAttribute('data-density', o.density || 'yard');

  const clicks = [], inputs = [], scrolls = [];
  const logs = { warn: [], error: [] };
  const sheets = [], toasts = [], confirms = [], mounts = [], loaded = [];
  const db = fakeDB();
  const sheetBody = el('div');
  // An open receive sheet on the page, for the checks that need one (point 11, below): none unless a check puts it.
  const dom = { receive: null };

  const sandbox = {
    navigator: { onLine: o.offline ? false : true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html,
      title: '',
      addEventListener: function (type, fn) {
        if (type === 'click') clicks.push(fn);
        if (type === 'input' || type === 'change') inputs.push(fn);
        if (type === 'scroll') scrolls.push(fn);
      },
      removeEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function (sel) {
        if (sel === 'dialog.ov-sheet .ov-body') return sheetBody;
        if (sel === 'dialog.ov-sheet[open] [data-sheet="receive"]') return dom.receive;
        return null;
      },
      querySelectorAll: function () { return []; },
      createElement: function () { return el('div'); },
      head: { appendChild: function () {} }, body: null
    },
    getComputedStyle: function () { return {}; },
    addEventListener: function () {}, removeEventListener: function () {},
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    console: { warn: (m) => logs.warn.push(String(m)), error: (m) => logs.error.push(String(m)),
               info: () => {}, log: () => {} },
    S: { user: o.me || null, route: null, stack: [], cache: {} },
    DB: db,
    Sync: { info: () => ({ pending: 0, lastSyncAt: o.lastSyncAt == null ? Date.now() - 4 * 60000 : o.lastSyncAt,
                           lastError: '', status: o.offline ? 'offline' : 'synced' }) },
    Boot: { density: () => o.density || 'yard', replica: () => ({ behind: 0, complete: o.complete !== false }) },
    Cache: { load: async (names) => { loaded.push(names); return {}; }, sig: () => '0', sigOf: () => '0', reads: () => 0 },
    Shell: { mount: function (id, params) { mounts.push({ id: id, params: params }); return true; },
             body: function () { return true; } },
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: String(body) }); return el('dialog'); },
      closeSheet: function () { sheets.push({ closed: true }); },
      confirmDialog: function (text, opts) {
        confirms.push({ text: text, opts: opts });
        return Promise.resolve(o.confirm !== false);
      },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); return el('div'); }
    },
    fetch: o.fetch || (async () => { throw new Error('no network in this suite'); })
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of srcList(o.screen)) vm.runInContext(read(f), ctx, { filename: f });
  /* THE SHELL MOUNTS THE SCREEN, so the suite does too.
   *
   * Until INTEGRATION-NOTES 17 was fixed, `store.js` called its own `mount()`
   * at script load and this loader relied on that: the listener was simply
   * there. That load-time call WAS the defect — a listener installed before
   * `boot.js` had created `S`, and never removed for the whole session — so
   * `Shell.mount` now calls `mount()` on the way in and `unmount()` on the way
   * out, and a screen's load registers and nothing more. This line stands where
   * the frame's call stands. The checks below are unchanged. */
  if (sandbox.Store && typeof sandbox.Store.mount === 'function') sandbox.Store.mount();
  return { win: sandbox, db: db, root: html, clicks: clicks, inputs: inputs, scrolls: scrolls,
           logs: logs, sheets: sheets, toasts: toasts, confirms: confirms, mounts: mounts,
           loaded: loaded, sheetBody: sheetBody, dom: dom };
}

/* ---- the fixtures ---------------------------------------------------------
 * THE SEED, in its real shape. seed-data.js holds 2,384 parts and every one of
 * them has `qty: 0`, `reorderLevel: 0`, `unitCost: 0` and `unit: 'pc'`; 59% of
 * them have no `partNo`; the spellings are the catalogue's own. Those four
 * zeroes are the whole reason this screen is hard, so the fixture keeps them.
 */
const NOW = Date.now();
const DAY = 86400000;

const SEED_NAMES = ['FULE FILTER', 'MAKHI WASER FRONT 2518 B BANZ', 'WHEEL CHUCKNUT B BANZ',
                    'Hydrolic Oils', 'BRAKE PAD SET', 'CLUTCH PLATE'];

function seedParts(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      id: 'part-' + (3000 + i), extId: String(3000 + i),
      name: SEED_NAMES[i % SEED_NAMES.length] + (i >= SEED_NAMES.length ? ' ' + i : ''),
      partNo: i % 5 === 0 ? String(328305 + i) : '',
      category: '', unit: 'pc', qty: 0, reorderLevel: 0, unitCost: 0,
      alertDays: 30, serialTracked: false, reusable: false, createdAt: 0
    });
  }
  return out;
}

const SEED = seedParts(2384);

// A garage that has been running: a few parts with a level set, so the low
// count has something to count and something to fall to.
const STOCKED = [
  { id: 'p-low', name: 'Oil Filter', partNo: 'FLT-OIL-9', category: 'Filters', unit: 'pc',
    qty: 3, reorderLevel: 6, unitCost: 410, serialTracked: false, reusable: false },
  { id: 'p-ok', name: 'Air Filter', partNo: 'FLT-AIR-3', category: 'Filters', unit: 'pc',
    qty: 9, reorderLevel: 4, unitCost: 650, serialTracked: false, reusable: false },
  { id: 'p-neg', name: 'Wheel Nut', partNo: 'WN-20', category: 'Body', unit: 'pc',
    qty: -2, reorderLevel: 0, unitCost: 40, serialTracked: false, reusable: false },
  { id: 'p-out', name: 'Fan Belt', partNo: 'FB-7', category: 'Engine', unit: 'pc',
    qty: 0, reorderLevel: 0, unitCost: 900, serialTracked: false, reusable: true },
  { id: 'p-never', name: 'King Pin Kit', partNo: '', category: 'Front axle', unit: 'pc',
    qty: 0, reorderLevel: 0, unitCost: 0, serialTracked: false, reusable: false }
];

const USERS = [
  { id: 'u-store', role: 'store', name: 'Store' },
  { id: 'u-sup', role: 'supervisor', name: 'Mohan' },
  { id: 'u-own', role: 'owner', name: 'Owner' },
  { id: 'u-m1', role: 'mechanic', name: 'Ramesh Kumar' },
  { id: 'u-crew', role: 'crewmanager', name: 'Crew' }
];
const BUSES = [{ id: 'b1', regNo: 'RJ09PA6126', odometer: 184000 },
               { id: 'b2', regNo: 'RJ14PA1023', odometer: 251000 }];

function card(over) {
  return Object.assign({
    id: 'j-4f2', busId: 'b1', problem: 'Brake overhaul', status: 'open',
    assignees: [{ userId: 'u-m1', task: '' }], assignedTo: 'u-m1',
    partsUsed: [], partRequests: [], createdAt: NOW - 2 * 3600000, updatedAt: NOW - 3600000
  }, over || {});
}

const CARDS = [
  card(),
  card({ id: 'j-old', busId: 'b2', status: 'verified', problem: 'Service',
         partsUsed: [{ partId: 'p-out', qty: 1, cost: 900, reused: false }] }),
  card({ id: 'j-req', busId: 'b2', status: 'open', problem: 'Oil leak',
         partRequests: [{ id: 'pr-1', partId: 'p-ok', partName: 'Air Filter', qty: 2,
                          status: 'requested', by: 'u-m1', at: NOW - 3 * 3600000 }] })
];

const LEDGER = [
  { id: 'l-1', partId: 'p-out', type: 'out', qty: 1, jobId: 'j-old', reason: 'Issued to job',
    by: 'u-store', at: NOW - 5 * DAY }
];

const VENDORS = [
  { id: 'vend-1029', name: 'MIDAS TYRE', category: 'Parts', isRepairVendor: false, phone: '9799932999',
    gstin: '08AMHPG4748G1ZY', city: 'Jaipur', notes: '', createdAt: 0 },
  { id: 'vend-1036', name: 'Volvo', category: 'Repair', isRepairVendor: true, phone: '9660046147',
    gstin: '', city: 'Jaipur', notes: 'Contact: Kamlesh ji', createdAt: 0 }
];

const BILLS = [
  { id: 'pur-1', supplier: 'MIDAS TYRE', vendorId: 'vend-1029', billNo: 'MT-991', amount: 28400,
    items: '', lines: [], paymentStatus: 'pending', at: NOW - 8 * DAY },
  { id: 'pur-2', supplier: 'MIDAS TYRE', vendorId: 'vend-1029', billNo: '', amount: 11000,
    items: '', lines: [], paymentStatus: 'pending', at: NOW - 3 * DAY },
  { id: 'pur-3', supplier: 'Volvo', vendorId: 'vend-1036', billNo: 'V-12', amount: 90000,
    items: '', lines: [], paymentStatus: 'paid', paidAt: NOW - DAY, at: NOW - 20 * DAY }
];

const PIECES = [
  { id: 'c-t1', kind: 'tyre', label: 'Tyre FR', serial: 'MRF-9921', busId: 'b1', position: 'FR',
    state: 'in-service', installedAt: NOW - 120 * DAY, installedOdo: 150000, lifeKm: 60000,
    maxRefurb: 2, refurbCount: 0, cost: 21500, boughtAt: NOW - 120 * DAY, warrantyMonths: 36,
    history: [{ type: 'install', at: NOW - 120 * DAY, odo: 150000, busId: 'b1', note: 'New tyre fitted' }] },
  { id: 'c-t2', kind: 'tyre', label: 'Tyre FL', serial: 'MRF-9922', busId: 'b1', position: '',
    state: 'sent-out', installedOdo: 0, lifeKm: 45000, maxRefurb: 2, refurbCount: 1,
    boughtAt: NOW - 900 * DAY, warrantyMonths: 12, history: [] },
  { id: 'c-b1', kind: 'battery', label: 'Battery', serial: 'BAT-1', busId: null, position: '',
    state: 'removed', installedOdo: 0, lifeKm: 0, maxRefurb: 0, refurbCount: 0, history: [] }
];

const AUDITS = [
  { id: 'au-1', at: NOW - 4 * DAY, by: 'u-store', mode: 'blind',
    lines: [{ partId: 'p-low', system: 4, counted: 3, variance: -1, value: 410 },
            { partId: 'p-ok', system: 9, counted: 9, variance: 0, value: 0 },
            { partId: 'p-out', system: 0, counted: 0, variance: 0, value: 0 }],
    shrinkValue: 410, foundValue: 0 }
];

function cacheOf(o) {
  o = o || {};
  return {
    parts: o.parts || SEED.concat(STOCKED),
    ledger: o.ledger || LEDGER,
    jobcards: o.jobcards || CARDS,
    audits: o.audits === undefined ? AUDITS : o.audits,
    purchases: o.purchases || BILLS,
    vendors: o.vendors || VENDORS,
    components: o.components === undefined ? PIECES : o.components,
    buses: o.buses || BUSES,
    users: o.users || USERS,
    gatepasses: o.gatepasses || []
  };
}

function asRole(roleId, o) {
  o = o || {};
  const me = USERS.filter((u) => u.id === roleId)[0];
  const l = load(Object.assign({}, o, { me: me }));
  l.win.S.user = me;
  l.win.S.cache = cacheOf(o.cache);
  l.me = me;
  /* THE STORE LOGIN NOW OPENS ON THE COUNTER (the Store artboard), not the catalogue. The checks below that are about
   * the catalogue's window, its search and its rows start where they always did: on the catalogue. The counter's own
   * checks ask for it with { counter: true }. */
  if (!o.counter) l.win.Store.tab(me.role, 'catalogue');
  return l;
}

function model(l, o) {
  o = o || {};
  if (o.cache) l.win.S.cache = cacheOf(o.cache);
  return {
    route: 'store', params: o.params || null,
    role: (o.me || l.me || {}).role || null,
    density: o.density || 'yard',
    user: o.me || l.me || null,
    cache: l.win.S.cache,
    replica: { behind: 0, complete: o.complete !== false },
    stale: o.complete === false, offline: !!o.offline
  };
}

const rowCount = (html) => (html.match(/class="v2row/g) || []).length;
const countOf = (html, re) => (html.match(re) || []).length;

/* The one delegated listener, driven the way the browser drives it. Each fake
 * target answers exactly one shape, so a target that answered everything
 * cannot make every branch look alive. */
function target(spec) {
  const node = el(spec.tag || 'button');
  Object.keys(spec.attrs || {}).forEach((k) => node.setAttribute(k, spec.attrs[k]));
  node.closest = function (sel) {
    if (spec.field && /input|select|textarea|label|\.num/.test(sel)) return el('input');
    const m = /^\[([-a-z]+)\]$/.exec(sel);
    if (m && spec.attrs && Object.prototype.hasOwnProperty.call(spec.attrs, m[1])) return node;
    return null;
  };
  return node;
}

function click(l, spec) {
  const node = target(spec);
  let prevented = 0;
  const ev = { target: node, preventDefault: function () { prevented++; } };
  l.clicks.forEach((fn) => fn(ev));
  return { node: node, prevented: prevented };
}

/* =====================================================================================================
 * 1. THE CATALOGUE IS WINDOWED — the consequence of DECISIONS.md §20
 * ===================================================================================================== */

test('2,384 catalogue rows are NOT all drawn: the window is tens of rows, and the rest is spacing', () => {
  const l = asRole('u-store');
  const html = l.win.Store.render(model(l, { density: 'desk' }));
  const drawn = rowCount(html);
  assert(drawn > 0, 'no rows at all were drawn');
  assert(drawn <= 40, drawn + ' rows were drawn: that is the 410-619 ms draw §20 measured, not a window');
  assert(!/data-open-part="part-2000"/.test(html), 'a row far outside the window was drawn');
});

test('the window carries the whole catalogue in its scroll height, as arithmetic on --row-h and nothing measured', () => {
  const l = asRole('u-store');
  const html = l.win.Store.render(model(l, { density: 'desk' }));
  const pads = /padding-top:calc\(var\(--row-h\) \* (\d+)\);padding-bottom:calc\(var\(--row-h\) \* (\d+)\)/.exec(html);
  assert(pads, 'the window has no spacing computed from --row-h: ' + html.slice(0, 400));
  const above = Number(pads[1]), below = Number(pads[2]);
  assert.strictEqual(above + below + rowCount(html.replace(/class="v2row/g, 'class="v2row')), 0 + above + below + rowCount(html));
  assert.strictEqual(above, 0, 'the first draw starts part way down the list');
  const v = l.win.Store.model(model(l, { density: 'desk' }));
  assert.strictEqual(v.cat.above + v.cat.rows.length + v.cat.below, v.cat.total,
    'the window and its spacing do not add up to the catalogue');
  assert(!/px/.test(pads[0].replace(/--row-h/g, '')), 'a px literal reached the window spacing');
});

test('scrolling draws a different window, not more rows', () => {
  const l = asRole('u-store');
  const before = l.win.Store.render(model(l, { density: 'desk' }));
  l.win.Store.scrollTo(900);
  const after = l.win.Store.render(model(l, { density: 'desk' }));
  assert.strictEqual(rowCount(after), rowCount(before), 'the window grew while scrolling');
  assert(before !== after, 'the window did not move');
  const pads = /padding-top:calc\(var\(--row-h\) \* (\d+)\)/.exec(after);
  assert(Number(pads[1]) > 0, 'nothing was left above the window after scrolling down');
});

test('firstFor never runs off either end of the catalogue, whatever the scroll offset says', () => {
  const S = asRole('u-store').win.Store;
  assert.strictEqual(S.firstFor(2384, 0, 32), 0);
  assert.strictEqual(S.firstFor(2384, -500, 32), 0);
  assert.strictEqual(S.firstFor(2384, 1e9, 32), 2384 - S.span);
  assert.strictEqual(S.firstFor(5, 1e9, 32), 0, 'a list shorter than one window still starts at the top');
  const r = S.winRange(2384, 2380);
  assert.strictEqual(r.to, 2384);
  assert.strictEqual(r.below, 0, 'the last window leaves spacing below the last row');
});

test('a catalogue that fits in one window has no spacing and no cap line of its own', () => {
  const l = asRole('u-store', { cache: { parts: STOCKED } });
  const html = l.win.Store.render(model(l));
  assert.strictEqual(rowCount(html), STOCKED.length);
  assert(/padding-top:calc\(var\(--row-h\) \* 0\);padding-bottom:calc\(var\(--row-h\) \* 0\)/.test(html),
    'a short list still reserves spacing');
});

/* =====================================================================================================
 * 2. LOW STOCK, AND THE COUNT THAT COULD NEVER REACH ZERO
 * ===================================================================================================== */

test('with the bundled seed — 2,384 parts, every reorderLevel 0 — the low count is 0 and not 2,384', () => {
  const l = asRole('u-store', { cache: { parts: SEED } });
  assert.strictEqual(l.win.Store.low(SEED).length, 0,
    'every seeded part counts as low: this is 5eb8c6e, and the count can never reach zero');
  const v = l.win.Store.model(model(l, { cache: { parts: SEED } }));
  assert.strictEqual(v.counts.low, 0);
  assert.strictEqual(v.counts.noLevel, 2384, 'the 2,384 with no level are not counted anywhere');
});

test('the catalogue does not draw 2,384 red rows: the parts with no level are ONE line with a way to fix them', () => {
  const l = asRole('u-store', { cache: { parts: SEED } });
  const html = l.win.Store.render(model(l, { cache: { parts: SEED } }));
  assert.strictEqual(countOf(html, /badge-warn/g), 0, 'a Low badge was drawn for a part with no reorder level');
  assert.strictEqual(countOf(html, / Low</g), 0, 'the word Low was drawn for a part that was never stocked');
  assert(/2,384 parts have no reorder level/.test(html), 'the one line that stands for all 2,384 is missing');
  assert(/data-act="stSetNoLevel"/.test(html), 'the line has no way to act on it');
});

test('low is qty <= reorderLevel AND a level above zero — v1 isLow, transcribed', () => {
  const S = asRole('u-store').win.Store;
  assert.strictEqual(S.isLow({ qty: 3, reorderLevel: 6 }), true);
  assert.strictEqual(S.isLow({ qty: 6, reorderLevel: 6 }), true, 'equal to the level is low');
  assert.strictEqual(S.isLow({ qty: 9, reorderLevel: 4 }), false);
  assert.strictEqual(S.isLow({ qty: 0, reorderLevel: 0 }), false, 'the seed shape must not be low');
  assert.strictEqual(S.isLow({ qty: 0 }), false, 'an absent level must not be low');
  assert.strictEqual(S.isLow({ qty: 0, reorderLevel: 'x' }), false, 'an unreadable level must not be low');
  assert.strictEqual(S.isLow({ qty: -2, reorderLevel: 0 }), false,
    'a negative book with no level is a count problem, not a reorder');
});

test('THE COUNT REACHES ZERO: buy every low part back above its level and the figure is 0', () => {
  const l = asRole('u-store');
  const stocked = STOCKED.map((p) => Object.assign({}, p, { qty: Math.max(p.qty, (p.reorderLevel || 0) + 1) }));
  const v = l.win.Store.model(model(l, { cache: { parts: SEED.concat(stocked) } }));
  assert.strictEqual(v.counts.low, 0, 'the low count cannot be emptied, which v2-ux.md §4.1 forbids by name');
});

test('out of stock, never counted and a negative book are three different figures', () => {
  const S = asRole('u-store').win.Store;
  const moved = { 'p-out': true };
  assert.strictEqual(S.stockState({ id: 'p-out', qty: 0 }, moved), 'out', 'a real zero with a ledger row');
  assert.strictEqual(S.stockState({ id: 'p-new', qty: 0 }, moved), 'never', 'a zero nobody ever counted');
  assert.strictEqual(S.stockState({ id: 'p-neg', qty: -2 }, moved), 'negative');
  assert.strictEqual(S.stockState({ id: 'p-x', qty: null }, moved), 'unknown');
  const l = asRole('u-store', { cache: { parts: STOCKED } });
  const html = l.win.Store.render(model(l, { cache: { parts: STOCKED } }));
  assert(/Not counted yet/.test(html), 'a part nobody ever counted reads the same as a real zero');
  assert(/Out of stock/.test(html), 'a real zero does not say so');
  assert(/data-state="unknown"/.test(html), 'a never-counted part was drawn as a number instead of the dash');
});

test('a negative book is not hidden: it says what it says and asks for a count', () => {
  const l = asRole('u-store', { cache: { parts: STOCKED } });
  const html = l.win.Store.render(model(l, { cache: { parts: STOCKED }, density: 'desk' }));
  assert(/Count this part/.test(html), 'a book below zero is drawn as if it were fine');
  assert(/badge-bad/.test(html));
});

/* =====================================================================================================
 * 3. THE REGRESSION THIS SCREEN IS NAMED FOR
 * ===================================================================================================== */

test('a tap on a count field leaves the route stable: the listener returns before it reads an attribute', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const before = l.mounts.length;
  const r = click(l, { tag: 'input', field: true, attrs: { 'data-act': 'stIssue', 'data-tab': 'bills' } });
  assert.strictEqual(l.mounts.length, before, 'the screen redrew from a tap on a field');
  assert.strictEqual(l.sheets.length, 0, 'a tap on a field opened a sheet');
  assert.strictEqual(r.prevented, 0, 'the handler took the event from the field');
  const cur = l.win.Router.current();
  assert.strictEqual(cur.id, null, 'the route moved when somebody put the caret in a count field');
});

test('the field guard is the FIRST thing the listener does, before any data attribute is read', () => {
  const src = stripComments(STORE_JS);
  const guard = src.indexOf("closest(FIELDS)");
  const act = src.search(/closest\('\[data-(act|nav|tab)\]'\)/);
  assert(guard > 0, 'the listener does not guard with the named field selector');
  assert(act > 0, 'the listener reads no data attribute at all, so this check is testing nothing');
  assert(guard < act, 'a guard that runs after the attribute read is not a guard');
  assert(/input, select, textarea, label, \.num/.test(src), 'the field selector is not declared');
});

test('every count row is a div — never a button, never a link — and the field is text with a numeric keypad', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const html = l.win.Store.render(model(l));
  assert(/<div class="v2row st-count-row">/.test(html), 'the count rows are not divs');
  assert.strictEqual(countOf(html, /<button class="v2row|<a class="v2row/g), 0,
    'a pressable row holds a count field');
  assert(/type="text" inputmode="numeric"/.test(html), 'the count field is not text with a numeric keypad');
  assert.strictEqual(countOf(html, /type="number"/g), 0,
    'type="number" puts spinners in a 32px row and changes its value on a mouse wheel');
});

test('there are no steppers anywhere on the screen: every number is a reading or a count', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'full', scope: { kind: 'category', value: 'Filters' }, typed: { 'p-low': '3' } });
  const html = l.win.Store.render(model(l))
    + l.win.Store.issueSheet(model(l)) + l.win.Store.countSheet(model(l));
  assert.strictEqual(countOf(html, /data-step|step="|num-h/g), 0, 'a stepper reached the screen');
  assert.strictEqual(countOf(html, /type="number"/g), 0);
});

test('typing in a count field changes no route and redraws nothing: the caret stays where it is', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  const s = { mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} };
  l.win.Store._session(s);
  const before = l.mounts.length;
  const node = el('input');
  node.setAttribute('data-count', 'p-low');
  node.value = '3';
  l.inputs.forEach((fn) => fn({ target: node }));
  assert.strictEqual(s.typed['p-low'], '3', 'the typed count was not kept');
  assert.strictEqual(l.mounts.length, before, 'the screen redrew while somebody was typing a count');
});

/* =====================================================================================================
 * 4. THE NAME AS STORED, AND THE SEARCH
 * ===================================================================================================== */

test('a part name renders exactly as stored: FULE FILTER is not title-cased and Hydrolic Oils is not corrected', () => {
  const l = asRole('u-store', { cache: { parts: SEED.slice(0, 6) } });
  const html = l.win.Store.render(model(l, { cache: { parts: SEED.slice(0, 6) } }));
  assert(/>FULE FILTER</.test(html), 'the stored spelling was prettified, so the shelf label cannot be found');
  assert(/>Hydrolic Oils</.test(html));
  assert(/>MAKHI WASER FRONT 2518 B BANZ</.test(html));
  assert.strictEqual(countOf(html, />Fule Filter<|>Fuel Filter</g), 0);
});

test('search is a case-insensitive substring over name and partNo, with no stemming and no guess', () => {
  const S = asRole('u-store').win.Store;
  assert.strictEqual(S.matches({ name: 'FULE FILTER' }, 'fule'), true);
  assert.strictEqual(S.matches({ name: 'FULE FILTER' }, 'FILTER'), true);
  assert.strictEqual(S.matches({ name: 'FULE FILTER' }, 'FUEL'), false,
    'a storekeeper typing FUEL must be told nothing matched rather than shown a guess');
  assert.strictEqual(S.matches({ name: 'Oil Filter', partNo: '328305' }, '3283'), true);
  assert.strictEqual(S.matches({ name: 'Oil Filter', partNo: '' }, ''), true);
});

test('a search that matches nothing says so, and names what was typed', () => {
  const l = asRole('u-store');
  l.win.Store.search('FUEL');
  const html = l.win.Store.render(model(l));
  assert(/Nothing matched/.test(html), 'an empty search result was drawn as an empty book');
  assert(/FUEL/.test(html), 'the words do not say what was typed');
  assert.strictEqual(rowCount(html), 0);
});

/* CHANGED ON PURPOSE, round 9 (29 Nov 2026, item 5): "the only way" was not true -- the box scrolls to every row of the
 * catalogue -- so the header says search is the quickest way (round9-change-and-refuse-ui.md section 5). */
test('the header says search is the quickest way through a catalogue this size', () => {
  const l = asRole('u-store');
  const html = l.win.Store.render(model(l));
  assert(/Search is the quickest way through 2,38[0-9] parts\./.test(html), 'the size is not stated');
  const total = SEED.length + STOCKED.length;
  assert(html.indexOf(l.win.fmt.groupIndian(total) + ' parts') >= 0,
    'the header count is not grouped the Indian way: a lakh read in thousands is a decimal place out');
});

/* =====================================================================================================
 * 5. THE ISSUE FLOW — the card is never the sheet's own pick
 * ===================================================================================================== */

test('with no jobId the sheet opens with NO card chosen, even though open cards exist', () => {
  const l = asRole('u-store');
  const S = l.win.Store;
  assert.strictEqual(S.cardFromRoute(null, CARDS), null);
  assert.strictEqual(S.cardFromRoute({}, CARDS), null, 'the sheet picked a card nobody named');
  S._issue({ cardId: null, partId: null, search: '', qty: '', reused: false });
  const sheet = S.issueSheet(model(l));
  assert(/Choose the job card this part is going to/.test(sheet), 'the card step is not the first step');
  assert(/aria-disabled="true"/.test(sheet), 'the sheet can be submitted with no card');
  assert(/Choose a card first\./.test(sheet), 'the reason the sheet cannot advance is not in words');
  assert.strictEqual(countOf(sheet, /aria-current="true"|checked/g), 0, 'something was pre-selected');
});

test("slice W's handoff is read: Router.go('store', {jobId}) opens the flow against THAT card and no other", () => {
  const l = asRole('u-store');
  const S = l.win.Store;
  const chosen = S.cardFromRoute({ jobId: 'j-4f2' }, CARDS);
  assert(chosen && chosen.id === 'j-4f2', 'the jobId param was not read');
  l.win.Router.register('store', S);
  l.win.Router.go('store', { jobId: 'j-4f2' });
  S.onClick({ target: target({ attrs: { 'data-act': 'stIssue' } }), preventDefault: function () {} });
  const sheet = l.sheets[l.sheets.length - 1];
  assert(sheet && /Going to card j-4f2, RJ09PA6126/.test(sheet.body),
    'the sheet did not open against the card the route named');
  assert(/data-act="stClearCard"/.test(sheet.body), 'there is no way to choose a different card');
});

test('a jobId naming a card that is closed, or missing, chooses nothing — there is no fallback to the first open card', () => {
  const S = asRole('u-store').win.Store;
  assert.strictEqual(S.cardFromRoute({ jobId: 'j-old' }, CARDS), null, 'a closed card was accepted');
  assert.strictEqual(S.cardFromRoute({ jobId: 'j-nope' }, CARDS), null);
  assert.strictEqual(S.cardFromRoute({ jobId: '' }, CARDS), null);
  assert(!/cards\[0\]|cards\s*\[\s*0\s*\]/.test(stripComments(STORE_JS).split('function cardFromRoute')[1].slice(0, 600)),
    'cardFromRoute reaches for a first card: that is d738a6e');
});

test('a waiting request fills the card AND the part, because the mechanic named both; the quantity is still typed', () => {
  const l = asRole('u-store');
  const S = l.win.Store;
  S.onClick({ target: target({ attrs: { 'data-act': 'stFulfil', 'data-req': 'pr-1' } }),
              preventDefault: function () {} });
  const sheet = l.sheets[l.sheets.length - 1];
  assert(sheet, 'the request did not open the issue sheet');
  assert(/Going to card j-req/.test(sheet.body), 'the card the mechanic named was dropped');
  assert(/Air Filter/.test(sheet.body), 'the part the mechanic named was dropped');
  assert(/data-field="stIssueQty"[^>]*value=""/.test(sheet.body), 'the quantity was pre-filled');
});

test('the quantity is blank and never a pre-filled 1', () => {
  const l = asRole('u-store');
  l.win.Store._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '', reused: false });
  const sheet = l.win.Store.issueSheet(model(l));
  assert(/data-field="stIssueQty"[^>]*value=""/.test(sheet));
  assert.strictEqual(countOf(sheet, /data-field="stIssueQty"[^>]*value="1"/g), 0);
});

test('the confirmation names the part, the bus, the card and what the book will say afterwards', () => {
  const l = asRole('u-store');
  l.win.Store._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '2', reused: false });
  const sheet = l.win.Store.issueSheet(model(l));
  assert(/Issue 2 pc Air Filter to RJ09PA6126, card j-4f2\. The book goes from 9 to 7\./.test(sheet),
    'the consequence is not in words: ' + (/st-confirm[^<]*<[^>]*>([^<]*)/.exec(sheet) || [])[0]);
  assert(!/aria-disabled="true"/.test(sheet.split('data-act="stIssueSave"')[1].slice(0, 40)),
    'a complete issue cannot be submitted');
});

/* CHANGED ON PURPOSE, round 3 (27 Nov 2026), order item 3. The part step's search box redrew the whole sheet on
 * every letter, the box with it (audit D4); it is now the one picker (v2/ui/picker.js), whose rows are plain
 * words, so a result carries its stock figure IN WORDS and the chosen part carries the figure with its age. The
 * reason the age is there is unchanged: `parts.qty` is replaced by the later write. */
test('the part step says each result\'s stock, and the chosen part\'s stock with its age, because parts.qty is replaced by the later write', () => {
  const l = asRole('u-store');
  l.win.Store._issue({ cardId: 'j-4f2', partId: null, search: '', qty: '', reused: false });
  const S = l.win.Store;
  S.issueSheet(model(l));
  const rows = S.pickItems(l.win.S.cache.parts || [], {});
  const air = rows.filter((r) => /Air Filter/.test(r.label))[0];
  assert(air && /9 pc in stock/.test(air.sub), 'a result does not say its stock: ' + JSON.stringify(air));
  l.win.Store._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '', reused: false });
  const chosen = l.win.Store.issueSheet(model(l));
  assert(/figure-note/.test(chosen), 'the chosen part\'s stock figure carries no age (§2.7 step 2)');
});

test('THE THREE WRITES, in this order and no other: ledger, then the book, then the card', async () => {
  const l = asRole('u-store');
  l.win.Store._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '2', reused: false });
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stIssueSave' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(l.db.order(), ['ledger', 'parts', 'jobcards'],
    'the writes are in another order: an interruption then leaves stock short with nothing to say where it went');
  const led = l.db.puts[0].obj;
  assert.strictEqual(led.type, 'out');
  assert.strictEqual(led.qty, 2);
  assert.strictEqual(led.jobId, 'j-4f2');
  assert.strictEqual(led.reason, 'Issued to job', 'the ledger reason is not the value v1 writes and reads');
  assert.strictEqual(l.db.puts[1].obj.qty, 7, 'the book did not come down');
  assert.deepEqual(l.db.puts[2].obj.partsUsed, [{ partId: 'p-ok', qty: 2, cost: 1300, reused: false }]);
});

test('a second issue of the same part merges into the one line the server merges by, and does not add a second', () => {
  const S = asRole('u-store').win.Store;
  const part = { id: 'p-ok', name: 'Air Filter', unit: 'pc', qty: 9, unitCost: 650 };
  const open = card({ partsUsed: [{ partId: 'p-ok', qty: 1, cost: 650, reused: false }] });
  const w = S.issueWrites(part, open, 2, false, { id: 'u-store' }, NOW);
  assert.strictEqual(w.card.partsUsed.length, 1, 'a second line was added for the same part');
  assert.strictEqual(w.card.partsUsed[0].qty, 3);
  assert.strictEqual(w.card.partsUsed[0].cost, 1950);
  const r = S.issueWrites(part, open, 2, true, { id: 'u-store' }, NOW);
  assert.strictEqual(r.card.partsUsed.length, 2, 'a reused part shares a line with a new one');
  assert.strictEqual(r.ledger.reason, 'Issued to job (reused)');
});

test('AN ISSUE IS NEVER BLOCKED BY THE BOOK: below zero it still saves, and the words say what the book now reads', async () => {
  const l = asRole('u-store');
  l.win.Store._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '11', reused: false });
  const sheet = l.win.Store.issueSheet(model(l));
  assert(!/aria-disabled="true"/.test(sheet.split('data-act="stIssueSave"')[1].slice(0, 40)),
    'an issue that takes the book below zero was refused, so the part leaves with no ledger row');
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stIssueSave' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(l.db.order()[0], 'ledger', 'the anti-pilferage row was not written');
  assert.strictEqual(l.db.puts[1].obj.qty, -2);
  const t = l.toasts[l.toasts.length - 1];
  const minus = new RegExp('The book now says ' + l.win.fmt.groupIndian(-2) + '\\. Count this part\\.');
  assert(minus.test(t.text), 'the negative book was not said out loud: ' + t.text);
});

test('an interrupted issue is said to be healing, not offered as a form to re-fill', () => {
  const l = asRole('u-store');
  const ledger = LEDGER.concat([{ id: 'l-9', partId: 'p-ok', type: 'out', qty: 2, jobId: 'j-4f2',
                                  reason: 'Issued to job', by: 'u-store', at: NOW - 60000 }]);
  const html = l.win.Store.render(model(l, { cache: { ledger: ledger } }));
  assert(/1 issue is still being matched to its card/.test(html), 'the half-finished state is hidden');
  assert.strictEqual(countOf(html, /data-act="stRetryIssue"/g), 0, 'the screen asks for the issue again');
});

/* =====================================================================================================
 * 6. THE SHELF COUNT AND ITS TRUST NUMBER
 * ===================================================================================================== */

test('the trust number is the share of counted lines that matched, with its age, and it is never a bare 0', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  const html = l.win.Store.render(model(l));
  assert(/The book matched the shelf on 2 of 3 lines counted\./.test(html), 'the trust number is missing');
  assert(/figure-note/.test(html), 'the trust number does not say when it was taken');
  assert(/Value short/.test(html) && /410/.test(html), 'the shrinkage value is not shown');
});

test('Saathi: the shelf ring draws the same share the trust line states (2 of 3 = 67), and no ring without counted lines', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  const html = l.win.Store.render(model(l));
  assert(/class="st-ring" data-pct="67"/.test(html), 'the ring does not draw 2 of 3 as 67 percent: ' + (html.match(/class="st-ring"[^>]*>/) || ['no ring'])[0]);
  assert(/stroke-dasharray="109\.\d 164"/.test(html), 'the ring arc is not 67 percent of the circle');
  const l2 = asRole('u-store', { cache: { audits: [] } });
  l2.win.Store.tab('store', 'counts');
  const none = l2.win.Store.render(model(l2, { cache: { audits: [] } }));
  assert(!/st-ring/.test(none), 'a ring was drawn for a shelf nobody has counted: 0 percent would be a claim');
});

test('Saathi: the two writes are two tiles, the first the primary, and a mechanic is given neither', () => {
  const l = asRole('u-store');
  const html = l.win.Store.render(model(l));
  assert(/class="st-tile st-tile-main" data-act="stIssue"/.test(html), 'Issue a part is not the main tile');
  assert(/class="st-tile" data-act="stReceive"/.test(html) && /Stock arrived/.test(html), 'Stock arrived is not the second tile');
  assert(/class="st-acts st-acts-2"/.test(html));
  const m = asRole('u-m1');
  assert(!/st-tile/.test(m.win.Store.render(model(m))), 'a tile was drawn for a reader who may not write');
});

test('a shelf nobody ever counted is the dash and its own sentence, not a zero', () => {
  const l = asRole('u-store', { cache: { audits: [] } });
  l.win.Store.tab('store', 'counts');
  const html = l.win.Store.render(model(l, { cache: { audits: [] } }));
  assert(/This shelf has never been counted/.test(html));
  assert(/data-state="unknown"/.test(html), 'never counted was drawn as a number');
  assert(/No count recorded/.test(html), 'the empty state is missing');
});

test('a count taken long ago says it may be out of date, which is a third state and not the second', () => {
  const l = asRole('u-store');
  const old = [Object.assign({}, AUDITS[0], { at: NOW - 200 * DAY })];
  const t = l.win.Store.trust(old, NOW);
  assert.strictEqual(t.stale, true);
  l.win.Store.tab('store', 'counts');
  const html = l.win.Store.render(model(l, { cache: { audits: old } }));
  assert(/data-state="stale"/.test(html), 'an old count is drawn as a current one');
  const fresh = l.win.Store.trust(AUDITS, NOW);
  assert.strictEqual(fresh.stale, false);
});

test('the count states, before anything is typed, that it is not saved until the button is pressed', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const html = l.win.Store.render(model(l));
  assert(/This count is not saved until you press Save count\. Do not close the app\./.test(html),
    'the honest state is not stated, and the data model cannot keep the promise instead');
  assert(/aria-disabled="true"/.test(html.split('data-act="stSaveCount"')[1].slice(0, 60)),
    'Save count works with nothing typed');
});

test('offline, the count says it saves on this phone and sends later', () => {
  const l = asRole('u-store', { offline: true });
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const html = l.win.Store.render(model(l, { offline: true }));
  assert(/This count saves on this phone and sends when there is signal\./.test(html));
});

test('a blind count does not draw the book figure, and a full one does', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const blind = l.win.Store.render(model(l));
  assert.strictEqual(countOf(blind, /st-book/g), 0,
    'the book figure is on screen during a blind count, so anybody can type what the book says');
  l.win.Store._session({ mode: 'full', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const full = l.win.Store.render(model(l));
  assert(countOf(full, /st-book/g) > 0, 'a full count hides the book it is meant to reconcile against');
});

test('the mode is chosen once, in the opening sheet, and cannot be changed mid-count', () => {
  const l = asRole('u-store');
  const sheet = l.win.Store.countSheet(model(l));
  assert(/data-field="stCountMode"/.test(sheet), 'the opening sheet does not ask how the count will be taken');
  assert(/Count without the book showing \(blind\)/.test(sheet));
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const running = l.win.Store.render(model(l));
  assert.strictEqual(countOf(running, /data-field="stCountMode"/g), 0,
    'the mode can be switched halfway, which makes a blind count not blind while the record says it was');
});

test('a count session is scoped to one category, not 2,384 parts', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: {} });
  const v = l.win.Store.model(model(l));
  assert.strictEqual(v.count.session.rows.length, 2, 'the session is not scoped to its category');
  const html = l.win.Store.render(model(l));
  assert(rowCount(html) < 50, 'a count session drew the whole catalogue');
});

/* CHANGED ON PURPOSE (small rules R6a): the server sets a count by its ledger row and no longer reads the number off the
 * part, so the row comes before the part, and where the store can write them together none is saved without the others. */
test('saving a count writes audits FIRST, then one append-only ledger row each, then the corrected parts', async () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' },
                         typed: { 'p-low': '1', 'p-ok': '9' } });
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stSaveCount' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(l.db.order(), ['audits', 'ledger', 'parts'],
    'the audit row is not written first, so an interruption leaves corrected stock with nothing to explain it');
  const a = l.db.puts[0].obj;
  assert.strictEqual(a.mode, 'blind');
  assert.strictEqual(a.lines.length, 2, 'a line nobody counted was written as a count');
  assert.strictEqual(a.shrinkValue, 820, 'the shortfall value is wrong: ' + a.shrinkValue);
  assert.strictEqual(a.foundValue, 0);
  assert.strictEqual(l.db.puts[2].obj.qty, 1, 'the counted figure did not reach the book');
  assert.strictEqual(l.db.puts[1].obj.reason, 'Audit shortfall (shrinkage)');
  assert.strictEqual(l.db.puts[1].obj.type, 'out');
});

test('a count and a delivery are each ONE write of all their records, the stock lines before the parts, and one that fails keeps what was typed', async () => {
  const press = async (l, act) => {
    await l.win.Store.onClick({ target: target({ attrs: { 'data-act': act } }), preventDefault: function () {} });
    await new Promise((r) => setTimeout(r, 20));
  };
  const together = (l, fails) => {
    const calls = [];
    l.db.putMany = async (entries) => { calls.push(entries.map((e) => [e.store, JSON.parse(JSON.stringify(e.obj))])); if (fails) throw new Error('disk'); };
    return calls;
  };
  const session = () => ({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: { 'p-low': '1', 'p-ok': '9' } });
  const draft = () => ({ supplier: 'NEW TYRE CO', billNo: 'MT-993', total: 1300, model: '', paid: 'pending', lines: [
    { key: 'k1', partId: 'p-ok', qty: 2, rate: 650 }, { key: 'k2', newName: 'Test Hose', qty: 3, rate: '' }, { key: 'k3', partId: 'p-ok', qty: 1, rate: 700 },
    { key: 'k4', newName: 'Test Clip', qty: 0.4, rate: 5 }] });
  const l = asRole('u-store');
  l.win.Store.tab('store', 'counts');
  l.win.Store._session(session());
  let calls = together(l);
  await press(l, 'stSaveCount');
  assert.deepEqual(calls.map((c) => c.map((e) => e[0])), [['audits', 'ledger', 'parts']], 'the count: ' + JSON.stringify(calls));
  assert.deepEqual(l.db.puts, [], 'and nothing beside it');
  l.win.Store._receive({ photos: [], reading: false, draft: draft() });
  calls = together(l);
  await press(l, 'stReceiveSave');
  assert.strictEqual(calls.length, 1, JSON.stringify(l.toasts));
  assert.deepEqual(calls[0].map((e) => e[0]), ['ledger', 'ledger', 'ledger', 'vendors', 'purchases', 'parts', 'parts', 'parts']);
  assert.deepEqual(l.db.puts, [], 'and nothing beside it');
  /* what each line cost, said on the line: nothing typed is said too, or the server takes the line for one of an older app */
  assert.deepEqual(calls[0].slice(0, 3).map((e) => e[1].rate), [650, 0, 700]);
  assert.strictEqual(calls[0][0][1].partId, 'p-ok');
  assert.deepEqual(calls[0].slice(5).map((e) => [e[1].name, e[1].qty]).filter((x) => /^Test/.test(x[0])), [['Test Hose', 3], ['Test Clip', 0]],
    'a part made on the bill is one record, its first stock on it, and it is made with none on it too');
  /* it did not go through: nothing is on this device, so everything typed is still on the sheet */
  l.win.Store.tab('store', 'counts');
  l.win.Store._session(session());
  together(l, true);
  await press(l, 'stSaveCount');
  l.win.Store._receive({ photos: [], reading: false, draft: draft() });
  await press(l, 'stReceiveSave');
  assert.deepEqual(l.toasts.slice(-2).map((t) => [t.text, t.kind]), [['Not saved. Try again.', 'bad'], ['Not saved. Try again.', 'bad']]);
  assert(l.win.Store._receive().draft.lines.length === 4 && l.win.Store._session().typed['p-low'] === '1', 'what was typed is gone');
  assert.deepEqual(l.db.puts, []);
});

test('Save count asks for the consequence in words first, and a refused confirmation writes nothing', async () => {
  const l = asRole('u-store', { confirm: false });
  l.win.Store.tab('store', 'counts');
  l.win.Store._session({ mode: 'blind', scope: { kind: 'category', value: 'Filters' }, typed: { 'p-low': '1' } });
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stSaveCount' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(l.confirms.length, 1, 'a count saved with no confirmation');
  assert(/Save this count\? 1 parts will be corrected\./.test(l.confirms[0].text),
    'the confirmation does not name the consequence: ' + l.confirms[0].text);
  assert.deepEqual(l.db.puts, [], 'Cancel wrote the count anyway');
});

test('a line that matches the book is recorded as counted and corrects nothing', () => {
  const S = asRole('u-store').win.Store;
  const w = S.countWrites({ mode: 'full', scope: { kind: 'category', value: 'Filters' }, typed: { 'p-ok': '9' } },
                           STOCKED, { id: 'u-store' }, NOW);
  assert.strictEqual(w.audit.lines.length, 1);
  assert.strictEqual(w.audit.lines[0].variance, 0);
  assert.strictEqual(w.parts.length, 0, 'a part that matched was written for nothing');
  assert.strictEqual(w.ledger.length, 0);
  assert.strictEqual(w.audit.shrinkValue, 0);
});

test('a surplus and a shortfall are two numbers and never one net figure', () => {
  const S = asRole('u-store').win.Store;
  const w = S.countWrites({ mode: 'full', scope: { kind: 'all', value: '' }, typed: { 'p-low': '1', 'p-ok': '11' } },
                           STOCKED, { id: 'u-store' }, NOW);
  assert.strictEqual(w.audit.shrinkValue, 820);
  assert.strictEqual(w.audit.foundValue, 1300);
  /* each correction's line says what was counted: the server sets the book by it (small rules R6a) */
  assert.strictEqual(JSON.stringify(w.ledger.map((r) => [r.partId, r.counted]).sort()), JSON.stringify([['p-low', 1], ['p-ok', 11]]));      // the arrays are the page's own
  assert.strictEqual(w.ledger.filter((r) => r.type === 'in')[0].reason, 'Audit surplus');
});

/* =====================================================================================================
 * 7. CAPABILITIES — absent, never disabled
 * ===================================================================================================== */

test('a mechanic sees Catalogue and Pieces and nothing else, and the two writes are absent from the DOM', () => {
  const l = asRole('u-m1');
  const html = l.win.Store.render(model(l));
  const v = l.win.Store.model(model(l));
  assert.deepEqual(v.tabs, ['catalogue', 'pieces'], 'a mechanic was given a tab they cannot use');
  assert.strictEqual(countOf(html, /data-act="stIssue"|data-act="stReceive"/g), 0,
    'the writes were drawn for a reader who holds only viewStore');
  assert.strictEqual(countOf(html, /aria-disabled/g), 0,
    'a control the mechanic may not use was disabled instead of absent');
  assert.strictEqual(countOf(html, /data-tab="counts"|data-tab="bills"|data-tab="requests"/g), 0);
});

test("the mechanic's empty catalogue sends them to their job card, which is where asking for a part lives", () => {
  const l = asRole('u-m1', { cache: { parts: [] } });
  const html = l.win.Store.render(model(l, { cache: { parts: [] } }));
  assert(/To ask for a part, open your job card\./.test(html));
  assert.strictEqual(countOf(html, /data-act="stIssue"/g), 0);
});

test('a storekeeper sees the counter first, then the catalogue, pieces and bills, and both writes', () => {
  const l = asRole('u-store', { counter: true });
  assert.strictEqual(l.win.Store.model(model(l)).tab, 'counter', 'the store login does not open on the counter');
  const v = l.win.Store.model(model(l));
  assert.deepEqual(v.tabs, ['counter', 'catalogue', 'pieces', 'bills']);
  const html = l.win.Store.render(model(l));
  assert(/data-act="stIssue"/.test(html) && /data-act="stReceive"/.test(html));
});

test('the screen declares viewStore in Caps.SCREENS, and the capabilities it uses inside are listed there too', () => {
  const { win } = load({});
  const s = win.Caps.SCREENS.store;
  assert.deepEqual(s.declares, ['viewStore']);
  for (const cap of ['issuePart', 'receiveStock', 'bills', 'manageComponents']) {
    assert(s.gates.indexOf(cap) >= 0, cap + ' is used by the screen and is not in its gates list');
  }
  assert.strictEqual(win.Caps.can('mechanic', 'viewStore'), true);
  assert.strictEqual(win.Caps.can('mechanic', 'issuePart'), false);
});

test('the row-level Issue control exists at desk for somebody who may issue, and not at all for somebody who may not', () => {
  const store = asRole('u-store');
  const deskStore = store.win.Store.render(model(store, { density: 'desk' }));
  assert(/data-act="stIssuePart"/.test(deskStore), 'the desk row has no Issue control');
  const mech = asRole('u-m1');
  const deskMech = mech.win.Store.render(model(mech, { density: 'desk' }));
  assert.strictEqual(countOf(deskMech, /data-act="stIssuePart"/g), 0);
});

/* =====================================================================================================
 * 8. THE `bills` SPLIT, AND THE VENDOR BEHIND THE BILL
 * ===================================================================================================== */

test('no fleet-wide spend total and no fleet stock value appears anywhere on this screen', () => {
  const l = asRole('u-store');
  let html = '';
  for (const t of ['counter', 'catalogue', 'pieces', 'bills']) {
    l.win.Store.tab('store', t);
    html += l.win.Store.render(model(l));
  }
  html += l.win.Store.billSheet(model(l), 'pur-1');
  assert.strictEqual(countOf(html, /30 days|this month|this year|last 30|per km|\/km/gi), 0,
    'a period or per-km total reached the Store screen: that is Money\'s (§2.1)');
  // 28,400 + 11,000 + 90,000 would be the fleet figure; it must not be drawn.
  assert.strictEqual(countOf(html, /1,29,400|129400/g), 0, 'a sum across vendors was drawn');
});

test("one vendor's unpaid bills are the list, the count and their sum, and nothing wider", () => {
  const l = asRole('u-store');
  const u = l.win.Store.vendorUnpaid(BILLS, 'vend-1029', 'MIDAS TYRE');
  assert.strictEqual(u.count, 2);
  assert.strictEqual(u.sum, 39400, 'the vendor sum is wrong: ' + u.sum);
  assert.strictEqual(u.rows.filter((b) => b.paymentStatus === 'paid').length, 0, 'a paid bill is in the unpaid list');
  const other = l.win.Store.vendorUnpaid(BILLS, 'vend-1036', 'Volvo');
  assert.strictEqual(other.count, 0);
  assert.strictEqual(other.sum, 0);
});

test('the vendor card holds the vendor, the phone as a tel link, and that vendor s unpaid bills', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'bills');
  l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stOpenVendor', 'data-vendor': 'vend-1029' } }),
                        preventDefault: function () {} });
  const html = l.win.Store.render(model(l));
  assert(/MIDAS TYRE/.test(html));
  assert(/href="tel:9799932999"/.test(html), 'the phone is not dialable');
  assert(/08AMHPG4748G1ZY/.test(html), 'the GSTIN is missing');
  assert(/2 unpaid bills/.test(html), 'the unpaid count is missing');
  assert(/39,400/.test(html), 'the unpaid sum for this vendor is missing');
});

/* CHANGED ON PURPOSE, round 6 (item 7; REPORT.md E6): "No bill number" headed every bill in the list, which says who a
 * bill is from and what was bought, as the old app's does (app.js:6794, :7402). It is a detail now: on the bill
 * itself, and not in the list. The list's rows are headed by the supplier. */
test('a bill with no number says so on the bill, the list is headed by the supplier, and a paid bill and an unpaid one do not look alike', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'bills');
  const html = l.win.Store.render(model(l));
  assert(!/No bill number/.test(html), 'the list heads a bill "No bill number"');
  assert(/<div class="t">MIDAS TYRE<\/div>/.test(html), 'a bill row is not headed by its supplier');
  assert(/No bill number/.test(l.win.Store.billSheet(model(l), 'pur-2')), 'the bill with no number does not say so on the bill');
  assert(/ Unpaid</.test(html) && / Paid</.test(html));
  assert(countOf(html, /badge-warn/g) >= 2 && countOf(html, /badge-ok/g) >= 1,
    'the payment states carry no mark of their own');
});

/* CHANGED ON PURPOSE (small rules R1): Mark paid was the storekeeper's here and in R9.9. It is the owner's and the
 * supervisor's now, so the supervisor marks. */
test('a saved bill says in words that it cannot be changed, and Mark paid is a control that works', async () => {
  const l = asRole('u-sup');
  const sheet = l.win.Store.billSheet(model(l), 'pur-1');
  assert(/A saved bill cannot be changed\. Ask a supervisor\./.test(sheet));
  assert(/data-act="stMarkPaid"/.test(sheet));
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stMarkPaid', 'data-bill': 'pur-1' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(l.db.puts.length, 1);
  const b = l.db.puts[0].obj;
  assert.strictEqual(b.paymentStatus, 'paid');
  assert.strictEqual(b.paidBy, 'u-sup');
  assert(b.paidAt > 0);
  assert.strictEqual(b.amount, 28400, 'marking a bill paid changed another field');
  assert.strictEqual(b.billNo, 'MT-991');
});

test('a paid bill draws no Mark paid control at all', () => {
  const l = asRole('u-sup');
  const sheet = l.win.Store.billSheet(model(l), 'pur-3');
  assert.strictEqual(countOf(sheet, /data-act="stMarkPaid"/g), 0);
});

test('a storekeeper reads Paid or Unpaid and is offered neither the button nor the choice; their delivery is entered unpaid', async () => {
  const l = asRole('u-store');
  const sheet = l.win.Store.billSheet(model(l), 'pur-1');
  assert(/28,400/.test(sheet) && /MIDAS TYRE/.test(sheet), 'the bill itself is not drawn');
  assert.strictEqual(countOf(sheet, /data-act="stMarkPaid"/g), 0, 'the storekeeper is offered Mark paid');
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stMarkPaid', 'data-bill': 'pur-1' } }), preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(l.db.puts, [], 'a press from an old page wrote the payment');
  const draft = () => ({ supplier: 'MIDAS TYRE', billNo: 'MT-992', total: 1300, model: '', paid: 'pending', lines: [{ key: 'k1', partId: 'p-ok', qty: 2, rate: 650 }] });
  l.win.Store._receive({ photos: [{ url: 'u1' }], reading: false, draft: draft() });
  assert.strictEqual(countOf(l.win.Store.receiveSheet(model(l)), /stBillPaid/g), 0, 'the storekeeper is asked Unpaid or Paid');
  /* a draft that says paid all the same is entered unpaid */
  l.win.Store._receive({ photos: [], reading: false, draft: Object.assign(draft(), { paid: 'paid' }) });
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stReceiveSave' } }), preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 20));
  const bill = l.db.puts.filter((p) => p.store === 'purchases')[0];
  assert(bill, 'the delivery was not saved: ' + JSON.stringify(l.toasts));
  assert.deepStrictEqual([bill.obj.paymentStatus, bill.obj.paidAt, bill.obj.paidBy], ['pending', null, null]);
  const s = asRole('u-sup');
  s.win.Store._receive({ photos: [], reading: false, draft: draft() });
  assert.strictEqual(countOf(s.win.Store.receiveSheet(model(s)), /data-field="stBillPaid"/g), 1, 'the supervisor lost the choice');
});

/* =====================================================================================================
 * 9. RECEIVE STOCK
 * ===================================================================================================== */

test('offline, the receive sheet says so BEFORE anything is filled in, and offers no reading', () => {
  const l = asRole('u-store', { offline: true });
  l.win.Store._receive({ photos: [], draft: null, reading: false });
  const sheet = l.win.Store.receiveSheet(model(l, { offline: true }));
  assert(/No signal\. The photo is saved\. The reading needs signal\./.test(sheet));
  assert.strictEqual(countOf(sheet, /data-act="stReadBill"/g), 0, 'the reading was offered with no signal');
  assert(/photo-add/.test(sheet), 'the photo cannot be taken offline, and it is a local write');
});

test('a bill photographed and not read is not a record yet, and the sheet says so', () => {
  const l = asRole('u-store');
  l.win.Store._receive({ photos: [{ url: 'u1' }], draft: null, reading: false });
  const sheet = l.win.Store.receiveSheet(model(l));
  assert(/Not saved yet/.test(sheet));
  assert(/aria-disabled="true"/.test(sheet), 'a bill with no reading could be saved');
});

test('the reading is a draft: the model is named, every field is editable, and nothing is saved as read', () => {
  const l = asRole('u-store');
  l.win.Store._receive({ photos: [{ url: 'u1' }], reading: false, draft: {
    supplier: 'MIDAS TYRE', billNo: 'MT-992', total: 4200, model: 'claude-x',
    lines: [{ partId: 'p-ok', qty: 2, rate: 650 }, { text: 'SOME OTHER THING', qty: 1, rate: 90 }]
  } });
  const sheet = l.win.Store.receiveSheet(model(l));
  assert(/Read by claude-x\. Check every line\./.test(sheet), 'the reader is not named');
  assert(/data-field="stBillSupplier"[^>]*value="MIDAS TYRE"/.test(sheet));
  assert(/Not matched to a part — these do not change stock/.test(sheet), 'an unmatched line was dropped');
  assert(/SOME OTHER THING/.test(sheet), 'the unmatched line itself is gone');
  /* CHANGED ON PURPOSE, round 3: the count is the PIECES that go into stock (2), not the lines (1). "Saving adds 1
   * items" for a line of two was not the stock consequence the sheet exists to state (§2.7 (c) step 4). */
  assert(/Saving adds 2 items to stock\./.test(sheet), 'the stock consequence is not in words');
});

/* The reading needs the server, and every call to the server in v2 goes through v2/sync.js. CHANGED ON PURPOSE,
 * round 3 (order item 4): this held the screen to asking for `Sync.bill`, which never existed -- the function is
 * `Sync.aiBill` (v2/sync.js) -- so the check pinned the very reason no bill was ever read. The rule it was for, no
 * connection of the screen's own, is unchanged. */
test('the screen opens no connection of its own: the reading is Sync s to make', () => {
  const src = stripComments(STORE_JS);
  assert.strictEqual(countOf(src, /\bfetch\s*\(/g), 0,
    'a screen reached the network directly, which puts an auth header in a drawing file');
  assert(/Sync\.aiBill/.test(src), 'the screen does not ask Sync for the reading at all');
  assert(!/Sync\.bill\b/.test(src), 'the screen asks for Sync.bill, which does not exist');
});

test('with no reader on the device the reading control is absent, and the bill is entered by hand instead', () => {
  const l = asRole('u-store');
  l.win.Store._receive({ photos: [{ url: 'u1' }], draft: null, reading: false });
  const sheet = l.win.Store.receiveSheet(model(l));
  assert.strictEqual(countOf(sheet, /data-act="stReadBill"/g), 0,
    'a control that cannot work was drawn');
  assert(/data-act="stHandBill"/.test(sheet), 'there is no way to record the bill at all');
  l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stHandBill' } }), preventDefault: function () {} });
  const after = l.win.Store.receiveSheet(model(l));
  assert(/Entered by hand\. Nothing was read for you\./.test(after),
    'a hand-entered bill claims to have been read');
  assert(/data-field="stBillSupplier"/.test(after), 'the hand draft has no fields');
});

/* CHANGED ON PURPOSE, round 3: the reader is `Sync.aiBill`, and it answers in the server's shape ({ok, bill,
 * model}, sync_server.py read_bill), not the shape this check invented for a `Sync.bill` that never existed. */
test('when Sync grows a bill reader, the screen uses it and names the model that read it', async () => {
  const l = asRole('u-store');
  l.win.Sync.aiBill = async () => ({ ok: true, model: 'claude-y',
                                     bill: { supplier: 'MIDAS TYRE', billNo: 'MT-993', total: 650,
                                             lines: [{ name: 'Air Filter', partNo: '', qty: 1, rate: 650 }] } });
  l.win.Store._receive({ photos: [{ url: 'u1' }], draft: null, reading: false });
  const sheet = l.win.Store.receiveSheet(model(l));
  assert(/data-act="stReadBill"/.test(sheet), 'the reading was not offered although the device can read');
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stReadBill' } }),
                              preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert(/Read by claude-y\. Check every line\./.test(l.win.Store.receiveSheet(model(l))));
});

/* =====================================================================================================
 * THE OPEN RECEIVE SHEET ON THE PAGE (round 7's branch, the audit's point 11 of 29 Nov: its breaks p06, p08 and p09
 * of round 6b's point 7 were caught by no check, here or in test_v2_bill_signal_browser.js). followSignal() draws a
 * sheet's three boxes again -- the offline line, "Read the bill", the photo -- and only a sheet on the page shows what
 * it does, so the page holds one here: its three boxes cut from the screen's own markup, each counting the times it is
 * drawn again (el().inserts). A box answers the one question followSignal asks of it, and no other.
 * ===================================================================================================== */
const PHOTO = 'data:image/jpeg;base64,AAAA';
const tick = () => new Promise((r) => setTimeout(r, 0));
function box(html) {
  const b = el('div');
  b.html = html;                                   // as the sheet drew it: not a redraw
  b.find = (sel) => {
    if (sel === '.st-warn') return /class="st-warn"/.test(b.html) ? el('p') : null;
    if (sel === '[data-act="stReadBill"]') return /data-act="stReadBill"/.test(b.html) ? el('button') : null;
    if (sel === '.photos-hint:not(.photos-refused)') {
      return (b.html.match(/class="photos-hint[^"]*"/g) || []).some((c) => !/photos-refused/.test(c)) ? el('p') : null;
    }
    throw new Error('a box of the receive sheet was asked for ' + sel + ', which this page does not answer');
  };
  return b;
}
function receiveBoxes(sheet) {
  const cut = (open, ends) => {
    const a = sheet.indexOf(open);
    if (a < 0) return null;
    const from = a + open.length;
    const b = Math.min.apply(null, ends.map((e) => sheet.indexOf(e, from)).filter((i) => i >= 0));
    return sheet.slice(from, b);
  };
  const signal = cut('<div data-receive-signal>', ['</div><div data-receive-photo>']);
  const photo = cut('<div data-receive-photo>', ['</div><p class="st-sub">', '</div><span data-receive-read>']);
  const read = cut('<span data-receive-read>', ['</span>']);
  assert(signal !== null && photo !== null, 'the sheet has not got its boxes: ' + sheet.slice(0, 300));
  const out = { signal: box(signal), photo: box(photo), read: read === null ? null : box(read) };
  out.sheet = el('div');
  out.sheet.find = (sel) => ({ '[data-receive-signal]': out.signal, '[data-receive-read]': out.read,
                               '[data-receive-photo]': out.photo })[sel] || null;
  return out;
}
// The sheet drawn as it is now, put on the page, and the screen drawn again (render, which runs followSignal).
async function onPage(l, offline) {
  const b = receiveBoxes(l.win.Store.receiveSheet(model(l, { offline: offline })));
  l.dom.receive = b.sheet;
  return b;
}
async function redraw(l, offline) { l.win.navigator.onLine = !offline; l.win.Store.render(model(l, { offline: offline })); await tick(); }
const drawn = (b) => ({ line: b.signal.inserts, read: b.read ? b.read.inserts : null, photo: b.photo.inserts });

// p06: "Read the bill" is not offered again once a reading has filled the sheet, and the signal coming back does not
// put it back.
async function readingFilled(o) {
  const l = asRole('u-store', o);
  l.win.Sync.aiBill = async () => ({ ok: false });
  l.win.Store._receive({ photos: [PHOTO], reading: false, working: false,
                         draft: { supplier: 'MIDAS TYRE', billNo: 'MT-1', total: 650, model: 'claude-x', lines: [] } });
  const sheet = l.win.Store.receiveSheet(model(l));
  assert.strictEqual(countOf(sheet, /data-act="stReadBill"/g), 0, 'a sheet a reading has filled offers "Read the bill" again');
  l.win.navigator.onLine = false;
  const b = await onPage(l, true);                 // drawn with no signal: no reading offered
  await redraw(l, false);                          // the signal back
  assert(!/data-act="stReadBill"/.test(b.read.html), 'the signal back put "Read the bill" on a sheet a reading has filled');
}
// p08: each box is drawn again only when what it says changes; a redraw with nothing changed leaves the three as they
// were (a button replaced under a press loses the press), and the signal going draws all three again.
async function onlyWhenChanged(o) {
  const l = asRole('u-store', o);
  l.win.Sync.aiBill = async () => ({ ok: false });
  const states = [
    ['the signal, a photo, no reading yet', false, { photos: [PHOTO], draft: null, reading: false, working: false }],
    ['no signal, the photo on this phone', true, { photos: [PHOTO], draft: null, reading: false, working: false }],
    ['a bill typed by hand, the signal', false, { photos: [PHOTO], draft: 'hand', reading: false, working: false }]
  ];
  for (const [name, offline, r] of states) {
    l.win.navigator.onLine = !offline;
    l.win.Store._receive(Object.assign({}, r, { draft: null }));
    if (r.draft === 'hand') l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stHandBill' } }), preventDefault: function () {} });
    const b = await onPage(l, offline);
    await redraw(l, offline);
    const d = drawn(b);
    assert(!d.line && !d.read && !d.photo, name + ': drawn again with nothing changed: ' + JSON.stringify(d));
  }
  // And it does follow the signal: with it gone, the line, "Read the bill" and the photo's words are each drawn again.
  l.win.navigator.onLine = true;
  l.win.Store._receive({ photos: [PHOTO], draft: null, reading: false, working: false });
  const b = await onPage(l, false);
  await redraw(l, true);
  const d = drawn(b);
  assert(d.line === 1 && d.read === 1 && d.photo === 1, 'the signal gone did not draw each box again once: ' + JSON.stringify(d));
  assert(/class="st-warn"/.test(b.signal.html) && !/stReadBill/.test(b.read.html), 'drawn again, but not with what is true now');
}
// p09: while a save is under way the sheet is left as it is. A bill typed by hand with no signal is being saved (a
// save is a local write, so it can be made with no signal) and the signal comes back: drawn again, the sheet would
// offer "Read the bill" beside "Saving", and a press would start a reading of a bill being saved, its answer thrown
// away when the save closes the sheet.
async function notWhileSaving(o) {
  const l = asRole('u-store', o);
  l.win.Sync.aiBill = async () => ({ ok: false });
  l.win.navigator.onLine = false;
  l.win.Store._receive({ photos: [PHOTO], draft: null, reading: false, working: false });
  l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stHandBill' } }), preventDefault: function () {} });
  const r = l.win.Store._receive();
  r.working = true;                                // Save pressed: "Saving"
  const b = await onPage(l, true);
  assert(/Saving/.test(l.win.Store.receiveSheet(model(l, { offline: true }))), 'the sheet does not say it is saving');
  await redraw(l, false);                          // the signal back while it saves
  const d = drawn(b);
  assert(!d.line && !d.read && !d.photo && !/stReadBill/.test(b.read.html),
    'the sheet was drawn again while it was being saved, and offers "Read the bill" beside "Saving": ' + JSON.stringify(d));
}

test('point 11 (p06): "Read the bill" is not offered once a reading has filled the sheet, and the signal back does not put it back', () => readingFilled());
test('point 11 (p08): a redraw with nothing changed draws none of the sheet\'s three boxes again; the signal going draws each', () => onlyWhenChanged());
test('point 11 (p09): a sheet being saved is not drawn again when the signal comes back, so it offers no reading beside "Saving"', () => notWhileSaving());

// Each rule broken once, in a copy of the screen in its own context: the check must fail on it.
function breakOnce(name, find, now, check) {
  test('MUTANT must fail: ' + name, async () => {
    const src = read(V2('screens', 'store.js'));
    assert.strictEqual(src.split(find).length, 2, 'the text this break changes is not in store.js once, so it proves nothing');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
    const f = path.join(dir, 'store.js');
    fs.writeFileSync(f, src.replace(find, now));
    let failed = null;
    try { await check({ screen: f }); } catch (e) { failed = String(e.message || e); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    assert(failed && !/proves nothing|this page does not answer|has not got its boxes/.test(failed),
      'the broken screen still passed the check' + (failed ? ' (it failed for the wrong reason: ' + failed + ')' : ''));
    console.log('        it fails at: ' + failed.split('\n')[0].slice(0, 170));
  });
}
breakOnce('p06, "Read the bill" offered again after a reading has filled the sheet',
  ' && !(r.draft && r.draft.model)', '', readingFilled);
breakOnce('p08, "Read the bill" drawn again at every redraw',
  "if (rd && !!rd.querySelector('[data-act=\"stReadBill\"]') !== (read !== '')) rd.innerHTML = read;",
  'if (rd) rd.innerHTML = read;', onlyWhenChanged);
breakOnce('p08, the offline line drawn again at every redraw',
  "if (sig && !!sig.querySelector('.st-warn') !== offline) sig.innerHTML = signalHtml(offline);",
  'if (sig) sig.innerHTML = signalHtml(offline);', onlyWhenChanged);
breakOnce('p08, the photo drawn again at every redraw',
  "if (pho && !!pho.querySelector('.photos-hint:not(.photos-refused)') !== held) pho.innerHTML = gridHtml(offline);",
  'if (pho) pho.innerHTML = gridHtml(offline);', onlyWhenChanged);
breakOnce('p08, the sheet not following the signal at all',
  '    if (!receive || receive.reading || receive.working) return;\n    var d = doc();',
  '    if (!receive || receive.reading || receive.working || true) return;\n    var d = doc();', onlyWhenChanged);
breakOnce('p09, the sheet drawn again while it is being saved',
  '    if (!receive || receive.reading || receive.working) return;\n    var d = doc();',
  '    if (!receive) return;\n    var d = doc();', notWhileSaving);

test('receiving writes vendors (only when new), purchases, then parts and ledger — and re-averages the price', () => {
  const S = asRole('u-store').win.Store;
  const draft = { supplier: 'MIDAS TYRE', billNo: 'MT-992', total: 1300, model: 'm',
                  lines: [{ partId: 'p-ok', qty: 1, rate: 750 }, { text: 'UNKNOWN', qty: 1, rate: 10 }] };
  const w = S.receiveWrites(draft, STOCKED, VENDORS, { id: 'u-store' }, NOW);
  assert.strictEqual(w.vendor, null, 'an existing supplier was duplicated: 03 §9 trap 25');
  assert.strictEqual(w.purchase.vendorId, 'vend-1029');
  assert.strictEqual(w.parts.length, 1);
  assert.strictEqual(w.parts[0].qty, 10, 'the stock did not go up');
  assert.strictEqual(w.parts[0].unitCost, 660, 'the price was not re-averaged: ' + w.parts[0].unitCost);
  assert.strictEqual(w.ledger[0].type, 'in');
  assert.strictEqual(w.ledger[0].reason, 'Purchase from MIDAS TYRE');
  assert.strictEqual(w.unmatched, 1);
  assert(/UNKNOWN/.test(w.purchase.items), 'an unmatched line left the record entirely');
  const fresh = S.receiveWrites(Object.assign({}, draft, { supplier: 'NEW TYRE CO' }), STOCKED, VENDORS,
                                { id: 'u-store' }, NOW);
  assert(fresh.vendor && fresh.vendor.name === 'NEW TYRE CO', 'a new supplier was not registered');
});

/* =====================================================================================================
 * 10. PIECES — the per-piece register and its warranty
 * ===================================================================================================== */

test('warranty has three forms that never look alike, and an absent one is never "ended"', () => {
  const S = asRole('u-store').win.Store;
  assert.strictEqual(S.warranty({ boughtAt: NOW - 30 * DAY, warrantyMonths: 36 }, NOW).kind, 'in');
  assert.strictEqual(S.warranty({ boughtAt: NOW - 900 * DAY, warrantyMonths: 12 }, NOW).kind, 'ended');
  assert.strictEqual(S.warranty({ boughtAt: NOW - 900 * DAY }, NOW).kind, 'none',
    'a piece with no warranty recorded was called ended, and 0 of 2,384 seeded parts carry one');
  assert.strictEqual(S.warranty({ warrantyMonths: 12 }, NOW).kind, 'none');
  assert.strictEqual(S.warranty({}, NOW).kind, 'none');
});

test('the piece sheet names the warranty state in words, and the never-recorded one says exactly that', () => {
  const l = asRole('u-store');
  assert(/In warranty to /.test(l.win.Store.pieceSheet(model(l), 'c-t1')));
  assert(/Warranty ended /.test(l.win.Store.pieceSheet(model(l), 'c-t2')));
  const none = l.win.Store.pieceSheet(model(l), 'c-b1');
  assert(/No warranty recorded/.test(none));
  assert.strictEqual(countOf(none, /Warranty ended/g), 0);
});

test('the register row carries the kind mark, the label and serial, the state as a word, and the bus', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'pieces');
  const html = l.win.Store.render(model(l));
  assert(/Tyre FR · MRF-9921/.test(html));
  assert(/ In service</.test(html) && / Sent out for repair</.test(html), 'a piece state is colour alone');
  assert(/RJ09PA6126/.test(html));
  assert(/No serial number|BAT-1/.test(html));
});

test('a piece with no position says so, and life used is the dash when the odometer it was fitted at is unknown', () => {
  const l = asRole('u-store');
  const two = l.win.Store.pieceSheet(model(l), 'c-t2');
  assert(/Position not recorded/.test(two));
  assert(/data-state="unknown"/.test(two), 'life used was drawn as 0 km on a piece with no fitted reading');
  const one = l.win.Store.pieceSheet(model(l), 'c-t1');
  assert(/34,000/.test(one), 'life used is not the bus odometer less the fitted reading');
  assert(/Refurbished 0 of 2 times/.test(one));
});

test('the whole life of a piece is here: its history, newest first, with what each step cost', () => {
  const l = asRole('u-store');
  const html = l.win.Store.pieceSheet(model(l), 'c-t1');
  assert(/What has happened to this piece/.test(html));
  assert(/>Fitted · /.test(html), 'the history is not in words');
});

/* =====================================================================================================
 * 11. THE SCREEN'S OWN RULES
 * ===================================================================================================== */

test('no .figure-note sits inside a row of any list on the screen, at either density', () => {
  for (const density of ['yard', 'desk']) {
    const l = asRole('u-store');
    for (const t of ['counter', 'catalogue', 'pieces', 'bills']) {
      l.win.Store.tab('store', t);
      const html = l.win.Store.render(model(l, { density: density }));
      const rows = html.split(/class="v2row/).slice(1);
      for (const r of rows) {
        const row = r.split('</a>')[0].split('</button>')[0].split('</div></div>')[0];
        assert.strictEqual(countOf(row, /figure-note/g), 0,
          'an age inside a ' + t + ' row at ' + density + ': it triples the row height and runs once per row');
      }
    }
  }
});

test('a tab changes the view and never pushes a route, so a back press leaves the screen', () => {
  const l = asRole('u-store');
  l.win.Store.render(model(l));
  l.win.Router.register('store', l.win.Store);
  l.win.Router.go('store', null);
  const before = l.win.Router.current();
  const r = click(l, { attrs: { 'data-tab': 'bills' } });
  assert.strictEqual(l.win.Store.tab('store'), 'bills', 'the tab did not change');
  assert.deepEqual(l.win.Router.current(), before, 'a tab pushed a route');
  assert(l.mounts.length > 0, 'the screen did not redraw after the tab changed');
  assert.strictEqual(r.prevented, 1, 'the tab did not take the event');
});

test('the loading state draws the header and both writes first, and a skeleton where the list will be', () => {
  const l = asRole('u-store');
  const m = model(l);
  m.cache = {};
  const html = l.win.Store.render(m);
  assert(/skeleton/.test(html), 'there is no skeleton while the stores are being read');
  assert(/data-act="stIssue"/.test(html), 'the two writes wait for data they do not need');
  assert(/role="tablist"/.test(html));
});

test('a store that came back as something other than a list is an error with a retry, not an empty book', () => {
  const l = asRole('u-store');
  const m = model(l);
  m.cache = Object.assign({}, m.cache, { parts: 'broken' });
  const html = l.win.Store.render(m);
  assert(/Could not read the part book/.test(html));
  assert(/data-state-retry/.test(html), 'the error has no retry');
  assert.strictEqual(countOf(html, /No parts in the book yet/g), 0);
});

test('offline the rows stay, with their freshness in the header and not on every row', () => {
  const l = asRole('u-store', { offline: true });
  const html = l.win.Store.render(model(l, { offline: true }));
  assert(rowCount(html) > 0, 'offline replaced rows that are real and local');
  assert.strictEqual(countOf(html, /state-offline/g), 0);
});

test('the screen reads the ten stores it draws from, once, through Cache.load', () => {
  const l = asRole('u-store');
  assert(l.loaded.length > 0, 'mount() never asked for any data');
  const names = l.loaded[0];
  for (const n of ['parts', 'ledger', 'jobcards', 'audits', 'purchases', 'vendors', 'components', 'gatepasses'])
    assert(names.indexOf(n) >= 0, n + ' is drawn and never read');
});

test('the screen registers its words with an English value and a Hindi key, and guesses no Hindi', () => {
  const { win } = load({});
  const ids = win.W.ids().filter((id) => /^st[A-Z]/.test(id));
  assert(ids.length > 50, 'only ' + ids.length + ' Store labels are registered');
  for (const id of ids) {
    const e = win.W.entry(id);
    assert(e && e.en !== undefined && e.en !== null, id + ' has no English');
    assert('hi' in e, id + ' has no Hindi key at all');
  }
});

test('the ledger reason values are the English v1 writes, whatever language the reader is in', () => {
  const hi = load({ lang: 'hi' });
  hi.win.S.user = USERS[0];
  hi.win.S.cache = cacheOf();
  const part = { id: 'p-ok', name: 'Air Filter', unit: 'pc', qty: 9, unitCost: 650 };
  const w = hi.win.Store.issueWrites(part, card(), 1, false, { id: 'u-store' }, NOW);
  assert.strictEqual(w.ledger.reason, 'Issued to job',
    'a Hindi reader wrote a Hindi reason into the anti-pilferage trail');
});

test('the screen never asks anybody to adjudicate a clock', () => {
  const src = stripComments(STORE_JS);
  assert.strictEqual(countOf(src, /Overwrite|keep mine|keep theirs|which is newer/gi), 0);
});

/* =====================================================================================================
 * Round 6, item 11 (the audit's D11): OPENED FROM A COUNT. Today's "Parts asked for (n)" opens the Requests tab and
 * "Order these soon (n)" the Catalogue on its Low filter: the tab and the filter come from the route, once, and the
 * search a person left is cleared, as it is not what the count counted. Today counts with Store.requestList and
 * Store.low, and a deleted part is no part.
 * ===================================================================================================== */
test('R11 opened from "Parts asked for", the Requests tab; from "Order these soon", the Catalogue on Low; the search cleared once', () => {
  const l = asRole('u-store');
  l.win.Store.search('fuel');
  l.win.Store.tab('store', 'bills');                 // the tab used last
  const p1 = { tab: 'requests' };
  const v1 = l.win.Store.model(model(l, { params: p1 }));
  assert.strictEqual(v1.tab, 'counter', 'opened on the tab used last, not the counter (where the requests now are)');
  assert.strictEqual(v1.search, '', 'the search a person left was not cleared');
  l.win.Store.search('x');
  assert.strictEqual(l.win.Store.model(model(l, { params: p1 })).search, 'x', 'the same arrival cleared the search again');
  const v2 = l.win.Store.model(model(l, { params: { tab: 'catalogue', filter: 'low' } }));
  assert.strictEqual(v2.tab, 'catalogue');
  assert.strictEqual(v2.catFilter, 'low', 'not opened on the Low filter');
});

/* ROUND 6 RETURNED, point 1: Store opened from a count applies its tab, filter and empty search once per arrival; the
 * router's new copy of the params on a redraw keeps what the person typed. And small point 2: the list carries the
 * count's own name and number, as Jobs, People, the Duty board and the Gate round do. */
function r6rStore(file) {
  const l = asRole('u-store', file ? { screen: file } : {});
  l.win.Store.search('fuel');
  let v = l.win.Store.model(model(l, { params: { tab: 'catalogue', filter: 'low' } }));
  assert.strictEqual(v.search, '', 'arriving from the count did not clear the search');
  assert(v.countList && v.countList.key === 'low' && v.countList.n === v.counts.low, 'the list does not carry the count: ' + JSON.stringify(v.countList));
  const html = l.win.Store.render(model(l, { params: { tab: 'catalogue', filter: 'low' } }));
  assert(new RegExp('<h3 class="st-listh" data-st-list="low">Order these soon \\(' + v.counts.low + '\\)</h3>').test(html), 'the list is not named as the count is');
  assert(/data-act="stListAll"/.test(html), 'no way to every part');
  l.win.Store.search('brake');
  v = l.win.Store.model(model(l, { params: { tab: 'catalogue', filter: 'low' } }));     // a redraw: a new copy
  assert.strictEqual(v.search, 'brake', 'a redraw undid what the person typed');
  assert.strictEqual(v.countList, undefined, 'the count\'s name stayed over a search of the person\'s own');
  l.win.Store.unmount();
  v = l.win.Store.model(model(l, { params: { tab: 'catalogue', filter: 'low' } }));
  assert.strictEqual(v.search, '', 'coming from the count again did not apply it again');
  const asked = l.win.Store.model(model(l, { params: { tab: 'requests' } }));
  assert(asked.countList && asked.countList.key === 'requests' && asked.countList.n === asked.counts.requests, 'Parts asked for is not named');
}
test('R6R Store opened from a count: the count once, a redraw keeps the search, and the list carries the count\'s name and number', () => r6rStore());
function r6rStoreBroken(from, to, what) {
  const src = read(V2('screens', 'store.js'));
  assert(src.indexOf(from) >= 0, 'the mutation target is not in store.js: ' + from);
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
  const f = path.join(dir, 'store.js');
  fs.writeFileSync(f, src.replace(from, to));
  let red = false;
  try { r6rStore(f); } catch (e) { red = true; }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert(red, 'the check stayed green with ' + what);
}
test('R6R MUTANT must fail: Store compares the params object again', () => r6rStoreBroken(
  "    if (!p || (p.tab == null && p.filter == null) || arrivalOf(p) === arrived) return;\n    arrived = arrivalOf(p);",
  "    if (!p || (p.tab == null && p.filter == null) || p === arrived) return;\n    arrived = p;", 'the params object compared'));
test('R6R MUTANT must fail: Store\'s list from a count says no name', () => r6rStoreBroken(
  "    return '<div class=\"st\" data-screen=\"store\">' + header(v) + tabStrip(v) + (v.tab === 'counter' ? '' : countHead(v))",
  "    return '<div class=\"st\" data-screen=\"store\">' + header(v) + tabStrip(v)", 'no count heading'));

test('R11 the low parts are one rule, and a deleted part is no part', () => {
  const S = asRole('u-store').win.Store;
  const parts = [{ id: 'a', qty: 1, reorderLevel: 4 }, { id: 'b', qty: 0, reorderLevel: 2, _deleted: true }, { id: 'c', qty: 9, reorderLevel: 4 }];
  assert.deepEqual(S.low(parts).map((p) => p.id), ['a'], 'a deleted part was counted as low stock');
});

test('R11 MUTANT must fail: the tab a count names is not taken', () => {
  const src = read(V2('screens', 'store.js'));
  const from = "    if (p.tab != null) setTab(role, String(p.tab));";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in store.js');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
  const f = path.join(dir, 'store.js');
  fs.writeFileSync(f, src.replace(from, ''));
  try {
    const l = load({ me: USERS[0], screen: f });
    l.win.S.user = USERS[0]; l.win.S.cache = cacheOf(); l.me = USERS[0];
    l.win.Store.tab('store', 'bills');
    assert.notStrictEqual(l.win.Store.model(model(l, { params: { tab: 'requests' } })).tab, 'requests', 'the mutant took the tab: this check cannot fail');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('R11 MUTANT must fail: a deleted part counts as low stock again', () => {
  const src = read(V2('screens', 'store.js'));
  const from = "if (list[i] && !list[i]._deleted && isLow(list[i])) out.push(list[i]);";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in store.js');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
  const f = path.join(dir, 'store.js');
  fs.writeFileSync(f, src.replace(from, "if (isLow(list[i])) out.push(list[i]);"));
  try {
    const l = load({ me: USERS[0], screen: f });
    assert.strictEqual(l.win.Store.low([{ id: 'b', qty: 0, reorderLevel: 2, _deleted: true }]).length, 1, 'the mutant left the deleted part out: this check cannot fail');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

/* Round 6, item 7 (REPORT.md E6). The old app's `items` text was stored and never drawn, and every bill was headed
 * "No bill number". A bill says who it is from, what was bought and the amount, as the old app's list does
 * (app.js:6794, :7402); the bill number is a detail of the bill. */
const BILLS_R7 = [
  { id: 'pur-9', supplier: 'SHREE AUTO', vendorId: 'vend-1029', billNo: '', amount: 4720,
    items: 'Brake liner x4, clutch plate', lines: [], paymentStatus: 'pending', at: NOW - 2 * DAY },
  { id: 'pur-8', supplier: '', vendorId: '', billNo: 'X-7', amount: 1200,
    items: '   ', lines: [], paymentStatus: 'paid', paidAt: NOW - DAY, at: NOW - 4 * DAY }
];
const billRow = (html, id) => {
  const a = html.indexOf('data-bill="' + id + '"');
  return a < 0 ? '' : html.slice(a, html.indexOf('</button>', a));
};
function ruleR7(l) {
  l.win.Store.tab('store', 'bills');
  const html = l.win.Store.render(model(l, { cache: { purchases: BILLS_R7 } }));
  const row = billRow(html, 'pur-9');
  assert(/<div class="t">SHREE AUTO<\/div>/.test(row), 'the bill is not headed by its supplier: ' + row);
  assert(/Brake liner x4, clutch plate/.test(row), 'the row does not say what was bought: ' + row);
  assert(/4,720/.test(row), 'the row does not carry the amount: ' + row);
  assert(!/No bill number/.test(html), 'a row is headed "No bill number"');
  assert(/Supplier not recorded/.test(billRow(html, 'pur-8')), 'a bill with no supplier does not say so');
  const sheet = l.win.Store.billSheet(model(l), 'pur-9');
  assert(/What was bought/.test(sheet) && /Brake liner x4, clutch plate/.test(sheet), 'the bill does not say what was bought');
  assert(/No bill number/.test(sheet), 'the bill with no number does not say so on the bill');
  assert(!/What was bought/.test(l.win.Store.billSheet(model(l), 'pur-8')), 'a blank items text drew an empty "What was bought"');
}
test('R7 a bill row says the supplier, what was bought and the amount; "No bill number" only on the bill', () => {
  ruleR7(asRole('u-store'));
});
function mustRedStore(name, from, to, rule) {
  test(name, () => {
    const src = read(V2('screens', 'store.js'));
    assert(src.indexOf(from) >= 0, 'the mutation target is not in store.js');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
    const f = path.join(dir, 'store.js');
    fs.writeFileSync(f, src.replace(from, to));
    let red = false;
    try {
      const l = load({ me: USERS[0], screen: f });
      l.win.S.user = USERS[0]; l.win.S.cache = cacheOf(); l.me = USERS[0];
      try { rule(l); } catch (e) { red = true; }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    assert(red, 'the check stayed green with the mutation applied: it cannot fail');
  });
}
mustRedStore('R7 MUTANT must fail: the row drops what was bought',
  "var sub = [items, b.billNo ? String(b.billNo) : '', dateName(b.at)]", "var sub = [b.billNo ? String(b.billNo) : '', dateName(b.at)]", ruleR7);
mustRedStore('R7 MUTANT must fail: every row headed "No bill number" again',
  "+ '<div class=\"txt\"><div class=\"t\">' + esc(String(b.supplier || '') || say('stNoSupplier')) + '</div>'",
  "+ '<div class=\"txt\"><div class=\"t\">' + esc(String(b.supplier || '') + ' · ' + (b.billNo ? String(b.billNo) : say('stNoBillNo'))) + '</div>'", ruleR7);
mustRedStore('R7 MUTANT must fail: the bill itself does not say what was bought',
  "+ (String(b.items || '').replace(/^\\s+|\\s+$/g, '') ? drow('stItemsL', String(b.items)) : '')", "+ ''", ruleR7);

/* =====================================================================================================
 * 12. MUTANTS THAT MUST FAIL — each is a check above, proved able to go red
 * ===================================================================================================== */

function mutant(name, patch, expect) {
  test('MUTANT must fail: ' + name, () => {
    const src = read(V2('screens', 'store.js'));
    const broken = patch(src);
    assert(broken !== src, 'the mutation did not apply, so this proves nothing');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
    const f = path.join(dir, 'store.js');
    fs.writeFileSync(f, broken);
    try {
      const html = renderWith(f);
      assert(expect(html) === false, 'the broken screen still satisfied the check');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

/* Loads a PATCHED copy of the screen in its OWN context, so a mutant never
 * touches the real file and a failed assertion cannot leave the repo broken. */
function renderWith(file) {
  const l = load({ me: USERS[0], screen: file });
  const sandbox = l.win;
  sandbox.S.user = USERS[0];
  sandbox.S.cache = cacheOf();
  sandbox.Store.tab('store', 'catalogue');     // these mutants are of the catalogue; the store login opens on the counter
  return sandbox.Store.render({
    route: 'store', params: null, role: 'store', density: 'desk', user: USERS[0],
    cache: sandbox.S.cache, replica: { behind: 0, complete: true }, stale: false, offline: false
  });
}

mutant('the catalogue is drawn whole instead of windowed (the §20 measurement)',
  (s) => s.replace('var VIEW_ROWS = 18;', 'var VIEW_ROWS = 4000;'),
  (html) => rowCount(html) <= 40);

mutant('low stock drops the reorder-level test, so all 2,384 seeded parts are low',
  (s) => s.replace('if (!isNum(lvl) || lvl <= 0) return false;', 'if (!isNum(lvl)) return false;'),
  (html) => countOf(html, / Low</g) === 0);

mutant('a part name is title-cased on the way to the row',
  (s) => s.replace("name: String(p.name == null ? p.id : p.name),",
    "name: String(p.name == null ? p.id : p.name).toLowerCase().replace(/\\b[a-z]/g, function (c) { return c.toUpperCase(); }),"),
  (html) => /FULE FILTER/.test(html));

mutant('a part nobody ever counted is drawn as a real zero',
  (s) => s.replace("if (qty === 0) return moved && moved[String(p.id)] ? 'out' : 'never';",
    "if (qty === 0) return 'out';"),
  (html) => /Not counted yet/.test(html));

test('MUTANT must fail: the field guard is moved below the data-act read', () => {
  const src = read(V2('screens', 'store.js'));
  const broken = src.replace('    if (t.closest(FIELDS)) return;', '    // guard removed');
  assert(broken !== src, 'the mutation did not apply');
  const s2 = stripComments(broken);
  const guard = s2.indexOf('closest(FIELDS)');
  assert(guard < 0, 'the guard is still there');
  // and the static check in predeploy-gate.sh reads the same ordering:
  const act = s2.search(/closest\('\[data-(act|nav|tab)\]'\)/);
  assert(act > 0);
});

/* =====================================================================================================
 * ROUND 8, item 3 (round8-old-app-features-ui.md section 3): "Reused / second-hand" when a part is issued -- the old app's
 * tick for every part, what it is worth, and its own line and ledger row. Each rule broken once below.
 * ===================================================================================================== */
function ruleST81(l) {
  const S = l.win.Store;
  const part = { id: 'p-ok', name: 'Air Filter', unit: 'pc', qty: 9, unitCost: 650 };
  const open = card({ partsUsed: [{ partId: 'p-ok', qty: 1, cost: 650, reused: false }] });
  const r = S.issueWrites(part, open, 2, true, { id: 'u-store' }, NOW, '120');
  assert(r.ledger.reused === true && r.ledger.unitCost === 120 && r.ledger.reason === 'Issued to job (reused)', 'the ledger row: ' + JSON.stringify(r.ledger));
  const lines = r.card.partsUsed;
  assert.strictEqual(lines.length, 2, 'the reused line shares the new line');
  assert(lines[0].reused === false && lines[0].cost === 650 && lines[1].reused === true && lines[1].qty === 2 && lines[1].cost === 240, 'each line\'s own money: ' + JSON.stringify(lines));
  const n = S.issueWrites(part, open, 1, false, { id: 'u-store' }, NOW, '120');
  assert(n.ledger.unitCost === 650 && !n.ledger.reused, 'a new part took the worth typed for a reused one');
  const z = S.issueWrites(part, open, 1, true, { id: 'u-store' }, NOW, '');
  assert(z.ledger.unitCost === 0 && z.card.partsUsed[1].cost === 0, 'a reused part with no worth typed is not 0 (the old app\'s "0 is fine for a scrap-pile part")');
}
test('R8 item 3: a reused part is issued at what it is worth, on its own line and its own ledger row', () => ruleST81(asRole('u-store')));
mustRedStore('R8 MUTANT must fail: a reused part is issued at the new price again',
  "var unit = reused ? Math.max(0, Number(worth) || 0) : (Number(part.unitCost) || 0);", "var unit = Number(part.unitCost) || 0;", ruleST81);

function ruleST82(l) {
  const S = l.win.Store;
  S._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '1', reused: false });
  const off = S.issueSheet(model(l));
  assert(/data-field="stIssueReused"/.test(off) && /Reused \/ second-hand part/.test(off), 'no tick for this part');
  assert(/data-st-worth hidden/.test(off) && /data-field="stIssueWorth"[^>]*value="0"/.test(off), 'the worth is not hidden and 0 until ticked');
  S._issue({ cardId: 'j-4f2', partId: 'p-ok', search: '', qty: '1', reused: true, worth: '75' });
  const on = S.issueSheet(model(l));
  assert(/data-field="stIssueReused" checked/.test(on) && !/data-st-worth hidden/.test(on) && /data-field="stIssueWorth"[^>]*value="75"/.test(on), 'ticked: the worth box');
  assert(/new-part price/i.test(on) || /real worth|असली कीमत|actually worth/i.test(on), 'the old app\'s hint under the worth is missing');
}
test('R8 item 3: the issue sheet offers "Reused / second-hand" for every part, and its worth once ticked', () => ruleST82(asRole('u-store')));
mustRedStore('R8 MUTANT must fail: the worth box is drawn before the tick',
  "+ '<div class=\"st-worth\" data-st-worth' + (reused ? '' : ' hidden') + '>'", "+ '<div class=\"st-worth\" data-st-worth>'", ruleST82);

/* ---- ROUND 9, item 9 (D10): "Mark paid" asks first, naming the supplier and the amount ------------------------ */
async function r9PaidRule(l, opts) {
  opts = opts || {};
  if (opts.no) l.win.V2.confirmDialog = function (text, o) { l.confirms.push({ text: text, opts: o }); return Promise.resolve(false); };
  const before = l.db.puts.length;
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stMarkPaid', 'data-bill': 'pur-1' } }), preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  const ask = l.confirms[l.confirms.length - 1];
  assert(ask && ask.text === 'Mark the bill from MIDAS TYRE, ₹28,400, paid?' && ask.opts.yes === 'Mark paid',
         'the question does not name the supplier and the amount: ' + JSON.stringify(ask));
  assert.strictEqual(l.db.puts.length - before, opts.no ? 0 : 1, opts.no ? 'Cancel wrote the payment' : 'Mark paid did not write it');
}
test('R9.9a "Mark paid" asks first, naming the supplier and the amount; Cancel writes nothing; yes writes it', async () => {
  await r9PaidRule(asRole('u-sup'), { no: true });
  await r9PaidRule(asRole('u-sup'));
});
test('R9.9b a bill with no supplier is asked about by its amount alone', async () => {
  const l = asRole('u-sup', { cache: { purchases: [{ id: 'pur-9', supplier: '', billNo: 'X1', amount: 1500, paymentStatus: 'pending', at: Date.now() }] } });
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stMarkPaid', 'data-bill': 'pur-9' } }), preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  const ask = l.confirms[l.confirms.length - 1];
  assert(ask && ask.text === 'Mark this bill, ₹1,500, paid?', 'the question: ' + JSON.stringify(ask));
});
test('R9.9c a "Mark paid" that is not saved says so', async () => {
  const l = asRole('u-sup');
  l.win.DB.put = function () { return Promise.reject(new Error('the disk said no')); };
  await l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stMarkPaid', 'data-bill': 'pur-1' } }), preventDefault: function () {} });
  await new Promise((r) => setTimeout(r, 0));
  assert(l.toasts.some((t) => t.text === 'Not saved. Try again.' && t.kind === 'bad'), 'a failed save said nothing: ' + JSON.stringify(l.toasts));
});
test('MUTANT must fail: "Mark paid" writes without asking (round 9, item 9)', async () => {
  const src = read(V2('screens', 'store.js'));
  const from = '    if (!yes) return;\n    var now = Date.now(), next = {}, k;';
  assert(src.indexOf(from) >= 0, 'the mutation target is not in store.js');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
  const f = path.join(dir, 'store.js');
  fs.writeFileSync(f, src.replace(from, '    var now = Date.now(), next = {}, k;'));
  let red = false;
  try {
    const l = load({ me: USERS.filter((u) => u.id === 'u-sup')[0], screen: f });
    l.me = USERS.filter((u) => u.id === 'u-sup')[0]; l.win.S.user = l.me; l.win.S.cache = cacheOf();
    try { await r9PaidRule(l, { no: true }); } catch (e) { red = true; }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert(red, 'a payment written although the question was answered no went unnoticed');
});

/* =====================================================================================================
 * R9.5 ROUND 9, ITEM 5: LISTS THAT GO ON, BILLS FOUND, AND THE CATALOGUE'S CAPTION (round9-change-and-refuse-ui.md 5)
 * Past its 200 a list says "Show {n} more" under its line, n the cap or what is left; a press draws the next 200; a
 * new search or another tab starts it at 200 again. Bills are found by supplier, what was bought, bill number, or a
 * part on their lines, over every bill, before the cap. The catalogue's caption counts the list, not the window.
 * ===================================================================================================== */
const R9_PIECES = () => Array.from({ length: 450 }, (_, i) => ({ id: 'c-r9-' + (i + 1), kind: 'tyre', label: 'Tyre RL',
  serial: 'R9-' + String(i + 1).padStart(3, '0'), busId: 'b1', position: 'RL', state: 'in-service', installedOdo: 0, history: [] }));
const R9_BILLS = () => Array.from({ length: 230 }, (_, i) => ({ id: 'pur-r9-' + (i + 1), supplier: 'Supplier ' + (i + 1),
  items: 'Item ' + (i + 1), billNo: 'TB-' + (i + 1), amount: 1000 + i, paymentStatus: 'pending', at: NOW - (i + 1) * 3600000,
  lines: i === 0 ? [{ partId: 'p-ok', qty: 1 }] : [] }));
const R9_CARD = () => card({ id: 'j-r9-req', busId: 'b2', status: 'open', problem: 'Many requests',
  partRequests: Array.from({ length: 205 }, (_, i) => ({ id: 'pr-r9-' + (i + 1), partId: 'p-ok', partName: 'Air Filter', qty: 1,
                                                       status: 'requested', by: 'u-m1', at: NOW - (300 - i) * 60000 })) });
function r9More(l, list) {
  l.win.Store.onClick({ target: target({ attrs: { 'data-act': 'stListMore', 'data-list': list } }), preventDefault: function () {} });
}
function r9Type(l, words) {
  const node = el('input');
  node.setAttribute('data-field', 'stSearch');
  node.value = words;
  l.inputs.forEach((fn) => fn({ target: node }));
}
function r9ListsRule(screen) {
  const me = USERS.filter((u) => u.id === 'u-store')[0];
  const l = load({ me: me, screen: screen || undefined });
  l.me = me; l.win.S.user = me;
  l.win.S.cache = cacheOf({ components: R9_PIECES(), purchases: R9_BILLS(), jobcards: CARDS.concat([R9_CARD()]) });
  const view = () => l.win.Store.render(model(l));
  const MORE = (list, n) => new RegExp('data-act="stListMore" data-list="' + list + '">Show ' + n + ' more<');
  // Pieces: 200, then 400, then all 450, then no button.
  l.win.Store.tab('store', 'pieces');
  let html = view();
  assert.strictEqual(countOf(html, /data-open-piece="/g), 200, 'Pieces does not start at 200');
  assert(MORE('pieces', 200).test(html), 'no "Show 200 more" under Pieces');
  r9More(l, 'pieces');
  html = view();
  assert.strictEqual(countOf(html, /data-open-piece="/g), 400, 'a press does not draw the next 200 pieces');
  assert(MORE('pieces', 50).test(html), 'the button does not say what is left (50)');
  r9More(l, 'pieces');
  html = view();
  assert.strictEqual(countOf(html, /data-open-piece="/g), 450, 'the last pieces are not reached');
  assert(!/data-act="stListMore" data-list="pieces"/.test(html), 'a "Show more" with nothing left');
  assert(/data-open-piece="c-r9-450"/.test(html), 'the last piece is not drawn');
  // A new search starts the list at 200 again.
  r9Type(l, 'R9-');
  html = view();
  assert.strictEqual(countOf(html, /data-open-piece="/g), 200, 'a new search did not start the list at 200 again');
  r9Type(l, '');
  // Requests: 206 (these 205 and the fixture's one), the same way.
  l.win.Store.tab('store', 'requests');
  html = view();
  assert.strictEqual(countOf(html, /data-act="stFulfil"/g), 200, 'Requests does not start at 200');
  assert(MORE('requests', 6).test(html), 'no "Show 6 more" under Requests (205 and the fixture\'s one: 206)');
  r9More(l, 'requests');
  assert.strictEqual(countOf(view(), /data-act="stFulfil"/g), 206, 'the last requests are not reached (205 and the fixture\'s one)');
  // Bills: 230; another tab started at 200; then every bill found by its words, before the cap.
  l.win.Store.tab('store', 'bills');
  html = view();
  assert.strictEqual(countOf(html, /data-act="stOpenBill"/g), 200, 'Bills does not start at 200');
  assert(MORE('bills', 30).test(html), 'no "Show 30 more" under Bills');
  r9More(l, 'bills');
  html = view();
  assert.strictEqual(countOf(html, /data-act="stOpenBill"/g), 230, 'the last bills are not reached');
  assert(/placeholder="Search supplier, item or bill number"/.test(html), 'the box on Bills does not say what it searches');
  const found = (words) => { r9Type(l, words); return (view().match(/data-bill="([^"]+)"/g) || []).map((m) => m.slice(11, -1)); };
  assert.deepStrictEqual(found('TB-230'), ['pur-r9-230'], 'the oldest bill, past the cap, not found by its number');
  assert.deepStrictEqual(found('item 229'), ['pur-r9-229'], 'a bill not found by what was bought (case ignored)');
  assert.deepStrictEqual(found('SUPPLIER 228'), ['pur-r9-228'], 'a bill not found by its supplier');
  assert.deepStrictEqual(found('air filter'), ['pur-r9-1'], 'a bill not found by a part on its lines');
  assert.strictEqual(found('Supplier 1').length, 111, 'a search over every bill finds 111 for "Supplier 1" (1, 10 to 19, 100 to 199)');
  r9Type(l, '');
}
test('R9.5a past 200, Pieces, Requests and Bills say "Show {n} more"; each press draws the next 200; a new search starts again; bills are found by their words, every one', () => r9ListsRule());
function r9StoreMutant(name, from, to) {
  test('MUTANT must fail: ' + name + ' (round 9, item 5)', () => {
    const src = read(V2('screens', 'store.js'));
    assert.strictEqual(src.split(from).length, 2, 'the mutation target is not in store.js exactly once: ' + from.slice(0, 70));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
    const f = path.join(dir, 'store.js');
    fs.writeFileSync(f, src.replace(from, to));
    let red = false;
    try { r9ListsRule(f); } catch (e) { red = true; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    assert(red, 'the check stayed green with the rule taken out');
  });
}
r9StoreMutant('"Show more" grows nothing', "      if (which && Object.prototype.hasOwnProperty.call(listLimit, which)) { listLimit[which] += LIST_CAP; return refilter(); }",
              "      if (which && Object.prototype.hasOwnProperty.call(listLimit, which)) { return refilter(); }");
r9StoreMutant('a new search keeps the grown list', "      query = typed; first = 0; resetLimits(); return refilter();", "      query = typed; first = 0; return refilter();");
r9StoreMutant('bills searched by supplier only', "        var said = [bl.supplier, bl.items, bl.billNo];", "        var said = [bl.supplier];");
r9StoreMutant('bills searched among the drawn ones only', "      rows: billRows.slice(0, listLimit.bills), total: billRows.length,",
              "      rows: billRows.slice(0, listLimit.bills).filter(function (b, k) { return !bq || k < 3; }), total: billRows.length,");
r9StoreMutant('the count in the values blanked again ("Show  more")', "    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;\n", '');
r9StoreMutant('the requests\' button never drawn', "total: group(v.requests.total) })) + '</p>' + moreBtn('requests', v.requests);", "total: group(v.requests.total) })) + '</p>';");

test('R9.5b the catalogue\'s caption says how many parts the list holds, and of how many with a search', () => {
  const l = asRole('u-store');
  l.win.Store.tab('store', 'catalogue');
  const all = l.win.Store.render(model(l));
  const n = SEED.length + STOCKED.length;
  assert(new RegExp('<p class="st-cap">' + n.toLocaleString('en-IN') + ' parts in this list</p>').test(all), 'the caption does not count the list: ' + (all.match(/<p class="st-cap">[^<]*<\/p>/) || ['none'])[0]);
  l.win.Store.search('FILTER');
  const some = l.win.Store.render(model(l));
  assert(/<p class="st-cap">[0-9,]+ of [0-9,]+ parts in this list<\/p>/.test(some), 'with a search the caption does not say "of": ' + (some.match(/<p class="st-cap">[^<]*<\/p>/) || ['none'])[0]);
  assert(!/ shown</.test(all) && !/ shown</.test(some), 'the caption still counts the window');
});
test('MUTANT must fail: the caption counts the window again (round 9, item 5)', () => {
  const src = read(V2('screens', 'store.js'));
  const from = "        ? say('stCatCount', { total: group(v.cat.total) })";
  assert.strictEqual(src.split(from).length, 2, 'the mutation target is not in store.js exactly once');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v2store-'));
  const f = path.join(dir, 'store.js');
  fs.writeFileSync(f, src.replace(from, "        ? say('stCapLine', { shown: group(v.cat.rows.length), total: group(v.cat.total) })"));
  let red = false;
  try {
    const me = USERS.filter((u) => u.id === 'u-store')[0];
    const l = load({ me: me, screen: f }); l.me = me; l.win.S.user = me; l.win.S.cache = cacheOf();
    l.win.Store.tab('store', 'catalogue');
    const all = l.win.Store.render(model(l));
    red = !/<p class="st-cap">[0-9,]+ parts in this list<\/p>/.test(all);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  assert(red, 'a caption that counts the window went unnoticed');
});

/* THE COUNTER: the store login's first view carries the queue, the ring and the way to a count (the Store artboard). */
test('Saathi: the counter is the front view: both tiles, the waiting requests, the shelf ring, and no search box', () => {
  const l = asRole('u-store', { counter: true });
  const html = l.win.Store.render(model(l));
  assert(/data-act="stIssue"/.test(html) && /data-act="stReceive"/.test(html), 'a tile is missing');
  assert(/data-act="stFulfil"/.test(html), 'the waiting requests are not on the front view');
  assert(/class="st-ring"/.test(html), 'the shelf ring is not on the front view');
  assert(/data-act="stStartCount"/.test(html), 'no way to a count from the front view');
  assert.strictEqual(countOf(html, /data-field="stSearch"/g), 0, 'the counter drew a search box');
  assert(/aria-selected="true" data-tab="counter"/.test(html), 'the counter tab is not the selected one');
});
test('Saathi: "everything running low" opens the catalogue on its Low filter', () => {
  const l = asRole('u-store', { counter: true });
  const html = l.win.Store.render(model(l));
  assert(/data-act="stLowAll"/.test(html), 'no way to the low parts from the counter');
  const r = click(l, { attrs: { 'data-act': 'stLowAll' } });
  const v = l.win.Store.model(model(l));
  assert.strictEqual(v.tab, 'catalogue'); assert.strictEqual(v.catFilter, 'low');
});

/* ===================================================================================================== */

runAll().then(() => {
  console.log('──');
  console.log(fails ? '❌ ' + fails + ' failed' : '✅ all ' + QUEUE.length + ' checks passed');
  process.exit(fails ? 1 : 0);
});
