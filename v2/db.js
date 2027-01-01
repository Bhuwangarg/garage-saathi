/* Garage Saathi — local-first data layer (IndexedDB).
 * Designed offline-first: everything is stored on the device and works with no
 * network. Each record carries an `updatedAt` so a future cloud-sync layer can
 * merge devices later (Phase 2) without changing any of the screens.
 */

/* v2's OWN database, not v1's.
 *
 * Both clients are served from one origin, so one database name means one
 * database between them -- and IndexedDB versions it globally. The moment v2
 * bumps DB_VERSION for a new store, every device that has opened v2 has the
 * shared database at the higher version, and v1's open(name, 28) throws
 * VersionError. v1 would come up with no database at all, on the office's own
 * machines, for a store v1 does not even use.
 *
 * Same shape as the service-worker hazard and missed by all eleven of the
 * original isolation invariants, which guarded the worker and the paths and
 * never thought about the database name. There is a twelfth now.
 *
 * The cost is that v2 starts empty and does a full first sync. That is correct:
 * a separate app has a separate database, and sharing one was never a feature. */
const DB_NAME = 'garage-saathi-v2';
/* ONE DATABASE PER PERSON (audit A3, round 2). The name above is the first one on a device -- and, on a device that
 * held the one shared copy this app kept until round 2, it stays that copy's person's -- and every other person who
 * signs in on the device gets `DB_NAME + ':' + their id`. Which person's copy is open is v2/sync.js's to decide
 * (useCopy, from its record of the copies on this device, `v2Copies`); this file only opens the name it is given.
 * The name is read here at load, from the same two names sync.js keeps, so the very first read of a page -- the old
 * app's one-time hand-over, the sign-in screen's roster -- reads the copy that was open when the page was last used. */
let _dbName = (function () {
  try {
    const ls = (typeof localStorage !== 'undefined' && localStorage) || (typeof window !== 'undefined' && window.localStorage) || null;
    if (!ls) return DB_NAME;
    const who = ls.getItem('v2ReplicaFor');
    const copies = JSON.parse(ls.getItem('v2Copies') || 'null');
    const e = who && copies && copies[who];
    if (e && typeof e.db === 'string' && e.db) return e.db;
    /* Nobody's copy is open: the last person's was removed at their sign-out (v2/sync.js removeCopy), and the sign-in
     * screen reads the names it left behind, in a database that is nobody's. */
    const anon = who ? null : ls.getItem('v2Anon');
    return anon && anon.indexOf(DB_NAME + ':-:') === 0 ? anon : DB_NAME;
  } catch (e) { return DB_NAME; }
})();
/* Bumped by every switch, so an open() that was started for the copy before is not taken as the copy now. */
let _dbGen = 0;
/* 29, not 1, although the database is v2's own and starts empty.
 *
 * The rename above already shipped into this tree at 28, so a machine that has
 * opened v2 since then holds `garage-saathi-v2` AT 28 and without the two stores
 * below -- and onupgradeneeded only fires on a bump, so a version line that
 * started again at 1 would throw VersionError on exactly the devices doing the
 * testing. Contract §5 says 28 -> 29 for the same reason. A fresh device creates
 * every store in one upgrade either way, so the higher number costs nothing. */
const DB_VERSION = 32;  // v32 adds hazri (crew-hazri-contract.md §3: marks hz-, stored nights hn-, closed months hm-); v31 adds policies (insurance policy terms and per-bus marks) and claimnotes (claim follow-ups, append-only); v30 adds claims (insurance claims, one per accident incident); v29 adds nightlist (tonight's running list) and outboxbase (device-local, never synced); v28 adds crewnotes; v27 adds digest; v26 adds coachai; v25 adds reportai; v24 adds coreai; v23 adds gateai; v22 adds rbaliasai; v21 adds rbreviewai; v20 adds itslookup; v19 adds rbalias; v18 adds the redPro stores; v17 adds gatechecks; v16 adds dutylog (dated crew seat changes); v12 adds the usage store (daily per-person feature counters) — onupgradeneeded creates any missing

const STORES = {
  users: 'id',
  buses: 'id',
  parts: 'id',
  jobcards: 'id',        // outside-repair delta (contract 4.2), four NEW fields on top of v1's outside/
                        //   outsideCity/externalVendor/externalCost/enterAt/outAt:
                        //   billPhotos [string] MAX 4, union by URL; closeNoBillReason string <= 500;
                        //   gatePassNo / gatePassId string, the MOST RECENT pass -- a pointer, not the
                        //   record: the authoritative list is every gatepasses row with jobId == card.id.
  ledger: 'id',      // stock movement ledger (in/out) — the anti-pilferage trail
  attendance: 'id',
  purchases: 'id',
  drivers: 'id',         // driver profiles, assigned to a bus
  incidents: 'id',       // driver performance data points (scratch, dent, accident…)
  driverreports: 'id',   // trip-end problems the driver reports → feed maintenance
  routes: 'id',          // a bus's route: ordered geofenced stops + scheduled go-times
  triplog: 'id',         // per-day actual arrival at each stop → punctuality + auto-learn
  fuel: 'id',            // fuel fills (litres + ₹ + odometer) → mileage (km/l) & fuel ₹/km
  gpsevents: 'id',       // auto safety/misuse events from live GPS (overspeed/harshbrake/night/idle)
  audits: 'id',          // physical stock counts → shrinkage reconciliation + store scorecard
  components: 'id',      // rotable/refurbishable units (tyres, alternators…) — per-unit life + send-out-for-repair history
                        // history[] entries (outside-repair contract 4.3):
                        //   id 'h-…' minted on the device WITH the entry (a replay unions by id; entries
                        //   from before this feature, and v1's, have none and union by (type, at));
                        //   passId string|null, the gate pass the entry belongs to. The money lives in ONE
                        //   place: with a pass, cost/billPhoto are on the pass and the entry carries
                        //   passId and no money; with NO pass (the piece that left before passes were
                        //   kept, which must stay returnable) the entry carries cost and billPhoto itself.
                        //   state is an R field (db.js R_FIELDS): a stale refusal re-applies it.
  def: 'id',            // AdBlue / DEF (diesel exhaust fluid) top-ups for BS6/Volvo SCR buses → consumption + cost
  vendors: 'id',        // supplier registry — maps bills/invoices (incl. emailed ones) to a known vendor
  trips: 'id',          // a driver's trip = cash session (₹ allowance + categorised expenses) → per-bus accounting
  challans: 'rc',       // eChallan snapshot per registration — keyed by RC, one row per bus, replaced on each refresh
  usage: 'id',          // one row per person per day: which screens and actions were used, and how often
  breakdowns: 'id',     // a failure on the road: what let go, where, how long the bus was off.
                        // The point of the whole system is to stop needing these, so they have
                        // to be recorded in a shape that can be counted and compared.
  stockmoves: 'id',     // server-written, append-only: every change to a part's qty, who made it,
                        // and whether a ledger row justified it. Clients pull it and never push it.
  gatepasses: 'id',     // outside-job gate pass: the printed slip a unit leaves the garage on,
                        // and the record the returning unit's serial is checked against.
                        // Shape (outside-repair contract 4.1). Nobody deletes a pass.
                        //   id 'gp-…' and no 'OJ-YYMMDD-XXXX' are minted when the sheet OPENS, never
                        //   at save, so a second save is an upsert of the same row; no is never a counter.
                        //   status 'out' | 'returned' (one way); vendorName; busId (required);
                        //   jobId string|null (the card it came from; null from the piece door);
                        //   componentId string|null; regNo/engineNo/chassisNo COPIED at issue and frozen;
                        //   unitName; unitSerial (may be ''); remark; issuedBy (server truth); issuedAt.
                        //   Added on return only: returnedAt, returnedBy, returnSerial,
                        //   serialMismatch (server truth, derived), cost (null, never 0, when unknown),
                        //   returnRemark, billPhoto (ONE photo: a URL, or a data: URL while it uploads).
  rbservices: 'id',    // redPro: services (id = redBus service id, routeIds, start time, last bus)
  rbreviews: 'id',     // redPro: reviews — no passenger name/phone (server-written)
  rbcomplaints: 'id',  // redPro: complaint cases (server-written)
  rbassign: 'id',      // redPro: redBus's bus/driver per service per day, as observed (server-written)
  itslookup: 'id',
  rbreviewai: 'id',
  rbaliasai: 'id',
  gateai: 'id',
  coreai: 'id',
  reportai: 'id',
  coachai: 'id',
  crewnotes: 'id',     // the office's conversation log — append-only on the server
  digest: 'id',        // the Monday summary (server-written; owner and supervisor only)       // weekly coaching notes: Claude's drafts and their approval (server-written)      // Claude's draft job card for each driver report (server-written)        // Claude's look at each returned old part's photo (server-written)        // Claude's look at each gate check's photos (server-written)     // Claude's answer for each typed redBus name (server-written)    // Claude's reading of whose fault each review is (server-written)     // ITS PNR lookups: trip + crew matched by the driver's number (server-written)
  rbalias: 'id',       // "this redBus name on this bus is this crew member", confirmed once by the office
  gatechecks: 'id',    // departure checklist: one per bus departure — selfie, items, release / office decision
  dutylog: 'id',       // append-only: one row per crew seat change, with when. The duty board
                        // only knows who is on a bus now; this is who was on it on a given day.
  nightlist: 'id',     // one record per night (nl-<YYYY-MM-DD>): which buses run tonight, as a
                        // map keyed by bus so a tick can be taken back and the count can reach
                        // zero. New store, so v1 never has it and cannot clobber it. Contract §5.
  claims: 'id',        // one per accident incident, id 'cl-<incidentId>' (insurance-claim-mail-contract.md §4.1):
                        //   the draft (busId, accidentAt, place, note, photos[], attach{}), "told another way",
                        //   the insurer's claim number, and the sent* record the SERVER alone writes after the
                        //   mail server accepts. Owner and supervisor only. New store, so v1 never has it.
  policies: 'id',      // insurance-tracker-contract.md §4.1: one record per bus per policy term, 'po-<busId>-<expiry>'
                        //   (number, start, expiry, premium, idv, cover, pdf [at most one link]), and the two
                        //   marks 'off-<busId>' (not on the road) and 'hand-<busId>' (renewal in hand). A term is
                        //   never deleted but as a correction's tombstone (correctedTo). The insurance logins only.
  claimnotes: 'id',    // insurance-tracker-contract.md §4.2: a claim's follow-ups, 'cn-<device id>', one record each,
                        //   append-only (never edited, never deleted). Owner and supervisor only.
  hazri: 'id',         // crew-hazri-contract.md §3: marks 'hz-<night>-<id>' (a phone writes these alone), stored nights
                        //   'hn-<night>' and closed months 'hm-<YYYY-MM>' (the server's). Every record carries `at`.
  outboxbase: 'key',   // DEVICE-LOCAL, never synced: what a pending change is measured against.
                        // Deliberately absent from sync.js's STORES, so markDirty() returns
                        // early for it exactly as it does for meta.seeded.
  meta: 'key',
};

let _db = null;

/* Open the database, and survive a version bump with the app open twice.
 *
 * A new store means a higher DB_VERSION, and an upgrade cannot run while an
 * older connection is still open. Without the two handlers below that is not a
 * slow path, it is a hang: `open()` fires `blocked` and then nothing — no
 * success, no error — so every await behind it waits for ever and the app comes
 * up blank with nothing in the console to explain it. A phone with the PWA open
 * in two tabs is entirely ordinary, and this is the shape it fails in.
 *
 * `onversionchange` is the other half and the one that actually fixes it: the
 * OLD tab is told another connection wants to upgrade, and closes so it can.
 * That tab's next write reopens at the new version on its own. */
/* The database this tab had open was DELETED by another tab (the cap on copies, v2/sync.js evictCopies). It is never
 * opened again from here: opening it would make a new, empty one under the same name, which this tab's memory -- its
 * cursor, its list of what is waiting -- would go on describing, and a save made there would belong to nobody. Every
 * later read and write fails instead, and says so; a reload starts from what the device really holds. */
let _gone = null;
function goneError() { return new Error('this copy was removed from this device in another tab: reload the page'); }
function openDB() {
  if (_db) return Promise.resolve(_db);
  if (_gone !== null && _gone === _dbName) return Promise.reject(goneError());
  const gen = _dbGen;
  const name = _dbName;
  return openNamed(name).then((db) => {
    /* The copy was switched while this was opening: this connection is to the copy BEFORE, and a read or write
     * through it would land in the wrong person's database. Closed, and the copy now is opened instead. */
    if (gen !== _dbGen) { try { db.close(); } catch (e) { /* closing */ } return openDB(); }
    if (_db) { try { db.close(); } catch (e) { /* a second open raced this one */ } return _db; }
    _db = db;
    // Let a future upgrade through instead of blocking it from this tab -- and a delete, which is never followed.
    db.onversionchange = (e) => {
      try { db.close(); } catch (err) { /* already closing */ }
      if (_db === db) _db = null;         // next call reopens at the new version
      if (e && e.newVersion === null) _gone = name;
    };
    return db;
  });
}

/* A connection to the database of this name, created at this app's version and with every store if it is new. The
 * open copy's connection is openDB()'s; this is also how a copy that is NOT open is reached (another person's, for
 * the move to per-person copies and the clean-up of a copy at sign-out), on a connection of its own, closed after.
 *
 * A VERSION THAT IS TAKEN BACK. A later build that adds a store gives the database a higher number, and a browser
 * refuses to open a database at a lower one than it has (VersionError). Put this build back after such a one and every
 * device that had run it would come up with no copy at all: nothing to read, nowhere to save. An upgrade here only ever
 * ADDS stores, so what the later build left holds everything this one asks for, and it is opened as it stands, at the
 * number it has: the later build finds its own store and number again when it returns. */
