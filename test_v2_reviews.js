/* Tests for Reviews (#11) — v2/screens/reviews.js and v2/ui/reviews.css.
 * Run: node test_v2_reviews.js
 *
 * At the repo ROOT and not in v2/, because scripts/run-tests.py auto-discovers
 * test_*.js at the root only and does not recurse: a test in v2/ would never
 * run, and a test nobody runs is not a test.
 *
 * WHAT THIS FILE IS FOR. Three properties, and every case below is a face of
 * one of them.
 *
 *   1. THE OFFICE LOGIN SEES THE REVIEWS AND NOT THE PASSENGER.
 *      It has been wrong twice. `db6101f` fixed the office receiving no reviews
 *      at all — one check gated the review stores and the crew documents
 *      together, so the login whose only job is reading reviews got what a
 *      driver's phone gets. Then `DECISIONS.md §18`: `boardAt` was stripped,
 *      every office figure is computed from boarding time, and the screen read
 *      "Last 7 days 0, — average" for a year while a crew manager on identical
 *      data saw real numbers. So the cases here go red if a journey field or a
 *      label naming one ever appears, if `itslookup` is ever read, and — the
 *      §18 one — if a missing date is ever drawn as a number instead of said in
 *      a sentence. A permanent zero reads as "no complaints"; that is the bug.
 *
 *   2. ONE TAP MUST NOT SPREAD A WRONG ATTRIBUTION.
 *      The typed-name queue is the second-biggest friction in the business
 *      (`v2-ux.md §2.3`, 2–6 hours a week) and it is designed for one tap per
 *      name, which is only safe if the tap is deliberate and reversible. The
 *      cases go red if Claude's pick is ever pre-selected rather than
 *      pre-filled into a label, if a bulk confirm can be pressed before its
 *      rows are on screen, if an auto-confirmed row loses the three buttons
 *      that are its undo, or if the alias id this screen writes ever stops
 *      agreeing with `trace.js`.
 *
 *   3. FOUR THOUSAND ROWS ARE WINDOWED, AND NOTHING MEASURES A ROW.
 *      `DECISIONS.md §20` measured it: 2,384 rows drawn whole cost 410–619 ms
 *      on an i9, against 7–19 ms windowed, and the office runs Core 2 Duos.
 *      The cases go red if the list draws them all, if the scroll height stops
 *      being `rows × --row-h`, if a row grows a second line, or if anything
 *      reaches for `offsetHeight`.
 *
 * The screen is loaded in a vm context holding a stub `window` and nothing
 * else, in the shape of test_v2_duty.js, and every assertion is on the markup
 * STRING render() returns. reviews.css is read as TEXT with the brace-depth
 * reader from test_v2_shell.js. That is why the screen keeps its DOM wiring in
 * mount(): a screen whose rules can only be checked in a browser is a screen
 * whose rules are checked by nobody.
 */
process.env.TZ = process.env.TZ || 'UTC';   // nothing here may depend on the machine's zone

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);

let fails = 0;
const waiting = [];
const fail = (name, e) => {
  console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        '));
  fails++;
};
function test(name, fn) {
  let r;
  try { r = fn(); }
  catch (e) { fail(name, e); return; }
  if (r && typeof r.then === 'function') {
    waiting.push(r.then(() => console.log('  ok  ' + name), (e) => fail(name, e)));
    return;
  }
  console.log('  ok  ' + name);
}

const CSS = read(V2('ui', 'reviews.css'));
const JS = read(V2('screens', 'reviews.js'));

/* ===================================================================================================
 * A SMALL CSS READER (the brace-depth reader from test_v2_shell.js / test_v2_attention.js)
 * =================================================================================================== */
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
      rules.push({ ctx: ctx, selector: prelude, decls: decls, list: list, nested: body.includes('{') });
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

test('the magic-px detector rejects a literal size and allows a border, outline and shadow', () => {
  for (const bad of ['height:72px', 'max-width:900px', 'padding:0 16px', 'gap:8px', 'font-size:15px'])
    assert(magicPx('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  for (const fine of ['padding:0 var(--pad)', 'max-height:calc(var(--row-h) * 18)',
    'border-left:3px solid var(--line)', 'outline-offset:-2px', 'box-shadow:inset 0 -1px 0 var(--line)'])
    assert.deepEqual(magicPx('.a{' + fine + '}'), [], 'false positive: ' + fine);
});

test('the literal-colour detector rejects a hex and an hsl and allows a token', () => {
  for (const bad of ['color:#fff', 'background:hsl(30 20% 9%)', 'color:rgba(0,0,0,.5)'])
    assert(literalColour('.a{' + bad + '}').length > 0, 'detector missed: ' + bad);
  assert.deepEqual(literalColour('.a{color:var(--ink-dim);background:var(--surface-raised)}'), []);
});

/* ===================================================================================================
 * 1. reviews.css — no colour, no size, no position, and the ONE rule windowing depends on
 * =================================================================================================== */

test('reviews.css has declarations to check at all: an empty file would pass every rule below vacuously', () => {
  assert(declsOf(CSS).length >= 30, 'only ' + declsOf(CSS).length + ' declarations');
});

test('reviews.css sizes everything from the tokens: no px literal outside border, outline and shadow', () => {
  assert.deepEqual(magicPx(CSS), []);
});

test('reviews.css declares no colour of its own — every colour is a token reference', () => {
  assert.deepEqual(literalColour(CSS), []);
});

test('every selector in reviews.css starts with [data-v2], so the file is inert in the live app', () => {
  // Split on the commas OUTSIDE parentheses (`:is(html, dialog)` holds one); the new rules start `:is(html, dialog)[data-v2]`.
  const sels = rulesOf(CSS).reduce((a, r) => a.concat(r.selector.split(/,(?![^()]*\))/).map((x) => x.trim())), []);
  assert.deepEqual(sels.filter((x) => x.indexOf('[data-v2]') !== 0 && x.indexOf(':is(html, dialog)[data-v2]') !== 0), []);
});

