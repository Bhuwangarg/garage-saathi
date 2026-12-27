/* Tests for the names the frontend's consumers (next/sheets/claims.js, next/sheets/oldclaims.js, v2/ui/claims.js) call on
 * v2/claimrules.js: isOld, pickedUp, driveLink, driveIdOf, OLD_PREFIX, DRIVE_ID and the quiet rule (UI 2.5, 7). The rules
 * themselves are held, with the server's shared cases, by test_v2_oldclaims_rules.js; this file holds what a screen relies on.
 * Run: node test_v2_oldclaim_rules.js
 * Made-up fixtures only: no real claim number, Drive id, phone, name or registration (the repo is public).
 */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CR = require('./v2/claimrules.js');

const DAY = 86400000;
const NOW = Date.parse('2026-12-26T12:00:00+05:30');
const T0 = NOW - 20 * DAY;                          // the import
const oldClaim = (o) => Object.assign({
  id: 'cl-old-ZZ-1', incidentId: 'old-ZZ-1', toldHow: 'before', toldOtherWayAt: T0 - 30 * DAY, toldOtherWayBy: null,
  claimNo: 'N-1', claimNoAt: T0, survey: { name: 'Rao', at: T0 }, estimate: { amount: 1000, at: T0 },
  before: { trackerId: 'ZZ-1', vehicle: 'MP09 ZZ 1111', at: T0 }, updatedAt: T0
}, o || {});
const before = (extra) => ({ id: 'cn-old-ZZ-1', claimId: 'cl-old-ZZ-1', text: 'Chase', from: 'before', at: T0, lookAgain: extra || null });
const quiet = (CRx, claims, notes) => CRx.quietItems((s) => ({ claims, claimnotes: notes }[s] || []), NOW);

const CHECKS = [];
const check = (name, fn) => CHECKS.push([name, fn]);

