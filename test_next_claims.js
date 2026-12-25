/* Tests for slice 2 (Claims) of Saathi Next: next/sheets/claims.js (the claims list, one claim, its three small forms, the Money row)
 * and the one line next/screens/money.js gained for the claims store.
 * Run: node test_next_claims.js, test_next_claims_signin.js, test_next_claims_steps.js, test_next_claims_guards.js, one at a time
 *      (each drives a real Chrome over next_cdp.js on a page it builds itself: no server, no port. CL_NO_MUTANTS=1
 *      skips the mutant pass below.)
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 11.3, 2.1, 2.3, 2.7, 3, 4.7 to 4.11, 5, 8.3, 8.4, 8.7, 9.
 *
 * IT IS FOUR FILES, because one file took about 341 s and scripts/run-tests.py ends a suite at 300 s. They share next_claims_harness.js
 * (sources, synthetic page, runner, mutant pass). Every check and every mutant is in exactly one of them:
 *   test_next_claims.js          the list, Money (MROW, MTOT), the draft (KEEP, CLOSE), Send (WAIT, TERM), the answer rows and codes (ANSWERS, CODES)
 *   test_next_claims_signin.js   WENT, SIGNIN, SYNC, TOB
 *   test_next_claims_steps.js    BODYB, SETTLE, SMALL, RF
 *   test_next_claims_guards.js   TWICE, SAVED (no confirm after a save), CAPS, CTL, WORDS, ASKED, STATIC
 *
 * WHAT THEY HOLD (spec 11.3; the names are the ones in the output):
 *   the draft     kept 500 ms after typing; closing 100 ms after a key asks nothing and the words are on the device; after a failed
 *                 keep the close asks
 *   Send          waits for a preview with a digest of the draft shown; a change after it blocks Send until the new one
 *   the answers   each row of 4.8's table, every code of 8.4. TRIPWIRE: "went, not saved" draws no Send, no Told, no Not claiming, and
 *                 survives closing and opening again
 *   a sync        while he types in "What happened": the same node, the same cursor (the real App._draw and App.onData). The stored
 *                 claim becoming "sent" while he types shows body B
 *   body B        a step opens its sheet, the hint order, reject and withdraw, settle off until paid, reopen rules
 *   the list      totals over open claims only, cashless out of received, "-" for nothing, the quiet badge from quietItems
 *   Money         the row is not drawn with no told claim, nor for the office; once one is told it is, for the owner and the supervisor.
 *                 TRIPWIRE: the claims store held back for good, and the total still draws
 *   and           2.7's read failure (retry, never "gone"), onOpen run twice, every write re-testing its capability, section 5's control
 *                 ids, the words against 8.3 / 8.4 / 8.7, and no rule, colour or document href in the file
 *
 * EVERY CHECK WAS SHOWN RED: MUTANTS at the foot breaks one line of one source (in memory) and names the check that must go red, as in
 * test_next_insurance.js. A mutant whose `from` text is no longer in the source is itself a failure. Every fixture is synthetic: no real
 * registration, person, phone, policy, insurer or address. */
'use strict';
const { assert, path, ROOT, read, CL, MO, check, main, src } = require('./next_claims_harness.js');

