/* Tests for next/insurewords.js (global InsureWords): the one file that turns Insure's and ClaimRules' codes into words.
 * Run: node test_next_insurewords.js   (needs no browser; exits non-zero on any failure)
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.5, 2.6, 7, 8.1.
 *
 * What it holds:
 *   1. every code the rule modules can answer with has words, in English and in Hindi (the codes are read OUT OF the rule
 *      modules' source, so a code added there and not worded here is red, not forgotten)
 *   2. every word id that v2 also registers (v2/ui/policy.js, v2/ui/claims.js) is the same words, a plural pair as `<id>` and
 *      `<id>One`; the ids that are not in v2 are exactly the spec's new ones
 *   3. the office and the owner are told different things about a refused save (2.6)
 *   4. the TRIPWIRE: one letter changed in one word, and (2) goes red. Without it (2) could be a check that cannot fail
 *
 * Each check was broken once, alone, and watched go red (the mutant is named beside it where it is not the tripwire above). */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const read = (p) => fs.readFileSync(p, 'utf8');

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}

global.W = require(path.join(NEXT, 'words.js'));
global.Insure = require(path.join(ROOT, 'v2', 'insure.js'));
global.ClaimRules = require(path.join(ROOT, 'v2', 'claimrules.js'));
const IW = require(path.join(NEXT, 'insurewords.js'));
const Insure = global.Insure, CR = global.ClaimRules;

const inHindi = (fn) => { W.setLang('hi'); try { return fn(); } finally { W.setLang('en'); } };

/* ---- the source readers ------------------------------------------------------------------------------------------ */

/* the text of one function in a rule module, from its `function name(` to the next function at the same depth */
function region(src, name) {
  const i = src.indexOf('  function ' + name + '(');
  assert.ok(i >= 0, name + ' is not in the module');
  const j = src.indexOf('\n  function ', i + 10);
  return src.slice(i, j < 0 ? undefined : j);
}
const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i);
const all = (re, s) => { const out = []; let m; while ((m = re.exec(s))) out.push(m[1]); return out; };

const insureSrc = read(path.join(ROOT, 'v2', 'insure.js'));
const rulesSrc = read(path.join(ROOT, 'v2', 'claimrules.js'));

/* a word table, `var WORDS = { ... };`, read out of a script as the object it is (literals only) */
function tableOf(src) {
  const i = src.indexOf('var WORDS = {');
  assert.ok(i >= 0, 'no WORDS table');
  const j = src.indexOf('\n  };', i);
  return vm.runInNewContext('(' + src.slice(i + 'var WORDS = '.length, j + 4) + ')');
}

/* what is wrong between a Next table and v2's: ids that differ, and ids v2 has not. A plural pair in v2's table is `<id>` and `<id>One` */
function flat(table) {
  const out = {};
  Object.keys(table).forEach((id) => {
    const w = table[id];
    if (w.en && typeof w.en === 'object') {
      out[id] = { en: w.en.other, hi: typeof w.hi === 'string' ? w.hi : w.hi.other };
      out[id + 'One'] = { en: w.en.one, hi: typeof w.hi === 'string' ? w.hi : w.hi.one };
    } else out[id] = { en: w.en, hi: w.hi };
  });
  return out;
}
const v2 = Object.assign({}, flat(tableOf(read(path.join(ROOT, 'v2', 'ui', 'policy.js')))), flat(tableOf(read(path.join(ROOT, 'v2', 'ui', 'claims.js')))));
function problems(nextSrc) {
  const mine = tableOf(nextSrc), bad = [], fresh = [];
  Object.keys(mine).forEach((id) => {
    if (!v2[id]) { fresh.push(id); return; }
    if (v2[id].en !== mine[id].en || v2[id].hi !== mine[id].hi) bad.push(id);
  });
  return { bad, fresh };
}
const NEW_IDS = ['inRefChanged', 'inRefNow', 'inRefPlain', 'inRefOwn', 'inRefTake', 'inRefIns', 'inRefAgain', 'inRefLeave', 'inRefHead', 'inRefShort', 'inRefRow', 'inRefInsRow', 'inRefGarage',
  /* the old-claims slice's 13 words (old-claims-in-app-ui.md 5.2) live here, not in v2's claims.js, so they are new ids */
  'ocStIntimated', 'ocStRegistered', 'ocStSurvey', 'ocStDocs', 'ocStApproved', 'ocStPayment', 'ocStGrievance', 'ocStSettled', 'ocStClosed', 'ocStRepudiated', 'ocModeOD', 'ocModeTP', 'ocModeCashless'];

