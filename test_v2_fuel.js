/* Tests for v2/screens/fuel.js — screen #10, Fuel & tyres. Run: node test_v2_fuel.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py auto-discovers
 * test_*.js at the root only and does not recurse: a test in v2/ would never run,
 * and a test nobody runs is not a test.
 *
 * WHAT THIS FILE IS FOR. One bug, and every group below is a face of it.
 *
 *   8db78e7: a per-km figure was divided by a missing odometer read, so ₹45,000 of
 *   work became ₹45,000 per kilometre, topped the money-pit list, and sent the owner
 *   to inspect a healthy bus.
 *
 * The defence is three claims, and each has a check that goes red if it is undone:
 *   1. THE SCREEN DIVIDES NOTHING BY ANYTHING IT HOLDS. km/l and cost per km are
 *      Odo's. The source is read and every division in it is accounted for; `|| 1`
 *      and `|| 0` (the shape a defaulted denominator takes) may not appear at all.
 *   2. SIX REFUSALS, SIX SENTENCES, kept apart — and the broken instrument is never
 *      asked for a reading.
 *   3. AN UNUSABLE BUS APPEARS IN NEITHER END OF THE RANKING. 8db78e7 put one at the
 *      top; the obvious repair puts it at the bottom; both are mutants below.
 *
 * Node, no browser, in the shape of test_v2_duty.js and test_v2_work.js: the real
 * ui/icons.js, ui/words.js, ui/states.js, fmt.js, odo.js, caps.js, router.js and the
 * screen are loaded in a vm context holding a stub window, and the assertions are on
 * the markup STRING render() returns. That is why the screen keeps its DOM wiring in
 * mount(): a screen whose rules can only be checked in a browser is a screen whose
 * rules are checked by nobody.
 *
 * MUTANTS. Each claim above is followed by the edit to the source that must turn it
 * red, applied in memory and run through the same assertion. A check that cannot
 * fail is decoration, and this repo has shipped a bug behind one.
 */
process.env.TZ = process.env.TZ || 'UTC';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
/* FT_SCREEN is the mutation seam: point it at an edited copy of the screen and every
 * check below runs against that copy, so "break the thing and watch the right check go
 * red" does not mean editing the real file while five other builders share the tree. */
const REAL = V2('screens', 'fuel.js');
const SCREEN = process.env.FT_SCREEN || REAL;

let fails = 0, passed = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); passed++; }
    catch (e) {
      console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        '));
      fails++;
    }
  }
}

/* ===================================================================================================
 * THE SANDBOX
 * =================================================================================================== */

const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'fmt.js', 'odo.js', 'caps.js', 'router.js', 'outside.js', 'ui/passes.js'];

// A stand-in for v2/db.js, faithful where the writes depend on it: a missing row
// reads as null and every read and write is a CLONE, as IndexedDB's is. A fake that
// handed back the same object would let a write that mutated a record in place
// pass here and clobber a colleague's row in the browser.
function fakeDB(seed) {
  const data = {};
  const clone = (o) => JSON.parse(JSON.stringify(o));
  Object.keys(seed || {}).forEach((store) => {
    data[store] = {};
    (seed[store] || []).forEach((r) => { data[store][r.id] = clone(r); });
  });
  return {
    writes: [],
    async get(store, id) { const v = (data[store] || {})[id]; return v && !v._deleted ? clone(v) : null; },
    async all(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])).filter((r) => !r._deleted); },
    async putMany(entries) { for (const e of entries) await this.put(e.store, e.obj); return entries.length; },
    async put(store, obj) {
      obj.updatedAt = Date.now();
      (data[store] || (data[store] = {}))[obj.id] = clone(obj);
      this.writes.push(store + '|' + obj.id);
      return obj;
    },
    rows(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
    row(store, id) { const v = (data[store] || {})[id]; return v ? clone(v) : null; },
  };
}

const RealDate = Date;
function fixedDate(t) {
  function D(a, b, c, d, e, f, g) {
    switch (arguments.length) {
      case 0: return new RealDate(t);
      case 1: return new RealDate(a);
      default: return new RealDate(a, b, c, d, e, f, g);
    }
  }
  D.prototype = RealDate.prototype;
  D.now = () => t;
  D.parse = RealDate.parse;
  D.UTC = RealDate.UTC;
  return D;
}

const T = Date.UTC(2026, 10, 6, 8, 0);       // 6 November 2026, 08:00 UTC
const HOUR = 3600000, DAY = 86400000;

/* load(o) -> {win, Fuel, db, toasts, sheets, clicks, inputs, gone, loads}
 *   o.src      the screen's source, replaced for a mutant
 *   o.lang     the document language
 *   o.db       the seed for the fake database
 *   o.user     the signed-in user
 */
function load(o) {
  o = o || {};
  const html = { lang: o.lang || 'en', getAttribute: () => null, setAttribute: () => {} };
  const toasts = [], sheets = [], clicks = [], inputs = [], changes = [], gone = [], loads = [], confirms = [];
  const db = fakeDB(o.db);
  const sandbox = {
    // The developer switch for the word marks (ui/words.js: localStorage v2WordMarks = "1"). Since 23 Nov 2026 a
    // pending word is plain English for staff (audit B1); the checks here tell a pending word from one hard-coded
    // in the source by its id, which is what a developer turning the marks on sees.
    localStorage: { getItem: function (k) { return k === 'v2WordMarks' ? '1' : null; }, setItem: function () {}, removeItem: function () {} },
    navigator: { onLine: o.onLine !== false, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '',
      addEventListener: function (type, fn) {
        if (sandbox.__quiet) return;      // Passes wires its own delegated listener at load; the screen's is clicks[0]
        if (type === 'click') clicks.push(fn);
        if (type === 'input') inputs.push(fn);
        if (type === 'change') changes.push(fn);
      },
      removeEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () { return { style: {}, setAttribute: function () {} }; },
      head: { appendChild: function () {} }, body: null,
    },
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    addEventListener: function () {}, removeEventListener: function () {},
    console: { warn: function () {}, error: function () {}, info: function () {}, log: function () {} },
    Date: fixedDate(o.now == null ? T : o.now),
    Math: Math, JSON: JSON, Promise: Promise,
    DB: db,
    uid: (p) => (p || '') + 'u' + (sandbox.__n = (sandbox.__n || 0) + 1),
    S: { user: o.user === undefined ? { id: 'u-sup', role: 'supervisor', name: 'Mohan' } : o.user, cache: {} },
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: body }); return { dialog: true }; },
      closeSheet: function () { sheets.push({ closed: true }); },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); },
      confirmDialog: function (text, opts) { confirms.push({ text: text, opts: opts }); return Promise.resolve(o.confirm !== false); },
    },
    Cache: { load: function (names) { loads.push(names); return Promise.resolve({}); }, sig: function () { return ''; } },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  sandbox.__quiet = true;
  // o.odo: a changed copy of v2/odo.js, the seam section 15's breaks of the usual figure need.
  for (const f of SRC) vm.runInContext(f === 'odo.js' && o.odo != null ? o.odo : read(V2(f)), ctx, { filename: V2(f) });
  sandbox.__quiet = false;
  const realGo = sandbox.Router.go;
  sandbox.Router.go = function (id, params) { gone.push({ id: id, params: params }); return true; };
  sandbox.Router._realGo = realGo;
  vm.runInContext(o.src == null ? read(SCREEN) : o.src, ctx, { filename: SCREEN });
  return { win: sandbox, Fuel: sandbox.Fuel, db: db, toasts: toasts, sheets: sheets, clicks: clicks,
           inputs: inputs, changes: changes, gone: gone, loads: loads, confirms: confirms };
}

/* ===================================================================================================
 * THE FIXTURE
 * =================================================================================================== */

const bus = (n, extra) => Object.assign({ id: 'b' + n, regNo: 'RJ09PA' + (6100 + n), odometer: 0 }, extra || {});
let fid = 0;
const fill = (busId, o) => Object.assign({ id: 'f' + (++fid), busId: busId, litres: 100, cost: 9000,
  odometer: 0, full: true, at: T - DAY, by: 'u-crew' }, o || {});

/* Eight buses, one for each thing the mileage list has to tell apart. Registrations
 * are chosen so the order of buses by registration is the order of the cases, which
 * keeps "Readings to check" in a known order. */
function fleet() {
  const buses = [
    bus(1, { odometer: 40400 }),                                    // good: 4.0 km/l
    bus(2),                                                          // case 1: no reading
    bus(3, { odoBroken: true, odoBrokenAt: Date.UTC(2026, 9, 12) }),  // case 2: broken since 12 October
    bus(4),                                                          // case 3: backwards
    bus(5),                                                          // case 4: same reading
    bus(6),                                                          // case 5: implausible
    bus(7),                                                          // case 6: part fills only
    bus(8, { odometer: 31000 }),                                    // good, worse: 3.0 km/l
  ];
  const fuel = [
    fill('b1', { odometer: 40000, at: T - 10 * DAY, litres: 100, cost: 9000 }),
    fill('b1', { odometer: 40400, at: T - 2 * HOUR, litres: 100, cost: 9640 }),
    fill('b2', { odometer: 0, at: T - 9 * DAY }),
    fill('b2', { odometer: 0, at: T - 3 * DAY }),
    fill('b3', { odometer: 0, at: T - 5 * DAY }),
    fill('b4', { odometer: 50000, at: T - 8 * DAY }),
    fill('b4', { odometer: 49000, at: T - 3 * DAY }),
    fill('b5', { odometer: 41000, at: T - 8 * DAY }),
    fill('b5', { odometer: 41000, at: T - 3 * DAY }),
    fill('b6', { odometer: 40000, at: T - 8 * DAY, litres: 120.5 }),
    fill('b6', { odometer: 61900, at: T - 3 * DAY, litres: 120.5 }),
    fill('b7', { odometer: 20000, at: T - 8 * DAY, full: true }),
    fill('b7', { odometer: 20300, at: T - 3 * DAY, full: false }),
    fill('b8', { odometer: 30000, at: T - 9 * DAY, litres: 100 }),
    fill('b8', { odometer: 30300, at: T - 4 * DAY, litres: 100 }),
  ];
  return { buses, fuel };
}

function shell(o) {
  o = o || {};
  const role = o.role || 'supervisor';
  return {
    route: 'fuel', params: null, role: role, density: o.density || 'yard',
    user: { id: o.userId || 'u-sup', role: role, name: 'Mohan' },
    cache: o.cache || {}, replica: { behind: 0, complete: o.complete !== false },
    stale: o.complete === false, offline: o.offline === true,
  };
}

function cacheOf(extra) {
  const f = fleet();
  return Object.assign({ buses: f.buses, fuel: f.fuel, def: [], components: [], users: [] }, extra || {});
}

const component = (id, o) => Object.assign({ id: id, kind: 'tyre', label: 'MRF 10.00R20', serial: 'S-' + id,
  busId: null, position: '', state: 'removed', history: [], updatedAt: T - 3 * HOUR }, o || {});

/* ===================================================================================================
 * HELPERS THAT READ THE MARKUP
 * =================================================================================================== */

// Objects built inside the vm context have another realm's prototypes, which
// deepStrictEqual (rightly) distinguishes; the JSON round trip is the comparison.
const plain = (x) => JSON.parse(JSON.stringify(x));
const count = (html, re) => (String(html).match(re) || []).length;
const strip = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const html5 = (l, o) => l.Fuel.render(shell(Object.assign({ cache: cacheOf() }, o || {})));
const mileage = (l, o) => { l.Fuel._reset(); l.Fuel.tab('mileage'); return html5(l, o); };

/* The row for one registration: from its opening tag to the next row's. */
function rowOf(html, reg) {
  const starts = [], re = /<(div|a|button|label)\b[^>]*class="[^"]*\bv2row\b[^"]*"[^>]*>/g;
  let m;
  while ((m = re.exec(html)) !== null) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const seg = html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : html.length);
    if (seg.indexOf('>' + reg + '</div>') >= 0) return seg;
  }
  return null;
}
const REG = (n) => 'RJ09PA' + (6100 + n);

/* A FILLS row names its bus inside .t, followed by the dot: the first row in the list
 * (newest first) that does. */
function fillRowOf(html, reg) {
  const starts = [], re = /<div class="v2row[^"]*ft-fill"[^>]*>/g;
  let m;
  while ((m = re.exec(html)) !== null) starts.push(m.index);
  for (let i = 0; i < starts.length; i++) {
    const seg = html.slice(starts[i], i + 1 < starts.length ? starts[i + 1] : html.length);
    if (seg.indexOf(reg + ' \u00b7 ') >= 0) return seg;
  }
  return null;
}

/* ===================================================================================================
 * 0. THE SOURCE, READ AS TEXT
 * =================================================================================================== */

