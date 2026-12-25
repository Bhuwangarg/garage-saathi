/* Which pulled records win over the copy already on the device.
 *
 * This was a loop inside sync.js's pullPage(), and it did two awaited IndexedDB
 * operations per record: a get to compare timestamps, then a put. At 600 records
 * a page that is 1,200 serialised transactions, and a fleet-sized first sync is
 * 135 pages -- measured at 277ms per page against 54ms for the same work done as
 * one transaction, so about 37 seconds of pure IndexedDB before any data appears,
 * on a fast machine. On the office PCs and the drivers' phones, minutes.
 *
 * Batching that needs the decision separated from the IO, so it lives here, pure:
 * no IndexedDB, no network, and no clock beyond the `now` it is handed. Everything
 * it decides is from its arguments, which is also what makes it testable -- the
 * rules below were each written for a failure somebody actually hit, and a faster
 * sync that loses one record is worse than a slow one.
 */
(function (root) {
  'use strict';

  /* How far ahead of us a local timestamp may be before we stop believing it.
   * A device with a wrong clock -- or a forged write pulled before the server
   * started clamping timestamps -- would otherwise outrank every later correction
   * for as long as that clock says so.
   *
   * The server's own allowance (sync_server.py, MAX_FUTURE_SKEW_MS), measured
   * against the server's clock: sync.js hands in its corrected `now`. It was a
   * day (server bug D3, 17 Dec 2026), so a PC three hours fast kept its own
   * stamp, which the server had already clamped, and read every later edit by
   * somebody else as older than its copy. A stamp the server would not have
   * stored is read as no stamp at all -- the server's copy lands, and
   * keepPending puts this device's unsent fields back on top. Capping it at
   * now + 5 minutes instead would still outrank every edit the server holds,
   * for as long as the clock stayed fast: the same bug. */
  const FUTURE_MS = 5 * 60 * 1000;

  const sameVal = function (a, b) {
    return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  };

  /* WHAT OF A GATE CHECK MAY GO BACK ON TOP OF A NEWER COPY OF IT (contract 4.7, the amendment of 22 Dec 2026). One
   * helper for the two places that put a pending change back, the pull (decidePage) and the re-apply after a stale
   * refusal (v2/sync.js reapplyStale), so the two cannot drift.
   *
   * Any other field a device changes says the same on a newer copy. A gate check's `status` and `decision` are steps,
   * and a step answers the check as it stood when it was taken. What identifies that check is its sending: `sentAt`, which
   * the server stamps each time the person at the bus sends it, its items unable to change between one and the next. So
   * a step goes back only on a copy still where this device's change started, at the same status and the same sentAt.
   * Put back on one sent again since, an approval given when only the AC had failed landed on a worn tyre nobody in
   * the office had seen, and the server could not tell, the base having moved with it. Put back on one the office had
   * answered, it told the person at the bus "waiting" for a bus that could go.
   *
   * `moved`: a copy that is not there any more is written whatever the two stamps say. The office decides at 10:01 on
   * the copy from before the 10:00 sending, so its own stamp is the later one; skipped for that, the new sending never
   * came again, the cursor being past it, and the phone said "approved" for good for a check the server held as
   * waiting. A pull carries the server's row as it stands, so this never brings back an older one.
   *
   * A GO OR A HOLD LEFT OUT is told to its author (`refused`, the reason, which the screens match word for word) unless
   * it stands (`landed`). It stands when the arriving copy carries that decision by that person, given on the sending
   * they saw or a later one: it reached the server and the answer was lost, or they gave it from another device too.
   * It may be a past one by now, the check sent again or decided by somebody else after it. Nobody may read "not
   * accepted" about it. Somebody else's answer in its place is the other case: theirs did not count, and they are
   * told, whether or not anything is left for them to decide. `at` keeps a hold the same person gave an earlier sending
   * in the same words from passing for this one. Neither, where the row here holds a decision as the server stamped it:
   * that is the server's copy, written by a page cut off before it could move the base, and nothing of this device's
   * is left on it to speak of.
   *
   * `done`: with the steps left out, the copy holds this device's value of everything it changed, so there is nothing
   * more to send, and the key leaves the list with the write. Sent all the same, it would name nothing, and once the
   * check had moved on again the gate check's rules would refuse it ("only a check waiting for the office can be
   * approved or held"): a decision that stands, told as not accepted after all.
   *
   * `base` is what the change started from (DB.touchedMany). With no status in it and none among the changed names, it
   * is an earlier build's snapshot, which holds the items alone, and nothing here applies. With the status among them
   * it is a check made on this device: that starts open, here and on the server.
   *
   * Returns { names: the fields to put back, left: the ones not, moved, refused, landed, done }. */
  const GATE_STEPS = ['status', 'decision'];
  const GATE_MOVED = 'this check changed after you decided: look at it again, then decide';

  /* A JOB SENT BACK SINCE (contract 4.4, `jobcards`; _times_back in sync_server.py). A start, a finish, a closing and a sign-off are
   * each of one repair, and how often a copy says the job was sent back says of which. On one sent back more often than
   * the copy here none of them goes back, nor a sending back of the closing before. A closing that waited here for its
   * photos was put on the job that had been sent back meanwhile, count and all, so the server took it for the closing of a
   * repair nobody had done. Nobody is told in words: the job says who sent it back, when and why. */
  const JOB_STEPS = ['status', 'closedAt', 'closedBy', 'verifiedAt', 'verifiedBy', 'startAt', 'completeAt', 'outAt', 'reworks', 'reworkCount'];
  const timesBack = function (card) { return Math.max(Number(card.reworkCount) || 0, Array.isArray(card.reworks) ? card.reworks.length : 0); };

  function gateSteps(store, copy, local, names, base, who) {
    const all = Array.isArray(names) ? names : [];
    const out = { names: all, left: [], moved: false, refused: '', landed: false, done: false };
    if (store === 'jobcards' && copy && local && timesBack(copy) > timesBack(local)) {
      out.moved = true;
      out.left = JOB_STEPS;
      out.names = all.filter(function (f) { return JOB_STEPS.indexOf(f) < 0; });
      out.done = !out.names.some(function (f) { return !sameVal(local[f], copy[f]); });
      return out;
    }
    if (store !== 'gatechecks' || !copy || !local || !base) return out;
    if (base.status === undefined && all.indexOf('status') < 0) return out;
    const from = base.status === undefined ? 'open' : base.status;
    if (sameVal(copy.status, from) && sameVal(copy.sentAt, base.sentAt)) return out;
    out.moved = true;
    out.names = all.filter(function (f) { return GATE_STEPS.indexOf(f) < 0; });
    out.left = GATE_STEPS;
    const verdict = local.status === 'approved' ? 'go' : local.status === 'held' ? 'hold' : '';
    const mine = local.decision || {};
    const made = [copy.decision].concat(copy.pastDecisions).filter(Boolean);
    // A go or a hold among what was left out, and not one the server stamped.
    if (verdict && out.names.length < all.length && !made.some(function (d) { return sameVal(d, mine); })) {
      out.landed = made.some(function (d) {
        return d.by === who && d.verdict === verdict && d.reason === mine.reason && (d.at || 0) >= (base.sentAt || 0);
      });
      if (!out.landed) out.refused = GATE_MOVED;
    }
    out.done = !out.refused && out.names.every(function (f) { return sameVal(local[f], copy[f]); });
    return out;
  }

  /* WHAT OF A PENDING CHANGE IS STILL OURS ON AN ARRIVING COPY (contract 4.7, "Sent again", 22 Dec 2026). A push whose
   * answer was lost may have been taken, and the copy that comes says so: `heard`, { page: number }, the last sending of
   * each page of this person's that it holds (null when the server cannot say; then every name stays). A field whose
   * value here was in one of them has reached the server: what the copy holds there came after it, and is taken. A
   * field back at the value its change started from is ours only if the server took another value from us in between.
   * `names` is every field changed or once sent, `base._sent` what is known of the sendings (v2/db.js touchedMany). */
  function sentOf(base, f) {
    const sent = base && base._sent;
    return sent && Object.prototype.hasOwnProperty.call(sent, f) ? sent[f] : null;
  }
  function took(heard, sending) { return !!heard && !!sending && (heard[sending[0]] || 0) >= sending[1]; }
  function stillOurs(names, base, heard) {
    if (!heard || !Array.isArray(names)) return names;
    return names.filter(function (f) {
      const s = sentOf(base, f);
      return !s || (!took(heard, s.w) && (!s.back || took(heard, s.a)));
    });
  }

  /* records: the page, already validated (store known, data an object, key matching).
   * locals:  { "store|id": row|null } for exactly those records, read in bulk.
   * opts.now:       the clock, injected so this is testable.
   * opts.again:     the page is one of the table read again: see where it is used.
   * opts.inOutbox:  (key) => boolean, whether we still owe the server that record.
   * opts.touched:   { "store|id": [field names] } for the keys we still owe, read in
   *                 bulk from DB.touched() before this runs. A map rather than a
   *                 callback because DB.touched() is async and this function is not:
   *                 the whole reason the module exists is that the decision is pure
   *                 and the IO happens once per store, not once per record.
   * opts.bases:     { "store|id": { field: value } }, the value each of those fields had
   *                 when this device started its change (DB.touchedMany's base), read
   *                 in the same bulk read. Without it a field collides whenever the
   *                 server's copy is not ours, as before. An `updatedAt` in it is the
   *                 stamp of the copy a REFUSED change started from: sync.js hands it
   *                 in for those alone, and it decides what is news (below). A `_papers`
   *                 beside the fields of a bus names the papers changed (putBack).
   * opts.sameBase:  (base, value) => boolean, whether a value is still the one in
   *                 opts.bases (DB.sameBase). The snapshot keeps a field too big to
   *                 hold as its hash and length, and only db.js can compare that.
   *                 Without it, the values' JSON, as before.
   * opts.rFields:   { store: [field names] }, the fields that may collide (DB.rFields,
   *                 contract §4.4's R fields): see keepPending. Without it every
   *                 field named may collide, as before.
   * opts.refused:   (key) => boolean, whether the server has turned that record down and its
   *                 author has not yet sent it again: insuranceSave() below is then done with.
   * opts.by:        (key) => the id of the person whose change that is. With it, what
   *                 of a gate check, or of a job, may be put back is gateSteps' to say. Without it
   *                 every named field is, as before: a sync.js that hands none in
   *                 would tell nobody of the decision left out.
   *
   * Returns { winners, merges, conflicts, refused, landed, done, left }:
   *   winners   - records to write, in page order. A record whose key is still in
   *               the outbox is written with this device's own pending fields put
   *               back on top, so the server's copy lands without the local edit
   *               being erased off the screen that is still showing it.
   *   merges    - keys whose pending edit is kept for the SERVER to reconcile. They
   *               stay in the outbox and push again; contract §4.4 merges them by
   *               the domain rule for that store.
   *   conflicts - [{ key, store, id, reason, fields }] for a residual R collision:
   *               a field this device changed is not the field the server is
   *               holding, and no domain rule decides between them. Named with a
   *               reason so it can be surfaced with a Retry -- never as a number in
   *               a toast, and never as a dialog.
   *   refused   - [{ key, store, id, reason }] for a go or a hold on a gate check
   *               that has moved on since: not put back, and its author is to be
   *               told. landed: the keys of those that stand. done: the keys with
   *               nothing left to send once their copy is written. gateSteps says
   *               which is which. All of them are winners, and in merges too; what
   *               becomes of the key instead is v2/sync.js noteSteps'.
   *   left      - { key: [field names] }, a gate check's or a job's steps that were not put
   *               back: this device's word on them is given up, so a later push
   *               names them only if they are changed again (DB.rebase).
   *
   * Why this file no longer discards a pending edit. v1 removed the key from the
   * outbox and counted a conflict, so the local change was gone and the user was
   * told only that "N record(s) updated on another device". That was survivable
   * while a stale push was silently dropped too -- both ends lost the same edit --
   * and the moment the stale push became recoverable (contract §4.3, §4.5) this
   * became THE remaining way a v2 edit vanishes, and it would have quietly undone
   * that fix.
   *
   * The division of labour is the point. The client cannot order two writes: both
   * timestamps came off device clocks, which is the clock the original bug depends
   * on (§4.0). The server can, because it issued the `rev`. So the client's only
   * job here is not to throw the edit away before the server gets a second look at
   * it, and no screen is ever asked to adjudicate a clock.
   */
  function decidePage(records, locals, opts) {
    const o = opts || {};
    const now = typeof o.now === 'number' ? o.now : Date.now();
    const inOutbox = typeof o.inOutbox === 'function' ? o.inOutbox : function () { return false; };
    const turnedDown = typeof o.refused === 'function' ? o.refused : function () { return false; };
    const touched = o.touched || {};
    const bases = o.bases || {};
    const sameBase = typeof o.sameBase === 'function' ? o.sameBase : sameVal;
    const rFields = o.rFields && typeof o.rFields === 'object' ? o.rFields : null;
    const by = typeof o.by === 'function' ? o.by : null;
    const ls = locals || {};
    const winners = [];
    const merges = [];
    const conflicts = [];
    const refused = [];
    const landed = [];
    const done = [];
    const left = {};

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const key = r.store + '|' + r.id;
      const local = ls[key] || null;

      /* A record the server has stopped redacting must overwrite the redacted copy
       * even though its timestamp has not moved: that is how a login that gains an
       * entitlement ever sees the full row. Without this the office kept the
       * stripped copy of every review it had already stored. */
      const unredact = !!(local && local._redacted && !(r.data && r.data._redacted));

      /* Under a change the server REFUSED, news is a copy newer than the one the change started from, not one newer than
       * the change: no push of it will bring the server's copy back, and the cursor does not come this way twice. A
       * mechanic taken off a card at 14:00 who wrote a note on it at 14:10 with no signal had the note refused ("you are
       * not on this job") and the copy that takes the card off him skipped as older than his note: the card stayed in
       * his My work until he let the note go (test_seam_data.js, 5b). His change stays on top of it, refused and told.
       * A change still on its way keeps the rule it had: its push is where the two copies meet. */
      const from = local && bases[key] ? bases[key].updatedAt : undefined;
      const localTs = Number.isInteger(from) ? from : local ? (local.updatedAt || 0) : 0;
      const localAt = localTs > now + FUTURE_MS ? 0 : localTs;
      const remoteTs = (r.data && r.data.updatedAt) || 0;
      const owed = inOutbox(key);
      const step = owed && by ? gateSteps(r.store, r.data, local, touched[key], bases[key], by(key)) : null;

      /* A page of the re-read (opts.again; v2/sync.js readAgainOnce): with nothing of ours on its way the server's copy is
       * right whichever is stamped later. The copy to be put right is one stamped by a clock that ran ahead. */
      if (!local || unredact || remoteTs > localAt || (o.again && !owed && remoteTs !== localTs) || (step && step.moved)) {
        if (step && step.refused) refused.push({ key: key, store: r.store, id: r.id, reason: step.refused });
        if (step && step.landed) landed.push(key);
        if (step && step.done) done.push(key);
        if (step && step.moved) left[key] = step.left;
        if (owed && !turnedDown(key) && insuranceSave(r.store, r.id, local)) {
          merges.push(key);
          winners.push(insuranceOnTop(r, local));
          continue;
        }
        winners.push(owed ? keepPending(r, local, unredact, stillOurs(step ? step.names : touched[key], bases[key], r.heard),
                                        merges, conflicts, bases[key], sameBase, rFields ? (rFields[r.store] || []) : null) : r);
      }
    }
    return { winners: winners, merges: merges, conflicts: conflicts, refused: refused, landed: landed, done: done, left: left };
  }

  /* Is this row the office's policy save: its copy of a bus, or of the garage row, with the insurance part changed
   * (insurance-tracker-owner-answers.md 2)? The office may write that part of those two records and nothing else of
   * them, and the server takes nothing else from what it sends (insurance_rules.part_write). Most of its copies come
   * `_redacted`, and of those only one Policy.save marked is a save. One that had nothing to take out is known by
   * `_insuranceSeen`, which the server puts on the office's copies alone.
   * THE ONE RULE for this, read by push() too: a `_redacted` copy goes to the server when this says so, and never else. */
  function insuranceSave(store, id, row) {
    if (!row || (store !== 'buses' && !(store === 'meta' && id === 'garage'))) return false;
    return row._redacted === true ? row._insurancePart === true : !!row._insuranceSeen;
  }

  /* The server's copy with the office's unsent insurance part on top of it: what is written while that save has still
   * to be sent. Before this the server's copy replaced the row whole, which was right while no `_redacted` copy was ever
   * pushed and lost the renewal once one was: the key stayed on the list and then sent the server its own data.
   *
   * `_insuranceSeen` stays THIS device's, as it was when the person edited. The server reads from it what they changed
   * and whether somebody else has changed that since; the arriving copy's would call an edit made blind an informed one,
   * and it would undo the other person's. With none, none is given, and the server goes by the stamp. `_redacted` stays
   * on as well: by it the server refuses this copy from a login that may write the whole record. */
  const isInsurance = function (d) { return !!d && typeof d.type === 'string' && d.type.trim().toLowerCase() === 'insurance'; };
  function insuranceOnTop(r, local) {
    const data = Object.assign({}, r.data);
    const seen = local._insuranceSeen;
    if (r.store === 'buses') {
      const docsOf = function (row) { return Array.isArray(row.docs) ? row.docs : []; };
      data.docs = docsOf(r.data).filter(function (d) { return !isInsurance(d); }).concat(docsOf(local).filter(isInsurance));
    } else {
      const mine = local.policyInsurer || {};
      data.policyInsurer = Object.assign({}, r.data.policyInsurer);
      Object.keys(mine).forEach(function (k) { if (!seen || mine[k] !== seen[k]) data.policyInsurer[k] = mine[k]; });
    }
    if (seen === undefined) delete data._insuranceSeen; else data._insuranceSeen = seen;
    if (local._redacted) data._redacted = true;
    if (data._redacted) data._insurancePart = true;
    return { store: r.store, id: r.id, rev: r.rev, data: data };
  }

  /* A BUS'S PAPERS ARE ONE FIELD AND MANY THINGS. `docs` is named among what this device changed when any one of them
   * was, and put back whole it carried this device's old copy of every other paper over somebody's newer one: a permit
   * put right at the desk went back to the wrong day on the phone that had only entered a fitness certificate, and that
   * phone's push then sent it home. So of a bus's papers only the ones changed here go back: `base._papers`, [[type,
   * number]], as v2/db.js names them (_papersNamed), which says the same beside the push. Without it the whole list goes
   * back, as every other field does. */
  const paperKey = function (type, number) { return JSON.stringify([type === undefined ? null : type, number === undefined ? null : number]); };
  const isPaper = function (d) { return !!d && typeof d === 'object' && !Array.isArray(d); };

  /* `changed` go back on the arriving list; every other paper is the arriving copy's. Where both have one paper it is the
   * server's own rule that decides, ours as the write coming in (_union_papers in sync_server.py: change the two
   * together), so what is shown here is what the next push stores.
   *
   * A paper the arriving copy does not have at all is kept, changed here or not: the server never lets one go, so one it
   * lacks has not reached it. With no `changed` this, and the counter where either copy is marked removed, is all that can
   * be said, and for the rest the arriving copy stands.
   *
   * Returns the list to write, or null when it is the arriving one as it stands. */
  const paperVer = function (d) { return Number.isInteger(d.ver) && d.ver > 0 ? d.ver : 0; };
  function unionPaper(theirs, ours) {
    const a = paperVer(theirs), b = paperVer(ours);
    const win = a > b && (theirs.removedAt || ours.removedAt) ? theirs : ours;
    return paperVer(win) === Math.max(a, b) ? win : Object.assign({}, win, { ver: Math.max(a, b) });
  }
  function papersOnTop(theirs, mine, changed) {
    const arrived = Array.isArray(theirs) ? theirs : [];
    const known = new Set((Array.isArray(changed) ? changed : []).map(function (c) { return paperKey(c[0], c[1]); }));
    const here = new Map();
    (Array.isArray(mine) ? mine : []).forEach(function (d) {
      if (!isPaper(d)) return;
      const k = paperKey(d.type, d.number);
      if (here.has(k)) here.get(k).push(d); else here.set(k, [d]);
    });
    const out = [], met = new Set(), answered = new Set();
    arrived.forEach(function (d) {
      if (!isPaper(d)) { out.push(d); return; }
      const k = paperKey(d.type, d.number), ours = here.get(k) || [];
      met.add(k);
      if (answered.has(k)) return;                     // listed twice there, and ours has taken the place of both
      const put = known.has(k) ? ours
        : ours.filter(function (p) { return paperVer(p) > paperVer(d) && (p.removedAt || d.removedAt); }).slice(0, 1);
      if (!put.length) { out.push(d); return; }
      put.forEach(function (p) { out.push(unionPaper(d, p)); });
      answered.add(k);
    });
    here.forEach(function (ours, k) { if (!met.has(k)) ours.forEach(function (p) { out.push(p); }); });
    return sameVal(out, arrived) ? null : out;
  }
  /* The same for a crew member, whose papers are a map by kind with one of each, and none is ever taken off: `changed` and
   * what has not reached the server go back, every other paper is the arriving copy's. */
  function crewPapers(theirs, mine, changed) {
    const out = Object.assign({}, theirs), known = new Set(changed.map(function (c) { return c[0]; }));
    Object.keys(mine || {}).forEach(function (kind) { if (known.has(kind) || !out[kind]) out[kind] = mine[kind]; });
    return out;
  }
  /* papersOnTop for one record: null for every store but `buses`, for a deleted bus on either side, and for a copy with
   * fields missing or one of the office's (`_insuranceSeen`), whose papers are insuranceOnTop's alone. */
  function papersKept(store, arrived, local, changed) {
    if (store !== 'buses' || !arrived || !local || arrived._deleted || local._deleted || local._redacted || local._insuranceSeen) return null;
    return papersOnTop(arrived.docs, local.docs, changed);
  }

  /* ONE FIELD OF THIS DEVICE'S, PUT BACK ON `data`, a copy of the server's `copy`: its value here, gone where this device
   * took it off, and of the papers of a bus or a crew member only the ones it changed. The two places that put a waiting change back both do it
   * through this, the pull (keepPending) and the re-apply after a stale refusal (v2/sync.js), so they cannot drift. */
  function putBack(store, data, copy, local, f, base) {
    const changed = f === 'docs' && base ? base._papers : null;
    if (store === 'drivers' && Array.isArray(changed)) data.docs = crewPapers(copy.docs, local.docs, changed);
    else if (Array.isArray(changed) || (store === 'buses' && f === 'docs' && local._insuranceSeen)) {
      const kept = papersKept(store, copy, local, changed);
      if (kept) data.docs = kept;
    } else if (local[f] === undefined) delete data[f];
    else data[f] = local[f];
  }

  /* The remote record to write for a key we still owe the server, and which bucket
   * that key belongs in. Returns a record; pushes the key into `merges` or an entry
   * into `conflicts`. Never mutates what it is handed -- sync.js writes these same
   * objects and also computes the cursor from them.
   *
   * `fields` is what DB.touchedMany() named: every top-level field this device
   * altered, measured against the whole copy its change started from (v2/db.js),
   * less a gate check's steps where the check has moved on, and a job's where it was sent back since (gateSteps).
   * Every one is put back on top of the server's copy, whatever kind of field it
   * is, because the key kept here pushes the row as it then stands, naming those
   * same fields: one left at the server's value would go back to the server as
   * this device's change, and its own change would be gone. That is how labour
   * hours saved offline were lost when only R fields were named (D2, third
   * revision, 19 Dec 2026): the pull wrote the server's hours over them and the
   * push sent the server's hours home.
   *
   * Only `rFields` (opts.rFields: contract §4.4's R fields) may collide. Every
   * other field has a domain rule the server applies to the push -- the larger of
   * two labour hours, the union of two lists of part requests -- so two authors of
   * one is not a thing to tell a person. The price of putting it back is that this
   * device shows its own value of it, not the other author's, until its push lands
   * and the merged copy comes back: one push, or as long as a push is held (a close
   * waiting for its photos, v2/sync.js).
   */
  function keepPending(r, local, unredact, fields, merges, conflicts, base, sameBase, rOnly) {
    /* Nothing of ours to name: either the store keeps no snapshot at all -- the
     * ordinary case -- or none was recorded, or an earlier build's was too large to
     * hold. All are the same answer here, and it is the same answer sync.js gives
     * on a stale refusal: do not guess which field was whose. Keep the key, write
     * the server's copy, and let the next push have the second look. If the server
     * refuses that push as stale and there is still nothing to name, sync.js
     * surfaces it with a reason and a Retry, which is where an unnameable
     * collision belongs.
     *
     * v2/db.js keeps a snapshot only for the stores that say what they changed
     * (contract §4.7). A pending edit of any other, a part's count, written over here
     * pushed the server's own data back, so v2/sync.js hands this no copy of such a
     * record while a change of it waits: the two meet at the push (meetsAtPush there). */
    const names = Array.isArray(fields) ? fields : [];
    /* An unredaction is not an edit of ours and the local copy is strictly less
     * information, so putting its fields back would write a stripped value over a
     * full one -- and a `_redacted` copy is never written back. */
    if (!names.length || unredact || !local || local._redacted) {
      merges.push(r.store + '|' + r.id);
      return r;
    }

    const data = {};
    for (const k in r.data) if (Object.prototype.hasOwnProperty.call(r.data, k)) data[k] = r.data[k];
    const collided = [];
    const known = !!base && typeof base === 'object';
    for (let i = 0; i < names.length; i++) {
      const f = names[i];
      /* An R field we changed collides only when the server's copy of it is neither our
       * value nor the value we started from: then the other device set it to something
       * else, there is one field and two authors, and §4.4 gives no domain rule that
       * decides an R field -- the residual the contract says must be surfaced rather
       * than resolved. When the server's copy is still the value we started from, the
       * other device carried it forward untouched: our change simply has not reached
       * the server yet, which is what a close held while its photos wait looks like
       * (round 3, returned a fourth time: "stale-conflict (status)" was said for a card
       * whose close had not been sent, when the owner asked for a part on it). Our value
       * is put back on top either way. Without a base, as before: not ours collides. Nor when the server has had a
       * value of ours for it since (stillOurs): what it holds is that one, high where we now say normal again, and
       * nobody else's -- or somebody's who saw it. */
      const s = sentOf(base, f);
      const mayCollide = (!rOnly || rOnly.indexOf(f) >= 0) && !(s && took(r.heard, s.a));
      if (mayCollide && !sameVal(local[f], r.data[f]) && !(known && sameBase(base[f], r.data[f]))) collided.push(f);
      putBack(r.store, data, r.data, local, f, base);
    }

    if (collided.length) {
      conflicts.push({ key: r.store + '|' + r.id, store: r.store, id: r.id,
                       reason: 'stale-conflict', fields: collided });
    } else {
      merges.push(r.store + '|' + r.id);
    }
    return { store: r.store, id: r.id, rev: r.rev, data: data };
  }

  /* The page's records grouped by store, so each store's reads and writes can be
   * one transaction each. Order inside a store is preserved, because two records
   * for the same id in one page must still be applied oldest-rev first. */
  function byStore(records) {
    const out = {};
    for (let i = 0; i < records.length; i++) {
      const s = records[i].store;
      (out[s] || (out[s] = [])).push(records[i]);
    }
    return out;
  }

  /* Which drains one pull should run, from where the two cursors are standing.
   *
   * Pure because getting it wrong is expensive in both directions, and both have
   * already happened. Running the deferred drain every tick costs a second request
   * every four seconds on every device, for ever, to fetch nothing -- shipped once
   * and caught by watching production. Not running it when the deferred cursor is
   * behind loses those records permanently, because the main cursor has already
   * moved past them and will never ask again.
   *
   * Returns a list of drains in the order they must run:
   *   'defer'  - everything EXCEPT the deferred stores, on the main cursor
   *   'only'   - nothing BUT the deferred stores, on their own cursor
   *   'plain'  - everything, on the main cursor, carrying both forward
   */
  function drainPlan(lastRev, lastRevDeferred) {
    const main = lastRev || 0;
    const dfr = lastRevDeferred || 0;
    /* Nothing yet. Fetch what the FIRST SCREEN needs before anything else.
     *
     * A first sync walks the table in rev order, so the few hundred rows the home
     * actually draws -- buses, crew, open jobs, parts, challans -- are scattered
     * through tens of thousands of log rows and arrive whenever their rev comes
     * up. That is why the app could be "loaded" and still show empty figures for
     * a minute: the screens were waiting on records that had no reason to be last.
     *
     * 'first' asks for those stores alone, on their own cursor. It is a few pages
     * (the owner's 7 at fleet size, a mechanic's 2), so the home fills long before
     * the drain does, and the full drain behind it re-sends those same records --
     * bandwidth and a second read of each, not a second write, because
     * decidePage() sees they are not newer and skips them. Paying that twice on
     * one sync is worth a home screen that is right early: without this pass the
     * owner's first-screen stores were complete at 24.3 s, with it at 12.7 s (the
     * sweep's speed audit, 17 Dec 2026), and less since FIRST_STORES lost its two
     * history stores (below).
     */
    if (!main) return ['first', 'defer', 'only'];
    // An interrupted first sync. Finish the deferred stores on their own cursor
    // before anything else, then carry on normally.
    if (dfr < main) return ['only', 'plain'];
    // Caught up: one drain, one request.
    return ['plain'];
  }

  /* Has this device got everything the server had, and if not, by how much?
   *
   * The server has returned tableMax on every pull since paging was added and
   * nothing ever read it, so the app could not tell "this is the total" from
   * "this is the total so far" -- and drew both the same way. Pure, because the
   * two edges below are each a way of lying to somebody about their own figures.
   */
  function replicaState(lastRev, tableMax, skipCount) {
    var lr = lastRev || 0, tm = tableMax || 0, sk = skipCount || 0;
    return {
      // Zero when caught up AND when nothing is known yet. An unknown must not be
      // announced as a shortfall, or a brand-new or offline device wears the
      // warning permanently and it stops meaning anything.
      behind: tm > lr ? tm - lr : 0,
      // tableMax 0 means no pull has ever come back: the honest answer is "we do
      // not know", which must read as NOT complete -- otherwise a fresh device
      // declares a complete replica while holding only the bundled seed. A record
      // that would not store counts against it too, because the cursor is held
      // behind it and the replica really is short.
      complete: tm > 0 && lr >= tm && sk === 0,
    };
  }

  /* The stores a first screen draws from. Deliberately short: everything else can
   * arrive behind it, and a list that grows to cover every screen is the same as
   * no list at all.
   *
   * `gatechecks`, `driverreports` and `crewnotes` were missing, and the two safety
   * stores are the whole reason the Attention screen exists: a departure check
   * waiting on a hold decision and a "something is wrong with my bus" report are
   * its top band. Behind the full drain they arrived whenever their rev came up,
   * so a re-synced phone showed an empty Attention screen while the records that
   * belong at the top of it were somewhere in the log rows. `crewnotes` is the
   * same position for a driver, whose entire app is Me.
   *
   * `dutylog` is deliberately NOT here even though it was missing too. It is
   * append-only with a 365-day window and its only consumer is the historical
   * "who was on bus X on date Y" lookup, which nobody asks on arrival; adding it
   * would slow the first screen to serve a query that is not a first-screen
   * question. REV-FLOW F2 reads its absence here as part of the Duty board's
   * permanent skeleton; that screen's own mount-time read is the fix for it, and
   * this paragraph's reasoning is unchanged by it.
   *
   * ONE NAME WAS ADDED FOR REV-FLOW F3, and the other four were measured and
   * left out. THIS LIST IS A SERVER PULL ORDER, NOT A CACHE READ, which is the
   * distinction the review's "FIRST_STORES growing by the handful that Today
   * and Money need" runs past: what Today and Money were missing is an
   * in-memory copy of rows that were already ON DISK, and that is fixed by each
   * screen reading its own stores when the frame mounts it. All this list
   * changes is how soon the SERVER sends them on a device's first sync.
   *
   *   nightlist   IN. The supervisor's "Going out tonight" and the crew
   *               manager's two tiles are the first thing those two roles see,
   *               and it is the narrowing that lets both counts reach zero —
   *               without it there is no denominator and the block has no
   *               shape at all (`duty.js`'s header; [E] ba274f6). One record
   *               per night, so it is the cheapest row in the schema.
   *
   *   ledger      OUT, and this is the measured one. `scripts/measure-pull.py
   *               --quick --reps 3` on the 80,700-row fixture, this machine:
   *               the owner's first-screen pass is 174.9 ms / 5,775 work / 10
   *               requests as the list stands, 180.1 ms / 10 requests with
   *               `nightlist` added, and 269.6 ms / 8,380 work / 13 requests
   *               with `ledger` as well — +90 ms and THREE more round trips in
   *               front of the first paint, taking the pass from 0.9x to 1.4x
   *               `03 §8`'s recorded 195 ms. It is the parts trail and it is
   *               the size of one.
   *   trips       OUT (+18 ms), `def` OUT (no rows in the fixture, so its cost
   *   def         is unmeasured rather than zero), `purchases` OUT (+12 ms).
   *   purchases   None of the three costs a request, so any of them could go in
   *               on a different judgement. They are out because what they feed
   *               is an AGGREGATE — the owner's repair cost and his owed-to-
   *               suppliers figure — and §1.8 already has the right answer for
   *               an aggregate on a device that has not finished filling: it is
   *               not drawn, the figure reads `— No data`, and the replica says
   *               it is short. A number that is late and says so is the rule
   *               here; a first paint three round trips further away is not.
   *
   * So the read side is where F3 is fixed and this is one name. `dutylog` and
   * `gpsevents` stay out for the reasons above and beside them.
   *
   * One cost that is not obvious and is not ours to fix: `gatechecks` has no
   * server send window at all -- stored forever, and absent from HISTORY_DAYS --
   * so this pass now pulls every gate check ever recorded, each with a selfie and
   * up to three item photos, when the only ones Attention needs are `awaiting`.
   * The pull page is byte-governed (2.5 MB, trimmed on a rev boundary), so the
   * failure mode is an extra page or two rather than a hang. A
   * GATECHECKS_HISTORY_DAYS send window would be strictly better; that is
   * retention policy and therefore the owner's call, so it sits in contract §9(g)
   * rather than here. v1 has the identical gap and v1's copy of this file is not
   * changed -- that too goes to the owner.
   *
   * TWO NAMES WERE TAKEN OUT for the sweep's speed audit (cause #3, 17 Dec 2026).
   * On the owner's first sync at fleet size this pass was 11 pages and 20,193
   * records, every one of them sent again by the full drain behind it, and 7,000
   * were two history stores no first screen draws:
   *
   *   rbreviews   OUT (4,000). Nothing in Saathi Next reads it -- its Reviews tab
   *               asks the server -- and v2's Reviews and Today read it when they
   *               mount, from whatever the drain has brought.
   *   stockmoves  OUT (3,000). It only ever explains a shortfall in the newest
   *               count in `audits`, which this pass has never carried, so the
   *               stock rows of the Inbox (and v2's Attention) were never drawn
   *               from it. Behind the pass the two arrive in rev order, a count
   *               before the move that explains it, so on a first sync that
   *               shortfall can show for the pages in between: the window every
   *               store outside this list already has.
   *   attendance  KEPT, though for the owner and the supervisor it is the biggest
   *               store here (6,000) and neither home draws it. Everyone else is
   *               sent only their own rows, and My work and Me draw from them
   *               whether the person has checked in; without it Me offers Check
   *               in for the whole drain. A pass that differs by role is what
   *               would spare the two managers, and it is a bigger change.
   *
   * Measured on the audit's fixture, two runs each: the owner's pass 7 pages and
   * 13,193 records, done 7.9-8.0 s after the PIN instead of 12.3-13.4 s, and the
   * whole first sync 4-8 s sooner; the storekeeper's 4 pages, done 4.5-4.7 s
   * instead of 6.0-6.1 s. */
  const FIRST_STORES = ['meta', 'users', 'buses', 'parts', 'jobcards', 'drivers',
                        'challans', 'fuel', 'incidents', 'routes',
                        'vendors', 'components', 'attendance', 'breakdowns',
                        'gatechecks', 'driverreports', 'crewnotes', 'nightlist'];

  const api = { decidePage: decidePage, gateSteps: gateSteps, insuranceSave: insuranceSave, papersKept: papersKept,
                putBack: putBack, byStore: byStore, drainPlan: drainPlan,
                FIRST_STORES: FIRST_STORES,
                replicaState: replicaState, FUTURE_MS: FUTURE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PullApply = api;
})(typeof window !== 'undefined' ? window : this);
