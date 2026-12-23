/* Part of the claims suite for slice 2 of Saathi Next (next/sheets/claims.js). This file holds: body B (steps, settle), told another way, not claiming, the read failure.
 * The other parts are test_next_claims.js, test_next_claims_signin.js, test_next_claims_steps.js and test_next_claims_guards.js; they share
 * next_claims_harness.js (the sources, the synthetic page, the runner and the mutant pass). See test_next_claims.js for what the whole holds.
 * Run: node test_next_claims_steps.js   (CL_NO_MUTANTS=1 skips the mutant pass at the foot.)
 * EVERY CHECK WAS SHOWN RED: MUTANTS at the foot breaks one line of one source (in memory) and names the check that must go red. */
'use strict';
const { assert, path, ROOT, read, CL, MO, check, main, src } = require('./next_claims_harness.js');

/* ---- body B (4.8 B, 4.9) ---- */
const BODYB = 'body B: a step opens its sheet; the hint is the first reason in ClaimRules\' order; reject and withdraw close it';
check(BODYB, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i2');
    out.steps = H.qa('[data-cl-step]', H.topEl()).map(function (n) { return n.getAttribute('data-cl-step'); });
    H.q('[data-cl-step="survey"]', H.topEl()).click(); await H.sleep(600);
    out.title = H.text('.k-sheet-title', H.topEl()); out.titleWant = W.t('pcStepSurvey');
    out.saveCtl = !!H.q('[data-control="cl-step-save"]', H.topEl());
    H.input(H.q('#cs-name', H.topEl()), ''); H.input(H.q('#cs-date', H.topEl()), '');
    out.hint = H.text('.k-sheet-act .k-hint', H.topEl()).replace(/\u00a0/g, '').trim();
    out.hintWant = InsureWords.stepWhy(ClaimRules.stepProblem('survey', { name: '', phone: '', date: '' }, H.NOW));
    out.saveOff = H.q('[data-control="cl-step-save"]', H.topEl()).getAttribute('aria-disabled') === 'true';
    H.input(H.q('#cs-name', H.topEl()), 'Test Surveyor'); H.input(H.q('#cs-date', H.topEl()), H.dayStr(0));
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.survey = (H.stored('i2').survey || {}).name || null;
    await H.closeAll();
    H.reset('owner');
    await H.claim('i2');
    H.q('[data-act="clStep"][data-args="reject"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-why', H.topEl()), 'Not covered');
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.reject = H.stored('i2').closed;
    await H.closeAll();
    H.reset('owner');
    await H.claim('i3');
    H.q('[data-act="clStep"][data-args="withdraw"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-why', H.topEl()), 'Repaired ourselves');
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(700);
    out.withdraw = H.stored('i3').closed;
    await H.closeAll();
    return out;
  });
  assert.deepStrictEqual(r.steps, ['claimNo', 'survey', 'estimate', 'approved', 'paid'], 'five step rows');
  assert.strictEqual(r.title, r.titleWant, 'the step opens its sheet: ' + r.title);
  assert.strictEqual(r.saveCtl, true);
  assert.ok(r.hintWant && r.hint === r.hintWant, 'the hint is the first reason: "' + r.hint + '" / "' + r.hintWant + '"');
  assert.strictEqual(r.saveOff, true);
  assert.strictEqual(r.survey, 'Test Surveyor', 'the step was saved');
  assert.ok(r.reject && r.reject.how === 'rejected' && r.reject.why === 'Not covered', 'rejected: ' + JSON.stringify(r.reject));
  assert.ok(r.withdraw && r.withdraw.how === 'withdrawn', 'withdrawn: ' + JSON.stringify(r.withdraw));
});