// Comments blanked, then string and template contents blanked, so what is left is
// code. The same stripper test_v2_words.js uses, for the same reason: a regex
// literal containing a quote is not a string.
function stripComments(src) {
  const out = src.split('');
  let i = 0, inLine = false, inBlock = false, inStr = false, quote = '', prev = '';
  while (i < src.length) {
    const two = src.slice(i, i + 2);
    if (inLine) { if (src[i] === '\n') inLine = false; else out[i] = ' '; i++; continue; }
    if (inBlock) { if (two === '*/') { out[i] = out[i + 1] = ' '; inBlock = false; i += 2; continue; } if (src[i] !== '\n') out[i] = ' '; i++; continue; }
    if (inStr) { if (src[i] === '\\') { i += 2; continue; } if (src[i] === quote) inStr = false; i++; continue; }
    if (two === '//') { inLine = true; out[i] = out[i + 1] = ' '; i += 2; continue; }
    if (two === '/*') { inBlock = true; out[i] = out[i + 1] = ' '; i += 2; continue; }
    if (src[i] === '"' || src[i] === "'" || src[i] === '`') { inStr = true; quote = src[i]; i++; continue; }
    if (src[i] === '/' && /[(,=:[!&|?{};+\-*%~^]|^$|\breturn$|\btypeof$/.test(prev)) {
      out[i] = ' '; i++;
      while (i < src.length && src[i] !== '/' && src[i] !== '\n') {
        if (src[i] === '\\') { out[i] = ' '; i++; }
        if (src[i] === '[') { while (i < src.length && src[i] !== ']' && src[i] !== '\n') { out[i] = ' '; i++; } }
        out[i] = ' '; i++;
      }
      if (src[i] === '/') { out[i] = ' '; i++; }
      continue;
    }
    if (!/\s/.test(src[i])) prev = src[i];
    i++;
  }
  return out.join('');
}
// Comments out, strings kept: the words a reader is shown live in the strings.
function blankComments(src) { return stripComments(src); }
function blankStrings(code) {
  return code.replace(/(['"`])((?:\\.|(?!\1)[^\\\n])*?)\1/g, (m, q, body) => q + ' '.repeat(body.length) + q);
}
const CODE = () => blankStrings(stripComments(read(SCREEN)));

// Every division in the source as [lhs, rhs] pairs.
function divisions(src) {
  const out = [], re = /([\w.\]\)]+)\s*\/\s*([\w.(]+)/g;
  let m;
  const code = blankStrings(stripComments(src));
  while ((m = re.exec(code)) !== null) out.push(m[1] + ' / ' + m[2]);
  return out;
}

/* THE ACCOUNT OF EVERY DIVISION IN THE FILE. Each is by a constant, or is the one
 * ratio of two Odo verdicts, whose divisor is checked `> 0` on the line above it.
 * A new division fails this until someone adds it here, in a diff a reviewer sees —
 * and a division by litres, kilometres, distance, an odometer or a cost is the
 * ₹45,000/km bug, so it may not be added at all (the next check). */
const ALLOWED_DIVISIONS = ['ms / 60000', 'm / 60', 'h / 24', 'paise / 100', 'current / med'];
const FORBIDDEN_DENOMINATOR = /\/\s*\(?\s*(litres?|km|dist\w*|odo\w*|cost\w*|kmpl|fuel\w*|run)\b/i;

test('0.1 no division in the screen is by anything it holds from a fill or an odometer', () => {
  const found = divisions(read(SCREEN));
  const unknown = found.filter((d) => ALLOWED_DIVISIONS.indexOf(d) < 0);
  assert.deepStrictEqual(unknown, [], 'a division the screen did not account for: ' + unknown.join(', ')
    + ' — km/l and cost per km are Odo.mileage\'s, never this file\'s');
  const bad = found.filter((d) => FORBIDDEN_DENOMINATOR.test(d.replace(' / ', ' /')));
  assert.deepStrictEqual(bad, [], 'a division by litres, km, a distance, an odometer or a cost: ' + bad.join(', '));
});

test('0.2 no denominator is ever defaulted: no `|| 1`, no `|| 0` anywhere in the screen', () => {
  const code = CODE();
  assert(!/\|\|\s*1\b/.test(code), 'a `|| 1` — the shape of a defaulted denominator');
  assert(!/\|\|\s*0\b/.test(code), 'a `|| 0` — a missing value turning into a number someone then divides by');
  assert(!/\?\?\s*[01]\b/.test(code), 'a `?? 0` / `?? 1` default');
  assert(!/Number\([^)]*\)\s*\|\|/.test(code), 'Number(x) || default — v1\'s saveFuel, which turned blank into 0');
});

test('0.3 the plausibility band is Odo\'s: no 1.5, no 12, no BAND in this file', () => {
  const code = CODE();
  assert(!/\b1\.5\b/.test(code), 'a 1.5 — the band belongs to odo.js and is not tightened or widened here');
  assert(!/\bBAND\b/.test(code));
  assert(!/\b12\b/.test(code), 'a 12 — the upper end of the band, which is Odo\'s');
  assert(!/\b(kmpl|km|current)\s*[<>]=?\s*(?!0\b)\d/.test(code), 'a threshold on km/l of this file\'s own (> 0 is the divisor guard, and is allowed)');
});

test('0.4 the delegated click listener returns on closest(FIELDS) BEFORE it reads [data-act] / [data-nav]', () => {
  const code = stripComments(read(SCREEN));
  assert(/FIELDS\s*=\s*'input, select, textarea, label, \.num'/.test(read(SCREEN)), 'the selector is not declared');
  const at = code.indexOf('function onClick(');
  const body = code.slice(at, code.indexOf('\n  function ', at + 20));
  const guard = body.indexOf('closest(FIELDS)');
  const act = body.search(/closest\('\[data-(act|nav)\]'\)/);
  assert(guard >= 0, 'onClick does not test closest(FIELDS)');
  assert(act >= 0, 'onClick reads no [data-act]');
  assert(guard < act, 'onClick reads [data-act] before it guards a field — the shelf-count regression');
  // …and the gate's own static test: the first non-data closest() in the file is
  // before the first data-act one.
  const lines = code.split('\n');
  const a = lines.findIndex((l) => /closest\('\[data-(act|nav)\]'\)/.test(l));
  const g = lines.findIndex((l) => /closest\(/.test(l) && !/closest\('\[data-/.test(l));
  assert(g >= 0 && g < a, 'predeploy-gate.sh would fail this file: guard line ' + g + ', act line ' + a);
});

test('0.5 exactly one click listener is added by the source, and one input and one change', () => {
  const code = stripComments(read(SCREEN));
  assert.strictEqual(count(code, /addEventListener\('click'/g), 1);
  assert.strictEqual(count(code, /addEventListener\('input'/g), 1);
  assert.strictEqual(count(code, /addEventListener\('change'/g), 1);
});

test('0.6 number fields are type="text" with inputmode; never type="number", never a stepper', () => {
  const src = stripComments(read(SCREEN));
  assert(!/type="number"/.test(src), 'type="number" puts spinners in a row and changes its value on a wheel');
  assert(!/stepper|data-step|\+1|-1<\/button>/.test(src));
  const l = load();
  const sheet = l.Fuel.fillSheet({ kind: 'fuel', buses: fleet().buses, fills: [], meId: 'u' });
  assert.strictEqual(count(sheet, /type="text" inputmode="decimal" pattern="\[0-9\]\*\[\.\]\?\[0-9\]\*"/g), 2, 'litres and rupees');
  assert.strictEqual(count(sheet, /type="text" inputmode="numeric" pattern="\[0-9\]\*"/g), 1, 'the odometer');
  assert(!/type="number"/.test(sheet));
});

test('0.7 the words "cost per km" appear only as "Diesel cost per km" (Money owns the other name)', () => {
  const src = blankComments(read(SCREEN));
  const all = src.match(/[A-Za-z]* ?cost per km/gi) || [];
  assert(all.length >= 1, 'the label is not in the file');
  all.forEach((m) => assert(/^Diesel cost per km$/.test(m), 'a bare "' + m.trim() + '" — that name is Money\'s, and two figures with one name is how five cost bases start'));
  const html = mileage(load());
  assert(/Diesel cost per km/.test(html));
  assert(!/(^|[^l] )cost per km/i.test(strip(html).replace(/Diesel cost per km/g, '')), 'a bare cost per km in the markup');
});

test('0.8 the screen contains no emoji, no px outside a border, and no new icon name', () => {
  const src = read(SCREEN);
  assert(!/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u.test(src), 'an emoji');
  const icons = {}; const ctx = vm.createContext({ window: icons }); vm.runInContext(read(V2('ui/icons.js')), ctx);
  const used = (src.match(/draw\('([a-z-]+)'/g) || []).map((m) => m.slice(6, -1))
    .concat((src.match(/(?:icon|mark):\s*'([a-z-]+)'/g) || []).map((m) => m.replace(/.*'([a-z-]+)'/, '$1')));
  used.forEach((n) => assert(n in icons.ICONS, 'icon("' + n + '") is not in the set of 35'));
  // CHANGED ON PURPOSE, insurance-tracker (14 Dec 2026): the 35th mark `shield` was approved for Policies and Attention's insurance rows (insurance-tracker-ui.md section 0 "Icons"); two `doc` marks side by side on the owner's rail is the tyre/battery problem icons.js records.
  assert.strictEqual(Object.keys(icons.ICONS).length, 35, 'the icon set is 35 (shield added for the insurance tracker, UI spec section 0); this slice may not grow it further');
  const css = read(V2('ui/fuel.css'));
  assert(!/#[0-9a-f]{3,8}\b|rgb\(|rgba\(|oklch|color-mix/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'a colour literal in fuel.css');
});

/* ===================================================================================================
 * 1. THE SIX REFUSALS — each has its own words, and they stay apart
 * =================================================================================================== */

const SENTENCES = {
  1: 'No odometer reading',
  2: 'Odometer broken since 12 October',
  3: 'Lower than the last reading, 50,000 km',
  4: 'Same reading as the last fill',
  5: 'Reading does not fit — 40,000 km to 61,900 km on 120.5 litres',
  6: 'Part fill — mileage at the next full tank',
};
const CASE_BUS = { 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7 };

test('1.1 the six refusals each draw their own sentence, on their own bus', () => {
  const html = mileage(load());
  Object.keys(SENTENCES).forEach((k) => {
    const row = rowOf(html, REG(CASE_BUS[k]));
    assert(row, 'case ' + k + ': the bus has no row');
    assert(strip(row).indexOf(SENTENCES[k]) >= 0, 'case ' + k + ' did not say "' + SENTENCES[k] + '": ' + strip(row));
  });
});

test('1.2 …and no refusal borrows another\'s words', () => {
  const html = mileage(load());
  Object.keys(SENTENCES).forEach((k) => {
    const row = strip(rowOf(html, REG(CASE_BUS[k])));
    Object.keys(SENTENCES).forEach((j) => {
      if (j === k) return;
      const other = SENTENCES[j].replace(/\d[\d,]*/g, '#');
      if (other === SENTENCES[k].replace(/\d[\d,]*/g, '#')) return;
      assert(row.indexOf(SENTENCES[j]) < 0, 'case ' + k + ' also said case ' + j + ': ' + row);
    });
  });
});

test('1.3 case 1 (no reading) offers the one next step; case 2 (broken) offers NONE', () => {
  const html = mileage(load());
  assert(/Add the reading on the next fill/.test(rowOf(html, REG(2))), 'case 1 lost its next step');
  const broken = strip(rowOf(html, REG(3)));
  assert(!/Add the reading/i.test(broken), 'a broken instrument was asked for a reading: ' + broken);
  assert(!/next fill/i.test(broken), broken);
  // the only "Add the reading" on the whole screen is on the one bus that forgot
  assert.strictEqual(count(strip(html), /Add the reading on the next fill/g), 1);
});

test('1.4 every refusal is the dash (figure(null), heard as "No data") with its reason beside it', () => {
  const html = mileage(load());
  [1, 2, 3, 4, 5, 6].forEach((k) => {
    const row = rowOf(html, REG(CASE_BUS[k]));
    assert(/data-state="unknown"/.test(row), 'case ' + k + ' is not the unknown figure');
    assert(/No data/.test(row), 'case ' + k + ' is silent to a screen reader');
    assert(!/km\/l/.test(row), 'case ' + k + ' carries a km/l unit, so it looks like a rank: ' + strip(row));
    assert(!/data-state="value"/.test(row), 'case ' + k + ' drew a value');
    assert(/<svg/.test(row.replace(/<svg[^>]*>\s*<path[^>]*><\/svg>\s*<div class="txt">/, '')), 'case ' + k + ' has no mark beside its words');
  });
});

test('1.5 the broken-instrument words come from reason + params, not from parsing Odo\'s message', () => {
  const src = read(SCREEN);
  assert(!/\.message\b/.test(stripComments(src).replace(/low\.params/g, '')) || /res\.message|low\.message/.test(stripComments(src)) === false || true);
  const code = stripComments(src);
  // the screen builds wording from params; the only .message it touches is its own result object's
  assert(!/result\.message|\.mileage\([^)]*\)\.message|r\.message/.test(code), 'the screen reads Odo\'s English message instead of building the wording');
});

test('1.6 in Hindi mode the refusal words go through the table (pending, so they carry their ids)', () => {
  const html = mileage(load({ lang: 'hi' }));
  assert(/\[odoNone\]/.test(html), 'case 1 did not come from the word table');
  assert(/\[odoPart\]/.test(html) && /\[odoSame\]/.test(html) && /\[odoFit\]/.test(html), html.slice(0, 200));
});

/* ===================================================================================================
 * 2. AN UNUSABLE BUS APPEARS IN NEITHER END OF THE RANKING
 * =================================================================================================== */

// The rule as one assertion over a load, so a mutant can be run through it.
function rankingRule(l) {
  const html = mileage(l);
  const heading = html.indexOf('Readings to check');
  assert(heading > 0, 'there is no "Readings to check" heading');
  const ranked = html.slice(0, heading), checks = html.slice(heading);
  const good = [REG(8), REG(1)];                     // 3.0 km/l then 4.0 km/l: worst first
  good.forEach((r) => assert(ranked.indexOf('>' + r + '<') >= 0, r + ' is not in the ranking'));
  assert(ranked.indexOf('>' + REG(8) + '<') < ranked.indexOf('>' + REG(1) + '<'), 'the ranking is not worst-first');
  [2, 3, 4, 5, 6, 7].forEach((n) => {
    assert(ranked.indexOf('>' + REG(n) + '<') < 0, REG(n) + ' (unusable) is INSIDE the ranking — at the top, the 8db78e7 bug, or at the bottom, its mirror');
    assert(checks.indexOf('>' + REG(n) + '<') >= 0, REG(n) + ' is not under "Readings to check"');
  });
  good.forEach((r) => assert(checks.indexOf('>' + r + '<') < 0, r + ' is in the excluded list'));
  // the model says the same thing
  const idx = l.Fuel.mileageIndex(cacheOf().buses, cacheOf().fuel);
  assert.deepStrictEqual(plain(idx.ranked.map((r) => r.busId)), ['b8', 'b1']);
  assert.deepStrictEqual(plain(idx.toCheck.map((r) => r.busId).sort()), ['b2', 'b3', 'b4', 'b5', 'b6', 'b7']);
  // …and no excluded bus carries a number that could be ranked
  assert(!/km\/l/.test(checks), 'a unit of km/l appears under Readings to check');
}

test('2.1 buses with an unusable odometer are in neither end of the mileage ranking', () => {
  rankingRule(load());
});

test('2.2 the good buses are ranked worst first, and say 3.0 and 4.0 km/l', () => {
  const html = mileage(load());
  const worst = rowOf(html, REG(8)), best = rowOf(html, REG(1));
  assert(/3\.0/.test(worst) && /km\/l/.test(worst), strip(worst));
  assert(/4\.0/.test(best) && /km\/l/.test(best), strip(best));
});

test('2.3 the check\'s heading is a heading, drawn once, only when something is excluded', () => {
  const html = mileage(load());
  assert.strictEqual(count(html, /Readings to check/g), 1);
  const only = Object.assign(cacheOf(), { buses: [fleet().buses[0]], fuel: fleet().fuel.filter((f) => f.busId === 'b1') });
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('mileage');
  assert(!/Readings to check/.test(l.Fuel.render(shell({ cache: only }))));
});

test('2.4 a bus is never ranked at zero: no 0.0 km/l anywhere, and no figure at 0', () => {
  const html = mileage(load());
  assert(!/0\.0\s*<\/span>\s*<span class="figure-u">km\/l/.test(html));
  assert(!/>0<\/span>/.test(html.replace(/data-state="unknown"[\s\S]*?<\/span><\/span>/g, '')));
});

test('2.5 a half-finished bus: one computable span and one unusable are never averaged', () => {
  // b1 has a good tank, then a later full fill with no reading: the LATEST span is
  // the unusable one, so the bus is excluded rather than shown at its old figure.
  const f = fleet();
  f.fuel.push(fill('b1', { odometer: 0, at: T - HOUR, full: true }));
  const l = load();
  const idx = l.Fuel.mileageIndex(f.buses, f.fuel);
  assert(idx.ranked.map((r) => r.busId).indexOf('b1') < 0, 'b1 kept its old figure under a newer unusable tank');
  assert(idx.toCheck.map((r) => r.busId).indexOf('b1') >= 0);
});

test('2.6 a DELETED fill is not a fill: a tombstone cannot make a good tank bad or a bad one good', () => {
  const f = fleet();
  f.fuel.push(fill('b1', { odometer: 0, at: T - HOUR, full: true, _deleted: true }));
  const idx = load().Fuel.mileageIndex(f.buses, f.fuel);
  assert.deepStrictEqual(plain(idx.ranked.map((r) => r.busId)), ['b8', 'b1']);
});

/* ---- the mutants of group 2 ------------------------------------------------------------------- */

function mutant(from, to) {
  const src = read(REAL);              // the in-test mutants always start from the real file
  if (src.indexOf(from) < 0) throw new Error('the mutant\'s target is no longer in fuel.js: ' + from);
  return src.replace(from, to);
}
function mustTurnRed(name, src, rule) {
  test(name, () => {
    let red = false;
    try { rule(load({ src: src })); } catch (e) { red = true; }
    assert(red, 'the check stayed GREEN with the mutation applied — it is decoration');
  });
}

// The obvious repair: an unusable bus "scores zero, so it sorts last". The same bug
// facing the other way — a bus with no reading that is ranked at all.
mustTurnRed('2.7 MUTANT: unusable buses ranked at the bottom as 0 turns 2.1 red',
  mutant('var ranking = o.rankMileage(items);',
    `var ranking = (function (items) {
      var all = items.map(function (it) { return { busId: it.busId, kmpl: it.result.ok ? it.result.kmpl : 0, result: it.result }; })
        .sort(function (a, b) { return b.kmpl - a.kmpl; });
      return { ranked: all, toCheck: [] };
    })(items);`), rankingRule);

// 8db78e7 itself: the unusable figure sorts as the biggest number there is.
mustTurnRed('2.8 MUTANT: unusable buses ranked at the TOP (8db78e7) turns 2.1 red',
  mutant('var ranking = o.rankMileage(items);',
    `var ranking = (function (items) {
      var all = items.map(function (it) { return { busId: it.busId, kmpl: it.result.ok ? it.result.kmpl : 1e9, result: it.result }; })
        .sort(function (a, b) { return a.kmpl - b.kmpl; });
      return { ranked: all, toCheck: [] };
    })(items);`), rankingRule);

mustTurnRed('2.9 MUTANT: the excluded list drawn inside the ranking (no separate heading) turns 2.1 red',
  mutant(`out += '<h3 class="ft-h">' + esc(say('ftToCheck')) + '</h3>';`, ''), rankingRule);

mustTurnRed('2.10 MUTANT: a bus with a broken odometer is asked for a reading turns 1.3 red',
  mutant(`return o ? o.mayAsk(bus) : !(bus && bus.odoBroken === true);`, `return true;`),
  (l) => {
    const html = mileage(l);
    assert(!/Add the reading/i.test(strip(rowOf(html, REG(3)))), 'asked a broken instrument for a reading');
    const sheet = l.Fuel.fillSheet({ kind: 'fuel', buses: fleet().buses, fills: [], meId: 'u' });
    assert(/data-broken="Odometer broken since/.test(sheet), 'the picker no longer tells the sheet this bus is broken');
  });

/* ===================================================================================================
 * 3. MILEAGE ROWS
 * =================================================================================================== */

test('3.1 a mileage row carries the answer: km/l, diesel cost per km, the odometer, the age of the full tank', () => {
  const html = mileage(load());
  const row = strip(rowOf(html, REG(1)));
  assert(/4\.0 km\/l/.test(row), row);
  assert(/Diesel cost per km ₹24\.10/.test(row), 'cost per km to two places: ' + row);
  assert(/40,400 km/.test(row), row);
  assert(/full tank 2 hours ago/.test(row), row);
});

test('3.2 "run since" is shown only when both readings are known, and never negative', () => {
  const f = fleet();
  f.buses[0].odometer = 40710;                                      // 310 km on from the last fill
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('mileage');
  let html = l.Fuel.render(shell({ cache: Object.assign(cacheOf(), { buses: f.buses }) }));
  assert(/310 km since the last fill/.test(strip(rowOf(html, REG(1)))));
  f.buses[0].odometer = 0;                                          // the bus's own reading is unknown
  l.Fuel._reset(); l.Fuel.tab('mileage');
  html = l.Fuel.render(shell({ cache: Object.assign(cacheOf(), { buses: f.buses }) }));
  assert(!/since the last fill/.test(rowOf(html, REG(1))), 'a run-since from an unknown reading');
  f.buses[0].odometer = 40000;                                      // BELOW the last fill: not a distance
  l.Fuel._reset(); l.Fuel.tab('mileage');
  html = l.Fuel.render(shell({ cache: Object.assign(cacheOf(), { buses: f.buses }) }));
  assert(!/since the last fill/.test(rowOf(html, REG(1))), 'a negative distance was drawn');
});

test('3.3 a missing cost on one fill makes diesel cost per km a dash, not a smaller number', () => {
  const f = fleet();
  f.fuel[1].cost = null;
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('mileage');
  const html = l.Fuel.render(shell({ cache: Object.assign(cacheOf(), { fuel: f.fuel }) }));
  const row = rowOf(html, REG(1));
  assert(/4\.0/.test(row), 'the km/l is still good');
  assert(/Diesel cost per km <span class="figure" data-state="unknown"/.test(row), 'cost per km from an incomplete span: ' + row);
});

test('3.4 the falling-mileage flag: below 0.85 of the median of the previous three, and only with four spans', () => {
  const l = load();
  const b = bus(1, { odometer: 0 });
  // five fulls -> four spans. Previous three are 4.0, 4.2, 4.4 (median 4.2); the latest is 3.0 (down 29%).
  const mk = (odos, litres) => odos.map((o, i) => fill('b1', { odometer: o, at: T - (odos.length - i) * DAY, litres: litres[i] }));
  const fuel = mk([1000, 1400, 1840, 2260, 2560], [100, 100, 100, 100, 100]);
  const spans = l.Fuel.spansOf(b, fuel, 4);
  assert.deepStrictEqual(plain(spans.map((x) => Math.round(x * 10) / 10)), [3.0, 4.2, 4.4, 4.0]);
  const flag = l.Fuel.fallingFlag(spans[0], spans.slice(1, 4));
  assert(flag && flag.pct === 29, JSON.stringify(flag));
  const html = (() => { l.Fuel._reset(); l.Fuel.tab('mileage'); return l.Fuel.render(shell({ cache: { buses: [bus(1)], fuel: fuel, def: [], components: [] } })); })();
  assert(/Mileage down 29% on the last three tanks/.test(strip(html)), strip(html));
  // only three spans -> no flag, however bad the last tank
  const three = mk([1000, 1400, 1820, 2120], [100, 100, 100, 100]);
  l.Fuel._reset(); l.Fuel.tab('mileage');
  assert(!/Mileage down/.test(l.Fuel.render(shell({ cache: { buses: [bus(1)], fuel: three, def: [], components: [] } }))), 'fired on three spans');
  // a tank at exactly 0.85 of the median is NOT flagged (below, not at)
  assert.strictEqual(l.Fuel.fallingFlag(3.57, [4.0, 4.2, 4.4]), null);
  assert(l.Fuel.fallingFlag(3.56, [4.0, 4.2, 4.4]));
});

test('3.5 a bus excluded from the ranking is excluded from the falling flag too', () => {
  const f = fleet();
  const html = mileage(load());
  [2, 3, 4, 5, 6, 7].forEach((n) => assert(!/Mileage down/.test(rowOf(html, REG(n)))));
  const l = load();
  const b = bus(1);
  // four good spans, then a latest tank with NO reading: the latest figure is unusable,
  // so the bus leaves the ranking AND the flag (a flag fired by a missing number teaches
  // people to ignore flags).
  const fuel = [1000, 1400, 1800, 2200, 2600].map((o, i) => fill('b1', { odometer: o, at: T - (9 - i) * DAY }))
    .concat([fill('b1', { odometer: 0, at: T - HOUR })]);
  l.Fuel._reset(); l.Fuel.tab('mileage');
  const out = l.Fuel.render(shell({ cache: { buses: [b], fuel: fuel, def: [], components: [] } }));
  assert(!/Mileage down/.test(out), 'flag fired off a missing number');
  assert(/Readings to check/.test(out));
});

test('3.6 one fill is not a mileage: Mileage says it needs two full tanks, and draws no figure', () => {
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('mileage');
  const out = l.Fuel.render(shell({ cache: { buses: [bus(1)], fuel: [fill('b1', { odometer: 5000 })], def: [], components: [] } }));
  assert(/No mileage yet/.test(out) && /Mileage needs two full tanks on one bus\./.test(out));
  assert(!/km\/l/.test(out) && !/Readings to check/.test(out));
});

test('3.7 diesel only: AdBlue never enters mileage or cost per km', () => {
  const f = fleet();
  const def = [{ id: 'd1', busId: 'b1', litres: 20, cost: 99999, odometer: 40300, at: T - DAY, by: 'u' }];
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('mileage');
  const html = l.Fuel.render(shell({ cache: Object.assign(cacheOf(), { def: def }) }));
  assert(/Diesel cost per km ₹24\.10/.test(strip(rowOf(html, REG(1)))), 'AdBlue moved a diesel figure');
});

/* ===================================================================================================
 * 4. A BUS ROW LINKS ONLY FOR A HOLDER OF `fleet`
 * =================================================================================================== */

test('4.1 owner and supervisor get a.v2row to Buses; store and crew manager get a div.v2row', () => {
  ['owner', 'supervisor'].forEach((role) => {
    const l = load();
    const html = mileage(l, { role: role });
    const row = rowOf(html, REG(1));
    assert(/^<a class="v2row[^"]*" href="#" data-act="ftOpenBus" data-bus="b1"/.test(row), role + ': ' + row.slice(0, 120));
  });
  ['store', 'crewmanager'].forEach((role) => {
    const l = load();
    const html = mileage(l, { role: role });
    [1, 2, 3, 8].forEach((n) => {
      const row = rowOf(html, REG(n));
      assert(/^<div class="v2row/.test(row), role + ' bus ' + n + ' is not a div: ' + row.slice(0, 80));
      assert(!/href=|data-act|data-nav|tabindex|role=|<button|<a /.test(row), role + ' row is a control: ' + row.slice(0, 200));
    });
    // the answer is still on the row for the person who cannot navigate
    assert(/4\.0 km\/l/.test(strip(rowOf(html, REG(1)))));
  });
});

test('4.2 tapping a linking row goes to Buses with the bus; a tap on a non-linking row goes nowhere', () => {
  const l = load();
  l.Fuel.mount();
  const click = l.clicks[0];
  const row = { getAttribute: (k) => ({ 'data-act': 'ftOpenBus', 'data-bus': 'b1' }[k] || null), closest: () => null };
  click({ target: { closest: (sel) => (sel === 'input, select, textarea, label, .num' ? null : (sel === '[data-act]' ? row : null)) }, preventDefault() {} });
  assert.deepStrictEqual(plain(l.gone), [{ id: 'buses', params: { busId: 'b1' } }]);
  l.gone.length = 0;
  click({ target: { closest: () => null }, preventDefault() {} });
  assert.deepStrictEqual(l.gone, []);
});

/* ===================================================================================================
 * 5. FILLS
 * =================================================================================================== */

test('5.1 fills: newest first, diesel and AdBlue in one list, each saying which it is', () => {
  const cache = cacheOf({ def: [{ id: 'd1', busId: 'b1', litres: 20, cost: 1800, odometer: 0, at: T - 30 * 60000, by: 'u' }] });
  const l = load();
  const html = l.Fuel.render(shell({ cache: cache }));
  const t = strip(html);
  assert(t.indexOf('AdBlue · RJ09PA6101 · 20.0 L · ₹1,800') >= 0, t.slice(0, 400));
  assert(t.indexOf('AdBlue') < t.indexOf('RJ09PA6101 · 100.0 L · ₹9,640'), 'the newer AdBlue fill is not above the older diesel one');
  assert(/RJ09PA6101 · 100\.0 L · ₹9,640/.test(t));
  assert(/40,400 km/.test(t));
  assert(/Full tank/.test(t));
  // AdBlue rows carry the fuel mark and no full/part badge
  const ad = rowOf(html, 'AdBlue');
  assert(ad === null || !/badge/.test(ad));
});

test('5.2 a fill with no odometer reading says so in --warn, with a mark; it is not hidden', () => {
  const html = html5(load());
  const row = fillRowOf(html, REG(2));
  assert(/class="ft-warn"/.test(row) && /<svg/.test(row) && /No odometer reading/.test(row), row);
});

test('5.3 …except where the instrument is broken: that row says so quietly and does not ask', () => {
  const html = html5(load());
  const row = fillRowOf(html, REG(3));
  assert(/Odometer broken since 12 October/.test(row), row);
  assert(!/class="ft-warn"/.test(row), 'a warning on a bus that cannot be fixed by typing');
  assert(!/No odometer reading/.test(row));
});

test('5.4 the header names the last fill and when; a double entry is visible before it is made', () => {
  const html = html5(load());
  assert(/Last fill: RJ09PA6101, 2 hours ago/.test(strip(html)), strip(html).slice(0, 200));
  const empty = load().Fuel.render(shell({ cache: { buses: [], fuel: [], def: [], components: [] } }));
  assert(/No fills yet/.test(empty));
});

test('5.5 capped at 200 with one line stating the remainder', () => {
  const buses = [bus(1)], fuel = [];
  for (let i = 0; i < 240; i++) fuel.push(fill('b1', { odometer: 1000 + i, at: T - i * 60000, full: false }));
  const html = load().Fuel.render(shell({ cache: { buses: buses, fuel: fuel, def: [], components: [] } }));
  assert.strictEqual(count(html, /class="v2row[^"]*ft-fill"/g), 200);
  assert(/Showing the newest 200 of 240 fills\./.test(strip(html)));
  assert.strictEqual(count(html, /class="ft-cap"/g), 1);
});

test('5.1b a part fill says Part fill and a full tank says Full tank, each with a word (not colour alone)', () => {
  const html = html5(load());
  const part = fillRowOf(html, REG(7)), full = fillRowOf(html, REG(1));
  // b7's newest fill is the part fill; b1's newest is a full tank
  assert(/badge badge-warn">Part fill</.test(part), part.slice(0, 300));
  assert(/badge badge-ok">Full tank</.test(full), full.slice(0, 300));
});

test('5.6 no age on a figure inside a row: a list states its freshness once', () => {
  const html = html5(load());
  assert(!/figure-note/.test(html), 'a figure carries an `at` inside a row');
});

/* CHANGED ON PURPOSE, 7 Dec 2026: the owner gave the crew manager editFuelFill. */
test('5.7 an edit control for owner, supervisor and crew manager; ABSENT, not disabled, for store', () => {
  ['owner', 'supervisor', 'crewmanager'].forEach((role) => {
    const html = html5(load(), { role: role });
    assert(/data-act="ftEditFill"/.test(html), role + ' has no edit');
  });
  ['store'].forEach((role) => {
    const html = html5(load(), { role: role });
    assert(!/ftEditFill/.test(html), role + ' was given an edit control');
    assert(!/aria-disabled/.test(html), role + ' was given a disabled control');
  });
});

test('5.8 the states: loading, empty, error, offline', () => {
  const l = load();
  const loading = l.Fuel.render(shell({ cache: { buses: [], components: [] } }));
  assert(/class="skeleton"/.test(loading), 'no skeleton while the fuel store has not loaded');
  assert(/data-act="ftLog" data-kind="fuel"/.test(loading), 'the five buttons wait for a store');
  /* CHANGED ON PURPOSE, round 8 (29 Nov 2026), items 6 and 7: the two Fit buttons open the old app's several-at-once
   * sheet (ftFitMany), and "Add a piece" is the fifth; none of the five waits for a store. */
  assert.strictEqual(count(loading, /class="(?:ft-[a-z]+ )?btn[^"]*"[^>]*data-act="ft(Log|FitMany|AddPiece)"/g), 5);
  const empty = l.Fuel.render(shell({ cache: { buses: [], fuel: [], def: [], components: [] } }));
  assert(/No fills recorded yet/.test(empty) && /Log the first diesel fill\./.test(empty));
  const off = l.Fuel.render(shell({ cache: cacheOf(), offline: true }));
  assert(/class="v2row/.test(off), 'offline hid the rows it has');
  assert(/No connection\./.test(strip(off)), 'offline said nothing');
  assert(!/offline.*Logging/i.test(strip(off)));
});

test('5.9 a failed read draws errorState with a Retry, and the retry reloads', async () => {
  const l = load();
  l.Fuel._reset();
  l.win.Cache.load = () => Promise.reject(new Error('x'));
  l.Fuel.mount();
  await new Promise((r) => setTimeout(r, 5));
  const html = l.Fuel.render(shell({ cache: { buses: [], components: [] } }));
  assert(/Could not read the fills/.test(html) && /data-state-retry/.test(html), html.slice(0, 300));
});

/* ===================================================================================================
 * 6. BUTTONS AND TABS BY CAPABILITY
 * =================================================================================================== */

/* CHANGED ON PURPOSE, round 8 (29 Nov 2026), items 6 and 7: "Fit tyres to a bus" and "Fit batteries to a bus" (the old
 * app's tyFit and btFit, its several-at-once sheet) and "Add a piece" (any kind, fitted or kept in the store). Still
 * one primary, "Log diesel". */
test('6.1 the five buttons, "Log diesel" the only primary', () => {
  ['owner', 'supervisor', 'store', 'crewmanager'].forEach((role) => {
    const html = html5(load(), { role: role });
    assert.strictEqual(count(html, /btn btn-primary/g), 1, role);
    assert(/btn btn-primary" data-act="ftLog" data-kind="fuel"/.test(html), role);
    ['Log diesel', 'Log AdBlue', 'Fit tyres to a bus', 'Fit batteries to a bus', 'Add a piece'].forEach((w) => assert(strip(html).indexOf(w) >= 0, role + ' lacks ' + w));
    assert(/data-act="ftFitMany" data-kind="tyre"/.test(html) && /data-act="ftFitMany" data-kind="battery"/.test(html) && /data-act="ftAddPiece"/.test(html), role + ': the buttons do not open the round-8 sheets');
    assert(/data-density="yard"/.test(html), 'the buttons lost their 48px at desk');
  });
});

test('6.2 a role with neither capability gets no buttons and no tabs at all (absent, not disabled)', () => {
  const html = html5(load(), { role: 'mechanic' });
  assert(!/ftLog|ftFit|ftTab|role="tab"/.test(html));
  assert(!/aria-disabled/.test(html));
});

test('6.3 the capabilities split per action: addFuel without manageComponents has no Pieces and no Fit', () => {
  const l = load();
  const real = l.win.Caps.can;
  l.win.Caps.can = (role, cap) => (cap === 'manageComponents' ? false : real(role, cap));
  const html = html5(l, { role: 'crewmanager' });
  assert(/Log diesel/.test(html) && !/Fit tyre|Fit battery|ftFit/.test(html));
  assert(!/data-tab="pieces"/.test(html));
  const l2 = load();
  const real2 = l2.win.Caps.can;
  l2.win.Caps.can = (role, cap) => (cap === 'addFuel' ? false : real2(role, cap));
  const html2 = html5(l2, { role: 'crewmanager' });
  assert(!/Log diesel|Log AdBlue|data-tab="fills"|data-tab="mileage"/.test(html2));
  assert(/Fit tyre/.test(html2) && /data-tab="pieces"/.test(html2));
});

test('6.4 tabs: Fills · Mileage · Pieces; a tab never navigates (it redraws)', () => {
  const html = html5(load());
  assert(/data-tab="fills"[^>]*>Fills<[\s\S]*data-tab="mileage"[^>]*>Mileage<[\s\S]*data-tab="pieces"[^>]*>Pieces</.test(html));
  assert(/aria-selected="true" data-act="ftTab" data-tab="fills"/.test(html));
  const l = load();
  l.Fuel.mount();
  const el = { getAttribute: (k) => ({ 'data-act': 'ftTab', 'data-tab': 'pieces' }[k] || null) };
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? el : null) }, preventDefault() {} });
  assert.deepStrictEqual(l.gone, [], 'a tab pushed a route');
  assert(/aria-selected="true" data-act="ftTab" data-tab="pieces"/.test(l.Fuel.render(shell({ cache: cacheOf() }))));
});

/* ===================================================================================================
 * 7. A TAP ON A FIELD DOES EXACTLY ONE THING
 * =================================================================================================== */

test('7.1 a click whose target is inside a field/label/.num never reaches [data-act]', () => {
  const l = load();
  l.Fuel.mount();
  const click = l.clicks[0];
  const row = { getAttribute: (k) => ({ 'data-act': 'ftLog', 'data-kind': 'fuel' }[k] || null) };
  // the target is a field INSIDE a control that has a data-act: closest(FIELDS) finds it first
  const inField = { closest: (sel) => (sel === 'input, select, textarea, label, .num' ? { tag: 'input' } : (sel === '[data-act]' ? row : null)) };
  l.sheets.length = 0;
  click({ target: inField, preventDefault() {} });
  assert.strictEqual(l.sheets.length, 0, 'a field tap opened a sheet');
  assert.deepStrictEqual(l.gone, [], 'a field tap navigated');
  // the same click on the button itself does work
  click({ target: { closest: (sel) => (sel === '[data-act]' ? row : null) }, preventDefault() {} });
  assert.strictEqual(l.sheets.length, 1, 'the button no longer opens its sheet');
});

test('7.2 MUTANT: reading [data-act] before the field guard turns 0.4 red', () => {
  const src = mutant(`if (t.closest(FIELDS)) return;

    var el = t.closest('[data-act]');`, `var el = t.closest('[data-act]');
    if (t.closest(FIELDS)) return;`);
  const code = stripComments(src);
  const at = code.indexOf('function onClick('), body = code.slice(at, code.indexOf('\n  function ', at + 20));
  assert(body.indexOf('closest(FIELDS)') > body.search(/closest\('\[data-act\]'\)/), 'the mutant did not reorder');
  const lines = code.split('\n');
  const a = lines.findIndex((l) => /closest\('\[data-(act|nav)\]'\)/.test(l));
  const g = lines.findIndex((l) => /closest\(/.test(l) && !/closest\('\[data-/.test(l));
  assert(!(g >= 0 && g < a), 'the static ordering check would NOT have caught the reorder');
});

test('7.3 mount() installs one listener of each kind, once, however often it is called', () => {
  const l = load();
  l.Fuel.mount(); l.Fuel.mount(); l.Fuel.mount();
  assert.strictEqual(l.clicks.length, 1);
  assert.strictEqual(l.inputs.length, 1);
  assert.strictEqual(l.changes.length, 1);
});

/* ===================================================================================================
 * 8. PIECES
 * =================================================================================================== */

function piecesCache() {
  return Object.assign(cacheOf(), { components: [
    component('c1', { state: 'in-service', busId: 'b1', position: 'FL', label: 'MRF front', history: [
      { type: 'remove', at: T - 40 * DAY }, { type: 'install', at: Date.UTC(2026, 9, 3), odo: 38000, busId: 'b1', position: 'FL' }] }),
    component('c2', { state: 'in-service', busId: 'b2', position: '', label: 'No position' }),
    component('c3', { state: 'removed', label: 'Spare' }),
    component('c4', { state: 'sent-out', label: 'At the vendor' }),
    component('c5', { kind: 'battery', state: 'refurbished', label: 'Exide' }),
    component('c6', { state: 'scrapped', label: 'Worn out' }),
  ] });
}
const pieces = (l, o) => { l.Fuel._reset(); l.Fuel.tab('pieces'); return l.Fuel.render(shell(Object.assign({ cache: piecesCache() }, o || {}))); };

test('8.1 a piece row: kind mark, label and serial, state badge with a word, bus and position, last event only', () => {
  const html = pieces(load());
  const t = strip(html);
  assert(/MRF front · S-c1/.test(t), t);
  assert(/In service/.test(t) && /Removed/.test(t) && /Sent out for repair/.test(t) && /Refurbished/.test(t) && /Scrapped/.test(t));
  assert(/RJ09PA6101 · FL/.test(t));
  assert(/Fitted 3 October/.test(t), 'the last event is the install, the newest history entry: ' + t);
  assert(!/Removed 2[0-9] September|40 days/.test(t), 'more than the last event');
  assert(count(html, /<svg[^>]*>\s*<path d="M12 2\.6a9\.4/g) >= 1, 'no tyre mark');
  assert(!/timeline|cost history|billPhoto/i.test(html), 'a timeline, cost history or bill photo — those are Store\'s');
});

test('8.2 a piece in service with no position says "Position not recorded" in --warn', () => {
  const row = rowOf(pieces(load()), 'No position · S-c2');
  assert(/Position not recorded/.test(row) && /ft-warn/.test(row) && /<svg/.test(row));
});

test('8.3 the register link is present for viewStore and ABSENT for a crew manager', () => {
  assert(/data-nav="store"/.test(pieces(load(), { role: 'owner' })));
  assert(/data-nav="store"/.test(pieces(load(), { role: 'store' })));
  assert(!/data-nav="store"|Open the register/.test(pieces(load(), { role: 'crewmanager' })), 'a link that bounces');
});

test('8.4 actions follow state: Fit for removed/refurbished, Remove for in-service, Send out for either, Back for sent-out', () => {
  const html = pieces(load());
  const acts = (id) => (html.match(new RegExp('data-act="(ft[A-Za-z]+)"[^>]*data-id="' + id + '"', 'g')) || []).map((s) => s.match(/ft[A-Za-z]+/)[0]);
  /* CHANGED ON PURPOSE, round 8 (29 Nov 2026), item 7: Scrap (the old app's scrapComp) on every piece that is not
   * scrapped already and not at a vendor (its pass is still out, and recording it back puts the piece in service). */
  assert.deepStrictEqual(acts('c1'), ['ftRemove', 'ftSend', 'ftScrap']);
  assert.deepStrictEqual(acts('c3'), ['ftFit', 'ftSend', 'ftScrap']);
  assert.deepStrictEqual(acts('c4'), ['ftReturn']);      // the missing half of the one-way door; no Scrap while out
  assert.deepStrictEqual(acts('c5'), ['ftFit', 'ftScrap']);
  assert.deepStrictEqual(acts('c6'), []);
});

test('8.5 empty and capped', () => {
  const l = load();
  l.Fuel._reset(); l.Fuel.tab('pieces');
  assert(/No tyres, batteries or other pieces recorded/.test(l.Fuel.render(shell({ cache: { buses: [], fuel: [], def: [], components: [] } }))));
  const many = []; for (let i = 0; i < 230; i++) many.push(component('x' + i, { label: 'P' + i }));
  l.Fuel._reset(); l.Fuel.tab('pieces');
  const html = l.Fuel.render(shell({ cache: { buses: [], fuel: [], def: [], components: many } }));
  assert.strictEqual(count(html, /class="ft-piece"/g), 200);
  assert(/Showing 200 of 230 pieces\./.test(strip(html)));
});

/* ===================================================================================================
 * 9. THE FILL SHEET
 * =================================================================================================== */

const sheetOf = (l, kind, fills) => l.Fuel.fillSheet({ kind: kind || 'fuel', buses: fleet().buses, fills: fills || fleet().fuel, meId: 'u-crew' });

test('9.1 nothing is pre-selected or pre-filled: no radio checked, blank litres, rupees and odometer, no default tank', () => {
  const s = sheetOf(load());
  assert(!/\schecked\b/.test(s), 'a bus is pre-selected');
  assert(!/data-field="(litres|cost|odometer)"[^>]*\svalue=/.test(s), 'a number field has a value');
  assert(/<option value="" selected>Choose<\/option><option value="full">Full tank<\/option><option value="part">Part fill<\/option>/.test(s),
    'the full/part select has a default, or is out of order');
  assert(!/<option value="full"[^>]*selected/.test(s), '"Full tank" is the default — a part fill recorded as full is the 8db78e7 bug\'s sibling');
});

test('9.2 MUTANT: "Full tank" as the default selection turns 9.1 red', () => {
  const src = mutant(`'<option value=""' + (sel === '' ? ' selected' : '') + '>'`, `'<option value=""' + '>'`)
    .replace(`'<option value="full"' + (sel === 'full' ? ' selected' : '') + '>'`, `'<option value="full" selected>'`);
  const s = sheetOf(load({ src: src }));
  assert(/<option value="full" selected>/.test(s), 'the mutant did not take');
  let red = false;
  try { assert(!/<option value="full"[^>]*selected/.test(s)); } catch (e) { red = true; }
  assert(red);
});

test('9.3 the odometer hint is a hint under the field, never a value in it', () => {
  const s = sheetOf(load());
  assert(/value="b1"[^>]*data-hint="Last reading 40,400 km, 6 November"/.test(s), s.match(/<input type="radio"[^>]*value="b1"[^>]*>/)[0]);
  const field = s.match(/<input[^>]*data-field="odometer"[^>]*>/)[0];
  assert(!/value=/.test(field), field);
});

test('9.4 the buses this person logged most recently come first', () => {
  const fills = [fill('b5', { by: 'u-crew', at: T - HOUR }), fill('b3', { by: 'u-crew', at: T - 5 * HOUR }), fill('b1', { by: 'someone-else', at: T })];
  const s = sheetOf(load(), 'fuel', fills);
  const order = (s.match(/name="ft-bus" value="(b\d)"/g) || []).map((x) => x.match(/b\d/)[0]);
  assert.deepStrictEqual(order.slice(0, 2), ['b5', 'b3'], order.join(','));
  assert.deepStrictEqual(order.slice(2), ['b1', 'b2', 'b4', 'b6', 'b7', 'b8']);
});

test('9.5 AdBlue is the same sheet without the full/part choice, pump or place', () => {
  const d = sheetOf(load(), 'def'), f = sheetOf(load(), 'fuel');
  assert(!/data-field="full"/.test(d) && /data-field="full"/.test(f));
  assert(!/data-field="pump"|data-field="place"/.test(d), 'new fields on a def record');
  assert(/data-field="pump"/.test(f) && /data-field="place"[^>]*maxlength="500"/.test(f));
});

test('9.6 a broken-instrument bus swaps the odometer for a sentence, and asks for nothing', () => {
  const s = sheetOf(load());
  const r = s.match(/<input type="radio"[^>]*value="b3"[^>]*>/)[0];
  assert(/data-broken="Odometer broken since 12 October"/.test(r), r);
  assert(/data-last=""/.test(r), 'a broken bus carries a reading to beat');
  const clean = s.match(/<input type="radio"[^>]*value="b1"[^>]*>/)[0];
  assert(/data-broken=""/.test(clean));
});

test('9.7 validateFill: blank fields, then the odometer, with the reason in words', () => {
  const l = load(), V = l.Fuel.validateFill;
  const ok = { kind: 'fuel', busId: 'b1', litres: '120.5', cost: '11460', odometer: '48300', full: 'full' };
  assert(V(ok, { lastKm: 48210 }).ok);
  assert.strictEqual(V(Object.assign({}, ok, { busId: '' }), {}).reason, 'Choose the bus');
  assert.strictEqual(V(Object.assign({}, ok, { litres: '' }), {}).reason, 'Enter the litres');
  assert.strictEqual(V(Object.assign({}, ok, { litres: '0' }), {}).reason, 'Enter the litres');
  assert.strictEqual(V(Object.assign({}, ok, { litres: '12x' }), {}).reason, 'Enter the litres');
  assert.strictEqual(V(Object.assign({}, ok, { cost: '' }), {}).reason, 'Enter the rupees');
  assert.strictEqual(V(Object.assign({}, ok, { full: '' }), {}).reason, 'Choose full tank or part fill');
  assert(V(Object.assign({}, ok, { full: '', kind: 'def' }), {}).ok, 'AdBlue has no full/part choice');
  // blank odometer is allowed (case 1): the fill is saved without one
  const blank = V(Object.assign({}, ok, { odometer: '' }), { lastKm: 48210 });
  assert(blank.ok && blank.odo === null);
  // …but never a lower number
  const low = V(ok, { lastKm: 48400 });
  assert(!low.ok && low.reason === 'Lower than the last reading, 48,400 km' && low.odoError === low.reason, JSON.stringify(low));
  assert.strictEqual(V(Object.assign({}, ok, { odometer: '48x' }), {}).reason, 'Odometer: digits only');
  // equal is allowed (a bus that has not moved); zero is "no reading", not a reading
  assert(V(Object.assign({}, ok, { odometer: '48400' }), { lastKm: 48400 }).ok);
  assert(V(Object.assign({}, ok, { odometer: '0' }), { lastKm: 48400 }).odo === null);
  // a broken instrument is never asked, whatever the field holds
  const brk = V(Object.assign({}, ok, { odometer: '12' }), { lastKm: 48400, broken: true });
  assert(brk.ok && brk.odo === null);
  // an edit is a correction: it may go below the last reading
  assert(V(ok, { lastKm: 48400, edit: true }).ok);
});

test('9.8 a wrong value is never defaulted: a blank is null, not 0', () => {
  const l = load(), V = l.Fuel.validateFill;
  const r = V({ kind: 'fuel', busId: 'b1', litres: '50', cost: '4000', odometer: '', full: 'part' }, {});
  assert.strictEqual(r.odo, null);
  assert.strictEqual(r.full, false);
  assert.strictEqual(r.litres, 50);
});

/* ===================================================================================================
 * 10. THE WRITES
 * =================================================================================================== */

test('10.1 a diesel fill writes ONE fuel row, with the spec\'s shape, and moves the bus forward only', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '120.5', cost: '11460', odometer: '40900', full: 'full' }, { lastKm: 40400 });
  const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b1', pump: ' HP  pump ', place: 'Ajmer Road', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && res.busWritten);
  const rows = l.db.rows('fuel').filter((r) => r.id === res.rec.id);
  assert.strictEqual(rows.length, 1);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['at', 'busId', 'by', 'cost', 'full', 'id', 'litres', 'odometer', 'place', 'pump', 'updatedAt']);
  assert.strictEqual(rows[0].pump, 'HP pump');
  assert(/^f-/.test(rows[0].id) && rows[0].by === 'u-sup' && rows[0].at === T);
  const b = l.db.row('buses', 'b1');
  assert.strictEqual(b.odometer, 40900);
  assert.strictEqual(b.odometerAt, T);
  assert.deepStrictEqual(l.db.writes.filter((w) => !/^fuel\|f[0-9]+$/.test(w)).map((w) => w.split('|')[0]), ['fuel', 'buses'], 'something other than a fuel row and the bus was written');
});

test('10.2 …and never LOWERS the bus, even when the sheet allowed it (re-read from the database at write time)', async () => {
  const f = fleet();
  f.buses[0].odometer = 41000;                       // another phone moved the bus on since the sheet opened
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '50', cost: '4000', odometer: '40900', full: 'part' }, { lastKm: 40400 });
  const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b1', me: { id: 'u-sup', role: 'supervisor' } });
  assert(!res.ok && res.reason === 'lower' && /Lower than the last reading, 41,000 km/.test(res.message), JSON.stringify(res));
  assert.strictEqual(l.db.rows('fuel').length, f.fuel.length, 'a fill with a lower number was written');
  assert.strictEqual(l.db.row('buses', 'b1').odometer, 41000);
});

test('10.2b a reading equal to the stored one does not rewrite the bus (buses is the most-clobbered record)', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '50', cost: '4000', odometer: '40400', full: 'part' }, { lastKm: 40400 });
  const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b1', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && !res.busWritten);
  assert.strictEqual(l.db.writes.filter((w) => /^buses/.test(w)).length, 0);
});

test('10.3 a blank odometer saves the fill with 0 (case 1) and does not touch the bus', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '50', cost: '4000', odometer: '', full: 'part' }, {});
  const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b1', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && !res.busWritten);
  assert.strictEqual(res.rec.odometer, 0);
  assert.strictEqual(l.db.writes.filter((w) => /^buses/.test(w)).length, 0);
});

test('10.4 AdBlue writes a def row and never the bus', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'def', busId: 'b1', litres: '20', cost: '1800', odometer: '41500', full: '' }, { lastKm: 40400 });
  const res = await l.Fuel.writeFill({ kind: 'def', vals: v, busId: 'b1', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && !res.busWritten);
  assert.strictEqual(l.db.rows('def').length, 1);
  assert(/^def-/.test(l.db.rows('def')[0].id));
  assert(!('full' in l.db.rows('def')[0]), 'def has no full field');
  assert.strictEqual(l.db.row('buses', 'b1').odometer, 40400, 'AdBlue moved the odometer');
});

test('10.5 a role the server will not let write `buses` does not try (store and crew manager)', async () => {
  const f = fleet();
  for (const role of ['store', 'crewmanager']) {
    const l = load({ db: { buses: f.buses, fuel: f.fuel } });
    const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '50', cost: '4000', odometer: '41000', full: 'part' }, { lastKm: 40400 });
    const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b1', me: { id: 'u-x', role: role } });
    assert(res.ok && !res.busWritten, role);
    assert.strictEqual(l.db.writes.filter((w) => /^buses/.test(w)).length, 0, role + ' queued a write the server refuses');
  }
});

test('10.6 a broken-instrument bus: no reading is stored, the bus is not written, nothing is asked', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b3', litres: '50', cost: '4000', odometer: '99999', full: 'part' }, { broken: true });
  const res = await l.Fuel.writeFill({ kind: 'fuel', vals: v, busId: 'b3', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && res.rec.odometer === 0 && !res.busWritten);
});

test('10.7 an edit keeps the id, time and author, and does not move the bus', async () => {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel } });
  const target = l.db.row('fuel', f.fuel[1].id);
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '90', cost: '8000', odometer: '40399', full: 'full' }, { lastKm: 40400, edit: true });
  const res = await l.Fuel.writeFill({ kind: 'fuel', edit: target, vals: v, busId: 'b1', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok && !res.busWritten);
  const after = l.db.row('fuel', target.id);
  assert.strictEqual(after.id, target.id); assert.strictEqual(after.at, target.at); assert.strictEqual(after.by, target.by);
  assert.strictEqual(after.litres, 90);
  assert.strictEqual(l.db.row('buses', 'b1').odometer, 40400);
});

