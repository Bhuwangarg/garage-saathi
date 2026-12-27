/* Tests for old claims (brought in from the insurance tracker) in Saathi Next's Insurance claims list and in the claim:
 * next/sheets/claims.js (OC5 of docs/v2/plan/old-claims-in-app-frontend-slices.md).
 * Run: node test_next_oldclaims_list.js   (a real Chrome over next_cdp.js on a page it builds itself, as test_next_claims.js. CL_NO_MUTANTS=1
 *      skips the mutant pass.)
 * Spec: docs/v2/plan/old-claims-in-app-ui.md 2.3 (the list, group 4), 2.4 (the claim: 2.4.1 the body, 2.4.2 the Drive links, 2.4.4 states),
 * 3, 5.2, 6, 8.1.
 *
 * WHAT IT HOLDS (the names are the ones in the output):
 *   GROUP     group 4 is drawn only at n > 0, holds old claims not picked up, and a picked-up one is in Open
 *   ORDER     a look-again day first (past, today, ahead, ties by id), then the newest last mail, none last, ties by id
 *   BADGE     amber on a look-again day that has come, "today" in words, grey while it is ahead, none without one
 *   ROW       two span.oc-l, the first the claim number; the bus's registration, else the vehicle text, else "not stated"
 *   SUM       the claimed sum of open old claims only, absent at 0, and the totals count them
 *   CAP       150 open + 30 closed + 100 old draws 150 + 20 + 30 and "more"; pressing it draws the other 70, focus on the first new one
 *   TOLD      an old claim is told before Saathi and names nobody there; Send, Told another way and Not claiming are never drawn
 *   BEFORE    the tracker's facts in order, the missing ones left out, nothing editable; the documents owed
 *   DRIVE     a Drive id is a link made by ClaimRules.driveLink and nothing else; a stored URL is not a link and is nowhere in the markup
 *   REPAIR    no "repair cost so far" on an old claim, still on an ordinary one
 *   HERO      no day under the stage "claim number"
 *   NOTE      the tracker's next action names no writer, its complaint a second line
 *   DAMAGED   a record with no `before`: the state, the told line and the steps; no tracker facts, no throw
 *
 * TRIPWIRES: MUTANTS at the foot breaks one line of claims.js (in memory) and names the check that must go red. Every fixture is made up:
 * no real claim, Drive id, phone, name or registration (UI 6). */
'use strict';
const { assert, path, ROOT, read, CL, check, main } = require('./next_claims_harness.js');

/* ---- helpers, installed in the page by each check (a mutant pass runs one check on a fresh page) ---- */
const TH = function () {
  var T = {};
  T.group = function (el, head) {
    var secs = H.qa('.k-groupw', el), i;
    for (i = 0; i < secs.length; i++) { var t = H.q('.k-section-t', secs[i]); if (t && t.textContent === head) return secs[i]; }
    return null;
  };
  T.ids = function (root) { return H.qa('[data-control="cl-row"]', root).map(function (n) { return n.getAttribute('data-args'); }); };
  T.model = function () { return NextClaims.listModel(function (s) { return S.cache[s] || []; }, H.NOW); };
  T.head = function (n) { return W.t('ocGroupH', { n: n }); };
  T.openClaims = async function () { H.reset('owner'); };
  T.sheet = function () { return H.topEl(); };
  T.rowOf = function (id, root) { return H.q('[data-control="cl-row"][data-args="' + id + '"]', root || H.topEl()); };
  T.dts = function (root) { return H.qa('dt', root).map(function (n) { return n.textContent; }); };
  T.dds = function (root) { return H.qa('dd', root).map(function (n) { return n.textContent; }); };
  return T;
};
const ready = (page) => page.evaluate('window.T = (' + TH.toString() + ')()');

/* ================================================================================================ the list */