const SETTLE = 'body B: settle is off until paid is written, then one press closes it; reopen follows ClaimRules.mayReopen';
check(SETTLE, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i3');
    var s = H.q('[data-act="clSettle"]', H.topEl());
    out.offUnpaid = s.getAttribute('aria-disabled') === 'true';
    s.click(); await H.sleep(300);
    out.closedUnpaid = !!H.stored('i3').closed;
    out.toast1 = H.toast();
    await H.closeAll();
    H.reset('owner');
    await H.claim('i2');
    s = H.q('[data-act="clSettle"]', H.topEl());
    out.onPaid = s.getAttribute('aria-disabled') !== 'true';
    s.click(); await H.sleep(500);
    out.settled = (H.stored('i2').closed || {}).how || null;
    out.toast2 = H.toast();
    await H.closeAll();
    H.reset('owner'); await H.claim('i4'); out.ownerSettled = !!H.q('[data-act="clReopen"]', H.topEl()); await H.closeAll();
    H.reset('owner'); await H.claim('i6'); out.ownerNot = !!H.q('[data-act="clReopen"]', H.topEl());
    if (out.ownerNot) { H.q('[data-act="clReopen"]', H.topEl()).click(); await H.sleep(500); }
    out.reopened = H.stored('i6').closed || null;
    await H.closeAll();
    H.reset('supervisor'); await H.claim('i6'); out.supNot = !!H.q('[data-act="clReopen"]', H.topEl()); await H.closeAll();
    out.w = { need: W.t('pcSettleNeedPaid'), closed: W.t('pcClosedToast') };
    return out;
  });
  assert.strictEqual(r.offUnpaid, true, 'off until paid');
  assert.strictEqual(r.closedUnpaid, false, 'a press does not close it');
  assert.ok(r.toast1.indexOf(r.w.need) >= 0, 'and says why: ' + r.toast1);
  assert.strictEqual(r.onPaid, true);
  assert.strictEqual(r.settled, 'settled');
  assert.ok(r.toast2.indexOf(r.w.closed) >= 0, 'toast: ' + r.toast2);
  assert.strictEqual(r.ownerSettled, true, 'the owner may reopen a settled claim');
  assert.strictEqual(r.ownerNot, true, 'the owner may reopen "not claimed"');
  assert.strictEqual(r.reopened, null, 'reopened: ' + JSON.stringify(r.reopened));
  assert.strictEqual(r.supNot, false, 'the supervisor may not');
});

/* ---- told another way, not claiming (4.10, 4.11) ---- */
const SMALL = 'told another way and not claiming: written through ClaimRules, the owner marks, the supervisor suggests';
check(SMALL, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner');
    await H.claim('i1');
    H.q('[data-control="cl-told"]', H.topEl()).click(); await H.sleep(600);
    out.toldOff = H.q('[data-control="cl-told-save"]', H.topEl()).getAttribute('aria-disabled') === 'true';
    H.q('[data-act="clHow"][data-args="phone"]', H.topEl()).click();
    H.input(H.q('#ct-ref', H.topEl()), 'TESTREF-9');
    H.q('[data-control="cl-told-save"]', H.topEl()).click(); await H.sleep(900);
    var t = H.stored('i1') || {};
    out.told = { how: t.toldHow, ref: t.toldRef, at: typeof t.toldOtherWayAt === 'number' };
    out.toldToast = H.toast();
    out.heroAfter = H.text('.k-hero-label', H.topEl());
    await H.closeAll();
    H.reset('owner');
    await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    out.markCtl = !!H.q('[data-control="cl-not-mark"]', H.topEl());
    H.input(H.q('#cn-why', H.topEl()), 'Too small');
    H.q('[data-control="cl-not-mark"]', H.topEl()).click(); await H.sleep(700);
    out.mark = (H.stored('i1') || {}).closed || null;
    await H.closeAll();
    H.reset('supervisor');
    await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    out.suggestCtl = !!H.q('[data-control="cl-not-suggest"]', H.topEl());
    H.input(H.q('#cn-why', H.topEl()), 'Driver paid');
    H.q('[data-control="cl-not-suggest"]', H.topEl()).click(); await H.sleep(700);
    var sg = H.stored('i1') || {};
    out.suggest = { s: sg.notClaimSuggest ? sg.notClaimSuggest.why : null, closed: !!sg.closed };
    await H.closeAll();
    out.w = { told: W.t('pcToldSaved'), hero: W.t('pcStateTold') };
    return out;
  });
  assert.strictEqual(r.toldOff, true, 'Save is off until "how" is chosen');
  assert.deepStrictEqual(r.told, { how: 'phone', ref: 'TESTREF-9', at: true });
  assert.ok(r.toldToast.indexOf(r.w.told) >= 0, r.toldToast);
  assert.strictEqual(r.heroAfter, r.w.hero, 'the claim is drawn again as told');
  assert.strictEqual(r.markCtl, true);
  assert.ok(r.mark && r.mark.how === 'notclaimed' && r.mark.why === 'Too small', 'marked: ' + JSON.stringify(r.mark));
  assert.strictEqual(r.suggestCtl, true);
  assert.deepStrictEqual(r.suggest, { s: 'Driver paid', closed: false }, 'suggested, not closed');
});