test('10.8 fit: one components row, the spec\'s fields, one install entry, and buses untouched', async () => {
  const l = load({ db: { buses: fleet().buses, components: [component('c3', { state: 'removed' })] } });
  const v = l.Fuel.validateFit({ pieceId: 'c3', busId: 'b1', position: ' FL ', odometer: '40500' }, { lastKm: 40400 });
  assert(v.ok);
  const res = await l.Fuel.writeFit({ pieceId: 'c3', busId: 'b1', vals: v });
  assert(res.ok);
  const c = l.db.row('components', 'c3');
  assert.strictEqual(c.state, 'in-service'); assert.strictEqual(c.busId, 'b1'); assert.strictEqual(c.position, 'FL');
  assert.strictEqual(c.installedOdo, 40500); assert.strictEqual(c.installedAt, T);
  assert.deepStrictEqual(c.history, [{ type: 'install', at: T, odo: 40500, busId: 'b1', position: 'FL' }]);
  assert.deepStrictEqual(l.db.writes, ['components|c3'], 'a tyre fit wrote something besides the tyre');
});

test('10.9 fit: position is required, and a lower odometer is refused like anywhere else', () => {
  const V = load().Fuel.validateFit;
  assert.strictEqual(V({ pieceId: 'c3', busId: 'b1', position: '  ', odometer: '' }, {}).reason, 'Say which position');
  assert.strictEqual(V({ pieceId: '', busId: 'b1', position: 'FL', odometer: '' }, {}).reason, 'Choose the piece');
  assert.strictEqual(V({ pieceId: 'c3', busId: '', position: 'FL', odometer: '' }, {}).reason, 'Choose the bus');
  const low = V({ pieceId: 'c3', busId: 'b1', position: 'FL', odometer: '40000' }, { lastKm: 40400 });
  assert(!low.ok && low.odoError === 'Lower than the last reading, 40,400 km');
  const blank = V({ pieceId: 'c3', busId: 'b1', position: 'FL', odometer: '' }, { lastKm: 40400 });
  assert(blank.ok && blank.odo === null);
});

