/* Tests for Me (#12) — v2/screens/me.js and v2/ui/me.css. Run: node test_v2_me.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py discovers
 * test_*.js at the root only and does not recurse. A test in v2/ would never
 * run, and a test nobody runs is not a test.
 *
 * Node, no browser, in the shape of test_v2_shell.js and test_v2_words.js: the
 * real v2/ui/icons.js, v2/ui/words.js, v2/ui/states.js, v2/ui/photos.js,
 * v2/fmt.js, v2/caps.js, v2/router.js, v2/cache.js and v2/screens/me.js are
 * loaded in a vm context holding a stub window and a small fake DOM, and the
 * assertions are on the markup STRING the screen returns. me.css is read as
 * TEXT with the brace-depth reader, and every detector is fed input it MUST
 * reject before it is turned on the real file.
 *
 * THE FOUR CHECKS THIS FILE EXISTS FOR, from the slice's own row:
 *
 *   1. There is NO STATE in which the screen draws a heading and no content,
 *      for `driver` and `conductor`. For those two roles this screen is the
 *      whole application, so a blank one is not a cosmetic failure — it is
 *      [E] 8db78e7, the dead end that cost a month of mechanics' time.
 *   2. Every upload URL appears only as an `<img src>` with
 *      `referrerpolicy="no-referrer"` inside `V2.openPhoto` — no anchor, no
 *      copy, no share, no download — and block 5 LOADS NO IMAGE BEFORE A TAP.
 *      `GET /uploads/<name>` authenticates nothing (LIVE-ISSUES 7); a URL that
 *      leaks through a Referer header or a forwarded screenshot cannot be
 *      revoked, so this is a security boundary and not styling.
 *   3. Blocks 4 and 8 are absent for the roles that lack them — absent, not
 *      disabled and not an empty heading.
 *   4. The device card never says "everything else was sent". Under
 *      LIVE-ISSUES 1 a change can have vanished with the screen saying it sent,
 *      so a statement about what the SERVER has must not be invented to make
 *      the card read better.
 *
 * Plus the shared shape every screen slice owes: ONE delegated click listener
 * that returns early on a field BEFORE it reads `[data-act]` (the line the
 * shelf-count regression was missing, predeploy-gate.sh:508), no `.figure-note`
 * inside a row, and every fixed word through `w()`.
 *
 * AND EVERY ONE OF THEM IS MUTATED AT THE BOTTOM OF THIS FILE. A check that
 * cannot fail is decoration, and this repo has shipped a bug behind one, so the
 * suite patches the real source and asserts the right check goes red.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);

let fails = 0;
const later = [];                    // tests whose assertion lands after a promise
function note(name, e) {
  if (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
  else console.log('  ok  ' + name);
}
/* A test that returns a thenable is finished at the END of the run rather than
 * reported as passing before its assertion has run: a write goes through a
 * promise (the location, then DB.put), and a suite that printed "ok" before the
 * record existed would be the decoration this file is written against. */
function test(name, fn) {
  let out;
  try { out = fn(); }
  catch (e) { note(name, e); return; }
  if (out && typeof out.then === 'function') { later.push({ name: name, p: out }); return; }
  note(name, null);
}

/* The Saathi rules are written `:is(html, dialog)[data-v2] ...` (to outrank components.css) and `html[data-density="desk"] ...`:
 * both are scoped to [data-v2] / the v2 page, and both are read here as the `[data-v2]` they stand for, so every
 * check below still runs on every rule. */
const saathiScope = (css) => css.replace(/:is\(html, dialog\)\[data-v2\]/g, '[data-v2]').replace(/html\[data-density="desk"\] /g, '[data-v2][data-density="desk"] ');
const ME_CSS = saathiScope(read(V2('ui', 'me.css')));
const ME_JS = read(V2('screens', 'me.js'));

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

// px literals are for hairlines and radii only — the same PX_OK_PROP as
// test_ui_components.js, test_v2_ui.js and test_v2_shell.js.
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
  for (const bad of ['max-width:900px', 'min-height:44px', 'gap:8px', 'padding-bottom:28px', 'font-size:15px'])
    assert(magicPx('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  for (const fine of ['max-width:var(--read-w)', 'min-height:var(--tap)', 'gap:var(--s5)',
    'box-shadow:inset 0 -1px 0 var(--line)', 'outline-offset:-2px', 'letter-spacing:-0.01em'])
    assert.deepEqual(magicPx('.a{' + fine + '}'), [], 'false positive: ' + fine);
});

test('the literal-colour detector rejects a hex and an hsl and allows a token', () => {
  for (const bad of ['color:#fff', 'background:hsl(30 20% 9%)', 'color:rgba(0,0,0,.5)'])
    assert(literalColour('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  assert.deepEqual(literalColour('.a{color:var(--warn);background:var(--surface)}'), []);
});

/* =====================================================================================================
 * 1. me.css DECLARES NO COLOUR AND NO SIZE OF ITS OWN, AND PINS NOTHING TO AN EDGE
 * ===================================================================================================== */

test('me.css has declarations to check at all: an empty file would pass every rule below vacuously', () => {
  assert(declsOf(ME_CSS).length >= 15, 'only ' + declsOf(ME_CSS).length + ' declarations');
});

test('me.css sizes everything from the 33 tokens: no px literal outside border, outline and box-shadow', () => {
  assert.deepEqual(magicPx(ME_CSS), []);
});

test('me.css declares no colour of its own — every colour is a token reference', () => {
  assert.deepEqual(literalColour(ME_CSS), []);
});

test('every selector in me.css starts with [data-v2], so the file is inert in the live app', () => {
  assert.deepEqual(selectorsOf(ME_CSS).filter((s) => s.indexOf('[data-v2]') !== 0), []);
});

/* §1.4.1: a driver and a conductor get no nav, and NO fixed bottom bar of any
 * kind — including an action bar, because a bar pinned to the bottom edge of a
 * one-screen app reads as a nav that has lost its tabs. The nav's one
 * `position: fixed` lives in components.css; this file declares no position. */
test('me.css pins nothing to any edge: no position declaration at all, so no bar can appear on a nav-less screen', () => {
  assert.deepEqual(declsOf(ME_CSS).filter((d) => d.prop === 'position').map((d) => d.sel + ': ' + d.val), []);
});

test('the desk measure is the --read-w token and the condition carries BOTH clauses, like shell.css', () => {
  const capped = declsOf(ME_CSS).filter((d) => d.prop === 'max-width');
  assert(capped.length >= 1, 'nothing caps the measure at desk');
  for (const d of capped) {
    assert(/var\(--read-w\)/.test(d.val), 'the measure is not the token: ' + d.val);
    assert(d.ctx.some((c) => /min-width:\s*1024px/.test(c)), 'the width clause is missing: ' + d.sel);
    assert(/data-density="desk"/.test(d.sel), 'the density clause is missing: ' + d.sel);
  }
});

test('me.css is inside the Chrome 109 floor and adds no animation', () => {
  const src = stripComments(ME_CSS);
  for (const [why, re] of [['oklch/oklab', /\bokl(ch|ab)\s*\(/], ['color-mix', /\bcolor-mix\s*\(/],
    ['@starting-style', /@starting-style/], ['subgrid', /grid-template-(rows|columns)\s*:\s*subgrid/],
    ['text-wrap', /text-wrap\s*:\s*(balance|pretty)/], ['nesting', /^\s*&[\s.:>+~[{]/m],
    ['@keyframes', /@keyframes/], ['animation', /\banimation\s*:/]])
    assert(!re.test(src), why + ' is outside the floor or is forbidden motion');
});

/* =====================================================================================================
 * 2. THE SCREEN ITSELF — loaded in a stub window with a small fake DOM
 * ===================================================================================================== */

/* A fake element, deliberately thin (test_v2_shell.js's): a fake that answered
 * everything would let a screen that depends on a real layout engine pass here
 * and fail in a browser. */
function el(tag) {
  const e = {
    tag: tag, html: '', attrs: {}, lang: 'en',
    setAttribute: function (k, v) { e.attrs[k] = String(v); },
    getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(e.attrs, k) ? e.attrs[k] : null; },
    removeAttribute: function (k) { delete e.attrs[k]; },
    insertAdjacentHTML: function (p, h) { e.html += String(h); },
    addEventListener: function () {},
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    classList: { add: function () {}, remove: function () {}, contains: function () { return false; } }
  };
  return e;
}

/* v2/shell.js is loaded too, and not for the frame: it is the file that
 * registers the `deviceSheet` word. §1.9 and §4.2 block 6 open the SAME sheet
 * from two doors, so its name is ONE word in one place — the frame's — and a
 * suite that did not load the frame would pass with that label empty. */
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js',
             'caps.js', 'router.js', 'cache.js', 'shell.js', 'login.js', 'screens/me.js'];

/* load(o) -> {win, Me, sheets, photos, logs, clicks, cache}
 *   o.role      the signed-in role
 *   o.lang      'en' | 'hi'
 *   o.cache     the stores this device holds; ABSENT means "not read yet"
 *   o.src       a mutated v2/screens/me.js source, for the mutation tests
 */
function load(o) {
  o = o || {};
  const html = el('html');
  html.lang = o.lang === 'hi' ? 'hi' : 'en';
  html.setAttribute('data-v2', '');
  html.setAttribute('data-density', o.density || 'yard');
  if (o.theme) html.setAttribute('data-theme', o.theme);

  const logs = { warn: [], error: [] };
  const clicks = [];
  const changes = [];
  const sheets = [];
  const photos = [];
  const toasts = [];
  const written = [];
  const cache = o.cache || {};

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
        if (type === 'change') changes.push(fn);
      },
      removeEventListener: function () {},
      getElementById: function () { return null; },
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
    S: { user: o.role ? { id: 'u1', role: o.role, name: 'सुरेश' } : null, route: null, cache: cache },
    Boot: {
      density: function () { return o.density || 'yard'; },
      replica: function () { return { behind: o.behind || 0, complete: o.complete !== false }; }
    },
    Sync: {
      info: function () { return o.sync || { pending: 0, quarantined: 0, reasons: [], lastSyncAt: null }; },
      clearQuarantine: function () { written.push('clearQuarantine'); },
      logout: function () { written.push('logout'); },
      now: function () { return Date.now(); },
      myReviews: function () { return Promise.resolve(null); },
      myCoaching: function () { return Promise.resolve(null); },
      changePin: function () { return Promise.resolve({ here: true }); },
      uploadPhoto: function () { return Promise.resolve(null); }
    },
    DB: { put: function (store, rec) { written.push({ store: store, rec: rec }); return Promise.resolve(rec); } },
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: String(body) }); return {}; },
      closeSheet: function () { sheets.push({ closed: true }); },
      confirmDialog: function (text, opts) { sheets.push({ confirm: text, opts: opts }); return Promise.resolve(true); },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); return {}; }
    }
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  /* The primitives first, then the screen — and the listener count is taken
   * BETWEEN them. `ui/photos.js` has one delegated document listener of its own
   * (it is what opens a tile), so counting every listener on the document would
   * assert about that file rather than about this one. */
  let base = 0;
  // `o.claims` loads v2/ui/claims.js before the screen, as index.html does (insurance-claim-mail).
  const list = o.claims ? SRC.slice(0, -1).concat(['claimrules.js', 'ui/claims.js', 'screens/me.js']) : SRC;
  for (const f of list) {
    if (f === 'screens/me.js') base = clicks.length;
    const src = (o.src && f === 'screens/me.js') ? o.src : read(V2(f));
    vm.runInContext(src, ctx, { filename: V2(f) });
  }
  // v2/cache.js's list of roles whose copy goes at sign-out, as Me reads it: it ships empty, and a case may name some.
  if (o.removeOnSignOut) vm.runInContext('Cache', ctx).REMOVE_ON_SIGN_OUT = o.removeOnSignOut.slice();
  return { win: sandbox, Me: sandbox.Me, sheets: sheets, photos: photos, toasts: toasts,
           logs: logs, clicks: clicks, changes: changes, written: written, cache: cache,
           root: html, base: base, mine: function () { return clicks.slice(base); } };
}

// The frame's own model (shell.js's `model()`), which is all render() is given.
function mdl(l, over) {
  const o = over || {};
  const S = l.win.S;
  const rep = l.win.Boot.replica();
  return {
    route: 'me', params: null, role: (S.user && S.user.role) || null,
    density: o.density || 'yard', user: S.user, cache: l.cache,
    replica: rep, stale: rep.complete !== true, offline: !!o.offline,
    sync: o.sync || l.win.Sync.info()
  };
}

