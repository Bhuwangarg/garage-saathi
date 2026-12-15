/* Tests for v2/screens/policies.js: the Policies register (five counts, one list in need order, search by registration,
 * the 200-row cap) and "Fill in policies" (the walk: Bus N of M, the bus card, the carry, Skip, Not on the road, Stop,
 * the end). Frontend slice IN3. Run: node test_v2_policies.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-tracker-frontend-slices.md (the IN3 row), docs/v2/plan/insurance-tracker-ui.md (2, 3).
 *
 * THE CLOCK IS ASIA/KOLKATA, as test_v2_policy.js's: a paper's expiry is a local midnight, and a day read through UTC
 * would be the day before.
 *
 * The real files are loaded in a vm context in index.html's order, policy.js and this screen last. The database is an
 * in-memory recorder; the frame (Shell) is a stub that draws the screen's string, as Shell.mount does, and keeps it.
 * There is no DOM: the walk's presses are driven through Policies._walk, which is what the page's buttons call.
 * EVERY CHECK HAS A MUTANT BESIDE IT: the screen loaded again with the line that check covers broken, and the check
 * must fail on that copy (CLAUDE.md: a check that cannot fail is decoration).
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const SCREEN = read(V2('screens', 'policies.js'));
// The policy's rules and writes (insure.js) and its sheets, as one text in index.html's order: a mutant breaks either.
const POLICY = read(V2('insure.js')) + '\n' + read(V2('ui', 'policy.js'));

let fails = 0;
const QUEUE = [];
const check = (name, fn) => QUEUE.push([name, fn]);
// Every anchor must be in the source exactly once, so a mutant whose code moved is a failure, not a quiet pass.
function mutate(src, pairs) {
  let out = src;
  for (const [find, repl] of pairs) {
    const n = out.split(find).length - 1;
    if (n !== 1) throw new Error('ANCHOR MOVED: the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    out = out.replace(find, () => repl);
  }
  return out;
}
function mutant(name, pairs, fn) {
  if (typeof pairs[0] === 'string') pairs = [pairs];
  QUEUE.push([name + ' -- MUTANT must fail', async () => {
    const broken = mutate(SCREEN, pairs);
    let failed = false;
    try { await fn(broken); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the screen broken: ' + pairs.map((p) => p[0] + '  ->  ' + p[1]).join(' ; '));
  }]);
}
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

/* ---------- the clock ---------- */
const pad = (n, w) => { let s = String(n); while (s.length < (w || 2)) s = '0' + s; return s; };
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const NOW = new Date(2026, 11, 14, 10, 0, 0).getTime();        // 14 Dec 2026, 10:00 in Asia/Kolkata
const plus = (n) => ymd(new Date(2026, 11, 14 + n).getTime());  // a local day n days from today
const localMs = (day) => new Date(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)).getTime();

/* ---------- fixtures: made up, no real policy, person or insurer ---------- */
const IMG_URL = '/uploads/' + '0123456789abcdef'.repeat(2) + '.jpg';
const USERS = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
const GARAGE = { key: 'garage', insurers: [{ id: 'ins1', name: 'United India', email: '', cc: [], hours: null }], policyInsurer: {} };
const paper = (n, number) => ({ type: 'Insurance', number: number == null ? '' : number, expiry: localMs(plus(n)), photo: '' });
const bus = (id, reg, docs, o) => Object.assign({ id: id, regNo: reg, docs: docs || [] }, o || {});

// The live shape (UI 2.1, 2026-12-14): 30 lapsed papers with no number, 243 buses with none at all.
function liveShape() {
  const buses = [];
  for (let i = 0; i < 30; i++) buses.push(bus('l' + i, 'MP09 LP ' + pad(i, 4), [paper(-100 - i, '')]));
  for (let i = 0; i < 243; i++) buses.push(bus('n' + i, 'MP09 NP ' + pad(i, 4)));
  return { buses: buses, policies: [], meta: [GARAGE], users: USERS, drivers: [] };
}
// One of each, registrations chosen so that registration order and need order disagree.
function mixed() {
  return {
    buses: [bus('s1', 'MP09 AA 0000', [paper(10, 'S-1')]), bus('e1', 'MP09 AA 0001', [paper(-5, 'E-1')]), bus('n1', 'MP09 BB 0001'),
            bus('i1', 'MP09 AB 0001', [paper(100, 'I-1')]), bus('o1', 'MP09 AC 0001'), bus('e2', 'MP09 ZZ 0009', [paper(-50, 'E-2')])],
    policies: [{ id: 'off-o1', kind: 'off', busId: 'o1', on: true, reason: 'sold', otherWhy: null }],
    meta: [GARAGE], users: USERS, drivers: []
  };
}
const NEED_ORDER = ['e2', 'e1', 'n1', 's1', 'i1', 'o1'];
// The walk's: one expired, two with none, one insured (left out); the crew of the first, and two Drive folders.
function walkSeed() {
  return {
    buses: [bus('wA', 'MP09 AA 0001', [paper(-20, 'OLD-1')], { company: 'Tata', model: 'Starbus', docsFolderId: 'FOLDER123' }),
            bus('wB', 'MP09 AA 0002', [], { docsFolderId: 'https://drive.google.com/drive/folders/XYZ' }),
            bus('wC', 'MP09 AA 0003'), bus('iX', 'MP09 AA 0004', [paper(200, 'IX-1')])],
    policies: [], meta: [GARAGE], users: USERS,
    drivers: [{ id: 'd1', name: 'Ramesh', busId: 'wA', driverSlot: 1 }, { id: 'c1', name: 'Mohan', busId: 'wA', crewRole: 'conductor' }]
  };
}
const fullVals = (o) => Object.assign({ insurer: 'ins1', newInsurer: '', number: 'POL-111', start: plus(-1), expiry: plus(363),
                                        premium: '45000', idv: '1500000', cover: 'comp',
                                        doc: { type: 'image', url: IMG_URL, state: 'sent', data: '', name: 'p.jpg', size: 10 } }, o || {});

/* ---------- reading the drawn string ---------- */
const rowIds = (html) => [...String(html).matchAll(/class="v2row po-row" data-po-bus="([^"]*)"/g)].map((m) => m[1]);
const secKeys = (html) => [...String(html).matchAll(/<h2 class="po-sec"[^>]*data-po-sec="([^"]*)"/g)].map((m) => m[1]);
const tiles = (html) => [...String(html).matchAll(/<button type="button" class="po-count (\w+)"[^>]*?data-po-sec="(\w+)"([^>]*)><span class="stat"><span class="k">([^<]*)<\/span><span class="v">(.*?)<\/span><\/span><\/button>/g)]
  .map((m) => ({ tone: m[1], key: m[2], off: /aria-disabled="true"/.test(m[3]), word: m[4], n: m[5].replace(/<[^>]*>/g, '').trim() }));
