/* Saathi Next -- the store's Counter. Plain script, ES5; global NextCounter, the screen `counter` and the sheets `issue`,
 * `part`, `stockIn`, `countShelf`, `bills` (the slice cut's names) plus four this file needs of its own: `ctBill`,
 * `ctLow`, and the two pickers it draws itself (not registered: they are not places a person can be sent).
 * Styles: next/screens/counter.css. Test: test_next_counter.js.
 * Spec: saathi-next-ui.md 7.7 (Counter, Issue, Part, Stock arrived, Count, Bills), ux.md "Store"; the look is Juice's
 * floor.html (Store, Counter): two tiles, the waiting cards, a search field.
 *
 * ONE SCREEN, NO TAB BAR. What the storekeeper does all day is two things -- hand a part to a mechanic who is
 * waiting, and put a delivery on the book -- so those are the two tiles at the top and the waiting requests are the
 * first list. Everything else (a part's history, a shelf count, the bills) is a row under that.
 *
 * RULES FROM v2, re-implemented (no v2/ui or v2/screens file is loaded; test_next_counter.js loads v2/screens/store.js
 * as an ORACLE and compares what this file writes with what v2 writes, so the two cannot drift unseen):
 *   - Waiting requests: v2/screens/store.js requestRows(). A card's partRequests, oldest first; one marked fulfilled
 *     with a ledger row against its card and part is finished and gone; a deleted card asks for nothing.
 *   - The book's three zeroes: stockState(). 0 with a ledger row for the part is a real zero ("none left"); 0 with none
 *     was never counted and is NOT "none left" -- ordering against a book nobody counted is how the book drifts.
 *   - Low stock: low() / isLow() (v1 app.js:1647). A part with no reorder level was never stocked and is not low.
 *   - Issue: issueWrites() and saveIssue(). THREE WRITES, in this order and no other: the ledger row, then the book,
 *     then the card's line. Anything can stop the app between them; this order leaves an issue nobody has matched to a
 *     card (which the sync's reconcile finishes), the other way leaves stock short with nothing saying where it went.
 *     An issue is never blocked by the book: a part has physically left the shelf, and refusing the write would
 *     leave it with no ledger row at all. Nothing is pre-picked (d738a6e: a part charged to the wrong bus because the
 *     sheet picked the first open job): a card and part come only from the request the person tapped.
 *   - Stock arrived: receiveWrites() and saveReceive(). The supplier (only when new, matched by name otherwise), the
 *     bill, then each part up with a WEIGHTED price and a ledger row per line. The bill photo is the data URL on the
 *     record and queued for upload (Sync.queuePhoto), as v2 does. The bill's amount is its total, typed or read, never
 *     the sum of its lines: before tax the two differ by the tax, and a supplier is owed the bill (parity UX, 0.3).
 *     next/sheets/billread.js reads the bill from its photo and fills the form; it writes nothing.
 *   - Count: countWrites() and saveCount(). The audit row, one ledger row per correction (shortfall 'out', surplus
 *     'in') and the corrected parts, all or none. A line nobody typed is not a line.
 *   - Bills: the list's sort and search (supplier, items, bill number, and the names of the parts on its lines), and
 *     markPaid(): paymentStatus, paidAt, paidBy, after asking.
 * Records go through ctx.write (DB.put and the local copy re-read), so what the person did is on screen before the
 * server has heard of it. A bill and a count are saves of many records: each goes in one transaction (commit below). */
