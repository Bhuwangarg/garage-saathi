/* Tests for the oc- classes and the folder icon (old-claims-in-app-ui.md 1.2, 1.4, 4).
 * Run: node test_next_oc_look.js   (plain node; exits non-zero on any failure)
 *
 * The import sheet and the claims sheet are written against these exact class names, so the names are pinned; and
 * the motion budget is pinned too: only the Done arrival and the count chevron move, everything else is still. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const css = fs.readFileSync(path.join(NEXT, 'sheets', 'insurance.css'), 'utf8');
const tokens = fs.readFileSync(path.join(NEXT, 'tokens.css'), 'utf8');
const Icon = require(path.join(NEXT, 'icons.js'));

const START = css.indexOf('/* Old claims brought in');
const oc = START >= 0 ? css.slice(START) : '';
const before = css.slice(0, Math.max(START, 0));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('the oc- block is appended after the last existing rule, with every spec selector', () => {
  assert.ok(START > 0, 'oc- block comment missing');
  assert.ok(/:lang\(hi\) \.in-count-l/.test(before), 'existing rules must come before the oc- block');
  assert.ok(!/\.oc-/.test(strip(before)), 'no oc- rule above the block');
  [
    '.oc-l {', '.oc-l + .oc-l {', '.oc-counts > details:not(:last-child) {', '.oc-sum {', '.oc-sum::-webkit-details-marker {',
    '.oc-sum .k-chev {', 'details[open] > .oc-sum .k-chev {', '.oc-sum[aria-disabled="true"] {', '.oc-list {',
    '.oc-list .k-row {', '.oc-list .k-row::after {', '.oc-why {', '.oc-cut {', '.oc-link {', '.oc-link .k-row-title {',
    '.oc-arrive {', '@keyframes oc-arrive {', '@keyframes oc-fade {', '@media (prefers-reduced-motion: reduce) {',
    ':lang(hi) .oc-l {', ':lang(hi) .oc-cut {'
  ].forEach((sel) => assert.ok(oc.indexOf(sel) >= 0, 'missing ' + sel));
});

// split the oc- block into top-level rules: [{sel, body}]
function rules(text) {
  const out = []; let i = 0;
  text = strip(text);
  while (i < text.length) {
    const o = text.indexOf('{', i); if (o < 0) break;
    let depth = 1, j = o + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    out.push({ sel: text.slice(i, o).trim(), body: text.slice(o + 1, j - 1) });
    i = j;
  }
  return out;
}

test('motion: only the chevron transition and the arrival animation, keyframes touch opacity and transform only', () => {
  const rs = rules(oc);
  const moving = [];
  rs.forEach((r) => {
    if (/^@keyframes/.test(r.sel)) {
      const props = (r.body.match(/[a-z-]+(?=\s*:)/g) || []);
      props.forEach((p) => assert.ok(p === 'opacity' || p === 'transform', r.sel + ' touches ' + p));
      assert.ok(props.length, r.sel + ' empty');
      return;
    }
    if (/^@media/.test(r.sel)) return;
    if (/(^|[;\s])(transition|animation)[a-z-]*\s*:/.test(r.body)) moving.push(r.sel);
  });
  assert.deepStrictEqual(moving.sort(), ['.oc-arrive', '.oc-sum .k-chev'], 'moving rules: ' + moving.join(' | '));
  const chev = rs.find((r) => r.sel === '.oc-sum .k-chev').body;
  assert.ok(/transition:\s*transform\b/.test(chev) && !/\ball\b|height|width|margin|top|left/.test(chev), chev);
  assert.ok(/animation:\s*oc-arrive\b/.test(rs.find((r) => r.sel === '.oc-arrive').body));
});

test('reduced motion covers both the chevron and the arrival (opacity only)', () => {
  const m = rules(oc).find((r) => /prefers-reduced-motion: reduce/.test(r.sel));
  assert.ok(m, 'no reduced-motion block');
  assert.ok(/\.oc-sum \.k-chev\s*\{\s*transition:\s*none/.test(m.body), 'chevron');
  assert.ok(/\.oc-arrive\s*\{\s*animation:\s*oc-fade\b/.test(m.body), 'arrival');
});

test('the stylesheet has no hex, rgb(a), oklch, color-mix, @starting-style or nested rule', () => {
  const s = strip(css);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(s), 'hex colour');
  assert.ok(!/rgba?\(/.test(s), 'rgb(');
  assert.ok(!/oklch|color-mix|@starting-style/.test(s), 'floor-banned function');
  // nesting: a '{' opened inside a rule body that is not an @media/@keyframes/@supports container
  const stack = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{') {
      const head = s.slice(Math.max(s.lastIndexOf('}', i), s.lastIndexOf('{', i - 1), s.lastIndexOf(';', i)) + 1, i).trim();
      const container = /^@(media|supports|keyframes)/.test(head);
      if (stack.length && stack[stack.length - 1] === 'rule') assert.fail('nested rule at: ' + head);
      stack.push(/^@keyframes/.test(head) ? 'keyframes' : container ? 'container' : 'rule');
    } else if (s[i] === '}') stack.pop();
  }
  assert.strictEqual(stack.length, 0, 'unbalanced braces');
});

test('every var(--x) the oc- block uses is defined in tokens.css', () => {
  const used = Array.from(new Set((strip(oc).match(/var\(\s*--[a-z0-9-]+/g) || []).map((v) => v.replace(/var\(\s*/, ''))));
  ['--hairline', '--fill', '--fs-12', '--text-2', '--d-fast', '--d-base', '--e-out'].forEach((v) => assert.ok(used.indexOf(v) >= 0, 'expected use of ' + v));
  used.forEach((v) => assert.ok(new RegExp('^\\s*' + v + '\\s*:', 'm').test(tokens), v + ' not defined in tokens.css'));
});

test('scripts/check-css-floor.sh exits 0 over next/', () => {
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'check-css-floor.sh'), NEXT], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, (r.stdout || '') + (r.stderr || ''));
});

test('Icon(folder) is a stroked 1.8 svg with the spec path', () => {
  const s = Icon('folder', 20);
  assert.ok(/^<svg [^>]*aria-hidden="true"/.test(s), s);
  assert.ok(/stroke-width="1.8"/.test(s) && /viewBox="0 0 24 24"/.test(s), s);
  assert.ok(s.indexOf('d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"') >= 0, s);
});

console.log(fails ? '\n' + fails + ' failed' : '\nall passed');
process.exit(fails ? 1 : 0);