/* ---- 1. every code has words ------------------------------------------------------------------------------------- */

const CODES = {
  formReason: uniq(all(/code: '(\w+)'/g, region(insureSrc, 'formReason'))).concat(uniq(all(/code: '(\w+)'/g, region(rulesSrc, 'insurerProblem'))).filter((c) => c === 'noName' || c === 'sameName')),
  formWarnings: uniq(all(/code: '(\w+)'/g, region(insureSrc, 'formWarnings'))),
  offProblem: uniq(all(/return '(\w+)'/g, region(insureSrc, 'offProblem'))),
  stage: uniq(all(/return '(\w+)'/g, region(rulesSrc, 'stageOf'))),
  closed: all(/'(\w+)'/g, /var CLOSE_HOW = \[([^\]]*)\]/.exec(rulesSrc)[1]),
  stepProblem: uniq(all(/'((?:need|bad)\w+)'/g, region(rulesSrc, 'stepProblem'))),
  insurerProblem: uniq(all(/code: '(\w+)'/g, region(rulesSrc, 'insurerProblem')))
};

test('the readers found the codes they are meant to (so the checks below are not over an empty list)', () => {
  assert.deepStrictEqual(CODES.formReason.sort(), ['needExpiry', 'needNumber', 'needRupees', 'noName', 'sameName', 'startAfter']);
  assert.deepStrictEqual(CODES.formWarnings.sort(), ['oddLength', 'past', 'sameAsOld', 'sameNumber']);
  assert.deepStrictEqual(CODES.offProblem.sort(), ['needReason', 'needWhy']);
  assert.deepStrictEqual(CODES.stage.sort(), ['approved', 'estimate', 'number', 'paid', 'surveyed', 'told']);
  assert.deepStrictEqual(CODES.closed.sort(), ['notclaimed', 'rejected', 'settled', 'withdrawn']);
  assert.deepStrictEqual(CODES.stepProblem.sort(), ['badAmount', 'badPhone', 'needApproved', 'needDate', 'needEstimate', 'needGarage', 'needPaid', 'needSurvey', 'needWhy']);
  assert.deepStrictEqual(CODES.insurerProblem.sort(), ['badCopy', 'badHours', 'badMail', 'noName', 'sameName']);
});

function wordedBoth(fn, what) {
  const en = fn();
  assert.ok(en && typeof en === 'string', what + ' has no English');
  const hi = inHindi(fn);
  assert.ok(hi && typeof hi === 'string', what + ' has no Hindi');
  assert.ok(!/\{\w+\}/.test(en) && !/\{\w+\}/.test(hi), what + ' left a {value} unfilled: ' + en + ' | ' + hi);
}

test('every form reason, form warning and off-the-road code has words in both languages', () => {
  CODES.formReason.forEach((c) => wordedBoth(() => IW.formWhy({ code: c }), 'formWhy ' + c));
  CODES.formWarnings.forEach((c) => wordedBoth(() => IW.formWarning({ code: c, vals: { reg: 'RJ14 PA 0001', n: 30 } }), 'formWarning ' + c));
  CODES.offProblem.forEach((c) => wordedBoth(() => IW.offWhy(c), 'offWhy ' + c));
  assert.strictEqual(IW.formWhy({ code: 'nothing' }), '', 'a code nobody worded is blank, not a made-up word');
  assert.strictEqual(IW.formWhy(null), '');
});

test('every claim stage, closing, step problem and insurer problem has words in both languages', () => {
  CODES.stage.forEach((c) => wordedBoth(() => IW.stage({ code: c, closed: false, tone: 'neutral' }).text, 'stage ' + c));
  CODES.closed.forEach((c) => wordedBoth(() => IW.stage({ code: c, closed: true, date: '2026-03-01', tone: 'neutral' }).text, 'closed ' + c));
  CODES.stepProblem.forEach((c) => wordedBoth(() => IW.stepWhy(c), 'stepWhy ' + c));
  CODES.insurerProblem.forEach((c) => wordedBoth(() => IW.insurerWhy({ code: c, arg: 'a@b' }), 'insurerWhy ' + c));
  assert.ok(IW.insurerWhy({ code: 'badMail', arg: 'x@@y' }).indexOf('x@@y') >= 0, 'the address it names is in the sentence');
  assert.ok(IW.insurerWhy({ code: 'badCopy', arg: 'q@@r' }).indexOf('q@@r') >= 0);
});

