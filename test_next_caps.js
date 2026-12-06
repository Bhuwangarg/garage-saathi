/* Every capability a role holds has a control it can reach in Saathi Next, or an honest line saying it does not.
 * Run: node test_next_caps.js   (plain node, no browser; exits non-zero on any failure)
 *
 * v2/caps.js PERMS says what a role MAY do; each next/ screen and sheet module declares, in `controls`, the control
 * (a data-control id) behind each capability it reaches (App.screen / App.defineSheet in next/app.js). A capability a
 * role holds that no control on its way leads to is a permission with no button: the same shape as the v1 leaks that
 * v2/caps.js was written against, seen from the other side, and it is invisible until somebody asks "where do I tap".
 *
 * REACHABLE for a role = the screens of its home and tabs (App.homes) plus every sheet. Sheets are not walked from
 * their opener: a sheet is opened by name from anywhere, and the browser suite (test_next_browser.js) is what proves
 * each declared screen control is on its screen.
 *
 * This loads the real modules against the real App, as next/index.html does, so a declaration that is renamed in a
 * screen is read here as it is. next/desk.js is not loaded: the desk draws the same screens, adds no capability, and
 * is another slice's file.
 *
 * ALLOWLIST is the capabilities a role holds that have NO control, each with the reason, each checked against the
 * code when this file was written (the grep is named in the reason). It is not a place to park a gap: an entry that
 * is no longer a gap is red too (stale), so the list cannot outlive the fix. */
const assert = require('assert');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'],
 ['CrewRv', 'crewrv'], ['Caps', 'caps']].forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));
['today', 'inbox', 'money', 'fleet', 'yard', 'jobcard', 'tonight', 'mywork', 'counter', 'me', 'profile']
  .forEach((s) => require(path.join(NEXT, 'screens', s + '.js')));

/* ---------------------------------------------------------------------------------------------- the allowlist */
const ALLOW = [
  /* No next/ code asks ctx.can() for these and no control declares them: the v2 screen that used them is not rebuilt
     in Saathi Next yet. grep -n "can('<cap>')" next/ is empty for each. */
  { roles: ['owner', 'supervisor'], caps: ['addBus', 'manageCrewLogins', 'editFuelFill', 'logService', 'manageRoutes', 'liveMap',
      'viewJobs', 'viewScoreboard', 'viewCompanyBilling', 'people'],
    why: 'no UI in next/ yet (no can() call, no control): v2 screens buses/people/fuel/routes/map/scoreboard are not re-implemented. '
      + '"people" is a v2 tab name; Saathi Next gates its People segment on crewPerf' },
  { roles: ['owner'], caps: ['bulkArchiveCrew'], why: 'no UI in next/ (no can() call): crew bulk archive, owner only in v2' },
  { roles: ['owner', 'supervisor', 'store', 'crewmanager'], caps: ['gatePass'],
    why: 'no UI in next/: the gate pass is a v2 sheet, not re-implemented (no can(\'gatePass\') in next/)' },
  { roles: ['owner', 'supervisor', 'store'], caps: ['addPurchase'],
    why: 'no screen UI for a purchase; only profile.js:279 mentions it, behind viewAdoption (an owner-only extra row), with no control id' },
  { roles: ['owner', 'supervisor', 'store'], caps: ['viewWarranty'], why: 'no UI in next/: the warranty screen is not re-implemented' },
  { roles: ['crewmanager'], caps: ['liveMap'], why: 'no live map screen in next/ (no can(\'liveMap\') call); the crew manager\'s Tonight has no map' },
  { roles: ['store', 'mechanic'], caps: ['viewJobs', 'viewScoreboard'],
    why: 'no can() call: the mechanic/store jobs list and scoreboard are not separate screens in next/ (Yard, My work and Counter are)' },

  /* Code that does check the capability, but whose control carries no declared id, so this check cannot see it. These
     are the ones to fix by declaring an id, not by waiting. */
  { roles: ['owner', 'supervisor', 'crewmanager', 'office'], caps: ['crewNote'],
    why: 'fleet.js:744 draws crew notes in the person sheet behind ctx.can(\'crewNote\'); no controls declared for the person sheet. '
      + 'Adding a note is not built (read only)' },
  { roles: ['owner', 'supervisor', 'crewmanager'], caps: ['manageDrivers'],
    why: 'fleet.js:352/411/718 and inbox.js:481 gate the documents chip and crew papers behind it; no declared id on the person sheet' },
  { roles: ['owner', 'supervisor'], caps: ['logIncident'], why: 'inbox.js:483 gates the breakdown row on it; the row has no declared id' },
  { roles: ['owner', 'supervisor'], caps: ['viewSpendTotals'], why: 'money.js:298 gates the spend totals on it (or bills); the money declarations name bills, not this' },
  { roles: ['supervisor'], caps: ['dashboard'], why: 'declared only on Today (owner); the supervisor has no Today, and Inbox rows gated by it are not controls' },
  { roles: ['crewmanager'], caps: ['crewReviews'],
    why: 'fleet.js:182: the Reviews segment is the owner\'s; a crew manager has Tonight and People only, and People declares crewPerf, not this' },
  { roles: ['owner', 'supervisor', 'mechanic'], caps: ['viewStore'],
    why: 'only the store\'s Counter draws the stock-count row (counter.js:597); the others reach no stock screen in next/' }
];
const ALLOWLIST = {};
ALLOW.forEach((e) => e.roles.forEach((r) => e.caps.forEach((c) => { ALLOWLIST[r + ':' + c] = e.why; })));

