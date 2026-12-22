/* Tests for next/ kit: tokens.css, kit.css, kit.js, icons.js, words.js, fonts.
 * Run: node test_next_kit.js   (needs no browser; exits non-zero on any failure)
 *
 * What the spec (saathi-next-frontend-slices.md, N1) asks this file to hold:
 *   1. every word the kit registers has a non-empty en and a non-empty hi; an unregistered id throws
 *   2. avatar initials and colour are deterministic and follow section 4.16 (djb2, mod 8; Latin and Devanagari)
 *   3. Kit.esc escapes
 *   4. no hex or rgba() in next/*.css outside tokens.css (so a colour is changed in one file)
 *   5. no fonts.googleapis anywhere in next/ (the PWA is offline; the office network is not trusted)
 *   6. scripts/check-css-floor.sh next is clean (Chrome 109, no emoji)
 * Plus the contract the screen slices are written against: the components return what they promise, a disabled
 * button is aria-disabled and never `disabled`, Kit.on hands over typed args, every icon name renders, and the
 * three Inter weights and the OFL licence are on disk.
 *
 * Each claim was broken once, alone, and watched go red; the mutation in the build report names which. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const W = require(path.join(NEXT, 'words.js'));
const Icon = require(path.join(NEXT, 'icons.js'));
const Kit = require(path.join(NEXT, 'kit.js'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}
const read = (p) => fs.readFileSync(p, 'utf8');
function walk(dir, out) {
  out = out || [];
  fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, out); else out.push(p);
  });
  return out;
}
const stripCssComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/* ---- 1. words ------------------------------------------------------------------------------------------ */
test('every registered word has a non-empty en and a non-empty hi', () => {
  const all = W.all();
  const ids = Object.keys(all);
  assert.ok(ids.length > 60, 'expected the kit and section 8.4 words, found ' + ids.length);
  const bad = ids.filter((id) => !all[id].en || !all[id].hi);
  assert.deepStrictEqual(bad, [], 'words with an empty en or hi: ' + bad.join(', '));
  assert.deepStrictEqual(W.missing(), [], 'pending words: ' + W.missing().join(', '));
});

test('section 8.4 words carry the Hindi the table gives', () => {
  W.setLang('hi');
  try {
    assert.strictEqual(W.t('today'), 'आज');
    assert.strictEqual(W.t('wrongPasscode'), 'गलत पासकोड');
    assert.strictEqual(W.t('welcomeBack', { name: 'Vajid' }), 'फिर से स्वागत है, Vajid');
    assert.strictEqual(W.t('minAgo', [4]), '4 मिनट पहले');
  } finally { W.setLang('en'); }
  assert.strictEqual(W.t('minAgo', [4]), '4 min ago');
});

test('an unregistered id throws, and a pending word draws English and is listed', () => {
  assert.throws(() => W.t('noSuchWordAnywhere'), /unregistered/);
  W.register({ __pendingProbe: { en: 'Probe', hi: '' } });
  W.setLang('hi');
  try { assert.strictEqual(W.t('__pendingProbe'), 'Probe'); } finally { W.setLang('en'); }
  assert.ok(W.missing().indexOf('__pendingProbe') >= 0);
  assert.throws(() => W.register({ today: { en: 'Today', hi: 'कुछ और' } }), /different/);
});

/* "One word, one place" holds between two register calls, because the second throws. Inside ONE table it cannot be
   seen: an object literal that names an id twice keeps the later value and says nothing, which is how the bus sheet's
   job History came to be headed "Fill history". So every word table in next/ is read here as text, and an id written
   twice in one table fails, named with its file. */
