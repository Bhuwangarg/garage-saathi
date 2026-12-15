/* Garage Saathi v2: the insurance claim. Plain script, ES5, no module system.
 * Spec: docs/v2/plan/insurance-claim-mail-ui.md (sections 2, 3, 5; section 13 binding), built against
 * docs/v2/plan/insurance-claim-mail-contract.md. Test: test_v2_claims.js.
 *
 *   Claim.open(incidentId)                the claim sheet: draft, sending, sent, told (UI 2, 3)
 *   Claim.insurers()                      Me -> Garage setup -> Insurers, the list sheet (UI 5.2)
 *   Claim.insurerSheet(opts)              one insurer, add or change (UI 5.3)
 *   Claim.attentionItems(read, now)       what Attention's `claim` kind ranks (UI 4)
 *   Claim.hours / hoursWords / ...        the one rule each, shared with People, Attention and Buses
 *
 * And, since insurance-tracker-ui.md section 6 (built against insurance-tracker-contract.md 4.2, 4.3; test:
 * test_v2_claim_since.js): the claim after the insurer was told -- "What has happened since" (its steps, its
 * follow-ups, its close and reopen), "Not claiming this one" on a draft, and the rules Claims and Attention read:
 *   Claim.stageOf / stageWords / isOpen / isClosed / lastWritten / amountsOf / repairSoFar / quietItems / notesOf
 *   Claim.suggestOf / suggestItems        a supervisor's "suggest not claiming", waiting for the owner
 *                                         (insurance-tracker-owner-answers.md 6)
 * No other file reads a claim step field or a follow-up note: they ask here (frontend slices 0.3).
 *
 * WHY A ui/ FILE AND NOT screens/claim.js. The UI spec lets the claim's code live in its own file "under
 * v2/screens/ loaded by People", but every file there is held by scripts/predeploy-gate.sh to the screen
 * contract (a registered route, mount, unmount, its own load), and the claim is not a screen: it is a sheet
 * reached from People, from Attention through People, and from a bus's page. ui/passes.js is the same shape
 * for the same reason (a gate-pass sheet reached from the Job card and from Fuel & tyres), so this follows it.
 *
 * THE SHEET OWNS ITS OWN LISTENERS, ON ITS OWN <dialog>. It is opened from three screens, and a document
 * listener belongs to the screen that is mounted (INTEGRATION-NOTES 17). Listeners on the dialog die with the
 * dialog, so nothing outlives the sheet and no screen has to forward a click to it. Actions are `data-pc`, not
 * `data-act`, so no screen's own delegated handler ever mistakes a claim control for one of its own.
 *
 * THE THREE RULES THAT ARE NOT LAYOUT (UI 10, "Must not"):
 *   1. "Sent" is the server's word. Nothing here writes a `sent*` field; the sent sheet is drawn from the
 *      server's answer, held in memory, until the pull brings the same record (contract 2.2).
 *   2. One press, no queue, no retry. Send is asked of the server only from a press, never later on its own.
 *   3. The licence photo is off by default and is not loaded until its row is ticked.
 */
