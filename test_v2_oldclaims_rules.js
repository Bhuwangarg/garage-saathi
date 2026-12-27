/* Tests for the old-claim rules of v2/claimrules.js (old-claims-in-app-contract.md 4.3, 7.3, 9e; UI 2.1, 2.3, 2.5, 7).
 * Run: node test_v2_oldclaims_rules.js
 *
 * Loaded in a vm context with no DB, no Sync and no page, as test_v2_claimrules.js loads it: a rule that reached for
 * any of them would throw. test_old_claims_terms.json is read only: the server's test_old_claims_rules.py runs the same
 * cases through old_claims.py, so the two halves answer alike. Every id, name, registration, phone and Drive id here is
 * made up (the repo is public).
 *
 * The last block breaks the file three ways and wants the named check red each time: a mutant that dies of a stray
 * error has not been caught, only a failed assertion counts.
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, 'v2', 'claimrules.js'), 'utf8');
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'test_old_claims_terms.json'), 'utf8'));
const load = (src) => { const cx = vm.createContext({ console }); vm.runInContext(src, cx); return cx.ClaimRules; };

const DAY = 86400000;
const NOW = Date.parse('2026-12-26T12:00:00+05:30');
const at = (day) => Date.parse(day + 'T12:00:00+05:30');
const J = (x) => JSON.parse(JSON.stringify(x));   // the context's objects are another realm's: compared by value
const QUEUE = [];
const check = (name, fn) => QUEUE.push([name, fn]);

// ---- the shared fixture, through the JS half
check('fixture: tracker ids', (CR) => FIX.trackerIds.forEach((c) => assert.strictEqual(CR.oldIdOf(c.in) !== null, c.ok, JSON.stringify(c.in))));
check('fixture: tracker id gives its claim id, trimmed, case kept', (CR) => {
  assert.strictEqual(CR.oldIdOf(' Trk-9 '), 'cl-old-Trk-9');
  assert.strictEqual(CR.oldIdOf(null), null);
});
check('fixture: drive ids', (CR) => FIX.driveIds.forEach((c) => assert.strictEqual(CR.driveIdOk(c.in), c.ok, JSON.stringify(c.in))));
check('fixture: stages', (CR) => FIX.stages.forEach((c) => assert.strictEqual(CR.openStage(c.in), c.open, JSON.stringify(c.in))));
check('fixture: claim number keys', (CR) => FIX.claimNoKeys.forEach((c) => assert.strictEqual(CR.claimNoKey(c.in), c.key, JSON.stringify(c.in))));
check('fixture: every judge case, outcome, code, field and match', (CR) => {
  assert(FIX.judge.length >= 30, 'the fixture has shrunk');
  FIX.judge.forEach((c) => {
    const claims = (c.ctx.claims || []).concat((c.ctx.exists || []).map((id) => ({ id })));
    const got = CR.oldJudge(c.item, { claims, buses: c.ctx.buses || [], now: at(c.ctx.today) });
    const want = { added: 'bring', refused: 'left', already: 'already' }[c.expect.outcome];
    assert.strictEqual(got.outcome, want, c.name);
    assert.strictEqual(got.code, c.expect.code || null, c.name + ' code');
    if (c.expect.field) assert.strictEqual(got.field, c.expect.field, c.name + ' field');
    if (c.expect.match) assert.deepStrictEqual(J(got.match), c.expect.match, c.name + ' match');
  });
});

// ---- Drive links
check('driveLink builds the two links, and only from a checked id', (CR) => {
  assert.strictEqual(CR.driveLink('Ab_-Cd0123', 'file'), 'https://drive.google.com/file/d/Ab_-Cd0123/view');
  assert.strictEqual(CR.driveLink('Ab_-Cd0123', 'folder'), 'https://drive.google.com/drive/folders/Ab_-Cd0123');
  assert.strictEqual(CR.driveLink('Ab_-Cd0123', 'other'), null);
  assert.strictEqual(CR.driveLink('Ab_-Cd0123'), null);
  ['aaaaaaaaa', 'a'.repeat(101), 'abc/defghij', 'javascript:alert(1)', 'https://drive.google.com/file/d/aaaaaaaaaa/view', '', null, 12345678901]
    .forEach((id) => { assert.strictEqual(CR.driveLink(id, 'file'), null, String(id)); assert.strictEqual(CR.driveLink(id, 'folder'), null); });
  assert.notStrictEqual(CR.driveLink('a'.repeat(10), 'file'), null);
  assert.notStrictEqual(CR.driveLink('a'.repeat(100), 'folder'), null);
});
check('driveIdFrom reads a bare id and Drive and Docs links, and nothing else', (CR) => {
  const id = 'Qw3_rT-y9Z';
  assert.strictEqual(CR.driveIdFrom(' ' + id + ' '), id);
  assert.strictEqual(CR.driveIdFrom('https://drive.google.com/file/d/' + id + '/view?usp=sharing'), id);
  assert.strictEqual(CR.driveIdFrom('https://drive.google.com/drive/folders/' + id + '?usp=sharing'), id);
  assert.strictEqual(CR.driveIdFrom('https://drive.google.com/drive/u/0/folders/' + id), id);
  assert.strictEqual(CR.driveIdFrom('https://drive.google.com/open?id=' + id), id);
  assert.strictEqual(CR.driveIdFrom('https://drive.google.com/open?x=1&id=' + id + '&y=2'), id);
  assert.strictEqual(CR.driveIdFrom('https://docs.google.com/document/d/' + id + '/edit'), id);
  [null, 5, '', 'short', 'https://example.com/file/d/' + id + '/view', 'http://drive.google.com/file/d/' + id + '/view',
   'https://drive.google.com.example.com/file/d/' + id + '/view', 'https://drive.google.com@example.com/file/d/' + id + '/view',
   'https://drive.google.com/file/d/short/view', 'https://drive.google.com/', 'https://drive.google.com',
   'javascript:alert(1)//drive.google.com/file/d/' + id].forEach((v) => assert.strictEqual(CR.driveIdFrom(v), null, String(v)));
});
check('the frontend names are the same rules, not copies', (CR) => {
  assert.strictEqual(CR.OLD_PREFIX, 'cl-old-');
  assert.strictEqual(CR.driveIdOf, CR.driveIdFrom);
  assert.strictEqual(CR.DRIVE_ID.source, '^[A-Za-z0-9_-]{10,100}$');
  assert(CR.DRIVE_ID.test('aaaaaaaaaa') && !CR.DRIVE_ID.test('aaaaaaaaa'));
  assert.strictEqual(CR.isOld({ id: 'cl-old-X1' }), true);
  assert.strictEqual(CR.isOld({ id: 'cl-X1' }), false);
  assert.strictEqual(CR.isOld(null), false);
});

// ---- reading the file
check('oldRead: each refusal and the two ways through', (CR) => {
  const code = (s) => CR.oldRead(s).code;
  assert.strictEqual(code('not json {'), 'bad_file');
  assert.strictEqual(code(undefined), 'bad_file');
  assert.strictEqual(code('{"a":1}'), 'not_claims');
  assert.strictEqual(code('7'), 'not_claims');
  assert.strictEqual(code('[1,"x",null]'), 'not_claims');
  assert.strictEqual(code('[]'), 'empty');
  assert.strictEqual(code('{"claims":[]}'), 'empty');
  const many = (n) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: 'TRK-' + i })));
  const r = CR.oldRead(many(2001));
  assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 'too_many'); assert.strictEqual(r.n, 2001);
  const ok = CR.oldRead(many(2000));
  assert.strictEqual(ok.ok, true); assert.strictEqual(ok.records.length, 2000);
  const wrapped = CR.oldRead('{"claims":[1,{"id":"AB"}]}');
  assert.strictEqual(wrapped.ok, true); assert.strictEqual(wrapped.records.length, 2);
});

// ---- one record into the contract's OldClaimIn
const FULL = {
  id: ' TRK-200 ', stage: ' Survey ', intimatedOn: '2026-11-02', registeredOn: '2026-11-03', timeline: ['2026-10-31'],
  vehicle: ' MP09 ZZ 1111 ', accidentDate: '2026-10-30', place: 'NH-3', claimNo: ' CL-9 ', insurer: 'Made Up Ins', office: 'Indore',
  policyNo: 'P-1', driver: 'A Driver', mode: ['OD', 'TP'], workshop: 'W', docsPending: ['RC copy'], lastMail: '2026-11-20',
  surveyor: 'Rao Made 98765 43210', amountClaimed: 45000, nextAction: 'Chase', nextDue: '2026-12-30',
  grievance: { token: 'G1', filed: '2026-12-01', replyDue: '2027-01-05' },
  fileLink: 'https://drive.google.com/file/d/aaaaaaaaaa/view', folderLink: 'not a link'
};
check('oldIn: a full record into every key of OldClaimIn', (CR) => {
  const r = CR.oldIn(FULL, 3);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(J(r.linksOff), ['folder']);
  assert.deepStrictEqual(J(r.item), {
    trackerId: 'TRK-200', stage: 'survey', toldOn: '2026-11-02', registeredOn: '2026-11-03', accidentDay: '2026-10-30',
    vehicle: 'MP09 ZZ 1111', place: 'NH-3', claimNo: 'CL-9', insurer: 'Made Up Ins', office: 'Indore', workshop: 'W', policyNo: 'P-1',
    driver: 'A Driver', mode: ['od', 'tp'], docsPending: ['RC copy'], lastMailOn: '2026-11-20', fileId: 'aaaaaaaaaa', folderId: null,
    surveyor: { name: 'Rao Made', phone: '98765 43210' }, amountClaimed: 45000,
    nextAction: { text: 'Chase', due: '2026-12-30', grievance: { token: 'G1', filed: '2026-12-01', replyDue: '2027-01-05' } }
  });
  assert.strictEqual(CR.oldJudge(r.item, { claims: [], buses: [], now: NOW }).outcome, 'bring');
});
check('oldIn: the told day falls back intimatedOn, registeredOn, earliest timeline date', (CR) => {
  const told = (o) => CR.oldIn(Object.assign({ id: 'AB1', stage: 'survey' }, o), 0).item.toldOn;
  assert.strictEqual(told({ intimatedOn: '2026-11-02', registeredOn: '2026-11-03', timeline: ['2026-10-01'] }), '2026-11-02');
  assert.strictEqual(told({ registeredOn: '2026-11-03', timeline: ['2026-10-01'] }), '2026-11-03');
  assert.strictEqual(told({ intimatedOn: 'soon', registeredOn: '2026-11-03' }), '2026-11-03');
  assert.strictEqual(told({ timeline: ['2026-10-05', '2026-09-30', 'junk', { date: '2026-10-01' }] }), '2026-09-30');
  // the real tracker's timeline entries are { d, t }
  assert.strictEqual(told({ timeline: [{ d: '2026-10-05', t: 'mailed' }, { d: '2026-09-28', t: 'intimated' }, { t: 'no day' }] }), '2026-09-28');
  // a value that is there and unreadable is kept as written (null is for blank alone), and oldJudge then names the field
  assert.strictEqual(told({ timeline: ['junk'] }), 'junk');
  assert.strictEqual(told({ intimatedOn: '01/03/2025' }), '01/03/2025');
  assert.strictEqual(told({ intimatedOn: '', registeredOn: '  ', timeline: [] }), null);
  assert.strictEqual(told({ timeline: [{ d: '2025-3-1', t: 'x' }] }), '2025-3-1');
  assert.strictEqual(told({ intimatedOn: '1 Mar 2025', timeline: [{ d: '2025-03-04' }] }), '2025-03-04', 'a readable day anywhere wins');
  ['01/03/2025', '1 Mar 2025'].forEach((v) => {
    const j = CR.oldJudge(CR.oldIn({ id: 'AB1', stage: 'survey', intimatedOn: v }, 0).item, { claims: [], now: NOW });
    assert.deepStrictEqual([j.outcome, j.code, j.field], ['left', 'bad_record', 'toldOn'], v);
  });
  assert.strictEqual(told({}), null);
  const j = CR.oldJudge(CR.oldIn({ id: 'AB1', stage: 'survey' }, 0).item, { claims: [], now: NOW });
  assert.strictEqual(j.outcome, 'bring', 'no told day: the claim comes in, it is not refused');
  assert.strictEqual(CR.oldIn({ id: 'AB1', stage: 'survey' }, 0).item.toldOn, null);
});
check('oldIn: the surveyor splits on a trailing 10 to 15 character phone with 10 digits', (CR) => {
  const sv = (s) => CR.oldIn({ id: 'AB1', stage: 'survey', surveyor: s }, 0).item.surveyor;
  assert.deepStrictEqual(J(sv('Rao 9876543210')), { name: 'Rao', phone: '9876543210' });
  assert.deepStrictEqual(J(sv('Rao - +91 98765 43210')), { name: 'Rao', phone: '+91 98765 43210' });
  assert.deepStrictEqual(J(sv('Rao 98765')), { name: 'Rao 98765', phone: '' });
  assert.deepStrictEqual(J(sv('9876543210')), { name: '9876543210', phone: '9876543210' });
  assert.strictEqual(sv(''), null);
  assert.strictEqual(sv(null), null);
});
check('oldIn: not a record', (CR) => {
  [null, 5, 'x', [], {}, { id: '' }, { id: '  ' }].forEach((v) => assert.deepStrictEqual(J(CR.oldIn(v, 4)), { ok: false, code: 'not_record', index: 4 }, JSON.stringify(v)));
  assert.strictEqual(CR.oldIn({ id: 77 }, 0).item.trackerId, '77');
});

// ---- a whole file against a device
check('oldPlan: 8 records, the groups and their order, a cl-old- tombstone counts as already', (CR) => {
  const base = { stage: 'survey', toldOn: null, intimatedOn: '2026-11-02' };
  const rec = (o) => Object.assign({}, base, o);
  const records = [
    rec({ id: 'A1', accidentDate: '2026-10-01' }),
    rec({ id: 'A2', accidentDate: '2026-11-15', vehicle: 'MP 09 ZZ 1111', insurer: 'Made Up Ins', fileLink: 'bad' }),
    rec({ id: 'T2', accidentDate: '2026-08-01' }),
    rec({ id: 'A3', stage: 'Settled', accidentDate: '2026-09-01' }),
    rec({ id: 'A4', claimNo: 'same-1', accidentDate: '2026-09-10' }),
    null,
    rec({ id: 'A5' }),
    rec({ id: 'A1', accidentDate: '2026-10-01' })
  ];
  const ctx = {
    now: NOW,
    claims: [{ id: 'cl-old-T2', _deleted: true }, { id: 'cl-77', claimNo: 'SAME-1', busId: 'b-1', accidentAt: at('2026-03-10') }],
    buses: [{ id: 'b-1', regNo: 'MP09ZZ1111' }]
  };
  const p = CR.oldPlan(records, ctx), ids = (l) => J(l).map((e) => (e.item ? e.item.trackerId : '#' + e.index));
  assert.strictEqual(p.inFile.length, 8);
  assert.deepStrictEqual(ids(p.toBring), ['A2', 'A1', 'A5']);
  assert.deepStrictEqual(ids(p.already), ['A1', 'T2']);
  assert.strictEqual(p.already[0].index, 7);
  assert.deepStrictEqual(ids(p.leftOut), ['A4', 'A3', '#5']);
  assert.deepStrictEqual(J(p.leftOut).map((e) => e.code), ['same_claim_no', 'not_open', 'bad_record']);
  assert.deepStrictEqual(J(p.leftOut[0].match), { claimId: 'cl-77', reg: 'MP09ZZ1111', accidentDay: '2026-03-10' });
  assert.strictEqual(p.leftOut[1].stage, 'settled');
  assert.deepStrictEqual(ids(p.linksOff), ['A2']);
  assert.strictEqual(p.linksOff[0].which, 'file');
  assert.strictEqual(p.toBring[0].view.reg, 'MP09ZZ1111');
  assert.strictEqual(p.toBring[0].view.insurer, 'Made Up Ins');
  assert.strictEqual(p.toBring[0].view.accidentDay, '2026-11-15');
  assert.strictEqual(p.toBring[2].view.accidentDay, null);
  assert.strictEqual(p.toBring[1].view.reg, null);
  assert.strictEqual(p.toBring.length + p.already.length + p.leftOut.length, 8);
});

// ---- a field the reader knows that no record in the file names (flow review, finding 1)
check('oldPlan: a known field named by no record is listed in absent, a field one record names is not', (CR) => {
  const full = { id: 'F1', stage: 'survey', intimatedOn: '2026-11-02', accidentDate: '2026-10-01', claimNo: 'N-1', insurer: 'Made Up Ins',
    fileLink: 'https://drive.google.com/file/d/AAAAAAAAAA1_test/view', folderLink: 'https://drive.google.com/drive/folders/BBBBBBBBBB1_test',
    nextDue: '2026-12-30' };
  const ctx = { now: NOW, claims: [], buses: [] }, keys = (p) => J(p.absent).map((a) => a.key);
  assert.deepStrictEqual(keys(CR.oldPlan([full, 'not a record'], ctx)), [], 'a file that names every field warns of none');
  const other = { id: 'F2', stage: 'survey', registered_on: '2026-11-02', accident_date: '2026-10-01', claim_no: 'N-1', insurer_name: 'X',
    claimFile: 'https://drive.google.com/file/d/AAAAAAAAAA1_test/view', claimFolder: 'x', next_due: '2026-12-30' };
  const p = CR.oldPlan([other], ctx);
  assert.deepStrictEqual(keys(p), ['file', 'folder', 'accident', 'told', 'claimNo', 'insurer', 'due']);
  assert.deepStrictEqual(J(p.absent).map((a) => a.field), ['fileLink', 'folderLink', 'accidentDate', 'intimatedOn / registeredOn / timeline', 'claimNo', 'insurer', 'nextDue']);
  const mixed = CR.oldPlan([other, Object.assign({}, other, { id: 'F3', stage: 'settled', fileLink: '', registeredOn: '2026-11-03' })], ctx);
  assert.deepStrictEqual(keys(mixed), ['folder', 'accident', 'claimNo', 'insurer', 'due']);
  assert.deepStrictEqual(keys(CR.oldPlan([Object.assign({}, other, { timeline: [{ d: '2026-11-02', t: 'x' }] })], ctx)).indexOf('told'), -1, 'told days only in timeline: no warning');
  assert.deepStrictEqual(keys(CR.oldPlan(['a', 7, null], ctx)), [], 'no record at all: nothing to say of the fields');
});

// ---- picked up
const T0 = NOW - 20 * DAY;
const oldClaim = (o) => Object.assign({
  id: 'cl-old-TRK-100', incidentId: 'old-TRK-100', toldHow: 'before', toldOtherWayAt: T0 - 30 * DAY, toldOtherWayBy: null,
  claimNo: 'N-1', claimNoBy: 'u-imp', claimNoAt: T0,
  survey: { name: 'Rao', phone: '', date: null, by: 'u-imp', at: T0 }, estimate: { amount: 1000, date: '2026-11-02', by: 'u-imp', at: T0 },
  before: { trackerId: 'TRK-100', vehicle: 'MP09 ZZ 1111', reg: 'MP09ZZ1111', at: T0, by: 'u-imp' }, updatedAt: T0
}, o || {});
const bNote = { id: 'cn-old-TRK-100', claimId: 'cl-old-TRK-100', text: 'Chase', lookAgain: '2026-12-30', from: 'before', at: T0, by: 'u-imp' };
check('pickedUp: false for a fresh import, true for each trigger, strict on the import time', (CR) => {
  assert.strictEqual(CR.pickedUp(oldClaim(), [bNote]), false);
  assert.strictEqual(CR.pickedUp(oldClaim(), []), false);
  assert.strictEqual(CR.pickedUp(oldClaim({ survey: { name: 'R', at: T0 + 1 } }), [bNote]), true);
  assert.strictEqual(CR.pickedUp(oldClaim({ estimate: { amount: 5 } }), [bNote]), true, 'an unstamped step');
  assert.strictEqual(CR.pickedUp(oldClaim({ paid: { how: 'us', amount: 5, at: T0 + 5 } }), []), true);
  assert.strictEqual(CR.pickedUp(oldClaim(), [bNote, { id: 'cn-x', claimId: 'cl-old-TRK-100', text: 'called', at: T0 + 1 }]), true);
  assert.strictEqual(CR.pickedUp(oldClaim(), [{ id: 'cn-y', claimId: 'cl-old-TRK-100', text: 'called', updatedAt: NOW }]), true, 'an unstamped note');
  assert.strictEqual(CR.pickedUp(oldClaim(), [{ id: 'cn-z', claimId: 'cl-77', text: 'other claim', at: NOW }]), false);
  assert.strictEqual(CR.pickedUp(oldClaim(), [{ id: 'cn-d', claimId: 'cl-old-TRK-100', text: 'x', at: NOW, _deleted: true }]), false);
  assert.strictEqual(CR.pickedUp(oldClaim({ claimNoAt: T0 + 1 }), []), true);
  assert.strictEqual(CR.pickedUp(oldClaim({ closed: { how: 'withdrawn', date: '2026-12-20', why: 'x' } }), []), true);
  assert.strictEqual(CR.pickedUp(oldClaim({ closeLog: [{ how: 'withdrawn', at: NOW }] }), []), true);
  assert.strictEqual(CR.pickedUp(oldClaim({ before: null }), []), true, 'a damaged record follows the ordinary rules');
  assert.strictEqual(CR.pickedUp({ id: 'cl-5', sentAt: 1 }, []), false, 'not an old claim');
});
check('lookAgainOf: the latest valid day among the claim\'s live notes', (CR) => {
  const cl = oldClaim(), n = (d, o) => Object.assign({ claimId: cl.id, lookAgain: d, at: T0 }, o);
  assert.strictEqual(CR.lookAgainOf(cl, []), null);
  assert.strictEqual(CR.lookAgainOf(cl, [n('2026-12-30'), n('2027-01-04'), n('2026-11-01')]), '2027-01-04');
  assert.strictEqual(CR.lookAgainOf(cl, [n('2027-02-01', { _deleted: true }), n('junk'), n(null), n('2027-02-01', { claimId: 'cl-1' })]), null);
});

// ---- the quiet rule
const readOf = (data) => (store) => data[store] || [];
const quiet = (CR, claims, notes, extra) => CR.quietItems(readOf(Object.assign({ claims, claimnotes: notes }, extra || {})), NOW);
check('quietItems: a fresh import 20 days old gives no row', (CR) => {
  assert.strictEqual(quiet(CR, [oldClaim()], []).length, 0);
  assert.strictEqual(quiet(CR, [oldClaim()], [Object.assign({}, bNote, { lookAgain: '2026-12-30' })]).length, 0);
});
check('quietItems: its look-again day of today gives one look row', (CR) => {
  const rows = quiet(CR, [oldClaim()], [Object.assign({}, bNote, { lookAgain: '2026-12-26' })]);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].look, true);
  assert.strictEqual(rows[0].note, 'Chase');
  assert.strictEqual(rows[0].reg, 'MP09 ZZ 1111');
  assert.strictEqual(rows[0].incidentId, 'old-TRK-100');
});
check('quietItems: untouched since the import, nobody wrote last; picked up, the writer is named', (CR) => {
  const lk = [Object.assign({}, bNote, { lookAgain: '2026-12-26' })], users = [{ id: 'u-imp', name: 'Made Up Owner' }, { id: 'u-sup', name: 'Made Up Super' }];
  const row = quiet(CR, [oldClaim()], lk, { users })[0];
  assert.strictEqual(row.lastBy, '', 'the owner pressed an import, he wrote nothing');
  assert.strictEqual(row.byImport, true);
  const up = oldClaim({ estimate: { amount: 1, by: 'u-sup', at: T0 + DAY } });
  const row2 = quiet(CR, [up], lk, { users })[0];
  assert.strictEqual(row2.lastBy, 'Made Up Super');
  assert.strictEqual(row2.byImport, false);
});
check('quietItems: a look-again day before the import gives none', (CR) => {
  assert.strictEqual(quiet(CR, [oldClaim()], [Object.assign({}, bNote, { lookAgain: '2026-12-01' })]).length, 0);
});
check('quietItems: picked up 20 days ago gives one quiet row; 13 days gives none', (CR) => {
  const up = (ago) => oldClaim({ before: Object.assign({}, oldClaim().before, { at: NOW - 40 * DAY }), estimate: { amount: 1, at: NOW - ago * DAY } });
  const rows = quiet(CR, [up(20)], [bNote]);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].look, false);
  assert.strictEqual(rows[0].days, 20);
  assert.strictEqual(quiet(CR, [up(13)], [bNote]).length, 0);
});
check('quietItems: reg is the bus, else before.vehicle, else before.reg, else empty', (CR) => {
  const lk = [Object.assign({}, bNote, { lookAgain: '2026-12-26' })];
  assert.strictEqual(quiet(CR, [oldClaim()], lk)[0].reg, 'MP09 ZZ 1111');
  const noVeh = oldClaim({ before: Object.assign({}, oldClaim().before, { vehicle: '' }) });
  assert.strictEqual(quiet(CR, [noVeh], lk)[0].reg, 'MP09ZZ1111');
  const none = oldClaim({ before: Object.assign({}, oldClaim().before, { vehicle: '', reg: null }) });
  assert.strictEqual(quiet(CR, [none], lk)[0].reg, '');
  const withBus = oldClaim({ busId: 'b-1' });
  assert.strictEqual(quiet(CR, [withBus], lk, { buses: [{ id: 'b-1', regNo: 'MP09ZZ1111' }] })[0].reg, 'MP09ZZ1111');
});
check('quietItems: an ordinary claim is as it was', (CR) => {
  const cl = { id: 'cl-1', incidentId: '1', sentAt: NOW - 20 * DAY, sentBy: 'u-1', busId: 'b-1' };
  const rows = quiet(CR, [cl], [], { buses: [{ id: 'b-1', regNo: 'MP09ZZ1111' }] });
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].reg, 'MP09ZZ1111'); assert.strictEqual(rows[0].days, 20); assert.strictEqual(rows[0].look, false);
  assert.strictEqual(quiet(CR, [cl], [])[0].reg, '', 'no bus and no before: still empty');
  assert.strictEqual(quiet(CR, [Object.assign({}, cl, { sentAt: NOW - 13 * DAY })], []).length, 0);
});
check('the way an old claim was told is not one a device can choose', (CR) => {
  assert.strictEqual(CR.TOLD_HOW.indexOf('before'), -1);
  assert.strictEqual(CR.stateOf(oldClaim()), 'told');
});

// ---- run: the real file, then three broken ones
const MUTANTS = [
  ['the old-claim condition dropped from quietItems', 'if (!due && isOld(cl) && !pickedUp(cl, mine)) continue;', '',
   'quietItems: a fresh import 20 days old gives no row'],
  ['absent is never filled', 'if (!named[WATCHED[i]]) out.absent.push', 'if (false) out.absent.push',
   'oldPlan: a known field named by no record is listed in absent, a field one record names is not'],
  ['the import named as the writer', 'lastBy: lw.by && !imp ?', 'lastBy: lw.by ?',
   'quietItems: untouched since the import, nobody wrote last; picked up, the writer is named'],
  ['an unreadable told value becomes no day', 'return best || odd;', 'return best;', 'oldIn: the told day falls back intimatedOn, registeredOn, earliest timeline date'],
  ['timeline is not a told source for the warning', "TRACKER.told.concat([TRACKER.timeline])", "TRACKER.told", 'oldPlan: a known field named by no record is listed in absent, a field one record names is not'],
  ['pickedUp compares with >=', 'if (num(cl.claimNoAt) && cl.claimNoAt > b.at) return true;', 'if (num(cl.claimNoAt) && cl.claimNoAt >= b.at) return true;',
   'pickedUp: false for a fresh import, true for each trigger, strict on the import time'],
  ['driveLink accepts 9 characters', '{10,100}$/;\n  var TRACKER_ID', '{9,100}$/;\n  var TRACKER_ID', 'driveLink builds the two links, and only from a checked id']
];
let fails = 0;
const run = (CR, name, fn) => { try { fn(CR); return null; } catch (e) { return e; } };
const real = load(SRC);
QUEUE.forEach(([name, fn]) => {
  const e = run(real, name, fn);
  if (e) { fails++; console.log('FAIL ' + name + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n  ')); } else console.log('ok   ' + name);
});
MUTANTS.forEach(([what, find, repl, target]) => {
  const n = SRC.split(find).length - 1;
  const label = 'MUTANT (' + what + ') must turn "' + target + '" red';
  if (n !== 1) { fails++; console.log('FAIL ' + label + '\n  ANCHOR MOVED: found ' + n + ' times'); return; }
  const fn = QUEUE.filter((q) => q[0] === target)[0];
  const e = fn && run(load(SRC.replace(find, () => repl)), target, fn[1]);
  if (e instanceof assert.AssertionError) console.log('ok   ' + label);
  else { fails++; console.log('FAIL ' + label + '\n  ' + (e ? 'died of a stray error: ' + e : 'the check stayed green')); }
});
console.log(fails ? '\n' + fails + ' FAILED' : '\nall ' + (QUEUE.length + MUTANTS.length) + ' checks ok');
process.exit(fails ? 1 : 0);
