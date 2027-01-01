/* Garage Saathi — sync engine (Phase 2).
 *
 * Local-first: IndexedDB stays the source of truth so the app works fully
 * offline. This engine reconciles the device with a shared server:
 *   - PUSH: send locally-changed records (an "outbox" of store|id keys).
 *   - PULL: fetch records the server has seen since our last cursor (`rev`)
 *           and apply any that are newer than our local copy (last-write-wins
 *           by `updatedAt`).
 *
 * The wire protocol is deliberately tiny (two endpoints) so the dev Python
 * server can be swapped for Supabase / a hosted Node service unchanged:
 *   POST /push  { deviceId, records:[{store,id,data,updatedAt}] } -> { ok, maxRev }
 *   GET  /pull?since=<rev>&deviceId=..  -> { records:[{store,id,data,rev}], maxRev }
 */
const Sync = (function () {
  // Only real business data syncs — local-only meta (seed flag, garage config) stays put.
  const STORES = ['users', 'buses', 'parts', 'jobcards', 'ledger', 'attendance', 'purchases',
                  'drivers', 'incidents', 'driverreports', 'routes', 'triplog', 'fuel', 'gpsevents', 'audits',
                  // One aggregated row per person per day, so the owner can see which
                  // features are actually used across the fleet, not just on one phone.
                  'usage',
                  // The office's conversation log. Append-only on the server.
                  'crewnotes',
                  // Added 2026-07-29: these four shipped without a sync mapping, so the
                  // vendor registry, rotable components, DEF log and every trip cash
                  // session lived on exactly one phone with no backup. Now synced;
                  // backfillOnce() below pushes any records that predate this change.
                  'components', 'def', 'vendors', 'trips', 'breakdowns',
                  // The outside-job gate pass: the printed slip that leaves the
                  // garage with a unit, and the record it is verified against on
                  // the way back. Synced because the pass is issued on the
                  // supervisor's phone and often closed on somebody else's.
                  'gatepasses',
                  // The garage's own settings: labour rate, late cutoff and its
                  // penalty, the geofence, the business name. They decide what a
                  // job COSTS, and they lived on one phone — every other device
                  // fell back to the built-in ₹250/hr and showed a different
                  // labour cost, job total and ₹/km for the same card. The
                  // `garage` row travels, and the Inbox rows put away (`away:`);
                  // `seeded` is this device's own business (see markDirty).
                  'meta',
                  // Server-ingest only, like gpsevents: written by the /challans
                  // proxy, pulled by every device, never pushed. Without it here the
                  // same mistake as the four above repeats — one phone sweeps the
                  // fleet and nobody else ever sees the liability.
                  'challans',
                  // Server-written record of every change to a part's quantity.
                  // Pulled so the owner can see unexplained ones; never pushed —
                  // the whole point is that the people it watches cannot touch it.
                  'stockmoves',
                  // Who sat on which bus, and from when. Written by managers on the
                  // duty board, append-only on the server. Synced from day one so a
                  // review can be traced to a crew whichever phone made the change.
                  'dutylog',
                  // The departure checklist: filled on the driver's phone, decided
                  // on the owner's. Synced so both see the same bus at the gate.
                  'gatechecks',
                  // Tonight's running list: one record per night, a map keyed by bus.
                  // Synced because the board is filled on one phone and the gate
                  // round reads it on another. `outboxbase` is deliberately NOT
                  // here — it is this device's own note of what it has pending, so
                  // markDirty() returns early for it exactly as it does for
                  // meta.seeded, and it can never leave the device.
                  'nightlist',
                  // Insurance claims, one per accident (insurance-claim-mail-contract.md §4.1). The draft,
                  // "told another way" and the claim number are ordinary writes; the sent record is the
                  // server's alone and arrives here through the pull.
                  'claims',
                  // The insurance tracker (insurance-tracker-contract.md §4.1, §4.2): policy terms and the two
                  // per-bus marks, and a claim's follow-ups. Ordinary writes, owner and supervisor only; the
                  // server stamps who and when. New stores, so the old app never has them.
                  'policies', 'claimnotes',
                  // The crew hazri (crew-hazri-contract.md §3): marks made on a phone, and the stored nights and
                  // closed months the server writes. Without it here a mark made offline would never leave.
                  'hazri',
                  // redPro data, written only by the server from the office collector.
                  // Pulled, never pushed (the server refuses any client write).
                  'rbservices', 'rbreviews', 'rbcomplaints', 'rbassign',
                  // Confirmed redBus-name -> crew matches, written by the office (not server-only).
                  'rbalias',
                  // ITS PNR lookups (server-written by /its/lookup; pulled, never pushed).
                  'itslookup',
                  // Claude's reading of whose fault each review is (server-written by /ai/reviews).
                  'rbreviewai',
                  // Claude's answer for each typed redBus name (server-written by /ai/names).
                  'rbaliasai',
                  // Claude's look at each gate check's photos (server-written by /ai/gate).
                  'gateai',
                  // Claude's look at each returned old part's photo (server-written by /ai/core).
                  'coreai',
                  // Claude's draft job card for each driver report (server-written by /ai/reports).
                  'reportai',
                  // Weekly coaching notes (server-written by /ai/coaching and /ai/coaching/decide).
                  'coachai',
                  // The Monday summary (server-written by /ai/digest; owner and supervisor phones only).
                  'digest'];

  /* THE OLD APP'S SYNC STATE IS THE OLD APP'S (the owner's hold, 23 Nov 2026).
   *
   * The old app stays in daily use at /index.html until this one can do what it
   * does (audit D1-D3), and on the office PCs the two run in turn. They keep
   * their records in separate databases, but they kept their sync state under
   * the SAME names in this browser -- one "to send" list, one cursor, one
   * session, one back-off -- so each dropped or sent the other's unsent work,
   * and each walked the cursor past records the other had never fetched
   * (STAGE-1-FIXES.md, decision 1). This app now keeps all of it under names of
   * its own: `ls` below reads and writes `v2Token` where the code says 'token',
   * `v2Outbox` where it says 'outbox', and so on for every name the old app's
   * sync engine uses. Nothing here writes one of the old app's names
   * (test_v2_own_state.js reads them out of the old app's own sync.js and holds
   * this file to it).
   *
   * Names only this app uses (staleRounds, readScope, syncFailKind) were its own
   * already and keep theirs. The PINs kept on this device and the recent names
   * on the sign-in screen (login.js) are the device's, not either app's sync,
   * and stay shared on purpose: one device, one set of kept PINs. */
  const store = window.localStorage;
  const OWN = {
    token: 'v2Token', syncActor: 'v2SyncActor', pinOut: 'v2PinOut',
    outbox: 'v2Outbox', outboxBy: 'v2OutboxBy', quarantine: 'v2Quarantine', photoQueue: 'v2PhotoQueue',
    lastRev: 'v2LastRev', lastRevDeferred: 'v2LastRevDeferred', tableMax: 'v2TableMax',
    pullScope: 'v2PullScope', pullSkips: 'v2PullSkips',
    syncPauseUntil: 'v2SyncPauseUntil', lastSyncAt: 'v2LastSyncAt',
    lastSyncError: 'v2LastSyncError', lastSyncErrorAt: 'v2LastSyncErrorAt',
    clockOffset: 'v2ClockOffset', featureFlags: 'v2FeatureFlags', deviceId: 'v2DeviceId', syncUrl: 'v2SyncUrl',
    syncBackfill_compdefvendtrip_v1: 'v2SyncBackfill_compdefvendtrip_v1',
    syncHeal_pullPaging_v1: 'v2SyncHeal_pullPaging_v1',
  };
  /* EACH PERSON'S COPY IS THEIR OWN (audit A3, round 2). The names below describe ONE copy of the data -- what is
   * waiting to be sent from it, what the server refused, its photos, how far it has read the server -- and every
   * person who signs in on this device has a copy of their own (v2/db.js names its database), so each of these is
   * kept once per copy: under the name itself for the device's first copy (and, on a device that held the one
   * shared copy this app kept until round 2, for that copy's person, so nothing of theirs has to move), and with
   * `:<their id>` after it for everybody else (`ns`, set by useCopy() below). The session, the server's clock, the
   * flags, the back-off and the one-time jobs stay the device's: one person signed in at a time, one device. */
  const PER_COPY = ['outbox', 'outboxBy', 'quarantine', 'photoQueue', 'lastRev', 'lastRevDeferred', 'tableMax',
                    'pullScope', 'pullSkips', 'readScope', 'staleRounds', 'lastSyncAt', 'v2Refetch', 'v2PhotoRefused', 'v2Settled', 'v2Looks', 'v2ReadAgain',
                    'v2Stores'];
  let ns = '';
  const own = (k) => {
    const base = Object.prototype.hasOwnProperty.call(OWN, k) ? OWN[k] : k;
    return PER_COPY.indexOf(k) >= 0 ? base + ns : base;
  };
  const ls = {
    getItem: (k) => store.getItem(own(k)),
    setItem: (k, v) => store.setItem(own(k), v),
    removeItem: (k) => store.removeItem(own(k)),
  };
  const HANDOVER = 'v2OwnState';
  const REREAD = 'v2Reread';

  /* ONCE PER DEVICE: what of the shared state is this app's.
   *
   * The first time this build opens on a device, before anything below reads a
   * name. It READS the shared names and writes only this app's own -- and only
   * where this app has not written its own yet, so it can never be run over this
   * app's later state. Nothing of the old app's is moved, emptied or sent.
   *   - The "to send" list, whole, with its authors and refusals. settleOwn()
   *     then keeps only the keys whose record this app's own database holds:
   *     exactly what this app would have sent from the shared list before. The
   *     rest is the old app's and stays on the old app's list for the old app to
   *     send. The photo queue likewise: only the photos this app's own copy
   *     carries inline, which is how this app queues one (jobcard.js).
   *   - The session, only when it is for the person this app's copy of the data
   *     was fetched for (`v2ReplicaFor`, cache.js). The old app signs in under the
   *     same name, and its sign-in of somebody else is not a session here: this
   *     app opens on its own sign-in screen instead.
   *   - The cursor where it stood, when this app has a copy of its own, so the
   *     screens keep what they have and nothing goes back to "loading". What the
   *     old app's sync walked that cursor past is fetched again behind it, once
   *     (the re-read, see rereadStep()). With no copy of its own this app starts
   *     from nothing, as on a new device.
   *   - What means the same to both on one device: the device id, the server's
   *     clock, the flags, the server address, the one-time jobs already done.
   * The back-off, the last error and the last sync time are not carried: they
   * may be the old app's, and the first tick here sets this app's own. */
  (function takeOwnState() {
    try {
      if (store.getItem(HANDOVER) != null) return;
      const shared = (k) => store.getItem(k);
      const put = (k, v) => { if (v != null && store.getItem(own(k)) == null) store.setItem(own(k), String(v)); };
      const json = (k, dflt) => { try { const v = JSON.parse(shared(k) || 'null'); return v == null ? dflt : v; } catch (e) { return dflt; } };
      const list = json('outbox', []);
      const keys = (Array.isArray(list) ? list : []).filter((k) => typeof k === 'string');
      const by = json('outboxBy', {}) || {};
      const keysBy = {};
      keys.forEach((k) => { if (typeof by[k] === 'string') keysBy[k] = by[k]; });
      const refused = json('quarantine', {});
      put('outbox', JSON.stringify(keys));
      put('outboxBy', JSON.stringify(keysBy));
      put('quarantine', JSON.stringify(refused && typeof refused === 'object' && !Array.isArray(refused) ? refused : {}));
      put('photoQueue', shared('photoQueue'));
      const mine = store.getItem('v2ReplicaFor') || '';
      const tok = shared('token') || '';
      const session = !!mine && tok.split('.').length === 3 && tok.split('.')[0] === mine;
      if (session) put('token', tok);
      if (mine && shared('syncActor') === mine) put('syncActor', mine);
      const rev = mine ? (parseInt(shared('lastRev') || '0', 10) || 0) : 0;
      if (rev > 0) {
        ['lastRev', 'lastRevDeferred', 'tableMax', 'pullScope'].forEach((k) => put(k, shared(k)));
        if (store.getItem(REREAD) == null) store.setItem(REREAD, JSON.stringify({ rev: 0, upTo: rev, checkOld: true }));
      }
      ['deviceId', 'clockOffset', 'featureFlags', 'syncUrl', 'syncBackfill_compdefvendtrip_v1', 'syncHeal_pullPaging_v1']
        .forEach((k) => put(k, shared(k)));
      store.setItem(HANDOVER, JSON.stringify({ at: Date.now(), keys: keys.length, session, reread: rev, settled: false }));
    } catch (e) { /* storage full or unreadable: nothing of the old app's is touched either way; tried again next start */ }
  })();

  /* THE COPIES ON THIS DEVICE (audit A3, round 2): `v2Copies` = { personId: { db, ns, used } } -- the database v2/db.js
   * opens for them, the suffix their names carry here, and when they last signed in. `v2ReplicaFor` (the name cache.js
   * has always kept) is the person whose copy is open. A device that has never had a record of copies is read as it
   * stood before round 2: one copy, under the plain names and the first database, belonging to `v2ReplicaFor` -- and
   * settleCopies() writes the record down the first time this build starts there. */
  const COPIES = 'v2Copies';
  const REPLICA = 'v2ReplicaFor';
  /* Nobody's copy open (REPLICA empty) after a copy was removed at its person's sign-out: the database holding the
   * sign-in names it left, which v2/db.js opens at load, and the suffix its names carry. And the databases taken off
   * the record whose delete has not happened yet -- another tab held one open -- tried again at the next chance. */
  const ANON = 'v2Anon';
  const ANON_NS = ':-';
  const DOOMED = 'v2Doomed';
  /* IN STEP WITH v2/db.js. A deploy reaches a device file by file (the service worker refreshes each file on its own),
   * so for an open or two this file can run with an older db.js, which can neither open a person's copy nor empty
   * one. Then NOTHING per person is done or recorded -- no move, no copy, no copy's cursor -- and the device reads
   * nothing until the rest arrives (Cache.scopeTo seals it and says to reload). Measured by the audit session on
   * 24 Nov: before this, such an open recorded the move without its privacy step, and gave a person signed in then
   * a copy of their own that stayed empty while it said it was up to date. Nor is anybody's copy opened before the
   * move is recorded: a copy opened first would be taken for the device's own at the move. */
  const COPY_CONTRACT = 1;
  const inStep = () => !!DB && DB.copyContract === COPY_CONTRACT;
  function outOfStep() { return new Error('this app is part-way through an update: its files are from two builds, so it opens nobody\'s copy until the page is reloaded'); }
  // v2/db.js's first database name, read at call time and spelled out if db.js is not loaded (a node suite of this file).
  const FIRST_DB = (typeof DB_NAME !== 'undefined' && DB_NAME) || 'garage-saathi-v2';
  function copiesNow() {
    try { const c = JSON.parse(store.getItem(COPIES) || 'null'); return c && typeof c === 'object' && !Array.isArray(c) ? c : null; }
    catch (e) { return null; }
  }
  function copyEntry(uid) {
    if (!uid) return null;
    const c = copiesNow();
    if (c && c[uid] && typeof c[uid].db === 'string') return c[uid];
    // Before the record of copies: the one copy is the person it was fetched for.
    if (store.getItem(REPLICA) === uid && !(c && Object.keys(c).some((k) => c[k] && c[k].db === FIRST_DB))) {
      return { db: FIRST_DB, ns: '', used: 0 };
    }
    return null;
  }
  {
    const who = store.getItem(REPLICA);
    const e = copyEntry(who);
    ns = e && typeof e.ns === 'string' ? e.ns : (!who && store.getItem(ANON) ? ANON_NS : '');
  }
  // Default sync backend: a device's explicit setting always wins. Otherwise, on
  // a local/LAN host use the local dev server (:8766); on a public host the API is
  // served from the SAME origin as this page, so use that.
  //
  // It used to point at a fixed Render URL. Once the app moved to Vercel, which
  // serves the PWA and the API together, that meant a page loaded from
  // garage-saathi-sync.vercel.app authenticated against Render — the browser
  // blocked it as cross-origin and login silently fell back to offline PINs.
  // Same-origin removes the CORS surface entirely for the hosted app.
  //
  // PROD_SYNC now only covers the packaged iOS/Android app, which serves itself
  // from capacitor://localhost and therefore has no useful origin of its own.
  const PROD_SYNC = 'https://garage-saathi-sync.vercel.app';
  const _isLocalHost = () => location.hostname === '' ||
    /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|192\.168\.|10\.|172\.1[6-9]\.|172\.2\d\.|172\.3[01]\.)/.test(location.hostname);
  // The packaged iOS/Android app serves itself from capacitor://localhost or
  // http://localhost, which _isLocalHost() reads as "dev machine" — that would point
  // every phone at port 8766 on itself. On native, always default to the real backend.
  const _isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform &&
    window.Capacitor.isNativePlatform());
  const PII_ROLES = ['owner', 'supervisor', 'crewmanager'];
  const baseUrl = () => ls.getItem('syncUrl') ||
    (_isNative() ? PROD_SYNC
      : _isLocalHost() ? (location.protocol + '//' + location.hostname + ':8766')
        : location.origin);
  /* A DATA ANSWER GOES ONLY TO THE PERSON WHO ASKED FOR IT (round 2c, 26 Nov 2026). Every GET this app makes to its
   * server is asked at the same path under /v2/data/, which the server answers exactly as the path without it, and
   * never lets a cache keep (sync_server.py, OWN_ANSWER_ROUTES). The old app's worker (/sw.js) takes "/" whenever the
   * old app is opened last on a device, answers every same-origin GET from its cache BY ADDRESS, not by who asks, and
   * keeps whatever it fetches. The first pulls of a new copy are the same address for everybody, so on a PC with both
   * apps open a mechanic signing in after the owner was handed the owner's answers: 114 crew records, 111 with a
   * salary (the audit, evidence/round2c-check, x4). That worker leaves alone anything under /v2/ (its fetch handler;
   * scripts/check-v2-isolation.sh, invariant 4), and this app's own worker sends everything that is not its shell to
   * the network (v2/sw.js). POSTs are passed through by both workers and keep their paths. */
  const OWN_ANSWERS = '/v2/data';
  const ownAnswer = (path) => baseUrl() + OWN_ANSWERS + path;

  let deviceId = ls.getItem('deviceId');
  if (!deviceId) { deviceId = 'dev-' + Math.random().toString(36).slice(2, 9); ls.setItem('deviceId', deviceId); }
  /* WHICH SENDING A PUSH IS (contract 4.7, "Sent again"): this opening of the app, a name of its own each time it loads
   * and in each tab, and the push's number in it. Never a count kept on the device: one a power cut set back would give
   * a new change the number of one the server has taken, and it would be left out without a word. */
  const PAGE = 'p' + Math.random().toString(36).slice(2, 11);
  let sendNo = 0;

/* Records per tick, and the byte budget that really governs it.
 *
 * 40 was sized for a loop that sent one record per request; now that a tick is
 * a single request, the count can be far higher and a backlog clears in a tick
 * or two instead of dozens. Bytes are the real limit, not rows: a job card can
 * carry before/after photos as inline data URLs, so a hundred of those would
 * be tens of megabytes and the host rejects the body outright. Whichever cap is
 * reached first ends the batch; the rest goes next tick, four seconds later. */
