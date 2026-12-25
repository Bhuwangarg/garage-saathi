/* Tests for People (#8) — v2/screens/people.js and v2/ui/people.css.
 * Run: node test_v2_people.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py discovers
 * test_*.js at the root only and does not recurse. A test in v2/ would never
 * run, and a test nobody runs is not a test.
 *
 * Node, no browser, in the shape of test_v2_me.js and test_v2_work.js: the real
 * ui/icons.js, ui/words.js, ui/states.js, ui/photos.js, fmt.js, caps.js,
 * router.js, cache.js and screens/people.js are loaded in a vm context holding
 * a stub window and a small fake DOM, and the assertions are on the markup
 * STRING the screen returns. people.css is read as TEXT with the brace-depth
 * reader, and every detector is fed input it MUST reject before it is turned on
 * the real file.
 *
 * THE FOUR RULES THIS FILE EXISTS FOR — three of them recorded leaks, the
 * fourth verified and fixed nowhere:
 *
 *   1. ANOTHER PERSON'S IDENTITY DOCUMENTS reach nobody outside
 *      `manageDrivers`-or-self, PER RECORD and on the READ and the WRITE path.
 *      [C] `02 §6.2`, commit `c5c11a1`: a driver and a conductor opened another
 *      driver's document locker. A flat route permission cannot say "or self",
 *      which is how that bug lived — so the check here is the predicate and the
 *      markup, for every role and for self and other.
 *   2. THE CONVERSATION LOG never reaches the person it is about. [E]
 *      `4a42e38`. The server denies by ROLE, which is a different question, so
 *      the check is by SUBJECT: a reader whose own crew record is the person on
 *      screen gets no log card and no note text anywhere in the body.
 *   3. SALARY shows only for a role holding `money` (§2.4) — absent, never
 *      masked, and the number appears nowhere in the body for a role without
 *      it.
 *   4. The crew EMERGENCY and REFERENCE numbers, the EXIT and REHIRE fields and
 *      the FACE PHOTO are hidden by the same per-record rule as the documents.
 *      The server still sends the face photo and the exit fields to every
 *      signed-in role (`LIVE-ISSUES.md §7.3, §7.4`), so this check is the only
 *      thing standing between a conductor's device and an HR record — and it is
 *      a screen rule, not a protection.
 *
 * Plus the shared shape every screen slice owes: ONE delegated click listener
 * that returns early on a field BEFORE it reads `[data-act]`, no `.figure-note`
 * inside a row, one string one insert, nothing measured per row, and the score
 * built once per content signature rather than once per render.
 *
 * AND EVERY ONE OF THEM IS MUTATED AT THE BOTTOM OF THIS FILE. A check that
 * cannot fail is decoration, and this repo has shipped a bug behind one, so the
 * suite patches the real source and asserts the right check goes red.
 *
 * NO PIN IS IN THIS FILE. Not a real one, not a fake one, not in a fixture —
 * the PIN path is tested through the shape of what it does with the server's
 * answer, with the server's answer stubbed by the test and the digits never
 * written down here.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);

let fails = 0;
const later = [];
function note(name, e) {
  if (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
  else console.log('  ok  ' + name);
}
function test(name, fn) {
  let out;
  try { out = fn(); }
  catch (e) { note(name, e); return; }
  if (out && typeof out.then === 'function') { later.push({ name: name, p: out }); return; }
  note(name, null);
}

const PE_CSS = read(V2('ui', 'people.css'));
const PE_JS = read(V2('screens', 'people.js'));

/* =====================================================================================================
 * A SMALL CSS READER (the brace-depth reader from test_v2_me.js / test_v2_ui.js)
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
      const decls = {}, list = [];
      for (const d of body.split(';')) {
        const k = d.indexOf(':');
        if (k > 0 && !d.slice(0, k).includes('{')) {
          const p = d.slice(0, k).trim(), v = d.slice(k + 1).trim();
          decls[p] = v; list.push([p, v]);
        }
      }
      rules.push({ ctx: ctx, selector: prelude, decls: decls, list: list });
    }
    i = j;
  }
  return rules;
}
const rulesOf = (css) => parseRules(stripComments(css));
const declsOf = (css) => rulesOf(css).reduce((a, r) => a.concat(r.list.map(([p, v]) => ({ sel: r.selector, ctx: r.ctx, prop: p, val: v }))), []);
const selectorsOf = (css) => rulesOf(css).reduce((a, r) => a.concat(r.selector.split(',').map((s) => s.trim())), []);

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

test('the magic-px detector rejects a literal size and allows a token, a border and a ratio', () => {
  for (const bad of ['max-width:900px', 'min-height:44px', 'gap:8px', 'font-size:15px'])
    assert(magicPx('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  for (const fine of ['max-width:var(--read-w)', 'gap:var(--s5)', 'letter-spacing:0.08em',
    'box-shadow:inset 0 -1px 0 var(--line)', 'outline-offset:-2px',
    'grid-template-columns:calc(var(--rail-w) * 2) minmax(0, 1fr)'])
    assert.deepEqual(magicPx('.a{' + fine + '}'), [], 'false positive: ' + fine);
});

test('the literal-colour detector rejects a hex and an hsl and allows a token', () => {
  for (const bad of ['color:#fff', 'background:hsl(30 20% 9%)', 'color:rgba(0,0,0,.5)'])
    assert(literalColour('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  assert.deepEqual(literalColour('.a{color:var(--warn);background:var(--surface)}'), []);
});

/* =====================================================================================================
 * 1. people.css: no colour, no size, no edge, inside the floor
 * ===================================================================================================== */

test('people.css has declarations to check at all: an empty file would pass every rule below vacuously', () => {
  assert(declsOf(PE_CSS).length >= 20, 'only ' + declsOf(PE_CSS).length + ' declarations');
});

test('people.css sizes everything from the tokens: no px literal outside border, outline and box-shadow', () => {
  assert.deepEqual(magicPx(PE_CSS), []);
});

test('people.css declares no colour of its own — every colour is a token reference', () => {
  assert.deepEqual(literalColour(PE_CSS), []);
});

test('every selector in people.css starts with [data-v2], so the file is inert in the live app', () => {
  // Split on the commas OUTSIDE parentheses (`:is(html, dialog)` holds one); the new rules start `:is(html, dialog)[data-v2]`.
  const sels = rulesOf(PE_CSS).reduce((a, r) => a.concat(r.selector.split(/,(?![^()]*\))/).map((x) => x.trim())), []);
  assert.deepEqual(sels.filter((x) => x.indexOf('[data-v2]') !== 0 && x.indexOf(':is(html, dialog)[data-v2]') !== 0), []);
});

test('people.css pins nothing to any edge: no position declaration at all', () => {
  assert.deepEqual(declsOf(PE_CSS).filter((d) => d.prop === 'position').map((d) => d.sel + ': ' + d.val), []);
});

test('the desk master-detail carries BOTH clauses of the condition, like shell.css', () => {
  const split = rulesOf(PE_CSS).filter((r) => /\.pe-(split|master|slave)/.test(r.selector));
  assert(split.length >= 3, 'the desk layout is not there to check');
  for (const r of split) {
    assert(r.ctx.some((c) => /min-width:\s*1024px/.test(c)), r.selector + ' is not behind the width clause');
    assert(/\[data-density="desk"\]/.test(r.selector), r.selector + ' is not behind the density clause');
  }
});

test('people.css is inside the Chrome 109 floor and declares no motion of its own', () => {
  const src = stripComments(PE_CSS);
  for (const [why, re] of [['oklch', /oklch\(/], ['color-mix', /color-mix\(/],
    ['light-dark', /light-dark\(/], ['@scope', /@scope/], ['@container', /@container/],
    ['@starting-style', /@starting-style/], ['subgrid', /grid-template-(rows|columns)\s*:\s*subgrid/],
    ['text-wrap', /text-wrap\s*:\s*(balance|pretty)/], ['nesting', /^\s*&[\s.:>+~[{]/m],
    ['@keyframes', /@keyframes/], ['animation', /\banimation\s*:/], ['transition', /\btransition\s*:/]])
    assert(!re.test(src), why + ' is outside the floor or is forbidden motion');
});

/* =====================================================================================================
 * 2. THE SCREEN — loaded in a stub window with a small fake DOM
 * ===================================================================================================== */

function el(tag) {
  const e = {
    tag: tag, html: '', attrs: {}, lang: 'en', hidden: false, textContent: '',
    setAttribute: function (k, v) { e.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(e.attrs, k) ? e.attrs[k] : null; },
    removeAttribute: function (k) { delete e.attrs[k]; },
    insertAdjacentHTML: function (p, h) { e.html += String(h); },
    addEventListener: function () {},
    closest: function () { return null; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }
  };
  return e;
}

/* CHANGED ON PURPOSE, round 6 (item 11; the audit's D11): People reads where a person sits from the one seat rule
 * (`seats.js`), so the sandbox loads it as index.html does. */
/* CHANGED ON PURPOSE, round 6b (item 4): People draws the reviews part of the score and "Their reviews" from the
 * server's crew answer, held for the page by crewrv.js, which index.html loads before the screens. */
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js',
             'caps.js', 'router.js', 'cache.js', 'seats.js', 'crewrv.js', 'screens/people.js'];

/* load(o) -> {win, People, sheets, toasts, written, clicks, ...}
 *   o.role    the signed-in role
 *   o.user    the signed-in login id (default 'u-boss')
 *   o.cache   the stores this device holds; ABSENT means "not read yet"
 *   o.src     a mutated v2/screens/people.js source, for the mutation tests
 */
function load(o) {
  o = o || {};
  const html = el('html');
  html.lang = o.lang === 'hi' ? 'hi' : 'en';
  html.setAttribute('data-v2', '');
  html.setAttribute('data-density', o.density || 'yard');

  const logs = { warn: [], error: [] };
  const clicks = [], inputs = [], changes = [];
  const sheets = [], toasts = [], written = [], posted = [];
  const cache = o.cache || {};
  const fields = o.fields || {};
  const answer = o.confirm === false ? false : true;

  const sandbox = {
    // The developer switch for the word marks (ui/words.js: localStorage v2WordMarks = "1"). Since 23 Nov 2026 a
    // pending word is plain English for staff (audit B1); the checks here tell a pending word from one hard-coded
    // in the source by its id, which is what a developer turning the marks on sees.
    localStorage: { getItem: function (k) { return k === 'v2WordMarks' ? '1' : null; }, setItem: function () {}, removeItem: function () {} },
    navigator: { onLine: o.offline ? false : true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html,
      title: '',
      addEventListener: function (type, fn) {
        if (type === 'click') clicks.push(fn);
        if (type === 'input') inputs.push(fn);
        if (type === 'change') changes.push(fn);
      },
      removeEventListener: function () {},
      getElementById: function (id) {
        return Object.prototype.hasOwnProperty.call(fields, id) ? { value: fields[id] } : null;
      },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () { return el('div'); },
      head: { appendChild: function () {} }, body: null
    },
    getComputedStyle: function () { return { opacity: '0' }; },
    addEventListener: function () {}, removeEventListener: function () {},
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    Promise: Promise,
    console: {
      warn: function (m) { logs.warn.push(String(m)); },
      error: function (m) { logs.error.push(String(m)); },
      info: function () {}, log: function () {}
    },
    S: { user: o.role ? { id: o.user || 'u-boss', role: o.role, name: 'मालिक' } : null,
         route: null, cache: cache },
    Boot: {
      density: function () { return o.density || 'yard'; },
      replica: function () { return { behind: o.behind || 0, complete: o.complete !== false }; }
    },
    Sync: {
      info: function () {
        return o.sync || { pending: 0, quarantined: 0, reasons: [], lastSyncAt: Date.now(),
                           lastError: '', status: o.offline ? 'offline' : 'ok' };
      },
      now: function () { return Date.now(); },
      uploadPhoto: function () { return Promise.resolve(null); },
      coachDecide: function (id, decision) { posted.push({ what: 'coachDecide', id: id, decision: decision }); return Promise.resolve({ ok: true }); },
      /* The server's answer, shaped like the real one and carrying no digits:
       * `pins` is a map of login id to the PIN it was given, and this suite
       * never puts one in it. What is asserted is what the screen DOES with the
       * answer — never a value. */
      registerRoster: function (crew) { posted.push({ what: 'registerRoster', crew: crew }); return Promise.resolve({ ok: true, created: 0, pins: {} }); },
      addStaff: function (u) { posted.push({ what: 'addStaff', name: u.name, role: u.role, hadPin: !!u.pin }); return Promise.resolve({ id: 'u-new' }); },
      deleteStaff: function (id) { posted.push({ what: 'deleteStaff', id: id }); return Promise.resolve({ ok: true }); },
      /* CHANGED ON PURPOSE, round 6b: the server's crew answer is asked through Sync. A case that hands no answer in
       * (`mdl(l, { crewRv })`) gets one that never arrives: on its way, which is the honest state for it. */
      crewReviews: o.crewReviews || function () { return new Promise(function () {}); }
    },
    DB: { put: function (store, rec) { written.push({ store: store, rec: rec }); return Promise.resolve(rec); } },
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: String(body) }); return {}; },
      closeSheet: function () { sheets.push({ closed: true }); },
      confirmDialog: function (text, opts) { sheets.push({ confirm: text, opts: opts }); return Promise.resolve(answer); },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); return {}; }
    }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  /* The primitives first, then the screen — and the listener count is taken
   * BETWEEN them. ui/photos.js has one delegated document listener of its own
   * (it is what opens a tile), so counting every listener on the document would
   * assert about that file rather than about this one. */
  let base = 0;
  // `o.claims` loads v2/ui/claims.js before the screen, as index.html does (insurance-claim-mail).
  const list = o.claims ? SRC.slice(0, -1).concat(['claimrules.js', 'ui/claims.js', 'screens/people.js']) : SRC;
  for (const f of list) {
    if (f === 'screens/people.js') base = clicks.length;
    const src = (o.src && f === 'screens/people.js') ? o.src : read(V2(f));
    vm.runInContext(src, ctx, { filename: V2(f) });
  }
  sandbox.People._reset();
  return { win: sandbox, People: sandbox.People, sheets: sheets, toasts: toasts, posted: posted,
           written: written, logs: logs, clicks: clicks, inputs: inputs, changes: changes,
           cache: cache, root: html, base: base,
           mine: function () { return clicks.slice(base); } };
}

// The frame's own model (shell.js's `model()`), which is all render() is given.
function mdl(l, over) {
  const o = over || {};
  const S = l.win.S;
  const rep = l.win.Boot.replica();
  return {
    route: 'people', params: o.params || null, role: (S.user && S.user.role) || null,
    density: o.density || 'yard', user: S.user, cache: l.cache,
    replica: rep, stale: rep.complete !== true, offline: !!o.offline,
    // Round 6b: the server's crew answer, handed in ({ state, body, at }); absent, the page's own is read.
    crewRv: o.crewRv
  };
}

function clickAct(l, act, attrs) {
  const target = {
    closest: function (sel) {
      if (sel === 'input, select, textarea, label, .num') return null;
      if (sel === '[data-act]') return node;
      if (sel === '[data-tab]' || sel === '[data-view]' || sel === '[data-person]') {
        return attrs && Object.prototype.hasOwnProperty.call(attrs, sel.slice(6, -1)) ? node : null;
      }
      return null;
    }
  };
  const node = {
    getAttribute: function (k) {
      if (k === 'data-act') return act;
      return attrs && Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    setAttribute: function () {}, removeAttribute: function () {},
    textContent: '', querySelector: function () { return null; }
  };
  const handlers = l.mine();
  for (const h of handlers) h({ target: target, preventDefault: function () {} });
  return node;
}

/* ---------- the fixtures ----------------------------------------------------
 * Two crew members. `d-ravi` is a stranger to every login in this file except
 * the one explicitly signed in as him; `d-self` is the crew record of the login
 * `u-self`, which is what makes "or self" and "never its subject" testable.
 *
 * No PIN anywhere, by design. The upload URLs are the real shape — 32 hex
 * characters — because the whole point of rule 1 is that the name IS the
 * credential (`GET /uploads/<32 hex>` needs no login at all).
 */
const UP_LIC = '/uploads/' + 'a'.repeat(32) + '.jpg';
const UP_FACE = '/uploads/' + 'b'.repeat(32) + '.jpg';
const DAY = 86400000;
const SALARY = 18000;

function crewFixture() {
  const now = Date.now();
  return [
    { id: 'd-ravi', name: 'रवि', crewRole: 'driver', busId: 'b1', driverSlot: 1,
      userId: 'u-ravi', status: 'active', joinedAt: now - 400 * DAY,
      phone: '9800000012', altPhone: '9800000013', salaryMonthly: SALARY,
      emgName: 'सीता', emgPhone: '9700000044', emgRelation: 'पत्नी',
      refName: 'मोहन', refPhone: '9700000055',
      photo: UP_FACE, address: 'Jaipur', dob: '1988-04-02', bloodGroup: 'B+',
      docs: { license: { number: 'RJ14-20110012', expiry: isoIn(19), photo: UP_LIC } },
      createdAt: now, updatedAt: now },
    { id: 'd-self', name: 'सुरेश', crewRole: 'conductor', busId: null, driverSlot: null,
      userId: 'u-self', status: 'active', joinedAt: now - 100 * DAY,
      phone: '9800000099', salaryMonthly: 12000, photo: '', docs: {},
      createdAt: now, updatedAt: now },
    { id: 'd-gone', name: 'विक्रम', crewRole: 'driver', busId: null, userId: null,
      status: 'left', leftAt: now - 30 * DAY, leftReasonKey: 'dismissed',
      leftReason: 'Dismissed — took the bus home', leftNote: 'took the bus home',
      rehire: 'no', photo: '', docs: {}, createdAt: now, updatedAt: now }
  ];
}

function isoIn(days) {
  const d = new Date(Date.now() + days * DAY);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-'
    + String(d.getDate()).padStart(2, '0');
}

const NOTE_TEXT = 'He was warned about the night running';
const COACH_FIX = 'Brake earlier at the Ajmer turn';

function fullCache(opts) {
  const o = opts || {};
  const now = Date.now();
  const c = {
    drivers: crewFixture(),
    buses: [{ id: 'b1', regNo: 'RJ09PA6126' }, { id: 'b2', regNo: 'RJ09PA7200' }],
    users: [
      { id: 'u-boss', name: 'मालिक', role: 'owner' },
      { id: 'u-sup', name: 'सुपरवाइज़र', role: 'supervisor' },
      { id: 'u-office', name: 'दफ़्तर', role: 'office' },
      { id: 'u-self', name: 'सुरेश', role: 'office' },
      { id: 'u-ravi', name: 'रवि', role: 'driver' }
    ],
    incidents: [
      { id: 'i1', driverId: 'd-ravi', type: 'dent', at: now - 3 * DAY, cost: 12400, note: 'gatepost' },
      { id: 'i2', driverId: 'd-ravi', type: 'late', at: now - 9 * DAY, cost: 0, note: '' }
    ],
    crewnotes: [
      { id: 'cn1', crewId: 'd-ravi', at: now - 2 * DAY, by: 'u-boss', kind: 'warned', text: NOTE_TEXT },
      { id: 'cn2', crewId: 'd-self', at: now - 5 * DAY, by: 'u-boss', kind: 'talked', text: 'A note about Suresh' }
    ],
    coachai: [
      { id: 'ca1', crewId: 'd-ravi', week: '2026-W44', status: 'draft',
        en: { good: 'On time all week', fix: COACH_FIX, tip: 'Coast to the stop' },
        hi: { good: '', fix: '', tip: '' } }
    ],
    attendance: [
      { id: 'a1', userId: 'u-ravi', type: 'in', at: now - 2 * DAY, late: true },
      { id: 'a2', userId: 'u-ravi', type: 'in', at: now - 3 * DAY, late: false }
    ],
    gpsevents: [
      { id: 'g1', reg: 'RJ09PA6126', type: 'overspeed', at: now - DAY },
      { id: 'g2', reg: 'RJ09PA6126', type: 'harshbrake', at: now - 2 * DAY }
    ]
  };
  /* The office and the crew manager are not SENT `gpsevents` at all
   * (`02 §5.1`), and attendance is narrowed to a reader's own rows — which is
   * what makes "No GPS for your login" and the three-of-four score a real state
   * rather than a hypothetical one. */
  if (o.noGps) delete c.gpsevents;
  if (o.noCoach) delete c.coachai;
  return c;
}

const ROLES = ['owner', 'supervisor', 'crewmanager', 'office'];

test('every role that reaches this screen holds its declaration, and the four that do not are refused', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  for (const r of ROLES) assert(l.win.Caps.holds(r, 'people'), r + ' cannot open People');
  for (const r of ['store', 'mechanic', 'driver', 'conductor']) {
    assert(!l.win.Caps.holds(r, 'people'), r + ' can open People and should not');
  }
});

test('the screen registers itself with the router under its one id', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  assert.strictEqual(l.win.Router.moduleFor('people'), l.win.People);
});

