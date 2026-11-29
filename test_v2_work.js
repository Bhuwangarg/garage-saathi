/* Tests for v2 screen slice W — Jobs (#3) and the Job card (#4).
 * Run: node test_v2_work.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py discovers
 * test_*.js at the root only and does not recurse. A test in v2/ would never
 * run, and a test nobody runs is not a test.
 *
 * Node, no browser, in the shape of test_v2_shell.js: the real v2/ui/icons.js,
 * v2/ui/words.js, v2/ui/states.js, v2/ui/photos.js, v2/fmt.js, v2/caps.js,
 * v2/router.js and the two screen modules are loaded in a vm context holding a
 * stub window, and the assertions are on the markup STRING the screens return.
 * That is why render(model) is pure: a screen whose rules can only be checked
 * in a browser is a screen whose rules are checked by nobody.
 *
 * THE CHECK THIS FILE EXISTS FOR is the mechanic's own-cards rule. It leaked
 * once (`c5c11a1`: `mine` was computed and never enforced, and a mechanic
 * opened another mechanic's card and completed a part request on it). The rule
 * is written ONE place — Jobcard.guard — and the two screens are asserted to be
 * the same two calls into it: the list narrows in the QUERY (Jobs.model), the
 * detail refuses in the GUARD (Jobcard.model). Breaking either half reddens a
 * check below, which is the whole reason the two screens are one slice.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);

/* Queued and run one at a time, async cases included: a suite that fired its
 * promises and then printed a total would report green on a failure that had
 * not resolved yet. */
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

const WORK_CSS = read(V2('ui', 'work.css'));

/* =====================================================================================================
 * A SMALL CSS READER (the brace-depth reader from test_v2_shell.js / test_v2_ui.js)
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
  for (const bad of ['height:56px', 'gap:8px', 'padding:0 16px', 'font-size:15px'])
    assert(magicPx('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  for (const fine of ['min-height:calc(var(--tap) + var(--s2))', 'border-radius:12px', 'outline-offset:-2px',
    'box-shadow:inset 0 -1px 0 var(--line)', 'padding-bottom:calc(var(--nav-h) + env(safe-area-inset-bottom))'])
    assert.deepEqual(magicPx('.a{' + fine + '}'), [], 'false positive: ' + fine);
});

test('the literal-colour detector rejects a hex and an hsl and allows a token', () => {
  for (const bad of ['color:#fff', 'background:hsl(30 20% 9%)', 'color:rgba(0,0,0,.5)'])
    assert(literalColour('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  assert.deepEqual(literalColour('.a{color:var(--warn);background:var(--surface)}'), []);
});

/* =====================================================================================================
 * 0. work.css declares no colour and no size of its own
 * ===================================================================================================== */

test('work.css has declarations to check at all: an empty file would pass every rule below vacuously', () => {
  assert(declsOf(WORK_CSS).length >= 20, 'only ' + declsOf(WORK_CSS).length + ' declarations');
});

test('work.css sizes everything from the tokens: no px literal outside border, outline and box-shadow', () => {
  assert.deepEqual(magicPx(WORK_CSS), []);
});

test('work.css declares no colour of its own — every colour is a token reference', () => {
  assert.deepEqual(literalColour(WORK_CSS), []);
});

test('every work.css selector is [data-v2] scoped, so nothing of v1 is reached', () => {
  const loose = rulesOf(WORK_CSS)
    .map((r) => r.selector)
    .reduce((a, s) => a.concat(s.split(',').map((x) => x.trim())), [])
    .filter((s) => s && !/^\[data-v2\]/.test(s) && !/^(from|to|\d+%)$/.test(s));
  assert.deepEqual(loose, []);
});

test('the gate pass prints: work.css carries a @media print block that hides everything outside the panel', () => {
  const print = rulesOf(WORK_CSS).filter((r) => r.ctx.some((c) => /^@media\s+print/.test(c)));
  assert(print.length > 0, 'no @media print block — the gatekeeper gets no A4 sheet');
  const hides = print.some((r) => r.list.some(([p, v]) => p === 'display' && v === 'none'));
  assert(hides, 'the print block hides nothing, so the whole app prints around the pass');
});

/* =====================================================================================================
 * LOADING: the two screens in a stub window, the way a page loads them
 * ===================================================================================================== */

function el(tag) {
  const e = {
    tag: tag, html: '', inserts: 0, attrs: {}, classes: {}, find: null, parentNode: null,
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

/* outside.js and ui/passes.js are loaded because the card now ASKS them: whether a card is an outside one
 * and whether its gate is met (Outside), and the slip and the other two gate-pass sheets (Passes). */
// Round 5: ui/picker.js too, because the new-card sheet's bus is the type-to-search picker (changed on purpose).
// Round 8 (item 11): cost.js too, because the card shows its hours and its cost from the one cost module (Cost.forCard),
// loaded before the card as index.html loads it (changed on purpose: a module the card now asks, as round 5's picker).
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'ui/picker.js',
             'fmt.js', 'caps.js', 'router.js', 'outside.js', 'cost.js', 'ui/passes.js', 'screens/jobcard.js', 'screens/jobs.js'];

/* A fake IndexedDB of one store. The two taps and the sign-off are LOCAL writes,
 * so the assertion that matters is what landed in the record — not that a
 * request was made. */
function fakeDB(rows) {
  const store = {};
  (rows || []).forEach((r) => { store[r.id] = JSON.parse(JSON.stringify(r)); });
  return {
    puts: [],
    dirty: [],
    async all(name) { return name === 'jobcards' ? Object.keys(store).map((k) => store[k]) : []; },
    async get(name, id) { return store[id] ? JSON.parse(JSON.stringify(store[id])) : null; },
    async put(name, obj) {
      this.puts.push({ store: name, obj: JSON.parse(JSON.stringify(obj)) });
      store[obj.id] = JSON.parse(JSON.stringify(obj));
      return obj;
    },
    markDirty(n) { this.dirty.push(n); },
    dirtySnapshot() { return new Set(); },
    clearDirty() {},
    _row(id) { return store[id] ? JSON.parse(JSON.stringify(store[id])) : null; }
  };
}

function load(o) {
  o = o || {};
  const html = el('html');
  html.lang = o.lang || 'en';
  html.setAttribute('data-v2', '');
  html.setAttribute('data-density', o.density || 'yard');

  const clicks = [];
  const logs = { warn: [], error: [] };
  const sheets = [];
  const toasts = [];
  const confirms = [];
  const db = fakeDB(o.cards);

  const sandbox = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html,
      title: '',
      addEventListener: function (type, fn) { if (type === 'click') clicks.push(fn); },
      removeEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; },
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
                           lastError: '', status: 'synced' }) },
    Boot: { density: () => o.density || 'yard', replica: () => ({ behind: 0, complete: o.complete !== false }) },
    Cache: { load: async () => ({}), sig: () => '0', sigOf: () => '0', reads: () => 0 },
    Shell: { mount: function (id) { sandbox.S.route = id; return true; }, body: function () { return true; } },
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: String(body) }); return el('dialog'); },
      closeSheet: function () {},
      confirmDialog: function (text, opts) { confirms.push({ text: text, opts: opts }); return Promise.resolve(false); },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); return el('div'); }
    }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  // o.jobs, o.jobcard: a module's source, so a broken copy can be loaded instead of the file (round 6's breaks).
  for (const f of SRC) {
    const own = f === 'screens/jobs.js' ? o.jobs : f === 'screens/jobcard.js' ? o.jobcard : null;
    vm.runInContext(own || read(V2(f)), ctx, { filename: V2(f) });
  }
  return { win: sandbox, db: db, root: html, clicks: clicks, logs: logs,
           sheets: sheets, toasts: toasts, confirms: confirms, cards: o.cards || null };
}

/* ---- the fixtures ---------------------------------------------------------
 * Three mechanics, two of them on cards. j-mine is Ramesh's; j-theirs is
 * Suresh's and is the card the leak opened. */
const HOUR = 3600000, DAY = 86400000;
/* Taken once, at load. Every assertion below is on a DIFFERENCE (a gap, an idle
 * span) or on a clock reading of a stamp this suite made, so a moving `now` is
 * sound — and a hard-coded one is not: the standing-time tone is measured
 * against Date.now() in the screen, and a fixture a year in the past makes
 * every card 48 hours old. */
const NOW = Date.now();

const U = [
  { id: 'u-sup', role: 'supervisor', name: 'Mohan' },
  { id: 'u-own', role: 'owner', name: 'Owner' },
  { id: 'u-m1', role: 'mechanic', name: 'Ramesh Kumar' },
  { id: 'u-m2', role: 'mechanic', name: 'Suresh' },
  { id: 'u-store', role: 'store', name: 'Store' }
];
const B = [{ id: 'b1', regNo: 'RJ09PA6126' }, { id: 'b2', regNo: 'RJ14PA1023' }];
const P = [{ id: 'p1', name: 'Brake shoe set' }];

function card(over) {
  return Object.assign({
    id: 'j-mine', busId: 'b1', problem: 'Brake overhaul', priority: 'high', status: 'open',
    assignees: [{ userId: 'u-m1', task: 'brake shoes' }], assignedTo: 'u-m1',
    enterAt: NOW - 4 * HOUR, startAt: null, completeAt: null, outAt: null, odometer: null,
    beforePhotos: [], afterPhotos: [], partsUsed: [], partRequests: [], coreReturns: [],
    externalVendor: '', externalCost: 0, closedAt: null, closedBy: null,
    verifiedBy: null, verifiedAt: null, updatedAt: NOW - HOUR
  }, over || {});
}
const theirs = () => card({ id: 'j-theirs', busId: 'b2', assignees: [{ userId: 'u-m2', task: '' }], assignedTo: 'u-m2' });

function model(l, o) {
  o = o || {};
  // The cards this context was loaded with, so the device and the screen agree.
  const cards = o.cards || l.cards || [card(), theirs()];
  l.win.S.cache = { jobcards: cards, buses: B, users: U, parts: P, ledger: o.ledger || [] };
  if (o.cache) Object.keys(o.cache).forEach((k) => { l.win.S.cache[k] = o.cache[k]; });
  return {
    route: o.route || 'jobcard', params: o.params || { id: 'j-mine' },
    role: (o.me || l.win.S.user || {}).role || null,
    density: o.density || 'yard',
    user: o.me || l.win.S.user,
    cache: l.win.S.cache,
    replica: { behind: 0, complete: o.complete !== false },
    stale: o.complete === false, offline: !!o.offline
  };
}

function asRole(roleId, o) {
  const me = U.filter((u) => u.id === roleId)[0];
  const cards = (o || {}).cards || [card(), theirs()];
  const l = load(Object.assign({}, o || {}, { me: me, cards: cards }));
  l.win.S.user = me;
  return l;
}

/* The one delegated listener, driven the way the browser drives it. `closest`
 * is what the handler reads, so a target that answered every selector would
 * make every branch look alive — each fake answers exactly one shape. */
function target(spec) {
  const node = el(spec.tag || 'button');
  Object.keys(spec.attrs || {}).forEach((k) => node.setAttribute(k, spec.attrs[k]));
  node.closest = function (sel) {
    if (spec.field && /input|select|textarea|label|\.num/.test(sel)) return el('input');
    const m = /^\[([-a-z]+)\]$/.exec(sel);
    if (m && spec.attrs && Object.prototype.hasOwnProperty.call(spec.attrs, m[1])) return node;
    if (sel === spec.selfSelector) return node;
    return null;
  };
  return node;
}

/* =====================================================================================================
 * 1. THE MECHANIC'S OWN-CARDS RULE — ONE PLACE, TWO CONSUMERS
 * ===================================================================================================== */

test('the rule has exactly one home: Jobcard.guard, and Jobs consumes it rather than restating it', () => {
  const { win } = load({});
  assert.strictEqual(typeof win.Jobcard.guard, 'function', 'Jobcard.guard is not exported');
  const jobsSrc = stripComments(read(V2('screens', 'jobs.js')));
  assert(/\.\s*guard\s*\(/.test(jobsSrc),
    'jobs.js does not call the shared guard — the rule is written twice');
  /* A SECOND copy of the membership test inside jobs.js is the c5c11a1 shape
   * returning: two expressions, one of which somebody will edit. So jobs.js
   * must hold no idea of its own about who is on a job — it never reads the
   * crew array, and it never compares an id to the signed-in person. Creating a
   * card is the one place it writes a crew field, and `create()` does that
   * through its own `crew` input rather than by reading one. */
  assert(!/\.assignees/.test(jobsSrc),
    'jobs.js reads `assignees` itself: the crew test must live only in jobcard.js');
  assert(!/\bme\.id\b|\buser\.id\b|\bS\.user\.id\b/.test(jobsSrc),
    'jobs.js compares an id to the signed-in person: that comparison has one home');
});

test('Jobcard.crew mirrors the server\'s _job_crew — assignees, else the one assignedTo, de-duplicated', () => {
  const { win } = load({});
  assert.deepEqual(win.Jobcard.crew(card()).map((a) => a.userId), ['u-m1']);
  assert.deepEqual(win.Jobcard.crew({ assignedTo: 'u-m9' }).map((a) => a.userId), ['u-m9'],
    'a card written before multi-mechanic jobs must still have a crew of one');
  assert.deepEqual(win.Jobcard.crew({ assignees: [{ userId: 'a' }, { userId: 'a' }, { userId: 'b' }] })
    .map((a) => a.userId), ['a', 'b']);
  assert.deepEqual(win.Jobcard.crew(null), []);
});

test('Jobcard.guard refuses a mechanic a card they are not on, BY ID — the c5c11a1 leak', () => {
  const { win } = load({});
  const m1 = { id: 'u-m1', role: 'mechanic' };
  assert.strictEqual(win.Jobcard.guard(card(), m1), true, 'a mechanic cannot open their own card');
  assert.strictEqual(win.Jobcard.guard(theirs(), m1), false, 'a mechanic opened a colleague\'s card');
  // Not by name, not by bus, not by role: by id.
  assert.strictEqual(win.Jobcard.guard(card({ assignees: [{ userId: 'u-m1x' }] }), m1), false,
    'a prefix match let a near-miss id through');
  assert.strictEqual(win.Jobcard.guard(card(), { id: null, role: 'mechanic' }), false,
    'a signed-out reader holds nothing');
  assert.strictEqual(win.Jobcard.guard(null, m1), false);
});

test('the whole board is every other reader\'s: supervisor, owner and store are not narrowed', () => {
  const { win } = load({});
  for (const r of ['supervisor', 'owner', 'store']) {
    assert.strictEqual(win.Jobcard.guard(theirs(), { id: 'u-x', role: r }), true, r + ' was narrowed');
  }
});

test('a mechanic\'s list is narrowed IN THE QUERY: the other card is not in the array and not in the markup', () => {
  const l = asRole('u-m1');
  const m = model(l, { route: 'jobs', params: null, me: U[2] });
  const q = l.win.Jobs.model(m);
  assert.deepEqual(q.rows.map((r) => r.id), ['j-mine'], 'the filter is not inside the function that builds the array');
  const html = l.win.Jobs.render(m);
  assert(!/j-theirs/.test(html), 'a card the mechanic may not open was drawn');
  assert(!/RJ14PA1023/.test(html), 'the other card\'s bus reached the markup');
  assert(/j-mine/.test(html), 'their own card is missing');
});

test('…and the supervisor\'s list is not narrowed, so the check above is testing the narrowing', () => {
  const l = asRole('u-sup');
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null, me: U[0] }));
  assert(/j-theirs/.test(html) && /j-mine/.test(html), 'the supervisor lost the board');
});

/* Round 2, audit A3 option 3: "a refused record can be opened and fixed". Me's "Open it to fix it" lands here, and
 * the card must say what the server would not take, in its own words -- or the person opens it and sees nothing wrong. */