test('reviews.css is inside the Chrome 109 floor and adds no animation', () => {
  const src = stripComments(CSS);
  for (const [why, re] of [['oklch/oklab', /\bokl(ch|ab)\s*\(/], ['color-mix', /\bcolor-mix\s*\(/],
    ['@starting-style', /@starting-style/], ['subgrid', /grid-template-(rows|columns)\s*:\s*subgrid/],
    ['text-wrap: balance', /text-wrap\s*:\s*(balance|pretty)/], ['nesting', /^\s*&[\s.:>+~[{]/m],
    ['@scope', /@scope[\s{]/], ['light-dark()', /\blight-dark\s*\(/],
    ['an animation', /@keyframes|\banimation\s*:/]])
    assert(!re.test(src), why + ' is past the floor and is in reviews.css');
  assert.deepEqual(rulesOf(CSS).filter((r) => r.nested).map((r) => r.selector), [], 'a nested rule');
});

test('reviews.css pins nothing to any edge: no position declaration, so the list cannot grow a second fixed layer', () => {
  assert.deepEqual(declsOf(CSS).filter((d) => d.prop === 'position').map((d) => d.sel + ' { position: ' + d.val + ' }'), []);
});

/* THE ROW-HEIGHT RULE. The screen computes the spacing above and below the
 * window as `calc(var(--row-h) * n)` and never measures a row, so a row taller
 * than --row-h puts every row below it in the wrong place.
 *
 * Changed on purpose in round 7. This check said every row is ONE line at both
 * densities. At a desk that still holds: the row is 32 px. On a phone the row
 * is 56 px, which holds two lines of 16 px title (54.4 px in Hindi), and there
 * one line cut the bus number so short that two buses read the same
 * ("4 stars - 7 Sep - XX00 RR 01..."). So: at desk, nowrap and clipped; at yard,
 * clipped at two lines (the row component's own clamp), which still fits --row-h. */
test('reviews.css keeps every list row to one row height: one clipped line at desk, two clipped lines inside a yard row', () => {
  const desk = rulesOf(CSS).filter((r) => /\.rv-row \.t|\.rv-q \.t/.test(r.selector) && /data-density="desk"/.test(r.selector) && !/:not\(/.test(r.selector));
  assert(desk.length >= 1, 'no desk rule holds the row title to one line');
  assert.equal(desk[0].decls['white-space'], 'nowrap', 'a desk row title may wrap, which breaks the window arithmetic');
  assert.equal(desk[0].decls['text-overflow'], 'ellipsis');
  const any = rulesOf(CSS).filter((r) => /\.rv-row \.t|\.rv-q \.t/.test(r.selector) && !/data-density/.test(r.selector));
  assert(any.length >= 1 && any[0].decls.overflow === 'hidden', 'the row title is not clipped');
  // Yard: two lines, at the small size here; two lines of it fit the yard row, in Hindi too. The clamp is the
  // component's rule for the windowed rows (round 7: a row that can grow is no longer clamped at all, so the rule names
  // these rows; changed on purpose).
  const comp = fs.readFileSync(path.join(ROOT, 'v2', 'ui', 'components.css'), 'utf8');
  assert(/:is\([^)]*\.rv-row[^)]*\.rv-q[^)]*\) \.t \{[^}]*-webkit-line-clamp: 2;/.test(comp), 'the review row title is no longer clamped at two lines');
  const yard = rulesOf(CSS).filter((r) => /\.rv-row \.t/.test(r.selector) && /:not\(\[data-density="desk"\]\)/.test(r.selector));
  assert(yard.length >= 1 && yard[0].decls['font-size'] === 'var(--t6)', 'a yard row title is not at the small size');
  assert(2 * 15 * 1.7 + 2 <= 56, 'two Hindi lines of 15 px no longer fit a 56 px yard row with a pixel above and below');
});

test('reviews.css gives the list a scroll container whose height is counted in rows, not in pixels', () => {
  const list = rulesOf(CSS).filter((r) => r.selector === '[data-v2] .rv-list')[0];
  assert(list, 'no .rv-list rule');
  assert(/calc\(\s*var\(--row-h\)/.test(list.decls['max-height'] || ''),
         'the window height must be counted in --row-h, got ' + list.decls['max-height']);
  assert.equal(list.decls['overflow-y'], 'auto');
});

/* ===================================================================================================
 * 2. THE SOURCE, READ STATICALLY — the four rules a screen breaks first
 * =================================================================================================== */

const JS_CODE = stripComments(JS).replace(/\/\/[^\n]*/g, '');

/* THE PASSENGER-JOURNEY LOOKUP DOES NOT EXIST ON THIS SCREEN. Not disabled —
 * absent, and no label anywhere names one of its words (§3.2,
 * `v2-foundation-ui.md §6.3`). Checked in the SOURCE and not only in one
 * rendered state, because a field that exists behind a role check is a field
 * one wrong role check away from the office. */
test('the screen never reads itslookup: the store that carries a PNR, a seat and a journey is not in this file at all', () => {
  assert(!/itslookup/.test(JS_CODE), 'reviews.js reads itslookup');
});

test('no label on this screen names a PNR, a ticket id, a seat, a fare or a board point — for any role', () => {
  const words = JS.slice(JS.indexOf('var WORDS = {'), JS.indexOf('var registered = false'));
  for (const bad of [/\bPNR\b/i, /ticket\s*id/i, /\bseat\b/i, /\bfare\b/i, /board(ing)?\s*point/i,
                     /date of journey/i, /\bамount\b/i]) {
    assert(!bad.test(words), 'a registered label names a journey field: ' + bad);
  }
});

test('and no journey field is read off any record except the boarding time §18 is about', () => {
  /* The server strips five of §3.2's seven journey fields from the office; `boardAt`
   * and `doj` it sends whole, as the live server does (round 6b returned, point 1:
   * round 6b took them off behind a setting, and the old app's office screens went
   * blank). So the screen reading them is the only thing standing between a login
   * and a passenger's travel record: it reads `boardAt`, which is what §18 is a
   * decision about, and nothing else. A complaint's date is the CASE's `createdAt`.
   *
   * CHANGED ON PURPOSE, round 6b (item 7): "Look up in ITS" sends a booking's
   * reference to our own server, which asks ITS. So `.pnr` is read in exactly one
   * place, `refOf`, which only that ask calls and which the owner and the
   * supervisor alone reach; it is never drawn. */
  for (const f of ['tin', 'seats', 'fare', 'amount', 'doj']) {
    assert(!new RegExp('\\.' + f + '\\b').test(JS_CODE), 'the screen reads a journey field: ' + f);
  }
  const pnrReads = JS_CODE.match(/\.pnr\b/g) || [];
  assert.equal(pnrReads.length, 1, 'the booking reference is read in ' + pnrReads.length + ' places');
  const refOf = /function refOf\([^)]*\) \{[^\n]*\.pnr\b/.test(JS_CODE);
  assert(refOf, 'the one read of the booking reference is not refOf');
  assert.equal((JS_CODE.match(/refOf\(/g) || []).length, 3, 'refOf is called from somewhere other than the ITS ask and its guard');
  assert(/\.createdAt\b/.test(JS_CODE), 'the complaint has lost the one date that is its own');
  assert(/\.boardAt\b/.test(JS_CODE), 'the boarding time §18 is about is not read at all');
});

/* The exact line a shipped regression was missing: tapping a count field
 * navigated away instead of letting somebody type. predeploy-gate.sh:1416
 * checks the ordering statically across every screen; this repeats it here so
 * the screen's own suite fails too, rather than only the gate. */
test('mount() guards a form control BEFORE it reads [data-act], in that order', () => {
  assert(JS.indexOf("input, select, textarea, label, .num") >= 0, 'the field selector is not in the file');
  const guard = JS_CODE.search(/closest\(FIELDS\)/);
  const act = JS_CODE.search(/closest\('\[data-act\]'\)/);
  assert(guard >= 0, 'no field guard');
  assert(act >= 0, 'no [data-act] read');
  assert(guard < act, 'the field guard runs AFTER the data-act read, which is not a guard');
});

test('mount() installs ONE delegated click listener, not one per row', () => {
  const clicks = (JS_CODE.match(/addEventListener\(\s*'click'/g) || []).length;
  assert.equal(clicks, 1, 'found ' + clicks + " addEventListener('click') calls");
});

/* NOTHING MEASURES A ROW (`v2-foundation-ui.md §2.3` rules 2 and 6). The window
 * offset is read from --row-h ONCE, off the scroll container, which is what
 * gallery.html's windowed bed does. */
test('nothing measures a row: no offsetHeight, no getBoundingClientRect, and getComputedStyle is read once off the container', () => {
  assert(!/offsetHeight|offsetWidth|getBoundingClientRect|clientHeight/.test(JS_CODE),
         'something measures an element');
  const gcs = (JS_CODE.match(/getComputedStyle/g) || []).length;
  assert.equal(gcs, 1, 'getComputedStyle appears ' + gcs + ' times; once, on the container, is the budget');
});

test('render builds one string and inserts nothing itself: no appendChild, no innerHTML, no createElement', () => {
  assert(!/appendChild|innerHTML|insertAdjacentHTML|createElement/.test(JS_CODE),
         'the screen touches the DOM instead of returning a string');
});

/* THE ID RULE IS COPIED INTO THIS SCREEN, SO IT IS PINNED TO ITS ORIGINAL.
 * `_guard_rbalias` refuses a push whose id is not `_alias_id(name, regNo)`, so
 * the screen has to build the id; `trace.js` and `sync_server.py` are the two
 * copies `test_rbalias.py` keeps in step, and this is the third. */
test('the alias id this screen writes agrees with trace.js, character for character', () => {
  const T = require('./trace.js');
  const Reviews = require('./v2/screens/reviews.js');
  const cases = [['Kesar Dvr', 'mp44zf2538'], ['  Jitu  Ji!', 'RJ 09 PA 6141'],
                 ['Mukesh Sharma', 'MP44ZD471'], ['Staff', 'RJ09PA6141'],
                 ['A', 'xx1a1'], ['Anil  Jhansi', 'MP-44-ZD-0471']];
  for (const [n, r] of cases) {
    assert.equal(Reviews.aliasId(n, r), T.aliasId(n, r), 'alias id differs for ' + n + ' / ' + r);
    assert.equal(Reviews.normReg(r), T.normReg(r), 'normReg differs for ' + r);
  }
  assert.equal(Reviews.parseLocal('2026-10-07 06:15:00'), T.parseLocal('2026-10-07 06:15:00'));
  assert.equal(Reviews.parseLocal('Jaipur Sindhi Camp'), null,
               'an unreadable boarding time must be NULL, not a date');
});

/* NO NEW FIELD ON ANY RECORD. Under whole-record last-write-wins a field v2
 * invents is erased the next time a v1 device writes that record, and
 * `_guard_rbalias` strips Claude's `auto`, `reason` and `evidence` on a human
 * write — so the screen writes four fields and the record's own identity. */
test('a human confirm writes rbalias and nothing else on it: four decided fields plus the record identity', () => {
  const Reviews = require('./v2/screens/reviews.js');
  const rec = Reviews.aliasRecord({ id: 'al-RJ09PA6126-brijesh', typed: 'Brijesh', reg: 'RJ09PA6126',
                                    role: 'driver' }, 'crew', 'd-brij', { id: 'u-off' });
  assert.deepEqual(Object.keys(rec).sort(),
                   ['crewId', 'decidedAt', 'decidedBy', 'id', 'name', 'regNo', 'role', 'status']);
  assert.equal(rec.decidedBy, 'u-off');
  assert(!('auto' in rec) && !('reason' in rec) && !('evidence' in rec),
         "a human write must not carry Claude's auto, reason or evidence");
  const gen = Reviews.aliasRecord({ id: 'x', typed: 'Staff', reg: 'RJ09PA6141', role: 'driver' },
                                  'generic', 'd-brij', { id: 'u-off' });
  assert.equal(gen.crewId, null, '"not a person" must point at nobody, whatever was passed');
});

/* THE CROSS-SLICE ANSWER, RECORDED. Today (#1) reads `Reviews.crewIndex` and
 * falls back to an error state with a Retry when nobody provides it. The answer
 * is that it cannot be built in the client — two of the trace's seven inputs do
 * not reach the logins that reach this screen — and the requirement is that the
 * answer be WRITTEN DOWN rather than left as a missing function. */
test('Reviews.crewIndex is not exported, and the file says why in so many words', () => {
  const Reviews = require('./v2/screens/reviews.js');
  assert.notEqual(typeof Reviews.crewIndex, 'function',
                  'crewIndex is exported: if it can now be built, this check and the comment must change together');
  assert(/crewIndex/.test(JS), 'the decision about crewIndex is not recorded in the file at all');
  assert(/index_by_crew|seven/.test(JS), 'the recorded reason does not name the server trace');
});

/* Every registered id has a consumer, and every {n} is passed the count. A
 * word nobody draws is a Hindi string the one Hindi speaker on this project is
 * asked for and nobody reads (`DECISIONS.md §21`); a {n} left in the values
 * object instead of the count argument is BLANKED by words.js form(), which is
 * how "Confirm  high-confidence names" got onto a button. */
test('no registered word is dead copy, and every word carrying {n} is given the count as its own argument', () => {
  const words = JS.slice(JS.indexOf('var WORDS = {'), JS.indexOf('var registered = false'));
  const after = JS.slice(JS.indexOf('var registered = false'));
  const ids = (words.match(/^\s{4}([a-zA-Z][A-Za-z0-9]*): \{/gm) || []).map((s) => s.trim().replace(': {', ''));
  assert(ids.length > 40, 'only ' + ids.length + ' ids found; the reader is broken');
  const dead = ids.filter((id) => !new RegExp("'" + id + "'").test(after) && id !== 'scReviews');
  assert.deepEqual(dead, [], 'registered but never drawn');
  for (const id of ids) {
    const v = words.slice(words.indexOf(id + ': {'));
    if (!/^[^\n]*\{n\}/.test(v)) continue;
    const call = new RegExp("say\\('" + id + "'\\s*,[^)]*,[^)]*\\)");
    assert(call.test(after), id + ' carries {n} but is never called with the count as the third argument');
  }
});

/* The set is AT ITS CAP of 34 (`v2-foundation-ui.md`), so a screen may use a
 * mark and may not invent one. An unknown name draws a dotted square, which is
 * visible on screen and invisible to every other check. */
test('every mark this screen draws is one of the 34, and it adds none', () => {
  const icons = read(V2('ui', 'icons.js'));
  const set = new Set([...icons.matchAll(/^\s{4}'?([a-z]+)'?:\s*'M/gm)].map((m) => m[1]));
  assert(set.size >= 30, 'the icon reader found only ' + set.size + ' marks');
  const used = [...JS_CODE.matchAll(/draw\('([a-z]+)'/g)].map((m) => m[1]);
  assert(used.length > 0, 'the screen draws no mark at all');
  assert.deepEqual(used.filter((n) => !set.has(n)), [], 'a mark this screen draws is not in the set');
  assert(!/ICONS\s*\[|ICONS\./.test(JS_CODE), 'the screen reaches into the icon table');
});

test('the screen adds no emoji: Windows 7 renders one as a grey box', () => {
  const ranges = [[0x1F000, 0x1FAFF], [0x2600, 0x27BF], [0xFE0F, 0xFE0F], [0x2B00, 0x2BFF]];
  for (const ch of JS + CSS) {
    const c = ch.codePointAt(0);
    assert(!ranges.some(([a, b]) => c >= a && c <= b), 'emoji U+' + c.toString(16) + ' in the slice');
  }
});

/* ===================================================================================================
 * THE SANDBOX
 * =================================================================================================== */

/* CHANGED ON PURPOSE, round 6b (items 1 and 5): who each review is about is the server's answer, held for the page by
 * crewrv.js, which index.html loads before the screens; the sandbox loads it as the page does. */
const SRC = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'fmt.js', 'caps.js',
             'router.js', 'crewrv.js', 'screens/reviews.js'];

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
    async all(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
    async put(store, obj) {
      (data[store] || (data[store] = {}))[obj.id] = clone(obj);
      this.writes.push({ store: store, rec: clone(obj) });
      return obj;
    },
    _rows(store) { return Object.keys(data[store] || {}).map((k) => clone(data[store][k])); },
    dirtySnapshot() { return new Set(); },
    clearDirty() {},
  };
}

const T = Date.UTC(2026, 10, 6, 9, 0, 0);   // 6 Nov 2026
const RealDate = Date;
function fixedDate(t) {
  function D() {
    if (arguments.length === 0) return new RealDate(t);
    if (arguments.length === 1) return new RealDate(arguments[0]);
    /* Spread, not seven named parameters: `new Date(y, m, d, h, mi, s, undefined)`
     * is an Invalid Date, so a six-argument construction through a stub that
     * always passes seven silently turns every parsed boarding time into NaN —
     * which looks exactly like the §18 bug this suite is here to catch. */
    return new (Function.prototype.bind.apply(RealDate, [null].concat([].slice.call(arguments))))();
  }
  D.prototype = RealDate.prototype;
  D.now = () => t;
  D.parse = RealDate.parse;
  D.UTC = RealDate.UTC;
  return D;
}

function load(o) {
  o = o || {};
  const html = { lang: o.lang || 'en', getAttribute: () => null, setAttribute: () => {} };
  const toasts = [], sheets = [], clicks = [], inputs = [], scrolls = [], gone = [], mounted = [];
  const db = fakeDB(o.db);
  const sandbox = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html,
      title: '',
      addEventListener: function (type, fn) {
        if (type === 'click') clicks.push(fn);
        if (type === 'input') inputs.push(fn);
        if (type === 'scroll') scrolls.push(fn);
      },
      removeEventListener: function () {},
      getElementById: function () { return null; },
      querySelector: function () { return null; },
      querySelectorAll: function () { return []; },
      createElement: function () { return { style: {}, setAttribute: function () {} }; },
      head: { appendChild: function () {} },
      body: null,
    },
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    addEventListener: function () {}, removeEventListener: function () {},
    console: { warn: function () {}, error: function () {}, info: function () {}, log: function () {} },
    Date: fixedDate(o.now == null ? T : o.now),
    Math: Math, JSON: JSON, DB: db,
    V2: {
      openSheet: function (title, body) { sheets.push({ title: title, body: body }); return { dialog: true }; },
      closeSheet: function () {},
      confirmDialog: function () { return Promise.resolve(true); },
      toast: function (text, opts) { toasts.push({ text: text, kind: opts && opts.kind }); },
    },
    Shell: { mount: function (id, p) { mounted.push({ id: id, params: p }); } },
    Cache: { load: function () { return Promise.resolve({}); }, sig: function () { return ''; } },
    /* CHANGED ON PURPOSE, round 6b: the server's crew answer is asked through Sync. A case that hands no answer in
     * (`S(..., { crewRv })`) gets one that never arrives, which is the honest state for it: on its way. */
    Sync: { info: function () { return { lastSyncAt: T - 3600000 }; },
            crewReviews: o.crewReviews || function () { return new Promise(function () {}); },
            itsLookup: o.itsLookup || function () { return Promise.resolve({ error: 'not in this case' }); } },
  };
  sandbox.window = sandbox;
  // The one click handler mount() installs, reachable by the cases below: the
  // tests drive the screen through its own listener rather than past it.
  sandbox.__clickFns = clicks;
  sandbox.__inputFns = inputs;
  const ctx = vm.createContext(sandbox);
  // o.reviews: the module's source, so a broken copy can be loaded instead of the file (round 6's breaks).
  for (const f of SRC) vm.runInContext(f === 'screens/reviews.js' && o.reviews ? o.reviews : read(V2(f)), ctx, { filename: V2(f) });
  /* THE SHELL MOUNTS THE SCREEN, so the suite does too.
   *
   * Until INTEGRATION-NOTES 17 was fixed, `reviews.js` called its own `mount()`
   * at script load and this loader relied on that: the listener was simply
   * there. That load-time call WAS the defect — a listener installed before
   * `boot.js` had created `S`, and never removed for the whole session — so
   * `Shell.mount` now calls `mount()` on the way in and `unmount()` on the way
   * out, and a screen's load registers and nothing more. This line stands where
   * the frame's call stands. The checks below are unchanged. */
  if (sandbox.Reviews && typeof sandbox.Reviews.mount === 'function') sandbox.Reviews.mount();
  const realGo = sandbox.Router.go;
  sandbox.Router.go = function (id, params) { gone.push({ id: id, params: params }); return true; };
  sandbox.Router._realGo = realGo;
  // Module state (tab, filter, search, window, bus) is per-load, so each case
  // starts from the screen's own defaults rather than the last case's.
  sandbox.Reviews.tab('reviews');
  sandbox.Reviews.filter('all');
  sandbox.Reviews.search('');
  sandbox.Reviews.windowFirst(0);
  sandbox.Reviews.busFilter(null);
  return { win: sandbox, Reviews: sandbox.Reviews, db: db, toasts: toasts, sheets: sheets,
           clicks: clicks, inputs: inputs, scrolls: scrolls, gone: gone, mounted: mounted };
}

/* ---------------------------------------------------------------------------
 * THE FIXTURE. One bus, one service, one night, three typed names, four
 * reviews. `withDates` is the §18 switch: the SAME data with and without a
 * boarding time, which is the pair the office/crew-manager split turns on.
 * ------------------------------------------------------------------------- */
const REG = 'RJ09PA6126';
const BOARD = '2026-11-02 21:30:00';

function review(n, extra) {
  return Object.assign({
    id: 'rv-' + n, reviewId: String(n), routeId: 'r-1', source: 'Jaipur', dest: 'Indore',
    boardAt: BOARD, stars: 2, comment: 'Driver drove rashly and we left late',
    tags: ['staff'], submittedOn: '2026-11-03', reviewStatus: 'open', replied: false
  }, extra || {});
}

function fixture(o) {
  o = o || {};
  const dated = o.withDates !== false;
  const strip = (r) => {
    if (dated) return r;
    // Exactly what `redact_for` did to the office before §18: the journey taken
    // out and the record marked partial.
    const c = Object.assign({}, r);
    delete c.boardAt;
    c._redacted = true;
    return c;
  };
  const n = o.reviews == null ? 4 : o.reviews;
  const rbreviews = [];
  for (let i = 1; i <= n; i++) {
    rbreviews.push(strip(review(i, { stars: i === 1 ? 1 : (i === 4 ? 5 : 2) })));
  }
  return {
    rbreviews: rbreviews,
    rbcomplaints: [{ id: 'cs-77', caseNumber: '77', doj: '2026-11-02 21:30:00',
                     createdAt: '2026-11-03 08:00:00', status: 'open', issue: 'Bus left early',
                     source: 'Jaipur', dest: 'Indore', resolution: '', refundStatus: '', notes: [] }],
    rbservices: [{ id: 's-4471', routeIds: ['r-1'], startTime: '21:00' }],
    rbassign: [{ id: 'as-1', serviceId: 's-4471', date: '2026-11-02',
                 obs: [{ at: Date.UTC(2026, 10, 2, 16, 0), vehicleNo: REG,
                         driver1: 'BRIJESH K', driver2: 'Kesar Dvr', cro: 'Staff' }] }],
    rbreviewai: [{ id: 'ai-rv-1', rv: 'rv-1', faults: ['driver'], topics: ['rash driving', 'late start'],
                   safety: true, severity: 2, en: 'the comment names the driving, and the bus left 40 minutes late',
                   hi: 'HINDI EVIDENCE' }],
    rbaliasai: o.aliasai || [
      { id: 'al-RJ09PA6126-brijesh_k', pick: 'd-brij', conf: 'high', generic: false,
        reason: 'name matches and the duty log agrees', nights: 14, onBus: 14 },
      { id: 'al-RJ09PA6126-kesar_dvr', pick: 'd-kesar', conf: 'medium', generic: false,
        reason: 'two drivers share this bus', nights: 6, onBus: 3 },
      { id: 'al-RJ09PA6126-staff', pick: null, conf: 'high', generic: true, reason: 'not a name', nights: 9 }
    ],
    rbalias: o.alias || [],
    drivers: [{ id: 'd-brij', name: 'Brijesh', role: 'driver' },
              { id: 'd-kesar', name: 'Kesar Singh', role: 'driver' },
              { id: 'd-anil', name: 'Anil Jhansi', role: 'conductor' }],
    crewnotes: [], incidents: []
  };
}

function S(role, o) {
  o = o || {};
  return Object.assign({
    user: { id: 'u-' + role, role: role },
    cache: o.cache || fixture(o),
    density: o.density || 'yard',
    offline: !!o.offline, stale: !!o.stale
  }, o.crewRv !== undefined ? { crewRv: o.crewRv } : {}, o.params !== undefined ? { params: o.params } : {}, o.extra || {});
}

/* THE SERVER'S ANSWER for the fixture (round 6b; sync_server.crew_perf_answer's shape, docs/v2/plan/
 * round6b-office-reviews-ui.md): rv-1 traced to Brijesh (redBus name) and Anil (duty board), rv-2 to Brijesh alone,
 * rv-3 to nobody, rv-4 the sources disagree. CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): every
 * login is sent the day, the office as the other three, so there is no `dates: false` answer and no `dates` field. */
function answerFor() {
  const copy = (id, stars, extra) => Object.assign({ id: id, stars: stars, comment: 'Driver drove rashly and we left late',
    tags: ['staff'], source: 'Jaipur', dest: 'Indore', date: '2026-11-02' }, extra);
  const reviews = [
    copy('rv-1', 1, { regNo: REG, busId: 'b-1', confidence: 'high',
      crew: [{ crewId: 'd-brij', role: 'driver', vias: ['redpro'] }, { crewId: 'd-anil', role: 'conductor', vias: ['duty'] }] }),
    copy('rv-2', 2, { regNo: REG, busId: 'b-1', confidence: 'medium', crew: [{ crewId: 'd-brij', role: 'driver', vias: ['redpro', 'gate'] }] }),
    copy('rv-3', 2, { regNo: '', busId: null, confidence: 'none', crew: [] }),
    copy('rv-4', 5, { regNo: '', busId: null, confidence: 'conflict', crew: [] })
  ];
  return { state: 'ready', at: T, body: { asOf: T, days: 90, rule: { minReviews: 10, below: 60 },
    fleet: { n7: 0, n30: 4, avg30: 2.5, low30: 3 }, reviews: reviews,
    crew: { 'd-brij': { n7: 0, n30: 2, n90: 2, low30: 2, counted: 2, avg: 1.5, score: null, needsTalk: false, ids: ['rv-1', 'rv-2'] },
            'd-anil': { n7: 0, n30: 1, n90: 1, low30: 1, counted: 1, avg: 1, score: null, needsTalk: false, ids: ['rv-1'] } } } };
}

// The words a journey field would be named by, anywhere in the DOM.
const JOURNEY = [/\bPNR\b/i, /ticket\s*id/i, /\bseat\b/i, /\bfare\b/i, /board(ing)?\s*point/i,
                 /date of journey/i, /TR\d{4}/, /TIN-/];

function noJourney(html, where) {
  for (const re of JOURNEY) {
    assert(!re.test(html), where + ' names a journey field: ' + re);
  }
}

/* ===================================================================================================
 * 3. HOW THE OFFICE LOGIN IS SCOPED — the layer that has been wrong twice
 * =================================================================================================== */

test('the office reaches this screen and the four roles whose reviews are their own on Me do not', () => {
  const { win } = load();
  for (const role of ['owner', 'supervisor', 'crewmanager', 'office']) {
    assert(win.Caps.can(role, 'crewReviews'), role + ' cannot reach Reviews');
  }
  for (const role of ['store', 'mechanic', 'driver', 'conductor']) {
    assert(!win.Caps.can(role, 'crewReviews'), role + ' can reach Reviews');
  }
  assert.deepEqual(win.Caps.SCREENS.reviews.declares, ['crewReviews'],
                   'the screen must declare the capability it needs; a screen that declares nothing is unreachable by everybody');
});

test('the office gets the reviews, the complaints and Claude\u2019s fault reading, which is what the login is for', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('office'));
  /* CHANGED ON PURPOSE, round 6b (item 5): "Each row names the bus and the crew and gives the first words of what the
   * passenger wrote." The words used to be the opened review's alone; the row now carries their first words, cut to
   * one line, and the opened review still has all of them. */
  assert(/Driver drove rashly/.test(html), 'the row does not give the first words of what the passenger wrote');
  const m = Reviews.model(S('office'));
  assert.equal(m.reviewTotal, 4, 'the office received no reviews: that is db6101f all over again');
  assert.equal(m.complaintTotal, 1);
  assert(/Reviews/.test(html) && /Complaints/.test(html));
});

test('THE CHECK FOR THE LEAK: no journey field and no label naming one reaches the office, in the list or in the opened review', () => {
  const { Reviews, win, sheets } = load();
  for (const role of ['office', 'crewmanager', 'owner', 'supervisor']) {
    for (const density of ['yard', 'desk']) {
      for (const tab of ['reviews', 'complaints', 'names']) {
        Reviews.tab(tab);
        for (const filt of ['all', 'low', 'conflict', 'untraced']) {
          Reviews.filter(filt);
          noJourney(Reviews.render(S(role, { density: density })), role + '/' + density + '/' + tab);
        }
      }
    }
    Reviews.tab('reviews');
    Reviews.filter('all');
    // And the opened review, which is where a lookup control would have lived —
    // in BOTH places it is drawn: the yard sheet and the desk panel.
    win.S = S(role);
    Reviews.openAt(null);
    Reviews.render(S(role, { density: 'yard' }));      // the next press opens a sheet
    sheets.length = 0;
    callReviewOpen(win, 'rv-1');
    assert(sheets.length === 1, 'the review did not open for ' + role);
    noJourney(sheets[0].title + sheets[0].body, role + "'s opened review");
    assert(!/look\s*up/i.test(sheets[0].body), 'a lookup control exists for ' + role);

    Reviews.render(S(role, { density: 'desk' }));      // the next press fills the panel
    callReviewOpen(win, 'rv-1');
    const desk = Reviews.render(S(role, { density: 'desk' }));
    assert(/class="rv-panel"/.test(desk), 'the desk review did not open as a panel for ' + role);
    noJourney(desk, role + "'s desk panel");
    assert(!/look\s*up/i.test(desk), 'a lookup control exists in ' + role + "'s panel");
    Reviews.openAt(null);
  }
});

/* The sheet is opened through the screen's own click path, so the test cannot
 * reach past the listener to a private function. */
function callReviewOpen(win, id) {
  findClick(win)({
    target: {
      closest: (sel) => {
        if (sel === 'input, select, textarea, label, .num') return null;
        if (sel === '[data-review]') return { getAttribute: () => id };
        return null;
      }
    },
    preventDefault() {}
  });
}
function findClick(win) {
  // The one listener mount() installed, captured off the stub document.
  return win.__clickFns[win.__clickFns.length - 1];
}

test('the office line stands where the journey would have been, so a reader stops looking rather than believing the data failed', () => {
  const { win, sheets } = load();
  win.S = S('office', { withDates: false });
  callReviewOpen(win, 'rv-1');
  assert.equal(sheets.length, 1);
  assert(/Passenger ticket details are not part of this screen\./.test(sheets[0].body),
         'the office review does not say why the ticket is absent');
});

test('the name queue is absent for the office — it is manageDrivers, which the office does not hold', () => {
  const { Reviews, win } = load();
  assert(!win.Caps.can('office', 'manageDrivers'), 'the office must not hold manageDrivers');
  const m = Reviews.model(S('office'));
  assert.deepEqual(m.tabs, ['reviews', 'complaints'], 'the office is offered the name queue');
  assert.equal(m.queueTotal, null);
  const html = Reviews.render(S('office'));
  assert(!/Names to confirm/.test(html), 'the office is shown the name queue tab');
  assert(!/Yes, Brijesh|Not a person|Someone else/.test(html), 'the office is shown a queue control');
  // A control a person may not use is ABSENT, never disabled.
  assert(!/aria-disabled/.test(html), 'a control is disabled rather than absent');
});

test('the crew manager DOES get the queue and the office does not, on identical data', () => {
  const { Reviews } = load();
  assert.deepEqual(Reviews.model(S('crewmanager')).tabs, ['reviews', 'complaints', 'names']);
  assert.deepEqual(Reviews.model(S('office')).tabs, ['reviews', 'complaints']);
});

/* §3.1: at desk the review opens in the remaining column as a PANEL and not a
 * <dialog>, "same markup, no <dialog>, because at desk the list and the review
 * are read together". Same markup means one builder, so the two cannot drift. */
test('at desk the review is a panel beside the list, not a dialog; at yard it is a sheet', () => {
  const { Reviews, win, sheets } = load();
  win.S = S('crewmanager');
  Reviews.render(S('crewmanager', { density: 'desk' }));
  callReviewOpen(win, 'rv-1');
  assert.deepEqual(sheets, [], 'a desk press opened a dialog over a list it is meant to be read beside');
  const desk = Reviews.render(S('crewmanager', { density: 'desk' }));
  assert(/class="rv-panel"[\s\S]*class="rv-sheet"/.test(desk), 'the panel does not reuse the sheet markup');
  assert(/rv-list[\s\S]*rv-panel/.test(desk), 'the panel is not beside the list, after it');
  // The list is still there: that is the whole reason for the panel.
  assert(/class="v2row rv-row"/.test(desk), 'the panel replaced the list');

  Reviews.render(S('crewmanager', { density: 'yard' }));
  callReviewOpen(win, 'rv-1');
  assert.equal(sheets.length, 1, 'a yard press did not open a sheet');
  assert(!/rv-panel/.test(Reviews.render(S('crewmanager', { density: 'yard' }))),
         'a 360px phone drew two columns');
  Reviews.openAt(null);
});

test('changing tab closes the desk panel: the open review is not on the complaints tab', () => {
  const { Reviews, win } = load();
  win.S = S('crewmanager');
  Reviews.render(S('crewmanager', { density: 'desk' }));
  callReviewOpen(win, 'rv-1');
  assert.equal(Reviews.openAt(), 'rv-1');
  Reviews.tab('complaints');
  assert.equal(Reviews.openAt(), null, 'the panel kept a review the list no longer holds');
  Reviews.tab('reviews');
});

/* ===================================================================================================
 * 4. DECISIONS.md §18 — A MISSING DATE IS A SENTENCE, NEVER A ZERO
 * =================================================================================================== */

test('THE §18 CHECK: with boardAt absent nothing reads as zero: every row keeps its dash, and the reviews all arrive', () => {
  const { Reviews } = load();
  const m = Reviews.model(S('office', { withDates: false }));
  const html = Reviews.render(S('office', { withDates: false }));
  /* CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md). Round 6b made this hold its own
   * sentence, "Dates are not shown to this login.", and rows with no dash, for an office its server sent no dates. The
   * office is sent the journey's date as the live server sends it, so the sentence is gone, and with it the screen's
   * reading of a holding with no dates as a statement about the login: nothing here is counted from a date on the
   * device any more (the trace and its two filters are the server's, next check). What stays true from §18, as round
   * 6 had it: a missing date never reads as zero, and an unknown date is the dash. */
  assert(!/Dates are not shown|Review dates are not available/.test(html), 'a sentence about this login\'s dates is drawn');
  // A permanent zero reads as "no complaints", and that is the defect.
  assert(!/data-state="zero"/.test(html), 'a figure computed from a date it does not hold reads as zero');
  const rows = html.split('class="v2row rv-row"').slice(1).map((r) => r.slice(0, r.indexOf('</button>')));
  assert(rows.length === 4 && rows.every((r) => r.indexOf('\u2014') >= 0), 'an unknown date does not read as a dash in its row');
  assert.equal(m.reviewTotal, 4, 'the reviews themselves must still arrive');
});

test('and the two filters computed from a boarding time are ABSENT rather than two zeroes', () => {
  const { Reviews } = load();
  assert.deepEqual(Reviews.model(S('office', { withDates: false })).filters, ['all', 'low'],
                   'Conflict and Untraced are offered to a login that cannot compute either');
  const html = Reviews.render(S('office', { withDates: false }));
  assert(!/data-filter="untraced"/.test(html) && !/data-filter="conflict"/.test(html));
  // Low is 1-2 stars and needs no date at all, so it stays and still works.
  assert(/data-filter="low"/.test(html), 'a filter that needs no date was dropped with the ones that do');
  Reviews.filter('low');
  assert.equal(Reviews.model(S('office', { withDates: false })).total, 3, 'the star filter stopped working');
  Reviews.filter('all');
});

test('THE PAIR: the same data WITH a boarding time draws real dates, the four filters and no sentence', () => {
  const { Reviews } = load();
  /* CHANGED ON PURPOSE, round 6b (items 1 and 5): Conflict and Untraced are the server's findings, so the four
   * filters are offered with the server's answer here (handed in), and only then. */
  const m = Reviews.model(S('crewmanager', { crewRv: answerFor() }));
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the model's `dateless` is gone with the sentence.
  assert.deepEqual(m.filters, ['all', 'low', 'conflict', 'untraced']);
  const html = Reviews.render(S('crewmanager', { crewRv: answerFor() }));
  assert(!/Dates are not shown/.test(html), 'a login that HAS the dates is told it has not');
  assert(/2 Nov/.test(html), 'the row does not carry the date it has');
});

test('one review missing its date is a dash, not a sentence: unknown per record and unknown per login are different claims', () => {
  const { Reviews } = load();
  const cache = fixture();
  delete cache.rbreviews[0].boardAt;         // one of four
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the model's `dateless` is gone with the sentence.
  const html = Reviews.render(S('crewmanager', { cache: cache }));
  assert(!/Dates are not shown|Review dates are not available/.test(html));
  assert(/\u2014/.test(html), 'the one dateless row lost its dash');
});

test('a dateless review sorts LAST and keeps a stable order, because unknown is not oldest', () => {
  const { Reviews } = load();
  const cache = fixture();
  delete cache.rbreviews[3].boardAt;
  const rows = Reviews.model(S('crewmanager', { cache: cache })).rows;
  assert.equal(rows[rows.length - 1].id, 'rv-4');
  assert.equal(rows[rows.length - 1].at, null);
});

test('a dateless review is not counted as Untraced: "we were not sent the date" is not "nobody could be found"', () => {
  const { Reviews } = load();
  Reviews.filter('untraced');
  /* CHANGED ON PURPOSE, round 6b: Untraced is the server's finding, and the server traces with the dates the office
   * is not sent. Without its answer there is no Untraced at all (the filter is not offered, so nothing reads as a
   * count of untraced); with it, exactly the reviews the server traced to nobody, whatever this login's dates. */
  assert.deepEqual(Reviews.model(S('office', { withDates: false })).filters, ['all', 'low'],
                   'Untraced is offered with no answer from the server to count it by');
  const m = Reviews.model(S('office', { withDates: false, crewRv: answerFor() }));
  assert.deepEqual(m.rows.map((r) => r.id), ['rv-3'], 'Untraced with the answer is not the one review the server traced to nobody');
  Reviews.filter('all');
});

/* ===================================================================================================
 * 5. FOUR THOUSAND WINDOWED ROWS (DECISIONS.md §20)
 * =================================================================================================== */

function manyReviews(n) {
  const cache = fixture({ reviews: 0 });
  const day = 86400000;
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 9, 1) + i * 600000);
    const pad = (x) => (x < 10 ? '0' : '') + x;
    cache.rbreviews.push(review(i + 1, {
      boardAt: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate())
        + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':00',
      stars: (i % 5) + 1
    }));
  }
  return cache;
}

test('THE WINDOW: 4,012 reviews draw a window of rows, not 4,012 rows', () => {
  const { Reviews } = load();
  const cache = manyReviews(4012);
  const html = Reviews.render(S('crewmanager', { cache: cache, density: 'desk' }));
  const drawn = (html.match(/class="v2row rv-row"/g) || []).length;
  assert(drawn > 0, 'nothing drew');
  assert(drawn <= Reviews.WINDOW + 40,
         drawn + ' rows in one draw; §20 measured 2,384 at 410-619 ms on an i9 and the office runs Core 2 Duos');
  assert.equal(Reviews.model(S('crewmanager', { cache: cache })).total, 4012,
               'the window must not become a cap: a cap of 200 on a list somebody searches hides the answer');
});

test('and its scroll height is rows x --row-h in a calc(), computed from the token and never measured', () => {
  const { Reviews } = load();
  const cache = manyReviews(4012);
  Reviews.windowFirst(600);
  const html = Reviews.render(S('crewmanager', { cache: cache }));
  const m = /class="rv-win" style="padding: calc\(var\(--row-h\) \* (\d+)\) 0 calc\(var\(--row-h\) \* (\d+)\)"/.exec(html);
  assert(m, 'the window does not pad itself in --row-h: ' + (html.match(/rv-win[^>]*/) || ['missing'])[0]);
  assert.equal(Number(m[1]), 600, 'the rows above the window are not accounted for');
  assert.equal(Number(m[1]) + Number(m[2]) + (html.match(/class="v2row rv-row"/g) || []).length, 4012,
               'above + drawn + below must be every row, or the scrollbar lies');
  assert(!/\d+px/.test((html.match(/class="rv-win" style="[^"]*"/) || [''])[0]), 'a px literal in the window padding');
  Reviews.windowFirst(0);
});

test('the count line states the total and the window, in the words §3.8 gives', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('crewmanager', { cache: manyReviews(4012) }));
  /* CHANGED ON PURPOSE, round 6b (item 5): "200 shown" read as a cap, and on the screen it was one (the list jumped
   * back to its top on every redraw). Every review is reached by scrolling now, and the line says so. */
  assert(/4,012 reviews\. Scroll for more, or narrow with a filter\./.test(html),
         'the count line is wrong: ' + (html.match(/rv-count">[^<]*/) || ['missing'])[0]);
});

test('one item draws one row and no count line', () => {
  const { Reviews } = load();
  const cache = fixture({ reviews: 1 });
  const html = Reviews.render(S('crewmanager', { cache: cache }));
  assert.equal((html.match(/class="v2row rv-row"/g) || []).length, 1);
  assert(!/rv-count/.test(html), 'a one-row list drew a count line');
  assert(!/rv-win/.test(html), 'a one-row list drew a window');
});

test('NO `at` ON A FIGURE INSIDE A ROW: the list states its freshness once, in its header', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('crewmanager', { cache: manyReviews(300) }));
  const list = html.slice(html.indexOf('rv-win'));
  assert(!/figure-note/.test(list),
         'a row figure carries an age, which adds a block element, triples the row height and runs ageWords per row');
  const head = html.slice(0, html.indexOf('rv-tabs'));
  assert(/figure/.test(head), 'the header lost the one figure that may carry the age');
});

test('a review row carries exactly one thing in its action column, and it is the stars', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('crewmanager'));
  const act = /<div class="act">([\s\S]*?)<\/div><\/button>/.exec(html);     // round 7: div.act (changed on purpose)
  assert(act, 'no action column');
  assert.equal((act[1].match(/class="figure"/g) || []).length, 1);
  assert(!/badge|btn/.test(act[1]), 'the review row grew a second thing in .act');
});

/* The Reviews artboard: the star's tile reads the rating before the words (one or two stars red, three orange, four
 * and five green); the tone rides on the lead, so the row's own class string, which the window and the sweep match,
 * is untouched. MUTATION: drop `toneOf(r.stars)` from reviewRows. */
test('a review row\'s star tile carries the rating\'s tone, and the row\'s class is still exactly v2row rv-row', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('crewmanager'));
  const leads = html.split('class="v2row rv-row"').slice(1).map((r) => /<span class="lead([^"]*)">/.exec(r)[1]);
  assert(leads.length >= 2, 'no review rows drawn');
  assert(leads.every((x) => /^ tone-(bad|warn|ok)$/.test(x)), 'a rated row has no tone: ' + JSON.stringify(leads));
  assert(leads.some((x) => x === ' tone-bad'), 'a low rating is not red');
  assert(leads.some((x) => x === ' tone-ok'), 'a good rating is not green');
});