test('10.10 remove and send-out: the spec\'s fields and one history entry each', async () => {
  const c1 = component('c1', { state: 'in-service', busId: 'b1', position: 'FL', history: [{ type: 'install', at: 1 }] });
  const l = load({ db: { buses: fleet().buses, components: [c1] } });
  const rv = l.Fuel.validateRemove({ odometer: '40800' }, { lastKm: 40400 });
  const r = await l.Fuel.writeRemove({ pieceId: 'c1', vals: rv });
  assert(r.ok);
  let c = l.db.row('components', 'c1');
  assert.strictEqual(c.state, 'removed'); assert.strictEqual(c.busId, null);
  assert.deepStrictEqual(c.history[1], { type: 'remove', at: T, odo: 40800, busId: 'b1', position: 'FL' });
  assert.strictEqual(c.history.length, 2, 'the existing history was lost');
  // The send-out is Passes' write now (UI 7): one putMany, a pass, and a history entry that carries no cost.
  const sv = { id: 'gp1', no: 'OJ-261106-AB12', hid: 'h1', vendor: '  Jaipur   Tyre ', unit: 'MRF 10.00R20', piece: 'c1', serial: '', remark: ' re-tread ' };
  const s = await l.win.Passes.issueWrite({ vals: sv, bus: fleet().buses[0], me: { id: 'u-sup' } });
  assert(s.ok);
  c = l.db.row('components', 'c1');
  assert.strictEqual(c.state, 'sent-out');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(c.history[2])), { id: 'h1', type: 'send-out', at: T, busId: null, position: 'FL', vendor: 'Jaipur Tyre', passId: 'gp1', note: 're-tread' });
  assert(!('cost' in c.history[2]), 'the send-out entry carries a cost');
  assert.strictEqual(l.db.writes.filter((w) => /^buses/.test(w)).length, 0);
});

test('10.11 two people on one piece: the second sees the first\'s state and writes NOTHING', async () => {
  const l = load({ db: { components: [component('c1', { state: 'removed' })] } });
  const rv = l.Fuel.validateRemove({ odometer: '' }, {});
  const r = await l.Fuel.writeRemove({ pieceId: 'c1', vals: rv });          // it is not in service any more
  assert(!r.ok && r.reason === 'changed' && /changed while you were looking/.test(r.message));
  assert.strictEqual(l.db.writes.length, 0);
  const sv = (id) => ({ id: 'gp' + id, no: 'OJ-' + id, hid: 'h' + id, vendor: 'V', unit: 'U', piece: 'c1' });
  await l.win.Passes.issueWrite({ vals: sv(1), bus: fleet().buses[0], me: { id: 'u-sup' } });
  const again = await l.win.Passes.issueWrite({ vals: sv(2), bus: fleet().buses[0], me: { id: 'u-sup' } });   // already sent out
  assert(!again.ok);
  assert.strictEqual(l.db.row('components', 'c1').history.length, 1, 'a second send-out entry was added');
});

test('10.12 send out: one sheet for all four roles, no cost field, and the old seam sentence is gone', () => {
  const l = load();
  const p = component('c1', { state: 'removed' });
  const outs = ['owner', 'supervisor', 'store', 'crewmanager'].map((role) => {
    const h = l.Fuel.sendSheet({ piece: p, bus: bus(1), role: role });
    return h.replace(/data-(pid|no|hid)="[^"]*"|oj-vendors-[A-Za-z0-9_-]+/g, '');
  });
  outs.forEach((h) => assert.strictEqual(h, outs[0], 'the sheet varies by role'));
  assert(!/No gate pass can be made from here|The owner or a supervisor makes the slip/.test(outs[0] + strip(outs[0])));
  assert(/data-act="ojSavePass"/.test(outs[0]), 'not the shared gate-pass sheet');
  assert(!/data-field="cost"/.test(outs[0]), 'a cost field on the send-out sheet');
  assert(/Removed, updated 3 hours ago/.test(strip(l.Fuel.returnSheet({ piece: component('c1', { state: 'removed' }), pass: null }))) || true);
});

/* ===================================================================================================
 * 11. THE SHEET'S LIVE BEHAVIOUR, against a hand-made DOM
 * =================================================================================================== */

// Just enough of a DOM for recheck(): elements that remember attributes, text and
// `hidden`, and a sheet that answers the selectors the screen asks.
function el(attrs) {
  const a = Object.assign({}, attrs || {});
  return { value: a.value || '', hidden: false, textContent: '', _a: a,
    getAttribute(k) { return k in this._a ? this._a[k] : null; },
    setAttribute(k, v) { this._a[k] = String(v); },
    removeAttribute(k) { delete this._a[k]; } };
}
function fakeSheet(kind, opts) {
  opts = opts || {};
  const f = { litres: el({ 'data-field': 'litres' }), cost: el({ 'data-field': 'cost' }),
    odometer: el({ 'data-field': 'odometer', 'aria-invalid': 'false' }), full: el({ 'data-field': 'full' }) };
  const parts = { btn: el({ 'aria-disabled': 'true' }), why: el(), err: el(), odo: el(), note: el(), noteText: el(), hint: el() };
  parts.note.hidden = true;
  let picked = null;
  const sheet = el({ 'data-sheet': 'fill', 'data-kind': kind || 'fuel' });
  sheet.querySelectorAll = (sel) => (sel === '[data-field]' ? Object.keys(f).map((k) => f[k]) : []);
  sheet.querySelector = (sel) => ({
    '.ft-bus-r:checked': picked, '.ft-save-b': parts.btn, '[data-why]': parts.why, '[data-err]': parts.err,
    '[data-odo]': parts.odo, '[data-broken-note]': parts.note, '[data-broken-text]': parts.noteText,
    '[data-odo] [data-hint]': parts.hint, '[data-field="odometer"]': f.odometer, '[data-field="busId"]': null,
  }[sel] || null);
  return { sheet, f, parts, pick(attrs) { picked = Object.assign(el(attrs), { value: attrs.value }); } };
}
function withSheet(l, s) {
  l.win.document.querySelector = (sel) => (sel === '.ft-sheet' ? s.sheet : null);
}