/* =====================================================================================================
 * RULE 1 — identity documents are manageDrivers-or-self, PER RECORD
 * ===================================================================================================== */

/* Every field in §2.5's single block, plus rule 4's four, as the strings that
 * would be on screen if one leaked. Checked against the WHOLE body — not
 * against the documents card — because the leak that happened was a different
 * screen reaching the same fields. */
/* CHANGED ON PURPOSE, round 6b (item 4): the face photo is no longer a leak to look for. The owner, 17 Sep and 12 Oct:
 * "use the photo as the profile picture everywhere", and the order: "The person's photo is shown wherever the old app
 * shows a face ... A login that is not sent the photo today is not sent it now." The server sends `photo` to every
 * login that is sent the crew (it is not in FIELD_REDACT), so it is drawn as the face, inside an <img>, never as a
 * link; the Photograph DOCUMENT stays behind the documents rule. Checked by "the face is drawn where the old app draws
 * one" below. */
const DOC_LEAKS = [
  ['the licence number', /RJ14-20110012/],
  ['a document photo URL', new RegExp('a'.repeat(32))],
  ['the crew phone', /9800000012/],
  ['the second phone', /9800000013/],
  ['the emergency contact phone', /9700000044/],
  ['the emergency contact name', /सीता/],
  ['the reference phone', /9700000055/],
  ['the reference name', /मोहन/]
];

test('RULE 1: for a login without manageDrivers, another person\'s document block is ABSENT and not one of its fields is on screen', () => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  for (const [why, re] of DOC_LEAKS) assert(!re.test(html), 'the office is shown ' + why);
  assert(/Documents are not shown for your login/.test(html), 'no line stands where the card was');
  // Absent, not a card of blanked rows: the document NAMES must not be there
  // either, because a row that exists and is empty teaches people to ask why.
  assert(!/Driving licence/.test(html), 'the card was drawn with its rows blanked');
  assert(!/data-act="peDocAdd"/.test(html), 'the write control was drawn');
});

test('RULE 1 is OR-SELF, which a route check cannot express: the same login sees its OWN block', () => {
  const l = load({ role: 'office', user: 'u-self', cache: fullCache({ noGps: true }) });
  const own = l.People.render(mdl(l, { params: { id: 'd-self' } }));
  assert(/Driving licence/.test(own), 'a person cannot see their own documents');
  assert(/data-act="peDocAdd"/.test(own), 'a person cannot add their own document');
  // …and still not a colleague's, from the same login in the same render pass.
  const other = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/Documents are not shown for your login/.test(other), 'self leaked into other');
  for (const [why, re] of DOC_LEAKS) assert(!re.test(other), 'self-or-permission leaked ' + why);
});

test('RULE 1 is the same predicate for every role, and it is per record', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const P = l.People;
  const ravi = crewFixture()[0], self = crewFixture()[1];
  for (const role of ROLES) {
    const m = { role: role, user: { id: 'u-office' }, cache: fullCache() };
    const expect = l.win.Caps.can(role, 'manageDrivers');
    assert.strictEqual(P.canDocs(m, ravi), expect, role + ' / a stranger');
  }
  // Self, for a login holding nothing at all: the "or self" half.
  assert.strictEqual(P.canDocs({ role: 'office', user: { id: 'u-self' }, cache: {} }, self), true);
  assert.strictEqual(P.canDocs({ role: 'office', user: { id: 'u-self' }, cache: {} }, ravi), false);
  // A record with no login attached is nobody's self, including a null id's.
  assert.strictEqual(P.canDocs({ role: 'office', user: { id: null }, cache: {} }, crewFixture()[2]), false);
});

test('RULE 1 guards the WRITE path too, because the original bug was on both', () => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  l.People.mount();
  clickAct(l, 'peDocAdd', { 'data-person': 'd-ravi' });
  assert.strictEqual(l.sheets.length, 0, 'the add-a-document sheet opened for a login that may not');
  // And it opens for a login that may.
  const ok = load({ role: 'supervisor', cache: fullCache() });
  ok.People.mount();
  clickAct(ok, 'peDocAdd', { 'data-person': 'd-ravi' });
  assert(ok.sheets.length === 1, 'the sheet did not open for a login that holds manageDrivers');
});

test('a document URL never leaves the image element: no anchor, no copy, no share, no download', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(new RegExp('a'.repeat(32)).test(html), 'the fixture document is not on screen at all');
  const url = new RegExp('<a[^>]*' + 'a'.repeat(32));
  assert(!url.test(html), 'a document URL is inside an anchor');
  assert(!/href="\/uploads/.test(html), 'an upload path is an href');
  assert(!/download/.test(html), 'a download affordance is on screen');
  assert(!/target="_blank"/.test(html), 'a new-tab affordance is on screen');
  // The one way it is allowed to travel: the photo primitive's own tile.
  assert(/data-photo-src="[^"]*a{32}/.test(html), 'the photo is not drawn through photoGrid');
});

/* =====================================================================================================
 * RULE 2 — the conversation log never reaches the person it is about
 * ===================================================================================================== */

test('RULE 2: a reader looking at their OWN crew record gets no log card and no note text', () => {
  const l = load({ role: 'office', user: 'u-self', cache: fullCache({ noGps: true }) });
  const mine = l.People.render(mdl(l, { params: { id: 'd-self' } }));
  assert(!/Conversation log/.test(mine), 'the log card was drawn for its own subject');
  assert(!/A note about Suresh/.test(mine), 'a note reached the person it is about');
  assert(!/never sees this/.test(mine), 'the log label was drawn for its own subject');
  assert(!/data-act="peLogNew"/.test(mine), 'the write control was drawn for its own subject');
  // The same login, the same render pass, somebody else: the card is there.
  const other = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/Conversation log/.test(other), 'the log is missing for a login that holds crewNote');
  assert(new RegExp(NOTE_TEXT).test(other), 'the note is not drawn');
});

test('RULE 2 is by SUBJECT and not by role, which is the half the server gets wrong', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const P = l.People, ravi = crewFixture()[0], self = crewFixture()[1];
  const cache = fullCache();
  // An OWNER whose own crew record is on screen still gets nothing: §2.6 rule 1
  // is "for any role, ever", which a role list cannot express.
  assert.strictEqual(P.canLog({ role: 'owner', user: { id: 'u-self' }, cache: cache }, self), false);
  assert.strictEqual(P.canLog({ role: 'owner', user: { id: 'u-self' }, cache: cache }, ravi), true);
  // And a role without crewNote gets nothing either way.
  assert.strictEqual(P.canLog({ role: 'store', user: { id: 'u-boss' }, cache: cache }, ravi), false);
});

test('RULE 2 guards the write path: no note sheet, and no note saved, about oneself', () => {
  const l = load({ role: 'owner', user: 'u-self', cache: fullCache(),
                   fields: { 'pe-note': 'written about myself', 'pe-kind': 'talked' } });
  l.People.mount();
  clickAct(l, 'peLogNew', { 'data-person': 'd-self' });
  assert.strictEqual(l.sheets.length, 0, 'the note sheet opened on its own subject');
  clickAct(l, 'peLogSave', { 'data-person': 'd-self' });
  assert.deepEqual(l.written, [], 'a note about oneself was saved');
});

test('the log is append-only in the interface because it is append-only in the store: no edit, no delete', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  const log = /Conversation log[\s\S]*?(?=<div class="card"|$)/.exec(html);
  assert(log, 'the log card is not on screen');
  assert(!/data-act="peLogEdit"/.test(log[0]) && !/data-act="peLogDelete"/.test(log[0]),
         'the log carries an edit or a delete control');
  assert(!/aria-disabled/.test(log[0]), 'the log carries a disabled control instead of an absent one');
  assert(/Office record/.test(log[0]), 'the log is drawn without its label');
});

test('the label is ALWAYS above the list, including when there is nothing written down yet', () => {
  const cache = fullCache();
  cache.crewnotes = [];
  const l = load({ role: 'owner', cache: cache });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/never sees this/.test(html), 'the empty log drew no label');
  const label = html.indexOf('never sees this');
  const emptyLine = html.indexOf('Nothing written down yet');
  assert(emptyLine > label, 'the label is not above the list');
});

test('the coaching note and the log carry opposite labels and are never adjacent in the DOM', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  const coach = html.indexOf('once you approve it');
  const log = html.indexOf('never sees this');
  assert(coach >= 0 && log >= 0, 'one of the two labels is missing');
  assert(coach < log, 'the log is above the coaching note');
  // The incidents card is between them, so the two can never read as one kind
  // of writing (§2.6's "never adjacent in the DOM order").
  const inc = html.indexOf('>Incidents<');
  assert(inc > coach && inc < log, 'the two cards are adjacent');
});

test('the coaching card is absent for a login the SERVER will not let decide', () => {
  // `office` holds crewNote and is not in COACH_DECIDERS (sync_server.py:2976).
  const off = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  const html = off.People.render(mdl(off, { params: { id: 'd-ravi' } }));
  assert(!/once you approve it/.test(html), 'the office was offered a decision the server refuses');
  assert(!new RegExp(COACH_FIX).test(html), 'the draft note was shown to a login that cannot act on it');
  const cm = load({ role: 'crewmanager', cache: fullCache({ noGps: true }) });
  assert(/once you approve it/.test(cm.People.render(mdl(cm, { params: { id: 'd-ravi' } }))),
         'the crew manager is a decider and was not offered the decision');
});

test('approving a coaching note posts the decision, and a login that may not decide posts nothing', () => {
  const l = load({ role: 'crewmanager', cache: fullCache({ noGps: true }) });
  l.People.mount();
  clickAct(l, 'peCoachOk', { 'data-note': 'ca1', 'data-person': 'd-ravi' });
  const sent = l.posted.filter((p) => p.what === 'coachDecide');
  assert.strictEqual(sent.length, 1, 'the decision was not sent');
  assert.deepEqual(sent[0], { what: 'coachDecide', id: 'ca1', decision: 'approve' });

  const off = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  off.People.mount();
  clickAct(off, 'peCoachOk', { 'data-note': 'ca1', 'data-person': 'd-ravi' });
  assert.deepEqual(off.posted.filter((p) => p.what === 'coachDecide'), [],
                   'a login the server refuses sent a decision anyway');

  // And offline it is not sent at all, rather than sent and withdrawn: on a
  // cold server a withdrawn button is one somebody presses twice.
  const dark = load({ role: 'crewmanager', cache: fullCache({ noGps: true }), offline: true });
  dark.People.mount();
  clickAct(dark, 'peCoachOk', { 'data-note': 'ca1', 'data-person': 'd-ravi' });
  assert.deepEqual(dark.posted.filter((p) => p.what === 'coachDecide'), [],
                   'a decision was sent with no connection');
});

/* =====================================================================================================
 * RULE 3 — salary behind one named gate
 * ===================================================================================================== */

test('RULE 3: the salary row is absent, and the number is nowhere in the body, without `money`', () => {
  for (const role of ['crewmanager', 'office']) {
    const l = load({ role: role, user: 'u-office', cache: fullCache({ noGps: true }) });
    assert(!l.win.Caps.can(role, 'money'), role + ' holds money and the fixture is wrong');
    for (const params of [null, { id: 'd-ravi' }, { id: 'd-self' }]) {
      const html = l.People.render(mdl(l, { params: params }));
      assert(!/18,000/.test(html), role + ' is shown the salary figure');
      assert(!/Salary/.test(html), role + ' is shown a salary row');
      assert(!/aria-disabled="true"[^>]*Salary/.test(html), role + ' is shown a greyed salary row');
    }
  }
});

test('RULE 3: the two roles holding `money` do see it, so the check is not passing vacuously', () => {
  for (const role of ['owner', 'supervisor']) {
    const l = load({ role: role, cache: fullCache() });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(/Salary/.test(html), role + ' cannot see a salary row');
    assert(/18,000/.test(html), role + ' sees the row and not the figure');
  }
});

test('RULE 3 hangs off ONE named gate, so answering Q4 is a one-line change', () => {
  const src = stripComments(PE_JS);
  const gate = /var SALARY_GATE = '([a-zA-Z]+)'/.exec(src);
  assert(gate, 'the salary gate is not a named constant');
  assert.strictEqual(gate[1], 'money', 'the gate is not `money`, which is what §2.4 specifies until Q4 answers');
  // One call site: a second one is a second place to edit when Q4 lands.
  assert.strictEqual((src.match(/SALARY_GATE/g) || []).length, 2,
                     'the salary gate is read in more than one place');
  assert(/Q4/.test(PE_JS), 'the open question is not named in a comment');
});

/* =====================================================================================================
 * RULE 4 — the four field sets the server still sends to everybody
 * ===================================================================================================== */

test('RULE 4: the emergency and reference numbers, the face photo and the exit fields are behind the documents rule', () => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  for (const id of ['d-ravi', 'd-gone']) {
    const html = l.People.render(mdl(l, { params: { id: id } }));
    assert(!/9700000044/.test(html), 'the emergency phone reached a login without manageDrivers');
    assert(!/9700000055/.test(html), 'the reference phone did');
    /* CHANGED ON PURPOSE, round 6b (item 4): the face photo is the person's face now, drawn as one <img class="face">
     * (with no referrer, never a link), and NOT as the documents' "Photograph" tile, which stays behind the rule. */
    const faceUrls = html.match(new RegExp('b'.repeat(32), 'g')) || [];
    const faceImgs = html.match(new RegExp('<img class="face" src="[^"]*' + 'b'.repeat(32) + '[^"]*"[^>]*referrerpolicy="no-referrer">', 'g')) || [];
    assert.equal(faceUrls.length, faceImgs.length, 'the face photo appears outside its face picture');
    assert(!/Photograph/.test(html), 'the face photo was drawn as a document tile');
    assert(!/took the bus home/.test(html), 'the exit note did');
    assert(!/Dismissed/.test(html), 'the exit reason did');
  }
  // The list row and the roll still say the person LEFT — the status is not one
  // of the four field sets, and hiding it would be a different screen.
  const roll = l.People.render(mdl(l, { params: { id: 'd-gone' } }));
  assert(/Left/.test(roll), 'the roll does not say the person left at all');
});

test('RULE 4: a login holding manageDrivers does see all four, so the check is not vacuous', () => {
  const l = load({ role: 'crewmanager', cache: fullCache({ noGps: true }) });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/9700000044/.test(html), 'the emergency phone is missing for a holder');
  assert(/9700000055/.test(html), 'the reference phone is missing for a holder');
  assert(new RegExp('b'.repeat(32)).test(html), 'the face photo is missing for a holder');
  const gone = l.People.render(mdl(l, { params: { id: 'd-gone' } }));
  assert(/took the bus home/.test(gone), 'the exit note is missing for a holder');
});

test('and the file says the server still sends them, so nobody reads the screen rule as a protection', () => {
  for (const re of [/emgPhone/, /refPhone/, /leftReason/, /LIVE-ISSUES\.md §7\.3/, /§7\.4/]) {
    assert(re.test(PE_JS), 'the stage-3 server requirement ' + re + ' is not named in the file');
  }
  assert(/still sends/i.test(PE_JS), 'the file does not say the server still sends these fields');
});

/* =====================================================================================================
 * 3. THE SCORE — one number, its parts on screen, and three of four
 * ===================================================================================================== */

test('the score is drawn with its four parts, and the parts carry their own figures', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/Crew score/.test(html), 'no score card');
  for (const part of ['Reviews', 'Incidents', 'Attendance', 'Safety events']) {
    assert(new RegExp(part).test(html), 'the ' + part + ' part is not on screen');
  }
  assert(/Worked out from 3 of 4 parts/.test(html), 'the score does not say how many parts it came from');
  /* CHANGED ON PURPOSE, round 6b (item 4): the review part is the server's answer now. With none handed in it is on
   * its way, and says so rather than counting as a zero ("Asking the server"). */
  assert(/Reviews · Asking the server/.test(html), 'the part with no answer yet has no reason beside it');
});

test('a part that cannot be read is the dash WITH ITS REASON, and the score is still drawn', () => {
  const l = load({ role: 'crewmanager', cache: fullCache({ noGps: true }) });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/No GPS for your login/.test(html), '§2.3\'s own words for the missing GPS part are not used');
  assert(/Worked out from 2 of 4 parts/.test(html), 'the score did not say it lost a second part');
  assert(/Crew score/.test(html), 'the score was dropped because a part was missing');
});

test('an unknown score is the dash and sorts LAST, because unknown is not the worst', () => {
  const cache = fullCache({ noGps: true });
  // Nobody's attendance and no incidents read: every part is unknown.
  delete cache.attendance;
  delete cache.incidents;
  const l = load({ role: 'office', user: 'u-office', cache: cache });
  const html = l.People.render(mdl(l, {}));
  const scores = l.People.scoreIndex({ role: 'office', user: { id: 'u-office' }, cache: cache });
  assert.strictEqual(scores['d-ravi'].score, null, 'a score was invented from four unknown parts');
  assert(/Score —/.test(html.replace(/<[^>]*>/g, '')), 'an unknown score is not the dash in the row');
});

test('the score is built ONCE per content signature, not once per render and not once per row', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const m = mdl(l, {});
  l.People._reset();
  l.People.render(m);
  l.People.render(m);
  l.People.render(m);
  assert.strictEqual(l.People._stats().scoreBuilds, 1, 'the index was rebuilt per render');
});

test('no defaulted denominator: zero attendance days is the dash, never "never late"', () => {
  const cache = fullCache();
  cache.attendance = [];
  const l = load({ role: 'owner', cache: cache });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/No attendance on this device/.test(html), 'an empty attendance store read as a perfect record');
  assert(!/Late 0 of 0 days/.test(html), 'a zero denominator was drawn');
});

/* =====================================================================================================
 * 4. THE SHARED SHAPE every screen slice owes
 * ===================================================================================================== */

test('ONE delegated click listener, installed once however many times mount() is called', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  l.People.mount(); l.People.mount(); l.People.mount();
  assert.strictEqual(l.mine().length, 1, 'this screen installed ' + l.mine().length + ' click listeners');
});

test('THE LINE: the field guard is read BEFORE [data-act] and before [data-person], in source order', () => {
  const src = stripComments(PE_JS);
  const field = src.indexOf("closest(FIELDS)");
  const sel = src.indexOf("'input, select, textarea, label, .num'");
  const act = src.indexOf("closest('[data-act]')");
  const person = src.indexOf("closest('[data-person]')");
  assert(sel >= 0, 'the field selector is not in the file at all');
  // Both halves: a guard that is GONE also reads as "before", and that is the
  // version of this check that would pass either way.
  assert(field >= 0, 'the field guard is not there at all');
  assert(act >= 0 && field < act, 'the field guard is read AFTER [data-act], which is the shipped regression');
  assert(person >= 0 && field < person, 'the field guard is read AFTER [data-person]');
});

test('a tap on a field returns early and never reaches a row or an action', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  l.People.mount();
  const h = l.mine()[0];
  let prevented = false;
  h({ target: { closest: function (sel) { return sel === 'input, select, textarea, label, .num' ? {} : {}; } },
      preventDefault: function () { prevented = true; } });
  assert(!prevented, 'a tap on a field was taken by the screen');
  assert.deepEqual(l.sheets, [], 'a tap on a field opened a sheet');
});

function figureNotesInRows(html) {
  const bad = [];
  const re = /<(button|div|a)\b[^>]*class="v2row[^"]*"[\s\S]*?<\/\1>/g;
  let m;
  while ((m = re.exec(html)) !== null) if (/figure-note/.test(m[0])) bad.push(m[0].slice(0, 80));
  return bad;
}

test('the figure-note detector rejects a row holding one and allows a row holding a plain figure', () => {
  assert(figureNotesInRows('<div class="v2row"><span class="figure-note">x</span></div>').length === 1);
  assert.deepEqual(figureNotesInRows('<div class="v2row"><span class="figure" data-state="value">3</span></div>'), []);
});

test('no row carries a figure note, in any state, at either density — the list states its age once', () => {
  for (const role of ROLES) {
    for (const over of [{}, { offline: true }, { density: 'desk' }, { params: { id: 'd-ravi' } }]) {
      const l = load({ role: role, cache: fullCache({ noGps: role !== 'owner' }), density: over.density });
      const html = l.People.render(mdl(l, over));
      assert.deepEqual(figureNotesInRows(html), [], role + ' / ' + JSON.stringify(over));
      // …and the one place an age IS allowed: the header, once.
      assert((html.match(/figure-note/g) || []).length <= 1,
             'more than one age on screen for ' + role);
    }
  }
});

test('nothing measures a row: no offsetHeight, no getBoundingClientRect, no getComputedStyle', () => {
  const src = stripComments(PE_JS);
  for (const re of [/offsetHeight/, /offsetWidth/, /getBoundingClientRect/, /getComputedStyle/, /scrollHeight/]) {
    assert(!re.test(src), 'the screen measures the layout: ' + re);
  }
});