/* ===================================================================================================
 * 6. THE TYPED-NAME QUEUE — one tap, never pre-committed, always reversible
 * =================================================================================================== */

test('a high-confidence pick is PRE-FILLED INTO THE LABEL and nothing is selected or written', () => {
  const { Reviews, db } = load();
  Reviews.tab('names');
  const html = Reviews.render(S('crewmanager'));
  assert(/Yes, Brijesh/.test(html), "Claude's high-confidence pick is not in the button label");
  assert(/data-crew="d-brij"/.test(html), 'the button does not carry the crew member it would write');
  /* Read the whole of each queue row — its OPENING TAG included, because a
   * pre-selection written before data-pair is exactly the one a check anchored
   * on data-pair cannot see. */
  const qrows = html.split('<div class="v2row rv-q').slice(1)
    .map((s) => wholeRow('<div class="v2row rv-q' + s, 0));
  assert(qrows.length >= 3, 'only ' + qrows.length + ' queue rows to check');
  for (const qrow of qrows) {
    assert(!/\bchecked\b|<option[^>]*\bselected\b|aria-selected="true"|aria-pressed="true"|\bdata-selected\b/.test(qrow),
           'a queue row is pre-selected: ' + qrow.slice(0, 160));
  }
  assert.deepEqual(db.writes, [], 'rendering the queue wrote an alias');
  Reviews.tab('reviews');
});