function tableKeys(src, open) {
  /* the ids at the top level of the literal whose `{` is at src[open], skipping strings and comments */
  const keys = [];
  let depth = 0, i = open, expectKey = false;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && n === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      if (depth === 1 && expectKey && /^\s*:/.test(src.slice(j + 1, j + 20))) keys.push(src.slice(i + 1, j));
      expectKey = false; i = j + 1; continue;
    }
    if (c === '{' || c === '[' || c === '(') { depth++; expectKey = depth === 1; i++; continue; }
    if (c === '}' || c === ']' || c === ')') { depth--; i++; if (depth === 0) return keys; continue; }
    if (depth === 1 && c === ',') { expectKey = true; i++; continue; }
    if (depth === 1 && expectKey && /[A-Za-z_$]/.test(c)) {
      const id = /^[A-Za-z_$][\w$]*/.exec(src.slice(i))[0];
      if (/^\s*:/.test(src.slice(i + id.length, i + id.length + 20))) keys.push(id);
      expectKey = false; i += id.length; continue;
    }
    if (!/\s/.test(c)) expectKey = false;
    i++;
  }
  throw new Error('a word table that does not close, at ' + open);
}
test('no word table in next/ names one id twice (W.register cannot see a duplicate inside one literal)', () => {
  const dups = [];
  let tables = 0, ids = 0;
  walk(NEXT).filter((p) => /\.js$/.test(p) && p.indexOf(path.sep + 'vendor' + path.sep) < 0).forEach((p) => {
    const src = read(p);
    /* a table is a literal handed to W.register, or held in a WORDS variable first (passes.js) */
    const re = /(?:\bW\.register\(\s*|\bWORDS\s*=\s*)\{/g;
    let m;
    while ((m = re.exec(src))) {
      const keys = tableKeys(src, m.index + m[0].length - 1), seen = {};
      tables++; ids += keys.length;
      keys.forEach((k) => { if (seen[k]) dups.push(path.relative(ROOT, p) + ': ' + k); seen[k] = true; });
    }
  });
  /* the scan itself is held too: finding no tables or a handful of ids would pass vacuously */
  assert.ok(tables >= 25 && ids >= 1500, 'the scan found ' + tables + ' tables and ' + ids + ' ids; it has stopped reading them');
  assert.deepStrictEqual(dups, [], 'ids written twice in one word table (the later silently wins): ' + dups.join(', '));
});

/* ---- 2. avatar ----------------------------------------------------------------------------------------- */
function djb2Index(name) {
  const s = name.trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) + s.charCodeAt(i)) >>> 0;
  return h % 8;
}
test('avatar colour is djb2 of the lower-cased English name, mod 8, and does not depend on case or padding', () => {
  ['Vajid', 'Mohan Ji', 'Rajendra Prasad Shekhawat', 'Imran', 'Salim Khan', 'Brijesh Kumar'].forEach((n) => {
    assert.strictEqual(Kit.avatarColour(n).bg, 'var(--av-' + djb2Index(n) + ')', n);
    assert.deepStrictEqual(Kit.avatarColour('  ' + n.toUpperCase() + ' '), Kit.avatarColour(n), n + ' padded and shouted');
  });
  /* pinned values, so a change to the hash is a deliberate edit of this file and not a quiet drift */
  assert.strictEqual(Kit.avatarColour('Vajid').index, djb2Index('Vajid'));
  assert.strictEqual(Kit.avatarColour('a').index, (5381 * 33 + 97) % 8);
  const seen = {};
  for (let i = 0; i < 200; i++) seen[Kit.avatarColour('person ' + i).index] = 1;
  assert.strictEqual(Object.keys(seen).length, 8, 'all eight palette slots are reachable');
});

test('avatar initials take a whole first character, never half of one (C1)', () => {
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/;
  ['\u{1F68C} Ravi', 'Ravi \u{1F68C}', '\u{1D400}nil Kumar'].forEach((n) => {
    const a = Kit.initials(n);
    assert(!lone.test(a), JSON.stringify(n) + ' gives half a character: ' + JSON.stringify(a));
  });
  assert.strictEqual(Kit.initials('\u{1F68C} Ravi'), '\u{1F68C}R');
});