const GROUP = 'group 4 is drawn only at n > 0, holds old claims not picked up; a picked-up one is in Open, in its order';
check(GROUP, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) {
      H.addOld(f, 'g1'); H.addOld(f, 'g2');
      var up = H.addOld(f, 'up');
      /* a note written in the app after the import picks it up */
      f.claimnotes.push({ id: 'cn-up', claimId: up.claim.id, incidentId: up.claim.incidentId, text: 'Test: called them', by: 'u-sup', at: H.NOW - 3600000 });
    });
    await H.open('claims', {}, 300);
    var el = H.topEl(), g4 = T.group(el, T.head(2)), open = T.group(el, W.t('csOpen', { n: 4 }));
    out.g4 = g4 ? T.ids(g4) : null; out.open = open ? T.ids(open) : null;
    out.foot = g4 ? H.text('.k-foot', g4) : null;
    out.headsOne = !!T.group(el, T.head(1));
    out.model = { old: T.model().old.map(function (x) { return x.incidentId; }), open: T.model().open.map(function (x) { return x.incidentId; }) };
    await H.closeAll();
    /* none picked up and none ordinary: no Open group, group 4 with its head */
    H.reset('owner', function (f) { f.claims = []; f.claimnotes = []; H.addOld(f, 'only'); });
    await H.open('claims', {}, 300);
    el = H.topEl();
    out.onlyOne = !!T.group(el, T.head(1));
    out.onlyHasOpen = H.qa('.k-section-t', el).some(function (t) { return /^Open/.test(t.textContent); });
    out.onlySub = H.text('.k-sheet-sub', el);
    out.oneWord = InsureWords.say('csCountOpen', { n: 1 }, 1);
    await H.closeAll();
    /* all picked up (or none old at all): the group is not drawn and nothing replaces it */
    H.reset('owner');
    await H.open('claims', {}, 300);
    out.noneDrawn = H.qa('.k-section-t', H.topEl()).some(function (t) { return t.textContent.indexOf('Saathi') >= 0; });
    await H.closeAll();
    H.reset('owner', function (f) {
      var up = H.addOld(f, 'up');
      f.claimnotes.push({ id: 'cn-up', claimId: up.claim.id, incidentId: up.claim.incidentId, text: 'Test: called them', by: 'u-sup', at: H.NOW - 3600000 });
    });
    await H.open('claims', {}, 300);
    out.allUpDrawn = H.qa('.k-section-t', H.topEl()).some(function (t) { return t.textContent.indexOf('Saathi') >= 0; });
    out.allUpInOpen = T.ids(H.topEl()).indexOf('old-up') >= 0;
    await H.closeAll();
    return out;
  });
  assert.deepStrictEqual(r.g4, ['old-g1', 'old-g2'], 'group 4 holds the two not picked up, not the picked-up one: ' + JSON.stringify(r.g4));
  assert.ok(r.open && r.open.indexOf('old-up') >= 0 && r.open.indexOf('old-g1') < 0, 'the picked-up one is in Open: ' + JSON.stringify(r.open));
  assert.deepStrictEqual(r.model.old, ['old-g1', 'old-g2'], 'the model keeps them in `old` only');
  assert.ok(r.model.open.indexOf('old-up') >= 0 && r.model.open.indexOf('old-g1') < 0, 'and the picked-up one in `open`');
  assert.strictEqual(r.foot, 'Write a step or a note on one and it moves up to Open.', 'the group foot');
  assert.ok(!r.headsOne, 'the head counts two, not one');
  assert.ok(r.onlyOne && !r.onlyHasOpen, 'only old claims, none picked up: group 4, one claim, no Open group');
  assert.strictEqual(r.onlySub, r.oneWord, 'the sheet\'s sub counts the claim that is open');
  assert.ok(!r.noneDrawn && !r.allUpDrawn, 'no old claim waiting: the group is not drawn');
  assert.ok(r.allUpInOpen, 'all picked up: in Open');
});

const ORDER = 'group 4 order: look-again day soonest (days past first), then newest last mail, no mail last; ties by incident id';
check(ORDER, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      H.addOld(f, 'f-b', { lastMailOn: null }); H.addOld(f, 'e-b', { lastMailOn: H.dayStr(-10) }); H.addOld(f, 'd-new', { lastMailOn: H.dayStr(-1) });
      H.addOld(f, 'c-b', { look: H.dayStr(5), lastMailOn: H.dayStr(-1) }); H.addOld(f, 'b-today', { look: H.dayStr(0) });
      H.addOld(f, 'a-past', { look: H.dayStr(-3) }); H.addOld(f, 'f-a', { lastMailOn: null }); H.addOld(f, 'e-a', { lastMailOn: H.dayStr(-10) });
      H.addOld(f, 'c-a', { look: H.dayStr(5), lastMailOn: H.dayStr(-20) });
    });
    await H.open('claims', {}, 300);
    var g = T.group(H.topEl(), T.head(9)), out = { drawn: g ? T.ids(g) : null, model: T.model().old.map(function (x) { return x.incidentId; }) };
    await H.closeAll();
    return out;
  });
  const want = ['old-a-past', 'old-b-today', 'old-c-a', 'old-c-b', 'old-d-new', 'old-e-a', 'old-e-b', 'old-f-a', 'old-f-b'];
  assert.deepStrictEqual(r.drawn, want, 'as drawn: ' + JSON.stringify(r.drawn));
  assert.deepStrictEqual(r.model, want, 'as modelled');
});

const BADGE = 'group 4 badge: amber from the look-again day, "today" in words, grey while it is ahead, none without a day';
check(BADGE, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      H.addOld(f, 'past', { look: H.dayStr(-3) }); H.addOld(f, 'today', { look: H.dayStr(0) }); H.addOld(f, 'ahead', { look: H.dayStr(4) }); H.addOld(f, 'none');
    });
    await H.open('claims', {}, 300);
    var out = { rows: {}, w: { past: InsureWords.day(H.dayStr(-3)), ahead: InsureWords.day(H.dayStr(4)) } };
    ['past', 'today', 'ahead', 'none'].forEach(function (k) {
      var b = H.q('.k-badge', T.rowOf('old-' + k)); out.rows[k] = b ? { cls: b.className, text: b.textContent } : null;
    });
    out.todayWord = W.t('ocLookToday'); out.aheadWord = W.t('ocLookBadge', { date: out.w.ahead }); out.pastWord = W.t('ocLookBadge', { date: out.w.past });
    await H.closeAll();
    return out;
  });
  assert.ok(/k-b-amber/.test(r.rows.past.cls) && r.rows.past.text === r.pastWord, 'a day gone by: amber, with the day: ' + JSON.stringify(r.rows.past));
  assert.ok(/k-b-amber/.test(r.rows.today.cls) && r.rows.today.text === r.todayWord && r.todayWord === 'Look again today', 'today: amber, "Look again today": ' + JSON.stringify(r.rows.today));
  assert.ok(/k-b-grey/.test(r.rows.ahead.cls) && r.rows.ahead.text === r.aheadWord, 'ahead: grey, with the day: ' + JSON.stringify(r.rows.ahead));
  assert.strictEqual(r.rows.none, null, 'no look-again day: no badge');
});