const UPLOAD = '/uploads/' + 'a'.repeat(32) + '.jpg';
const UPLOAD2 = '/uploads/' + 'b'.repeat(32) + '.jpg';
const DAY = 86400000;

// A device holding the own-record rows this screen draws from.
function fullCache(role) {
  const now = Date.now();
  return {
    attendance: [
      { id: 'a1', userId: 'u1', type: 'in', at: now - 3600000, dist: 40, selfie: UPLOAD, late: true },
      { id: 'a2', userId: 'u1', type: 'out', at: now - 90000000, dist: null, selfie: '' },
      { id: 'a3', userId: 'u9', type: 'in', at: now - 1000, dist: 5, selfie: UPLOAD2 }
    ],
    drivers: [{ id: 'd1', userId: 'u1', name: 'सुरेश', busId: 'b1',
                docs: { license: { photo: UPLOAD2, expiry: new Date(now + 11 * DAY).toISOString().slice(0, 10) } } }],
    coachai: [{ id: 'c1', crewId: 'd1', status: 'approved', week: '2026-W44', en: 'One\nTwo\nThree', hi: 'एक\nदो\nतीन' }],
    jobcards: [{ id: 'j1', assignees: [{ userId: 'u1' }], status: 'open' }],
    meta: [{ key: 'garage', name: 'x', biz: 'महालक्ष्मी ट्रैवल्स', locSet: true, lat: 26, lng: 75, radiusM: 200 }],
    users: [{ id: 'u1', name: 'सुरेश', role: role || 'driver' }, { id: 'u2', name: 'राम' }],
    usage: [
      { id: 'u1|' + dayKey(now), userId: 'u1', name: 'सुरेश', role: 'owner', date: dayKey(now),
        screens: { money: 4, attention: 11 }, taps: 90, lastAt: now - 2 * DAY },
      { id: 'u3|' + dayKey(now), userId: 'u3', name: 'मोहन', role: 'supervisor', date: dayKey(now),
        screens: { attention: 2 }, taps: 10, lastAt: now - DAY }
    ]
  };
}

function dayKey(ms) {
  const d = new Date(ms);
  const p = (n) => (n < 10 ? '0' : '') + n;
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

const ROLES = ['owner', 'supervisor', 'store', 'mechanic', 'crewmanager', 'office', 'driver', 'conductor'];
const CREW = ['driver', 'conductor'];

test('me.js loads in a stub window, attaches the three names the frame consumes, and registers itself with Router', () => {
  const l = load({ role: 'driver' });
  for (const n of ['render', 'deviceSheet', 'mount'])
    assert.strictEqual(typeof l.Me[n], 'function', 'Me.' + n + ' is not exported');
  assert.strictEqual(l.win.Router.moduleFor('me'), l.Me, 'the screen did not register itself under "me"');
});

test('Caps still has Me open to all eight roles, so every check below is not passing on an unreachable screen', () => {
  const l = load({ role: 'driver' });
  for (const r of ROLES) assert.strictEqual(l.win.Caps.holds(r, 'me'), true, r + ' cannot reach Me');
});

/* ---- the check this slice exists for: never a heading with no content ---- */

/* Every `<h3>` must be followed by something inside its own card. "Everything
 * exists, just no data" has had at least eight distinct causes and the only
 * symptom anybody ever saw was silence, and for a driver this screen is the
 * whole application. */
function headingsWithoutContent(html) {
  const bad = [];
  const cards = html.split('<div class="card">').slice(1);
  for (const c of cards) {
    const body = c.split('</div>')[0] === '' ? c : c;
    const m = /<h3>(.*?)<\/h3>([\s\S]*)/.exec(body);
    if (!m) continue;
    // What follows the heading, up to this card's end, with tags removed.
    const after = m[2].replace(/<[^>]*>/g, '').replace(/\s+/g, '');
    const elems = /<[a-z]/.test(m[2]);
    if (!after && !elems) bad.push(m[1]);
  }
  return bad;
}

test('the heading detector rejects a card whose heading is followed by nothing, and allows one with a row', () => {
  assert.deepEqual(headingsWithoutContent('<div class="card"><h3>A</h3></div>'), ['A']);
  assert.deepEqual(headingsWithoutContent('<div class="card"><h3>A</h3><div class="drow">x</div></div>'), []);
});

/* The states §4.4 names, each for the two roles whose whole app this is: a
 * device that has read nothing, one that has read and holds nothing, one that
 * holds rows, one that is still filling, one with no signal, and one where a
 * block throws. */
function statesFor(l, role) {
  const poisoned = {};
  Object.defineProperty(poisoned, 'attendance', { get: function () { throw new Error('a store that throws'); },
                                                  enumerable: true });
  return [
    ['a device that has read nothing', mdl(l, {}) ],
    ['a device that has read and holds nothing', Object.assign(mdl(l, {}), { cache: { attendance: [], drivers: [], usage: [], users: [], meta: [] } })],
    ['a device holding rows', Object.assign(mdl(l, {}), { cache: fullCache(role) })],
    ['a device still filling', Object.assign(mdl(l, {}), { cache: fullCache(role), replica: { behind: 5180, complete: false }, stale: true })],
    ['a device with no signal', Object.assign(mdl(l, { offline: true }), { cache: fullCache(role) })],
    ['a desk machine', Object.assign(mdl(l, { density: 'desk' }), { cache: fullCache(role), density: 'desk' })],
    ['a block that throws', Object.assign(mdl(l, {}), { cache: poisoned })]
  ];
}

for (const role of CREW) {
  test('a ' + role + ' is never shown a heading with no content, in any of the seven states §4.4 names', () => {
    const l = load({ role: role, cache: fullCache(role) });
    for (const [why, m] of statesFor(l, role)) {
      const html = l.Me.render(m);
      assert.deepEqual(headingsWithoutContent(html), [], why + ': a heading drew no content');
      // …and the screen is never the empty frame either: the two things this
      // person came for are always there (§4.1's "the first thing").
      assert(/data-act="meCheck"/.test(html), why + ': no check in control');
      assert(/data-act="meSignOut"/.test(html), why + ': no sign out');
      assert(/class="greet"/.test(html), why + ': nothing says whose app this is');
      assert(html.replace(/<[^>]*>/g, '').replace(/\s+/g, '').length > 20, why + ': the body has no words at all');
    }
  });
}

test('a block that throws costs ONE block and not the screen: the other eight still draw, with a reason and a retry', () => {
  const l = load({ role: 'driver' });
  const poisoned = {};
  Object.defineProperty(poisoned, 'attendance', { get: function () { throw new Error('boom'); }, enumerable: true });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: poisoned }));
  assert(/class="state state-error"/.test(html), 'the failed block drew no error state');
  assert(/data-state-retry=/.test(html), 'the failed block drew no Retry');
  assert(/data-act="meCheck"/.test(html) && /data-act="meSignOut"/.test(html),
         'one throw took the rest of the screen with it');
  assert(l.logs.error.length > 0, 'the failure was swallowed with nothing written down');
});

/* ---- §4.1's two shapes: blocks 4 and 8 ---- */

for (const role of ROLES) {
  test('block 4 ("something is wrong with my bus") is present for ' + role + ' exactly when it should be', () => {
    const l = load({ role: role, cache: fullCache(role) });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache(role) }));
    const drawn = /data-act="meReport"/.test(html);
    assert.strictEqual(drawn, CREW.indexOf(role) !== -1,
      role + (drawn ? ' was given' : ' was denied') + ' the bus-fault report');
  });
}

for (const role of ROLES) {
  test('block 8 ("owner only") is present for ' + role + ' exactly when viewAdoption is, and is ABSENT not disabled', () => {
    const l = load({ role: role, cache: fullCache(role) });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache(role) }));
    const owner = l.win.Caps.can(role, 'viewAdoption');
    assert.strictEqual(/data-act="meUsage"/.test(html), owner, role + ' and the who-opened-what row disagree');
    if (!owner) {
      assert(!/data-act="meImport"/.test(html), role + ' was given the import row');
    }
    /* CHANGED ON PURPOSE, round 9 (29 Nov 2026, item 2): Garage setup is drawn for `garageSetup` alone, the server's
     * writers of meta/garage, the owner and the supervisor. It was a row of the owner's block, so the supervisor, who may
     * write the row, never saw it (round9-change-and-refuse-ui.md section 2). Every other login still has none. */
    assert.strictEqual(/data-act="meSetup"/.test(html), l.win.Caps.can(role, 'garageSetup'), role + ' and the garage setup row disagree');
    // A control the person may not use is ABSENT, never greyed: aria-disabled is
    // only ever a write in flight, and no render emits one.
    assert(!/aria-disabled/.test(html), 'a control was drawn disabled rather than absent');
  });
}

/* Round 9, item 2: the old app's Garage setup, for the owner and the supervisor (round9-change-and-refuse-ui.md 2). The
 * sheet holds the old app's fields with the row's values; a field that is wrong keeps Save waiting with its reason (the
 * old app kept the old value silently); the write changes only the fields the sheet drew. */
function r9Setup(src) {
  const l = load({ role: 'supervisor', src: src || undefined });
  const M = l.Me || l.win.Me;
  const g = { key: 'garage', name: 'Mahalaxmi Garage, Jaipur', biz: 'Mahalaxmi Travels', lat: 26.9, lng: 75.8, locSet: true,
              radiusM: 150, lateCutoff: '09:30', labourRate: 250, latePenalty: 50, lateGraceDays: 2, latePenaltyCap: 500, extra: 'kept' };
  const html = M.setupHtml(g);
  for (const v of ['Mahalaxmi Travels', 'Mahalaxmi Garage, Jaipur', '150', '09:30', '250', '50', '500']) assert(html.indexOf('value="' + v + '"') >= 0, 'the sheet does not hold ' + v);
  assert(/Labour rate \(₹ an hour\)/.test(html) && /Set at 26\.90000, 75\.80000/.test(html) && !/aria-disabled/.test(html), 'the sheet: ' + html.replace(/<[^>]*>/g, ' ').slice(0, 200));
  assert.strictEqual(M.setupNeed({ radiusM: '150', lateCutoff: '09:30', labourRate: '0' }), 'meGRateNeeded', 'a labour rate of 0 is taken');
  assert.strictEqual(M.setupNeed({ radiusM: '150', lateCutoff: '9.30', labourRate: '300' }), 'meGLateBad', 'a late time not HH:MM is taken');
  assert.strictEqual(M.setupNeed({ radiusM: '', lateCutoff: '09:30', labourRate: '300' }), 'meGRadiusNeeded', 'a blank distance is taken');
  assert.strictEqual(M.setupNeed({ radiusM: '150', lateCutoff: '25:10', labourRate: '300' }), 'meGLateBad', 'an hour past 23 is taken');
  assert.strictEqual(M.setupNeed({ radiusM: '150', lateCutoff: '09:45', labourRate: '300' }), null, 'a right sheet waits');
  const rec = M.setupRecord(g, { biz: '', name: 'Garage 2', radiusM: '180', lateCutoff: '10:00', labourRate: '300', latePenalty: '', lateGraceDays: '3', latePenaltyCap: '0' }, null);
  assert(rec.labourRate === 300 && rec.radiusM === 180 && rec.lateCutoff === '10:00' && rec.name === 'Garage 2' && rec.biz === 'Mahalaxmi Travels'
         && rec.lat === 26.9 && rec.locSet === true && rec.latePenalty === 0 && rec.lateGraceDays === 3 && rec.extra === 'kept' && rec.key === 'garage',
         'the row written: ' + JSON.stringify(rec));
  const moved = M.setupRecord(g, { biz: 'B', name: 'N', radiusM: '1', lateCutoff: '09:30', labourRate: '1', latePenalty: '0', lateGraceDays: '0', latePenaltyCap: '0' }, { lat: 26.95, lng: 75.85 });
  assert(moved.lat === 26.95 && moved.lng === 75.85 && moved.locSet === true, 'the position the button took is not written');
}
test('round 9, item 2: Garage setup holds the old app\'s fields, waits on a wrong one with its reason, and writes only what it drew', () => r9Setup());
for (const [name, from, to] of [
  ['a labour rate of 0 saved', "    if (!(Number(v.labourRate) > 0)) return 'meGRateNeeded';\n", ''],
  ['a late time not checked', "    if (!hm || Number(hm[1]) > 23 || Number(hm[2]) > 59) return 'meGLateBad';\n", ''],
  ['the row written as the sheet alone, the other fields dropped', "    for (const k in (cur || {})) if (has(cur, k)) g[k] = cur[k];\n", ''],
]) {
  test('round 9 MUTANT must fail: ' + name, () => {
    const src = fs.readFileSync(path.join(ROOT, 'v2', 'screens', 'me.js'), 'utf8');
    assert(src.split(from).length === 2, 'the mutation target is not in me.js exactly once: ' + from.slice(0, 60));
    let red = false;
    try { r9Setup(src.replace(from, to)); } catch (e) { red = true; }
    assert(red, 'the check stayed green with ' + name);
  });
}