/* ---- 2.7, 2.3, section 5 ---- */
const RF = 'a device read that fails, or a store Cache could not read, is "could not read" with a way to try again (never "gone"), in the list, the claim and a step';
check(RF, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function one(name, args, key, cacheOnly) {
      H.reset('owner');
      if (cacheOnly) X.unread = ['claims']; else X.failRead = true;
      await H.open(name, args, 450);
      var el = H.topEl();
      out[key] = { err: (el.textContent || '').indexOf(W.t('csReadFail')) >= 0, retry: !!H.q('[data-act="clRetry"]', el), gone: (el.textContent || '').indexOf(W.t('pcGone')) >= 0 };
      X.failRead = false; X.unread = [];
      var b = H.q('[data-act="clRetry"]', el);
      if (b) { b.click(); await H.sleep(450); }
      out[key].after = (H.topEl().textContent || '').indexOf(W.t('csReadFail')) < 0;
      await H.closeAll();
    }
    await one('claims', {}, 'list');
    await one('claim', { incidentId: 'i1' }, 'claim');
    await one('claimStep', { incidentId: 'i2', step: 'estimate' }, 'step');
    await one('claim', { incidentId: 'i1' }, 'claimUnread', true);
    await one('claimStep', { incidentId: 'i2', step: 'estimate' }, 'stepUnread', true);
    return out;
  });
  ['list', 'claim', 'step', 'claimUnread', 'stepUnread'].forEach((k) => assert.deepStrictEqual(r[k], { err: true, retry: true, gone: false, after: true }, k + ': ' + JSON.stringify(r[k])));
});

const MUTANTS = [
  { name: 'the step hint is never the rule\'s reason', file: CL, from: "setPrimary(el, p !== null, p ? IW().stepWhy(p) : '');", to: "setPrimary(el, p !== null, '');", red: BODYB },
  { name: 'reject closes as withdrawn', file: CL, from: "step === 'reject' ? 'rejected' : 'withdrawn'", to: "'withdrawn'", red: BODYB },
  { name: 'settle is on before paid', file: CL, from: "paid ? settle : offRow(settle, W.t('pcSettleNeedPaid'))", to: 'settle', red: SETTLE },
  { name: '"not claimed" can be reopened by anyone', file: CL, from: "if (canNow('notClaim') && C.mayReopen(cl))", to: 'if (true)', red: SETTLE },
  { name: 'told another way drops the reference', file: CL, from: "return { how: v.how, ref: val(el, 'ct-ref'),", to: "return { how: v.how, ref: '',", red: SMALL },
  { name: 'the supervisor marks instead of suggesting', file: CL, from: "var mode = ctx.can('notClaim') ? 'mark' : (ctx.can('suggestNotClaim') ? 'suggest' : null);", to: "var mode = 'mark';", red: SMALL },
  { name: 'the claim read failure is drawn as gone', file: CL, from: "if (unread(['claims', 'incidents', 'buses', 'meta'])) throw new Error('unread');", to: '', red: RF },
  { name: 'the read failure has no retry act', file: CL, from: "return Kt().error({ title: W.t('csReadFail'), act: 'clRetry' });", to: "return Kt().error({ title: W.t('csReadFail') });", red: RF },
  { name: 'the list read failure is drawn as an empty list', file: CL, from: "if (unread(['claims'])) { setSub(el, ' '); paint(failHtml()); return; }", to: '', red: RF }
];
main(MUTANTS).catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
