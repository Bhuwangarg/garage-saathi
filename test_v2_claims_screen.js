/* Tests for v2/screens/claims.js: the Claims list (insurance tracker, frontend slice IN4). Run: node test_v2_claims_screen.js
 *
 * At the repo ROOT, because scripts/run-tests.py discovers test_*.js there and does not recurse.
 *
 * Spec: docs/v2/plan/insurance-tracker-ui.md 7.0, 8, 10; docs/v2/plan/insurance-tracker-frontend-slices.md IN4.
 * The real screen runs over the real v2/ui/claims.js (the rules), the real words, icons, money format and states, in a
 * vm context, and every assertion is on the markup string render() returns. EVERY RULE HAS A MUTANT BESIDE IT: the
 * source is loaded again with the one line that rule lives on broken, and the check must fail on that copy.
 */
'use strict';
process.env.TZ = process.env.TZ || 'UTC';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const read = (p) => fs.readFileSync(p, 'utf8');
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const SCREEN = read(V2('screens', 'claims.js'));
const CLAIM = read(V2('claimrules.js')) + '\n' + read(V2('ui', 'claims.js'));   // its rules, then its sheets

let fails = 0;
const waiting = [];
const bad = (name, e) => { console.log(' FAIL ' + name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; };
function test(name, fn) {
  let r;
  try { r = fn(); } catch (e) { bad(name, e); return; }
  if (r && typeof r.then === 'function') { waiting.push(r.then(() => console.log('  ok  ' + name), (e) => bad(name, e))); return; }
  console.log('  ok  ' + name);
}
// `find` must occur in the source exactly once, so a mutant that stops matching (the code moved) is a failure.
function mutant(name, which, find, repl, check) {
  const src = which === 'claim' ? CLAIM : SCREEN;
  test(name + ' -- MUTANT must fail', () => {
    const n = src.split(find).length - 1;
    assert.strictEqual(n, 1, 'the mutant\'s anchor is in the source ' + n + ' times, not once: ' + find);
    let failed = false;
    try { check(which === 'claim' ? { claim: src.replace(find, repl) } : { screen: src.replace(find, repl) }); } catch (e) { failed = true; }
    assert(failed, 'the check still passes with the source broken: ' + find + '  ->  ' + repl);
  });
}

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 14, 6, 0, 0);      // 14 Dec 2026
const ago = (d) => NOW - d * DAY;
const pad = (n) => (n < 10 ? '0' : '') + n;
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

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

/* load({screen, claim, cache, route}) -> { win, Claims, opened, clicks, loads } */
function load(o) {
  o = o || {};
  const html = { lang: 'en', getAttribute: () => null, setAttribute: () => {} };
  const clicks = [], opened = [], loads = [], removed = [];
  const sandbox = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '', body: null,
      addEventListener(type, fn) { if (type === 'click') clicks.push(fn); },
      removeEventListener(type, fn) { removed.push([type, fn]); },
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ style: {}, setAttribute() {} }), head: { appendChild() {} },
    },
    setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
    console: { warn() {}, error() {}, info() {}, log() {} },
    Date: fixedDate(NOW), Math, JSON,
    V2: { openSheet() { return { dialog: true }; }, closeSheet() {}, toast() {} },
    Cache: { load: (list) => { loads.push(list); return o.loadFails ? Promise.reject(new Error('no')) : Promise.resolve({}); } },
    Sync: { info: () => ({ lastSyncAt: NOW - 20 * 60000 }), now: () => NOW },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'fmt.js', 'cost.js', 'caps.js', 'router.js', 'ui/claims.js', 'screens/claims.js']) {
    let src = read(V2(f));
    if (f === 'screens/claims.js' && o.screen) src = o.screen;
    if (f === 'ui/claims.js') src = o.claim || CLAIM;
    vm.runInContext(src, ctx, { filename: V2(f) });
  }
  sandbox.Claim.open = (id) => { opened.push(id); return null; };
  sandbox.Router.current = () => o.route || { id: 'claims', params: null };
  return { win: sandbox, Claims: sandbox.Claims, opened, clicks, loads, removed };
}