test('a card the server refused says so on the card, with the server\'s reason; a card it took says nothing', () => {
  const WHY = 'job needs before and after photos (or a vendor bill) to close';
  const l = asRole('u-sup');
  l.win.Sync.refused = () => [{ key: 'jobcards|j-mine', store: 'jobcards', id: 'j-mine', reason: WHY }];
  const html = l.win.Jobcard.render(model(l, { me: l.win.S.user }));
  assert(html.indexOf(WHY) >= 0 && /data-refused/.test(html), 'the refused card does not say why: ' + html.slice(0, 300));
  const other = l.win.Jobcard.render(model(l, { me: l.win.S.user, params: { id: 'j-theirs' } }));
  assert(!/data-refused/.test(other), 'a card the server took says it was refused');
});

test('Jobcard refuses to render a card a mechanic is not on, and draws no part of it', () => {
  const l = asRole('u-m1');
  const m = model(l, { params: { id: 'j-theirs' }, me: U[2] });
  assert.strictEqual(l.win.Jobcard.model(m).ok, false, 'the detail guard let the card through');
  const html = l.win.Jobcard.render(m);
  assert(!/Brake overhaul/.test(html), 'the fault of a card they may not open was drawn');
  assert(!/data-act="jobStart"/.test(html), 'a write control was drawn on a refused card');
  assert(/state-error|state /.test(html), 'the refusal says nothing at all');
});

test('the Mechanic workload tab is ABSENT for a mechanic — not empty, not themselves only', () => {
  const lm = asRole('u-m1');
  const mech = lm.win.Jobs.render(model(lm, { route: 'jobs', params: null, me: U[2] }));
  /* TWO, not three: the strip used to be FILTERS.slice(0, 3), which is ['open','done','away'] and gave a
   * mechanic the tab that names which vendor holds a bus. UX 4 forbids it; UI 5 fixes it. */
  assert.strictEqual((mech.match(/role="tab"/g) || []).length, 2, 'a mechanic\'s filter strip is two tabs');
  assert(!/data-filter="away"/.test(mech), 'the Away tab was drawn for a mechanic');
  assert(!/data-filter="workload"/.test(mech), 'the workload tab was drawn for a mechanic');
  const ls = asRole('u-sup');
  const sup = ls.win.Jobs.render(model(ls, { route: 'jobs', params: null, me: U[0] }));
  assert.strictEqual((sup.match(/role="tab"/g) || []).length, 4, 'the supervisor\'s strip is four tabs');
  assert(/data-filter="workload"/.test(sup));
});

/* =====================================================================================================
 * 2. THE SECOND SIGNATURE — ABSENT, NOT DISABLED, AND NOT SILENT
 * ===================================================================================================== */

const closedBy = (who) => card({
  status: 'done', closedAt: NOW - HOUR, closedBy: who,
  enterAt: NOW - 8 * HOUR, startAt: NOW - 6 * HOUR, completeAt: NOW - 2 * HOUR,
  beforePhotos: [{ url: 'u1' }, { url: 'u2' }], afterPhotos: [{ url: 'u3' }, { url: 'u4' }]
});

for (const [roleId, role] of [['u-sup', 'supervisor'], ['u-own', 'owner']]) {
  test('the closer sees NO verify control anywhere in the DOM — ' + role
     + ', the role the old rule exempted by name', () => {
    const l = asRole(roleId, { cards: [closedBy(roleId)] });
    const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
    assert(!/data-act="jobVerify"/.test(html), 'a verify control exists for the closer');
    assert(!/Sign off/.test(html), 'the words "Sign off" are on the closer\'s card');
    // Absent, never disabled: a greyed button is still a button that says "mine to press".
    assert(!/aria-disabled="true"[^>]*jobVerify|jobVerify[^>]*aria-disabled/.test(html));
    // …and never silent. Absent needs a sentence beside it.
    assert(/Waiting for sign-off/.test(html), 'the closer is told nothing about what the card is waiting for');
    assert(/Somebody else has to check this card\. You closed it\./.test(html),
      'foundation 3.8\'s copy is not verbatim on the closer\'s card');
    // The waiting row must not press and must not be focusable.
    const slot = /<div class="v2row v2row-why[^"]*"[^>]*>[\s\S]*?Waiting for sign-off/.exec(html);
    assert(slot, 'the waiting state is not the unpressable div.v2row the foundation specifies');
    assert(!/<button[^>]*>\s*<span class="lead">[^<]*<\/span>[^<]*Waiting for sign-off/.test(html));
  });
}

/* Changed on purpose in round 7 (round7-desk-layout-ui.md section 4, the order's "one action, one place"): this
 * check used to require the control twice, in slot 3 and again in block 14 -- the duplicate the audit measured at
 * 1366 as a 1,198 px "Sign off" bar at the top of the card and again at the bottom. It is now drawn once, in the
 * card's list of actions (block 14), at every width; slot 3 says "Waiting for sign-off" in words. */
test('a second eligible person sees the control once, in the card\'s list of actions, and the slot says the step', () => {
  const l = asRole('u-own', { cards: [closedBy('u-sup')] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  const n = (html.match(/data-act="jobVerify"/g) || []).length;
  assert.strictEqual(n, 1, 'Sign off must be drawn once, not twice: got ' + n);
  const listAt = html.indexOf('class="jc-actions"'), at = html.indexOf('data-act="jobVerify"');
  assert(listAt >= 0 && at > listAt, 'Sign off is not in the card\'s list of actions');
  const slot = html.slice(html.indexOf('class="jc-next"'), html.indexOf('class="jc-cols"'));
  assert(/Waiting for sign-off/.test(slot), 'the next-step slot does not say the step: ' + slot.slice(0, 200));
  assert(/Sign off/.test(html));
});

test('one tap writes verifiedBy and verifiedAt and status, and nothing else on the record', async () => {
  const l = asRole('u-own', { cards: [closedBy('u-sup')] });
  const before = l.db._row('j-mine');
  const after = await l.win.Jobcard.verify('j-mine', { id: 'u-own', role: 'owner' });
  assert.strictEqual(after.status, 'verified');
  assert.strictEqual(after.verifiedBy, 'u-own');
  assert(typeof after.verifiedAt === 'number' && after.verifiedAt > 0, 'verifiedAt was not stamped');
  const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  assert.deepEqual(changed.sort(), ['status', 'updatedAt', 'verifiedAt', 'verifiedBy'].sort(),
    'the sign-off touched more than the three fields it owns: ' + changed.join(', '));
});

test('the closer\'s own tap is refused by the client before the server has to refuse it', async () => {
  const l = asRole('u-sup', { cards: [closedBy('u-sup')] });
  const r = await l.win.Jobcard.verify('j-mine', { id: 'u-sup', role: 'supervisor' });
  assert.strictEqual(r, null, 'the client offered the write the server answers "you closed this job" to');
  assert.strictEqual(l.db.puts.length, 0, 'a refused sign-off still wrote');
});

test('a card not yet closed has no second-signature state at all: the slot holds its real next step', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: null })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(!/Waiting for sign-off/.test(html), 'an open card claims to be waiting for sign-off');
  assert(!/data-act="jobVerify"/.test(html));
  assert(/Add the enter time/.test(html), 'the real next step is missing');
});

test('a card nobody has verified never reads "verified", and a verified one names both people', () => {
  const l = asRole('u-sup', { cards: [closedBy('u-own')] });
  assert(!/Finished and signed off/.test(l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }))));
  const v = asRole('u-sup', { cards: [Object.assign(closedBy('u-own'),
    { status: 'verified', verifiedBy: 'u-sup', verifiedAt: NOW })] });
  const html = v.win.Jobcard.render(model(v, { params: { id: 'j-mine' } }));
  assert(/Finished and signed off/.test(html));
  assert(!/data-act="jobVerify"/.test(html), 'a verified card still offers a sign-off');
});

/* Round 6, item 1: a signed-off card "opens as signed off with its dates". The old app's cards were closed and signed
 * off days ago, and the line under "Finished and signed off" gave only the clock ("14:20"), not the day. */
function ruleR6d(o) {
  const MON = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
  const day = (t) => new Date(t).getDate() + ' ' + MON[new Date(t).getMonth()];
  const shut = NOW - 3 * DAY, signed = NOW - 2 * DAY;
  const v = asRole('u-sup', Object.assign({ cards: [Object.assign(closedBy('u-own'),
    { status: 'verified', closedAt: shut, verifiedBy: 'u-sup', verifiedAt: signed })] }, o || {}));
  const html = v.win.Jobcard.render(model(v, { params: { id: 'j-mine' } }));
  assert(html.indexOf(day(shut) + ',') > 0, 'the card does not give the day it was closed (' + day(shut) + ')');
  assert(html.indexOf(day(signed) + ',') > 0, 'the card does not give the day it was signed off (' + day(signed) + ')');
  // An old card with no closedAt: the day of its completeAt, which the old app writes beside it.
  const old = asRole('u-sup', Object.assign({ cards: [Object.assign(closedBy('u-own'),
    { status: 'verified', closedAt: null, completeAt: shut, verifiedBy: 'u-sup', verifiedAt: signed })] }, o || {}));
  assert(old.win.Jobcard.render(model(old, { params: { id: 'j-mine' } })).indexOf(day(shut) + ',') > 0,
    'a card with no closedAt does not give the day of its completeAt');
}
test('R6d a signed-off card gives the day it was closed and the day it was signed off, not only the clock', () => {
  ruleR6d();
});
test('R6d MUTANT must fail: the close and the sign-off given as a clock time only, again', () => {
  const src = read(V2('screens', 'jobcard.js'));
  const from = "at: whenWords(c.closedAt != null ? c.closedAt : c.completeAt),";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobcard.js');
  let red = false;
  try { ruleR6d({ jobcard: src.replace(from, 'at: hhmm(c.closedAt),').replace('vat: whenWords(c.verifiedAt)', 'vat: hhmm(c.verifiedAt)') }); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the days dropped: it cannot fail');
});

/* Round 6, item 1: "A card that is closed shows no running clock, and where a figure is missing it says so once in
 * words, not a '—' per row." The old app never writes a start time, so its closed cards drew a dash and "Tap to add
 * it" for each time they lacked. */
function ruleR6e(o) {
  const shut = asRole('u-sup', Object.assign({ cards: [Object.assign(closedBy('u-own'),
    { status: 'verified', startAt: null, outAt: null, verifiedBy: 'u-sup', verifiedAt: NOW - DAY })] }, o || {}));
  const html = shut.win.Jobcard.render(model(shut, { params: { id: 'j-mine' } }));
  const times = html.slice(html.indexOf('jc-times'), html.indexOf('</section>', html.indexOf('jc-times')));
  assert(/Not recorded on this card: start time, out time/.test(times), 'the closed card does not say once which times are missing: ' + times.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 300));
  assert(!/Tap to add it/.test(times) && !/data-state="unknown"/.test(times), 'the closed card still draws a dash or "Tap to add it" per missing time');
  assert(!/Start time — not recorded/.test(times), 'the closed card still draws a row per missing time');
  // An open card keeps a row per missing time: there each one is a next step.
  const open = asRole('u-sup', Object.assign({ cards: [card({ startAt: null })] }, o || {}));
  const oh = open.win.Jobcard.render(model(open, { params: { id: 'j-mine' } }));
  assert(/Start time — not recorded/.test(oh) && /Tap to add it/.test(oh), 'an open card lost its missing time\'s row');
}
test('R6e a closed card says once, in words, which of its times were never recorded; an open card keeps its rows', () => {
  ruleR6e();
});
test('R6e MUTANT must fail: a closed card draws a dash per missing time again', () => {
  const src = read(V2('screens', 'jobcard.js'));
  const from = "      if (val == null && closed) { missing.push(T); continue; }\n";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobcard.js');
  let red = false;
  try { ruleR6e({ jobcard: src.replace(from, '') }); } catch (e) { red = true; }
  assert(red, 'the check stayed green with a dash per missing time: it cannot fail');
});

test('somebody who may not verify is told who can, and is offered nothing', () => {
  const l = asRole('u-store', { cards: [closedBy('u-sup')] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Waiting for a supervisor or the owner to check it/.test(html));
  assert(!/data-act="jobVerify"/.test(html));
});

/* =====================================================================================================
 * 3. THE MECHANIC'S TWO TAPS
 * ===================================================================================================== */

test('exactly ONE --accent-filled button exists on a mechanic\'s card, and it is the one next step', () => {
  const l = asRole('u-m1');
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, me: U[2] }));
  const primaries = (html.match(/class="[^"]*btn-primary/g) || []).length;
  assert.strictEqual(primaries, 1, 'a mechanic sees ' + primaries + ' orange buttons, not one');
  assert(/data-act="jobStart"/.test(html));
  assert(/I have started/.test(html));
  // It is above everything: the slot is the first thing after the freshness line.
  const iSlot = html.indexOf('data-act="jobStart"');
  assert(iSlot < html.indexOf('Brake overhaul'), 'the one next step is below the fault — they have to scroll');
});

test('"I am done" does not exist until startAt is set, and then "I have started" does not', () => {
  const a = asRole('u-m1');
  const open = a.win.Jobcard.render(model(a, { params: { id: 'j-mine' }, me: U[2] }));
  assert(/data-act="jobStart"/.test(open) && !/data-act="jobDone"/.test(open),
    'a mechanic was shown two buttons and asked to choose');
  const b = asRole('u-m1', { cards: [card({ startAt: NOW - 2 * HOUR })] });
  const started = b.win.Jobcard.render(model(b, { params: { id: 'j-mine' }, me: U[2] }));
  assert(/data-act="jobDone"/.test(started) && !/data-act="jobStart"/.test(started));
  assert.strictEqual((started.match(/class="[^"]*btn-primary/g) || []).length, 1);
});

test('the tap stamps startAt, leaves status alone, and touches nothing else', async () => {
  const l = asRole('u-m1');
  const before = l.db._row('j-mine');
  const after = await l.win.Jobcard.stamp('startAt', 'j-mine');
  assert(typeof after.startAt === 'number' && after.startAt > 0, 'startAt was not stamped');
  assert.strictEqual(after.status, before.status, '"I am done" and "I have started" must not set status');
  const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
  assert.deepEqual(changed.sort(), ['startAt', 'updatedAt'], 'the tap wrote more than its one field: ' + changed.join(', '));
});

test('"I am done" does not set status either — done is a close, and a close is not a mechanic\'s', async () => {
  const l = asRole('u-m1', { cards: [card({ startAt: NOW - 2 * HOUR })] });
  const after = await l.win.Jobcard.stamp('completeAt', 'j-mine');
  assert(typeof after.completeAt === 'number');
  assert.strictEqual(after.status, 'open', 'completeAt set status: the server would refuse that push');
  assert.strictEqual(after.closedBy, null);
});

test('the handler returns early when the field is already set, so the second tap of a double-tap writes nothing', async () => {
  const l = asRole('u-m1', { cards: [card({ startAt: NOW - 2 * HOUR })] });
  const r = await l.win.Jobcard.stamp('startAt', 'j-mine');
  assert.strictEqual(r, null, 'a second tap on a stamped field wrote again');
  assert.strictEqual(l.db.puts.length, 0, 'the record was written twice on a double tap');
});