const PUSH_PER_TICK = 250;
const PUSH_MAX_BYTES = 1500000;   // ~1.5 MB, well under the 4.5 MB body limit
  /* Every request this engine makes is bounded. None of them were.
   *
   * Only login() and the warm-up ping carried an AbortController; /pull and
   * /push had no timeout of any kind, and fetch has no useful default. Measured
   * against production, roughly one request in twenty-five answers in 30-36
   * seconds instead of 0.24 -- it SUCCEEDS, with dbOk true, it just takes that
   * long. With no bound, the drain stops dead for the whole stall, which is the
   * "everything is there but the data is still loading" the office reports. And
   * push() runs before pull() on a steady tick, so a stalled push withholds data
   * just as effectively as a stalled pull.
   *
   * Aborting is safe here and that is why this is the fix: the cursor advances
   * only on a page that came back, tick() catches and the next tick retries, so
   * a timed-out pull costs one round trip and loses nothing.
   *
   * The pull bound is deliberately generous. A page is capped at 2.5MB, which on
   * a driver's phone on a bad signal is a slow but HEALTHY transfer, and an abort
   * cannot tell that apart from a stall -- too short a bound would turn weak
   * signal into a retry loop and the backoff would then sync them less often,
   * not more. 25s sits above a realistic transfer and below the stalls actually
   * observed. A push gets less, and holds only what the line carries in it (sendRecords).
   * Since 22 Dec 2026 both are the wait for an answer to begin: one that keeps coming is not cut (readAnswer). */
  const PULL_TIMEOUT_MS = 25000;
  const PUSH_TIMEOUT_MS = 15000;
  const LINE_BACK_MS = 4000;              // what is still out when the signal comes back (onOnline)
  function boundRequest(ms) {
    if (typeof AbortController === 'undefined') return { signal: undefined, clear: function () {}, again: function () {}, soon: function () {} };
    const c = new AbortController();
    let id = 0, last = false;
    const again = function (wait) { last = false; clearTimeout(id); id = setTimeout(function () { c.abort(); }, wait); };
    /* The last wait there is, given once: a signal that comes and goes would put the end off each time (onOnline). */
    const soon = function (wait) { if (!last) { again(wait); last = true; } };
    again(ms);
    return { signal: c.signal, clear: function () { clearTimeout(id); }, stop: function () { c.abort(); }, again, soon };
  }
  /* AN ANSWER THAT STOPS HALF WAY (22 Dec 2026). A push's limit was taken off when the headers came, and the roster had
   * none: an answer that stopped after its first bytes held the sync, or the sign-in screen's names, for as long as the
   * phone kept the line open (measured: one push in 70 s, and nothing in or out). So the limit stays on until the last
   * byte is read. What is limited from the headers on is silence, not the whole: a page of a first sync is up to 2.5 MB,
   * which a weak signal takes minutes over and must be let finish, and each piece that comes starts the wait again. */
  async function readAnswer(res, bound) {
    bound.again(PULL_TIMEOUT_MS);
    const reader = res.body && res.body.getReader && typeof TextDecoder !== 'undefined' ? res.body.getReader() : null;
    if (!reader) return res.json();                      // no way to hear the pieces: the whole of it in that time
    const letters = new TextDecoder();
    let text = '';
    for (let p = await reader.read(); !p.done; p = await reader.read()) {
      bound.again(PULL_TIMEOUT_MS);
      text += letters.decode(p.value, { stream: true });
    }
    return JSON.parse(text + letters.decode());
  }
  /* The sync's request that is out now, a push or a page, or null. Another person's copy opened on this device calls it
   * off (switchTo): its answer is not theirs, and on a slow line their own first sync would wait minutes for it. */
  let wire = null;

  /* WHAT THE LINE CARRIES IN THE TIME A PUSH IS GIVEN (22 Dec 2026). Every push had fifteen seconds, whatever was in
   * it, and one given up on was sent again whole. So a backlog the line could not carry in fifteen seconds never went:
   * sixty saves of 1.5 KB at 6 KB a second, none of them on the server after 100 s, for as long as the app was open.
   *   The next push now holds a quarter of what was given up on, down to one record, and after one that was answered as
   * much as the line has shown it carries in half its time, so a good line is back to full batches in two or three.
   *   A record is never cut. One that is bigger than that has longer in the same proportion, and at the most a minute and
   * the time its bytes need at 2 KB a second, as a photo has (PHOTO_STILL_MS): a small one is given up on in a minute
   * at the most when the server never answers, a megabyte in ten.
   *   A push given up on here may have been taken there. Its records go again as they were, which the server takes as the
   * same write (its replay check). `size` is the records' own, before `base` and `touched` go on them. */
  let pushRoom = PUSH_MAX_BYTES;
  async function sendRecords(records, size) {
    const bound = boundRequest(Math.min(PHOTO_STILL_MS + size / PHOTO_SLOWEST, PUSH_TIMEOUT_MS * Math.max(1, size / pushRoom)));
    const began = Date.now(), gen = copyGen;
    wire = bound;
    try {
      const res = await fetch(baseUrl() + '/push', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ deviceId, records }),
        signal: bound.signal,
      });
      const carries = size * PUSH_TIMEOUT_MS / 2 / Math.max(1, Date.now() - began);
      pushRoom = Math.min(PUSH_MAX_BYTES, Math.max(pushRoom, carries));
      /* Read here, under the limit, and handed on as an answer that is already whole; one that stopped half way fails
       * when it is looked at, as one that cannot be read does, and settles nothing. */
      let j = null, cut = null;
      try { j = await readAnswer(res, bound); } catch (e) { cut = e; }
      const answer = { ok: res.ok, status: res.status, headers: res.headers, clone: () => answer,
        json: async () => { if (cut) throw cut; return j; } };
      return answer;
    } catch (e) {
      if (gen !== copyGen) throw staleCopy();  // called off
      if (bound.signal && bound.signal.aborted) pushRoom = Math.min(pushRoom, size) / 4;
      throw e;                                 // offline, or given up on: the keys stay, and go again
    } finally { bound.clear(); wire = null; }
  }

  let lastRev = parseInt(ls.getItem('lastRev') || '0', 10);
  /* Bumped every time the cursor is rewound (reset(), a widened scope at sign-in).
   * A page requested before a rewind would carry the cursor back past it on
   * landing, and the stores the rewind is there to refetch would stay short for
   * good; pullPage() drops such a page (sameCopy). */
  let rewinds = 0;
  /* Stores fetched LAST, on a cursor of their own.
   *
   * gpsevents is an order of magnitude bigger than everything else put together,
   * and only the owner and supervisor are sent it -- so on exactly the two logins
   * that matter most, the whole app used to wait behind ~40,000 telemetry rows
   * before a single job card appeared. Nothing renders them live either: the live
   * map comes from Sync.fleet(), and these feed a 24-hour count, a 7-day count and
   * a per-bus history, none of which is on the first screen anybody opens.
   *
   * The main drain therefore skips them and its cursor moves past them, which is
   * only safe BECAUSE this second cursor goes back for them afterwards. The two
   * must be reset together for the same reason -- see the scope rewind below. */
  const DEFERRED_STORES = ['gpsevents'];
  let lastRevDeferred = parseInt(ls.getItem('lastRevDeferred') || '0', 10);
  // The first-screen pass's cursor. In memory and never written down: it is a
  // head start, not a record of what this device has.
  let scratchRev = 0;
  /* The re-read's cursor, `{ rev, upTo, checkOld, defer }`, or null: see rereadStep() and readAgainOnce().
   * Stored, so a reload carries on from the page it had reached. */
  let reread = null;
  try {
    const v = JSON.parse(store.getItem(REREAD + ns) || 'null');
    if (v && typeof v.rev === 'number' && typeof v.upTo === 'number' && v.upTo > v.rev) reread = v;
  } catch (e) { reread = null; }
  const saveReread = () => {
    try { if (reread) store.setItem(REREAD + ns, JSON.stringify(reread)); else store.removeItem(REREAD + ns); } catch (e) { /* next tick writes it again */ }
  };
  /* How many revisions the SERVER has. Every pull has carried this since paging
   * was added and nothing has ever read it, so the app could not tell the
   * difference between "this is the total" and "this is the total SO FAR".
   *
   * That is the whole of "the data loads but not fully": nothing goes missing --
   * the screens add up whatever has arrived and present it as final, with no way
   * for anyone to know a figure is still filling in. A number that cannot say
   * whether it is complete is worse than a number that is late. */
  let tableMax = parseInt(ls.getItem('tableMax') || '0', 10);
  /* NULL on a device that has never synced, and the `|| '0'` that used to be
   * here is REV-FLOW F6.
   *
   * A phone fresh out of the box held 0, and 0 is a perfectly good timestamp —
   * it is the epoch. Every reader guards on `== null` or `isNum`, and 0 passes
   * both, so the epoch was rendered as a time. The office is IST, so what a
   * driver's one screen said about a phone that had never sent anything was:
   *
   *     Me       ▸ Last sent 05:30 · Updated 20763 days ago
   *     Today    ▸ "No signal since 05:30. What you see may be out of date."
   *     Attention▸ "No signal since 05:30 am"
   *
   * A time dressed as a fact, which `v2-ux.md §4.1` #12 forbids by name. `null`
   * is the honest value and the one every reader already handles: `me.js`'s
   * `clock(null)` returns null, `figure(null)` is the dash, and the three
   * screens that test `isNum` fall to their own "never" wording. Written back
   * as a number on the first real sync (below), so this is the absence only. */
  /* One parse, for the first read and for every switch of copy (loadCopyState): a rule kept in two places is a rule
   * that drifts. */
  function readSyncedAt() {
    const raw = ls.getItem('lastSyncAt');
    if (raw == null || raw === '') return null;
    const n = parseInt(raw, 10);
    return isFinite(n) && n > 0 ? n : null;
  }
  let lastSyncAt = readSyncedAt();
  let outbox = new Set(JSON.parse(ls.getItem('outbox') || '[]'));
  // Who made each pending change. The outbox is device-wide, so changes one
  // person saved offline (or left unsent at logout) used to go out under whoever
  // signed in next — authorised by their role and stamped with their name. Now a
  // change is only sent under the session of the person who made it; anyone
  // else's waits until they sign in again.
  let outboxBy = JSON.parse(ls.getItem('outboxBy') || '{}');
  /* How many local writes each key has had in this page (markDirty counts them). A SAVE MADE WHILE ITS RECORD'S PUSH
   * IS ON ITS WAY (round 3): the key was already listed, so listing it again did nothing, and the push's answer then
   * took it off the list -- the save stayed on the device and never went (measured: a card closed during its own push
   * reached the server open, and nothing was left to send). push() notes the count when it reads a record and takes
   * the key off only if no write came after. In memory only: what it guards is one push, inside one page. */
  const writeSeq = new Map();
  const savedAt = new Map();                 // every key of `outbox` -> what a word that it is settled must be past (readList)
  let actor = ls.getItem('syncActor') || '';
  // Server clock minus this phone's clock, from the last pull. Evidence stamped
  // with a time (attendance) uses the server's clock, not a phone set back.
  let clockOffset = parseInt(ls.getItem('clockOffset') || '0', 10) || 0;
  // The server's own time at that pull: its clock is never behind this, whatever has been done to this phone's since.
  let serverAt = parseInt(ls.getItem('v2ServerAt') || '0', 10) || 0;
  // Photos captured offline (no server URL yet): map of "store|id|field" -> dataUrl.
  // Re-uploaded when the network returns, then the record is patched to the URL.
  let photoQ = JSON.parse(ls.getItem('photoQueue') || '{}');
  let refusedPhotos = null;                  // fingerprint -> why, of photos the server will never take (photoRefused)
  // Poison quarantine: keys the server keeps rejecting (e.g. malformed record).
  // Skipped on push so one bad record can't wedge the whole outbox.
  let quarantine = JSON.parse(ls.getItem('quarantine') || '{}');
  /* Keys mid-re-apply after a `"stale"` refusal, and how many rounds each has had.
   *
   * Two, then it stops. A record two people are both editing would otherwise push,
   * lose, re-apply and push again for as long as they both keep typing, and an
   * unbounded loop against a live record is a worse failure than the one being
   * fixed. Stored, not held in memory: a reload must not hand a key a fresh budget
   * and start the loop over. */
  const STALE_RETRIES = 2;
  let staleRounds = {};
  try { staleRounds = JSON.parse(ls.getItem('staleRounds') || '{}') || {}; } catch (e) { staleRounds = {}; }
  const saveStaleRounds = () => { try { ls.setItem('staleRounds', JSON.stringify(staleRounds)); } catch (e) { /* ignore */ } };
  let token = ls.getItem('token') || '';
  let lastError = ls.getItem('lastSyncError') || '';
  /* When the server has told us to stop for a while (429 + Retry-After).
   *
   * Without this the answer to "too many requests" was another request four
   * seconds later, for ever — the device would sit at the ceiling, getting
   * nothing done and still costing a request every tick. Kept in storage so a
   * reload does not forget it and start hammering again. */
  let pauseUntil = Number(ls.getItem('syncPauseUntil') || 0) || 0;
  /* Consecutive failed ticks, for the backoff below.
   *
   * The loop retried every four seconds for ever. A server having a bad minute
   * therefore got the same load from every phone in the yard for that whole
   * minute — the shape that turns a blip into an outage, because the retries
   * are what keep it down. Each failure now doubles the wait, up to five
   * minutes, with a little jitter so ninety phones do not come back in step.
   * A single success clears it. */
  let failStreak = 0;
  let lineUps = 0;                           // how often this page has seen the signal come back (lineIsUp)
  const BACKOFF_MAX_MS = 5 * 60 * 1000;
  function backoffMs() {
    if (failStreak < 1) return 0;
    const base = Math.min(4000 * Math.pow(2, failStreak - 1), BACKOFF_MAX_MS);
    return Math.round(base * (0.8 + Math.random() * 0.4));   // ±20% jitter
  }
  /* Feature flags, as the server last reported them. Off unless the server
   * says otherwise, so an unknown flag behaves exactly as the code did before
   * flags existed. */
  let flags = [];
  try { flags = JSON.parse(ls.getItem('featureFlags') || '[]') || []; } catch (e) { flags = []; }
  // Records this device could not write to IndexedDB, by store|id, with how many
  // times it has failed. A record is retried on the next pulls and only given up
  // on after PULL_STORE_TRIES, so one unstorable row cannot stall every later
  // record for ever — but it is never forgotten silently either.
  let pullSkips = {};
  try { pullSkips = JSON.parse(ls.getItem('pullSkips') || '{}') || {}; } catch (e) { pullSkips = {}; }
  const savePullSkips = () => { try { ls.setItem('pullSkips', JSON.stringify(pullSkips)); } catch (e) { /* ignore */ } };
  const PULL_STORE_TRIES = 5;
  let lastErrorAt = Number(ls.getItem('lastSyncErrorAt') || 0) || 0;
  /* WHY the last tick failed, kept beside the message: 'offline' (no network, or
   * no answer), 'error' (the server answered with a failure), 'throttled' (it
   * asked us to wait). Only the first is "No signal" -- audit A1/A5: a refused
   * login and a 500 were both drawn as a missing network. Stored, like the
   * message, so a reload in the middle of a back-off still knows what it is
   * waiting out. A refused session is not here at all: it is `sessionRefused`. */
  let failKind = ls.getItem('syncFailKind') || '';
  /* The server refused the token this device was using (a 401). Not the same
   * fact as "no token": a person who signed in on the device PIN while the
   * server was out of reach has no token and nothing was refused. Boot sends a
   * person back to the PIN pad on THIS, and only on this (audit A2). */
  let sessionRefused = false;
  let status = 'init';            // init | syncing | synced | offline | error | waiting | signedout
  let busy = false, kickTimer = null, pollTimer = null;
  /* ROUND 2B: a newer build of this app is in charge of this device (v2/boot.js, "Moving to a new build"), this page
   * is waiting for a quiet moment to reload onto it, and it must not sync meanwhile -- which is so only when the build
   * in charge keeps this device's records under other rules than this page's files do (another copy contract), or
   * when this page was put together by the worker from before round 2b (it may be files of two builds). A page of an
   * older build must not fill a copy or send under rules the device has moved past (the audit's round-2 point 3, an
   * old tab refilling the first person's copy under the one-copy rules). Any other page that waits keeps syncing as
   * the build it is (the return order of 26 Nov, point 2). What is saved here meanwhile stays on its list and goes
   * from the new build. One way: only the reload ends it. */
  let standing = false;
  function standDown() {
    standing = true;
    clearInterval(pollTimer); pollTimer = null;
    clearTimeout(kickTimer); kickTimer = null;
    stopPhotos();
  }

  /* A TAB FOLLOWS THE DEVICE (the audit's return order of 26 Nov 2026, point 4). One person is signed in on a device
   * at a time, and every tab of it is theirs: measured on round 2 and on the live build, the owner signed out in one
   * tab and the other went on pulling as him, his crew's salaries on its screen, for as long as it stayed open --
   * this tab held the session in memory, and a sign-out forgot it only where it was made.
   *
   * THE DEVICE'S PERSON is what its storage says: the person of the session kept there, or, with no session (a
   * sign-in on the kept PIN, review gap 1), the person who signs this device's edits. THIS TAB'S PERSON is the one it
   * holds in memory, the same way round. When this tab has a person and the device's is another -- somebody signed
   * out, or somebody else signed in, in another tab -- this tab has LEFT: it sends and fetches nothing more (its
   * session and its signer are dropped here, so a request already on the wire lands on nothing: sameCopy), and says
   * so ('left'), and the page reloads, which reads the device as it is now (v2/boot.js, "A tab follows the device").
   * Leaving writes nothing of the device: the session in storage may be the next person's by now. The same person
   * signing in again (a new session, the same id) is not a change. Looked at at the start of every tick, so a tab the
   * browser froze cannot wake and sync as somebody who has left; the page also looks on the storage event for these
   * names, and when the tab comes back into view. */
  const personNames = [OWN.token, OWN.syncActor];
  let hasLeft = false;
  function devicePerson() {
    let t = '', a = '';
    try { t = store.getItem(OWN.token) || ''; a = store.getItem(OWN.syncActor) || ''; } catch (e) { return null; }   // cannot tell: stay
    return t ? t.split('.')[0] : a;
  }
  function leftDevice() {
    if (hasLeft) return true;
    const me = tokenUser() || actor || '';
    if (!me) return false;                    // nobody signed in here: nobody to leave
    const dev = devicePerson();
    return dev !== null && dev !== me;
  }
  function leave() {
    if (hasLeft) return;
    hasLeft = true;
    token = ''; actor = '';                   // this tab's memory only: nothing of the device is written
    clearInterval(pollTimer); pollTimer = null;
    clearTimeout(kickTimer); kickTimer = null;
    stopPhotos();
    setStatus('left');
  }
  // A pull asked for while a tick was already running (a sign-in can land
  // mid-tick): run it as soon as that tick ends rather than four seconds later.
  let pullAfter = false;
  let cbStatus = null, cbApplied = null, cbConflict = null, cbStoreFail = null, cbRefused = null, cbPhotos = null;
  // Asked on every tick while somebody is signed in with no session at all (see tick()).
  let cbNoSession = null;

  /* THE LIST ON THE DEVICE IS THE COPY'S, AND A PERSON'S TABS SHARE IT (22 Dec 2026). A tab keeps what it has to send in
   * memory (`outbox`) and used to write that whole over the stored list, so the other tab's changes went off it: one
   * saved with no signal in a tab that was then closed was on no list, and never sent. It writes its own keys and the
   * rest of the list as it finds it (`others`), less what it has done with since it last wrote (`off`).
   *   A key of its own is let go when the tab that settled it says so, never because the list no longer has it: a tab of
   * an older build writes the list without it. Taken for settled, a change this tab had found on the list as it opened was
   * lost with nobody told, the first day of a new build, when a tab of the old one beside it saved anything (review of
   * 22 Dec). Off the list it goes back on it at the next push (`knocked`).
   *   Every look a tab takes at the records, to send or to settle them, has a number, one more than the last (`v2Looks`),
   * and `v2Settled` is { key: the look that settled it }: a save made here before that look was in what it saw, and a key
   * found on the list is settled by any word later than the one there was of it then. By count and not by the clock, which
   * may be put back in between. Kept, such a key went out again as this tab found the line: a change that had gone hours
   * before, from a copy others had changed since, was refused as older and its person told; and the next save of the
   * record was measured from nothing, so the whole old copy went over what others had written.
   *   What the server refused is the copy's as well (`quarantine`), and the stored one is the truth: each tab kept its
   * own and wrote it over the others', so a refusal was on one tab's list only, and stayed there after its person had
   * sent it again, or thrown it away, in the other. */
  const parseJson = (raw, dflt) => { try { const v = JSON.parse(raw || 'null'); return v == null ? dflt : v; } catch (e) { return dflt; } };
  let listText, doneText, refusedText, doneWith = {}, others = new Set(), knocked = false;
  const off = new Set(), leftBehind = new Set(), SETTLED_KEPT = 500;
  function readRefused() {
    const text = ls.getItem('quarantine');
    if (text !== refusedText) { refusedText = text; quarantine = parseJson(text, {}) || {}; }
  }
  function readList() {
    readRefused();
    const text = ls.getItem('outbox'), done = ls.getItem('v2Settled');
    if (text === listText && done === doneText) return;
    listText = text; doneText = done; doneWith = parseJson(done, {}) || {};
    const l = parseJson(text, []), on = new Set(Array.isArray(l) ? l : []);
    outbox.forEach((k) => {
      if (doneWith[k] > savedAt.get(k)) { outbox.delete(k); savedAt.delete(k); leftBehind.delete(k); }
    });
    knocked = [...outbox].some((k) => !on.has(k));
    others = new Set([...on].filter((k) => !outbox.has(k) && !off.has(k)));
  }
  const looked = () => Number(ls.getItem('v2Looks')) || 0;
  // Storage full: the number stands, and a save made in it stays on the list of the tab that made it.
  const look = () => { try { ls.setItem('v2Looks', String(looked() + 1)); } catch (e) { /* as it says */ } return looked(); };
  const find = (key) => savedAt.set(key, doneWith[key] || 0);       // a key this tab has from the list
  readList(); outbox.forEach(find);
  // This tab's to send from now on.
  function takeUp(key) { outbox.add(key); others.delete(key); off.delete(key); leftBehind.delete(key); savedAt.set(key, looked()); }
  // `asOf`: the look that found these keys settled. Without one, everything saved until now is.
  const saveOutbox = (asOf) => {
    readList();
    const text = JSON.stringify([...outbox, ...others]);
    if (off.size) {                                      // said before the key is off the list, or another tab could look in between
      off.forEach((k) => { delete doneWith[k]; doneWith[k] = asOf || look(); });    // the latest last
      Object.keys(doneWith).slice(0, -SETTLED_KEPT).forEach((k) => { delete doneWith[k]; });
      try { doneText = JSON.stringify(doneWith); ls.setItem('v2Settled', doneText); } catch (e) { doneText = undefined; }
    }
    ls.setItem('outbox', text); listText = text; knocked = false;
    off.clear();
    for (const k of Object.keys(outboxBy)) if (!outbox.has(k)) delete outboxBy[k];
    let by = outboxBy;
    if (others.size) {                                   // whose the others are stays with them
      const was = parseJson(ls.getItem('outboxBy'), {}) || {};
      by = Object.assign({}, outboxBy);
      others.forEach((k) => { if (was[k]) by[k] = was[k]; });
    }
    ls.setItem('outboxBy', JSON.stringify(by));
  };
  // Whether a change of a record waits to be sent, in this tab or another one of this copy: the list read once, for many.
  const waits = () => { readList(); return (key) => outbox.has(key) || others.has(key); };
  /* A TAB THAT WAS CLOSED LEAVES ITS CHANGES ON THE LIST, and the tab still open sends them: a key that was there, and
   * nobody's here, all through half a minute of this tab's good ticks (`good`; a failed one starts the wait again, the
   * other tab being as cut off as this one). Not one the server has refused: its person has been told. Nor one with a
   * photo of its own still to go (push): the photo is on that tab's waiting list, or on the next opening's. */
  const LEFT_BEHIND_MS = 30000;
  const seenThere = new Map();
  function lookAtOthers(good) {
    if (!good) { seenThere.clear(); return; }
    readList();
    seenThere.forEach((t, k) => { if (!others.has(k)) seenThere.delete(k); });
    if (!others.size) return;
    const at = Date.now(), by = parseJson(ls.getItem('outboxBy'), {}) || {};
    others.forEach((k) => {
      if (quarantine[k]) return;
      if (!seenThere.has(k)) { seenThere.set(k, at); return; }
      if (Math.abs(at - seenThere.get(k)) < LEFT_BEHIND_MS) return;
      outbox.add(k); others.delete(k); find(k); leftBehind.add(k); seenThere.delete(k);
      if (by[k]) outboxBy[k] = by[k];
    });
  }
  /* A key leaving the outbox has nothing pending, so it owns neither a base
   * snapshot nor a retry budget any more. Left behind, the base would make the
   * next edit to that record measure against a state two saves old and a later
   * re-apply would put back a value somebody had already corrected; the budget
   * would make an unrelated collision months later start at round three. */
  const dropKey = (key) => {
    outbox.delete(key); others.delete(key); off.add(key); savedAt.delete(key);      // off the stored list too, whichever tab put it there
    if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }
    const i = key.indexOf('|');
    if (i > 0 && DB.untouch) { try { DB.untouch(key.slice(0, i), key.slice(i + 1)); } catch (e) { /* local note only */ } }
  };
  /* WHAT THIS COPY STILL OWES THE SERVER, for v2/db.js (DB.owes, handed over in start()): every key on its "to send"
   * list or its refused one. A snapshot v2/db.js holds for any other key is a left-over, never the base of a new
   * change (v2/db.js, _owed). Read from storage too, not only from memory: another tab of the same copy lists its own
   * saves there, and the base of its pending change must stand. */
  function owedKeys() {
    readList();
    return new Set([...outbox, ...others, ...Object.keys(quarantine)]);
  }
  const owes = (storeName, id) => {
    const key = storeName + '|' + id;
    return waits()(key) || !!quarantine[key];
  };
  /* ...and whether what the server refused of it is still in this device's row, whose stamp is `stamp`: a pull writes the
   * server's copy over a refused change of a record that says nothing of what was changed (v2/pullapply.js), and the next
   * save of it is then made on that copy. The refusal keeps the stamp its change was sent under (`of`). */
  const replaced = (storeName, id, stamp) => {
    const q = quarantine[storeName + '|' + id];
    return !!q && q.of > 0 && q.of !== stamp;
  };
  /* The snapshots an earlier build wrote for every record it pulled, dropped once at start and at each switch of copy
   * (v2/db.js keepBases): left alone, the store keeps one for every job card, bus, crew member, component and gate
   * check ever pulled, and nothing reads them. Off the tap path, and a failure leaves them for the next start: a
   * left-over can never be a new change's base whether it is dropped or not. */
  function dropLeftoverBases() {
    if (!DB.keepBases) return;
    try { DB.keepBases(owedKeys, DB.gen ? DB.gen() : undefined).catch(() => {}); } catch (e) { /* the next start */ }
  }
  const tokenUser = () => (token ? token.split('.')[0] : '');
  /* When the session runs out, in ms, read from the token itself (`uid.exp.sig`,
   * exp in seconds -- sync_server.py's _make_token). 0 when there is no token or
   * it cannot be read. Audit A2: the user id was taken out of the token and the
   * expiry beside it never looked at, so a device opened the next morning into
   * yesterday's screens on a session that had already died. */
  const tokenExpiry = () => {
    const p = token ? token.split('.') : [];
    const exp = p.length === 3 ? Number(p[1]) : NaN;
    return isFinite(exp) && exp > 0 ? exp * 1000 : 0;
  };
  /* THE WAITING LIST CAN NEVER BREAK A SAVE (round 3, returned: audit point 1.3). It is written whole to localStorage,
   * which holds about five million characters for everything, and a fourth phone photo taken with no signal was
   * refused there (QuotaExceededError), unhandled: the card held the photo but was never drawn again, and Close said a
   * photo was missing. The list in memory is the one that is sent, so a refused write loses nothing while the page is
   * open: the photo is kept, sent, and the list written again once there is room. The person is told once, in words
   * (onPhotos('full'), said by the frame). Photos are small now (v2/ui/photos.js), so this is the last line, not the
   * usual path. */
  let photosFullSaid = false;
  const savePhotoQ = () => {
    try { ls.setItem('photoQueue', JSON.stringify(photoQ)); return true; } catch (e) {
      if (!photosFullSaid && cbPhotos) { photosFullSaid = true; try { cbPhotos('full'); } catch (er) { /* the next one says it */ } }
      return false;
    }
  };
  // After a change of it, made on the list as it is stored (readRefused).
  const saveQuarantine = () => { const text = JSON.stringify(quarantine); ls.setItem('quarantine', text); refusedText = text; };

  /* Stores to read again from the start, one at a time, behind the cursor: [{ store, rev }]. A change its author
   * discarded (discard()) is taken off the device, and the server's copy comes back with this; so do the records the
   * move to per-person copies took out of a copy (settleCopies). One page a tick, after the tick's own work, like the
   * re-read. Kept per copy. One with a `key` is the copy a pull left out for that record's waiting change (noteLeftOut):
   * read from there on, and only if the change is refused (refetchStep). */
  let refetch = (parseJson(ls.getItem('v2Refetch'), []) || []).filter((j) => j && typeof j.store === 'string' && typeof j.rev === 'number');
  const saveRefetch = () => { try { if (refetch.length) ls.setItem('v2Refetch', JSON.stringify(refetch)); else ls.removeItem('v2Refetch'); } catch (e) { /* next tick */ } };
  function addRefetch(storeName) {
    if (!STORES.includes(storeName) || refetch.some((j) => !j.key && j.store === storeName && j.rev === 0)) return;
    // The newest first: a record just taken off the device is missed now; one of a store's whole re-read can wait a tick.
    refetch = [{ store: storeName, rev: 0 }].concat(refetch.filter((j) => j.store !== storeName));
    saveRefetch();
  }

  /* Read every per-copy name again, for the copy `ns` now names: what a switch to another person's copy does to the
   * engine's memory. (The first read, at load, is the initialisers above.) */
  function loadCopyState() {
    lastRev = parseInt(ls.getItem('lastRev') || '0', 10) || 0;
    lastRevDeferred = parseInt(ls.getItem('lastRevDeferred') || '0', 10) || 0;
    tableMax = parseInt(ls.getItem('tableMax') || '0', 10) || 0;
    lastSyncAt = readSyncedAt();
    outbox = new Set(); listText = doneText = refusedText = undefined; off.clear(); savedAt.clear(); seenThere.clear(); leftBehind.clear();
    readList();
    outbox = others; others = new Set(); outbox.forEach(find);
    outboxBy = parseJson(ls.getItem('outboxBy'), {}) || {};
    photoQ = parseJson(ls.getItem('photoQueue'), {}) || {};
    refusedPhotos = null;                    // this copy's refused photos, read when first asked (photoRefused)
    staleRounds = parseJson(ls.getItem('staleRounds'), {}) || {};
    pullSkips = parseJson(ls.getItem('pullSkips'), {}) || {};
    const rr = parseJson(store.getItem(REREAD + ns), null);
    reread = rr && typeof rr.rev === 'number' && typeof rr.upTo === 'number' && rr.upTo > rr.rev ? rr : null;
    refetch = (parseJson(ls.getItem('v2Refetch'), []) || []).filter((j) => j && typeof j.store === 'string' && typeof j.rev === 'number');
    scratchRev = 0;
    readAgainOnce();
    readNewStores();
  }

  /* ---------- the copies on this device: one per person (audit A3, round 2) ----------------------------------------
   *
   * A sign-in opens the person's OWN copy -- their database, their "to send" list, their refusals, their cursor -- and
   * nobody else's work is in it, so nobody's unsent or refused work can wipe, seal or block it. A person coming back
   * carries on from their own cursor. A new person's copy starts empty and is filled under their own session, so
   * nobody reads rows fetched for somebody else (REV-AUTH F1, which the old one-copy rebuild was protecting). */
  const writeCopies = (c) => { try { store.setItem(COPIES, JSON.stringify(c)); } catch (e) { /* storage full: tried again at the next switch */ } };
  // Is the copy whose names carry this suffix holding work: anything waiting, refused, or a photo waiting to go?
  function holdsWork(sfx) {
    const n = (k) => (OWN[k] || k) + (sfx || '');
    const list = parseJson(store.getItem(n('outbox')), []);
    return (Array.isArray(list) && list.length > 0)
      || Object.keys(parseJson(store.getItem(n('quarantine')), {}) || {}).length > 0
      || Object.keys(parseJson(store.getItem(n('photoQueue')), {}) || {}).length > 0;
  }
  // Has anything been fetched into the first database? A copy of unknown provenance must not be given to anybody.
  const firstFetched = () => (parseInt(store.getItem((OWN.lastRev) + '') || '0', 10) || 0) > 0
    || (parseInt(store.getItem(OWN.tableMax) || '0', 10) || 0) > 0;
  let copyGen = 0;
  /* WHICH COPIES A TAB HAS OPEN. Each tick marks the open copy (`v2Live:<database>` = now) and a switch away unmarks
   * it, so the cap below never removes a copy another tab still has open: removing it would delete the database
   * under that tab, whose next save would then land in a fresh, empty one. Three minutes covers a background tab,
   * whose timers the browser slows to once a minute. */
  const LIVE = 'v2Live:';
  const LIVE_MS = 3 * 60 * 1000;
  const BASE_RETIRED = 'v2FirstRetired';
  function beat() { try { store.setItem(LIVE + (DB.name ? DB.name() : FIRST_DB), String(Date.now())); } catch (e) { /* full: the cap waits */ } }
  function switchTo(e) {
    try { store.removeItem(LIVE + (DB.name ? DB.name() : FIRST_DB)); } catch (err) { /* gone */ }
    if (DB.use) DB.use(e.db);
    ns = e.ns || '';
    loadCopyState();
    rewinds++;                                  // a page asked for the copy before is not this copy's (sameCopy)
    copyGen++;                                  // nor is an answer to a push made from it (push, flushPhotos)
    stopPhotos();                               // a picture on its way was the copy before's: it stays on that list
    if (wire && wire.stop) wire.stop();         // and so do the records of a push on its way; a page is asked for again
    pullAfter = false;
    beat();
    unsentReady = requeueUnsent().catch(() => {});   // this copy's photos marked as not sent, back on its list
    dropLeftoverBases();                        // this copy's left-over snapshots, as at start
  }
  /* Open this person's own copy. Synchronous, so Sync.login() can do it BEFORE the person's session exists -- a pull
   * or push started for them then reads and writes their copy and nobody else's. Idempotent: Cache.scopeTo() calls it
   * again at Boot.enter(), which is also the only call on a sign-in on the PIN kept on the device (no server).
   *   'same'     their copy is the open one
   *   'opened'   their copy was on the device: back where they left it, nothing to download again
   *   'claimed'  a device nobody has used (the first database, nothing ever fetched into it, nothing waiting)
   *   'created'  a new copy of their own, empty: their first sign-in here downloads it */
  function useCopy(uid) {
    const who = uid ? String(uid) : '';
    if (!who) return { action: 'none' };
    if (!inStep()) throw outOfStep();
    if (store.getItem(MOVED) == null) throw new Error('this device has not moved to a copy per person yet: it opens nobody\'s copy until the page is reloaded');
    const cur = store.getItem(REPLICA) || '';
    const copies = copiesNow() || {};
    let e = copyEntry(who);
    let action;
    if (e && who === cur) {
      if (DB.name && DB.name() !== e.db) switchTo(e);
      action = 'same';
    } else if (e) {
      action = 'opened';
    } else {
      const firstHeld = Object.keys(copies).some((k) => copies[k] && copies[k].db === FIRST_DB)
        || (!!cur && !copies[cur] && cur !== who);
      if (!firstHeld && !firstFetched() && !holdsWork('') && !store.getItem(BASE_RETIRED)) { e = { db: FIRST_DB, ns: '' }; action = 'claimed'; }
      /* A NEW name for every new copy, never one used before: a removal of an older copy that another tab held up is
       * still waiting to happen, and it must not land on this one. */
      else { e = { db: FIRST_DB + ':' + who + ':' + Date.now().toString(36), ns: ':' + who }; action = 'created'; }
    }
    const fromDb = DB.name ? DB.name() : FIRST_DB;
    /* Leaving the database of sign-in names a removed copy left (removeCopy): nobody's, and listed to go since it was
     * made, so once it is no longer the one in use it goes -- after this person's new copy has taken the names from
     * it (Cache.scopeTo, `fresh`), at the next chance (deleteDoomed). */
    if (isAnon(fromDb)) {
      if (store.getItem(ANON) === fromDb) { try { store.removeItem(ANON); } catch (err) { /* gone */ } }
      forgetNames(ANON_NS);
    }
    const next = Object.assign({}, copies);
    // The copy that was open before the record of copies existed is recorded too, so it is never taken for nobody's.
    if (cur && cur !== who && !next[cur]) { const was = copyEntry(cur); if (was) next[cur] = Object.assign({}, was, { used: Date.now() - 1 }); }
    next[who] = Object.assign({}, e, { used: Date.now() });
    if (action === 'created' || action === 'claimed') next[who].fresh = fromDb;   // Cache.scopeTo seeds its roster
    writeCopies(next);
    if (action !== 'same') {
      try { store.setItem(REPLICA, who); } catch (err) { /* the record of copies says it too */ }
      switchTo(next[who]);
    }
    return { action, db: next[who].db, from: cur && cur !== who ? cur : '' };
  }
  function copies() { return clone2(copiesNow() || {}); }
  const clone2 = (o) => JSON.parse(JSON.stringify(o));
  // A note on one copy's entry (`null` takes a field away): its roster seeded (`fresh`).
  function copyNote(uid, patch) {
    const c = copiesNow();
    if (!c || !c[uid] || !patch) return false;
    Object.keys(patch).forEach((k) => { if (patch[k] == null) delete c[uid][k]; else c[uid][k] = patch[k]; });
    writeCopies(c);
    return true;
  }
  /* Every per-copy name of the copy with this suffix goes: what is left of a copy that is removed from the device. */
  function forgetNames(sfx) {
    PER_COPY.forEach((k) => { try { store.removeItem((OWN[k] || k) + sfx); } catch (e) { /* gone */ } });
    try { store.removeItem(REREAD + sfx); } catch (e) { /* gone */ }
  }
  const isAnon = (name) => typeof name === 'string' && name.indexOf(FIRST_DB + ANON_NS + ':') === 0;
  /* A copy comes off the record, with every name it had here: after this nothing on the device names it, and nobody
   * is given its name again. Its database is listed to go (doom) and goes at the next chance (deleteDoomed). */
  function forgetCopy(uid, e) {
    forgetNames(e.ns || '');
    const after = copiesNow() || {};
    if (after[uid] && after[uid].db === e.db) { delete after[uid]; writeCopies(after); }
    try { store.removeItem(LIVE + e.db); } catch (err) { /* gone */ }
    if (e.db === FIRST_DB) { try { store.setItem(BASE_RETIRED, String(Date.now())); } catch (err) { /* claimed again: still a new copy's */ } }
    doom(e.db);
  }
  function doom(name) {
    if (!name) return;
    const list = parseJson(store.getItem(DOOMED), []);
    const l = Array.isArray(list) ? list : [];
    if (l.indexOf(name) < 0) { l.push(name); try { store.setItem(DOOMED, JSON.stringify(l)); } catch (err) { /* full: left on the disk, named by nothing */ } }
  }
  /* Every database listed to go, deleted now -- never the open one, one the record of copies names, nor the sign-in
   * names in use. A delete another tab holds up (or the browser refuses) stays listed and is tried again at the next
   * chance: the next sign-in. Never waits on that tab: DB.deleteNamed answers false at once when it is held up. */
  async function deleteDoomed() {
    const list = parseJson(store.getItem(DOOMED), []);
    if (!Array.isArray(list) || !list.length || !DB.deleteNamed) return [];
    const c = copiesNow() || {};
    const keep = new Set(Object.keys(c).map((u) => c[u] && c[u].db).concat([DB.name ? DB.name() : FIRST_DB, store.getItem(ANON) || '']));
    const done = [];
    for (const n of list) {
      if (keep.has(n)) continue;
      let ok = false;
      try { ok = await DB.deleteNamed(n); } catch (err) { ok = false; }
      if (ok) done.push(n);
    }
    const left = (parseJson(store.getItem(DOOMED), []) || []).filter((n) => done.indexOf(n) < 0 && !keepNamed(n));
    try { if (left.length) store.setItem(DOOMED, JSON.stringify(left)); else store.removeItem(DOOMED); } catch (err) { /* tried again */ }
    return done;
  }
  // A name the record of copies uses again cannot be on the list (names are never reused); this is the belt to that.
  function keepNamed(n) { const c = copiesNow() || {}; return Object.keys(c).some((u) => c[u] && c[u].db === n); }

  /* THE CAP AND THE AGE: at most `max` copies on the device, and none that has not been opened (a sign-in, or a
   * session restored) for `maxAgeMs`. The ones opened longest ago go first -- never the open one, never one still
   * holding unsent work, refused work or a photo waiting to go, whatever the cap or the age (round 2), and never one
   * another tab still has open. A PC clock gone wrong may make every copy look old: that costs their people one
   * download each, and no work, which is never judged by the clock. */
  async function evictCopies(max, maxAgeMs) {
    const c = copiesNow();
    if (!c) return [];
    const cur = store.getItem(REPLICA) || '';
    const now = Date.now();
    const free = Object.keys(c).filter((u) => u !== cur && c[u] && !holdsWork(c[u].ns || ''))
      .sort((a, b) => (Number(c[a].used) || 0) - (Number(c[b].used) || 0));
    const gone = [];
    for (const u of free) {
      const all = copiesNow() || {};
      const e = all[u];
      if (!e || holdsWork(e.ns || '')) continue;
      const old = maxAgeMs > 0 && now - (Number(e.used) || 0) > maxAgeMs;
      if (Object.keys(all).length <= max && !old) break;            // oldest first: the rest are newer still
      if (now - (Number(store.getItem(LIVE + e.db)) || 0) < LIVE_MS) continue;   // open in another tab
      forgetCopy(u, e);
      gone.push(u);
    }
    if (gone.length) await deleteDoomed();
    return gone;
  }

  /* A person's copy, removed at a sign-out they chose, when their role is on cache.js's REMOVE_ON_SIGN_OUT -- unless
   * something of theirs exists only on this device: unsent work, a refused record, a photo waiting to go. Then the
   * WHOLE copy stays, and the same test runs at their next sign-out. A session that ended by itself (A2) is not a
   * sign-out and never comes here.
   *
   * The sign-in names outlive the copy, in a database that is nobody's (`ANON`), which the sign-in screen reads until
   * somebody signs in. A save of theirs that was already on its way into the copy lands, and is listed on it, before
   * the copy is judged (DB.quiet). Never hangs: a delete another tab holds up is listed and tried again. */
  async function removeCopy(uid) {
    if (!inStep()) return { action: 'kept', why: 'out of step' };
    const who = uid ? String(uid) : '';
    const e = copyEntry(who);
    if (!e) return { action: 'none' };
    if (holdsWork(e.ns || '')) return { action: 'kept', why: 'work' };
    if ((DB.name ? DB.name() : FIRST_DB) === e.db) {
      const names = FIRST_DB + ANON_NS + ':' + Date.now().toString(36);
      doom(names);                               // listed to go from the start: it stays only while it is in use
      if (DB.putIn) await DB.putIn(names, await signInNames(e.db));
      // Unless somebody signed in meanwhile (their copy is open now, and the names are not needed).
      if ((DB.name ? DB.name() : FIRST_DB) === e.db && (store.getItem(REPLICA) || '') === who) {
        // (Any earlier names database was listed to go when it was made; once this one is in use, it goes.)
        try { store.setItem(ANON, names); } catch (err) { /* full: the copy stays, as below */ }
        if (store.getItem(ANON) !== names) return { action: 'kept', why: 'storage' };
        try { store.removeItem(REPLICA); } catch (err) { /* removing never needs room */ }
        switchTo({ db: names, ns: ANON_NS });
      }
    }
    const settled = DB.quiet ? await DB.quiet(e.db, 5000) : true;
    if (!settled || holdsWork(e.ns || '')) return { action: 'kept', why: 'work' };
    // Back already (they signed in again while this ran), or the copy was never left: it is theirs, and open.
    if ((store.getItem(REPLICA) || '') === who || (DB.name ? DB.name() : FIRST_DB) === e.db) return { action: 'kept', why: 'open' };
    const still = copiesNow() || {};
    if (!still[who] || still[who].db !== e.db) return { action: 'none' };
    forgetCopy(who, e);
    await deleteDoomed();
    return { action: 'removed' };
  }
  // What the sign-in screen needs, and nothing else: each person's id, name and role, and the garage's own name.
  async function signInNames(dbName) {
    const out = { users: [], meta: [] };
    try {
      ((DB.rowsIn ? await DB.rowsIn(dbName, 'users') : []) || []).forEach((u) => {
        if (!u || u.id == null || u._deleted) return;
        out.users.push({ id: String(u.id), name: u.name == null ? '' : String(u.name), role: u.role == null ? '' : String(u.role), updatedAt: 1 });
      });
      ((DB.rowsIn ? await DB.rowsIn(dbName, 'meta') : []) || []).forEach((m) => {
        if (!m || m.key !== 'garage') return;
        out.meta.push({ key: 'garage', name: m.name == null ? '' : String(m.name), biz: m.biz == null ? '' : String(m.biz), updatedAt: 1 });
      });
    } catch (err) { /* no names: the sign-in screen asks the server for them (v2/login.js askRoster) */ }
    return out;
  }
  /* The other half of the hand-over (takeOwnState, at the top), awaited by
   * Boot.start() before anything can be pushed and before a sign-in counts what
   * this device owes (Cache.scopeTo): of what was copied from the shared list,
   * keep only what is this app's -- a key whose record this app's own database
   * holds, a photo its own copy carries inline. The rest is the old app's work.
   * It comes off THIS app's list only and stays on the old app's, untouched,
   * for the old app to send. (Before the hold, this app's push dropped such a
   * key from the shared list as "row vanished": that is how the old app's
   * unsent work was lost on a PC that ran both -- STAGE-1-CHECK.md, gap 2.)
   * Every store is read first and then all of it applied: a read that fails
   * changes nothing, and it is tried again at the next start. */
  async function settleOwn() {
    let mark = null;
    try { mark = JSON.parse(store.getItem(HANDOVER) || 'null'); } catch (e) { mark = null; }
    if (!mark || mark.settled) return 0;
    const split = (k) => {
      const i = k.indexOf('|');
      const st = i > 0 ? k.slice(0, i) : '';
      return STORES.includes(st) ? { st, id: k.slice(i + 1) } : null;
    };
    const keys = [...new Set([...outbox, ...Object.keys(quarantine)])];
    const photos = Object.keys(photoQ).map((qk) => {
      const p = qk.split('|');
      return { qk, st: p[0], id: p[1], field: p[2] };              // see queuePhoto: one entry per photo
    });
    const ids = {};
    const ask = (st, id) => { if (STORES.includes(st) && id) (ids[st] = ids[st] || new Set()).add(id); };
    keys.forEach((k) => { const w = split(k); if (w) ask(w.st, w.id); });
    photos.forEach((p) => ask(p.st, p.id));
    const have = {};
    try {
      for (const st of Object.keys(ids)) {
        const got = DB.bulkRawGet ? await DB.bulkRawGet(st, [...ids[st]]) : null;
        if (!got) return 0;                                 // cannot tell: leave it all as it is
        have[st] = got;
      }
    } catch (e) { return 0; }
    const rec = (st, id) => (have[st] && have[st][id]) || null;
    const notMine = keys.filter((k) => { const w = split(k); return !w || !rec(w.st, w.id); });
    const notMinePhotos = photos.filter((p) => {
      const r = rec(p.st, p.id);
      const v = r ? r[p.field] : undefined;
      const url = photoQ[p.qk];
      return !(Array.isArray(v) ? v.indexOf(url) >= 0 : (typeof v === 'string' && v === url));
    }).map((p) => p.qk);
    readRefused();
    for (const k of notMine) {
      outbox.delete(k); off.add(k); delete outboxBy[k]; delete quarantine[k];
      if (staleRounds[k] !== undefined) delete staleRounds[k];
    }
    for (const qk of notMinePhotos) delete photoQ[qk];
    if (notMine.length) { saveOutbox(); saveQuarantine(); saveStaleRounds(); }
    if (notMinePhotos.length) savePhotoQ();
    mark.settled = true;
    mark.notMine = notMine.length;
    mark.notMinePhotos = notMinePhotos.length;
    try { store.setItem(HANDOVER, JSON.stringify(mark)); } catch (e) { /* done again next start, to the same result */ }
    return notMine.length;
  }
  /* ONCE PER DEVICE: from the one shared copy to a copy per person (audit A3, round 2). Awaited by Boot.start()
   * after settleOwn() and before anybody is signed in or anything is pushed.
   *
   * Until round 2 this app kept ONE copy on a device, for the person in `v2ReplicaFor`, and ONE "to send" list for
   * everybody who used it, each change marked with its author. The copy stays where it is, as that person's, under
   * the names it already has -- nothing of theirs moves, and they download nothing again. Everybody else's waiting
   * and refused work moves to a copy of their own: the records and the bases their changes are measured against are
   * copied into their database FIRST, then the work goes on their own list, and only then off the shared one -- so a
   * failure part-way leaves everything where it was, and the next start does it again. The moved records then leave
   * the first person's copy (they were the other person's changes, which the server does not have) and that copy
   * reads those stores again behind the cursor, for the server's copies. A change with no author was sent under
   * whoever signed in; it stays with the first copy's person. */
  const MOVED = 'v2CopiesMoved';
  /* Has anybody but `uid` used this app on this device? Any trace counts: their work on the shared list (`movers`), a
   * session or a signer left for them, the recent names on the sign-in screen (both apps write them at every
   * sign-in, so this over-counts -- which costs one download, never a leak). NOT the PINs kept on the device: the old
   * app keeps every crew member's PIN on a manager's PC (app.js keepCrewPins) -- measured, 164 of them on a PC only
   * the owner had used -- so they say nothing about who has used it. */
  function someoneElse(uid, movers) {
    const other = (id) => !!id && String(id) !== String(uid);
    if (movers && movers.length) return true;
    if (other(String(store.getItem(OWN.token) || '').split('.')[0])) return true;
    if (other(store.getItem(OWN.syncActor))) return true;
    const recent = parseJson(store.getItem('gs-recent'), []);
    return Array.isArray(recent) && recent.some(other);
  }
  async function settleCopies(keepStores) {
    if (store.getItem(MOVED) != null) return 0;
    if (!inStep()) return -2;                            // not recorded: done whole at the next start with the right db.js
    const owner = store.getItem(REPLICA) || '';
    const n = (k) => (OWN[k] || k);                       // the first copy's names (no suffix)
    const list = parseJson(store.getItem(n('outbox')), []);
    const by = parseJson(store.getItem(n('outboxBy')), {}) || {};
    const refused = parseJson(store.getItem(n('quarantine')), {}) || {};
    const photos = parseJson(store.getItem(n('photoQueue')), {}) || {};
    const rounds = parseJson(store.getItem(n('staleRounds')), {}) || {};
    const keys = [...new Set([].concat(Array.isArray(list) ? list : [], Object.keys(refused)))];
    const moving = {};
    keys.forEach((k) => { const a = by[k] || owner; if (a && a !== owner) (moving[a] = moving[a] || []).push(k); });
    const movers = Object.keys(moving);
    const c = copiesNow() || {};
    if (owner && !c[owner] && !Object.keys(c).some((u) => c[u] && c[u].db === FIRST_DB)) c[owner] = { db: FIRST_DB, ns: '', used: Date.now() };
    try {
      for (const uid of movers) {
        const e = c[uid] || { db: FIRST_DB + ':' + uid + ':' + Date.now().toString(36), ns: ':' + uid, used: 0 };
        // On the record BEFORE its database is made: a move that stops after this never leaves a database that
        // nothing names. The next start uses the same one again (or the cap removes it, empty).
        c[uid] = e;
        writeCopies(c);
        const theirs = moving[uid];
        if (DB.copyRows) await DB.copyRows(FIRST_DB, e.db, theirs);
        // Their own list, added to whatever their copy already holds.
        const m = (k) => (OWN[k] || k) + (e.ns || '');
        const ob = new Set(parseJson(store.getItem(m('outbox')), []) || []);
        const obBy = parseJson(store.getItem(m('outboxBy')), {}) || {};
        const q = parseJson(store.getItem(m('quarantine')), {}) || {};
        const pq = parseJson(store.getItem(m('photoQueue')), {}) || {};
        const sr = parseJson(store.getItem(m('staleRounds')), {}) || {};
        theirs.forEach((k) => {
          if ((Array.isArray(list) ? list : []).indexOf(k) >= 0) ob.add(k);
          obBy[k] = uid;
          if (refused[k]) q[k] = refused[k];
          if (rounds[k] !== undefined) sr[k] = rounds[k];
          Object.keys(photos).forEach((qk) => { if (qk.indexOf(k + '|') === 0) pq[qk] = photos[qk]; });
        });
        store.setItem(m('outbox'), JSON.stringify([...ob]));
        store.setItem(m('outboxBy'), JSON.stringify(obBy));
        store.setItem(m('quarantine'), JSON.stringify(q));
        store.setItem(m('photoQueue'), JSON.stringify(pq));
        store.setItem(m('staleRounds'), JSON.stringify(sr));
        c[uid] = e;
        writeCopies(c);
      }
    } catch (err) { return -1; }                         // nothing is taken off the shared list: next start, again
    const moved = [].concat.apply([], movers.map((u) => moving[u]));
    if (moved.length) {
      const gone = new Set(moved);
      const left = (Array.isArray(list) ? list : []).filter((k) => !gone.has(k));
      const leftBy = {}; Object.keys(by).forEach((k) => { if (!gone.has(k)) leftBy[k] = by[k]; });
      const leftQ = {}; Object.keys(refused).forEach((k) => { if (!gone.has(k)) leftQ[k] = refused[k]; });
      const leftP = {}; Object.keys(photos).forEach((qk) => { const k = qk.split('|').slice(0, 2).join('|'); if (!gone.has(k)) leftP[qk] = photos[qk]; });
      const leftR = {}; Object.keys(rounds).forEach((k) => { if (!gone.has(k)) leftR[k] = rounds[k]; });
      store.setItem(n('outbox'), JSON.stringify(left));
      store.setItem(n('outboxBy'), JSON.stringify(leftBy));
      store.setItem(n('quarantine'), JSON.stringify(leftQ));
      store.setItem(n('photoQueue'), JSON.stringify(leftP));
      store.setItem(n('staleRounds'), JSON.stringify(leftR));
      // Out of the first copy, and read again from the server there.
      try { if (DB.dropRows) await DB.dropRows(FIRST_DB, moved); } catch (err) { /* left: the next pull decides them */ }
      const stores = [...new Set(moved.map((k) => k.slice(0, k.indexOf('|'))))];
      const rf = parseJson(store.getItem(n('v2Refetch')), []) || [];
      stores.forEach((st) => { if (STORES.includes(st) && !rf.some((j) => j && !j.key && j.store === st && j.rev === 0)) rf.push({ store: st, rev: 0 }); });
      store.setItem(n('v2Refetch'), JSON.stringify(rf));
      if (ns === '') loadCopyState();
    }
    /* A first copy with NO owner that something was fetched into is nobody's to give to anybody (REV-AUTH F1: rows
     * of unknown provenance). The old one-copy rebuild emptied it at the next sign-in; with a copy per person nobody
     * would ever open it again, so it is emptied here, but for the sign-in names and any unsent work still on its
     * list, and set back to nothing fetched -- the first person to sign in then has it as on a new device.
     *
     * So is a copy WITH an owner that a second person may have filled (the audit session's point of 24 Nov). The
     * live build's hand-over, held for the marked person's unsent work, still let the next person's sign-in fill the
     * copy with what the server sends THAT person, and left the mark where it was. Measured on the 100-bus copy: a
     * mechanic's copy, adopted as it stood, held 114 crew records, about 38,400 GPS events and 62 other people's
     * check-ins, none of which the server sends a mechanic. So any trace of a second person on the device
     * (someoneElse) empties it the same way, but for the marked person's own waiting and refused records, and that
     * person downloads it once. A device only one person has used keeps its copy as it stands. */
    let orphan = false, mixed = false;
    if ((!owner || someoneElse(owner, movers)) && firstFetched() && Array.isArray(keepStores) && keepStores.length && DB.keepOnly) {
      const left = parseJson(store.getItem(n('outbox')), []);
      const leftQ = parseJson(store.getItem(n('quarantine')), {}) || {};
      try {
        await DB.keepOnly(FIRST_DB, keepStores, [...new Set([].concat(Array.isArray(left) ? left : [], Object.keys(leftQ)))]);
        ['lastRev', 'lastRevDeferred', 'tableMax', 'pullScope', 'readScope', 'pullSkips', 'lastSyncAt', 'v2Refetch']
          .forEach((k) => { try { store.removeItem(n(k)); } catch (e) { /* gone */ } });
        try { store.removeItem(REREAD); } catch (e) { /* gone */ }
        if (ns === '') loadCopyState();
        if (owner) mixed = true; else orphan = true;
      } catch (err) { return -1; }                       // left as it was: tried again at the next start
    }
    writeCopies(c);
    store.setItem(MOVED, JSON.stringify({ at: Date.now(), owner, moved: moved.length, to: movers, orphan, mixed }));
    return moved.length;
  }

  /* ---------- refused records, one by one (audit A3 option 3) ------------------------------------------------------
   * Each record the server would not take, on the open copy's list, with the server's own reason; and a go or a hold
   * left out here because its gate check had moved on, with this build's (refuseStep). Its author can send it again
   * (retry), fix it and save it again (markDirty: a new version is tried again), or discard it. */
  function refused() {
    readList();
    const by = parseJson(ls.getItem('outboxBy'), {}) || {};
    return Object.keys(quarantine).map((k) => {
      const i = k.indexOf('|');
      const q = quarantine[k] || {};
      return { key: k, store: i > 0 ? k.slice(0, i) : '', id: i > 0 ? k.slice(i + 1) : k,
               reason: q.reason || 'refused', status: q.status || 0, at: q.at || 0, by: outboxBy[k] || by[k] || '', fields: q.fields || null };
    }).sort((a, b) => (b.at || 0) - (a.at || 0));
  }
  // Send this one again: off the refused list, on the "to send" list (an older build took a lone refusal off it).
  function retry(key) {
    const k = String(key || '');
    readList();
    if (!quarantine[k]) return false;
    delete quarantine[k];
    if (staleRounds[k] !== undefined) { delete staleRounds[k]; saveStaleRounds(); }
    takeUp(k);
    if (!outboxBy[k] && actor) outboxBy[k] = actor;
    saveQuarantine(); saveOutbox();
    kick();
    return true;
  }
  /* Its author throws the change away: off both lists, its photos with it, and off this device -- and that store is
   * read again from the start, so the server's copy of the record comes back (or, for a record the server never
   * had, nothing does). Only on its author's own list; somebody else's work is not theirs to discard. */
  async function discard(key) {
    const k = String(key || '');
    const i = k.indexOf('|');
    if (i <= 0 || !STORES.includes(k.slice(0, i))) return false;
    readList();
    if (!outbox.has(k) && !quarantine[k]) return false;
    const me = actor || tokenUser(), by = outboxBy[k] || (parseJson(ls.getItem('outboxBy'), {}) || {})[k];
    if (by && me && by !== me) return false;
    const gen = copyGen;
    dropKey(k);
    delete quarantine[k];
    Object.keys(photoQ).forEach((qk) => { if (qk.indexOf(k + '|') === 0) delete photoQ[qk]; });
    saveQuarantine(); saveOutbox(); savePhotoQ();
    try { if (DB.dropRows && DB.name) await DB.dropRows(DB.name(), [k]); } catch (e) { /* the refetch decides it */ }
    if (gen !== copyGen) return true;
    addRefetch(k.slice(0, i));
    kick();
    return true;
  }

  /* Listeners hear a CHANGE, not every call. Audit A4: this used to notify on
   * every call, five call sites fire it each tick, and boot.js answered each one
   * by re-mounting the screen -- every four seconds, on a device nobody touched. */
  const setStatus = (s) => { if (s === status) return; status = s; if (cbStatus) cbStatus(s); };
  /* Forget every trace of a failed sync: the back-off, its wait, the message and
   * why it failed, in memory AND in storage (the stored copy is read back at
   * every start -- see the comment in tick()). Called on a good tick, on a
   * sign-in and on a sign-out. Audit A1: a successful sign-in reset none of it,
   * so the wait a signed-out device had built up was served to whoever signed in
   * next -- 124 s of "No signal" after a correct PIN, measured. */
  function clearFailure() {
    lastError = ''; lastErrorAt = 0; failKind = '';
    failStreak = 0;
    pauseUntil = 0;
    ls.removeItem('syncPauseUntil');
    ls.removeItem('lastSyncError'); ls.removeItem('lastSyncErrorAt'); ls.removeItem('syncFailKind');
  }
  const authHeaders = (extra) => Object.assign(
    {}, extra || {}, token ? { Authorization: 'Bearer ' + token } : {});

  // Authenticate against the server. Returns {user} on success, {offline:true}
  // if the server is unreachable, or null on wrong PIN.
  async function login(userId, pin, opts) {
    // Bound the request: a spun-down/cold server (Render free tier) must not hang
    // the login for a minute — time out fast and let the caller fall back to the
    // device PIN. 12s is enough for a warm round-trip on a slow phone network.
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    // 8s, not 12. The backend is warmed by warmUp() as soon as the PIN pad opens,
    // so by the time four digits are typed the container is usually already up.
    // A longer wait mostly means staring at a dead keypad before the offline
    // fallback finally runs.
    // Longer when the caller has no offline fallback (owner, supervisor and crew
    // manager PINs are not kept on the phone): giving up at 8s on a server that
    // is still starting told them "can't reach the server" when it was only slow.
    const to = ctl ? setTimeout(() => ctl.abort(), (opts && opts.timeoutMs) || 8000) : null;
    try {
      const res = await fetch(baseUrl() + '/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, pin }),
        signal: ctl ? ctl.signal : undefined,
      });
      if (res.status === 403) {
        // The PIN is right but it is one printed in the public source: the old
        // shared crew PIN, or a demo PIN. The answer is final (`known`), so the
        // device must not let it in offline either.
        let j = {}; try { j = await res.json(); } catch (e) { /* ignore */ }
        return { rejected: true, known: true, reason: j.error || 'refused' };
      }
      if (res.status === 401) {
        // The server rejected it. `known` says whether it actually holds this
        // account: known → the PIN is wrong and its answer is final; not known →
        // the account exists only on the device (bulk-seeded crew), so the caller
        // may still validate against the device PIN.
        let j = {}; try { j = await res.json(); } catch (e) { /* older server */ }
        return { rejected: true, known: !!j.known };
      }
      if (res.status === 429) {                  // locked out — too many attempts
        let j = {}; try { j = await res.json(); } catch (e) { /* ignore */ }
        return { locked: true, retryAfter: j.retryAfterSec || 60 };
      }
      if (!res.ok) throw new Error('login ' + res.status);
      const j = await res.json();
      // Whatever answered must vouch for the account that was asked for. A
      // server that returns some other user (or none) is not signing us in.
      if (!j || !j.token || !j.user || j.user.id !== userId) return { rejected: true, known: true, reason: 'mismatch' };
      /* THEIR OWN COPY FIRST (audit A3, round 2), before the session exists: the pull this sign-in starts reads and
       * writes this person's copy, from this person's cursor, and nobody else's. Out of step with db.js (or before the
       * move), no copy is opened: the sign-in still stands, and Cache.scopeTo seals the device and says why. */
      try { useCopy(j.user.id); } catch (err) { /* opened at the next start that can */ }
      token = j.token; ls.setItem('token', token);
      // Staff below manager receive other crew's records with their private
      // fields removed. If a manager now signs in on a device that synced as
      // one of them, re-read the table so those copies are replaced in full.
      /* The cursor is taken BEFORE redaction, so a device that was not allowed a
       * record has already advanced past it and will never ask for it again.
       * Widening what a role may receive therefore has to rewind the cursor once,
       * or the records it is newly entitled to stay invisible for ever.
       *
       * SCOPE_V is bumped whenever an entitlement widens. It went to v2 when the
       * office login gained the review stores: without this every office device
       * would keep drawing an empty leaderboard, because the whole review backlog
       * sits behind a cursor it ran past months ago. A plain role marker would be
       * wrong here -- shared yard phones switch user all day, and re-reading the
       * table on every switch is a cost nobody asked for. */
      const SCOPE_V = 'v2';
      const scope = (PII_ROLES.includes(j.user.role) ? 'full' : 'redacted') + ':' + SCOPE_V;
      const had = ls.getItem('pullScope') || '';
      const widened = had.indexOf('redacted') === 0 && scope.indexOf('full') === 0;
      const entitlementMoved = !!had && had.slice(had.indexOf(':') + 1) !== SCOPE_V;
      /* readScope is the server's digest of what THIS role may read, so a widening
       * rewinds the one role it affects rather than every device (SCOPE_V stays
       * put on purpose). Absent => an older server: change nothing and fall back
       * to the comparison above. A narrowing changes the digest too and also
       * rewinds; that costs one re-drain and is correct. */
      const rs = typeof j.readScope === 'string' && j.readScope ? j.readScope : '';
      const hadRs = ls.getItem('readScope') || '';
      const readScopeMoved = !!rs && !!hadRs && rs !== hadRs;
      if (rs) ls.setItem('readScope', rs);
      if (widened || entitlementMoved || readScopeMoved) {
        lastRev = 0; ls.removeItem('lastRev'); rewinds++;
        // Both, always. Rewinding one cursor and not the other is how a login that
        // just gained an entitlement would re-read everything except the stores it
        // gained -- the exact failure this rewind exists to cure.
        lastRevDeferred = 0; ls.removeItem('lastRevDeferred');
        // Cleared with them (03 9.4): a skip recorded against the old cursor
        // would otherwise hold back the very stores this rewind re-reads.
        if (readScopeMoved) { pullSkips = {}; ls.removeItem('pullSkips'); }
        // Everything is fetched again from the start: a re-read has nothing left to do.
        if (reread) { reread = null; saveReread(); }
      }
      ls.setItem('pullScope', scope);
      // A good sign-in owes nothing to whatever failed before it, and the data is
      // wanted NOW: not when a wait built up on the sign-in screen runs out.
      if (!pinOut) ls.removeItem('pinOut');     // a page closed while changing the PIN left its mark: answered now
      sessionRefused = false;
      clearFailure();
      pullSoon();
      return { user: j.user };
    } catch (e) {
      return { offline: true };                  // can't reach server → caller falls back
    } finally {
      if (to) clearTimeout(to);
    }
  }
  function logout() {
    token = ''; ls.removeItem('token');
    // A sign-out is not a failure, and the next person must not inherit one.
    sessionRefused = false;
    clearFailure();
    setStatus('signedout');
  }
  // The person using the app now. Local changes are recorded as theirs.
  function setActor(uid) { actor = uid || ''; ls.setItem('syncActor', actor); }
  /* The same, in this tab only: a page that opens with no session, or whose session the server ended, signs no edits
   * itself -- but the device's signer may be a person signed in on the kept PIN in another tab, and writing it here
   * would sign them out there (point 4, above). */
  function setActorHere(uid) { actor = uid || ''; }
  const now = () => Date.now() + clockOffset;
  /* Every local save is stamped with this clock and not the device's own (server bug D3, v2/db.js stampNow): a PC
   * running hours fast stamped its saves hours ahead, the server clamped what it stored, and the PC's copy then
   * outranked every later edit. Handed over here, when this file loads, and not in start(): the offset is already
   * read back from the last session, and a save made before start() is stamped like any other. */
  if (typeof DB !== 'undefined' && DB) { DB.clock = now; DB.behind = () => now() < serverAt; }

  /* Wake the backend before it is needed.
   *
   * This runs on serverless: an idle container is torn down, and the next
   * request pays the cold start — measured at ~10s against production, with the
   * Postgres connect on top. Calling this when the PIN pad opens buys the two to
   * three seconds somebody spends typing four digits, which is usually the whole
   * difference between "instant" and "is it broken?". Deliberately fire and
   * forget: nothing waits on it and a failure changes nothing. */
  let _warmedAt = 0;
  function warmUp() {
    const now = Date.now();
    if (now - _warmedAt < 30000) return;          // already warm enough
    _warmedAt = now;
    try {
      const c = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      if (c) setTimeout(() => c.abort(), 9000);
      fetch(ownAnswer('/health'), { signal: c ? c.signal : undefined, cache: 'no-store' })
        .catch(() => {});
    } catch (e) { /* offline — the login will fall back to the device PIN */ }
  }

  /* The login roster, with no token. A device that has never synced cannot pull,
   * and cannot get a token without first picking a name off the login screen —
   * which is built from the very roster it is missing. This breaks that circle.
   * Returns id/name/role only; the server sends no credential of any kind. */
  async function roster() {
    const bound = boundRequest(PULL_TIMEOUT_MS);
    try {
      const res = await fetch(ownAnswer('/roster'), { headers: { 'Accept': 'application/json' }, signal: bound.signal });
      if (!res.ok) throw new Error('roster ' + res.status);
      const j = await readAnswer(res, bound);
      return Array.isArray(j.users) ? j.users : [];
    } finally { bound.clear(); }
  }

  /* Sessions last 12 hours. When one expired, pull() threw, tick() caught it and
   * set "Offline" — so a device that had simply been signed in too long looked
   * exactly like one in a tunnel, kept re-sending a dead token every four
   * seconds, and silently received nothing for as long as the app stayed open.
   * Records created elsewhere never arrived and nobody was told.
   *
   * Now the dead token is dropped and the state says so, so the app can ask for
   * a sign-in instead of blaming the network. */
  function sessionDead(where, sent) {
    /* Only the session the request CARRIED, and only if it is still this device's.
     * A request still on the wire when the person signed out comes back 401 with
     * nobody signed in, and one sent on an older token can come back after a new
     * sign-in: neither refused anybody's session. Marking them as refusals is how,
     * found by hand on 23 Nov 2026, a sign-in on the kept PIN right after a
     * sign-out was taken for a refused one and left silent (review gap 1). */
    let mine = !!sent && sent === token;
    if (mine) {
      /* A change of this person's own PIN ends the session the request carried and answers with the next one (changePin):
       * in another tab that one is in storage by now; here or there it may still be on its way. Neither is a sign-out. */
      const kept = String(ls.getItem('token') || '');
      if (kept && kept !== sent && isFor(kept, tokenUser())) { token = kept; mine = false; }
      else if (pinAsking()) mine = false;
      else { token = ''; ls.removeItem('token'); sessionRefused = true; }
    }
    const e = new Error('session expired — sign in again (' + where + ' 401)');
    e.sessionExpired = mine;
    e.stale = !mine;
    return e;
  }

  /* Nothing to send a request with: the person signed out while this tick was
   * running. Not a failure, not a refusal: the next tick decides what to do. */
  function noTokenNow() {
    const e = new Error('signed out while syncing');
    e.stale = true;
    return e;
  }

  /* Does this device still hold the copy a request sent on `sent`, after
   * `rewound` rewinds of the cursor, was for? No rewind since, the same person
   * signed in -- a renewed session is the same person -- and no rebuild of the
   * copy under way. See the page check in pullPage(). */
  function sameCopy(sent, rewound) {
    if (rewound !== rewinds) return false;
    if (!token || !sent || String(sent).split('.')[0] !== tokenUser()) return false;
    const C = (typeof window !== 'undefined' && window.Cache) || null;
    return !(C && typeof C.rebuilding === 'function' && C.rebuilding());
  }
  function staleCopy() {
    const e = new Error('a page for a copy this device no longer holds');
    e.stale = true;
    return e;
  }

  /* The server ANSWERED, with a failure. Marked so tick() can tell it from no
   * answer at all: one is the server's trouble, the other is the network's, and
   * only the second may be drawn as "No signal". */
  function httpError(where, code) {
    const e = new Error(where + ' ' + code);
    e.httpStatus = code;
    return e;
  }
  /* A 2xx this device could not read, or one that did not say the server took the write (push, below). Not marked as
   * the server's failure: a body cut off on its way here is the network's, and an unreadable /pull answer already
   * counts that way. */
  function unreadAnswer(where) {
    const e = new Error(where + ': the answer could not be read');
    e.unread = true;
    return e;
  }

  /* CHANGING YOUR OWN PIN (saathi-next-small-rules-ui.md, R2). The server's new salt ends every session the login had,
   * this one too, and it answers with the one this phone goes on with. While that is out no tick starts and a 401 on
   * the old session is a late answer, not a sign-out: here, and in this person's other tabs, which read the mark in
   * storage (who, and since when; never a PIN). A page closed in the middle leaves the mark: it is read no longer than
   * the two calls below can take. */
  const PIN_OUT_MS = 2 * PUSH_TIMEOUT_MS + 5000;
  let pinOut = false;
  function pinAsking() {
    if (pinOut) return true;
    const mark = String(ls.getItem('pinOut') || '').split('|');
    return mark[0] === tokenUser() && Date.now() - Number(mark[1]) < PIN_OUT_MS;
  }
  const isFor = (t, uid) => typeof t === 'string' && !!uid && t.split('.').length === 3 && t.split('.')[0] === uid;

  /* Answers { here }: true when this phone is signed in with the new PIN's session, false when the person signed out of
   * it meanwhile. Throws what became of it: `status` 403 the PIN in use is not right, 429 too many tries
   * (`retryAfterSec`), 400 not a PIN to have; `unsure` when nobody can say whether it was changed; any other, it was not.
   * A lost answer, or a 401 (a browser that sends the call again after a lost answer sends the old session, which the
   * change has ended), is found out by signing in once with the new PIN. */
  async function changePin(old, pin) {
    const me = tokenUser();
    if (!me) throw Object.assign(new Error('changePin 0'), { status: 0 });
    const mark = me + '|' + Date.now();
    pinOut = true;
    try { ls.setItem('pinOut', mark); } catch (e) { /* full: this tab still knows */ }
    try {
      let j = null;
      try { j = await loginCall('changePin', '/auth/setpin', { userId: me, pin, old }); } catch (e) {
        if (!e.unsure && e.status !== 401) throw e;          // the server said no, or nothing was sent
      }
      if (!j || !isFor(j.token, me)) j = await signInToSee(me, pin);
      // Into memory and storage first -- and only while this device is still theirs.
      const here = !hasLeft && tokenUser() === me && devicePerson() === me;
      if (here) {
        token = j.token; ls.setItem('token', token);
        sessionRefused = false;
        clearFailure();
      }
      return { here };
    } finally {
      pinOut = false;
      if (ls.getItem('pinOut') === mark) ls.removeItem('pinOut');
      pullSoon();
    }
  }
  /* Whether the new PIN lets them in, and the session if it does. login() would keep that session even for a person who
   * has signed out meanwhile, so this asks without it. */
  async function signInToSee(me, pin) {
    let j;
    try { j = await loginCall('changePin', '/auth/login', { userId: me, pin }); } catch (e) {
      if (e.status === 401 || e.status === 403) throw Object.assign(new Error('changePin refused'), { status: 0 });
      throw Object.assign(new Error('changePin unsure'), { status: 0, unsure: true });
    }
    if (!isFor(j.token, me)) throw Object.assign(new Error('changePin unsure'), { status: 0, unsure: true });
    return j;
  }

  /* The calls that make or change a login. None is queued: whoever pressed is standing there for the answer, so each has
   * a limit, as every other question to the server has (boundRequest). Without one, a server that took the call and
   * never answered left "Working" or "Saving" on the button for as long as it hung (22 Dec 2026).
   *
   * Every failure is thrown, and says what is known. `status` is the server's, when it answered: the message is its own
   * words when `words` is asked for, else "<name> <status>", which the screens read. `unsure` is set when nobody can say
   * whether it was done: no answer came that this device could read, the wait ran out, or the server broke off (5xx).
   * The server may have done it all the same, so it is never told as "not done". An offline phone sends nothing, and
   * that one is a plain failure. */
  async function loginCall(name, path, body, words, ms) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error(name + ' 0');
    const bound = boundRequest(ms || PUSH_TIMEOUT_MS);
    let status = 0, j = null;
    try {
      const res = await fetch(baseUrl() + path, {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(body), signal: bound.signal,
      });
      status = res.status;
      j = await res.json();
      if (res.ok && j) return j;
    } catch (e) { /* no answer, or not one that could be read */ }
    finally { bound.clear(); }
    throw Object.assign(new Error((words && j && j.error) || (name + ' ' + status)),
                        { status, unsure: !(status >= 400 && status < 500), retryAfterSec: Number(j && j.retryAfterSec) || 0 });
  }

  // Owner/supervisor: materialize server login accounts for the whole synced crew
  // roster (drivers/conductors) so they can authenticate online, each with their
  // own PIN, and their writes carry a real, server-verified identity.
  // Returns { created, reset, pins: {userId: pin} } or throws (offline / not authed).
  // `pins` holds every PIN the server just set — it keeps only their hashes, so this
  // answer cannot be asked for twice: it is given the longer of the two waits.
  // The bundled seed loads crew with notify=false (never pushed), so the server
  // has no crew records to scan — we SEND the roster the owner device holds.
  function registerRoster(crew) {
    return loginCall('registerRoster', '/auth/register-roster', { crew: crew || [] }, false, PULL_TIMEOUT_MS);
  }

  /* Owner: delete a login for good. Tombstoning the synced roster row takes the
   * name off every login screen, but the credential itself lives in the server's
   * own users table and survives that — so an account removed only client-side
   * could still authenticate. This removes it. */
  function deleteStaff(id) { return loginCall('deleteStaff', '/auth/users/delete', { id }, true); }

  /* Owner/supervisor: correct the name on an account.
   *
   * The login screen reads the synced `users` record, so renaming there is
   * enough for a device that has synced — but a brand-new device falls back to
   * the server roster, which is a different table. This moves both. */
  function renameStaff(id, name) { return loginCall('renameStaff', '/auth/users/rename', { id, name }, true); }

  // Owner/supervisor: create a staff account on the server. `key` is the caller's, random and the same one each time
  // it asks for the same login: the server makes one login for one key, so asking again after a lost answer is safe
  // (v2-contract.md row 20). Without it every call makes a login.
  async function addStaff({ name, role, pin, key }) {
    return (await loginCall('addStaff', '/auth/users', { name, role, pin, key })).user;
  }

  // AI advisor via the server proxy (key stays server-side). Returns
  // {text} on success, {configured:true,error} if the server's AI errored,
  // or {configured:false} when the server has no AI key / is unreachable
  // (caller then decides whether to use a local-key dev fallback).
  async function ai({ question, context, biz }) {
    try {
      const res = await fetch(baseUrl() + '/ai', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ question, context, biz }),
      });
      if (res.status === 501 || res.status === 401) return { configured: false };  // no server key / not authed → let caller fall back
      if (res.status === 429) return { configured: true, error: 'Daily AI limit reached — try again tomorrow' };
      if (res.status === 403) return { configured: true, error: 'The AI advisor is for the owner and supervisors' };
      if (!res.ok) return { configured: true, error: 'AI server error ' + res.status };
      const j = await res.json();
      return { text: j.text || '', looked: j.looked || [] };
    } catch (e) { return { configured: false }; }
  }
  // eChallan lookup for one registration. Server-side proxy — the API key never
  // reaches the device. Each call spends a billable credit upstream, so callers
  // must be user-initiated, never a background refresh.
  //   { challans, pendingCount, pendingFine, creditsLeft, ... } on success
  //   { configured:false } when the server has no key or we aren't signed in
  //   { error }            for upstream failures, incl. credits exhausted
  async function challans(rc) {
    try {
      const res = await fetch(ownAnswer('/challans?rc_no=' + encodeURIComponent(rc)), {
        headers: authHeaders(),
      });
      if (res.status === 501 || res.status === 401) return { configured: false };
      if (res.status === 403) return { error: 'Only the owner or supervisor can check challans' };
      if (res.status === 402) return { error: 'eChallan credits exhausted — top up to check more buses' };
      if (!res.ok) return { error: 'Challan lookup failed (' + res.status + ')' };
      return await res.json();
    } catch (e) { return { configured: false }; }
  }
  // ITS fallback: look up to 10 review PNRs in ITS (owner/supervisor). The server keeps the trip
  // and the crew member the driver's number matches; it arrives here through the normal pull.
  async function itsLookup(pnrs, diag) {
    try {
      const res = await fetch(baseUrl() + '/its/lookup', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(diag ? { pnrs, diag: true } : { pnrs }),
      });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      if (res.status === 503 || res.status === 501) return { configured: false, error: j.error };
      if (res.status === 401) return { error: 'Sign in again to look up in ITS' };
      if (res.status === 403) return { error: 'Only the owner or a supervisor can look up in ITS' };
      if (!res.ok && !j.lookedUp) return { error: j.error || ('ITS lookup failed (' + res.status + ')') };
      return j;
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Ask the server to read new reviews for whose fault they are (owner/supervisor).
  async function aiReviews() {
    try {
      const res = await fetch(baseUrl() + '/ai/reviews', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Ask the server to have Claude match typed redBus names to crew (office roles).
  async function aiNames() {
    try {
      const res = await fetch(baseUrl() + '/ai/names', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Ask the server to have Claude look at new gate check photos (owner/supervisor).
  async function aiGate() {
    try {
      const res = await fetch(baseUrl() + '/ai/gate', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Ask the server to have Claude look at new returned-part photos (owner/supervisor).
  async function aiCore() {
    try {
      const res = await fetch(baseUrl() + '/ai/core', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Ask the server to have Claude draft job cards from new driver reports (owner/supervisor).
  async function aiReports() {
    try {
      const res = await fetch(baseUrl() + '/ai/reports', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: '{}' });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  // Weekly coaching notes: draft (office), decide (office), and the crew member's own approved ones.
  async function _post(path, body) {
    try {
      const res = await fetch(baseUrl() + path, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body || {}) });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')') };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  /* The insurance claim (insurance-claim-mail-contract.md §2, §8). Two calls, never queued and never retried
   * on their own: a mail that leaves when the phone finds signal three hours later, unseen, is the
   * fire-and-forget the UX doc refused (§6). The answer is the server's body with its HTTP status beside it;
   * a request that throws or outlives its time is `no_answer`, which the sheet draws as "it may still have
   * gone" (UI 2.5) -- never as "not sent". */
  async function claimCall(path, body, ms) {
    const c = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const timer = c ? setTimeout(() => c.abort(), ms) : null;
    try {
      const res = await fetch(baseUrl() + path, { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
                                                  body: JSON.stringify(body), signal: c ? c.signal : undefined });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      if (!j || typeof j !== 'object') j = {};
      /* A refusal the claim routes did not word themselves -- the session check, the rate limit, the router's own
       * body-size refusal, a crash -- still gets a code, so the sheet never has to read prose. */
      if (!res.ok && !j.code) {
        j = { ok: false, code: res.status === 401 ? 'unauthorized' : res.status === 429 ? 'rate_limited' : 'server_error',
              error: j.error || ('failed (' + res.status + ')'), retryAfterSec: j.retryAfterSec };
      }
      j.status = res.status;
      return j;
    } catch (e) {
      return { ok: false, code: 'no_answer', status: 0 };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  const claimPreview = (incidentId, draft) => claimCall('/claim/preview', { incidentId, draft: draft || {} }, 20000);
  const claimSend = (incidentId, draft, digest) => claimCall('/claim/send', { incidentId, draft: draft || {}, digest: digest || '' }, 60000);
  /* Old claims (contract 7.1): the owner (importOldClaims; the server's OLD_CLAIM_IMPORTERS) sends one batch of the
   * old tracker's open claims, and the server answers for the whole batch at once. Never queued, never retried and
   * nothing of it written to IndexedDB, for the reason claimSend is not: an import the owner did not see go through
   * is one he cannot tell from one that did not. A `no_answer` batch may have landed; "Run it again" answers
   * `already` for those. */
  const importOldClaims = (items) => claimCall('/claim/import-old', { claims: Array.isArray(items) ? items : [] }, 60000);

  /* Bus timing (docs/v2/plan/bus-timing-ui.md 0.3): one answer that tells apart answered ({ ok: true, body }),
   * offline (no request made, or the network failed: kind 'offline'), refused (401/403: kind 'refused') and a server
   * error (any other status, or a body that is not JSON: kind 'server'); a 400 is kind 'bad'. fleet() collapses every
   * failure to [] and is not the model. Never queued and never retried here: the screen decides. The three reads are
   * asked under /v2/data/ like every GET of this app; the two corrections are POSTs. */
  async function busAnswer(res) {
    let j = null;
    try { j = await res.json(); } catch (e) { j = null; }
    if (res.status === 401 || res.status === 403) return { ok: false, kind: 'refused', status: res.status, body: j };
    if (res.status === 400) return { ok: false, kind: 'bad', status: 400, body: j };
    if (!res.ok || !j || typeof j !== 'object') return { ok: false, kind: 'server', status: res.status, body: j };
    return { ok: true, status: res.status, body: j };
  }
  /* A server that takes the question and never answers is given up on, as a pull and a push are (boundRequest): without a
   * limit the figures said "Loading" and a bus being changed said "Saving", its whole list dead, for as long as the
   * server hung. A wait that ran out is kind 'server' with no status: the phone has a connection, so it is not told
   * that it needs one. Both corrections may be pressed again: sent twice they are the same correction. */
  async function busAsk(ms, ask) {
    const bound = boundRequest(ms);
    try { return await busAnswer(await ask(bound.signal)); }
    catch (e) { return { ok: false, kind: bound.signal && bound.signal.aborted ? 'server' : 'offline', status: 0 }; }
    finally { bound.clear(); }
  }
  async function busRead(which, date) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PULL_TIMEOUT_MS, (signal) => {
      const opts = { headers: authHeaders(), cache: 'no-store', signal };
      if (which === 'day') return fetch(ownAnswer('/bus/day?date=' + encodeURIComponent(String(date || ''))), opts);
      if (which === 'fix') return fetch(ownAnswer('/bus/fix'), opts);
      return fetch(ownAnswer('/bus/now'), opts);
    });
  }
  async function busSave(path, body) {
    if (path !== '/bus/assign' && path !== '/bus/map') return { ok: false, kind: 'bad', status: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PUSH_TIMEOUT_MS, (signal) => fetch(baseUrl() + path,
      { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(body || {}), signal }));
  }
  /* THE LATER PAGES' OWN QUESTIONS (saathi-next-follow-up-ui.md, F3 to F5). Asked as the bus questions are: the same
   * answers, the same giving up on a server that never answers, never queued and never retried here. */
  const noLine = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  const CHALLAN_TIMEOUT_MS = 60000;             // the challan service itself is given 45 s
  // A crew member's own reviews and notes. Asked each time a sheet is opened, kept by nobody here.
  async function mine(path) {
    if (path !== '/my/reviews' && path !== '/my/coaching') return { ok: false, kind: 'bad', status: 0 };
    if (noLine()) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PULL_TIMEOUT_MS, (signal) => {
      const opts = { headers: authHeaders(), cache: 'no-store', signal };
      if (path === '/my/coaching') return fetch(ownAnswer('/my/coaching'), opts);
      return fetch(ownAnswer('/my/reviews'), opts);
    });
  }
  /* One bus's challans, checked now. A check spends a paid credit, so only a tap asks. `again` is the `fetchedAt` the
   * person was shown: with a younger result than a day the server pays for another only when that is the one it holds,
   * so a press repeated after a lost answer is given the result that went through. */
  async function challanCheck(rc, again) {
    if (noLine()) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(CHALLAN_TIMEOUT_MS, (signal) => fetch(ownAnswer('/challans?rc_no=' + encodeURIComponent(rc) +
      (again ? '&again=' + encodeURIComponent(again) : '')), { headers: authHeaders(), cache: 'no-store', signal }));
  }
  // Alerts on the phone: the server's public key, this phone switched on, and switched off.
  async function alertKey() {
    if (noLine()) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PULL_TIMEOUT_MS, (signal) => fetch(ownAnswer('/push/vapid'),
      { headers: authHeaders(), cache: 'no-store', signal }));
  }
  async function alertsOn(subscription, lang) {
    if (noLine()) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PUSH_TIMEOUT_MS, (signal) => fetch(baseUrl() + '/push/subscribe',
      { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ subscription, lang }), signal }));
  }
  /* The session is read as this is called, before anything is waited for: a sign-out may call it and go on. */
  async function alertsOff(endpoint) {
    if (noLine()) return { ok: false, kind: 'offline', status: 0 };
    return busAsk(PUSH_TIMEOUT_MS, (signal) => fetch(baseUrl() + '/push/unsubscribe',
      { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ endpoint }), signal }));
  }
  const aiCoaching = () => _post('/ai/coaching');
  const aiDigest = (now) => _post('/ai/digest', now ? { now: true } : {});
  const coachDecide = (id, decision, hi) => _post('/ai/coaching/decide', { id, decision, hi });
  async function myCoaching() {
    try {
      const res = await fetch(ownAnswer('/my/coaching'), { headers: authHeaders(), cache: 'no-store' });
      return res.ok ? await res.json() : null;
    } catch (e) { return null; }
  }
  // Read a supplier bill photo with Claude (store/owner/supervisor): {bill, checks} or {error}.
  async function aiBill(photo) {
    try {
      const res = await fetch(baseUrl() + '/ai/bill', { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ photo }) });
      let j = {};
      try { j = await res.json(); } catch (e) { /* not JSON */ }
      return res.ok ? j : { error: j.error || ('failed (' + res.status + ')'), status: res.status };
    } catch (e) { return { error: 'No connection to the server' }; }
  }
  /* Round 6b: the server's trace of every review, for the four logins that read crew performance (GET /crew/reviews,
   * asked under /v2/data/ like every answer of this app's, never kept by a cache). Nothing here writes it anywhere:
   * v2/crewrv.js holds it in the page's memory. { ok: true, body } | { offline: true } | { failed: status }. */
  async function crewReviews() {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return { offline: true };
    try {
      const res = await fetch(ownAnswer('/crew/reviews'), { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok) return { failed: res.status };
      return { ok: true, body: await res.json() };
    } catch (e) { return { offline: true }; }
  }
  /* Which buses are in service (insurance-tracker-owner-answers.md 1), worked out on the server for the logins that keep
   * the insurance policies: GET /insurance/active. crewReviews() in every way but the path, and the same three answers.
   * v2/ui/policy.js asks, and keeps the last answer on this device. */
  async function insuranceActive() {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return { offline: true };
    try {
      const res = await fetch(ownAnswer('/insurance/active'), { headers: authHeaders(), cache: 'no-store' });
      return res.ok ? { ok: true, body: await res.json() } : { failed: res.status };
    } catch (e) { return { offline: true }; }
  }
  // Owner: the server's change log (docs/v2/plan/saathi-next-changelog-ui.md). q: { store, id, by, before, limit }.
  // { ok, body } | { offline } | { failed: status }; asked fresh every time, kept by no device.
  async function changelog(q) {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return { offline: true };
    const qs = Object.keys(q || {}).filter((k) => q[k] !== undefined && q[k] !== null && q[k] !== '')
      .map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(q[k])).join('&');
    try {
      const res = await fetch(ownAnswer('/changelog' + (qs ? '?' + qs : '')), { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok) { return { failed: res.status }; }
      return { ok: true, body: await res.json() };
    } catch (e) { return { offline: true }; }
  }
  /* The crew hazri's two asks that need the server (crew-hazri-contract.md §10.0): close a month, and read one older
   * than the device keeps. { ok, body } | { offline } | { failed: status, body }: the body of a refusal is handed on
   * because Close's 409 names the nights that block it. Neither writes to the device's store. */
  async function hazriAsk(ask) {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return { offline: true };
    try {
      const res = await ask();
      if (!res.ok) {
        let body = null;
        try { body = await res.json(); } catch (e) { /* not JSON: the status says it */ }
        return { failed: res.status, body };
      }
      return { ok: true, body: await res.json() };
    } catch (e) { return { offline: true }; }
  }
  const hazriClose = (ym) => hazriAsk(() => fetch(baseUrl() + '/hazri/close',
    { method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ month: ym }) }));
  const hazriMonth = (ym) => hazriAsk(() => fetch(ownAnswer('/hazri/month?ym=' + encodeURIComponent(ym)),
    { headers: authHeaders(), cache: 'no-store' }));
  // A driver/conductor's own redBus reviews, traced on the server (their phone is not sent the
  // reviews themselves). null when offline or signed out: the app keeps showing the last copy.
  async function myReviews() {
    try {
      const res = await fetch(ownAnswer('/my/reviews'), { headers: authHeaders(), cache: 'no-store' });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) { return null; }
  }
  // Claude vision: send a photo (data URL) + prompt → text. For part-wear grading
  // and serial OCR. { text } on success, { configured:false } if no server key.
  async function aiVision(image, prompt) {
    try {
      const res = await fetch(baseUrl() + '/ai/vision', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ image, prompt }),
      });
      if (res.status === 501 || res.status === 401) return { configured: false };
      if (!res.ok) return { configured: true, error: 'AI vision error ' + res.status };
      return { text: (await res.json()).text || '' };
    } catch (e) { return { configured: false }; }
  }

  // Pull the fleet AirFi has pushed telemetry for — list of {reg, odometer, lastPing, lat, lng, speedKph, ignition}.
  async function fleet() {
    try {
      const res = await fetch(ownAnswer('/gps/fleet'), { headers: authHeaders() });
      if (!res.ok) return [];
      return (await res.json()).buses || [];
    } catch (e) { return []; }
  }
  // Latest position for one registration (used as a fallback when /gps/fleet
  // doesn't carry coordinates yet). Returns the telemetry record or null.
  async function latest(reg) {
    try {
      const res = await fetch(ownAnswer('/gps/latest?reg=' + encodeURIComponent(reg)), { headers: authHeaders() });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) { return null; }
  }

  // One-time: hand the server crew phones and Drive folder links that used to ship
  // in the public bundle. Server merges only fields it is missing.
  async function backfillContacts(records) {
    const res = await fetch(baseUrl() + '/admin/backfill-contacts', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ records }),
    });
    if (!res.ok) throw new Error('backfillContacts ' + res.status);
    return await res.json();
  }

  // Delete photos that were replaced or whose record was removed (managers).
  async function deleteUploads(urls) {
    const list = (urls || []).filter((u) => typeof u === 'string' && /^https?:/.test(u));
    if (!list.length || !token) return 0;
    try {
      const res = await fetch(baseUrl() + '/upload/delete', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ urls: list }),
      });
      return res.ok ? ((await res.json()).removed || 0) : 0;
    } catch (e) { return 0; }
  }

  // Telemetry for one bus (live from the tracker, or the demo simulator). Needs a
  // session: a bus's live position is not public.
  async function gps(bus) {
    const res = await fetch(ownAnswer('/gps?busId=' + encodeURIComponent(bus.id) +
      '&odo=' + (bus.odometer || 0) + '&reg=' + encodeURIComponent(bus.regNo || '')), { headers: authHeaders() });
    if (!res.ok) throw new Error('gps ' + res.status);
    return await res.json();
  }

  // Change a user's PIN on the server (self, or owner resetting staff).
  async function setPin(userId, pin) {
    await loginCall('setPin', '/auth/setpin', { userId, pin });
    return true;
  }

  /* HOW LONG AN UPLOAD MAY STAND STILL. It has no limit on how long it takes: a 300 KB picture is minutes on a 2G line,
   * and must be let finish. It is given up on when nothing has moved for a minute (a cold start of the server alone was
   * measured at 36 s), and never before the bytes the system has taken could have left at 2 KB a second: a phone's
   * socket takes a whole small picture at once, says it is sent, and sends it for minutes after (measured, 22 Dec 2026:
   * 300 KB taken in 0.1 s with nobody reading at the other end). */
  const PHOTO_STILL_MS = 60000;
  const PHOTO_SLOWEST = 2;                      // bytes a millisecond
  /* One picture to the server, by XMLHttpRequest because it is what says how far an upload has got. Answers
   * { url } or { url: null, status, error }: status 0 is no answer at all, and `still` says it was given up on.
   * `run.stop` ends it from outside (stopPhotos). */
  function sendPhoto(dataUrl, run) {
    const body = JSON.stringify({ data: dataUrl });
    const headers = authHeaders({ 'Content-Type': 'application/json' });
    const none = (still) => ({ url: null, status: 0, error: 'offline', still: !!still });
    const said = (status, j) => {
      if (status >= 200 && status < 300) return j && j.url ? { url: j.url, status, error: '' } : none();
      return { url: null, status, wait: Number(j && j.retryAfterSec) || 0, error: status === 401 ? 'signedout'
        : status === 503 ? 'storage'
        : status === 413 ? 'toobig'
        : ((j && j.error) || ('http ' + status)) };
    };
    if (typeof XMLHttpRequest === 'undefined') {     // a page with none (the node harnesses): no progress to go by
      const bound = boundRequest(PHOTO_STILL_MS + body.length / PHOTO_SLOWEST);
      return fetch(baseUrl() + '/upload', { method: 'POST', headers, body, signal: bound.signal })
        .then(async (res) => { let j = null; try { j = await res.json(); } catch (e) { /* no body */ } return said(res.status, j); })
        .catch(() => none()).then((end) => { bound.clear(); return end; });
    }
    return new Promise((done) => {
      const x = new XMLHttpRequest(), began = Date.now();
      let timer = 0, still = false;
      const end = (r) => { clearTimeout(timer); done(r); };
      const moved = (taken) => {
        clearTimeout(timer);
        timer = setTimeout(() => { still = true; x.abort(); }, PHOTO_STILL_MS + Math.max(0, began + taken / PHOTO_SLOWEST - Date.now()));
      };
      x.open('POST', baseUrl() + '/upload');
      Object.keys(headers).forEach((k) => x.setRequestHeader(k, headers[k]));
      x.upload.onprogress = (e) => moved(e.loaded);
      x.onload = () => { let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* no body */ } end(said(x.status, j)); };
      x.onerror = () => end(none());
      x.onabort = () => end(none(still));
      if (run) run.stop = () => x.abort();
      moved(0);
      x.send(body);
    }).catch(() => none());
  }
  // Upload a captured photo to object storage; returns a URL, or null on failure
  // (caller keeps the inline data URL as an offline fallback).
  // Why the last upload failed, for the caller to show. Every photo in the
  // system was stored inline because this returned a bare null: offline, a dead
  // session and a server that cannot store photos at all were indistinguishable,
  // so nobody knew there was anything to fix.
  let lastUploadError = '';
  async function uploadPhoto(dataUrl) {
    const end = await sendPhoto(dataUrl);
    lastUploadError = end.error;
    return end.url;
  }
  const uploadError = () => lastUploadError;

  // Called by db.js on every LOCAL write.
  // A record's own key path. Nearly every store is keyed by `id`; `meta` is
  // keyed by `key` and `challans` by the registration.
  const keyField = (store) => (store === 'meta' ? 'key' : store === 'challans' ? 'rc' : 'id');
  /* Always the open copy's list: a local write lands in the copy that was open when it started, or not at all
   * (v2/db.js fails a write whose copy changed before its transaction began), and nothing can run between a write
   * landing and this call. */
  function markDirty(store, id, into) {
    if (!STORES.includes(store)) return;
    // The seed flag records that THIS device has loaded the bundled data. It
    // means nothing anywhere else, and syncing it would tell a fresh phone it
    // had already seeded.
    // Two kinds of its rows are everybody's: the garage's settings, and an Inbox row put away (`away:`), which a
    // phone that kept it to itself would leave standing in everybody else's Inbox.
    if (store === 'meta' && id !== 'garage' && String(id).indexOf('away:') !== 0) return;
    const key = store + '|' + id;
    /* The write landed in a copy that is not the open one any more: it was on its way into it when another person's
     * copy was opened (v2/db.js says which database it went to). It goes on THAT copy's list, where its row is --
     * on the open copy's it would be dropped as a row that vanished, and the row would never be sent. */
    if (into && DB.name && into !== DB.name()) { listOn(into, key); return; }
    readList();
    takeUp(key);
    writeSeq.set(key, (writeSeq.get(key) || 0) + 1);
    if (actor) outboxBy[key] = actor;
    /* Saved again after the server refused it: a new version, so it is tried again. This is how a refused record
     * that its author opens and fixes -- the photos added to a card the server would not close -- goes out (A3). */
    if (quarantine[key]) { delete quarantine[key]; saveQuarantine(); }
    saveOutbox();
    kick();
  }
  function listOn(dbName, key) {
    const c = copiesNow() || {};
    const uid = Object.keys(c).find((u) => c[u] && c[u].db === dbName) || '';
    let sfx = uid ? (c[uid].ns || '') : null;
    if (sfx === null && dbName === FIRST_DB && !Object.keys(c).some((u) => c[u] && c[u].db === FIRST_DB)) sfx = '';
    if (sfx === null) sfx = isAnon(dbName) ? ANON_NS : null;
    // A copy nothing names any more (removed): removeCopy waits for saves on their way in, and the cap takes the copy
    // opened longest ago, not the one just left.
    if (sfx === null) return;
    const n = (k) => (OWN[k] || k) + sfx;
    try {
      const list = parseJson(store.getItem(n('outbox')), []);
      const l = Array.isArray(list) ? list : [];
      if (l.indexOf(key) < 0) { l.push(key); store.setItem(n('outbox'), JSON.stringify(l)); }
      if (uid) { const by = parseJson(store.getItem(n('outboxBy')), {}) || {}; by[key] = uid; store.setItem(n('outboxBy'), JSON.stringify(by)); }
      const q = parseJson(store.getItem(n('quarantine')), {}) || {};
      if (q[key]) { delete q[key]; store.setItem(n('quarantine'), JSON.stringify(q)); }
    } catch (err) { /* storage full: the row is in that copy, and this is said nowhere -- as any save that cannot be listed */ }
  }
  function kick() { clearTimeout(kickTimer); kickTimer = setTimeout(tick, 600); }

  /* Is this feature turned on? False unless the server named it, so a flag
   * nobody has set behaves exactly as the code did before flags existed — and
   * a phone that has never synced is not left guessing. Flip one in Vercel's
   * FEATURE_FLAGS; every device picks it up on its next pull, no deploy. */
  function flagOn(name) { return flags.indexOf(String(name)) >= 0; }
  function flagList() { return flags.slice(); }

  /* Read a 429 and stand down for as long as it asked. Returns the Error to
   * throw, so the caller reads `throw await throttled(res, 'pull')`. */
  async function throttled(res, where) {
    let secs = 0;
    try { secs = Number(((await res.clone().json()) || {}).retryAfterSec) || 0; } catch (e) { /* no body */ }
    if (!secs) secs = Number(res.headers.get('Retry-After')) || 60;
    // Never trust it blindly: a bad value must not park the yard for a day.
    secs = Math.max(5, Math.min(secs, 900));
    pauseUntil = Date.now() + secs * 1000;
    ls.setItem('syncPauseUntil', String(pauseUntil));
    const e = new Error('server asked us to slow down — retrying in ' + secs + 's');
    e.throttled = true;
    return e;
  }

  /* THE POLL, AND A PAGE NOBODY CAN SEE (the sweep's speed audit, cause #7, 17 Dec 2026). It asked the server every
   * four seconds, all day, on every open device, whether anybody could see the page or not: an office PC with the app
   * minimised or in a tab behind another, a phone in a pocket with the tab still open. Each empty poll is five
   * statements on the server, one of them a write (the rate limit); a hundred open devices make 1,500 polls a minute
   * and 1,500 of those writes (computed, not measured).
   *
   * Hidden, the poll asks about once a minute, and the page asks at once when it is seen again, focused, or back on
   * the network. Only the asking slows: a save still goes 600 ms after it (kick), hidden or not, a hidden page still
   * sends what it owes on its slow round, and every beat still does the rest -- the LIVE mark another tab reads
   * against three minutes, and the look at whether the device's person has changed.
   *
   * Half a beat short of the minute, so the once-a-minute wake a browser gives a hidden tab's timers of its own accord
   * (Chrome's intensive throttling) never lands a hair before it and waits a second minute. A clock set back since the
   * last ask (the fast Windows 7 clock of D3, corrected) makes the wait negative: that asks now, not hours from now. */
  const POLL_MS = 4000, POLL_HIDDEN_MS = 60000;
  let lastAskedAt = 0;
  const pageHidden = () => typeof document !== 'undefined' && !!document && document.hidden === true;
  function poll() { return tick(true); }
  function onShown() { if (!pageHidden()) tick(); }
  function onFocus() { tick(); }

  async function tick(polled) {
    if (hasLeft) return;                      // this tab's person is no longer the device's: it syncs as nobody
    if (leftDevice()) { leave(); return; }    // ...found here, at the start of the tick (point 4, above)
    beat();                                   // this tab has this copy open (see LIVE)
    if (standing) return;                     // a newer build with other copy rules is in charge: this page moves, it does not sync
    if (busy) return;
    if (pinAsking()) return;                  // the session is being changed with the PIN (changePin): asked after it
    const since = Date.now() - lastAskedAt;
    if (polled === true && pageHidden() && since >= 0 && since < POLL_HIDDEN_MS - POLL_MS / 2) return;   // THE POLL, above
    lastAskedAt = Date.now();
    /* Nobody signed in: nothing to ask the server for, and nothing has failed.
     *
     * Audit A1. This ran every four seconds on the sign-in screen, the server
     * answered 401 each time, and every 401 doubled a wait -- 4 s, 8, 16 ... five
     * minutes -- that was stored and then served to whoever signed in next:
     * 124 s of "No signal" after a correct PIN, measured, and longer the longer
     * the PC had sat on the sign-in screen, which is where an office PC rests.
     * The sign-in screen gets its names from the untokened /roster, never from
     * /pull, so it loses nothing here. */
    /* SIGNED IN, AND NO SESSION. Review gap 1 (STAGE-1-CHECK.md, 23 Nov 2026):
     * everybody but the owner, the supervisor and the crew manager may sign in on
     * the PIN this device keeps when the server cannot be reached (login.js). That
     * sign-in has no session, so nothing it saves can be sent -- and once the line
     * above stopped the 401 loop, nothing said so either. It is its own status now,
     * 'nosession' (the frame says the entries are only on this phone), and the app
     * is asked, each tick, to get a session: boot.js tries the kept PIN quietly as
     * soon as the server answers. A session the server REFUSED is not this: that
     * one is the PIN pad's (boot.js), and is not retried with the same PIN here. */
    if (!token) {
      const nosession = !!actor && !sessionRefused;
      setStatus(nosession ? 'nosession' : 'signedout');
      if (nosession && cbNoSession) { try { cbNoSession(); } catch (e) { /* the app's own business */ } }
      return;
    }
    // Standing down: the server asked us to (429), or the last ticks failed and
    // the back-off is running. The status keeps saying WHY, so a network that is
    // down is still "No signal" while its back-off is waited out, and a server
    // that asked for a pause is not.
    if (pauseUntil && Date.now() < pauseUntil) {
      setStatus(failKind === 'offline' ? 'offline' : failKind === 'error' ? 'error' : 'waiting');
      return;
    }
    busy = true;
    const begun = lineUps;
    try {
      await unsentReady;                       // the waiting list rebuilt from the records first (requeueUnsent)
      // A fresh device seeds ~2,900 records from the bundled GS_SEED, and every
      // seeded write marks the record dirty — so the outbox starts full. push()
      // sends ONE RECORD PER REQUEST, so pushing first meant thousands of
      // sequential requests before the device ever pulled once: it sat on stale
      // bundled data for a quarter of an hour and looked permanently stuck.
      // With no cursor yet, learn the server's state first.
      if (!lastRev) { await pull(); await push(); }
      else {
        let unsent = null;
        try { await push(); } catch (e) { if (!mayPull(e)) throw e; unsent = e; }
        await pull();
        if (unsent) throw unsent;
      }
      if (reread) await rereadStep();
      if (refetch.length) await refetchStep();
      lastSyncAt = Date.now(); ls.setItem('lastSyncAt', String(lastSyncAt));
      // Clear the STORED copy too, not just this one in memory. It was only
      // cleared in memory, and the next time the app started it read the old
      // message back out of storage — so "session expired — sign in again" sat
      // in Me → Sync for ever, through every successful sync and every fresh
      // sign-in, telling someone to fix a problem that was already fixed.
      // Cleared BEFORE the status is announced, so a listener reading info()
      // on 'synced' never sees the failure that just ended.
      clearFailure();                        // one good tick clears the backoff
      lookAtOthers(true);
      setStatus('synced');
    } catch (e) {
      lookAtOthers(false);
      // Signed out (or signed in again) while this tick was on the wire: nothing
      // failed and nothing was refused. The next tick starts from what is true now.
      if (e && e.stale) return;
      // "Offline" was shown for a refused token, a 500, a broken cursor and a
      // flat tyre alike, so a device that had been failing for days looked the
      // same as one in a tunnel. Keep the reason; Me → Sync shows it.
      lastError = (e && e.message) ? String(e.message) : 'sync failed';
      lastErrorAt = Date.now();
      if (e && e.sessionExpired) {
        /* A refused session is not a struggling server, and backing off from it
         * only delays the one thing that fixes it, a sign-in (audit A1). There
         * is no token left to send, so no request follows until there is. */
        failKind = '';
      } else if (e && e.throttled) {
        // A 429 already carries the server's own wait.
        failKind = 'throttled';
      } else {
        // Anything else backs off on its own so a struggling server is not held
        // down by its clients. An answer with a failure code is the server's
        // trouble; no answer at all is the network's, and only that one is
        // "No signal".
        failKind = (e && e.httpStatus) ? 'error' : 'offline';
        if (failKind === 'offline' && begun !== lineUps) pullAfter = true;    // asked before the signal came back: again, at once
        else {
          failStreak += 1;
          const wait = backoffMs();
          if (wait > 4000) { pauseUntil = Date.now() + wait; ls.setItem('syncPauseUntil', String(pauseUntil)); }
        }
      }
      ls.setItem('lastSyncError', lastError);
      ls.setItem('lastSyncErrorAt', String(lastErrorAt));
      if (failKind) ls.setItem('syncFailKind', failKind); else ls.removeItem('syncFailKind');
      setStatus(e && e.sessionExpired ? 'signedout' : failKind === 'throttled' ? 'waiting' : failKind);
    } finally {
      busy = false;
      if (pullAfter && token) { pullAfter = false; setTimeout(tick, 0); }
    }
  }

  /* A PUSH THAT DID NOT GO KEEPS NOTHING NEW OUT (25 Dec 2026). It ended the tick, so for as long as the server failed on
   * what this phone sends, or the line was too thin to carry it, the phone did not hear what everybody else did either.
   * The page is asked for all the same, and then the failure is told, with its wait. Not when it would only fail the same
   * way: no network at all, a session that has ended, a server that asked for a pause. */
  const mayPull = (e) => !!e && (e.httpStatus > 0 || e.name === 'AbortError' || e.unread === true);

  /* Pull now. A sign-in wants its data on the next round trip, not on the next
   * four-second tick; if a tick is already on the wire, this one follows it the
   * moment it ends. */
  function pullSoon() {
    if (busy) { pullAfter = true; return; }
    tick();
  }

  /* The network came back. A back-off built up while it was gone is waited out
   * no longer -- the reason for it has just ended, and five minutes of
   * "No signal" with the signal back is the same lie as A1. A pause the SERVER
   * asked for (429) is kept: that one is about the server, not the network. */
  function onOnline() {
    lineIsUp();
    /* A request that is still out went over the line that was lost, and its limit is up to a minute away, with everything
     * else waiting behind it. It has a moment to be heard of; a page that is coming has its own time again with the next
     * piece (readAnswer). The server takes a push that comes twice as one. */
    if (wire && wire.soon) wire.soon(LINE_BACK_MS);
    photoNotes.forEach((n) => { n.after = 0; });
    tick();
  }
  /* With the wait goes what it had grown to: the first request on a line that is just back often fails, and that was the
   * eighth failure in a row and five minutes more. And a request still out from before says nothing about the line now:
   * it was counted when it gave up, a minute after the signal was there (six minutes to the server, measured,
   * test_sync_line.js L12). `lineUps` is how a tick knows that it began before. */
  function lineIsUp() {
    lineUps++;
    if (failKind !== 'throttled') { pauseUntil = 0; ls.removeItem('syncPauseUntil'); }
    if (failKind === 'offline') failStreak = 0;
  }

  // Build the wire record for an outbox key. Reads tombstones too (so deletes
  // sync) via the raw getter. Returns null if the row truly vanished.
  async function recordForKey(key) {
    const i = key.indexOf('|');
    const store = key.slice(0, i), id = key.slice(i + 1);
    const rec = (DB._rawGet ? await DB._rawGet(store, id) : await DB.get(store, id));
    if (!rec) return null;
    return { store, id, data: rec, updatedAt: rec.updatedAt || 0 };
  }
  /* WHAT A CHANGE STARTED FROM, AND WHAT IT CHANGED (server bug D2; the contract's third revision, 19 Dec 2026). A
   * record whose snapshot is of the whole copy its change started from carries both, and never one without the other:
   * `base`, the server's stamp of that copy, and `touched`, every top-level field the record as it goes has changed
   * since -- a value changed, a field added or taken off; [] when nothing has. A server holding a newer copy keeps this
   * device's value of every field named and puts back its own of every other, merges by its domain rules and stamps the
   * result above both, so this device pulls it: nothing is refused as stale on that road.
   *   `base` alone was the first contract, and it lost work: refused as stale on it, the re-apply here put back only
   * the R fields it could name, so labour hours saved with a note were dropped with nothing owed and nobody told (this
   * lane's probe, 18 Dec). `touched` naming R fields alone was the second, and it lost work the other way: every field
   * it left out went in as the phone held it, so a storekeeper's part issue made on an old copy put back the
   * supervisor's reassignment (R2-2). A record whose snapshot cannot say -- none, or an earlier build's of the R
   * fields alone -- goes with neither, as from every build before these, and the server judges it by its stamp.
   *   The third is `sending`, which one this is and what the ones before it said (22 Dec; v2/db.js, _sendAs): the
   * answer to any of them may have been lost, and only the server knows what it took. Written down before the request
   * goes; where it cannot be, the pair goes alone, as it did, with every field once sent still named.
   *   For the records of one push, as they go out: put on each, after they are read, not before -- a wait ahead of the
   * reads hid test_v2_daily_work.js K5's check that a tick waits for the waiting list a reload rebuilds. A snapshot
   * that cannot be read sends none of it.
   *   Nor is a stamp more than the server's own five minutes ahead of its clock (decidePage's window, server bug D3):
   * no copy the server holds carries it. It is this PC's own fast clock -- a save made before saves were stamped
   * with the server's, or since the clock jumped -- and the server stored that save clamped to its time. Sent, it
   * would say this change was made on a copy newer than anything the server has, so whatever landed since would be
   * written over rather than merged, and under the contract an owner's push could take back down a reading somebody
   * else had moved up. Not known, so nothing goes, on either road of the push.
   *   Ahead of the LATER of two readings of its clock: this phone's (now()) and the time the server last gave. now()
   * is this phone's clock and the difference measured at the last pull, so a clock put back since -- by hand, by the
   * network, by a PC's flat battery at the next start -- reads the server's own stamps as hours in the future until
   * the next pull, and the push goes before it. The pair was left off every change waiting then, and a mechanic's
   * offline note re-opened the card the supervisor had closed, as on the build before it (test_seam_data.js, 3). */
  async function sayWhatChanged(recs, dg) {
    const latest = Math.max(now(), serverAt) + (typeof PullApply.FUTURE_MS === 'number' ? PullApply.FUTURE_MS : 300000);
    let said = null;
    if (DB.sending) { try { said = await DB.sending(recs, PAGE, ++sendNo, latest, dg); } catch (e) { said = null; } }
    if (!said) {
      said = {};
      let bases = {};
      try { bases = DB.basesOf ? await DB.basesOf(recs.map((r) => r.store + '|' + r.id)) : {}; } catch (e) { bases = {}; }
      for (const r of recs) {
        const b = bases[r.store + '|' + r.id];
        if (b && b.snap && b.baseAt <= latest && DB.touchedFrom) said[r.store + '|' + r.id] = { base: b.baseAt, touched: DB.touchedFrom(r.store, b.snap, r.data) };
      }
    }
    for (const r of recs) Object.assign(r, said[r.store + '|' + r.id]);
  }
  // What a sending the server has answered accounts for: itself, and what it came after from other pages (DB.rebase).
  function heardBy(rec) {
    const s = rec.sending, out = {};
    if (s) [s.id].concat(s.over || []).forEach((x) => { out[x[0]] = x[1]; });
    return s ? out : null;
  }
  /* A server copy as a base: the whole copy, at the stamp the server keeps the row under -- the one a later push's
   * `base` is compared with (server bug D2). That is the answer's own stamp where it has one; a row written before the
   * server stamped its payloads can carry an older one inside its data, and a base taken from that would be stale
   * against the very copy it came from. */
  const asBase = (data, at) => (Number.isInteger(at) && data && typeof data === 'object'
    ? Object.assign({}, data, { updatedAt: at }) : data);

  /* A GO OR A HOLD ON A GATE CHECK THAT HAS MOVED ON SINCE (v2/pullapply.js gateSteps, which says when, and why it is
   * not put back). Its key goes on the refused list and stays on the "to send" one, as a refusal in a batch leaves it:
   * nothing sends the old decision, Retry sends back the server's own copy, which changes nothing, and the next one
   * its author saves takes the key off (markDirty) and starts from the check as it then stands. BEFORE that copy is
   * written, so a page closed between the two leaves a decision that was told, not one that went without a word.
   * False when the key is there already: the push of a tick runs before its pull, so the server may have refused this
   * decision first, and its reason stays. */
  function refuseStep(key, reason) {
    readRefused();
    if (quarantine[key]) return false;
    quarantine[key] = { at: Date.now(), status: 409, reason: reason };
    if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }
    saveQuarantine();
    return true;
  }
  const putAside = (key) => !!quarantine[key];             // turned down by the server, and told
  // Whose change a pending key is: who saved it (markDirty), or whom the server will take it from.
  const madeBy = (key) => outboxBy[key] || tokenUser();

  /* A `"stale"` refusal, resolved without anybody being asked about a clock.
   *
   * The server refused this record because the stored row's updatedAt is not lower
   * than ours -- and `updatedAt` came off a phone. Contract §4.0: a phone set
   * forward wins every comparison and one set back loses every one, so there is
   * nothing a person could usefully be asked here and no timestamp worth showing
   * them. What there IS, is the server's own copy, carried in the refusal.
   *
   * So: take that copy, put this device's change back on top of it (every field
   * DB.touched() names, measured against the copy the change started from, and a
   * field the change took off taken off again -- the same fields a pull puts back,
   * v2/pullapply.js keepPending, less a gate check's steps where the check has moved
   * on, and a job's where it was sent back since, gateSteps), and stamp it above the stored row. A field left
   * at the server's value here would go home as this device's change on the next
   * push, and the change itself would be gone with nobody told (this lane's probe,
   * 18 Dec: labour hours saved with a note). The `+1` is load-bearing -- step 6
   * compares STRICTLY greater, so an equal timestamp loses silently, which is the
   * original bug wearing the fix's clothes. Written with putRaw so it is not
   * re-stamped, and the key STAYS in the outbox: the next tick pushes it.
   *
   * Returns true if the key is still in play, false if it cannot be resolved here
   * -- and then the caller names it, with a reason and a Retry -- or the reason a go
   * or a hold was left out, on the refused list already. */
  async function reapplyStale(key, r, dg) {
    const rounds = staleRounds[key] || 0;
    if (rounds >= STALE_RETRIES) return false;             // budget spent
    staleRounds[key] = rounds + 1; saveStaleRounds();
    const i = key.indexOf('|');
    const store = key.slice(0, i), id = key.slice(i + 1);
    const srv = r.server;
    // Over the server's byte cap: it named the refusal but could not afford to
    // carry the copy. Defer the key one tick and let the next /pull deliver it,
    // inside this same budget — one stale job card full of inline photos must not
    // become a 6 MiB response, and must not become a silent loss either.
    if (!srv || !srv.data || typeof srv.data !== 'object') return true;
    const seq = writeSeq.get(key) || 0;
    const local = DB._rawGet ? await DB._rawGet(store, id) : await DB.get(store, id);
    const was = {};
    const fields = (DB.touchedMany ? await DB.touchedMany(store, [id], was) : {})[id] || [];
    // Another person's copy was opened while this was read: what is said from here on would go on their refused list.
    if (dg !== null && DB.gen() !== dg) throw staleCopy();
    if (!local) return false;                              // the row went away under us
    if (retired(store, srv.data, local)) return false;     // history now: no place for our change, and its author is told
    // Nothing we can name as ours. Not "nothing changed" -- it also means no
    // snapshot was recorded, or an earlier build's was too large to hold, and they
    // are the same answer: do not guess which field was whose. Surface it instead.
    if (!fields.length) return false;
    const step = PullApply.gateSteps ? PullApply.gateSteps(store, srv.data, local, fields, was[id], madeBy(key)) : { names: fields };
    const merged = Object.assign({}, srv.data);
    for (const f of step.names) PullApply.putBack(store, merged, srv.data, local, f, was[id]);
    merged[keyField(store)] = id;                          // the server's copy decides nothing about the key
    // Nothing of ours left on it: the server's copy, at the server's stamp.
    if (step.names.length) merged.updatedAt = Math.max(Number(srv.updatedAt || 0) + 1, now());
    if (step.refused) refuseStep(key, step.refused);
    // The change now sits on the server's copy, so that copy is its base, `base` and all (server bug D2).
    await DB.putRaw(store, merged, asBase(srv.data, srv.updatedAt), dg, { left: step.left });
    if (step.done && seq === (writeSeq.get(key) || 0)) dropKey(key);   // nothing left to send (gateSteps), nor saved since
    if (step.moved && cbApplied) cbApplied(1);             // the pull may not bring this copy again: the screens read it now
    return step.refused || true;
  }

  async function push() {
    await flushPhotos();                       // the links of the photos that have gone, and the next one started
    readList();                                // what another tab has settled since is not sent again
    if (knocked) saveOutbox();
    if (!outbox.size) return;
    /* The copy this push is made from. An answer that comes back after another person's copy was opened is about
     * the copy before: applied now it would take keys off the wrong list. It is dropped; the keys are still on their
     * own copy's list, and the server's identical-copy check makes sending them again from there a no-op. */
    const gen = copyGen;
    const dgPush = DB.gen ? DB.gen() : null;
    // Bounded per tick, so a large outbox can never starve pull(). The rest goes
    // out on following ticks; the poller runs every 4s.
    const me = tokenUser();
    const keys = insideLast([...outbox]).filter((k) => !quarantine[k] && (!outboxBy[k] || outboxBy[k] === me));
    if (!keys.length) return;
    setStatus('syncing');

    // ONE request for the whole batch.
    //
    // This used to send one record per request, sequentially, to keep a single
    // poison record from 4xx-ing the batch. It worked, and it made sync feel
    // broken: forty pending records meant forty round trips in a row against a
    // serverless function, so a storekeeper who counted a shelf offline watched
    // a spinner for most of a minute once the signal came back.
    //
    // The isolation is kept without the round trips. The server applies each
    // record independently and now names the ones it turned away, so a mixed
    // batch commits what it can and reports the rest. Against a server too old
    // to answer that way we fall back to the one-at-a-time walk below, which is
    // the only way to learn which record it objected to.
    const recs = [];
    const byKey = new Map();
    const readAt = new Map();                  // key -> its write count when it was read for this push (writeSeq)
    const settled = (key) => (writeSeq.get(key) || 0) === readAt.get(key), began = look();
    const sentAs = new Map();                  // key -> the record as it went, for onServer below
    const refusedOf = (key) => { const rec = sentAs.get(key); return (rec && rec.updatedAt) || 0; };     // see replaced()
    /* The rates, the lists and the insurers are one row (`meta|garage`), so its key does not say what was not saved: the names
     * of the fields this device had changed are kept with the refusal (refused(); next/insurewords.js). Names, no values. */
    const namedIn = (key) => { const rec = sentAs.get(key); return rec && rec.store === 'meta' && Array.isArray(rec.touched) ? { fields: rec.touched.slice() } : {}; };
    /* A RECORD THE SERVER TOOK WHILE IT WAS SAVED AGAIN HERE stays on the list (writeSeq), and the change still owed
     * now sits on the copy that went, not on the one it was first made on (server bug D2). Its base is moved to that
     * copy: left where it was, the next push would tell the server this device had never seen its own write, and a
     * field put back in between -- high, then normal again -- would read as nobody's change and never go. A record
     * that settled took its base off the list with it (dropKey). */
    const onServer = async (key) => {
      const rec = sentAs.get(key);
      if (!rec || settled(key) || !DB.rebase) return;
      try { await DB.rebase(rec.store, rec.id, rec.data, dgPush, { heard: heardBy(rec), base: rec.base }); } catch (e) { /* the next push is judged as before */ }
    };
    /* A SAVE ANOTHER TAB MADE OF A RECORD WHILE IT WAS OUT counts as one of this tab's (writeSeq): the row does not
     * stand as it went. Settled all the same, the other tab's change went off the list and lost the copy it is measured
     * from with this one's. */
    const savedElsewhere = async (keys) => {
      const went = {};
      keys.forEach((key) => { const rec = sentAs.get(key); if (rec && settled(key)) (went[rec.store] = went[rec.store] || []).push(rec); });
      for (const store of Object.keys(went)) {
        let rows = {};
        try { rows = await DB.bulkRawGet(store, went[store].map((r) => r.id)); } catch (e) { /* judged by this tab's own saves, as before */ }
        went[store].forEach((r) => {
          const row = rows[r.id], key = store + '|' + r.id;
          if (row && (row.updatedAt || 0) !== r.updatedAt) writeSeq.set(key, (writeSeq.get(key) || 0) + 1);
        });
      }
      if (gen !== copyGen) throw staleCopy();
    };
    /* A RECORD THE SERVER HOLDS AS IT WENT, UNDER AN EARLIER STAMP (contract 2.2, `same`): what was changed on it was
     * changed back before it went, and nothing was stored. The row here takes the server's stamp, and so does the copy
     * anything saved meanwhile is measured from. With its own, the later one, a change somebody else made before it and
     * sent after it is the older of the two and never comes in: two people with no signal at once, and one phone went
     * on without the other's remark for good. Done before the key leaves the list, so a page closed in between has it
     * to do again. */
    const asItStands = async (list) => {
      for (const s of (Array.isArray(list) ? list : [])) {
        const key = s ? byKey.get(s.store + '|' + s.id) : undefined, rec = sentAs.get(key);
        if (!rec || !Number.isInteger(s.updatedAt) || !DB.restamp) continue;
        try { await DB.restamp(rec.store, rec.id, rec.updatedAt, s.updatedAt, dgPush); } catch (e) { /* it keeps its own, as before */ }
        sentAs.set(key, Object.assign({}, rec, { data: Object.assign({}, rec.data, { updatedAt: s.updatedAt }) }));
      }
      if (gen !== copyGen) throw staleCopy();
    };
    /* A FULL BATCH STILL TAKES THE REST OF ITS PARTS. The batch is the first of the list, in the list's order, because
     * what is saved first may have to be there first (a pass, and the card that closes on it). But a part's count and
     * the stock lines that explain it go in one push: the server calls the change accounted for only by lines stored
     * with it (sync_server.py _log_stock_moves), and shows the owner the others as stock nobody can explain. So once the
     * batch is full, the list is read on for what belongs to a part that is in it, and for nothing else. */
    let bytes = 0, full = false;
    const partsIn = new Set();
    const mayBelong = (key) => (key.indexOf('ledger|') === 0 ? partsIn.size > 0 : key.indexOf('parts|') === 0 && partsIn.has(key.slice(6)));
    for (const key of keys) {
      if (full && !mayBelong(key)) continue;
      readAt.set(key, writeSeq.get(key) || 0);
      let rec = await recordForKey(key);
      if (gen !== copyGen) throw staleCopy();
      /* A PHOTO THIS PAGE HAS ALREADY SENT, BACK ON THE RECORD AS BYTES (round 3). A save that read the card before
       * the photo's hosted link was written, and wrote after it, puts the bytes back; the photo's queue entry is gone
       * by then, so nothing above holds the record (measured, and seen in the hand run: the server kept one after
       * photo as its bytes). The link is known: it is written onto the record here, in one step with the read, and
       * the record goes with it. */
      if (rec && carriesHosted(rec.data)) {
        await healHosted(rec.store, rec.id);
        if (gen !== copyGen) throw staleCopy();
        readAt.set(key, writeSeq.get(key) || 0);
        rec = await recordForKey(key);
        if (gen !== copyGen) throw staleCopy();
        if (rec && carriesHosted(rec.data)) swapHosted(rec.data);   // an older db.js: at least the server gets links
      }
      if (!rec) { dropKey(key); saveOutbox(began); continue; }   // row vanished
      /* A copy with private fields removed must never be written back: the server would store the gaps as the record.
       * ONE EXCEPTION, the office's policy save (insurance-tracker-owner-answers.md 2). The office is sent the garage row
       * without its money fields, and a bus without its crew phone, and a policy saved there is also the bus's Insurance
       * paper and the garage row's link to the insurer: held here, the policy would be on that one device and nowhere
       * else, with nothing said. It is safe because the server stores none of this copy: insurance_rules.part_write()
       * builds on the STORED record and takes only those papers, or only `policyInsurer`, from the body. The record goes
       * with its `_redacted` still on it, and that is the second guard: from a login that may write the whole record (the
       * owner signed in here with the office's row still waiting) the server refuses a `_redacted` copy. The mark is set
       * by Policy.save (v2/ui/policy.js), kept by the pull on a save still waiting to go (PullApply.insuranceOnTop), and
       * means something on these two records only (PullApply.insuranceSave). */
      if (rec.data && rec.data._redacted && !PullApply.insuranceSave(rec.store, rec.id, rec.data)) { dropKey(key); saveOutbox(began); continue; }
      /* A RECORD DELETED IN FAVOUR OF ANOTHER GOES ONCE THE SERVER HAS THE OTHER (insurance-tracker-contract.md §4.1.3,
       * §5.2). A policy corrected to another run-out day is a new record plus a tombstone of the old one naming it
       * (`correctedTo`). Measured (test_v2_insurance_db.js check 4), the tombstone could go first: the list keeps a key
       * where it was FIRST written, so an old record still waiting to go (saved with no signal, then corrected) stood
       * ahead of its replacement. And when the two went in one push and the server refused the replacement, the
       * tombstone was taken all the same, and every device was left with neither term for that bus. So a tombstone
       * waits while its replacement is still on the list to send: a tick after the replacement lands, or for as long
       * as the server refuses it -- the old term stays meanwhile, which is the side to fail on. (The server keeps the
       * right enteredBy in either order; this is about never having neither.) */
      const to = rec.data && rec.data._deleted && typeof rec.data.correctedTo === 'string' ? rec.data.correctedTo : '';
      if (to && to !== rec.id && owes(rec.store, to)) continue;         // on the list, or refused
      if (leftBehind.has(key) && hasOwnBytes(rec)) continue;            // its photo is another tab's to send (lookAtOthers)
      /* A RECORD WHOSE PHOTO IS STILL ON ITS WAY TO A URL WAITS (round 3, item 1): a tick, or until its link is there,
       * by where the photo stands in it (photoHolds). The server unions photo lists by value (`_MERGE_UNION_BY`), so a
       * card sent with bytes once held the picture twice, its bytes for good. */
      if (photoHolds(key, rec, recs.length)) continue;
      /* A CARD IS NOT SENT AS CLOSED WHILE A PHOTO OF IT IS STILL WAITING (round 3, returned a third time: the audit's
       * point 1). Its photos go as links only (outgoing), so a close sent before they had gone reached the server with
       * empty photo lists, and the server's close rule refused it: the person was told the server did not take it, to
       * fix or discard, for a close that would have gone by itself a moment later. It stays on the list until its
       * photos have links, then goes with them. An open card's other changes still go meanwhile (photoHolds). */
      if (closesHere(rec) && (photoWaits(key) || hasOwnBytes(rec))) continue;
      rec = outgoing(rec);                       // its joined photo lists: links only, each once (see JOINED)
      // Measure before adding. A single record over the budget still goes on
      // its own, because dropping it would wedge the outbox forever — better
      // one oversized request that may fail than a row that is never tried.
      const size = JSON.stringify(rec).length;
      const part = rec.store === 'parts' ? String(rec.id) : rec.store === 'ledger' ? String((rec.data || {}).partId || '') : '';
      if (recs.length >= PUSH_PER_TICK || (recs.length && bytes + size > pushRoom)) full = true;
      if (full && !partsIn.has(part)) continue;
      if (part) partsIn.add(part);
      recs.push(rec);
      bytes += size;
      byKey.set(rec.store + '|' + rec.id, key);
      sentAs.set(key, rec);
    }
    if (!recs.length) return;
    await sayWhatChanged(recs, dgPush);
    if (gen !== copyGen) throw staleCopy();

    if (!token) throw noTokenNow();
    const sent = token;
    const res = await sendRecords(recs, bytes);  // offline → retry later, keep keys

    if (gen !== copyGen) throw staleCopy();
    if (res.status === 401) throw sessionDead('push', sent);
    if (res.status === 429) throw await throttled(res, 'push');
    if (res.status >= 500) throw httpError('push', res.status);

    /* AN ANSWER THIS DEVICE CANNOT READ SETTLES NOTHING (server bug D5, 17 Dec 2026). A 2xx whose body would not
     * parse -- cut off after its headers on a phone's link, or a page some box between here and the server answered
     * with -- was read as `{}`, went down "an older server" below, and took the whole batch off the list: measured,
     * every record of the batch gone and nobody told, and whatever the lost body refused or found stale never looked
     * at. Every answer the server gives a push it took says `ok: true` (sync_server.py push()), so a 2xx settles
     * the batch only when it parsed and says so. Anything else keeps it and fails the tick, as an unreadable /pull
     * does: the next tick sends the same records again, which the server takes as the same write (its replay
     * check), and the back-off stops a link that cuts every answer short from being sent the batch every four
     * seconds. */
    let body = null;
    try { body = await res.json(); } catch (e) { body = null; }
    if (gen !== copyGen) throw staleCopy();
    if (res.ok && !(body && body.ok === true)) throw unreadAnswer('push');
    if (!body || typeof body !== 'object') body = {};
    if (res.ok) await savedElsewhere([...byKey.values()]);
    await asItStands(body.same);

    /* SAME REFUSAL, ONE FATE (the stage-1 hand-over, round 2). The server answers a refused record pushed ON ITS OWN
     * with a 403 that carries the same `refused` list a batch's 200 carries (sync_server.py, /push: "older clients
     * read [it] to decide to quarantine"). This only read the list on a 200, so a lone refusal went down the slow
     * path below: sent again, refused again, put aside with the 403's generic words instead of the server's reason,
     * and taken off the list -- while the same refusal inside a batch stayed on it. And a lone STALE record, which
     * the server answers the same way, was put aside as refused instead of re-applied. Now both are read here. */
    if ((res.ok || res.status === 403) && Array.isArray(body.refused)) {
      /* The server took what it could and named what it would not — and one of
       * those names is not a refusal at all.
       *
       * `"stale"` is the literal string the server uses for a record that lost the
       * updatedAt comparison (contract §4.1, §4.3); every other reason is a prose
       * sentence, which is why switching on it is safe. It is the only reason this
       * device can do anything about, because the refusal carries the server's own
       * copy: re-apply and push again. Quarantining it would be the old bug with a
       * message attached — the change would still never reach the server. */
      const refusals = [];
      let theirs = 0;                            // rows the server's copy has just replaced: the screens read again
      for (const r of body.refused) {
        const mapKey = r.store + '|' + r.id;
        const key = byKey.get(mapKey);
        if (!key) continue;
        byKey.delete(mapKey);
        if (r.reason === 'stale') {
          /* THE OFFICE'S POLICY SAVE, and somebody else has changed that insurance since the copy it was made on. It is
           * never re-applied: what it was made on goes with it (`_insuranceSeen`), so it can only be refused again, and so
           * would every later save made on this row. The server's copy takes its place, and the person is told, as below.
           * Not left to the next pull: that copy may have been pulled already (insuranceOnTop) or carry an older stamp
           * than this save's. A copy too big to come with the refusal is fetched with its store. */
          const mine = await recordForKey(key);
          if (gen !== copyGen) throw staleCopy();
          if (mine && PullApply.insuranceSave(mine.store, mine.id, mine.data)) {
            if (!settled(key)) continue;                     // saved again while this was out: that one is judged next tick
            const srv = r.server && r.server.data && typeof r.server.data === 'object' ? r.server : null;
            await DB.putRaw(mine.store, srv ? srv.data : Object.assign({}, mine.data, { updatedAt: 0 }),
              srv ? asBase(srv.data, srv.updatedAt) : undefined, dgPush);
            if (!srv) addRefetch(mine.store);
            theirs++;
          } else {
            // Still in play: the key stays in the outbox and goes out next tick. Or a decision on a gate check that has
            // moved on, told with its own reason.
            const again = await reapplyStale(key, r, dgPush);
            if (again) { if (again !== true) refusals.push(again); continue; }
          }
          // Two rounds and it still will not land, or we cannot say what this
          // device changed. That is the residual contract §4.1 calls **R**, and it
          // is the one case a person is told about — with a reason and a Retry
          // (clearQuarantine), never with a question about a clock.
          readRefused();
          quarantine[key] = Object.assign({ at: Date.now(), status: 409, reason: 'stale-unresolved', of: refusedOf(key) }, namedIn(key));
          saveQuarantine();
          if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }
          refusals.push('stale-unresolved');
          continue;
        }
        // Saved again while this push was out (writeSeq): that newer version is the one tried next tick, and judged.
        readRefused();
        if (!settled(key)) continue;
        quarantine[key] = Object.assign({ at: Date.now(), status: 403, reason: r.reason || '', of: refusedOf(key) }, namedIn(key));
        saveQuarantine();
        refusals.push(r.reason || 'refused');
      }
      // A refused write is the quietest way to lose work: the change sits in
      // this phone's database, "Waiting to send" drops to zero, and the server
      // never has it. The server says WHY — pass it on.
      if (refusals.length && cbRefused) cbRefused(refusals.length, refusals);
      // Now the comment is true: what is left really did land. A staleness drop
      // used to be cleared here too, with the screen reporting it sent. (A 403
      // applied nothing at all, so on one nothing leaves the list here.)
      if (res.ok) for (const key of byKey.values()) { if (settled(key)) dropKey(key); }
      saveOutbox(began);
      if (res.ok) for (const key of byKey.values()) await onServer(key);
      if (theirs && cbApplied) await cbApplied(theirs);
      return;
    }

    if (res.ok) {
      // An older server: no `refused` list, but a 200 that says ok means it applied
      // what it understood. Clearing the batch is right — a record it silently skipped
      // would otherwise be resent forever.
      for (const key of byKey.values()) { if (settled(key)) dropKey(key); }
      saveOutbox(began);
      for (const key of byKey.values()) await onServer(key);
      return;
    }

    // A 4xx for the batch as a whole. Which record caused it is unknowable from
    // here, so walk them once to find out — the slow path, taken only when
    // something is actually wrong.
    for (const key of byKey.values()) {
      readAt.set(key, writeSeq.get(key) || 0);
      const readNow = look(), read1 = await recordForKey(key);
      if (!read1) { dropKey(key); saveOutbox(readNow); continue; }
      const rec = outgoing(read1);               // the same copy the batch sent: links only, each once
      await sayWhatChanged([rec], dgPush);       // measured against this read: a save since the batch's is in it
      if (gen !== copyGen) throw staleCopy();
      sentAs.set(key, rec);
      if (!token) throw noTokenNow();
      const sent1 = token;
      const one = await sendRecords([rec], JSON.stringify(rec).length);
      if (one.ok) {
        // Read by the batch's rule above: a 2xx settles the record only when it parsed and says ok.
        let said = null;
        try { said = await one.json(); } catch (e) { said = null; }
        if (!(said && said.ok === true)) throw unreadAnswer('push');
        await savedElsewhere([key]);
        await asItStands(said.same);
        if (settled(key)) dropKey(key);
        else await onServer(key);
        saveOutbox(readNow);
        continue;
      }
      if (one.status === 401) throw sessionDead('push', sent1);
      if (one.status === 429) throw await throttled(one, 'push');
      if (one.status >= 400 && one.status < 500 && one.status !== 429) {
        if (!settled(key)) continue;            // saved again meanwhile: the newer version is tried next tick
        let why = '';
        try { why = ((await one.json()) || {}).error || ''; } catch (e) { /* no body */ }
        readRefused();
        quarantine[key] = Object.assign({ at: Date.now(), status: one.status, reason: why }, namedIn(key));
        saveQuarantine();
        dropKey(key); saveOutbox(readNow);
        if (cbRefused) cbRefused(1, [why || ('server said ' + one.status)]);
        continue;
      }
      throw httpError('push', one.status);    // lock/5xx → stop, retry later
    }
  }

  /* PHOTO LISTS THE SERVER JOINS BY VALUE (sync_server.py _MERGE_UNION_BY / _union_by): it keeps the list it is sent,
   * as it is sent, and then every entry it held before that the list lacks -- nothing is ever let go. So bytes that
   * reached it once stayed beside the photo's link for good, on every device that pulled the record, and one more
   * entry came with every later save (round 3, returned twice: the audit's point 1, by two roads -- a send that came
   * due while a picture was being made small, and uploads failing while the sends got through).
   * NO PUSH CARRIES A PHOTO'S BYTES IN ONE OF THESE LISTS, AND NONE CARRIES AN ENTRY TWICE (outgoing). A record goes
   * with its links, each once; a photo's bytes stay on this device, on the waiting list (photoQ), which is the photo's
   * keeper until its upload works, and then its link is put on the record (swapOne) and goes. A pull keeps a waiting
   * photo's bytes on this device's copy (withWaiting), so another device's change never takes it off the screen. */
  const JOINED = { jobcards: ['beforePhotos', 'afterPhotos', 'billPhotos'], buses: ['photos'] };
  /* A policy's PDF (insurance-tracker-contract.md §4.1.1, §8): a list of one link, so that a PDF taken with no signal
   * waits on this device as a photo does -- its bytes never in a push, put back after a pull -- until its link is on
   * the record. Not a list the server joins; the same keeping of bytes off the wire is what it needs. */
  JOINED.policies = ['pdf'];
  /* THIS DEVICE'S OWN MARKS ON A RECORD, NEVER SENT (round 3, returned a third time). Two things only this device knows,
   * kept on the record itself, in its database (the small storage beside it can be full: the audit's point 4):
   *   _unsent      { field: [fingerprint] }: photos this phone took that have not reached the server. The waiting list
   *                (photoQ) is the working copy; these marks rebuild it after a reload when the list could not be
   *                written (requeueUnsent). Bytes with no mark are never sent: the old app keeps a photo taken with
   *                no signal as bytes, and the server already holds them.
   *   _closedHere  who closed the card on this device, until the server's own closedBy comes back: nobody on this
   *                device is offered Sign off on a close the server has not got (the audit's point 2).
   *   _refusedHere { field: [fingerprint] }: photos this phone took that the server will never take. They stay on
   *                this phone's card, saying so, through a pull too, and count for nothing (small things 1 to 3).
   * The marks are written in the same write that puts a photo's bytes on its record (markTaken, from the screen), and
   * they, not the list in the small storage, say which bytes are this phone's (the audit's point 5): those a send
   * leaves out (outgoing), the tiles call "Sending", a close waits for, and a reload sends again. Bytes with no mark,
   * on no list, are the server's (the old app keeps a photo taken with no signal as bytes): they go as they came, are
   * never sent again, and count as photos. outgoing() takes the marks off every send; a pull keeps them (withMarks). */
  const LOCAL_MARKS = ['_unsent', '_closedHere', '_refusedHere'];
  const isBytes = (p) => typeof p === 'string' && p.slice(0, 5) === 'data:';
  function once(list) {
    const out = [];
    for (const p of list) if (out.indexOf(p) < 0) out.push(p);
    return out;
  }
  /* `lines`, beside `data` on every part and stock line: this phone's counts go by its stock lines, so the server moves
   * a count by the line, once, and does not take the number this phone has left (saathi-next-small-rules-ui.md, R6a). A
   * server from before does not read it. */
  const COUNTED_BY_LINES = ['parts', 'ledger'];
  // The copy of a record that goes to the server: its joined photo lists with no bytes and no entry twice, and none of
  // this device's own marks (LOCAL_MARKS).
  function outgoing(rec) {
    if (!rec || !rec.data) return rec;
    if (COUNTED_BY_LINES.indexOf(rec.store) >= 0) return Object.assign({}, rec, { lines: 1 });
    const fields = JOINED[rec.store] || [];
    let data = null;
    for (const m of LOCAL_MARKS) {
      if (rec.data[m] === undefined) continue;
      if (!data) data = Object.assign({}, rec.data);
      delete data[m];
    }
    for (const f of fields) {
      const v = rec.data[f];
      if (!Array.isArray(v)) continue;
      const own = ownTest(rec.store, rec.data, f, true);  // this phone's photos the server has not got; the rest go as they came
      const w = once(v.filter((p) => !own(p)));
      if (w.length === v.length) continue;
      if (!data) data = Object.assign({}, rec.data);
      data[f] = w;
    }
    return data ? Object.assign({}, rec, { data: data }) : rec;
  }
  // A record as a pull brings it, with this device's waiting photos put back where they were taken (not sent yet,
  // so the server cannot have them).
  function withWaiting(store, id, data) {
    const fields = JOINED[store];
    if (!fields || !data) return data;
    const pre = store + '|' + id + '|';
    let out = null;
    for (const qk of Object.keys(photoQ)) {
      if (qk.indexOf(pre) !== 0) continue;
      const f = qk.split('|')[2], p = photoQ[qk];
      if (fields.indexOf(f) < 0 || !isBytes(p)) continue;
      const cur = (out || data)[f];
      const list = Array.isArray(cur) ? cur : [];
      if (list.indexOf(p) >= 0) continue;
      if (!out) out = Object.assign({}, data);
      out[f] = store === 'policies' ? [p] : list.concat([p]);     // a policy has one document, and the waiting one takes its place
    }
    return out || data;
  }
  /* A record as a pull brings it, with this device's own marks (LOCAL_MARKS) kept from the copy it replaces: the
   * server never has them. `_closedHere` only while the card is still closed here and the server's closedBy has not
   * come back with it. */
  function withMarks(r, local) {
    if (!r || !r.data || !local) return r;
    let data = null;
    if (local._unsent && r.data._unsent === undefined) {
      data = Object.assign({}, r.data);
      data._unsent = local._unsent;
    }
    if (local._closedHere && !r.data.closedBy && (r.data.status === 'done' || r.data.status === 'verified')) {
      if (!data) data = Object.assign({}, r.data);
      data._closedHere = local._closedHere;
    }
    // A photo refused here is on this phone's card only: the server's copy never has it, so it is put back, mark and all.
    const ref = local._refusedHere;
    if (ref && typeof ref === 'object') {
      if (!data) data = Object.assign({}, r.data);
      if (data._refusedHere === undefined) data._refusedHere = ref;
      for (const f of Object.keys(ref)) {
        const fps = Array.isArray(ref[f]) ? ref[f] : [];
        const cur = Array.isArray(data[f]) ? data[f] : null;
        if (!cur || !Array.isArray(local[f])) continue;
        // A policy has one document: once another has come than this copy had, the one refused here is done with.
        if (r.store === 'policies' && local[f].some((p) => !isBytes(p)) && cur.some((p) => local[f].indexOf(p) < 0)) { delete data._refusedHere; continue; }
        const add = local[f].filter((p) => isBytes(p) && fps.indexOf(printOf(p)) >= 0 && cur.indexOf(p) < 0);
        if (add.length) data[f] = cur.concat(add);
      }
    }
    return data ? Object.assign({}, r, { data: data }) : r;
  }
  /* A photo this phone took, marked on its record (`on`), or the mark taken off once it has reached the server or the
   * server will never take it. In one step with the read (DB.patch); a record with nothing to change is not written. */
  function markUnsent(store, id, field, dataUrl, on) {
    if (!isBytes(dataUrl) || typeof DB.patch !== 'function') return Promise.resolve(null);
    const fp = printOf(dataUrl);
    return DB.patch(store, id, (rec) => markOn(rec, field, fp, on)).catch(() => null);
  }
  /* THE SCREEN'S HALF OF THE MARK (the audit's point 5): called on the record in the very write that puts a photo's
   * bytes on it (jobcard.js addPhoto, buses.js saveService), so no send can ever see the bytes without the mark. */
  function markTaken(rec, field, dataUrl) { return !!rec && isBytes(dataUrl) && markOn(rec, field, printOf(dataUrl), true); }
  function markOn(rec, field, fp, on, name) {
    const k = name || '_unsent';
    const m = rec[k] && typeof rec[k] === 'object' ? Object.assign({}, rec[k]) : {};
    const l = Array.isArray(m[field]) ? m[field] : [];
    if ((l.indexOf(fp) >= 0) === !!on) return false;
    m[field] = on ? l.concat([fp]) : l.filter((x) => x !== fp);
    if (!m[field].length) delete m[field];
    if (Object.keys(m).length) rec[k] = m; else delete rec[k];
    return true;
  }
  /* Is this photo on this record this phone's own, not on the server? Marked as taken here and not sent, on the waiting
   * list, or (withRefused) refused here. A test for one record's field, so the marks are read once. */
  function ownTest(store, rec, field, withRefused) {
    const set = (k) => new Set(rec && rec[k] && Array.isArray(rec[k][field]) ? rec[k][field] : []);
    const unsent = set('_unsent'), refused = withRefused ? set('_refusedHere') : new Set();
    const pre = store + '|' + (rec ? rec[keyField(store)] : '') + '|' + field;
    const waiting = new Set(Object.keys(photoQ).filter((qk) => qk === pre || qk.indexOf(pre + '|') === 0).map((qk) => photoQ[qk]));
    const marked = unsent.size > 0 || refused.size > 0;
    return (p) => isBytes(p) && (waiting.has(p) || (marked && (unsent.has(printOf(p)) || refused.has(printOf(p)))));
  }
  function ownPhoto(store, rec, field, dataUrl) { return ownTest(store, rec, field, true)(dataUrl); }
  // A photo of this record still on its way: what a close waits for (push). Not one refused here: that never goes.
  function hasOwnBytes(rec) {
    const fields = rec && JOINED[rec.store];
    if (!fields || !rec.data) return false;
    return fields.some((f) => Array.isArray(rec.data[f]) && rec.data[f].some(ownTest(rec.store, rec.data, f, false)));
  }
  /* THE WAITING LIST REBUILT FROM THE RECORDS (round 3, returned a third time: the audit's point 4). The list lives in
   * the small storage, and on a phone whose storage is full a photo was on the card, in this device's database, and
   * not on the list: after a reload it was never sent, and the card's close was refused for want of it. At start, and
   * when another person's copy opens, every photo marked as this phone's (`_unsent`) and still on its record as bytes
   * is put back on the list. The first tick waits for this (unsentReady). Every store a photo is queued for: the job
   * card's and the bus's lists, and a purchase's bill photo (one picture, not a list). insurance-claim-mail: an
   * incident's photo list and a claim's added damage photos, queued the same way; left off, a reload would leave the
   * claim sheet saying "photos still uploading" for ever. insurance-tracker: a policy's PDF (`pdf`, a list of one),
   * queued the same way when it cannot be sent at once (contract §8). */
  const PHOTO_STORES = ['jobcards', 'buses', 'purchases', 'incidents', 'claims', 'policies'];
  let unsentReady = Promise.resolve();
  async function requeueUnsent() {
    const gen = copyGen;
    let added = 0;
    for (const store of PHOTO_STORES) {
      let rows = [];
      try { rows = (await DB.all(store)) || []; } catch (e) { continue; }
      if (gen !== copyGen) return;
      for (const r of rows) {
        // Photos refused here, known again on a phone whose small storage could not keep the list of them.
        const rm = r && !r._deleted && r._refusedHere;
        if (rm && typeof rm === 'object') {
          const known = refusedMap();
          for (const f of Object.keys(rm)) (Array.isArray(rm[f]) ? rm[f] : []).forEach((fp) => { if (!known[fp]) known[fp] = 'refused'; });
        }
        const marks = r && r._unsent;
        if (!marks || typeof marks !== 'object' || r._deleted) continue;
        for (const f of Object.keys(marks)) {
          const fps = Array.isArray(marks[f]) ? marks[f] : [];
          const list = Array.isArray(r[f]) ? r[f] : (typeof r[f] === 'string' ? [r[f]] : []);
          for (const p of list) {
            if (!isBytes(p) || fps.indexOf(printOf(p)) < 0) continue;
            if (Object.keys(photoQ).some((qk) => photoQ[qk] === p)) continue;     // already waiting
            const base = store + '|' + r[keyField(store)] + '|' + f;
            let qk = base, n = 1;
            while (photoQ[qk] !== undefined) qk = base + '|' + (++n);
            photoQ[qk] = p;
            added++;
          }
        }
      }
    }
    if (added) savePhotoQ();
    await requeueMarks(gen);
  }
  /* A CREW HAZRI MARK MADE HERE THAT NEVER REACHED THE SERVER (review the-floor-1). The list of what is still to send
   * is in the small storage, and Chrome writes that to the disk well after IndexedDB has the record (more than 30 s and
   * less than 60 s, the review measured): a mark made with no signal and a power cut inside that was on the device,
   * shown as made, and never sent, so nothing that reads the server had it (the month, its Close, the salary sheet).
   * The server stamps `receivedAt` on every hz- entry it takes, and stores it above the phone's own stamp, so the next
   * pull brings that copy back here (test_hazri_server.py 3c); one made here and never taken has none. Each of those
   * goes back on the list, before the first tick, as a photo does above. Not one the server refused (quarantine: it
   * would only be refused again), nor one already listed here or in another tab. An entry is never changed once
   * written (contract §5 #3), so sending one the server took and this phone has not pulled yet is a no-op there (3d).
   * The fault is the data layer's and older than the hazri; the hazri's entries are the ones that carry the stamp to
   * tell them by. Its cost, Chrome 109 at 6x, the speed suite's 70 stored nights: one read of the store, 67 to 120 ms,
   * and 128 to 188 ms with 3,500 entries besides; an empty store, as every role but the hazri's has, 2 to 14 ms. */
  async function requeueMarks(gen) {
    let rows = [];
    try { rows = (await DB.all('hazri')) || []; } catch (e) { return; }
    if (gen !== copyGen) return;
    readList();
    let added = 0;
    for (const r of rows) {
      if (!r || r._deleted || typeof r.id !== 'string' || r.id.indexOf('hz-') !== 0 || r.receivedAt != null) continue;
      const key = 'hazri|' + r.id;
      if (outbox.has(key) || others.has(key) || quarantine[key]) continue;
      takeUp(key);
      if (!outboxBy[key] && actor) outboxBy[key] = actor;
      added++;
    }
    if (added) { saveOutbox(); kick(); }
  }

  // ---- Offline photo queue --------------------------------------------------
  // Feature code calls Sync.queuePhoto(store,id,field,dataUrl) when an upload
  // fails (offline). We store the data URL inline on the record now, remember the
  // key, and re-upload + patch the record to a server URL once back online.
  /* ONE ENTRY PER PHOTO, not one per field (round 3, item 1). The key was `store|id|field`, so the second photo
   * queued for a list field -- a card's second before photo, a bill's second page -- overwrote the first one's
   * entry, and the first stayed on the record as bytes for good: its upload was never tried. A photo for a field
   * that already holds a DIFFERENT waiting photo now gets `store|id|field|2`, `|3`, ... The same photo queued twice
   * is still one entry. Every reader takes the field as the third part alone (fields never hold a '|'), and an
   * entry from before this round, `store|id|field`, reads exactly as it did. */
  // Returns false when the phone could not keep the list (the photo is still sent while the page is open).
  function queuePhoto(store, id, field, dataUrl) {
    if (!dataUrl) return true;
    const base = store + '|' + id + '|' + field;
    let qk = base, n = 1;
    while (photoQ[qk] !== undefined && photoQ[qk] !== dataUrl) qk = base + '|' + (++n);
    if (photoQ[qk] === undefined) photoNotes.delete(qk);       // the one that had this name before is gone
    photoQ[qk] = dataUrl;
    const kept = savePhotoQ();
    markUnsent(store, id, field, dataUrl, true);   // on its record too: the list above may not be written (requeueUnsent)
    kick();
    return kept;
  }
  /* A PHOTO THE SERVER WILL NEVER TAKE DOES NOT HOLD UP THE OTHERS (round 3, returned: audit point 1.4). flushPhotos
   * stopped at the first upload that failed, which is right for no signal, a dead session or storage down; but for
   * "too big" (413) and a file the server refuses (400) the same photo was tried every few seconds for ever, and every
   * photo behind it waited. A picture refused as too big is made small once (one taken before photos were made small
   * on this phone) and tried again; one still refused, or not a picture, is taken off the list, remembered here by
   * its fingerprint so it is never sent again, and its tile says so (v2/ui/photos.js). */
  function refusedMap() {
    if (!refusedPhotos) refusedPhotos = parseJson(ls.getItem('v2PhotoRefused'), {}) || {};
    return refusedPhotos;
  }
  function photoRefused(dataUrl) {
    if (typeof dataUrl !== 'string' || dataUrl.slice(0, 5) !== 'data:') return '';
    const m = refusedMap();
    return Object.keys(m).length ? (m[printOf(dataUrl)] || '') : '';
  }
  function refusePhoto(qk, dataUrl, why) {
    const m = refusedMap();
    m[printOf(dataUrl)] = why || 'refused';
    const keys = Object.keys(m);
    if (keys.length > 200) delete m[keys[0]];          // a long-lived device keeps the newest 200
    try { ls.setItem('v2PhotoRefused', JSON.stringify(m)); } catch (e) { /* kept in memory for this page */ }
    /* Never to be sent: not put back on the list after a reload (`_unsent` off), and kept on this phone's card saying so,
     * through a pull too, counting for nothing (`_refusedHere`; small things 1 to 3). One write. */
    const qp = String(qk).split('|'), qfp = printOf(dataUrl);
    if (typeof DB.patch === 'function') {
      DB.patch(qp[0], qp[1], (rec) => { const off = markOn(rec, qp[2], qfp, false); const on = markOn(rec, qp[2], qfp, true, '_refusedHere'); return off || on; }).catch(() => {});
    }
    delete photoQ[qk]; savePhotoQ();
    // The record did not change, so nothing else draws the screen again: the tile says it now (onPhotos('refused')).
    if (cbPhotos) { try { cbPhotos('refused'); } catch (e) { /* the next drawing says it */ } }
  }
  const neverTaken = (status) => status === 413 || status === 400;
  /* THE PHOTOS GO BESIDE THE SYNC, NOT BEFORE IT (22 Dec 2026). They were uploaded inside the tick, ahead of its push and
   * its pull, with no limit: one upload that got no answer, and nothing this device saved went out and nothing came in
   * until it ended (measured: three saves made after it waited over 70 s; and the next person to sign in on that phone got
   * no records at all). Now one picture at a time is on its way beside the ticks (sendNext), and a tick only starts it and
   * puts the links of those that have gone on their records (placeSent) -- the tick, and nobody else, so a link is never
   * written between a pull's reading of a record and its writing.
   *   onItsWay    the picture being sent, or null: { stop }. One at a time, so two ticks never send the same one.
   *   photoEnds   how an upload ended, by queue key, for the next tick: the link, too big, or refused.
   *   photoNotes  the pictures that did not go: { at, tries, after, cannot }. Those never tried go first, then the one
   *               tried longest ago, so one that never goes keeps nobody else's back. One that got no answer, or that the
   *               server failed on, waits a quarter of a minute, then twice that, up to five (`after`); one dropped by the
   *               line is tried again at the next tick. `cannot`: the server itself said it could not keep it (photoHolds).
   *   photoHeld   the records that have waited for a picture (photoHolds): { since, went }.
   * All of it is the open copy's: another person's sign-in starts afresh (stopPhotos). */
  let onItsWay = null;
  const photoEnds = new Map(), photoNotes = new Map(), photoHeld = new Map();
  const PHOTO_AGAIN_MS = 15000, PHOTO_AGAIN_MAX = 300000;
  function stopPhotos() {
    const run = onItsWay;
    onItsWay = null;
    photoEnds.clear(); photoNotes.clear(); photoHeld.clear();
    if (run && run.stop) run.stop();
  }
  function nextPhoto() {
    const t = Date.now();
    let best = '', bestAt = Infinity;
    for (const qk of Object.keys(photoQ)) {
      if (photoEnds.has(qk)) continue;                 // gone: the next tick puts it on its record
      if (!isBytes(photoQ[qk])) { delete photoQ[qk]; savePhotoQ(); continue; }
      const n = photoNotes.get(qk);
      if (n && n.after > t) continue;
      if ((n ? n.at : 0) < bestAt) { best = qk; bestAt = n ? n.at : 0; }
    }
    return best;
  }
  function sendNext() {
    if (onItsWay || !token || standing || hasLeft) return;
    const qk = nextPhoto();
    if (!qk) return;
    const dataUrl = photoQ[qk], run = onItsWay = { stop: null };
    // A picture this page has sent already (for another card, or before a reload of the list): its link, no second
    // upload, so the card holds it once (small thing 4).
    const known = hostedFor().get(dataUrl);
    (known ? Promise.resolve({ url: known, status: 200, error: '' }) : sendPhoto(dataUrl, run)).then((end) => {
      if (onItsWay !== run) return;                    // another person's copy is open now: theirs stays queued on theirs
      onItsWay = null;
      if (end.url) hostedFor().set(dataUrl, end.url);  // known from now on, whatever puts the bytes back (push)
      if (end.url || neverTaken(end.status)) {
        photoNotes.delete(qk);
        photoEnds.set(qk, { dataUrl, url: end.url, status: end.status, error: end.error });
        lineIsUp();                                    // a picture fills a weak line, and the sync's own requests may have failed beside it
        pullSoon();                                    // the tick puts it on its record, and sends that
        sendNext();
        return;
      }
      waitToSend(qk, end);                             // the next tick tries the next one
    });
  }
  function waitToSend(qk, end) {
    const n = photoNotes.get(qk) || { tries: 0 };
    const t = Date.now(), noAnswer = !end.status && !end.still;
    if (!noAnswer) n.tries++;
    n.at = t;
    n.cannot = end.status > 0 && end.status !== 401 && end.status !== 429;
    n.after = noAnswer || end.status === 401 ? 0
      : t + (end.wait ? end.wait * 1000 : Math.min(PHOTO_AGAIN_MAX, PHOTO_AGAIN_MS * Math.pow(2, n.tries - 1)));
    photoNotes.set(qk, n);
  }
  // The start of every push: what has gone since the last one is put on its record, and the next picture is started.
  async function flushPhotos() {
    /* A photo sent, its link on the record: the screen is told, so its tile stops saying "Sending" without a press
     * (round 3, returned twice: the swap changed the record and nothing drew the screen). boot.js reads the stores
     * again and draws through redraw(), which waits while a field has the cursor: never under an open camera. */
    const sent = { any: false };
    try { await placeSent(sent); } finally {
      if (sent.any && cbPhotos) { try { cbPhotos('sent'); } catch (e) { /* the next drawing says it */ } }
    }
    sendNext();
  }
  async function placeSent(sent) {
    const gen = copyGen;                         // the copy these photos belong to (see push)
    for (const qk of [...photoEnds.keys()]) {
      const parts = qk.split('|');
      const store = parts[0], id = parts[1], field = parts[2];      // a fourth part only tells two photos apart
      const end = photoEnds.get(qk), dataUrl = end.dataUrl, url = end.url;
      photoEnds.delete(qk);
      if (photoQ[qk] !== dataUrl) continue;      // its author threw the change away while it was on its way (discard)
      if (!url && end.status === 413 && /^data:image\//i.test(dataUrl)) {
        const small = await smaller(store, id, field, qk, dataUrl);
        if (gen !== copyGen) return;             // another person's copy is open now: theirs stays queued on theirs
        if (small) continue;                     // it goes next, small
      }
      if (!url) { refusePhoto(qk, dataUrl, end.error); continue; }
      // Patch the record: swap the inline data URL for the hosted URL. Supports a
      // plain string field or a photos[] array containing the data URL.
      if (typeof DB.patch === 'function') {
        /* In one step with the read (DB.patch, round 3). As a get and then a put, a save that landed between the two
         * was written over: measured, a card closed at that moment came back open, on the device and on the server. */
        try { await DB.patch(store, id, (rec) => swapMarked(rec, field, dataUrl, url)); } catch (e) {
          if (gen === copyGen) waitToSend(qk, { status: 0, still: true });     // this device would not write it: again in a while
          return;
        }
        if (gen !== copyGen) return;
      } else {
        const rec = (DB._rawGet ? await DB._rawGet(store, id) : await DB.get(store, id));
        if (gen !== copyGen) return;
        if (rec && swapMarked(rec, field, dataUrl, url)) await DB.put(store, rec);   // dirties → pushes the URL out
      }
      delete photoQ[qk]; savePhotoQ();
      sent.any = true;
    }
  }
  /* MAY A RECORD GO WHILE A PICTURE OF IT IS NOT UP YET? push() asks, for each record, with how many are in its batch.
   *   A card's and a bus's lists go without the picture (JOINED, outgoing). The record waits one tick for it, so on a good
   * line it goes once, with its link; then it goes without, and the link follows. It does not wait at all once an upload
   * of its picture has not gone. (A card that closes waits for its pictures: the line in push() for that.)
   *   Anywhere else the picture would go inside its record, all its bytes: a bill, an incident, a claim, a gate pass, a
   * crew member's papers (INSIDE). Such a record waits for the link however long the line hangs, and nothing waits with it
   * (a storekeeper's bill could not take the link later: sync_server.py PURCHASE_STAFF_FIELDS). Only when the server has
   * answered that it cannot keep the picture does it go with the bytes, the contract's fallback (section 12): alone,
   * after everything else, and once in five minutes, so a line too slow for it holds nobody's work back.
   *   And its picture is put on the list after its last write: a bill's comes after its parts and their ledger lines. A
   * tick that landed in between sent the bill with the picture in it (four of twenty runs of the check that saves one).
   * So one of these with bytes in it and nothing on the list waits a tick too, for the list. */
  const INSIDE = ['purchases', 'incidents', 'claims', 'gatepasses', 'drivers'];
  const waitingOf = (key) => Object.keys(photoQ).filter((qk) => qk.indexOf(key + '|') === 0);
  const joins = (key) => !!JOINED[key.slice(0, key.indexOf('|'))];
  const goesInside = (key) => !joins(key) && waitingOf(key).every((qk) => (photoNotes.get(qk) || {}).cannot);
  // The records a picture waits for, as push() names them.
  const awaited = () => [...new Set(Object.keys(photoQ).map((qk) => qk.split('|').slice(0, 2).join('|')))];
  function insideLast(keys) {
    const last = awaited().filter(goesInside);
    return last.length ? keys.filter((k) => last.indexOf(k) < 0).concat(keys.filter((k) => last.indexOf(k) >= 0)) : keys;
  }
  const holdsBytes = (v) => isBytes(v) || (!!v && typeof v === 'object' && Object.values(v).some(holdsBytes));
  function photoHolds(key, rec, others) {
    const waiting = waitingOf(key), t = Date.now(), h = photoHeld.get(key) || { since: t, went: 0 };
    const aTick = () => { photoHeld.set(key, h); return t - h.since < POLL_MS; };
    if (!waiting.length) {
      if (INSIDE.indexOf(rec.store) >= 0 && holdsBytes(rec.data) && aTick()) return true;
      photoHeld.delete(key);
      return false;
    }
    if (joins(key)) return !waiting.some((qk) => photoNotes.has(qk)) && aTick();
    if (others || !goesInside(key) || t - h.went < PHOTO_AGAIN_MAX) return true;
    h.went = t;
    photoHeld.set(key, h);
    return false;
  }
  /* A picture the server called too big, made small (v2/ui/photos.js) and put in its place: on the record, in one step
   * with the read, and on the waiting list. '' when it cannot be made small here. */
  async function smaller(store, id, field, qk, dataUrl) {
    const V = window.V2;
    if (!V || typeof V.shrinkDataUrl !== 'function' || typeof DB.patch !== 'function') return '';
    let small = '';
    try { small = await V.shrinkDataUrl(dataUrl, 900); } catch (e) { small = ''; }
    if (!small || small.length >= dataUrl.length) return '';
    try { await DB.patch(store, id, (rec) => swapMarked(rec, field, dataUrl, small)); } catch (e) { return ''; }
    photoQ[qk] = small; savePhotoQ();
    return small;
  }
  /* `dataUrl` swapped for its hosted `url` where the photo stands, a list or one photo. False when there is nothing to
   * change. In a list the link is there once, whatever was there before (round 3, returned twice), and it is put there
   * even when a save or a pull took the bytes off the record meanwhile: the waiting list was the photo's keeper.
   *   Where it stands is a field of the record, or the way to it by dots: a crew member's paper is queued as
   * `docs.license.photo` (next/sheets/crew.js). Read as one field's name until 22 Dec 2026, the link went into a new field
   * of that name beside the papers, which the office was sent (the server keeps `docs` from it, not that), and the paper
   * kept the bytes for good. A paper that is not there any more is not brought back by its photo. */
  /* swapOne, with this phone's mark moved along (markOn): off once the link is on the record, onto the smaller picture
   * when a too-big one is made small. */
  function swapMarked(rec, field, dataUrl, url) {
    const changed = swapOne(rec, field, dataUrl, url);
    let marked = false;
    if (isBytes(dataUrl)) {
      marked = markOn(rec, field, printOf(dataUrl), false);
      if (isBytes(url)) marked = markOn(rec, field, printOf(url), true) || marked;
    }
    return changed || marked;
  }
  function swapOne(rec, field, dataUrl, url) {
    const way = field.split('.'), last = way.pop();
    const at = way.reduce((o, k) => (o && typeof o === 'object' ? o[k] : null), rec);
    if (!at || typeof at !== 'object') return false;
    const v = at[last];
    if (Array.isArray(v)) {
      const has = v.indexOf(dataUrl) >= 0;
      if (!has && v.indexOf(url) >= 0 && once(v).length === v.length) return false;
      at[last] = once(has ? v.map((p) => (p === dataUrl ? url : p)) : v.concat([url]));
      return true;
    }
    if (v === dataUrl || v == null) { at[last] = url; return true; }
    return false;
  }
  /* PHOTOS THIS PAGE HAS SENT, and each one's hosted link, for the open copy (round 3). push() reads it to write the
   * link back over bytes that a save holding an older copy of the record put back (see push). Kept as a fingerprint
   * of the bytes, not the bytes: a day's photos held as keys would be tens of megabytes on an office PC. The length
   * is checked first, so a photo of another length is never hashed; then a 53-bit hash of the whole string. */
  const hosted = new Map();                    // fingerprint -> url
  const hostedLens = new Set();
  let hostedGen = -1;
  function hostedFor() {
    if (hostedGen !== copyGen) { hosted.clear(); hostedLens.clear(); hostedGen = copyGen; }
    return {
      set(dataUrl, url) { hostedLens.add(dataUrl.length); hosted.set(printOf(dataUrl), url); },
      get(p) { return typeof p === 'string' && p.slice(0, 5) === 'data:' && hostedLens.has(p.length) ? hosted.get(printOf(p)) || '' : ''; },
      size: hosted.size,
    };
  }
  function printOf(s) {
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return s.length + ':' + (4294967296 * (2097151 & h2) + (h1 >>> 0));
  }
  // Does this record carry, as bytes, a photo this page has sent? Anywhere in it: a crew member's papers hold theirs inside.
  function carriesHosted(rec) {
    const m = hostedFor();
    const has = (v) => (v && typeof v === 'object' ? Object.values(v).some(has) : !!m.get(v));
    return m.size > 0 && has(rec);
  }
  // Every such photo in `rec` swapped for its link, in place; true when one was (the DB.patch contract).
  function swapHosted(rec) {
    const m = hostedFor();
    let n = 0;
    const swap = (v) => {
      if (Array.isArray(v)) { const was = n, w = v.map(swap); return n > was ? once(w) : v; }     // a link already beside its bytes: once
      if (v && typeof v === 'object') { for (const k of Object.keys(v)) v[k] = swap(v[k]); return v; }
      const u = m.get(v);
      if (u) n++;
      return u || v;
    };
    swap(rec);
    return n > 0;
  }
  async function healHosted(store, id) {
    if (typeof DB.patch !== 'function') return;
    try { await DB.patch(store, id, swapHosted); } catch (e) { /* another person's copy opened: push() stops on gen */ }
  }
  // Is a photo of this record (`store|id`) still waiting for its hosted URL?
  const photoWaits = (key) => waitingOf(key).length > 0;
  // A job card sent as closed (or signed off): what the server's close rule judges, on the photos it holds.
  const closesHere = (rec) => !!(rec && rec.store === 'jobcards' && rec.data && (rec.data.status === 'done' || rec.data.status === 'verified'));

  /* Drain every page, not one per call.
   *
   * The server pages by rev and says `more` when it stopped early, but this used
   * to fetch a single page and return — so one pull moved the cursor 600 records
   * and no further. The background tick eventually caught up, but anything that
   * pulls once (opening the app, the login screen refreshing its roster) did not:
   * a device several pages behind saw only the OLDEST records it was missing,
   * and the newest — a staff member added this morning, an archived record —
   * arrive last and so never arrived at all. */
  async function pull() {
    /* Deferring is worth something on a FIRST sync and nothing afterwards, and the
     * plan for that is in pullapply.js so it can be tested: shipping the version
     * that ran both drains every tick cost a second request every four seconds on
     * every device in the yard, to fetch nothing, and only showed up by watching
     * production. See drainPlan() for what each name means and why. */
    for (const step of PullApply.drainPlan(lastRev, lastRevDeferred)) {
      if (step === 'first') {
        /* Its own cursor, thrown away afterwards: this pass exists only to put
         * the first screen's rows on the device early. The full drain below still
         * starts from zero and re-sends them, which is what keeps the main cursor
         * honest -- nothing is skipped on the strength of this shortcut. */
        await drain(() => pullPage({ only: PullApply.FIRST_STORES, scratch: true }));
      } else if (step === 'defer') await drain(() => pullPage({ defer: DEFERRED_STORES }));
      else if (step === 'only') await drain(() => pullPage({ only: DEFERRED_STORES }));
      else await drain(() => pullPage());
    }
  }

  async function drain(step) {
    let guard = 0;
    for (;;) {
      const more = await step();
      if (!more) return;
      if (++guard > 200) return;           // a cursor that never advances must not spin forever
    }
  }

  /* The old per-record path, kept for the two cases a batch cannot serve: a store
   * that will not read at all, and a batch that aborted because one row in it
   * could not be stored. Reading and deciding again here is deliberate rather than
   * wasteful -- it is the only way to learn WHICH row failed, and a record written
   * by another tab between the batch and this retry should win on its own merits
   * rather than be overwritten by a decision taken before it existed. */
  /* A PENDING CHANGE ON A STORE JUDGED WHOLE (every one but DB.rFields') is not written over by the copy that comes: no
   * snapshot says which of its fields are ours, so nothing could be put back on top, and the push then carried the
   * server's own copy home as this device's change. Left as it is, its push is where the two meet: the later save
   * stands, and the person whose change does not is told. A tick pushes first, so it is one saved while the pull was on
   * its way, or in another tab. Not under a refusal: that change has been told, and the copy may land.
   *   So it is with a change of a policy whose last day somebody has corrected since: the copy that comes says that this
   * one is history, and a premium put back on top of that went home as part of it, with nobody told. The server refuses
   * it, and its author is told. */
  const retired = (store, theirs, ours) => store === 'policies' && !!(theirs && theirs._deleted) && !ours._deleted;
  const meetsAtPush = (key, owed, local, theirs) => {
    const store = key.slice(0, key.indexOf('|'));
    return (!(DB.rFields || {})[store] || retired(store, theirs, local)) && owed(key) && !quarantine[key];
  };

  async function applyEachInTurn(rows, touched, bases, onStored, onFailed, onMerge, onConflict, onSteps, onLeftOut, dg, again) {
    const g0 = copyGen;
    for (const r of rows) {
      if (g0 !== copyGen) throw staleCopy();      // another person's copy was opened: not this one's to write
      const key = r.store + '|' + r.id;
      let local = null;
      try {
        local = DB._rawGet ? await DB._rawGet(r.store, r.id) : await DB.get(r.store, r.id);
      } catch (e) { onFailed(r, e); continue; }
      const one = {}; one[key] = local;
      const owed = waits();
      if (local && meetsAtPush(key, owed, local, r.data)) { onLeftOut(r, local, owed); continue; }
      const d = PullApply.decidePage([r], one,
        { now: now(), again: again, inOutbox: owed, refused: putAside, sameBase: DB.sameBase, rFields: DB.rFields, by: madeBy,
          touched: touched || {}, bases: bases || {} });
      onSteps(d);
      d.merges.forEach(onMerge);
      d.conflicts.forEach(onConflict);
      if (!d.winners.length) { onLeftOut(r, local, owed); continue; }
      d.winners[0] = withMarks(d.winners[0], local);                      // this device's own marks kept
      /* The WINNER, not the arriving record. On a key this device still owes, the
       * winner is the server's copy with this device's own pending fields put back
       * on top -- writing r.data instead would drop them, on the one path that is
       * only ever taken when something has already gone wrong. And its base is the
       * server's copy, because that is what the next push is measured against; the
       * winner still carries a change the server has not got. (putRaw keeps a base
       * only for a key still owed, as the page's own path re-bases only those.) At
       * the stamp its row is kept under, as the page's own path takes it (asBase,
       * server bug D2): `base` is compared with that one, not the older one an old
       * row's data can hold. */
      try { await DB.putRaw(r.store, withWaiting(r.store, r.id, d.winners[0].data), asBase(r.data, r.updatedAt), dg, { heard: r.heard, left: d.left && d.left[key] }); onStored(r); }   // waiting photos kept
      catch (e) { if (g0 !== copyGen) throw staleCopy(); onFailed(r, e); }
    }
  }

  async function pullPage(opts) {
    setStatus('syncing');
    // A page of one store read again (refetchStep): that store only, on the job's own cursor.
    const refetchJob = (opts && opts.refetch) || null;
    const only = (opts && opts.only) || (refetchJob ? [refetchJob.store] : null);
    const defer = (opts && opts.defer) || null;
    const scratch = !!(opts && opts.scratch);
    // A page of the re-read (rereadStep): its own cursor, every store, and the
    // job it is for -- a rewind that ends the re-read meanwhile must not have
    // this page write its cursor back.
    const job = (opts && opts.reread) ? reread : refetchJob;
    const readAgain = !!(opts && opts.reread);
    if (readAgain && !job) return false;
    const since = scratch ? scratchRev : job ? job.rev : only ? lastRevDeferred : lastRev;
    const filter = only ? '&store=' + encodeURIComponent(only.join(','))
      : defer || (job && job.defer) ? '&defer=' + encodeURIComponent((defer || DEFERRED_STORES).join(',')) : '';
    // Bounded, and the bound covers reading the body too -- a stall can just as
    // easily be mid-response as before the first byte, so clearing the timer the
    // moment the headers land would leave the part that carries the records
    // unguarded. A body that keeps coming is let finish (readAnswer).
    if (!token) throw noTokenNow();
    const sent = token, rewound = rewinds, gen = copyGen, asked = Date.now();
    const bound = wire = boundRequest(PULL_TIMEOUT_MS);
    let j;
    try {
      // `renew=1`: this app reads a fresh session off the answer (below); the server renews only for a pull that asks.
      const res = await fetch(ownAnswer('/pull?since=' + since + '&deviceId=' + encodeURIComponent(deviceId) + filter + '&renew=1'),
        { headers: authHeaders(), signal: bound.signal });
      if (res.status === 401) throw sessionDead('pull', sent);
      if (res.status === 429) throw await throttled(res, 'pull');
      if (!res.ok) throw httpError('pull', res.status);
      j = await readAnswer(res, bound);
    } catch (e) {
      if (gen !== copyGen) throw staleCopy();  // called off
      throw e;
    } finally { bound.clear(); wire = null; }
    /* THE COPY THIS PAGE WAS FETCHED FOR. A page is written only if this device
     * still holds it when the page lands: the same person signed in, and no
     * rebuild of the copy under way (Cache.scopeTo, at a sign-in that finds
     * somebody else's copy here -- or one it cannot name, as on every PC that ran
     * the old app). Otherwise it is dropped unwritten and the cursor stays put: the
     * rebuild ends by rewinding the cursor and fetching everything again, and a new
     * sign-in fetches its own. Found 23 Nov 2026: stage 1 made a sign-in pull at
     * once (audit A1), its first page landed in the stores the rebuild was
     * emptying, the rebuild's read-back found rows and held the store back as
     * "could not be rebuilt" -- and a page fetched for one person could be written
     * after another had signed in (test_v2_pull_scope.js). */
    if (!sameCopy(sent, rewound)) throw staleCopy();
    /* And it stays that copy's while it is written: a sign-in that opens another person's copy part-way through this
     * page stops it (the rest is fetched again for whoever's copy it is), and every write below carries the copy it
     * was meant for, so one that starts after the switch fails rather than landing in the other person's copy. */
    const g0 = copyGen;
    const dg = DB.gen ? DB.gen() : null;
    /* A fresh session, sent when the server judged this one close to its end.
     * Audit A2: a session lasted twelve hours with no renewal at all, so it died
     * under everybody who used the app across a working day. Taken only when it
     * is for the person already signed in on this device -- a token for anybody
     * else is not this device's to keep. */
    /* Nor when the session has been changed since this was asked (changePin, here or in another tab): a renewal of the
     * old one would be written over the new one, and it died with the old PIN. */
    if (j && isFor(j.token, tokenUser()) && token === sent && ls.getItem('token') === sent) {
      token = j.token; ls.setItem('token', token);
    }
    if (typeof j.serverTime === 'number') {
      /* The server read its clock somewhere between the question and the answer, and an offset in hand that fits both
       * stays. Taken as of the answer's arrival, one that had been fifteen seconds on its way put this clock fifteen
       * seconds back: the next save of a part just saved was stamped before it, and refused as older (22 Dec). A page
       * that keeps coming is waited for (readAnswer), so on a slow line that is minutes. An offset out by more than
       * ten of them is no slow line: the clock was changed meanwhile. */
      const at = Date.now(), over = clockOffset - (j.serverTime - at);
      if (!(over >= 0 && over <= Math.min(at - asked, 600000))) { clockOffset = j.serverTime - at; ls.setItem('clockOffset', String(clockOffset)); }
      serverAt = j.serverTime; ls.setItem('v2ServerAt', String(serverAt));
    }
    /* Not from a page of the re-read: it runs behind this app's own cursor, and
     * a record saved anywhere since the tick's own pull would raise the end of
     * the table past that cursor -- "still loading" (Boot.replica) on every
     * screen until the next tick's pull caught up. The next pull brings it. */
    if (!job && typeof j.tableMax === 'number' && j.tableMax > tableMax) {
      tableMax = j.tableMax; ls.setItem('tableMax', String(tableMax));
    }
    // Flags ride along on the pull rather than needing a request of their own,
    // which is the difference between being read and not being read.
    if (Array.isArray(j.flags)) { flags = j.flags; ls.setItem('featureFlags', JSON.stringify(flags)); }
    let applied = 0; let merged = 0; let holdRev = 0;
    const pullRefusals = [];

    /* Apply the page a STORE at a time, not a record at a time.
     *
     * This loop used to do two awaited IndexedDB transactions per record -- a get
     * to compare against the local copy, then a put. At 600 records to a page and
     * 135 pages in a fleet-sized first sync that is ~162,000 serialised
     * transactions: measured at 277ms per page against 54ms for the same work as
     * one transaction each way, so roughly 37 seconds of IndexedDB before any data
     * appears, on a fast machine, and minutes on the office PCs and the drivers'
     * phones. That is most of what "the app takes forever after login" was.
     *
     * Which copy wins did NOT change. That rule moved to pullapply.js so it could
     * be tested on its own, and test_pullapply.js checks it against a transcription
     * of this loop's old condition across every combination of timestamp and
     * redaction flag. Everything the old comments protected is still protected;
     * each fallback below says which failure it is for.
     */
    const usable = [];
    for (const r of (j.records || [])) {
      if (!STORES.includes(r.store) || !r.data) continue;
      // A record is stored under its own key, so that key must be the one the
      // server authorised. A mismatch would overwrite some OTHER record; a
      // non-object cannot be stored at all and would stall the cursor forever.
      if (typeof r.data !== 'object' || Array.isArray(r.data)) continue;
      if (String(r.data[keyField(r.store)]) !== String(r.id)) continue;
      // Which of this person's sendings it has taken (4.7, "Sent again"): none when a server that says so names none.
      r.heard = j.hears === true && r.heard !== null ? r.heard || {} : null;
      usable.push(r);
    }

    const spent = new Map(), asOf = usable.length ? look() : 0;      // key -> its write count (writeSeq) when the page was decided: noteSteps
    const noteStored = (r) => {
      const key = r.store + '|' + r.id;
      applied++;
      if (pullSkips[key]) { delete pullSkips[key]; savePullSkips(); }
      if (spent.has(key) && spent.get(key) === (writeSeq.get(key) || 0) && !quarantine[key]) { dropKey(key); saveOutbox(asOf); }
    };
    /* A record that will not store must not be walked past. The cursor used to
     * advance to the page's maxRev regardless, so the server never offered that
     * record again and the device was quietly missing something every other device
     * had -- 22 crew added on one phone, five of them showing on another. */
    const noteFailure = (r, e) => {
      const key = r.store + '|' + r.id;
      const prev = pullSkips[key] || { tries: 0 };
      pullSkips[key] = { tries: prev.tries + 1, rev: r.rev || 0, at: Date.now(), why: String((e && e.name) || e) };
      savePullSkips();
      // Hold the cursor just before it so the next pull brings it back.
      if (pullSkips[key].tries < PULL_STORE_TRIES && r.rev && (!holdRev || r.rev < holdRev)) holdRev = r.rev;
      console.warn('pull: could not store', key, e);
    };
    /* A pending edit the server has now overtaken is no longer thrown away: the
     * key stays in the outbox and the next push is where the two versions meet,
     * reconciled by the side that can order them without consulting a clock
     * (contract §4.4). So this is a MERGE, and a merge is nobody's problem --
     * there is nothing for a person to do and nothing for them to be told. */
    const noteMerge = () => { merged++; };
    /* The residual, and the only one a person sees. A field this device changed is
     * not the field the server is holding and §4.4 gives no domain rule that
     * decides it, so it goes out with its reason and its field names through the
     * refusal path -- NOT as a count in a toast. A number with no reason attached
     * is the silent drop one step further on: the person learns that something of
     * theirs was overruled and still cannot find out what. The key is kept, so the
     * next push is the retry and `cbRefused` names what it is retrying. */
    const noteConflict = (c) => {
      const fields = (c && c.fields && c.fields.length) ? ' (' + c.fields.join(', ') + ')' : '';
      pullRefusals.push(((c && c.reason) || 'stale-conflict') + fields);
    };
    /* A go or a hold whose gate check has moved on (refuseStep), told once: the page may be decided twice, when its
     * write fails (applyEachInTurn). One that stands after all takes back a refusal of it, the server's for a decision
     * sent again after its answer was lost. And a key with nothing left to send leaves the list when its copy is
     * written (noteStored), unless its author must act on a refusal or something newer has been saved on it since.
     * Only while the copy this page is for is the open one: both lists are a person's. */
    const noteSteps = (d) => {
      if (g0 !== copyGen) throw staleCopy();
      readRefused();
      (d.refused || []).forEach((c) => { if (refuseStep(c.key, c.reason)) pullRefusals.push(c.reason); });
      (d.landed || []).forEach((key) => { if (quarantine[key]) { delete quarantine[key]; saveQuarantine(); } });
      (d.done || []).forEach((key) => spent.set(key, writeSeq.get(key) || 0));
    };

    /* A COPY LEFT OUT FOR A CHANGE THAT WAITS -- older than the change (decidePage), or of a store judged whole
     * (meetsAtPush) -- is met by its push. When the server refuses the change nothing meets, and the cursor does not come
     * this way twice: a mechanic wrote a note while the pull with the move of the card to somebody else was on its way
     * back, the note was refused ("you are not on this job"), and the card stayed in My work on that phone, as it had
     * been, until the note was thrown away. So where that copy lies is written down, and the store read again from there
     * if it comes to that (refetchStep). Not for a copy with nothing in it that is new here: the one the change was made
     * on, or, on a store judged whole, one from before it. */
    const startedAt = {};                       // key -> the stamp of the copy its waiting change started from
    const noteLeftOut = (r, local, owed) => {
      const key = r.store + '|' + r.id;
      if (!local || !(r.rev > 0) || !owed(key) || quarantine[key]) return;
      const at = asBase(r.data, r.updatedAt).updatedAt || 0;
      if ((DB.rFields || {})[r.store] ? at === startedAt[key] : at <= (local.updatedAt || 0)) return;
      refetch = refetch.filter((j) => j.key !== key).concat([{ store: r.store, rev: r.rev - 1, key: key }]);
      saveRefetch();
    };

    const grouped = PullApply.byStore(usable);
    /* One store at a time, and then, decided again from the start, what was saved here while its store was being
     * written (`late`, below). */
    const work = Object.keys(grouped).map((store) => ({ store: store, rows: grouped[store], again: 0 }));
    for (let w = 0; w < work.length; w++) {
      if (g0 !== copyGen) throw staleCopy();
      const store = work[w].store;
      let rows = work[w].rows;
      /* What this device has pending on these records, read ONCE for the store.
       *
       * decidePage is pure and DB.touched() is not, so the fields have to arrive
       * as data, exactly as `locals` does -- and for the same reason: the IO
       * happens once per store, not once per record. Without this the re-apply is
       * inert. The code reads as though it works and every pending edit is still
       * overwritten, which is the failure mode this whole slice exists to end. */
      let touched = {}, bases = {};
      try {
        const owed = waits(), pend = rows.filter((r) => owed(r.store + '|' + r.id)).map((r) => r.id);
        const was = {};      // what those fields held when this device started its change (round 3, returned 4)
        const got = (pend.length && DB.touchedMany) ? await DB.touchedMany(store, pend, was) : {};
        // Keyed by the outbox key, which is what decidePage looks up.
        for (const id of Object.keys(got)) touched[store + '|' + id] = got[id];
        for (const id of Object.keys(was)) {
          const key = store + '|' + id;
          bases[key] = was[id];
          startedAt[key] = was[id].updatedAt;
          if (!quarantine[key]) delete bases[key].updatedAt;   // the stamp it started from: for a refused change only (decidePage)
        }
      } catch (e) { touched = {}; bases = {}; }   // no base readable -> decidePage keeps the key and says nothing
      let locals = null;
      try {
        const got = await DB.bulkRawGet(store, rows.map((r) => r.id));
        locals = {};
        for (const r of rows) locals[r.store + '|' + r.id] = got[r.id] || null;
      } catch (e) {
        // The store would not even read. Fall back to one record at a time, which
        // reads, decides and writes each on its own and records its own failure,
        // so one unreadable store cannot cost the rest of the page.
        locals = null;
      }
      const owed = waits(), page = rows;
      if (locals) rows = rows.filter((r) => { const k = r.store + '|' + r.id; return !(locals[k] && meetsAtPush(k, owed, locals[k], r.data)); });
      if (!locals) { await applyEachInTurn(rows, touched, bases, noteStored, noteFailure, noteMerge, noteConflict, noteSteps, noteLeftOut, dg, readAgain); continue; }

      // DB.sameBase and DB.rFields: how a field held as a hash is compared, and which fields may collide (keepPending).
      const d = PullApply.decidePage(rows, locals,
        { now: now(), again: readAgain, inOutbox: owed, refused: putAside, sameBase: DB.sameBase, rFields: DB.rFields, by: madeBy,
          touched: touched, bases: bases });
      noteSteps(d);
      d.merges.forEach(noteMerge);
      d.conflicts.forEach(noteConflict);
      const taken = new Set(d.winners.map((r) => r.id));
      page.forEach((r) => { if (!taken.has(r.id)) noteLeftOut(r, locals[r.store + '|' + r.id], owed); });
      if (!d.winners.length) continue;
      d.winners = d.winners.map((r) => withMarks(r, locals[r.store + '|' + r.id]));   // this device's own marks kept
      try {
        /* A SAVE THAT LANDED SINCE THE ROWS WERE READ STANDS: bulkPutRaw writes a row only where the record is still the
         * one it was decided on, in the one transaction, and names the others. They were written over, by a page that
         * knew nothing of the save: the change was gone from the record, and its push then named what the page had
         * brought as this device's. */
        const left = await DB.bulkPutRaw(store, d.winners.map((r) => withWaiting(r.store, r.id, r.data)), dg, locals, waits);   // waiting photos kept
        const late = new Set(Array.isArray(left) ? left : []);            // an older db.js answers with a count
        if (late.size && work[w].again < 5) work.push({ store: store, rows: rows.filter((r) => late.has(r.id)), again: work[w].again + 1 });
        d.winners = d.winners.filter((r) => !late.has(r.id));
        /* bulkPutRaw writes no snapshot (v2/db.js: a record nobody owes keeps none,
         * and its next save takes one from the row as it stands). A pending key needs
         * one, and not of the row just written: that carries this device's change
         * back on top, and a base taken from it would make DB.touched() report
         * nothing and the next stale refusal unresolvable. The server's own copy is
         * the base -- for a record whose copy WON, and only that one (server bug
         * D2). A pending record whose arriving copy lost was written nothing: its
         * change still sits on the copy it started from, and a base moved to a copy
         * this device never took would tell the server, as `base`, that it had seen
         * the edit its push is about to put back. */
        const won = new Set(d.winners.map((w) => w.store + '|' + w.id + '|' + w.rev)), stillOwed = waits();
        for (const r of rows) {
          const key = r.store + '|' + r.id;
          if (won.has(key + '|' + r.rev) && stillOwed(key) && DB.rebase) await DB.rebase(store, r.id, asBase(r.data, r.updatedAt), dg, { heard: r.heard, left: d.left && d.left[key] });
        }
        d.winners.forEach(noteStored);
      } catch (e) {
        if (g0 !== copyGen) throw staleCopy();
        // One bad row aborts the whole transaction, so NOTHING in this store
        // landed. Redo it a record at a time to find which row it was and to hold
        // the cursor at exactly that rev rather than at the whole page's.
        // Re-decided from the ARRIVING records, not from the merged winners: the
        // comment above says this path reads and decides again on purpose, and a
        // winner handed back in would be measured against itself.
        const origin = {};
        for (const r of rows) origin[r.store + '|' + r.id] = r;
        const again = d.winners.map((w) => origin[w.store + '|' + w.id] || w);
        await applyEachInTurn(again, touched, bases, noteStored, noteFailure, noteMerge, noteConflict, noteSteps, noteLeftOut, dg, readAgain);
      }
    }
    if (g0 !== copyGen) throw staleCopy();
    const before = since;
    if (typeof j.maxRev === 'number') {
      // Never past a record this device still owes itself.
      const next = holdRev ? Math.min(j.maxRev, holdRev - 1) : j.maxRev;
      if (next > since) {
        if (scratch) { scratchRev = next; }        // in memory only; never stored
        else if (job) {
          if (reread === job) { job.rev = next; saveReread(); }
          else if (refetch.indexOf(job) >= 0) { job.rev = next; saveRefetch(); }
        }
        else if (only) {
          lastRevDeferred = next; ls.setItem('lastRevDeferred', String(lastRevDeferred));
        } else {
          lastRev = next; ls.setItem('lastRev', String(lastRev));
          // A page with no `defer` held every store, the deferred ones included, so
          // their cursor is satisfied to the same point. Leaving it behind here is
          // what would keep the catch-up drain running for ever.
          if (!defer && next > lastRevDeferred) {
            lastRevDeferred = next; ls.setItem('lastRevDeferred', String(lastRevDeferred));
          }
        }
      }
    }
    const stuck = Object.keys(pullSkips).length;
    if (stuck && cbStoreFail) cbStoreFail(stuck, pullSkips);
    if (applied && cbApplied) await cbApplied(applied);
    /* A refusal, with its reason, down the same path a refused push takes -- so a
     * screen has one place to read "what of mine did not land, and why".
     *
     * This replaces the old "N record(s) updated on another device" count, and
     * `cbConflict` is no longer raised from anywhere: nothing it used to report
     * still happens. What it counted was local edits being DISCARDED, and they are
     * not discarded any more (they merge, or they surface here with a reason).
     * `onConflict` is kept in start()'s options so an older caller is not broken,
     * and the frontend should wire `onRefused` instead. */
    if (pullRefusals.length && cbRefused) cbRefused(pullRefusals.length, pullRefusals);
    if (merged) saveOutbox();      // the merged keys stay pending; keep storage in step
    // Only keep going while the cursor is actually moving, so a server that
    // reports `more` without advancing cannot loop us.
    return !!j.more && (scratch ? scratchRev : job ? job.rev : only ? lastRevDeferred : lastRev) > before;
  }

  /* THE RE-READ: the records the old app's sync walked the shared cursor past.
   *
   * Until the hold, both apps kept one cursor, so whichever synced moved it for
   * both: every record the old app fetched was a record this app's next pull
   * started after, and never asked for again. This app's own cursor starts where
   * the shared one stood (takeOwnState), so the screens keep what they have; and
   * this fetches the table again behind it, once, from the start up to that
   * point -- one page a tick, after the tick's own push and pull, so a push is
   * never kept waiting and the server sees one extra request a tick rather than
   * a whole table at once. A page applies exactly as any pull's does: a record
   * this copy lacks is added, a newer one replaces an older, and nothing this
   * device still owes the server is overwritten (PullApply.decidePage).
   *
   * Where the old app never ran on this device (its database is not here) the
   * shared cursor was this app's alone and walked past nothing, so there is
   * nothing to fetch again. A rewind of the cursor (reset(), a widened sign-in)
   * fetches everything anyway, and ends it. */
  async function rereadStep() {
    const job = reread;
    if (!job) return;
    if (job.checkOld) {
      let ran = true;
      try {
        const I = window.indexedDB;
        if (I && typeof I.databases === 'function') {
          const list = await I.databases();
          ran = Array.isArray(list) ? list.some((x) => x && x.name === 'garage-saathi') : true;
        }
      } catch (e) { ran = true; }                // cannot tell: fetch again, which costs only time
      if (reread !== job) return;
      if (!ran) { reread = null; saveReread(); return; }
      job.checkOld = false;
      saveReread();
    }
    const more = await pullPage({ reread: true });
    if (reread === job && (!more || job.rev >= job.upTo)) { reread = null; saveReread(); }
  }

  /* ONCE PER COPY, WHAT EARLIER BUILDS LEFT WRONG ON IT (review of 22 Dec 2026). A phone kept its own copy of a record
   * when that was stamped later than the one that came, so one whose clock ran ahead never showed what others changed in
   * the minutes after its own save; and the server's pulls passed over records that two of its containers wrote at once.
   * Both are mended, but a copy that is wrong already would stay so, and say "synced", until somebody changed the record
   * again: a gate check held on the supervisor's phone, sent again by the driver an hour ago. So the table is read again
   * behind the cursor, as above: nothing on the screen goes back to "loading". Not the GPS events: they are more than
   * half of it, and never change once written. A copy that starts from nothing now has nothing to read again. */
  function readAgainOnce() {
    try {
      if (ls.getItem('v2ReadAgain')) return;
      if (lastRev > 0) { reread = { rev: 0, upTo: Math.max(lastRev, reread ? reread.upTo : 0), checkOld: false, defer: !reread }; saveReread(); }
      ls.setItem('v2ReadAgain', String(Date.now()));
    } catch (e) { /* storage full: at the next start */ }
  }

  /* THE STORES THIS COPY HAS BEEN KEPT WITH. A pull goes past a record of a store its build does not know (pullPage), and
   * the cursor does not come that way twice. So on the day a store is new, what others save in it while this device still
   * has yesterday's page open never reached it: no premium, no document, no mark, until the next sign-in, and a policy
   * corrected there lost what it could not see for everybody. Each copy keeps the names it has been filled with, and the
   * first start of a build with more reads the new ones from their beginning, behind the cursor. A copy with no names was
   * filled before there was a list, by a build that knew all but the two of the insurance tracker and hazri. */
  function readNewStores() {
    try {
      const had = parseJson(ls.getItem('v2Stores'), null) || STORES.filter((s) => s !== 'policies' && s !== 'claimnotes' && s !== 'hazri');
      const fresh = STORES.filter((s) => had.indexOf(s) < 0);
      if (lastRev > 0) fresh.reverse().forEach(addRefetch);
      if (fresh.length || !ls.getItem('v2Stores')) ls.setItem('v2Stores', JSON.stringify(STORES));
    } catch (e) { /* storage full: at the next start */ }
  }

  /* One page of the first store waiting to be read again (refetch, above), after the tick's own work. A rewind of the
   * whole cursor fetches it anyway, and the job ends with the store's last page. One for a record whose change waits
   * stays while it does, and goes when the change went through; refused, it has its turn: decidePage then takes the copy,
   * and the change stays on top. */
  async function refetchStep() {
    const owed = waits(), kept = refetch.filter((j) => !j.key || quarantine[j.key] || owed(j.key));
    if (kept.length !== refetch.length) { refetch = kept; saveRefetch(); }
    const job = refetch.find((j) => !j.key || quarantine[j.key]);
    if (!job) return;
    const more = await pullPage({ refetch: job });
    if (!more && refetch.indexOf(job) >= 0) { refetch = refetch.filter((j) => j !== job); saveRefetch(); }
  }

  // One-time backfill for stores that were added to STORES after records already
  // existed locally (they never went through markDirty, so they're absent from the
  // outbox and stranded on this device). Enumerate the newly-synced stores and
  // enqueue every live record so it reaches the server exactly once. Gated by a
  // version flag; if it throws, the flag stays unset so it retries next start.
  async function backfillOnce() {
    const V = 'syncBackfill_compdefvendtrip_v1';
    if (ls.getItem(V)) return;
    const NEW = ['components', 'def', 'vendors', 'trips'];
    try {
      for (const store of NEW) {
        const rows = (DB && DB.all) ? await DB.all(store) : [];
        for (const r of rows) { if (r && r.id) takeUp(store + '|' + r.id); }
      }
      saveOutbox();
      ls.setItem(V, String(Date.now()));
    } catch (e) { /* leave flag unset → retry on next start */ }
  }

  function start(opts = {}) {
    hasLeft = false;                         // somebody signed in on this tab again (a tab that left without a reload: v2/boot.js)
    cbStatus = opts.onStatus; cbApplied = opts.onApplied; cbConflict = opts.onConflict;
    cbStoreFail = opts.onStoreFail || null;
    cbRefused = opts.onRefused || null;
    cbPhotos = opts.onPhotos || null;
    cbNoSession = opts.onNoSession || null;
    DB.onChange = markDirty;                 // wire the outbox to local writes
    /* ...and tell v2/db.js which records still owe a change, so a snapshot no change owes is never a new change's
     * base (v2/db.js, _owed). Here and not when this file loads, with onChange: until a save is listed it is owed by
     * nobody, and a second save would take the first one's change for the copy it started from. */
    DB.owes = owes;
    DB.replaced = replaced;
    dropLeftoverBases();
    window.addEventListener('online', onOnline);
    // Seen again or focused: ask now, not at the next beat (THE POLL, above tick).
    if (typeof document !== 'undefined' && document && document.addEventListener) document.addEventListener('visibilitychange', onShown);
    window.addEventListener('focus', onFocus);
    unsentReady = requeueUnsent().catch(() => {});   // before the first tick sends or pulls anything
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, POLL_MS);  // background reconcile: about once a minute while hidden
    backfillOnce().then(kick);               // enqueue any stranded records, then sync
    tick();
    healOnce();                              // once per device: re-read the table
    readAgainOnce();                         // once per copy, behind the cursor
    readNewStores();
  }

  /* The sync destination decides where every later PIN and session goes, so only
   * a real server address is accepted: https anywhere, http only on this machine
   * or the local network. Empty clears it back to the default. */
  function validSyncUrl(u) {
    if (!u) return true;
    let x; try { x = new URL(u); } catch (e) { return false; }
    if (x.username || x.password) return false;
    if (x.protocol === 'https:') return true;
    return x.protocol === 'http:' &&
      /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.hostname);
  }
  function setUrl(u) {
    u = (u || '').trim().replace(/\/+$/, '');
    if (!validSyncUrl(u)) return false;
    if (u) ls.setItem('syncUrl', u); else ls.removeItem('syncUrl');
    tick();
    return true;
  }
  // Re-download everything: rewind the cursor and pull the table again. Safe to
  // run at any time — pull only overwrites a local record when the server copy
  // is NEWER by updatedAt, and anything this device still owes the server is
  // held in the outbox and pushed first.
  function reset() {
    ls.removeItem('lastRev'); lastRev = 0; rewinds++;
    ls.removeItem('lastRevDeferred'); lastRevDeferred = 0;
    ls.removeItem('tableMax'); tableMax = 0;
    // Everything is fetched again from the start: a re-read has nothing left to do.
    if (reread) { reread = null; saveReread(); }
    if (refetch.length) { refetch = []; saveRefetch(); }
    // A tick already on the wire was asked for before the rewind, and its page is
    // dropped when it lands (sameCopy): the refetch follows it at once rather than
    // at the next four-second tick.
    if (busy) { pullAfter = true; return Promise.resolve(); }
    return tick();
  }

  /* One-time heal, on the deploy that fixed the paging bug above.
   *
   * Fixing the code does not fix the devices: a phone whose cursor has already
   * run past records it never received will never ask for them again. So every
   * device rewinds its cursor exactly once and re-reads the table. It costs one
   * full sync, and it is the only way a fix reaches a device that is already
   * wrong without somebody being talked through a menu. */
  async function healOnce() {
    const V = 'syncHeal_pullPaging_v1';
    try {
      if (ls.getItem(V)) return;
      ls.setItem(V, String(Date.now()));   // set first: a failed heal must not retry on every boot
      await reset();
    } catch (e) { /* the 4s tick carries on regardless */ }
  }
  /* Has this device got everything the server had, last time it asked?
   *
   * tableMax of 0 means no pull has ever come back, so the honest answer is "we
   * do not know" -- which must read as NOT complete, or a brand-new device would
   * announce a complete replica while holding nothing but the bundled seed.
   * A record the device could not store counts against it too: the cursor is held
   * behind it, so the replica genuinely is short. */
  const replicaState = () => PullApply.replicaState(lastRev, tableMax, Object.keys(pullSkips).length);
  /* Every record a person was told about, with a reason — `ux §7` measure 7, and
   * the row Me's device state draws from.
   *
   * `stale` is in-flight work, not a problem: a key mid-re-apply is being fixed by
   * the device on its own and nobody need be told. `staleUnresolved` is the
   * residual that IS somebody's to see, and `reasons` is what to show them: the
   * server's own words, deduplicated. Retry is Sync.clearQuarantine(). */
  const quarantineReasons = () => {
    const seen = [];
    for (const k of Object.keys(quarantine)) {
      const why = (quarantine[k] && quarantine[k].reason) || 'refused';
      if (seen.indexOf(why) < 0) seen.push(why);
    }
    return seen;
  };
  const staleUnresolvedCount = () => Object.keys(quarantine)
    .filter((k) => quarantine[k] && quarantine[k].reason === 'stale-unresolved').length;
  const info = () => { readList(); return { deviceId, lastRev, lastRevDeferred, tableMax,
    stale: Object.keys(staleRounds).length,
    staleUnresolved: staleUnresolvedCount(),
    reasons: quarantineReasons(),
    behind: replicaState().behind, complete: replicaState().complete, pending: outbox.size + others.size,
    heldForOthers: [...outbox].filter((k) => outboxBy[k] && outboxBy[k] !== actor).length, url: baseUrl(), status, authed: !!token, lastSyncAt, lastError, lastErrorAt, notStored: Object.keys(pullSkips).length,
                        // Why the last tick failed ('offline' | 'error' | 'throttled' | ''), whether the
                        // server refused this device's session, and when the session runs out (ms, 0 = none).
                        failKind, refused: sessionRefused, expiresAt: tokenExpiry(),
                        // Somebody is signed in on this device with no session: what they save stays here.
                        nosession: !token && !!actor && !sessionRefused,
                        photosPending: Object.keys(photoQ).length, quarantined: Object.keys(quarantine).length,
                        // Records with anything of theirs not on the server yet, a picture that goes beside them included.
                        owed: new Set([...outbox, ...awaited()]).size,
                        // The one-time re-read behind the cursor (rereadStep), while it runs.
                        reread: reread ? { rev: reread.rev, upTo: reread.upTo } : null,
                        // A newer build with other copy rules is in charge, and this page waits to move onto it (standDown).
                        standing,
                        // This tab's person is no longer the device's: it syncs as nobody, and the page reloads (leave).
                        left: hasLeft }; };

  // Sync-safe delete used by feature code: tombstone + dirty so the deletion
  // propagates to every device (see DB.softDel).
  function remove(store, id) { return DB.softDel(store, id).then(() => kick()); }
  // Ids in one store that this device has changed but not yet pushed. The login
  // screen needs them: it reconciles against the server roster, and an account
  // created here while offline is not on that roster yet.
  function pendingIds(store) {
    const pre = store + '|';
    readList();
    return [...outbox, ...others].filter((k) => k.indexOf(pre) === 0).map((k) => k.slice(pre.length));
  }
  // Drain the quarantine so retried/fixed records get another chance.
  function clearQuarantine() {
    readList();
    Object.keys(quarantine).forEach((k) => { takeUp(k); if (!outboxBy[k] && actor) outboxBy[k] = actor; });
    quarantine = {}; saveQuarantine(); saveOutbox(); kick();
  }

  return { start, tick, kick, markTaken, ownPhoto, setUrl, reset, info, login, logout, warmUp, roster, pendingIds, addStaff, deleteStaff, renameStaff, registerRoster, setPin, changePin, gps, validSyncUrl, backfillContacts, setActor, tokenUser, tokenExpiry, now, deleteUploads, ai, aiVision, challans, itsLookup, myReviews, crewReviews, insuranceActive, changelog, hazriClose, hazriMonth, aiReviews, aiNames, aiGate, aiBill, aiCore, aiReports, aiCoaching, coachDecide, myCoaching, aiDigest, claimPreview, claimSend, importOldClaims, busRead, busSave, fleet, latest, uploadPhoto,
           queuePhoto, uploadError, photoRefused, remove, clearQuarantine, settleOwn,
           // Each person's own copy (audit A3, round 2): the switch, the move from one shared copy, the cap, the
           // sign-out clean-up, and the refused records one by one.
           useCopy, copies, copyNote, settleCopies, evictCopies, removeCopy, deleteDoomed, refused, retry, discard,
           // Round 2b: a newer build is in charge (no more sync from this page), and whether this file and db.js
           // are of one build (the frame says an update is arriving when they are not). And a tab follows the
           // device's sign-in (the return of 26 Nov, point 4).
           standDown, inStep, leftDevice, leave, setActorHere, personNames,
           mine, challanCheck, alertKey, alertsOn, alertsOff, flagOn, flagList,
           get status() { return status; } };
})();

// Sync joins the global object, for the reason written at the foot of `db.js`:
// a top-level `const` in a classic script is not a property of `window`, and
// the screens that reach `root.Sync` were reaching for nothing.
if (typeof window !== 'undefined') window.Sync = Sync;
