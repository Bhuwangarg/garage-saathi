/* Saathi Next words: the one lookup every fixed word in next/ is read through. Plain script, ES5, one global (W).
 * Test: test_next_kit.js. Spec: saathi-next-ui.md section 8.4.
 *
 * It keeps the three-state contract v2/ui/words.js has, because that contract is a business rule and not markup:
 * a missing Hindi word must never be indistinguishable from a present one.
 *     translated    `hi` is a non-empty string    the Hindi is drawn
 *     pending       `hi` is ''                     the English is drawn in Hindi mode, and W.missing() names it
 *     unregistered  no such id                     W.t() throws at the first call, loudly
 *
 * Every slice registers its own words at load (W.register); this file registers the ones the kit itself draws
 * and the shared words of section 8.4 (tab titles, sign-in, roles). Registering an id twice with a different
 * value throws: one word, one place. Registering it twice with the same value is a no-op, so a test that
 * loads two slices can load this file twice.
 *
 * The kit's words are all translated. Those marked "draft" in section 8.4, and every Hindi word below that
 * the table did not give, are the author's and go to the owner's review list; nothing here is pending.
 *
 * Loaded before or after kit.js, it makes no difference: kit.js only reads W when something is drawn. */
var W = (function () {
  'use strict';
  var table = {};
  var lang = null;

  function readLang() {
    var l = null;
    try { l = typeof localStorage !== 'undefined' ? localStorage.getItem('nextLang') : null; } catch (e) { l = null; }
    return l === 'hi' ? 'hi' : 'en';
  }

  function register(t) {
    Object.keys(t).forEach(function (id) {
      var w = t[id];
      if (!w || typeof w.en !== 'string' || w.en === '') throw new Error('W.register: ' + id + ' has no English');
      if (typeof w.hi !== 'string') throw new Error('W.register: ' + id + ' has no Hindi key (use \'\' for pending)');
      var old = table[id];
      if (old) {
        if (old.en === w.en && old.hi === w.hi) return;
        throw new Error('W.register: ' + id + ' is already registered with different words');
      }
      table[id] = { en: w.en, hi: w.hi };
    });
  }

  function t(id, args) {
    var w = table[id];
    if (!w) throw new Error('W.t: unregistered word "' + id + '"');
    var s = (W.lang() === 'hi' && w.hi) ? w.hi : w.en;
    if (args === undefined || args === null) return s;
    if (typeof args !== 'object') args = [args];
    return s.replace(/\{(\w+)\}/g, function (m, k) { return args[k] === undefined ? m : String(args[k]); });
  }

  /* The same word in a language the caller names, whatever the app is set to: a WhatsApp message carries both, because
     the sender's language is not the reader's, and a file for Excel is English. */
  function tIn(l, id, args) {
    var w = table[id];
    if (!w) throw new Error('W.tIn: unregistered word "' + id + '"');
    var s = (l === 'hi' && w.hi) ? w.hi : w.en;
    if (args === undefined || args === null) return s;
    if (typeof args !== 'object') args = [args];
    return s.replace(/\{(\w+)\}/g, function (m, k) { return args[k] === undefined ? m : String(args[k]); });
  }

  function getLang() {
    if (lang === null) lang = readLang();
    return lang;
  }

  function setLang(l) {
    if (l !== 'en' && l !== 'hi') throw new Error('W.setLang: "' + l + '" is not en or hi');
    lang = l;
    try { if (typeof localStorage !== 'undefined') localStorage.setItem('nextLang', l); } catch (e) { /* private mode: the choice lasts this session */ }
    if (typeof document !== 'undefined') document.documentElement.lang = l;
  }

  function missing() {
    return Object.keys(table).filter(function (id) { return table[id].hi === ''; });
  }

  function all() {
    var o = {};
    Object.keys(table).forEach(function (id) { o[id] = { en: table[id].en, hi: table[id].hi }; });
    return o;
  }

  return { register: register, t: t, tIn: tIn, lang: getLang, setLang: setLang, missing: missing, all: all };
}());