test('a medium-confidence suggestion is NOT in the primary button: it says "Choose the crew member" and the suggestion moves to the sub-line', () => {
  const { Reviews } = load();
  Reviews.tab('names');
  const html = Reviews.render(S('crewmanager', { density: 'yard' }));
  const row = rowWith(html, 'data-pair="al-RJ09PA6126-kesar_dvr"');
  assert(row, 'the medium-confidence row is missing');
  assert(/Choose the crew member/.test(row[0]),
         'a medium-confidence guess is one tap from being accepted: ' + row[0].slice(0, 300));
  assert(!/Yes, Kesar/.test(row[0]));
  assert(/Claude: Kesar Singh \u2014 6 nights on this bus/.test(row[0]),
         "Claude's evidence is not on the row");
  Reviews.tab('reviews');
});

test('the queue offers the three buttons in one order, and the row itself does nothing', () => {
  const { Reviews } = load();
  Reviews.tab('names');
  const html = Reviews.render(S('crewmanager'));
  const row = rowWith(html, 'data-pair="al-RJ09PA6126-brijesh_k"')[0];
  const order = ['rvConfirm', 'rvElse', 'rvGeneric'].map((a) => row.indexOf('data-act="' + a + '"'));
  assert(order.every((i) => i >= 0), 'a queue button is missing: ' + order.join(','));
  assert(order[0] < order[1] && order[1] < order[2], 'the three buttons are in a different order');
  assert(!/^<button class="v2row rv-q"/.test(row), 'the queue row is itself a button');
  Reviews.tab('reviews');
});