test('the body is ONE string and the screen inserts nothing itself', () => {
  const src = stripComments(PE_JS);
  assert(!/insertAdjacentHTML/.test(src), 'the screen writes to the DOM instead of returning a string');
  assert(!/appendChild/.test(src), 'the screen appends per row');
  const l = load({ role: 'owner', cache: fullCache() });
  assert.strictEqual(typeof l.People.render(mdl(l, {})), 'string');
});

test('render is pure: the same model twice gives the same string, and the model is not written to', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const m = mdl(l, { params: { id: 'd-ravi' } });
  const before = JSON.stringify(m.cache.drivers);
  assert.strictEqual(l.People.render(m), l.People.render(m));
  assert.strictEqual(JSON.stringify(m.cache.drivers), before, 'render edited the records it was given');
  assert.deepEqual(l.written, [], 'render wrote to the database');
});

test('the screen asks no question about a clock: no overwrite, no keep-mine, no confirm about a conflict', () => {
  const src = stripComments(PE_JS);
  for (const re of [/Overwrite/i, /keep mine/i, /keep theirs/i, /which copy/i]) {
    assert(!re.test(src), 'the screen asks somebody to adjudicate a clock: ' + re);
  }
});

/* =====================================================================================================
 * 5. THE STATES §2.10 names, each for the role it is the first screen for
 * ===================================================================================================== */

test('loading draws a skeleton and never a number: the score is not drawn mid-fill', () => {
  const l = load({ role: 'owner', cache: {} });
  const html = l.People.render(mdl(l, {}));
  assert(/skeleton/.test(html), 'a device that has read nothing draws no skeleton');
  assert(!/Crew score/.test(html), 'the score was drawn before the stores were read');
});

test('empty, error and offline are three different nothings', () => {
  const l = load({ role: 'owner', cache: { drivers: [] } });
  assert(/Nobody on the roll yet/.test(l.People.render(mdl(l, {}))), 'an empty roll is not the empty state');

  const off = load({ role: 'owner', cache: { drivers: [] }, offline: true });
  const offHtml = off.People.render(mdl(off, { offline: true }));
  assert(!/Nobody on the roll yet/.test(offHtml), 'no signal and no data read as "there is nobody"');

  const bad = load({ role: 'owner', cache: { drivers: [] },
                     sync: { lastError: 'pull 500', lastSyncAt: null, pending: 0, reasons: [] } });
  const badHtml = bad.People.render(mdl(bad, {}));
  assert(/Could not read the crew list/.test(badHtml), 'a failed read is not an error state');
  assert(/data-state-retry/.test(badHtml), 'the error state carries no Retry');
});

test('the "Left" filter with nobody in it names the filter, not "No data"', () => {
  const cache = fullCache();
  cache.drivers = crewFixture().slice(0, 2);          // nobody has left
  const l = load({ role: 'owner', cache: cache });
  l.People.view('left');
  const html = l.People.render(mdl(l, {}));
  assert(/Nobody marked as left/.test(html), 'the empty filter does not name itself');
  l.People.view('worst');
});

test('one person draws no count line, and more than one does', () => {
  const one = fullCache();
  one.drivers = [crewFixture()[0]];
  const l = load({ role: 'owner', cache: one });
  assert(!/pe-count/.test(l.People.render(mdl(l, {}))), 'one row drew a count line');
  const many = load({ role: 'owner', cache: fullCache() });
  assert(/pe-count/.test(many.People.render(mdl(many, {}))), 'three rows drew no count line');
});

/* The People artboard: a person with no photograph is their name's first letter on a round tint, and the score is a
 * capsule tinted by its band (under 55, under 70, the rest); a person WITH a face keeps the face. The role and bus
 * ride in the row's second line (after its words in the markup), so the title beside the capsule is the name alone.
 * MUTATION: drop the band class from `crewRow`, or put the role back in `.t`. */
test('a person row: the name alone as its title, an initial or the face as its lead, the score a banded capsule', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const html = l.People.render(mdl(l, {}));
  const rows = html.split('<a class="v2row pe-person"').slice(1).map((r) => r.slice(0, r.indexOf('</a>')));
  assert(rows.length >= 2, 'no person rows');
  for (const r of rows) {
    assert(/<span class="lead( pe-ini pe-c\d)?">/.test(r), 'the lead is neither a face nor an initial: ' + r.slice(0, 120));
    assert(!/<div class="t">[^<]*·/.test(r), 'the role and bus are back in the title: ' + r.slice(0, 200));
    assert(/<span class="pe-rl">[^<]+<\/span><\/div>/.test(r), 'the role and bus are not the second line');
    assert(/<div class="act pe-score( pe-s-(bad|warn|ok))?">/.test(r), 'the score is not a capsule');
  }
  assert(rows.some((r) => / pe-s-(bad|warn|ok)"/.test(r)), 'no score carries its band');
  assert(rows.some((r) => /class="lead pe-ini/.test(r) && />[^<\s]<\/span><div class="txt">/.test(r)), 'no initial is drawn');
});

test('far too many: the cap is 200 rows with the remainder stated, and the list is still one string', () => {
  const cache = fullCache();
  const crew = [];
  for (let i = 0; i < 1240; i++) {
    crew.push({ id: 'd' + i, name: 'नाम ' + i, crewRole: 'driver', busId: null,
                userId: null, status: 'active', docs: {}, photo: '' });
  }
  cache.drivers = crew;
  const l = load({ role: 'owner', cache: cache });
  const html = l.People.render(mdl(l, {}));
  assert.strictEqual((html.match(/class="v2row pe-person"/g) || []).length, 200,
                     'the cap is not 200 rows');
  assert(/1,240 people\. 200 shown\. Use the search or a filter\./.test(html),
         'the remainder is not stated');
});

test('offline keeps the rows and says when the last connection was; the network controls are absent', () => {
  const l = load({ role: 'owner', cache: fullCache(), offline: true });
  // The list's header is where a list states its freshness, once.
  const listHtml = l.People.render(mdl(l, { offline: true }));
  assert(/रवि/.test(listHtml), 'offline dropped the local rows');
  assert(/No connection since/.test(listHtml), 'offline does not say since when');
  const html = l.People.render(mdl(l, { offline: true, params: { id: 'd-ravi' } }));
  assert(/रवि/.test(html), 'offline dropped the person');
  assert(!/data-act="peDocAdd"/.test(html), 'the document upload is offered with no connection');
  assert(!/data-act="peCoachOk"/.test(html), 'the coaching approval is offered with no connection');
  assert(/Needs a connection/.test(html), 'the reason is not said in the body before anything is pressed');
  // And the writes that DO work offline are present.
  assert(/data-act="peLogNew"/.test(html), 'the conversation note cannot be written offline');
  assert(/data-act="peLeave"/.test(html), 'a leaver cannot be marked offline');
});

test('no permission: a missing inner gate makes a whole card or tab absent, never disabled', () => {
  const cm = load({ role: 'crewmanager', cache: fullCache({ noGps: true }) });
  const list = cm.People.render(mdl(cm, {}));
  assert(!/data-tab="pins"/.test(list), 'the crew manager was offered the Crew PINs tab');
  assert(!/data-tab="staff"/.test(list), 'the crew manager was offered the Staff logins tab');
  const office = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  const person = office.People.render(mdl(office, { params: { id: 'd-ravi' } }));
  assert(!/data-act="peAdd"/.test(person) && !/data-act="peLeave"/.test(person),
         'the office was offered a write it does not hold');
  assert(!/data-act="peIncLog"/.test(person), 'the office was offered the incident log');
  for (const html of [list, person, office.People.render(mdl(office, {}))]) {
    assert(!/aria-disabled/.test(html), 'a control the reader may not use was drawn disabled');
  }
});

test('the partially-redacted state is a whole screen and not a blank one: this is the office login', () => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }) });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  for (const present of ['रवि', 'RJ09PA6126', 'Crew score', 'Incidents', 'Conversation log',
                         'Documents are not shown for your login', 'No GPS for your login']) {
    assert(new RegExp(present).test(html), 'the office is missing ' + present);
  }
  // Every card that IS drawn has something under its heading.
  for (const m of html.match(/<h3>[^<]*<\/h3>/g) || []) {
    const after = html.slice(html.indexOf(m) + m.length, html.indexOf(m) + m.length + 40);
    assert(/\S/.test(after.replace(/<\/div>/g, '')), 'a heading was drawn with nothing under it: ' + m);
  }
});

test('one card throwing does not blank the person', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const m = mdl(l, { params: { id: 'd-ravi' } });
  const poisoned = {};
  for (const k of Object.keys(m.cache)) {
    if (k === 'incidents') Object.defineProperty(poisoned, k, { get: function () { throw new Error('boom'); }, enumerable: true });
    else poisoned[k] = m.cache[k];
  }
  const html = l.People.render(Object.assign({}, m, { cache: poisoned }));
  assert(/Conversation log/.test(html), 'one throwing card took the rest of the person with it');
  assert(/This part could not be drawn/.test(html), 'the failed card did not say so in place');
});

/* =====================================================================================================
 * 6. THE WRITES — the joiner, the leaver, the note, the PINs, the staff logins
 * ===================================================================================================== */

test('duplicate detection runs on a LOCAL read, over every status, by folded name and last 10 digits', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const m = mdl(l, {});
  const P = l.People;
  assert.strictEqual(P.duplicates(m, '  रवि ', '').length, 1, 'a case-folded, space-collapsed name did not match');
  assert.strictEqual(P.duplicates(m, '', '+91 98000 00012').length, 1, 'the last ten digits did not match');
  assert.strictEqual(P.duplicates(m, '', '9800000013').length, 1, 'altPhone is not matched');
  // A person who LEFT is exactly the record the office is about to retype.
  assert.strictEqual(P.duplicates(m, 'विक्रम', '').length, 1, 'a record with status left was not searched');
  assert.strictEqual(P.duplicates(m, 'कोई और', '9999999999').length, 0, 'a stranger matched');
});

test('the joiner stops at the duplicate list before the save, and "add anyway" is never the default', () => {
  const l = load({ role: 'owner', cache: fullCache(),
                   fields: { 'pe-name': 'रवि', 'pe-phone': '9800000012', 'pe-crew-role': 'driver' } });
  l.People.mount();
  clickAct(l, 'peJoinSave', {});
  assert.deepEqual(l.written, [], 'a duplicate was saved before the question was asked');
  // The list's own markup: three distinct controls, "add anyway" quiet.
  const dup = l.People.render(mdl(l, {}));       // the sheet body is built into .pe-dup
  assert(/btn-quiet/.test(PE_JS), 'the add-anyway control is not quiet');
  assert(/peDupAnyway/.test(PE_JS) && /peDupOpen/.test(PE_JS) && /peDupBack/.test(PE_JS),
         'the three duplicate controls are not all there');
  assert(typeof dup === 'string');
});

/* CHANGED ON PURPOSE (round 9, item 3, round9-change-and-refuse-ui.md section 3): the joiner is the old app's form
 * now, so its record is the old app's (commitNewCrew): the licence (also kept flat, as the old app's importer
 * wrote it), birth, address, blood group, the emergency contact and the reference. The rule is unchanged: no field
 * this store does not already have, because a field v2 invented would be erased by the next old-app write; these are
 * the old app's own. The name says what it saves now. */
test('the joiner saves on the FIRST press, in the old app\'s shape and with no field of its own', () => {
  const l = load({ role: 'owner', cache: fullCache(),
                   fields: { 'pe-name': 'नया आदमी', 'pe-phone': '9811111111', 'pe-crew-role': 'conductor' } });
  l.People.mount();
  clickAct(l, 'peJoinSave', { 'data-force': 'yes' });
  assert.strictEqual(l.written.length, 1, 'the joiner did not save');
  const rec = l.written[0].rec;
  assert.strictEqual(l.written[0].store, 'drivers');
  assert.strictEqual(rec.status, 'active');
  assert.strictEqual(rec.crewRole, 'conductor');
  assert.strictEqual(rec.busId, null, 'a joiner was given a seat nobody assigned');
  // No field this store does not already have: under whole-record
  // last-write-wins an invented field is erased by the next v1 write.
  const known = ['id', 'name', 'crewRole', 'phone', 'altPhone', 'busId', 'driverSlot', 'userId',
                 'status', 'joinedAt', 'tripsLogged', 'salaryMonthly', 'docs', 'photo', 'source',
                 'createdAt', 'updatedAt',
                 // round 9: the old app's joining form (app.js saveCrew and commitNewCrew)
                 'license', 'dob', 'address', 'bloodGroup', 'emgName', 'emgPhone', 'emgRelation', 'refName', 'refPhone'];
  assert.deepEqual(Object.keys(rec).filter((k) => known.indexOf(k) === -1), [],
                   'the joiner invented a field');
});

test('marking a leaver NAMES THE SEAT before the press, and writes one dutylog row with it', () => {
  const l = load({ role: 'owner', cache: fullCache(),
                   fields: { 'pe-exit-reason': 'dismissed', 'pe-exit-note': 'took the bus home',
                             'pe-exit-date': '', 'pe-exit-rehire': 'no' } });
  l.People.mount();
  clickAct(l, 'peLeaveSave', { 'data-person': 'd-ravi' });
  const ask = l.sheets.filter((s) => s.confirm)[0];
  assert(ask, 'no confirmation was asked at all');
  assert(/रवि/.test(ask.confirm), 'the confirmation does not name the person');
  assert(/RJ09PA6126/.test(ask.confirm), 'the confirmation does not name the seat that empties');
  assert.strictEqual(ask.opts.danger, true, 'the confirmation is not marked dangerous');
  // Two writes behind a dialog: the record, then the duty-log row. Waiting on a
  // macrotask rather than one microtask, so the assertion lands after both.
  return new Promise(function (r) { setTimeout(r, 0); }).then(function () {
    const drivers = l.written.filter((w) => w.store === 'drivers');
    const log = l.written.filter((w) => w.store === 'dutylog');
    assert.strictEqual(drivers.length, 1, 'the leaver was not written');
    assert.strictEqual(drivers[0].rec.status, 'left');
    assert.strictEqual(drivers[0].rec.busId, null, 'the seat was not freed');
    assert.strictEqual(drivers[0].rec.leftReasonKey, 'dismissed');
    assert.strictEqual(log.length, 1, 'no dutylog row was written');
    assert.strictEqual(log[0].rec.reason, 'left');
    assert.strictEqual(log[0].rec.by, 'u-boss', 'the dutylog row carries no author');
  });
});

test('a conversation note is saved whole, with its author and its time, and nothing else', () => {
  const l = load({ role: 'owner', cache: fullCache(),
                   fields: { 'pe-note': NOTE_TEXT, 'pe-kind': 'warned' } });
  l.People.mount();
  clickAct(l, 'peLogSave', { 'data-person': 'd-ravi' });
  return Promise.resolve().then(function () {
    assert.strictEqual(l.written.length, 1, 'the note was not saved');
    const rec = l.written[0].rec;
    assert.strictEqual(l.written[0].store, 'crewnotes');
    assert.strictEqual(rec.crewId, 'd-ravi');
    assert.strictEqual(rec.by, 'u-boss');
    assert.strictEqual(rec.kind, 'warned');
    assert(rec.at > 0, 'the note carries no time');
    const known = ['id', 'crewId', 'at', 'by', 'kind', 'text', 'scoreAt', 'starsAt', 'reviewsAt',
                   'createdAt', 'updatedAt'];
    assert.deepEqual(Object.keys(rec).filter((k) => known.indexOf(k) === -1), [],
                     'the note invented a field');
  });
});

/* THE PIN PATH. No digits in this file: the stub server returns an empty `pins`
 * map and what is asserted is the SHAPE of what the screen does — it sends only
 * the logins on that one bus, it does not mint for the whole roll, and the
 * source contains no path that writes a PIN anywhere that outlives the sheet. */
test('PINs are minted by bus, for that bus only, and only with the network', () => {
  const cache = fullCache();
  cache.drivers[1].busId = 'b1';                   // two crew on one bus
  // Both of them have a crew login, which is what a PIN is for. `u-self` is an
  // office login in every other test here, and it is the conductor's login in
  // this one: `registerRoster` only ever mints driver and conductor accounts.
  for (const u of cache.users) if (u.id === 'u-self') u.role = 'conductor';
  const l = load({ role: 'owner', cache: cache });
  l.People.tab('pins');
  const html = l.People.render(mdl(l, {}));
  assert(/Make PINs for this bus \(2\)/.test(html), 'the control does not say how many PINs it makes');
  l.People.mount();
  clickAct(l, 'pePins', { 'data-bus': 'b1' });
  const sent = l.posted.filter((p) => p.what === 'registerRoster')[0];
  assert(sent, 'nothing was sent to the server');
  assert.strictEqual(sent.crew.length, 2, 'the whole roll was minted instead of one bus');
  for (const c of sent.crew) assert(['driver', 'conductor'].indexOf(c.role) >= 0, 'a staff login was minted as crew');
  l.People.tab('crew');
});