/* ---- the claims list (4.7) ---- */
const LIST = 'claims list: totals over open claims only, cashless out of received, "-" for nothing, the quiet badge from quietItems';
check(LIST, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.open('claims', {}, 300);
    var el = H.topEl(), out = {};
    out.counts = H.qa('.in-count', el).map(function (n) { return [H.text('.in-count-l', n), H.text('.in-count-n', n)]; });
    out.foots = H.qa('.k-foot', el).map(function (n) { return n.textContent; });
    out.rows = H.qa('[data-control="cl-row"]', el).map(function (n) { return { id: n.getAttribute('data-args'), badge: (H.q('.k-badge', n) || {}).className || '' }; });
    out.quiet = ClaimRules.quietItems(function (s) { return S.cache[s] || []; }, H.NOW).map(function (q) { return q.incidentId; });
    out.cashlessWord = W.t('csCashless', { n: '12,000' });
    out.noAmountWord = InsureWords.say('csNoAmount', { n: 1 }, 1);
    await H.closeAll();
    /* nothing claimed, approved or received: a dash, never 0 */
    H.reset('owner', function (f) { f.claims = f.claims.filter(function (c) { return c.id === 'cl-i3'; }); });
    await H.open('claims', {}, 300);
    out.dashes = H.qa('.in-count-n', H.topEl()).map(function (n) { return n.textContent; });
    await H.closeAll();
    return out;
  });
  assert.deepStrictEqual(r.counts, [['Claimed', '\u20b965,000'], ['Approved', '\u20b940,000'], ['Received', '\u20b930,000']], 'open claims only; cashless not in received');
  assert.ok(r.foots.indexOf(r.cashlessWord) >= 0, 'the cashless line: ' + JSON.stringify(r.foots));
  assert.ok(r.foots.indexOf(r.noAmountWord) >= 0, 'the "no amount yet" line: ' + JSON.stringify(r.foots));
  assert.deepStrictEqual(r.dashes, ['-', '-', '-'], 'nothing written: a dash');
  assert.deepStrictEqual(r.quiet, ['i3']);
  const amber = r.rows.filter((x) => /amber/.test(x.badge)).map((x) => x.id);
  assert.deepStrictEqual(amber, ['i3'], 'the amber badge is the quiet claim\'s, from quietItems: ' + JSON.stringify(r.rows));
  assert.deepStrictEqual(r.rows.map((x) => x.id).sort(), ['i2', 'i3', 'i4', 'i5', 'i6'], 'open and closed rows');
});

/* ---- Money (3) ---- */
const MROW = 'Money: the row is not drawn with no told claim, nor for the office; once one is told it is, for the owner and the supervisor';
check(MROW, async (page) => {
  const r = await page.evaluate(async function () {
    function has() { return App.slotRows('moneyMore', H.ctx()).join('').indexOf(W.t('clRow')) >= 0; }
    var out = {};
    H.reset('owner', function (f) { f.claims = [{ id: 'cl-i1', incidentId: 'i1', note: 'a draft only', updatedAt: H.NOW }]; }); out.ownerDraft = has();
    H.reset('supervisor', function (f) { f.claims = []; }); out.supNone = has();
    H.reset('office'); out.office = has();
    H.reset('owner'); out.owner = has();
    H.reset('supervisor'); out.sup = has();
    out.sub = App.slotRows('moneyMore', H.ctx()).join('');
    out.subWord = InsureWords.say('csCountOpen', { n: 3 }, 3);
    return out;
  });
  assert.deepStrictEqual([r.ownerDraft, r.supNone, r.office], [false, false, false], 'not drawn: ' + JSON.stringify(r));
  assert.deepStrictEqual([r.owner, r.sup], [true, true], 'drawn once a claim is told');
  assert.ok(r.sub.indexOf(r.subWord) >= 0, 'its sub counts the open claims');
});

const MTOT = 'TRIPWIRE: the claims store held back for good, and the Money total still draws';
check(MTOT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    S.cache = {}; X.holdClaims = true;
    var host = document.createElement('div'); document.body.appendChild(host);
    var sc = App.registry().screens.money;
    function draw() { sc.render(host, H.ctx()); }
    X.onRedraw = draw;
    draw();
    await H.sleep(400);
    var tot = H.q('[data-control="money-total"]', host);
    return { total: !!(tot && H.q('.n4-nospend, .k-hero', tot)), skel: !!(tot && H.q('[class*="skel"]', tot)), html: (tot ? tot.innerHTML : host.innerHTML).slice(0, 300) };
  });
  assert.strictEqual(r.total, true, 'the total is drawn: ' + r.html);
  assert.strictEqual(r.skel, false, 'not still loading');
});

/* ---- the draft (4.8, 2.1) ---- */
const KEEP = 'the draft is kept 500 ms after typing, not before, and a sync is asked for';
check(KEEP, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var note = H.q('#cl-note', H.topEl()), k0 = X.kicks;
    note.focus(); H.input(note, 'Rear bumper hit at a signal');
    await H.sleep(300);
    var early = H.stored('i1');
    await H.sleep(400);
    var later = H.stored('i1');
    var out = { early: early ? early.note : null, later: later ? later.note : null, kicked: X.kicks > k0, sub: H.text('.k-row-sub', H.q('[data-cl-r="state"]', H.topEl())) };
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.early, null, 'not kept at 300 ms');
  assert.strictEqual(r.later, 'Rear bumper hit at a signal', 'kept by 700 ms');
  assert.strictEqual(r.kicked, true, 'ClaimRules.kick after the keep');
  assert.ok(/Kept/i.test(r.sub), 'the state says it was kept: ' + r.sub);
});