test("CLAUDE'S OWN AUTO-CONFIRMS STAY VISIBLE AND KEEP THE THREE BUTTONS: that is the undo, and burying it is how a wrong attribution spreads", () => {
  const { Reviews } = load();
  const cache = fixture({ alias: [
    { id: 'al-RJ09PA6126-brijesh_k', name: 'BRIJESH K', regNo: REG, role: 'driver', status: 'crew',
      crewId: 'd-brij', decidedBy: 'claude', decidedAt: T - 86400000, auto: true,
      reason: 'name matches', evidence: { nights: 14, onBus: 14 }, history: [] }
  ] });
  Reviews.tab('names');
  const html = Reviews.render(S('crewmanager', { cache: cache }));
  const row = rowWith(html, 'data-pair="al-RJ09PA6126-brijesh_k"');
  assert(row, "Claude's own auto-confirm vanished from the queue, so there is no way back from it");
  assert(/Decided by Claude/.test(row[0]), 'the row does not say who decided it');
  for (const a of ['rvConfirm', 'rvElse', 'rvGeneric']) {
    assert(row[0].indexOf('data-act="' + a + '"') >= 0, 'the undo lost ' + a);
  }
  assert(/A row that Claude decided can be changed here\./.test(html),
         'nothing on screen says the auto-decided rows can be changed');
  Reviews.tab('reviews');
});

test('a name a PERSON decided leaves the queue, which is what lets the count reach zero', () => {
  const { Reviews } = load();
  const cache = fixture({ alias: [
    { id: 'al-RJ09PA6126-brijesh_k', name: 'BRIJESH K', regNo: REG, role: 'driver', status: 'crew',
      crewId: 'd-brij', decidedBy: 'u-off', decidedAt: T, history: [] },
    { id: 'al-RJ09PA6126-kesar_dvr', name: 'Kesar Dvr', regNo: REG, role: 'driver', status: 'crew',
      crewId: 'd-kesar', decidedBy: 'u-off', decidedAt: T, history: [] },
    { id: 'al-RJ09PA6126-staff', name: 'Staff', regNo: REG, role: 'driver', status: 'generic',
      crewId: null, decidedBy: 'u-off', decidedAt: T, history: [] }
  ] });
  Reviews.tab('names');
  const m = Reviews.model(S('crewmanager', { cache: cache }));
  assert.equal(m.queueTotal, 0, 'the queue cannot reach zero, which is the one thing it exists to do');
  const html = Reviews.render(S('crewmanager', { cache: cache }));
  assert(/Every name is matched/.test(html), 'the zero state is a counter saying nought, not an answer');
  assert(/Checked just now\./.test(html));
  Reviews.tab('reviews');
});

test('A BULK CONFIRM SHOWS ITS WORK: the button is below its rows, and it is aria-disabled until they are the list', () => {
  const { Reviews } = load();
  Reviews.tab('names');
  const html = Reviews.render(S('crewmanager', { cache: bulkFixture() }));
  const btn = html.indexOf('data-act="rvGroup"');
  const lastRow = html.lastIndexOf('class="v2row rv-q"');
  assert(btn >= 0, 'no group confirm offered');
  assert(lastRow < btn, 'the bulk button is above its rows, so it can be pressed before the list is read');
  assert(/Confirm \d+ high-confidence names on RJ09PA6126/.test(html),
         'the bulk button does not name its count and its bus');
  /* aria-disabled in the MARKUP until the rows are the list — the one place on
   * this screen aria-disabled is not a write in flight (§3.7). */
  const tag = /<button[^>]*data-act="rvGroup"[^>]*>/.exec(html)[0];
  assert(/aria-disabled="true"/.test(tag), 'the bulk button is live before its rows are the list: ' + tag);
  Reviews.busFilter(REG);
  const after = /<button[^>]*data-act="rvGroup"[^>]*>/.exec(Reviews.render(S('crewmanager', { cache: bulkFixture() })))[0];
  assert(!/aria-disabled/.test(after), 'the bulk button stays disabled after its rows are on screen: ' + after);
  Reviews.busFilter(null);
  Reviews.tab('reviews');
});

function bulkFixture() {
  const cache = fixture({ aliasai: [] });
  cache.rbassign = [{ id: 'as-1', serviceId: 's-4471', date: '2026-11-02', obs: [
    { at: Date.UTC(2026, 10, 2, 16, 0), vehicleNo: REG, driver1: 'BRIJESH K', driver2: 'Kesar Dvr', cro: 'Anil Jhansi' }
  ] }];
  cache.rbaliasai = [
    { id: 'al-RJ09PA6126-brijesh_k', pick: 'd-brij', conf: 'high', nights: 14, reason: 'a' },
    { id: 'al-RJ09PA6126-kesar_dvr', pick: 'd-kesar', conf: 'high', nights: 11, reason: 'b' },
    { id: 'al-RJ09PA6126-anil_jhansi', pick: 'd-anil', conf: 'high', nights: 9, reason: 'c' }
  ];
  return cache;
}

