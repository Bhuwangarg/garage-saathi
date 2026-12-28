/* What the hazri sheets share (next/sheets/hazriui.js), its stylesheet (next/sheets/hazri.css) and W.tIn.
 * Spec: docs/v2/plan/crew-hazri-ui.md sections 5.2, 10, 11 and 14; checks C1, C3 and W1; the slice is HZ2 of
 * crew-hazri-frontend-slices.md. What needs a real page (the question closing with its sheet, real taps) is
 * test_next_hazri_ui_browser.js.
 * Run: node test_next_hazri_ui.js   (plain node, no browser; exits non-zero on any failure) */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'], ['CrewRv', 'crewrv'], ['Caps', 'caps']]
  .forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));         // shSavedPhone, shNotSaved and the other shared words
global.S = { cache: {} };
require(path.join(NEXT, 'screens', 'tonight.js'));        // the seat words
require(path.join(NEXT, 'screens', 'fleet.js'));          // shNotRecorded
const U = require(path.join(NEXT, 'sheets', 'hazriui.js'));

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const at = (d, h, m) => Date.parse('2026-12-' + d + 'T' + h + ':' + m + ':00+05:30');
const online = (v) => Object.defineProperty(global, 'navigator', { value: { onLine: v }, configurable: true, writable: true });

const IDS = ('hzTitle hzNightOf hzFirstNight hzClosedOther hzOffline hzWaitArrive hzNotOnPhone hzBegan hzThisNight hzToSettle hzNToSettle hzOneToSettle hzDuty hzOff hzLeave hzAbsent hzAll hzSearch hzMonthBefore hzMonthAfter hzThisMonth hzOpen hzClosedBy hzUntilShort hzShared hzNoNumber hzCounted hzCountedNotRun hzCountedRan hzWSeated hzAtGate hzWTwo hzWOver hzDriverLc hzConductorLc hzExtraDriver hzExtraConductor hzWEmpty hzWHeld hzWOffList hzWTwoMarks hzWLate hzWUnset hzAOnBus hzAGateAt hzADidNotRun hzAChooseWho hzAWentLater hzADidNotGo hzARan hzAAllRan hzAChooseRan hzAThey hzATheyOff hzAndMore hzAStored hzMade hzMadeReached hzSettled hzRanTitle hzTheList hzQ hzQSub hzQGoes hzQAbsent hzQAbsentS hzQLeave hzQLeaveS hzQMove hzQMoveS hzWEmptyNow hzCountedWillNot hzAWillNotRun hzWUnsetOne hzAAllRanOne hzWSeatedNow hzOwnLate').split(' ');

/* ================================================================= C1: the stylesheet */

const CSS = fs.readFileSync(path.join(NEXT, 'sheets', 'hazri.css'), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const floor = (css) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-hz-')), f = path.join(dir, 'hazri.css');
  fs.writeFileSync(f, css);
  const status = spawnSync('bash', [path.join(__dirname, 'scripts', 'check-css-floor.sh'), f]).status;
  fs.rmSync(dir, { recursive: true, force: true });
  return status;
};
/* what the house rule forbids outside tokens.css */
const literals = (css) => strip(css).match(/#[0-9a-fA-F]{3,8}\b|rgba\(|(^|[;{\s])inset\s*:/g) || [];
/* every selector of a stylesheet, one by one, with the media query it sits under */
const selectors = (css) => {
  const out = [], stack = [];
  strip(css).replace(/([^{}]*)([{}])/g, (m, head, brace) => {
    if (brace === '}') { stack.pop(); return ''; }
    const h = head.replace(/\s+/g, ' ').trim();
    if (h.charAt(0) !== '@' && !stack.some((s) => s.indexOf('@keyframes') === 0)) h.split(',').forEach((s) => out.push(stack.join(' ') + '|' + s.trim()));
    stack.push(h);
    return '';
  });
  return out;
};

test('C1: hazri.css is within the Chrome 109 floor, and the floor check sees a nested rule', () => {
  assert.strictEqual(floor(CSS), 0);
  assert.notStrictEqual(floor(CSS + '\n.hz-a {\n  &:active { transform: none; }\n}\n'), 0);
});

test('C1: no hex, no rgba(), no inset', () => {
  assert.deepStrictEqual(literals(CSS), []);
  assert.strictEqual(literals(CSS + '\n.hz-mrow::before { inset: 0; }').length, 1);
});

/* Only transform and opacity may move (UI 11): every property a transition names, every declaration in a keyframe */
const moves = (css) => {
  const code = strip(css), bad = [];
  (code.match(/(^|[;{\s])transition(-property)?\s*:[^;}]*/g) || []).forEach((decl) => {
    decl.slice(decl.indexOf(':') + 1).replace(/\([^)]*\)/g, '').split(',').forEach((part) => {
      const name = part.trim().split(/\s+/)[0];
      if (['transform', 'opacity', 'none'].indexOf(name) < 0) bad.push(name);
    });
  });
  (code.match(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*\s*\}/g) || []).forEach((frames) => {
    (frames.slice(frames.indexOf('{') + 1).match(/[\w-]+(?=\s*:)/g) || []).forEach((name) => {
      if (name !== 'transform' && name !== 'opacity') bad.push(name);
    });
  });
  return bad;
};

