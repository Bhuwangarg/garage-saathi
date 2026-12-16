/* Saathi Next -- the insurance claim. Plain script, ES5; global NextClaim. Styles: next/sheets/claim.css (cl-).
 * Words: prefix cl. Test: test_next_claim.js (node, no browser). Spec: docs/v2/plan/saathi-next-claims-ui.md (sections 1,
 * 2, 3, 5, 7), saathi-next-claims-ux.md; the exports below are the contract C2-C5 are written against
 * (saathi-next-claims-frontend-slices.md, "C1's exports").
 *
 *   NextClaim.WORDS                          { clX: { en, hi } }, registered into W at load
 *   NextClaim.hoursWords(h)                  Claim.hoursWords, in this file's words
 *   NextClaim.inboxItems(read, now)          the Inbox's `claim` rows, from Claim.attentionItems ([] without root.Claim)
 *   NextClaim.untoldFor(read, driverId, now) a person's newest untold accident, or null
 *   sheets: 'claim' { incidentId }   'claimTold' { incidentId }   'insurer' { id?, forPolicy?, back? }
 *
 * ONE RULE, TWO DRAWINGS. Whether a claim may go is decided by v2/ui/claims.js's exported rules (root.Claim:
 * resolve, stoppersFor, attachmentsFor, insurerFor, hours, insurerProblem, ...), the same functions v2 draws its claim
 * with, so a claim cannot be sendable in one app and stopped in the other. Nothing here re-decides one of them. What is
 * here is the drawing, with the kit, and the words.
 *
 * THE WORDS ARE THIS FILE'S OWN. v2/ui/claims.js registers its words only where v2's own w() is on the page, so in
 * Saathi Next Claim.say falls back to English. Nothing a Claim function words (stopWords, hoursWords, failWords) is
 * drawn: each code is mapped to a cl word here. Every cl word below is v2's pc / meIns word under the cl prefix, English
 * and Hindi as v2 has them; a v2 plural is two words, ...1 and ...N, because W.register takes strings. pcTitle is
 * clClaimTitle, not clTitle: next/sheets/changelog.js already holds clTitle, and W.register throws on a second value.
 *
 * THE DRAFT IS v2's DRAFT. It is kept as v2 keeps it, in the `claims` store under Claim.claimIdOf(incidentId), through
 * DB.put and not ctx.write: ctx.write redraws the screen under the sheet, and a draft is kept every half second while
 * someone types. A draft started in v2 opens here, and the other way round.
 *
 * "SENT" IS THE SERVER'S WORD (v2 UI 10). Nothing here writes a sent field: the sent state is drawn from claimSend's
 * answer, held in memory until the pull brings the record. One press, no queue, no retry: offline, Send is off.
 *
 * A SHEET OPENED FROM THE CLAIM (the bus papers, an insurer, the bus picker, "told") lies over it, and the kit keeps at
 * most two sheets: when the claim is already the second (opened from an Inbox item) the third takes its place. Either
 * way the claim comes back with what was fixed: drawn again when the sheet over it closes, or opened again when the
 * sheet that took its place closes. */