test('avatar initials follow section 4.16 for Latin and Devanagari', () => {
  assert.strictEqual(Kit.initials('Rajendra Prasad Shekhawat'), 'RS');
  assert.strictEqual(Kit.initials('Bhuwan (Owner)'), 'B');   // a bracketed role note is not part of the name
  assert.strictEqual(Kit.initials('Suresh'), 'S');
  assert.strictEqual(Kit.initials('  mohan ji '), 'MJ');
  assert.strictEqual(Kit.initials('राम'), 'रा');
  assert.strictEqual(Kit.initials('क्षितिज'), 'क');
  assert.strictEqual(Kit.initials('श्री'), 'श');
  assert.strictEqual(Kit.initials('क़ाज़ी'), 'क़ा');
  assert.strictEqual(Kit.initials(''), '?');
  const a = Kit.avatar({ id: 'u1', name: 'Vajid', size: 65 });
  assert.ok(/width:65px/.test(a) && />V</.test(a) && /var\(--av-\d\)/.test(a), a);
});

/* ---- 3. esc -------------------------------------------------------------------------------------------- */
test('Kit.esc escapes the five characters and tolerates null', () => {
  assert.strictEqual(Kit.esc('<a href="x" onclick=\'y\'>&</a>'), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
  assert.strictEqual(Kit.esc(null), '');
  assert.strictEqual(Kit.esc(undefined), '');
  assert.strictEqual(Kit.esc(0), '0');
  /* components escape the text they are given */
  assert.ok(Kit.row({ title: '<b>x</b>' }).indexOf('<b>') < 0);
  assert.ok(Kit.header({ title: 'A&B' }).indexOf('A&amp;B') >= 0);
});

/* ---- 4. no colour literal outside tokens.css ------------------------------------------------------------ */
test('no hex or rgba() in next/*.css outside tokens.css', () => {
  /* next/vendor/ is third-party code kept byte-for-byte (Leaflet, sha256 in its README); its colours are not ours to
     move into tokens. Loaded only by the map sheet, never by the shell. Our own CSS stays under this rule. */
  const VENDOR = path.join(NEXT, 'vendor') + path.sep;
  const css = walk(NEXT).filter((p) => p.endsWith('.css') && path.basename(p) !== 'tokens.css' && p.indexOf(VENDOR) !== 0);
  assert.ok(css.some((p) => path.basename(p) === 'kit.css'), 'next/kit.css exists');
  const hits = [];
  css.forEach((p) => {
    stripCssComments(read(p)).split('\n').forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b/.test(line) || /\brgba?\s*\(/.test(line) || /\bhsla?\s*\(/.test(line)) hits.push(path.relative(ROOT, p) + ':' + (i + 1) + '  ' + line.trim());
    });
  });
  assert.deepStrictEqual(hits, [], 'colour literals outside tokens.css:\n' + hits.join('\n'));
});

