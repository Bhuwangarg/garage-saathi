/* Tests for next/sheets/logins.js (slice S3 of saathi-next-gaps: logins and PINs). Run: node test_next_s3.js
 * Plain node, no browser, no server: Sync, Kit's overlays and the document are stubbed; App, Kit's rows, W, Caps and
 * Seats are the real ones.
 *
 * The claims, from saathi-next-gaps-ui.md section 6:
 *   1. a PIN is made with crypto.getRandomValues only (never Math.random), never an easy one, and a server 400 makes another
 *   2. a PIN reaches ONE place, the pinOnce sheet's body: not ctx.open's args, not localStorage/sessionStorage, not a
 *      console call, not a toast, not a data attribute; pinOnce is modal, asks before closing, has no Copy or Share, and
 *      is forgotten when it closes (and the source has no console call and no Math.random at all)
 *   3. who may act on whom is the server's rule: the sets are read out of sync_server.py and compared, and the rows the
 *      reader may not act on carry no act and no chevron
 *   4. a bus batch sends only the seat-holders with no login, and a person the server made nothing for says "Not made";
 *      one whose login was deleted says that, and who can bring it back
 *   5. the staff register: groups in order, no crew, ", you", offline has no actions; lgAdd offers the right roles,
 *      says why on 400 and 409, and clears the typed PIN; delete is the owner's and never their own
 *   6. a login asked for goes with a random key, the same one until the server has answered (22 Dec 2026): the server
 *      makes one login for one key, so pressing again after a lost answer never makes a second. The real server and a
 *      real bad line are test_login_repeat.py's and test_next_login_line_browser.js's
 *   7. a new PIN whose answer is lost may be working: that is said, the next press sends the same PIN, and it is shown
 *      once the server has said yes; meanwhile it is kept for whoever asked and is nowhere else (claim 2)
 *   8. the two forms, drawn again when the signal comes back, hold what was typed in them, which is what they send
 *   9. while the first copy of the records is arriving nobody is said to have no login, and none is offered to be made:
 *      the login may only not have come
 * Each claim was broken once, alone, and watched go red; the mutation is in the build report. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const first = require('./next_first_copy.js');

const NEXT = path.join(__dirname, 'next');
const SRC = fs.readFileSync(path.join(NEXT, 'sheets', 'logins.js'), 'utf8');

/* ---------- spies on everything a PIN must not reach ---------- */
const leaks = { console: [], storage: [] };
['log', 'info', 'warn', 'error', 'debug', 'trace'].forEach((m) => { console[m] = (...a) => { leaks.console.push(a.join(' ')); }; });
const out = (s) => process.stdout.write(s + '\n');
const mem = () => ({ getItem: () => null, removeItem: () => {}, setItem: (k, v) => { leaks.storage.push(String(k) + '=' + String(v)); } });
global.localStorage = mem();
global.sessionStorage = mem();

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Caps = require(path.join(__dirname, 'v2', 'caps.js'));
global.Seats = require(path.join(__dirname, 'v2', 'seats.js'));

/* the overlays, recorded */
let opened, dialogs, toasts, notes, dialogAnswer, writes;
function reset() { opened = []; dialogs = []; toasts = []; notes = []; dialogAnswer = true; writes = []; }
reset();
Kit.sheet.open = (spec) => {
  const el = { acts: {}, listeners: {}, addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }, querySelector() { return null; } };
  const h = { el, spec, closed: 0, close() { this.closed++; if (spec.onClose) spec.onClose(); }, update() {} };
  opened.push(h);
  return h;
};
Kit.sheet.close = () => {};
Kit.on = (el, act, fn) => { el.acts[act] = fn; };
/* a list answers one dialog each (a function as it is pressed), and Cancel when it has run out */
Kit.dialog = (o) => {
  dialogs.push(o);
  const a = Array.isArray(dialogAnswer) ? dialogAnswer.shift() : dialogAnswer;
  return Promise.resolve(typeof a === 'function' ? a() : !!a);
};
Kit.toast = (t) => { toasts.push(String(t)); };
Kit.note = (o) => { notes.push(o); };
Kit.shake = () => {};

global.App = require(path.join(NEXT, 'app.js'));
const Logins = require(path.join(NEXT, 'sheets', 'logins.js'));
const sheets = App.registry().sheets;

/* ---------- a random source we control ---------- */
let draws = [];
function setCrypto(c) { Object.defineProperty(globalThis, 'crypto', { value: c, configurable: true, writable: true }); }
function drawing(list) { draws = list.slice(); setCrypto({ getRandomValues: (a) => { a[0] = draws.length ? draws.shift() : 4000000000; return a; } }); }
const RANDOM_BANNED = () => { throw new Error('Math.random was called'); };
Math.random = RANDOM_BANNED;
function online(on) { Object.defineProperty(globalThis, 'navigator', { value: { onLine: on }, configurable: true, writable: true }); }
online(true);

/* ---------- data: values here are test values, not anybody's PIN ---------- */
const USERS = [
  { id: 'u-own', name: 'Owner One', role: 'owner' },
  { id: 'u-own2', name: 'Owner Two', role: 'owner' },
  { id: 'u-sup', name: 'Sup One', role: 'supervisor' },
  { id: 'u-cm', name: 'Crew Boss', role: 'crewmanager' },
  { id: 'u-st', name: 'Store One', role: 'store' },
  { id: 'u-me', name: 'Mech One', role: 'mechanic' },
  { id: 'u-of', name: 'Office One', role: 'office' },
  { id: 'u-d1', name: 'Driver Has', role: 'driver' },
  { id: 'u-gone', name: 'Removed', role: 'store', _deleted: true }
];
const DRIVERS = [
  { id: 'd1', name: 'Driver Has', userId: 'u-d1', busId: 'b1', crewRole: 'driver', driverSlot: 1 },
  { id: 'd2', name: 'Driver Needs', busId: 'b1', crewRole: 'driver', driverSlot: 2 },
  { id: 'c1', name: 'Conductor Needs', busId: 'b1', crewRole: 'conductor' },
  { id: 'd9', name: 'Loose Person', crewRole: 'driver' }
];
const BUSES = [{ id: 'b1', regNo: 'RJ14 PB 0001' }];

/* a ctx, and its person signed in on this device (App.context reads S) */
function ctxFor(role, id) {
  const cache = { users: USERS.slice(), drivers: DRIVERS.slice(), buses: BUSES };
  global.S = { user: { id: id || ('u-' + role), role }, cache };
  return {
    write: async (store, obj) => {
      writes.push({ store, obj: JSON.parse(JSON.stringify(obj)) });
      const i = cache[store].findIndex((x) => x.id === obj.id);
      if (i >= 0) cache[store][i] = obj; else cache[store].push(obj);
      return obj;
    },
    role, user: { id: id || ('u-' + role), role },
    can: (cap) => Caps.can(role, cap), rows: (s) => cache[s] || [],
    open(name, args, el) { opened.push({ ctxOpen: { name, args } }); return null; },
    redraw() {}, now: () => 0, desk: false
  };
}
const openedViaCtx = () => opened.filter((o) => o.ctxOpen);
const pinSheets = () => opened.filter((o) => o.spec && o.spec.name === 'pinOnce');
const tick = () => new Promise((r) => setTimeout(r, 5));
async function settle() { for (let i = 0; i < 6; i++) await tick(); }