W.register({
  /* section 8.4: chrome shared by every screen */
  today: { en: 'Today', hi: 'आज' },
  inbox: { en: 'Inbox', hi: 'इनबॉक्स' },
  money: { en: 'Money', hi: 'पैसा' },
  fleet: { en: 'Fleet', hi: 'बेड़ा' },
  yard: { en: 'Yard', hi: 'यार्ड' },
  tonight: { en: 'Tonight', hi: 'आज रात' },
  people: { en: 'People', hi: 'लोग' },
  myWork: { en: 'My work', hi: 'मेरा काम' },
  counter: { en: 'Counter', hi: 'काउंटर' },
  buses: { en: 'Buses', hi: 'बसें' },
  fuel: { en: 'Fuel', hi: 'ईंधन' },
  fleetStock: { en: 'Stock', hi: 'स्टॉक' },
  reviews: { en: 'Reviews', hi: 'रिव्यू' },
  insurance: { en: 'Insurance', hi: 'बीमा' },
  thisMonth: { en: 'This month', hi: 'इस माह' },
  lastMonth: { en: 'Last month', hi: 'पिछला माह' },
  threeMonths: { en: '3 months', hi: '3 माह' },
  year: { en: 'Year', hi: 'साल' },
  inTheYard: { en: 'In the yard', hi: 'यार्ड में' },
  away: { en: 'Away', hi: 'बाहर' },
  doneToday: { en: 'Done today', hi: 'आज पूरे' },
  getStarted: { en: 'Get started', hi: 'शुरू करें' },
  whoAreYou: { en: 'Who are you?', hi: 'आप कौन हैं?' },
  searchYourName: { en: 'Search your name', hi: 'नाम खोजें' },
  welcomeBack: { en: 'Welcome back, {name}', hi: 'फिर से स्वागत है, {name}' },
  notYou: { en: 'Not {name}?', hi: '{name} नहीं?' },
  someoneElse: { en: 'Someone else', hi: 'कोई और' },
  wrongPasscode: { en: 'Wrong passcode', hi: 'गलत पासकोड' },
  checking: { en: 'Checking', hi: 'जाँच हो रही है' },
  back: { en: 'Back', hi: 'वापस' },
  cancel: { en: 'Cancel', hi: 'रद्द' },
  signOut: { en: 'Sign out', hi: 'लॉगआउट' },
  checkIn: { en: 'Check in', hi: 'हाज़िरी लगाएं' },
  language: { en: 'Language', hi: 'भाषा' },
  seeAll: { en: 'See all', hi: 'सब देखें' },
  justNow: { en: 'just now', hi: 'अभी' },
  minAgo: { en: '{0} min ago', hi: '{0} मिनट पहले' },
  hAgo: { en: '{0} h ago', hi: '{0} घंटे पहले' },
  somethingWrong: { en: 'Something is wrong with my bus', hi: 'मेरी बस में समस्या बताएं' },
  reportSent: { en: 'Report sent', hi: 'रिपोर्ट भेज दी' },
  send: { en: 'Send', hi: 'भेजें' },
  waitingAtCounter: { en: 'Waiting at the counter', hi: 'काउंटर पर इंतज़ार में' },
  issueAPart: { en: 'Issue a part', hi: 'पुर्जा दीजिए' },
  stockArrived: { en: 'Stock arrived', hi: 'स्टॉक आया' },
  photographBill: { en: 'Photograph the bill', hi: 'बिल की फ़ोटो लीजिए' },
  roleOwner: { en: 'Owner', hi: 'मालिक' },
  roleSupervisor: { en: 'Supervisor', hi: 'सुपरवाइज़र' },
  roleCrewManager: { en: 'Crew manager', hi: 'क्रू मैनेजर' },
  roleStore: { en: 'Store', hi: 'स्टोर' },
  roleMechanic: { en: 'Mechanic', hi: 'मैकेनिक' },
  roleDriver: { en: 'Driver', hi: 'ड्राइवर' },
  roleConductor: { en: 'Conductor', hi: 'कंडक्टर' },
  roleOffice: { en: 'Office', hi: 'ऑफिस' },

  /* A bus's five papers. busadmin.js's paper sheet, the bus sheet and the bus list (fleet.js) and the Inbox all name
     them, so they are here, on every page whatever sheets it loaded, under the ids busadmin.js first gave them. A
     paper's record keeps the English name it was saved under ("puc", "Road tax"): these are what is drawn. */
  baPaperIns: { en: 'Insurance', hi: 'बीमा' },
  baPaperFit: { en: 'Fitness', hi: 'फ़िटनेस' },
  baPaperPuc: { en: 'PUC', hi: 'PUC' },
  baPaperPermit: { en: 'Permit', hi: 'परमिट' },
  baPaperTax: { en: 'Road tax', hi: 'रोड टैक्स' },

  /* Go or hold is decided on the Inbox's sheet of a gate check and on Tonight's, and both say these: the check is no
     longer waiting (the Inbox's word, under the id it gave it), and it is not the check the person looked at. */
  n4Gone: { en: 'This has already been decided.', hi: 'इसका फ़ैसला हो चुका है।' },
  gateSentAgain: { en: 'This check was sent again after you opened it. Look at it again, then decide.', hi: 'यह जाँच आपके खोलने के बाद फिर से भेजी गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' },

  /* the kit's own words (draft Hindi, for the owner's review list) */
  kitClose: { en: 'Close', hi: 'बंद करें' },
  kitBackTo: { en: 'Back to {0}', hi: '{0} पर वापस' },
  kitProfile: { en: 'Your profile', hi: 'आपकी प्रोफ़ाइल' },
  kitLoading: { en: 'Loading', hi: 'लोड हो रहा है' },
  kitTapRetry: { en: 'Tap to try again', hi: 'फिर कोशिश करने के लिए छुएं' },
  kitNotYet: { en: 'Something on this form is still missing. Check each field.', hi: 'इस फ़ॉर्म में कुछ अभी बाकी है। हर खाना देखें।' },
  kitWentWrong: { en: 'Something went wrong. Try again. If it keeps happening, tell the office.', hi: 'कुछ गड़बड़ हुई। फिर कोशिश करें। बार-बार हो तो ऑफ़िस को बताएं।' },
  kitDelete: { en: 'Delete the last digit', hi: 'आख़िरी अंक मिटाएं' },
  kitDigits: { en: '{0} of {1} digits entered', hi: '{1} में से {0} अंक डाले' },
  kitClear: { en: 'Clear', hi: 'मिटाएं' },
  kitChoose: { en: 'Choose', hi: 'चुनें' },
  kitNoResults: { en: 'No results for "{0}"', hi: '"{0}" नहीं मिला' },
  kitDiscardTitle: { en: 'Discard this?', hi: 'इसे छोड़ दें?' },
  kitDiscardMsg: { en: 'What you typed will be lost.', hi: 'जो आपने लिखा है वह मिट जाएगा।' },
  kitKeepEditing: { en: 'Keep editing', hi: 'लिखते रहें' },
  kitDiscard: { en: 'Discard', hi: 'छोड़ें' },
  kPicBad: { en: 'This picture could not be opened. Take it again.', hi: 'यह फ़ोटो खुल नहीं सकी। फिर से लीजिए।' },
  kitTakePhoto: { en: 'Take a photo', hi: 'फ़ोटो लीजिए' },
  kitYesterdayAt: { en: 'yesterday at {0}', hi: 'कल {0} बजे' },
  kitDateAt: { en: '{0} {1} at {2}', hi: '{0} {1}, {2} बजे' },
  kitDateYear: { en: '{0} {1} {2}', hi: '{0} {1} {2}' },
  kitMon0: { en: 'Jan', hi: 'जन॰' },
  kitMon1: { en: 'Feb', hi: 'फ़र॰' },
  kitMon2: { en: 'Mar', hi: 'मार्च' },
  kitMon3: { en: 'Apr', hi: 'अप्रैल' },
  kitMon4: { en: 'May', hi: 'मई' },
  kitMon5: { en: 'Jun', hi: 'जून' },
  kitMon6: { en: 'Jul', hi: 'जुला॰' },
  kitMon7: { en: 'Aug', hi: 'अग॰' },
  kitMon8: { en: 'Sep', hi: 'सित॰' },
  kitMon9: { en: 'Oct', hi: 'अक्तू॰' },
  kitMon10: { en: 'Nov', hi: 'नव॰' },
  kitMon11: { en: 'Dec', hi: 'दिस॰' }
});

if (typeof module !== 'undefined' && module.exports) module.exports = W;
