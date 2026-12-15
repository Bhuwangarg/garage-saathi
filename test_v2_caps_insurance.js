'use strict';
/* IN0 of the insurance tracker: the `insurance` capability and the two screens Policies and Claims
 * (insurance-tracker-ui.md sections 0 and 1). Data only -- caps.js has no DOM -- so this reads
 * Caps directly. test_v2_router.js owns the counts and the desk/yard shapes; this file owns the
 * facts of the new rows, so a one-word slip in any of them reddens here by name.
 *
 * Run: node test_v2_caps_insurance.js */
const assert = require('assert');
const Caps = require('./v2/caps.js');
const fs = require('fs');

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { failed++; console.log(' FAIL ' + name + '\n        ' + e.message); }
}
const sorted = (a) => a.slice().sort();
const ROLES = ['owner', 'supervisor', 'mechanic', 'store', 'crewmanager', 'office', 'driver', 'conductor'];
const OTHERS = ['store', 'mechanic', 'crewmanager', 'driver', 'conductor'];

/* CHANGED ON PURPOSE, insurance-tracker owner answers (15 Dec 2026), answers 3 and 4: the office keeps the policies, so
 * `insurance` is three roles. It was "exactly owner and supervisor, and equals fleet as a set": the office still does not
 * hold `fleet` (Buses), so the two are the same set but for the office. */
test('insurance is exactly owner, supervisor and office: fleet and the office, nobody else', () => {
  assert.deepStrictEqual(sorted(Caps.PERMS.insurance), ['office', 'owner', 'supervisor']);
  assert.deepStrictEqual(sorted(Caps.PERMS.insurance), sorted(Caps.PERMS.fleet.concat('office')),
    'insurance was meant to be fleet and the office');
  ROLES.forEach((r) => assert.strictEqual(Caps.can(r, 'insurance'), ['owner', 'supervisor', 'office'].indexOf(r) >= 0, r));
});

/* Answer 7: the owner alone marks a claim "not claiming"; the supervisor may suggest it. The server refuses the mark from
 * anybody else, so a client that offered it to the supervisor would offer a press that cannot work. */
test('notClaim is the owner alone; suggestNotClaim is the owner and the supervisor', () => {
  assert.deepStrictEqual(Caps.PERMS.notClaim, ['owner']);
  assert.deepStrictEqual(sorted(Caps.PERMS.suggestNotClaim), ['owner', 'supervisor']);
  ['claims', 'people'].forEach((id) => ['notClaim', 'suggestNotClaim'].forEach((cap) => {
    assert(Caps.SCREENS[id].gates.indexOf(cap) >= 0, id + ' opens the claim sheet and does not list ' + cap);
  }));
});

test('Policies declares insurance, Claims declares logIncident, with the spec marks and gates', () => {
  const p = Caps.SCREENS.policies, c = Caps.SCREENS.claims;
  assert(p && c, 'a screen is missing');
  assert.deepStrictEqual(p.declares, ['insurance']);
  assert.deepStrictEqual(c.declares, ['logIncident']);
  assert.strictEqual(p.mark, 'shield'); assert.strictEqual(c.mark, 'doc');
  assert.deepStrictEqual(p.gates, ['addBus']);
  // CHANGED ON PURPOSE, insurance-tracker owner answers (15 Dec 2026): not claiming joins Send on the claim sheet.
  assert.deepStrictEqual(c.gates, ['sendClaim', 'notClaim', 'suggestNotClaim']);
  assert.strictEqual(p.title, 'Policies'); assert.strictEqual(p.word, 'scPolicies');
  assert.strictEqual(c.title, 'Claims'); assert.strictEqual(c.word, 'scClaims');
  assert(p.nav === true && c.nav === true);
});

test('orders: Policies 6 and Claims 7 directly after Buses, everything later moved down by two, Me 15', () => {
  const o = (id) => Caps.SCREENS[id].order;
  assert.strictEqual(o('buses'), 5);
  assert.strictEqual(o('policies'), 6);
  assert.strictEqual(o('claims'), 7);
  assert.deepStrictEqual(['store', 'money', 'people', 'duty', 'gate', 'fuel', 'reviews', 'me'].map(o),
    [8, 9, 10, 11, 12, 13, 14, 15]);
  const all = Object.keys(Caps.SCREENS).map(o);
  assert.strictEqual(new Set(all).size, all.length, 'two screens share an order');
});

// CHANGED ON PURPOSE, insurance-tracker owner answers (15 Dec 2026): the office left OTHERS, for Policies only.
test('owner and supervisor hold both screens, the office holds Policies and not Claims, nobody else holds either', () => {
  OTHERS.forEach((r) => {
    assert.strictEqual(Caps.holds(r, 'policies'), false, r + ' holds policies');
    assert.strictEqual(Caps.holds(r, 'claims'), false, r + ' holds claims');
  });
  ['owner', 'supervisor'].forEach((r) => {
    assert(Caps.holds(r, 'policies') && Caps.holds(r, 'claims'), r + ' lost a screen');
  });
  assert.strictEqual(Caps.holds('office', 'policies'), true, 'the office does not hold policies');
  assert.strictEqual(Caps.holds('office', 'claims'), false, 'the office holds claims');
});

test('RAIL_OFF.supervisor carries policies and claims; the owner has no RAIL_OFF', () => {
  assert(Caps.RAIL_OFF.supervisor.indexOf('policies') >= 0, 'policies not behind More at the supervisor desk');
  assert(Caps.RAIL_OFF.supervisor.indexOf('claims') >= 0, 'claims not behind More at the supervisor desk');
  assert.strictEqual(Caps.RAIL_OFF.owner, undefined);
});

// CHANGED ON PURPOSE, insurance-tracker owner answers (15 Dec 2026): Policies is in the office's bar (it would be a More with one
// row in it otherwise), and still in nobody else's.
test('Buses and Attention list insurance in their gates; Policies is in the office bar alone, Claims in none', () => {
  assert(Caps.SCREENS.buses.gates.indexOf('insurance') >= 0);
  assert(Caps.SCREENS.attention.gates.indexOf('insurance') >= 0);
  ROLES.forEach((r) => {
    const slots = Caps.NAV_SLOTS[r] || [];
    assert.strictEqual(slots.indexOf('policies') >= 0, r === 'office', r + ' and Policies in the bar');
    assert(slots.indexOf('claims') < 0, r + ' has Claims in the bar');
  });
});

test('the shield mark exists in the icon set as one path on the 24 grid', () => {
  const src = fs.readFileSync(require('path').join(__dirname, 'v2/ui/icons.js'), 'utf8');
  const m = /\bshield:\s*'([^']+)'/.exec(src);
  assert(m, 'no shield mark in v2/ui/icons.js');
  assert.strictEqual(m[1], 'M12 2.6 4.2 5.6v6c0 4.7 3.3 8.5 7.8 9.8 4.5-1.3 7.8-5.1 7.8-9.8v-6z M8.6 12l2.4 2.4 4.4-4.6');
});

if (failed) { console.log('\n' + failed + ' failure(s)'); process.exit(1); }
console.log('\nall ok');
