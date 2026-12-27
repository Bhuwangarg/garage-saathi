/* Garage Saathi: the rules of an insurance claim, and its writes. A data module: plain script, ES5, draws nothing.
 * Old claims: docs/v2/plan/old-claims-in-app-contract.md (4.3, 7.3, 9e); tests test_v2_oldclaims_rules.js, test_v2_oldclaim_rules.js.
 * Spec: docs/v2/plan/insurance-claim-mail-contract.md, insurance-tracker-contract.md (4.2, 4.3, 6.3) and
 * insurance-tracker-owner-answers.md (6). Tests: test_v2_claimrules.js; through the sheets, test_v2_claims.js and
 * test_v2_claim_since.js.
 *
 * WHY IT IS NOT IN ui/claims.js, WHERE IT WAS WRITTEN. Two apps read and write the same claim: v2, and Saathi Next, which
 * may load v2's data modules and nothing of v2/ui or v2/screens (test_next_frame.js). So a rule lives here and each app
 * has its own words and drawing over it. What that asks of this file:
 *   - no words. Where a rule used to answer in words it answers { code, ...values }: stageInfo, whyNot, sendState,
 *     insurerProblem, stepProblem, toldProblem. The screen turns a code into a sentence in the language shown.
 *   - nothing happens as it loads. DB, Sync, S, Caps and Cost are looked up when a function is called, and each may be
 *     missing.
 *   - a write answers with what is stored and says nothing to the person. The toast, the button and what is drawn next are
 *     the sheet's. Nor does a write here start a sync turn: the caller asks for one with kick(), when it is ready to.
 *   - who may press is the caller's question (Caps), but for mayReopen, where it depends on the claim.
 *
 * THE `ctx` the sheet rules take (fieldsOf, paperOf, insurerOf, stoppersOf, whyNot, expiredOf, sendState, serverBehind):
 *   { inc, claim, bus, garage     the records, each or null
 *     policies                    the policy records, for documentOf
 *     vals: { draft }             what is typed and not stored yet, by the claim's own field names
 *     uploading, now              ticked photos still on their way (uploadingOf), and the time
 *     canSend, offline, sending   may this login send; is there a connection; is a Send out
 *     preview, pstate, stale }    the server's last preview, 'ok' or why there is none, and whether the draft moved since
 *
 * "SENT" IS THE SERVER'S WORD. Nothing here writes a `sent*` field, a step's by/at, a suggestion's by/at or the closeLog
 * (contract 2.2, 0.8): those come back with the pull.
 */