test('only the owner holds viewAdoption, so the who-opened-what row is the owner\'s alone', () => {
  const l = load({ role: 'owner' });
  assert.deepEqual(ROLES.filter((r) => l.win.Caps.can(r, 'viewAdoption')), ['owner']);
});

/* =====================================================================================================
 * 3. THE THREE UPLOAD URLS (§4.7, LIVE-ISSUES 7 and 7b) — a security boundary
 * ===================================================================================================== */

/* Rule 1: never a link and never a share affordance. Checked as a property of
 * the whole markup rather than per site, because the next upload URL this
 * screen hands out will be added by somebody who has not read §4.7. */
function linkFailures(html) {
  const bad = [];
  if (/<a[\s>]/i.test(html)) bad.push('an anchor exists at all');
  if (/href=/i.test(html)) bad.push('an href exists');
  if (/target=/i.test(html)) bad.push('a target exists');
  if (/\bdownload\b/i.test(html)) bad.push('a download affordance exists');
  if (/clipboard|copy-link|data-act="[^"]*[Cc]opy|data-act="[^"]*[Ss]hare/.test(html)) bad.push('a copy or share affordance exists');
  return bad;
}

// Rule 2: referrerpolicy="no-referrer" on every <img> whose src is an upload URL.
function imgFailures(html) {
  const bad = [];
  const re = /<img\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (!/referrerpolicy="no-referrer"/.test(m[0])) bad.push(m[0]);
  }
  return bad;
}

test('the link and img detectors reject what they are for', () => {
  assert(linkFailures('<a href="' + UPLOAD + '">x</a>').length >= 2);
  assert(linkFailures('<button data-act="meCopyLink"></button>').length === 1);
  assert.deepEqual(linkFailures('<button type="button" class="photo" data-photo-src="x"></button>'), []);
  assert.deepEqual(imgFailures('<img src="x" referrerpolicy="no-referrer">'), []);
  assert(imgFailures('<img src="' + UPLOAD + '">').length === 1);
});

test('the whole screen holds no anchor, no copy, no share and no download — an upload URL is never a link', () => {
  for (const role of CREW.concat(['owner'])) {
    const l = load({ role: role, cache: fullCache(role) });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache(role) }));
    assert.deepEqual(linkFailures(html), [], role + ': ' + linkFailures(html).join('; '));
    assert.deepEqual(imgFailures(html), [], role + ': an img without referrerpolicy');
  }
});

test('block 3 draws the person\'s own selfie through the photo primitive, so the tile is a BUTTON and carries no-referrer', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
  assert(html.indexOf(UPLOAD) > 0, 'the own selfie is not drawn at all, so this check proves nothing');
  assert(new RegExp('<button[^>]*class="photo"[^>]*data-photo-src="' + UPLOAD + '"').test(html),
         'the thumbnail is not the photo primitive\'s button');
  assert(new RegExp('<img class="photo-img" src="' + UPLOAD + '" alt="" referrerpolicy="no-referrer">').test(html),
         'the thumbnail\'s img is hand-written or missing its referrer policy');
  // NO PHOTOGRAPH OF ANOTHER PERSON (§4.7 rule 4): u9's selfie is in the store
  // and must not be on this person's screen.
  assert.strictEqual(html.indexOf(UPLOAD2) < 0 || !/attendance/.test(html), true);
  const others = l.cache.attendance.filter((a) => a.userId !== 'u1').map((a) => a.selfie).filter(Boolean);
  assert(others.length > 0, 'the fixture holds no other person\'s selfie, so this check proves nothing');
  for (const o of others) {
    const blocks = html.split('data-photo-src="');
    assert(!blocks.some((b) => b.indexOf(o) === 0), 'another person\'s photograph is on this screen');
  }
});

/* Rule 3: WORDS BEFORE PICTURES. Block 5 lists a document by type and expiry in
 * words and loads NO image until an explicit tap — a licence photograph nobody
 * asked to see is an unauthenticated request nobody asked for, and it puts the
 * URL in the cache and history of whatever device is in that person's hand. */
test('block 5 loads no image before a tap: the documents sheet is words, and the URL is only a data attribute', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  const body = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
  assert(/data-act="meDocs"/.test(body), 'there is no documents row to open');
  // Open the sheet the way a person does, through the one delegated listener.
  clickAct(l, 'meDocs');
  const sheet = l.sheets[l.sheets.length - 1];
  assert(sheet && typeof sheet.body === 'string', 'the documents row opened no sheet');
  assert(/<img/i.test(sheet.body) === false, 'the documents sheet loaded a photograph nobody asked to see');
  assert(/ src=/.test(sheet.body) === false, 'the documents sheet made a request');
  assert(sheet.body.indexOf(UPLOAD2) > 0, 'the document URL is not carried at all, so the tap could not work');
  assert(/data-src="/.test(sheet.body), 'the URL is not a data attribute');
  assert.deepEqual(linkFailures(sheet.body), [], 'the documents sheet holds a link');
  // The words: the type and the expiry, and never the number.
  assert(/ड्राइविंग लाइसेंस|Driving licence/.test(sheet.body), 'the document is not named');
  assert(/data-act="mePhoto"/.test(sheet.body), 'there is no explicit tap to see it');
});

test('…and the explicit tap is the ONE path to the bytes: it goes through V2.openPhoto and nowhere else', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  let opened = null;
  l.win.V2.openPhoto = function (src, cap) { opened = { src: src, cap: cap }; return {}; };
  l.mine()[0]({ target: fakeTarget('mePhoto', { src: UPLOAD2, cap: 'x' }), preventDefault: function () {} });
  assert(opened, 'the tap opened nothing');
  assert.strictEqual(opened.src, UPLOAD2);
  // And the real primitive puts it in an <img> with the policy, inside a sheet.
  const l2 = load({ role: 'driver' });
  l2.Me.mount();
  l2.mine()[0]({ target: fakeTarget('mePhoto', { src: UPLOAD2, cap: 'x' }), preventDefault: function () {} });
  const s = l2.sheets[l2.sheets.length - 1];
  assert(s && /<img class="photo-full"[^>]*referrerpolicy="no-referrer"/.test(s.body),
         'the viewer\'s img is missing its referrer policy');
  assert.deepEqual(linkFailures(s.body), [], 'the viewer holds a link');
});

test('the bus-fault sheet offers a capture and no anchor: the third upload URL leaves the same way', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  clickAct(l, 'meReport');
  const s = l.sheets[l.sheets.length - 1];
  assert(s && /<label class="btn photo-add">/.test(s.body), 'the report sheet has no capture control');
  assert(/<input type="file"[^>]*class="sr-only"/.test(s.body), 'the file input is not the clipped label-wrapped one');
  assert(!/display:\s*none/.test(s.body), 'the input was hidden out of the accessibility tree');
  assert.deepEqual(linkFailures(s.body), []);
});

/* =====================================================================================================
 * 4. THE DEVICE CARD SAYS WHAT IS ON THIS PHONE, AND NOTHING ABOUT THE SERVER
 * ===================================================================================================== */

/* LIVE-ISSUES 1: a record dropped on the `updatedAt` comparison returns 200 and
 * the client clears the outbox, so a change can have vanished with the screen
 * saying it sent. A true statement about this phone is available and is what is
 * written; a statement about what the server has is not, and must not be
 * invented to make the card read better. */
const FORBIDDEN = [/everything else was sent/i, /all changes saved/i, /you are up to date/i,
                   /fully synced/i, /nothing left to send/i, /all sent/i, /रिजेक्ट/];

test('the device card never claims what the server has, in any state, and never says "rejected"', () => {
  for (const sync of [{ pending: 0, quarantined: 0, reasons: [], lastSyncAt: Date.now() },
                      { pending: 7, quarantined: 3, reasons: ['job needs before and after photos'], lastSyncAt: null },
                      { pending: 0, quarantined: 0, reasons: [] }]) {
    const l = load({ role: 'driver', cache: fullCache('driver'), sync: sync });
    const m = Object.assign(mdl(l, { sync: sync }), { cache: fullCache('driver') });
    for (const html of [l.Me.render(m), l.Me.deviceSheet(m)]) {
      for (const re of FORBIDDEN) assert(!re.test(html), 'the card claims: ' + re);
      assert(!/rejected|payload/i.test(html), 'the refusal is worded as "rejected" or "payload refused"');
    }
  }
});

test('a refused record is a named refusal with a reason and a Retry — never a question about a clock', () => {
  const sync = { pending: 2, quarantined: 3, reasons: ['job needs before and after photos', 'role may not write this store'], lastSyncAt: Date.now() };
  const l = load({ role: 'driver', cache: fullCache('driver'), sync: sync });
  const html = l.Me.render(Object.assign(mdl(l, { sync: sync }), { cache: fullCache('driver') }));
  assert(/3 records the server would not take/.test(html), 'the count is not stated');
  assert(/They are still on this phone/.test(html), 'what is kept is not stated');
  assert(/job needs before and after photos/.test(html), 'the server\'s own reason is not shown');
  assert(/data-act="meRetry"/.test(html), 'there is no Retry');
  // No dialog about a conflict, ever: no "Overwrite?", no "Save anyway?", no
  // timestamp as a tie-break (v2-contract.md §4.0).
  for (const re of [/overwrite/i, /save anyway/i, /keep mine/i, /keep theirs/i, /which copy/i])
    assert(!re.test(html), 'the screen asks a person to adjudicate a clock: ' + re);
});

/* Round 2, audit A3 option 3: "a refused record needs a way out besides Retry: open it to fix it, or discard it".
 * One row per RECORD now (Sync.refused() names each), and the row opens a sheet with the three ways out. */
const REFUSED = [
  { key: 'jobcards|j1', store: 'jobcards', id: 'j1', reason: 'job needs before and after photos (or a vendor bill) to close', at: 2 },
  { key: 'buses|b9', store: 'buses', id: 'b9', reason: 'role may not write this store', at: 1 },
];
function withRefused(l) {
  const calls = [];
  l.win.Sync.refused = () => REFUSED.slice();
  l.win.Sync.retry = (k) => { calls.push('retry ' + k); return true; };
  l.win.Sync.discard = (k) => { calls.push('discard ' + k); return Promise.resolve(true); };
  l.win.Router.reachable = (id) => id === 'jobcard' || id === 'buses';
  l.win.Router.go = (id, params) => { calls.push('go ' + id + ' ' + JSON.stringify(params)); return true; };
  return calls;
}
test('each refused record is its own row: what it is, the server\'s reason, and a way in', () => {
  const sync = { pending: 2, quarantined: 2, reasons: [REFUSED[0].reason, REFUSED[1].reason], lastSyncAt: Date.now() };
  const cache = Object.assign(fullCache('owner'), { jobcards: [{ id: 'j1', problem: 'Brake noise', status: 'done' }] });
  const l = load({ role: 'owner', cache: cache, sync: sync });
  withRefused(l);
  const html = l.Me.render(Object.assign(mdl(l, { sync: sync }), { cache: cache }));
  assert.strictEqual((html.match(/data-act="meRefusal"/g) || []).length, 2, 'not one row per refused record');
  assert(/data-key="jobcards\|j1"/.test(html) && /data-key="buses\|b9"/.test(html), 'a row does not carry its record');
  assert(/Job card: Brake noise/.test(html), 'the row does not say which card it is: ' + html.slice(html.indexOf('me-refused'), html.indexOf('me-refused') + 400));
  assert(html.indexOf(REFUSED[0].reason) >= 0 && html.indexOf(REFUSED[1].reason) >= 0, 'the server\'s reasons are not shown');
});