test('a PIN is never written anywhere that outlives its sheet', () => {
  const src = stripComments(PE_JS);
  // Not stored, not logged, not toasted, not put on a record.
  for (const re of [/localStorage/, /sessionStorage/, /console\.(log|info|warn)/]) {
    assert(!re.test(src), 'the screen could persist or print a secret: ' + re);
  }
  // The one variable the digits ever live in reaches no toast, no record and no
  // row — only the sheet that shows them once.
  assert(!/toast\([^;]*mintedPins/.test(src), 'a PIN could reach a toast');
  assert(!/DB\.put\([^;]*mintedPins/.test(src), 'a PIN could reach a record');
  // Five: the declaration, the sheet that shows them, the mint that fills it,
  // the close that drops it, and the test seam that drops it too.
  assert.strictEqual((src.match(/mintedPins/g) || []).length, 5,
                     'the minted PINs are read in more places than the sheet, the mint and the drop');
  // The one variable that holds them is cleared when the sheet closes.
  assert(/mintedPins = null/.test(src), 'the minted PINs are never dropped');
  assert(/These PINs cannot be shown again/.test(src), 'closing the sheet does not say what it costs');
});

test('the staff role select offers only the roles this login may manage', () => {
  const sup = load({ role: 'supervisor', cache: fullCache() });
  sup.People.mount();
  clickAct(sup, 'peStaffNew', {});
  const body = sup.sheets[sup.sheets.length - 1].body;
  for (const yes of ['Storekeeper', 'Mechanic', 'Driver', 'Conductor']) {
    assert(new RegExp(yes).test(body), 'a supervisor cannot mint a ' + yes);
  }
  for (const no of ['Owner', 'Crew manager', 'Office']) {
    assert(!new RegExp('>' + no + '<').test(body), 'a supervisor was offered ' + no + ', which the server refuses');
  }
  const own = load({ role: 'owner', cache: fullCache() });
  own.People.mount();
  clickAct(own, 'peStaffNew', {});
  assert(/>Owner</.test(own.sheets[own.sheets.length - 1].body), 'the owner cannot mint an owner');
});

/* ROUND 5 RETURNED (the audit's break 32): a new login's role starts on nothing. The prompt is the box's first option,
 * chosen, with no value; no role is chosen when the sheet opens; and Save with a name and a PIN but no role says
 * "Choose the role" and makes no login. The PIN here is made up at run time and goes only to the stub. */
test('a new login\'s role starts on nothing, and Save with no role says "Choose the role" and makes no login', async () => {
  let pin = '';
  while (pin.length !== 4) pin = String(Math.floor(1000 + Math.random() * 9000));
  const own = load({ role: 'owner', cache: fullCache(), fields: { 'pe-staff-name': 'Test No Role', 'pe-staff-role': '', 'pe-staff-pin': pin } });
  pin = '';
  own.People.mount();
  clickAct(own, 'peStaffNew', {});
  const body = own.sheets[own.sheets.length - 1].body;
  const sel = /<select[^>]*id="pe-staff-role"[^>]*>([\s\S]*?)<\/select>/.exec(body);
  assert(sel, 'the role box is not in the sheet');
  const opts = sel[1].match(/<option[^>]*>[^<]*/g) || [];
  assert(/value=""/.test(opts[0] || '') && / selected/.test(opts[0] || '') && /Choose the role/.test(opts[0] || ''),
    'the role box does not open on its prompt: ' + JSON.stringify(opts[0] || 'no option'));
  assert.strictEqual(opts.filter((x) => / selected/.test(x)).length, 1, 'a role is chosen when the sheet opens: ' + JSON.stringify(opts));
  clickAct(own, 'peStaffSave', {});
  await new Promise((r) => setTimeout(r, 0));
  assert.deepStrictEqual(own.posted.filter((p) => p.what === 'addStaff'), [], 'Save with no role made a login');
  assert(own.toasts.some((x) => /Choose the role/.test(x.text)), 'Save with no role did not say "Choose the role": ' + JSON.stringify(own.toasts));
});

test('deleting a staff login is owner-only and never self, and the line says why', () => {
  const own = load({ role: 'owner', cache: fullCache() });
  own.People.tab('staff');
  const html = own.People.render(mdl(own, {}));
  assert(/You cannot delete your own login/.test(html), 'the owner\'s own row does not say why there is no control');
  const rows = html.split('class="v2row"');
  const mine = rows.filter((r) => /मालिक/.test(r))[0];
  assert(!/data-act="peStaffDel"/.test(mine), 'the owner was offered a delete on their own login');
  own.People.mount();
  clickAct(own, 'peStaffDel', { 'data-who': 'u-boss' });
  assert.deepEqual(own.posted.filter((p) => p.what === 'deleteStaff'), [], 'self-delete reached the server');

  const sup = load({ role: 'supervisor', cache: fullCache() });
  sup.People.tab('staff');
  assert(!/data-act="peStaffDel"/.test(sup.People.render(mdl(sup, {}))),
         'a supervisor was offered a delete control');
  sup.People.mount();
  clickAct(sup, 'peStaffDel', { 'data-who': 'u-office' });
  assert.deepEqual(sup.posted.filter((p) => p.what === 'deleteStaff'), [], 'a supervisor\'s delete reached the server');
  own.People.tab('crew');
  sup.People.tab('crew');
});

/* =====================================================================================================
 * 7. THE WORDS — every fixed word through w(), nothing hard-coded
 * ===================================================================================================== */

/* A pending label is drawn as "English [peId]" — marked, reportable, and the
 * whole point of the fallback. The English and its marker are removed as a
 * PAIR, so what is left is only English nothing ever marked. */
const MARKED = /([A-Za-z][^[\]\n]*?)\s*\[(pe[A-Za-z0-9]*|sc[A-Za-z0-9]*|[a-z][A-Za-z0-9]*)\]/g;

// Fixture data is not a word: registrations, document numbers, phone digits and
// the English in a coaching note the server wrote.
const DATA_PINNED = [/RJ\d+[A-Z]*\d*/g, /RJ14-20110012/g, /\d/g,
                     /On time all week/g, /Brake earlier at the Ajmer turn/g, /Coast to the stop/g,
                     new RegExp(NOTE_TEXT, 'g'), /A note about Suresh/g, /took the bus home/g,
                     /uploads/g, /jpg/g, /Dismissed/g, /gatepost/g, /Jaipur/g, /B\+/g];

function englishLeaks(html) {
  let text = html.replace(/<[^>]*>/g, '\n').replace(MARKED, ' ');
  for (const re of DATA_PINNED) text = text.replace(re, ' ');
  const bad = [];
  const re = /[A-Za-z][A-Za-z ']*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const word = m[0].trim();
    if (word.length < 2) continue;
    bad.push(word);
  }
  return bad;
}

test('the English-leak detector rejects an unmarked word and allows a marked one', () => {
  assert.deepEqual(englishLeaks('<p>Crew score [peScore]</p>'), []);
  assert.deepEqual(englishLeaks('<p>रवि</p>'), []);
  assert(englishLeaks('<p>Crew score</p>').length === 1);
});

test('every fixed word reaches a Hindi reader through the table, marked when the Hindi is pending', () => {
  for (const role of ROLES) {
    const l = load({ role: role, lang: 'hi', user: role === 'office' ? 'u-office' : 'u-boss',
                     cache: fullCache({ noGps: role !== 'owner' && role !== 'supervisor' }) });
    for (const over of [{}, { params: { id: 'd-ravi' } }, { params: { id: 'd-gone' } }]) {
      const leaks = englishLeaks(l.People.render(mdl(l, over)));
      assert.deepEqual(leaks, [], role + ': unregistered English reached a Hindi reader: ' + leaks.join(', '));
    }
  }
});

test('the screen name is the ONE id the nav, the header and More read', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  assert.strictEqual(l.win.Caps.SCREENS.people.word, 'scPeople');
  assert(/scPeople/.test(PE_JS), 'the screen does not register its own name');
  assert(l.win.W.ids().indexOf('scPeople') >= 0, 'scPeople is not in the one table');
});

test('no emoji anywhere in the screen or its stylesheet: Windows 7 draws a grey box', () => {
  const bad = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2B00}-\u{2BFF}]/u;
  assert(!bad.test(PE_JS), 'an emoji is in people.js');
  assert(!bad.test(PE_CSS), 'an emoji is in people.css');
});

test('every icon this screen draws is one of the 34 in the set', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  const names = [];
  let m;
  const re = /draw\('([a-z]+)'/g;
  while ((m = re.exec(PE_JS)) !== null) if (names.indexOf(m[1]) < 0) names.push(m[1]);
  assert(names.length >= 6, 'no icons found to check');
  for (const n of names) {
    assert(!/missing/.test(l.win.icon(n)), n + ' is not in the icon set, so it draws the dotted square');
  }
});

/* =====================================================================================================
 * 8. THE CROSS-SLICE CONTRACT — People.crewIndex
 * ===================================================================================================== */

test('People.crewIndex is absent, deliberately, and the file records why rather than leaving a hole', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  assert.strictEqual(typeof l.People.crewIndex, 'undefined',
                     'a half-built attribution index was exported');
  // The decision is recorded where the next builder will look for the function.
  for (const re of [/crewIndex/, /crew_trace/, /index_by_crew/, /itslookup/, /dutylog/]) {
    assert(re.test(PE_JS), 'the reason the index cannot be built names neither ' + re + ' nor its evidence');
  }
});

/* =====================================================================================================
 * 9. MUTATION — break each rule on purpose and watch the right check go red
 * ===================================================================================================== */

function mutate(from, to) {
  assert(PE_JS.indexOf(from) >= 0, 'the mutant target is no longer in people.js: ' + from);
  return PE_JS.split(from).join(to);
}

// Does the named check go red against this source? Returns the failure, or null.
function red(src, fn) {
  try { fn(); return null; } catch (e) { return e; }
}

/* Round 5 returned, the audit's break 32: the new login's role check, broken both ways it can be. */
async function roleCheck(src) {
  let pin = '';
  while (pin.length !== 4) pin = String(Math.floor(1000 + Math.random() * 9000));
  const own = load({ role: 'owner', cache: fullCache(), src: src, fields: { 'pe-staff-name': 'Test No Role', 'pe-staff-role': '', 'pe-staff-pin': pin } });
  pin = '';
  own.People.mount();
  clickAct(own, 'peStaffNew', {});
  const body = own.sheets[own.sheets.length - 1].body;
  const sel = /<select[^>]*id="pe-staff-role"[^>]*>([\s\S]*?)<\/select>/.exec(body);
  const opts = (sel && sel[1].match(/<option[^>]*>[^<]*/g)) || [];
  assert(/value=""/.test(opts[0] || '') && / selected/.test(opts[0] || ''), 'the role box does not open on its prompt');
  clickAct(own, 'peStaffSave', {});
  await new Promise((r) => setTimeout(r, 0));
  assert.deepStrictEqual(own.posted.filter((p) => p.what === 'addStaff'), [], 'Save with no role made a login');
}
test('MUTANT must fail: the new login\'s role box opens on the first role (its prompt taken out)', async () => {
  const src = mutate("selectOf('pe-staff-role', manageable(m.role), null, say('peChooseRole'))", "selectOf('pe-staff-role', manageable(m.role), null)");
  let e = null;
  try { await roleCheck(src); } catch (x) { e = x; }
  assert(e, 'the role check did not notice a role box with no prompt');
});
test('MUTANT must fail: Save with no role makes a login (its guard taken out)', async () => {
  const src = mutate("    if (!role) { toast(say('peChooseRole'), 'warn'); return; }\n", '');
  let e = null;
  try { await roleCheck(src); } catch (x) { e = x; }
  assert(e, 'the role check did not notice a Save that makes a login with no role');
});
test('the role check itself passes on the real people.js', async () => { await roleCheck(null); });

test('MUTANT must fail: the documents rule written as a flat permission check, losing "or self"', () => {
  const src = mutate("    if (can(m, 'manageDrivers')) return true;\n    var u = user(m);\n    return !!(u && person.userId && person.userId === u.id);",
    "    return can(m, 'manageDrivers');");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-self', cache: fullCache({ noGps: true }), src: src });
    const own = l.People.render(mdl(l, { params: { id: 'd-self' } }));
    assert(/Driving licence/.test(own), 'a person cannot see their own documents');
  });
  assert(e, 'the or-self check did not notice a flat permission check');
});

test('MUTANT must fail: the documents rule written per ROUTE instead of per record', () => {
  const src = mutate("    if (!person) return false;\n    if (can(m, 'manageDrivers')) return true;",
    "    if (!person) return false;\n    if (can(m, 'crewPerf')) return true;");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    for (const [why, re] of DOC_LEAKS) assert(!re.test(html), 'the office is shown ' + why);
  });
  assert(e, 'the per-record check did not notice the gate widening to the screen declaration');
});

test('MUTANT must fail: the conversation log reaching the person it is about', () => {
  const src = mutate("    if (!person || !can(m, 'crewNote')) return false;\n    var mine = myCrew(m);\n    return !(mine && mine.id === person.id);",
    "    return !!(person && can(m, 'crewNote'));");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-self', cache: fullCache({ noGps: true }), src: src });
    const mine = l.People.render(mdl(l, { params: { id: 'd-self' } }));
    assert(!/A note about Suresh/.test(mine), 'a note reached the person it is about');
  });
  assert(e, 'the never-its-subject check did not notice the subject rule going away');
});

test('MUTANT must fail: the note WRITE path losing the subject rule', () => {
  const src = mutate("    if (!d || !canLog(m, d) || !D || writing) return;",
    "    if (!d || !D || writing) return;");
  const e = red(src, function () {
    const l = load({ role: 'owner', user: 'u-self', cache: fullCache(), src: src,
                     fields: { 'pe-note': 'written about myself', 'pe-kind': 'talked' } });
    l.People.mount();
    clickAct(l, 'peLogSave', { 'data-person': 'd-self' });
    assert.deepEqual(l.written, [], 'a note about oneself was saved');
  });
  assert(e, 'the write-path check did not notice the subject rule going away');
});

test('MUTANT must fail: salary drawn for a role without `money`', () => {
  const src = mutate("  function canSalary(m) { return can(m, SALARY_GATE); }",
    "  function canSalary(m) { return can(m, 'crewPerf'); }");
  const e = red(src, function () {
    const l = load({ role: 'crewmanager', cache: fullCache({ noGps: true }), src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(!/18,000/.test(html), 'the crew manager is shown the salary figure');
  });
  assert(e, 'the salary check did not notice the gate widening');
});

test('MUTANT must fail: the emergency numbers, the face photo and the exit fields outside the documents rule', () => {
  const src = mutate("    if (!canDocs(m, d)) {\n      return card(say('peDocs'), '<p class=\"pe-hidden\">' + esc(say('peDocsHidden')) + '</p>');\n    }",
    "    if (false) {\n      return card(say('peDocs'), '<p class=\"pe-hidden\">' + esc(say('peDocsHidden')) + '</p>');\n    }");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(!/9700000044/.test(html), 'the emergency phone reached a login without manageDrivers');
    // CHANGED ON PURPOSE, round 6b: the face is drawn as the face; the documents' Photograph tile is what opens up.
    assert(!/Photograph/.test(html), 'the face photo was drawn as a document tile');
  });
  assert(e, 'the rule-4 check did not notice the block opening up');
});

test('MUTANT must fail: the exit fields drawn for a login outside the rule', () => {
  const src = mutate("      if (canDocs(m, d)) {\n        var when = dateWords(d.leftAt);",
    "      if (true) {\n        var when = dateWords(d.leftAt);");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-gone' } }));
    assert(!/took the bus home/.test(html), 'the exit note reached a login without manageDrivers');
  });
  assert(e, 'the exit-field check did not notice the HR record opening up');
});

test('MUTANT must fail: the field guard moved after [data-act], which is the shipped regression', () => {
  // Lifted out of its place and dropped in after the action is read — the exact
  // shape of the regression, not merely deleted.
  const src = mutate("    if (t.closest(FIELDS)) return;\n\n    var tabEl = t.closest('[data-tab]');",
    "    var tabEl = t.closest('[data-tab]');")
    .split("    var el = t.closest('[data-act]');")
    .join("    var el = t.closest('[data-act]');\n    if (t.closest(FIELDS)) return;");
  const moved = stripComments(src);
  const field = moved.indexOf('closest(FIELDS)');
  const act = moved.indexOf("closest('[data-act]')");
  assert(act < field, 'the mutation did not take');
  const e = red(src, function () {
    assert(field >= 0, 'the field guard is not there at all');
    assert(act >= 0 && field < act, 'the field guard is read AFTER [data-act], which is the regression');
  });
  assert(e, 'the source-order check did not notice the guard moving');

  // And the other half: a guard that is simply gone must redden the same check.
  const gone = stripComments(mutate("    if (t.closest(FIELDS)) return;\n", ''));
  const e2 = red(gone, function () {
    const f2 = gone.indexOf('closest(FIELDS)');
    assert(f2 >= 0, 'the field guard is not there at all');
  });
  assert(e2, 'the source-order check did not notice the guard being deleted');
});