test('every state Insure.stateOf can answer has a line and a badge in both languages; a day that is not known is not drawn', () => {
  const paper = (day) => ({ expiry: day, number: 'N' });
  const cases = [
    [{ state: 'expired', days: 3, paper: paper('2026-12-01') }, 'red', 'Expired'],
    [{ state: 'expired', days: null, paper: paper(null) }, 'red', 'Expired'],
    [{ state: 'none', days: null, paper: null }, 'amber', 'None'],
    [{ state: 'soon', days: 30, urgent: false, paper: paper('2027-01-16') }, 'amber', '30 days'],
    [{ state: 'soon', days: 10, urgent: true, paper: paper('2026-12-27') }, 'red', '10 days'],
    [{ state: 'soon', days: 0, urgent: true, paper: paper('2026-12-17') }, 'red', '0 days'],
    [{ state: 'insured', days: 200, paper: paper('2027-07-05') }, 'green', 'Insured'],
    [{ state: 'offroad', offroad: { reason: 'sold' }, paper: null }, 'grey', 'Off road'],
    [{ state: 'insured', days: 200, paper: paper('2027-07-05'), notSeen: true }, 'grey', 'Not seen']
  ];
  cases.forEach((c) => {
    const s = IW.state(c[0]);
    assert.ok(s.line, JSON.stringify(c[0]) + ' has no line');
    assert.strictEqual(s.tone, c[1], c[0].state + ' tone');
    assert.strictEqual(s.badge.text, c[2], c[0].state + ' badge');
    assert.strictEqual(s.badge.tone === 'grey' || s.badge.tone === s.tone, true);
    const h = inHindi(() => IW.state(c[0]));
    assert.ok(h.line && h.badge.text, 'no Hindi for ' + c[0].state);
  });
  assert.strictEqual(IW.state({ state: 'soon', days: 1, urgent: true, paper: paper('2026-12-18') }).badge.text, '1 day', 'one day is "1 day"');
  assert.strictEqual(IW.state({ state: 'soon', days: 0, paper: paper('2026-12-17') }).line, 'Runs out today');
  assert.ok(/Expired 1 Dec 2026, 3 days ago/.test(IW.state(cases[0][0]).line), IW.state(cases[0][0]).line);
  assert.strictEqual(IW.state({ state: 'expired', paper: paper(null) }).line, 'Run-out date not recorded');
  assert.strictEqual(IW.state({ state: 'offroad', offroad: { reason: 'other', otherWhy: 'Gone to Delhi' } }).line, 'Not on the road: Gone to Delhi');
  assert.strictEqual(IW.state(null).badge, null, 'no state, no badge');
  /* ClaimRules.stageInfo and hours, read as the rule modules answer them (not as this file's own idea of their shape) */
  assert.deepStrictEqual(IW.stage(CR.stageInfo({ claimNo: 'C1' }, Date.now())), { text: 'Claim number in', tone: 'grey' });
  assert.deepStrictEqual(IW.stage(CR.stageInfo({ closed: { how: 'settled', date: '2026-03-01' } }, Date.now())), { text: 'Settled 1 Mar 2026', tone: 'green' });
  assert.deepStrictEqual(IW.stage(CR.stageInfo({ closed: { how: 'rejected', date: '2026-03-01' } }, Date.now())).tone, 'red');
  assert.strictEqual(IW.hours(CR.hours(0, 48, 31 * 3600000)), '17 hours left');
  assert.strictEqual(IW.hours({ late: false, under: true, n: 0 }), 'Less than an hour left');
  assert.strictEqual(IW.hours({ late: true, under: false, n: 1 }), '1 hour late');
  assert.strictEqual(IW.hours({ late: true, under: false, n: 5 }), '5 hours late');
  assert.strictEqual(IW.hours(null), '');
});