test('…its sheet opens it to fix it, sends it again, or discards it -- and a discard is asked first', async () => {
  const sync = { pending: 1, quarantined: 1, reasons: [REFUSED[0].reason], lastSyncAt: Date.now() };
  const l = load({ role: 'owner', cache: fullCache('owner'), sync: sync });
  const calls = withRefused(l);
  l.Me.mount();
  clickAct(l, 'meRefusal', { key: 'jobcards|j1' });
  const sheet = l.sheets.filter((s) => s.body).pop();
  assert(sheet && /data-act="meRefusalOpen"/.test(sheet.body) && /data-act="meRefusalAgain"/.test(sheet.body)
    && /data-act="meRefusalDrop"/.test(sheet.body), 'the sheet does not offer all three ways out: ' + (sheet && sheet.body));
  assert(sheet.body.indexOf(REFUSED[0].reason) >= 0, 'the sheet does not say why');
  clickAct(l, 'meRefusalOpen', { key: 'jobcards|j1' });
  assert(calls.indexOf('go jobcard {"id":"j1"}') >= 0, 'Open did not go to the card: ' + JSON.stringify(calls));
  clickAct(l, 'meRefusalAgain', { key: 'jobcards|j1' });
  assert(calls.indexOf('retry jobcards|j1') >= 0, 'Send it again did not send THAT record again');
  clickAct(l, 'meRefusalDrop', { key: 'jobcards|j1' });
  const asked = l.sheets.filter((s) => s.confirm).pop();
  assert(asked && /cannot be got back/.test(asked.confirm) && asked.opts && asked.opts.danger, 'a discard was not asked first, as a danger');
  await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0));
  assert(calls.indexOf('discard jobcards|j1') >= 0, 'yes to the question did not discard THAT record: ' + JSON.stringify(calls));
  // A record with no screen this person can reach has no Open, only the other two.
  l.win.Router.reachable = () => false;
  clickAct(l, 'meRefusal', { key: 'buses|b9' });
  const sheet2 = l.sheets.filter((s) => s.body).pop();
  assert(!/data-act="meRefusalOpen"/.test(sheet2.body) && /data-act="meRefusalDrop"/.test(sheet2.body), 'an Open that goes nowhere was offered');
});

test('the refusal list caps at five and sends the rest to the device sheet, which holds them all', () => {
  const reasons = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7'];
  const sync = { pending: 0, quarantined: 23, reasons: reasons, lastSyncAt: Date.now() };
  const l = load({ role: 'driver', cache: fullCache('driver'), sync: sync });
  const m = Object.assign(mdl(l, { sync: sync }), { cache: fullCache('driver') });
  const body = l.Me.render(m);
  assert.strictEqual((body.match(/data-act="meRetry"/g) || []).length, 5, 'the body is not capped at five');
  assert(/See all \(7\)/.test(body), 'there is no way to the rest');
  const sheet = l.Me.deviceSheet(m);
  assert.strictEqual((sheet.match(/data-act="meRetry"/g) || []).length, 7, 'the sheet does not hold them all');
});

test('block 6\'s door to the device sheet carries the SAME word as the frame\'s offline button (§1.9)', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
  const m = /<button[^>]*data-act="meDevice"[^>]*>([^<]*)</.exec(html);
  assert(m, 'there is no door to the device sheet');
  assert(m[1].trim().length > 0, 'the door has no word on it: one word in two places went missing');
  assert.strictEqual(m[1].trim(), l.win.w('deviceSheet'), 'Me invented a synonym for the frame\'s sheet');
});

test('with no refusals the list is absent and the facts above it are not (§4.4 empty)', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
  assert(!/data-act="meRetry"/.test(html), 'an empty refusal list was drawn');
  assert(/Waiting to send/.test(html) && /Records on this phone/.test(html), 'the facts went with it');
});

test('a device still filling says what it holds IN WORDS, and no figure in a row carries a note', () => {
  const l = load({ role: 'driver', cache: fullCache('driver'), complete: false, behind: 5180 });
  const m = Object.assign(mdl(l, {}), { cache: fullCache('driver'),
                                        replica: { behind: 5180, complete: false }, stale: true });
  const html = l.Me.render(m);
  assert(/This phone holds [\d,]+ of [\d,]+ records/.test(html), 'the shortfall is not stated');
  assert.deepEqual(figureNotesInRows(html), [], 'a figure inside a row carries a note');
});

/* The ground rule every screen slice inherits: no `at` on a figure inside a
 * row. `at` and `stale` both add `.figure-note` as a BLOCK element, which
 * triples the row height and runs ageWords() once per row. */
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

test('no row on this screen carries a figure note, at either density, in any state', () => {
  for (const role of ROLES) {
    const l = load({ role: role, cache: fullCache(role) });
    for (const [why, m] of statesFor(l, role)) {
      assert.deepEqual(figureNotesInRows(l.Me.render(m)), [], role + ' / ' + why);
    }
  }
});

/* =====================================================================================================
 * 5. THE SHARED SHAPE: ONE DELEGATED LISTENER, AND THE LINE A REGRESSION WAS MISSING
 * ===================================================================================================== */

/* `closest(sel)` is what the handler reads, so a target that answered every
 * selector would make every branch look alive. `field` makes the target answer
 * the FIELD selector as well, which is the regression's exact shape: a count
 * field sitting inside a pressable row. */
function fakeTarget(act, data, field) {
  return {
    closest: function (sel) {
      if (sel === 'input, select, textarea, label, .num') return field ? { tag: 'input' } : null;
      if (sel === '[data-act]') {
        return act ? { getAttribute: function (k) {
          if (k === 'data-act') return act;
          if (data && k.indexOf('data-') === 0) {
            const v = data[k.slice(5)];
            return v == null ? null : v;
          }
          return null;
        } } : null;
      }
      return null;
    }
  };
}

function clickAct(l, act, data) {
  const own = l.mine();
  assert.strictEqual(own.length, 1, 'the screen must install exactly ONE delegated click listener');
  let prevented = false;
  own[0]({ target: fakeTarget(act, data), preventDefault: function () { prevented = true; } });
  return prevented;
}

test('mount installs exactly ONE delegated click listener, and only once however often it is called', () => {
  const l = load({ role: 'driver' });
  assert.strictEqual(l.Me.mount(), true);
  assert.strictEqual(l.Me.mount(), false, 'mount installed a second listener');
  assert.strictEqual(l.mine().length, 1, 'a listener per call: a 200-row list would cost 200');
});

/* The exact line the shelf-count regression was missing
 * (predeploy-gate.sh:508, and the sweep at :1073): a shelf-count field sat
 * inside a pressable row, the row's delegated handler caught the click and the
 * storekeeper was thrown off the screen mid-count. It is read BEFORE
 * `[data-act]`, so a field inside a row can never reach the row's handler. */
test('a click on a field, its label or a .num returns early BEFORE [data-act] is read, so nothing opens', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  const before = l.sheets.length;
  let prevented = false;
  l.mine()[0]({ target: fakeTarget('meReport', null, true), preventDefault: function () { prevented = true; } });
  assert.strictEqual(l.sheets.length, before, 'a tap on a field opened a sheet');
  assert.strictEqual(prevented, false, 'a tap on a field had its default prevented, so typing would not start');
  // …and the same target WITHOUT the field answers, so the check above is not
  // passing because the handler is dead.
  clickAct(l, 'meReport');
  assert.strictEqual(l.sheets.length, before + 1, 'the handler does nothing at all');
});

test('the source reads the field selector before [data-act], as text: an order the live DOM cannot show', () => {
  const src = stripComments(ME_JS);
  const field = src.indexOf("closest('input, select, textarea, label, .num')");
  const act = src.indexOf("closest('[data-act]')");
  assert(field > 0, 'the field guard is not in the file at all');
  assert(act > 0, 'the act lookup is not in the file at all');
  assert(field < act, 'the field guard is read AFTER [data-act], which is the regression');
});

test('a row holding a field is a div and never a pressable button (the other half of the same rule)', () => {
  const l = load({ role: 'owner', cache: fullCache('owner') });
  l.Me.mount();
  clickAct(l, 'mePin');
  const s = l.sheets[l.sheets.length - 1];
  assert(/<label class="num">/.test(s.body), 'the PIN field is not the .num primitive');
  assert(/type="text"/.test(s.body) && /inputmode="numeric"/.test(s.body),
         'a number input changes its value on a mouse wheel: it must be text + inputmode');
  assert(!/type="number"/.test(s.body), 'type="number" was used');
  assert(!/<button[^>]*class="v2row"[^>]*>[\s\S]*?<input/.test(s.body), 'a field sits inside a pressable row');
});

/* Round 9, item 6: a photo is taken first and a check-in with no position is asked about first, so a press takes both
 * now (r9Photo; the question answered yes), where it once wrote at once with neither. CHANGED ON PURPOSE: the fields
 * the record carries, the rule of this check, are as they were. */
function r9Photo(l) {
  l.win.V2.shrinkPhoto = () => Promise.resolve('data:image/jpeg;base64,QUJD');
  l.changes.forEach((fn) => fn({ target: { type: 'file', files: [{ name: 'face.jpg' }] } }));
  return new Promise((res) => setTimeout(res, 0));
}
test('a tap writes attendance with the fields the server stamps and nothing invented', async () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  clickAct(l, 'meCheck', { kind: 'in' });
  await r9Photo(l);
  clickAct(l, 'meCheckSave', { kind: 'in' });
  return new Promise((res) => setTimeout(res, 10)).then(() => {
    const w = l.written.filter((x) => x && x.store === 'attendance')[0];
    assert(w, 'nothing was written');
    for (const k of ['id', 'userId', 'type', 'at', 'lat', 'lng', 'dist', 'selfie', 'late', 'flagged'])
      assert(Object.prototype.hasOwnProperty.call(w.rec, k), 'the record is missing ' + k);
    assert.strictEqual(w.rec.userId, 'u1');
    assert.strictEqual(w.rec.dist, null, 'a distance was invented with no location');
  });
});

test('a bus-fault report keeps v1\'s stable English category, so a v1 device and a v2 device group the same', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  const src = stripComments(ME_JS);
  // The nine values v1 writes (app.js:12138's REPORT_CATS), as the record carries them.
  for (const v of ['Brakes', 'Engine', 'AC', 'Suspension', 'Electrical', 'Tyres', 'Gearbox', 'Body', 'Other']) {
    const key = v === 'AC' ? 'ac' : v.toLowerCase();
    assert(new RegExp("key: '" + key + "'").test(src), 'the ' + key + ' area is missing');
  }
  l.Me.mount();
  clickAct(l, 'meReport');
  const s = l.sheets[l.sheets.length - 1];
  for (const v of ['Brakes', 'Engine', 'AC', 'Other'])
    assert(s.body.indexOf('value="' + v + '"') > 0, 'the option value is not v1\'s: ' + v);
});

test('a report with neither words nor a photo is refused and writes nothing', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  clickAct(l, 'meReport');
  clickAct(l, 'meSend');
  assert.deepEqual(l.written.filter((x) => x && x.store === 'driverreports'), []);
  assert(l.toasts.length > 0 && l.toasts[l.toasts.length - 1].kind === 'warn', 'nothing said why');
});

test('sign out asks, with focus on Stay, and signs out only on a yes', () => {
  const l = load({ role: 'driver' });
  l.Me.mount();
  clickAct(l, 'meSignOut');
  const c = l.sheets.filter((s) => s.confirm)[0];
  assert(c, 'sign out did not ask');
  assert(/stay|रद्द/i.test(c.opts.no), 'the no button is not Stay: ' + c.opts.no);
  assert.strictEqual(c.opts.danger, true);
});

/* Since round 2 a sign-out the person chose takes their kept PIN off the phone, as the old app's does: whatever is
 * still waiting goes only when they next sign in WITH SIGNAL. The question says so, in numbers, before the yes. */
const signOutAsks = (l) => { l.Me.mount(); clickAct(l, 'meSignOut'); const c = l.sheets.filter((x) => x.confirm)[0]; assert(c, 'sign out did not ask'); return String(c.confirm); };
test('with entries waiting, the sign-out question says how many, and that they go at the next sign-in with signal', () => {
  const said = signOutAsks(load({ role: 'driver', sync: { pending: 3, quarantined: 1, reasons: ['x'], lastSyncAt: null } }));
  assert(/\b2 entries are waiting to be sent\b/.test(said), 'the count of entries waiting is not said: ' + said);
  assert(/when you next sign in with signal/.test(said), 'it does not say they go at the next sign-in with signal: ' + said);
  assert(/\b1 change the server refused\b/.test(said), 'the refused change is counted as waiting to go, or not said: ' + said);
  assert(/stay on this phone/.test(said), 'it no longer says the records stay on this phone: ' + said);
  const one = signOutAsks(load({ role: 'driver', sync: { pending: 1, quarantined: 0, reasons: [], lastSyncAt: null } }));
  assert(/\b1 entry is waiting to be sent\b/.test(one), 'one entry is not said as one: ' + one);
});

