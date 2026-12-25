/* Garage Saathi v2 -- the one type-to-search picker (v2/ui/picker.js), round 3 item 3. Run: node test_v2_picker.js
 *
 * The rules, each a check that goes red when the rule is broken (docs/v2/plan/round3-daily-work-ui.md section 1):
 *   1. it opens with nothing chosen;
 *   2. typing redraws the list under the box and NOTHING ELSE -- the box with the cursor is never replaced, re-created
 *      or given a value (audit D3/D4: the old box lost its cursor after one letter);
 *   3. the catalogue's matching rule: case-insensitive substring over the label and `find`, no stemming;
 *   4. at most 20 rows, with how many matched; "Nothing matched" when nothing does;
 *   5. a press on a row chooses it (data-value, the chosen row, a picker-change event); Change clears it;
 *   6. Enter chooses the only match and never submits; with several matches it chooses nothing;
 *   7. 2,401 parts filtered per key inside a budget measured here.
 * In node, against the real file, in a stub window. That the cursor really stays in a real browser while a person
 * types is test_v2_daily_work_browser.js's (ten letters, one every 2 s).
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const V2 = (...p) => path.join(ROOT, 'v2', ...p);
const read = (p) => fs.readFileSync(p, 'utf8');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

/* A stub window holding the real ui/icons.js, ui/words.js and ui/picker.js. The document records its listeners by
 * type, so a check can drive them the way the browser does. */
function load(src) {
  const listeners = { input: [], click: [], keydown: [] };
  const events = [];
  const sandbox = {
    console, Object, Array, String, Number, Math, JSON, Date,
    navigator: { onLine: true, language: 'en' },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      documentElement: { lang: 'en', getAttribute: () => null, setAttribute: () => {} },
      addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener: () => {},
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, appendChild() {} }),
    },
    CustomEvent: function (type, init) { this.type = type; this.detail = init && init.detail; this.bubbles = !!(init && init.bubbles); },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read(V2('ui', 'icons.js')), ctx, { filename: 'icons.js' });
  vm.runInContext(read(V2('ui', 'words.js')), ctx, { filename: 'words.js' });
  vm.runInContext(src || read(V2('ui', 'picker.js')), ctx, { filename: 'picker.js' });
  return { win: sandbox, P: sandbox.Picker, listeners, events };
}

const PARTS = [];
const NAMES = ['Fuel filter', 'Oil filter', 'Air filter', 'Brake pad', 'FULE FILTER', 'Clutch plate', 'Fan belt'];
for (let n = 1; n <= 2401; n++) {
  const nm = NAMES[(n - 1) % NAMES.length];
  PARTS.push({ id: 'p' + n, label: nm + ' ' + String(n).padStart(4, '0'), find: 'PN-' + n, sub: 'PN-' + n + ' · 6 pc in stock' });
}

/* A picker on a fake page: the root, its list and its box, each recording what is written to it. */
function page(l, name) {
  const writes = { list: 0, box: [] };
  const list = { _html: '' };
  Object.defineProperty(list, 'innerHTML', { get: () => list._html, set: (v) => { writes.list++; list._html = String(v); } });
  const root = {
    attrs: { 'data-picker': name, 'data-value': '', 'data-max': '20' }, _html: '', dispatched: [],
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    querySelector(sel) { return sel === '[data-pk-list]' ? list : sel === '[data-pk-q]' ? box : sel === '[data-pk-change]' ? { focus() {} } : null; },
    querySelectorAll(sel) { return sel === '[data-pk-id]' ? rowsOf(list._html) : []; },
    dispatchEvent(e) { this.dispatched.push(e); return true; },
  };
  Object.defineProperty(root, 'innerHTML', { get: () => root._html, set: (v) => { root._html = String(v); } });
  /* THE BOX. Anything that writes to it -- its value, its markup, replacing it -- is recorded: rule 2 is that the
   * picker never does. */
  const box = new Proxy({ value: '', focus() {} }, {
    set(t, k, v) { writes.box.push(String(k)); t[k] = v; return true; },
    get(t, k) {
      if (k === 'hasAttribute') return (a) => a === 'data-pk-q';
      if (k === 'closest') return (sel) => (sel === '[data-picker]' ? root : null);
      if (k === 'getAttribute') return () => null;
      return t[k];
    },
  });
  function rowsOf(html) {
    const out = [];
    const re = /data-pk-id="([^"]+)"/g; let m;
    while ((m = re.exec(html))) { const id = m[1]; out.push({ getAttribute: (a) => (a === 'data-pk-id' ? id : null), focus() {}, id }); }
    return out;
  }
  const typeInto = (text) => { box.value = text; writes.box.length = 0; l.listeners.input.forEach((fn) => fn({ target: box })); };
  const rowTarget = (id) => ({ closest: (sel) => (sel === '[data-pk-id]' ? { getAttribute: () => id, closest: (s) => (s === '[data-picker]' ? root : null) } : sel === '[data-picker]' ? root : null) });
  return { root, list, box, writes, typeInto, rowTarget };
}

