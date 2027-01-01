/* Garage Saathi v2 — the device's in-memory copy of the stores, and how long
 * history is kept on the device at all.
 *
 * Four jobs that look unrelated and are the same job: deciding what this device
 * holds. `load()` decides what it holds in memory right now; `prune()` decides
 * what it holds on disk at all; `unread()` is how it says "could not read this"
 * without saying "there is nothing here"; and `scopeTo()` decides WHOSE the
 * rows on the disk are, which is the question `load()` never asked and
 * REV-AUTH F1 is the cost of.
 *
 * ## Retention
 *
 * v2 had no client retention table of any kind (`INTEGRATION-NOTES` 1), so no
 * store was ever pruned on the device. That is the shape of a bug that only
 * appears after a year: nothing is wrong on day one, and on day four hundred a
 * phone is carrying four hundred days of GPS events it will never draw.
 *
 * The windows sit a month beyond the server's send windows so the two can never
 * fight: a row the server would still send is never pruned here. That rule is
 * `03 §7`'s and it is why `nightlist` is 395 and not 365 — the server's window
 * for it is `NIGHTLIST_HISTORY_DAYS`, 365 days, aligned with `dutylog`
 * (`v2-contract.md §5`). Pruning on the server's own number would delete rows
 * the next pull puts straight back, every night, for ever.
 *
 * The whole table is here rather than only the new row. v1 keeps its copy in
 * `app.js` and v2 reads nothing of v1's, so a table with six of the seven rows
 * would be a table that is silently wrong about one store rather than obviously
 * missing.
 *
 * ## The in-memory copy
 *
 * `load()` reads a store with ONE `getAll()` and nothing per row, and only when
 * the store could have changed since the last read. The per-store dirty marks
 * are `v2/db.js`'s, and they are the only honest trigger: a content signature
 * cannot be consulted without reading the content, so the question "has this
 * changed?" is answered by the write path, not by the read path.
 *
 * This is the rule `computeInsights()` broke at 386 ms per render — re-reading
 * stores it had already read, per call, because nothing was tracking whether a
 * read was needed. `reads()` exposes the counter so that cost is assertable
 * rather than a thing somebody notices on a slow phone.
 */