test('C1: only transform and opacity move', () => {
  assert.deepStrictEqual(moves(CSS), []);
  assert.deepStrictEqual(moves(CSS + '\n.hz-mrow::before { transition: background-color 300ms linear, height 300ms linear; }'), ['background-color', 'height']);
  assert.deepStrictEqual(moves(CSS + '\n@keyframes hz-x { from { height: 0; } to { opacity: 1; } }'), ['height']);
});

/* A script with its comments, strings and regular expressions blanked, so that a word in a sentence is not read as code.
   A slash begins a regular expression where no value stands before it. */
function bare(js) {
  return js.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|([(,=:\[!&|?{};+\-]\s*|\breturn\s+)\/(?![*\/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^\/\\\n\[])+\/[a-z]*/g,
    (m, before) => (before !== undefined ? before + '0' : m.charAt(0) === '/' ? ' ' : "''"));
}
/* what Chrome 109 would take and the house rule would not: next/ is ES5 */
const newSyntax = (js) => bare(js).match(/=>|`|\.\.\.|\?\.|\?\?|\*\*|\b(?:const|let|class|async|await|yield)\b|\bfor\s*\([^;()]*\bof\b/g) || [];

test('the hazri scripts keep to ES5', () => {
  const files = fs.readdirSync(path.join(NEXT, 'sheets')).filter((f) => /^hazri\w*\.js$/.test(f));
  assert(files.length >= 6, 'the files: ' + files);
  files.forEach((f) => assert.deepStrictEqual(newSyntax(fs.readFileSync(path.join(NEXT, 'sheets', f), 'utf8')), [], f));
  /* and the check sees each, but not the same letters in a sentence or a pattern */
  assert.deepStrictEqual(newSyntax("const a = (x) => `n ${x}`; // let"), ['const', '=>', '`', '`']);
  assert.deepStrictEqual(newSyntax("let b = [...c]; for (var d of e) {}"), ['let', '...', 'for (var d of']);
  assert.deepStrictEqual(newSyntax("var s = 'Nobody let it go. a => b', r = /`|=>/g, n = 4 / 2; /* const */"), []);
});

test('C1: every var() is a token of tokens.css, but for --n', () => {
  const tokens = fs.readFileSync(path.join(NEXT, 'tokens.css'), 'utf8');
  const used = [...new Set((strip(CSS).match(/var\(--[\w-]+/g) || []).map((v) => v.slice(4)))];
  assert(used.length > 20);
  assert.deepStrictEqual(used.filter((v) => v !== '--n' && !new RegExp(v + '\\s*:').test(tokens)), []);
});

test('C1: every selector of UI section 11 is in the file', () => {
  const doc = fs.readFileSync(path.join(__dirname, 'docs', 'v2', 'plan', 'crew-hazri-ui.md'), 'utf8');
  const block = doc.split('## 11. Styles')[1].split('```css\n')[1].split('\n```')[0];
  const have = new Set(selectors(CSS)), want = selectors(block);
  assert(want.length > 80, String(want.length));
  assert.deepStrictEqual(want.filter((s) => !have.has(s)), []);
});

/* The repo is public: a number shown as an example (the desk's hzNumber row, the crew form's placeholder) is an
 * invented one, 90000 00001 and the like, never a well-formed mobile that may be somebody's (authorization-2). */
test('the hazri docs and sheets, and the crew form, show no phone number but an invented one', () => {
  const mobile = /(?:\+91[ -]?)?(?<![\d-])[6-9]\d{4}[ -]?\d{5}(?![\d-])/g;
  const invented = (m) => /^9000000\d{3}$/.test(m.replace(/^\+91/, '').replace(/\D/g, ''));
  const plan = path.join(__dirname, 'docs', 'v2', 'plan'), reviews = path.join(__dirname, 'docs', 'v2', 'reviews');
  const files = fs.readdirSync(plan).filter((f) => /^crew-hazri-.*\.md$/.test(f)).map((f) => path.join(plan, f))
    .concat(fs.readdirSync(reviews).filter((f) => /^crew-hazri-.*\.md$/.test(f)).map((f) => path.join(reviews, f)))
    .concat(fs.readdirSync(path.join(NEXT, 'sheets')).filter((f) => /^(hazri\w*|crew)\.js$/.test(f)).map((f) => path.join(NEXT, 'sheets', f)))
    .concat([path.join(plan, 'saathi-next-gaps-ui.md')]);
  assert(files.length >= 16, String(files.length));
  const found = [];
  files.forEach((f) => (fs.readFileSync(f, 'utf8').match(mobile) || []).forEach((m) => { if (!invented(m)) found.push(path.basename(f) + ': ' + m); }));
  assert.deepStrictEqual(found, []);
  /* and the check sees one (made here by changing a digit of the invented number, so this file holds none), but lets
   * the invented ones and longer digit runs by */
  const one = '90000 00001'.replace('0', '8'), two = '+91 ' + one.replace(' ', '');
  assert.deepStrictEqual(('call ' + one + ', ' + two + ' or 90000 00001; id 2026-12-27-' + one.replace(' ', '') + '6').match(mobile)
    .filter((m) => !invented(m)), [one, two]);
});

/* ================================================================= C3 and W1: the words */

test('C3: the 77 ids, each with English and Hindi, no emoji or symbol and no exclamation mark', () => {
  assert.strictEqual(IDS.length, 77);
  assert.deepStrictEqual(Object.keys(U.WORDS).sort(), IDS.slice().sort());
  const all = W.all();
  IDS.forEach((id) => {
    const w = all[id];
    assert(w && w.en && w.hi, id + ' lacks a language');
    assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(w.en + w.hi), id + ' has a symbol character');
    assert(!/!/.test(w.en + w.hi), id + ' has an exclamation mark');
  });
});

test('W1: tIn names its language whatever the app is set to', () => {
  assert.strictEqual(W.lang(), 'en');
  assert.strictEqual(W.tIn('hi', 'hzOff'), 'खाली');
  assert.strictEqual(W.tIn('en', 'hzOff'), 'Off');
  assert.strictEqual(W.tIn('hi', 'hzNightOf', ['26']), '26 की रात');
  assert.strictEqual(W.tIn('hi', 'hzAStored', { t: '06:00' }), 'सुबह 06:00 बजे दर्ज');
  W.register({ hzTestPending: { en: 'Pending {0}', hi: '' } });
  assert.strictEqual(W.tIn('hi', 'hzTestPending', 7), 'Pending 7');
  assert.throws(() => W.tIn('hi', 'hzNoSuchWord'), /unregistered/);
  W.setLang('hi');
  try { assert.strictEqual(W.tIn('en', 'hzOff'), 'Off'); } finally { W.setLang('en'); }
});

/* ================================================================= the small pieces */

test('marks: words, tones, badges and the clock', () => {
  assert.deepStrictEqual(['duty', 'off', 'leave', 'absent', 'settle'].map(U.markWord), ['On duty', 'Off', 'Leave', 'Absent', 'To settle']);
  assert.deepStrictEqual(['duty', 'off', 'leave', 'absent', 'settle'].map(U.toneClass), ['hz-t-duty', 'hz-t-off', 'hz-t-leave', 'hz-t-absent', 'hz-t-settle']);
  assert.strictEqual(U.badge('duty'), '<span class="k-badge hz-b-duty">On duty</span>');
  assert(/k-b-grey">Off/.test(U.badge('off')) && /k-b-blue">Leave/.test(U.badge('leave')) && /k-b-red">Absent/.test(U.badge('absent')) && /k-b-orange">To settle/.test(U.badge('settle')));
  assert.strictEqual(U.clock(at('26', '06', '00')), '06:00');
  assert.strictEqual(U.clock(at('26', '00', '05')), '00:05');
  assert.strictEqual(U.dayShort('2026-12-27'), '27 Dec');
  assert.strictEqual(U.monthName('2026-12'), 'December 2026');
  assert(/दिसंबर|दिसम्बर/.test(U.monthName('2026-12', 'hi')));
});

/* The names of months and of the first night are made once and kept (Chrome 109 is slow to make one): kept for the
 * language they were asked in, so the language changed under them gives the other language's name, both ways. */
test('a month\'s and the first night\'s names follow the language, asked again and again', () => {
  const hi = /दिसंबर|दिसम्बर/, en = (s) => /December/.test(s) && !hi.test(s);
  const first = () => (U.state('before', { first: '2026-12-03' }).match(/<p[^>]*>([^<]*)<\/p>/) || [])[1] || '';
  assert(en(U.monthName('2026-12')) && en(first()), 'English first: ' + U.monthName('2026-12') + ' / ' + first());
  W.setLang('hi');
  try {
    assert(hi.test(U.monthName('2026-12')), 'in Hindi, the month kept from English: ' + U.monthName('2026-12'));
    assert(hi.test(first()), 'in Hindi, the first night kept from English: ' + first());
    assert(hi.test(U.monthName('2026-12', 'hi')) && en(U.monthName('2026-12', 'en')), 'a language asked for is that language');
  } finally { W.setLang('en'); }
  assert(en(U.monthName('2026-12')) && en(first()), 'English again: ' + U.monthName('2026-12') + ' / ' + first());
  assert.strictEqual(U.monthName('2027-01'), 'January 2027');
});

test('madeSub: the same minute, a replaced time, and both times', () => {
  const l = (more) => Object.assign({ byName: 'Mohan', madeAt: at('26', '20', '12'), receivedAt: at('26', '20', '12') + 20000 }, more);
  assert.strictEqual(U.madeSub(l()), 'Mohan · 20:12');
  assert.strictEqual(U.madeSub(l({ receivedAt: at('26', '20', '14') })), 'Mohan · made 20:12 · reached 20:14');
  assert.strictEqual(U.madeSub(l({ receivedAt: at('26', '21', '30') })), 'Mohan · made 20:12 · reached 21:30');
  assert.strictEqual(U.madeSub(l({ replaced: true, receivedAt: at('26', '21', '30') })), 'Mohan · 21:30');
  assert.strictEqual(U.madeSub(l({ receivedAt: undefined })), 'Mohan · 20:12');
});

test('names: three are written out, the rest are counted', () => {
  assert.strictEqual(U.names(['A', 'B']), 'A, B');
  assert.strictEqual(U.names(['A', 'B', 'C']), 'A, B, C');
  assert.strictEqual(U.names(['A', 'B', 'C', 'D', 'E']), 'A, B, C and 2 more');
  assert.strictEqual(U.names([]), '');
});

test('the bar: two arrows round the title, and a reason on the one that stops', () => {
  const h = U.bar({ title: 'Night of <26>', before: { act: 'b', args: '-1', label: 'Night before', why: null }, after: { act: 'a', args: '1', label: 'Night after', why: 'This is tonight.' } });
  const btns = h.match(/<button[^>]*>/g);
  assert.strictEqual(btns.length, 2);
  assert(/data-act="b" data-args="-1" aria-label="Night before">$/.test(btns[0]), btns[0]);
  assert(/aria-label="Night after" aria-disabled="true" data-why="This is tonight.">$/.test(btns[1]), btns[1]);
  assert(h.indexOf('<h3 class="hz-bn">Night of &lt;26&gt;</h3>') > 0);
});

test('the state line, the note and the shared states', () => {
  assert.strictEqual(U.stateLine({ text: 'x', icon: null }), '<p class="hz-state">x</p>');
  assert(/class="hz-state hz-state-ok"><svg/.test(U.stateLine({ text: 'x', icon: 'check', ok: true })));
  let asked = null;
  const again = () => {}, ctx = { arriving: (f) => { asked = f; return 'Loading'; } };
  online(true);
  assert.strictEqual(U.note({ arriving: () => '' }, again), '');
  assert(U.note(ctx, again).indexOf('<span>Loading</span>') > 0);
  assert.strictEqual(asked, again);
  online(false);
  assert(U.note(ctx, again).indexOf(W.t('hzOffline')) > 0 && U.note(ctx, again).indexOf('Loading') < 0);
  online(true);
  assert(U.state('notHere', { what: 'December 2026' }).indexOf('December 2026 is not on this phone.') > 0);
  assert(U.state('before', { first: '2027-01-01' }).indexOf('The hazri began on the night of 1 January.') > 0);
  assert(U.state('noOpen').indexOf('You cannot open this') > 0 && U.state('noOpen').indexOf('Ask the owner') > 0);
  const e = U.state('loadError', { act: 'hzRetry', what: W.t('hzThisNight') });
  assert(e.indexOf('data-act="hzRetry"') > 0 && e.indexOf('Could not load this night') > 0);
});

test('dials: a phone dials, the desk and a mouse PC do not', () => {
  global.matchMedia = () => ({ matches: false });
  assert.strictEqual(U.dials({ desk: false }), true);
  assert.strictEqual(U.dials({ desk: true }), false);
  global.matchMedia = () => ({ matches: true });
  assert.strictEqual(U.dials({ desk: false }), false);
  delete global.matchMedia;
});

/* ================================================================= the item cards */

const made = { byName: 'Bhuwan', madeAt: at('26', '19', '40'), receivedAt: at('26', '21', '30') };
const A = { busId: 'b1', reg: 'RJ14 PA 1023' };
const duty = (more) => Object.assign({ mark: 'duty' }, A, { seat: 'd1' }, more);
/* kind, item, [title], why, counted, [[answer, sub or null], ...] */
const CASES = [
  ['unset', { crewId: null, busId: null, title: '', facts: { n: 38 }, answers: [{ ran: true }, { opens: 'hazriRan' }] },
    'Which buses ran?', 'Nobody set the list for this night. 38 buses had crew on the board.', 'ran',
    [['Yes, all 38 ran', null], ['Choose which ran', null]]],
  ['seated', { facts: { mark: 'absent', byName: 'Mohan', madeAt: at('26', '20', '12'), readAt: at('26', '21', '05'), reg: A.reg, seat: 'd1', gate: true }, answers: [{ mark: 'absent' }, duty()] },
    'Ramesh Kumar', 'Marked Absent by Mohan at 20:12. On the board at 21:05, gate check: RJ14 PA 1023, Driver 1.', 'Absent',
    [['Absent', null], ['On duty on RJ14 PA 1023', 'Driver 1']]],
  ['twoGates', { facts: { a: { reg: A.reg, seat: 'd1', gateAt: at('26', '21', '05') }, b: { reg: 'RJ14 PB 1037', seat: 'd2', gateAt: at('26', '22', '40') } },
    answers: [duty({ reg: 'RJ14 PB 1037', seat: 'd2', gateAt: at('26', '22', '40') }), duty({ gateAt: at('26', '21', '05') })] },
    'Ramesh Kumar', 'On two buses that went through the gate: RJ14 PA 1023 at 21:05, and RJ14 PB 1037 at 22:40.', 'On duty',
    [['On duty on RJ14 PB 1037', 'Driver 2 · gate check 22:40'], ['On duty on RJ14 PA 1023', 'Driver 1 · gate check 21:05']]],
  ['overflow', { facts: { role: 'driver', reg: A.reg }, answers: [{ mark: 'off' }, duty({ seat: null })] },
    'Ramesh Kumar', 'Extra driver on RJ14 PA 1023. A bus has seats for 2 drivers and 1 conductor.', 'Off',
    [['Off', null], ['On duty on RJ14 PA 1023', 'Extra driver']]],
  ['empty', { title: A.reg, facts: { reg: A.reg }, answers: [{ ran: false }, { opens: 'hazriBus' }] },
    A.reg, 'On the night\'s list. Nobody was on its seats at 06:00, and it had no gate check.', 'did not run',
    [['It did not run', null], ['Choose who was on it', null]]],
  ['held', { title: A.reg, facts: { reg: A.reg, gateAt: at('26', '21', '05') }, answers: [{ ran: true, names: ['Ramesh Kumar', 'Ajay Saini'] }, { ran: false, names: ['Ramesh Kumar', 'Ajay Saini'] }] },
    A.reg, 'Held at the gate check at 21:05. Nobody let it go.', 'ran',
    [['It went later', 'Ramesh Kumar, Ajay Saini: On duty'], ['It did not go', 'Ramesh Kumar, Ajay Saini: Off']]],
  ['offList', { title: A.reg, facts: { reg: A.reg, gateAt: at('26', '22', '10') }, answers: [{ ran: true, names: ['Sunil Meena', 'Om Prakash Jat'] }, { ran: false }] },
    A.reg, 'Let go at the gate at 22:10. It is not on the night\'s list.', 'ran',
    [['It ran', 'Sunil Meena, Om Prakash Jat: On duty'], ['It did not run', null]]],
  ['twoMarks', { facts: {}, answers: [{ mark: 'leave', byName: 'Mohan', madeAt: at('26', '20', '12'), receivedAt: at('26', '20', '14') }, Object.assign({ mark: 'absent' }, made)] },
    'Ramesh Kumar', 'Two different marks for this night.', 'Leave',
    [['Leave', 'Mohan · made 20:12 · reached 20:14'], ['Absent', 'Bhuwan · made 19:40 · reached 21:30']]],
  ['late', { facts: {}, answers: [{ stored: true, mark: 'off' }, Object.assign({ mark: 'absent' }, made)] },
    'Ramesh Kumar', 'This mark reached the server after the night ended.', 'Off',
    [['Off', 'Stored at 06:00'], ['Absent', 'Bhuwan · made 19:40 · reached 21:30']]]
];
const BUS = ['unset', 'empty', 'held', 'offList'];
const itemOf = (kind, more) => Object.assign({ id: kind + ':x1', kind, crewId: BUS.indexOf(kind) < 0 ? 'd1' : null, busId: 'b1', title: 'Ramesh Kumar' }, more);
const esc = (s) => Kit.esc(s);

CASES.forEach(([kind, more, title, why, counted, answers]) => {
  test('itemCard ' + kind + ': head, why, the counted line, both answers in order', () => {
    const item = itemOf(kind, more), h = U.itemCard(item, {});
    assert(h.indexOf('<article class="hz-item" data-item="' + item.id + '">') === 0);
    assert(h.indexOf('<h4 class="hz-item-t">' + esc(title) + '</h4>') > 0, 'title: ' + h);
    assert.strictEqual(/k-t-grey/.test(h), BUS.indexOf(kind) >= 0, 'the bus tile');
    assert.strictEqual(/class="k-av"[^>]*width:34px/.test(h), BUS.indexOf(kind) < 0, 'the avatar');
    assert(h.indexOf('<p class="hz-item-w">' + esc(why) + '</p>') > 0, 'why: ' + h);
    assert(h.indexOf('<p class="hz-item-now">' + esc('Counted for now: ' + counted) + '</p>') > 0, 'counted: ' + h);
    const btns = h.match(/<button[\s\S]*?<\/button>/g);
    assert.strictEqual(btns.length, 2);
    btns.forEach((b, i) => {
      const [word, sub] = answers[i];
      assert.strictEqual(b, '<button type="button" class="hz-a" data-act="hzAns" data-args="' + item.id + ':' + i + '">' + esc(word) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</button>');
    });
    [['wait', true, 'Wait until everything has arrived.'], ['closed', '2026-12', 'December 2026 is closed. Only the owner can change it.']].forEach(([k, v, reason]) => {
      const off = U.itemCard(item, { [k]: v }).match(/<button[^>]*>/g);
      assert.strictEqual(off.length, 2);
      off.forEach((b) => assert(b.indexOf('aria-disabled="true"') > 0 && b.indexOf('data-why="' + esc(reason) + '"') > 0, b));
    });
  });
});

test('itemCard seated: the board of a night still running is the board now, not the minute it is drawn; at the end, 06:00', () => {
  const facts = (readAt) => Object.assign({}, CASES[1][1].facts, { gate: false, readAt });
  const card = (readAt) => U.itemCard(itemOf('seated', Object.assign({}, CASES[1][1], { facts: facts(readAt) })), {});
  const now = card(null);
  assert(now.indexOf('<p class="hz-item-w">Marked Absent by Mohan at 20:12. On the board now: RJ14 PA 1023, Driver 1.</p>') > 0, now);
  assert.strictEqual(card(undefined), now);
  assert(card(at('27', '06', '00')).indexOf('On the board at 06:00: RJ14 PA 1023, Driver 1.') > 0);
  W.setLang('hi');
  try { const hi = card(null); assert(hi.indexOf('लगाई। अभी बोर्ड पर: RJ14 PA 1023, ड्राइवर 1।</p>') > 0 && hi.indexOf('बजे बोर्ड पर') < 0, hi); } finally { W.setLang('en'); }
});

test('itemCard unset at one bus: "1 bus had", "Yes, it ran"', () => {
  const h = U.itemCard(itemOf('unset', { title: '', crewId: null, busId: null, facts: { n: 1 }, answers: [{ ran: true }, { opens: 'hazriRan' }] }), {});
  assert(h.indexOf('1 bus had crew on the board.') > 0 && h.indexOf('>Yes, it ran<') > 0 && h.indexOf('1 buses') < 0 && h.indexOf('all 1') < 0, h);
});

test('itemCard: a late mark of one\'s own says a reason is needed to take it; another\'s does not', () => {
  const late = itemOf('late', CASES[8][1]);
  const own = U.itemCard(late, { own: true });
  assert(own.indexOf('<p class="hz-item-w">Your own late mark: give a reason to take it.</p><div class="hz-ans">') > 0, own);
  assert.strictEqual(U.itemCard(late, { own: false }).indexOf('Your own late mark'), -1);
  assert.strictEqual(U.itemCard(late, {}).indexOf('Your own late mark'), -1);
  W.setLang('hi');
  try { assert(U.itemCard(late, { own: true }).indexOf('इसे लेने के लिए वजह लिखें।') > 0); } finally { W.setLang('en'); }
});

test('itemCard: closed as a plain yes takes the month from the late mark\'s id, and always disables', () => {
  const late = itemOf('late', Object.assign({}, CASES[8][1], { id: 'late:hz-2026-12-14-k3' }));
  assert(U.itemCard(late, { closed: true }).indexOf('data-why="December 2026 is closed. Only the owner can change it."') > 0);
  const other = U.itemCard(itemOf('seated', CASES[1][1]), { closed: true }).match(/<button[^>]*>/g);
  other.forEach((b) => assert(b.indexOf('aria-disabled="true"') > 0 && b.indexOf('data-why="this night is closed') > 0, b));
});

/* ================================================================= answering, and the question */

/* just enough of an element: attributes, classes, listeners, and the two children the question looks for */
function El(tag) {
  const e = { tagName: tag || 'DIV', attrs: {}, cls: [], on: {}, style: {}, innerHTML: '', value: '', focused: 0 };
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.getAttribute = (k) => (k in e.attrs ? e.attrs[k] : null);
  e.removeAttribute = (k) => { delete e.attrs[k]; };
  e.classList = { add: (c) => e.cls.push(c) };
  e.addEventListener = (n, f) => { e.on[n] = f; };
  e.focus = () => { e.focused++; };
  return e;
}
function card() {
  const c = El('ARTICLE'), btns = [El('BUTTON'), El('BUTTON')];
  c.querySelectorAll = (s) => (s === '.hz-a' ? btns : []);
  c.btns = btns;
  return c;
}

test('answerItem: disabled at once, faded at resolve, with the toast given', async () => {
  const said = [];
  const toast = Kit.toast;
  Kit.toast = (s) => said.push(s);
  try {
    for (const on of [true, false]) {
      online(on);
      const c = card();
      let go;
      const p = U.answerItem({}, c, () => { assert(c.btns.every((b) => b.getAttribute('aria-disabled') === 'true'), 'disabled before run'); return new Promise((r) => { go = r; }); }, 'Ramesh Kumar: On duty');
      assert(c.btns.every((b) => b.getAttribute('aria-disabled') === 'true'));
      assert.deepStrictEqual(c.cls, []);
      go();
      assert.strictEqual(await p, true);
      assert.deepStrictEqual(c.cls, ['sh-gone']);
      assert.strictEqual(said.pop(), on ? 'Ramesh Kumar: On duty' : W.t('shSavedPhone'));
    }
    online(true);
    const c = card();
    assert.strictEqual(await U.answerItem({}, c, () => Promise.reject(new Error('full')), 'x'), false);
    assert(c.btns.every((b) => b.getAttribute('aria-disabled') === null), 'enabled again');
    assert.deepStrictEqual(c.cls, []);
    assert.strictEqual(said.pop(), W.t('shNotSaved'));
  } finally { Kit.toast = toast; online(true); }
});

function picker() {
  const el = El(), body = El(), q = El('INPUT'), label = El('LABEL'), head = El('H3'), rows = [El('BUTTON'), El('BUTTON'), El('BUTTON')];
  q.closest = () => label;
  body.innerHTML = '<div>the list</div>';
  body.querySelector = (s) => (s === '.hz-q-t' ? head : null);
  body.querySelectorAll = () => rows;
  el.querySelector = (s) => (s === '#fl-sp-q' ? q : s === '#fl-sp-body' ? body : null);
  el.contains = () => true;
  /* a tap as Kit.on hears it */
  const tap = (act, args, target) => {
    const b = target || El('BUTTON');
    b.setAttribute('data-act', act);
    if (args) b.setAttribute('data-args', args);
    b.closest = () => b;
    el.on.click({ target: b });
  };
  return { h: { el }, body, q, label, head, rows, tap };
}
const O = { name: 'Ramesh Kumar', seatWord: 'Driver 1', reg: 'RJ14 PA 1023' };

test('askWhy: absent, leave, move in that order, the names filled in, and who goes on only when a name was picked', () => {
  const p = picker();
  U.askWhy(p.h, O);
  const h = p.body.innerHTML;
  assert(h.indexOf('<div class="hz-q hz-in">') === 0);
  assert.deepStrictEqual((h.match(/data-act="hzQ" data-args="\w+"/g) || []).map((s) => s.slice(26, -1)), ['absent', 'leave', 'move']);
  ['Why is Ramesh Kumar leaving the seat?', 'Driver 1 · RJ14 PA 1023 · tonight', 'Back to the list', 'Ramesh Kumar did not come', 'Marked Absent for tonight',
    'Ramesh Kumar is on leave tonight', 'Marked Leave for tonight', 'Only moving Ramesh Kumar', 'No mark'].forEach((w) => assert(h.indexOf(w) > 0, w));
  assert(h.indexOf('<h3 class="hz-q-t" tabindex="-1">') > 0 && h.indexOf('data-act="hzQBack"') > 0);
  assert.strictEqual((h.match(/sh-wrap/g) || []).length, 3);
  assert(h.indexOf('k-t-red') < h.indexOf('k-t-blue') && h.indexOf('k-t-blue') < h.indexOf('k-t-grey'));
  assert.strictEqual(h.indexOf('goes on the seat'), -1);
  assert.strictEqual(p.label.style.display, 'none');
  assert.strictEqual(p.head.focused, 1);
  const p2 = picker();
  U.askWhy(p2.h, Object.assign({ newName: 'Suresh Yadav' }, O));
  assert(p2.body.innerHTML.indexOf('Suresh Yadav goes on the seat.') > 0);
});

test('askWhy: a tap answers and disables the rows; Back puts the list back and answers nothing', async () => {
  const p = picker();
  const got = U.askWhy(p.h, O);
  p.tap('hzQ', 'leave', p.rows[1]);
  assert.strictEqual(await got, 'leave');
  assert(p.rows.every((r) => r.getAttribute('aria-disabled') === 'true'));
  const p2 = picker();
  const back = U.askWhy(p2.h, O);
  p2.tap('hzQBack');
  assert.strictEqual(await back, null);
  assert.strictEqual(p2.body.innerHTML, '<div>the list</div>');
  assert.strictEqual(p2.label.style.display, '');
  assert.strictEqual(p2.q.focused, 1);
});

(async () => {
  let fails = 0;
  for (const t of tests) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { fails++; console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e).split('\n').slice(0, 6).join('\n        ')); }
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ' + tests.length + ' checks passed');
  process.exit(fails ? 1 : 0);
})();
