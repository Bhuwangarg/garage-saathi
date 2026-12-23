/* Garage Saathi v2: a bus's insurance policy. Plain script, ES5, no module system.
 * Spec: docs/v2/plan/insurance-tracker-ui.md (0, 2.2, 3.2, 3.3, 4, 5.1, 7.1, 7.2, 8, 9.1), built against
 * docs/v2/plan/insurance-tracker-contract.md (4.1, 5.2, 6.1, 8), cut as slice IN2 of
 * docs/v2/plan/insurance-tracker-frontend-slices.md (2.2). Test: test_v2_policy.js.
 * AMENDED by docs/v2/plan/insurance-tracker-owner-answers.md (15 Dec 2026), which wins where they disagree: only buses in
 * service are counted (1), the office keeps policies too (2), every document is on the policy record (3).
 *
 *   Policy.stateOf(bus, records, now, garage)   "is this bus insured": THE one rule (contract 4.1.6)
 *   Policy.listOf / walkList / attentionItems    what Policies, the walk and Attention read
 *   Policy.active(read) / refreshActive()        which buses are in service: the last answer held, and asking again
 *   Policy.badgeHtml / stateSentence / docTile   the row's pieces, drawn the same everywhere
 *   Policy.formHtml / formVals / formReason / formWarnings / formWire / takeDoc
 *                                                the one policy form (UI 3.2), the walk's and the three sheets'
 *   Policy.save / markOff / backOn / markInHand / clearInHand      every write, all local, none waits
 *   Policy.open / renew / add / correct          the sheets (UI 4)
 *
 * THE RULES AND THE WRITES ARE IN v2/insure.js (Insure), which draws nothing, so that Saathi Next reads and writes a
 * policy by the same ones. This file is the words, the markup and the sheets. v2's screens still ask Policy: it hands most
 * rules on as they are, and turns into words the codes the rest answer in. Of the `policies` record this file reads only
 * what it draws of it, and it changes no day's form (insure.js dayOf and msOf do).
 *
 * WHY A ui/ FILE: the policy sheet is reached from Policies, from Attention through Policies and from a bus's page, so
 * it is a sheet and not a screen (the reasoning claims.js gives for itself). Its controls are `data-po`, never
 * `data-act`, so no screen's delegated handler mistakes one for its own, and its listeners live on the element they
 * serve (the dialog, or the walk's form), so nothing outlives what it was drawn for.
 */
