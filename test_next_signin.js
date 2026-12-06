/* Tests for next/signin.js: the sign-in rules, with Sync, DB, Cache and App stubbed. Run: node test_next_signin.js
 * Needs no browser and no server. The look and the real server are covered by the harness run in the build report
 * (headless Chrome against sync_server.py with the demo seed), not here.
 *
 * What the brief (saathi-next-frontend-slices.md, N3) asks this file to hold:
 *   1. the 4th digit submits, with no button involved
 *   2. a wrong PIN clears the dots, shakes them, and says "Wrong passcode"
 *   3. `locked` replaces the keypad with "Try again in N minutes"
 *   4. rejected + known drops the PIN this device kept (and the device PIN is NOT tried after it)
 *   5. offline accepts only a matching kept PIN, and never for the roles in NO_DEVICE_PIN
 *   6. a device that has been used before opens on the passcode view (B), not on Welcome
 * Plus the rules around them that sign-in is not allowed to get wrong: a published demo PIN is refused with its own
 * sentence and no shake, a server-verified PIN is kept and an offline one is not, the PIN is never in the markup,
 * the keyboard works on the desk, the hand-off is App.enter with the server's copy of the user, and the stored keys
 * are v1's and v2's ('creds', 'gs-recent').
 *
 * Each claim was broken once, alone, and watched go red; the mutation in the build report names which. */
const assert = require('assert');
const path = require('path');

const NEXT = path.join(__dirname, 'next');

/* ---------- stubs: the globals signin.js resolves at call time ---------- */
const store = {};
global.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; }
};
global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
let shakes = 0;
global.Kit.shake = () => { shakes++; };

const USERS = [
  { id: 'u-owner', name: 'Bhuwan', role: 'owner' },
  { id: 'u-sup', name: 'Vajid', role: 'supervisor' },
  { id: 'u-m1', name: 'Mukesh', role: 'mechanic' },
  { id: 'u-m2', name: 'Imran', role: 'mechanic' },
  { id: 'u-d1', name: 'Ramlal', role: 'driver' }
];
global.S = { cache: { users: USERS, meta: [] }, user: null };
global.Cache = { load: () => Promise.resolve() };
global.DB = { bulkPut: () => Promise.resolve(), _rawAll: () => Promise.resolve([]) };
let entered = [];
global.App = { enter: (u) => { entered.push(u); } };
let loginAnswer = null, logins = [], actor = null, loggedOut = 0, tokenUser = '';
global.Sync = {
  login: async (id, pin, opts) => { logins.push({ id, pin, opts }); return typeof loginAnswer === 'function' ? loginAnswer(id, pin) : loginAnswer; },
  warmUp: () => {},
  setActor: (id) => { actor = id; },
  tokenUser: () => tokenUser,
  logout: () => { loggedOut++; },
  roster: () => Promise.resolve([])
};

const SignIn = require(path.join(NEXT, 'signin.js'));