let fails = 0;
async function test(name, fn) {
  reset(); online(true); drawing([]);
  leaks.console.length = 0; leaks.storage.length = 0;
  try { await fn(); out('  ok  ' + name); }
  catch (e) { out(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}
/* the PIN (e.g. '4821') must be nowhere but the sheet body */
function assertNowhere(pin) {
  const s = JSON.stringify;
  assert(!leaks.console.some((c) => c.indexOf(pin) >= 0), 'the PIN reached the console');
  assert(!leaks.storage.some((c) => c.indexOf(pin) >= 0), 'the PIN reached web storage');
  assert(!toasts.some((c) => c.indexOf(pin) >= 0), 'the PIN is in a toast');
  assert(!dialogs.some((d) => s(d).indexOf(pin) >= 0), 'the PIN is in a dialog');
  assert(!notes.some((d) => s(d).indexOf(pin) >= 0), 'the PIN is in a note');
  assert(!openedViaCtx().some((o) => s(o).indexOf(pin) >= 0), 'the PIN went through ctx.open args');
  pinSheets().forEach((p) => {
    assert(s(p.spec.title).indexOf(pin) < 0, 'the PIN is in the sheet title');
    (p.spec.body.match(/data-[a-z-]+="[^"]*"/g) || []).forEach((a) => assert(a.indexOf(pin) < 0, 'the PIN is in a data attribute: ' + a));
    assert(s(p.spec.actions).indexOf(pin) < 0, 'the PIN is in the footer');
    assert(s(p.spec.confirmClose).indexOf(pin) < 0, 'the PIN is in the close dialog');
    assert(p.spec.args === undefined && p.spec.sub === undefined, 'pinOnce carries args or a sub');
  });
}

/* what Sync throws (v2/sync.js loginCall): nobody can say whether it was done; or the server said no, 0 being a phone
   with no connection, which has sent nothing */
const lost = (call, status) => Object.assign(new Error(call + ' ' + (status || 0)), { status: status || 0, unsure: true });
const no = (call, status) => Object.assign(new Error(call + ' ' + status), { status, unsure: false });

(async function main() {
  /* ------------------------------------------------------------------ the source */
  await test('logins.js has no console call, no Math.random, no storage and no history', () => {
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert(!/\bconsole\s*\./.test(code), 'a console call');
    assert(!/Math\s*\.\s*random/.test(code), 'Math.random');
    assert(!/localStorage|sessionStorage|indexedDB|\bDB\./.test(code), 'storage');
    assert(!/history\s*\.|pushState/.test(code), 'history');
  });

  /* ------------------------------------------------------------------ the PIN */
  await test('freshPin: four digits from getRandomValues, skips easy PINs and a biased draw', () => {
    drawing([1234, 4294960000, 4294967295, 1111, 20000, 4821]);
    /* 1234 is easy, the two big draws are thrown away, 1111 is four of a kind, 20000 -> 0000 ... 4 digits, 4821 is fine.
       20000 % 10000 = 0 -> '0000' is four of a kind too. */
    assert.strictEqual(Logins.freshPin(), '4821');
    drawing([7]);
    assert.strictEqual(Logins.freshPin(), '0007', 'a short number is padded to four digits');
  });
  await test('freshPin: no crypto, no PIN, and no fallback to Math.random', () => {
    setCrypto(undefined);
    assert.strictEqual(Logins.freshPin(), null);
  });

  /* ------------------------------------------------------------------ who may act on whom */
  await test('the rules are the server\'s: sets read from sync_server.py match', () => {
    const py = fs.readFileSync(path.join(__dirname, 'sync_server.py'), 'utf8');
    const sup = py.match(/SUPERVISOR_MANAGES = \(([^)]*)\)/)[1].match(/"(\w+)"/g).map((x) => x.replace(/"/g, ''));
    ['owner', 'supervisor', 'crewmanager', 'office', 'store', 'mechanic', 'driver', 'conductor'].forEach((t) => {
      assert.strictEqual(Logins.mayPin('supervisor', t, 'x', 'me'), sup.indexOf(t) >= 0, 'supervisor new PIN on ' + t);
      assert.strictEqual(Logins.mayPin('owner', t, 'x', 'me'), true, 'owner new PIN on ' + t);
      assert.strictEqual(Logins.mayRename('supervisor', t), t !== 'owner', 'supervisor rename ' + t);
      assert.strictEqual(Logins.mayRename('owner', t), true);
      assert.strictEqual(Logins.mayPin('store', t, 'x', 'me'), false);
      assert.strictEqual(Logins.mayRename('crewmanager', t), false);
    });
    assert.strictEqual(Logins.mayPin('owner', 'store', 'me', 'me'), false, 'never your own PIN');
    assert.strictEqual(Logins.mayDelete('owner', 'a', 'me'), true);
    assert.strictEqual(Logins.mayDelete('owner', 'me', 'me'), false);
    assert.strictEqual(Logins.mayDelete('supervisor', 'a', 'me'), false);
    assert.deepStrictEqual(Logins.addRoles('supervisor'), ['store', 'mechanic']);
    assert.deepStrictEqual(Logins.addRoles('owner'), ['supervisor', 'crewmanager', 'store', 'mechanic', 'office']);
    assert.deepStrictEqual(Logins.addRoles('mechanic'), []);
  });

  /* ------------------------------------------------------------------ New PIN */
  await test('New PIN: dialog, PIN made here and sent, shown once in a modal pinOnce, nowhere else', async () => {
    const sent = [];
    global.Sync = { setPin: async (id, pin) => { sent.push([id, pin]); return true; } };
    drawing([4821]);
    const ctx = ctxFor('owner');
    assert.strictEqual(sheets.lgNewPin({ id: 'u-st' }, ctx), null);
    await settle();
    assert.strictEqual(dialogs.length, 1);
    assert.strictEqual(dialogs[0].danger, true);
    assert(/Store One/.test(dialogs[0].title), 'the dialog names the person');
    assert.deepStrictEqual(sent, [['u-st', '4821']]);
    assert.strictEqual(pinSheets().length, 1);
    const p = pinSheets()[0];
    assert.strictEqual(p.spec.modal, true, 'modal, so the desk keeps it out of the pane');
    assert.strictEqual(p.spec.detent, 'large');
    assert(p.spec.confirmClose && p.spec.confirmClose.title === 'Close without the PIN?');
    assert(p.spec.body.indexOf('>4821<') >= 0, 'the PIN is in the body');
    assert(!/copy|share/i.test(p.spec.body + JSON.stringify(p.spec.actions)), 'no Copy or Share');
    assert(typeof p.el.acts.lgPinDone === 'function', 'Done is wired');
    assert.strictEqual(Logins.isHeld(), true);
    assertNowhere('4821');
    p.close();
    assert.strictEqual(Logins.isHeld(), false, 'forgotten on close');
  });
  await test('New PIN: a server 400 (a weak PIN) makes another, and only the one that took is shown', async () => {
    const sent = [];
    global.Sync = { setPin: async (id, pin) => { sent.push(pin); if (pin === '3141') throw new Error('setPin 400'); return true; } };
    drawing([3141, 5926]);
    sheets.lgNewPin({ id: 'u-me' }, ctxFor('owner'));
    await settle();
    assert.deepStrictEqual(sent, ['3141', '5926']);
    assert(pinSheets()[0].spec.body.indexOf('>5926<') >= 0 && pinSheets()[0].spec.body.indexOf('3141') < 0);
    assertNowhere('5926'); assertNowhere('3141');
  });
  await test('New PIN: 403 says so, a dead connection says so, and neither shows a PIN', async () => {
    drawing([2718]);
    global.Sync = { setPin: async () => { throw no('setPin', 403); } };
    sheets.lgNewPin({ id: 'u-me' }, ctxFor('owner'));
    await settle();
    assert.deepStrictEqual(toasts, ['You cannot change this login.']);
    toasts.length = 0; drawing([2718]);
    global.Sync = { setPin: async () => { throw no('setPin', 0); } };
    sheets.lgNewPin({ id: 'u-me' }, ctxFor('owner'));
    await settle();
    assert.deepStrictEqual(toasts, ['No new PIN was made. Try again when there is a signal.']);
    assert.strictEqual(dialogs.length, 2, 'the question each time, and nothing that says it may be working');
    assert.strictEqual(pinSheets().length, 0);
    assertNowhere('2718');
  });
  /* 22 Dec 2026: "No new PIN was made" was said over a PIN that the server had set, so nobody knew it and the person was
     locked out; and the next press made another, which a first request arriving late would have taken back. */
  await test('New PIN: no answer came: it is said that the PIN may be working, and the next press sends the same one', async () => {
    const sent = [];
    let fail = lost('setPin');
    global.Sync = { setPin: async (id, pin) => { sent.push(id + ' ' + pin); const f = typeof fail === 'function' ? fail(pin) : fail; if (f) throw f; return true; } };
    const press = async (id, answers, ctx) => { sent.length = dialogs.length = toasts.length = 0; dialogAnswer = answers; sheets.lgNewPin({ id }, ctx || ctxFor('owner')); await settle(); };
    const said = () => dialogs.slice(1).map((d) => [d.title, d.body, d.cancel, d.ok].join(' / '));
    const maybe = (name) => ['No answer came / ' + name + '\'s new PIN may already be working. Try again to see it. / Close / Try again'];
    drawing([2718, 3141, 4821, 5926, 6071, 7283, 8305, 9417]);

    await press('u-st', [true]);
    assert.deepStrictEqual(sent, ['u-st 2718']);
    assert.deepStrictEqual(said(), maybe('Store One'), 'said in a dialog, which stays until it is read');
    assert.deepStrictEqual(toasts, [], 'and nowhere that nothing was made');
    assert.strictEqual(pinSheets().length, 0, 'nobody knows that it works, so it is not shown');
    fail = lost('setPin', 500);
    await press('u-st', [true, true]);
    assert.deepStrictEqual(sent, ['u-st 2718', 'u-st 2718'], 'the next press, and Try again: the same PIN');
    assert.deepStrictEqual(said(), maybe('Store One').concat(maybe('Store One')));
    await press('u-me', [true]);
    assert.deepStrictEqual(sent, ['u-me 3141'], 'another login: a PIN of its own');
    fail = no('setPin', 0);
    await press('u-st', [true]);
    assert.deepStrictEqual([said(), toasts], [maybe('Store One'), []], 'no connection now: the one sent before may still be working');
    fail = no('setPin', 403);
    await press('u-st', [true]);
    assert.deepStrictEqual([said(), toasts], [[], ['You cannot change this login.']]);
    fail = lost('setPin');
    await press('u-st', [true, () => { online(false); return true; }]);
    assert.deepStrictEqual([sent, said(), toasts], [['u-st 2718'], maybe('Store One'), ['Needs a connection']], 'Try again with no connection says why nothing comes of it');
    online(true); fail = null;
    await press('u-st', [true]);
    assert.deepStrictEqual(sent, ['u-st 2718'], 'and is kept all the while');
    assert.strictEqual(pinSheets().length, 1);
    assert(pinSheets()[0].spec.body.indexOf('>2718<') >= 0, 'the server has said yes: shown');
    pinSheets()[0].close();
    await press('u-st', [true]);
    assert.deepStrictEqual(sent, ['u-st 4821'], 'and not kept any longer: the next one is a new PIN');
    pinSheets()[1].close();

    fail = no('setPin', 404);
    await press('u-me', [true]);
    assert.deepStrictEqual([sent, said(), toasts], [['u-me 3141'], [], ['No new PIN was made. Try again when there is a signal.']], 'the server has no such login: nothing is working');
    fail = lost('setPin');
    await press('u-me', [true]);
    assert.deepStrictEqual(sent, ['u-me 5926'], 'nor is that PIN kept');
    fail = (pin) => (pin === '5926' ? no('setPin', 400) : null);
    await press('u-me', [true]);
    assert.deepStrictEqual(sent, ['u-me 5926', 'u-me 6071'], 'the server had refused it, and that was the answer that was lost: another one');
    pinSheets()[2].close();
    fail = lost('setPin');
    await press('u-st', [true]);
    await press('u-st', [true], ctxFor('supervisor', 'u-sup'));
    assert.deepStrictEqual(sent, ['u-st 8305'], 'somebody else on this device: not the PIN the first one had sent');
    fail = null;
    await press('u-st', [true]);
    assert.deepStrictEqual(sent, ['u-st 9417'], 'and it is not kept behind them');
    pinSheets()[3].close();
    assert.strictEqual(Logins.isHeld(), false);
    ['2718', '3141', '4821', '5926', '6071', '7283', '8305', '9417'].forEach(assertNowhere);
  });
  await test('a PIN whose answer comes after whoever asked has signed out is not shown, and nothing is said over the sign-in', async () => {
    const yes = { setPin: async () => true, registerRoster: async () => ({ pins: { 'u-d2': '6071', 'u-c1': '7283' } }) };
    const none = { setPin: async () => { throw lost('setPin'); }, registerRoster: async () => { throw lost('registerRoster'); } };
    for (const [answer, sync] of [['answered', yes], ['no answer', none]]) {
      for (const [now, user] of [['nobody', null], ['another owner', { id: 'u-own2', role: 'owner' }]]) {
        for (const [name, args, asks] of [['lgNewPin', { id: 'u-st' }, 1], ['lgMakeOne', { id: 'd2' }, 0], ['lgBusPins', { busId: 'b1' }, 1]]) {
          reset(); drawing([2718]); dialogAnswer = [true].slice(0, asks);
          const leaving = (call) => (...a) => { S.user = user; return sync[call](...a); };
          global.Sync = { tick: async () => {}, setPin: leaving('setPin'), registerRoster: leaving('registerRoster') };
          sheets[name](args, ctxFor('owner'));
          await settle();
          assert.deepStrictEqual([pinSheets().length, dialogs.length, toasts, notes], [0, asks, [], []], name + ', ' + answer + ', signed in now: ' + now);
          assert.strictEqual(Logins.isHeld(), false);
        }
      }
    }
    reset(); drawing([4821]); global.Sync = yes;
    sheets.lgNewPin({ id: 'u-me' }, ctxFor('owner'));
    await settle();
    assert.strictEqual(pinSheets().length, 1, 'and it is over: the next one works');
    pinSheets()[0].close();
  });
  await test('New PIN: cancelling the dialog sends nothing', async () => {
    let n = 0; global.Sync = { setPin: async () => { n++; } };
    dialogAnswer = false; drawing([2718]);
    sheets.lgNewPin({ id: 'u-me' }, ctxFor('owner'));
    await settle();
    assert.strictEqual(n, 0); assert.strictEqual(pinSheets().length, 0);
  });
  await test('New PIN: a supervisor cannot do an owner\'s, nobody does their own, offline sends nothing', async () => {
    let n = 0; global.Sync = { setPin: async () => { n++; } };
    drawing([2718]);
    const s1 = sheets.lgNewPin({ id: 'u-own' }, ctxFor('supervisor'));
    assert(s1 && /Staff|PIN/.test(s1.title) && /cannot open/.test(s1.body), 'denied with the lock state');
    const s2 = sheets.lgNewPin({ id: 'u-own' }, ctxFor('owner', 'u-own'));
    assert(s2 && /cannot open/.test(s2.body));
    const s3 = sheets.lgNewPin({ id: 'u-st' }, ctxFor('mechanic'));
    assert(s3 && /cannot open/.test(s3.body));
    online(false);
    assert.strictEqual(sheets.lgNewPin({ id: 'u-st' }, ctxFor('owner')), null);
    await settle();
    assert.strictEqual(n, 0); assert.deepStrictEqual(toasts, ['Needs a connection']); assert.strictEqual(dialogs.length, 0);
  });

  /* ------------------------------------------------------------------ one person, no login (D5) and the bus batch */
  await test('Make a PIN for a person with no login: users row + drivers.userId written and pushed, THEN registerRoster, then pinOnce', async () => {
    const log = [];
    global.Sync = {
      tick: async () => { log.push('push'); },
      registerRoster: async (crew) => { log.push(['roster', crew]); return { ok: true, created: 1, pins: { 'u-d2': '6071' } }; }
    };
    const ctx = ctxFor('supervisor');
    const w0 = ctx.write;
    ctx.write = async (st, o) => { log.push('write:' + st); return w0(st, o); };
    assert.strictEqual(sheets.lgMakeOne({ id: 'd2' }, ctx), null);
    await settle();
    assert.deepStrictEqual(log.map((x) => Array.isArray(x) ? x[0] : x), ['write:users', 'write:drivers', 'push', 'roster'], 'the records, the push, then the accounts');
    assert.deepStrictEqual(log[3][1], [{ id: 'u-d2', name: 'Driver Needs', role: 'driver' }]);
    const u = writes.filter((x) => x.store === 'users')[0].obj;
    assert.deepStrictEqual(u, { id: 'u-d2', name: 'Driver Needs', role: 'driver' }, 'the users record is the old app\'s shape');
    const d = writes.filter((x) => x.store === 'drivers')[0].obj;
    assert.strictEqual(d.userId, 'u-d2', 'drivers.userId names the login');
    assert.strictEqual(d.busId, 'b1', 'the rest of the person is kept'); assert.strictEqual(d.driverSlot, 2);
    assert.strictEqual(pinSheets().length, 1);
    assert(pinSheets()[0].spec.body.indexOf('>6071<') >= 0);
    assertNowhere('6071');
    pinSheets()[0].close();
    assert.strictEqual(Logins.isHeld(), false);
  });
  await test('Make a PIN: afterwards the person has a login, so the slot no longer offers "Make a PIN"', async () => {
    global.Sync = { tick: async () => {}, registerRoster: async () => ({ pins: { 'u-d2': '6071' } }) };
    const ctx = ctxFor('supervisor');
    const before = App.slotRows('personSignin', ctx, DRIVERS[1]).join('');
    assert(/Make a PIN for Driver Needs/.test(before) && /No login yet/.test(before));
    sheets.lgMakeOne({ id: 'd2' }, ctx);
    await settle();
    const after = App.slotRows('personSignin', ctx, ctx.rows('drivers').filter((x) => x.id === 'd2')[0]).join('');
    assert(!/Make a PIN/.test(after) && /Signs in as Driver Needs/.test(after), after);
  });
  await test('Make a PIN: if the records cannot be written nothing is sent to registerRoster and no PIN is shown', async () => {
    let n = 0; global.Sync = { tick: async () => {}, registerRoster: async () => { n++; return { pins: {} }; } };
    const ctx = ctxFor('supervisor');
    ctx.write = async () => { throw new Error('no database'); };
    sheets.lgMakeOne({ id: 'd2' }, ctx);
    await settle();
    assert.strictEqual(n, 0); assert.strictEqual(pinSheets().length, 0);
    assert.deepStrictEqual(toasts, ['No new PIN was made. Try again when there is a signal.']);
  });
  await test('Make a PIN: others still on the old default PIN come back too and are all shown, once, nowhere else', async () => {
    global.Sync = { tick: async () => {}, registerRoster: async () => ({ pins: { 'u-d2': '6071', 'u-d1': '7283' } }) };
    sheets.lgMakeOne({ id: 'd2' }, ctxFor('supervisor'));
    await settle();
    assert.strictEqual(pinSheets().length, 1);
    const b = pinSheets()[0].spec.body;
    assert(b.indexOf('>6071<') >= 0 && b.indexOf('>7283<') >= 0, 'both are shown');
    assert(/Driver Needs/.test(b) && /Driver Has/.test(b), 'each under a name');
    assertNowhere('6071'); assertNowhere('7283');
    assert.strictEqual(pinSheets()[0].spec.modal, true);
    pinSheets()[0].spec.onClose();
    assert.strictEqual(Logins.isHeld(), false, 'cleared on close');
  });
  await test('New PIN: setPin 404 (a users row with no server account) goes through registerRoster and shows the PIN it returns', async () => {
    const sent = [];
    global.Sync = {
      setPin: async () => { throw new Error('setPin 404'); },
      registerRoster: async (crew) => { sent.push(crew); return { pins: { 'u-d1': '8305' } }; }
    };
    drawing([2718]);
    sheets.lgNewPin({ id: 'u-d1' }, ctxFor('owner'));
    await settle();
    assert.deepStrictEqual(sent, [[{ id: 'u-d1', name: 'Driver Has', role: 'driver' }]]);
    assert.deepStrictEqual(toasts, []);
    assert.strictEqual(pinSheets().length, 1);
    assert(pinSheets()[0].spec.body.indexOf('>8305<') >= 0);
    assert.strictEqual(writes.length, 0, 'the login records already exist, nothing is rewritten');
    assertNowhere('8305');
  });
  await test('New PIN: a 404 for a login that is not crew still just says it failed', async () => {
    let n = 0;
    global.Sync = { setPin: async () => { throw new Error('setPin 404'); }, registerRoster: async () => { n++; return { pins: {} }; } };
    drawing([2718]);
    sheets.lgNewPin({ id: 'u-st' }, ctxFor('owner'));
    await settle();
    assert.strictEqual(n, 0); assert.strictEqual(pinSheets().length, 0);
    assert.deepStrictEqual(toasts, ['No new PIN was made. Try again when there is a signal.']);
  });
  await test('Make a PIN: a person who already has a login is not sent again', async () => {
    let n = 0; global.Sync = { registerRoster: async () => { n++; return { pins: {} }; } };
    sheets.lgMakeOne({ id: 'd1' }, ctxFor('owner'));
    await settle();
    assert.strictEqual(n, 0);
  });
  await test('bus batch: asks, sends only the seat-holders without a login, shows a row each and "Not made"', async () => {
    const sent = [];
    global.Sync = { tick: async () => {}, registerRoster: async (crew) => { sent.push(crew); return { ok: true, pins: { 'u-d2': '6071', 'u-d1': '7283' } }; } };
    const ctx = ctxFor('owner');
    sheets.lgBusPins({ busId: 'b1' }, ctx);
    await settle();
    assert.strictEqual(dialogs.length, 1);
    assert(/2 people on RJ14 PB 0001/.test(dialogs[0].title), dialogs[0].title);
    assert.strictEqual(dialogs[0].body, 'Each PIN is shown once.');
    assert.deepStrictEqual(sent[0].map((x) => x.id), ['u-d2', 'u-c1', 'u-d1'], 'the two without a login, then Driver Has, whose server account may be missing');
    assert.deepStrictEqual(sent[0].map((x) => x.role), ['driver', 'conductor', 'driver']);
    assert.deepStrictEqual(writes.filter((x) => x.store === 'users').map((x) => x.obj.id), ['u-d2', 'u-c1'], 'a users row for each new login only');
    assert.deepStrictEqual(writes.filter((x) => x.store === 'drivers').map((x) => [x.obj.id, x.obj.userId]), [['d2', 'u-d2'], ['c1', 'u-c1']]);
    const b = pinSheets()[0].spec;
    assert.strictEqual(b.title, 'PINs for RJ14 PB 0001');
    assert(b.body.indexOf('>6071<') >= 0, 'the made PIN is shown');
    assert(b.body.indexOf('>7283<') >= 0, 'a PIN reset for someone else on the bus is shown too');
    assert(/Not made/.test(b.body) && /1 not made\. Open that person and press New PIN\./.test(b.body), 'the missing one says so');
    assert.strictEqual(App.slotRows('busCrew', ctx, BUSES[0]).join(''), '', 'and not "from the bus": everybody on it has a login record now, so its row is gone');
    assert(/Driver 2/.test(b.body) && /Conductor/.test(b.body));
    assertNowhere('6071'); assertNowhere('7283');
    b.onClose();
    assert.strictEqual(Logins.isHeld(), false);
  });
  /* A login the owner deleted (sync_server.py _guard_undelete): the server refuses the users row anybody else pushes for
     it, makes no PIN, and its answer names it in `deleted`. "Try again" would never work, so the sheet says who can. */
  const deletedSync = (ids, pins) => {
    const s = { dropped: [], tick: async () => {}, registerRoster: async () => ({ ok: true, created: 0, pins: pins || {}, deleted: ids }) };
    s.discard = async (key) => { s.dropped.push(key); return true; };
    return s;
  };
  await test('Make a PIN: a login that was deleted is the owner\'s to bring back, and a supervisor is told so, not "try again"', async () => {
    global.Sync = deletedSync(['u-d2']);
    sheets.lgMakeOne({ id: 'd2' }, ctxFor('supervisor'));
    await settle();
    assert.deepStrictEqual(toasts, ['Driver Needs\'s login was deleted. Only the owner can bring it back.']);
    assert.strictEqual(pinSheets().length, 0);
    assert.deepStrictEqual(global.Sync.dropped, ['users|u-d2'], 'the row the server refused is let go, so the person does not read "Signs in as" here nor sit in Not sent');
  });
  await test('Make a PIN: the owner is told to try again, because the owner\'s row brings the login back once it is sent', async () => {
    global.Sync = deletedSync(['u-d2']);
    sheets.lgMakeOne({ id: 'd2' }, ctxFor('owner'));
    await settle();
    assert.deepStrictEqual(toasts, ['No new PIN was made. Try again when there is a signal.']);
    assert.deepStrictEqual(global.Sync.dropped, [], 'the owner\'s row is what brings it back');
  });
  await test('New PIN: a login deleted since this device last heard (setPin 404) says the same', async () => {
    global.Sync = deletedSync(['u-d1']);
    global.Sync.setPin = async () => { throw new Error('setPin 404'); };
    drawing([2718]);
    sheets.lgNewPin({ id: 'u-d1' }, ctxFor('supervisor'));
    await settle();
    assert.deepStrictEqual(toasts, ['Driver Has\'s login was deleted. Only the owner can bring it back.']);
    assert.strictEqual(pinSheets().length, 0);
    assertNowhere('2718');
  });
  await test('bus batch: a deleted login says so in its row and the foot says who can bring it back', async () => {
    global.Sync = deletedSync(['u-d2'], { 'u-c1': '6071' });
    sheets.lgBusPins({ busId: 'b1' }, ctxFor('supervisor'));
    await settle();
    let b = pinSheets()[0].spec;
    assert(b.body.indexOf('>6071<') >= 0, 'the one that was made is shown');
    assert(/Driver Needs[\s\S]*Login deleted/.test(b.body), b.body);
    assert(/Only the owner can bring back a deleted login\./.test(b.body), b.body);
    assert(!/Not made/.test(b.body) && !/not made\. Try again/.test(b.body), 'nothing says to try again');
    assert(b.confirmClose, 'a PIN is on it: closing asks');
    assert.deepStrictEqual(global.Sync.dropped, ['users|u-d2']);
    assertNowhere('6071');
    b.onClose();
    /* one deleted, one that failed: both said */
    reset();
    global.Sync = deletedSync(['u-d2']);
    sheets.lgBusPins({ busId: 'b1' }, ctxFor('supervisor'));
    await settle();
    b = pinSheets()[0].spec;
    assert(/Login deleted/.test(b.body) && /Not made/.test(b.body), b.body);
    assert(/1 not made\. Open that person and press New PIN\. Only the owner can bring back a deleted login\./.test(b.body), b.body);
    assert.strictEqual(b.confirmClose, undefined, 'no PIN on it: closing asks nothing');
    b.onClose();
  });
  /* The login records are written before the server is asked, so "Make PINs for this bus" has nobody left to ask for when
     the call fails: the way on is New PIN on each of them, which makes the login too where there is none (setPin 404). */
  await test('bus batch: a failed call shows no sheet, and says what to do; no answer is not told as "not made"', async () => {
    const note = async (e) => {
      reset();
      global.Sync = { tick: async () => {}, registerRoster: async () => { throw e; } };
      sheets.lgBusPins({ busId: 'b1' }, ctxFor('owner'));
      await settle();
      assert.strictEqual(pinSheets().length, 0);
      assert.deepStrictEqual([dialogs.length, toasts, notes.length], [1, [], 1], 'said once, in a note, which is there for longer than a toast');
      return [notes[0].title].concat(notes[0].lines);
    };
    assert.deepStrictEqual(await note(lost('registerRoster', 500)),
      ['No answer came', 'The PINs may be made, but nobody has seen them.', 'Open each person and press New PIN.']);
    assert.deepStrictEqual(await note(no('registerRoster', 0)),
      ['No new PIN was made. Try again when there is a signal.', 'Open each person and press New PIN.']);
    /* only one of them had no login: that one is named, and there is Try again */
    reset(); dialogAnswer = [true];
    const ctx = ctxFor('owner'), rows = ctx.rows;
    ctx.rows = (s) => (s === 'users' ? rows(s).concat([{ id: 'c1', name: 'Conductor Needs', role: 'conductor' }]) : rows(s));
    global.Sync = { tick: async () => {}, registerRoster: async () => { throw lost('registerRoster'); } };
    sheets.lgBusPins({ busId: 'b1' }, ctx);
    await settle();
    assert.deepStrictEqual([dialogs[1].title, dialogs[1].body, notes, toasts], ['No answer came', 'Driver Needs\'s new PIN may already be working. Try again to see it.', [], []]);
  });
  await test('bus batch: the connection lost while it asks: nothing is written, and the row still works', async () => {
    let n = 0; global.Sync = { tick: async () => {}, registerRoster: async () => { n++; return { pins: {} }; } };
    const ctx = ctxFor('owner');
    sheets.lgBusPins({ busId: 'b1' }, ctx);
    online(false);
    await settle();
    assert.deepStrictEqual([n, writes.length, toasts], [0, 0, ['Needs a connection']]);
    online(true);
    assert(/Make PINs for this bus \(2\)/.test(App.slotRows('busCrew', ctx, BUSES[0]).join('')));
  });
  await test('Make a PIN: no answer came: the login may be made and its PIN is lost, so Try again gives it one from here', async () => {
    let sent = [], there = true, fail = lost('registerRoster');
    global.Sync = {
      tick: async () => {},
      registerRoster: async (crew) => { sent.push('roster ' + crew.map((c) => c.id)); if (fail) throw fail; return { pins: { 'u-d2': '6071' } }; },
      setPin: async (id, pin) => { sent.push(id + ' ' + pin); if (!there) throw no('setPin', 404); return true; }
    };
    const again = 'No answer came / Driver Needs\'s new PIN may already be working. Try again to see it. / Close / Try again';
    const said = () => dialogs.map((d) => [d.title, d.body, d.cancel, d.ok].join(' / '));
    drawing([4821, 5926, 8305]); dialogAnswer = [true];
    sheets.lgMakeOne({ id: 'd2' }, ctxFor('supervisor'));
    await settle();
    assert.deepStrictEqual([said(), toasts], [[again], []]);
    assert.deepStrictEqual(sent, ['roster u-d2', 'u-d2 4821'], 'the login is there: a PIN made here');
    assert(pinSheets().length === 1 && pinSheets()[0].spec.body.indexOf('>4821<') >= 0);
    assertNowhere('4821'); pinSheets()[0].close();

    reset(); sent = []; there = false; dialogAnswer = [true];
    const ctx = ctxFor('supervisor');
    sheets.lgMakeOne({ id: 'd2' }, ctx);
    await settle();
    assert.deepStrictEqual(sent, ['roster u-d2', 'u-d2 5926', 'roster u-d2'], 'the server has no such login: asked for once more');
    assert.deepStrictEqual([said(), toasts], [[again, again], []], 'and lost again: said again');
    sent = []; fail = null; dialogAnswer = true;
    sheets.lgNewPin({ id: 'u-d2' }, ctx);
    await settle();
    assert.deepStrictEqual(sent, ['u-d2 8305', 'roster u-d2'], 'New PIN later on does the same');
    assert(pinSheets().length === 1 && pinSheets()[0].spec.body.indexOf('>6071<') >= 0, 'the PIN the server made is shown');
    ['4821', '5926', '8305', '6071'].forEach(assertNowhere);
  });
  await test('bus batch: one without a login asks the singular question', async () => {
    global.Sync = { tick: async () => {}, registerRoster: async () => ({ pins: {} }) };
    const ctx = ctxFor('owner');
    const withLogins = USERS.concat([{ id: 'c1', name: 'Conductor Needs', role: 'conductor' }]);
    ctx.rows = (s) => ({ users: withLogins, drivers: DRIVERS, buses: BUSES })[s] || [];
    sheets.lgBusPins({ busId: 'b1' }, ctx);
    await settle();
    assert(/^Make a PIN for Driver Needs on RJ14 PB 0001\?$/.test(dialogs[0].title), dialogs[0].title);
  });

  /* ------------------------------------------------------------------ the slots */
  const rowsOf = (name, ctx, rec) => App.slotRows(name, ctx, rec).join('');
  await test('personSignin: rows by reader and by login, with no act where the reader may not act', () => {
    const d1 = DRIVERS[0], d2 = DRIVERS[1];
    let h = rowsOf('personSignin', ctxFor('owner'), d1);
    assert(/Signs in as Driver Has/.test(h) && /New PIN/.test(h) && /Rename the login/.test(h) && !/Make a PIN for/.test(h));
    h = rowsOf('personSignin', ctxFor('owner'), d2);
    assert(/No login yet/.test(h) && /Make a PIN for Driver Needs/.test(h) && !/New PIN/.test(h));
    assert.strictEqual(rowsOf('personSignin', ctxFor('mechanic'), d1), '', 'no cap, no group');
    assert.strictEqual(rowsOf('personSignin', ctxFor('crewmanager'), d1), '');
    /* the status row is not tappable */
    const status = App.slotRows('personSignin', ctxFor('owner'), d1)[0];
    assert(!/data-act/.test(status) && !/k-chev/.test(status));
  });
  await test('personSignin: offline there is one "Needs a connection" row and no PIN action', () => {
    online(false);
    const h = rowsOf('personSignin', ctxFor('owner'), DRIVERS[0]);
    assert(/Needs a connection/.test(h) && !/New PIN/.test(h) && !/Rename the login/.test(h));
  });
  await test('busCrew: the row counts seat-holders without a login, and is gone when there are none', () => {
    let h = rowsOf('busCrew', ctxFor('owner'), BUSES[0]);
    assert(/Make PINs for this bus \(2\)/.test(h), h);
    assert.strictEqual(rowsOf('busCrew', ctxFor('mechanic'), BUSES[0]), '');
    const ctx = ctxFor('owner');
    const all = USERS.concat([{ id: 'd2', name: 'x', role: 'driver' }, { id: 'c1', name: 'y', role: 'conductor' }]);
    ctx.rows = (s) => ({ users: all, drivers: DRIVERS, buses: BUSES })[s] || [];
    assert.strictEqual(rowsOf('busCrew', ctx, BUSES[0]), '');
  });
  await test('while the first copy is arriving nobody is said to have no login, and none is offered to be made', () => {
    const rows = (name, rec) => (over) => rowsOf(name, Object.assign(ctxFor('owner'), over), rec);
    first.bothWays(rows('personSignin', DRIVERS[1]), { whole: () => [W.t('lgNone'), W.t('lgMakeOne', ['Driver Needs'])] });
    first.bothWays(rows('personSignin', DRIVERS[0]), { drawn: () => [W.t('lgSignsAs', ['Driver Has']), W.t('lgRename')], quiet: true });
    first.bothWays(rows('busCrew', BUSES[0]), { whole: () => [W.t('lgBusRow', [2])], quiet: true });
    /* the register: nobody in it yet, and the ones that have come, not counted */
    const register = (none) => (over) => { const c = Object.assign(ctxFor('owner', 'u-own'), none ? { rows: () => [] } : {}, over), s = sheets.staffLogins(undefined, c); return s.sub + ' ' + s.body; };
    first.bothWays(register(true), { whole: () => [W.t('lgCount', [0]), W.t('lgNoStaff')] });
    first.bothWays(register(false), { whole: () => [/^\S+ \S+/.exec(sheets.staffLogins(undefined, ctxFor('owner', 'u-own')).sub)[0]], drawn: () => ['Store One'] });
  });

  /* ------------------------------------------------------------------ the staff register */
  await test('staffLogins: groups in order, no crew, ", you", no deleted, count in the sub', () => {
    const s = sheets.staffLogins(undefined, ctxFor('owner', 'u-own'));
    assert.strictEqual(s.name, 'staffLogins');
    assert.strictEqual(s.sub, '7 logins');
    const heads = (s.body.match(/k-section-t">([^<]*)</g) || []).map((x) => x.replace(/.*">/, '').replace('<', ''));
    assert.deepStrictEqual(heads, ['Owner', 'Supervisor', 'Crew manager', 'Store', 'Mechanic', 'Office']);
    assert(/Owner One, you/.test(s.body));
    assert(!/Driver Has|Removed/.test(s.body), 'no crew, no deleted login');
    assert(/Add a login/.test(JSON.stringify(s.actions)));
  });
  await test('staffLogins: chevron only where the reader may act (supervisor)', () => {
    const s = sheets.staffLogins(undefined, ctxFor('supervisor', 'u-sup'));
    const tapped = (name) => new RegExp('data-act="lgStaffOpen"[^>]*>(?:(?!</button>)[\\s\\S])*' + name).test(s.body);
    assert.strictEqual(tapped('Owner One'), false, 'an owner\'s login: no act');
    assert.strictEqual(tapped('Store One'), true);
    assert.strictEqual(tapped('Mech One'), true);
    assert.strictEqual(tapped('Crew Boss'), true, 'rename is allowed on a crew manager');
    assert.strictEqual(tapped('Sup One'), true, 'own login: rename only');
  });
  await test('staffLogins: offline has the connection row first and no chevrons, no footer', () => {
    online(false);
    const s = sheets.staffLogins(undefined, ctxFor('owner', 'u-own'));
    assert(s.body.indexOf('Needs a connection') >= 0 && s.body.indexOf('Needs a connection') < s.body.indexOf('Owner One'));
    assert(!/lgStaffOpen|k-chev/.test(s.body));
    assert(!s.actions);
  });
  await test('staffLogins: nobody yet is an empty state; a role without manageStaff cannot open it', () => {
    const c = ctxFor('owner'); c.rows = () => [];
    assert(/No staff logins yet/.test(sheets.staffLogins(undefined, c).body));
    ['mechanic', 'store', 'crewmanager', 'office', 'driver'].forEach((r) => assert(/cannot open/.test(sheets.staffLogins(undefined, ctxFor(r)).body), r));
  });
  await test('lgStaff: New PIN and Rename, Delete for the owner only and never their own', () => {
    const own = sheets.lgStaff({ id: 'u-st' }, ctxFor('owner', 'u-own')).body;
    assert(/New PIN/.test(own) && /Rename the login/.test(own) && /Delete this login/.test(own));
    const sup = sheets.lgStaff({ id: 'u-st' }, ctxFor('supervisor', 'u-sup')).body;
    assert(/New PIN/.test(sup) && !/Delete this login/.test(sup));
    const self = sheets.lgStaff({ id: 'u-own' }, ctxFor('owner', 'u-own')).body;
    assert(!/New PIN/.test(self) && /Rename the login/.test(self) && !/Delete this login/.test(self));
    assert(/cannot open/.test(sheets.lgStaff({ id: 'u-own' }, ctxFor('supervisor', 'u-sup')).body), 'a supervisor has nothing to do on an owner');
  });
  await test('lgStaff: delete asks, calls Sync.deleteStaff, toasts, closes', async () => {
    const dels = [];
    global.Sync = { deleteStaff: async (id) => { dels.push(id); return {}; } };
    const spec = sheets.lgStaff({ id: 'u-st' }, ctxFor('owner', 'u-own'));
    const h = Kit.sheet.open(spec); spec.onOpen(h);
    h.el.acts.lgDeleteGo({});
    await settle();
    assert(/Delete Store One's login\?/.test(dialogs[0].title) && dialogs[0].danger === true);
    assert.deepStrictEqual(dels, ['u-st']);
    assert.deepStrictEqual(toasts, ['Login deleted']);
    assert.strictEqual(h.closed, 1);
    assert(!/Store One/.test(sheets.staffLogins(undefined, ctxFor('owner', 'u-own')).body), 'gone from the list at once');
  });
  await test('lgStaff: New PIN here uses the same flow and the PIN stays out of ctx.open', async () => {
    global.Sync = { setPin: async () => true };
    drawing([8352]);
    const ctx = ctxFor('owner', 'u-own');
    const spec = sheets.lgStaff({ id: 'u-me' }, ctx);
    const h = Kit.sheet.open(spec); spec.onOpen(h);
    h.el.acts.lgNewPinGo({});
    await settle();
    assert.strictEqual(pinSheets().length, 1);
    assertNowhere('8352');
  });

  /* ------------------------------------------------------------------ lgAdd, lgRename */
  function addHarness(role, id) {
    const spec = sheets.lgAdd(undefined, ctxFor(role, id));
    const h = Kit.sheet.open(spec);
    const field = { id: 'lg-pin', value: '' };
    h.el.querySelector = (q) => (q === '#lg-pin' ? field : null);
    spec.onOpen(h);
    const type = (id, value) => { (h.el.listeners.input || []).forEach((f) => f({ target: id === 'lg-pin' ? Object.assign(field, { value }) : { id, value } })); };
    return { spec, h, field, type };
  }
  await test('lgAdd: the roles offered follow the server (owner five, supervisor two)', () => {
    const labels = (r) => (sheets.lgAdd(undefined, ctxFor(r)).body.match(/<button[^>]*class="k-chip[^>]*>([^<]*)</g) || []).map((x) => x.replace(/.*>/, '').replace('<', ''));
    assert.deepStrictEqual(labels('owner'), ['Supervisor', 'Crew manager', 'Store', 'Mechanic', 'Office']);
    assert.deepStrictEqual(labels('supervisor'), ['Store', 'Mechanic']);
    assert(/cannot open/.test(sheets.lgAdd(undefined, ctxFor('mechanic')).body));
    assert(/4 digits/.test(sheets.lgAdd(undefined, ctxFor('owner')).body) && /maxlength="4"/.test(sheets.lgAdd(undefined, ctxFor('owner')).body));
  });
  await test('lgAdd: the hint names the first thing missing, in field order', () => {
    const t = addHarness('owner');
    assert(/Type the name/.test(t.spec.actions[0]) && /aria-disabled="true"/.test(t.spec.actions[0]));
    t.type('lg-name', 'New Person');
    t.h.el.acts.lgRole({ args: 'store' });
    t.type('lg-pin', '12');
    t.type('lg-name', 'New Person');
    assert.strictEqual(t.spec.name, 'lgAdd');
  });
  await test('lgAdd: success sends the typed values, clears the PIN field before closing, toasts without the PIN', async () => {
    const sent = [];
    global.Sync = { addStaff: async (o) => { sent.push(Object.assign({}, o)); return { id: 'u-new', name: o.name, role: o.role }; } };
    const t = addHarness('owner');
    t.type('lg-name', '  New   Person '); t.h.el.acts.lgRole({ args: 'mechanic' }); t.type('lg-pin', '7a3b9c0d');
    assert.strictEqual(t.field.value, '7390', 'only digits, at most four');
    let valueAtClose = null;
    const close = t.h.close; t.h.close = function () { valueAtClose = t.field.value; close.call(this); };
    t.h.el.acts.lgAddGo({});
    await settle();
    assert(/^[0-9a-f]{32}$/.test(sent[0].key), 'a random key goes with it');
    delete sent[0].key;
    assert.deepStrictEqual(sent, [{ name: 'New Person', role: 'mechanic', pin: '7390' }]);
    assert.strictEqual(valueAtClose, '', 'cleared first');
    assert.deepStrictEqual(toasts, ['Login added for New Person']);
    assert.strictEqual(t.h.closed, 1);
    assertNowhere('7390');
    assert(/New Person/.test(sheets.staffLogins(undefined, ctxFor('owner')).body), 'listed at once');
  });
  /* a sheet with its error line, filled in; press() sends it and says what the line then says */
  function addForm(name, role, pin, who, id) {
    const t = addHarness(who || 'owner', id);
    const err = { textContent: '', attrs: {}, removeAttribute(k) { delete this.attrs[k]; }, setAttribute(k, v) { this.attrs[k] = v; } };
    t.h.el.querySelector = (q) => (q === '#lg-pin' ? t.field : q === '#lg-err' ? err : null);
    t.type('lg-name', name); t.h.el.acts.lgRole({ args: role }); t.type('lg-pin', pin);
    t.press = async () => { t.h.el.acts.lgAddGo({}); await settle(); return err.textContent; };
    return t;
  }
  /* 22 Dec 2026: the 409 used to say "{name} already has a login", which the server never answered and which would have
     been wrong: two people may have one name. It is a login this form had made and the owner has deleted since. */
  await test('lgAdd: 400, 409 and no answer say why under the PIN; the form is kept', async () => {
    const t = addForm('Dup Person', 'store', '2468');
    const failing = (msg, more) => { global.Sync = { addStaff: async () => { throw Object.assign(new Error(msg), more); } }; };
    failing('addStaff 400', { status: 400, unsure: false });
    assert.strictEqual(await t.press(), 'This PIN is too easy to guess. Choose another.');
    assert.strictEqual(t.h.closed, 0); assert.strictEqual(t.field.value, '2468');
    failing('addStaff 0', { status: 0, unsure: true });
    assert.strictEqual(await t.press(), 'No answer came. It may be done already. Press again to be sure.');
    assert.strictEqual(t.h.closed, 0); assert.strictEqual(t.field.value, '2468');
    failing('addStaff 409', { status: 409, unsure: false });
    assert.strictEqual(await t.press(), 'Dup Person\'s login was deleted. Only the owner can bring it back.');
    assert.deepStrictEqual(toasts, [], 'said once, where the form is');
    failing('addStaff 403', { status: 403, unsure: false });
    assert.strictEqual(await t.press(), '', 'what was said before is taken back when it is pressed again');
    assert.deepStrictEqual(toasts, ['You cannot change this login.']);
    toasts.length = 0;
    failing('addStaff 0', { status: 0, unsure: true });
    t.h.el.acts.lgAddGo({}); t.h.close(); await settle();
    assert.deepStrictEqual(toasts, ['No answer came. It may be done already. Press again to be sure.'], 'the sheet closed meanwhile: a toast');
  });
  await test('lgAdd: the key stays with the login asked for until the server has answered', async () => {
    setCrypto(require('crypto').webcrypto);
    const keys = [];
    let fail = null;
    global.Sync = { addStaff: async (o) => { keys.push(o.key); if (fail) throw fail; return { id: 'u-' + keys.length, name: o.name, role: o.role }; } };
    const lost = Object.assign(new Error('addStaff 0'), { status: 0, unsure: true });
    const said = (n) => Object.assign(new Error('addStaff ' + n), { status: n, unsure: false });
    const last = () => keys[keys.length - 1];

    fail = lost;
    const t = addForm('Key Person', 'store', '2468');
    await t.press(); const first = last();
    assert(/^[0-9a-f]{32}$/.test(first), 'a key goes with the form');
    t.type('lg-pin', '8642'); await t.press();
    assert.strictEqual(last(), first, 'pressed again, with another PIN: the same key');
    fail = said(400); await t.press(); fail = lost; await t.press();
    assert.strictEqual(last(), first, 'a PIN refused in between does not change what is asked for');
    t.type('lg-name', 'Key Persons'); await t.press();
    assert.notStrictEqual(last(), first, 'another name is another login');
    t.type('lg-name', 'Key Person'); t.h.el.acts.lgRole({ args: 'mechanic' }); await t.press();
    assert.notStrictEqual(last(), first, 'and so is another role');
    t.h.el.acts.lgRole({ args: 'store' }); await t.press();
    assert.strictEqual(last(), first, 'the first one again: its own key');
    t.h.close();

    await addForm('Key Person', 'store', '2468').press();
    assert.strictEqual(last(), first, 'the sheet closed and opened again: the same key');
    await addForm('Key Person', 'store', '2468', 'supervisor', 'u-sup').press();
    const theirs = last();
    assert.notStrictEqual(theirs, first, 'somebody else on this device: their own');
    await addForm('Key Person', 'store', '2468').press();
    const mine = last();
    assert(mine !== first && mine !== theirs, 'and what the first person had asked for is not kept behind them');

    const real = Date.now;
    try {
      const open = addForm('Key Person', 'store', '2468'); await open.press();
      Date.now = () => real() + 11 * 60000;
      await open.press();
      assert.strictEqual(last(), mine, 'the same form eleven minutes later: the same key');
      Date.now = () => real() + 22 * 60000;
      fail = null; await addForm('Key Person', 'store', '2468').press();
      assert.notStrictEqual(last(), mine, 'another form eleven minutes later is about another person of that name');
    } finally { Date.now = real; }
    const answered = last();
    await addForm('Key Person', 'store', '2468').press();
    assert.notStrictEqual(last(), answered, 'answered: the next login of that name and role is a new one');
    fail = said(409); const g = addForm('Gone Person', 'store', '2468'); await g.press(); const gone = last();
    fail = null; await g.press();
    assert.notStrictEqual(last(), gone, 'told that the login was deleted, pressing again asks for a new one');

    setCrypto(undefined); await addForm('Plain Person', 'store', '2468').press();
    assert.strictEqual(last(), undefined, 'no random source: no key, as before, and never a made-up one');
  });
  await test('lgRename: a supervisor may rename a crew manager but not an owner; save calls renameStaff', async () => {
    assert(/cannot open/.test(sheets.lgRename({ id: 'u-own' }, ctxFor('supervisor', 'u-sup')).body));
    const calls = [];
    global.Sync = { renameStaff: async (id, name) => { calls.push([id, name]); return {}; } };
    const spec = sheets.lgRename({ id: 'u-cm' }, ctxFor('supervisor', 'u-sup'));
    assert(/value="Crew Boss"/.test(spec.body) && spec.detent === 'medium');
    const h = Kit.sheet.open(spec); spec.onOpen(h);
    h.el.listeners.input.forEach((f) => f({ target: { id: 'lg-name', value: '  Crew   Chief ' } }));
    h.el.acts.lgSaveGo({});
    await settle();
    assert.deepStrictEqual(calls, [['u-cm', 'Crew Chief']]);
    assert.deepStrictEqual(toasts, ['Name saved']);
    assert.strictEqual(h.closed, 1);
  });
  /* 22 Dec 2026: Rename was drawn again with the old name in it, and Save sent the typed one. What a real Chrome shows,
     and where the cursor is, is test_next_login_line_browser.js L7. */
  await test('the signal goes and comes back over a half-filled form: its boxes show what was typed, and that is what is sent', async () => {
    const heard = { online: [], offline: [] };
    global.addEventListener = (t, f) => { heard[t].push(f); };
    global.removeEventListener = (t, f) => { heard[t].splice(heard[t].indexOf(f), 1); };
    const signal = (on) => { online(on); heard[on ? 'online' : 'offline'].slice().forEach((f) => f()); };
    /* a sheet, what its body says now, and what one of its boxes holds: null when the box is not there */
    const open = (spec) => {
      const h = Kit.sheet.open(spec); h.now = spec.body; h.update = (html) => { h.now = html; }; spec.onOpen(h);
      h.type = (id, value) => h.el.listeners.input.forEach((f) => f({ target: { id, value } }));
      h.box = (id) => { const tag = h.now.match(new RegExp('<input[^>]*id="' + id + '"[^>]*>')); return tag && (tag[0].match(/ value="([^"]*)"/) || [0, ''])[1]; };
      return h;
    };
    try {
      const sent = [];
      global.Sync = { renameStaff: async (id, name) => { sent.push(name); return {}; }, addStaff: async (o) => { sent.push([o.name, o.role, o.pin]); return { id: 'u-n', name: o.name, role: o.role }; } };
      const r = open(sheets.lgRename({ id: 'u-st' }, ctxFor('owner')));
      assert.strictEqual(r.box('lg-name'), 'Store One', 'it opens with the name the login has');
      r.type('lg-name', 'Store Two');
      signal(false);
      assert(r.box('lg-name') === null && /Needs a connection/.test(r.now), 'without a signal there is no box, and it says why');
      signal(true);
      assert.strictEqual(r.box('lg-name'), 'Store Two', 'Rename');
      r.el.acts.lgSaveGo({}); await settle();
      assert.deepStrictEqual(sent.splice(0), ['Store Two']);

      const a = open(sheets.lgAdd(undefined, ctxFor('owner')));
      a.type('lg-name', 'New Person'); a.el.acts.lgRole({ args: 'store' }); a.type('lg-pin', '7390');
      signal(false); assert.strictEqual(a.box('lg-name'), null); signal(true);
      assert.deepStrictEqual([a.box('lg-name'), a.box('lg-pin')], ['New Person', '7390'], 'New login');
      assert(/aria-selected="true" data-act="lgRole" data-args="store"/.test(a.now), 'and the role chosen');
      a.el.acts.lgAddGo({}); await settle();
      assert.deepStrictEqual(sent, [['New Person', 'store', '7390']]);
      assert.deepStrictEqual([heard.online.length, heard.offline.length], [0, 0], 'both closed: nothing listens for the signal any more');
    } finally { delete global.addEventListener; delete global.removeEventListener; }
  });
  await test('lgRename: an empty name sends nothing', async () => {
    let n = 0; global.Sync = { renameStaff: async () => { n++; } };
    const spec = sheets.lgRename({ id: 'u-cm' }, ctxFor('owner'));
    const h = Kit.sheet.open(spec); spec.onOpen(h);
    h.el.listeners.input.forEach((f) => f({ target: { id: 'lg-name', value: '   ' } }));
    h.el.acts.lgSaveGo({});
    await settle();
    assert.strictEqual(n, 0);
  });

  /* ------------------------------------------------------------------ words and wiring */
  await test('every lg word has English and Hindi, and no emoji or symbol characters', () => {
    const all = W.all();
    const ids = Object.keys(all).filter((k) => /^lg[A-Z0-9]/.test(k));
    assert(ids.length >= 50, 'only ' + ids.length + ' lg words');
    ids.forEach((id) => {
      assert(all[id].en && all[id].hi, id + ' has no Hindi');
      assert(!/[☀-➿\u{1F000}-\u{1FFFF}]/u.test(all[id].en + all[id].hi), id + ' has a symbol character');
    });
  });
  await test('the sheets and slots are registered, with their caps (no row without one)', () => {
    ['staffLogins', 'lgStaff', 'lgAdd', 'lgRename', 'lgNewPin', 'lgMakeOne', 'lgBusPins'].forEach((n) => assert(sheets[n], n));
    assert(!sheets.pinOnce, 'pinOnce is never registered: nothing can open it by name or with args');
    const c = App.controls();
    assert.strictEqual(c.lgStaff.manageCrewLogins.id, 'lg-newpin');
    assert.strictEqual(c.staffLogins.manageStaff.id, 'lg-add');
  });
  await test('the stylesheet carries the PIN card from the spec and nothing past the floor', () => {
    const css = fs.readFileSync(path.join(NEXT, 'sheets', 'logins.css'), 'utf8');
    assert(/\.lg-pin\s*\{[^}]*var\(--fs-44\)[^}]*letter-spacing: 14px/.test(css));
    assert(/\.lg-pin-s\s*\{[^}]*var\(--fs-22\)/.test(css));
    assert(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')));
  });

  out(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