(function (root) {
  'use strict';

  var H = 3600000;
  var DEFAULT_HOURS = 48;
  var MAX_DAMAGE = 12;          // the incident's and the claim's together (UI 11.4; claim_mail.MAX_DAMAGE_PHOTOS)
  var PLACE_MAX = 200, NOTE_MAX = 2000, REF_MAX = 120, CLAIM_NO_MAX = 60;
  var KEEP_MS = 500;            // the draft kept at most once every half second (UI 2, 10 "May": 300-800)
  var CHECK_MS = 9000;          // after this the preview counts as slow; Send still waits for it (review finding 3)
  var POLL_MS = 3000;           // a ticked photo still uploading: looked at again until it has gone
  var FUTURE_MS = 5 * 60000;    // the server's own allowance (claim_mail.FUTURE_SKEW_MS)
  var BUS_PICK = 'pc-claim-bus';
  var MARK = 20, SMALL = 16;
  var DAY = 86400000;
  var QUIET_DAYS = 14;          // UI 5.2; UX 3 G: two weekly office looks, the same for every insurer, not a setting
  var NOTE_STORE = 'claimnotes';  // the one place the name is spelled (contract 4.2)
  // UI 12.11's limits, which are the server's (contract 4.2, 4.3), so a value the server would refuse is not typed.
  var FOLLOW_MAX = 500, SURVEYOR_MAX = 80, PHONE_MAX = 15, DEDUCT_MAX = 200, PAY_REF_MAX = 60, GARAGE_MAX = 80, WHY_MAX = 300;
  var RUPEES_MAX = 100000000;   // contract 4.3 `rupees`
  var NOTES_PAGE = 10;          // follow-ups drawn ten at a time (UI 6.3)
  var STEPS = ['survey', 'estimate', 'approved', 'paid'];
  var CLOSE_HOW = ['settled', 'rejected', 'withdrawn', 'notclaimed'];

  /* ---------- the words ------------------------------------------------- *
   * Every line here is new and its Hindi is a draft for the owner ([HI DRAFT] in the UI spec), written into `hi`
   * as me.js keeps its drafts, so the owner reads the list once. A few ids the spec names belong to other screens'
   * tables (peSaving, peSaveFailed, mePinOffline, meGSave); the claim has its own copies under pc ids, so it never
   * depends on People or Me being loaded (the reason the spec gives for peIncFindBus). */
  var WORDS = {
    pcTitle: { en: 'Insurance claim: {name}', hi: 'बीमा क्लेम: {name}' },  // NEW (draft)
    pcNoDriverRec: { en: 'His record is not on this device.', hi: 'उसका रिकॉर्ड इस डिवाइस पर नहीं है।' },  // NEW (draft)
    pcDraftKept: { en: 'Draft kept on this phone {time}', hi: 'ड्राफ़्ट इस फ़ोन पर रखा है {time}' },  // NEW (draft)
    pcStateDraft: { en: 'Not sent', hi: 'नहीं भेजा' },  // NEW (draft)
    pcHoursLeft: { en: { one: '1 hour left', other: '{n} hours left' }, hi: '{n} घंटे बाकी' },  // NEW (draft)
    pcUnderHour: { en: 'Less than an hour left', hi: 'एक घंटे से कम बाकी' },  // NEW (draft)
    pcHoursLate: { en: { one: '1 hour late', other: '{n} hours late' }, hi: '{n} घंटे देर' },  // NEW (draft)
    pcStopTitle: { en: 'Before it can go', hi: 'भेजने से पहले' },  // NEW (draft)
    pcBackToClaim: { en: 'Back to the claim', hi: 'क्लेम पर वापस' },  // NEW (draft)
    pcStopNoBus: { en: 'No bus on this accident.', hi: 'इस दुर्घटना पर कोई बस नहीं है।' },  // NEW (draft)
    pcFixBus: { en: 'Choose the bus', hi: 'बस चुनें' },  // NEW (draft)
    pcStopNoPaper: { en: '{reg} has no Insurance paper.', hi: '{reg} का बीमा कागज़ नहीं है।' },  // NEW (draft)
    pcFixPaper: { en: "Open the bus's papers", hi: 'बस के कागज़ खोलें' },  // NEW (draft)
    pcStopNoNumber: { en: 'The Insurance paper has no policy number.', hi: 'बीमा कागज़ पर पॉलिसी नंबर नहीं है।' },  // NEW (draft)
    pcStopNoInsurers: { en: 'No insurers are set up yet.', hi: 'अभी कोई बीमा कंपनी जोड़ी नहीं गई है।' },  // NEW (draft)
    pcStopNoInsurer: { en: 'Policy {policy} is not linked to an insurer yet.', hi: 'पॉलिसी {policy} अभी किसी बीमा कंपनी से जुड़ी नहीं है।' },  // NEW (draft)
    pcChooseBelow: { en: 'Choose it below.', hi: 'नीचे चुनें।' },  // NEW (draft)
    pcStopNoAddress: { en: '{insurer} has no claim email address.', hi: '{insurer} का क्लेम ईमेल पता नहीं है।' },  // NEW (draft)
    pcFixInsurer: { en: 'Open {insurer}', hi: '{insurer} खोलें' },  // NEW (draft)
    pcStopUploading: { en: { one: '1 photo is still uploading from this phone.', other: '{n} photos are still uploading from this phone.' },
                       hi: '{n} फोटो अभी इस फ़ोन से अपलोड हो रही है।' },  // NEW (draft)
    pcStopFuture: { en: 'The accident time is later than now.', hi: 'दुर्घटना का समय अभी से बाद का है।' },  // NEW (draft)
    // The server's one stopper the spec's table does not word (contract 2.3 `too_many_photos`).
    pcStopTooMany: { en: 'More than 12 damage photos. Untick or remove some.', hi: 'नुकसान की 12 से ज़्यादा फोटो हैं। कुछ हटाइए।' },  // NEW (draft)
    pcTo: { en: 'To', hi: 'किसको' },  // NEW (draft)
    pcInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },  // NEW (draft)
    pcChange: { en: 'Change', hi: 'बदलें' },  // NEW (draft)
    pcInsurerPick: { en: 'Which insurer is policy {policy} with?', hi: 'पॉलिसी {policy} किस बीमा कंपनी की है?' },  // NEW (draft)
    pcInsurerPickPh: { en: 'Choose an insurer', hi: 'बीमा कंपनी चुनें' },  // NEW (draft)
    pcInsurerKept: { en: 'Kept for policy {policy} from now on.', hi: 'अब से पॉलिसी {policy} के लिए यही रहेगी।' },  // NEW (draft)
    pcInsurerOffline: { en: 'Choosing needs a connection.', hi: 'चुनने के लिए इंटरनेट चाहिए।' },  // NEW (draft)
    pcClaimAddress: { en: 'Claim address', hi: 'क्लेम का पता' },  // NEW (draft)
    pcNotSet: { en: 'Not set', hi: 'तय नहीं' },  // NEW (draft)
    pcCopyTo: { en: 'Copy to', hi: 'कॉपी' },  // NEW (draft)
    pcCopyCompany: { en: "and a copy to the company's mailbox", hi: 'और कंपनी के मेलबॉक्स को एक कॉपी' },  // NEW (draft)
    pcSrcIns: { en: 'From Garage setup -> Insurers.', hi: 'गैराज सेटिंग -> बीमा कंपनियाँ से।' },  // NEW (draft)
    pcBus: { en: 'The bus', hi: 'बस' },  // NEW (draft)
    pcReg: { en: 'Registration', hi: 'रजिस्ट्रेशन' },  // NEW (draft)
    pcMake: { en: 'Make and model', hi: 'मेक और मॉडल' },  // NEW (draft)
    pcChassis: { en: 'Chassis number', hi: 'चेसिस नंबर' },  // NEW (draft)
    pcEngine: { en: 'Engine number', hi: 'इंजन नंबर' },  // NEW (draft)
    pcPolicy: { en: 'Policy number', hi: 'पॉलिसी नंबर' },  // NEW (draft)
    pcPolicyRuns: { en: 'Insurance paper runs to {date}', hi: 'बीमा कागज़ {date} तक है' },  // NEW (draft)
    pcNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },  // NEW (draft)
    pcSrcBus: { en: 'From Buses -> {reg}: the bus and its Insurance paper.', hi: 'बसें -> {reg} से: बस और उसका बीमा कागज़।' },  // NEW (draft)
    pcWhen: { en: 'When and where', hi: 'कब और कहाँ' },  // NEW (draft)
    pcDate: { en: 'Date of the accident', hi: 'दुर्घटना की तारीख़' },  // NEW (draft)
    pcTime: { en: 'Time', hi: 'समय' },  // NEW (draft)
    pcSrcWhen: { en: 'Set to when the incident was logged. Change it if the accident was earlier.',
                 hi: 'जब घटना दर्ज हुई तब का समय है। अगर दुर्घटना पहले हुई तो बदलिए।' },  // NEW (draft)
    pcPlace: { en: 'Where it happened', hi: 'कहाँ हुई' },  // NEW (draft)
    pcPlacePh: { en: 'e.g. NH 48 near Shahpura, towards Jaipur', hi: 'जैसे NH 48, शाहपुरा के पास, जयपुर की तरफ़' },  // NEW (draft)
    pcDriver: { en: 'The driver', hi: 'ड्राइवर' },  // NEW (draft)
    // "Name" as the fact's word: the spec lists the fact and gives it no id.
    pcDriverName: { en: 'Name', hi: 'नाम' },  // NEW (draft)
    pcLicNo: { en: 'Licence number', hi: 'लाइसेंस नंबर' },  // the old app's cbLicenceNo Hindi
    pcLicExp: { en: 'Licence valid to', hi: 'लाइसेंस वैधता' },  // the old app's cbLicenceExp Hindi
    pcNoLicence: { en: 'No licence on file. The mail will say so.', hi: 'फ़ाइल में लाइसेंस नहीं है। मेल में यही लिखा जाएगा।' },  // NEW (draft)
    pcSrcDriver: { en: 'From People -> {name}.', hi: 'लोग -> {name} से।' },  // NEW (draft)
    pcWhat: { en: 'What happened', hi: 'क्या हुआ' },  // NEW (draft)
    pcSrcWhat: { en: 'This goes to the insurer as you see it. A change here stays on the claim; the incident keeps its own note.',
                 hi: 'यह बीमा कंपनी को वैसा ही जाएगा जैसा आप देख रहे हैं। यहाँ का बदलाव क्लेम पर रहेगा; घटना का अपना नोट वैसा ही रहेगा।' },  // NEW (draft)
    pcAttach: { en: 'Attachments', hi: 'साथ में भेजी जाने वाली चीज़ें' },  // NEW (draft)
    pcAttDamage: { en: 'Damage photo {n}', hi: 'नुकसान की फोटो {n}' },  // NEW (draft)
    pcAttPaper: { en: 'Insurance paper', hi: 'बीमा कागज़' },  // NEW (draft)
    pcAttLicFront: { en: 'Driving licence, front', hi: 'ड्राइविंग लाइसेंस, आगे' },  // NEW (draft)
    pcAttLicBack: { en: 'Driving licence, back', hi: 'ड्राइविंग लाइसेंस, पीछे' },  // NEW (draft)
    pcAttLicWhy: { en: 'Goes only if you tick it.', hi: 'टिक करेंगे तभी जाएगा।' },  // NEW (draft)
    pcAttNotHeld: { en: 'Not kept in the app', hi: 'ऐप में नहीं रखा' },  // NEW (draft)
    pcAttAdd: { en: 'Add a photo', hi: 'फोटो जोड़ें' },  // NEW (draft)
    pcAttSending: { en: 'Sending', hi: 'भेज रहे हैं' },  // NEW (draft): the photo module's own word, copied so this file does not need it
    pcNoRc: { en: 'No RC is kept in the app. The mail asks the insurer to say if they need it, or anything else.',
              hi: 'ऐप में RC नहीं रखी जाती। मेल में बीमा कंपनी से पूछा गया है कि उन्हें यह या कुछ और चाहिए तो बताएं।' },  // NEW (draft)
    pcAttTooBig: { en: 'Will not go: too large', hi: 'नहीं जाएगी: बहुत बड़ी' },  // NEW (draft)
    pcTooBig: { en: 'Too large for one mail ({mb} MB is the limit). Untick some, or these will not go: {names}.',
                hi: 'एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाइए, नहीं तो ये नहीं जाएँगी: {names}।' },  // NEW (draft)
    pcMail: { en: 'The mail', hi: 'मेल' },  // NEW (draft)
    pcSubject: { en: 'Subject', hi: 'विषय' },  // NEW (draft)
    pcSeeMail: { en: 'See the mail as the insurer gets it', hi: 'मेल वैसा देखिए जैसा बीमा कंपनी को मिलेगा' },  // NEW (draft)
    /* The preview is the server's (UI 13.6), so with no answer yet the part says why it is empty. Not in the spec's
     * table: the spec drew the preview as built on the phone, and 13.6 moved it to the server. */
    pcMailWait: { en: 'The mail is shown here once the server answers.', hi: 'सर्वर का जवाब आते ही मेल यहाँ दिखेगा।' },  // NEW (draft)
    pcMailOffline: { en: 'The mail is shown here when there is a connection.', hi: 'इंटरनेट होने पर मेल यहाँ दिखेगा।' },  // NEW (draft)
    pcSend: { en: 'Send to {insurer} ({address})', hi: '{insurer} ({address}) को भेजें' },  // NEW (draft)
    pcSendNoInsurer: { en: 'Send to the insurer', hi: 'बीमा कंपनी को भेजें' },  // NEW (draft)
    pcSendNoAddress: { en: 'Send to {insurer}', hi: '{insurer} को भेजें' },  // NEW (draft)
    pcToldBtn: { en: 'Told the insurer another way', hi: 'बीमा कंपनी को दूसरे तरीके से बताया' },  // NEW (draft)
    pcExpiredWhy: { en: 'The Insurance paper ran out on {expiry}, before the accident on {date}.',
                    hi: 'बीमा कागज़ {expiry} को खत्म हो गया था, दुर्घटना ({date}) से पहले।' },  // NEW (draft)
    pcSendExpired: { en: 'Policy ran out {expiry}. Send anyway to {insurer} ({address})',
                     hi: 'पॉलिसी {expiry} को खत्म हो गई थी। फिर भी {insurer} ({address}) को भेजें' },  // NEW (draft)
    pcSending: { en: 'Sending to {insurer}...', hi: '{insurer} को भेज रहे हैं...' },  // NEW (draft)
    pcSentToast: { en: 'Sent to {insurer}', hi: '{insurer} को भेजा गया' },  // NEW (draft)
    pcAlreadySent: { en: 'Sent by {name} at {time}.', hi: '{name} ने {time} बजे भेजा।' },  // NEW (draft)
    pcFailAuth: { en: 'Not sent. The mail server refused the password.', hi: 'नहीं भेजा। मेल सर्वर ने पासवर्ड नहीं माना।' },  // NEW (draft)
    pcFailNoTls: { en: 'Not sent. The connection to the mail server was not safe, so the password and the claim were not sent to it. Ask whoever runs the server.',
                   hi: 'नहीं भेजा। मेल सर्वर से कनेक्शन सुरक्षित नहीं था, इसलिए पासवर्ड और क्लेम उसे नहीं भेजे गए। सर्वर चलाने वाले से कहिए।' },  // NEW (draft)
    pcFailReach: { en: 'Not sent. The mail server could not be reached.', hi: 'नहीं भेजा। मेल सर्वर तक नहीं पहुँच सके।' },  // NEW (draft)
    pcFailAddress: { en: 'Not sent. The mail server would not take the address {address}.', hi: 'नहीं भेजा। मेल सर्वर ने पता {address} नहीं लिया।' },  // NEW (draft)
    pcFailBig: { en: 'Not sent. The attachments are too large for the mail server. Untick some and send again.',
                 hi: 'नहीं भेजा। अटैचमेंट मेल सर्वर के लिए बहुत बड़े हैं। कुछ हटाकर फिर भेजिए।' },  // NEW (draft)
    pcFailNoMail: { en: 'Not sent. Email is not set up on the server.', hi: 'नहीं भेजा। सर्वर पर ईमेल सेट नहीं है।' },  // NEW (draft)
    pcFailPerm: { en: 'Not sent. This login may not send claims.', hi: 'नहीं भेजा। यह लॉगिन क्लेम नहीं भेज सकता।' },  // NEW (draft)
    pcGone: { en: 'This accident was deleted. Its draft went with it.', hi: 'यह दुर्घटना मिटा दी गई। उसका ड्राफ़्ट भी गया।' },  // NEW (draft)
    pcFailOther: { en: 'Not sent: {words}', hi: 'नहीं भेजा: {words}' },  // NEW (draft): {words} is always this sheet's own words
    // Every refusal code its own words (review finding 6): nothing of the server's English is drawn after a Hindi start.
    pcFailTooLarge: { en: 'Not sent. Too large for one mail ({mb} MB is the limit). Untick some and send again.',
                      hi: 'नहीं भेजा। एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाकर फिर भेजिए।' },  // NEW (draft)
    pcFailSending: { en: 'Not sent from here. {name} is sending this claim right now.', hi: '{name} अभी यह क्लेम भेज रहे हैं। यहाँ से नहीं भेजा।' },  // NEW (draft)
    pcFailSendingAnon: { en: 'Not sent from here. Someone else is sending this claim right now.', hi: 'कोई और अभी यह क्लेम भेज रहा है। यहाँ से नहीं भेजा।' },  // NEW (draft)
    pcFailNotOurs: { en: 'Not sent. Not on the server yet: {names}. Let them finish uploading, then send again.',
                     hi: 'नहीं भेजा। ये अभी सर्वर पर नहीं हैं: {names}। अपलोड पूरा होने दीजिए, फिर भेजिए।' },  // NEW (draft)
    pcFailUnreach: { en: 'Not sent. The photo store did not answer for: {names}. Try again in a minute.',
                     hi: 'नहीं भेजा। फोटो स्टोर ने इनके लिए जवाब नहीं दिया: {names}। एक मिनट बाद फिर कोशिश कीजिए।' },  // NEW (draft)
    pcItems: { en: { one: '1 attachment', other: '{n} attachments' }, hi: '{n} अटैचमेंट' },  // NEW (draft)
    pcFailBad: { en: 'Not sent. The server could not take this claim as it is ({field}). Check it and send again.',
                 hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया ({field})। देखकर फिर भेजिए।' },  // NEW (draft)
    pcFailBadNone: { en: 'Not sent. The server could not take this claim as it is. Check it and send again.',
                     hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया। देखकर फिर भेजिए।' },  // NEW (draft)
    pcFailNotYet: { en: 'Not sent. This accident has not reached the server yet. Wait for it to send, then try again.',
                    hi: 'नहीं भेजा। यह दुर्घटना अभी सर्वर तक नहीं पहुँची। उसके जाने तक रुकिए, फिर कोशिश कीजिए।' },  // NEW (draft)
    pcFailNotAcc: { en: 'Not sent. Only an accident has an insurance claim.', hi: 'नहीं भेजा। बीमा क्लेम सिर्फ़ दुर्घटना का होता है।' },  // NEW (draft)
    pcFailTold: { en: 'Not sent. This claim is already recorded as told another way.', hi: 'नहीं भेजा। यह क्लेम पहले ही दूसरे तरीके से बताया दर्ज है।' },  // NEW (draft)
    pcFailMailOther: { en: 'Not sent. The mail server refused the mail. Try again later, or ask whoever runs the server.',
                       hi: 'नहीं भेजा। मेल सर्वर ने मेल नहीं लिया। बाद में फिर कोशिश कीजिए, या सर्वर चलाने वाले से कहिए।' },  // NEW (draft)
    pcFailSignIn: { en: 'Not sent. You are signed out. Sign in again; the claim stays as you left it.',
                    hi: 'नहीं भेजा। आप साइन आउट हो गए हैं। फिर से साइन इन कीजिए; क्लेम वैसा ही रहेगा।' },  // NEW (draft)
    pcSignIn: { en: 'Sign in again', hi: 'फिर से साइन इन करें' },  // NEW (draft)
    pcFailBusy: { en: 'Not sent. The server is busy. Try again in a minute.', hi: 'नहीं भेजा। सर्वर व्यस्त है। एक मिनट बाद फिर कोशिश कीजिए।' },  // NEW (draft)
    pcFailServer: { en: 'Not sent. The server had a problem. Try again in a minute.', hi: 'नहीं भेजा। सर्वर में दिक्कत आई। एक मिनट बाद फिर कोशिश कीजिए।' },  // NEW (draft)
    pcFailUnknown: { en: 'Not sent. The server refused it ({code}).', hi: 'नहीं भेजा। सर्वर ने मना किया ({code})।' },  // NEW (draft)
    pcWent: { en: 'The mail went to {address} but was not saved. Do not send again; ask the owner.',
              hi: 'मेल {address} पर चला गया, पर सेव नहीं हुआ। दोबारा मत भेजिए; मालिक से पूछिए।' },  // NEW (draft)
    pcStateWent: { en: 'Went, not saved', hi: 'चला गया, सेव नहीं हुआ' },  // NEW (draft)
    pcFailKept: { en: 'Nothing was sent. The claim is as you left it.', hi: 'कुछ नहीं भेजा गया। क्लेम वैसा ही है जैसा आपने छोड़ा।' },  // NEW (draft)
    pcNoAnswer: { en: 'No answer from the server. It may still have gone. Open this claim again in a minute: it will say Sent if it did.',
                  hi: "सर्वर से जवाब नहीं आया। हो सकता है मेल चला गया हो। एक मिनट बाद क्लेम फिर खोलिए: गया होगा तो 'भेजा गया' दिखेगा।" },  // NEW (draft)
    /* `preview_changed` (contract 2.2 step 7): the spec draws "redraw, press again" and gives no words for it. */
    pcChanged: { en: 'Something changed since the mail was shown. Check it and press Send again.',
                 hi: 'मेल दिखाने के बाद कुछ बदल गया। देखिए और फिर से भेजें दबाइए।' },  // NEW (draft)
    pcWhyPerm: { en: 'Only the owner or a supervisor can send a claim. You can still prepare it.',
                 hi: 'क्लेम सिर्फ़ मालिक या सुपरवाइज़र भेज सकते हैं। आप इसे तैयार कर सकते हैं।' },  // NEW (draft)
    pcWhyOffline: { en: 'Needs a connection. Nothing is sent from this phone later on its own.',
                    hi: 'इंटरनेट चाहिए। यह फ़ोन बाद में अपने-आप कुछ नहीं भेजेगा।' },  // NEW (draft)
    pcWhyNoMail: { en: 'Email is not set up on the server. Use "Told the insurer another way", or ask whoever runs the server.',
                   hi: 'सर्वर पर ईमेल सेट नहीं है। "दूसरे तरीके से बताया" इस्तेमाल कीजिए, या सर्वर चलाने वाले से कहिए।' },  // NEW (draft)
    pcWhyNoInsurer: { en: 'Choose the insurer first.', hi: 'पहले बीमा कंपनी चुनिए।' },  // NEW (draft)
    pcWhyNoAddress: { en: '{insurer} has no claim email address. Add it in Garage setup -> Insurers.',
                      hi: '{insurer} का क्लेम ईमेल पता नहीं है। गैराज सेटिंग -> बीमा कंपनियाँ में जोड़िए।' },  // NEW (draft)
    pcWhySeeAbove: { en: ' See above.', hi: ' ऊपर देखिए।' },  // NEW (draft)
    pcWhyChecking: { en: 'Checking the server...', hi: 'सर्वर देख रहे हैं...' },  // NEW (draft)
    pcWhyNoPreview: { en: 'The mail could not be shown, so it cannot be sent yet.', hi: 'मेल दिखाया नहीं जा सका, इसलिए अभी भेजा नहीं जा सकता।' },  // NEW (draft)
    pcAskAgain: { en: 'Try again', hi: 'फिर कोशिश करें' },  // NEW (draft)
    pcStateSent: { en: 'Sent', hi: 'भेजा गया' },  // NEW (draft)
    pcStateToldShort: { en: 'Told', hi: 'बताया' },  // NEW (draft)
    pcSentBy: { en: 'Sent by', hi: 'किसने भेजा' },  // NEW (draft)
    pcSentAt: { en: 'When', hi: 'कब' },  // NEW (draft)
    pcFrom: { en: 'From', hi: 'किस पते से' },  // NEW (draft)
    pcToAddr: { en: 'To', hi: 'किस पते पर' },  // NEW (draft)
    pcAttached: { en: 'Attached', hi: 'साथ भेजा' },  // NEW (draft)
    pcAttNone: { en: 'Nothing attached', hi: 'कुछ नहीं भेजा' },  // NEW (draft)
    pcAcceptedNote: { en: "Sent means the mail server accepted it. If the mail bounces, the bounce comes to the company's mailbox.",
                      hi: "'भेजा गया' का मतलब है कि मेल सर्वर ने इसे ले लिया। अगर मेल लौटता है तो वह कंपनी के मेलबॉक्स में आएगा।" },  // NEW (draft)
    pcWhatSent: { en: 'See what was sent', hi: 'जो भेजा गया वह देखिए' },  // NEW (draft)
    pcToldWhy: { en: 'For an insurer that takes claims only by phone, on its website or through the agent. Nothing is emailed.',
                 hi: 'उस बीमा कंपनी के लिए जो क्लेम सिर्फ़ फ़ोन, वेबसाइट या एजेंट से लेती है। कोई ईमेल नहीं जाएगा।' },  // NEW (draft)
    pcToldHow: { en: 'How', hi: 'कैसे' },  // NEW (draft)
    pcToldHowPh: { en: 'Choose how', hi: 'कैसे, चुनिए' },  // NEW (draft)
    pcToldPhone: { en: 'Phone', hi: 'फ़ोन' },  // NEW (draft)
    pcToldPortal: { en: 'Their website (portal)', hi: 'उनकी वेबसाइट (पोर्टल)' },  // NEW (draft)
    pcToldAgent: { en: 'The agent', hi: 'एजेंट' },  // NEW (draft)
    pcToldRef: { en: 'Reference (optional)', hi: 'रेफ़रेंस (ज़रूरी नहीं)' },  // NEW (draft)
    pcToldRefPh: { en: "Call reference, portal number or the agent's name", hi: 'कॉल रेफ़रेंस, पोर्टल नंबर या एजेंट का नाम' },  // NEW (draft)
    pcToldWhen: { en: 'When you told them', hi: 'कब बताया' },  // NEW (draft)
    pcToldFuture: { en: 'That is later than now.', hi: 'यह अभी से बाद का समय है।' },  // NEW (draft)
    pcToldSave: { en: 'Record as told', hi: 'बताया दर्ज करें' },  // NEW (draft)
    pcToldNeedHow: { en: 'Choose how you told them.', hi: 'चुनिए कि कैसे बताया।' },  // NEW (draft)
    pcStateTold: { en: 'Told another way', hi: 'दूसरे तरीके से बताया' },  // NEW (draft)
    pcToldBy: { en: 'Told by {name}, {date} {time}, by {how}.', hi: '{name} ने बताया, {date} {time}, {how} से।' },  // NEW (draft)
    pcToldRefIs: { en: 'Reference: {ref}', hi: 'रेफ़रेंस: {ref}' },  // NEW (draft)
    pcToldSaved: { en: 'Recorded: insurer told', hi: 'दर्ज हुआ: बीमा कंपनी को बताया' },  // NEW (draft)
    pcClaimNo: { en: "Insurer's claim number", hi: 'बीमा कंपनी का क्लेम नंबर' },  // NEW (draft)
    pcClaimNoPh: { en: 'As the insurer gave it, by mail or phone', hi: 'जैसा बीमा कंपनी ने मेल या फ़ोन पर दिया' },  // NEW (draft)
    pcClaimNoSave: { en: 'Save the claim number', hi: 'क्लेम नंबर सेव करें' },  // NEW (draft)
    pcClaimNoBy: { en: 'Written by {name}, {date}', hi: '{name} ने लिखा, {date}' },  // NEW (draft)
    pcClaimNoSaved: { en: 'Claim number saved', hi: 'क्लेम नंबर सेव हुआ' },  // NEW (draft)
    pcSaving: { en: 'Saving', hi: 'सेव हो रहा है' },  // NEW (draft): People's peSaving, its own id here
    pcSaveFailed: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश कीजिए।' },  // NEW (draft): People's peSaveFailed, its own id here
    pcNeedsNet: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },  // as People's peNeedsNet (hindi/HINDI-WORDS.md)

    // ---- What has happened since (insurance-tracker-ui.md 6) ---------------------------------------
    pcStageNo: { en: 'Claim number in', hi: 'क्लेम नंबर मिला' },  // NEW (draft)
    pcStageSurveyed: { en: 'Surveyed', hi: 'सर्वे हुआ' },  // NEW (draft)
    pcStageEstimate: { en: 'Estimate sent', hi: 'एस्टीमेट भेजा' },  // NEW (draft)
    pcStageApproved: { en: 'Approved', hi: 'मंज़ूर' },  // NEW (draft)
    pcStagePaid: { en: 'Paid', hi: 'भुगतान हुआ' },  // NEW (draft)
    pcClosedSettled: { en: 'Settled {date}', hi: 'निपटा {date}' },  // NEW (draft)
    pcClosedRejected: { en: 'Rejected {date}', hi: 'नामंज़ूर {date}' },  // NEW (draft)
    pcClosedWithdrawn: { en: 'Withdrawn {date}', hi: 'वापस लिया {date}' },  // NEW (draft)
    pcClosedNot: { en: 'Not claimed', hi: 'क्लेम नहीं किया' },  // NEW (draft)
    pcSince: { en: 'What has happened since', hi: 'तब से क्या हुआ' },  // NEW (draft)
    pcNotYet: { en: 'Not yet', hi: 'अभी नहीं' },  // NEW (draft)
    pcStepWrite: { en: 'Write', hi: 'लिखिए' },  // NEW (draft)
    pcStepSave: { en: 'Save', hi: 'सेव करें' },  // NEW (draft)
    pcStepCancel: { en: 'Cancel', hi: 'रद्द' },  // the chrome's `cancel` (from i18n-hi.js), its own id here
    pcStepSaved: { en: 'Saved', hi: 'सेव हुआ' },  // NEW (draft)
    pcStepSurvey: { en: 'Surveyor', hi: 'सर्वेयर' },  // NEW (draft)
    pcSurveyName: { en: "Surveyor's name", hi: 'सर्वेयर का नाम' },  // NEW (draft)
    pcSurveyPhone: { en: 'Phone', hi: 'फ़ोन' },  // NEW (draft)
    pcSurveyDate: { en: 'Survey date', hi: 'सर्वे की तारीख़' },  // NEW (draft)
    pcSurveyDone: { en: '{name}, {phone} · surveyed {date}', hi: '{name}, {phone} · सर्वे {date}' },  // NEW (draft)
    /* The spec gives this one as the tail that replaces "· surveyed {date}"; it is the whole line here, the same shape
     * as pcSurveyDone, so a part left empty (no phone, no name) is dropped from either the same way (tidy below). */
    pcSurveyPlanned: { en: '{name}, {phone} · survey planned {date}', hi: '{name}, {phone} · सर्वे तय {date}' },  // NEW (draft)
    pcStepEstimate: { en: 'Estimate sent', hi: 'एस्टीमेट भेजा' },  // NEW (draft)
    pcEstAmount: { en: 'Amount we claimed (₹)', hi: 'हमने जितना क्लेम किया (₹)' },  // NEW (draft)
    pcStepDate: { en: 'Date', hi: 'तारीख़' },  // NEW (draft)
    pcAmountOn: { en: '₹{amount} on {date}', hi: '₹{amount}, {date}' },  // NEW (draft)
    // {amount} is the rupees and {n} the cards: the count is what picks one or other (UI 6.2 "{one, other} on k").
    pcRepairSoFar: { en: { one: 'Our repair cost so far: ₹{amount}, from 1 job card on {reg} since {date}.',
                           other: 'Our repair cost so far: ₹{amount}, from {n} job cards on {reg} since {date}.' },
                     hi: 'अब तक हमारा मरम्मत खर्च: ₹{amount}, {date} से {reg} के {n} जॉब कार्ड से।' },  // NEW (draft)
    pcRepairNone: { en: 'No job cards on {reg} since the accident.', hi: 'दुर्घटना के बाद {reg} पर कोई जॉब कार्ड नहीं।' },  // NEW (draft)
    pcStepApproved: { en: 'Approved', hi: 'मंज़ूर हुआ' },  // NEW (draft)
    pcApprAmount: { en: 'Approved amount (₹)', hi: 'मंज़ूर रकम (₹)' },  // NEW (draft)
    pcApprNote: { en: 'Deductions (optional)', hi: 'कटौती (ज़रूरी नहीं)' },  // NEW (draft)
    pcApprNotePh: { en: 'e.g. depreciation ₹12,000, excess ₹1,000', hi: 'जैसे डेप्रिसिएशन ₹12,000, एक्सेस ₹1,000' },  // NEW (draft)
    pcStepPaid: { en: 'Paid', hi: 'भुगतान' },  // NEW (draft)
    pcPaidUs: { en: 'Paid to us', hi: 'हमें मिला' },  // NEW (draft)
    pcPaidCashless: { en: 'Cashless: the insurer paid the garage', hi: 'कैशलेस: बीमा कंपनी ने गैराज को दिया' },  // NEW (draft)
    pcPaidAmount: { en: 'Amount received (₹)', hi: 'मिली रकम (₹)' },  // NEW (draft)
    pcPaidRef: { en: 'Payment reference (optional)', hi: 'भुगतान रेफ़रेंस (ज़रूरी नहीं)' },  // NEW (draft)
    pcPaidGarage: { en: 'Which garage', hi: 'कौन सा गैराज' },  // NEW (draft)
    pcPaidCashAmt: { en: 'Amount (optional)', hi: 'रकम (ज़रूरी नहीं)' },  // NEW (draft)
    pcPaidLine: { en: '₹{amount} received {date} · ref {ref}', hi: '₹{amount} मिले {date} · रेफ़ {ref}' },  // NEW (draft)
    pcCashLine: { en: 'Cashless to {garage}, {date}', hi: 'कैशलेस, {garage} को, {date}' },  // NEW (draft)
    pcShort: { en: 'Received ₹{diff} less than approved.', hi: 'मंज़ूर से ₹{diff} कम मिले।' },  // NEW (draft)
    /* Save is off "with one reason in .pe-err until its required fields hold a value" (UI 6.2); the spec names no words
     * for the reasons, so these are the step's own. The phone and the amount are also the server's refusals (contract
     * 4.3: a phone of [0-9 +-], whole rupees), said here before it can refuse them. */
    pcSurveyNeed: { en: "Write the surveyor's name or the survey date.", hi: 'सर्वेयर का नाम या सर्वे की तारीख़ लिखिए।' },  // NEW (draft)
    pcSurveyPhoneBad: { en: 'Write the phone in digits.', hi: 'फ़ोन अंकों में लिखिए।' },  // NEW (draft)
    pcEstNeed: { en: 'Write the amount we claimed.', hi: 'क्लेम की रकम लिखिए।' },  // NEW (draft)
    pcApprNeed: { en: 'Write the approved amount.', hi: 'मंज़ूर रकम लिखिए।' },  // NEW (draft)
    pcPaidNeed: { en: 'Write the amount received.', hi: 'मिली रकम लिखिए।' },  // NEW (draft)
    pcPaidNeedGarage: { en: 'Write which garage.', hi: 'कौन सा गैराज, लिखिए।' },  // NEW (draft)
    pcAmountBad: { en: 'Write the amount in whole rupees.', hi: 'रकम पूरे रुपयों में लिखिए।' },  // NEW (draft)
    pcStepNeedDate: { en: 'Choose the date.', hi: 'तारीख़ चुनिए।' },  // NEW (draft)
    pcFollow: { en: 'Follow-ups', hi: 'फ़ॉलो-अप' },  // NEW (draft)
    pcFollowWhat: { en: 'What happened', hi: 'क्या हुआ' },  // NEW (draft)
    pcFollowPh: { en: 'e.g. called the surveyor, he wants the FIR copy', hi: 'जैसे सर्वेयर को फ़ोन किया, उन्हें FIR की कॉपी चाहिए' },  // NEW (draft)
    pcLookAgain: { en: 'Look again on (optional)', hi: 'फिर कब देखें (ज़रूरी नहीं)' },  // NEW (draft)
    pcFollowAdd: { en: 'Add the note', hi: 'नोट जोड़िए' },  // NEW (draft)
    pcFollowAdded: { en: 'Note added', hi: 'नोट जुड़ा' },  // NEW (draft)
    pcLookOn: { en: ' · look again {date}', hi: ' · {date} को फिर देखें' },  // NEW (draft)
    pcMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },  // NEW (draft)
    pcCloseH: { en: 'Close the claim', hi: 'क्लेम बंद कीजिए' },  // NEW (draft)
    pcSettle: { en: 'Settled', hi: 'निपट गया' },  // NEW (draft)
    pcSettleNeedPaid: { en: 'Write what was paid first.', hi: 'पहले भुगतान लिखिए।' },  // NEW (draft)
    pcReject: { en: 'Rejected', hi: 'नामंज़ूर' },  // NEW (draft)
    pcRejectWhy: { en: "The insurer's reason", hi: 'बीमा कंपनी का कारण' },  // NEW (draft)
    pcRejectSave: { en: 'Record as rejected', hi: 'नामंज़ूर दर्ज करें' },  // NEW (draft)
    pcWithdraw: { en: 'Withdrawn', hi: 'वापस लिया' },  // NEW (draft)
    pcWithdrawWhy: { en: 'Why', hi: 'क्यों' },  // NEW (draft)
    pcWithdrawPh: { en: 'e.g. below the excess, not worth the no-claim bonus', hi: 'जैसे एक्सेस से कम, नो-क्लेम बोनस के लायक नहीं' },  // NEW (draft)
    pcWithdrawSave: { en: 'Record as withdrawn', hi: 'वापस लिया दर्ज करें' },  // NEW (draft)
    pcClosedToast: { en: 'Claim closed', hi: 'क्लेम बंद हुआ' },  // NEW (draft)
    pcClosedBy: { en: 'Closed by {name}, {date}.', hi: '{name} ने बंद किया, {date}।' },  // NEW (draft)
    pcReopen: { en: 'Reopen this claim', hi: 'क्लेम फिर खोलिए' },  // NEW (draft)
    pcReopened: { en: 'Claim reopened', hi: 'क्लेम फिर खुला' },  // NEW (draft)
    pcNotClaim: { en: 'Not claiming this one', hi: 'इसका क्लेम नहीं करेंगे' },  // NEW (draft)
    pcNotClaimWhy: { en: 'The accident stays on record. Nothing goes to the insurer, and it leaves Attention.',
                     hi: 'दुर्घटना रिकॉर्ड में रहेगी। बीमा कंपनी को कुछ नहीं जाएगा, और यह ध्यान दें से हट जाएगी।' },  // NEW (draft)
    pcNotClaimPh: { en: 'e.g. a scratch, cheaper to repair ourselves', hi: 'जैसे खरोंच, खुद ठीक कराना सस्ता' },  // NEW (draft)
    pcNotClaimSave: { en: 'Record: not claiming', hi: 'दर्ज करें: क्लेम नहीं' },  // NEW (draft)
    pcNeedWhy: { en: 'Write why.', hi: 'कारण लिखिए।' },  // NEW (draft)
    pcNotClaimLine: { en: 'Not claimed: {why}. {name}, {date}.', hi: 'क्लेम नहीं: {why}। {name}, {date}।' },  // NEW (draft)
    pcNotClaimed: { en: 'Recorded: not claiming', hi: 'दर्ज हुआ: क्लेम नहीं' },  // NEW (draft)
    // The owner's answer 7 (insurance-tracker-owner-answers.md 6): a supervisor suggests it, only the owner marks it.
    pcSuggest: { en: 'Suggest not claiming', hi: 'क्लेम न करने का सुझाव दें' },  // NEW (draft)
    pcSuggestWhy: { en: 'The owner decides. Until then the claim can still be sent.', hi: 'फ़ैसला मालिक का है। तब तक क्लेम भेजा जा सकता है।' },  // NEW (draft)
    pcSuggestSave: { en: 'Suggest it to the owner', hi: 'मालिक को सुझाव दें' },  // NEW (draft)
    pcSuggested: { en: 'Suggested to the owner', hi: 'मालिक को सुझाव दिया' },  // NEW (draft)
    pcSuggestLine: { en: '{name} suggests not claiming: {why}', hi: '{name} का सुझाव, क्लेम न करें: {why}' },  // NEW (draft)
    pcSuggestMine: { en: 'You suggested not claiming: {why}', hi: 'आपने क्लेम न करने का सुझाव दिया: {why}' },  // NEW (draft)
    pcSuggestDrop: { en: 'Withdraw the suggestion', hi: 'सुझाव वापस लें' },  // NEW (draft)
    pcSuggestDropped: { en: 'Suggestion withdrawn', hi: 'सुझाव वापस लिया' },  // NEW (draft)
    pcMarkNot: { en: 'Mark not claiming', hi: 'क्लेम नहीं, दर्ज करें' },  // NEW (draft)
    pcClaimIt: { en: 'Claim it', hi: 'क्लेम करें' },  // NEW (draft)
    pcClaimingIt: { en: 'Suggestion cleared. The claim goes ahead.', hi: 'सुझाव हटाया। क्लेम आगे बढ़ेगा।' },  // NEW (draft)

    // ---- Me -> Garage setup -> Insurers (UI 5) --------------------------------------------------
    meIns: { en: 'Insurers', hi: 'बीमा कंपनियाँ' },  // NEW (draft)
    meInsHint: { en: { one: '1 insurer · where accident claims are sent', other: '{n} insurers · where accident claims are sent' },
                 hi: '{n} बीमा कंपनियाँ · दुर्घटना के क्लेम कहाँ जाते हैं' },  // NEW (draft)
    meInsHintNone: { en: 'None yet · where accident claims are sent', hi: 'अभी कोई नहीं · दुर्घटना के क्लेम कहाँ जाते हैं' },  // NEW (draft)
    meInsRowSub: { en: '{address} · {hours} hours to tell them', hi: '{address} · बताने के लिए {hours} घंटे' },  // NEW (draft)
    meInsNoMail: { en: 'No claim email address', hi: 'क्लेम ईमेल पता नहीं' },  // NEW (draft)
    meInsAdd: { en: 'Add an insurer', hi: 'बीमा कंपनी जोड़ें' },  // NEW (draft)
    meInsNone: { en: 'No insurers yet', hi: 'अभी कोई बीमा कंपनी नहीं' },  // NEW (draft)
    meInsNoneHint: { en: 'Add the ones that cover the buses, with the email address their claims go to.',
                     hi: 'बसों का बीमा करने वाली कंपनियाँ जोड़िए, उस ईमेल पते के साथ जहाँ उनके क्लेम जाते हैं।' },  // NEW (draft)
    meInsName: { en: "Insurer's name", hi: 'बीमा कंपनी का नाम' },  // NEW (draft)
    meInsNamePh: { en: 'As it is written on the policy', hi: 'जैसा पॉलिसी पर लिखा है' },  // NEW (draft)
    meInsMail: { en: 'Claim email address', hi: 'क्लेम का ईमेल पता' },  // NEW (draft)
    meInsCc: { en: 'Copy to (optional)', hi: 'कॉपी (ज़रूरी नहीं)' },  // NEW (draft)
    meInsCcHint: { en: 'The agent or broker. More than one: put a comma between them.', hi: 'एजेंट या ब्रोकर। एक से ज़्यादा हों तो बीच में कॉमा लगाइए।' },  // NEW (draft)
    meInsHours: { en: 'Hours to tell them after an accident', hi: 'दुर्घटना के बाद बताने के घंटे' },  // NEW (draft)
    meInsHoursHint: { en: 'From the policy. 48 if left empty.', hi: 'पॉलिसी से। खाली छोड़ें तो 48।' },  // NEW (draft)
    meInsPolicies: { en: 'Policies with this insurer', hi: 'इस बीमा कंपनी की पॉलिसियाँ' },  // NEW (draft)
    meInsPolicyNoBus: { en: 'On no bus now', hi: 'अभी किसी बस पर नहीं' },  // NEW (draft)
    meInsPoliciesNone: { en: 'None yet. A policy is linked the first time a claim is prepared for its bus.',
                         hi: 'अभी कोई नहीं। किसी बस का पहला क्लेम तैयार करते समय उसकी पॉलिसी जुड़ती है।' },  // NEW (draft)
    meInsNeedName: { en: "Write the insurer's name.", hi: 'बीमा कंपनी का नाम लिखिए।' },  // NEW (draft)
    meInsSame: { en: 'An insurer with this name is already in the list.', hi: 'इस नाम की बीमा कंपनी पहले से सूची में है।' },  // NEW (draft)
    meInsBadMail: { en: 'This does not look like one email address: {mail}', hi: 'यह एक ईमेल पता नहीं लगता: {mail}' },  // NEW (draft)
    meInsBadCc: { en: 'This copy address does not look right: {mail}', hi: 'यह कॉपी वाला पता सही नहीं लगता: {mail}' },  // NEW (draft)
    meInsBadHours: { en: 'Write the hours as a whole number, 1 to 720.', hi: 'घंटे पूरी संख्या में लिखिए, 1 से 720।' },  // NEW (draft)
    meInsSave: { en: 'Save', hi: 'सेव' },  // Me's meGSave, its own id here
    meInsSaved: { en: 'Insurer saved', hi: 'बीमा कंपनी सेव हुई' },  // NEW (draft)
    meInsNotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश कीजिए।' },  // NEW (draft)
    meInsRemove: { en: 'Remove this insurer', hi: 'यह बीमा कंपनी हटाएं' },  // NEW (draft)
    meInsRemoveAsk: { en: { one: 'Remove {name}? 1 policy points at it; its next claim will ask for an insurer again. Claims already sent keep what was sent.',
                            other: 'Remove {name}? {n} policies point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent.' },
                      hi: '{name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।' },  // NEW (draft)
    meInsRemoveAskNone: { en: 'Remove {name}?', hi: '{name} हटाएं?' },  // NEW (draft)
    meInsRemoveYes: { en: 'Remove', hi: 'हटाएं' },  // NEW (draft)
    meInsRemoved: { en: 'Insurer removed', hi: 'बीमा कंपनी हटाई गई' },  // NEW (draft)
    meInsOffline: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' }  // Me's mePinOffline toast, its own id here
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
  // A missing word costs a word, never the sheet (people.js says why). A count in the values is the count.
  function say(id, vals, n) {
    register();
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s = null;
    if (typeof root.w === 'function') { try { s = root.w(id, n); } catch (e) { s = null; } }
    if (s == null || s === '') {
      var e2 = WORDS[id] && WORDS[id].en;
      if (e2 == null) return '';
      s = typeof e2 === 'string' ? e2 : (n === 1 ? (e2.one || e2.other) : (e2.other || e2.one));
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : String(s);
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
   * THE RULES, each written once (the server's claim_mail.py says the same in the same order)
   * ====================================================================== */

  function claimIdOf(incidentId) { return 'cl-' + incidentId; }
  // contract 4.3: trimmed, upper-cased, every inner space removed. ' ab 12 / 34 ' -> 'AB12/34'.
  function policyKey(n) { return String(n == null ? '' : n).replace(/\s+/g, '').toUpperCase(); }
  var ADDRESS = /^[^@\s,;<>"'()[\]\\]+@[^@\s,;<>"'()[\]\\]+\.[^@\s,;<>"'()[\]\\.]+$/;
  function isAddress(s) { return typeof s === 'string' && s.length <= 254 && ADDRESS.test(s); }
  function normName(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }

  // A paper's or a licence's date as ms: a number as it is, 'YYYY-MM-DD' as that day (buses.js whenMs).
  function dayMs(v) {
    if (num(v)) return v;
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) return null;
    var t = Date.parse(v.slice(0, 10) + 'T00:00:00Z');
    return isFinite(t) ? t : null;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  // A moment as a local day 'YYYY-MM-DD' and a local 'HH:MM', which is what the date and time boxes hold.
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function hhmm(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fromBoxes(day, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || '')) || !/^\d{2}:\d{2}$/.test(String(time || ''))) return null;
    var t = new Date(day + 'T' + time + ':00').getTime();
    return isFinite(t) ? t : null;
  }
  function paperDay(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
    return num(v) ? ymd(v) : null;
  }

  // The incident's damage photos in the order `inc:<n>` counts: v1's single photo, then v2's list, each once.
  function incidentPhotos(inc) {
    var out = [], all = [(inc || {}).photo].concat(Array.isArray((inc || {}).photos) ? inc.photos : []), i;
    for (i = 0; i < all.length; i++) {
      var p = all[i];
      if (typeof p === 'string' && text(p) && out.indexOf(p) < 0) out.push(p);
    }
    return out;
  }
  // The Insurance paper in force: removed papers skipped, the one that runs out last (round 9).
  function paperInForce(bus) {
    var best = null, docs = (bus && Array.isArray(bus.docs)) ? bus.docs : [], i;
    for (i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (!d || typeof d !== 'object' || d.removedAt) continue;
      if (text(d.type).toLowerCase() !== 'insurance') continue;
      if (!best) { best = d; continue; }
      var a = dayMs(d.expiry), b = dayMs(best.expiry);
      if (a !== null && (b === null || a > b)) best = d;
    }
    return best;
  }
  function licenceOf(driver) {
    var docs = driver && driver.docs;
    var l = docs && typeof docs === 'object' ? (docs.license || docs.licence) : null;
    return l && typeof l === 'object' ? l : {};
  }
  function insurersOf(g) {
    var l = g && g.insurers, out = [], i;
    if (!Array.isArray(l)) return out;
    for (i = 0; i < l.length; i++) if (l[i] && typeof l[i] === 'object' && l[i].id) out.push(l[i]);
    return out;
  }
  // A link to an insurer no longer in the list is no link (contract 4.3).
  function insurerFor(g, number) {
    if (!text(number)) return null;
    var links = g && g.policyInsurer, want = links && typeof links === 'object' ? links[policyKey(number)] : null;
    if (!want) return null;
    var list = insurersOf(g), i;
    for (i = 0; i < list.length; i++) if (list[i].id === want) return list[i];
    return null;
  }
  function windowHours(ins) {
    var h = ins && ins.hours;
    return num(h) && h >= 1 && h <= 720 ? Math.floor(h) : DEFAULT_HOURS;
  }
  /* "Not claimed" is a close that only a claim neither sent nor told can have (contract 4.3), so it is checked after
   * sent and told: a record the server would have refused still reads as what it was sent or told as. */
  function stateOf(cl) { return cl && cl.sentAt ? 'sent' : (cl && cl.toldOtherWayAt ? 'told' : (notClaimed(cl) ? 'notclaimed' : 'draft')); }
  function notClaimed(cl) { var d = isClosed(cl); return !!(d && d.how === 'notclaimed'); }
  /* A SUGGESTION WAITING FOR THE OWNER (owner-answers 6): notClaimSuggest on a claim still a draft. Marked not claimed,
   * sent or told another way, the question is answered: the suggestion stays on the record and is no longer waiting. */
  function suggestOf(cl) {
    var s = cl && !cl._deleted && stateOf(cl) === 'draft' ? cl.notClaimSuggest : null;
    return s && typeof s === 'object' && text(s.why) ? s : null;
  }

  /* ---------- after the insurer was told (insurance-tracker-ui.md 6; contract 4.2, 4.3) ---------- */

  function dayStr(v) { return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null; }
  function today(t) { return ymd(num(t) ? t : Date.now()); }
  // Whole local days from one moment to another, counted on the calendar: a note at 23:50 is a day old at 00:10.
  function daysBetween(from, to) {
    var a = new Date(from), b = new Date(to);
    a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0);
    return Math.round((b.getTime() - a.getTime()) / DAY);
  }
  function dayStart(day) { var t = new Date(day + 'T00:00:00').getTime(); return isFinite(t) ? t : null; }

  function isClosed(cl) {
    var d = cl && cl.closed;
    return d && typeof d === 'object' && CLOSE_HOW.indexOf(d.how) >= 0 ? d : null;
  }
  function isOpen(cl) { return !!(cl && !cl._deleted && (cl.sentAt || cl.toldOtherWayAt) && !isClosed(cl)); }
  function stepOf(cl, key) { var s = cl && cl[key]; return s && typeof s === 'object' ? s : null; }
  // A step "has its facts" (UI 6.2 .lead): the fields the contract requires of it (4.3).
  function stepFilled(cl, key) {
    var s = stepOf(cl, key);
    if (!s) return false;
    if (key === 'survey') return !!(text(s.name) || dayStr(s.date));
    if (key === 'paid' && s.how === 'cashless') return !!text(s.garage);
    return num(s.amount);
  }

  /* THE STAGE IS WORKED OUT, NEVER CHOSEN (UI 6.1, UX 3 E2): the furthest of told -> claim number -> surveyed ->
   * estimate sent -> approved -> paid that is filled in. A survey dated after today is planned, not done. */
  function stageOf(cl, now) {
    if (stepFilled(cl, 'paid')) return 'paid';
    if (stepFilled(cl, 'approved')) return 'approved';
    if (stepFilled(cl, 'estimate')) return 'estimate';
    var sv = stepOf(cl, 'survey');
    if (sv && dayStr(sv.date) && sv.date <= today(now)) return 'surveyed';
    if (cl && text(cl.claimNo)) return 'number';
    return 'told';
  }
  var STAGE_WORD = { told: 'pcStateToldShort', number: 'pcStageNo', surveyed: 'pcStageSurveyed', estimate: 'pcStageEstimate',
                     approved: 'pcStageApproved', paid: 'pcStagePaid' };
  /* The badge's words and tone: the stage, or the closing when closed. Claims and Attention draw the stage only
   * through this, so "the same words are the stage" everywhere (UI 6.1) is this one table. tone: 'neutral' is
   * `.badge`, 'ok' `.badge-ok`, 'bad' `.badge-bad`. */
  function stageWords(cl, now) {
    var d = isClosed(cl);
    if (d) {
      var on = dayStr(d.date) ? dayWords(d.date) : dateWords(d.at);
      if (d.how === 'settled') return { text: say('pcClosedSettled', { date: on }), tone: 'ok' };
      if (d.how === 'rejected') return { text: say('pcClosedRejected', { date: on }), tone: 'bad' };
      if (d.how === 'withdrawn') return { text: say('pcClosedWithdrawn', { date: on }), tone: 'neutral' };
      return { text: say('pcClosedNot'), tone: 'neutral' };
    }
    var st = stageOf(cl, now);
    return { text: say(STAGE_WORD[st]), tone: st === 'approved' || st === 'paid' ? 'ok' : 'neutral' };
  }

  function amountsOf(cl) {
    var e = stepOf(cl, 'estimate'), a = stepOf(cl, 'approved'), p = stepOf(cl, 'paid');
    var cash = !!(p && p.how === 'cashless');
    return { claimed: e && num(e.amount) ? e.amount : null, approved: a && num(a.amount) ? a.amount : null,
             received: p && !cash && num(p.amount) ? p.amount : null, cashless: p && cash && num(p.amount) ? p.amount : null };
  }

  function noteAt(n) { return num(n.at) ? n.at : (num(n.updatedAt) ? n.updatedAt : 0); }
  // One claim's follow-ups, newest first. Each is its own record, so two with the same words are two notes.
  function notesOf(incidentId, notes) {
    var want = claimIdOf(incidentId), out = [], i;
    for (i = 0; i < (notes || []).length; i++) {
      var n = notes[i];
      if (n && !n._deleted && n.claimId === want) out.push(n);
    }
    return out.sort(function (a, b) { return noteAt(b) - noteAt(a); });
  }

  /* LAST WRITTEN (contract 4.3), the one rule Attention's quiet row and Claims' "days since" read: the latest of
   * sentAt, toldOtherWayAt, claimNoAt, every step's at, every closeLog at and every follow-up's at -- each the
   * server's stamp. What this device wrote and has not had stamped yet counts its own time: a note its updatedAt (the
   * contract's rule), and a step, whose by/at only the server writes, the claim's updatedAt. Without that a step
   * written today would leave the claim "quiet" on this device until the next pull. `by` is null for those. */
  function lastWritten(cl, notes) {
    if (!cl) return null;
    var best = null, i;
    function see(at, by) { if (num(at) && (!best || at > best.at)) best = { at: at, by: by || null }; }
    see(cl.sentAt, cl.sentBy);
    see(cl.toldOtherWayAt, cl.toldOtherWayBy);
    see(cl.claimNoAt, cl.claimNoBy);
    for (i = 0; i < STEPS.length; i++) {
      var s = stepOf(cl, STEPS[i]);
      if (s) { if (num(s.at)) see(s.at, s.by); else see(cl.updatedAt, null); }
    }
    var log = Array.isArray(cl.closeLog) ? cl.closeLog : [];
    for (i = 0; i < log.length; i++) if (log[i]) see(log[i].at, log[i].by);
    for (i = 0; i < (notes || []).length; i++) {
      var n = notes[i];
      if (!n || n._deleted || (cl.id && n.claimId !== cl.id)) continue;
      if (num(n.at)) see(n.at, n.by); else see(n.updatedAt, null);
    }
    return best;
  }

  /* "OUR REPAIR COST SO FAR" (UI 6.2): the per-card cost Buses card 5 adds up (Cost.forCard), over this bus's job
   * cards placed on or after the accident's local day. A card is placed as Cost.forBus places it -- its jobDate, else
   * the day it came in (enterAt), else the day it was made -- and one that cannot be placed is left out and named, so
   * the total says "not complete" rather than read low. Shown beside the claimed amount; never copied into it. */
  function cardDay(j) {
    if (typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate)) return j.jobDate.slice(0, 10);
    var t = num(j.enterAt) ? j.enterAt : (num(j.createdAt) ? j.createdAt : null);
    return t === null ? null : ymd(t);
  }
  function repairSoFar(cl, inc, rows) {
    var C = root.Cost, f = resolve(inc, cl, null);
    if (!f.busId || !C || typeof C.forCard !== 'function' || !num(f.accidentAt)) return null;
    rows = rows || {};
    var since = ymd(f.accidentAt);
    if (!Array.isArray(rows.jobcards)) {
      return { total: null, cards: 0, since: since, complete: false, left: [{ part: 'parts', why: 'unread', store: 'jobcards', n: 1 }] };
    }
    var total = null, n = 0, complete = true, lefts = [], undated = 0, i;
    for (i = 0; i < rows.jobcards.length; i++) {
      var j = rows.jobcards[i];
      if (!j || j._deleted || String(j.busId) !== String(f.busId)) continue;
      var day = cardDay(j);
      if (day === null) { undated++; continue; }
      if (day < since) continue;
      var r = C.forCard(j, { ledger: rows.ledger, garage: rows.garage || null });
      n++;
      if (num(r.total)) total = (total || 0) + r.total;
      if (!r.complete) complete = false;
      lefts.push(r.left || []);
    }
    if (undated) {
      complete = false;
      lefts.push(['parts', 'labour', 'outside'].map(function (p) { return { part: p, why: 'no-date', store: null, n: undated }; }));
    }
    if (!n && !undated) total = 0;
    var left = typeof C.mergeLeft === 'function' ? C.mergeLeft(lefts) : [].concat.apply([], lefts);
    return { total: total, cards: n, since: since, complete: complete && total !== null, left: left };
  }

  /* QUIET CLAIMS (UI 5.2), for Attention: an OPEN claim on which nothing has been written for QUIET_DAYS or more, or
   * whose follow-up asked to be looked at again on a day now come with nothing written since that day began. One
   * item per claim; when both hold it is the look-again kind (`look`), which says why in the note's own words.
   * `lastBy` is the writer's name where the users list holds it, else the login id. Attention words and ranks it. */
  function quietItems(read, now) {
    var t = num(now) ? now : Date.now(), day = today(t);
    var claims = read('claims') || [], notes = read(NOTE_STORE) || [], incs = read('incidents') || [];
    var buses = read('buses') || [], drivers = read('drivers') || [], users = read('users') || [];
    var byClaim = {}, byInc = {}, byBus = {}, byDriver = {}, names = {}, out = [], i;
    for (i = 0; i < notes.length; i++) {
      var nt = notes[i];
      if (nt && !nt._deleted && nt.claimId) (byClaim[nt.claimId] = byClaim[nt.claimId] || []).push(nt);
    }
    for (i = 0; i < incs.length; i++) if (incs[i] && incs[i].id) byInc[incs[i].id] = incs[i];
    for (i = 0; i < buses.length; i++) if (buses[i] && buses[i].id && !buses[i]._deleted) byBus[buses[i].id] = buses[i];
    for (i = 0; i < drivers.length; i++) if (drivers[i] && drivers[i].id) byDriver[drivers[i].id] = drivers[i];
    for (i = 0; i < users.length; i++) if (users[i] && users[i].id) names[users[i].id] = text(users[i].name);
    for (i = 0; i < claims.length; i++) {
      var cl = claims[i];
      if (!cl || !cl.id || !isOpen(cl)) continue;
      var mine = byClaim[cl.id] || [], lw = lastWritten(cl, mine);
      if (!lw) continue;
      var days = daysBetween(lw.at, t), due = null, k;
      for (k = 0; k < mine.length; k++) {
        var look = dayStr(mine[k].lookAgain);
        if (!look || look > day || !(lw.at < dayStart(look))) continue;
        if (!due || look > due.lookAgain || (look === due.lookAgain && noteAt(mine[k]) > noteAt(due))) due = mine[k];
      }
      if (!due && days < QUIET_DAYS) continue;
      var incId = cl.incidentId || String(cl.id).replace(/^cl-/, '');
      var inc = byInc[incId] && !byInc[incId]._deleted ? byInc[incId] : null;
      var bus = byBus[resolve(inc, cl, null).busId];
      var drv = byDriver[(inc && inc.driverId) || cl.driverId];
      out.push({ incidentId: incId, claimNo: text(cl.claimNo) || null, reg: bus ? text(bus.regNo) : '',
                 driver: drv ? text(drv.name) : '', stageText: stageWords(cl, t).text, lastAt: lw.at,
                 lastBy: lw.by ? (names[lw.by] || String(lw.by)) : '', days: days, look: !!due, note: due ? text(due.text) : '' });
    }
    return out;
  }

  /* SUGGESTED, NOT DECIDED (owner-answers 6), for the top of Claims and for Attention: one item per claim whose
   * suggestion is waiting, longest waiting first. Only an accident still on this device: its claim is a draft, and a
   * draft without its incident does not open. Who may see the list is the caller's question (cap `notClaim`). One
   * written on this device and not stamped yet counts the record's own time and the person signed in, as a step does. */
  function suggestItems(read, now) {
    var t = num(now) ? now : Date.now();
    var claims = read('claims') || [], incs = read('incidents') || [], buses = read('buses') || [];
    var drivers = read('drivers') || [], users = read('users') || [];
    var byInc = {}, byBus = {}, byDriver = {}, out = [], i;
    for (i = 0; i < incs.length; i++) if (incs[i] && incs[i].id && !incs[i]._deleted) byInc[incs[i].id] = incs[i];
    for (i = 0; i < buses.length; i++) if (buses[i] && buses[i].id && !buses[i]._deleted) byBus[buses[i].id] = buses[i];
    for (i = 0; i < drivers.length; i++) if (drivers[i] && drivers[i].id) byDriver[drivers[i].id] = drivers[i];
    for (i = 0; i < claims.length; i++) {
      var cl = claims[i], s = suggestOf(cl);
      if (!s) continue;
      var incId = cl.incidentId || String(cl.id).replace(/^cl-/, ''), inc = byInc[incId];
      if (!inc || inc.type !== 'accident') continue;
      var f = resolve(inc, cl, null), bus = byBus[f.busId], drv = byDriver[inc.driverId || cl.driverId];
      var at = num(s.at) ? s.at : (num(cl.updatedAt) ? cl.updatedAt : null);
      out.push({ incidentId: incId, accidentAt: f.accidentAt, reg: bus ? text(bus.regNo) : '', driver: drv ? text(drv.name) : '',
                 why: text(s.why), by: suggesterName(s, users), at: at, days: at === null ? null : Math.max(0, daysBetween(at, t)) });
    }
    return out.sort(function (a, b) {
      return ((a.at === null ? 0 : a.at) - (b.at === null ? 0 : b.at)) || String(a.incidentId).localeCompare(String(b.incidentId));
    });
  }
  function suggesterName(s, users) { return s.by ? userName(s.by, users) : text((me() || {}).name); }

  // The claim's draft fields: the draft over the stored claim over the defaults (contract 4.1, claim_mail.resolve).
  function resolve(inc, cl, draft) {
    inc = inc || {}; cl = cl || {}; draft = draft || {};
    function pick(k) { return has(draft, k) ? [true, draft[k]] : (has(cl, k) ? [true, cl[k]] : [false, null]); }
    var bus = pick('busId')[1], at = pick('accidentAt')[1], place = pick('place')[1];
    var note = pick('note'), photos = pick('photos')[1], attach = pick('attach')[1];
    return {
      busId: (typeof bus === 'string' && bus ? bus : null) || inc.busId || null,
      accidentAt: num(at) ? at : (num(inc.at) ? inc.at : null),
      place: typeof place === 'string' ? place : '',
      note: note[0] ? (typeof note[1] === 'string' ? note[1] : '') : text(inc.note),
      photos: Array.isArray(photos) ? photos.filter(function (p) { return typeof p === 'string' && text(p); }) : [],
      attach: attach && typeof attach === 'object' ? attach : {}
    };
  }

  /* HOURS LEFT AND LATE (UI 2.2), the one rule the sheet, the incident row and Attention use.
   * left = window - (now - from) in hours: 1 or more is whole hours rounded down, 0 to 1 is "less than an hour",
   * below 0 is late by the hours past, rounded up. Worked out when drawn; nothing ticks. */
  function hours(fromMs, windowH, now) {
    if (!num(fromMs)) return null;
    var w = num(windowH) ? windowH : DEFAULT_HOURS;
    var left = w - ((num(now) ? now : Date.now()) - fromMs) / H;
    if (left >= 1) return { late: false, under: false, n: Math.floor(left), left: left };
    if (left >= 0) return { late: false, under: true, n: 0, left: left };
    return { late: true, under: false, n: Math.ceil(-left), left: left };
  }
  function hoursWords(h) {
    if (!h) return '';
    if (h.late) return say('pcHoursLate', { n: h.n });
    if (h.under) return say('pcUnderHour');
    return say('pcHoursLeft', { n: h.n });
  }

  // Every item the claim could carry, held or not, in the mail's order (claim_mail.attachment_list).
  function attachmentsFor(inc, fields, paper, lic) {
    var ticks = (fields && fields.attach) || {}, out = [], n = 0, i;
    function add(key, kind, src, def, idx) {
      var held = typeof src === 'string' && !!text(src);
      var on = typeof ticks[key] === 'boolean' ? ticks[key] : def;
      out.push({ key: key, kind: kind, held: held, ticked: !!(held && on), src: held ? src : null, n: idx || 0 });
    }
    var ip = incidentPhotos(inc);
    for (i = 0; i < ip.length; i++) { n++; add('inc:' + i, 'damage', ip[i], true, n); }
    var cp = (fields && fields.photos) || [];
    for (i = 0; i < cp.length; i++) { n++; add('cl:' + i, 'damage', cp[i], true, n); }
    add('paper', 'paper', (paper || {}).photo, true);
    add('licFront', 'licFront', (lic || {}).photo, false);
    add('licBack', 'licBack', (lic || {}).photoBack, false);
    return out;
  }
  function attName(a) {
    if (a.kind === 'damage') return say('pcAttDamage', { n: a.n });
    return say(a.kind === 'paper' ? 'pcAttPaper' : (a.kind === 'licFront' ? 'pcAttLicFront' : 'pcAttLicBack'));
  }

  /* WHAT STOPS SEND, in the UI's order (2.1 part 2), from the device's own records -- so the sheet can say it
   * offline and the moment a link is chosen, before any push has landed. The server checks the same list again
   * at the press (contract 2.2 step 6), and its own `too_many_photos` is added from the preview. */
  function stoppersFor(o) {
    var out = [], bus = o.bus, paper = bus ? paperInForce(bus) : null;
    var reg = bus ? text(bus.regNo) || String(bus.id || '') : '';
    var policy = text((paper || {}).number);
    var ins = insurerFor(o.garage, policy);
    if (!o.fields.busId || !bus) out.push({ code: 'no_bus' });
    else if (!paper) out.push({ code: 'no_paper', reg: reg });
    else if (!policy) out.push({ code: 'no_policy_number', reg: reg });
    if (!insurersOf(o.garage).length) out.push({ code: 'no_insurers' });
    else if (policy && !ins) out.push({ code: 'no_insurer', policy: policy });
    if (ins && !isAddress(text(ins.email))) out.push({ code: 'no_address', insurer: text(ins.name), id: ins.id });
    if (o.uploading > 0) out.push({ code: 'uploading', n: o.uploading });
    if (num(o.fields.accidentAt) && o.fields.accidentAt > (num(o.now) ? o.now : Date.now()) + FUTURE_MS) out.push({ code: 'accident_in_future' });
    if (o.tooMany) out.push({ code: 'too_many_photos' });
    return out;
  }
  function stopWords(st) {
    switch (st.code) {
      case 'no_bus': return say('pcStopNoBus');
      case 'no_paper': return say('pcStopNoPaper', { reg: st.reg || '' });
      case 'no_policy_number': return say('pcStopNoNumber');
      case 'no_insurers': return say('pcStopNoInsurers');
      case 'no_insurer': return say('pcStopNoInsurer', { policy: st.policy || '' });
      case 'no_address': return say('pcStopNoAddress', { insurer: st.insurer || '' });
      case 'uploading': return say('pcStopUploading', { n: st.n });
      case 'accident_in_future': return say('pcStopFuture');
      case 'too_many_photos': return say('pcStopTooMany');
    }
    return '';
  }
  var STOP_CODES = ['no_bus', 'no_paper', 'no_policy_number', 'no_insurers', 'no_insurer', 'no_address',
                    'accident_in_future', 'too_many_photos'];

  /* An accident nobody has told the insurer about, for Attention (UI 4): live, of type accident, and its claim
   * neither sent nor told. One item per accident; Attention words and ranks it. */
  function attentionItems(read, now) {
    var t = num(now) ? now : Date.now();
    var incs = read('incidents') || [], claims = read('claims') || [], buses = read('buses') || [];
    var drivers = read('drivers') || [], meta = read('meta') || [];
    var byClaim = {}, byBus = {}, byDriver = {}, g = null, i;
    for (i = 0; i < claims.length; i++) if (claims[i] && claims[i].id) byClaim[claims[i].id] = claims[i];
    for (i = 0; i < buses.length; i++) if (buses[i] && buses[i].id && !buses[i]._deleted) byBus[buses[i].id] = buses[i];
    for (i = 0; i < drivers.length; i++) if (drivers[i] && drivers[i].id) byDriver[drivers[i].id] = drivers[i];
    for (i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') g = meta[i];
    var out = [];
    for (i = 0; i < incs.length; i++) {
      var inc = incs[i];
      if (!inc || inc._deleted || inc.type !== 'accident' || !inc.id) continue;
      var cl = byClaim[claimIdOf(inc.id)];
      if (cl && !cl._deleted && stateOf(cl) !== 'draft') continue;
      var f = resolve(inc, cl && !cl._deleted ? cl : null, null);
      var bus = f.busId ? byBus[f.busId] : null;
      var paper = bus ? paperInForce(bus) : null;
      var ins = insurerFor(g, text((paper || {}).number));
      var w = windowHours(ins);
      var d = byDriver[inc.driverId];
      out.push({ incidentId: inc.id, driverId: inc.driverId || null, from: f.accidentAt,
                 reg: bus ? text(bus.regNo) : '', driver: d ? text(d.name) : '',
                 insurer: ins ? text(ins.name) : '', window: w, h: hours(f.accidentAt, w, t) });
    }
    return out;
  }

  // The claim of one incident's row on a person's Incidents card and a bus's page (People 1.4, Buses 13.7).
  function rowState(inc, cl, garage, buses, now) {
    var c = cl && !cl._deleted ? cl : null;
    var st = stateOf(c);
    if (st === 'sent') return { state: 'sent', at: c.sentAt };
    if (st === 'told') return { state: 'told', at: c.toldOtherWayAt };
    // Closed before anyone was told (UI 6.6): no hours are left on it, and the row must not say there are.
    if (st === 'notclaimed') return { state: 'notclaimed', at: num(c.closed.at) ? c.closed.at : (c.updatedAt || null), why: text(c.closed.why) };
    var f = resolve(inc, c, null), bus = null, i;
    for (i = 0; i < (buses || []).length; i++) if (buses[i] && buses[i].id === f.busId) bus = buses[i];
    var ins = insurerFor(garage, text((paperInForce(bus) || {}).number));
    return { state: 'draft', h: hours(f.accidentAt, windowHours(ins), now) };
  }

  /* The insurer sheet's refusals, the first in the order drawn (UI 5.3), with the field it is about. */
  function insurerProblem(v, list, selfId) {
    var name = text(v.name), i;
    if (!name) return { word: 'meInsNeedName', field: 'name' };
    for (i = 0; i < (list || []).length; i++) {
      if (list[i] && list[i].id !== selfId && normName(list[i].name) === normName(name)) return { word: 'meInsSame', field: 'name' };
    }
    var mail = text(v.email);
    if (mail && !isAddress(mail)) return { word: 'meInsBadMail', field: 'email', arg: mail };
    var cc = ccList(v.cc);
    for (i = 0; i < cc.length; i++) if (!isAddress(cc[i])) return { word: 'meInsBadCc', field: 'cc', arg: cc[i] };
    if (cc.length > 5) return { word: 'meInsBadCc', field: 'cc', arg: cc[5] };
    var h = text(v.hours);
    if (h && !(/^\d+$/.test(h) && Number(h) >= 1 && Number(h) <= 720)) return { word: 'meInsBadHours', field: 'hours' };
    return null;
  }
  function ccList(s) {
    return String(s == null ? '' : s).split(/[,;]/).map(text).filter(function (x) { return !!x; });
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
    return Promise.resolve(D.get(store, id)).then(function (r) { return r || null; }, function () { return null; });
  }
  function all(store) {
    var D = db();
    if (!D || typeof D.all !== 'function') return Promise.resolve([]);
    return Promise.resolve(D.all(store)).then(function (r) { return r || []; }, function () { return []; });
  }
  function toast(t, kind) { var V = overlay(); if (V && typeof V.toast === 'function') V.toast(t, { kind: kind }); }
  function locale() { var W = root.W; return W && typeof W.lang === 'function' && W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  function dateWords(ms) {
    if (!num(ms)) return '';
    try { return new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return ymd(ms); }
  }
  function dayWords(day) { var t = dayMs(day); return t === null ? '' : dateWords(t + new Date(t).getTimezoneOffset() * 60000); }
  function userName(id, users) {
    var u = me();
    if (u && id && u.id === id) return text(u.name) || String(id);
    for (var i = 0; i < (users || []).length; i++) if (users[i] && users[i].id === id) return text(users[i].name) || String(id);
    return id ? String(id) : '';
  }

  /* ====================================================================== *
   * THE CLAIM SHEET'S MARKUP -- pure: a context in, strings out (test_v2_claims.js reads these)
   * ====================================================================== */

  /* ctx: { inc, claim, bus, driver, garage, users, vals, preview, pstate, canSend, offline, sending, result,
   *        uploading, now, insChange, fixBus, keptAt, linkState, busesForPick } */
  function fieldsOf(ctx) {
    var v = ctx.vals || {};
    var f = resolve(ctx.inc, ctx.claim, v.draft || {});
    return f;
  }
  function paperOf(ctx) { return ctx.bus ? paperInForce(ctx.bus) : null; }
  function insurerOf(ctx) { return insurerFor(ctx.garage, text((paperOf(ctx) || {}).number)); }

  function stoppersOf(ctx) {
    var f = fieldsOf(ctx);
    var tooMany = !!(ctx.preview && (ctx.preview.stoppers || []).some(function (s) { return s.code === 'too_many_photos'; }));
    return stoppersFor({ fields: f, bus: ctx.bus, garage: ctx.garage, uploading: ctx.uploading || 0, now: ctx.now, tooMany: tooMany });
  }

  function factPair(word, value, dim) {
    return '<div><p class="pe-claim-src">' + esc(word) + '</p><p class="pe-claim-fact' + (dim ? ' pe-claim-dim' : '') + '">'
      + esc(value) + '</p></div>';
  }
  function fact(word, value) {
    var v = text(value);
    return v ? factPair(word, v, false) : factPair(word, say('pcNotRecorded'), true);
  }

  /* The second badge on a told claim's state line (UI 6.1): its stage, or its closing. Nothing for "Told" alone, which
   * the first badge already says. A coloured badge carries its mark too: never colour alone (UI 0). */
  function stageBadge(ctx) {
    var cl = ctx.claim;
    if (!isClosed(cl) && stageOf(cl, ctx.now) === 'told') return '';
    var sw = stageWords(cl, ctx.now);
    var mark = sw.tone === 'ok' ? draw('ok', 14) + ' ' : (sw.tone === 'bad' ? draw('bad', 14) + ' ' : '');
    return ' <span class="badge' + (sw.tone === 'neutral' ? '' : ' badge-' + sw.tone) + '" data-pc-stage>' + mark + esc(sw.text) + '</span>';
  }

  function stateHtml(ctx) {
    var st = stateOf(ctx.claim);
    // tabindex -1: a close or a reopen puts focus here, on the line that says what changed (UI 8).
    if (st === 'notclaimed') {
      return '<p class="pe-claim-state" data-pc-state tabindex="-1"><span class="badge">' + esc(say('pcClosedNot')) + '</span></p>';
    }
    if (st === 'sent') {
      var c = ctx.claim;
      var line = '<p class="pe-claim-state" data-pc-state tabindex="-1"><span class="badge badge-ok">' + draw('ok', 14) + ' ' + esc(say('pcStateSent'))
        + '</span>' + stageBadge(ctx) + ' <span>' + esc(dateWords(c.sentAt) + ', ' + hhmm(c.sentAt)) + '</span></p>';
      if (ctx.result && ctx.result.kind === 'sent' && ctx.result.already) {
        line += '<p class="pe-claim-src">' + esc(say('pcAlreadySent', { name: ctx.result.byName || c.sentByName || '', time: hhmm(ctx.result.at || c.sentAt) })) + '</p>';
      }
      return line;
    }
    if (st === 'told') {
      return '<p class="pe-claim-state" data-pc-state tabindex="-1"><span class="badge badge-ok">' + draw('ok', 14) + ' ' + esc(say('pcStateTold')) + '</span>'
        + stageBadge(ctx) + '</p>';
    }
    if (ctx.result && ctx.result.kind === 'went') {
      return '<p class="pe-claim-state" data-pc-state><span class="badge badge-warn">' + draw('warn', 14) + ' ' + esc(say('pcStateWent')) + '</span></p>';
    }
    var f = fieldsOf(ctx), ins = insurerOf(ctx);
    var h = hours(f.accidentAt, windowHours(ins), ctx.now);
    var late = !!(h && h.late);
    var out = '<p class="pe-claim-state" data-pc-state><span class="badge badge-' + (late ? 'bad' : 'warn') + '">'
      + draw(late ? 'alert' : 'clock', 14) + ' ' + esc(say('pcStateDraft') + (h ? ' · ' + hoursWords(h) : '')) + '</span></p>';
    if (ctx.keptAt) out += '<p class="pe-claim-src" data-pc-kept>' + esc(say('pcDraftKept', { time: hhmm(ctx.keptAt) })) + '</p>';
    return out;
  }

  /* A suggestion waiting (owner-answers 6), under the state line. The owner reads who and why, and decides there: "Mark
   * not claiming" opens the same small sheet with the suggested reason in it, "Claim it" clears the suggestion and
   * leaves the draft to be sent. A supervisor reads his own back and can withdraw it. Nothing to decide on a mail that
   * went and was not recorded: it is neither a draft nor sent yet. */
  function suggestHtml(ctx) {
    var s = suggestOf(ctx.claim);
    if (!s || (ctx.result && ctx.result.kind === 'went')) return '';
    var mine = !ctx.canNotClaim && (!s.by || s.by === (me() || {}).id), off = ctx.sending ? ' aria-disabled="true"' : '';
    var b = function (act, word, cls) {
      return '<button type="button" class="btn' + cls + '" data-pc="' + act + '"' + off + '>' + esc(say(word)) + '</button>';
    };
    var acts = ctx.canNotClaim ? b('pcNotClaim', 'pcMarkNot', '') + b('pcClaimIt', 'pcClaimIt', '')
      : (ctx.canSuggest ? b('pcSuggestDrop', 'pcSuggestDrop', ' btn-quiet') : '');
    return '<div class="card pc-suggest" data-pc-suggest><p class="pe-claim-why">' + draw('clock', SMALL) + ' <span>'
      + esc(mine ? say('pcSuggestMine', { why: text(s.why) }) : say('pcSuggestLine', { name: suggesterName(s, ctx.users), why: text(s.why) }))
      + '</span></p>' + (acts ? '<div class="pc-close">' + acts + '</div>' : '') + '</div>';
  }

  function stopHtml(ctx) {
    var list = stoppersOf(ctx), out = '', i;
    if (!list.length) return '';
    for (i = 0; i < list.length; i++) {
      var st = list[i], fix = '', sub = '';
      if (st.code === 'no_bus') {
        fix = ctx.fixBus ? '' : pcBtn('pcFixBus', say('pcFixBus'), '');
      } else if (st.code === 'no_paper' || st.code === 'no_policy_number') {
        fix = pcBtn('pcFixPaper', say('pcFixPaper'), '');
      } else if (st.code === 'no_insurers') {
        fix = pcBtn('pcAddInsurer', say('meInsAdd'), '');
      } else if (st.code === 'no_insurer') {
        sub = say('pcChooseBelow');
      } else if (st.code === 'no_address') {
        fix = pcBtn('pcOpenInsurer', say('pcFixInsurer', { insurer: st.insurer }), '', { ins: st.id });
      }
      out += '<div class="v2row"><span class="lead pe-claim-warn">' + draw('warn', MARK) + '</span>'
        + '<div class="txt"><div class="t">' + esc(stopWords(st)) + '</div>' + (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') + '</div>'
        + (fix ? '<div class="act">' + fix + '</div>' : '') + '</div>';
      if (st.code === 'no_bus' && ctx.fixBus && root.Picker && typeof root.Picker.html === 'function') {
        out += root.Picker.html({ name: BUS_PICK, label: say('pcFixBus') });
      }
    }
    return '<h3 class="pe-claim-h">' + esc(say('pcStopTitle')) + '</h3><div class="card">' + out + '</div>';
  }

  function pcBtn(act, label, cls, data) {
    var extra = '', k;
    for (k in (data || {})) if (has(data, k) && data[k] != null) extra += ' data-' + k + '="' + esc(data[k]) + '"';
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-pc="' + esc(act) + '"' + extra + '>' + esc(label) + '</button>';
  }

  function toHtml(ctx) {
    var paper = paperOf(ctx), policy = text((paper || {}).number), ins = insurerOf(ctx);
    var list = insurersOf(ctx.garage), out = '<h3 class="pe-claim-h">' + esc(say('pcTo')) + '</h3>';
    var choose = policy && list.length && (!ins || ctx.insChange);
    if (ins && !choose) {
      out += '<div><p class="pe-claim-src">' + esc(say('pcInsurer')) + '</p><div class="pe-docnum"><p class="pe-claim-fact">' + esc(text(ins.name)) + '</p>'
        + (policy ? pcBtn('pcChange', say('pcChange'), 'btn-quiet') : '') + '</div></div>';
    } else if (choose) {
      var off = !!ctx.offline, opts = '<option value="" disabled' + (ins && ctx.insChange ? '' : ' selected') + '>' + esc(say('pcInsurerPickPh')) + '</option>', i;
      for (i = 0; i < list.length; i++) {
        opts += '<option value="' + esc(list[i].id) + '"' + (ins && ins.id === list[i].id && ctx.insChange ? ' selected' : '') + '>' + esc(text(list[i].name)) + '</option>';
      }
      out += '<label class="num"><span class="num-l">' + esc(say('pcInsurerPick', { policy: policy })) + '</span>'
        + '<select class="select" data-pc-insurer' + (off ? ' disabled' : '') + '>' + opts + '</select></label>';
      if (off) out += '<p class="pe-claim-src">' + esc(say('pcInsurerOffline')) + '</p>';
    } else {
      out += factPair(say('pcInsurer'), say('pcNotSet'), true);
    }
    if (ctx.linkState === 'saving') out += '<p class="pe-claim-src" data-pc-link>' + esc(say('pcSaving')) + '</p>';
    else if (ctx.linkState === 'kept') out += '<p class="pe-claim-src" data-pc-link>' + esc(say('pcInsurerKept', { policy: policy })) + '</p>';
    var mail = ins ? text(ins.email) : '';
    out += mail ? factPair(say('pcClaimAddress'), mail, false) : factPair(say('pcClaimAddress'), say('pcNotSet'), true);
    var cc = ins && Array.isArray(ins.cc) ? ins.cc.filter(isAddress) : [];
    out += factPair(say('pcCopyTo'), (cc.length ? cc.join(', ') + ', ' : '') + say('pcCopyCompany'), false);
    return out + '<p class="pe-claim-src">' + esc(say('pcSrcIns')) + '</p>';
  }

  function busHtml(ctx) {
    var b = ctx.bus, paper = paperOf(ctx), out = '<h3 class="pe-claim-h">' + esc(say('pcBus')) + '</h3>';
    if (!b) return out + factPair(say('pcReg'), say('pcNotRecorded'), true);
    var reg = text(b.regNo) || String(b.id || '');
    var make = [text(b.company), text(b.model)].filter(function (x) { return !!x; }).join(' ');
    out += '<div class="pe-claim-facts">' + fact(say('pcReg'), reg) + fact(say('pcMake'), make) + fact(say('pcChassis'), b.chassis)
      + fact(say('pcEngine'), b.engine) + fact(say('pcPolicy'), (paper || {}).number) + '</div>';
    var exp = paperDay((paper || {}).expiry);
    if (exp) out += '<p class="pe-claim-fact">' + esc(say('pcPolicyRuns', { date: dayWords(exp) })) + '</p>';
    return out + '<p class="pe-claim-src">' + esc(say('pcSrcBus', { reg: reg })) + '</p>';
  }

  function whenHtml(ctx) {
    var f = fieldsOf(ctx), at = num(f.accidentAt) ? f.accidentAt : null;
    var v = ctx.vals || {};
    var day = v.date != null ? v.date : (at !== null ? ymd(at) : '');
    var time = v.time != null ? v.time : (at !== null ? hhmm(at) : '');
    var future = at !== null && at > (num(ctx.now) ? ctx.now : Date.now()) + FUTURE_MS;
    return '<h3 class="pe-claim-h">' + esc(say('pcWhen')) + '</h3>'
      + '<div class="pe-claim-when">'
      + '<label class="num"><span class="num-l">' + esc(say('pcDate')) + '</span><input class="field" type="date" data-pc-field="date" value="' + esc(day) + '"'
      + (future ? ' aria-invalid="true"' : '') + '></label>'
      + '<label class="num"><span class="num-l">' + esc(say('pcTime')) + '</span><input class="field" type="time" data-pc-field="time" value="' + esc(time) + '"></label>'
      + '</div><p class="pe-claim-src">' + esc(say('pcSrcWhen')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('pcPlace')) + '</span><input class="field" type="text" data-pc-field="place" maxlength="' + PLACE_MAX + '"'
      + ' autocomplete="off" placeholder="' + esc(say('pcPlacePh')) + '" value="' + esc(f.place) + '"></label>';
  }

  function driverHtml(ctx) {
    var d = ctx.driver, out = '<h3 class="pe-claim-h">' + esc(say('pcDriver')) + '</h3>';
    if (!d) return out + '<p class="pe-claim-src">' + esc(say('pcNoDriverRec')) + '</p>';
    var lic = licenceOf(d), no = text(lic.number), exp = paperDay(lic.expiry);
    out += '<div class="pe-claim-facts">' + fact(say('pcDriverName'), d.name);
    if (no) out += fact(say('pcLicNo'), no) + fact(say('pcLicExp'), exp ? dayWords(exp) : '');
    out += '</div>';
    if (!no) out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcNoLicence')) + '</span></p>';
    return out + '<p class="pe-claim-src">' + esc(say('pcSrcDriver', { name: text(d.name) })) + '</p>';
  }

  function whatHtml(ctx) {
    var f = fieldsOf(ctx);
    return '<h3 class="pe-claim-h">' + esc(say('pcWhat')) + '</h3>'
      + '<p class="pe-claim-src">' + esc(say('pcSrcWhat')) + '</p>'
      + '<label class="num"><span class="sr-only">' + esc(say('pcWhat')) + '</span><textarea class="field" rows="5" maxlength="' + NOTE_MAX
      + '" data-pc-field="note">' + esc(f.note) + '</textarea></label>';
  }

  function attHtml(ctx) {
    var f = fieldsOf(ctx), list = attachmentsFor(ctx.inc, f, paperOf(ctx), licenceOf(ctx.driver));
    var big = (ctx.result && ctx.result.tooBig) || null, bigKeys = {}, i;
    if (big) for (i = 0; i < (big.items || []).length; i++) bigKeys[big.items[i].key] = true;
    var pending = ctx.pendingKeys || {};
    var out = '<h3 class="pe-claim-h">' + esc(say('pcAttach')) + '</h3><div class="card">', damage = 0;
    for (i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.kind === 'damage') damage++;
      var name = attName(a), lic = a.kind === 'licFront' || a.kind === 'licBack';
      if (!a.held) {
        out += '<div class="v2row pe-att"><span class="lead">' + draw('doc', MARK) + '</span><div class="txt"><div class="t">' + esc(name)
          + '</div><div class="sub">' + esc(say('pcAttNotHeld')) + '</div></div></div>';
        continue;
      }
      // The licence is not loaded until its row is ticked (photos.js rule 3): a picture nobody asked for is a request.
      var pic = lic && !a.ticked ? draw('doc', MARK)
        : '<img class="photo-img" src="' + esc(a.src) + '" alt="" referrerpolicy="no-referrer">';
      var subs = [];
      if (lic) subs.push(say('pcAttLicWhy'));
      if (pending[a.key]) subs.push(say('pcAttSending'));
      var sub = subs.length ? '<div class="sub">' + esc(subs.join(' · ')) + '</div>' : '';
      if (bigKeys[a.key]) sub += '<div class="sub pe-claim-bad">' + esc(say('pcAttTooBig')) + '</div>';
      out += '<label class="v2row pe-att"><span class="lead">' + pic + '</span><div class="txt"><div class="t">' + esc(name) + '</div>' + sub + '</div>'
        + '<div class="act"><input class="pe-tick" type="checkbox" data-pc-tick="' + esc(a.key) + '"' + (a.ticked ? ' checked' : '') + '></div></label>';
    }
    out += '</div>';
    if (damage < MAX_DAMAGE && typeof root.photoCapture === 'function') out += root.photoCapture(say('pcAttAdd'), 'pcPhoto');
    out += '<p class="pe-claim-src">' + esc(say('pcNoRc')) + '</p>';
    if (big) {
      var names = (big.items || []).map(function (x) { return x.name; }).join(', ');
      out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcTooBig', { mb: big.limitMb, names: names })) + '</span></p>';
    }
    return out;
  }

  function mailHtml(ctx) {
    var out = '<h3 class="pe-claim-h">' + esc(say('pcMail')) + '</h3>', p = ctx.preview;
    if (!p || ctx.pstate !== 'ok') {
      return out + '<p class="pe-claim-src">' + esc(say(ctx.offline ? 'pcMailOffline' : 'pcMailWait')) + '</p>';
    }
    return out + factPair(say('pcSubject'), p.subject || '', false)
      + '<details class="pe-claim-more"><summary>' + esc(say('pcSeeMail')) + '</summary><pre class="pe-claim-mail">' + esc(p.body || '') + '</pre></details>';
  }

  // The first reason Send cannot be pressed, in the spec's order (UI 2.6), or null.
  function whyNot(ctx) {
    if (!ctx.canSend) return { word: 'pcWhyPerm' };
    if (ctx.offline) return { word: 'pcWhyOffline', mark: 'offline' };
    if (ctx.preview && ctx.pstate === 'ok' && ctx.preview.mailSet === false) return { word: 'pcWhyNoMail' };
    var st = stoppersOf(ctx)[0];
    if (st) {
      if (st.code === 'no_insurer') return { word: 'pcWhyNoInsurer' };
      if (st.code === 'no_address') return { word: 'pcWhyNoAddress', vals: { insurer: st.insurer } };
      return { text: stopWords(st) + say('pcWhySeeAbove') };
    }
    /* Last: the server's preview, with its digest, for the draft as it is now. Send carries that digest and the
     * server sends only the mail it names, so what goes is what this screen showed (UI 13.6; review finding 3). */
    var p = ctx.preview;
    var held = !!(p && ctx.pstate === 'ok' && text(p.digest) && !ctx.stale);
    if (!held) return { word: ctx.pstate === 'failed' ? 'pcWhyNoPreview' : 'pcWhyChecking', again: ctx.pstate === 'failed' };
    return null;
  }

  function expiredOf(ctx) {
    var paper = paperOf(ctx), f = fieldsOf(ctx);
    var exp = paperDay((paper || {}).expiry);
    if (!exp || !num(f.accidentAt)) return null;
    var acc = ymd(f.accidentAt);
    return exp < acc ? { expiry: dayWords(exp), date: dayWords(acc) } : null;
  }

  function sendWords(ctx) {
    var ins = insurerOf(ctx);
    if (ctx.sending) return say('pcSending', { insurer: ins ? text(ins.name) : '' });
    if (!ins) return say('pcSendNoInsurer');
    var mail = text(ins.email);
    if (!isAddress(mail)) return say('pcSendNoAddress', { insurer: text(ins.name) });
    var ex = expiredOf(ctx);
    if (ex) return say('pcSendExpired', { expiry: ex.expiry, insurer: text(ins.name), address: mail });
    return say('pcSend', { insurer: text(ins.name), address: mail });
  }

  function failHtml(r) {
    if (!r) return '';
    if (r.kind === 'noanswer') {
      return '<div class="pe-claim-fail" data-pc-fail><p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcNoAnswer')) + '</span></p></div>';
    }
    if (r.kind === 'changed') {
      return '<div class="pe-claim-fail" data-pc-fail><p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcChanged')) + '</span></p></div>';
    }
    if (r.kind !== 'fail') return '';
    return '<div class="pe-claim-fail" data-pc-fail><p class="pe-claim-why"><span class="pe-claim-bad">' + draw('bad', SMALL) + '</span> <span>'
      + esc(r.words) + '</span></p><p class="pe-claim-src">' + esc(say('pcFailKept')) + '</p>'
      + (r.code === 'unauthorized' ? pcBtn('pcSignIn', say('pcSignIn'), '') : '') + '</div>';
  }

  function sendHtml(ctx) {
    // The mail went and the server could not save it: nothing here may send it again, or record it as told.
    if (ctx.result && ctx.result.kind === 'went') {
      return '<div class="pe-claim-fail" data-pc-went><p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>'
        + esc(say('pcWent', { address: ctx.result.address || '' })) + '</span></p></div>';
    }
    var out = failHtml(ctx.result);
    var ex = expiredOf(ctx);
    if (ex) out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcExpiredWhy', ex)) + '</span></p>';
    var why = ctx.sending ? null : whyNot(ctx);
    var off = ctx.sending || !!why;
    out += '<button type="button" class="btn btn-primary" data-pc="pcSend"' + (off ? ' aria-disabled="true"' : '') + '>'
      + draw('doc', SMALL) + ' ' + esc(sendWords(ctx)) + '</button>';
    if (why) {
      out += '<p class="pe-claim-why" tabindex="-1" data-pc-why>' + (why.mark ? draw(why.mark, SMALL) + ' ' : '')
        + '<span>' + esc(why.text != null ? why.text : say(why.word, why.vals)) + '</span></p>';
      if (why.again) out += pcBtn('pcAskAgain', say('pcAskAgain'), 'btn-quiet');
    }
    out += '<button type="button" class="btn btn-quiet" data-pc="pcTold"' + (ctx.sending ? ' aria-disabled="true"' : '') + '>' + esc(say('pcToldBtn')) + '</button>';
    /* UI 6.6: always pressable except while sending. A scratch nobody will claim otherwise sits on Attention for ever.
     * The owner marks it; a supervisor suggests it (owner-answers 6). With a suggestion waiting, its own buttons are
     * under the state line, and this one would be the same act twice. */
    var not = suggestOf(ctx.claim) ? null : (ctx.canNotClaim ? 'pcNotClaim' : (ctx.canSuggest ? 'pcSuggest' : null));
    if (not) out += '<button type="button" class="btn btn-quiet" data-pc="' + not + '"' + (ctx.sending ? ' aria-disabled="true"' : '') + '>' + esc(say(not)) + '</button>';
    return out;
  }

  function draftHtml(ctx) {
    // data-kept: every field here is kept on the device as it is typed, so the sheet's close asks nothing (overlay.js).
    return '<div class="v2form" data-sheet="claim" data-kept data-incident="' + esc(ctx.inc.id) + '">'
      + '<div data-pc-region="state">' + stateHtml(ctx) + '</div>'
      + '<div data-pc-region="suggest">' + suggestHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="stop">' + stopHtml(ctx) + '</div>'
      + '<fieldset class="v2form pe-claim-parts" data-pc-parts' + (ctx.sending ? ' disabled' : '') + '>'
      + '<div class="v2form" data-pc-region="to">' + toHtml(ctx) + '</div>'
      + '<div class="v2form">' + busHtml(ctx) + '</div>'
      + '<div class="v2form">' + whenHtml(ctx) + '</div>'
      + '<div class="v2form">' + driverHtml(ctx) + '</div>'
      + '<div class="v2form">' + whatHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="att">' + attHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="mail">' + mailHtml(ctx) + '</div>'
      + '</fieldset></div>'
      + '<div class="pe-claim-send" data-pc-region="send">' + sendHtml(ctx) + '</div>';
  }

  function claimNoHtml(ctx) {
    var c = ctx.claim || {}, out = '';
    if (c.claimNo && !ctx.claimNoEdit) {
      out += '<div><p class="pe-claim-src">' + esc(say('pcClaimNo')) + '</p><div class="pe-docnum"><p class="pe-claim-fact">' + esc(c.claimNo) + '</p>'
        + pcBtn('pcClaimNoChange', say('pcChange'), 'btn-quiet') + '</div>'
        + (c.claimNoBy || c.claimNoAt ? '<p class="pe-claim-src">' + esc(say('pcClaimNoBy', { name: userName(c.claimNoBy, ctx.users), date: dateWords(c.claimNoAt) })) + '</p>' : '')
        + '</div>';
      return out;
    }
    return '<label class="num"><span class="num-l">' + esc(say('pcClaimNo')) + '</span><input class="field" type="text" data-pc-field="claimNo" autocomplete="off"'
      + ' maxlength="' + CLAIM_NO_MAX + '" placeholder="' + esc(say('pcClaimNoPh')) + '" value="' + esc(c.claimNo || '') + '"></label>'
      + '<button type="button" class="btn" data-pc="pcClaimNoSave" aria-disabled="true">' + esc(say('pcClaimNoSave')) + '</button>';
  }

  function sentHtml(ctx) {
    var c = ctx.claim || {};
    var lines = (Array.isArray(c.sentAttached) && c.sentAttached.length) ? c.sentAttached.join('\n') : say('pcAttNone');
    var to = Array.isArray(c.sentTo) ? c.sentTo.join(', ') : text(c.sentTo);
    var cc = Array.isArray(c.sentCc) ? c.sentCc.join(', ') : text(c.sentCc);
    return '<div class="v2form" data-sheet="claim" data-incident="' + esc((ctx.inc && ctx.inc.id) || c.incidentId || '') + '">'
      + '<div data-pc-region="state">' + stateHtml(ctx) + '</div>'
      + '<div class="card pe-claim-facts" data-pc-record>'
      + factPair(say('pcSentBy'), c.sentByName || userName(c.sentBy, ctx.users), false)
      + factPair(say('pcSentAt'), dateWords(c.sentAt) + ', ' + hhmm(c.sentAt), false)
      + factPair(say('pcFrom'), c.sentFrom || '', false)
      + factPair(say('pcToAddr'), to, false)
      + factPair(say('pcCopyTo'), cc, false)
      + factPair(say('pcSubject'), c.sentSubject || '', false)
      + '<div><p class="pe-claim-src">' + esc(say('pcAttached')) + '</p><p class="pe-claim-fact pe-claim-lines">' + esc(lines) + '</p></div>'
      + '</div>'
      + '<p class="pe-claim-src">' + esc(say('pcAcceptedNote')) + '</p>'
      + '<details class="pe-claim-more"><summary>' + esc(say('pcWhatSent')) + '</summary><pre class="pe-claim-mail">' + esc(c.sentBody || '') + '</pre></details>'
      + '<div class="v2form" data-pc-region="claimno">' + claimNoHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="since">' + sinceHtml(ctx) + '</div></div>';
  }

  var HOW_WORD = { phone: 'pcToldPhone', portal: 'pcToldPortal', agent: 'pcToldAgent' };
  function toldHtml(ctx) {
    var c = ctx.claim || {};
    var how = HOW_WORD[c.toldHow] ? say(HOW_WORD[c.toldHow]) : '';
    return '<div class="v2form" data-sheet="claim" data-incident="' + esc((ctx.inc && ctx.inc.id) || c.incidentId || '') + '">'
      + '<div data-pc-region="state">' + stateHtml(ctx) + '</div>'
      + '<p class="pe-claim-fact">' + esc(say('pcToldBy', { name: userName(c.toldOtherWayBy, ctx.users), date: dateWords(c.toldOtherWayAt),
                                                            time: hhmm(c.toldOtherWayAt), how: how })) + '</p>'
      + (text(c.toldRef) ? '<p class="pe-claim-fact">' + esc(say('pcToldRefIs', { ref: text(c.toldRef) })) + '</p>' : '')
      + '<div class="v2form" data-pc-region="claimno">' + claimNoHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="since">' + sinceHtml(ctx) + '</div></div>';
  }

  /* NOT CLAIMED (UI 6.6): the badge, who and why, and the way back to a draft. No Send: the server refuses one
   * (contract 2.1), and the sheet does not offer what the server would refuse. For the same reason the way back is
   * drawn for the owner alone, who alone may clear it (owner-answers 6). */
  function notClaimedHtml(ctx) {
    var c = ctx.claim || {}, d = isClosed(c) || {};
    return '<div class="v2form" data-sheet="claim" data-incident="' + esc((ctx.inc && ctx.inc.id) || c.incidentId || '') + '">'
      + '<div data-pc-region="state">' + stateHtml(ctx) + '</div>'
      + '<p class="pe-claim-fact">' + esc(say('pcNotClaimLine', { why: text(d.why), name: closerName(d, ctx), date: dateWords(closerAt(d, c)) })) + '</p>'
      + (ctx.canNotClaim ? pcBtn('pcReopen', say('pcReopen'), 'btn-quiet') : '') + '</div>';
  }

  /* ---------- "What has happened since" (UI 6.2 to 6.4) ---------------- *
   * One region after the claim number, in three parts that redraw on their own: the steps, the follow-ups and the
   * close. Every write here is an ordinary record write on this device: it works offline and sends nothing to anyone.
   * WHO AND WHEN ARE THE SERVER'S (contract 0.8): nothing here writes a step's by/at or the closeLog. They are drawn
   * from the pulled record, and until it comes back, as this device's own: the person signed in, the record's time. */
  function closerName(d, ctx) { return d && d.by ? userName(d.by, ctx.users) : text((me() || {}).name); }
  function closerAt(d, cl) { return d && num(d.at) ? d.at : ((cl && cl.updatedAt) || null); }

  var STEP_WORD = { survey: 'pcStepSurvey', estimate: 'pcStepEstimate', approved: 'pcStepApproved', paid: 'pcStepPaid' };
  // Every field a step or close form draws (data-pc-sf), so the listener takes only its own.
  var SF_KEYS = { name: 1, phone: 1, date: 1, amount: 1, note: 1, how: 1, ref: 1, garage: 1, cashAmount: 1, cashDate: 1, why: 1 };

  function inr(n) {
    var F = root.fmt;
    if (!num(n)) return '';
    return F && typeof F.groupIndian === 'function' ? F.groupIndian(n) : String(Math.round(n));
  }
  /* A line built from a template with a part left empty ("{name}, {phone} · ..." with no phone) loses the empty part's
   * comma and any separator it leaves at either end, in either language. */
  function tidy(s) {
    return String(s).replace(/,(\s*)(?=,|·|$)/g, '$1').replace(/\s+/g, ' ')
      .replace(/^\s*[,·]\s*/, '').replace(/\s*[,·]\s*$/, '').replace(/^\s+|\s+$/g, '');
  }

  // A filled step's facts in one line (the row's .sub, UI 6.2).
  function stepLine(cl, key, now) {
    var s = stepOf(cl, key) || {};
    if (key === 'survey') {
      if (!dayStr(s.date)) return [text(s.name), text(s.phone)].filter(function (x) { return !!x; }).join(', ');
      return tidy(say(s.date > today(now) ? 'pcSurveyPlanned' : 'pcSurveyDone', { name: text(s.name), phone: text(s.phone), date: dayWords(s.date) }));
    }
    if (key === 'paid') {
      if (s.how === 'cashless') return say('pcCashLine', { garage: text(s.garage), date: dayWords(s.date) });
      var line = say('pcPaidLine', { amount: inr(s.amount), date: dayWords(s.date), ref: text(s.ref) }), cut = line.lastIndexOf(' · ');
      // No reference: the line stops before its " · ref" part (the same separator in both languages).
      return text(s.ref) || cut < 0 ? line : line.slice(0, cut);
    }
    var on = say('pcAmountOn', { amount: inr(s.amount), date: dayWords(s.date) });
    return key === 'approved' && text(s.note) ? on + ' · ' + text(s.note) : on;
  }

  function stepRowHtml(ctx, key, closed) {
    var cl = ctx.claim, has = stepFilled(cl, key);
    var lead = has ? '<span class="lead ok">' + draw('ok', MARK) + '</span>' : '<span class="lead dim">' + draw('clock', MARK) + '</span>';
    // A closed claim is read only until it is reopened (UI 12.13): its rows keep their facts and lose the button.
    var act = closed ? '' : '<div class="act"><button type="button" class="btn' + (has ? ' btn-quiet' : '') + '" data-pc="pcStepWrite" data-step="'
      + key + '">' + esc(say(has ? 'pcChange' : 'pcStepWrite')) + '</button></div>';
    return '<div class="v2row pc-step" data-pc-step="' + key + '">' + lead + '<div class="txt"><div class="t">' + esc(say(STEP_WORD[key]))
      + '</div><div class="sub">' + esc(has ? stepLine(cl, key, ctx.now) : say('pcNotYet')) + '</div></div>' + act + '</div>';
  }

  function sfield(word, key, type, value, extra) {
    return '<label class="num"><span class="num-l">' + esc(say(word)) + '</span><input class="field" type="' + type + '" data-pc-sf="' + key + '" value="'
      + esc(value == null ? '' : value) + '"' + (extra || '') + '></label>';
  }
  function sbox(word, key, value, max, ph) {
    return '<label class="num"><span class="num-l">' + esc(say(word)) + '</span><textarea class="field" rows="2" data-pc-sf="' + key + '" maxlength="' + max + '"'
      + (ph ? ' placeholder="' + esc(say(ph)) + '"' : '') + '>' + esc(value == null ? '' : value) + '</textarea></label>';
  }
  var MONEY = ' inputmode="numeric" autocomplete="off"';
  // Save, then the one reason it cannot be pressed, then Cancel (the told sheet's order).
  function formFoot(act, word, cls, problem) {
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-pc="' + act + '" data-pc-save' + (problem ? ' aria-disabled="true"' : '') + '>' + esc(say(word)) + '</button>'
      + '<p class="pe-err" data-pc-step-why>' + esc(problem ? say(problem) : '') + '</p>'
      + '<button type="button" class="btn btn-quiet" data-pc="pcStepCancel">' + esc(say('pcStepCancel')) + '</button>';
  }

  /* One step's fields, opened in place under its row (UI 6.2), drawn from what has been typed (ctx.fv), which starts
   * from the stored step. The estimate's amount starts from the stored amount or empty: "Our repair cost so far" is
   * shown under the row for comparison and is never put in this box (UX 6, "two currencies of truth"). */
  function stepFormHtml(ctx, key) {
    var v = ctx.fv || {}, out = '<div class="pc-step-form" data-pc-form="' + key + '">', p = stepProblem(key, v, ctx.now);
    if (key === 'survey') {
      out += sfield('pcSurveyName', 'name', 'text', v.name, ' maxlength="' + SURVEYOR_MAX + '" autocomplete="off"')
        + sfield('pcSurveyPhone', 'phone', 'tel', v.phone, ' maxlength="' + PHONE_MAX + '" autocomplete="off"');
      var ph = text((stepOf(ctx.claim, 'survey') || {}).phone);
      if (ph && /^[0-9 +-]+$/.test(ph) && !ctx.desk) out += '<p class="pe-claim-src"><a href="tel:' + esc(ph.replace(/\s+/g, '')) + '">' + esc(ph) + '</a></p>';
      out += sfield('pcSurveyDate', 'date', 'date', v.date, '');
    } else if (key === 'estimate') {
      out += sfield('pcEstAmount', 'amount', 'text', v.amount, MONEY) + sfield('pcStepDate', 'date', 'date', v.date, '');
    } else if (key === 'approved') {
      out += sfield('pcApprAmount', 'amount', 'text', v.amount, MONEY) + sfield('pcStepDate', 'date', 'date', v.date, '')
        + sfield('pcApprNote', 'note', 'text', v.note, ' maxlength="' + DEDUCT_MAX + '" autocomplete="off" placeholder="' + esc(say('pcApprNotePh')) + '"');
    } else if (key === 'paid') {
      var cash = v.how === 'cashless';
      // Native radios; switching draws the other way's fields from what was typed there, so nothing typed is lost.
      out += '<fieldset class="pc-pay"><legend class="sr-only">' + esc(say('pcStepPaid')) + '</legend>'
        + '<label><input type="radio" name="pcPayHow" value="us" data-pc-sf="how"' + (cash ? '' : ' checked') + '> <span>' + esc(say('pcPaidUs')) + '</span></label>'
        + '<label><input type="radio" name="pcPayHow" value="cashless" data-pc-sf="how"' + (cash ? ' checked' : '') + '> <span>' + esc(say('pcPaidCashless')) + '</span></label>'
        + '</fieldset>';
      out += cash
        ? sfield('pcPaidGarage', 'garage', 'text', v.garage, ' maxlength="' + GARAGE_MAX + '" autocomplete="off"')
          + sfield('pcPaidCashAmt', 'cashAmount', 'text', v.cashAmount, MONEY) + sfield('pcStepDate', 'cashDate', 'date', v.cashDate, '')
        : sfield('pcPaidAmount', 'amount', 'text', v.amount, MONEY) + sfield('pcStepDate', 'date', 'date', v.date, '')
          + sfield('pcPaidRef', 'ref', 'text', v.ref, ' maxlength="' + PAY_REF_MAX + '" autocomplete="off"');
    }
    return out + formFoot('pcStepSave', 'pcStepSave', 'btn-primary', p) + '</div>';
  }

  function repairHtml(ctx) {
    if (!ctx.rows) return '';                              // not read yet: no line, rather than a wrong one
    var r = repairSoFar(ctx.claim, ctx.inc, ctx.rows ? { jobcards: ctx.rows.jobcards, ledger: ctx.rows.ledger, garage: ctx.garage } : null);
    if (!r) return '';
    var reg = ctx.bus ? text(ctx.bus.regNo) || String(ctx.bus.id || '') : '';
    if (!r.cards && r.complete) return '<p class="pe-claim-src" data-pc-repair>' + esc(say('pcRepairNone', { reg: reg })) + '</p>';
    var line = say('pcRepairSoFar', { amount: num(r.total) ? inr(r.total) : '-', reg: reg, date: dayWords(r.since), n: r.cards });
    if (!r.complete) {
      // Card 5's note and its reasons, from the cost module's own words.
      var C = root.Cost, why = C && typeof C.leftWords === 'function' ? C.leftWords(r.left, root.w) : [];
      line += ' ' + [say('costNotComplete')].concat(why).filter(function (x) { return !!x; }).join('. ');
    }
    return '<p class="pe-claim-src" data-pc-repair>' + esc(line) + '</p>';
  }

  function stepsHtml(ctx) {
    var cl = ctx.claim || {}, closed = !!isClosed(cl), out = '<div class="card">', i;
    for (i = 0; i < STEPS.length; i++) {
      var key = STEPS[i];
      out += stepRowHtml(ctx, key, closed);
      if (key === 'estimate') out += repairHtml(ctx);      // under the estimate, always (UI 6.2)
      if (!closed && ctx.form === key) out += stepFormHtml(ctx, key);
    }
    out += '</div>';
    // Information only. Received above approved is not "less", so it is not said as such.
    var a = amountsOf(cl);
    if (a.approved !== null && a.received !== null && a.received < a.approved) {
      out += '<p class="pe-claim-why">' + draw('warn', SMALL) + ' <span>' + esc(say('pcShort', { diff: inr(a.approved - a.received) })) + '</span></p>';
    }
    return out;
  }

  /* Follow-ups (UI 6.3): the box, and the notes newest first as written, never edited or deleted (UX 5). A closed
   * claim shows the list and not the box. A note is drawn plain: no control of any kind on it. */
  function notesHtml(ctx) {
    var cl = ctx.claim || {}, incId = (ctx.inc && ctx.inc.id) || cl.incidentId, list = notesOf(incId, ctx.notes), i;
    if (isClosed(cl) && !list.length) return '';
    var out = '<h3 class="pe-claim-h">' + esc(say('pcFollow')) + '</h3>';
    if (!isClosed(cl)) {
      var typed = text(ctx.noteText);
      out += '<label class="num"><span class="num-l">' + esc(say('pcFollowWhat')) + '</span><textarea class="field" rows="2" maxlength="' + FOLLOW_MAX
        + '" data-pc-note="text" placeholder="' + esc(say('pcFollowPh')) + '">' + esc(ctx.noteText || '') + '</textarea></label>'
        + '<label class="num"><span class="num-l">' + esc(say('pcLookAgain')) + '</span><input class="field" type="date" data-pc-note="look" min="'
        + today(ctx.now) + '" value="' + esc(ctx.noteLook || '') + '"></label>'
        + '<button type="button" class="btn" data-pc="pcFollowAdd"' + (typed ? '' : ' aria-disabled="true"') + '>' + esc(say('pcFollowAdd')) + '</button>';
    }
    if (!list.length) return out;                         // no "no notes" line: the box is the invitation
    var shown = Math.min(list.length, ctx.notesShown || NOTES_PAGE), rows = '';
    for (i = 0; i < shown; i++) {
      var n = list[i], at = noteAt(n);
      var who = n.by ? userName(n.by, ctx.users) : text((me() || {}).name);
      var sub = tidy(who + ', ' + dateWords(at) + ' ' + (at ? hhmm(at) : '')) + (dayStr(n.lookAgain) ? say('pcLookOn', { date: dayWords(n.lookAgain) }) : '');
      // .pc-note-t on a span inside .t: `.v2row .t` holds its text to one line and outranks `.pc-note-t`, so on the
      // .t itself a note would lose its line breaks and be cut; on the span the note's own rule wins.
      rows += '<div class="v2row" data-pc-note-row="' + i + '" tabindex="-1"><div class="txt"><div class="t"><span class="pc-note-t">' + esc(text(n.text))
        + '</span></div><div class="sub">' + esc(sub) + '</div></div></div>';
    }
    out += '<div class="card" data-pc-notes>' + rows + '</div>';
    if (list.length > shown) out += pcBtn('pcMore', say('pcMore', { n: Math.min(NOTES_PAGE, list.length - shown) }), 'btn-quiet');
    return out;
  }

  /* Close the claim (UI 6.4). Settled is one press, which is its confirmation; it waits for Paid. Rejected and
   * Withdrawn open their fields in place, as a step does, one open at a time with the steps'. Closed: who closed it,
   * the reason, and Reopen. */
  function closeHtml(ctx) {
    var cl = ctx.claim || {}, d = isClosed(cl), out = '<h3 class="pe-claim-h">' + esc(say('pcCloseH')) + '</h3>';
    if (d) {
      // Closed: what closed it, not "Close the claim" over it.
      return '<p class="pe-claim-fact">' + esc(say('pcClosedBy', { name: closerName(d, ctx), date: dateWords(closerAt(d, cl)) })) + '</p>'
        + (text(d.why) ? '<p class="pe-claim-src">' + esc(text(d.why)) + '</p>' : '')
        + pcBtn('pcReopen', say('pcReopen'), 'btn-quiet');
    }
    var paid = stepFilled(cl, 'paid'), v = ctx.fv || {};
    out += '<div class="pc-close">'
      + '<button type="button" class="btn" data-pc="pcSettle"' + (paid ? '' : ' aria-disabled="true"') + '>' + esc(say('pcSettle')) + '</button>'
      + pcBtn('pcReject', say('pcReject'), '') + pcBtn('pcWithdraw', say('pcWithdraw'), '') + '</div>';
    if (!paid) out += '<p class="pe-err" data-pc-settle-why tabindex="-1">' + esc(say('pcSettleNeedPaid')) + '</p>';
    if (ctx.form === 'reject') {
      out += '<div class="pc-step-form" data-pc-form="reject">' + sfield('pcStepDate', 'date', 'date', v.date, '')
        + sbox('pcRejectWhy', 'why', v.why, WHY_MAX, '') + formFoot('pcRejectSave', 'pcRejectSave', 'btn-danger', stepProblem('reject', v, ctx.now)) + '</div>';
    } else if (ctx.form === 'withdraw') {
      out += '<div class="pc-step-form" data-pc-form="withdraw">' + sbox('pcWithdrawWhy', 'why', v.why, WHY_MAX, 'pcWithdrawPh')
        + formFoot('pcWithdrawSave', 'pcWithdrawSave', '', stepProblem('withdraw', v, ctx.now)) + '</div>';
    }
    return out;
  }

  function sinceHtml(ctx) {
    return '<h3 class="pe-claim-h">' + esc(say('pcSince')) + '</h3>'
      + '<div data-pc-region="steps">' + stepsHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="notes">' + notesHtml(ctx) + '</div>'
      + '<div class="v2form" data-pc-region="close">' + closeHtml(ctx) + '</div>';
  }

  /* The first reason a step's (or a close's) fields cannot be saved, or null: its required fields first, then what the
   * server would refuse (contract 4.3). Whole rupees: digits, with any commas or spaces typed between them. */
  function rupeesOf(s) {
    var t = String(s == null ? '' : s).replace(/[\s,₹]/g, '');
    return /^\d+$/.test(t) && Number(t) <= RUPEES_MAX ? Number(t) : null;
  }
  function stepProblem(key, v, now) {
    v = v || {};
    var blank = function (k) { return !text(v[k]); };
    if (key === 'survey') {
      if (blank('name') && !dayStr(v.date)) return 'pcSurveyNeed';
      if (!blank('phone') && !/^[0-9 +-]+$/.test(text(v.phone))) return 'pcSurveyPhoneBad';
      return null;
    }
    if (key === 'estimate' || key === 'approved' || (key === 'paid' && v.how !== 'cashless')) {
      if (blank('amount')) return key === 'estimate' ? 'pcEstNeed' : (key === 'approved' ? 'pcApprNeed' : 'pcPaidNeed');
      if (rupeesOf(v.amount) === null) return 'pcAmountBad';
      return dayStr(v.date) ? null : 'pcStepNeedDate';
    }
    if (key === 'paid') {
      if (blank('garage')) return 'pcPaidNeedGarage';
      if (!blank('cashAmount') && rupeesOf(v.cashAmount) === null) return 'pcAmountBad';
      return dayStr(v.cashDate) ? null : 'pcStepNeedDate';
    }
    if (key === 'reject') return blank('why') ? 'pcNeedWhy' : (dayStr(v.date) ? null : 'pcStepNeedDate');
    if (key === 'withdraw') return blank('why') ? 'pcNeedWhy' : null;
    return null;
  }
  // What a step's save writes: its own fields and nothing of who or when (contract 4.3, 0.8).
  function stepRecord(key, v) {
    if (key === 'survey') return { name: text(v.name).slice(0, SURVEYOR_MAX), phone: text(v.phone).slice(0, PHONE_MAX), date: dayStr(v.date) };
    if (key === 'estimate') return { amount: rupeesOf(v.amount), date: v.date };
    if (key === 'approved') return { amount: rupeesOf(v.amount), date: v.date, note: text(v.note).slice(0, DEDUCT_MAX) };
    if (v.how === 'cashless') return { how: 'cashless', garage: text(v.garage).slice(0, GARAGE_MAX), amount: text(v.cashAmount) ? rupeesOf(v.cashAmount) : null, date: v.cashDate };
    return { how: 'us', amount: rupeesOf(v.amount), date: v.date, ref: text(v.ref).slice(0, PAY_REF_MAX) };
  }
  // The fields a step opens with: what is stored, else empty, with "today" in a date the spec defaults (UI 6.2, 6.4).
  function formStart(key, cl, now) {
    var s = stepOf(cl, key) || {}, d = today(now);
    var amt = function (x) { return num(x) ? String(x) : ''; };
    if (key === 'survey') return { name: text(s.name), phone: text(s.phone), date: dayStr(s.date) || '' };
    if (key === 'estimate') return { amount: amt(s.amount), date: dayStr(s.date) || d };
    if (key === 'approved') return { amount: amt(s.amount), date: dayStr(s.date) || d, note: text(s.note) };
    if (key === 'paid') {
      var cash = s.how === 'cashless';
      return { how: cash ? 'cashless' : 'us', amount: cash ? '' : amt(s.amount), date: (!cash && dayStr(s.date)) || d, ref: text(s.ref),
               garage: text(s.garage), cashAmount: cash ? amt(s.amount) : '', cashDate: (cash && dayStr(s.date)) || d };
    }
    if (key === 'reject') return { date: d, why: '' };
    return { why: '' };
  }

  function goneHtml() {
    return typeof root.emptyState === 'function' ? root.emptyState(say('pcGone'), { icon: 'delete' })
      : '<p>' + esc(say('pcGone')) + '</p>';
  }

  function bodyHtml(ctx) {
    if (ctx.gone) return goneHtml();
    var st = stateOf(ctx.claim);
    if (st === 'sent') return sentHtml(ctx);
    if (st === 'told') return toldHtml(ctx);
    if (st === 'notclaimed') return notClaimedHtml(ctx);
    return draftHtml(ctx);
  }

  function titleOf(ctx) {
    var reg = ctx.bus ? text(ctx.bus.regNo) : '';
    if (reg) return say('pcTitle', { name: reg });
    return say('pcTitle', { name: ctx.driver ? text(ctx.driver.name) : '' });
  }

  // An attachment the server names ({key, name}), in this sheet's own words: the key says which kind, and a damage
  // photo's number is the one both sides count the same way (contract 11).
  function itemWords(it) {
    var k = text(it && it.key), m = /(\d+)\s*$/.exec(text(it && it.name));
    if (k === 'paper') return say('pcAttPaper');
    if (k === 'licFront') return say('pcAttLicFront');
    if (k === 'licBack') return say('pcAttLicBack');
    if ((k.slice(0, 4) === 'inc:' || k.slice(0, 3) === 'cl:') && m) return say('pcAttDamage', { n: Number(m[1]) });
    return null;
  }
  function itemsWords(items) {
    var list = Array.isArray(items) ? items : [], out = [], i;
    for (i = 0; i < list.length; i++) {
      var w = itemWords(list[i]);
      if (w == null) return say('pcItems', { n: list.length });
      out.push(w);
    }
    return out.join(', ');
  }
  // The field a bad_request names (contract 12.7), in this sheet's words, or null.
  var FIELD_WORD = { 'insurer email': 'pcClaimAddress', 'copy addresses': 'pcCopyTo', subject: 'pcSubject', note: 'pcWhat',
                     sender: 'pcFrom', address: 'pcToAddr' };
  function fieldWords(f) {
    f = text(f);
    if (!f) return null;
    if (has(FIELD_WORD, f)) return say(FIELD_WORD[f]);
    // An attachment's name is the server's value (claim_mail.py), matched here, never drawn: the sheet says its own words.
    switch (f) {
      case 'Insurance paper': return say('pcAttPaper');
      case 'Driving licence, front': return say('pcAttLicFront');
      case 'Driving licence, back': return say('pcAttLicBack');
    }
    var m = /^Damage photo (\d+)$/.exec(f);
    return m ? say('pcAttDamage', { n: Number(m[1]) }) : null;
  }

  // The words of a refusal, by code (contract 2.3): every code its own, and never the server's English (review
  // finding 6). `res.error` is not read here at all.
  function failWords(res) {
    var code = res && res.code, fw;
    switch (code) {
      case 'sent_not_recorded': return say('pcWent', { address: res.address || '' });
      case 'smtp_auth': return say('pcFailAuth');
      case 'smtp_no_tls': return say('pcFailNoTls');
      case 'smtp_unreachable': return say('pcFailReach');
      case 'smtp_address': return say('pcFailAddress', { address: res.address || '' });
      case 'smtp_too_large': return say('pcFailBig');
      case 'smtp_other': return say('pcFailMailOther');
      case 'too_large': return say('pcFailTooLarge', { mb: num(res.limitMb) ? res.limitMb : '' });
      case 'mail_not_set': return say('pcFailNoMail');
      case 'no_permission': return say('pcFailPerm');
      case 'sending': return text(res.byName) ? say('pcFailSending', { name: text(res.byName) }) : say('pcFailSendingAnon');
      case 'photo_not_on_server': return say('pcFailNotOurs', { names: itemsWords(res.items) });
      case 'attachment_unreachable': return say('pcFailUnreach', { names: itemsWords(res.items) });
      case 'bad_request': fw = fieldWords(res.field); return fw ? say('pcFailBad', { field: fw }) : say('pcFailBadNone');
      case 'incident_not_on_server': return say('pcFailNotYet');
      case 'not_an_accident': return say('pcFailNotAcc');
      case 'told_other_way': return say('pcFailTold');
      // A stale sheet's Send on a claim closed as not claimed (contract 2.1), in the spec's pcFailOther.
      case 'not_claimed': return say('pcFailOther', { words: say('pcClosedNot') });
      case 'incident_gone': return say('pcGone');
      case 'preview_changed': return say('pcChanged');
      case 'no_answer': return say('pcNoAnswer');
      case 'unauthorized': return say('pcFailSignIn');
      case 'rate_limited': return say('pcFailBusy');
      case 'server_error': return say('pcFailServer');
    }
    var sw = (STOP_CODES.indexOf(code) >= 0 || code === 'uploading') ? stopWords(res) : '';
    if (sw) return say('pcFailOther', { words: sw });
    return say('pcFailUnknown', { code: String(code || '') });
  }

  /* ====================================================================== *
   * THE OPEN SHEET: its state, its reads and writes, its listeners
   * ====================================================================== */

  var cur = null;            // the claim sheet on the page, or null
  var results = {};          // incidentId -> the last press's answer, kept across a close (UI 2.5)
  var inFlight = {};         // incidentId -> true while its Send request is out
  var keepTimer = null, askTimer = null, checkTimer = null, pollTimer = null;
  var askSeq = 0;

  function ctxOf(c) {
    return { inc: c.inc, claim: c.sentClaim || c.claim, bus: c.bus, driver: c.driver, garage: c.garage, users: c.users,
             vals: { draft: c.draft, date: c.date, time: c.time }, preview: c.preview, pstate: c.pstate,
             canSend: can('sendClaim'), canNotClaim: can('notClaim'), canSuggest: can('suggestNotClaim'), offline: offline(), sending: !!inFlight[c.incId], result: results[c.incId] || null,
             uploading: c.uploading || 0, pendingKeys: c.pendingKeys || {}, now: now(), insChange: c.insChange, fixBus: c.fixBus,
             keptAt: c.keptAt || (c.claim && c.claim.updatedAt) || null, linkState: c.linkState, gone: c.gone,
             stale: (c.pgen || 0) !== (c.gen || 0),
             claimNoEdit: c.claimNoEdit,
             notes: c.notes || [], rows: c.rows || null, form: c.form || null, fv: c.fv || null,
             noteText: c.noteText || '', noteLook: c.noteLook || '', notesShown: c.notesShown || NOTES_PAGE, desk: isDesk() };
  }
  function isDesk() { var B = root.Boot; try { return !!(B && typeof B.density === 'function' && B.density() === 'desk'); } catch (e) { return false; } }

  function bodyEl() { return cur && cur.dlg && cur.dlg.querySelector ? cur.dlg.querySelector('.ov-body') : null; }
  function regionEl(name) { return cur && cur.dlg && cur.dlg.querySelector ? cur.dlg.querySelector('[data-pc-region="' + name + '"]') : null; }
  function mountState() {
    var el = cur && cur.dlg && cur.dlg.querySelector ? cur.dlg.querySelector('[data-pc-state]') : null;
    if (!el) return;
    var t = root.requestAnimationFrame || function (fn) { return root.setTimeout(fn, 16); };
    t(function () { t(function () { if (el.setAttribute) el.setAttribute('data-mounted', ''); }); });
  }
  function drawAll() {
    var b = bodyEl();
    if (!cur || !b) return;
    var C = ctxOf(cur);
    b.innerHTML = bodyHtml(C);
    registerBusPicker();
    mountState();
  }
  // The parts that follow a kept change, drawn again in place: the fields being typed in are never redrawn.
  function repaint(names) {
    if (!cur) return;
    var C = ctxOf(cur), i;
    var fns = { state: stateHtml, suggest: suggestHtml, stop: stopHtml, to: toHtml, att: attHtml, mail: mailHtml, send: sendHtml, claimno: claimNoHtml,
                since: sinceHtml, steps: stepsHtml, notes: notesHtml, close: closeHtml };
    for (i = 0; i < names.length; i++) {
      var el = regionEl(names[i]);
      if (el && fns[names[i]]) el.innerHTML = fns[names[i]](C);
    }
    if (names.indexOf('state') >= 0) mountState();
    if (names.indexOf('stop') >= 0) registerBusPicker();
  }

  function registerBusPicker() {
    var P = root.Picker;
    if (!cur || !cur.fixBus || !P || typeof P.source !== 'function') return;
    P.source(BUS_PICK, function () {
      return (cur && cur.buses || []).filter(function (b) { return b && !b._deleted; })
        .map(function (b) { return { id: b.id, label: text(b.regNo) || String(b.id) }; });
    });
  }

  /* Which ticked photos are still in this phone's queue (UI 2.1 part 2's "still uploading" stopper). Only the phone
   * knows its queue: Sync.ownPhoto says whether a picture on a record is this phone's and not on the server yet. */
  function uploadingOf(c) {
    var S = sync(), out = { n: 0, keys: {} };
    if (!S || typeof S.ownPhoto !== 'function' || !c.inc) return out;
    var f = resolve(c.inc, c.claim, c.draft), list = attachmentsFor(c.inc, f, null, null), i;
    for (i = 0; i < list.length; i++) {
      var a = list[i];
      if (a.kind !== 'damage' || !a.src || String(a.src).slice(0, 5) !== 'data:') continue;
      var own = false;
      try {
        own = a.key.slice(0, 4) === 'inc:'
          ? (Array.isArray(c.inc.photos) && c.inc.photos.indexOf(a.src) >= 0 && S.ownPhoto('incidents', c.inc, 'photos', a.src))
          : S.ownPhoto('claims', c.claim || { id: claimIdOf(c.incId) }, 'photos', a.src);
      } catch (e) { own = false; }
      if (own) { out.keys[a.key] = true; if (a.ticked) out.n++; }
    }
    return out;
  }

  function load(incId) {
    var cid = claimIdOf(incId);
    return Promise.all([get('incidents', incId), get('claims', cid), get('meta', 'garage'), all('buses'), all('users')]).then(function (r) {
      var inc = r[0], cl = r[1];
      var o = { inc: inc && !inc._deleted ? inc : null, claim: cl && !cl._deleted ? cl : null, garage: r[2], buses: r[3], users: r[4] };
      // A sent or told claim outlives its incident (UX 6): drawn from the claim alone.
      if (!o.inc && o.claim && stateOf(o.claim) !== 'draft') o.inc = { id: incId, driverId: o.claim.driverId, busId: o.claim.busId };
      return o;
    });
  }

  /* What "What has happened since" reads beyond the claim: its follow-ups and, for "Our repair cost so far", the job
   * cards and the ledger. Read only for a claim the insurer has been told about, the only kind that draws them. A store
   * that cannot be read is null, never [], so the repair cost says "not read" rather than a smaller number. */
  function allOrNull(store) {
    var D = db();
    if (!D || typeof D.all !== 'function') return Promise.resolve(null);
    return Promise.resolve(D.all(store)).then(function (r) { return r || []; }, function () { return null; });
  }
  function sinceRows(c) {
    var st = stateOf(c.sentClaim || c.claim);
    if (st !== 'sent' && st !== 'told') return Promise.resolve(null);
    var cost = !!resolve(c.inc, c.claim, null).busId;
    return Promise.all([allOrNull(NOTE_STORE), cost ? allOrNull('jobcards') : null, cost ? allOrNull('ledger') : null]).then(function (r) {
      c.notes = notesOf(c.incId, r[0] || []);
      c.rows = { jobcards: r[1], ledger: r[2] };
    });
  }

  function busOf(c) {
    var f = resolve(c.inc, c.claim, c.draft), i;
    for (i = 0; i < (c.buses || []).length; i++) if (c.buses[i] && c.buses[i].id === f.busId && !c.buses[i]._deleted) return c.buses[i];
    return null;
  }

  function open(incId) {
    register();
    if (!incId || !can('logIncident')) return null;
    var V = overlay();
    if (!V || typeof V.openSheet !== 'function') return null;
    stopTimers();
    var dlg = V.openSheet(say('pcTitle', { name: '' }), typeof root.skeleton === 'function' ? root.skeleton(4) : '', { onClose: onClosed });
    var c = { incId: incId, dlg: dlg, draft: {}, touched: {}, pstate: 'none', preview: null };
    cur = c;
    wire(dlg);
    return load(incId).then(function (o) {
      if (cur !== c) return c;
      if (!o.inc) { c.gone = true; c.inc = { id: incId }; drawAll(); return c; }
      c.inc = o.inc; c.claim = o.claim; c.garage = o.garage; c.buses = o.buses; c.users = o.users;
      var rs = results[incId];
      if (rs && rs.kind === 'sent' && !(c.claim && c.claim.sentAt)) c.sentClaim = rs.claim;
      c.bus = busOf(c);
      return Promise.all([get('drivers', c.inc.driverId), sinceRows(c)]).then(function (r) {
        if (cur !== c) return c;
        var d = r[0];
        c.driver = d && !d._deleted ? d : null;
        var up = uploadingOf(c); c.uploading = up.n; c.pendingKeys = up.keys;
        retitle();
        drawAll();
        if (stateOf(c.sentClaim || c.claim) === 'draft') { askPreview(); pollUploads(); }
        return c;
      });
    });
  }

  function retitle() {
    if (!cur || !cur.dlg || !cur.dlg.querySelector) return;
    var t = cur.dlg.querySelector('.ov-title');
    if (t) t.textContent = titleOf(ctxOf(cur));
  }

  function stopTimers() {
    root.clearTimeout(keepTimer); root.clearTimeout(askTimer); root.clearTimeout(checkTimer); root.clearTimeout(pollTimer);
    keepTimer = askTimer = checkTimer = pollTimer = null;
  }
  function onClosed() {
    if (!cur) return;
    if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(cur); }
    stopTimers();
    cur = null;
  }

  /* ---------- the draft, kept as it is typed -------------------------- */

  function draftNow(c) {
    // The stored claim's draft fields, then what was touched here: what a write would carry (contract 4.1).
    var out = {}, keys = ['busId', 'accidentAt', 'place', 'note', 'photos', 'attach'], i;
    for (i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (has(c.draft, k)) out[k] = c.draft[k];
      else if (c.claim && has(c.claim, k)) out[k] = c.claim[k];
    }
    return out;
  }
  /* The draft, or what the server builds it from, has moved: the preview held is of another draft until the next one
   * comes back, so Send is off meanwhile. Drawn again only on the move from pressable to not, not on every key. */
  function edited(c) {
    if (!c) return;
    var was = (c.pgen || 0) === (c.gen || 0);
    c.gen = (c.gen || 0) + 1;
    if (was && cur === c) repaint(['send']);
  }
  function keepSoon() {
    root.clearTimeout(keepTimer);
    var c = cur;
    edited(c);
    keepTimer = root.setTimeout(function () { keepTimer = null; keepNow(c); }, KEEP_MS);
  }
  function keepNow(c) {
    var D = db();
    if (!c || !D || typeof D.put !== 'function' || !Object.keys(c.draft).length) return Promise.resolve(null);
    var u = me() || {};
    return get('claims', claimIdOf(c.incId)).then(function (stored) {
      var base = stored && !stored._deleted ? stored : null;
      if (base && stateOf(base) !== 'draft') return null;          // sent or told meanwhile: nothing to keep
      var rec = base ? copy(base) : { id: claimIdOf(c.incId), incidentId: c.incId, driverId: (c.inc && c.inc.driverId) || null };
      var k;
      for (k in c.draft) if (has(c.draft, k)) rec[k] = c.draft[k];
      var t = now();
      rec.updatedAt = t;
      if (!base) { rec.createdAt = t; rec._createdBy = u.id || null; }
      return Promise.resolve(D.put('claims', rec)).then(function () {
        c.claim = rec; c.keptAt = t;
        if (cur === c) { repaint(['state']); askSoon(); }
        return rec;
      });
    }).catch(function () { return null; });
  }

  /* ---------- the server's preview (UI 13.6) -------------------------- */

  function askSoon() { edited(cur); root.clearTimeout(askTimer); askTimer = root.setTimeout(askPreview, 300); }
  function askPreview() {
    var c = cur, S = sync();
    if (!c || stateOf(c.claim) !== 'draft') return;
    if (offline() || !S || typeof S.claimPreview !== 'function') { c.pstate = 'offline'; repaint(['mail', 'send']); return; }
    var seq = ++askSeq, gen = c.gen || 0;
    if (c.pstate !== 'ok') c.pstate = 'asking';
    repaint(['send']);
    root.clearTimeout(checkTimer);
    // Past nine seconds the preview is slow, and Send still waits for it: it sends only a mail this screen has shown.
    checkTimer = root.setTimeout(function () { if (cur === c && c.pstate === 'asking') { c.pstate = 'slow'; repaint(['send']); } }, CHECK_MS);
    Promise.resolve(S.claimPreview(c.incId, draftNow(c))).then(function (res) {
      if (cur !== c || seq !== askSeq) return;
      res = res || {};
      if (res.ok) {
        c.preview = res; c.pstate = 'ok'; c.pgen = gen;
        if (res.state && res.state !== 'draft') { reloadInto(c); return; }
        if (res.wentNotRecorded) {
          results[c.incId] = { kind: 'went', address: text(res.wentNotRecorded.to), at: res.wentNotRecorded.at };
          drawAll();
          return;
        }
        // The server has not yet got a link or a paper this device holds: asked again shortly, a few times.
        var local = stoppersOf(ctxOf(c)).map(function (s) { return s.code; });
        var behind = (res.stoppers || []).some(function (s) { return s.code !== 'too_many_photos' && local.indexOf(s.code) < 0; });
        if (behind && (c.retries = (c.retries || 0) + 1) <= 5) askTimer = root.setTimeout(askPreview, POLL_MS);
      } else if (res.code === 'incident_gone') {
        c.gone = true; drawAll(); return;
      } else {
        c.pstate = res.code === 'no_answer' ? 'slow' : 'failed';
      }
      repaint(['stop', 'att', 'mail', 'send']);
    });
  }

  function reloadInto(c) {
    return load(c.incId).then(function (o) {
      if (cur !== c) return;
      if (!o.inc) { c.gone = true; drawAll(); return; }
      c.inc = o.inc; c.claim = o.claim; c.garage = o.garage; c.buses = o.buses; c.users = o.users;
      c.bus = busOf(c);
      var up = uploadingOf(c); c.uploading = up.n; c.pendingKeys = up.keys;
      return sinceRows(c).then(function () { if (cur === c) { retitle(); drawAll(); } });
    });
  }

  // A ticked photo still uploading: looked at again until it has gone, then the parts it holds up drawn again.
  function pollUploads() {
    root.clearTimeout(pollTimer);
    var c = cur;
    if (!c || !(c.uploading > 0 || Object.keys(c.pendingKeys || {}).length)) return;
    pollTimer = root.setTimeout(function () {
      if (cur !== c) return;
      Promise.all([get('incidents', c.incId), get('claims', claimIdOf(c.incId))]).then(function (r) {
        if (cur !== c) return;
        if (r[0] && !r[0]._deleted) c.inc = r[0];
        if (r[1] && !r[1]._deleted) c.claim = r[1];
        var was = c.uploading, up = uploadingOf(c);
        c.uploading = up.n; c.pendingKeys = up.keys;
        if (was !== up.n) { repaint(['stop', 'att', 'send']); askSoon(); }
        pollUploads();
      });
    }, POLL_MS);
  }

  /* ---------- Send (UI 2.5) -------------------------------------------- */

  function press(btn) {
    var c = cur, S = sync();
    if (!c) return;
    var C = ctxOf(c);
    if (inFlight[c.incId]) return;
    if (C.result && C.result.kind === 'went') return;     // the mail went: nothing here sends it again
    if (whyNot(C)) { var w = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-pc-why]') : null; if (w && w.focus) w.focus(); return; }
    if (!S || typeof S.claimSend !== 'function') return;
    var ins = insurerOf(C), incId = c.incId, gen = c.gen || 0;
    delete results[incId];
    inFlight[incId] = true;
    var parts = c.dlg.querySelector ? c.dlg.querySelector('[data-pc-parts]') : null;
    if (parts) parts.disabled = true;
    repaint(['suggest', 'send']);
    var go = function () {
      return Promise.resolve(S.claimSend(incId, draftNow(c), c.preview && c.preview.digest)).then(function (res) { answered(c, incId, res || {}, ins, gen); },
        function () { answered(c, incId, { ok: false, code: 'no_answer' }, ins, gen); });
    };
    // A change still waiting to be kept is kept first, so the server holds what the person saw.
    if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(c).then(go, go); } else go();
    void btn;
  }

  function answered(c, incId, res, ins, gen) {
    delete inFlight[incId];
    var S = sync(), here = cur === c;
    if (res.ok && res.sent) {
      results[incId] = { kind: 'sent', claim: res.claim, already: !!res.already, byName: res.sentByName, at: res.sentAt };
      c.sentClaim = res.claim || null;
      // Not DB.put: that would mark it this device's write and push it back (contract 2.2). The pull brings it.
      if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick brings it */ } }
      var name = ins ? text(ins.name) : '';
      if (res.already) toast(say('pcAlreadySent', { name: res.sentByName || '', time: num(res.sentAt) ? hhmm(res.sentAt) : '' }), 'warn');
      else toast(say('pcSentToast', { insurer: name }), 'ok');
      if (here) {
        drawAll();
        // Now a told claim: what "What has happened since" reads (its follow-ups, the bus's job cards) is read.
        sinceRows(c).then(function () { if (cur === c) repaint(['since']); });
      }
      return;
    }
    var code = res.code;
    if (code === 'incident_gone') { delete results[incId]; c.gone = true; if (here) drawAll(); return; }
    if (code === 'told_other_way') { delete results[incId]; if (here) reloadInto(c); return; }
    if (code === 'no_answer') results[incId] = { kind: 'noanswer' };
    else if (code === 'sent_not_recorded') {
      results[incId] = { kind: 'went', address: res.address || (ins ? text(ins.email) : ''), at: res.sentAt };
      toast(failWords(res), 'warn');
      if (here) drawAll();
      return;
    } else if (code === 'preview_changed') {
      results[incId] = { kind: 'changed' };
      if (res.preview) { c.preview = res.preview; c.pstate = 'ok'; if (gen === (c.gen || 0)) c.pgen = gen; }
    } else {
      results[incId] = { kind: 'fail', code: code, words: failWords(res),
                         tooBig: code === 'too_large' ? { limitMb: res.limitMb, items: res.items || [] } : null };
      toast(results[incId].words, 'bad');
    }
    if (!here) return;
    var parts = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-pc-parts]') : null;
    if (parts) parts.disabled = false;
    repaint(['suggest', 'stop', 'att', 'mail', 'send']);
  }

  /* ---------- the insurer chosen for this policy (UI 2.1 part 3) -------- */

  function linkInsurer(c, insurerId) {
    var D = db(), policy = text((paperInForce(c.bus) || {}).number);
    if (!D || !policy || !insurerId || offline()) return;
    c.linkState = 'saving'; repaint(['to']);
    get('meta', 'garage').then(function (g0) {
      var g = g0 ? copy(g0) : { key: 'garage' };
      if (g._redacted) throw new Error('a copy without its money fields');
      g.key = 'garage';
      var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
      links[policyKey(policy)] = insurerId;
      g.policyInsurer = links;
      return Promise.resolve(D.put('meta', g)).then(function () { return g; });
    }).then(function (g) {
      if (cur !== c) return;
      c.garage = g; c.linkState = 'kept'; c.insChange = false; c.retries = 0;
      var S = sync(); if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } }
      repaint(['to', 'stop', 'send', 'state']); askSoon();
    }, function () {
      if (cur !== c) return;
      c.linkState = null; repaint(['to']);
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* ---------- photos added on the claim (UI 2.1 part 8) ---------------- */

  function addPhoto(input) {
    var c = cur, V = overlay(), D = db();
    var file = input && input.files && input.files[0];
    if (!c || !file || !V || typeof V.shrinkPhoto !== 'function' || !D) return;
    V.shrinkPhoto(file, 900).then(function (data) {
      try { input.value = ''; } catch (e) { /* the next choice still fires */ }
      if (!data || cur !== c) return;
      var list = (resolve(c.inc, c.claim, c.draft).photos || []).slice();
      if (incidentPhotos(c.inc).length + list.length >= MAX_DAMAGE) return;
      list.push(data);
      c.draft.photos = list;
      var S = sync();
      // Kept now, not in half a second: the photo is on its record, marked as this phone's, before it is queued.
      root.clearTimeout(keepTimer); keepTimer = null;
      keepNow(c).then(function (rec) {
        if (!rec) return;
        if (S && typeof S.markTaken === 'function') { try { S.markTaken(rec, 'photos', data); } catch (e) { /* still on the claim */ } }
        if (S && typeof S.queuePhoto === 'function') { try { S.queuePhoto('claims', rec.id, 'photos', data); } catch (e) { /* still on the claim */ } }
        var up = uploadingOf(c); c.uploading = up.n; c.pendingKeys = up.keys;
        repaint(['stop', 'att', 'send']);
        pollUploads();
      });
    });
  }

  /* ---------- the listeners, on the dialog itself ---------------------- */

  function wire(dlg) {
    if (!dlg || typeof dlg.addEventListener !== 'function') return;
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('input', onInput);
    dlg.addEventListener('change', onChange);
    dlg.addEventListener('focusout', onBlur);
    dlg.addEventListener('picker-change', onPick);
  }

  function readBoxes(c) {
    var q = function (k) { var e = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-pc-field="' + k + '"]') : null; return e ? String(e.value == null ? '' : e.value) : null; };
    return { date: q('date'), time: q('time'), place: q('place'), note: q('note') };
  }

  /* What is typed in an open step's fields, kept as it is typed: Save writes it, the paid radio redraws from it, and
   * the button's state and its one reason follow it in place (the fields being typed in are never redrawn). */
  function onStepField(c, t) {
    var k = t.getAttribute('data-pc-sf');
    if (!k || !c.form || !c.fv || !has(SF_KEYS, k)) return false;
    if (t.type === 'radio' && !t.checked) return true;
    c.fv[k] = String(t.value == null ? '' : t.value);
    if (k === 'how') { repaint(['steps']); focusIn('[data-pc-form="paid"] input[value="' + (c.fv.how === 'cashless' ? 'cashless' : 'us') + '"]'); return true; }
    var form = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-pc-form="' + c.form + '"]') : null;
    if (!form || !form.querySelector) return true;
    var p = stepProblem(c.form, c.fv, now());
    var b = form.querySelector('[data-pc-save]'), why = form.querySelector('[data-pc-step-why]');
    if (b && b.getAttribute('data-busy') !== 'true') { if (p) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    if (why) why.textContent = p ? say(p) : '';
    return true;
  }
  // The follow-up box: its id is minted the first time it is typed into after it was last cleared (contract 4.2).
  function onNoteField(c, t) {
    var k = t.getAttribute('data-pc-note');
    if (k !== 'text' && k !== 'look') return false;
    if (k === 'look') { c.noteLook = String(t.value || ''); return true; }
    c.noteText = String(t.value || '').slice(0, FOLLOW_MAX);
    if (text(c.noteText)) noteIdFor(c.incId);
    var b = c.dlg && c.dlg.querySelector ? c.dlg.querySelector('[data-pc="pcFollowAdd"]') : null;
    if (b && b.getAttribute('data-busy') !== 'true') { if (text(c.noteText)) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
    return true;
  }

  function onInput(ev) {
    var t = ev && ev.target, c = cur;
    if (!c || !t || !t.getAttribute) return;
    if (onStepField(c, t) || onNoteField(c, t)) return;
    var k = t.getAttribute('data-pc-field');
    if (k === 'claimNo') { claimNoButton(); return; }
    if (k === 'place') c.draft.place = String(t.value || '').slice(0, PLACE_MAX);
    else if (k === 'note') c.draft.note = String(t.value || '').slice(0, NOTE_MAX);
    else if (k === 'date' || k === 'time') {
      var b = readBoxes(c), at = fromBoxes(b.date, b.time);
      c.date = b.date; c.time = b.time;
      if (at === null) return;                 // an emptied box is put back on blur
      c.draft.accidentAt = at;
      repaint(['state', 'stop', 'send']);
    } else return;
    keepSoon();
  }

  function onBlur(ev) {
    var t = ev && ev.target, c = cur;
    if (!c || !t || !t.getAttribute) return;
    var k = t.getAttribute('data-pc-field');
    if (k !== 'date' && k !== 'time') return;
    if (String(t.value || '') !== '') return;
    // Both boxes always hold a value: an emptied one gets the incident's back (UI 2.1 part 5).
    var at = num(c.inc && c.inc.at) ? c.inc.at : null;
    if (at === null) return;
    t.value = k === 'date' ? ymd(at) : hhmm(at);
    var b = readBoxes(c), v = fromBoxes(b.date, b.time);
    c.date = b.date; c.time = b.time;
    if (v !== null) { c.draft.accidentAt = v; repaint(['state', 'stop', 'send']); keepSoon(); }
  }

  function onChange(ev) {
    var t = ev && ev.target, c = cur;
    if (!c || !t || !t.getAttribute) return;
    // A date box or a radio says it changed here and not always on input.
    if (onStepField(c, t) || onNoteField(c, t)) return;
    var key = t.getAttribute('data-pc-tick');
    if (key) {
      var f = resolve(c.inc, c.claim, c.draft), ticks = copy(f.attach);
      ticks[key] = !!t.checked;
      c.draft.attach = ticks;
      // A licence ticked now is the first moment its picture may load (photos.js rule 3).
      if (key === 'licFront' || key === 'licBack') repaint(['att']);
      var up = uploadingOf(c); c.uploading = up.n; c.pendingKeys = up.keys;
      repaint(['stop', 'send']);
      keepSoon();
      return;
    }
    if (t.hasAttribute && t.hasAttribute('data-pc-insurer')) { linkInsurer(c, t.value); return; }
    if (t.type === 'file' && t.getAttribute('name') === 'pcPhoto') {
      /* The screen under the sheet listens for every file input on the document (people.js takePhoto, buses.js's own
       * onChange) and would file this photo as ITS photo; the claim's damage photo is the claim's alone. */
      if (ev.stopPropagation) ev.stopPropagation();
      addPhoto(t);
      return;
    }
  }

  function onPick(ev) {
    var d = ev && ev.detail, c = cur;
    if (!c || !d || d.name !== BUS_PICK || !d.id) return;
    c.draft.busId = d.id;
    c.fixBus = false;
    c.bus = busOf(c);
    root.clearTimeout(keepTimer); keepTimer = null;
    keepNow(c);
    retitle(); drawAll(); askSoon();
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    var el = t.closest('[data-pc]');
    if (!el) return;
    var act = el.getAttribute('data-pc');
    if (!has(ACTS, act)) return;
    if (ev.preventDefault) ev.preventDefault();
    try { ACTS[act](el); } catch (e) { if (root.console && root.console.error) root.console.error('[v2] claim: ' + act, e); }
  }

  function claimNoButton() {
    var c = cur;
    if (!c || !c.dlg || !c.dlg.querySelector) return;
    var box = c.dlg.querySelector('[data-pc-field="claimNo"]'), b = c.dlg.querySelector('[data-pc="pcClaimNoSave"]');
    if (!box || !b) return;
    var v = text(box.value), was = text((c.sentClaim || c.claim || {}).claimNo);
    if (!v || v === was) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  }

  function saveClaimNo(el) {
    var c = cur, D = db();
    if (!c || !D || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('data-busy') === 'true') return;
    var box = c.dlg.querySelector('[data-pc-field="claimNo"]');
    var v = text(box && box.value).slice(0, CLAIM_NO_MAX);
    if (!v) return;
    el.setAttribute('data-busy', 'true'); el.setAttribute('aria-disabled', 'true'); el.textContent = say('pcSaving');
    var u = me() || {};
    get('claims', claimIdOf(c.incId)).then(function (stored) {
      var base = stored || c.sentClaim || c.claim;
      if (!base || stateOf(base) === 'draft') throw new Error('a claim number is written once the insurer has been told');
      var rec = copy(base), t = now();
      rec.claimNo = v; rec.claimNoBy = u.id || null; rec.claimNoAt = t; rec.updatedAt = t;
      return Promise.resolve(D.put('claims', rec)).then(function () { return rec; });
    }).then(function (rec) {
      if (cur !== c) return;
      c.claim = rec; if (c.sentClaim) c.sentClaim = rec; c.claimNoEdit = false;
      // The claim number is a stage (UI 6.1): the state line's badge moves with it.
      repaint(['claimno', 'state']);
      toast(say('pcClaimNoSaved'), 'ok');
    }, function () {
      el.removeAttribute('data-busy'); el.removeAttribute('aria-disabled'); el.textContent = say('pcClaimNoSave');
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* ---------- "What has happened since": its writes (UI 6.2 to 6.4) ----- */

  function focusIn(sel) {
    var c = cur, e = c && c.dlg && c.dlg.querySelector ? c.dlg.querySelector(sel) : null;
    if (e && typeof e.focus === 'function') { try { e.focus(); } catch (x) { /* focus is a courtesy */ } }
  }

  /* The claim read again, changed, written back whole: the claim number's write (saveClaimNo above). `may` says
   * whether the record as stored may take this change; when it may not, nothing is written and the caller is told
   * what is stored. A claim another device has moved on (closed, reopened) is then drawn as it stands. One this
   * device has not got back as told (sent from here, not pulled yet) is a failure, as the claim number's is: written
   * now, the device's draft would be pushed over the server's sent record. */
  function writeClaim(c, may, change) {
    var D = db();
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    return get('claims', claimIdOf(c.incId)).then(function (stored) {
      if (!stored) throw new Error('no claim on this device');
      if (!may(stored)) return { rec: stored, wrote: false };
      var rec = copy(stored);
      change(rec);
      rec.updatedAt = now();
      return Promise.resolve(D.put('claims', rec)).then(function () { return { rec: rec, wrote: true }; });
    });
  }
  function isTold(cl) { var s = stateOf(cl); return s === 'sent' || s === 'told'; }
  function needTold(r) { if (!r.wrote && !isTold(r.rec)) throw new Error('the insurer has not been told on this device yet'); return r; }
  // What was stored, or written, becomes what the sheet draws; the server's held answer is no longer needed for it.
  function landed(c, r) { if (r.rec) { c.claim = r.rec; if (isTold(r.rec)) c.sentClaim = null; } }

  function busy(el) {
    if (!el || el.getAttribute('aria-disabled') === 'true' || el.getAttribute('data-busy') === 'true') return false;
    el.setAttribute('data-busy', 'true'); el.setAttribute('aria-disabled', 'true'); el.textContent = say('pcSaving');
    return true;
  }
  function unbusy(el, word) { el.removeAttribute('data-busy'); el.removeAttribute('aria-disabled'); el.textContent = say(word); }

  // Write or Change: that step's fields in place, the one open form (another closes, its typing dropped). UI 6.2.
  function openForm(key) {
    var c = cur;
    if (!c || isClosed(c.sentClaim || c.claim)) return;
    c.form = key;
    c.fv = formStart(key, c.sentClaim || c.claim, now());
    repaint(['steps', 'close']);
    focusIn('[data-pc-form="' + key + '"] input, [data-pc-form="' + key + '"] textarea');
  }
  function closeForm() {
    var c = cur;
    if (!c) return;
    var was = c.form;
    c.form = null; c.fv = null;
    repaint(['steps', 'close']);
    if (STEPS.indexOf(was) >= 0) focusIn('[data-pc-step="' + was + '"] [data-pc="pcStepWrite"]');
  }

  function saveStep(el) {
    var c = cur, key = c && c.form;
    if (!c || STEPS.indexOf(key) < 0 || !c.fv || stepProblem(key, c.fv, now())) return;
    if (!busy(el)) return;
    var put = stepRecord(key, c.fv);
    writeClaim(c, function (s) { return isTold(s) && !isClosed(s); }, function (rec) { rec[key] = put; }).then(needTold).then(function (r) {
      if (cur !== c) return;
      landed(c, r);
      c.form = null; c.fv = null;
      repaint(['state', 'steps', 'close']);
      focusIn('[data-pc-step="' + key + '"] [data-pc="pcStepWrite"]');
      if (r.wrote) toast(say('pcStepSaved'), 'ok');
    }, function () {
      // The fields stay open as typed (UI 6.2).
      unbusy(el, 'pcStepSave');
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* Settled, Rejected, Withdrawn (UI 6.4): `closed` written as { how, date, why }. Its who and when, and the
   * closeLog entry, are the server's (contract 6.3 step 4). The state line then carries the closing badge. */
  function closeAs(el, how, vals, word) {
    var c = cur;
    if (!c || !busy(el)) return;
    var put = { how: how, date: dayStr(vals.date) || today(now()), why: text(vals.why).slice(0, WHY_MAX) };
    writeClaim(c, function (s) { return isTold(s) && !isClosed(s) && (how !== 'settled' || stepFilled(s, 'paid')); },
               function (rec) { rec.closed = put; }).then(needTold).then(function (r) {
      if (cur !== c) return;
      landed(c, r);
      c.form = null; c.fv = null;
      repaint(['state', 'since']);
      focusIn('[data-pc-state]');
      if (r.wrote) toast(say('pcClosedToast'), 'ok');
    }, function () {
      unbusy(el, word);
      toast(say('pcSaveFailed'), 'bad');
    });
  }
  function settle(el) {
    var c = cur;
    if (!c) return;
    // Pressed while it waits for Paid: the reason is said, not a write (UI 6.4).
    if (el.getAttribute('aria-disabled') === 'true') { focusIn('[data-pc-settle-why]'); return; }
    closeAs(el, 'settled', {}, 'pcSettle');
  }
  function closeWith(el, key, how, word) {
    var c = cur;
    if (!c || c.form !== key || !c.fv || stepProblem(key, c.fv, now())) return;
    closeAs(el, how, c.fv, word);
  }

  /* Reopen: `closed: null`, one press. The server keeps the closing in closeLog and adds the reopening to it. A claim
   * not claimed goes back to a draft, and the claim mail's Attention row with it if its window still runs (UI 6.6). Only
   * the owner takes that one back, and by doing so he has answered the suggestion behind it: it is cleared with it, or
   * it would come back asking him what he has just decided (owner-answers 6). */
  function mayReopen(cl) { return !!isClosed(cl) && (stateOf(cl) !== 'notclaimed' || can('notClaim')); }
  function reopen(el) {
    var c = cur;
    if (!c || !mayReopen(c.sentClaim || c.claim) || !busy(el)) return;
    writeClaim(c, mayReopen, function (rec) {
      if (stateOf(rec) === 'notclaimed' && rec.notClaimSuggest) rec.notClaimSuggest = null;
      rec.closed = null;
    }).then(function (r) {
      if (cur !== c) return;
      landed(c, r);
      if (r.wrote) toast(say('pcReopened'), 'ok');
      // Back to a draft (a not-claimed claim): drawn as a draft is opened, its preview asked for.
      if (stateOf(c.claim) === 'draft') { reloadInto(c).then(function () { if (cur === c) { askPreview(); pollUploads(); } }); return; }
      repaint(['state', 'since']);
      focusIn('[data-pc-state]');
    }, function () {
      unbusy(el, 'pcReopen');
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* A FOLLOW-UP (UI 6.3; contract 4.2) is a record of its own in claimnotes, written once with DB.put and never again:
   * no edit, no delete. Its id is minted when its box is first typed into after a clear and kept until the note has
   * been written, so a double press, or a press again after a failure, is the same one note. */
  var noteIds = {};
  function noteIdFor(incId) {
    if (!noteIds[incId]) noteIds[incId] = 'cn-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    return noteIds[incId];
  }
  function addNote(incidentId, words, lookAgain) {
    var D = db(), t = text(words).slice(0, FOLLOW_MAX);
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    if (!incidentId || !t) return Promise.reject(new Error('a follow-up says what happened'));
    var rec = { id: noteIdFor(incidentId), claimId: claimIdOf(incidentId), incidentId: incidentId, text: t, lookAgain: dayStr(lookAgain) };
    return Promise.resolve(D.put(NOTE_STORE, rec)).then(function () { delete noteIds[incidentId]; return rec; });
  }
  function followAdd(el) {
    var c = cur;
    if (!c || !text(c.noteText) || isClosed(c.sentClaim || c.claim) || !busy(el)) return;
    addNote(c.incId, c.noteText, c.noteLook).then(function (rec) {
      if (cur !== c) return;
      c.notes = [rec].concat(c.notes || []);
      c.noteText = ''; c.noteLook = '';
      repaint(['notes']);
      focusIn('[data-pc-note="text"]');
      toast(say('pcFollowAdded'), 'ok');
    }, function () {
      unbusy(el, 'pcFollowAdd');
      toast(say('pcSaveFailed'), 'bad');
    });
  }
  function moreNotes() {
    var c = cur;
    if (!c) return;
    var from = c.notesShown || NOTES_PAGE;
    c.notesShown = from + NOTES_PAGE;
    repaint(['notes']);
    focusIn('[data-pc-note-row="' + from + '"]');
  }

  /* ---------- "Not claiming this one" (UI 6.6; owner-answers 6) --------- *
   * A small sheet in place of the claim's, as "Told" is. The owner's writes closed: { how: 'notclaimed', why } on a
   * claim neither sent nor told (the server refuses it on a told one, contract 6.3); the supervisor's writes
   * notClaimSuggest: { why } on the same claim, and its by and at are the server's. The claim sheet re-opens on it. */
  var notClaiming = null;    // its incident id, while it is open
  var NOT_MODES = {
    mark: { cap: 'notClaim', title: 'pcNotClaim', label: 'pcNotClaimWhy', save: 'pcNotClaimSave', done: 'pcNotClaimed' },
    suggest: { cap: 'suggestNotClaim', title: 'pcSuggest', label: 'pcSuggestWhy', save: 'pcSuggestSave', done: 'pcSuggested' }
  };

  // `why` is what the box starts with: the suggested reason when the owner marks what a supervisor suggested.
  function notClaimSheetHtml(mode, why) {
    var m = NOT_MODES[mode] || NOT_MODES.mark, start = text(why);
    return '<form class="v2form" data-sheet="notclaim">'
      + '<p class="pe-label">' + esc(say(m.label)) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('pcWithdrawWhy')) + '</span><textarea class="field" rows="3" maxlength="' + WHY_MAX
      + '" data-pc-nc="why" placeholder="' + esc(say('pcNotClaimPh')) + '">' + esc(start) + '</textarea></label>'
      + '<button type="button" class="btn btn-primary pe-wide" data-pc="' + m.save + '"' + (start ? '' : ' aria-disabled="true"') + '>' + esc(say(m.save)) + '</button>'
      + '<p class="pe-err" data-pc-nc-why>' + esc(start ? '' : say('pcNeedWhy')) + '</p>'
      + '<button type="button" class="btn btn-quiet pe-wide" data-pc="pcBack">' + esc(say('pcBackToClaim')) + '</button></form>';
  }

  function notClaimOpen(mode) {
    var c = cur, V = overlay(), m = NOT_MODES[mode];
    if (!c || !V || inFlight[c.incId] || !can(m.cap)) return;
    var incId = c.incId, start = mode === 'mark' ? text((suggestOf(c.claim) || {}).why) : '';
    if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(c); }
    stopTimers();
    cur = null;
    notClaiming = incId;
    var dlg = V.openSheet(say(m.title), notClaimSheetHtml(mode, start), { onClose: function () { if (notClaiming === incId) { notClaiming = null; open(incId); } } });
    if (!dlg || !dlg.addEventListener) return;
    var why = function () { var e = dlg.querySelector ? dlg.querySelector('[data-pc-nc="why"]') : null; return e ? text(e.value) : ''; };
    dlg.addEventListener('click', function (ev) {
      var t = ev && ev.target, el = t && t.closest ? t.closest('[data-pc]') : null;
      if (!el) return;
      var a = el.getAttribute('data-pc');
      if (a === 'pcBack') { if (ev.preventDefault) ev.preventDefault(); notClaiming = null; open(incId); }
      if (a === m.save) { if (ev.preventDefault) ev.preventDefault(); saveNotClaim(el, incId, why(), mode); }
    });
    dlg.addEventListener('input', function () {
      var b = dlg.querySelector ? dlg.querySelector('[data-pc="' + m.save + '"]') : null, w = dlg.querySelector ? dlg.querySelector('[data-pc-nc-why]') : null;
      var has = !!why();
      if (b && b.getAttribute('data-busy') !== 'true') { if (has) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
      if (w) w.textContent = has ? '' : say('pcNeedWhy');
    });
    var box = dlg.querySelector ? dlg.querySelector('[data-pc-nc="why"]') : null;
    if (box && typeof box.focus === 'function') { try { box.focus(); } catch (e) { /* focus is a courtesy */ } }
  }

  function saveNotClaim(el, incId, why, mode) {
    var D = db(), m = NOT_MODES[mode];
    if (!D || !can(m.cap) || !text(why) || !busy(el)) return;
    Promise.all([get('claims', claimIdOf(incId)), get('incidents', incId)]).then(function (r) {
      var base = r[0] && !r[0]._deleted ? r[0] : null, inc = r[1];
      // Told or sent meanwhile, or already not claimed: nothing to write; the claim sheet shows what it is.
      if (base && stateOf(base) !== 'draft') return base;
      // Somebody else's suggestion came in while this one was being typed: his stands, and the sheet shows it.
      if (mode === 'suggest' && suggestOf(base)) return base;
      var rec = base ? copy(base) : { id: claimIdOf(incId), incidentId: incId, driverId: (inc && inc.driverId) || null };
      var t = now(), reason = text(why).slice(0, WHY_MAX);
      if (mode === 'suggest') rec.notClaimSuggest = { why: reason };
      else rec.closed = { how: 'notclaimed', date: null, why: reason };
      rec.busId = resolve(inc, base, null).busId;
      rec.updatedAt = t;
      if (!base) rec.createdAt = t;
      return Promise.resolve(D.put('claims', rec)).then(function () { toast(say(m.done), 'ok'); return rec; });
    }).then(function () {
      notClaiming = null;
      open(incId);
    }, function () {
      unbusy(el, m.save);
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* The suggestion cleared (notClaimSuggest: null): withdrawn by a supervisor, or not taken up by the owner, who then
   * goes on to Send. A claim marked or told meanwhile is drawn as it stands, and nothing is written over it. */
  function clearSuggest(el, cap, word, done, next) {
    var c = cur;
    if (!c || inFlight[c.incId] || !can(cap) || !busy(el)) return;
    writeClaim(c, function (s) { return !!suggestOf(s); }, function (rec) { rec.notClaimSuggest = null; }).then(function (r) {
      if (cur !== c) return;
      landed(c, r);
      if (r.wrote) toast(say(done), 'ok');
      if (stateOf(c.claim) !== 'draft') { reloadInto(c); return; }
      repaint(['suggest', 'send']);
      focusIn('[data-pc="' + next + '"]');
    }, function () {
      unbusy(el, word);
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* ---------- "Told the insurer another way" (UI 3.1) ------------------ */

  var told = null;           // the told sheet's incident id, while it is open

  function toldSheetHtml(at) {
    var opts = '<option value="" disabled selected>' + esc(say('pcToldHowPh')) + '</option>'
      + '<option value="phone">' + esc(say('pcToldPhone')) + '</option>'
      + '<option value="portal">' + esc(say('pcToldPortal')) + '</option>'
      + '<option value="agent">' + esc(say('pcToldAgent')) + '</option>';
    return '<form class="v2form" data-sheet="claimtold">'
      + '<p class="pe-label">' + esc(say('pcToldWhy')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('pcToldHow')) + '</span><select class="select" data-pc-told="how">' + opts + '</select></label>'
      + '<label class="num"><span class="num-l">' + esc(say('pcToldRef')) + '</span><input class="field" type="text" data-pc-told="ref" maxlength="' + REF_MAX
      + '" autocomplete="off" placeholder="' + esc(say('pcToldRefPh')) + '"></label>'
      + '<p class="pe-claim-h">' + esc(say('pcToldWhen')) + '</p>'
      + '<div class="pe-claim-when"><label class="num"><span class="num-l">' + esc(say('pcDate')) + '</span><input class="field" type="date" data-pc-told="date" value="' + esc(ymd(at)) + '"></label>'
      + '<label class="num"><span class="num-l">' + esc(say('pcTime')) + '</span><input class="field" type="time" data-pc-told="time" value="' + esc(hhmm(at)) + '"></label></div>'
      + '<span class="pe-err" data-pc-told-err role="alert" hidden></span>'
      + '<button type="button" class="btn btn-primary pe-wide" data-pc="pcToldSave" aria-disabled="true">' + esc(say('pcToldSave')) + '</button>'
      + '<p class="pe-err" data-pc-told-why>' + esc(say('pcToldNeedHow')) + '</p>'
      + '<button type="button" class="btn btn-quiet pe-wide" data-pc="pcBack">' + esc(say('pcBackToClaim')) + '</button></form>';
  }

  function toldOpen() {
    var c = cur, V = overlay();
    if (!c || !V || inFlight[c.incId]) return;
    var incId = c.incId;
    if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(c); }
    stopTimers();
    cur = null;
    told = incId;
    var dlg = V.openSheet(say('pcToldBtn'), toldSheetHtml(now()), { onClose: function () { if (told === incId) { told = null; open(incId); } } });
    if (dlg && dlg.addEventListener) {
      dlg.addEventListener('click', function (ev) {
        var t = ev && ev.target, el = t && t.closest ? t.closest('[data-pc]') : null;
        if (!el) return;
        var a = el.getAttribute('data-pc');
        if (a === 'pcBack') { if (ev.preventDefault) ev.preventDefault(); told = null; open(incId); }
        if (a === 'pcToldSave') { if (ev.preventDefault) ev.preventDefault(); saveTold(dlg, el, incId); }
      });
      var re = function () { toldCheck(dlg); };
      dlg.addEventListener('change', re);
      dlg.addEventListener('input', re);
    }
  }

  function toldVals(dlg) {
    var q = function (k) { var e = dlg.querySelector ? dlg.querySelector('[data-pc-told="' + k + '"]') : null; return e ? String(e.value == null ? '' : e.value) : ''; };
    return { how: q('how'), ref: q('ref'), at: fromBoxes(q('date'), q('time')) };
  }
  function toldProblem(v) {
    if (!HOW_WORD[v.how]) return 'pcToldNeedHow';
    if (v.at === null || v.at > now() + FUTURE_MS) return 'pcToldFuture';
    return null;
  }
  function toldCheck(dlg) {
    if (!dlg || !dlg.querySelector) return null;
    var v = toldVals(dlg), p = toldProblem(v);
    var b = dlg.querySelector('[data-pc="pcToldSave"]'), why = dlg.querySelector('[data-pc-told-why]'), err = dlg.querySelector('[data-pc-told-err]');
    if (b && b.getAttribute('data-busy') !== 'true') { if (p) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    if (why) why.textContent = p === 'pcToldNeedHow' ? say('pcToldNeedHow') : '';
    if (err) { err.textContent = p === 'pcToldFuture' ? say('pcToldFuture') : ''; err.hidden = p !== 'pcToldFuture'; }
    return p;
  }

  function saveTold(dlg, el, incId) {
    var D = db();
    if (!D || toldCheck(dlg) || el.getAttribute('data-busy') === 'true') return;
    var v = toldVals(dlg), u = me() || {};
    el.setAttribute('data-busy', 'true'); el.setAttribute('aria-disabled', 'true'); el.textContent = say('pcSaving');
    Promise.all([get('claims', claimIdOf(incId)), get('incidents', incId)]).then(function (r) {
      var base = r[0] && !r[0]._deleted ? r[0] : null, inc = r[1];
      if (base && stateOf(base) !== 'draft') return base;
      var rec = base ? copy(base) : { id: claimIdOf(incId), incidentId: incId, driverId: (inc && inc.driverId) || null };
      var t = now();
      rec.toldOtherWayAt = v.at; rec.toldHow = v.how; rec.toldRef = text(v.ref).slice(0, REF_MAX); rec.toldOtherWayBy = u.id || null;
      // The resolved bus goes with it, so the bus page's list can reach a told claim whose incident is gone (contract 6.5).
      rec.busId = resolve(inc, base, null).busId;
      rec.updatedAt = t;
      if (!base) rec.createdAt = t;
      return Promise.resolve(D.put('claims', rec)).then(function () { return rec; });
    }).then(function () {
      told = null;
      toast(say('pcToldSaved'), 'ok');
      open(incId);
    }, function () {
      el.removeAttribute('data-busy'); el.removeAttribute('aria-disabled'); el.textContent = say('pcToldSave');
      toast(say('pcSaveFailed'), 'bad');
    });
  }

  /* ---------- leaving the sheet to fix a stopper ---------------------- */

  function fixPaper() {
    var c = cur, R = root.Router;
    if (!c || !c.bus || !R || typeof R.go !== 'function') return;
    var incId = c.incId, busId = c.bus.id;
    if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(c); }
    var V = overlay();
    stopTimers(); cur = null;
    if (V && typeof V.closeSheet === 'function') V.closeSheet();
    // The bus's page, its papers card in view, with a "Back to the claim" control (buses.js reads `claim`).
    R.go('buses', { busId: busId, tab: 'papers', claim: incId });
  }

  var ACTS = {
    pcSend: press,
    pcAskAgain: function () { askPreview(); },
    // The session ran out: the sheet closes (its draft is kept on the device as typed) and the PIN pad asks for it.
    pcSignIn: function () {
      var V = overlay(), B = root.Boot;
      if (V && typeof V.closeSheet === 'function') { try { V.closeSheet(); } catch (e) { /* the PIN pad still comes */ } }
      if (B && typeof B.signInAgain === 'function') B.signInAgain();
    },
    pcTold: function () { toldOpen(); },
    pcFixBus: function () { if (cur) { cur.fixBus = true; repaint(['stop']); registerBusPicker(); } },
    pcFixPaper: fixPaper,
    pcAddInsurer: function () {
      var c = cur; if (!c) return;
      insurerSheet({ fromClaim: c.incId, link: text((paperInForce(c.bus) || {}).number) });
    },
    pcOpenInsurer: function (el) {
      var c = cur; if (!c) return;
      insurerSheet({ fromClaim: c.incId, id: el.getAttribute('data-ins') });
    },
    pcChange: function () { if (cur) { cur.insChange = true; cur.linkState = null; repaint(['to']); } },
    pcClaimNoSave: saveClaimNo,
    pcClaimNoChange: function () { if (cur) { cur.claimNoEdit = true; repaint(['claimno']); claimNoButton(); } },
    // What has happened since (UI 6.2 to 6.4) and not claiming (UI 6.6).
    pcStepWrite: function (el) { openForm(el.getAttribute('data-step')); },
    pcStepSave: saveStep,
    pcStepCancel: closeForm,
    pcFollowAdd: followAdd,
    pcMore: moreNotes,
    pcSettle: settle,
    pcReject: function () { openForm('reject'); },
    pcRejectSave: function (el) { closeWith(el, 'reject', 'rejected', 'pcRejectSave'); },
    pcWithdraw: function () { openForm('withdraw'); },
    pcWithdrawSave: function (el) { closeWith(el, 'withdraw', 'withdrawn', 'pcWithdrawSave'); },
    pcReopen: reopen,
    pcNotClaim: function () { notClaimOpen('mark'); },
    pcSuggest: function () { notClaimOpen('suggest'); },
    pcSuggestDrop: function (el) { clearSuggest(el, 'suggestNotClaim', 'pcSuggestDrop', 'pcSuggestDropped', 'pcSuggest'); },
    pcClaimIt: function (el) { clearSuggest(el, 'notClaim', 'pcClaimIt', 'pcClaimingIt', 'pcSend'); }
  };

  /* ====================================================================== *
   * INSURERS (UI 5): the list sheet and one insurer
   * ====================================================================== */

  function insurerRowSub(ins) {
    var mail = text(ins.email);
    if (!isAddress(mail)) return '<div class="sub pe-claim-warn">' + draw('warn', 14) + ' ' + esc(say('meInsNoMail')) + '</div>';
    return '<div class="sub">' + esc(say('meInsRowSub', { address: mail, hours: windowHours(ins) })) + '</div>';
  }
  function listHtml(g) {
    var list = insurersOf(g).slice().sort(function (a, b) { return text(a.name).localeCompare(text(b.name)); }), out = '', i;
    if (!list.length) {
      out += typeof root.emptyState === 'function' ? root.emptyState(say('meInsNone'), { icon: 'doc', hint: say('meInsNoneHint') })
        : '<p>' + esc(say('meInsNone')) + '</p>';
    }
    for (i = 0; i < list.length; i++) {
      out += '<button type="button" class="v2row" data-pc="meInsOpen" data-ins="' + esc(list[i].id) + '"><span class="lead">' + draw('doc', MARK) + '</span>'
        + '<div class="txt"><div class="t">' + esc(text(list[i].name)) + '</div>' + insurerRowSub(list[i]) + '</div></button>';
    }
    return '<div data-sheet="insurers">' + out + '<button type="button" class="btn me-wide" data-pc="meInsAdd">' + draw('add', SMALL) + ' ' + esc(say('meInsAdd')) + '</button></div>';
  }

  function insurers() {
    register();
    if (!can('garageSetup')) return null;
    if (offline()) { toast(say('meInsOffline'), 'warn'); return null; }
    var V = overlay();
    if (!V || typeof V.openSheet !== 'function') return null;
    return get('meta', 'garage').then(function (g) {
      if (g && g._redacted) return null;
      var dlg = V.openSheet(say('meIns'), listHtml(g));
      if (dlg && dlg.addEventListener) {
        dlg.addEventListener('click', function (ev) {
          var t = ev && ev.target, el = t && t.closest ? t.closest('[data-pc]') : null;
          if (!el) return;
          var a = el.getAttribute('data-pc');
          if (a === 'meInsAdd') { if (ev.preventDefault) ev.preventDefault(); insurerSheet({}); }
          if (a === 'meInsOpen') { if (ev.preventDefault) ev.preventDefault(); insurerSheet({ id: el.getAttribute('data-ins') }); }
        });
      }
      return dlg;
    });
  }

  function insurerFormHtml(ins, g, buses, isNew) {
    var links = (g && g.policyInsurer) || {}, mine = [], k, i;
    if (!isNew) for (k in links) if (has(links, k) && links[k] === ins.id) mine.push(k);
    var rows = '';
    for (i = 0; i < mine.length; i++) {
      var on = '';
      for (var j = 0; j < (buses || []).length; j++) {
        var b = buses[j], p = b && !b._deleted ? paperInForce(b) : null;
        if (p && policyKey(p.number) === mine[i]) { on = text(b.regNo) || String(b.id); break; }
      }
      rows += '<div class="v2row"><span class="lead">' + draw('doc', MARK) + '</span><div class="txt"><div class="t">' + esc(mine[i]) + '</div>'
        + '<div class="sub">' + esc(on || say('meInsPolicyNoBus')) + '</div></div></div>';
    }
    var hours = num(ins.hours) ? String(ins.hours) : '';
    var cc = Array.isArray(ins.cc) ? ins.cc.join(', ') : '';
    var field = function (word, key, val, extra) {
      return '<label class="num"><span class="num-l">' + esc(say(word)) + '</span><input class="field" data-ins-field="' + key + '" value="' + esc(val) + '"' + extra + '></label>';
    };
    return '<form class="v2form" data-sheet="insurer" data-ins="' + esc(ins.id) + '">'
      + field('meInsName', 'name', text(ins.name), ' type="text" autocomplete="off" maxlength="120" placeholder="' + esc(say('meInsNamePh')) + '"')
      + field('meInsMail', 'email', text(ins.email), ' type="email" autocomplete="off" inputmode="email"')
      + field('meInsCc', 'cc', cc, ' type="text" autocomplete="off" inputmode="email"')
      + '<p class="me-note">' + esc(say('meInsCcHint')) + '</p>'
      + field('meInsHours', 'hours', hours, ' type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"')
      + '<p class="me-note">' + esc(say('meInsHoursHint')) + '</p>'
      + (isNew ? '' : '<p class="pe-claim-h">' + esc(say('meInsPolicies')) + '</p>' + (rows ? '<div class="card">' + rows + '</div>' : '<p class="me-note">' + esc(say('meInsPoliciesNone')) + '</p>'))
      + '<p class="me-note" data-g-why></p>'
      + '<button type="button" class="btn btn-primary me-wide" data-pc="meInsSave">' + esc(say('meInsSave')) + '</button>'
      + (isNew ? '' : '<button type="button" class="btn btn-danger me-wide" data-pc="meInsRemove">' + esc(say('meInsRemove')) + '</button>')
      + '</form>';
  }

  function mintId() { return 'ins-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  /* opts: { id: an insurer to change, fromClaim: the incident whose claim re-opens after, link: a policy number to link
   * a new insurer to (the claim's "No insurers are set up yet" fix) } */
  function insurerSheet(opts) {
    register();
    opts = opts || {};
    if (!can('garageSetup')) return null;
    if (offline()) { toast(say('meInsOffline'), 'warn'); return null; }
    var V = overlay();
    if (!V || typeof V.openSheet !== 'function') return null;
    var from = opts.fromClaim || null;
    if (from && cur) { if (keepTimer) { root.clearTimeout(keepTimer); keepTimer = null; keepNow(cur); } stopTimers(); cur = null; }
    return Promise.all([get('meta', 'garage'), all('buses')]).then(function (r) {
      var g = r[0] || { key: 'garage' };
      if (g._redacted) return null;
      var list = insurersOf(g), ins = null, i;
      for (i = 0; i < list.length; i++) if (list[i].id === opts.id) ins = list[i];
      var isNew = !ins;
      // The id is minted as the sheet opens (contract 4.3), so two presses of Save are one insurer.
      if (!ins) ins = { id: mintId(), name: '', email: '', cc: [], hours: null };
      var html = insurerFormHtml(ins, g, r[1], isNew)
        + (from ? '<button type="button" class="btn btn-quiet me-wide" data-pc="pcBack">' + esc(say('pcBackToClaim')) + '</button>' : '');
      var dlg = V.openSheet(isNew ? say('meInsAdd') : text(ins.name), html);
      if (!dlg || !dlg.addEventListener) return dlg;
      var recheck = function () { insurerCheck(dlg, list, ins.id); };
      dlg.addEventListener('input', recheck);
      dlg.addEventListener('click', function (ev) {
        var t = ev && ev.target, el = t && t.closest ? t.closest('[data-pc]') : null;
        if (!el) return;
        var a = el.getAttribute('data-pc');
        if (ev.preventDefault && (a === 'meInsSave' || a === 'meInsRemove' || a === 'pcBack')) ev.preventDefault();
        if (a === 'pcBack' && from) open(from);
        if (a === 'meInsSave') saveInsurer(dlg, el, ins, isNew, list, opts);
        if (a === 'meInsRemove') removeInsurer(ins, g, opts);
      });
      insurerCheck(dlg, list, ins.id);
      return dlg;
    });
  }

  function insurerVals(dlg) {
    var q = function (k) { var e = dlg.querySelector ? dlg.querySelector('[data-ins-field="' + k + '"]') : null; return e ? String(e.value == null ? '' : e.value) : ''; };
    return { name: q('name'), email: q('email'), cc: q('cc'), hours: q('hours') };
  }
  function insurerCheck(dlg, list, selfId) {
    if (!dlg || !dlg.querySelector) return null;
    var p = insurerProblem(insurerVals(dlg), list, selfId);
    var why = dlg.querySelector('[data-g-why]'), b = dlg.querySelector('[data-pc="meInsSave"]');
    if (why) why.textContent = p ? say(p.word, { mail: p.arg || '' }) : '';
    ['name', 'email', 'cc', 'hours'].forEach(function (k) {
      var e = dlg.querySelector('[data-ins-field="' + k + '"]');
      if (!e || !e.setAttribute) return;
      if (p && p.field === k) e.setAttribute('aria-invalid', 'true'); else e.removeAttribute('aria-invalid');
    });
    if (b && b.getAttribute('data-busy') !== 'true') { if (p) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
    return p;
  }

  // The insurer as it is written: the sheet's values over what it was.
  function insurerRecord(ins, v) {
    var h = text(v.hours);
    return { id: ins.id, name: text(v.name).slice(0, 120), email: text(v.email), cc: ccList(v.cc), hours: h ? Number(h) : null };
  }

  // meta/garage read again, only the insurers part (and a link) changed, written back whole (UI 5.3 "The write").
  function writeGarage(change) {
    var D = db();
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    return get('meta', 'garage').then(function (g0) {
      if (g0 && g0._redacted) throw new Error('a copy without its money fields');
      var g = g0 ? copy(g0) : { key: 'garage' };
      g.key = 'garage';
      change(g);
      return Promise.resolve(D.put('meta', g)).then(function () { return g; });
    });
  }

  function saveInsurer(dlg, el, ins, isNew, list, opts) {
    if (insurerCheck(dlg, list, ins.id) || el.getAttribute('data-busy') === 'true') return;
    var rec = insurerRecord(ins, insurerVals(dlg));
    el.setAttribute('data-busy', 'true'); el.setAttribute('aria-disabled', 'true'); el.textContent = say('pcSaving');
    writeGarage(function (g) {
      var l = insurersOf(g).filter(function (x) { return x.id !== rec.id; });
      var at = -1, i;
      for (i = 0; i < insurersOf(g).length; i++) if (insurersOf(g)[i].id === rec.id) at = i;
      if (at >= 0) l.splice(at, 0, rec); else l.push(rec);
      g.insurers = l;
      if (isNew && opts.link) {
        var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
        if (!links[policyKey(opts.link)]) links[policyKey(opts.link)] = rec.id;
        g.policyInsurer = links;
      }
    }).then(function () {
      var S = sync(); if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } }
      toast(say('meInsSaved'), 'ok');
      if (opts.fromClaim) open(opts.fromClaim); else insurers();
    }, function () {
      el.removeAttribute('data-busy'); el.removeAttribute('aria-disabled'); el.textContent = say('meInsSave');
      toast(say('meInsNotSaved'), 'bad');
    });
  }

  function removeInsurer(ins, g, opts) {
    var V = overlay(), links = (g && g.policyInsurer) || {}, n = 0, k;
    for (k in links) if (has(links, k) && links[k] === ins.id) n++;
    var ask = n ? say('meInsRemoveAsk', { name: text(ins.name), n: n }) : say('meInsRemoveAskNone', { name: text(ins.name) });
    if (!V || typeof V.confirmDialog !== 'function') return;
    Promise.resolve(V.confirmDialog(ask, { yes: say('meInsRemoveYes'), danger: true })).then(function (yes) {
      if (!yes) return;
      // The links are left as they are: a link to a removed insurer reads as no link (contract 4.3).
      writeGarage(function (g2) { g2.insurers = insurersOf(g2).filter(function (x) { return x.id !== ins.id; }); }).then(function () {
        var S = sync(); if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } }
        toast(say('meInsRemoved'), 'ok');
        if (opts.fromClaim) open(opts.fromClaim); else insurers();
      }, function () { toast(say('meInsNotSaved'), 'bad'); });
    });
  }

  register();

  var api = {
    open: open, insurers: insurers, insurerSheet: insurerSheet,
    // The rules, for People, Attention, Buses and the suite.
    claimIdOf: claimIdOf, policyKey: policyKey, isAddress: isAddress, paperInForce: paperInForce, incidentPhotos: incidentPhotos,
    insurersOf: insurersOf, insurerFor: insurerFor, windowHours: windowHours, stateOf: stateOf, resolve: resolve,
    hours: hours, hoursWords: hoursWords, attachmentsFor: attachmentsFor, stoppersFor: stoppersFor, stopWords: stopWords,
    attentionItems: attentionItems, rowState: rowState, insurerProblem: insurerProblem, insurerRecord: insurerRecord,
    // After the insurer was told (insurance-tracker-frontend-slices.md 2.1): Claims and Attention read these.
    QUIET_DAYS: QUIET_DAYS, NOTE_STORE: NOTE_STORE, isOpen: isOpen, isClosed: isClosed, addNote: addNote,
    stageOf: stageOf, stageWords: stageWords, notesOf: notesOf, lastWritten: lastWritten, amountsOf: amountsOf,
    repairSoFar: repairSoFar, quietItems: quietItems, writeGarage: writeGarage,
    // Suggested, not decided (insurance-tracker-owner-answers.md 6).
    suggestOf: suggestOf, suggestItems: suggestItems,
    // The sheet's markup, pure, for the suite.
    bodyHtml: bodyHtml, whyNot: whyNot, sendWords: sendWords, failWords: failWords, listHtml: listHtml,
    insurerFormHtml: insurerFormHtml, toldSheetHtml: toldSheetHtml, titleOf: titleOf,
    sinceHtml: sinceHtml, stepProblem: stepProblem, notClaimSheetHtml: notClaimSheetHtml,
    say: say, dateWords: dateWords,
    _cur: function () { return cur; },
    _ctx: function () { return cur ? ctxOf(cur) : null; },
    _reset: function () { stopTimers(); cur = null; results = {}; inFlight = {}; told = null; askSeq = 0; noteIds = {}; notClaiming = null; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Claim = api;
})(typeof window !== 'undefined' ? window : this);
