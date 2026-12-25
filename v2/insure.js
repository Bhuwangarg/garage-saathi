/* Garage Saathi: the rules of a bus's insurance policy, and its writes. A data module: plain script, ES5, draws nothing.
 * Spec: docs/v2/plan/insurance-tracker-contract.md (4.1, 5.2, 6.1, 8), AMENDED by insurance-tracker-owner-answers.md, which
 * wins where they disagree: only buses in service are counted (1), the office keeps policies too (2), every document is on
 * the policy record (3). Tests: test_v2_insure.js; through the sheets, test_v2_policy.js.
 *
 * WHY IT IS NOT IN ui/policy.js, WHERE IT WAS WRITTEN. v2 and Saathi Next both read and write policies, and Next may load
 * v2's data modules and nothing of v2/ui or v2/screens (test_next_frame.js). So the rules and the one save are here, and
 * each app has its own words and drawing over them. What that asks of this file:
 *   - no words. formReason, formWarnings, offProblem and a save that failed answer with a code and its values; the screen
 *     says it in the language shown.
 *   - nothing happens as it loads. DB, Sync, S, Caps, Cache and ClaimRules (claimrules.js, which holds the paper in force,
 *     the insurers and the policy number's key) are looked up when a function is called.
 *   - a picture is made small on a canvas, so takeDoc is handed the function that does it.
 *   - a write here asks for a sync turn itself once it has landed, and says nothing to the person.
 *
 * ONE RULE, ONE PLACE (UI 0; frontend slices 0.3). No other file reads a field of a `policies` record: the register,
 * the walk, the bus page and Attention ask here, in v2 through Policy. So a later change to the record (contract 12) lands
 * in this file.
 *
 * DATES CHANGE FORM IN ONE PLACE (frontend slices S9). A policy record keeps its days as 'YYYY-MM-DD' local days; the
 * bus's paper keeps round 9's expiry as the ms of local midnight (a seeded paper may hold 'YYYY-MM-DD'). dayOf() turns
 * either into the local day and msOf() turns a day back into round 9's ms. Nothing else here converts, so a day is
 * never read through toISOString(), which in Asia/Kolkata is the day before for every local midnight.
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
  // contract 6.1: the server's own limits, for a box's length on either app and for what a save cuts to.
  var MAX = { number: 60, mark: 120, rupees: 100000000 };
  var MARK_MAX = MAX.mark, RUPEES_MAX = MAX.rupees;
  var ODD_SHORT = 28, ODD_LONG = 400;                            // UI 12.11: a period outside this warns
  var PAPER_SIDE = 1400;              // the long side of a document photo, made small as the paper sheet makes one (buses.js)
  var PAPER_TYPE = 'Insurance';       // a new paper's type, as the old app spells it and compares it: a stored value, not a word
  var INS_NK = '_nk', INS_NEW = '_new';   // the insurer select's two values that are not an insurer id
  var ACTIVE_KEY = 'insActive';       // this device's own row in `meta`: the last answer on which buses are in service
  var ACTIVE_EVERY = 600000;          // asked at most once in ten minutes (owner answers 1)
  var ACTIVE_AGAIN = 60000;           // a try that never reached the server is not an ask: again after a minute
  var OFF_REASONS = ['sold', 'scrapped', 'duplicate', 'notours', 'other'];
  var COVER = { comp: true, tp: true };   // the two covers a record may name
  // The server's stamps (contract 4.1.1): drawn from the pulled record, never written from here.
  var SERVER_ONLY = ['numberKey', 'enteredBy', 'enteredAt', 'changedBy', 'changedAt', 'by', 'at'];

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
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

  /* ====================================================================== *
   * THE RULES (pure: rows and `now` in, no DB, no S.cache, no clock)
   * ====================================================================== */

  function claim() {
    var C = root.ClaimRules;
    if (!C || typeof C.paperInForce !== 'function') throw new Error('insure.js needs claimrules.js loaded beside it');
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
               detailsMissing: false, missing: [], oldAppDates: false, docState: 'none', doc: null, docRefused: false, notSeen: false };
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
      // A new document the server would not take, on this device beside the one the policy has: said, and asked for again.
      st.docRefused = st.docState === 'sent' && refusedHere(st.record);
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

  /* Earlier policies (UI 4.1 part 6): every Insurance paper on the bus but the one in force, removed ones marked, and
   * every earlier policy record (decision 2 keeps a renewal under the same number as a record of its own, with no paper
   * of its own), each once, newest run-out day first. `records` are this bus's, `st` stateOf's answer for it.
   * Each { number, start, expiry, removed, doc }. */
  function earlierOf(bus, records, st) {
    var C = claim(), recs = records || [], docs = insuranceDocs(bus), out = [], seen = {}, i, j;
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

  /* ====================================================================== *
   * THE FORM'S RULES (UI 3.2, 3.3): what it opens holding, why it cannot be saved, what it warns about
   * ====================================================================== */

  function rupees(s) {
    var t = String(s == null ? '' : s).replace(/[,\s]/g, '');
    if (!t) return null;
    if (!/^\d+$/.test(t)) return NaN;
    var n = Number(t);
    return n <= RUPEES_MAX ? n : NaN;
  }
  function badRupees(s) { var r = rupees(s); return r !== null && !(r >= 0); }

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
      v.cover = rec && COVER[rec.cover] ? rec.cover : '';
    } else if (mode === 'correct' && paper) {
      v.insurer = online && st.insurer ? st.insurer.id : '';
      v.number = text(paper.number);
      v.start = rec && isDay(rec.start) ? rec.start : '';
      v.expiry = (preset && isDay(preset.expiry)) ? preset.expiry : (dayOf(paper.expiry) || '');
      v.premium = rec && num(rec.premium) ? String(rec.premium) : '';
      v.idv = rec && num(rec.idv) ? String(rec.idv) : '';
      v.cover = rec && COVER[rec.cover] ? rec.cover : '';
    }
    return v;
  }

  /* Save cannot be pressed, and why: the first of UI 3.3's five that applies, with the field it is about. The server
   * refuses the same things (insurance_rules.guard_policy), so a write that leaves here is one it takes.
   * { code, field } or null: needNumber, needExpiry, startAfter, needRupees, or ClaimRules.insurerProblem's for the name. */
  function formReason(vals, ctx) {
    vals = vals || {};
    ctx = ctx || {};
    if (!text(vals.number)) return { code: 'needNumber', field: 'number' };
    if (!isDay(vals.expiry)) return { code: 'needExpiry', field: 'expiry' };
    if (isDay(vals.start) && vals.start > vals.expiry) return { code: 'startAfter', field: 'start' };
    if (vals.insurer === INS_NEW) {
      var C = claim(), p = C.insurerProblem({ name: vals.newInsurer }, C.insurersOf(ctx.garage), null);
      if (p) return { code: p.code, field: 'newInsurer' };
    }
    if (badRupees(vals.premium)) return { code: 'needRupees', field: 'premium' };
    if (badRupees(vals.idv)) return { code: 'needRupees', field: 'idv' };
    return null;
  }
  // What is said and does not stop it (UI 3.2, 3.3, 4.2): each { code, vals, field }, code sameNumber, sameAsOld, past or oddLength.
  function formWarnings(vals, ctx) {
    vals = vals || {};
    ctx = ctx || {};
    var C = claim(), out = [], key = C.policyKey(vals.number), i;
    if (key && Array.isArray(ctx.buses)) {
      for (i = 0; i < ctx.buses.length; i++) {
        var b = ctx.buses[i];
        if (!b || b._deleted || b.id === ctx.busId) continue;
        var p = C.paperInForce(b);
        if (p && C.policyKey(p.number) === key) { out.push({ code: 'sameNumber', vals: { reg: regOf(b) }, field: 'number' }); break; }
      }
    }
    if (ctx.mode === 'renew' && key && C.policyKey(ctx.oldNumber) === key) out.push({ code: 'sameAsOld', vals: null, field: 'number' });
    if (isDay(vals.expiry)) {
      var today = num(ctx.now) ? dayOf(ctx.now) : null;
      if (today && vals.expiry < today) out.push({ code: 'past', vals: null, field: 'expiry' });
      if (isDay(vals.start) && vals.start <= vals.expiry) {
        var n = daysBetween(vals.start, vals.expiry) + 1;
        if (n > ODD_LONG || n < ODD_SHORT) out.push({ code: 'oddLength', vals: { n: n }, field: 'expiry' });
      }
    }
    return out;
  }

  /* An insurer is a name and the address claims are mailed to: the garage's settings, so only who holds those adds one.
   * The office chooses from the list; with none to choose the policy still saves, and says Details missing. */
  function mayAddInsurer() { return can('garageSetup'); }

  // Why a bus cannot be marked off the road yet: 'needReason', 'needWhy' ("other" says why, in MAX.mark letters), or null.
  function offProblem(reason, other) {
    if (OFF_REASONS.indexOf(reason) < 0) return 'needReason';
    if (reason === 'other' && (!text(other) || text(other).length > MARK_MAX)) return 'needWhy';
    return null;
  }

  // A size in megabytes with one decimal, as both size refusals say it.
  function mbOf(bytes) { return (Math.round((num(bytes) ? bytes : 0) / MB * 10) / 10).toFixed(1); }

  /* ---------- the document, chosen (UI 3.2 part 6; contract 8) ---------- *
   * A picture is made small (1,400 px) and a PDF is taken as it is, after the size check on the device (DOC_MAX_MB, final:
   * a PDF is never made smaller); then both go the same way. Sent at once; its link, or while it cannot go its bytes for
   * the queue, goes on the policy record's `pdf` and nowhere else (owner answers 3: the paper is sent to every login, the
   * record to the three that keep policies). Nothing is shown as attached before the upload answers.
   * o: { onState(doc), shrink(file, side) }. onState is told each state as it changes; shrink is the screen's own, since a
   * picture is made small by drawing it, and resolves its data URL, or '' when the picture will not open.
   * Resolves the doc: { type, name, size, data, url, state, mb, pending }, state one of big, unread, local, sending, sent.
   * `pending` resolves to the link or ''. */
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
    var read = pdf ? readFile(file) : (o && typeof o.shrink === 'function' ? o.shrink(file, PAPER_SIDE) : Promise.resolve(''));
    return Promise.resolve(read).then(function (data) {
      if (!data) { doc.state = 'unread'; tell(doc); return doc; }
      doc.data = data;
      if (!pdf) doc.size = Math.round(data.length * 3 / 4);
      return sendDoc(doc, tell);
    });
  }

  /* ====================================================================== *
   * READS -- resolved at call time, absent-safe
   * ====================================================================== */
  function db() { return root.DB || null; }
  function sync() { return root.Sync || null; }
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
   * The screens that count buses call this as they open. Resolves true when the answer names other buses than the one held,
   * with the page's own copy of `meta` read again: only then has the caller anything to draw again. */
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
          return Promise.resolve(c && typeof c.load === 'function' ? c.load(['meta']) : null).then(function () { return true; });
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
  /* THE INSURANCE PAPER ON THE BUS, WRITTEN (round 9, item 1): the bus's papers in, the new list out. The rule is
   * v2/screens/buses.js paperDocsSaved's, for this one type: a screen's file is not loaded beside this one in Saathi Next,
   * and test_v2_insure.js holds the two to the same answers. A change of the paper in force, with its number as it was,
   * keeps its counter (`ver`); a new number marks the old copy removed and writes the new one; a number a removed copy has
   * brings that copy back, unmarked, its counter one above; anything else is a new paper. */
  function paperVer(d) {
    var v = d && d.ver;
    return typeof v === 'number' && isFinite(v) && v > 0 ? Math.floor(v) : 0;
  }
  function paperIndex(docs, number, alsoRemoved) {
    for (var i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (d && text(d.type).toLowerCase() === 'insurance' && samePaperNumber(d.number, number) && (alsoRemoved || !d.removedAt)) return i;
    }
    return -1;
  }
  function paperDocsSaved(list, o) {
    var docs = (list || []).slice(), at = -1, next;
    // The paper corrected is `o.paper` itself: papers from before numbers were kept have none, and by the number the first of two went.
    if (o.had) at = o.paper && docs.indexOf(o.paper) >= 0 ? docs.indexOf(o.paper) : paperIndex(docs, o.oldNumber, false);
    if (at >= 0 && samePaperNumber(o.number, o.oldNumber)) {
      next = copy(docs[at]);
      next.number = o.number; next.expiry = o.expiry; next.photo = o.photo;
      docs[at] = next;
      return docs;
    }
    if (at >= 0) {
      next = copy(docs[at]);
      next.ver = paperVer(docs[at]) + 1; next.removedAt = o.now; next.removedBy = o.who;
      docs[at] = next;
    }
    var back = paperIndex(docs, o.number, true);
    if (back >= 0) {
      next = copy(docs[back]);
      delete next.removedAt; delete next.removedBy;
      next.number = o.number; next.expiry = o.expiry; next.photo = o.photo;
      if (docs[back].removedAt) next.ver = paperVer(docs[back]) + 1;
      docs[back] = next;
      return docs;
    }
    docs.push({ type: PAPER_TYPE, number: o.number, expiry: o.expiry, photo: o.photo });
    return docs;
  }
  function asBefore(was, d) {
    return !!was && !!d && was !== d && text(was.type) === text(d.type) && text(was.number) === text(d.number) && dayOf(was.expiry) === dayOf(d.expiry) &&
      text(was.photo) === text(d.photo) && !was.removedAt === !d.removedAt && paperVer(was) === paperVer(d);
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
   * by a pull that comes before the save has gone (PullApply.insuranceOnTop), and is gone with the server's copy after.
   * `_insuranceSeen` is what the copy said of the policies as it was sent, and the server puts it on every one; a copy
   * from before it did gets it here, from the row as it stands before this change. Without it the server goes by the
   * stamps, and an office phone with no signal put back an end date the supervisor had corrected. */
  function partOf(row) {
    if (row._redacted === true) row._insurancePart = true;
    if (!row._insuranceSeen && (me() || {}).role === 'office') row._insuranceSeen = seenOf(row);
    return row;
  }
  function seenOf(row) {                                  // as insurance_rules.part_seen
    var docs = insuranceDocs(row), out = {}, i, k;
    if (row.key === 'garage') return copy(row.policyInsurer && typeof row.policyInsurer === 'object' ? row.policyInsurer : {});
    for (i = 0; i < docs.length; i++) {
      k = claim().policyKey(docs[i].number);
      if (!docs[i].removedAt && !has(out, k)) out[k] = docs[i].expiry;
    }
    return out;
  }

  /* THE ONE SAVE (contract 5.2): the walk's Save and next, Add, Renew and Correct. ONE DB.putMany: the bus with its
   * Insurance paper through round 9's rule (paperDocsSaved), the policy record, on a correction that moved the
   * expiry the old record's tombstone, and on a new term the in-hand mark cleared. Then, online only and with an
   * insurer chosen, the garage row's link for the number (linkAfter). Then a sync turn.
   * o: { mode, busId, vals, now, who }, vals as formReason takes them with `doc` takeDoc's. Resolves { ok, record, paper,
   * linked, insurerLost: an insurer was chosen and could not be written with it }, or { ok: false, reason: { code, field? } }:
   * formReason's, or 'notSaved'. */
  function save(o) {
    o = o || {};
    var mode = o.mode, busId = o.busId, vals = o.vals || {};
    var t = num(o.now) ? o.now : now(), who = o.who || ((me() || {}).id ? String(me().id) : '');
    var D = db();
    try { claim(); } catch (e) { return Promise.resolve({ ok: false, reason: { code: 'notSaved' } }); }
    if (!D || typeof D.putMany !== 'function') return Promise.resolve({ ok: false, reason: { code: 'notSaved' } });
    var online = !offline();
    return Promise.all([get('buses', busId), all(STORE), get('meta', 'garage')]).then(function (r) {
      var bus = r[0], recs = busRecords(r[1], busId), garage = r[2];
      if (!bus) return { ok: false, reason: { code: 'notSaved' } };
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
      var docs = paperDocsSaved(bus.docs, { oldNumber: correcting ? text(st.paper.number) : '', paper: st.paper,
                                            had: correcting, number: number, expiry: msOf(expiry), photo: kept, who: who, now: t });
      // A paper with its number, its day and its picture as they were stays as it was: written anew it went as changed (a
      // `photo` it never had, midnight for the hour it was stored with), and a premium typed on an old copy put the old last
      // day back over a renewal under the same number.
      docs = docs.map(function (d, i) { return asBefore((bus.docs || [])[i], d) ? bus.docs[i] : d; });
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
      rec.cover = COVER[vals.cover] ? vals.cover : null;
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
          return { ok: true, record: rec, paper: paper, linked: linked === true, insurerLost: linked === false };
        });
      }, function () { return { ok: false, reason: { code: 'notSaved' } }; });
    }, function () { return { ok: false, reason: { code: 'notSaved' } }; });
  }
  /* The insurer link (contract 5.2): online only, never as a second copy on the record. A new insurer is added to the
   * garage's list by name only; if the list already holds that name by now, the link goes to that one. Written by
   * ClaimRules.writeGarage, the one writer of meta/garage -- but for the office's copy, which writeGarage refuses (its money
   * fields are out): there the link, and nothing else, is changed on the copy as it is (partOf says why that is safe).
   * Resolves true when it is written, null when none was chosen, false when one was and it is not: the form says so. */
  function linkAfter(online, vals, number, garage) {
    var C = claim(), choice = vals.insurer;
    if (!choice || choice === INS_NK || !text(number)) return Promise.resolve(null);
    if (!online || (choice === INS_NEW && !mayAddInsurer())) return Promise.resolve(false);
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

  // A policy in force with no insurer, given one from the list: the same link, asked only with a connection. Resolves whether
  // it was written.
  function linkInsurer(number, insurerId) { return linkAfter(true, { insurer: insurerId }, number, null); }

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

  var api = {
    SOON_DAYS: SOON_DAYS, URGENT_DAYS: URGENT_DAYS, SAFETY_DAYS: SAFETY_DAYS, DOC_MAX_MB: DOC_MAX_MB, STORE: STORE, MAX: MAX,
    OFF_REASONS: OFF_REASONS, NOT_KNOWN: INS_NK, NEW_INSURER: INS_NEW,
    // Days, registrations, ids and amounts.
    isDay: isDay, dayOf: dayOf, msOf: msOf, daysBetween: daysBetween, addDays: addDays, renewDates: renewDates,
    canonReg: canonReg, regOf: regOf, idOf: idOf, offId: offId, handId: handId, rupees: rupees,
    // Where a bus's policy stands, and the lists made of it.
    stateOf: stateOf, listOf: listOf, walkList: walkList, attentionItems: attentionItems, earlierOf: earlierOf,
    active: active, refreshActive: refreshActive,
    // Its document.
    isPdf: isPdf, docOf: docOf, docStateOf: docStateOf, hostedUrl: hostedUrl, mbOf: mbOf, usable: usable, canAttach: canAttach, takeDoc: takeDoc,
    // The form.
    valuesFor: valuesFor, formReason: formReason, formWarnings: formWarnings, mayAddInsurer: mayAddInsurer, offProblem: offProblem,
    // What a sheet loads.
    load: load, nameOf: nameOf,
    // The writes.
    save: save, linkInsurer: linkInsurer, attachDoc: attachDoc, markOff: markOff, backOn: backOn, markInHand: markInHand, clearInHand: clearInHand,
    paperDocsSaved: paperDocsSaved,
    // The page's own state, as every rule here reads it.
    can: can, offline: offline, now: now,
    _reset: function () { asked = { by: null, until: 0 }; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Insure = api;
  // globalThis: Saathi Next's suites require() this file and put DB, Sync and ClaimRules on node's global.
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