const CLOSE = 'closing 100 ms after a key asks nothing and the words are on the device; after a failed keep the close asks';
check(CLOSE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var note = H.q('#cl-note', H.topEl());
    H.input(note, 'Hit while reversing');
    await H.sleep(100);
    var n0 = X.previews.length;
    H.q('.k-close', H.topEl()).click(); await H.sleep(50);
    var out = { asked: H.dialog() };
    await H.sleep(900);
    out.stored = (H.stored('i1') || {}).note || null;
    out.previewsAfter = X.previews.length - n0;
    out.open = !!Kit.sheet.top();
    await H.closeAll();
    /* a keep that fails: said, and the close asks */
    H.reset('owner');
    await H.claim('i1');
    X.failPut = 'claims';
    H.input(H.q('#cl-note', H.topEl()), 'Will not keep');
    await H.sleep(700);
    out.toast = H.toast();
    H.q('.k-close', H.topEl()).click(); await H.sleep(300);
    out.asked2 = H.dialog();
    await H.closeAll();
    out.notSaved = W.t('shNotSaved');
    return out;
  });
  assert.strictEqual(r.asked, null, 'closing asked: ' + r.asked);
  assert.strictEqual(r.open, false, 'the sheet closed');
  assert.strictEqual(r.stored, 'Hit while reversing', 'the words are on the device');
  assert.strictEqual(r.previewsAfter, 0, 'a closed claim asked for a preview');
  assert.ok(r.toast.indexOf(r.notSaved) >= 0, 'the failed keep is said: ' + r.toast);
  assert.ok(r.asked2, 'after a failed keep the close asks');
});

/* ---- Send (4.8) ---- */
const WAIT = 'Send waits for a preview with a digest of the draft shown; a change after it blocks Send until the new one';
check(WAIT, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var release; X.previewHold = new Promise(function (res) { release = res; });
    X.sendAnswer = { ok: false, code: 'server_error' };
    await H.claim('i1');
    var out = { offBefore: H.sendOff() };
    H.send().click(); await H.sleep(100);
    out.sentBefore = X.sends.length;
    X.previewHold = null; release(); await H.sleep(200);
    out.onAfter = !H.sendOff();
    H.input(H.q('#cl-note', H.topEl()), 'changed');
    out.offAfterChange = H.sendOff();
    H.send().click(); await H.sleep(50);
    out.sentWhileStale = X.sends.length;
    await H.sleep(1200);
    out.onAgain = !H.sendOff();
    H.send().click(); await H.sleep(200);
    out.digest = X.sends.length ? X.sends[X.sends.length - 1].digest : null;
    out.lastDigest = X.lastDigest;
    out.lastPreviewNote = X.previews.length ? X.previews[X.previews.length - 1].draft.note : null;
    out.draftNote = X.sends.length ? X.sends[0].draft.note : null;
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.offBefore, true, 'Send is off before a preview');
  assert.strictEqual(r.sentBefore, 0, 'a press before the preview sends nothing');
  assert.strictEqual(r.onAfter, true, 'on once the preview is here');
  assert.strictEqual(r.offAfterChange, true, 'a change blocks Send at once');
  assert.strictEqual(r.sentWhileStale, 0, 'nothing sent on a stale preview');
  assert.strictEqual(r.onAgain, true, 'on again with the new preview');
  assert.strictEqual(r.lastPreviewNote, 'changed', 'the new preview was asked for the draft as typed');
  assert.strictEqual(r.digest, r.lastDigest, 'Send carries the newest digest');
  assert.strictEqual(r.draftNote, 'changed', 'and the draft as typed');
});

