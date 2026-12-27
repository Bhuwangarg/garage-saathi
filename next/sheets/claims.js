/* Saathi Next -- accident claims: the list, one claim, and its three small forms. Plain script, ES5; global NextClaims (the sheets are
 * registered through App). Styles: next/sheets/insurance.css (cl-, in-) and the kit's. Words: here (8.3, 8.4, the 8.7 sheet names).
 * Test: test_next_claims.js. Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.1 to 2.9, 3 (Money), 4.7 to 4.11, 5, 8.3, 8.4, 11.3.
 *
 *   claims      Insurance claims: totals over the open ones, open quietest first, closed newest first  control cl-row
 *   claim       one claim ({ incidentId }): not told yet (the draft and Send), told (its steps), not claimed
 *                                                                         controls cl-send (sendClaim), cl-told (logIncident)
 *   claimStep   one step ({ incidentId, step }): claimNo, survey, estimate, approved, paid, note, reject, withdraw   cl-step-save
 *   claimTold   told the insurer another way ({ incidentId })              control cl-told-save
 *   claimNot    not claiming ({ incidentId, why }): the owner marks, a supervisor suggests   cl-not-mark, cl-not-suggest
 *   the moneyMore slot: one row, "Insurance claims", drawn once a claim has been told or closed (cap logIncident)
 *
 * NO RULE IS RESTATED HERE. ClaimRules (v2/claimrules.js, shared with v2) answers what a claim's state and stage are, what stops Send
 * and why it is off, what the mail carries, what a step may save, and it does every write. InsureWords turns its codes into words.
 * "SENT" IS THE SERVER'S WORD: nothing here writes a sent claim. Send asks the server (Sync.claimSend), kicks a sync, and the
 * server's record arrives with the pull; until it does, the answer is held per accident for as long as the app is open.
 *
 * A FIELD IS NEVER DRAWN AGAIN BECAUSE A SYNC LANDED (2.3, 4.8). The draft's blocks are regions (data-cl-r), and a sync replaces only
 * the read-only ones, each only when its markup changed: never `when`, never `what`, never `to` while its choice has the focus, never
 * `att` while it holds the focus. The draft keeps itself 500 ms after the last change, so the sheet is clean after every input and
 * closing it asks nothing; only a keep that failed leaves it dirty. */