function openNamed(name) {
  return new Promise((resolve, reject) => {
    let done = false;
    const open = (version) => {
      const req = version ? indexedDB.open(name, version) : indexedDB.open(name);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        for (const [store, keyPath] of Object.entries(STORES)) {
          if (!db.objectStoreNames.contains(store)) {
            db.createObjectStore(store, { keyPath });
          }
        }
      };
      // Another connection is holding the old version open. Say so and fail the
      // promise rather than hanging: a caller that sees an error can retry or
      // degrade, but one that is never called back can do nothing at all.
      req.onblocked = () => {
        console.warn('IndexedDB upgrade blocked — another tab has Garage Saathi open. Close it.');
        setTimeout(() => {
          if (!done) reject(new Error('database upgrade blocked by another tab'));
        }, 3000);
      };
      req.onsuccess = () => { done = true; resolve(req.result); };
      req.onerror = () => {
        if (version && req.error && req.error.name === 'VersionError') { open(0); return; }
        done = true; reject(req.error);
      };
    };
    open(DB_VERSION);
  });
}

/* Run fn(db) on a connection to the database of this name, and close it after -- unless it is the open copy, whose
 * connection is openDB()'s and stays open. */
async function withNamed(name, fn) {
  if (name === _dbName) return fn(await openDB());
  const db = await openNamed(name);
  try { return await fn(db); } finally { try { db.close(); } catch (e) { /* closing */ } }
}

// One readwrite transaction over `names`, resolved when it commits.
function txDone(db, names, mode, issue) {
  return new Promise((res, rej) => {
    const t = db.transaction(names, mode || 'readwrite');
    let out;
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('transaction aborted'));
    out = issue(t);
  });
}

/* `gen`, on a WRITE: the copy the write started on (v2/sync.js useCopy switches copies at a sign-in). If another
 * person's copy was opened since, the write fails here, before it can land: in the wrong copy it would sit unlisted,
 * listed on the other person's (DB.put tells sync which copy it went to), or neither. A save that fails says so. */
function copyMoved() { return new Error('another person\'s copy was opened while this was being saved: not saved'); }
/* LOCAL WRITES UNDER WAY, by the database each goes to. A save that has passed the check above is on its way into
 * that copy and will land there, whatever is opened meanwhile -- so it is listed on THAT copy's "to send" list
 * (DB.onChange is told the database), and a copy is not judged at its person's sign-out (v2/sync.js removeCopy)
 * until every save on its way into it has landed and been listed: one still in flight would otherwise go with it. */
const _inflight = {};
const _quietWait = {};
function _begin(name) { _inflight[name] = (_inflight[name] || 0) + 1; }
function _end(name) {
  _inflight[name] = Math.max(0, (_inflight[name] || 0) - 1);
  if (_inflight[name]) return;
  delete _inflight[name];
  const w = _quietWait[name] || [];
  delete _quietWait[name];
  w.forEach((r) => r(true));
}
function tx(store, mode = 'readonly', gen) {
  return openDB().then((db) => {
    if (gen != null && gen !== _dbGen) throw copyMoved();
    return db.transaction(store, mode).objectStore(store);
  });
}

/* Which object stores have been written since load() last read them.
 *
 * load() rebuilds the whole in-memory cache, and it runs after every write and on
 * every sync tick. Re-reading stores nobody had touched was the largest single cost
 * in the app: measured on a fleet-sized device, writing one row took 1ms and the
 * reload behind it took 880ms, all of it spent deserialising rows that had not
 * changed. That gap is what a tap on a button waits for.
 *
 * Marked here, at the only four places a row is ever written, so no caller has to
 * remember to declare what it touched -- the sync engine's putRaw() included, which
 * is where most writes actually come from. */
const _dirtyStores = new Set();
/* ROUND 5, MEASURED: one sign-in in three left the screens' copy holding 1,946 of a device's 2,401 parts, with
 * nothing marked to read again, so the Store catalogue could not find the other 455 (evidence/round5/WORKLOG.md). A
 * pull page wrote parts while load() was reading them: the read saw the rows from before the write, then cleared the
 * mark the write had set, and nothing ever read the store again. So every mark is counted, load() clears a store's
 * mark only if it was not marked again since the snapshot it read under, and a write marks once more when it has
 * landed -- the first mark is set before the write, and a read that began in between sees the rows from before it. */
const _dirtyGen = new Map();
const _markDirty = (store) => { _dirtyStores.add(store); _dirtyGen.set(store, (_dirtyGen.get(store) || 0) + 1); };

/* What a pending change is measured against: on the stores of R_FIELDS below, the WHOLE record as it
 * stood before the change.
 *
 * This device has to say which fields it changed -- to the server beside every push (`touched`, server bug D2), to
 * the pull that overtakes a change still owed, and to a re-apply after a stale refusal -- and it cannot work that out
 * by diffing against the server's copy, which cannot tell this device's edit from the other device's. It cannot ask
 * either (contract §4.0: no screen ever asks a person to adjudicate a clock). So the copy the change started from is
 * kept, and a field differs from it or it does not.
 *
 * It held the R fields alone (contract §4.4), and that lost work (D2, third revision, 19 Dec 2026). A server holding a
 * newer copy keeps its own value of every field the push does not name, and a push that could name R fields only
 * went in with every other field as the phone held it: a storekeeper's part issue made offline put back the
 * supervisor's reassignment (R2-2), and the pull put the server's labour hours over a change still waiting to go.
 * Now every top-level field is held, and every one that differs is named. What made the contract's first draft
 * retire a copy of every record -- a photo array carrying a failed upload inline as a `data:` URL -- is answered by
 * BASE_MAX_BYTES below rather than by leaving fields out. And a snapshot is kept only while its change is owed (WHICH
 * SNAPSHOT A SAVE KEEPS, below): not beside every record a pull brings, which on a first sync wrote a second whole
 * copy of every job card, bus, crew member, component and gate check on the device.
 *
 * R_FIELDS is still what it was: the stores that keep a snapshot, the fields a pull calls a collision worth telling
 * a person about (v2/pullapply.js), and all an earlier build's snapshot holds.
 *
 * `parts` is deliberately NOT here. §4.4 says in plain words that a lost qty
 * decrement is unfixed, and a base snapshot for it would make it look otherwise. */
const R_FIELDS = {
  jobcards:   ['problem', 'priority', 'remark', 'notes', 'status'],
  buses:      ['regNo', 'company', 'model', 'chassis', 'engine'],
  drivers:    ['busId', 'driverSlot'],
  components: ['state'],
  gatechecks: ['items'],
  /* Nothing a person is told about: two people correct different things of these (22 Dec 2026). Judged whole, a job card
   * linked to a breakdown on one phone was lost under the hours typed at the desk, and a second card would be made. */
  breakdowns: [],
  vendors:    [],
  purchases:  [],
  /* Diesel and AdBlue, since the calendar puts old fills right (22 Dec 2026): one person corrects the litres and another
   * the day, and the later save took the other's back. */
  fuel:       [],
  def:        [],
  /* Nor is anybody told of these (23 Dec 2026). The server's own stamps on a policy or a claim read as a correction, so judged whole an
   * OLDER save won: a premium typed with no signal took the owner's later one and the document off a policy, an estimate
   * went back from 1,20,000 to 95,000, and a policy linked to its insurer put the garage's day rate back. */
  policies:   [],
  claims:     [],
  meta:       [],
};
/* A field whose JSON is longer than this is not something one person typed --
 * gatechecks.items carries an item's photos, a card can carry an upload that
 * failed as its bytes -- and the snapshot keeps its hash and its length instead
 * of the value. Such a field is named whenever either has moved, so a change to
 * it is never left out; the cost is that it cannot be put back from here, and it
 * never has to be: what is put back is this device's own value, which it holds.
 * (An earlier build gave up on the whole snapshot instead, `unbounded`, and the
 * record went with nothing named.) Bounded by construction beats bounded by hope,
 * which is the claim §4.2 retired. */
const BASE_MAX_BYTES = 16384;
const BASE_STORE = 'outboxbase';
const baseKey = (store, id) => store + '|' + id;
const _sameVal = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
// The R fields where a record differs from an EARLIER build's snapshot, which holds them alone: in R_FIELDS order.
const _touchedOf = (store, base, row) => R_FIELDS[store].filter((f) => !_sameVal(base[f], row[f]));

/* Never named, never held: the stamps the server writes on every record (sync_server.py _META), which it ignores in
 * `touched` and which differ from the copy a change started from on every save, and this device's own marks
 * (v2/sync.js LOCAL_MARKS), which never leave it. */
const _NEVER_NAMED = new Set(['updatedAt', '_by', '_byRole', '_org', '_createdBy', '_createdRole',
                              '_unsent', '_closedHere', '_refusedHere']);
/* A value as JSON with every object's keys in order, so two copies of one value compare the same however a screen
 * built them. Compared as written instead, a list of assignees rebuilt with its keys the other way round would be
 * named as changed, and a server holding a newer copy would keep this device's old value of it: the loss `touched`
 * is there to prevent. */
function _canon(v) {
  return JSON.stringify(v === undefined ? null : v, (k, x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
    const out = {};
    Object.keys(x).sort().forEach((n) => { out[n] = x[n]; });
    return out;
  });
}
/* cyrb53 (bryc, public domain): two 32-bit lanes, 64 bits of state, a 53-bit answer. A field over BASE_MAX_BYTES is
 * kept as this and its length, and called unchanged only when both match. Chosen for the office's Core 2 Duos: no
 * library, nothing newer than Math.imul, and one pass over the characters (measured in v2/db.js's commit). */