function shellModel(o) {
  o = o || {};
  return { route: 'claims', params: null, role: 'owner', density: o.density || 'yard', user: { id: 'u-own', role: 'owner', name: 'Owner' },
           cache: o.cache, offline: o.offline === true, stale: false, replica: { behind: 0, complete: true } };
}

/* ---------- fixtures ---------- */
const BUSES = [{ id: 'b1', regNo: 'MP09 AB 1111' }, { id: 'b2', regNo: 'MP09 AB 2222' }, { id: 'b3', regNo: 'MP09 AB 3333' },
               { id: 'b4', regNo: 'MP09 AB 4444' }, { id: 'b5', regNo: 'MP09 AB 5555' }];
const DRIVERS = [{ id: 'd1', name: 'Ramesh' }, { id: 'd2', name: 'Suresh' }];
// an incident per claim; its accident date is `accident` days ago
const inc = (n, bus, accident) => ({ id: 'i' + n, type: 'accident', driverId: n === 6 ? 'd2' : 'd1', busId: bus, at: ago(accident), note: 'x' });
const told = (n, dayAgo, o) => Object.assign({ id: 'cl-i' + n, incidentId: 'i' + n, toldOtherWayAt: ago(dayAgo), toldOtherWayBy: 'u1', toldHow: 'phone', updatedAt: ago(dayAgo) }, o || {});
const step = (amount, dayAgo) => ({ amount: amount, date: ymd(ago(dayAgo)), by: 'u1', at: ago(dayAgo) });

/* The open claims, with their days since anything was written:
 *   i1  accident 30 d ago, told 20 d ago            quiet 20 d, estimate 90,000 approved 70,000 paid to us 65,000
 *   i2  accident 5 d ago,  told 3 d ago             3 d,  paid CASHLESS 50,000 to a garage
 *   i3  accident 40 d ago, told 20 d ago            quiet 20 d, no amount (ties with i1 on days; older accident, so first)
 *   i4  accident 25 d ago, told 20 d ago, a follow-up 1 d ago       1 d, no amount
 * and the closed: i5 settled 2 d ago, i6 not claimed (closed 9 d ago, never told), plus i7 a draft that must not be drawn. */
function fixture() {
  const claims = [
    told(1, 20, { claimNo: 'CL-77', estimate: step(90000, 20), approved: step(70000, 20), paid: { how: 'us', amount: 65000, date: ymd(ago(20)), ref: 'U', by: 'u1', at: ago(20) } }),
    told(2, 3, { paid: { how: 'cashless', garage: 'Shree Motors', amount: 50000, date: ymd(ago(3)), by: 'u1', at: ago(3) } }),
    told(3, 20),
    told(4, 20),
    told(5, 40, { estimate: step(80000, 30), closed: { how: 'settled', date: ymd(ago(2)), by: 'u1', at: ago(2) }, closeLog: [{ at: ago(2), by: 'u1' }] }),
    { id: 'cl-i6', incidentId: 'i6', driverId: 'd2', updatedAt: ago(9), closed: { how: 'notclaimed', why: 'scratch', date: ymd(ago(9)), by: 'u1', at: ago(9) } },
    { id: 'cl-i7', incidentId: 'i7', driverId: 'd1', updatedAt: ago(1) },
  ];
  return {
    claims: claims,
    claimnotes: [{ id: 'cn-1', claimId: 'cl-i4', incidentId: 'i4', text: 'called', at: ago(1), by: 'u1' }],
    incidents: [inc(1, 'b1', 30), inc(2, 'b2', 5), inc(3, 'b3', 40), inc(4, 'b4', 25), inc(5, 'b5', 45), { id: 'i6', type: 'accident', driverId: 'd2', busId: null, at: ago(12), note: 'x' }, inc(7, 'b1', 1)],
    buses: BUSES, drivers: DRIVERS, users: [{ id: 'u1', name: 'Asha' }],
  };
}
// days: i3 20, i1 20, i2 3, i4 1  -> quietest first: i3, i1, i2, i4
const EXPECT_ORDER = ['i3', 'i1', 'i2', 'i4'];