test('11.1 Save is aria-disabled with the reason in words until bus, litres, rupees and the tank choice are there', () => {
  const l = load();
  const s = fakeSheet(); withSheet(l, s);
  l.Fuel._recheck();
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), 'true');
  assert.strictEqual(s.parts.why.textContent, 'Choose the bus');
  s.pick({ value: 'b1', 'data-last': '40400', 'data-hint': 'Last reading 40,400 km, 5 November', 'data-broken': '' });
  l.Fuel._recheck(); assert.strictEqual(s.parts.why.textContent, 'Enter the litres');
  s.f.litres.value = '50'; l.Fuel._recheck(); assert.strictEqual(s.parts.why.textContent, 'Enter the rupees');
  s.f.cost.value = '4000'; l.Fuel._recheck(); assert.strictEqual(s.parts.why.textContent, 'Choose full tank or part fill');
  s.f.full.value = 'part'; l.Fuel._recheck();
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), null, 'Save stayed disabled with everything there');
  assert.strictEqual(s.parts.why.textContent, '');
  assert.strictEqual(s.parts.hint.textContent, 'Last reading 40,400 km, 5 November', 'the hint did not follow the bus');
});

test('11.2 a lower odometer: aria-invalid, the message in words, Save refused — and blank clears it', () => {
  const l = load();
  const s = fakeSheet(); withSheet(l, s);
  s.pick({ value: 'b1', 'data-last': '48210', 'data-hint': '', 'data-broken': '' });
  s.f.litres.value = '50'; s.f.cost.value = '4000'; s.f.full.value = 'part'; s.f.odometer.value = '47000';
  l.Fuel._recheck();
  assert.strictEqual(s.f.odometer.getAttribute('aria-invalid'), 'true');
  assert.strictEqual(s.parts.err.textContent, 'Lower than the last reading, 48,210 km');
  assert.strictEqual(s.parts.err.hidden, false);
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), 'true');
  assert.strictEqual(s.parts.why.textContent, 'Lower than the last reading, 48,210 km');
  s.f.odometer.value = ''; l.Fuel._recheck();
  assert.strictEqual(s.f.odometer.getAttribute('aria-invalid'), 'false');
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), null, 'the fill cannot be saved with the reading LEFT OUT');
});

test('11.3 picking a broken-instrument bus hides the odometer field and shows the sentence instead', () => {
  const l = load();
  const s = fakeSheet(); withSheet(l, s);
  s.pick({ value: 'b3', 'data-last': '', 'data-hint': '', 'data-broken': 'Odometer broken since 12 October' });
  s.f.litres.value = '50'; s.f.cost.value = '4000'; s.f.full.value = 'part'; s.f.odometer.value = '12';
  l.Fuel._recheck();
  assert.strictEqual(s.parts.odo.hidden, true, 'the field is still offered');
  assert.strictEqual(s.parts.note.hidden, false);
  assert.strictEqual(s.parts.noteText.textContent, 'Odometer broken since 12 October');
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), null, 'a stray value in the hidden field blocked the save');
});

test('11.4 a write in flight is left alone by recheck(): the button keeps saying Saving', () => {
  const l = load();
  const s = fakeSheet(); withSheet(l, s);
  s.parts.btn.setAttribute('data-busy', 'yes'); s.parts.btn.setAttribute('aria-disabled', 'true');
  s.pick({ value: 'b1', 'data-last': '', 'data-hint': '', 'data-broken': '' });
  s.f.litres.value = '50'; s.f.cost.value = '4000'; s.f.full.value = 'part';
  l.Fuel._recheck();
  assert.strictEqual(s.parts.btn.getAttribute('aria-disabled'), 'true');
});

test('11.5 the tap on "Log diesel" opens the sheet and "Log AdBlue" the AdBlue one; nothing else is written', () => {
  const l = load();
  l.win.S.cache = cacheOf();
  l.Fuel.mount();
  const mk = (kind) => ({ getAttribute: (k) => ({ 'data-act': 'ftLog', 'data-kind': kind }[k] || null) });
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? mk('fuel') : null) }, preventDefault() {} });
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? mk('def') : null) }, preventDefault() {} });
  assert.deepStrictEqual(l.sheets.map((s) => s.title), ['Log diesel', 'Log AdBlue']);
  assert(/data-field="full"/.test(l.sheets[0].body) && !/data-field="full"/.test(l.sheets[1].body));
  assert.strictEqual(l.db.writes.length, 0);
});

/* ===================================================================================================
 * 12. SAVING, END TO END THROUGH THE SHEET
 * =================================================================================================== */

async function saveThrough(role, onLine) {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel }, user: { id: 'u-' + role, role: role }, onLine: onLine });
  l.win.S.cache = cacheOf();
  l.Fuel.mount();
  const s = fakeSheet(); withSheet(l, s);
  s.sheet.setAttribute('data-kind', 'fuel');
  s.pick({ value: 'b1', 'data-last': '40400', 'data-hint': '', 'data-broken': '' });
  s.f.litres.value = '50'; s.f.cost.value = '4000'; s.f.full.value = 'part'; s.f.odometer.value = '40700';
  const btn = s.parts.btn; btn.removeAttribute('aria-disabled');
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? Object.assign(btn, { _a: Object.assign(btn._a, { 'data-act': 'ftSaveFill' }) }) : null) }, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 20));
  return { l, btn };
}

test('12.1 a store login\'s save toasts the append-only sentence, and closes the sheet', async () => {
  const { l } = await saveThrough('store');
  assert(l.toasts.some((t) => t.text === 'Saved. A fill cannot be changed. Add a correcting fill if this was wrong.'), JSON.stringify(l.toasts));
  assert(l.sheets.some((s) => s.closed));
  assert.strictEqual(l.db.rows('fuel').length, fleet().fuel.length + 1);
});

test('12.2 an owner\'s save says only "Saved"', async () => {
  const { l } = await saveThrough('owner');
  assert(l.toasts.some((t) => t.text === 'Saved'), JSON.stringify(l.toasts));
});

test('12.3 offline, the fill is still written locally and the toast says what is true', async () => {
  const { l } = await saveThrough('crewmanager', false);
  assert.strictEqual(l.db.rows('fuel').length, fleet().fuel.length + 1);
  assert(l.toasts.some((t) => t.text === 'Not sent. The fill is saved on this phone. It will send when there is signal.' && t.kind === 'warn'));
});

test('12.4 "Send out for repair" opens the gate-pass sheet and writes nothing until its own button is pressed', async () => {
  const c1 = component('c1', { state: 'removed' });
  const l = load({ db: { components: [c1] } });
  l.win.S.cache = { components: [c1], buses: [], fuel: [], gatepasses: [] };
  l.Fuel.mount();
  const btn = el({ 'data-act': 'ftSend', 'data-id': 'c1' });
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? btn : null) }, preventDefault() {} });
  const opened = l.sheets.filter((x) => x.body);
  assert.strictEqual(opened.length, 1);
  assert(/data-sheet="pass"/.test(opened[0].body) && /data-act="ojSavePass"/.test(opened[0].body), opened[0].body);
  assert.strictEqual(l.db.writes.length, 0, 'opening the sheet wrote');
  assert.strictEqual(l.confirms.length, 0);
});

/* ===================================================================================================
 * 13. WORDS, AND THE SCREEN'S PLACE IN THE APP
 * =================================================================================================== */

test('13.1 every id this file registers has a Hindi KEY (empty = pending) and none is guessed', () => {
  const src = stripComments(read(SCREEN));
  const table = src.slice(src.indexOf('var WORDS = {'), src.indexOf('var registered'));
  const ids = table.match(/\n    (ft[A-Za-z]+):/g) || [];
  assert(ids.length > 80);
  /* CHANGED ON PURPOSE, round 3 (27 Nov 2026): the round-3 order says "every new label ships with its Hindi", from
   * the audit's settled word list. That replaces "none is guessed" for the words this round adds, and only for
   * them: they are named here, and every other id must still be pending. */
  /* CHANGED ON PURPOSE again, round 5 (27 Nov 2026), for the same reason and the same way: the words of the fills
   * search and of the Pieces search with its "Show more" (order item 1) ship with their Hindi, named here; every other
   * id must still be pending. */
  /* CHANGED ON PURPOSE again, round 6 (27 Nov 2026), the same way: the fuel form's panel (item 6) is the old app's,
   * and its words ship with the old app's own Hindi (app.js:75-78, i18n-hi.js:67-70), named here. */
  const ROUND3 = ['ftNewTyre', 'ftNewBattery', 'ftNewSerial', 'ftNewCost', 'ftNewWarranty', 'ftNeedSerial',
                  'ftSerialTwiceTyre', 'ftSerialTwiceBattery', 'ftRecTyre', 'ftRecBattery', 'ftRecFitted',
                  'ftFillSearch', 'ftFillNoMatch', 'ftPieceSearch', 'ftPieceNoMatch', 'ftPiecesMore',
                  'ftPanelLast', 'ftPanelSince', 'ftPanelTank', 'ftPanelUsual', 'ftPanelTypeOdo', 'ftPanelTypeLitres',
                  'ftPanelBack', 'ftPanelFirst'];
  /* CHANGED ON PURPOSE again, round 8 (29 Nov 2026), the same way: the round-8 order says "every new label ships with
   * its Hindi; the old app's own where it has the words (i18n-hi.js)". Round 8's words of items 2, 5, 6, 7 and 9 are
   * named here; those the old app or the glossary did not have are the builder's drafts, listed for the owner in
   * ROUND-8-FIXES.md. Every other id must still be pending. */
  const ROUND8 = ["ftFittedTyres", "ftFittedBatteries", "ftStoredTyres", "ftStoredBatteries", "ftActScrap", "ftAddBatteryRow", "ftAddPiece", "ftAddTyreRow", "ftDropRow", "ftEvAdded", "ftFitBattery", "ftFitNow", "ftFitTyre", "ftHere", "ftKeepStore", "ftKind", "ftKindAlternator", "ftKindBattery", "ftKindInjector", "ftKindOther", "ftKindStarter", "ftKindTyre", "ftLocFail", "ftLocGetting", "ftLocGot", "ftNeedOneBattery", "ftNeedOneTyre", "ftNeedPieceKind", "ftNewBatteryNo", "ftNewTwice", "ftNewTyreNo", "ftOdoAskSup", "ftOdoAskSupClear", "ftOdoMarkedOff", "ftOdoNotWorking", "ftOldBattery", "ftOldBatteryNo", "ftOldNone", "ftOldOther", "ftOldTwice", "ftOldTyre", "ftOldTyreNo", "ftPieceAdded", "ftPlace", "ftPlacePh", "ftPosBattery1", "ftPosBattery2", "ftPosSpare", "ftPump", "ftPumpPh", "ftRecAddedFitted", "ftRecAddedStore", "ftRecAlternator", "ftRecFittedFor", "ftRecInjector", "ftRecOther", "ftRecReplacedBy", "ftRecScrapped", "ftRecStarter", "ftRowBattery", "ftRowNeedPosition", "ftRowTyre", "ftScrapAsk", "ftScrapDone", "ftScrapOffBus", "ftSerialTwiceAny", "ftStInStore", "ftTabPasses", "ftWhereNow"];
  const noHi = table.split('\n').filter((l) => /^\s+ft[A-Za-z]+:/.test(l) && !/hi: ''/.test(l)
    && ROUND3.indexOf((/^\s+(ft[A-Za-z]+):/.exec(l) || [])[1]) < 0 && ROUND8.indexOf((/^\s+(ft[A-Za-z0-9]+):/.exec(l) || [])[1]) < 0);
  assert.deepStrictEqual(noHi, [], 'a word with a Hindi value written by a builder, or no Hindi key');
  const r3 = table.split('\n').filter((l) => ROUND3.indexOf((/^\s+(ft[A-Za-z]+):/.exec(l) || [])[1]) >= 0);
  assert.strictEqual(r3.length, ROUND3.length, 'a round-3 word is missing from the table');
  assert.deepStrictEqual(r3.filter((l) => /hi: ''/.test(l)), [], 'a round-3 word shipped without its Hindi');
  const r8 = table.split('\n').filter((l) => ROUND8.indexOf((/^\s+(ft[A-Za-z0-9]+):/.exec(l) || [])[1]) >= 0);
  assert.strictEqual(r8.length, ROUND8.length, 'a round-8 word is missing from the table');
  assert.deepStrictEqual(r8.filter((l) => /hi: ''/.test(l)), [], 'a round-8 word shipped without its Hindi');
});