(function (root) {
  'use strict';

  // Every rule and every write is insure.js's, taken by name here so the drawing below reads as it did.
  var Rules = root.Insure;
  if (!Rules) throw new Error('ui/policy.js needs insure.js loaded before it');
  var NUMBER_MAX = Rules.MAX.number, MARK_MAX = Rules.MAX.mark, OFF_REASONS = Rules.OFF_REASONS;
  var INS_NK = Rules.NOT_KNOWN, INS_NEW = Rules.NEW_INSURER;
  var isDay = Rules.isDay, dayOf = Rules.dayOf, msOf = Rules.msOf, regOf = Rules.regOf, nameOf = Rules.nameOf, mbOf = Rules.mbOf;
  var stateOf = Rules.stateOf, isPdf = Rules.isPdf, hostedUrl = Rules.hostedUrl, usable = Rules.usable, canAttach = Rules.canAttach;
  var valuesFor = Rules.valuesFor, mayAddInsurer = Rules.mayAddInsurer, load = Rules.load, attachDoc = Rules.attachDoc;
  var markOff = Rules.markOff, backOn = Rules.backOn, markInHand = Rules.markInHand, clearInHand = Rules.clearInHand;
  var can = Rules.can, offline = Rules.offline, now = Rules.now;

  var EARLIER_PAGE = 10;
  /* Asked of Chrome's PDF viewer in the frame: no toolbar, so no download or print button (a request to the viewer, not
   * a lock: what guards the file is that its address is never drawn as a link or as text). Never sent to the server. */
  var PDF_VIEW = '#toolbar=0&navpanes=0';
  var OFF_WORD = { sold: 'poOffSold', scrapped: 'poOffScrap', duplicate: 'poOffDup', notours: 'poOffNotOurs', other: 'poOffOther' };
  var COVER_WORD = { comp: 'poCoverComp', tp: 'poCoverTP' };
  var MARK = 20, SMALL = 16;

  /* ---------- the words ------------------------------------------------- *
   * Every line here is new and its Hindi is the UI spec's [HI DRAFT], written into `hi` for the owner to read once,
   * as claims.js keeps its drafts. Ids another file owns are drawn through it: the insurer prompt, the insurer name's
   * refusals and "Not recorded" through Claim.say, the photo states through w(). */
  var WORDS = {
    poBExpired: { en: 'Expired', hi: 'खत्म' },  // NEW (draft)
    poBDays: { en: { one: '1 day', other: '{n} days' }, hi: '{n} दिन' },  // NEW (draft)
    poBInsured: { en: 'Insured', hi: 'बीमा है' },  // NEW (draft)
    poBNone: { en: 'None', hi: 'नहीं' },  // NEW (draft)
    poBOff: { en: 'Off road', hi: 'सड़क से बाहर' },  // NEW (draft)
    poBNotSeen: { en: 'Not seen', hi: 'नहीं दिखी' },  // NEW (draft)
    poSubExpired: { en: { one: 'Expired {date}, 1 day ago', other: 'Expired {date}, {n} days ago' }, hi: '{date} को खत्म, {n} दिन पहले' },  // NEW (draft)
    // A paper whose run-out day cannot be read: the spec has no sentence for it, and it is not "insured" (round 9).
    poSubNoExpiry: { en: 'Run-out date not recorded', hi: 'खत्म होने की तारीख़ दर्ज नहीं' },  // NEW (draft)
    poSubNone: { en: 'No policy recorded', hi: 'कोई पॉलिसी दर्ज नहीं' },  // NEW (draft)
    poSubSoon: { en: { one: 'Runs out {date}, in 1 day', other: 'Runs out {date}, in {n} days' }, hi: '{date} को खत्म, {n} दिन में' },  // NEW (draft)
    poSubToday: { en: 'Runs out today', hi: 'आज खत्म' },  // NEW (draft)
    poSubInsured: { en: 'Insured to {date}', hi: '{date} तक बीमा' },  // NEW (draft)
    poSubOff: { en: 'Not on the road: {reason}', hi: 'सड़क पर नहीं: {reason}' },  // NEW (draft)
    poNoInsurer: { en: 'Insurer not known', hi: 'बीमा कंपनी पता नहीं' },  // NEW (draft)
    poInHand: { en: 'In hand: {name}, since {date}', hi: 'काम चालू: {name}, {date} से' },  // NEW (draft)
    poDetailsMissing: { en: 'Details missing', hi: 'जानकारी अधूरी' },  // NEW (draft)
    poOldApp: { en: 'Dates changed in the old app: check', hi: 'पुराने ऐप में तारीख़ बदली: जाँचिए' },  // NEW (draft)
    poDocSending: { en: 'Document still uploading', hi: 'कागज़ अभी अपलोड हो रहा है' },  // NEW (draft)

    poInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },  // NEW (draft)
    poInsNotKnown: { en: 'Not known yet', hi: 'अभी पता नहीं' },  // NEW (draft)
    poInsNew: { en: 'A new insurer...', hi: 'नई बीमा कंपनी...' },  // NEW (draft)
    poInsNewName: { en: "New insurer's name", hi: 'नई बीमा कंपनी का नाम' },  // NEW (draft)
    poInsLater: { en: 'Its claim email address can be added later in Me -> Garage setup -> Insurers.',
                  hi: 'इसका क्लेम ईमेल पता बाद में मैं -> गैराज सेटिंग -> बीमा कंपनियाँ में जोड़ सकते हैं।' },  // NEW (draft)
    poInsOffline: { en: 'Choosing the insurer needs a connection. Save without it and choose it later.',
                    hi: 'बीमा कंपनी चुनने के लिए इंटरनेट चाहिए। इसके बिना सेव कीजिए, बाद में चुनिए।' },  // NEW (draft)
    poNumber: { en: 'Policy number', hi: 'पॉलिसी नंबर' },  // NEW (draft)
    poSameNumber: { en: 'This number is also on {reg}. Save it if one policy covers both.',
                    hi: 'यह नंबर {reg} पर भी है। अगर एक पॉलिसी दोनों बसों की है तो सेव कीजिए।' },  // NEW (draft)
    poStart: { en: 'Starts', hi: 'शुरू' },  // NEW (draft)
    poExpiry: { en: 'Runs out', hi: 'खत्म होने की तारीख़' },  // NEW (draft)
    poPremium: { en: 'Premium (₹)', hi: 'प्रीमियम (₹)' },  // NEW (draft)
    poIdv: { en: 'IDV (₹)', hi: 'IDV (₹)' },  // NEW (draft)
    poIdvWas: { en: "Last policy: ₹{n}. IDV falls every year: type this year's.", hi: 'पिछली पॉलिसी: ₹{n}। IDV हर साल घटता है: इस साल का लिखिए।' },  // NEW (draft)
    poPremWas: { en: 'Last policy: ₹{n}', hi: 'पिछली पॉलिसी: ₹{n}' },  // NEW (draft)
    poCover: { en: 'Cover', hi: 'कवर' },  // NEW (draft)
    poCoverNK: { en: 'Not known', hi: 'पता नहीं' },  // NEW (draft)
    poCoverComp: { en: 'Comprehensive (own damage and third party)', hi: 'कॉम्प्रिहेंसिव (अपना नुकसान और थर्ड पार्टी)' },  // NEW (draft)
    poCoverTP: { en: 'Third party only', hi: 'सिर्फ़ थर्ड पार्टी' },  // NEW (draft)
    // The spec names the field "The document" and gives its Hindi only; the English follows the Hindi.
    poDoc: { en: 'Policy document', hi: 'पॉलिसी का कागज़' },  // NEW (draft)
    poDocAttach: { en: 'Attach the policy (photo or PDF)', hi: 'पॉलिसी लगाइए (फोटो या PDF)' },  // NEW (draft)
    poDocPhoto: { en: 'Take a photo of it', hi: 'इसकी फोटो लीजिए' },  // NEW (draft)
    poDocRemove: { en: 'Remove', hi: 'हटाइए' },  // NEW (draft)
    // contract 12.1: 3 MB, not the spec's 4.
    poDocBig: { en: 'Too large to send: {size} MB. The limit is 3 MB. Take a photo of the first page instead.',
                hi: 'भेजने के लिए बहुत बड़ा: {size} MB। सीमा 3 MB है। इसकी जगह पहले पन्ने की फोटो लीजिए।' },  // NEW (draft)
    // A PDF's tile, "policy.pdf, 1.2 MB" (UI 3.2): the spec gives the shape and no id.
    poDocName: { en: '{name}, {size} MB', hi: '{name}, {size} MB' },  // NEW (draft)
    poDocOpen: { en: 'Open the policy', hi: 'पॉलिसी खोलिए' },  // NEW (draft)
    // The PDF's own sheet (the integrator's ruling over UI 4.1: never a link). Its title, and the line above the PDF.
    poDocViewTitle: { en: 'Policy document: {reg}', hi: 'पॉलिसी का कागज़: {reg}' },  // NEW (draft)
    poDocViewWhat: { en: 'Policy {number}', hi: 'पॉलिसी {number}' },  // NEW (draft)
    poDocNotSent: { en: 'Document not sent', hi: 'कागज़ नहीं गया' },  // NEW (draft)
    poDocAgain: { en: 'Attach it again', hi: 'फिर लगाइए' },  // NEW (draft)
    poDocNone: { en: 'No document', hi: 'कोई कागज़ नहीं' },  // NEW (draft)
    // A document is kept with the policy's record, and a record needs the number and the day it runs out.
    poDocNeedsNumber: { en: 'To attach it, first fill in the number and the date with Correct a mistake.',
                        hi: 'इसे लगाने के लिए पहले "गलती ठीक कीजिए" से नंबर और तारीख़ भरिए।' },  // NEW (draft)
    poFrom: { en: ' · from {reg}', hi: ' · {reg} से' },  // NEW (draft)
    poCarriedHint: { en: "Insurer, cover and dates are from {reg}. Check them against this bus's policy.",
                     hi: 'बीमा कंपनी, कवर और तारीख़ें {reg} से ली गई हैं। इस बस की पॉलिसी से मिलाइए।' },  // NEW (draft)
    poCarriedClear: { en: 'Clear them', hi: 'इन्हें हटाइए' },  // NEW (draft)
    poNeedNumber: { en: 'Type the policy number.', hi: 'पॉलिसी नंबर लिखिए।' },  // NEW (draft)
    poNeedExpiry: { en: 'A policy needs the date it runs out.', hi: 'पॉलिसी के खत्म होने की तारीख़ डालिए।' },  // NEW (draft)
    poStartAfter: { en: 'It cannot start after it runs out.', hi: 'यह खत्म होने के बाद शुरू नहीं हो सकती।' },  // NEW (draft)
    poNeedRupees: { en: 'Write the amount in whole rupees.', hi: 'रकम पूरे रुपयों में लिखिए।' },  // NEW (draft)
    poPast: { en: 'This policy has already run out. The bus will still show as expired.',
              hi: 'यह पॉलिसी पहले ही खत्म हो चुकी है। बस अब भी खत्म दिखेगी।' },  // NEW (draft)
    poOddLength: { en: 'That is {n} days of cover. Check the dates.', hi: 'यह {n} दिन का कवर है। तारीख़ें जाँचिए।' },  // NEW (draft)
    poSaving: { en: 'Saving', hi: 'सेव हो रहा है' },  // NEW (draft): peSaving's words, a po copy
    poNotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश कीजिए।' },  // NEW (draft)

    poSheetTitle: { en: 'Insurance: {reg}', hi: 'बीमा: {reg}' },  // NEW (draft)
    poOldAppWhy: { en: "The old app shows this policy running to {paperDate}. The record here says {recordDate}. The old app's date is used.",
                   hi: 'पुराना ऐप यह पॉलिसी {paperDate} तक दिखाता है। यहाँ के रिकॉर्ड में {recordDate} है। पुराने ऐप की तारीख़ मानी गई है।' },  // NEW (draft)
    poOldAppFix: { en: 'Correct the dates', hi: 'तारीख़ें ठीक कीजिए' },  // NEW (draft)
    poHandNote: { en: 'Note (optional)', hi: 'नोट (ज़रूरी नहीं)' },  // NEW (draft)
    poHandNotePh: { en: 'e.g. agent asked for quotes', hi: 'जैसे एजेंट से कोटेशन माँगे' },  // NEW (draft)
    poHandMark: { en: 'Mark in hand', hi: 'काम चालू दर्ज करें' },  // NEW (draft)
    poHandClear: { en: 'Clear', hi: 'हटाइए' },  // NEW (draft)
    poInHandLine: { en: 'In hand: {name}, since {date}.', hi: 'काम चालू: {name}, {date} से।' },  // NEW (draft)
    poRenew: { en: 'Renew', hi: 'रिन्यू करें' },  // NEW (draft)
    poAdd: { en: 'Add the policy', hi: 'पॉलिसी जोड़ें' },  // NEW (draft)
    poInForce: { en: 'Policy in force', hi: 'चालू पॉलिसी' },  // NEW (draft)
    // The fact's own word; the spec gives its value's shapes (poPeriod, poPeriodTo) and no id for the word.
    poPeriodH: { en: 'Period', hi: 'अवधि' },  // NEW (draft)
    poPeriod: { en: '{start} to {expiry}', hi: '{start} से {expiry} तक' },  // NEW (draft)
    poPeriodTo: { en: 'to {expiry}', hi: '{expiry} तक' },  // NEW (draft)
    poEnteredBy: { en: 'Entered by', hi: 'दर्ज किया' },  // NEW (draft)
    poByOn: { en: '{name}, {date}', hi: '{name}, {date}' },  // NEW (draft)
    poPaperOnly: { en: 'Only the number and date are known: this policy was entered as a paper, not here.',
                   hi: 'सिर्फ़ नंबर और तारीख़ पता है: यह पॉलिसी कागज़ के रूप में दर्ज हुई थी, यहाँ नहीं।' },  // NEW (draft)
    poMissing: { en: 'Missing: {list}.', hi: 'अधूरा: {list}।' },  // NEW (draft)
    poMissIns: { en: 'insurer', hi: 'बीमा कंपनी' },  // NEW (draft)
    poMissDoc: { en: 'document', hi: 'कागज़' },  // NEW (draft)
    poMissPrem: { en: 'premium', hi: 'प्रीमियम' },  // NEW (draft)
    poCorrect: { en: 'Correct a mistake', hi: 'गलती ठीक कीजिए' },  // NEW (draft)
    poEarlier: { en: 'Earlier policies', hi: 'पिछली पॉलिसियाँ' },  // NEW (draft)
    poRemoved: { en: 'Removed', hi: 'हटाई गई' },  // NEW (draft)
    poOpen: { en: 'Open', hi: 'खोलिए' },  // NEW (draft)
    poMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },  // NEW (draft)
    poNoNumber: { en: '(no number)', hi: '(नंबर नहीं)' },  // NEW (draft)

    poOffBtn: { en: 'Not on the road', hi: 'सड़क पर नहीं' },  // NEW (draft)
    poBackOn: { en: 'Back on the road', hi: 'फिर से सड़क पर' },  // NEW (draft)
    poBackOnDone: { en: '{reg} is back in the counts', hi: '{reg} फिर से गिनती में' },  // NEW (draft)
    poOffWhy: { en: "The bus stays everywhere else as it is. It only leaves Policies' counts and Attention's insurance rows. It can be undone.",
                hi: 'बस बाकी हर जगह वैसी ही रहेगी। यह सिर्फ़ पॉलिसियों की गिनती और ध्यान दें की बीमा पंक्तियों से हटेगी। इसे वापस किया जा सकता है।' },  // NEW (draft)
    poOffReason: { en: 'Why', hi: 'क्यों' },  // NEW (draft)
    poOffPick: { en: 'Choose why', hi: 'कारण चुनिए' },  // NEW (draft)
    poOffSold: { en: 'Sold', hi: 'बिक गई' },  // NEW (draft)
    poOffScrap: { en: 'Scrapped', hi: 'कबाड़ हो गई' },  // NEW (draft)
    poOffDup: { en: 'Duplicate record', hi: 'दोहरा रिकॉर्ड' },  // NEW (draft)
    poOffNotOurs: { en: 'Not ours', hi: 'हमारी नहीं' },  // NEW (draft)
    poOffOther: { en: 'Other', hi: 'और कुछ' },  // NEW (draft)
    poOffOtherWhy: { en: 'Say why', hi: 'कारण लिखिए' },  // NEW (draft)
    poOffSave: { en: 'Mark not on the road', hi: 'सड़क पर नहीं, दर्ज करें' },  // NEW (draft)
    poOffSaveNext: { en: 'Mark and next', hi: 'दर्ज करें और अगली' },  // NEW (draft)
    poOffNeed: { en: 'Choose why.', hi: 'कारण चुनिए।' },  // NEW (draft)
    poOffCancel: { en: 'Cancel', hi: 'रद्द' },  // the chrome's `cancel` (from i18n-hi.js), its own id here
    poOffBy: { en: '{reason}. Marked by {name}, {date}.', hi: '{reason}। {name} ने दर्ज किया, {date}।' },  // NEW (draft)

    poSameAsOld: { en: "This is the old policy's number. A renewal usually has a new one. Check it.",
                   hi: 'यह पुरानी पॉलिसी का नंबर है। रिन्यू पर आमतौर पर नया नंबर मिलता है। जाँचिए।' },  // NEW (draft)
    poRenewTitle: { en: 'Renew: {reg}', hi: 'रिन्यू: {reg}' },  // NEW (draft)
    poRenewHint: { en: 'Dates are worked out from the old policy. Check them against the new one.',
                   hi: 'तारीख़ें पुरानी पॉलिसी से निकाली गई हैं। नई पॉलिसी से मिलाइए।' },  // NEW (draft)
    poRenewSave: { en: 'Save the new policy', hi: 'नई पॉलिसी सेव करें' },  // NEW (draft)
    poBackToPolicy: { en: 'Back to the policy', hi: 'पॉलिसी पर वापस' },  // NEW (draft)
    poRenewed: { en: 'Saved: {reg} insured to {date}', hi: 'सेव हुई: {reg} का बीमा {date} तक' },  // NEW (draft)
    poAddTitle: { en: 'Add the policy: {reg}', hi: 'पॉलिसी जोड़ें: {reg}' },  // NEW (draft)
    poSave: { en: 'Save', hi: 'सेव करें' },  // NEW (draft)
    poCorrectTitle: { en: 'Correct the policy: {reg}', hi: 'पॉलिसी ठीक कीजिए: {reg}' },  // NEW (draft)
    poCorrectHint: { en: 'For a typing mistake. A new policy is a renewal, not a correction.',
                     hi: 'टाइपिंग की गलती के लिए। नई पॉलिसी रिन्यू होती है, सुधार नहीं।' },  // NEW (draft)
    poCorrected: { en: 'Corrected', hi: 'ठीक हो गया' }  // NEW (draft)
  };

  var registered = false;
  function register() {
    if (registered || !root.W || typeof root.W.register !== 'function') return;
    root.W.register(WORDS);
    registered = true;
  }

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && has(vals, k) ? String(vals[k]) : '';
    });
  }
  // A missing word costs a word, never the sheet (claims.js says why). A count in the values is the count.
  function say(id, vals, n) {
    register();
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    if (!has(WORDS, id)) return otherSay(id, vals, n);
    var s = null;
    if (typeof root.w === 'function') { try { s = root.w(id, n); } catch (e) { s = null; } }
    if (s == null || s === '') {
      var e2 = WORDS[id].en;
      s = typeof e2 === 'string' ? e2 : (n === 1 ? (e2.one || e2.other) : (e2.other || e2.one));
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : String(s);
  }
  // An id another file registers: the claim sheet's (insurer prompt, the insurer name's refusals), else the table.
  function otherSay(id, vals, n) {
    var C = root.Claim;
    if (C && typeof C.say === 'function') { var c = C.say(id, vals, n); if (c) return c; }
    var s = '';
    if (typeof root.w === 'function') { try { s = root.w(id, n); } catch (e) { s = ''; } }
    return vals && s ? put(s, vals) : String(s || '');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size || SMALL }) : ''; }
  function text(v) { return typeof v === 'string' ? v.replace(/^\s+|\s+$/g, '') : (v == null ? '' : String(v).replace(/^\s+|\s+$/g, '')); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function copy(o) { var r = {}, k; for (k in (o || {})) if (has(o, k)) r[k] = o[k]; return r; }

  /* ---------- a day, as a person reads it ---------- */

  function locale() { var W = root.W; return W && typeof W.lang === 'function' && W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function dayWords(day) {
    var t = msOf(dayOf(day));
    if (t === null) return '';
    try { return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return dayOf(day); }
  }
  function momentWords(ms) { return num(ms) ? dayWords(dayOf(ms)) : ''; }

  // The insurers and the paper in force are the claim's rules (claimrules.js), which insure.js asks too.
  function claim() { return root.ClaimRules; }

  /* ====================================================================== *
   * THE ROW'S PIECES (UI 2.2), drawn the same by the register, the sheet and the bus page
   * ====================================================================== */

  function badgeHtml(st) {
    st = st || {};
    // Not in service: never in a warning's colour. What its policy is, is the sentence beside it.
    if (st.notSeen) return '<span class="badge">' + esc(say('poBNotSeen')) + '</span>';
    if (st.state === 'expired') return '<span class="badge badge-bad">' + esc(say('poBExpired')) + '</span>';
    if (st.state === 'soon') return '<span class="badge ' + (st.urgent ? 'badge-bad' : 'badge-warn') + '">' + esc(say('poBDays', null, st.days)) + '</span>';
    if (st.state === 'insured') return '<span class="badge badge-ok">' + esc(say('poBInsured')) + '</span>';
    if (st.state === 'offroad') return '<span class="badge">' + esc(say('poBOff')) + '</span>';
    return '<span class="badge badge-warn">' + esc(say('poBNone')) + '</span>';
  }
  function offReasonWords(off) {
    if (!off) return '';
    if (off.reason === 'other' && text(off.otherWhy)) return text(off.otherWhy);
    return OFF_WORD[off.reason] ? say(OFF_WORD[off.reason]) : '';
  }
  /* The state sentence, then " · " and each part that applies, in the spec's order (UI 2.2). Plain text by default
   * (a row's title, a screen reader); { html: true } gives it escaped, the in-hand part in .po-hand. */
  function stateSentence(st, o) {
    st = st || {};
    var html = !!(o && o.html), day = st.paper ? dayOf(st.paper.expiry) : null, first;
    if (st.state === 'offroad') first = say('poSubOff', { reason: offReasonWords(st.offroad) });
    else if (st.state === 'none') first = say('poSubNone');
    else if (!day) first = say('poSubNoExpiry');
    else if (st.state === 'expired') first = say('poSubExpired', { date: dayWords(day), n: st.days });
    else if (st.state === 'soon') first = st.days === 0 ? say('poSubToday') : say('poSubSoon', { date: dayWords(day), n: st.days });
    else first = say('poSubInsured', { date: dayWords(day) });
    var parts = [html ? esc(first) : first];
    if (st.state === 'expired' || st.state === 'soon' || st.state === 'insured') {
      var ins = st.insurer ? st.insurer.name : say('poNoInsurer');
      parts.push(html ? esc(ins) : ins);
      if (st.inHand && st.state !== 'insured') {
        var hand = say('poInHand', { name: nameOf(st.inHand.by, null), date: momentWords(st.inHand.at) });
        parts.push(html ? '<span class="po-hand">' + esc(hand) + '</span>' : hand);
      }
      if (st.detailsMissing) parts.push(html ? esc(say('poDetailsMissing')) : say('poDetailsMissing'));
      if (st.oldAppDates) parts.push(html ? esc(say('poOldApp')) : say('poOldApp'));
      if (st.docState === 'sending') parts.push(html ? esc(say('poDocSending')) : say('poDocSending'));
    }
    return parts.join(' · ');
  }
  /* A document's tile: a picture as the photo component draws it, at --thumb inside .po-docbox; a PDF as the `doc` mark
   * in the same box, with its name and size. Never an <img> for a PDF. o: { name, size, state } */
  function docTile(doc, o) {
    o = o || {};
    if (!doc || !doc.url) return '';
    if (doc.type === 'pdf' || isPdf(doc.url)) {
      var name = text(o.name) ? say('poDocName', { name: text(o.name), size: mbOf(o.size) }) : '';
      return '<span class="photo-img photo-blank">' + draw('doc', 24) + '</span>' + (name ? '<span class="pe-claim-fact">' + esc(name) + '</span>' : '');
    }
    var tile = { url: doc.url, caption: o.caption || '', pending: o.state === 'sending', failed: o.state === 'failed',
                 local: String(doc.url).slice(0, 5) === 'data:' };
    if (typeof root.photoGrid === 'function') return root.photoGrid([tile], {});
    return '<img class="photo-img" src="' + esc(doc.url) + '" alt="" referrerpolicy="no-referrer">';
  }

  /* ====================================================================== *
   * THE ONE FORM (UI 3.2, 3.3): the walk, Add, Renew and Correct
   * ====================================================================== */

  function inr(n) {
    var F = root.fmt;
    if (!num(n)) return '';
    return F && typeof F.groupIndian === 'function' ? F.groupIndian(n) : String(Math.round(n));
  }

  function ctxOf(formEl, o) {
    o = o || {};
    var g = function (k) { return formEl && formEl.getAttribute ? (formEl.getAttribute(k) || '') : ''; };
    return { mode: g('data-po-form'), busId: g('data-po-bus'), oldNumber: g('data-po-old'), garage: o.garage || null,
             buses: o.buses || null, now: typeof o.now === 'function' ? o.now() : o.now };
  }

  /* insure.js's codes, each one of the word ids here or of the claim sheet's (the insurer name's refusals). A reason is
   * { id, field }, a warning { id, vals, field }. */
  var WHY_WORD = { needNumber: 'poNeedNumber', needExpiry: 'poNeedExpiry', startAfter: 'poStartAfter', needRupees: 'poNeedRupees',
                   noName: 'meInsNeedName', sameName: 'meInsSame', notSaved: 'poNotSaved' };
  var WARN_WORD = { sameNumber: 'poSameNumber', sameAsOld: 'poSameAsOld', past: 'poPast', oddLength: 'poOddLength' };
  function reasonWords(r) {
    if (!r) return null;
    var out = { id: WHY_WORD[r.code] };
    if (r.field) out.field = r.field;
    return out;
  }
  function formReason(vals, ctx) { return reasonWords(Rules.formReason(vals, ctx)); }
  function formWarnings(vals, ctx) {
    return Rules.formWarnings(vals, ctx).map(function (x) { return { id: WARN_WORD[x.code], vals: x.vals, field: x.field }; });
  }

  function insurerSelect(garage, chosen, online) {
    var list = claim().insurersOf(garage), pick = online ? chosen : '', i;
    var out = '<select class="select" data-po-f="insurer"' + (online ? '' : ' disabled') + '>'
      + '<option value="" disabled' + (pick ? '' : ' selected') + '>' + esc(say('pcInsurerPickPh')) + '</option>';
    for (i = 0; i < list.length; i++) {
      out += '<option value="' + esc(list[i].id) + '"' + (pick === list[i].id ? ' selected' : '') + '>' + esc(text(list[i].name)) + '</option>';
    }
    out += '<option value="' + INS_NK + '"' + (pick === INS_NK ? ' selected' : '') + '>' + esc(say('poInsNotKnown')) + '</option>';
    if (mayAddInsurer()) out += '<option value="' + INS_NEW + '"' + (pick === INS_NEW ? ' selected' : '') + '>' + esc(say('poInsNew')) + '</option>';
    return out + '</select>';
  }
  function newInsurerHtml(name) {
    return '<label class="num" data-po-newins><span class="num-l">' + esc(say('poInsNewName')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" maxlength="120" data-po-f="newInsurer" placeholder="' + esc(say('meInsNamePh'))
      + '" value="' + esc(name || '') + '"></label>'
      + '<p class="pe-claim-src" data-po-newins>' + esc(say('poInsLater')) + '</p>';
  }
  function warnHtml(list, field) {
    var out = '', i;
    for (i = 0; i < list.length; i++) {
      if (list[i].field !== field) continue;
      out += '<span class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say(list[i].id, list[i].vals)) + '</span></span>';
    }
    return out;
  }
  function whyHtml(reason) {
    return reason ? '<p class="pe-claim-why" data-po-why tabindex="-1">' + draw('warn', SMALL) + ' <span>' + esc(say(reason.id)) + '</span></p>' : '';
  }
  function isPhone() { var B = root.Boot; try { return !(B && typeof B.density === 'function' && B.density() === 'desk'); } catch (e) { return true; } }
  function photoWord(id) { var s = ''; if (typeof root.w === 'function') { try { s = root.w(id); } catch (e) { s = ''; } } return s; }
  function attachHtml(word, name) {
    return '<label class="btn">' + '<input type="file" accept="image/*,application/pdf" class="sr-only" name="' + name + '">'
      + draw('doc', MARK) + ' ' + esc(say(word)) + '</label>';
  }
  /* The document box (UI 3.2 part 6). Nothing attached: the attach control (and on a phone the camera). Attached: its
   * tile, then its state in the photo component's own words, and Remove, which only drops it from this form. */
  function docBoxHtml(doc) {
    if (!doc || doc.state === 'big' || doc.state === 'unread') {
      var out = attachHtml('poDocAttach', 'poDoc');
      if (isPhone() && typeof root.photoCapture === 'function') out += root.photoCapture(say('poDocPhoto'), 'poDocPhoto');
      if (doc && doc.state === 'big') out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('poDocBig', { size: doc.mb })) + '</span></p>';
      return out;
    }
    var shown = { url: doc.url || doc.data, type: doc.type };
    var out2 = docTile(shown, { name: doc.name, size: doc.size, state: doc.state });
    if (doc.state === 'sending' || doc.state === 'reading') out2 += '<span class="photo-note">' + esc(photoWord('phSending')) + '</span>';
    // A picture held on this phone says so on its own tile (photoGrid).
    else if (doc.state === 'local' && doc.type === 'pdf') out2 += '<span class="photo-note">' + draw('offline', SMALL) + ' ' + esc(photoWord('phOnPhone')) + '</span>';
    return out2 + '<button type="button" class="btn btn-quiet" data-po="poDocRemove">' + esc(say('poDocRemove')) + '</button>';
  }
  function fieldLabel(word, from, input, after) {
    return '<label class="num"><span class="num-l">' + esc(say(word)) + from + '</span>' + input + (after || '') + '</label>';
  }
  /* aria-invalid is the --bad border, and that is for a wrong value (v2-foundation-ui.md 3.3). A box that is only empty
   * is not drawn red until it has been typed in or Save was pressed (refreshForm): Save is held and its one reason said
   * from the start, which is enough. A wrong value already there (Renew's dates) is drawn red at once. */
  function inv(reason, field, v) { return reason && reason.field === field && text(v[field]) ? ' aria-invalid="true"' : ''; }

  /* THE FORM (UI 3.2). o: { mode: 'walk'|'renew'|'add'|'correct', bus, st, garage, online, carried, values, now, buses,
   * submitWord, submitAct, more }. The submit button is the form's own, so Enter in any text or date field saves; the
   * walk passes its own words and buttons (submitWord, more), the sheets have theirs. */
  function formHtml(o) {
    register();
    o = o || {};
    var mode = o.mode || 'add', bus = o.bus || {}, st = o.st || {}, g = o.garage || null, online = o.online !== false;
    var v = copy(o.values || valuesFor(mode, st, g, online));
    if (!online) v.insurer = '';
    var carried = mode === 'walk' && o.carried && text(o.carried.fromReg) ? o.carried : null;
    var old = mode === 'renew' && st.paper ? text(st.paper.number) : '';
    var ctx = { mode: mode, busId: bus.id, oldNumber: old, garage: g, buses: o.buses || null, now: o.now };
    var reason = formReason(v, ctx), warns = formWarnings(v, ctx);
    var from = function (f) {
      var on = carried && text(carried[f]) && (f !== 'insurer' || online);
      return on ? '<span class="po-carried" data-po-from="' + f + '">' + esc(say('poFrom', { reg: carried.fromReg })) + '</span>' : '';
    };
    var rec = st.record;
    var premWas = mode !== 'correct' && rec && num(rec.premium) ? '<span class="po-was">' + esc(say('poPremWas', { n: inr(rec.premium) })) + '</span>' : '';
    var idvWas = mode !== 'correct' && rec && num(rec.idv) ? '<span class="po-was">' + esc(say('poIdvWas', { n: inr(rec.idv) })) + '</span>' : '';
    var out = '<form class="v2form" data-po-form="' + esc(mode) + '" data-po-bus="' + esc(bus.id || '') + '"' + (old ? ' data-po-old="' + esc(old) + '"' : '') + ' novalidate>';
    if (carried && (from('insurer') || from('cover') || from('start') || from('expiry'))) {
      out += '<p class="pe-claim-src" data-po-carried>' + esc(say('poCarriedHint', { reg: carried.fromReg })) + ' '
        + '<button type="button" class="btn btn-quiet" data-po="poCarriedClear">' + esc(say('poCarriedClear')) + '</button></p>';
    }
    if (mode === 'renew') out += '<p class="pe-claim-src">' + esc(say('poRenewHint')) + '</p>';
    if (mode === 'correct') out += '<p class="pe-claim-src">' + esc(say('poCorrectHint')) + '</p>';
    out += fieldLabel('poInsurer', from('insurer'), insurerSelect(g, v.insurer, online));
    if (!online) out += '<p class="pe-claim-src">' + esc(say('poInsOffline')) + '</p>';
    if (online && v.insurer === INS_NEW) out += newInsurerHtml(v.newInsurer);
    out += fieldLabel('poNumber', '', '<input class="field" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="'
      + NUMBER_MAX + '" data-po-f="number" value="' + esc(v.number) + '"' + inv(reason, 'number', v) + '>', '<span data-po-warn="number">' + warnHtml(warns, 'number') + '</span>');
    out += '<div class="po-two">'
      + fieldLabel('poStart', from('start'), '<input class="field" type="date" data-po-f="start" value="' + esc(v.start) + '"' + inv(reason, 'start', v) + '>')
      + fieldLabel('poExpiry', from('expiry'), '<input class="field" type="date" data-po-f="expiry" value="' + esc(v.expiry) + '"' + inv(reason, 'expiry', v) + '>',
                   '<span data-po-warn="expiry">' + warnHtml(warns, 'expiry') + '</span>')
      + '</div>';
    out += '<div class="po-two">'
      + fieldLabel('poPremium', '', '<input class="field" type="text" inputmode="numeric" autocomplete="off" data-po-f="premium" value="' + esc(v.premium) + '"' + inv(reason, 'premium', v) + '>', premWas)
      + fieldLabel('poIdv', '', '<input class="field" type="text" inputmode="numeric" autocomplete="off" data-po-f="idv" value="' + esc(v.idv) + '"' + inv(reason, 'idv', v) + '>', idvWas)
      + '</div>';
    out += fieldLabel('poCover', from('cover'), '<select class="select" data-po-f="cover">'
      + '<option value=""' + (COVER_WORD[v.cover] ? '' : ' selected') + '>' + esc(say('poCoverNK')) + '</option>'
      + '<option value="comp"' + (v.cover === 'comp' ? ' selected' : '') + '>' + esc(say('poCoverComp')) + '</option>'
      + '<option value="tp"' + (v.cover === 'tp' ? ' selected' : '') + '>' + esc(say('poCoverTP')) + '</option></select>');
    /* Correcting a policy whose document is still on its way: it is said, and there is nothing to attach over it. The
     * queue would put the first one's link on the record beside the second, and the server takes one document only. */
    var waits = mode === 'correct' && st.docState === 'sending' && !v.doc;
    out += '<div><p class="pe-claim-src">' + esc(say('poDoc')) + '</p><div class="po-docbox" data-po-doc>'
      + (waits ? '<span class="pe-claim-fact">' + esc(say('poDocSending')) + '</span>' : docBoxHtml(v.doc)) + '</div></div>';
    var act = o.submitAct || (mode === 'renew' ? 'poRenewSave' : (mode === 'walk' ? 'poSaveNext' : 'poSave'));
    var word = o.submitWord || say(mode === 'renew' ? 'poRenewSave' : 'poSave');
    out += '<div class="po-acts"><button type="submit" class="btn btn-primary" data-po="' + esc(act) + '"' + (reason ? ' aria-disabled="true"' : '') + '>'
      + esc(word) + '</button>' + (o.more || '') + '</div>';
    return out + whyHtml(reason) + '</form>';
  }

  function fieldEl(formEl, k) { return formEl && formEl.querySelector ? formEl.querySelector('[data-po-f="' + k + '"]') : null; }
  function valueOf(formEl, k) { var e = fieldEl(formEl, k); return e ? String(e.value == null ? '' : e.value) : ''; }
  // What the form holds now. The document is the form's own (formWire keeps it on the element), never read from markup.
  function formVals(formEl) {
    var sel = fieldEl(formEl, 'insurer');
    return { insurer: sel && sel.disabled ? '' : valueOf(formEl, 'insurer'), newInsurer: valueOf(formEl, 'newInsurer'),
             number: valueOf(formEl, 'number'), start: valueOf(formEl, 'start'), expiry: valueOf(formEl, 'expiry'),
             premium: valueOf(formEl, 'premium'), idv: valueOf(formEl, 'idv'), cover: valueOf(formEl, 'cover'),
             doc: (formEl && formEl._poDoc) || null };
  }

  // The document chosen: insure.js takeDoc, given the shrinker that draws a picture small (photos.js). o: { onState(doc) }.
  function takeDoc(file, o) {
    return Rules.takeDoc(file, { onState: o && o.onState, shrink: function (f, side) {
      var V = root.V2;
      return V && typeof V.shrinkPhoto === 'function' ? V.shrinkPhoto(f, side) : Promise.resolve('');
    } });
  }

  /* ---------- the form's own listeners (the walk's and the sheets') ---------- *
   * On the element given, and gone with it. Every field change redraws only what follows from it: the one reason, the
   * field it is about, the warnings, the new insurer's name box, a carried field's " · from" mark. The fields being
   * typed in are never redrawn. o: { garage, buses, now, onSubmit(vals, button, form), onOff(reason, other, button),
   * onOffCancel(), onAct(act, el), onLink(insurerId, el), onAttach(file, input) }. Returns the function that takes
   * the listeners off. */
  function formWire(el, o) {
    o = o || {};
    if (!el || typeof el.addEventListener !== 'function') return function () {};
    var h = {
      input: function (ev) { onField(el, o, ev, false); },
      change: function (ev) { onField(el, o, ev, true); },
      click: function (ev) { onPress(el, o, ev); },
      submit: function (ev) { onSubmit(el, o, ev); }
    };
    var k;
    for (k in h) if (has(h, k)) el.addEventListener(k, h[k]);
    return function () { for (var j in h) if (has(h, j)) el.removeEventListener(j, h[j]); };
  }
  function formOf(t) { return t && typeof t.closest === 'function' ? t.closest('[data-po-form]') : null; }
  function setHtml(node, html) { if (node) node.innerHTML = html; }
  function removeAll(scope, sel) {
    var list = scope && scope.querySelectorAll ? scope.querySelectorAll(sel) : [], i;
    for (i = 0; i < list.length; i++) if (list[i].parentNode) list[i].parentNode.removeChild(list[i]);
  }
  function refreshForm(form, o) {
    var vals = formVals(form), ctx = ctxOf(form, o), reason = formReason(vals, ctx), warns = formWarnings(vals, ctx), i;
    var b = form.querySelector('button[type="submit"]');
    if (b && b.getAttribute('data-busy') !== 'true') { if (reason) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    var fields = form.querySelectorAll('[data-po-f]');
    for (i = 0; i < fields.length; i++) {
      var k = fields[i].getAttribute('data-po-f');
      if (reason && k === reason.field && (text(vals[k]) || (form._poTyped && form._poTyped[k]) || form._poTried)) fields[i].setAttribute('aria-invalid', 'true');
      else fields[i].removeAttribute('aria-invalid');
    }
    setHtml(form.querySelector('[data-po-warn="number"]'), warnHtml(warns, 'number'));
    setHtml(form.querySelector('[data-po-warn="expiry"]'), warnHtml(warns, 'expiry'));
    removeAll(form, '[data-po-why]');
    var acts = form.querySelector('.po-acts');
    if (reason && acts && acts.insertAdjacentHTML) acts.insertAdjacentHTML('afterend', whyHtml(reason));
  }
  function uncarry(form, field) {
    removeAll(form, '[data-po-from="' + field + '"]');
    if (!form.querySelector('[data-po-from]')) removeAll(form, '[data-po-carried]');
  }
  function drawDoc(form) { setHtml(form.querySelector('[data-po-doc]'), docBoxHtml(form._poDoc || null)); }
  function takeInto(form, file) {
    var mine = {};
    form._poTake = mine;
    takeDoc(file, { onState: function (doc) {
      if (form._poTake !== mine) return;          // removed, or another chosen meanwhile
      form._poDoc = doc;
      drawDoc(form);
    } });
  }
  function onField(el, o, ev, changed) {
    var t = ev && ev.target;
    if (!t || !t.getAttribute) return;
    var form = formOf(t);
    if (t.type === 'file' && form && (t.getAttribute('name') === 'poDoc' || t.getAttribute('name') === 'poDocPhoto')) {
      // The screen under the form hears every file input on the document; this one is the policy's alone.
      if (ev.stopPropagation) ev.stopPropagation();
      if (changed && t.files && t.files[0]) takeInto(form, t.files[0]);
      return;
    }
    if (t.type === 'file' && t.getAttribute('name') === 'poAttach') {
      if (ev.stopPropagation) ev.stopPropagation();
      if (changed && t.files && t.files[0] && o.onAttach) o.onAttach(t.files[0], t);
      return;
    }
    if (t.hasAttribute && t.hasAttribute('data-po-link')) { if (changed && o.onLink) o.onLink(String(t.value || ''), t); return; }
    if (t.hasAttribute && t.hasAttribute('data-po-off')) { offRefresh(t.closest ? t.closest('[data-po-off-panel]') : null, changed && t.getAttribute('data-po-off') === 'reason'); return; }
    var f = t.getAttribute('data-po-f');
    if (!f || !form) return;
    (form._poTyped = form._poTyped || {})[f] = true;      // from now on, this box empty is drawn red (refreshForm)
    uncarry(form, f);
    if (f === 'insurer' && changed) {
      removeAll(form, '[data-po-newins]');
      var lab = t.closest ? t.closest('label') : null;
      if (t.value === INS_NEW && lab && lab.insertAdjacentHTML) {
        var after = lab.nextSibling && lab.nextSibling.getAttribute && lab.nextSibling.getAttribute('data-po-newins') === null && /pe-claim-src/.test(lab.nextSibling.className || '') ? lab.nextSibling : lab;
        after.insertAdjacentHTML('afterend', newInsurerHtml(''));
        var box = fieldEl(form, 'newInsurer');
        if (box && box.focus) box.focus();
      }
    }
    refreshForm(form, o);
  }
  function onPress(el, o, ev) {
    var t = ev && ev.target;
    var btn = t && typeof t.closest === 'function' ? t.closest('[data-po]') : null;
    if (!btn || btn.type === 'submit') return;
    var act = btn.getAttribute('data-po'), form = formOf(btn);
    if (act === 'poDocRemove' && form) { form._poTake = null; form._poDoc = null; drawDoc(form); return; }
    if (act === 'poCarriedClear' && form) {
      var keys = ['insurer', 'start', 'expiry', 'cover'], i;
      for (i = 0; i < keys.length; i++) {
        var f = fieldEl(form, keys[i]);
        if (f && form.querySelector('[data-po-from="' + keys[i] + '"]')) f.value = '';
        uncarry(form, keys[i]);
      }
      refreshForm(form, o);
      var first = fieldEl(form, 'insurer');
      if (first && first.focus) first.focus();
      return;
    }
    var panel = btn.closest ? btn.closest('[data-po-off-panel]') : null;
    if ((act === 'poOffSave' || act === 'poOffSaveNext') && panel) {
      if (btn.getAttribute('aria-disabled') === 'true' || btn.getAttribute('data-busy') === 'true') {
        var why = panel.querySelector('[data-po-off-why]');
        if (why && why.focus) why.focus();
        return;
      }
      if (o.onOff) o.onOff(offValue(panel, 'reason'), offValue(panel, 'other'), btn);
      return;
    }
    if (act === 'poOffCancel' && panel) {
      if (panel.parentNode) panel.parentNode.removeChild(panel);
      if (o.onOffCancel) o.onOffCancel();
      return;
    }
    if (o.onAct) o.onAct(act, btn);
  }
  function onSubmit(el, o, ev) {
    var form = ev && ev.target;
    if (!form || !form.getAttribute || !form.getAttribute('data-po-form')) return;
    if (ev.preventDefault) ev.preventDefault();
    var b = form.querySelector('button[type="submit"]');
    if (b && b.getAttribute('data-busy') === 'true') return;
    var vals = formVals(form);
    if (formReason(vals, ctxOf(form, o))) {
      form._poTried = true;                                 // Save pressed: the box the reason is about is drawn red
      refreshForm(form, o);
      var why = form.querySelector('[data-po-why]');
      if (why && why.focus) why.focus();
      return;
    }
    if (o.onSubmit) o.onSubmit(vals, b, form);
  }

  /* ====================================================================== *
   * "NOT ON THE ROAD": the panel (UI 7.1), in the walk and in the policy sheet
   * ====================================================================== */

  function offPanelHtml(o) {
    register();
    var walk = !!(o && o.walk), opts = '', i;
    for (i = 0; i < OFF_REASONS.length; i++) opts += '<option value="' + OFF_REASONS[i] + '">' + esc(say(OFF_WORD[OFF_REASONS[i]])) + '</option>';
    return '<div class="po-off v2form" data-po-off-panel>'
      + '<p class="pe-claim-src">' + esc(say('poOffWhy')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('poOffReason')) + '</span><select class="select" data-po-off="reason">'
      + '<option value="" disabled selected>' + esc(say('poOffPick')) + '</option>' + opts + '</select></label>'
      + '<div class="po-acts"><button type="button" class="btn btn-primary" data-po="' + (walk ? 'poOffSaveNext' : 'poOffSave') + '" aria-disabled="true">'
      + esc(say(walk ? 'poOffSaveNext' : 'poOffSave')) + '</button>'
      + '<button type="button" class="btn btn-quiet" data-po="poOffCancel">' + esc(say('poOffCancel')) + '</button></div>'
      + '<p class="pe-claim-why" data-po-off-why tabindex="-1">' + draw('warn', SMALL) + ' <span>' + esc(say('poOffNeed')) + '</span></p>'
      + '</div>';
  }
  function offValue(panel, k) { var e = panel && panel.querySelector ? panel.querySelector('[data-po-off="' + k + '"]') : null; return e ? String(e.value == null ? '' : e.value) : ''; }
  function offProblem(reason, other) {
    var p = Rules.offProblem(reason, other);
    return p ? (p === 'needReason' ? 'poOffNeed' : 'poOffOtherWhy') : null;
  }
  // The panel follows its select: "Other" adds the Say why box; the button holds its one reason until there is a reason.
  function offRefresh(panel, reasonChanged) {
    if (!panel) return;
    var reason = offValue(panel, 'reason');
    if (reasonChanged) {
      var box = panel.querySelector('[data-po-off-other]');
      if (reason === 'other' && !box) {
        var lab = panel.querySelector('[data-po-off="reason"]');
        lab = lab && lab.closest ? lab.closest('label') : null;
        if (lab && lab.insertAdjacentHTML) {
          lab.insertAdjacentHTML('afterend', '<label class="num" data-po-off-other><span class="num-l">' + esc(say('poOffOtherWhy')) + '</span>'
            + '<input class="field" type="text" autocomplete="off" maxlength="' + MARK_MAX + '" data-po-off="other"></label>');
          var inp = panel.querySelector('[data-po-off="other"]');
          if (inp && inp.focus) inp.focus();
        }
      } else if (reason !== 'other' && box && box.parentNode) box.parentNode.removeChild(box);
    }
    var p = offProblem(reason, offValue(panel, 'other'));
    var b = panel.querySelector('[data-po="poOffSave"],[data-po="poOffSaveNext"]');
    if (b && b.getAttribute('data-busy') !== 'true') { if (p) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    var why = panel.querySelector('[data-po-off-why]');
    if (why) why.innerHTML = p ? draw('warn', SMALL) + ' <span>' + esc(say(p)) + '</span>' : '';
  }

  /* ====================================================================== *
   * THE PAGE, AND WHAT IT DOES WITH AN ANSWER
   * ====================================================================== */
  function overlay() { return root.V2 || null; }
  function toast(t, kind) { var V = overlay(); if (V && typeof V.toast === 'function') V.toast(t, { kind: kind }); }

  // Which buses are in service, asked again (insure.js says when). Another answer than the one held: the screen showing is
  // drawn again, by the frame's own redraw. Policies and Attention call this as they open.
  function refreshActive() {
    return Rules.refreshActive().then(function (changed) {
      var B = root.Boot;
      if (changed && B && typeof B.redraw === 'function') B.redraw();
      return changed;
    }).then(null, function () { return false; });
  }

  // The one save (insure.js), its refusal as a reason in words: { ok, record, paper, reason?: { id, field? }, linked }.
  function save(o) {
    return Rules.save(o).then(function (r) { return r.ok ? r : { ok: false, reason: reasonWords(r.reason) }; });
  }

  /* ====================================================================== *
   * THE SHEETS (UI 4): the policy, Renew, Add, Correct
   * ====================================================================== */

  var cur = null;       // the sheet open now: { busId, kind, dlg, d, st, earlier, offOpen, fade, attach, link, unwire }

  function factHtml(word, html, dim) {
    return '<div><p class="pe-claim-src">' + esc(word) + '</p><p class="pe-claim-fact' + (dim ? ' pe-claim-dim' : '') + '">' + html + '</p></div>';
  }
  function notRecorded(word) { return factHtml(word, esc(say('pcNotRecorded')), true); }
  function rupeeFact(word, n) {
    if (!num(n)) return notRecorded(word);
    var F = root.fmt, v = F && typeof F.rupees === 'function' ? F.rupees(n) : '₹' + inr(n);
    return factHtml(word, typeof root.figure === 'function' ? root.figure(n, { format: function () { return v; } }) : esc(v), false);
  }
  function periodWords(start, expiry) {
    var e = dayWords(expiry);
    if (!e) return '';
    return isDay(start) ? say('poPeriod', { start: dayWords(start), expiry: e }) : say('poPeriodTo', { expiry: e });
  }
  /* A document's Open. NEVER A LINK (photos.js rule 1, which the integrator ruled wins over UI 4.1): an upload's
   * address is the only thing that guards it, so it is never an <a>, never opened in another tab, never a download and
   * never drawn as text to copy. A picture opens in the photo viewer (photos.js); a PDF in a sheet of its own
   * (pdfSheet), from this button, which only the policy's sheets listen to (data-po). `what` is the words its sheet
   * shows above the PDF. */
  function openDocHtml(doc, word, what) {
    if (!doc || !doc.url || String(doc.url).slice(0, 5) === 'data:') return '';
    if (doc.type === 'pdf' || isPdf(doc.url)) {
      if (!hostedUrl(doc.url)) return '';
      return '<button type="button" class="btn btn-quiet" data-po="poPdfOpen" data-po-pdf="' + esc(doc.url) + '" data-po-what="' + esc(what || '') + '">'
        + draw('doc', SMALL) + ' ' + esc(say(word)) + '</button>';
    }
    return '<button type="button" class="btn btn-quiet" data-photo-src="' + esc(doc.url) + '" data-photo-caption="">' + draw('doc', SMALL) + ' ' + esc(say(word)) + '</button>';
  }
  function docWhat(number, start, expiry) {
    var p = periodWords(start, expiry);
    return say('poDocViewWhat', { number: text(number) || say('poNoNumber') }) + (p ? ' · ' + p : '');
  }
  function docFactHtml(c) {
    var st = c.st, a = c.attach, out;
    if (a && (a.state === 'reading' || a.state === 'sending')) out = esc(say('poDocSending'));
    else if (st.docState === 'sent') out = openDocHtml(st.doc, 'poDocOpen', docWhat(st.paper && st.paper.number, st.record && st.record.start, st.paper && st.paper.expiry))
      + (st.docRefused ? ' <span class="pe-claim-bad">' + esc(say('poDocNotSent')) + '</span> ' + attachHtml('poDocAgain', 'poAttach') : '');
    else if (st.docState === 'sending') out = esc(say('poDocSending'));
    else if (st.docState === 'failed' || st.docState === 'big' || (a && a.state === 'failed')) out = '<span class="pe-claim-bad">' + esc(say('poDocNotSent')) + '</span> ' + attachHtml('poDocAgain', 'poAttach');
    else out = esc(say('poDocNone')) + ' ' + (canAttach(st) ? attachHtml('poDocAttach', 'poAttach') : '<span class="pe-claim-src">' + esc(say('poDocNeedsNumber')) + '</span>');
    // Too large: the device's own check on a new file, or the server's 413 on one that waited in the queue.
    var big = a && a.state === 'big' ? a.mb : (st.docState === 'big' && st.doc ? mbOf(Math.round(String(st.doc.url).length * 3 / 4)) : '');
    if (big) out += '<span class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('poDocBig', { size: big })) + '</span></span>';
    return '<div data-po-region="doc"><p class="pe-claim-src">' + esc(say('poDoc')) + '</p><div class="pe-claim-fact po-docbox">' + out + '</div></div>';
  }
  function insurerFactHtml(c) {
    var st = c.st, number = text(st.paper && st.paper.number), list = claim().insurersOf(c.d.garage);
    var cap = c.link === 'saving' ? say('poSaving') : (c.link === 'kept' ? say('pcInsurerKept', { policy: number }) : '');
    var capHtml = cap ? '<p class="pe-claim-src" data-po-linkcap>' + esc(cap) + '</p>' : '';
    if (st.insurer) return factHtml(say('poInsurer'), esc(st.insurer.name), false) + capHtml;
    if (!number || !list.length) return notRecorded(say('poInsurer'));
    var off = offline(), opts = '<option value="" disabled selected>' + esc(say('pcInsurerPickPh')) + '</option>', i;
    for (i = 0; i < list.length; i++) opts += '<option value="' + esc(list[i].id) + '">' + esc(text(list[i].name)) + '</option>';
    return '<label class="num"><span class="num-l">' + esc(say('poInsurer')) + '</span><select class="select" data-po-link' + (off ? ' disabled' : '') + '>'
      + opts + '</select></label>' + (off ? '<p class="pe-claim-src">' + esc(say('poInsOffline')) + '</p>' : capHtml);
  }
  function stateLineHtml(c) {
    var st = c.st, mounted = c.fade ? '' : ' data-mounted';
    if (st.state === 'offroad') {
      var o = st.offroad || {};
      return '<p class="pe-claim-state" data-po-state tabindex="-1"' + mounted + '><span class="badge">' + esc(say('poOffBtn')) + '</span> <span>'
        + esc(say('poOffBy', { reason: offReasonWords(o), name: nameOf(o.by, c.d.users), date: momentWords(o.at) })) + '</span></p>';
    }
    return '<p class="pe-claim-state" data-po-state tabindex="-1"' + mounted + '>' + badgeHtml(st) + ' <span>' + stateSentence(st, { html: true }) + '</span></p>';
  }
  function handHtml(c) {
    var st = c.st;
    if (st.state !== 'soon' && st.state !== 'expired') return '';
    var h = st.inHand;
    if (h) {
      return '<div data-po-region="hand"><div class="pe-docnum po-hand"><p class="pe-claim-fact">'
        + esc(say('poInHandLine', { name: nameOf(h.by, c.d.users), date: momentWords(h.at) })) + '</p>'
        + '<button type="button" class="btn btn-quiet" data-po="poHandClear">' + esc(say('poHandClear')) + '</button></div>'
        + (h.note ? '<p class="pe-claim-src">' + esc(h.note) + '</p>' : '') + '</div>';
    }
    return '<div data-po-region="hand" class="v2form"><label class="num"><span class="num-l">' + esc(say('poHandNote')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" maxlength="' + MARK_MAX + '" data-po-hand-note placeholder="' + esc(say('poHandNotePh')) + '"></label>'
      + '<button type="button" class="btn" data-po="poHandMark">' + esc(say('poHandMark')) + '</button></div>';
  }
  function inForceHtml(c) {
    var st = c.st, rec = st.record, paper = st.paper;
    if (!paper) return '';
    var out = '<h3 class="pe-claim-h">' + esc(say('poInForce')) + '</h3><div class="pe-claim-facts">';
    out += insurerFactHtml(c);
    out += text(paper.number) ? factHtml(say('poNumber'), esc(text(paper.number)), false) : notRecorded(say('poNumber'));
    var period = periodWords(rec ? rec.start : null, paper.expiry);
    out += period ? factHtml(say('poPeriodH'), esc(period), false) : notRecorded(say('poPeriodH'));
    out += rupeeFact(say('poPremium'), rec ? rec.premium : null);
    out += rupeeFact(say('poIdv'), rec ? rec.idv : null);
    out += rec ? factHtml(say('poCover'), esc(say(COVER_WORD[rec.cover] || 'poCoverNK')), false) : notRecorded(say('poCover'));
    out += docFactHtml(c);
    // Who and when are the server's: "Not recorded" until the record has been pulled back (contract 4.1.1).
    out += rec && rec.enteredBy ? factHtml(say('poEnteredBy'), esc(say('poByOn', { name: nameOf(rec.enteredBy, c.d.users), date: momentWords(rec.enteredAt) })), false)
      : notRecorded(say('poEnteredBy'));
    out += '</div>';
    if (!rec) out += '<p class="pe-claim-src">' + esc(say('poPaperOnly')) + '</p>';
    if (st.missing.length && st.state !== 'offroad') {
      var words = { insurer: 'poMissIns', document: 'poMissDoc', premium: 'poMissPrem' };
      out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>'
        + esc(say('poMissing', { list: st.missing.map(function (m) { return say(words[m]); }).join(', ') })) + '</span></p>';
    }
    return out + '<button type="button" class="btn btn-quiet" data-po="poCorrect">' + draw('edit', SMALL) + ' ' + esc(say('poCorrect')) + '</button>';
  }
  function earlierRowHtml(c, e) {
    var ins = e.number ? claim().insurerFor(c.d.garage, e.number) : null;
    var t = e.number ? e.number + (ins ? ' · ' + text(ins.name) : '') : say('poNoNumber');
    var sub = periodWords(e.start, e.expiry) + (e.removed ? ' · ' + say('poRemoved') : '');
    var open = openDocHtml(e.doc, 'poOpen', docWhat(e.number, e.start, e.expiry));
    return '<div class="v2row" data-po-earlier><span class="lead pe-claim-dim">' + draw('doc', MARK) + '</span><div class="txt"><div class="t">' + esc(t)
      + '</div><div class="sub">' + esc(sub) + '</div></div>' + (open ? '<div class="act">' + open + '</div>' : '') + '</div>';
  }
  function earlierHtml(c) {
    var list = Rules.earlierOf(c.d.bus, c.d.records, c.st), shown = Math.min(list.length, c.earlier), out = '', i;
    if (!list.length) return '';
    for (i = 0; i < shown; i++) out += earlierRowHtml(c, list[i]);
    var left = list.length - shown;
    if (left > 0) out += '<button type="button" class="btn" data-po="poMore">' + esc(say('poMore', { n: Math.min(left, EARLIER_PAGE) })) + '</button>';
    return '<h3 class="pe-claim-h">' + esc(say('poEarlier')) + '</h3><div data-po-region="earlier">' + out + '</div>';
  }
  function offRegionHtml(c) {
    var inner;
    if (c.st.state === 'offroad') inner = '<button type="button" class="btn" data-po="poBackOn">' + esc(say('poBackOn')) + '</button>';
    else if (c.offOpen) inner = offPanelHtml({ walk: false });
    else inner = '<button type="button" class="btn btn-quiet" data-po="poOffBtn">' + esc(say('poOffBtn')) + '</button>';
    return '<div data-po-region="off">' + inner + '</div>';
  }
  function policyHtml(c) {
    var st = c.st, out = '<div class="v2form" data-sheet="policy" data-bus="' + esc(c.busId) + '">' + stateLineHtml(c);
    if (st.oldAppDates && st.record && st.paper && st.state !== 'offroad') {
      out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('poOldAppWhy', { paperDate: dayWords(st.paper.expiry), recordDate: dayWords(st.record.expiry) }))
        + '</span></p><button type="button" class="btn" data-po="poOldAppFix">' + esc(say('poOldAppFix')) + '</button>';
    }
    out += handHtml(c);
    if (st.state === 'none') out += '<button type="button" class="btn btn-primary" data-po="poAdd">' + esc(say('poAdd')) + '</button>';
    else if (st.state !== 'offroad') out += '<button type="button" class="btn btn-primary" data-po="poRenew">' + esc(say('poRenew')) + '</button>';
    out += inForceHtml(c) + earlierHtml(c) + offRegionHtml(c);
    return out + '</div>';
  }

  /* THE PDF'S SHEET. Through V2.openSheet, the one sheet mechanism the photo viewer also uses, so its Close button, Esc,
   * focus trap and the focus given back are overlay.js's, and it replaces the sheet it was opened from as a photo does.
   * The words first (the title, then which policy), then the PDF in an iframe that sends no referrer; Chrome 109 draws a
   * PDF in a frame. Focus is left where overlay.js puts it (the Close button), never in the frame, where Esc would go to
   * the PDF viewer and not to the sheet. Only an upload's own address is framed: never bytes, never another scheme. */
  function pdfSheet(c, url, what) {
    var V = overlay();
    if (!c || !hostedUrl(url) || !isPdf(url) || !V || typeof V.openSheet !== 'function') return null;
    var v = { busId: c.busId, kind: 'policydoc', d: c.d, st: c.st, earlier: EARLIER_PAGE, offOpen: false, fade: false, attach: null, link: null };
    var html = '<div class="v2form" data-sheet="policydoc" data-bus="' + esc(c.busId) + '">'
      + (text(what) ? '<p class="pe-claim-fact">' + esc(text(what)) + '</p>' : '')
      + '<iframe class="po-pdf" src="' + esc(String(url).split('#')[0] + PDF_VIEW) + '" title="' + esc(say('poDoc')) + '" referrerpolicy="no-referrer"></iframe>'
      + '<button type="button" class="btn btn-quiet" data-po="poBackToPolicy">' + esc(say('poBackToPolicy')) + '</button></div>';
    return show(v, say('poDocViewTitle', { reg: regOf(c.d.bus) }), html, null);
  }

  function sheetCtx(d, busId, kind) {
    return { busId: busId, kind: kind, d: d, st: stateOf(d.bus, d.records, now(), d.garage, d.act), earlier: EARLIER_PAGE, offOpen: false, fade: false, attach: null, link: null };
  }
  function bodyOf(c) { return c && c.dlg && c.dlg.querySelector ? c.dlg.querySelector('.ov-body') : null; }
  function focusIn(c, sel) {
    var el = c && c.dlg && c.dlg.querySelector ? c.dlg.querySelector(sel) : null;
    if (el && typeof el.focus === 'function') { try { el.focus(); } catch (e) { /* not focusable now */ } }
  }
  // The state line's one fade (UI 8): drawn without data-mounted, then given it two frames later.
  function mountState(c) {
    if (!c.fade) return;
    var el = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-po-state]') : null;
    if (!el) return;
    var t = root.requestAnimationFrame || function (fn) { return root.setTimeout(fn, 16); };
    t(function () { t(function () { if (el.setAttribute) el.setAttribute('data-mounted', ''); }); });
  }
  function show(c, title, html, focusSel) {
    var V = overlay();
    if (cur && cur.unwire) cur.unwire();
    var dlg = V.openSheet(title, html, { onClose: function () { if (cur === c) { if (c.unwire) c.unwire(); cur = null; } } });
    c.dlg = dlg;
    cur = c;
    c.unwire = formWire(dlg, hooks(c));
    mountState(c);
    if (focusSel) focusIn(c, focusSel);
    return dlg;
  }
  // The policy sheet drawn again in place from the device, after a mark or a link: the sheet stays, the focus goes back
  // to the region that changed (UI 8).
  function redraw(c, focusSel) {
    return load(c.busId).then(function (d) {
      if (cur !== c || !d.bus) return;
      c.d = d;
      c.st = stateOf(d.bus, d.records, now(), d.garage, d.act);
      var b = bodyOf(c);
      if (b) b.innerHTML = policyHtml(c);
      mountState(c);
      if (focusSel) focusIn(c, focusSel);
    });
  }
  function busyBtn(el, word) {
    if (!el) return;
    el.setAttribute('data-busy', 'true'); el.setAttribute('aria-disabled', 'true');
    if (word) el.textContent = say(word);
  }
  function freeBtn(el, word) {
    if (!el) return;
    el.removeAttribute('data-busy'); el.removeAttribute('aria-disabled');
    if (word) el.textContent = say(word);
  }

  function hooks(c) {
    return {
      garage: c.d.garage, buses: c.d.buses, now: now,
      onSubmit: function (vals, btn) { submit(c, vals, btn); },
      onOff: function (reason, other, btn) {
        busyBtn(btn, 'poSaving');
        markOff(c.busId, reason, other).then(function () { c.offOpen = false; c.fade = true; return redraw(c, '[data-po-state]'); },
          function () { freeBtn(btn, 'poOffSave'); toast(say('poNotSaved'), 'bad'); });
      },
      onOffCancel: function () { c.offOpen = false; redraw(c, '[data-po="poOffBtn"]'); },
      onLink: function (insId, el) { linkHere(c, insId, el); },
      onAttach: function (file) { attachHere(c, file); },
      onAct: function (act, el) { if (has(ACTS, act)) ACTS[act](c, el); }
    };
  }
  var ACTS = {
    poRenew: function (c) { renew(c.busId); },
    poAdd: function (c) { add(c.busId); },
    poCorrect: function (c) { correct(c.busId); },
    poOldAppFix: function (c) { correct(c.busId, { expiry: c.st.paper ? dayOf(c.st.paper.expiry) : null }); },
    poBackToPolicy: function (c) { open(c.busId); },
    poPdfOpen: function (c, el) { pdfSheet(c, el.getAttribute('data-po-pdf'), el.getAttribute('data-po-what')); },
    poMore: function (c) {
      var at = c.earlier;
      c.earlier += EARLIER_PAGE;
      redraw(c, null).then(function () {
        var rows = c.dlg && c.dlg.querySelectorAll ? c.dlg.querySelectorAll('[data-po-earlier]') : [];
        if (rows[at] && rows[at].setAttribute) { rows[at].setAttribute('tabindex', '-1'); if (rows[at].focus) rows[at].focus(); }
      });
    },
    poOffBtn: function (c) { c.offOpen = true; redraw(c, '[data-po-off="reason"]'); },
    poHandMark: function (c, el) {
      var box = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-po-hand-note]') : null;
      busyBtn(el, 'poSaving');
      markInHand(c.busId, box ? box.value : '').then(function () { c.fade = true; return redraw(c, '[data-po-region="hand"] [data-po]'); },
        function () { freeBtn(el, 'poHandMark'); toast(say('poNotSaved'), 'bad'); });
    },
    poHandClear: function (c, el) {
      busyBtn(el, 'poSaving');
      clearInHand(c.busId).then(function () { c.fade = true; return redraw(c, '[data-po-hand-note]'); },
        function () { freeBtn(el, 'poHandClear'); toast(say('poNotSaved'), 'bad'); });
    },
    poBackOn: function (c, el) {
      busyBtn(el, 'poSaving');
      backOn(c.busId).then(function () {
        toast(say('poBackOnDone', { reg: regOf(c.d.bus) }), 'ok');
        c.fade = true;
        return redraw(c, '[data-po-state]');
      }, function () { freeBtn(el, 'poBackOn'); toast(say('poNotSaved'), 'bad'); });
    }
  };
  // The insurer chosen in place on the policy sheet (UI 4.1 part 5): the link written as the claim sheet writes it.
  function linkHere(c, insId, el) {
    var number = text(c.st.paper && c.st.paper.number);
    if (!insId || !number || offline()) return;
    if (el) el.setAttribute('disabled', '');
    c.link = 'saving';
    var cap = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-po-linkcap]') : null;
    if (cap) cap.textContent = say('poSaving');
    Rules.linkInsurer(number, insId).then(function (ok) {
      if (!ok) { c.link = null; if (el) el.removeAttribute('disabled'); toast(say('poNotSaved'), 'bad'); return; }
      c.link = 'kept';
      redraw(c, '[data-po-state]');
    });
  }
  function attachHere(c, file) {
    takeDoc(file, { onState: function (doc) {
      if (cur !== c) return;
      c.attach = doc;
      var reg = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-po-region="doc"]') : null;
      if (reg && reg.outerHTML !== undefined && reg.parentNode && reg.insertAdjacentHTML) { reg.insertAdjacentHTML('afterend', docFactHtml(c)); reg.parentNode.removeChild(reg); }
    } }).then(function (doc) {
      if (!doc || cur !== c) return;
      if (!usable(doc)) return;       // too large, or not read: said on the sheet already
      attachDoc(c.busId, doc).then(function () { c.attach = null; c.fade = true; return redraw(c, '[data-po-region="doc"]'); },
        function () { c.attach = { state: 'failed' }; redraw(c, '[data-po-region="doc"]'); });
    });
  }
  function submit(c, vals, btn) {
    var word = btn ? btn.getAttribute('data-po') : null;
    busyBtn(btn, 'poSaving');
    var mode = c.kind === 'renew' ? 'renew' : (c.kind === 'correctpolicy' ? 'correct' : 'add');
    save({ mode: mode, busId: c.busId, vals: vals }).then(function (r) {
      if (!r.ok) {
        freeBtn(btn, word);
        if (r.reason && r.reason.id !== 'poNotSaved' && btn && btn.closest) {
          var form = btn.closest('[data-po-form]');
          if (form) refreshForm(form, hooks(c));
        } else toast(say('poNotSaved'), 'bad');
        return;
      }
      var reg = regOf(c.d.bus);
      if (mode === 'correct') toast(say('poCorrected'), 'ok');
      else toast(say('poRenewed', { reg: reg, date: dayWords(vals.expiry) }), 'ok');
      open(c.busId, { fade: true });
    });
  }

  function open(busId, o) {
    register();
    if (!busId || !can('insurance')) return Promise.resolve(null);
    var V = overlay();
    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);
    return load(busId).then(function (d) {
      if (!d.bus) return null;
      var c = sheetCtx(d, busId, 'policy');
      c.fade = !!(o && o.fade);
      return show(c, say('poSheetTitle', { reg: regOf(d.bus) }), policyHtml(c), o && o.fade ? '.ov-title' : null);
    });
  }
  // Renew, Add and Correct: the one form in a sheet that replaces the policy sheet (UI 4.2, 4.3, 4.4).
  function formSheet(busId, kind, preset) {
    register();
    if (!busId || !can('insurance')) return Promise.resolve(null);
    var V = overlay();
    if (!V || typeof V.openSheet !== 'function') return Promise.resolve(null);
    return load(busId).then(function (d) {
      if (!d.bus) return null;
      var c = sheetCtx(d, busId, kind), st = c.st;
      var mode = kind === 'renew' ? 'renew' : (kind === 'correctpolicy' ? 'correct' : 'add');
      // Nothing in force to renew or correct is an Add (the sheet's main act says the same, UI 4.1 part 4).
      if ((mode === 'renew' || mode === 'correct') && !st.paper) { mode = 'add'; kind = c.kind = 'addpolicy'; }
      var online = !offline(), vals = valuesFor(mode, st, d.garage, online, preset);
      var back = '<button type="button" class="btn btn-quiet" data-po="poBackToPolicy">' + esc(say('poBackToPolicy')) + '</button>';
      var html = '<div data-sheet="' + kind + '" data-bus="' + esc(busId) + '">'
        + formHtml({ mode: mode, bus: d.bus, st: st, garage: d.garage, online: online, values: vals, now: now(), buses: d.buses, more: back }) + '</div>';
      var title = say(mode === 'renew' ? 'poRenewTitle' : (mode === 'correct' ? 'poCorrectTitle' : 'poAddTitle'), { reg: regOf(d.bus) });
      // Focus (UI 4.2, 8): the number when an insurer is filled, else the insurer; Add and Correct start on the number.
      var focus = mode === 'renew' && !vals.insurer && online ? '[data-po-f="insurer"]' : '[data-po-f="number"]';
      return show(c, title, html, focus);
    });
  }
  function renew(busId) { return formSheet(busId, 'renew'); }
  function add(busId) { return formSheet(busId, 'addpolicy'); }
  function correct(busId, preset) { return formSheet(busId, 'correctpolicy', preset); }

  register();

  var api = {
    SOON_DAYS: Rules.SOON_DAYS, URGENT_DAYS: Rules.URGENT_DAYS, SAFETY_DAYS: Rules.SAFETY_DAYS, DOC_MAX_MB: Rules.DOC_MAX_MB, STORE: Rules.STORE,
    idOf: Rules.idOf, offId: Rules.offId, handId: Rules.handId, docOf: Rules.docOf, say: say,
    stateOf: stateOf, listOf: Rules.listOf, walkList: Rules.walkList, attentionItems: Rules.attentionItems, renewDates: Rules.renewDates,
    active: Rules.active, refreshActive: refreshActive,
    badgeHtml: badgeHtml, stateSentence: stateSentence, docTile: docTile, isPdf: isPdf,
    formHtml: formHtml, formVals: formVals, formReason: formReason, formWarnings: formWarnings,
    // Beyond slices 2.2: the form's own listeners and the document's one path, so the walk (IN3) does not write either
    // a second time.
    formWire: formWire, takeDoc: takeDoc,
    save: save, markOff: markOff, backOn: backOn, markInHand: markInHand, clearInHand: clearInHand, offPanelHtml: offPanelHtml,
    open: open, renew: renew, add: add, correct: correct,
    _cur: function () { return cur; },
    _reset: function () { if (cur && cur.unwire) cur.unwire(); cur = null; Rules._reset(); }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Policy = api;
})(typeof window !== 'undefined' ? window : this);
