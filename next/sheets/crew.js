/* Saathi Next -- crew records: people, documents, notes, incidents, names to confirm. Plain script, ES5; global NextCrew. Styles: next/sheets/crew.css (prefix cr-). Words: prefix cr.
 * Owned by slice S2 of saathi-next-gaps (docs/v2/plan/saathi-next-gaps-ui.md section 5). Test: test_next_s2.js.
 *
 * WHAT IS HERE. Eleven sheets and a handful of slot entries, all drawn through the seams in next/app.js:
 *   crewAdd (+ crewDup)  crewEdit  crewDoc  crewLeft  coachNote  crewNote  incident  rvNames
 *   crewArchive, crewBack   a slot row that opens no sheet of its own: it asks a Kit.dialog and writes. They are
 *                           sheets by name only so that a slot row (which opens a sheet by name) can reach them.
 * and the slot rows: peopleTool (+), peopleTop (Names to confirm), personNotes, personActions. The reviews cards
 * ask NextCrew.reviewButtons(ctx, review) for their button row (the reviewActions hook; it is buttons, not rows).
 *
 * WHERE THE RULES COME FROM. v2/screens/people.js and v2/screens/reviews.js are the oracle; the logic is ported from
 * them, the look is the kit's. The three that carry a business rule and are easy to lose in a port:
 *   - RULE 1, per record. Documents (and the fields behind them) are for manageDrivers, or for the person's own record.
 *   - RULE 2. A note is never written about the reader's own crew record, and a saved note has no edit and no delete.
 *   - Salary is behind `money` (v2 SALARY_GATE). Owner decision pending on whether pay is a people matter; until
 *     then it is one constant, SALARY_CAP, and one place that reads it.
 *
 * WHAT THE COACHING NOTE ALLOWS. v2 has no edit on it (people.js: only peCoachOk and peCoachSkip, `decide`), so the
 * three blocks here are read-only text and the two buttons send it as written or skip the week (UI D13).
 *
 * EVERY WRITE is the record read again from IndexedDB just before the put (whole-record last-write-wins, so a copy
 * from when the sheet opened would erase another phone's change), copied key by key with only the drawn fields changed.
 * The pure halves of the writes are exported on NextCrew for the node test. */