/* ===================================================================================================== */

test('it opens with nothing chosen: no value, no chosen row, the hint and no rows', () => {
  const { P } = load();
  P.source('t', PARTS);
  const h = P.html({ name: 't', label: 'Search a part' });
  assert(/data-value=""/.test(h), 'the picker opened with a value');
  assert(!/pk-chosen/.test(h), 'the picker opened with a part chosen');
  assert(!/data-pk-id=/.test(h), 'the picker drew rows before anything was typed');
  assert(/Type a few letters of the name or the number\./.test(h), 'the empty picker does not say what to do');
  assert(/<input class="field" type="search" autocomplete="off"[^>]*data-pk-q/.test(h), 'the box is not a plain search field');
});

test('typing redraws the list under the box and nothing else: the box is never written to', () => {
  const l = load();
  l.P.source('t', PARTS);
  const pg = page(l, 't');
  for (const q of ['o', 'oi', 'oil', 'oil f', 'oil filter 01']) {
    pg.typeInto(q);
    assert.deepStrictEqual(pg.writes.box, [], 'typing "' + q + '" wrote to the box: ' + pg.writes.box.join(','));
  }
  assert.strictEqual(pg.writes.list, 5, 'the list was drawn ' + pg.writes.list + ' times for 5 keys');
  assert(/Oil filter 01\d\d/.test(pg.list.innerHTML) && !/Fuel filter/.test(pg.list.innerHTML), 'the list does not follow the box: ' + pg.list.innerHTML.slice(0, 200));
  assert.strictEqual(pg.root.innerHTML, '', 'typing redrew the whole picker, the box with it');
});

test('the catalogue\'s matching rule: substring over the label and the part number, case ignored, no guessing', () => {
  const { P } = load();
  assert(P.match({ label: 'Oil filter 0002', find: 'PN-2' }, 'OIL FIL'), 'case was not ignored');
  assert(P.match({ label: 'Oil filter 0002', find: 'PN-2' }, 'pn-2'), 'the part number is not searched');
  assert(P.match({ label: 'Oil filter 0002', find: 'PN-2' }, 'ter 00'), 'a substring in the middle did not match');
  assert(!P.match({ label: 'FULE FILTER 0005', find: '' }, 'fuel'), '"fuel" matched FULE FILTER: a guess is a wrong part issued');
  assert(!P.match({ label: 'Oil filter', find: '' }, 'oilfilter'), 'the matching closed a space it was not asked to');
});