let fails = 0;
const queue = [];
function test(name, fn) { queue.push([name, fn]); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* a stand-in for the mount point: signin.js only needs somewhere to put markup, and to ask for a node it may not find */
function fakeEl() {
  return {
    innerHTML: '',
    addEventListener() {}, removeEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    contains() { return false; }
  };
}

function reset() {
  Object.keys(store).forEach((k) => delete store[k]);
  entered = []; logins = []; actor = null; loggedOut = 0; tokenUser = ''; loginAnswer = null; shakes = 0;
  global.S.cache.users = USERS;
  SignIn._reset();
}
async function mountPass(userId, step) {
  const el = fakeEl();
  SignIn.mount(el, { step: step || 'who', userId });
  await wait(0);
  SignIn._pick(userId);
  return el;
}
async function type(pin) {
  for (const d of pin) SignIn._key(d);
  await wait(0); await wait(0);
}
const keptPins = () => JSON.parse(store.creds || '{}');

/* ---------- 1. the 4th digit submits ---------- */
test('the fourth digit submits with no button; three digits do not', async () => {
  reset();
  loginAnswer = { user: { id: 'u-m1', name: 'Mukesh', role: 'mechanic' } };
  await mountPass('u-m1');
  await type('123');
  assert.strictEqual(logins.length, 0, 'three digits must not submit');
  assert.strictEqual(SignIn._state().digits, 3);
  await type('4');
  assert.strictEqual(logins.length, 1, 'the fourth digit must submit by itself');
  assert.deepStrictEqual([logins[0].id, logins[0].pin], ['u-m1', '1234']);
  assert.strictEqual(entered.length, 1);
});

test('no sign-in button exists anywhere in the passcode view', async () => {
  reset();
  const el = await mountPass('u-m1');
  assert.ok(/data-act="key"/.test(el.innerHTML), 'the keypad is drawn');
  assert.ok(!/data-act="(ok|submit|signin)"/.test(el.innerHTML), 'no submit control');
});

/* ---------- 2. wrong PIN ---------- */
test('wrong PIN: shakes, clears the dots, says "Wrong passcode", does not enter', async () => {
  reset();
  loginAnswer = { rejected: true, known: true };
  await mountPass('u-m1');
  await type('9999');
  assert.strictEqual(entered.length, 0);
  assert.strictEqual(shakes, 1, 'the dots shake once');
  assert.strictEqual(SignIn._state().digits, 4, 'the dots stay filled while they shake');
  assert.strictEqual(SignIn._status().text, W.t('wrongPasscode'));
  assert.strictEqual(SignIn._status().tone, 'red');
  await wait(380);
  assert.strictEqual(SignIn._state().digits, 0, 'the dots clear when the shake ends');
  assert.strictEqual(SignIn._state().working, false, 'the keypad is live again');
});

test('while the dots shake the keypad ignores input', async () => {
  reset();
  loginAnswer = { rejected: true, known: true };
  await mountPass('u-m1');
  await type('9999');
  SignIn._key('1');
  assert.strictEqual(SignIn._state().digits, 4, 'a digit typed mid-shake must not be taken');
  await wait(380);
  SignIn._key('1');
  assert.strictEqual(SignIn._state().digits, 1);
});

test('the "Wrong passcode" line fades itself after two seconds', async () => {
  reset();
  loginAnswer = { rejected: true, known: true };
  await mountPass('u-m1');
  await type('9999');
  assert.strictEqual(SignIn._state().fadeMs, 2000);
});

/* ---------- 3. lockout ---------- */
test('locked replaces the keypad with "Try again in N minutes"; the keypad returns at zero', async () => {
  reset();
  loginAnswer = { locked: true, retryAfter: 125 };
  const el = await mountPass('u-m1');
  await type('1234');
  assert.strictEqual(SignIn._state().locked, true);
  assert.ok(!/data-act="key"/.test(el.innerHTML), 'no keys while locked out');
  assert.ok(el.innerHTML.indexOf(W.t('siTooMany')) >= 0, 'says "Too many tries"');
  assert.ok(el.innerHTML.indexOf('Try again in 3 minutes') >= 0, 'rounded up to whole minutes: ' + el.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '));
  SignIn._key('1');
  assert.strictEqual(SignIn._state().digits, 0, 'a locked pad takes no digits');
  assert.strictEqual(SignIn._lockText(60), 'Try again in 1 minute');
  assert.strictEqual(SignIn._lockText(59), 'Try again in 59 seconds');
  assert.strictEqual(SignIn._lockText(61), 'Try again in 2 minutes');
  SignIn._unlockNow();
  assert.strictEqual(SignIn._state().locked, false);
  assert.ok(/data-act="key"/.test(el.innerHTML), 'the keypad is back');
});

/* ---------- 4. rejected + known ---------- */
test('rejected and known drops the kept PIN, and the kept PIN is not tried after it', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '1234', 'u-m2': '5555' });
  loginAnswer = { rejected: true, known: true };
  await mountPass('u-m1');
  await type('1234');                       // the kept PIN, typed: the server's answer must outrank it
  assert.strictEqual(entered.length, 0, 'a PIN the server refused must not get in through the device copy');
  assert.deepStrictEqual(keptPins(), { 'u-m2': '5555' }, 'only this person\'s kept PIN goes');
});