test('the words around them: a day, a time, a period, what is missing, why a bus is off the road', () => {
  assert.strictEqual(IW.day('2027-03-14'), '14 Mar 2027');
  assert.strictEqual(IW.day('nonsense'), '', 'a day that is not a day is blank');
  assert.strictEqual(IW.date(NaN), '');
  assert.strictEqual(IW.time(new Date(2026, 11, 17, 9, 5).getTime()), '09:05');
  assert.strictEqual(IW.period('2026-03-15', '2027-03-14'), '15 Mar 2026 to 14 Mar 2027');
  assert.strictEqual(IW.period(null, '2027-03-14'), 'to 14 Mar 2027');
  assert.strictEqual(IW.missing({ missing: ['insurer', 'premium'] }), 'Missing: insurer, premium.');
  assert.strictEqual(IW.missing({ missing: [] }), '');
  assert.strictEqual(IW.offReason('scrapped'), 'Scrapped');
  assert.strictEqual(IW.offReason('other', ' Waiting for the RTO '), 'Waiting for the RTO');
  Insure.OFF_REASONS.forEach((r) => assert.ok(IW.offReason(r, 'x'), r + ' has no word'));
  assert.strictEqual(IW.say('poBDays', null, 1), '1 day');
  assert.strictEqual(IW.say('poBDays', null, 2), '2 days');
  assert.strictEqual(IW.say('poBDays', { n: 1 }), '1 day', 'n in the values is the count');
  assert.strictEqual(IW.say('poSubExpired', { date: 'D' }, 1), 'Expired D, 1 day ago');
  assert.strictEqual(IW.say('poNoNumber'), '(no number)', 'an id with no One form is said as it is');
  assert.throws(() => IW.say('poNoSuchWord'), /unregistered/, 'an unregistered id throws, loudly');
});

/* ---- 2. the same words as v2, and the tripwire ---------------------------------------------------------------------- */

const mySrc = read(path.join(NEXT, 'insurewords.js'));

test('every id v2 also registers is identical to v2\'s table, and the rest are the spec\'s new ones', () => {
  const p = problems(mySrc);
  assert.deepStrictEqual(p.bad, [], 'words that differ from v2\'s: ' + p.bad.join(', '));
  assert.deepStrictEqual(p.fresh.sort(), NEW_IDS.slice().sort());
  assert.ok(Object.keys(tableOf(mySrc)).length - p.fresh.length > 60, 'too few shared ids to mean anything');
});

test('TRIPWIRE: one letter changed in one word is caught (in English, in Hindi, and in a plural form)', () => {
  const flip = (from, to) => { assert.ok(mySrc.indexOf(from) >= 0, from); return mySrc.replace(from, to); };
  const en = problems(flip("en: 'Expired'", "en: 'Expirec'"));
  assert.deepStrictEqual(en.bad, ['poBExpired'], 'an English letter went unseen');
  const hi = problems(flip("hi: 'खत्म' }", "hi: 'खत्त' }"));
  assert.ok(hi.bad.indexOf('poBExpired') >= 0, 'a Hindi letter went unseen');
  const one = problems(flip("en: '1 day'", "en: '1 dax'"));
  assert.deepStrictEqual(one.bad, ['poBDaysOne'], 'a plural form went unseen');
  /* and the load-time one: the same id, other words, is refused by W itself */
  assert.throws(() => W.register({ poBExpired: { en: 'Expirec', hi: 'खत्म' } }), /already registered with different words/);
});

test('every word registered has English and Hindi (nothing pending), and the ones in the spec are all there', () => {
  const have = W.all();
  assert.deepStrictEqual(W.missing(), [], 'pending words: ' + W.missing().join(', '));
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const sec = spec.slice(spec.indexOf('### 8.1 `next/insurewords.js`'), spec.indexOf('### 8.2 '));
  const ids = all(/^\| `(\w+)`(?: new)? \|/gm, sec);
  assert.ok(ids.length > 80, 'read ' + ids.length + ' rows of the spec table');
  ids.forEach((id) => assert.ok(have[id] && have[id].en && have[id].hi, id + ' is not registered with both languages'));
});

/* the spec's own 8.1 table, row by row: the English and the Hindi it gives, read from the document (inRefGarage is the
   controller's ruling after the spec was written, so it is in no row) */