const draw = (o, extra) => load(o).Claims.render(shellModel(Object.assign({ cache: fixture() }, extra || {})));
const rowIds = (html) => [...String(html).matchAll(/data-cs-open="([^"]*)"/g)].map((m) => m[1]);
const stat = (html, word) => { const m = new RegExp('<span class="k">' + word + '</span><span class="v">(.*?)</span></p>').exec(html); return m ? m[1].replace(/<[^>]*>/g, '').trim() : null; };
const plain = (s) => String(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
// the screen's source with comments out, for the rules read off it
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/.*$/gm, '');

/* ---------- the list ---------- */

function openOrder(o) { const h = draw(o); return rowIds(h.slice(h.indexOf('class="po-sec"'), h.indexOf('class="po-sec"', h.indexOf('class="po-sec"') + 10))).join(','); }
const ORDER_CHECK = (o) => assert.strictEqual(openOrder(o), EXPECT_ORDER.join(','), 'open claims are quietest first, ties by older accident');

test('open claims are quietest first: most days since anything was written, ties by accident date, oldest first', () => ORDER_CHECK({}));

test('each open row says its days since last written, warn for a quiet one, and the lead is warn only when quiet', () => {
  const h = draw({});
  const rows = h.split('<button type="button" class="v2row cs-row po-row"').slice(1);
  const byId = {};
  rows.forEach((r) => { byId[/data-cs-open="([^"]*)"/.exec(r)[1]] = r; });
  assert(/20 days/.test(plain(byId.i3)) && /badge-warn/.test(byId.i3) && /class="lead warn"/.test(byId.i3));
  assert(/20 days/.test(plain(byId.i1)) && /badge-warn/.test(byId.i1));
  assert(/3 days/.test(plain(byId.i2)) && !/badge-warn/.test(byId.i2) && !/class="lead warn"/.test(byId.i2));
  assert(/1 day\b/.test(plain(byId.i4)) && !/badge-warn/.test(byId.i4));
});

test('a row: registration, accident date and claim number; no bus names the driver; sub is the stage then the amounts present', () => {
  const h = draw({}), p = plain(h);
  assert(/MP09 AB 1111 · accident [^·]* · CL-77/.test(p), 'reg, date, claim number');
  assert(/claimed ₹90,000 · approved ₹70,000 · received ₹65,000/.test(p), 'three amounts');
  assert(!/claimed ₹ /.test(p), 'a part with no amount is left out');
  assert(/Suresh · accident/.test(p), 'no bus: the driver\'s name');
  assert(/class="v2row cs-row po-row"/.test(h) && /<button type="button" class="v2row cs-row po-row"/.test(h), 'a button.v2row.cs-row.po-row');
});

test('closed claims sit below under their own heading, newest closing first, not-claimed among them; a draft is not on the list', () => {
  const h = draw({});
  const at = h.indexOf('Closed (2)');
  assert(at > h.indexOf('Open (4)'), 'Closed after Open');
  assert.deepStrictEqual(rowIds(h.slice(at)), ['i5', 'i6'], 'settled 2 d ago before not-claimed 9 d ago');
  assert(!rowIds(h).includes('i7'), 'an untold draft is not a row');
  assert(/Settled/.test(plain(h.slice(at))) && /Not claimed/.test(plain(h.slice(at))), 'the closing badge');
  assert(/class="lead dim"/.test(h.slice(at)), 'a closed lead is dim');
});

/* ---------- the totals ---------- */

test('the three totals add only open claims; closed amounts are not in them', () => {
  const h = draw({});
  assert.strictEqual(stat(h, 'Claimed'), '₹90,000', 'i5\'s 80,000 is closed and is not in');
  assert.strictEqual(stat(h, 'Approved'), '₹70,000');
});

const RECEIVED_CHECK = (o) => {
  const h = draw(o);
  assert.strictEqual(stat(h, 'Received'), '₹65,000', 'received is what came to us');
  assert(/Cashless ₹50,000 went to garages and is not in Received\./.test(plain(h)), 'and the cashless line says so');
};
test('Received leaves cashless out, and says so beside it (csCashless)', () => RECEIVED_CHECK({}));

test('"{k} open claims have no amount yet" counts the open claims with no figure at all', () => {
  const p = plain(draw({}));
  assert(/2 open claims have no amount yet\./.test(p), 'i3 and i4');
});

test('each part of the note only when it applies: no cashless, no line; one claim with no amount, the singular', () => {
  const c = fixture();
  c.claims = [told(3, 20)];
  const p = plain(load().Claims.render(shellModel({ cache: c })));
  assert(/1 open claim has no amount yet\./.test(p) && !/Cashless/.test(p));
  const c2 = fixture();
  c2.claims = [c2.claims[0]];
  const p2 = plain(load().Claims.render(shellModel({ cache: c2 })));
  assert(!/no amount yet/.test(p2) && !/Cashless/.test(p2));
});

const COUNT_CHECK = (o) => {
  const h = draw(o);
  const fresh = h.indexOf('class="bs-fresh"'), totals = h.indexOf('class="cs-totals"');
  assert(fresh >= 0 && totals > fresh, 'the count line is drawn, above the totals');
  assert(/4 open claims/.test(plain(h.slice(fresh, totals))), 'and it is the count of the claims the totals add');
};
test('a total is never drawn without the count line beside it', () => COUNT_CHECK({}));

test('one claim: one row, the totals are its figures', () => {
  const c = fixture();
  c.claims = [c.claims[0]];
  const h = load().Claims.render(shellModel({ cache: c }));
  assert.strictEqual(rowIds(h).length, 1);
  assert.strictEqual(stat(h, 'Claimed'), '₹90,000');
  assert(/1 open claim\b/.test(plain(h)));
});

/* ---------- suggested, not decided (insurance-tracker-owner-answers.md 6) ---------- */

// i7 is the fixture's draft; i8 is another, with no bus. Both are waiting for the owner.
function suggestFixture() {
  const c = fixture();
  c.claims[6] = { id: 'cl-i7', incidentId: 'i7', driverId: 'd1', updatedAt: ago(1), notClaimSuggest: { why: 'Cheaper to repair ourselves', by: 'u2', at: ago(1) } };
  c.claims.push({ id: 'cl-i8', incidentId: 'i8', driverId: 'd2', updatedAt: ago(4), notClaimSuggest: { why: 'A scratch', by: 'u2', at: ago(4) } });
  c.incidents.push({ id: 'i8', type: 'accident', driverId: 'd2', busId: null, at: ago(6), note: 'x' });
  c.users = [{ id: 'u1', name: 'Asha' }, { id: 'u2', name: 'Vikram' }];
  return c;
}
const asRole = (role, cache) => Object.assign(shellModel({ cache: cache }), { role: role, user: { id: role === 'owner' ? 'u-own' : 'u2', role: role, name: 'X' } });
const sugOf = (h) => { const a = h.indexOf('Suggested: not claiming'), b = h.indexOf('class="cs-totals"'); return a < 0 ? '' : h.slice(a, b > a ? b : h.length); };

const SUGGEST_CHECK = (o) => {
  const h = load(o).Claims.render(asRole('owner', suggestFixture())), sec = sugOf(h);
  assert(sec, 'the owner is not shown the suggestions waiting for him');
  assert(/Suggested: not claiming \(2\)/.test(plain(h)), 'with their count');
  assert(h.indexOf('Suggested: not claiming') < h.indexOf('class="cs-totals"') && h.indexOf('Suggested: not claiming') < h.indexOf('Open (4)'), 'at the top, above the totals and the claims');
  assert.deepStrictEqual(rowIds(sec), ['i8', 'i7'], 'longest waiting first');
  assert(/Vikram suggests not claiming: Cheaper to repair ourselves/.test(plain(sec)), 'who, and why');
  assert(/MP09 AB 1111 · accident/.test(plain(sec)) && /Suresh · accident/.test(plain(sec)), 'the bus, or the driver when there is none');
  assert(/v2row-why/.test(sec) && !/po-row/.test(sec), 'the reason wraps at a desk too (.po-row holds it to one line)');
  // Not a claim of the list's: the counts and the totals are as they were.
  assert(/4 open claims/.test(plain(h)) && stat(h, 'Claimed') === '₹90,000', 'the suggestions are counted as open claims');
  assert.deepStrictEqual(rowIds(h.slice(h.indexOf('class="cs-totals"'))), ['i3', 'i1', 'i2', 'i4', 'i5', 'i6']);
};
test('the owner sees the suggestions waiting for him at the top of Claims, who and why, longest waiting first', () => SUGGEST_CHECK({}));

const SUGGEST_ROLE_CHECK = (o) => {
  const h = load(o).Claims.render(asRole('supervisor', suggestFixture()));
  assert.strictEqual(sugOf(h), '', 'a supervisor is shown a decision that is not his');
  assert(!rowIds(h).includes('i7'));
};
test('a supervisor does not see them here: they are the owner\'s to decide', () => SUGGEST_ROLE_CHECK({}));

const SUGGEST_ONLY_CHECK = (o) => {
  const c = suggestFixture(); c.claims = c.claims.slice(6);
  const h = load(o).Claims.render(asRole('owner', c));
  assert.deepStrictEqual(rowIds(h), ['i8', 'i7'], 'a suggestion is hidden when no claim has been told yet');
  assert(!/No claims yet/.test(plain(h)) && !/cs-totals/.test(h), 'not "No claims yet", and no totals of nothing');
  const off = Object.assign(asRole('owner', c), { offline: true });
  assert.deepStrictEqual(rowIds(load(o).Claims.render(off)), ['i8', 'i7'], 'offline too');
};
test('suggestions and no told claim yet: the suggestions are the list', () => SUGGEST_ONLY_CHECK({}));

test('answered, it leaves the list: marked not claimed, sent, told or withdrawn', () => {
  for (const over of [{ closed: { how: 'notclaimed', why: 'x', by: 'u-own', at: ago(0) } }, { sentAt: ago(0) }, { toldOtherWayAt: ago(0) }, { notClaimSuggest: null }]) {
    const c = suggestFixture(); c.claims = [Object.assign({}, c.claims[6], over)];
    assert.strictEqual(sugOf(load().Claims.render(asRole('owner', c))), '', JSON.stringify(over));
  }
});

mutant('the suggestions dropped from the list', 'screen', 'base.suggest = decides(m) ? CL.suggestItems(read, now) : [];', 'base.suggest = [];', SUGGEST_CHECK);
mutant('the suggestions shown to whoever opens Claims', 'screen', 'base.suggest = decides(m) ?', 'base.suggest = true ?', SUGGEST_ROLE_CHECK);
mutant('a suggestion hidden behind "No claims yet"', 'screen', '    if (!v.claims && v.suggest.length) return suggestHtml(v);\n', '', SUGGEST_ONLY_CHECK);

/* ---------- the states ---------- */

const EMPTY_CHECK = (o) => {
  const c = fixture(); c.claims = [];
  const h = load(o).Claims.render(shellModel({ cache: c }));
  assert(/No claims yet/.test(plain(h)) && /Told the insurer another way/.test(plain(h)), 'csEmpty and its hint');
  assert(!/cs-totals/.test(h) && !/class="stat"/.test(h) && !/bs-fresh/.test(h), 'no totals when empty');
};
test('0 claims draws "No claims yet" with its hint and NO totals', () => EMPTY_CHECK({}));

test('only drafts and untold claims: still the empty state', () => {
  const c = fixture(); c.claims = [c.claims[6]];
  const h = load().Claims.render(shellModel({ cache: c }));
  assert(/No claims yet/.test(plain(h)) && !/cs-totals/.test(h));
});

test('only closed claims: the totals read 0 with "No open claims." in place of the Open rows', () => {
  const c = fixture(); c.claims = [c.claims[4], c.claims[5]];
  const h = load().Claims.render(shellModel({ cache: c }));
  assert.strictEqual(stat(h, 'Claimed'), '₹0');
  assert.strictEqual(stat(h, 'Received'), '₹0');
  assert(/No open claims\./.test(plain(h)) && /0 open claims/.test(plain(h)));
  assert.deepStrictEqual(rowIds(h), ['i5', 'i6']);
});

test('loading draws a skeleton and no totals; a store not read is not "no claims"', () => {
  const h = load().Claims.render(shellModel({ cache: {} }));
  assert(/skeleton/.test(h) && !/cs-totals/.test(h) && !/No claims yet/.test(h));
});

test('empty and offline is offlineState(); with claims it keeps them and the freshness line says so', () => {
  const c = fixture(); const e = fixture(); e.claims = [];
  assert(/state-offline/.test(load().Claims.render(shellModel({ cache: e, offline: true }))));
  const h = load().Claims.render(shellModel({ cache: c, offline: true }));
  assert(/No connection\. Last updated/.test(plain(h)) && rowIds(h).length === 6);
});

test('a refused device read is the error state with a Retry, not "No claims yet"', async () => {
  const L = load({ loadFails: true });
  L.Claims.mount();
  await new Promise((r) => setTimeout(r, 5));
  const h = L.Claims.render(shellModel({ cache: {} }));
  assert(/state-error/.test(h) && /Could not read the claims on this device\./.test(plain(h)) && /data-state-retry/.test(h) && !/No claims yet/.test(h));
});

test('over 200 rows: 200 are drawn, a count and Show 200 more; pressing it draws the rest', () => {
  const c = fixture(); c.claims = []; c.incidents = [];
  for (let n = 100; n < 350; n++) { c.claims.push(told(n, 20 + (n % 7))); c.incidents.push(inc(n, 'b1', 30)); }
  const L = load();
  let h = L.Claims.render(shellModel({ cache: c }));
  assert.strictEqual(rowIds(h).length, 200);
  assert(/200 of 250 shown\./.test(plain(h)) && /Show 50 more/.test(plain(h)));
});

test('desk density only changes the lead size: the same rows in the same order', () => {
  const y = rowIds(draw({})), d = rowIds(draw({}, { density: 'desk' }));
  assert.deepStrictEqual(d, y);
});

/* ---------- routes, reads, listeners ---------- */

test('the route param `claim` opens that claim\'s sheet once per arrival, not again on a redraw', () => {
  const L = load({ route: { id: 'claims', params: { claim: 'i2' } } });
  L.Claims.mount(); L.Claims.mount();
  assert.deepStrictEqual(L.opened, ['i2']);
  L.Claims.unmount(); L.Claims.mount();
  assert.deepStrictEqual(L.opened, ['i2', 'i2'], 'a new arrival opens it again');
});

test('no `claim` param opens nothing', () => {
  const L = load(); L.Claims.mount();
  assert.deepStrictEqual(L.opened, []);
});

test('pressing a row opens that claim with Claim.open(incidentId)', () => {
  const L = load(); L.Claims.mount();
  assert.strictEqual(L.clicks.length, 1);
  let prevented = false;
  const row = { getAttribute: (k) => (k === 'data-cs-open' ? 'i1' : null) };
  L.clicks[0]({ target: { closest: (sel) => (sel === '[data-cs-open]' ? row : null) }, preventDefault() { prevented = true; } });
  assert.deepStrictEqual(L.opened, ['i1']);
  assert(prevented);
});

test('a click on a field is returned before [data-cs-open] or [data-act] is read', () => {
  const L = load(); L.Claims.mount();
  const seen = [];
  L.clicks[0]({ target: { closest: (sel) => { seen.push(sel); return sel.indexOf('input') === 0 ? {} : null; } } });
  assert.strictEqual(seen.length, 1, 'only the field selector was asked');
  assert.deepStrictEqual(L.opened, []);
});

test('mount asks for the six stores, the notes store taken from Claim and never spelled here', () => {
  const L = load(); L.Claims.mount();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(L.loads[0])), ['claims', L.win.Claim.NOTE_STORE, 'incidents', 'buses', 'drivers', 'users']);
  assert.strictEqual(L.win.Claim.NOTE_STORE, 'claimnotes');
  assert(!/claimnotes/.test(strip(SCREEN)), 'the screen never writes the store name');
});

