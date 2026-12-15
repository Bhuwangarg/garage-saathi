/* Tests for the Insurance row on the bus page (insurance tracker, slice IN5). Run: node test_v2_insurance_buses.js
 *
 * What changed on v2/screens/buses.js, and nothing else:
 *   1. the Insurance row opens the policy sheet (Policy.open) for a holder of `insurance`; every other paper, and every
 *      other login, keeps round 9's paper sheet;
 *   2. Insurance alone is "expiring" inside Policy.SOON_DAYS (45), the other four papers inside 30;
 *   3. a .pdf on a paper is a document tile, never an <img> and never a link;
 *   4. the claims card says "Not claimed" for a not-claimed accident.
 * test_v2_buses.js is not touched and must stay green.
 */
process.env.TZ = process.env.TZ || 'UTC';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const V2 = (...p) => path.join(__dirname, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');
const SCREEN = read(V2('screens', 'buses.js'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
}

const T = Date.UTC(2026, 10, 6, 8, 0);   // 6 November 2026
const DAY = 86400000;
const BUS = 'bus-RJ09PA6126';
const RealDate = Date;
function fixedDate(t) {
  function D(a, b, c, d, e, f, g) {
    switch (arguments.length) {
      case 0: return new RealDate(t);
      case 1: return new RealDate(a);
      default: return new RealDate(a, b, c, d, e, f, g);
    }
  }
  D.prototype = RealDate.prototype; D.now = () => t; D.parse = RealDate.parse; D.UTC = RealDate.UTC;
  return D;
}

const BASE = ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js', 'odo.js', 'cost.js', 'seats.js', 'caps.js',
              'router.js', 'ui/claims.js'];
/* o.policy: load v2/ui/policy.js (as index.html will). o.src: a changed copy of buses.js, for the mutants. */
function load(o) {
  o = o || {};
  const clicks = [], sheets = [], opened = [];
  const sandbox = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: { lang: 'en', getAttribute: () => null, setAttribute() {} }, title: '',
      addEventListener(type, fn) { if (type === 'click') clicks.push(fn); },
      removeEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} }, body: null,
    },
    setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
    console: { warn() {}, error() {}, info() {}, log() {} },
    Date: fixedDate(T), Math, JSON,
    V2: { openSheet(title, body) { sheets.push({ title, body }); return { dialog: true }; }, closeSheet() {}, toast() {},
          confirmDialog: () => Promise.resolve(false) },
    Cache: { load: () => Promise.resolve({}), sig: () => '' },
    Sync: { info: () => ({ lastSyncAt: T - 20 * 60000, lastRev: 1, tableMax: 1, notStored: 0 }) },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  const files = BASE.concat(o.policy === false ? [] : ['ui/policy.js'], ['screens/buses.js']);
  for (const f of files) vm.runInContext((o.src && f === 'screens/buses.js') ? o.src : read(V2(f)), ctx, { filename: V2(f) });
  sandbox.Buses.mount();
  sandbox.Router.go = () => true;
  sandbox.Router.current = () => ({ params: { busId: BUS } });
  sandbox.S = { user: o.user || null, cache: o.cache || {}, route: null, stack: [] };
  if (sandbox.Policy) sandbox.Policy.open = (id) => { opened.push(id); return Promise.resolve(null); };
  return { win: sandbox, Buses: sandbox.Buses, clicks, sheets, opened };
}

function cacheOf(docs, extra) {
  return Object.assign({
    buses: [{ id: BUS, regNo: 'RJ09PA6126', company: '', model: '', odometer: 0, serviceIntervalKm: 10000, docs, photos: [], updatedAt: 1 }],
    challans: [], jobcards: [], driverreports: [], reportai: [], components: [], drivers: [], dutylog: [], gpsevents: [],
    fuel: [], def: [], ledger: [], trips: [], incidents: [], claims: [], policies: [],
    meta: [{ key: 'garage', labourRate: 250 }], users: [],
  }, extra || {});
}
const model = (cache, role) => ({
  route: 'buses', params: { busId: BUS }, role, density: 'yard', user: { id: 'u-' + role, role },
  cache, replica: { behind: 0, complete: true }, stale: false, offline: false,
});
const owner = { id: 'u-owner', role: 'owner' }, office = { id: 'u-office', role: 'office' };
const ownerP = (o) => load(Object.assign({ user: owner }, o));

// The five papers, all 40 days out: past 30, inside 45.
const FORTY = () => ['Insurance', 'Fitness', 'PUC', 'Permit', 'Road tax']
  .map((t, i) => ({ type: t, number: 'N-' + i, expiry: T + 40 * DAY, photo: '' }));
const rowOf = (html, word) => {
  const at = html.indexOf('data-bs-type="' + word + '"');
  assert(at >= 0, 'no row for ' + word);
  return html.slice(at, html.indexOf('</button>', at) > 0 ? html.indexOf('</button>', at) : at + 600);
};
const rowOfDiv = (html, label) => {   // a login with no press draws <div class="v2row bs-paper">
  const at = html.indexOf('>' + label + '<');
  assert(at >= 0, 'no row for ' + label);
  return html.slice(at, at + 400);
};