var NextClaim = (function (root) {
  'use strict';

  var WORDS = {
    /* v2/ui/claims.js WORDS, pc and meIns ids under cl (see the header) */
    clClaimTitle: { en: 'Insurance claim: {name}', hi: 'बीमा क्लेम: {name}' },  // v2 pcTitle
    clNoDriverRec: { en: 'His record is not on this device.', hi: 'उसका रिकॉर्ड इस डिवाइस पर नहीं है।' },  // v2 pcNoDriverRec
    clDraftKept: { en: 'Draft kept on this phone {time}', hi: 'ड्राफ़्ट इस फ़ोन पर रखा है {time}' },  // v2 pcDraftKept
    clStateDraft: { en: 'Not sent', hi: 'नहीं भेजा' },  // v2 pcStateDraft
    clHoursLeft1: { en: '1 hour left', hi: '1 घंटे बाकी' },  // v2 pcHoursLeft
    clHoursLeftN: { en: '{n} hours left', hi: '{n} घंटे बाकी' },  // v2 pcHoursLeft
    clUnderHour: { en: 'Less than an hour left', hi: 'एक घंटे से कम बाकी' },  // v2 pcUnderHour
    clHoursLate1: { en: '1 hour late', hi: '1 घंटे देर' },  // v2 pcHoursLate
    clHoursLateN: { en: '{n} hours late', hi: '{n} घंटे देर' },  // v2 pcHoursLate
    clStopTitle: { en: 'Before it can go', hi: 'भेजने से पहले' },  // v2 pcStopTitle
    clBackToClaim: { en: 'Back to the claim', hi: 'क्लेम पर वापस' },  // v2 pcBackToClaim
    clStopNoBus: { en: 'No bus on this accident.', hi: 'इस दुर्घटना पर कोई बस नहीं है।' },  // v2 pcStopNoBus
    clFixBus: { en: 'Choose the bus', hi: 'बस चुनें' },  // v2 pcFixBus
    clStopNoPaper: { en: '{reg} has no Insurance paper.', hi: '{reg} का बीमा कागज़ नहीं है।' },  // v2 pcStopNoPaper
    clFixPaper: { en: 'Open the bus\'s papers', hi: 'बस के कागज़ खोलें' },  // v2 pcFixPaper
    clStopNoNumber: { en: 'The Insurance paper has no policy number.', hi: 'बीमा कागज़ पर पॉलिसी नंबर नहीं है।' },  // v2 pcStopNoNumber
    clStopNoInsurers: { en: 'No insurers are set up yet.', hi: 'अभी कोई बीमा कंपनी जोड़ी नहीं गई है।' },  // v2 pcStopNoInsurers
    clStopNoInsurer: { en: 'Policy {policy} is not linked to an insurer yet.', hi: 'पॉलिसी {policy} अभी किसी बीमा कंपनी से जुड़ी नहीं है।' },  // v2 pcStopNoInsurer
    clChooseBelow: { en: 'Choose it below.', hi: 'नीचे चुनें।' },  // v2 pcChooseBelow
    clStopNoAddress: { en: '{insurer} has no claim email address.', hi: '{insurer} का क्लेम ईमेल पता नहीं है।' },  // v2 pcStopNoAddress
    clFixInsurer: { en: 'Open {insurer}', hi: '{insurer} खोलें' },  // v2 pcFixInsurer
    clStopUploading1: { en: '1 photo is still uploading from this phone.', hi: '1 फोटो अभी इस फ़ोन से अपलोड हो रही है।' },  // v2 pcStopUploading
    clStopUploadingN: { en: '{n} photos are still uploading from this phone.', hi: '{n} फोटो अभी इस फ़ोन से अपलोड हो रही है।' },  // v2 pcStopUploading
    clStopFuture: { en: 'The accident time is later than now.', hi: 'दुर्घटना का समय अभी से बाद का है।' },  // v2 pcStopFuture
    clStopTooMany: { en: 'More than 12 damage photos. Untick or remove some.', hi: 'नुकसान की 12 से ज़्यादा फोटो हैं। कुछ हटाइए।' },  // v2 pcStopTooMany
    clTo: { en: 'To', hi: 'किसको' },  // v2 pcTo
    clInsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },  // v2 pcInsurer
    clChange: { en: 'Change', hi: 'बदलें' },  // v2 pcChange
    clInsurerPick: { en: 'Which insurer is policy {policy} with?', hi: 'पॉलिसी {policy} किस बीमा कंपनी की है?' },  // v2 pcInsurerPick
    clInsurerPickPh: { en: 'Choose an insurer', hi: 'बीमा कंपनी चुनें' },  // v2 pcInsurerPickPh
    clInsurerKept: { en: 'Kept for policy {policy} from now on.', hi: 'अब से पॉलिसी {policy} के लिए यही रहेगी।' },  // v2 pcInsurerKept
    clInsurerOffline: { en: 'Choosing needs a connection.', hi: 'चुनने के लिए इंटरनेट चाहिए।' },  // v2 pcInsurerOffline
    clClaimAddress: { en: 'Claim address', hi: 'क्लेम का पता' },  // v2 pcClaimAddress
    clNotSet: { en: 'Not set', hi: 'तय नहीं' },  // v2 pcNotSet
    clCopyTo: { en: 'Copy to', hi: 'कॉपी' },  // v2 pcCopyTo
    clCopyCompany: { en: 'and a copy to the company\'s mailbox', hi: 'और कंपनी के मेलबॉक्स को एक कॉपी' },  // v2 pcCopyCompany
    clSrcIns: { en: 'From Garage setup -> Insurers.', hi: 'गैराज सेटिंग -> बीमा कंपनियाँ से।' },  // v2 pcSrcIns
    clBus: { en: 'The bus', hi: 'बस' },  // v2 pcBus
    clReg: { en: 'Registration', hi: 'रजिस्ट्रेशन' },  // v2 pcReg
    clMake: { en: 'Make and model', hi: 'मेक और मॉडल' },  // v2 pcMake
    clChassis: { en: 'Chassis number', hi: 'चेसिस नंबर' },  // v2 pcChassis
    clEngine: { en: 'Engine number', hi: 'इंजन नंबर' },  // v2 pcEngine
    clPolicy: { en: 'Policy number', hi: 'पॉलिसी नंबर' },  // v2 pcPolicy
    clPolicyRuns: { en: 'Insurance paper runs to {date}', hi: 'बीमा कागज़ {date} तक है' },  // v2 pcPolicyRuns
    clNotRecorded: { en: 'Not recorded', hi: 'दर्ज नहीं' },  // v2 pcNotRecorded
    clSrcBus: { en: 'From Buses -> {reg}: the bus and its Insurance paper.', hi: 'बसें -> {reg} से: बस और उसका बीमा कागज़।' },  // v2 pcSrcBus
    clWhen: { en: 'When and where', hi: 'कब और कहाँ' },  // v2 pcWhen
    clDate: { en: 'Date of the accident', hi: 'दुर्घटना की तारीख़' },  // v2 pcDate
    clTime: { en: 'Time', hi: 'समय' },  // v2 pcTime
    clSrcWhen: { en: 'Set to when the incident was logged. Change it if the accident was earlier.', hi: 'जब घटना दर्ज हुई तब का समय है। अगर दुर्घटना पहले हुई तो बदलिए।' },  // v2 pcSrcWhen
    clPlace: { en: 'Where it happened', hi: 'कहाँ हुई' },  // v2 pcPlace
    clPlacePh: { en: 'e.g. NH 48 near Shahpura, towards Jaipur', hi: 'जैसे NH 48, शाहपुरा के पास, जयपुर की तरफ़' },  // v2 pcPlacePh
    clDriver: { en: 'The driver', hi: 'ड्राइवर' },  // v2 pcDriver
    clDriverName: { en: 'Name', hi: 'नाम' },  // v2 pcDriverName
    clLicNo: { en: 'Licence number', hi: 'लाइसेंस नंबर' },  // v2 pcLicNo
    clLicExp: { en: 'Licence valid to', hi: 'लाइसेंस वैधता' },  // v2 pcLicExp
    clNoLicence: { en: 'No licence on file. The mail will say so.', hi: 'फ़ाइल में लाइसेंस नहीं है। मेल में यही लिखा जाएगा।' },  // v2 pcNoLicence
    clSrcDriver: { en: 'From People -> {name}.', hi: 'लोग -> {name} से।' },  // v2 pcSrcDriver
    clWhat: { en: 'What happened', hi: 'क्या हुआ' },  // v2 pcWhat
    clSrcWhat: { en: 'This goes to the insurer as you see it. A change here stays on the claim; the incident keeps its own note.', hi: 'यह बीमा कंपनी को वैसा ही जाएगा जैसा आप देख रहे हैं। यहाँ का बदलाव क्लेम पर रहेगा; घटना का अपना नोट वैसा ही रहेगा।' },  // v2 pcSrcWhat
    clAttach: { en: 'Attachments', hi: 'साथ में भेजी जाने वाली चीज़ें' },  // v2 pcAttach
    clAttDamage: { en: 'Damage photo {n}', hi: 'नुकसान की फोटो {n}' },  // v2 pcAttDamage
    clAttPaper: { en: 'Insurance paper', hi: 'बीमा कागज़' },  // v2 pcAttPaper
    clAttLicFront: { en: 'Driving licence, front', hi: 'ड्राइविंग लाइसेंस, आगे' },  // v2 pcAttLicFront
    clAttLicBack: { en: 'Driving licence, back', hi: 'ड्राइविंग लाइसेंस, पीछे' },  // v2 pcAttLicBack
    clAttLicWhy: { en: 'Goes only if you tick it.', hi: 'टिक करेंगे तभी जाएगा।' },  // v2 pcAttLicWhy
    clAttNotHeld: { en: 'Not kept in the app', hi: 'ऐप में नहीं रखा' },  // v2 pcAttNotHeld
    clAttAdd: { en: 'Add a photo', hi: 'फोटो जोड़ें' },  // v2 pcAttAdd
    clAttSending: { en: 'Sending', hi: 'भेज रहे हैं' },  // v2 pcAttSending
    clNoRc: { en: 'No RC is kept in the app. The mail asks the insurer to say if they need it, or anything else.', hi: 'ऐप में RC नहीं रखी जाती। मेल में बीमा कंपनी से पूछा गया है कि उन्हें यह या कुछ और चाहिए तो बताएं।' },  // v2 pcNoRc
    clAttTooBig: { en: 'Will not go: too large', hi: 'नहीं जाएगी: बहुत बड़ी' },  // v2 pcAttTooBig
    clTooBig: { en: 'Too large for one mail ({mb} MB is the limit). Untick some, or these will not go: {names}.', hi: 'एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाइए, नहीं तो ये नहीं जाएँगी: {names}।' },  // v2 pcTooBig
    clMail: { en: 'The mail', hi: 'मेल' },  // v2 pcMail
    clSubject: { en: 'Subject', hi: 'विषय' },  // v2 pcSubject
    clSeeMail: { en: 'See the mail as the insurer gets it', hi: 'मेल वैसा देखिए जैसा बीमा कंपनी को मिलेगा' },  // v2 pcSeeMail
    clMailWait: { en: 'The mail is shown here once the server answers.', hi: 'सर्वर का जवाब आते ही मेल यहाँ दिखेगा।' },  // v2 pcMailWait
    clMailOffline: { en: 'The mail is shown here when there is a connection.', hi: 'इंटरनेट होने पर मेल यहाँ दिखेगा।' },  // v2 pcMailOffline
    clSend: { en: 'Send to {insurer} ({address})', hi: '{insurer} ({address}) को भेजें' },  // v2 pcSend
    clSendNoInsurer: { en: 'Send to the insurer', hi: 'बीमा कंपनी को भेजें' },  // v2 pcSendNoInsurer
    clSendNoAddress: { en: 'Send to {insurer}', hi: '{insurer} को भेजें' },  // v2 pcSendNoAddress
    clToldBtn: { en: 'Told the insurer another way', hi: 'बीमा कंपनी को दूसरे तरीके से बताया' },  // v2 pcToldBtn
    clExpiredWhy: { en: 'The Insurance paper ran out on {expiry}, before the accident on {date}.', hi: 'बीमा कागज़ {expiry} को खत्म हो गया था, दुर्घटना ({date}) से पहले।' },  // v2 pcExpiredWhy
    clSendExpired: { en: 'Policy ran out {expiry}. Send anyway to {insurer} ({address})', hi: 'पॉलिसी {expiry} को खत्म हो गई थी। फिर भी {insurer} ({address}) को भेजें' },  // v2 pcSendExpired
    clSending: { en: 'Sending to {insurer}...', hi: '{insurer} को भेज रहे हैं...' },  // v2 pcSending
    clSentToast: { en: 'Sent to {insurer}', hi: '{insurer} को भेजा गया' },  // v2 pcSentToast
    clAlreadySent: { en: 'Sent by {name} at {time}.', hi: '{name} ने {time} बजे भेजा।' },  // v2 pcAlreadySent
    clFailAuth: { en: 'Not sent. The mail server refused the password.', hi: 'नहीं भेजा। मेल सर्वर ने पासवर्ड नहीं माना।' },  // v2 pcFailAuth
    clFailNoTls: { en: 'Not sent. The connection to the mail server was not safe, so the password and the claim were not sent to it. Ask whoever runs the server.', hi: 'नहीं भेजा। मेल सर्वर से कनेक्शन सुरक्षित नहीं था, इसलिए पासवर्ड और क्लेम उसे नहीं भेजे गए। सर्वर चलाने वाले से कहिए।' },  // v2 pcFailNoTls
    clFailReach: { en: 'Not sent. The mail server could not be reached.', hi: 'नहीं भेजा। मेल सर्वर तक नहीं पहुँच सके।' },  // v2 pcFailReach
    clFailAddress: { en: 'Not sent. The mail server would not take the address {address}.', hi: 'नहीं भेजा। मेल सर्वर ने पता {address} नहीं लिया।' },  // v2 pcFailAddress
    clFailBig: { en: 'Not sent. The attachments are too large for the mail server. Untick some and send again.', hi: 'नहीं भेजा। अटैचमेंट मेल सर्वर के लिए बहुत बड़े हैं। कुछ हटाकर फिर भेजिए।' },  // v2 pcFailBig
    clFailNoMail: { en: 'Not sent. Email is not set up on the server.', hi: 'नहीं भेजा। सर्वर पर ईमेल सेट नहीं है।' },  // v2 pcFailNoMail
    clFailPerm: { en: 'Not sent. This login may not send claims.', hi: 'नहीं भेजा। यह लॉगिन क्लेम नहीं भेज सकता।' },  // v2 pcFailPerm
    clGone: { en: 'This accident was deleted. Its draft went with it.', hi: 'यह दुर्घटना मिटा दी गई। उसका ड्राफ़्ट भी गया।' },  // v2 pcGone
    clFailOther: { en: 'Not sent: {words}', hi: 'नहीं भेजा: {words}' },  // v2 pcFailOther
    clFailTooLarge: { en: 'Not sent. Too large for one mail ({mb} MB is the limit). Untick some and send again.', hi: 'नहीं भेजा। एक मेल के लिए बहुत बड़ा ({mb} MB सीमा है)। कुछ हटाकर फिर भेजिए।' },  // v2 pcFailTooLarge
    clFailSending: { en: 'Not sent from here. {name} is sending this claim right now.', hi: '{name} अभी यह क्लेम भेज रहे हैं। यहाँ से नहीं भेजा।' },  // v2 pcFailSending
    clFailSendingAnon: { en: 'Not sent from here. Someone else is sending this claim right now.', hi: 'कोई और अभी यह क्लेम भेज रहा है। यहाँ से नहीं भेजा।' },  // v2 pcFailSendingAnon
    clFailNotOurs: { en: 'Not sent. Not on the server yet: {names}. Let them finish uploading, then send again.', hi: 'नहीं भेजा। ये अभी सर्वर पर नहीं हैं: {names}। अपलोड पूरा होने दीजिए, फिर भेजिए।' },  // v2 pcFailNotOurs
    clFailUnreach: { en: 'Not sent. The photo store did not answer for: {names}. Try again in a minute.', hi: 'नहीं भेजा। फोटो स्टोर ने इनके लिए जवाब नहीं दिया: {names}। एक मिनट बाद फिर कोशिश कीजिए।' },  // v2 pcFailUnreach
    clItems1: { en: '1 attachment', hi: '1 अटैचमेंट' },  // v2 pcItems
    clItemsN: { en: '{n} attachments', hi: '{n} अटैचमेंट' },  // v2 pcItems
    clFailBad: { en: 'Not sent. The server could not take this claim as it is ({field}). Check it and send again.', hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया ({field})। देखकर फिर भेजिए।' },  // v2 pcFailBad
    clFailBadNone: { en: 'Not sent. The server could not take this claim as it is. Check it and send again.', hi: 'नहीं भेजा। सर्वर ने यह क्लेम ऐसे नहीं लिया। देखकर फिर भेजिए।' },  // v2 pcFailBadNone
    clFailNotYet: { en: 'Not sent. This accident has not reached the server yet. Wait for it to send, then try again.', hi: 'नहीं भेजा। यह दुर्घटना अभी सर्वर तक नहीं पहुँची। उसके जाने तक रुकिए, फिर कोशिश कीजिए।' },  // v2 pcFailNotYet
    clFailNotAcc: { en: 'Not sent. Only an accident has an insurance claim.', hi: 'नहीं भेजा। बीमा क्लेम सिर्फ़ दुर्घटना का होता है।' },  // v2 pcFailNotAcc
    clFailTold: { en: 'Not sent. This claim is already recorded as told another way.', hi: 'नहीं भेजा। यह क्लेम पहले ही दूसरे तरीके से बताया दर्ज है।' },  // v2 pcFailTold
    clFailMailOther: { en: 'Not sent. The mail server refused the mail. Try again later, or ask whoever runs the server.', hi: 'नहीं भेजा। मेल सर्वर ने मेल नहीं लिया। बाद में फिर कोशिश कीजिए, या सर्वर चलाने वाले से कहिए।' },  // v2 pcFailMailOther
    clFailSignIn: { en: 'Not sent. You are signed out. Sign in again; the claim stays as you left it.', hi: 'नहीं भेजा। आप साइन आउट हो गए हैं। फिर से साइन इन कीजिए; क्लेम वैसा ही रहेगा।' },  // v2 pcFailSignIn
    clSignIn: { en: 'Sign in again', hi: 'फिर से साइन इन करें' },  // v2 pcSignIn
    clFailBusy: { en: 'Not sent. The server is busy. Try again in a minute.', hi: 'नहीं भेजा। सर्वर व्यस्त है। एक मिनट बाद फिर कोशिश कीजिए।' },  // v2 pcFailBusy
    clFailServer: { en: 'Not sent. The server had a problem. Try again in a minute.', hi: 'नहीं भेजा। सर्वर में दिक्कत आई। एक मिनट बाद फिर कोशिश कीजिए।' },  // v2 pcFailServer
    clFailUnknown: { en: 'Not sent. The server refused it ({code}).', hi: 'नहीं भेजा। सर्वर ने मना किया ({code})।' },  // v2 pcFailUnknown
    clWent: { en: 'The mail went to {address} but was not saved. Do not send again; ask the owner.', hi: 'मेल {address} पर चला गया, पर सेव नहीं हुआ। दोबारा मत भेजिए; मालिक से पूछिए।' },  // v2 pcWent
    clStateWent: { en: 'Went, not saved', hi: 'चला गया, सेव नहीं हुआ' },  // v2 pcStateWent
    clFailKept: { en: 'Nothing was sent. The claim is as you left it.', hi: 'कुछ नहीं भेजा गया। क्लेम वैसा ही है जैसा आपने छोड़ा।' },  // v2 pcFailKept
    clNoAnswer: { en: 'No answer from the server. It may still have gone. Open this claim again in a minute: it will say Sent if it did.', hi: 'सर्वर से जवाब नहीं आया। हो सकता है मेल चला गया हो। एक मिनट बाद क्लेम फिर खोलिए: गया होगा तो \'भेजा गया\' दिखेगा।' },  // v2 pcNoAnswer
    clChanged: { en: 'Something changed since the mail was shown. Check it and press Send again.', hi: 'मेल दिखाने के बाद कुछ बदल गया। देखिए और फिर से भेजें दबाइए।' },  // v2 pcChanged
    clWhyPerm: { en: 'Only the owner or a supervisor can send a claim. You can still prepare it.', hi: 'क्लेम सिर्फ़ मालिक या सुपरवाइज़र भेज सकते हैं। आप इसे तैयार कर सकते हैं।' },  // v2 pcWhyPerm
    clWhyOffline: { en: 'Needs a connection. Nothing is sent from this phone later on its own.', hi: 'इंटरनेट चाहिए। यह फ़ोन बाद में अपने-आप कुछ नहीं भेजेगा।' },  // v2 pcWhyOffline
    clWhyNoMail: { en: 'Email is not set up on the server. Use "Told the insurer another way", or ask whoever runs the server.', hi: 'सर्वर पर ईमेल सेट नहीं है। "दूसरे तरीके से बताया" इस्तेमाल कीजिए, या सर्वर चलाने वाले से कहिए।' },  // v2 pcWhyNoMail
    clWhyNoInsurer: { en: 'Choose the insurer first.', hi: 'पहले बीमा कंपनी चुनिए।' },  // v2 pcWhyNoInsurer
    clWhyNoAddress: { en: '{insurer} has no claim email address. Add it in Garage setup -> Insurers.', hi: '{insurer} का क्लेम ईमेल पता नहीं है। गैराज सेटिंग -> बीमा कंपनियाँ में जोड़िए।' },  // v2 pcWhyNoAddress
    clWhySeeAbove: { en: ' See above.', hi: ' ऊपर देखिए।' },  // v2 pcWhySeeAbove
    clWhyChecking: { en: 'Checking the server...', hi: 'सर्वर देख रहे हैं...' },  // v2 pcWhyChecking
    clWhyNoPreview: { en: 'The mail could not be shown, so it cannot be sent yet.', hi: 'मेल दिखाया नहीं जा सका, इसलिए अभी भेजा नहीं जा सकता।' },  // v2 pcWhyNoPreview
    clAskAgain: { en: 'Try again', hi: 'फिर कोशिश करें' },  // v2 pcAskAgain
    clStateSent: { en: 'Sent', hi: 'भेजा गया' },  // v2 pcStateSent
    clStateToldShort: { en: 'Told', hi: 'बताया' },  // v2 pcStateToldShort
    clSentBy: { en: 'Sent by', hi: 'किसने भेजा' },  // v2 pcSentBy
    clSentAt: { en: 'When', hi: 'कब' },  // v2 pcSentAt
    clFrom: { en: 'From', hi: 'किस पते से' },  // v2 pcFrom
    clToAddr: { en: 'To', hi: 'किस पते पर' },  // v2 pcToAddr
    clAttached: { en: 'Attached', hi: 'साथ भेजा' },  // v2 pcAttached
    clAttNone: { en: 'Nothing attached', hi: 'कुछ नहीं भेजा' },  // v2 pcAttNone
    clAcceptedNote: { en: 'Sent means the mail server accepted it. If the mail bounces, the bounce comes to the company\'s mailbox.', hi: '\'भेजा गया\' का मतलब है कि मेल सर्वर ने इसे ले लिया। अगर मेल लौटता है तो वह कंपनी के मेलबॉक्स में आएगा।' },  // v2 pcAcceptedNote
    clWhatSent: { en: 'See what was sent', hi: 'जो भेजा गया वह देखिए' },  // v2 pcWhatSent
    clToldWhy: { en: 'For an insurer that takes claims only by phone, on its website or through the agent. Nothing is emailed.', hi: 'उस बीमा कंपनी के लिए जो क्लेम सिर्फ़ फ़ोन, वेबसाइट या एजेंट से लेती है। कोई ईमेल नहीं जाएगा।' },  // v2 pcToldWhy
    clToldHow: { en: 'How', hi: 'कैसे' },  // v2 pcToldHow
    clToldHowPh: { en: 'Choose how', hi: 'कैसे, चुनिए' },  // v2 pcToldHowPh
    clToldPhone: { en: 'Phone', hi: 'फ़ोन' },  // v2 pcToldPhone
    clToldPortal: { en: 'Their website (portal)', hi: 'उनकी वेबसाइट (पोर्टल)' },  // v2 pcToldPortal
    clToldAgent: { en: 'The agent', hi: 'एजेंट' },  // v2 pcToldAgent
    clToldRef: { en: 'Reference (optional)', hi: 'रेफ़रेंस (ज़रूरी नहीं)' },  // v2 pcToldRef
    clToldRefPh: { en: 'Call reference, portal number or the agent\'s name', hi: 'कॉल रेफ़रेंस, पोर्टल नंबर या एजेंट का नाम' },  // v2 pcToldRefPh
    clToldWhen: { en: 'When you told them', hi: 'कब बताया' },  // v2 pcToldWhen
    clToldFuture: { en: 'That is later than now.', hi: 'यह अभी से बाद का समय है।' },  // v2 pcToldFuture
    clToldSave: { en: 'Record as told', hi: 'बताया दर्ज करें' },  // v2 pcToldSave
    clToldNeedHow: { en: 'Choose how you told them.', hi: 'चुनिए कि कैसे बताया।' },  // v2 pcToldNeedHow
    clStateTold: { en: 'Told another way', hi: 'दूसरे तरीके से बताया' },  // v2 pcStateTold
    clToldBy: { en: 'Told by {name}, {date} {time}, by {how}.', hi: '{name} ने बताया, {date} {time}, {how} से।' },  // v2 pcToldBy
    clToldRefIs: { en: 'Reference: {ref}', hi: 'रेफ़रेंस: {ref}' },  // v2 pcToldRefIs
    clToldSaved: { en: 'Recorded: insurer told', hi: 'दर्ज हुआ: बीमा कंपनी को बताया' },  // v2 pcToldSaved
    clClaimNo: { en: 'Insurer\'s claim number', hi: 'बीमा कंपनी का क्लेम नंबर' },  // v2 pcClaimNo
    clClaimNoPh: { en: 'As the insurer gave it, by mail or phone', hi: 'जैसा बीमा कंपनी ने मेल या फ़ोन पर दिया' },  // v2 pcClaimNoPh
    clClaimNoSave: { en: 'Save the claim number', hi: 'क्लेम नंबर सेव करें' },  // v2 pcClaimNoSave
    clClaimNoBy: { en: 'Written by {name}, {date}', hi: '{name} ने लिखा, {date}' },  // v2 pcClaimNoBy
    clClaimNoSaved: { en: 'Claim number saved', hi: 'क्लेम नंबर सेव हुआ' },  // v2 pcClaimNoSaved
    clSaving: { en: 'Saving', hi: 'सेव हो रहा है' },  // v2 pcSaving
    clSaveFailed: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश कीजिए।' },  // v2 pcSaveFailed
    clNeedsNet: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },  // v2 pcNeedsNet
    clIns: { en: 'Insurers', hi: 'बीमा कंपनियाँ' },  // v2 meIns
    clInsHint1: { en: '1 insurer · where accident claims are sent', hi: '1 बीमा कंपनियाँ · दुर्घटना के क्लेम कहाँ जाते हैं' },  // v2 meInsHint
    clInsHintN: { en: '{n} insurers · where accident claims are sent', hi: '{n} बीमा कंपनियाँ · दुर्घटना के क्लेम कहाँ जाते हैं' },  // v2 meInsHint
    clInsHintNone: { en: 'None yet · where accident claims are sent', hi: 'अभी कोई नहीं · दुर्घटना के क्लेम कहाँ जाते हैं' },  // v2 meInsHintNone
    clInsRowSub: { en: '{address} · {hours} hours to tell them', hi: '{address} · बताने के लिए {hours} घंटे' },  // v2 meInsRowSub
    clInsNoMail: { en: 'No claim email address', hi: 'क्लेम ईमेल पता नहीं' },  // v2 meInsNoMail
    clInsAdd: { en: 'Add an insurer', hi: 'बीमा कंपनी जोड़ें' },  // v2 meInsAdd
    clInsNone: { en: 'No insurers yet', hi: 'अभी कोई बीमा कंपनी नहीं' },  // v2 meInsNone
    clInsNoneHint: { en: 'Add the ones that cover the buses, with the email address their claims go to.', hi: 'बसों का बीमा करने वाली कंपनियाँ जोड़िए, उस ईमेल पते के साथ जहाँ उनके क्लेम जाते हैं।' },  // v2 meInsNoneHint
    clInsName: { en: 'Insurer\'s name', hi: 'बीमा कंपनी का नाम' },  // v2 meInsName
    clInsNamePh: { en: 'As it is written on the policy', hi: 'जैसा पॉलिसी पर लिखा है' },  // v2 meInsNamePh
    clInsMail: { en: 'Claim email address', hi: 'क्लेम का ईमेल पता' },  // v2 meInsMail
    clInsCc: { en: 'Copy to (optional)', hi: 'कॉपी (ज़रूरी नहीं)' },  // v2 meInsCc
    clInsCcHint: { en: 'The agent or broker. More than one: put a comma between them.', hi: 'एजेंट या ब्रोकर। एक से ज़्यादा हों तो बीच में कॉमा लगाइए।' },  // v2 meInsCcHint
    clInsHours: { en: 'Hours to tell them after an accident', hi: 'दुर्घटना के बाद बताने के घंटे' },  // v2 meInsHours
    clInsHoursHint: { en: 'From the policy. 48 if left empty.', hi: 'पॉलिसी से। खाली छोड़ें तो 48।' },  // v2 meInsHoursHint
    clInsPolicies: { en: 'Policies with this insurer', hi: 'इस बीमा कंपनी की पॉलिसियाँ' },  // v2 meInsPolicies
    clInsPolicyNoBus: { en: 'On no bus now', hi: 'अभी किसी बस पर नहीं' },  // v2 meInsPolicyNoBus
    clInsPoliciesNone: { en: 'None yet. A policy is linked the first time a claim is prepared for its bus.', hi: 'अभी कोई नहीं। किसी बस का पहला क्लेम तैयार करते समय उसकी पॉलिसी जुड़ती है।' },  // v2 meInsPoliciesNone
    clInsNeedName: { en: 'Write the insurer\'s name.', hi: 'बीमा कंपनी का नाम लिखिए।' },  // v2 meInsNeedName
    clInsSame: { en: 'An insurer with this name is already in the list.', hi: 'इस नाम की बीमा कंपनी पहले से सूची में है।' },  // v2 meInsSame
    clInsBadMail: { en: 'This does not look like one email address: {mail}', hi: 'यह एक ईमेल पता नहीं लगता: {mail}' },  // v2 meInsBadMail
    clInsBadCc: { en: 'This copy address does not look right: {mail}', hi: 'यह कॉपी वाला पता सही नहीं लगता: {mail}' },  // v2 meInsBadCc
    clInsBadHours: { en: 'Write the hours as a whole number, 1 to 720.', hi: 'घंटे पूरी संख्या में लिखिए, 1 से 720।' },  // v2 meInsBadHours
    clInsSave: { en: 'Save', hi: 'सेव' },  // v2 meInsSave
    clInsSaved: { en: 'Insurer saved', hi: 'बीमा कंपनी सेव हुई' },  // v2 meInsSaved
    clInsNotSaved: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश कीजिए।' },  // v2 meInsNotSaved
    clInsRemove: { en: 'Remove this insurer', hi: 'यह बीमा कंपनी हटाएं' },  // v2 meInsRemove
    clInsRemoveAsk1: { en: 'Remove {name}? 1 policy points at it; its next claim will ask for an insurer again. Claims already sent keep what was sent.', hi: '{name} हटाएं? 1 पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।' },  // v2 meInsRemoveAsk
    clInsRemoveAskN: { en: 'Remove {name}? {n} policies point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent.', hi: '{name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।' },  // v2 meInsRemoveAsk
    clInsRemoveAskNone: { en: 'Remove {name}?', hi: '{name} हटाएं?' },  // v2 meInsRemoveAskNone
    clInsRemoveYes: { en: 'Remove', hi: 'हटाएं' },  // v2 meInsRemoveYes
    clInsRemoved: { en: 'Insurer removed', hi: 'बीमा कंपनी हटाई गई' },  // v2 meInsRemoved
    clInsOffline: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },  // v2 meInsOffline
    /* Not in v2: the words this app adds (UI section 1; Hindi a draft for the owner, as v2's own are). */
    clOffer: { en: 'Prepare the insurance claim', hi: 'बीमा क्लेम तैयार करें' },
    clRowT: { en: 'Accident: {0}', hi: 'दुर्घटना: {0}' },
    clRowNoBus: { en: 'Accident, no bus', hi: 'दुर्घटना, बस नहीं' },
    clRowWhy: { en: '{0}. Insurer not told, {1}.', hi: '{0}। बीमा कंपनी को नहीं बताया, {1}।' },
    clRowWhyLate: { en: '{0}. Insurer not told, {1}.', hi: '{0}। बीमा कंपनी को नहीं बताया, {1}।' },
    clPersonRow: { en: 'Insurance claim', hi: 'बीमा क्लेम' },
    clPersonNotTold: { en: 'Not told, {0}', hi: 'नहीं बताया, {0}' },
    clLink: { en: 'Open the claim', hi: 'क्लेम खोलें' },
    clInsurers: { en: 'Insurers', hi: 'बीमा कंपनियाँ' },
    /* not in the UI table either: the Inbox facts' labels, the mail part while the server is asked, and the sent group */
    clFactBus: { en: 'Bus', hi: 'बस' },
    clFactDriver: { en: 'Driver', hi: 'ड्राइवर' },
    clChecking: { en: 'Checking...', hi: 'जाँच हो रही है...' },
    clStillChecking: { en: 'Still checking', hi: 'अभी भी जाँच हो रही है' },
    clSentTo: { en: 'Sent to', hi: 'किसे भेजा' },
    /* the labels the adoption screen reads for these sheets (adoption.js reads adPl_{name}) */
    adPl_claim: { en: 'Insurance claim', hi: 'बीमा क्लेम' },
    adPl_claimTold: { en: 'Told the insurer another way', hi: 'बीमा कंपनी को दूसरे तरीके से बताया' },
    adPl_insurer: { en: 'Insurer', hi: 'बीमा कंपनी' }
  };
  if (typeof W !== 'undefined') W.register(WORDS);

  var KEEP_MS = 500;          // the draft kept at most every half second (v2 KEEP_MS)
  var ASK_MS = 300;           // the preview asked 300 ms after the last change (UI 2 "Drafts")
  var CHECK_MS = 9000;        // past this the preview is slow, and Send still waits for it (UI 7)
  var POLL_MS = 3000;         // the server has not yet got a link or a paper this phone holds: asked again
  var FUTURE_MS = 5 * 60000;  // the server's own allowance for a clock a little ahead (claim_mail.FUTURE_SKEW_MS)
  var MAX_DAMAGE = 12, PLACE_MAX = 200, NOTE_MAX = 2000, REF_MAX = 120, CLAIM_NO_MAX = 60;
  var H = 3600000;

  /* ===== small helpers ===================================================================================== */

  function Cl() { return root.Claim || null; }
  function Kt() { return root.Kit; }
  function t(id, a) { return W.t(id, a); }
  function esc(s) { return Kt().esc(s); }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function text(v) { return v == null ? '' : String(v).replace(/^\s+|\s+$/g, ''); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function copy(o) { var r = {}, k; for (k in (o || {})) if (has(o, k)) r[k] = o[k]; return r; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function hhmm(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function fromBoxes(day, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '') || !/^\d{2}:\d{2}$/.test(time || '')) return null;
    var v = new Date(day + 'T' + time + ':00').getTime();
    return isFinite(v) ? v : null;
  }
  // a paper's or a licence's date ('YYYY-MM-DD' or ms) as 'YYYY-MM-DD', for showing and comparing days only
  function dayOf(v) {
    if (num(v)) return ymd(v);
    return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
  }
  function dateWords(ms) {
    if (!num(ms)) return '';
    try { return new Date(ms).toLocaleDateString(W.lang() === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' }); }
    catch (e) { return ymd(ms); }
  }
  function dayWords(day) { return day ? dateWords(new Date(day + 'T00:00:00').getTime()) : ''; }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function live(r) { return !!r && !r._deleted; }
  function byId(list, id) { for (var i = 0; i < (list || []).length; i++) if (list[i] && list[i].id === id) return list[i]; return null; }
  function db() { return root.DB || null; }
  function dbGet(store, id) {
    var D = db();
    if (!D || typeof D.get !== 'function') return Promise.resolve(null);
    return Promise.resolve(D.get(store, id)).then(function (r) { return r || null; }, function () { return null; });
  }
  function kick() { var S = root.Sync; if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } } }
  function grey(s) { return { html: '<span class="k-muted">' + esc(s) + '</span>' }; }
  function lockedSpec(name, title) {
    return { name: name, title: title, detent: 'medium', body: Kt().empty({ icon: 'lock', title: t('shNoOpen'), sub: t('shAsk') }) };
  }

  /* ===== the words a Claim code stands for ================================================================== */

  function hoursWords(h) {
    if (!h) return '';
    if (h.late) return h.n === 1 ? t('clHoursLate1') : t('clHoursLateN', { n: h.n });
    if (h.under) return t('clUnderHour');
    return h.n === 1 ? t('clHoursLeft1') : t('clHoursLeftN', { n: h.n });
  }

  function stopWords(st) {
    switch (st.code) {
      case 'no_bus': return t('clStopNoBus');
      case 'no_paper': return t('clStopNoPaper', { reg: st.reg || '' });
      case 'no_policy_number': return t('clStopNoNumber');
      case 'no_insurers': return t('clStopNoInsurers');
      case 'no_insurer': return t('clStopNoInsurer', { policy: st.policy || '' });
      case 'no_address': return t('clStopNoAddress', { insurer: st.insurer || '' });
      case 'uploading': return st.n === 1 ? t('clStopUploading1') : t('clStopUploadingN', { n: st.n });
      case 'accident_in_future': return t('clStopFuture');
      case 'too_many_photos': return t('clStopTooMany');
    }
    return '';
  }
  var STOP_CODES = ['no_bus', 'no_paper', 'no_policy_number', 'no_insurers', 'no_insurer', 'no_address', 'uploading',
                    'accident_in_future', 'too_many_photos'];

  function attName(a) {
    if (a.kind === 'damage') return t('clAttDamage', { n: a.n });
    return t(a.kind === 'paper' ? 'clAttPaper' : (a.kind === 'licFront' ? 'clAttLicFront' : 'clAttLicBack'));
  }
  // An attachment the server names ({ key, name }) in this file's words; the server's English is never drawn.
  function itemWords(it) {
    var k = text(it && it.key), m = /(\d+)\s*$/.exec(text(it && it.name));
    if (k === 'paper') return t('clAttPaper');
    if (k === 'licFront') return t('clAttLicFront');
    if (k === 'licBack') return t('clAttLicBack');
    if ((k.slice(0, 4) === 'inc:' || k.slice(0, 3) === 'cl:') && m) return t('clAttDamage', { n: Number(m[1]) });
    return null;
  }
  function itemsWords(items) {
    var list = Array.isArray(items) ? items : [], out = [], i;
    for (i = 0; i < list.length; i++) {
      var w = itemWords(list[i]);
      if (w == null) return list.length === 1 ? t('clItems1') : t('clItemsN', { n: list.length });
      out.push(w);
    }
    return out.join(', ');
  }
  var FIELD_WORD = { 'insurer email': 'clClaimAddress', 'copy addresses': 'clCopyTo', subject: 'clSubject', note: 'clWhat',
                     sender: 'clFrom', address: 'clToAddr', 'Insurance paper': 'clAttPaper',
                     'Driving licence, front': 'clAttLicFront', 'Driving licence, back': 'clAttLicBack' };
  function fieldWords(f) {
    f = text(f);
    if (!f) return null;
    if (has(FIELD_WORD, f)) return t(FIELD_WORD[f]);
    var m = /^Damage photo (\d+)$/.exec(f);
    return m ? t('clAttDamage', { n: Number(m[1]) }) : null;
  }
  // A refusal's words by its code (v2 failWords, contract 2.3): every code its own, never the server's English.
  function failWords(res) {
    var code = res && res.code, fw;
    switch (code) {
      case 'sent_not_recorded': return t('clWent', { address: res.address || '' });
      case 'smtp_auth': return t('clFailAuth');
      case 'smtp_no_tls': return t('clFailNoTls');
      case 'smtp_unreachable': return t('clFailReach');
      case 'smtp_address': return t('clFailAddress', { address: res.address || '' });
      case 'smtp_too_large': return t('clFailBig');
      case 'smtp_other': return t('clFailMailOther');
      case 'too_large': return t('clFailTooLarge', { mb: num(res.limitMb) ? res.limitMb : '' });
      case 'mail_not_set': return t('clFailNoMail');
      case 'no_permission': return t('clFailPerm');
      case 'sending': return text(res.byName) ? t('clFailSending', { name: text(res.byName) }) : t('clFailSendingAnon');
      case 'photo_not_on_server': return t('clFailNotOurs', { names: itemsWords(res.items) });
      case 'attachment_unreachable': return t('clFailUnreach', { names: itemsWords(res.items) });
      case 'bad_request': fw = fieldWords(res.field); return fw ? t('clFailBad', { field: fw }) : t('clFailBadNone');
      case 'incident_not_on_server': return t('clFailNotYet');
      case 'not_an_accident': return t('clFailNotAcc');
      case 'told_other_way': return t('clFailTold');
      case 'incident_gone': return t('clGone');
      case 'preview_changed': return t('clChanged');
      case 'no_answer': return t('clNoAnswer');
      case 'unauthorized': return t('clFailSignIn');
      case 'rate_limited': return t('clFailBusy');
      case 'server_error': return t('clFailServer');
    }
    if (STOP_CODES.indexOf(code) >= 0) return t('clFailOther', { words: stopWords(res) });
    return t('clFailUnknown', { code: String(code || '') });
  }

  /* ===== the Inbox and the person's page (C2, C4) ========================================================== */

  /* The Inbox's `claim` rows, as v2 attention.js claimRows ranks them: late is band 1 by the hours late, otherwise band 3
     by the hours since the accident; an accident with no time has no basis and is unranked. */
  function inboxItems(read, now) {
    var C = Cl();
    if (!C || typeof C.attentionItems !== 'function') return [];
    var items = C.attentionItems(read, now), out = [], i;
    for (i = 0; i < items.length; i++) {
      var it = items[i], h = it.h, late = !!(h && h.late);
      var basis = h ? (late ? h.n : (now - it.from) / H) : null;
      out.push({
        incidentId: it.incidentId, driverId: it.driverId, late: late,
        basis: num(basis) ? basis : null,
        hours: h ? h.n : null,
        title: it.reg ? t('clRowT', [it.reg]) : t('clRowNoBus'),
        why: t(late ? 'clRowWhyLate' : 'clRowWhy', [it.driver || '', hoursWords(h)]),
        facts: [{ word: 'clFactBus', value: it.reg || '' }, { word: 'clFactDriver', value: it.driver || '' },
                { word: 'clInsurer', value: it.insurer || '' }]
      });
    }
    return out;
  }

  // The newest untold accident of one person (UX D: the newest only), or null.
  function untoldFor(read, driverId, now) {
    var C = Cl();
    if (!C || typeof C.attentionItems !== 'function' || !driverId) return null;
    var items = C.attentionItems(read, now), best = null, i;
    for (i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.driverId !== driverId) continue;
      if (!best || (num(it.from) && (!num(best.from) || it.from > best.from))) best = it;
    }
    if (!best) return null;
    return { incidentId: best.incidentId, late: !!(best.h && best.h.late), sub: t('clPersonNotTold', [hoursWords(best.h)]) };
  }

  /* ===== the claim: what is drawn, from the sheet's state ================================================== */

  /* c: { incId, inc, claim, sentClaim, bus, driver, garage, buses, users, draft, date, time, preview, pstate, gen, pgen,
          keptAt, insChange, linkState, result, sending, uploading, gone, canSend } */
  function claimOf(c) { return c.sentClaim || c.claim; }
  function fieldsOf(c) { return Cl().resolve(c.inc, c.claim, c.draft); }
  function paperOf(c) { return c.bus ? Cl().paperInForce(c.bus) : null; }
  function policyOf(c) { return text((paperOf(c) || {}).number); }
  function insurerOf(c) { return Cl().insurerFor(c.garage, policyOf(c)); }
  function licenceOf(d) {
    var docs = d && d.docs, l = docs && typeof docs === 'object' ? (docs.license || docs.licence) : null;
    return l && typeof l === 'object' ? l : {};
  }
  function busOf(c) {
    var f = fieldsOf(c), b = byId(c.buses, f.busId);
    return live(b) ? b : null;
  }
  function stoppersOf(c) {
    var tooMany = !!(c.preview && (c.preview.stoppers || []).some(function (s) { return s.code === 'too_many_photos'; }));
    return Cl().stoppersFor({ fields: fieldsOf(c), bus: c.bus, garage: c.garage, uploading: c.uploading || 0, now: c.now, tooMany: tooMany });
  }
  function expiredOf(c) {
    var exp = dayOf((paperOf(c) || {}).expiry), f = fieldsOf(c);
    if (!exp || !num(f.accidentAt)) return null;
    var acc = ymd(f.accidentAt);
    return exp < acc ? { expiry: dayWords(exp), date: dayWords(acc) } : null;
  }
  function titleOf(c) {
    var reg = c.bus ? text(c.bus.regNo) : '';
    return t('clClaimTitle', { name: reg || (c.driver ? text(c.driver.name) : '') });
  }

  /* The first reason Send cannot be pressed, in v2's order (UI 2.6), or null. The last of them is the preview: Send
     carries the digest of the mail this sheet showed, for the draft as it is now, and the server sends only that mail. */
  function whyNot(c) {
    if (!c.canSend) return t('clWhyPerm');
    if (c.offline) return t('clWhyOffline');
    var p = c.preview;
    if (p && c.pstate === 'ok' && p.mailSet === false) return t('clWhyNoMail');
    var st = stoppersOf(c)[0];
    if (st) {
      if (st.code === 'no_insurer') return t('clWhyNoInsurer');
      if (st.code === 'no_address') return t('clWhyNoAddress', { insurer: st.insurer });
      return stopWords(st) + t('clWhySeeAbove');
    }
    var held = !!(p && c.pstate === 'ok' && text(p.digest) && (c.pgen || 0) === (c.gen || 0));
    if (!held) return t(c.pstate === 'failed' ? 'clWhyNoPreview' : 'clWhyChecking');
    return null;
  }

  function sendLabel(c) {
    var ins = insurerOf(c);
    if (c.sending) return t('clSending', { insurer: ins ? text(ins.name) : '' });
    if (!ins) return t('clSendNoInsurer');
    var mail = text(ins.email);
    if (!Cl().isAddress(mail)) return t('clSendNoAddress', { insurer: text(ins.name) });
    var ex = expiredOf(c);
    if (ex) return t('clSendExpired', { expiry: ex.expiry, insurer: text(ins.name), address: mail });
    return t('clSend', { insurer: text(ins.name), address: mail });
  }

  function stateHtml(c) {
    var K = Kt();
    if (c.result && c.result.kind === 'went') return '<p class="cl-state">' + K.badge(t('clStateWent'), 'amber') + '</p>';
    var f = fieldsOf(c), h = Cl().hours(f.accidentAt, Cl().windowHours(insurerOf(c)), c.now);
    var late = !!(h && h.late);
    var out = '<p class="cl-state">' + K.badge(t('clStateDraft') + (h ? ' · ' + hoursWords(h) : ''), late ? 'red' : 'amber') + '</p>';
    if (c.keptAt) out += '<p class="k-foot">' + esc(t('clDraftKept', { time: hhmm(c.keptAt) })) + '</p>';
    return out;
  }

  function stopHtml(c) {
    var K = Kt(), list = stoppersOf(c), rows = [], i;
    if (!list.length) return '';
    for (i = 0; i < list.length; i++) {
      var st = list[i], o = { icon: { name: 'warning', tone: 'amber' }, title: stopWords(st) };
      if (st.code === 'no_bus') { o.act = 'clFixBus'; o.sub = t('clFixBus'); }
      else if (st.code === 'no_paper' || st.code === 'no_policy_number') { o.act = 'clFixPaper'; o.sub = t('clFixPaper'); }
      else if (st.code === 'no_insurers') { o.act = 'clAddInsurer'; o.sub = t('clInsAdd'); }
      else if (st.code === 'no_insurer') o.sub = t('clChooseBelow');
      else if (st.code === 'no_address') { o.act = 'clOpenInsurer'; o.args = String(st.id); o.sub = t('clFixInsurer', { insurer: st.insurer }); }
      if (o.act) o.chevron = true;
      rows.push(K.row(o));
    }
    return K.group({ head: t('clStopTitle'), rows: rows });
  }

  function toHtml(c) {
    var K = Kt(), C = Cl(), policy = policyOf(c), ins = insurerOf(c), list = C.insurersOf(c.garage), rows = [], foot = '';
    var choose = policy && list.length && (!ins || c.insChange);
    if (ins && !choose) {
      rows.push(K.row({ title: t('clInsurer'), sub: text(ins.name), right: policy ? { html: '<span class="cl-change">' + esc(t('clChange')) + '</span>' } : null, act: policy ? 'clChange' : null }));
    } else if (choose) {
      var opts = '<option value="" disabled' + (ins && c.insChange ? '' : ' selected') + '>' + esc(t('clInsurerPickPh')) + '</option>', i;
      for (i = 0; i < list.length; i++) {
        opts += '<option value="' + esc(list[i].id) + '"' + (ins && ins.id === list[i].id && c.insChange ? ' selected' : '') + '>' + esc(text(list[i].name)) + '</option>';
      }
      // the kit's field has no select: the same label and input classes, written out (UI 2 part 3)
      rows.push('<label class="k-field sh-stack" for="cl-ins"><span class="k-field-l">' + esc(t('clInsurerPick', { policy: policy })) + '</span>' +
        '<select class="k-field-in" id="cl-ins"' + (c.offline ? ' disabled' : '') + '>' + opts + '</select></label>');
      if (c.offline) foot = t('clInsurerOffline');
    } else {
      rows.push(K.row({ title: t('clInsurer'), right: grey(t('clNotSet')) }));
    }
    if (c.linkState === 'saving') foot = t('clSaving');
    else if (c.linkState === 'kept') foot = t('clInsurerKept', { policy: policy });
    var mail = ins ? text(ins.email) : '';
    rows.push(K.row({ title: t('clClaimAddress'), right: mail ? { text: mail } : grey(t('clNotSet')) }));
    var cc = ins && Array.isArray(ins.cc) ? ins.cc.filter(C.isAddress) : [];
    rows.push(K.row({ title: t('clCopyTo'), sub: (cc.length ? cc.join(', ') + ', ' : '') + t('clCopyCompany') }));
    return K.group({ head: t('clTo'), rows: rows }) + (foot ? '<p class="k-foot">' + esc(foot) + '</p>' : '') +
      '<p class="k-foot">' + esc(t('clSrcIns')) + '</p>';
  }

  function fact(word, value) {
    var v = text(value);
    return Kt().row({ title: t(word), right: v ? { text: v } : grey(t('clNotRecorded')) });
  }

  function busHtml(c) {
    var K = Kt(), b = c.bus, paper = paperOf(c);
    if (!b) return K.group({ head: t('clBus'), rows: [fact('clReg', '')] });
    var reg = text(b.regNo) || String(b.id || '');
    var make = [text(b.company), text(b.model)].filter(function (x) { return !!x; }).join(' ');
    var rows = [fact('clReg', reg), fact('clMake', make), fact('clChassis', b.chassis), fact('clEngine', b.engine),
                fact('clPolicy', (paper || {}).number)];
    var exp = dayOf((paper || {}).expiry);
    if (exp) rows.push(K.row({ title: t('clPolicyRuns', { date: dayWords(exp) }) }));
    return K.group({ head: t('clBus'), rows: rows, foot: t('clSrcBus', { reg: reg }) });
  }

  function whenHtml(c) {
    var K = Kt(), f = fieldsOf(c), at = num(f.accidentAt) ? f.accidentAt : null;
    var day = c.date != null ? c.date : (at !== null ? ymd(at) : '');
    var time = c.time != null ? c.time : (at !== null ? hhmm(at) : '');
    return K.group({ head: t('clWhen'), rows: [
      '<div class="cl-when">' + K.field({ id: 'cl-date', type: 'date', label: t('clDate'), stack: true, value: day }) +
        K.field({ id: 'cl-time', type: 'time', label: t('clTime'), stack: true, value: time }) + '</div>',
      K.field({ id: 'cl-place', label: t('clPlace'), stack: true, maxlength: PLACE_MAX, placeholder: t('clPlacePh'), value: f.place })
    ], foot: t('clSrcWhen') });
  }

  function driverHtml(c) {
    var K = Kt(), d = c.driver;
    if (!d) return K.group({ head: t('clDriver'), rows: [K.row({ title: t('clNoDriverRec') })] });
    var lic = licenceOf(d), no = text(lic.number), exp = dayOf(lic.expiry);
    var rows = [fact('clDriverName', d.name)];
    if (no) rows.push(fact('clLicNo', no), fact('clLicExp', exp ? dayWords(exp) : ''));
    else rows.push(K.row({ icon: { name: 'warning', tone: 'amber' }, title: t('clNoLicence') }));
    return K.group({ head: t('clDriver'), rows: rows, foot: t('clSrcDriver', { name: text(d.name) }) });
  }

  function whatHtml(c) {
    var f = fieldsOf(c);
    // the kit's field has no textarea: the kit's classes, written out (UI 2 part 7), the caption above it
    return '<section class="k-groupw"><div class="k-section"><h2 class="k-section-t">' + esc(t('clWhat')) + '</h2></div>' +
      '<p class="k-foot">' + esc(t('clSrcWhat')) + '</p><div class="k-group">' +
      '<label class="k-field sh-stack" for="cl-note"><span class="k-field-l k-vh">' + esc(t('clWhat')) + '</span>' +
      '<textarea class="k-field-in cl-note" id="cl-note" rows="5" maxlength="' + NOTE_MAX + '">' + esc(f.note) + '</textarea></label></div></section>';
  }

  function attHtml(c) {
    var K = Kt(), C = Cl(), f = fieldsOf(c);
    var list = C.attachmentsFor(c.inc, f, paperOf(c), licenceOf(c.driver));
    var big = (c.result && c.result.tooBig) || null, bigKeys = {}, rows = [], damage = 0, i;
    if (big) for (i = 0; i < (big.items || []).length; i++) bigKeys[big.items[i].key] = true;
    for (i = 0; i < list.length; i++) {
      var a = list[i], name = attName(a), lic = a.kind === 'licFront' || a.kind === 'licBack';
      if (a.kind === 'damage') damage++;
      if (!a.held) { rows.push(K.row({ icon: { name: 'doc', tone: 'grey' }, title: name, sub: t('clAttNotHeld') })); continue; }
      // The licence is not loaded until its row is ticked (v2 UI 10 rule 3): a picture nobody asked for is a request.
      var pic = lic && !a.ticked ? '<span class="k-tile-ic k-t-grey">' + root.Icon('doc', 17) + '</span>'
        : '<img class="cl-thumb" src="' + esc(a.src) + '" alt="" referrerpolicy="no-referrer">';
      var sub = lic ? '<span class="k-row-sub">' + esc(t('clAttLicWhy')) + '</span>' : '';
      if (bigKeys[a.key]) sub += '<span class="k-row-sub k-tone-red">' + esc(t('clAttTooBig')) + '</span>';
      rows.push('<label class="k-row cl-att">' + pic + '<span class="k-row-main"><span class="k-row-title">' + esc(name) + '</span>' + sub + '</span>' +
        '<input class="cl-tick" type="checkbox" data-cl-tick="' + esc(a.key) + '"' + (a.ticked ? ' checked' : '') + '></label>');
    }
    var out = K.group({ head: t('clAttach'), rows: rows });
    if (damage < MAX_DAMAGE) {
      out += '<label class="k-btn k-btn-plain cl-add">' + root.Icon('camera', 18) + '<span>' + esc(t('clAttAdd')) + '</span>' +
        '<input class="k-vh" type="file" accept="image/*" capture="environment" id="cl-photo"></label>';
    }
    if (c.photoFailed) out += '<p class="sh-err">' + esc(t('clSaveFailed')) + '</p>';
    out += '<p class="k-foot">' + esc(t('clNoRc')) + '</p>';
    if (big) {
      var names = (big.items || []).map(function (x) { return itemWords(x) || text(x.name); }).join(', ');
      out += '<p class="k-foot k-tone-red">' + esc(t('clTooBig', { mb: big.limitMb, names: names })) + '</p>';
    }
    return out;
  }

  function mailHtml(c) {
    var K = Kt(), p = c.preview;
    if (!p || c.pstate !== 'ok') {
      var w = c.offline || c.pstate === 'offline' ? 'clMailOffline' : (c.pstate === 'slow' ? 'clStillChecking' : (c.pstate === 'failed' ? 'clWhyNoPreview' : 'clChecking'));
      return K.group({ head: t('clMail'), rows: [K.row({ title: t('clSubject'), right: grey(t(w)) })] });
    }
    return K.group({ head: t('clMail'), rows: [K.row({ title: t('clSubject'), sub: text(p.subject) })] }) +
      '<details class="cl-mail"><summary>' + esc(t('clSeeMail')) + '</summary><pre>' + esc(p.body || '') + '</pre></details>';
  }

  function failHtml(r) {
    if (!r) return '';
    if (r.kind === 'noanswer') return '<p class="k-foot k-tone-red cl-fail">' + esc(t('clNoAnswer')) + '</p>';
    if (r.kind === 'changed') return '<p class="k-foot k-tone-red cl-fail">' + esc(t('clChanged')) + '</p>';
    if (r.kind !== 'fail') return '';
    return '<p class="k-foot k-tone-red cl-fail">' + esc(r.words) + ' ' + esc(t('clFailKept')) + '</p>';
  }

  // The sheet's sticky footer (UI 2 part 10).
  function actionsInner(c) {
    var K = Kt();
    // The mail went and the server could not save it: nothing here may send it again, or record it as told.
    if (c.result && c.result.kind === 'went') return '<p class="k-foot k-tone-red cl-fail">' + esc(t('clWent', { address: c.result.address || '' })) + '</p>';
    var out = failHtml(c.result), ex = expiredOf(c);
    if (ex) out += '<p class="k-foot k-tone-amber">' + esc(t('clExpiredWhy', ex)) + '</p>';
    var why = c.sending ? null : whyNot(c);
    out += K.button({ label: sendLabel(c), icon: 'doc', act: 'clSend', control: 'claim-send', disabled: c.sending || !!why, hint: why || '' });
    // A preview the server refused leaves Send off until it is asked again: the way to ask is here, as in v2
    // (pcAskAgain), not "close the claim and open it again".
    if (why && c.pstate === 'failed' && why === t('clWhyNoPreview')) out += K.button({ kind: 'plain', label: t('clAskAgain'), act: 'clAskAgain' });
    out += K.button({ kind: 'plain', label: t('clToldBtn'), act: 'clTold', disabled: !!c.sending, hint: c.sending ? t('clSending', { insurer: '' }) : '' });
    return out;
  }

  function draftBody(c) {
    return '<div class="cl-claim" data-incident="' + esc(c.incId) + '">' +
      '<div data-cl-region="state">' + stateHtml(c) + '</div>' +
      '<div data-cl-region="stop">' + stopHtml(c) + '</div>' +
      '<div data-cl-region="to">' + toHtml(c) + '</div>' +
      busHtml(c) + whenHtml(c) + driverHtml(c) + whatHtml(c) +
      '<div data-cl-region="att">' + attHtml(c) + '</div>' +
      '<div data-cl-region="mail">' + mailHtml(c) + '</div></div>';
  }

  function userName(id, users) {
    var u = byId(users, id);
    return u ? text(u.name) || String(id) : (id ? String(id) : '');
  }

  function claimNoHtml(c) {
    var K = Kt(), cl = claimOf(c) || {};
    if (cl.claimNo && !c.claimNoEdit) {
      return K.group({ rows: [K.row({ title: t('clClaimNo'), sub: text(cl.claimNo), right: { html: '<span class="cl-change">' + esc(t('clChange')) + '</span>' }, act: 'clNoChange' })],
        foot: cl.claimNoBy || cl.claimNoAt ? t('clClaimNoBy', { name: userName(cl.claimNoBy, c.users), date: dateWords(cl.claimNoAt) }) : '' });
    }
    return K.group({ rows: [K.field({ id: 'cl-claimno', label: t('clClaimNo'), stack: true, maxlength: CLAIM_NO_MAX, placeholder: t('clClaimNoPh'), value: cl.claimNo || '' })] }) +
      K.button({ kind: 'secondary', label: t('clClaimNoSave'), act: 'clNoSave', disabled: true, hint: '' });
  }

  function sentBody(c) {
    var K = Kt(), cl = claimOf(c) || {};
    var list = Array.isArray(cl.sentAttached) && cl.sentAttached.length ? cl.sentAttached.join(', ') : t('clAttNone');
    var to = Array.isArray(cl.sentTo) ? cl.sentTo.join(', ') : text(cl.sentTo);
    var cc = Array.isArray(cl.sentCc) ? cl.sentCc.join(', ') : text(cl.sentCc);
    var already = c.result && c.result.kind === 'sent' && c.result.already
      ? '<p class="k-foot">' + esc(t('clAlreadySent', { name: c.result.byName || cl.sentByName || '', time: num(c.result.at || cl.sentAt) ? hhmm(c.result.at || cl.sentAt) : '' })) + '</p>' : '';
    return '<div class="cl-claim cl-sent" data-incident="' + esc(c.incId) + '">' +
      '<p class="cl-state">' + K.badge(t('clStateSent') + ' ' + dateWords(cl.sentAt) + (num(cl.sentAt) ? ', ' + hhmm(cl.sentAt) : '') +
        (cl.sentByName ? ' · ' + cl.sentByName : ''), 'green') + '</p>' + already +
      K.group({ head: t('clSentTo'), rows: [
        K.row({ title: t('clToAddr'), sub: to }), K.row({ title: t('clCopyTo'), sub: cc || '-' }), K.row({ title: t('clFrom'), sub: text(cl.sentFrom) || '-' }),
        K.row({ title: t('clSentBy'), sub: text(cl.sentByName) || userName(cl.sentBy, c.users) }),
        K.row({ title: t('clSubject'), sub: text(cl.sentSubject) }), K.row({ title: t('clAttached'), sub: list })
      ], foot: t('clAcceptedNote') }) +
      (cl.sentBody ? '<details class="cl-mail"><summary>' + esc(t('clWhatSent')) + '</summary><pre>' + esc(cl.sentBody) + '</pre></details>' : '') +
      '<div data-cl-region="claimno">' + claimNoHtml(c) + '</div></div>';
  }

  var HOW_WORD = { phone: 'clToldPhone', portal: 'clToldPortal', agent: 'clToldAgent' };
  function toldBody(c) {
    var K = Kt(), cl = claimOf(c) || {};
    var how = HOW_WORD[cl.toldHow] ? t(HOW_WORD[cl.toldHow]) : '';
    var rows = [K.row({ title: t('clToldBy', { name: userName(cl.toldOtherWayBy, c.users), date: dateWords(cl.toldOtherWayAt), time: num(cl.toldOtherWayAt) ? hhmm(cl.toldOtherWayAt) : '', how: how }) })];
    if (text(cl.toldRef)) rows.push(K.row({ title: t('clToldRefIs', { ref: text(cl.toldRef) }) }));
    return '<div class="cl-claim cl-told" data-incident="' + esc(c.incId) + '">' +
      '<p class="cl-state">' + K.badge(t('clStateTold') + ' ' + dateWords(cl.toldOtherWayAt), 'green') + '</p>' +
      K.group({ rows: rows }) + '<div data-cl-region="claimno">' + claimNoHtml(c) + '</div></div>';
  }

  function bodyOf(c) {
    if (c.gone) return Kt().empty({ icon: 'warning', title: t('clGone') });
    var st = Cl().stateOf(claimOf(c));
    if (st === 'sent') return sentBody(c);
    if (st === 'told') return toldBody(c);
    return draftBody(c);
  }

  /* ===== the claim sheet ==================================================================================== */

  var results = {};     // incidentId -> the last press's answer, kept across a close (v2 UI 2.5)
  var inFlight = {};    // incidentId -> true while its Send is out

  function claimSpec(args, ctx) {
    var incId = args && args.incidentId ? String(args.incidentId) : '';
    if (!ctx.can('logIncident')) return lockedSpec('claim', t('clClaimTitle', { name: '' }));
    if (!Cl()) return { name: 'claim', title: t('clClaimTitle', { name: '' }), detent: 'medium', body: Kt().empty({ icon: 'warning', title: t('frNoSheet') }) };
    var c = { incId: incId, ctx: ctx, draft: {}, pstate: 'none', preview: null, gen: 0, pgen: 0, now: ctx.now() };
    return {
      name: 'claim', title: t('clClaimTitle', { name: '' }), detent: 'large',
      body: Kt().skeleton(4), actions: [''],
      onClose: function () { closed(c); },
      onOpen: function (h) { mount(c, h); }
    };
  }

  function mount(c, h) {
    var ctx = c.ctx;
    c.h = h; c.el = h.el;
    wire(c);
    c.loading = Promise.resolve(ctx.load(['incidents', 'claims', 'buses', 'drivers', 'meta', 'users'])).then(function () {
      return load(c);
    }).then(function () {
      if (c.closed) return;
      drawAll(c);
      if (Cl().stateOf(claimOf(c)) === 'draft' && !c.gone) askPreview(c);
    }, function () {
      if (c.closed) return;
      h.update(Kt().error({ title: t('shCouldNot', [t('clClaimTitle', { name: '' })]) }));
    });
    return c.loading;
  }

  /* The records, read again: the claim and the garage row from the database (another person, or v2, may have written
     them a moment ago), the rest from the cache the frame keeps. */
  function load(c) {
    var ctx = c.ctx, C = Cl();
    return Promise.all([dbGet('incidents', c.incId), dbGet('claims', C.claimIdOf(c.incId)), dbGet('meta', 'garage')]).then(function (r) {
      var inc = r[0] || byId(ctx.rows('incidents'), c.incId), cl = r[1] || byId(ctx.rows('claims'), C.claimIdOf(c.incId));
      var g = r[2];
      if (!g) { var m = ctx.rows('meta'), i; for (i = 0; i < m.length; i++) if (m[i] && m[i].key === 'garage') g = m[i]; }
      c.inc = live(inc) ? inc : null;
      c.claim = live(cl) ? cl : null;
      // A sent or told claim outlives its incident (v2 UX 6): drawn from the claim alone.
      if (!c.inc && c.claim && C.stateOf(c.claim) !== 'draft') c.inc = { id: c.incId, driverId: c.claim.driverId, busId: c.claim.busId };
      c.gone = !c.inc;
      if (c.gone) c.inc = { id: c.incId };
      c.garage = g || null;
      c.buses = ctx.rows('buses');
      c.users = ctx.rows('users');
      var d = byId(ctx.rows('drivers'), c.inc.driverId);
      c.driver = live(d) ? d : null;
      var rs = results[c.incId];
      if (rs && rs.kind === 'sent' && !(c.claim && c.claim.sentAt)) c.sentClaim = rs.claim;
      c.result = rs || null;
      c.bus = busOf(c);
    });
  }

  function fresh(c) {
    c.now = c.ctx.now();
    c.offline = offline();
    c.canSend = c.ctx.can('sendClaim');
    c.sending = !!inFlight[c.incId];
    c.result = results[c.incId] || null;
  }

  function q(c, sel) { return c.el && c.el.querySelector ? c.el.querySelector(sel) : null; }

  function setActions(c, html) {
    var a = q(c, '.k-sheet-act');
    if (!a) return;
    a.innerHTML = html;
    a.style.display = html ? '' : 'none';
  }

  function drawAll(c) {
    if (c.closed || c.dead) return;
    fresh(c);
    c.h.update(bodyOf(c));
    var ttl = q(c, '.k-sheet-title');
    if (ttl && !c.gone) ttl.textContent = titleOf(c);
    var draft = !c.gone && Cl().stateOf(claimOf(c)) === 'draft';
    setActions(c, draft ? actionsInner(c) : '');
  }

  // The parts that follow a change, drawn again in place: the boxes being typed in are never redrawn.
  var PARTS = { state: stateHtml, stop: stopHtml, to: toHtml, att: attHtml, mail: mailHtml, claimno: claimNoHtml };
  function repaint(c, names) {
    if (c.closed || c.dead) return;
    fresh(c);
    for (var i = 0; i < names.length; i++) {
      if (names[i] === 'send') {
        if (Cl().stateOf(claimOf(c)) === 'draft' && !c.gone) setActions(c, actionsInner(c));
        continue;
      }
      var el = q(c, '[data-cl-region="' + names[i] + '"]');
      if (el && PARTS[names[i]]) el.innerHTML = PARTS[names[i]](c);
    }
  }

  function stopTimers(c) {
    clearTimeout(c.keepTimer); clearTimeout(c.askTimer); clearTimeout(c.checkTimer);
    c.keepTimer = c.askTimer = c.checkTimer = null;
  }

  function closed(c) {
    if (c.keepTimer) { clearTimeout(c.keepTimer); c.keepTimer = null; c.pending = keepNow(c); }
    stopTimers(c);
    if (c.observer) { try { c.observer.disconnect(); } catch (e) { /* gone with the sheet */ } }
    c.closed = true;
    // The sheet that took this one's place has closed (see the header): the claim comes back with what was fixed.
    if (c.dead && c.reopen) {
      Promise.resolve(c.pending).then(function () { c.ctx.open('claim', { incidentId: c.incId }); });
    }
  }

  /* ---------- the draft, kept as it is typed ----------------------------------------------------------------- */

  // The stored claim's draft fields, then what was touched here: what Send and the preview carry (contract 4.1).
  function draftNow(c) {
    var out = {}, keys = ['busId', 'accidentAt', 'place', 'note', 'photos', 'attach'], i;
    for (i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (has(c.draft, k)) out[k] = c.draft[k];
      else if (c.claim && has(c.claim, k)) out[k] = c.claim[k];
    }
    return out;
  }

  // The draft has moved: the preview held is of another draft until the next one answers, so Send is off meanwhile.
  function edited(c) {
    var was = (c.pgen || 0) === (c.gen || 0);
    c.gen = (c.gen || 0) + 1;
    if (was) repaint(c, ['send']);
  }

  function keepSoon(c) {
    clearTimeout(c.keepTimer);
    edited(c);
    c.keepTimer = setTimeout(function () { c.keepTimer = null; keepNow(c); }, KEEP_MS);
  }

  function keepNow(c) {
    var D = db(), C = Cl();
    if (!D || typeof D.put !== 'function' || !Object.keys(c.draft).length) return Promise.resolve(null);
    var u = c.ctx.user || {};
    return dbGet('claims', C.claimIdOf(c.incId)).then(function (stored) {
      var base = live(stored) ? stored : null;
      if (base && C.stateOf(base) !== 'draft') return null;           // sent or told meanwhile: nothing to keep
      var rec = base ? copy(base) : { id: C.claimIdOf(c.incId), incidentId: c.incId, driverId: (c.inc && c.inc.driverId) || null };
      var k;
      for (k in c.draft) if (has(c.draft, k)) rec[k] = c.draft[k];
      var now = c.ctx.now();
      rec.updatedAt = now;
      if (!base) { rec.createdAt = now; rec._createdBy = u.id || null; }
      return Promise.resolve(D.put('claims', rec)).then(function () {
        c.claim = rec; c.keptAt = now;
        if (!c.closed) { repaint(c, ['state']); askSoon(c); }
        return rec;
      });
    }).then(null, function () { return null; });
  }

  /* ---------- the server's preview --------------------------------------------------------------------------- */

  function askSoon(c) { edited(c); clearTimeout(c.askTimer); c.askTimer = setTimeout(function () { askPreview(c); }, ASK_MS); }

  function askPreview(c) {
    var S = root.Sync;
    if (c.closed || c.dead || Cl().stateOf(claimOf(c)) !== 'draft') return;
    if (offline() || !S || typeof S.claimPreview !== 'function') { c.pstate = 'offline'; repaint(c, ['mail', 'send']); return; }
    var seq = c.askSeq = (c.askSeq || 0) + 1, gen = c.gen || 0;
    if (c.pstate !== 'ok') c.pstate = 'asking';
    repaint(c, ['send']);
    clearTimeout(c.checkTimer);
    c.checkTimer = setTimeout(function () { if (c.pstate === 'asking') { c.pstate = 'slow'; repaint(c, ['mail', 'send']); } }, CHECK_MS);
    Promise.resolve(S.claimPreview(c.incId, draftNow(c))).then(null, function () { return { ok: false, code: 'no_answer' }; }).then(function (res) {
      if (c.closed || seq !== c.askSeq) return;
      clearTimeout(c.checkTimer);
      res = res || {};
      if (res.ok) {
        c.preview = res; c.pstate = 'ok'; c.pgen = gen;
        if (res.state && res.state !== 'draft') { refresh(c); return; }
        if (res.wentNotRecorded) {
          results[c.incId] = { kind: 'went', address: text(res.wentNotRecorded.to), at: res.wentNotRecorded.at };
          drawAll(c);
          return;
        }
        // The server has not yet got a link or a paper this phone holds: asked again shortly, a few times.
        var local = stoppersOf(c).map(function (s) { return s.code; });
        var behind = (res.stoppers || []).some(function (s) { return s.code !== 'too_many_photos' && local.indexOf(s.code) < 0; });
        if (behind && (c.retries = (c.retries || 0) + 1) <= 5) c.askTimer = setTimeout(function () { askPreview(c); }, POLL_MS);
      } else if (res.code === 'incident_gone') {
        c.gone = true; drawAll(c); return;
      } else {
        c.pstate = res.code === 'no_answer' ? 'slow' : 'failed';
      }
      repaint(c, ['stop', 'att', 'mail', 'send']);
    });
  }

  function refresh(c) {
    if (c.closed || c.dead) return Promise.resolve();
    return load(c).then(function () {
      if (c.closed || c.dead) return;
      drawAll(c);
      if (Cl().stateOf(claimOf(c)) === 'draft' && !c.gone) askSoon(c);
    });
  }

  /* ---------- Send ------------------------------------------------------------------------------------------- */

  function press(c) {
    var S = root.Sync;
    fresh(c);
    if (inFlight[c.incId] || c.gone) return;
    if (c.result && c.result.kind === 'went') return;          // the mail went: nothing here sends it again
    if (whyNot(c)) { repaint(c, ['send']); return; }           // the kit says why on a disabled tap; this is the floor
    if (!S || typeof S.claimSend !== 'function') return;
    var ins = insurerOf(c), incId = c.incId, gen = c.gen || 0, digest = c.preview && c.preview.digest;
    delete results[incId];
    inFlight[incId] = true;
    repaint(c, ['send']);
    var go = function () {
      return Promise.resolve(S.claimSend(incId, draftNow(c), digest)).then(function (res) { answered(c, res || {}, ins, gen); },
        function () { answered(c, { ok: false, code: 'no_answer' }, ins, gen); });
    };
    // A change still waiting to be kept is kept first, so the server holds what the person saw.
    if (c.keepTimer) { clearTimeout(c.keepTimer); c.keepTimer = null; keepNow(c).then(go, go); } else go();
  }

  function answered(c, res, ins, gen) {
    var incId = c.incId;
    delete inFlight[incId];
    if (res.ok && res.sent) {
      results[incId] = { kind: 'sent', claim: res.claim, already: !!res.already, byName: res.sentByName, at: res.sentAt };
      c.sentClaim = res.claim || null;
      // Not DB.put: that would mark it this phone's write and push it back (contract 2.2). The pull brings it.
      kick();
      if (res.already) Kt().toast(t('clAlreadySent', { name: res.sentByName || '', time: num(res.sentAt) ? hhmm(res.sentAt) : '' }));
      else Kt().toast(t('clSentToast', { insurer: ins ? text(ins.name) : '' }));
      drawAll(c);
      return;
    }
    var code = res.code;
    if (code === 'incident_gone') { delete results[incId]; c.gone = true; drawAll(c); return; }
    if (code === 'told_other_way') { delete results[incId]; refresh(c); return; }
    if (code === 'no_answer') results[incId] = { kind: 'noanswer' };
    else if (code === 'sent_not_recorded') {
      results[incId] = { kind: 'went', address: res.address || (ins ? text(ins.email) : ''), at: res.sentAt };
      Kt().toast(failWords(res));
      drawAll(c);
      return;
    } else if (code === 'preview_changed') {
      results[incId] = { kind: 'changed' };
      if (res.preview) { c.preview = res.preview; c.pstate = 'ok'; if (gen === (c.gen || 0)) c.pgen = gen; }
    } else {
      results[incId] = { kind: 'fail', code: code, words: failWords(res),
                         tooBig: code === 'too_large' ? { limitMb: res.limitMb, items: res.items || [] } : null };
      Kt().toast(results[incId].words);
    }
    repaint(c, ['stop', 'att', 'mail', 'send']);
  }

  /* ---------- the insurer chosen for this policy (UI 2 part 3) ----------------------------------------------- */

  function linkInsurer(c, insurerId) {
    var policy = policyOf(c), C = Cl();
    if (!policy || !insurerId || offline()) return;
    c.linkState = 'saving'; repaint(c, ['to']);
    dbGet('meta', 'garage').then(function (g0) {
      if (g0 && g0._redacted) throw new Error('a copy without its money fields');
      var g = g0 ? copy(g0) : { key: 'garage' };
      g.key = 'garage';
      var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
      links[C.policyKey(policy)] = insurerId;
      g.policyInsurer = links;
      return c.ctx.write('meta', g).then(function () { return g; });
    }).then(function (g) {
      c.garage = g; c.linkState = 'kept'; c.insChange = false; c.retries = 0;
      kick();
      repaint(c, ['to', 'stop', 'send', 'state']); askSoon(c);
    }, function () {
      c.linkState = null; repaint(c, ['to']);
      Kt().toast(t('clSaveFailed'));
    });
  }

  /* ---------- a damage photo added on the claim: the bus papers' path (busadmin.js), sent at once -------------- */

  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file);
      var img = new root.Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var cv = root.document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k));
        cv.height = Math.max(1, Math.round(img.height * k));
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        root.URL.revokeObjectURL(url);
        res(cv.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  function addPhoto(c, file) {
    var S = root.Sync;
    if (!file) return Promise.resolve();
    c.uploading = (c.uploading || 0) + 1; c.photoFailed = false;
    repaint(c, ['stop', 'send']);
    return Promise.resolve(api._shrink(file, 900)).then(function (data) {
      if (!data) return '';
      return Promise.resolve(S && typeof S.uploadPhoto === 'function' ? S.uploadPhoto(data) : '').then(null, function () { return ''; });
    }).then(function (url) {
      c.uploading = Math.max(0, (c.uploading || 0) - 1);
      if (url && /^https?:|^\/uploads\//.test(String(url))) {
        var list = (fieldsOf(c).photos || []).slice();
        if (Cl().incidentPhotos(c.inc).length + list.length < MAX_DAMAGE) {
          list.push(String(url));
          c.draft.photos = list;
          clearTimeout(c.keepTimer); c.keepTimer = null;
          edited(c);
          keepNow(c);
        }
      } else c.photoFailed = true;
      repaint(c, ['stop', 'att', 'send']);
    });
  }

  /* ---------- leaving the claim for another sheet, and coming back --------------------------------------------- */

  function sheetsOpen() {
    var d = root.document;
    return d && d.querySelectorAll ? d.querySelectorAll('.k-layer.k-sheet').length : 1;
  }
  /* Before a sheet is opened over the claim: what is typed is kept now, and whether the new sheet will take this one's
     place (the kit's limit of two) is noted, so the claim is opened again when it closes. */
  function leave(c, name) {
    if (c.keepTimer) { clearTimeout(c.keepTimer); c.keepTimer = null; c.pending = keepNow(c); }
    c.child = name;
    if (sheetsOpen() >= 2) { c.dead = true; c.reopen = true; stopTimers(c); }
  }

  function wire(c) {
    var K = Kt(), el = c.el, ctx = c.ctx;
    if (!el || !el.addEventListener) return;

    // The sheet over this one closed: the kit takes `inert` off this one. Drawn again with what was fixed there.
    if (typeof root.MutationObserver === 'function') {
      c.observer = new root.MutationObserver(function () {
        if (c.child && !c.dead && !c.closed && !el.hasAttribute('inert')) { c.child = null; refresh(c); }
      });
      c.observer.observe(el, { attributes: true, attributeFilter: ['inert'] });
    }

    el.addEventListener('input', function (ev) {
      var tg = ev && ev.target;
      if (c.dead || c.closed || !tg) return;
      var id = tg.id;
      if (id === 'cl-claimno') { claimNoButton(c); return; }
      if (id === 'cl-place') c.draft.place = String(tg.value || '').slice(0, PLACE_MAX);
      else if (id === 'cl-note') c.draft.note = String(tg.value || '').slice(0, NOTE_MAX);
      else if (id === 'cl-date' || id === 'cl-time') {
        var d = q(c, '#cl-date'), tm = q(c, '#cl-time');
        c.date = d ? d.value : c.date; c.time = tm ? tm.value : c.time;
        var at = fromBoxes(c.date, c.time);
        if (at === null) return;                   // an emptied box is put back when it is left
        c.draft.accidentAt = at;
        repaint(c, ['state', 'stop', 'send']);
      } else return;
      keepSoon(c);
    });

    // Both boxes always hold a value: an emptied one gets the incident's back (v2 UI 2.1 part 5).
    el.addEventListener('focusout', function (ev) {
      var tg = ev && ev.target;
      if (c.dead || c.closed || !tg || (tg.id !== 'cl-date' && tg.id !== 'cl-time') || String(tg.value || '') !== '') return;
      var at = c.inc && num(c.inc.at) ? c.inc.at : null;
      if (at === null) return;
      tg.value = tg.id === 'cl-date' ? ymd(at) : hhmm(at);
      if (tg.id === 'cl-date') c.date = tg.value; else c.time = tg.value;
      var v = fromBoxes(c.date, c.time);
      if (v !== null) { c.draft.accidentAt = v; repaint(c, ['state', 'stop', 'send']); keepSoon(c); }
    });

    el.addEventListener('change', function (ev) {
      var tg = ev && ev.target;
      if (c.dead || c.closed || !tg || !tg.getAttribute) return;
      var key = tg.getAttribute('data-cl-tick');
      if (key) {
        var ticks = copy(fieldsOf(c).attach);
        ticks[key] = !!tg.checked;
        c.draft.attach = ticks;
        // a licence ticked now is the first moment its picture may load
        repaint(c, key === 'licFront' || key === 'licBack' ? ['att', 'stop', 'send'] : ['stop', 'send']);
        keepSoon(c);
        return;
      }
      if (tg.id === 'cl-ins') { linkInsurer(c, tg.value); return; }
      if (tg.id === 'cl-photo') {
        // the screen under the sheet must not take this photo as its own
        if (ev.stopPropagation) ev.stopPropagation();
        var f = tg.files && tg.files[0];
        try { tg.value = ''; } catch (e) { /* the next choice still fires */ }
        addPhoto(c, f);
      }
    });

    K.on(el, 'clSend', function () { if (!c.dead) press(c); });
    K.on(el, 'clAskAgain', function () { if (!c.dead && !c.closed) askPreview(c); });
    K.on(el, 'clTold', function (b) {
      if (c.dead || inFlight[c.incId]) return;
      leave(c, 'claimTold');
      ctx.open('claimTold', { incidentId: c.incId }, b);
    });
    K.on(el, 'clChange', function () { if (!c.dead) { c.insChange = true; c.linkState = null; repaint(c, ['to']); } });
    K.on(el, 'clFixPaper', function (b) {
      if (c.dead || !c.bus) return;
      leave(c, 'busPaper');
      // busadmin.js reads the paper's kind by its key (PAPERS, 'insurance'), not by the stored type 'Insurance'
      ctx.open('busPaper', { busId: c.bus.id, kind: 'insurance' }, b);
    });
    K.on(el, 'clAddInsurer', function (b) {
      if (c.dead) return;
      leave(c, 'insurer');
      ctx.open('insurer', { forPolicy: policyOf(c), back: c.incId }, b);
    });
    K.on(el, 'clOpenInsurer', function (b) {
      if (c.dead) return;
      leave(c, 'insurer');
      ctx.open('insurer', { id: String(b.args), back: c.incId }, b);
    });
    K.on(el, 'clFixBus', function () {
      if (c.dead) return;
      var items = (c.buses || []).filter(live).map(function (b) { return { id: b.id, title: text(b.regNo) || String(b.id) }; });
      leave(c, 'picker');
      Promise.resolve(K.picker({ title: t('clFixBus'), search: true, items: items })).then(function (it) {
        if (!it) return;
        // the pick is the draft's; the incident is left as it was written (UI 2 part 2)
        c.draft.busId = String(it.id);
        clearTimeout(c.keepTimer); c.keepTimer = null;
        c.pending = keepNow(c);
        if (!c.dead) { c.child = null; c.bus = busOf(c); drawAll(c); askSoon(c); }
      });
    });
    K.on(el, 'clNoChange', function () { if (!c.dead) { c.claimNoEdit = true; repaint(c, ['claimno']); } });
    K.on(el, 'clNoSave', function (b) { if (!c.dead) saveClaimNo(c, b); });
  }

  function claimNoButton(c) {
    var box = q(c, '#cl-claimno'), b = q(c, '[data-act="clNoSave"]');
    if (!box || !b) return;
    var v = text(box.value), was = text((claimOf(c) || {}).claimNo);
    b.setAttribute('aria-disabled', !v || v === was ? 'true' : 'false');
  }

  // The insurer's own claim number, written once the insurer has been told (v2 UI 3.2).
  function saveClaimNo(c, b) {
    var box = q(c, '#cl-claimno'), v = text(box && box.value).slice(0, CLAIM_NO_MAX), C = Cl(), u = c.ctx.user || {};
    if (!v || c.savingNo) return;
    c.savingNo = true;
    dbGet('claims', C.claimIdOf(c.incId)).then(function (stored) {
      var base = stored || claimOf(c);
      if (!base || C.stateOf(base) === 'draft') throw new Error('a claim number is written once the insurer has been told');
      var rec = copy(base), now = c.ctx.now();
      rec.claimNo = v; rec.claimNoBy = u.id || null; rec.claimNoAt = now; rec.updatedAt = now;
      return c.ctx.write('claims', rec).then(function () { return rec; });
    }).then(function (rec) {
      c.savingNo = false;
      c.claim = rec; if (c.sentClaim) c.sentClaim = rec; c.claimNoEdit = false;
      repaint(c, ['claimno']);
      Kt().toast(t('clClaimNoSaved'));
    }, function () {
      c.savingNo = false;
      Kt().toast(t('clSaveFailed'));
    });
    void b;
  }

  /* ===== "Told the insurer another way" (v2 UI 3.1) ========================================================== */

  function toldNeed(v, now) {
    if (!HOW_WORD[v.how]) return t('clToldNeedHow');
    if (v.at === null || v.at > now + FUTURE_MS) return t('clToldFuture');
    return null;
  }

  function toldSpec(args, ctx) {
    var incId = args && args.incidentId ? String(args.incidentId) : '';
    if (!ctx.can('logIncident')) return lockedSpec('claimTold', t('clToldBtn'));
    var K = Kt(), now = ctx.now();
    var body = '<p class="k-foot">' + esc(t('clToldWhy')) + '</p>' +
      '<div class="k-section"><h2 class="k-section-t">' + esc(t('clToldHow')) + '</h2></div>' +
      K.chips({ id: 'clHow', on: null, items: [{ id: 'phone', label: t('clToldPhone') }, { id: 'portal', label: t('clToldPortal') }, { id: 'agent', label: t('clToldAgent') }] }) +
      K.group({ rows: [K.field({ id: 'cl-ref', label: t('clToldRef'), stack: true, maxlength: REF_MAX, placeholder: t('clToldRefPh') })] }) +
      K.group({ head: t('clToldWhen'), rows: ['<div class="cl-when">' +
        K.field({ id: 'cl-tdate', type: 'date', label: t('clDate'), stack: true, value: ymd(now) }) +
        K.field({ id: 'cl-ttime', type: 'time', label: t('clTime'), stack: true, value: hhmm(now) }) + '</div>'] });
    return {
      name: 'claimTold', title: t('clToldBtn'), detent: 'medium', body: body,
      actions: [K.button({ label: t('clToldSave'), act: 'clToldSave', disabled: true, hint: t('clToldNeedHow') })],
      onOpen: function (h) { wireTold(h, ctx, incId); }
    };
  }

  function wireTold(h, ctx, incId) {
    var K = Kt(), el = h.el, C = Cl(), how = '', busy = false;
    function val(id) { var i = el.querySelector('#' + id); return i ? String(i.value || '') : ''; }
    function vals() { return { how: how, ref: val('cl-ref'), at: fromBoxes(val('cl-tdate'), val('cl-ttime')) }; }
    function paint() {
      var b = el.querySelector('[data-act="clToldSave"]'), hint = el.querySelector('.k-sheet-act .k-hint');
      var need = toldNeed(vals(), ctx.now());
      if (b) b.setAttribute('aria-disabled', need || busy ? 'true' : 'false');
      if (hint) hint.textContent = busy ? '' : (need || '');
    }
    el.addEventListener('input', paint);
    K.on(el, 'clHow', function (b) { how = String(b.args); paint(); });
    K.on(el, 'clToldSave', function () {
      var v = vals();
      if (busy || toldNeed(v, ctx.now()) || !C) return;
      busy = true; paint();
      var u = ctx.user || {};
      Promise.all([dbGet('claims', C.claimIdOf(incId)), dbGet('incidents', incId)]).then(function (r) {
        var base = live(r[0]) ? r[0] : null, inc = r[1];
        if (base && C.stateOf(base) !== 'draft') return base;
        var rec = base ? copy(base) : { id: C.claimIdOf(incId), incidentId: incId, driverId: (inc && inc.driverId) || null };
        var now = ctx.now();
        rec.toldOtherWayAt = v.at; rec.toldHow = v.how; rec.toldRef = text(v.ref).slice(0, REF_MAX); rec.toldOtherWayBy = u.id || null;
        // the resolved bus goes with it, so a told claim whose incident is gone still names its bus (contract 6.5)
        rec.busId = C.resolve(inc, base, null).busId;
        rec.updatedAt = now;
        if (!base) rec.createdAt = now;
        return ctx.write('claims', rec);
      }).then(function () {
        Kt().toast(t('clToldSaved'));
        h.close();
      }, function () {
        busy = false; paint();
        Kt().toast(t('clSaveFailed'));
      });
    });
    paint();
  }

  /* ===== one insurer (UI 5; v2 UI 5.3) ======================================================================== */

  function mintId() { return 'ins-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function insurerVals(el) {
    function v(id) { var i = el.querySelector('#' + id); return i ? String(i.value == null ? '' : i.value) : ''; }
    return { name: v('cl-iname'), email: v('cl-imail'), cc: v('cl-icc'), hours: v('cl-ihours') };
  }

  function insurerBody(ins, isNew, off) {
    var K = Kt();
    var fields = K.group({ rows: [
      K.field({ id: 'cl-iname', label: t('clInsName'), stack: true, maxlength: 120, placeholder: t('clInsNamePh'), value: text(ins.name) }),
      K.field({ id: 'cl-imail', label: t('clInsMail'), stack: true, type: 'email', inputmode: 'email', value: text(ins.email) }),
      K.field({ id: 'cl-icc', label: t('clInsCc'), stack: true, inputmode: 'email', value: Array.isArray(ins.cc) ? ins.cc.join(', ') : '' }),
      K.field({ id: 'cl-ihours', label: t('clInsHours'), stack: true, inputmode: 'numeric', placeholder: '48', value: num(ins.hours) ? String(ins.hours) : '' })
    ], foot: t('clInsCcHint') + ' ' + t('clInsHoursHint') });
    // The kit's field takes no disabled option: offline, the whole form is a disabled fieldset.
    return (off ? '<fieldset class="cl-off" disabled>' + fields + '</fieldset><p class="k-foot">' + esc(t('clNeedsNet')) + '</p>' : fields) +
      '<p class="sh-err" id="cl-ierr" role="alert" hidden></p>' +
      (isNew || off ? '' : '<div class="sh-gap"></div>' + K.group({ rows: [K.row({ act: 'clInsRemove', title: { html: '<span class="k-tone-red">' + esc(t('clInsRemove')) + '</span>' } })] }));
  }

  function insurerSpec(args, ctx) {
    args = args || {};
    if (!ctx.can('garageSetup')) return lockedSpec('insurer', t('clIns'));
    var C = Cl();
    if (!C) return { name: 'insurer', title: t('clIns'), detent: 'medium', body: Kt().empty({ icon: 'warning', title: t('frNoSheet') }) };
    var off = offline(), g = null, m = ctx.rows('meta'), i;
    for (i = 0; i < m.length; i++) if (m[i] && m[i].key === 'garage') g = m[i];
    var list = C.insurersOf(g), ins = null;
    for (i = 0; i < list.length; i++) if (list[i].id === args.id) ins = list[i];
    var isNew = !ins;
    // the id is minted as the sheet opens (contract 4.3), so two presses of Save are one insurer
    if (!ins) ins = { id: mintId(), name: '', email: '', cc: [], hours: null };
    return {
      name: 'insurer', title: isNew ? t('clInsAdd') : text(ins.name), detent: 'medium',
      body: insurerBody(ins, isNew, off),
      actions: off ? undefined : [Kt().button({ label: t('clInsSave'), act: 'clInsSave', disabled: true, hint: '' })],
      onOpen: function (h) { if (!off) wireInsurer(h, ctx, ins, isNew, list, args); }
    };
  }

  function wireInsurer(h, ctx, ins, isNew, list, args) {
    var K = Kt(), C = Cl(), el = h.el, busy = false;
    function paint() {
      var p = C.insurerProblem(insurerVals(el), list, ins.id);
      var b = el.querySelector('[data-act="clInsSave"]'), hint = el.querySelector('.k-sheet-act .k-hint');
      if (b) b.setAttribute('aria-disabled', p || busy ? 'true' : 'false');
      if (hint) hint.textContent = busy || !p ? '' : t('cl' + p.word.slice(2), { mail: p.arg || '' });
      return p;
    }
    // The garage row read again, only the insurers part (and a link) changed, written back whole (v2 UI 5.3).
    function writeGarage(change) {
      return dbGet('meta', 'garage').then(function (g0) {
        if (g0 && g0._redacted) throw new Error('a copy without its money fields');
        var g = g0 ? copy(g0) : { key: 'garage' };
        g.key = 'garage';
        change(g);
        return ctx.write('meta', g);
      });
    }
    el.addEventListener('input', paint);
    K.on(el, 'clInsSave', function () {
      if (busy || paint()) return;
      var rec = C.insurerRecord(ins, insurerVals(el));
      busy = true; paint();
      writeGarage(function (g) {
        var cur = C.insurersOf(g), out = [], at = -1, j;
        for (j = 0; j < cur.length; j++) { if (cur[j].id === rec.id) at = out.length; else out.push(cur[j]); }
        if (at >= 0) out.splice(at, 0, rec); else out.push(rec);
        g.insurers = out;
        // opened from a claim's "No insurers": the new insurer is that policy's, unless one was linked meanwhile
        if (isNew && text(args.forPolicy)) {
          var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
          if (!links[C.policyKey(args.forPolicy)]) links[C.policyKey(args.forPolicy)] = rec.id;
          g.policyInsurer = links;
        }
      }).then(function () {
        kick();
        K.toast(t('clInsSaved'));
        h.close();
      }, function () {
        busy = false; paint();
        K.toast(t('clInsNotSaved'));
      });
    });
    K.on(el, 'clInsRemove', function () {
      if (busy) return;
      var g = null, m = ctx.rows('meta'), n = 0, k, j;
      for (j = 0; j < m.length; j++) if (m[j] && m[j].key === 'garage') g = m[j];
      var links = (g && g.policyInsurer) || {};
      for (k in links) if (has(links, k) && links[k] === ins.id) n++;
      var ask = n ? (n === 1 ? t('clInsRemoveAsk1', { name: text(ins.name) }) : t('clInsRemoveAskN', { name: text(ins.name), n: n }))
        : t('clInsRemoveAskNone', { name: text(ins.name) });
      K.dialog({ title: ask, ok: t('clInsRemoveYes'), cancel: t('cancel'), danger: true }).then(function (yes) {
        if (!yes) return null;
        busy = true; paint();
        // the links are left as they are: a link to a removed insurer reads as no link (contract 4.3)
        return writeGarage(function (g2) { g2.insurers = C.insurersOf(g2).filter(function (x) { return x.id !== ins.id; }); }).then(function () {
          kick();
          K.toast(t('clInsRemoved'));
          h.close();
        });
      }).then(null, function () { busy = false; paint(); K.toast(t('clInsNotSaved')); });
    });
    paint();
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('claim', claimSpec, { sendClaim: { id: 'claim-send', where: 'sheet:claim' } });
    App.defineSheet('claimTold', toldSpec);
    App.defineSheet('insurer', insurerSpec);
  }

  var api = {
    WORDS: WORDS, hoursWords: hoursWords, inboxItems: inboxItems, untoldFor: untoldFor,
    // for the suite: the words of a code, and the gate on Send
    stopWords: stopWords, failWords: failWords, whyNot: whyNot,
    _shrink: shrink,
    _reset: function () { results = {}; inFlight = {}; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