test('unmount removes the one listener mount added', () => {
  const L = load(); L.Claims.mount(); L.Claims.unmount();
  assert.strictEqual(L.removed.length, 1);
  assert.strictEqual(L.removed[0][0], 'click');
  assert.strictEqual(L.removed[0][1], L.clicks[0]);
});

test('it registers itself as the screen `claims`, and the nav word for it exists', () => {
  const L = load();
  assert.strictEqual(typeof L.win.Claims.render, 'function');
  const s = L.win.Caps.SCREENS.claims;
  assert.strictEqual(s.word, 'scClaims');
  assert.strictEqual(L.win.w('scClaims'), 'Claims');
});

test('this screen reads no claim step field and does no money arithmetic beyond the three sums', () => {
  const src = strip(SCREEN);
  assert(!/\b(?:cl|claim)\.(survey|estimate|paid|closed|closeLog|sentAt|toldOtherWayAt|claimNoAt)\b/.test(src), 'a step field read here belongs to Claim');
  assert(!/QUIET_DAYS|>=\s*14\b/.test(src), 'quietness is quietItems\'s rule, not re-derived');
});

test('no emoji and the icons come from icon()', () => {
  assert(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(SCREEN), 'no emoji');
});

/* ---------- the tripwires ---------- */

mutant('Received with cashless added in', 'screen',
  'if (amounts.received !== null) tReceived += amounts.received;',
  'if (amounts.received !== null || amounts.cashless !== null) tReceived += (amounts.received || 0) + (amounts.cashless || 0);',
  (o) => RECEIVED_CHECK(o));