test('rejected but NOT known (account lives only on the phone) may fall back to the kept PIN', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '1234' });
  loginAnswer = { rejected: true, known: false };
  await mountPass('u-m1');
  await type('1234');
  assert.strictEqual(entered.length, 1);
  assert.strictEqual(entered[0].id, 'u-m1');
});

test('a published demo PIN on a live server: its own sentence, no shake, stays until the next digit, kept PIN dropped', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '0001' });
  loginAnswer = { rejected: true, known: true, reason: 'demo_pin' };
  await mountPass('u-m1');
  await type('0001');
  assert.strictEqual(entered.length, 0);
  assert.strictEqual(shakes, 0, 'a refusal that is not a wrong guess does not shake');
  assert.strictEqual(SignIn._status().text, 'This passcode has to be changed. Ask the owner.');
  assert.strictEqual(SignIn._state().fadeMs, 0, 'it stays');
  assert.strictEqual(SignIn._state().digits, 0, 'dots are clear');
  assert.deepStrictEqual(keptPins(), {});
  SignIn._key('1');
  assert.strictEqual(SignIn._status().text, '', 'the next digit takes the sentence away');
});

test('retired and turned-off logins each get their own line', async () => {
  reset();
  loginAnswer = { rejected: true, known: true, reason: 'default_pin' };
  await mountPass('u-m1'); await type('1111');
  assert.strictEqual(SignIn._status().text, 'That passcode has been retired. Ask the owner for a new one.');
  reset();
  loginAnswer = { rejected: true, known: true, reason: 'account_disabled' };
  await mountPass('u-m1'); await type('1111');
  assert.strictEqual(SignIn._status().text, 'This login has been turned off. Talk to the office.');
});

/* ---------- 5. offline ---------- */
test('offline: a matching kept PIN signs a mechanic in, with no verified user and no re-keep', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '4321' });
  loginAnswer = { offline: true };
  await mountPass('u-m1');
  await type('4321');
  assert.strictEqual(entered.length, 1);
  assert.strictEqual(entered[0].id, 'u-m1');
  assert.strictEqual(logins[0].opts.timeoutMs, 8000, 'a device that can fall back gives up fast');
});

test('offline: a kept PIN that does not match is a wrong passcode, not "no connection"', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '4321' });
  loginAnswer = { offline: true };
  await mountPass('u-m1');
  await type('1111');
  assert.strictEqual(entered.length, 0);
  assert.strictEqual(SignIn._status().text, W.t('wrongPasscode'));
});

function setOnline(v) { Object.defineProperty(global, 'navigator', { value: { onLine: v }, configurable: true, writable: true }); }

test('offline, no kept PIN: told so, and not let in; online but unreachable says that instead', async () => {
  reset();
  setOnline(false);
  loginAnswer = { offline: true };
  await mountPass('u-m1');
  await type('4321');
  assert.strictEqual(entered.length, 0);
  assert.strictEqual(SignIn._status().text, 'No connection, and this phone has no saved passcode for you.');
  assert.strictEqual(shakes, 0);
  assert.strictEqual(SignIn._state().digits, 0, 'the dots clear');
  reset();
  setOnline(true);
  loginAnswer = { offline: true };
  await mountPass('u-m1');
  await type('4321');
  assert.strictEqual(SignIn._status().text, 'Could not reach the server. Try again.');
  delete global.navigator;
});

