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
   * for as long as that clock says so. */
  const FUTURE_MS = 86400000;   // 24h

  const sameVal = function (a, b) {
    return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  };

  /* records: the page, already validated (store known, data an object, key matching).
   * locals:  { "store|id": row|null } for exactly those records, read in bulk.
   * opts.now:       the clock, injected so this is testable.
   * opts.inOutbox:  (key) => boolean, whether we still owe the server that record.
   * opts.touched:   { "store|id": [field names] } for the keys we still owe, read in
   *                 bulk from DB.touched() before this runs. A map rather than a
   *                 callback because DB.touched() is async and this function is not:
   *                 the whole reason the module exists is that the decision is pure
   *                 and the IO happens once per store, not once per record.
   * opts.bases:     { "store|id": { field: value } }, the value each of those fields had
   *                 when this device started its change (DB.touchedMany's base), read
   *                 in the same bulk read. Without it a field collides whenever the
   *                 server's copy is not ours, as before.
   * opts.papers:    { "store|id": [[type, number]] }, the papers of a bus this device has changed since its change
   *                 began (DB.touchedMany again, from its own note of the papers). Without an entry: papersOnTop.
   * opts.refused:   (key) => boolean, whether the server has turned that record down and its
   *                 author has not yet sent it again: insuranceSave() below is then done with.
   *
   * Returns { winners, merges, conflicts }:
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
    const refused = typeof o.refused === 'function' ? o.refused : function () { return false; };
    const touched = o.touched || {};
    const bases = o.bases || {};
    const papers = o.papers || {};
    const ls = locals || {};
    const winners = [];
    const merges = [];
    const conflicts = [];

    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const key = r.store + '|' + r.id;
      const local = ls[key] || null;

      /* A record the server has stopped redacting must overwrite the redacted copy
       * even though its timestamp has not moved: that is how a login that gains an
       * entitlement ever sees the full row. Without this the office kept the
       * stripped copy of every review it had already stored. */
      const unredact = !!(local && local._redacted && !(r.data && r.data._redacted));

      const localTs = local ? (local.updatedAt || 0) : 0;
      const localAt = localTs > now + FUTURE_MS ? 0 : localTs;
      const remoteTs = (r.data && r.data.updatedAt) || 0;

      if (!local || unredact || remoteTs > localAt) {
        if (inOutbox(key) && !refused(key) && insuranceSave(r.store, r.id, local)) {
          merges.push(key);
          winners.push(insuranceOnTop(r, local));
        } else {
          winners.push(inOutbox(key) ? keepPending(r, local, unredact, touched[key], merges, conflicts, bases[key], papers[key]) : r);
        }
      }
    }
    return { winners: winners, merges: merges, conflicts: conflicts };
  }

  /* Is this row the office's policy save: its copy of a bus, or of the garage row, with the insurance part changed
   * (insurance-tracker-owner-answers.md 2)? The office may write that part of those two records and nothing else of
   * them, and the server takes nothing else from what it sends (insurance_rules.part_write). Most of its copies come
   * `_redacted`, and of those only one Policy.save marked is a save. One that had nothing to take out is known by
   * `_insuranceSeen`, which the server puts on the office's copies alone: its docs are no more in DB.touched()'s list
   * than a redacted one's, so keepPending would lose it the same way.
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
  function insuranceOnTop(r, local) {
    const data = Object.assign({}, r.data);
    const seen = local._insuranceSeen;
    if (r.store === 'buses') {
      const isIns = function (d) { return !!d && typeof d.type === 'string' && d.type.trim().toLowerCase() === 'insurance'; };
      const docsOf = function (row) { return Array.isArray(row.docs) ? row.docs : []; };
      data.docs = docsOf(r.data).filter(function (d) { return !isIns(d); }).concat(docsOf(local).filter(isIns));
    } else {
      const mine = local.policyInsurer || {};
      data.policyInsurer = Object.assign({}, r.data.policyInsurer);
      for (const k of Object.keys(mine)) if (!seen || mine[k] !== seen[k]) data.policyInsurer[k] = mine[k];
    }
    if (seen === undefined) delete data._insuranceSeen; else data._insuranceSeen = seen;
    if (local._redacted) data._redacted = true;
    if (data._redacted) data._insurancePart = true;
    return { store: r.store, id: r.id, rev: r.rev, data: data };
  }

  /* A BUS'S PAPERS WHEN THE SERVER'S COPY LANDS ON A CHANGE NOT SENT YET. `docs` is merged on the server and is never an
   * R field, so touched() never names it, and the arriving copy used to replace it whole: a renewal entered with no
   * signal was gone after the next pull, the key then sent the server its own papers back, and nobody was told.
   *
   * `changed` is the papers THIS device changed, added or marked removed ([[type, number]], see opts.papers). Those go
   * back; every other paper is the arriving copy's, so an odometer typed here never puts an old paper over somebody's
   * newer one. Where both have one paper it is the server's own rule that decides, ours as the write coming in
   * (_union_papers in sync_server.py: change the two together), so what is shown here is what the next push stores.
   *
   * A paper the arriving copy does not have at all is kept, changed here or not: the server never lets one go, so one it
   * lacks has not reached it. With no `changed` (a bus waiting since before that note was kept) this, and the counter
   * where either copy is marked removed, is all that can be said, and for the rest the arriving copy stands.
   *
   * Returns the list to write, or null when it is the arriving one as it stands. */
  const isPaper = function (d) { return !!d && typeof d === 'object'; };
  const paperKey = function (type, number) { return JSON.stringify([type === undefined ? null : type, number === undefined ? null : number]); };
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
    for (const d of Array.isArray(mine) ? mine : []) {
      if (!isPaper(d)) continue;
      const k = paperKey(d.type, d.number);
      if (here.has(k)) here.get(k).push(d); else here.set(k, [d]);
    }
    const out = [], met = new Set(), answered = new Set();
    for (const d of arrived) {
      if (!isPaper(d)) { out.push(d); continue; }
      const k = paperKey(d.type, d.number), ours = here.get(k) || [];
      met.add(k);
      if (answered.has(k)) continue;                   // listed twice there, and ours has taken the place of both
      const put = known.has(k) ? ours
        : ours.filter(function (p) { return paperVer(p) > paperVer(d) && (p.removedAt || d.removedAt); }).slice(0, 1);
      if (!put.length) { out.push(d); continue; }
      put.forEach(function (p) { out.push(unionPaper(d, p)); });
      answered.add(k);
    }
    here.forEach(function (ours, k) { if (!met.has(k)) ours.forEach(function (p) { out.push(p); }); });
    return sameVal(out, arrived) ? null : out;
  }
  /* papersOnTop for one record: null for every store but `buses`, for a deleted bus on either side, and for a copy with
   * fields missing or one of the office's (`_insuranceSeen`), whose papers are insuranceOnTop's alone. Read by the stale
   * re-apply too (v2/sync.js), the other place where the server's copy is written over a change still waiting. */
  function papersKept(store, arrived, local, changed) {
    if (store !== 'buses' || !arrived || !local || arrived._deleted || local._deleted || local._redacted || local._insuranceSeen) return null;
    return papersOnTop(arrived.docs, local.docs, changed);
  }

  /* The remote record to write for a key we still owe the server, and which bucket
   * that key belongs in. Returns a record; pushes the key into `merges` or an entry
   * into `conflicts`. Never mutates what it is handed -- sync.js writes these same
   * objects and also computes the cursor from them.
   *
   * `fields` is what DB.touched() named: the top-level fields this device altered,
   * measured against the base recorded when the edit was made. Only contract §4.4's
   * **R** fields are ever recorded, because every F store is merged on the server
   * and never reaches a collision at all. `changed` is the one other thing that is:
   * a bus's papers (papersOnTop, above), which never collide.
   */
  function keepPending(r, local, unredact, fields, merges, conflicts, base, changed) {
    /* Nothing of ours to name: either the store has no R fields at all -- the
     * ordinary case -- or the base was never recorded or was too large to hold.
     * Both are the same answer here, and it is the same answer sync.js gives on a
     * stale refusal: do not guess which field was whose. Keep the key, write the
     * server's copy, and let the next push have the second look. If the server
     * refuses that push as stale and there is still nothing to name, sync.js
     * surfaces it with a reason and a Retry, which is where an unnameable
     * collision belongs.
     *
     * Say what this does NOT fix, because it looks fixed. DB.touched() records a
     * base only for contract §4.4's R stores -- correct for the push path it was
     * built for, where every F store is merged on the server and never refused.
     * Pull-apply is a different path and an F store does reach it: a pending
     * `routes` or `meta` edit that has not been pushed yet is overwritten by the
     * arriving copy, and the key kept here then pushes the server's own data back.
     * So is every F field of an R store. A bus's papers were the one of those that
     * cost somebody a renewal, and they have their own note now (`changed`); a
     * bus's photos and service readings, and the rest, are still as said here. */
    const names = Array.isArray(fields) ? fields : [];
    const papers = papersKept(r.store, r.data, local, changed);
    /* An unredaction is not an edit of ours and the local copy is strictly less
     * information, so putting its fields back would write a stripped value over a
     * full one -- and a `_redacted` copy is never written back. */
    if ((!names.length && !papers) || unredact || !local || local._redacted) {
      merges.push(r.store + '|' + r.id);
      return r;
    }

    const data = {};
    for (const k in r.data) if (Object.prototype.hasOwnProperty.call(r.data, k)) data[k] = r.data[k];
    const collided = [];
    const known = !!base && typeof base === 'object';
    for (let i = 0; i < names.length; i++) {
      const f = names[i];
      /* A field we changed collides only when the server's copy of it is neither our
       * value nor the value we started from: then the other device set it to something
       * else, there is one field and two authors, and §4.4 gives no domain rule that
       * decides an R field -- the residual the contract says must be surfaced rather
       * than resolved. When the server's copy is still the value we started from, the
       * other device carried it forward untouched: our change simply has not reached
       * the server yet, which is what a close held while its photos wait looks like
       * (round 3, returned a fourth time: "stale-conflict (status)" was said for a card
       * whose close had not been sent, when the owner asked for a part on it). Our value
       * is put back on top either way. Without a base, as before: not ours collides. */
      if (!sameVal(local[f], r.data[f]) && !(known && sameVal(base[f], r.data[f]))) collided.push(f);
      if (local[f] === undefined) delete data[f];
      else data[f] = local[f];
    }

    if (papers) {
      data.docs = papers;
      /* This row is now newer than the copy it stands on, and has to be SENT as newer: the server takes only a stamp
       * above the stored one, and with the copy's own it answers "stale" -- with nothing in it to re-apply, so the
       * renewal went on the refused list. But the row keeps the copy's stamp HERE: one above it would stand level with
       * a change somebody saved a millisecond after that copy, and that change would never be taken. So it says what
       * it stands on, and the send goes one above that (outgoing, v2/sync.js) and no more: anything stored since is
       * still newer to the server, which then joins the two or turns this one down, and never loses it unsaid. */
      data._papersOver = Number(r.data.updatedAt) || 0;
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
     * 'first' asks for those stores alone, on their own cursor. It is one or two
     * pages, so the home fills almost immediately, and the full drain behind it
     * re-sends those same records -- which costs a little bandwidth and nothing
     * else, because decidePage() sees they are not newer and skips them. Paying
     * that twice on one sync is worth a home screen that is right in a second.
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
   * changed -- that too goes to the owner. */
  const FIRST_STORES = ['meta', 'users', 'buses', 'parts', 'jobcards', 'drivers',
                        'challans', 'fuel', 'rbreviews', 'incidents', 'routes',
                        'vendors', 'components', 'attendance', 'stockmoves', 'breakdowns',
                        'gatechecks', 'driverreports', 'crewnotes', 'nightlist'];

  const api = { decidePage: decidePage, insuranceSave: insuranceSave, papersKept: papersKept, byStore: byStore, drainPlan: drainPlan,
                FIRST_STORES: FIRST_STORES,
                replicaState: replicaState, FUTURE_MS: FUTURE_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PullApply = api;
})(typeof window !== 'undefined' ? window : this);