(function (root) {
  'use strict';

  var H = 3600000;
  var DAY = 86400000;
  var DEFAULT_HOURS = 48;
  var FUTURE_MS = 5 * 60000;    // the server's own allowance (claim_mail.FUTURE_SKEW_MS)
  var QUIET_DAYS = 14;          // UI 5.2; UX 3 G: two weekly office looks, the same for every insurer, not a setting
  var NOTE_STORE = 'claimnotes';  // the one place the name is spelled (contract 4.2)
  /* The server's own limits (claim_mail.py; contract 4.2, 4.3; UI 12.11), so a value it would refuse is not typed. A box
   * on either app takes its length from here. `damage` is the incident's photos and the claim's together. */
  var MAX = { damage: 12, place: 200, note: 2000, ref: 120, claimNo: 60, follow: 500, surveyor: 80, phone: 15, deduct: 200,
              payRef: 60, garage: 80, why: 300, rupees: 100000000 };
  var CLAIM_NO_MAX = MAX.claimNo, REF_MAX = MAX.ref;
  var FOLLOW_MAX = MAX.follow, SURVEYOR_MAX = MAX.surveyor, PHONE_MAX = MAX.phone, DEDUCT_MAX = MAX.deduct, PAY_REF_MAX = MAX.payRef;
  var GARAGE_MAX = MAX.garage, WHY_MAX = MAX.why, RUPEES_MAX = MAX.rupees;
  var STEPS = ['survey', 'estimate', 'approved', 'paid'];
  var CLOSE_HOW = ['settled', 'rejected', 'withdrawn', 'notclaimed'];
  var TOLD_HOW = ['phone', 'portal', 'agent'];    // the ways an insurer is told but by this app's mail (contract 4.1)

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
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
  // A policy record of this bus that is a term of its insurance: not a mark, not another bus's, not one put right since.
  function termsOf(bus, policies) {
    var out = [], i;
    for (i = 0; bus && i < (policies || []).length; i++) {
      var r = policies[i];
      if (!r || r._deleted || r.kind !== 'policy' || r.busId !== bus.id) continue;
      out.push(r);
    }
    return out;
  }
  function keyOfTerm(r) { return text(r.numberKey) || policyKey(r.number); }
  // The record behind a paper: the same number, the one that runs out on the paper's day first, else the one that runs out last.
  function recordOf(paper, terms) {
    var key = policyKey((paper || {}).number), day = paper ? paperDay(paper.expiry) : null, best = null, i;
    for (i = 0; key && i < terms.length; i++) {
      if (keyOfTerm(terms[i]) !== key) continue;
      if (day && terms[i].expiry === day) return terms[i];
      if (!best || String(terms[i].expiry) > String(best.expiry)) best = terms[i];
    }
    return best;
  }
  /* THE POLICY AN ACCIDENT FALLS UNDER: the one in force on its own day. `day` is 'YYYY-MM-DD', or null for "today's".
   *
   * The paper on the bus is the one that runs out last, and a bus renewed before the old policy ended carries the next one
   * already: this app asks for the renewal 45 days ahead. An accident in those weeks would be told to the new policy's insurer,
   * under a number that had not begun. So with a day:
   *   - the paper in force, when its own record says it had begun, when it had run out, or when nothing better is known;
   *   - else the term that says it covers the day (its first day is written down), the last to end if there are two;
   *   - else, of the terms with no first day, the one that ends first on or after the day: the later ones follow it.
   * A term is a policy record, or an Insurance paper still on the bus that has none (it was entered in an older app). A paper that
   * was removed is no term: it may have been wrong, and nothing says.
   * -> null (no Insurance paper), or { number, expiry, photo, begins, record }: `begins` is the first day of the policy answered
   * when that is after the day, so the bus had none that day as far as is written here. claim_mail.policy_on is the same rule,
   * and test_claim_terms.json holds the two together. */
  function policyOn(bus, policies, day) {
    var paper = paperInForce(bus);
    if (!paper) return null;
    var terms = termsOf(bus, policies), own = recordOf(paper, terms), end = paperDay(paper.expiry), said = null, open = null, i, r, s;
    var out = { number: text(paper.number), expiry: paper.expiry, photo: paper.photo, begins: null, record: own };
    // The paper wins on number and dates: a record that disagrees with it on the last day is not asked for the first.
    var starts = own && own.expiry === end ? dayStr(own.start) : null;
    if (!day || (end && end < day) || (starts && starts <= day)) return out;
    var docs = bus.docs, papers = [];
    for (i = 0; i < docs.length; i++) {
      var d = docs[i];
      if (!d || typeof d !== 'object' || d === paper || d.removedAt || text(d.type).toLowerCase() !== 'insurance' || !paperDay(d.expiry)) continue;
      papers.push({ number: text(d.number), expiry: paperDay(d.expiry), photo: d.photo, paper: true });
    }
    for (i = 0; i < terms.length + papers.length; i++) {
      r = i < terms.length ? terms[i] : papers[i - terms.length];
      if (r === own || !dayStr(r.expiry)) continue;
      s = dayStr(r.start);
      if (r.expiry < day || (s && s > day)) continue;
      if (s) { if (!said || r.expiry > said.expiry) said = r; }
      else if (!open || r.expiry < open.expiry) open = r;
    }
    var pick = said || (open && (starts || !end || open.expiry < end) ? open : null);
    if (pick) {
      for (i = 0, s = pick.photo; i < papers.length && !s; i++) if (papers[i].expiry === pick.expiry && policyKey(papers[i].number) === policyKey(pick.number)) s = papers[i].photo;
      return { number: text(pick.number), expiry: pick.expiry, photo: s, begins: null, record: pick.paper ? null : pick };
    }
    if (starts) out.begins = starts;
    return out;
  }
  /* The document of the policy an accident falls under, at the server's own address, or null: the claim mail's "Insurance
   * paper". Owner's answer 3 (15 Dec 2026) keeps it on the policy record, not on the paper every login is sent. The same
   * rule as claim_mail.policy_on: the record behind the policy; with none held there, an old photo still on the paper. One
   * still waiting on this device is not the server's yet, and the mail is sent from there, so it is not held. */
  function documentOf(bus, policies, day) {
    var p = policyOn(bus, policies, day), rec = p && p.record;
    var url = rec && Array.isArray(rec.pdf) ? text(rec.pdf[0]) : '';
    if (url && url.slice(0, 5) !== 'data:') return url;
    return text((p || {}).photo) || null;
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
  // The day a claim's accident was, from what resolve() answers, or null when nobody has said.
  function dayOfAccident(f) { return f && num(f.accidentAt) ? ymd(f.accidentAt) : null; }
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

  /* The stage, or how it was closed, with the tone it is said in: 'ok', 'bad' or 'neutral'. `code` is stageOf's or, closed,
   * the closing's `how`. Closed, `date` is the day written with it or null, and `at` the server's time of it. Both apps
   * word it from this, so "the same words are the stage" everywhere (UI 6.1) is one rule. */
  function stageInfo(cl, now) {
    var d = isClosed(cl);
    if (d) {
      return { code: d.how, closed: true, date: dayStr(d.date), at: num(d.at) ? d.at : null,
               tone: d.how === 'settled' ? 'ok' : (d.how === 'rejected' ? 'bad' : 'neutral') };
    }
    var st = stageOf(cl, now);
    return { code: st, closed: false, date: null, at: null, tone: st === 'approved' || st === 'paid' ? 'ok' : 'neutral' };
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

  /* ====================================================================== *
   * OLD CLAIMS (old-claims-in-app-contract.md 2.1, 2.2, 4.3, 7.3, 9e; UI 2.1, 2.3, 2.5, 7)
   *
   * A claim brought in from the old tracker is an ordinary told claim with no incident, `toldHow: 'before'` (not in
   * TOLD_HOW, so no device can choose it) and the tracker's own facts in `cl.before`. The server's old_claims.py says
   * the same rules in the same order, and test_old_claims_terms.json holds the two to the same cases.
   * ====================================================================== */
  var OLD_PREFIX = 'cl-old-';
  var DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;
  var TRACKER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/;
  var CLOSED_STAGES = ['settled', 'closed', 'repudiated'];   // the stages that are not brought in (owner's decision, 26 Dec)
  var OLD_MAX = 2000;                                        // UI 2.1: more records than this is a wrong file
  var PHONE_RUN = /[0-9 +-]+$/;

  function trim(v) { return typeof v === 'string' ? v.replace(/^\s+|\s+$/g, '') : v; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function isOld(cl) { return !!cl && typeof cl.id === 'string' && cl.id.indexOf(OLD_PREFIX) === 0; }
  function trackerIdOk(s) { return typeof s === 'string' && TRACKER_ID.test(trim(s)); }
  function oldIdOf(trackerId) { return trackerIdOk(trackerId) ? OLD_PREFIX + trim(trackerId) : null; }
  function driveIdOk(id) { return typeof id === 'string' && DRIVE_ID.test(id); }
  /* The id out of what a person pastes: a bare id, or a link on drive.google.com or docs.google.com (https only; the host
   * must end there, so `drive.google.com.example.com` and `drive.google.com@example.com` are not Drive). A `/d/<id>` or
   * `/folders/<id>` segment, else `?id=<id>`. Any other value is null, and so is an id that fails driveIdOk. */
  function driveIdFrom(v) {
    if (typeof v !== 'string') return null;
    var s = trim(v);
    if (driveIdOk(s)) return s;
    var h = /^https:\/\/(?:drive|docs)\.google\.com(?:[\/?#]|$)/i.exec(s);
    if (!h) return null;
    var rest = s.slice(h[0].length - (/[\/?#]$/.test(h[0]) ? 1 : 0));
    var path = rest.split(/[?#]/)[0], q = /\?([^#]*)/.exec(rest);
    var m = /(?:^|\/)d\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(path) || /(?:^|\/)folders\/([A-Za-z0-9_-]+)(?:\/|$)/.exec(path) ||
            (q ? /(?:^|&)id=([A-Za-z0-9_-]+)(?:&|$)/.exec(q[1]) : null);
    return m && driveIdOk(m[1]) ? m[1] : null;
  }
  // The only place a Drive link is built (UI 6): a link is made of a checked id and nothing else.
  function driveLink(id, kind) {
    if (!driveIdOk(id)) return null;
    if (kind === 'file') return 'https://drive.google.com/file/d/' + id + '/view';
    if (kind === 'folder') return 'https://drive.google.com/drive/folders/' + id;
    return null;
  }
  function openStage(stage) { return typeof stage === 'string' && CLOSED_STAGES.indexOf(trim(stage).toLowerCase()) < 0; }
  function claimNoKey(no) { return typeof no === 'string' ? trim(no).toUpperCase() : ''; }

  function realDay(v) {
    if (typeof v !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) return false;
    var y = +v.slice(0, 4), m = +v.slice(5, 7), d = +v.slice(8), t = new Date(0);
    t.setUTCFullYear(y, m - 1, d);
    return y >= 1 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  // The day a tracker date holds: 'YYYY-MM-DD', alone or at the head of a date-time. Null when it is not a real day.
  function dayOfTracker(v) {
    var m = typeof v === 'string' ? /^\s*([0-9]{4}-[0-9]{2}-[0-9]{2})(?:[T ].*)?$/.exec(v) : null;
    return m && realDay(m[1]) ? m[1] : null;
  }
  // The registration as the server's insurance_jobs.canon_reg reads it: 'mp 44 zd 471' -> 'MP44ZD0471', else null.
  function canonReg(s) {
    var m = typeof s === 'string' ? /^\s*([A-Za-z]{2})[\W_]*([0-9]{1,2})[\W_]*([A-Za-z]{1,3})[\W_]*([0-9]{1,4})(?![0-9])/.exec(s) : null;
    return m ? (m[1] + ('0' + m[2]).slice(-2) + m[3] + ('000' + m[4]).slice(-4)).toUpperCase() : null;
  }
  // The live bus a tracker's vehicle text names: one hit is that bus; several, the one whose regNo is already written canonically, else the lowest id.
  function busFor(vehicle, buses) {
    var reg = canonReg(trim(vehicle)), hit = null, i;
    for (i = 0; reg && i < (buses || []).length; i++) {
      var b = buses[i];
      if (!b || b._deleted || typeof b.id !== 'string' || canonReg(b.regNo) !== reg) continue;
      if (!hit || (b.regNo === reg) > (hit.regNo === reg) || ((b.regNo === reg) === (hit.regNo === reg) && b.id < hit.id)) hit = b;
    }
    return hit;
  }

  /* THE TRACKER'S FIELD NAMES, the only ones this file reads (contract 9e). They are assumed from UX 3.1 and are the
   * owner's to confirm against a real file: a different real name is a change to one line of this table.
   * `ownId` the claim's id; `told` the dates the told day is chosen from, in order, then `timeline`; `survey` is the
   * surveyor as the tracker wrote it, one string; `next` and `due` its next action and the day it is due. */
  var TRACKER = {
    id: 'id', stage: 'stage', told: ['intimatedOn', 'registeredOn'], timeline: 'timeline', registered: 'registeredOn',
    accident: 'accidentDate', vehicle: 'vehicle', place: 'place', claimNo: 'claimNo', insurer: 'insurer', office: 'office',
    workshop: 'workshop', policyNo: 'policyNo', driver: 'driver', mode: 'mode', docsPending: 'docsPending', lastMail: 'lastMail',
    surveyor: 'surveyor', amount: 'amountClaimed', next: 'nextAction', due: 'nextDue', grievance: 'grievance',
    file: 'fileLink', folder: 'folderLink'
  };

  /* THE FIELDS THE PREVIEW CHECKS FOR (flow review, finding 1). A real file whose names differ from TRACKER's reads as "every
   * record has this field empty", and an import cannot be repaired afterwards (contract 9c). So oldPlan says when a field the
   * reader knows is named by NO record in the file: a name that is wrong shows as a line, not as nothing. The told day is any
   * of TRACKER.told. A key that is there and empty is present: that is the tracker's own blank, not another name. */
  var WATCHED = ['file', 'folder', 'accident', 'told', 'claimNo', 'insurer', 'due'];
  // the told day may be in the timeline alone (toldDay reads it there), so that name counts as naming it
  function trackerNames(key) { return key === 'told' ? TRACKER.told.concat([TRACKER.timeline]) : [TRACKER[key]]; }

  // A text as the item carries it: trimmed; a number as its digits (a claim number is often typed as one); anything else as it is, for oldJudge to refuse.
  function keepText(v) { return v == null ? '' : (typeof v === 'string' ? trim(v) : (num(v) ? String(v) : v)); }
  // A day as the item carries it: the real day it holds; null when blank; as it is when it is something else, for oldJudge to refuse.
  function keepDay(v) { return v == null || trim(v) === '' ? null : (dayOfTracker(v) || v); }
  function keepList(v) {
    if (v == null) return [];
    var a = Array.isArray(v) ? v : (typeof v === 'string' ? [v] : v), i, out = [];
    if (!Array.isArray(a)) return a;
    for (i = 0; i < a.length; i++) out.push(typeof a[i] === 'string' ? trim(a[i]) : a[i]);
    return out;
  }
  /* The told day: the first of TRACKER.told that is a day, else the earliest timeline day. When no source holds a day but one holds
   * something (a '01/03/2025', a '1 Mar 2025'), that is kept as written so oldJudge refuses the claim and says the field: null means
   * every source is truly blank, and only that comes in with no told day. An import cannot be redone, so a day the reader cannot
   * read must not become "no day" without a word. */
  function toldDay(r) {
    var i, d, v, best = null, odd = null, tl = r[TRACKER.timeline];
    function note(x) {
      if (x == null || (typeof x === 'string' && !trim(x)) || isObj(x) || Array.isArray(x)) return;
      if (odd === null) odd = typeof x === 'string' ? trim(x) : String(x);
    }
    for (i = 0; i < TRACKER.told.length; i++) { v = r[TRACKER.told[i]]; d = dayOfTracker(v); if (d) return d; note(v); }
    for (i = 0; Array.isArray(tl) && i < tl.length; i++) {
      v = isObj(tl[i]) ? (tl[i].date != null ? tl[i].date : tl[i].d) : tl[i];   // the real tracker writes { d, t }
      d = dayOfTracker(v);
      if (d && (!best || d < best)) best = d; else if (!d) note(v);
    }
    return best || odd;
  }
  /* The surveyor: the tracker holds one string. A trailing run of 10 to 15 characters of digits, spaces, + and - holding
   * at least 10 digits is the phone; what is before it is the name. A phone with no name is its own name, so the number is
   * kept and the contract's "name 1..80" holds. */
  function surveyorOf(v) {
    if (v == null || (typeof v === 'string' && !trim(v))) return null;
    if (isObj(v)) return { name: keepText(v.name), phone: keepText(v.phone) };
    if (typeof v !== 'string') return v;
    var s = trim(v), m = PHONE_RUN.exec(s), run = m ? m[0] : '', phone = '';
    if (run.length > 15) run = run.slice(-15);
    run = run.replace(/^[ -]+/, '');
    if (run.length >= 10 && run.replace(/[^0-9]/g, '').length >= 10) phone = run;
    var name = phone ? trim(s.slice(0, s.length - phone.length)).replace(/[\s:,-]+$/, '') : s;
    return { name: name || phone, phone: phone };
  }
  function grievanceOf(g) {
    if (g == null) return null;
    if (!isObj(g)) return g;
    var tok = keepText(g.token);
    return { token: tok, filed: keepDay(g.filed), replyDue: keepDay(g.replyDue) };
  }
  /* One tracker record as the contract's OldClaimIn (2.1), or { ok: false, code: 'not_record', index } for a thing that is
   * not an object or has no id to name it. Values are kept as the tracker had them when they are not what the server
   * takes, so oldJudge refuses the claim and says why; nothing is guessed into shape but the told day, the surveyor and
   * a Drive link. `linksOff`: 'file' / 'folder' for a link that is there and is not a Drive id. */
  function oldIn(rec, index) {
    var id = isObj(rec) ? (typeof rec[TRACKER.id] === 'string' ? trim(rec[TRACKER.id]) : (num(rec[TRACKER.id]) ? String(rec[TRACKER.id]) : '')) : '';
    if (!id) return { ok: false, code: 'not_record', index: index };
    var r = rec, off = [], t = TRACKER;
    function link(key, which) {
      var raw = r[t[key]];
      if (raw == null || (typeof raw === 'string' && !trim(raw))) return null;
      var d = driveIdFrom(raw);
      if (!d) off.push(which);
      return d;
    }
    var stage = r[t.stage], no = keepText(r[t.claimNo]), next = r[t.next], item;
    item = {
      trackerId: id,
      stage: typeof stage === 'string' ? trim(stage).toLowerCase() : (stage == null ? null : stage),
      toldOn: toldDay(r),
      registeredOn: keepDay(r[t.registered]),
      accidentDay: keepDay(r[t.accident]),
      vehicle: keepText(r[t.vehicle]),
      place: keepText(r[t.place]),
      claimNo: no === '' ? null : no,
      insurer: keepText(r[t.insurer]), office: keepText(r[t.office]), workshop: keepText(r[t.workshop]),
      policyNo: keepText(r[t.policyNo]), driver: keepText(r[t.driver]),
      mode: keepList(r[t.mode]).map(function (c) { return typeof c === 'string' ? c.toLowerCase() : c; }),
      docsPending: keepList(r[t.docsPending]),
      lastMailOn: keepDay(r[t.lastMail]),
      fileId: link('file', 'file'), folderId: link('folder', 'folder'),
      surveyor: surveyorOf(r[t.surveyor]),
      amountClaimed: r[t.amount] == null || r[t.amount] === '' ? null : r[t.amount],
      nextAction: null
    };
    if (typeof next === 'string') { if (trim(next)) item.nextAction = { text: trim(next), due: keepDay(r[t.due]), grievance: grievanceOf(r[t.grievance]) }; }
    else if (next != null) item.nextAction = next;
    return { ok: true, item: item, linksOff: off };
  }

  /* The file as text: { ok: true, records } or { ok: false, code, n }. `bad_file`: not JSON. `not_claims`: JSON that is
   * neither a list nor an object holding a `claims` list, or a list in which nothing is a record. `empty`; `too_many`
   * at more than OLD_MAX, with `n` the count. */
  function oldRead(src) {
    var data, list, i, any = false;
    try { data = JSON.parse(src); } catch (e) { return { ok: false, code: 'bad_file', n: 0 }; }
    list = Array.isArray(data) ? data : (isObj(data) && Array.isArray(data.claims) ? data.claims : null);
    if (!list) return { ok: false, code: 'not_claims', n: 0 };
    if (!list.length) return { ok: false, code: 'empty', n: 0 };
    if (list.length > OLD_MAX) return { ok: false, code: 'too_many', n: list.length };
    for (i = 0; i < list.length && !any; i++) any = oldIn(list[i], i).ok;
    return any ? { ok: true, records: list } : { ok: false, code: 'not_claims', n: list.length };
  }

  /* The first key of an OldClaimIn that is wrong, in the contract's table order (old_claims._KEYS), or null. */
  function fits(v, lo, hi) { if (typeof v !== 'string') return false; var n = trim(v).length; return n >= lo && n <= hi; }
  function dayOrNone(v) { return v == null || realDay(trim(v)); }
  function textBad(hi) { return function (v) { return v != null && !fits(v, 0, hi); }; }
  function listBad(most, hi) {
    return function (v) {
      if (v == null) return false;
      if (!Array.isArray(v) || v.length > most) return true;
      for (var i = 0; i < v.length; i++) if (!fits(v[i], 1, hi)) return true;
      return false;
    };
  }
  function dayBad(v) { return !dayOrNone(v); }
  function surveyorBad(v) {
    if (v == null) return false;
    if (!isObj(v)) return true;
    var phone = has(v, 'phone') ? trim(v.phone) : '';
    if (v.name != null && !fits(v.name, 0, 80)) return true;
    if (phone != null && !(typeof phone === 'string' && /^[0-9 +-]{0,15}$/.test(phone))) return true;
    return !(typeof v.name === 'string' && trim(v.name));
  }
  function amountBad(v) { return v != null && !(num(v) && Math.floor(v) === v && v >= 0 && v <= RUPEES_MAX); }
  function nextBad(v) {
    if (v == null) return false;
    if (!isObj(v) || !fits(v.text, 1, 500) || !dayOrNone(v.due)) return true;
    var g = v.grievance;
    if (g == null) return false;
    return !isObj(g) || (g.token != null && !fits(g.token, 0, 60)) || !dayOrNone(g.filed) || !dayOrNone(g.replyDue);
  }
  var OLD_KEYS = [
    ['stage', function (v) { return !fits(v, 1, 40); }], ['toldOn', function (v) { return v != null && !realDay(trim(v)); }],
    ['registeredOn', dayBad], ['accidentDay', dayBad], ['vehicle', textBad(40)], ['place', textBad(200)],
    ['claimNo', textBad(60)], ['insurer', textBad(120)], ['office', textBad(120)], ['workshop', textBad(120)],
    ['policyNo', textBad(60)], ['driver', textBad(80)], ['mode', listBad(5, 20)], ['docsPending', listBad(30, 200)],
    ['lastMailOn', dayBad], ['fileId', function (v) { return v != null && typeof v !== 'string'; }],
    ['folderId', function (v) { return v != null && typeof v !== 'string'; }], ['surveyor', surveyorBad],
    ['amountClaimed', amountBad], ['nextAction', nextBad]
  ];
  function oldProblem(item) {
    if (!isObj(item) || !trackerIdOk(item.trackerId)) return 'trackerId';
    for (var i = 0; i < OLD_KEYS.length; i++) if (OLD_KEYS[i][1](item[OLD_KEYS[i][0]])) return OLD_KEYS[i][0];
    return null;
  }

  /* The device's preview of the server's nine rows (contract 2.2), the first that holds answering:
   * { outcome: 'bring' | 'already' | 'left', code, field, match }. ctx: { claims: every claims row on the device, deleted
   * ones included, buses, now, seen }. `seen` is a map of the ids already brought in this file: a second record with one
   * id is already, as the server's batch says; oldPlan owns it. */
  function oldJudge(item, ctx) {
    ctx = ctx || {};
    var today = ymd(num(ctx.now) ? ctx.now : Date.now()), claims = ctx.claims || [], i;
    function left(code, field, match) { return { outcome: 'left', code: code, field: field || null, match: match || null }; }
    var bad = oldProblem(item);
    if (bad === 'trackerId') return left('bad_record', 'trackerId');                                  // 1
    var cid = oldIdOf(item.trackerId);
    var here = !!(ctx.seen && has(ctx.seen, cid));
    for (i = 0; i < claims.length && !here; i++) here = !!claims[i] && claims[i].id === cid;      // in any state, deleted too
    if (here) return { outcome: 'already', code: null, field: null, match: null };                  // 2
    if (bad) return left('bad_record', bad);                                                          // 3
    var stage = trim(item.stage).toLowerCase();
    if (!openStage(stage)) return left('not_open', 'stage');                                          // 4
    // Row 5 (no_told_date) is gone: a real claim the insurer knows with no told day comes in, with its told day unknown (contract 2.1).
    var told = trim(item.toldOn);
    if (told != null && told > today) return left('told_later');                                      // 6
    var acc = trim(item.accidentDay);
    if (acc != null && acc > today) return left('accident_later');                                    // 7
    var key = claimNoKey(item.claimNo), hit = null;
    for (i = 0; key && i < claims.length; i++) {
      var c = claims[i];
      if (!c || c._deleted || typeof c.id !== 'string' || isOld(c) || claimNoKey(c.claimNo) !== key) continue;
      if (!hit || c.id < hit.id) hit = c;
    }
    if (hit) {                                                                                        // 8
      var bus = null, at = hit.accidentAt;
      for (i = 0; i < (ctx.buses || []).length; i++) if (ctx.buses[i] && !ctx.buses[i]._deleted && ctx.buses[i].id === hit.busId) { bus = ctx.buses[i]; break; }
      return left('same_claim_no', null, { claimId: hit.id, reg: bus && typeof bus.regNo === 'string' ? bus.regNo : null, accidentDay: num(at) ? ymd(at) : null });
    }
    if (ctx.seen) ctx.seen[cid] = true;                                                               // 9
    return { outcome: 'bring', code: null, field: null, match: null };
  }

  /* A whole file against this device, in the groups UI 2.1 draws: { inFile, toBring, already, leftOut, linksOff }. Each is a
   * list of { index, item, code, stage, match, which, view: { reg, vehicle, accidentDay, claimNo, insurer } }; `inFile` is
   * every record in the file's order, the rest are by accident day newest first, no day last, then tracker id. `which` is
   * 'file', 'folder' or 'both' in linksOff, else null. `reg` is the bus the vehicle names, else null. The sheet draws this and counts nothing. */
  function oldPlan(records, ctx) {
    ctx = ctx || {};
    var out = { inFile: [], toBring: [], already: [], leftOut: [], linksOff: [], absent: [] }, seen = {}, i, named = {}, anyRecord = false;
    var c2 = { claims: ctx.claims, buses: ctx.buses, now: ctx.now, seen: seen };
    for (i = 0; i < (records || []).length; i++) {
      var r = oldIn(records[i], i), e;
      if (!r.ok) {
        e = { index: i, item: null, code: 'bad_record', stage: '', match: null, which: null,
              view: { reg: null, vehicle: '', accidentDay: null, claimNo: '', insurer: '' } };
        out.inFile.push(e); out.leftOut.push(e);
        continue;
      }
      anyRecord = true;
      for (var w = 0; w < WATCHED.length; w++) {
        var ns = trackerNames(WATCHED[w]);
        for (var x = 0; x < ns.length; x++) if (has(records[i], ns[x])) named[WATCHED[w]] = true;
      }
      var it = r.item, j = oldJudge(it, c2), bus = typeof it.vehicle === 'string' ? busFor(it.vehicle, ctx.buses) : null;
      e = { index: i, item: it, code: j.code, field: j.field, stage: typeof it.stage === 'string' ? it.stage : '', match: j.match, which: null,
            view: { reg: bus ? bus.regNo || null : null, vehicle: typeof it.vehicle === 'string' ? it.vehicle : '',
                    accidentDay: realDay(it.accidentDay) ? it.accidentDay : null, claimNo: typeof it.claimNo === 'string' ? it.claimNo : '',
                    insurer: typeof it.insurer === 'string' ? it.insurer : '' } };
      out.inFile.push(e);
      if (j.outcome === 'already') out.already.push(e);
      else if (j.outcome === 'left') out.leftOut.push(e);
      else {
        out.toBring.push(e);
        if (r.linksOff.length) {
          var off = copy(e);
          off.which = r.linksOff.length > 1 ? 'both' : r.linksOff[0];
          out.linksOff.push(off);
        }
      }
    }
    for (i = 0; anyRecord && i < WATCHED.length; i++) {
      if (!named[WATCHED[i]]) out.absent.push({ key: WATCHED[i], field: trackerNames(WATCHED[i]).join(' / ') });
    }
    function order(a, b) {
      var da = a.view.accidentDay, db2 = b.view.accidentDay;
      if (da !== db2) { if (!da) return 1; if (!db2) return -1; return da < db2 ? 1 : -1; }
      var ia = a.item ? a.item.trackerId : '', ib = b.item ? b.item.trackerId : '';
      return ia !== ib ? (ia < ib ? -1 : 1) : a.index - b.index;
    }
    out.toBring.sort(order); out.already.sort(order); out.leftOut.sort(order); out.linksOff.sort(order);
    return out;
  }

  /* PICKED UP (contract 4.3): anything written on an old claim in the app after it came in. The import gives before.at,
   * claimNoAt, every step's at and its note's at one and the same time, so every comparison is strict and the import's own
   * writes are never "after" it. True when: a live note on the claim without `from: 'before'` (stamped or not yet); claimNoAt
   * after before.at; a step with no `at` (written here, not stamped yet) or one after it; a close, or a closeLog entry. A claim
   * with no before.at is a damaged record and counts as picked up: it follows the ordinary rules, which raise rows rather than
   * hide them. Not an old claim: false, there is nothing to be picked up from. */
  function pickedUp(cl, notes) {
    if (!isOld(cl)) return false;
    var b = cl.before;
    if (!isObj(b) || !num(b.at)) return true;
    var i, s;
    for (i = 0; i < (notes || []).length; i++) {
      var n = notes[i];
      if (n && !n._deleted && n.claimId === cl.id && n.from !== 'before') return true;
    }
    if (num(cl.claimNoAt) && cl.claimNoAt > b.at) return true;
    for (i = 0; i < STEPS.length; i++) {
      s = stepOf(cl, STEPS[i]);
      if (s && (!num(s.at) || s.at > b.at)) return true;
    }
    return !!cl.closed || (Array.isArray(cl.closeLog) && cl.closeLog.length > 0);
  }
  /* False for an old claim brought in with no told day (before.toldOn is null): its toldOtherWayAt is only the import's time, which
   * keeps it a told claim, and must never be drawn as a day. True for every other claim, and for an old one whose record has no
   * toldOn key at all (written before the key existed). */
  function oldToldKnown(cl) {
    var b = cl && cl.before;
    return !(isOld(cl) && isObj(b) && has(b, 'toldOn') && b.toldOn === null);
  }
  // The latest 'look again on' day among a claim's live notes, 'YYYY-MM-DD', or null (UI 2.3 group 4's order and badge).
  function lookAgainOf(cl, notes) {
    var best = null, i;
    for (i = 0; cl && i < (notes || []).length; i++) {
      var n = notes[i], d = n && !n._deleted && n.claimId === cl.id ? dayStr(n.lookAgain) : null;
      if (d && (!best || d > best)) best = d;
    }
    return best;
  }

  /* QUIET CLAIMS (UI 5.2), for Attention: an OPEN claim on which nothing has been written for QUIET_DAYS or more, or
   * whose follow-up asked to be looked at again on a day now come with nothing written since that day began. One
   * item per claim; when both hold it is the look-again kind (`look`), which says why in the note's own words.
   * `lastBy` is the writer's name where the users list holds it, else the login id; `stage` is stageInfo's. Attention
   * words and ranks it. */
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
      // An old claim nobody has touched since it came in is the tracker's, not Saathi's, to chase: no 14-day row. Its look-again row stays (UX 3.5).
      if (!due && isOld(cl) && !pickedUp(cl, mine)) continue;
      if (!due && days < QUIET_DAYS) continue;
      var incId = cl.incidentId || String(cl.id).replace(/^cl-/, '');
      var inc = byInc[incId] && !byInc[incId]._deleted ? byInc[incId] : null;
      var bus = byBus[resolve(inc, cl, null).busId];
      var drv = byDriver[(inc && inc.driverId) || cl.driverId];
      // An old claim whose latest write is the import's own stamp (before.at) was written by nobody: the owner pressed an import. No name, and `byImport` says why it is blank (the row must not fall back to the reader's own).
      var imp = isOld(cl) && isObj(cl.before) && num(cl.before.at) && lw.at <= cl.before.at;
      out.push({ incidentId: incId, claimNo: text(cl.claimNo) || null, reg: bus ? text(bus.regNo) : oldReg(cl),
                 driver: drv ? text(drv.name) : '', stage: stageInfo(cl, t), lastAt: lw.at,
                 lastBy: lw.by && !imp ? (names[lw.by] || String(lw.by)) : '', byImport: imp, days: days, look: !!due, note: due ? text(due.text) : '' });
    }
    return out;
  }

  // An old claim with no bus names its vehicle as the tracker wrote it (UI 2.5), else its registration; any other claim, nothing.
  function oldReg(cl) { var b = cl.before; return isObj(b) ? (text(b.vehicle) || text(b.reg)) : ''; }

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

  // Every item the claim could carry, held or not, in the mail's order (claim_mail.attachment_list).
  // `doc` is documentOf(): left out, it is the paper's own photo. `pdf` says the item is a file, not a picture.
  function attachmentsFor(inc, fields, paper, lic, doc) {
    var ticks = (fields && fields.attach) || {}, out = [], n = 0, i;
    function add(key, kind, src, def, idx) {
      var held = typeof src === 'string' && !!text(src);
      var on = typeof ticks[key] === 'boolean' ? ticks[key] : def;
      out.push({ key: key, kind: kind, held: held, ticked: !!(held && on), src: held ? src : null, n: idx || 0, pdf: !!held && /\.pdf$/i.test(src.split(/[?#]/)[0]) });
    }
    var ip = incidentPhotos(inc);
    for (i = 0; i < ip.length; i++) { n++; add('inc:' + i, 'damage', ip[i], true, n); }
    var cp = (fields && fields.photos) || [];
    for (i = 0; i < cp.length; i++) { n++; add('cl:' + i, 'damage', cp[i], true, n); }
    add('paper', 'paper', doc === undefined ? (paper || {}).photo : doc, true);
    add('licFront', 'licFront', (lic || {}).photo, false);
    add('licBack', 'licBack', (lic || {}).photoBack, false);
    return out;
  }

  /* WHAT STOPS SEND, in the UI's order (2.1 part 2), from the device's own records -- so the sheet can say it
   * offline and the moment a link is chosen, before any push has landed. The server checks the same list again
   * at the press (contract 2.2 step 6), and its own `too_many_photos` is added from the preview. */
  function stoppersFor(o) {
    var out = [], bus = o.bus, paper = bus ? policyOn(bus, o.policies, dayOfAccident(o.fields)) : null;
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
  var STOP_CODES = ['no_bus', 'no_paper', 'no_policy_number', 'no_insurers', 'no_insurer', 'no_address',
                    'accident_in_future', 'too_many_photos'];

  /* An accident nobody has told the insurer about, for Attention (UI 4): live, of type accident, and its claim
   * neither sent nor told. One item per accident; Attention words and ranks it. */
  function attentionItems(read, now) {
    var t = num(now) ? now : Date.now();
    var incs = read('incidents') || [], claims = read('claims') || [], buses = read('buses') || [];
    var drivers = read('drivers') || [], meta = read('meta') || [];
    var byClaim = {}, byBus = {}, byDriver = {}, terms = {}, pols = null, g = null, i;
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
      if (!pols) {                                           // each bus's policies, looked through once and only when somebody waits
        pols = read('policies') || [];
        for (var j = 0; j < pols.length; j++) if (pols[j] && pols[j].busId) (terms[pols[j].busId] = terms[pols[j].busId] || []).push(pols[j]);
      }
      var paper = bus ? policyOn(bus, terms[bus.id], dayOfAccident(f)) : null;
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
    if (!name) return { code: 'noName', field: 'name' };
    for (i = 0; i < (list || []).length; i++) {
      if (list[i] && list[i].id !== selfId && normName(list[i].name) === normName(name)) return { code: 'sameName', field: 'name' };
    }
    var mail = text(v.email);
    if (mail && !isAddress(mail)) return { code: 'badMail', field: 'email', arg: mail };
    var cc = ccList(v.cc);
    for (i = 0; i < cc.length; i++) if (!isAddress(cc[i])) return { code: 'badCopy', field: 'cc', arg: cc[i] };
    if (cc.length > 5) return { code: 'badCopy', field: 'cc', arg: cc[5] };
    var h = text(v.hours);
    if (h && !(/^\d+$/.test(h) && Number(h) >= 1 && Number(h) <= 720)) return { code: 'badHours', field: 'hours' };
    return null;
  }
  function ccList(s) {
    return String(s == null ? '' : s).split(/[,;]/).map(text).filter(function (x) { return !!x; });
  }
  // The policy numbers linked to one insurer, as keyed: what its sheet lists, and what removing it would leave unlinked.
  function policiesOf(g, insurerId) {
    var links = (g && g.policyInsurer) || {}, out = [], k;
    for (k in links) if (has(links, k) && links[k] === insurerId) out.push(k);
    return out;
  }
  // The insurer as it is written: the sheet's values over what it was.
  function insurerRecord(ins, v) {
    var h = text(v.hours);
    return { id: ins.id, name: text(v.name).slice(0, 120), email: text(v.email), cc: ccList(v.cc), hours: h ? Number(h) : null };
  }
  // An insurer's id. Minted as its sheet opens (contract 4.3), so two presses of Save are one insurer.
  function mintInsurerId() { return 'ins-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  // Who closed it and when, from the pulled record; until it comes back, as this device's own.
  function closerName(d, ctx) { return d && d.by ? userName(d.by, ctx.users) : text((me() || {}).name); }
  function closerAt(d, cl) { return d && num(d.at) ? d.at : ((cl && cl.updatedAt) || null); }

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
      if (blank('name') && !dayStr(v.date)) return 'needSurvey';
      if (!blank('phone') && !/^[0-9 +-]+$/.test(text(v.phone))) return 'badPhone';
      return null;
    }
    if (key === 'estimate' || key === 'approved' || (key === 'paid' && v.how !== 'cashless')) {
      if (blank('amount')) return key === 'estimate' ? 'needEstimate' : (key === 'approved' ? 'needApproved' : 'needPaid');
      if (rupeesOf(v.amount) === null) return 'badAmount';
      return dayStr(v.date) ? null : 'needDate';
    }
    if (key === 'paid') {
      if (blank('garage')) return 'needGarage';
      if (!blank('cashAmount') && rupeesOf(v.cashAmount) === null) return 'badAmount';
      return dayStr(v.cashDate) ? null : 'needDate';
    }
    if (key === 'reject') return blank('why') ? 'needWhy' : (dayStr(v.date) ? null : 'needDate');
    if (key === 'withdraw') return blank('why') ? 'needWhy' : null;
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

  // What "Told the insurer another way" cannot be saved without: { how, at }. 'needHow', then 'badTime', or null.
  function toldProblem(v) {
    if (TOLD_HOW.indexOf(v.how) < 0) return 'needHow';
    if (v.at === null || v.at > now() + FUTURE_MS) return 'badTime';
    return null;
  }

  /* ---------- the claim sheet's own questions, over its ctx (the head of this file says what is in one) ---------- */

  function fieldsOf(ctx) {
    var v = ctx.vals || {};
    var f = resolve(ctx.inc, ctx.claim, v.draft || {});
    return f;
  }
  // The policy the accident falls under, with its insurer: what the mail quotes, where it goes and what goes with it.
  function paperOf(ctx) { return ctx.bus ? policyOn(ctx.bus, ctx.policies, dayOfAccident(fieldsOf(ctx))) : null; }
  function docOf(ctx) { return ctx.bus ? documentOf(ctx.bus, ctx.policies, dayOfAccident(fieldsOf(ctx))) : null; }
  function insurerOf(ctx) { return insurerFor(ctx.garage, text((paperOf(ctx) || {}).number)); }

  function stoppersOf(ctx) {
    var f = fieldsOf(ctx);
    var tooMany = !!(ctx.preview && (ctx.preview.stoppers || []).some(function (s) { return s.code === 'too_many_photos'; }));
    return stoppersFor({ fields: f, bus: ctx.bus, garage: ctx.garage, policies: ctx.policies, uploading: ctx.uploading || 0, now: ctx.now, tooMany: tooMany });
  }

  // The first reason Send cannot be pressed, in the spec's order (UI 2.6), or null. `again`: asking once more may help.
  function whyNot(ctx) {
    if (!ctx.canSend) return { code: 'noPermission' };
    if (ctx.offline) return { code: 'offline' };
    if (ctx.preview && ctx.pstate === 'ok' && ctx.preview.mailSet === false) return { code: 'mailNotSet' };
    var st = stoppersOf(ctx)[0];
    if (st) {
      if (st.code === 'no_insurer') return { code: 'noInsurer' };
      if (st.code === 'no_address') return { code: 'noAddress', insurer: st.insurer };
      return { code: 'stopped', stop: st };
    }
    /* Last: the server's preview, with its digest, for the draft as it is now. Send carries that digest and the
     * server sends only the mail it names, so what goes is what this screen showed (UI 13.6; review finding 3). */
    var p = ctx.preview;
    var held = !!(p && ctx.pstate === 'ok' && text(p.digest) && !ctx.stale);
    if (!held) return { code: ctx.pstate === 'failed' ? 'noPreview' : 'checking', again: ctx.pstate === 'failed' };
    return null;
  }

  // No policy written here covers the accident: { expiry, date } of one that had run out, { start, date } of one that had not
  // begun, or null. It is said, and it does not stop Send.
  function expiredOf(ctx) {
    var paper = paperOf(ctx), acc = dayOfAccident(fieldsOf(ctx));
    var exp = paperDay((paper || {}).expiry);
    if (!paper || !acc) return null;
    if (paper.begins) return { start: paper.begins, date: acc };
    return exp && exp < acc ? { expiry: exp, date: acc } : null;
  }

  // What the Send button has to say: { code: 'sending'|'noInsurer'|'noAddress'|'expired'|'notBegun'|'ready', insurer, address, expiry, start }.
  function sendState(ctx) {
    var ins = insurerOf(ctx), name = ins ? text(ins.name) : '';
    if (ctx.sending) return { code: 'sending', insurer: name };
    if (!ins) return { code: 'noInsurer' };
    var mail = text(ins.email);
    if (!isAddress(mail)) return { code: 'noAddress', insurer: name };
    var ex = expiredOf(ctx);
    if (ex && ex.start) return { code: 'notBegun', insurer: name, address: mail, start: ex.start };
    if (ex) return { code: 'expired', insurer: name, address: mail, expiry: ex.expiry };
    return { code: 'ready', insurer: name, address: mail };
  }

  // The preview stops on something this device does not: the server has not yet got a link or a paper that is already here.
  function serverBehind(ctx, res) {
    var local = stoppersOf(ctx).map(function (s) { return s.code; });
    return ((res && res.stoppers) || []).some(function (s) { return s.code !== 'too_many_photos' && local.indexOf(s.code) < 0; });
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
    return Promise.resolve(D.get(store, id)).then(function (r) { return r || null; }, function () { return null; });
  }
  function all(store) {
    var D = db();
    if (!D || typeof D.all !== 'function') return Promise.resolve([]);
    return Promise.resolve(D.all(store)).then(function (r) { return r || []; }, function () { return []; });
  }
  function userName(id, users) {
    var u = me();
    if (u && id && u.id === id) return text(u.name) || String(id);
    for (var i = 0; i < (users || []).length; i++) if (users[i] && users[i].id === id) return text(users[i].name) || String(id);
    return id ? String(id) : '';
  }
  // A sync turn asked for now, for a caller that has just written. The next tick sends it anyway.
  function kick() { var S = sync(); if (S && typeof S.kick === 'function') { try { S.kick(); } catch (e) { /* the next tick sends it */ } } }

  /* Which ticked photos are still in this phone's queue (UI 2.1 part 2's "still uploading" stopper). Only the phone
   * knows its queue: Sync.ownPhoto says whether a picture on a record is this phone's and not on the server yet.
   * c: { incId, inc, claim, draft }. Resolves at once: { n: how many of the ticked, keys: {attachment key: true} }. */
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
    return Promise.all([get('incidents', incId), get('claims', cid), get('meta', 'garage'), all('buses'), all('users'), allOrNull('policies')]).then(function (r) {
      var inc = r[0], cl = r[1];
      var o = { inc: inc && !inc._deleted ? inc : null, claim: cl && !cl._deleted ? cl : null, garage: r[2], buses: r[3], users: r[4], policies: r[5] || [] };
      // A sent or told claim outlives its incident (UX 6): drawn from the claim alone.
      if (!o.inc && o.claim && stateOf(o.claim) !== 'draft') o.inc = { id: incId, driverId: o.claim.driverId, busId: o.claim.busId };
      return o;
    });
  }

  /* What "What has happened since" reads beyond the claim: its follow-ups and, for "Our repair cost so far", the job
   * cards and the ledger. Read only for a claim the insurer has been told about, the only kind that draws them. A store
   * that cannot be read is null, never [], so the repair cost says "not read" rather than a smaller number.
   * Resolves { notes, rows: { jobcards, ledger } }, or null for a draft. */
  function allOrNull(store) {
    var D = db();
    if (!D || typeof D.all !== 'function') return Promise.resolve(null);
    return Promise.resolve(D.all(store)).then(function (r) { return r || []; }, function () { return null; });
  }
  function sinceRows(c) {
    if (!isTold(c.sentClaim || c.claim)) return Promise.resolve(null);
    var cost = !!resolve(c.inc, c.claim, null).busId;
    return Promise.all([allOrNull(NOTE_STORE), cost ? allOrNull('jobcards') : null, cost ? allOrNull('ledger') : null]).then(function (r) {
      return { notes: notesOf(c.incId, r[0] || []), rows: { jobcards: r[1], ledger: r[2] } };
    });
  }
  // The bus the claim is about, from the list given: the draft's choice, else the claim's, else the incident's.
  function busOf(c) {
    var f = resolve(c.inc, c.claim, c.draft), i;
    for (i = 0; i < (c.buses || []).length; i++) if (c.buses[i] && c.buses[i].id === f.busId && !c.buses[i]._deleted) return c.buses[i];
    return null;
  }

  /* ====================================================================== *
   * THE WRITES: ordinary record writes on this device. They work offline and send nothing to an insurer.
   * ====================================================================== */

  function draftOf(c) {
    // The stored claim's draft fields, then what was touched here: what a write would carry (contract 4.1).
    var out = {}, keys = ['busId', 'accidentAt', 'place', 'note', 'photos', 'attach'], i;
    for (i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (has(c.draft, k)) out[k] = c.draft[k];
      else if (c.claim && has(c.claim, k)) out[k] = c.claim[k];
    }
    return out;
  }
  /* The draft as typed, onto the stored claim. c: { incId, inc, draft }, read again once the stored claim has come back, so
   * what was typed meanwhile is in it. Resolves the claim as written, or null when there was nothing to keep. */
  function keepDraft(c) {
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
      return Promise.resolve(D.put('claims', rec)).then(function () { return rec; });
    });
  }
  /* A photo just kept on a claim, put on the queue: marked as this phone's first, so a send between the two never carries
   * its bytes. `rec` is the claim as it was written with the photo on it. */
  function queuePhoto(rec, data) {
    var S = sync();
    if (S && typeof S.markTaken === 'function') { try { S.markTaken(rec, 'photos', data); } catch (e) { /* still on the claim */ } }
    if (S && typeof S.queuePhoto === 'function') { try { S.queuePhoto('claims', rec.id, 'photos', data); } catch (e) { /* still on the claim */ } }
  }

  /* No garage row on a device whose first copy is still arriving is a row that has not come yet. One written then went to the
   * server with the insurer typed here and no other: it kept every other setting, and lost the list (measured, 23 Dec 2026). */
  function firstCopyComing() {
    var S = sync(), i = null;
    try { i = S && typeof S.info === 'function' ? S.info() : null; } catch (e) { i = null; }
    return !!i && !i.lastSyncAt;
  }
  // meta/garage read again, only the insurers part (and a link) changed, written back whole (UI 5.3 "The write").
  function writeGarage(change) {
    var D = db();
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    return get('meta', 'garage').then(function (g0) {
      if (g0 && g0._redacted) throw new Error('a copy without its money fields');
      if (!g0 && firstCopyComing()) throw new Error('the settings have not arrived yet');
      var g = g0 ? copy(g0) : { key: 'garage' };
      g.key = 'garage';
      change(g);
      return Promise.resolve(D.put('meta', g)).then(function () { return g; });
    });
  }

  /* A policy number linked to an insurer, as the claim sheet's choice does it. Refused on a copy of the garage row that had
   * its money fields taken out, as every write here is; Insure.linkInsurer is the office's way. */
  function linkPolicy(number, insurerId) {
    return writeGarage(function (g) {
      var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
      links[policyKey(number)] = insurerId;
      g.policyInsurer = links;
    });
  }
  // One insurer written: over itself in its place, or at the end. `link`: a policy number to link it to, if it has none.
  function saveInsurer(rec, link) {
    return writeGarage(function (g) {
      var l = insurersOf(g).filter(function (x) { return x.id !== rec.id; });
      var at = -1, i;
      for (i = 0; i < insurersOf(g).length; i++) if (insurersOf(g)[i].id === rec.id) at = i;
      if (at >= 0) l.splice(at, 0, rec); else l.push(rec);
      g.insurers = l;
      if (link) {
        var links = copy(g.policyInsurer && typeof g.policyInsurer === 'object' ? g.policyInsurer : {});
        if (!links[policyKey(link)]) links[policyKey(link)] = rec.id;
        g.policyInsurer = links;
      }
    });
  }
  // The links are left as they are: a link to a removed insurer reads as no link (contract 4.3).
  function removeInsurer(id) {
    return writeGarage(function (g2) { g2.insurers = insurersOf(g2).filter(function (x) { return x.id !== id; }); });
  }

  /* The claim read again, changed, written back whole: the claim number's write (saveClaimNo below). `may` says
   * whether the record as stored may take this change; when it may not, nothing is written and the caller is told
   * what is stored. A claim another device has moved on (closed, reopened) is then drawn as it stands. One this
   * device has not got back as told (sent from here, not pulled yet) is a failure, as the claim number's is: written
   * now, the device's draft would be pushed over the server's sent record. Resolves { rec, wrote }. */
  function writeClaim(incId, may, change) {
    var D = db();
    if (!D || typeof D.put !== 'function') return Promise.reject(new Error('no database'));
    return get('claims', claimIdOf(incId)).then(function (stored) {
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
  /* The claim number, on a claim the insurer has been told about. `held` is the claim the sheet is drawn from, for one
   * sent from here and not pulled back yet. Resolves the claim as written. */
  function saveClaimNo(incId, claimNo, held) {
    var D = db(), u = me() || {}, v = text(claimNo).slice(0, CLAIM_NO_MAX);
    return get('claims', claimIdOf(incId)).then(function (stored) {
      var base = stored || held;
      if (!base || stateOf(base) === 'draft') throw new Error('a claim number is written once the insurer has been told');
      var rec = copy(base), t = now();
      rec.claimNo = v; rec.claimNoBy = u.id || null; rec.claimNoAt = t; rec.updatedAt = t;
      return Promise.resolve(D.put('claims', rec)).then(function () { return rec; });
    });
  }
  // A step's fields, as typed, onto an open claim. Ask stepProblem first.
  function saveStep(incId, key, v) {
    var put = stepRecord(key, v);
    return writeClaim(incId, function (s) { return isTold(s) && !isClosed(s); }, function (rec) { rec[key] = put; }).then(needTold);
  }
  /* Settled, Rejected, Withdrawn (UI 6.4): `closed` written as { how, date, why }. Its who and when, and the closeLog
   * entry, are the server's (contract 6.3 step 4). Settled waits for Paid, in the stored claim and not only as drawn. */
  function closeClaim(incId, how, vals) {
    var put = { how: how, date: dayStr(vals.date) || today(now()), why: text(vals.why).slice(0, WHY_MAX) };
    return writeClaim(incId, function (s) { return isTold(s) && !isClosed(s) && (how !== 'settled' || stepFilled(s, 'paid')); },
                      function (rec) { rec.closed = put; }).then(needTold);
  }
  /* Reopen: `closed: null`, one press. The server keeps the closing in closeLog and adds the reopening to it. A claim
   * not claimed goes back to a draft, and the claim mail's Attention row with it if its window still runs (UI 6.6). Only
   * the owner takes that one back, and by doing so he has answered the suggestion behind it: it is cleared with it, or
   * it would come back asking him what he has just decided (owner-answers 6). */
  function mayReopen(cl) { return !!isClosed(cl) && (stateOf(cl) !== 'notclaimed' || can('notClaim')); }
  function reopenClaim(incId) {
    return writeClaim(incId, mayReopen, function (rec) {
      if (stateOf(rec) === 'notclaimed' && rec.notClaimSuggest) rec.notClaimSuggest = null;
      rec.closed = null;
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

  /* "Not claiming this one" (UI 6.6; owner-answers 6). mode 'mark', the owner's, writes closed: { how: 'notclaimed', why } on
   * a claim neither sent nor told (the server refuses it on a told one, contract 6.3); 'suggest', the supervisor's, writes
   * notClaimSuggest: { why } on the same claim, and its by and at are the server's. Resolves { rec, wrote }. */
  function saveNotClaim(incId, mode, why) {
    var D = db(), wrote = false;
    return Promise.all([get('claims', claimIdOf(incId)), get('incidents', incId)]).then(function (r) {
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
      return Promise.resolve(D.put('claims', rec)).then(function () { wrote = true; return rec; });
    }).then(function (rec) { return { rec: rec, wrote: wrote }; });
  }
  /* The suggestion cleared (notClaimSuggest: null): withdrawn by a supervisor, or not taken up by the owner, who then
   * goes on to Send. A claim marked or told meanwhile is answered as it stands, and nothing is written over it. */
  function clearSuggest(incId) {
    return writeClaim(incId, function (s) { return !!suggestOf(s); }, function (rec) { rec.notClaimSuggest = null; });
  }

  // "Told the insurer another way" (UI 3.1). v: { how, ref, at }; ask toldProblem first. Resolves the claim as it now is.
  function saveTold(incId, v) {
    var D = db(), u = me() || {};
    return Promise.all([get('claims', claimIdOf(incId)), get('incidents', incId)]).then(function (r) {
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
    });
  }

  var api = {
    NOTE_STORE: NOTE_STORE, QUIET_DAYS: QUIET_DAYS, DEFAULT_HOURS: DEFAULT_HOURS, FUTURE_MS: FUTURE_MS, MAX: MAX, STEPS: STEPS,
    CLOSE_HOW: CLOSE_HOW, TOLD_HOW: TOLD_HOW, STOP_CODES: STOP_CODES,
    // Ids, keys, days and amounts.
    claimIdOf: claimIdOf, policyKey: policyKey, isAddress: isAddress, dayMs: dayMs, ymd: ymd, hhmm: hhmm, fromBoxes: fromBoxes,
    paperDay: paperDay, dayStr: dayStr, today: today, rupeesOf: rupeesOf, ccList: ccList,
    // The records a claim is read beside.
    paperInForce: paperInForce, incidentPhotos: incidentPhotos, licenceOf: licenceOf, insurersOf: insurersOf,
    insurerFor: insurerFor, policiesOf: policiesOf, userName: userName, suggesterName: suggesterName,
    // Where a claim stands.
    stateOf: stateOf, isTold: isTold, isOpen: isOpen, isClosed: isClosed, suggestOf: suggestOf, windowHours: windowHours,
    hours: hours, resolve: resolve, stepOf: stepOf, stepFilled: stepFilled, stageOf: stageOf, stageInfo: stageInfo,
    amountsOf: amountsOf, noteAt: noteAt, notesOf: notesOf, lastWritten: lastWritten, repairSoFar: repairSoFar,
    closerName: closerName, closerAt: closerAt, rowState: rowState,
    // Old claims (brought in from the tracker): ids, Drive links, the file, the preview, and when one counts as picked up.
    OLD_PREFIX: OLD_PREFIX, DRIVE_ID: DRIVE_ID, isOld: isOld, oldIdOf: oldIdOf, driveIdOk: driveIdOk, driveIdFrom: driveIdFrom,
    driveIdOf: driveIdFrom, driveLink: driveLink, openStage: openStage, claimNoKey: claimNoKey, oldRead: oldRead, oldIn: oldIn,
    oldJudge: oldJudge, oldPlan: oldPlan, pickedUp: pickedUp, oldToldKnown: oldToldKnown, lookAgainOf: lookAgainOf,
    // Lists for Attention and Claims.
    attentionItems: attentionItems, quietItems: quietItems, suggestItems: suggestItems,
    // The mail: what is in it, what stops it, what its button says.
    policyOn: policyOn, documentOf: documentOf, attachmentsFor: attachmentsFor, stoppersFor: stoppersFor, fieldsOf: fieldsOf, paperOf: paperOf, docOf: docOf,
    insurerOf: insurerOf,
    stoppersOf: stoppersOf, whyNot: whyNot, expiredOf: expiredOf, sendState: sendState, serverBehind: serverBehind, draftOf: draftOf,
    // What cannot be saved, and why.
    insurerProblem: insurerProblem, stepProblem: stepProblem, toldProblem: toldProblem, formStart: formStart, mayReopen: mayReopen,
    // What the sheet loads.
    load: load, sinceRows: sinceRows, uploadingOf: uploadingOf, busOf: busOf,
    // The writes.
    keepDraft: keepDraft, queuePhoto: queuePhoto, saveClaimNo: saveClaimNo, saveStep: saveStep, closeClaim: closeClaim,
    reopenClaim: reopenClaim, noteIdFor: noteIdFor, addNote: addNote, saveNotClaim: saveNotClaim, clearSuggest: clearSuggest,
    saveTold: saveTold, writeGarage: writeGarage, linkPolicy: linkPolicy, mintInsurerId: mintInsurerId, insurerRecord: insurerRecord,
    saveInsurer: saveInsurer, removeInsurer: removeInsurer,
    // The page's own state, as every rule here reads it.
    me: me, can: can, offline: offline, now: now, get: get, all: all, kick: kick,
    _reset: function () { noteIds = {}; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ClaimRules = api;
  // globalThis: Saathi Next's suites require() this file and put DB and Sync on node's global.
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
