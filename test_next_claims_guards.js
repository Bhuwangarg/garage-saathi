/* Part of the claims suite for slice 2 of Saathi Next (next/sheets/claims.js). This file holds: listeners once, no confirm after a save, capabilities, control ids, words, nothing restated.
 * The other parts are test_next_claims.js, test_next_claims_signin.js, test_next_claims_steps.js and test_next_claims_guards.js; they share
 * next_claims_harness.js (the sources, the synthetic page, the runner and the mutant pass). See test_next_claims.js for what the whole holds.
 * Run: node test_next_claims_guards.js   (CL_NO_MUTANTS=1 skips the mutant pass at the foot.)
 * EVERY CHECK WAS SHOWN RED: MUTANTS at the foot breaks one line of one source (in memory) and names the check that must go red. */
'use strict';
const { assert, path, ROOT, read, CL, MO, check, main, src } = require('./next_claims_harness.js');

const TWICE = 'onOpen run a second time on the same handle: one keep per change, one photo per choice (listeners do not stack)';
check(TWICE, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    var h = await H.claim('i1');
    var spec2 = App.registry().sheets.claim({ incidentId: 'i1' }, H.ctx());
    spec2.onOpen(h); await H.sleep(500);
    X.puts = [];
    H.input(H.q('#cl-note', H.topEl()), 'Once');
    await H.sleep(900);
    var n = X.puts.filter(function (p) { return p.store === 'claims'; }).length;
    var inp = H.q('#cl-photo', H.topEl()), dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
    await H.sleep(600);
    var photos = ((H.stored('i1') || {}).photos || []).length;
    await H.closeAll();
    return { puts: n, photos: photos };
  });
  assert.strictEqual(r.puts, 1, 'claims written ' + r.puts + ' times for one change');
  assert.strictEqual(r.photos, 1, 'one photo chosen, ' + r.photos + ' kept');
});

const BADPIC = 'a file that is no picture: it is said under the attachments, the box is emptied, and the next good one takes the line away';
check(BADPIC, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner');
    await H.claim('i1');
    var good = window.NextJob.shrink;
    async function choose() {
      var inp = H.q('#cl-photo', H.topEl()), dt = new DataTransfer();
      dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
      inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(600);
      var line = H.q('#cl-photo-bad', H.topEl());
      return { said: line && !line.hidden ? line.textContent : '', box: H.q('#cl-photo', H.topEl()).value, kept: ((H.stored('i1') || {}).photos || []).length };
    }
    window.NextJob.shrink = function () { return Promise.resolve(''); };
    var bad = await choose();
    window.NextJob.shrink = good;
    var after = await choose();
    await H.closeAll();
    return { bad: bad, after: after };
  });
  assert.deepStrictEqual(r.bad, { said: 'This picture could not be opened. Take it again.', box: '', kept: 0 });
  assert.deepStrictEqual([r.after.said, r.after.kept], ['', 1]);
});

/* 2.1 and 9: no confirm after a save. A real choice fires `input` and then `change` (Chrome); the older checks sent only `change`. */
const SAVED = 'a photo added, or the insurer chosen, is saved and not typed: after `input` then `change`, closing asks nothing';
check(SAVED, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function closeAsk() {
      var res = { dirty: Kit.sheet.top().dirty() };
      H.q('.k-close', H.topEl()).click(); await H.sleep(350);
      res.asked = !!document.querySelector('.k-dialog');
      res.open = !!Kit.sheet.top();
      await H.closeAll();
      return res;
    }
    H.reset('owner');
    var h = await H.claim('i1');
    var inp = H.q('#cl-photo', H.topEl()), dt = new DataTransfer();
    dt.items.add(new File(['x'], 'a.jpg', { type: 'image/jpeg' }));
    inp.files = dt.files;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    await H.sleep(700);
    out.photoKept = ((H.stored('i1') || {}).photos || []).length;
    out.photo = await closeAsk();
    H.reset('owner', function (f) { f.meta[0].policyInsurer = {}; });
    await H.claim('i1');
    var sel = H.q('#cl-ins', H.topEl());
    out.hasSelect = !!sel;
    if (sel) {
      sel.value = 'ins-c1';
      sel.dispatchEvent(new Event('input', { bubbles: true }));
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await H.sleep(700);
      out.linked = H.q('#cl-ins', H.topEl()) === null;
      out.insurer = await closeAsk();
    }
    return out;
  });
  assert.strictEqual(r.photoKept, 1, 'the photo was kept on the device: ' + r.photoKept);
  assert.strictEqual(r.hasSelect, true, 'the insurer select is drawn for a policy with no insurer');
  assert.strictEqual(r.linked, true, 'the choice was saved: the select is gone');
  assert.deepStrictEqual(r.photo, { dirty: false, asked: false, open: false }, 'photo: ' + JSON.stringify(r.photo));
  assert.deepStrictEqual(r.insurer, { dirty: false, asked: false, open: false }, 'insurer: ' + JSON.stringify(r.insurer));
});

