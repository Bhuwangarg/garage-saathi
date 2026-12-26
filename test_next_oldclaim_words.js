/* Tests for the old tracker's stage and cover words in next/insurewords.js (InsureWords.trackerStage, InsureWords.cover).
 * Run: node test_next_oldclaim_words.js
 * Spec: docs/v2/plan/old-claims-in-app-ui.md 2.4.3 and 5.2; the 13 ids are READ FROM the 5.2 table, not retyped here. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

global.W = require(path.join(__dirname, 'next', 'words.js'));
global.Insure = require(path.join(__dirname, 'v2', 'insure.js'));
const IW = require(path.join(__dirname, 'next', 'insurewords.js'));

let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}

const spec = fs.readFileSync(path.join(__dirname, 'docs', 'v2', 'plan', 'old-claims-in-app-ui.md'), 'utf8');
const sec = spec.slice(spec.indexOf('### 5.2'));
const body = sec.slice(0, sec.indexOf('\n---'));
const rows = {};
body.split('\n').forEach((l) => {
  const m = /^\| `(oc(?:St(?!ateBefore)|Mode)\w+)` \| (.*?) \| (.*?) \|$/.exec(l);
  if (m) rows[m[1]] = { en: m[2], hi: m[3] };
});
const IDS = Object.keys(rows);

test('the spec table has the 13 ids', () => { assert.strictEqual(IDS.length, 13, IDS.join(',')); });

test('each id is its 5.2 row, English and Hindi', () => {
  IDS.forEach((id) => {
    W.setLang('en'); assert.strictEqual(W.t(id), rows[id].en, id + ' en');
    W.setLang('hi'); assert.strictEqual(W.t(id), rows[id].hi, id + ' hi');
  });
  W.setLang('en');
});

test('trackerStage words all 11 codes; survey and surveyed agree', () => {
  W.setLang('en');
  const want = { intimated: 'ocStIntimated', registered: 'ocStRegistered', survey: 'ocStSurvey', surveyed: 'ocStSurvey', docs: 'ocStDocs',
    approved: 'ocStApproved', payment: 'ocStPayment', grievance: 'ocStGrievance', settled: 'ocStSettled', closed: 'ocStClosed', repudiated: 'ocStRepudiated' };
  Object.keys(want).forEach((c) => assert.strictEqual(IW.trackerStage(c), rows[want[c]].en, c));
  assert.strictEqual(IW.trackerStage('surveyed'), IW.trackerStage('survey'));
  assert.strictEqual(IW.trackerStage(' Approved '), 'Approved');
});

test('an unknown stage is shown as written, first letter up; empty is empty', () => {
  assert.strictEqual(IW.trackerStage('weird_code'), 'Weird_code');
  assert.strictEqual(IW.trackerStage(''), '');
  assert.strictEqual(IW.trackerStage(null), '');
});

test('cover joins words with ", " and keeps unknown codes', () => {
  assert.strictEqual(IW.cover(['od', 'tp']), 'Own damage, Third party');
  assert.strictEqual(IW.cover('od, cashless'), 'Own damage, Cashless');
  assert.strictEqual(IW.cover(['od', 'zz']), 'Own damage, zz');
  assert.strictEqual(IW.cover(['od', '', ' ']), 'Own damage');
  assert.strictEqual(IW.cover(null), '');
  assert.strictEqual(IW.cover([]), '');
});

test('in Hindi the Hindi rows come back', () => {
  W.setLang('hi');
  try {
    assert.strictEqual(IW.trackerStage('survey'), rows.ocStSurvey.hi);
    assert.strictEqual(IW.cover(['od', 'tp']), rows.ocModeOD.hi + ', ' + rows.ocModeTP.hi);
  } finally { W.setLang('en'); }
});

if (fails) { console.log('\n' + fails + ' failed'); process.exit(1); }
console.log('\nall ok');
