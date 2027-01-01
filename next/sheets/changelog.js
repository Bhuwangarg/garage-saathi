/* Saathi Next -- who changed what. Plain script, ES5; global NextChangelog. No stylesheet of its own: Kit rows only.
 * Words: prefix cl. Test: test_next_changelog.js (node), test_next_changelog_browser.js (in Chrome, against the server).
 * Spec: docs/v2/plan/saathi-next-changelog-{ux,ui}.md.
 *
 * WHAT IS HERE: the sheet `changes`, for viewAdoption (the owner). It asks the server's GET /changelog (Sync.changelog)
 * when it opens, when a filter changes and for each older page. The log is written by the server as each change is accepted
 * and no phone keeps a copy, so the sheet needs a signal; offline or a failed call says so, with a row to try again.
 *
 * Args: { store, recId } for one record (the fill sheet's "Show changes"), or nothing for everything (Me).
 *
 * NOTHING HERE IS PROGRAM TEXT. Each line carries what it is about (`about`: the bus and the day of a fill, a person's
 * name), the name of who did it as it was then, and each field as [was, now]. A list holds only what went and what came;
 * "(photo)" and "(changed)" stand for what the log does not copy; a paper's date is the field "docs/license/expiry".
 * A key with no word below is its own name in plain letters, and an id this device cannot name is never shown. */