const plain = (s) => String(s).replace(/<[^>]*>/g, ' ').replace(/&#39;/g, '\'').replace(/\s+/g, ' ');
const field = (html, k) => { const m = new RegExp('data-po-f="' + k + '"[^>]*?value="([^"]*)"').exec(html); return m ? m[1] : null; };
const regOn = (html) => { const m = /<p class="po-reg">([^<]*)<\/p>/.exec(html); return m ? m[1] : null; };

/* ---------- the device and the page ---------- */
function fakeDB(h, seed) {
  const KEYS = { buses: 'id', policies: 'id', meta: 'key', users: 'id', drivers: 'id' };
  const stores = {};
  for (const s of Object.keys(KEYS)) stores[s] = new Map();
  const keyOf = (s, o) => o[KEYS[s]];
  for (const s of Object.keys(seed || {})) for (const r of seed[s]) stores[s].set(keyOf(s, r), clone(r));
  const live = (r) => !!r && !r._deleted;
  return {
    stores,
    row: (s, id) => clone(stores[s].get(id)),
    set: (s, o) => stores[s].set(keyOf(s, o), clone(o)),
    get(s, id) { const r = stores[s] && stores[s].get(id); return Promise.resolve(live(r) ? clone(r) : null); },
    all(s) { return Promise.resolve(stores[s] ? [...stores[s].values()].filter(live).map(clone) : []); },
    put(s, o) { h.events.push('put:' + s); stores[s].set(keyOf(s, o), clone(o)); return Promise.resolve(o); },
    putMany(entries) {
      h.events.push('putMany');
      return new Promise((res, rej) => setImmediate(() => {
        if (h.failPutMany) { rej(new Error('the disk is full')); return; }
        for (const e of entries) stores[e.store].set(keyOf(e.store, e.obj), clone(e.obj));
        res();
      }));
    },
    patch(s, id, fn) {
      const r = stores[s].get(id);
      if (!live(r)) return Promise.resolve(null);
      const c = clone(r);
      if (fn(c) !== false) stores[s].set(id, clone(c));
      return Promise.resolve(c);
    }
  };
}

const ORDER = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js', 'odo.js', 'cost.js', 'seats.js', 'caps.js',
               'router.js', 'claimrules.js', 'ui/claims.js', 'screens/buses.js'];
const SOURCES = {};
for (const f of ORDER) SOURCES[f] = read(V2(f));

function load(o) {
  o = o || {};
  const seed = o.seed || walkSeed();
  const h = { events: [], toasts: [], sheets: [], confirms: [], loads: [], into: [], renders: [], html: '', listeners: {},
              offline: !!o.offline, failPutMany: false, confirmAnswer: true, cache: clone(seed) };
  const db = fakeDB(h, seed);
  const html = { lang: o.lang || 'en', setAttribute() {}, getAttribute() { return null; } };
  const sb = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '', body: null, activeElement: null,
      addEventListener(t, fn) { (h.listeners[t] = h.listeners[t] || []).push(fn); },
      removeEventListener(t, fn) { h.listeners[t] = (h.listeners[t] || []).filter((f) => f !== fn); },
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, style: {}, appendChild() {} }),
      head: { appendChild() {} }
    },
    getComputedStyle: () => ({ opacity: '0' }),
    addEventListener() {}, removeEventListener() {},
    setTimeout, clearTimeout,
    requestAnimationFrame: (fn) => setImmediate(fn),
    console: { warn() {}, error() {}, info() {}, log() {} },
    S: { user: o.user || { id: 'u1', role: 'owner', name: 'Asha' }, route: null, stack: [], cache: { users: USERS } },
    Boot: { density: () => (o.density || 'yard'), replica: () => ({ behind: 0, complete: true }) },
    Cache: { load: (list) => { h.loads.push(list.slice()); return o.loadFails ? Promise.reject(new Error('refused')) : Promise.resolve({}); }, sig: () => '' },
    Sync: {
      info: () => ({ status: h.offline ? 'offline' : 'synced', pending: 0, lastError: '', lastSyncAt: NOW - 60000, lastRev: 1 }),
      now: () => NOW,
      uploadPhoto: () => Promise.resolve(IMG_URL),
      uploadError: () => '',
      markTaken: (r) => r,
      queuePhoto: () => true,
      photoRefused: () => '',
      kick() { h.events.push('kick'); }
    },
    V2: {
      openSheet(title, body, opts) { h.sheets.push({ title, body, opts }); return { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, removeEventListener() {} }; },
      closeSheet() {},
      toast(text, opts) { h.toasts.push({ text, kind: opts && opts.kind }); },
      confirmDialog(text, opts) { h.confirms.push({ text, opts }); return Promise.resolve(h.confirmAnswer); }
    },
    DB: db
  };
  sb.window = sb;
  // The frame: what Shell.mount does with a screen, minus the DOM. `into` says it drew the part, as on a page.
  const model = (params) => ({ route: 'policies', params: params || null, role: sb.S.user.role, density: o.density || 'yard',
                               user: sb.S.user, cache: h.cache, offline: h.offline, stale: false });
  sb.Shell = {
    mount(id, params) { h.html = sb.Policies.render(model(params)); h.renders.push(h.html); return true; },
    into(sel, out) { h.into.push({ sel, html: out }); return true; },
    model: (id, params) => model(params)
  };
  const ctx = vm.createContext(sb);
  for (const f of ORDER) vm.runInContext(SOURCES[f], ctx, { filename: V2(f) });
  sb.V2.shrinkPhoto = () => Promise.resolve('data:image/jpeg;base64,AA==');
  vm.runInContext(o.policySrc || POLICY, ctx, { filename: V2('ui', 'policy.js') });
  vm.runInContext(o.src || SCREEN, ctx, { filename: V2('screens', 'policies.js') });
  const S = sb.Policies;
  const go = (params) => { sb.Router.go('policies', params || null); };
  const draw = (params) => { go(params); h.html = S.render(model(params)); h.renders.push(h.html); return h.html; };
  const click = (attrs, opts) => {
    opts = opts || {};
    const el = { getAttribute: (k) => (k in attrs ? attrs[k] : null) };
    const target = { closest: (sel) => (sel === 'input, select, textarea, label, .num' ? (opts.field ? {} : null)
      : sel === 'button.po-row' ? (opts.row ? el : null) : sel === '[data-act]' ? (opts.row ? null : el) : null) };
    for (const fn of (h.listeners.click || []).slice()) fn({ target, preventDefault() {} });
  };
  const type = (value) => {
    const target = { getAttribute: (k) => (k === 'data-po-find' ? '' : null), value };
    for (const fn of (h.listeners.input || []).slice()) fn({ target });
  };
  return { S, h, db, sb, model, go, draw, click, type };
}

/* =====================================================================================================
 * 0. THE CLOCK, THE NAME, THE WIRING THE GATE READS
 * ===================================================================================================== */
check('0. the run is in Asia/Kolkata (UTC+5:30)', () => {
  assert.strictEqual(new Date(2026, 0, 1).getTimezoneOffset(), -330, 'TZ=Asia/Kolkata took effect');
});