/* -------------------------------------------------------------------------------------------------- the checks */
let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}

const controls = App.controls();
const reg = App.registry();
const roles = Object.keys(App.HOMES);

/* what each role's way in declares: its screens' controls, and every sheet's */
function declaredFor(role) {
  const h = App.homes(role);
  const screens = new Set((h.tabs || []).concat([h.home]));
  const caps = {};
  Object.keys(controls).forEach((id) => {
    if (id in reg.screens && !screens.has(id)) return;
    Object.keys(controls[id]).forEach((cap) => { (caps[cap] = caps[cap] || []).push(id + ':' + controls[id][cap].id); });
  });
  return caps;
}
function gaps(role) {
  const d = declaredFor(role);
  return Caps.capsOf(role).filter((c) => !d[c]);
}

test('every role has a home that is a registered screen, and its tabs are too', () => {
  roles.forEach((r) => {
    const h = App.homes(r);
    assert(reg.screens[h.home], r + ' home "' + h.home + '" is not registered');
    (h.tabs || []).forEach((t) => assert(reg.screens[t], r + ' tab "' + t + '" is not registered'));
  });
});

test('every control declaration names a real capability and a real place', () => {
  Object.keys(controls).forEach((id) => {
    Object.keys(controls[id]).forEach((cap) => {
      const c = controls[id][cap];
      assert(Object.prototype.hasOwnProperty.call(Caps.PERMS, cap), id + ' declares "' + cap + '", which is not in Caps.PERMS (a typo reads as a gate that never opens)');
      assert(c && typeof c.id === 'string' && c.id, id + '/' + cap + ' has no control id');
      assert(c.where === 'screen' || /^sheet:/.test(c.where), id + '/' + cap + ' where is "' + c.where + '"');
      if (c.where.indexOf('sheet:') === 0) assert(reg.sheets[c.where.slice(6)], id + '/' + cap + ' names sheet "' + c.where.slice(6) + '", which is not defined');
    });
  });
});

roles.forEach((role) => {
  test(role + ': every capability held has a control, or a written reason', () => {
    const missing = gaps(role).filter((c) => !(role + ':' + c in ALLOWLIST));
    assert.deepStrictEqual(missing, [], role + ' holds ' + missing.join(', ') + ' with no control on its screens or sheets');
  });
});

test('ALLOWLIST holds only real gaps (an entry for a cap that now has a control, or is not held, is stale)', () => {
  const real = {};
  roles.forEach((r) => gaps(r).forEach((c) => { real[r + ':' + c] = true; }));
  const stale = Object.keys(ALLOWLIST).filter((k) => !real[k]);
  assert.deepStrictEqual(stale, [], 'stale allowlist entries: ' + stale.join(', '));
});

test('every ALLOWLIST entry has a reason', () => {
  Object.keys(ALLOWLIST).forEach((k) => assert(String(ALLOWLIST[k]).length > 20, k + ' has no reason'));
});

console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
process.exit(fails ? 1 : 0);