test('MUTANT must fail: a part silently dropped from the score instead of stated', () => {
  const src = mutate("    body += '<p class=\"pe-parts\">' + esc(say('pePartsOf', { known: sc.known, total: sc.total })) + '</p>';",
    "    body += '';");
  const e = red(src, function () {
    const l = load({ role: 'crewmanager', cache: fullCache({ noGps: true }), src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(/Worked out from 2 of 4 parts/.test(html), 'the score did not say how many parts it came from');
  });
  assert(e, 'the parts-of check did not notice a silently blended score');
});

test('MUTANT must fail: an unknown part counted as a zero', () => {
  const src = mutate("      parts.push({ mark: 'clock', label: say('pePartAtt'), value: null, reason: say('peNoAtt') });",
    "      parts.push({ mark: 'clock', label: say('pePartAtt'), value: 0, line: say('peAttLate', { late: 0, days: 0 }), sub: 100 });");
  const e = red(src, function () {
    const cache = fullCache();
    cache.attendance = [];
    const l = load({ role: 'owner', cache: cache, src: src });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(/No attendance on this device/.test(html), 'an empty attendance store read as a perfect record');
  });
  assert(e, 'the no-defaulted-denominator check did not notice an unknown reading as a zero');
});

test('MUTANT must fail: the score rebuilt on every render', () => {
  const src = mutate("    if (scoreMemo.key === key && scoreMemo.map) return scoreMemo.map;",
    "    if (false) return scoreMemo.map;");
  const e = red(src, function () {
    const l = load({ role: 'owner', cache: fullCache(), src: src });
    const m = mdl(l, {});
    l.People._reset();
    l.People.render(m); l.People.render(m);
    assert.strictEqual(l.People._stats().scoreBuilds, 1, 'the index was rebuilt per render');
  });
  assert(e, 'the once-per-signature check did not notice a per-render rebuild');
});

test('MUTANT must fail: an age put on a figure inside a row', () => {
  // Round 7: the row is the one markup (div.act), so the anchor moved with it (changed on purpose).
  // Changed on purpose (the Saathi redesign): the score's cell is `act pe-score` plus its band, so the anchor moved.
  const src = mutate("      + '<div class=\"act pe-score' + band + '\">' + fig(sc ? sc.score : null, { unit: '/100' }) + '</div></a>';",
    "      + '<div class=\"act pe-score' + band + '\">' + fig(sc ? sc.score : null, { unit: '/100', at: Date.now() }) + '</div></a>';");
  const e = red(src, function () {
    const l = load({ role: 'owner', cache: fullCache(), src: src });
    const html = l.People.render(mdl(l, {}));
    assert.deepEqual(figureNotesInRows(html), [], 'a figure inside a row carries a note');
  });
  assert(e, 'the figure-note check did not notice an age inside a row');
});

/* Round 6, item 11 (the audit's D11): THE LIST TODAY'S "Coaching notes to approve (n)" OPENS. People.notesWaiting is
 * the people with a note waiting, one row each (the note their own page shows), and Today counts with it; opened with
 * `params.list` 'notes', People draws exactly those people, under the count's own name. The office holds crewNote and may
 * not decide a note, so it is offered neither the count nor the list. */
function notesCache() {
  const c = fullCache();
  c.coachai = c.coachai.concat([
    { id: 'ca2', crewId: 'd-self', week: '2026-W44', status: 'draft', en: { good: 'a', fix: 'b', tip: 'c' } },
    { id: 'ca3', crewId: 'd-self', week: '2026-W43', status: 'draft', en: { good: 'a', fix: 'b', tip: 'c' } },
    { id: 'ca4', crewId: 'd-ravi', week: '2026-W40', status: 'approved', en: { good: 'a', fix: 'b', tip: 'c' } },
  ]);
  return c;
}
test('R11 the people with a note waiting, one each, and opened with list=notes, exactly those people', () => {
  const l = load({ role: 'owner', cache: notesCache() });
  const who = l.People.notesWaiting({ cache: notesCache() }).map((d) => d.id).sort();
  assert.deepEqual(who, ['d-ravi', 'd-self'], 'the people with a note waiting: ' + JSON.stringify(who));
  const html = l.People.render(mdl(l, { params: { list: 'notes' } }));
  assert(/data-pe-list="notes">Coaching notes to approve \(2\)</.test(html), 'the list is not named as the count is');
  const drawn = (html.match(/data-person="([^"]+)"/g) || []).map((x) => x.slice(13, -1)).filter((v, i, a) => a.indexOf(v) === i).sort();
  assert.deepEqual(drawn, ['d-ravi', 'd-self'], 'the rows drawn: ' + JSON.stringify(drawn));
  assert.strictEqual(l.People.mayDecideNotes('office'), false, 'the office may decide a note');
  const office = load({ role: 'office', user: 'u-office', cache: notesCache() });
  assert(!/data-pe-list="notes"/.test(office.People.render(mdl(office, { params: { list: 'notes' } }))), 'the office was shown the list');
});

test('MUTANT must fail: a person counted once for every note they have waiting', () => {
  const from = "    for (i = 0; i < all.length; i++) if (draftFor(m, all[i])) out.push(all[i]);";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  const l = load({ role: 'owner', cache: notesCache(), src: PE_JS.replace(from,
    "    var notes = rows(m, 'coachai'); for (i = 0; i < all.length; i++) for (var j = 0; j < notes.length; j++) if (notes[j] && notes[j].crewId === all[i].id && notes[j].status === 'draft') out.push(all[i]);") });
  assert.notStrictEqual(l.People.notesWaiting({ cache: notesCache() }).length, 2, 'the mutant counted people once each: this check cannot fail');
});

/* Round 6, items 4 and 5 (the audit's E3, E9, E10, E11), on records written as the old app writes them. A person whose
 * papers are ARCHIVED is not current crew (only `left` was): not in the current list, under their own filter. A
 * licence expiry the old app stored as MILLISECONDS (app.js:11356) is read as a date, so the warning shows. An Aadhaar
 * number shows its last four digits until pressed (maskAadhaar, app.js:1858-1862). */
function r6Crew() {
  const c = fullCache();
  c.drivers = c.drivers.concat([
    { id: 'd-arch', name: 'Archived Person', crewRole: 'driver', status: 'archived', busId: 'b2', docs: {} },
    { id: 'd-ms', name: 'Ms Expiry', crewRole: 'driver', status: 'active', busId: null,
      docs: { license: { number: 'TEST-DL-9', expiry: Date.now() + 10 * DAY - 3600000 },
              aadhaar: { number: '0000 0000 4321' } } },
  ]);
  return c;
}
test('R6 an archived person is not current crew, and is under their own filter', () => {
  const l = load({ role: 'owner', cache: r6Crew() });
  const cur = l.People.render(mdl(l));
  assert(!/data-person="d-arch"/.test(cur), 'an archived person is in the current list');
  l.People.view('archived');
  const arch = l.People.render(mdl(l));
  l.People.view('worst');
  assert(/data-person="d-arch"/.test(arch), 'the archived person is not under the Archived filter');
});
test('R6 a licence expiry stored as milliseconds reads as a date: "expires in 10 days"; an Aadhaar shows its last four', () => {
  const l = load({ role: 'owner', cache: r6Crew() });
  const html = l.People.render(mdl(l, { params: { id: 'd-ms' } }));
  assert(/Expires in 10 days|expires in 10 days/.test(html), 'the millisecond expiry was not read as a date');
  assert(/XXXX XXXX 4321/.test(html) && !/0000 0000 4321/.test(html), 'the Aadhaar number is drawn whole');
});
// The row's line is cut at its end in the list beside an open person: the licence warning leads it (round 6, item 5).
function ruleLicFirst(src) {
  const l = load({ role: 'owner', cache: r6Crew(), src: src });
  const html = l.People.render(mdl(l));
  const row = (html.split('data-person="d-ms"')[1] || '').split('</')[0] + (html.split('data-person="d-ms"')[1] || '').slice(0, 600);
  const sub = /class="sub"[^>]*>([^<]*)</.exec(row);
  assert(sub && /^licence expires in 10 days · /.test(sub[1]), 'the licence warning does not lead the row\'s line: ' + (sub && sub[1]));
}
test('R6 the licence warning leads a person\'s row, so a line cut at its end keeps it', () => { ruleLicFirst(); });
test('MUTANT must fail: the licence warning last on the row again', () => {
  const from = "    var lic = licenceClause(m, d);\n    if (lic) bits.push(lic);\n    bits.push(say('peSubScore', { score: sc && sc.score != null ? sc.score : '—' }));\n    if (sc) bits.push(say('peIncN', null, sc.incidents));";
  const to = "    bits.push(say('peSubScore', { score: sc && sc.score != null ? sc.score : '—' }));\n    if (sc) bits.push(say('peIncN', null, sc.incidents));\n    var lic = licenceClause(m, d);\n    if (lic) bits.push(lic);";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  let red = false;
  try { ruleLicFirst(PE_JS.replace(from, to)); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the warning last: it cannot fail');
});
/* Round 6, item 4: a person found by typing opens on ONE press. The press takes the cursor out of the box, `change`
 * comes again with the same words, and the rows drawn again then were new rows under the finger: the press reached
 * none (the real-browser check: "press 1 on Zz Test Lastrow's row opened nothing"). The same words draw nothing again. */
function ruleFindOnce(src) {
  const l = load({ role: 'owner', cache: r6Crew(), src: src });
  l.People.render(mdl(l));
  l.People.mount();
  let draws = 0, last = '';
  const host = { set innerHTML(v) { draws++; last = v; }, get innerHTML() { return last; } };
  l.win.document.querySelector = (sel) => (sel === '.pe-list' ? host : null);
  const box = { value: 'Ms Exp', closest: (sel) => (sel === '.pe-find' ? {} : null) };
  l.inputs.forEach((fn) => fn({ target: box }));                  // typed
  assert.strictEqual(draws, 1, 'typing did not draw the found rows once: ' + draws);
  assert(/data-person="d-ms"/.test(last), 'the person typed was not found');
  l.changes.forEach((fn) => fn({ target: box }));                 // the press takes the cursor out of the box
  assert.strictEqual(draws, 1, 'the same words drew the rows again, under the press: ' + draws + ' draws');
  box.value = 'Ms Expiry';
  l.inputs.forEach((fn) => fn({ target: box }));                  // new words still draw
  assert.strictEqual(draws, 2, 'new words did not draw the rows: ' + draws);
}
test('R6 a person found by typing opens on one press: the same words do not draw the rows again', () => {
  ruleFindOnce();
});
test('MUTANT must fail: the same words draw the rows again under the press', () => {
  const from = "      if (host.__peQ === q) return;\n";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  let red = false;
  try { ruleFindOnce(PE_JS.replace(from, '')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the rows drawn again: it cannot fail');
});
/* ROUND 6 RETURNED, point 2 (evidence/round6-check/RETURN-ORDER.md): an Aadhaar number shown whole is shown for that
 * one opening, by that one login. Opened again, another person, another screen, a sign-out or another login: masked.
 * A login that may not show it never sees it whole, whatever an earlier login did on the page. (Who may show it is
 * unchanged: the owner and the supervisor.) */
// A press on a person's row (or the page's Back to the list): the element answers [data-person] and nothing else.
function clickPerson(l, id) {
  const node = { getAttribute: (k) => (k === 'data-person' ? id : null) };
  const target = { closest: (sel) => (sel === '[data-person]' ? node : null) };
  for (const h of l.mine()) h({ target: target, preventDefault: function () {} });
}
function r6rAadhaar(src) {
  const l = load({ role: 'owner', cache: r6Crew(), src: src });
  l.People.mount();
  const page = () => l.People.render(mdl(l, { params: { id: 'd-ms' } }));
  const whole = (h) => /0000 0000 4321/.test(h);
  const masked = (h) => /XXXX XXXX 4321/.test(h) && !whole(h);
  let html = page();
  assert(masked(html) && /Show full number/.test(html), 'the number does not open masked, with its button');
  const key = /data-act="peShowNum" data-key="([^"]+)"/.exec(html)[1];
  // Shown by the login on the page, for this opening (pressed only when it is masked: the button is a toggle).
  const show = () => {
    if (!whole(page())) clickAct(l, 'peShowNum', { 'data-key': key });
    assert(whole(page()), 'the press did not show the number');
  };
  // 1. Back to the list and the person opened again.
  show(); clickPerson(l, ''); clickPerson(l, 'd-ms');
  assert(masked(page()), 'opened again, the number is still whole');
  // 2. The tab on another entry of this person (Back and Forward between two openings), the list never drawn.
  let at = '9:5';
  l.win.GsHistory = { arrival: () => at };
  show(); at = '9:6';
  assert(masked(page()), 'another opening of the person, the number is still whole');
  // 3. The next login on the same page, another owner: masked, and offered Show.
  show(); l.win.S.user = { id: 'u-own2', role: 'owner', name: 'B' };
  html = page();
  assert(masked(html) && /Show full number/.test(html), 'the next login sees the number whole');
  // 4. A crew manager next: masked, and no button to show or hide it.
  show(); l.win.S.user = { id: 'u-crew', role: 'crewmanager', name: 'C' };
  html = page();
  assert(masked(html) && !/data-act="peShowNum"/.test(html), 'the crew manager sees it whole, or is offered the button');
  // 5. The same login, now without the right to show it: masked.
  l.win.S.user = { id: 'u-own2', role: 'owner', name: 'B' };
  show(); l.win.S.user = { id: 'u-own2', role: 'crewmanager', name: 'B' };
  assert(masked(page()), 'a login that may not show it sees it whole');
  // 6. Another screen and back.
  l.win.S.user = { id: 'u-own2', role: 'owner', name: 'B' };
  show(); l.People.unmount(); l.People.mount();
  assert(masked(page()), 'another screen and back, the number is still whole');
}
test('R6R an Aadhaar number shown whole is masked again: opened again, another login, another screen', () => r6rAadhaar());
const R6R_AADHAAR = [
  ['the shown number kept for every opening', "    return k !== null && k !== undefined ? 'h' + k : 'o' + openings;", "    return 'o';"],
  ['the shown number kept for the next login', "    return !!(shownFull && shownFull.key === key && mayReveal(m) && u && shownFull.user === String(u.id)",
   "    return !!(shownFull && shownFull.key === key && mayReveal(m) && u"],
  ['a login that may not show it sees it whole', "    return !!(shownFull && shownFull.key === key && mayReveal(m) && u && shownFull.user === String(u.id)",
   "    return !!(shownFull && shownFull.key === key && u && shownFull.user === String(u.id)"],
  ['another screen keeps it whole', "    shownFull = null;                // another screen masks a number shown whole again (round 6 returned, point 2)\n", ''],
  // Round 6 returned twice: the audit's break h16, the button's own lock (step 4 above holds it).
  ['"Show full number" offered to every login that sees the documents (the audit\'s h16)',
   "      if (def.key === 'aadhaar' && num && mayReveal(m)) {", "      if (def.key === 'aadhaar' && num) {"],
];
for (const [what, from, to] of R6R_AADHAAR) {
  test('R6R MUTANT must fail: ' + what, () => {
    assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js: ' + from);
    let red = false;
    try { r6rAadhaar(PE_JS.replace(from, to)); } catch (e) { red = true; }
    assert(red, 'the check stayed green with ' + what);
  });
}

/* ROUND 6 RETURNED, small point 1: "Find a person" keeps its number ("3 found for Ms."): the count goes in as the count,
 * or words.js empties {n} before the values are put in. */
function r6rFound(src) {
  const l = load({ role: 'owner', cache: r6Crew(), src: src });
  l.People.render(mdl(l));
  l.People.mount();
  let last = '';
  const host = { set innerHTML(v) { last = v; }, get innerHTML() { return last; } };
  l.win.document.querySelector = (sel) => (sel === '.pe-list' ? host : null);
  const box = { value: 'Ms Exp', closest: (sel) => (sel === '.pe-find' ? {} : null) };
  l.inputs.forEach((fn) => fn({ target: box }));
  const line = /<p class="pe-count">([^<]*)<\/p>/.exec(last);
  assert(line && /^1 found for Ms Exp\.$/.test(line[1]), 'the found line reads ' + (line && line[1]));
}
test('R6R "Find a person" says how many it found', () => r6rFound());
/* CHANGED ON PURPOSE, round 9 (30 Nov 2026): say() now takes a count named in the values as the count (the fix for
 * "Show  more", which read so on every list that gave its count in the values: evidence/round9/tools/countword9.js in
 * the audit's folder). So a count in the values blanks only where that line is gone too, and this break takes both:
 * the line out of say(), and the count back into the values. What the check holds is unchanged: "1 found for Ms Exp." */
test('R6R MUTANT must fail: the found count goes in as a value again, and say() no longer takes it from there', () => {
  const from = "          : say('peFound', { q: raw }, group(hits.length))) + '</p>';";
  const line = "    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;\n";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  assert(PE_JS.split(line).length === 2, 'say()\'s line for a count in the values is not in people.js once');
  let red = false;
  try { r6rFound(PE_JS.replace(line, '').replace(from, "          : say('peFound', { n: group(hits.length), q: raw })) + '</p>';")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the count blanked');
});

/* ROUND 6B RETURNED, point 2 (evidence/round6b-check/RETURN-ORDER.md): the audit typed "Test Review" into "Find a
 * person" while the server's answer was on its way, and when it arrived the box was empty and the list whole again.
 * The answer now goes through the frame's own redraw, which waits for the box to let go -- and then draws the screen
 * again. So the screen keeps what was typed for the arrival it was typed on, and a redraw draws the box with the words
 * and the people they found. Another arrival, or another login, starts with an empty box. The kept words pressed out
 * of the box (the `change` a press on a found row brings) draw nothing again, as round 6's one-press rule asks. */
function r6brKept(src) {
  const l = load({ role: 'owner', cache: r6Crew(), src: src });
  let arrival = 'k-1';
  l.win.GsHistory = { arrival: () => arrival };
  l.People.render(mdl(l));
  l.People.mount();
  let draws = 0, last = '';
  const host = { set innerHTML(v) { draws++; last = v; }, get innerHTML() { return last; } };
  l.win.document.querySelector = (sel) => (sel === '.pe-list' ? host : null);
  const box = { value: 'Ms Exp', closest: (sel) => (sel === '.pe-find' ? {} : null) };
  l.inputs.forEach((fn) => fn({ target: box }));                  // typed
  assert(/data-person="d-ms"/.test(last), 'the person typed was not found');
  // The frame draws the screen again (the answer arrived, the box let go): the same arrival.
  const again = l.People.render(mdl(l));
  assert(/<input class="field num-in" type="search"[^>]* value="Ms Exp">/.test(again), 'the box was drawn without the words typed in it');
  const list = (again.split('<div class="pe-list"')[1] || '');
  assert(/^ data-pe-q="ms exp">/.test(list), 'the list does not say the words it was drawn for: ' + list.slice(0, 40));
  assert(/data-person="d-ms"/.test(list) && !/data-person="d-arch"|data-person="d-self"/.test(list) && /1 found for Ms Exp\./.test(list),
         'the list drawn again is not the people the words found: ' + list.slice(0, 300));
  // That list -- a new element, as the redraw made it -- pressed out of the box with the same words: nothing drawn again
  // under the press.
  let drawn2 = 0, last2 = '';
  const host2 = { set innerHTML(v) { drawn2++; last2 = v; }, get innerHTML() { return last2; },
                  getAttribute: (k) => (k === 'data-pe-q' ? 'ms exp' : null) };
  l.win.document.querySelector = (sel) => (sel === '.pe-list' ? host2 : null);
  l.changes.forEach((fn) => fn({ target: box }));
  assert.strictEqual(drawn2, 0, 'the kept words drew the found rows again under the press: ' + drawn2 + ' draws');
  void draws;
  // Another arrival: an empty box and the whole list.
  arrival = 'k-2';
  const other = l.People.render(mdl(l));
  assert(!/ value="Ms Exp"/.test(other) && /<div class="pe-list" data-pe-q="">/.test(other), 'another arrival kept the words');
  // Another login on the page, on the first arrival's place: an empty box.
  arrival = 'k-1';
  l.win.S.user = { id: 'u-other', role: 'owner', name: 'Another' };
  const next = l.People.render(mdl(l));
  assert(!/ value="Ms Exp"/.test(next) && /<div class="pe-list" data-pe-q="">/.test(next), 'another login was given the words the last one typed');
}
test('R6BR "Find a person" keeps its words and the people they found through a redraw of the same arrival; another arrival or login starts empty', () => {
  r6brKept();
});
[
  // Round 7: the crew pane is drawn in two parts, the head and the list, so the breaks aim at the same code in its new
  // place (changed on purpose).
  ['the box drawn empty again', "+ header(m, v) + findBox(typed) + tabBar(", "+ header(m, v) + findBox('') + tabBar("],
  ['the whole list drawn under the words', "+ (raw ? foundHtml(m, v, raw) : crewList(m, v)) + '</div>',", "+ crewList(m, v) + '</div>',"],
  ['the words kept for every arrival', "typedFor.user === String(u.id) && typedFor.at === openingNow()", "typedFor.user === String(u.id)"],
  ['the words kept for another login', "typedFor && u && typedFor.user === String(u.id) && typedFor.at", "typedFor && u && typedFor.at"],
  ['the list drawn with the words forgets what it was drawn for', "      if (host.__peQ === undefined && typeof host.getAttribute === 'function') host.__peQ = host.getAttribute('data-pe-q');\n", ''],
].forEach(([what, from, to]) => {
  test('R6BR MUTANT must fail: ' + what, () => {
    assert.equal(PE_JS.split(from).length - 1, 1, 'the mutation target is not in people.js exactly once: ' + from);
    let red = false;
    try { r6brKept(PE_JS.replace(from, to)); } catch (e) { red = true; }
    assert(red, 'the check stayed green: it cannot fail');
  });
});

test('MUTANT must fail: archived crew are current crew again', () => {
  const from = "  function gone(d) { return d.status === 'left' || d.status === 'archived'; }";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  const l = load({ role: 'owner', cache: r6Crew(), src: PE_JS.replace(from, "  function gone(d) { return d.status === 'left'; }") });
  assert(/data-person="d-arch"/.test(l.People.render(mdl(l))), 'the mutant left the archived person out: this check cannot fail');
});
test('MUTANT must fail: a millisecond expiry is read as text again', () => {
  const from = "    if (typeof date === 'number') return isFinite(date) ? date : null;";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  const l = load({ role: 'owner', cache: r6Crew(), src: PE_JS.replace(from, "    if (typeof date === 'number') return null;") });
  assert(!/xpires in 10 days/.test(l.People.render(mdl(l, { params: { id: 'd-ms' } }))), 'the mutant read the date: this check cannot fail');
});
test('MUTANT must fail: the Aadhaar number is drawn whole', () => {
  const from = "    return dg.length < 5 ? '' : 'XXXX XXXX ' + dg.slice(-4);";
  assert(PE_JS.indexOf(from) >= 0, 'the mutation target is not in people.js');
  const l = load({ role: 'owner', cache: r6Crew(), src: PE_JS.replace(from, "    return String(n || '');") });
  assert(/0000 0000 4321/.test(l.People.render(mdl(l, { params: { id: 'd-ms' } }))), 'the mutant masked the number: this check cannot fail');
});

test('MUTANT must fail: a fixed word hard-coded instead of registered', () => {
  const src = mutate("      return card(say('peDocs'), '<p class=\"pe-hidden\">' + esc(say('peDocsHidden')) + '</p>');",
    "      return card(say('peDocs'), '<p class=\"pe-hidden\">Documents are hidden</p>');");
  const e = red(src, function () {
    const l = load({ role: 'office', user: 'u-office', lang: 'hi', src: src,
                     cache: fullCache({ noGps: true }) });
    const leaks = englishLeaks(l.People.render(mdl(l, { params: { id: 'd-ravi' } })));
    assert.deepEqual(leaks, [], 'unregistered English reached a Hindi reader: ' + leaks.join(', '));
  });
  assert(e, 'the Hindi check did not notice a hard-coded English word');
});

test('MUTANT must fail: people.css pinning something to an edge', () => {
  const css = PE_CSS + '\n[data-v2] .pe-bar { position: fixed; bottom: 0; }\n';
  const e = red(css, function () {
    assert.deepEqual(declsOf(css).filter((d) => d.prop === 'position').map((d) => d.sel), []);
  });
  assert(e, 'the no-position check did not notice a fixed bar');
});

test('MUTANT must fail: people.css sizing the desk panel with a px literal', () => {
  // Round 7: the list column is two fifths of the page, no longer twice the rail (changed on purpose).
  const css = PE_CSS.replace('grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);',
                             'grid-template-columns: 320px minmax(0, 1fr);');
  assert(css !== PE_CSS, 'the mutation did not take');
  assert(magicPx(css).length > 0, 'the magic-px check did not notice a 320px panel');
});

/* =====================================================================================================
 * ROUND 6B: each person's reviews, from the server's answer; the face wherever the old app shows one; the log in full
 * ===================================================================================================== */

/* The server's answer for d-ravi (sync_server.crew_perf_answer's shape): 12 reviews in 90 days, 11 that count, average
 * 2.0, score 25. CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): every login is sent
 * the day, the office as the owner, so there is no `dates: false` answer and no `dates` field. */
/* Each answer at a time of its own, as the page gets them: the score is kept by it, and two made in one millisecond read
   as one answer (the check on fewer than ten reviews failed so once on GitHub, 22 Dec). */
let rvAt = 0;
function rvAnswer(o) {
  o = o || {};
  rvAt = Math.max(rvAt + 1, Date.now());
  const n = o.n == null ? 12 : o.n, reviews = [], ids = [];
  for (let i = 0; i < n; i++) {
    const id = 'rv-p-' + i;
    ids.push(id);
    reviews.push(Object.assign({ id: id, stars: i % 2 ? 1 : 3, comment: i === 0 ? LONG_WORDS : 'Test review number ' + i,
      tags: [], source: 'Jaipur', dest: 'Indore', regNo: 'RJ09PA6126', busId: 'b1', confidence: 'high',
      crew: [{ crewId: 'd-ravi', role: 'driver', vias: ['gate', 'duty'] }], date: '2026-11-' + String(20 - (i % 15)).padStart(2, '0') }));
  }
  const counted = o.counted == null ? 11 : o.counted;
  return { state: 'ready', at: rvAt, body: { asOf: Date.now(), days: 90, rule: { minReviews: 10, below: 60 },
    fleet: { n7: 3, n30: 9, avg30: 2.4, low30: 5 }, reviews: reviews,
    crew: { 'd-ravi': { n7: 3, n30: 9, n90: n, low30: 5, counted: counted, avg: 2, score: counted >= 10 ? 25 : null,
                        needsTalk: counted >= 10, ids: ids } } } };
}
const LONG_WORDS = 'The driver was on the phone for the whole night and nobody could sleep because of the loud music '
  + 'and the hard braking at every single town between Jaipur and Indore';

function theirReviews(html) {
  const at = html.indexOf('<h3>Their reviews</h3>');
  if (at < 0) return null;
  return html.slice(at, html.indexOf('</div><div class="card', at) > 0 ? html.indexOf('</div><div class="card', at) : undefined);
}

const R6B_P = [];
function r6bP(name, fn) { R6B_P.push({ name: name, fn: fn }); test(name, () => fn(null)); }

r6bP('R6B Their reviews: the server\'s reviews of this person, the words in full, the bus and how each was traced', (src) => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer() }));
  const card = theirReviews(html);
  assert(card, 'no Their reviews card');
  assert(!/Reviews are traced on the server/.test(html), 'the fixed line is still there');
  assert(/12 reviews in the last 90 days/.test(card), 'the count is not the answer\'s');
  assert.equal((card.match(/class="v2row pe-rv"/g) || []).length, 12, 'not one row per review');
  assert(card.indexOf(LONG_WORDS) >= 0, 'the passenger\'s words are not there in full');
  assert(/Bus RJ09PA6126 · Gate check, Duty board/.test(card), 'a row does not name the bus and how it was traced');
  /* CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md). This held that the office is told once
   * that dates are not shown, and that its rows carry no day. The office is sent the day as the owner is: every row of
   * the office's carries it, the same as the owner's, and nothing says otherwise. */
  assert(!/Dates are not shown/.test(card), 'the office is told it is not shown dates');
  assert.equal((card.match(/Bus RJ09PA6126 · Gate check, Duty board · \d{2}\/11\/2026</g) || []).length, 12,
               'a row of the office\'s does not carry the journey day');
  assert(/data-act="peRvAll" data-person="d-ravi"/.test(card), 'no "See them in Reviews"');
  const own = load({ role: 'owner', cache: fullCache(), src: src });
  const oh = theirReviews(own.People.render(mdl(own, { params: { id: 'd-ravi' }, crewRv: rvAnswer() })));
  // Round 7: a row's second line is a <div class="sub"> in the one row markup (changed on purpose).
  const subs = (h) => (h.match(/<div class="sub">[^<]*<\/div>/g) || []);
  assert(/Bus RJ09PA6126 · Gate check, Duty board · \d{2}\/11\/2026/.test(oh) && !/Dates are not shown/.test(oh),
         'the owner\'s rows do not carry the journey day');
  assert.equal(subs(card).length, 12, 'the office\'s rows were not read: ' + subs(card).length);
  assert.deepEqual(subs(card), subs(oh), 'the office\'s rows are not the owner\'s');
});

r6bP('R6B Their reviews draws the newest twenty and says the rest are in Reviews; nobody\'s reviews say so', (src) => {
  const l = load({ role: 'owner', cache: fullCache(), src: src });
  const many = theirReviews(l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer({ n: 31 }) })));
  assert.equal((many.match(/class="v2row pe-rv"/g) || []).length, 20, 'more than twenty rows on a person\'s page');
  assert(/31 reviews in the last 90 days/.test(many) && /The newest 20 of 31 are here; the rest are in Reviews\./.test(many), 'the cap is not said');
  const none = theirReviews(l.People.render(mdl(l, { params: { id: 'd-self' }, crewRv: rvAnswer() })));
  assert(/No reviews in the last 90 days/.test(none) && !/data-act="peRvAll"/.test(none), 'a person with none: ' + none);
});