const specSrc = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
const specRows = {};
specSrc.slice(specSrc.indexOf('### 8.1 `next/insurewords.js`'), specSrc.indexOf('### 8.2 ')).split('\n').forEach((l) => {
  const m = /^\| `(\w+)`(?: new)? \| (.*) \| (.*) \|$/.exec(l);
  if (m) specRows[m[1]] = { en: m[2], hi: m[3] };
});
function specProblems(nextSrc) {
  const mine = tableOf(nextSrc), bad = [];
  Object.keys(specRows).forEach((id) => { if (!mine[id] || mine[id].en !== specRows[id].en || mine[id].hi !== specRows[id].hi) bad.push(id); });
  return bad;
}

test('every word of the spec\'s 8.1 table is, in English and in Hindi, the text of its row (the new inRef* ones included)', () => {
  assert.ok(Object.keys(specRows).length > 80, 'read ' + Object.keys(specRows).length + ' rows');
  NEW_IDS.filter((id) => id !== 'inRefGarage' && !/^oc(St|Mode)/.test(id)).forEach((id) => assert.ok(specRows[id], id + ' is not a row of 8.1'));
  assert.deepStrictEqual(specProblems(mySrc), []);
  assert.ok(tableOf(mySrc).inRefGarage.en && tableOf(mySrc).inRefGarage.hi, 'inRefGarage has both languages');
});

test('TRIPWIRE: one letter changed in a new inRef word, or in an old one, goes red against the spec\'s table', () => {
  const flip = (from, to) => { assert.ok(mySrc.indexOf(from) >= 0, from); return mySrc.replace(from, to); };
  assert.deepStrictEqual(specProblems(flip("en: 'This is what is stored now.'", "en: 'This is what is stored nox.'")), ['inRefNow']);
  assert.deepStrictEqual(specProblems(flip("en: 'Leave it as it is'", "en: 'Leave it as it iz'")), ['inRefLeave']);
  assert.deepStrictEqual(specProblems(flip("en: 'Choose why.'", "en: 'Choose whx.'")), ['poOffNeed']);
  assert.ok(specProblems(flip("hi: 'पहले किसी और ने बदल दिया'", "hi: 'पहले किसी और ने बदल दिए'")).indexOf('inRefShort') >= 0, 'a Hindi letter went unseen');
});

/* ---- 3. a refused save: the office and the owner are told different things (2.6) ---------------------------------- */

const buses = [
  { id: 'b1', regNo: 'RJ00 XX 0001', docs: [{ type: 'Insurance', number: 'TEST-0001', expiry: Date.UTC(2027, 0, 1) }] },
  { id: 'b2', regNo: 'RJ00 XX 0002', docs: [] },
  { id: 'b3', regNo: 'RJ00 XX 0003', docs: [] }
];
const R = (key, reason, by) => ({ key, store: key.split('|')[0], id: key.split('|')[1], reason: reason || 'stale-unresolved', by: by === undefined ? 'u1' : by });

test('the office and the owner get different words for the same refused save (the office\'s copy was replaced; the owner\'s is still there)', () => {
  const list = [R('buses|b1')];
  const office = IW.refusals(list, buses, 'office', 'u1'), owner = IW.refusals(list, buses, 'owner', 'u1'), sup = IW.refusals(list, buses, 'supervisor', 'u1');
  assert.strictEqual(office.length, 1); assert.strictEqual(owner.length, 1);
  assert.strictEqual(office[0].kind, 'changed'); assert.strictEqual(owner[0].kind, 'own'); assert.strictEqual(sup[0].kind, 'own');
  assert.strictEqual(office[0].line, 'Not saved: somebody else changed RJ00 XX 0001\'s policy first.');
  assert.strictEqual(owner[0].line, office[0].line, 'the first line is the same: it is the second that must not mix the two up');
  assert.strictEqual(office[0].more, 'This is what is stored now.');
  assert.strictEqual(owner[0].more, 'This device still shows what you entered.');
  assert.notStrictEqual(office[0].more, owner[0].more);
  assert.deepStrictEqual(office[0].keys, ['buses|b1']);
  assert.strictEqual(office[0].busId, 'b1'); assert.strictEqual(office[0].reg, 'RJ00 XX 0001');
});