test('tokens.css is one :root block of custom properties and nothing else', () => {
  const s = stripCssComments(read(path.join(NEXT, 'tokens.css'))).trim();
  assert.ok(/^:root\s*\{/.test(s) && /\}$/.test(s), 'starts with :root and ends with its brace');
  assert.strictEqual((s.match(/\{/g) || []).length, 1, 'exactly one block');
  s.slice(s.indexOf('{') + 1, -1).split(';').map((d) => d.trim()).filter(Boolean).forEach((d) => {
    assert.ok(/^--[a-z0-9-]+\s*:/.test(d), 'not a custom property: ' + d);
  });
  assert.ok(/--bg:\s*#f7f5f4/i.test(s), 'one page background, #f7f5f4');
  assert.ok(/--action:\s*#1c1c1e/i.test(s), 'black is the primary');
});

/* ---- 5. no font CDN, and the fonts are on disk --------------------------------------------------------- */
test('no fonts.googleapis (or gstatic) anywhere in next/, and Inter 400/500/600 + OFL are self-hosted', () => {
  const hits = walk(NEXT).filter((p) => !/\.woff2?$/.test(p)).filter((p) => /fonts\.(googleapis|gstatic)\.com/.test(read(p)));
  assert.deepStrictEqual(hits.map((p) => path.relative(ROOT, p)), []);
  ['inter-400.woff2', 'inter-500.woff2', 'inter-600.woff2'].forEach((f) => {
    const b = fs.readFileSync(path.join(NEXT, 'fonts', f));
    assert.ok(b.length > 10000 && b.slice(0, 4).toString() === 'wOF2', f + ' is a real woff2 file');
  });
  assert.ok(/SIL OPEN FONT LICENSE/i.test(read(path.join(NEXT, 'fonts', 'OFL.txt'))), 'OFL.txt carries the licence');
  const css = read(path.join(NEXT, 'kit.css'));
  ['400', '500', '600'].forEach((w) => assert.ok(css.indexOf("fonts/inter-" + w + ".woff2") >= 0, 'kit.css loads weight ' + w));
  // the rupee sign: the subset has none and Windows 7's Segoe UI has none (owner's recording, 8 Dec: "Amount" drew a box)
  ['400', '500', '600'].forEach((w) => {
    const b = fs.readFileSync(path.join(NEXT, 'fonts', 'inter-' + w + '-rupee.woff2'));
    assert.ok(b.length > 300 && b.slice(0, 4).toString() === 'wOF2', 'inter-' + w + '-rupee.woff2 is a real woff2 file');
    /* TrueType outlines, like the inter-*.woff2 faces the office PCs already draw (staff recording, 12 Dec 5:46 PM: the
       CFF-outlined rupee faces still drew a box on a Windows 7 desk). A woff2 header's flavor says which: 0x00010000 or 'OTTO'. */
    assert.strictEqual(b.readUInt32BE(4), 0x00010000, 'inter-' + w + '-rupee.woff2 has TrueType outlines, not CFF');
    assert.ok(new RegExp("fonts/inter-" + w + "-rupee\\.woff2'\\) format\\('woff2'\\); unicode-range: U\\+20B9;").test(css), 'kit.css loads the rupee face for weight ' + w + ', for that one character');
  });
});

/* ---- 6. the Chrome 109 floor --------------------------------------------------------------------------- */
test('scripts/check-css-floor.sh next is clean', () => {
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'check-css-floor.sh'), 'next'], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, 'floor check failed:\n' + (r.stdout || '') + (r.stderr || ''));
});

/* ---- the contract the screen slices code against -------------------------------------------------------- */
test('every icon name renders an svg, and Icon throws on an unknown name', () => {
  const names = Icon.names();
  ['today', 'inbox', 'money', 'bus', 'yard', 'moon', 'people', 'search', 'chevron', 'close', 'plus', 'check', 'warning', 'camera', 'issue', 'receive', 'delete-key', 'lock', 'cloud-off', 'logo'].forEach((n) => assert.ok(names.indexOf(n) >= 0, 'icon ' + n));
  names.forEach((n) => { const s = Icon(n, 20); assert.ok(/^<svg /.test(s) && /<\/svg>$/.test(s) && /aria-hidden="true"/.test(s), n); });
  assert.throws(() => Icon('nope'), /no icon/);
  assert.ok(/width="30"/.test(Icon('search', 30)));
});

test('controls: data-act, data-args, data-control, aria-disabled and never the disabled attribute', () => {
  const r = Kit.row({ act: 'open', args: { id: 7 }, title: 'T', sub: 'S', right: { text: '32d', tone: 'red' }, dot: 'red', chevron: true, control: 'row-x' });
  assert.ok(/data-act="open"/.test(r) && /data-control="row-x"/.test(r) && /data-json="1"/.test(r) && /k-chev/.test(r) && /k-tone-red/.test(r), r);
  assert.ok(/^<div class="k-row"/.test(Kit.row({ title: 'plain' })), 'a row with no act is not a button');
  const b = Kit.button({ label: 'Save', kind: 'primary', act: 'save', control: 'save-btn', disabled: true, hint: 'Pick a bus' });
  assert.ok(/aria-disabled="true"/.test(b) && !/ disabled[ >=]/.test(b) && /k-hint/.test(b) && /data-control="save-btn"/.test(b), b);
  assert.ok(/k-btn-secondary/.test(Kit.button({ label: 'x', kind: 'secondary' })));
  assert.ok(/class="k-badge k-b-green"/.test(Kit.badge('On road', 'green')));
});