test('a queue narrowed to one bus says how many are left, because each confirm is its own write', () => {
  const { Reviews } = load();
  Reviews.tab('names');
  Reviews.busFilter(REG);
  const html = Reviews.render(S('crewmanager', { cache: bulkFixture() }));
  assert(/3 left on this bus/.test(html), 'the narrowed queue does not say what is left: '
         + (html.match(/rv-count">[^<]*/) || ['missing'])[0]);
  Reviews.busFilter(null);
  Reviews.tab('reviews');
});

test('a windowed queue is a one-line queue: the evidence sub-line is dropped rather than wrapping a row windowing positions by arithmetic', () => {
  const { Reviews } = load();
  const cache = bulkFixture();
  // Small queue at yard: the sub-line is there.
  Reviews.tab('names');
  assert(/class="sub"/.test(Reviews.render(S('crewmanager', { cache: cache, density: 'yard' }))),
         'the yard queue lost its evidence line while it was small enough to carry it');
  // At desk it is one line, always.
  assert(!/class="sub"/.test(Reviews.render(S('crewmanager', { cache: cache, density: 'desk' }))),
         'a desk row is 32px and cannot hold a second line');
  Reviews.tab('reviews');
});

/* ===================================================================================================
 * 7. CLAUDE'S READING OF FAULT, AND THE ONE THING THIS SCREEN CANNOT RECORD
 * =================================================================================================== */

test("Claude's reading is labelled a reading, shows the evidence beside the verdict, and never the verdict alone", () => {
  const { win, sheets } = load();
  win.S = S('office');
  callReviewOpen(win, 'rv-1');
  const body = sheets[0].body;
  assert(/Claude(?:'|&#39;)s reading, not a finding\./.test(body), 'the reading is presented as a finding');
  assert(/Fault: driver/.test(body));
  assert(/Safety: yes/.test(body));
  assert(/Severity 2 of 3/.test(body));
  assert(/Why: the comment names the driving/.test(body), 'the verdict is shown without its evidence');
});

test('the Hindi comes from the record\u2019s own hi field and is not translated in the client', () => {
  const { win, sheets } = load({ lang: 'hi' });
  win.S = S('office');
  callReviewOpen(win, 'rv-1');
  assert(/HINDI EVIDENCE/.test(sheets[0].body), "the client translated Claude's evidence instead of reading hi");
});

test('a review whose reading failed to load keeps the review and says so — never a blank card and never a fabricated verdict', () => {
  const { win, sheets } = load();
  win.S = S('office');
  callReviewOpen(win, 'rv-2');          // no ai-rv-2 in the fixture
  const body = sheets[0].body;
  assert(/Claude has not read this one yet/.test(body));
  assert(!/Fault:|Severity/.test(body), 'a verdict was drawn for a review nobody read');
  assert(/rv-said/.test(body), 'the passenger\u2019s words were dropped with the reading');
});

test('there is no "I disagree" control, because there is nowhere to record it: the three real paths are offered instead', () => {
  const { win, sheets } = load();
  // CHANGED ON PURPOSE, round 6b (item 6): a note is about somebody, so it is offered on a review the server traced.
  win.S = S('office', { crewRv: answerFor() });
  callReviewOpen(win, 'rv-1');
  assert(!/disagree|wrong about/i.test(sheets[0].body), 'a control that writes nothing');
  assert(/Write what was said/.test(sheets[0].body), 'the office\u2019s one write is missing');
});

test('"Write what was said" is absent without crewNote and "Log an incident" absent without logIncident', () => {
  const { win, sheets } = load();
  // The office holds crewNote and not logIncident (02 §2.1).
  assert(win.Caps.can('office', 'crewNote'));
  assert(!win.Caps.can('office', 'logIncident'));
  // CHANGED ON PURPOSE, round 6b (item 6): a note is about somebody, so it is offered on a review the server traced.
  win.S = S('office', { crewRv: answerFor() });
  callReviewOpen(win, 'rv-1');
  assert(/Write what was said/.test(sheets[0].body));
  assert(!/Log an incident/.test(sheets[0].body), 'the office is offered a write it does not hold');
  assert(!/aria-disabled/.test(sheets[0].body), 'a control is disabled rather than absent');
});

test('the conversation note carries its label above the box, and says it cannot be changed before the box', () => {
  const { Reviews } = load();
  const sheet = Reviews.noteSheet('Brijesh', 'd-brij');
  assert(/Office record\. Brijesh never sees this\./.test(sheet));
  assert(sheet.indexOf('Office record') < sheet.indexOf('<textarea'), 'the label is below the box');
  assert(/Once saved, this cannot be changed or deleted/.test(sheet));
  assert(!/data-act="rvNoteEdit"|data-act="rvNoteDelete"/.test(sheet),
         'an append-only store grew an edit or delete control');
  assert(/Not saved until you press Save/.test(sheet));
  /* §3.7: aria-disabled until there IS text. This one is a write that cannot be
   * made yet, not a write the person may not make, which is the one distinction
   * that makes a disabled control right rather than an absent one. */
  const save = /<button[^>]*data-act="rvNoteSave"[^>]*>/.exec(sheet)[0];
  assert(/aria-disabled="true"/.test(save), 'an empty note can be saved: ' + save);
});

test('a sheet\u2019s Save arms itself when there is text, and typing never redraws the sheet from under the hand', () => {
  const { win, mounted, inputs } = load();
  assert.equal(inputs.length, 1, 'mount() registered ' + inputs.length + ' input listeners, not one');
  win.S = S('office');
  const save = fakeEl({ 'data-act': 'rvNoteSave', 'aria-disabled': 'true' });
  const text = { value: '', tagName: 'TEXTAREA' };
  const form = {
    getAttribute: (k) => (k === 'data-sheet' ? 'rvnote' : null),
    querySelector: (sel) => (/textarea/.test(sel) ? text : save)
  };
  const field = {
    value: '', getAttribute: (k) => (k === 'data-field' ? 'text' : null),
    closest: (sel) => (sel === '[data-sheet]' ? form : null)
  };
  const before = mounted.length;
  const fn = inputs[inputs.length - 1];
  fn({ target: field });
  assert.equal(save.getAttribute('aria-disabled'), 'true', 'an empty box armed Save');
  text.value = 'We spoke about the late start.';
  fn({ target: field });
  assert.equal(save.getAttribute('aria-disabled'), null, 'text did not arm Save');
  assert.equal(mounted.length, before, 'typing redrew the sheet, which loses what was typed');
});

/* ===================================================================================================
 * 8. EVERY OTHER STATE (§3.6)
 * =================================================================================================== */

test('loading draws a skeleton and the tab counts are DASHES, because 14 and 0 must not look alike while it reads', () => {
  const { Reviews } = load();
  const html = Reviews.render({ user: { id: 'u-off', role: 'office' }, cache: {}, density: 'yard' });
  assert(/skeleton|aria-busy/.test(html), 'no skeleton while loading');
  const tabs = /class="tabs rv-tabs"[\s\S]*?<\/div>/.exec(html)[0];
  assert(!/data-state="zero"/.test(tabs), 'a count read zero before anything was read');
  assert((tabs.match(/data-state="unknown"/g) || []).length >= 2, 'the tab counts are not dashes while loading');
});

test('empty names the filter it is empty under, so the reader knows what to undo', () => {
  const { Reviews } = load();
  const cache = fixture({ reviews: 0 });
  Reviews.filter('low');
  assert(/No reviews with 1 or 2 stars/.test(Reviews.render(S('office', { cache: cache }))));
  assert(/Try All, or another month\./.test(Reviews.render(S('office', { cache: cache }))));
  Reviews.filter('all');
  assert(/No reviews yet/.test(Reviews.render(S('office', { cache: cache }))));
});

test('offline KEEPS the local rows and says the collector has not run, rather than implying the list is complete', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('office', { offline: true }));
  assert((html.match(/class="v2row rv-row"/g) || []).length === 4, 'offline dropped local records that are real');
  assert(/No new reviews since \d\d:\d\d\./.test(html), 'offline does not say the collector is behind');
  assert(!/offline-state|offlineState/.test(html));
});

test('offline with nothing local shows the offline state rather than "there are none"', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('office', { cache: fixture({ reviews: 0 }), offline: true }));
  assert(!/No reviews yet/.test(html), 'a list that has not synced was reported as empty');
});

test('the error state names the list and carries a Retry, and the empty state is not drawn for a list that failed', () => {
  const { Reviews } = load();
  const html = Reviews.render(S('office', { extra: { error: true } }));
  assert(/Could not read the reviews/.test(html), 'a failed read drew something else');
  assert(/data-state-retry/.test(html), 'the error state has no Retry');
  assert(!/No reviews yet|v2row rv-row/.test(html), 'a failed read was reported as "there are none"');
  assert(!/overwrite|keep mine/i.test(html), 'a refusal was turned into a question about a clock');
});

/* Everything on this screen is a local record and works offline. The two
 * exceptions are the server's own collector calls, and offline they are ABSENT
 * with the reason, not buttons that fail when pressed (§3.6). */
test('the two server asks are absent offline, with "Needs a connection" in their place', () => {
  const { Reviews, win, sheets } = load();
  Reviews.tab('names');
  const on = Reviews.render(S('crewmanager'));
  assert(/data-act="rvAskName"/.test(on), 'the name ask is missing online');
  const off = Reviews.render(S('crewmanager', { offline: true }));
  assert(!/data-act="rvAskName"/.test(off), 'a button that cannot work is offered offline');
  assert(/Needs a connection/.test(off), 'nothing says why the ask is gone');
  Reviews.tab('reviews');
  // And the per-review ask, which only appears where there is nothing to read.
  /* CHANGED ON PURPOSE, round 6b (item 7): Claude's reading is asked by the owner and the supervisor -- the server
   * refuses anybody else, and the old app offered it only to them (aiReviewsCard: can(role, 'dashboard')). */
  win.S = S('supervisor');
  callReviewOpen(win, 'rv-2');
  assert(/data-act="rvAskRead"/.test(sheets[0].body), 'an unread review offers no way to ask');
  sheets.length = 0;
  callReviewOpen(win, 'rv-1');
  assert(!/data-act="rvAskRead"/.test(sheets[0].body), 'a review Claude has read offers to read it again');
});

test('a tab and a filter change what is drawn and never push a route: a back press must leave the screen', () => {
  const { win, mounted, gone } = load();
  win.S = S('crewmanager');
  const click = findClick(win);
  click({ target: { closest: (sel) => {
    if (sel === 'input, select, textarea, label, .num') return null;
    if (sel === '[data-act]') return null;
    if (sel === '[data-tab]') return { getAttribute: () => 'names' };
    return null;
  } }, preventDefault() {} });
  assert.equal(win.Reviews.tab(), 'names');
  assert.deepEqual(gone, [], 'a tab pushed a route');
  assert(mounted.length >= 1, 'the screen did not redraw');
  win.Reviews.tab('reviews');
});

test('a click that starts in the search field returns before [data-act] is read', () => {
  const { win, mounted } = load();
  win.S = S('crewmanager');
  let readAct = false;
  findClick(win)({ target: { closest: (sel) => {
    if (sel === 'input, select, textarea, label, .num') return { field: true };
    if (sel === '[data-act]') { readAct = true; return null; }
    return null;
  } }, preventDefault() {} });
  assert(!readAct, 'the handler read [data-act] after a field was clicked, which is the shipped regression');
});

/* ===================================================================================================
 * 9. THE WRITES
 * =================================================================================================== */

test('confirming a name writes one rbalias with the id trace.js would build, and toasts once', () => {
  const { win, db, toasts } = load();
  win.S = S('crewmanager');
  Object.assign(win.document, { querySelector: () => null });
  const el = fakeEl({ 'data-act': 'rvConfirm', 'data-crew': 'd-brij', 'data-pair': 'al-RJ09PA6126-brijesh_k' });
  win.Reviews.tab('names');
  return clickEl(win, el).then(() => {
    assert.equal(db.writes.length, 1, 'wrote ' + db.writes.length + ' records, not one');
    assert.equal(db.writes[0].store, 'rbalias');
    assert.equal(db.writes[0].rec.id, require('./trace.js').aliasId('BRIJESH K', REG));
    assert.equal(db.writes[0].rec.status, 'crew');
    assert.equal(db.writes[0].rec.crewId, 'd-brij');
    assert.equal(db.writes[0].rec.decidedBy, 'u-crewmanager');
    assert.deepEqual(toasts.map((t) => t.text), ['Name confirmed']);
    win.Reviews.tab('reviews');
  });
});

test('"Not a person" writes status generic and points at nobody', () => {
  const { win, db } = load();
  win.S = S('crewmanager');
  const el = fakeEl({ 'data-act': 'rvGeneric', 'data-pair': 'al-RJ09PA6126-staff' });
  return clickEl(win, el).then(() => {
    assert.equal(db.writes.length, 1);
    assert.equal(db.writes[0].rec.status, 'generic');
    assert.equal(db.writes[0].rec.crewId, null);
  });
});

test('a confirm whose write is refused says the name is kept on this phone, and never asks about a clock', () => {
  const { win, toasts } = load();
  win.S = S('crewmanager');
  win.DB.put = () => Promise.reject(new Error('refused'));
  const el = fakeEl({ 'data-act': 'rvConfirm', 'data-crew': 'd-brij', 'data-pair': 'al-RJ09PA6126-brijesh_k' });
  return clickEl(win, el).then(() => {
    assert(/Not sent\. The name is saved on this phone\./.test(toasts.map((t) => t.text).join('|')),
           'a refused write said something else: ' + JSON.stringify(toasts));
    assert(!/overwrite|keep mine|newer/i.test(JSON.stringify(toasts)),
           'a conflict was turned into a question about a clock');
  });
});

test('the group confirm reveals its rows on the first press and writes on the second, one toast naming the number', () => {
  const { win, db, toasts } = load();
  win.S = S('crewmanager', { cache: bulkFixture() });
  win.Reviews.tab('names');
  const el = fakeEl({ 'data-act': 'rvGroup', 'data-reg': REG });
  return clickEl(win, el).then(() => {
    assert.equal(db.writes.length, 0, 'the first press wrote before the rows were on screen');
    assert.equal(el.attrs['aria-disabled'], 'true', 'the button is pressable before its rows are the list');
    assert.equal(win.Reviews.busFilter(), REG, 'the queue was not narrowed to the bus');
    el.attrs['aria-disabled'] = null;
    return clickEl(win, el);
  }).then(() => {
    assert.equal(db.writes.length, 3, 'wrote ' + db.writes.length + ' of 3');
    assert.deepEqual(db.writes.map((w) => w.store), ['rbalias', 'rbalias', 'rbalias']);
    assert.deepEqual(toasts.map((t) => t.text), ['3 names confirmed'], 'one toast naming the number, after the writes');
    win.Reviews.tab('reviews');
    win.Reviews.busFilter(null);
  });
});

function fakeEl(attrs) {
  const el = {
    attrs: Object.assign({}, attrs),
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    textContent: '',
    closest(sel) {
      const m = /^\[([a-z-]+)\]$/.exec(sel);
      if (m && this.getAttribute(m[1]) !== null) return this;
      return null;
    }
  };
  return el;
}

function clickEl(win, el) {
  const r = findClick(win)({ target: {
    closest(sel) {
      if (sel === 'input, select, textarea, label, .num') return null;
      return el.closest(sel);
    }
  }, preventDefault() {} });
  return Promise.resolve(r).then(() => new Promise((res) => setTimeout(res, 0)));
}

/* A review whose bus was never traced -- most of them, until the duty log catches up -- used to draw
 * its title with the separator written in by hand on both sides of an empty bus: "1 star \u00b7  \u00b7 7 Nov".
 * A separator standing either side of nothing reads as a value that failed to load, on a row that
 * already carries very little. Reported from the office together with the row overlap. */
const DANGLING = /\u00b7\s*\u00b7|^\s*\u00b7|\u00b7\s*$/;
function danglingLines(html) {
  return String(html).replace(/<[^>]*>/g, '\n').split('\n')
    .map((l) => l.trim()).filter((l) => l && DANGLING.test(l));
}

/* The fixture's four reviews all board on the one night the duty log covers, so every one of them is
 * traced to a bus and the dangling separator never appears. THIS CASE SUPPLIES THE UNTRACED ONE -- a
 * review boarding on a night with no assignment, which is most of them in the office until the duty
 * log catches up. Without it the check below is green against the broken join too, and a check that
 * cannot fail is decoration. */
function untracedCache() {
  const c = fixture();
  c.rbreviews = c.rbreviews.concat([
    review(9, { stars: 3, boardAt: '2026-10-21 21:30:00' })   // no rbassign for that date
  ]);
  return c;
}

/* Round 6, item 11 (the audit's D11): THE LIST TODAY'S "Reviews to sort out (n)" OPENS. Reviews.nameQueue is the
 * Names tab's own rows, Today counts with it and opens this screen on the Names tab (`params.tab`, taken once); a
 * login that may not answer a name (the office) has no queue, and is offered no count. */
test('R11 the names queue is the Names tab\'s rows, a count opens the Names tab, and the office has none', () => {
  const { Reviews } = load();
  Reviews.tab('reviews');
  const m = S('crewmanager', { extra: { params: { tab: 'names' } } });
  const v = Reviews.model(m);
  assert.strictEqual(v.tab, 'names', 'opened from the count on a tab other than Names');
  const q = Reviews.nameQueue(S('crewmanager'));
  assert(q && q.length > 0, 'the fixture has no name to sort out, so this proves nothing');
  assert.strictEqual(q.length, v.queueTotal, 'the queue Today counts is not the Names tab\'s: ' + q.length + ' and ' + v.queueTotal);
  assert.strictEqual(Reviews.nameQueue(S('office')), null, 'the office was given a queue it may not answer');
  Reviews.tab('reviews');
});

test('R11 MUTANT must fail: the tab a count names is not taken', () => {
  const from = '      pick(String(m.params.tab));';
  assert(JS.indexOf(from) >= 0, 'the mutation target is not in reviews.js');
  const { Reviews } = load({ reviews: JS.replace(from, '') });
  Reviews.tab('reviews');
  const v = Reviews.model(S('crewmanager', { extra: { params: { tab: 'names' } } }));
  assert.notStrictEqual(v.tab, 'names', 'the mutant took the tab: this check cannot fail');
  Reviews.tab('reviews');
});

/* ROUND 6 RETURNED, point 1: Reviews opened from a count ("Reviews to sort out" opens Names) takes its tab once per
 * arrival; a tab the person pressed stays through a redraw, whose params are a new copy. */
function r6rReviews(src) {
  const { Reviews } = load(src ? { reviews: src } : {});
  Reviews.tab('reviews');
  let v = Reviews.model(S('crewmanager', { extra: { params: { tab: 'names' } } }));
  assert.strictEqual(v.tab, 'names', 'arriving from the count did not open Names');
  Reviews.tab('complaints');                                  // the person presses another tab
  v = Reviews.model(S('crewmanager', { extra: { params: { tab: 'names' } } }));     // a redraw: a new copy
  assert.strictEqual(v.tab, 'complaints', 'a redraw put the count\'s tab back over the one the person pressed');
  Reviews.unmount();
  v = Reviews.model(S('crewmanager', { extra: { params: { tab: 'names' } } }));
  assert.strictEqual(v.tab, 'names', 'coming from the count again did not apply it again');
  Reviews.tab('reviews');
}
test('R6R Reviews opened from a count: its tab once; a tab the person pressed stays through a redraw', () => r6rReviews());
test('R6R MUTANT must fail: Reviews compares the params object again', () => {
  const from = "    if (m && m.params && TABS.indexOf(String(m.params.tab)) >= 0 && arrivalOf(m.params) !== tabArrived) {\n      tabArrived = arrivalOf(m.params);";
  assert(JS.indexOf(from) >= 0, 'the mutation target is not in reviews.js');
  let red = false;
  try { r6rReviews(JS.replace(from, "    if (m && m.params && m.params !== tabArrived && TABS.indexOf(String(m.params.tab)) >= 0) {\n      tabArrived = m.params;")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the params object compared');
});

test('the dangling-separator detector catches one and passes a title that is fine', () => {
  assert.deepEqual(danglingLines('<p>1 star \u00b7  \u00b7 7 Nov</p>'), ['1 star \u00b7  \u00b7 7 Nov']);
  assert.deepEqual(danglingLines('<p>1 star \u00b7 RJ09PA6126 \u00b7 7 Nov</p>'), []);
  assert.deepEqual(danglingLines('<p>\u00b7 7 Nov</p>'), ['\u00b7 7 Nov']);
});

test('a review with no traced bus draws no separator standing either side of nothing', () => {
  for (const density of ['yard', 'desk']) {
    const { Reviews } = load();
    const html = Reviews.render(S('office', { density: density, cache: untracedCache() }));
    assert(/\u00b7/.test(String(html)), density + ': no separator was drawn at all, so nothing was tested');
    const bad = danglingLines(html);
    assert.deepEqual(bad, [], density + ': a dangling separator is drawn: ' + JSON.stringify(bad));
  }
});

/* ===================================================================================================
 * ROUND 6B: who each review is about is the server's answer (items 1, 5, 6 and 7)
 * =================================================================================================== */

/* The round-6b checks take the loader as their argument, so a break below can run the same check on a broken copy of
 * reviews.js (and only that check: the copy is handed in, never set for everybody). */
const R6B = [];
function r6b(name, fn) {
  R6B.push({ name: name, fn: fn });
  test(name, () => fn(load));
}

/* A whole row, from its opening tag to the </div> that closes IT (round 7, changed on purpose): the row is the one
 * markup now, div.txt holding div.t and div.sub, so its first </div> closes the title, not the row, and the slices
 * these checks took ended there. wholeRow(html, at) reads from the tag at `at`; rowWith(html, attr) finds the row
 * carrying `attr` and returns [row] like the regex exec it replaces, or null. */
function wholeRow(html, at) {
  const re = /<(\/?)div\b[^>]*>/g;
  re.lastIndex = at;
  let depth = 0, m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(at, m.index + m[0].length);
  }
  return html.slice(at);
}
function rowWith(html, attr) {
  const i = html.indexOf(attr);
  if (i < 0) return null;
  return [wholeRow(html, html.lastIndexOf('<div', i))];
}

// Each review row's id and title, in the order drawn.
function rowTitles(html) {
  const out = {}, order = [];
  const re = /data-review="([^"]+)">[\s\S]*?<div class="t">([^<]*)<\/div>/g;   // round 7: div.t (changed on purpose)
  let m;
  while ((m = re.exec(String(html)))) { out[m[1]] = m[2]; order.push(m[1]); }
  out._order = order;
  return out;
}
const unesc = (s) => String(s).replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