const ROW = 'group 4 row: two span.oc-l, the claim number first; the registration, else the vehicle text, else "not stated"';
check(ROW, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      H.addOld(f, 'num', { claimNo: 'TESTNO-7', insurer: 'Test Insurer Old', lastMailOn: H.dayStr(-2), stage: 'docs', vehicle: 'TEST VEH 11' });
      H.addOld(f, 'nonum', { lastMailOn: null, stage: 'weirdstage', vehicle: '' });
      H.addOld(f, 'bus', { busId: 'b1', vehicle: 'TEST VEH 22', insurer: '' });
    });
    await H.open('claims', {}, 300);
    var out = { rows: {} };
    ['num', 'nonum', 'bus'].forEach(function (k) {
      var row = T.rowOf('old-' + k);
      out.rows[k] = { lines: H.qa('.k-row-sub .oc-l', row).map(function (n) { return n.textContent; }), title: H.text('.k-row-title', row),
                      subLines: H.qa('.k-row-sub > span', row).length, chev: !!H.q('.k-chev', row) };
    });
    out.reg = H.find('buses', 'b1').regNo;
    out.mail = W.t('ocRowMail', { date: InsureWords.day(H.dayStr(-2)), stage: InsureWords.trackerStage('docs') });
    out.noMail = W.t('ocRowMailNone', { stage: 'Weirdstage' });
    out.notStated = W.t('ocNoVehicle'); out.noNum = W.t('ocRowNoNone');
    out.date = InsureWords.date(H.find('claims', 'cl-old-num').accidentAt);
    await H.closeAll();
    return out;
  });
  const n = r.rows.num, z = r.rows.nonum, b = r.rows.bus;
  assert.deepStrictEqual(n.lines, ['No. TESTNO-7 \u00b7 Test Insurer Old', r.mail], 'line 1 the number then the insurer, line 2 the last mail then where it stood: ' + JSON.stringify(n.lines));
  assert.strictEqual(n.subLines, 2, 'two lines, no more');
  assert.strictEqual(n.title, 'TEST VEH 11 \u00b7 accident ' + r.date, 'no bus: the vehicle text and the accident day');
  assert.deepStrictEqual(z.lines, [r.noNum + ' \u00b7 Test Insurer Old', r.noMail], 'no number, no mail: the words for it; a stage the tracker wrote that we have no word for is shown as written: ' + JSON.stringify(z.lines));
  assert.strictEqual(z.title.split(' \u00b7 ')[0], r.notStated, 'a blank vehicle: "not stated": ' + z.title);
  assert.ok(b.title.indexOf(r.reg) === 0 && b.title.indexOf('TEST VEH 22') < 0, 'a bus: its registration, not the tracker\'s text: ' + b.title);
  assert.ok(n.chev && z.chev && b.chev, 'a chevron');
  [n, z, b].forEach((x) => { assert.strictEqual(x.lines.length, 2, 'exactly two span.oc-l'); assert.ok(/^(No\. |No claim number)/.test(x.lines[0]), 'the first starts with the claim number words: ' + x.lines[0]); });
});

const SUM = 'the claimed sum on old claims is open ones only (picked up or not), absent at 0; the totals count them';
check(SUM, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      H.addOld(f, 's1', { claimed: 10000 });
      var up = H.addOld(f, 's2', { claimed: 5000 });
      f.claimnotes.push({ id: 'cn-s2', claimId: up.claim.id, incidentId: up.claim.incidentId, text: 'Test: called them', by: 'u-sup', at: H.NOW - 3600000 });
      var cl = H.addOld(f, 's3', { claimed: 7000 }).claim;
      cl.closed = { how: 'settled', date: H.dayStr(-1), by: 'u-own', at: H.NOW - 3600000 };
      f.claims.push({ id: 'cl-ord', incidentId: 'ord', toldOtherWayAt: H.NOW - 86400000, toldHow: 'phone', updatedAt: H.NOW - 86400000, estimate: { amount: 100, date: H.dayStr(-1) } });
    });
    await H.open('claims', {}, 300);
    var el = H.topEl();
    out.foots = H.qa('.k-foot', el).map(function (n) { return n.textContent; });
    out.claimed = H.text('.in-count-n', H.qa('.in-count', el)[0]);
    out.word = W.t('ocClaimedBefore', { n: '15,000' });
    await H.closeAll();
    H.reset('owner', function (f) { f.claims = []; f.claimnotes = []; H.addOld(f, 'z1', { claimed: 0 }); H.addOld(f, 'z2'); });
    await H.open('claims', {}, 300);
    out.zeroFoots = H.qa('.k-foot', H.topEl()).map(function (n) { return n.textContent; });
    out.model = T.model().claimedBefore;
    await H.closeAll();
    return out;
  });
  assert.ok(r.foots.indexOf(r.word) >= 0 && r.word.indexOf('15,000') > 0, 'open old claims only: 10,000 + 5,000, not the closed 7,000: ' + JSON.stringify(r.foots));
  assert.strictEqual(r.claimed, '\u20b915,100', 'the totals count old claims as any open claim');
  assert.ok(!r.zeroFoots.some((t) => t.indexOf('before Saathi') >= 0) && r.model === 0, 'a sum of 0: no line: ' + JSON.stringify(r.zeroFoots));
});

