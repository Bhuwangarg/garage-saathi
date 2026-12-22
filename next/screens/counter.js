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
 *     record and queued for upload (Sync.queuePhoto), as v2 does.
 *   - Count: countWrites() and saveCount(). The audit row FIRST, then the corrected parts, then one ledger row per
 *     correction (shortfall 'out', surplus 'in'). A line nobody typed is not a line.
 *   - Bills: the list's sort and search (supplier, items, bill number, and the names of the parts on its lines), and
 *     markPaid(): paymentStatus, paidAt, paidBy, after asking.
 * Records go through ctx.write (DB.put and the local copy re-read), so what the person did is on screen before the
 * server has heard of it. */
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
    ctShelfName: { en: '{0} · {1}', hi: '{0} · {1}' },

    ctBillPhoto: { en: 'Bill photo', hi: 'बिल की फ़ोटो' },
    ctTakeAgain: { en: 'Take it again', hi: 'फिर से लीजिए' },
    ctSupplier: { en: 'Supplier', hi: 'सप्लायर' },
    ctNewSupplier: { en: 'Or a new supplier', hi: 'या नया सप्लायर' },
    ctBillHead: { en: 'Bill', hi: 'बिल' },
    ctBillNo: { en: 'Bill number', hi: 'बिल नंबर' },
    ctDate: { en: 'Date', hi: 'तारीख़' },
    ctItems: { en: 'Items', hi: 'सामान' },
    ctAddItem: { en: 'Add an item', hi: 'सामान जोड़िए' },
    ctEditItem: { en: 'Edit this item', hi: 'यह सामान बदलिए' },
    ctPriceEach: { en: 'Price for each, ₹', hi: 'हर एक का भाव, ₹' },
    ctAdd: { en: 'Add', hi: 'जोड़िए' },
    ctItemDone: { en: 'Done', hi: 'हो गया' },
    ctRemove: { en: 'Remove', hi: 'हटाइए' },
    ctBack: { en: 'Back', hi: 'वापस' },
    ctSaveBill: { en: 'Save the bill', hi: 'बिल दर्ज कीजिए' },
    ctStockHint: { en: 'Photograph the bill, choose the supplier and add an item.', hi: 'बिल की फ़ोटो लीजिए, सप्लायर चुनिए और सामान जोड़िए।' },
    ctItemHint: { en: 'Choose a part, then type how many and the price.', hi: 'पुर्ज़ा चुनिए, फिर कितने और भाव लिखिए।' },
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

  function vendorOf(vendors, name) {
    var want = trim(name).toLowerCase(), l = arr(vendors), i;
    if (!want) return null;
    for (i = 0; i < l.length; i++) if (l[i] && !l[i]._deleted && trim(l[i].name).toLowerCase() === want) return l[i];
    return null;
  }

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

  /* v2 receiveWrites(). draft: { supplier, newSupplier, billNo, date, items: [{ partId, qty, rate }] }. */
  function receiveWrites(draft, parts, vendors, who, now) {
    var supplier = trim(draft.supplier) || trim(draft.newSupplier);
    var vendor = vendorOf(vendors, supplier), newVendor = null, i, k;
    if (!vendor && supplier) {
      /* Vendor ids are stable by design, so an existing supplier is matched and never duplicated. */
      newVendor = { id: 'vend-' + now.toString(36), name: supplier, category: '', isRepairVendor: false, phone: '', email: '',
                    gstin: '', city: '', notes: '', createdAt: now };
      vendor = newVendor;
    }
    var by = who && who.id ? who.id : null;
    var lines = [], next = {}, moves = [], said = [], items = 0, total = 0;
    for (i = 0; i < arr(draft.items).length; i++) {
      var it = draft.items[i];
      var qty = Math.round(Number(it && it.qty) || 0), rate = Number(it && it.rate) || 0;
      var p = it && it.partId ? byId(parts, it.partId) : null;
      if (!p || qty <= 0) continue;
      lines.push({ partId: p.id, qty: qty, cost: rate });
      said.push(String(p.name) + ' ×' + qty);
      items += qty;
      total += qty * rate;
      var cur = next[p.id];
      if (!cur) { cur = copy(p); next[p.id] = cur; }
      var have = Number(cur.qty) || 0, cost = Number(cur.unitCost) || 0;
      /* Weighted average, so a bill at a new price does not rewrite history; a line with no price leaves it. */
      if (rate > 0) cur.unitCost = (have + qty) > 0 ? Math.round((Math.max(have, 0) * cost + qty * rate) / (Math.max(have, 0) + qty)) : rate;
      cur.qty = have + qty;
      cur.updatedAt = now;
      moves.push({ id: uidOf('l-', now) + '-' + i, partId: p.id, type: 'in', qty: qty, jobId: null,
                   reason: 'Purchase from ' + supplier, by: by, at: now });
    }
    var updates = [];
    for (k in next) if (Object.prototype.hasOwnProperty.call(next, k)) updates.push(next[k]);
    var purchase = {
      id: uidOf('pur-', now), supplier: supplier, vendorId: vendor ? vendor.id : null,
      billNo: trim(draft.billNo), billPhoto: '', amount: total, items: said.join(', '), lines: lines,
      paymentStatus: 'pending', paidAt: null, paidBy: null, at: dateAt(draft.date, now), by: by
    };
    return { vendor: newVendor, made: [], purchase: purchase, parts: updates, ledger: moves, unmatched: 0, items: items };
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
        reason: variance < 0 ? 'Audit shortfall (shrinkage)' : 'Audit surplus', by: by, at: now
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
  function ensure(ctx) {
    var key = (ctx.user && ctx.user.id) || '';
    if (ui.key === key) return;
    ui.key = key; ui.ready = false; ui.failed = false;
    Promise.resolve(ctx.load(STORES)).then(function () { ui.ready = true; ui.failed = false; ctx.redraw(); },
      function () { ui.failed = true; ui.ready = true; ctx.redraw(); });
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

  /* make() -> { placeholder, find(q) -> { rows: [{ id, title, sub }], more: n }, back }, out of the stores as they are:
     asked again when the first copy of them is here.
     Draws a search field and a capped list into sheet handle h; done(item) when one is chosen, done(null) for Back. */
  function finderList(o, q, coming) {
    var K = root.Kit, f = o.find(q), r;
    if (!f.rows.length && coming) return K.skeleton(3);
    if (!f.rows.length) return '<div class="k-group">' + K.row({ title: { html: '<span class="k-muted">' + esc(W.t('kitNoResults', [q])) + '</span>' } }) + '</div>';
    r = '<div class="k-group">' + f.rows.map(function (it) { return K.row({ act: 'ctPickIt', args: String(it.id), title: it.title, sub: it.sub }); }).join('') + '</div>';
    if (f.more) r += '<p class="k-foot">' + esc(W.t('ctKeepTyping', [f.rows.length])) + '</p>';
    return r;
  }
  function finder(h, make, ctx, done) {
    var K = root.Kit, el = h.el, o = make(), mine = { o: o, done: done };
    /* the first copy is here: the list alone, under what is typed; not once this sheet has gone back to its form, or on to
       another list */
    var again = function () {
      var list = el.querySelector('#ct-pick-list');
      if (el.__ctFinder !== mine || !list) return;
      mine.o = make();
      list.innerHTML = finderList(mine.o, el.querySelector('#ct-pick-q').value);
    };
    h.update((o.back ? '<div class="ct-back">' + K.button({ label: W.t('ctBack'), kind: 'secondary', act: 'ctPickBack' }) + '</div>' : '') +
      K.search({ id: 'ct-pick-q', placeholder: o.placeholder }) + '<div id="ct-pick-list">' + finderList(o, '', arriving(ctx, again)) + '</div>');
    el.__ctFinder = mine;
    K.on(el, 'ctPickIt', function (b) {
      var fx = el.__ctFinder, hit = null, q = el.querySelector('#ct-pick-q'), all = fx.o.find(q ? q.value : '').rows, i;
      for (i = 0; i < all.length; i++) if (String(all[i].id) === String(b.args)) hit = all[i];
      fx.done(hit);
    });
    K.on(el, 'ctPickBack', function () { el.__ctFinder.done(null); });
    if (!el.__ctFinderIn) {
      el.__ctFinderIn = true;
      el.addEventListener('input', function (ev) {
        if (!ev.target || ev.target.id !== 'ct-pick-q' || !el.__ctFinder) return;
        var list = el.querySelector('#ct-pick-list');
        if (list) list.innerHTML = finderList(el.__ctFinder.o, ev.target.value, arriving(ctx));
      });
    }
  }
  /* Its own sheet over the one that asked (two sheets at most). Resolves the item, or null if it is closed. */
  function pickSheet(title, make, ctx) {
    return new Promise(function (resolve) {
      var settled = false;
      var wire = function (h) { finder(h, make, ctx, function (item) { settled = true; resolve(item); h.close(); }); };
      /* over a second sheet with typing the kit asks first, and opens this after the answer or never (kit.js openSheet) */
      var h = root.Kit.sheet.open({
        name: 'ctPick', title: title, detent: 'large', body: '',
        onOpen: wire,
        onClose: function () { if (!settled) { settled = true; resolve(null); } }
      });
      if (h) wire(h);
    });
  }

  function partFinder(cache) {
    var moved = ledgerIndex(cache.ledger);
    return {
      placeholder: W.t('ctFindPart'),
      find: function (q) {
        var hits = partHits(cache.parts, q, HIT_CAP + 1), more = hits.length > HIT_CAP;
        if (more) hits = hits.slice(0, HIT_CAP);
        return { more: more, rows: hits.map(function (p) {
          var st = stockState(p, moved);
          return { id: p.id, title: String(p.name == null ? p.id : p.name),
            sub: (p.partNo ? String(p.partNo) + ' · ' : '') + (st === 'never' || st === 'unknown' ? W.t('ctNotCounted') : W.t('ctOnShelf', [figure(p)])) };
        }) };
      }
    };
  }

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

  function partBody(p, cache, ctx) {
    var K = root.Kit, now = ctx.now(), moved = ledgerIndex(cache.ledger), st = stockState(p, moved);
    var known = st !== 'never' && st !== 'unknown', coming = arriving(ctx);
    var lvl = Number(p.reorderLevel), lp = lastPrice(cache, p);
    var zero = known && Number(p.qty) <= 0;
    function stat(label, value, cls) { return '<div class="ct-stat"><span class="ct-stat-l">' + esc(label) + '</span><span class="ct-stat-v' + (cls ? ' ' + cls : '') + '">' + esc(value) + '</span></div>'; }
    var out = '<div class="ct-stats">' +
      stat(W.t('ctOnTheShelf'), known ? figure(p) : '–', zero ? 'ct-red' : '') +
      stat(W.t('ctReorderLabel'), isNum(lvl) && lvl > 0 ? group(lvl) : W.t('ctNoLevel')) +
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

  function partSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), p = byId(cache.parts, args && args.id);
    if (!p) return null;
    var acts = ctx.can('issuePart') ? [K.button({ label: W.t('ctIssueThis'), kind: 'primary', act: 'ctIssueThis', control: 'part-issue' })] : undefined;
    return {
      name: 'part', title: String(p.name == null ? p.id : p.name),
      sub: [p.category ? String(p.category) : '', p.unit ? String(p.unit) : ''].filter(function (x) { return !!x; }).join(' · ') || undefined,
      detent: 'large', body: partBody(p, cache, ctx), actions: acts,
      onOpen: function (h) {
        var again = function () { var c = cacheOf(ctx), q = byId(c.parts, p.id); if (q) h.update(partBody(q, c, ctx)); };
        ctx.load(['ledger', 'purchases', 'components', 'jobcards']).then(again, again);
        if (typeof App !== 'undefined' && App.slotRows) K.on(h.el, 'slot', App.slotOpen(ctx));
        K.on(h.el, 'ctCountThis', function () { swap(h, ctx, 'countShelf', { partId: String(p.id) }); });
        K.on(h.el, 'ctIssueThis', function () { swap(h, ctx, 'issue', { partId: String(p.id) }); });
      }
    };
  }

  /* ===== Running low (the whole list behind "See all") ====================================================== */

  function lowSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), lows = low(cache.parts);
    return {
      name: 'ctLow', title: W.t('ctLowTitle'), detent: 'large',
      body: K.group({ rows: lows.slice(0, 100).map(function (p) {
        return K.row({ act: 'ctPart', args: String(p.id), dot: 'amber', title: String(p.name == null ? p.id : p.name),
          right: { text: W.t('ctReorderAt', [figure(p), group(Number(p.reorderLevel))]), tone: 'amber' } });
      }) }),
      onOpen: function (h) { K.on(h.el, 'ctPart', function (b) { ctx.open('part', { id: String(b.args) }, b); }); }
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
    /* The audit first: an interruption must leave a record of the count rather than silently corrected stock. */
    var chain = ctx.write('audits', w.audit), i;
    w.parts.forEach(function (p) { chain = chain.then(function () { return ctx.write('parts', p); }); });
    w.ledger.forEach(function (l) { chain = chain.then(function () { return ctx.write('ledger', l); }); });
    void i;
    return chain.then(function () {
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

  /* v2 saveReceive's refusals, as the one hint the spec gives: a photo, a supplier and one item. */
  function receiveReady(st) {
    var ok = !!st.photo && !!(trim(st.supplier) || trim(st.newSupplier)) && arr(st.items).length > 0;
    return { ok: ok, hint: ok ? '' : W.t('ctStockHint') };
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

  function stockBody(st, cache) {
    var K = root.Kit, slot;
    slot = '<label class="ct-slot' + (st.photo ? ' ct-slot-has' : '') + '">' +
      (st.photo ? '<img class="ct-slot-img" alt="" src="' + esc(st.photo) + '">' : Icon('camera', 28) + '<span class="ct-slot-t">' + esc(W.t('photographBill')) + '</span>') +
      '<input class="k-vh" id="ct-bill-photo" type="file" accept="image/*" capture="environment"></label>';
    var photoRows = [slot];
    if (st.photo) photoRows.push('<label class="k-row k-row-tap ct-tint-row" for="ct-bill-photo"><span class="k-row-main"><span class="k-row-title ct-tint">' + esc(W.t('ctTakeAgain')) + '</span></span></label>');
    var items = st.items.map(function (it, i) {
      var p = byId(cache.parts, it.partId);
      return K.row({ act: 'ctItemEdit', args: String(i), title: p ? String(p.name) : String(it.partId), sub: '× ' + group(it.qty),
        right: { text: rupees(it.qty * it.rate) }, chevron: true });
    });
    items.push(K.row({ act: 'ctAddItem', title: { html: '<span class="ct-tint">' + esc(W.t('ctAddItem')) + '</span>' }, icon: { name: 'plus', tone: 'grey' } }));
    return '<div class="ct-slot-wrap">' + slot + '</div>' + (st.photo ? '<div class="k-group ct-again">' + photoRows[1] + '</div>' : '') +
      '<div class="ct-gap"></div>' +
      K.group({ head: W.t('ctSupplier'), rows: [valueRow(W.t('ctSupplier'), st.supplier, 'ctPickSupplier'),
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctNewSupplier')) + '</span><input class="k-field-in" id="ct-new-supplier" type="text" autocomplete="off" value="' + esc(st.newSupplier) + '"></label>'] }) +
      '<div class="ct-gap"></div>' +
      K.group({ head: W.t('ctBillHead'), rows: [
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctBillNo')) + '</span><input class="k-field-in" id="ct-bill-no" type="text" autocomplete="off" value="' + esc(st.billNo) + '"></label>',
        '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctDate')) + '</span><input class="k-field-in" id="ct-bill-date" type="date" value="' + esc(st.date) + '"></label>'] }) +
      '<div class="ct-gap"></div>' + K.group({ head: W.t('ctItems'), rows: items });
  }

  function saveReceive(st, ctx) {
    var K = root.Kit, cache = cacheOf(ctx);
    var w = receiveWrites({ supplier: st.supplier, newSupplier: st.newSupplier, billNo: st.billNo, date: st.date, items: st.items },
      cache.parts, cache.vendors, ctx.user, ctx.now());
    w.purchase.billPhoto = st.photo || '';
    var chain = Promise.resolve();
    if (w.vendor) chain = chain.then(function () { return ctx.write('vendors', w.vendor); });
    chain = chain.then(function () { return ctx.write('purchases', w.purchase); });
    w.parts.forEach(function (p) { chain = chain.then(function () { return ctx.write('parts', p); }); });
    w.ledger.forEach(function (l) { chain = chain.then(function () { return ctx.write('ledger', l); }); });
    return chain.then(function () {
      if (/^data:/i.test(st.photo) && root.Sync && typeof root.Sync.queuePhoto === 'function') root.Sync.queuePhoto('purchases', w.purchase.id, 'billPhoto', st.photo);
      var n = w.parts.length;
      K.toast(n === 1 ? W.t('ctBillSavedOne') : W.t('ctBillSaved', [n]));
      return { ok: true };
    }, function () { K.toast(W.t('ctBillFailed')); return { ok: false }; });
  }

  /* args: { done(item) } to add a line to the bill, or { item, done(item), remove() } to change a line already on it.
     A tap on a line used to take it off the bill at once (gaps sweep, A9): a storekeeper who tapped to put the
     quantity right lost the line. Now the tap opens the line here, as it is, with Remove below it. */
  function itemSpec(args, ctx) {
    var K = root.Kit, was = args && args.item;
    var st = was ? { partId: was.partId, qty: String(was.qty), rate: String(was.rate) } : { partId: null, qty: '', rate: '' };
    var form = function (cache) {
      var p = st.partId ? byId(cache.parts, st.partId) : null;
      return K.group({ rows: [valueRow(W.t('ctPartHead'), p ? String(p.name) : '', 'ctPickPart')] }) + '<div class="ct-gap"></div>' +
        K.group({ rows: [
          '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctQuantity')) + '</span><input class="k-field-in ct-num" id="ct-item-qty" type="text" inputmode="numeric" autocomplete="off" value="' + esc(st.qty) + '">' + (p && p.unit ? '<span class="ct-unit">' + esc(p.unit) + '</span>' : '') + '</label>',
          '<label class="k-field"><span class="k-field-l">' + esc(W.t('ctPriceEach')) + '</span><input class="k-field-in ct-num" id="ct-item-rate" type="text" inputmode="decimal" autocomplete="off" value="' + esc(st.rate) + '"></label>'] }) +
        (was ? '<div class="ct-gap"></div>' + K.group({ rows: [K.row({ act: 'ctItemDel', icon: { name: 'close', tone: 'red' },
          title: { html: '<span class="ct-red">' + esc(W.t('ctRemove')) + '</span>' } })] }) : '');
    };
    var ready = function () { var q = Number(st.qty), r = Number(st.rate); return !!st.partId && trim(st.qty) !== '' && isNum(q) && q > 0 && trim(st.rate) !== '' && isNum(r) && r > 0; };
    return {
      name: 'ctItem', title: W.t(was ? 'ctEditItem' : 'ctAddItem'), detent: 'large', body: form(cacheOf(ctx)),
      actions: [K.button({ label: W.t(was ? 'ctItemDone' : 'ctAdd'), kind: 'primary', act: 'ctItemAdd', disabled: !ready(), hint: W.t('ctItemHint') })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var ok = ready(), b = el.querySelector('[data-act="ctItemAdd"]'), hint = el.querySelector('.k-hint');
          if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
          if (hint) hint.hidden = ok;
        };
        var redraw = function () { h.update(form(cacheOf(ctx))); foot(); };
        foot();
        /* The part is chosen in this same sheet: a third sheet would take the place of this one's content. */
        K.on(el, 'ctPickPart', function () {
          finder(h, function () { var o = partFinder(cacheOf(ctx)); o.back = true; return o; }, ctx, function (it) { if (it) st.partId = it.id; redraw(); });
        });
        el.addEventListener('input', function (ev) {
          if (!ev.target) return;
          if (ev.target.id === 'ct-item-qty') { st.qty = ev.target.value; foot(); }
          if (ev.target.id === 'ct-item-rate') { st.rate = ev.target.value; foot(); }
        });
        K.on(el, 'ctItemAdd', function () {
          if (!ready()) return;
          args.done({ partId: st.partId, qty: Math.round(Number(st.qty)), rate: Number(st.rate) });
          h.close();
        });
        K.on(el, 'ctItemDel', function () {
          if (args.remove) args.remove();
          h.close();
        });
      }
    };
  }

  function stockSpec(args, ctx) {
    var K = root.Kit, d = ctx.now();
    var st = { photo: '', supplier: '', newSupplier: '', billNo: '', date: ymd(d), items: [], working: false };
    var cache = cacheOf(ctx);
    return {
      name: 'stockIn', title: W.t('stockArrived'), detent: 'large', body: stockBody(st, cache),
      actions: [K.button({ label: W.t('ctSaveBill'), kind: 'primary', act: 'ctSaveBill', disabled: true, control: 'stockin-save', hint: W.t('ctStockHint') })],
      onOpen: function (h) {
        var el = h.el;
        var foot = function () {
          var r = receiveReady(st), ok = r.ok && !st.working, b = el.querySelector('[data-act="ctSaveBill"]'), hint = el.querySelector('.k-hint');
          if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
          if (hint) { hint.hidden = r.ok; hint.textContent = r.hint; }
        };
        var redraw = function () { h.update(stockBody(st, cacheOf(ctx))); foot(); };
        ctx.load(['parts', 'vendors', 'ledger']).then(redraw, redraw);
        el.addEventListener('change', function (ev) {
          if (!ev.target || ev.target.id !== 'ct-bill-photo') return;
          var file = ev.target.files && ev.target.files[0];
          if (!file) return;
          shrink(file, 900).then(function (data) {
            if (!data) return;
            st.photo = data;
            K.afterPress(redraw);      // seconds after the camera: not under a press
          });
        });
        el.addEventListener('input', function (ev) {
          if (!ev.target) return;
          if (ev.target.id === 'ct-new-supplier') { st.newSupplier = ev.target.value; foot(); }
          if (ev.target.id === 'ct-bill-no') st.billNo = ev.target.value;
          if (ev.target.id === 'ct-bill-date') st.date = ev.target.value;
        });
        K.on(el, 'ctPickSupplier', function () {
          pickSheet(W.t('ctSupplier'), function () {
            var vendors = arr(cacheOf(ctx).vendors).filter(function (v) { return v && !v._deleted; });
            return { placeholder: W.t('ctSupplier'), find: function (q) {
              var n = trim(q).toLowerCase();
              return { more: false, rows: vendors.filter(function (v) { return !n || String(v.name || '').toLowerCase().indexOf(n) >= 0; }).slice(0, 50)
                .map(function (v) { return { id: v.id, title: String(v.name), sub: String(v.category || '') }; }) };
            } };
          }, ctx).then(function (it) {
            if (!it) return;
            var v = byId(cacheOf(ctx).vendors, it.id);
            st.supplier = v ? String(v.name) : ''; st.newSupplier = '';
            redraw();
          });
        });
        K.on(el, 'ctAddItem', function (b) {
          ctx.open('ctItem', { done: function (item) { st.items.push(item); redraw(); } }, b);
        });
        /* the line is found again by what it is, not by where it was, when its sheet hands it back */
        K.on(el, 'ctItemEdit', function (b) {
          var it = st.items[Number(b.args)];
          if (!it) return;
          ctx.open('ctItem', {
            item: it,
            done: function (item) { var i = st.items.indexOf(it); if (i >= 0) st.items[i] = item; redraw(); },
            remove: function () { var i = st.items.indexOf(it); if (i >= 0) st.items.splice(i, 1); redraw(); }
          }, b);
        });
        K.on(el, 'ctSaveBill', function () {
          if (st.working || !receiveReady(st).ok) return;
          st.working = true; foot();
          var b = el.querySelector('[data-act="ctSaveBill"]');
          if (b) b.querySelector('span').textContent = W.t('ctSaving');
          saveReceive(st, ctx).then(function (r) {
            if (r.ok) { h.close(); return; }
            st.working = false;
            if (b) b.querySelector('span').textContent = W.t('ctSaveBill');
            foot();
          });
        });
      }
    };
  }

  /* ===== Bills ============================================================================================== */

  function billRowHtml(b) {
    var K = root.Kit, paid = b.paymentStatus === 'paid';
    var when = dateName(b.at);
    return K.row({ act: 'ctBill', args: String(b.id), title: String(b.supplier || '') || W.t('ctNoSupplier'),
      sub: b.billNo ? W.t('ctBillLine', [String(b.billNo), when]) : W.t('ctBillNoNumber', [when]),
      right: { html: '<span class="ct-amt">' + esc(rupees(Number(b.amount) || 0)) + '</span> ' + K.badge(W.t(paid ? 'ctPaid' : 'ctUnpaid'), paid ? 'green' : 'orange') } });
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
    /* the list alone, under what is typed: for a letter, for the stores once read, and when the first copy is here */
    var again = function () { var l = el && el.querySelector('#ct-bills-list'); if (l) l.innerHTML = list(); };
    function list() { return billList(cacheOf(ctx), q, limit, arriving(ctx, again)); }
    return {
      name: 'bills', title: W.t('ctBills'), detent: 'large',
      body: K.search({ id: 'ct-bq', placeholder: W.t('ctFindBill') }) + '<div id="ct-bills-list" data-control="bills-list">' + list() + '</div>',
      onOpen: function (h) {
        el = h.el;
        ctx.load(['purchases', 'parts', 'vendors']).then(again, again);
        el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'ct-bq') { q = ev.target.value; limit = BILL_CAP; again(); } });
        K.on(el, 'ctBill', function (b) { ctx.open('ctBill', { id: String(b.args) }, b); });
        K.on(el, 'ctMoreBills', function () { limit += BILL_CAP; again(); });
      }
    };
  }

  /* `o.still`: drawn inside that supplier's own sheet (suppliers.js), so the name is no way to it. */
  function billBody(b, cache, ctx, o) {
    var K = root.Kit, paid = b.paymentStatus === 'paid', rows = [], names = String(b.supplier || '') || b.vendorId;
    function r(label, value) { return K.row({ title: label, right: { text: value } }); }
    if (names && !(o && o.still) && ctx.can('bills') && typeof App !== 'undefined' && App.registry && App.registry().sheets.supplier) {
      rows.push(K.row({ act: 'ctSupplier', title: W.t('ctSupplier'), right: { text: String(b.supplier || '') || W.t('ctNoSupplier') }, chevron: true, control: 'bill-supplier' }));
    } else rows.push(r(W.t('ctSupplier'), String(b.supplier || '') || W.t('ctNoSupplier')));
    if (trim(b.items)) rows.push(K.row({ title: W.t('ctItems'), sub: { html: '<span class="ct-wrap">' + esc(String(b.items)) + '</span>' } }));
    rows.push(r(W.t('ctBillNo'), b.billNo ? String(b.billNo) : '–'));
    rows.push(r(W.t('ctDate'), dateName(b.at)));
    rows.push(r(W.t('ctTotal'), rupees(Number(b.amount) || 0)));
    rows.push(K.row({ title: paid ? W.t('ctPaid') : W.t('ctUnpaid'), right: { html: K.badge(W.t(paid ? 'ctPaid' : 'ctUnpaid'), paid ? 'green' : 'orange') } }));
    return (b.billPhoto ? '<div class="ct-bill-photo"><img class="ct-bill-img" alt="" src="' + esc(b.billPhoto) + '"></div>' : '') +
      K.group({ rows: rows }) +
      (!paid && ctx.can('bills') ? '<div class="ct-more">' + K.button({ label: W.t('ctMarkPaid'), kind: 'secondary', act: 'ctMarkPaid' }) + '</div>' : '');
  }

  /* v2 markPaid(): one question first, naming the supplier and the amount; the only three fields a non-manager may
     change after entry (paymentStatus, paidAt, paidBy) and the stamp. Nothing in either app takes a payment back. */
  function markPaid(b, ctx) {
    var K = root.Kit;
    return K.dialog({ title: W.t('ctMarkPaid'), body: W.t('ctPaidAsk', [String(b.supplier || '') || '–', rupees(Number(b.amount) || 0)]), ok: W.t('ctMarkPaid') }).then(function (yes) {
      if (!yes) return { ok: false };
      var now = ctx.now(), nx = copy(b);
      nx.paymentStatus = 'paid'; nx.paidAt = now; nx.paidBy = ctx.user && ctx.user.id ? ctx.user.id : null; nx.updatedAt = now;
      return ctx.write('purchases', nx).then(function () { return { ok: true }; }, function () { K.toast(W.t('ctPaidFailed')); return { ok: false }; });
    });
  }

  function billSpec(args, ctx) {
    var K = root.Kit, cache = cacheOf(ctx), b = byId(cache.purchases, args && args.id);
    if (!b) return null;
    return {
      name: 'ctBill', title: String(b.supplier || '') || W.t('ctNoSupplier'), detent: 'large', body: billBody(b, cache, ctx),
      onOpen: function (h) {
        K.on(h.el, 'ctMarkPaid', function () {
          markPaid(b, ctx).then(function (r) { if (r.ok) h.close(); });
        });
        /* the supplier the bill was entered against, else the name written on it (parity UI 12.3) */
        K.on(h.el, 'ctSupplier', function (el) { ctx.open('supplier', b.vendorId ? { id: String(b.vendorId) } : { name: String(b.supplier || '') }, el); });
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
      manageComponents: { id: 'part-pieces', where: 'sheet:part' }
    });
    /* a stock-in is a purchase being written (receiveWrites), so the same save button is addPurchase's control */
    App.defineSheet('stockIn', stockSpec, { receiveStock: { id: 'stockin-save', where: 'sheet:stockIn' }, addPurchase: { id: 'stockin-save', where: 'sheet:stockIn' } });
    App.defineSheet('countShelf', countSpec);
    App.defineSheet('bills', billsSpec, { bills: { id: 'bills-list', where: 'sheet:bills' }, addPurchase: { id: 'bills-list', where: 'sheet:bills' } });
    App.defineSheet('ctBill', billSpec);
    App.defineSheet('ctItem', itemSpec);
    App.defineSheet('ctLow', lowSpec);
  }

  var api = {
    waiting: waiting, shelf: shelf, low: low, partHits: partHits, billRows: billRows, age: age,
    issueView: issueView, hand: hand, issueWrites: issueWrites, receiveWrites: receiveWrites, receiveReady: receiveReady,
    countWrites: countWrites, billBody: billBody, markPaid: markPaid, vendorOf: vendorOf, html: html, _reset: _reset, _handed: _handed
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
