/* Saathi Next sign-in: the lock screen. Plain script, ES5 (one async function, as v2/login.js has), one global (SignIn).
 * Styles: next/signin.css. Words: registered below, prefix `si`. Test: test_next_signin.js.
 * Spec: saathi-next-ux.md "Sign-in" A-D, saathi-next-ui.md 4.15, 7.1 and the motion table; the look is
 * docs/v2/plan/juice/signin.html, built 1:1 without the phone frame, the photos and the captions.
 *
 * Re-implemented, not copied, from v2/login.js. That file's markup (`.lg*`, `.v2row`) is not used; its RULES are, and
 * each is marked below with the v2 function it comes from:
 *   attempt()      -> attempt()            the order of the branches IS the contract
 *   enter()        -> enter()
 *   askRoster() and keepRoster() -> askRoster() and keepRoster()
 *   keepPin / dropPin / devicePin / NO_DEVICE_PIN -> the same names, below
 *
 * WHAT IS SHARED WITH v2: both stored keys, `creds` (the PINs a phone may keep) and `gs-recent` (who has signed in
 * here). They are v1's keys, v2 already shares them, and this is the same origin and the same device: a crew member
 * who signed in to the live app or to /v2/ on this phone can sign in here offline, and the other way round. The recent
 * list holds ids only; no secret is in it, and the PIN is still asked. NOT shared: the language (`nextLang`, N1's).
 *
 * THE PIN is a module-local string. It is never drawn, never in an attribute, never in the state the tests read;
 * the dots are a COUNT of it. It is emptied before the hand-off to App.enter.
 *
 * What it calls: Kit, W, Icon (N1); Sync, DB, Cache and the global S (v2's data layer, started by N2's session.js);
 * App.enter(user) (N2), resolved when the PIN is right and never at load. */