const TERM = 'a bus renewed before its old policy ended: the claim goes to the old one\'s insurer with its document; with only the later one written here, that is said';
check(TERM, async (page) => {
  const r = await page.evaluate(async function () {
    function renewed(known) {
      return function (f) {
        var g = f.meta[0];
        g.insurers.push({ id: 'ins-c2', name: 'Test Insurer Two', email: 'claims@two.example', hours: 24 });
        g.policyInsurer = { 'TESTPOL-OLD': 'ins-c2', 'TESTPOL-NEW': 'ins-c1' };
        f.buses[0].docs = [{ type: 'Insurance', number: 'TESTPOL-NEW', expiry: H.dayStr(370) }];
        f.policies = [{ id: 'po-b1-' + H.dayStr(370), kind: 'policy', busId: 'b1', number: 'TESTPOL-NEW', start: H.dayStr(6), expiry: H.dayStr(370), pdf: ['/uploads/newterm.pdf'] }];
        if (known) f.policies.push({ id: 'po-b1-' + H.dayStr(5), kind: 'policy', busId: 'b1', number: 'TESTPOL-OLD', start: H.dayStr(-359), expiry: H.dayStr(5), pdf: ['/uploads/oldterm.jpg'] });
      };
    }
    async function look(known) {
      H.reset('owner', renewed(known));
      await H.claim('i1');
      var el = H.topEl(), o = { to: H.text('[data-cl-r="to"]', el), att: (H.q('[data-cl-r="att"]', el) || {}).innerHTML || '', send: H.text('.cl-send', el), warn: H.text('.k-sheet-act .in-warn', el),
                                off: H.sendOff(), state: H.text('[data-cl-r="state"]', el) };
      await H.closeAll();
      return o;
    }
    return { known: await look(true), not: await look(false),
             words: W.t('pcBeginsWhy', { start: InsureWords.day(H.dayStr(6)), date: InsureWords.day(ClaimRules.ymd(H.find('incidents', 'i1').at)) }) };
  });
  assert.ok(/Test Insurer Two/.test(r.known.to) && /claims@two\.example/.test(r.known.to), 'the old policy\'s insurer: ' + r.known.to);
  assert.ok(/oldterm\.jpg/.test(r.known.att) && !/newterm/.test(r.known.att), 'the old policy\'s document');
  assert.ok(/claims@two\.example/.test(r.known.send) && !/anyway/.test(r.known.send) && !r.known.off && !r.known.warn, 'Send goes there, with nothing to warn of: ' + r.known.send + ' / ' + r.known.warn);
  assert.ok(/Test Insurer One/.test(r.not.to), 'only the new one is known: it is what there is');
  assert.strictEqual(r.not.warn, r.words, 'and the page says that it begins after the accident');
  assert.ok(/anyway/.test(r.not.send) && !r.not.off, 'it does not stop Send, whose words say so: ' + r.not.send);
});

const CODES = 'every code of 8.4 says its own words (anything else: pcFailUnknown with the code)';
check(CODES, async (page) => {
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const a = spec.indexOf('### 8.4'), b = spec.indexOf('### 8.5'), pairs = [];
  spec.slice(a, b).split('\n').forEach((l) => {
    if (!/^\|/.test(l)) return;
    const cells = l.split('|').slice(1, -1).map((x) => x.trim());
    for (let i = 0; i + 1 < cells.length; i += 2) {
      const code = /^`(\w+)`$/.exec(cells[i]), word = /^`(\w+)`/.exec(cells[i + 1]);
      if (code && word) pairs.push([code[1], word[1]]);
    }
  });
  assert.ok(pairs.length >= 21, 'the 8.4 rows were read: ' + pairs.length);
  const r = await page.evaluate(function (ps) {
    var bad = [];
    /* the whole sentence, placeholders filled, in both languages: many refusals begin with the same words */
    ['en', 'hi'].forEach(function (lang) {
      W.setLang(lang);
      var vals = { address: 'x@y.example', mb: 5, name: 'Test Owner', names: W.t('pcAttPaper'), field: W.t('pcWhat'), words: W.t('pcClosedNot') };
      ps.forEach(function (p) {
        var got = NextClaims.failWords({ code: p[0], address: 'x@y.example', limitMb: 5, byName: 'Test Owner', items: [{ key: 'paper' }], field: 'note' });
        var want = W.t(p[1], vals);
        if (got !== want) bad.push(lang + ' ' + p[0] + ' -> ' + got + ' (wanted ' + p[1] + ': ' + want + ')');
      });
    });
    W.setLang('en');
    ClaimRules.STOP_CODES.forEach(function (c) {
      var res = { code: c, reg: 'R', policy: 'P', insurer: 'I' }, g = NextClaims.failWords(res), sw = NextClaims.stopWords(res);
      if (!sw || g !== W.t('pcFailOther', { words: sw })) bad.push(c + ' -> ' + g);
    });
    return { bad: bad, unk: NextClaims.failWords({ code: 'weird_code' }), unkWant: W.t('pcFailUnknown', { code: 'weird_code' }),
             anon: NextClaims.failWords({ code: 'sending' }), anonWant: W.t('pcFailSendingAnon') };
  }, pairs);
  assert.deepStrictEqual(r.bad, []);
  assert.strictEqual(r.unk, r.unkWant);
  assert.strictEqual(r.anon, r.anonWant, 'sending with no name');
});