const CAP = '150 open + 30 closed + 100 old draws 150 + 20 + 30 and "more"; pressing it draws the other 70, focus on the first new row';
check(CAP, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {}, i;
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      for (i = 0; i < 150; i++) f.claims.push({ id: 'cl-x' + i, incidentId: 'x' + i, toldOtherWayAt: H.NOW - 86400000 * (i + 1), toldHow: 'phone', updatedAt: H.NOW - 86400000 * (i + 1) });
      for (i = 0; i < 30; i++) f.claims.push({ id: 'cl-y' + i, incidentId: 'y' + i, toldOtherWayAt: H.NOW - 86400000 * 50, toldHow: 'phone', updatedAt: H.NOW - 86400000 * 40,
                                                closed: { how: 'settled', date: H.dayStr(-40), by: 'u-own', at: H.NOW - 86400000 * (40 + i) } });
      for (i = 0; i < 100; i++) H.addOld(f, 'o' + (100 + i), { lastMailOn: H.dayStr(-(i + 1)) });
    });
    await H.open('claims', {}, 500);
    var el = H.topEl(), g = T.group(el, T.head(100));
    out.rows = T.ids(el).length; out.g4 = T.ids(g).length; out.open = T.ids(T.group(el, W.t('csOpen', { n: 150 }))).length; out.closed = T.ids(T.group(el, W.t('csClosed', { n: 30 }))).length;
    out.more = H.qa('[data-act="ocMore"]', el).map(function (n) { return n.textContent; });
    out.moreWord = W.t('shMore', [70]);
    out.firstNew = T.model().old[30].incidentId;
    H.q('[data-act="ocMore"]', el).click();
    await H.sleep(300);
    el = H.topEl(); g = T.group(el, T.head(100));
    out.after = { rows: T.ids(el).length, g4: T.ids(g).length, more: H.qa('[data-act="ocMore"]', el).length, focus: document.activeElement && document.activeElement.getAttribute('data-args') };
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.open, 150, 'Open is drawn whole');
  assert.strictEqual(r.closed, 20, 'Closed is 20 as today');
  assert.strictEqual(r.g4, 30, 'group 4 gets what is left');
  assert.strictEqual(r.rows, 200, 'never more than 200 rows: ' + r.rows);
  assert.deepStrictEqual(r.more, [r.moreWord], 'a "more" row for the 70 not drawn');
  assert.deepStrictEqual(r.after, { rows: 270, g4: 100, more: 0, focus: r.firstNew }, 'the other 70 in place, the cursor on the first new row (the 31st): ' + JSON.stringify(r.after));
});


/* ================================================================================================ the claim */

const TOLD = 'an old claim: "told before Saathi", no person named in the told line, and never Send, Told another way or Not claiming';
check(TOLD, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) { f.claims = []; H.addOld(f, 'tl', { vehicle: 'TEST VEH 33', stage: 'survey' }); });
    await H.claim('old-tl');
    var el = H.topEl(), hero = H.q('.k-hero', el), card = hero ? hero.nextElementSibling : null, out = {}, cl = H.find('claims', 'cl-old-tl');
    out.label = H.text('.k-hero-label', el); out.value = H.text('.k-hero-value', el);
    out.card = card ? card.textContent : null; out.cardClass = card ? card.className : null;
    out.sub = H.text('.k-sheet-sub', el);
    out.controls = H.qa('[data-control="cl-send"], [data-control="cl-told"], [data-act="clSend"], [data-act="clTold"], [data-act="clNot"], [data-act="clMarkNot"]', el).length;
    out.draft = H.qa('[data-cl-r]', el).length;
    out.text = el.textContent;
    out.importer = H.find('users', 'u-imp').name;
    out.steps = H.qa('[data-cl-step]', el).length;
    out.close = H.qa('[data-act="clStep"][data-args="reject"], [data-act="clStep"][data-args="withdraw"]', el).length;
    out.w = { before: W.t('ocStateBefore'), told: W.t('ocToldBefore', { date: InsureWords.date(cl.toldOtherWayAt) }), toldBy: W.t('pcToldBy', { name: 'X', date: '', time: '', how: '' }).split(' X')[0],
              stage: InsureWords.stage(ClaimRules.stageInfo(cl, H.NOW)).text, sub: W.t('csRowT', { reg: 'TEST VEH 33', date: InsureWords.date(cl.accidentAt) }) };
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.label, r.w.before, 'the hero says told before Saathi');
  assert.strictEqual(r.value, r.w.stage, 'and the stage in the stage words');
  assert.strictEqual(r.card, r.w.told, 'the told line: ocToldBefore with the told day, and nothing else: ' + r.card);
  assert.ok(/n4-card/.test(r.cardClass) && /in-facts/.test(r.cardClass), 'drawn as the told card');
  assert.ok(r.card.indexOf(r.importer) < 0 && r.card.indexOf(r.w.toldBy + ' ') < 0 && r.card.indexOf(r.w.toldBy) < 0, 'names no person');
  assert.strictEqual(r.sub, r.w.sub, 'the sheet\'s sub: the vehicle text where the registration goes, then the accident day');
  assert.strictEqual(r.controls, 0, 'no Send, Told another way or Not claiming');
  assert.strictEqual(r.draft, 0, 'no draft regions (A) at all');
  assert.ok(r.steps === 5 && r.close === 2, 'the steps and the close rows are as on any told claim');
});