r6bP('R6B Their reviews, not on the device: on its way, no connection, a failure with a Retry that asks the server again', async (src) => {
  let asked = 0;
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src,
                   crewReviews: () => { asked++; return new Promise(() => {}); } });
  const wait = theirReviews(l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: { state: 'loading', body: null } })));
  assert(/skeleton/.test(wait) && !/No reviews/.test(wait), 'on its way reads as ' + wait);
  const off = theirReviews(l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: { state: 'offline', body: null } })));
  assert(/Needs a connection/.test(off) && !/No reviews|skeleton/.test(off), 'no connection reads as ' + off);
  const bad = theirReviews(l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: { state: 'failed', body: null } })));
  assert(/Could not be fetched from the server/.test(bad) && /data-state-retry/.test(bad), 'a failure reads as ' + bad);
  // The Retry pressed, through the document's click listeners (ui/states.js's is the one that answers it).
  const id = /data-state-retry="([^"]+)"/.exec(bad)[1];
  const btn = { getAttribute: (k) => (k === 'data-state-retry' ? id : null) };
  const before = asked;
  const ev = { target: { closest: (sel) => (sel === '[data-state-retry]' ? btn : null) }, preventDefault() {} };
  l.clicks.forEach((h) => h(ev));
  assert(asked > before, 'the Retry did not ask the server again');
});

r6bP('R6B the score\'s reviews part is the answer\'s: its figure, how many count and their average; under 10 the dash', (src) => {
  const l = load({ role: 'owner', cache: fullCache(), src: src });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer() }));
  assert(/Reviews · 11 reviews count · average 2\.0/.test(html), 'the part does not say how many count and their average');
  const part = /Reviews · 11 reviews count[^<]*<\/span><span class="drow-v">([\s\S]*?)<\/span><\/div>/.exec(html);
  assert(part && />25</.test(part[1]), 'the part\'s figure is not the answer\'s score: ' + (part && part[1]));
  assert(/Worked out from 4 of 4 parts\./.test(html), 'the reviews part did not join the score');
  const few = l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer({ counted: 6 }) }));
  assert(/Reviews · Fewer than 10 reviews count \(6\)/.test(few) && /Worked out from 3 of 4 parts\./.test(few), 'under ten reads as a figure');
});

r6bP('R6B a new answer is a new score: the score memo keys on the answer, not only the stores', (src) => {
  const l = load({ role: 'owner', cache: fullCache(), src: src });
  const a = l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer({ counted: 6 }) }));
  const b = l.People.render(mdl(l, { params: { id: 'd-ravi' }, crewRv: rvAnswer() }));
  assert(/Worked out from 3 of 4 parts/.test(a) && /Worked out from 4 of 4 parts/.test(b), 'the second answer was drawn with the first one\'s score');
});

r6bP('R6B the face is drawn where the old app draws one: the list row and the page, the joining photo first, a data: picture too', (src) => {
  const cache = fullCache({ noGps: true });
  const DATA_FACE = 'data:image/png;base64,iVBORw0KGgo=';
  cache.drivers[1].photo = DATA_FACE;                                   // d-self: a photo kept inside the record
  cache.drivers[2].docs = { photo: { photo: '/uploads/' + 'c'.repeat(32) + '.jpg' } };   // d-gone: only the Photograph document
  const own = load({ role: 'owner', cache: cache, src: src });
  own.People.setView ? own.People.setView('worst') : null;
  const list = own.People.render(mdl(own));
  assert(new RegExp('<a class="v2row pe-person" href="#" data-person="d-ravi"><span class="lead"><img class="face" src="/uploads/' + 'b'.repeat(32)).test(list), 'the list row has no face');
  assert(list.indexOf('<img class="face" src="' + DATA_FACE + '"') >= 0, 'a data: face is not drawn');
  const page = own.People.render(mdl(own, { params: { id: 'd-ravi' } }));
  assert(/<span class="greet-av"><img class="face" src="\/uploads\/b{32}\.jpg" alt="" width="40" height="40" loading="lazy" referrerpolicy="no-referrer"><\/span>/.test(page), 'the page header has no face');
  // The Photograph document is a face for a login that may see documents, and not for one that may not.
  const ownGone = own.People.render(mdl(own, { params: { id: 'd-gone' } }));
  assert(/<span class="greet-av"><img class="face" src="\/uploads\/c{32}\.jpg"/.test(ownGone), 'the owner is not shown the Photograph document as the face');
  const off = load({ role: 'office', user: 'u-office', cache: cache, src: src });
  const offGone = off.People.render(mdl(off, { params: { id: 'd-gone' } }));
  assert(!/c{32}/.test(offGone), 'the office is shown the Photograph document as a face');
  assert(/<span class="greet-av"><svg/.test(offGone), 'no mark stands where there is no face');
});

r6bP('R6B a PDF is not a face', (src) => {
  const cache = fullCache({ noGps: true });
  cache.drivers[0].photo = '/uploads/' + 'd'.repeat(32) + '.pdf';
  const l = load({ role: 'owner', cache: cache, src: src });
  const page = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(!/<img class="face" src="[^"]*\.pdf/.test(page), 'a PDF is drawn as a face');
});

r6bP('R6B the conversation log shows a note in full, on a row that wraps', (src) => {
  const l = load({ role: 'owner', cache: fullCache(), src: src });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  // Round 7: the second line is div.sub inside div.txt (changed on purpose).
  assert(/<div class="v2row pe-note">[\s\S]*?<div class="sub">He was warned about the night running<\/div>/.test(html), 'the note is not on a full-text row');
  assert(/\.v2row\.pe-note \.sub,[\s\S]*?white-space: pre-wrap;[\s\S]*?overflow: visible;/.test(PE_CSS), 'people.css does not let the note wrap');
});

r6bP('R6B "See them in Reviews" opens Reviews narrowed to this person', async (src) => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
  l.People.mount();
  const went = [];
  l.win.Router = { go: (id, p) => { went.push([id, p]); return true; }, current: () => ({ id: 'people', params: { id: 'd-ravi' } }) };
  clickAct(l, 'peRvAll', { 'data-person': 'd-ravi' });
  assert.deepEqual(went, [['reviews', { crew: 'd-ravi' }]], 'it went ' + JSON.stringify(went));
});

r6bP('R6B the list "Needs a talk (n)" opens is exactly the people the answer marks, lowest figure first', (src) => {
  const l = load({ role: 'office', user: 'u-office', cache: fullCache({ noGps: true }), src: src });
  const ans = rvAnswer();
  ans.body.crew['d-self'] = { n7: 0, n30: 4, n90: 14, low30: 6, counted: 12, avg: 1.5, score: 13, needsTalk: true, ids: [] };
  ans.body.crew['d-gone'] = { n7: 0, n30: 1, n90: 3, low30: 0, counted: 3, avg: 4, score: null, needsTalk: false, ids: [] };
  ans.body.crew['d-elsewhere'] = { n7: 0, n30: 2, n90: 11, low30: 2, counted: 11, avg: 1.9, score: 23, needsTalk: true, ids: [] };
  const html = l.People.render(mdl(l, { params: { list: 'talk' }, crewRv: ans }));
  assert(/<h3 class="pe-listh" data-pe-list="talk">Needs a talk \(3\)<\/h3>/.test(html), 'the list is not named as the count');
  const rows = (html.match(/data-person="([^"]+)"/g) || []).map((x) => x.slice(13, -1));
  assert.deepEqual(rows, ['d-self', 'd-elsewhere', 'd-ravi'], 'the rows are ' + JSON.stringify(rows));
  assert(/A crew member not on this device/.test(html), 'somebody marked but not on this device has no row');
  assert(/data-act="peListAll"/.test(html), 'no way to every person');
  const wait = l.People.render(mdl(l, { params: { list: 'talk' }, crewRv: { state: 'loading', body: null } }));
  assert(/skeleton/.test(wait) && !/Nobody needs a talk|data-person="d-/.test(wait), 'with no answer yet the list is ' + wait.slice(0, 200));
  const off = l.People.render(mdl(l, { params: { list: 'talk' }, crewRv: { state: 'offline', body: null } }));
  assert(/Needs a connection/.test(off) && !/data-person="d-/.test(off), 'with no connection the list is drawn');
});

/* ---------- each round-6b rule, broken once: its check above must go red ---------- */
const R6B_P_MUTANTS = [
  ['Their reviews drawn from nothing again', "    var p = rv && rv.body && C ? C.personOf(rv.body, d.id) : null;\n    if (!p) {\n      if (rv && rv.state === 'offline') return card(say('peReviews')",
   "    var p = null;\n    if (!p) {\n      if (rv && rv.state === 'offline') return card(say('peReviews')", 'R6B Their reviews: the server'],
  // Round 7: the anchor follows the one row markup (changed on purpose).
  ['the passenger\'s words left out', "      + '<div class=\"txt\"><div class=\"t\">' + esc(words) + '</div>'", "      + '<div class=\"txt\"><div class=\"t\">' + esc(words.slice(0, 40)) + '</div>'", 'R6B Their reviews: the server'],
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the dash break went with the office's
  // dateless rows; this takes the day off every row. The cap's break is the same, on the line as it is now.
  ['a row loses the day of its journey', "                 r.date ? dayWords(r.date) : ''].filter(Boolean).join(' \\u00b7 ');",
   "                 ''].filter(Boolean).join(' \\u00b7 ');", 'R6B Their reviews: the server'],
  ['no cap on the rows', '    for (i = 0; i < p.reviews.length && i < RV_CAP; i++) body += rvRow(p.reviews[i], d.id);',
   '    for (i = 0; i < p.reviews.length; i++) body += rvRow(p.reviews[i], d.id);', 'R6B Their reviews draws the newest twenty'],
  ['no connection drawn as on its way', "      if (rv && rv.state === 'offline') return card(say('peReviews'), '<p class=\"pe-hidden\">' + esc(say('peNeedsNet')) + '</p>');",
   '', 'R6B Their reviews, not on the device'],
  ['the reviews part read from nothing', '    parts.push(rvPart(m, d));', "    parts.push({ mark: 'star', label: say('pePartRv'), value: null, reason: say('peRvAsking') });",
   'R6B the score\'s reviews part'],
  ['fewer than ten counted as a figure', "    if (typeof p.score !== 'number' || !isFinite(p.score)) {", "    if (false) {", 'R6B the score\'s reviews part'],
  ['the score memo forgets the answer', "    parts.push('rv:' + (rv ? String(rv.state) + ':' + String(rv.at || 0) : 'none'));", '', 'R6B a new answer is a new score'],
  // Changed on purpose (the Saathi redesign): the row's lead is the face, else the name's first letter on a tint.
  ['no face on the list row', "    var faced = face(m, d, FACE_ROW);", "    var faced = '';", 'R6B the face is drawn'],
  ['the Photograph document a face for the office', '    return root.faceHtml(canDocs(m, d) ? d : { photo: d.photo }, px);',
   '    return root.faceHtml(d, px);', 'R6B the face is drawn'],
  ['the note cut to a line again', '          body += \'<div class="v2row pe-note"><span class="lead">\'', '          body += \'<div class="v2row"><span class="lead">\'', 'R6B the conversation log'],
  ['"See them in Reviews" opens every review', "      if (who && R && typeof R.go === 'function') R.go('reviews', { crew: who });", "      if (who && R && typeof R.go === 'function') R.go('reviews', null);",
   'R6B "See them in Reviews"'],
  ['the talk list is the whole crew', "    if (m && m.params && m.params.list === 'talk' && can(m, 'crewPerf')) {", "    if (false) {", 'R6B the list "Needs a talk (n)"'],
  ['the talk list counts somebody not marked', "    for (k in crew) if (has(crew, k) && crew[k] && crew[k].needsTalk === true) marked.push(k);",
   "    for (k in crew) if (has(crew, k) && crew[k]) marked.push(k);", 'R6B the list "Needs a talk (n)"'],
];
for (const [what, from, to, which] of R6B_P_MUTANTS) {
  test('R6B MUTANT must fail: ' + what, async () => {
    const src = mutate(from, to);
    const checks = R6B_P.filter((c) => c.name.indexOf(which) === 0);
    assert(checks.length >= 1, 'no check named "' + which + '..."');
    let reds = 0;
    for (const c of checks) { try { await c.fn(src); } catch (e) { reds++; } }
    assert(reds > 0, 'the mutant passed "' + which + '": the check cannot fail');
  });
}

/* ===================================================================================================== */
/* =====================================================================================================
 * ROUND 8, item 8 (round8-old-app-features-ui.md section 8): a new PIN for somebody else, and a new name on a login,
 * offered by the server's own rules; the PIN made by the app, shown once, kept nowhere. NO PIN IS PRINTED HERE: what is
 * asserted is its shape and where it went, never its digits.
 * ===================================================================================================== */
function r8cache() {
  const c = fullCache();
  c.users = c.users.concat([{ id: 'u-store', name: 'स्टोर', role: 'store' }, { id: 'u-mech', name: 'मिस्त्री', role: 'mechanic' },
                            { id: 'u-sup2', name: 'दूसरा सुपरवाइज़र', role: 'supervisor' }, { id: 'u-own2', name: 'दूसरा मालिक', role: 'owner' }]);
  return c;
}
// The controls a staff row carries, by row.
function staffActs(l) {
  l.People.tab('staff');
  const html = l.People.render(mdl(l, {}));
  l.People.tab('crew');
  const out = {};
  html.split('<div class="v2row">').slice(1).forEach((r) => {
    const who = (/data-who="([^"]+)"/.exec(r) || [])[1];
    const acts = (r.match(/data-act="(pe(?:Rename|NewPin))" data-who="([^"]+)"/g) || []).map((m) => m.split('"')[1]);
    if (who) out[who] = acts.sort();
  });
  return out;
}
function ruleP81(src) {
  const own = staffActs(load({ role: 'owner', cache: r8cache(), src: src }));
  assert.deepStrictEqual(plainOf(own['u-store']), ['peNewPin', 'peRename'], 'the owner on the store: ' + JSON.stringify(own['u-store']));
  assert.deepStrictEqual(plainOf(own['u-own2']), ['peNewPin', 'peRename'], 'the owner on another owner (may_manage lets him)');
  const sup = staffActs(load({ role: 'supervisor', user: 'u-sup', cache: r8cache(), src: src }));
  assert.deepStrictEqual(plainOf(sup['u-store']), ['peNewPin', 'peRename'], 'the supervisor on the store');
  assert.deepStrictEqual(plainOf(sup['u-mech']), ['peNewPin', 'peRename'], 'the supervisor on a mechanic');
  assert.deepStrictEqual(plainOf(sup['u-office']), ['peRename'], 'the supervisor on the office: the server renames it and gives it no PIN from him');
  assert.deepStrictEqual(plainOf(sup['u-sup2']), ['peRename'], 'the supervisor on another supervisor');
  assert.deepStrictEqual(plainOf(sup['u-own2'] || []), [], 'the supervisor was offered a control on an owner\'s login');
}
const plainOf = (x) => JSON.parse(JSON.stringify(x || []));
test('R8 item 8: New PIN and Rename are offered exactly where the server takes them', () => ruleP81(null));
test('R8 MUTANT must fail: the supervisor may give a PIN to any login', () => {
  let e = null;
  try { ruleP81(mutate("return role === 'supervisor' && SUPERVISOR_MANAGES.indexOf(String(u.role)) !== -1;", "return role === 'supervisor';")); } catch (x) { e = x; }
  assert(e, 'the rule check did not notice a supervisor giving the office a PIN');
});
test('R8 MUTANT must fail: the supervisor may rename an owner', () => {
  let e = null;
  try { ruleP81(mutate("return role === 'supervisor' && String(u.role) !== 'owner';", "return role === 'supervisor';")); } catch (x) { e = x; }
  assert(e, 'the rule check did not notice a supervisor renaming an owner');
});
test('R8 item 8: never on one\'s own row (Me changes one\'s own PIN), and offline the row says so instead', () => {
  const own = staffActs(load({ role: 'owner', cache: r8cache() }));
  assert.deepStrictEqual(plainOf(own['u-boss']), ['peRename'], 'the owner was offered a new PIN for himself');
  const off = load({ role: 'owner', cache: r8cache(), offline: true });
  off.People.tab('staff');
  const html = off.People.render(mdl(off, { offline: true }));
  assert(!/data-act="peNewPin"/.test(html) && !/data-act="peRename"/.test(html) && /Needs a connection/.test(html), 'offline: the controls, or no line');
});

async function newPinRun(o) {
  const l = load({ role: 'owner', cache: r8cache(), src: o && o.src });
  const sent = [], stored = [];
  let refuse = (o && o.refuse) || [];
  l.win.Sync.setPin = function (id, pin) {
    sent.push({ id: id, pin: pin });
    const r = refuse.shift();
    return r ? Promise.reject(new Error('setPin ' + r)) : Promise.resolve(true);
  };
  l.win.localStorage.setItem = function (k, v) { stored.push(String(k) + '=' + String(v)); };
  l.People.mount();
  clickAct(l, 'peNewPin', { 'data-who': 'u-store' });
  for (let i = 0; i < 20 && !l.sheets.some((x) => x.title === 'New PIN for स्टोर') && !l.toasts.length; i++) await new Promise((r) => setTimeout(r, 5));
  return { l: l, sent: sent, stored: stored };
}
test('R8 item 8: a new PIN is asked first, made by the app, sent once, and shown once in its own sheet -- and nowhere else', async () => {
  const { l, sent, stored } = await newPinRun();
  const ask = l.sheets.filter((x) => x.confirm)[0];
  assert(ask && /Give स्टोर \(Storekeeper\) a new PIN\? Their current PIN stops working at once, and they are signed out on every phone\./.test(ask.confirm), 'not asked first, naming the person and the post: ' + JSON.stringify(ask));
  assert.strictEqual(sent.length, 1, 'the PIN was not sent once');
  const pin = sent[0].pin;
  assert(sent[0].id === 'u-store' && /^\d{4}$/.test(pin) && !/^(\d)\1{3}$/.test(pin) && ['1234', '4321', '0123', '2345', '3456', '4567', '5678', '6789', '9876', '0001', '0002', '0003', '0010'].indexOf(pin) < 0, 'not a four-digit PIN that is not an easy one');
  const shown = l.sheets.filter((x) => x.title === 'New PIN for स्टोर');
  assert.strictEqual(shown.length, 1, 'the PIN was not shown once, in its own sheet');
  assert(shown[0].body.indexOf('>' + pin + '<') >= 0 && /it is not saved on this phone/.test(shown[0].body), 'the sheet does not show it, with the old app\'s words');
  assert(!new RegExp('data-[a-z-]+="[^"]*' + pin).test(shown[0].body), 'the PIN is in an attribute');
  assert(!l.toasts.some((t) => String(t.text).indexOf(pin) >= 0), 'the PIN was in a passing note');
  assert(!stored.some((x) => x.indexOf(pin) >= 0) && !l.written.some((w) => JSON.stringify(w).indexOf(pin) >= 0) && !l.logs.warn.concat(l.logs.error).some((m) => m.indexOf(pin) >= 0), 'the PIN was stored, written or logged');
  const others = l.sheets.filter((x) => x.body && x.title !== 'New PIN for स्टोर' && x.body.indexOf(pin) >= 0);
  assert.strictEqual(others.length, 0, 'the PIN is in another sheet');
});
test('R8 item 8: the server\'s "choose a different PIN" makes another; a refusal says so and shows nothing', async () => {
  const a = await newPinRun({ refuse: ['400'] });
  assert.strictEqual(a.sent.length, 2, 'a 400 did not make another PIN');
  assert(a.l.sheets.some((x) => x.title === 'New PIN for स्टोर' && x.body.indexOf('>' + a.sent[1].pin + '<') >= 0), 'the PIN the server took is not the one shown');
  const b = await newPinRun({ refuse: ['403'] });
  assert(b.l.toasts.some((t) => /Not allowed to reset this account/.test(t.text)) && !b.l.sheets.some((x) => x.title === 'New PIN for स्टोर'), 'a refusal: ' + JSON.stringify(b.l.toasts));
});
test('R8 MUTANT must fail: the new PIN is put in a passing note', async () => {
  let e = null;
  try {
    const { l, sent } = await newPinRun({ src: mutate("          newPin = { name: name, pin: made };\n          newPinSheet();", "          newPin = { name: name, pin: made };\n          toast(made, 'ok');\n          newPinSheet();") });
    assert(!l.toasts.some((t) => String(t.text).indexOf(sent[0].pin) >= 0), 'the PIN was in a passing note');
  } catch (x) { e = x; }
  assert(e, 'the check did not notice the PIN in a note');
});

async function renameRun(name, src) {
  const l = load({ role: 'supervisor', user: 'u-sup', cache: r8cache(), fields: { 'pe-rename-name': name }, src: src });
  const asked = [];
  l.win.Sync.renameStaff = function (id, n) { asked.push({ id: id, name: n }); return Promise.resolve({ ok: true, user: { id: id, name: n } }); };
  l.win.Sync.tick = function () { return Promise.resolve(); };
  l.People.mount();
  clickAct(l, 'peRename', { 'data-who': 'u-store' });
  clickAct(l, 'peRenameSave', { 'data-who': 'u-store' });
  for (let i = 0; i < 20 && !l.toasts.length; i++) await new Promise((r) => setTimeout(r, 5));
  return { l: l, asked: asked };
}
test('R8 item 8: Rename keeps the PIN, collapses the spaces, and refuses an empty or unchanged name', async () => {
  const a = await renameRun('  Test   New   Storekeeper ');
  assert.deepStrictEqual(plainOf(a.asked), [{ id: 'u-store', name: 'Test New Storekeeper' }], 'the name sent: ' + JSON.stringify(a.asked));
  const sheet = a.l.sheets.filter((x) => x.title === 'New name for this login')[0];
  assert(sheet && /The PIN does not change\. If this is a different person, give them a New PIN as well\./.test(sheet.body) && /value="स्टोर"/.test(sheet.body), 'the sheet: the name as it is, and the old app\'s line');
  assert(a.l.toasts.some((t) => /Renamed to Test New Storekeeper/.test(t.text)), 'not said: ' + JSON.stringify(a.l.toasts));
  const b = await renameRun('   ');
  assert(b.asked.length === 0 && b.l.toasts.some((t) => /Type a name/.test(t.text)), 'an empty name');
  const c = await renameRun('स्टोर');
  assert(c.asked.length === 0 && c.l.toasts.some((t) => /That is already the name/.test(t.text)), 'the same name');
});

test('R8 item 8: a driver with a login gets "New PIN" on his own page, for the owner and the supervisor', () => {
  for (const role of ['owner', 'supervisor']) {
    const l = load({ role: role, user: role === 'owner' ? 'u-boss' : 'u-sup', cache: r8cache() });
    const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
    assert(/data-act="peNewPin" data-who="u-ravi"/.test(html), role + ': no New PIN on the driver\'s page');
  }
  const l = load({ role: 'owner', cache: r8cache() });
  assert(!/data-act="peNewPin"/.test(l.People.render(mdl(l, { params: { id: 'd-gone' } }))), 'a crew member with no login was offered a PIN');
});

/* Round 8, returned: a new rule written INSIDE the selector list of People's quiet lines made them take its flex, padding
 * and rule, and lose their small dim type (found reading the diff; nothing held it). Each of the three lines is named by
 * a rule that gives it --t6 and --ink-dim, and by none that makes it a flex line or gives it a rule. */
test('R8 returned: People\'s quiet lines keep their small dim type, and none is the staff controls\' line', () => {
  const rules = rulesOf(PE_CSS);
  for (const sel of ['[data-v2] .pe-fresh', '[data-v2] .pe-count', '[data-v2] .pe-parts']) {
    const mine = rules.filter((r) => !r.ctx.length && r.selector.split(',').map((x) => x.trim()).indexOf(sel) >= 0);
    assert(mine.some((r) => r.decls['font-size'] === 'var(--t6)' && r.decls.color === 'var(--ink-dim)'), sel + ' is not small and dim: ' + JSON.stringify(mine.map((r) => r.decls)));
    assert(!mine.some((r) => r.decls.display === 'flex' || 'box-shadow' in r.decls), sel + ' takes the staff controls\' line: ' + JSON.stringify(mine.map((r) => r.selector)));
  }
});

/* =====================================================================================================
 * ROUND 9, item 3 (D20): a crew member's record changed again -- the old app's sheets, for the three logins that
 * write a crew record; salary only with `money`; every write the record read again with only the drawn fields
 * changed (round9-change-and-refuse-ui.md section 3).
 * ===================================================================================================== */
const r9Sheet = (l, title) => l.sheets.filter((s) => s.title && String(s.title).indexOf(title) === 0).slice(-1)[0];
const r9Ids = (body) => (String(body).match(/ id="([^"]+)"/g) || []).map((x) => x.slice(5, -1));
const r9Ticks = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
function r9EditFields(over) {
  return Object.assign({ 'pe-e-name': 'रवि', 'pe-e-phone': '9800000012', 'pe-e-phone2': '9800000013', 'pe-e-joined': '',
                         'pe-e-dob': '1988-04-02', 'pe-e-addr': 'Jaipur', 'pe-e-blood': 'B+', 'pe-e-sal': String(SALARY),
                         'pe-e-emg': 'सीता', 'pe-e-emgph': '9700000044', 'pe-e-emgrel': 'पत्नी', 'pe-e-ref': 'मोहन',
                         'pe-e-refph': '9700000055' }, over || {});
}
function r9Archived() {
  const c = fullCache();
  c.drivers = c.drivers.concat([
    { id: 'd-arch', name: 'हरि', crewRole: 'driver', busId: 'b2', driverSlot: 1, userId: null, status: 'archived',
      archivedAt: Date.now() - 5 * DAY, phone: '9800000077', docs: {}, photo: '', createdAt: 1, updatedAt: 1 }]);
  return c;
}
function r9Duty(l) {
  const calls = [];
  l.win.Duty = { seat: (bus, slot, id) => { calls.push(['seat', bus, slot, id]); return Promise.resolve(true); },
                 unseat: (bus, slot, id) => { calls.push(['unseat', bus, slot, id]); return Promise.resolve(true); } };
  return calls;
}

test('R9.3a Edit details: the old app\'s fields in its order, salary only with money; offered to the three that manage crew, on an active record', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  l.People.mount();
  clickAct(l, 'peEdit', { 'data-person': 'd-ravi' });
  const s1 = r9Sheet(l, 'Edit details');
  assert(s1, 'no Edit details sheet for the owner');
  assert.deepEqual(r9Ids(s1.body), ['pe-e-name', 'pe-e-phone', 'pe-e-phone2', 'pe-e-joined', 'pe-e-dob', 'pe-e-addr', 'pe-e-blood',
                                    'pe-e-sal', 'pe-e-emg', 'pe-e-emgph', 'pe-e-emgrel', 'pe-e-ref', 'pe-e-refph']);
  assert(/value="1988-04-02"/.test(s1.body), 'a date of birth written as text is not in its box');
  const c = load({ role: 'crewmanager', cache: fullCache() });
  c.People.mount();
  clickAct(c, 'peEdit', { 'data-person': 'd-ravi' });
  const s2 = r9Sheet(c, 'Edit details');
  assert(s2 && r9Ids(s2.body).indexOf('pe-e-sal') < 0, 'the crew manager was drawn the salary (or no sheet)');
  const o = load({ role: 'office', user: 'u-office', cache: fullCache() });
  o.People.mount();
  clickAct(o, 'peEdit', { 'data-person': 'd-ravi' });
  assert(!r9Sheet(o, 'Edit details'), 'the office was offered the edit');
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/data-act="peEdit"/.test(html) && /data-act="peArchive"/.test(html) && /data-act="peLeave"/.test(html),
         'Edit details and Archive are not beside Mark as left');
  assert(!/data-act="peEdit"/.test(o.People.render(mdl(o, { params: { id: 'd-ravi' } }))), 'the office sees Edit details');
});

