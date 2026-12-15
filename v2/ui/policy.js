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
 * ONE RULE, ONE PLACE (UI 0; frontend slices 0.3). No other file reads a field of a `policies` record: the register,
 * the walk, the bus page and Attention ask here. So a later change to the record (contract 12) lands in this file.
 *
 * DATES CHANGE FORM IN ONE PLACE (frontend slices S9). A policy record keeps its days as 'YYYY-MM-DD' local days; the
 * bus's paper keeps round 9's expiry as the ms of local midnight (a seeded paper may hold 'YYYY-MM-DD'). dayOf() turns
 * either into the local day and msOf() turns a day back into round 9's ms. Nothing else here converts, so a day is
 * never read through toISOString(), which in Asia/Kolkata is the day before for every local midnight.
 *
 * WHY A ui/ FILE: the policy sheet is reached from Policies, from Attention through Policies and from a bus's page, so
 * it is a sheet and not a screen (the reasoning claims.js gives for itself). Its controls are `data-po`, never
 * `data-act`, so no screen's delegated handler mistakes one for its own, and its listeners live on the element they
 * serve (the dialog, or the walk's form), so nothing outlives what it was drawn for.
 */
(function (root) {
  'use strict';

  /* contract 12.1 and UI 0: the constants beside the rule, nowhere else. DOC_MAX_MB is on the FILE: /upload's 4 MiB
   * is on the request body, which carries the file in base64 (4 bytes per 3), so 3 MB is the most that gets through. */
  var SOON_DAYS = 45;
  var URGENT_DAYS = 15;
  var SAFETY_DAYS = 60;
  var DOC_MAX_MB = 3;
  var STORE = 'policies';             // the ONE place the store's name is spelled (contract 4.1)
  var MB = 1000000;
  var DAY = 86400000;
  var NUMBER_MAX = 60, MARK_MAX = 120, RUPEES_MAX = 100000000;   // contract 6.1: the server's own limits
  var ODD_SHORT = 28, ODD_LONG = 400;                            // UI 12.11: a period outside this warns
  var EARLIER_PAGE = 10;
  var PAPER_SIDE = 1400;              // a document photo, made small as the paper sheet makes one (buses.js)
  var PAPER_WORD = 'bsPaperIns';      // round 9's label id for the Insurance paper (Buses.paperDocsSaved's `word`)
  var INS_NK = '_nk', INS_NEW = '_new';   // the insurer select's two values that are not an insurer id
  var ACTIVE_KEY = 'insActive';       // this device's own row in `meta`: the last answer on which buses are in service
  var ACTIVE_EVERY = 600000;          // asked at most once in ten minutes (owner answers 1)
  var ACTIVE_AGAIN = 60000;           // a try that never reached the server is not an ask: again after a minute
  /* Asked of Chrome's PDF viewer in the frame: no toolbar, so no download or print button (a request to the viewer, not
   * a lock: what guards the file is that its address is never drawn as a link or as text). Never sent to the server. */
  var PDF_VIEW = '#toolbar=0&navpanes=0';
  var OFF_REASONS = ['sold', 'scrapped', 'duplicate', 'notours', 'other'];
  var OFF_WORD = { sold: 'poOffSold', scrapped: 'poOffScrap', duplicate: 'poOffDup', notours: 'poOffNotOurs', other: 'poOffOther' };
  var COVER_WORD = { comp: 'poCoverComp', tp: 'poCoverTP' };
  // The server's stamps (contract 4.1.1): drawn from the pulled record, never written from here.
  var SERVER_ONLY = ['numberKey', 'enteredBy', 'enteredAt', 'changedBy', 'changedAt', 'by', 'at'];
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

  /* ====================================================================== *
   * DATES: the one place a day changes form (frontend slices S9)
   * ====================================================================== */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isDay(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    var y = Number(v.slice(0, 4)), m = Number(v.slice(5, 7)) - 1, d = Number(v.slice(8, 10));
    var t = new Date(Date.UTC(y, m, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m && t.getUTCDate() === d;
  }
  function utcDay(t) { return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()); }
  /* A paper's expiry (round 9's local-midnight ms, or a seeded 'YYYY-MM-DD') or a moment, as the LOCAL day it falls on.
   * A day string is taken as it is written: parsed, it would be UTC midnight, the day before west of Greenwich. */
  function dayOf(v) {
    if (num(v)) { var d = new Date(v); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) { var s = v.slice(0, 10); return isDay(s) ? s : null; }
    return null;
  }
  // A local day as round 9 keeps a paper's expiry: the ms of its local midnight (buses.js savePaper).
  function msOf(day) {
    if (!isDay(day)) return null;
    return new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))).getTime();
  }
  // Days counted on the calendar, so a clock change or the hour of the reading never moves a day.
  function dayNum(day) { return Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10))) / DAY; }
  function daysBetween(a, b) { return dayNum(b) - dayNum(a); }
  function addDays(day, n) { return utcDay(new Date((dayNum(day) + n) * DAY)); }

  /* Renew (UI 4.2): starts the day after the old one ran out, and runs out a year after that, less a day.
   * 15 Mar 2026 -> 16 Mar 2026 to 15 Mar 2027. A 29 Feb start runs to 28 Feb. */
  function renewDates(oldExpiry) {
    var old = dayOf(oldExpiry);
    if (!old) return null;
    var start = addDays(old, 1);
    var t = new Date(Date.UTC(Number(start.slice(0, 4)) + 1, Number(start.slice(5, 7)) - 1, Number(start.slice(8, 10)) - 1));
    return { start: start, expiry: utcDay(t) };
  }

  function locale() { var W = root.W; return W && typeof W.lang === 'function' && W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function dayWords(day) {
    var t = msOf(dayOf(day));
    if (t === null) return '';
    try { return new Date(t).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return dayOf(day); }
  }
  function momentWords(ms) { return num(ms) ? dayWords(dayOf(ms)) : ''; }

  /* ====================================================================== *
   * THE RULES (pure: rows and `now` in, no DB, no S.cache, no clock)
   * ====================================================================== */

  function claim() {
    var C = root.Claim;
    if (!C || typeof C.paperInForce !== 'function') throw new Error('policy.js needs ui/claims.js loaded before it');
    return C;
  }
  function idOf(busId, expiry) { var d = dayOf(expiry); return d ? 'po-' + busId + '-' + d : null; }
  function offId(busId) { return 'off-' + busId; }
  function handId(busId) { return 'hand-' + busId; }

  function isPdf(v) {
    var s = String(v == null ? '' : v).replace(/^\s+|\s+$/g, '').toLowerCase();
    if (s === 'pdf' || s === 'application/pdf') return true;
    if (s.indexOf('data:application/pdf') === 0) return true;
    return /\.pdf$/.test(s.split(/[?#]/)[0]);
  }
  /* The policy's document: the one on its record, picture or PDF (owner answers 3). The field is still called `pdf`, the
   * name the server and sync.js know it by; what is in it says which it is. A picture on the paper is only ever READ, and
   * only when the record has nothing: the old app can still put one there, and nothing here does. */
  function docOf(record, paper) {
    var url = record && Array.isArray(record.pdf) && typeof record.pdf[0] === 'string' ? text(record.pdf[0]) : '';
    if (!url) url = paper ? text(paper.photo) : '';
    return url ? { url: url, type: isPdf(url) ? 'pdf' : 'image' } : null;
  }
  function refusedHere(record) {
    var r = record && record._refusedHere;
    return !!(r && Array.isArray(r.pdf) && r.pdf.length);
  }
  /* A document whose bytes are still on this device is "sending" until the queue swaps its link in, unless refused.
   * Refused, it is 'failed'; refused as too large (the server's 413: a PDF is never made smaller, a picture already was
   * and is still too large) it is 'big', said as the device's own size check says it. */
  function refusalOf(doc, record) {
    var S = root.Sync, why = '';
    if (S && typeof S.photoRefused === 'function') { try { why = String(S.photoRefused(doc.url) || ''); } catch (e) { why = ''; } }
    return why || (refusedHere(record) ? 'refused' : '');
  }
  function docStateOf(doc, record) {
    if (!doc) return 'none';
    if (String(doc.url).slice(0, 5) !== 'data:') return 'sent';
    var why = refusalOf(doc, record);
    return why === 'toobig' ? 'big' : (why ? 'failed' : 'sending');
  }
  function keyOf(rec) { return text(rec.numberKey) || claim().policyKey(rec.number); }
  function stampAt(r) { return num(r.at) ? r.at : (num(r.updatedAt) ? r.updatedAt : null); }

  /* IN SERVICE (owner answers 1): a bus seen by GPS, on a redBus assignment or at a fuel fill in the last 30 days. The
   * server works it out, because the office is not sent the fuel records; the device keeps the last answer (refreshActive)
   * and the rules read it as they read every other row, so they stay pure.
   *
   * NO ANSWER YET IS EVERY BUS IN SERVICE: warning about a parked bus costs a look, staying quiet about a running one
   * costs an accident with no policy. An answer naming no bus at all is taken the same way: with about a hundred buses
   * that is a feed that has stopped, not a fleet that has.
   *
   * The registration, in the server's one form (insurance_jobs.canon_reg): read from the START of the name, separators
   * ignored, two-digit district, four-digit number; '' for a name that does not start with one. */
  var REG = /^\s*([A-Za-z]{2})[\W_]*([0-9]{1,2})[\W_]*([A-Za-z]{1,3})[\W_]*([0-9]{1,4})(?![0-9])/;
  function canonReg(name) {
    var m = REG.exec(String(name == null ? '' : name));
    return m ? (m[1] + ('0' + m[2]).slice(-2) + m[3] + ('000' + m[4]).slice(-4)).toUpperCase() : '';
  }
  /* { asOf, ids: {busId: true}, regs: {registration: true} } or null. `regs` are the buses running with no record
   * (busId null). A bus added since is in service by its registration; a second record of a bus that has one is not,
   * so a repeat is not counted twice. */
  function activeFrom(row) {
    var list = row && Array.isArray(row.buses) ? row.buses : [], act = { asOf: row && num(row.asOf) ? row.asOf : null, ids: {}, regs: {} }, n = 0, i;
    for (i = 0; i < list.length; i++) {
      var e = list[i], reg = e ? canonReg(e.reg) : '';
      if (e && e.busId) { act.ids[e.busId] = true; n++; }
      else if (reg) { act.regs[reg] = true; n++; }
    }
    return n ? act : null;
  }
  function cached(store) { return (root.S && root.S.cache && root.S.cache[store]) || []; }
  // The last answer this device holds, from the rows given (or the page's own), or null when it never had one.
  function active(read) {
    var meta = (typeof read === 'function' ? read : cached)('meta') || [], i;
    for (i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === ACTIVE_KEY) return activeFrom(meta[i]);
    return null;
  }
  function inService(bus, act) { return !act || has(act.ids, bus && bus.id) || has(act.regs, canonReg(bus && bus.regNo)); }

  /* THE STATE OF ONE BUS: contract 4.1.6, steps 1 to 5, in that order and nothing else.
   * `records` are this bus's `policies` rows, all three kinds. `days` is whole local days: to the expiry when it is
   * ahead (soon, insured), since it when it has passed (expired); null when there is nothing to count from. A record
   * matches the paper by number (numberKey, the server's; policyKey for a row not pulled back yet), so a record whose
   * paper did not land matches nothing and changes no state: the bus reads as not insured (contract 5.2).
   * `act` is active()'s answer. `notSeen` says the bus is not in service, beside its state and not instead of it: its own
   * sheet still says what its policy is, and whoever counts or warns leaves it out. Off the road is said first. */
  function stateOf(bus, records, now, garage, act) {
    var C = claim(), id = bus && bus.id, list = Array.isArray(records) ? records : [], terms = [], off = null, hand = null, i;
    for (i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || r._deleted || r.busId !== id) continue;
      if (r.kind === 'off' && r.id === offId(id)) off = r;
      else if (r.kind === 'hand' && r.id === handId(id)) hand = r;
      else if (r.kind === 'policy' && String(r.id).indexOf('po-') === 0) terms.push(r);
    }
    var st = { state: 'none', days: null, urgent: false, paper: null, record: null, insurer: null, inHand: null, offroad: null,
               detailsMissing: false, missing: [], oldAppDates: false, docState: 'none', doc: null, notSeen: false };
    if (hand && hand.on === true) st.inHand = { by: hand.by || null, at: stampAt(hand), note: text(hand.note) };
    var paper = bus ? C.paperInForce(bus) : null, pday = null;
    if (paper) {
      st.paper = paper;
      pday = dayOf(paper.expiry);
      var key = C.policyKey(paper.number), exact = null, latest = null;
      for (i = 0; key && i < terms.length; i++) {
        if (keyOf(terms[i]) !== key) continue;
        if (pday && terms[i].expiry === pday) { exact = terms[i]; break; }
        if (!latest || String(terms[i].expiry) > String(latest.expiry)) latest = terms[i];
      }
      // Step 3: the paper wins on number and dates (UX 0(c)); a record that disagrees on the day is said, not used.
      if (exact) st.record = exact;
      else if (latest) { st.record = latest; st.oldAppDates = true; }
      var ins = garage ? C.insurerFor(garage, paper.number) : null;
      st.insurer = ins ? { id: ins.id, name: text(ins.name) } : null;
      st.doc = docOf(st.record, paper);
      st.docState = docStateOf(st.doc, st.record);
    }
    if (off && off.on === true) {
      st.state = 'offroad';
      st.offroad = { reason: off.reason || null, otherWhy: text(off.otherWhy), by: off.by || null, at: stampAt(off) };
      return st;
    }
    st.notSeen = !inService(bus, act);
    if (!paper) return st;
    if (!pday) {
      // A paper with no day it runs out is not a policy anybody can rely on (round 9): it is counted with the lapsed.
      st.state = 'expired';
    } else {
      var d = daysBetween(dayOf(now), pday);
      if (d < 0) { st.state = 'expired'; st.days = -d; }
      else if (d <= SOON_DAYS) { st.state = 'soon'; st.days = d; st.urgent = d <= URGENT_DAYS; }
      else { st.state = 'insured'; st.days = d; }
    }
    if (!st.insurer) st.missing.push('insurer');
    // A document the server refused never reaches it: as good as none.
    if (!st.doc || st.docState === 'failed' || st.docState === 'big') st.missing.push('document');
    if (!st.record || !num(st.record.premium)) st.missing.push('premium');
    st.detailsMissing = st.missing.length > 0;
    return st;
  }

  function regOf(bus) { return text(bus && bus.regNo) || String((bus && bus.id) || ''); }
  function byReg(a, b) {
    var x = regOf(a.bus).toUpperCase(), y = regOf(b.bus).toUpperCase();
    return x < y ? -1 : (x > y ? 1 : 0);
  }
  // The rows every reader needs once: live buses, each bus's records, the garage row, which buses are in service.
  function rowsOf(read) {
    var buses = read('buses') || [], recs = read(STORE) || [], meta = read('meta') || [], byBus = {}, live = [], g = null, i;
    for (i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r && !r._deleted && r.busId) (byBus[r.busId] = byBus[r.busId] || []).push(r);
    }
    for (i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') g = meta[i];
    for (i = 0; i < buses.length; i++) if (buses[i] && buses[i].id && !buses[i]._deleted) live.push(buses[i]);
    return { buses: live, byBus: byBus, garage: g, act: active(read) };
  }
  function eachState(r, now) {
    var out = [], i;
    for (i = 0; i < r.buses.length; i++) out.push({ bus: r.buses[i], st: stateOf(r.buses[i], r.byBus[r.buses[i].id] || [], now, r.garage, r.act) });
    return out;
  }
  // The registrations running with no bus record: as the server said it, less any bus added on this device since.
  function unlistedOf(r) {
    var out = [], known = {}, i, k;
    for (i = 0; i < r.buses.length; i++) known[canonReg(r.buses[i].regNo)] = true;
    if (r.act) for (k in r.act.regs) if (has(r.act.regs, k) && !has(known, k)) out.push(k);
    return out.sort();
  }

  var SECTIONS = ['expired', 'none', 'soon', 'insured', 'offroad', 'notseen'];
  /* The register (UI 2.1; owner answers 1): { counts, sections, notSeen, checked, unlisted }. `counts` are the five, of
   * buses in service; a bus not seen in 30 days is in the last section whatever its policy, and in no count but its own
   * (`notSeen`). `checked` is false until this device has had an answer. `unlisted` is unlistedOf's.
   * Expired longest first; soon and insured nearest first; none, off the road and not seen by registration; ties by
   * registration. An expired paper with no day to count from goes after the ones that have one. */
  function listOf(read, now) {
    var r = rowsOf(read), all = eachState(r, now), counts = { expired: 0, none: 0, soon: 0, insured: 0, offroad: 0 }, by = {}, i;
    for (i = 0; i < SECTIONS.length; i++) by[SECTIONS[i]] = [];
    for (i = 0; i < all.length; i++) {
      if (all[i].st.notSeen) { by.notseen.push(all[i]); continue; }
      counts[all[i].st.state]++;
      by[all[i].st.state].push(all[i]);
    }
    var far = function (a, b) {
      var x = a.st.days, y = b.st.days;
      if (x === y) return byReg(a, b);
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    };
    var near = function (a, b) { return a.st.days === b.st.days ? byReg(a, b) : a.st.days - b.st.days; };
    by.expired.sort(far); by.none.sort(byReg); by.soon.sort(near); by.insured.sort(near); by.offroad.sort(byReg); by.notseen.sort(byReg);
    var sections = [];
    for (i = 0; i < SECTIONS.length; i++) if (by[SECTIONS[i]].length) sections.push({ key: SECTIONS[i], rows: by[SECTIONS[i]] });
    return { counts: counts, sections: sections, notSeen: by.notseen.length, checked: !!r.act, unlisted: unlistedOf(r) };
  }
  // The walk's list (UI 3): expired then none, by registration inside each; a bus off the road or not seen is left out.
  function walkList(read, now) {
    var all = eachState(rowsOf(read), now), exp = [], none = [], i;
    for (i = 0; i < all.length; i++) {
      if (all[i].st.notSeen) continue;
      if (all[i].st.state === 'expired') exp.push(all[i]);
      else if (all[i].st.state === 'none') none.push(all[i]);
    }
    exp.sort(byReg); none.sort(byReg);
    return exp.concat(none).map(function (x) { return x.bus.id; });
  }
  /* Attention's insurance items (UI 5.1): one per bus running out in SOON_DAYS (urgent inside URGENT_DAYS) or lapsed
   * no more than SAFETY_DAYS ago, and ONE counted item for every bus with none at all (a) or lapsed longer ago (b).
   * A bus off the road, or not seen in 30 days, gives nothing. Attention words, bands and ranks them. */
  function attentionItems(read, now) {
    var all = eachState(rowsOf(read), now), users = read('users') || [], out = [], a = 0, b = 0, i;
    for (i = 0; i < all.length; i++) {
      var st = all[i].st, bus = all[i].bus, kind = null;
      if (st.notSeen) continue;                    // parked or gone: nothing to warn about
      if (st.state === 'none') { a++; continue; }
      if (st.state === 'expired') {
        if (st.days === null || st.days <= SAFETY_DAYS) kind = 'expired';
        else { b++; continue; }
      } else if (st.state === 'soon') kind = st.urgent ? 'urgent' : 'soon';
      if (!kind) continue;
      var hand = st.inHand ? { name: nameOf(st.inHand.by, users), at: st.inHand.at } : null;
      out.push({ kind: kind, busId: bus.id, reg: regOf(bus), days: st.days, inHand: hand });
    }
    if (a + b > 0) out.push({ kind: 'none', count: a + b, a: a, b: b });
    return out;
  }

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
  function mbOf(bytes) { return (Math.round((num(bytes) ? bytes : 0) / MB * 10) / 10).toFixed(1); }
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

  function rupees(s) {
    var t = String(s == null ? '' : s).replace(/[,\s]/g, '');
    if (!t) return null;
    if (!/^\d+$/.test(t)) return NaN;
    var n = Number(t);
    return n <= RUPEES_MAX ? n : NaN;
  }
  function badRupees(s) { var r = rupees(s); return r !== null && !(r >= 0); }
  function inr(n) {
    var F = root.fmt;
    if (!num(n)) return '';
    return F && typeof F.groupIndian === 'function' ? F.groupIndian(n) : String(Math.round(n));
  }

  /* What the form opens holding, for each mode (UI 3.2, 4.2, 4.3, 4.4). The IDV and the premium of a new term are never
   * pre-filled (owner's answer 6): the old figures are said beside them, not put in them. */
  function valuesFor(mode, st, garage, online, preset) {
    var v = { insurer: '', newInsurer: '', number: '', start: '', expiry: '', premium: '', idv: '', cover: '', doc: null };
    st = st || {};
    var rec = st.record, paper = st.paper;
    if (mode === 'renew' && paper) {
      var rd = renewDates(paper.expiry);
      v.insurer = online && st.insurer ? st.insurer.id : '';
      v.start = rd ? rd.start : '';
      v.expiry = rd ? rd.expiry : '';
      v.cover = rec && COVER_WORD[rec.cover] ? rec.cover : '';
    } else if (mode === 'correct' && paper) {
      v.insurer = online && st.insurer ? st.insurer.id : '';
      v.number = text(paper.number);
      v.start = rec && isDay(rec.start) ? rec.start : '';
      v.expiry = (preset && isDay(preset.expiry)) ? preset.expiry : (dayOf(paper.expiry) || '');
      v.premium = rec && num(rec.premium) ? String(rec.premium) : '';
      v.idv = rec && num(rec.idv) ? String(rec.idv) : '';
      v.cover = rec && COVER_WORD[rec.cover] ? rec.cover : '';
    }
    return v;
  }
  function ctxOf(formEl, o) {
    o = o || {};
    var g = function (k) { return formEl && formEl.getAttribute ? (formEl.getAttribute(k) || '') : ''; };
    return { mode: g('data-po-form'), busId: g('data-po-bus'), oldNumber: g('data-po-old'), garage: o.garage || null,
             buses: o.buses || null, now: typeof o.now === 'function' ? o.now() : o.now };
  }

  /* Save cannot be pressed, and why: the first of UI 3.3's five that applies, with the field it is about. The server
   * refuses the same things (insurance_rules.guard_policy), so a write that leaves here is one it takes. */
  function formReason(vals, ctx) {
    vals = vals || {};
    ctx = ctx || {};
    if (!text(vals.number)) return { id: 'poNeedNumber', field: 'number' };
    if (!isDay(vals.expiry)) return { id: 'poNeedExpiry', field: 'expiry' };
    if (isDay(vals.start) && vals.start > vals.expiry) return { id: 'poStartAfter', field: 'start' };
    if (vals.insurer === INS_NEW) {
      var C = claim(), p = C.insurerProblem({ name: vals.newInsurer }, C.insurersOf(ctx.garage), null);
      if (p) return { id: p.word, field: 'newInsurer' };
    }
    if (badRupees(vals.premium)) return { id: 'poNeedRupees', field: 'premium' };
    if (badRupees(vals.idv)) return { id: 'poNeedRupees', field: 'idv' };
    return null;
  }
  // What is said and does not stop it (UI 3.2, 3.3, 4.2): each { id, vals, field }.
  function formWarnings(vals, ctx) {
    vals = vals || {};
    ctx = ctx || {};
    var C = claim(), out = [], key = C.policyKey(vals.number), i;
    if (key && Array.isArray(ctx.buses)) {
      for (i = 0; i < ctx.buses.length; i++) {
        var b = ctx.buses[i];
        if (!b || b._deleted || b.id === ctx.busId) continue;
        var p = C.paperInForce(b);
        if (p && C.policyKey(p.number) === key) { out.push({ id: 'poSameNumber', vals: { reg: regOf(b) }, field: 'number' }); break; }
      }
    }
    if (ctx.mode === 'renew' && key && C.policyKey(ctx.oldNumber) === key) out.push({ id: 'poSameAsOld', vals: null, field: 'number' });
    if (isDay(vals.expiry)) {
      var today = num(ctx.now) ? dayOf(ctx.now) : null;
      if (today && vals.expiry < today) out.push({ id: 'poPast', vals: null, field: 'expiry' });
      if (isDay(vals.start) && vals.start <= vals.expiry) {
        var n = daysBetween(vals.start, vals.expiry) + 1;
        if (n > ODD_LONG || n < ODD_SHORT) out.push({ id: 'poOddLength', vals: { n: n }, field: 'expiry' });
      }
    }
    return out;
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
  /* An insurer is a name and the address claims are mailed to: the garage's settings, so only who holds those adds one.
   * The office chooses from the list; with none to choose the policy still saves, and says Details missing. */
  function mayAddInsurer() { return can('garageSetup'); }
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
  function inv(reason, field) { return reason && reason.field === field ? ' aria-invalid="true"' : ''; }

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
      + NUMBER_MAX + '" data-po-f="number" value="' + esc(v.number) + '"' + inv(reason, 'number') + '>', '<span data-po-warn="number">' + warnHtml(warns, 'number') + '</span>');
    out += '<div class="po-two">'
      + fieldLabel('poStart', from('start'), '<input class="field" type="date" data-po-f="start" value="' + esc(v.start) + '"' + inv(reason, 'start') + '>')
      + fieldLabel('poExpiry', from('expiry'), '<input class="field" type="date" data-po-f="expiry" value="' + esc(v.expiry) + '"' + inv(reason, 'expiry') + '>',
                   '<span data-po-warn="expiry">' + warnHtml(warns, 'expiry') + '</span>')
      + '</div>';
    out += '<div class="po-two">'
      + fieldLabel('poPremium', '', '<input class="field" type="text" inputmode="numeric" autocomplete="off" data-po-f="premium" value="' + esc(v.premium) + '"' + inv(reason, 'premium') + '>', premWas)
      + fieldLabel('poIdv', '', '<input class="field" type="text" inputmode="numeric" autocomplete="off" data-po-f="idv" value="' + esc(v.idv) + '"' + inv(reason, 'idv') + '>', idvWas)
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

  /* ---------- the document, chosen (UI 3.2 part 6; contract 8) ---------- *
   * A picture is made small (1,400 px) and a PDF is taken as it is, after the size check on the device (DOC_MAX_MB, final:
   * a PDF is never made smaller); then both go the same way. Sent at once; its link, or while it cannot go its bytes for
   * the queue, goes on the policy record's `pdf` and nowhere else (owner answers 3: the paper is sent to every login, the
   * record to the three that keep policies). Nothing is shown as attached before the upload answers.
   * o: { onState(doc) } is told each state as it changes. Resolves the doc: { type, name, size, data, url, state, mb,
   * pending }, state one of big, unread, local, sending, sent. `pending` resolves to the link or ''. */
  function readFile(file) {
    return new Promise(function (resolve) {
      try {
        var fr = new root.FileReader();
        fr.onload = function () { resolve(String(fr.result || '')); };
        fr.onerror = function () { resolve(''); };
        fr.readAsDataURL(file);
      } catch (e) { resolve(''); }
    });
  }
  function hostedUrl(u) { return !!u && /^https?:|^\/uploads\//.test(String(u)); }
  function uploadError() { var S = sync(); try { return S && typeof S.uploadError === 'function' ? String(S.uploadError() || '') : ''; } catch (e) { return ''; } }
  function sendDoc(doc, tell) {
    var S = sync();
    if (offline() || !S || typeof S.uploadPhoto !== 'function') {
      doc.state = 'local';            // it waits in the queue (contract 8), a picture as a PDF does
      doc.pending = Promise.resolve('');
      tell(doc);
      return Promise.resolve(doc);
    }
    doc.state = 'sending';
    doc.pending = Promise.resolve().then(function () { return S.uploadPhoto(doc.data); }).then(function (u) {
      return hostedUrl(u) ? String(u) : '';
    }, function () { return ''; });
    tell(doc);
    return doc.pending.then(function (url) {
      if (url) { doc.url = url; doc.state = 'sent'; }
      else {
        var why = uploadError();
        // A 413 is final: the server's own size refusal, said as the device's would be (UI 3.2). Any other failure (no
        // signal, storage down, a lapsed session) leaves it to the queue, which tries again by itself.
        if (why === 'toobig') { doc.state = 'big'; doc.mb = mbOf(doc.size); }
        else doc.state = 'local';
      }
      tell(doc);
      return doc;
    });
  }
  // A document a save can carry: not one refused for its size, not one that could not be read.
  function usable(doc) { return !!doc && doc.state !== 'big' && doc.state !== 'unread' && !!(doc.url || doc.data); }
  function takeDoc(file, o) {
    var tell = o && typeof o.onState === 'function' ? o.onState : function () {};
    if (!file) return Promise.resolve(null);
    var pdf = isPdf(file.type) || isPdf(file.name);
    var doc = { type: pdf ? 'pdf' : 'image', name: text(file.name), size: num(file.size) ? file.size : 0, data: '', url: '', state: 'reading', mb: '' };
    if (pdf && doc.size > DOC_MAX_MB * MB) {
      doc.state = 'big'; doc.mb = mbOf(doc.size);
      tell(doc);
      return Promise.resolve(doc);
    }
    tell(doc);
    var V = root.V2;
    var read = pdf ? readFile(file) : (V && typeof V.shrinkPhoto === 'function' ? V.shrinkPhoto(file, PAPER_SIDE) : Promise.resolve(''));
    return Promise.resolve(read).then(function (data) {
      if (!data) { doc.state = 'unread'; tell(doc); return doc; }
      doc.data = data;
      if (!pdf) doc.size = Math.round(data.length * 3 / 4);
      return sendDoc(doc, tell);
    });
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
      if (reason && fields[i].getAttribute('data-po-f') === reason.field) fields[i].setAttribute('aria-invalid', 'true');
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
    if (OFF_REASONS.indexOf(reason) < 0) return 'poOffNeed';
    if (reason === 'other' && (!text(other) || text(other).length > MARK_MAX)) return 'poOffOtherWhy';
    return null;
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
   * THE PAGE'S OWN READS -- resolved at call time, absent-safe
   * ====================================================================== */
  function db() { return root.DB || null; }
  function sync() { return root.Sync || null; }
  function overlay() { return root.V2 || null; }
  function me() { return (root.S && root.S.user) || null; }
  function can(cap) {
    var C = root.Caps, u = me();
    return !!(C && typeof C.can === 'function' && u && C.can(u.role, cap));
  }
  function offline() {
    var s = sync(), i = {};
    try { i = s && s.info ? s.info() : {}; } catch (e) { i = {}; }
    return !!(i.status === 'offline' || (root.navigator && root.navigator.onLine === false));
  }
  function now() { var s = sync(); try { return s && s.now ? s.now() : Date.now(); } catch (e) { return Date.now(); } }
  function get(store, id) {
    var D = db();
    if (!D || typeof D.get !== 'function' || id == null || id === '') return Promise.resolve(null);
    return Promise.resolve(D.get(store, id)).then(function (r) { return r && !r._deleted ? r : null; }, function () { return null; });
  }
  function all(store) {
    var D = db();
    if (!D || typeof D.all !== 'function') return Promise.resolve([]);
    return Promise.resolve(D.all(store)).then(function (r) { return r || []; }, function () { return []; });
  }
  function toast(t, kind) { var V = overlay(); if (V && typeof V.toast === 'function') V.toast(t, { kind: kind }); }
  function kick() { var S = sync(); if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } } }
  function nameOf(id, users) {
    var u = me();
    if (!id) return u ? text(u.name) : '';
    if (u && u.id === id) return text(u.name) || String(id);
    var list = users || (root.S && root.S.cache && root.S.cache.users) || [], i;
    for (i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return text(list[i].name) || String(id);
    return String(id);
  }
  function busRecords(records, busId) {
    var out = [], i;
    for (i = 0; i < (records || []).length; i++) if (records[i] && records[i].busId === busId && !records[i]._deleted) out.push(records[i]);
    return out;
  }
  function load(busId) {
    return Promise.all([get('buses', busId), all(STORE), get('meta', 'garage'), all('users'), all('buses'), get('meta', ACTIVE_KEY)]).then(function (r) {
      return { bus: r[0], records: busRecords(r[1], busId), garage: r[2], users: r[3], buses: r[4], act: activeFrom(r[5]) };
    });
  }

  /* ASK WHICH BUSES ARE IN SERVICE (owner answers 1): GET /insurance/active, through Sync.insuranceActive, since sync.js
   * is the one file that asks the server anything. At most once in ten minutes, counted on this page and on the answer
   * held, and only by a holder of `insurance` with a connection.
   *
   * Kept as this device's own row in `meta`, as db.js keeps `seeded`: DB.putRaw puts nothing on the list to send, and of
   * `meta` sync.js sends the garage row alone, so it never leaves the device. It is in the person's own copy, so another
   * login here does not see it, and the write fails if another copy was opened while the answer was on its way (`gen`).
   * Policies and Attention call this as they open. Resolves true when the answer names other buses than the one held, and
   * only then is the screen showing drawn again, by the frame's own redraw. */
  function sameKey(act) { return act ? Object.keys(act.ids).sort().join() + '|' + Object.keys(act.regs).sort().join() : ''; }
  var asked = { by: null, until: 0 };
  function refreshActive() {
    var S = sync(), D = db(), u = me(), t = now();
    if (!can('insurance') || offline() || !S || typeof S.insuranceActive !== 'function' || !D || typeof D.putRaw !== 'function') return Promise.resolve(false);
    // (A wait of more than ten minutes is a clock put back, not a wait.)
    if (asked.by === u.id && t < asked.until && asked.until - t <= ACTIVE_EVERY) return Promise.resolve(false);
    asked = { by: u.id, until: t + ACTIVE_EVERY };
    var mine = asked, gen = typeof D.gen === 'function' ? D.gen() : undefined;
    return get('meta', ACTIVE_KEY).then(function (row) {
      if (row && num(row.at) && Math.abs(t - row.at) < ACTIVE_EVERY) return false;
      return Promise.resolve(S.insuranceActive()).then(function (a) {
        if (a && a.offline) { mine.until = t + ACTIVE_AGAIN; return false; }
        var b = a && a.ok && a.body ? a.body : null;
        var act = activeFrom(b), changed = sameKey(act) !== sameKey(activeFrom(row));
        if (!act || (me() || {}).id !== u.id) return false;     // what was held stays held
        return Promise.resolve(D.putRaw('meta', { key: ACTIVE_KEY, asOf: b.asOf, buses: b.buses, at: t, updatedAt: t }, undefined, gen)).then(function () {
          if (!changed) return false;
          var c = root.Cache;
          return Promise.resolve(c && typeof c.load === 'function' ? c.load(['meta']) : null).then(function () {
            var B = root.Boot;
            if (B && typeof B.redraw === 'function') B.redraw();
            return true;
          });
        });
      });
    }).then(null, function () { return false; });
  }

  /* ====================================================================== *
   * THE WRITES: all on this device, none waits for the network
   * ====================================================================== */

  // A record written from here carries none of the server's stamps (contract 4.1.1, 6).
  function clean(rec) {
    var out = copy(rec), i;
    for (i = 0; i < SERVER_ONLY.length; i++) delete out[SERVER_ONLY[i]];
    return out;
  }
  function samePaperNumber(a, b) { return text(a).toLowerCase() === text(b).toLowerCase(); }
  function insuranceDocs(bus) {
    var docs = bus && Array.isArray(bus.docs) ? bus.docs : [], out = [], i;
    for (i = 0; i < docs.length; i++) if (docs[i] && text(docs[i].type).toLowerCase() === 'insurance') out.push(docs[i]);
    return out;
  }
  function buses() {
    var B = root.Buses;
    if (!B || typeof B.paperDocsSaved !== 'function') throw new Error('policy.js needs screens/buses.js for the paper rule');
    return B;
  }
  /* The document's bytes, while they wait (contract 8): the record carries them, MARKED as this phone's in the same write
   * (Sync.markTaken, before DB.putMany), and only then are they put on the queue. A send between the two never sees
   * unmarked bytes, so it never carries them. */
  function markBytes(rec) {
    var p = Array.isArray(rec.pdf) ? rec.pdf[0] : null, S = sync();
    if (typeof p !== 'string' || p.slice(0, 5) !== 'data:') return null;
    if (S && typeof S.markTaken === 'function') S.markTaken(rec, 'pdf', p);
    return p;
  }
  function queueBytes(id, bytes) {
    var S = sync();
    if (bytes && S && typeof S.queuePhoto === 'function') { try { S.queuePhoto(STORE, id, 'pdf', bytes); } catch (e) { /* on the record, marked */ } }
  }

  /* THE OFFICE'S COPIES (owner answers 2). The office may write the insurance part of a bus and of the garage row and
   * nothing else of either, and it is sent both with fields taken out (`_redacted`). Such a copy is never pushed, but for
   * one marked so: a policy save's, which the server cuts down to that part (insurance_rules.part_write). `_redacted`
   * stays on it: by that the server refuses it from a login that may write the whole record. The mark is set here, kept
   * by a pull that comes before the save has gone (PullApply.insuranceOnTop), and is gone with the server's copy after. */
  function partOf(row) {
    if (row._redacted === true) row._insurancePart = true;
    return row;
  }

  /* THE ONE SAVE (contract 5.2): the walk's Save and next, Add, Renew and Correct. ONE DB.putMany: the bus with its
   * Insurance paper through round 9's rule (Buses.paperDocsSaved), the policy record, on a correction that moved the
   * expiry the old record's tombstone, and on a new term the in-hand mark cleared. Then, online only and with an
   * insurer chosen, the garage row's link for the number (linkAfter). Then a sync turn.
   * o: { mode, busId, vals, now, who }. Resolves { ok, record, paper, reason?, linked }. */
  function save(o) {
    o = o || {};
    var mode = o.mode, busId = o.busId, vals = o.vals || {};
    var t = num(o.now) ? o.now : now(), who = o.who || ((me() || {}).id ? String(me().id) : '');
    var D = db(), C;
    try { C = claim(); } catch (e) { return Promise.resolve({ ok: false, reason: { id: 'poNotSaved' } }); }
    if (!D || typeof D.putMany !== 'function') return Promise.resolve({ ok: false, reason: { id: 'poNotSaved' } });
    var online = !offline();
    return Promise.all([get('buses', busId), all(STORE), get('meta', 'garage')]).then(function (r) {
      var bus = r[0], recs = busRecords(r[1], busId), garage = r[2];
      if (!bus) return { ok: false, reason: { id: 'poNotSaved' } };
      var reason = formReason(vals, { mode: mode, garage: garage });
      if (reason) return { ok: false, reason: reason };
      var st = stateOf(bus, recs, t, garage), correcting = mode === 'correct' && !!st.paper;
      var number = text(vals.number), expiry = vals.expiry, id = idOf(busId, expiry), doc = usable(vals.doc) ? vals.doc : null;
      // The paper keeps the picture the old app may have put on it, and is never given one: the document is the record's.
      var kept = '';
      if (correcting) kept = text(st.paper.photo);
      else {
        var same = insuranceDocs(bus).filter(function (d) { return samePaperNumber(d.number, number); })[0];
        kept = same ? text(same.photo) : '';
      }
      // Renew, the walk and Add write a NEW paper (or move the same number's forward): the old paper is never removed.
      var docs = buses().paperDocsSaved(bus.docs, { word: PAPER_WORD, oldNumber: correcting ? text(st.paper.number) : '',
                                                    had: correcting, number: number, expiry: msOf(expiry), photo: kept, who: who, now: t });
      var nextBus = partOf(copy(bus));
      nextBus.docs = docs;
      // The record. A correction keeps what it does not change; anything else starts from the same term if stored.
      var base = correcting ? (st.record || {}) : (recs.filter(function (x) { return x.id === id && x.kind === 'policy'; })[0] || {});
      var rec = clean(base);
      rec.id = id; rec.kind = 'policy'; rec.busId = busId; rec.number = number;
      rec.start = isDay(vals.start) ? vals.start : null;
      rec.expiry = expiry;
      rec.premium = rupees(vals.premium);
      rec.idv = rupees(vals.idv);
      rec.cover = COVER_WORD[vals.cover] ? vals.cover : null;
      rec.how = mode || null;
      if (mode === 'renew') rec.renews = st.record ? st.record.id : null;
      if (!has(rec, 'renews')) rec.renews = null;
      if (doc) {
        rec.pdf = [doc.url || doc.data];
        delete rec._refusedHere;
      } else if (!Array.isArray(rec.pdf)) rec.pdf = [];
      var entries = [{ store: 'buses', obj: nextBus }];
      var tomb = null;
      if (correcting && st.record && st.record.id !== id) {
        rec.correctedFrom = st.record.id;
        tomb = { id: st.record.id, kind: 'policy', busId: busId, _deleted: true, correctedTo: id };
      } else if (!has(rec, 'correctedFrom')) rec.correctedFrom = null;
      var bytes = markBytes(rec);
      entries.push({ store: STORE, obj: rec });
      // The tombstone after its replacement, in the same write (contract 4.1.3): the outbox holds it until that is sent.
      if (tomb) entries.push({ store: STORE, obj: tomb });
      var hand = recs.filter(function (x) { return x.id === handId(busId) && x.kind === 'hand'; })[0];
      if (mode !== 'correct' && hand && hand.on === true) {
        entries.push({ store: STORE, obj: { id: handId(busId), kind: 'hand', busId: busId, on: false, note: text(hand.note) } });
      }
      return Promise.resolve(D.putMany(entries)).then(function () {
        queueBytes(id, bytes);
        var paper = null, i;
        for (i = 0; i < docs.length; i++) if (docs[i] && !docs[i].removedAt && text(docs[i].type).toLowerCase() === 'insurance' && samePaperNumber(docs[i].number, number)) paper = docs[i];
        return linkAfter(online, vals, number, garage).then(function (linked) {
          kick();
          return { ok: true, record: rec, paper: paper, linked: linked };
        });
      }, function () { return { ok: false, reason: { id: 'poNotSaved' } }; });
    }, function () { return { ok: false, reason: { id: 'poNotSaved' } }; });
  }
  /* The insurer link (contract 5.2): online only, never as a second copy on the record. A new insurer is added to the
   * garage's list by name only; if the list already holds that name by now, the link goes to that one. Written by
   * Claim.writeGarage, the one writer of meta/garage -- but for the office's copy, which writeGarage refuses (its money
   * fields are out): there the link, and nothing else, is changed on the copy as it is (partOf says why that is safe). */
  function linkAfter(online, vals, number, garage) {
    var C = claim(), choice = vals.insurer;
    if (!online || !choice || choice === INS_NK || !text(number)) return Promise.resolve(false);
    if (choice === INS_NEW && !mayAddInsurer()) return Promise.resolve(false);
    var key = C.policyKey(number);
    if (choice !== INS_NEW && garage && garage.policyInsurer && garage.policyInsurer[key] === choice) return Promise.resolve(true);
    return get('meta', 'garage').then(function (g0) {
      if (g0 && g0._redacted === true) {
        var part = partOf(copy(g0)), all1 = copy(g0.policyInsurer && typeof g0.policyInsurer === 'object' ? g0.policyInsurer : {});
        all1[key] = choice;
        part.policyInsurer = all1;
        return db().put('meta', part);
      }
      return C.writeGarage(function (g) {
        var id = choice;
        if (choice === INS_NEW) {
          var list = C.insurersOf(g), name = text(vals.newInsurer), norm = name.replace(/\s+/g, '').toLowerCase(), found = null, i;
          for (i = 0; i < list.length; i++) if (text(list[i].name).replace(/\s+/g, '').toLowerCase() === norm) found = list[i];
          if (found) id = found.id;
          else {
            id = 'ins-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            g.insurers = list.concat([C.insurerRecord({ id: id }, { name: name, email: '', cc: '', hours: '' })]);
          }
        }
        var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
        links[key] = id;
        g.policyInsurer = links;
      });
    }).then(function () { return true; }, function () { return false; });
  }

  /* The two marks (contract 4.1.4, 4.1.5): one record per bus each, cleared by `on: false`, never deleted, never on the
   * bus. Who and when are the server's, so none is written here. */
  function putMark(rec) {
    var D = db();
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    return Promise.resolve(D.put(STORE, rec)).then(function () { kick(); return rec; });
  }
  function markOff(busId, reason, other) {
    var p = offProblem(reason, other);
    if (!busId || p) return Promise.reject(new Error('a reason is needed'));
    return putMark({ id: offId(busId), kind: 'off', busId: busId, on: true, reason: reason, otherWhy: reason === 'other' ? text(other) : null });
  }
  // "Back on the road" keeps the reason as written ("it was marked sold by X"): only `on` changes.
  function backOn(busId) {
    return get(STORE, offId(busId)).then(function (stored) {
      var rec = clean(stored || {});
      rec.id = offId(busId); rec.kind = 'off'; rec.busId = busId; rec.on = false;
      return putMark(rec);
    });
  }
  function markInHand(busId, note) {
    if (!busId) return Promise.reject(new Error('no bus'));
    return putMark({ id: handId(busId), kind: 'hand', busId: busId, on: true, note: text(note).slice(0, MARK_MAX) });
  }
  function clearInHand(busId) {
    return get(STORE, handId(busId)).then(function (stored) {
      return putMark({ id: handId(busId), kind: 'hand', busId: busId, on: false, note: text(stored && stored.note) });
    });
  }

  // There is a record, or one can be made from this paper: what a document needs before it can be attached.
  function canAttach(st) { return !!(st.record || (st.paper && text(st.paper.number) && dayOf(st.paper.expiry))); }
  /* A document attached on the policy sheet (UI 4.1 part 5): onto the record of the policy in force and nothing else,
   * picture or PDF; a record made from the paper if there is none yet. The bus is not written. */
  function attachDoc(busId, doc) {
    var D = db();
    return Promise.all([get('buses', busId), all(STORE), get('meta', 'garage')]).then(function (r) {
      var bus = r[0], recs = busRecords(r[1], busId), st = bus ? stateOf(bus, recs, now(), r[2]) : null;
      if (!st || !st.paper || !D) throw new Error('no policy in force');
      if (!canAttach(st)) throw new Error('no record can be made from this paper');
      var paper = st.paper, rec = st.record ? clean(st.record) : null;
      if (!rec) {
        rec = { id: idOf(busId, paper.expiry), kind: 'policy', busId: busId, number: text(paper.number), start: null, expiry: dayOf(paper.expiry), premium: null, idv: null,
                cover: null, how: 'add', renews: null, correctedFrom: null };
      }
      rec.pdf = [doc.url || doc.data];
      delete rec._refusedHere;
      var bytes = markBytes(rec);
      return Promise.resolve(D.putMany([{ store: STORE, obj: rec }])).then(function () { queueBytes(rec.id, bytes); });
    }).then(function () { kick(); });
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
    else if (st.docState === 'sent') out = openDocHtml(st.doc, 'poDocOpen', docWhat(st.paper && st.paper.number, st.record && st.record.start, st.paper && st.paper.expiry));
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
  /* Earlier policies (UI 4.1 part 6): every Insurance paper on the bus but the one in force, removed ones marked, and
   * every earlier policy record (decision 2 keeps a renewal under the same number as a record of its own, with no paper
   * of its own), each once, newest run-out day first. */
  function earlierOf(c) {
    var C = claim(), st = c.st, recs = c.d.records, docs = insuranceDocs(c.d.bus), out = [], seen = {}, i, j;
    for (i = 0; i < recs.length; i++) {
      var r = recs[i];
      if (r.kind !== 'policy' || r === st.record || r._deleted) continue;
      var p = null;
      for (j = 0; j < docs.length; j++) if (C.policyKey(docs[j].number) === keyOf(r) && dayOf(docs[j].expiry) === r.expiry) p = docs[j];
      if (p === st.paper) continue;
      seen[keyOf(r) + '|' + r.expiry] = true;
      out.push({ number: text(r.number), start: r.start, expiry: r.expiry, removed: !!(p && p.removedAt), doc: docOf(r, p) });
    }
    for (j = 0; j < docs.length; j++) {
      var d = docs[j];
      if (d === st.paper || seen[C.policyKey(d.number) + '|' + dayOf(d.expiry)]) continue;
      out.push({ number: text(d.number), start: null, expiry: dayOf(d.expiry), removed: !!d.removedAt, doc: docOf(null, d) });
    }
    out.sort(function (a, b) { var x = a.expiry || '', y = b.expiry || ''; return x < y ? 1 : (x > y ? -1 : 0); });
    return out;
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
    var list = earlierOf(c), shown = Math.min(list.length, c.earlier), out = '', i;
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
    linkAfter(true, { insurer: insId }, number, null).then(function (ok) {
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
    SOON_DAYS: SOON_DAYS, URGENT_DAYS: URGENT_DAYS, SAFETY_DAYS: SAFETY_DAYS, DOC_MAX_MB: DOC_MAX_MB, STORE: STORE,
    idOf: idOf, offId: offId, handId: handId, docOf: docOf, say: say,
    stateOf: stateOf, listOf: listOf, walkList: walkList, attentionItems: attentionItems, renewDates: renewDates,
    active: active, refreshActive: refreshActive,
    badgeHtml: badgeHtml, stateSentence: stateSentence, docTile: docTile, isPdf: isPdf,
    formHtml: formHtml, formVals: formVals, formReason: formReason, formWarnings: formWarnings,
    // Beyond slices 2.2: the form's own listeners and the document's one path, so the walk (IN3) does not write either
    // a second time.
    formWire: formWire, takeDoc: takeDoc,
    save: save, markOff: markOff, backOn: backOn, markInHand: markInHand, clearInHand: clearInHand, offPanelHtml: offPanelHtml,
    open: open, renew: renew, add: add, correct: correct,
    _cur: function () { return cur; },
    _reset: function () { if (cur && cur.unwire) cur.unwire(); cur = null; asked = { by: null, until: 0 }; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Policy = api;
})(typeof window !== 'undefined' ? window : this);