test('after the tap the slot is an UNPRESSABLE row that names the time and who fixes it', () => {
  const { win } = load({});
  const row = win.Jobcard.stampedRow('startAt', card({ startAt: NOW }));
  assert(/^<div class="v2row/.test(row), 'the replacement is still a button: a double tap can write again');
  assert(!/<button/.test(row) && !/data-act=/.test(row), 'the replacement carries an action');
  assert(!/tabindex="0"/.test(row), 'the replacement is in the tab order');
  assert(/Started \d\d:\d\d/.test(row), 'the stamped row does not name the time: ' + row);
  assert(/Saved on this phone\. Tell the supervisor if the time is wrong\./.test(row),
    'the copy that names who fixes a mis-tap is missing — there is no undo, so this is the only route');
});

test('there is no undo: a mechanic gets no correction control on any of the four times', () => {
  const l = asRole('u-m1', { cards: [card({ startAt: NOW - 2 * HOUR, completeAt: NOW - HOUR })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, me: U[2] }));
  assert(!/data-act="jobTime"/.test(html), 'a mechanic was given a "Change" on a time');
  assert(!/data-act="jobUndo"/.test(html), 'an undo was invented');
  assert(!/>Change</.test(html));
});

test('a mechanic sees only their nine blocks: no gate, no close, no verify, no odometer, no delete, no vendor', () => {
  const l = asRole('u-m1', { cards: [card({ externalVendor: 'Sharma Auto Electric', externalCost: 2100,
                                             odometer: 48210 })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, me: U[2] }));
  for (const act of ['jobClose', 'jobVerify', 'jobOdo', 'jobDelete', 'jobMove', 'jobPass'])
    assert(!new RegExp('data-act="' + act + '"').test(html), act + ' was drawn on a mechanic\'s card');
  assert(!/Sharma Auto Electric/.test(html), 'the vendor block was drawn for a mechanic');
  assert(!/48,210/.test(html), 'the odometer was drawn for a mechanic');
  assert(!/Odometer/.test(html), 'the odometer block was drawn for a mechanic');
  assert(!/To close:/.test(html), 'the close gate was drawn for somebody who cannot close');
  assert(!/No old parts returned|Old parts returned/.test(html), 'the core-return block was drawn for a mechanic');
  assert(!/jc-actions/.test(html), 'block 14 was drawn for a mechanic, who holds none of it');
  assert(/data-act="jobRequest"/.test(html), 'the mechanic\'s one sheet control, "I need a part", is missing');
  // …and the nine they DO see are all there.
  for (const must of ['jc-id', 'jc-fresh', 'jc-next', 'Brake overhaul', 'Who is on it',
    'The four times', 'Parts, as of', 'Part requests', 'class="photos"'])
    assert(html.indexOf(must) > 0, 'a mechanic lost a block they need: ' + must);
});

test('a mechanic who is not on the crew gets no tap at all, even on a card they can see', () => {
  /* A supervisor's own card: they are the reader, so the mechanic rows do not
   * apply and the slot must not offer a write only a crew member may make. */
  const l = asRole('u-sup');
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(!/data-act="jobStart"/.test(html), 'a supervisor was offered the mechanic\'s tap');
});

/* =====================================================================================================
 * 4. THE CLOSE GATE
 * ===================================================================================================== */

test('Jobcard.gateReady mirrors the server\'s _has_proof exactly, vendor case included', () => {
  const { win } = load({});
  const g = win.Jobcard.gateReady;
  assert.strictEqual(g(card()), false, 'no photos is not ready');
  assert.strictEqual(g(card({ beforePhotos: [1, 2] })), false, 'before only is not ready');
  assert.strictEqual(g(card({ afterPhotos: [1, 2] })), false, 'after only is not ready');
  assert.strictEqual(g(card({ beforePhotos: [1, 2], afterPhotos: [1, 2] })), true);
  // Two each is THIS document's number and it is what the gate line promises.
  assert.strictEqual(g(card({ beforePhotos: [1], afterPhotos: [1] })), false,
    'one each was accepted after the line promised two');
  /* An OUTSIDE card's gate is the vendor's bill (owner's decision 1), and ONE before photo no longer stands
   * in for it: that was the loophole this feature closes. The bill on the card, or a typed reason, opens it. */
  assert.strictEqual(g(card({ externalVendor: 'Sharma', beforePhotos: [1] })), false,
    'one before photo still satisfies an outside card');
  assert.strictEqual(g(card({ externalVendor: 'Sharma', beforePhotos: [1, 2], afterPhotos: [1, 2] })), false,
    'two and two satisfied an outside card with no bill');
  assert.strictEqual(g(card({ externalVendor: 'Sharma' })), false);
  assert.strictEqual(g(card({ externalVendor: 'Sharma', billPhotos: ['/uploads/a'] })), true);
  assert.strictEqual(g(card({ externalVendor: 'Sharma', closeNoBillReason: 'vendor lost it' })), true);
  assert.strictEqual(g(card({ outside: true, outsideCity: 'Jaipur' })), false, 'an away card with no vendor is outside too');
});

test('the gate is visible from the top: block 4 sits above the fault, the times and the photos', () => {
  const l = asRole('u-sup');
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  const gate = html.indexOf('To close: 2 photos before, 2 after');
  assert(gate > 0, 'the close gate is not drawn');
  assert(gate < html.indexOf('Brake overhaul'), 'the gate is below the fault');
  assert(gate < html.indexOf('The four times'), 'the gate is below the times');
  assert(gate < html.indexOf('class="photos"'), 'the gate is below the photo block — discovered at the bottom');
  /* And it is OUTSIDE the two-column region, not merely first inside a column:
   * at desk the columns are what a reader scrolls, so a gate at the top of one
   * of them is still something to be discovered. "Visible from the top of the
   * card" has to hold at both densities from one piece of markup. */
  assert(gate < html.indexOf('class="jc-cols"'),
    'the gate is inside a column, so at desk it is below the top of the card');
  assert(/None taken yet\. A vendor bill can stand in for them\./.test(html));
});

test('the gate line counts what is still needed, and goes to "Ready to close" only when it is met', () => {
  const a = asRole('u-sup', { cards: [card({ beforePhotos: [1, 2] })] });
  assert(/2 before taken, 2 after still needed\./.test(
    a.win.Jobcard.render(model(a, { params: { id: 'j-mine' } }))));
  const b = asRole('u-sup', { cards: [card({ beforePhotos: [1, 2], afterPhotos: [1, 2] })] });
  const html = b.win.Jobcard.render(model(b, { params: { id: 'j-mine' } }));
  assert(/Ready to close/.test(html));
  assert(/2 before, 2 after\. The photos are on the card\./.test(html));
});

test('"Close this card" is present and aria-disabled while the gate is short, and absent without the role', () => {
  const short = asRole('u-sup');
  const h1 = short.win.Jobcard.render(model(short, { params: { id: 'j-mine' } }));
  const btn = /<button[^>]*data-act="jobClose"[^>]*>/.exec(h1);
  assert(btn, 'the close button is absent while the gate is short: the person holds the capability');
  assert(/aria-disabled="true"/.test(btn[0]), 'the close button is live one photo away from the gate');
  const no = asRole('u-store');
  assert(!/data-act="jobClose"/.test(no.win.Jobcard.render(model(no, { params: { id: 'j-mine' } }))),
    'a storekeeper was offered the close the server refuses');
});

test('closing is refused client-side when the gate is short — the 36e7eee shape, before the push', async () => {
  const l = asRole('u-sup');
  assert.strictEqual(await l.win.Jobcard.close('j-mine', { id: 'u-sup', role: 'supervisor' }), null);
  assert.strictEqual(l.db.puts.length, 0);
  const ok = asRole('u-sup', { cards: [card({ beforePhotos: [1, 2], afterPhotos: [1, 2] })] });
  const after = await ok.win.Jobcard.close('j-mine', { id: 'u-sup', role: 'supervisor' });
  assert.strictEqual(after.status, 'done');
  assert(typeof after.closedAt === 'number');
  const mech = asRole('u-m1');
  assert.strictEqual(await mech.win.Jobcard.close('j-mine', { id: 'u-m1', role: 'mechanic' }), null,
    'a mechanic closed a card: the phone writes done and the server then refuses');
});

/* =====================================================================================================
 * 5. NO FOUR-FIELD TIME FORM, AND NO FIELD INSIDE A PRESSABLE ROW
 * ===================================================================================================== */

test('no element on the Job card is a group of four time inputs — and the sheet holds exactly one', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: null, startAt: null, completeAt: null, outAt: null })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  const times = (html.match(/type="time"/g) || []).length;
  assert.strictEqual(times, 0, 'the card itself holds ' + times + ' time inputs: that is the forbidden form');
  /* The only <input> in the card body is the photo capture's file input, and it
   * is inside a label.photo-add — which is why the delegated listener's early
   * return names `label` as well as `input`. Every other field on this screen
   * is in a sheet. */
  const inputs = html.match(/<input[^>]*>/g) || [];
  assert.strictEqual(inputs.filter((i) => !/type="file"/.test(i)).length, 0,
    'the card body holds a field: every field on this screen belongs in a sheet');
  const sheet = l.win.Jobcard.timeSheet('startAt', card());
  assert.strictEqual((sheet.match(/type="time"/g) || []).length, 1, 'one time, one sheet, one field');
});

/* "Day" with nothing after it (STAGE-1-CHECK.md, smaller things; round 2's list). A card with no enter time and no
 * job date drew "Day" and an empty space on the time sheet, while the save put the time on TODAY (saveTime's
 * `c.jobDate || dayOf(c.enterAt || Date.now())`). The sheet names the day the time will be saved against. */
test('the time sheet names the day the time goes on, also on a card with no enter time yet', () => {
  const l = asRole('u-sup');
  const iso = (ms) => { const d = new Date(ms); const p = (n) => (n < 10 ? '0' : '') + n; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); };
  const dayLine = (s) => { const m = /<p class="jc-note">([^<]*)<\/p>/.exec(s); return m ? m[1] : null; };
  const none = l.win.Jobcard.timeSheet('enterAt', card({ enterAt: null }));
  assert.strictEqual(dayLine(none), 'Day ' + iso(Date.now()), 'a card with no enter time: the sheet says ' + JSON.stringify(dayLine(none)));
  const entered = l.win.Jobcard.timeSheet('startAt', card({ enterAt: NOW - 30 * 3600000 }));
  assert.strictEqual(dayLine(entered), 'Day ' + iso(NOW - 30 * 3600000), 'a card with an enter time: ' + JSON.stringify(dayLine(entered)));
});

test('a row that holds a field is div.v2row, never button.v2row — the shelf-count shape', () => {
  const l = asRole('u-sup');
  const sheets = [l.win.Jobcard.timeSheet('enterAt', card()), l.win.Jobcard.odoSheet(card(), 48210),
                  l.win.Jobcard.requestSheet(card(), [{ id: 'p1', name: 'Brake shoe set' }])];
  for (const s of sheets) {
    assert(!/<button class="v2row[\s\S]*<input/.test(s), 'a field sits inside a pressable row');
    assert(!/<a class="v2row[\s\S]*<input/.test(s));
  }
});

test('the ONE delegated listener returns early on a field BEFORE it reads [data-act], so the route is stable', () => {
  const l = asRole('u-sup');
  const handler = l.win.Jobcard.mount();
  assert.strictEqual(typeof handler, 'function', 'mount() installed no handler');
  assert.strictEqual(l.win.Jobcard.mount(), handler, 'mount() installs a second listener when called twice');
  l.win.S.route = 'jobcard';
  let prevented = false;
  // A field that ALSO answers [data-act]: the early return is the only thing
  // between the storekeeper and being thrown off the screen mid-count.
  handler({ target: target({ field: true, attrs: { 'data-act': 'jobClose', 'data-nav': 'jobs' } }),
            preventDefault: function () { prevented = true; } });
  assert.strictEqual(l.win.S.route, 'jobcard', 'tapping a field changed the route');
  assert.strictEqual(prevented, false, 'the handler claimed a click on a field');
  assert.strictEqual(l.db.puts.length, 0, 'tapping a field wrote a record');
});

test('…and the same early return is on Jobs, which carries the new-card sheet\'s odometer', () => {
  const l = asRole('u-sup');
  const handler = l.win.Jobs.mount();
  assert.strictEqual(typeof handler, 'function');
  l.win.S.route = 'jobs';
  handler({ target: target({ field: true, attrs: { 'data-nav': 'jobcard', 'data-act': 'jobNew' } }),
            preventDefault: function () {} });
  assert.strictEqual(l.win.S.route, 'jobs', 'tapping a field on Jobs changed the route');
  const src = stripComments(read(V2('screens', 'jobs.js')));
  for (const f of ['jobs.js', 'jobcard.js']) {
    const s = stripComments(read(V2('screens', f)));
    const early = s.indexOf("closest('input, select, textarea, label, .num')");
    const act = s.indexOf("closest('[data-act]')");
    assert(early > 0, f + ' does not hold the exact early-return selector');
    assert(act > 0, f + ' never looks up [data-act], so the order below proves nothing');
    assert(early < act, f + ' reads [data-act] before the early return');
  }
  assert(src.length > 0);
});

/* =====================================================================================================
 * 6. THE LIST, THE FIGURES AND THE STATES
 * ===================================================================================================== */

test('no `at` on a figure inside a row: the list states its freshness once, in its header', () => {
  const l = asRole('u-sup', { cards: [card(), theirs(), card({ id: 'j3', enterAt: NOW - 60 * HOUR })] });
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  const rows = html.slice(html.indexOf('<button class="v2row'));
  assert(!/figure-note/.test(rows), 'a figure inside a row carries an age: that triples the row height');
  // The header says it once.
  assert((html.match(/figure-note/g) || []).length <= 1, 'the freshness is stated more than once');
});

test('unknown and zero are different figures: a card with no enterAt is a dash and says so', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: null })] });
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  assert(/data-state="unknown"/.test(html), 'an unknown standing time was formatted into a number');
  assert(/Enter time not recorded/.test(html));
  assert(!/>0 h</.test(html), 'an unknown enter time was drawn as zero hours');
});

test('a card with no enterAt sorts to the END of the Open list, flagged', () => {
  const l = asRole('u-sup', { cards: [card({ id: 'jA', enterAt: null }), card({ id: 'jB', enterAt: NOW - 2 * HOUR }),
                                      card({ id: 'jC', enterAt: NOW - 20 * HOUR })] });
  const q = l.win.Jobs.model(model(l, { route: 'jobs', params: null }));
  assert.deepEqual(q.rows.map((r) => r.id), ['jC', 'jB', 'jA'], 'oldest first, nulls last');
});

test('the lead mark is coloured by state and nothing else: bad over 48 h, warn under, dim once started', () => {
  const l = asRole('u-sup', { cards: [card({ id: 'jOld', enterAt: NOW - 60 * HOUR }),
                                      card({ id: 'jNew', enterAt: NOW - 20 * HOUR }),
                                      card({ id: 'jRun', enterAt: NOW - 60 * HOUR, startAt: NOW - HOUR })] });
  const q = l.win.Jobs.model(model(l, { route: 'jobs', params: null }));
  const by = {};
  q.rows.forEach((r) => { by[r.id] = r; });
  assert.strictEqual(by.jOld.tone, 'bad');
  assert.strictEqual(by.jNew.tone, 'warn');
  assert.strictEqual(by.jRun.tone, 'dim', 'a started card still shouts');
});

test('idle reads in hours under 48 and in days over, so a number is never "72 h"', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: NOW - 72 * HOUR })] });
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  assert(!/72 h/.test(html), 'the idle figure read 72 h');
  assert(/\d+ d/.test(html), 'over 48 hours the figure must read in days');
});

test('loading draws the title, the freshness line, New job and the strip from no data — and a skeleton list', () => {
  const l = asRole('u-sup');
  const m = model(l, { route: 'jobs', params: null });
  m.cache.jobcards = undefined;                   // not loaded: not the same thing as none
  const html = l.win.Jobs.render(m);
  assert(/role="tablist"/.test(html), 'the filter strip waits for data: losing it strands the reader');
  assert(/data-act="jobNew"/.test(html), 'New job card waits for data');
  assert(/aria-busy="true"/.test(html), 'no skeleton');
  assert(!/state empty/.test(html), 'an unloaded list drew emptyState: "I asked and there are none" is a lie here');
});