test('R9.3b Edit details writes only what it drew: a date left as shown keeps its stamp, a salary not drawn is kept', () => {
  const P = load({ role: 'owner', cache: fullCache() }).People;
  const d = { id: 'x', name: 'A', joinedAt: 1700000000000, dob: '1988-04-02', salaryMonthly: 15000, busId: 'b1',
              docs: { license: { number: 'L1' } }, someOldField: 'kept' };
  const vals = { name: 'Ram Lal', phone: '9800000001', altPhone: '', joined: P.dayBox(1700000000000), dob: '1988-04-02',
                 address: 'Ajmer', bloodGroup: 'O+', salary: null, emgName: '', emgPhone: '', emgRelation: '', refName: '', refPhone: '' };
  const r = P.editPatch(d, vals);
  assert.strictEqual(r.joinedAt, 1700000000000, 'a joining date left as shown moved');
  assert.strictEqual(r.dob, '1988-04-02', 'a date of birth left as shown was rewritten');
  assert.strictEqual(r.salaryMonthly, 15000, 'a salary that was not drawn was written');
  assert.strictEqual(r.someOldField, 'kept', 'a field the sheet does not draw was lost');
  assert.deepEqual(r.docs, d.docs, 'the documents changed');
  assert.strictEqual(r.busId, 'b1', 'the bus changed');
  assert.strictEqual(r.name, 'Ram Lal');
  const r2 = P.editPatch(d, Object.assign({}, vals, { joined: '2026-01-05', salary: '18,000', dob: '' }));
  assert.strictEqual(r2.joinedAt, new Date(2026, 0, 5).getTime(), 'a changed joining date is not its local midnight');
  assert.strictEqual(r2.salaryMonthly, 18000, 'the salary typed');
  assert.strictEqual(r2.dob, null, 'an emptied date of birth was kept');
});

test('R9.3c Edit details refuses an empty name (nothing written), and asks once about a phone on another active person', async () => {
  const a = load({ role: 'owner', cache: fullCache(), fields: r9EditFields({ 'pe-e-name': '   ' }) });
  a.People.mount();
  clickAct(a, 'peEditSave', { 'data-person': 'd-ravi' });
  await r9Ticks();
  assert.deepEqual(a.written, [], 'an empty name was saved');
  assert(/id="pe-e-name"[^>]*><\/label><span class="pe-err" data-err="pe-e-name"/.test((() => { clickAct(a, 'peEdit', { 'data-person': 'd-ravi' }); return r9Sheet(a, 'Edit details').body; })()),
         'the name has no refusal line under it');
  const b = load({ role: 'owner', cache: fullCache(), confirm: false, fields: r9EditFields({ 'pe-e-phone': '9800000099' }) });
  b.People.mount();
  clickAct(b, 'peEditSave', { 'data-person': 'd-ravi' });
  await r9Ticks();
  const ask = b.sheets.filter((s) => s.confirm)[0];
  assert(ask && /That phone is already on: सुरेश/.test(ask.confirm), 'no question naming the other person: ' + JSON.stringify(ask));
  assert.deepEqual(b.written, [], 'saved although the question was answered no');
  const c = load({ role: 'owner', cache: fullCache(), fields: r9EditFields({ 'pe-e-addr': 'Ajmer' }) });
  c.People.mount();
  clickAct(c, 'peEditSave', { 'data-person': 'd-ravi' });
  await r9Ticks();
  assert.strictEqual(c.sheets.filter((s) => s.confirm).length, 0, 'his own phone was asked about');
  assert.strictEqual(c.written.length, 1, 'the details were not saved');
  assert.strictEqual(c.written[0].rec.address, 'Ajmer');
  assert.strictEqual(c.written[0].rec.salaryMonthly, SALARY);
  assert(c.toasts.some((t) => t.text === 'Details saved'), 'nothing said after the save');
});

test('R9.3d Archive says what is still open first, writes archived and keeps his bus; a seat he held gets its duty row', async () => {
  const l = load({ role: 'owner', cache: fullCache(), confirm: false });
  l.win.DB.all = (store) => Promise.resolve(store === 'trips'
    ? [{ id: 't1', driverId: 'd-ravi', status: 'active', allowance: 5000, expenses: [{ amount: 1200 }] }]
    : [{ id: 'j1', status: 'open', assignees: [{ userId: 'u-ravi' }] }, { id: 'j2', status: 'done', assignedTo: 'u-ravi' }]);
  l.People.mount();
  clickAct(l, 'peArchive', { 'data-person': 'd-ravi' });
  await r9Ticks();
  const ask = l.sheets.filter((s) => s.confirm)[0];
  assert(ask && /an open trip/.test(ask.confirm) && /1 job card still assigned/.test(ask.confirm) && /His login stops/.test(ask.confirm),
         'the question does not say what is open, or that his login stops: ' + JSON.stringify(ask));
  assert.deepEqual(l.written, [], 'archived although the question was answered no');
  const m = load({ role: 'owner', cache: fullCache() });
  m.People.mount();
  clickAct(m, 'peArchive', { 'data-person': 'd-ravi' });
  await r9Ticks();
  assert.strictEqual(m.sheets.filter((s) => s.confirm).length, 0, 'asked although nothing is open (the old app does not)');
  const rec = m.written.filter((w) => w.store === 'drivers')[0];
  assert(rec && rec.rec.status === 'archived' && typeof rec.rec.archivedAt === 'number', 'not archived: ' + JSON.stringify(rec && rec.rec));
  assert.strictEqual(rec.rec.busId, 'b1', 'his bus was taken off the record');
  const row = m.written.filter((w) => w.store === 'dutylog')[0];
  assert(row && row.rec.reason === 'archived' && row.rec.busId === null && row.rec.crewId === 'd-ravi' && !('by' in row.rec),
         'no duty row for the seat he left: ' + JSON.stringify(row));
});

test('R9.3e Bring back is offered in place of Mark as left, and puts him back in his seat through the Duty board\'s writer', async () => {
  const l = load({ role: 'owner', cache: r9Archived() });
  const html = l.People.render(mdl(l, { params: { id: 'd-arch' } }));
  assert(/data-act="peRestore"/.test(html) && !/data-act="peLeave"/.test(html), 'an archived record is not offered Bring back alone');
  const calls = r9Duty(l);
  l.People.mount();
  clickAct(l, 'peRestore', { 'data-person': 'd-arch' });
  await r9Ticks();
  const rec = l.written.filter((w) => w.store === 'drivers')[0];
  assert(rec && rec.rec.status === 'active' && rec.rec.archivedAt === null && typeof rec.rec.rejoinedAt === 'number', 'not active again: ' + JSON.stringify(rec && rec.rec));
  assert.deepEqual(calls, [['seat', 'b2', 'd1', 'd-arch']], 'not put back in his seat by the Duty board\'s writer');
  assert(l.toasts.some((t) => /हरि is back on the roster/.test(t.text)), 'nothing said');
});