function _hash53(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
// What a snapshot keeps of a field too big to hold, as handed to a pull (touchedMany): DB.sameBase knows it.
function _Hashed(m) { this.h = m.h; this.n = m.n; }
const _sameHashed = (m, v) => {
  if (v === undefined) return false;
  const j = _canon(v);
  return j.length === m.n && _hash53(j) === m.h;
};

/* The snapshot row for `row`, the copy a change starts from, or null for a store that keeps none.
 *
 * `whole` marks this build's: every top-level field of the copy, the ones over BASE_MAX_BYTES as a hash and a length
 * (`hashed`), the stamps and this device's marks left out (_NEVER_NAMED). A snapshot without it is an earlier build's,
 * R fields alone, and cannot say what else changed: touched() then names its R fields, as it did, and the push sends
 * neither `base` nor `touched` (basesOf).
 *
 * `baseAt` is the stamp of that copy (server bug D2, 17 Dec 2026): a device sent its whole record with only its own
 * stamp, so the server could not tell a change made on the copy it holds from one made on a copy somebody has changed
 * since, and a note added offline to a card closed meanwhile put the card back open. The push sends it as `base`, and
 * beside it, always, `touched`: every field the record that goes has changed from the copy held here (basesOf,
 * touchedFrom). With both, a server holding a newer copy keeps this device's value of the fields named and its own of
 * every other (the contract's third revision, 19 Dec; why `base` never goes alone is in v2/sync.js, sayWhatChanged).
 * 0 for a record this device makes, which started from nothing; null where the copy carries no stamp, and then
 * neither goes rather than a guess. */
function _baseRow(store, id, row) {
  if (!R_FIELDS[store]) return null;
  const baseAt = !row ? 0 : (Number.isInteger(row.updatedAt) && row.updatedAt >= 0 ? row.updatedAt : null);
  const out = { key: baseKey(store, id), store, id, whole: true, base: {}, baseAt, at: Date.now() };
  if (!row) return out;
  for (const k of Object.keys(row)) {
    const v = row[k];
    if (v === undefined || _NEVER_NAMED.has(k)) continue;      // absent is itself a base: see _namesOf
    if (v !== null && (typeof v === 'object' || typeof v === 'string')) {
      const j = _canon(v);
      if (j.length > BASE_MAX_BYTES) {
        const big = (out.hashed = out.hashed || {})[k] = { h: _hash53(j), n: j.length };
        if (_HOLDS_PAPERS[store] && k === 'docs') big.p = _papersOf(v).map(_paperPrint);     // each paper by itself: _papersNamed
        continue;
      }
    }
    out.base[k] = v;
  }
  return out;
}

/* Every top-level field where `row` differs from a whole snapshot, in key order: a value changed, a field added, a
 * field taken off. A field taken off is one the copy had and the record has not (or has as undefined, which JSON
 * leaves out); one held as a hash is unchanged only if its hash AND its length match. */
function _namesOf(snap, row) {
  const base = snap.base || {}, hashed = snap.hashed || {};
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  /* A record made here that has not gone yet: a field with nothing in it was typed by nobody. The same record may be on
   * the server already, made on another phone -- a policy's id is its bus and its last day -- and a document put on it
   * before that copy had come took its premium off for everybody. */
  const made = snap.baseAt === 0 && !Object.keys(base).length && !Object.keys(hashed).length;
  const seen = new Set(), names = [];
  const look = (k) => {
    if (seen.has(k) || _NEVER_NAMED.has(k)) return;
    seen.add(k);
    const v = own(row, k) ? row[k] : undefined;
    if (made && _nothing(v)) return;
    if (own(hashed, k)) { if (!_sameHashed(hashed[k], v)) names.push(k); return; }
    const was = own(base, k);
    if (was !== (v !== undefined) || (was && _canon(base[k]) !== _canon(v))) names.push(k);
  };
  Object.keys(row).forEach(look);
  Object.keys(base).forEach(look);
  Object.keys(hashed).forEach(look);
  return names.sort();
}
const _nothing = (v) => v === undefined || v === null || v === '' || (typeof v === 'object' && !Object.keys(v).length);
// What touched() names against a snapshot of either kind, or [] for one that cannot say (none, or an earlier build's
// `unbounded`): every field that differs from it, and every field a sending with no answer yet has named (below).
function _namesFrom(store, snap, row) {
  if (!snap || !row || snap.unbounded || !snap.base) return [];
  if (!snap.whole) return _touchedOf(store, snap.base, row);
  const names = _namesOf(snap, row);
  return snap.sent ? [...new Set(names.concat(Object.keys(snap.sent.f)))].sort() : names;
}

/* THE SENDINGS OF A CHANGE THAT HAVE HAD NO ANSWER (22 Dec 2026; contract 4.7, "Sent again").
 *
 * A push that gets no answer may have been taken. A field changed, sent, and put back to what the snapshot holds before
 * the next try is no difference, so it was not named, and the server kept the value put back: a priority made high and
 * then normal again stayed high, with nothing owed and nobody told. So before a record goes out, its snapshot remembers
 * the sending, and every field any unanswered one named stays named:
 *
 *   sent: { last: [page, no],      the last sending of this change: which opening of the app, and its number there
 *           over: { page: no },    the last one of each page that has sent it
 *           f: { field: { a, w, v } } }   a: the first sending that named the field; w: the first of the run that carried
 *                                  the value it had in the last one; v: that value's hash and length, null for none.
 *                                  And for the `docs` of a bus or a crew member, p: every paper they named (_papersNamed)
 *
 * A name that is kept says "this may have changed", which only the server can settle, so the push says it all: `was`,
 * the sending that first carried a field's present value, and `back`, for one that is back at the snapshot's value, the
 * first that carried another. The server drops what it has had already and a value put back to where nothing was ever
 * taken (sync_server.py _still_new), so a name kept too long undoes nobody's later change. They go when a sending of
 * the record is answered, the snapshot with them, or when a copy from the server comes with what it has taken
 * (_unheard). Kept in the snapshot, so they are written before the request goes and outlive the page, both tabs of a
 * person read the same ones, and they stay in that person's own copy. */
const _printOf = (v) => { if (v === undefined) return null; const j = _canon(v); return [_hash53(j), j.length]; };
const _samePrint = (a, b) => (a && b ? a[0] === b[0] && a[1] === b[1] : !a && !b);
const _hasHeard = (heard, s) => (heard[s[0]] || 0) >= s[1];
/* What is left of them once a copy from the server is the one the change is measured from. `news` is what came with it:
 * `heard`, { page: number }, the last sending of each page the server had taken when it wrote that copy (none for a
 * server that cannot say, and then they stay), and `left`, the fields this device's word on is given up (a gate check
 * that has moved on: v2/pullapply.js). A field whose last value was taken goes: what the copy holds there came after it.
 * One whose earlier value was taken stays, from the next sending on. */
function _unheard(sent, news) {
  if (!sent || !news) return sent;
  const heard = news.heard || {}, left = news.left || [], f = {}, over = {};
  Object.keys(sent.f).forEach((k) => {
    const s = sent.f[k];
    if (left.indexOf(k) < 0 && !_hasHeard(heard, s.w)) f[k] = _hasHeard(heard, s.a) ? Object.assign({}, s, { a: [s.w[0], (heard[s.w[0]] || 0) + 1] }) : s;
  });
  Object.keys(sent.over).forEach((p) => { if (!_hasHeard(heard, [p, sent.over[p]])) over[p] = sent.over[p]; });
  return Object.keys(f).length || Object.keys(over).length ? { last: sent.last, over: over, f: f } : undefined;
}
/* WHICH PAPERS A CHANGE NAMES, OF A BUS OR A CREW MEMBER (contract 4.7, `papers`): `docs` is one field and holds six or more papers, and
 * two people put different ones right. Named as a whole, the later push carried its old copy of the other's paper home:
 * the server joins the list paper by paper, the one coming in winning, and an expiry day corrected at the desk went back
 * to the wrong one behind a phone that had entered another paper with no signal. So the push says which: [[type,
 * number]], every paper that is not, as it stands, in the copy this change started from -- changed, added, or marked
 * removed -- and every one a sending with no answer has named. A pull puts back the same ones (v2/pullapply.js putBack).
 * null where nobody can say: a list held as a hash, or a sending, of an earlier build. The whole list is meant then.
 * A crew member's papers are a map by kind, one of each: [kind, null] names one. */
const _HOLDS_PAPERS = { buses: 1, drivers: 1 };
function _papersNamed(snap, docs) {
  const sent = snap.sent ? snap.sent.f.docs : null, big = snap.hashed ? snap.hashed.docs : null;
  if (!snap.whole || (big && !big.p) || (sent && !sent.p)) return null;
  const had = new Set(big ? big.p : _papersOf(snap.base.docs).map(_paperPrint)), named = new Set(), out = [];
  const name = (type, number) => {
    const p = [type === undefined ? null : type, number === undefined ? null : number], k = JSON.stringify(p);
    if (!named.has(k)) { named.add(k); out.push(p); }
  };
  (sent ? sent.p : []).forEach((p) => name(p[0], p[1]));
  _papersOf(docs).forEach((d) => { if (!had.has(_paperPrint(d))) name(d.type, d.number); });
  return out;
}
const _papersOf = (docs) => (Array.isArray(docs) ? docs : docs && typeof docs === 'object'
  ? Object.keys(docs).map((kind) => docs[kind] && typeof docs[kind] === 'object' ? { type: kind, number: null, is: _held(docs[kind]) } : null) : [])
  .filter((d) => d && typeof d === 'object' && !Array.isArray(d));
/* A paper as a short print, whatever order its fields are in. What it holds as null it does not have: a page that writes a
 * paper back as it read it has not changed it. */
const _paperPrint = (d) => _printOf(_held(d)).join(':');
function _held(d) {
  const has = {};
  Object.keys(d).forEach((k) => { if (d[k] !== null && d[k] !== undefined) has[k] = d[k]; });
  return has;
}
/* How a record goes out as the sending `id` ([page, no]): what is said beside it, and the snapshot to keep for it, null
 * when it is as it is. Nothing changed since the last sending: it is that one again, under its own number.
 *   A RECORD MADE HERE NAMES EVERY FIELD ONCE. It started from nothing, so its first sending names them all, and so did
 * every later one: a card whose answer was lost, sent again hours after the office had put a mechanic on it, put its
 * problem right and closed it, went back to an open card with nobody on it, and nobody was told
 * (test_seam_data_line.js, 10g). From this sending on, what the record says is what is changed after it: the copy that
 * goes now is what its change is measured from, still with no server stamp (0). A server that never had it takes it
 * whole whatever is named, as any new record; one that has it keeps what others have written since. */
function _sendAs(snap, rec, id) {
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const data = rec.data, was = snap.sent ? snap.sent.f : {};
  const plain = _namesOf(snap, data);
  const names = [...new Set(plain.concat(Object.keys(was)))].sort();
  const made = snap.baseAt === 0 && !snap.sent && !Object.keys(snap.base).length && !snap.hashed;
  const papers = _HOLDS_PAPERS[rec.store] && names.indexOf('docs') >= 0 ? _papersNamed(snap, data.docs) : null;
  let as = id, f = was, row = null;
  if (snap.sent && names.every((k) => has(was, k) && _samePrint(was[k].v, _printOf(data[k])))) as = snap.sent.last;
  else {
    f = {};
    names.forEach((k) => {
      const v = _printOf(data[k]), s = has(was, k) ? was[k] : null;
      f[k] = { a: s ? s.a : id, w: s && _samePrint(s.v, v) ? s.w : id, v: v };
    });
    if (papers) f.docs.p = papers;
    const over = Object.assign({}, snap.sent ? snap.sent.over : {});
    over[id[0]] = id[1];
    row = Object.assign(made ? _baseRow(rec.store, rec.id, Object.assign({}, data, { updatedAt: 0 })) : Object.assign({}, snap),
                        { sent: { last: id, over: over, f: made ? {} : f } });
  }
  const say = { id: as }, first = {}, back = {}, over = [];
  names.forEach((k) => {
    if (f[k].w[0] !== as[0] || f[k].w[1] !== as[1]) first[k] = f[k].w;
    if (plain.indexOf(k) < 0) back[k] = f[k].a;
  });
  const pages = snap.sent ? snap.sent.over : {};
  Object.keys(pages).forEach((p) => { if (p !== as[0]) over.push([p, pages[p]]); });
  if (Object.keys(first).length) say.was = first;
  if (Object.keys(back).length) say.back = back;
  if (over.length) say.over = over;
  const said = { base: snap.baseAt, touched: names, sending: say };
  if (papers) said.papers = papers;
  return { said: said, row: row };
}

/* WHICH SNAPSHOT A SAVE KEEPS: the copy a change still owed started from, and no other (D2, third revision).
 *
 * The pull wrote one beside every record of the stores it brought -- about 2,500 on a fleet-sized first sync, a
 * whole copy each now -- and none was needed: a save takes its snapshot from the record as it stands, and a record
 * still owed is re-based on the server's copy once the pull has put its change back (v2/sync.js). So the pull writes
 * none for a record nobody owes (bulkPutRaw, _rebase). Then a snapshot an earlier build left is a left-over the moment
 * the next pull moves its record on, and taken as the base of the next edit (first base wins) it misleads: bc79b27's,
 * R fields with no stamp, would have the push send neither `base` nor `touched` for nearly every first edit after the
 * upgrade; a whole one names every field anybody changed since as this device's change, and a server keeping the
 * fields named would put back this device's old value of each. So a save asks whether its record is owed (DB.owes,
 * handed over by v2/sync.js at start: its "to send" and refused lists, as this page and every other tab of this copy
 * wrote them), one nobody owes starts from the record as it stands whatever is held, and v2/sync.js has the left-overs
 * dropped at start and at each switch of copy (keepBases) rather than kept on the device for good.
 *
 * A save of the same record still on its way counts as owed: its key reaches the list only once it has landed, and
 * the second of two quick taps must not take the first one's change for the copy it started from. */
const _saving = new Map();       // "store|id" -> local saves of it not yet on v2/sync.js's list
const _savingAdd = (k, n) => { const v = (_saving.get(k) || 0) + n; if (v > 0) _saving.set(k, v); else _saving.delete(k); };
// true: a change to this record is owed; false: none is; null: nobody can say (no DB.owes), and the earlier rule holds.
function _owed(store, id) {
  if (_saving.has(baseKey(store, id))) return true;
  if (typeof DB.owes !== 'function') return null;
  try { const o = DB.owes(store, id); return o === true ? true : o === false ? false : null; } catch (e) { return null; }
}
// Whether a change of this record the server refused is no longer in the row, the server's copy written since (v2/sync.js).
function replaced(store, id, row) {
  try { return typeof DB.replaced === 'function' && !!DB.replaced(store, id, row.updatedAt); } catch (e) { return false; }
}
/* The snapshot a local save writes beside `prev`, the record as it stood before the save, or null to keep the one
 * `held`. A record nobody owes starts its change from `prev`, whatever is held. One owed keeps the snapshot it has:
 * first base wins. One owed with none -- a change an earlier build made with nothing kept, or one the server refused
 * record by record, whose snapshot went with it -- is measured from `prev` too, which already carries that change, so
 * this save's fields are named; its stamp is left off, and the push sends neither `base` nor `touched` (basesOf): the
 * earlier change is not among the fields, and a server keeping its own value of every field not named would drop it. */
function _snapFor(store, id, owed, held, prev) {
  if (owed !== false && held) return null;
  const row = _baseRow(store, id, prev);
  if (row && owed === true && prev) row.baseAt = null;
  return row;
}
// keepBases keeps a snapshot written this recently whoever owes it: a save in another tab of this copy lists its key a
// moment after its snapshot lands.
const KEEP_RECENT_MS = 60000;

/* THE CLOCK A LOCAL SAVE IS STAMPED WITH (server bug D3, 17 Dec 2026): the server's, as this device last measured it.
 *
 * updatedAt decides which copy wins, on the server and in every device's pull (v2/pullapply.js), and it was this
 * device's own clock. A PC whose clock runs fast -- a Windows 7 machine with a flat CMOS battery is the usual one --
 * stamped its saves hours ahead. The server clamps a stamp that far ahead before it stores it; the PC kept its own,
 * took every later edit by somebody else for older than its copy, and its next save put the old values back
 * (measured at 3 h fast: the owner's remark reverted). v2/sync.js knows how far this clock is from the server's
 * (clockOffset, read off every pull's serverTime) and hands its corrected clock to this file as DB.clock, the way it
 * hands it DB.onChange: this file loads first and reaches into sync.js for nothing. With no Sync, the device's own.
 *
 * And while that clock is known to be BEHIND, earlier than the server's own time at the last pull (DB.behind) -- the
 * phone's was put back since, or a PC with a flat battery started with a wrong one -- a save is stamped just after
 * `over`, the record it is made on. Every store but those that say what they changed (R_FIELDS) is judged by the stamp alone: a
 * part's new minimum, stamped hours before the copy it was typed on, was refused as older than a record nobody else had
 * touched, and so was every Retry (22 Dec). The same over a copy stamped no further ahead than the server lets a stamp
 * be (its MAX_FUTURE_SKEW_MS, v2/pullapply.js FUTURE_MS), whatever this clock is known to be: a phone set two minutes
 * on by its network stamped one save by that, was told the time by the next pull, and its second save of the part was
 * refused as older than its first. A copy stamped further ahead is no stamp of the server's, and not one to follow.
 *
 * A stock line is made on its part (putMany): what was taken after a shelf count this phone had heard of is stamped after
 * it, whatever its clock says. By the clock alone, three filters handed out on a PC that had started an hour slow with no
 * signal were from before the morning's count, the server took them for counted already, and the shelf said nine where
 * six lay (25 Dec). */
const AHEAD_MS = 5 * 60 * 1000;
const behind = () => typeof DB.behind === 'function' && !!DB.behind();
function clockNow() {
  const c = typeof DB.clock === 'function' ? Number(DB.clock()) : NaN;
  return isFinite(c) && c > 0 ? c : Date.now();
}
// `t`: the moment of the save, where several records of one save are to have the same one.
function stampNow(over, t) {
  if (!t) t = clockNow();
  return over && over.updatedAt >= t && (behind() || over.updatedAt <= t + AHEAD_MS) ? over.updatedAt + 1 : t;
}

const DB = {
  // A copy, deliberately NOT cleared here: a write that lands while load() is
  // awaiting its reads must stay dirty, or that write is the one that goes missing.
  // load() clears exactly the names it finished reading.
  dirtySnapshot() { const s = new Set(_dirtyStores); s.gen = new Map(_dirtyGen); return s; },
  clearDirty(names, snap) {
    (names || new Set(_dirtyStores)).forEach((n) => {
      if (snap && snap.gen && (_dirtyGen.get(n) || 0) !== (snap.gen.get(n) || 0)) return;   // marked again since
      _dirtyStores.delete(n);
    });
  },
  markDirty: _markDirty,
  async all(store) {
    const os = await tx(store);
    return new Promise((res, rej) => {
      const r = os.getAll();
      // Tombstones (_deleted) are kept on disk so the deletion can sync, but are
      // invisible to the app — callers see a clean, live-only list.
      r.onsuccess = () => res((r.result || []).filter((x) => x && !x._deleted));
      r.onerror = () => rej(r.error);
    });
  },
  async get(store, id) {
    const os = await tx(store);
    return new Promise((res, rej) => {
      const r = os.get(id);
      r.onsuccess = () => { const v = r.result; res(v && !v._deleted ? v : null); };
      r.onerror = () => rej(r.error);
    });
  },
  /* Which person's copy is open, and the switch to another one (v2/sync.js useCopy is the only caller). The open
   * connection is closed -- a transaction already running on it finishes where it started -- and every store is
   * dirty, because every store's rows are now different ones. */
  name() { return _dbName; },
  /* THE COPY CONTRACT this file keeps with v2/sync.js: a copy per person -- use, name, gen, rowsIn, copyRows,
   * dropRows, keepOnly, addMissing, putIn, quiet, deleteNamed, and onChange told where each save landed. sync.js takes
   * no per-person step unless this says exactly what it expects: a deploy reaches a device file by file, and an
   * older db.js cannot do its part. Bumped whenever that contract changes. */
  copyContract: 1,
  // Which switch the open copy is at: a write handed it (putRaw/bulkPutRaw/rebase's last argument) fails once it moves.
  gen() { return _dbGen; },
  use(name) {
    const n = String(name || DB_NAME);
    if (n === _dbName) return false;
    _dbGen++;
    const was = _db;
    _db = null;
    _dbName = n;
    if (was) { try { was.close(); } catch (e) { /* closing */ } }
    Object.keys(STORES).forEach(_markDirty);
    return true;
  },
  /* Local write: stamps updatedAt (stampNow) and notifies the sync engine (outbox).
   *
   * `own`: the name of a field that says when one thing on the record was changed, for a store that is judged whole by
   * its stamp (parts.levelAt, contract 4.4). It is given this save's own stamp when that one thing is all this device
   * still has to send of the record, and is put a moment behind it when an earlier change waits too, or may: the server
   * then takes the whole record, where of the first it takes that one thing and leaves the rest as it has it (_saveOver
   * says which it is). */
  async put(store, obj, own) {
    if (store === 'ledger') { await this.putMany([{ store, obj }]); return obj; }      // stamped after its part's copy
    obj.updatedAt = stampNow();
    /* The copy the write goes to is the one open now: if another person's copy is opened before the write reaches the
     * database, the write fails instead (tx), so it can never land in one copy and be listed on another's. */
    const gen = _dbGen;
    const into = _dbName;
    // By the store's OWN key path. This said obj.id, which is right for nearly
    // every store and silently wrong for the two that are not keyed that way:
    // a `meta` row (keyed by `key`) reported an id of undefined, so the garage
    // settings could never enter the outbox even once the store was synced.
    const id = obj[STORES[store] || 'id'];
    const snaps = !!R_FIELDS[store] && id != null, counted = snaps || store === 'parts';
    const owed = snaps || own ? _owed(store, id) : null;   // asked before anything is awaited: see _owed
    const again = own && owed === true && !_saving.has(baseKey(store, id));
    if (counted) _savingAdd(baseKey(store, id), 1);
    _begin(into);
    try {
      if (snaps) {
        if (behind()) obj.updatedAt = stampNow(await this._rawGet(store, id));
        await this._saveSnapped(store, id, obj, owed, gen);
      } else if (id == null) await this._write(store, obj, false, undefined, gen);
      else await this._saveOver(store, id, obj, own, owed === false, again, gen);
      if (typeof DB.onChange === 'function') DB.onChange(store, id, into);
      return obj;
    } finally { _end(into); if (counted) _savingAdd(baseKey(store, id), -1); }
  },
  /* Several records across several stores in ONE readwrite transaction.
   *
   *   entries: [{ store, obj }, ...]
   *
   * A return writes the pass, the piece and the card. Three put() calls are three
   * transactions, and a per-row cursor is an event-loop turn each; both shapes
   * shipped in this repo and both had to be undone. So: one transaction over the
   * stores named (plus outboxbase when one of them is an R store), every read the
   * rebase needs issued up front and every write issued together after, awaited
   * once at the transaction. Nothing here awaits between a request and the next.
   *
   * One outbox entry per RECORD (onChange takes a store and an id, so a record
   * that skipped it would never be pushed) and one DIRTY mark per STORE: load()
   * re-reads a dirty store whole, and marking per row or marking everything is the
   * 884ms-per-tap shape. Marks go on after the commit, so a load() that runs
   * mid-write cannot clear a mark for rows that had not landed yet.
   *
   * The base snapshot is taken as put() takes it (_snapFor): the row as it stood
   * before this write, kept only while the change it started is owed. The snapshot
   * held is read only for a record that may be owed.
   *
   * A stock line goes after the copy of its part this phone has (stampNow), a part saved with it after the same copy: the
   * two have one stamp, and no line of a new part is later than the part, which came with it in its count (server,
   * _in_first_count). */
  async putMany(entries) {
    const list = (entries || []).filter((e) => e && e.store && e.obj);
    if (!list.length) return;
    for (const e of list) if (!STORES[e.store]) throw new Error('putMany: no store ' + e.store);
    const names = [];
    list.forEach((e) => { if (names.indexOf(e.store) < 0) names.push(e.store); });
    const needsBase = names.some((n) => R_FIELDS[n]);
    const gen = _dbGen;
    const into = _dbName;
    const ids = list.map((e) => e.obj[STORES[e.store]]);
    const snaps = list.map((e, i) => !!R_FIELDS[e.store] && ids[i] != null);
    const owed = list.map((e, i) => (snaps[i] ? _owed(e.store, ids[i]) : null));   // before anything is awaited
    list.forEach((e, i) => { if (snaps[i]) _savingAdd(baseKey(e.store, ids[i]), 1); });
    _begin(into);
    try {
      const db = await openDB();
      if (gen !== _dbGen) throw copyMoved();
      const now = stampNow();
      list.forEach((e) => { e.obj.updatedAt = now; });
      if (behind()) for (let i = 0; i < list.length; i++) if (snaps[i]) list[i].obj.updatedAt = stampNow(await this._rawGet(list[i].store, ids[i]), now);
      const partOf = (e) => (e.store === 'ledger' && typeof e.obj.partId === 'string' ? e.obj.partId : null);
      const over = names.concat(needsBase ? BASE_STORE : [], names.indexOf('parts') < 0 && list.some(partOf) ? 'parts' : []);
      await new Promise((res, rej) => {
        const t = db.transaction(over, 'readwrite');
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('putMany aborted'));
        const writeAll = (prev, held) => {
          list.forEach((e, i) => {
            if (snaps[i]) {
              const row = _snapFor(e.store, ids[i], owed[i], held[i], prev[i]);
              if (row) t.objectStore(BASE_STORE).put(row);
            }
            t.objectStore(e.store).put(e.obj);
          });
        };
        const prev = [], held = [];
        let left = 0;
        const done = () => { if (--left === 0) writeAll(prev, held); };
        list.forEach((e, i) => {
          const id = ids[i];
          if (!snaps[i]) {                                   // judged by its stamp: put after the copy it is made on (stampNow)
            if (id == null) return;
            const after = (os, key) => {
              left++;
              const c = t.objectStore(os).get(key);
              c.onsuccess = () => { e.obj.updatedAt = Math.max(e.obj.updatedAt, stampNow(c.result, now)); done(); };
            };
            after(e.store, id);
            if (partOf(e) != null) after('parts', partOf(e));
            return;
          }
          left += owed[i] === false ? 1 : 2;
          const a = t.objectStore(e.store).get(id);
          a.onsuccess = () => { prev[i] = a.result; done(); };
          if (owed[i] === false) return;
          const b = t.objectStore(BASE_STORE).get(baseKey(e.store, id));
          b.onsuccess = () => { held[i] = b.result; done(); };
        });
        if (left === 0) writeAll(prev, held);
      });
      names.forEach(_markDirty);
      if (typeof DB.onChange === 'function') list.forEach((e, i) => DB.onChange(e.store, ids[i], into));
    } finally { _end(into); list.forEach((e, i) => { if (snaps[i]) _savingAdd(baseKey(e.store, ids[i]), -1); }); }
  },
  /* ONE RECORD CHANGED WHERE IT LIES: read and written in ONE readwrite transaction (round 3).
   *
   * A change made as a get and then a put lets another write land between the two, and that write is then written
   * over. Measured in the sync engine's photo swap (v2/sync.js flushPhotos, which did exactly that): a card closed
   * at the moment its photo's hosted link was being written lost the close, on the device itself. IndexedDB runs
   * readwrite transactions over one store one after another, so nothing can land between this read and this write.
   *
   * `fn(row)` changes the row it is handed and returns false to leave the record as it is: then nothing is written,
   * stamped or listed. A record that is not there, or deleted, is left alone. Otherwise exactly what put() does:
   * stamps updatedAt, takes the base snapshot by put()'s rule (_snapFor: the row as it stood before, kept only while
   * its change is owed), marks the store dirty and tells the outbox. Returns the row written, or null. */
  async patch(store, id, fn) {
    if (!STORES[store]) throw new Error('patch: no store ' + store);
    const gen = _dbGen;
    const into = _dbName;
    const withBase = !!R_FIELDS[store] && id != null;
    const owed = withBase ? _owed(store, id) : null;       // asked before anything is awaited: see _owed
    if (withBase) _savingAdd(baseKey(store, id), 1);
    _begin(into);
    try {
      const db = await openDB();
      if (gen !== _dbGen) throw copyMoved();
      let wrote = null;
      await new Promise((res, rej) => {
        const t = db.transaction(withBase ? [store, BASE_STORE] : [store], 'readwrite');
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
        t.onabort = () => rej(t.error || new Error('patch aborted'));
        const a = t.objectStore(store).get(id);
        // The snapshot held is read only for a record that may be owed: one nobody owes starts from the row.
        const b = withBase && owed !== false ? t.objectStore(BASE_STORE).get(baseKey(store, id)) : null;
        let left = b ? 2 : 1;
        const both = () => {
          if (--left) return;
          const row = a.result;
          if (!row || row._deleted) return;
          // Copied before fn runs: a field fn changes in place must not change the base along with it.
          const base = withBase ? _snapFor(store, id, owed, b ? b.result : null, row) : null;
          const before = base ? JSON.parse(JSON.stringify(base)) : null;
          if (fn(row) === false) return;
          row.updatedAt = stampNow(row);
          if (before) t.objectStore(BASE_STORE).put(before);
          t.objectStore(store).put(row);
          wrote = row;
        };
        a.onsuccess = both;
        if (b) b.onsuccess = both;
      });
      if (wrote) {
        _markDirty(store);
        if (typeof DB.onChange === 'function') DB.onChange(store, wrote[STORES[store] || 'id'], into);
      }
      return wrote;
    } finally { _end(into); if (withBase) _savingAdd(baseKey(store, id), -1); }
  },
  // Bulk insert/update in ONE transaction — for Excel/master imports (thousands
  // of rows). Stamps updatedAt and notifies onChange per record so they still sync.
  // `stamp: false` keeps each row's own updatedAt instead of marking it as
  // changed now. Bundled defaults must use it: stamping them "newest" is what
  // let seed data outrank the server and become impossible to correct.
  async bulkPut(store, arr, notify = true, stamp = true) {
    if (!arr || !arr.length) return 0;
    const gen = _dbGen;
    const into = _dbName;
    /* Local writes, so each row's base is the row as it stood before the import, by put()'s rule (_snapFor) -- read
     * once for the whole batch rather than once per row, for the reason the two bulk methods exist at all. Only when
     * the rows are listed to send: a seed load (notify=false) is never pushed, and a snapshot of it would be a
     * left-over from the start. */
    const ids = notify && R_FIELDS[store] ? arr.map((o) => o[STORES[store] || 'id']).filter((id) => id != null) : [];
    const owed = new Map(ids.map((id) => [id, _owed(store, id)]));   // before anything is awaited: see _owed
    ids.forEach((id) => _savingAdd(baseKey(store, id), 1));
    _begin(into);
    try {
      await this._rebaseMany(store, ids, owed, gen);
      _markDirty(store);
      const now = stampNow(), key = STORES[store] || 'id';
      const over = stamp && behind() ? await this.bulkRawGet(store, arr.map((o) => o[key])) : null;
      const os = await tx(store, 'readwrite', gen);
      await new Promise((res, rej) => {
        let i = 0;
        const next = () => { if (i >= arr.length) return; const o = arr[i]; o.updatedAt = over ? stampNow(over[o[key]]) : stamp ? now : (o.updatedAt || 1); const r = os.put(o); r.onsuccess = () => { i++; next(); }; r.onerror = () => rej(r.error); };
        os.transaction.oncomplete = () => { _markDirty(store); res(); };   // landed: see _dirtyGen
        os.transaction.onerror = () => rej(os.transaction.error);
        next();
      });
      // notify=false for bundled-seed loads: every device gets the data from the
      // bundle, so we must NOT re-broadcast thousands of rows into the sync outbox.
      if (notify && typeof DB.onChange === 'function') arr.forEach((o) => DB.onChange(store, o[STORES[store] || 'id'], into));
      return arr.length;
    } finally { _end(into); ids.forEach((id) => _savingAdd(baseKey(store, id), -1)); }
  },
  // Remote write: applies a record from the server AS-IS (keeps its updatedAt,
  // does NOT re-notify the outbox) so sync never echoes a change back.
  //
  // `baseFrom` is the copy the written record should be measured against from now
  // on: a stale re-apply writes the server's copy with this device's change back on
  // top, so the record it stores is NOT its own base -- the server's copy is.
  // Default: the record written is the new base, because it is what the server has.
  // Either way only for a record this device owes a change to (_rebase). `news`: what came with that copy of the sendings
  // of this change (_unheard).
  async putRaw(store, obj, baseFrom, gen, news) {
    await this._write(store, obj, true, baseFrom, gen, news);
    return obj;
  },
  /* The two below are putRaw and _rawGet done a page at a time, for sync's pull.
   *
   * pullPage() asked for each row on its own and then wrote it on its own: two
   * awaited IndexedDB transactions per record, 600 records to a page, 135 pages in
   * a fleet-sized first sync. Measured at 277ms per page against 54ms for the same
   * work in one transaction each way -- about 37 seconds of IndexedDB before any
   * data appears, on a fast machine, and minutes on the office PCs.
   *
   * Both issue every request up front and wait on the TRANSACTION rather than
   * chaining request to request, which is where the time actually went: a chained
   * get/put cannot overlap, and one transaction per record cannot either. */
  async bulkRawGet(store, ids) {
    if (!ids || !ids.length) return {};
    const os = await tx(store);
    return new Promise((res, rej) => {
      const out = {};
      let left = ids.length;
      os.transaction.onerror = () => rej(os.transaction.error);
      os.transaction.onabort = () => rej(os.transaction.error || new Error('bulkRawGet aborted'));
      ids.forEach((id) => {
        const r = os.get(id);
        r.onsuccess = () => { if (r.result) out[id] = r.result; if (--left === 0) res(out); };
        r.onerror = () => rej(r.error);
      });
    });
  },
  // Remote writes for one store in one transaction: keeps each row's own
  // updatedAt and does NOT notify onChange, exactly as putRaw does, so sync never
  // echoes the server's own records back at it as local edits.
  //
  // And no snapshots. A record this device owes a change to is re-based by
  // v2/sync.js after the page lands (DB.rebase, to the server's own copy); every
  // other one keeps none (_owed). This wrote one beside every row of the five
  // stores there were then: 2,511 after the owner's first sync of the fleet fixture (measured 19
  // Dec 2026), not one of them needed, and each the wrong base for its record's
  // next edit once the record had moved on.
  //
  // `was`, { "store|id": row }: the records as they stood when the page was decided. `owed`: asked once this write's
  // turn has come, says which records have a change waiting. Every save made before this write has landed by then, so
  // one saved since the page was decided is among them: when its row is not the one decided on it is left as it is, its
  // id is in the answer, and v2/sync.js decides it again.
  async bulkPutRaw(store, rows, gen, was, owed) {
    if (!rows || !rows.length) return [];
    _markDirty(store);
    const os = await tx(store, 'readwrite', gen);
    const late = [];
    await new Promise((res, rej) => {
      os.transaction.oncomplete = () => { _markDirty(store); res(); };   // landed: see _dirtyGen
      os.transaction.onerror = () => rej(os.transaction.error);
      os.transaction.onabort = () => rej(os.transaction.error || new Error('bulkPutRaw aborted'));
      // One bad row aborts the whole transaction, which is why the caller falls
      // back to writing that store a record at a time -- that path is where a
      // record that cannot be stored gets counted and the cursor held back.
      const write = (o) => { const r = os.put(o); r.onerror = () => rej(r.error); };
      if (!was || !owed) { rows.forEach(write); return; }
      const idOf = (o) => o[STORES[store] || 'id'];
      const look = (id, then) => {
        const g = os.get(id);
        g.onerror = () => rej(g.error);
        g.onsuccess = () => { try { then(g.result); } catch (e) { rej(e); try { os.transaction.abort(); } catch (er) { /* finishing */ } } };
      };
      look(idOf(rows[0]), () => {
        const waiting = owed();
        rows.forEach((o) => {
          const id = idOf(o), key = baseKey(store, id), stood = was[key];
          if (!waiting(key)) { write(o); return; }
          look(id, (row) => { if ((row && row.updatedAt) === (stood && stood.updatedAt)) write(o); else late.push(id); });
        });
      });
    });
    return late;
  },
  // A write of a store that keeps no snapshot, or a remote one (putRaw). A local save on one that does is _saveSnapped.
  async _write(store, obj, remote, baseFrom, gen, news) {
    if (remote) await this._rebase(store, obj[STORES[store] || 'id'], baseFrom || obj, gen, news);
    _markDirty(store);
    const os = await tx(store, 'readwrite', gen);
    return new Promise((res, rej) => {
      const r = os.put(obj);
      r.onsuccess = () => { _markDirty(store); res(obj); };   // landed: see _dirtyGen
      r.onerror = () => rej(r.error);
    });
  },
  /* A local save of one record on a store judged by its stamp (put), in ONE readwrite transaction with a look at the copy
   * it is made on, which the stamp goes after (stampNow).
   *
   * `own` (put): all this device still has to send is that one thing when nothing of the record is owed (`first`), and
   * also when what is owed (`again`) is an earlier save of the same thing: that left the two stamps equal. A level set
   * twice before the first had its answer went as a whole part, the count of this device's copy with it (22 Dec). Nor is
   * anything else left of a change the server refused once the server's own copy stands in its place (DB.replaced). */
  async _saveOver(store, id, obj, own, first, again, gen) {
    _markDirty(store);
    const os = await tx(store, 'readwrite', gen);
    await new Promise((res, rej) => {
      const a = os.get(id);
      a.onerror = () => rej(a.error);
      a.onsuccess = () => {
        const was = a.result;
        obj.updatedAt = stampNow(was);
        if (own) obj[own] = obj.updatedAt - (first || again && was && (was[own] === was.updatedAt || replaced(store, id, was)) ? 0 : 1);
        // A value IndexedDB will not store fails the save, and writes nothing.
        try {
          const r = os.put(obj);
          r.onsuccess = () => { _markDirty(store); res(); };   // landed: see _dirtyGen
          r.onerror = () => rej(r.error);
        } catch (e) { rej(e); }
      };
    });
  },
  /* Record the base, at the only places a row is ever written, so no caller has to
   * remember to declare what it touched -- the same reason the dirty marks live
   * there and not in the feature code.
   *
   * A LOCAL write keeps the row as it stood BEFORE the write, and only once while its
   * change is owed: a second edit made before the first has been pushed still measures
   * against the last state the server knew, which is what a re-apply has to put its
   * change on top of (_snapFor; _saveSnapped, patch, putMany, bulkPut). A REMOTE write
   * (putRaw: the pull a record at a time, or a stale re-apply) sets it to the copy the
   * server has -- for a record this device owes a change to. One it owes nothing keeps
   * no snapshot (_owed). */
  async _rebase(store, id, from, gen, news) {
    if (!R_FIELDS[store] || id == null || _owed(store, id) === false) return;
    await this.rebase(store, id, from, gen, news);
  },
  /* A local save of one record on a store that keeps snapshots (put, softDel), in ONE readwrite transaction with its
   * snapshot: the snapshot held is read only for a record that may be owed, the record as it stood only when a
   * snapshot is to be taken, and the writes go together after. This is what a tap waits on. A record nobody owes is a
   * read and two writes, one owed with its snapshot held a read and a write: one transaction either way, where this
   * was a read of the snapshot and a write of the record, each a transaction of its own, and two more of each when no
   * snapshot was held. */
  async _saveSnapped(store, id, obj, owed, gen) {
    const db = await openDB();
    if (gen !== _dbGen) throw copyMoved();
    _markDirty(store);
    await new Promise((res, rej) => {
      const t = db.transaction([store, BASE_STORE], 'readwrite');
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('the save was not written'));
      // A request that cannot even be made (a value IndexedDB will not store) fails the save, and writes nothing.
      const safely = (fn) => { try { fn(); } catch (e) { rej(e); try { t.abort(); } catch (er) { /* finishing */ } } };
      const write = (held) => safely(() => {
        if (owed !== false && held) { t.objectStore(store).put(obj); return; }   // first base wins
        const a = t.objectStore(store).get(id);
        a.onsuccess = () => safely(() => {
          const row = _snapFor(store, id, owed, held, a.result);
          if (row) t.objectStore(BASE_STORE).put(row);
          t.objectStore(store).put(obj);
        });
      });
      if (owed === false) { write(null); return; }
      const b = t.objectStore(BASE_STORE).get(baseKey(store, id));
      b.onsuccess = () => write(b.result);
    });
    _markDirty(store);                                       // landed: see _dirtyGen
  },
  // The local snapshots of a whole batch (bulkPut), by _snapFor's rule: one read of the prior rows, one of the
  // snapshots held, one write of the snapshots taken. `owed` maps each id to _owed's answer, asked before the batch
  // awaited anything.
  async _rebaseMany(store, ids, owed, gen) {
    if (!R_FIELDS[store]) return;
    const live = (ids || []).filter((id) => id != null);
    if (!live.length) return;
    const prev = await this.bulkRawGet(store, live);
    const held = await this.bulkRawGet(BASE_STORE, live.map((id) => baseKey(store, id)));
    const rows = [];
    for (const id of live) {
      const row = _snapFor(store, id, owed.has(id) ? owed.get(id) : null, held[baseKey(store, id)], prev[id]);
      if (row) rows.push(row);
    }
    await this._putBases(rows, gen);
  },
  // Written straight to its own store rather than through _write: the base is not
  // app data, so marking it dirty would make load() re-read it for nobody. The sendings of its change that have had no
  // answer stay on it, less those `news` accounts for (_unheard): read and written in one step.
  async _putBase(row, gen, news) {
    const os = await tx(BASE_STORE, 'readwrite', gen);
    return new Promise((res, rej) => {
      const g = os.get(row.key);
      g.onsuccess = () => {
        const sent = _unheard(g.result ? g.result.sent : undefined, news);
        // Moved on since the record went, by a pull of another tab's: that copy stays the base.
        if (g.result && news && Number.isInteger(news.base) && g.result.baseAt !== news.base) row = Object.assign({}, g.result, { sent: undefined });
        if (sent) row.sent = sent;
        const r = os.put(row);
        r.onsuccess = () => res(row);
        r.onerror = () => rej(r.error);
      };
      g.onerror = () => rej(g.error);
    });
  },
  /* A batch's snapshots in ONE transaction, landed before its rows are written. Each was a _putBase of its own,
   * awaited in turn, when a pull page wrote them: the slowest write a first sync made (the sweep's speed audit, 17 Dec
   * 2026: 1.1-1.3 ms a row against 0.08-0.12 ms in the other stores, 2.5-2.9 s of the owner's first sync at a 4x CPU
   * slowdown, for about 2,500 job cards, buses, crew, components and gate checks). A pull writes none now
   * (bulkPutRaw); an import is the batch left. */
  async _putBases(rows, gen) {
    if (!rows.length) return;
    const os = await tx(BASE_STORE, 'readwrite', gen);
    await new Promise((res, rej) => {
      os.transaction.oncomplete = () => res();
      os.transaction.onerror = () => rej(os.transaction.error);
      os.transaction.onabort = () => rej(os.transaction.error || new Error('the snapshots of a batch were not written'));
      rows.forEach((row) => os.put(row));
    });
  },
  /* The top-level fields of a pending change, measured against the snapshot above:
   * what this device altered and the server's copy therefore does not have. Every
   * field that differs, against this build's snapshot; the R fields, against an
   * earlier build's, which holds nothing else.
   *
   * [] means "cannot say" as well as "nothing" -- no snapshot recorded, or an
   * earlier build's too large to hold. Both are the same answer to sync: it must
   * not guess, so the refusal is surfaced with a reason and a Retry rather than
   * resolved silently. */
  async touched(store, id) {
    if (!R_FIELDS[store]) return [];
    const snap = await this._rawGet(BASE_STORE, baseKey(store, id));
    if (!snap) return [];
    return _namesFrom(store, snap, await this._rawGet(store, id));
  },
  /* touched() for a whole page's pending keys, in two reads instead of two per
   * record. PullApply.decidePage is pure and this is not, so the fields have to be
   * handed to it as data -- which is only affordable if the IO is once per store,
   * the same reason bulkRawGet exists. Returns { id: [field names] }.
   * `bases`, when given, is filled with { id: { field: value } }: what those fields
   * held when this device started its change, from the same read -- a field held as
   * a hash as that (sameBase compares it). The pull needs it to tell a field the
   * other device changed from one it carried forward untouched (round 3, returned a
   * fourth time). With it goes the stamp of that copy, as `updatedAt`, where the
   * snapshot is of a whole copy whose stamp is known; and, as `_sent`, what the
   * sendings with no answer said of a field: `a`, the first that named it; `w`, the
   * first that carried the value it has here, if one did; and `back`, whether that
   * is the base's (v2/pullapply.js stillOurs asks the arriving copy about them).
   * And for a bus or a crew member whose papers changed, `_papers`: which of them (_papersNamed). */
  async touchedMany(store, ids, bases) {
    const out = {};
    const live = (ids || []).filter((id) => id != null);
    if (!R_FIELDS[store] || !live.length) return out;
    const snaps = await this.bulkRawGet(BASE_STORE, live.map((id) => baseKey(store, id)));
    const rows = await this.bulkRawGet(store, live);
    for (const id of live) {
      const snap = snaps[baseKey(store, id)];
      const row = rows[id];
      if (!snap || snap.unbounded || !snap.base || !row) continue;   // cannot say: see touched()
      out[id] = _namesFrom(store, snap, row);
      if (!bases) continue;
      if (!snap.whole) { bases[id] = snap.base; continue; }
      const b = Object.assign({}, snap.base);
      for (const k of Object.keys(snap.hashed || {})) b[k] = new _Hashed(snap.hashed[k]);
      if (Number.isInteger(snap.baseAt)) b.updatedAt = snap.baseAt;
      if (snap.sent) {
        const plain = _namesOf(snap, row);
        b._sent = {};
        for (const k of Object.keys(snap.sent.f)) {
          const s = snap.sent.f[k];
          b._sent[k] = { a: s.a, w: _samePrint(s.v, _printOf(row[k])) ? s.w : null, back: plain.indexOf(k) < 0 };
        }
      }
      if (_HOLDS_PAPERS[store] && out[id].indexOf('docs') >= 0) {
        const papers = _papersNamed(snap, row.docs);
        if (papers) b._papers = papers;
      }
      bases[id] = b;
    }
    return out;
  },
  /* What each record of one push says beside itself, { "store|id": { base, touched, sending, papers } }, for `recs` ({ store,
   * id, data }, as they go out) sent by the page `page` as its number `no` (_sendAs), and each sending written down in
   * the snapshots before this resolves, in one transaction. Nothing for a record whose snapshot cannot say what it
   * started from (basesOf) or says a stamp past `latest`, one no copy the server holds can carry (v2/sync.js). */
  async sending(recs, page, no, latest, gen) {
    const list = (recs || []).filter((r) => r && R_FIELDS[r.store]);
    const out = {};
    if (!list.length) return out;
    const os = await tx(BASE_STORE, 'readwrite', gen);
    return new Promise((res, rej) => {
      os.transaction.oncomplete = () => res(out);
      os.transaction.onerror = () => rej(os.transaction.error);
      os.transaction.onabort = () => rej(os.transaction.error || new Error('the sending was not written down'));
      list.forEach((r) => {
        const g = os.get(baseKey(r.store, r.id));
        g.onsuccess = () => {
          const snap = g.result;
          if (!snap || !snap.whole || !snap.base || !Number.isInteger(snap.baseAt) || snap.baseAt < 0 || snap.baseAt > latest) return;
          const as = _sendAs(snap, r, [page, no]);
          if (as.row) os.put(as.row);
          out[baseKey(r.store, r.id)] = as.said;
        };
      });
    });
  },
  /* What each pending change of one push started from, for its keys ("store|id"), in one read: { key: { baseAt,
   * snap } }, the stamp of that copy and the snapshot itself. The push sends the stamp as `base` and, measured from
   * the snapshot against the record it sends (touchedFrom), `touched` (server bug D2; v2/sync.js sayWhatChanged). Only a
   * snapshot this build took, of the whole record, with a stamp, is in the answer: not a store that keeps none, no
   * snapshot, or an earlier build's, which held the R fields alone (with no stamp before that). touched() answers
   * their R fields; the push cannot, because a field left out of `touched` is one the server puts back to its own.
   * Not `at`, which an older v2/sync.js read as the stamp: one that meets this file during a deploy drops every entry
   * it cannot read as one (its five-minute check), and sends neither. */
  async basesOf(keys) {
    const want = (keys || []).filter((k) => typeof k === 'string' && R_FIELDS[k.slice(0, k.indexOf('|'))]);
    const snaps = await this.bulkRawGet(BASE_STORE, want);
    const out = {};
    for (const k of want) {
      const s = snaps[k];
      if (!s || !s.whole || !s.base || !Number.isInteger(s.baseAt) || s.baseAt < 0) continue;
      out[k] = { baseAt: s.baseAt, snap: s };
    }
    return out;
  },
  // touched(), for a record about to be sent, against a snapshot basesOf() has already read: no read of its own.
  touchedFrom(store, snap, row) {
    return R_FIELDS[store] ? _namesFrom(store, snap, row) : [];
  },
  /* Whether a value is still the one a change started from, for a field of touchedMany's `bases`: one held as a hash
   * by its hash and its length, any other as the same JSON, keys in any order, absent the same as null. */
  sameBase(base, v) {
    return base instanceof _Hashed ? _sameHashed(base, v) : _canon(base) === _canon(v);
  },
  // The R fields of each store that keeps a snapshot (v2/pullapply.js: the collisions a person is told about).
  rFields: R_FIELDS,
  // A value as a snapshot keeps it once it is over BASE_MAX_BYTES: its hash and length.
  hashOf(v) { const j = _canon(v); return { h: _hash53(j), n: j.length }; },
  /* Say explicitly what a record's base is.
   *
   * bulkPutRaw writes no snapshot, and a key this device still owes needs one: the
   * row written carries the local change back on top, a base taken from it would
   * report nothing as pending, and the next stale refusal would be unresolvable. The
   * server's copy is the base. (putRaw's third argument is the same thing for one
   * record; this is the bulk path, which has to re-base after the write.) */
  async rebase(store, id, from, gen, news) {
    const row = _baseRow(store, id, from);
    if (row) await this._putBase(row, gen, news);
  },
  /* A row whose change came to nothing takes the stamp the server has the record under (v2/sync.js asItStands), unless
   * it was saved again since it went, `was` being the stamp it went with. */
  async restamp(store, id, was, to, gen) {
    const os = await tx(store, 'readwrite', gen);
    return new Promise((res, rej) => {
      const g = os.get(id);
      g.onsuccess = () => {
        if (!g.result || g.result.updatedAt !== was) return res(false);
        const p = os.put(Object.assign({}, g.result, { updatedAt: to }));
        p.onsuccess = () => res(true);
        p.onerror = () => rej(p.error);
      };
      g.onerror = () => rej(g.error);
    });
  },
  // A key that is no longer pending has no base. Left behind, the next edit to
  // that record would be measured against a state two saves old, and a re-apply
  // would put back a value somebody had already corrected.
  async untouch(store, id) {
    if (!R_FIELDS[store]) return false;
    const os = await tx(BASE_STORE, 'readwrite');
    return new Promise((res, rej) => {
      const r = os.delete(baseKey(store, id));
      r.onsuccess = () => res(true);
      r.onerror = () => rej(r.error);
    });
  },
  /* Every snapshot no change owes, dropped: v2/sync.js asks once at start and at each switch of copy. An earlier
   * build wrote one for every record a pull wrote, and each is a left-over now (_owed). Kept: each key `keep()` names
   * (what this copy still owes, asked when the snapshots have been read, in the transaction that drops the rest), a
   * save of this page still on its way to that list, and a snapshot written in the last minute (KEEP_RECENT_MS). One
   * read of the store, and writes only when something goes: a delete of each, or -- when most go, which is the first
   * start after an earlier build -- one clear and the kept ones written back. Resolves to how many went. */
  async keepBases(keep, gen) {
    const os = await tx(BASE_STORE, 'readwrite', gen);
    return new Promise((res, rej) => {
      const gone = [];
      const r = os.getAll();
      r.onsuccess = () => {
        let owed = null;
        try { owed = keep(); } catch (e) { owed = null; }
        if (!owed || typeof owed.has !== 'function') return;        // nobody can say what is owed: nothing goes
        const recent = Date.now() - KEEP_RECENT_MS;
        const kept = [];
        for (const b of r.result || []) {
          if (!b || b.key == null) continue;
          if (owed.has(b.key) || _saving.has(b.key) || (typeof b.at === 'number' && b.at >= recent)) kept.push(b);
          else gone.push(b.key);
        }
        if (!gone.length) return;
        if (gone.length <= kept.length) { gone.forEach((k) => os.delete(k)); return; }
        os.clear();
        kept.forEach((b) => os.put(b));
      };
      r.onerror = () => rej(r.error);
      os.transaction.oncomplete = () => res(gone.length);
      os.transaction.onerror = () => rej(os.transaction.error);
      os.transaction.onabort = () => rej(os.transaction.error || new Error('the left-over snapshots were not dropped'));
    });
  },
  async del(store, id) {
    // A hard delete leaves nothing pending, so nothing to measure. (softDel is a
    // local write of a tombstone and keeps its snapshot like any other edit.)
    await this.untouch(store, id);
    _markDirty(store);
    const os = await tx(store, 'readwrite');
    return new Promise((res, rej) => {
      const r = os.delete(id);
      r.onsuccess = () => { _markDirty(store); res(true); };   // landed: see _dirtyGen
      r.onerror = () => rej(r.error);
    });
  },
  // Sync-safe delete (tombstone). Instead of dropping the row locally and hoping
  // the server forgets it too, we stamp a tombstone {_deleted:true, updatedAt}
  // and DIRTY it so the outbox pushes the deletion to every device. The tombstone
  // is filtered out of all()/get() so the UI treats it as gone. Use this anywhere
  // a delete must propagate (wrong bill, cancelled report, etc.). `by`, for a screen that says who removed a record: the
  // server writes `_by` on every write, but a device is not sent its own write back.
  async softDel(store, id, by) {
    const gen = _dbGen;
    const into = _dbName;
    const snaps = !!R_FIELDS[store] && id != null;
    const owed = snaps ? _owed(store, id) : null;          // asked before anything is awaited: see _owed
    if (snaps) _savingAdd(baseKey(store, id), 1);
    _begin(into);
    try {
      const cur = await this._rawGet(store, id);
      const obj = Object.assign({}, cur || { id }, { id, _deleted: true, updatedAt: stampNow(cur) }, by ? { _by: by } : null);
      if (snaps) await this._saveSnapped(store, id, obj, owed, gen);
      else await this._write(store, obj, false, undefined, gen);
      if (typeof DB.onChange === 'function') DB.onChange(store, id, into);
      return obj;
    } finally { _end(into); if (snaps) _savingAdd(baseKey(store, id), -1); }
  },
  /* Drop a history store's rows older than `cutoff`, in ONE transaction.
   *
   * pruneOldHistory() read the whole store, then awaited del() once per expired
   * row -- and del() opens a transaction of its own, so the cost was one
   * transaction per row, paid while somebody watched a progress screen. Measured
   * on a fleet-sized device: 8,000 expired GPS events took 3,567ms on a fast Mac,
   * and the office machines are Core 2 Duos. It is the owner's and supervisor's
   * logins that pay it, because gpsevents is the only history store of that size
   * and they are the only two roles sent it.
   *
   * One getAll, then the deletes issued together on the same store and awaited
   * once, at the transaction. Written as a per-row cursor first, which is the
   * obvious shape and the wrong one: a cursor costs an event-loop turn per row,
   * so walking 40,000 rows to delete none of them took 1,504ms against the old
   * code's 416ms. The read is not the expensive part -- the transactions were.
   *
   * readWRITE for the read too, so the scan and the deletes are one transaction:
   * nothing can rewrite a row in between and have it deleted on the strength of
   * the timestamp it used to have. The old read-then-delete had that race; it
   * cost nothing in practice because the server trims this history at 30 days and
   * never re-sends it, but one transaction removes the question.
   *
   * Nothing here needs the row's key path for anything but the delete, which is
   * also how the old code's `challans` special case disappears -- that store is
   * not in LOCAL_HISTORY_DAYS, so that branch never ran.
   *
   * `at` is read the same three ways the caller read it, because the history
   * stores disagree on the field: gpsevents and triplog carry `at`, usage carries
   * `lastAt`, the rest fall back to updatedAt. A row with NO timestamp is kept --
   * a missing date is not an old date, and dropping those would silently delete
   * any row written before its store grew a date field.
   *
   * Tombstones are pruned along with everything else, which is what the old code
   * did too (it read _rawAll): a deletion old enough to fall outside the window
   * has long since been pushed to the server.
   *
   * Dirty is marked only on completion, and only if something actually went: the
   * store genuinely changed at that point, and a prune that dropped nothing must
   * not make load() re-read the largest store in the app for no reason. */
  async pruneBefore(store, cutoff) {
    const key = STORES[store] || 'id';
    const os = await tx(store, 'readwrite');
    return new Promise((res, rej) => {
      let dropped = 0;
      const r = os.getAll();
      r.onsuccess = () => {
        for (const v of r.result || []) {
          const at = Number((v && (v.at || v.lastAt || v.updatedAt)) || 0);
          if (!at || at >= cutoff) continue;
          const k = v[key];
          if (k == null) continue;
          os.delete(k); dropped++;        // queued on this transaction, not awaited
        }
      };
      r.onerror = () => rej(r.error);
      os.transaction.oncomplete = () => { if (dropped) _markDirty(store); res(dropped); };
      os.transaction.onerror = () => rej(os.transaction.error);
    });
  },
  // Raw get that DOES return tombstones (sync internals only).
  // Every row INCLUDING tombstones. `all()` hides deleted records, which is right
  // for the app but wrong for anything deciding whether a record is already known
  // — a deleted record is known, and must not be re-created.
  async _rawAll(store) {
    const os = await tx(store);
    return new Promise((res, rej) => {
      const r = os.getAll();
      r.onsuccess = () => res(r.result || []);
      r.onerror = () => rej(r.error);
    });
  },
  async _rawGet(store, id) {
    const os = await tx(store);
    return new Promise((res, rej) => {
      const r = os.get(id);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => rej(r.error);
    });
  },
  /* ---- the copies on this device that are not (or not only) the open one ------------------------------------------
   * v2/sync.js moves a device from the one shared copy to a copy per person, clears a copy at sign-out when the owner
   * chooses that, and removes the oldest copies past the cap. Each of these names the database it works on; one that
   * is not the open copy is reached on a connection of its own, closed after. Rows are written AS THEY ARE: no
   * stamp, no outbox -- these are moves of what is already on the device, not edits. */

  // Every row of one store of the database `name`, deleted ones included.
  async rowsIn(name, store) {
    return withNamed(name, (db) => txDone(db, [store], 'readonly', (t) => {
      const box = { rows: [] };
      const r = t.objectStore(store).getAll();
      r.onsuccess = () => { box.rows = r.result || []; };
      return box;
    })).then((box) => box.rows);
  },
  /* The rows of these keys (`store|id`), deleted ones included, and their base rows, from database `from` into
   * database `to`. Returns how many records were found and copied. */
  async copyRows(from, to, keys) {
    const want = {};
    (keys || []).forEach((k) => {
      const i = String(k).indexOf('|');
      const st = i > 0 ? k.slice(0, i) : '';
      if (STORES[st] && st !== BASE_STORE) (want[st] = want[st] || []).push(k.slice(i + 1));
    });
    const names = Object.keys(want);
    if (!names.length) return 0;
    const got = await withNamed(from, (db) => txDone(db, names.concat(BASE_STORE), 'readonly', (t) => {
      const box = { rows: [], bases: [] };
      names.forEach((st) => want[st].forEach((id) => {
        const a = t.objectStore(st).get(id);
        a.onsuccess = () => { if (a.result) box.rows.push({ st, row: a.result }); };
        const b = t.objectStore(BASE_STORE).get(baseKey(st, id));
        b.onsuccess = () => { if (b.result) box.bases.push(b.result); };
      }));
      return box;
    }));
    if (!got.rows.length) return 0;
    await withNamed(to, (db) => txDone(db, names.concat(BASE_STORE), 'readwrite', (t) => {
      got.rows.forEach((x) => t.objectStore(x.st).put(x.row));
      got.bases.forEach((b) => t.objectStore(BASE_STORE).put(b));
    }));
    if (to === _dbName) names.forEach(_markDirty);
    return got.rows.length;
  },
  // These rows (`store|id`) and their base rows go from the database `name`.
  async dropRows(name, keys) {
    const byStore = {};
    (keys || []).forEach((k) => {
      const i = String(k).indexOf('|');
      const st = i > 0 ? k.slice(0, i) : '';
      if (STORES[st] && st !== BASE_STORE) (byStore[st] = byStore[st] || []).push(k.slice(i + 1));
    });
    const names = Object.keys(byStore);
    if (!names.length) return 0;
    await withNamed(name, (db) => txDone(db, names.concat(BASE_STORE), 'readwrite', (t) => {
      names.forEach((st) => byStore[st].forEach((id) => {
        t.objectStore(st).delete(id);
        t.objectStore(BASE_STORE).delete(baseKey(st, id));
      }));
    }));
    if (name === _dbName) names.forEach(_markDirty);
    return names.length;
  },
  /* Every row of the database `name` goes, except the stores named in `keepStores` and the rows of `keepKeys`
   * (`store|id`): one transaction, so it is all or nothing. A copy cleared at sign-out keeps the sign-in names and
   * its person's unsent work this way. Returns how many rows went. */
  async keepOnly(name, keepStores, keepKeys) {
    const keep = new Set(keepKeys || []);
    const names = Object.keys(STORES).filter((n) => (keepStores || []).indexOf(n) < 0);
    const box = await withNamed(name, (db) => txDone(db, names, 'readwrite', (t) => {
      const out = { dropped: 0 };
      names.forEach((st) => {
        const os = t.objectStore(st);
        const r = os.getAll();
        r.onsuccess = () => {
          for (const v of r.result || []) {
            const k = v && v[STORES[st]];
            if (k == null || keep.has(st + '|' + k)) continue;
            os.delete(k); out.dropped++;
          }
        };
      });
      return out;
    }));
    if (name === _dbName) names.forEach(_markDirty);
    return box.dropped;
  },
  /* These rows, into the OPEN copy, each only where that key holds nothing yet -- read and written in one
   * transaction, so a pull landing at the same moment is never written over. As they are: no stamp, no outbox. The
   * sign-in names a new person's copy starts with (v2/cache.js) go in this way. */
  async addMissing(store, rows) {
    const list = (rows || []).filter((r) => r && r[STORES[store] || 'id'] != null);
    if (!list.length || !STORES[store]) return 0;
    const db = await openDB();
    const box = await txDone(db, [store], 'readwrite', (t) => {
      const out = { added: 0 };
      const os = t.objectStore(store);
      list.forEach((r) => {
        const g = os.get(r[STORES[store] || 'id']);
        g.onsuccess = () => { if (!g.result) { os.put(r); out.added++; } };
      });
      return out;
    });
    if (box.added) _markDirty(store);
    return box.added;
  },
  /* True once no save is on its way into the database `name` (see _begin); false if one still is after `ms`. Never
   * waits longer: a copy whose saves have not all landed is simply not removed this time. */
  quiet(name, ms) {
    if (!_inflight[name]) return Promise.resolve(true);
    return new Promise((res) => {
      (_quietWait[name] = _quietWait[name] || []).push(res);
      setTimeout(() => res(false), ms || 5000);
    });
  },
  /* Rows into the database `name`, store by store (`{ users: [...], meta: [...] }`), in one transaction -- creating
   * the database if it is new. As they are: no stamp, no outbox. What a copy removed at sign-out leaves behind for the
   * sign-in screen (v2/sync.js removeCopy) goes in this way. */
  async putIn(name, byStore) {
    const names = Object.keys(byStore || {}).filter((st) => STORES[st] && Array.isArray(byStore[st]));
    await withNamed(name, (db) => txDone(db, names.length ? names : ['users'], 'readwrite', (t) => {
      names.forEach((st) => byStore[st].forEach((r) => { if (r && r[STORES[st]] != null) t.objectStore(st).put(r); }));
    }));
    if (name === _dbName) names.forEach(_markDirty);
    return names.length;
  },
  /* The database `name` goes, whole. False when it could not: another tab still has it open (the delete then waits
   * for that tab, and is tried again next time), or the browser refused. Never the open copy. */
  deleteNamed(name) {
    /* Only ever one of THIS app's copies: the first database or one named after it. The old app's database
     * (`garage-saathi`, the hold) or anything else on the origin is refused here, whatever a record of copies says. */
    const n = String(name || '');
    if (!n || n === _dbName || (n !== DB_NAME && n.indexOf(DB_NAME + ':') !== 0)) return Promise.resolve(false);
    name = n;
    return new Promise((res) => {
      let req;
      try { req = indexedDB.deleteDatabase(name); } catch (e) { res(false); return; }
      req.onsuccess = () => res(true);
      req.onerror = () => res(false);
      req.onblocked = () => res(false);
    });
  },
  // Wipe every store — used by "Start fresh" to clear demo data so a real
  // garage can begin empty. Caller is responsible for re-seeding/reloading.
  async clearAll() {
    const db = await openDB();
    const names = Object.keys(STORES);
    // Everything changed, so everything is dirty. A restore that left the dirty set
    // empty would reload nothing and leave the old data on screen.
    names.forEach(_markDirty);
    await new Promise((res, rej) => {
      const t = db.transaction(names, 'readwrite');
      t.oncomplete = () => res(true);
      t.onerror = () => rej(t.error);
      for (const n of names) t.objectStore(n).clear();
    });
  },
};