r6b('R6B a row names the bus, the crew and the first words, and says what the server found when it found nobody', async (load) => {
  const { Reviews } = load();
  const t = rowTitles(Reviews.render(S('crewmanager', { crewRv: answerFor() })));
  assert(t['rv-1'].indexOf(REG) >= 0 && /Brijesh, Anil Jhansi/.test(t['rv-1']) && /Driver drove rashly/.test(t['rv-1']),
         'rv-1 does not name the bus, both crew and the first words: ' + t['rv-1']);
  // Changed on purpose in round 7: the stars are the row's figure on its right, no longer also the head of its line, so
  // that the crew's names fit a one-line desk row. The day leads.
  assert(/^2 Nov · /.test(t['rv-1']), 'the day does not lead the row: ' + t['rv-1']);
  assert(!/\d (star|stars) · /.test(t['rv-1']), 'the stars are written into the line again: ' + t['rv-1']);
  assert(/Nobody traced yet/.test(t['rv-3']) && t['rv-3'].indexOf(REG) < 0, 'rv-3 (traced to nobody) reads ' + t['rv-3']);
  assert(/The sources disagree/.test(t['rv-4']) && !/Brijesh/.test(t['rv-4']), 'rv-4 (a disagreement) reads ' + t['rv-4']);
  assert(!/Nobody traced yet/.test(t['rv-1']), 'a traced row says nobody was traced');
});

r6b('R6B with no answer from the server a row claims no finding, there is no device-side trace, and one line says why', async (load) => {
  const { Reviews } = load();
  // A confirmed redBus name on the device: the old device-side reading would have named Brijesh from it.
  const cache = fixture({ alias: [{ id: 'al-RJ09PA6126-brijesh_k', name: 'BRIJESH K', regNo: REG, role: 'driver', status: 'crew',
                                   crewId: 'd-brij', decidedBy: 'u-x', decidedAt: T }] });
  const said = { loading: /on its way from the server/, offline: /needs a connection/, failed: /could not be fetched from the server/ };
  for (const st of ['loading', 'offline', 'failed']) {
    const html = Reviews.render(S('crewmanager', { cache: cache, crewRv: { state: st, body: null, at: 0 } }));
    const t = rowTitles(html);
    for (const id of t._order) {
      assert(!/Brijesh|Nobody traced|sources disagree/.test(t[id]), st + ': a row claims a finding with no answer: ' + t[id]);
    }
    assert(said[st].test(html), st + ': nothing says what the list waits for');
    assert.equal(/data-act="rvTraceRetry"/.test(html), st === 'failed', st + ': the Retry is ' + (st === 'failed' ? 'missing' : 'there'));
    assert.deepEqual(Reviews.model(S('crewmanager', { cache: cache, crewRv: { state: st, body: null } })).filters, ['all', 'low'],
                     st + ': the trace\'s filters are offered with no trace');
  }
});

r6b('R6B the Retry under "could not be fetched" asks the server again', async (load) => {
  const { win } = load();
  let asked = 0;
  win.Sync.crewReviews = function () { asked++; return Promise.resolve({ failed: 500 }); };
  win.S = S('crewmanager');
  const el = fakeEl({ 'data-act': 'rvTraceRetry' });
  await clickEl(win, el);
  assert(asked >= 1, 'the Retry did not ask the server');
});

r6b('R6B the office\'s rows and its opened review carry the day of the journey, as the owner\'s do, and nothing says otherwise', async (load) => {
  /* CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md). This held round 6b's office with no dates:
   * no day and no dash on a row, and one sentence saying so. The office's device holds the journey's date as the live
   * server sends it, and the answer gives it the day as it gives the other three. */
  const { Reviews, win, sheets } = load();
  const html = Reviews.render(S('office', { crewRv: answerFor() }));
  const office = rowTitles(html), owner = rowTitles(Reviews.render(S('owner', { crewRv: answerFor() })));
  assert.equal(office._order.length, 4);
  assert(/^2 Nov \u00b7 /.test(office['rv-1']), 'the office\'s row lost its day: ' + office['rv-1']);   // round 7: the day leads (on purpose)
  for (const id of owner._order) assert.equal(office[id], owner[id], id + ': the office\'s row is not the owner\'s');
  assert(!/Dates are not shown/.test(html), 'the office is told it is not shown dates');
  win.S = S('office', { crewRv: answerFor() });
  sheets.length = 0;
  callReviewOpen(win, 'rv-1');
  assert(sheets.length === 1 && /2 Nov/.test(sheets[0].title), 'the office\'s opened review lost its day: ' + (sheets[0] && sheets[0].title));
});

r6b('R6B Conflict and Untraced are the server\'s findings, and a review the answer does not hold is neither', async (load) => {
  const { Reviews } = load();
  const cache = fixture({ reviews: 5 });           // rv-5: on the device, not yet in the server's answer
  Reviews.filter('untraced');
  assert.deepEqual(Reviews.model(S('crewmanager', { cache: cache, crewRv: answerFor() })).rows.map((r) => r.id), ['rv-3']);
  Reviews.filter('conflict');
  assert.deepEqual(Reviews.model(S('crewmanager', { cache: cache, crewRv: answerFor() })).rows.map((r) => r.id), ['rv-4']);
  Reviews.filter('all');
});

r6b('R6B Reviews of one person (from their page): the answer\'s reviews of them, its count, no filter row, and the way out', async (load) => {
  const { Reviews, win, gone } = load();
  const v = Reviews.model(S('crewmanager', { crewRv: answerFor(), params: { crew: 'd-brij' } }));
  assert.deepEqual(v.rows.map((r) => r.id).sort(), ['rv-1', 'rv-2'], 'the person\'s list is not their reviews');
  assert.equal(v.personN, 2);
  assert.deepEqual(v.filters, [], 'a person\'s list grew a filter row');
  const html = Reviews.render(S('crewmanager', { crewRv: answerFor(), params: { crew: 'd-brij' } }));
  assert(/2 reviews of Brijesh in the last 90 days/.test(html), 'the count line is wrong');
  assert(/data-act="rvPersonAll"/.test(html), 'no way back to every review');
  // Their reviews are the server's: with no answer yet it waits, and never says "No reviews".
  const wait = Reviews.render(S('crewmanager', { crewRv: { state: 'loading', body: null }, params: { crew: 'd-brij' } }));
  assert(/skeleton/.test(wait) && !/No reviews/.test(wait), 'a person\'s list with no answer reads as empty');
  // The Complaints tab is not the person's list: it does not wait for the answer.
  Reviews.tab('complaints');
  const cps = Reviews.render(S('crewmanager', { crewRv: { state: 'loading', body: null }, params: { crew: 'd-brij' } }));
  assert(/Bus left early/.test(cps) || /data-case="cs-77"/.test(cps), 'the Complaints tab waits for the person\'s reviews');
  Reviews.tab('reviews');
  // A person the answer holds nothing about in 90 days.
  const none = Reviews.render(S('crewmanager', { crewRv: answerFor(), params: { crew: 'd-kesar' } }));
  assert(/No reviews of Kesar Singh in the last 90 days/.test(none), 'a person with no reviews is not said so');
  win.S = S('crewmanager');
  await clickEl(win, fakeEl({ 'data-act': 'rvPersonAll' }));
  assert(gone.some((g) => g.id === 'reviews' && g.params === null), 'Show every review did not open every review');
});

r6b('R6B the search finds by bus, by a crew member\'s name and by a word, over the server\'s answer', async (load) => {
  const { Reviews } = load();
  const ids = (q) => { Reviews.search(q); const r = Reviews.model(S('crewmanager', { crewRv: answerFor() })).rows.map((x) => x.id).sort(); Reviews.search(''); return r; };
  assert.deepEqual(ids('6126'), ['rv-1', 'rv-2'], 'by bus');
  assert.deepEqual(ids('anil'), ['rv-1'], 'by name');
  assert.deepEqual(ids('rashly'), ['rv-1', 'rv-2', 'rv-3', 'rv-4'], 'by a word');
});

r6b('R6B an opened review names the bus by its number and the crew with how each was found; never an internal id', async (load) => {
  const { win, sheets } = load();
  win.S = S('crewmanager', { crewRv: answerFor() });
  callReviewOpen(win, 'rv-1');
  const b = unesc(sheets[0].body);
  assert(/Bus RJ09PA6126 · Jaipur → Indore/.test(b), 'the opened review does not name the bus by number: ' + b.slice(0, 200));
  assert(!/service|s-4471|r-1\b/.test(b), 'the opened review shows an internal id');
  assert(/Crew: Brijesh \(driver, redBus name\) · Anil Jhansi \(conductor, Duty board\)/.test(b), 'the crew line reads ' + (/Crew: [^<]*/.exec(b) || [''])[0]);
  sheets.length = 0;
  callReviewOpen(win, 'rv-3');
  const u = unesc(sheets[0].body);
  assert(/No bus traced · Jaipur → Indore/.test(u) && /Crew: Nobody traced yet/.test(u), 'the untraced review reads ' + u.slice(0, 200));
  assert(!/data-act="rvNote"/.test(u), 'a note is offered on a review that traces to nobody');
});

// A note sheet, as a fake form the save reads: who (radios, the one checked), the text, and the review.
function noteForm(o) {
  const why = fakeEl({ 'data-note-why': '', hidden: '' });
  const nodes = (o.who || []).map((id) => ({ type: 'radio', value: id, checked: o.checked === id, getAttribute: (k) => (k === 'data-field' ? 'who' : null) }))
    .concat([{ type: 'textarea', value: o.text, getAttribute: (k) => (k === 'data-field' ? 'text' : null) }]);
  return {
    getAttribute: (k) => (k === 'data-crew' ? (o.crew || '') : (k === 'data-review' ? (o.review || '') : (k === 'data-sheet' ? 'rvnote' : null))),
    querySelectorAll: () => nodes,
    querySelector: (sel) => (sel === '[data-note-why]' ? why : null),
    why: why
  };
}