const BEFORE = 'an old claim\'s "From before Saathi": facts in the spec\'s order, missing ones left out, nothing editable; documents owed; kept once closed';
check(BEFORE, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) {
      f.claims = [];
      H.addOld(f, 'bf', { mode: ['od', 'tp'], docs: ['Test paper A', 'Test paper B'], stage: 'survey' });
      H.addOld(f, 'bf2', { policyNo: '', driver: '', workshop: '', office: '', mode: [], docs: [], stage: 'approved', lastMailOn: null });
      var c = H.addOld(f, 'bf3', { stage: 'payment' }).claim; c.closed = { how: 'settled', date: H.dayStr(-1), by: 'u-own', at: H.NOW - 3600000 };
    });
    function card(el) { var dl = H.q('dl.gp-kv', el); return dl ? dl.parentNode : null; }
    await H.claim('old-bf');
    var el = H.topEl(), c = card(el), bf = H.find('claims', 'cl-old-bf');
    out.full = { dts: T.dts(c), dds: T.dds(c), inputs: H.qa('input, textarea, select, button', c).length, cls: c.className, h: H.text('.k-section-t', el),
                 by: H.text('p.sh-fact', c), docsHead: (H.qa('.k-section-t', el).map(function (t) { return t.textContent; })), docRows: H.qa('.sh-wrap', el).map(function (n) { return n.textContent; }),
                 foot: H.qa('.k-foot', el).map(function (n) { return n.textContent; }) };
    out.w = { by: W.t('ocBroughtBy', { name: 'Test Importer', date: InsureWords.date(bf.before.at) }), last: InsureWords.day(H.dayStr(-30)), head: W.t('ocBeforeH'), docsH: W.t('ocDocsH', { n: 2 }),
              none: W.t('ocDocsNone'), links: W.t('ocLinksFoot'), cover: InsureWords.cover(['od', 'tp']), stood: InsureWords.trackerStage('survey') };
    await H.closeAll();
    await H.claim('old-bf2');
    el = H.topEl(); c = card(el);
    out.sparse = { dts: T.dts(c), dds: T.dds(c), noneP: H.qa('p.sh-fact', el).map(function (n) { return n.textContent; }), heads: H.qa('.k-section-t', el).map(function (t) { return t.textContent; }) };
    await H.closeAll();
    await H.claim('old-bf3');
    out.closedHas = H.qa('.k-section-t', H.topEl()).map(function (t) { return t.textContent; }).indexOf(W.t('ocBeforeH')) >= 0 && !!H.q('a.oc-link', H.topEl());
    await H.closeAll();
    return out;
  });
  const f = r.full, w = r.w;
  assert.deepStrictEqual(f.dts, ['Insurer', 'Policy number', 'Driver', 'Cover', 'Workshop', 'Where it stood', 'Last mail'], 'the rows, in the spec\'s order: ' + JSON.stringify(f.dts));
  assert.deepStrictEqual(f.dds, ['Test Insurer Old, Test Office Town', 'OLDPOL-bf', 'Test Old Driver', w.cover, 'Test Workshop', w.stood, w.last], 'their values: ' + JSON.stringify(f.dds));
  assert.strictEqual(w.cover, 'Own damage, Third party', 'the cover words, joined');
  assert.strictEqual(f.h, w.head, 'headed "From before Saathi"');
  assert.strictEqual(f.by, w.by, 'brought in by, under the facts');
  assert.strictEqual(f.inputs, 0, 'nothing in it can be typed in or pressed');
  assert.ok(f.docsHead.indexOf(w.docsH) >= 0 && f.docRows.indexOf('Test paper A') >= 0 && f.docRows.indexOf('Test paper B') >= 0, 'the documents owed, one a row: ' + JSON.stringify(f.docRows));
  assert.ok(f.foot.indexOf(w.links) >= 0, 'the Drive rows\' foot tells how to ask for access');
  assert.deepStrictEqual(r.sparse.dts, ['Insurer', 'Where it stood'], 'what the tracker did not have is left out, not drawn empty: ' + JSON.stringify(r.sparse.dts));
  assert.deepStrictEqual(r.sparse.dds, ['Test Insurer Old', 'Approved'], 'the insurer alone, with no stray comma: ' + JSON.stringify(r.sparse.dds));
  assert.ok(r.sparse.noneP.indexOf(w.none) >= 0 && !r.sparse.heads.some((t) => /Documents still owed/.test(t)), 'no documents: the line that says so, no group');
  assert.ok(r.closedHas, 'a closed old claim keeps the tracker\'s facts and links');
});