check('isOld is true only for a cl-old- id', (C) => {
  assert.strictEqual(C.isOld({ id: 'cl-old-ZZ-1' }), true);
  [{ id: 'cl-123' }, { id: 'cl-older-x' }, { id: 'old-ZZ-1' }, { id: null }, {}, null, undefined].forEach((v) => assert.strictEqual(C.isOld(v), false));
});
check('before is not a way a device can tell the insurer; an old told claim reads as told', (C) => {
  assert.strictEqual(C.TOLD_HOW.indexOf('before'), -1);
  assert.strictEqual(C.stateOf(oldClaim()), 'told');
});
check('pickedUp: false straight after import, true after each later write', (C) => {
  assert.strictEqual(C.pickedUp(oldClaim(), [before()]), false);
  assert.strictEqual(C.pickedUp(oldClaim({ survey: { name: 'R', at: T0 + 1 } }), [before()]), true, 'a later step');
  assert.strictEqual(C.pickedUp(oldClaim({ estimate: { amount: 2 }, updatedAt: T0 + 5 }), [before()]), true, 'a local step, unstamped');
  assert.strictEqual(C.pickedUp(oldClaim(), [before(), { claimId: 'cl-old-ZZ-1', text: 'rang', at: T0 + 1 }]), true, 'a later note');
  assert.strictEqual(C.pickedUp(oldClaim(), [before(), { claimId: 'cl-old-ZZ-1', text: 'rang', updatedAt: NOW }]), true, 'a local note, unstamped');
  assert.strictEqual(C.pickedUp(oldClaim({ claimNoAt: T0 + 1 }), [before()]), true, 'a later claim number');
  assert.strictEqual(C.pickedUp(oldClaim({ closeLog: [{ how: 'withdrawn', at: T0 + 1 }] }), [before()]), true, 'a later close');
  assert.strictEqual(C.pickedUp({ id: 'cl-9', sentAt: 1 }, []), false);
});
check('quietItems: an old claim not picked up and 400 days quiet gives no row', (C) => {
  const cl = oldClaim({ toldOtherWayAt: NOW - 400 * DAY, claimNoAt: NOW - 400 * DAY, survey: { name: 'R', at: NOW - 400 * DAY }, estimate: { amount: 1, at: NOW - 400 * DAY },
                        before: { trackerId: 'ZZ-1', vehicle: 'MP09 ZZ 1111', at: NOW - 400 * DAY } });
  assert.strictEqual(quiet(C, [cl], []).length, 0);
});
check('quietItems: the look-again day of today gives one look row; one past at import gives none', (C) => {
  const rows = quiet(C, [oldClaim()], [before('2026-12-26')]);
  assert.strictEqual(rows.length, 1); assert.strictEqual(rows[0].look, true);
  assert.strictEqual(quiet(C, [oldClaim()], [before('2026-12-01')]).length, 0);
});
check('quietItems: picked up, the ordinary 14-day rule: 14 days gives a row, 13 none', (C) => {
  const up = (ago) => oldClaim({ before: { trackerId: 'ZZ-1', vehicle: 'V', at: NOW - 40 * DAY }, estimate: { amount: 1, at: NOW - ago * DAY } });
  assert.strictEqual(quiet(C, [up(14)], [before()]).length, 1);
  assert.strictEqual(quiet(C, [up(13)], [before()]).length, 0);
});
check('quietItems: an old claim with no bus has before.vehicle as its reg; an ordinary claim is as before', (C) => {
  assert.strictEqual(quiet(C, [oldClaim()], [before('2026-12-26')])[0].reg, 'MP09 ZZ 1111');
  const cl = { id: 'cl-1', incidentId: '1', sentAt: NOW - 20 * DAY, busId: 'b-1' };
  const rows = C.quietItems((s) => ({ claims: [cl], buses: [{ id: 'b-1', regNo: 'MP09ZZ2222' }] }[s] || []), NOW);
  assert.deepStrictEqual(rows.map((r) => [r.incidentId, r.reg, r.days, r.look, r.claimNo]), [['1', 'MP09ZZ2222', 20, false, null]]);
  assert.strictEqual(quiet(C, [cl], [])[0].reg, '');
});
check('driveLink gives the two exact links, and null for anything but a checked id', (C) => {
  assert.strictEqual(C.driveLink('Zk3_-Ab9xQ', 'file'), 'https://drive.google.com/file/d/Zk3_-Ab9xQ/view');
  assert.strictEqual(C.driveLink('Zk3_-Ab9xQ', 'folder'), 'https://drive.google.com/drive/folders/Zk3_-Ab9xQ');
  ['a'.repeat(9), 'a'.repeat(101), 'abcde/fghij', 'javascript:alert(1)', 'https://drive.google.com/file/d/Zk3_-Ab9xQ/view']
    .forEach((id) => assert.strictEqual(C.driveLink(id, 'file'), null, id));
  assert.strictEqual(C.DRIVE_ID.source, '^[A-Za-z0-9_-]{10,100}$');
  assert.strictEqual(C.OLD_PREFIX, 'cl-old-');
});
check('driveIdOf reads a bare id and Drive links, and not another site\'s', (C) => {
  const id = 'Zk3_-Ab9xQ';
  assert.strictEqual(C.driveIdOf(id), id);
  assert.strictEqual(C.driveIdOf('https://drive.google.com/file/d/' + id + '/view'), id);
  assert.strictEqual(C.driveIdOf('https://drive.google.com/drive/folders/' + id), id);
  assert.strictEqual(C.driveIdOf('https://drive.google.com/open?id=' + id), id);
  assert.strictEqual(C.driveIdOf('https://example.com/file/d/' + id + '/view'), null);
});

// ---- run, and prove the quiet check is a tripwire: the guard taken out of quietItems must turn the 400-day case red
const SRC = fs.readFileSync(path.join(__dirname, 'v2', 'claimrules.js'), 'utf8');
const GUARD = 'if (!due && isOld(cl) && !pickedUp(cl, mine)) continue;';
let fails = 0;
CHECKS.forEach(([name, fn]) => {
  try { fn(CR); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + '\n  ' + String(e.stack || e).split('\n').slice(0, 4).join('\n  ')); }
});
{
  const label = 'MUTANT (the pickedUp guard removed from quietItems) must turn the 400-day check red';
  if (SRC.split(GUARD).length !== 2) { fails++; console.log('FAIL ' + label + ': ANCHOR MOVED'); }
  else {
    const m = { exports: {} };
    new Function('module', SRC.replace(GUARD, () => ''))(m);
    let err = null;
    try { CHECKS.filter((c) => /400 days/.test(c[0]))[0][1](m.exports); } catch (e) { err = e; }
    if (err instanceof assert.AssertionError) console.log('ok   ' + label);
    else { fails++; console.log('FAIL ' + label + (err ? ': stray error ' + err : ': stayed green')); }
  }
}
console.log(fails ? '\n' + fails + ' FAILED' : '\nall ' + (CHECKS.length + 1) + ' checks ok');
process.exit(fails ? 1 : 0);