test('segmented, chips and tabbar mark exactly one selection and carry the act the screen listens for', () => {
  const s = Kit.segmented({ id: 'period', items: [{ id: 'm', label: 'This month' }, { id: 'l', label: 'Last month' }, { id: 'y', label: 'Year' }], on: 'l' });
  assert.ok(/data-i="1"/.test(s) && /--n:3/.test(s) && (s.match(/aria-selected="true"/g) || []).length === 1 && /data-act="period" data-args="l"/.test(s), s);
  const c = Kit.chips({ id: 'f', items: [{ id: 'a', label: 'All', count: 149 }, { id: 's', label: 'Safety', count: 0 }], on: 'a' });
  assert.ok((c.match(/class="k-chip on"/g) || []).length === 1 && />149</.test(c) && />0</.test(c), 'a count of 0 is still drawn: ' + c);
  const t = Kit.tabbar({ items: [{ id: 'today', label: 'Today', icon: 'today' }, { id: 'inbox', label: 'Inbox', icon: 'inbox', count: 120 }], on: 'inbox' });
  assert.ok(/aria-current="page"/.test(t) && /99\+/.test(t) && /data-act="tab" data-args="inbox"/.test(t), t);
});

test('dots, keypad, skeleton, empty, error, group and hero return the structure the screens style against', () => {
  assert.ok((Kit.dots(4, 3).match(/k-dotp on/g) || []).length === 3 && (Kit.dots(4, 3).match(/k-dotp/g) || []).length === 4);
  assert.ok(/3 of 4 digits entered/.test(Kit.dots(4, 3)));
  const kp = Kit.keypad();
  assert.strictEqual((kp.match(/data-act="key"/g) || []).length, 10);
  assert.ok(/data-act="del"/.test(kp) && /data-empty/.test(kp));
  assert.strictEqual((Kit.skeleton(3).match(/k-sk-row/g) || []).length, 3);
  assert.ok(/aria-busy="true"/.test(Kit.skeleton(1)));
  assert.ok(/k-empty/.test(Kit.empty({ icon: 'check-circle', title: 'All clear' })));
  assert.ok(/Tap to try again/.test(Kit.error({ title: 'Could not load buses', act: 'retry' })));
  const g = Kit.group({ head: { title: 'Waiting for you', link: { label: 'See all', act: 'seeAll' } }, foot: 'Updated', rows: [Kit.row({ title: 'a' }), Kit.row({ title: 'b' })] });
  assert.ok(/k-section-t/.test(g) && /data-act="seeAll"/.test(g) && /k-foot/.test(g) && (g.match(/class="k-row"/g) || []).length === 2);
  const h = Kit.hero({ label: 'Running cost', value: '11.40', unit: 'lakh', sub: '6% more', tone: 'amber', aside: '<i></i>' });
  assert.ok(/k-hero-value/.test(h) && /k-hero-unit/.test(h) && /k-tone-amber/.test(h));
  assert.ok(/k-tile-dark/.test(Kit.tile({ label: 'Issue a part', icon: 'issue', tone: 'dark', act: 'issue' })));
});

test('Kit.ago: just now, minutes, hours, yesterday, date, date with year', () => {
  const now = new Date(2026, 11, 6, 15, 0, 0).getTime();
  assert.strictEqual(Kit.ago(now - 20000, now), 'just now');
  assert.strictEqual(Kit.ago(now - 4 * 60000, now), '4 min ago');
  assert.strictEqual(Kit.ago(now - 3 * 3600000, now), '3 h ago');
  assert.strictEqual(Kit.ago(new Date(2026, 11, 5, 8, 40).getTime(), now), 'yesterday at 08:40');
  assert.strictEqual(Kit.ago(new Date(2026, 11, 2, 9, 5).getTime(), now), '2 Dec at 09:05');
  assert.strictEqual(Kit.ago(new Date(2025, 11, 6, 9, 5).getTime() - 86400000, now), '5 Dec 2025');
});