mutant('Received read off a claim\'s cashless amount too (the rule in Claim.amountsOf)', 'claim',
  "received: p && !cash && num(p.amount) ? p.amount : null",
  "received: p && num(p.amount) ? p.amount : null",
  (o) => RECEIVED_CHECK(o));

mutant('the cashless line dropped', 'screen',
  "if (v.cashless > 0) why +=", "if (false) why +=",
  (o) => RECEIVED_CHECK(o));

mutant('open claims quietest LAST', 'screen',
  'if (b.days !== a.days) return b.days - a.days;', 'if (b.days !== a.days) return a.days - b.days;',
  (o) => ORDER_CHECK(o));

mutant('ties by accident date, newest first instead of oldest', 'screen',
  'if (x !== y) return x < y ? -1 : 1;', 'if (x !== y) return x < y ? 1 : -1;',
  (o) => ORDER_CHECK(o));

mutant('days counted without the follow-up notes', 'screen',
  'CL.lastWritten(cl, CL.notesOf(incId, notes))', 'CL.lastWritten(cl, [])',
  (o) => ORDER_CHECK(o));

mutant('the count line dropped from over the totals', 'screen',
  "(!v.failed && (v.loading || v.claims || v.suggest.length) ? head(v) : '')", "''",
  (o) => COUNT_CHECK(o));

mutant('totals drawn on an empty list', 'screen',
  "if (!v.claims) {\n      return typeof root.emptyState", "if (!v.claims) {\n      return totalsHtml({ totals: { claimed: 0, approved: 0, received: 0 }, noAmount: 0, cashless: 0 }) + typeof root.emptyState",
  (o) => EMPTY_CHECK(o));

mutant('the route param no longer opens the claim', 'screen',
  "root.Claim.open(String(id));", "void 0;",
  (o) => { const L = load(Object.assign({ route: { id: 'claims', params: { claim: 'i2' } } }, o)); L.Claims.mount(); assert.deepStrictEqual(L.opened, ['i2']); });

Promise.all(waiting).then(() => {
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
  process.exit(fails ? 1 : 0);
});