const CAPS = 'every act that writes tests its capability again: a login without it writes nothing and sends nothing';
check(CAPS, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    function drop() { S.user = H.USERS.driver; }
    H.reset('owner'); await H.claim('i1'); await H.sleep(300);
    drop();
    H.input(H.q('#cl-note', H.topEl()), 'No right');
    await H.sleep(800);
    out.keep = !!H.stored('i1');
    out.toast = H.toast();
    await H.closeAll();
    H.reset('owner'); await H.claim('i1'); await H.sleep(300);
    X.sendAnswer = { ok: true, sent: true };
    var b = H.send(); drop(); b.click(); await H.sleep(300);
    out.sends = X.sends.length;
    await H.closeAll();
    H.reset('owner'); await H.claim('i2');
    H.q('[data-cl-step="claimNo"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cs-no', H.topEl()), 'TESTCLAIM-1'); drop();
    H.q('[data-control="cl-step-save"]', H.topEl()).click(); await H.sleep(500);
    out.claimNo = H.stored('i2').claimNo || null;
    await H.closeAll();
    H.reset('owner'); await H.claim('i2');
    var st = H.q('[data-act="clSettle"]', H.topEl()); drop(); st.click(); await H.sleep(400);
    out.settle = !!H.stored('i2').closed;
    await H.closeAll();
    H.reset('owner'); await H.claim('i1');
    H.q('[data-act="clNot"]', H.topEl()).click(); await H.sleep(600);
    H.input(H.q('#cn-why', H.topEl()), 'x'); drop();
    H.q('[data-control="cl-not-mark"]', H.topEl()).click(); await H.sleep(500);
    out.not = !!(H.stored('i1') || {}).closed;
    await H.closeAll();
    out.noOpen = W.t('shNoOpen');
    return out;
  });
  assert.strictEqual(r.keep, false, 'a draft was kept');
  assert.ok(r.toast.indexOf(r.noOpen) >= 0, 'and it said so: ' + r.toast);
  assert.strictEqual(r.sends, 0, 'a claim was sent');
  assert.strictEqual(r.claimNo, null, 'a claim number was written');
  assert.strictEqual(r.settle, false, 'a claim was settled');
  assert.strictEqual(r.not, false, 'a claim was marked not claimed');
});

const CTL = 'every control id section 5 gives these sheets is in the body the sheet draws, and is declared to App';
check(CTL, async (page) => {
  const r = await page.evaluate(async function () {
    var out = {};
    async function one(key, name, args, ctl, role) {
      H.reset(role || 'owner'); await H.open(name, args, 450);
      out[key] = !!H.q('[data-control="' + ctl + '"]', H.topEl());
      await H.closeAll();
    }
    await one('row', 'claims', {}, 'cl-row');
    await one('send', 'claim', { incidentId: 'i1' }, 'cl-send');
    await one('told', 'claim', { incidentId: 'i1' }, 'cl-told');
    await one('step', 'claimStep', { incidentId: 'i2', step: 'estimate' }, 'cl-step-save');
    await one('toldSave', 'claimTold', { incidentId: 'i1' }, 'cl-told-save');
    await one('mark', 'claimNot', { incidentId: 'i1' }, 'cl-not-mark');
    await one('suggest', 'claimNot', { incidentId: 'i1' }, 'cl-not-suggest', 'supervisor');
    out.declared = JSON.stringify(App.controls());
    return out;
  });
  ['row', 'send', 'told', 'step', 'toldSave', 'mark', 'suggest'].forEach((k) => assert.strictEqual(r[k], true, k + ': its control id is not in the body'));
  ['cl-row', 'cl-send', 'cl-told', 'cl-step-save', 'cl-told-save', 'cl-not-mark', 'cl-not-suggest'].forEach((id) => assert.ok(r.declared.indexOf('"' + id + '"') >= 0, id + ' is declared'));
});