test('…and with nothing waiting it says that the records stay, and to a role this phone keeps a PIN for, that the next sign-in here needs signal', () => {
  const driver = signOutAsks(load({ role: 'driver' }));
  assert(!/waiting|refused/.test(driver) && /stay on this phone/.test(driver), driver);
  assert(/next sign-in on this phone needs signal/.test(driver), 'a driver is not told his next sign-in here needs signal: ' + driver);
  const owner = signOutAsks(load({ role: 'owner' }));
  assert(/stay on this phone/.test(owner) && !/signal/.test(owner), 'the owner, who never signs in without the server, is told about signal: ' + owner);
});

test('…and a role whose copy goes at sign-out is told so, unless something of theirs is waiting', () => {
  const gone = signOutAsks(load({ role: 'owner', removeOnSignOut: ['owner'] }));
  assert(/taken off this phone/.test(gone) && !/stay on this phone/.test(gone), 'a copy that goes is said to stay: ' + gone);
  const kept = signOutAsks(load({ role: 'owner', removeOnSignOut: ['owner'], sync: { pending: 1, quarantined: 0, reasons: [], lastSyncAt: null } }));
  assert(/stay on this phone/.test(kept) && !/taken off/.test(kept), 'a copy kept for its waiting entry is said to go: ' + kept);
  const other = signOutAsks(load({ role: 'driver', removeOnSignOut: ['owner'] }));
  assert(/stay on this phone/.test(other), 'a role not on the list is told its copy goes: ' + other);
});

test('offline, the three things that need the network say so in the BODY before they are pressed', () => {
  const l = load({ role: 'owner', cache: fullCache('owner'), offline: true });
  const html = l.Me.render(Object.assign(mdl(l, { offline: true }), { cache: fullCache('owner'), offline: true }));
  assert(/Needs a connection/.test(html), 'the PIN row does not say it needs a connection');
  assert(/Sends when there is wifi/.test(html), 'block 2 does not say the photo waits');
  // …and the local writes are still there: they are most of what this app is for.
  assert(/data-act="meCheck"/.test(html) && /class="drow"/.test(html));
});

/* Unknown, zero and stale are three different figures, and the rule holds for a
 * SENTENCE too. `coachai` and `rbreviews` are sent to the manager roles only
 * (v2_perms.py:82, :99 — "crew read their own through /my/coaching"), so a
 * driver's device never holds either store. Reading that absence as "No note
 * yet." would tell the one person the note is about that nothing was written. */
test('a store this device is never sent reads as UNKNOWN, not as empty — the dash, and never "no note yet"', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  const cache = fullCache('driver');
  delete cache.coachai;                                   // what a driver's phone actually holds
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: cache }));
  assert(!/No note yet/.test(html), 'an absent store was drawn as "no note yet"');
  assert(!/No reviews yet/.test(html), 'an absent store was drawn as "no reviews yet"');
  assert(/data-state="unknown"/.test(html), 'nothing on the screen says we do not know');
  /* CHANGED ON PURPOSE, round 6 (item 9). This went on: "a device that DOES hold the store says which empty it is",
   * with a driver holding coachai: []. A driver's phone is never sent the store (v2_perms.py:99), and Cache.load reads
   * a store never sent as [], so that [] was never "I asked, and there are none": the real-browser check found a
   * driver told "No note yet" while the server held the note. For a driver it is still the dash, until /my/coaching
   * answers; and the server's own empty answer is named. */
  const held = Object.assign(fullCache('driver'), { coachai: [] });
  const h2 = l.Me.render(Object.assign(mdl(l, {}), { cache: held }));
  assert(!/No note yet/.test(h2) && /data-state="unknown"/.test(h2), 'a driver\'s never-sent copy of the notes was read as "no note"');
});
async function ruleServerEmpty(src) {
  const l = load({ role: 'driver', cache: fullCache('driver'), src: src });
  l.Me.mount();
  l.win.S.cache = Object.assign(fullCache('driver'), { coachai: [] });
  l.win.Sync.myCoaching = function () { return Promise.resolve({ notes: [] }); };
  clickAct(l, 'meCoaching');
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  assert(/No note yet/.test(l.sheets[l.sheets.length - 1].body), 'the server said there is no note and the sheet does not say so');
}
test('the server\'s own empty answer to a driver is named: "No note yet"', () => ruleServerEmpty());
test('MUTANT must fail: the server\'s empty answer leaves the sheet waiting for ever', async () => {
  const src = mutate("      if (!r || !Array.isArray(r.notes)) return;\n      mine.coaching = r.notes;",
    "      const notes = (r && r.notes) || [];\n      if (!notes.length) return;\n      mine.coaching = notes;");
  let e = null;
  try { await ruleServerEmpty(src); } catch (x) { e = x; }
  assert(e, 'the check did not notice the empty answer left unsaid');
});

test('the coaching sheet keeps its skeleton while the answer is unknown, and says so offline', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  const cache = fullCache('driver');
  delete cache.coachai;
  l.win.S.cache = cache;
  clickAct(l, 'meCoaching');
  const s = l.sheets[l.sheets.length - 1];
  assert(/aria-busy="true"/.test(s.body), 'the sheet claimed an empty it had not asked about');
  assert(!/No note yet/.test(s.body));
});

/* Round 6, item 9 (REPORT.md E12). The server sends each language of a note as three parts, `{ good, fix, tip }`
 * (coach_ai.py:44-47), and the old app draws them in that order, one line each (app.js:2611-2613). Taken with
 * String() they read "[object Object]"; 315 such notes exist. */
const PARTS_NOTE = { id: 'c2', crewId: 'd1', status: 'approved', week: '2026-W46',
  en: { good: 'Smooth braking all week', fix: 'Left the depot 20 minutes late twice', tip: 'Check the tyres before the night run' },
  hi: { good: 'पूरे हफ्ते ब्रेक आराम से लगाए', fix: 'दो बार डिपो से 20 मिनट देर से निकले', tip: 'रात की गाड़ी से पहले टायर देखें' } };
/* A driver's phone is never sent `coachai` (v2_perms.py:99), and Cache.load reads a store never sent as [], so the
 * note comes from the server's own answer, /my/coaching, as the driver's sheet asks for it (round 6, item 9; the
 * real-browser check found the sheet saying "No note yet" while the server held the note). */
async function noteSheet(l) {
  l.Me.mount();
  l.win.S.cache = Object.assign(fullCache('driver'), { coachai: [] });   // what a driver's phone holds
  l.win.Sync.myCoaching = function () { return Promise.resolve({ notes: [PARTS_NOTE] }); };
  clickAct(l, 'meCoaching');
  for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
  return l.sheets[l.sheets.length - 1].body;
}
async function ruleNoteParts(src) {
  const en = await noteSheet(load({ role: 'driver', cache: fullCache('driver'), src: src }));
  assert(!/object Object/.test(en), 'a note in three parts was drawn as "[object Object]"');
  assert(!/No note yet/.test(en), 'the driver was told "No note yet" while the server held a note');
  const lines = (en.match(/<p class="me-note">([^<]*)<\/p>/g) || []).map((p) => p.replace(/<[^>]*>/g, ''));
  assert.deepStrictEqual(lines, [PARTS_NOTE.en.good, PARTS_NOTE.en.fix, PARTS_NOTE.en.tip],
    'the three parts are not drawn, one line each, in the old app\'s order: ' + JSON.stringify(lines));
  const hi = await noteSheet(load({ role: 'driver', lang: 'hi', cache: fullCache('driver'), src: src }));
  assert(hi.indexOf(PARTS_NOTE.hi.fix) > 0 && hi.indexOf(PARTS_NOTE.en.fix) < 0, 'a Hindi reader is not shown the Hindi parts');
}
test('a driver\'s coaching note, asked of the server, draws what went well, what to fix and the tip, one line each, in the reader\'s language', () => ruleNoteParts());

/* Round 6, item 5 (REPORT.md E9). The old app stores a document's expiry as milliseconds (app.js:11356), and
 * Date.parse of a number gives nothing: a licence entered there read "Expires 1765..." and never ran out. */
/* CHANGED ON PURPOSE (round 9, item 11): inside a month the sheet says an expiry the way the row does, "Expires in
 * 10 days", so the row and its sheet agree; the date is said beyond a month and once it has passed. So the date case
 * is 60 days off now (it was 10), and the 10-day case says its days. The rule held is the same: a stamp stored as
 * milliseconds is read as a date, never drawn raw. */
function ruleExpiryMs(src) {
  const now = Date.now();
  const words = (t) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  [[now + 10 * DAY, 'Expires in ', '10 days'], [now + 60 * DAY, 'Expires '], [now - 3 * DAY, 'Ran out ']].forEach(([when, lead, days]) => {
    const cache = fullCache('driver');
    cache.drivers[0].docs = { license: { photo: UPLOAD2, expiry: when } };
    const l = load({ role: 'driver', cache: cache, src: src });
    l.Me.mount();
    l.win.S.cache = cache;
    clickAct(l, 'meDocs');
    const body = l.sheets[l.sheets.length - 1].body;
    const want = lead + (days || words(when));
    assert(body.indexOf(want) >= 0, 'a licence stored as milliseconds does not read "' + want + '"');
    assert(!/\b1[0-9]{12}\b/.test(body), 'the expiry was drawn as a raw number of milliseconds');
  });
}
test('a document expiry the old app stored as milliseconds reads as a date, and one that has passed says it ran out', () => {
  ruleExpiryMs();
});

/* =====================================================================================================
 * 6. §4.3 — THE WHO-OPENED-WHAT READOUT
 * ===================================================================================================== */

test('the usage index is built ONCE per content signature — never per render and never per row', () => {
  const l = load({ role: 'owner', cache: fullCache('owner') });
  const m = Object.assign(mdl(l, {}), { cache: l.cache });
  l.Me._reset();
  l.Me.render(m);
  l.Me.render(m);
  l.Me.render(m);
  assert.strictEqual(l.Me._stats().usageBuilds, 1, 'the aggregate was rebuilt per render');
  // A new signature rebuilds it exactly once more.
  l.cache.usage = l.cache.usage.concat([{ id: 'u4|x', userId: 'u4', name: 'n', date: dayKey(Date.now()),
                                          screens: {}, taps: 1, lastAt: Date.now() }]);
  l.Me.render(m);
  l.Me.render(m);
  assert.strictEqual(l.Me._stats().usageBuilds, 2, 'a changed store did not rebuild, or rebuilt twice');
});

test('the sheet orders Money-openers first, is not pressable, and names who never signed in', () => {
  const l = load({ role: 'owner', cache: fullCache('owner') });
  l.Me.mount();
  clickAct(l, 'meUsage');
  const s = l.sheets[l.sheets.length - 1];
  assert(s, 'the row opened no sheet');
  assert(/role="tablist"/.test(s.body) && /data-days="7"/.test(s.body) && /data-days="30"/.test(s.body),
         'the two period tabs are missing');
  assert(/aria-selected="true"[^>]*data-days="7"/.test(s.body), '7 days is not the selected tab');
  // The owner's own rows appear like anybody's: a record of who looked at the
  // money that excludes the person who asked for it is a different record.
  assert(s.body.indexOf('सुरेश') > 0, 'the owner is not in his own readout');
  assert(s.body.indexOf('सुरेश') < s.body.indexOf('मोहन'), 'Money-openers are not first');
  assert(!/<button[^>]*class="v2row"/.test(s.body.split('Never signed in')[0]),
         'a person row is pressable: there is nowhere to go');
  assert(/Never signed in/.test(s.body) && s.body.indexOf('राम') > 0, 'nobody is listed as never signed in');
  // And no promise of privacy the row does not have (§4.3's copy consequence).
  for (const re of [/only you can see/i, /private/i, /nobody else/i])
    assert(!re.test(s.body), 'the sheet promises privacy it does not have: ' + re);
});