/* each row of 4.8's answer table */
const ANSWERS = 'each row of 4.8\'s answer table: sent, already sent, no answer, changed, too large, told another way, deleted, any refusal';
check(ANSWERS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function press(answer) {
      H.reset('owner');
      X.sendAnswer = answer;
      await H.claim('i1');
      H.input(H.q('#cl-note', H.topEl()), 'Bumper');
      await H.sleep(1100);
      H.send().click(); await H.sleep(400);
      var el = H.topEl();
      return { toast: H.toast(), hero: H.text('.k-hero-label', el), result: H.text('[data-cl-result]', el), gone: H.text('.k-empty-t', el),
               mailOpen: !!H.q('details.cl-more[open]', el), sendOn: !H.sendOff(), stored: H.stored('i1'), body: el ? el.textContent : '' };
    }
    var sentRec = { id: 'cl-i1', incidentId: 'i1', busId: 'b1', sentAt: H.NOW, sentBy: 'u-own', sentTo: ['claims@insurer.example'], sentSubject: 'S', sentBody: 'B', updatedAt: H.NOW };
    out.sent = await press({ ok: true, sent: true, claim: sentRec }); await H.closeAll();
    out.already = await press({ ok: true, sent: true, already: true, sentByName: 'Test Supervisor', sentAt: H.NOW - 60000 }); await H.closeAll();
    out.noanswer = await press({ ok: false, code: 'no_answer' }); await H.closeAll();
    out.changed = await press({ ok: false, code: 'preview_changed', preview: { ok: true, digest: 'dg-new', subject: 'New subject', body: 'New body', mailSet: true, state: 'draft', stoppers: [] } }); await H.closeAll();
    out.big = await press({ ok: false, code: 'too_large', limitMb: 20, items: [{ key: 'inc:0', kind: 'damage', n: 1 }] });
    out.bigRow = H.qa('[data-cl-r="att"] .k-row-sub', H.topEl()).map(function (n) { return n.textContent; }).join('|');
    await H.closeAll();
    out.told = await press({ ok: false, code: 'told_other_way' }); await H.closeAll();
    out.goneA = await press({ ok: false, code: 'incident_gone' }); await H.closeAll();
    out.refused = await press({ ok: false, code: 'smtp_auth' }); await H.closeAll();
    out.w = { sent: W.t('pcSentToast', { insurer: 'Test Insurer One' }), stateSent: W.t('pcStateSent'), already: W.t('pcAlreadySent', { name: 'Test Supervisor', time: InsureWords.time(H.NOW - 60000) }),
              noanswer: W.t('pcNoAnswer'), changed: W.t('pcChanged'), big: W.t('pcTooBig', { mb: 20, names: '' }).slice(0, 12), attBig: W.t('pcAttTooBig'),
              told: W.t('pcFailTold'), gone: W.t('pcGone'), auth: W.t('pcFailAuth') };
    return out;
  });
  const w = r.w;
  assert.ok(r.sent.toast.indexOf(w.sent) >= 0, 'sent: the toast: ' + r.sent.toast);
  assert.strictEqual(r.sent.hero, w.stateSent, 'sent: body B');
  assert.ok(!r.sent.stored || !r.sent.stored.sentAt, 'sent: nothing "sent" was written on the device');
  assert.ok(r.already.toast.indexOf(w.already) >= 0, 'already: ' + r.already.toast);
  assert.strictEqual(r.already.hero, w.stateSent, 'already: sent until the record is here');
  assert.ok((r.noanswer.result || '').indexOf(w.noanswer) >= 0 && r.noanswer.sendOn, 'no answer: said, Send again: ' + JSON.stringify(r.noanswer.result));
  assert.ok((r.changed.result || '').indexOf(w.changed) >= 0 && r.changed.mailOpen && /New body/.test(r.changed.body), 'changed: said, the new mail opened');
  assert.ok(r.big.body.indexOf(w.big) >= 0 && r.bigRow.indexOf(w.attBig) >= 0, 'too large: pcTooBig and the row: ' + r.bigRow);
  assert.ok(r.told.toast.indexOf(w.told) >= 0, 'told another way: ' + r.told.toast);
  assert.strictEqual(r.goneA.gone, w.gone, 'deleted: pcGone');
  assert.ok((r.refused.result || '').indexOf(w.auth) >= 0 && r.refused.stored && r.refused.stored.note === 'Bumper', 'a refusal: its sentence, the draft kept');
});

