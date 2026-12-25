/* Saathi Next -- insurance sheets: the list as a sheet, the walk, one bus's policy, the policy form, in hand or not on the road, the
 * policy document. Plain script, ES5; global NextInsuranceSheets (the sheets are registered through App). Styles: next/sheets/insurance.css
 * (in-). Words: here for these sheets, next/screens/insurance.js for the list. Test: test_next_insurance.js.
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.1 to 2.9, 4.1 to 4.6, 5, 8.2, 8.7.
 *
 *   insuranceList   the list as a sheet, from Fleet > Buses (owner, supervisor): NextInsurance.body(el, ctx, 'sheet')
 *   insWalk         Fill in policies, one bus after another                     control ins-walk-save
 *   policy          one bus's policy                                            control ins-renew
 *   insForm         Renew, Add, Correct ({ busId, mode })                       control ins-save
 *   insMark         in hand, or not on the road ({ busId, what: 'hand' | 'off' })  control ins-mark-save
 *   policyDoc       the document ({ busId, policyId }): policyId is a policy record's id, 'paper' for the policy in force when its
 *                   document is the paper's old photo, or 'e:<n>' for the n-th of Insure.earlierOf                control ins-doc
 *
 * NO RULE IS RESTATED HERE. Insure answers what a bus's state is (stateOf), what is walked (walkList), what the form starts
 * holding (valuesFor), why it cannot be saved (formReason), what it warns about (formWarnings), what a save writes (save). Every
 * word that says one of those is InsureWords'. What is here is drawing, wiring, and the walk's own bookkeeping.
 *
 * A FORM IS NEVER DRAWN AGAIN BECAUSE A SYNC LANDED (2.3). The walk and the form hear App.onData only to change a status line and a
 * counter; each bus's form is one set of elements, and what changes on an input is the warnings, the hint and the button, in place. */