test('the usage sheet caps at 200 with a remainder line, and never windows by drawing 2,000 rows', () => {
  const rows = [];
  const today = dayKey(Date.now());
  for (let i = 0; i < 246; i++) {
    rows.push({ id: 'p' + i + '|' + today, userId: 'p' + String(1000 + i), name: 'n' + i, date: today,
                screens: {}, taps: i, lastAt: Date.now() - i });
  }
  const cache = Object.assign(fullCache('owner'), { usage: rows, users: [] });
  const l = load({ role: 'owner', cache: cache });
  l.Me.mount();
  clickAct(l, 'meUsage');
  const s = l.sheets[l.sheets.length - 1];
  assert.strictEqual((s.body.match(/class="v2row"/g) || []).length, 200, 'the cap is not 200');
  assert(/200 shown\. 46 more\./.test(s.body), 'the remainder is not stated');
});

/* =====================================================================================================
 * 7. THE HINDI, WHICH MATTERS HERE ABOVE EVERYWHERE ELSE
 * ===================================================================================================== */

/* v2-foundation-ui.md §6.3's defect — a screen staying English in Hindi mode —
 * now points at this screen, because for a driver and a conductor it is the
 * whole application and there is no second screen to fall back to. So: every
 * fixed word goes through w(), and a word whose Hindi has not arrived draws its
 * English WITH ITS ID so a Hindi reader can report it.
 *
 * The caller text in the fixture is Devanagari on purpose, so a Latin letter in
 * the rendered body can only come from a fixed word. */
const HI_PINNED = [{
  text: 'Language',
  why: "§4.6's copy for `meLang` is \"Language / भाषा\", and the Hindi side keeps the English name of the "
    + 'other language beside it: a person who cannot read the current language has to recognise the row.'
}];

/* Tags become NEWLINES rather than spaces, so each text node is one line and
 * the pair below cannot reach across markup to borrow a marker from the next
 * card — which is how a greedy version swallowed a real leak. */
const MARKED = /[A-Za-z][^\n\[\]]*\[[A-Za-z]+\]/g;
function englishLeaks(html) {
  // A pending label is drawn as "English [meId]" \u2014 marked, reportable, and
  // the whole point of the fallback. The English and its marker are removed as
  // a PAIR, so what is left is only English that nothing ever marked.
  const text = html.replace(/<[^>]*>/g, '\n').replace(MARKED, ' ');
  const bad = [];
  const re = /[A-Za-z][A-Za-z ']*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const word = m[0].trim();
    if (!word || word.length < 2) continue;
    if (HI_PINNED.some((p) => p.text === word)) continue;
    bad.push(word);
  }
  return bad;
}

test('the English-leak detector rejects an unmarked word and allows a marked one', () => {
  assert.deepEqual(englishLeaks('<p>Check in [meCheckIn]</p>'), []);
  assert.deepEqual(englishLeaks('<p>हाज़िरी</p>'), []);
  assert(englishLeaks('<p>Check in</p>').length === 1);
});

test('in Hindi, every fixed word on a driver\'s whole app is translated or MARKED with its id — never silently English', () => {
  const l = load({ role: 'driver', lang: 'hi', cache: fullCache('driver') });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
  const leaks = englishLeaks(html);
  assert.deepEqual(leaks, [], 'unregistered English reached a Hindi reader: ' + leaks.join(', '));
});

test('the pinned Latin exception is still exactly one, and still says what the table says', () => {
  assert.strictEqual(HI_PINNED.length, 1, 'a second English literal was pinned instead of registered');
  const l = load({ role: 'driver', lang: 'hi' });
  assert(l.win.W.entry('meLang').hi.indexOf(HI_PINNED[0].text) >= 0, 'the pin and the table disagree');
});

test('the owner\'s own Hindi is used where a key already said the same thing, starting with the two writes', () => {
  const l = load({ role: 'driver', lang: 'hi' });
  // The highest-value Hindi string in the product: one of two writes on the one
  // screen two whole roles ever see (§4.6). It is already in i18n-hi.js.
  assert.strictEqual(l.win.w('meBusWrong'), 'मेरी बस में समस्या बताएं');
  assert.strictEqual(l.win.w('meCheckIn'), 'हाज़िरी लगाएं');
  assert.strictEqual(l.win.w('scMe'), 'मैं');
  assert.strictEqual(l.win.w('meStay'), 'रद्द');
});

test('every id this screen registers has an English value and a Hindi KEY, and the pending list is printed', () => {
  const l = load({ role: 'driver' });
  const ids = l.win.W.ids().filter((i) => /^(me|sc)[A-Z]/.test(i));
  assert(ids.length >= 70, 'only ' + ids.length + ' ids: the table shrank');
  for (const id of ids) {
    const e = l.win.W.entry(id);
    assert(e && e.en !== undefined && e.en !== '', id + ' has no English value');
    assert(e && Object.prototype.hasOwnProperty.call(e, 'hi'), id + ' has no Hindi key at all');
  }
  const pending = l.win.W.pending().filter((i) => /^(me|sc)[A-Z]/.test(i));
  console.log('        ' + (ids.length - pending.length) + ' of ' + ids.length
    + " of Me's labels have the owner's Hindi; " + pending.length + ' pending');
});

test('the screen\'s one name comes from the one id the nav and the header read too (§1.6)', () => {
  const l = load({ role: 'driver' });
  assert.strictEqual(l.win.Caps.SCREENS.me.word, 'scMe', 'the frame reads a different id than this screen registers');
  assert.strictEqual(l.win.w('scMe'), 'Me');
});

/* =====================================================================================================
 * 8. MUTANTS — each of the checks above, broken on purpose
 * ===================================================================================================== */

function mutate(from, to) {
  assert(ME_JS.indexOf(from) >= 0, 'the mutant target is no longer in me.js: ' + from);
  return ME_JS.split(from).join(to);
}

// Does the named check go red against this source? Returns the failure, or null.
function red(src, fn) {
  try { fn(load({ role: 'driver', lang: 'hi', cache: fullCache('driver'), src: src })); return null; }
  catch (e) { return e; }
}

test('MUTANT must fail: block 5 loads the document photographs (words before pictures)', () => {
  const src = mutate("body += row(d.url ? 'mePhoto' : null, 'doc', say(d.word), sub, null,\n                  d.url ? { src: d.url, cap: say(d.word) } : null);",
    "body += row(d.url ? 'mePhoto' : null, 'doc', say(d.word), sub,\n                  d.url ? '<img src=\"' + d.url + '\">' : null,\n                  d.url ? { src: d.url, cap: say(d.word) } : null);");
  const e = red(src, (l) => {
    l.Me.mount();
    clickAct(l, 'meDocs');
    const s = l.sheets[l.sheets.length - 1];
    assert(!/<img/i.test(s.body), 'the documents sheet loaded a photograph nobody asked to see');
  });
  assert(e, 'the words-before-pictures check did not notice an image loaded before a tap');
});

test('MUTANT must fail: a selfie drawn as a hand-written img, so it carries no referrer policy', () => {
  const src = mutate("return root.photoGrid([{ url: url, caption: caption, local: /^data:/.test(String(url)) }], {});",
    "return '<img src=\"' + url + '\">';");
  const e = red(src, (l) => {
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
    assert.deepEqual(imgFailures(html), [], 'an img without referrerpolicy');
  });
  assert(e, 'the referrer-policy check did not notice a hand-written img');
});

test('MUTANT must fail: a thumbnail turned into an anchor, which is how a URL gets forwarded', () => {
  const src = mutate("return root.photoGrid([{ url: url, caption: caption, local: /^data:/.test(String(url)) }], {});",
    "return '<a href=\"' + url + '\" target=\"_blank\">x</a>';");
  const e = red(src, (l) => {
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
    assert.deepEqual(linkFailures(html), [], 'a link to an upload URL');
  });
  assert(e, 'the no-link check did not notice an anchor');
});

test('MUTANT must fail: a block drawing its heading and nothing else', () => {
  const src = mutate("if (!mine.length) return card(heading, empty(say('meNoAttendance'), 'clock'));",
    "if (!mine.length) return card(heading, '');");
  const e = red(src, (l) => {
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: { attendance: [], drivers: [] } }));
    assert.deepEqual(headingsWithoutContent(html), [], 'a heading drew no content');
  });
  assert(e, 'the no-empty-heading check did not notice a heading with nothing under it');
});

test('MUTANT must fail: one throwing block taking the whole screen down', () => {
  const src = mutate("    } catch (e) {\n      if (typeof console !== 'undefined' && console.error) {\n        console.error('[v2] me: a block could not be drawn', e);\n      }\n      return failedBlock(heading);",
    "    } catch (e) {\n      throw e;");
  const e = red(src, (l) => {
    const poisoned = {};
    Object.defineProperty(poisoned, 'attendance', { get: function () { throw new Error('boom'); }, enumerable: true });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: poisoned }));
    assert(/data-act="meSignOut"/.test(html), 'one throw took the rest of the screen with it');
  });
  assert(e, 'the per-block guard check did not notice a screen-wide throw');
});

test('MUTANT must fail: the field guard moved after [data-act], which is the shipped regression', () => {
  const src = mutate("    if (t.closest('input, select, textarea, label, .num')) return;\n    const el = t.closest('[data-act]');",
    "    const el = t.closest('[data-act]');\n    if (t.closest('input, select, textarea, label, .num')) return;");
  // The text order check, which is the one that can see it at all.
  const moved = stripComments(src);
  assert(moved.indexOf("closest('[data-act]')") < moved.indexOf("closest('input, select, textarea, label, .num')"),
         'the mutation did not take');
  let caught = null;
  try {
    const field = moved.indexOf("closest('input, select, textarea, label, .num')");
    const act = moved.indexOf("closest('[data-act]')");
    assert(field < act, 'the field guard is read AFTER [data-act], which is the regression');
  } catch (e) { caught = e; }
  assert(caught, 'the source-order check did not notice the guard moving');
});

test('MUTANT must fail: block 8 drawn for a supervisor, who does not hold viewAdoption', () => {
  const src = mutate("if (!can(model, 'viewAdoption')) return '';", "if (!can(model, 'garageSetup')) return '';");
  let caught = null;
  try {
    const l = load({ role: 'supervisor', cache: fullCache('supervisor'), src: src });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('supervisor') }));
    assert.strictEqual(/data-act="meUsage"/.test(html), l.win.Caps.can('supervisor', 'viewAdoption'),
      'the who-opened-what row was drawn for a role that does not hold it');
  } catch (e) { caught = e; }
  assert(caught, 'the owner-only check did not notice the row widening');
});

test('MUTANT must fail: the device card claiming everything else was sent', () => {
  /* The ENGLISH HALF alone is the mutation target, not the whole table line: the
   * line's Hindi half changes when the owner supplies a word, and a mutant
   * pinned to the whole line goes green on a translation instead of on a fix. */
  const src = mutate("en: 'They are still on this phone. Tap one to see why.'",
    "en: 'Everything else was sent.'");
  const sync = { pending: 0, quarantined: 1, reasons: ['r'], lastSyncAt: Date.now() };
  let caught = null;
  try {
    const l = load({ role: 'driver', cache: fullCache('driver'), sync: sync, src: src });
    const html = l.Me.render(Object.assign(mdl(l, { sync: sync }), { cache: fullCache('driver') }));
    for (const re of FORBIDDEN) assert(!re.test(html), 'the card claims: ' + re);
  } catch (e) { caught = e; }
  assert(caught, 'the no-promise check did not notice a claim about the server');
});

test('MUTANT must fail: a fixed word hard-coded instead of registered, so a Hindi reader is shown English', () => {
  const src = mutate("'<div class=\"txt\"><div class=\"t\">' + esc(say('meBusWrong')) + '</div>'",
    "'<div class=\"txt\"><div class=\"t\">Something is wrong with my bus</div>'");
  const e = red(src, (l) => {
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('driver') }));
    assert.deepEqual(englishLeaks(html), [], 'unregistered English reached a Hindi reader');
  });
  assert(e, 'the Hindi check did not notice a hard-coded English word');
});

test('MUTANT must fail: the usage aggregate rebuilt on every render', () => {
  const src = mutate("if (usageMemo.key === key && usageMemo.index) return usageMemo.index;", "if (false) return usageMemo.index;");
  let caught = null;
  try {
    const l = load({ role: 'owner', cache: fullCache('owner'), src: src });
    const m = Object.assign(mdl(l, {}), { cache: l.cache });
    l.Me._reset();
    l.Me.render(m); l.Me.render(m);
    assert.strictEqual(l.Me._stats().usageBuilds, 1, 'the aggregate was rebuilt per render');
  } catch (e) { caught = e; }
  assert(caught, 'the once-per-signature check did not notice a per-render rebuild');
});

