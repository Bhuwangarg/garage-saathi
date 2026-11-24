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
                  // labour cost, job total and ₹/km for the same card. Only the
                  // `garage` row travels; `seeded` is this device's own business
                  // (see markDirty).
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
    token: 'v2Token', syncActor: 'v2SyncActor',
    outbox: 'v2Outbox', outboxBy: 'v2OutboxBy', quarantine: 'v2Quarantine', photoQueue: 'v2PhotoQueue',
    lastRev: 'v2LastRev', lastRevDeferred: 'v2LastRevDeferred', tableMax: 'v2TableMax',
    pullScope: 'v2PullScope', pullSkips: 'v2PullSkips',
    syncPauseUntil: 'v2SyncPauseUntil', lastSyncAt: 'v2LastSyncAt',
    lastSyncError: 'v2LastSyncError', lastSyncErrorAt: 'v2LastSyncErrorAt',
    clockOffset: 'v2ClockOffset', featureFlags: 'v2FeatureFlags', deviceId: 'v2DeviceId', syncUrl: 'v2SyncUrl',
    syncBackfill_compdefvendtrip_v1: 'v2SyncBackfill_compdefvendtrip_v1',
    syncHeal_pullPaging_v1: 'v2SyncHeal_pullPaging_v1',
  };
  const own = (k) => (Object.prototype.hasOwnProperty.call(OWN, k) ? OWN[k] : k);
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

  let deviceId = ls.getItem('deviceId');
  if (!deviceId) { deviceId = 'dev-' + Math.random().toString(36).slice(2, 9); ls.setItem('deviceId', deviceId); }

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
   * observed. Push is one record, so it gets far less. */
  const PULL_TIMEOUT_MS = 25000;
  const PUSH_TIMEOUT_MS = 15000;
  function boundRequest(ms) {
    if (typeof AbortController === 'undefined') return { signal: undefined, clear: function () {} };
    const c = new AbortController();
    const id = setTimeout(function () { c.abort(); }, ms);
    return { signal: c.signal, clear: function () { clearTimeout(id); } };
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
  /* The re-read's cursor, `{ rev, upTo, checkOld }`, or null: see rereadStep().
   * Stored, so a reload carries on from the page it had reached. */
  let reread = null;
  try {
    const v = JSON.parse(store.getItem(REREAD) || 'null');
    if (v && typeof v.rev === 'number' && typeof v.upTo === 'number' && v.upTo > v.rev) reread = v;
  } catch (e) { reread = null; }
  const saveReread = () => {
    try { if (reread) store.setItem(REREAD, JSON.stringify(reread)); else store.removeItem(REREAD); } catch (e) { /* next tick writes it again */ }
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
  let lastSyncAt = (function () {
    const raw = ls.getItem('lastSyncAt');
    if (raw == null || raw === '') return null;
    const n = parseInt(raw, 10);
    return isFinite(n) && n > 0 ? n : null;
  })();
  let outbox = new Set(JSON.parse(ls.getItem('outbox') || '[]'));
  // Who made each pending change. The outbox is device-wide, so changes one
  // person saved offline (or left unsent at logout) used to go out under whoever
  // signed in next — authorised by their role and stamped with their name. Now a
  // change is only sent under the session of the person who made it; anyone
  // else's waits until they sign in again.
  let outboxBy = JSON.parse(ls.getItem('outboxBy') || '{}');
  let actor = ls.getItem('syncActor') || '';
  // Server clock minus this phone's clock, from the last pull. Evidence stamped
  // with a time (attendance) uses the server's clock, not a phone set back.
  let clockOffset = parseInt(ls.getItem('clockOffset') || '0', 10) || 0;
  // Photos captured offline (no server URL yet): map of "store|id|field" -> dataUrl.
  // Re-uploaded when the network returns, then the record is patched to the URL.
  let photoQ = JSON.parse(ls.getItem('photoQueue') || '{}');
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
  // A pull asked for while a tick was already running (a sign-in can land
  // mid-tick): run it as soon as that tick ends rather than four seconds later.
  let pullAfter = false;
  let cbStatus = null, cbApplied = null, cbConflict = null, cbStoreFail = null, cbRefused = null;
  // Asked on every tick while somebody is signed in with no session at all (see tick()).
  let cbNoSession = null;

  const saveOutbox = () => {
    ls.setItem('outbox', JSON.stringify([...outbox]));
    for (const k of Object.keys(outboxBy)) if (!outbox.has(k)) delete outboxBy[k];
    ls.setItem('outboxBy', JSON.stringify(outboxBy));
  };
  /* A key leaving the outbox has nothing pending, so it owns neither a base
   * snapshot nor a retry budget any more. Left behind, the base would make the
   * next edit to that record measure against a state two saves old and a later
   * re-apply would put back a value somebody had already corrected; the budget
   * would make an unrelated collision months later start at round three. */
  const dropKey = (key) => {
    outbox.delete(key);
    if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }
    const i = key.indexOf('|');
    if (i > 0 && DB.untouch) { try { DB.untouch(key.slice(0, i), key.slice(i + 1)); } catch (e) { /* local note only */ } }
  };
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
  const savePhotoQ = () => ls.setItem('photoQueue', JSON.stringify(photoQ));
  const saveQuarantine = () => ls.setItem('quarantine', JSON.stringify(quarantine));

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
      return { qk, st: p[0], id: p[1], field: p.slice(2).join('|') };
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
    for (const k of notMine) {
      outbox.delete(k); delete outboxBy[k]; delete quarantine[k];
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
  const now = () => Date.now() + clockOffset;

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
      fetch(baseUrl() + '/health', { signal: c ? c.signal : undefined, cache: 'no-store' })
        .catch(() => {});
    } catch (e) { /* offline — the login will fall back to the device PIN */ }
  }

  /* The login roster, with no token. A device that has never synced cannot pull,
   * and cannot get a token without first picking a name off the login screen —
   * which is built from the very roster it is missing. This breaks that circle.
   * Returns id/name/role only; the server sends no credential of any kind. */
  async function roster() {
    const res = await fetch(baseUrl() + '/roster', { headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error('roster ' + res.status);
    const j = await res.json();
    return Array.isArray(j.users) ? j.users : [];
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
    const mine = !!sent && sent === token;
    if (mine) { token = ''; ls.removeItem('token'); sessionRefused = true; }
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

  // Owner/supervisor: materialize server login accounts for the whole synced crew
  // roster (drivers/conductors) so they can authenticate online, each with their
  // own PIN, and their writes carry a real, server-verified identity.
  // Returns { created, reset, pins: {userId: pin} } or throws (offline / not authed).
  // `pins` holds every PIN the server just set — it keeps only their hashes.
  async function registerRoster(crew) {
    // The bundled seed loads crew with notify=false (never pushed), so the server
    // has no crew records to scan — we SEND the roster the owner device holds.
    const res = await fetch(baseUrl() + '/auth/register-roster', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ crew: crew || [] }),
    });
    if (!res.ok) throw new Error('registerRoster ' + res.status);
    return await res.json();
  }

  /* Owner: delete a login for good. Tombstoning the synced roster row takes the
   * name off every login screen, but the credential itself lives in the server's
   * own users table and survives that — so an account removed only client-side
   * could still authenticate. This removes it. */
  async function deleteStaff(id) {
    const res = await fetch(baseUrl() + '/auth/users/delete', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id }),
    });
    let j = {}; try { j = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) throw new Error(j.error || ('deleteStaff ' + res.status));
    return j;
  }

  /* Owner/supervisor: correct the name on an account.
   *
   * The login screen reads the synced `users` record, so renaming there is
   * enough for a device that has synced — but a brand-new device falls back to
   * the server roster, which is a different table. This moves both. */
  async function renameStaff(id, name) {
    const res = await fetch(baseUrl() + '/auth/users/rename', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id, name }),
    });
    let j = {}; try { j = await res.json(); } catch (e) { /* ignore */ }
    if (!res.ok) throw new Error(j.error || ('renameStaff ' + res.status));
    return j;
  }

  // Owner/supervisor: create a staff account on the server.
  async function addStaff({ name, role, pin }) {
    const res = await fetch(baseUrl() + '/auth/users', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ name, role, pin }),
    });
    if (!res.ok) throw new Error('addStaff ' + res.status);
    return (await res.json()).user;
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
      const res = await fetch(baseUrl() + '/challans?rc_no=' + encodeURIComponent(rc), {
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
  const aiCoaching = () => _post('/ai/coaching');
  const aiDigest = (now) => _post('/ai/digest', now ? { now: true } : {});
  const coachDecide = (id, decision, hi) => _post('/ai/coaching/decide', { id, decision, hi });
  async function myCoaching() {
    try {
      const res = await fetch(baseUrl() + '/my/coaching', { headers: authHeaders(), cache: 'no-store' });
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
  // A driver/conductor's own redBus reviews, traced on the server (their phone is not sent the
  // reviews themselves). null when offline or signed out: the app keeps showing the last copy.
  async function myReviews() {
    try {
      const res = await fetch(baseUrl() + '/my/reviews', { headers: authHeaders(), cache: 'no-store' });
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
      const res = await fetch(baseUrl() + '/gps/fleet', { headers: authHeaders() });
      if (!res.ok) return [];
      return (await res.json()).buses || [];
    } catch (e) { return []; }
  }
  // Latest position for one registration (used as a fallback when /gps/fleet
  // doesn't carry coordinates yet). Returns the telemetry record or null.
  async function latest(reg) {
    try {
      const res = await fetch(baseUrl() + '/gps/latest?reg=' + encodeURIComponent(reg), { headers: authHeaders() });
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
    const res = await fetch(baseUrl() + '/gps?busId=' + encodeURIComponent(bus.id) +
      '&odo=' + (bus.odometer || 0) + '&reg=' + encodeURIComponent(bus.regNo || ''), { headers: authHeaders() });
    if (!res.ok) throw new Error('gps ' + res.status);
    return await res.json();
  }

  // Change a user's PIN on the server (self, or owner resetting staff).
  async function setPin(userId, pin) {
    const res = await fetch(baseUrl() + '/auth/setpin', {
      method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ userId, pin }),
    });
    if (!res.ok) throw new Error('setPin ' + res.status);
    return true;
  }

  // Upload a captured photo to object storage; returns a URL, or null on failure
  // (caller keeps the inline data URL as an offline fallback).
  // Why the last upload failed, for the caller to show. Every photo in the
  // system was stored inline because this returned a bare null: offline, a dead
  // session and a server that cannot store photos at all were indistinguishable,
  // so nobody knew there was anything to fix.
  let lastUploadError = '';
  async function uploadPhoto(dataUrl) {
    try {
      const res = await fetch(baseUrl() + '/upload', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ data: dataUrl }),
      });
      if (!res.ok) {
        let j = {}; try { j = await res.json(); } catch (e) { /* ignore */ }
        lastUploadError = res.status === 401 ? 'signedout'
          : res.status === 503 ? 'storage'
          : res.status === 413 ? 'toobig'
          : (j.error || ('http ' + res.status));
        return null;
      }
      lastUploadError = '';
      return (await res.json()).url || null;
    } catch (e) { lastUploadError = 'offline'; return null; }
  }
  const uploadError = () => lastUploadError;

  // Called by db.js on every LOCAL write.
  // A record's own key path. Nearly every store is keyed by `id`; `meta` is
  // keyed by `key` and `challans` by the registration.
  const keyField = (store) => (store === 'meta' ? 'key' : store === 'challans' ? 'rc' : 'id');
  function markDirty(store, id) {
    if (!STORES.includes(store)) return;
    // The seed flag records that THIS device has loaded the bundled data. It
    // means nothing anywhere else, and syncing it would tell a fresh phone it
    // had already seeded.
    if (store === 'meta' && id !== 'garage') return;
    const key = store + '|' + id;
    outbox.add(key);
    if (actor) outboxBy[key] = actor;
    saveOutbox();
    kick();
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

  async function tick() {
    if (busy) return;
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
    try {
      // A fresh device seeds ~2,900 records from the bundled GS_SEED, and every
      // seeded write marks the record dirty — so the outbox starts full. push()
      // sends ONE RECORD PER REQUEST, so pushing first meant thousands of
      // sequential requests before the device ever pulled once: it sat on stale
      // bundled data for a quarter of an hour and looked permanently stuck.
      // With no cursor yet, learn the server's state first.
      if (!lastRev) { await pull(); await push(); }
      else { await push(); await pull(); }
      if (reread) await rereadStep();
      lastSyncAt = Date.now(); ls.setItem('lastSyncAt', String(lastSyncAt));
      // Clear the STORED copy too, not just this one in memory. It was only
      // cleared in memory, and the next time the app started it read the old
      // message back out of storage — so "session expired — sign in again" sat
      // in Me → Sync for ever, through every successful sync and every fresh
      // sign-in, telling someone to fix a problem that was already fixed.
      // Cleared BEFORE the status is announced, so a listener reading info()
      // on 'synced' never sees the failure that just ended.
      clearFailure();                        // one good tick clears the backoff
      setStatus('synced');
    } catch (e) {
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
        failStreak += 1;
        const wait = backoffMs();
        if (wait > 4000) { pauseUntil = Date.now() + wait; ls.setItem('syncPauseUntil', String(pauseUntil)); }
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
    if (failKind !== 'throttled') { pauseUntil = 0; ls.removeItem('syncPauseUntil'); }
    tick();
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

  /* A `"stale"` refusal, resolved without anybody being asked about a clock.
   *
   * The server refused this record because the stored row's updatedAt is not lower
   * than ours -- and `updatedAt` came off a phone. Contract §4.0: a phone set
   * forward wins every comparison and one set back loses every one, so there is
   * nothing a person could usefully be asked here and no timestamp worth showing
   * them. What there IS, is the server's own copy, carried in the refusal.
   *
   * So: take that copy, put this device's change back on top of it (the fields
   * DB.touched() names, measured against the base recorded when the edit was
   * made), and stamp it above the stored row. The `+1` is load-bearing -- step 6
   * compares STRICTLY greater, so an equal timestamp loses silently, which is the
   * original bug wearing the fix's clothes. Written with putRaw so it is not
   * re-stamped, and the key STAYS in the outbox: the next tick pushes it.
   *
   * Returns true if the key is still in play, false if it cannot be resolved here
   * -- and then the caller names it, with a reason and a Retry. */
  async function reapplyStale(key, r) {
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
    const local = DB._rawGet ? await DB._rawGet(store, id) : await DB.get(store, id);
    if (!local) return false;                              // the row went away under us
    const fields = (DB.touched ? await DB.touched(store, id) : []) || [];
    // Nothing we can name as ours. Not "nothing changed" -- it also means the base
    // was never recorded or was too large to hold, and the two are the same answer:
    // do not guess which field was whose. Surface it instead.
    if (!fields.length) return false;
    const merged = Object.assign({}, srv.data);
    for (const f of fields) merged[f] = local[f];
    merged[keyField(store)] = id;                          // the server's copy decides nothing about the key
    merged.updatedAt = Math.max(Number(srv.updatedAt || 0) + 1, now());
    await DB.putRaw(store, merged, srv.data);
    return true;
  }

  async function push() {
    await flushPhotos();                       // get offline photos a real URL first
    if (!outbox.size) return;
    // Bounded per tick, so a large outbox can never starve pull(). The rest goes
    // out on following ticks; the poller runs every 4s.
    const me = tokenUser();
    const keys = [...outbox].filter((k) => !quarantine[k] && (!outboxBy[k] || outboxBy[k] === me))
      .slice(0, PUSH_PER_TICK);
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
    let bytes = 0;
    for (const key of keys) {
      const rec = await recordForKey(key);
      if (!rec) { dropKey(key); saveOutbox(); continue; }   // row vanished
      // A copy with private fields removed must never be written back: the
      // server would store the gaps as the record.
      if (rec.data && rec.data._redacted) { dropKey(key); saveOutbox(); continue; }
      // Measure before adding. A single record over the budget still goes on
      // its own, because dropping it would wedge the outbox forever — better
      // one oversized request that may fail than a row that is never tried.
      const size = JSON.stringify(rec).length;
      if (recs.length && bytes + size > PUSH_MAX_BYTES) break;
      recs.push(rec);
      bytes += size;
      byKey.set(rec.store + '|' + rec.id, key);
    }
    if (!recs.length) return;

    let res;
    if (!token) throw noTokenNow();
    const sent = token;
    try {
      const bound = boundRequest(PUSH_TIMEOUT_MS);
      try {
        res = await fetch(baseUrl() + '/push', {
          method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ deviceId, records: recs }),
          signal: bound.signal,
        });
      } finally { bound.clear(); }
    } catch (e) { throw e; }                    // offline → retry later, keep keys

    if (res.status === 401) throw sessionDead('push', sent);
    if (res.status === 429) throw await throttled(res, 'push');
    if (res.status >= 500) throw httpError('push', res.status);

    let body = {};
    try { body = await res.json(); } catch (e) { body = {}; }

    if (res.ok && Array.isArray(body.refused)) {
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
      for (const r of body.refused) {
        const mapKey = r.store + '|' + r.id;
        const key = byKey.get(mapKey);
        if (!key) continue;
        byKey.delete(mapKey);
        if (r.reason === 'stale') {
          // Still in play: the key stays in the outbox and goes out next tick.
          if (await reapplyStale(key, r)) continue;
          // Two rounds and it still will not land, or we cannot say what this
          // device changed. That is the residual contract §4.1 calls **R**, and it
          // is the one case a person is told about — with a reason and a Retry
          // (clearQuarantine), never with a question about a clock.
          quarantine[key] = { at: Date.now(), status: 409, reason: 'stale-unresolved' };
          if (staleRounds[key] !== undefined) { delete staleRounds[key]; saveStaleRounds(); }
          refusals.push('stale-unresolved');
          continue;
        }
        quarantine[key] = { at: Date.now(), status: 403, reason: r.reason || '' };
        refusals.push(r.reason || 'refused');
      }
      saveQuarantine();
      // A refused write is the quietest way to lose work: the change sits in
      // this phone's database, "Waiting to send" drops to zero, and the server
      // never has it. The server says WHY — pass it on.
      if (refusals.length && cbRefused) cbRefused(refusals.length, refusals);
      // Now the comment is true: what is left really did land. A staleness drop
      // used to be cleared here too, with the screen reporting it sent.
      for (const key of byKey.values()) dropKey(key);
      saveOutbox();
      return;
    }

    if (res.ok) {
      // An older server: no `refused` list, but a 200 means it applied what it
      // understood. Clearing the batch is right — a record it silently skipped
      // would otherwise be resent forever.
      for (const key of byKey.values()) dropKey(key);
      saveOutbox();
      return;
    }

    // A 4xx for the batch as a whole. Which record caused it is unknowable from
    // here, so walk them once to find out — the slow path, taken only when
    // something is actually wrong.
    for (const key of byKey.values()) {
      const rec = await recordForKey(key);
      if (!rec) { dropKey(key); saveOutbox(); continue; }
      let one;
      if (!token) throw noTokenNow();
      const sent1 = token;
      try {
        const bound = boundRequest(PUSH_TIMEOUT_MS);
        try {
          one = await fetch(baseUrl() + '/push', {
            method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ deviceId, records: [rec] }),
            signal: bound.signal,
          });
        } finally { bound.clear(); }
      } catch (e) { throw e; }
      if (one.ok) { dropKey(key); saveOutbox(); continue; }
      if (one.status === 401) throw sessionDead('push', sent1);
      if (one.status === 429) throw await throttled(one, 'push');
      if (one.status >= 400 && one.status < 500 && one.status !== 429) {
        let why = '';
        try { why = ((await one.json()) || {}).error || ''; } catch (e) { /* no body */ }
        quarantine[key] = { at: Date.now(), status: one.status, reason: why };
        saveQuarantine();
        dropKey(key); saveOutbox();
        if (cbRefused) cbRefused(1, [why || ('server said ' + one.status)]);
        continue;
      }
      throw httpError('push', one.status);    // lock/5xx → stop, retry later
    }
  }

  // ---- Offline photo queue --------------------------------------------------
  // Feature code calls Sync.queuePhoto(store,id,field,dataUrl) when an upload
  // fails (offline). We store the data URL inline on the record now, remember the
  // key, and re-upload + patch the record to a server URL once back online.
  function queuePhoto(store, id, field, dataUrl) {
    if (!dataUrl) return;
    photoQ[store + '|' + id + '|' + field] = dataUrl;
    savePhotoQ();
    kick();
  }
  async function flushPhotos() {
    const keys = Object.keys(photoQ);
    if (!keys.length || !token) return;
    for (const qk of keys) {
      const parts = qk.split('|');
      const store = parts[0], id = parts[1], field = parts.slice(2).join('|');
      const dataUrl = photoQ[qk];
      if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) { delete photoQ[qk]; savePhotoQ(); continue; }
      const url = await uploadPhoto(dataUrl);
      if (!url) return;                          // still offline → try again later
      // Patch the record: swap the inline data URL for the hosted URL. Supports a
      // plain string field or a photos[] array containing the data URL.
      const rec = (DB._rawGet ? await DB._rawGet(store, id) : await DB.get(store, id));
      if (rec) {
        if (Array.isArray(rec[field])) {
          rec[field] = rec[field].map((p) => (p === dataUrl ? url : p));
        } else if (rec[field] === dataUrl || rec[field] == null) {
          rec[field] = url;
        }
        await DB.put(store, rec);                // dirties → pushes the URL out
      }
      delete photoQ[qk]; savePhotoQ();
    }
  }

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
  async function applyEachInTurn(rows, touched, onStored, onFailed, onMerge, onConflict) {
    for (const r of rows) {
      const key = r.store + '|' + r.id;
      let local = null;
      try {
        local = DB._rawGet ? await DB._rawGet(r.store, r.id) : await DB.get(r.store, r.id);
      } catch (e) { onFailed(r, e); continue; }
      const one = {}; one[key] = local;
      const d = PullApply.decidePage([r], one,
        { now: Date.now(), inOutbox: (k) => outbox.has(k), touched: touched || {} });
      d.merges.forEach(onMerge);
      d.conflicts.forEach(onConflict);
      if (!d.winners.length) continue;
      /* The WINNER, not the arriving record. On a key this device still owes, the
       * winner is the server's copy with this device's own pending fields put back
       * on top -- writing r.data instead would drop them, on the one path that is
       * only ever taken when something has already gone wrong. And the base is the
       * server's copy either way, because that is what the next push is measured
       * against; the winner still carries a change the server has not got. */
      try { await DB.putRaw(r.store, d.winners[0].data, r.data); onStored(r); }
      catch (e) { onFailed(r, e); }
    }
  }

  async function pullPage(opts) {
    setStatus('syncing');
    const only = (opts && opts.only) || null;
    const defer = (opts && opts.defer) || null;
    const scratch = !!(opts && opts.scratch);
    // A page of the re-read (rereadStep): its own cursor, every store, and the
    // job it is for -- a rewind that ends the re-read meanwhile must not have
    // this page write its cursor back.
    const job = (opts && opts.reread) ? reread : null;
    if (opts && opts.reread && !job) return false;
    const since = scratch ? scratchRev : job ? job.rev : only ? lastRevDeferred : lastRev;
    const filter = only ? '&store=' + encodeURIComponent(only.join(','))
      : defer ? '&defer=' + encodeURIComponent(defer.join(',')) : '';
    // Bounded, and the bound covers reading the body too -- a stall can just as
    // easily be mid-response as before the first byte, so clearing the timer the
    // moment the headers land would leave the part that carries the records
    // unguarded.
    if (!token) throw noTokenNow();
    const sent = token, rewound = rewinds;
    const bound = boundRequest(PULL_TIMEOUT_MS);
    let j;
    try {
      const res = await fetch(baseUrl() + '/pull?since=' + since + '&deviceId=' + encodeURIComponent(deviceId) + filter,
        { headers: authHeaders(), signal: bound.signal });
      if (res.status === 401) throw sessionDead('pull', sent);
      if (res.status === 429) throw await throttled(res, 'pull');
      if (!res.ok) throw httpError('pull', res.status);
      j = await res.json();
    } finally { bound.clear(); }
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
    /* A fresh session, sent when the server judged this one close to its end.
     * Audit A2: a session lasted twelve hours with no renewal at all, so it died
     * under everybody who used the app across a working day. Taken only when it
     * is for the person already signed in on this device -- a token for anybody
     * else is not this device's to keep. */
    if (j && typeof j.token === 'string' && token && j.token.split('.').length === 3
        && j.token.split('.')[0] === tokenUser()) {
      token = j.token; ls.setItem('token', token);
    }
    if (typeof j.serverTime === 'number') { clockOffset = j.serverTime - Date.now(); ls.setItem('clockOffset', String(clockOffset)); }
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
      usable.push(r);
    }

    const noteStored = (r) => {
      const key = r.store + '|' + r.id;
      applied++;
      if (pullSkips[key]) { delete pullSkips[key]; savePullSkips(); }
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

    const grouped = PullApply.byStore(usable);
    for (const store of Object.keys(grouped)) {
      const rows = grouped[store];
      /* What this device has pending on these records, read ONCE for the store.
       *
       * decidePage is pure and DB.touched() is not, so the fields have to arrive
       * as data, exactly as `locals` does -- and for the same reason: the IO
       * happens once per store, not once per record. Without this the re-apply is
       * inert. The code reads as though it works and every pending edit is still
       * overwritten, which is the failure mode this whole slice exists to end. */
      let touched = {};
      try {
        const pend = rows.filter((r) => outbox.has(r.store + '|' + r.id)).map((r) => r.id);
        const got = (pend.length && DB.touchedMany) ? await DB.touchedMany(store, pend) : {};
        // Keyed by the outbox key, which is what decidePage looks up.
        for (const id of Object.keys(got)) touched[store + '|' + id] = got[id];
      } catch (e) { touched = {}; }   // no base readable -> decidePage keeps the key and says nothing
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
      if (!locals) { await applyEachInTurn(rows, touched, noteStored, noteFailure, noteMerge, noteConflict); continue; }

      const d = PullApply.decidePage(rows, locals,
        { now: Date.now(), inOutbox: (k) => outbox.has(k), touched: touched });
      d.merges.forEach(noteMerge);
      d.conflicts.forEach(noteConflict);
      if (!d.winners.length) continue;
      try {
        await DB.bulkPutRaw(store, d.winners.map((r) => r.data));
        /* bulkPutRaw takes each row it wrote as that row's new base, which is right
         * for an ordinary pull and wrong for a pending key: the row just written
         * carries this device's change back on top, and a base taken from it would
         * make DB.touched() report nothing and the next stale refusal unresolvable.
         * The server's own copy is the base. */
        for (const r of rows) {
          if (outbox.has(r.store + '|' + r.id) && DB.rebase) await DB.rebase(store, r.id, r.data);
        }
        d.winners.forEach(noteStored);
      } catch (e) {
        // One bad row aborts the whole transaction, so NOTHING in this store
        // landed. Redo it a record at a time to find which row it was and to hold
        // the cursor at exactly that rev rather than at the whole page's.
        // Re-decided from the ARRIVING records, not from the merged winners: the
        // comment above says this path reads and decides again on purpose, and a
        // winner handed back in would be measured against itself.
        const origin = {};
        for (const r of rows) origin[r.store + '|' + r.id] = r;
        const again = d.winners.map((w) => origin[w.store + '|' + w.id] || w);
        await applyEachInTurn(again, touched, noteStored, noteFailure, noteMerge, noteConflict);
      }
    }
    const before = since;
    if (typeof j.maxRev === 'number') {
      // Never past a record this device still owes itself.
      const next = holdRev ? Math.min(j.maxRev, holdRev - 1) : j.maxRev;
      if (next > since) {
        if (scratch) { scratchRev = next; }        // in memory only; never stored
        else if (job) { if (reread === job) { job.rev = next; saveReread(); } }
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
        for (const r of rows) { if (r && r.id) outbox.add(store + '|' + r.id); }
      }
      saveOutbox();
      ls.setItem(V, String(Date.now()));
    } catch (e) { /* leave flag unset → retry on next start */ }
  }

  function start(opts = {}) {
    cbStatus = opts.onStatus; cbApplied = opts.onApplied; cbConflict = opts.onConflict;
    cbStoreFail = opts.onStoreFail || null;
    cbRefused = opts.onRefused || null;
    cbNoSession = opts.onNoSession || null;
    DB.onChange = markDirty;                 // wire the outbox to local writes
    window.addEventListener('online', onOnline);
    clearInterval(pollTimer);
    pollTimer = setInterval(tick, 4000);     // background reconcile
    backfillOnce().then(kick);               // enqueue any stranded records, then sync
    tick();
    healOnce();                              // once per device: re-read the table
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
  const info = () => ({ deviceId, lastRev, lastRevDeferred, tableMax,
    stale: Object.keys(staleRounds).length,
    staleUnresolved: staleUnresolvedCount(),
    reasons: quarantineReasons(),
    behind: replicaState().behind, complete: replicaState().complete, pending: outbox.size,
    heldForOthers: [...outbox].filter((k) => outboxBy[k] && outboxBy[k] !== actor).length, url: baseUrl(), status, authed: !!token, lastSyncAt, lastError, lastErrorAt, notStored: Object.keys(pullSkips).length,
                        // Why the last tick failed ('offline' | 'error' | 'throttled' | ''), whether the
                        // server refused this device's session, and when the session runs out (ms, 0 = none).
                        failKind, refused: sessionRefused, expiresAt: tokenExpiry(),
                        // Somebody is signed in on this device with no session: what they save stays here.
                        nosession: !token && !!actor && !sessionRefused,
                        photosPending: Object.keys(photoQ).length, quarantined: Object.keys(quarantine).length,
                        // The one-time re-read behind the cursor (rereadStep), while it runs.
                        reread: reread ? { rev: reread.rev, upTo: reread.upTo } : null });

  // Sync-safe delete used by feature code: tombstone + dirty so the deletion
  // propagates to every device (see DB.softDel).
  function remove(store, id) { return DB.softDel(store, id).then(() => kick()); }
  // Ids in one store that this device has changed but not yet pushed. The login
  // screen needs them: it reconciles against the server roster, and an account
  // created here while offline is not on that roster yet.
  function pendingIds(store) {
    const pre = store + '|';
    return [...outbox].filter((k) => k.indexOf(pre) === 0).map((k) => k.slice(pre.length));
  }
  // Drain the quarantine so retried/fixed records get another chance.
  function clearQuarantine() { quarantine = {}; saveQuarantine(); kick(); }

  // Web-push: register this device's subscription, and fire a server test alert.
  async function subscribePush(subscription, role) {
    try {
      const res = await fetch(baseUrl() + '/push/subscribe', {
        method: 'POST', headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ subscription, role }),
      });
      return res.ok;
    } catch (e) { return false; }
  }
  async function pushTest() {
    try {
      const res = await fetch(baseUrl() + '/push/test', { method: 'POST', headers: authHeaders() });
      return res.ok ? await res.json() : null;
    } catch (e) { return null; }
  }

  return { start, tick, kick, setUrl, reset, info, login, logout, warmUp, roster, pendingIds, addStaff, deleteStaff, renameStaff, registerRoster, setPin, gps, validSyncUrl, backfillContacts, setActor, tokenUser, tokenExpiry, now, deleteUploads, ai, aiVision, challans, itsLookup, myReviews, aiReviews, aiNames, aiGate, aiBill, aiCore, aiReports, aiCoaching, coachDecide, myCoaching, aiDigest, fleet, latest, uploadPhoto,
           queuePhoto, uploadError, remove, clearQuarantine, settleOwn,
           subscribePush, pushTest, flagOn, flagList,
           get status() { return status; } };
})();

// Sync joins the global object, for the reason written at the foot of `db.js`:
// a top-level `const` in a classic script is not a property of `window`, and
// the screens that reach `root.Sync` were reaching for nothing.
if (typeof window !== 'undefined') window.Sync = Sync;