const DRIVE = 'Drive rows: a checked id is a link made by ClaimRules.driveLink and nothing else; a stored URL is no link and is nowhere in the markup';
check(DRIVE, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {}, FILE = 'TestFileId_dv_abcdef', FOLDER = 'TestFolderId_dv_abcdef', URL = 'https://drive.google.com/file/d/AbCdEfGhIjKlMnOp/view', JS = 'javascript:alert(1)//zzzzzzzzzz';
    H.reset('owner', function (f) {
      f.claims = [];
      H.addOld(f, 'dv', { fileId: FILE, folderId: FOLDER });
      H.addOld(f, 'dx', { fileId: URL, folderId: JS });
      H.addOld(f, 'dn', { fileId: null, folderId: 'short' });
    });
    function rows(el) {
      return H.qa('.k-row', el).filter(function (n) { var t = H.text('.k-row-title', n); return t === W.t('ocFile') || t === W.t('ocFolder'); }).map(function (n) {
        return { tag: n.tagName, cls: n.className, href: n.getAttribute('href'), target: n.getAttribute('target'), rel: n.getAttribute('rel'), title: H.text('.k-row-title', n), sub: H.text('.k-row-sub', n),
                 chev: !!H.q('.k-chev', n), svg: !!H.q('svg', n), tabindex: n.getAttribute('tabindex'), act: n.getAttribute('data-act') };
      });
    }
    await H.claim('old-dv'); out.dv = rows(H.topEl()); out.dvAnchors = H.qa('a[href]', H.topEl()).length; await H.closeAll();
    await H.claim('old-dx'); out.dx = rows(H.topEl()); out.dxHtml = H.topEl().innerHTML; await H.closeAll();
    await H.claim('old-dn'); out.dn = rows(H.topEl()); await H.closeAll();
    out.want = { file: ClaimRules.driveLink(FILE, 'file'), folder: ClaimRules.driveLink(FOLDER, 'folder'), ocFile: W.t('ocFile'), ocFolder: W.t('ocFolder'), opens: W.t('ocOpensDrive'), none: W.t('ocNoLink') };
    return out;
  });
  const w = r.want;
  assert.strictEqual(w.file, 'https://drive.google.com/file/d/TestFileId_dv_abcdef/view', 'the rule\'s own link');
  assert.deepStrictEqual(r.dv.map((x) => [x.tag, x.href, x.target, x.rel, x.title, x.sub, x.chev]),
    [['A', w.file, '_blank', 'noopener noreferrer', w.ocFile, w.opens, true], ['A', w.folder, '_blank', 'noopener noreferrer', w.ocFolder, w.opens, true]], 'two links, exactly the rule\'s URLs: ' + JSON.stringify(r.dv));
  assert.ok(r.dv.every((x) => /\bk-row\b/.test(x.cls) && /\bk-row-tap\b/.test(x.cls) && /\boc-link\b/.test(x.cls) && x.svg), 'the kit\'s row on an <a>, with its icon');
  assert.strictEqual(r.dvAnchors, 2, 'no other link in the claim');
  [r.dx, r.dn].forEach((rows, i) => {
    assert.strictEqual(rows.length, 2, 'both rows are there');
    rows.forEach((x) => {
      assert.ok(x.tag === 'DIV' && x.href === null && x.sub === w.none && !x.chev && x.svg && x.act === null && x.tabindex === null, 'no link: a plain div that says so, no chevron, not focusable: ' + JSON.stringify(x));
    });
    assert.deepStrictEqual(rows.map((x) => x.title), [w.ocFile, w.ocFolder]);
  });
  assert.ok(r.dxHtml.indexOf('AbCdEfGhIjKlMnOp') < 0 && r.dxHtml.indexOf('javascript') < 0 && r.dxHtml.indexOf('drive.google.com') < 0, 'a stored URL is nowhere in the markup');
});

const REPAIR = 'no "repair cost so far" on an old claim, still on an ordinary told claim';
check(REPAIR, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) {
      f.jobcards = [{ id: 'jc1', busId: 'b1', jobDate: H.dayStr(0), createdAt: H.NOW }];
      H.addOld(f, 'rp', { busId: 'b1', accidentAt: H.NOW - 86400000 * 400 });
    });
    await H.claim('old-rp'); out.old = H.topEl().textContent; await H.closeAll();
    await H.claim('i5'); out.ordinary = H.topEl().textContent; await H.closeAll();
    out.w = W.t('pcRepairSoFar', { amount: '', reg: '', date: '', n: '' }).split(':')[0];
    out.none = W.t('pcRepairNone', { reg: '' }).split(' ').slice(0, 3).join(' ');
    return out;
  });
  assert.strictEqual(r.w, 'Our repair cost so far');
  assert.ok(r.ordinary.indexOf(r.w) >= 0, 'an ordinary told claim still says it');
  assert.ok(r.old.indexOf(r.w) < 0 && r.old.indexOf(r.none) < 0, 'an old claim says nothing of repair cost');
});

const HERO = 'the hero says no day at the stage "claim number" (the day would be the import\'s), and the told day at the first stage';
check(HERO, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) { f.claims = []; H.addOld(f, 'hn', { claimNo: 'TESTNO-9' }); H.addOld(f, 'hu'); });
    await H.claim('old-hn'); out.num = { value: H.text('.k-hero-value', H.topEl()), sub: H.q('.k-hero-sub', H.topEl()) ? H.text('.k-hero-sub', H.topEl()) : null }; await H.closeAll();
    await H.claim('old-hu'); out.told = { sub: H.q('.k-hero-sub', H.topEl()) ? H.text('.k-hero-sub', H.topEl()) : null }; await H.closeAll();
    out.number = InsureWords.stage({ code: 'number', closed: false, tone: 'neutral' }).text;
    out.day = InsureWords.date(H.find('claims', 'cl-old-hu').toldOtherWayAt);
    return out;
  });
  assert.strictEqual(r.num.value, r.number, 'it is at "claim number"');
  assert.strictEqual(r.num.sub, null, 'no day under it');
  assert.strictEqual(r.told.sub, r.day, 'at the first stage the told day stands: ' + r.told.sub);
});