r6b('R6B "Write what was said" asks which of two people, saves the note about the review, and draws the review again', async (load) => {
  const { win, sheets, db, toasts, Reviews } = load();
  win.S = S('office', { crewRv: answerFor() });
  callReviewOpen(win, 'rv-1');
  sheets.length = 0;
  await clickEl(win, fakeEl({ 'data-act': 'rvNote' }));
  const sheet = sheets[0].body;
  const radios = sheet.match(/<input type="radio" name="rv-who"[^>]*>/g) || [];
  assert.equal(radios.length, 2, 'two people traced and the sheet does not ask which');
  assert(radios.every((r) => !/checked/.test(r)), 'a person is chosen for the writer: ' + radios.join(' '));
  assert(/data-review="rv-1"/.test(sheet), 'the sheet does not carry the review it is about');
  // Nobody chosen: no write, and the sheet says what is missing.
  let form = noteForm({ who: ['d-brij', 'd-anil'], text: 'Talked about the late start', review: 'rv-1' });
  win.document.querySelector = (sel) => (sel === '[data-sheet="rvnote"]' ? form : null);
  await clickEl(win, fakeEl({ 'data-act': 'rvNoteSave' }));
  assert.equal(db.writes.length, 0, 'a note was written about nobody');
  assert.equal(form.why.getAttribute('hidden'), null, 'nothing says who to choose');
  // The driver chosen: one note, the old app's shape, about the review.
  form = noteForm({ who: ['d-brij', 'd-anil'], checked: 'd-brij', text: 'Talked about the late start', review: 'rv-1' });
  sheets.length = 0;
  await clickEl(win, fakeEl({ 'data-act': 'rvNoteSave' }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(db.writes.length, 1, 'the note was not written');
  const w = db.writes[0];
  assert.equal(w.store, 'crewnotes');
  assert.deepEqual([w.rec.crewId, w.rec.reviewId, w.rec.kind, w.rec.text, w.rec.reviewsAt], ['d-brij', 'rv-1', 'talked', 'Talked about the late start', 2]);
  assert(typeof w.rec.at === 'number' && w.rec.createdAt === w.rec.at && w.rec.by === 'u-office', 'the note lacks its stamps: ' + JSON.stringify(w.rec));
  assert(sheets.length >= 1 && /rv-sheet/.test(sheets[sheets.length - 1].body), 'the review was not drawn again after the save');
  assert(toasts.some((x) => /Note saved/.test(x.text)), 'the save is not said');
  void Reviews;
});

r6b('R6B the notes written about a review are listed under it, in full', async (load) => {
  const { win, sheets } = load();
  const cache = fixture();
  cache.crewnotes = [{ id: 'cn-1', crewId: 'd-brij', reviewId: 'rv-1', text: 'He agreed to leave on time from now on', at: T - 3600000, by: 'u-sup' },
                     { id: 'cn-2', crewId: 'd-brij', reviewId: 'rv-2', text: 'Not about this one', at: T - 7200000, by: 'u-sup' }];
  win.S = S('office', { cache: cache, crewRv: answerFor() });
  callReviewOpen(win, 'rv-1');
  const b = unesc(sheets[0].body);
  assert(/Written about this review/.test(b) && /He agreed to leave on time from now on/.test(b), 'the note is not under its review');
  assert(!/Not about this one/.test(b), 'another review\'s note is listed under this one');
});

// The server's answer after a lookup: rv-3 traced to Kesar through ITS.
function answerAfterLookup() {
  const a = answerFor();
  a.body.reviews[2] = Object.assign({}, a.body.reviews[2], { confidence: 'medium', crew: [{ crewId: 'd-kesar', role: 'driver', vias: ['its'] }] });
  return a.body;
}

r6b('R6B "Look up in ITS": the owner and the supervisor, on a review the server traced to nobody, with its booking', async (load) => {
  const { Reviews } = load();
  const cache = fixture();
  cache.rbreviews[2].pnr = '252074004';
  for (const role of ['owner', 'supervisor', 'crewmanager', 'office']) {
    const { win, sheets } = load({ crewReviews: () => Promise.resolve({ ok: true, body: answerFor().body }) });
    win.S = S(role, { cache: cache });
    await win.CrewRv.get(true);
    callReviewOpen(win, 'rv-3');
    const offered = /data-act="rvLookup"/.test(sheets[0].body);
    assert.equal(offered, role === 'owner' || role === 'supervisor', role + (offered ? ' is offered' : ' is not offered') + ' the lookup');
    sheets.length = 0;
    callReviewOpen(win, 'rv-1');
    assert(!/data-act="rvLookup"/.test(sheets[0].body), role + ' is offered the lookup on a traced review');
  }
  void Reviews;
});

r6b('R6B "Look up in ITS" asks ITS through the server, reads the answer again, and names who ITS found, or says it had nothing', async (load) => {
  for (const [found, words] of [[true, /ITS found: Kesar Singh \(driver, ITS driver\)/], [false, /ITS had nothing for this booking\./]]) {
    let answer = answerFor().body;
    const asked = [];
    const { win, sheets } = load({
      crewReviews: () => Promise.resolve({ ok: true, body: answer }),
      itsLookup: (pnrs) => { asked.push(pnrs); if (found) answer = answerAfterLookup(); return Promise.resolve({ ok: true, asked: 1, lookedUp: 1, found: found ? 1 : 0, driverMatched: found ? 1 : 0 }); }
    });
    const cache = fixture();
    cache.rbreviews[2].pnr = '252074004';
    win.S = S('owner', { cache: cache });
    await win.CrewRv.get(true);
    callReviewOpen(win, 'rv-3');
    sheets.length = 0;
    await clickEl(win, fakeEl({ 'data-act': 'rvLookup', 'data-review': 'rv-3' }));
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(asked, [['252074004']], 'ITS was asked ' + JSON.stringify(asked));
    assert(sheets.some((x) => /Asking ITS\.\.\./.test(x.body)), 'nothing said ITS was being asked');
    const last = unesc(sheets[sheets.length - 1].body);
    assert(words.test(last), (found ? 'found' : 'nothing') + ': the review reads ' + last.slice(0, 300));
    assert(!/252074004/.test(sheets.map((x) => x.body).join('')), 'the booking reference was drawn');
  }
});

r6b('R6B "Look up in ITS" that could not ask says so and offers it again', async (load) => {
  const { win, sheets } = load({
    crewReviews: () => Promise.resolve({ ok: true, body: answerFor().body }),
    itsLookup: () => Promise.resolve({ error: 'No connection to the server' })
  });
  const cache = fixture();
  cache.rbreviews[2].pnr = '252074004';
  win.S = S('owner', { cache: cache });
  await win.CrewRv.get(true);
  callReviewOpen(win, 'rv-3');
  await clickEl(win, fakeEl({ 'data-act': 'rvLookup', 'data-review': 'rv-3' }));
  await new Promise((r) => setTimeout(r, 20));
  const last = unesc(sheets[sheets.length - 1].body);
  assert(/ITS could not be asked\. Try again\./.test(last) && /data-act="rvLookup"/.test(last), 'a failed ask reads ' + last.slice(0, 300));
});

r6b('R6B "Ask Claude to read this" is the owner\'s and the supervisor\'s, as the server and the old app have it', async (load) => {
  for (const role of ['owner', 'supervisor', 'crewmanager', 'office']) {
    const { win, sheets } = load();
    win.S = S(role);
    callReviewOpen(win, 'rv-2');
    assert.equal(/data-act="rvAskRead"/.test(sheets[0].body), role === 'owner' || role === 'supervisor',
                 role + ': the reading ask is ' + (/data-act="rvAskRead"/.test(sheets[0].body) ? 'offered' : 'absent'));
  }
});

r6b('R6B the list keeps its place: a window move draws the rows inside the scroll box, and a redraw puts the box back', async (load) => {
  const { win, Reviews, scrolls } = load();
  const cache = manyReviews(600);
  const into = [];
  const box = { scrollTop: 0, getAttribute: (k) => (k === 'data-rv-scroll' ? '' : null) };
  win.getComputedStyle = () => ({ getPropertyValue: (k) => (k === '--row-h' ? '32px' : '') });
  win.Shell.model = () => S('crewmanager', { cache: cache });
  win.Shell.into = (sel, html) => { into.push(sel); return true; };
  win.document.querySelector = (sel) => (sel === '[data-rv-scroll]' ? box : null);
  win.S = S('crewmanager', { cache: cache });
  Reviews.render(S('crewmanager', { cache: cache }));
  box.scrollTop = 6400;                                    // 200 rows down
  scrolls[scrolls.length - 1]({ target: box });
  assert.equal(Reviews.windowFirst(), 180, 'the window did not follow the scroll');
  assert.deepEqual(into, ['[data-rv-scroll]'], 'the window move redrew more than the rows inside the box: ' + JSON.stringify(into));
  // A redraw (a sync tick, a tab) builds the box afresh at the top; the screen puts it back.
  box.scrollTop = 0;
  Reviews.render(S('crewmanager', { cache: cache }));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(box.scrollTop, 6400, 'the list went back to its top after a redraw');
  // A new search starts at the top.
  Reviews.search('x');
  box.scrollTop = 0;
  Reviews.render(S('crewmanager', { cache: cache }));
  await Promise.resolve();
  assert.equal(box.scrollTop, 0, 'a new search kept the old scroll position');
  Reviews.search('');
});

// CHANGED ON PURPOSE, round 6b returned (point 1): the name said the setting that is gone; the day is the answer's.
r6b('R6B a day alone ("2026-11-02") is a date: the day the server\'s answer carries', async (load) => {
  const { Reviews } = load();
  assert.equal(Reviews.parseLocal('2026-11-02'), new Date(2026, 10, 2).getTime());
  assert.equal(Reviews.parseLocal('2026-11-02 21:30:00'), new Date(2026, 10, 2, 21, 30, 0).getTime());
  assert.equal(Reviews.parseLocal('2026-11-0'), null);
  assert.equal(Reviews.parseLocal('Jaipur Sindhi Camp'), null);
  const cache = fixture();
  cache.rbreviews.forEach((r) => { r.boardAt = '2026-11-02'; });
  const html = Reviews.render(S('office', { cache: cache, crewRv: answerFor() }));
  assert(/2 Nov/.test(html), 'a day-only journey date is not drawn');
});

r6b('R6B the first words: cut at a word with an ellipsis, a short text whole', async (load) => {
  const { Reviews } = load();
  assert.equal(Reviews.firstWords('Driver drove rashly'), 'Driver drove rashly');
  const long = 'The driver was talking on the phone the whole night and drove far too fast on the highway';
  const cut = Reviews.firstWords(long);
  assert(cut.length <= 61 && /…$/.test(cut) && long.indexOf(cut.slice(0, -1)) === 0 && !/ …$/.test(cut), 'cut to ' + JSON.stringify(cut));
});

/* ---------- each round-6b rule, broken once: its check above must go red ---------- */
const R6B_MUTANTS = [
  ['a row ignores who the server found', "      who += (who ? ', ' : '') + (nameOf(crewBank, crew[i].crewId) || say('rvSomeone'));", '',
   'R6B a row names the bus'],
  ['Untraced counts a review the answer does not hold', "    if (which === 'untraced') return r.known && !r.traced && !r.conflict;", "    if (which === 'untraced') return !r.traced && !r.conflict;",
   'R6B Conflict and Untraced'],
  ['the trace filters offered with no answer', "    var offered = traceHeld ? FILTERS : undated(FILTERS);", '    var offered = FILTERS;',
   'R6B with no answer'],
  ['a person\'s list is every review', '      if (them) {', '      if (false) {', 'R6B Reviews of one person'],
  // CHANGED ON PURPOSE, round 6b returned (point 1; the audit's ORDER-CORRECTION.md): the break of the office's dateless rows went
  // with them; these take the day off the office's rows and its opened review. Round 7: the day leads the line now, so
  // the row's anchor is the line's first part (changed on purpose).
  ['the office\'s rows lose the day', "      t = esc([r.date || '—',", "      t = esc([v.role === 'office' ? null : (r.date || '—'),", 'R6B the office\'s rows'],
  ['the office\'s opened review loses the day', "        + (at === null ? '' : ' · ' + dateWords(at)),", "        + (at === null || role === 'office' ? '' : ' · ' + dateWords(at)),", 'R6B the office\'s rows'],
  ['the opened review names the service again', "    var body2 = '<p class=\"drow\">' + esc(rv.reg ? say('rvHead', { reg: rv.reg, route: rv.route || '' })",
   "    var body2 = '<p class=\"drow\">service s-4471 ' + esc(rv.reg ? say('rvHead', { reg: rv.reg, route: rv.route || '' })", 'R6B an opened review'],
  ['the note sheet chooses the first person', "        pickOne += '<label class=\"rv-who-o\"><input type=\"radio\" name=\"rv-who\" data-field=\"who\" value=\"'",
   "        pickOne += '<label class=\"rv-who-o\"><input type=\"radio\" name=\"rv-who\" data-field=\"who\" checked value=\"'", 'R6B "Write what was said"'],
  ['the note forgets its review', '        reviewId: reviewId, createdAt: now, updatedAt: now', '        createdAt: now, updatedAt: now', 'R6B "Write what was said"'],
  ['the lookup offered to everybody', "  function mayLookup(role) { return can(role, 'dashboard'); }", '  function mayLookup(role) { return true; }', 'R6B "Look up in ITS": the owner'],
  ['the lookup never reads the answer again', "    if (C && typeof C.get === 'function') { try { body = await C.get(true); } catch (e) { body = null; } }", '', 'R6B "Look up in ITS" asks ITS'],
  ['Claude\'s reading offered to everybody', "        ai: !!ai, ask: mayLookup(role) ? ask({ offline: !!(m && m.offline) }, 'rvAskRead') : '',",
   "        ai: !!ai, ask: ask({ offline: !!(m && m.offline) }, 'rvAskRead'),", 'R6B "Ask Claude'],
  ['a redraw leaves the list at its top', '    if (scrollAt > 0) later(restoreScroll);', '', 'R6B the list keeps its place'],
  ['a window move redraws the whole screen', '    if (!repaintList()) redraw();', '    redraw();', 'R6B the list keeps its place'],
  ['a day alone is no date', "(?:[ T](\\d{2}):(\\d{2})(?::(\\d{2}))?)?(?![\\d:])", "[ T](\\d{2}):(\\d{2})(?::(\\d{2}))?", 'R6B a day alone'],
];
for (const [what, from, to, which] of R6B_MUTANTS) {
  test('R6B MUTANT must fail: ' + what, async () => {
    assert.equal(JS.split(from).length - 1, 1, 'the mutation target is not in reviews.js exactly once: ' + from);
    const src = JS.replace(from, to);
    const broken = (o) => load(Object.assign({}, o || {}, { reviews: src }));
    const checks = R6B.filter((c) => c.name.indexOf(which) === 0);
    assert(checks.length >= 1, 'no check named "' + which + '..."');
    let red = 0;
    for (const c of checks) {
      try { await c.fn(broken); } catch (e) { red++; }
    }
    assert(red > 0, 'the mutant passed "' + which + '": the check cannot fail');
  });
}

/* ===================================================================================================
 * run
 * =================================================================================================== */
Promise.all(waiting).then(() => {
  console.log(fails ? '\n' + fails + ' failed' : '\nall passed');
  process.exit(fails ? 1 : 0);
});