test('MUTANT must fail: a figure inside a row given an age, which triples the row', () => {
  const src = mutate("return fig(n, f ? { format: f.groupIndian } : null);",
    "return fig(n, f ? { format: f.groupIndian, at: Date.now() } : { at: Date.now() });");
  let caught = null;
  try {
    const l = load({ role: 'owner', cache: fullCache('owner'), src: src });
    const html = l.Me.render(Object.assign(mdl(l, {}), { cache: fullCache('owner') }));
    assert.deepEqual(figureNotesInRows(html), [], 'a figure inside a row carries a note');
  } catch (e) { caught = e; }
  assert(caught, 'the figure-note check did not notice an age inside a row');
});

test('MUTANT must fail: me.css pinning something to the bottom edge', () => {
  const css = ME_CSS + '\n[data-v2] .me-bar { position: fixed; bottom: 0; }\n';
  let caught = null;
  try {
    assert.deepEqual(declsOf(css).filter((d) => d.prop === 'position').map((d) => d.sel), []);
  } catch (e) { caught = e; }
  assert(caught, 'the no-position check did not notice a fixed bar');
});

test('MUTANT must fail: me.css sizing the desk measure with a px literal', () => {
  const css = ME_CSS.replace('max-width: var(--read-w);', 'max-width: 900px;');
  assert(css !== ME_CSS, 'the mutation did not take');
  assert(magicPx(css).length > 0, 'the magic-px check did not notice a 900px measure');
});

// Round 6, items 9 and 5, each broken once.
test('MUTANT must fail: a note in three parts taken with String() again ("[object Object]")', async () => {
  const src = mutate("    if (t && typeof t === 'object') {", "    if (false) {");
  let e = null;
  try { await ruleNoteParts(src); } catch (x) { e = x; }
  assert(e, 'the three-parts check did not notice a note drawn as "[object Object]"');
});
test('MUTANT must fail: the parts drawn in another order than the old app\'s', async () => {
  const src = mutate("const NOTE_PARTS = ['good', 'fix', 'tip'];", "const NOTE_PARTS = ['tip', 'good', 'fix'];");
  let e = null;
  try { await ruleNoteParts(src); } catch (x) { e = x; }
  assert(e, 'the three-parts check did not notice the order change');
});
test('MUTANT must fail: a driver\'s empty copy of the notes read as "no note" again', async () => {
  const src = mutate("    if (!u || !COACH_SENT[u.role]) return null;    // unknown until /my/coaching answers\n", '');
  let e = null;
  try { await ruleNoteParts(src); } catch (x) { e = x; }
  assert(e, 'the check did not notice the driver told "No note yet" without the server being asked');
});
test('MUTANT must fail: an expiry in milliseconds read with Date.parse again', () => {
  // Both of whenOf's readings of a number go, which is the old `Date.parse(String(date))`: either alone still reads it.
  const src = mutate("    if (typeof date === 'number') return isFinite(date) ? date : null;\n    const str = String(date);\n    if (/^\\d{10,}$/.test(str)) return Number(str);\n",
    "    const str = String(date);\n");
  let e = null;
  try { ruleExpiryMs(src); } catch (x) { e = x; }
  assert(e, 'the milliseconds check did not notice an expiry that is never read');
});

/* ===================================================================================================== */
/* ---- ROUND 9, item 6 (D10): check-in needs its photo, from the front camera, and asks first with no position ---- */
async function r9CheckIn(o) {
  const l = load(Object.assign({ role: 'driver', cache: fullCache('driver') }, o.load || {}));
  if (o.answer === false) l.win.V2.confirmDialog = function (text, opts) { l.sheets.push({ confirm: text, opts: opts }); return Promise.resolve(false); };
  if (o.where) l.win.navigator.geolocation = { getCurrentPosition: (ok) => ok({ coords: { latitude: 26.91, longitude: 75.78 } }) };
  l.Me.mount();
  clickAct(l, 'meCheck', { kind: 'in' });
  if (o.photo) await r9Photo(l);
  clickAct(l, 'meCheckSave', { kind: 'in' });
  await new Promise((res) => setTimeout(res, 10));
  return l;
}
test('R9.6a the check-in sheet asks the FRONT camera and holds Check in, with its reason, until the photo is taken', async () => {
  const l = await r9CheckIn({});
  const s = l.sheets.filter((x) => x.title === 'Check in')[0];
  assert(s && /capture="user"/.test(s.body), 'the capture does not ask the front camera: ' + (s && s.body));
  assert(/data-act="meCheckSave"[^>]*aria-disabled="true"/.test(s.body), 'Check in is not held until the photo');
  assert(/Your photo is needed first/.test(s.body), 'the reason is not under it');
  assert.deepEqual(l.written.filter((x) => x && x.store === 'attendance'), [], 'a check-in with no photo was written');
  assert.strictEqual(l.sheets.filter((x) => x.confirm).length, 0, 'asked anything before the photo');
});
test('R9.6b no position: asked first; Cancel writes nothing; "Save without it" writes it flagged, with the photo', async () => {
  const no = await r9CheckIn({ photo: true, answer: false });
  const ask = no.sheets.filter((x) => x.confirm)[0];
  assert(ask && /Your location could not be found\. Save this without it\?/.test(ask.confirm) && ask.opts.yes === 'Save without it', 'no question: ' + JSON.stringify(ask));
  assert.deepEqual(no.written.filter((x) => x && x.store === 'attendance'), [], 'Cancel wrote the check-in');
  const yes = await r9CheckIn({ photo: true });
  const w = yes.written.filter((x) => x && x.store === 'attendance')[0];
  assert(w && w.rec.lat === null && w.rec.flagged === true && /^data:image/.test(w.rec.selfie), 'not written flagged with the photo: ' + JSON.stringify(w && w.rec));
});
test('R9.6c with a position the check-in is not asked about, and carries it', async () => {
  const l = await r9CheckIn({ photo: true, where: true });
  assert.strictEqual(l.sheets.filter((x) => x.confirm).length, 0, 'asked although the position was found');
  const w = l.written.filter((x) => x && x.store === 'attendance')[0];
  assert(w && w.rec.lat === 26.91 && w.rec.lng === 75.78, 'the position: ' + JSON.stringify(w && w.rec));
});
test('MUTANT must fail: a check-in with no photo is written again (round 9, item 6)', async () => {
  const src = ME_JS.replace('    if (!pendingPhoto) return;\n', '');
  assert(src !== ME_JS, 'the mutant target is gone');
  let e = null;
  try {
    const l = await r9CheckIn({ load: { src: src } });
    assert.deepEqual(l.written.filter((x) => x && x.store === 'attendance'), [], 'written');
  } catch (x) { e = x; }
  assert(e, 'a check-in with no photo went unnoticed');
});
test('MUTANT must fail: no position, saved without asking (round 9, item 6)', async () => {
  const from = "      if (p && p.coords) return p;\n";
  assert(ME_JS.includes(from), 'the mutant target is gone');
  const src = ME_JS.replace(from, '      return p;\n');
  let e = null;
  try {
    const l = await r9CheckIn({ photo: true, answer: false, load: { src: src } });
    assert.deepEqual(l.written.filter((x) => x && x.store === 'attendance'), [], 'written');
  } catch (x) { e = x; }
  assert(e, 'a check-in saved with no position and no question went unnoticed');
});

/* ---- ROUND 9, item 7 (D10): "Change my PIN" asks it twice. The PINs here are throw-away digits made for the run,
 * never printed. CHANGED ON PURPOSE (small rules, R2): the server asks for the PIN in use too, so the sheet has a box
 * for it and the call is Sync.changePin(now, new). ---- */
function r9Digits(not) { let p = ''; while (p.length !== 4 || p === not) p = String(Math.floor(1000 + Math.random() * 9000)); return p; }
/* `o.fails` what changePin throws; `o.kept` whether this device keeps a PIN for this person; `o.gone` signed out meanwhile */
async function r9Pin(src, same, o) {
  o = o || {};
  const l = load({ role: 'driver', cache: fullCache('driver'), src: src || undefined });
  const sent = [];
  const now = r9Digits(), a = r9Digits(now), b = same ? a : r9Digits(a);
  l.win.Sync.changePin = function (old, pin) {
    sent.push({ old: old === now, pin: pin === a });
    return o.fails ? Promise.reject(Object.assign(new Error('changePin'), o.fails)) : Promise.resolve({ here: !o.gone });
  };
  const store = o.kept === false ? {} : { creds: JSON.stringify({ u1: now }) };
  l.win.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
  const boxes = { 'me-pin-now': { value: now, setAttribute: function () {} }, 'me-pin': { value: a, setAttribute: function () {} },
    'me-pin2': { value: b, attrs: {}, setAttribute: function (k, v) { this.attrs[k] = v; } } };
  l.win.document.getElementById = (id) => boxes[id] || null;
  l.Me.mount();
  clickAct(l, 'mePin');
  clickAct(l, 'mePinSave');
  await new Promise((res) => setTimeout(res, 10));
  const kept = JSON.parse(store.creds || '{}').u1;
  return { l: l, sent: sent, second: boxes['me-pin2'], kept: kept === undefined ? 'none' : kept === a ? 'new' : kept === now ? 'old' : '?' };
}
test('R9.7a "Change my PIN" has three four-digit boxes, the one in use, New PIN and Confirm PIN, the last with its refusal line', () => {
  const l = load({ role: 'driver', cache: fullCache('driver') });
  l.Me.mount();
  clickAct(l, 'mePin');
  const s = l.sheets[l.sheets.length - 1];
  assert(/The PIN you use now[\s\S]*New PIN[\s\S]*Confirm PIN/.test(s.body), 'the three boxes are not named');
  assert.strictEqual((s.body.match(/maxlength="4"/g) || []).length, 3, 'not three four-digit boxes');
  assert(/id="me-pin-now"/.test(s.body), 'no box for the PIN in use');
  assert(/id="me-pin2"/.test(s.body) && /data-err="me-pin2"/.test(s.body), 'the second box has no refusal line');
});
test('R9.7b two PINs that are not the same send nothing and say so under the second; the same PIN twice is sent once', async () => {
  const bad = await r9Pin(null, false);
  assert.deepEqual(bad.sent, [], 'a PIN was sent although the two were not the same');
  assert.strictEqual(bad.second.attrs['aria-invalid'], 'true', 'the second box is not marked');
  const good = await r9Pin(null, true);
  assert.deepEqual(good.sent, [{ old: true, pin: true }], 'the same PIN twice was not sent once, with the one in use');
  assert(good.l.toasts.some((t) => t.kind === 'ok'), 'nothing said after the PIN was sent');
});
test('small rules R2: the PIN this device keeps is replaced once the change is made, and only then', async () => {
  assert.strictEqual((await r9Pin(null, true)).kept, 'new', 'changed: the new one is kept');
  assert.strictEqual((await r9Pin(null, true, { kept: false })).kept, 'none', 'none was kept: none is made');
  assert.strictEqual((await r9Pin(null, true, { gone: true })).kept, 'old', 'signed out meanwhile: not written again');
  assert.strictEqual((await r9Pin(null, true, { fails: { status: 403 } })).kept, 'old', 'refused: the old one stands');
});
test('small rules R2: a change that was not made says which way, and nobody is told to try a wrong PIN again', async () => {
  for (const [fails, words] of [[{ status: 403 }, 'The PIN you use now is not right.'], [{ status: 429, retryAfterSec: 290 }, 'Too many wrong PINs. Try again in 5 min.'],
    [{ status: 400 }, 'This PIN cannot be used. Choose another.'], [{ status: 0, unsure: true }, 'No answer came. The PIN may have changed. When asked to sign in, try the new PIN first, then the old one.'],
    [{ status: 0 }, 'Not saved. Try again.']]) {
    const r = await r9Pin(null, true, { fails: fails });
    assert.deepEqual(r.l.toasts.map((t) => [t.text, t.kind]), [[words, 'bad']]);
  }
});
test('MUTANT must fail: two different PINs sent anyway (round 9, item 7)', async () => {
  const from = "    if (field('me-pin2') !== pin) { pinMismatch(true); return; }   // nothing sent\n";
  assert(ME_JS.includes(from), 'the mutant target is gone');
  let e = null;
  try { const r = await r9Pin(ME_JS.replace(from, ''), false); assert.deepEqual(r.sent, [], 'sent'); } catch (x) { e = x; }
  assert(e, 'two different PINs sent went unnoticed');
});