var NextClaims = (function (root) {
  'use strict';

  W.register({
    csCountOpen: { en: '{n} open claims', hi: '{n} खुले क्लेम' },
    csCountOpenOne: { en: '1 open claim', hi: '{n} खुले क्लेम' },
    csNoOpen: { en: 'No open claims.', hi: 'कोई खुला क्लेम नहीं।' },
    csClaimed: { en: 'Claimed', hi: 'क्लेम किया' },
    csApproved: { en: 'Approved', hi: 'मंज़ूर' },
    csReceived: { en: 'Received', hi: 'मिला' },
    csNoAmount: { en: '{n} open claims have no amount yet.', hi: '{n} खुले क्लेम में अभी कोई रकम नहीं।' },
    csNoAmountOne: { en: '1 open claim has no amount yet.', hi: '{n} खुले क्लेम में अभी कोई रकम नहीं।' },
    csCashless: { en: 'Cashless ₹{n} went to garages and is not in Received.', hi: 'कैशलेस ₹{n} गैराज को गया, मिला में नहीं जोड़ा।' },
    csOpen: { en: 'Open ({n})', hi: 'खुले ({n})' },
    csClosed: { en: 'Closed ({n})', hi: 'बंद ({n})' },
    csRowT: { en: '{reg} · accident {date}', hi: '{reg} · दुर्घटना {date}' },
    csAmounts: { en: ' · claimed ₹{a} · approved ₹{b} · received ₹{c}', hi: ' · क्लेम ₹{a} · मंज़ूर ₹{b} · मिला ₹{c}' },
    csDaysQuiet: { en: '{n} days', hi: '{n} दिन' },
    csDaysQuietOne: { en: '1 day', hi: '{n} दिन' },
    csEmpty: { en: 'No claims yet', hi: 'अभी कोई क्लेम नहीं' },
    csReadFail: { en: 'Could not read the claims on this device.', hi: 'इस डिवाइस पर क्लेम नहीं पढ़ सके।' },
    poAsOf: { en: 'No connection. Last updated {time}.', hi: 'कनेक्शन नहीं। आख़िरी अपडेट {time}।' },
    pcStateDraft: { en: 'Not sent', hi: 'नहीं भेजा' },
    pcStateSent: { en: 'Sent', hi: 'भेजा गया' },
    pcStateTold: { en: 'Told another way', hi: 'दूसरे तरीके से बताया' },
    pcStateWent: { en: 'Went, not saved', hi: 'चला गया, सेव नहीं हुआ' },
    pcNoDriverRec: { en: 'His record is not on this device.', hi: 'उसका रिकॉर्ड इस डिवाइस पर नहीं है।' },
    pcGone: { en: 'This accident was deleted. Its draft went with it.', hi: 'यह दुर्घटना मिटा दी गई। उसका ड्राफ़्ट भी गया।' },
    pcSuggestLine: { en: '{name} suggests not claiming: {why}', hi: '{name} का सुझाव, क्लेम न करें: {why}' },
    pcSuggestMine: { en: 'You suggested not claiming: {why}', hi: 'आपने क्लेम न करने का सुझाव दिया: {why}' },
    pcMarkNot: { en: 'Mark not claiming', hi: 'क्लेम नहीं, दर्ज करें' },
    pcClaimIt: { en: 'Claim it', hi: 'क्लेम करें' },
    pcSuggestDrop: { en: 'Withdraw the suggestion', hi: 'सुझाव वापस लें' },
    pcClaimingIt: { en: 'Suggestion cleared. The claim goes ahead.', hi: 'सुझाव हटाया। क्लेम आगे बढ़ेगा।' },
    pcSuggestDropped: { en: 'Suggestion withdrawn', hi: 'सुझाव वापस लिया' },
    pcStopTitle: { en: 'Before it can go', hi: 'भेजने से पहले' },
    pcStopNoBus: { en: 'No bus on this accident.', hi: 'इस दुर्घटना पर कोई बस नहीं है।' },
    pcFixBus: { en: 'Choose the bus', hi: 'बस चुनें' },
    pcStopNoInsurers: { en: 'No insurers are set up yet.', hi: 'अभी कोई बीमा कंपनी जोड़ी नहीं गई है।' },
    pcStopNoInsurer: { en: 'Policy {policy} is not linked to an insurer yet.', hi: 'पॉलिसी {policy} अभी किसी बीमा कंपनी से जुड़ी नहीं है।' },
    pcStopNoAddress: { en: '{insurer} has no claim email address.', hi: '{insurer} का क्लेम ईमेल पता नहीं है।' },
    pcFixInsurer: { en: 'Open {insurer}', hi: '{insurer} खोलें' },
    pcStopUploading: { en: '{n} photos are still uploading from this phone.', hi: '{n} फोटो अभी इस फ़ोन से अपलोड हो रही है।' },
    pcStopUploadingOne: { en: '1 photo is still uploading from this phone.', hi: '{n} फोटो अभी इस फ़ोन से अपलोड हो रही है।' },
    pcStopFuture: { en: 'The accident time is later than now.', hi: 'दुर्घटना का समय अभी से बाद का है।' },
    pcStopTooMany: { en: 'More than 12 damage photos. Untick or remove some.', hi: 'नुकसान की 12 से ज़्यादा फोटो हैं। कुछ हटाइए।' },
    poAdd: { en: 'Add the policy', hi: 'पॉलिसी जोड़ें' },
    poCorrect: { en: 'Correct a mistake', hi: 'गलती ठीक कीजिए' },
    meInsAdd: { en: 'Add an insurer', hi: 'बीमा कंपनी जोड़ें' },
    peIncFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },
    pcTo: { en: 'To', hi: 'किसको' },
    pcInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },
    pcInsurerPick: { en: 'Which insurer is policy {policy} with?', hi: 'पॉलिसी {policy} किस बीमा कंपनी की है?' },
    pcInsurerPickPh: { en: 'Choose an insurer', hi: 'बीमा कंपनी चुनें' },
    pcInsurerKept: { en: 'Kept for policy {policy} from now on.', hi: 'अब से पॉलिसी {policy} के लिए यही रहेगी।' },
    pcClaimAddress: { en: 'Claim address', hi: 'क्लेम का पता' },
    pcCopyTo: { en: 'Copy to', hi: 'कॉपी' },
    clCopyCompany: { en: 'A copy also goes to the company\'s mailbox.', hi: 'एक कॉपी कंपनी के मेलबॉक्स को भी जाती है।' },
    pcNotSet: { en: 'Not set', hi: 'तय नहीं' },
    pcChange: { en: 'Change', hi: 'बदलें' },
    pcWhen: { en: 'When and where', hi: 'कब और कहाँ' },
    pcDate: { en: 'Date of the accident', hi: 'दुर्घटना की तारीख़' },
    pcTime: { en: 'Time', hi: 'समय' },
    pcSrcWhen: { en: 'Set to when the incident was logged. Change it if the accident was earlier.', hi: 'जब घटना दर्ज हुई तब का समय है। अगर दुर्घटना पहले हुई तो बदलिए।' },
    pcPlace: { en: 'Where it happened', hi: 'कहाँ हुई' },
    pcPlacePh: { en: 'e.g. NH 48 near Shahpura, towards Jaipur', hi: 'जैसे NH 48, शाहपुरा के पास, जयपुर की तरफ़' },
    pcWhat: { en: 'What happened', hi: 'क्या हुआ' },
    pcAttach: { en: 'Attachments', hi: 'साथ में भेजी जाने वाली चीज़ें' },
    pcAttDamage: { en: 'Damage photo {n}', hi: 'नुकसान की फोटो {n}' },
    pcAttPaper: { en: 'Insurance paper', hi: 'बीमा कागज़' },
    pcAttLicFront: { en: 'Driving licence, front', hi: 'ड्राइविंग लाइसेंस, आगे' },
    pcAttLicBack: { en: 'Driving licence, back', hi: 'ड्राइविंग लाइसेंस, पीछे' },
    pcAttLicWhy: { en: 'Goes only if you tick it.', hi: 'टिक करेंगे तभी जाएगा।' },
    pcAttNotHeld: { en: 'Not kept in the app', hi: 'ऐप में नहीं रखा' },
    pcAttAdd: { en: 'Add a photo', hi: 'फोटो जोड़ें' },
    pcAttSending: { en: 'Sending', hi: 'भेज रहे हैं' },
    pcAttTooBig: { en: 'Will not go: too large', hi: 'नहीं जाएगी: बहुत बड़ी' },
    pcBus: { en: 'The bus', hi: 'बस' },
    pcReg: { en: 'Registration', hi: 'रजिस्ट्रेशन' },
    pcMake: { en: 'Make and model', hi: 'मेक और मॉडल' },
    pcChassis: { en: 'Chassis number', hi: 'चेसिस नंबर' },
    pcEngine: { en: 'Engine number', hi: 'इंजन नंबर' },
    pcPolicy: { en: 'Policy number', hi: 'पॉलिसी नंबर' },
    pcPolicyRuns: { en: 'Insurance paper runs to {date}', hi: 'बीमा कागज़ {date} तक है' },
    pcDriver: { en: 'The driver', hi: 'ड्राइवर' },
    pcDriverName: { en: 'Name', hi: 'नाम' },
    pcLicNo: { en: 'Licence number', hi: 'लाइसेंस नंबर' },
    pcLicExp: { en: 'Licence valid to', hi: 'लाइसेंस वैधता' },
    pcNoLicence: { en: 'No licence on file. The mail will say so.', hi: 'फ़ाइल में लाइसेंस नहीं है। मेल में यही लिखा जाएगा।' },
    pcMail: { en: 'The mail', hi: 'मेल' },
    pcSubject: { en: 'Subject', hi: 'विषय' },
    pcSeeMail: { en: 'See the mail as the insurer gets it', hi: 'मेल वैसा देखिए जैसा बीमा कंपनी को मिलेगा' },
    pcMailWait: { en: 'The mail is shown here once the server answers.', hi: 'सर्वर का जवाब आते ही मेल यहाँ दिखेगा।' },
    pcMailOffline: { en: 'The mail is shown here when there is a connection.', hi: 'इंटरनेट होने पर मेल यहाँ दिखेगा।' },
    pcSendNoInsurer: { en: 'Send to the insurer', hi: 'बीमा कंपनी को भेजें' },
    pcSendNoAddress: { en: 'Send to {insurer}', hi: '{insurer} को भेजें' },
    pcExpiredWhy: { en: 'The Insurance paper ran out on {expiry}, before the accident on {date}.', hi: 'बीमा कागज़ {expiry} को खत्म हो गया था, दुर्घटना ({date}) से पहले।' },
    pcBeginsWhy: { en: 'This policy starts on {start}, after the accident on {date}. The one before it is not recorded here.', hi: 'यह पॉलिसी {start} से शुरू होती है, दुर्घटना ({date}) के बाद। इससे पहले की पॉलिसी यहाँ दर्ज नहीं है।' },
    pcSending: { en: 'Sending to {insurer}...', hi: '{insurer} को भेज रहे हैं...' },
    pcSentToast: { en: 'Sent to {insurer}', hi: '{insurer} को भेजा गया' },
    pcAlreadySent: { en: 'Sent by {name} at {time}.', hi: '{name} ने {time} बजे भेजा।' },
    pcWhyPerm: { en: 'Only the owner or a supervisor can send a claim. You can still prepare it.', hi: 'क्लेम सिर्फ़ मालिक या सुपरवाइज़र भेज सकते हैं। आप इसे तैयार कर सकते हैं।' },
    pcWhyOffline: { en: 'Needs a connection. Nothing is sent from this phone later on its own.', hi: 'इंटरनेट चाहिए। यह फ़ोन बाद में अपने-आप कुछ नहीं भेजेगा।' },
    pcWhyNoInsurer: { en: 'Choose the insurer first.', hi: 'पहले बीमा कंपनी चुनिए।' },
    pcWhyChecking: { en: 'Checking the server...', hi: 'सर्वर देख रहे हैं...' },
    pcWhyNoPreview: { en: 'The mail could not be shown, so it cannot be sent yet.', hi: 'मेल दिखाया नहीं जा सका, इसलिए अभी भेजा नहीं जा सकता।' },
    pcAskAgain: { en: 'Try again', hi: 'फिर कोशिश करें' },
    pcChanged: { en: 'Something changed since the mail was shown. Check it and press Send again.', hi: 'मेल दिखाने के बाद कुछ बदल गया। देखिए और फिर से भेजें दबाइए।' },
    pcNoAnswer: { en: 'No answer from the server. It may still have gone. Open this claim again in a minute: it will say Sent if it did.', hi: 'सर्वर से जवाब नहीं आया। हो सकता है मेल चला गया हो। एक मिनट बाद क्लेम फिर खोलिए: गया होगा तो \'भेजा गया\' दिखेगा।' },
    pcWent: { en: 'The mail went to {address} but was not saved. Do not send again; ask the owner.', hi: 'मेल {address} पर चला गया, पर सेव नहीं हुआ। दोबारा मत भेजिए; मालिक से पूछिए।' },
    pcTooBig: { en: 'Too large for one mail ({mb} MB is the limit). Untick some, or these will not go: {names}.', hi: 'एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाइए, नहीं तो ये नहीं जाएँगी: {names}।' },
    pcFailAuth: { en: 'Not sent. The mail server refused the password.', hi: 'नहीं भेजा। मेल सर्वर ने पासवर्ड नहीं माना।' },
    pcFailNoTls: { en: 'Not sent. The connection to the mail server was not safe, so the password and the claim were not sent to it. Ask whoever runs the server.', hi: 'नहीं भेजा। मेल सर्वर से कनेक्शन सुरक्षित नहीं था, इसलिए पासवर्ड और क्लेम उसे नहीं भेजे गए। सर्वर चलाने वाले से कहिए।' },
    pcFailReach: { en: 'Not sent. The mail server could not be reached.', hi: 'नहीं भेजा। मेल सर्वर तक नहीं पहुँच सके।' },
    pcFailAddress: { en: 'Not sent. The mail server would not take the address {address}.', hi: 'नहीं भेजा। मेल सर्वर ने पता {address} नहीं लिया।' },
    pcFailBig: { en: 'Not sent. The attachments are too large for the mail server. Untick some and send again.', hi: 'नहीं भेजा। अटैचमेंट मेल सर्वर के लिए बहुत बड़े हैं। कुछ हटाकर फिर भेजिए।' },
    pcFailNoMail: { en: 'Not sent. Email is not set up on the server.', hi: 'नहीं भेजा। सर्वर पर ईमेल सेट नहीं है।' },
    pcFailPerm: { en: 'Not sent. This login may not send claims.', hi: 'नहीं भेजा। यह लॉगिन क्लेम नहीं भेज सकता।' },
    pcFailTooLarge: { en: 'Not sent. Too large for one mail ({mb} MB is the limit). Untick some and send again.', hi: 'नहीं भेजा। एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाकर फिर भेजिए।' },
    pcFailSending: { en: 'Not sent from here. {name} is sending this claim right now.', hi: '{name} अभी यह क्लेम भेज रहे हैं। यहाँ से नहीं भेजा।' },
    pcFailSendingAnon: { en: 'Not sent from here. Someone else is sending this claim right now.', hi: 'कोई और अभी यह क्लेम भेज रहा है। यहाँ से नहीं भेजा।' },
    pcFailNotOurs: { en: 'Not sent. Not on the server yet: {names}. Let them finish uploading, then send again.', hi: 'नहीं भेजा। ये अभी सर्वर पर नहीं हैं: {names}। अपलोड पूरा होने दीजिए, फिर भेजिए।' },
    pcFailUnreach: { en: 'Not sent. The photo store did not answer for: {names}. Try again in a minute.', hi: 'नहीं भेजा। फोटो स्टोर ने इनके लिए जवाब नहीं दिया: {names}। एक मिनट बाद फिर कोशिश कीजिए।' },
    pcItems: { en: '{n} attachments', hi: '{n} अटैचमेंट' },
    pcItemsOne: { en: '1 attachment', hi: '{n} अटैचमेंट' },
    pcFailBad: { en: 'Not sent. The server could not take this claim as it is ({field}). Check it and send again.', hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया ({field})। देखकर फिर भेजिए।' },
    pcFailBadNone: { en: 'Not sent. The server could not take this claim as it is. Check it and send again.', hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया। देखकर फिर भेजिए।' },
    pcFailNotYet: { en: 'Not sent. This accident has not reached the server yet. Wait for it to send, then try again.', hi: 'नहीं भेजा। यह दुर्घटना अभी सर्वर तक नहीं पहुँची। उसके जाने तक रुकिए, फिर कोशिश कीजिए।' },
    pcFailNotAcc: { en: 'Not sent. Only an accident has an insurance claim.', hi: 'नहीं भेजा। बीमा क्लेम सिर्फ़ दुर्घटना का होता है।' },
    pcFailTold: { en: 'Not sent. This claim is already recorded as told another way.', hi: 'नहीं भेजा। यह क्लेम पहले ही दूसरे तरीके से बताया दर्ज है।' },
    pcFailMailOther: { en: 'Not sent. The mail server refused the mail. Try again later, or ask whoever runs the server.', hi: 'नहीं भेजा। मेल सर्वर ने मेल नहीं लिया। बाद में फिर कोशिश कीजिए, या सर्वर चलाने वाले से कहिए।' },
    pcFailSignIn: { en: 'Not sent. You are signed out. Sign in again; the claim stays as you left it.', hi: 'नहीं भेजा। आप साइन आउट हो गए हैं। फिर से साइन इन कीजिए; क्लेम वैसा ही रहेगा।' },
    pcFailBusy: { en: 'Not sent. The server is busy. Try again in a minute.', hi: 'नहीं भेजा। सर्वर व्यस्त है। एक मिनट बाद फिर कोशिश कीजिए।' },
    pcFailServer: { en: 'Not sent. The server had a problem. Try again in a minute.', hi: 'नहीं भेजा। सर्वर में दिक्कत आई। एक मिनट बाद फिर कोशिश कीजिए।' },
    pcFailOther: { en: 'Not sent: {words}', hi: 'नहीं भेजा: {words}' },
    pcFailUnknown: { en: 'Not sent. The server refused it ({code}).', hi: 'नहीं भेजा। सर्वर ने मना किया ({code})।' },
    pcToldBtn: { en: 'Told the insurer another way', hi: 'बीमा कंपनी को दूसरे तरीके से बताया' },
    pcToldHow: { en: 'How', hi: 'कैसे' },
    pcToldPhone: { en: 'Phone', hi: 'फ़ोन' },
    pcToldPortal: { en: 'Their website (portal)', hi: 'उनकी वेबसाइट (पोर्टल)' },
    pcToldAgent: { en: 'The agent', hi: 'एजेंट' },
    pcToldRef: { en: 'Reference (optional)', hi: 'रेफ़रेंस (ज़रूरी नहीं)' },
    pcToldRefPh: { en: 'Call reference, portal number or the agent\'s name', hi: 'कॉल रेफ़रेंस, पोर्टल नंबर या एजेंट का नाम' },
    pcToldWhen: { en: 'When you told them', hi: 'कब बताया' },
    pcToldFuture: { en: 'That is later than now.', hi: 'यह अभी से बाद का समय है।' },
    pcToldNeedHow: { en: 'Choose how you told them.', hi: 'चुनिए कि कैसे बताया।' },
    pcToldSave: { en: 'Record as told', hi: 'बताया दर्ज करें' },
    pcToldSaved: { en: 'Recorded: insurer told', hi: 'दर्ज हुआ: बीमा कंपनी को बताया' },
    pcToldBy: { en: 'Told by {name}, {date} {time}, by {how}.', hi: '{name} ने बताया, {date} {time}, {how} से।' },
    pcToldRefIs: { en: 'Reference: {ref}', hi: 'रेफ़रेंस: {ref}' },
    pcNotClaim: { en: 'Not claiming this one', hi: 'इसका क्लेम नहीं करेंगे' },
    pcNotClaimPh: { en: 'e.g. a scratch, cheaper to repair ourselves', hi: 'जैसे खरोंच, खुद ठीक कराना सस्ता' },
    pcNotClaimSave: { en: 'Record: not claiming', hi: 'दर्ज करें: क्लेम नहीं' },
    pcNotClaimed: { en: 'Recorded: not claiming', hi: 'दर्ज हुआ: क्लेम नहीं' },
    pcNotClaimLine: { en: 'Not claimed: {why}. {name}, {date}.', hi: 'क्लेम नहीं: {why}। {name}, {date}।' },
    pcSuggest: { en: 'Suggest not claiming', hi: 'क्लेम न करने का सुझाव दें' },
    pcSuggestSave: { en: 'Suggest it to the owner', hi: 'मालिक को सुझाव दें' },
    pcSuggested: { en: 'Suggested to the owner', hi: 'मालिक को सुझाव दिया' },
    pcSince: { en: 'What has happened since', hi: 'तब से क्या हुआ' },
    pcNotYet: { en: 'Not yet', hi: 'अभी नहीं' },
    pcClaimNo: { en: 'Insurer\'s claim number', hi: 'बीमा कंपनी का क्लेम नंबर' },
    pcClaimNoPh: { en: 'As the insurer gave it, by mail or phone', hi: 'जैसा बीमा कंपनी ने मेल या फ़ोन पर दिया' },
    pcClaimNoSaved: { en: 'Claim number saved', hi: 'क्लेम नंबर सेव हुआ' },
    pcStepSurvey: { en: 'Surveyor', hi: 'सर्वेयर' },
    pcStepEstimate: { en: 'Estimate sent', hi: 'एस्टीमेट भेजा' },
    pcStepApproved: { en: 'Approved', hi: 'मंज़ूर हुआ' },
    pcStepPaid: { en: 'Paid', hi: 'भुगतान' },
    pcSurveyName: { en: 'Surveyor\'s name', hi: 'सर्वेयर का नाम' },
    pcSurveyPhone: { en: 'Phone', hi: 'फ़ोन' },
    pcSurveyDate: { en: 'Survey date', hi: 'सर्वे की तारीख़' },
    pcSurveyDone: { en: '{name}, {phone} · surveyed {date}', hi: '{name}, {phone} · सर्वे {date}' },
    pcSurveyPlanned: { en: '{name}, {phone} · survey planned {date}', hi: '{name}, {phone} · सर्वे तय {date}' },
    pcEstAmount: { en: 'Amount we claimed (₹)', hi: 'हमने जितना क्लेम किया (₹)' },
    pcStepDate: { en: 'Date', hi: 'तारीख़' },
    pcAmountOn: { en: '₹{amount} on {date}', hi: '₹{amount}, {date}' },
    pcApprAmount: { en: 'Approved amount (₹)', hi: 'मंज़ूर रकम (₹)' },
    pcApprNote: { en: 'Deductions (optional)', hi: 'कटौती (ज़रूरी नहीं)' },
    pcApprNotePh: { en: 'e.g. depreciation ₹12,000, excess ₹1,000', hi: 'जैसे डेप्रिसिएशन ₹12,000, एक्सेस ₹1,000' },
    pcPaidUs: { en: 'Paid to us', hi: 'हमें मिला' },
    pcPaidAmount: { en: 'Amount received (₹)', hi: 'मिली रकम (₹)' },
    pcPaidRef: { en: 'Payment reference (optional)', hi: 'भुगतान रेफ़रेंस (ज़रूरी नहीं)' },
    pcPaidGarage: { en: 'Which garage', hi: 'कौन सा गैराज' },
    pcPaidCashAmt: { en: 'Amount (optional)', hi: 'रकम (ज़रूरी नहीं)' },
    pcPaidLine: { en: '₹{amount} received {date} · ref {ref}', hi: '₹{amount} मिले {date} · रेफ़ {ref}' },
    pcCashLine: { en: 'Cashless to {garage}, {date}', hi: 'कैशलेस, {garage} को, {date}' },
    pcShort: { en: 'Received ₹{diff} less than approved.', hi: 'मंज़ूर से ₹{diff} कम मिले।' },
    pcRepairSoFar: { en: 'Our repair cost so far: ₹{amount}, from {n} job cards on {reg} since {date}.', hi: 'अब तक हमारा मरम्मत खर्च: ₹{amount}, {date} से {reg} के {n} जॉब कार्ड से।' },
    pcRepairSoFarOne: { en: 'Our repair cost so far: ₹{amount}, from 1 job card on {reg} since {date}.', hi: 'अब तक हमारा मरम्मत खर्च: ₹{amount}, {date} से {reg} के {n} जॉब कार्ड से।' },
    pcRepairNone: { en: 'No job cards on {reg} since the accident.', hi: 'दुर्घटना के बाद {reg} पर कोई जॉब कार्ड नहीं।' },
    pcStepSave: { en: 'Save', hi: 'सेव करें' },
    pcStepSaved: { en: 'Saved', hi: 'सेव हुआ' },
    pcFollow: { en: 'Follow-ups', hi: 'फ़ॉलो-अप' },
    pcFollowWhat: { en: 'What happened', hi: 'क्या हुआ' },
    pcFollowPh: { en: 'e.g. called the surveyor, he wants the FIR copy', hi: 'जैसे सर्वेयर को फ़ोन किया, उन्हें FIR की कॉपी चाहिए' },
    pcLookAgain: { en: 'Look again on (optional)', hi: 'फिर कब देखें (ज़रूरी नहीं)' },
    pcFollowAdd: { en: 'Add the note', hi: 'नोट जोड़िए' },
    pcFollowAdded: { en: 'Note added', hi: 'नोट जुड़ा' },
    pcLookOn: { en: ' · look again {date}', hi: ' · {date} को फिर देखें' },
    pcCloseH: { en: 'Close the claim', hi: 'क्लेम बंद कीजिए' },
    pcSettle: { en: 'Settled', hi: 'निपट गया' },
    pcSettleNeedPaid: { en: 'Write what was paid first.', hi: 'पहले भुगतान लिखिए।' },
    pcReject: { en: 'Rejected', hi: 'नामंज़ूर' },
    pcRejectWhy: { en: 'The insurer\'s reason', hi: 'बीमा कंपनी का कारण' },
    pcRejectSave: { en: 'Record as rejected', hi: 'नामंज़ूर दर्ज करें' },
    pcWithdraw: { en: 'Withdrawn', hi: 'वापस लिया' },
    pcWithdrawWhy: { en: 'Why', hi: 'क्यों' },
    pcWithdrawPh: { en: 'e.g. below the excess, not worth the no-claim bonus', hi: 'जैसे एक्सेस से कम, नो-क्लेम बोनस के लायक नहीं' },
    pcWithdrawSave: { en: 'Record as withdrawn', hi: 'वापस लिया दर्ज करें' },
    pcClosedToast: { en: 'Claim closed', hi: 'क्लेम बंद हुआ' },
    pcClosedBy: { en: 'Closed by {name}, {date}.', hi: '{name} ने बंद किया, {date}।' },
    pcReopen: { en: 'Reopen this claim', hi: 'क्लेम फिर खोलिए' },
    pcReopened: { en: 'Claim reopened', hi: 'क्लेम फिर खुला' },
    pcSentBy: { en: 'Sent by', hi: 'किसने भेजा' },
    pcSentAt: { en: 'When', hi: 'कब' },
    pcFrom: { en: 'From', hi: 'किस पते से' },
    pcToAddr: { en: 'To', hi: 'किस पते पर' },
    pcAttached: { en: 'Attached', hi: 'साथ भेजा' },
    pcAttNone: { en: 'Nothing attached', hi: 'कुछ नहीं भेजा' },
    clRow: { en: 'Insurance claims', hi: 'बीमा क्लेम' },
    clTitle: { en: 'Insurance claim', hi: 'बीमा क्लेम' },
    clKept: { en: 'Draft kept {time}', hi: 'ड्राफ़्ट सेव {time}' },
    clStopNoPolicy: { en: '{reg} has no policy recorded.', hi: '{reg} की कोई पॉलिसी दर्ज नहीं।' },
    clStopNoNumber: { en: 'The policy has no number.', hi: 'पॉलिसी पर नंबर नहीं है।' },
    clWhyNoMail: { en: 'Email is not set up on the server.', hi: 'सर्वर पर ईमेल सेट नहीं है।' },
    clSendExpired: { en: 'Send anyway to {insurer}', hi: 'फिर भी {insurer} को भेजिए' },
    clBounce: { en: 'If the mail bounces, the bounce comes to the company\'s mailbox.', hi: 'अगर मेल लौटता है तो वह कंपनी के मेलबॉक्स में आएगा।' },
    clSent: { en: 'The mail that went', hi: 'जो मेल गया' },
    clCash: { en: 'Cashless', hi: 'कैशलेस' },
    clNoteNew: { en: 'Add', hi: 'जोड़ें' },
    adPl_claims: { en: 'Insurance claims', hi: 'बीमा क्लेम' },
    adPl_claim: { en: 'One claim', hi: 'एक क्लेम' },
    adPl_claimStep: { en: 'A step on a claim', hi: 'क्लेम का एक कदम' },
    adPl_claimTold: { en: 'Told the insurer another way', hi: 'बीमा कंपनी को दूसरे तरीके से बताया' },
    adPl_claimNot: { en: 'Not claiming', hi: 'क्लेम नहीं कर रहे' },
    /* v2/ui/claims.js's word, the same text: Next does not load that file */
    pcSignIn: { en: 'Sign in again', hi: 'फिर से साइन इन करें' },
    /* 8.6 (next/screens/inbox.js) registers it too, with the same text: the claim's state group says it as its foot (4.8) */
    attClaimNoIns: { en: 'No insurer chosen yet: 48 hours assumed.', hi: 'अभी बीमा कंपनी नहीं चुनी: 48 घंटे माने गए।' },
    /* Old claims brought in from the insurance tracker (old-claims-in-app-ui.md 5.2). The 13 stage and cover words are InsureWords'
       (frontend slices 0.1.3). ocRowNo, ocRowNoNone and ocNoVehicle are next/sheets/oldclaims.js's too, with the same text: a different
       text throws at load. */
    ocClaimedBefore: { en: '\u20b9{n} of Claimed is on claims from before Saathi.', hi: 'क्लेम किए में से \u20b9{n} सारथी से पहले के क्लेम पर है।' },
    ocGroupH: { en: 'From before Saathi, not picked up ({n})', hi: 'सारथी से पहले के, अभी उठाए नहीं ({n})' },
    ocGroupFoot: { en: 'Write a step or a note on one and it moves up to Open.', hi: 'किसी पर कदम या नोट लिखिए, वह ऊपर खुले में चला जाएगा।' },
    ocRowNo: { en: 'No. {no}', hi: 'नं. {no}' },
    ocRowNoNone: { en: 'No claim number', hi: 'क्लेम नंबर नहीं' },
    ocNoVehicle: { en: 'Vehicle not stated', hi: 'गाड़ी नहीं लिखी' },
    ocRowMail: { en: 'Last mail {date} \u00b7 {stage}', hi: 'आख़िरी मेल {date} \u00b7 {stage}' },
    ocRowMailNone: { en: 'No mail date \u00b7 {stage}', hi: 'मेल की तारीख़ नहीं \u00b7 {stage}' },
    ocLookBadge: { en: 'Look again {date}', hi: '{date} को फिर देखें' },
    ocLookToday: { en: 'Look again today', hi: 'आज फिर देखें' },
    ocStateBefore: { en: 'Told before Saathi', hi: 'सारथी से पहले बताया' },
    ocToldBefore: { en: 'Told the insurer before Saathi, on {date}.', hi: 'सारथी से पहले बीमा कंपनी को बताया, {date} को।' },
    ocToldBeforeNoDay: { en: 'Told the insurer before Saathi.', hi: 'सारथी से पहले बीमा कंपनी को बताया।' },
    ocBeforeH: { en: 'From before Saathi', hi: 'सारथी से पहले का' },
    ocBInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },
    ocBPolicy: { en: 'Policy number', hi: 'पॉलिसी नंबर' },
    ocBDriver: { en: 'Driver', hi: 'ड्राइवर' },
    ocBCover: { en: 'Cover', hi: 'कवर' },
    ocBWorkshop: { en: 'Workshop', hi: 'वर्कशॉप' },
    ocBStood: { en: 'Where it stood', hi: 'कहाँ तक पहुँचा था' },
    ocBLastMail: { en: 'Last mail', hi: 'आख़िरी मेल' },
    ocBroughtBy: { en: 'Brought in by {name} on {date}. This part cannot be changed. Write a correction as a note.', hi: '{name} ने {date} को लाया। यह हिस्सा बदला नहीं जा सकता। सुधार नोट में लिखिए।' },
    ocDocsH: { en: 'Documents still owed ({n})', hi: 'अभी देने बाकी कागज़ ({n})' },
    ocDocsNone: { en: 'No documents were listed as owed.', hi: 'कोई कागज़ बाकी नहीं लिखा था।' },
    ocFile: { en: 'Claim file', hi: 'क्लेम फ़ाइल' },
    ocFolder: { en: 'Claim folder', hi: 'क्लेम फ़ोल्डर' },
    ocOpensDrive: { en: 'Opens in Google Drive', hi: 'Google Drive में खुलेगा' },
    ocNoLink: { en: 'No link was brought in', hi: 'कोई लिंक नहीं आया' },
    ocLinksFoot: { en: 'If Drive asks you to request access, ask the owner to share the claims folder with you.', hi: 'अगर Drive एक्सेस माँगे, तो मालिक से क्लेम फ़ोल्डर शेयर करने को कहिए।' },
    ocNoteFrom: { en: 'From the old tracker, brought in {date}', hi: 'पुराने ट्रैकर से, {date} को लाया' },
    ocGrievance: { en: 'Complaint {token}, filed {filed}, reply due {due}.', hi: 'शिकायत {token}, {filed} को दर्ज, जवाब {due} तक।' },
  });

  /* The draft's timings (4.8): kept 500 ms after the last change, the mail asked for 300 ms after a keep, "still checking" after 9 s
     of silence; while the server is behind this device the mail is asked for again, at most 5 times, 3 s apart; uploads are looked
     at again every 3 s. */
  var KEEP_MS = 500, ASK_MS = 300, CHECK_MS = 9000, AGAIN_MS = 3000, AGAIN_MAX = 5, POLL_MS = 3000;
  var CLOSED_ROWS = 20, NOTE_ROWS = 10;
  /* the most rows the Claims list draws (UI 2.3): the row count of the measured desk budget. Open is whole, Closed 20, group 4 the rest, at least OLD_MIN */
  var LIST_MAX = 200, OLD_MIN = 20;
  /* The old claims drawn before "Show more". Measured in Chromium 109 with the CPU slowed 4x, the desk draw of 60 open + 20 closed + 120
     old claims was 267 to 308 ms against the 250 ms budget (floor review, finding 1); the old rows are what the list costs, so fewer are drawn
     first and the rest wait behind the press. Still a starting value: the measure is scripts/measure-oldclaims.js. */
  var OLD_FIRST = 40;
  var STORES = ['claims', 'incidents', 'claimnotes', 'buses', 'drivers', 'users', 'meta', 'policies', 'jobcards', 'ledger'];
  var STEP_WORD = { claimNo: 'pcClaimNo', survey: 'pcStepSurvey', estimate: 'pcStepEstimate', approved: 'pcStepApproved', paid: 'pcStepPaid',
                    note: 'pcFollow', reject: 'pcReject', withdraw: 'pcWithdraw' };
  var HOW_WORD = { phone: 'pcToldPhone', portal: 'pcToldPortal', agent: 'pcToldAgent' };

  /* ===== small things ======================================================================================== */

  function Kt() { return root.Kit; }
  function CR() { return root.ClaimRules; }
  function IW() { return root.InsureWords; }
  function esc(s) { return Kt().esc(s); }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function num(n) { return typeof n === 'number' && isFinite(n); }
  function text(v) { return typeof v === 'string' ? v.replace(/^\s+|\s+$/g, '') : (v == null ? '' : String(v).replace(/^\s+|\s+$/g, '')); }
  function copy(o) { var r = {}, k; for (k in (o || {})) if (has(o, k)) r[k] = o[k]; return r; }
  function say(id, vals, n) { return IW().say(id, vals, n); }
  function icon(name, size) { return root.Icon(name, size); }
  function coarse() { return typeof root.matchMedia === 'function' && root.matchMedia('(pointer: coarse)').matches; }
  function now() { return CR().now(); }
  function offline() { return CR().offline(); }
  function regOf(bus) { return bus ? (text(bus.regNo) || String(bus.id || '')) : ''; }
  function inr(n) { return root.fmt && typeof root.fmt.groupIndian === 'function' ? root.fmt.groupIndian(n) : String(Math.round(n)); }
  /* a total: Indian grouping, and from a crore up the app's own short form, as Money writes it */
  function money(n) {
    var T = root.NextToday && root.NextToday.util;
    return n >= 10000000 && T && typeof T.lakh === 'function' ? T.lakh(n, 2) : '\u20b9' + inr(n);
  }
  function lastSyncAt() {
    var s = root.Sync;
    try { var i = s && s.info ? s.info() : null; return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }
  function asOf() { return say('poAsOf', { time: IW().time(lastSyncAt()) }); }

  /* One listener per element and kind, however often onOpen runs on the same handle (2.3: the desk opens a sheet again on the
     same handle). The listener calls the newest function given for the key, so it never stacks. */
  function onceOn(el, type, key, fn) {
    var m = el.__clW || (el.__clW = {});
    if (!m[key]) {
      m[key] = { fn: null };
      el.addEventListener(type, function (ev) { if (m[key].fn) m[key].fn(ev); });
    }
    m[key].fn = fn;
  }

  /* section 5: every act that writes tests its capability again, at the moment of the write, not as it was when the sheet opened */
  function mayWrite(cap) {
    var ok = false;
    try { ok = !!(root.App && root.App.context && root.App.context(false).can(cap)); } catch (e) { ok = false; }
    if (!ok) Kt().toast(W.t('shNoOpen'));
    return ok;
  }
  function canNow(cap) { try { return !!(root.App && root.App.context(false).can(cap)); } catch (e) { return false; } }

  function lockedSpec(name, title) {
    return { name: name, title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  /* 2.7: could not read the device. Cache says a store it could not read; a read of the claim's own records that is refused says
     the same for the claim and its forms (ClaimRules' reads answer null for a refused one, which would read as "deleted"). */
  function unread(names) {
    var C = root.Cache, l = [], i;
    try { l = C && typeof C.unread === 'function' ? C.unread() || [] : []; } catch (e) { l = []; }
    for (i = 0; i < l.length; i++) if (names.indexOf(l[i]) >= 0) return true;
    return false;
  }
  function probe(incId) {
    var D = root.DB;
    if (!D || typeof D.get !== 'function') return Promise.reject(new Error('no database'));
    return Promise.all([D.get('incidents', incId), D.get('claims', CR().claimIdOf(incId))]);
  }
  function failHtml() { return Kt().error({ title: W.t('csReadFail'), act: 'clRetry' }); }
  function goneHtml() { return Kt().empty({ icon: 'doc', title: W.t('pcGone') }); }

  /* the footer's one button, its hint line always drawn so the reason can change in place */
  function primaryHtml(label, act, control, hint, disabled) {
    return Kt().button({ label: label, act: act, control: control, disabled: !!disabled, hint: hint || '\u00a0' });
  }
  function primaryBtn(el) { return el.querySelector('.k-sheet-act .k-btn-primary'); }
  function setPrimary(el, disabled, hint, label) {
    var b = primaryBtn(el);
    if (!b) return;
    if (disabled) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    if (label !== undefined) { var sp = b.querySelector('span'); if (sp) sp.textContent = label; }
    var p = el.querySelector('.k-sheet-act .k-hint');
    if (p) { p.textContent = hint || '\u00a0'; p.classList.remove('k-hint-err'); }
  }
  function setFoot(el, html) {
    var a = el.querySelector('.k-sheet-act');
    if (!a && html) {
      a = root.document.createElement('div');
      a.className = 'k-sheet-act k-n1';
      el.appendChild(a);
    }
    if (a) a.innerHTML = html;
  }
  function setTitle(el, s) { var t = el.querySelector('.k-sheet-title'); if (t) t.textContent = s; }
  function setSub(el, s) { var t = el.querySelector('.k-sheet-sub'); if (t) t.textContent = s; }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here and in a node
     test of one file. `redraw`: the open sheet's own draw, called once when the copy is here. */
  function arriving(ctx, redraw) { return ctx && ctx.arriving ? ctx.arriving(redraw) : ''; }
  function focusSel(el, sel) {
    var n = el && el.querySelector(sel);
    if (n && typeof n.focus === 'function') { try { n.focus(); } catch (e) { /* focus is a courtesy */ } }
    return n;
  }
  /* an input event sent from here, so the kit's own listener marks the sheet dirty (a chip is a click, not an input) */
  function markDirty(el) {
    try { el.dispatchEvent(new root.Event('input', { bubbles: true })); } catch (e) { /* no Event constructor: nothing to mark */ }
  }
  function toastSaved(word) { Kt().toast(offline() ? W.t('shSavedPhone') : word); }
  function groupHtml(head, rows, foot) { return Kt().group({ head: head, rows: rows, foot: foot }); }
  /* a row the kit draws, then marked off with its reason: a press shakes it and says why (Kit.on) */
  function offRow(html, why) {
    return html.replace(/^<button type="button" class="k-row/, '<button type="button" aria-disabled="true" data-why="' + esc(why) + '" class="k-row');
  }

  /* 2.8: Enter in a one-line box presses the sheet's primary button, as a click would. Not the claim's: see claimSpec. */
  function enterSaves(el) {
    onceOn(el, 'keydown', 'enter', function (ev) {
      if (ev.key !== 'Enter') return;
      var t = ev.target;
      if (!t || t.tagName !== 'INPUT' || !/^(text|number|date|time|search|tel|email|url)$/.test(t.type || 'text')) return;
      if (ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      if (ev.repeat) return;
      var b = primaryBtn(el);
      if (b && typeof b.click === 'function') b.click();
    });
  }

  /* ===== the words of the rules' codes ======================================================================= */

  function stopWords(st) {
    switch (st && st.code) {
      case 'no_bus': return W.t('pcStopNoBus');
      case 'no_paper': return W.t('clStopNoPolicy', { reg: st.reg || '' });
      case 'no_policy_number': return W.t('clStopNoNumber');
      case 'no_insurers': return W.t('pcStopNoInsurers');
      case 'no_insurer': return W.t('pcStopNoInsurer', { policy: st.policy || '' });
      case 'no_address': return W.t('pcStopNoAddress', { insurer: st.insurer || '' });
      case 'uploading': return say('pcStopUploading', { n: st.n }, st.n);
      case 'accident_in_future': return W.t('pcStopFuture');
      case 'too_many_photos': return W.t('pcStopTooMany');
    }
    return '';
  }

  function whyWords(p) {
    if (!p) return '';
    switch (p.code) {
      case 'noPermission': return W.t('pcWhyPerm');
      case 'offline': return W.t('pcWhyOffline');
      case 'mailNotSet': return W.t('clWhyNoMail');
      case 'noInsurer': return W.t('pcWhyNoInsurer');
      case 'noAddress': return W.t('pcStopNoAddress', { insurer: p.insurer || '' });
      case 'stopped': return stopWords(p.stop);
      case 'noPreview': return W.t('pcWhyNoPreview');
    }
    return W.t('pcWhyChecking');
  }

  /* An attachment the server names ({ key, name }) in this sheet's words: the key says which kind; a damage photo's number is the one
     both sides count. Its English name is matched, never drawn. */
  function itemWord(it) {
    var k = text(it && it.key), m = /(\d+)\s*$/.exec(text(it && it.name));
    if (k === 'paper') return W.t('pcAttPaper');
    if (k === 'licFront') return W.t('pcAttLicFront');
    if (k === 'licBack') return W.t('pcAttLicBack');
    if ((k.slice(0, 4) === 'inc:' || k.slice(0, 3) === 'cl:') && m) return W.t('pcAttDamage', { n: Number(m[1]) });
    return text(it && it.name);
  }
  function itemsWords(items, many) {
    var l = Array.isArray(items) ? items : [];
    if (many && l.length > 3) return say('pcItems', { n: l.length }, l.length);
    return l.map(itemWord).join(', ');
  }
  var FIELD_WORD = { 'insurer email': 'pcClaimAddress', 'copy addresses': 'pcCopyTo', subject: 'pcSubject', note: 'pcWhat',
                     sender: 'pcFrom', address: 'pcToAddr' };
  function fieldWords(f) {
    f = text(f);
    if (!f) return '';
    if (has(FIELD_WORD, f)) return W.t(FIELD_WORD[f]);
    if (f === 'Insurance paper') return W.t('pcAttPaper');
    if (f === 'Driving licence, front') return W.t('pcAttLicFront');
    if (f === 'Driving licence, back') return W.t('pcAttLicBack');
    var m = /^Damage photo (\d+)$/.exec(f);
    return m ? W.t('pcAttDamage', { n: Number(m[1]) }) : '';
  }

  /* 8.4: what a refused Send says, by the server's code. Never the server's English. */
  function failWords(res) {
    var code = res && res.code, fw;
    switch (code) {
      case 'smtp_auth': return W.t('pcFailAuth');
      case 'smtp_no_tls': return W.t('pcFailNoTls');
      case 'smtp_unreachable': return W.t('pcFailReach');
      case 'smtp_address': return W.t('pcFailAddress', { address: text(res.address) });
      case 'smtp_too_large': return W.t('pcFailBig');
      case 'smtp_other': return W.t('pcFailMailOther');
      case 'too_large': return W.t('pcFailTooLarge', { mb: num(res.limitMb) ? res.limitMb : '' });
      case 'mail_not_set': return W.t('pcFailNoMail');
      case 'no_permission': return W.t('pcFailPerm');
      case 'unauthorized': return W.t('pcFailSignIn');
      case 'incident_gone': return W.t('pcGone');
      case 'sending': return text(res.byName) ? W.t('pcFailSending', { name: text(res.byName) }) : W.t('pcFailSendingAnon');
      case 'photo_not_on_server': return W.t('pcFailNotOurs', { names: itemsWords(res.items, false) });
      case 'attachment_unreachable': return W.t('pcFailUnreach', { names: itemsWords(res.items, true) });
      case 'bad_request': fw = fieldWords(res.field); return fw ? W.t('pcFailBad', { field: fw }) : W.t('pcFailBadNone');
      case 'incident_not_on_server': return W.t('pcFailNotYet');
      case 'not_an_accident': return W.t('pcFailNotAcc');
      case 'not_claimed': return W.t('pcFailOther', { words: W.t('pcClosedNot') });
      case 'told_other_way': return W.t('pcFailTold');
      case 'rate_limited': return W.t('pcFailBusy');
      case 'server_error': return W.t('pcFailServer');
    }
    if (CR().STOP_CODES.indexOf(code) >= 0) return W.t('pcFailOther', { words: stopWords(res) });
    return W.t('pcFailUnknown', { code: String(code || '') });
  }

  /* ===================================================================================================== */
  /* claims (4.7)                                                                                            */
  /* ===================================================================================================== */

  function byId(list) {
    var out = {}, i;
    for (i = 0; i < (list || []).length; i++) if (list[i] && list[i].id != null) out[list[i].id] = list[i];
    return out;
  }
  function incIdOf(cl) { return cl.incidentId || String(cl.id).replace(/^cl-/, ''); }
  function closedAt(cl) {
    var d = CR().isClosed(cl) || {};
    if (num(d.at)) return d.at;
    var t = CR().dayMs(d.date);
    return t !== null ? t : (num(cl.updatedAt) ? cl.updatedAt : 0);
  }

  /* The list's model, from rows: every rule asked of ClaimRules. read(store) -> rows. The only arithmetic is the three sums.
     An old claim (brought in from the tracker) not yet picked up is in `old` and nowhere else; once picked up it is in `open`, as any claim. */
  function listModel(read, at) {
    var C = CR(), I = root.Insure, claims = read('claims') || [], notes = read(C.NOTE_STORE) || [];
    var incs = byId(read('incidents')), buses = byId(read('buses')), quiet = {}, qi = C.quietItems(read, at), i;
    for (i = 0; i < qi.length; i++) quiet[qi[i].incidentId] = true;
    var out = { open: [], closed: [], old: [], claimedBefore: 0, told: 0, totals: { claimed: null, approved: null, received: null }, noAmount: 0, cashless: null };
    function add(k, v) { if (v !== null) out.totals[k] = (out.totals[k] || 0) + v; }
    for (i = 0; i < claims.length; i++) {
      var cl = claims[i];
      if (!cl || cl._deleted) continue;
      var open = C.isOpen(cl), closed = !!C.isClosed(cl);
      if (!open && !closed) continue;
      out.told++;
      var incId = incIdOf(cl), inc = incs[incId] && !incs[incId]._deleted ? incs[incId] : null, f = C.resolve(inc, cl, null);
      var bus = f.busId ? buses[f.busId] : null, a = C.amountsOf(cl), old = C.isOld(cl), mine = null, bf = old && cl.before && typeof cl.before === 'object' ? cl.before : {};
      var row = { incidentId: incId, reg: regOf(bus) || (old ? text(bf.vehicle) : ''), old: old, accidentAt: num(f.accidentAt) ? f.accidentAt : null, amounts: a,
                  stage: IW().stage(C.stageInfo(cl, at)), quiet: !!quiet[incId], notclaimed: C.stateOf(cl) === 'notclaimed' };
      if (open) {
        var lw = C.lastWritten(cl, mine = C.notesOf(incId, notes));
        row.days = lw && I ? Math.max(0, I.daysBetween(I.dayOf(lw.at), I.dayOf(at))) : 0;
        add('claimed', a.claimed); add('approved', a.approved); add('received', a.received);
        if (a.cashless !== null) out.cashless = (out.cashless || 0) + a.cashless;
        if (a.claimed === null && a.approved === null && a.received === null && a.cashless === null) out.noAmount++;
        if (old && a.claimed !== null) out.claimedBefore += a.claimed;
        if (old && !C.pickedUp(cl, mine)) {
          row.claimNo = text(cl.claimNo); row.insurer = text(bf.insurer); row.lastMailOn = C.dayStr(bf.lastMailOn);
          row.look = C.lookAgainOf(cl, mine); row.where = IW().trackerStage(bf.stage);
          out.old.push(row);
        } else out.open.push(row);
      } else {
        row.closedAt = closedAt(cl);
        out.closed.push(row);
      }
    }
    out.open.sort(function (a, b) {
      if (b.days !== a.days) return b.days - a.days;
      var x = a.accidentAt === null ? Infinity : a.accidentAt, y = b.accidentAt === null ? Infinity : b.accidentAt;
      return x !== y ? (x < y ? -1 : 1) : String(a.incidentId).localeCompare(String(b.incidentId));
    });
    out.closed.sort(function (a, b) { return (b.closedAt - a.closedAt) || String(a.incidentId).localeCompare(String(b.incidentId)); });
    /* group 4: a look-again day first (soonest, days gone by first), then the newest last mail, none last; ties by incident id */
    out.old.sort(function (a, b) {
      if ((a.look !== null) !== (b.look !== null)) return a.look !== null ? -1 : 1;
      if (a.look !== null && a.look !== b.look) return a.look < b.look ? -1 : 1;
      if (a.look === null && a.lastMailOn !== b.lastMailOn) {
        if (a.lastMailOn === null || b.lastMailOn === null) return a.lastMailOn === null ? 1 : -1;
        return a.lastMailOn > b.lastMailOn ? -1 : 1;
      }
      return String(a.incidentId).localeCompare(String(b.incidentId));
    });
    return out;
  }

  /* " · claimed ₹a · approved ₹b · received ₹c" with only the parts it has, in either language */
  function amountsLine(a, onlyClaimed) {
    var marks = { a: '\u0001', b: '\u0002', c: '\u0003' }, vals = { '\u0001': a.claimed, '\u0002': a.approved, '\u0003': a.received };
    var parts = W.t('csAmounts', marks).split(' \u00b7 '), out = [], i;
    for (i = 1; i < parts.length; i++) {
      var p = parts[i], m = /[\u0001-\u0003]/.exec(p);
      if (!m || vals[m[0]] === null || (onlyClaimed && m[0] !== '\u0001')) continue;
      out.push(p.replace(m[0], inr(vals[m[0]])));
    }
    return out.length ? ' \u00b7 ' + out.join(' \u00b7 ') : '';
  }

  /* an old claim with no bus names its vehicle as the tracker wrote it, blank or not; with no accident day it says no "accident" at all */
  function oldTitle(reg, at) {
    var r = reg || W.t('ocNoVehicle');
    return num(at) ? W.t('csRowT', { reg: r, date: IW().date(at) }) : r;
  }
  function rowTitle(r) { return r.old ? oldTitle(r.reg, r.accidentAt) : W.t('csRowT', { reg: r.reg, date: r.accidentAt !== null ? IW().date(r.accidentAt) : '' }); }

  /* a group 4 row (UI 2.3): two cut lines, the short fixed things first so an ellipsis can only cut the insurer or the stage */
  function oldRow(r) {
    var K = Kt(), C = CR(), today = C.today(now()), badge = '', mail;
    var l1 = W.t(r.claimNo ? 'ocRowNo' : 'ocRowNoNone', { no: r.claimNo }) + (r.insurer ? ' \u00b7 ' + r.insurer : '');
    mail = r.lastMailOn ? W.t('ocRowMail', { date: IW().day(r.lastMailOn), stage: r.where }) : W.t('ocRowMailNone', { stage: r.where });
    if (r.look) badge = K.badge(r.look === today ? W.t('ocLookToday') : W.t('ocLookBadge', { date: IW().day(r.look) }), r.look <= today ? 'amber' : 'grey');
    /* The look-again badge stands at the end of the mail line, not beside the title: beside it, at 360 px, it left the title so little room that
       the kit's two-line title wrapped (93 px against 75) and, held to one line, cut the registration. The title has the whole width, and what
       is cut, if anything, is the end of the accident date. The mail line gives way to the badge, which never shrinks (insurance.css .oc-lb). */
    return K.row({ act: 'clOpen', args: String(r.incidentId), control: 'cl-row', title: rowTitle(r),
                   sub: { html: '<span class="oc-l">' + esc(l1) + '</span><span class="oc-l' + (badge ? ' oc-lb' : '') + '"><span class="oc-lt">' + esc(mail) + '</span>' + badge + '</span>' },
                   chevron: true })
      .replace('class="k-row ', 'class="k-row oc-row ');
  }

  function listBody(m, ctx, v) {
    var K = Kt(), out = '';
    if (!m.open.length && !m.closed.length && !m.old.length) return K.empty({ icon: 'doc', title: W.t('csEmpty') });
    function cell(word, n) {
      return '<span class="in-count"><span class="in-count-n">' + esc(n === null ? '-' : money(n)) + '</span><span class="in-count-l">' + esc(W.t(word)) + '</span></span>';
    }
    out += '<div class="in-counts in-counts-3">' + cell('csClaimed', m.totals.claimed) + cell('csApproved', m.totals.approved) + cell('csReceived', m.totals.received) + '</div>';
    if (m.noAmount) out += '<p class="k-foot">' + esc(say('csNoAmount', { n: m.noAmount }, m.noAmount)) + '</p>';
    if (m.cashless) out += '<p class="k-foot">' + esc(W.t('csCashless', { n: inr(m.cashless) })) + '</p>';
    if (m.claimedBefore > 0) out += '<p class="k-foot">' + esc(W.t('ocClaimedBefore', { n: inr(m.claimedBefore) })) + '</p>';
    if (m.open.length) {
      out += groupHtml(W.t('csOpen', { n: m.open.length }), m.open.map(function (r) {
        return K.row({ act: 'clOpen', args: String(r.incidentId), control: 'cl-row', title: rowTitle(r),
                       sub: r.stage.text + amountsLine(r.amounts, !!ctx.desk), badge: K.badge(say('csDaysQuiet', { n: r.days }, r.days), r.quiet ? 'amber' : 'grey'), chevron: true });
      }));
    }
    var shown = v.all ? m.closed : m.closed.slice(0, CLOSED_ROWS);
    v.firstNew = null;
    if (m.old.length) {
      var left = Math.min(OLD_FIRST, Math.max(OLD_MIN, LIST_MAX - m.open.length - shown.length)), oshown = v.oldAll ? m.old : m.old.slice(0, left);
      var orows = oshown.map(oldRow);
      if (oshown.length < m.old.length) {
        v.firstNew = m.old[oshown.length].incidentId;
        orows.push(K.row({ act: 'ocMore', title: W.t('shMore', [m.old.length - oshown.length]) }));
      }
      out += groupHtml(W.t('ocGroupH', { n: m.old.length }), orows, W.t('ocGroupFoot'));
    }
    if (m.closed.length) {
      var rows = shown.map(function (r) {
        return K.row({ act: 'clOpen', args: String(r.incidentId), control: 'cl-row', title: rowTitle(r), badge: K.badge(r.stage.text, r.stage.tone), chevron: true });
      });
      if (shown.length < m.closed.length) rows.push(K.row({ act: 'clMore', title: W.t('shMore', [m.closed.length - shown.length]) }));
      out += groupHtml(W.t('csClosed', { n: m.closed.length }), rows);
    }
    return out;
  }

  function listSub(m) {
    if (offline()) return asOf();
    var n = m.open.length + m.old.length;
    return n ? say('csCountOpen', { n: n }, n) : W.t('csNoOpen');
  }

  function claimsSpec(args, ctx) {
    var K = Kt();
    if (!ctx.can('logIncident')) return lockedSpec('claims', W.t('clRow'));
    var v = { off: null, closed: false, last: '', all: false, oldAll: false, firstNew: null, focusRow: null, asked: false };
    return {
      name: 'claims', detent: 'large', title: W.t('clRow'), sub: ' ', body: '',
      onClose: function () { v.closed = true; if (v.off) { v.off(); v.off = null; } },
      onOpen: function (h) {
        v.closed = false; v.last = '';
        var el = h.el, timer = null;
        function paint(body) { clearTimeout(timer); if (body !== v.last) { h.update(body); v.last = body; } }
        function draw() {
          if (v.closed) return;
          if (unread(['claims'])) { setSub(el, ' '); paint(failHtml()); return; }
          var cache = (root.S && root.S.cache) || {};
          if (!Array.isArray(cache.claims)) {
            if (!v.asked) { v.asked = true; Promise.resolve(ctx.load(STORES)).then(draw, draw); }
            return;
          }
          var coming = arriving(ctx, draw);
          if (coming) { setSub(el, coming); paint(K.skeleton(4)); return; }
          var m = listModel(function (s) { return ctx.rows(s); }, ctx.now());
          setSub(el, listSub(m));
          paint(listBody(m, ctx, v));
          /* "more" in group 4 draws the rest in place and leaves the cursor on the first row that is new */
          if (v.focusRow !== null) { var fr = v.focusRow; v.focusRow = null; focusSel(el, '[data-control="cl-row"][data-args="' + String(fr).replace(/["\\]/g, '') + '"]'); }
        }
        K.on(el, 'clOpen', function (b) { ctx.open('claim', { incidentId: String(b.args) }, b); });
        K.on(el, 'clMore', function () { v.all = true; draw(); });
        K.on(el, 'ocMore', function () { v.oldAll = true; v.focusRow = v.firstNew; draw(); });
        K.on(el, 'clRetry', function () { v.last = ''; Promise.resolve(ctx.load(STORES)).then(draw, draw); });
        if (v.off) v.off();
        v.off = App.onData(draw);
        timer = setTimeout(function () { if (!v.last) h.update(K.skeleton(4)); }, 150);
        v.asked = false;
        Promise.resolve(ctx.load(STORES)).then(draw, draw);
        draw();
      }
    };
  }

  /* the Money row (3): null, so not drawn, until a claim has been told or closed; the office never holds logIncident */
  function slotTitle(ctx) {
    var claims = ctx.rows('claims'), i;
    for (i = 0; i < claims.length; i++) if (claims[i] && !claims[i]._deleted && (CR().isOpen(claims[i]) || CR().isClosed(claims[i]))) return W.t('clRow');
    return null;
  }
  function slotSub(ctx) {
    var claims = ctx.rows('claims'), n = 0, i, coming = arriving(ctx);
    if (coming) return coming;
    for (i = 0; i < claims.length; i++) if (claims[i] && CR().isOpen(claims[i])) n++;
    return n ? say('csCountOpen', { n: n }, n) : W.t('csNoOpen');
  }

  /* ===================================================================================================== */
  /* claim (4.8)                                                                                             */
  /* ===================================================================================================== */

  var results = {};          // incidentId -> the last Send's answer, kept for as long as the app is open (4.8)
  var inFlight = {};         // incidentId -> true while its Send is out
  var live = {};             // incidentId -> the open claim's redraw, for a small form that has just saved
  var focusAfter = {};       // incidentId -> the row to put the cursor on when the claim is drawn next

  /* what ClaimRules' sheet questions take (its file's head says what is in one) */
  function rulesCtx(c) {
    return { inc: c.inc, claim: c.claim, bus: c.bus, garage: c.garage, policies: c.policies, users: c.users,
             vals: { draft: c.draft }, uploading: c.uploading || 0, now: now(), canSend: canNow('sendClaim'), offline: offline(),
             sending: !!inFlight[c.incId], preview: c.preview, pstate: c.pstate, stale: (c.pgen || 0) !== (c.gen || 0) };
  }
  function shown(c) { var r = results[c.incId]; return (r && r.kind === 'sent' && r.claim && !(c.claim && c.claim.sentAt)) ? r.claim : c.claim; }
  function kindOf(c) {
    if (c.gone) return 'gone';
    var r = results[c.incId];
    if (r && r.kind === 'sent' && !(c.claim && CR().stateOf(c.claim) !== 'draft')) return r.claim ? 'told' : 'sending';
    var st = CR().stateOf(c.claim);
    return st === 'sent' || st === 'told' ? 'told' : (st === 'notclaimed' ? 'notclaimed' : 'draft');
  }
  function went(c) { var r = results[c.incId]; return !!(r && r.kind === 'went'); }
  function pendingClaim(c) {
    var S = root.Sync, ids = null;
    try { ids = S && typeof S.pendingIds === 'function' ? S.pendingIds('claims') : null; } catch (e) { ids = null; }
    return !!(ids && ids.indexOf(CR().claimIdOf(c.incId)) >= 0);
  }
  function titleSub(c) {
    var f = CR().resolve(c.inc, shown(c), c.draft);
    if (c.bus) return W.t('csRowT', { reg: regOf(c.bus), date: num(f.accidentAt) ? IW().date(f.accidentAt) : '' });
    /* an old claim has no driver record: the tracker's vehicle text stands where the registration goes */
    if (CR().isOld(c.claim)) return oldTitle(c.claim.before && typeof c.claim.before === 'object' ? text(c.claim.before.vehicle) : '', f.accidentAt);
    return c.driver ? text(c.driver.name) : ' ';
  }

  /* ---------- A. not told yet: one builder per region ---------- */

  function stateRegion(c) {
    var K = Kt(), C = CR(), rc = rulesCtx(c);
    if (went(c)) return groupHtml(undefined, [K.row({ icon: { name: 'warning', tone: 'red' }, title: W.t('pcStateWent') })]);
    var f = C.fieldsOf(rc), ins = C.insurerOf(rc), h = C.hours(f.accidentAt, C.windowHours(ins), rc.now);
    var sub = W.t('pcStateDraft') + (c.keptAt ? ' \u00b7 ' + W.t('clKept', { time: IW().time(c.keptAt) }) : '');
    return groupHtml(undefined, [K.row({ icon: { name: 'clock', tone: h && h.late ? 'red' : 'amber' }, title: h ? IW().hours(h) : W.t('pcStateDraft'),
                                         sub: sub, badge: pendingClaim(c) ? K.badge(W.t('shNotSent'), 'grey') : '' })], ins ? undefined : W.t('attClaimNoIns'));
  }

  function suggestRegion(c) {
    var C = CR(), s = C.suggestOf(c.claim);
    if (!s || went(c)) return '';
    var me = (root.S && root.S.user) || {}, off = inFlight[c.incId] ? ' aria-disabled="true"' : '', btns = '', line;
    function b(act, word) { return '<button type="button" class="fl-ib" data-act="' + act + '"' + off + '>' + esc(W.t(word)) + '</button>'; }
    if (canNow('notClaim')) {
      line = W.t('pcSuggestLine', { name: C.suggesterName(s, c.users), why: text(s.why) });
      btns = b('clMarkNot', 'pcMarkNot') + b('clClaimIt', 'pcClaimIt');
    } else if (!s.by || s.by === me.id) {
      line = W.t('pcSuggestMine', { why: text(s.why) });
      if (canNow('suggestNotClaim')) btns = b('clSuggestDrop', 'pcSuggestDrop');
    } else line = W.t('pcSuggestLine', { name: C.suggesterName(s, c.users), why: text(s.why) });
    return '<article class="fl-icard"><p class="fl-iname">' + esc(line) + '</p>' + (btns ? '<div class="fl-ibtns">' + btns + '</div>' : '') + '</article>';
  }

  function stopRegion(c) {
    var K = Kt(), list = CR().stoppersOf(rulesCtx(c)), rows = [];
    if (!list.length) return '';
    list.forEach(function (st) {
      var o = { icon: { name: 'warning', tone: 'amber' }, title: stopWords(st) };
      if (st.code === 'no_bus') { o.sub = W.t('pcFixBus'); o.act = 'clFixBus'; o.chevron = true; }
      else if (st.code === 'no_paper') { o.sub = W.t('poAdd'); o.act = 'clFixPolicy'; o.args = 'add'; o.chevron = true; }
      else if (st.code === 'no_policy_number') { o.sub = W.t('poCorrect'); o.act = 'clFixPolicy'; o.args = 'correct'; o.chevron = true; }
      else if (st.code === 'no_insurers') { o.sub = W.t('meInsAdd'); o.act = 'clAddInsurer'; o.chevron = true; }
      else if (st.code === 'no_insurer') { o.act = 'clFocus'; o.args = 'cl-ins'; }
      else if (st.code === 'no_address') { o.sub = W.t('pcFixInsurer', { insurer: st.insurer || '' }); o.act = 'clOpenInsurer'; o.args = String(st.id); o.chevron = true; }
      else if (st.code === 'accident_in_future') { o.act = 'clFocus'; o.args = 'cl-date'; }
      else if (st.code === 'too_many_photos') { o.act = 'clFocus'; o.args = 'cl-att'; }
      rows.push(K.row(o));
    });
    return groupHtml(W.t('pcStopTitle'), rows);
  }

  function toRegion(c) {
    var K = Kt(), C = CR(), rc = rulesCtx(c), paper = C.paperOf(rc), policy = text((paper || {}).number), ins = C.insurerOf(rc);
    var list = C.insurersOf(c.garage), head = W.t('pcTo'), foot;
    if (ins) {
      var cc = Array.isArray(ins.cc) ? ins.cc.filter(C.isAddress) : C.ccList(ins.cc).filter(C.isAddress), mail = text(ins.email);
      if (canNow('garageSetup')) head = { title: W.t('pcTo'), link: { label: W.t('pcChange'), act: 'clOpenInsurer', args: String(ins.id) } };
      foot = (c.linkState === 'kept' ? W.t('pcInsurerKept', { policy: policy }) + ' ' : '') + W.t('clCopyCompany');
      return groupHtml(head, [K.row({ title: W.t('pcInsurer'), right: text(ins.name) }),
                              K.row({ title: W.t('pcClaimAddress'), right: mail || W.t('pcNotSet') }),
                              K.row({ title: W.t('pcCopyTo'), sub: cc.length ? cc.join(', ') : W.t('pcNotSet') })], foot);
    }
    if (policy && list.length) {
      var on = !offline() && c.linkState !== 'saving';
      var opts = '<option value="" selected disabled>' + esc(W.t('pcInsurerPickPh')) + '</option>' + list.map(function (x) {
        return '<option value="' + esc(x.id) + '">' + esc(text(x.name)) + '</option>';
      }).join('');
      var sel = '<label class="k-field sh-stack" for="cl-ins"><span class="k-field-l">' + esc(W.t('pcInsurerPick', { policy: policy })) + '</span>' +
        '<select class="in-sel" id="cl-ins" data-k-saved' + (on ? '' : ' disabled') + '>' + opts + '</select>' +
        (offline() ? '<p class="sh-fact">' + esc(W.t('shOffline')) + '</p>' : '') + '</label>';
      return '<div class="in-form">' + groupHtml(head, [sel], W.t('clCopyCompany')) + '</div>';
    }
    return groupHtml(head, [K.row({ title: W.t('pcInsurer'), right: W.t('pcNotSet') })], W.t('clCopyCompany'));
  }

  function whenRegion(c) {
    var K = Kt(), C = CR(), f = C.fieldsOf(rulesCtx(c)), at = num(f.accidentAt) ? f.accidentAt : null, max = C.MAX;
    var day = c.date != null ? c.date : (at !== null ? C.ymd(at) : ''), time = c.time != null ? c.time : (at !== null ? C.hhmm(at) : '');
    var touched = !!(c.claim && has(c.claim, 'accidentAt')) || has(c.draft, 'accidentAt');
    var two = '<div class="in-two">' + K.field({ id: 'cl-date', type: 'date', label: W.t('pcDate'), value: day }) + K.field({ id: 'cl-time', type: 'time', label: W.t('pcTime'), value: time }) + '</div>';
    var place = K.field({ id: 'cl-place', label: W.t('pcPlace'), stack: true, placeholder: W.t('pcPlacePh'), maxlength: max.place, value: f.place });
    return '<div class="in-form">' + groupHtml(W.t('pcWhen'), [two, place], touched ? undefined : { html: '<span data-cl-src>' + esc(W.t('pcSrcWhen')) + '</span>' }) + '</div>';
  }

  function whatRegion(c) {
    var f = CR().fieldsOf(rulesCtx(c));
    return '<div class="in-form">' + groupHtml(W.t('pcWhat'), ['<label class="k-field" for="cl-note"><span class="k-vh">' + esc(W.t('pcWhat')) + '</span>' +
      '<textarea class="me-text" id="cl-note" rows="5" maxlength="' + CR().MAX.note + '">' + esc(f.note) + '</textarea></label>']) + '</div>';
  }

  function attName(a) {
    if (a.kind === 'damage') return W.t('pcAttDamage', { n: a.n });
    return W.t(a.kind === 'paper' ? 'pcAttPaper' : (a.kind === 'licFront' ? 'pcAttLicFront' : 'pcAttLicBack'));
  }
  function attList(c) {
    var C = CR(), rc = rulesCtx(c), f = C.fieldsOf(rc);
    return C.attachmentsFor(c.inc, f, C.paperOf(rc), C.licenceOf(c.driver), C.docOf(rc));
  }
  function attRegion(c) {
    var K = Kt(), list = attList(c), r = results[c.incId], big = r && r.tooBig, bigKeys = {}, pend = c.pendingKeys || {}, rows = [], damage = 0, i;
    if (big) (big.items || []).forEach(function (x) { bigKeys[x.key] = true; });
    for (i = 0; i < list.length; i++) {
      var a = list[i], lic = a.kind === 'licFront' || a.kind === 'licBack', title = attName(a);
      if (a.kind === 'damage') damage++;
      if (!a.held) {
        rows.push('<div class="k-row"><span class="cl-att-i">' + icon('doc', 17) + '</span><span class="k-row-main"><span class="k-row-title">' + esc(title) +
          '</span><span class="k-row-sub">' + esc(W.t('pcAttNotHeld')) + '</span></span></div>');
        continue;
      }
      /* a licence picture is not fetched until it is ticked; a PDF is no picture */
      var pic = (lic && !a.ticked) || a.pdf ? '<span class="cl-att-i">' + icon('doc', 17) + '</span>' : '<img class="cl-att-i" src="' + K.pic(a.src) + '" alt="" referrerpolicy="no-referrer">';
      var subs = [];
      if (lic) subs.push(W.t('pcAttLicWhy'));
      if (pend[a.key]) subs.push(W.t('pcAttSending'));
      if (bigKeys[a.key]) subs.push(W.t('pcAttTooBig'));
      rows.push('<label class="k-row">' + pic + '<span class="k-row-main"><span class="k-row-title">' + esc(title) + '</span>' +
        (subs.length ? '<span class="k-row-sub">' + esc(subs.join(' \u00b7 ')) + '</span>' : '') + '</span>' +
        '<input class="cl-tick" type="checkbox" data-cl-tick="' + esc(a.key) + '"' + (a.ticked ? ' checked' : '') + (inFlight[c.incId] ? ' aria-disabled="true"' : '') + '></label>');
    }
    if (damage < CR().MAX.damage) {
      rows.push('<label class="k-row in-file"><span class="k-tile-ic k-t-grey">' + icon('camera', 17) + '</span><span class="k-row-main"><span class="k-row-title">' +
        esc(W.t('pcAttAdd')) + '</span></span><input class="k-vh" id="cl-photo" type="file" data-k-saved accept="image/*"></label>');
    }
    var out = '<div id="cl-att" tabindex="-1">' + groupHtml(W.t('pcAttach'), rows) + (c.picBad ? K.picBad('cl-photo-bad', true) : '') + '</div>';
    if (big) out += '<p class="in-warn in-warn-bad">' + icon('warning', 14) + '<span>' + esc(W.t('pcTooBig', { mb: big.limitMb, names: itemsWords(big.items, false) })) + '</span></p>';
    return out;
  }

  function kv(word, value) {
    var v = text(value);
    return '<dt>' + esc(W.t(word)) + '</dt><dd>' + esc(v || W.t('pcNotRecorded')) + '</dd>';
  }
  function factsRegion(c) {
    var C = CR(), b = c.bus, paper = C.paperOf(rulesCtx(c)), out, d = c.driver;
    out = '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('pcBus')) + '</h2></div><div class="n4-card in-facts"><dl class="gp-kv">' +
      kv('pcReg', regOf(b)) + kv('pcMake', b ? [text(b.company), text(b.model)].filter(function (x) { return !!x; }).join(' ') : '') +
      kv('pcChassis', b && b.chassis) + kv('pcEngine', b && b.engine) + kv('pcPolicy', (paper || {}).number) + '</dl>';
    var exp = C.paperDay((paper || {}).expiry);
    if (exp) out += '<p class="sh-fact">' + esc(W.t('pcPolicyRuns', { date: IW().day(exp) })) + '</p>';
    out += '</div><div class="k-section"><h2 class="k-section-t">' + esc(W.t('pcDriver')) + '</h2></div><div class="n4-card in-facts">';
    if (!d) return out + '<p class="sh-fact">' + esc(W.t('pcNoDriverRec')) + '</p></div>';
    var lic = C.licenceOf(d), no = text(lic.number), lexp = C.paperDay(lic.expiry);
    out += '<dl class="gp-kv">' + kv('pcDriverName', d.name);
    if (no) out += kv('pcLicNo', no) + kv('pcLicExp', lexp ? IW().day(lexp) : '');
    out += '</dl>';
    if (!no) out += '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(W.t('pcNoLicence')) + '</span></p>';
    return out + '</div>';
  }

  function mailRegion(c) {
    var K = Kt(), p = c.preview;
    if (!p || c.pstate !== 'ok') return groupHtml(W.t('pcMail'), [K.row({ title: { html: '<span class="k-muted">' + esc(W.t(offline() ? 'pcMailOffline' : 'pcMailWait')) + '</span>' } })]);
    return groupHtml(W.t('pcMail'), [K.row({ title: W.t('pcSubject'), sub: text(p.subject) }),
      '<details class="cl-more"' + (c.mailOpen ? ' open' : '') + '><summary class="k-row k-row-tap"><span class="k-row-main"><span class="k-row-title">' + esc(W.t('pcSeeMail')) +
      '</span></span></summary><pre class="cl-mail">' + esc(p.body || '') + '</pre></details>']);
  }

  function otherRegion(c) {
    var K = Kt(), C = CR(), rows = [], busy = !!inFlight[c.incId];
    if (went(c)) return '';
    function mark(html) { return busy ? offRow(html, W.t('pcSending', { insurer: '' })) : html; }
    rows.push(mark(K.row({ act: 'clTold', control: 'cl-told', title: W.t('pcToldBtn'), chevron: true })));
    if (!C.suggestOf(c.claim)) {
      if (canNow('notClaim')) rows.push(mark(K.row({ act: 'clNot', title: W.t('pcNotClaim'), chevron: true })));
      else if (canNow('suggestNotClaim')) rows.push(mark(K.row({ act: 'clNot', title: W.t('pcSuggest'), chevron: true })));
    }
    return groupHtml(undefined, rows);
  }

  /* the footer: the last Send's result (or why no policy here covers the accident's day), then Send with the address under it, then its one reason */
  function footHtml(c) {
    var K = Kt(), C = CR(), rc = rulesCtx(c), r = results[c.incId], line = '';
    if (went(c)) return '<p class="in-warn in-warn-bad" tabindex="-1" data-cl-result>' + icon('warning', 14) + '<span>' + esc(W.t('pcWent', { address: r.address || '' })) + '</span></p>';
    if (r && r.kind === 'fail') {
      line = '<p class="in-warn in-warn-bad" tabindex="-1" data-cl-result>' + icon('warning', 14) + '<span>' + esc(r.words) + '</span></p>';
      /* 8.4: signed out, the app's own sign-in follows. A sheet open holds the session's expiry back, so the way there is drawn here */
      if (r.code === 'unauthorized') line += '<button type="button" class="k-link" data-act="clSignIn">' + esc(W.t('pcSignIn')) + '</button>';
    }
    else if (r && (r.kind === 'noanswer' || r.kind === 'changed')) line = '<p class="in-warn" tabindex="-1" data-cl-result>' + icon('warning', 14) + '<span>' + esc(W.t(r.kind === 'noanswer' ? 'pcNoAnswer' : 'pcChanged')) + '</span></p>';
    else {
      var ex = C.expiredOf(rc);
      if (ex) line = '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(ex.start ? W.t('pcBeginsWhy', { start: IW().day(ex.start), date: IW().day(ex.date) })
        : W.t('pcExpiredWhy', { expiry: IW().day(ex.expiry), date: IW().day(ex.date) })) + '</span></p>';
    }
    var s = C.sendState(rc), label, addr = s.address || '';
    if (s.code === 'sending') label = W.t('pcSending', { insurer: s.insurer });
    else if (s.code === 'noInsurer') label = W.t('pcSendNoInsurer');
    else if (s.code === 'expired' || s.code === 'notBegun') label = W.t('clSendExpired', { insurer: s.insurer });
    else label = W.t('pcSendNoAddress', { insurer: s.insurer });
    var why = rc.sending ? null : C.whyNot(rc);
    var btn = K.button({ label: { html: '<span class="cl-send"><span>' + esc(label) + '</span>' + (addr && s.code !== 'sending' ? '<span class="cl-send-b">' + esc(addr) + '</span>' : '') + '</span>' },
                         act: 'clSend', control: 'cl-send', disabled: rc.sending || !!why, hint: why ? whyWords(why) : '\u00a0' });
    return line + btn + (why && why.again ? '<button type="button" class="k-link" data-act="clAskAgain">' + esc(W.t('pcAskAgain')) + '</button>' : '');
  }

  var REGIONS = { state: stateRegion, suggest: suggestRegion, stop: stopRegion, to: toRegion, when: whenRegion, what: whatRegion, att: attRegion,
                  facts: factsRegion, mail: mailRegion, other: otherRegion };
  var ORDER = ['state', 'suggest', 'stop', 'to', 'when', 'what', 'att', 'facts', 'mail', 'other'];

  function draftBody(c) {
    c.last = {};
    return ORDER.map(function (n) { var html = REGIONS[n](c); c.last[n] = html; return '<div data-cl-r="' + n + '">' + html + '</div>'; }).join('');
  }

  /* ---------- B. told (sent, or another way) ---------- */

  function stageDay(cl, info) {
    var C = CR(), s;
    if (info.closed) return '';
    if (info.code === 'told') return C.oldToldKnown(cl) ? IW().date(cl.sentAt || cl.toldOtherWayAt) : '';   // an old claim told on no known day has none to give
    if (info.code === 'number') return IW().date(cl.claimNoAt);
    s = C.stepOf(cl, info.code === 'surveyed' ? 'survey' : info.code);
    return s && C.dayStr(s.date) ? IW().day(s.date) : '';
  }
  function stepLine(cl, key, at, desk) {
    var C = CR(), s = C.stepOf(cl, key) || {}, I = IW();
    function tidy(x) { return String(x).replace(/,(\s*)(?=,|\u00b7|$)/g, '$1').replace(/\s+/g, ' ').replace(/^\s*[,\u00b7]\s*/, '').replace(/\s*[,\u00b7]\s*$/, '').replace(/^\s+|\s+$/g, ''); }
    if (key === 'claimNo') return text(cl.claimNo);
    if (key === 'survey') {
      var phone = text(s.phone), ph = phone && /^[0-9 +-]+$/.test(phone) && !desk ? '\u0001' : phone;
      var line = !C.dayStr(s.date) ? tidy([text(s.name), ph].join(', ')) : tidy(W.t(s.date > C.today(at) ? 'pcSurveyPlanned' : 'pcSurveyDone', { name: text(s.name), phone: ph, date: I.day(s.date) }));
      line = esc(line);
      return { html: ph === '\u0001' ? line.replace('\u0001', '<a href="tel:' + esc(phone.replace(/\s+/g, '')) + '">' + esc(phone) + '</a>') : line };
    }
    if (key === 'paid') {
      if (s.how === 'cashless') return W.t('pcCashLine', { garage: text(s.garage), date: I.day(s.date) });
      var pl = W.t('pcPaidLine', { amount: inr(s.amount), date: I.day(s.date), ref: text(s.ref) }), cut = pl.lastIndexOf(' \u00b7 ');
      return text(s.ref) || cut < 0 ? pl : pl.slice(0, cut);
    }
    var on = W.t('pcAmountOn', { amount: inr(s.amount), date: I.day(s.date) });
    return key === 'approved' && text(s.note) ? on + ' \u00b7 ' + text(s.note) : on;
  }
  function stepFilled(cl, key) { return key === 'claimNo' ? !!text(cl.claimNo) : CR().stepFilled(cl, key); }

  function repairFoot(c, cl) {
    if (!c.rows) return '';
    var C = CR(), r = C.repairSoFar(cl, c.inc, { jobcards: c.rows.jobcards, ledger: c.rows.ledger, garage: c.garage });
    if (!r) return '';
    var reg = regOf(c.bus);
    if (!r.cards && r.complete) return W.t('pcRepairNone', { reg: reg });
    var line = say('pcRepairSoFar', { amount: num(r.total) ? inr(r.total) : '-', reg: reg, date: IW().day(r.since), n: r.cards }, r.cards);
    return r.complete ? line : line + ' ' + W.t('n4NotComplete');
  }

  /* a fact of the old claim's "From before Saathi" card: left out when the tracker had nothing */
  function kvIf(word, value) { return text(value) ? kv(word, value) : ''; }
  /* an attribute written by name, so that no link is ever a literal in this file: the only href an old claim draws is ClaimRules.driveLink's */
  function attr(name, value) { return ' ' + name + '="' + esc(value) + '"'; }
  /* one of the two Drive rows (UI 2.4.2): the kit's row drawn on an <a> when the id makes a link, else a plain row that says there is none */
  function driveRow(id, kind, iconName, title) {
    var K = Kt(), url = CR().driveLink(id, kind), o = { icon: { name: iconName, tone: 'grey' }, title: W.t(title) };
    if (!url) { o.sub = W.t('ocNoLink'); return K.row(o); }
    o.sub = W.t('ocOpensDrive'); o.chevron = true;
    return K.row(o).replace(/^<div class="k-row"/, '<a class="k-row k-row-tap oc-link"' + attr('href', url) + attr('target', '_blank') + attr('rel', 'noopener noreferrer'))
      .replace(/<\/div>$/, '</a>');
  }
  /* parts 3, 4 and 5 of an old claim: what the tracker said (UI 2.4.1). Written once by the server's import, never editable here. */
  function beforeParts(c, b) {
    var K = Kt(), C = CR(), I = IW(), docs = Array.isArray(b.docsPending) ? b.docsPending.map(text).filter(function (x) { return !!x; }) : [], mail = C.dayStr(b.lastMailOn);
    var ins = [text(b.insurer), text(b.office)].filter(function (x) { return !!x; }).join(', ');
    var rows = kvIf('ocBInsurer', ins) + kvIf('ocBPolicy', b.policyNo) + kvIf('ocBDriver', b.driver) + kvIf('ocBCover', I.cover(b.mode)) +
      kvIf('ocBWorkshop', b.workshop) + kvIf('ocBStood', I.trackerStage(b.stage)) + kvIf('ocBLastMail', mail ? I.day(mail) : '');
    var out = '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('ocBeforeH')) + '</h2></div><div class="n4-card in-facts">' + (rows ? '<dl class="gp-kv">' + rows + '</dl>' : '') +
      '<p class="sh-fact">' + esc(W.t('ocBroughtBy', { name: C.userName(b.by, c.users), date: I.date(b.at) })) + '</p></div>';
    if (docs.length) {
      out += groupHtml(W.t('ocDocsH', { n: docs.length }), docs.map(function (d) { return K.row({ title: { html: '<span class="sh-wrap">' + esc(d) + '</span>' } }); }));
    } else out += '<p class="sh-fact">' + esc(W.t('ocDocsNone')) + '</p>';
    return out + groupHtml(undefined, [driveRow(b.fileId, 'file', 'doc', 'ocFile'), driveRow(b.folderId, 'folder', 'folder', 'ocFolder')], W.t('ocLinksFoot'));
  }

  function toldBody(c) {
    var K = Kt(), C = CR(), cl = shown(c) || {}, at = now(), st = C.stateOf(cl), info = C.stageInfo(cl, at), sw = IW().stage(info), closed = C.isClosed(cl), out;
    /* an old claim: its day is not known at the stage "claim number" (the claim number came with the tracker; the day would be the import's) */
    var old = C.isOld(cl), sub = old && info.code === 'number' ? '' : stageDay(cl, info);
    out = K.hero({ label: W.t(old ? 'ocStateBefore' : (st === 'sent' ? 'pcStateSent' : 'pcStateTold')), value: sw.text, sub: sub || undefined, tone: sw.tone });
    if (old) {
      /* told before Saathi: names no person */
      out += '<div class="n4-card in-facts"><p>' + esc(C.oldToldKnown(cl) ? W.t('ocToldBefore', { date: IW().date(cl.toldOtherWayAt) }) : W.t('ocToldBeforeNoDay')) + '</p></div>';
      if (cl.before && typeof cl.before === 'object') out += beforeParts(c, cl.before);
    } else if (st === 'sent') {
      var to = Array.isArray(cl.sentTo) ? cl.sentTo.join(', ') : text(cl.sentTo), cc = Array.isArray(cl.sentCc) ? cl.sentCc.join(', ') : text(cl.sentCc);
      var att = Array.isArray(cl.sentAttached) && cl.sentAttached.length ? cl.sentAttached.join(', ') : W.t('pcAttNone');
      out += '<div class="n4-card in-facts"><dl class="gp-kv">' +
        kv('pcSentBy', cl.sentByName || C.userName(cl.sentBy, c.users)) + kv('pcSentAt', IW().date(cl.sentAt) + ' ' + IW().time(cl.sentAt)) +
        kv('pcFrom', cl.sentFrom) + kv('pcToAddr', to) + kv('pcCopyTo', cc) + kv('pcSubject', cl.sentSubject) + kv('pcAttached', att) + '</dl>' +
        '<p class="sh-fact">' + esc(W.t('clBounce')) + '</p></div>' +
        groupHtml(undefined, ['<details class="cl-more"><summary class="k-row k-row-tap"><span class="k-row-main"><span class="k-row-title">' + esc(W.t('clSent')) +
          '</span></span></summary><pre class="cl-mail">' + esc(cl.sentBody || '') + '</pre></details>']);
    } else {
      var how = HOW_WORD[cl.toldHow] ? W.t(HOW_WORD[cl.toldHow]) : '';
      out += '<div class="n4-card in-facts"><p>' + esc(W.t('pcToldBy', { name: C.userName(cl.toldOtherWayBy, c.users), date: IW().date(cl.toldOtherWayAt), time: IW().time(cl.toldOtherWayAt), how: how })) + '</p>' +
        (text(cl.toldRef) ? '<p class="sh-fact">' + esc(W.t('pcToldRefIs', { ref: text(cl.toldRef) })) + '</p>' : '') + '</div>';
    }
    /* what has happened since */
    var steps = ['claimNo'].concat(C.STEPS).map(function (key) {
      var done = stepFilled(cl, key);
      return K.row({ icon: { name: done ? 'check-circle' : 'clock', tone: done ? 'green' : 'grey' }, title: W.t(STEP_WORD[key]),
                     sub: done ? stepLine(cl, key, at, !!c.desk) : W.t('pcNotYet'), act: closed ? undefined : 'clStep', args: closed ? undefined : key, chevron: !closed })
        .replace('class="k-row', 'data-cl-step="' + key + '" class="k-row');
    });
    var a = C.amountsOf(cl), foot = old ? '' : repairFoot(c, cl);   /* years of unrelated job cards are not this claim's repair cost */
    out += groupHtml(W.t('pcSince'), steps, foot || undefined);
    if (a.approved !== null && a.received !== null && a.received < a.approved) out += '<p class="in-warn">' + icon('warning', 14) + '<span>' + esc(W.t('pcShort', { diff: inr(a.approved - a.received) })) + '</span></p>';
    /* follow-ups */
    var notes = c.notes || [], shownN = c.notesAll ? notes : notes.slice(0, NOTE_ROWS);
    var head = closed ? W.t('pcFollow') : { title: W.t('pcFollow'), link: { label: W.t('clNoteNew'), act: 'clStep', args: 'note' } };
    if (notes.length || !closed) {
      var nrows = shownN.map(function (n) {
        var t = C.noteAt(n), who = n.by ? C.userName(n.by, c.users) : text(((root.S && root.S.user) || {}).name), look = C.dayStr(n.lookAgain) ? W.t('pcLookOn', { date: IW().day(n.lookAgain) }) : '';
        if (old && n.from === 'before') {
          /* the tracker's next action: no writer's name, and its complaint as a second line */
          var g = n.grievance && typeof n.grievance === 'object' ? n.grievance : null;
          return K.row({ title: { html: '<span class="sh-wrap">' + esc(text(n.text)) + '</span>' + (g ? '<br><span class="sh-wrap">' +
                           esc(W.t('ocGrievance', { token: text(g.token), filed: IW().day(g.filed), due: IW().day(g.replyDue) })) + '</span>' : '') },
                         sub: W.t('ocNoteFrom', { date: IW().date(t) }) + look });
        }
        return K.row({ title: { html: '<span class="sh-wrap">' + esc(text(n.text)) + '</span>' },
                       sub: who + ', ' + IW().date(t) + ' ' + IW().time(t) + look });
      });
      if (shownN.length < notes.length) nrows.push(K.row({ act: 'clMoreNotes', title: W.t('shMore', [notes.length - shownN.length]) }));
      out += nrows.length ? groupHtml(head, nrows) : groupHtml(head, []).replace('<div class="k-group"></div>', '');
    }
    /* close, or how it was closed */
    if (!closed) {
      var paid = C.stepFilled(cl, 'paid'), settle = K.row({ act: 'clSettle', title: W.t('pcSettle'), sub: paid ? undefined : W.t('pcSettleNeedPaid') });
      out += groupHtml(W.t('pcCloseH'), [paid ? settle : offRow(settle, W.t('pcSettleNeedPaid')),
        K.row({ act: 'clStep', args: 'reject', title: W.t('pcReject'), chevron: true }), K.row({ act: 'clStep', args: 'withdraw', title: W.t('pcWithdraw'), chevron: true })]);
    } else {
      var rows = [K.row({ title: W.t('pcClosedBy', { name: C.closerName(closed, { users: c.users }), date: IW().date(C.closerAt(closed, cl)) }), sub: text(closed.why) || undefined })];
      if (C.mayReopen(cl)) rows.push(K.row({ act: 'clReopen', title: W.t('pcReopen') }));
      out += groupHtml(undefined, rows);
    }
    return out;
  }

  function notClaimedBody(c) {
    var K = Kt(), C = CR(), cl = c.claim || {}, d = C.isClosed(cl) || {};
    var out = K.hero({ label: W.t('pcClosedNot'), sub: W.t('pcNotClaimLine', { why: text(d.why), name: C.closerName(d, { users: c.users }), date: IW().date(C.closerAt(d, cl)) }), tone: 'grey' });
    if (canNow('notClaim') && C.mayReopen(cl)) out += groupHtml(undefined, [K.row({ act: 'clReopen', title: W.t('pcReopen') })]);
    return out;
  }

  /* ---------- the claim sheet ---------- */

  function claimSpec(args, ctx) {
    var K = Kt(), C = CR(), incId = String(args && args.incidentId || '');
    if (!ctx.can('logIncident')) return lockedSpec('claim', W.t('clTitle'));
    var c = { incId: incId, ctx: ctx, desk: !!ctx.desk, draft: {}, pstate: 'none', preview: null, gen: 0, pgen: 0, askSeq: 0, retries: 0,
              closed: false, off: null, last: {}, lastBody: '', lastFoot: null, kind: null, t: {} };
    function timers() { ['keep', 'ask', 'check', 'poll'].forEach(function (k) { clearTimeout(c.t[k]); c.t[k] = null; }); }
    return {
      name: 'claim', detent: 'large', title: W.t('clTitle'), sub: ' ', body: '',
      onClose: function () {
        /* closing with a keep waiting writes it first, and asked nothing (2.1) */
        if (c.t.keep) { clearTimeout(c.t.keep); c.t.keep = null; keepNow(c); }
        c.closed = true; timers();
        if (c.off) { c.off(); c.off = null; }
        if (live[incId] === c.redraw) delete live[incId];
      },
      onOpen: function (h) {
        c.closed = false; c.h = h; c.lastBody = ''; c.lastFoot = null; c.kind = null;
        var el = h.el, shownAny = false, sk = null;
        timers();
        c.el = el;

        /* ----- reading ----- */
        function load() {
          var tok = c.loadTok = (c.loadTok || 0) + 1;
          return probe(incId).then(function () {
            if (unread(['claims', 'incidents', 'buses', 'meta'])) throw new Error('unread');
            return C.load(incId);
          }).then(function (o) {
            if (c.closed || tok !== c.loadTok) return null;
            c.fail = false;
            c.gone = !o.inc && !o.claim;
            if (!o.inc && o.claim && C.stateOf(o.claim) === 'draft') c.gone = true;
            c.inc = o.inc || { id: incId }; c.claim = o.claim; c.garage = o.garage; c.buses = o.buses; c.users = o.users; c.policies = o.policies;
            c.bus = C.busOf(c);
            var did = c.inc.driverId;
            return Promise.all([C.isOld(c.claim) ? null : C.get('drivers', did), C.sinceRows({ incId: incId, inc: c.inc, claim: shown(c), sentClaim: null })]).then(function (r) {
              if (c.closed || tok !== c.loadTok) return null;
              c.driver = r[0] && !r[0]._deleted ? r[0] : null;
              if (r[1]) { c.notes = r[1].notes; c.rows = r[1].rows; }
              var up = C.uploadingOf({ incId: incId, inc: c.inc, claim: c.claim, draft: c.draft });
              c.uploading = up.n; c.pendingKeys = up.keys;
              return c;
            });
          }, function () { if (!c.closed && tok === c.loadTok) { c.fail = true; } return c.closed || tok !== c.loadTok ? null : c; });
        }

        /* ----- drawing ----- */
        function paintFoot(html) { if (html !== c.lastFoot) { setFoot(el, html); c.lastFoot = html; } }
        function drawAll() {
          if (c.closed) return;
          shownAny = true; clearTimeout(sk);
          /* while the first copy is arriving an accident that was told reads as one that was not, and one that is on its way as deleted */
          var coming = c.fail ? '' : arriving(ctx, reloadAll), body, foot = '', kind = c.fail ? 'fail' : coming ? 'coming' : kindOf(c);
          if (kind === 'fail') body = failHtml();
          else if (kind === 'coming') body = K.skeleton(4);
          else if (kind === 'gone') body = goneHtml();
          else if (kind === 'sending') body = K.hero({ label: W.t('pcStateSent'), tone: 'green' });
          else if (kind === 'told') body = toldBody(c);
          else if (kind === 'notclaimed') body = notClaimedBody(c);
          else { body = draftBody(c); foot = footHtml(c); }
          c.kind = kind;
          setSub(el, coming || (kind === 'fail' || kind === 'gone' ? ' ' : (offline() ? asOf() : titleSub(c))));
          if (body !== c.lastBody) { h.update(body); c.lastBody = body; }
          paintFoot(foot);
          var f = focusAfter[incId];
          if (f && kind === 'told') { delete focusAfter[incId]; focusSel(el, '[data-cl-step="' + f + '"]'); }
        }
        /* the read-only regions, each only when its markup changed; a region holding the focus, never (4.8). A sync never names
           `when` or `what`: their fields are his until he leaves the sheet. */
        function paint(names, fromSync) {
          if (c.closed) return;
          if (c.kind !== 'draft' || kindOf(c) !== 'draft' || c.fail) { drawAll(); return; }
          var act = root.document.activeElement, i;
          for (i = 0; i < names.length; i++) {
            var n = names[i];
            if (n === 'foot') { paintFoot(footHtml(c)); continue; }
            var box = el.querySelector('[data-cl-r="' + n + '"]');
            if (!box) continue;
            if ((n === 'to' || (fromSync && n === 'att')) && act && box.contains(act) && act.tagName !== 'BODY') continue;
            var html = REGIONS[n](c);
            if (html === c.last[n]) continue;
            var tick = n === 'att' && act && box.contains(act) ? act.getAttribute('data-cl-tick') : null;
            box.innerHTML = html; c.last[n] = html;
            if (tick) focusSel(box, '[data-cl-tick="' + tick + '"]');
          }
          setSub(el, offline() ? asOf() : titleSub(c));
        }
        function reloadAll() { return load().then(function (r) { if (r) { drawAll(); if (c.kind === 'draft' && !went(c)) { askPreview(); pollUploads(); } } }); }
        c.redraw = function (step) { if (step) focusAfter[incId] = step; c.lastBody = ''; return reloadAll(); };
        live[incId] = c.redraw;

        /* ----- the draft, kept as it is typed (4.8, 2.1) ----- */
        function edited() {
          var was = (c.pgen || 0) === (c.gen || 0);
          c.gen = (c.gen || 0) + 1;
          if (was) paint(['foot']);
        }
        function keepSoon() {
          clearTimeout(c.t.keep);
          edited();
          c.t.keep = setTimeout(function () { c.t.keep = null; keepNow(c); }, KEEP_MS);
        }
        c.afterKeep = function (rec) {
          if (c.closed) return;
          if (!rec) { reloadAll(); return; }
          paint(['state']);
          askSoon();
        };
        c.keepFailed = function () {
          if (c.closed) return;
          c.marking = true; markDirty(el); c.marking = false;       /* the sheet stays dirty until a keep succeeds */
        };
        function askSoon() { edited(); clearTimeout(c.t.ask); c.t.ask = setTimeout(askPreview, ASK_MS); }
        function askPreview() {
          var S = root.Sync;
          if (c.closed || kindOf(c) !== 'draft' || went(c)) return;
          if (offline() || !S || typeof S.claimPreview !== 'function') { c.pstate = 'offline'; paint(['mail', 'foot']); return; }
          var seq = ++c.askSeq, gen = c.gen || 0;
          if (c.pstate !== 'ok') c.pstate = 'asking';
          paint(['foot']);
          clearTimeout(c.t.check);
          c.t.check = setTimeout(function () { if (!c.closed && c.pstate === 'asking') { c.pstate = 'slow'; paint(['mail', 'foot']); } }, CHECK_MS);
          Promise.resolve(S.claimPreview(incId, C.draftOf({ draft: c.draft, claim: c.claim }))).then(function (res) {
            if (c.closed || seq !== c.askSeq) return;
            res = res || {};
            if (res.ok) {
              c.preview = res; c.pstate = 'ok'; c.pgen = gen;
              if (res.state && res.state !== 'draft') { reloadAll(); return; }
              if (res.wentNotRecorded) { results[incId] = { kind: 'went', address: text(res.wentNotRecorded.to), at: res.wentNotRecorded.at }; drawAll(); return; }
              if (C.serverBehind(rulesCtx(c), res) && (c.retries = (c.retries || 0) + 1) <= AGAIN_MAX) c.t.ask = setTimeout(askPreview, AGAIN_MS);
            } else if (res.code === 'incident_gone') { c.gone = true; drawAll(); return; }
            else c.pstate = res.code === 'no_answer' ? 'slow' : 'failed';
            paint(['stop', 'att', 'mail', 'foot']);
          }, function () { if (!c.closed && seq === c.askSeq) { c.pstate = 'failed'; paint(['mail', 'foot']); } });
        }
        function pollUploads() {
          clearTimeout(c.t.poll);
          if (c.closed || !(c.uploading > 0 || Object.keys(c.pendingKeys || {}).length)) return;
          c.t.poll = setTimeout(function () {
            if (c.closed) return;
            Promise.all([C.get('incidents', incId), C.get('claims', C.claimIdOf(incId))]).then(function (r) {
              if (c.closed) return;
              if (r[0] && !r[0]._deleted) c.inc = r[0];
              if (r[1] && !r[1]._deleted) c.claim = r[1];
              var was = c.uploading, up = C.uploadingOf({ incId: incId, inc: c.inc, claim: c.claim, draft: c.draft });
              c.uploading = up.n; c.pendingKeys = up.keys;
              if (was !== up.n) { paint(['stop', 'att', 'foot']); askSoon(); }
              pollUploads();
            });
          }, POLL_MS);
        }

        /* ----- what he types ----- */
        function boxes() {
          var d = el.querySelector('#cl-date'), t = el.querySelector('#cl-time');
          return { date: d ? String(d.value || '') : '', time: t ? String(t.value || '') : '' };
        }
        onceOn(el, 'input', 'c-input', function (ev) {
          var t = ev.target, id = t && t.id;
          if (c.marking || !t || kindOf(c) !== 'draft') return;
          if (inFlight[incId]) return;
          if (id === 'cl-place') c.draft.place = String(t.value || '').slice(0, C.MAX.place);
          else if (id === 'cl-note') c.draft.note = String(t.value || '').slice(0, C.MAX.note);
          else if (id === 'cl-date' || id === 'cl-time') {
            var b = boxes(), at = C.fromBoxes(b.date, b.time);
            c.date = b.date; c.time = b.time;
            if (at === null) { h.clean(); return; }                 /* an emptied box is put back when it is left */
            c.draft.accidentAt = at;
            var src = el.querySelector('[data-cl-src]');
            if (src && src.parentNode) src.parentNode.removeChild(src);
            paint(['state', 'stop', 'foot']);
          } else return;
          if (!c.keepBad) h.clean();
          keepSoon();
        });
        onceOn(el, 'focusout', 'c-blur', function (ev) {
          var t = ev.target;
          if (!t || (t.id !== 'cl-date' && t.id !== 'cl-time') || String(t.value || '') !== '') return;
          var at = num(c.inc && c.inc.at) ? c.inc.at : null;
          if (at === null) return;
          t.value = t.id === 'cl-date' ? C.ymd(at) : C.hhmm(at);
          var b = boxes(), v = C.fromBoxes(b.date, b.time);
          c.date = b.date; c.time = b.time;
          if (v !== null) { c.draft.accidentAt = v; paint(['state', 'stop', 'foot']); keepSoon(); }
        });
        onceOn(el, 'click', 'c-tickguard', function (ev) {
          var t = ev.target;
          if (t && t.getAttribute && t.getAttribute('data-cl-tick') && inFlight[incId]) ev.preventDefault();
        });
        onceOn(el, 'change', 'c-change', function (ev) {
          var t = ev.target, key = t && t.getAttribute && t.getAttribute('data-cl-tick');
          if (!t || kindOf(c) !== 'draft') return;
          if (key) {
            var ticks = copy(C.resolve(c.inc, c.claim, c.draft).attach);
            ticks[key] = !!t.checked;
            c.draft.attach = ticks;
            var up = C.uploadingOf({ incId: incId, inc: c.inc, claim: c.claim, draft: c.draft });
            c.uploading = up.n; c.pendingKeys = up.keys;
            paint(key === 'licFront' || key === 'licBack' ? ['att', 'stop', 'foot'] : ['stop', 'foot']);
            if (!c.keepBad) h.clean();
            keepSoon();
            return;
          }
          if (t.id === 'cl-ins') { linkInsurer(t.value); return; }
          if (t.id === 'cl-photo') { addPhoto(t); return; }
        });
        /* Enter in date, time or place does not send: a mail cannot be taken back. It only leaves the field (4.8). */
        onceOn(el, 'keydown', 'c-enter', function (ev) {
          var t = ev.target;
          if (ev.key !== 'Enter' || !t || t.tagName !== 'INPUT') return;
          ev.preventDefault();
          if (typeof t.blur === 'function') t.blur();
        });

        function linkInsurer(insurerId) {
          var policy = text((C.paperOf(rulesCtx(c)) || {}).number);
          if (!policy || !insurerId || offline()) return;
          if (!mayWrite('logIncident')) return;
          c.linkState = 'saving'; paint(['to']);
          C.linkPolicy(policy, insurerId).then(function (g) {
            if (c.closed) return;
            c.garage = g; c.linkState = 'kept'; c.retries = 0;
            C.kick();
            var a = root.document.activeElement; if (a && a.blur && el.contains(a)) a.blur();
            paint(['to', 'stop', 'state', 'foot']); askSoon();
          }, function () { if (c.closed) return; c.linkState = null; paint(['to']); K.toast(W.t('shNotSaved')); });
        }
        function addPhoto(input) {
          var file = input && input.files && input.files[0], J = root.NextJob;
          if (!file || !J || typeof J.shrink !== 'function') return;
          if (!mayWrite('logIncident')) return;
          Promise.resolve(J.shrink(file, 900)).then(function (data) {
            try { input.value = ''; } catch (e) { /* the next choice still fires */ }
            if (c.closed) return;
            if (!data || c.picBad) { c.picBad = !data; paint(['att']); }
            if (!data) return;
            var list = (C.resolve(c.inc, c.claim, c.draft).photos || []).slice();
            if (C.incidentPhotos(c.inc).length + list.length >= C.MAX.damage) return;
            list.push(data);
            c.draft.photos = list;
            clearTimeout(c.t.keep); c.t.keep = null;
            keepNow(c).then(function (rec) {
              if (!rec || c.closed) return;
              C.queuePhoto(rec, data);
              var up = C.uploadingOf({ incId: incId, inc: c.inc, claim: c.claim, draft: c.draft });
              c.uploading = up.n; c.pendingKeys = up.keys;
              paint(['stop', 'att', 'foot']);
              pollUploads();
            });
          });
        }

        /* ----- Send (4.8) ----- */
        function fieldsBusy(on) {
          Array.prototype.forEach.call(el.querySelectorAll('[data-cl-r] input, [data-cl-r] textarea, [data-cl-r] select'), function (f) {
            if (on) { f.setAttribute('aria-disabled', 'true'); if (f.type !== 'checkbox' && f.type !== 'file') f.readOnly = true; }
            else { f.removeAttribute('aria-disabled'); f.readOnly = false; }
          });
        }
        function send() {
          var S = root.Sync;
          if (inFlight[incId] || went(c)) return;
          if (!mayWrite('sendClaim')) return;
          var rc = rulesCtx(c);
          if (C.whyNot(rc) || !S || typeof S.claimSend !== 'function') return;
          var ins = C.insurerOf(rc), gen = c.gen || 0;
          delete results[incId];
          inFlight[incId] = true;
          fieldsBusy(true);
          paint(['suggest', 'att', 'other', 'foot']);
          var go = function () {
            return Promise.resolve(S.claimSend(incId, C.draftOf({ draft: c.draft, claim: c.claim }), c.preview && c.preview.digest))
              .then(function (res) { answered(res || {}, ins, gen); }, function () { answered({ ok: false, code: 'no_answer' }, ins, gen); });
          };
          if (c.t.keep) { clearTimeout(c.t.keep); c.t.keep = null; keepNow(c).then(go, go); } else go();
        }
        function answered(res, ins, gen) {
          delete inFlight[incId];
          var code = res.code;
          if (res.ok && res.sent) {
            results[incId] = { kind: 'sent', claim: res.claim || null, already: !!res.already };
            C.kick();      /* never DB.put: the server's record comes back with the pull (contract 2.2) */
            K.toast(res.already ? W.t('pcAlreadySent', { name: text(res.sentByName), time: IW().time(res.sentAt) }) : W.t('pcSentToast', { insurer: ins ? text(ins.name) : '' }));
            if (!c.closed) { c.lastBody = ''; drawAll(); load().then(function (r) { if (r) drawAll(); }); }
            return;
          }
          if (code === 'incident_gone') { delete results[incId]; c.gone = true; if (!c.closed) drawAll(); return; }
          if (code === 'told_other_way') { delete results[incId]; K.toast(W.t('pcFailTold')); if (!c.closed) reloadAll(); return; }
          if (code === 'sent_not_recorded') {
            results[incId] = { kind: 'went', address: text(res.address) || (ins ? text(ins.email) : ''), at: res.sentAt };
            K.toast(W.t('pcWent', { address: results[incId].address }));
            if (!c.closed) { c.lastBody = ''; drawAll(); }
            return;
          }
          if (code === 'no_answer') results[incId] = { kind: 'noanswer' };
          else if (code === 'preview_changed') {
            results[incId] = { kind: 'changed' };
            if (res.preview) { c.preview = res.preview; c.pstate = 'ok'; if (gen === (c.gen || 0)) c.pgen = gen; }
            c.mailOpen = true;
          } else {
            results[incId] = { kind: 'fail', code: code, words: failWords(res), tooBig: code === 'too_large' ? { limitMb: res.limitMb, items: res.items || [] } : null };
            K.toast(results[incId].words);
          }
          if (c.closed) return;
          fieldsBusy(false);
          c.last.mail = null;
          paint(['suggest', 'stop', 'att', 'mail', 'other', 'foot']);
          focusSel(el, '[data-cl-result]');
        }

        /* ----- the acts ----- */
        function swap(name, a, b) { App.swap(h, name, a, { el: b }); }
        K.on(el, 'clSend', send);
        K.on(el, 'clAskAgain', function () { c.retries = 0; askPreview(); });
        /* signed out: the claim closes (its draft is kept as it closes) and a sync turn meets the 401, which takes him to the PIN pad */
        K.on(el, 'clSignIn', function () { h.close(); C.kick(); });
        K.on(el, 'clRetry', function () { c.lastBody = ''; Promise.resolve(ctx.load(['claims', 'incidents', 'buses', 'meta'])).then(reloadAll, reloadAll); });
        K.on(el, 'clTold', function (b) { App.swap(h, 'claimTold', { incidentId: incId }, { el: b }); });
        K.on(el, 'clNot', function (b) { App.swap(h, 'claimNot', { incidentId: incId }, { el: b }); });
        K.on(el, 'clMarkNot', function (b) { var s = C.suggestOf(c.claim); App.swap(h, 'claimNot', { incidentId: incId, why: s ? text(s.why) : '' }, { el: b }); });
        K.on(el, 'clStep', function (b) { App.swap(h, 'claimStep', { incidentId: incId, step: String(b.args) }, { el: b }); });
        K.on(el, 'clFixPolicy', function (b) { if (c.bus) swap('insForm', { busId: String(c.bus.id), mode: String(b.args) === 'correct' ? 'correct' : 'add' }, b); });
        K.on(el, 'clAddInsurer', function (b) { App.swap(h, 'insurer', { id: null, linkNumber: text((C.paperOf(rulesCtx(c)) || {}).number) }, { el: b }); });
        K.on(el, 'clOpenInsurer', function (b) { App.swap(h, 'insurer', { id: String(b.args) }, { el: b }); });
        K.on(el, 'clFocus', function (b) { var n = focusSel(el, '#' + String(b.args)); if (n && n.scrollIntoView) { try { n.scrollIntoView({ block: 'center' }); } catch (e) { n.scrollIntoView(); } } });
        K.on(el, 'clFixBus', function () {
          var items = (c.buses || []).filter(function (b) { return b && !b._deleted; }).map(function (b) { return { id: String(b.id), title: regOf(b) }; });
          K.picker({ title: W.t('peIncFindBus'), items: items, search: true }).then(function (it) {
            if (!it || c.closed || !mayWrite('logIncident')) return;
            c.draft.busId = it.id;
            c.bus = C.busOf(c);
            clearTimeout(c.t.keep); c.t.keep = null;
            keepNow(c).then(function () { if (!c.closed) { c.lastBody = ''; drawAll(); askSoon(); } });
          });
        });
        function clear(cap, word) {
          if (!mayWrite(cap)) return;
          C.clearSuggest(incId).then(function (r) {
            if (r && r.wrote) { K.toast(W.t(word)); C.kick(); }
            if (!c.closed) { c.lastBody = ''; reloadAll(); }
          }, function () { K.toast(W.t('shNotSaved')); });
        }
        K.on(el, 'clClaimIt', function () { clear('notClaim', 'pcClaimingIt'); });
        K.on(el, 'clSuggestDrop', function () { clear('suggestNotClaim', 'pcSuggestDropped'); });
        K.on(el, 'clSettle', function () {
          if (c.busy || !mayWrite('logIncident')) return;
          c.busy = true;
          C.closeClaim(incId, 'settled', {}).then(function (r) {
            c.busy = false;
            if (r && r.wrote) { toastSaved(W.t('pcClosedToast')); C.kick(); }
            c.lastBody = ''; reloadAll();
          }, function () { c.busy = false; K.toast(W.t('shNotSaved')); });
        });
        K.on(el, 'clReopen', function () {
          if (c.busy || !mayWrite('logIncident')) return;
          c.busy = true;
          C.reopenClaim(incId).then(function (r) {
            c.busy = false;
            if (r && r.wrote) { toastSaved(W.t('pcReopened')); C.kick(); }
            c.lastBody = ''; reloadAll();
          }, function () { c.busy = false; K.toast(W.t('shNotSaved')); });
        });
        K.on(el, 'clMoreNotes', function () { c.notesAll = true; c.lastBody = ''; drawAll(); });

        /* ----- a sync landed: the read-only regions only (2.3) ----- */
        if (c.off) c.off();
        c.off = App.onData(function () {
          if (c.closed) return;
          load().then(function (r) {
            if (!r) return;
            paint(['state', 'suggest', 'stop', 'to', 'att', 'facts', 'mail', 'other', 'foot'], true);
          });
        });

        sk = setTimeout(function () { if (!shownAny) h.update(K.skeleton(4)); }, 150);
        reloadAll();
      }
    };
  }

  /* The draft written: ClaimRules.keepDraft, then a sync asked for. A keep that fails says so and leaves the sheet dirty (2.1). */
  function keepNow(c) {
    var C = CR();
    if (!Object.keys(c.draft).length) return Promise.resolve(null);
    if (!mayWrite('logIncident')) return Promise.resolve(null);
    return C.keepDraft({ incId: c.incId, inc: c.inc, draft: copy(c.draft) }).then(function (rec) {
      c.keepBad = false;
      if (rec) { c.claim = rec; c.keptAt = rec.updatedAt; C.kick(); }
      if (c.afterKeep) c.afterKeep(rec);
      return rec;
    }, function () {
      c.keepBad = true;
      Kt().toast(W.t('shNotSaved'));
      if (c.keepFailed) c.keepFailed();
      return null;
    });
  }

  /* ===================================================================================================== */
  /* the three small forms: claimStep (4.9), claimTold (4.10), claimNot (4.11)                               */
  /* ===================================================================================================== */

  /* Each reads the claim when it opens (a device read that fails is the retry row, 2.7), draws its fields once, and after a save
     closes, kicks a sync and has the claim drawn again. */
  function smallSheet(o) {
    var K = Kt(), C = CR();
    return {
      name: o.name, modal: true, detent: 'medium', title: o.title, sub: ' ', body: '',
      actions: [primaryHtml(o.label, o.act, o.control, '', true)],
      onClose: function () { o.v.closed = true; },
      onOpen: function (h) {
        var el = h.el, v = o.v, timer = null, drawn = false;
        v.closed = false; v.h = h;
        function read() {
          drawn = false;
          clearTimeout(timer);
          timer = setTimeout(function () { if (!drawn) h.update(K.skeleton(4)); }, 150);
          probe(o.incId).then(function () {
            if (unread(['claims', 'incidents'])) throw new Error('unread');
            return C.load(o.incId);
          }).then(function (d) {
            drawn = true; clearTimeout(timer);
            if (v.closed) return;
            var r = results[o.incId];
            v.claim = r && r.kind === 'sent' && r.claim && !(d.claim && d.claim.sentAt) ? r.claim : d.claim;
            v.inc = d.inc; v.bus = C.busOf({ inc: d.inc, claim: d.claim, buses: d.buses });
            if (!d.inc && !d.claim) { h.update(goneHtml()); setFoot(el, ''); return; }
            setSub(el, [regOf(v.bus), text((v.claim || {}).claimNo)].filter(function (x) { return !!x; }).join(' \u00b7 ') || ' ');
            v.vals = o.start(v);
            h.update(o.body(v));
            setFoot(el, primaryHtml(o.label, o.act, o.control, '', true));
            o.refresh(el, v);
            if (!coarse()) focusSel(el, 'input:not([type="hidden"]), textarea');
          }, function () {
            drawn = true; clearTimeout(timer);
            if (!v.closed) { h.update(failHtml()); setFoot(el, ''); }
          });
        }
        K.on(el, 'clRetry', function () { Promise.resolve(o.ctx.load(['claims', 'incidents'])).then(read, read); });
        K.on(el, o.act, function () {
          if (v.saving || !v.vals) return;
          if (!mayWrite(o.cap())) return;
          var why = o.problem(el, v);
          if (why !== null) { K.shake(primaryBtn(el)); return; }
          v.saving = true;
          setPrimary(el, true, W.t('shSaving'), W.t('shSaving'));
          o.save(el, v).then(function (word) {
            v.saving = false;
            if (word) toastSaved(W.t(word));
            C.kick();
            h.close();
            var re = live[o.incId];
            if (re) re(o.focus || null); else if (o.focus) focusAfter[o.incId] = o.focus;
          }, function () {
            v.saving = false;
            setPrimary(el, false, '', o.label);
            K.toast(W.t('shNotSaved'));
            o.refresh(el, v);
          });
        });
        onceOn(el, 'input', 's-input', function () { if (v.vals && !v.saving) o.refresh(el, v); });
        onceOn(el, 'change', 's-change', function () { if (v.vals && !v.saving) o.refresh(el, v); });
        if (o.wire) o.wire(el, v);
        enterSaves(el);
        read();
      }
    };
  }
  function val(el, id) { var n = el.querySelector('#' + id); return n ? String(n.value == null ? '' : n.value) : ''; }
  function area(id, word, max, ph, value) {
    return '<label class="k-field" for="' + id + '"><span class="k-vh">' + esc(W.t(word)) + '</span><textarea class="me-text" id="' + id + '" rows="4" maxlength="' + max + '"' +
      (ph ? ' placeholder="' + esc(W.t(ph)) + '"' : '') + '>' + esc(value || '') + '</textarea></label>';
  }
  function two(a, b) { return '<div class="in-two">' + Kt().field(a) + Kt().field(b) + '</div>'; }
  function moneyField(id, word, value) { return { id: id, label: W.t(word), inputmode: 'numeric', value: value }; }
  function dateF(id, word, value) { return { id: id, type: 'date', label: W.t(word), value: value }; }

  function stepSpec(args, ctx) {
    var C = CR(), incId = String(args && args.incidentId || ''), step = String(args && args.step || '');
    if (!ctx.can('logIncident')) return lockedSpec('claimStep', W.t('clTitle'));
    if (!has(STEP_WORD, step)) step = 'note';
    var max = C.MAX, label = W.t(step === 'note' ? 'pcFollowAdd' : step === 'reject' ? 'pcRejectSave' : step === 'withdraw' ? 'pcWithdrawSave' : 'pcStepSave');
    var v = {};
    function vals(el) {
      if (step === 'claimNo') return { claimNo: val(el, 'cs-no') };
      if (step === 'note') return { text: val(el, 'cs-text'), look: val(el, 'cs-look') };
      if (step === 'survey') return { name: val(el, 'cs-name'), phone: val(el, 'cs-phone'), date: val(el, 'cs-date') };
      if (step === 'estimate') return { amount: val(el, 'cs-amt'), date: val(el, 'cs-date') };
      if (step === 'approved') return { amount: val(el, 'cs-amt'), date: val(el, 'cs-date'), note: val(el, 'cs-note') };
      if (step === 'reject') return { date: val(el, 'cs-date'), why: val(el, 'cs-why') };
      if (step === 'withdraw') return { why: val(el, 'cs-why') };
      var o = copy(v.vals);
      if (o.how === 'cashless') { o.garage = val(el, 'cs-garage'); o.cashAmount = val(el, 'cs-amt'); o.cashDate = val(el, 'cs-date'); }
      else { o.amount = val(el, 'cs-amt'); o.date = val(el, 'cs-date'); o.ref = val(el, 'cs-ref'); }
      return o;
    }
    function paidFields(o) {
      return o.how === 'cashless'
        ? Kt().field({ id: 'cs-garage', label: W.t('pcPaidGarage'), stack: true, maxlength: max.garage, value: o.garage }) +
          two(moneyField('cs-amt', 'pcPaidCashAmt', o.cashAmount), dateF('cs-date', 'pcStepDate', o.cashDate))
        : two(moneyField('cs-amt', 'pcPaidAmount', o.amount), dateF('cs-date', 'pcStepDate', o.date)) +
          Kt().field({ id: 'cs-ref', label: W.t('pcPaidRef'), stack: true, maxlength: max.payRef, value: o.ref });
    }
    function body(vv) {
      var K = Kt(), o = vv.vals, f;
      if (step === 'claimNo') f = K.field({ id: 'cs-no', label: W.t('pcClaimNo'), stack: true, maxlength: max.claimNo, placeholder: W.t('pcClaimNoPh'), value: o.claimNo });
      else if (step === 'survey') f = K.field({ id: 'cs-name', label: W.t('pcSurveyName'), stack: true, maxlength: max.surveyor, value: o.name }) +
        K.field({ id: 'cs-phone', type: 'tel', label: W.t('pcSurveyPhone'), stack: true, maxlength: max.phone, value: o.phone }) + K.field(dateF('cs-date', 'pcSurveyDate', o.date));
      else if (step === 'estimate') f = two(moneyField('cs-amt', 'pcEstAmount', o.amount), dateF('cs-date', 'pcStepDate', o.date));
      else if (step === 'approved') f = two(moneyField('cs-amt', 'pcApprAmount', o.amount), dateF('cs-date', 'pcStepDate', o.date)) +
        K.field({ id: 'cs-note', label: W.t('pcApprNote'), stack: true, maxlength: max.deduct, placeholder: W.t('pcApprNotePh'), value: o.note });
      else if (step === 'paid') f = '<div class="in-chips">' + K.segmented({ id: 'clPaidHow', on: o.how === 'cashless' ? 'cashless' : 'us', items: [{ id: 'us', label: W.t('pcPaidUs') }, { id: 'cashless', label: W.t('clCash') }] }) +
        '</div><div data-cs-paid>' + paidFields(o) + '</div>';
      else if (step === 'note') f = area('cs-text', 'pcFollowWhat', max.follow, 'pcFollowPh', o.text) +
        '<label class="k-field sh-stack" for="cs-look"><span class="k-field-l">' + esc(W.t('pcLookAgain')) + '</span><input class="k-field-in" id="cs-look" type="date" min="' + esc(C.today(now())) + '" value="' + esc(o.look || '') + '"></label>';
      else if (step === 'reject') f = K.field(dateF('cs-date', 'pcStepDate', o.date)) + area('cs-why', 'pcRejectWhy', max.why, '', o.why);
      else f = area('cs-why', 'pcWithdrawWhy', max.why, 'pcWithdrawPh', o.why);
      return '<div class="in-form">' + K.group({ rows: [f] }) + '</div>';
    }
    function problem(el, vv) {
      var o = vals(el);
      if (step === 'claimNo') return text(o.claimNo) && text(o.claimNo) !== text((vv.claim || {}).claimNo) ? null : '';
      if (step === 'note') return text(o.text) ? null : '';
      return C.stepProblem(step, o, now());
    }
    return smallSheet({
      name: 'claimStep', incId: incId, ctx: ctx, v: v, title: W.t(STEP_WORD[step]), label: label, act: 'clStepSave', control: 'cl-step-save',
      focus: step === 'note' || step === 'reject' || step === 'withdraw' ? null : step,
      cap: function () { return 'logIncident'; },
      start: function (vv) {
        if (step === 'claimNo') return { claimNo: text((vv.claim || {}).claimNo) };
        if (step === 'note') return { text: '', look: '' };
        return C.formStart(step, vv.claim, now());
      },
      body: body, problem: problem,
      refresh: function (el, vv) { if (vv.saving) return; var p = problem(el, vv); setPrimary(el, p !== null, p ? IW().stepWhy(p) : ''); },
      wire: function (el, vv) {
        Kt().on(el, 'clPaidHow', function (b) {
          var o = vals(el);
          o.how = String(b.args) === 'cashless' ? 'cashless' : 'us';
          vv.vals = o;
          var host = el.querySelector('[data-cs-paid]');
          if (host) host.innerHTML = paidFields(o);
          markDirty(el);
          setPrimary(el, problem(el, vv) !== null, problem(el, vv) ? IW().stepWhy(problem(el, vv)) : '');
        });
        onceOn(el, 'input', 's-note', function (ev) { if (step === 'note' && ev.target && ev.target.id === 'cs-text' && text(ev.target.value)) C.noteIdFor(incId); });
      },
      save: function (el, vv) {
        var o = vals(el);
        if (step === 'claimNo') return C.saveClaimNo(incId, o.claimNo, vv.claim).then(function () { return 'pcClaimNoSaved'; });
        if (step === 'note') return C.addNote(incId, o.text, o.look).then(function () { return 'pcFollowAdded'; });
        if (step === 'reject' || step === 'withdraw') return C.closeClaim(incId, step === 'reject' ? 'rejected' : 'withdrawn', o).then(function (r) { return r && r.wrote ? 'pcClosedToast' : null; });
        return C.saveStep(incId, step, o).then(function (r) { return r && r.wrote ? 'pcStepSaved' : null; });
      }
    });
  }

  function toldSpec(args, ctx) {
    var C = CR(), incId = String(args && args.incidentId || ''), v = { how: '' };
    if (!ctx.can('logIncident')) return lockedSpec('claimTold', W.t('pcToldBtn'));
    function vals(el) { return { how: v.how, ref: val(el, 'ct-ref'), at: C.fromBoxes(val(el, 'ct-date'), val(el, 'ct-time')) }; }
    function problem(el) { return C.toldProblem(vals(el)); }
    return smallSheet({
      name: 'claimTold', incId: incId, ctx: ctx, v: v, title: W.t('pcToldBtn'), label: W.t('pcToldSave'), act: 'clToldSave', control: 'cl-told-save',
      cap: function () { return 'logIncident'; },
      start: function () { var t = now(); return { date: C.ymd(t), time: C.hhmm(t) }; },
      body: function (vv) {
        var K = Kt();
        return '<div class="k-section"><h2 class="k-section-t">' + esc(W.t('pcToldHow')) + '</h2></div><div class="in-chips">' +
          K.chips({ id: 'clHow', on: v.how, items: C.TOLD_HOW.map(function (x) { return { id: x, label: W.t(HOW_WORD[x]) }; }) }) + '</div>' +
          '<div class="in-form">' + K.group({ rows: [K.field({ id: 'ct-ref', label: W.t('pcToldRef'), stack: true, maxlength: C.MAX.ref, placeholder: W.t('pcToldRefPh') })] }) +
          K.group({ head: W.t('pcToldWhen'), rows: [two(dateF('ct-date', 'pcDate', vv.vals.date), { id: 'ct-time', type: 'time', label: W.t('pcTime'), value: vv.vals.time })] }) + '</div>';
      },
      problem: function (el) { return problem(el); },
      refresh: function (el, vv) {
        if (vv.saving) return;
        var p = problem(el);
        setPrimary(el, !!p, p === 'needHow' ? W.t('pcToldNeedHow') : (p ? W.t('pcToldFuture') : ''));
      },
      wire: function (el, vv) {
        Kt().on(el, 'clHow', function (b) {
          v.how = String(b.args);
          Array.prototype.forEach.call(el.querySelectorAll('[data-act="clHow"]'), function (c) { var on = c === b; c.classList.toggle('on', on); c.setAttribute('aria-selected', String(on)); });
          markDirty(el);
          if (!vv.saving) { var p = C.toldProblem({ how: v.how, at: C.fromBoxes(val(el, 'ct-date'), val(el, 'ct-time')) }); setPrimary(el, !!p, p === 'needHow' ? W.t('pcToldNeedHow') : (p ? W.t('pcToldFuture') : '')); }
        });
      },
      save: function (el) {
        return C.saveTold(incId, vals(el)).then(function (rec) {
          /* sent meanwhile: nothing was written, and the claim is drawn as sent, with no toast (4.10) */
          return rec && C.stateOf(rec) === 'sent' ? null : 'pcToldSaved';
        });
      }
    });
  }

  function notSpec(args, ctx) {
    var C = CR(), incId = String(args && args.incidentId || ''), why0 = text(args && args.why), v = {};
    var mode = ctx.can('notClaim') ? 'mark' : (ctx.can('suggestNotClaim') ? 'suggest' : null);
    if (!mode) return lockedSpec('claimNot', W.t('pcNotClaim'));
    var mark = mode === 'mark';
    return smallSheet({
      name: 'claimNot', incId: incId, ctx: ctx, v: v, title: W.t(mark ? 'pcNotClaim' : 'pcSuggest'), label: W.t(mark ? 'pcNotClaimSave' : 'pcSuggestSave'),
      act: 'clNotSave', control: mark ? 'cl-not-mark' : 'cl-not-suggest',
      cap: function () { return mark ? 'notClaim' : 'suggestNotClaim'; },
      start: function (vv) { var s = C.suggestOf(vv.claim); return { why: why0 || (mark && s ? text(s.why) : '') }; },
      body: function (vv) { return '<div class="in-form">' + Kt().group({ rows: [area('cn-why', mark ? 'pcNotClaim' : 'pcSuggest', C.MAX.why, 'pcNotClaimPh', vv.vals.why)] }) + '</div>'; },
      problem: function (el) { return text(val(el, 'cn-why')) ? null : 'needWhy'; },
      refresh: function (el, vv) { if (vv.saving) return; var ok = !!text(val(el, 'cn-why')); setPrimary(el, !ok, ok ? '' : IW().stepWhy('needWhy')); },
      save: function (el) {
        return C.saveNotClaim(incId, mode, val(el, 'cn-why')).then(function (r) { return r && r.wrote ? (mark ? 'pcNotClaimed' : 'pcSuggested') : null; });
      }
    });
  }

  /* ===================================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('claims', claimsSpec, { logIncident: { id: 'cl-row', where: 'sheet:claims' } });
    App.defineSheet('claim', claimSpec, { sendClaim: { id: 'cl-send', where: 'sheet:claim' }, logIncident: { id: 'cl-told', where: 'sheet:claim' } });
    App.defineSheet('claimStep', stepSpec, { logIncident: { id: 'cl-step-save', where: 'sheet:claimStep' } });
    App.defineSheet('claimTold', toldSpec, { logIncident: { id: 'cl-told-save', where: 'sheet:claimTold' } });
    App.defineSheet('claimNot', notSpec, { notClaim: { id: 'cl-not-mark', where: 'sheet:claimNot' }, suggestNotClaim: { id: 'cl-not-suggest', where: 'sheet:claimNot' } });
    App.slot('moneyMore', { cap: 'logIncident', title: slotTitle, sub: slotSub, icon: 'doc', sheet: 'claims', order: 30, args: function () { return {}; } });
  }

  var api = {
    listModel: listModel, failWords: failWords, stopWords: stopWords, whyWords: whyWords, amountsLine: amountsLine,
    _results: results, _reset: function () { var k; for (k in results) delete results[k]; for (k in inFlight) delete inFlight[k]; for (k in focusAfter) delete focusAfter[k]; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