/* ---- words, and the rules not restated ---- */
const WORDS = 'words: every row of the spec\'s 8.3 and the claims rows of 8.7 are registered, English and Hindi, as written';
check(WORDS, async (page) => {
  const spec = read(path.join(ROOT, 'docs', 'v2', 'plan', 'insurance-tracker-next-ui.md'));
  const a = spec.indexOf('### 8.3'), b = spec.indexOf('### 8.4'), c = spec.indexOf('### 8.7');
  const rows = [];
  spec.slice(a, b).split('\n').forEach((l) => { const m = /^\| `(\w+)`( new)? \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[3], m[4]]); });
  spec.slice(c).split('\n').forEach((l) => { const m = /^\| sheets\/claims\.js \| `(\w+)` \| (.*) \| (.*) \|$/.exec(l); if (m) rows.push([m[1], m[2], m[3]]); });
  assert.ok(rows.length > 150, 'the spec rows were read: ' + rows.length);
  const r = await page.evaluate(function (rs) {
    var all = W.all(), lack = [], wrongEn = [], wrongHi = [];
    rs.forEach(function (x) {
      var w = all[x[0]];
      if (!w) { lack.push(x[0]); return; }
      if (w.en !== x[1]) wrongEn.push(x[0] + ': ' + w.en);
      if (w.hi !== x[2]) wrongHi.push(x[0]);
    });
    return { lack: lack, wrongEn: wrongEn, wrongHi: wrongHi };
  }, rows);
  assert.deepStrictEqual(r.lack, [], 'in the spec and not registered');
  assert.deepStrictEqual(r.wrongEn, [], 'English differs from the spec row');
  assert.deepStrictEqual(r.wrongHi, [], 'Hindi differs from the spec row');
});

const ASKED = 'words: every id claims.js asks W.t or say for is registered with English and Hindi';
check(ASKED, async (page) => {
  const asked = {};
  (src().match(/\b(?:t|say)\('(\w+)'/g) || []).forEach((m) => { asked[/'(\w+)'/.exec(m)[1]] = true; });
  const list = Object.keys(asked);
  assert.ok(list.length > 100, 'ids found: ' + list.length);
  const r = await page.evaluate(function (a) {
    var all = W.all(), lack = [], noHi = [];
    a.forEach(function (id) { if (!all[id]) lack.push(id); else if (!all[id].hi) noHi.push(id); });
    return { lack: lack, noHi: noHi };
  }, list);
  assert.deepStrictEqual(r.lack, [], 'asked for and not registered');
  assert.deepStrictEqual(r.noHi, [], 'registered without Hindi');
});

const STATIC = 'claims.js restates no rule and carries no colour, emoji, date sum or document href (spec 9); money.js only gained the line';
check(STATIC, async () => {
  const code = src().split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/)/.test(l) && !/^\s+\w+: \{ en: '/.test(l)).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/[ ;]\/\/[^\n]*/g, '').replace(/icon\('[\w-]+', \d+\)/g, 'icon()');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(code.replace(/&#\d+;/g, '')), 'a hex colour');
  assert.ok(!/rgba?\(|hsla?\(|oklch|color-mix/.test(code), 'a colour function');
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(code), 'an emoji');
  assert.ok(!/86400000|3600000|getTime\(|setDate\(|setHours\(/.test(code), 'a date sum');
  const nums = code.match(/[^\w.]\b(14|45|48|60)\b/g) || [];
  assert.deepStrictEqual(nums, [], 'a rule\'s number restated');
  const hrefs = code.match(/href="[^"']*/g) || [];
  assert.ok(hrefs.every((h) => /href="tel:/.test(h)), 'only a tel: href: ' + hrefs.join(', '));
  const money = read(path.join(ROOT, MO));
  assert.strictEqual((money.match(/'claims'/g) || []).length, 1, 'money.js names the claims store once');
});

const MUTANTS = [
  { name: 'listeners stack on a second onOpen', file: CL, from: 'if (!m[key]) {', to: 'if (true) {', red: TWICE },
  { name: 'a file that is no picture is dropped without a word', file: CL, from: "if (!data || c.picBad) { c.picBad = !data; paint(['att']); }", to: '', red: BADPIC },
  { name: 'the photo box counts as typing', file: CL, from: 'id="cl-photo" type="file" data-k-saved', to: 'id="cl-photo" type="file"', red: SAVED },
  { name: 'the insurer select counts as typing', file: CL, from: 'id="cl-ins" data-k-saved', to: 'id="cl-ins"', red: SAVED },
  { name: 'a write does not test the capability again', file: CL, from: "if (!ok) Kt().toast(W.t('shNoOpen'));\n    return ok;", to: 'return true;', red: CAPS },
  { name: 'a control id is not in the body', file: CL, from: "act: 'clSend', control: 'cl-send'", to: "act: 'clSend', control: 'cl-sendx'", red: CTL },
  { name: 'a Hindi word differs from the spec', file: CL, from: "adPl_claim: { en: 'One claim', hi: 'एक क्लेम' }", to: "adPl_claim: { en: 'One claim', hi: 'क्लेम' }", red: WORDS },
  { name: 'a word is asked for and not registered', file: CL, from: "W.t('pcStopTitle')", to: "W.t('pcStopTitleX')", red: ASKED },
  { name: 'a rule\'s number is restated', file: CL, from: 'var CLOSED_ROWS = 20,', to: 'var QUIET = 14, CLOSED_ROWS = 20,', red: STATIC }
];
main(MUTANTS).catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