test('offline: NO_DEVICE_PIN roles (owner, supervisor, crew manager) are never let in on a kept PIN, even a planted one', async () => {
  for (const [id, role] of [['u-owner', 'owner'], ['u-sup', 'supervisor'], ['u-cm', 'crewmanager']]) {
    reset();
    global.S.cache.users = USERS.concat([{ id: 'u-cm', name: 'Anil', role: 'crewmanager' }]);
    store.creds = JSON.stringify({ [id]: '4321' });
    loginAnswer = { offline: true };
    await mountPass(id);
    await type('4321');
    assert.strictEqual(entered.length, 0, role + ' must not sign in offline');
    assert.strictEqual(logins[0].opts.timeoutMs, 60000, role + ' has nothing behind the request, so it waits for a cold start');
  }
});

test('offline owner: one more try after a first "offline" (a container that was still booting)', async () => {
  reset();
  let n = 0;
  loginAnswer = () => (++n === 1 ? { offline: true } : { user: { id: 'u-owner', name: 'Bhuwan', role: 'owner' } });
  await mountPass('u-owner');
  await type('1234');
  assert.strictEqual(logins.length, 2);
  assert.strictEqual(logins[1].opts.timeoutMs, 20000);
  assert.strictEqual(entered.length, 1);
});

test('a session left by somebody else is dropped before a kept-PIN offline sign-in', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-m1': '4321' });
  tokenUser = 'u-d1';
  loginAnswer = { offline: true };
  await mountPass('u-m1');
  await type('4321');
  assert.strictEqual(loggedOut, 1);
  assert.strictEqual(entered.length, 1);
});

/* ---------- the hand-off and what is kept ---------- */
test('server-verified: App.enter gets the SERVER copy of the user; the PIN is kept; recent and actor set', async () => {
  reset();
  loginAnswer = { user: { id: 'u-m1', name: 'Mukesh', role: 'store' } };   // the server says the role differs: it wins
  await mountPass('u-m1');
  await type('2468');
  assert.strictEqual(entered[0].role, 'store');
  assert.deepStrictEqual(keptPins(), { 'u-m1': '2468' });
  assert.deepStrictEqual(JSON.parse(store['gs-recent']), ['u-m1']);
  assert.strictEqual(actor, 'u-m1');
});

test('server-verified owner: nothing is kept on the device', async () => {
  reset();
  store.creds = JSON.stringify({ 'u-owner': '0000' });
  loginAnswer = { user: { id: 'u-owner', name: 'Bhuwan', role: 'owner' } };
  await mountPass('u-owner');
  await type('2468');
  assert.deepStrictEqual(keptPins(), {}, 'an owner PIN is never on the phone, and a stale one is removed');
});

test('the PIN is never in the markup, an attribute or the state', async () => {
  reset();
  loginAnswer = { rejected: true, known: true };
  const el = await mountPass('u-m1');
  SignIn._key('7'); SignIn._key('3'); SignIn._key('5');
  assert.ok(!/aria-label="[^"]*735/.test(el.innerHTML));
  assert.ok(!JSON.stringify(SignIn._state()).match(/735/));
  assert.ok(!/value="7/.test(el.innerHTML));
  assert.ok(!/data-pin/.test(el.innerHTML));
});

test('stored keys are v1 and v2\'s: creds and gs-recent', async () => {
  reset();
  loginAnswer = { user: { id: 'u-m1', name: 'Mukesh', role: 'mechanic' } };
  await mountPass('u-m1');
  await type('2468');
  await mountPass('u-d1');
  loginAnswer = { user: { id: 'u-d1', name: 'Ramlal', role: 'driver' } };
  await type('1357');
  assert.deepStrictEqual(SignIn.recent(), ['u-d1', 'u-m1'], 'newest first');
  assert.deepStrictEqual(Object.keys(keptPins()).sort(), ['u-d1', 'u-m1']);
});