test('the year is said when it is not this one: over New Year a day of last January is not taken for the next (Kit.setClock)', () => {
  const jan2 = new Date(2027, 0, 2, 9, 0).getTime(), at = (y, m, d) => new Date(y, m, d, 14, 5).getTime();
  assert.strictEqual(Kit.ago(at(2026, 0, 3), jan2), '3 Jan 2026');            // 364 days ago
  assert.strictEqual(Kit.ago(at(2026, 11, 28), jan2), '28 Dec at 14:05');     // last week: its time says more
  assert.strictEqual(Kit.day(at(2026, 11, 28)), '28 Dec', 'no clock, no year');
  Kit.setClock(() => jan2);
  try {
    assert.strictEqual(Kit.day(at(2026, 11, 28)), '28 Dec 2026');
    assert.strictEqual(Kit.day(at(2027, 0, 1)), '1 Jan');
    assert.strictEqual(Kit.day(at(2026, 11, 28), false), '28 Dec');
    assert.strictEqual(Kit.day(at(2027, 0, 1), true), '1 Jan 2027');
    assert.strictEqual(Kit.day(NaN), '');
    W.setLang('hi');
    assert.strictEqual(Kit.day(at(2026, 11, 28)), '28 दिस॰ 2026');
  } finally { W.setLang('en'); Kit.setClock(null); }
  assert.strictEqual(Kit.day(at(2026, 11, 28)), '28 Dec');
});

test('Kit.ago: a timestamp that is not one draws nothing, and never throws', () => {
  /* the client sweep of 17 Dec (L1): an invalid date reached t('kitMon' + NaN), an unregistered word, which throws; a throw
     in a screen leaves the phone on a stale screen and the desk on "This screen is not available" */
  const now = new Date(2026, 11, 6, 15, 0, 0).getTime();
  [NaN, undefined, Infinity, -Infinity, 'not a date', {}].forEach((ts) => {
    let got;
    assert.doesNotThrow(() => { got = Kit.ago(ts, now); }, 'Kit.ago(' + String(ts) + ') threw');
    assert.strictEqual(got, '', 'Kit.ago(' + String(ts) + ')');
  });
  /* a real date still reads as one, whatever form it came in */
  assert.strictEqual(Kit.ago(new Date(2026, 11, 2, 9, 5), now), '2 Dec at 09:05');
  assert.strictEqual(Kit.ago('2026-12-02T09:05:00', now), '2 Dec at 09:05');
});

test('Kit.day and Kit.month: a day as the screens write it, and nothing for a timestamp that is not one (L1)', () => {
  /* the screens' own day helpers (counter, fleet, passes, crew, stock, company) draw through these two, so this one
     guard is theirs: 1e16 is a number the calendar cannot hold, the shape of a stamp typed with extra digits */
  const ts = new Date(2026, 11, 3, 9, 5).getTime();
  assert.strictEqual(Kit.day(ts), '3 Dec');
  assert.strictEqual(Kit.day(ts, true), '3 Dec 2026');
  assert.strictEqual(Kit.day(new Date(ts)), '3 Dec');
  assert.strictEqual(Kit.month(ts), 'Dec');
  [NaN, undefined, Infinity, -Infinity, 1e16, 'not a date', {}].forEach((x) => {
    ['day', 'month'].forEach((f) => {
      let got;
      assert.doesNotThrow(() => { got = Kit[f](x, true); }, 'Kit.' + f + '(' + String(x) + ') threw');
      assert.strictEqual(got, '', 'Kit.' + f + '(' + String(x) + ')');
    });
  });
  W.setLang('hi');
  try { assert.strictEqual(Kit.day(ts, true), '3 दिस॰ 2026'); } finally { W.setLang('en'); }
});

