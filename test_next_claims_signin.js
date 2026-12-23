/* Part of the claims suite for slice 2 of Saathi Next (next/sheets/claims.js). This file holds: "went", signing in again, a sync while typing, the sent claim.
 * The other parts are test_next_claims.js, test_next_claims_signin.js, test_next_claims_steps.js and test_next_claims_guards.js; they share
 * next_claims_harness.js (the sources, the synthetic page, the runner and the mutant pass). See test_next_claims.js for what the whole holds.
 * Run: node test_next_claims_signin.js   (CL_NO_MUTANTS=1 skips the mutant pass at the foot.)
 * EVERY CHECK WAS SHOWN RED: MUTANTS at the foot breaks one line of one source (in memory) and names the check that must go red. */
'use strict';
const { assert, path, ROOT, read, CL, MO, check, main, src } = require('./next_claims_harness.js');

const WENT = 'TRIPWIRE: "went, not saved" draws no Send, no Told, no Not claiming, and survives closing and opening again';
check(WENT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    X.sendAnswer = { ok: false, code: 'sent_not_recorded', address: 'claims@insurer.example' };
    await H.claim('i1');
    await H.sleep(300);
    H.send().click(); await H.sleep(400);
    function look() {
      var el = H.topEl(), t = el.textContent || '';
      return { send: !!H.q('[data-control="cl-send"]', el), told: !!H.q('[data-control="cl-told"], [data-act="clTold"]', el), not: !!H.q('[data-act="clNot"], [data-act="clMarkNot"]', el),
               went: t.indexOf(W.t('pcStateWent')) >= 0, line: t.indexOf(W.t('pcWent', { address: 'claims@insurer.example' })) >= 0 };
    }
    var out = { first: look() };
    await H.closeAll();
    await H.claim('i1', 600);
    out.again = look();
    await H.closeAll();
    return out;
  });
  [['first', r.first], ['after closing and opening again', r.again]].forEach(([k, v]) => {
    assert.deepStrictEqual(v, { send: false, told: false, not: false, went: true, line: true }, k + ': ' + JSON.stringify(v));
  });
});

/* ---- signed out (8.4 unauthorized): the way to the PIN pad is drawn beside the words ---- */
const SIGNIN = 'signed out: "Sign in again" is drawn only for unauthorized; pressing it closes the claim, keeps the draft on the device and asks for a sync';
check(SIGNIN, async (page) => {
  const r = await page.evaluate(async function () {
    var out = { drawn: {} };
    async function refuse(code) {
      H.reset('owner');
      X.sendAnswer = { ok: false, code: code };
      await H.claim('i1');
      H.input(H.q('#cl-note', H.topEl()), 'Before the refusal');
      await H.sleep(1100);
      H.send().click(); await H.sleep(400);
      return H.q('[data-act="clSignIn"]', H.topEl());
    }
    var codes = ['smtp_auth', 'server_error', 'no_permission', 'rate_limited', 'unauthorized'], i;
    for (i = 0; i < codes.length; i++) { out.drawn[codes[i]] = !!(await refuse(codes[i])); await H.closeAll(); }
    /* nothing waiting to be kept: the press closes the sheet and kicks a sync */
    var b = await refuse('unauthorized');
    out.word = b ? b.textContent : null;
    await H.sleep(700);
    var k0 = X.kicks;
    b.click(); await H.sleep(500);
    out.closed = !Kit.sheet.top();
    out.kicked = X.kicks > k0;
    out.dialog = H.dialog();
    await H.closeAll();
    /* a change typed just before the press: on the device after it */
    b = await refuse('unauthorized');
    H.input(H.q('#cl-note', H.topEl()), 'Typed after the refusal');
    b = H.q('[data-act="clSignIn"]', H.topEl());
    b.click(); await H.sleep(700);
    out.stored = (H.stored('i1') || {}).note || null;
    out.closed2 = !Kit.sheet.top();
    await H.closeAll();
    out.want = W.t('pcSignIn');
    return out;
  });
  assert.deepStrictEqual(r.drawn, { smtp_auth: false, server_error: false, no_permission: false, rate_limited: false, unauthorized: true }, 'drawn only for unauthorized');
  assert.strictEqual(r.word, r.want, 'its words');
  assert.strictEqual(r.closed, true, 'the press closes the claim');
  assert.strictEqual(r.dialog, null, 'and asks nothing');
  assert.strictEqual(r.kicked, true, 'and asks for a sync, which meets the 401');
  assert.strictEqual(r.closed2, true);
  assert.strictEqual(r.stored, 'Typed after the refusal', 'the draft is on the device');
});