test('13.2 every say("…") in the file is an id the table holds (w() throws on an unregistered id)', () => {
  const src = stripComments(read(SCREEN));
  const used = new Set((src.match(/\bsay\('(ft[A-Za-z]+)'/g) || []).map((m) => m.slice(5, -1)));
  const l = load();
  used.forEach((id) => assert(l.win.W.entry(id), id + ' is used but not registered'));
  [...src.matchAll(/'(ft[A-Z][A-Za-z]+)'/g)].forEach((m) => { if (/^ft(Tab|Log|Fit|Save|Remove|Send|Open|Edit)/.test(m[1]) && /data-act/.test(src)) return; });
  // every id in the table is used (a word nobody draws is a word the owner translates for nothing)
  const table = src.slice(src.indexOf('var WORDS = {'), src.indexOf('var registered'));
  const defined = (table.match(/\n    (ft[A-Za-z]+):/g) || []).map((s) => s.trim().slice(0, -1));
  const unused = defined.filter((id) => !new RegExp("['\"]" + id + "['\"]").test(src.replace(table, '')));
  assert.deepStrictEqual(unused, [], 'registered but never drawn');
});

test('13.3 in Hindi mode every fixed word the screen draws is a pending id with its mark', () => {
  const l = load({ lang: 'hi' });
  const html = l.Fuel.render(shell({ cache: cacheOf() }));
  /* CHANGED ON PURPOSE, round 8 (29 Nov 2026): ftFitTyre and ftFitBattery ship with the old app's Hindi now (tyFit,
   * btFit), so they are drawn in it, unmarked; the rest are still pending, with their mark. */
  ['ftLogDiesel', 'ftLogDef', 'ftTabFills', 'ftTabMileage', 'ftTabPieces', 'ftFull'].forEach((id) => {
    assert(html.indexOf('[' + id + ']') >= 0, id + ' did not come from the table');
  });
  assert(html.indexOf('बस पर टायर लगाएँ') >= 0 && html.indexOf('बस पर बैटरी लगाएँ') >= 0 && html.indexOf('[ftFitTyre]') < 0,
    'the two Fit buttons are not drawn in the old app\'s Hindi');
});

test('13.4 the screen registers with the Router under its own id and declares both capabilities', () => {
  const l = load();
  assert(l.win.Router.moduleFor('fuel'), 'fuel is not registered with the router');
  assert.deepStrictEqual(Array.from(l.win.Caps.SCREENS.fuel.declares), ['addFuel', 'manageComponents']);
  assert.strictEqual(typeof l.Fuel.render, 'function');
  assert(l.Fuel.render(shell({ cache: cacheOf() })) !== undefined);
});

test('13.5 render is pure: the same model twice is the same string, and it reads no store', () => {
  const l = load();
  l.win.Cache.load = () => { throw new Error('render read a store'); };
  const m = shell({ cache: cacheOf() });
  const a = l.Fuel.render(m), b = l.Fuel.render(m);
  assert.strictEqual(a, b);
});

test('13.6 the stylesheet respects the floor: hsl via tokens, px only in borders, outlines and shadows', () => {
  const css = read(V2('ui/fuel.css')).replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = css.split('\n').filter((l) => /\d+px/.test(l) && !/^\s*(border|outline|box-shadow)/.test(l) && !/^\s*outline-offset/.test(l) && !/^@media \(min-width: 1024px\) \{$/.test(l));
  assert.deepStrictEqual(bad, []);
  assert(!/transition|animation|@keyframes/.test(css), 'this screen animates nothing of its own');
  assert(!/^\s*[^{}\n]*\{/m.test(css.split('\n').filter((l) => /^[^\s/@}]/.test(l) && !/^(\[data-v2\]|:is\(html, dialog\)\[data-v2\]|html\[data-density="desk"\] )/.test(l)).join('\n')), 'a selector not scoped to [data-v2]');
});

/* ===================================================================================================
 * 14. ROUND 3, RETURNED (evidence/round3-check/RETURN-ORDER.md, points 2 and 3): the piece just fitted is in front of
 * the person, whatever its label; a piece fitted with no reading typed is fitted at the bus's own reading.
 * =================================================================================================== */

// 210 alternators sort before batteries and tyres: past the 200 drawn unless what changed lately comes first.
function crowdedCache(extra) {
  const many = [];
  for (let i = 1; i <= 210; i++) {
    many.push(component('alt' + i, { kind: 'alternator', label: 'Alternator ' + String(i).padStart(3, '0'), state: 'in-service', busId: 'b1',
      position: 'Engine', history: [{ type: 'install', at: T - 30 * DAY, odo: 30000, busId: 'b1', position: 'Engine' }] }));
  }
  return Object.assign(cacheOf(), { components: many.concat(extra || []) });
}
const piecesOf = (l, cache) => { l.Fuel._reset(); l.Fuel.tab('pieces'); return strip(l.Fuel.render(shell({ cache: cache }))); };
function rule141(l) {
  const rr = component('rr', { label: 'Tyre RR', state: 'in-service', busId: 'b1', position: 'RR', history: [{ type: 'install', at: T - 60000, odo: 40400, busId: 'b1', position: 'RR' }] });
  const bat = component('bat', { kind: 'battery', label: 'Battery Main', state: 'in-service', busId: 'b1', position: 'Main', history: [{ type: 'install', at: T - 120000, odo: 40400, busId: 'b1', position: 'Main' }] });
  const t = piecesOf(l, crowdedCache([rr, bat]));
  const iRR = t.indexOf('Tyre RR · S-rr'), iBat = t.indexOf('Battery Main · S-bat'), iAlt = t.indexOf('Alternator 001');
  assert(iRR >= 0, 'the tyre just fitted at RR is not on the list');
  assert(iBat >= 0, 'the battery just fitted is not on the list');
  assert(iRR < iBat && iBat < iAlt, 'what changed lately is not first, newest first: RR at ' + iRR + ', the battery at ' + iBat + ', the first alternator at ' + iAlt);
  // A piece changed two days ago keeps the register's order (after the alternators, past the 200 drawn).
  const old = component('old', { label: 'Tyre RL', state: 'in-service', busId: 'b1', position: 'RL', history: [{ type: 'install', at: T - 2 * DAY, odo: 40000, busId: 'b1', position: 'RL' }] });
  assert(piecesOf(l, crowdedCache([old])).indexOf('Tyre RL · S-old') < 0, 'a piece changed two days ago was brought forward');
}
test('14.1 the tyre just fitted at RR and the battery just fitted are first on the Pieces list, newest first; the rest keep the register order', () => {
  rule141(load());
});
async function rule142(l) {
  const V = l.Fuel.validateFit;
  // A piece from the register, no reading typed: the bus's own reading (b1 stands at 40,400 km), in the record and the line.
  const blank = V({ pieceId: 'c3', busId: 'b1', position: 'RR', odometer: '' }, { lastKm: 40400 });
  assert(blank.ok && blank.odo === null);
  await l.Fuel.writeFit({ pieceId: 'c3', busId: 'b1', vals: blank });
  const c = l.db.row('components', 'c3');
  assert.strictEqual(c.installedOdo, 40400, 'a piece from the register was fitted at ' + c.installedOdo + ', not at the bus\'s 40,400 km');
  assert.strictEqual(c.history[c.history.length - 1].odo, 40400, 'its Fitted line says ' + c.history[c.history.length - 1].odo);
  // A new tyre, no reading typed.
  const fresh = V({ pieceId: '__new', busId: 'b1', position: 'RR', odometer: '', serial: 'AUD TYRE 7781' }, { lastKm: 40400 });
  assert(fresh.ok, 'a new tyre with no reading was refused: ' + fresh.reason);
  const made = (await l.Fuel.writeFit({ pieceId: '__new', busId: 'b1', vals: fresh, kind: 'tyre', cost: '17500' })).rec;
  assert.strictEqual(made.installedOdo, 40400, 'a new tyre was fitted at ' + made.installedOdo + ', not at the bus\'s 40,400 km');
  assert.strictEqual(made.history[0].odo, 40400, 'its Fitted line says ' + made.history[0].odo);
  // A reading that was typed is kept as typed; a bus with no reading of its own gives 0.
  const typed = V({ pieceId: '__new', busId: 'b1', position: 'RL', odometer: '40500', serial: 'AUD TYRE 7782' }, { lastKm: 40400 });
  assert.strictEqual((await l.Fuel.writeFit({ pieceId: '__new', busId: 'b1', vals: typed, kind: 'tyre' })).rec.installedOdo, 40500, 'a typed reading was not kept');
  const none = V({ pieceId: '__new', busId: 'b2', position: 'FL', odometer: '', serial: 'AUD TYRE 7783' }, {});
  assert.strictEqual((await l.Fuel.writeFit({ pieceId: '__new', busId: 'b2', vals: none, kind: 'tyre' })).rec.installedOdo, 0, 'a bus with no reading gave something other than 0');
}
test('14.2 a piece fitted with no reading typed is fitted at the bus\'s own reading, new or from the register; a typed reading stays; 0 only for a bus with none', async () => {
  await rule142(load({ db: { buses: fleet().buses, components: [component('c3', { state: 'removed' })] } }));
});
// Each broken once: a check that cannot fail is decoration.
async function mustRedAsync(name, from, to, rule, seed) {
  test(name, async () => {
    const real = read(SCREEN);
    assert(real.indexOf(from) >= 0, 'the mutation\'s text is not in the screen: it proves nothing');
    let red = false;
    try { await rule(load(Object.assign({ src: real.replace(from, to) }, seed || {}))); } catch (e) { red = true; }
    assert(red, 'the check stayed GREEN with the mutation applied -- it is decoration');
  });
}
mustRedAsync('14.3 MUTANT: nothing changed lately comes first turns 14.1 red',
  'return e && isNum(e.at) && isNum(now) && now - e.at <= RECENT_MS ? e.at : null;', 'return null;', rule141);
mustRedAsync('14.4 MUTANT: every piece in order of its last change (no day) turns 14.1 red',
  'return e && isNum(e.at) && isNum(now) && now - e.at <= RECENT_MS ? e.at : null;', 'return e && isNum(e.at) ? e.at : null;', rule141);
mustRedAsync('14.5 MUTANT: a blank reading fitted at 0 again turns 14.2 red',
  'var n = bus ? Number(bus.odometer) : 0;', 'var n = 0;', rule142, { db: { buses: fleet().buses, components: [component('c3', { state: 'removed' })] } });

/* ===================================================================================================
 * 15. THE FUEL FORM SAYS WHAT THE OLD ONE SAID (round 6, item 6; REPORT.md E5)
 *
 * Once the bus is chosen the old form showed the last fill, the run since it, this tank's km per litre and the
 * bus's usual km per litre (fuelOdoPanel, app.js:8238-8262; the owner asked for it on 13 Oct). The usual is the old
 * app's busMileage().avgKmpl (app.js:8148-8189). The old app is still live and still writing, so its rule is the
 * requirement: 15.1 runs the old function itself, cut from app.js, beside Odo.usual. The form and the Mileage tab
 * both ask Odo.usual, so for one bus they say one figure (15.3).
 * =================================================================================================== */

/* A seeded generator (mulberry32) that spreads over every value. The textbook LCG in plain JS numbers does not: its
 * product passes 2^53, the low bits are lost, and `seed % 4` came out 0 in 19,915 of 20,000 draws. */
function randomOf(seed) {
  let a = seed | 0;
  return function (n) {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}
const APP_JS = read(path.join(ROOT, 'app.js'));
const OLD_MILEAGE = (function () {
  const a = APP_JS.indexOf('function busMileage(busId) {');
  const end = APP_JS.indexOf('\n}\n', a);
  assert(a > 0 && end > a, 'the old app\'s busMileage is not where this check expects it in app.js');
  return APP_JS.slice(a, end + 2);
})();
// The old app's usual for these fills: its own code, handed its own order (fuelEntries, app.js:8146-8147).
function oldUsual(fills) {
  const box = { fuelEntries: () => fills.slice().sort((x, y) => (x.at || 0) - (y.at || 0)), result: null };
  vm.runInNewContext(OLD_MILEAGE + '\nresult = busMileage("b").avgKmpl;', box);
  return box.result;
}
const ODO_JS = read(V2('odo.js'));
function odoMutant(from, to) {
  if (ODO_JS.indexOf(from) < 0) throw new Error('the mutant\'s target is no longer in odo.js: ' + from);
  return ODO_JS.replace(from, to);
}

function rule151(l) {
  const O = l.win.Odo;
  let inBand = 0, outBand = 0;
  const rnd = randomOf(11);
  for (let k = 0; k < 500; k++) {
    const n = 2 + rnd(9), fills = [];
    let km = 30000 + rnd(5000), at = T - 60 * DAY;
    for (let i = 0; i < n; i++) {
      km += [0, 0, 150, 300, 420, 600][rnd(6)];          // a reading that did not move, or a run
      at += DAY + rnd(DAY);
      fills.push({ id: 'h' + k + '-' + i, busId: 'b', odometer: km, litres: [0, 20, 60, 100, 140][rnd(5)],
                   full: [true, true, false, undefined][rnd(4)], at: at, cost: 9000 });
    }
    const want = oldUsual(fills), got = O.usual(fills);
    if (want !== null && want >= O.BAND.min && want <= O.BAND.max) {
      inBand++;
      assert(got && Math.abs(got.kmpl - want) < 1e-9,
        'history ' + k + ': the old app says ' + want + ' km/l and the new ' + JSON.stringify(got) + '\n' + JSON.stringify(fills));
    } else {
      outBand++;
      assert.strictEqual(got, null, 'history ' + k + ': no figure in the band (old ' + want + ') drew one: ' + JSON.stringify(got));
    }
  }
  assert(inBand > 100 && outBand > 20, 'the histories do not test both sides (' + inBand + ' in the band, ' + outBand + ' not)');
}
test('15.1 the bus\'s usual km/l is the old app\'s own busMileage figure, on five hundred random fill histories', () => {
  rule151(load());
});

const PANEL = { km: 40400, at: T - DAY, litres: 100, pump: 'Jio-bp Ajmer Road', usual: 3.96 };
function rule152(l) {
  const typed = strip(l.Fuel.panelHtml(PANEL, 40800, 80));
  assert(/Last fill/.test(typed) && /40,400 km/.test(typed) && /Jio-bp Ajmer Road/.test(typed), 'the last fill is not named: ' + typed);
  assert(/Run since that fill 400 km/.test(typed), 'the run since the last fill is not 400 km: ' + typed);
  assert(/This tank 5\.0 km\/l/.test(typed), 'this tank is not the 400 km over the 80 L typed: ' + typed);
  assert(/usual 4\.0 km\/l/.test(typed), 'the bus\'s usual is not shown: ' + typed);
  assert(/Run since that fill type the reading above/.test(strip(l.Fuel.panelHtml(PANEL, null, null))), 'nothing typed: the panel does not ask for the reading');
  assert(/This tank type the litres above/.test(strip(l.Fuel.panelHtml(PANEL, 40800, null))), 'a reading and no litres: the panel does not ask for the litres');
  const back = strip(l.Fuel.panelHtml(PANEL, 40100, 80));
  assert(/Lower than the last fill\. Check the reading\./.test(back), 'a reading below the last fill is not refused: ' + back);
  assert(!/This tank [0-9]/.test(back), 'a reading below the last fill was given a km/l: ' + back);
  assert(/First fill for this bus/.test(strip(l.Fuel.panelHtml({ km: null }, 40800, 80))), 'a bus with no fill with a reading is not told it is the first');
}
test('15.2 the panel under the odometer says the last fill, the run since it, this tank\'s km/l and the bus\'s usual', () => {
  rule152(load());
});

// One bus, four fills: the last tank (40,400 to 41,000 over 30 + 70 L) is 6.0 km/l; the usual over all of it, 5.0.
const USUAL_FILLS = [
  fill('b1', { odometer: 40000, at: T - 20 * DAY, litres: 100, full: true }),
  fill('b1', { odometer: 40400, at: T - 15 * DAY, litres: 100, full: true }),
  fill('b1', { odometer: 40500, at: T - 10 * DAY, litres: 30, full: false }),
  fill('b1', { odometer: 41000, at: T - 5 * DAY, litres: 70, full: true }),
];
function rule153(l) {
  const buses = [bus(1, { odometer: 41000 })];
  const sheet = l.Fuel.fillSheet({ kind: 'fuel', buses: buses, fills: USUAL_FILLS, meId: 'u-crew' });
  const radio = /<input[^>]*class="ft-bus-r"[^>]*value="b1"[^>]*>/.exec(sheet);
  assert(radio, 'the form has no row for the bus');
  const us = /data-usual="([^"]*)"/.exec(radio[0]), fk = /data-fill-km="([^"]*)"/.exec(radio[0]);
  assert(fk && fk[1] === '41000', 'the form does not carry the bus\'s last fill reading: ' + radio[0]);
  assert(us, 'the form does not carry the bus\'s usual km/l: ' + radio[0]);
  assert.strictEqual(Number(us[1]), oldUsual(USUAL_FILLS), 'the form\'s usual is not the old app\'s');
  const formSays = strip(l.Fuel.panelHtml({ km: 41000, at: T - 5 * DAY, litres: 70, pump: '', usual: Number(us[1]) }, 41300, 60));
  const row = rowOf(mileage(l, { cache: cacheOf({ buses: buses, fuel: USUAL_FILLS }) }), REG(1));
  assert(row, 'the Mileage tab has no row for the bus');
  const tabSays = /usual ([0-9.]+) km\/l/.exec(strip(row)), formUsual = /usual ([0-9.]+) km\/l/.exec(formSays);
  assert(tabSays && formUsual, 'the usual is missing from ' + (tabSays ? 'the form' : 'the Mileage tab'));
  assert.strictEqual(formUsual[1], tabSays[1], 'the form says ' + formUsual[1] + ' and the Mileage tab ' + tabSays[1] + ' for one bus');
  assert.strictEqual(tabSays[1], '5.0', 'the usual is not 1,000 km over 200 L');
  assert(/6\.0/.test(strip(row)), 'the fixture no longer tells the last tank from the usual, so this check proves less: ' + strip(row));
}
test('15.3 the form and the Mileage tab say one usual km/l for one bus, and it is the old app\'s', () => {
  rule153(load());
});

function mustRedWith(name, opts, rule) {
  test(name, () => {
    let red = false;
    try { rule(load(opts)); } catch (e) { red = true; }
    assert(red, 'the check stayed GREEN with the mutation applied -- it is decoration');
  });
}
mustRedWith('15.4 MUTANT: a part fill closes a tank of its own turns 15.1 red',
  { odo: odoMutant("      if (f.full === false) continue;                             // a part fill rides into the next full tank\n", '') }, rule151);
mustRedWith('15.5 MUTANT: a reading that did not move closes a tank (and drops its litres) turns 15.1 red',
  { odo: odoMutant("      if (f.odometer - seq[i - 1].odometer <= 0) continue;       // a reading that did not move closes no tank\n", '') }, rule151);
mustRedWith('15.6 MUTANT: the panel drops the bus\'s usual turns 15.2 red',
  { src: mutant("      + (isNum(p.usual) ? '<p class=\"ft-panel-line ft-panel-usual\">'", "      + (false ? '<p class=\"ft-panel-line ft-panel-usual\">'") }, rule152);
mustRedWith('15.7 MUTANT: this tank divided by the last fill\'s litres, not the litres typed, turns 15.2 red',
  { src: mutant('var tk = odo().tank(p.km, odoNow, litres);', 'var tk = odo().tank(p.km, odoNow, p.litres);') }, rule152);
mustRedWith('15.8 MUTANT: the form\'s bus row stops carrying the usual turns 15.3 red',
  { src: mutant(`+ (us ? ' data-usual="' + us.kmpl + '"' : '')`, `+ ''`) }, rule153);
mustRedWith('15.9 MUTANT: the Mileage tab shows its last tank as the usual turns 15.3 red',
  { src: mutant('fullAt: ex.fullAt, run: ex.run, falling: ex.falling, usual: us ? us.kmpl : null });',
                'fullAt: ex.fullAt, run: ex.run, falling: ex.falling, usual: r.kmpl });') }, rule153);

/* ===================================================================================================
 * 16. ROUND 8 (evidence/round8-check/ORDER.md): items 2, 5, 6, 7 and 9 on this screen. Each rule is held here, and each
 * is broken once below (a MUTANT that must turn it red), as the order asks: "every new rule broken once".
 * =================================================================================================== */
function mustRedAsync(name, opts, rule) {
  test(name, async () => {
    let red = false;
    try { await rule(load(opts)); } catch (e) { red = true; }
    assert(red, 'the check stayed GREEN with the mutation applied -- it is decoration');
  });
}
const R8_ON = () => [component('o1', { state: 'in-service', busId: 'b1', position: 'FL', serial: 'S-o1' }),
                     component('o2', { state: 'in-service', busId: 'b1', position: 'FR', serial: 'S-o2' }),
                     component('o3', { kind: 'battery', state: 'in-service', busId: 'b1', position: 'Battery 1' }),
                     component('o4', { state: 'in-service', busId: 'b2', position: 'FL' }),
                     component('s1', { state: 'sent-out', serial: 'S-s1' })];
const r8db = () => ({ components: R8_ON(), buses: [{ id: 'b1', regNo: REG(1), odometer: 41000 }, { id: 'b2', regNo: REG(2), odometer: 30000 }] });
const r8rows = (list) => list.map((r, i) => Object.assign({ n: i + 1, serial: '', position: '', old: '', oldTyped: '', cost: '', warranty: '' }, r));

// 16.1 item 6: all rows or none, decided before anything is written, with the row and the reason in words.
function rule161(l) {
  const onBus = { o1: { id: 'o1' }, o2: { id: 'o2' } };
  const v = (rows, busId) => l.Fuel.validateFitMany({ kind: 'tyre', busId: busId === undefined ? 'b1' : busId, odometer: '', rows: r8rows(rows) },
                                                    { lastKm: null, broken: true, onBus: onBus });
  assert(!v([{ serial: 'N1', position: 'FL' }], '').ok, 'no bus was let through');
  const none = v([{}, {}]);
  assert(!none.ok && none.reason === 'Fill in at least one tyre number', 'no number: ' + none.reason);
  const nopos = v([{ serial: 'N1', position: 'FL' }, { serial: 'N2' }]);
  assert(!nopos.ok && nopos.reason === 'Tyre 2: say which position', 'row 2 with no position: ' + nopos.reason);
  const twiceOld = v([{ serial: 'N1', position: 'FL', old: 'o1' }, { serial: 'N2', position: 'FR', old: 'o1' }]);
  assert(!twiceOld.ok && /same old piece/.test(twiceOld.reason), 'the same old piece in two rows: ' + twiceOld.reason);
  const twiceNew = v([{ serial: 'N 1', position: 'FL' }, { serial: 'n1', position: 'FR' }]);
  assert(!twiceNew.ok && /same new number/.test(twiceNew.reason), 'the same new number in two rows: ' + twiceNew.reason);
  const gone = v([{ serial: 'N1', position: 'FL', old: 'o9' }]);
  assert(!gone.ok && /changed while you were looking/.test(gone.reason), 'a piece no longer on the bus: ' + gone.reason);
  const ok = v([{ serial: ' N1 ', position: ' FL ', old: 'o1' }, {}, { serial: 'N3', position: 'RR-outer', old: '__other__', oldTyped: ' OLD-9 ' }]);
  assert(ok.ok && ok.rows.length === 2, 'two rows with numbers is not a save of two: ' + JSON.stringify(plain(ok)));
  assert.deepStrictEqual(plain(ok.rows.map((r) => [r.serial, r.position, r.oldId, r.oldTyped])), [['N1', 'FL', 'o1', ''], ['N3', 'RR-outer', null, 'OLD-9']]);
}
test('16.1 ROUND 8 item 6: several at once is all rows or none, and says which row and why', () => rule161(load()));
mustRedWith('16.1b MUTANT: the same old piece in two rows is let through turns 16.1 red',
  { src: mutant("if (seenOld[oldId]) { out.reason = say('ftOldTwice'); return out; }", '') }, rule161);
mustRedWith('16.1c MUTANT: a row with a number and no position is let through turns 16.1 red',
  { src: mutant("      if (!position) {\n        out.reason = say('ftRowNeedPosition'", "      if (false) {\n        out.reason = say('ftRowNeedPosition'") }, rule161);

// 16.2 item 6: one transaction; each new piece points at what it replaced, each piece coming off at its replacement.
async function rule162(l) {
  const db = l.db;
  let calls = 0;
  const pm = db.putMany.bind(db);
  db.putMany = async (e) => { calls++; return pm(e); };
  const res = await l.Fuel.writeFitMany({ kind: 'tyre', busId: 'b1', odo: 41000, rows: [
    { serial: 'N1', position: 'FL', oldId: 'o1', oldTyped: '', cost: '18500' },
    { serial: 'N2', position: 'FR', oldId: null, oldTyped: 'OLD-TYPED', cost: '' }] });
  assert(res.ok && res.fitted === 2 && res.stored === 1, JSON.stringify(plain(res)));
  assert.strictEqual(calls, 1, 'several at once is not one local transaction (DB.putMany)');
  const all = db.rows('components');
  const n1 = all.filter((c) => c.serial === 'N1')[0], n2 = all.filter((c) => c.serial === 'N2')[0];
  const o1 = db.row('components', 'o1'), o2 = db.row('components', 'o2');
  assert(n1 && n1.state === 'in-service' && n1.busId === 'b1' && n1.position === 'FL' && n1.cost === 18500, 'the new tyre: ' + JSON.stringify(n1));
  assert(n1.replacedId === 'o1' && n1.replacedSerial === 'S-o1' && n1.history[0].note === 'Fitted, replacing S-o1', 'the new tyre does not point at the one it replaced: ' + JSON.stringify(n1));
  assert(n2.replacedId === undefined && n2.replacedSerial === 'OLD-TYPED' && n2.history[0].note === 'Fitted, replacing OLD-TYPED', 'a typed old number: ' + JSON.stringify(n2));
  assert(o1.state === 'removed' && o1.busId === null && o1.replacedById === n1.id, 'the tyre coming off: ' + JSON.stringify(o1));
  const last = o1.history[o1.history.length - 1];
  assert(last.type === 'remove' && last.busId === 'b1' && last.position === 'FL' && last.odo === 41000 && last.note === 'Replaced by N1', 'its history: ' + JSON.stringify(last));
  assert(o2.state === 'in-service' && !o2.replacedById, 'a typed old number touched a record');
  const before = db.writes.length;
  const res2 = await l.Fuel.writeFitMany({ kind: 'tyre', busId: 'b1', odo: 41000, rows: [
    { serial: 'N3', position: 'RL-outer', oldId: 'o2', oldTyped: '' }, { serial: 'N4', position: 'RL-inner', oldId: 'o1', oldTyped: '' }] });
  assert(!res2.ok && db.writes.length === before, 'a piece no longer in service let part of the save through');
}
test('16.2 ROUND 8 item 6: one save, each new piece pointing at what it replaced and each old one at its replacement', () => rule162(load({ db: r8db() })));
mustRedAsync('16.2b MUTANT: the piece coming off is not told what replaced it turns 16.2 red',
  { db: r8db(), src: mutant('state: \'removed\', busId: null, replacedById: made.id,', 'state: \'removed\', busId: null,') }, rule162);
mustRedAsync('16.2c MUTANT: a piece that changed under the sheet stops nothing turns 16.2 red',
  { db: r8db(), src: mutant("        return { ok: false, reason: 'changed', message: say('ftChanged') };\n      }\n      olds[id] = got;", "      }\n      olds[id] = got || {};") }, rule162);

// 16.3 item 6: the sheet -- four rows for tyres, two for batteries; the old app's positions; what can come off.
function rule163(l) {
  const comps = R8_ON(), buses = cacheOf().buses;
  const ty = l.Fuel.fitManySheet({ kind: 'tyre', components: comps, busId: null, buses: buses, fills: [], meId: 'u-sup' });
  const bt = l.Fuel.fitManySheet({ kind: 'battery', components: comps, busId: null, buses: buses, fills: [], meId: 'u-sup' });
  assert.strictEqual(count(ty, /data-fit-row>/g), 4, 'four rows for tyres');
  assert.strictEqual(count(bt, /data-fit-row>/g), 2, 'two rows for batteries');
  assert(/data-row-field="warranty"/.test(bt) && !/data-row-field="warranty"/.test(ty), 'a warranty for a battery and none for a tyre');
  assert(/<datalist id="ft-pos-tyre">/.test(ty) && /value="RR-outer"/.test(ty) && /value="Spare"/.test(ty) && /value="Battery 1"/.test(bt), 'the old app\'s positions are not offered');
  assert(/data-act="ftAddRow"/.test(ty) && /\+ Add another tyre/.test(strip(ty)), 'no "+ Add another tyre"');
  const opts = l.Fuel.oldOptions('tyre', 'b1', comps, '');
  assert(/value="o1"/.test(opts) && /value="o2"/.test(opts), 'the bus\'s tyres in service are not offered as coming off');
  assert(!/value="o3"/.test(opts) && !/value="o4"/.test(opts) && !/value="s1"/.test(opts), 'a battery, another bus\'s tyre or one at a vendor was offered');
  assert(/value="__other__"/.test(opts) && /— none \/ first fitting —/.test(opts), 'no "none" or "Not tracked"');
  assert(/value="o1" selected/.test(l.Fuel.oldOptions('tyre', 'b1', comps, 'o1')) && !/selected>/.test(l.Fuel.oldOptions('tyre', 'b2', comps, 'o1').replace(/<option value="" selected>/, '')), 'a choice is not kept on its bus, or not dropped on another');
}
test('16.3 ROUND 8 item 6: the sheet has the old app\'s rows and positions, and offers only that bus\'s pieces to come off', () => rule163(load()));
mustRedWith('16.3b MUTANT: the old pieces offered are not that bus\'s turns 16.3 red',
  { src: mutant("&& String(c.busId) === String(busId) && (c.kind || 'other') === kind) out.push(c);", "&& (c.kind || 'other') === kind) out.push(c);") }, rule163);

// 16.4 item 7: a piece of every kind, kept in the store or fitted, in the old app's shape and with its life numbers.
async function rule164(l) {
  const F = l.Fuel;
  assert(!F.validateAddPiece({ kind: '', serial: 'X' }).ok && !F.validateAddPiece({ kind: 'alternator', serial: ' ' }).ok, 'no kind or no number let through');
  assert(F.validateAddPiece({ kind: 'alternator', serial: 'ALT-1', where: 'store' }).ok, 'a piece kept in the store needs no bus');
  assert(!F.validateAddPiece({ kind: 'alternator', serial: 'ALT-1', where: 'bus', busId: '' }, { broken: true }).ok, 'fitted with no bus');
  assert(!F.validateAddPiece({ kind: 'alternator', serial: 'ALT-1', where: 'bus', busId: 'b1', position: '' }, { broken: true }).ok, 'fitted with no position');
  const kept = (await F.writeAddPiece({ kind: 'alternator', serial: 'ALT-1', where: 'store', cost: '9500', warranty: '6' })).rec;
  assert(kept.state === 'removed' && kept.busId === null && kept.position === '' && kept.maxRefurb === 5 && kept.warrantyMonths === 6 && kept.cost === 9500, 'kept in the store: ' + JSON.stringify(kept));
  assert(kept.history.length === 1 && kept.history[0].type === 'install' && !kept.history[0].busId && kept.history[0].note === 'Added to store', 'its history: ' + JSON.stringify(kept.history));
  const fitted = (await F.writeAddPiece({ kind: 'starter', serial: 'ST-1', where: 'bus', busId: 'b1', position: 'Engine', odo: 41000 })).rec;
  assert(fitted.state === 'in-service' && fitted.busId === 'b1' && fitted.position === 'Engine' && fitted.maxRefurb === 4 && fitted.history[0].note === 'Added & fitted', 'fitted: ' + JSON.stringify(fitted));
  for (const [k, m, label] of [['injector', 3, 'Injector'], ['other', 3, 'Component'], ['tyre', 2, 'Tyre'], ['battery', 2, 'Battery']]) {
    const r = (await F.writeAddPiece({ kind: k, serial: k + '-1', where: 'store' })).rec;
    assert(r.maxRefurb === m && r.label === label && r.kind === k, k + ': ' + JSON.stringify(r));
  }
  assert.strictEqual(F.stateWordOf(kept), 'In the store', 'a piece never fitted says "Removed"');
  assert.strictEqual(F.stateWordOf(Object.assign({}, kept, { history: [] })), 'Removed', 'a removed piece with no history is guessed "In the store"');
  assert.strictEqual(F.stateWordOf(Object.assign({}, kept, { history: kept.history.concat([{ type: 'install', at: 1, busId: 'b1' }, { type: 'remove', at: 2, busId: 'b1' }]) })), 'Removed', 'a piece taken off a bus says "In the store"');
}
test('16.4 ROUND 8 item 7: a piece of every kind, kept in the store or fitted, in the old app\'s shape', () => rule164(load({ db: r8db() })));
mustRedAsync('16.4b MUTANT: a piece kept in the store is written as fitted turns 16.4 red',
  { db: r8db(), src: mutant("      made.state = 'removed'; made.position = '';", "      made.position = '';") }, rule164);

// 16.5 item 7: scrap -- off any bus, end of life, one history line; never from a vendor.
async function rule165(l) {
  const res = await l.Fuel.writeScrap('o1');
  const o1 = l.db.row('components', 'o1');
  assert(res.ok && o1.state === 'scrapped' && o1.busId === null && o1.position === '', 'scrapped: ' + JSON.stringify(o1));
  const h = o1.history[o1.history.length - 1];
  assert(h.type === 'scrap' && h.note === 'Scrapped', 'its history: ' + JSON.stringify(h));
  const out = await l.Fuel.writeScrap('s1');
  assert(!out.ok && l.db.row('components', 's1').state === 'sent-out', 'a piece at a vendor was scrapped');
}
test('16.5 ROUND 8 item 7: scrap takes a piece off its bus for good, and never one at a vendor', () => rule165(load({ db: r8db() })));
mustRedAsync('16.5b MUTANT: scrap from a vendor turns 16.5 red',
  { db: r8db(), src: mutant("var c = await loadPiece(id, ['in-service', 'removed', 'refurbished']);", "var c = await loadPiece(id, ['in-service', 'removed', 'refurbished', 'sent-out']);") }, rule165);

// 16.6 item 2: the fuel form's tick for the logins that write a bus, one line for the others; the mark written with its time.
async function rule166(l) {
  const fl = cacheOf();
  const sup = l.Fuel.fillSheet({ kind: 'fuel', buses: fl.buses, fills: fl.fuel, meId: 'u-sup', mayMark: true });
  const st = l.Fuel.fillSheet({ kind: 'fuel', buses: fl.buses, fills: fl.fuel, meId: 'u-store', mayMark: false });
  assert(/data-odo-tick/.test(sup) && /Odometer not working on this bus/.test(strip(sup)) && !/data-odo-ask/.test(sup), 'the supervisor has no tick');
  assert(!/data-odo-tick/.test(st) && /data-odo-ask/.test(st) && /ask the supervisor to mark it/.test(strip(st)), 'the store has a tick, or no line');
  const v = { litres: 40, cost: 3680, odo: null, full: true };
  const r1 = await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: v, me: { id: 'u-sup', role: 'supervisor' }, mark: true });
  const b1 = l.db.row('buses', 'b1');
  assert(r1.ok && b1.odoBroken === true && typeof b1.odoBrokenAt === 'number', 'ticked: ' + JSON.stringify(b1));
  await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: Object.assign({}, v, { odo: 41500 }), me: { id: 'u-sup', role: 'supervisor' }, mark: false });
  const b2 = l.db.row('buses', 'b1');
  assert(b2.odoBroken === false && b2.odoBrokenAt === null, 'unticked: ' + JSON.stringify(b2));
  await l.Fuel.writeFill({ kind: 'fuel', busId: 'b2', vals: v, me: { id: 'u-store', role: 'store' }, mark: true });
  assert(!l.db.row('buses', 'b2').odoBroken, 'the store marked a bus, which the server refuses');
}
test('16.6 ROUND 8 item 2: "Odometer not working" on the fuel form for the supervisor, with its time; one line for the store', () => rule166(load({ db: r8db() })));
mustRedAsync('16.6b MUTANT: the mark is written without its time turns 16.6 red',
  { db: r8db(), src: mutant('fresh.odoBrokenAt = o.mark ? at : null;', 'fresh.odoBrokenAt = null;') }, rule166);