/* ---- ROUND 9, item 11 (D15): the driver's and the conductor's page -------------------------------------------- */
// The words a reader sees, the markup taken out.
const spoken = (html) => String(html).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'")
  .replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function r9Driver(o) {
  o = o || {};
  const cache = fullCache('driver');
  cache.buses = [{ id: 'b1', regNo: 'RJ14PB1001' }];
  Object.assign(cache.drivers[0], o.crew || { busId: 'b1', driverSlot: 2, crewRole: 'driver', status: 'active' });
  if (o.reports) cache.driverreports = o.reports;
  const l = load({ role: o.role || 'driver', cache: cache, src: o.src || undefined });
  vm.runInContext(read(V2('seats.js')), l.win, { filename: V2('seats.js') });   // the one seat rule, as the app loads it
  return { l: l, html: l.Me.render(Object.assign(mdl(l, {}), { cache: cache })), cache: cache };
}
test('R9.11a his page names his bus and his seat, from the one seat rule; with no bus, the old app\'s sentence', () => {
  const a = r9Driver();
  assert(/My bus: RJ14PB1001/.test(a.html) && /Driver 2/.test(a.html), 'his bus and seat are not named: ' + spoken(a.html).slice(0, 200));
  const c = r9Driver({ role: 'conductor', crew: { busId: 'b1', driverSlot: null, crewRole: 'conductor', status: 'active' } });
  assert(/My bus: RJ14PB1001/.test(c.html) && /Conductor/.test(c.html), 'a conductor\'s seat is not named');
  const none = r9Driver({ crew: { busId: null, driverSlot: null, status: 'active' } });
  assert(/No bus assigned yet\. Ask your supervisor\./.test(none.html), 'no bus, and nothing said');
});
function r9ReportsRule(src) {
  const now = Date.now();
  const reports = [
    { id: 'r1', by: 'u1', driverId: 'd1', category: 'Brakes', problem: 'Brakes squeal', at: now - 3 * DAY, status: 'open', jobId: null },
    { id: 'r2', by: 'u1', driverId: 'd1', category: 'AC', problem: 'AC not cooling', at: now - DAY, status: 'addressed', jobId: 'j-9' },
    { id: 'r3', by: 'u1', driverId: 'd1', category: 'Other', problem: 'Seat torn', at: now - 2 * DAY, status: 'cancelled' },
    { id: 'r4', by: 'u7', driverId: 'd7', category: 'Engine', problem: 'Somebody else\'s', at: now, status: 'open' }
  ];
  const a = r9Driver({ reports: reports, src: src });
  const words = spoken(a.html);
  assert(/My reports/.test(words), 'no "My reports"');
  const at = (t) => words.indexOf(t);
  assert(at('AC not cooling') >= 0 && at('Seat torn') > at('AC not cooling') && at('Brakes squeal') > at('Seat torn'), 'not newest first: ' + words);
  assert(/AC not cooling AC · [^ ]+ [^ ]+ [0-9]{4} Taken up: a job is made/.test(words), 'a report with a job does not say it was taken up: ' + words);
  assert(/Brakes squeal Brakes · [^ ]+ [^ ]+ [0-9]{4} Sent to the office/.test(words), 'an open report does not say it was sent');
  assert(/Seat torn Other · [^ ]+ [^ ]+ [0-9]{4} Cancelled/.test(words), 'a cancelled report does not say so');
  assert(!/Somebody else/.test(words), 'somebody else\'s report is on his page');
}
test('R9.11b his reports, newest first, each with its area, its day and its state in words', () => r9ReportsRule(null));
test('MUTANT must fail: a report taken up still says "Sent to the office" (round 9, item 11)', () => {
  const from = "    if (r.jobId || String(r.status || '') === 'addressed') return say('meRepTaken');\n";
  assert(ME_JS.includes(from), 'the mutant target is gone');
  let e = null;
  try { r9ReportsRule(ME_JS.replace(from, '')); } catch (x) { e = x; }
  assert(e, 'a report taken up said "Sent" and nothing noticed');
});
function r9Speak(src, error) {
  const a = r9Driver({ src: src });
  const l = a.l;
  const made = [];
  l.win.SpeechRecognition = function () { const r = this; made.push(r); r.start = function () { r.started = true; }; r.stop = function () { r.stopped = true; if (r.onend) r.onend(); }; };
  const note = { textContent: '', attrs: { hidden: '' }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
  const button = { textContent: 'Speak' };
  const box = { value: '' };
  l.win.document.querySelector = (sel) => (sel === '[data-me-speak]' ? note : (sel === '[data-act="meSpeak"]' ? button : null));
  l.win.document.getElementById = (id) => (id === 'me-what' ? box : null);
  l.Me.mount();
  clickAct(l, 'meSpeak');
  assert.strictEqual(made.length, 1, 'no recogniser started');
  assert.strictEqual(button.textContent, 'Listening. Press to stop.', 'the button does not say it listens');
  // The recogniser says what went wrong through its own handler; a page that set none hears nothing.
  if (error && typeof made[0].onerror === 'function') made[0].onerror({ error: error });
  return { l: l, made: made, note: note, button: button };
}
function r9SpeakRule(src) {
  const denied = r9Speak(src, 'not-allowed');
  assert.strictEqual(denied.note.textContent, 'The phone did not allow the microphone. Allow it in the phone\'s settings, or type it.', 'a refused microphone said nothing');
  assert(!('hidden' in denied.note.attrs), 'the words are hidden');
  assert.strictEqual(r9Speak(src, 'no-speech').note.textContent, 'Nothing was heard. Press Speak and talk.');
  assert.strictEqual(r9Speak(src, 'network').note.textContent, 'Speaking did not work. Type it instead.');
  const twice = r9Speak(src, null);
  clickAct(twice.l, 'meSpeak');
  assert(twice.made[0].stopped && twice.made.length === 1, 'a second press did not stop it');
  assert.strictEqual(twice.button.textContent, 'Speak', 'the button did not come back');
}
test('R9.11c Speak says in words, under the box, when the microphone is refused or nothing is heard; a second press stops it', () => r9SpeakRule(null));
test('MUTANT must fail: Speak silent when the microphone is refused (round 9, item 11)', () => {
  const from = '    rec.onerror = function (e) {';
  assert(ME_JS.includes(from), 'the mutant target is gone');
  let e = null;
  try { r9SpeakRule(ME_JS.replace(from, '    rec.onerrorX = function (e) {')); } catch (x) { e = x; }
  assert(e, 'a silent Speak went unnoticed');
});
function r9DocsRule(src) {
  const now = Date.now();
  const a = r9Driver({ src: src });
  a.cache.drivers[0].docs = { license: { number: 'RJ14-2011-0012', expiry: now + 10 * DAY } };   // no photo
  const l = load({ role: 'driver', cache: a.cache, src: src || undefined });
  l.Me.mount();
  l.win.S.cache = a.cache;
  const row = spoken(l.Me.render(Object.assign(mdl(l, {}), { cache: a.cache })));
  assert(/Driving licence expires in 10 days/.test(row), 'the row does not say the licence expires: ' + row.slice(0, 300));
  clickAct(l, 'meDocs');
  const sheet = spoken(l.sheets[l.sheets.length - 1].body);
  assert(!/No documents on your record/.test(sheet), 'the sheet says no documents while the row says one expires');
  assert(/Driving licence On your record · Expires in 10 days/.test(sheet), 'the sheet does not say it as the row does: ' + sheet);
  assert(!/RJ14-2011-0012/.test(sheet), 'the sheet drew the number');
}
test('R9.11d the documents row and its sheet agree: a licence with a number and an expiry and no photo is on his record in both', () => r9DocsRule(null));
test('MUTANT must fail: the sheet counts photos only again (round 9, item 11)', () => {
  const from = '      if (d.has) held++;';
  assert(ME_JS.includes(from), 'the mutant target is gone');
  let e = null;
  try { r9DocsRule(ME_JS.replace(from, '      if (d.url) held++;')); } catch (x) { e = x; }
  assert(e, 'a sheet that counts photos only went unnoticed');
});

/* ROUND 9, ITEM 11: A REPORT JUST SENT IS IN HIS LIST WHEN THE NOTE SAYS IT WAS SENT. Me lists his reports now, so after
 * the write the copy is read again and Me drawn from it, and then the note (as a check-in's, audit D5); a redraw from the
 * copy as it was left the list without the report (round 9's real-browser check 6). */
async function r9SentRule(src) {
  const l = load({ role: 'driver', cache: fullCache('driver'), src: src || undefined });
  const order = [];
  const C = l.win.Cache;
  C.load = function (names) { order.push('read again: ' + (names || []).join(',')); return Promise.resolve(); };
  const put = l.win.DB.put;
  l.win.DB.put = function (store, rec) { order.push('put ' + store); return put(store, rec); };
  const toast = l.win.V2.toast;
  l.win.V2.toast = function (text, opts) { order.push('note ' + text); return toast(text, opts); };
  l.win.document.getElementById = function (id) { return id === 'me-what' ? { value: 'Wiper does not move' } : id === 'me-area' ? { value: 'Body' } : null; };
  l.Me.mount();
  order.length = 0;                                   // the mount's own read is not the one asked for
  clickAct(l, 'meReport');
  clickAct(l, 'meSend');
  await new Promise((r) => setTimeout(r, 20));
  const put0 = order.findIndex((x) => x === 'put driverreports');
  const read1 = order.findIndex((x, i) => i > put0 && /^read again: .*driverreports/.test(x));
  const note = order.findIndex((x) => /^note /.test(x));
  assert(put0 >= 0, 'the report was not written: ' + JSON.stringify(order));
  assert(read1 > put0 && note > read1, 'the note came before the copy was read again with his report: ' + JSON.stringify(order));
}
test('R9.11e a report just sent: written, the copy read again, then "sent" said (his list holds it when the note does)', () => r9SentRule());
test('MUTANT must fail: the note said and Me drawn from the copy as it was (round 9, item 11)', async () => {
  const from = "      afresh().then(function () { toast(say('meReportSent'), 'ok'); });";
  assert.strictEqual(ME_JS.split(from).length, 2, 'the mutant target is not in me.js once');
  let e = null;
  try { await r9SentRule(ME_JS.replace(from, "      toast(say('meReportSent'), 'ok');\n      redraw();")); } catch (x) { e = x; }
  assert(e && /the note came before the copy was read again/.test(String(e.message)), 'a note said over a list without the report went unnoticed: ' + (e && e.message));
});

/* insurance-claim-mail-ui.md 13.9: Garage setup carries the garage's insurers, where accident claims are mailed, as a
 * second row for the same writers; the row opens v2/ui/claims.js's list sheet. Loaded with that module (`claims`). */
const meIns = (src) => {
  const cache = fullCache('owner');
  cache.meta = (cache.meta || []).filter((r) => r.key !== 'garage').concat([{ key: 'garage', insurers: [{ id: 'ins-a', name: 'New India', email: 'c@n.example' }] }]);
  const l = load({ role: 'owner', cache: cache, claims: true, src: src });
  const html = l.Me.render(Object.assign(mdl(l, {}), { cache: cache }));
  assert(/data-act="meIns"/.test(html), 'Garage setup has the Insurers row');
  assert(/1 insurer · where accident claims are sent/.test(html), 'the row counts the insurers');
  let opened = 0;
  l.win.Claim.insurers = function () { opened++; };
  l.Me.mount();
  clickAct(l, 'meIns');
  assert.strictEqual(opened, 1, 'the row opens the insurer list');
  const sup = load({ role: 'mechanic', cache: fullCache('mechanic'), claims: true, src: src });
  assert(!/data-act="meIns"/.test(sup.Me.render(Object.assign(mdl(sup, {}), { cache: fullCache('mechanic') }))), 'not for a login without garageSetup');
};
test('CLAIM Garage setup lists the insurers and opens their sheet', () => meIns());
test('CLAIM MUTANT must fail: the insurer row is not drawn', () => {
  const from = "say('meSetupHint'), null) + insurerRow(model));";
  assert.strictEqual(ME_JS.split(from).length, 2, 'the mutation target moved');
  let red = false;
  try { meIns(ME_JS.replace(from, "say('meSetupHint'), null));")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the row gone');
});

Promise.all(later.map((t) => t.p.then(function () { note(t.name, null); },
                                      function (e) { note(t.name, e); })))
  .then(function () {
    console.log(fails ? '\n' + fails + ' failure(s)' : '\nall me checks pass');
    process.exit(fails ? 1 : 0);
  });