const nameCheck = (src) => {
  const { sb } = load({ src });
  assert.strictEqual(sb.w('scPolicies'), 'Policies', 'the screen registers the name caps.js promises');
  assert.strictEqual(sb.Caps.SCREENS.policies.word, 'scPolicies');
  assert.strictEqual(sb.Router.moduleFor('policies'), sb.Policies, 'the screen registered itself with the router');
  const hi = load({ src, lang: 'hi' }).sb;
  assert.strictEqual(hi.w('scPolicies'), 'पॉलिसियाँ', 'the Hindi draft is in');
};
check('0.1 scPolicies is registered here, English and Hindi; the router knows the screen', () => nameCheck(SCREEN));
mutant('0.1a the name not registered', ['    scPolicies: { en: \'Policies\', hi: \'पॉलिसियाँ\' },  // [HI DRAFT]\n', ''], nameCheck);

// The same greps scripts/predeploy-gate.sh runs over every screen, here so a run without the gate's browser still has them.
const gateCheck = (src) => {
  assert(src.indexOf('input, select, textarea, label, .num') >= 0, 'the field selector is declared');
  const lines = src.split('\n');
  const firstAct = lines.findIndex((l) => /closest\('\[data-(act|nav)\]'\)/.test(l));
  const firstGuard = lines.findIndex((l) => /closest\(/.test(l) && !/closest\('\[data-/.test(l));
  assert(firstGuard >= 0 && firstGuard < firstAct, 'a field is guarded before data-act is read');
  // Stricter than the gate, which any non-data closest() satisfies: the first one IS the field guard.
  assert(/closest\(FIELDS\)/.test(lines[firstGuard]), 'the first closest() is the field guard: ' + lines[firstGuard]);
  const types = (re) => (src.match(re) || []).map((s) => s.replace(/.*\('/, '').replace(/'$/, '')).sort().join(' ');
  assert.strictEqual(types(/\.addEventListener\('[a-z]+'/g), types(/\.removeEventListener\('[a-z]+'/g), 'every listener type added is removed');
  assert(/unmount:\s*unmount/.test(src), 'unmount is exported');
  assert(!/^\s*mount\(\);/m.test(src), 'mount() is not called at load');
  const mb = /^ {2}function mount\(\)[\s\S]*?^ {2}\}/m.exec(src);
  assert(mb && /^\s*(load|reload|loadStores)\([^;]*\);/m.test(mb[0]), 'mount() asks for its stores');
  assert(!/appendChild\(|createElement\(/.test(strip(src)), 'the screen builds strings, never nodes');
};
check('0.2 the gate\'s screen greps hold: field guard first, listeners removed, unmount exported, mount reads', () => gateCheck(SCREEN));
mutant('0.2a the field guard dropped', ['    if (t.closest(FIELDS)) return;\n', ''], gateCheck);
mutant('0.2b the input listener left on', ['      d.removeEventListener(\'input\', onInput);\n', ''], gateCheck);

/* =====================================================================================================
 * 1. THE REGISTER ON THE LIVE SHAPE (UI 2.1, 2.4)
 * ===================================================================================================== */
const liveCheck = (src) => {
  const { draw } = load({ src, seed: liveShape() });
  const html = draw();
  const t = tiles(html);
  assert.strictEqual(t.map((x) => x.n).join(','), '30,243,0,0,0', 'the tiles read 30, 243, 0, 0, 0');
  assert.strictEqual(t.map((x) => x.key).join(','), 'expired,none,soon,insured,offroad', 'the tiles in the spec\'s order');
  assert.strictEqual(t.map((x) => x.tone).join(','), 'bad,warn,warn,ok,dim', 'each tile its tone');
  assert.strictEqual(t.map((x) => x.off).join(','), 'false,false,true,true,true', 'a tile with 0 is aria-disabled');
  assert(plain(html).indexOf('Fill in policies (273 buses)') >= 0, 'Fill says 273');
  assert(plain(html).indexOf('273 buses') >= 0, 'the freshness line counts the buses');
  assert.strictEqual(rowIds(html).length, 200, 'the cap: 200 rows drawn');
  assert.strictEqual(secKeys(html).join(','), 'expired,none', 'a section split by the cap keeps its heading once');
  assert(plain(html).indexOf('200 shown. 73 more.') >= 0, 'the remainder line');
  assert(/data-act="poMore">Show 73 more</.test(html), 'Show 73 more');
  assert.strictEqual(typeof html, 'string', 'one string: the frame puts it in with one insertAdjacentHTML');
};
check('1. live shape: tiles 30, 243, 0, 0, 0; Fill says 273; 200 rows and "Show 73 more"', () => liveCheck(SCREEN));
mutant('1a the cap dropped', ['var s = v.sections[i], take = Math.min(left, s.rows.length);', 'var s = v.sections[i], take = s.rows.length;'], liveCheck);
mutant('1b Fill counts the expired alone', ['var n = (v.counts.expired || 0) + (v.counts.none || 0);', 'var n = (v.counts.expired || 0);'], liveCheck);

const moreCheck = async (src) => {
  const { S, h, go, click } = load({ src, seed: liveShape() });
  go();
  S.mount();
  await settle();
  assert.strictEqual(rowIds(h.html).length, 200, 'drawn capped');
  click({ 'data-act': 'poMore' });
  const last = h.into[h.into.length - 1];
  assert(last && last.sel === '[data-po-results]', 'Show more redraws the results box only (Shell.into)');
  assert.strictEqual(rowIds(last.html).length, 273, 'one press shows all 273');
  assert(!/data-act="poMore"/.test(last.html), 'nothing more to show');
};
check('1.1 Show more draws the rest into the results box', () => moreCheck(SCREEN));
mutant('1.1a Show more adds nothing', ['      shown += CAP;\n      repaintResults();', '      repaintResults();'], moreCheck);

/* =====================================================================================================
 * 2. THE NEED ORDER, NO TABS, THE SEARCH
 * ===================================================================================================== */
const orderCheck = (src) => {
  const { draw } = load({ src, seed: mixed() });
  const html = draw();
  assert.strictEqual(rowIds(html).join(','), NEED_ORDER.join(','), 'expired (longest first), none, soon, insured, off the road');
  assert.strictEqual(secKeys(html).join(','), 'expired,none,soon,insured,offroad', 'the headings in the same order');
  assert(plain(html).indexOf('Expired (2)') >= 0 && plain(html).indexOf('Not on the road (1)') >= 0, 'each heading has its count');
  const row = /<button type="button" class="v2row po-row" data-po-bus="e2"[\s\S]*?<\/button>/.exec(html)[0];
  assert(/class="lead bad"/.test(row) && /<svg/.test(row) && /class="badge badge-bad"/.test(row) && /class="sub"/.test(row), 'a row: shield lead, sentence, badge');
  assert(/title="Expired [^"]*50 days ago/.test(row), 'the row\'s title is the plain sentence');
};
check('2. the list is in need order with its section headings', () => orderCheck(SCREEN));
mutant('2a the sections walked backwards', ['for (i = 0; i < l.sections.length; i++) {', 'for (i = l.sections.length - 1; i >= 0; i--) {'], orderCheck);
mutant('2b a section\'s rows turned round', ['var rows = l.sections[i].rows;', 'var rows = l.sections[i].rows.slice().reverse();'], orderCheck);

const noTabsCheck = (src) => {
  const { draw } = load({ src, seed: mixed() });
  const html = draw();
  assert(!/role="tab/.test(html), 'no tabs');
  assert(!/<select/.test(html), 'no filter or sort control');
  assert(!/data-act="[^"]*(sort|filter|tab)/i.test(html), 'no filter or sort press');
  assert.strictEqual((html.match(/<input /g) || []).length, 1, 'the one field is the search');
  assert(/<input type="search"[^>]*data-po-find[^>]*placeholder="Search registration"/.test(html), 'the search box');
};
check('2.1 the markup has no role="tab", filter or sort; one search box', () => noTabsCheck(SCREEN));
mutant('2.1a a tile drawn as a tab', ['out += \'<button type="button" class="po-count \'', 'out += \'<button type="button" role="tab" class="po-count \''], noTabsCheck);

const searchCheck = async (src) => {
  const { S, h, go, type } = load({ src, seed: Object.assign(mixed(), { buses: mixed().buses.map((b) => Object.assign(b, { company: 'Tata' })) }) });
  go();
  S.mount();
  await settle();
  type('zz 0009');
  let last = h.into[h.into.length - 1];
  assert.strictEqual(last.sel, '[data-po-results]', 'a typed letter redraws the results only');
  assert.strictEqual(rowIds(last.html).join(','), 'e2', 'any part of the registration, case and spaces ignored');
  type('mp9zz9');
  last = h.into[h.into.length - 1];
  assert.strictEqual(rowIds(last.html).join(','), 'e2', 'the padded form matches as Buses\' does');
  type('Tata');
  last = h.into[h.into.length - 1];
  assert.strictEqual(rowIds(last.html).length, 0, 'the registration only: the make is not searched');
  assert(plain(last.html).indexOf('Nothing matched Tata') >= 0, 'nothing matched says so');
};
check('2.2 search by registration only, into the results box', () => searchCheck(SCREEN));
mutant('2.2a the make searched too', ['var reg = regOf(bus);', 'var reg = regOf(bus) + \' \' + (bus.company || \'\');'], searchCheck);

const emptyCheck = (src) => {
  const none = load({ src, seed: { buses: [], policies: [], meta: [GARAGE], users: USERS, drivers: [] } });
  const html = none.draw();
  assert(plain(html).indexOf('No buses yet') >= 0 && plain(html).indexOf('Buses added on the Buses screen appear here.') >= 0, 'the empty state');
  assert(!/po-count/.test(html) && !/poFill/.test(html), 'no counts, no Fill');
  const loading = load({ src });
  loading.h.cache = { users: USERS };
  assert(/skeleton|aria-busy/.test(loading.draw()), 'loading: the skeleton');
  const all = load({ src, seed: { buses: [bus('i1', 'MP09 AB 0001', [paper(100, 'I-1')])], policies: [], meta: [GARAGE], users: USERS, drivers: [] } });
  assert(!/poFill/.test(all.draw()), 'every bus insured: no Fill button');
};
check('2.3 no buses: the empty state, no counts, no Fill; loading: skeleton', () => emptyCheck(SCREEN));

const readFailCheck = async (src) => {
  const { S, h, go } = load({ src, loadFails: true });
  h.cache = { users: USERS };
  go();
  S.mount();
  await settle();
  assert(plain(h.html).indexOf('Could not read the buses on this device.') >= 0, 'a refused read is the error state');
};
check('2.4 a refused read is the error state with its words', () => readFailCheck(SCREEN));

/* ---------- 2.5 only buses in service are counted (insurance-tracker-owner-answers.md 1) ----------
 * The answer is this device's own row in `meta` (Policy.refreshActive). Of mixed(): e2 (the longest lapse) and s1 not
 * seen in 30 days; two registrations running with no bus record. */
const seenRow = (ids, regs) => ({ key: 'insActive', asOf: NOW - 60000, days: 30, at: NOW, updatedAt: NOW,
  buses: ids.map((id) => ({ busId: id, reg: 'MP09ZZ9999', sources: ['gps'], lastSeen: NOW })).concat(regs.map((reg) => ({ busId: null, reg, sources: ['redbus'], lastSeen: NOW }))) });
const withSeen = (seed, ids, regs) => { seed.meta = seed.meta.concat([seenRow(ids, regs || [])]); return seed; };
const UNLISTED = ['RJ14PA0077', 'NL07B0687'];

const inServiceCheck = (src) => {
  const of = (role, seed) => load({ src, seed: seed || withSeen(mixed(), ['e1', 'n1', 'i1'], UNLISTED), user: { id: 'u1', role, name: 'Asha' } }).draw();
  const html = of('owner');
  assert.deepStrictEqual(tiles(html).map((t) => t.key + ':' + t.n), ['expired:1', 'none:1', 'soon:0', 'insured:1', 'offroad:1'], 'the tiles count buses in service');
  assert(/data-act="poFill">Fill in policies \(2 buses\)</.test(html), 'so does Fill in policies');
  assert(/<p class="bs-fresh">[\s\S]*?4 buses/.test(html), 'and the line above them');
  assert.deepStrictEqual(secKeys(html), ['expired', 'none', 'insured', 'offroad', 'notseen'], 'the others in the last section');
  assert.deepStrictEqual(rowIds(html), ['e1', 'n1', 'i1', 'o1', 's1', 'e2']);
  assert(html.indexOf('>Not seen in 30 days (2)</h2>') >= 0, 'with its heading');
  assert(html.indexOf('These are not counted above.') > html.indexOf('>Not seen in 30 days (2)</h2>'), 'and what that means');
  const row = html.slice(html.indexOf('data-po-bus="e2"'));
  assert(/class="lead dim"/.test(row.slice(0, row.indexOf('</button>'))) && row.indexOf('>Not seen</span>') >= 0 && row.indexOf('badge-bad') < 0, 'a lapsed bus not seen is in no warning\'s colour');
  // The running buses with no record: one line, above the counts, for whoever may add a bus.
  const LINE = '2 buses are running but are not in the bus list: NL07B0687, RJ14PA0077';
  for (const role of ['owner', 'supervisor']) {
    const h2 = of(role);
    assert(h2.split(LINE).length === 2 && h2.indexOf(LINE) < h2.indexOf('class="po-counts"'), role + ' reads the line at the top');
  }
  assert(of('office').indexOf('not in the bus list') < 0, 'the office adds no bus: not told to');
  assert(of('owner', withSeen(mixed(), ['e1'], ['RJ14PA0077'])).indexOf('1 bus is running but is not in the bus list: RJ14PA0077') >= 0, 'one');
  assert(of('owner', withSeen(mixed(), ['e1'])).indexOf('not in the bus list') < 0, 'none: no line');
  assert(html.indexOf('Could not check') < 0, 'it was checked');
  // Every bus parked is still not "no buses".
  const parked = of('owner', withSeen({ buses: [bus('p1', 'MP09 AA 0001')], policies: [], meta: [GARAGE], users: USERS, drivers: [] }, ['gone']));
  assert(parked.indexOf('No buses yet') < 0 && rowIds(parked).join() === 'p1', 'a fleet not seen is drawn, not "No buses yet"');
};
check('2.5 in service: the tiles, Fill and the count leave out a bus not seen in 30 days; its own section; the running buses with no record for who may add one', () => inServiceCheck(SCREEN));
mutant('2.5a the section without its words', ["if (s.key === 'notseen') out += ", 'if (false) out += '], inServiceCheck);
mutant('2.5b the line shown to who cannot add a bus', ['if (mayAddBus()) base.unlisted = l.unlisted;', 'base.unlisted = l.unlisted;'], inServiceCheck);
mutant('2.5c the line not drawn', ["var out = '<div class=\"po-top\">' + head(v) + notesHtml(v) + '</div>' + tilesHtml(v);", 'var out = head(v) + tilesHtml(v);'], inServiceCheck);
mutant('2.5d a lapsed bus not seen in red', ["    if (st.notSeen) return 'dim';\n", ''], inServiceCheck);
mutant('2.5e a parked fleet called no buses', ['var none = !v.buses && !v.notSeen;', 'var none = !v.buses;'], inServiceCheck);
check('2.5f Policy counting a bus not seen with the uninsured turns the tiles red', () => {
  const pairs = [['if (all[i].st.notSeen) { by.notseen.push(all[i]); continue; }', '']];
  const t = load({ seed: withSeen(mixed(), ['e1', 'n1', 'i1'], []), policySrc: (() => { const n = POLICY.split(pairs[0][0]).length - 1; assert.strictEqual(n, 1, 'anchor'); return POLICY.replace(pairs[0][0], ''); })() });
  assert.notStrictEqual(tiles(t.draw())[0].n, '1', 'the count would be wrong, and 2.5 would say so');
});

const notCheckedCheck = (src) => {
  const WHY = 'Could not check which buses are running, so every bus is counted.';
  const html = load({ src, seed: mixed() }).draw();
  assert(html.indexOf(WHY) >= 0 && html.indexOf(WHY) < html.indexOf('class="po-counts"'), 'no answer ever: said above the counts');
  assert.deepStrictEqual(rowIds(html), NEED_ORDER, 'and every bus is counted');
  assert(secKeys(html).indexOf('notseen') < 0);
  assert(load({ src, seed: withSeen(mixed(), ['e1']) }).draw().indexOf(WHY) < 0, 'an answer held: not said');
};
check('2.6 before any answer every bus is counted and the register says it could not check', () => notCheckedCheck(SCREEN));
mutant('2.6a it does not say so', ['if (!v.checked) out += ', 'if (false) out += '], notCheckedCheck);

const asksCheck = (src) => {
  const t = load({ src, seed: mixed() });
  let asks = 0;
  t.sb.Policy.refreshActive = () => { asks++; return Promise.resolve(false); };
  t.draw();
  assert.strictEqual(asks, 0, 'a draw asks nothing');
  t.S.mount();
  assert.strictEqual(asks, 1, 'opening the screen asks which buses are in service');
  t.S.unmount();
};
check('2.7 opening Policies asks which buses are in service; a draw does not', () => asksCheck(SCREEN));
mutant('2.7a never asked', ["if (root.Policy && typeof root.Policy.refreshActive === 'function') root.Policy.refreshActive();", ''], asksCheck);

const hindiCheck = (src) => {
  const t = load({ src, lang: 'hi', seed: withSeen(mixed(), ['e1'], UNLISTED) });
  const html = t.draw() + load({ src, lang: 'hi', seed: mixed() }).draw();
  for (const en of ['Not seen', 'No GPS', 'running', 'Could not check']) assert(html.indexOf(en) < 0, 'in Hindi, still in English: ' + en);
  assert(html.indexOf('30 दिन से नहीं दिखीं') >= 0 && html.indexOf('NL07B0687, RJ14PA0077') >= 0);
};
check('2.8 the new words have their Hindi drafts', () => hindiCheck(SCREEN));

/* The line names four of the running buses with no record, and a press names the rest (the integrator, 15 Dec 2026: nine
 * of them took a third of a phone's first screen). The count is always the whole one. */
const REGS9 = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => 'RJ14PA010' + i);
const regsCheck = async (src) => {
  const of = (regs, lang) => load({ src, lang, seed: withSeen(mixed(), ['e1'], regs) });
  const t = of(REGS9);
  const four = '9 buses are running but are not in the bus list: ' + REGS9.slice(0, 4).join(', ') + ' and 5 more';
  assert(plain(t.draw()).indexOf(four) >= 0, 'nine: four named and "and 5 more": ' + plain(t.h.html).slice(0, 260));
  assert(t.h.html.indexOf(REGS9[4]) < 0, 'the fifth is not drawn');
  assert(/<button type="button"[^>]*data-act="poRegs" aria-expanded="false">and 5 more<\/button>/.test(t.h.html), 'it is a button, and says it is closed');
  t.S.mount();
  t.click({ 'data-act': 'poRegs' });
  assert(plain(t.h.html).indexOf(REGS9.join(', ') + ' Show fewer') >= 0 && /data-act="poRegs" aria-expanded="true"/.test(t.h.html), 'pressed: all nine');
  t.click({ 'data-act': 'poRegs' });
  assert(plain(t.h.html).indexOf(four) >= 0, 'pressed again: four');
  t.click({ 'data-act': 'poRegs' });
  t.S.unmount();
  assert(plain(t.draw()).indexOf(four) >= 0, 'left and opened again: four');
  await settle();
  const at4 = of(REGS9.slice(0, 4)).draw(), at5 = of(REGS9.slice(0, 5)).draw();
  assert(at4.indexOf(REGS9[3]) >= 0 && at4.indexOf('poRegs') < 0, 'four: all named, nothing to press');
  assert(at5.indexOf(REGS9[4]) < 0 && at5.indexOf('>and 1 more<') >= 0, 'five: four and "and 1 more"');
  assert(of(REGS9, 'hi').draw().indexOf('>और 5<') >= 0, 'in Hindi');
};
check('2.9 the line names four registrations and "and N more"; a press names them all, another four again', () => regsCheck(SCREEN));
mutant('2.9a every registration drawn', ['(regsOpen ? v.unlisted : v.unlisted.slice(0, REGS))', 'v.unlisted'], regsCheck);
mutant('2.9b nothing to press for the rest', ['+ (rest > 0 ? ', '+ (false ? '], regsCheck);
mutant('2.9c the press does nothing', ['    regsOpen = !regsOpen;\n', ''], regsCheck);
mutant('2.9d left open for the next visit', ['    regsOpen = false;\n', ''], regsCheck);

/* =====================================================================================================
 * 3. MOUNT, UNMOUNT, PRESSES, ROUTE PARAMS
 * ===================================================================================================== */
const mountCheck = async (src) => {
  const { S, h, sb, go, click } = load({ src });
  go();
  const before = { click: (h.listeners.click || []).length, input: (h.listeners.input || []).length };
  S.mount();
  assert.strictEqual(JSON.stringify(h.loads[0]), JSON.stringify(['buses', sb.Policy.STORE, 'meta', 'users', 'drivers']), 'mount reads its stores');
  assert(/P\.STORE/.test(strip(src)) && !/'policies', 'meta'/.test(strip(src)), 'the policy store is Policy.STORE, never a literal');
  assert.strictEqual((h.listeners.click || []).length - before.click, 1, 'one click listener of its own');
  assert.strictEqual((h.listeners.input || []).length - before.input, 1, 'one input listener of its own');
  click({ 'data-act': 'poFill' }, { field: true });
  assert.notStrictEqual((sb.Router.current().params || {}).walk, 1, 'a field\'s click never reaches the press handler');
  click({ 'data-act': 'poFill' });
  assert.strictEqual(sb.Router.current().params.walk, 1, 'Fill opens the walk');
  click({ 'data-po-bus': 'wA' }, { row: true });
  await settle();
  assert.strictEqual(h.sheets.length, 1, 'a row opens its policy sheet');
  S.unmount();
  assert.strictEqual((h.listeners.click || []).length + (h.listeners.input || []).length, before.click + before.input, 'unmount removes both listeners');
};
check('3. mount reads Policy.STORE; the field guard; Fill; a row; unmount removes the listeners', () => mountCheck(SCREEN));
mutant('3a unmount leaves the click listener', ['      d.removeEventListener(\'click\', onClick);\n', ''], mountCheck);

const walkParamCheck = async (src) => {
  const { S, h, go } = load({ src });
  go({ walk: 1 });
  S.mount();
  await settle();
  assert(/class="po-walk"/.test(h.html), 'the route {walk: 1} opens straight into the walk');
  assert(plain(h.html).indexOf('Bus 1 of 3') >= 0, 'Bus 1 of 3');
  assert.strictEqual(regOn(h.html), 'MP09 AA 0001', 'the first bus');
};
check('3.1 route {walk: 1} (Attention\'s counted row) opens the walk', () => walkParamCheck(SCREEN));
mutant('3.1a the walk param ignored', ['if (params.walk && !v.loading && !v.failed) {', 'if (false) {'], walkParamCheck);

const renewParamCheck = async (src) => {
  const { S, h, sb, go, draw } = load({ src });
  go({ bus: 'wA', sheet: 'renew' });
  S.mount();
  await settle();
  assert.strictEqual(h.sheets.length, 1, 'one sheet on arrival');
  assert(/data-sheet="renew" data-bus="wA"/.test(h.sheets[0].body), 'the Renew sheet of that bus, with no press');
  assert(/class="po-counts"/.test(h.html), 'over the register');
  draw({ bus: 'wA', sheet: 'renew' });
  await settle();
  assert.strictEqual(h.sheets.length, 1, 'a redraw does not open it again: once per arrival');
  S.unmount();
  go({ bus: 'wA', sheet: 'renew' });
  S.mount();
  await settle();
  assert.strictEqual(h.sheets.length, 2, 'a new arrival opens it again');
  void sb;
};
check('3.2 route {bus, sheet: renew} (Attention\'s per-bus row) opens Renew over the register, once per arrival', () => renewParamCheck(SCREEN));
mutant('3.2a the renew param ignored', ['    if (p.sheet === \'renew\') P.renew(bus);\n    else P.open(bus);', '    void P;'], renewParamCheck);
mutant('3.2b opened again on every redraw', ['    if (opened === key || !P) return;', '    if (!P) return;'], renewParamCheck);

/* =====================================================================================================
 * 4. THE WALK (UI 3)
 * ===================================================================================================== */
async function walkOpen(o) {
  const t = load(o);
  t.go({ walk: 1 });
  t.S.mount();
  await settle();
  return t;
}

const cardCheck = async (src) => {
  const { h } = await walkOpen({ src });
  const html = h.html, p = plain(html);
  assert(p.indexOf('Tata Starbus') >= 0, 'make and model');
  assert(p.indexOf('Seated: Ramesh, Mohan') >= 0, 'who is on it: drivers then conductor');
  assert(/Last policy: OLD-1, ran to 24 Nov 2026/.test(p), 'the last policy and the day it ran to');
  assert(/<a class="btn btn-quiet" data-po-drive href="https:\/\/drive\.google\.com\/drive\/folders\/FOLDER123" target="_blank" rel="noopener">/.test(html), 'the Drive folder');
  assert(html.indexOf('data-act="poOffBtn"') < html.indexOf('data-po-drive'), 'the Drive link after Not on the road: last in Tab order');
  assert(html.indexOf('data-act="poSkip"') > html.indexOf('data-po="poSaveNext"'), 'Save and next, then Skip');
  assert(/data-po="poSaveNext"[^>]*>Save and next</.test(html), 'the submit button says Save and next');
  assert(/<form class="v2form" data-po-form="walk"/.test(html), 'the shared policy form, walk mode');
};
check('4. the bus card: make, seated, last policy, Drive link last in Tab order; the walk form', () => cardCheck(SCREEN));
mutant('4a the card before the form', ['return \'<div class="po-walk">\' + top + main + cardHtml(w.cur) + \'</div>\';', 'return \'<div class="po-walk">\' + top + cardHtml(w.cur) + main + \'</div>\';'], cardCheck);

const carryCheck = async (src) => {
  const t = await walkOpen({ src });
  const { S, h, db } = t;
  const kicks0 = h.events.filter((e) => e === 'kick').length;
  await S._walk.save(fullVals());
  await settle();
  const html = h.html, p = plain(html);
  assert(p.indexOf('Bus 2 of 3') >= 0, 'Bus 2 of 3');
  assert(p.indexOf('Saved MP09 AA 0001.') >= 0, 'the status line');
  assert.strictEqual(regOn(html), 'MP09 AA 0002', 'the next bus');
  assert(db.row('policies', 'po-wA-' + plus(363)), 'the policy record was written');
  assert.strictEqual(field(html, 'start'), plus(-1), 'the start is carried');
  assert.strictEqual(field(html, 'expiry'), plus(363), 'the expiry is carried');
  assert(/<option value="comp" selected>/.test(html), 'the cover is carried');
  assert(/<option value="ins1" selected>/.test(html), 'the insurer is carried');
  assert.strictEqual((html.match(/data-po-from="/g) || []).length, 4, 'four " · from" marks');
  assert(p.indexOf('from MP09 AA 0001') >= 0, 'from the bus just saved');
  assert.strictEqual(field(html, 'number'), '', 'the number is NEVER carried');
  assert.strictEqual(field(html, 'premium'), '', 'the premium is NEVER carried');
  assert.strictEqual(field(html, 'idv'), '', 'the IDV is NEVER carried');
  assert(html.indexOf(IMG_URL) < 0, 'the document is NEVER carried');
  assert(h.events.filter((e) => e === 'kick').length - kicks0 >= 2, 'the walk asks Sync.kick() itself after the save');
  assert.strictEqual(h.confirms.length, 0, 'no question between buses');
};
check('4.1 Save and next: the next bus with insurer, cover and dates carried; never number, premium, IDV or document', () => carryCheck(SCREEN));
mutant('4.1a the number carried', [
  ['return { fromReg: reg, insurer: text(vals.insurer),', 'return { fromReg: reg, number: text(vals.number), insurer: text(vals.insurer),'],
  ['return { fromReg: c.fromReg, insurer:', 'return { fromReg: c.fromReg, number: c.number, insurer:'],
  ['return { insurer: text(c.insurer), newInsurer: \'\', number: \'\',', 'return { insurer: text(c.insurer), newInsurer: \'\', number: text(c.number),']], carryCheck);
mutant('4.1b the premium carried', [
  ['return { fromReg: reg, insurer: text(vals.insurer),', 'return { fromReg: reg, premium: text(vals.premium), insurer: text(vals.insurer),'],
  ['return { fromReg: c.fromReg, insurer:', 'return { fromReg: c.fromReg, premium: c.premium, insurer:'],
  ['premium: \'\', idv: \'\', cover: text(c.cover), doc: null };', 'premium: text(c.premium), idv: \'\', cover: text(c.cover), doc: null };']], carryCheck);
mutant('4.1c the document carried', [
  ['return { fromReg: reg, insurer: text(vals.insurer),', 'return { fromReg: reg, doc: vals.doc, insurer: text(vals.insurer),'],
  ['return { fromReg: c.fromReg, insurer:', 'return { fromReg: c.fromReg, doc: c.doc, insurer:'],
  ['premium: \'\', idv: \'\', cover: text(c.cover), doc: null };', 'premium: \'\', idv: \'\', cover: text(c.cover), doc: c.doc || null };']], carryCheck);
mutant('4.1d the dates not carried', ['start: text(c.start), expiry: text(c.expiry),', 'start: \'\', expiry: \'\','], carryCheck);
mutant('4.1e no kick of its own', ['      kick();                          // the frontend cut', '      void 0;'], carryCheck);
mutant('4.1f a question on Save and next', ['    return P.save({ mode: \'walk\'', '    if (root.V2) root.V2.confirmDialog(say(\'poLeaveAsk\', { reg: reg }));\n    return P.save({ mode: \'walk\''], carryCheck);

const newInsurerCheck = async (src) => {
  const t = await walkOpen({ src });
  await t.S._walk.save(fullVals({ insurer: '_new', newInsurer: 'Oriental Fire' }));
  await settle();
  const g = t.db.row('meta', 'garage');
  const made = g.insurers.filter((i) => i.name === 'Oriental Fire')[0];
  assert(made, 'the new insurer was added to the garage\'s list');
  assert(new RegExp('<option value="' + made.id + '" selected>').test(t.h.html), 'carried as the insurer it became');
};
check('4.2 a new insurer typed on one bus is carried to the next as the insurer it became', () => newInsurerCheck(SCREEN));

const offlineCarryCheck = async (src) => {
  const t = await walkOpen({ src, offline: true });
  await t.S._walk.save(fullVals({ insurer: '' }));
  await settle();
  assert(/data-po-f="insurer" disabled/.test(t.h.html), 'offline the insurer select is disabled');
  assert(!/data-po-from="insurer"/.test(t.h.html), 'offline the insurer is not carried');
  assert(/data-po-from="expiry"/.test(t.h.html), 'the dates still are');
};
check('4.3 offline the insurer is not carried', () => offlineCarryCheck(SCREEN));

/* A document still uploading when Save and next is pressed: it goes on its record for the queue, and the walk says so
 * and goes on. A picture as a PDF (owner answers 3); only a PDF the server finds too large is never going to go. */
const uploadingCheck = async (src) => {
  const IMG = 'data:image/jpeg;base64,AA==', PDF = 'data:application/pdf;base64,JVBERi0=';
  for (const [type, data, end, told] of [['image', IMG, 'sent', 0], ['image', IMG, 'big', 0], ['pdf', PDF, 'local', 0], ['pdf', PDF, 'big', 1]]) {
    const t = await walkOpen({ src });
    let done;
    const doc = { type, data, url: '', name: 'p', size: 10, state: 'sending', pending: new Promise((r) => { done = r; }) };
    assert.strictEqual(await t.S._walk.save(fullVals({ doc })), true);
    await settle();
    const rec = t.db.row('policies', 'po-wA-' + plus(363));
    assert.deepStrictEqual(rec && rec.pdf.slice(), [data], type + ': on its record while it goes');
    assert(JSON.stringify(t.db.row('buses', 'wA')).indexOf('data:') < 0, type + ': nothing of it on the bus');
    assert.strictEqual(t.S._walk.state().uploading, 1, type + ': counted');
    assert(plain(t.h.html).indexOf('1 document still uploading') >= 0, type + ': and said');
    doc.state = end; done('');
    await settle();
    assert.strictEqual(t.h.toasts.filter((x) => x.text.indexOf('the document did not send') >= 0).length, told, type + ' ending ' + end + ': told ' + told + ' times');
    assert.strictEqual(t.S._walk.state().uploading, 0, 'and no longer counted');
  }
};
check('4.3b Save and next while the document uploads: on its record, a picture too; only a PDF too large is told as not sent', () => uploadingCheck(SCREEN));
mutant('4.3c a picture not followed', ["if (!d || d.state !== 'sending' || !d.pending) return;", "if (!d || d.type !== 'pdf' || d.state !== 'sending' || !d.pending) return;"], uploadingCheck);
mutant('4.3d a PDF too large not told', ["return d.type !== 'pdf' || d.state !== 'big'; });", 'return true; });'], uploadingCheck);

const skipCheck = async (src) => {
  const t = await walkOpen({ src });
  const { S, h } = t;
  const seen = [regOn(h.html)];
  const press = async (fn) => { await fn(); await settle(); if (S._walk.state() && !S._walk.state().done) seen.push(regOn(h.html)); };
  await press(() => S._walk.skip());
  assert(plain(h.html).indexOf('Skipped MP09 AA 0001.') >= 0, 'Skipped {reg}.');
  const q = S._walk.state().queue;
  assert.strictEqual(q[q.length - 1], 'wA', 'the skipped bus goes to the end of the list');
  for (let i = 0; i < 8 && !S._walk.state().done; i++) await press(() => S._walk.skip());
  const w = S._walk.state();
  assert(w.done, 'the walk ends: each bus is skipped back to the end once, not for ever');
  const count = (r) => seen.filter((x) => x === r).length;
  assert.strictEqual(count('MP09 AA 0001') + count('MP09 AA 0002') + count('MP09 AA 0003'), 6, 'each of the three drawn exactly twice');
  assert.strictEqual(w.tally.skipped, 3, 'three skipped');
  assert(plain(h.html).indexOf('Go through the 3 skipped again') >= 0, 'the skipped can be walked again');
  assert(plain(h.html).indexOf('0 saved, 3 skipped, 0 marked not on the road.') >= 0, 'the tally');
  assert.strictEqual(h.events.filter((e) => e === 'putMany' || /^put:/.test(e)).length, 0, 'Skip writes nothing');
  assert.strictEqual(h.confirms.length, 0, 'no question between buses');
  await S._walk.again();
  await settle();
  assert(plain(h.html).indexOf('Bus 1 of 3') >= 0 && regOn(h.html) === 'MP09 AA 0001', 'again: a walk over the skipped');
};
check('4.4 Skip puts the bus at the end once; skipped again it is left; the end offers them again', () => skipCheck(SCREEN));
mutant('4.4a Skip sends it to the end every time', ['if (w.again[cur.busId]) { w.tally.skipped++;', 'if (false) { w.tally.skipped++;'], skipCheck);

const passedCheck = async (src) => {
  const t = await walkOpen({ src });
  const { S, h, db } = t;
  // Meanwhile, on another device, wB's policy is entered and pulled back with the server's stamps.
  const b = db.row('buses', 'wB');
  b.docs = [paper(300, 'NEW-9')];
  db.set('buses', b);
  db.set('policies', { id: 'po-wB-' + plus(300), kind: 'policy', busId: 'wB', number: 'NEW-9', expiry: plus(300), premium: null, idv: null,
                       cover: null, pdf: [], enteredBy: 'u2', enteredAt: new Date(2026, 11, 14, 9, 30).getTime() });
  await S._walk.save(fullVals());
  await settle();
  assert.strictEqual(regOn(h.html), 'MP09 AA 0003', 'wB is passed over without being drawn');
  assert(plain(h.html).indexOf('Passed over MP09 AA 0002: Vikram entered it at 09:30.') >= 0, 'the line says who, and when');
  assert(plain(h.html).indexOf('Bus 3 of 3') >= 0, 'the passed-over bus is settled');
  db.set('policies', { id: 'off-wC', kind: 'off', busId: 'wC', on: true, reason: 'sold', by: 'u1', at: NOW });
  await S._walk.again();
};
check('4.5 a bus that gained a policy since the walk began is passed over with poPassed', () => passedCheck(SCREEN));
mutant('4.5a not read again before it is drawn', ['if (st.state !== \'expired\' && st.state !== \'none\') {', 'if (false) {'], passedCheck);

const offCheck = async (src) => {
  const t = await walkOpen({ src });
  const { S, h, db } = t;
  await S._walk.off('sold', '');
  await settle();
  const mark = db.row('policies', 'off-wA');
  assert(mark && mark.on === true && mark.reason === 'sold', 'the off-the-road mark is written');
  assert(plain(h.html).indexOf('MP09 AA 0001 marked not on the road.') >= 0, 'the status line');
  assert.strictEqual(regOn(h.html), 'MP09 AA 0002', 'and the next bus');
  await S._walk.save(fullVals());
  await settle();
  await S._walk.skip();
  await settle();
  await S._walk.skip();
  await settle();
  assert(S._walk.state().done, 'the end');
  assert(plain(h.html).indexOf('Done for now') >= 0 && plain(h.html).indexOf('1 saved, 1 skipped, 1 marked not on the road.') >= 0, 'the end and its tally');
  assert(/data-act="poBack">Back to Policies</.test(h.html), 'Back to Policies');
  assert.strictEqual(h.confirms.length, 0, 'no question anywhere between buses');
};
check('4.6 Not on the road writes the mark and moves on; the end says the tally', () => offCheck(SCREEN));
mutant('4.6a the off tally not kept', ['      w.tally.off++;\n', ''], offCheck);

const failCheck = async (src) => {
  const t = await walkOpen({ src });
  t.h.failPutMany = true;
  const ok = await t.S._walk.save(fullVals());
  await settle();
  assert.strictEqual(ok, false, 'not saved');
  assert(t.h.toasts.some((x) => x.text === 'Not saved. Try again.' && x.kind === 'bad'), 'the toast');
  assert.strictEqual(regOn(t.h.html), 'MP09 AA 0001', 'the same bus stays');
  assert.strictEqual(t.S._walk.state().tally.saved, 0, 'nothing counted');
};
check('4.7 a failed device write keeps the same bus and says so', () => failCheck(SCREEN));

const stopCheck = async (src) => {
  const t = await walkOpen({ src });
  const { S, h, sb } = t;
  h.confirmAnswer = false;
  let left = await S._walk.stop({ insurer: 'ins1', number: 'P-1', start: '', expiry: '', premium: '', idv: '', cover: '', doc: null });
  assert.strictEqual(h.confirms.length, 1, 'a typed number asks once');
  assert(/Leave MP09 AA 0001 without saving\?/.test(h.confirms[0].text) && h.confirms[0].opts.yes === 'Leave' && h.confirms[0].opts.no === 'Stay', 'its words');
  assert(!left && S._walk.state(), 'Stay keeps the walk');
  left = await S._walk.stop({ insurer: 'ins1', number: '', start: plus(1), expiry: plus(300), premium: '', idv: '', cover: 'comp', doc: null });
  assert.strictEqual(h.confirms.length, 1, 'carried fields alone do not ask');
  assert(left && !S._walk.state(), 'the walk is left');
  const c = sb.Router.current();
  assert(c.id === 'policies' && !(c.params && c.params.walk), 'back on the register');
};
check('4.8 Stop for now asks only when the number, premium, IDV or document holds something', () => stopCheck(SCREEN));
mutant('4.8a Stop always asks', ['var typed = !!(w.cur && vals && (text(vals.number) || text(vals.premium) || text(vals.idv) || vals.doc));', 'var typed = !!w.cur;'], stopCheck);

const noneCheck = async (src) => {
  const t = await walkOpen({ src, seed: { buses: [bus('i1', 'MP09 AB 0001', [paper(100, 'I-1')]), bus('o1', 'MP09 AC 0001')],
                                         policies: [{ id: 'off-o1', kind: 'off', busId: 'o1', on: true, reason: 'sold' }], meta: [GARAGE], users: USERS, drivers: [] } });
  const p = plain(t.h.html);
  assert(p.indexOf('Every bus on the road has a policy recorded.') >= 0, 'nothing to walk says so');
  assert(/data-act="poBack">Back to Policies</.test(t.h.html), 'and Back to Policies');
  assert(!/poWalkAgain/.test(t.h.html), 'nothing to walk again');
};
check('4.9 nothing to walk when it opens: poWalkNone and Back', () => noneCheck(SCREEN));

/* ---------- run ---------- */
(async () => {
  for (const [name, fn] of QUEUE) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  if (fails) { console.log('\n' + fails + ' policies check(s) failed'); process.exit(1); }
  console.log('\nall policies checks pass');
})();