const MUTANTS = [
  { name: 'a closed claim counts in the totals', file: CL, from: 'if (open) {\n        var lw', to: 'if (true) {\n        var lw', red: LIST },
  { name: 'cashless counts as received', file: CL, from: "add('received', a.received);", to: "add('received', a.received === null ? a.cashless : a.received);", red: LIST },
  { name: 'nothing is drawn as 0', file: CL, from: "esc(n === null ? '-' : money(n))", to: 'esc(money(n || 0))', red: LIST },
  { name: 'the quiet badge is not from quietItems', file: CL, from: "r.quiet ? 'amber' : 'grey'", to: "r.days > 0 ? 'amber' : 'grey'", red: LIST },
  { name: 'the Money row is drawn with no told claim', file: CL, from: " && (CR().isOpen(claims[i]) || CR().isClosed(claims[i]))) return W.t('clRow');", to: ") return W.t('clRow');", red: MROW },
  { name: 'the Money total waits for the claims store', file: MO, from: "u.ensureLoaded(ctx, STORES.slice());\n    if (ctx.can('logIncident') && u.ensureLoaded(ctx, ['claims'])) reading = true;", to: "u.ensureLoaded(ctx, STORES.concat(['claims']));", red: MTOT },
  { name: 'the draft is kept at once', file: CL, from: 'var KEEP_MS = 500,', to: 'var KEEP_MS = 10,', red: KEEP },
  { name: 'a keep does not kick a sync', file: CL, from: 'if (rec) { c.claim = rec; c.keptAt = rec.updatedAt; C.kick(); }', to: 'if (rec) { c.claim = rec; c.keptAt = rec.updatedAt; }', red: KEEP },
  { name: 'closing drops a keep that is waiting', file: CL, from: 'if (c.t.keep) { clearTimeout(c.t.keep); c.t.keep = null; keepNow(c); }\n        c.closed = true;', to: 'c.closed = true;', red: CLOSE },
  { name: 'a failed keep leaves the sheet clean', file: CL, from: 'c.marking = true; markDirty(el); c.marking = false;', to: '', red: CLOSE },
  { name: 'Send does not wait for the newest preview', file: CL, from: 'stale: (c.pgen || 0) !== (c.gen || 0) };', to: 'stale: false };', red: WAIT },
  { name: 'the document of the policy that runs out last goes with it', file: CL, from: 'C.licenceOf(c.driver), C.docOf(rc));', to: 'C.licenceOf(c.driver), C.documentOf(c.bus, c.policies));', red: TERM },
  { name: 'a policy that begins after the accident is not said', file: CL, from: "ex.start ? W.t('pcBeginsWhy', { start: IW().day(ex.start), date: IW().day(ex.date) })", to: "ex.start ? ''", red: TERM },
  { name: 'Send does not say "anyway" for it', file: CL, from: " || s.code === 'notBegun'", to: '', red: TERM },
  { name: 'a sent claim shows no body B until the record is here', file: CL, from: "if (r && r.kind === 'sent' && !(c.claim && CR().stateOf(c.claim) !== 'draft')) return r.claim ? 'told' : 'sending';", to: '', red: ANSWERS },
  { name: 'no answer is drawn as "went"', file: CL, from: "if (code === 'no_answer') results[incId] = { kind: 'noanswer' };", to: "if (code === 'no_answer') results[incId] = { kind: 'went', address: '' };", red: ANSWERS },
  { name: 'the changed mail is not opened', file: CL, from: 'c.mailOpen = true;', to: '', red: ANSWERS },
  { name: 'a refusal code says the unknown words', file: CL, from: "case 'smtp_auth': return W.t('pcFailAuth');", to: '', red: CODES },
  { name: 'two refusal codes say each other\'s words', file: CL, from: "case 'smtp_auth': return W.t('pcFailAuth');", to: "case 'smtp_auth': return W.t('pcFailReach');", red: CODES },
  { name: 'a stop code is not said as its stop', file: CL, from: "if (CR().STOP_CODES.indexOf(code) >= 0) return W.t('pcFailOther', { words: stopWords(res) });", to: '', red: CODES }
];
main(MUTANTS).catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