test('at most 20 rows, with how many matched; "Nothing matched" when nothing does', () => {
  const { P } = load();
  P.source('t', PARTS);
  const many = P.listHtml('t', 'filter', 20);
  assert.strictEqual((many.match(/data-pk-id=/g) || []).length, 20, 'more or fewer than 20 rows were drawn');
  assert(/20 of 1372 shown\. Type more to narrow\./.test(many), 'what was left out is not said: ' + (/pk-hint">([^<]*)/.exec(many) || [])[1]);
  const none = P.listHtml('t', 'zzzz', 20);
  assert(/Nothing matched “zzzz”/.test(none) && !/data-pk-id=/.test(none), 'no match is not said');
  const esc = P.listHtml('t', '<b>', 20);
  assert(!/<b>/.test(esc.replace(/&lt;b&gt;/g, '')), 'the query reached the markup unescaped');
});

test('in name order, the whole name typed first, then the names begun with it, even behind more than 20 matches', () => {
  const { P } = load();
  // Stored in the order a database keyed by id gives (p1, p10, p100, ...): the plain name is NOT among the first 20.
  const stored = [];
  for (let n = 1; n <= 40; n++) stored.push({ id: 'p' + (100 + n), label: 'Oil Filter (rear) — Bus ' + n, find: '' });
  stored.push({ id: 'p3', label: 'Oil Filter', find: 'FLT-OIL-9' });
  stored.push({ id: 'p9', label: 'Engine Oil Filter housing', find: '' });
  P.source('o', stored);
  const html = P.listHtml('o', 'oil filter', 20);
  const ids = (html.match(/data-pk-id="([^"]+)"/g) || []).map((m) => m.slice(12, -1));
  assert.strictEqual(ids[0], 'p3', 'the part whose whole name was typed is not first: ' + ids.slice(0, 3).join(', '));
  assert.strictEqual(ids.indexOf('p9'), -1, 'a name that only contains the words came before names that begin with them');
  assert(/Bus 1\b/.test(html) && /20 of 42 shown/.test(html), 'the names begun with the words are not in name order, or the count is wrong');
  const again = P.listHtml('o', 'housing', 20);
  assert(/data-pk-id="p9"/.test(again), 'a name containing the words was not found at all');
});

test('a press on a row chooses it: the value, the chosen row with Change, and one picker-change event', () => {
  const l = load();
  l.P.source('t', PARTS);
  const pg = page(l, 't');
  pg.typeInto('oil filter 0002');
  l.listeners.click.forEach((fn) => fn({ target: pg.rowTarget('p2'), preventDefault() {} }));
  assert.strictEqual(pg.root.getAttribute('data-value'), 'p2', 'the row was not chosen');
  assert(/pk-chosen/.test(pg.root.innerHTML) && /Oil filter 0002/.test(pg.root.innerHTML) && /data-pk-change/.test(pg.root.innerHTML), 'the chosen row is not drawn');
  assert.strictEqual(pg.root.dispatched.length, 1, 'picker-change was sent ' + pg.root.dispatched.length + ' times');
  assert.strictEqual(pg.root.dispatched[0].type, 'picker-change');
  assert.strictEqual(pg.root.dispatched[0].detail.id, 'p2');
  // Change clears it and gives the box back.
  l.listeners.click.forEach((fn) => fn({ target: { closest: (sel) => (sel === '[data-pk-change]' ? {} : sel === '[data-picker]' ? pg.root : null) }, preventDefault() {} }));
  assert.strictEqual(pg.root.getAttribute('data-value'), '', 'Change did not clear the choice');
  assert(/data-pk-q/.test(pg.root.innerHTML) && !/pk-chosen/.test(pg.root.innerHTML), 'Change did not give the box back');
  assert.strictEqual(pg.root.dispatched[1].detail.id, '', 'Change was not announced');
});

test('Enter chooses the only match and never submits; with several matches it chooses nothing', () => {
  const l = load();
  l.P.source('t', PARTS);
  const pg = page(l, 't');
  pg.typeInto('oil filter 0002');
  let prevented = 0;
  l.listeners.keydown.forEach((fn) => fn({ key: 'Enter', target: pg.box, preventDefault() { prevented++; } }));
  assert.strictEqual(prevented, 1, 'Enter in the box was not kept from submitting');
  assert.strictEqual(pg.root.getAttribute('data-value'), 'p2', 'Enter did not choose the only match');
  const pg2 = page(l, 't');
  pg2.typeInto('filter');
  l.listeners.keydown.forEach((fn) => fn({ key: 'Enter', target: pg2.box, preventDefault() {} }));
  assert.strictEqual(pg2.root.getAttribute('data-value'), '', 'Enter chose one of several matches');
});

test('every word the picker draws has its Hindi', () => {
  const src = read(V2('ui', 'picker.js'));
  const table = src.slice(src.indexOf('W.register({'), src.indexOf('});', src.indexOf('W.register({')));
  const ids = table.match(/\n\s+(pk[A-Za-z]+):/g) || [];
  assert(ids.length >= 6, 'the table is not where it was looked for');
  const noHi = table.split('\n').filter((ln) => /^\s+pk[A-Za-z]+:/.test(ln) && /hi: ''/.test(ln));
  assert.deepStrictEqual(noHi, [], 'a picker word has no Hindi');
});

test('2,401 parts filtered and drawn per key inside the budget, measured here', () => {
  const { P } = load();
  P.source('t', PARTS);
  const queries = ['o', 'oi', 'oil', 'oil ', 'oil f', 'oil fi', 'oil fil', 'oil filt', 'oil filte', 'oil filter'];
  /* The fastest run of a query says what a key costs. A machine busy with other suites makes a run longer: a median of 12.4 ms
     once, beside seven others on GitHub, where a run takes 0.7 ms alone and 1.2 with nothing compiled. So while a query has no run
     inside the budget more are made, for 5 s. Ten times what this takes still leaves a key's work far under a 100 ms frame budget
     on an office PC. */
  const best = queries.map(() => Infinity), end = Date.now() + 5000;
  let runs = 0;
  while (runs < 5 || (Math.max(...best) >= 10 && Date.now() < end)) {
    queries.forEach((q, i) => { const t0 = process.hrtime.bigint(); P.listHtml('t', q, 20); best[i] = Math.min(best[i], Number(process.hrtime.bigint() - t0) / 1e6); });
    runs++;
  }
  const cost = Math.max(...best);
  console.log('        measured: ' + cost.toFixed(2) + ' ms for the dearest of ' + queries.length + ' keys over 2,401 parts, the fastest of ' + runs + ' runs each (node, not a Core 2 Duo)');
  assert(cost < 10, 'a key costs ' + cost.toFixed(2) + ' ms over 2,401 parts, the fastest of ' + runs + ' runs');
});

/* ---- every rule broken once: each mutant must turn a check above red ---- */
const MUTANTS = [
  ['the picker opens with the first row chosen', (s) => s.replace("var chosen = o.value != null && String(o.value) !== '' ? find(name, o.value) : null;", 'var chosen = itemsOf(name)[0] || null;')],
  ['typing redraws the whole picker, the box with it', (s) => s.replace("list.innerHTML = listHtml(root.getAttribute('data-picker'), t.value, root.getAttribute('data-max'));", "root.innerHTML = findHtml(root.getAttribute('data-picker'), optsOf(root)); t.value = t.value;")],
  ['the part number is not searched', (s) => s.replace("return more !== '' && more.indexOf(needle) >= 0;", 'return false;')],
  ['the cap is gone', (s) => s.replace('var cap = Number(max) > 0 ? Math.floor(Number(max)) : MAX;', 'var cap = 100000;')],
  ['a choice is not announced', (s) => s.replace('    announce(root, String(it.id));\n', '')],
  ['the matches are listed in storage order again', (s) => s.replace('var ranked = exact.concat(starts, rest);', 'var ranked = list.filter(function (x) { return match(x, query); });')],
  ['Enter submits the form', (s) => s.replace("    if (ev.key === 'Enter') {\n      if (ev.preventDefault) ev.preventDefault();", "    if (ev.key === 'Enter') {")],
];

async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); } catch (e) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e.message).split('\n').join('\n        ')); }
  }
  const SRC = read(V2('ui', 'picker.js'));
  for (const [name, patch] of MUTANTS) {
    const bad = patch(SRC);
    if (bad === SRC) { fails++; console.log(' FAIL MUTANT ' + name + ': the patch did not apply, so it proves nothing'); continue; }
    const realRead = read;
    let red = 0;
    for (const t of QUEUE) {
      if (/2,401|Hindi/.test(t.name)) continue;
      const fn = t.fn.toString();
      try {
        // The check, run against the patched file in a fresh window.
        await (new Function('load', 'PARTS', 'page', 'assert', 'return (' + fn + ')();'))(
          (src) => load(src || bad), PARTS, page, assert);
      } catch (e) { red++; }
    }
    void realRead;
    if (red) console.log('  ok  MUTANT must fail: ' + name + ' (' + red + ' red)');
    else { fails++; console.log(' FAIL MUTANT ' + name + ': no check went red'); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exitCode = fails ? 1 : 0;
}
runAll();