/* ---- 1. the window --------------------------------------------------------------------------------------------- */
function windows(src) {
  const cache = cacheOf(FORTY());
  // The office holds no `insurance`: its row is the paper's own reading, so this is the window alone, with nothing
  // from Policy.stateOf to cover for it.
  const l = load({ user: office, cache, src });
  const html = l.Buses.render(model(cache, 'office'));
  assert(/Insurance<\/div><div class="sub">N-0 · Expires in 40 days/.test(html), 'Insurance at 40 days is expiring (45): ' + rowOfDiv(html, 'Insurance'));
  ['Fitness', 'PUC', 'Permit', 'Road tax'].forEach((w) => {
    assert(!/Expires in/.test(rowOfDiv(html, w)), w + ' at 40 days stays valid (30)');
  });
  // 31 days is inside Insurance's window, outside the other four.
  const c2 = cacheOf(FORTY().map((d) => Object.assign(d, { expiry: T + 31 * DAY })));
  const html2 = load({ user: office, cache: c2, src }).Buses.render(model(c2, 'office'));
  assert(/Expires in 31 days/.test(rowOfDiv(html2, 'Insurance')) && !/Expires in/.test(rowOfDiv(html2, 'Fitness')), 'the 30-day line still holds for the rest');
  // 46 days is outside both.
  const c3 = cacheOf(FORTY().map((d) => Object.assign(d, { expiry: T + 46 * DAY })));
  assert(!/Expires in/.test(rowOfDiv(load({ user: office, cache: c3, src }).Buses.render(model(c3, 'office')), 'Insurance')), '46 days is not expiring');
}
test('W1 Insurance is expiring inside 45 days, the other four papers inside 30', () => windows());
test('W2 the window is Policy.SOON_DAYS, read from Policy', () => {
  const cache = cacheOf(FORTY());
  const l = load({ user: office, cache });
  assert.strictEqual(l.win.Policy.SOON_DAYS, 45, 'the register\'s constant moved: this check\'s fixture assumes 45');
});
test('W3 without policy.js loaded the window is still 45, not 30', () => {
  const cache = cacheOf(FORTY());
  const html = load({ user: office, cache, policy: false }).Buses.render(model(cache, 'office'));
  assert(/Expires in 40 days/.test(rowOfDiv(html, 'Insurance')), 'a missing Policy fell back to the wrong window');
});
test('W4 MUTANT must fail: Insurance back at 30 days', () => {
  const from = "return typeof n === 'number' && n > 0 ? n : 45;";
  assert.strictEqual(SCREEN.split(from).length, 2, 'mutation target not in buses.js exactly once');
  let red = false;
  try { windows(SCREEN.replace(from, 'return 30;')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with Insurance at 30 days');
});

/* ---- 2. the row agrees with the register ------------------------------------------------------------------------- */
test('S1 for a holder, the Insurance row is Policy.stateOf\'s own reading', () => {
  const cache = cacheOf(FORTY());
  const l = ownerP({ cache });
  const st = l.win.Policy.stateOf(cache.buses[0], cache.policies, T, cache.meta[0]);
  assert.strictEqual(st.state, 'soon');
  const html = l.Buses.render(model(cache, 'owner'));
  assert(new RegExp('Expires in ' + st.days + ' days').test(rowOf(html, 'bsPaperIns')), 'row and register disagree: ' + rowOf(html, 'bsPaperIns'));
});
test('S2 a bus off the road keeps the page\'s own paper reading and no policy-only field is drawn', () => {
  const cache = cacheOf(FORTY(), { policies: [{ id: 'off-' + BUS, kind: 'off', busId: BUS, on: true, reason: 'sold' }] });
  const html = ownerP({ cache }).Buses.render(model(cache, 'owner'));
  assert(/Expires in 40 days/.test(rowOf(html, 'bsPaperIns')), 'off-road is not a row state here');
  assert(!/premium|Premium|insurer|Insurer/.test(html.replace(/Insurance claims/g, '')), 'a policy-only field on the bus page');
});

/* ---- 3. the press -------------------------------------------------------------------------------------------------- */
function hit(act, type) {
  return { target: { closest(sel) { return sel === '[data-act]' ? { getAttribute: (k) => (k === 'data-act' ? act : k === 'data-bs-type' ? type : null) } : null; } },
           preventDefault() {} };
}
function press(src) {
  const cache = cacheOf([{ type: 'Insurance', number: 'N-0', expiry: T + 300 * DAY, photo: '' }, { type: 'Fitness', number: 'F-1', expiry: T + 300 * DAY, photo: '' }]);
  const l = ownerP({ cache, src });
  const h = l.clicks[l.clicks.length - 1];
  h(hit('busPaper', 'bsPaperFit'));
  assert.strictEqual(l.opened.length, 0, 'Fitness opened the policy sheet');
  assert.strictEqual(l.sheets.length, 1, 'Fitness did not open round 9\'s paper sheet');
  h(hit('busPaper', 'bsPaperIns'));
  assert.strictEqual(JSON.stringify(l.opened), JSON.stringify([BUS]), 'Insurance did not open the policy sheet for this bus');
  assert.strictEqual(l.sheets.length, 1, 'Insurance also opened the paper sheet');
  // The row's markup is round 9's, unchanged.
  assert.strictEqual((l.Buses.render(model(cache, 'owner')).match(/data-act="busPaper" data-bs-type="/g) || []).length, 5);
  // A login without `insurance` keeps the paper sheet, and never reaches the policy sheet.
  const o = load({ user: office, cache, src });
  o.clicks[o.clicks.length - 1](hit('busPaper', 'bsPaperIns'));
  assert.strictEqual(o.opened.length, 0, 'a login without `insurance` reached the policy sheet');
  assert.strictEqual(o.sheets.length, 1, 'a login without `insurance` lost the paper sheet');
}
test('P1 Insurance opens the policy sheet for a holder; the other papers and other logins keep the paper sheet', () => press());
test('P2 MUTANT must fail: Insurance opens the paper sheet again', () => {
  const from = 'root.Policy.open(b.id);';
  assert.strictEqual(SCREEN.split(from).length, 2, 'mutation target not in buses.js exactly once');
  let red = false;
  try { press(SCREEN.replace(from, 'void 0;')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the press unwired');
});
test('P3 an office login sees the paper row with no policy fields and no policy store read', () => {
  const cache = cacheOf(FORTY());
  const html = load({ user: office, cache }).Buses.render(model(cache, 'office'));
  assert(/Insurance/.test(html) && !/data-act="busPaper"/.test(html), 'the row is a plain row for the office');
  assert(!/premium|Premium|Policy/.test(html), 'a policy-only field reached the office');
});

/* ---- 4. a PDF is a document, not a picture ------------------------------------------------------------------------ */
function pdf(src) {
  const docs = [{ type: 'Insurance', number: 'N-0', expiry: T + 300 * DAY, photo: 'https://x.example/policy.pdf' }];
  const cache = cacheOf(docs);
  const l = ownerP({ cache, src });
  const sheet = l.Buses.paperSheet(cache.buses[0], 'bsPaperIns');
  assert(/photo-blank/.test(sheet), 'a PDF is not the document tile: ' + sheet.slice(0, 300));
  assert(!/<img/.test(sheet), 'a PDF drawn as an <img>');
  assert(!/<a\b/.test(sheet) && !/href=/.test(sheet), 'a PDF drawn as a link');
  const png = cacheOf([{ type: 'Insurance', number: 'N-0', expiry: T + 300 * DAY, photo: 'https://x.example/p.jpg' }]);
  const pic = ownerP({ cache: png, src }).Buses.paperSheet(png.buses[0], 'bsPaperIns');
  assert(!/photo-blank/.test(pic), 'a picture became a document tile');
}
test('D1 a .pdf paper photo is a document tile: no <img>, no link', () => pdf());
test('D2 MUTANT must fail: the PDF guard dropped', () => {
  const from = 'if (url && isPdfUrl(url)) {';
  assert.strictEqual(SCREEN.split(from).length, 2, 'mutation target not in buses.js exactly once');
  let red = false;
  try { pdf(SCREEN.replace(from, 'if (false) {')); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the PDF guard gone');
});

/* ---- 5. the claims card -------------------------------------------------------------------------------------------- */
function notClaimed(src) {
  const cache = cacheOf([], {
    drivers: [{ id: 'd1', name: 'Ramesh' }],
    incidents: [{ id: 'i-1', type: 'accident', driverId: 'd1', busId: BUS, at: T - 3 * DAY }],
    claims: [{ id: 'cl-i-1', incidentId: 'i-1', busId: BUS, driverId: 'd1', closed: { how: 'notclaimed', at: T - 1 * DAY, why: 'minor' }, updatedAt: T }],
  });
  const html = ownerP({ cache, src }).Buses.render(model(cache, 'owner'));
  const at = html.indexOf('bs-c12');
  assert(at >= 0, 'no claims card');
  const card = html.slice(at);
  assert(/Not claimed/.test(card), 'the not-claimed accident does not say so: ' + card.replace(/<[^>]*>/g, ' ').slice(0, 200));
  assert(!/hours (late|left)/.test(card), 'a closed claim must not say hours are running');
}
test('C1 the claims card says "Not claimed" for a not-claimed accident', () => notClaimed());
test('C2 MUTANT must fail: the notclaimed branch dropped', () => {
  const from = "} else if (st.state === 'notclaimed') {";
  assert.strictEqual(SCREEN.split(from).length, 2, 'mutation target not in buses.js exactly once');
  let red = false;
  try { notClaimed(SCREEN.replace(from, "} else if (st.state === 'nope') {")); } catch (e) { red = true; }
  assert(red, 'the check stayed green with the branch gone');
});

if (fails) { console.log('FAIL ' + fails + ' Insurance-on-Buses check(s) failed'); process.exit(1); }
console.log('PASS Insurance row on the bus page');