test('empty is named per filter, and a mechanic\'s own empty list says who puts a card on it', () => {
  const l = asRole('u-sup', { cards: [] });
  const h = l.win.Jobs.render(model(l, { route: 'jobs', params: null, cards: [] }));
  assert(/Nothing standing in the yard/.test(h) && /Every bus is on the road\./.test(h));
  const m = asRole('u-m1', { cards: [theirs()] });
  const hm = m.win.Jobs.render(model(m, { route: 'jobs', params: null, me: U[2], cards: [theirs()] }));
  assert(/No cards for you/.test(hm));
  assert(/The supervisor will put your name on one\./.test(hm));
});

test('over the cap the list draws 200 oldest-first and ends with the cap line, at yard', () => {
  const many = [];
  for (let i = 0; i < 341; i++) many.push(card({ id: 'jm' + i, enterAt: NOW - (i + 1) * 60000 }));
  const l = asRole('u-sup', { cards: many });
  const m = model(l, { route: 'jobs', params: null, cards: many });
  const q = l.win.Jobs.model(m);
  assert.strictEqual(q.rows.length, 200, 'the yard cap is 200');
  assert.strictEqual(q.total, 341);
  const html = l.win.Jobs.render(m);
  assert.strictEqual((html.match(/<button class="v2row/g) || []).length, 200);
  assert(/200 of 341 shown, oldest first\. Use a filter to narrow this\./.test(html));
});

test('the whole list is ONE string and ONE insert: the screen returns markup, it appends no rows', () => {
  const src = stripComments(read(V2('screens', 'jobs.js'))) + stripComments(read(V2('screens', 'jobcard.js')));
  assert(!/appendChild/.test(src), 'a row is appended per row: that is the 277 ms shape');
  assert(!/offsetHeight|getBoundingClientRect|getComputedStyle/.test(src), 'something measures a row');
});

test('New job card is absent without addJob — the storekeeper the server would let through', () => {
  const l = asRole('u-store');
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  assert(!/data-act="jobNew"/.test(html), 'the client is the only thing stopping a storekeeper creating a card');
  const s = asRole('u-sup');
  assert(/data-act="jobNew"/.test(s.win.Jobs.render(model(s, { route: 'jobs', params: null }))));
});

test('offline keeps the rows and changes only their age; it never replaces a real local list', () => {
  const l = asRole('u-sup');
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null, offline: true }));
  assert(/j-mine/.test(html), 'offline threw away rows that are real');
  assert(/No connection since/.test(html));
  assert(!/state-offline/.test(html), 'offlineState replaced a list that has local data');
  const none = asRole('u-sup', { cards: [] });
  const h2 = none.win.Jobs.render(model(none, { route: 'jobs', params: null, offline: true, cards: [] }));
  assert(/state-offline/.test(h2), 'offline with no local data at all must say so');
});

/* The AGGREGATE is marked stale while the device is still filling; a row's own
 * standing time is not, and that is the deliberate reading of two rules that
 * collide. figure()'s note is added whenever `stale` is passed, so marking every
 * row stale would put a .figure-note in every row — the exact thing foundation
 * 2.3 rule 4 forbids, for the exact reason it forbids it. A per-record reading
 * is not made uncertain by a short replica; a COUNT over those records is. */
test('with an incomplete replica the standing COUNT is stale and no row gains a figure-note', () => {
  const l = asRole('u-sup');
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: null, complete: false }));
  assert(/data-state="stale"/.test(html), 'the aggregate count is drawn as final over half a replica');
  const rows = html.slice(html.indexOf('<button class="v2row'));
  assert(!/figure-note/.test(rows), 'every row grew an age note, which triples the row height');
});

/* =====================================================================================================
 * 7. THE FOUR TIMES AND THE GAPS
 * ===================================================================================================== */

test('a missing time is a pressable row with one sheet behind it, not an empty field', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: null })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Enter time — not recorded/.test(html));
  assert(/Tap to add it/.test(html));
  assert(/data-act="jobTime" data-field="enterAt"/.test(html), 'the missing time opens no sheet');
});