test('Kit.on is one delegated listener per root and hands over typed args', () => {
  let listeners = 0, handler = null;
  const root = { addEventListener: (t, f) => { listeners++; handler = f; }, contains: () => true };
  const mk = (act, args, json) => {
    const attr = { 'data-act': act, 'data-args': args, 'data-json': json };
    const el = { getAttribute: (k) => (attr[k] === undefined ? null : attr[k]), parentElement: null };
    el.closest = () => el;
    return el;
  };
  const got = [];
  Kit.on(root, 'a', (el) => got.push(['a', el.args]));
  Kit.on(root, 'b', (el) => got.push(['b', el.args]));
  assert.strictEqual(listeners, 1, 'one listener for two acts');
  handler({ target: mk('a', '7', null) });
  handler({ target: mk('b', '{"id":7}', '1') });
  handler({ target: mk('zzz', 'x', null) });
  assert.deepStrictEqual(got, [['a', '7'], ['b', { id: 7 }]], 'a string arg stays a string; an object comes back an object');
});

test('Kit.field: the gaps options (placeholder, maxlength, list, autocap, unit, stack) draw, and a plain call draws as it did', () => {
  const plain = Kit.field({ id: 'f1', label: 'Litres', inputmode: 'decimal', value: '5' });
  assert.strictEqual(plain, '<label class="k-field" for="f1"><span class="k-field-l">Litres</span><input class="k-field-in" id="f1" type="text" value="5" inputmode="decimal" autocomplete="off"></label>');
  const f = Kit.field({ id: 'f2', label: 'Registration', placeholder: 'RJ14 PA 0000', maxlength: 12, list: 'regs', autocap: 'characters', unit: 'km', stack: true });
  ['placeholder="RJ14 PA 0000"', 'maxlength="12"', 'list="regs"', 'autocapitalize="characters"', 'spellcheck="false"', '<span class="sh-unit">km</span>', 'class="k-field sh-stack"']
    .forEach((x) => assert.ok(f.indexOf(x) >= 0, x + ' missing in ' + f));
  assert.ok(Kit.field({ id: 'f3', label: 'x', autocap: 'words' }).indexOf('autocapitalize') < 0, 'only "characters" sets autocapitalize');
  assert.ok(Kit.field({ id: 'f4', label: 'x', placeholder: '"><b>' }).indexOf('<b>') < 0, 'the placeholder is escaped');
});

test('the five gaps icons exist, and --fs-44 is in tokens.css', () => {
  ['key', 'print', 'tyre', 'shield', 'pin'].forEach((n) => assert.ok(Icon.names().indexOf(n) >= 0, 'icon ' + n));
  const tokens = fs.readFileSync(path.join(__dirname, 'next', 'tokens.css'), 'utf8');
  assert.ok(/--fs-44:\s*44px;/.test(tokens));
});

test('avatar: a face photo draws over the initials; a PDF or nothing draws the initials alone', () => {
  const a = Kit.avatar({ id: 'd1', name: 'Ram Lal', src: '/uploads/face.jpg' });
  assert.ok(/>RL<img class="k-av-img" src="\/uploads\/face\.jpg"[^>]*referrerpolicy="no-referrer"/.test(a), a);
  assert.ok(!/<img/.test(Kit.avatar({ id: 'd1', name: 'Ram Lal', src: '/uploads/lic.pdf' })));
  assert.ok(!/<img/.test(Kit.avatar({ id: 'd1', name: 'Ram Lal' })));
  assert.ok(/k-av-img/.test(Kit.row({ title: 'x', avatar: { id: 'd1', name: 'Ram Lal', src: '/uploads/face.jpg' } })), 'a row passes the face on');
});

console.log(fails ? '\n' + fails + ' failed' : '\nall passed');
process.exit(fails ? 1 : 0);