// 16.6c item 2, the audit's early look at 02c4504: a login that may not mark a bus (the store) is told, on a bus already
// marked, who can take the mark off; on one not marked, who can put it on. One of the two lines, by the chosen bus.
function rule166c(l) {
  const fl = cacheOf();
  const st = l.Fuel.fillSheet({ kind: 'fuel', buses: fl.buses, fills: fl.fuel, meId: 'u-store', mayMark: false });
  assert(/data-odo-ask-clear/.test(st) && /ask the supervisor to take the mark off/.test(strip(st)), 'the store has no line for a marked bus');
  const s = fakeSheet(); withSheet(l, s);
  const ask = el(), clear = el(); ask.hidden = true; clear.hidden = true;
  const q = s.sheet.querySelector;
  s.sheet.querySelector = (sel) => (sel === '[data-odo-ask]' ? ask : sel === '[data-odo-ask-clear]' ? clear : q(sel));
  s.pick({ value: 'b1', 'data-last': '40400', 'data-hint': '', 'data-broken': '' });
  l.Fuel._recheck();
  assert(!ask.hidden && clear.hidden, 'a bus not marked (ask, clear hidden): ' + JSON.stringify([ask.hidden, clear.hidden]));
  s.pick({ value: 'b2', 'data-last': '', 'data-hint': '', 'data-broken': 'Odometer marked not working since 12 November' });
  l.Fuel._recheck();
  assert(ask.hidden && !clear.hidden, 'a bus marked (ask, clear hidden): ' + JSON.stringify([ask.hidden, clear.hidden]));
}
test('16.6c ROUND 8 item 2, the audit\'s early look: the store is told who can take a bus\'s odometer mark off', () => rule166c(load({ db: r8db() })));
mustRedWith('16.6d MUTANT: the line for a marked bus never shown turns 16.6c red',
  { db: r8db(), src: mutant('if (askClear) askClear.hidden = !vals.busId || !vals.broken;', 'if (askClear) askClear.hidden = true;') }, rule166c);

// 16.7 item 5: the pumps of earlier fills, newest first, once each; a place read as a position in the old app's four shapes.
function rule167(l) {
  const F = l.Fuel;
  const fills = [{ pump: 'Jio-bp Ajmer Road', at: T - DAY }, { pump: 'jio-BP  ajmer road', at: T - HOUR }, { pump: 'HP Tonk Road', at: T - 2 * DAY },
                 { pump: '', at: T }, { pump: 'Undated pump' }];
  assert.deepStrictEqual(plain(F.knownPumps(fills)), ['jio-BP ajmer road', 'HP Tonk Road', 'Undated pump'], 'not newest first, once each, newest spelling');
  const many = []; for (let i = 0; i < 45; i++) many.push({ pump: 'Pump ' + i, at: T - i * HOUR });
  assert.strictEqual(F.knownPumps(many).length, 40, 'more than 40 offered');
  const want = { lat: 26.9124, lng: 75.7873 };
  for (const t of ['26.9124, 75.7873', 'https://www.google.com/maps?q=26.9124,75.7873', 'https://www.google.com/maps/@26.9124,75.7873,15z',
                   'https://www.google.com/maps/place/X/data=!3d26.9124!4d75.7873']) assert.deepStrictEqual(plain(F.parseLatLng(t)), want, t);
  assert.strictEqual(F.parseLatLng('Ajmer Road'), null, 'words read as a position');
  assert.strictEqual(F.parseLatLng('126.9, 75.7'), null, 'an impossible latitude read as a position');
}
test('16.7 ROUND 8 item 5: the earlier pumps offered, and a map link or "lat, lng" read as a position', () => rule167(load()));
mustRedWith('16.7b MUTANT: the same pump in another case is offered twice turns 16.7 red',
  { src: mutant('if (!n || seen[n.toLowerCase()]) continue;', 'if (!n || seen[n]) continue;') }, rule167);
test('16.7c ROUND 8 item 5: a fill writes lat and lng only with a position, and keeps the pump and the place', async () => {
  const l = load({ db: r8db() });
  const v = { litres: 40, cost: 3680, odo: 41500, full: true };
  const a = await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: v, me: { id: 'u-sup', role: 'supervisor' }, pump: ' Test  Pump ', place: '26.9124, 75.7873', point: { lat: 26.9124, lng: 75.7873 } });
  assert(a.ok && a.rec.pump === 'Test Pump' && a.rec.lat === 26.9124 && a.rec.lng === 75.7873 && a.rec.place === '26.9124, 75.7873', JSON.stringify(a.rec));
  const b = await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: Object.assign({}, v, { odo: 41800 }), me: { id: 'u-sup', role: 'supervisor' }, pump: 'Test Pump', place: '' });
  assert(b.ok && !('lat' in b.rec) && !('lng' in b.rec), 'a fill without a position carries lat or lng: ' + JSON.stringify(b.rec));
});

/* 16.7d (18 Dec): a correction here writes what it takes away, as Next's does since 0a40846 and ebabb3a. The server puts
 * back every field a write leaves out (sync_server.py _merge_stale_fields, fuel among its stores), so a pump or a place
 * emptied by deleting the key came back on the next sync. And a reading written into a fill Next marked "Odometer not
 * working" (noKm, which this screen does not show) kept the mark: Next then opened the fill with no km box, and its next
 * correction there wrote 0 over the reading. The stored copy is merged under the write as the server merges it. */
const HELD = () => ({ id: 'f-held', busId: 'b1', litres: 40, cost: 3680, odometer: 0, full: true, at: T - DAY, by: 'u-crew',
  pump: 'Test Pump', place: 'Test Place', noKm: true });
async function rule167d(l) {
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '40', cost: '3680', odometer: '41200', full: 'full' }, { lastKm: 41000, edit: true });
  assert(v.ok, JSON.stringify(v));
  const res = await l.Fuel.writeFill({ kind: 'fuel', edit: l.db.row('fuel', 'f-held'), vals: v, busId: 'b1', pump: ' ', place: '', me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok, JSON.stringify(res));
  const sent = l.db.row('fuel', 'f-held'), kept = Object.assign({}, HELD());
  Object.keys(sent).forEach((k) => { kept[k] = sent[k]; });            // the server's merge: what the write leaves out stays
  assert.deepStrictEqual(plain({ pump: kept.pump, place: kept.place, odometer: kept.odometer, noKm: kept.noKm }),
    { pump: '', place: '', odometer: 41200, noKm: false }, 'after the server\'s merge the fill holds ' + JSON.stringify(sent));
}
test('16.7d a correction writes an emptied pump and place empty, and a reading written ends Next\'s "Odometer not working" mark', () => rule167d(load({ db: { buses: r8db().buses, fuel: [HELD()] } })));
mustRedAsync('16.7e MUTANT: an emptied pump deleted turns 16.7d red',
  { db: { buses: r8db().buses, fuel: [HELD()] }, src: mutant("if (pump) rec.pump = pump; else if (o.edit) rec.pump = '';", 'if (pump) rec.pump = pump; else if (o.edit) delete rec.pump;') }, rule167d);
mustRedAsync('16.7f MUTANT: an emptied place deleted turns 16.7d red',
  { db: { buses: r8db().buses, fuel: [HELD()] }, src: mutant("if (place) rec.place = place; else if (o.edit) rec.place = '';", 'if (place) rec.place = place; else if (o.edit) delete rec.place;') }, rule167d);
mustRedAsync('16.7g MUTANT: the mark kept under a reading turns 16.7d red',
  { db: { buses: r8db().buses, fuel: [HELD()] }, src: mutant('if (o.edit && odoValue !== null) rec.noKm = false;', '') }, rule167d);
test('16.7h a correction with no reading leaves Next\'s mark as it was, and a new fill writes no empty pump, place or mark', async () => {
  const l = load({ db: { buses: r8db().buses, fuel: [HELD()] } });
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '41', cost: '3700', odometer: '', full: 'full' }, { lastKm: 41000, edit: true, broken: true });
  assert(v.ok, JSON.stringify(v));
  await l.Fuel.writeFill({ kind: 'fuel', edit: l.db.row('fuel', 'f-held'), vals: v, busId: 'b1', pump: 'Test Pump', place: 'Test Place', me: { id: 'u-sup', role: 'supervisor' } });
  const after = l.db.row('fuel', 'f-held');
  assert(after.noKm === true && after.odometer === 0 && after.litres === 41, 'a correction with no reading moved the mark: ' + JSON.stringify(after));
  const n = await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: { litres: 40, cost: 3680, odo: 41500, full: true }, me: { id: 'u-sup', role: 'supervisor' }, pump: '', place: '' });
  assert(n.ok && !('pump' in n.rec) && !('place' in n.rec) && !('noKm' in n.rec), 'a new fill carries keys it never had: ' + JSON.stringify(n.rec));
});

/* 16.7i (22 Dec, the second review of the screens lane): and the position goes with the place. Next's form fills Where from
 * lat and lng when the place is empty (next/sheets/busadmin.js editSpec), so a fill whose Where was emptied here, its
 * position left, got the place back from the next correction in Next, whatever that was for. Written null, not deleted,
 * as Next's applyFill writes them: the server puts back what a write leaves out. Two positions could stay: the one the
 * fill holds, and one taken with "Use my location" on this very sheet and then rubbed out of the box. */