test('the gap is the information: wait, worked and stood are words, and an uncomputable gap says so', () => {
  const l = asRole('u-sup', { cards: [card({ enterAt: NOW - 8 * HOUR, startAt: NOW - 5 * HOUR,
                                             completeAt: NOW - 1 * HOUR, outAt: NOW - 30 * 60000 })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Waited 3 h 0 m before work started/.test(html), html.slice(0, 0) + 'the wait gap is wrong or missing');
  assert(/Worked 4 h 0 m/.test(html));
  assert(/Stood 30 m after the work was done/.test(html));
  const noEnter = asRole('u-sup', { cards: [card({ enterAt: null, startAt: NOW - 2 * HOUR })] });
  assert(/Enter time not recorded, so the wait is unknown/.test(
    noEnter.win.Jobcard.render(model(noEnter, { params: { id: 'j-mine' } }))));
});

test('a negative gap is a finding in words, not a reorder and not a refusal to draw', () => {
  const l = asRole('u-sup', { cards: [card({ startAt: NOW - HOUR, completeAt: NOW - 3 * HOUR }) ] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Finished before it started — one of these times is wrong\./.test(html));
  assert(/Work finished/.test(html), 'the row stopped drawing');
});

/* =====================================================================================================
 * 8. THE ODOMETER, THE PARTS AND THE VENDOR BLOCK
 * ===================================================================================================== */

/* CHANGED ON PURPOSE, round 8 (29 Nov 2026), item 2 (round8-old-app-features-ux.md section 2). This held "a real 0 is
 * '0 km' and 'Odometer is broken'". A 0 is what the old app writes for a card made with no reading (the audit's [HAND]
 * check: "0 km · Odometer is broken" on a bus whose odometer works), so a 0 is no reading now, the dash and "Not read
 * yet" as for none; and "Odometer is broken" is the BUS's mark, never a reading. Both halves are held here, each with
 * the other's case, so neither rule can stand in for the other. */
test('an unknown odometer and a 0 are a dash and "Not read yet"; "Odometer is broken" is the bus\'s mark, not a reading', () => {
  const a = asRole('u-sup', { cards: [card({ odometer: null })] });
  const h1 = a.win.Jobcard.render(model(a, { params: { id: 'j-mine' } }));
  assert(/Not read yet/.test(h1));
  assert(/data-state="unknown"/.test(h1));
  const b = asRole('u-sup', { cards: [card({ odometer: 0 })] });
  const h2 = b.win.Jobcard.render(model(b, { params: { id: 'j-mine' } }));
  assert(/Not read yet/.test(h2) && /data-state="unknown"/.test(h2), 'a 0 the old app wrote for no reading was drawn as a reading');
  assert(!/Odometer is broken/.test(h2), 'a 0 on a bus that is not marked said "Odometer is broken"');
  assert(!/>0 km</.test(h2), 'a 0 was drawn as "0 km"');
  const c = asRole('u-sup', { cards: [card({ odometer: 48210 })] });
  const m3 = model(c, { params: { id: 'j-mine' } });
  m3.cache.buses = B.map((x) => x.id === 'b1' ? Object.assign({}, x, { odoBroken: true, odoBrokenAt: NOW - 3 * DAY }) : x);
  const h3 = c.win.Jobcard.render(m3);
  assert(/Odometer is broken/.test(h3), 'a card on a bus marked broken did not say so');
  const d = asRole('u-sup', { cards: [card({ odometer: 48210 })] });
  assert(!/Odometer is broken/.test(d.win.Jobcard.render(model(d, { params: { id: 'j-mine' } }))), 'an unmarked bus said "Odometer is broken"');
});

test('the odometer sheet is never pre-filled with 0, and refuses a reading below the last one by naming it', () => {
  const { win } = load({});
  const sheet = win.Jobcard.odoSheet(card({ odometer: null }), 48210);
  assert(!/value="0"/.test(sheet), 'a default 0 is a wrong reading nobody typed');
  assert.strictEqual(win.Jobcard.odoError(48210, 48210), null, 'the same reading is not backwards');
  assert.strictEqual(win.Jobcard.odoError(50000, null), null, 'with no last reading there is nothing to refuse');
  const msg = win.Jobcard.odoError(48209, 48210);
  assert(msg && /48,210/.test(msg), 'the refusal does not name the last reading: ' + msg);
  assert(/Lower than the last reading/.test(msg));
  assert.strictEqual(win.Jobcard.odoError(48211, 48210), null);
});

test('the odometer is DISABLED on a verified card and ABSENT for a mechanic — two different sentences', () => {
  const v = asRole('u-sup', { cards: [Object.assign(closedBy('u-own'), { status: 'verified',
    verifiedBy: 'u-sup', verifiedAt: NOW, odometer: 48210 })] });
  const hv = v.win.Jobcard.render(model(v, { params: { id: 'j-mine' } }));
  const btn = /<button[^>]*data-act="jobOdo"[^>]*>/.exec(hv);
  assert(btn, 'the odometer control vanished on a verified card: "not for you" is the wrong sentence');
  assert(/aria-disabled="true"/.test(btn[0]), 'the frozen odometer is still live');
});

test('a part row opens the ledger behind it and says the ledger is what it is counted from', () => {
  const l = asRole('u-sup', { cards: [card({ partsUsed: [{ partId: 'p1', qty: 2, cost: 3400 }] })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Brake shoe set x2/.test(html));
  assert(/₹3,400/.test(html), 'the cost is not rupees-prefixed');
  assert(/data-act="jobLedger"/.test(html));
  const sheet = l.win.Jobcard.ledgerSheet({ partId: 'p1', qty: 2, cost: 3400 }, card(),
    [{ partId: 'p1', jobId: 'j-mine', qty: 2, cost: 3400, by: 'u-store', at: NOW }], [{ id: 'p1', name: 'Brake shoe set' }]);
  assert(/The store\u2019s ledger is what this is counted from\./.test(sheet));
});

test('the parts block carries its own age, because it is the one field the server merges', () => {
  const l = asRole('u-sup', { cards: [card({ partsUsed: [{ partId: 'p1', qty: 2, cost: 3400 }] })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(/Parts, as of /.test(html), 'the one block that can change under the reader does not say when it was read');
});

test('the vendor block and its gate pass are absent without outsideJob, and present with it', () => {
  /* A pass row needs a pass: the block lists the card's gatepasses (jobId === card.id), which is what the
   * old `gatePassNo` button stood in for. The fixture now carries one, and the card's pointer fields name it
   * the way Passes.issueWrite leaves them. */
  const GP = [{ id: 'gp-1', no: 'OJ-261109-AB12', jobId: 'j-mine', busId: 'b1', status: 'out', vendorName: 'Sharma Auto Electric',
                unitName: 'Alternator', unitSerial: 'ALT-77120', issuedAt: NOW - 3 * 86400000 }];
  const withV = (role) => asRole(role, { cards: [card({ externalVendor: 'Sharma Auto Electric',
                                                        externalCost: 2100, gatePassNo: 'OJ-261109-AB12', gatePassId: 'gp-1' })] });
  const sup = withV('u-sup');
  const h = sup.win.Jobcard.render(model(sup, { params: { id: 'j-mine' }, cache: { gatepasses: GP } }));
  assert(/Sharma Auto Electric/.test(h));
  assert(/data-act="jobPass"/.test(h));
  assert(/OJ-261109-AB12/.test(h));
  const st = withV('u-store');
  const hs = st.win.Jobcard.render(model(st, { params: { id: 'j-mine' }, cache: { gatepasses: GP } }));
  assert(!/data-act="jobPass"/.test(hs), 'the gate pass was reachable without outsideJob — 02 6.1 rows 5 and 6');
  assert(!/Sharma Auto Electric/.test(hs));
});

/* =====================================================================================================
 * 9. PHOTOS
 * ===================================================================================================== */

test('empty photos is the requirement in words plus the capture control, never emptyState', () => {
  const l = asRole('u-sup');
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  const block = html.slice(html.indexOf('class="photos"') - 400);
  assert(/Two photos before, two after\. Needed to close this card\./.test(block));
  assert(/photo-add/.test(block), 'the capture control is missing: the gate is the content');
  assert(!/state empty/.test(block), 'emptyState was drawn for a block whose emptiness is a requirement');
});

test('capture is absent on a closed card and absent for a mechanic; the tiles stay', () => {
  const closed = asRole('u-sup', { cards: [closedBy('u-own')] });
  const hc = closed.win.Jobcard.render(model(closed, { params: { id: 'j-mine' } }));
  assert(!/photo-add/.test(hc), 'photos can still be added after the close');
  assert(/Photos are fixed once the card is closed\./.test(hc));
  assert(/class="photo"/.test(hc), 'the tiles went with the capture cell');
  const mech = asRole('u-m1', { cards: [card({ beforePhotos: [{ url: 'u1' }] })] });
  const hm = mech.win.Jobcard.render(model(mech, { params: { id: 'j-mine' }, me: U[2] }));
  assert(!/photo-add/.test(hm), 'a mechanic was given a capture control they may not use');
  assert(/class="photo"/.test(hm), 'a mechanic lost the before photos, which is often what they need');
});

test('a photo URL never leaves the image element: no anchor, no copy, no download', () => {
  const l = asRole('u-sup', { cards: [card({ beforePhotos: [{ url: 'https://x/u1.jpg' }] })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  assert(!/<a[^>]+https:\/\/x/.test(html), 'an upload URL was put in an anchor');
  assert(!/download/.test(html));
  assert(/referrerpolicy="no-referrer"/.test(html));
});

/* =====================================================================================================
 * 10. THE ISSUE SHEET, AND THE d738a6e RULE
 * ===================================================================================================== */

/* [E] d738a6e: the issue sheet must never open with a job pre-selected from a
 * list. Issuing is Store's (#6) flow — the ledger, then the stock, then
 * partsUsed, in that order, and this screen owns none of the three — so slot 3
 * HANDS OVER, and what must be checked here is that the handover carries THIS
 * card rather than sending the storekeeper to a list to pick one. */
test('the storekeeper\'s one next step carries THIS card and never a list to pick from', () => {
  const l = asRole('u-store', { cards: [card({ partRequests: [{ partId: 'p1', qty: 2,
                                                                status: 'requested', at: NOW }] })] });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }));
  const ctl = /<button[^>]*data-act="jobIssue"[^>]*>/.exec(html);
  assert(ctl, 'the store has no next step on a card with a part waiting');
  assert(/data-card="j-mine"/.test(ctl[0]), 'the handover does not name the card it came from');
  assert(!/<select/.test(html), 'a select on the card body is a list to pick a job from');
  assert.strictEqual(typeof l.win.Jobcard.issueSheet, 'undefined',
    'this screen builds an issue sheet it does not own the write for');
});

/* CHANGED ON PURPOSE, round 5 (27 Nov 2026): this held the bus to a <select> whose first option is a disabled prompt,
 * and read the markup only -- which is how it missed the browser's rule: a disabled prompt with no `selected` leaves
 * the FIRST BUS chosen (audit D4; jobcard.js:1594 states the rule). The bus is the type-to-search picker now (order
 * item 2), which opens with nothing chosen; the one `selected` left is the priority's Medium, which create() assumed. */
test('the new-card sheet pre-selects no bus, and its odometer is empty', () => {
  const l = asRole('u-sup');
  const sheet = l.win.Jobs.newSheet(B, U);
  assert(!/data-field="busId"/.test(sheet), 'the bus is still a drop-down');
  assert(/data-picker="jbBus" data-value=""/.test(sheet), 'the bus is not the picker, opened with nothing chosen');
  assert.deepStrictEqual(sheet.match(/<option[^>]*selected[^>]*>/g), ['<option value="medium" selected>'], 'something other than Medium priority was pre-selected');
  assert(!/value="0"/.test(sheet), 'the odometer was pre-filled with 0');
  assert.strictEqual((sheet.match(/type="time"/g) || []).length, 0);
});

/* =====================================================================================================
 * 10b. WORKLOAD, THE MOVE, THE CREW AND THE DELETE
 * ===================================================================================================== */

/* AWAY IS WHERE THE BUS IS, NOT WHO DID THE WORK.
 *
 * `jobs.js`'s `away()` tested `externalVendor` -- the vendor's NAME -- and `matches()` uses it to
 * take cards OUT of Open. So the tab was wrong in both directions at once, and the Open board was
 * wrong with it:
 *   - a bus in our own bay with a vendor's name typed on its card vanished from Open;
 *   - a bus actually away, with no vendor name typed yet, never reached Away.
 * v1's test is `!!(j && j.outside)` (app.js:2927) and `v2-ux.md:628` had already decided the away
 * tick "gets its own state". One case for each direction, because a fix that only moves the error
 * from one tab to the other passes a check that tests one of them.
 */
test('Away is the bus being elsewhere, not a vendor name: each tab holds the right card, and Open keeps the yard', () => {
  const inYard = card({ id: 'j-yard', busId: 'b1', externalVendor: 'Sharma Auto Electric', outside: false });
  const elsewhere = card({ id: 'j-away', busId: 'b2', externalVendor: '', outside: true, outsideCity: 'Jaipur' });
  const l = asRole('u-sup', { cards: [inYard, elsewhere] });

  l.win.Jobs.filter('away');
  const away = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  assert(/j-away/.test(away), 'a bus that IS away is missing from Away: a vendor name is not a location');
  assert(!/j-yard/.test(away), 'a bus in our own bay was put in Away because a vendor was named on it');

  l.win.Jobs.filter('open');
  const open = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  assert(/j-yard/.test(open), 'a bus standing in the yard fell off Open because a vendor was named on it');
  assert(!/j-away/.test(open), 'a bus away in another town is still counted as standing in the yard');
});

test('Mechanic workload is its numbers side by side, never one score, and at desk it is a table', () => {
  const l = asRole('u-sup', { cards: [card({ outAt: NOW, enterAt: NOW - 2 * 86400000 }), theirs()] });
  l.win.Jobs.filter('workload');
  const yard = l.win.Jobs.render(model(l, { route: 'jobs', params: null }));
  // Three numbers, side by side, never folded into one.
  assert(/\d+ open \u00b7 \d+ rework \u00b7 (\d+|\u2014) days average turnaround/.test(yard),
    'the workload row does not keep its three numbers apart: ' + yard.slice(0, 0));
  const desk = l.win.Jobs.render(model(l, { route: 'jobs', params: null, density: 'desk' }));
  assert(/<table class="table jb-work">/.test(desk), 'at desk the workload is not a table');
  const figs = (desk.match(/class="fig"/g) || []).length;
  /* Four numbers per mechanic now, each its own column, never blended into one score: open, away for repair, rework,
   * days (round 8's branch, the audit's early look at 02c4504: his cards away for repair were counted in "open" and
   * were not in the list it opens, so they are a column of their own). Checked as four per row plus four heads: with
   * two mechanics four columns make 12, which the old "% 3" also passed. */
  const rowsN = (desk.match(/<tr class="jb-work-r"/g) || []).length;
  assert(rowsN >= 2 && figs === 4 * (rowsN + 1),
    'the table does not right-align exactly four numbers per mechanic plus its four heads: ' + figs + ' for ' + rowsN + ' rows');
  l.win.Jobs.filter('open');
});

/* CHANGED ON PURPOSE, round 8 (29 Nov 2026), item 1 (round8-old-app-features-ux.md section 1; it replaces the line
 * on the Move button in screens-work.md and widens DECISIONS.md section 23 ruling 2). This held "the owner only, a
 * signed-off card only", and so the case the owner asked about on 5 Oct -- "by mistake the supervisor put the wrong
 * bus" on a fresh card -- could be put right by nobody. Now, as the old app: not signed off, the owner and the
 * supervisor; signed off, the owner alone. The store and a mechanic are never offered it (the server would let them
 * on an open card; that is permission policy, the owner's call). Every case of both halves is held. */
test('"Change the bus": the owner and the supervisor before sign-off, the owner alone after, and nobody else', () => {
  const verified = () => Object.assign(closedBy('u-sup'), { status: 'verified', verifiedBy: 'u-own', verifiedAt: NOW });
  const offered = (who, c) => { const l = asRole(who, { cards: [c] }); return /data-act="jobMove"/.test(l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }))); };
  assert(offered('u-own', verified()), 'the owner was not offered a move on a signed-off card');
  assert(!offered('u-sup', verified()), 'a supervisor was offered a move on a signed-off card: the server refuses it');
  assert(offered('u-own', card()), 'the owner was not offered a move on an open card');
  assert(offered('u-sup', card()), 'the supervisor was not offered a move on an open card -- the owner\'s 5 Oct case');
  assert(offered('u-sup', closedBy('u-m1')), 'the supervisor was not offered a move on a closed card waiting for sign-off');
  assert(!offered('u-store', card()), 'the store was offered a move');
  assert(!offered('u-m1', card()), 'a mechanic was offered a move');
  const l = asRole('u-sup', { cards: [card()] });
  assert(/Change the bus/.test(l.win.Jobcard.render(model(l, { params: { id: 'j-mine' } }))), 'the control is not the old app\'s "Change the bus"');
});

/* CHANGED ON PURPOSE, round 3 (27 Nov 2026), order item 2. This held the crew sheet to "one select, one value",
 * and that one select is what OVERWROTE the list: a card made with one mechanic could never get a second (audit
 * group G row 1; 64 of the 71 real cards carry the old app's list of several). The sheet now has one row per
 * mechanic on the card. What this check was for is kept: nobody is pre-chosen who is not on the card, only
 * mechanics are offered, and the two crew fields are still written together (test_v2_daily_work.js 2c). */
test('the crew sheet shows the card\'s crew row by row, pre-chooses nobody else, and offers only mechanics', () => {
  const { win } = load({});
  const sheet = win.Jobcard.crewSheet(card(), U);
  assert.strictEqual((sheet.match(/class="jc-crewrow"/g) || []).length, 1, 'one row for the one mechanic on the card');
  assert.strictEqual((sheet.match(/ selected/g) || []).length, 1, 'somebody other than the card\'s own mechanic was pre-chosen');
  assert(/value="u-m1" selected/.test(sheet), 'the card\'s own mechanic is not the one shown');
  const empty = win.Jobcard.crewSheet(card({ assignees: [], assignedTo: null }), U);
  assert(!/selected/.test(empty), 'a mechanic was pre-selected on a card with nobody on it');
  // Only mechanics are on the list: a supervisor is not somebody you put on a job.
  assert(/u-m1/.test(sheet) && /u-m2/.test(sheet) && !/u-sup/.test(sheet));
});

test('"Delete this card" is the owner\'s alone and is behind a confirmation naming the consequence', async () => {
  const sup = asRole('u-sup');
  assert(!/data-act="jobDelete"/.test(sup.win.Jobcard.render(model(sup, { params: { id: 'j-mine' } }))));
  const own = asRole('u-own');
  const html = own.win.Jobcard.render(model(own, { params: { id: 'j-mine' } }));
  const b = /<button[^>]*data-act="jobDelete"[^>]*class="[^"]*"|<button[^>]*class="[^"]*"[^>]*data-act="jobDelete"/.exec(html);
  assert(b && /btn-danger/.test(b[0]), 'the delete is not drawn as the destructive thing it is');
  const src = stripComments(read(V2('screens', 'jobcard.js')));
  /* CHANGED ON PURPOSE, round 6 (item 10; REPORT.md E13): the confirmation said "The parts already issued stay on the
   * ledger", which was the fault -- the store stayed short. A delete now puts the parts back, as the old app does, and
   * its sheet says so, in the old app's words (app.js:196-202). */
  assert(/\{n\} parts go back into the store/.test(src) && /The card disappears from every phone\. This cannot be undone\./.test(src),
    'the delete sheet does not say what the delete does');
});

/* =====================================================================================================
 * 11. THE STALE-SAVE GUARD, AND NO DIALOG ABOUT A CLOCK
 * ===================================================================================================== */

test('a save whose card changed under it asks once, in words, and never shows a timestamp tie-break', async () => {
  const l = asRole('u-sup');
  const opened = l.db._row('j-mine');
  await l.db.put('jobcards', Object.assign(l.db._row('j-mine'), { updatedAt: NOW + 1000, problem: 'Clutch' }));
  l.db.puts.length = 0;
  const r = await l.win.Jobcard.saveField('j-mine', 'enterAt', NOW - HOUR, opened.updatedAt);
  assert.strictEqual(r, null, 'the save went through without asking');
  assert.strictEqual(l.confirms.length, 1, 'the stale save asked ' + l.confirms.length + ' times');
  assert(/Somebody changed this card while you were typing\./.test(l.confirms[0].text));
  assert.strictEqual(l.confirms[0].opts.yes, 'Save mine');
  assert.strictEqual(l.confirms[0].opts.no, 'Look first');
  assert.strictEqual(l.db.puts.length, 0, '"Look first" still wrote');
});

/* =====================================================================================================
 * 11b. A WRITE ON THE CARD MUST BE VISIBLE ON THE CARD
 *
 * `redraw()` is `Shell.mount(ID, ...)`, and a same-screen re-mount returns
 * early from both `leave()` and `enter()` (shell.js:790, :800), so the mount
 * hook never fires, `Cache.load` is never called, and the body is drawn again
 * from the pre-write `S.cache` row. Every write on this card looked like it
 * had done nothing: the away save showed no away block and no toast, and the
 * gate-pass issue showed no pass row -- so the obvious next move was to issue
 * a second slip, and two numbered passes went out for one starter motor.
 *
 * `refresh()` is the fix and `fuel.js:refresh()` is the precedent: re-read,
 * THEN redraw. Both halves are pinned, because either alone is reversible
 * without a red check.
 * ===================================================================================================== */

test('refresh() re-reads the card before it redraws, and still redraws when there is no cache', async () => {
  const l = asRole('u-sup');
  const order = [];
  const asked = [];
  /* The read is held OPEN and settles only when this check lets it. Recording
   * 'read' when `load` was *called* would let a redraw that beat the resolve
   * still look ordered -- which is the whole defect: `Shell.mount` draws from
   * `S.cache`, so what matters is whether the cache had been refilled, not
   * whether a read had been started. A mutant that drew first passed the
   * first version of this check. */
  let settle = null;
  l.win.Cache.load = function (names) {
    asked.push(names);
    return new Promise(function (res) {
      settle = function () { order.push('read'); res({}); };
    });
  };
  l.win.Shell.mount = function (id) { order.push('draw'); l.win.S.route = id; return true; };
  l.win.S.route = 'jobcard';
  l.win.Router = l.win.Router || {};
  l.win.Router.current = function () { return { id: 'jobcard', params: { id: 'j-mine' } }; };

  l.win.Jobcard.refresh();
  await Promise.resolve();
  assert.deepStrictEqual(order, [],
    'the card redrew while the re-read was still in flight, from the pre-write cache: ' + order.join(','));
  if (settle) settle();
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();

  assert(asked.length === 1, 'refresh() read the stores ' + asked.length + ' times');
  assert(asked[0].indexOf('jobcards') > -1,
         'the card\'s own store was not re-read: ' + JSON.stringify(asked[0]));
  assert.deepStrictEqual(order, ['read', 'draw'],
    'the redraw did not wait for the re-read, so it drew the pre-write row: ' + order.join(','));

  // Degraded device: no Cache at all. It must still draw, not swallow the write.
  const m = asRole('u-sup');
  const drawn = [];
  m.win.Cache = null;
  m.win.Shell.mount = function (id) { drawn.push(id); return true; };
  m.win.Router = m.win.Router || {};
  m.win.Router.current = function () { return { id: 'jobcard', params: { id: 'j-mine' } }; };
  m.win.S.route = 'jobcard';
  await m.win.Jobcard.refresh();
  assert.strictEqual(drawn.length, 1, 'with no Cache the card did not redraw at all');
});

test('every write path on the card calls refresh(), never a bare redraw(), and the two silent saves now speak', () => {
  const src = stripComments(read(V2('screens', 'jobcard.js')));
  /* The ONLY two legitimate bare `redraw()` calls: inside `reread()`, which
   * runs after a load has already happened, and `refresh()`'s own no-Cache
   * fallback. Every other one is a write path that would draw a stale row. */
  const bare = (src.match(/(?<!function )\bredraw\(\)/g) || []).length;
  assert.strictEqual(bare, 2,
    'jobcard.js has ' + bare + ' bare redraw() calls; exactly 2 are legitimate '
    + '(reread() and refresh()\'s no-Cache fallback). A write path that calls '
    + 'redraw() draws the row as it was before the write.');
  assert(/function refresh\(\)/.test(src), 'refresh() is gone');
  /* AND `redraw` handed over as a CALLBACK, which the count above cannot see:
   * `onSaved: redraw` on the send-out and receive sheets is how the gate-pass
   * issue stayed invisible on the card after the away save was already fixed,
   * and it is how two numbered passes went out for one starter motor.
   * `fuel.js` passes `refresh` at both of its doors, which is exactly why the
   * piece rows never had this defect. */
  assert(!/onSaved:\s*redraw\b/.test(src),
    'a sheet hands `redraw` back as its onSaved callback: the card will draw the row as it was '
    + 'before the write, and the obvious next move is to issue a second gate pass');
  assert((src.match(/onSaved:\s*refresh\b/g) || []).length === 2,
    'both the send-out and the receive sheet must re-read on save');

  /* The away save and Back in our yard were the two writes with no
   * acknowledgement at all. Pin the CALL SITE, not the id: the first version
   * of this check matched the words table, so deleting the toast left it
   * green while the save went silent again. */
  for (const id of ['jcAwaySaved', 'jcBackDone']) {
    assert(src.indexOf("toast(say('" + id + "'") > -1,
           id + ' is registered but nothing toasts it: that save is silent again');
    assert(new RegExp(id + ":\\s*\\{ en:").test(src), id + ' is used but not registered');
  }
});

test('no screen in this slice asks a person to adjudicate a clock', () => {
  for (const f of ['jobs.js', 'jobcard.js']) {
    const src = stripComments(read(V2('screens', f)));
    assert(!/Overwrite/i.test(src), f + ' asks about overwriting');
    assert(!/keep mine or theirs/i.test(src));
    assert(!/onConflict/.test(src), f + ' wires a callback that cannot fire');
  }
});

/* =====================================================================================================
 * 12. WORDS
 * ===================================================================================================== */

test('every fixed word both screens draw is registered, and the sixteen named ids are among them', () => {
  const { win } = load({});
  const ids = win.W.ids();
  for (const id of ['jobStarted', 'jobDone', 'jobStartedAt', 'jobDoneAt', 'jobTellSupervisor',
    'jobWorkRecorded', 'jobNeedPart', 'jobWaitingSignoff', 'jobYouClosedIt'])
    assert(ids.indexOf(id) >= 0, 'the id screens-work.md 6.3 names is not registered: ' + id);
  assert.strictEqual(win.w('jobStarted'), 'I have started');
  assert.strictEqual(win.w('jobDone'), 'I am done');
});

/* CHANGED 23 Nov 2026, deliberately (audit B1): staff are shown plain English where the Hindi is missing -- "Not
 * started [jbBadgeNotStarted]  Open [jbOpenBtn]" on every row of Jobs is what they were reading -- and the id only on
 * a device where the developer switch is on (localStorage v2WordMarks = "1"). See ui/words.js. */
test('a pending Hindi label is plain English for staff, and marked on screen only with the developer switch on', () => {
  const l = load({ lang: 'hi' });
  const s = l.win.w('jobStarted');
  assert(!/\[jobStarted\]/.test(s), 'a Hindi reader was shown a word id (audit B1): ' + s);
  l.win.localStorage = { getItem: function (k) { return k === 'v2WordMarks' ? '1' : null; } };
  const m = l.win.w('jobStarted');
  assert(/\[jobStarted\]/.test(m), 'with the developer switch on, a pending word must show its id: ' + m);
});

/* =====================================================================================================
 * Round 6, item 11 (the audit's D11): THE LISTS A COUNT OPENS. Today counts with Jobs.listCards; opened with
 * `params.list`, Jobs draws exactly those rows, under the count's own name, with nothing typed in the search -- the
 * search a person left is cleared once, when the screen arrives with the list, and not on every redraw. The Open list is
 * the Open tab. "{n} standing" counts buses, one each, as its word says (Today's "In shop" reads the same).
 * ===================================================================================================== */
const R11 = () => [
  card({ id: 'w1', status: 'done', closedBy: 'u-sup', closedAt: NOW - HOUR, assignees: [], assignedTo: null }),
  card({ id: 'w2', busId: 'b2', status: 'done', closedBy: 'u-sup', closedAt: NOW - 2 * HOUR, assignees: [], assignedTo: null }),
  card({ id: 'w3', status: 'done', closedBy: 'u-own', closedAt: NOW - HOUR, assignees: [], assignedTo: null }),
  card({ id: 'o1', status: 'open' }), card({ id: 'o2', status: 'in-progress' }), card({ id: 'o3', busId: 'b2', status: 'open' }),
  card({ id: 'x1', busId: 'b2', status: 'open', outside: true }),
];
function listOpened(l, list, me) {
  return model(l, { route: 'jobs', params: { list: list }, me: me || U[0], cards: R11() });
}

test('R11 opened with a list, Jobs draws exactly the rows listCards gives, under the count\'s own name, the search cleared', () => {
  const l = asRole('u-sup', { cards: R11() });
  l.win.Jobs.setQuery('brake');                      // what a person typed last time, which the count did not count
  const m = listOpened(l, 'waiting');
  const want = l.win.Jobs.listCards('waiting', m).map((c) => c.id).sort();
  assert.deepEqual(want, ['w1', 'w2'], 'closed by me and waiting: ' + JSON.stringify(want));
  const html = l.win.Jobs.render(m);
  const drawn = (html.match(/data-card="([^"]+)"/g) || []).map((x) => x.slice(11, -1)).sort();
  assert.deepEqual(drawn, want, 'the rows drawn are not the list the count counted: ' + JSON.stringify(drawn));
  assert(/data-jb-listname="waiting">Waiting for someone else \(2\)</.test(html), 'the list is not named as the count is');
  assert.strictEqual(l.win.Jobs.model(m).query, '', 'the search a person left was not cleared');
  /* A redraw of the same arrival does not clear what is typed afterwards. CHANGED ON PURPOSE (round 6 returned twice,
   * the audit's correction about break h31): the redraw is drawn as the app draws one, from a NEW copy of the same
   * params (Router.current() hands back a copy each time). Handed the same object again, this check passed on 239db24,
   * which compared the params object, while the screen cleared the search on every redraw in the browser. */
  l.win.Jobs.setQuery('w');
  assert.strictEqual(l.win.Jobs.model(listOpened(l, 'waiting')).query, 'w', 'the search was cleared again on a redraw');
});

test('R11 the Open list is the Open tab; parts waiting are the cards with a part asked for and not issued', () => {
  const l = asRole('u-sup', { cards: R11() });
  l.win.Jobs.filter('done');                         // the tab used last
  const m = listOpened(l, 'open');
  const v = l.win.Jobs.model(m);
  assert.strictEqual(v.filter, 'open', 'Jobs opened on the tab used last, not the Open list');
  assert.deepEqual(v.rows.map((r) => r.id).sort(), ['j-mine', 'o1', 'o2', 'o3'].filter((x) => R11().some((c) => c.id === x)).sort(),
    'the Open tab is not the Open list: ' + JSON.stringify(v.rows.map((r) => r.id)));
  const withReq = R11().concat([card({ id: 'r1', partRequests: [{ id: 'q', partId: 'p1', qty: 1, status: 'requested' }] }),
                                card({ id: 'r2', partRequests: [{ id: 'q2', partId: 'p1', qty: 1, status: 'fulfilled' }] })]);
  const mp = model(l, { route: 'jobs', params: { list: 'parts' }, me: U[0], cards: withReq });
  assert.deepEqual(l.win.Jobs.listCards('parts', mp).map((c) => c.id), ['r1'], 'waiting for parts');
});

test('R11 "{n} standing" counts the buses the Open list stands for, one each, as its word says', () => {
  const l = asRole('u-sup', { cards: R11() });
  const v = l.win.Jobs.model(model(l, { route: 'jobs', params: null, me: U[0], cards: R11() }));
  // o1 and o2 are on b1, o3 on b2: three cards, two buses.
  assert.strictEqual(v.open, 2, '"standing" counted cards, not buses: ' + v.open);
  assert.deepEqual(l.win.Jobs.busesOf(l.win.Jobs.listCards('open', model(l, { route: 'jobs', params: null, me: U[0], cards: R11() }))).sort(),
    ['b1', 'b2']);
});

test('R11 MUTANT must fail: opened with a list, Jobs draws its tab instead', () => {
  const src = read(V2('screens', 'jobs.js'));
  /* CHANGED ON PURPOSE, round 8 (29 Nov 2026), item 4: the line also names a mechanic's own list now ("who"), so the
   * target is that line; the break is the same, every list name dropped. */
  const from = "    var named = list && list !== 'open' ? list : (who ? 'mech' : null);";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobs.js');
  const l = load({ me: U[0], cards: R11(), jobs: src.replace(from, '    var named = null;') });
  l.win.S.user = U[0];
  const html = l.win.Jobs.render(listOpened(l, 'waiting'));
  const drawn = (html.match(/data-card="([^"]+)"/g) || []).map((x) => x.slice(11, -1)).sort();
  assert.notDeepEqual(drawn, ['w1', 'w2'], 'the mutant still drew the list: this check cannot fail');
});

test('R11 MUTANT must fail: the search a person left is kept when a count opens Jobs', () => {
  const src = read(V2('screens', 'jobs.js'));
  /* CHANGED ON PURPOSE, round 6 returned (point 1): the arrival is the history entry now, not the params object (the
   * router copies the params on every redraw), so the line the break takes the search-clearing from reads so. */
  const from = "      listArrived = arrivalOf(m.params);\n      setQuery('');";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobs.js');
  const l = load({ me: U[0], cards: R11(), jobs: src.replace(from, '      listArrived = arrivalOf(m.params);') });
  l.win.S.user = U[0];
  l.win.Jobs.setQuery('brake');
  assert.notStrictEqual(l.win.Jobs.model(listOpened(l, 'open')).query, '', 'the mutant cleared the search: this check cannot fail');
});

test('R11 MUTANT must fail: "{n} standing" counts cards again', () => {
  const src = read(V2('screens', 'jobs.js'));
  const from = "    var open = loading ? 0 : busesOf(listCards('open', m)).length;";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobs.js');
  const l = load({ me: U[0], cards: R11(), jobs: src.replace(from, "    var open = loading ? 0 : listCards('open', m).length;") });
  l.win.S.user = U[0];
  assert.notStrictEqual(l.win.Jobs.model(model(l, { route: 'jobs', params: null, me: U[0], cards: R11() })).open, 2,
    'the mutant still counted buses: this check cannot fail');
});

/* =====================================================================================================
 * 13. THE SCREENS DECLARE THEMSELVES AND REGISTER
 * ===================================================================================================== */

test('both screens register with the router under the ids Caps declares, and nowhere else', () => {
  const { win } = load({ me: U[0] });
  win.S.user = U[0];
  assert.strictEqual(win.Router.moduleFor('jobs').render, win.Jobs.render);
  assert.strictEqual(win.Router.moduleFor('jobcard').render, win.Jobcard.render);
  assert.strictEqual(win.Caps.SCREENS.jobs.declares[0], 'viewJobs');
  // And a role without viewJobs reaches neither.
  win.S.user = { id: 'd1', role: 'driver' };
  assert.strictEqual(win.Router.reachable('jobs'), false);
  assert.strictEqual(win.Router.reachable('jobcard'), false);
});

/* =====================================================================================================
 * ROUND 6 RETURNED, point 1 (evidence/round6-check/RETURN-ORDER.md): a list opened from a count applies the count's
 * empty search and tab ONCE per arrival. The router hands back a new copy of the params on every redraw, so a redraw
 * keeps what the person typed and pressed; leaving and coming from the count again applies it again; Back to the
 * entry the list was opened on keeps it.
 * ===================================================================================================== */
function r6rJobs(src) {
  const l = asRole('u-sup', { cards: R11(), jobs: src || undefined });
  l.win.Jobs.setQuery('brake');
  let v = l.win.Jobs.model(listOpened(l, 'open'));
  assert.strictEqual(v.query, '', 'arriving from the count did not clear the search it did not count');
  l.win.Jobs.setQuery('OLDAPP');
  v = l.win.Jobs.model(listOpened(l, 'open'));              // a redraw: a new copy of the same params
  assert.strictEqual(v.query, 'OLDAPP', 'a redraw undid what the person typed');
  l.win.Jobs.filter('done');
  v = l.win.Jobs.model(listOpened(l, 'open'));
  assert.strictEqual(v.filter, 'done', 'a redraw put the count\'s tab back over the one the person pressed');
  l.win.Jobs.unmount();                                      // the person leaves, and comes from the count again
  v = l.win.Jobs.model(listOpened(l, 'open'));
  assert.strictEqual(v.query, '', 'coming from the count again did not apply it again');
  assert.strictEqual(v.filter, 'open', 'coming from the count again did not open its tab');
}
test('R6R Jobs opened from a count: the count once; a redraw keeps what the person typed and pressed', () => r6rJobs());

function r6rJobsBack(src) {
  const l = asRole('u-sup', { cards: R11(), jobs: src || undefined });
  let at = '7:2';
  l.win.GsHistory = { arrival: () => at };                   // the history entry the tab stands on
  l.win.Jobs.setQuery('brake');
  l.win.Jobs.model(listOpened(l, 'open'));                   // arrived from the count, on entry 2
  l.win.Jobs.setQuery('OLDAPP');
  l.win.Jobs.unmount();                                      // a card opened ...
  let v = l.win.Jobs.model(listOpened(l, 'open'));           // ... and Back to entry 2
  assert.strictEqual(v.query, 'OLDAPP', 'Back to the list undid the search');
  at = '7:4';                                                // a new step from the count
  v = l.win.Jobs.model(listOpened(l, 'open'));
  assert.strictEqual(v.query, '', 'a new arrival from the count kept the old search');
}
test('R6R Jobs: Back to the entry the list was opened on keeps the search; a new step from the count applies it', () => r6rJobsBack());

test('R6R MUTANT must fail: Jobs compares the params object again', () => {
  const src = read(V2('screens', 'jobs.js'));
  const from = "    if (list && arrivalOf(m.params) !== listArrived) {\n      listArrived = arrivalOf(m.params);";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobs.js');
  let red = false;
  try { r6rJobs(src.replace(from, "    if (list && m.params !== listArrived) {\n      listArrived = m.params;")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the params object compared');
});

test('R6R MUTANT must fail: Jobs forgets the visit when it is left', () => {
  const src = read(V2('screens', 'jobs.js'));
  const from = "    visits++;                        // the next time the screen is drawn is another visit\n";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in jobs.js');
  let red = false;
  try { r6rJobs(src.replace(from, '')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with every visit one arrival');
});

/* =====================================================================================================
 * run
 * ===================================================================================================== */
/* =====================================================================================================
 * ROUND 8 (evidence/round8-check/ORDER.md): items 1, 2, 3, 4, 9 and 11 on the job card and on Jobs. Each rule is held
 * here, and each is broken once below (a MUTANT that must turn it red), as the order asks.
 * ===================================================================================================== */
const userOf = (id) => U.filter((u) => u.id === id)[0];
const signed = () => Object.assign(closedBy('u-sup'), { status: 'verified', verifiedBy: 'u-own', verifiedAt: NOW });
function r8mutant(file, from, to) {
  const src = read(V2('screens', file));
  if (src.indexOf(from) < 0) throw new Error('the mutant\'s target is no longer in ' + file + ': ' + from);
  return src.split(from).join(to);
}
function r8red(name, o, rule) {
  test(name, async () => {
    let red = false;
    try { await rule(o); } catch (e) { red = true; }
    assert(red, 'the check stayed GREEN with the mutation applied -- it is decoration');
  });
}

// R8.1 item 1: one write of the card; every move kept, from, to, who, when; a reason only where the sheet asks it.
async function ruleR81(o) {
  o = o || {};
  const a = asRole('u-sup', { cards: [card()], jobcard: o.jobcard });
  const m1 = await a.win.Jobcard.moveWrite('j-mine', 'b2', userOf('u-sup'), 'not asked, not kept');
  assert(m1 && m1.busId === 'b2' && (m1.busMoves || []).length === 1, 'the supervisor could not move an open card: ' + JSON.stringify(m1));
  const mv = m1.busMoves[0];
  assert(mv.from === 'b1' && mv.to === 'b2' && mv.by === 'u-sup' && typeof mv.at === 'number' && mv.reason === '', 'the move kept: ' + JSON.stringify(mv));
  const kept = a.db._row('j-mine');
  assert(kept.busId === 'b2' && kept.busMoves.length === 1, 'the stored card does not hold the move');
  assert.strictEqual(await a.win.Jobcard.moveWrite('j-mine', 'b2', userOf('u-sup'), ''), null, 'a move to the bus it is on was written');
  const b = asRole('u-own', { cards: [signed()], jobcard: o.jobcard });
  const m2 = await b.win.Jobcard.moveWrite('j-mine', 'b2', userOf('u-own'), '  logged against   the wrong bus ');
  assert(m2 && m2.busMoves[0].reason === 'logged against the wrong bus', 'the owner\'s reason on a signed-off card: ' + JSON.stringify(m2 && m2.busMoves));
  const c = asRole('u-sup', { cards: [signed()], jobcard: o.jobcard });
  assert.strictEqual(await c.win.Jobcard.moveWrite('j-mine', 'b2', userOf('u-sup'), ''), null, 'the supervisor moved a signed-off card');
  const d = asRole('u-store', { cards: [card()], jobcard: o.jobcard });
  assert.strictEqual(await d.win.Jobcard.moveWrite('j-mine', 'b2', userOf('u-store'), ''), null, 'the store moved a card');
}
test('R8.1 item 1: a move is one write of the card that keeps every move, and a reason only where it is asked', () => ruleR81());
r8red('R8.1b MUTANT: the move is not kept on the card turns R8.1 red',
  { jobcard: r8mutant('jobcard.js', "c.busMoves = (c.busMoves || []).concat([{ from: c.busId, to: String(to), by: me.id, at: Date.now(), reason: why }]);", '') }, ruleR81);
r8red('R8.1c MUTANT: the supervisor may move a signed-off card turns R8.1 red',
  { jobcard: r8mutant('jobcard.js', "var MOVE_SIGNED_ROLES = ['owner'];", "var MOVE_SIGNED_ROLES = ['owner', 'supervisor'];") }, ruleR81);

// R8.2 item 1: the card shows its moves under its bus, oldest first; the sheet warns of a pass and asks why when signed.
function ruleR82(o) {
  o = o || {};
  const moves = [{ from: 'b1', to: 'b2', by: 'u-sup', at: NOW - 2 * DAY, reason: '' }, { from: 'b2', to: 'b1', by: 'u-own', at: NOW - DAY, reason: 'typed on the wrong card' }];
  const a = asRole('u-sup', { cards: [card({ busMoves: moves })], jobcard: o.jobcard });
  const t = a.win.Jobcard.render(model(a, { params: { id: 'j-mine' } })).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const one = t.indexOf('Bus corrected from RJ09PA6126 · Mohan'), two = t.indexOf('Bus corrected from RJ14PA1023 · Owner');
  assert(one >= 0 && two > one, 'the two moves are not drawn, oldest first: ' + t.slice(0, 400));
  assert(/Bus corrected from RJ14PA1023 · Owner · [^·]+ · typed on the wrong card/.test(t), 'the reason is not drawn with its move');
  const sheetOpen = a.win.Jobcard.moveSheet(card(), B, '');
  const sheetSigned = a.win.Jobcard.moveSheet(signed(), B, 'RJ09PA6126');
  assert(!/data-field="reason"/.test(sheetOpen) && /data-field="reason"/.test(sheetSigned), 'why is asked on a card not signed off, or not on a signed one');
  assert(/This card has a gate pass for RJ09PA6126\. The pass stays as it was printed\./.test(sheetSigned) && !/gate pass for/.test(sheetOpen), 'the pass is not said before the move');
}
test('R8.2 item 1: the card shows its moves, and the sheet says what a move does to a pass and asks why when signed', () => ruleR82());
r8red('R8.2b MUTANT: the moves are not drawn turns R8.2 red',
  { jobcard: r8mutant('jobcard.js', "      bits = [say('jcMoveLine', { bus: regOf(v.buses, mv.from) || String(mv.from || '—') })];", "      bits = [];") }, ruleR82);

// R8.3 item 3: a reused line is its own line, marked "reused", beside the new line of the same part.
function ruleR83(o) {
  o = o || {};
  const used = [{ partId: 'p1', qty: 1, cost: 450, by: 'u-store', at: NOW - HOUR }, { partId: 'p1', qty: 1, cost: 100, reused: true, by: 'u-store', at: NOW - HOUR }];
  const a = asRole('u-sup', { cards: [card({ partsUsed: used })], jobcard: o.jobcard });
  const html = a.win.Jobcard.render(model(a, { params: { id: 'j-mine' } }));
  const rows = html.split('data-act="jobLedger"').slice(1);
  assert.strictEqual(rows.length, 2, 'the two lines of the same part are not two lines');
  assert(!/reused/.test(rows[0].slice(0, rows[0].indexOf('</button>'))) && /data-reused="1"/.test(rows[1]) && />reused/.test(rows[1]), 'the reused line is not marked, or the new one is');
  const ledger = [{ id: 'l1', partId: 'p1', type: 'out', qty: 1, unitCost: 450, jobId: 'j-mine', by: 'u-store', at: NOW - HOUR },
                  { id: 'l2', partId: 'p1', type: 'out', qty: 1, unitCost: 100, reused: true, jobId: 'j-mine', by: 'u-store', at: NOW - HOUR }];
  const sheet = a.win.Jobcard.ledgerSheet({ partId: 'p1', reused: true }, card({ partsUsed: used }), ledger, P);
  assert(/₹100/.test(sheet) && !/₹450/.test(sheet) && /Store/.test(sheet), 'the reused line\'s ledger does not show its own row, its money and who: ' + sheet.slice(0, 300));
}
test('R8.3 item 3: a reused line is its own, marked, and its ledger shows its own money and who', () => ruleR83());
r8red('R8.3b MUTANT: a reused line is not marked turns R8.3 red',
  { jobcard: r8mutant('jobcard.js', "if (p && p.reused) bits.push(say('jcReused'));", '') }, ruleR83);

// R8.4 item 11: the card's hours and cost, from Cost.forCard, for every login but a mechanic.
function ruleR84(o) {
  o = o || {};
  const meta = [{ key: 'garage', labourRate: 300 }];
  const done = card({ status: 'done', closedAt: NOW, closedBy: 'u-m1', labourHours: 3.5, partsUsed: [{ partId: 'p1', qty: 2, cost: 900 }] });
  const see = (who, cache) => { const l = asRole(who, { cards: [done], jobcard: o.jobcard }); return l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, cache: cache })); };
  const block = (html) => { const i = html.indexOf('jc-cost'); return i < 0 ? null : html.slice(i, html.indexOf('</section>', i)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '); };
  for (const who of ['u-own', 'u-sup', 'u-store']) {
    const b = block(see(who, { meta: meta }));
    assert(b && /Labour \(3\.5 hr\) ₹1,050/.test(b) && /Parts ₹900/.test(b) && /Repair cost ₹1,950/.test(b) && !/Not complete/.test(b), who + ': ' + b);
  }
  assert.strictEqual(block(see('u-m1', { meta: meta })), null, 'a mechanic was shown the labour hours and the cost');
  const noRate = block(see('u-own', {}));
  assert(noRate && /Not complete/.test(noRate) && /Labour on 1 card not counted: no rate set/.test(noRate) && /Repair cost ₹900/.test(noRate), 'with no rate: ' + noRate);
}
test('R8.4 item 11: the card shows "Labour (3.5 hr)" at the garage\'s rate and the repair cost, says what it could not count, and not to a mechanic', () => ruleR84());
r8red('R8.4b MUTANT: a mechanic is shown the cost turns R8.4 red',
  { jobcard: r8mutant('jobcard.js', 'mayCost: !isMech,', 'mayCost: true,') }, ruleR84);
r8red('R8.4c MUTANT: labour is drawn without its hours turns R8.4 red',
  { jobcard: r8mutant('jobcard.js', "say('jcCostLabour', { h: hoursShown(r.hours) })", "say('jcCostLabourBare')") }, ruleR84);

// R8.5 item 4: each mechanic's rework and days, worked out as the old app's, and the cards nobody can date said once.
function ruleR85(o) {
  o = o || {};
  const crew1 = [{ userId: 'u-m1', task: '' }];
  const cards = [card({ id: 'k1', assignees: crew1, assignedTo: 'u-m1', status: 'verified', enterAt: NOW - 10 * DAY, outAt: NOW - 8 * DAY, closedAt: NOW - 8 * DAY, reworkCount: 1 }),
                 card({ id: 'k2', assignees: crew1, assignedTo: 'u-m1', status: 'done', enterAt: null, outAt: null, createdAt: NOW - 7 * DAY, closedAt: NOW - 4 * DAY, reworkCount: 2 }),
                 card({ id: 'k3', assignees: crew1, assignedTo: 'u-m1', status: 'open' }),
                 card({ id: 'k4', assignees: [{ userId: 'u-m2', task: '' }], assignedTo: 'u-m2', status: 'done', enterAt: null, outAt: null, createdAt: null, closedAt: null })];
  const l = load({ me: U[0], cards: cards, jobs: o.jobs });
  const w = l.win.Jobs.workload(cards, U);
  const m1 = w.filter((e) => e.id === 'u-m1')[0];
  assert(m1 && m1.open === 1 && m1.rework === 3 && m1.days === 2.5, 'Ramesh: ' + JSON.stringify(m1));
  assert.strictEqual(w.unknownDays, 1, 'the closed card nobody can date is not counted once');
  const m2 = w.filter((e) => e.id === 'u-m2')[0];
  assert(m2 && m2.days === null, 'a mechanic whose closed card has no times got a figure');
}
test('R8.5 item 4: rework is the old app\'s count, days its turnaround per closed card, one decimal', () => ruleR85());
r8red('R8.5b MUTANT: days from closed minus created only turns R8.5 red',
  { jobs: r8mutant('jobs.js', 'if (enter !== null && out !== null && out >= enter) return out - enter;', '') }, ruleR85);

// R8.6 item 4: a mechanic's row opens his own open cards, named for him.
function ruleR86(o) {
  o = o || {};
  const cards = [card({ id: 'a1' }), card({ id: 'a2', assignees: [{ userId: 'u-m2', task: '' }], assignedTo: 'u-m2' }),
                 card({ id: 'a3', status: 'done', closedAt: NOW, closedBy: 'u-m1' })];
  const l = load({ me: U[0], cards: cards, jobs: o.jobs });
  l.win.S.user = U[0];
  // Opened FROM the Workload tab, as a person opens it (it stays the current tab): the browser check found the list
  // drawing the workload again there.
  l.win.Jobs.filter('workload');
  const html = l.win.Jobs.render(model(l, { route: 'jobs', params: { list: 'open', who: 'u-m1' }, me: U[0], cards: cards }));
  const drawn = (html.match(/data-card="([^"]+)"/g) || []).map((x) => x.slice(11, -1)).sort();
  assert.deepStrictEqual(drawn, ['a1'], 'his row does not open exactly his open cards: ' + JSON.stringify(drawn));
  assert(/Open cards of Ramesh Kumar/.test(html), 'the list is not named for him');
  l.win.Jobs.filter('workload');
  const tab = l.win.Jobs.render(model(l, { route: 'jobs', params: null, me: U[0], cards: cards }));
  l.win.Jobs.filter('open');
  assert(/data-act="jobsMechanic" data-who="u-m1"/.test(tab), 'a mechanic\'s workload row is not a press that opens his cards: ' + tab.slice(0, 300));
}
test('R8.6 item 4: a mechanic\'s row opens his own open cards, named for him', () => ruleR86());
r8red('R8.6c MUTANT: the mechanic\'s list draws the workload when opened from it turns R8.6 red',
  { jobs: r8mutant('jobs.js', "if (v.filter === 'workload' && !v.list) return", "if (v.filter === 'workload') return") }, ruleR86);
r8red('R8.6b MUTANT: the mechanic\'s list is the whole Open list turns R8.6 red',
  { jobs: r8mutant('jobs.js', "var named = list && list !== 'open' ? list : (who ? 'mech' : null);", "var named = list && list !== 'open' ? list : null;") }, ruleR86);

// R8.10 item 4, the audit's early look at 02c4504 ("Vijay 11" opened "Open cards of Vijay (9)"): a mechanic's row
// counts what it opens, the cards standing in the yard; his cards away for repair are counted apart and said on his
// row, in the desk table and under his list's name; and his list's own line is the yard's count, not "No data".
function ruleR810(o) {
  o = o || {};
  const away = { vendor: 'Sharma Motors', city: 'Noida', at: NOW - 2 * DAY };
  const cards = [card({ id: 'y1' }), card({ id: 'w1', busId: 'b2', outside: away }), card({ id: 'w2', busId: 'b2', outside: away }),
                 card({ id: 'c1', status: 'done', closedAt: NOW, closedBy: 'u-m1' }), theirs()];
  const l = asRole('u-sup', { cards: cards, jobs: o.jobs });
  const w = l.win.Jobs.workload(cards, U);
  const m1 = w.filter((e) => e.id === 'u-m1')[0];
  assert(m1 && m1.open === 1 && m1.away === 2, 'Ramesh in the yard and away: ' + JSON.stringify(m1));
  const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  l.win.Jobs.filter('workload');
  const yard = l.win.Jobs.render(model(l, { route: 'jobs', params: null, cards: cards }));
  const row = words((yard.match(/data-act="jobsMechanic" data-who="u-m1">[\s\S]*?<\/button>/) || [''])[0]);
  assert(/1 open · 2 away for repair · /.test(row), 'his row does not say the two away apart: ' + row);
  const desk = l.win.Jobs.render(model(l, { route: 'jobs', params: null, cards: cards, density: 'desk' }));
  assert(/<th class="fig">Away for repair<\/th>/.test(desk), 'the desk table has no column for them');
  const drow = (desk.match(/data-act="jobsMechanic" data-who="u-m1" tabindex="0">[\s\S]*?<\/tr>/) || [''])[0];
  const cells = (drow.match(/<td class="fig">[\s\S]*?<\/td>/g) || []).map((x) => words(x).trim());
  assert(cells[0] === '1' && cells[1] === '2', 'his desk row, open and away: ' + JSON.stringify(cells));
  const list = l.win.Jobs.render(model(l, { route: 'jobs', params: { list: 'open', who: 'u-m1' }, cards: cards }));
  l.win.Jobs.filter('open');
  const drawn = (list.match(/data-card="([^"]+)"/g) || []).map((x) => x.slice(11, -1)).sort();
  assert.deepStrictEqual(drawn, ['y1'], 'his list');
  const text = words(list);
  assert(/Open cards of Ramesh Kumar \(1\)/.test(text), 'his list\'s count is not his row\'s: ' + text.slice(0, 200));
  assert(/Not in this list: 2 more of Ramesh Kumar(?:'|&#39;)s cards, away for repair\./.test(text), 'his list does not say the two away: ' + text.slice(0, 300));
  assert(/standing/.test(text) && !/No data/.test(text), 'his list\'s own line: ' + text.slice(0, 160));
}
test('R8.10 item 4, the audit\'s early look: a mechanic\'s row counts what it opens; his cards away for repair are said apart', () => ruleR810());
r8red('R8.10b MUTANT: the row counts his cards away for repair as open turns R8.10 red',
  { jobs: r8mutant('jobs.js', "if (matches(cards[i], 'open')) by[k].open++;", "if (!closed(cards[i])) by[k].open++;") }, ruleR810);
r8red('R8.10c MUTANT: his list does not say the ones away turns R8.10 red',
  { jobs: r8mutant('jobs.js', "+ (v.list === 'mech' && v.whoAway ?", "+ (false ?") }, ruleR810);
r8red('R8.10d MUTANT: the desk table without the column turns R8.10 red',
  { jobs: r8mutant('jobs.js', "        + '<td class=\"fig\">' + fig(e.away) + '</td>'\n", '') }, ruleR810);
r8red('R8.10e MUTANT: his list\'s "{n} standing" written over by his cards (the slip found here) turns R8.10 red',
  { jobs: r8mutant('jobs.js', "var g = jc(), inYard = loading ? [] : listCards('open', m), k;", "var g = jc(), inYard = loading ? [] : listCards('open', m), k; open = inYard;") }, ruleR810);

// R8.11 item 11, the builder's call on the audit's early look: a card with no hours recorded says so, not "0 hr"; its
// figure is still the ₹0 the totals count, as the old app's.
function ruleR811(o) {
  o = o || {};
  const meta = [{ key: 'garage', labourRate: 300 }];
  const none = card({ status: 'done', closedAt: NOW, closedBy: 'u-m1', labourHours: 0, partsUsed: [{ partId: 'p1', qty: 2, cost: 900 }] });
  const l = asRole('u-own', { cards: [none], jobcard: o.jobcard });
  const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, cache: { meta: meta } }));
  const i = html.indexOf('jc-cost');
  const b = i < 0 ? '' : html.slice(i, html.indexOf('</section>', i)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert(/Labour \(hours not recorded\) ₹0/.test(b) && !/0 hr/.test(b) && /Repair cost ₹900/.test(b), 'a card with no hours: ' + b);
}
test('R8.11 item 11: a card with no hours recorded says so, not "Labour (0 hr)"', () => ruleR811());
r8red('R8.11b MUTANT: no hours drawn as "0 hr" turns R8.11 red',
  { jobcard: r8mutant('jobcard.js', "r.hours === 0 ? say('jcCostLabourNone') : ", '') }, ruleR811);

// R9.4 round 9, item 4: the old app's edit of a card, for the owner and the supervisor on a card not signed off; the
// notes drawn for everyone who sees the card; hours that only go up, here and in round 6's close sheet.
function ruleR94(o) {
  o = o || {};
  const done = card({ status: 'done', closedAt: NOW, closedBy: 'u-m1', labourHours: 3, notes: 'Check the left drum again', problem: 'Brake noise' });
  const signed = card({ id: 'j-signed', status: 'verified', closedAt: NOW, closedBy: 'u-m1', verifiedBy: 'u-own', verifiedAt: NOW });
  const words = (h) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  for (const who of ['u-own', 'u-sup']) {
    const l = asRole(who, { cards: [done, signed], jobcard: o.jobcard });
    const html = l.win.Jobcard.render(model(l, { params: { id: 'j-mine' }, cards: [done, signed] }));
    assert(/data-act="jobEdit"/.test(html), who + ' has no Edit on a card not signed off');
    const sig = l.win.Jobcard.render(model(l, { params: { id: 'j-signed' }, cards: [done, signed] }));
    assert(!/data-act="jobEdit"/.test(sig), who + ' is offered Edit on a signed-off card');
  }
  const m = asRole('u-m1', { cards: [done], jobcard: o.jobcard });
  const mine = m.win.Jobcard.render(model(m, { params: { id: 'j-mine' }, cards: [done] }));
  assert(!/data-act="jobEdit"/.test(mine) && /Notes Check the left drum again/.test(words(mine)), 'the mechanic: an Edit, or no notes');
  const l = asRole('u-sup', { cards: [done], jobcard: o.jobcard });
  const sheet = l.win.Jobcard.editSheet(done);
  assert(/Brake noise/.test(sheet) && /value="high" selected/.test(sheet) && /Check the left drum again/.test(sheet), 'the sheet does not hold the card');
  assert(/data-floor="3"/.test(sheet) && /aria-label="Half an hour less" aria-disabled="true"/.test(sheet.replace(/"\s+aria-disabled/g, '" aria-disabled'))
         && /Hours can only be raised: the card holds 3\./.test(words(sheet)), 'the minus goes below the card\'s 3 hours, or does not say why');
  const close = l.win.Jobcard.hoursSheet(card({ labourHours: 4 }));
  assert(/data-floor="4"/.test(close) && /Hours can only be raised: the card holds 4\./.test(words(close)), 'round 6\'s close sheet goes below the card\'s hours');
  const was = { problem: 'Brake noise', priority: 'high', notes: 'Check the left drum again', labourHours: 3 };
  const patch = l.win.Jobcard.editPatch(was, { problem: ' Brake noise and pull ', priority: 'medium', notes: 'Check the left drum again', labourHours: '3.5' }, 3);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(patch)), { problem: 'Brake noise and pull', priority: 'medium', labourHours: 3.5 }, 'only the changed keys: ' + JSON.stringify(patch));
  const lower = l.win.Jobcard.editPatch(was, { problem: 'Brake noise', priority: 'high', notes: 'Check the left drum again', labourHours: '2' }, 3);
  assert(!('labourHours' in lower), 'hours below the card\'s are written');
}
test('R9.4 item 4: the owner and the supervisor edit a card not signed off; the notes are drawn; hours only go up', () => ruleR94());
r8red('R9.4b MUTANT: Edit offered on a signed-off card turns R9.4 red',
  { jobcard: r8mutant('jobcard.js', "if (v.mayCrew && c.status !== 'verified') out += btn({ act: 'jobEdit'", "if (v.mayCrew) out += btn({ act: 'jobEdit'") }, ruleR94);
r8red('R9.4c MUTANT: the notes drawn nowhere turns R9.4 red',
  { jobcard: r8mutant('jobcard.js', "return card_('', '<p class=\"jc-fault\">' + esc(c.problem || '') + '</p><p class=\"jc-prio\">' + p + '</p>' + notes);", "return card_('', '<p class=\"jc-fault\">' + esc(c.problem || '') + '</p><p class=\"jc-prio\">' + p + '</p>');") }, ruleR94);
r8red('R9.4d MUTANT: the floor at half an hour whatever the card holds turns R9.4 red',
  { jobcard: r8mutant('jobcard.js', "function hoursFloor(c) { var h = Number(c && c.labourHours); return isFinite(h) && h > HOURS_MIN ? h : HOURS_MIN; }", "function hoursFloor(c) { return HOURS_MIN; }") }, ruleR94);

// R8.7 item 9: past the newest three, the rest of a card's passes are one press away.
function ruleR87(o) {
  o = o || {};
  const passes = [1, 2, 3, 4, 5].map((n) => ({ id: 'gp' + n, no: 'OJ-' + n, jobId: 'j-mine', busId: 'b1', status: 'out', issuedAt: NOW - n * DAY, unitName: 'Unit ' + n, vendorName: 'V' }));
  const a = asRole('u-sup', { cards: [card({ externalVendor: 'V' })], jobcard: o.jobcard });
  const html = a.win.Jobcard.render(model(a, { params: { id: 'j-mine' }, cache: { gatepasses: passes } }));
  assert.strictEqual((html.match(/data-act="jobPass"/g) || []).length, 3, 'not the newest three');
  assert(/data-act="jobAllPasses"/.test(html) && /Show all 5 gate passes/.test(html), 'the rest are out of reach');
}
test('R8.7 item 9: past the newest three gate passes, "Show all" brings the rest within reach', () => ruleR87());
r8red('R8.7b MUTANT: no "Show all" turns R8.7 red',
  { jobcard: r8mutant('jobcard.js', "          + row({ act: 'jobAllPasses', t: say('jcPassAll', { total: passes.length }) });", ';') }, ruleR87);

// R8.8 item 2: a new card's "Odometer not working" for the logins that write a bus; ticked, no reading is kept.
function ruleR88(o) {
  o = o || {};
  const l = load({ me: U[0], cards: [], jobs: o.jobs });
  const withTick = l.win.Jobs.newSheet(B, U, true), without = l.win.Jobs.newSheet(B, U, false);
  assert(/data-jb-odotick/.test(withTick) && /Odometer not working on this bus/.test(withTick), 'no tick for a login that writes a bus');
  assert(!/data-jb-odotick/.test(without), 'a tick for a login that may not write a bus');
  const r = l.win.Jobs.create({ busId: 'b1', problem: 'Test: odometer cable', odometer: '48210', odoBroken: true }, U[0]);
  assert(r && r.odometer === null, 'a card made with the tick kept a reading: ' + (r && r.odometer));
  const r2 = l.win.Jobs.create({ busId: 'b1', problem: 'Test: horn', odometer: '48210', odoBroken: false }, U[0]);
  assert(r2 && r2.odometer === 48210, 'an unticked card lost its reading');
}
test('R8.8 item 2: "Odometer not working" on a new card for the owner and the supervisor, and a ticked card keeps no reading', () => ruleR88());
r8red('R8.8b MUTANT: a ticked card keeps the reading turns R8.8 red',
  { jobs: r8mutant('jobs.js', "odometer: f.odoBroken === true || f.odometer === '' || f.odometer == null ? null : Number(f.odometer),", "odometer: f.odometer === '' || f.odometer == null ? null : Number(f.odometer),") }, ruleR88);

/* =====================================================================================================
 * ROUND 9, item 8 (D10): Jobs -> New job card checks its reading as the fuel form does (refused below the bus's last
 * reading, the fuel form's own; asked about once far above it), and the job card's odometer sheet asks the same.
 * ===================================================================================================== */
function r9OdoLoad(o) {
  const l = asRole('u-sup', o);
  vm.runInContext(read(V2('odo.js')), l.win, { filename: V2('odo.js') });   // the rule itself, as the app loads it
  model(l, {});
  // The fuel form's last reading for b1: 40,400 km a day ago (Fuel.lastReading, which the new card asks).
  l.win.Fuel = { lastReading: (bus) => (bus && bus.id === 'b1' ? { km: 40400, at: NOW - DAY } : null) };
  return l;
}
async function r9JobsRule(o) {
  const l = r9OdoLoad(o);
  const J = l.win.Jobs;
  assert.strictEqual(await J.readingOk({ busId: 'b1', odometer: '40000' }), false, 'a reading below the bus\'s last was let through');
  assert(l.toasts.some((t) => /Lower than the last reading, 40,400 km/.test(t.text)), 'the refusal does not name the reading to beat: ' + JSON.stringify(l.toasts));
  const box = { nodeType: 1, focus() {} }, qs = l.win.document.querySelector;
  l.win.document.querySelector = (sel) => (sel === '[data-sheet="newjob"] [data-field="odometer"]' ? box : qs(sel));
  assert.strictEqual(await J.readingOk({ busId: 'b1', odometer: '240400' }), false, '"Change it" went on to save');
  const ask = l.confirms[0];
  assert(ask && /^This reading, 2,40,400 km, is 2,00,000 km more than the last one, 40,400 km on /.test(ask.text) && ask.opts.yes === 'Save it',
         'no question, or not in those words: ' + JSON.stringify(ask));
  // "Change it" gives the cursor to the reading as the question closes (the overlay's focusOnNo, round 9's check 5).
  assert(ask.opts.focusOnNo === box, '"Change it" does not give the cursor to the new card\'s reading (focusOnNo)');
  assert.strictEqual(await J.readingOk({ busId: 'b1', odometer: '40700' }), true, '300 km after a day was stopped');
  assert.strictEqual(l.confirms.length, 1, '300 km after a day was asked about');
  assert.strictEqual(await J.readingOk({ busId: 'b1', odometer: '' }), true, 'a card with no reading was stopped');
  assert.strictEqual(await J.readingOk({ busId: 'b1', odometer: '10', odoBroken: true }), true, 'a broken odometer was checked');
}
test('R9.8c Jobs, New job card: below the bus\'s last reading, refused; far above, asked once; 300 km after a day, neither', () => r9JobsRule());
test('R9.8c the new card asks before it writes anything (its reading is checked before the card is put)', () => {
  const src = stripComments(read(V2('screens', 'jobs.js')));
  const save = src.slice(src.indexOf('async function saveNew('));
  assert(save.indexOf('readingOk(vals)') > 0 && save.indexOf('readingOk(vals)') < save.indexOf("root.DB.put('jobcards'"),
         'saveNew does not ask about the reading before it writes the card');
});
test('MUTANT must fail: the new card lets a lower reading through again (round 9, item 8)', async () => {
  const from = "    if (low) {\n      if (root.V2 && root.V2.toast) root.V2.toast(odoWords('odoLower', low.params), { kind: 'warn' });";
  const src = read(V2('screens', 'jobs.js'));
  assert(src.indexOf(from) >= 0, 'the mutant target is gone');
  let e = null;
  try { await r9JobsRule({ jobs: src.replace(from, "    if (false) {\n      if (root.V2 && root.V2.toast) root.V2.toast(odoWords('odoLower', low.params), { kind: 'warn' });") }); } catch (x) { e = x; }
  assert(e, 'a lower reading let through went unnoticed');
});
async function r9CardRule(o) {
  const l = r9OdoLoad(o);
  const C = l.win.JobCard || l.win.Jobcard;
  assert(C && typeof C.farAsk === 'function', 'the job card does not expose its question');
  const box = { nodeType: 1, focus() {} }, form = { querySelector: (sel) => (sel === '[data-field="odometer"]' ? box : null) };
  const qs = l.win.document.querySelector;
  l.win.document.querySelector = (sel) => (sel === '[data-sheet="odo"]' ? form : qs(sel));
  assert.strictEqual(await C.farAsk(40400, NOW - DAY, 240400), false, '"Change it" went on to save');
  assert(l.confirms[0] && /^This reading, 2,40,400 km, is 2,00,000 km more than the last one, 40,400 km on /.test(l.confirms[0].text), 'no question: ' + JSON.stringify(l.confirms));
  assert(l.confirms[0].opts && l.confirms[0].opts.focusOnNo === box, '"Change it" does not give the cursor to the odometer sheet\'s reading (focusOnNo)');
  assert.strictEqual(await C.farAsk(40400, NOW - DAY, 40700), true, '300 km after a day was stopped');
  assert.strictEqual(await C.farAsk(null, null, 240400), true, 'with no last reading, something was asked');
  assert.strictEqual(l.confirms.length, 1, 'asked more than once');
}
test('R9.8d the job card\'s odometer sheet asks about a reading far above the bus\'s last, before it saves', () => r9CardRule());
test('R9.8d the odometer sheet asks before it saves (the question comes before saveField)', () => {
  const src = stripComments(read(V2('screens', 'jobcard.js')));
  const save = src.slice(src.indexOf('async function saveOdo('));
  assert(save.indexOf('farAsk(') > 0 && save.indexOf('farAsk(') < save.indexOf("saveField(v._card, 'odometer'"), 'saveOdo saves before it asks');
});
for (const [where, file, from, to, rule] of [
  ['Jobs, New job card', 'jobs.js', "no: O.farWord('odoFarNo'), focusOnNo: box }) : false;", "no: O.farWord('odoFarNo') }) : false;", (src) => r9JobsRule({ jobs: src })],
  ['the job card\'s odometer sheet', 'jobcard.js', "no: O.farWord('odoFarNo'), focusOnNo: inp }) : false;", "no: O.farWord('odoFarNo') }) : false;", (src) => r9CardRule({ jobcard: src })]]) {
  test('MUTANT must fail: "Change it" leaves the cursor where the question found it, ' + where + ' (round 9, item 8)', async () => {
    const src = read(V2('screens', file));
    assert.strictEqual(src.split(from).length, 2, 'the mutant target is not in ' + file + ' once');
    let e = null;
    try { await rule(src.replace(from, to)); } catch (x) { e = x; }
    assert(e && /focusOnNo/.test(String(e.message)), 'a question that left the cursor on Save went unnoticed: ' + (e && e.message));
  });
}
test('MUTANT must fail: the odometer sheet\'s question never asked (round 9, item 8)', async () => {
  const from = '    if (!far) return true;\n    var ov = V();';
  const src = read(V2('screens', 'jobcard.js'));
  assert(src.indexOf(from) >= 0, 'the mutant target is gone');
  let e = null;
  try { await r9CardRule({ jobcard: src.replace(from, '    return true;\n    var ov = V();') }); } catch (x) { e = x; }
  assert(e, 'a far reading saved without a question went unnoticed');
});

/* ROUND 9 (found doing item 5, whose lists copy Jobs' Completed): a word given its count in the values drew no number
 * once the word list was loaded, as every page has it -- "Show  more" under Completed, and "No closing date is recorded
 * on  of these cards." -- in the live version too (evidence/round9/tools/countword9.js in the audit's folder). Jobs'
 * say() now takes a count named in the values as the count, as the job card's already did. */
function r9JobsCounts(jobs) {
  const many = [];
  for (let i = 0; i < 450; i++) many.push(card({ id: 'jd' + i, status: 'verified', closedAt: NOW - (i + 1) * HOUR, closedBy: 'u-m1', enterAt: NOW - (i + 30) * HOUR }));
  const l = load({ me: U[0], cards: many, jobs: jobs });
  l.win.S.user = U[0];
  const html = l.win.Jobs.render(Object.assign(model(l, { route: 'jobs', params: null, cards: many }), { filter: 'done' }));
  assert(/data-act="jobsMore">Show 200 more</.test(html), 'Completed\'s button: ' + (html.match(/data-act="jobsMore">[^<]*</) || ['no button'])[0]);
  const few = [];
  for (let i = 0; i < 10; i++) few.push(card({ id: 'jf' + i, status: 'verified', closedAt: i < 3 ? null : NOW - (i + 1) * HOUR, closedBy: 'u-m1', enterAt: NOW - (i + 30) * HOUR }));
  const l2 = load({ me: U[0], cards: few, jobs: jobs });
  l2.win.S.user = U[0];
  const html2 = l2.win.Jobs.render(Object.assign(model(l2, { route: 'jobs', params: null, cards: few }), { filter: 'done' }));
  assert(/No closing date is recorded on 3 of these cards\./.test(html2), 'the undated line: ' + (html2.match(/No closing date[^<]*/) || ['none'])[0]);
}
test('R9 a count given in the values is drawn: Completed says "Show 200 more" and "No closing date is recorded on 3 of these cards."', () => r9JobsCounts());
test('R9 MUTANT must fail: the count in the values blanked again ("Show  more")', () => {
  const src = read(V2('screens', 'jobs.js'));
  const from = "    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;\n";
  assert.strictEqual(src.split(from).length, 2, 'the mutation target is not in jobs.js exactly once');
  let red = false;
  try { r9JobsCounts(src.replace(from, '')); } catch (e) { red = /Show {2}more|recorded on {2}of/.test(String(e && e.message)); }
  assert(red, 'a count in the values drawn as nothing went unnoticed');
});

(async function () {
  await runAll();
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