// Small id helper. Crypto-based so two offline devices won't collide.
function uid(prefix = '') {
  const rnd = crypto.getRandomValues(new Uint32Array(2));
  return prefix + rnd[0].toString(36) + rnd[1].toString(36);
}

/* ----------------------------- Seed data ----------------------------------
 * A realistic slice of a Jaipur garage so the owner can click through every
 * flow on first open. Runs only once (guarded by a meta flag).
 */
// demo=true seeds the full demo dataset (local/dev). On production (demo=false)
// we seed ONLY the staff roster (so the login screen has names) + a default
// garage config — never demo buses/jobs/drivers. Stops test data on real devices.

/* NOTHING IN V2 CALLS THIS, AND NOTHING SHOULD. It is v1's, carried over with
 * the rest of this file, and it is not v2's answer to an empty login screen —
 * it is the trap beside that answer. Three reasons, and the first is the one
 * that gets noticed last:
 *
 *  1. It writes with `DB.put`, which stamps `updatedAt` NOW and notifies the
 *    outbox. So the bundled roster outranks the server and is then pushed to
 *    it: exactly the defect `bulkPut`'s `stamp: false` comment above was
 *    written about, on the one store that decides who can sign in.
 *  2. Every name on it is fictional. On a real phone it replaces an honest dead
 *    end with eight doors that none of the hundred people can open, because the
 *    server has never heard of any of them and there is no device PIN behind
 *    them either. A sentence somebody can act on beats a login that refuses.
 *  3. It writes a `meta.garage` row with a placeholder geofence and a
 *    hard-coded business name, which is the row `v2/login.js` draws the name at
 *    the top of the login from.
 *
 * What an empty login screen on a never-synced device needs is the untokened
 * roster: `v2/sync.js`'s `roster()`, asked by `v2/login.js`'s `askRoster()`.
 * `test_v2_login.js` section 9 holds the check that keeps this uncalled — a
 * grep for a CALL, with comments stripped, so this paragraph does not trip it. */