const NOTE = 'the tracker\'s next action: "from the old tracker", no writer named, its complaint a second line';
check(NOTE, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) {
      f.claims = [];
      H.addOld(f, 'nt', { text: 'Test: wait for the surveyor', look: H.dayStr(3), grievance: { token: 'TESTGRV-1', filed: H.dayStr(-5), replyDue: H.dayStr(3) } });
      H.addOld(f, 'nq', { text: 'Test: plain next action' });
    });
    var out = {};
    await H.claim('old-nt');
    var row = H.qa('.k-row', H.topEl()).filter(function (n) { return (H.text('.k-row-title', n) || '').indexOf('Test: wait for the surveyor') >= 0; })[0];
    out.row = row ? { title: H.text('.k-row-title', row), wraps: H.qa('.k-row-title .sh-wrap', row).map(function (n) { return n.textContent; }), sub: H.text('.k-row-sub', row) } : null;
    out.w = { sub: W.t('ocNoteFrom', { date: InsureWords.date(H.find('claimnotes', 'cn-old-nt').at) }) + W.t('pcLookOn', { date: InsureWords.day(H.dayStr(3)) }),
              g: W.t('ocGrievance', { token: 'TESTGRV-1', filed: InsureWords.day(H.dayStr(-5)), due: InsureWords.day(H.dayStr(3)) }), importer: H.find('users', 'u-imp').name };
    await H.closeAll();
    await H.claim('old-nq');
    var q = H.qa('.k-row', H.topEl()).filter(function (n) { return (H.text('.k-row-title', n) || '').indexOf('Test: plain next action') >= 0; })[0];
    out.plain = q ? { wraps: H.qa('.k-row-title .sh-wrap', q).length, sub: H.text('.k-row-sub', q) } : null;
    out.plainSub = W.t('ocNoteFrom', { date: InsureWords.date(H.find('claimnotes', 'cn-old-nq').at) });
    await H.closeAll();
    return out;
  });
  assert.ok(r.row, 'the note is drawn');
  assert.strictEqual(r.row.sub, r.w.sub, 'sub: from the old tracker, then the look-again day: ' + r.row.sub);
  assert.ok(r.row.sub.indexOf(r.w.importer) < 0, 'no writer named');
  assert.deepStrictEqual(r.row.wraps, ['Test: wait for the surveyor', r.w.g], 'the complaint is a second line');
  assert.deepStrictEqual(r.plain, { wraps: 1, sub: r.plainSub }, 'no complaint, no second line, no look-again day');
});

const DAMAGED = 'an old claim with no `before` draws the state, the told line and the steps; no tracker facts, no links, no throw';
check(DAMAGED, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {};
    H.reset('owner', function (f) { f.claims = []; H.addOld(f, 'dm', { noBefore: true, noNote: true }); });
    await H.open('claims', {}, 300);
    out.listed = T.ids(H.topEl()).indexOf('old-dm') >= 0;
    out.listTitle = H.text('.k-row-title', T.rowOf('old-dm'));
    await H.closeAll();
    await H.claim('old-dm');
    var el = H.topEl(), hero = H.q('.k-hero', el), card = hero ? hero.nextElementSibling : null;
    out.label = H.text('.k-hero-label', el); out.card = card ? card.textContent : null; out.steps = H.qa('[data-cl-step]', el).length;
    out.heads = H.qa('.k-section-t', el).map(function (t) { return t.textContent; });
    out.links = H.qa('a[href], .oc-link', el).length; out.kv = H.qa('dl.gp-kv', el).length; out.text = el.textContent;
    out.w = { before: W.t('ocStateBefore'), told: W.t('ocToldBefore', { date: InsureWords.date(H.find('claims', 'cl-old-dm').toldOtherWayAt) }), h: W.t('ocBeforeH'), none: W.t('ocDocsNone'), foot: W.t('ocLinksFoot'), file: W.t('ocFile') };
    await H.closeAll();
    return out;
  });
  assert.ok(r.listed, 'the list still draws it (as an ordinary open claim: nothing says it is waiting)');
  assert.strictEqual(r.label, r.w.before, 'part 1');
  assert.strictEqual(r.card, r.w.told, 'part 2');
  assert.strictEqual(r.steps, 5, 'the steps');
  assert.ok(r.heads.indexOf(r.w.h) < 0 && r.kv === 0 && r.links === 0, 'no tracker facts, no links: ' + JSON.stringify(r.heads));
  assert.ok(r.text.indexOf(r.w.none) < 0 && r.text.indexOf(r.w.foot) < 0 && r.text.indexOf(r.w.file) < 0, 'parts 3, 4 and 5 are not drawn');
});