var NextCounter = (function (root) {
  'use strict';

  /* ===== Words (prefix ct: this file's) ===================================================================== */

  W.register({
    ctSearchN: { en: 'Search {0} parts', hi: '{0} पुर्ज़ों में खोजें' },
    ctSearchAny: { en: 'Search any part', hi: 'कोई भी पुर्ज़ा खोजें' },
    ctStoreOf: { en: '{0} Store', hi: '{0} स्टोर' },
    ctLeft: { en: '{0} left', hi: '{0} बचे' },
    ctNobody: { en: 'Nobody is waiting', hi: 'कोई इंतज़ार में नहीं' },
    ctOnShelf: { en: '{0} on the shelf', hi: 'शेल्फ़ पर {0}' },
    ctNoneLeft: { en: 'None left · order it', hi: 'कुछ नहीं बचा · मँगाइए' },
    ctNotCounted: { en: 'Not counted yet', hi: 'अभी गिना नहीं' },
    ctHandOver: { en: 'Hand over', hi: 'दे दीजिए' },
    ctOrder: { en: 'Order', hi: 'ऑर्डर' },
    ctHandedOver: { en: 'Handed over', hi: 'दे दिया' },
    ctIsWaiting: { en: '{0} · {1} is waiting', hi: '{0} · {1} इंतज़ार में' },
    ctAgeMin: { en: '{0} min', hi: '{0} मिनट' },
    ctAgeHour: { en: '{0} h', hi: '{0} घंटे' },
    ctAgeDay: { en: '{0} d', hi: '{0} दिन' },
    ctFound: { en: 'Parts', hi: 'पुर्ज़े' },
    ctShelfHead: { en: 'The shelf', hi: 'शेल्फ़' },
    ctMatch: { en: '{0}% match', hi: '{0}% मेल' },
    ctMismatchOne: { en: '1 part does not match: {0}.', hi: '1 पुर्ज़ा नहीं मिलता: {0}।' },
    ctMismatchMany: { en: '{0} parts do not match, among them {1}.', hi: '{0} पुर्ज़े नहीं मिलते, जैसे {1}।' },
    ctAllMatch: { en: 'Every counted part matches.', hi: 'गिना हुआ हर पुर्ज़ा मिलता है।' },
    ctNoCountYet: { en: 'No shelf has been counted yet.', hi: 'अभी कोई शेल्फ़ गिना नहीं गया।' },
    ctReorderAt: { en: '{0} · reorder at {1}', hi: '{0} · {1} पर मँगाएँ' },
    ctCountShelf: { en: 'Count a shelf', hi: 'शेल्फ़ गिनिए' },
    ctBills: { en: 'Bills', hi: 'बिल' },
    ctLowTitle: { en: 'Running low', hi: 'कम पड़ रहे' },
    ctFailed: { en: 'Could not load the counter', hi: 'काउंटर नहीं खुला' },
    ctNoResults: { en: 'No part found for "{0}"', hi: '"{0}" नहीं मिला' },

    ctFor: { en: 'For', hi: 'किसके लिए' },
    ctPartHead: { en: 'Part', hi: 'पुर्ज़ा' },
    ctHowMany: { en: 'How many', hi: 'कितने' },
    ctJobCard: { en: 'Job card', hi: 'जॉब कार्ड' },
    ctQuantity: { en: 'Quantity', hi: 'मात्रा' },
    ctChoose: { en: 'Choose', hi: 'चुनिए' },
    ctFindCard: { en: 'Bus or fault', hi: 'बस या खराबी' },
    ctFindPart: { en: 'Search a part', hi: 'पुर्ज़ा खोजें' },
    ctNoOpenCard: { en: 'No open job cards', hi: 'कोई खुला जॉब कार्ड नहीं' },
    ctKeepTyping: { en: 'Showing the first {0}. Type more to narrow it.', hi: 'पहले {0} दिखाए हैं। छाँटने के लिए और लिखिए।' },
    ctIssueConfirm: { en: 'Issue {0} {1} to {2}, card {3}. The book goes from {4} to {5}.', hi: '{1} की {0} मात्रा {2} को दें, कार्ड {3}। बही में {4} से {5} होगा।' },
    ctIssueConfirmNoBook: { en: 'Issue {0} {1} to {2}, card {3}.', hi: '{1} की {0} मात्रा {2} को दें, कार्ड {3}।' },
    ctNeedCard: { en: 'Choose a card first.', hi: 'पहले कार्ड चुनिए।' },
    ctNeedPart: { en: 'Choose a part.', hi: 'पुर्ज़ा चुनिए।' },
    ctNeedQty: { en: 'Type how many.', hi: 'कितने, यह लिखिए।' },
    ctSaving: { en: 'Saving', hi: 'दर्ज हो रहा है' },
    ctIssued: { en: 'Handed over. The book now says {0}.', hi: 'दे दिया। बही में अब {0} है।' },
    ctIssuedNeg: { en: 'Handed over. The book now says {0}. Count this part.', hi: 'दे दिया। बही में अब {0} है। इस पुर्ज़े को गिनिए।' },
    ctIssueFailed: { en: 'Not issued. Nothing has left the book. Try again.', hi: 'दिया नहीं गया। बही से कुछ नहीं गया। फिर कोशिश करें।' },

    ctOnTheShelf: { en: 'On the shelf', hi: 'शेल्फ़ पर' },
    ctReorderLabel: { en: 'Reorder at', hi: 'कब मँगाएँ' },
    ctIssuedMonth: { en: 'Issued this month', hi: 'इस माह दिए' },
    ctLastPrice: { en: 'Last price', hi: 'पिछला भाव' },
    ctNoLevel: { en: 'Not set', hi: 'तय नहीं' },
    ctPieces: { en: 'Pieces', hi: 'पीस' },
    ctNoSerial: { en: 'No serial', hi: 'सीरियल नहीं' },
    ctHistory: { en: 'History', hi: 'इतिहास' },
    ctNoHistory: { en: 'Nothing has moved yet', hi: 'अभी कुछ हिला नहीं' },
    ctIssuedTo: { en: 'Issued to {0}', hi: '{0} को दिया' },
    ctIssuedToCard: { en: 'Issued to a job card', hi: 'जॉब कार्ड को दिया' },
    ctReceived: { en: 'Received', hi: 'आया' },
    ctCountedWord: { en: 'Counted', hi: 'गिनती' },
    ctCountThis: { en: 'Count this part', hi: 'इस पुर्ज़े को गिनिए' },
    ctIssueThis: { en: 'Issue this part', hi: 'यह पुर्ज़ा दीजिए' },
    ctLevelSet: { en: 'Set', hi: 'तय कीजिए' },
    ctLevelChange: { en: 'Change', hi: 'बदलिए' },
    ctLevelZero: { en: '0 means not set.', hi: '0 का मतलब है तय नहीं।' },
    ctLevelSave: { en: 'Save the level', hi: 'दर्ज कीजिए' },
    ctLevelNeed: { en: 'Type the number.', hi: 'संख्या लिखिए।' },
    ctLevelBad: { en: 'Type a whole number, 0 or more.', hi: '0 या उससे बड़ी पूरी संख्या लिखिए।' },
    ctLevelSaved: { en: 'Reorder level saved', hi: 'मँगाने की हद दर्ज हुई' },
    ctShelfName: { en: '{0} · {1}', hi: '{0} · {1}' },

    ctBillPhoto: { en: 'Bill photo', hi: 'बिल की फ़ोटो' },
    ctPhotoBad: { en: 'This picture could not be opened. Take it again.', hi: 'यह फ़ोटो खुल नहीं सकी। फिर से लीजिए।' },
    ctTakeAgain: { en: 'Take it again', hi: 'फिर से लीजिए' },
    ctSupplier: { en: 'Supplier', hi: 'सप्लायर' },
    ctNewSupplier: { en: 'Or a new supplier', hi: 'या नया सप्लायर' },
    ctBillHead: { en: 'Bill', hi: 'बिल' },
    ctBillNo: { en: 'Bill number', hi: 'बिल नंबर' },
    ctDate: { en: 'Date', hi: 'तारीख़' },
    ctItems: { en: 'Items', hi: 'सामान' },
    ctAddItem: { en: 'Add an item', hi: 'सामान जोड़िए' },
    ctPriceEach: { en: 'Price for each, ₹', hi: 'हर एक का भाव, ₹' },
    ctAdd: { en: 'Add', hi: 'जोड़िए' },
    ctItemDone: { en: 'Done', hi: 'हो गया' },
    ctBack: { en: 'Back', hi: 'वापस' },
    ctSaveBill: { en: 'Save the bill', hi: 'बिल दर्ज कीजिए' },
    ctBillTotal: { en: 'Bill total, ₹', hi: 'बिल का कुल, ₹' },
    ctSumOff: { en: 'The items add up to {0}. The bill total is {1}.', hi: 'सामान का जोड़ {0} है। बिल का कुल {1} है।' },
    ctSumOffSub: { en: 'The items add up to {0}. The bill\'s subtotal is {1}.', hi: 'सामान का जोड़ {0} है। बिल का उप-जोड़ {1} है।' },
    ctDateAhead: { en: 'This date has not come yet.', hi: 'यह तारीख़ अभी आई नहीं है।' },
    ctDupBill: { en: 'This supplier\'s bill {0} was already entered on {1}.', hi: 'इस सप्लायर का बिल {0}, {1} को पहले ही भरा जा चुका है।' },
    ctNeedPhoto: { en: 'Take the photo of the bill.', hi: 'बिल की फ़ोटो लीजिए।' },
    ctNeedSupplier: { en: 'Choose the supplier.', hi: 'सप्लायर चुनिए।' },
    ctNeedItem: { en: 'Add an item with its part and how many.', hi: 'पुर्ज़ा और गिनती के साथ सामान जोड़िए।' },
    ctNeedTotal: { en: 'Type the bill total.', hi: 'बिल का कुल लिखिए।' },
    ctItemSub: { en: '× {0} · {1} each', hi: '× {0} · {1} प्रति' },
    ctItemEdit: { en: 'Item', hi: 'सामान' },
    ctItemRemove: { en: 'Remove this item', hi: 'यह सामान हटाइए' },
    ctOnBill: { en: 'On the bill: {0}', hi: 'बिल पर: {0}' },
    ctAddNew: { en: 'Add “{0}” as a new part', hi: '“{0}” नया पुर्ज़ा जोड़िए' },
    ctPartName: { en: 'Name', hi: 'नाम' },
    ctUnit: { en: 'Unit', hi: 'इकाई' },
    ctPartNoRead: { en: 'Part number {0}, from the bill', hi: 'पार्ट नंबर {0}, बिल से' },
    ctNeedName: { en: 'Type the part\'s name.', hi: 'पुर्ज़े का नाम लिखिए।' },
    ctWhatStock: { en: 'the parts and suppliers', hi: 'पुर्ज़े और सप्लायर' },
    ctItemHint: { en: 'Choose a part, then type how many and the price.', hi: 'पुर्ज़ा चुनिए, फिर कितने और भाव लिखिए।' },
    ctNeedWhole: { en: 'Type how many as a whole number, 1 or more.', hi: 'कितने हैं, पूरी संख्या में लिखिए, 1 या ज़्यादा।' },
    ctBillSaved: { en: 'Bill saved. {0} parts added to the book.', hi: 'बिल दर्ज हुआ। बही में {0} पुर्ज़े जुड़े।' },
    ctBillSavedOne: { en: 'Bill saved. 1 part added to the book.', hi: 'बिल दर्ज हुआ। बही में 1 पुर्ज़ा जुड़ा।' },
    ctBillFailed: { en: 'Not saved. Nothing was added to the book. Try again.', hi: 'दर्ज नहीं हुआ। बही में कुछ नहीं जुड़ा। फिर कोशिश करें।' },

    ctShelfPick: { en: 'Shelf', hi: 'शेल्फ़' },
    ctChooseShelf: { en: 'Choose a shelf', hi: 'शेल्फ़ चुनिए' },
    ctFindShelf: { en: 'Search a shelf', hi: 'शेल्फ़ खोजें' },
    ctPartsN: { en: '{0} parts', hi: '{0} पुर्ज़े' },
    ctSaveCount: { en: 'Save the count', hi: 'गिनती दर्ज कीजिए' },
    ctCountHint: { en: 'Type at least one count.', hi: 'कम से कम एक गिनती लिखिए।' },
    ctCountSaved: { en: 'Count saved. {0} parts do not match.', hi: 'गिनती दर्ज हुई। {0} पुर्ज़े नहीं मिले।' },
    ctCountSavedOne: { en: 'Count saved. 1 part does not match.', hi: 'गिनती दर्ज हुई। 1 पुर्ज़ा नहीं मिला।' },
    ctCountSavedAll: { en: 'Count saved. Every part matches.', hi: 'गिनती दर्ज हुई। हर पुर्ज़ा मिलता है।' },
    ctCountFailed: { en: 'Count not saved. Try again.', hi: 'गिनती दर्ज नहीं हुई। फिर कोशिश करें।' },
    ctCounted: { en: 'Counted', hi: 'गिना' },

    ctFindBill: { en: 'Search supplier, item or bill number', hi: 'सप्लायर, सामान या बिल नंबर खोजें' },
    ctUnpaid: { en: 'Unpaid', hi: 'बाकी' },
    ctPay: { en: 'Payment', hi: 'भुगतान' },
    ctPaid: { en: 'Paid', hi: 'चुकाया' },
    ctBillLine: { en: 'Bill {0} · {1}', hi: 'बिल {0} · {1}' },
    ctBillNoNumber: { en: 'No bill number · {0}', hi: 'बिल नंबर नहीं · {0}' },
    ctNoBills: { en: 'No supplier bills yet', hi: 'अभी कोई सप्लायर बिल नहीं' },
    ctShowMore: { en: 'Show more', hi: 'और दिखाइए' },
    ctTotal: { en: 'Total', hi: 'कुल' },
    ctNoSupplier: { en: 'No supplier named', hi: 'सप्लायर का नाम नहीं' },
    ctMarkPaid: { en: 'Mark paid', hi: 'चुकाया लिखिए' },
    ctPaidAsk: { en: 'Mark the bill from {0} for {1} as paid?', hi: '{0} का {1} का बिल चुकाया हुआ लिखें?' },
    ctPaidFailed: { en: 'Not saved. Try again.', hi: 'दर्ज नहीं हुआ। फिर कोशिश करें।' }
  });

  /* ===== Small helpers ====================================================================================== */

  function arr(v) { return (v && typeof v.length === 'number') ? v : []; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function byId(list, id) {
    var l = arr(list), i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(id)) return l[i];
    return null;
  }
  function trim(s) { return String(s === null || s === undefined ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function esc(s) { return root.Kit.esc(s); }
  function pic(s) { return root.Kit.pic(s); }                  // the address a record's picture is asked at
  function group(n) { return root.fmt.groupIndian(Number(n)); }
  function rupees(n) { return root.fmt.rupees(Number(n)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function regOf(buses, id) { var b = byId(buses, id); return b ? String(b.regNo || b.id) : String(id == null ? '' : id); }
  function nameOf(users, id) { var u = byId(users, id); return u ? String(u.name || u.id) : String(id == null ? '' : id); }
  function copy(o) { var c = {}, k; for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) c[k] = o[k]; return c; }
  function uidOf(prefix, now) { return prefix + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36); }
  function dateName(ms) { return root.Kit.day(Number(ms)); }
  function ymd(ms) { var d = new Date(Number(ms)); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  /* The book figure with its unit, "6 pc". */
  function figure(p) { return group(Number(p.qty)) + (p.unit ? ' ' + p.unit : ''); }

  function age(ms, now) {
    if (ms === null || ms === undefined) return '';
    var m = Math.floor((now - Number(ms)) / 60000);
    if (m < 1) return W.t('justNow');
    if (m < 60) return W.t('ctAgeMin', [m]);
    var h = Math.floor(m / 60);
    if (h < 24) return W.t('ctAgeHour', [h]);
    return W.t('ctAgeDay', [Math.floor(h / 24)]);
  }

  /* ===== Pure rules (tested in node) ======================================================================== */

  /* v2 ledgerIndex(): the parts that have ever moved. */
  function ledgerIndex(ledger) {
    var seen = {}, l = arr(ledger), i;
    for (i = 0; i < l.length; i++) if (l[i] && l[i].partId !== null && l[i].partId !== undefined) seen[String(l[i].partId)] = true;
    return seen;
  }

  /* v2 stockState(): 'unknown' | 'negative' | 'never' | 'out' | 'held'. */
  function stockState(p, moved) {
    var raw = p ? p.qty : null;
    if (raw === null || raw === undefined || raw === '') return 'unknown';
    var q = Number(raw);
    if (!isNum(q)) return 'unknown';
    if (q < 0) return 'negative';
    if (q === 0) return moved && moved[String(p.id)] ? 'out' : 'never';
    return 'held';
  }

  /* v2 requestRows(). `cache` is { jobcards, buses, users, parts, ledger }. */
  function waiting(cache, now) {
    var cards = arr(cache.jobcards), buses = arr(cache.buses), users = arr(cache.users), parts = arr(cache.parts);
    var ledger = arr(cache.ledger), moved = ledgerIndex(ledger), byJob = {}, out = [], i, j, c, r;
    void now;
    for (i = 0; i < ledger.length; i++) {
      if (ledger[i] && ledger[i].jobId !== null && ledger[i].jobId !== undefined) byJob[String(ledger[i].jobId) + '|' + String(ledger[i].partId)] = true;
    }
    for (i = 0; i < cards.length; i++) {
      c = cards[i];
      if (!c || c._deleted) continue;
      for (j = 0; j < arr(c.partRequests).length; j++) {
        r = c.partRequests[j];
        if (!r) continue;
        var part = byId(parts, r.partId);
        var fulfilled = r.status === 'fulfilled';
        /* Fulfilled with no ledger row against it is a half-finished state, and the row says so by staying. */
        if (fulfilled && byJob[String(c.id) + '|' + String(r.partId)]) continue;
        var st = part ? stockState(part, moved) : 'unknown';
        out.push({
          id: String(r.id || (c.id + ':' + j)), cardId: c.id, partId: r.partId,
          name: String(r.partName || (part ? part.name : r.partId) || ''),
          unit: part ? String(part.unit || '') : '',
          qty: Number(r.qty), reg: regOf(buses, c.busId), who: nameOf(users, r.by),
          at: r.at === null || r.at === undefined ? null : Number(r.at),
          stock: part && isNum(Number(part.qty)) && st !== 'never' && st !== 'unknown' ? Number(part.qty) : null,
          none: st === 'out' || st === 'negative', uncounted: st === 'never', orphan: fulfilled
        });
      }
    }
    out.sort(function (a, b) {
      var x = a.at, y = b.at;
      if (x === null && y === null) return a.id < b.id ? -1 : 1;
      if (x === null) return 1;
      if (y === null) return -1;
      return x - y || (a.id < b.id ? -1 : 1);
    });
    return out;
  }

  /* v2 trust(), for the ring: the share of lines of the NEWEST count whose variance was zero. */
  function shelf(audits) {
    var newest = null, a = arr(audits), i;
    for (i = 0; i < a.length; i++) {
      if (!a[i] || a[i]._deleted) continue;
      if (!newest || Number(a[i].at) > Number(newest.at)) newest = a[i];
    }
    if (!newest) return { ever: false, pct: null, lines: 0, mismatches: [], at: null };
    var lines = arr(newest.lines), matched = 0, bad = [];
    for (i = 0; i < lines.length; i++) {
      if (Number(lines[i] && lines[i].variance) === 0) matched++;
      else if (lines[i]) bad.push({ partId: lines[i].partId, system: lines[i].system, counted: lines[i].counted, variance: lines[i].variance });
    }
    return { ever: true, pct: lines.length ? Math.round(matched * 100 / lines.length) : null, lines: lines.length, mismatches: bad, at: Number(newest.at) };
  }

  /* v2 low() / isLow(): a level that is set and a book at or under it. The emptiest first (v2's counter order). */
  function isLow(p) {
    if (!p || p._deleted) return false;
    var lvl = Number(p.reorderLevel);
    if (!isNum(lvl) || lvl <= 0) return false;
    var q = Number(p.qty);
    return isNum(q) && q <= lvl;
  }
  function low(parts) {
    var out = [], l = arr(parts), i;
    for (i = 0; i < l.length; i++) if (isLow(l[i])) out.push(l[i]);
    out.sort(function (a, b) { return (Number(a.qty) / (Number(a.reorderLevel) || 1)) - (Number(b.qty) / (Number(b.reorderLevel) || 1)); });
    return out;
  }

  /* v2 matches(): case ignored, anywhere in the name or the part number, nothing fuzzy. */
  function matches(p, q) {
    if (!q) return true;
    var needle = String(q).toLowerCase();
    if (String((p && p.name) || '').toLowerCase().indexOf(needle) >= 0) return true;
    var no = String((p && p.partNo) || '').toLowerCase();
    return no !== '' && no.indexOf(needle) >= 0;
  }
  function partHits(parts, q, cap) {
    var out = [], l = arr(parts), i, n = trim(q);
    for (i = 0; i < l.length && out.length < cap; i++) if (l[i] && !l[i]._deleted && matches(l[i], n)) out.push(l[i]);
    return out;
  }

  /* v2's bills list: newest first; found by supplier, items text, bill number or the names of the parts on its lines. */
  function billRows(purchases, parts, q) {
    var names = {}, p = arr(parts), b = arr(purchases), out = [], i, k, needle = trim(q).toLowerCase();
    for (i = 0; i < p.length; i++) if (p[i] && p[i].id !== null && p[i].id !== undefined) names[String(p[i].id)] = String(p[i].name || '');
    for (i = 0; i < b.length; i++) {
      var bl = b[i];
      if (!bl || bl._deleted) continue;
      if (needle) {
        var said = [bl.supplier, bl.items, bl.billNo];
        for (k = 0; k < arr(bl.lines).length; k++) said.push(names[String(bl.lines[k] && bl.lines[k].partId)] || '');
        if (said.join(' ').toLowerCase().indexOf(needle) < 0) continue;
      }
      out.push(bl);
    }
    out.sort(function (x, y) { return (Number(y.at) || 0) - (Number(x.at) || 0); });
    return out;
  }

  function openCards(cards) {
    var out = [], l = arr(cards), i;
    for (i = 0; i < l.length; i++) {
      if (!l[i] || l[i]._deleted || l[i].status === 'done' || l[i].status === 'verified') continue;
      out.push(l[i]);
    }
    return out;
  }

  /* A name as it is told apart from another: the case and the spaces of it are nobody's meaning. */
  function sameName(s) { return trim(s).replace(/\s+/g, ' ').toLowerCase(); }
  function partNamed(parts, name) {
    var want = sameName(name), l = arr(parts), i;
    if (!want) return null;
    for (i = 0; i < l.length; i++) if (l[i] && !l[i]._deleted && sameName(l[i].name) === want) return l[i];
    return null;
  }

  /* Two shops can have one name. The one that was picked is meant (`id`), else the one with the bill's GST number, else
     the first: a bill always went to the first, and what the second is owed stood under the other. */
  function vendorOf(vendors, name, gstin, id) {
    var want = sameName(name), no = taxNo(gstin), l = arr(vendors), first = null, theirs = null, i, v;
    if (!want) return null;
    for (i = 0; i < l.length; i++) {
      v = l[i];
      if (!v || v._deleted) continue;
      if (id && String(v.id) === String(id)) return v;      // renamed since it was picked, too
      if (sameName(v.name) !== want) continue;
      if (!first) first = v;
      if (!theirs && no && taxNo(v.gstin) === no) theirs = v;
    }
    return theirs || first;
  }
  function taxNo(s) { return String(s === null || s === undefined ? '' : s).toUpperCase().replace(/[^0-9A-Z]/g, ''); }

  /* ===== The writes (v2's records, field for field) ========================================================= */

  /* v2 issueWrites(), for a part that is not reused (the spec has no "reused" tick: v2's ledger row carries
     reused:false and unitCost the part's own). */
  function issueWrites(part, card, qty, who, now, reqId) {
    var unit = Number(part.unitCost) || 0, cost = qty * unit, k, i;
    var by = who && who.id ? who.id : null;
    var ledger = {
      id: 'l-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      partId: part.id, type: 'out', qty: qty, jobId: card.id, reason: 'Issued to job',
      reused: false, unitCost: unit, by: by, at: now
    };
    var nextPart = copy(part);
    nextPart.qty = (Number(part.qty) || 0) - qty;
    nextPart.updatedAt = now;
    var nextCard = copy(card), lines = [], found = false;
    for (i = 0; i < arr(card.partsUsed).length; i++) {
      var l = copy(card.partsUsed[i]);
      if (String(l.partId) === String(part.id) && !l.reused) {
        l.qty = (Number(l.qty) || 0) + qty;
        l.cost = (Number(l.cost) || 0) + cost;
        found = true;
      }
      lines.push(l);
    }
    if (!found) lines.push({ partId: part.id, qty: qty, cost: cost, reused: false });
    nextCard.partsUsed = lines;
    nextCard.updatedAt = now;
    if (reqId) {
      var reqs = [];
      for (i = 0; i < arr(card.partRequests).length; i++) {
        var rc = copy(card.partRequests[i]);
        if (String(rc.id) === String(reqId)) { rc.status = 'fulfilled'; rc.fulfilledBy = by; rc.fulfilledAt = now; }
        reqs.push(rc);
      }
      nextCard.partRequests = reqs;
    }
    void k;
    return { ledger: ledger, part: nextPart, card: nextCard, book: nextPart.qty };
  }

  /* A bill dated today is stamped now; dated earlier, noon of that day (the stock still moved today). */
  function dateAt(str, now) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m || String(str) === ymd(now)) return now;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0).getTime();
  }

  /* v2 receiveWrites(). draft: { supplier, newSupplier, gstin, billNo, date, total, items: [{ partId | newKey, name, qty,
     rate }], newParts: [{ key, name, unit, level, partNo }], lines: [{ text, qty }], read }. `parts` and `vendors` as the
     device has them at the save.

     A PART MADE ON THIS BILL IS ONE RECORD, with its first stock on it. v2 wrote it with nothing on the shelf and then
     again with the stock. The server writes down every change of a count on a part it knows, and one that no stock line in
     the same sending explains stands among the stock nobody can account for, against whoever saved it (sync_server.py
     _log_stock_moves). A part it has never seen has no count to change. So whatever reaches it first, the part or its
     stock line, alone or together, there is nothing to explain. */
  function receiveWrites(draft, parts, vendors, who, now) {
    var B = root.NextBillRead, supplier = trim(draft.supplier) || trim(draft.newSupplier);
    var vendor = vendorOf(vendors, supplier, draft.gstin, draft.supplierId), newVendor = null, i, k;
    if (!vendor && supplier) {
      /* Vendor ids are stable by design, so an existing supplier is matched and never duplicated. */
      newVendor = { id: 'vend-' + now.toString(36), name: supplier, category: '', isRepairVendor: false, phone: '', email: '',
                    gstin: trim(draft.gstin), city: '', notes: '', createdAt: now };
      vendor = newVendor;
    }
    var by = who && who.id ? who.id : null;
    var lines = [], made = [], news = {}, next = {}, moves = [], said = [], items = 0, unmatched = 0;
    var partOf = function (it) {
      if (it.partId) { var live = byId(parts, it.partId); return live && !live._deleted ? live : null; }
      var n = null, j;
      for (j = 0; j < arr(draft.newParts).length; j++) if (draft.newParts[j].key === it.newKey) n = draft.newParts[j];
      if (!n || !trim(n.name)) return null;
      if (!news[n.key]) {
        news[n.key] = partNamed(parts, n.name);            // a colleague made it while this bill was being typed
        if (!news[n.key]) {
          news[n.key] = { id: uidOf('p-', now) + '-' + made.length, name: trim(n.name), partNo: trim(n.partNo), category: '',
                          unit: String(n.unit || 'pc'), unitCost: 0, reorderLevel: Number(n.level) || 0, qty: 0 };
          made.push(news[n.key].id);
        }
      }
      return news[n.key];
    };
    for (i = 0; i < arr(draft.items).length; i++) {
      var it = draft.items[i] || {};
      var qty = Math.round(Number(it.qty) || 0), rate = Number(it.rate) || 0, p = partOf(it);
      if (qty <= 0) continue;
      if (!p) { unmatched++; if (trim(it.name)) said.push(trim(it.name) + ' ×' + qty); continue; }      // the part was deleted since: its words stay on the bill
      lines.push({ partId: p.id, qty: qty, cost: rate });
      said.push(String(p.name) + ' ×' + qty);
      items += qty;
      var cur = next[p.id];
      if (!cur) { cur = copy(p); next[p.id] = cur; }
      var have = Number(cur.qty) || 0, cost = Number(cur.unitCost) || 0;
      /* Weighted average, so a bill at a new price does not rewrite history; a line with no price leaves it. */
      if (rate > 0) cur.unitCost = (have + qty) > 0 ? Math.round((Math.max(have, 0) * cost + qty * rate) / (Math.max(have, 0) + qty)) : rate;
      cur.qty = have + qty;
      cur.updatedAt = now;
      moves.push({ id: uidOf('l-', now) + '-' + i, partId: p.id, type: 'in', qty: qty, jobId: null,
                   reason: 'Purchase from ' + supplier, rate: rate, by: by, at: now });      // rate: the server works the average out from it
    }
    arr(draft.lines).forEach(function (l) { unmatched++; said.push(String(l.text) + (Number(l.qty) > 0 ? ' ×' + Number(l.qty) : '')); });
    var updates = [];
    for (k in next) if (Object.prototype.hasOwnProperty.call(next, k)) updates.push(next[k]);
    var purchase = {
      id: uidOf('pur-', now), supplier: supplier, vendorId: vendor ? vendor.id : null,
      billNo: trim(draft.billNo), billPhoto: '', amount: B.num(draft.total) || 0, items: said.join(', '), lines: lines,
      paymentStatus: 'pending', paidAt: null, paidBy: null, at: dateAt(draft.date, now), by: by
    };
    /* what Claude read off the bill, when it was read: kept with it, to be checked later (v2) */
    if (draft.read) { purchase.gstin = trim(draft.gstin); purchase.readByAi = B.record(draft.read); }
    return { vendor: newVendor, made: made, purchase: purchase, parts: updates, ledger: moves, unmatched: unmatched, items: items };
  }

  /* v2 countWrites(). entries: [{ id, typed }] in the order shown. */
  function countWrites(entries, parts, who, now, mode) {
    var lines = [], updates = [], moves = [], i, k, by = who && who.id ? who.id : null;
    var shrink = 0, found = 0;
    for (i = 0; i < arr(entries).length; i++) {
      var typed = trim(entries[i].typed);
      if (typed === '') continue;                 // a line nobody counted is not a line
      var n = Number(typed);
      if (!isNum(n) || n < 0) continue;
      var counted = Math.round(n), p = byId(parts, entries[i].id);
      if (!p) continue;
      var book = Number(p.qty) || 0, variance = counted - book, each = Number(p.unitCost) || 0;
      var value = Math.abs(variance) * each;
      lines.push({ partId: p.id, system: book, counted: counted, variance: variance, value: variance < 0 ? value : 0 });
      if (variance < 0) shrink += value; else if (variance > 0) found += value;
      if (variance === 0) continue;
      var nx = copy(p);
      nx.qty = counted;
      nx.updatedAt = now;
      updates.push(nx);
      moves.push({
        id: 'l-' + now.toString(36) + '-' + i.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
        partId: p.id, type: variance < 0 ? 'out' : 'in', qty: Math.abs(variance), jobId: null,
        reason: variance < 0 ? 'Audit shortfall (shrinkage)' : 'Audit surplus', by: by, at: now,
        counted: counted        // what was on the shelf: the server sets the book by it, whenever the line arrives
      });
    }
    void k;
    return {
      audit: { id: 'au-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36), at: now, by: by,
               mode: mode === 'blind' ? 'blind' : 'full', lines: lines, shrinkValue: shrink, foundValue: found },
      parts: updates, ledger: moves, corrected: updates.length, mismatches: updates.length
    };
  }

  /* ===== State the screen keeps (module level: a redraw must not forget the search or what was handed over) ==== */

  var HANDED_FOR = 120000;       // "Handed over" stays on its row this long: the next refresh after that removes it
  var ui = { query: '', showAll: false, handed: {}, key: null, ready: false, failed: false };
  var WAIT_CAP = 20, LOW_CAP = 5, HIT_CAP = 30, BILL_CAP = 100;

  function _reset() { ui = { query: '', showAll: false, handed: {}, key: null, ready: false, failed: false }; }
  function _handed(row, now) { ui.handed[row.id] = { row: row, at: now }; }

  /* ===== The screen ========================================================================================= */

  var STORES = ['parts', 'ledger', 'jobcards', 'audits', 'purchases', 'vendors', 'components', 'buses', 'users', 'meta'];

  function cacheOf(ctx) {
    var o = {}, i;
    for (i = 0; i < STORES.length; i++) o[STORES[i]] = ctx.rows(STORES[i]);
    return o;
  }

  function garageName(meta) {
    var m = arr(meta), i;
    for (i = 0; i < m.length; i++) if (m[i] && m[i].key === 'garage') return trim(m[i].biz || m[i].name);
    return '';
  }

  /* Rows to draw in "Waiting": the request rows, with a just-handed one kept (as it was) after the book and the card
     no longer ask for it, until it expires. */
  function waitingNow(cache, now) {
    var rows = waiting(cache, now), seen = {}, i, id, h, out = [];
    for (i = 0; i < rows.length; i++) seen[rows[i].id] = true;
    for (id in ui.handed) {
      if (!Object.prototype.hasOwnProperty.call(ui.handed, id)) continue;
      h = ui.handed[id];
      if (now - h.at >= HANDED_FOR) { delete ui.handed[id]; continue; }
      if (!seen[id]) rows.push(h.row);
    }
    rows.sort(function (a, b) {
      var x = a.at === null ? Infinity : a.at, y = b.at === null ? Infinity : b.at;
      return x - y || (a.id < b.id ? -1 : 1);
    });
    for (i = 0; i < rows.length; i++) out.push(rows[i]);
    return out;
  }

  function waitCard(r, ctx, now, may) {
    var K = root.Kit, handed = ui.handed[r.id] && now - ui.handed[r.id].at < HANDED_FOR;
    var stock;
    if (r.none) stock = '<span class="ct-stock ct-red">' + esc(W.t('ctNoneLeft')) + '</span>';
    else if (r.uncounted || r.stock === null) stock = '<span class="ct-stock">' + esc(W.t('ctNotCounted')) + '</span>';
    else stock = '<span class="ct-stock">' + esc(W.t('ctOnShelf', [group(r.stock) + (r.unit ? ' ' + r.unit : '')])) + '</span>';
    var pill = handed ? '<span class="ct-pill ct-pill-green">' + esc(W.t('ctHandedOver')) + '</span>'
      : (may ? '<span class="ct-pill' + (r.none ? ' ct-pill-orange' : '') + '">' + esc(W.t(r.none ? 'ctOrder' : 'ctHandOver')) + '</span>' : '');
    var inner = '<span class="ct-wait-top"><span class="ct-wait-part">' + esc(r.name + (isNum(r.qty) ? ' × ' + group(r.qty) : '')) + '</span>' +
      '<span class="ct-wait-time">' + esc(age(r.at, now)) + '</span></span>' +
      '<span class="ct-wait-meta">' + esc(W.t('ctIsWaiting', [r.reg, r.who])) + '</span>' +
      '<span class="ct-wait-foot">' + stock + pill + '</span>';
    if (handed || !may) return '<div class="ct-wait' + (handed ? ' ct-done' : '') + '">' + inner + '</div>';
    return '<button type="button" class="ct-wait" data-act="ctHand" data-args="' + esc(r.id) + '">' + inner + '</button>';
  }

  function ringCard(sh, cache) {
    var C = 2 * Math.PI * 28, pct = sh.pct === null ? 0 : sh.pct;
    var parts = cache.parts, line;
    if (!sh.ever) line = W.t('ctNoCountYet');
    else if (!sh.mismatches.length) line = W.t('ctAllMatch');
    else {
      var p = byId(parts, sh.mismatches[0].partId), nm = p ? String(p.name) : String(sh.mismatches[0].partId);
      line = sh.mismatches.length === 1 ? W.t('ctMismatchOne', [nm]) : W.t('ctMismatchMany', [sh.mismatches.length, nm]);
    }
    return '<div class="ct-ring-card"><svg class="ct-ring" viewBox="0 0 64 64" aria-hidden="true">' +
      '<circle class="ct-ring-track" cx="32" cy="32" r="28"/>' +
      (sh.ever && pct > 0 ? '<circle class="ct-ring-bar" cx="32" cy="32" r="28" stroke-dasharray="' + (C * pct / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 32 32)"/>' : '') +
      '</svg><div class="ct-ring-t">' +
      (sh.ever && sh.pct !== null ? '<span class="ct-ring-n">' + esc(W.t('ctMatch', [sh.pct])) + '</span>' : '') +
      '<span class="ct-ring-l">' + esc(line) + '</span></div></div>';
  }

  function partRow(p, moved) {
    var st = stockState(p, moved);
    return root.Kit.row({
      act: 'ctPart', args: String(p.id), title: String(p.name == null ? p.id : p.name),
      sub: st === 'never' || st === 'unknown' ? W.t('ctNotCounted') : W.t('ctOnShelf', [figure(p)]),
      icon: { name: 'box', tone: 'grey' }, chevron: true
    });
  }

  function sectionHead(title, meta) {
    return '<div class="k-section"><h2 class="k-section-t">' + esc(title) + '</h2>' + (meta ? '<span class="ct-meta">' + esc(meta) + '</span>' : '') + '</div>';
  }

  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. Nobody at
     the counter, a shelf never counted and a part that is not found may only not have come yet. */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }

  /* The whole Counter, as one string. o.ready: the stores have been read (without it the waiting list is a skeleton, the
     tiles are still there: a person with a mechanic in front of them must not wait for a sync to hand over a part);
     o.failed: they could not be; o.query: what is typed in the search field. */
  function html(ctx, o) {
    o = o || {};
    var K = root.Kit, now = ctx.now(), cache = cacheOf(ctx);
    var ready = o.ready === undefined ? ui.ready : o.ready;
    var failed = o.failed === undefined ? ui.failed : o.failed;
    var q = o.query === undefined ? ui.query : o.query;
    var u = ctx.user || {}, moved = ledgerIndex(cache.ledger);
    var mayIssue = ctx.can('issuePart'), mayReceive = ctx.can('receiveStock');
    var g = garageName(cache.meta), nParts = 0, i, coming = arriving(ctx);
    for (i = 0; i < cache.parts.length; i++) if (cache.parts[i] && !cache.parts[i]._deleted) nParts++;

    var out = K.header({ title: W.t('counter'), sub: g ? W.t('ctStoreOf', [g]) : '', avatar: { id: u.id, name: u.name } });
    out += K.search({ id: 'ct-q', placeholder: ready && nParts && !coming ? W.t('ctSearchN', [group(nParts)]) : W.t('ctSearchAny') });

    if (trim(q)) {
      var hits = partHits(cache.parts, q, HIT_CAP);
      out += sectionHead(W.t('ctFound'), '');
      out += hits.length
        ? K.group({ rows: hits.map(function (p) { return partRow(p, moved); }) })
        : coming ? K.skeleton(2) : K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('ctNoResults', [trim(q)])) + '</span>' } })] });
      return '<div class="ct-screen ct-counter">' + out + '</div>';
    }

    var tiles = '';
    if (mayIssue) tiles += '<button type="button" class="ct-tile ct-tile-dark" data-act="ctIssue" data-control="counter-issue">' + Icon('issue', 22) + '<span>' + esc(W.t('issueAPart')) + '</span></button>';
    if (mayReceive) tiles += '<button type="button" class="ct-tile" data-act="ctStockIn" data-control="counter-stockin" aria-label="' + esc(W.t('stockArrived') + '. ' + W.t('photographBill')) + '">' + Icon('receive', 22) + '<span>' + esc(W.t('stockArrived')) + '</span></button>';
    if (tiles) out += '<div class="ct-tiles">' + tiles + '</div>';

    /* Waiting at the counter */
    var rows = ready ? waitingNow(cache, now) : [];
    var shown = ui.showAll ? rows : rows.slice(0, WAIT_CAP);
    out += sectionHead(W.t('waitingAtCounter'), coming || (ready && rows.length ? W.t('ctLeft', [rows.length]) : ''));
    if (failed) out += K.error({ title: W.t('ctFailed'), act: 'ctRetry' });
    else if (!ready || (coming && !rows.length)) out += K.skeleton(2);
    else if (!rows.length) out += K.group({ rows: [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('ctNobody')) + '</span>' } })] });
    else {
      out += '<div class="ct-waits">' + shown.map(function (r) { return waitCard(r, ctx, now, mayIssue); }).join('') + '</div>';
      if (rows.length > shown.length) out += '<div class="ct-more">' + K.button({ label: W.t('seeAll') + (coming ? '' : ' ' + rows.length), kind: 'secondary', act: 'ctMoreWaiting' }) + '</div>';
    }

    /* The shelf */
    if (ready && !failed) {
      out += sectionHead(W.t('ctShelfHead'), '');
      out += coming ? K.skeleton(1) : ringCard(shelf(cache.audits), cache);
      var lows = low(cache.parts);
      if (lows.length) {
        var lrows = lows.slice(0, LOW_CAP).map(function (p) {
          return K.row({ act: 'ctPart', args: String(p.id), dot: 'amber', title: String(p.name == null ? p.id : p.name),
            right: { text: W.t('ctReorderAt', [figure(p), group(Number(p.reorderLevel))]), tone: 'amber' } });
        });
        if (lows.length > LOW_CAP) lrows.push(K.row({ act: 'ctLow', title: W.t('seeAll') + (coming ? '' : ' ' + lows.length), chevron: true }));
        out += '<div class="ct-lows">' + K.group({ rows: lrows }) + '</div>';
      }
    }

    /* counterMore (UI 2.2): the slices' rows by their orders, around the screen's own two: Count a shelf at 80, Bills
       at 90 (parity UI 2.4: Suppliers, 95, stands next to Bills) */
    /* Not before the stores are read: who is waiting and what runs low come in above these, and they went down by half a
       screen under a finger on its way ("Log diesel" pressed, a job card opened). The two tiles never wait. */
    if (!ready) return '<div class="ct-screen ct-counter">' + out + '</div>';
    var slot = function (from, below) { return typeof App !== 'undefined' && App.slotRows ? App.slotRows('counterMore', ctx, undefined, [from, below]) : []; };
    var more = slot(-Infinity, 80);
    if (ctx.can('viewStore')) more.push(K.row({ act: 'ctCount', title: W.t('ctCountShelf'), icon: { name: 'box', tone: 'grey' }, chevron: true, control: 'counter-count' }));
    more = more.concat(slot(80, 90));
    if (ctx.can('bills')) more.push(K.row({ act: 'ctBills', title: W.t('ctBills'), icon: { name: 'receipt', tone: 'grey' }, chevron: true, control: 'counter-bills' }));
    more = more.concat(slot(90, Infinity));
    if (more.length) out += '<div class="ct-lows">' + K.group({ rows: more }) + '</div>';
    return '<div class="ct-screen ct-counter">' + out + '</div>';
  }

  /* The stores are read once per person; a failed read is said (a retry row), never an empty list. */
  function copyNow() { return (typeof S !== 'undefined' && S && S.cache) || null; }
  function ensure(ctx) {
    var key = (ctx.user && ctx.user.id) || '';
    /* of this copy in memory: a sign-in begins a new one on the same open page (today.js asksNow), the same person's too */
    if (ui.key === key && ui.of === copyNow()) return;
    ui.key = key; ui.ready = false; ui.failed = false;
    var load = Promise.resolve(ctx.load(STORES)), mine = ui.of = copyNow();      // after the asking: that begins a new copy itself when another person's was open
    load.then(function () { if (ui.of !== mine) return; ui.ready = true; ui.failed = false; ctx.redraw(); },
      function () { if (ui.of !== mine) return; ui.failed = true; ui.ready = true; ctx.redraw(); });
  }

  var cur = { ctx: null };

  function wire(el) {
    if (el.__ctWired) return;
    el.__ctWired = true;
    var K = root.Kit;
    if (typeof App !== 'undefined' && App.slotRows) K.on(el, 'slot', function (b) { App.slotOpen(cur.ctx)(b); });
    K.on(el, 'ctIssue', function (b) { cur.ctx.open('issue', undefined, b); });
    K.on(el, 'ctStockIn', function (b) { cur.ctx.open('stockIn', undefined, b); });
    K.on(el, 'ctHand', function (b) { cur.ctx.open('issue', { reqId: String(b.args) }, b); });
    K.on(el, 'ctPart', function (b) { cur.ctx.open('part', { id: String(b.args) }, b); });
    K.on(el, 'ctLow', function (b) { cur.ctx.open('ctLow', undefined, b); });
    K.on(el, 'ctCount', function (b) { cur.ctx.open('countShelf', undefined, b); });
    K.on(el, 'ctBills', function (b) { cur.ctx.open('bills', undefined, b); });
    K.on(el, 'ctMoreWaiting', function () { ui.showAll = true; cur.ctx.redraw(); });
    K.on(el, 'ctRetry', function () { ui.key = null; ui.failed = false; ui.ready = false; cur.ctx.redraw(); });
    /* Typing in the search field redraws the results under it and leaves the field alone (the cursor stays). */
    el.addEventListener('input', function (ev) {
      if (!ev.target || ev.target.id !== 'ct-q') return;
      ui.query = ev.target.value;
      var box = el.querySelector('.ct-screen'), field = box && box.querySelector('.k-search');
      if (!field) return;
      /* everything below the search field is replaced; the header and the field itself (and its cursor) are not */
      var tmp = root.document.createElement('div');
      tmp.innerHTML = html(cur.ctx);
      var after = tmp.querySelector('.k-search'), n;
      while (field.nextSibling) box.removeChild(field.nextSibling);
      n = after ? after.nextSibling : null;
      while (n) { var nx = n.nextSibling; box.appendChild(n); n = nx; }
    });
  }

  function render(el, ctx) {
    cur.ctx = ctx;
    ensure(ctx);
    var doc = root.document, active = doc && doc.activeElement, refocus = active && active.id === 'ct-q', pos = refocus ? active.selectionStart : 0;
    el.innerHTML = html(ctx);
    wire(el);
    var box = el.querySelector('#ct-q');
    if (box) {
      box.value = ui.query;
      if (refocus) { box.focus(); try { box.setSelectionRange(pos, pos); } catch (e) { /* a search field may refuse */ } }
    }
  }

  /* ===== Pickers (the kit's picker draws every row; the part list has 2,400) ================================= */

  /* make() -> { placeholder, find(q) -> { rows: [{ id, title, sub }], more: n }, add(q) }, out of the stores as they are:
     asked again when the first copy of them is here. add: the last row of the list, for what is typed and is not in it.
     A search field and a capped list; done(item, q) when one is chosen, done(null, q) for the last row. */
  function finderList(o, q, coming) {
    var K = root.Kit, f = o.find(q), last = o.add && !coming ? o.add(q) : '', r;
    if (!f.rows.length && coming) return K.skeleton(3);
    r = f.rows.map(function (it) { return K.row({ act: 'ctPickIt', args: String(it.id), title: it.title, sub: it.sub }); });
    if (!f.rows.length) r.push(K.row({ title: { html: '<span class="k-muted">' + esc(W.t('kitNoResults', [q])) + '</span>' } }));
    if (last) r.push(last);
    return '<div class="k-group">' + r.join('') + '</div>' + (f.more ? '<p class="k-foot">' + esc(W.t('ctKeepTyping', [f.rows.length])) + '</p>' : '');
  }
  /* -> { html, wire(q) }: drawn by whoever asks, as a sheet's body or as a step in one, then wired with what the search
     starts with. */
  function finder(h, make, ctx, done) {
    var K = root.Kit, el = h.el, mine = { o: make(), done: done };
    /* the first copy is here: the list alone, under what is typed; not once this sheet has gone back to its form, or on to
       another list */
    var again = function () {
      if (el.__ctFinder !== mine || !el.querySelector('#ct-pick-list')) return;
      mine.o = make();
      list();
    };
    var list = function () {
      var box = el.querySelector('#ct-pick-list'), q = el.querySelector('#ct-pick-q');
      if (box) box.innerHTML = finderList(el.__ctFinder.o, q ? q.value : '', arriving(ctx));
    };
    var picked = function (id) {
      var fx = el.__ctFinder, hit = null, box = el.querySelector('#ct-pick-q'), q = box ? box.value : '', all = fx.o.find(q).rows, i;
      for (i = 0; i < all.length; i++) if (String(all[i].id) === String(id)) hit = all[i];
      if (id === null || hit) fx.done(hit, q);
    };
    return {
      html: K.search({ id: 'ct-pick-q', placeholder: mine.o.placeholder }) + '<div id="ct-pick-list">' + finderList(mine.o, '', arriving(ctx, again)) + '</div>',
      wire: function (q) {
        el.__ctFinder = mine;
        K.on(el, 'ctPickIt', function (b) { picked(String(b.args)); });
        K.on(el, 'ctPickNew', function () { picked(null); });
        if (q) { el.querySelector('#ct-pick-q').value = q; list(); }
        if (el.__ctFinderIn) return;
        el.__ctFinderIn = true;
        el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'ct-pick-q' && el.__ctFinder) list(); });
        /* at a desk: from the search down into the list */
        el.addEventListener('keydown', function (ev) {
          var to = ev.key === 'ArrowDown' && ev.target && ev.target.id === 'ct-pick-q' ? el.querySelector('#ct-pick-list button') : null;
          if (to) { ev.preventDefault(); to.focus(); }
        });
      }
    };
  }
  /* Its own sheet over the one that asked (two sheets at most). Resolves the item, or null if it is closed. */
  function pickSheet(title, make, ctx) {
    return new Promise(function (resolve) {
      var settled = false;
      var wire = function (h) {
        var f = finder(h, make, ctx, function (item) { settled = true; resolve(item); h.close(); });
        h.update(f.html);
        f.wire();
      };
      /* over a second sheet with typing the kit asks first, and opens this after the answer or never (kit.js openSheet) */
      var h = root.Kit.sheet.open({
        name: 'ctPick', title: title, detent: 'large', body: '',
        onOpen: wire,
        onClose: function () { if (!settled) { settled = true; resolve(null); } }
      });
      if (h) wire(h);
    });
  }

  /* `news`: the parts made on the bill being typed, { key, name }, or none. They are found like any other, so that a name
     typed twice is one part. A part of exactly the name typed stands first, wherever the list has it. */
  function partFinder(cache, news) {
    var moved = ledgerIndex(cache.ledger);
    var isNew = function (n) { return { id: n.key, title: { html: newTag() + ' ' + esc(n.name) } }; };
    var isPart = function (p) {
      var st = stockState(p, moved);
      return { id: p.id, title: String(p.name == null ? p.id : p.name),
        sub: (p.partNo ? String(p.partNo) + ' · ' : '') + (st === 'never' || st === 'unknown' ? W.t('ctNotCounted') : W.t('ctOnShelf', [figure(p)])) };
    };
    return {
      placeholder: W.t('ctFindPart'),
      find: function (q) {
        var hits = partHits(cache.parts, q, HIT_CAP + 1), more = hits.length > HIT_CAP, same = partNamed(cache.parts, q);
        if (same) hits = [same].concat(hits.filter(function (p) { return p !== same; }));
        var mine = arr(news).filter(function (n) { return matches(n, trim(q)); });
        return { more: more, rows: mine.map(isNew).concat(hits.slice(0, HIT_CAP).map(isPart)) };
      }
    };
  }
  function newTag() { return root.Kit.badge(W.t('brNewTag'), 'blue'); }

  /* ===== Issue sheet ======================================================================================== */

  /* What the issue sheet knows, from its state and the stores: is it ready, what does it say, why not. */
  function issueView(st, cache) {
    var card = st.cardId ? byId(cache.jobcards, st.cardId) : null;
    var part = st.partId ? byId(cache.parts, st.partId) : null;
    var n = Number(st.qty), qtyOk = trim(st.qty) !== '' && isNum(n) && n > 0;
    var v = { ok: false, hint: '', confirm: '', card: card, part: part, qty: qtyOk ? Math.round(n) : 0 };
    if (!card) { v.hint = W.t('ctNeedCard'); return v; }
    if (!part) { v.hint = W.t('ctNeedPart'); return v; }
    if (!qtyOk) { v.hint = W.t('ctNeedQty'); return v; }
    v.ok = true;
    var from = Number(part.qty), qtyUnit = group(v.qty) + (part.unit ? ' ' + part.unit : '');
    var reg = regOf(cache.buses, card.busId);
    v.confirm = isNum(from)
      ? W.t('ctIssueConfirm', [qtyUnit, String(part.name), reg, card.id, group(from), group(from - v.qty)])
      : W.t('ctIssueConfirmNoBook', [qtyUnit, String(part.name), reg, card.id]);
    return v;
  }

  /* The three writes, in order. Resolves { ok, book, negative }; the toast says where the book landed. */
  function hand(st, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), v = issueView(st, cache), now = ctx.now();
    if (!v.ok) return Promise.resolve({ ok: false });
    var row = null, rows = waiting(cache, now), i;
    for (i = 0; i < rows.length; i++) if (st.reqId && rows[i].id === String(st.reqId)) row = rows[i];
    var w = issueWrites(v.part, v.card, v.qty, ctx.user, now, st.reqId);
    return ctx.write('ledger', w.ledger).then(function () { return ctx.write('parts', w.part); })
      .then(function () { return ctx.write('jobcards', w.card); })
      .then(function () {
        /* the row is kept as it was, but its stock line must say where the book is NOW, not before the hand-over */
        if (row) { row.stock = w.book; row.none = w.book <= 0; row.uncounted = false; _handed(row, now); }
        K.toast(w.book < 0 ? W.t('ctIssuedNeg', [group(w.book)]) : W.t('ctIssued', [group(w.book)]));
        return { ok: true, book: w.book, negative: w.book < 0 };
      }, function () {
        K.toast(W.t('ctIssueFailed'));
        return { ok: false };
      });
  }

  function valueRow(label, value, act, extra) {
    return root.Kit.row({ act: act, title: label, chevron: true, control: extra,
      right: { html: '<span class="ct-val' + (value ? '' : ' ct-val-empty') + '">' + esc(value || W.t('ctChoose')) + '</span>' } });
  }

  function issueBody(st, cache) {
    var K = root.Kit, v = issueView(st, cache), card = v.card, part = v.part;
    var cardVal = card ? regOf(cache.buses, card.busId) + (card.problem ? ' · ' + String(card.problem) : '') : '';
    var partVal = part ? String(part.name) + ' · ' + W.t('ctOnShelf', [figure(part)]) : '';
    var unit = part && part.unit ? part.unit : '';
    return K.group({ head: W.t('ctFor'), rows: [valueRow(W.t('ctJobCard'), cardVal, 'ctPickCard')] }) +
      '<div class="ct-gap"></div>' +
      K.group({ head: W.t('ctPartHead'), rows: [valueRow(W.t('ctPartHead'), partVal, 'ctPickPart')] }) +
      '<div class="ct-gap"></div>' +
      K.group({ head: W.t('ctHowMany'), rows: [
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctQuantity')) + '</span>' +
        '<input class="k-field-in ct-num" id="ct-qty" type="text" inputmode="numeric" autocomplete="off" value="' + esc(st.qty) + '">' +
        (unit ? '<span class="ct-unit">' + esc(unit) + '</span>' : '') + '</label>'] }) +
      '<p class="ct-confirm" data-ct-confirm>' + esc(v.confirm) + '</p>';
  }

  function issueSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), now = ctx.now();
    var st = { cardId: null, partId: null, qty: '', reqId: null, working: false };
    args = args || {};
    if (args.reqId) {
      /* The card AND the part come from the request, because the mechanic named both; the quantity is still typed. */
      var rows = waitingNow(cache, now), i;
      for (i = 0; i < rows.length; i++) if (rows[i].id === String(args.reqId)) { st.cardId = rows[i].cardId; st.partId = rows[i].partId; st.reqId = rows[i].id; }
    } else if (args.partId) st.partId = String(args.partId);
    var v = issueView(st, cache);
    return {
      name: 'issue', title: W.t('issueAPart'), detent: 'large',
      body: issueBody(st, cache),
      actions: [K.button({ label: W.t('ctHandOver'), kind: 'primary', act: 'ctIssueSave', disabled: true, control: 'issue-save', hint: v.hint || ' ' })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var vv = issueView(st, cacheOf(ctx));
          var c = el.querySelector('[data-ct-confirm]'), b = el.querySelector('[data-act="ctIssueSave"]'), hint = el.querySelector('.k-hint');
          if (c) c.textContent = vv.confirm;
          if (b) { if (vv.ok && !st.working) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
          if (hint) { hint.textContent = vv.ok ? '' : vv.hint; hint.hidden = vv.ok; }
        };
        var redraw = function () { h.update(issueBody(st, cacheOf(ctx))); foot(); };
        ctx.load(['parts', 'ledger', 'jobcards', 'buses']).then(redraw, redraw);
        K.on(el, 'ctPickCard', function () {
          pickSheet(W.t('ctJobCard'), function () {
            var c = cacheOf(ctx), open = openCards(c.jobcards);
            return { placeholder: W.t('ctFindCard'), find: function (q) {
              var n = trim(q).toLowerCase().replace(/\s+/g, '');
              var hits = open.filter(function (x) {
                return !n || (regOf(c.buses, x.busId) + ' ' + String(x.problem || '') + ' ' + x.id).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0;
              });
              return { more: false, rows: hits.map(function (x) { return { id: x.id, title: regOf(c.buses, x.busId), sub: String(x.problem || '') + ' · ' + dateName(x.createdAt) }; }) };
            } };
          }, ctx).then(function (it) { if (it) { st.cardId = it.id; redraw(); } });
        });
        K.on(el, 'ctPickPart', function () {
          pickSheet(W.t('ctPartHead'), function () { return partFinder(cacheOf(ctx)); }, ctx).then(function (it) { if (it) { st.partId = it.id; redraw(); } });
        });
        el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'ct-qty') { st.qty = ev.target.value; foot(); }
        });
        K.on(el, 'ctIssueSave', function () {
          if (st.working || !issueView(st, cacheOf(ctx)).ok) return;
          st.working = true;
          var b = el.querySelector('[data-act="ctIssueSave"]');
          if (b) { b.setAttribute('aria-disabled', 'true'); b.querySelector('span').textContent = W.t('ctSaving'); }
          hand(st, ctx).then(function (r) {
            if (r.ok) { h.close(); return; }
            st.working = false;
            if (b) b.querySelector('span').textContent = W.t('ctHandOver');
            foot();
          });
        });
      }
    };
  }

  /* ===== Part sheet ========================================================================================= */

  function shortDate(ms) { return dateName(ms); }

  function issuedThisMonth(ledger, partId, now) {
    var d = new Date(now), from = new Date(d.getFullYear(), d.getMonth(), 1).getTime(), n = 0, l = arr(ledger), i;
    for (i = 0; i < l.length; i++) {
      if (l[i] && String(l[i].partId) === String(partId) && l[i].type === 'out' && l[i].jobId !== null && l[i].jobId !== undefined && Number(l[i].at) >= from) n += Number(l[i].qty) || 0;
    }
    return n;
  }

  /* The newest bill line that names the part and carries a price; else the part's own averaged price. */
  function lastPrice(cache, p) {
    var b = billRows(cache.purchases, cache.parts, ''), i, k;
    for (i = 0; i < b.length; i++) {
      var lines = arr(b[i].lines);
      for (k = 0; k < lines.length; k++) if (lines[k] && String(lines[k].partId) === String(p.id) && Number(lines[k].cost) > 0) return Number(lines[k].cost);
    }
    return Number(p.unitCost) > 0 ? Number(p.unitCost) : null;
  }

  /* Pieces (rotables) that belong to a part: the record names it, or the part is of that kind ("Tyre 10.00-20" holds
     tyres). Components carry no part id today, so the kind is what ties them; a clutch plate holds none. */
  function piecesOf(cache, p) {
    var c = arr(cache.components), out = [], name = String(p.name || '').toLowerCase(), i;
    for (i = 0; i < c.length; i++) {
      if (!c[i] || c[i]._deleted) continue;
      var kind = String(c[i].kind || '').toLowerCase();
      if ((c[i].partId && String(c[i].partId) === String(p.id)) || (kind && name.indexOf(kind) >= 0)) out.push(c[i]);
    }
    return out;
  }

  function historyRows(cache, p, now) {
    var l = arr(cache.ledger), mine = [], i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].partId) === String(p.id)) mine.push(l[i]);
    mine.sort(function (a, b) { return (Number(b.at) || 0) - (Number(a.at) || 0); });
    void now;
    return mine.slice(0, 10).map(function (e) {
      var text, reason = String(e.reason || '');
      if (/^Audit/.test(reason)) text = W.t('ctCountedWord');
      else if (e.type === 'in') text = W.t('ctReceived');
      else {
        var job = e.jobId ? byId(cache.jobcards, e.jobId) : null;
        text = job ? W.t('ctIssuedTo', [regOf(cache.buses, job.busId)]) : W.t('ctIssuedToCard');
      }
      var n = Number(e.qty) || 0;
      return root.Kit.row({ title: text, sub: shortDate(e.at), right: (e.type === 'in' ? '+' : '−') + group(n) });
    });
  }

  /* Who is offered a count. It writes an audit, the part and a ledger row, and the server takes those from the owner, the
     supervisor and the store (sync_server.py WRITE_ROLES): the three who may issue a part. Not `viewStore`, which lets a
     mechanic look a part up: he was offered "Count this part", his phone then said what he had typed, and the server
     refused all three (review of 22 Dec). */
  function mayCount(ctx) { return ctx.can('issuePart'); }

  function levelOf(p) { var n = Number(p && p.reorderLevel); return isNum(n) && n > 0 ? n : 0; }

  /* The level's own tile. Whoever may receive stock sets it, which is also who the server takes a part from (WRITE_ROLES):
     a mechanic, who looks parts up here, sees it and cannot. */
  function levelTile(p, ctx) {
    var lvl = levelOf(p), inner = '<span class="ct-stat-l">' + esc(W.t('ctReorderLabel')) + '</span><span class="ct-stat-v">' + esc(lvl ? group(lvl) : W.t('ctNoLevel')) + '</span>';
    if (!ctx.can('receiveStock')) return '<div class="ct-stat">' + inner + '</div>';
    return '<button type="button" class="ct-stat pa-stat k-press" data-act="ctLevel" data-control="part-level">' + inner +
      '<span class="pa-stat-a">' + esc(W.t(lvl ? 'ctLevelChange' : 'ctLevelSet')) + '</span></button>';
  }

  function partBody(p, cache, ctx, again) {
    var K = root.Kit, now = ctx.now(), moved = ledgerIndex(cache.ledger), st = stockState(p, moved);
    var known = st !== 'never' && st !== 'unknown', coming = arriving(ctx, again);
    var lp = lastPrice(cache, p);
    var zero = known && Number(p.qty) <= 0;
    function stat(label, value, cls) { return '<div class="ct-stat"><span class="ct-stat-l">' + esc(label) + '</span><span class="ct-stat-v' + (cls ? ' ' + cls : '') + '">' + esc(value) + '</span></div>'; }
    var out = '<div class="ct-stats">' +
      stat(W.t('ctOnTheShelf'), known ? figure(p) : '–', zero ? 'ct-red' : '') +
      levelTile(p, ctx) +
      stat(W.t('ctIssuedMonth'), coming ? '–' : group(issuedThisMonth(cache.ledger, p.id, now))) +
      stat(W.t('ctLastPrice'), lp === null ? '–' : rupees(lp)) + '</div>';
    if (ctx.can('manageComponents')) {
      var pcs = piecesOf(cache, p);
      if (pcs.length) {
        out += '<div class="ct-gap" data-control="part-pieces"></div>' + K.group({ head: W.t('ctPieces'), rows: pcs.slice(0, 20).map(function (c) {
          return K.row({ title: String(c.label || c.id) + ' · ' + (c.serial ? String(c.serial) : W.t('ctNoSerial')),
            sub: [c.busId ? regOf(cache.buses, c.busId) : '', c.position ? String(c.position) : ''].filter(function (x) { return !!x; }).join(' · '),
            right: String(c.state || '') });
        }) });
      }
    }
    var hist = historyRows(cache, p, now);
    if (typeof App !== 'undefined' && App.slotRows) { var pa = App.slotGroup('partActions', ctx, p); if (pa) out += '<div class="ct-gap"></div>' + pa; }
    if (coming && !hist.length) out += sectionHead(W.t('ctHistory'), coming) + K.skeleton(2);
    else out += '<div class="ct-gap"></div>' + K.group({ head: W.t('ctHistory'), rows: hist.length ? hist : [K.row({ title: { html: '<span class="k-muted">' + esc(W.t('ctNoHistory')) + '</span>' } })] });
    if (mayCount(ctx)) out += '<div class="ct-gap"></div>' + K.group({ rows: [K.row({ act: 'ctCountThis', title: { html: '<span class="ct-tint">' + esc(W.t('ctCountThis')) + '</span>' } })] });
    return out;
  }

  /* One sheet opens the next after the first has gone (the kit keeps two at most, and a sheet opened in the same
     breath as one closing has its history entry undone by the close). */
  function swap(h, ctx, name, args) {
    h.close();
    setTimeout(function () { ctx.open(name, args); }, 300);
  }

  /* A whole number, 0 or more, as it is typed; null when it is none. */
  function levelNum(v) { var t = trim(v); return /^\d+$/.test(t) ? Number(t) : null; }

  /* THE LEVEL AND NOTHING ELSE. The part goes to the server whole, with the count this device last heard of, so ctx.write
     is told that the level is what this save is about ('levelAt', v2/db.js put): the server takes the level and leaves the
     count as it has it. The part is read again first, for what was saved on this device since the sheet opened. */
  function saveLevel(id, n, ctx) {
    return freshPart(id, ctx).then(function (p) {
      if (!p) throw new Error('no such part');
      p.reorderLevel = n;
      return ctx.write('parts', p, 'levelAt');
    });
  }

  function partSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), p = byId(cache.parts, args && args.id);
    if (!p) return null;
    var h = null, step = null;
    /* a step that is open stays: the view is drawn again when it ends */
    function late() { K.afterPress(again); }
    function again() { var c = cacheOf(ctx), q = byId(c.parts, p.id); if (h && q && !(step && step.on())) h.renew(partBody(q, c, ctx, again)); }
    var acts = ctx.can('issuePart') ? [K.button({ label: W.t('ctIssueThis'), kind: 'primary', act: 'ctIssueThis', control: 'part-issue' })] : undefined;
    return {
      name: 'part', title: String(p.name == null ? p.id : p.name),
      sub: [p.category ? String(p.category) : '', p.unit ? String(p.unit) : ''].filter(function (x) { return !!x; }).join(' · ') || undefined,
      detent: 'large', body: partBody(p, cache, ctx, again), actions: acts, fresh: again,
      onOpen: function (handle) {
        h = handle;
        ctx.load(['ledger', 'purchases', 'components', 'jobcards']).then(late, late);
        if (typeof App !== 'undefined' && App.slotRows) K.on(h.el, 'slot', App.slotOpen(ctx));
        K.on(h.el, 'ctCountThis', function () { swap(h, ctx, 'countShelf', { partId: String(p.id) }); });
        K.on(h.el, 'ctIssueThis', function () { swap(h, ctx, 'issue', { partId: String(p.id) }); });
        if (ctx.can('receiveStock')) K.on(h.el, 'ctLevel', function (b) { step = levelStep(h, p.id, ctx, again, b); });
      }
    };
  }

  /* "Reorder at", as a step in the part's sheet. */
  function levelStep(h, id, ctx, again, from) {
    var K = root.Kit, el = h.el, was = levelOf(byId(ctx.rows('parts'), id)), start = was ? String(was) : '', typed = start, working = false;
    var step = root.NextStep.open(h, {
      body: K.group({ rows: [K.field({ id: 'ct-level', label: W.t('ctReorderLabel'), inputmode: 'numeric', maxlength: 5, value: start })] }) +
        '<p class="sh-err" data-ct-level-bad hidden>' + esc(W.t('ctLevelBad')) + '</p><p class="sh-fact">' + esc(W.t('ctLevelZero')) + '</p>',
      footer: K.button({ label: W.t('ctLevelSave'), kind: 'primary', act: 'ctLevelSave', disabled: true, control: 'part-level-save', hint: W.t('ctLevelNeed') }), n: 1,
      guard: function () { return !working && trim(typed) !== start; },
      onBack: again, from: from
    });
    var box = el.querySelector('#ct-level'), bad = el.querySelector('[data-ct-level-bad]');
    var foot = function () {
      var ok = trim(typed) !== '' && levelNum(typed) !== was, b = el.querySelector('[data-act="ctLevelSave"]'), hint = el.querySelector('.k-sheet-act .k-hint');
      if (!b) return;
      if (ok && !working) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
      b.querySelector('span').textContent = W.t(working ? 'ctSaving' : 'ctLevelSave');
      if (hint) { hint.textContent = working ? '' : W.t('ctLevelNeed'); hint.hidden = ok; }
    };
    box.addEventListener('input', function () { typed = box.value; bad.hidden = true; foot(); });
    K.on(el, 'ctLevelSave', function () {
      var n = levelNum(typed);
      if (working || !step.on()) return;
      if (n === null) { bad.hidden = false; box.focus(); return; }
      working = true; foot();
      saveLevel(id, n, ctx).then(function () {
        count('part:level');
        K.toast(W.t(away() ? 'shSavedPhone' : 'ctLevelSaved'));
        K.afterPress(function () { if (step.on()) { h.dirty(false); step.end(); } });
      }, function () { working = false; K.toast(W.t('shNotSaved')); if (step.on()) foot(); });
    });
    return step;
  }

  /* ===== Running low (the whole list behind "See all") ====================================================== */

  function lowSpec(args, ctx) {
    var K = root.Kit;
    function body() {
      return K.group({ rows: low(ctx.rows('parts')).slice(0, 100).map(function (p) {
        return K.row({ act: 'ctPart', args: String(p.id), dot: 'amber', title: String(p.name == null ? p.id : p.name),
          right: { text: W.t('ctReorderAt', [figure(p), group(Number(p.reorderLevel))]), tone: 'amber' } });
      }) });
    }
    function again(h) { h.renew(body()); }
    return {
      name: 'ctLow', title: W.t('ctLowTitle'), detent: 'large', body: body(), fresh: again,
      onOpen: function (h) {
        again(h);                       // the desk brings it back with the body it had at first
        K.on(h.el, 'ctPart', function (b) { ctx.open('part', { id: String(b.args) }, b); });
      }
    };
  }

  /* ===== Count a shelf ====================================================================================== */

  function shelfNames(parts) {
    var seen = {}, out = [], l = arr(parts), i, c;
    for (i = 0; i < l.length; i++) {
      c = trim(l[i] && l[i].category);
      if (c && !l[i]._deleted) { if (!seen[c]) { seen[c] = 0; out.push(c); } seen[c]++; }
    }
    out.sort();
    return out.map(function (n) { return { id: n, title: n, n: seen[n] }; });
  }
  var COUNT_CAP = 200;         // v2 LIST_CAP: a shelf is twenty to sixty lines, never the whole catalogue

  function countRows(st, cache) {
    var l = arr(cache.parts), out = [], i;
    for (i = 0; i < l.length && out.length < COUNT_CAP; i++) {
      var p = l[i];
      if (!p || p._deleted) continue;
      if (st.partId ? String(p.id) !== String(st.partId) : (!st.shelf || trim(p.category) !== st.shelf)) continue;
      out.push(p);
    }
    return out;
  }
  function countBody(st, cache) {
    var K = root.Kit, rows = countRows(st, cache), out = '';
    if (!st.partId) out += K.group({ rows: [valueRow(W.t('ctShelfPick'), st.shelf, 'ctPickShelf')] }) + '<div class="ct-gap"></div>';
    if (rows.length) {
      out += '<div class="k-group">' + rows.map(function (p) {
        var t = Object.prototype.hasOwnProperty.call(st.typed, p.id) ? st.typed[p.id] : '';
        return '<label class="k-field"><span class="k-field-l">' + esc(String(p.name == null ? p.id : p.name)) + '</span>' +
          '<input class="k-field-in ct-num" type="text" inputmode="numeric" autocomplete="off" data-ct-count="' + esc(p.id) + '" placeholder="' + esc(Number(p.qty) || 0) + '" value="' + esc(t) + '">' +
          (p.unit ? '<span class="ct-unit">' + esc(p.unit) + '</span>' : '') + '</label>';
      }).join('') + '</div>';
    }
    return out;
  }
  function countReady(st, cache) {
    var rows = countRows(st, cache), i;
    for (i = 0; i < rows.length; i++) {
      var t = trim(Object.prototype.hasOwnProperty.call(st.typed, rows[i].id) ? st.typed[rows[i].id] : ''), n = Number(t);
      if (t !== '' && isNum(n) && n >= 0) return true;
    }
    return false;
  }

  function saveCount(st, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), entries = countRows(st, cache).map(function (p) { return { id: p.id, typed: Object.prototype.hasOwnProperty.call(st.typed, p.id) ? st.typed[p.id] : '' }; });
    var w = countWrites(entries, cache.parts, ctx.user, ctx.now(), 'full');
    if (!w.audit.lines.length) return Promise.resolve({ ok: false });
    /* One transaction (commit below). The server sets a count by its ledger line and reads no number off the part, so a
       save that broke off before the line was a count nobody else ever saw. */
    var as = function (store) { return function (o) { return { store: store, obj: o }; }; };
    return commit(ctx, [{ store: 'audits', obj: w.audit }].concat(w.ledger.map(as('ledger')), w.parts.map(as('parts')))).then(function () {
      K.toast(!w.mismatches ? W.t('ctCountSavedAll') : (w.mismatches === 1 ? W.t('ctCountSavedOne') : W.t('ctCountSaved', [w.mismatches])));
      return { ok: true };
    }, function () { K.toast(W.t('ctCountFailed')); return { ok: false }; });
  }

  function countSpec(args, ctx) {
    var K = root.Kit, st = { partId: args && args.partId ? String(args.partId) : null, shelf: '', typed: {}, working: false };
    var cache = cacheOf(ctx), p = st.partId ? byId(cache.parts, st.partId) : null;
    return {
      name: 'countShelf', title: p ? String(p.name) : W.t('ctCountShelf'), detent: 'large',
      body: countBody(st, cache),
      actions: [K.button({ label: W.t('ctSaveCount'), kind: 'primary', act: 'ctSaveCount', disabled: true, control: 'count-save', hint: W.t('ctCountHint') })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var ok = countReady(st, cacheOf(ctx)) && !st.working, b = el.querySelector('[data-act="ctSaveCount"]'), hint = el.querySelector('.k-hint');
          if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
          if (hint) hint.hidden = ok;
        };
        K.on(el, 'ctPickShelf', function () {
          pickSheet(W.t('ctShelfPick'), function () {
            var shelves = shelfNames(cacheOf(ctx).parts);
            return { placeholder: W.t('ctFindShelf'), find: function (q) {
              var n = trim(q).toLowerCase();
              return { more: false, rows: shelves.filter(function (s) { return !n || s.title.toLowerCase().indexOf(n) >= 0; }).map(function (s) { return { id: s.id, title: s.title, sub: W.t('ctPartsN', [group(s.n)]) }; }) };
            } };
          }, ctx).then(function (it) { if (it) { st.shelf = it.id; st.typed = {}; h.update(countBody(st, cacheOf(ctx))); foot(); } });
        });
        el.addEventListener('input', function (ev) {
          var id = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-ct-count');
          if (id) { st.typed[id] = ev.target.value; foot(); }
        });
        K.on(el, 'ctSaveCount', function () {
          if (st.working || !countReady(st, cacheOf(ctx))) return;
          st.working = true; foot();
          var b = el.querySelector('[data-act="ctSaveCount"]');
          if (b) b.querySelector('span').textContent = W.t('ctSaving');
          saveCount(st, ctx).then(function (r) {
            if (r.ok) { h.close(); return; }
            st.working = false;
            if (b) b.querySelector('span').textContent = W.t('ctSaveCount');
            foot();
          });
        });
      }
    };
  }

  /* ===== Stock arrived ====================================================================================== */

  /* THE DRAFT of a bill being typed or read; nothing of it is written before Save. next/sheets/billread.js says what a
     reading may change in it. `totalBy`: the total follows the sum of the items until somebody types one or a bill is
     read, and is theirs from then on. */
  function newDraft(now) {
    return { photo: '', supplier: '', supplierId: '', newSupplier: '', gstin: '', billNo: '', date: ymd(now), today: ymd(now), total: '', totalBy: 'sum',
      typed: {}, items: [], lines: [], newParts: [], openKey: null, read: null, rd: { state: 'idle', since: 0 }, working: false };
  }
  function num(v) { return root.NextBillRead.num(v); }
  /* Every line with a quantity and a price, matched to a part or not (parity UI, D20). */
  function sumOf(st) {
    var t = 0;
    arr(st.items).concat(arr(st.lines)).forEach(function (x) { if (Number(x.qty) > 0 && Number(x.rate) > 0) t += Number(x.qty) * Number(x.rate); });
    return t;
  }
  function totalOf(st) {
    var s;
    if (st.totalBy !== 'sum') return st.total;
    s = sumOf(st);
    return s > 0 ? root.NextBillRead.plain(s) : '';
  }

  /* What is still missing, the first thing first: the one line under Save. */
  function receiveReady(st) {
    var items = arr(st.items), i, why = '';
    if (!st.photo) why = 'ctNeedPhoto';
    else if (!(trim(st.supplier) || trim(st.newSupplier))) why = 'ctNeedSupplier';
    else {
      for (i = 0; i < items.length; i++) if (!(Number(items[i].qty) > 0)) why = 'ctNeedItem';      // read, but how many was not legible
      if (!items.length) why = 'ctNeedItem';
      if (!why && !(num(totalOf(st)) > 0)) why = 'ctNeedTotal';
    }
    return { ok: !why, hint: why ? W.t(why) : '' };
  }

  /* A live bill of the same supplier with the same number. The supplier by its record, or by the name on the bill. */
  function dupBill(purchases, vendors, supplier, billNo) {
    var no = trim(billNo).toLowerCase(), who = sameName(supplier), l = arr(purchases), v = vendorOf(vendors, supplier), i, b;
    if (!no || !who) return null;
    for (i = 0; i < l.length; i++) {
      b = l[i];
      if (!b || b._deleted || trim(b.billNo).toLowerCase() !== no) continue;
      if ((v && b.vendorId && String(b.vendorId) === String(v.id)) || sameName(b.supplier) === who) return b;
    }
    return null;
  }

  /* The lines under the total: what does not fit, one sentence each. They refuse nothing. */
  function warnings(st, cache, now) {
    var out = [], sum = sumOf(st), sub = st.read ? st.read.bill.subtotal : null, against = sub > 0 ? sub : num(totalOf(st)) || 0;
    if (sum > 0 && against > 0 && Math.abs(sum - against) > Math.max(50, against * 0.05)) out.push(W.t(sub > 0 ? 'ctSumOffSub' : 'ctSumOff', [rupees(sum), rupees(against)]));
    var dup = dupBill(cache.purchases, cache.vendors, trim(st.supplier) || st.newSupplier, st.billNo);
    if (st.date > ymd(now)) out.push(W.t('ctDateAhead'));
    if (dup) out.push(W.t('ctDupBill', [trim(st.billNo), root.Kit.day(Number(dup.at), new Date(Number(dup.at)).getFullYear() !== new Date(now).getFullYear()) || '–']));
    return out.concat(root.NextBillRead.checkLines(st.read)).map(function (x) { return '<p class="fl-warn">' + esc(x) + '</p>'; }).join('');
  }

  /* v2/ui/photos.js shrinkPhoto(): long side to 900 px, JPEG. Resolves a data URL, or '' when the file will not decode. */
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

  function billLine(l) {
    var amt = Number(l.qty) > 0 && isNum(l.rate) ? l.qty * l.rate : isNum(l.amount) ? l.amount : l.rate;
    return [Number(l.qty) > 0 ? '× ' + l.qty : '', isNum(amt) ? rupees(amt) : ''].filter(Boolean).join(' · ');
  }
  function wrapped(s) { return { html: '<span class="sh-wrap">' + esc(s) + '</span>' }; }
  function newPartOf(st, key) { for (var i = 0; i < st.newParts.length; i++) if (st.newParts[i].key === key) return st.newParts[i]; return null; }

  /* `o.coming`: what to say while the first copy of the data is still on its way. `o.failed`: the stores could not be read. */
  function stockBody(st, cache, now, o) {
    var K = root.Kit, B = root.NextBillRead, slot, byKey = Object.create(null), i;
    o = o || {};
    slot = '<label class="ct-slot' + (st.photo ? ' ct-slot-has' : '') + '">' +
      (st.photo ? '<img class="ct-slot-img" alt="" src="' + pic(st.photo) + '">' : Icon('camera', 28) + '<span class="ct-slot-t">' + esc(W.t('photographBill')) + '</span>') +
      '<input class="k-vh" id="ct-bill-photo" type="file" accept="image/*" capture="environment"></label>';
    var again = '<label class="k-row k-row-tap ct-tint-row" for="ct-bill-photo"><span class="k-row-main"><span class="k-row-title ct-tint">' + esc(W.t('ctTakeAgain')) + '</span></span></label>';
    if (st.items.length) for (i = 0; i < arr(cache.parts).length; i++) if (cache.parts[i]) byKey[cache.parts[i].id] = cache.parts[i];
    var items = st.items.map(function (it) {
      var p = it.newKey ? newPartOf(st, it.newKey) : byKey[it.partId], priced = Number(it.rate) > 0, name = p && trim(p.name) ? trim(p.name) : it.name || String(it.partId);
      return K.row({ act: 'ctItemOpen', args: it.key, title: it.newKey ? { html: newTag() + ' ' + esc(name) } : name,
        sub: wrapped(W.t('ctItemSub', [it.qty > 0 ? group(it.qty) : '–', priced ? rupees(it.rate) : '–'])),
        right: { html: '<span class="ct-amt">' + esc(priced && it.qty > 0 ? rupees(it.qty * it.rate) : '–') + '</span>' }, chevron: true });
    });
    items.push(K.row({ act: 'ctAddItem', title: { html: '<span class="ct-tint">' + esc(W.t('ctAddItem')) + '</span>' }, icon: { name: 'plus', tone: 'grey' } }));
    var lines = st.lines.map(function (l) {
      var sub = billLine(l);
      return K.row({ act: 'ctLineOpen', args: l.key, title: l.text, sub: sub ? wrapped(sub) : undefined, right: { html: '<span class="ct-tint">' + esc(W.t('ctChoose')) + '</span>' }, chevron: true });
    });
    /* a name and a number that a reading filled in are there to be checked to the last digit: each has the whole width */
    var supplier = [valueRow(W.t('ctSupplier'), st.supplier, 'ctPickSupplier'), K.field({ id: 'ct-new-supplier', label: W.t('ctNewSupplier'), value: st.newSupplier, stack: true })];
    if (st.gstin) supplier.push(K.row({ title: W.t('brGstin'), right: { text: st.gstin } }));
    /* each group in its own box, for the fade of what a reading filled in */
    var part = function (name, html) { return '<div class="ct-gap"></div><div data-ct-part="' + name + '">' + html + '</div>'; };
    return '<div class="ct-slot-wrap">' + slot + '</div>' + (st.photoBad ? '<p class="sh-err" role="alert">' + esc(W.t('ctPhotoBad')) + '</p>' : '') +
      (st.photo ? '<div class="k-group ct-again">' + again + '</div>' : '') +
      '<div id="br-read">' + (o.failed ? '' : B.blockHtml(st, Date.now(), o.coming)) + '</div>' +
      (o.failed ? '<p class="sh-err">' + esc(W.t('shCouldNot', [W.t('ctWhatStock')])) + '</p><div class="ct-more">' + K.button({ label: W.t('kitTapRetry'), kind: 'secondary', act: 'ctStockRetry' }) + '</div>' : '') +
      part('supplier', K.group({ head: W.t('ctSupplier'), rows: supplier }) + '<div id="ct-new-sup">' + newSupplierNote(st, cache, o) + '</div>') +
      part('bill', K.group({ head: W.t('ctBillHead'), rows: [
        K.field({ id: 'ct-bill-no', label: W.t('ctBillNo'), value: st.billNo, stack: true }),
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctDate')) + '</span><input class="k-field-in" id="ct-bill-date" type="date" max="' + esc(ymd(now)) + '" value="' + esc(st.date) + '"></label>'] })) +
      part('items', K.group({ head: W.t('ctItems'), rows: items })) +
      (lines.length ? part('lines', K.group({ head: W.t('brUnmatchedHead'), rows: lines, foot: W.t('brUnmatchedFoot') })) : '') +
      part('total', K.group({ head: W.t('ctTotal'), rows: [
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctBillTotal')) + '</span><input class="k-field-in pa-num" id="ct-bill-total" type="text" inputmode="decimal" autocomplete="off" value="' + esc(totalOf(st)) + '"></label>'] }) +
        '<div id="ct-bill-warn">' + warnings(st, cache, now) + '</div>');
  }

  /* A supplier who is not on the list, once the list is all here. */
  function isNewSupplier(st, cache) { var n = trim(st.supplier) || trim(st.newSupplier); return !!n && !vendorOf(cache.vendors, n); }
  function newSupplierNote(st, cache, o) {
    return !o.coming && !o.failed && isNewSupplier(st, cache) ? '<p class="sh-fact">' + esc(W.t('brNewSupplier')) + '</p>' : '';
  }

  /* A part as it stands in this device's database, else as the screens last read it. */
  function freshPart(id, ctx) {
    var D = root.DB;
    if (D && typeof D.get === 'function') return Promise.resolve(D.get('parts', id)).then(function (p) { return p && !p._deleted ? p : null; });
    var p = byId(ctx.rows('parts'), id);
    return Promise.resolve(p ? copy(p) : null);
  }
  function freshRows(store, ctx) {
    var D = root.DB;
    return D && typeof D.all === 'function' ? Promise.resolve(D.all(store)) : Promise.resolve(ctx.rows(store));
  }

  /* ONE SAVE, ONE TRANSACTION, as the gate passes do it (next/sheets/passes.js commit): all of the bill is in this device's
     database or none of it. Two reasons.
     A save that broke off in the middle left the bill without its stock, and pressing Save again booked it a second time.
     And the records are listed to be sent together. The server calls a changed count accounted for only by the stock lines
     that reach it in the same sending; with one put after another, a bill of forty lines is saved over some seconds and a
     sending in between took parts without theirs: an honest delivery stood among the stock nobody can explain. From the
     list on, v2/sync.js push() keeps a part and its lines in one sending, however full it is.
     THE STOCK LINES ARE LISTED BEFORE THE PARTS, and each record takes its stamp in that order: a part made on a bill has
     its first stock on it, and what is stamped later than the part is stock that came after (sync_server.py
     _in_first_count). */
  function commit(ctx, entries) {
    var D = root.DB, stores = [], chain = Promise.resolve();
    if (D && typeof D.putMany === 'function') {
      entries.forEach(function (e) { if (stores.indexOf(e.store) < 0) stores.push(e.store); });
      return Promise.resolve(D.putMany(entries)).then(function () {
        return ctx.load(stores).then(function () { ctx.redraw(); }, function () { /* it is saved; the screen reads it later */ });
      });
    }
    entries.forEach(function (e) { chain = chain.then(function () { return ctx.write(e.store, e.obj); }); });
    return chain;
  }

  function saveReceive(st, ctx) {
    var K = root.Kit, w = null;
    /* the parts and suppliers as they stand now: a part issued since the sheet opened has its new count */
    return Promise.all([freshRows('parts', ctx), freshRows('vendors', ctx)]).then(function (r) {
      w = receiveWrites({ supplier: st.supplier, supplierId: st.supplierId, newSupplier: st.newSupplier, gstin: st.gstin, billNo: st.billNo, date: st.date, total: totalOf(st),
        items: st.items.map(function (it) { var p = it.newKey ? newPartOf(st, it.newKey) : byId(ctx.rows('parts'), it.partId); return { partId: it.partId, newKey: it.newKey, name: p ? p.name : it.name, qty: it.qty, rate: it.rate }; }),
        newParts: st.newParts, lines: st.lines, read: st.read }, r[0], r[1], ctx.user, ctx.now());
      w.purchase.billPhoto = st.photo || '';
      var as = function (store) { return function (o) { return { store: store, obj: o }; }; };
      return commit(ctx, w.ledger.map(as('ledger')).concat(w.vendor ? [{ store: 'vendors', obj: w.vendor }] : [], [{ store: 'purchases', obj: w.purchase }], w.parts.map(as('parts'))));
    }).then(function () {
      if (/^data:/i.test(st.photo) && root.Sync && typeof root.Sync.queuePhoto === 'function') root.Sync.queuePhoto('purchases', w.purchase.id, 'billPhoto', st.photo);
      var n = w.parts.length;
      K.toast(away() ? W.t('shSavedPhone') : n === 1 ? W.t('ctBillSavedOne') : W.t('ctBillSaved', [n]));
      return { ok: true, writes: w };
    }, function () { K.toast(W.t('ctBillFailed')); return { ok: false }; });
  }
  function away() { return !!root.NextBillRead && root.NextBillRead.offline(); }
  function count(act) { try { if (typeof App !== 'undefined' && App.count) App.count(act); } catch (e) { /* counting never blocks a tap */ } }

  /* One line of a bill. args:
       item | line     what it opens on: an item on the bill, or a line of the bill nobody has matched yet; neither: a new one
       news()          the parts made on this bill, for the finder
       key()           a name for one more of them
       done(item, news)   the item as it is now, and the new part it is of, or null
       remove()        take the item off the bill
       closed()        however it closed
     A tap on a line used to take it off the bill at once (gaps sweep, A9): a storekeeper who tapped to put the quantity
     right lost the line. Now the tap opens the line here, as it is, with Remove below it. */
  function itemSpec(args, ctx) {
    var K = root.Kit, B = root.NextBillRead;
    args = args || {};
    var was = args.item || null, line = args.line || (was && was.line) || null, from = was || args.line, had = was && was.newKey ? args.news().filter(function (n) { return n.key === was.newKey; })[0] : null;
    var figureOf = function (v) { return Number(v) > 0 ? String(v) : ''; };
    var st = { partId: was && was.partId ? was.partId : null, made: had ? copy(had) : null, qty: from ? figureOf(from.qty) : '', rate: from ? figureOf(from.rate) : '' };
    var partNow = function () { return st.partId ? byId(ctx.rows('parts'), st.partId) : null; };
    var units = function () { return K.chips({ id: 'ctUnit', on: st.made.unit, items: B.UNITS.map(function (u) { return { id: u, label: u }; }) }); };
    var form = function () {
      var p = partNow(), name = st.made ? trim(st.made.name) : p ? String(p.name) : st.partId ? (was && was.name) || String(st.partId) : '';
      var unit = st.made ? st.made.unit : p && p.unit;
      var partRow = st.made ? K.row({ act: 'ctPickPart', title: W.t('ctPartHead'), chevron: true, right: { html: '<span class="ct-val" data-ct-part-name>' + esc(name) + '</span>' + newTag() } })
        : valueRow(W.t('ctPartHead'), name, 'ctPickPart');
      return (line ? '<p class="sh-fact">' + esc(W.t('ctOnBill', [line.text])) + '</p><div class="ct-gap"></div>' : '') +
        K.group({ rows: [partRow] }) + '<div class="ct-gap"></div>' +
        (st.made ? K.group({ head: W.t('brNewTag'), rows: [K.field({ id: 'ct-new-name', label: W.t('ctPartName'), value: st.made.name, maxlength: 80, stack: true })] }) +
          '<p class="fl-lab-t">' + esc(W.t('ctUnit')) + '</p><div data-ct-units>' + units() + '</div>' +
          K.group({ rows: [K.field({ id: 'ct-new-level', label: W.t('ctReorderLabel'), inputmode: 'numeric', maxlength: 5, value: st.made.level })] }) +
          '<p class="sh-err" data-ct-level-bad hidden>' + esc(W.t('ctLevelBad')) + '</p>' +
          (st.made.partNo ? '<p class="sh-fact">' + esc(W.t('ctPartNoRead', [st.made.partNo])) + '</p>' : '') + '<div class="ct-gap"></div>' : '') +
        K.group({ rows: [
          '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctQuantity')) + '</span><input class="k-field-in ct-num" id="ct-item-qty" type="text" inputmode="numeric" autocomplete="off" value="' + esc(st.qty) + '">' + (unit ? '<span class="ct-unit" data-ct-item-unit>' + esc(unit) + '</span>' : '') + '</label>',
          '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctPriceEach')) + '</span><input class="k-field-in ct-num" id="ct-item-rate" type="text" inputmode="decimal" autocomplete="off" value="' + esc(st.rate) + '"></label>'] }) +
        (was ? '<div class="ct-gap"></div>' + K.group({ rows: [K.row({ act: 'ctItemRemove', control: 'stockin-item-remove',
          title: { html: '<span class="fl-danger">' + esc(W.t('ctItemRemove')) + '</span>' } })] }) : '');
    };
    var ready = function () { return !!(st.partId || (st.made && trim(st.made.name))) && Math.round(num(st.qty) || 0) > 0 && num(st.rate) > 0; };
    /* the first thing that is wrong; with all three there, it can only be a number of pieces that is none ("0.4") */
    var hint = function () {
      if (st.made && !trim(st.made.name)) return W.t('ctNeedName');
      return W.t(trim(st.qty) && !(Math.round(num(st.qty) || 0) > 0) ? 'ctNeedWhole' : 'ctItemHint');
    };
    return {
      name: 'ctItem', title: W.t(from ? 'ctItemEdit' : 'ctAddItem'), detent: 'large', body: form(),
      actions: [K.button({ label: W.t(from ? 'ctItemDone' : 'ctAdd'), kind: 'primary', act: 'ctItemAdd', disabled: !ready(), hint: hint() })],
      onClose: function () { if (args.closed) args.closed(); },
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var ok = ready(), b = el.querySelector('[data-act="ctItemAdd"]'), hn = el.querySelector('.k-sheet-act .k-hint');
          if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
          if (hn) { hn.textContent = hint(); hn.hidden = ok; }
        };
        var redraw = function () { h.update(form()); foot(); };
        /* The part is chosen in this same sheet, as a step: a third sheet would take the place of this one's content. */
        var find = function (q, by) {
          var step, f;
          f = finder(h, function () {
            var o = partFinder(cacheOf(ctx), args.news ? args.news() : []);
            /* offered whenever something is typed, but not for a name that is on the list or on this bill already */
            o.add = function (typed) {
              var t = trim(typed).replace(/\s+/g, ' ');
              if (!t || partNamed(ctx.rows('parts'), t) || partNamed(args.news ? args.news() : [], t)) return '';
              return K.row({ act: 'ctPickNew', icon: { name: 'plus', tone: 'grey' }, title: { html: '<span class="ct-tint">' + esc(W.t('ctAddNew', [t])) + '</span>' }, control: 'stockin-new-part' });
            };
            return o;
          }, ctx, function (it, typed) {
            var made = it && args.news ? args.news().filter(function (n) { return n.key === it.id; })[0] : null;
            if (!it) {
              /* one more part, also when he was making one: another item of the bill may be of that one. What he had set
                 stays */
              made = { key: args.key(), name: trim(typed).replace(/\s+/g, ' ').slice(0, 80), unit: st.made ? st.made.unit : B.unitOf(line && line.unit),
                level: st.made ? st.made.level : '2', partNo: (line && line.partNo) || '' };
            }
            st.made = made ? copy(made) : null;
            st.partId = made ? null : it.id;
            h.dirty(true);
            step.end();
          });
          step = root.NextStep.open(h, { body: f.html, onBack: redraw, from: by });
          f.wire(q);
        };
        foot();
        K.on(el, 'ctPickPart', function (b) { find('', b); });
        el.addEventListener('input', function (ev) {
          var id = ev.target && ev.target.id, n;
          if (id === 'ct-item-qty') st.qty = ev.target.value;
          else if (id === 'ct-item-rate') st.rate = ev.target.value;
          else if (id === 'ct-new-name' && st.made) {
            st.made.name = ev.target.value;
            n = el.querySelector('[data-ct-part-name]');
            if (n) n.textContent = trim(st.made.name);
          } else if (id === 'ct-new-level' && st.made) { st.made.level = ev.target.value; el.querySelector('[data-ct-level-bad]').hidden = true; }
          else return;
          foot();
        });
        K.on(el, 'ctUnit', function (b) {
          var u = el.querySelector('[data-ct-item-unit]');
          st.made.unit = String(b.args);
          el.querySelector('[data-ct-units]').innerHTML = units();
          if (u) u.textContent = st.made.unit;
          h.dirty(true);
        });
        K.on(el, 'ctItemAdd', function () {
          var made = st.made, live, box;
          if (!ready()) return;
          if (made) {
            if (levelNum(made.level) === null) { el.querySelector('[data-ct-level-bad]').hidden = false; box = el.querySelector('#ct-new-level'); box.focus(); return; }
            made.name = trim(made.name).replace(/\s+/g, ' ');
            /* renamed here to a part there is, or to another one made on this bill: it is that part */
            live = partNamed(ctx.rows('parts'), made.name);
            made = live ? null : partNamed(args.news().filter(function (n) { return n.key !== made.key; }), made.name) || made;
          }
          args.done({ partId: live ? live.id : made ? null : st.partId, newKey: made ? made.key : null, name: made ? made.name : (live || partNow() || was || {}).name,
            qty: Math.round(num(st.qty)), rate: num(st.rate), line: line }, made);
          h.close();
        });
        K.on(el, 'ctItemRemove', function () { args.remove(); h.close(); });
        if (args.line) find(args.line.text.slice(0, 80));
      }
    };
  }

  function stockSpec(args, ctx) {
    var K = root.Kit, B = root.NextBillRead, st = newDraft(ctx.now()), h = null;
    var stores = 'reading', waiting = [], gone = false, asked = 0, shots = 0, shown = null, timer = null, keys = 0, top = 0;
    var uid = function () { return 'k' + (++keys); };
    var coming = function () { return stores === 'reading' ? W.t('kitLoading') : arriving(ctx, again); };
    var state = function () { return { coming: coming(), failed: stores === 'failed' }; };
    var body = function () { var o = state(); shown = o.failed ? '' : B.stateOf(st, o.coming); return stockBody(st, cacheOf(ctx), ctx.now(), o); };
    /* The form, drawn again from the draft. The field somebody is typing in keeps the cursor. */
    function redraw() {
      var a = root.document && root.document.activeElement, id, at = null;
      if (!h || gone) return;
      if (a && a.id && h.el.contains(a)) { id = a.id; try { at = [a.selectionStart, a.selectionEnd]; } catch (e) { /* a date has none */ } }
      h.update(body());
      foot();
      a = id && h.el.querySelector('#' + id);
      if (!a) return;
      a.focus({ preventScroll: true });
      if (at && at[0] !== null) { try { a.setSelectionRange(at[0], at[1]); } catch (e) { /* same */ } }
    }
    function again() { K.afterPress(redraw); }
    function foot() {
      var r = receiveReady(st), b = h.el.querySelector('[data-act="ctSaveBill"]'), hint = h.el.querySelector('.k-sheet-act .k-hint'), wait;
      if (stores === 'failed') r = { ok: false, hint: W.t('shCouldNot', [W.t('ctWhatStock')]) };
      /* a supplier who is not on the list, while the list is still coming, may be on it: saved now he would be there twice */
      else if (r.ok && isNewSupplier(st, cacheOf(ctx)) && (wait = coming())) r = { ok: false, hint: wait };
      if (b) {
        if (r.ok && !st.working) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
        b.querySelector('span').textContent = W.t(st.working ? 'ctSaving' : 'ctSaveBill');
      }
      if (hint) { hint.hidden = r.ok; hint.textContent = r.hint; }
      return r.ok;
    }
    /* what stands under a field somebody is typing in */
    function notes() {
      var c = cacheOf(ctx), w = h.el.querySelector('#ct-bill-warn'), n = h.el.querySelector('#ct-new-sup');
      if (w) w.innerHTML = warnings(st, c, ctx.now());
      if (n) n.innerHTML = newSupplierNote(st, c, state());
      foot();
    }
    /* the reading's block alone */
    function block() {
      var o = state(), box = h && !gone && h.el.querySelector('#br-read');
      if (!box || o.failed) return;
      shown = B.stateOf(st, o.coming);
      box.innerHTML = B.blockHtml(st, Date.now(), o.coming);
    }
    /* once a second: the seconds of a reading, and the signal that went or came back, which no event tells of when it is
       the server that could not be reached */
    function beat() {
      var s = h && h.el.querySelector('[data-br-secs]');
      if (!st.photo || gone) return;
      if (st.rd.state === 'reading') { if (s) s.textContent = B.secs(st, Date.now()); } else if (stores !== 'failed' && B.stateOf(st, coming()) !== shown) K.afterPress(block);
    }
    function load() {
      var land = function (how) { return function () { var w = waiting; stores = how; waiting = []; if (gone) return; K.afterPress(redraw); w.forEach(function (fn) { fn(); }); }; };
      stores = 'reading';
      ctx.load(['parts', 'vendors', 'ledger', 'purchases']).then(land('here'), land('failed'));
    }
    /* a list opened before its store is read would be empty: it opens a moment later */
    function whenRead(fn) { if (stores === 'reading') waiting.push(fn); else fn(); }

    function read() {
      var s = B.stateOf(st, coming()), mine = ++asked;
      if (s !== 'ready' && s !== 'failed') { block(); return; }
      count('bill:read');
      st.rd = { state: 'reading', since: Date.now() };
      block();
      B.read(st.photo).then(function (res) {
        var c = cacheOf(ctx), changed;
        if (gone || mine !== asked) return;                     // closed, or photographed again since: it is about nothing here
        if (!res.ok) { st.rd = { state: res.limit ? 'limit' : 'failed', since: 0 }; K.afterPress(block); return; }
        st.rd = { state: 'read', since: 0 };
        changed = B.fill(st, res, c.parts, c.vendors, uid);
        h.dirty(true);
        K.afterPress(function () {
          if (gone) return;
          redraw();
          Array.prototype.forEach.call(h.el.querySelectorAll('[data-ct-part]'), function (g) { if (changed[g.getAttribute('data-ct-part')]) g.classList.add('pa-arrive'); });
        });
      });
    }

    /* where the bill stands under what is opened over it: the desk draws it again, from its top */
    function mark() { var b = h.el.querySelector('.k-sheet-body'); if (b) top = b.scrollTop; }
    function at(list, key) { for (var i = 0; i < list.length; i++) if (list[i].key === key) return i; return -1; }
    function openItem(o, b) {
      var key = o.item || o.line ? (o.item || o.line).key : null, seen = st.read;
      st.openKey = key;
      mark();
      o.news = function () { return st.newParts.filter(function (n) { return st.items.some(function (it) { return it.newKey === n.key; }); }); };
      o.key = uid;
      o.closed = function () { st.openKey = null; };
      o.done = function (item, made) {
        var i, l, n = made ? at(st.newParts, made.key) : -1;
        item.key = key || uid();
        if (st.read !== seen) B.settle(st, item, made);         // read while this was open: what he finished counts once
        i = at(st.items, key); l = at(st.lines, key);
        if (i >= 0) st.items[i] = item; else st.items.push(item);
        if (l >= 0) st.lines.splice(l, 1);
        if (made) { if (n >= 0) st.newParts[n] = made; else st.newParts.push(made); }
        h.dirty(true);
        redraw();
      };
      o.remove = function () {
        var i = at(st.items, key), it = st.items[i];
        if (!it) return;
        st.items.splice(i, 1);
        if (it.line) { st.lines.push(it.line); st.lines.sort(function (x, y) { return x.at - y.at; }); }
        h.dirty(true);
        redraw();
      };
      ctx.open('ctItem', o, b);
    }

    return {
      name: 'stockIn', title: W.t('stockArrived'), detent: 'large', body: body(),
      actions: [K.button({ label: W.t('ctSaveBill'), kind: 'primary', act: 'ctSaveBill', disabled: true, control: 'stockin-save', hint: receiveReady(st).hint })],
      onClose: function () {
        gone = true;
        clearInterval(timer);
        ['online', 'offline'].forEach(function (e) { if (root.removeEventListener) root.removeEventListener(e, beat); });
      },
      /* the desk draws an entry again from its spec when the one over it closes: from the draft, then, not from `body` */
      onOpen: function (handle) {
        var el = handle.el, first = !h;
        h = handle;
        if (first) {
          load();
          timer = setInterval(beat, 1000);
          if (timer && typeof timer.unref === 'function') timer.unref();
          ['online', 'offline'].forEach(function (e) { if (root.addEventListener) root.addEventListener(e, beat); });
        } else {
          redraw();
          el.querySelector('.k-sheet-body').scrollTop = top;
        }
        el.addEventListener('change', function (ev) {
          var file, mine, input = ev.target;
          if (!input || input.id !== 'ct-bill-photo') return;
          file = input.files && input.files[0];
          if (!file) return;
          mine = ++shots;
          shrink(file, 900).then(function (data) {
            if (gone || mine !== shots) return;
            st.photoBad = !data;
            if (!data) {               // said, and the box emptied so that the same file can be chosen again
              input.value = '';
              K.afterPress(redraw);
              return;
            }
            st.photo = data;
            asked++;                   // an answer on its way is about the photo before this one
            if (st.rd.state !== 'limit') st.rd = { state: 'idle', since: 0 };
            h.dirty(true);
            K.afterPress(redraw);      // seconds after the camera: not under a press
          });
        });
        el.addEventListener('input', function (ev) {
          var id = ev.target && ev.target.id, v = ev.target && ev.target.value, box;
          if (id === 'ct-new-supplier') {
            st.newSupplier = v; st.typed.supplier = true;
            if (trim(v) && st.supplier) {        // the one named last is the supplier, and the form shows one
              st.supplier = st.supplierId = '';
              box = el.querySelector('[data-act="ctPickSupplier"] .ct-val');
              if (box) { box.textContent = W.t('ctChoose'); box.className = 'ct-val ct-val-empty'; }
            }
          } else if (id === 'ct-bill-no') { st.billNo = v; st.typed.billNo = true; }
          else if (id === 'ct-bill-date') { st.date = v; st.typed.date = true; }
          else if (id === 'ct-bill-total') { st.total = v; st.totalBy = 'own'; }
          else return;
          notes();
        });
        K.on(el, 'brRead', read);
        K.on(el, 'ctStockRetry', function () { load(); redraw(); });
        K.on(el, 'ctPickSupplier', function () {
          whenRead(function () {
            mark();
            pickSheet(W.t('ctSupplier'), function () {
              var vendors = arr(ctx.rows('vendors')).filter(function (v) { return v && !v._deleted; }), named = Object.create(null);
              vendors.forEach(function (v) { var n = sameName(v.name); named[n] = (named[n] || 0) + 1; });
              return { placeholder: W.t('ctSupplier'), find: function (q) {
                var n = trim(q).toLowerCase();
                return { more: false, rows: vendors.filter(function (v) { return !n || String(v.name || '').toLowerCase().indexOf(n) >= 0; }).slice(0, 50)
                  .map(function (v) {              // two of one name are told apart by what the first line of each does not say
                    var more = named[sameName(v.name)] > 1 ? trim(v.gstin) || trim(v.city) || trim(v.phone) : '';
                    return { id: v.id, title: String(v.name), sub: [trim(v.category), more].filter(Boolean).join(' \u00b7 ') };
                  }) };
              } };
            }, ctx).then(function (it) {
              if (!it) return;
              var v = byId(ctx.rows('vendors'), it.id);
              st.supplier = v ? String(v.name) : ''; st.supplierId = v ? String(v.id) : ''; st.newSupplier = '';
              st.typed.supplier = true;
              h.dirty(true);
              redraw();
            });
          });
        });
        K.on(el, 'ctAddItem', function (b) { whenRead(function () { openItem({}, b); }); });
        K.on(el, 'ctItemOpen', function (b) { var i = at(st.items, String(b.args)); if (i >= 0) openItem({ item: st.items[i] }, b); });
        K.on(el, 'ctLineOpen', function (b) { var i = at(st.lines, String(b.args)); if (i >= 0) openItem({ line: st.lines[i] }, b); });
        K.on(el, 'ctSaveBill', function () {
          if (st.working || !foot()) return;
          st.working = true; foot();
          saveReceive(st, ctx).then(function (r) {
            if (r.ok) { h.close(); return; }
            st.working = false;
            foot();
          });
        });
      }
    };
  }

  /* ===== Bills ============================================================================================== */

  /* What a bill says, for a reader: a sum that is no number is a dash, never nothing owed; what is no word is left out. */
  function word(v) { return v !== null && typeof v === 'object' ? '' : trim(v); }
  function billSum(b) { var a = num(b.amount); return a === null ? '–' : rupees(a); }
  function billRowHtml(b) {
    var K = root.Kit, paid = b.paymentStatus === 'paid';
    var when = dateName(b.at), no = word(b.billNo);
    return K.row({ act: 'ctBill', args: String(b.id), title: word(b.supplier) || W.t('ctNoSupplier'),
      sub: no ? W.t('ctBillLine', [no, when]) : W.t('ctBillNoNumber', [when]),
      right: { html: '<span class="ct-amt">' + esc(billSum(b)) + '</span> ' + K.badge(W.t(paid ? 'ctPaid' : 'ctUnpaid'), paid ? 'green' : 'orange') } });
  }
  function billList(cache, q, limit, coming) {
    var K = root.Kit, rows = billRows(cache.purchases, cache.parts, q);
    if (!rows.length && coming) return K.skeleton(4);
    if (!rows.length) return K.empty({ icon: 'receipt', title: trim(q) ? W.t('kitNoResults', [trim(q)]) : W.t('ctNoBills') });
    var shown = rows.slice(0, limit);
    return K.group({ rows: shown.map(billRowHtml) }) +
      (rows.length > shown.length ? '<div class="ct-more">' + K.button({ label: W.t('ctShowMore'), kind: 'secondary', act: 'ctMoreBills' }) + '</div>' : '');
  }

  function billsSpec(args, ctx) {
    var K = root.Kit, limit = BILL_CAP, q = '', el = null;
    /* the list alone, under what is typed: for a letter, for the stores once read, and as the bills change */
    var again = function () { K.renew(el && el.querySelector('#ct-bills-list'), list()); };
    function list() { return billList(cacheOf(ctx), q, limit, arriving(ctx, again)); }
    var first = list();
    return {
      name: 'bills', title: W.t('ctBills'), detent: 'large',
      body: K.search({ id: 'ct-bq', placeholder: W.t('ctFindBill') }) + '<div id="ct-bills-list" data-control="bills-list">' + first + '</div>', fresh: again,
      onOpen: function (h) {
        el = h.el;
        K.said(el.querySelector('#ct-bills-list'), first);
        var box = el.querySelector('#ct-bq');
        if (box) box.value = q;                         // at the desk it comes back here with a new box
        ctx.load(['purchases', 'parts', 'vendors']).then(again, again);
        el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'ct-bq') { q = ev.target.value; limit = BILL_CAP; again(); } });
        K.on(el, 'ctBill', function (b) { ctx.open('ctBill', { id: String(b.args) }, b); });
        K.on(el, 'ctMoreBills', function () { limit += BILL_CAP; again(); });
      }
    };
  }

  /* `o.still`: drawn inside that supplier's own sheet (suppliers.js), so the name is no way to it. */
  function billBody(b, cache, ctx, o) {
    var K = root.Kit, paid = b.paymentStatus === 'paid', rows = [], name = word(b.supplier), names = name || b.vendorId, items = word(b.items);
    function r(label, value) { return K.row({ title: label, right: { text: value } }); }
    if (names && !(o && o.still) && ctx.can('bills') && typeof App !== 'undefined' && App.registry && App.registry().sheets.supplier) {
      rows.push(K.row({ act: 'ctSupplier', title: W.t('ctSupplier'), right: { text: name || W.t('ctNoSupplier') }, chevron: true, control: 'bill-supplier' }));
    } else rows.push(r(W.t('ctSupplier'), name || W.t('ctNoSupplier')));
    if (items) rows.push(K.row({ title: W.t('ctItems'), sub: { html: '<span class="ct-wrap">' + esc(items) + '</span>' } }));
    rows.push(r(W.t('ctBillNo'), word(b.billNo) || '–'));
    rows.push(r(W.t('ctDate'), dateName(b.at) || '–'));
    rows.push(r(W.t('ctTotal'), billSum(b)));
    rows.push(K.row({ title: W.t('ctPay'), right: { html: K.badge(W.t(paid ? 'ctPaid' : 'ctUnpaid'), paid ? 'green' : 'orange') } }));
    return (b.billPhoto ? '<div class="ct-bill-photo"><img class="ct-bill-img" alt="" src="' + pic(b.billPhoto) + '"></div>' : '') +
      K.group({ rows: rows }) +
      (!paid && ctx.can('markPaid') ? '<div class="ct-more">' + K.button({ label: W.t('ctMarkPaid'), kind: 'secondary', act: 'ctMarkPaid', control: 'bill-markpaid' }) + '</div>' : '');
  }

  /* v2 markPaid(): one question first, naming the supplier and the amount; the only three fields a non-manager may
     change after entry (paymentStatus, paidAt, paidBy) and the stamp. Nothing in either app takes a payment back.
     The bill is read again after the answer: its page was drawn from the lists as they stood when it was opened, and the
     link of its photo, or somebody else's mark, may have come since. Paid or deleted meanwhile: nothing is left to do. */
  function markPaid(b, ctx) {
    var K = root.Kit;
    return K.dialog({ title: W.t('ctMarkPaid'), body: W.t('ctPaidAsk', [word(b.supplier) || '–', billSum(b)]), ok: W.t('ctMarkPaid') }).then(function (yes) {
      if (!yes) return { ok: false };
      return Promise.resolve(root.DB.get('purchases', b.id)).then(function (nx) {
        if (!nx || nx._deleted || nx.paymentStatus === 'paid') return { ok: true, was: true };
        var now = ctx.now();
        nx.paymentStatus = 'paid'; nx.paidAt = now; nx.paidBy = ctx.user && ctx.user.id ? ctx.user.id : null; nx.updatedAt = now;
        return ctx.write('purchases', nx).then(function () { return { ok: true }; });
      }).catch(function () { K.toast(W.t('ctPaidFailed')); return { ok: false }; });
    });
  }

  function billSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), b = byId(cache.purchases, args && args.id);
    if (!b) return null;
    return {
      name: 'ctBill', title: word(b.supplier) || W.t('ctNoSupplier'), detent: 'large', body: billBody(b, cache, ctx),
      onOpen: function (h) {
        K.on(h.el, 'ctMarkPaid', function () {
          markPaid(b, ctx).then(function (r) {
            if (!r.ok) return;
            if (!r.was && away()) K.toast(W.t('shSavedPhone'));
            h.close();
          });
        });
        /* the supplier the bill was entered against, else the name written on it (parity UI 12.3): both are handed on, for
           a supplier who has been taken off the list since */
        K.on(h.el, 'ctSupplier', function (el) {
          var to = { name: word(b.supplier) };
          if (b.vendorId) to.id = String(b.vendorId);
          ctx.open('supplier', to, el);
        });
      }
    };
  }

  /* ===== Registration ======================================================================================= */

  if (typeof App !== 'undefined') {
    App.screen('counter', {
      word: 'counter', icon: 'box', render: render,
      controls: {
        issuePart: { id: 'counter-issue', where: 'screen' },
        receiveStock: { id: 'counter-stockin', where: 'screen' },
        bills: { id: 'counter-bills', where: 'screen' },
        viewStore: { id: 'counter-count', where: 'screen' }
      }
    });
    App.defineSheet('issue', issueSpec, { issuePart: { id: 'issue-save', where: 'sheet:issue' } });
    App.defineSheet('part', partSpec, {
      issuePart: { id: 'part-issue', where: 'sheet:part' },
      receiveStock: { id: 'part-level', where: 'sheet:part' },
      manageComponents: { id: 'part-pieces', where: 'sheet:part' }
    });
    /* a stock-in is a purchase being written (receiveWrites), so the same save button is addPurchase's control */
    App.defineSheet('stockIn', stockSpec, { receiveStock: { id: 'stockin-save', where: 'sheet:stockIn' }, addPurchase: { id: 'stockin-save', where: 'sheet:stockIn' } });
    App.defineSheet('countShelf', countSpec);
    App.defineSheet('bills', billsSpec, { bills: { id: 'bills-list', where: 'sheet:bills' }, addPurchase: { id: 'bills-list', where: 'sheet:bills' } });
    App.defineSheet('ctBill', billSpec, { markPaid: { id: 'bill-markpaid', where: 'sheet:ctBill' } });
    App.defineSheet('ctItem', itemSpec);
    App.defineSheet('ctLow', lowSpec);
  }

  var api = {
    waiting: waiting, shelf: shelf, low: low, partHits: partHits, billRows: billRows, age: age,
    issueView: issueView, hand: hand, issueWrites: issueWrites, receiveWrites: receiveWrites, receiveReady: receiveReady,
    newDraft: newDraft, sumOf: sumOf, totalOf: totalOf, dupBill: dupBill, warnings: warnings, stockBody: stockBody, saveReceive: saveReceive, saveCount: saveCount, saveLevel: saveLevel, partFinder: partFinder,
    countWrites: countWrites, billBody: billBody, markPaid: markPaid, vendorOf: vendorOf, html: html, _reset: _reset, _handed: _handed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
