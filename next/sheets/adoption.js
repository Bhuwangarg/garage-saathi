/* Saathi Next -- who opened what. Plain script, ES5; global NextAdoption. Styles: next/sheets/adoption.css (ad-).
 * Words: prefix ad (and adPl_<sheet name>, one label per sheet). Test: test_next_s10.js (node, no browser).
 * Spec: saathi-next-owner-yes-ui.md 6.4 and 6.5, ux A1. Slice S10 of saathi-next-owner-yes.
 *
 * WHAT IS HERE: the sheets `adoption` (who used Saathi Next, and who has never signed in), `adoptionPerson` (the places
 * one person opened most) and `adoptionPlaces` (the places nobody opened), all for viewAdoption (the owner). It READS the
 * `usage` rows the counter in next/app.js writes, and nothing else it reads is typed by anyone.
 *
 * ONLY `n:` KEYS ARE COUNTED. v1 writes rows of the same shape into the same store; its keys have no prefix, so v1 use
 * is never mistaken for Saathi Next use (D8). A person counts in a window when a usage row dated in it holds at least one
 * `n:` key. "Never signed in" is no usage row of any kind, on any day the store holds, and no lastLoginAt (ux A1; v2's
 * neverSignedIn without its window): someone using only v1 has signed in, and so has someone who last opened Saathi Next
 * 20 days ago, so neither is "never", whichever window the segment is on.
 *
 * THE PLACES ARE THE APP'S OWN REGISTRY (App.registry()), not a list kept by hand: v1's hand-kept copy missed 16 routes.
 * A screen is labelled with its own word, a sheet with `adPl_<name>`. A sheet with no label would show its code name, and
 * test_next_s10.js fails when one has none, so a slice that adds a sheet adds its label in the same change.
 *
 * AGGREGATED ONCE PER usage SIGNATURE (about 9,000 rows in a fleet-sized year) and kept; changing the window refilters the
 * kept index and never rescans the store.
 *
 * WHAT IT DOES NOT SAY: nothing here promises privacy. The server sends `usage` to the supervisor as well as the owner
 * (v2/caps.js), so this sheet is a client check and not a boundary; ux section 8 names that as the owner's call. */