async function seedIfEmpty(demo) {
  const seeded = await DB.get('meta', 'seeded');
  if (seeded) return;

  const now = Date.now();
  const day = 86400000;

  // No PINs here — credentials are validated server-side (hashed) and cached
  // per-device by app.js (seedCreds). The synced roster carries name/role only.
  const users = [
    { id: 'u-owner', name: 'Bhuwan (Owner)', role: 'owner' },
    { id: 'u-sup',   name: 'Vajid (Supervisor)', role: 'supervisor' },
    { id: 'u-store', name: 'Suresh (Store)', role: 'store' },
    { id: 'u-m1',    name: 'Mukesh', role: 'mechanic' },
    { id: 'u-m2',    name: 'Imran',  role: 'mechanic' },
    { id: 'u-m3',    name: 'Vijay',  role: 'mechanic' },
    { id: 'u-d1',    name: 'Ramlal (Driver)', role: 'driver' },
  ];

  const buses = [
    { id: 'b1', regNo: 'RJ14 PA 1023', company: 'Pink City Travels', model: 'Tata Starbus', chassis: 'MAT4470', engine: 'ENG88231', odometer: 184320,
      serviceIntervalKm: 10000, lastServiceOdo: 178000, usesDef: true,
      docs: [
        { type: 'Insurance', number: 'INS-9921', expiry: now + 40*day },
        { type: 'Fitness',   number: 'FIT-3320', expiry: now + 9*day },
        { type: 'Permit',    number: 'PMT-1180', expiry: now + 120*day },
        { type: 'PUC',       number: 'PUC-7741', expiry: now - 2*day },
      ], photos: [] },
    { id: 'b2', regNo: 'RJ14 PB 4567', company: 'Rajasthan Roadlinks', model: 'Ashok Leyland Viking', chassis: 'ALV2231', engine: 'ENG44120', odometer: 251000,
      serviceIntervalKm: 10000, lastServiceOdo: 242000,
      docs: [
        { type: 'Insurance', number: 'INS-7740', expiry: now + 200*day },
        { type: 'Fitness',   number: 'FIT-9981', expiry: now + 60*day },
        { type: 'PUC',       number: 'PUC-2210', expiry: now + 25*day },
      ], photos: [] },
    { id: 'b3', regNo: 'RJ45 CC 8890', company: 'Pink City Travels', model: 'Eicher Skyline', chassis: 'EIC5567', engine: 'ENG10093', odometer: 98700,
      serviceIntervalKm: 10000, lastServiceOdo: 88000,
      docs: [
        { type: 'Insurance', number: 'INS-3312', expiry: now + 5*day },
        { type: 'Fitness',   number: 'FIT-1102', expiry: now + 320*day },
      ], photos: [] },
  ];

  const parts = [
    { id: 'p1', name: 'Brake Pad Set (front)', partNo: 'BP-FR-22', category: 'Brakes', qty: 12, unit: 'set', reorderLevel: 4, unitCost: 1800 },
    { id: 'p2', name: 'Engine Oil 15W-40 (1L)', partNo: 'OIL-1540', category: 'Lubricants', qty: 60, unit: 'L', reorderLevel: 20, unitCost: 320 },
    { id: 'p3', name: 'Oil Filter', partNo: 'FLT-OIL-9', category: 'Filters', qty: 3, unit: 'pc', reorderLevel: 6, unitCost: 410 },
    { id: 'p4', name: 'Air Filter', partNo: 'FLT-AIR-3', category: 'Filters', qty: 9, unit: 'pc', reorderLevel: 4, unitCost: 650 },
    { id: 'p5', name: 'Clutch Plate', partNo: 'CLT-PL-7', category: 'Transmission', qty: 5, unit: 'pc', reorderLevel: 2, unitCost: 5200 },
    { id: 'p6', name: 'Wiper Blade', partNo: 'WPR-21', category: 'Body', qty: 18, unit: 'pc', reorderLevel: 6, unitCost: 240 },
    { id: 'p7', name: 'Tyre 10.00-20', partNo: 'TYR-1020', category: 'Tyres', qty: 2, unit: 'pc', reorderLevel: 4, unitCost: 21500 },
  ];

  const jobcards = [
    { id: 'j1', busId: 'b1', problem: 'Front brakes weak, noise while stopping', priority: 'high',
      status: 'verified', reportedBy: 'u-sup', assignedTo: 'u-m1',
      beforePhotos: [], afterPhotos: [], partsUsed: [{ partId: 'p1', qty: 1, cost: 1800 }],
      labourHours: 2.5, notes: 'Replaced front pad set, cleaned caliper.',
      externalVendor: '', externalCost: 0,
      createdAt: now - 6*day, closedAt: now - 5*day, verifiedBy: 'u-sup', verifiedAt: now - 5*day },
    { id: 'j2', busId: 'b2', problem: 'Engine service due (10000 km)', priority: 'medium',
      status: 'in-progress', reportedBy: 'u-sup', assignedTo: 'u-m2',
      beforePhotos: [], afterPhotos: [], partsUsed: [{ partId: 'p2', qty: 12, cost: 3840 }, { partId: 'p3', qty: 1, cost: 410 }],
      labourHours: 0, notes: '', externalVendor: '', externalCost: 0,
      createdAt: now - 1*day, closedAt: null, verifiedBy: null },
    { id: 'j3', busId: 'b3', problem: 'AC not cooling — sent to outside AC specialist', priority: 'medium',
      status: 'open', reportedBy: 'u-sup', assignedTo: 'u-m3',
      beforePhotos: [], afterPhotos: [], partsUsed: [],
      labourHours: 0, notes: 'Quoted by CoolAir Jaipur', externalVendor: 'CoolAir Jaipur', externalCost: 4500,
      createdAt: now - 3600000, closedAt: null, verifiedBy: null },
  ];

  const ledger = [
    { id: uid('l-'), partId: 'p1', type: 'out', qty: 1, jobId: 'j1', reason: 'Issued to job', by: 'u-store', at: now - 5*day },
    { id: uid('l-'), partId: 'p2', type: 'out', qty: 12, jobId: 'j2', reason: 'Issued to job', by: 'u-store', at: now - 1*day },
    { id: uid('l-'), partId: 'p3', type: 'out', qty: 1, jobId: 'j2', reason: 'Issued to job', by: 'u-store', at: now - 1*day },
  ];

  const attendance = [
    { id: uid('a-'), userId: 'u-m1', type: 'in', at: now - 5*3600000, lat: 26.9124, lng: 75.7873, selfie: '', late: false },
    { id: uid('a-'), userId: 'u-m2', type: 'in', at: now - 4.2*3600000, lat: 26.9124, lng: 75.7873, selfie: '', late: true },
  ];

  const purchases = [
    { id: uid('pur-'), supplier: 'Jaipur Auto Spares', billPhoto: '', amount: 28400, items: 'Brake pads x10, Oil filters x6', paymentStatus: 'pending', at: now - 8*day },
  ];

  // Vendor registry — suppliers we buy from / send work to. `email` is the address
  // they send invoices from, so emailed bills can be mapped back to the vendor.
  const vendors = [
    { id: 'v-jas',  name: 'Jaipur Auto Spares',      category: 'Parts',        phone: '98290 40001', email: 'billing@jaipurautospares.in', gstin: '08ABCDE1234F1Z5', notes: '', createdAt: now - 300*day },
    { id: 'v-tyre', name: 'Jaipur Tyre Remould',     category: 'Tyre remould', phone: '98290 40002', email: 'jaipurtyre@gmail.com',         gstin: '', notes: 'Remould turnaround ~5 days', createdAt: now - 260*day },
    { id: 'v-elec', name: 'Sharma Auto Electricals', category: 'Electricals',  phone: '98290 40003', email: 'sharma.autoele@gmail.com',      gstin: '', notes: 'Alternator/starter rewind', createdAt: now - 220*day },
    { id: 'v-def',  name: 'BluDEF Distributors',     category: 'AdBlue/DEF',   phone: '98290 40004', email: 'sales@bludef.in',             gstin: '08XYZAB6789K1Z2', notes: '', createdAt: now - 120*day },
  ];

  // Drivers, each fixed to a bus (so reports & wear map to the same vehicle).
  const drivers = [
    { id: 'd1', name: 'Ramlal', phone: '98290 11111', license: 'RJ-DL-2210', busId: 'b1', userId: 'u-d1', tripsLogged: 142, joinedAt: now - 400*day, photo: '' },
    { id: 'd2', name: 'Shyam Lal', phone: '98290 22222', license: 'RJ-DL-3398', busId: 'b2', userId: null, tripsLogged: 96, joinedAt: now - 230*day, photo: '' },
    { id: 'd3', name: 'Geeta Devi', phone: '98290 33333', license: 'RJ-DL-7741', busId: 'b3', userId: null, tripsLogged: 61, joinedAt: now - 120*day, photo: '' },
  ];

  // Performance data points (penalty applied by type in app.js). Stable ids so
  // the boot migration in app.js can't create duplicates across devices.
  const incidents = [
    { id: 'inc-1', driverId: 'd1', busId: 'b1', type: 'scratch', note: 'Left rear panel scratch, parking', photo: '', cost: 0, at: now - 12*day, by: 'u-sup' },
    { id: 'inc-2', driverId: 'd2', busId: 'b2', type: 'dent', note: 'Front bumper dent', photo: '', cost: 2500, at: now - 20*day, by: 'u-sup' },
    { id: 'inc-3', driverId: 'd2', busId: 'b2', type: 'harsh-brake', note: 'Repeated harsh braking flagged', photo: '', cost: 0, at: now - 6*day, by: 'u-sup' },
    { id: 'inc-4', driverId: 'd3', busId: 'b3', type: 'accident', note: 'Minor side collision, gate pillar', photo: '', cost: 9000, at: now - 30*day, by: 'u-sup' },
    { id: 'inc-5', driverId: 'd3', busId: 'b3', type: 'scratch', note: 'Door scratch', photo: '', cost: 0, at: now - 4*day, by: 'u-sup' },
  ];

  // Trip-end problem reports from drivers → feed the maintenance team.
  const driverreports = [
    { id: 'dr-1', driverId: 'd1', busId: 'b1', category: 'Brakes', problem: 'Brakes feel weak at high speed, slight noise', at: now - 6*day, status: 'addressed', jobId: 'j1', resolvedAt: now - 5*day },
    { id: 'dr-2', driverId: 'd3', busId: 'b3', category: 'AC', problem: 'AC not cooling and a rattling noise from the rear', at: now - 2*day, status: 'open', jobId: null, resolvedAt: null },
    { id: 'dr-3', driverId: 'd2', busId: 'b2', category: 'Engine', problem: 'Engine feels low on power on inclines', at: now - 1*day, status: 'open', jobId: null, resolvedAt: null },
  ];

  // Rotable/refurbishable components — durable units tracked per-piece with life
  // + send-out-for-repair (remould / rewind) history. Tyres carry a life in km;
  // an alternator sitting at an outside vendor for repair shows the send-out flow.
  const components = [
    { id: 'c-t1', kind: 'tyre', label: 'Tyre FR', serial: 'MRF-9921', busId: 'b1', position: 'FR', state: 'in-service',
      installedAt: now - 120*day, installedOdo: 150000, lifeKm: 60000, maxRefurb: 2, refurbCount: 0, cost: 21500,
      history: [{ type: 'install', at: now - 120*day, odo: 150000, busId: 'b1', position: 'FR', note: 'New tyre fitted' }] },
    { id: 'c-t2', kind: 'tyre', label: 'Tyre FL', serial: 'MRF-9922', busId: 'b1', position: 'FL', state: 'in-service',
      installedAt: now - 20*day, installedOdo: 179000, lifeKm: 45000, maxRefurb: 2, refurbCount: 1, cost: 21500,
      history: [
        { type: 'install', at: now - 300*day, odo: 120000, busId: 'b1', position: 'FL', note: 'New tyre fitted' },
        { type: 'send-out', at: now - 26*day, odo: 178000, vendor: 'Jaipur Tyre Remould', note: 'Tread worn — sent for remould' },
        { type: 'return', at: now - 20*day, odo: 179000, vendor: 'Jaipur Tyre Remould', cost: 4200, note: 'Remoulded, refitted' }] },
    { id: 'c-t3', kind: 'tyre', label: 'Tyre (spare)', serial: 'CEAT-3310', busId: null, position: '', state: 'refurbished',
      installedAt: null, installedOdo: 0, lifeKm: 45000, maxRefurb: 2, refurbCount: 1, cost: 20000,
      history: [{ type: 'return', at: now - 8*day, vendor: 'Jaipur Tyre Remould', cost: 4000, note: 'Remoulded — ready as spare' }] },
    { id: 'c-a1', kind: 'alternator', label: 'Alternator', serial: 'ALT-77120', busId: 'b1', position: '', state: 'sent-out',
      installedAt: now - 200*day, installedOdo: 130000, lifeKm: 0, maxRefurb: 5, refurbCount: 1, cost: 8500,
      history: [
        { type: 'install', at: now - 200*day, odo: 130000, busId: 'b1', note: 'Fitted' },
        { type: 'send-out', at: now - 3*day, odo: 184000, vendor: 'Sharma Auto Electricals', note: 'Weak charging — sent for rewind' }] },
  ];

  // AdBlue / DEF top-ups for the SCR (BS6/Volvo) bus b1 — litres + ₹ + odometer,
  // so consumption (L/100km) and cost can be tracked like fuel.
  const def = [
    { id: 'def-1', busId: 'b1', litres: 12, cost: 720, odometer: 176500, at: now - 34*day, by: 'u-store' },
    { id: 'def-2', busId: 'b1', litres: 10, cost: 620, odometer: 180200, at: now - 16*day, by: 'u-store' },
    { id: 'def-3', busId: 'b1', litres: 11, cost: 680, odometer: 183900, at: now - 3*day, by: 'u-store' },
  ];

  // Outside-repair fixtures (contract 10). Ids are contract. The pass number is the
  // same scheme as Outside.passNo: YYMMDD of issuedAt, then 4 chars off the id.
  const passNo = (id, at) => {
    const d = new Date(at), p = (n) => (n < 10 ? '0' : '') + n;
    let tail = id.replace(/[^a-z0-9]/gi, '').slice(-4).toUpperCase();
    while (tail.length < 4) tail = '0' + tail;
    return 'OJ-' + String(d.getFullYear()).slice(2) + p(d.getMonth() + 1) + p(d.getDate()) + '-' + tail;
  };
  const gp1At = now - 21*day, gp0At = now - 26*day;
  const gatepasses = [
    // Out for three weeks: the Attention row has never been drawn without a record like this.
    { id: 'gp-1', no: passNo('gp-1', gp1At), status: 'out', vendorName: 'CoolAir Jaipur', busId: 'b3', jobId: 'j3',
      componentId: null, regNo: 'RJ45 CC 8890', engineNo: 'ENG10093', chassisNo: 'EIC5567',
      unitName: 'AC compressor', unitSerial: 'ACC-5512', remark: '', issuedBy: 'u-sup', issuedAt: gp1At },
    // Back, from a piece (no card), serial matched, one bill photo.
    { id: 'gp-0', no: passNo('gp-0', gp0At), status: 'returned', vendorName: 'Jaipur Tyre Remould', busId: 'b1', jobId: null,
      componentId: 'c-t2', regNo: 'RJ14 PA 1023', engineNo: 'ENG88231', chassisNo: 'MAT4470',
      unitName: 'Tyre FL', unitSerial: 'MRF-9922', remark: '', issuedBy: 'u-sup', issuedAt: gp0At,
      returnedAt: now - 20*day, returnedBy: 'u-sup', returnSerial: 'MRF-9922', serialMismatch: false,
      cost: 4200, returnRemark: 'Remoulded, refitted', billPhoto: 'bill-gp-0.jpg' },
  ];
  // j3 points at its pass but stays outside:false (vendor typed, bus in our yard); j4 is away, no vendor yet.
  jobcards[2].gatePassNo = gatepasses[0].no;
  jobcards[2].gatePassId = 'gp-1';
  jobcards[2].outside = false;
  jobcards[2].billPhotos = [];
  jobcards.push({ id: 'j4', busId: 'b2', problem: 'Gearbox rebuild at outside workshop', priority: 'medium',
    status: 'open', reportedBy: 'u-sup', assignedTo: 'u-m2',
    beforePhotos: [], afterPhotos: [], partsUsed: [], labourHours: 0, notes: '',
    outside: true, outsideCity: 'Jaipur', enterAt: now - 2*day, outAt: null,
    externalVendor: '', externalCost: 0, billPhotos: [],
    createdAt: now - 2*day, closedAt: null, verifiedBy: null });

  for (const u of users) await DB.put('users', u);   // staff roster — bootstraps the login screen (always)
  if (demo) {                                          // demo operational data — local/dev only
    for (const b of buses) await DB.put('buses', b);
    for (const c of components) await DB.put('components', c);
    for (const d of def) await DB.put('def', d);
    for (const vn of vendors) await DB.put('vendors', vn);
    for (const p of parts) await DB.put('parts', p);
    await DB.bulkPut('jobcards', jobcards);
    await DB.bulkPut('gatepasses', gatepasses);
    for (const l of ledger) await DB.put('ledger', l);
    for (const a of attendance) await DB.put('attendance', a);
    for (const pu of purchases) await DB.put('purchases', pu);
    for (const dv of drivers) await DB.put('drivers', dv);
    for (const ic of incidents) await DB.put('incidents', ic);
    for (const dr of driverreports) await DB.put('driverreports', dr);
  }

  // Garage location (geofence centre for attendance). Default: central Jaipur —
  // a PLACEHOLDER, not a real capture. locSet:false marks it as unconfigured so the
  // UI nags to set it and attendance never trusts distance-from-Jaipur as if it
  // were real. Owner sets the true point via Garage setup → "Use my current location".
  await DB.put('meta', { key: 'garage', lat: 26.9124, lng: 75.7873, radiusM: 200, locSet: false, name: 'Mahalaxmi Travels Garage, Jaipur', biz: 'Mahalaxmi Travels', labourRate: 250 });
  await DB.put('meta', { key: 'seeded', value: true });
}

/* DB joins the global object, which every other module in v2 already does and
 * this file did not.
 *
 * `const DB` at the top level of a classic script goes into the global LEXICAL
 * environment, not onto `window`. So a bare `DB` resolved and `window.DB` was
 * `undefined` -- measured in Chrome: `typeof DB` "object", `typeof window.DB`
 * "undefined", while Cache, Shell, Boot and Caps all answered. Ten modules
 * resolve this one as `(typeof DB !== 'undefined' && DB) || root.DB` and were
 * fine. NINE screens go straight to `root.DB`, and every write behind that
 * reference was a silent no-op on the real page: a storekeeper issued a part
 * and the book never moved, a mechanic tapped "I have started" and nothing was
 * stamped, a supervisor saved a job card that was never created. No error, no
 * toast, no console line -- the guards read `if (!root.DB) return;`.
 *
 * Publishing here rather than rewriting sixty-six call sites, because the nine
 * screens are not wrong about the idiom: every other v2 module IS on the global
 * object, and this file and `sync.js` were the two outliers. */
if (typeof window !== 'undefined') window.DB = DB;