(function (root) {
  'use strict';

  const DAY_MS = 86400000;

  /* Days of history kept on THIS DEVICE, per store. A store absent from here is
   * never pruned locally, which is correct for the stores that are small, are
   * the current state of something, or are the record of record (`users`,
   * `buses`, `jobcards`, `meta` …) and wrong for a history store.
   *
   * Every number is the server's send window plus 30. Do not lower one to the
   * server's number: see the header. */
  const LOCAL_HISTORY_DAYS = {
    gpsevents: 60,
    triplog: 150,
    stockmoves: 210,
    usage: 120,
    audits: 395,
    dutylog: 395,
    nightlist: 395,        // contract §5: the server sends 365, so this is 395
    hazri: 100,            // crew-hazri-contract.md §11: the server sends 70, so this is 100
  };

  /* The data layer and the app state, resolved at CALL time rather than captured
   * at load.
   *
   * `DB` is a top-level const in a classic script and `S` is created by
   * `boot.js`, which loads after this file. A reference captured at load would
   * be `undefined` for ever — `v2/night.js` and `v2/router.js` resolve their
   * dependencies the same way, for the same reason. */
  function db() {
    if (typeof DB !== 'undefined' && DB) return DB;
    if (root && root.DB) return root.DB;
    throw new Error('cache.js needs v2/db.js (DB) — not loaded');
  }
  function state() {
    const s = (typeof S !== 'undefined' && S) || (root && root.S) || null;
    if (!s) throw new Error('cache.js needs boot.js (S) — not loaded');
    if (!s.cache) s.cache = {};
    return s;
  }

  /* A store's signature: the row count, the newest timestamp, and the sum of every row's timestamp.
   *
   * Transcribed from v1 (`app.js:1107`), count and newest only, on the reasoning that it "moves whenever a record
   * is added, removed or written". It does not. A write moves THAT record's stamp, and the newest stamp in the store
   * moves only when the written record becomes the newest one. When another record carries a later stamp -- a
   * device whose clock runs ahead (the server lets a stamp be up to five minutes ahead), or the audit's own fixture,
   * where two job cards were stamped two days after it was built -- every edit to every other record leaves count
   * and newest exactly where they were, `load()` keeps the array it already holds, and the screen draws the record
   * as it was before the save until the page is reloaded (audit D5, round 3 item 7: measured on the start commit,
   * evidence/round3 x0b). The same blind spot hid the server's re-stamped copy of a card from the screen's memory.
   *
   * The sum closes it: an edit changes one row's stamp, so it changes the sum. Each stamp is taken modulo 1e9 (11.6
   * days in ms) so that the sum of a 40,000-row store stays far inside the doubles that add exactly (2^53); an edit
   * can only hide behind it by moving a stamp by an exact multiple of 11.6 days. Still one pass and no allocation. */
  function storeSig(arr) {
    if (!arr || !arr.length) return '0';
    let max = 0, sum = 0;
    for (let i = 0; i < arr.length; i++) {
      const r = arr[i];
      const t = (r && (r.updatedAt || r.at)) || 0;
      if (t > max) max = t;
      sum += (typeof t === 'number' && isFinite(t) ? t : Number(t) || 0) % 1e9;
    }
    return arr.length + ':' + max + ':' + sum;
  }

  /* A store's signature, remembered alongside the array it was taken from.
   *
   * storeSig walks every row, which is the right cost when a memo is checked
   * once per render and the wrong one when it is checked once per crew member:
   * v1's driverOverall runs for all 110 of them, and re-reading forty thousand
   * GPS rows on each check cost 200 ms — the same shape of waste as the scan it
   * was written to replace.
   *
   * An array's signature cannot change while it is the same array, unless a
   * record inside it is edited in place. Every write path here replaces the
   * array (`load()` re-reads whatever was written before anything looks at it
   * again), so identity is a sound thing to key on. */
  const _sigSeen = Object.create(null);
  function sig(name) {
    const arr = state().cache[name];
    const seen = _sigSeen[name];
    if (seen && seen.arr === arr) return seen.sig;
    const s = storeSig(arr);
    _sigSeen[name] = { arr: arr, sig: s };
    return s;
  }
  const sigOf = function () {
    const names = Array.prototype.slice.call(arguments);
    return names.map(sig).join('|');
  };

  // How many getAll()s this device has done. The screen slices' perf checks
  // assert on it; nothing in the app reads it.
  let reads = 0;

  /* ---------- "could not read" is a third answer, not the empty one -------
   *
   * `load()` turns a failed read into `[]` when the store had nothing, and that
   * line's own comment names the problem it then walks into: *"a failed read is
   * neither"* not-loaded nor empty — and it stores it as empty anyway. So one
   * layer below all thirteen screens, "this store could not be read" and "this
   * store has no rows" were the same value, which is `v2-ux.md §4.1` #7 broken
   * at the foundation: *"'unknown' and 'zero' must never look alike"*.
   *
   * `undefined` is not the fix. A screen reads `undefined` as "still loading"
   * and draws a skeleton, so a permanently failing store would skeleton for
   * ever — the blanking failure this repo has been bitten by most. The fix is a
   * THIRD place to put the fact:
   *
   *   S.cache[name]   unchanged: the rows, or `[]`, or `undefined` if unread
   *   Cache.unread()  the names whose last read attempt failed or was refused
   *
   * And it is load-bearing rather than available: `Boot.replica()` ANDs
   * `complete` with "nothing is unread", so a store that could not be read
   * makes this device incomplete, which is §1.8's rule — no aggregate figure
   * may be drawn without `stale: true` — firing on every screen at once. */
  const _unread = Object.create(null);

  function unread() { return Object.keys(_unread); }
  function isUnread(name) { return !!_unread[name]; }
  function markUnread(name, why) { _unread[name] = String(why || 'read failed'); }
  function clearUnread(name) { delete _unread[name]; }

  /* ---------- whose copy this is -------------------------------------------
   *
   * REV-AUTH F1, and then audit A3. The rows on this device were fetched under ONE
   * person's entitlement, and the next person must not read them: a yard phone an
   * owner had filled handed a conductor another crew member's salary, licence,
   * Aadhaar URL and crew notes. The first answer was a purge: the device kept ONE
   * copy, "belonging to one person", emptied and fetched again for whoever signed
   * in next -- except a store still holding the previous person's unsent work,
   * which it SEALED. A record the server had refused counts as unsent and never
   * leaves, so one refused job card on the office PC sealed the job cards for
   * everybody else on that PC for good, drawn as "Loading" under "Updated just
   * now" (the owner's 9 Nov report). And every change of person downloaded the
   * whole table again.
   *
   * NOW EVERY PERSON HAS A COPY OF THEIR OWN (the report's option 1): their own
   * database (v2/db.js), their own "to send" list, refusals and cursor (v2/sync.js
   * useCopy). A sign-in opens it. Nothing is emptied, sealed or blocked by
   * anybody else's work, a person coming back finds their copy where they left
   * it, and a new person's copy starts EMPTY and is filled under their own
   * session -- which is still the whole of F1: rows fetched for one person are
   * never in another person's copy, so a filter that could drift from the
   * server's redaction is still not needed.
   *
   * KEPT THROUGH A CLEAR, two stores, each for a reason that is not comfort:
   *
   *   users       the login roster. Clearing it locks the next person OUT — the
   *               role and name picker reads it and `askRoster()` needs the
   *               network. It carries `{id, name, role, updatedAt}` and nothing
   *               else (REV-AUTH verified it: no salt, no hash), and `/roster`
   *               publishes the same names unauthenticated.
   *   outboxbase  device-local, never synced: what a pending change is measured
   *               against (`v2/db.js:82`). Dropping it would make every
   *               unpushed edit unrebaseable.
   *
   * A first copy of unknown provenance is emptied this way when a device moves to
   * a copy per person (v2/sync.js settleCopies): everything else goes, but for
   * unsent work -- deny-by-default applied to retention: a store added to
   * `v2/db.js` tomorrow is emptied without anyone remembering to list it, and the
   * gate checks that this list stays two names long. */
  const KEEP_THROUGH_REBUILD = ['users', 'outboxbase'];

  /* WHOSE COPY GOES WHEN THEY SIGN OUT (round 2). Decided by the audit session on
   * 24 Nov 2026, at the owner's word "you decide what is right":
   *  - a sign-out removes nothing: a person coming back opens their own copy and
   *    downloads nothing again;
   *  - the roles on this list have their copy removed at a sign-out they CHOSE --
   *    if nothing of theirs exists only on this device (unsent, refused, a photo
   *    waiting to go). If something does, the whole copy stays, and the same test
   *    runs at their next sign-out. A session that ended by itself (A2) is not a
   *    sign-out (v2/boot.js expire never comes here).
   * It ships EMPTY. The round that removes the old app's database is expected to
   * list the roles that cannot sign in on this device without the server
   * (`NO_DEVICE_PIN`: owner, supervisor, crewmanager); not before. */
  const REMOVE_ON_SIGN_OUT = [];

  /* At most this many copies on one device (the report: "say the 6 most recent"),
   * and none left that has not been opened -- a sign-in, or a session restored --
   * for this many days. The copies opened longest ago go first. Never the open
   * one, and never one still holding unsent or refused work or a photo waiting to
   * go, whatever the count or the age (v2/sync.js evictCopies). */
  const MAX_COPIES = 6;
  const COPY_UNUSED_DAYS = 30;

  // Whose copy is open: localStorage, like `sync.js`'s own cursor. A `meta` row
  // would be pushed to the server, and this is the device's business only.
  const OWNER_KEY = 'v2ReplicaFor';

  function ls() {
    const l = (root && root.localStorage) || null;
    return (l && typeof l.getItem === 'function') ? l : null;
  }
  function sync() { return (typeof Sync !== 'undefined' && Sync) || (root && root.Sync) || null; }
  // The database the open copy is in (v2/db.js), or '' when that cannot be asked.
  function dbName() {
    try { const d = db(); return d && typeof d.name === 'function' ? String(d.name()) : ''; } catch (e) { return ''; }
  }

  function replicaFor() {
    const l = ls();
    if (!l) return null;
    try { const v = l.getItem(OWNER_KEY); return v ? String(v) : null; } catch (e) { return null; }
  }

  /* Every store db.js knows about, minus the two above: what emptying a first
   * copy of unknown provenance takes (v2/sync.js settleCopies keeps the same two).
   * Read from `db.js`'s own table rather than restated here: a second list of
   * the stores is a second list to forget, which is the lesson `index.html` and
   * `sw.js` already carry. `STORES` is a top-level const in a classic script, so
   * it is in scope here in the browser; under node the suites hand it over on
   * the DB stub. */
  function replicaStores() {
    let table = null;
    if (typeof STORES !== 'undefined' && STORES) table = STORES;
    else if (root && root.STORES) table = root.STORES;
    else { const d = db(); table = (d && d._STORES) || null; }
    /* THROWS rather than returning an empty list, and that is the whole point
     * of this line. An empty list would mean "there is nothing to clear", and a
     * copy that should be emptied would stay whole with every check green. */
    if (!table) throw new Error('cache: cannot see v2/db.js STORES — the copy cannot be cleared');
    return Object.keys(table).filter(function (n) { return KEEP_THROUGH_REBUILD.indexOf(n) < 0; });
  }

  /* The copy could not be decided AT ALL, so nothing on this disk may be read.
   *
   * "Not knowing whose these rows are" has exactly one safe answer: every screen
   * draws an incomplete copy off an empty cache, which is loud, honest, and not
   * a leak -- and the frame says why (v2/shell.js). It is cleared by a scope
   * check that reaches an answer. */
  let unscoped = false;
  // The database the screens' memory (`S.cache`) was read from: see load().
  let cacheFrom = null;

  /* Open this person's own copy, before a single store is read.
   *
   * Returns `{action, dropped, kept}`. `action` is v2/sync.js useCopy's:
   *   'same'     their copy is the open one (the sign-in already opened it)
   *   'opened'   their copy was on this device: back where they left it
   *   'claimed'  a device nobody had used
   *   'created'  a new, empty copy of their own; their first sync fills it
   *   'unscoped' this device could not open a copy per person, so it reads
   *              nothing (fail closed) and the frame says why
   * `dropped` and `kept` stay for the callers that log them, and are always
   * empty: nothing is dropped and nothing is held back at a sign-in any more.
   *
   * CALLED WITHOUT BEING AWAITED, and awaited later — see `boot.js`'s `enter`.
   * Everything down to the switch is SYNCHRONOUS, which is what makes that safe:
   * between the call and the await, `Shell.mount` runs the first screen's
   * `mount()`, and three screens kick a `Cache.load` from there -- which then
   * reads the right copy. What follows the switch (the sign-in names put into a
   * new copy, the databases left to remove, the count and the age) never blocks
   * a read.
   *
   * It NEVER REJECTS: a promise nobody is awaiting yet must not be able to become
   * an unhandled rejection. */
  const UNKNOWN_SCOPE = 'the scope of this device is unknown';

  async function scopeTo(userId) {
    const who = userId == null || userId === '' ? null : String(userId);
    if (!who) return { action: 'same', dropped: [], kept: [] };
    const s = sync();
    let out = null;
    try { out = (s && typeof s.useCopy === 'function') ? s.useCopy(who) : null; } catch (e) { out = { error: e }; }
    if (!out || out.error || !out.action) {
      // THE SEAL: nothing known about whose copy to open, so nothing is read.
      unscoped = true;
      state().cache = {};
      cacheFrom = null;
      return { action: 'unscoped', dropped: [], kept: [],
               why: String((out && out.error && out.error.message) || 'v2/sync.js cannot open a copy per person') };
    }
    unscoped = false;
    // What the screens hold in memory was read from the copy before: not this person's.
    if (cacheFrom !== dbName()) { state().cache = {}; cacheFrom = dbName(); }
    unread().forEach(function (n) { clearUnread(n); });
    try { await finish(who); } catch (e) { /* the copy is open and readable; the rest is tried at the next sign-in */ }
    return { action: out.action, dropped: [], kept: [] };
  }

  /* After the switch, in the background of the first paint:
   *  - a NEW copy gets the sign-in names from the copy before it (three columns,
   *    added under anything its own first pull brings), so the sign-in screen
   *    still shows everybody when this person signs out;
   *  - the databases listed to go and not gone yet (another tab held one) are
   *    tried again;
   *  - the count and the age. */
  async function finish(who) {
    const s = sync();
    const c = (s && typeof s.copies === 'function') ? s.copies() : {};
    const mine = c[who] || {};
    if (mine.fresh && mine.fresh !== dbName()) {
      try { await seedRoster(String(mine.fresh)); } catch (e) { /* the first pull brings the roster anyway */ }
    }
    if (mine.fresh && s.copyNote) s.copyNote(who, { fresh: null });
    if (s && typeof s.deleteDoomed === 'function') await s.deleteDoomed();
    if (s && typeof s.evictCopies === 'function') await s.evictCopies(MAX_COPIES, COPY_UNUSED_DAYS * 86400000);
  }

  async function seedRoster(fromDb) {
    const d = db();
    if (!d || typeof d.rowsIn !== 'function' || typeof d.addMissing !== 'function') return 0;
    const rows = await d.rowsIn(fromDb, 'users');
    const add = [];
    (rows || []).forEach(function (u) {
      if (!u || u.id == null || u._deleted) return;
      add.push({ id: String(u.id), name: u.name == null ? '' : String(u.name),
                 role: u.role == null ? '' : String(u.role), updatedAt: 1 });
    });
    return add.length ? d.addMissing('users', add) : 0;
  }

  /* Boot.signOut()'s half of it: a sign-out the person chose. As shipped, nothing
   * happens -- the copy stays, and their next sign-in is instant. With their role
   * on REMOVE_ON_SIGN_OUT, the copy is removed unless something of theirs exists
   * only on this device (v2/sync.js removeCopy). Never throws, and never waits on
   * another tab. */
  async function signedOut(userId, role) {
    const who = userId == null || userId === '' ? null : String(userId);
    if (!who || REMOVE_ON_SIGN_OUT.indexOf(String(role == null ? '' : role)) < 0) return { action: 'kept' };
    const s = sync();
    if (!s || typeof s.removeCopy !== 'function') return { action: 'kept', why: 'v2/sync.js cannot remove a copy' };
    /* No pull can write into the copy while it goes: removeCopy opens the
     * sign-in names first, which drops any page asked for the copy before
     * (v2/sync.js switchTo, sameCopy). */
    try {
      return await s.removeCopy(who);
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('[v2] this copy could not be removed at sign-out: ' + (e && e.message));
      return { action: 'kept', why: String(e && e.message) };
    }
  }

  /* Read the named stores into `S.cache`, skipping any that cannot have changed.
   *
   * A store is re-read when it has no copy yet, or when `v2/db.js` marked it
   * dirty since the last read. The dirty marks are cleared for exactly the names
   * this call finished reading, never for all of them: a write that lands while
   * this is awaiting its reads must stay dirty, or that write is the one that
   * goes missing (`v2/db.js:204`).
   *
   * When a re-read turns out to carry the same signature as the copy already in
   * hand, the OLD array is kept. The bytes are identical either way; the array's
   * identity is what every `sig()`-keyed memo downstream is holding, and
   * replacing it would invalidate all of them for no change in content.
   *
   * A store that fails to read is left with whatever it had, or an empty list if
   * it had nothing — never left `undefined`, because `undefined` is how a screen
   * tells "not loaded" from "empty". That is kept, and it is not the whole
   * answer: a failed read is NEITHER of those two things, so the name also goes
   * into `unread()`, which is the third answer and the one `Boot.replica()`
   * reads. See the block above it.
   *
   * A store that is UNREAD because it belongs to the previous person is not
   * read at all, and is not given an empty list either: reading it is the leak,
   * and `[]` would tell a screen there is nothing when the truth is that this
   * device may not look. REV-AUTH F1. */
  async function load(names) {
    const s = state();
    /* Rows in memory that were read from ANOTHER copy are not this copy's: the
     * sign-in can open a person's copy before boot.js asks (v2/sync.js login),
     * and a screen's memory from the copy before must not be drawn for them. */
    const from = dbName();
    if (cacheFrom !== null && cacheFrom !== from) s.cache = {};
    cacheFrom = from;
    const want = (names && names.length) ? names : Object.keys(s.cache);
    const dirty = db().dirtySnapshot();
    const todo = [];
    for (let i = 0; i < want.length; i++) {
      const n = want[i];
      if (todo.indexOf(n) >= 0) continue;                 // the same store twice
      /* SEALED: the rebuild for this store has not finished, so its rows are
       * still the previous person's. Fails CLOSED — nothing is read and nothing
       * is invented — and stays in `unread()`, which keeps this device
       * incomplete and every figure on every screen marked stale. */
      if (sealed(n)) { markUnread(n, _unread[n] || UNKNOWN_SCOPE); continue; }
      if (s.cache[n] !== undefined && !dirty.has(n)) continue;
      todo.push(n);
    }
    /* Every read asked for at once, each taken in as it comes back. One after another, each waited on the one before
     * (the sweep's speed audit, 5b: the owner's warm Cache.load 2.6-3.1 s, 1.47 s with the reads together). They all
     * begin after the snapshot above, which is all the round 5 rule asks of a read. Two loads at once (a screen's and
     * a pull's) cannot put older rows over newer: IndexedDB lets a write to a store begin only once every read of it
     * asked for before has finished, and a read asked for after the write only once the write has landed.
     *
     * With every read out at once, a sign-in that opens another person's copy meanwhile no longer catches one read in
     * flight but all of them. What comes back from the copy before is not this person's: it is not put in memory, and
     * DB.use() has marked every store to be read again from the copy that is open. */
    const done = new Set();
    await Promise.all(todo.map(function (n) {
      return Promise.resolve().then(function () { return db().all(n); }).then(function (rows) {
        reads++;
        if (dbName() !== from) return;                    // read from the copy before: see above
        const had = s.cache[n];
        s.cache[n] = (had !== undefined && storeSig(had) === storeSig(rows)) ? had : rows;
        clearUnread(n);
        done.add(n);
      }).catch(function () {
        if (dbName() !== from) return;
        if (s.cache[n] === undefined) s.cache[n] = [];
        markUnread(n, 'read failed');
        // Not added to `done`: the store stays dirty so the next load retries it.
      });
    }));
    // Only what was not marked again while it was being read (v2/db.js, _dirtyGen).
    if (done.size) db().clearDirty(done, dirty);
    return s.cache;
  }

  /* Sealed, not merely unread. A read that failed is retried on the next load
   * — the device is trying and the rows are its own. Only a device that could
   * not tell whose copy to open is sealed now: a store is never held back for
   * the previous person any more, because nothing of theirs is in this copy. */
  function sealed(name) {
    void name;
    return unscoped;
  }

  /* Every screen reads its own stores when the frame mounts it (load() in each) and draws itself again when they are in.
   * Nobody pressed for that drawing, so it is the frame's to allow (v2/boot.js, drawRead). Each screen drew it straight
   * away: on a slow PC it came up to a second after the person had pressed the search box of a screen just opened, and
   * the cursor went with the old box (25 Dec 2026: test_v2_find_browser.js, six at once, 24 runs of 24). */
  function landed(draw) {
    const b = root && root.Boot;
    if (b && typeof b.drawRead === 'function') b.drawRead(draw); else draw();
  }

  /* Drop history older than this device keeps.
   *
   * One transaction per store rather than one per row — see `DB.pruneBefore` for
   * what that cost and who was paying it. A store that fails is skipped, not
   * fatal: this is housekeeping, and the app is fine with a little extra
   * history. A store that genuinely dropped rows is marked dirty by
   * `pruneBefore` itself, so the in-memory copy stops showing rows that are no
   * longer on disk — pruning used to leave them on screen until the next full
   * read happened to come along. */
  async function prune() {
    const stores = Object.keys(LOCAL_HISTORY_DAYS);
    let dropped = 0;
    for (let i = 0; i < stores.length; i++) {
      const store = stores[i];
      const cutoff = Date.now() - LOCAL_HISTORY_DAYS[store] * DAY_MS;
      try { dropped += await db().pruneBefore(store, cutoff); } catch (e) { continue; }
    }
    if (dropped) console.info('pruned ' + dropped + ' old history row(s) from this device');
    return dropped;
  }

  const api = {
    LOCAL_HISTORY_DAYS: LOCAL_HISTORY_DAYS,
    KEEP_THROUGH_REBUILD: KEEP_THROUGH_REBUILD,
    OWNER_KEY: OWNER_KEY,
    load: load,
    landed: landed,
    prune: prune,
    reads: function () { return reads; },
    storeSig: storeSig,
    sig: sig,
    sigOf: sigOf,
    // The third answer, and who the replica belongs to. See the two blocks
    // above `load()`.
    unread: unread,
    isUnread: isUnread,
    // Why each store could not be read, in the device's words: { name: reason }.
    unreadWhy: function () { const o = {}; Object.keys(_unread).forEach(function (k) { o[k] = _unread[k]; }); return o; },
    scopeTo: scopeTo,
    signedOut: signedOut,
    REMOVE_ON_SIGN_OUT: REMOVE_ON_SIGN_OUT.slice(),
    MAX_COPIES: MAX_COPIES,
    COPY_UNUSED_DAYS: COPY_UNUSED_DAYS,
    UNKNOWN_SCOPE: UNKNOWN_SCOPE,
    replicaFor: replicaFor,
    replicaStores: replicaStores,
    // Test seam only, the shape of `Router._reset`: a node suite cannot reload
    // a classic script per case.
    _reset: function () {
      reads = 0;
      unscoped = false;
      cacheFrom = null;
      Object.keys(_unread).forEach(function (k) { delete _unread[k]; });
      Object.keys(_sigSeen).forEach(function (k) { delete _sigSeen[k]; });
    },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cache = api;
})(typeof window !== 'undefined' ? window : this);