var NextAdoption = (function (root) {
  'use strict';

  W.register({
    adTitle: { en: 'Who opened what', hi: 'किसने क्या खोला' },
    adLogins: { en: '{0} people have a login', hi: '{0} लोगों का लॉगिन है' },
    adToday: { en: 'Used today', hi: 'आज इस्तेमाल' },
    adWeek: { en: 'This week', hi: 'इस हफ़्ते' },
    adMonth: { en: 'This month', hi: 'इस महीने' },
    ad7: { en: '7 days', hi: '7 दिन' },
    ad30: { en: '30 days', hi: '30 दिन' },
    adNever: { en: 'Never signed in · {0}', hi: 'कभी लॉगिन नहीं · {0}' },
    adPeople: { en: 'People · {0}', hi: 'लोग · {0}' },
    adSub: { en: '{0} · {1} days · last {2}', hi: '{0} · {1} दिन · आख़िरी {2}' },
    adSub1: { en: '{0} · 1 day · last {1}', hi: '{0} · 1 दिन · आख़िरी {1}' },
    adMoney: { en: 'Money {0}', hi: 'पैसा {0}' },
    adPlaces: { en: 'Places nobody opened', hi: 'जो किसी ने नहीं खोले' },
    adFoot: { en: 'Counting started {0}. One person on two phones on one day counts once.', hi: 'गिनती {0} से शुरू। एक दिन में दो फ़ोन पर एक व्यक्ति एक ही गिना जाता है।' },
    adCopy: { en: "this phone's copy", hi: 'इस फ़ोन की कॉपी' },
    adNone: { en: 'No one has used Saathi Next yet', hi: 'अभी किसी ने Saathi Next इस्तेमाल नहीं किया' },
    adStarted: { en: 'Counting started {0}.', hi: 'गिनती {0} से शुरू।' },
    adMost: { en: 'Opened most', hi: 'सबसे ज़्यादा खोला' },
    adTimes: { en: '{0} times', hi: '{0} बार' },
    adOnce: { en: 'Once', hi: 'एक बार' },
    adNothing: { en: 'Nothing opened in {0} days', hi: '{0} दिन में कुछ नहीं खोला' },
    adLastN: { en: 'Last {0} days', hi: 'पिछले {0} दिन' },
    adAllOpened: { en: 'Every place was opened', hi: 'हर जगह खोली गई' },
    adPersonSub: { en: '{0} · last {1} days', hi: '{0} · पिछले {1} दिन' },
    /* one label per sheet the registry knows (ui 6.5): the sheet's own title words, in both languages. The sheets of S7
       (route, routeStop), S8 (busMap) and S9 (byCompany, companyBill, busCompany) are labelled by their own files, as ui 9
       D9 says a slice that adds a sheet does; registering them here as well would throw (one id, one value). */
    adPl_inboxItem: { en: 'Inbox', hi: 'इनबॉक्स' },
    adPl_n4Answer: { en: 'Answer', hi: 'जवाब' },
    adPl_inboxAway: { en: 'Put away', hi: 'अलग रखे' },
    adPl_moneyCategory: { en: 'Money by category', hi: 'पैसा, श्रेणी के हिसाब से' },
    adPl_n4Costliest: { en: 'Costliest buses', hi: 'सबसे महँगी बसें' },
    adPl_n4Bills: { en: 'Supplier bills', hi: 'सप्लायर के बिल' },
    adPl_n4Challans: { en: 'Challans', hi: 'चालान' },
    adPl_n4Trips: { en: 'Trip cash', hi: 'ट्रिप का कैश' },
    adPl_bus: { en: 'Bus', hi: 'बस' },
    adPl_jobHistory: { en: 'Job history', hi: 'जॉब का इतिहास' },
    adPl_person: { en: 'Person', hi: 'व्यक्ति' },
    adPl_personReviews: { en: 'A person\'s reviews', hi: 'एक व्यक्ति के रिव्यू' },
    adPl_whoWas: { en: 'Who was on a bus', hi: 'बस पर कौन था' },
    adPl_breakdown: { en: 'Breakdown', hi: 'ब्रेकडाउन' },
    adPl_suppliers: { en: 'Suppliers', hi: 'सप्लायर' },
    adPl_supplier: { en: 'One supplier', hi: 'एक सप्लायर' },
    adPl_trip: { en: 'One trip', hi: 'एक ट्रिप' },
    adPl_tripGive: { en: 'Give allowance', hi: 'भत्ता दीजिए' },
    adPl_fuelEntry: { en: 'Log a fill', hi: 'फ़िल दर्ज करें' },
    adPl_fuelFill: { en: 'Fill', hi: 'फ़िल' },
    adPl_yardMech: { en: 'A mechanic\'s open cards', hi: 'मैकेनिक के खुले कार्ड' },
    adPl_job: { en: 'Job card', hi: 'जॉब कार्ड' },
    adPl_newJob: { en: 'New job card', hi: 'नया जॉब कार्ड' },
    adPl_mechPicker: { en: 'Who is on it?', hi: 'कौन लगा है?' },
    adPl_needPart: { en: 'Need a part', hi: 'पुर्ज़ा चाहिए' },
    adPl_done: { en: 'Finish the job', hi: 'काम पूरा करें' },
    adPl_jobAway: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' },
    adPl_jobMove: { en: 'Move to another bus', hi: 'दूसरी बस पर ले जाएँ' },
    adPl_jobTime: { en: 'Time it reached the workshop', hi: 'वर्कशॉप पहुँचने का समय' },
    adPl_jobHours: { en: 'Close the job', hi: 'काम बंद करें' },
    adPl_jobNoBill: { en: 'Close without the bill', hi: 'बिल के बिना बंद करें' },
    adPl_jobRework: { en: 'Send back', hi: 'वापस भेजें' },
    adPl_gate: { en: 'Gate check', hi: 'गेट चेक' },
    adPl_seatPicker: { en: 'Pick a seat', hi: 'सीट चुनें' },
    adPl_nightList: { en: 'Which buses run tonight?', hi: 'आज रात कौन सी बसें चलेंगी?' },
    adPl_issue: { en: 'Issue a part', hi: 'पुर्जा दीजिए' },
    adPl_part: { en: 'Part', hi: 'पुर्ज़ा' },
    adPl_stockIn: { en: 'Stock arrived', hi: 'स्टॉक आया' },
    adPl_countShelf: { en: 'Count the shelf', hi: 'शेल्फ़ गिनें' },
    adPl_bills: { en: 'Bills', hi: 'बिल' },
    adPl_ctBill: { en: 'One bill', hi: 'एक बिल' },
    adPl_ctItem: { en: 'Add an item', hi: 'सामान जोड़िए' },
    adPl_ctLow: { en: 'Running low', hi: 'कम पड़ रहे' },
    adPl_myReviews: { en: 'What passengers said', hi: 'यात्रियों ने क्या कहा' },
    adPl_myNotes: { en: 'Notes for you', hi: 'आपके लिए सलाह' },
    adPl_reportProblem: { en: 'Report a problem', hi: 'समस्या बताएं' },
    adPl_profile: { en: 'Profile', hi: 'प्रोफ़ाइल' },
    adPl_pfCheck: { en: 'Check in', hi: 'चेक इन' },
    adPl_pfRefused: { en: 'Not sent', hi: 'भेजा नहीं गया' },
    adPl_busAdd: { en: 'New bus', hi: 'नई बस' },
    adPl_busPaper: { en: 'Bus papers', hi: 'बस के काग़ज़' },
    adPl_busGps: { en: 'Link GPS', hi: 'GPS जोड़ें' },
    adPl_busService: { en: 'Log service', hi: 'सर्विस दर्ज करें' },
    adPl_fuelEdit: { en: 'Edit this fill', hi: 'यह फ़िल बदलें' },
    adPl_crewAdd: { en: 'New person', hi: 'नया व्यक्ति' },
    adPl_crewDup: { en: 'Already in the crew bank', hi: 'पहले से क्रू में है' },
    adPl_crewEdit: { en: 'Edit details', hi: 'ब्योरा बदलें' },
    adPl_crewDoc: { en: 'Crew document', hi: 'क्रू का काग़ज़' },
    adPl_crewDocView: { en: 'Crew document, seen', hi: 'क्रू का काग़ज़ देखा' },
    adPl_crewLeft: { en: 'Mark as left', hi: 'छोड़ गए दर्ज करें' },
    adPl_crewArchive: { en: 'Archive crew', hi: 'क्रू हटाएँ' },
    adPl_crewBack: { en: 'Bring crew back', hi: 'क्रू वापस लाएँ' },
    adPl_coachNote: { en: 'Coaching note', hi: 'कोचिंग नोट' },
    adPl_crewNote: { en: 'Write what was said', hi: 'क्या बात हुई लिखें' },
    adPl_incident: { en: 'Log an incident', hi: 'घटना दर्ज करें' },
    adPl_rvNames: { en: 'Names to confirm', hi: 'नाम पक्के करें' },
    adPl_staffLogins: { en: 'Staff logins', hi: 'स्टाफ़ लॉगिन' },
    adPl_lgStaff: { en: 'Staff login', hi: 'स्टाफ़ का लॉगिन' },
    adPl_lgAdd: { en: 'New login', hi: 'नया लॉगिन' },
    adPl_lgRename: { en: 'Rename the login', hi: 'लॉगिन का नाम बदलें' },
    adPl_lgNewPin: { en: 'New PIN', hi: 'नया PIN' },
    adPl_lgMakeOne: { en: 'Make a login', hi: 'लॉगिन बनाएँ' },
    adPl_lgBusPins: { en: 'Bus PINs', hi: 'बस के PIN' },
    adPl_passes: { en: 'Gate passes', hi: 'गेट पास' },
    adPl_passNew: { en: 'New gate pass', hi: 'नया गेट पास' },
    adPl_pass: { en: 'Gate pass', hi: 'गेट पास' },
    adPl_passBack: { en: 'Received back', hi: 'वापस मिला' },
    adPl_pieces: { en: 'Tyres and batteries', hi: 'टायर और बैटरी' },
    adPl_gpPiece: { en: 'Piece', hi: 'पीस' },
    adPl_gpFit: { en: 'Fit a piece', hi: 'पीस लगाएँ' },
    adPl_warranty: { en: 'Under warranty', hi: 'वारंटी में' },
    adPl_workshop: { en: 'In the workshop', hi: 'वर्कशॉप में' },
    adPl_mechBoard: { en: 'Mechanics', hi: 'मैकेनिक' },
    adPl_myScore: { en: 'Your score', hi: 'आपका स्कोर' },
    adPl_garageSetup: { en: 'Garage setup', hi: 'गैराज सेटअप' },
    adPl_importExcel: { en: 'Import from Excel', hi: 'Excel से लाएँ' },
    adPl_adoption: { en: 'Who opened what', hi: 'किसने क्या खोला' },
    adPl_adoptionPerson: { en: 'Opened most', hi: 'सबसे ज़्यादा खोला' },
    adPl_adoptionPlaces: { en: 'Places nobody opened', hi: 'जो किसी ने नहीं खोले' }
  });

  var DAY = 86400000, ROW_CAP = 200, TOP_N = 20;
  var NOT_PLACES = ['picker', 'pinOnce'];
  var ROLE_WORD = {
    owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice'
  };

  function esc(s) { return root.Kit.esc(s); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function arr(a) { return Array.isArray(a) ? a : []; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function roleText(r) { return ROLE_WORD[r] ? W.t(ROLE_WORD[r]) : String(r || ''); }

  /* ===== Aggregation ======================================================================================== */

  /* The `n:` part of the usage rows, by person. -> { byUser: { id: { userId, name, role, rows: [{date, screens, acts, lastAt}] } },
     lastAny: { id: newest date of ANY usage row }, first: 'YYYY-MM-DD' | null }. Only keys with the prefix are read later. */
  function aggregate(list) {
    var byUser = {}, lastAny = {}, first = null, i, k;
    for (i = 0; i < arr(list).length; i++) {
      var r = list[i];
      if (!r || r._deleted || !r.userId) continue;
      var date = String(r.date || '');
      if (!lastAny[r.userId] || date > lastAny[r.userId]) lastAny[r.userId] = date;
      var mine = false, sc = r.screens || {}, ac = r.acts || {};
      for (k in sc) if (has(sc, k) && k.indexOf('n:') === 0) { mine = true; break; }
      if (!mine) for (k in ac) if (has(ac, k) && k.indexOf('n:') === 0) { mine = true; break; }
      if (!mine) continue;
      var p = byUser[r.userId];
      if (!p) p = byUser[r.userId] = { userId: r.userId, name: r.name || '', role: r.role || '', rows: [] };
      if (!p.name && r.name) p.name = r.name;
      p.rows.push({ date: date, screens: sc, acts: ac, lastAt: Number(r.lastAt) || 0 });
      if (first === null || (date && date < first)) first = date;
    }
    return { byUser: byUser, lastAny: lastAny, first: first };
  }

  var memo = { key: null, ix: null, builds: 0 };
  function sigOf(list) {
    var C = root.Cache;
    try { if (C && typeof C.sig === 'function') { var s = C.sig('usage'); if (s !== null && s !== undefined) return String(s); } } catch (e) { /* fall through to the length */ }
    return 'n' + arr(list).length;
  }
  function usageIndex(list) {
    var key = sigOf(list);
    if (memo.key === key && memo.ix && memo.list === list) return memo.ix;
    memo.key = key; memo.list = list; memo.ix = aggregate(list); memo.builds++;
    return memo.ix;
  }

  function sum(o, key) { return Number(o && o[key]) || 0; }

  /* One window over the kept index: from the day `days` ago to today, inclusive. -> { people: [...sorted], used: {id:true}, from } */
  function windowOf(ix, days, now) {
    var from = dayKey(now - (days - 1) * DAY), today = dayKey(now), people = [], used = {}, id;
    for (id in ix.byUser) {
      if (!has(ix.byUser, id)) continue;
      var u = ix.byUser[id], dates = {}, n = 0, money = 0, lastAt = 0, places = {}, i, k;
      for (i = 0; i < u.rows.length; i++) {
        var r = u.rows[i];
        if (r.date < from || r.date > today) continue;
        if (!dates[r.date]) { dates[r.date] = true; n++; }
        money += sum(r.screens, 'n:money') + sum(r.acts, 'n:seg:money');
        if (r.lastAt > lastAt) lastAt = r.lastAt;
        for (k in r.screens) if (has(r.screens, k) && k.indexOf('n:') === 0) places[k.slice(2)] = (places[k.slice(2)] || 0) + (Number(r.screens[k]) || 0);
      }
      if (!n) continue;
      used[id] = true;
      people.push({ userId: id, name: u.name, role: u.role, days: n, money: money, lastAt: lastAt, places: places });
    }
    /* Money first (the question the decision asked), then last opened, newest first, then id for a stable order */
    people.sort(function (a, b) {
      if (b.money !== a.money) return b.money - a.money;
      if (b.lastAt !== a.lastAt) return b.lastAt - a.lastAt;
      return String(a.userId) < String(b.userId) ? -1 : 1;
    });
    return { people: people, used: used, from: from };
  }

  /* people who used it on or after `from`; a tile counts a person once */
  function usedSince(ix, days, now) { return windowOf(ix, days, now).people.length; }

  /* ux A1: no usage row of any kind (any day the store holds) and no lastLoginAt. The window is not used: a person who
     last opened the app 20 days ago has signed in. */
  function neverSignedIn(users, ix) {
    var out = [], i;
    for (i = 0; i < arr(users).length; i++) {
      var u = users[i];
      if (!u || !u.id || u._deleted) continue;
      var any = ix.lastAny[u.id];
      if (u.lastLoginAt || any) continue;
      out.push(u);
    }
    out.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    return out;
  }

  /* ===== Place labels ======================================================================================= */

  function registry() { var A = root.App; return A && A.registry ? A.registry() : { screens: {}, sheets: {} }; }

  function placeLabel(name) {
    var reg = registry(), d = reg.screens[name];
    try {
      if (d && d.word) return W.t(d.word);
      if (reg.sheets[name] || !d) return W.t('adPl_' + name);
    } catch (e) { /* no label: the code name */ }
    return name;
  }

  /* every place the app has, as { name } in the registry's order, minus the two that are not places */
  function placeNames() {
    var reg = registry(), out = [], k;
    for (k in reg.screens) if (has(reg.screens, k)) out.push(k);
    for (k in reg.sheets) if (has(reg.sheets, k) && !reg.screens[k]) out.push(k);
    return out.filter(function (n) { return NOT_PLACES.indexOf(n) < 0; });
  }

  /* ===== Drawing ============================================================================================ */

  /* A day that names no month ("2026-00-15") is drawn as written, like any text that is no day: its month word is
     looked up by number, and there is no word for month 0 or 13. */
  function dateWords(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return String(ymd || '');
    return Number(m[3]) + ' ' + W.t('kitMon' + (Number(m[2]) - 1)) + ' ' + m[1];
  }

  function mutedRow(text) { return root.Kit.row({ title: { html: '<span class="k-muted">' + esc(text) + '</span>' } }); }

  function personRow(p, win, now) {
    var K = root.Kit, ago = K.ago(p.lastAt, now);
    var sub = p.days === 1 ? W.t('adSub1', [roleText(p.role), ago]) : W.t('adSub', [roleText(p.role), p.days, ago]);
    return K.row({
      avatar: { id: p.userId, name: p.name }, title: p.name || p.userId, sub: { html: '<span class="sh-wrap">' + esc(sub) + '</span>' },
      right: p.money > 0 ? { text: W.t('adMoney', [p.money]), tone: 'amber' } : undefined,
      act: 'adPerson', args: { userId: p.userId, win: win }, chevron: true
    });
  }

  function footText(first, now) {
    return W.t('adFoot', [dateWords(first || dayKey(now))]) + (offline() ? ' · ' + W.t('adCopy') : '');
  }

  function bodyHtml(ctx, ui) {
    var K = root.Kit, c = cacheNow(), now = ctx.now(), users = arr(c.users), list = c.usage;
    var ix = usageIndex(list), win = windowOf(ix, ui.win, now);
    var never = neverSignedIn(users, ix), out = '', hasAny = false, id;
    for (id in ix.byUser) if (has(ix.byUser, id)) { hasAny = true; break; }

    if (!hasAny) {
      out += K.empty({ icon: 'people', title: W.t('adNone'), sub: W.t('adStarted', [dateWords(dayKey(now))]) });
    } else {
      out += '<div class="ad-tiles">' +
        K.tile({ label: W.t('adToday'), value: usedSince(ix, 1, now) }) +
        K.tile({ label: W.t('adWeek'), value: usedSince(ix, 7, now) }) +
        K.tile({ label: W.t('adMonth'), value: usedSince(ix, 30, now) }) + '</div>';
      out += '<div class="ad-win">' + K.segmented({ id: 'adWin', on: String(ui.win), items: [{ id: '7', label: W.t('ad7') }, { id: '30', label: W.t('ad30') }] }) + '</div>';
    }
    if (never.length) {
      out += K.group({ head: W.t('adNever', [never.length]), rows: never.slice(0, ROW_CAP).map(function (u) {
        return K.row({ avatar: { id: u.id, name: u.name }, title: u.name || u.id, sub: roleText(u.role) });
      }) });
    }
    if (hasAny) {
      var rows = win.people.slice(0, ui.limit).map(function (p) { return personRow(p, ui.win, now); });
      out += K.group({ head: W.t('adPeople', [win.people.length]), rows: rows.length ? rows : [mutedRow(W.t('adNothing', [ui.win]))] });
      if (win.people.length > ui.limit) out += '<button type="button" class="k-btn k-btn-plain" data-act="adMore"><span>' + esc(W.t('shMore', [win.people.length - ui.limit])) + '</span></button>';
      var zero = zeroPlaces(win).length;
      out += K.group({ rows: [K.row({ act: 'adPlacesOpen', args: { win: ui.win }, title: W.t('adPlaces'), right: { text: String(zero) }, chevron: true, icon: { name: 'list', tone: 'grey' } })] });
      out += '<p class="k-foot">' + esc(footText(ix.first, now)) + '</p>';
    }
    return out;
  }

  /* registry names that nobody opened in the window (screens and sheets alike: both are counted under screens['n:..']) */
  function zeroPlaces(win) {
    var opened = {}, i, k;
    for (i = 0; i < win.people.length; i++) for (k in win.people[i].places) if (has(win.people[i].places, k)) opened[k] = true;
    return placeNames().filter(function (n) { return !opened[n]; });
  }

  function lockedSpec(name) {
    return { name: name, title: W.t('adTitle'), detent: 'large', body: root.Kit.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  /* ===== adoption =========================================================================================== */

  function adoptionSpec(args, ctx) {
    if (!ctx.can('viewAdoption')) return lockedSpec('adoption');
    var K = root.Kit, ui = { win: 7, limit: ROW_CAP }, ready = Array.isArray(cacheNow().usage), closed = false;
    /* While the first copy of the data is arriving (app.js ctx.arriving) a login whose days have not come reads as one that
       never signed in, so none of it is drawn: App makes the sheet again when the copy is here. */
    function arriving() { return ctx.arriving ? ctx.arriving() : ''; }
    function sub() { var n = arr(cacheNow().users).filter(function (u) { return u && !u._deleted; }).length; return arriving() || (n ? W.t('adLogins', [n]) : undefined); }
    return {
      name: 'adoption', title: W.t('adTitle'), sub: sub(), detent: 'large',
      body: ready && !arriving() ? bodyHtml(ctx, ui) : K.skeleton(4),
      onClose: function () { closed = true; },     // a load that lands after the sheet is gone draws nothing
      onOpen: function (h) {
        function draw() {
          if (closed) return;
          h.update(arriving() ? K.skeleton(4) : bodyHtml(ctx, ui));
          var s = h.el.querySelector('.k-sheet-sub'), t = sub();
          if (s && t) s.textContent = t;
        }
        K.on(h.el, 'adWin', function (b) { ui.win = Number(b.args) === 30 ? 30 : 7; ui.limit = ROW_CAP; draw(); });
        K.on(h.el, 'adMore', function () { ui.limit = 1e9; draw(); });
        K.on(h.el, 'adPerson', function (b) { ctx.open('adoptionPerson', b.args, b); });
        K.on(h.el, 'adPlacesOpen', function (b) { ctx.open('adoptionPlaces', b.args, b); });
        if (!ready) {
          var go = function () { draw(); };
          Promise.resolve(ctx.load(['usage', 'users'])).then(go, go);
        }
      }
    };
  }

  /* ===== adoptionPerson ===================================================================================== */

  function personSpec(args, ctx) {
    if (!ctx.can('viewAdoption')) return lockedSpec('adoptionPerson');
    var K = root.Kit, c = cacheNow(), now = ctx.now(), win = args && Number(args.win) === 30 ? 30 : 7;
    var ix = usageIndex(c.usage), w = windowOf(ix, win, now), me = null, i;
    for (i = 0; i < w.people.length; i++) if (String(w.people[i].userId) === String(args && args.userId)) me = w.people[i];
    var u = ix.byUser[args && args.userId];
    var name = (me && me.name) || (u && u.name) || String((args && args.userId) || ''), role = (me && me.role) || (u && u.role) || '';
    var rows = [];
    if (me) {
      rows = Object.keys(me.places).map(function (k) { return { name: k, n: me.places[k] }; })
        .sort(function (a, b) { return b.n - a.n || (a.name < b.name ? -1 : 1); }).slice(0, TOP_N)
        .map(function (x) { return K.row({ title: placeLabel(x.name), right: x.n === 1 ? W.t('adOnce') : W.t('adTimes', [x.n]) }); });
    }
    return {
      name: 'adoptionPerson', title: name, sub: W.t('adPersonSub', [roleText(role), win]), detent: 'large',
      body: K.group({ head: W.t('adMost'), rows: rows.length ? rows : [mutedRow(W.t('adNothing', [win]))] })
    };
  }

  /* ===== adoptionPlaces ===================================================================================== */

  function placesSpec(args, ctx) {
    if (!ctx.can('viewAdoption')) return lockedSpec('adoptionPlaces');
    var K = root.Kit, now = ctx.now(), win = args && Number(args.win) === 30 ? 30 : 7;
    var w = windowOf(usageIndex(cacheNow().usage), win, now), names = zeroPlaces(w);
    return {
      name: 'adoptionPlaces', title: W.t('adPlaces'), sub: W.t('adLastN', [win]), detent: 'large',
      body: names.length ? K.group({ rows: names.map(function (n) { return K.row({ title: placeLabel(n) }); }) })
        : K.empty({ icon: 'check-circle', title: W.t('adAllOpened') })
    };
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('adoption', adoptionSpec, { viewAdoption: { id: 'adoption-open', where: 'sheet:adoption' } });
    App.defineSheet('adoptionPerson', personSpec, { viewAdoption: { id: 'adoption-person', where: 'sheet:adoptionPerson' } });
    App.defineSheet('adoptionPlaces', placesSpec, { viewAdoption: { id: 'adoption-places', where: 'sheet:adoptionPlaces' } });
  }

  var api = {
    aggregate: aggregate, usageIndex: usageIndex, windowOf: windowOf, neverSignedIn: neverSignedIn, placeLabel: placeLabel,
    placeNames: placeNames, zeroPlaces: zeroPlaces, bodyHtml: bodyHtml, NOT_PLACES: NOT_PLACES,
    _memo: memo
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