const FIRST = '60 open + 30 closed + 120 old draws 60 + 20 + 40 and "Show 80 more": the old rows are what the list costs on a slow desk, so only 40 are drawn first';
check(FIRST, async (page) => {
  await ready(page);
  const r = await page.evaluate(async function () {
    var out = {}, i;
    H.reset('owner', function (f) {
      f.claims = []; f.claimnotes = [];
      for (i = 0; i < 60; i++) f.claims.push({ id: 'cl-x' + i, incidentId: 'x' + i, toldOtherWayAt: H.NOW - 86400000 * (i + 1), toldHow: 'phone', updatedAt: H.NOW - 86400000 * (i + 1) });
      for (i = 0; i < 30; i++) f.claims.push({ id: 'cl-y' + i, incidentId: 'y' + i, toldOtherWayAt: H.NOW - 86400000 * 50, toldHow: 'phone', updatedAt: H.NOW - 86400000 * 40,
                                                closed: { how: 'settled', date: H.dayStr(-40), by: 'u-own', at: H.NOW - 86400000 * (40 + i) } });
      for (i = 0; i < 120; i++) H.addOld(f, 'p' + (100 + i), { lastMailOn: H.dayStr(-(i + 1)) });
    });
    await H.open('claims', {}, 500);
    var el = H.topEl();
    out.rows = T.ids(el).length; out.g4 = T.ids(T.group(el, T.head(120))).length;
    out.more = H.qa('[data-act="ocMore"]', el).map(function (n) { return n.textContent; }); out.moreWord = W.t('shMore', [80]);
    H.q('[data-act="ocMore"]', el).click();
    await H.sleep(300);
    out.after = T.ids(T.group(H.topEl(), T.head(120))).length;
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.g4, 40, 'group 4 draws 40 first');
  assert.strictEqual(r.rows, 120);
  assert.deepStrictEqual(r.more, [r.moreWord]);
  assert.strictEqual(r.after, 120, 'and all of them once asked');
});

const TOLDNODAY = 'an old claim brought in with no told day: the told line says it was told before Saathi with no day, and the hero has none';
check(TOLDNODAY, async (page) => {
  const r = await page.evaluate(async function () {
    H.reset('owner', function (f) { f.claims = []; var o = H.addOld(f, 'nd', { vehicle: 'TEST VEH 34', stage: 'survey' }); o.claim.before.toldOn = null; o.claim.toldOtherWayAt = H.NOW; });
    await H.claim('old-nd');
    var el = H.topEl(), hero = H.q('.k-hero', el), card = hero ? hero.nextElementSibling : null;
    var out = { card: card ? card.textContent : null, sub: H.text('.k-hero-sub', el) };
    out.w = W.t('ocToldBeforeNoDay');
    await H.closeAll();
    return out;
  });
  assert.strictEqual(r.card, 'Told the insurer before Saathi.');
  assert.strictEqual(r.card, r.w);
  assert.ok(!r.sub || !/20\d\d/.test(r.sub), 'the hero draws no import day as the told day: ' + r.sub);
});

const MUTANTS = [
  { name: 'the Drive link is built from the stored value', file: CL, from: 'url = CR().driveLink(id, kind), o =', to: 'url = id ? String(id) : null, o =', red: DRIVE },
  { name: 'the repair-cost foot is drawn on an old claim', file: CL, from: "foot = old ? '' : repairFoot(c, cl);", to: 'foot = repairFoot(c, cl);', red: REPAIR },
  { name: 'a picked-up old claim stays in group 4', file: CL, from: 'if (old && !C.pickedUp(cl, mine)) {', to: 'if (old) {', red: GROUP },
  { name: 'the newest last mail comes last', file: CL, from: 'return a.lastMailOn > b.lastMailOn ? -1 : 1;', to: 'return a.lastMailOn > b.lastMailOn ? 1 : -1;', red: ORDER },
  { name: 'a look-again day that is today is grey', file: CL, from: "r.look <= today ? 'amber' : 'grey'", to: "r.look < today ? 'amber' : 'grey'", red: BADGE },
  { name: 'all 120 old claims are drawn first', file: CL, from: 'var OLD_FIRST = 40;', to: 'var OLD_FIRST = 400;', red: FIRST },
  { name: 'group 4 ignores the 200-row cap', file: CL, from: 'Math.max(OLD_MIN, LIST_MAX - m.open.length - shown.length)', to: 'm.old.length', red: CAP },
  { name: '"more" leaves the cursor nowhere', file: CL, from: 'v.focusRow = v.firstNew;', to: 'v.focusRow = null;', red: CAP },
  { name: 'the told line names the person who brought it in', file: CL, from: "esc(C.oldToldKnown(cl) ? W.t('ocToldBefore', { date: IW().date(cl.toldOtherWayAt) }) : W.t('ocToldBeforeNoDay'))", to: "esc(C.oldToldKnown(cl) ? W.t('ocToldBefore', { date: IW().date(cl.toldOtherWayAt) }) + ' ' + C.userName(cl.before && cl.before.by, c.users) : W.t('ocToldBeforeNoDay'))", red: TOLD },
  { name: 'an unknown told day is drawn as the import day', file: CL, from: 'esc(C.oldToldKnown(cl) ?', to: 'esc(true ?', red: TOLDNODAY },
  { name: 'the hero dates a told old claim by the import day', file: CL, from: "C.oldToldKnown(cl) ? IW().date(cl.sentAt || cl.toldOtherWayAt) : ''", to: "IW().date(cl.sentAt || cl.toldOtherWayAt)", red: TOLDNODAY },
  { name: 'the hero dates the stage "claim number" by the import day', file: CL, from: "sub = old && info.code === 'number' ? '' : stageDay(cl, info);", to: 'sub = stageDay(cl, info);', red: HERO },
  { name: 'the claimed sum counts every claim, not only old ones', file: CL, from: 'if (old && a.claimed !== null) out.claimedBefore += a.claimed;', to: 'if (a.claimed !== null) out.claimedBefore += a.claimed;', red: SUM },
  { name: 'a fact the tracker did not have is drawn empty', file: CL, from: "function kvIf(word, value) { return text(value) ? kv(word, value) : ''; }", to: 'function kvIf(word, value) { return kv(word, value); }', red: BEFORE },
  { name: 'a record with no `before` is drawn as if it had one', file: CL, from: "if (cl.before && typeof cl.before === 'object') out += beforeParts(c, cl.before);", to: 'out += beforeParts(c, cl.before);', red: DAMAGED },
  { name: 'the tracker\'s note carries a writer\'s name', file: CL, from: "sub: W.t('ocNoteFrom', { date: IW().date(t) }) + look });", to: "sub: who + ', ' + IW().date(t) + look });", red: NOTE },
  { name: 'a row line is not cut to one line', file: CL, from: "'</span><span class=\"oc-l' + (badge ? ' oc-lb' : '')", to: "'</span><span class=\"' + (badge ? ' oc-lb' : '')", red: ROW },
  { name: 'a blank vehicle is drawn blank', file: CL, from: "var r = reg || W.t('ocNoVehicle');", to: 'var r = reg;', red: ROW }
];
main(MUTANTS).catch((e) => { console.log(' FAIL ' + (e && e.stack || e)); process.exit(1); });