var SignIn = (function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;

  var DIGITS = 4;
  var RECENT_KEY = 'gs-recent';       // v1's, shared (see the header)
  var CRED_KEY = 'creds';             // v1's, shared (see the header)
  var RECENT_MAX = 6;                 // "up to six faces" (UX B.2); v2's own list keeps four, and reads this one fine
  var DRIVERS_FIRST = 24;             // ui.md 7.1.2: the one capped section
  var PLACEHOLDER_CELLS = 8;

  /* v2/login.js NO_DEVICE_PIN, and v1's PIN_NO_CACHE_ROLES (app.js:13724): the three roles whose PIN is never kept on a
   * phone, because they open the whole garage. It has to stay the same list in all three places. */
  var NO_DEVICE_PIN = ['owner', 'supervisor', 'crewmanager'];

  /* v2/login.js WAIT_FAST_MS / WAIT_SLOW_MS / WAIT_RETRY_MS: a device that can fall back gives up fast; one that cannot
   * waits past a real cold start (30-36 s) and then tries once more. */
  var WAIT_FAST_MS = 8000;
  var WAIT_SLOW_MS = 60000;
  var WAIT_RETRY_MS = 20000;

  var CHECKING_AFTER_MS = 400;        // ui.md 7.1.4: "Checking" only if the answer is not back by now
  var WAKING_AFTER_MS = 3000;         // and after this, "Waking the server"
  var FADE_MS = 2000;                 // M13: the Wrong passcode line goes after two seconds
  var SHAKE_MS = 300;                 // M12: --d-shake; the dots clear when it ends
  var UNLOCK_MS = 250;                // M11

  var ROLE_WORD = {
    owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice'
  };

  /* The sections of "Who are you?", in the UX order, and the roles each holds. A role this list has never heard of is
   * drawn at the end under its own name rather than dropped: a person this file cannot place is a record to look at,
   * not somebody to lose (the same decision v2/login.js makes for an unknown role). */
  var SECTIONS = [
    { id: 'owner', word: 'roleOwner', roles: ['owner'] },
    { id: 'supervisor', word: 'siHeadSupervisors', roles: ['supervisor'] },
    { id: 'crewmanager', word: 'siHeadCrewManagers', roles: ['crewmanager'] },
    { id: 'store', word: 'roleStore', roles: ['store'] },
    { id: 'mechanic', word: 'siHeadMechanics', roles: ['mechanic'] },
    { id: 'drivers', word: 'siHeadDrivers', roles: ['driver', 'conductor'], cap: DRIVERS_FIRST },
    { id: 'office', word: 'roleOffice', roles: ['office'] }
  ];

  /* The server's refusals, and what each earns (v2/login.js REASON_WORD). A retired or published PIN is the RIGHT PIN,
   * not a guess, so it is told what to do rather than "wrong", and it does not shake. */
  var REASON_WORD = { demo_pin: 'siPinChange', default_pin: 'siRetired', account_disabled: 'siOff' };

  /* A note handed to mount() by the frame. 'signedOut' is the server having refused a session (v2/login.js resume()). */
  var NOTE_WORD = { signedOut: 'siSignedOut' };

  /* ---------- words ---------- */
  W.register({
    siTitle: { en: 'Garage Saathi', hi: 'गैरेज साथी' },
    siBiz: { en: 'Mahalaxmi Travels', hi: 'महालक्ष्मी ट्रैवल्स' },
    siHeadSupervisors: { en: 'Supervisors', hi: 'सुपरवाइज़र' },
    siHeadCrewManagers: { en: 'Crew managers', hi: 'क्रू मैनेजर' },
    siHeadMechanics: { en: 'Mechanics', hi: 'मैकेनिक' },
    siHeadDrivers: { en: 'Drivers and conductors', hi: 'ड्राइवर और कंडक्टर' },
    siShowAll: { en: 'Show all {0}', hi: 'सभी {0} दिखाएं' },
    siNoMatch: { en: 'No one matches "{0}"', hi: '"{0}" से कोई नहीं मिला' },
    siWhoSigning: { en: 'Who is signing in?', hi: 'कौन लॉगिन कर रहा है?' },
    siOfflineTitle: { en: 'No connection', hi: 'कनेक्शन नहीं है' },
    siOfflineBody: { en: 'Connect this phone to the internet once to see who can sign in.', hi: 'कौन लॉगिन कर सकता है यह देखने के लिए फ़ोन को एक बार इंटरनेट से जोड़ें।' },
    siUnreachTitle: { en: 'Could not reach the server', hi: 'सर्वर से संपर्क नहीं हुआ' },
    siUnreachBody: { en: 'Try again in a minute.', hi: 'एक मिनट बाद फिर कोशिश करें।' },
    siTryAgain: { en: 'Try again', hi: 'फिर कोशिश करें' },
    siWaking: { en: 'Waking the server. This can take half a minute.', hi: 'सर्वर चालू हो रहा है। इसमें आधा मिनट लग सकता है।' },
    siPinChange: { en: 'This passcode has to be changed. Ask the owner.', hi: 'यह पासकोड बदलना होगा। मालिक से कहें।' },
    siRetired: { en: 'That passcode has been retired. Ask the owner for a new one.', hi: 'यह पासकोड अब नहीं चलेगा — मालिक से नया पासकोड लें।' },
    siOff: { en: 'This login has been turned off. Talk to the office.', hi: 'यह लॉगिन बंद कर दिया गया है — दफ़्तर से बात करें।' },
    siNoSaved: { en: 'No connection, and this phone has no saved passcode for you.', hi: 'कनेक्शन नहीं है, और इस फ़ोन में आपका पासकोड सेव नहीं है।' },
    siUnreachable: { en: 'Could not reach the server. Try again.', hi: 'सर्वर से संपर्क नहीं हुआ। फिर कोशिश करें।' },
    siSignedOut: { en: 'You were signed out. Enter your PIN to carry on.', hi: 'आप साइन आउट हो गए थे। आगे बढ़ने के लिए अपना पिन डालिए।' },
    siTooMany: { en: 'Too many tries', hi: 'बहुत बार गलत' },
    siTryMinutes: { en: 'Try again in {0} minutes', hi: '{0} मिनट बाद फिर कोशिश करें' },
    siTryMinute: { en: 'Try again in 1 minute', hi: '1 मिनट बाद फिर कोशिश करें' },
    siTrySeconds: { en: 'Try again in {0} seconds', hi: '{0} सेकंड बाद फिर कोशिश करें' }
  });

  /* ---------- lookups, at call time ----------
   * `Sync`, `DB`, `Cache` and `S` are classic-script consts and lets in v2, so they are not properties of window:
   * `typeof` is the only way to ask whether they exist. `App` is N2's and does not exist yet when this loads. */
  function sync() { return (typeof Sync !== 'undefined' && Sync) || root.Sync || null; }
  function db() { return (typeof DB !== 'undefined' && DB) || root.DB || null; }
  function cache() { return (typeof Cache !== 'undefined' && Cache) || root.Cache || null; }
  function app() { return (typeof App !== 'undefined' && App) || root.App || null; }
  function model() { var s = (typeof S !== 'undefined' && S) || root.S || {}; return s.cache || {}; }
  function hasDom() { return typeof document !== 'undefined' && !!document.createElement; }
  function esc(s) { return Kit.esc(s); }
  function t(id, a) { return W.t(id, a); }
  function reduced() {
    try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; }
  }

  /* ---------- what this device remembers (v2/login.js recentIds, pushRecent, credMap, keepPin ...) ---------- */
  function lsGet(k, fallback) {
    try {
      var v = JSON.parse(root.localStorage.getItem(k) || 'null');
      return v === null || v === undefined ? fallback : v;
    } catch (e) { return fallback; }
  }
  function lsSet(k, v) { try { root.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* full: the sign-in still stands */ } }

  function recent() {
    var a = lsGet(RECENT_KEY, []);
    return Array.isArray(a) ? a.slice(0, RECENT_MAX) : [];
  }
  function pushRecent(id) {
    if (!id) return;
    var a = recent().filter(function (x) { return x !== id; });
    a.unshift(id);
    lsSet(RECENT_KEY, a.slice(0, RECENT_MAX));
  }

  function credMap() { var m = lsGet(CRED_KEY, {}); return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
  function mayKeep(role) { return NO_DEVICE_PIN.indexOf(String(role)) < 0; }
  function devicePin(id) { var m = credMap(); return Object.prototype.hasOwnProperty.call(m, id) ? String(m[id]) : null; }
  function dropPin(id) {
    var m = credMap();
    if (!Object.prototype.hasOwnProperty.call(m, id)) return;
    delete m[id];
    lsSet(CRED_KEY, m);
  }
  function keepPin(user, p) {
    if (!user || !user.id) return;
    if (!mayKeep(user.role)) { dropPin(user.id); return; }   // and a stale copy of a never-kept role goes too
    var m = credMap();
    m[user.id] = p;
    lsSet(CRED_KEY, m);
  }

  /* ---------- state ---------- */
  var st = null;                 // null until mount
  var rosterAsk = 'idle';        // 'idle' | 'asking' | 'failed' | 'done'  (v2/login.js `ask`, with the wait states folded)
  var reading = false;
  var keyHandler = null;
  var lockTimer = null, fadeTimer = null, checkTimer = null, wakeTimer = null, shakeTimer = null;

  function fresh(el) {
    return { el: el, step: 'welcome', prev: null, userId: null, pin: '', working: false, shaking: false,
             lockUntil: 0, note: null, query: '', showAll: false, sheet: null, via: 'role' };
  }

  function clearTimers() {
    [lockTimer, fadeTimer, checkTimer, wakeTimer, shakeTimer].forEach(function (x) { if (x) { clearTimeout(x); clearInterval(x); } });
    lockTimer = fadeTimer = checkTimer = wakeTimer = shakeTimer = null;
  }

  /* ---------- the roster ---------- */
  function users() {
    var u = model().users;
    return Array.isArray(u) ? u : null;       // null: not read yet. [] : this device holds nobody (v2 note 4)
  }
  function byId(id) {
    var l = users() || [], i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(id)) return l[i];
    return null;
  }

  function readRoster(then) {
    var c = cache();
    if (!c || typeof c.load !== 'function') { if (then) then(); return; }
    if (reading) return;
    reading = true;
    c.load(['users', 'meta']).then(function () { reading = false; if (then) then(); later(); },
                                   function () { reading = false; if (then) then(); });
  }
  /* The names came, or did not: nobody asked for this redraw, so it waits for the name or the digit that is being pressed
     (kit.js afterPress). It took the first tap on a page that had just opened. */
  function later() { Kit.afterPress(refresh); }

  /* v2/login.js askRoster()/keepRoster(): a device that holds nobody asks the server, because otherwise it is stuck for
   * good (the roster comes with a pull, a pull needs a token, a token needs a login, and the login is built from the
   * roster). Sync.roster() is the one request with no token. Its three guards are kept:
   *   1. only when this device holds nobody, and one at a time (the "Try again" button asks again);
   *   2. an empty answer is a failure wearing a success suit: never written, drawn as the error;
   *   3. the row written is three named columns, never a copy of what arrived; updatedAt 1 and no stamp, no notify,
   *      so the first real pull outranks it and it is never pushed back as though this device had authored it. */
  function askRoster() {
    if (rosterAsk === 'asking') return;
    var s = sync(), d = db();
    if (!s || typeof s.roster !== 'function' || !d || typeof d.bulkPut !== 'function') { rosterAsk = 'failed'; return; }
    rosterAsk = 'asking';
    var fail = function () { rosterAsk = 'failed'; later(); };
    try {
      s.roster().then(function (list) { keepRoster(list).then(function (ok) { if (ok) { rosterAsk = 'done'; readRoster(); } else fail(); }); }, fail);
    } catch (e) { fail(); }
  }

  function keepRoster(list) {
    if (!Array.isArray(list) || !list.length) return Promise.resolve(false);
    var d = db();
    return Promise.resolve().then(function () {
      /* the RAW rows, tombstones included: an account somebody removed must stay removed rather than be re-created */
      return typeof d._rawAll === 'function' ? d._rawAll('users') : [];
    }).then(function (rows) {
      var known = {}, add = [];
      (rows || []).forEach(function (u) { if (u && u.id != null) known[String(u.id)] = true; });
      list.forEach(function (u) {
        if (!u || u.id == null || known[String(u.id)]) return;
        add.push({ id: String(u.id), name: u.name == null ? '' : String(u.name), role: u.role == null ? '' : String(u.role), updatedAt: 1 });
      });
      return add.length ? d.bulkPut('users', add, false, false) : null;
    }).then(function () { return true; }, function () { return true; });
  }

  /* ---------- views ---------- */
  function logoTile(size, logo, cls) {
    return '<div class="' + cls + '" aria-hidden="true">' + Icon('logo', logo) + '</div>';
  }

  function langSwitch() {
    var hi = W.lang() === 'hi';
    return '<div class="si-lang" role="group" aria-label="' + esc(t('language')) + '" data-lang="' + (hi ? 'hi' : 'en') + '">' +
      '<span class="si-lang-pill"></span>' +
      '<button type="button" class="si-lang-b' + (hi ? '' : ' on') + '" data-act="lang" data-args="en">English</button>' +
      '<button type="button" class="si-lang-b' + (hi ? ' on' : '') + '" data-act="lang" data-args="hi" lang="hi">हिन्दी</button></div>';
  }

  function bizName() {
    var meta = model().meta, i;
    if (Array.isArray(meta)) {
      for (i = 0; i < meta.length; i++) {
        if (meta[i] && meta[i].key === 'garage') { var n = meta[i].biz || meta[i].name; if (n) return String(n); }
      }
    }
    return t('siBiz');
  }

  function welcomeView() {
    return '<div class="si si-welcome">' + langSwitch() +
      '<div class="si-lower">' + logoTile(0, 62, 'si-appicon') +
      '<div class="si-nameblock"><h1 class="si-title">' + esc(t('siTitle')) + '</h1><p class="si-sub">' + esc(bizName()) + '</p></div>' +
      '<button type="button" class="si-btn" data-act="start">' + esc(t('getStarted')) + '</button></div></div>';
  }

  /* One cell: 65px face, the name under it (the name is always written, ui.md 4.16 contrast note). */
  function face(u) {
    return '<button type="button" class="si-face" data-act="face" data-args="' + esc(u.id) + '">' +
      Kit.avatar({ id: u.id, name: u.name || u.id, size: 65 }) +
      '<span class="si-face-n">' + esc(u.name || u.id) + '</span></button>';
  }

  function matches(u, q) { return !q || String(u.name || u.id).toLowerCase().indexOf(q) >= 0; }
  function byName(a, b) { return String(a.name || a.id).localeCompare(String(b.name || b.id)); }

  /* Section by section. The search always covers everyone; the cap and its button only apply when nobody is searching. */
  function groupsHtml() {
    var list = users() || [], q = String(st.query).toLowerCase().replace(/^\s+|\s+$/g, ''), out = '', placed = {};
    var secs = SECTIONS.slice();
    list.forEach(function (u) {
      if (!u || !u.role) return;
      var known = SECTIONS.some(function (s) { return s.roles.indexOf(u.role) >= 0; });
      if (!known && !placed['x' + u.role]) { placed['x' + u.role] = 1; secs.push({ id: 'x' + u.role, label: String(u.role), roles: [String(u.role)] }); }
    });
    secs.forEach(function (s) {
      var all = list.filter(function (u) { return u && s.roles.indexOf(u.role) >= 0 && matches(u, q); }).sort(byName);
      if (!all.length) return;
      var capped = s.cap && !q && !st.showAll && all.length > s.cap;
      var shown = capped ? all.slice(0, s.cap) : all;
      out += '<section class="si-group"><h2 class="si-head">' + esc(s.label || t(s.word)) + '</h2><div class="si-grid">' +
        shown.map(face).join('') + '</div>' +
        (capped ? '<button type="button" class="si-all" data-act="all">' + esc(t('siShowAll', [all.length])) + '</button>' : '') + '</section>';
    });
    if (!out && q) out = '<p class="si-nomatch">' + esc(t('siNoMatch', [st.query])) + '</p>';
    return out;
  }

  function placeholders() {
    var cell = '<span class="si-ph"><i class="si-ph-av"></i><i class="si-ph-bar"></i></span>', row = '', i;
    for (i = 0; i < PLACEHOLDER_CELLS; i++) row += cell;
    return '<div class="si-groups" aria-busy="true"><section class="si-group"><div class="si-grid">' + row + '</div></section>' +
      '<section class="si-group"><div class="si-grid">' + row + '</div></section></div>';
  }

  function emptyBlock(offline) {
    return '<div class="si-empty">' + Icon(offline ? 'cloud-off' : 'warning', 44) +
      '<h2 class="si-empty-t">' + esc(t(offline ? 'siOfflineTitle' : 'siUnreachTitle')) + '</h2>' +
      '<p class="si-empty-s">' + esc(t(offline ? 'siOfflineBody' : 'siUnreachBody')) + '</p>' +
      '<button type="button" class="si-btn si-btn-quiet" data-act="retry">' + esc(t('siTryAgain')) + '</button></div>';
  }

  function whoView() {
    var list = users(), body;
    if (list === null || (!list.length && rosterAsk === 'asking') || (!list.length && rosterAsk === 'idle')) body = placeholders();
    else if (!list.length) body = emptyBlock(typeof navigator !== 'undefined' && navigator.onLine === false);
    else body = '<div class="si-groups">' + groupsHtml() + '</div>';
    var showSearch = list && list.length;
    return '<div class="si si-who">' + langSwitch() +
      (st.prev ? '<button type="button" class="si-back" data-act="back">' + Icon('back', 16) + '<span>' + esc(t('back')) + '</span></button>' : '') +
      '<h1 class="si-large">' + esc(t('whoAreYou')) + '</h1>' +
      (showSearch ? '<label class="si-search">' + Icon('search', 18) +
        '<input type="search" class="si-search-in" id="si-find" value="' + esc(st.query) + '" placeholder="' + esc(t('searchYourName')) +
        '" aria-label="' + esc(t('searchYourName')) + '" autocomplete="off"></label>' : '') +
      body + '</div>';
  }

  function dotsHtml() {
    var s = '', i;
    for (i = 0; i < DIGITS; i++) s += '<span class="si-dot' + (i < st.pin.length ? ' on' : '') + '"></span>';
    return '<div class="si-dots" role="img" aria-label="' + esc(t('kitDigits', [st.pin.length, DIGITS])) + '">' + s + '</div>';
  }

  function padHtml() {
    var k = '', i;
    for (i = 1; i <= 9; i++) k += '<button type="button" class="si-key" data-act="key" data-args="' + i + '">' + i + '</button>';
    return '<div class="si-pad"' + (st.pin.length ? '' : ' data-empty="1"') + '>' + k + '<span class="si-key-gap"></span>' +
      '<button type="button" class="si-key" data-act="key" data-args="0">0</button>' +
      '<button type="button" class="si-key si-key-del" data-act="del" aria-label="' + esc(t('kitDelete')) + '">' + Icon('delete-key', 22) + '</button></div>';
  }

  function lockText(n) {
    if (n >= 60) { var m = Math.ceil(n / 60); return m === 1 ? t('siTryMinute') : t('siTryMinutes', [m]); }
    return t('siTrySeconds', [Math.max(n, 0)]);
  }
  function lockLeft() { return Math.max(0, Math.ceil((st.lockUntil - Date.now()) / 1000)); }

  /* M25 in its end state: the keypad is gone on purpose, and the block says so. */
  function lockHtml() {
    return '<div class="si-lock" role="status">' + Icon('lock', 44) + '<h2 class="si-lock-t">' + esc(t('siTooMany')) +
      '</h2><p class="si-lock-s" id="si-lock-s">' + esc(lockText(lockLeft())) + '</p></div>';
  }

  /* What the line under the dots says, and in what tone. One place, so the node test and the patcher read the same. */
  function status() {
    var n = st && st.note;
    if (!n) return { text: '', tone: '' };
    return { text: t(n.id, n.args), tone: n.tone || '' };
  }

  function passView() {
    var u = byId(st.userId), first = String(u.name || u.id).split(' ')[0], back = st.via === 'back';
    var s = status();
    return '<div class="si si-pass">' +
      (back ? '' : '<button type="button" class="si-back" data-act="cancel"><span>' + esc(t('cancel')) + '</span></button>') +
      '<div class="si-phead">' + logoTile(0, 34, 'si-tile') + '<div class="si-ptext"><h2 class="si-pname">' +
      esc(back ? t('welcomeBack', { name: first }) : (u.name || u.id)) + '</h2>' +
      (back ? '' : '<p class="si-prole">' + esc(ROLE_WORD[u.role] ? t(ROLE_WORD[u.role]) : String(u.role || '')) + '</p>') + '</div></div>' +
      (lockLeft() ? '' : dotsHtml()) +
      (lockLeft() ? '' : '<p class="si-status' + (s.tone ? ' si-' + s.tone : '') + '" role="status" aria-live="polite">' + esc(s.text) + '</p>') +
      (lockLeft() ? lockHtml() : padHtml()) +
      (back ? '<button type="button" class="si-notme" data-act="notme">' + esc(t('notYou', { name: first })) + '</button>' : '') +
      '</div>';
  }

  function skeletonView() {
    return '<div class="si si-who"><h1 class="si-large">' + esc(t('whoAreYou')) + '</h1>' + placeholders() + '</div>';
  }

  function view() {
    if (st.step === 'welcome') return welcomeView();
    if (st.step === 'pass') return byId(st.userId) ? passView() : skeletonView();
    return whoView();
  }

  function paint() {
    if (!st) return;
    st.el.innerHTML = view();
    if (hasDom() && st.step === 'who' && st.autofocusSearch) {
      var f = st.el.querySelector('#si-find');
      if (f && f.focus) { try { f.focus(); } catch (e) { /* no layout */ } }
    }
  }

  /* a redraw that is only asked for by the roster arriving, a language change or a step: never by a digit */
  function refresh() {
    if (!st) return;
    if (st.step === 'pass' && users() !== null && !byId(st.userId)) { st.step = 'who'; st.userId = null; st.prev = null; }
    if (st.step === 'who' && users() !== null && !users().length) askRoster();
    paint();
  }

  /* a digit patches the dots, the status and the pad in place: a redraw per digit would restart the keys' press and
     lose the keyboard's focus for nothing */
  function q(sel) { return st && st.el.querySelector ? st.el.querySelector(sel) : null; }
  function patchPass() {
    if (!st || st.step !== 'pass') return;
    var d = q('.si-dots');
    if (d) {
      var dots = d.querySelectorAll('.si-dot'), i;
      for (i = 0; i < dots.length; i++) { if (i < st.pin.length) dots[i].classList.add('on'); else dots[i].classList.remove('on'); }
      d.setAttribute('aria-label', t('kitDigits', [st.pin.length, DIGITS]));
    }
    var pad = q('.si-pad');
    if (pad) { if (st.pin.length) pad.removeAttribute('data-empty'); else pad.setAttribute('data-empty', '1'); }
    patchStatus();
  }
  function patchStatus() {
    var el = q('.si-status');
    if (!el) return;
    var s = status();
    el.textContent = s.text;
    if (el.style) el.style.opacity = '';
    el.className = 'si-status' + (s.tone ? ' si-' + s.tone : '');
  }

  /* ---------- steps ---------- */
  function resetEntry() {
    st.pin = ''; st.working = false; st.shaking = false; st.note = null; st.lockUntil = 0;
    clearTimers();
  }

  function toWelcome() { resetEntry(); st.step = 'welcome'; st.prev = null; paint(); }
  function toWho(prev) {
    resetEntry(); st.step = 'who'; st.userId = null; st.prev = prev === undefined ? st.prev : prev; st.query = ''; st.showAll = false;
    st.autofocusSearch = !!(root.matchMedia && root.matchMedia('(hover: hover) and (pointer: fine)').matches);
    refresh();
  }
  function toPass(id, via, note) {
    resetEntry();
    st.step = 'pass'; st.userId = String(id); st.via = via;
    st.note = note || null;
    warm();
    refresh();
  }
  /* v2/login.js toPin(): opening the pad is where the server is woken; warmUp() throttles itself and nothing waits */
  function warm() {
    var s = sync();
    if (s && typeof s.warmUp === 'function') { try { s.warmUp(); } catch (e) { /* offline: the device PIN still works */ } }
  }

  /* ---------- the PIN ---------- */
  function blocked() { return st.working || st.shaking || lockLeft() > 0; }

  function digit(d) {
    if (!st || st.step !== 'pass' || blocked() || st.pin.length >= DIGITS) return;
    st.pin += d;
    if (st.note) { st.note = null; if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = null; } }
    patchPass();
    if (st.pin.length === DIGITS) attempt();
  }
  function del() {
    if (!st || st.step !== 'pass' || blocked()) return;
    st.pin = st.pin.slice(0, -1);
    patchPass();
  }
  function clearAll() {
    if (!st || st.step !== 'pass' || blocked()) return;
    st.pin = '';
    patchPass();
  }

  function say(id, args, tone, fade) {
    st.note = { id: id, args: args, tone: tone };
    st.fadeMs = fade ? FADE_MS : 0;
    if (fadeTimer) clearTimeout(fadeTimer);
    fadeTimer = null;
    if (fade) {
      /* M13: gone after two seconds, over --d-base, so it cannot be mistaken for the answer to the next try */
      fadeTimer = setTimeout(function () {
        fadeTimer = null;
        if (!st || !st.note || st.note.id !== id) return;
        var el = q('.si-status');
        if (el && el.style) el.style.opacity = '0';
        fadeTimer = setTimeout(function () { fadeTimer = null; if (st && st.note && st.note.id === id) { st.note = null; patchStatus(); } }, 200);
      }, FADE_MS);
    }
    patchStatus();
  }

  /* M12: the dots shake and the keypad ignores input until it ends; then they clear. "Wrong passcode" is up at once. */
  function wrong() {
    st.working = false;
    st.shaking = true;
    say('wrongPasscode', undefined, 'red', true);
    if (typeof navigator !== 'undefined' && navigator.vibrate) { try { navigator.vibrate(200); } catch (e) { /* no motor */ } }
    var d = q('.si-dots');
    if (d) Kit.shake(d); else Kit.shake(null);
    shakeTimer = setTimeout(function () {
      shakeTimer = null;
      if (!st) return;
      st.shaking = false; st.pin = '';
      patchPass();
    }, SHAKE_MS);
  }

  /* A refusal that is not a wrong guess: no shake, the dots clear at once, the line stays until the next digit. */
  function refused(id) {
    st.working = false; st.pin = '';
    say(id, undefined, 'red', false);
    patchPass();
  }

  function startLock(sec) {
    st.working = false; st.pin = ''; st.note = null;
    st.lockUntil = Date.now() + Math.max(1, Number(sec) || 60) * 1000;
    paint();
    lockTimer = setInterval(function () {
      if (!st) return;
      var left = lockLeft();
      if (left <= 0) { unlockPad(); return; }
      var el = q('#si-lock-s');
      if (el) el.textContent = lockText(left);
    }, 1000);
  }
  function unlockPad() {
    if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
    st.lockUntil = 0;
    paint();
  }

  /* v2/login.js attempt(). The order of the branches IS the contract; in particular `known` is read BEFORE any device
   * PIN is looked at, because a wrong PIN the server is sure about stays wrong offline, and reading them the other way
   * round is how a rotated credential keeps working on every phone that ever used the old one. */
  async function attempt() {
    var user = byId(st.userId);
    if (!user) return;
    var s = sync(), attempted = st.pin, me = st;
    var cached = mayKeep(user.role) ? devicePin(user.id) : null;
    var canOffline = !!cached;

    st.working = true;
    checkTimer = setTimeout(function () { checkTimer = null; if (st === me && st.working) { st.note = { id: 'checking', tone: 'mute' }; patchStatus(); } }, CHECKING_AFTER_MS);
    wakeTimer = setTimeout(function () { wakeTimer = null; if (st === me && st.working) { st.note = { id: 'siWaking', tone: 'mute' }; patchStatus(); } }, WAKING_AFTER_MS);

    var r = null;
    try {
      if (s && typeof s.login === 'function') {
        r = await s.login(user.id, attempted, { timeoutMs: canOffline ? WAIT_FAST_MS : WAIT_SLOW_MS });
        // one retry, only for the roles that cannot fall back: `offline` after a wait that long is a container that was booting
        if (r && r.offline && !canOffline) r = await s.login(user.id, attempted, { timeoutMs: WAIT_RETRY_MS });
      }
    } catch (e) { r = { offline: true }; }
    if (st !== me) return;                       // the person left this pad while it was asking
    if (checkTimer) { clearTimeout(checkTimer); checkTimer = null; }
    if (wakeTimer) { clearTimeout(wakeTimer); wakeTimer = null; }

    if (r && r.user) { enter(user, r.user, attempted); return; }
    if (r && r.locked) { startLock(r.retryAfter); return; }

    /* FINAL, and the device PIN is NOT tried: `known` means the server really holds this account, so its answer stands
       offline too, and the copy on this phone is stale. It goes. */
    if (r && r.rejected && r.known) {
      dropPin(user.id);
      var why = REASON_WORD[String(r.reason)];
      if (why) refused(why); else wrong();
      return;
    }

    /* the two answers that allow the device PIN, and only these: the server does not hold this account, or it could
       not be reached at all */
    if (canOffline && cached === attempted) {
      // a session left on this phone by somebody else must not sign this person's changes
      if (s && s.tokenUser && s.tokenUser() && s.tokenUser() !== user.id && s.logout) s.logout();
      enter(user, null, attempted);
      return;
    }

    /* Nothing got in. A kept PIN that did not match, or an account the server does not hold, is a wrong guess. No kept
       PIN and no answer is the connection (v2 drew "cannot reach" for a kept-PIN mismatch too, which is false: this
       phone does keep a PIN for that person and it did not match). */
    if (r && r.offline && !canOffline) {
      refused(typeof navigator !== 'undefined' && navigator.onLine === false ? 'siNoSaved' : 'siUnreachable');
      return;
    }
    wrong();
  }

  /* v2/login.js enter(): everything this screen holds is dropped FIRST (a signed-in session must not hold a PIN), then
   * App.enter runs the post-session half of the boot. The server's copy of the user is preferred over the local row,
   * because the server is the authority on a role. Only a server-verified PIN is kept: one accepted offline is one this
   * phone already had. */
  function enter(user, verified, attempted) {
    var who = verified || user;
    if (verified) keepPin(who, attempted);
    var s = sync();
    pushRecent(who.id);
    if (s && typeof s.setActor === 'function') s.setActor(who.id);
    var a = app();
    var me = st;
    if (!a || typeof a.enter !== 'function') { me.pin = ''; me.working = false; patchPass(); return; }   // no frame: stay put rather than half-enter
    var ghost = hasDom() ? ghostOf(me.el) : null;
    me.pin = ''; me.working = false;
    detach();
    a.enter(who);
    if (ghost) unlockOut(ghost);
  }

  /* M11, the passcode half. The frame replaces this screen with the home, so a copy of what is on screen is kept as a
   * fixed layer above it and played out (scale to 96%, fade) once the home has painted: two frames after App.enter. The
   * home's own scale-up is the frame's. */
  function ghostOf(el) {
    var src = el.firstElementChild;
    if (!src || !src.cloneNode) return null;
    var g = document.createElement('div');
    g.className = 'si-ghost';
    g.appendChild(src.cloneNode(true));
    document.body.appendChild(g);
    return g;
  }
  function unlockOut(g) {
    var go = function () { g.classList.add('out'); setTimeout(function () { if (g.parentNode) g.parentNode.removeChild(g); }, UNLOCK_MS + 60); };
    var raf = root.requestAnimationFrame;
    if (reduced() || !raf) { setTimeout(go, 0); return; }
    raf(function () { raf(go); });
  }

  /* ---------- the sheet: "Not {name}?" ---------- */
  function notMe() {
    var cur = st.userId;
    var others = recent().filter(function (id) { return id !== cur && byId(id); });
    if (!others.length) { toWho('pass:' + cur); return; }    // nobody else recent: straight to Who are you?
    var faces = others.map(function (id) {
      var u = byId(id);
      return '<button type="button" class="si-face" data-act="swap" data-args="' + esc(u.id) + '">' +
        Kit.avatar({ id: u.id, name: u.name || u.id, size: 65 }) + '<span class="si-face-n">' + esc(u.name || u.id) + '</span></button>';
    }).join('');
    var body = '<div class="si-grid3">' + faces + '</div>' +
      Kit.group({ rows: [Kit.row({ act: 'else', title: t('someoneElse'), icon: { name: 'person', tone: 'grey' }, chevron: true })] });
    var h = Kit.sheet.open({ name: 'whoSigning', title: t('siWhoSigning'), body: body, detent: 'medium' });
    st.sheet = h;
    Kit.on(h.el, 'swap', function (el) { var id = el.args; h.close(); st.sheet = null; if (st) toPass(id, 'back'); });
    Kit.on(h.el, 'else', function () { h.close(); st.sheet = null; if (st) toWho('pass:' + cur); });
  }

  /* ---------- events ---------- */
  var acts = {
    start: function () { toWho('welcome'); },
    lang: function (el) { W.setLang(el.args === 'hi' ? 'hi' : 'en'); paint(); },   // at once, no animation (ui.md 7.1)
    face: function (el) { toPass(el.args, 'role'); },
    all: function () { st.showAll = true; paint(); },
    retry: function () { rosterAsk = 'idle'; st.step = 'who'; readRoster(); askRoster(); paint(); },
    back: function () {
      var p = st.prev;
      if (p && p.indexOf('pass:') === 0) toPass(p.slice(5), 'back');
      else toWelcome();
    },
    cancel: function () { toWho(st.prev); },
    key: function (el) { digit(String(el.args)); },
    del: function () { del(); },
    notme: function () { notMe(); }
  };

  function dispatch(name, el) {
    if (!st || !acts[name]) return;
    acts[name](el || { args: undefined });
  }

  function onKeydown(ev) {
    if (!st || st.step !== 'pass') return;
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    var a = typeof document !== 'undefined' ? document.activeElement : null;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName || '')) return;
    if (typeof Kit.sheet.top === 'function' && Kit.sheet.top()) return;      // a sheet over the pad owns the keyboard
    var k = String(ev.key == null ? '' : ev.key);
    if (k.length === 1 && k >= '0' && k <= '9') { if (ev.preventDefault) ev.preventDefault(); digit(k); }
    else if (k === 'Backspace') { if (ev.preventDefault) ev.preventDefault(); del(); }
    else if (k === 'Escape') { if (ev.preventDefault) ev.preventDefault(); clearAll(); }
  }

  function onInput(ev) {
    var tg = ev && ev.target;
    if (!st || !tg || tg.id !== 'si-find') return;
    st.query = String(tg.value || '');
    var g = st.el.querySelector('.si-groups');
    if (g) g.innerHTML = groupsHtml();
  }

  function detach() {
    clearTimers();
    if (keyHandler && typeof document !== 'undefined') document.removeEventListener('keydown', keyHandler);
    keyHandler = null;
    st = null;
  }

  /* ---------- mount ---------- */
  function mount(el, opts) {
    opts = opts || {};
    if (st) detach();
    st = fresh(el);
    var step = opts.step;
    if (!step) step = recent().length ? 'back' : 'welcome';
    if (opts.note && NOTE_WORD[opts.note]) st.note = { id: NOTE_WORD[opts.note], tone: 'mute' };

    Object.keys(acts).forEach(function (name) { Kit.on(el, name, function (e) { dispatch(name, e); }); });
    if (el.addEventListener) el.addEventListener('input', onInput);
    if (typeof document !== 'undefined' && document.addEventListener) {
      keyHandler = onKeydown;
      document.addEventListener('keydown', keyHandler);
    }

    if (step === 'who') { st.prev = null; st.step = 'who'; }
    else if (step === 'back') {
      var id = opts.userId || recent()[0];
      if (id) { st.step = 'pass'; st.userId = String(id); st.via = 'back'; }
      else st.step = 'who';
    }
    else st.step = 'welcome';

    if (st.step === 'who') st.autofocusSearch = !!(root.matchMedia && root.matchMedia('(hover: hover) and (pointer: fine)').matches);
    paint();
    if (st.step === 'pass') warm();
    readRoster(later);
    if (users() !== null) refresh();
  }

  /* Test seams, the shape of v2/login.js's _reset/_step/_key: a node suite cannot click. */
  var api = {
    mount: mount,
    recent: recent,
    keepPin: keepPin,        // a person who changes their own PIN signs in without a signal with the new one (profile.js)
    _reset: function () { detach(); rosterAsk = 'idle'; reading = false; },
    _state: function () {
      return { step: st.step, userId: st.userId, digits: st.pin.length, working: st.working, shaking: st.shaking,
               locked: lockLeft() > 0, fadeMs: st.fadeMs || 0, via: st.via };
    },
    _status: status,
    _view: function () { return view(); },
    _pick: function (id) { toPass(id, 'role'); },
    _key: function (d) { if (d === 'del') del(); else digit(String(d)); },
    _act: function (name, args) { dispatch(name, { args: args }); },
    _search: function (v) { st.query = v; },
    _groupsHtml: groupsHtml,
    _lockText: lockText,
    _unlockNow: function () { st.lockUntil = 0; unlockPad(); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
}());