var NextInsuranceSheets = (function (root) {
  'use strict';

  W.register({
    poFill: { en: 'Fill in policies', hi: 'पॉलिसियाँ भरें' },
    poWalkN: { en: 'Bus {n} of {m}', hi: 'बस {n} / {m}' },
    poSavedLine: { en: 'Saved {reg}.', hi: '{reg} सेव हुई।' },
    poSkippedLine: { en: 'Skipped {reg}.', hi: '{reg} छोड़ी।' },
    poOffLine: { en: '{reg} marked not on the road.', hi: '{reg} सड़क पर नहीं, दर्ज हुआ।' },
    poPassed: { en: 'Passed over {reg}: {name} entered it at {time}.', hi: '{reg} छोड़ी: {name} ने {time} बजे भर दी।' },
    poPassedAnon: { en: 'Passed over {reg}: it was filled in meanwhile.', hi: '{reg} छोड़ी: इसे इस बीच भर दिया गया।' },
    poDocsUp: { en: '{n} documents still uploading. You can go on.', hi: '{n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं।' },
    poDocsUpOne: { en: '1 document still uploading. You can go on.', hi: '{n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं।' },
    poDocFailedLater: { en: '{reg}: the document did not send. Attach it again from its policy.', hi: '{reg}: कागज़ नहीं गया। उसकी पॉलिसी से फिर लगाइए।' },
    poNoMake: { en: 'Make not recorded', hi: 'मेक दर्ज नहीं' },
    poSeated: { en: 'Seated: {names}', hi: 'सीट पर: {names}' },
    poNobody: { en: 'Nobody seated', hi: 'कोई सीट पर नहीं' },
    poLast: { en: 'Last policy: {number}, ran to {date}', hi: 'पिछली पॉलिसी: {number}, {date} तक' },
    poNever: { en: 'No policy ever recorded', hi: 'कभी कोई पॉलिसी दर्ज नहीं' },
    poDrive: { en: 'Open its Drive folder', hi: 'इसका ड्राइव फ़ोल्डर खोलें' },
    poNoDrive: { en: 'No Drive folder linked.', hi: 'कोई ड्राइव फ़ोल्डर नहीं जुड़ा।' },
    poSaveNext: { en: 'Save and next', hi: 'सेव करें और अगली' },
    poSkip: { en: 'Skip', hi: 'छोड़िए' },
    poStop: { en: 'Stop for now', hi: 'अभी रुकिए' },
    poOffBtn: { en: 'Not on the road', hi: 'सड़क पर नहीं' },
    poOffReason: { en: 'Why', hi: 'क्यों' },
    poOffSave: { en: 'Mark not on the road', hi: 'सड़क पर नहीं, दर्ज करें' },
    poOffSaveNext: { en: 'Mark and next', hi: 'दर्ज करें और अगली' },
    poOffCancel: { en: 'Cancel', hi: 'रद्द' },
    poLeaveAsk: { en: 'Leave {reg} without saving?', hi: '{reg} को बिना सेव किए छोड़ें?' },
    poLeaveYes: { en: 'Leave', hi: 'छोड़ दीजिए' },
    poLeaveNo: { en: 'Stay', hi: 'रुकिए' },
    poWalkDone: { en: 'Done for now', hi: 'अभी के लिए हो गया' },
    poWalkTally: { en: '{saved} saved, {skipped} skipped, {off} marked not on the road.', hi: '{saved} सेव हुईं, {skipped} छोड़ी गईं, {off} सड़क पर नहीं।' },
    poWalkAgain: { en: 'Go through the {n} skipped again', hi: 'छोड़ी गई {n} बसें फिर से देखिए' },
    poWalkAgainOne: { en: 'Go through the 1 skipped again', hi: 'छोड़ी गई {n} बसें फिर से देखिए' },
    poWalkNone: { en: 'Every bus on the road has a policy recorded.', hi: 'सड़क पर चल रही हर बस की पॉलिसी दर्ज है।' },
    poInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },
    poInsNotKnown: { en: 'Not known yet', hi: 'अभी पता नहीं' },
    poInsNew: { en: 'A new insurer...', hi: 'नई बीमा कंपनी...' },
    poInsNewName: { en: 'New insurer\'s name', hi: 'नई बीमा कंपनी का नाम' },
    poNumber: { en: 'Policy number', hi: 'पॉलिसी नंबर' },
    poStart: { en: 'Starts', hi: 'शुरू' },
    poExpiry: { en: 'Runs out', hi: 'खत्म होने की तारीख़' },
    poPremium: { en: 'Premium (₹)', hi: 'प्रीमियम (₹)' },
    poIdv: { en: 'IDV (₹)', hi: 'IDV (₹)' },
    poCover: { en: 'Cover', hi: 'कवर' },
    poCoverNK: { en: 'Not known', hi: 'पता नहीं' },
    poCoverComp: { en: 'Comprehensive (own damage and third party)', hi: 'कॉम्प्रिहेंसिव (अपना नुकसान और थर्ड पार्टी)' },
    poCoverTP: { en: 'Third party only', hi: 'सिर्फ़ थर्ड पार्टी' },
    poDoc: { en: 'Policy document', hi: 'पॉलिसी का कागज़' },
    poDocAttach: { en: 'Attach the policy (photo or PDF)', hi: 'पॉलिसी लगाइए (फोटो या PDF)' },
    poDocPhoto: { en: 'Take a photo of it', hi: 'इसकी फोटो लीजिए' },
    poDocName: { en: '{name}, {size} MB', hi: '{name}, {size} MB' },
    poDocRemove: { en: 'Remove', hi: 'हटाइए' },
    poDocBig: { en: 'Too large to send: {size} MB. The limit is 3 MB. Take a photo of the first page instead.', hi: 'भेजने के लिए बहुत बड़ा: {size} MB। सीमा 3 MB है। इसकी जगह पहले पन्ने की फोटो लीजिए।' },
    poCarriedHint: { en: 'Insurer, cover and dates are from {reg}. Check them against this bus\'s policy.', hi: 'बीमा कंपनी, कवर और तारीख़ें {reg} से ली गई हैं। इस बस की पॉलिसी से मिलाइए।' },
    poCarriedClear: { en: 'Clear them', hi: 'इन्हें हटाइए' },
    poRenewHint: { en: 'Dates are worked out from the old policy. Check them against the new one.', hi: 'तारीख़ें पुरानी पॉलिसी से निकाली गई हैं। नई पॉलिसी से मिलाइए।' },
    poRenewTitle: { en: 'Renew: {reg}', hi: 'रिन्यू: {reg}' },
    poAddTitle: { en: 'Add the policy: {reg}', hi: 'पॉलिसी जोड़ें: {reg}' },
    poCorrectTitle: { en: 'Correct the policy: {reg}', hi: 'पॉलिसी ठीक कीजिए: {reg}' },
    poRenewSave: { en: 'Save the new policy', hi: 'नई पॉलिसी सेव करें' },
    poSave: { en: 'Save', hi: 'सेव करें' },
    poRenewed: { en: 'Saved: {reg} insured to {date}', hi: 'सेव हुई: {reg} का बीमा {date} तक' },
    poCorrected: { en: 'Corrected', hi: 'ठीक हो गया' },
    poInsLost: { en: '{reg}: the policy is saved, its insurer is not. Open the policy, press Correct a mistake and choose it again.', hi: '{reg}: पॉलिसी सेव हो गई, बीमा कंपनी नहीं हुई। पॉलिसी खोलिए, गलती ठीक कीजिए दबाइए और उसे फिर से चुनिए।' },
    poRenew: { en: 'Renew', hi: 'रिन्यू करें' },
    poAdd: { en: 'Add the policy', hi: 'पॉलिसी जोड़ें' },
    poInForce: { en: 'Policy in force', hi: 'चालू पॉलिसी' },
    poPeriodH: { en: 'Period', hi: 'अवधि' },
    poEnteredBy: { en: 'Entered by', hi: 'दर्ज किया' },
    poByOn: { en: '{name}, {date}', hi: '{name}, {date}' },
    poOldAppWhy: { en: 'The old app shows this policy running to {paperDate}. The record here says {recordDate}. The old app\'s date is used.', hi: 'पुराना ऐप यह पॉलिसी {paperDate} तक दिखाता है। यहाँ के रिकॉर्ड में {recordDate} है। पुराने ऐप की तारीख़ मानी गई है।' },
    poOldAppFix: { en: 'Correct the dates', hi: 'तारीख़ें ठीक कीजिए' },
    poDocOpen: { en: 'Open the policy', hi: 'पॉलिसी खोलिए' },
    poDocNone: { en: 'No document', hi: 'कोई कागज़ नहीं' },
    poDocNotSent: { en: 'Document not sent', hi: 'कागज़ नहीं गया' },
    poDocAgain: { en: 'Attach it again', hi: 'फिर लगाइए' },
    poDocNeedsNumber: { en: 'To attach it, first fill in the number and the date with Correct a mistake.', hi: 'इसे लगाने के लिए पहले "गलती ठीक कीजिए" से नंबर और तारीख़ भरिए।' },
    poCorrect: { en: 'Correct a mistake', hi: 'गलती ठीक कीजिए' },
    poHandMark: { en: 'Mark in hand', hi: 'काम चालू दर्ज करें' },
    poHandNote: { en: 'Note (optional)', hi: 'नोट (ज़रूरी नहीं)' },
    poHandNotePh: { en: 'e.g. agent asked for quotes', hi: 'जैसे एजेंट से कोटेशन माँगे' },
    poHandClear: { en: 'Clear', hi: 'हटाइए' },
    poInHandLine: { en: 'In hand: {name}, since {date}.', hi: 'काम चालू: {name}, {date} से।' },
    poBackOn: { en: 'Back on the road', hi: 'फिर से सड़क पर' },
    poBackOnDone: { en: '{reg} is back in the counts', hi: '{reg} फिर से गिनती में' },
    poEarlier: { en: 'Earlier policies', hi: 'पिछली पॉलिसियाँ' },
    poRemoved: { en: 'Removed', hi: 'हटाई गई' },
    poDocViewTitle: { en: 'Policy document: {reg}', hi: 'पॉलिसी का कागज़: {reg}' },
    poDocViewWhat: { en: 'Policy {number}', hi: 'पॉलिसी {number}' },
    inInsuredTo: { en: 'Insured to', hi: 'बीमा इस तारीख तक' },
    inDaysAgo: { en: '{n} days ago', hi: '{n} दिन पहले' },
    inDaysAgoOne: { en: '1 day ago', hi: '1 दिन पहले' },
    inMarkedBy: { en: 'Marked by {name}, {date}', hi: '{name} ने दर्ज किया, {date}' },
    inWas: { en: 'Last policy: premium ₹{p}, IDV ₹{i}', hi: 'पिछली पॉलिसी: प्रीमियम ₹{p}, IDV ₹{i}' },
    inWasPrem: { en: 'Last policy: premium ₹{n}', hi: 'पिछली पॉलिसी: प्रीमियम ₹{n}' },
    inWasIdv: { en: 'Last policy: IDV ₹{n}', hi: 'पिछली पॉलिसी: IDV ₹{n}' },
    inDocUnread: { en: 'Could not open that file. Choose it again.', hi: 'वह फ़ाइल नहीं खुली। फिर से चुनिए।' },
    inBackList: { en: 'Back to Insurance', hi: 'बीमा पर वापस' },
    adPl_insuranceList: { en: 'Insurance', hi: 'बीमा' },
    adPl_insWalk: { en: 'Fill in policies', hi: 'पॉलिसियाँ भरिए' },
    adPl_policy: { en: 'One bus\'s policy', hi: 'एक बस की पॉलिसी' },
    adPl_insForm: { en: 'Renew, add or correct a policy', hi: 'पॉलिसी रिन्यू, जोड़ना या सुधारना' },
    adPl_insMark: { en: 'In hand, or not on the road', hi: 'काम चालू, या सड़क पर नहीं' },
    adPl_policyDoc: { en: 'Policy document', hi: 'पॉलिसी का कागज़' }
  });

  var DOC_ACCEPT = 'image/*,application/pdf';
  var FIELD_ID = { number: 'in-num', expiry: 'in-exp', start: 'in-start', newInsurer: 'in-new', premium: 'in-prem', idv: 'in-idv' };
  var EARLIER_ROWS = 10;

  /* ===== small things ======================================================================================== */

  function Kt() { return root.Kit; }
  function R() { return root.Insure; }
  function IW() { return root.InsureWords; }
  function esc(s) { return Kt().esc(s); }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function regOf(bus) { return R().regOf(bus); }
  function coarse() { return typeof root.matchMedia === 'function' && root.matchMedia('(pointer: coarse)').matches; }
  function icon(name, size) { return root.Icon(name, size || 14); }
  function money(n) { return '\u20b9' + (root.fmt && typeof root.fmt.groupIndian === 'function' ? root.fmt.groupIndian(n) : String(n)); }

  function busIn(ctx, id) {
    var list = ctx.rows('buses'), i;
    for (i = 0; i < list.length; i++) if (list[i] && !list[i]._deleted && String(list[i].id) === String(id)) return list[i];
    return null;
  }

  function lockedSpec(name, title) {
    return { name: name, title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function goneHtml() { return Kt().empty({ icon: 'bus', title: W.t('rtBusGone') }); }

  /* the footer's one button, with its hint line always drawn so the reason can change in place */
  function primaryHtml(label, act, control, hint, disabled) {
    return Kt().button({ label: label, act: act, control: control, disabled: !!disabled, hint: hint || '\u00a0' });
  }
  function actEl(el) { return el.querySelector('.k-sheet-act'); }
  function primaryBtn(el) { return el.querySelector('.k-sheet-act .k-btn-primary'); }
  /* disabled with a reason, or enabled; the label too when it is given */
  function setPrimary(el, disabled, hint, label) {
    var b = primaryBtn(el);
    if (!b) return;
    if (disabled) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    if (label !== undefined) { var sp = b.querySelector('span'); if (sp) sp.textContent = label; }
    var p = el.querySelector('.k-sheet-act .k-hint');
    if (p) { p.textContent = hint || '\u00a0'; p.classList.remove('k-hint-err'); }
  }
  function setFoot(el, html) { var a = actEl(el); if (a) a.innerHTML = html; }

  /* the sheet's body replaced in place, its scroll kept (the kit's own update) */
  function setTitle(el, text) { var t = el.querySelector('.k-sheet-title'); if (t) t.textContent = text; }
  function setSub(el, text) { var t = el.querySelector('.k-sheet-sub'); if (t) t.textContent = text; }

  function focusId(el, id) {
    var n = el.querySelector('#' + id);
    if (n && typeof n.focus === 'function') n.focus();
  }

  /* One listener per element and kind, however often onOpen runs on the same handle (2.3: on the desk the sheet is opened
     again on the same handle). The listener calls the newest function given for the key, so it never stacks. */
  function onceOn(el, type, key, fn) {
    var m = el.__inW || (el.__inW = {});
    if (!m[key]) {
      m[key] = { fn: null };
      el.addEventListener(type, function (ev) { if (m[key].fn) m[key].fn(ev); });
    }
    m[key].fn = fn;
  }

  /* spec section 5: every act that writes tests the capability again, at the moment of the write, not as it was at open */
  function mayWrite() {
    var ok = false;
    try { ok = !!(root.App && root.App.context && root.App.context(false).can('insurance')); } catch (e) { ok = false; }
    if (!ok) Kt().toast(W.t('shNoOpen'));
    return ok;
  }

  /* 2.7: could not read the device is this, with a way to try again, and it wins over loading and over gone */
  function unreadNow() {
    var C = root.Cache, l = [], i, j, want = ['buses', 'policies', 'meta'];
    try { l = C && typeof C.unread === 'function' ? C.unread() || [] : []; } catch (e) { l = []; }
    for (i = 0; i < l.length; i++) for (j = 0; j < want.length; j++) if (l[i] === want[j]) return true;
    return false;
  }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here and in a node
     test of one file. `redraw`: the open sheet's own draw, called once when the copy is here. */
  function arriving(ctx, redraw) { return ctx && ctx.arriving ? ctx.arriving(redraw) : ''; }
  function failHtml() { return Kt().error({ title: W.t('poReadFail'), act: 'inRetry' }); }

  /* 2.8: Enter in a one-line box presses the sheet's primary button, as a click would */
  function enterSaves(el) {
    onceOn(el, 'keydown', 'enter', function (ev) {
      if (ev.key !== 'Enter') return;
      var t = ev.target;
      if (!t || t.tagName !== 'INPUT' || !/^(text|number|date|time|search|tel|email|url|password|datetime-local|month|week)$/.test(t.type || 'text')) return;
      if (ev.isComposing || ev.keyCode === 229) return;                 /* Hindi typing: this Enter is the keyboard's */
      ev.preventDefault();                                              /* always: a held key must not save two buses */
      if (ev.repeat) return;
      var panel = t.closest ? t.closest('[data-in-offpanel]') : null;
      var b = (panel && panel.querySelector('.k-btn-primary')) || primaryBtn(el);
      if (b && typeof b.click === 'function') b.click();
    });
  }

  /* a press on a disabled primary: the kit shakes it and says why; the cursor goes to the field the reason is about */
  function focusOnDisabled(el, fieldOf) {
    onceOn(el, 'click', 'disabled', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.k-sheet-act .k-btn-primary') : null;
      if (!b || b.getAttribute('aria-disabled') !== 'true') return;
      var id = fieldOf();
      if (id) focusId(el, id);
    });
  }

  /* an input event sent from here, so the kit's own listener marks the sheet dirty (a chip is a click, not an input) */
  function markDirty(el) {
    try { el.dispatchEvent(new root.Event('input', { bubbles: true })); } catch (e) { /* no Event constructor: nothing to mark */ }
  }

  function toastSaved(ctx, word) { Kt().toast(R().offline() ? W.t('shSavedPhone') : word); }

  /* ===== reading the device, the sheet's way ================================================================== */

  function pendingPolicy(id) {
    var S = root.Sync, ids = null;
    try { ids = S && typeof S.pendingIds === 'function' ? S.pendingIds('policies') : null; } catch (e) { ids = null; }
    return !!(ids && id && ids.indexOf(String(id)) >= 0);
  }

  function refusalRows(ctx) {
    var S = root.Sync, list = [];
    try { list = S && typeof S.refused === 'function' ? S.refused() : []; } catch (e) { list = []; }
    return IW().refusals(list, ctx.rows('buses'), ctx.role, ctx.user && ctx.user.id);
  }

  /* subscribe to a sync landing, dropping what an earlier open of this same handle held */
  function subscribe(v, fn) {
    if (v.off) { v.off(); v.off = null; }
    v.off = App.onData(fn);
  }

  /* ===================================================================================================== */
  /* THE FORM (4.4): one set of elements for the policy form and for each bus of the walk                    */
  /* ===================================================================================================== */

  /* The model: what the form opened holding and the facts it is judged by. `vals` are the start values (strings). */
  function makeForm(o) {
    var C = root.ClaimRules;
    return {
      ctx: o.ctx, busId: String(o.bus.id), bus: o.bus, st: o.st, garage: o.garage, buses: o.buses || [], mode: o.mode, walk: !!o.walk,
      online: o.online !== false, vals: o.vals, carried: o.carried || null, reg: regOf(o.bus),
      insurers: C && typeof C.insurersOf === 'function' ? C.insurersOf(o.garage) : [],
      dateTouched: false, doc: null, token: 0, saving: false, insNew: false, onDoc: null
    };
  }

  function insurerField(f) {
    var Rr = R(), v = f.vals, opts = [{ v: Rr.NOT_KNOWN, l: W.t('poInsNotKnown') }], pick = Rr.NOT_KNOWN, i;
    for (i = 0; i < f.insurers.length; i++) {
      opts.push({ v: f.insurers[i].id, l: trim(f.insurers[i].name) });
      if (v.insurer === f.insurers[i].id) pick = f.insurers[i].id;
    }
    if (Rr.mayAddInsurer()) opts.push({ v: Rr.NEW_INSURER, l: W.t('poInsNew') });
    return '<label class="k-field sh-stack" for="in-ins"><span class="k-field-l">' + esc(W.t('poInsurer')) + '</span>' +
      '<select class="in-sel" id="in-ins"' + (f.online ? '' : ' disabled') + '>' + opts.map(function (x) {
        return '<option value="' + esc(x.v) + '"' + (x.v === pick ? ' selected' : '') + '>' + esc(x.l) + '</option>';
      }).join('') + '</select>' + (f.online ? '' : '<p class="sh-fact">' + esc(W.t('shOffline')) + '</p>') + '</label>';
  }

  function newInsurerField() {
    return Kt().field({ id: 'in-new', label: W.t('poInsNewName'), stack: true, maxlength: 60 });
  }

  function twoFields(a, b) { return '<div class="in-two">' + Kt().field(a) + Kt().field(b) + '</div>'; }

  function coverField(f) {
    var cur = f.vals.cover, o = [['', 'poCoverNK'], ['comp', 'poCoverComp'], ['tp', 'poCoverTP']];
    return '<label class="k-field sh-stack" for="in-cover"><span class="k-field-l">' + esc(W.t('poCover')) + '</span><select class="in-sel" id="in-cover">' +
      o.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === cur ? ' selected' : '') + '>' + esc(W.t(x[1])) + '</option>'; }).join('') + '</select></label>';
  }

  function fileRow(id, title, capture) {
    return '<label class="k-row in-file"><span class="k-tile-ic k-t-grey">' + icon('doc', 17) + '</span><span class="k-row-main"><span class="k-row-title">' + esc(title) + '</span></span>' +
      '<input class="k-vh" id="' + id + '" type="file" accept="' + (capture ? 'image/*' : DOC_ACCEPT) + '"' + (capture ? ' capture="environment"' : '') + '></label>';
  }

  /* the document row, in its five states (4.4 row 7); only this is drawn again when the document changes */
  function docHtml(f) {
    var K = Kt(), d = f.doc;
    if (!d) return fileRow('in-file', W.t('poDocAttach')) + (coarse() ? fileRow('in-photo', W.t('poDocPhoto'), true) : '');
    var sub, tone = '';
    if (d.state === 'big') { sub = IW().say('poDocBig', { size: d.mb || R().mbOf(d.size) }); tone = 'red'; }
    else if (d.state === 'unread') { sub = W.t('inDocUnread'); tone = 'red'; }
    else if (d.state === 'reading') sub = W.t('shSaving');
    else if (d.state === 'sending') sub = W.t('poDocSending');
    else if (d.state === 'local') sub = W.t('shNotSent');
    else sub = '';
    return K.row({
      icon: { name: 'doc', tone: tone || 'grey' }, title: W.t('poDocName', { name: d.name, size: R().mbOf(d.size) }),
      sub: sub ? { html: '<span class="' + (tone ? 'k-tone-red' : '') + '">' + esc(sub) + '</span>' } : undefined,
      right: { html: '<button type="button" class="k-link" data-act="inDocRemove">' + esc(W.t('poDocRemove')) + '</button>' }
    });
  }

  function formHtml(f) {
    var K = Kt(), v = f.vals, rows = [];
    rows.push(insurerField(f));
    rows.push(K.field({ id: 'in-num', label: W.t('poNumber'), stack: true, autocap: 'characters', maxlength: R().MAX.number, value: v.number }));
    rows.push(twoFields({ id: 'in-start', label: W.t('poStart'), stack: true, type: 'date', value: v.start },
                        { id: 'in-exp', label: W.t('poExpiry'), stack: true, type: 'date', value: v.expiry }));
    rows.push(twoFields({ id: 'in-prem', label: W.t('poPremium'), stack: true, inputmode: 'numeric', value: v.premium },
                        { id: 'in-idv', label: W.t('poIdv'), stack: true, inputmode: 'numeric', value: v.idv }));
    rows.push(coverField(f));
    rows.push('<div data-in-doc>' + docHtml(f) + '</div>');
    return '<div class="in-form">' + K.group({ rows: rows }) + '<div data-in-below></div></div>';
  }

  /* what is read off the fields now: Insure's own shape */
  function readVals(el, f) {
    function val(id) { var n = el.querySelector('#' + id); return n ? n.value : ''; }
    return { insurer: val('in-ins'), newInsurer: val('in-new'), number: val('in-num'), start: val('in-start'), expiry: val('in-exp'),
             premium: val('in-prem'), idv: val('in-idv'), cover: val('in-cover'), doc: f.doc };
  }

  function formCtx(f) {
    return { garage: f.garage, mode: f.mode, busId: f.busId, buses: f.buses, now: f.ctx.now(), oldNumber: f.st && f.st.paper ? f.st.paper.number : '' };
  }

  /* 4.4 below the group, in this order, each only when true */
  function belowHtml(f, vals) {
    var K = Kt(), out = '', warns = R().formWarnings(vals, formCtx(f)), st = f.st, rec = st && st.record, I = IW(), i;
    if (f.mode === 'renew') {
      var was = rec && isNum(rec.premium) && isNum(rec.idv) ? 'inWas' : (rec && isNum(rec.premium) ? 'inWasPrem' : (rec && isNum(rec.idv) ? 'inWasIdv' : ''));
      if (was === 'inWas') out += '<p class="k-foot">' + esc(W.t('inWas', { p: money(rec.premium), i: money(rec.idv) })) + '</p>';
      else if (was === 'inWasPrem') out += '<p class="k-foot">' + esc(W.t('inWasPrem', { n: money(rec.premium) })) + '</p>';
      else if (was === 'inWasIdv') out += '<p class="k-foot">' + esc(W.t('inWasIdv', { n: money(rec.idv) })) + '</p>';
      if (!f.dateTouched) out += '<p class="k-foot">' + esc(W.t('poRenewHint')) + '</p>';
    }
    if (f.walk && f.carried) {
      out += '<p class="k-foot">' + esc(W.t('poCarriedHint', { reg: f.carried.fromReg })) + '</p>' +
        '<button type="button" class="k-link" data-act="inCarryClear">' + esc(W.t('poCarriedClear')) + '</button>';
    }
    for (i = 0; i < warns.length; i++) out += '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(I.formWarning(warns[i])) + '</span></p>';
    return out;
  }

  /* the warnings, the hint and the button, in place; nothing the person is typing in is touched. Returns the reason or null. */
  function refreshForm(el, f) {
    var vals = readVals(el, f), reason = R().formReason(vals, { garage: f.garage }), below = el.querySelector('[data-in-below]');
    var html = belowHtml(f, vals);
    if (below && f.lastBelow !== html) { below.innerHTML = html; f.lastBelow = html; }
    f.reason = reason;
    if (!f.saving) setPrimary(el, !!reason, reason ? IW().formWhy(reason) : '');
    return reason;
  }

  function paintDoc(el, f) {
    var host = el.querySelector('[data-in-doc]');
    if (host) host.innerHTML = docHtml(f);
    if (f.onDoc) f.onDoc();
  }

  function shrinkFn() { return root.NextJob && typeof root.NextJob.shrink === 'function' ? root.NextJob.shrink : undefined; }

  /* a file chosen: through Insure.takeDoc, which says each state it passes through; only the document's row is drawn again */
  function takeFile(el, f, input) {
    var file = input.files && input.files[0];
    if (!file) return;
    var token = ++f.token;
    R().takeDoc(file, { shrink: shrinkFn(), onState: function (d) { if (f.token === token) { f.doc = d; paintDoc(el, f); } } })
      .then(null, function () { if (f.token === token) { f.doc = { state: 'unread', name: file.name, size: file.size || 0 }; paintDoc(el, f); } });
    try { input.value = ''; } catch (e) { /* the same file may not be chosen twice; nothing else is lost */ }
  }

  /* One set of delegated listeners on the sheet, answering for whichever form `getF()` holds now. */
  function attachForm(h, getF, extra) {
    var el = h.el, K = Kt();
    function inForm(t) { return !!(t && t.closest && t.closest('.in-form')); }
    onceOn(el, 'input', 'f-input', function (ev) {
      var f = getF();
      if (!f || !inForm(ev.target)) return;
      if (ev.target.id === 'in-start' || ev.target.id === 'in-exp') f.dateTouched = true;
      refreshForm(el, f);
    });
    onceOn(el, 'change', 'f-change', function (ev) {
      var f = getF(), t = ev.target;
      if (!f || !inForm(t)) return;
      if (t.id === 'in-ins') {
        var want = t.value === R().NEW_INSURER, have = !!el.querySelector('#in-new');
        if (want && !have) {
          t.parentNode.insertAdjacentHTML('afterend', newInsurerField());
          f.insNew = true;
          focusId(el, 'in-new');
        } else if (!want && have) {
          var n = el.querySelector('#in-new');
          if (n && n.closest('.k-field')) n.closest('.k-field').parentNode.removeChild(n.closest('.k-field'));
          f.insNew = false;
        }
      } else if (t.id === 'in-file' || t.id === 'in-photo') takeFile(el, f, t);
      refreshForm(el, f);
    });
    /* an amount is digits while it is typed and has its commas after he leaves the box (4.4 row 5) */
    onceOn(el, 'focusin', 'f-in', function (ev) {
      var t = ev.target;
      if (t && (t.id === 'in-prem' || t.id === 'in-idv') && /,/.test(t.value)) t.value = t.value.replace(/,/g, '');
    });
    onceOn(el, 'focusout', 'f-out', function (ev) {
      var t = ev.target;
      if (!t || (t.id !== 'in-prem' && t.id !== 'in-idv')) return;
      var r = R().rupees(t.value);
      if (r !== null && r >= 0 && root.fmt && typeof root.fmt.groupIndian === 'function') t.value = root.fmt.groupIndian(r);
    });
    K.on(el, 'inDocRemove', function () {
      var f = getF();
      if (!f) return;
      f.token++;
      f.doc = null;
      paintDoc(el, f);
      focusId(el, 'in-file');
      refreshForm(el, f);
    });
    K.on(el, 'inCarryClear', function () {
      var f = getF();
      if (!f) return;
      ['in-start', 'in-exp'].forEach(function (id) { var n = el.querySelector('#' + id); if (n) n.value = ''; });
      var sel = el.querySelector('#in-ins'), cv = el.querySelector('#in-cover');
      if (sel) sel.value = R().NOT_KNOWN;
      if (cv) cv.value = '';
      var nw = el.querySelector('#in-new');
      if (nw && nw.closest('.k-field')) nw.closest('.k-field').parentNode.removeChild(nw.closest('.k-field'));
      f.carried = null;
      f.insNew = false;
      refreshForm(el, f);
      if (extra && extra.onCarryClear) extra.onCarryClear();
    });
    enterSaves(el);
    focusOnDisabled(el, function () { var f = getF(); return f && f.reason ? FIELD_ID[f.reason.field] : ''; });
  }

  /* a refused form: the reason in the hint and the cursor in the field it is about */
  function showReason(el, reason) {
    setPrimary(el, true, IW().formWhy(reason));
    if (reason.field && FIELD_ID[reason.field]) focusId(el, FIELD_ID[reason.field]);
  }

  /* ===================================================================================================== */
  /* insForm (4.4)                                                                                           */
  /* ===================================================================================================== */

  function formTitleWord(mode) { return mode === 'renew' ? 'poRenewTitle' : (mode === 'correct' ? 'poCorrectTitle' : 'poAddTitle'); }

  function formSpec(args, ctx) {
    var K = Kt(), busId = String(args && args.busId), want = args && args.mode, mode = want === 'renew' || want === 'correct' ? want : 'add';
    if (!ctx.can('insurance')) return lockedSpec('insForm', W.t('insurance'));
    var bus0 = busIn(ctx, busId), reg0 = bus0 ? regOf(bus0) : '';
    var v = { off: null, closed: false, f: null };
    return {
      name: 'insForm', modal: true, detent: 'large', title: reg0 ? W.t(formTitleWord(mode), { reg: reg0 }) : W.t('insurance'), body: '',
      actions: [primaryHtml(W.t(mode === 'renew' ? 'poRenewSave' : 'poSave'), 'inSave', 'ins-save', '', true)],
      onClose: function () { v.closed = true; if (v.off) { v.off(); v.off = null; } },
      onOpen: function (h) {
        v.closed = false;
        var el = h.el, shown = false, timer = null;
        function begin(d) {
          shown = true;
          clearTimeout(timer);
          if (v.closed) return;
          if (d === 'fail' || unreadNow()) { h.update(failHtml()); setFoot(el, ''); return; }
          if (!d || !d.bus) { h.update(goneHtml()); setFoot(el, ''); return; }
          var st = R().stateOf(d.bus, d.records, ctx.now(), d.garage, d.act), online = !R().offline();
          /* a "renew" that arrives for a bus with no policy is an Add (4.4) */
          var m = mode === 'renew' && !st.paper ? 'add' : mode;
          var f = v.f = makeForm({ ctx: ctx, bus: d.bus, st: st, garage: d.garage, buses: d.buses, mode: m, online: online,
                                   vals: R().valuesFor(m, st, d.garage, online, null) });
          setTitle(el, W.t(formTitleWord(m), { reg: f.reg }));
          h.update(formHtml(f));
          setFoot(el, primaryHtml(W.t(m === 'renew' ? 'poRenewSave' : 'poSave'), 'inSave', 'ins-save', '', false));
          refreshForm(el, f);
          if (!coarse()) focusId(el, m === 'add' && online ? 'in-ins' : 'in-num');
        }
        K.on(el, 'inSave', function () { saveForm(h, ctx, v.f); });
        attachForm(h, function () { return v.f; });
        function load() {
          shown = false; clearTimeout(timer);
          timer = setTimeout(function () { if (!shown) h.update(K.skeleton(4)); }, 150);
          Promise.resolve(R().load(busId)).then(begin, function () { begin('fail'); });
        }
        K.on(el, 'inRetry', function () { Promise.resolve(ctx.load(['buses', 'policies', 'meta'])).then(load, load); });
        load();
      }
    };
  }

  function saveForm(h, ctx, f) {
    var K = Kt(), el = h.el;
    if (!f || f.saving) return;
    if (!mayWrite()) return;
    var vals = readVals(el, f), reason = R().formReason(vals, { garage: f.garage });
    if (reason) { K.shake(primaryBtn(el)); showReason(el, reason); return; }
    f.saving = true;
    setPrimary(el, true, W.t('shSaving'), W.t('shSaving'));
    var mode = f.mode;
    R().save({ mode: mode, busId: f.busId, vals: vals }).then(function (r) {
      if (!r || !r.ok) {
        f.saving = false;
        setPrimary(el, false, '', W.t(mode === 'renew' ? 'poRenewSave' : 'poSave'));
        if (!r || !r.reason || r.reason.code === 'notSaved') K.toast(W.t('shNotSaved'));
        else showReason(el, r.reason);
        return null;
      }
      return Promise.resolve(ctx.load(['buses', 'policies', 'meta'])).then(function () {
        if (r.insurerLost) K.toast(W.t('poInsLost', { reg: f.reg }));
        else toastSaved(ctx, mode === 'correct' ? W.t('poCorrected') : IW().say('poRenewed', { reg: f.reg, date: IW().day(vals.expiry) }));
        h.close();
        ctx.redraw();
      });
    }, function () {
      f.saving = false;
      setPrimary(el, false, '', W.t(mode === 'renew' ? 'poRenewSave' : 'poSave'));
      K.toast(W.t('shNotSaved'));
    });
  }

  /* ===================================================================================================== */
  /* policy (4.3)                                                                                            */
  /* ===================================================================================================== */

  function heroOf(st, users) {
    var K = Kt(), I = IW(), Rr = R(), day = st.paper ? Rr.dayOf(st.paper.expiry) : null, date = day ? I.day(day) : '', aside = '', h;
    if (st.notSeen && st.state !== 'offroad') aside = K.badge(W.t('poBNotSeen'), 'grey');
    if (st.state === 'expired') {
      h = { label: W.t('poBExpired'), value: date || W.t('poSubNoExpiry'), sub: day ? I.say('inDaysAgo', null, st.days) : '', tone: 'red' };
    } else if (st.state === 'soon') {
      h = { label: W.t('poExpiry'), value: date, sub: st.days === 0 ? W.t('poSubToday') : I.say('poBDays', null, st.days), tone: st.urgent ? 'red' : 'amber' };
    } else if (st.state === 'insured') {
      h = { label: W.t('inInsuredTo'), value: date, sub: I.say('poBDays', null, st.days), tone: 'green' };
    } else if (st.state === 'offroad') {
      var o = st.offroad || {}, by = o.by ? Rr.nameOf(o.by, users) : '';
      h = { label: W.t('poBOff'), value: I.offReason(o.reason, o.otherWhy), sub: by && isNum(o.at) ? W.t('inMarkedBy', { name: by, date: I.date(o.at) }) : '', tone: 'grey' };
    } else h = { label: W.t('insurance'), value: W.t('poBNone'), sub: W.t('poSubNone'), tone: 'amber' };
    h.aside = aside;
    return K.hero(h);
  }

  function factRow(label, value) { return '<dt>' + esc(label) + '</dt><dd>' + esc(value) + '</dd>'; }

  function factsHtml(st, users, pending) {
    var K = Kt(), I = IW(), Rr = R(), rec = st.record, paper = st.paper, rows = '', day = Rr.dayOf(paper.expiry);
    if (st.insurer && st.insurer.name) rows += factRow(W.t('poInsurer'), st.insurer.name);
    rows += factRow(W.t('poNumber'), trim(paper.number) || W.t('poNoNumber'));
    if (day) rows += factRow(W.t('poPeriodH'), I.period(rec && Rr.isDay(rec.start) ? rec.start : null, day));
    if (rec && isNum(rec.premium)) rows += factRow(W.t('poPremium'), money(rec.premium));
    if (rec && isNum(rec.idv)) rows += factRow(W.t('poIdv'), money(rec.idv));
    if (rec && (rec.cover === 'comp' || rec.cover === 'tp')) rows += factRow(W.t('poCover'), W.t(rec.cover === 'comp' ? 'poCoverComp' : 'poCoverTP'));
    if (rec && rec.enteredBy && isNum(rec.enteredAt)) rows += factRow(W.t('poEnteredBy'), W.t('poByOn', { name: Rr.nameOf(rec.enteredBy, users), date: I.date(rec.enteredAt) }));
    var miss = I.missing(st);
    return '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('poInForce')) + '</h2>' + (pending ? K.badge(W.t('shNotSent'), 'grey') : '') + '</div>' +
      '<div class="n4-card in-facts"><dl class="gp-kv">' + rows + '</dl>' +
      (miss ? '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(miss) + '</span></p>' : '') + '</div>';
  }

  /* the document row of the policy, and whether the policy has a document to open */
  function docRow(st, d) {
    var K = Kt(), rec = st.record;
    var again = st.docState === 'failed' || st.docState === 'big' || st.docRefused, open = '';
    if (st.docState === 'sent') {
      open = K.row({ icon: { name: 'doc', tone: 'grey' }, title: W.t('poDocOpen'), chevron: true, act: 'inDocOpen', args: { policyId: rec ? rec.id : 'paper' } });
      if (!again) return open;                                            /* else the new one did not go, and the one before it is still the policy's */
    }
    if (st.docState === 'sending') return K.row({ icon: { name: 'doc', tone: 'grey' }, title: W.t('poDocSending') });
    if (!R().canAttach(st)) {
      return '<div class="k-row" aria-disabled="true"><span class="k-tile-ic k-t-grey">' + icon('doc', 17) + '</span><span class="k-row-main"><span class="k-row-title">' + esc(W.t('poDocAttach')) +
        '</span><span class="k-row-sub"><span class="sh-wrap">' + esc(W.t('poDocNeedsNumber')) + '</span></span></span></div>';
    }
    return open + '<label class="k-row in-file"><span class="k-tile-ic ' + (again ? 'k-t-red' : 'k-t-grey') + '">' + icon(again ? 'warning' : 'doc', 17) + '</span><span class="k-row-main"><span class="k-row-title' + (again ? ' k-tone-red' : '') + '">' +
      esc(again ? W.t('poDocNotSent') : W.t('poDocAttach')) + '</span><span class="k-row-sub">' + esc(again ? W.t('poDocAgain') : W.t('poDocNone')) + '</span></span>' +
      '<input class="k-vh" id="in-pfile" type="file" data-k-saved accept="' + DOC_ACCEPT + '"></label>' +
      (coarse() ? '<label class="k-row in-file"><span class="k-tile-ic k-t-grey">' + icon('camera', 17) + '</span><span class="k-row-main"><span class="k-row-title">' + esc(W.t('poDocPhoto')) + '</span></span>' +
        '<input class="k-vh" id="in-pphoto" type="file" data-k-saved accept="image/*" capture="environment"></label>' : '');
  }

  function refusedCard(row, online) {
    var again = row.kind === 'changed', take = row.kind === 'own', btns = '', note = '';
    function b(act, word, off) {
      return '<button type="button" class="fl-ib" data-act="' + act + '"' + (off ? ' aria-disabled="true" data-why="' + esc(W.t('shOffline')) + '"' : '') + '>' + esc(W.t(word)) + '</button>';
    }
    if (again) btns = b('inRefAgain', 'inRefAgain', false) + b('inRefLeave', 'inRefLeave', !online);
    else if (take) btns = b('inRefTake', 'inRefTake', !online);
    else btns = b('inRefLeave', 'inRefLeave', !online);
    if (!online) note = '<p class="sh-fact">' + esc(W.t('shOffline')) + '</p>';
    return '<article class="fl-icard"><p class="fl-iname">' + esc(row.line) + '</p>' + (row.more ? '<p class="fl-iwhat">' + esc(row.more) + '</p>' : '') +
      '<div class="fl-ibtns">' + btns + '</div>' + note + '</article>';
  }

  /* -> { body, foot } for one read of the bus */
  function policyView(d, ctx, v) {
    var K = Kt(), I = IW(), Rr = R(), st = Rr.stateOf(d.bus, d.records, ctx.now(), d.garage, d.act), online = !Rr.offline(), out = '', rows, i;
    var mine = refusalRows(ctx).filter(function (r) { return String(r.busId) === String(d.bus.id); })[0];
    v.refused = mine || null;
    if (mine) out += refusedCard(mine, online);
    out += heroOf(st, d.users);
    if (st.inHand) {
      var at = isNum(st.inHand.at) ? st.inHand.at : ctx.now();
      out += K.group({ rows: [K.row({
        icon: { name: 'clock', tone: 'amber' }, title: W.t('poInHandLine', { name: Rr.nameOf(st.inHand.by, d.users), date: I.date(at) }),
        sub: st.inHand.note || undefined, right: { html: '<button type="button" class="k-link" data-act="inHandClear">' + esc(W.t('poHandClear')) + '</button>' } })] });
    }
    if (st.oldAppDates) {
      out += '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(W.t('poOldAppWhy', { paperDate: I.day(Rr.dayOf(st.paper.expiry)), recordDate: I.day(st.record.expiry) })) + '</span></p>' +
        K.group({ rows: [K.row({ title: W.t('poOldAppFix'), chevron: true, act: 'inCorrect' })] });
    }
    if (st.paper) out += factsHtml(st, d.users, pendingPolicy(st.record && st.record.id));
    /* with no policy there is nothing to attach to, and no "Correct a mistake" on the page for the row to send anybody to: Add the policy takes the
       document with it. The same of a bus off the road whose paper has no number. */
    if (Rr.canAttach(st) || (st.paper && st.state !== 'offroad')) out += K.group({ head: W.t('poDoc'), rows: [docRow(st, d)] });
    rows = [];
    if (st.state !== 'offroad') {
      if (st.paper) rows.push(K.row({ title: W.t('poCorrect'), chevron: true, act: 'inCorrect' }));
      if ((st.state === 'expired' || st.state === 'soon') && !st.inHand) rows.push(K.row({ title: W.t('poHandMark'), chevron: true, act: 'inHandMark' }));
      rows.push(K.row({ title: W.t('poOffBtn'), chevron: true, act: 'inOffBtn' }));
      out += K.group({ rows: rows });
    }
    var earlier = Rr.earlierOf(d.bus, d.records, st);
    if (earlier.length) {
      var shown = v.earlierAll ? earlier : earlier.slice(0, EARLIER_ROWS), er = [];
      for (i = 0; i < shown.length; i++) {
        er.push(K.row({
          title: trim(shown[i].number) || W.t('poNoNumber'), sub: I.period(shown[i].start, shown[i].expiry), badge: shown[i].removed ? K.badge(W.t('poRemoved'), 'grey') : '',
          act: shown[i].doc ? 'inDocOpen' : undefined, args: shown[i].doc ? { policyId: 'e:' + i } : undefined, chevron: !!shown[i].doc
        }));
      }
      if (shown.length < earlier.length) er.push(K.row({ title: W.t('shMore', [earlier.length - shown.length]), act: 'inMoreEarlier' }));
      out += K.group({ head: W.t('poEarlier'), rows: er });
    }
    var foot = st.state === 'offroad' ? primaryHtml(W.t('poBackOn'), 'inBackOn', 'ins-renew', '', false)
      : primaryHtml(W.t(st.paper ? 'poRenew' : 'poAdd'), 'inRenew', 'ins-renew', '', false);
    return { body: out, foot: foot, st: st };
  }

  function policySpec(args, ctx) {
    var K = Kt(), busId = String(args && args.busId);
    if (!ctx.can('insurance')) return lockedSpec('policy', W.t('insurance'));
    var bus0 = busIn(ctx, busId);
    var v = { off: null, closed: false, token: 0, waiting: false, chooser: false, stale: false, earlierAll: false, st: null, refused: null, last: '', lastFoot: '', drawn: false };
    return {
      name: 'policy', detent: 'large', title: bus0 ? regOf(bus0) : W.t('insurance'), sub: W.t('insurance'), body: '',
      actions: [primaryHtml(W.t('poRenew'), 'inRenew', 'ins-renew', '', true)],
      onClose: function () { v.closed = true; if (v.off) { v.off(); v.off = null; } if (v.unfocus) { v.unfocus(); v.unfocus = null; } },
      onOpen: function (h) {
        v.closed = false; v.last = ''; v.lastFoot = ''; v.drawn = false; v.chooser = false;
        var el = h.el, timer = null;
        function paint(d) {
          if (v.closed) return;
          v.drawn = true;
          clearTimeout(timer);
          var body, foot = '', bad = d === 'fail' || unreadNow(), coming = bad ? '' : arriving(ctx, draw);
          setSub(el, coming || W.t('insurance'));
          if (bad) {
            body = failHtml();
          } else if (coming) {
            body = K.skeleton(4);                                     /* "No policy recorded" may only be one that has not come */
          } else if (!d || !d.bus) {
            /* a discard takes the row off the device until the next pull brings the server's: not "gone" until then (2.6) */
            body = v.waiting ? K.skeleton(4) : goneHtml();
          } else {
            v.waiting = false;
            var view = policyView(d, ctx, v);
            body = view.body; foot = view.foot; v.st = view.st;
            setTitle(el, regOf(d.bus));
          }
          if (body !== v.last) { h.update(body); v.last = body; }
          if (foot !== v.lastFoot) { setFoot(el, foot); v.lastFoot = foot; }
        }
        function draw() {
          if (v.closed) return;
          if (v.chooser) { v.stale = true; return; }                  /* the file chooser is open: drawn when it is closed */
          var t = ++v.token;
          Promise.resolve(R().load(busId)).then(function (d) { if (t === v.token) paint(d); }, function () { if (t === v.token) paint('fail'); });
        }
        v.draw = draw;
        function reload(names) {
          return Promise.resolve(ctx.load(names || ['policies'])).then(function () { draw(); ctx.redraw(); });
        }
        function swap(name, a, b) { App.swap(h, name, a, { el: b }); }
        K.on(el, 'inRenew', function (b) { swap('insForm', { busId: busId, mode: v.st && v.st.paper ? 'renew' : 'add' }, b); });
        K.on(el, 'inRefAgain', function (b) { swap('insForm', { busId: busId, mode: v.st && v.st.paper ? 'renew' : 'add' }, b); });
        K.on(el, 'inCorrect', function (b) { swap('insForm', { busId: busId, mode: 'correct' }, b); });
        K.on(el, 'inHandMark', function (b) { swap('insMark', { busId: busId, what: 'hand' }, b); });
        K.on(el, 'inOffBtn', function (b) { swap('insMark', { busId: busId, what: 'off' }, b); });
        K.on(el, 'inDocOpen', function (b) { swap('policyDoc', { busId: busId, policyId: b.args && b.args.policyId }, b); });
        K.on(el, 'inMoreEarlier', function () { v.earlierAll = true; v.last = ''; draw(); });
        K.on(el, 'inBackOn', function () {
          if (v.busy || !mayWrite()) return;
          v.busy = true;
          R().backOn(busId).then(function () {
            return Promise.resolve(ctx.load(['policies'])).then(function () {
              v.busy = false;
              toastSaved(ctx, W.t('poBackOnDone', { reg: regOf(busIn(ctx, busId) || { id: busId }) }));
              draw(); ctx.redraw();
            });
          }, function () { v.busy = false; K.toast(W.t('shNotSaved')); });
        });
        K.on(el, 'inRetry', function () { v.last = ''; reload(['buses', 'policies', 'meta']); });
        K.on(el, 'inHandClear', function () {
          if (!mayWrite()) return;
          R().clearInHand(busId).then(function () { return reload(); }, function () { K.toast(W.t('shNotSaved')); });
        });
        function letGo() {
          var row = v.refused;
          if (!row || !root.Sync || R().offline()) return;
          v.waiting = true;
          Promise.all(row.keys.map(function (k) { return root.Sync.discard(k); })).then(function () { v.last = ''; return reload(['buses', 'policies', 'meta']); },
            function () { v.waiting = false; K.toast(W.t('shNotSaved')); });
        }
        K.on(el, 'inRefLeave', letGo);
        K.on(el, 'inRefTake', letGo);
        /* a document attached here is sent at once (4.3 part 6) */
        onceOn(el, 'click', 'p-click', function (ev) { if (ev.target && /^in-p(file|photo)$/.test(ev.target.id || '')) v.chooser = true; });
        onceOn(el, 'change', 'p-change', function (ev) {
          var t = ev.target, f = t && t.files && t.files[0];
          if (!t || !/^in-p(file|photo)$/.test(t.id || '')) return;
          v.chooser = false;
          if (!f) { if (v.stale) { v.stale = false; draw(); } return; }
          attachHere(f);
          try { t.value = ''; } catch (e) { /* nothing */ }
        });
        function attachHere(file) {
          if (!mayWrite()) return;
          var doc = { state: 'reading', name: file.name, size: file.size || 0 };
          function upRow(d) {
            if (v.closed) return;
            var host = el.querySelector('.in-file'), box = host && host.parentNode;
            if (!box) return;
            var word = d.state === 'big' ? IW().say('poDocBig', { size: d.mb || R().mbOf(d.size) }) : d.state === 'unread' ? W.t('inDocUnread') : d.state === 'reading' ? W.t('shSaving') : W.t('poDocSending');
            var sub = host.querySelector('.k-row-sub');
            if (sub) sub.textContent = word;
          }
          R().takeDoc(file, { shrink: shrinkFn(), onState: function (d) { doc = d; upRow(d); } }).then(function (d) {
            if (!d || d.state === 'big') { K.toast(IW().say('poDocBig', { size: d && d.mb || R().mbOf(file.size) })); return null; }
            if (d.state === 'unread') { K.toast(W.t('inDocUnread')); return null; }
            return R().attachDoc(busId, d).then(function () { return reload(); });
          }).then(null, function () { K.toast(W.t('shNotSaved')); draw(); });
        }
        /* the file chooser was closed without a choice: Chrome 109 says nothing, the window getting the focus back is the sign */
        var back = function () { setTimeout(function () { if (v.chooser) { v.chooser = false; if (v.stale) { v.stale = false; draw(); } } }, 400); };
        if (root.addEventListener) root.addEventListener('focus', back);
        if (v.unfocus) v.unfocus();
        v.unfocus = function () { if (root.removeEventListener) root.removeEventListener('focus', back); };
        timer = setTimeout(function () { if (!v.drawn) h.update(K.skeleton(4)); }, 150);
        subscribe(v, draw);
        draw();
      }
    };
  }

  /* ===================================================================================================== */
  /* insMark (4.5)                                                                                           */
  /* ===================================================================================================== */

  function markSpec(args, ctx) {
    var K = Kt(), busId = String(args && args.busId), what = args && args.what === 'off' ? 'off' : 'hand';
    if (!ctx.can('insurance')) return lockedSpec('insMark', W.t('insurance'));
    var bus = busIn(ctx, busId);
    if (!bus) return { name: 'insMark', modal: true, detent: 'medium', title: W.t(what === 'off' ? 'poOffBtn' : 'poHandMark'), body: goneHtml() };
    var reg = regOf(bus), st = { reason: '', saving: false }, I = IW();
    var title = W.t(what === 'off' ? 'poOffBtn' : 'poHandMark');
    function body() {
      if (what === 'hand') return K.group({ rows: [K.field({ id: 'in-note', label: W.t('poHandNote'), stack: true, placeholder: W.t('poHandNotePh'), maxlength: R().MAX.mark })] });
      return '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('poOffReason')) + '</h2></div>' +
        '<div class="in-chips">' + K.chips({ id: 'inOff', on: st.reason, items: R().OFF_REASONS.map(function (r) { return { id: r, label: I.offReason(r, '') }; }) }) + '</div>' +
        '<div data-in-why></div>';
    }
    function problem(el) {
      var why = el.querySelector('#in-why');
      return R().offProblem(st.reason, why ? why.value : '');
    }
    function refresh(el) {
      if (what !== 'off' || st.saving) return;
      var p = problem(el);
      setPrimary(el, !!p, p ? I.offWhy(p) : '');
    }
    return {
      name: 'insMark', modal: true, detent: 'medium', title: title, sub: reg, body: body(),
      actions: [what === 'hand' ? primaryHtml(W.t('poHandMark'), 'inMark', 'ins-mark-save', '', false) : primaryHtml(W.t('poOffSave'), 'inMark', 'ins-mark-save', I.offWhy('needReason'), true)],
      onOpen: function (h) {
        var el = h.el;
        K.on(el, 'inOff', function (b) {
          st.reason = String(b.args);
          var host = el.querySelector('[data-in-why]');
          if (host) {
            var shown = !!el.querySelector('#in-why');
            if (st.reason === 'other' && !shown) { host.innerHTML = K.group({ rows: [K.field({ id: 'in-why', label: W.t('poOffOtherWhy'), stack: true, maxlength: R().MAX.mark })] }); focusId(el, 'in-why'); }
            else if (st.reason !== 'other' && shown) host.innerHTML = '';
          }
          markDirty(el);
          refresh(el);
        });
        onceOn(el, 'input', 'm-input', function (ev) { if (ev.target && ev.target.id === 'in-why') refresh(el); });
        K.on(el, 'inMark', function () {
          if (st.saving) return;
          if (!mayWrite()) return;
          var note = el.querySelector('#in-note'), why = el.querySelector('#in-why');
          if (what === 'off' && problem(el)) return;
          st.saving = true;
          setPrimary(el, true, W.t('shSaving'), W.t('shSaving'));
          var p = what === 'hand' ? R().markInHand(busId, note ? note.value : '') : R().markOff(busId, st.reason, why ? why.value : '');
          p.then(function () {
            return Promise.resolve(ctx.load(['policies'])).then(function () {
              toastSaved(ctx, what === 'hand' ? W.t('poInHand', { name: (ctx.user && ctx.user.name) || '', date: I.date(ctx.now()) }) : W.t('poOffLine', { reg: reg }));
              h.close();
              ctx.redraw();
            });
          }, function () {
            st.saving = false;
            setPrimary(el, false, '', W.t(what === 'hand' ? 'poHandMark' : 'poOffSave'));
            K.toast(W.t('shNotSaved'));
            refresh(el);
          });
        });
        enterSaves(el);
        focusOnDisabled(el, function () { return what === 'off' && st.reason === 'other' ? 'in-why' : ''; });
        if (!coarse()) focusId(el, what === 'hand' ? 'in-note' : 'in-why');
      }
    };
  }

  /* ===================================================================================================== */
  /* policyDoc (4.6)                                                                                         */
  /* ===================================================================================================== */

  function docOfArgs(d, policyId, ctx) {
    var Rr = R(), st = Rr.stateOf(d.bus, d.records, ctx.now(), d.garage, d.act), m, i;
    if (policyId === 'paper' || !policyId) return { doc: st.doc, number: st.paper ? st.paper.number : '' };
    if (/^e:\d+$/.test(String(policyId))) {
      var e = Rr.earlierOf(d.bus, d.records, st)[Number(String(policyId).slice(2))];
      return e ? { doc: e.doc, number: e.number } : { doc: null, number: '' };
    }
    for (i = 0; i < d.records.length; i++) {
      if (d.records[i].id === policyId) { m = d.records[i]; break; }
    }
    return m ? { doc: Rr.docOf(m, st.paper && Rr.dayOf(st.paper.expiry) === m.expiry ? st.paper : null), number: m.number } : { doc: null, number: '' };
  }

  function docSpec(args, ctx) {
    var K = Kt(), busId = String(args && args.busId), policyId = args && args.policyId;
    if (!ctx.can('insurance')) return lockedSpec('policyDoc', W.t('insurance'));
    var bus0 = busIn(ctx, busId);
    return {
      name: 'policyDoc', modal: true, detent: 'large', title: W.t('poDocViewTitle', { reg: bus0 ? regOf(bus0) : '' }), sub: ' ', body: '',
      onOpen: function (h) {
        var el = h.el;
        function show() { Promise.resolve(R().load(busId)).then(function (d) {
          if (unreadNow()) { h.update(failHtml()); return; }
          if (!d.bus) { h.update(goneHtml()); return; }
          var got = docOfArgs(d, policyId, ctx), doc = got.doc;
          setTitle(el, W.t('poDocViewTitle', { reg: regOf(d.bus) }));
          setSub(el, W.t('poDocViewWhat', { number: trim(got.number) || W.t('poNoNumber') }));
          if (!doc || !doc.url) { h.update(K.empty({ icon: 'doc', title: W.t('poDocNone') })); return; }
          /* offline with a document that is only on the server */
          if (R().offline() && R().hostedUrl(doc.url)) { h.update(K.empty({ icon: 'cloud-off', title: W.t('shOffline') })); return; }
          var title = W.t('poDocViewTitle', { reg: regOf(d.bus) });
          h.update(doc.type === 'pdf'
            ? '<iframe class="in-doc" data-control="ins-doc" src="' + K.pic(doc.url) + '#toolbar=0&amp;navpanes=0" referrerpolicy="no-referrer" title="' + esc(title) + '"></iframe>'
            : '<img class="in-doc in-doc-img" data-control="ins-doc" src="' + K.pic(doc.url) + '" referrerpolicy="no-referrer" alt="' + esc(title) + '">');
        }, function () { h.update(failHtml()); }); }
        K.on(el, 'inRetry', function () { Promise.resolve(ctx.load(['buses', 'policies', 'meta'])).then(show, show); });
        show();
      }
    };
  }

  /* ===================================================================================================== */
  /* insuranceList (4.1, as a sheet)                                                                         */
  /* ===================================================================================================== */

  function listSpec(args, ctx) {
    var v = { off: null };
    if (!ctx.can('insurance')) return lockedSpec('insuranceList', W.t('insurance'));
    return {
      name: 'insuranceList', detent: 'large', title: W.t('insurance'), sub: ' ', body: '',
      onClose: function () { if (v.off) { v.off(); v.off = null; } },
      onOpen: function (h) {
        function body() { return h.el.querySelector('.k-sheet-body'); }
        function draw() {
          var b = body();
          if (!b || !root.NextInsurance) return;
          var info = root.NextInsurance.body(b, ctx, 'sheet', draw);
          if (info && info.sub) setSub(h.el, info.sub);
        }
        subscribe(v, draw);
        draw();
      }
    };
  }

  /* ===================================================================================================== */
  /* insWalk (4.2)                                                                                           */
  /* ===================================================================================================== */

  /* what the next form opens holding: the carried fields, and nothing else (owner's answer 5) */
  function carriedInsurer(c, garage) {
    var Rr = R(), C = root.ClaimRules, list = C && typeof C.insurersOf === 'function' ? C.insurersOf(garage) : [], i;
    var want = c.insurer === Rr.NEW_INSURER ? trim(c.newInsurer).replace(/\s+/g, '').toLowerCase() : '';
    if (c.insurer === Rr.NOT_KNOWN) return Rr.NOT_KNOWN;
    for (i = 0; i < list.length; i++) {
      if (want ? trim(list[i].name).replace(/\s+/g, '').toLowerCase() === want : list[i].id === c.insurer) return list[i].id;
    }
    return '';
  }
  function carryFrom(vals, reg) {
    return { fromReg: reg, insurer: trim(vals.insurer), newInsurer: trim(vals.newInsurer), cover: trim(vals.cover), start: trim(vals.start), expiry: trim(vals.expiry) };
  }
  function carriedNow(c, garage, online) {
    return { fromReg: c.fromReg, insurer: online ? carriedInsurer(c, garage) : '', cover: c.cover, start: c.start, expiry: c.expiry };
  }
  function valuesNow(c) {
    c = c || {};
    return { insurer: trim(c.insurer), newInsurer: '', number: '', start: trim(c.start), expiry: trim(c.expiry), premium: '', idv: '', cover: trim(c.cover), doc: null };
  }

  function driveHref(v) {
    var s = trim(v);
    if (!s) return '';
    return /^https:\/\//i.test(s) ? s : 'https://drive.google.com/drive/folders/' + encodeURIComponent(s);
  }

  function seatedNames(ctx, busId) {
    var Se = root.Seats;
    if (!Se || typeof Se.of !== 'function') return '';
    var s = Se.of(ctx.rows('drivers')).bus(busId), out = [];
    if (s.d1) out.push(trim(s.d1.name));
    if (s.d2) out.push(trim(s.d2.name));
    if (s.con) out.push(trim(s.con.name));
    return out.filter(function (x) { return !!x; }).join(', ');
  }

  function busCard(ctx, cur) {
    var bus = cur.bus, st = cur.st, make = trim(trim(bus.company) + ' ' + trim(bus.model)), names = seatedNames(ctx, bus.id), href = driveHref(bus.docsFolderId);
    return '<p class="in-bus-r">' + esc(regOf(bus)) + '</p>' +
      '<p class="in-bus-l">' + esc(make || W.t('poNoMake')) + '</p>' +
      '<p class="in-bus-l">' + esc(names ? W.t('poSeated', { names: names }) : W.t('poNobody')) + '</p>' +
      '<p class="in-bus-l">' + esc(st.paper ? W.t('poLast', { number: trim(st.paper.number) || W.t('poNoNumber'), date: IW().day(R().dayOf(st.paper.expiry)) }) : W.t('poNever')) + '</p>' +
      '<p class="in-bus-l">' + (href ? '<a class="in-drive" href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(W.t('poDrive')) + '</a>' : esc(W.t('poNoDrive'))) + '</p>';
  }

  function walkFoot(disabled, hint, label) {
    var K = Kt();
    return K.button({ label: W.t('poSkip'), kind: 'secondary', act: 'inSkip' }) +
      K.button({ label: label || W.t('poSaveNext'), act: 'inSave', control: 'ins-walk-save', disabled: !!disabled }) +
      '<p class="k-hint" style="grid-column: 1 / -1" aria-live="polite">' + esc(hint || '\u00a0') + '</p>';
  }

  function walkSpec(args, ctx) {
    var K = Kt(), I = IW();
    if (!ctx.can('insurance')) return lockedSpec('insWalk', W.t('poFill'));
    var read = function (s) { return ctx.rows(s); };
    var ids = [];
    try { ids = R().walkList(read, ctx.now()); } catch (e) { ids = []; }
    var w = { queue: ids.slice(), M: ids.length, again: {}, tally: { saved: 0, skipped: 0, off: 0 }, skipped: [], cur: null, f: null, carried: null, line: '',
              uploading: 0, done: ids.length === 0, none: ids.length === 0, off: null, saving: false, token: 0, left: {}, refShown: {}, closed: false, h: null, subOff: null };
    var cc = { title: W.t('poLeaveAsk', { reg: '' }), ok: W.t('poLeaveYes'), cancel: W.t('poLeaveNo') };
    var h = null, el = null;

    function counter() { return I.say('poWalkN', { n: Math.max(1, Math.min(w.M, w.M - w.queue.length)), m: w.M }); }
    function lineText() { return w.line + (w.uploading > 0 ? (w.line ? ' ' : '') + I.say('poDocsUp', null, w.uploading) : ''); }
    function paintLine() {
      var n = el && el.querySelector('[data-in-line]');
      var t = lineText();
      if (n && n.textContent !== t) n.textContent = t;
      var sub = el && el.querySelector('.k-sheet-sub');
      if (sub && !w.done && sub.textContent !== counter()) sub.textContent = counter();
    }
    function touched() {
      if (w.off && w.off.reason) return true;
      var v = w.f ? readVals(el, w.f) : null;
      return !!(v && (trim(v.number) || trim(v.premium) || trim(v.idv) || v.doc));
    }

    /* a bus that is passed over: who filled it, when (UX 3.4) */
    function passedLine(d) {
      var st = R().stateOf(d.bus, d.records, ctx.now(), d.garage, d.act), who = null, at = null, reg = regOf(d.bus);
      if (st.state === 'offroad' && st.offroad) { who = st.offroad.by; at = st.offroad.at; }
      else if (st.record) { who = st.record.enteredBy || st.record.changedBy || null; at = st.record.enteredAt || st.record.changedAt || null; }
      var name = who ? R().nameOf(who, d.users) : '';
      return name && name !== String(who) && isNum(at) ? W.t('poPassed', { reg: reg, name: name, time: I.time(at) }) : W.t('poPassedAnon', { reg: reg });
    }

    function step(t) {
      if (w.closed || t !== w.token) return Promise.resolve(null);
      if (!w.queue.length) { finish(); return Promise.resolve(null); }
      var id = w.queue.shift();
      return Promise.resolve(ctx.load(['buses', 'policies', 'meta'])).then(function () { return R().load(id); }).then(function (d) {
        if (w.closed || t !== w.token) return null;
        if (unreadNow()) return failStep(id, t);
        if (!d.bus) return step(t);
        /* read from the device again: a bus filled meanwhile is not in the walk's list any more */
        if (R().walkList(read, ctx.now()).indexOf(id) < 0) {
          w.line = passedLine(d);
          return step(t);
        }
        show(d);
        return d;
      }, function () { return failStep(id, t); });
    }
    /* 2.7: the device could not be read: this bus is kept and the walk waits, with a way to try again */
    function failStep(id, t) {
      if (w.closed || t !== w.token) return null;
      w.queue.unshift(id);
      w.cur = null; w.f = null;
      h.update(failHtml()); setFoot(el, '');
      return null;
    }
    function advance() { return step(++w.token); }

    function walkBody(cur) {
      var f = w.f;
      return '<div class="in-walk"><p class="in-last" aria-live="polite" data-in-line>' + esc(lineText()) + '</p>' +
        '<div data-in-formwrap>' + formHtml(f) + '</div>' +
        '<div data-in-offrow style="margin-top: 12px">' + K.group({ rows: [K.row({ icon: { name: 'bus', tone: 'grey' }, title: W.t('poOffBtn'), chevron: true, act: 'inOffOpen' })] }) + '</div>' +
        '<div data-in-offpanel></div>' +
        '<div data-in-stoprow style="margin-top: 12px">' + K.group({ rows: [K.row({ icon: { name: 'close', tone: 'grey' }, title: W.t('poStop'), act: 'inStop' })] }) + '</div>' +
        '<div class="n4-card in-bus" data-in-bus>' + busCard(ctx, cur) + '</div></div>';
    }

    function show(d) {
      var st = R().stateOf(d.bus, d.records, ctx.now(), d.garage, d.act), online = !R().offline(), mode = st.paper ? 'renew' : 'add';
      var carried = w.carried ? carriedNow(w.carried, d.garage, online) : null;
      w.cur = { busId: String(d.bus.id), bus: d.bus, st: st };
      w.off = null;
      w.f = makeForm({ ctx: ctx, bus: d.bus, st: st, garage: d.garage, buses: d.buses, mode: mode, online: online, walk: true, carried: carried, vals: valuesNow(carried) });
      w.f.onDoc = function () { markDirty(el); afterInput(); };
      cc.title = W.t('poLeaveAsk', { reg: w.f.reg });
      h.update(walkBody(w.cur));
      setFoot(el, walkFoot(true, ''));
      var b = el.querySelector('.k-sheet-body');
      if (b) b.scrollTop = 0;
      refreshForm(el, w.f);
      paintLine();
      h.clean();
      /* focus: the number if an insurer was carried, else the insurer, offline the number; on a touch screen the keyboard stays closed */
      if (coarse()) { var a = root.document && root.document.activeElement; if (a && a.blur) a.blur(); }
      else focusId(el, carried && carried.insurer || !online ? 'in-num' : 'in-ins');
      w.saving = false;
    }

    function afterInput() { if (!touched()) h.clean(); }

    function finish() {
      w.done = true; w.cur = null; w.f = null;
      h.update(w.none
        ? K.empty({ icon: 'check-circle', title: W.t('poWalkNone') })
        : K.empty({ icon: 'check-circle', title: W.t('poWalkDone'), sub: I.say('poWalkTally', { saved: w.tally.saved, skipped: w.tally.skipped, off: w.tally.off }) }));
      var more = w.skipped.length ? K.button({ label: I.say('poWalkAgain', { n: w.skipped.length }, w.skipped.length), kind: 'secondary', act: 'inAgain' }) : '';
      setFoot(el, more + K.button({ label: W.t('inBackList'), act: 'inBack' }));
      var act = actEl(el);
      if (act) act.className = 'k-sheet-act k-n' + (more ? 2 : 1);
      h.clean();
      var back = el.querySelector('[data-act="inBack"]');
      if (back && back.focus) back.focus();
    }

    /* a document still on its way when he moved on keeps going; one that will never go is said, by registration */
    function follow(vals, reg) {
      var d = vals && vals.doc;
      if (!d || d.state !== 'sending' || !d.pending) return;
      w.uploading++;
      Promise.resolve(d.pending).then(function () {
        w.uploading = Math.max(0, w.uploading - 1);
        if (!w.closed) paintLine();
        if (d.type === 'pdf' && d.state === 'big') K.toast(W.t('poDocFailedLater', { reg: reg }));
      }, function () { w.uploading = Math.max(0, w.uploading - 1); if (!w.closed) paintLine(); });
    }

    function save() {
      if (w.saving || !w.f || !w.cur) return;
      if (!mayWrite()) return;
      var f = w.f, vals = readVals(el, f), reason = R().formReason(vals, { garage: f.garage });
      if (reason) { K.shake(primaryBtn(el)); showReason(el, reason); return; }
      w.saving = true;
      f.saving = true;
      setPrimary(el, true, W.t('shSaving'), W.t('shSaving'));
      var reg = f.reg, id = w.cur.busId;
      R().save({ mode: f.mode, busId: id, vals: vals }).then(function (r) {
        w.saving = false; f.saving = false;
        if (w.closed) return null;
        if (!r || !r.ok) {
          setPrimary(el, false, '', W.t('poSaveNext'));
          if (!r || !r.reason || r.reason.code === 'notSaved') K.toast(W.t('shNotSaved'));
          else showReason(el, r.reason);
          return null;
        }
        w.tally.saved++;
        w.left[id] = true;
        w.line = W.t('poSavedLine', { reg: reg });
        if (r.insurerLost) K.toast(W.t('poInsLost', { reg: reg }));
        w.carried = carryFrom(vals, reg);
        follow(vals, reg);
        return advance();
      }, function () { w.saving = false; f.saving = false; setPrimary(el, false, '', W.t('poSaveNext')); K.toast(W.t('shNotSaved')); });
    }

    function skip() {
      if (w.saving || !w.cur) return;
      var id = w.cur.busId;
      if (w.again[id]) { w.tally.skipped++; w.skipped.push(id); w.left[id] = true; }
      else { w.again[id] = true; w.queue.push(id); }
      w.line = W.t('poSkippedLine', { reg: w.f.reg });
      advance();
    }

    function offPanel() {
      var st = w.off, why = st.reason === 'other';
      return '<div class="in-chips">' + K.chips({ id: 'inOff', on: st.reason, items: R().OFF_REASONS.map(function (r) { return { id: r, label: I.offReason(r, '') }; }) }) + '</div>' +
        (why ? K.group({ rows: [K.field({ id: 'in-off-why', label: W.t('poOffOtherWhy'), stack: true, maxlength: R().MAX.mark })] }) : '') +
        '<div class="k-n2 k-sheet-act" style="border-top: 0; background-color: transparent; padding: 14px 0 0">' +
        K.button({ label: W.t('poOffCancel'), kind: 'secondary', act: 'inOffCancel' }) +
        K.button({ label: W.t('poOffSaveNext'), act: 'inOffSave', disabled: true, hint: I.offWhy(R().offProblem(st.reason, '')) || '\u00a0' }) + '</div>';
    }
    function offProblem() {
      var why = el.querySelector('#in-off-why');
      return R().offProblem(w.off ? w.off.reason : '', why ? why.value : '');
    }
    function offRefresh() {
      var panel = el.querySelector('[data-in-offpanel]'), b = panel && panel.querySelector('[data-act="inOffSave"]');
      if (!b) return;
      var p = offProblem(), hint = panel.querySelector('.k-hint');
      if (p) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      if (hint) { hint.textContent = p ? I.offWhy(p) : '\u00a0'; hint.classList.remove('k-hint-err'); }
    }
    function showOff(on) {
      var wrap = el.querySelector('[data-in-formwrap]'), row = el.querySelector('[data-in-offrow]'), panel = el.querySelector('[data-in-offpanel]'), act = actEl(el);
      if (wrap) wrap.hidden = on;
      if (row) row.hidden = on;
      if (act) act.style.display = on ? 'none' : '';
      if (panel) panel.innerHTML = on ? offPanel() : '';
    }

    return {
      name: 'insWalk', modal: true, detent: 'large', title: W.t('poFill'), sub: w.M ? counter() : ' ', body: '', confirmClose: cc,
      actions: [K.button({ label: W.t('poSkip'), kind: 'secondary', act: 'inSkip' }), K.button({ label: W.t('poSaveNext'), act: 'inSave', control: 'ins-walk-save', disabled: true })],
      onClose: function () {
        w.closed = true;
        if (w.subOff) { w.subOff(); w.subOff = null; }
        if (w.walkOn && root.NextInsurance) root.NextInsurance.walking(false);
        w.walkOn = false;
      },
      onOpen: function (hh) {
        h = hh; el = h.el; w.h = h;
        if (!w.walkOn && root.NextInsurance) { root.NextInsurance.walking(true); w.walkOn = true; }
        w.closed = false;
        var timer = setTimeout(function () { if (!w.cur && !w.done) h.update(K.skeleton(4)); }, 150);
        K.on(el, 'inSave', save);
        K.on(el, 'inSkip', skip);
        K.on(el, 'inRetry', function () { h.update(K.skeleton(4)); advance(); });
        K.on(el, 'inStop', function () { h.ask().then(function (ok) { if (ok) h.close(); }); });
        K.on(el, 'inBack', function () { h.close(); });
        K.on(el, 'inAgain', function () {
          w.queue = w.skipped.slice(); w.M = w.queue.length; w.skipped = []; w.again = {}; w.done = false; w.none = false; w.line = '';
          var act = actEl(el); if (act) act.className = 'k-sheet-act k-n2';
          setSub(el, counter());
          advance();
        });
        K.on(el, 'inOffOpen', function () { w.off = { reason: '' }; showOff(true); });
        K.on(el, 'inOffCancel', function () { w.off = null; showOff(false); afterInput(); focusId(el, 'in-num'); });
        K.on(el, 'inOff', function (b) {
          if (!w.off) return;
          var was = w.off.reason;
          w.off.reason = String(b.args);
          var panel = el.querySelector('[data-in-offpanel]');
          if (panel && (w.off.reason === 'other') !== (was === 'other')) {
            var other = w.off.reason === 'other', host = panel.querySelector('#in-off-why');
            if (other && !host) { var g = panel.querySelector('.in-chips'); g.insertAdjacentHTML('afterend', K.group({ rows: [K.field({ id: 'in-off-why', label: W.t('poOffOtherWhy'), stack: true, maxlength: R().MAX.mark })] })); focusId(el, 'in-off-why'); }
            else if (!other && host) { var grp = host.closest('.k-groupw'); if (grp) grp.parentNode.removeChild(grp); }
          }
          markDirty(el);
          offRefresh();
        });
        K.on(el, 'inOffSave', function () {
          if (w.saving || !w.cur || !w.off || offProblem()) return;
          if (!mayWrite()) return;
          w.saving = true;
          var why = el.querySelector('#in-off-why'), reg = w.f.reg, id = w.cur.busId;
          R().markOff(id, w.off.reason, why ? why.value : '').then(function () {
            w.saving = false;
            w.tally.off++; w.left[id] = true; w.line = W.t('poOffLine', { reg: reg });
            showOff(false);
            return advance();
          }, function () { w.saving = false; K.toast(W.t('shNotSaved')); });
        });
        onceOn(el, 'input', 'w-input', function (ev) {
          if (ev.target && ev.target.id === 'in-off-why') offRefresh();
          /* after the kit's own listener (attached first) has marked the sheet dirty: nothing of his own typed means clean again (2.1) */
          afterInput();
        });
        attachForm(h, function () { return w.f; }, {});
        /* a sync landing changes the status line and the counter, and nothing else (2.3) */
        if (w.subOff) { w.subOff(); w.subOff = null; }
        w.subOff = App.onData(function () {
          if (w.closed) return;
          var rows = refusalRows(ctx), i;
          for (i = 0; i < rows.length; i++) {
            if (rows[i].busId && w.left[rows[i].busId] && !w.refShown[rows[i].busId]) { w.refShown[rows[i].busId] = true; w.line = rows[i].line; }
          }
          paintLine();
        });
        function begin() {
          clearTimeout(timer);
          /* the list is made from what is on the device now, after the stores are read */
          var now = []; try { now = R().walkList(read, ctx.now()); } catch (e) { now = []; }
          w.queue = now.slice(); w.M = now.length; w.done = false; w.none = false;
          setSub(el, w.M ? counter() : ' ');
          return advance();
        }
        Promise.resolve(ctx.load(['users', 'drivers', 'buses', 'policies', 'meta'])).then(begin, begin);
      }
    };
  }

  /* ===== registration ======================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('insuranceList', listSpec, { insurance: { id: 'ins-list-fill', where: 'sheet:insuranceList' } });
    App.defineSheet('insWalk', walkSpec, { insurance: { id: 'ins-walk-save', where: 'sheet:insWalk' } });
    App.defineSheet('policy', policySpec, { insurance: { id: 'ins-renew', where: 'sheet:policy' } });
    App.defineSheet('insForm', formSpec, { insurance: { id: 'ins-save', where: 'sheet:insForm' } });
    App.defineSheet('insMark', markSpec, { insurance: { id: 'ins-mark-save', where: 'sheet:insMark' } });
    App.defineSheet('policyDoc', docSpec, { insurance: { id: 'ins-doc', where: 'sheet:policyDoc' } });
  }

  var api = {
    sheets: { insuranceList: listSpec, insWalk: walkSpec, policy: policySpec, insForm: formSpec, insMark: markSpec, policyDoc: docSpec },
    makeForm: makeForm, formHtml: formHtml
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextInsuranceSheets = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