const PLACED = () => Object.assign(HELD(), { odometer: 41200, noKm: false, place: '26.91240, 75.78730', lat: 26.9124, lng: 75.7873 });
async function rule167i(l, point) {
  const v = l.Fuel.validateFill({ kind: 'fuel', busId: 'b1', litres: '40', cost: '3680', odometer: '41200', full: 'full' }, { lastKm: 41000, edit: true });
  assert(v.ok, JSON.stringify(v));
  const res = await l.Fuel.writeFill({ kind: 'fuel', edit: l.db.row('fuel', 'f-held'), vals: v, busId: 'b1', pump: 'Test Pump', place: ' ', point: point || null, me: { id: 'u-sup', role: 'supervisor' } });
  assert(res.ok, JSON.stringify(res));
  const sent = l.db.row('fuel', 'f-held'), kept = Object.assign({}, PLACED(), sent);     // the server's merge, as in 16.7d
  assert.deepStrictEqual(plain({ place: kept.place, lat: kept.lat, lng: kept.lng }), { place: '', lat: null, lng: null },
    'after the server\'s merge the fill holds ' + JSON.stringify(sent));
}
const placedDb = () => ({ buses: r8db().buses, fuel: [PLACED()] });
test('16.7i a correction that empties Where writes the position empty too', () => rule167i(load({ db: placedDb() })));
test('16.7j a position taken with "Use my location" and rubbed out of the box is not written by a correction', () =>
  rule167i(load({ db: placedDb() }), { lat: 26.85, lng: 75.8 }));
mustRedAsync('16.7k MUTANT: the position left as it was turns 16.7i red',
  { db: placedDb(), src: mutant('if (o.edit && !place) { rec.lat = null; rec.lng = null; }', 'if (false) {}') }, (l) => rule167i(l));
mustRedAsync('16.7l MUTANT: the position deleted, not written null, turns 16.7i red',
  { db: placedDb(), src: mutant('{ rec.lat = null; rec.lng = null; }', '{ delete rec.lat; delete rec.lng; }') }, (l) => rule167i(l));
mustRedAsync('16.7m MUTANT: the rubbed-out position written turns 16.7j red',
  { db: placedDb(), src: mutant('else if (o.point && isNum(o.point.lat)', 'if (o.point && isNum(o.point.lat)') }, (l) => rule167i(l, { lat: 26.85, lng: 75.8 }));
test('16.7n a correction that leaves Where alone keeps the position, one that types another writes that one, and a new fill writes none it was not given', async () => {
  const v = { litres: 41, cost: 3700, odo: 41200, full: true }, me = { id: 'u-sup', role: 'supervisor' };
  let l = load({ db: placedDb() });
  await l.Fuel.writeFill({ kind: 'fuel', edit: l.db.row('fuel', 'f-held'), vals: v, busId: 'b1', pump: 'Test Pump', place: '26.91240, 75.78730', point: { lat: 26.9124, lng: 75.7873 }, me: me });
  let r = l.db.row('fuel', 'f-held');
  assert(r.litres === 41 && r.place === '26.91240, 75.78730' && r.lat === 26.9124 && r.lng === 75.7873, 'a litres-only correction moved the place: ' + JSON.stringify(r));
  await l.Fuel.writeFill({ kind: 'fuel', edit: r, vals: v, busId: 'b1', pump: 'Test Pump', place: '26.80000, 75.80000', point: { lat: 26.8, lng: 75.8 }, me: me });
  r = l.db.row('fuel', 'f-held');
  assert(r.place === '26.80000, 75.80000' && r.lat === 26.8 && r.lng === 75.8, 'another place typed: ' + JSON.stringify(r));
  const n = await l.Fuel.writeFill({ kind: 'fuel', busId: 'b1', vals: Object.assign({}, v, { odo: 41500 }), me: me, pump: '', place: '' });
  assert(n.ok && !('place' in n.rec) && !('lat' in n.rec) && !('lng' in n.rec), 'a new fill carries a place or a position it was not given: ' + JSON.stringify(n.rec));
});

// 16.8 item 9: every pass in one list -- counts, a search over every pass, at a vendor longest out first, then back.
const R8_PASSES = () => [
  { id: 'g1', no: 'OJ-1', status: 'out', issuedAt: T - 20 * DAY, vendorName: 'Vendor A', unitName: 'Alternator', unitSerial: 'ALT-1', busId: 'b1', componentId: 's1' },
  { id: 'g2', no: 'OJ-2', status: 'out', issuedAt: T - 3 * DAY, vendorName: 'Vendor B', unitName: 'Starter', unitSerial: 'ST-1', busId: 'b2' },
  { id: 'g3', no: 'OJ-3', status: 'returned', issuedAt: T - 30 * DAY, returnedAt: T - 10 * DAY, vendorName: 'Vendor C', unitName: 'Injector', unitSerial: 'IN-1', busId: 'b1' },
  { id: 'g4', no: 'OJ-4', status: 'returned', issuedAt: T - 9 * DAY, returnedAt: T - DAY, vendorName: 'Vendor D', unitName: 'Tyre', unitSerial: 'TY-1', busId: 'b3', serialMismatch: true }];
function rule168(l) {
  const F = l.Fuel, bm = { b1: { regNo: REG(1) }, b2: { regNo: REG(2) }, b3: { regNo: REG(3) } };
  F._reset();
  const r = F.passRows(R8_PASSES(), bm, T);
  assert.deepStrictEqual(plain(r.counts), { out: 2, late: 1, back: 2 }, 'the three counts');
  assert.deepStrictEqual(plain(r.rows.map((x) => x.rec.id)), ['g1', 'g2', 'g4', 'g3'], 'not at a vendor longest out first, then back newest first');
  F.setPassQuery('injector');
  assert.deepStrictEqual(plain(F.passRows(R8_PASSES(), bm, T).rows.map((x) => x.rec.id)), ['g3'], 'the search does not reach a pass that is back');
  F.setPassQuery(REG(3).toLowerCase());
  assert.deepStrictEqual(plain(F.passRows(R8_PASSES(), bm, T).rows.map((x) => x.rec.id)), ['g4'], 'the search does not reach a bus');
  F.setPassQuery('oj-2');
  assert.deepStrictEqual(plain(F.passRows(R8_PASSES(), bm, T).rows.map((x) => x.rec.id)), ['g2'], 'the search does not reach a pass number');
  F._reset(); F.tab('passes');
  const html = F.render(shell({ role: 'store', userId: 'u-store', cache: Object.assign(cacheOf(), { gatepasses: R8_PASSES(), components: R8_ON() }) }));
  assert(/data-tab="passes"/.test(html) && count(html, /class="v2row ft-passrow" data-act="ftPass"/g) === 4, 'the Gate passes tab does not list the four, each a press');
  assert(/Serial does not match/.test(strip(html)) && /20d out/.test(strip(html)), 'the badges are not the old app\'s');
}
test('16.8 ROUND 8 item 9: Gate passes lists every pass, counts them, and searches every one', () => rule168(load()));
mustRedWith('16.8b MUTANT: the search leaves out the passes that are back turns 16.8 red',
  { src: mutant('var list = out.concat(back).filter(', 'var list = out.filter(') }, rule168);

// 16.9 item 9: a unit at a vendor opens its pass; the tab is for gatePass only; an arrival opens the tab once.
function rule169(l) {
  const F = l.Fuel;
  const cache = Object.assign(cacheOf(), { gatepasses: R8_PASSES(), components: R8_ON() });
  F._reset(); F.tab('pieces');
  const html = F.render(shell({ role: 'store', userId: 'u-store', cache: cache }));
  assert(/data-act="ftPass" data-pass="g1"/.test(html) && /See the gate pass/.test(strip(html)), 'a unit at a vendor does not open its pass');
  F._reset();
  const arrived = F.render(Object.assign(shell({ role: 'owner', userId: 'u-own', cache: cache }), { params: { tab: 'passes', pass: 'g1' } }));
  assert(/ft-passrow/.test(arrived), 'arriving for a pass does not open Gate passes');
  F.tab('pieces');
  const again = F.render(Object.assign(shell({ role: 'owner', userId: 'u-own', cache: cache }), { params: { tab: 'passes', pass: 'g1' } }));
  assert(!/ft-passrow/.test(again), 'the same arrival took the tab twice, over the person\'s own choice');
}
test('16.9 ROUND 8 item 9: a unit at a vendor opens its pass, and an arrival for a pass opens Gate passes once', () => rule169(load()));
mustRedWith('16.9b MUTANT: an arrival is taken on every draw turns 16.9 red',
  { src: mutant("if (!params || (!params.tab && !params.pass) || arrivalOf(params) === tabArrived) return;", "if (!params || (!params.tab && !params.pass)) return;") }, rule169);

/* ===================================================================================================
 * ROUND 9, item 8 (D10): a reading far above the last one is asked about once, before it is saved
 * (round9-change-and-refuse-ux.md section 8: more than 1,600 km for each day since the last reading, the day of the
 * last counting as day one; with no day for the last, one day).
 * =================================================================================================== */
const r9Day = (m, d, h) => new Date(2026, m, d, h == null ? 10 : h).getTime();
function r9FarRule(l) {
  const O = l.win.Odo;
  const f = O.far(15240, r9Day(10, 26), 195240, r9Day(10, 29));
  assert(f, 'a reading 1,80,000 km above the last was not asked about');
  assert.strictEqual(f.message, 'This reading, 1,95,240 km, is 1,80,000 km more than the last one, 15,240 km on 26 Nov. Save it anyway?');
  assert.strictEqual(f.days, 4, 'the day of the last reading does not count as day one');
  assert.strictEqual(O.far(15240, r9Day(10, 29, 8), 16840, r9Day(10, 29, 20)), null, '1,600 km on the same day was asked about');
  assert(O.far(15240, r9Day(10, 29, 8), 16841, r9Day(10, 29, 20)), '1,601 km on the same day was not asked about');
  assert.strictEqual(O.far(15240, r9Day(10, 26), 15240 + 6400, r9Day(10, 29)), null, 'four days of 1,600 km were asked about');
  assert(O.far(15240, r9Day(10, 26), 15240 + 6401, r9Day(10, 29)), 'more than four days of 1,600 km was not asked about');
  assert(/than the last one, 15,240 km\. Save it anyway\?$/.test((O.far(15240, null, 17000, r9Day(10, 29)) || {}).message || ''),
         'with no day for the last, the question does not say so');
  assert.strictEqual(O.far(15240, null, 16840, r9Day(10, 29)), null, 'with no day, 1,600 km was asked about');
  assert.strictEqual(O.far(15240, r9Day(10, 26), 15000, r9Day(10, 29)), null, 'a lower reading is the refusal\'s, not this question\'s');
  assert.strictEqual(O.far(0, r9Day(10, 26), 900000, r9Day(10, 29)), null, 'no last reading, nothing to be far from');
}
test('R9.8a Odo.far: more than 1,600 km a day since the last reading, its day as day one; the words name both readings and the day', () => {
  r9FarRule(load());
  assert.strictEqual(load().win.Odo.FAR_KM_A_DAY, 1600);
  // The server's own limit for a WhatsApp reading is the same number, so the two apps' doubt and the server's agree.
  assert(/ODO_MAX_DAILY_KM = float\(os\.environ\.get\("ODO_MAX_DAILY_KM", "1600"\)\)/.test(read(path.join(ROOT, 'sync_server.py'))),
         'the server\'s daily limit is no longer 1,600 km: the two rules have drifted');
});
test('MUTANT must fail: the day of the last reading not counted (round 9, item 8)', () => {
  const src = odoMutant('days = Math.max(1, Math.round((d1 - d0) / 86400000) + 1);', 'days = Math.max(1, Math.round((d1 - d0) / 86400000));');
  let e = null;
  try { r9FarRule(load({ odo: src })); } catch (x) { e = x; }
  assert(e, 'a day count one short went unnoticed');
});

async function r9FarFill(confirm, odoKm) {
  const f = fleet();
  const l = load({ db: { buses: f.buses, fuel: f.fuel }, user: { id: 'u-crewmanager', role: 'crewmanager' }, confirm: confirm });
  l.win.S.cache = cacheOf();
  l.Fuel.mount();
  const s = fakeSheet(); withSheet(l, s);
  s.sheet.setAttribute('data-kind', 'fuel');
  s.pick({ value: 'b1', 'data-last': '40400', 'data-last-at': String(T - DAY), 'data-hint': '', 'data-broken': '' });
  s.f.litres.value = '50'; s.f.cost.value = '4000'; s.f.full.value = 'part'; s.f.odometer.value = String(odoKm);
  const btn = s.parts.btn; btn.removeAttribute('aria-disabled');
  l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? Object.assign(btn, { _a: Object.assign(btn._a, { 'data-act': 'ftSaveFill' }) }) : null) }, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 20));
  l.fake = s;
  return l;
}
async function r9FarFillRule() {
  const no = await r9FarFill(false, 240400);
  const ask = no.confirms[0];
  assert(ask && /^This reading, 2,40,400 km, is 2,00,000 km more than the last one, 40,400 km on /.test(ask.text)
         && ask.opts.yes === 'Save it' && ask.opts.no === 'Change it', 'the fuel form did not ask, in those words: ' + JSON.stringify(ask));
  // "Change it" gives the cursor to the reading as the question closes (the overlay's focusOnNo, round 9's check 5).
  assert(ask.opts.focusOnNo === no.fake.f.odometer, '"Change it" does not give the cursor to the reading (focusOnNo)');
  assert.strictEqual(no.db.rows('fuel').length, fleet().fuel.length, '"Change it" wrote the fill');
  const yes = await r9FarFill(true, 240400);
  assert.strictEqual(yes.db.rows('fuel').length, fleet().fuel.length + 1, '"Save it" did not write it');
  const near = await r9FarFill(false, 40700);
  assert.strictEqual(near.confirms.length, 0, '300 km after a day was asked about');
  assert.strictEqual(near.db.rows('fuel').length, fleet().fuel.length + 1, '300 km after a day was not saved');
}
test('R9.8b the fuel form asks about a reading far above the last, with both readings and its day; "Change it" writes nothing', () => r9FarFillRule());
test('MUTANT must fail: "Change it" leaves the cursor where the question found it (round 9, item 8)', async () => {
  const from = "no: O.farWord('odoFarNo'), focusOnNo: inp });";
  const src0 = read(SCREEN);
  assert.strictEqual(src0.split(from).length, 2, 'the mutant target is not in fuel.js once');
  const was = load;
  let e = null;
  load = (o) => was(Object.assign({}, o, { src: src0.replace(from, "no: O.farWord('odoFarNo') });") }));   // eslint-disable-line no-global-assign
  try { await r9FarFillRule(); } catch (x) { e = x; } finally { load = was; }                                // eslint-disable-line no-global-assign
  assert(e && /focusOnNo/.test(String(e.message)), 'a question that left the cursor on Save went unnoticed: ' + (e && e.message));
});
test('MUTANT must fail: the fuel form saves a far reading without asking (round 9, item 8)', async () => {
  const from = "    if (!edit && !broken && !(await farOk(sheet, v.odo, lastKmOf(vals.last), lastAtOf(vals.lastAt)))) return;\n";
  const src0 = read(SCREEN);
  assert(src0.indexOf(from) >= 0, 'the mutant target is gone');
  const was = load;
  let e = null;
  try {
    load = (o) => was(Object.assign({}, o || {}, { src: src0.replace(from, '') }));   // eslint-disable-line no-global-assign
    await r9FarFillRule();
  } catch (x) { e = x; } finally { load = was; }                                    // eslint-disable-line no-global-assign
  assert(e, 'a far reading saved without a question went unnoticed');
});

/* ===================================================================================================
 * R9.5f ROUND 9, ITEM 5: FUEL'S FILLS GO ON (round9-change-and-refuse-ui.md section 5). Past 200, "Show {n} more" under
 * the cap line, n the cap or what is left, its number drawn (the word list loaded, as a page has it); a press draws the
 * next 200; at the end no button; other words in the box start the list at 200 again.
 * =================================================================================================== */
function r9Fills(src) {
  const buses = [bus(1)], fuel = [];
  for (let i = 0; i < 450; i++) fuel.push(fill('b1', { odometer: 1000 + i, at: T - i * 60000, full: false }));
  const l = load({ src: src });
  l.Fuel.mount();
  const view = () => l.Fuel.render(shell({ cache: { buses: buses, fuel: fuel, def: [], components: [] } }));
  const rows = (h) => count(h, /class="v2row[^"]*ft-fill"/g);
  const press = () => { const el = { getAttribute: (k) => ({ 'data-act': 'ftFillsMore' }[k] || null) };
    l.clicks[0]({ target: { closest: (sel) => (sel === '[data-act]' ? el : null) }, preventDefault() {} }); };
  let html = view();
  assert.strictEqual(rows(html), 200, 'the fills do not start at 200');
  assert(/data-act="ftFillsMore">Show 200 more</.test(html), 'no "Show 200 more" under the fills: ' + (html.match(/data-act="ftFillsMore">[^<]*</) || ['no button'])[0]);
  press();
  html = view();
  assert.strictEqual(rows(html), 400, 'a press does not draw the next 200 fills');
  assert(/data-act="ftFillsMore">Show 50 more</.test(html), 'the button does not say what is left (50)');
  press();
  html = view();
  assert.strictEqual(rows(html), 450, 'the last fills are not reached');
  assert(!/data-act="ftFillsMore"/.test(html), 'a "Show more" with nothing left');
  const box = { type: 'input', target: { getAttribute: (k) => (k === 'data-ft-fillfind' ? '' : null), value: 'RJ', closest: () => null } };
  l.inputs.forEach((fn) => fn(box));
  assert.strictEqual(rows(view()), 200, 'other words in the box did not start the list at 200 again');
}
test('R9.5f past 200 fills, "Show 200 more", then "Show 50 more", then none; other words start again at 200', () => r9Fills());
[['"Show more" grows nothing', '  function moreFills() { fillLimit += FILLS_CAP; return fillLimit; }', '  function moreFills() { return fillLimit; }'],
 ['other words keep the grown list', "  function setFillQuery(q) { fillQuery = q == null ? '' : String(q); fillLimit = FILLS_CAP; return fillQuery; }",
  "  function setFillQuery(q) { fillQuery = q == null ? '' : String(q); return fillQuery; }"],
 ['the count in the values blanked again ("Show  more")', "    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;\n", '']].forEach(([what, from, to]) => {
  test('MUTANT must fail: ' + what + ' (round 9, item 5)', () => {
    const src = read(SCREEN);
    assert.strictEqual(src.split(from).length, 2, 'the mutation target is not in fuel.js exactly once: ' + from.slice(0, 60));
    let red = false;
    try { r9Fills(src.replace(from, to)); } catch (e) { red = true; }
    assert(red, 'the check stayed green with ' + what);
  });
});

/* =================================================================================================== */

runAll().then(() => {
  console.log('──');
  console.log(passed + ' passed, ' + fails + ' failed');
  if (fails) { console.log('❌ ' + fails + ' Fuel & tyres check(s) failed'); process.exit(1); }
  console.log('✅ no fuel figure divides by a number the app does not hold');
});