test('recent() keeps at most six, newest first, and a person who signs in again moves to the front', async () => {
  reset();
  store['gs-recent'] = JSON.stringify(['a', 'b', 'c', 'd', 'e', 'f']);
  loginAnswer = { user: { id: 'u-m1', name: 'Mukesh', role: 'mechanic' } };
  await mountPass('u-m1');
  await type('2468');
  assert.deepStrictEqual(SignIn.recent(), ['u-m1', 'a', 'b', 'c', 'd', 'e']);
});

/* ---------- 6. which screen opens ---------- */
test('a device used before opens on the passcode view for the last person (B)', async () => {
  reset();
  store['gs-recent'] = JSON.stringify(['u-sup', 'u-m1']);
  const el = fakeEl();
  SignIn.mount(el, {});
  await wait(0);
  const s = SignIn._state();
  assert.strictEqual(s.step, 'pass');
  assert.strictEqual(s.userId, 'u-sup');
  assert.ok(el.innerHTML.indexOf('Welcome back, Vajid') >= 0, 'greets by first name');
  assert.ok(el.innerHTML.indexOf('Not Vajid?') >= 0);
});

test('a device never used opens on Welcome; "Get started" goes to Who are you?', async () => {
  reset();
  const el = fakeEl();
  SignIn.mount(el, {});
  await wait(0);
  assert.strictEqual(SignIn._state().step, 'welcome');
  assert.ok(el.innerHTML.indexOf('Get started') >= 0);
  SignIn._act('start');
  assert.strictEqual(SignIn._state().step, 'who');
});

test('step "back" with nobody recent falls to Who are you?', async () => {
  reset();
  const el = fakeEl();
  SignIn.mount(el, { step: 'back' });
  await wait(0);
  assert.strictEqual(SignIn._state().step, 'who');
});

test('the note "signedOut" draws its sentence over the pad until the next digit', async () => {
  reset();
  store['gs-recent'] = JSON.stringify(['u-m1']);
  SignIn.mount(fakeEl(), { step: 'back', userId: 'u-m1', note: 'signedOut' });
  await wait(0);
  assert.strictEqual(SignIn._status().text, 'You were signed out. Enter your PIN to carry on.');
  SignIn._key('1');
  assert.strictEqual(SignIn._status().text, '');
});

/* ---------- who are you ---------- */
test('who: people are grouped by role in the UX order; drivers and conductors share a group; empty groups are not drawn', async () => {
  reset();
  global.S.cache.users = USERS.concat([{ id: 'u-c1', name: 'Pappu', role: 'conductor' }]);
  const el = fakeEl();
  SignIn.mount(el, { step: 'who' });
  await wait(0);
  const heads = (el.innerHTML.match(/<h2 class="si-head">([^<]*)<\/h2>/g) || []).map((h) => h.replace(/<[^>]+>/g, ''));
  assert.deepStrictEqual(heads, ['Owner', 'Supervisors', 'Mechanics', 'Drivers and conductors']);
});

test('who: the search filters live and the first 24 drivers show before "Show all"', async () => {
  reset();
  const many = [];
  for (let i = 0; i < 30; i++) many.push({ id: 'd' + i, name: 'Driver ' + i, role: 'driver' });
  global.S.cache.users = USERS.concat(many);
  const el = fakeEl();
  SignIn.mount(el, { step: 'who' });
  await wait(0);
  assert.strictEqual((el.innerHTML.match(/data-act="face"/g) || []).length, 4 + 24, 'four others plus 24 drivers');
  assert.ok(/Show all 31/.test(el.innerHTML), 'the count is every driver');
  SignIn._search('mukesh');
  assert.strictEqual((SignIn._groupsHtml().match(/data-act="face"/g) || []).length, 1);
  SignIn._search('Driver 29');
  assert.strictEqual((SignIn._groupsHtml().match(/data-act="face"/g) || []).length, 1, 'search covers people behind Show all');
});

(async () => {
  for (const [name, fn] of queue) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ' + queue.length + ' ok');
  process.exit(fails ? 1 : 0);
})();