var NextCrew = (function (root) {
  'use strict';

  /* Salary is read by one gate. If the owner answers "pay is a people matter" this becomes 'manageDrivers'. */
  var SALARY_CAP = 'money';

  /* How many emergency contacts and references the edit sheet draws. The UI doc asks for 3 and 2, but a field the
     server does not redact goes to every login that reads `drivers` (v2_perms.FIELD_REDACT lists only emgName,
     emgPhone, emgRelation, refName, refPhone). Until the server lists the second and third contact fields the sheet draws one of each;
     raising these two numbers is the whole change once it does. */
  var CONTACTS = { emg: 1, ref: 1 };

  var DAY = 86400000;
  var INC_PHOTOS = 6;          /* spec 4.15: up to six photos on an incident */
  var CAP = 200;

  var DOCS = [
    { key: 'license', word: 'crDocLicence', num: true, exp: true },
    { key: 'aadhaar', word: 'crDocAadhaar', num: true, exp: false },
    { key: 'photo', word: 'crDocPhoto', num: false, exp: false },
    { key: 'pan', word: 'crDocPan', num: true, exp: false },
    { key: 'police', word: 'crDocPolice', num: false, exp: true },
    { key: 'medical', word: 'crDocMedical', num: false, exp: true }
  ];
  /* Record keys are v1's, and so are the incident keys (v2 people.js INCIDENT). */
  var NOTE_KINDS = [['talked', 'crKTalked'], ['warned', 'crKWarned'], ['praised', 'crKPraised'], ['other', 'crKOther']];
  var INC_KINDS = [['scratch', 'crIScratch'], ['dent', 'crIDent'], ['harsh-brake', 'crIHarsh'], ['overspeed', 'crIOverspeed'],
    ['late', 'crILate'], ['cleanliness', 'crIClean'], ['accident', 'crIAccident'], ['other', 'crIOther']];
  var REASONS = [['left', 'crRLeft'], ['dismissed', 'crRDismissed'], ['retired', 'crRRetired'], ['other', 'crROther']];
  var REASON_EN = { left: 'Left', dismissed: 'Dismissed', retired: 'Retired', other: 'Other' };   // English, for the CSV, as v1 writes it
  var BACK = [['yes', 'crYes1'], ['maybe', 'crMaybe'], ['no', 'crNo']];
  var BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

  /* ===== words ============================================================================================== */

  if (typeof W !== 'undefined') {
    W.register({
      crNew: { en: 'New person', hi: 'नया व्यक्ति' },
      crAddPerson: { en: 'Add a person', hi: 'व्यक्ति जोड़ें' },
      crName: { en: 'Name', hi: 'नाम' },
      crDriver: { en: 'Driver', hi: 'ड्राइवर' },
      crConductor: { en: 'Conductor', hi: 'कंडक्टर' },
      crPhone: { en: 'Phone', hi: 'फ़ोन' },
      crLicence: { en: 'Licence', hi: 'लाइसेंस' },
      crLicNo: { en: 'Licence number', hi: 'लाइसेंस नंबर' },
      crLicExp: { en: 'Licence expiry', hi: 'लाइसेंस की समाप्ति' },
      crAadhaar: { en: 'Aadhaar', hi: 'आधार' },
      crAadhaarNo: { en: 'Aadhaar number', hi: 'आधार नंबर' },
      crBus: { en: 'Bus', hi: 'बस' },
      crBusSeat: { en: 'Bus and seat', hi: 'बस और सीट' },
      crChoose: { en: 'Choose', hi: 'चुनें' },
      crSeat: { en: 'Seat', hi: 'सीट' },
      crSeatD1: { en: 'Driver 1', hi: 'ड्राइवर 1' },
      crSeatD2: { en: 'Driver 2', hi: 'ड्राइवर 2' },
      crEmpty: { en: 'Empty', hi: 'खाली' },
      crSeatTaken: { en: '{0} on {1} is {2}\'s now', hi: '{1} पर {0} अभी {2} की है' },
      crSeatOff: { en: '{0} comes off this seat.', hi: '{0} इस सीट से हटेंगे।' },
      crPutThere: { en: 'Put {0} there', hi: '{0} को वहाँ लगाएँ' },
      crThisPerson: { en: 'this person', hi: 'इन्हें' },
      crPhoto: { en: 'Photo of the person', hi: 'व्यक्ति की फ़ोटो' },
      crEmerg: { en: 'Emergency contact', hi: 'आपात संपर्क' },
      crEmergN: { en: 'Emergency contact {0}', hi: 'आपात संपर्क {0}' },
      crRelation: { en: 'Relation', hi: 'रिश्ता' },
      crRelPh: { en: 'Brother', hi: 'भाई' },
      crRef: { en: 'Reference', hi: 'जान-पहचान वाला' },
      crRefN: { en: 'Reference {0}', hi: 'जान-पहचान वाला {0}' },
      crAddSave: { en: 'Add the person', hi: 'व्यक्ति जोड़ें' },
      crNeedName: { en: 'Type the name', hi: 'नाम लिखें' },
      crNeedLic: { en: 'Type the licence number', hi: 'लाइसेंस नंबर लिखें' },
      crPhone10: { en: 'The phone number has 10 digits', hi: 'फ़ोन नंबर 10 अंकों का होता है' },
      crAadhaar12: { en: 'The Aadhaar number has 12 digits', hi: 'आधार नंबर 12 अंकों का होता है' },
      crDupT: { en: 'Already in the crew bank', hi: 'पहले से क्रू में है' },
      crOpen: { en: 'Open {0}', hi: '{0} खोलें' },
      crBringBackN: { en: 'Bring back {0}', hi: '{0} को वापस लाएँ' },
      crAddNew: { en: 'Add as a new person', hi: 'नए व्यक्ति के रूप में जोड़ें' },
      crLeftTag: { en: 'Left', hi: 'छोड़ गए' },
      crArchivedTag: { en: 'Archived', hi: 'आर्काइव' },
      crAdded: { en: '{0} added', hi: '{0} जुड़ गए' },
      crEdit: { en: 'Edit details', hi: 'ब्योरा बदलें' },
      crSaveDetails: { en: 'Save the details', hi: 'ब्योरा सहेजें' },
      crSaved: { en: 'Details saved', hi: 'ब्योरा सहेजा गया' },
      crFullName: { en: 'Full name', hi: 'पूरा नाम' },
      crAlt: { en: 'Alternate phone', hi: 'दूसरा फ़ोन' },
      crJoined: { en: 'Joining date', hi: 'जुड़ने की तारीख' },
      crDob: { en: 'Date of birth', hi: 'जन्म तारीख' },
      crAddress: { en: 'Address', hi: 'पता' },
      crBlood: { en: 'Blood group', hi: 'ब्लड ग्रुप' },
      crSalary: { en: 'Salary', hi: 'तनख़्वाह' },
      crMonth: { en: '₹ a month', hi: '₹ महीना' },
      crSaveAnyway: { en: 'Save anyway', hi: 'फिर भी सहेजें' },
      crSaveAnywayQ: { en: 'Save anyway?', hi: 'फिर भी सहेजें?' },
      crPhoneHeld: { en: '{0} has this phone number.', hi: 'यह फ़ोन नंबर {0} का है।' },
      crDocPhoto: { en: 'Photograph', hi: 'फ़ोटो' },
      crDocLicence: { en: 'Licence', hi: 'लाइसेंस' },
      crDocAadhaar: { en: 'Aadhaar', hi: 'आधार' },
      crDocPan: { en: 'PAN', hi: 'पैन' },
      crDocPolice: { en: 'Police verification', hi: 'पुलिस वेरिफ़िकेशन' },
      crDocMedical: { en: 'Medical', hi: 'मेडिकल' },
      crDocPhotoSlot: { en: 'Photo of the document', hi: 'कागज़ की फ़ोटो' },
      crNumber: { en: 'Number', hi: 'नंबर' },
      crExpiry: { en: 'Expiry date', hi: 'खत्म होने की तारीख' },
      crSaveDoc: { en: 'Save the document', hi: 'कागज़ सहेजें' },
      crNeedDoc: { en: 'Add the photo or the number', hi: 'फ़ोटो या नंबर डालें' },
      crDocSaved: { en: 'Document saved', hi: 'कागज़ सहेजा गया' },
      crDocUpdate: { en: 'Update this document', hi: 'यह कागज़ बदलें' },
      crDocFront: { en: 'Front', hi: 'आगे' },
      crDocBackSide: { en: 'Back', hi: 'पीछे' },
      crDocNoPhoto: { en: 'No photo of this document yet.', hi: 'इस कागज़ की फ़ोटो अभी नहीं है।' },
      crDocPdf: { en: 'Open the PDF', hi: 'PDF खोलें' },
      crDocTapBig: { en: 'Tap the photo to see it bigger.', hi: 'बड़ा देखने के लिए फ़ोटो पर टैप करें।' },
      crDocValidTill: { en: 'Valid till', hi: 'कब तक मान्य' },
      crDocExpiredAgo: { en: 'Expired {0} days ago', hi: '{0} दिन पहले खत्म' },
      crDocEndsToday: { en: 'Ends today', hi: 'आज खत्म' },
      crDocDaysLeft: { en: '{0} days left', hi: '{0} दिन बाकी' },
      crDocDayLeft: { en: '1 day left', hi: '1 दिन बाकी' },
      crDocAdded: { en: 'Added', hi: 'जोड़ा गया' },
      crDocOffline: { en: 'The photo shows when the phone is online.', hi: 'फ़ोन ऑनलाइन होने पर फ़ोटो दिखेगी।' },
      crOffline: { en: 'Needs a connection', hi: 'इंटरनेट चाहिए' },
      crLeft: { en: 'Mark as left', hi: 'छोड़ गए दर्ज करें' },
      crWhy: { en: 'Why', hi: 'क्यों' },
      crLastDay: { en: 'Last day', hi: 'आख़िरी दिन' },
      crNote: { en: 'Note', hi: 'नोट' },
      crTakeBack: { en: 'Take back again', hi: 'फिर रखेंगे?' },
      crRLeft: { en: 'Left', hi: 'छोड़ दिया' },
      crRDismissed: { en: 'Dismissed', hi: 'निकाला' },
      crRRetired: { en: 'Retired', hi: 'रिटायर' },
      crROther: { en: 'Other', hi: 'और कुछ' },
      crYes1: { en: 'Yes', hi: 'हाँ' },
      crMaybe: { en: 'Maybe', hi: 'शायद' },
      crNo: { en: 'No', hi: 'नहीं' },
      crComesOff: { en: '{0} comes off {1} tonight.', hi: '{0} आज रात से {1} पर नहीं रहेंगे।' },
      crNeedWhy: { en: 'Choose why', hi: 'कारण चुनें' },
      crLeftDone: { en: '{0} marked as left', hi: '{0} छोड़ गए दर्ज हुआ' },
      crArchive: { en: 'Archive', hi: 'आर्काइव करें' },
      crArchiveQ: { en: 'Archive {0}?', hi: '{0} को आर्काइव करें?' },
      crLoginStops: { en: 'Their login stops.', hi: 'उनका लॉगिन बंद हो जाएगा।' },
      crTrip1: { en: '1 trip is still open.', hi: '1 ट्रिप अभी खुली है।' },
      crTrips: { en: '{0} trips are still open.', hi: '{0} ट्रिप अभी खुली हैं।' },
      crJob1: { en: '1 job card is still on them.', hi: '1 जॉब कार्ड अभी उन पर है।' },
      crJobs: { en: '{0} job cards are still on them.', hi: '{0} जॉब कार्ड अभी उन पर हैं।' },
      crArchived: { en: '{0} archived', hi: '{0} आर्काइव हुए' },
      crBack: { en: 'Bring back', hi: 'वापस लाएँ' },
      crBackQ: { en: 'Bring back {0}?', hi: '{0} को वापस लाएँ?' },
      crLoginWorks: { en: 'Their login works again.', hi: 'उनका लॉगिन फिर चलेगा।' },
      crIsBack: { en: '{0} is back', hi: '{0} वापस आ गए' },
      crCoach: { en: 'Coaching note', hi: 'कोचिंग नोट' },
      crCoachRow: { en: 'This week\'s coaching note', hi: 'इस हफ़्ते का कोचिंग नोट' },
      crWaiting: { en: 'Waiting', hi: 'बाकी' },
      crWeekOf: { en: '{0} · week of {1}', hi: '{0} · {1} का हफ़्ता' },
      crWell: { en: 'What went well', hi: 'क्या अच्छा रहा' },
      crFix: { en: 'What to fix', hi: 'क्या सुधारना है' },
      crTip: { en: 'One tip', hi: 'एक सलाह' },
      crSkip: { en: 'Skip this week', hi: 'इस हफ़्ते छोड़ें' },
      crApprove: { en: 'Approve and send', hi: 'मंज़ूर करके भेजें' },
      crSending: { en: 'Sending', hi: 'भेज रहे हैं' },
      crSentTo: { en: 'Sent to {0}', hi: '{0} को भेजा' },
      crSkipped: { en: 'Skipped for this week', hi: 'इस हफ़्ते छोड़ा' },
      crSaid: { en: 'Write what was said', hi: 'क्या बात हुई लिखें' },
      crKind: { en: 'What kind', hi: 'किस तरह की' },
      crSaidPh: { en: 'What was said, in a line or two', hi: 'क्या कहा, एक-दो लाइन में' },
      crNoChange: { en: 'A saved note cannot be changed.', hi: 'सहेजा नोट बदला नहीं जा सकता।' },
      crKTalked: { en: 'Talked', hi: 'बात की' },
      crKWarned: { en: 'Warned', hi: 'चेतावनी दी' },
      crKPraised: { en: 'Praised', hi: 'तारीफ़ की' },
      crKOther: { en: 'Other', hi: 'और कुछ' },
      crSaveNote: { en: 'Save the note', hi: 'नोट सहेजें' },
      crNoteSaved: { en: 'Note saved', hi: 'नोट सहेजा गया' },
      crIncident: { en: 'Log an incident', hi: 'घटना दर्ज करें' },
      crWhat: { en: 'What happened', hi: 'क्या हुआ' },
      crCost: { en: 'What it cost', hi: 'कितना ख़र्च' },
      crLogInc: { en: 'Log the incident', hi: 'घटना दर्ज करें' },
      crNeedWhat: { en: 'Choose what happened', hi: 'क्या हुआ चुनें' },
      crIncLogged: { en: 'Incident logged', hi: 'घटना दर्ज हुई' },
      /* spec 8.5: the incident sheet's bus and photos, and what it offers after an Accident. meInsRemoveYes is insurers.js's, the same text */
      peIncBus: { en: 'Bus', hi: 'बस' },
      peIncBusSeat: { en: '{reg} (his seat)', hi: '{reg} (उसकी सीट)' },
      peIncBusOther: { en: 'Not this bus', hi: 'यह बस नहीं' },
      peIncFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },
      peIncPhotos: { en: 'Photos', hi: 'फोटो' },
      pcAccidentSaved: { en: 'Accident saved. The insurer has not been told yet.', hi: 'दुर्घटना सेव हुई। बीमा कंपनी को अभी नहीं बताया गया है।' },
      pcPrepare: { en: 'Prepare the insurance claim', hi: 'बीमा क्लेम तैयार करें' },
      pcNotNow: { en: 'Not now', hi: 'अभी नहीं' },
      crIncPhotoN: { en: 'Photo {n} of 6', hi: 'फ़ोटो {n}, कुल 6' },
      meInsRemoveYes: { en: 'Remove', hi: 'हटाएं' },
      crIScratch: { en: 'Scratch', hi: 'खरोंच' },
      crIDent: { en: 'Dent', hi: 'डेंट' },
      crIHarsh: { en: 'Harsh braking', hi: 'झटके से ब्रेक' },
      crIOverspeed: { en: 'Overspeeding', hi: 'तेज़ रफ़्तार' },
      crILate: { en: 'Late trip', hi: 'देर से ट्रिप' },
      crIClean: { en: 'Cleanliness', hi: 'सफ़ाई' },
      crIAccident: { en: 'Accident', hi: 'एक्सीडेंट' },
      crIOther: { en: 'Other', hi: 'और कुछ' },
      crWho: { en: 'Which person?', hi: 'कौन सा व्यक्ति?' },
      crNames: { en: 'Names to confirm', hi: 'नाम पक्के करें' },
      crLeftN: { en: '{0} left', hi: '{0} बाकी' },
      crSuggested: { en: 'Suggested: {0} · {1} reviews', hi: 'सुझाव: {0} · {1} रिव्यू' },
      crSuggested1: { en: 'Suggested: {0} · 1 review', hi: 'सुझाव: {0} · 1 रिव्यू' },
      crYes: { en: 'Yes, {0}', hi: 'हाँ, {0}' },
      crElse: { en: 'Someone else', hi: 'कोई और' },
      crNotPerson: { en: 'Not a person', hi: 'व्यक्ति नहीं' },
      crAllDone: { en: 'All names are confirmed', hi: 'सब नाम पक्के हो गए' },
      crNoData: { en: 'Could not load the names', hi: 'नाम लोड नहीं हुए' }
    });
  }

  /* ===== small helpers ====================================================================================== */

  function t(id, a) { return W.t(id, a); }
  function K() { return Kit; }
  function esc(s) { return Kit.esc(s); }
  function pic(s) { return Kit.pic(s); }                       // the address a record's picture is asked at
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function trim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function digits(s) { return String(s === null || s === undefined ? '' : s).replace(/\D/g, ''); }
  function last10(s) { var d = digits(s); return d.length > 10 ? d.slice(-10) : d; }
  function phoneKey(s) { var d = digits(s); return d.length >= 10 ? d.slice(-10) : ''; }
  function idKey(s) { return String(s === null || s === undefined ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function foldName(s) { return String(s === null || s === undefined ? '' : s).toLowerCase().replace(/\s+/g, ' ').replace(/^ | $/g, ''); }
  function titleCase(s) { return String(s === null || s === undefined ? '' : s).toLowerCase().replace(/\b([a-z])/g, function (x, c) { return c.toUpperCase(); }); }
  function copyOf(o) { var r = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) r[k] = o[k]; return r; }
  function online() { return !(typeof navigator !== 'undefined' && navigator.onLine === false); }
  function uid(prefix) { return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function roleOf(d) { return d && d.crewRole === 'conductor' ? 'conductor' : 'driver'; }
  function gone(d) { return !!d && (d.status === 'left' || d.status === 'archived'); }

  /* A date as a record holds it: a stamp, or a day written as text. Read either way so a sheet saved untouched
     loses neither (v2 people.js asDate, dayBox). */
  function asDate(v) {
    if (v === null || v === undefined || v === '') return null;
    var d = new Date(typeof v === 'number' ? v : String(v));
    return isNaN(d.getTime()) ? null : d;
  }
  function dayBox(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var d = asDate(v);
    return d ? d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) : '';
  }
  function localMidnight(v) { var x = Date.parse(String(v) + 'T00:00:00'); return x === x ? x : null; }
  function utcDay(v) { var d = asDate(v); return d ? d.toISOString().slice(0, 10) : ''; }
  function utcMidnight(v) { var x = Date.parse(String(v)); return x === x ? x : null; }

  function rows(ctx, store) { return ctx.rows(store).filter(live); }
  function byId(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i] && String(arr[i].id) === String(id)) return arr[i]; return null; }
  function personOf(ctx, id) { return byId(rows(ctx, 'drivers'), id); }
  function busRegOf(ctx, busId) { var b = busId ? byId(rows(ctx, 'buses'), busId) : null; return b ? String(b.regNo || b.id) : ''; }

  /* The reader's own crew record: the one whose userId is theirs. One definition for rule 1 ("or self") and rule 2. */
  function myCrew(ctx) {
    var u = ctx.user, all = rows(ctx, 'drivers');
    if (!u) return null;
    for (var i = 0; i < all.length; i++) if (all[i].userId && all[i].userId === u.id) return all[i];
    return null;
  }
  function canDocs(ctx, d) {
    if (!d) return false;
    if (ctx.can('manageDrivers')) return true;
    return !!(ctx.user && d.userId && d.userId === ctx.user.id);
  }
  function canLog(ctx, d) {
    if (!d || !ctx.can('crewNote')) return false;
    var mine = myCrew(ctx);
    return !(mine && String(mine.id) === String(d.id));
  }

  /* Read a stored record again just before a write; the copy in hand if the database is not there to ask. */
  function fresh(store, d) {
    var D = root.DB;
    return Promise.resolve(D && typeof D.get === 'function' ? D.get(store, String(d.id)) : null).then(function (cur) { return cur || d; }, function () { return d; });
  }

  /* Stores a sheet needs that nothing else on the page loaded: asked for once, then the screen is drawn again. */
  var asked = {}, askedOf = null;              // of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow)
  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensure(ctx, names) {
    var key = ctx.role + '|' + names.join(',');
    if (askedOf !== copyNow()) { askedOf = copyNow(); asked = {}; }
    if (asked[key]) return;
    var here = asked;
    here[key] = true;
    try { ctx.load(names).then(function () { ctx.redraw(); }, function () { here[key] = false; }); } catch (e) { here[key] = false; }
  }
  function unread(ctx, store) { var a = typeof S !== 'undefined' && S && S.cache ? S.cache[store] : ctx.rows(store); return a === undefined; }

  function savedToast(word, args) { K().toast(online() ? t(word, args) : t('shSavedPhone')); }

  function seatWord(key) { return t(key === 'con' ? 'crConductor' : (key === 'd2' ? 'crSeatD2' : 'crSeatD1')); }
  function seatsOf(ctx) { return root.Seats ? root.Seats.of(rows(ctx, 'drivers')) : null; }
  function holderOf(ctx, busId, key, notId) {
    var s = seatsOf(ctx), on = busId && s ? s.bus(String(busId)) : null, h = on && key ? on[key] : null;
    return h && String(h.id) !== String(notId) ? h : null;
  }

  function offlineGroup() {
    return K().group({ rows: [K().row({ icon: { name: 'cloud-off', tone: 'grey' }, title: { html: '<span class="k-muted">' + esc(t('crOffline')) + '</span>' } })] });
  }
  function noOpen() { return { name: 'noopen', title: t('crNew'), detent: 'medium', body: K().empty({ icon: 'lock', title: t('shNoOpen'), sub: t('shAsk') }) }; }
  function noPerson(name, title) { return { name: name, title: title, detent: 'medium', body: K().empty({ icon: 'person', title: t('shCouldNot', [t('people')]) }) }; }

  /* A photo from the camera, long side at most `max` px, as a JPEG data URL ('' when the file will not decode). */
  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file), img = new root.Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height)), c = root.document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  /* The counter's photo slot, reused by class name (UI 3.1.5). `src` is the chosen photo, if any. */
  function slotHtml(id, label, src) {
    return '<div class="cr-slot-wrap"><label class="ct-slot' + (src ? ' ct-slot-has' : '') + '">' +
      (src ? '<img class="ct-slot-img" alt="" src="' + pic(src) + '">' : root.Icon('camera', 28) + '<span class="ct-slot-t">' + esc(label) + '</span>') +
      '<input class="k-vh" id="' + esc(id) + '" type="file" accept="image/*" capture="environment"></label>' + root.Kit.picBad(id + '-bad', false) + '</div>';
  }
  /* A second photo can be chosen while the first is still being opened. The box it was chosen in is taken off the page when
     the first is shown, so it is the slot that listens, which stays. The photo chosen last is the one that is shown, kept
     and sent, whichever of them opens first; the upload of one that is not shown any more changes nothing. */
  function wirePhoto(el, id, label, max, store) {
    var inp = el.querySelector('#' + id), slot = inp && inp.parentNode, asked = 0, shown = 0;
    if (!slot) return;
    slot.addEventListener('change', function (ev) {
      var box = ev.target, file = box.files && box.files[0], mine;
      if (!file) return;
      mine = ++asked;
      shrink(file, max).then(function (data) {
        var bad = el.querySelector('#' + id + '-bad');
        if (bad && mine === asked) bad.hidden = !!data;     // about the file chosen last only, as the picture is
        if (!data && mine === asked) box.value = '';
        if (!data || mine < shown) return;
        shown = mine;
        store.photo = data;
        slot.className = 'ct-slot ct-slot-has';
        slot.innerHTML = '<img class="ct-slot-img" alt="" src="' + pic(data) + '"><input class="k-vh" id="' + id + '" type="file" accept="image/*" capture="environment">';
        el.dispatchEvent(new root.Event('input', { bubbles: true }));
        var s = root.Sync;
        if (s && typeof s.uploadPhoto === 'function') Promise.resolve(s.uploadPhoto(data)).then(function (url) { if (url && store.photo === data) store.photo = url; }, function () { /* the data URL stands */ });
      });
    });
  }

  /* The signal went or came back: the sheet is drawn for it, but not under a press (kit.js afterPress). Returns what
     stops the watch. */
  function watchLine(draw) {
    function later() { K().afterPress(draw); }
    root.addEventListener('online', later);
    root.addEventListener('offline', later);
    return function () { root.removeEventListener('online', later); root.removeEventListener('offline', later); };
  }

  /* Long text, UI 3.1.6 */
  function textArea(id, placeholder) {
    return '<textarea class="me-text" id="' + esc(id) + '" rows="3"' + (placeholder ? ' placeholder="' + esc(placeholder) + '"' : '') + '></textarea>';
  }
  function val(el, id) { var i = el.querySelector('#' + id); return i ? i.value : ''; }

  /* The footer's Save, with the form rules of UI 3.3: disabled until valid and the hint names the first thing missing;
     a tap on the disabled button shakes it; a valid tap says "Saving" and cannot be made twice; a failure puts the verb
     back and keeps the form. `o.check()` -> '' or the hint; `o.save()` -> a promise (false = nothing was written). */
  function saveButton(label, hint) { return K().button({ label: label, act: 'crSave', disabled: true, hint: hint }); }
  function wireSave(h, o) {
    var el = h.el, busy = false, verb = null;
    function btn() { return el.querySelector('[data-act="crSave"]'); }
    function check() {
      var why = o.check(), b = btn(), hint = el.querySelector('.k-sheet-act .k-hint');
      if (b) b.setAttribute('aria-disabled', why || busy ? 'true' : 'false');
      if (hint) hint.textContent = busy ? '' : why;
      return why;
    }
    function reset() { busy = false; var l = btn() && btn().querySelector('span'); if (l && verb) l.textContent = verb; check(); }
    el.addEventListener('input', check);
    el.addEventListener('change', check);
    el.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-act="crSave"]') : null;
      if (b && b.getAttribute('aria-disabled') === 'true' && !busy) K().shake(b);
    });
    K().on(el, 'crSave', function (b) {
      if (busy) return;
      if (check()) return;
      busy = true;
      var l = b.querySelector('span');
      if (l) { verb = l.textContent; l.textContent = t('shSaving'); }
      check();
      Promise.resolve().then(function () { return o.save(); }).then(function (r) { if (r === false) reset(); }, function () { reset(); K().toast(t('shNotSaved')); });
    });
    check();
    return { check: check, reset: reset };
  }

  /* ===== pure halves of the writes (exported for the node test) ============================================= */

  /* Who is already in the crew bank under this phone, name, Aadhaar (8 digits or more) or licence (5 or more), every
     status. v2 people.js duplicates(): a name match is a question, never a block. */
  function duplicates(all, f) {
    var n = foldName(f.name), p = last10(f.phone), aa = digits(f.aadhaar), li = idKey(f.licence), out = [];
    all.forEach(function (d) {
      if (!live(d)) return;
      var docs = d.docs || {};
      var hit = (n && foldName(d.name) === n) || (p.length >= 10 && (last10(d.phone) === p || last10(d.altPhone) === p)) ||
        (aa.length >= 8 && digits((docs.aadhaar || {}).number) === aa) ||
        (li.length >= 5 && idKey(trim(d.license) || (docs.license || {}).number) === li);
      if (hit) out.push(d);
    });
    return out;
  }

  /* Validation of the add form, in the order the fields appear: '' when it can be saved, else the hint. */
  function addHint(f) {
    if (!trim(f.name)) return t('crNeedName');
    if (trim(f.phone) && digits(f.phone).length < 10) return t('crPhone10');
    if (f.role === 'driver' && !trim(f.licence)) return t('crNeedLic');
    if (trim(f.aadhaar) && digits(f.aadhaar).length !== 12) return t('crAadhaar12');
    return '';
  }

  /* The new record in v1's shape (v2 people.js joinerRecord), created with no seat: a bus chosen seats the person through
     seatWrites once the record exists. */
  function joinerRecord(f, by, now) {
    var role = f.role === 'conductor' ? 'conductor' : 'driver', docs = {}, lic = trim(f.licence), aa = digits(f.aadhaar);
    if (role === 'driver' && lic) docs.license = { number: lic, at: now, by: by || null, expiry: f.licExpiry ? localMidnight(f.licExpiry) : null };
    if (aa) docs.aadhaar = { number: aa, at: now, by: by || null };
    return {
      id: uid('crew-'), name: titleCase(trim(f.name)).replace(/\s+/g, ' '), crewRole: role, phone: trim(f.phone), altPhone: '',
      license: role === 'driver' ? lic : '', busId: null, driverSlot: null, userId: null, status: 'active',
      joinedAt: now, dob: null, address: '', bloodGroup: '',
      emgName: trim(f.emgName), emgPhone: trim(f.emgPhone), emgRelation: trim(f.emgRelation),
      refName: trim(f.refName), refPhone: trim(f.refPhone),
      tripsLogged: 0, salaryMonthly: 0, docs: docs, photo: f.photo || '', source: 'v2-people', createdAt: now, updatedAt: now
    };
  }

  /* The edit sheet's fields onto a record read again. A date left as it was shown keeps the stamp it had; salary is
     touched only when the sheet drew it (vals.salary !== null). */
  function editPatch(d, v, now) {
    var rec = copyOf(d), i, k;
    rec.name = titleCase(trim(v.name)).replace(/\s+/g, ' ');
    rec.phone = trim(v.phone);
    rec.altPhone = trim(v.altPhone);
    if (v.joined && v.joined !== dayBox(d.joinedAt)) rec.joinedAt = localMidnight(v.joined);
    rec.dob = !v.dob ? null : (v.dob === dayBox(d.dob) ? d.dob : localMidnight(v.dob));
    rec.address = trim(v.address);
    rec.bloodGroup = v.bloodGroup || '';
    if (v.salary !== null && v.salary !== undefined) rec.salaryMonthly = Number(digits(v.salary)) || 0;
    for (i = 0; i < CONTACTS.emg; i++) {
      k = i === 0 ? 'emg' : 'emg' + (i + 1);
      rec[k + 'Name'] = trim(v.emg[i].name); rec[k + 'Phone'] = trim(v.emg[i].phone); rec[k + 'Relation'] = trim(v.emg[i].relation);
    }
    for (i = 0; i < CONTACTS.ref; i++) {
      k = i === 0 ? 'ref' : 'ref' + (i + 1);
      rec[k + 'Name'] = trim(v.ref[i].name); rec[k + 'Phone'] = trim(v.ref[i].phone);
    }
    rec.updatedAt = now;
    return rec;
  }

  /* One document replaced whole, as the old app's saveDriverDoc writes it: the photo (new, else the one it had), who and
     when, the number and the expiry for the kinds that carry them. */
  function docEntry(prev, kind, photo, number, expiry, by, now) {
    var def = null, e;
    DOCS.forEach(function (x) { if (x.key === kind) def = x; });
    e = { photo: photo || (prev && prev.photo) || '', at: now, by: by || null };
    if (prev && prev.photoBack) e.photoBack = prev.photoBack;
    if (def && def.num) e.number = trim(number);
    if (def && def.exp && expiry) e.expiry = utcMidnight(expiry);
    else if (def && def.exp && prev && prev.expiry) e.expiry = prev.expiry;
    return e;
  }

  /* The leaver (v2 saveLeaver): status, the day, the reason in v1's keys and English, the seat emptied. */
  function leftPatch(d, f, now) {
    var rec = copyOf(d), note = trim(f.note), when = f.day ? Date.parse(f.day + 'T00:00:00') : now;
    rec.status = 'left';
    rec.leftAt = when === when ? when : now;
    rec.leftReasonKey = f.reason;
    rec.leftNote = note;
    rec.leftReason = [REASON_EN[f.reason] || 'Other', note].filter(Boolean).join(' - ');
    rec.rehire = f.rehire || null;
    rec.busId = null;
    rec.driverSlot = null;
    rec.updatedAt = now;
    return rec;
  }
  function leftLog(d, by, now) {
    return { id: uid('dl-'), crewId: String(d.id), crewName: d.name || '', busId: d.busId || null, role: roleOf(d), slot: d.driverSlot || null,
      from: null, at: now, reason: 'left', by: by || null };
  }
  function archivePatch(d, now) { var r = copyOf(d); r.status = 'archived'; r.archivedAt = now; r.updatedAt = now; return r; }
  /* Bring back: active again. A person who LEFT also drops the exit fields (v2 rehire); one who was archived keeps the bus
     on the record unless the seat has gone to somebody else (keepSeat false), so nobody comes back into a seat that is
     another person's. */
  function backPatch(d, now, keepSeat) {
    var r = copyOf(d);
    if (d.status === 'left') { r.leftAt = null; r.leftReason = ''; r.leftReasonKey = null; r.leftNote = ''; r.rehire = null; }
    r.status = 'active';
    r.archivedAt = null;
    r.rejoinedAt = now;
    if (!keepSeat) { r.busId = null; r.driverSlot = null; }
    r.updatedAt = now;
    return r;
  }

  /* What is still open in this person's name: a trip that is active, job cards on their login (v2 openWorkOf). */
  function openWork(d, trips, cards) {
    var nTrips = 0, nJobs = 0;
    (trips || []).forEach(function (x) { if (live(x) && String(x.driverId) === String(d.id) && x.status === 'active') nTrips++; });
    if (d.userId) {
      (cards || []).forEach(function (c) {
        if (!live(c) || !(c.status === 'open' || c.status === 'in-progress')) return;
        var a = Array.isArray(c.assignees) && c.assignees.length ? c.assignees : (c.assignedTo ? [{ userId: c.assignedTo }] : []), i;
        for (i = 0; i < a.length; i++) if (a[i] && a[i].userId === d.userId) { nJobs++; return; }
      });
    }
    return { trips: nTrips, jobs: nJobs };
  }
  function archiveBody(d, w) {
    var parts = [];
    if (d.userId) parts.push(t('crLoginStops'));
    if (w.trips) parts.push(w.trips === 1 ? t('crTrip1') : t('crTrips', [w.trips]));
    if (w.jobs) parts.push(w.jobs === 1 ? t('crJob1') : t('crJobs', [w.jobs]));
    return parts.join(' ');
  }

  function noteRecord(crewId, kind, text, by, score, reviewId, now) {
    var r = { id: uid('cn-'), crewId: String(crewId), at: now, by: by || null, kind: kind || 'talked', text: trim(text),
      scoreAt: isNum(score) ? score : null, starsAt: null, reviewsAt: 0, createdAt: now, updatedAt: now };
    if (reviewId) r.reviewId = reviewId;
    return r;
  }
  /* busId and photos are the claim's (spec 4.15): given, the record carries them. busId null is "not this bus"; undefined leaves the key out. */
  function incidentRecord(driverId, type, cost, note, by, now, busId, photos) {
    var c = Number(digits(cost));
    var r = { id: uid('inc-'), driverId: String(driverId), type: type || 'other', at: now, cost: isFinite(c) ? c : 0, note: trim(note), by: by || null };
    if (busId !== undefined) r.busId = busId === null || busId === '' ? null : String(busId);
    if (photos && photos.length) r.photos = photos.slice(0, INC_PHOTOS);
    return r;
  }

  /* The newest draft coaching note of a person (v2 draftFor): by week, status 'draft'. */
  function draftOf(coachai, crewId) {
    var best = null;
    (coachai || []).forEach(function (n) {
      if (!live(n) || String(n.crewId) !== String(crewId) || n.status !== 'draft') return;
      if (!best || String(n.week || '') > String(best.week || '')) best = n;
    });
    return best;
  }

  /* ----- redBus names (v2 reviews.js; the id rule is the server's, kept in step by test_rbalias.py) */
  function normReg(s) {
    var r = String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(r);
    if (!m) return r;
    return m[1] + (m[2].length < 2 ? '0' + m[2] : m[2]) + m[3] + new Array(5 - m[4].length).join('0') + m[4];
  }
  function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/^ | $/g, ''); }
  function aliasId(name, reg) { return 'al-' + normReg(reg) + '-' + normName(name).replace(/ /g, '_'); }
  var SEAT_FIELDS = [['driver1', 'driver'], ['driver2', 'driver'], ['cro', 'conductor']];

  /* One entry per typed name per bus not yet answered by a person; a name Claude answered stays (the undo matters).
     `pick` is Claude's suggestion only when it is sure ('high'). */
  function nameQueue(assign, aliases, ai, drivers) {
    var aliasBy = {}, aiBy = {}, seen = {}, out = [];
    (aliases || []).forEach(function (a) { if (live(a)) aliasBy[a.id] = a; });
    (ai || []).forEach(function (a) { if (live(a)) aiBy[a.id] = a; });
    (assign || []).forEach(function (a) {
      if (!live(a)) return;
      (a.obs || []).forEach(function (o) {
        o = o || {};
        if (!o.vehicleNo) return;
        SEAT_FIELDS.forEach(function (sf) {
          var typed = o[sf[0]];
          if (!typed || !normName(typed)) return;
          var pid = aliasId(typed, o.vehicleNo);
          if (seen[pid]) return;
          seen[pid] = true;
          var al = aliasBy[pid];
          if (al && al.decidedBy !== 'claude') return;
          var sug = aiBy[pid] || null, pick = sug && sug.conf === 'high' && sug.pick ? sug.pick : null, who = pick ? byId(drivers || [], pick) : null;
          out.push({ id: pid, typed: String(typed), reg: String(o.vehicleNo), role: sf[1], pick: who ? String(who.id) : null, pickName: who ? String(who.name || who.id) : '' });
        });
      });
    });
    out.sort(function (a, b) {
      if (!!a.pick !== !!b.pick) return a.pick ? -1 : 1;
      return String(a.reg).localeCompare(String(b.reg)) || String(a.typed).localeCompare(String(b.typed));
    });
    return out;
  }
  function aliasRecord(pair, status, crewId, by, now) {
    return { id: pair.id, name: pair.typed, regNo: pair.reg, role: pair.role, status: status, crewId: status === 'crew' ? crewId : null, decidedBy: by || null, decidedAt: now };
  }

  /* ===== seats: ported from v2 Duty.seat / unseat (the same three writes, local-first) ====================== */

  function dutyRow(d, busId, reg, reason) {
    var at = Date.now();
    /* no `by`: the server stamps it from the token */
    return { id: 'dl-' + at.toString(36) + '-' + String(d.id) + '-' + Math.random().toString(36).slice(2, 6), at: at, crewId: String(d.id),
      crewName: d.name || '', role: roleOf(d), busId: busId === null ? null : String(busId), regNo: reg || '', reason: reason };
  }
  function seatPerson(ctx, busId, key, crewId) {
    return fresh('drivers', personOf(ctx, crewId) || { id: crewId }).then(function (person) {
      var next = copyOf(person), reg = busRegOf(ctx, busId), holder = holderOf(ctx, busId, key, crewId);
      next.busId = String(busId);
      next.driverSlot = key === 'con' ? null : (key === 'd2' ? 2 : 1);
      return ctx.write('drivers', next).then(function () {
        return ctx.write('dutylog', dutyRow(person, busId, reg, holder ? 'seat-taken' : 'assign'));
      }).then(function () {
        /* v1's own bus fields, only for a login the server lets write a bus (v2 duty.js, audit D17); driver 2 has none */
        var bus = byId(rows(ctx, 'buses'), busId);
        if (bus && ctx.can('writeBusOdometer') && key !== 'd2') {
          var nb = copyOf(bus);
          nb[key === 'con' ? 'conductor' : 'driverCrew'] = person.name || '';
          return ctx.write('buses', nb);
        }
      });
    });
  }
  function unseatPerson(ctx, other) {
    return fresh('drivers', other).then(function (person) {
      var next = copyOf(person), busId = person.busId;
      next.busId = null;
      next.driverSlot = null;
      return ctx.write('drivers', next).then(function () { return ctx.write('dutylog', dutyRow(person, null, '', 'seat-taken')); });
    });
  }

  /* ===== crewAdd, crewDup =================================================================================== */

  function addSpec(args, ctx) {
    if (!ctx.can('manageDrivers')) return noOpen();
    var Kt = K(), form = { role: 'driver', busId: null, seat: null, takeOver: null, photo: '' };
    var drivers = rows(ctx, 'drivers');
    ensure(ctx, ['drivers', 'buses', 'dutylog']);

    function field(id, label, o) {
      o = o || {};
      return Kt.field({ id: id, label: label, type: o.type, inputmode: o.inputmode, placeholder: o.placeholder, maxlength: o.maxlength, stack: o.stack, autocap: o.autocap });
    }
    function busRow() {
      var reg = form.busId ? busRegOf(ctx, form.busId) : '';
      return Kt.row({ act: 'crPickBus', title: t('crBusSeat'), right: form.busId ? reg + ' · ' + seatWord(form.seat) : t('crChoose'), chevron: true });
    }
    var body =
      Kt.group({ rows: [field('cr-name', t('crName'))] }) +
      '<div class="sh-gap"></div>' + Kt.segmented({ id: 'crRole', on: 'driver', items: [{ id: 'driver', label: t('crDriver') }, { id: 'conductor', label: t('crConductor') }] }) +
      '<div class="sh-gap"></div>' +
      Kt.group({ head: t('crPhone'), rows: [field('cr-phone', t('crPhone'), { type: 'tel', placeholder: '98290 12345' })] }) +
      '<div class="cr-lic">' + Kt.group({ head: t('crLicence'), rows: [field('cr-lic', t('crLicNo'), { stack: true, autocap: 'characters' }), field('cr-licexp', t('crLicExp'), { type: 'date' })] }) + '</div>' +
      Kt.group({ head: t('crAadhaar'), rows: [field('cr-aadhaar', t('crAadhaarNo'), { stack: true, inputmode: 'numeric', maxlength: 14 })] }) +
      '<div data-crbus>' + Kt.group({ head: t('crBus'), rows: [busRow()] }) + '</div>' +
      '<div class="sh-gap"></div><div data-crphoto>' + slotHtml('cr-photo', t('crPhoto'), '') + '</div>' +
      Kt.group({ head: t('crEmerg'), rows: [field('cr-emgn', t('crName')), field('cr-emgp', t('crPhone'), { type: 'tel' }), field('cr-emgr', t('crRelation'), { placeholder: t('crRelPh') })] }) +
      Kt.group({ head: t('crRef'), rows: [field('cr-refn', t('crName')), field('cr-refp', t('crPhone'), { type: 'tel' })] });

    return {
      name: 'crewAdd', title: t('crNew'), detent: 'large', body: body, actions: [saveButton(t('crAddSave'), t('crNeedName'))],
      onOpen: function (h) {
        var el = h.el;
        function vals() {
          return { name: val(el, 'cr-name'), role: form.role, phone: val(el, 'cr-phone'), licence: val(el, 'cr-lic'), licExpiry: val(el, 'cr-licexp'),
            aadhaar: val(el, 'cr-aadhaar'), photo: form.photo, emgName: val(el, 'cr-emgn'), emgPhone: val(el, 'cr-emgp'), emgRelation: val(el, 'cr-emgr'),
            refName: val(el, 'cr-refn'), refPhone: val(el, 'cr-refp') };
        }
        var ctl = wireSave(h, { check: function () { return addHint(vals()); }, save: save });
        function drawBus() { var box = el.querySelector('[data-crbus]'); if (box) box.innerHTML = Kt.group({ head: t('crBus'), rows: [busRow()] }); }
        wirePhoto(el, 'cr-photo', t('crPhoto'), 900, form);
        Kt.on(el, 'crRole', function (b) {
          form.role = String(b.args) === 'conductor' ? 'conductor' : 'driver';
          var lic = el.querySelector('.cr-lic'); if (lic) lic.hidden = form.role === 'conductor';
          form.busId = null; form.seat = null; form.takeOver = null;    // the seats on offer depend on the role
          drawBus();
          ctl.check();
        });
        Kt.on(el, 'crPickBus', function () {
          var buses = rows(ctx, 'buses').slice().sort(function (a, b) { return String(a.regNo || a.id) < String(b.regNo || b.id) ? -1 : 1; });
          Kt.picker({ title: t('crBus'), search: true, items: buses.map(function (b) { return { id: String(b.id), title: String(b.regNo || b.id), sub: String(b.model || '') }; }) }).then(function (bus) {
            if (!bus) return;
            var seats = form.role === 'conductor' ? ['con'] : ['d1', 'd2'], on = seatsOf(ctx) ? seatsOf(ctx).bus(bus.id) : null;
            Kt.picker({ title: t('crSeat'), items: seats.map(function (k) { var hold = on && on[k]; return { id: k, title: seatWord(k), sub: hold ? String(hold.name || hold.id) : t('crEmpty') }; }) }).then(function (seat) {
              if (!seat) return;
              var other = holderOf(ctx, bus.id, seat.id, '');
              var set = function (takeOver) { form.busId = bus.id; form.seat = seat.id; form.takeOver = takeOver; drawBus(); el.dispatchEvent(new root.Event('input', { bubbles: true })); };
              if (!other) { set(null); return; }
              var nm = trim(val(el, 'cr-name')) || t('crThisPerson');
              Kt.dialog({ title: t('crSeatTaken', [seatWord(seat.id), bus.title, other.name || other.id]), body: t('crSeatOff', [other.name || other.id]), ok: t('crPutThere', [nm]), cancel: t('cancel') })
                .then(function (yes) { if (yes) set(other); });
            });
          });
        });

        function write(force) {
          var f = vals(), now = ctx.now(), by = ctx.user && ctx.user.id, rec = joinerRecord(f, by, now);
          var chain = ctx.write('drivers', rec);
          if (form.busId && form.seat) {
            if (form.takeOver) chain = chain.then(function () { return unseatPerson(ctx, form.takeOver); });
            chain = chain.then(function () { return seatPerson(ctx, form.busId, form.seat, rec.id); });
          }
          return chain.then(function () {
            if (/^data:/i.test(rec.photo) && root.Sync && typeof root.Sync.queuePhoto === 'function') root.Sync.queuePhoto('drivers', rec.id, 'photo', rec.photo);
            savedToast('crAdded', [rec.name]);
            h.close();
          });
        }
        function save() {
          var f = vals(), hits = duplicates(rows(ctx, 'drivers'), { name: f.name, phone: f.phone, aadhaar: f.aadhaar, licence: f.licence });
          if (!hits.length) return write();
          crewDupHook = { add: function () { return write(true); } };
          ctx.open('crewDup', { hits: hits.map(function (d) { return String(d.id); }) }, null);
          return false;
        }
      }
    };
  }

  /* crewDup asks crewAdd's save to run when "Add as a new person" is tapped; one at a time, so a module variable. */
  var crewDupHook = null;

  function dupSpec(args, ctx) {
    var Kt = K(), all = rows(ctx, 'drivers'), hook = crewDupHook, groups = '';
    var hits = (args && args.hits || []).map(function (id) { return byId(all, id); }).filter(function (d) { return !!d; });
    hits.forEach(function (d) {
      var role = t(roleOf(d) === 'conductor' ? 'crConductor' : 'crDriver'), sub = [role, trim(d.phone)].filter(Boolean).join(' · ');
      var tag = d.status === 'left' ? t('crLeftTag') : (d.status === 'archived' ? t('crArchivedTag') : null);
      var rws = [Kt.row({ avatar: { id: d.id, name: d.name, src: typeof NextFleet !== 'undefined' && NextFleet.faceOf ? NextFleet.faceOf(d) : '' }, title: String(d.name || d.id), sub: { html: '<span class="sh-wrap">' + esc(sub) + '</span>' }, right: tag ? { text: tag, tone: 'grey' } : undefined })];
      rws.push(Kt.row({ act: 'crDupOpen', args: String(d.id), title: t('crOpen', [d.name || d.id]), chevron: true }));
      if (gone(d)) rws.push(Kt.row({ act: 'crDupBack', args: String(d.id), title: t('crBringBackN', [d.name || d.id]), chevron: true }));
      groups += Kt.group({ rows: rws }) + '<div class="sh-gap"></div>';
    });
    groups += Kt.group({ rows: [Kt.row({ act: 'crDupNew', title: t('crAddNew'), icon: { name: 'plus', tone: 'grey' } })] });
    return {
      name: 'crewDup', title: t('crDupT'), detent: 'medium', body: groups,
      onOpen: function (h) {
        Kt.on(h.el, 'crDupOpen', function (b) { var id = String(b.args); closeAll(); setTimeout(function () { ctx.open('person', { id: id }, null); }, 300); });
        Kt.on(h.el, 'crDupBack', function (b) {
          var d = byId(all, b.args);
          h.close();
          if (d) bringBack(ctx, d);
        });
        Kt.on(h.el, 'crDupNew', function () {
          h.close();
          if (hook) { var hk = hook; crewDupHook = null; Promise.resolve(hk.add()).then(null, function () { Kt.toast(t('shNotSaved')); }); }
        });
      },
      onClose: function () { if (crewDupHook === hook) crewDupHook = null; }
    };
  }
  function closeAll() { var g = 4; while (g-- > 0 && K().sheet.top()) K().sheet.close(); }

  /* ===== crewEdit =========================================================================================== */

  function editSpec(args, ctx) {
    if (!ctx.can('manageDrivers')) return noOpen();
    var Kt = K(), d = personOf(ctx, args && args.crewId);
    if (!d) return noPerson('crewEdit', t('crEdit'));
    var useSalary = ctx.can(SALARY_CAP), blood = d.bloodGroup || '', i, groups = '';
    function f(id, label, v, o) { o = o || {}; return Kt.field({ id: id, label: label, value: v, type: o.type, inputmode: o.inputmode, unit: o.unit }); }
    function emgKey(n) { return n === 0 ? 'emg' : 'emg' + (n + 1); }
    function refKey(n) { return n === 0 ? 'ref' : 'ref' + (n + 1); }
    for (i = 0; i < CONTACTS.emg; i++) {
      groups += Kt.group({ head: CONTACTS.emg > 1 ? t('crEmergN', [i + 1]) : t('crEmerg'), rows: [
        f('cr-emgn' + i, t('crName'), d[emgKey(i) + 'Name']), f('cr-emgp' + i, t('crPhone'), d[emgKey(i) + 'Phone'], { type: 'tel' }), f('cr-emgr' + i, t('crRelation'), d[emgKey(i) + 'Relation'])] });
    }
    for (i = 0; i < CONTACTS.ref; i++) {
      groups += Kt.group({ head: CONTACTS.ref > 1 ? t('crRefN', [i + 1]) : t('crRef'), rows: [
        f('cr-refn' + i, t('crName'), d[refKey(i) + 'Name']), f('cr-refp' + i, t('crPhone'), d[refKey(i) + 'Phone'], { type: 'tel' })] });
    }
    function bloodChips() { return Kt.chips({ id: 'crBlood', on: blood, items: BLOOD.map(function (b) { return { id: b, label: b }; }) }); }
    var pending = root.Sync && typeof root.Sync.pendingIds === 'function' ? (function () { try { return root.Sync.pendingIds('drivers').indexOf(String(d.id)) >= 0; } catch (e) { return false; } })() : false;
    var body = (pending ? '<div class="sh-gap"></div>' + Kt.badge(t('shNotSent'), 'grey') + '<div class="sh-gap"></div>' : '') +
      Kt.group({ rows: [
        f('cr-name', t('crFullName'), d.name), f('cr-phone', t('crPhone'), d.phone, { type: 'tel' }), f('cr-alt', t('crAlt'), d.altPhone, { type: 'tel' }),
        f('cr-joined', t('crJoined'), dayBox(d.joinedAt), { type: 'date' }), f('cr-dob', t('crDob'), dayBox(d.dob), { type: 'date' }),
        '<div class="k-field sh-stack"><span class="k-field-l">' + esc(t('crAddress')) + '</span>' +
          '<textarea class="me-text cr-addr" id="cr-addr" rows="2">' + esc(d.address || '') + '</textarea></div>'] }) +
      '<div class="k-section"><h2 class="k-section-t">' + esc(t('crBlood')) + '</h2></div><div data-crblood>' + bloodChips() + '</div>' +
      groups +
      (useSalary ? Kt.group({ head: t('crSalary'), rows: [f('cr-sal', t('crSalary'), d.salaryMonthly ? String(d.salaryMonthly) : '', { inputmode: 'numeric', unit: t('crMonth') })] }) : '');

    return {
      name: 'crewEdit', title: t('crEdit'), sub: String(d.name || d.id), detent: 'large', body: body, actions: [saveButton(t('crSaveDetails'), '')],
      onOpen: function (h) {
        var el = h.el;
        function vals() {
          var v = { name: val(el, 'cr-name'), phone: val(el, 'cr-phone'), altPhone: val(el, 'cr-alt'), joined: val(el, 'cr-joined'), dob: val(el, 'cr-dob'),
            address: val(el, 'cr-addr'), bloodGroup: blood, salary: useSalary ? val(el, 'cr-sal') : null, emg: [], ref: [] }, n;
          for (n = 0; n < CONTACTS.emg; n++) v.emg.push({ name: val(el, 'cr-emgn' + n), phone: val(el, 'cr-emgp' + n), relation: val(el, 'cr-emgr' + n) });
          for (n = 0; n < CONTACTS.ref; n++) v.ref.push({ name: val(el, 'cr-refn' + n), phone: val(el, 'cr-refp' + n) });
          return v;
        }
        wireSave(h, { check: function () { return trim(val(el, 'cr-name')) ? '' : t('crNeedName'); }, save: save });
        Kt.on(el, 'crBlood', function (b) {
          blood = blood === String(b.args) ? '' : String(b.args);    // optional: a second tap clears it
          var box = el.querySelector('[data-crblood]'); if (box) box.innerHTML = bloodChips();
          el.dispatchEvent(new root.Event('input', { bubbles: true }));
        });
        function write(v) {
          return fresh('drivers', d).then(function (cur) { return ctx.write('drivers', editPatch(cur, v, ctx.now())); }).then(function () {
            savedToast('crSaved');
            h.close();
          });
        }
        function save() {
          var v = vals(), pk = phoneKey(v.phone);
          var others = pk ? rows(ctx, 'drivers').filter(function (x) { return String(x.id) !== String(d.id) && !gone(x) && (phoneKey(x.phone) === pk || phoneKey(x.altPhone) === pk); }) : [];
          if (!others.length) return write(v);
          return Kt.dialog({ title: t('crSaveAnywayQ'), body: t('crPhoneHeld', [others.map(function (x) { return String(x.name || x.id); }).join(', ')]), ok: t('crSaveAnyway'), cancel: t('cancel') })
            .then(function (yes) { return yes ? write(v) : false; });
        }
      }
    };
  }

  /* ===== crewDoc ============================================================================================ */

  function docSpec(args, ctx) {
    var Kt = K(), d = personOf(ctx, args && args.crewId), kind = String(args && args.kind || 'license'), def = null;
    DOCS.forEach(function (x) { if (x.key === kind) def = x; });
    if (!d || !def) return noPerson('crewDoc', t('crDocLicence'));
    if (!canDocs(ctx, d)) return noOpen();
    /* `num` and `exp`: what stood in the boxes when the signal went. The boxes go with it, and come back with that in them. */
    var prev = (d.docs && d.docs[kind]) || null;
    var form = { photo: '', num: prev && prev.number, exp: prev && prev.expiry ? utcDay(prev.expiry) : '' };
    function onlineBody() {
      var rws = [];
      if (def.num) rws.push(Kt.field({ id: 'cr-num', label: t('crNumber'), stack: true, autocap: 'characters', value: form.num }));
      if (def.exp) rws.push(Kt.field({ id: 'cr-exp', label: t('crExpiry'), type: 'date', value: form.exp }));
      return slotHtml('cr-docphoto', t('crDocPhotoSlot'), form.photo || (prev && prev.photo)) + (rws.length ? '<div class="sh-gap"></div>' + Kt.group({ rows: rws }) : '');
    }
    var on = online(), off = null;
    return {
      name: 'crewDoc', title: t(def.word), sub: String(d.name || d.id), detent: 'large',
      body: on ? onlineBody() : offlineGroup(), actions: [saveButton(t('crSaveDoc'), t('crNeedDoc'))],
      onOpen: function (h) {
        var el = h.el, act = el.querySelector('.k-sheet-act');
        function sync() {
          var now = online();
          if (act) act.hidden = !now;
          var b = el.querySelector('.k-sheet-body');
          if (!b || now === !!b.querySelector('.ct-slot')) return;
          if (!now) { form.num = val(el, 'cr-num'); form.exp = val(el, 'cr-exp'); b.innerHTML = offlineGroup(); return; }
          b.innerHTML = onlineBody();
          wirePhoto(el, 'cr-docphoto', t('crDocPhotoSlot'), 1400, form);
        }
        if (act) act.hidden = !on;
        wirePhoto(el, 'cr-docphoto', t('crDocPhotoSlot'), 1400, form);
        wireSave(h, { check: function () { return form.photo || (prev && prev.photo) || trim(val(el, 'cr-num')) ? '' : t('crNeedDoc'); }, save: save });
        off = watchLine(sync);
        function save() {
          if (!canDocs(ctx, d)) return false;
          return fresh('drivers', d).then(function (cur) {
            var rec = copyOf(cur), docs = copyOf(cur.docs || {});
            docs[kind] = docEntry(docs[kind], kind, form.photo, val(el, 'cr-num'), val(el, 'cr-exp'), ctx.user && ctx.user.id, ctx.now());
            rec.docs = docs;
            rec.updatedAt = ctx.now();
            return ctx.write('drivers', rec);
          }).then(function () {
            if (/^data:/i.test(form.photo) && root.Sync && typeof root.Sync.queuePhoto === 'function') root.Sync.queuePhoto('drivers', d.id, 'docs.' + kind + '.photo', form.photo);
            K().toast(t('crDocSaved'));
            h.close();
          });
        }
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== crewDocView ======================================================================================== */

  /* A paper on file, to be SEEN: its photo (front, and back when there is one), number, expiry and when it was added, with
     "Update this document" under them. Owner, 17 Dec: tapping a person's document only offered to update it, never to
     see it. A missing paper still opens crewDoc to be added. The aadhaar number is masked as the old app masked it. */
  function maskAadhaar(n) { var x = digits(n); return x.length < 5 ? '' : 'XXXX XXXX ' + x.slice(-4); }
  function isPdf(src) { return /^data:application\/pdf[;,]/i.test(src) || /\.pdf(?:$|[?#])/i.test(src); }
  function dayName(ms) { return K().day(ms, true); }
  function docImg(src, caption) {
    if (!src || typeof src !== 'string') return '';
    if (isPdf(src)) return '';
    return '<button type="button" class="cr-docimg" data-act="crDocBig" aria-expanded="false" aria-label="' + esc(caption) + '">' +
      '<img src="' + pic(src) + '" alt="" referrerpolicy="no-referrer"><span class="cr-docimg-c">' + esc(caption) + '</span></button>';
  }

  /* A paper that came as a PDF, as DigiLocker gives a licence: the older app took those, and the sheet said there was no
     photo. A page cannot draw one, so the phone's own reader opens it. One that never left the phone it was added on is in
     the record itself, and a browser goes to no such address: it is saved to the phone instead. */
  function docPdf(src, caption) {
    if (!src || typeof src !== 'string' || !isPdf(src)) return '';
    return '<a class="k-row k-row-tap cr-pdf" target="_blank" rel="noopener" href="' + pic(src) + '"' + (/^data:/i.test(src) ? ' download="' + esc(caption) + '.pdf"' : '') + '>' +
      '<span class="k-row-main"><span class="k-row-title">' + esc(t('crDocPdf')) + '</span></span><span class="k-row-r">' + esc(caption) + '</span></a>';
  }

  function docViewSpec(args, ctx) {
    var Kt = K(), d = personOf(ctx, args && args.crewId), kind = String(args && args.kind || 'license'), def = null;
    DOCS.forEach(function (x) { if (x.key === kind) def = x; });
    if (!d || !def) return noPerson('crewDocView', t('crDocLicence'));
    if (!canDocs(ctx, d)) return noOpen();
    var cur = (d.docs && d.docs[kind]) || null;
    if (!cur || (!cur.photo && !cur.number)) return docSpec(args, ctx);
    var now = ctx.now(), rws = [];
    var pics = docImg(cur.photo, t('crDocFront')) + docImg(cur.photoBack, t('crDocBackSide'));
    var pdfs = docPdf(cur.photo, t('crDocFront')) + docPdf(cur.photoBack, t('crDocBackSide'));
    if (cur.number) rws.push(Kt.row({ title: t('crNumber'), right: { text: kind === 'aadhaar' ? maskAadhaar(cur.number) : String(cur.number) } }));
    var exp = def.exp && cur.expiry ? asDate(cur.expiry) : null;
    if (exp) {
      var left = Math.ceil((exp.getTime() - now) / DAY);
      rws.push(Kt.row({ title: t('crDocValidTill'), sub: left < 0 ? t('crDocExpiredAgo', [-left]) : left === 0 ? t('crDocEndsToday') : left === 1 ? t('crDocDayLeft') : t('crDocDaysLeft', [left]),
        right: { text: dayName(exp.getTime()), tone: left < 0 ? 'red' : (left <= 30 ? 'amber' : undefined) } }));
    }
    if (typeof cur.at === 'number' && isFinite(cur.at)) {
      var who = '';
      if (cur.by) { var u = byId(ctx.rows('users') || [], cur.by); who = u ? String(u.name || u.id) : ''; }
      rws.push(Kt.row({ title: t('crDocAdded'), sub: who || undefined, right: { text: dayName(cur.at) } }));
    }
    /* the facts first (how long it is good for is what is asked most), then the pictures */
    var body = (rws.length ? Kt.group({ rows: rws }) : '') +
      (pdfs ? Kt.group({ rows: [pdfs] }) : '') +
      (pics ? '<div class="cr-docimgs">' + pics + '</div><p class="k-foot">' + esc(t(online() ? 'crDocTapBig' : 'crDocOffline')) + '</p>'
        : pdfs ? '' : Kt.group({ rows: [Kt.row({ title: { html: '<span class="k-muted">' + esc(t('crDocNoPhoto')) + '</span>' } })] }));
    return {
      name: 'crewDocView', title: t(def.word), sub: String(d.name || d.id), detent: 'large',
      body: body, actions: [Kt.button({ label: t('crDocUpdate'), act: 'crDocEdit', kind: 'secondary' })],
      onOpen: function (h) {
        Kt.on(h.el, 'crDocEdit', function () { h.close(); setTimeout(function () { ctx.open('crewDoc', { crewId: String(d.id), kind: kind }, null); }, 300); });
        /* A tap shows the picture whole, at the sheet's width; a second tap fits it again. In place, not in a third sheet:
           the kit holds two sheets, and a third would replace this one's content with no way back to it. */
        Kt.on(h.el, 'crDocBig', function (b) {
          var big = !/(^| )cr-docimg-big( |$)/.test(b.className);
          b.className = 'cr-docimg' + (big ? ' cr-docimg-big' : '');
          b.setAttribute('aria-expanded', big ? 'true' : 'false');
        });
      }
    };
  }

  /* ===== crewLeft =========================================================================================== */

  function leftSpec(args, ctx) {
    if (!ctx.can('manageDrivers')) return noOpen();
    var Kt = K(), d = personOf(ctx, args && args.crewId);
    if (!d) return noPerson('crewLeft', t('crLeft'));
    var form = { reason: '', rehire: '' }, reg = d.busId && !gone(d) ? busRegOf(ctx, d.busId) : '';
    function reasonChips() { return Kt.chips({ id: 'crReason', on: form.reason, items: REASONS.map(function (r) { return { id: r[0], label: t(r[1]) }; }) }); }
    function backChips() { return Kt.chips({ id: 'crBackAns', on: form.rehire, items: BACK.map(function (r) { return { id: r[0], label: t(r[1]) }; }) }); }
    var today = dayBox(ctx.now());
    var body = '<div class="k-section"><h2 class="k-section-t">' + esc(t('crWhy')) + '</h2></div><div data-crreason>' + reasonChips() + '</div>' +
      Kt.group({ rows: [Kt.field({ id: 'cr-day', label: t('crLastDay'), type: 'date', value: today })] }) +
      Kt.group({ head: t('crNote'), rows: [textArea('cr-lnote')] }) +
      '<div class="k-section"><h2 class="k-section-t">' + esc(t('crTakeBack')) + '</h2></div><div data-crback>' + backChips() + '</div>' +
      (reg ? '<p class="k-foot">' + esc(t('crComesOff', [d.name || d.id, reg])) + '</p>' : '');
    return {
      name: 'crewLeft', title: t('crLeft'), sub: String(d.name || d.id), detent: 'large', body: body, actions: [saveButton(t('crLeft'), t('crNeedWhy'))],
      onOpen: function (h) {
        var el = h.el;
        wireSave(h, { check: function () { return form.reason ? '' : t('crNeedWhy'); }, save: save });
        Kt.on(el, 'crReason', function (b) { form.reason = String(b.args); el.dispatchEvent(new root.Event('input', { bubbles: true })); });
        Kt.on(el, 'crBackAns', function (b) {
          form.rehire = form.rehire === String(b.args) ? '' : String(b.args);    // optional, so a second tap clears it
          var box = el.querySelector('[data-crback]'); if (box) box.innerHTML = backChips();
        });
        function save() {
          return fresh('drivers', d).then(function (cur) {
            var by = ctx.user && ctx.user.id, now = ctx.now(), log = leftLog(cur, by, now);
            var rec = leftPatch(cur, { reason: form.reason, day: val(el, 'cr-day'), note: val(el, 'cr-lnote'), rehire: form.rehire }, now);
            return ctx.write('drivers', rec).then(function () { return ctx.write('dutylog', log); });
          }).then(function () {
            savedToast('crLeftDone', [d.name || d.id]);
            h.close();
          });
        }
      }
    };
  }

  /* ===== archive and bring back (a dialog and a write; no sheet of their own) =============================== */

  function archivePerson(ctx, d) {
    var D = root.DB, all = function (s) { return Promise.resolve(D && typeof D.all === 'function' ? D.all(s) : ctx.rows(s)).then(null, function () { return []; }); };
    return Promise.all([all('trips'), all('jobcards')]).then(function (r) {
      var body = archiveBody(d, openWork(d, r[0], r[1]));
      return K().dialog({ title: t('crArchiveQ', [d.name || d.id]), body: body || undefined, ok: t('crArchive'), cancel: t('cancel'), danger: true });
    }).then(function (yes) {
      if (!yes) return;
      return fresh('drivers', d).then(function (cur) {
        var held = seatsOf(ctx) ? seatsOf(ctx).where(cur.id) : null;
        return ctx.write('drivers', archivePatch(cur, ctx.now())).then(function () {
          /* the seat is empty from now: one duty row, as the old app writes when a person's bus changes */
          if (held && cur.busId) return ctx.write('dutylog', dutyRow(cur, null, '', 'archived'));
        });
      }).then(function () { savedToast('crArchived', [d.name || d.id]); }, function () { K().toast(t('shNotSaved')); });
    });
  }

  function bringBack(ctx, d) {
    return K().dialog({ title: t('crBackQ', [d.name || d.id]), body: t('crLoginWorks'), ok: t('crBack'), cancel: t('cancel') }).then(function (yes) {
      if (!yes) return;
      return fresh('drivers', d).then(function (cur) {
        var busId = cur.status === 'archived' && cur.busId ? String(cur.busId) : null;
        var key = busId ? (roleOf(cur) === 'conductor' ? 'con' : (cur.driverSlot === 2 ? 'd2' : 'd1')) : null;
        var keep = !!busId && !holderOf(ctx, busId, key, cur.id);
        return ctx.write('drivers', backPatch(cur, ctx.now(), keep)).then(function () { if (keep) return seatPerson(ctx, busId, key, cur.id); });
      }).then(function () { savedToast('crIsBack', [d.name || d.id]); }, function () { K().toast(t('shNotSaved')); });
    });
  }

  function archiveSpec(args, ctx) {
    var d = personOf(ctx, args && args.crewId);
    if (!ctx.can('manageDrivers') || !d || gone(d)) return null;
    archivePerson(ctx, d);
    return null;
  }
  function backSpec(args, ctx) {
    var d = personOf(ctx, args && args.crewId);
    if (!ctx.can('manageDrivers') || !d || !gone(d)) return null;
    bringBack(ctx, d);
    return null;
  }

  /* ===== coachNote ========================================================================================== */

  function coachSpec(args, ctx) {
    if (!ctx.can('manageDrivers')) return noOpen();
    var Kt = K(), d = personOf(ctx, args && args.crewId), n = d ? draftOf(ctx.rows('coachai'), d.id) : null;
    if (!d || !n || !canLog(ctx, d)) return noPerson('coachNote', t('crCoach'));
    var hi = W.lang() === 'hi', mine = hi ? (n.hi || {}) : (n.en || {}), other = hi ? (n.en || {}) : (n.hi || {});
    function block(key, word) { return '<div class="fl-block"><div class="fl-block-t">' + esc(t(word)) + '</div><p class="fl-note">' + esc(mine[key] || other[key] || '') + '</p></div>'; }
    var wk = asDate(n.week), weekText = wk ? Kt.day(wk) : String(n.week || '');
    var on = online(), off = null;
    return {
      name: 'coachNote', title: t('crCoach'), sub: t('crWeekOf', [d.name || d.id, weekText]), detent: 'medium',
      body: on ? block('good', 'crWell') + block('fix', 'crFix') + block('tip', 'crTip') : offlineGroup(),
      actions: [Kt.button({ label: t('crSkip'), kind: 'secondary', act: 'crCoachSkip' }), Kt.button({ label: t('crApprove'), act: 'crCoachOk' })],
      onOpen: function (h) {
        var el = h.el, act = el.querySelector('.k-sheet-act'), busy = false;
        function sync() {
          var now = online();
          if (act) act.hidden = !now;
          var b = el.querySelector('.k-sheet-body');
          if (b) b.innerHTML = now ? block('good', 'crWell') + block('fix', 'crFix') + block('tip', 'crTip') : offlineGroup();
        }
        if (act) act.hidden = !on;
        off = watchLine(sync);
        function decide(b, decision) {
          if (busy || !online()) return;
          busy = true;
          var btns = el.querySelectorAll('.k-sheet-act .k-btn'), i;
          for (i = 0; i < btns.length; i++) btns[i].setAttribute('aria-disabled', 'true');
          var l = b.querySelector('span'); if (l) l.textContent = t('crSending');
          var s = root.Sync;
          Promise.resolve().then(function () { return s.coachDecide(n.id, decision); }).then(function () {
            K().toast(decision === 'approve' ? t('crSentTo', [d.name || d.id]) : t('crSkipped'));
            h.close();
            ctx.redraw();
          }, function () {
            busy = false;
            for (i = 0; i < btns.length; i++) btns[i].setAttribute('aria-disabled', 'false');
            if (l) l.textContent = t(decision === 'approve' ? 'crApprove' : 'crSkip');
            K().toast(t('shNotSaved'));
          });
        }
        Kt.on(el, 'crCoachOk', function (b) { decide(b, 'approve'); });
        Kt.on(el, 'crCoachSkip', function (b) { decide(b, 'skip'); });
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== crewNote, incident ================================================================================= */

  /* A review's people: the traced crew members that are in the crew bank, as ids. */
  function crewIdsOf(ctx, args) {
    if (args && args.crewId) return [String(args.crewId)];
    var all = rows(ctx, 'drivers'), out = [];
    (args && args.crewIds || []).forEach(function (id) { if (byId(all, id) && out.indexOf(String(id)) < 0) out.push(String(id)); });
    return out;
  }

  /* Two or more people on a review: ask which first, then open the real sheet. Returns true when it took over. */
  function pickFirst(sheetName, args, ctx, gate) {
    if (args && args.crewId) return false;
    var ids = crewIdsOf(ctx, args).filter(function (id) { return gate(personOf(ctx, id)); });
    if (ids.length === 1) { setTimeout(function () { ctx.open(sheetName, { crewId: ids[0], reviewId: args.reviewId }, null); }, 0); return true; }
    if (ids.length > 1) {
      K().picker({ title: t('crWho'), items: ids.map(function (id) { var p = personOf(ctx, id); return { id: id, title: String(p.name || p.id), sub: t(roleOf(p) === 'conductor' ? 'crConductor' : 'crDriver') }; }) })
        .then(function (it) { if (it) ctx.open(sheetName, { crewId: it.id, reviewId: args.reviewId }, null); });
      return true;
    }
    return true;
  }

  function scoreOf(ctx, id) {
    try {
      var F = root.NextFleet, CR = root.CrewRv, body = CR && CR.state ? CR.state().body : null;
      var sc = F && F.scores ? F.scores(typeof S !== 'undefined' ? S.cache : {}, ctx.now(), body)[id] : null;
      return sc && isNum(sc.score) ? sc.score : null;
    } catch (e) { return null; }
  }

  function noteSpec(args, ctx) {
    if (!ctx.can('crewNote')) return noOpen();
    if (!(args && args.crewId)) { pickFirst('crewNote', args, ctx, function (p) { return canLog(ctx, p); }); return null; }
    var Kt = K(), d = personOf(ctx, args.crewId);
    if (!d) return noPerson('crewNote', t('crSaid'));
    if (!canLog(ctx, d)) return noOpen();
    var kind = 'talked';
    function kindChips() { return Kt.chips({ id: 'crKind', on: kind, items: NOTE_KINDS.map(function (k) { return { id: k[0], label: t(k[1]) }; }) }); }
    var body = '<div class="k-section"><h2 class="k-section-t">' + esc(t('crKind')) + '</h2></div><div data-crkind>' + kindChips() + '</div>' +
      Kt.group({ rows: [textArea('cr-text', t('crSaidPh'))] }) + '<p class="k-foot">' + esc(t('crNoChange')) + '</p>';
    return {
      name: 'crewNote', title: t('crSaid'), sub: String(d.name || d.id), detent: 'medium', body: body, actions: [saveButton(t('crSaveNote'), t('crSaid'))],
      onOpen: function (h) {
        var el = h.el;
        wireSave(h, { check: function () { return trim(val(el, 'cr-text')) ? '' : t('crSaid'); }, save: save });
        Kt.on(el, 'crKind', function (b) { kind = String(b.args); });
        function save() {
          if (!canLog(ctx, d)) return false;
          var rec = noteRecord(d.id, kind, val(el, 'cr-text'), ctx.user && ctx.user.id, scoreOf(ctx, d.id), args.reviewId, ctx.now());
          return ctx.write('crewnotes', rec).then(function () { savedToast('crNoteSaved'); h.close(); });
        }
      }
    };
  }

  /* spec section 5: a write tests the capability again at the moment of writing, from the login as it is now, not as it was at open */
  function mayNow(cap) {
    var ok = false;
    try { ok = !!(root.App && root.App.context && root.App.context(false).can(cap)); } catch (e) { ok = false; }
    if (!ok) K().toast(t('shNoOpen'));
    return ok;
  }
  /* one listener per element and kind, however often onOpen runs on the same handle (the desk runs it again) */
  function onceOn(el, type, key, fn) {
    var m = el.__crW || (el.__crW = {});
    if (!m[key]) {
      m[key] = { fn: null };
      el.addEventListener(type, function (ev) { if (m[key].fn) m[key].fn(ev); });
    }
    m[key].fn = fn;
  }

  function incidentSpec(args, ctx) {
    if (!ctx.can('logIncident')) return noOpen();
    if (!(args && args.crewId)) { pickFirst('incident', args, ctx, function (p) { return !!p; }); return null; }
    var Kt = K(), d = personOf(ctx, args.crewId);
    if (!d) return noPerson('incident', t('crIncident'));
    var type = '';
    /* the bus (4.15): his seat's, one picked by its number, or none. `on` is the chip lit: 'seat', 'none' or 'pick'; nothing is lit with no seat */
    var seatBus = null;
    function findSeat() { var seat = seatsOf(ctx) ? seatsOf(ctx).where(d.id) : null; seatBus = seat ? busRow(ctx, seat.busId) : null; }
    findSeat();
    ensure(ctx, ['buses']);      /* the buses may not be read yet: the seat's chip and the picker need them */
    var bus = { on: seatBus ? 'seat' : '', id: seatBus ? String(seatBus.id) : null, reg: seatBus ? busReg(seatBus) : '' };
    var photos = [], picBad = false, saving = false;
    function kindChips() { return Kt.chips({ id: 'crInc', on: type, items: INC_KINDS.map(function (k) { return { id: k[0], label: t(k[1]) }; }) }); }
    function busChips() {
      var items = [];
      if (seatBus) items.push({ id: 'seat', label: t('peIncBusSeat', { reg: busReg(seatBus) }) });
      items.push({ id: 'none', label: t('peIncBusOther') });
      items.push({ id: 'pick', label: bus.on === 'pick' ? bus.reg : t('peIncFindBus') });
      return '<div class="in-chips">' + Kt.chips({ id: 'crBus', on: bus.on, items: items }) + '</div>';
    }
    function photoTiles() {
      var out = photos.map(function (p, i) {
        return '<button type="button" class="k-press" data-act="crPhotoDel" data-args="' + i + '" aria-label="' + esc(t('crIncPhotoN', { n: i + 1 })) + '"><img class="fl-thumb" src="' + pic(p) + '" alt=""></button>';
      }).join('');
      if (photos.length < INC_PHOTOS) out += '<label class="fl-add" aria-label="' + esc(t('crIncPhotoN', { n: photos.length + 1 })) + '">' + root.Icon('camera', 22) +
        '<input class="k-vh" type="file" accept="image/*" capture="environment" data-cr-photo></label>';
      return '<div class="fl-thumbs">' + out + '</div>' + Kt.picBad('cr-ibad', picBad);
    }
    var body = '<div class="k-section"><h2 class="k-section-t">' + esc(t('crWhat')) + '</h2></div><div data-crinc>' + kindChips() + '</div>' +
      '<div class="k-section"><h2 class="k-section-t">' + esc(t('peIncBus')) + '</h2></div><div data-crbus>' + busChips() + '</div>' +
      Kt.group({ rows: [Kt.field({ id: 'cr-cost', label: t('crCost'), inputmode: 'numeric', unit: '₹' })] }) +
      Kt.group({ head: t('crNote'), rows: [textArea('cr-inote')] }) +
      '<div class="k-section"><h2 class="k-section-t">' + esc(t('peIncPhotos')) + '</h2></div><div data-crphotos>' + photoTiles() + '</div>';
    return {
      name: 'incident', title: t('crIncident'), sub: String(d.name || d.id), detent: 'large', body: body, actions: [saveButton(t('crLogInc'), t('crNeedWhat'))],
      onOpen: function (h) {
        var el = h.el;
        function drawBus() { var n = el.querySelector('[data-crbus]'); if (n) n.innerHTML = busChips(); }
        function drawPhotos() { var n = el.querySelector('[data-crphotos]'); if (n) n.innerHTML = photoTiles(); }
        drawBus(); drawPhotos();     /* from the state now: the desk runs this again on the same handle */
        /* an Accident is a claim: a bus nobody chose is not saved as "no bus" without him saying so ("Not this bus"), spec 4.15 */
        var ws = wireSave(h, { check: function () { return !type ? t('crNeedWhat') : (type === 'accident' && !bus.on ? t('peIncFindBus') : ''); }, save: save });
        /* when the buses arrive: his seat's chip appears (only the chips are drawn again, never a field), unless a bus was already chosen */
        Promise.resolve(ctx.load(['buses'])).then(function () {
          findSeat();
          if (!bus.on && seatBus) { bus.on = 'seat'; bus.id = String(seatBus.id); bus.reg = busReg(seatBus); }
          drawBus(); ws.check();
        }, function () { /* the chips stay as they were; an Accident still asks for a bus */ });
        Kt.on(el, 'crInc', function (b) { type = String(b.args); el.dispatchEvent(new root.Event('input', { bubbles: true })); });
        Kt.on(el, 'crBus', function (b) {
          var pick = String(b.args), before = { on: bus.on, id: bus.id, reg: bus.reg };
          if (pick === 'seat') { bus.on = 'seat'; bus.id = String(seatBus.id); bus.reg = busReg(seatBus); }
          else if (pick === 'none') { bus.on = 'none'; bus.id = null; bus.reg = ''; }
          else {
            var items = rows(ctx, 'buses').map(function (x) { return { id: x.id, title: busReg(x), sub: String(x.model || '') }; })
              .sort(function (a, c) { return String(a.title).localeCompare(String(c.title)); });
            drawBus();
            Kt.picker({ title: t('peIncFindBus'), search: true, items: items }).then(function (it) {
              if (it) { bus.on = 'pick'; bus.id = String(it.id); bus.reg = String(it.title); } else { bus.on = before.on; bus.id = before.id; bus.reg = before.reg; }
              drawBus();
              if (it) el.dispatchEvent(new root.Event('input', { bubbles: true }));
            });
            return;
          }
          drawBus();
          el.dispatchEvent(new root.Event('input', { bubbles: true }));
        });
        onceOn(el, 'change', 'photo', function (ev) {
          var tg = ev.target;
          if (!tg || !tg.getAttribute || !tg.hasAttribute('data-cr-photo') || !tg.files || !tg.files[0]) return;
          var NJ = root.NextJob;
          if (!NJ || typeof NJ.shrink !== 'function') return;
          NJ.shrink(tg.files[0], 900).then(function (data) {
            picBad = !data;
            if (!data) { tg.value = ''; drawPhotos(); return; }
            if (photos.length >= INC_PHOTOS) return;
            photos.push(data); drawPhotos();
            el.dispatchEvent(new root.Event('input', { bubbles: true }));
          });
        });
        Kt.on(el, 'crPhotoDel', function (b) {
          var i = Number(b.args);
          Kt.dialog({ title: t('crIncPhotoN', { n: i + 1 }), ok: t('meInsRemoveYes'), cancel: t('cancel'), danger: true }).then(function (yes) {
            if (!yes || !photos[i]) return;
            photos.splice(i, 1); drawPhotos();
          });
        });
        function accidentSaved(rec) {
          h.clean();
          h.update(Kt.empty({ icon: 'check-circle', title: t('pcAccidentSaved') }));
          var a = el.querySelector('.k-sheet-act');
          if (a) a.innerHTML = Kt.button({ kind: 'secondary', label: t('pcNotNow'), act: 'crNotNow' }) + Kt.button({ label: t('pcPrepare'), act: 'crPrepare' });   /* one above the other: side by side the second does not fit at 360 px */
          Kt.on(el, 'crNotNow', function () { h.close(); });
          Kt.on(el, 'crPrepare', function (b) { App.swap(h, 'claim', { incidentId: rec.id }, { back: false, el: b }); });
        }
        function save() {
          if (saving) return false;
          if (!mayNow('logIncident')) return false;
          saving = true;
          var rec = incidentRecord(d.id, type, val(el, 'cr-cost'), val(el, 'cr-inote'), ctx.user && ctx.user.id, ctx.now(), bus.id, photos);
          var S = root.Sync;
          /* marked as this phone's in the very write that puts the bytes on the record, queued once it is written */
          if (rec.photos && S && typeof S.markTaken === 'function') rec.photos.forEach(function (p) { try { S.markTaken(rec, 'photos', p); } catch (e) { /* still on the record */ } });
          return ctx.write('incidents', rec).then(function () {
            if (rec.photos && S && typeof S.queuePhoto === 'function') rec.photos.forEach(function (p) { try { S.queuePhoto('incidents', rec.id, 'photos', p); } catch (e) { /* still on the record */ } });
            if (rec.type === 'accident') { accidentSaved(rec); return; }
            savedToast('crIncLogged'); h.close();
          }, function (e) { saving = false; throw e; });
        }
      }
    };
  }

  function busRow(ctx, id) {
    var l = rows(ctx, 'buses'), i;
    for (i = 0; i < l.length; i++) if (String(l[i].id) === String(id)) return l[i];
    return null;
  }
  function busReg(b) { return String(b && (b.regNo || b.id) || ''); }

  /* ===== rvNames ============================================================================================ */

  function queueOf(ctx) {
    return nameQueue(ctx.rows('rbassign'), ctx.rows('rbalias'), ctx.rows('rbaliasai'), rows(ctx, 'drivers'));
  }
  function arriving(ctx) { return ctx.arriving ? ctx.arriving() : ''; }
  /* untraced reviews on this bus: what a confirmed name would put a person on */
  function reviewsOn(reg) {
    var CR = root.CrewRv, body = CR && CR.state ? CR.state().body : null, n = 0, key = normReg(reg);
    if (body && Array.isArray(body.reviews)) body.reviews.forEach(function (r) { if (r && !(Array.isArray(r.crew) && r.crew.length) && normReg(r.regNo) === key) n++; });
    return n;
  }

  function namesSpec(args, ctx) {
    if (!ctx.can('manageDrivers')) return noOpen();
    var Kt = K();
    var off = null;
    ensure(ctx, ['drivers', 'buses', 'rbassign', 'rbalias', 'rbaliasai']);
    function cardHtml(q) {
      var wh = q.pick ? '<p class="fl-iwhat sh-wrap">' + esc((function () { var n = reviewsOn(q.reg); return n === 1 ? t('crSuggested1', [q.pickName]) : t('crSuggested', [q.pickName, n]); })()) + '</p>' : '';
      var yes = q.pick ? '<button type="button" class="fl-ib fl-ib-pass cr-wide" data-act="crYes" data-args="' + esc(q.id) + '">' + esc(t('crYes', [q.pickName])) + '</button>' : '';
      return '<div class="fl-icard" data-pair="' + esc(q.id) + '"><div class="fl-iname">' + esc('“' + q.typed + '”') + '</div>' + wh +
        '<div class="fl-ibtns">' + yes +
        '<button type="button" class="fl-ib" data-act="crElse" data-args="' + esc(q.id) + '">' + esc(t('crElse')) + '</button>' +
        '<button type="button" class="fl-ib" data-act="crNot" data-args="' + esc(q.id) + '">' + esc(t('crNotPerson')) + '</button></div></div>';
    }
    /* While the first copy of the data is arriving (app.js ctx.arriving) a name already answered may read as one that is
       not, and an empty list as all done: neither is drawn, and App makes the sheet again when the copy is here. */
    function bodyHtml() {
      var coming = arriving(ctx);
      if (!online()) return offlineGroup();
      if (coming) return Kt.skeleton(3);
      var q = queueOf(ctx), out = '', last = null;
      if (!q.length) return Kt.empty({ icon: 'check-circle', title: t('crAllDone') });
      q.slice(0, CAP).forEach(function (x) {
        if (x.reg !== last) { out += '<div class="k-section"><h2 class="k-section-t">' + esc(x.reg) + '</h2></div>'; last = x.reg; }
        out += cardHtml(x);
      });
      return out;
    }
    function subText() { return online() ? arriving(ctx) || t('crLeftN', [queueOf(ctx).length]) : undefined; }
    return {
      name: 'rvNames', title: t('crNames'), sub: subText(), detent: 'large', body: bodyHtml(),
      onOpen: function (h) {
        var el = h.el;
        function sync() { var b = el.querySelector('.k-sheet-body'); if (b) b.innerHTML = bodyHtml(); }
        off = watchLine(sync);
        function pairOf(b) { var id = String(b.args), q = queueOf(ctx), i; for (i = 0; i < q.length; i++) if (q[i].id === id) return q[i]; return null; }
        function answer(b, status, crewId) {
          var pair = pairOf(b), card = b.closest ? b.closest('.fl-icard') : null;
          if (!pair || !card) return;
          var btns = card.querySelectorAll('.fl-ib'), i;
          for (i = 0; i < btns.length; i++) btns[i].setAttribute('aria-disabled', 'true');
          ctx.write('rbalias', aliasRecord(pair, status, crewId, ctx.user && ctx.user.id, ctx.now())).then(function () {
            card.classList.add('sh-gone');
            /* The cards below move up by one, and the next is often under the finger by now: lifted, it answered the card
               after the one it came down on. Not under a press (kit.js afterPress). */
            setTimeout(function () { K().afterPress(function () {
              if (card.parentNode) card.parentNode.removeChild(card);
              var rest = queueOf(ctx).length, sub = el.querySelector('.k-sheet-sub');
              if (sub) sub.textContent = t('crLeftN', [rest]);
              if (!rest) { var body = el.querySelector('.k-sheet-body'); if (body) body.innerHTML = Kt.empty({ icon: 'check-circle', title: t('crAllDone') }); }
            }); }, 150);
          }, function () {
            for (i = 0; i < btns.length; i++) btns[i].setAttribute('aria-disabled', 'false');
            Kt.toast(t('shNotSaved'));
          });
        }
        Kt.on(el, 'crYes', function (b) { var p = pairOf(b); if (p && p.pick) answer(b, 'crew', p.pick); });
        Kt.on(el, 'crNot', function (b) { answer(b, 'generic', null); });
        Kt.on(el, 'crElse', function (b) {
          var p = pairOf(b);
          if (!p) return;
          var key = normReg(p.reg), onBus = [], seats = seatsOf(ctx);
          rows(ctx, 'buses').forEach(function (bus) { if (normReg(bus.regNo) === key && seats) { var s = seats.bus(String(bus.id)); ['d1', 'd2', 'con'].forEach(function (k) { if (s && s[k]) onBus.push(String(s[k].id)); }); } });
          var crew = rows(ctx, 'drivers').filter(function (x) { return !gone(x); }).sort(function (x, y) {
            var a = onBus.indexOf(String(x.id)) >= 0 ? 0 : 1, c = onBus.indexOf(String(y.id)) >= 0 ? 0 : 1;
            return a - c || String(x.name).localeCompare(String(y.name));
          });
          Kt.picker({ title: t('crElse'), search: true, items: crew.map(function (x) { return { id: String(x.id), title: String(x.name || x.id), sub: t(roleOf(x) === 'conductor' ? 'crConductor' : 'crDriver') }; }) })
            .then(function (it) { if (it) answer(b, 'crew', it.id); });
        });
      },
      onClose: function () { if (off) off(); }
    };
  }

  /* ===== slots, sheets ====================================================================================== */

  /* The buttons under a review card (the reviewActions hook, UI 5.9). '' when the review traces to nobody in the crew bank. */
  function reviewButtons(ctx, r) {
    var ids = [];
    ((r && r.crew) || []).forEach(function (c) { if (c && c.crewId !== undefined && c.crewId !== null && byId(rows(ctx, 'drivers'), c.crewId)) ids.push(String(c.crewId)); });
    if (!ids.length) return '';
    var args = { crewIds: ids, reviewId: r.id === undefined ? null : r.id }, out = '';
    function btn(sheet, word) {
      return '<button type="button" class="k-btn k-btn-plain" data-act="slot" data-args="' + esc(JSON.stringify({ sheet: sheet, args: args })) + '" data-json="1">' + esc(t(word)) + '</button>';
    }
    if (ctx.can('crewNote') && ids.some(function (id) { return canLog(ctx, personOf(ctx, id)); })) out += btn('crewNote', 'crSaid');
    if (ctx.can('logIncident')) out += btn('incident', 'crIncident');
    return out ? '<div class="cr-rv-a">' + out + '</div>' : '';
  }

  function define() {
    var A = root.App;
    if (!A || typeof A.defineSheet !== 'function') return;
    A.defineSheet('crewAdd', addSpec, { manageDrivers: { id: 'crew-add', where: 'sheet:crewAdd' } });
    A.defineSheet('crewDup', dupSpec);
    A.defineSheet('crewEdit', editSpec, { manageDrivers: { id: 'crew-edit', where: 'sheet:crewEdit' } });
    A.defineSheet('crewDoc', docSpec);
    A.defineSheet('crewDocView', docViewSpec);
    A.defineSheet('crewLeft', leftSpec);
    A.defineSheet('crewArchive', archiveSpec);
    A.defineSheet('crewBack', backSpec);
    A.defineSheet('coachNote', coachSpec);
    A.defineSheet('crewNote', noteSpec, { crewNote: { id: 'crew-note', where: 'sheet:crewNote' } });
    A.defineSheet('incident', incidentSpec, { logIncident: { id: 'crew-incident', where: 'sheet:incident' } });
    A.defineSheet('rvNames', namesSpec);

    var self = function (ctx, d) { var m = myCrew(ctx); return !!(m && d && String(m.id) === String(d.id)); };
    A.slot('peopleTool', { cap: 'manageDrivers', sheet: 'crewAdd', icon: 'plus', title: function () { return t('crAddPerson'); } });
    A.slot('peopleTop', { cap: 'manageDrivers', sheet: 'rvNames', icon: 'person', order: 10,
      title: function (ctx) {
        ensure(ctx, ['drivers', 'rbassign', 'rbalias', 'rbaliasai']);
        if (!online() || unread(ctx, 'rbassign') || unread(ctx, 'rbalias')) return null;
        return queueOf(ctx).length && !arriving(ctx) ? t('crNames') : null;
      },
      right: function (ctx) { return String(queueOf(ctx).length); } });
    A.slot('personNotes', { cap: 'crewNote', sheet: 'crewNote', icon: 'plus', order: 10,
      args: function (ctx, d) { return { crewId: String(d.id) }; },
      title: function (ctx, d) { return self(ctx, d) ? null : t('crSaid'); } });
    A.slot('personActions', [
      { cap: 'manageDrivers', sheet: 'coachNote', icon: 'chat', order: 10, args: function (ctx, d) { return { crewId: String(d.id) }; },
        title: function (ctx, d) { ensure(ctx, ['coachai']); return !self(ctx, d) && draftOf(ctx.rows('coachai'), d.id) ? t('crCoachRow') : null; },
        right: function () { return { text: t('crWaiting'), tone: 'amber' }; } },
      { cap: 'logIncident', sheet: 'incident', icon: 'warning', order: 20, args: function (ctx, d) { return { crewId: String(d.id) }; }, title: function () { return t('crIncident'); } },
      { cap: 'manageDrivers', sheet: 'crewEdit', icon: 'person', order: 30, args: function (ctx, d) { return { crewId: String(d.id) }; }, title: function () { return t('crEdit'); } },
      { cap: 'manageDrivers', sheet: 'crewLeft', order: 40, args: function (ctx, d) { return { crewId: String(d.id) }; }, title: function (ctx, d) { return d.status === 'left' ? null : t('crLeft'); } },
      { cap: 'manageDrivers', sheet: 'crewArchive', order: 50, args: function (ctx, d) { return { crewId: String(d.id) }; },
        title: function (ctx, d) { return gone(d) ? null : { html: '<span class="fl-danger">' + esc(t('crArchive')) + '</span>' }; } },
      { cap: 'manageDrivers', sheet: 'crewBack', order: 50, args: function (ctx, d) { return { crewId: String(d.id) }; }, title: function (ctx, d) { return gone(d) ? t('crBack') : null; } }
    ]);
  }
  define();

  var api = {
    reviewButtons: reviewButtons,
    duplicates: duplicates, addHint: addHint, joinerRecord: joinerRecord, editPatch: editPatch, docEntry: docEntry, leftPatch: leftPatch, leftLog: leftLog,
    archivePatch: archivePatch, backPatch: backPatch, openWork: openWork, archiveBody: archiveBody, noteRecord: noteRecord, incidentRecord: incidentRecord,
    seatPerson: seatPerson, unseatPerson: unseatPerson, archivePerson: archivePerson, bringBack: bringBack,
    draftOf: draftOf, nameQueue: nameQueue, aliasId: aliasId, aliasRecord: aliasRecord, canDocs: canDocs, canLog: canLog, normReg: normReg,
    specs: { crewAdd: addSpec, crewEdit: editSpec, crewDoc: docSpec, crewDocView: docViewSpec, crewLeft: leftSpec, coachNote: coachSpec, crewNote: noteSpec, incident: incidentSpec, rvNames: namesSpec, crewDup: dupSpec },
    CONTACTS: CONTACTS, SALARY_CAP: SALARY_CAP, DOCS: DOCS, _reset: function () { asked = {}; crewDupHook = null; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