test('a bus refused with a policy record is one row; the office is not told "this is what is stored" when its policy is refused too', () => {
  const list = [R('buses|b1'), R('policies|po-b1-2027-01-01'), R('policies|off-b2'), R('policies|hand-b3', 'stale-unresolved')];
  const office = IW.refusals(list, buses, 'office', 'u1');
  assert.deepStrictEqual(office.map((r) => r.busId), ['b1', 'b2', 'b3'], 'one row a bus, in the order the keys came');
  assert.deepStrictEqual(office[0].keys, ['buses|b1', 'policies|po-b1-2027-01-01']);
  assert.strictEqual(office[0].more, '', 'with the policy refused too, "what is stored now" is not said');
  assert.strictEqual(office[1].more, '');
  const owner = IW.refusals(list, buses, 'owner', 'u1');
  assert.deepStrictEqual(owner.map((r) => r.more), ['This device still shows what you entered.', 'This device still shows what you entered.', 'This device still shows what you entered.']);
});

test('a refusal for any other reason is plain, with the server\'s sentence as it came; the insurers are a row of their own', () => {
  const rows = IW.refusals([R('buses|b1', 'invalid: premium too long'), R('meta|garage'), R('meta|garage', 'nope')], buses, 'owner', 'u1');
  assert.strictEqual(rows[0].kind, 'plain');
  assert.strictEqual(rows[0].line, 'Not saved: the server did not accept this change to RJ00 XX 0001.');
  assert.strictEqual(rows[0].more, 'invalid: premium too long');
  assert.strictEqual(rows[1].kind, 'insurer'); assert.strictEqual(rows[1].busId, null);
  assert.strictEqual(rows[1].line, 'The insurer was not saved: somebody else changed the insurers first. Choose it again.');
  assert.strictEqual(rows[2].kind, 'plain');
});

test('the garage\'s settings are an insurer choice only when it was the insurers that were changed', () => {
  const said = (fields) => IW.refusals([Object.assign(R('meta|garage', 'only the owner sets the rates'), { fields })], buses, 'owner', 'u1').length;
  assert.deepStrictEqual([['rates'], ['name', 'phone'], ['insurers'], ['policyInsurer/AB12'], ['rates', 'insurers']].map(said), [0, 0, 1, 1, 1]);
  assert.deepStrictEqual([null, []].map(said), [1, 1], 'one kept from before the fields were');
});

test('a refused meta|garage never draws an empty registration: stale or not, its line names the insurers, not a bus', () => {
  const stale = IW.refusals([R('meta|garage')], buses, 'owner', 'u1')[0];
  const other = IW.refusals([R('meta|garage', 'invalid: bad address')], buses, 'owner', 'u1')[0];
  assert.strictEqual(other.kind, 'plain'); assert.strictEqual(other.busId, null);
  assert.strictEqual(other.line, 'Not saved: the server did not take this change to the insurers.');
  assert.strictEqual(other.more, 'invalid: bad address');
  [stale, other].forEach((r) => [r.line, r.more].forEach((t) => {
    assert.ok(!/ \.$|to \.|\{\w+\}/.test(t), 'empty registration or unfilled value in: ' + t);
  }));
  inHindi(() => assert.ok(IW.refusals([R('meta|garage', 'x')], buses, 'owner', 'u1')[0].line.length > 10));
});

test('left out: a key somebody else wrote, a bus with no policy and none refused, and a record that is not insurance\'s', () => {
  const list = [R('buses|b1', 'stale-unresolved', 'u2'), R('buses|b2'), R('policies|off-b3', 'stale-unresolved', 'u2'), R('fuel|f1'), R('jobcards|j1'), R('meta|other'), R('buses|ghost')];
  assert.deepStrictEqual(IW.refusals(list, buses, 'owner', 'u1'), []);
  /* his own key with no author recorded is still his to see */
  assert.strictEqual(IW.refusals([R('buses|b1', 'stale-unresolved', '')], buses, 'owner', 'u1').length, 1);
  /* a bus the list does not have is still said, by its id, when a policy of it is refused */
  assert.strictEqual(IW.refusals([R('policies|off-gone')], buses, 'office', 'u1')[0].reg, 'gone');
  /* who he is, and his role, default to S.user */
  global.S = { user: { id: 'u1', role: 'office' } };
  try { assert.strictEqual(IW.refusals([R('buses|b1')], buses)[0].kind, 'changed'); } finally { delete global.S; }
});

console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
process.exit(fails ? 1 : 0);