var NextChangelog = (function (root) {
  'use strict';

  /* A record's fields, in the order a line names them, the ones people ask about first: key, English, Hindi. */
  var FIELDS = [
    ['litres', 'Litres', 'लीटर'], ['cost', 'Amount', 'रकम'], ['amount', 'Amount', 'रकम'], ['odometer', 'Km reading', 'किमी रीडिंग'],
    ['pin', 'PIN', 'PIN'], ['status', 'Status', 'स्थिति'], ['qty', 'Quantity', 'मात्रा'], ['at', 'Date', 'तारीख़'], ['busId', 'Bus', 'बस'],
    ['regNo', 'Registration', 'रजिस्ट्रेशन'], ['name', 'Name', 'नाम'], ['role', 'Role', 'पद'], ['problem', 'Fault', 'खराबी'],
    ['priority', 'Priority', 'कितना ज़रूरी'], ['assignees', 'Mechanics', 'मैकेनिक'], ['assignedTo', 'First mechanic', 'पहला मैकेनिक'],
    ['partsUsed', 'Parts used', 'लगे पुर्ज़े'], ['partRequests', 'Parts asked for', 'माँगे गए पुर्ज़े'], ['labourHours', 'Hours of work', 'काम के घंटे'],
    ['paymentStatus', 'Payment', 'भुगतान'], ['paidAt', 'Paid on', 'भुगतान की तारीख़'], ['paidBy', 'Paid by', 'किसने चुकाया'],
    ['allowance', 'Cash given', 'दिया गया कैश'], ['expenses', 'Expenses', 'खर्च'], ['full', 'Full tank', 'फ़ुल टैंक'],
    ['noKm', 'No km reading', 'किमी रीडिंग नहीं'], ['pump', 'Pump', 'पंप'], ['place', 'Place', 'जगह'],
    ['number', 'Number', 'नंबर'], ['start', 'Starts on', 'कब से शुरू'], ['expiry', 'Valid until', 'कब तक मान्य'], ['premium', 'Premium', 'प्रीमियम'],
    ['idv', 'IDV', 'IDV'], ['cover', 'Cover', 'कवर'], ['pdf', 'Policy copy', 'पॉलिसी की कॉपी'], ['policyInsurer', 'Insurer of a policy', 'पॉलिसी की बीमा कंपनी'],
    ['insurers', 'Insurers', 'बीमा कंपनियाँ'], ['lookAgain', 'Look again on', 'फिर कब देखें'], ['on', 'Marked', 'निशान लगा'], ['ok', 'In order', 'ठीक है'], ['running', 'Runs that night', 'उस रात चलेगी'],
    ['unitCost', 'Rate', 'भाव'], ['reorderLevel', 'Reorder at', 'कब मँगाएँ'], ['category', 'Group', 'समूह'], ['supplier', 'Supplier', 'सप्लायर'],
    ['vendorId', 'Supplier', 'सप्लायर'], ['billNo', 'Bill number', 'बिल नंबर'], ['billDate', 'Bill date', 'बिल की तारीख़'], ['lines', 'Items', 'सामान'],
    ['externalVendor', 'Outside workshop', 'बाहर की वर्कशॉप'], ['externalCost', 'Its bill', 'उसका बिल'],
    ['driverId', 'Driver', 'ड्राइवर'], ['crewId', 'Person', 'व्यक्ति'], ['userId', 'Login', 'लॉगिन'], ['partId', 'Part', 'पुर्ज़ा'],
    ['crewRole', 'Works as', 'काम'], ['driverSlot', 'Driver seat', 'ड्राइवर सीट'], ['phone', 'Phone', 'फ़ोन'], ['altPhone', 'Second phone', 'दूसरा फ़ोन'],
    ['license', 'Licence', 'लाइसेंस'], ['salaryMonthly', 'Salary', 'वेतन'], ['dob', 'Born', 'जन्म की तारीख़'], ['address', 'Address', 'पता'],
    ['bloodGroup', 'Blood group', 'ब्लड ग्रुप'], ['joinedAt', 'Joined', 'कब से'], ['leftAt', 'Left on', 'कब छोड़ा'], ['leftReason', 'Why they left', 'छोड़ने का कारण'],
    ['company', 'Company', 'कंपनी'], ['model', 'Model', 'मॉडल'], ['chassis', 'Chassis number', 'चेसिस नंबर'], ['engine', 'Engine number', 'इंजन नंबर'],
    ['serviceIntervalKm', 'Service every (km)', 'सर्विस हर (किमी)'], ['lastServiceOdo', 'Last service at (km)', 'पिछली सर्विस (किमी)'],
    ['lastServiceDate', 'Last service', 'पिछली सर्विस'], ['docs', 'Papers', 'कागज़'], ['odoBroken', 'Odometer not working', 'ओडोमीटर खराब'],
    ['system', 'Kind of fault', 'किस तरह की खराबी'], ['description', 'What happened', 'क्या हुआ'], ['downtimeHours', 'Hours it stood', 'कितने घंटे खड़ी रही'],
    ['towed', 'Towed', 'टो की गई'], ['jobId', 'Job card', 'जॉब कार्ड'], ['kind', 'Kind', 'प्रकार'], ['type', 'Kind', 'प्रकार'], ['state', 'State', 'हालत'],
    ['decision', 'Decision', 'फ़ैसला'], ['reason', 'Reason', 'कारण'], ['deleteReason', 'Why it was deleted', 'हटाने का कारण'],
    ['notes', 'Notes', 'नोट'], ['note', 'Note', 'नोट'], ['text', 'Note', 'नोट'], ['remark', 'Remark', 'टिप्पणी'],
    ['stops', 'Stops', 'स्टॉप'], ['beforePhotos', 'Photos before', 'पहले की फ़ोटो'], ['afterPhotos', 'Photos after', 'बाद की फ़ोटो'],
    ['billPhotos', 'Bill photos', 'बिल की फ़ोटो'], ['billPhoto', 'Bill photo', 'बिल की फ़ोटो'], ['photo', 'Photo', 'फ़ोटो'], ['photoBack', 'Photo of the back', 'पीछे की फ़ोटो'],
    ['photos', 'Photos', 'फ़ोटो'], ['selfie', 'Photo', 'फ़ोटो'],
    ['enterAt', 'Came in', 'कब आई'], ['startAt', 'Work started', 'काम शुरू'], ['completeAt', 'Work finished', 'काम पूरा'], ['outAt', 'Went out', 'कब गई'],
    ['closedAt', 'Closed', 'कब बंद हुआ'], ['closedBy', 'Closed by', 'किसने बंद किया'], ['verifiedAt', 'Signed off', 'कब जाँचा'],
    ['verifiedBy', 'Signed off by', 'किसने जाँचा'], ['startedAt', 'Started', 'कब शुरू हुआ'], ['reportedBy', 'Reported by', 'किसने बताया'],
    ['by', 'Logged by', 'दर्ज करने वाले'], ['loggedAt', 'Logged', 'कब दर्ज हुआ'], ['createdAt', 'Created', 'कब बना'], ['deletedAt', 'Deleted', 'कब हटाया'],
    ['deletedBy', 'Deleted by', 'किसने हटाया'],
    /* a job sent back, an Inbox row put away, and the crew's "not safe to drive" (saathi-next-follow-up) */
    ['reworks', 'Why it was sent back', 'वापस क्यों भेजा'], ['reworkCount', 'Times sent back', 'कितनी बार वापस आया'],
    ['until', 'Away until', 'कब तक अलग'], ['unsafe', 'Not safe to drive', 'चलाना सुरक्षित नहीं'],
    ['mark', 'Mark', 'हाज़िरी']
  ];
  /* What a kind of record is called in a line: English, Hindi. */
  var THINGS = {
    fuel: ['a diesel fill', 'डीज़ल फ़िल'], def: ['an AdBlue fill', 'AdBlue फ़िल'], buses: ['bus', 'बस'], drivers: ['crew', 'क्रू'],
    jobcards: ['a job card', 'जॉब कार्ड'], parts: ['a part', 'पुर्ज़ा'], breakdowns: ['a breakdown', 'ब्रेकडाउन'], vendors: ['supplier', 'सप्लायर'],
    purchases: ['a supplier\'s bill', 'सप्लायर का बिल'], trips: ['trip cash', 'ट्रिप का कैश'], gatechecks: ['a gate check', 'गेट चेक'],
    driverreports: ['a driver\'s report', 'ड्राइवर की रिपोर्ट'], gatepasses: ['a gate pass', 'गेट पास'], components: ['a fitted part', 'लगा हुआ पुर्ज़ा'],
    incidents: ['an incident', 'घटना'], claims: ['an insurance claim', 'बीमा क्लेम'], claimnotes: ['a note on a claim', 'क्लेम पर नोट'],
    policies: ['the insurance of a bus', 'बस का बीमा'], crewnotes: ['a note about a person', 'व्यक्ति पर नोट'],
    attendance: ['attendance', 'हाज़िरी'], dutylog: ['a seat on the duty board', 'ड्यूटी बोर्ड की सीट'], nightlist: ['the list of a night', 'एक रात की सूची'],
    ledger: ['a stock entry', 'स्टॉक एंट्री'], audits: ['a stock count', 'स्टॉक की गिनती'], routes: ['a route', 'रूट'],
    meta: ['the garage\'s settings', 'गैराज की सेटिंग'], inbox: ['an Inbox row', 'इनबॉक्स की लाइन'], users: ['a login', 'लॉगिन'], uploads: ['a stored photo or paper', 'रखी हुई फ़ोटो या काग़ज़'], rbalias: ['a name on redBus', 'redBus पर नाम'],
    triplog: ['a trip entry', 'ट्रिप एंट्री'], hazri: ['Hazri', 'हाज़िरी'], other: ['something else', 'कुछ और']
  };
  /* A value the app writes in one word of its own: English, Hindi. Any other of these is drawn in plain letters. */
  var SAID = {
    open: ['open', 'खुला'], 'in-progress': ['being worked on', 'काम चालू'], done: ['finished, waiting for sign-off', 'पूरा, जाँच बाकी'], verified: ['signed off', 'जाँचा गया'],
    active: ['working', 'काम पर'], left: ['left', 'छोड़ गए'], archived: ['put away', 'हटाकर रखा'], closed: ['closed', 'बंद'],
    released: ['let go', 'छोड़ी गई'], awaiting: ['waiting for the office', 'ऑफ़िस के इंतज़ार में'], approved: ['let go by the office', 'ऑफ़िस ने जाने दी'], held: ['held', 'रोकी गई'],
    paid: ['paid', 'चुकाया'], pending: ['unpaid', 'बाकी'], high: ['high', 'ज़रूरी'], medium: ['medium', 'सामान्य'], low: ['low', 'कम'],
    addressed: ['taken up', 'काम में लिया'], cancelled: ['taken back', 'वापस लिया'], requested: ['asked for', 'माँगा'], fulfilled: ['given', 'दिया'],
    out: ['out', 'बाहर'], returned: ['back', 'वापस आया'], 'in-service': ['fitted', 'लगा हुआ'], removed: ['taken off', 'उतारा हुआ'], 'sent-out': ['sent out', 'बाहर भेजा'],
    comp: ['comprehensive', 'कॉम्प्रिहेंसिव'], tp: ['third party only', 'सिर्फ़ थर्ड पार्टी'],
    refurbished: ['repaired', 'ठीक किया हुआ'], scrapped: ['scrapped', 'कबाड़'], cash: ['cash', 'कैश'], card: ['card', 'कार्ड'],
    driver: ['driver', 'ड्राइवर'], conductor: ['conductor', 'कंडक्टर'], mechanic: ['mechanic', 'मैकेनिक'], store: ['store', 'स्टोर'], supervisor: ['supervisor', 'सुपरवाइज़र'],
    crewmanager: ['crew manager', 'क्रू मैनेजर'], office: ['office', 'ऑफ़िस'], owner: ['owner', 'मालिक'],
    /* an Inbox row put away: its state, and what kind of row it was */
    away: ['put away', 'अलग रखा'], back: ['brought back', 'वापस लाया'], stock: ['stock short', 'स्टॉक कम'], pilferage: ['parts without a job', 'बिना जॉब के पुर्ज़े'],
    challan: ['challan', 'चालान'], busPaper: ['bus paper', 'बस का काग़ज़'], crewPaper: ['crew paper', 'क्रू का काग़ज़'], verifyJob: ['job to sign off', 'जाँच बाकी काम'],
    breakdown: ['breakdowns', 'ब्रेकडाउन'], seat: ['empty seats', 'खाली सीटें'], outsideUnit: ['part sent out', 'बाहर भेजा पुर्ज़ा'], oldBill: ['old bill', 'पुराना बिल']
  };

  var WORDS = {
    clLogTitle: { en: 'Change log', hi: 'बदलाव का रिकॉर्ड' },
    clTitleOne: { en: 'Changes to this record', hi: 'इस रिकॉर्ड में बदलाव' },
    clShow: { en: 'Show changes', hi: 'बदलाव देखें' },
    clAll: { en: 'All', hi: 'सब' },
    clKFuel: { en: 'Diesel', hi: 'डीज़ल' },
    clKDef: { en: 'AdBlue', hi: 'AdBlue' },
    clKBuses: { en: 'Buses', hi: 'बसें' },
    clKCrew: { en: 'Crew', hi: 'क्रू' },
    clKJobs: { en: 'Job cards', hi: 'जॉब कार्ड' },
    clKParts: { en: 'Parts', hi: 'पुर्ज़े' },
    clKMoney: { en: 'Money', hi: 'पैसा' },
    clKLogins: { en: 'Logins', hi: 'लॉगिन' },
    clKOther: { en: 'Other', hi: 'अन्य' },
    clPerson: { en: 'Person', hi: 'व्यक्ति' },
    clEveryone: { en: 'Everyone', hi: 'सभी' },
    clAdd: { en: '{0} added {1}', hi: '{0} ने जोड़ा: {1}' },
    clEdit: { en: '{0} changed {1}', hi: '{0} ने बदला: {1}' },
    clDelete: { en: '{0} deleted {1}', hi: '{0} ने हटाया: {1}' },
    clRestore: { en: '{0} restored {1}', hi: '{0} ने वापस जोड़ा: {1}' },
    clRemove: { en: '{0} removed {1}', hi: '{0} ने हटाया: {1}' },
    clPutBack: { en: '{0} put back {1}', hi: '{0} वापस लाए: {1}' },
    clGone: { en: 'A login that is gone', hi: 'हटाया हुआ लॉगिन' },
    clMoreF: { en: '+{0} more', hi: '+{0} और' },
    clNone: { en: 'No changes yet', hi: 'अभी कोई बदलाव नहीं' },
    clNoneF: { en: 'No changes match', hi: 'कोई बदलाव मेल नहीं खाता' },
    clSince: { en: 'Changes are kept since {0}.', hi: 'बदलाव {0} से रखे जा रहे हैं।' },
    clStarts: { en: 'The log starts with the next change.', hi: 'रिकॉर्ड अगले बदलाव से शुरू होगा।' },
    clOlder: { en: 'Show older changes', hi: 'पुराने बदलाव दिखाएँ' },
    clOlderWait: { en: 'Loading older changes', hi: 'पुराने बदलाव आ रहे हैं' },
    clOffline: { en: 'No signal. The change log is on the server.', hi: 'सिग्नल नहीं है। बदलाव का रिकॉर्ड सर्वर पर है।' },
    clFailed: { en: 'Could not load the change log ({0})', hi: 'बदलाव का रिकॉर्ड नहीं खुला ({0})' },
    clBlank: { en: 'empty', hi: 'खाली' },
    clYes: { en: 'yes', hi: 'हाँ' },
    clNo: { en: 'no', hi: 'नहीं' },
    clNothing: { en: 'none', hi: 'कोई नहीं' },
    clChanged: { en: 'changed', hi: 'बदला गया' },
    clAdded: { en: 'added', hi: 'जोड़ा' },
    clRemoved: { en: 'removed', hi: 'हटाया' },
    clCame: { en: 'added {0}', hi: 'जोड़ा {0}' },
    clWent: { en: 'removed {0}', hi: 'हटाया {0}' },
    clPhotoOne: { en: '1 photo', hi: '1 फ़ोटो' },
    clPhotoN: { en: '{0} photos', hi: '{0} फ़ोटो' },
    clItemOne: { en: '1 item', hi: '1 चीज़' },
    clItemN: { en: '{0} items', hi: '{0} चीज़ें' },
    clOf: { en: '{0}, {1}', hi: '{0}, {1}' },
    adPl_changes: { en: 'Change log', hi: 'बदलाव का रिकॉर्ड' }
  };
  FIELDS.forEach(function (f) { WORDS['clF_' + f[0]] = { en: f[1], hi: f[2] }; });
  Object.keys(THINGS).forEach(function (k) { WORDS['clThing_' + k] = { en: THINGS[k][0], hi: THINGS[k][1] }; });
  Object.keys(SAID).forEach(function (k) { WORDS['clV_' + k] = { en: SAID[k][0], hi: SAID[k][1] }; });
  W.register(WORDS);

  /* The chips. One can stand for several stores; "Other" is everything that no chip names. */
  var KINDS = [
    { id: 'all', word: 'clAll' },
    { id: 'fuel', word: 'clKFuel', stores: ['fuel'] },
    { id: 'def', word: 'clKDef', stores: ['def'] },
    { id: 'buses', word: 'clKBuses', stores: ['buses'] },
    { id: 'drivers', word: 'clKCrew', stores: ['drivers'] },
    { id: 'jobcards', word: 'clKJobs', stores: ['jobcards'] },
    { id: 'parts', word: 'clKParts', stores: ['parts'] },
    { id: 'money', word: 'clKMoney', stores: ['purchases', 'vendors', 'trips'] },
    { id: 'users', word: 'clKLogins', stores: ['users'] },
    { id: 'other', word: 'clKOther' }
  ];
  var PAGE = 200;
  /* no prototype: a record's field could be called "constructor" */
  var RANK = Object.create(null);
  FIELDS.forEach(function (f, i) { RANK[f[0]] = i; });
  function flags(names) { var o = Object.create(null); names.split(' ').forEach(function (n) { o[n] = true; }); return o; }
  var MONEY = flags('cost amount price total rate unitCost labourCost partsCost labourRate allowance externalCost salaryMonthly latePenalty latePenaltyCap ' +
    'dailyRevenue shrinkValue foundValue value subtotal premium idv');
  var DATES = flags('until at expiry dob date day billDate jobDate lastServiceDate lookAgain');
  var CODES = flags('status state priority crewRole role paymentStatus mode kind type cat system category crew cover');
  /* a key whose value is the id of something this device may know by name */
  var CREW = flags('driverId crewId conductorId'), PEOPLE = flags('by assignedTo userId conductorUserId');
  var DOC_WORD = { license: 'crDocLicence', aadhaar: 'crDocAadhaar', photo: 'crDocPhoto', pan: 'crDocPan', police: 'crDocPolice', medical: 'crDocMedical',
    insurance: 'baPaperIns', fitness: 'baPaperFit', puc: 'baPaperPuc', permit: 'baPaperPermit', 'road tax': 'baPaperTax' };

  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function arr(a) { return Array.isArray(a) ? a : []; }
  function blank(v) { return v === null || v === undefined || v === ''; }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function timeText(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }
  /* another part of the app's own word, where that part is loaded (all of them are, in the app) */
  function wordOr(id, other) { try { return W.t(id); } catch (e) { return other; } }
  /* "partsUsed", "in-progress", "road tax": the name itself, in plain letters */
  function plain(k) {
    var s = String(k).replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, function (m, a, b) { return a + ' ' + b.toLowerCase(); });
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  function find(list, id) {
    var l = arr(list), i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(id)) return l[i];
    return null;
  }
  function nameIn(list, id) { var x = find(list, id); return x && x.name ? String(x.name) : ''; }
  function regOf(id, c) { var b = find(c.buses, id); return b ? String(b.regNo || '') : ''; }
  /* who did it: their name as it is now, else as it was then */
  function whoOf(row, c) { return nameIn(c.users, row.by) || String(row.byName || '') || W.t('clGone'); }

  /* ===== Values ============================================================================================ */

  function rupees(v) {
    /* rounded as paise first: 12.999 is ₹13, not twelve rupees and a hundred paise */
    var u = root.NextToday && root.NextToday.util, all = Math.round(Math.abs(v) * 100), whole = Math.floor(all / 100), paise = all % 100;
    var s = u && u.group ? u.group(whole) : String(whole);
    return (v < 0 ? '−' : '') + '₹' + s + (paise ? '.' + pad2(paise) : '');
  }
  function when(ms, dayOnly) { var d = K().day(ms), t = timeText(ms); return dayOnly || t === '00:00' ? d : d + ' ' + t; }
  function ymd(s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s)); return m ? K().day(new Date(+m[1], +m[2] - 1, +m[3]).getTime()) : ''; }
  function isPhoto(v) { return typeof v === 'string' && (v === '(photo)' || /^(https?:|blob:|data:|\/uploads\/|\/photos\/)/.test(v)); }
  function isId(k, v) { return typeof v === 'string' && (/Ids?$/.test(k) || CREW[k] || PEOPLE[k] || /By$/.test(k)); }

  /* the name behind an id, or '' */
  function nameOfId(k, v, c) {
    if (k === 'busId' || k === 'from' || k === 'to') return regOf(v, c);
    if (k === 'incidentId') return regOf(((c.incidents || []).filter(function (i) { return i && i.id === v; })[0] || {}).busId, c);   // by its bus
    if (k === 'partId') return nameIn(c.parts, v);
    if (k === 'vendorId') return nameIn(c.vendors, v);
    if (CREW[k]) return nameIn(c.drivers, v);
    if (PEOPLE[k] || /By$/.test(k)) return nameIn(c.users, v) || nameIn(c.drivers, v);
    return '';
  }

  /* One value as a person reads it. null: there is one, and it cannot be named (a photo, an id, an object): the pair says
     then that it was added, changed or removed. */
  function valText(k, v, c) {
    if (blank(v) || (typeof v === 'number' && !isFinite(v))) return W.t('clBlank');
    if (v === true) return W.t('clYes');
    if (v === false) return W.t('clNo');
    if (typeof v === 'object' || v === '(changed)' || isPhoto(v)) return null;
    if (typeof v === 'number') {
      if (MONEY[k]) return rupees(v);
      if ((DATES[k] || /At$/.test(k)) && Math.abs(v) > 1e10) return when(v, k === 'expiry' || k === 'dob');
      var u = root.NextToday && root.NextToday.util;
      return u && u.group && v === Math.round(v) ? u.group(v) : String(v);
    }
    if (isId(k, v)) return nameOfId(k, v, c) || null;
    /* a code is written small; a group or a kind somebody typed ("AC", "Engine") keeps its own letters */
    if (CODES[k]) return SAID.hasOwnProperty(v) ? W.t('clV_' + v) : /^[A-Z][^_]*$/.test(v) ? v : lower(plain(v));
    return ymd(v) || String(v);
  }

  /* one entry of a list: its name, how many, for how much, and how it stands. '' when nothing of it can be named */
  function itemText(x, c) {
    if (typeof x === 'string') return isPhoto(x) || x === '(changed)' ? '' : nameOfId('userId', x, c) || (/^[a-z]{1,5}-\S{5,}$/.test(x) ? '' : x);
    if (!x || typeof x !== 'object') return '';
    var s = x.name || x.title || x.label || x.partName || (x.partId && nameIn(c.parts, x.partId)) || (x.userId && nameOfId('userId', x.userId, c)) ||
      (x.busId && regOf(x.busId, c)) || (x.cat || x.type ? valText('cat', x.cat || x.type, c) : '');
    if (!s && x.from) s = [regOf(x.from, c), regOf(x.to, c)].filter(Boolean).join(' → ');
    if (!s) return '';
    if (typeof x.qty === 'number') s += ' × ' + valText('qty', x.qty, c);
    var money = typeof x.amount === 'number' ? x.amount : x.cost;
    if (typeof money === 'number') s += ' ' + rupees(money);
    var stands = x.status ? valText('status', x.status, c) : null;
    return stands ? W.t('clOf', [s, stands]) : s;
  }
  /* A list: up to three of its entries by name, else how many. The log sends six at the most and then, as a number, how many
     more there were. */
  function listText(l, c) {
    /* the log adds that number only behind six entries (sync_server.py _cl_list): a short list of numbers is its entries */
    var more = l.length > 6 && typeof l[l.length - 1] === 'number' ? l[l.length - 1] : 0, items = more ? l.slice(0, -1) : l, n = items.length + more;
    if (!n) return W.t('clNothing');
    var names = items.map(function (x) { return itemText(x, c); });
    if (names.every(Boolean)) {
      return names.slice(0, 3).join(', ') + (n > 3 ? ', ' + W.t('clMoreF', [n - Math.min(3, names.length)]) : '');
    }
    var photos = items.every(isPhoto);
    return n === 1 ? W.t(photos ? 'clPhotoOne' : 'clItemOne') : W.t(photos ? 'clPhotoN' : 'clItemN', [n]);
  }

  /* ===== Fields ============================================================================================ */

  /* "docs/license/expiry": the last part is the field, what stands between says which paper, item or bus it is of */
  function pathOf(k) { var p = String(k).split('/'); return { top: p[0], of: p.slice(1, p.length > 2 ? -1 : undefined).join('/'), key: p.length === 2 ? p[0] : p[p.length - 1] }; }
  function fieldWord(k, c) {
    var p = pathOf(k), own = RANK[p.key] !== undefined ? W.t('clF_' + p.key) : plain(p.key), of = p.of;
    if (!of) return own;
    if (p.top === 'buses') of = regOf(of, c) || W.t('clF_busId');
    else if (p.top === 'items') of = wordOr('flGItem' + of.charAt(0).toUpperCase() + of.slice(1), plain(of));
    else of = DOC_WORD.hasOwnProperty(of.toLowerCase()) ? wordOr(DOC_WORD[of.toLowerCase()], plain(of)) : plain(of);
    return p.key === p.top ? of : W.t('clOf', [of, lower(own)]);
  }

  /* One field of a line, "Litres: 375 → 357". `side`: a new or deleted record has only one side to show. */
  function pairText(k, pair, c, side) {
    var was = arr(pair)[0], now = arr(pair)[1], key = pathOf(k).key, head = fieldWord(k, c) + ': ';
    if (Array.isArray(was) || Array.isArray(now)) {
      var a = arr(was), b = arr(now);
      if (side) return head + listText(a.length ? a : b, c);
      if (!a.length) return head + W.t('clCame', [listText(b, c)]);
      if (!b.length) return head + W.t('clWent', [listText(a, c)]);
      var x = listText(a, c), y = listText(b, c);
      return head + (x === y ? W.t('clChanged') : x + ' → ' + y);
    }
    var t0 = valText(key, was, c), t1 = valText(key, now, c);
    if (t0 === null || t1 === null) return head + W.t(blank(was) ? 'clAdded' : blank(now) ? 'clRemoved' : 'clChanged');
    if (side) return head + (blank(was) ? t1 : t0);
    if (blank(was)) return head + t1;
    return head + (t0 === t1 ? W.t('clChanged') : t0 + ' → ' + t1);         // moved by less than is shown: a second of a time
  }

  /* The fields a line names, in order. A new or deleted record leaves out what its title says already and who saved it. */
  function keysOf(row) {
    var f = row.fields || {}, about = row.about || {}, edit = row.action === 'edit';
    return Object.keys(f).filter(function (k) {
      if (edit) return true;
      var v = blank(arr(f[k])[1]) ? arr(f[k])[0] : arr(f[k])[1];
      return !(about.hasOwnProperty(k) || k === 'createdAt' || k === 'loggedAt' || k === 'deletedAt' || k === 'deletedBy' || (k === 'by' && v === row.by) ||
        (isId(k, v) && !nameOfId(k, v, cacheNow())));
    }).sort(function (a, b) {
      var x = RANK[pathOf(a).key], y = RANK[pathOf(b).key];
      if (x === undefined) x = FIELDS.length;
      if (y === undefined) y = FIELDS.length;
      return x - y || (a < b ? -1 : 1);
    });
  }

  /* "a diesel fill MP09AB1234 · 3 Dec", "a job card MP09AB1234 · Brake noise", "crew Ramesh" */
  function thingText(row, c) {
    var about = row.about || {}, said = [];
    /* a row of `meta` that says its kind is an Inbox row put away, not the garage's settings */
    var store = row.store === 'meta' && about.kind ? 'inbox' : row.store;
    var word = W.t(THINGS.hasOwnProperty(store) ? 'clThing_' + store : 'clThing_other');
    Object.keys(about).forEach(function (k) {
      var v = about[k], s = '';
      if (blank(v) || (k === 'kind' && about.label) || (k === 'regNo' && row.store !== 'dutylog' && said.length)) return;
      if (isId(k, v)) s = nameOfId(k, v, c);
      else if (store === 'inbox' && k === 'type' && DOC_WORD.hasOwnProperty(String(v).toLowerCase())) s = wordOr(DOC_WORD[String(v).toLowerCase()], plain(v));   // which paper
      else if (typeof v === 'number' && Math.abs(v) > 1e10) s = when(v, true);
      else s = ymd(v) || (CODES[k] ? valText(k, v, c) || '' : String(v));   // a code it cannot say is left out
      if (s.length > 44) s = s.slice(0, 42) + '…';
      if (s) said.push(s);
    });
    return word + (said.length ? ' ' + said.join(' · ') : '');
  }

  /* ===== Drawing =========================================================================================== */

  var ACTION = { add: 'clAdd', edit: 'clEdit', delete: 'clDelete', restore: 'clRestore' };
  /* a fill is Removed and Put back in the diesel calendar (dieselcal.js dcRemovedHead, dcPutBack), and here in the same words */
  var FILL = { delete: 'clRemove', restore: 'clPutBack' };

  /* the row for one change: title, up to three field pairs, the time; tapped open, every field on a line of its own */
  function rowFor(row, c, open) {
    var K1 = K(), keys = keysOf(row), side = row.action === 'add' || row.action === 'delete' || row.action === 'restore';
    var said = (row.store === 'fuel' || row.store === 'def') && FILL[row.action];
    var title = W.t(said || ACTION[row.action] || 'clEdit', [whoOf(row, c), thingText(row, c)]);
    function pair(k) {
      var p = arr(row.fields[k]);
      return pairText(k, p, c, side && (blank(p[0]) || blank(p[1]) || (Array.isArray(p[0]) && (!p[0].length || !arr(p[1]).length))));
    }
    var head = { act: 'clRow', args: row.id, title: title, right: { text: timeText(row.at) } };
    if (open && keys.length) {
      return K1.row(head) + keys.map(function (k) {
        return '<div class="k-row"><span class="k-row-main"><span class="k-row-sub sh-wrap">' + esc(pair(k)) + '</span></span></div>';
      }).join('');
    }
    var sub = keys.slice(0, 3).map(pair).join(' · ') + (keys.length > 3 ? ' · ' + W.t('clMoreF', [keys.length - 3]) : '');
    /* wrapped: cut at the end of one line, a phone showed the first field and not the rest */
    if (sub) head.sub = { html: '<span class="sh-wrap">' + esc(sub) + '</span>' };
    return K1.row(head);
  }

  /* the list, grouped by day, newest first */
  function listHtml(rows, c, ui) {
    var out = '', day = null, dayMs = 0, buf = [];
    function flush() { if (buf.length) out += K().group({ head: K().day(dayMs), rows: buf }); buf = []; }
    rows.forEach(function (r) {
      var k = dayKey(r.at);
      if (k !== day) { flush(); day = k; dayMs = r.at; }
      buf.push(rowFor(r, c, ui.open === r.id));
    });
    flush();
    return out;
  }

  /* Whom the list can be asked for: those in what has come first, then everybody else with a login, by name. */
  function people(rows, c) {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (r.by && !seen[r.by]) { seen[r.by] = true; out.push({ id: r.by, title: whoOf(r, c) }); } });
    var rest = arr(c.users).filter(function (u) { return u && u.name && !u._deleted && !seen[u.id]; })
      .map(function (u) { return { id: u.id, title: String(u.name) }; });
    return out.concat(rest.sort(function (a, b) { return a.title.localeCompare(b.title); }));
  }

  function sinceText(since) { return since ? W.t('clSince', [K().day(since)]) : W.t('clStarts'); }
  function troubleRow(st, act) { return K().error({ act: act, title: st.why === 'offline' ? W.t('clOffline') : W.t('clFailed', [st.code]) }); }

  function headHtml(st) {
    if (st.one) return '';
    return K().chips({ id: 'clKind', on: st.ui.kind, items: KINDS.map(function (k) { return { id: k.id, label: W.t(k.word) }; }) }) +
      K().group({ rows: [K().row({ act: 'clWho', title: W.t('clPerson'), right: { text: st.ui.by ? st.ui.byName || W.t('clGone') : W.t('clEveryone') }, chevron: true })] });
  }
  function bodyHtml(st) {
    var K1 = K(), ui = st.ui, rows = arr(st.rows), out = headHtml(st);
    if (st.state === 'loading') return out + K1.skeleton(4);
    if (st.state === 'trouble') return out + troubleRow(st, 'clRetry');
    if (!rows.length) return out + K1.empty({ icon: 'clock', title: W.t(ui.kind !== 'all' || ui.by ? 'clNoneF' : 'clNone'), sub: sinceText(st.since) });
    out += listHtml(rows, cacheNow(), ui);
    if (!st.more) return out + '<p class="k-foot">' + esc(sinceText(st.since)) + '</p>';
    if (st.older === 'trouble') return out + troubleRow(st, 'clOlder');
    return out + '<button type="button" class="k-btn k-btn-plain n4-more" data-act="clOlder"' + (st.older === 'loading' ? ' aria-disabled="true"' : '') + '>' +
      esc(W.t(st.older === 'loading' ? 'clOlderWait' : 'clOlder')) + '</button>';
  }

  /* ===== Asking ============================================================================================ */

  /* what is asked of the server: one record, or the kind and the person chosen; `last` is the last row shown, for more */
  function query(st, last) {
    var q = { limit: PAGE };
    if (st.one) { q.store = st.one.store; q.id = st.one.recId; }
    else {
      var k = KINDS.filter(function (x) { return x.id === st.ui.kind; })[0] || KINDS[0];
      if (k.stores) q.store = k.stores.join(',');
      if (k.id === 'other') q.not = KINDS.reduce(function (all, x) { return all.concat(x.stores || []); }, []).join(',');
      if (st.ui.by) q.by = st.ui.by;
    }
    if (last) { q.before = last.at; q.last = last.id; }
    return q;
  }

  /* the names to choose from, those holding what was typed in the box (case and spaces aside) */
  function whoList(items, typed) {
    var flat = function (s) { return String(s).toLowerCase().replace(/\s+/g, ''); }, n = flat(typed);
    var rows = items.filter(function (it) { return !n || flat(it.title).indexOf(n) >= 0; })
      .map(function (it) { return K().row({ act: 'clPick', args: String(it.id), title: it.title }); });
    return K().group({ rows: rows.length ? rows : [K().row({ title: W.t('kitNoResults', [typed]) })] });
  }

  function changesSpec(args, ctx) {
    var K1 = K();
    if (!ctx.can('viewAdoption')) {
      return { name: 'changes', title: W.t('clLogTitle'), detent: 'large', body: K1.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
    }
    var st = { state: 'loading', older: '', rows: [], more: false, since: null, why: '', code: 0, seq: 0, closed: false,
      one: args && args.store && args.recId ? { store: String(args.store), recId: String(args.recId) } : null,
      ui: { kind: 'all', by: '', byName: '', open: null } };
    return {
      name: 'changes', title: W.t(st.one ? 'clTitleOne' : 'clLogTitle'), detent: 'large', body: bodyHtml(st), page: !!(args && args.page),
      onClose: function () { st.closed = true; },
      onOpen: function (h) {
        st.closed = false;                        // the desk opens it again from this same spec
        var step = null, items = [];              // the person list, while it stands in place of the log
        function draw() { if (!st.closed && !(step && step.on())) h.update(bodyHtml(st)); }
        /* `last`: the page after it; without one, from the top */
        function ask(last) {
          var my = ++st.seq, S = root.Sync;
          if (last) st.older = 'loading'; else { st.state = 'loading'; st.older = ''; }
          draw();
          function trouble(why, code) {
            st.why = why; st.code = code || 0;
            if (last) st.older = 'trouble'; else st.state = 'trouble';
          }
          /* put on the page when nobody is pressing: a row opened meanwhile must not move from under the finger */
          function done(r) {
            if (st.closed || my !== st.seq) return;
            if (r && r.ok && r.body) {
              st.rows = last ? st.rows.concat(arr(r.body.rows)) : arr(r.body.rows);
              st.more = !!r.body.more && !!st.rows.length; st.since = r.body.since || null;
              st.state = 'ready'; st.older = '';
            } else trouble(r && r.failed ? 'failed' : 'offline', r && r.failed);
            draw();
          }
          function later(r) { if (K1.afterPress) K1.afterPress(function () { done(r); }); else done(r); }
          Promise.resolve(S && typeof S.changelog === 'function' ? S.changelog(query(st, last)) : null).then(later, function () { later(null); });
        }
        K1.on(h.el, 'clKind', function (b) { st.ui.kind = String(b.args || 'all'); st.ui.open = null; ask(); });
        K1.on(h.el, 'clRetry', function () { ask(); });
        K1.on(h.el, 'clOlder', function () { if (st.older !== 'loading' && st.rows.length) ask(st.rows[st.rows.length - 1]); });
        K1.on(h.el, 'clRow', function (b) { st.ui.open = st.ui.open === b.args ? null : b.args; draw(); });
        /* a step inside this sheet, not the kit's picker: opened from Me the log is already the second sheet, and a third
           would take its place (kit.js replaceTop) */
        K1.on(h.el, 'clWho', function () {
          items = [{ id: '', title: W.t('clEveryone') }].concat(people(st.rows, cacheNow()));
          var box = items.length > 8 ? K1.search({ id: 'cl-q', placeholder: W.t('clPerson') }) : '';
          step = root.NextStep.open(h, { body: box + '<div id="cl-who">' + whoList(items, '') + '</div>', onBack: function () { step = null; draw(); } });
          var q = h.el.querySelector('#cl-q');
          if (q) q.addEventListener('input', function () { h.el.querySelector('#cl-who').innerHTML = whoList(items, q.value); });
        });
        K1.on(h.el, 'clPick', function (b) {
          var pick = items.filter(function (x) { return String(x.id) === String(b.args || ''); })[0];
          if (!pick || !step) return;
          st.ui.by = String(pick.id || ''); st.ui.byName = st.ui.by ? String(pick.title) : ''; st.ui.open = null;
          step.end();
          ask();
        });
        /* names, for lines about what this device has not read yet; the list is drawn again with them, and not under a finger */
        function named() { if (st.state === 'ready') draw(); }
        if (ctx.load) Promise.resolve(ctx.load(['users', 'buses', 'drivers', 'parts', 'vendors', 'incidents'])).then(function () { if (K1.afterPress) K1.afterPress(named); else named(); }, function () {});
        ask();
      }
    };
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('changes', changesSpec, { viewAdoption: { id: 'changes-open', where: 'sheet:changes' } });
  }
  /* "Show changes" on a diesel or AdBlue fill's sheet, under "Edit this fill" (ui 4), and at the end of that form itself,
     where it opens as a page so that what was typed stays under it (diesel calendar, D18) */
  if (typeof App !== 'undefined' && App.slot) {
    ['fillActions', 'fuelEditMore'].forEach(function (slot) {
      App.slot(slot, {
        cap: 'viewAdoption', title: function () { return W.t('clShow'); }, icon: 'clock', sheet: 'changes', order: 20, control: 'fuel-changes',
        args: function (ctx, rec) { var a = { store: rec.kind, recId: rec.id }; if (slot === 'fuelEditMore') a.page = true; return a; }
      });
    });
  }

  var api = { changesSpec: changesSpec, rowFor: rowFor, thingText: thingText, pairText: pairText, valText: valText, fieldWord: fieldWord, query: query,
    bodyHtml: bodyHtml, people: people, THINGS: THINGS, KINDS: KINDS, PAGE: PAGE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextChangelog = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