/* ---- a sync (2.3, 4.8) ---- */
const SYNC = 'a sync while he types in "What happened" (the real App._draw and App.onData): the same node, the same cursor, the value';
check(SYNC, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var el = H.topEl(), note = H.q('#cl-note', el);
    note.focus(); H.input(note, 'Hit by a truck');
    await H.sleep(700);
    note.setSelectionRange(3, 3);
    /* another login renames the driver and corrects the chassis: a pull lands, the frame draws and tells the sheets */
    X.stores.drivers[0].name = 'Test Driver Renamed';
    X.stores.buses[0].chassis = 'TESTCH9';
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    var told = 0, off = App.onData(function () { told++; });
    App._draw({}); await H.sleep(400);
    off();
    var out = { told: told, same: H.q('#cl-note', el) === note, active: document.activeElement === note, value: note.value, sel: [note.selectionStart, note.selectionEnd],
                facts: (H.q('[data-cl-r="facts"]', el) || {}).textContent || '' };
    await H.closeAll();
    return out;
  });
  assert.ok(r.told >= 1, 'App.onData was told');
  assert.strictEqual(r.same, true, 'the same textarea node');
  assert.strictEqual(r.active, true, 'the cursor is still in it');
  assert.strictEqual(r.value, 'Hit by a truck');
  assert.deepStrictEqual(r.sel, [3, 3]);
  assert.ok(/Renamed/.test(r.facts) && /TESTCH9/.test(r.facts), 'the read-only facts follow the sync: ' + r.facts);
});

const TOB = 'the stored claim becoming "sent" while he types shows body B';
check(TOB, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var el = H.topEl(), note = H.q('#cl-note', el);
    note.focus(); H.input(note, 'Typing');
    await H.sleep(700);
    var rec = H.stored('i1');
    rec.sentAt = H.NOW; rec.sentBy = 'u-sup'; rec.sentTo = ['claims@insurer.example'];
    var app = document.createElement('div'); app.id = 'app'; document.body.appendChild(app);
    App._draw({}); await H.sleep(400);
    var out = { want: W.t('pcStateSent'), hero: H.text('.k-hero-label', H.topEl()), note: !!H.q('#cl-note', H.topEl()), send: !!H.q('[data-control="cl-send"]', H.topEl()) };
    await H.closeAll();
    return out;
  });
  assert.ok(r.hero && r.hero === r.want, 'body B: ' + JSON.stringify(r));
  assert.strictEqual(r.note, false, 'the draft is gone');
  assert.strictEqual(r.send, false, 'no Send');
});

const MUTANTS = [
  { name: 'Told is drawn after it went', file: CL, from: "var K = Kt(), C = CR(), rows = [], busy = !!inFlight[c.incId];\n    if (went(c)) return '';", to: 'var K = Kt(), C = CR(), rows = [], busy = !!inFlight[c.incId];', red: WENT },
  { name: '"went" is forgotten on opening again', file: CL, from: 'c.closed = false; c.h = h; c.lastBody', to: 'c.closed = false; delete results[incId]; c.h = h; c.lastBody', red: WENT },
  { name: 'sign in is drawn for every refusal', file: CL, from: "if (r.code === 'unauthorized') line +=", to: 'if (true) line +=', red: SIGNIN },
  { name: 'sign in does not close the claim', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { C.kick(); });', red: SIGNIN },
  { name: 'sign in asks for no sync', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { h.close(); });', red: SIGNIN },
  { name: 'sign in drops the change waiting to be kept', file: CL, from: 'function () { h.close(); C.kick(); });', to: 'function () { clearTimeout(c.t.keep); c.t.keep = null; h.close(); C.kick(); });', red: SIGNIN },
  { name: 'a sync redraws "What happened"', file: CL, from: "paint(['state', 'suggest', 'stop', 'to', 'att', 'facts', 'mail', 'other', 'foot'], true);", to: "paint(['state', 'suggest', 'stop', 'to', 'what', 'att', 'facts', 'mail', 'other', 'foot'], true);", red: SYNC },
  { name: 'a sync redraws the whole draft', file: CL, from: "paint(['state', 'suggest', 'stop', 'to', 'att', 'facts', 'mail', 'other', 'foot'], true);", to: "c.lastBody = ''; drawAll();", red: SYNC },
  { name: 'a stored claim turned sent is drawn as a draft', file: CL, from: "if (c.kind !== 'draft' || kindOf(c) !== 'draft' || c.fail) { drawAll(); return; }", to: "if (c.kind !== 'draft' || c.fail) { drawAll(); return; }", red: TOB }
];
main(MUTANTS).catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