test('R9.3f Bring back to a seat someone else holds now asks first, naming him; No writes nothing; Yes takes him off first', async () => {
  const no = load({ role: 'owner', cache: r9Archived(), confirm: false });
  no.cache.drivers.push({ id: 'd-new', name: 'गोपाल', crewRole: 'driver', busId: 'b2', driverSlot: 1, status: 'active', docs: {}, createdAt: 1, updatedAt: 1 });
  const c1 = r9Duty(no);
  no.People.mount();
  clickAct(no, 'peRestore', { 'data-person': 'd-arch' });
  await r9Ticks();
  const ask = no.sheets.filter((s) => s.confirm)[0];
  assert(ask && /Driver 1 on RJ09PA7200 is गोपाल's now/.test(ask.confirm) && /गोपाल comes off it/.test(ask.confirm), 'the question does not name him: ' + JSON.stringify(ask));
  assert.deepEqual(no.written, [], 'No wrote something');
  assert.deepEqual(c1, [], 'No touched a seat');
  const yes = load({ role: 'owner', cache: r9Archived() });
  yes.cache.drivers.push({ id: 'd-new', name: 'गोपाल', crewRole: 'driver', busId: 'b2', driverSlot: 1, status: 'active', docs: {}, createdAt: 1, updatedAt: 1 });
  const c2 = r9Duty(yes);
  yes.People.mount();
  clickAct(yes, 'peRestore', { 'data-person': 'd-arch' });
  await r9Ticks();
  assert.deepEqual(c2, [['unseat', 'b2', 'd1', 'd-new'], ['seat', 'b2', 'd1', 'd-arch']], 'the seats were not changed in that order');
});

test('R9.3g A document\'s number and expiry: drawn for the kinds that carry them, filled from the record, the Aadhaar masked', () => {
  const l = load({ role: 'owner', cache: fullCache() });
  l.People.mount();
  clickAct(l, 'peDocAdd', { 'data-person': 'd-ravi' });
  const s = r9Sheet(l, 'Add a document');
  const numBox = (body) => (/<input[^>]*id="pe-doc-num"[^>]*>/.exec(String(body)) || [''])[0];
  assert(s && / value="RJ14-20110012"/.test(numBox(s.body)) && !/readonly/.test(numBox(s.body)), 'the licence number is not in its own box, editable: ' + numBox(s && s.body));
  assert(/id="pe-doc-exp"/.test(s.body), 'no expiry for a licence');
  assert(/Driving licence number/.test(s.body), 'the number is not named for its document');
  const c = fullCache();
  c.drivers[0].docs.aadhaar = { number: '123456789012', photo: UP_LIC };
  const a = load({ role: 'owner', cache: c });
  a.People.mount();
  clickAct(a, 'peDocAdd', { 'data-person': 'd-ravi', 'data-kind': 'aadhaar' });
  const sa = r9Sheet(a, 'Add a document');
  assert(/ value="XXXX XXXX 9012"/.test(numBox(sa.body)) && / readonly/.test(numBox(sa.body)), 'a stored Aadhaar is not masked and read-only: ' + numBox(sa.body));
  assert(/data-act="peDocNumShow"/.test(sa.body) && /data-act="peDocNumChange"/.test(sa.body), 'no Show full number and Change for the owner');
  assert(!/id="pe-doc-exp"/.test(sa.body), 'an Aadhaar has no expiry');
  const cm = load({ role: 'crewmanager', cache: c });
  cm.People.mount();
  clickAct(cm, 'peDocAdd', { 'data-person': 'd-ravi', 'data-kind': 'aadhaar' });
  assert(!/data-act="peDocNumShow"/.test(r9Sheet(cm, 'Add a document').body), 'the crew manager may see the Aadhaar whole (the open owner question)');
});

function r9MaskCheck(src) {
  const c = fullCache();
  c.drivers[0].docs.aadhaar = { number: '123456789012', photo: UP_LIC };
  const l = load({ role: 'owner', cache: c, src: src || undefined, fields: { 'pe-doc-num': 'XXXX XXXX 9012' } });
  l.People.mount();
  clickAct(l, 'peDocAdd', { 'data-person': 'd-ravi', 'data-kind': 'aadhaar' });   // the stored number, set aside as shown masked
  const prev = c.drivers[0].docs.aadhaar;
  assert.strictEqual(l.People.docEntry(prev, UP_LIC, 'XXXX XXXX 9012', '', 'u-boss').number, '123456789012', 'the mask was saved over the number');
  assert.strictEqual(l.People.docEntry(prev, UP_LIC, '', '', 'u-boss').number, '123456789012', 'an emptied masked box dropped the number (the old app keeps it)');
  clickAct(l, 'peDocNumChange', { 'data-person': 'd-ravi' });
  assert.strictEqual(l.People.docEntry(prev, UP_LIC, '', '', 'u-boss').number, '', 'after Change, an empty box did not empty the number');
}
test('R9.3h A document is written whole: a masked number nobody touched is kept, the expiry is the typed day\'s UTC midnight', () => {
  r9MaskCheck(null);
  const l = load({ role: 'owner', cache: fullCache() });
  const P = l.People;
  const e = P.docEntry({ photo: UP_LIC, photoBack: '/uploads/b.jpg', number: 'RJ14-20110012', verified: true }, UP_LIC, 'RJ14-20110099', '2026-12-09', 'u-boss');
  assert.strictEqual(e.number, 'RJ14-20110099', 'the number typed');
  assert.strictEqual(e.expiry, Date.UTC(2026, 11, 9), 'the expiry is not the day\'s UTC midnight');
  assert.strictEqual(e.photo, UP_LIC); assert.strictEqual(e.photoBack, '/uploads/b.jpg', 'the back was lost');
  assert(!('verified' in e), 'the document was not replaced whole');
});

test('R9.3i A new document needs its photo; one that has a photo takes its number and expiry alone', async () => {
  const none = load({ role: 'owner', cache: fullCache(), fields: { 'pe-doc-kind': 'police', 'pe-doc-exp': '2027-01-10' } });
  none.People.mount();
  clickAct(none, 'peDocSave', { 'data-person': 'd-ravi' });
  await r9Ticks();
  assert.deepEqual(none.written, [], 'a new document with no photo was saved');
  const has = load({ role: 'owner', cache: fullCache(), fields: { 'pe-doc-kind': 'license', 'pe-doc-num': 'RJ14-20110012', 'pe-doc-exp': '2026-12-20' } });
  has.People.mount();
  clickAct(has, 'peDocSave', { 'data-person': 'd-ravi' });
  await r9Ticks();
  assert.strictEqual(has.written.length, 1, 'a document with a photo did not take its expiry alone');
  const lic = has.written[0].rec.docs.license;
  assert(lic.photo === UP_LIC && lic.number === 'RJ14-20110012' && lic.expiry === Date.UTC(2026, 11, 20), 'the licence: ' + JSON.stringify(lic));
  assert(has.toasts.some((t) => t.text === 'Document saved'), 'nothing said');
});

test('R9.3j New joining: the old app\'s form in its order; each refusal under its own field, all at once; nothing written', async () => {
  const l = load({ role: 'owner', cache: fullCache(), fields: { 'pe-crew-role': 'driver', 'pe-name': '', 'pe-phone': '98', 'pe-j-aadhaar': '1234' } });
  l.People.mount();
  clickAct(l, 'peAdd', {});
  const s = r9Sheet(l, 'New joining');
  assert(s, 'no New joining sheet');
  assert.deepEqual(r9Ids(s.body).filter((x) => x !== 'pe-dup'), ['pe-crew-role', 'pe-name', 'pe-phone', 'pe-j-phone2', 'pe-j-lic', 'pe-j-licexp', 'pe-j-aadhaar',
    'pe-j-joined', 'pe-j-dob', 'pe-j-bus', 'pe-j-addr', 'pe-j-blood', 'pe-j-sal', 'pe-j-emg', 'pe-j-emgph', 'pe-j-emgrel', 'pe-j-ref', 'pe-j-refph']);
  for (const id of ['pe-name', 'pe-phone', 'pe-j-lic', 'pe-j-aadhaar']) assert(new RegExp('data-err="' + id + '"').test(s.body), id + ' has no refusal line');
  assert(/Document photos \(licence, Aadhaar, police verification\) are added afterwards/.test(s.body), 'the note about documents later');
  clickAct(l, 'peJoinSave', {});
  await r9Ticks();
  assert.deepEqual(l.written, [], 'a joiner with no name, a short phone, no licence and a short Aadhaar was saved');
  const cm = load({ role: 'crewmanager', cache: fullCache() });
  cm.People.mount();
  clickAct(cm, 'peAdd', {});
  assert(r9Ids(r9Sheet(cm, 'New joining').body).indexOf('pe-j-sal') < 0, 'the crew manager is asked a salary');
});

test('R9.3k New joining writes the old app\'s record, its numbers in the document vault; a bus chosen seats him through the Duty board', async () => {
  const l = load({ role: 'owner', cache: fullCache(), fields: { 'pe-crew-role': 'driver', 'pe-name': 'ram lal', 'pe-phone': '9811111111',
    'pe-j-lic': 'RJ14 2020 0012345', 'pe-j-licexp': '2027-03-01', 'pe-j-aadhaar': '1234 5678 9012', 'pe-j-joined': '2026-11-02',
    'pe-j-bus': 'b2', 'pe-j-blood': 'O+', 'pe-j-sal': '16000', 'pe-j-emg': 'Sita', 'pe-j-emgph': '9700000001' } });
  const calls = r9Duty(l);
  l.People.mount();
  clickAct(l, 'peJoinSave', {});
  await r9Ticks();
  const rec = (l.written.filter((w) => w.store === 'drivers')[0] || {}).rec;
  assert(rec, 'nothing written');
  assert.strictEqual(rec.name, 'Ram Lal', 'the name is not in the old app\'s case');
  assert.strictEqual(rec.busId, null, 'written with a seat before the Duty board\'s writer');
  assert.deepEqual(rec.docs.license, { number: 'RJ14 2020 0012345', at: rec.docs.license.at, by: 'u-boss', expiry: new Date(2027, 2, 1).getTime() }, 'the licence in the vault');
  assert.strictEqual(rec.docs.aadhaar.number, '123456789012', 'the Aadhaar is not its twelve digits');
  assert.strictEqual(rec.joinedAt, new Date(2026, 10, 2).getTime());
  assert(rec.salaryMonthly === 16000 && rec.bloodGroup === 'O+' && rec.emgName === 'Sita', 'the form\'s fields: ' + JSON.stringify(rec));
  assert.deepEqual(calls, [['seat', 'b2', 'd1', rec.id]], 'not seated in the first free driver seat by the Duty board\'s writer');
  // The old app's three duplicate keys: the same Aadhaar or the same licence is asked about before the save.
  const m = mdl(l, {});
  const c = fullCache();
  c.drivers.push({ id: 'd-dupe', name: 'Other', crewRole: 'driver', status: 'archived', phone: '9000000000', license: 'RJ14-2020-0012345',
                   docs: { aadhaar: { number: '123456789012' } }, createdAt: 1, updatedAt: 1 });
  const P2 = load({ role: 'owner', cache: c }).People;
  const mm = Object.assign({}, m, { cache: c });
  assert.strictEqual(P2.duplicates(mm, 'Somebody', '9123456789', '1234 5678 9012', '').length, 1, 'the same Aadhaar is not a duplicate');
  assert.strictEqual(P2.duplicates(mm, 'Somebody', '9123456789', '', 'rj14 2020 0012345').length, 1, 'the same licence is not a duplicate');
});

/* ---- ROUND 9, item 3: each rule broken once ---------------------------------------------------------- */
async function r9Red(src, fn) { try { await fn(src); } catch (e) { return e; } return null; }
test('MUTANT must fail: an archived record offered "Mark as left" again, and no Bring back (round 9, item 3)', async () => {
  const src = mutate("    if (d.status === 'archived') return card(say('peRoll'), btn('peRestore', say('peRestore'), 'btn-primary pe-wide', { person: d.id }));\n", '');
  const e = await r9Red(src, (s) => {
    const l = load({ role: 'owner', cache: r9Archived(), src: s });
    const html = l.People.render(mdl(l, { params: { id: 'd-arch' } }));
    assert(/data-act="peRestore"/.test(html) && !/data-act="peLeave"/.test(html), 'no Bring back');
  });
  assert(e, 'an archived record with no Bring back went unnoticed');
});
test('MUTANT must fail: Edit details rewrites a joining date nobody touched (round 9, item 3)', async () => {
  const src = mutate('if (vals.joined && vals.joined !== dayBox(d.joinedAt)) rec.joinedAt = localMidnight(vals.joined);',
                     'if (vals.joined) rec.joinedAt = localMidnight(vals.joined);');
  const e = await r9Red(src, (s) => {
    const P = load({ role: 'owner', cache: fullCache(), src: s }).People;
    assert.strictEqual(P.editPatch({ id: 'x', joinedAt: 1700000000000 }, { joined: P.dayBox(1700000000000) }).joinedAt, 1700000000000, 'moved');
  });
  assert(e, 'a joining date moved by an untouched save went unnoticed');
});
test('MUTANT must fail: Edit details writes a salary it did not draw (round 9, item 3)', async () => {
  const src = mutate('if (vals.salary !== null && vals.salary !== undefined) rec.salaryMonthly = Number(digitsOf(vals.salary)) || 0;',
                     'rec.salaryMonthly = Number(digitsOf(vals.salary)) || 0;');
  const e = await r9Red(src, (s) => {
    const P = load({ role: 'owner', cache: fullCache(), src: s }).People;
    assert.strictEqual(P.editPatch({ id: 'x', salaryMonthly: 15000 }, { salary: null }).salaryMonthly, 15000, 'the salary');
  });
  assert(e, 'a salary written by a login not drawn it went unnoticed');
});
test('MUTANT must fail: Archive does not ask about open work (round 9, item 3)', async () => {
  const src = mutate('      if (!open.length) return writeArchive(el, d, m);', '      return writeArchive(el, d, m);');
  const e = await r9Red(src, async (s) => {
    const l = load({ role: 'owner', cache: fullCache(), confirm: false, src: s });
    l.win.DB.all = (store) => Promise.resolve(store === 'trips' ? [{ id: 't1', driverId: 'd-ravi', status: 'active', allowance: 5000, expenses: [] }] : []);
    l.People.mount();
    clickAct(l, 'peArchive', { 'data-person': 'd-ravi' });
    await r9Ticks();
    assert.deepEqual(l.written, [], 'archived without asking');
  });
  assert(e, 'an archive that does not ask about an open trip went unnoticed');
});
test('MUTANT must fail: Bring back takes a seat someone holds without asking (round 9, item 3)', async () => {
  const src = mutate('    var other = holderOf(m, busId, key, d.id);\n    if (!other) return writeRestore(el, d, busId, key, null);',
                     '    var other = null;\n    if (!other) return writeRestore(el, d, busId, key, null);');
  const e = await r9Red(src, async (s) => {
    const l = load({ role: 'owner', cache: r9Archived(), confirm: false, src: s });
    l.cache.drivers.push({ id: 'd-new', name: 'गोपाल', crewRole: 'driver', busId: 'b2', driverSlot: 1, status: 'active', docs: {}, createdAt: 1, updatedAt: 1 });
    r9Duty(l);
    l.People.mount();
    clickAct(l, 'peRestore', { 'data-person': 'd-arch' });
    await r9Ticks();
    assert.deepEqual(l.written, [], 'brought back without asking');
  });
  assert(e, 'a seat taken from somebody without a word went unnoticed');
});
test('MUTANT must fail: a masked Aadhaar saved over its own number (round 9, item 3)', async () => {
  const src = mutate("      entry.number = (/^X{4}/i.test(v) || (!v && docNumCur)) ? docNumCur : v;", '      entry.number = v;');
  const e = await r9Red(src, (s) => r9MaskCheck(s));
  assert(e, 'the mask written over the number went unnoticed');
});
test('MUTANT must fail: New joining leaves the licence out of the document vault (round 9, item 3)', async () => {
  const src = mutate('    if (lic) docs.license = {', '    if (false) docs.license = {');
  const e = await r9Red(src, async (s) => {
    const l = load({ role: 'owner', cache: fullCache(), src: s, fields: { 'pe-crew-role': 'driver', 'pe-name': 'Ram', 'pe-phone': '9811111111', 'pe-j-lic': 'RJ14 1', 'pe-j-licexp': '2027-03-01' } });
    l.People.mount();
    clickAct(l, 'peJoinSave', {});
    await r9Ticks();
    const rec = (l.written.filter((w) => w.store === 'drivers')[0] || {}).rec;
    assert(rec && rec.docs.license && rec.docs.license.number === 'RJ14 1', 'no licence in the vault');
  });
  assert(e, 'a joiner\'s licence left out of the vault went unnoticed');
});

/* ROUND 9, ITEM 5: PEOPLE GOES ON (round9-change-and-refuse-ui.md section 5). Past 200, "Show {n} more" under the count
 * line, its number drawn (the word list loaded, as a page has it); a press draws the next 200 in place; at the end no
 * button. (The found list's own button is the same moreBtn; the browser check presses it on the real-shaped records.) */
function r9Crew(src) {
  const cache = fullCache();
  const crew = [];
  for (let i = 0; i < 450; i++) crew.push({ id: 'd9-' + i, name: 'Test Person ' + i, crewRole: 'driver', busId: null, userId: null, status: 'active', docs: {}, photo: '' });
  cache.drivers = crew;
  const l = load({ role: 'owner', cache: cache, src: src });
  let html = l.People.render(mdl(l, {}));
  const rows = (h) => (h.match(/class="v2row pe-person"/g) || []).length;
  assert.strictEqual(rows(html), 200, 'People does not start at 200');
  assert(/data-act="peMore">Show 200 more</.test(html), 'no "Show 200 more" under People: ' + (html.match(/data-act="peMore">[^<]*</) || ['no button'])[0]);
  l.People.mount();
  let last = '';
  const host = { set innerHTML(v) { last = v; }, get innerHTML() { return last; } };
  l.win.document.querySelector = (sel) => (sel === '.pe-list' ? host : null);
  const btn = { getAttribute: (k) => (k === 'data-act' ? 'peMore' : null) };
  const ev = { target: { closest: (sel) => (sel === '[data-act]' ? btn : null) }, preventDefault() {} };
  l.clicks.forEach((h) => h(ev));
  assert.strictEqual(rows(last), 400, 'a press does not draw the next 200 people');
  assert(/data-act="peMore">Show 50 more</.test(last), 'the button does not say what is left (50)');
  l.clicks.forEach((h) => h(ev));
  assert.strictEqual(rows(last), 450, 'the last people are not reached');
  assert(!/data-act="peMore"/.test(last), 'a "Show more" with nothing left');
}
test('R9.5p past 200 people, "Show 200 more", then "Show 50 more", then none', () => r9Crew());
[['"Show more" grows nothing', '    crewLimit += CREW_CAP;\n', ''],
 ['the count in the values blanked again ("Show  more")', "    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;\n", '']].forEach(([what, from, to]) => {
  test('R9.5p MUTANT must fail: ' + what, () => {
    assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target is not in people.js exactly once: ' + from.slice(0, 60));
    let red = false;
    try { r9Crew(PE_JS.replace(from, to)); } catch (e) { red = true; }
    assert(red, 'the check stayed green with ' + what);
  });
});

/* ===================================================================================================
 * INSURANCE CLAIM MAIL (insurance-claim-mail-ui.md section 1, 13): the incident sheet's bus and photos, the claim
 * offered after an Accident, and an Accident's row carrying the claim's state. Loaded with v2/ui/claims.js
 * (`claims: true`), as index.html loads it; each check has a mutant beside it.
 * =================================================================================================== */

function claimPeopleCache() {
  const c = fullCache();
  c.incidents = c.incidents.concat([{ id: 'i-acc', driverId: 'd-ravi', type: 'accident', busId: 'b1', at: Date.now() - 10 * 3600000, cost: 0, note: '' }]);
  c.claims = [];
  c.meta = [{ key: 'garage', insurers: [] }];
  return c;
}
const peClaimRow = (src) => {
  const l = load({ role: 'owner', cache: claimPeopleCache(), claims: true, src: src });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  assert(/data-act="peIncClaim" data-incident="i-acc"/.test(html), 'an Accident\'s row opens its claim');
  assert(/Insurer not told · 3[78] hours left/.test(html), 'the row says the insurer is not told, with the hours left');
  assert(!/data-incident="i1"/.test(html), 'a dent is a plain row');
  const plain = load({ role: 'owner', cache: claimPeopleCache(), src: src });
  assert(!/peIncClaim/.test(plain.People.render(mdl(plain, { params: { id: 'd-ravi' } }))), 'without the claim module, no claim row');
};
test('CLAIM 1 an Accident\'s row carries the claim\'s state and opens the claim sheet', () => peClaimRow());
test('CLAIM 1 MUTANT must fail: the row never carries the claim', () => {
  const from = "if (!C || typeof C.rowState !== 'function' || !can(m, 'logIncident')) return null;";
  assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target moved');
  let red = false;
  try { peClaimRow(PE_JS.replace(from, 'return null;')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the claim row gone');
});

/* insurance-tracker-ui.md 6.6 (frontend slice IN1): an accident closed as not claimed has no hours left on it. Its
 * row says "Not claimed" where the other states are said, at the end of the second line, in that line's own ink, and
 * never the hours. (CHANGED ON PURPOSE, 23 Dec: it was a badge beside the cost, which left "Accident" no room at a desk;
 * the other states had moved already.) */
const peClaimNot = (src) => {
  const c = claimPeopleCache();
  c.claims = [{ id: 'cl-i-acc', incidentId: 'i-acc', closed: { how: 'notclaimed', date: null, why: 'a scratch' } }];
  const l = load({ role: 'owner', cache: c, claims: true, src: src });
  const html = l.People.render(mdl(l, { params: { id: 'd-ravi' } }));
  const row = (/<button type="button" class="v2row" data-act="peIncClaim" data-incident="i-acc">[\s\S]*?<\/button>/.exec(html) || [''])[0];
  assert(row, 'the not-claimed Accident\'s row still opens its claim');
  assert(/Not claimed/.test(row), 'the row says "Not claimed": ' + row);
  assert(!/hours? left|left to tell|Late/.test(row), 'and not the hours left to tell the insurer: ' + row);
  assert(/<span class="pe-claim-dim">Not claimed<\/span><\/div>/.test(row), 'at the end of the second line, no colour and no mark: ' + row);
  assert(!/undefined/.test(row), 'and every part of the row is there: ' + row);
};
test('CLAIM 1b a not-claimed Accident\'s row says "Not claimed", not hours (insurance tracker IN1)', () => peClaimNot());
test('CLAIM 1b MUTANT must fail: the not-claimed branch gone, the row falls through to the hours', () => {
  const from = "    if (st.state === 'notclaimed') {\n";
  assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target moved');
  let red = false;
  try { peClaimNot(PE_JS.replace(from, "    if (false) {\n")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the not-claimed branch gone');
});

const peIncSheet = (src) => {
  const l = load({ role: 'owner', cache: claimPeopleCache(), claims: true, src: src });
  l.People.mount();
  clickAct(l, 'peIncLog', { 'data-person': 'd-ravi' });
  const s = l.sheets.filter((x) => x.body)[0];
  assert(s, 'the incident sheet opened');
  assert(/data-pe-incbus data-bus="b1"/.test(s.body), 'the bus line holds his seat\'s bus');
  assert(/RJ09PA6126/.test(s.body), 'and names it');
  assert(/data-act="peIncBusOther"/.test(s.body), 'with "Not this bus"');
  assert(/name="peIncPhoto"/.test(s.body), 'the sheet takes photos');
};
test('CLAIM 2 the incident sheet names his bus, offers "Not this bus", and takes photos', () => peIncSheet());
test('CLAIM 2 MUTANT must fail: the sheet has no bus line', () => {
  const from = "      + incBusHtml(m, d)\n";
  assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target moved');
  let red = false;
  try { peIncSheet(PE_JS.replace(from, '')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the bus line gone');
});

const peAccSaved = (src) => {
  const l = load({ role: 'owner', cache: claimPeopleCache(), claims: true, src: src,
                   fields: { 'pe-inc-kind': 'accident', 'pe-inc-cost': '', 'pe-inc-note': 'hit a pole' } });
  const host = el('div'), bus = el('div');
  bus.setAttribute('data-bus', 'b1');
  l.win.document.querySelector = function (sel) {
    if (sel === '[data-sheet="incident"] [data-pe-incbus]') return bus;
    if (sel === '[data-sheet="incident"]') return host;
    return null;
  };
  l.People.mount();
  clickAct(l, 'peIncSave', { 'data-person': 'd-ravi' });
  return new Promise((r) => setTimeout(r, 20)).then(() => {
    const w = l.written.filter((x) => x.store === 'incidents')[0];
    assert(w, 'the incident was written');
    assert.strictEqual(w.rec.type, 'accident');
    assert.strictEqual(w.rec.busId, 'b1', 'the incident is written with its bus');
    assert(new RegExp('data-act="pcPrepare" data-incident="' + w.rec.id + '"').test(String(host.innerHTML || '')),
           'after an Accident the sheet offers "Prepare the insurance claim" in place');
    assert(/data-act="pcNotNow"/.test(String(host.innerHTML || '')), 'and "Not now"');
  });
};
test('CLAIM 3 a saved Accident carries its bus and offers the claim in the same sheet', () => peAccSaved());
test('CLAIM 3 MUTANT must fail: the bus is not written', () => {
  const from = "                busId: incBusChosen() };";
  assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target moved');
  return peAccSaved(PE_JS.replace(from, '                busId: null };')).then(() => { throw new Error('the check stayed green'); }, () => {});
});
test('CLAIM 3 MUTANT must fail: the claim is not offered', () => {
  const from = "if (rec.type === 'accident' && root.Claim && typeof root.Claim.open === 'function') { accidentSaved(rec); redraw(); return; }";
  assert.strictEqual(PE_JS.split(from).length, 2, 'the mutation target moved');
  return peAccSaved(PE_JS.replace(from, '')).then(() => { throw new Error('the check stayed green'); }, () => {});
});

Promise.all(later.map((t) => t.p.then(function () { note(t.name, null); },
                                      function (e) { note(t.name, e); })))
  .then(function () {
    console.log(fails ? '\n' + fails + ' failure(s)' : '\nall people checks pass');
    process.exit(fails ? 1 : 0);
  });
