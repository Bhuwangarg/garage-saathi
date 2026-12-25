/* Saathi Next -- logins and PINs. Plain script, ES5. Styles: next/sheets/logins.css (prefix lg-). Words: prefix lg.
 * Slice S3 of saathi-next-gaps. Spec: docs/v2/plan/saathi-next-gaps-ui.md section 6 (and UX F5), decisions D3, D4, D5, D14.
 *
 * WHAT IS HERE. The "Signing in" group on the person sheet and "Make PINs for this bus" on the bus sheet (both slots,
 * drawn through App.slot), the `staffLogins` register that the Profile row opens, and its three small sheets: `lgStaff`
 * (one login), `lgAdd` (a new login), `lgRename`. Every control needs the network and nothing is queued.
 *
 * THE PIN. A PIN is a credential, and a PIN in the wrong place is a stored PIN, so the rules are blunt:
 *   - made on this device with crypto.getRandomValues and sent with Sync.setPin (the server keeps a hash). A bus batch is
 *     the exception: Sync.registerRoster makes those on the server and hands them back once.
 *   - shown by `pinOnce`, opened from THIS file with Kit.sheet.open and never through ctx.open: ctx.open puts its args
 *     in a data attribute, a history entry and the desk's back stack, and the PIN would be in all three. On the desk the
 *     sheet is `modal` (D3) so the detail pane never keeps it.
 *   - held in one closure variable (`shown`), nulled by the sheet's onClose; before that, one that was sent and has no
 *     answer yet, in another (`asked`), so that the next press sends the same. Never in a toast, a word, a data
 *     attribute, storage or the console. No Copy and no Share (D4): a PIN in a clipboard or a chat is a stored PIN.
 *   - this file has no console call at all, and no Math.random. test_next_s3.js reads the source for both.
 *
 * WHO MAY ACT ON WHOM mirrors sync_server.py and the server stays the judge (a 403 still shows its toast):
 *   new PIN  may_manage(): owner any login but their own; supervisor store, mechanic, driver, conductor.
 *   rename   /auth/users/rename: owner any; supervisor any but an owner's. It is NOT the PIN rule (the supervisor may
 *            rename a crew manager or an office login), and v2/screens/people.js mayRename says the same.
 *   delete   owner only, never their own.
 *   add      may_manage() again: owner supervisor/crew manager/store/mechanic/office; supervisor store/mechanic. */
var Logins = (function (root) {
  'use strict';

  /* ===== Words (prefix lg) ================================================================================= */

  W.register({
    lgHead: { en: 'Signing in', hi: 'लॉगिन' },
    lgSignsAs: { en: 'Signs in as {0}', hi: '{0} नाम से लॉगिन' },
    lgNone: { en: 'No login yet', hi: 'अभी लॉगिन नहीं' },
    lgNewPin: { en: 'New PIN', hi: 'नया PIN' },
    lgRename: { en: 'Rename the login', hi: 'लॉगिन का नाम बदलें' },
    lgMakeOne: { en: 'Make a PIN for {0}', hi: '{0} का PIN बनाएँ' },
    lgNewQ: { en: 'Give {0} a new PIN?', hi: '{0} को नया PIN दें?' },
    lgStops: { en: 'Their current PIN stops working at once.', hi: 'उनका अभी का PIN तुरंत बंद हो जाएगा।' },
    lgMake: { en: 'Make a new PIN', hi: 'नया PIN बनाएँ' },
    lgWorking: { en: 'Working', hi: 'हो रहा है' },
    lgRefused: { en: 'You cannot change this login.', hi: 'आप यह लॉगिन नहीं बदल सकते।' },
    lgFailed: { en: 'No new PIN was made. Try again when there is a signal.', hi: 'नया PIN नहीं बना। सिग्नल मिलने पर फिर कोशिश करें।' },
    lgMaybe: { en: 'No answer came. It may be done already. Press again to be sure.', hi: 'जवाब नहीं आया। काम शायद हो चुका है। पक्का करने के लिए फिर दबाएँ।' },
    lgNoAnswer: { en: 'No answer came', hi: 'जवाब नहीं आया' },
    lgPinMaybe: { en: '{0}\'s new PIN may already be working. Try again to see it.', hi: '{0} का नया PIN शायद चालू हो चुका है। देखने के लिए फिर कोशिश करें।' },
    lgAgain: { en: 'Try again', hi: 'फिर कोशिश करें' },
    lgBusMaybe: { en: 'The PINs may be made, but nobody has seen them.', hi: 'PIN शायद बन चुके हैं, पर किसी ने देखे नहीं।' },
    lgEach: { en: 'Open each person and press New PIN.', hi: 'हर व्यक्ति को खोलें और नया PIN दबाएँ।' },
    lgBusRow: { en: 'Make PINs for this bus ({0})', hi: 'इस बस के PIN बनाएँ ({0})' },
    lgBusQ: { en: 'Make PINs for {0} people on {1}?', hi: '{1} के {0} लोगों के PIN बनाएँ?' },
    lgBusQ1: { en: 'Make a PIN for {0} on {1}?', hi: '{1} पर {0} का PIN बनाएँ?' },
    lgOnce: { en: 'Each PIN is shown once.', hi: 'हर PIN एक ही बार दिखेगा।' },
    lgMakeAll: { en: 'Make the PINs', hi: 'PIN बनाएँ' },
    lgPinT: { en: 'New PIN', hi: 'नया PIN' },
    lgBusT: { en: 'PINs for {0}', hi: '{0} के PIN' },
    lgShown: { en: 'Shown once. Tell {0} now or write it down.', hi: 'एक ही बार दिखेगा। {0} को अभी बताएँ या लिख लें।' },
    lgDone: { en: 'Done', hi: 'हो गया' },
    lgNotMade: { en: 'Not made', hi: 'नहीं बना' },
    lgNotMadeN: { en: '{0} not made. Open that person and press New PIN.', hi: '{0} नहीं बने। उस व्यक्ति को खोलें और नया PIN दबाएँ।' },
    lgCloseQ: { en: 'Close without the PIN?', hi: 'PIN के बिना बंद करें?' },
    lgCloseMsg: { en: 'You cannot see it again. You would have to make a new one.', hi: 'यह फिर नहीं दिखेगा। नया बनाना पड़ेगा।' },
    lgKeep: { en: 'Keep it open', hi: 'खुला रखें' },
    lgClose: { en: 'Close', hi: 'बंद करें' },
    lgStaff: { en: 'Staff logins', hi: 'स्टाफ़ लॉगिन' },
    lgCount: { en: '{0} logins', hi: '{0} लॉगिन' },
    lgYou: { en: '{0}, you', hi: '{0}, आप' },
    lgAdd: { en: 'Add a login', hi: 'लॉगिन जोड़ें' },
    lgNew: { en: 'New login', hi: 'नया लॉगिन' },
    lgRole: { en: 'Role', hi: 'काम' },
    lgPin: { en: 'PIN', hi: 'PIN' },
    lgPinPh: { en: '4 digits', hi: '4 अंक' },
    lgAddSave: { en: 'Add the login', hi: 'लॉगिन जोड़ें' },
    lgNeedRole: { en: 'Choose the role', hi: 'काम चुनें' },
    lgNeedPin: { en: 'Type a 4-digit PIN', hi: '4 अंकों का PIN लिखें' },
    lgAdded: { en: 'Login added for {0}', hi: '{0} का लॉगिन जुड़ गया' },
    lgEasy: { en: 'This PIN is too easy to guess. Choose another.', hi: 'यह PIN आसानी से पहचाना जा सकता है। दूसरा चुनें।' },
    lgDelete: { en: 'Delete this login', hi: 'यह लॉगिन हटाएँ' },
    lgDeleteQ: { en: 'Delete {0}\'s login?', hi: '{0} का लॉगिन हटाएँ?' },
    lgDeleteMsg: { en: 'They cannot sign in any more. Their past work stays.', hi: 'वे अब लॉगिन नहीं कर पाएँगे। उनका पुराना काम रहेगा।' },
    lgDeleted: { en: 'Login deleted', hi: 'लॉगिन हटाया गया' },
    lgWasDel: { en: '{0}\'s login was deleted. Only the owner can bring it back.', hi: '{0} का लॉगिन हटाया जा चुका है। इसे सिर्फ़ मालिक वापस ला सकते हैं।' },
    lgOnlyOwner: { en: 'Only the owner can bring back a deleted login.', hi: 'हटाया गया लॉगिन सिर्फ़ मालिक वापस ला सकते हैं।' },
    lgSaveName: { en: 'Save the name', hi: 'नाम सहेजें' },
    lgNameSaved: { en: 'Name saved', hi: 'नाम सहेजा गया' },
    lgNoStaff: { en: 'No staff logins yet', hi: 'अभी कोई स्टाफ़ लॉगिन नहीं' },
    /* not in the spec's table, needed by it: the singular count (UI 3.4 "every count string has a singular"), the
       "Name" label and its hint (UI 6.5 names the hints but gives no id for this one), and the three seat names */
    lgCount1: { en: '1 login', hi: '1 लॉगिन' },
    lgName: { en: 'Name', hi: 'नाम' },
    lgNeedName: { en: 'Type the name', hi: 'नाम लिखें' },
    lgSeat1: { en: 'Driver 1', hi: 'ड्राइवर 1' },
    lgSeat2: { en: 'Driver 2', hi: 'ड्राइवर 2' },
    lgSeatC: { en: 'Conductor', hi: 'कंडक्टर' }
  });

  /* ===== small lookups ===================================================================================== */

  function K() { return root.Kit; }
  function A() { return root.App; }
  function esc(s) { return K().esc(s); }
  function w(id, a) { return W.t(id, a); }
  function live(x) { return !!x && !x._deleted; }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function doc() { return root.document || null; }

  var ROLE_WORD = { owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice' };
  function roleWord(r) { return ROLE_WORD[String(r)] ? w(ROLE_WORD[String(r)]) : String(r || ''); }

  /* the staff register's groups, in this order (UI 6.5); crew are not listed */
  var STAFF_ORDER = ['owner', 'supervisor', 'crewmanager', 'store', 'mechanic', 'office'];
  var SUPERVISOR_MANAGES = ['store', 'mechanic', 'driver', 'conductor'];
  var ADD_OWNER = ['supervisor', 'crewmanager', 'store', 'mechanic', 'office'];
  var ADD_SUPERVISOR = ['store', 'mechanic'];

  /* ===== who may act on whom (mirrors sync_server.py; the server stays the judge) ========================= */

  function mayPin(role, targetRole, targetId, selfId) {
    if (targetId === undefined || targetId === null || String(targetId) === String(selfId)) return false;
    if (role === 'owner') return STAFF_ORDER.indexOf(String(targetRole)) >= 0 || SUPERVISOR_MANAGES.indexOf(String(targetRole)) >= 0;
    return role === 'supervisor' && SUPERVISOR_MANAGES.indexOf(String(targetRole)) >= 0;
  }
  function mayRename(role, targetRole) {
    if (role === 'owner') return true;
    return role === 'supervisor' && String(targetRole) !== 'owner';
  }
  function mayDelete(role, targetId, selfId) { return role === 'owner' && String(targetId) !== String(selfId); }
  function addRoles(role) { return role === 'owner' ? ADD_OWNER.slice() : (role === 'supervisor' ? ADD_SUPERVISOR.slice() : []); }

  /* ===== the PIN ============================================================================================ */

  /* The old app's list (v2/screens/people.js EASY_PINS): the server refuses these as "choose a different PIN". */
  var EASY_PINS = ['0001', '0002', '0003', '0010', '0123', '1234', '2345', '3456', '4567', '5678', '6789', '9876', '4321'];
  /* floor(2^32 / 10000) * 10000: a draw at or above it is thrown away, so every PIN is as likely as every other */
  var LIMIT = 4294960000;

  /* Four digits from crypto.getRandomValues, or null. There is no other source: no Math.random, ever. */
  function freshPin() {
    var c = root.crypto, i, a, pin;
    if (!c || typeof c.getRandomValues !== 'function') return null;
    for (i = 0; i < 60; i++) {
      a = new Uint32Array(1);
      c.getRandomValues(a);
      if (a[0] >= LIMIT) continue;
      pin = String(a[0] % 10000);
      while (pin.length < 4) pin = '0' + pin;
      if (EASY_PINS.indexOf(pin) === -1 && !/^(\d)\1{3}$/.test(pin)) return pin;
    }
    return null;
  }

  /* Make a PIN and send it; a server 400 is "choose a different PIN" (a demo or the old shared one), so make another.
     Three tries, as v2 does. One sent before and not answered goes again, the same one (`asked`): with another in its
     place the person would be locked out if the first request reached the server after this one. Resolves the PIN;
     rejects with the server's error (the caller reads only its status). */
  function setPinFor(ctx, userId) {
    var pins = askedBy(ctx).pins, id = String(userId);
    var attempt = function (left) {
      var made = pins[id] || freshPin();
      if (!made) return Promise.reject(new Error('no random'));
      return Promise.resolve(root.Sync.setPin(id, made)).then(function () { delete pins[id]; return made; }, function (e) {
        var msg = String(e && e.message);
        if (e && e.unsure) pins[id] = made;
        else if (/setPin 40[04]/.test(msg)) delete pins[id];
        if (left > 1 && /setPin 400/.test(msg)) return attempt(left - 1);
        throw e;
      });
    };
    return attempt(3);
  }

  /* The one place a PIN on the screen is held. Set when pinOnce draws, nulled by its onClose. */
  var shown = null;

  function pinCardHtml(pin) { return '<div class="lg-pin">' + esc(pin) + '</div>'; }

  /* pinOnce (UI 6.3). data is { one: { id, name, role, pin } } or { batch: { reg, rows: [{ id, name, seat, pin, gone }] } };
     `gone` is a login that was deleted (letGo). A list with no PIN on it closes without asking. */
  function openPin(data) {
    var k = K(), body, title, nm, held = !!data.one;
    if (data.one) {
      nm = data.one.name;
      title = w('lgPinT');
      body = '<div class="lg-who">' + k.avatar({ id: data.one.id, name: nm, size: 64 }) + '<h3 class="pf-name">' + esc(nm) + '</h3><p class="pf-role">' +
        esc(roleWord(data.one.role)) + '</p></div>' + pinCardHtml(data.one.pin) + '<p class="k-foot lg-foot">' + esc(w('lgShown', [nm])) + '</p>';
    } else {
      title = data.batch.title || w('lgBusT', [data.batch.reg]);
      var missed = 0, gone = 0;
      body = k.group({
        rows: data.batch.rows.map(function (r) {
          if (r.pin) held = true;
          else if (r.gone) gone++;
          else missed++;
          return k.row({ avatar: { id: r.id, name: r.name }, title: r.name, sub: r.seat || undefined,
            right: r.pin ? { html: '<span class="lg-pin-s">' + esc(r.pin) + '</span>' } : { text: w(r.gone ? 'lgDeleted' : 'lgNotMade'), tone: 'red' } });
        }),
        foot: [missed ? w('lgNotMadeN', [missed]) : '', gone ? w('lgOnlyOwner') : ''].join(' ').trim() || undefined
      });
    }
    shown = data;
    var go = function () {
      var h = k.sheet.open({
        name: 'pinOnce', modal: true, detent: 'large', title: title, body: body,
        actions: [k.button({ label: w('lgDone'), act: 'lgPinDone' })],
        confirmClose: held ? { title: w('lgCloseQ'), body: w('lgCloseMsg'), cancel: w('lgKeep'), ok: w('lgClose') } : undefined,
        onClose: function () { shown = null; }
      });
      k.on(h.el, 'lgPinDone', function () { h.close(); });
      body = null;
    };
    /* The kit holds two sheets at most and a third overwrites the second's content, which here would draw the PIN
       inside another sheet that nothing ever clears. With two already up, the top one closes first. */
    var d = doc();
    if (d && d.querySelectorAll && d.querySelectorAll('.k-sheet').length >= 2) {
      k.sheet.close();
      root.setTimeout(go, 300);
    } else go();
  }

  /* ===== asked for, and not answered yet =================================================================== */

  /* No answer is not a no (`unsure`, v2/sync.js loginCall): what was asked for may have been done. So it is kept until
     the server has answered, and pressing again asks for the same thing once more and not for a second one. It is the
     person's who asked: held in this closure, for nobody else, and gone with the page.
     `keys` has the key of each new login, by role and name: random, and the server makes one login for one key. The
     form it was made for keeps it as long as it is open. Another form for the same name and role is the same login
     asked for again for ten minutes; after that the list has it, and this is somebody else of that name.
     `pins` has the new PIN of a login, by its id: it may be working by now, and nobody has seen it. */
  var asked = { by: '', keys: {}, pins: {} };
  var KEY_MS = 600000;
  function askedBy(ctx) {
    var me = selfId(ctx);
    if (asked.by !== me) asked = { by: me, keys: {}, pins: {} };
    return asked;
  }
  /* 128 random bits, or undefined where there is no random source: then the login is asked for without one, as v2 does. */
  function freshKey() {
    var c = root.crypto, a, i, s = '';
    if (!c || typeof c.getRandomValues !== 'function') return undefined;
    a = new Uint32Array(4);
    c.getRandomValues(a);
    for (i = 0; i < 4; i++) s += ('0000000' + a[i].toString(16)).slice(-8);
    return s;
  }
  function keyFor(keys, id, form) {
    var k = keys[id], now = Date.now();
    if (!k || (k.form !== form && now - k.at > KEY_MS)) k = keys[id] = { key: freshKey() };
    k.form = form; k.at = now;
    return k.key;
  }

  /* ===== the row that says "Working" ======================================================================= */

  var busy = false;
  /* Whose PIN is being asked for: { login: id }, or a bus's { bus: id, n: how many }. A login's own records are saved
     before the server is asked, and the sheet it was pressed in is drawn again for that save: the row that said "Working"
     went within a moment, and until the answer, 25 seconds on a bad line, there was a New PIN that did nothing, and in a
     bus's sheet no row at all (25 Dec 2026). The rows of a sheet drawn meanwhile say it from here. */
  var making = null;

  /* The end of a call that `busy` stood for: `undo` puts its row back, and a row that was drawn meanwhile is drawn once
     more. False when whoever asked is not the one signed in here any more. The answer can come seconds later, and a PIN is
     not for who has the phone by then. */
  function over(ctx, undo) {
    busy = false; making = null; undo();
    if (selfId(A().context(false)) !== selfId(ctx)) return false;
    ctx.redraw();
    return true;
  }
  function atWork(key, id) { return making && making[key] === String(id) && !offline() ? w('lgWorking') : null; }

  /* A slot row opens a sheet function, which is handed no element: the tapped row is the focused one, until a dialog
     takes the focus. Sheets in this file pass their own element. */
  function tapped() {
    var d = doc(), a = d && d.activeElement;
    return a && a.classList && a.classList.contains('k-row') ? a : null;
  }
  /* Returns a function that puts the row back. */
  function working(el) {
    var d = doc();
    if (!el || !el.setAttribute) return function () {};
    var r = el.querySelector('.k-row-r'), made = null, was = null;
    if (r) { was = r.innerHTML; r.textContent = w('lgWorking'); }
    else { made = d.createElement('span'); made.className = 'k-row-r'; made.textContent = w('lgWorking'); el.insertBefore(made, el.querySelector('.k-chev')); }
    el.setAttribute('aria-disabled', 'true');
    return function () {
      el.removeAttribute('aria-disabled');
      if (made && made.parentNode) made.parentNode.removeChild(made);
      else if (r && was !== null) r.innerHTML = was;
    };
  }

  /* Why a call did not go through: the server refused it, nobody can say whether it was done (`unsure`: no answer came,
     v2/sync.js loginCall), or it was not. */
  function refused(e) { return /\b403\b|forbidden|only the owner/.test(String(e && e.message)); }
  function refusedOrFailed(e, refusedId, failedId) { return w(refused(e) ? refusedId : e && e.unsure ? 'lgMaybe' : failedId); }

  /* ===== the login of a crew person ======================================================================== */

  function usersOf(ctx) { return ctx.rows('users').filter(live); }
  function userById(ctx, id) {
    var us = usersOf(ctx), i;
    for (i = 0; i < us.length; i++) if (String(us[i].id) === String(id)) return us[i];
    return null;
  }
  /* a crew person's login is the users row with their userId, and a login made for one takes the person's own id */
  function loginIdOf(d) { return String(d.userId || d.id); }
  function crewRole(d) { return d && d.crewRole === 'conductor' ? 'conductor' : 'driver'; }
  function loginOf(ctx, d) { return userById(ctx, loginIdOf(d)); }
  /* While the first copy of the data is arriving (app.js ctx.arriving) somebody with no login here may only be one whose
     login has not come: nobody is said to have none, and none is offered to be made. */
  function arriving(ctx) { return ctx.arriving ? ctx.arriving() : ''; }
  function personOf(ctx, id) {
    var ds = ctx.rows('drivers'), i;
    for (i = 0; i < ds.length; i++) if (live(ds[i]) && String(ds[i].id) === String(id)) return ds[i];
    return null;
  }

  /* ===== flows ============================================================================================== */

  /* New PIN for one login: the dialog, then givePin. `el` is the row to mark. */
  function newPinFlow(ctx, user, el) {
    if (busy) return;
    var who = { id: String(user.id), name: String(user.name || user.id), role: user.role }, row = el || tapped();
    K().dialog({ title: w('lgNewQ', [who.name]), body: w('lgStops'), ok: w('lgMake'), danger: true }).then(function (yes) {
      if (yes) givePin(ctx, who, row);
    });
  }

  /* The PIN made here and sent, then pinOnce. A crew login whose users row has synced but whose server account was never
     made answers setPin with 404: that is registerRoster's job (it makes the account and hands the PIN back), as v2's
     mintPins does for them. */
  function givePin(ctx, who, row) {
    if (busy) return;
    if (offline()) { K().toast(w('shOffline')); return; }
    busy = true; making = { login: String(who.id) };
    var undo = working(row);
    setPinFor(ctx, who.id).then(function (pin) {
      if (over(ctx, undo)) openPin({ one: { id: who.id, name: who.name, role: who.role, pin: pin } });
    }, function (e) {
      if (!over(ctx, undo)) return;
      var crew = who.role === 'driver' || who.role === 'conductor';
      if (crew && /setPin 404/.test(String(e && e.message)) && root.Sync && typeof root.Sync.registerRoster === 'function') {
        host = null;
        rosterFlow(ctx, [], [who], [who], row);
      } else if (askedBy(ctx).pins[who.id] && !refused(e)) noAnswer(ctx, who, row);
      else K().toast(refusedOrFailed(e, 'lgRefused', 'lgFailed'));
    });
  }

  /* A PIN was sent, or a first one asked for, and no answer came: it may be working by now, and nobody has seen it. A
     dialog and not a toast, which is gone in three seconds, because somebody may be locked out until this is done. */
  function noAnswer(ctx, who, row) {
    K().dialog({ title: w('lgNoAnswer'), body: w('lgPinMaybe', [who.name]), cancel: w('lgClose'), ok: w('lgAgain') }).then(function (yes) {
      if (yes) givePin(ctx, who, row);
    });
  }

  /* The login records of a crew person with none, written the way the old app's createCrewLogins writes them (and
     in its order): a synced `users` row { id, name, role }, then drivers.userId. They have to reach the server
     BEFORE registerRoster: the server finds a crew member's record by `drivers.userId` === their login
     (_crew_record_for), and without it their gate checks and trip writes are refused. `make` is [{ d, id, role }]. */
  function writeLogins(ctx, make) {
    var chain = Promise.resolve();
    make.forEach(function (m) {
      chain = chain.then(function () {
        return userById(ctx, m.id) ? null : ctx.write('users', { id: m.id, name: String(m.d.name || m.d.id), role: m.role });
      }).then(function () {
        var rec = {}, k;
        for (k in m.d) if (Object.prototype.hasOwnProperty.call(m.d, k)) rec[k] = m.d[k];
        rec.userId = m.id;
        return ctx.write('drivers', rec);
      });
    });
    return chain.then(function () {
      var s = root.Sync;
      /* push now; a failed push is not a failed login, the outbox still holds both rows and sends them next */
      return (make.length && s && typeof s.tick === 'function') ? Promise.resolve(s.tick()).then(function () {}, function () {}) : null;
    });
  }

  /* A LOGIN THAT WAS DELETED is the owner's to bring back (sync_server.py _guard_undelete). For anybody else the server
     refuses the users row written above, makes no PIN, and names the login in its answer's `deleted`, so "try again"
     would be untrue however often they did. The refused row is let go here: kept, this device alone would say "Signs in
     as", and a change that can never be taken would sit in Not sent. The owner's row does bring a login back, so one
     still named to the owner is only a row that has not reached the server yet. Resolves { id: true }; never rejects. */
  function letGo(ctx, r) {
    var s = root.Sync, gone = {}, none = function () {}, chain = Promise.resolve();
    var ids = ctx.role === 'owner' ? [] : ((r && r.deleted) || []).map(String);
    ids.forEach(function (id) {
      gone[id] = true;
      if (typeof s.discard === 'function') chain = chain.then(function () { return s.discard('users|' + id); }).then(none, none);
    });
    if (ids.length && typeof ctx.load === 'function') chain = chain.then(function () { return ctx.load(['users']); }).then(none, none);
    return chain.then(function () { return gone; });
  }

  /* writeLogins, then registerRoster; the PINs come back once, keyed by login id, and `gone` says whose login was deleted.
     `people` are the ones asked for and come first in `roster`; `row` is the one to mark. When it fails the login
     records are there all the same, so what this was pressed on would do nothing now, and New PIN is the way on: it
     makes the login too where the server has none, and where only the answer is lost it gives a PIN in place of the one
     nobody has seen. Either way the answer can come seconds later, with another row of the sheet being pressed by then:
     what it draws waits for that press (kit.js afterPress). */
  function rosterFlow(ctx, make, roster, people, row, title, bus) {
    if (busy) return;
    busy = true; making = bus ? { bus: String(bus.id), n: people.length } : { login: String(people[0].id) };
    var undo = working(row);
    writeLogins(ctx, make).then(function () { return root.Sync.registerRoster(roster); }).then(function (r) {
      return letGo(ctx, r).then(function (gone) { K().afterPress(function () {
        if (!over(ctx, undo)) return;
        refreshHost(ctx);
        showMade(ctx, people, (r && r.pins) || {}, gone, title);
      }); });
    }, function (e) { K().afterPress(function () {
      if (!over(ctx, undo)) return;
      var el = refreshHost(ctx), unsure = !!(e && e.unsure);
      if (people.length > 1) K().note(unsure ? { title: w('lgNoAnswer'), lines: [w('lgBusMaybe'), w('lgEach')] } : { title: w('lgFailed'), lines: [w('lgEach')] });
      else if (unsure) noAnswer(ctx, roster[0], el ? el.querySelector('[data-control="person-signin"]') : row);
      else K().toast(w('lgFailed'));
    }); });
  }

  /* The sheet a row was tapped in (a person's, a bus's), taken down as it is tapped: by the time the answer comes
     somebody else's may be open, which has the same name. On the desk it is the pane, which is not on the kit's stack. */
  var host = null;
  function hostOf(name, args) {
    var d = doc(), top = K().sheet.top && K().sheet.top();
    return { name: name, args: args, top: top, el: top ? top.el : d && d.querySelector('.dk-d') };
  }
  /* It is drawn again from its own spec, so it shows the login that now exists instead of "Make a PIN". Best effort: the
     screen behind is redrawn by the write. Returns its element. */
  function refreshHost(ctx) {
    try {
      var h = host;
      host = null;
      if (!h || !h.el || h.el.getAttribute('data-sheet') !== h.name) return null;
      var fn = root.App && root.App.registry().sheets[h.name];
      var sp = fn ? fn(h.args, ctx) : null;
      if (sp && sp.body) {
        if (h.top) h.top.update(sp.body);
        else h.el.querySelector('.k-sheet-body').innerHTML = sp.body;
        return h.el;
      }
    } catch (e) { /* the sheet stays as it was */ }
    return null;
  }

  /* Show what registerRoster returned: the people asked for, in order, and then anyone else whose PIN it reset (crew
     still on the old shared PIN get a fresh one on every call, and this is the only time it exists). One person and
     nobody else is the single card; anything more is the list. `gone`: whose login was deleted (letGo). */
  function showMade(ctx, asked, pins, gone, title) {
    var have = {}, extra = [];
    asked.forEach(function (a) { have[String(a.id)] = true; });
    Object.keys(pins || {}).forEach(function (id) { if (!have[id] && pins[id]) extra.push(id); });
    if (asked.length === 1 && !extra.length && !title) {
      var a = asked[0];
      if (pins[a.id]) openPin({ one: { id: a.id, name: a.name, role: a.role, pin: String(pins[a.id]) } });
      else K().toast(gone[a.id] ? w('lgWasDel', [a.name]) : w('lgFailed'));
      return;
    }
    var rows = asked.map(function (a) { return { id: a.id, name: a.name, seat: a.seat, pin: pins[a.id] ? String(pins[a.id]) : '', gone: !!gone[a.id] }; });
    extra.forEach(function (id) {
      var u = userById(ctx, id);
      rows.push({ id: id, name: String((u && u.name) || id), seat: u ? roleWord(u.role) : '', pin: String(pins[id]) });
    });
    openPin({ batch: { reg: '', title: title || w('lgPinT'), rows: rows } });
  }

  function deny(title) {
    return { title: title, detent: 'medium', body: K().empty({ icon: 'lock', title: w('shNoOpen'), sub: w('shAsk') }) };
  }
  function offlineRow() {
    return K().row({ icon: { name: 'cloud-off', tone: 'grey' }, title: { html: '<span class="k-muted">' + esc(w('shOffline')) + '</span>' } });
  }

  /* slot sheet: New PIN on a person's login (no sheet of its own: the dialog is the whole step) */
  function newPinSheet(args, ctx) {
    if (!ctx.can('manageCrewLogins')) return deny(w('lgNewPin'));
    if (offline()) { K().toast(w('shOffline')); return null; }
    var u = userById(ctx, args && args.id);
    if (!u || !mayPin(ctx.role, u.role, u.id, ctx.user && ctx.user.id)) return deny(w('lgNewPin'));
    newPinFlow(ctx, u, null);
    return null;
  }

  /* The login id a new login takes: the old app's 'u-' + the person's id (createCrewLogins), so every crew login in
     the fleet is spelled alike. */
  function mintIdOf(d) { return d.userId ? String(d.userId) : 'u-' + d.id; }

  /* slot sheet: "Make a PIN for {name}" (D5): the login records, a one-person registerRoster, then pinOnce */
  function makeOneSheet(args, ctx) {
    if (!ctx.can('manageCrewLogins')) return deny(w('lgHead'));
    if (offline()) { K().toast(w('shOffline')); return null; }
    var d = personOf(ctx, args && args.id);
    if (!d || loginOf(ctx, d)) return null;
    var who = { id: mintIdOf(d), name: String(d.name || d.id), role: crewRole(d) };
    host = hostOf('person', { id: String(d.id) });
    rosterFlow(ctx, [{ d: d, id: who.id, role: who.role }], [who], [who], tapped());
    return null;
  }

  /* the seat-holders of a bus who have no login, in seat order */
  function busNeeds(ctx, bus) {
    var S = root.Seats, out = [];
    if (!S || !bus) return out;
    var seats = S.of(ctx.rows('drivers').filter(live)).bus(bus.id);
    [['d1', 'lgSeat1'], ['d2', 'lgSeat2'], ['con', 'lgSeatC']].forEach(function (s) {
      var d = seats[s[0]];
      if (d && !loginOf(ctx, d)) out.push({ d: d, seat: s[1] });
    });
    return out;
  }

  /* The seat-holders who have a login row: the server may still have no account for them (their row synced, the
     account was never made), and registerRoster makes it and skips the ones that exist, as v2's mintPins sends the
     whole bus. Their PINs come back only when one was made or reset, and then show among the others. */
  function busHeld(ctx, bus) {
    var S = root.Seats, out = [];
    if (!S || !bus) return out;
    var seats = S.of(ctx.rows('drivers').filter(live)).bus(bus.id);
    ['d1', 'd2', 'con'].forEach(function (k) {
      var d = seats[k], u = d ? loginOf(ctx, d) : null;
      if (u && (u.role === 'driver' || u.role === 'conductor')) out.push({ id: String(u.id), name: String(u.name || d.name || u.id), role: String(u.role) });
    });
    return out;
  }

  /* slot sheet: "Make PINs for this bus": the dialog, the login records, registerRoster, then pinOnce */
  function busPinsSheet(args, ctx) {
    if (!ctx.can('manageCrewLogins')) return deny(w('lgHead'));
    if (offline()) { K().toast(w('shOffline')); return null; }
    var bus = null;
    ctx.rows('buses').forEach(function (b) { if (live(b) && String(b.id) === String(args && args.busId)) bus = b; });
    var need = busNeeds(ctx, bus);
    if (!need.length) return null;
    var reg = String(bus.regNo || bus.id), n = need.length;
    var row = tapped(), from = hostOf('bus', { id: String(bus.id) });
    K().dialog({
      title: n === 1 ? w('lgBusQ1', [String(need[0].d.name || need[0].d.id), reg]) : w('lgBusQ', [n, reg]),
      body: w('lgOnce'), ok: w('lgMakeAll')
    }).then(function (yes) {
      if (!yes) return;
      if (offline()) { K().toast(w('shOffline')); return; }
      var people = need.map(function (x) { return { d: x.d, id: mintIdOf(x.d), role: crewRole(x.d), name: String(x.d.name || x.d.id), seat: w(x.seat) }; });
      var roster = people.map(function (a) { return { id: a.id, name: a.name, role: a.role }; }).concat(busHeld(ctx, bus));
      host = from;
      rosterFlow(ctx, people, roster, people, row, w('lgBusT', [reg]), bus);
    });
    return null;
  }

  /* ===== sheet plumbing ===================================================================================== */

  /* redraw a part of an open sheet when the connection comes or goes; the listener is removed in onClose */
  function watchOnline(redraw) {
    var r = root, draw = function () { K().afterPress(redraw); };      // not under a press (kit.js)
    if (!r.addEventListener) return function () {};
    r.addEventListener('online', draw);
    r.addEventListener('offline', draw);
    return function () { r.removeEventListener('online', draw); r.removeEventListener('offline', draw); };
  }
  /* The same for a form. The signal going takes its boxes away, and the signal coming back draws them again out of what
     was typed (each form's own `form`). The cursor is not in the markup: it goes back to where it was, so that whoever
     was typing can type on, unless they have gone somewhere else meanwhile. */
  function watchForm(h, form, acts) {
    var at = null;
    return watchOnline(function () {
      var d = root.document, on = d && d.activeElement;
      if (on && /^lg-(name|pin)$/.test(on.id) && h.el.contains(on)) at = { id: on.id, from: on.selectionStart, to: on.selectionEnd };
      h.update(form()); setAct(h, acts());
      var box = at && h.el.querySelector('#' + at.id);
      if (!box) return;                                          // no signal yet: the place is kept until the box is back
      if (!d.activeElement || d.activeElement === d.body) { box.focus({ preventScroll: true }); box.setSelectionRange(at.from, at.to); }
      at = null;
    });
  }
  function setAct(h, html) {
    var a = h && h.el && h.el.querySelector ? h.el.querySelector('.k-sheet-act') : null;
    if (a) a.innerHTML = html;
  }
  function setLine(h, which, text) {
    var l = h && h.el && h.el.querySelector ? h.el.querySelector('.k-sheet-' + which) : null;
    if (l) l.textContent = text;
  }

  /* what the reader has seen change this session, until the next pull says the same: a rename, a delete, a new login */
  var seen = { names: {}, gone: {}, added: [] };
  var redrawList = null;

  function staffRows(ctx) {
    var out = [], have = {};
    usersOf(ctx).forEach(function (u) {
      have[String(u.id)] = true;
      if (seen.gone[String(u.id)]) return;
      out.push({ id: String(u.id), name: String(seen.names[String(u.id)] || u.name || u.id), role: String(u.role) });
    });
    seen.added.forEach(function (u) { if (!have[u.id] && !seen.gone[u.id]) out.push({ id: u.id, name: String(seen.names[u.id] || u.name), role: u.role }); });
    return out.filter(function (u) { return STAFF_ORDER.indexOf(u.role) >= 0; });
  }

  /* ===== staffLogins (UI 6.5) =============================================================================== */

  function staffListBody(ctx, limit) {
    var k = K(), me = ctx.user ? String(ctx.user.id) : '', off = offline();
    var rows = staffRows(ctx), html = '', drawn = 0, left = 0;
    if (off) html += k.group({ rows: [offlineRow()] });
    if (!rows.length) return html + (arriving(ctx) ? k.skeleton(4) : k.empty({ icon: 'key', title: w('lgNoStaff') }));
    STAFF_ORDER.forEach(function (role) {
      var mine = rows.filter(function (u) { return u.role === role; }).sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      var shownRows = [];
      mine.forEach(function (u) {
        if (drawn >= limit) { left++; return; }
        drawn++;
        var act = !off && (mayPin(ctx.role, u.role, u.id, me) || mayRename(ctx.role, u.role));
        var o = { avatar: { id: u.id, name: u.name }, title: u.id === me ? w('lgYou', [u.name]) : u.name, sub: roleWord(u.role) };
        if (act) { o.act = 'lgStaffOpen'; o.args = u.id; o.chevron = true; o.control = 'lg-staff-row'; }
        shownRows.push(k.row(o));
      });
      if (shownRows.length) html += k.group({ head: roleWord(role), rows: shownRows });
    });
    if (left) html += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="lgMore"><span>' + esc(w('shMore', [left])) + '</span></button>';
    return html;
  }

  function staffActions(ctx) {
    if (offline() || !ctx.can('manageStaff') || !addRoles(ctx.role).length) return '';
    return K().button({ label: w('lgAdd'), act: 'lgAddOpen', control: 'lg-add' });
  }

  function staffSpec(args, ctx) {
    var k = K();
    if (!ctx.can('manageStaff')) return deny(w('lgStaff'));
    var limit = 200, off = null, opened = false;
    function sub() { var n = staffRows(ctx).length; return arriving(ctx) || (n === 1 ? w('lgCount1') : w('lgCount', [n])); }
    return {
      name: 'staffLogins', title: w('lgStaff'), sub: sub(), detent: 'large',
      body: staffListBody(ctx, limit),
      actions: staffActions(ctx) ? [staffActions(ctx)] : undefined,
      onOpen: function (h) {
        var draw = function () {
          h.update(staffListBody(ctx, limit));
          setAct(h, staffActions(ctx));
        };
        if (off) off();
        off = watchOnline(draw);
        var again = function () {
          draw();
          setLine(h, 'sub', sub());
        };
        redrawList = function () { k.afterPress(again); };      // the answer about a login can come after its sheet was left
        /* The desk opens it again when the sheet over it closes, from the list it was first drawn with (desk.js showTop):
           a name saved, a login added or deleted since then was not in it until the list was opened anew. */
        if (opened) again();
        opened = true;
        k.on(h.el, 'lgStaffOpen', function (b) { ctx.open('lgStaff', { id: String(b.args) }, b); });
        k.on(h.el, 'lgAddOpen', function (b) { ctx.open('lgAdd', undefined, b); });
        k.on(h.el, 'lgMore', function () { limit += 200; draw(); });
      },
      onClose: function () { if (off) off(); off = null; redrawList = null; }
    };
  }

  /* ===== lgStaff: one login ================================================================================= */

  function staffOneSpec(args, ctx) {
    var k = K(), me = ctx.user ? String(ctx.user.id) : '';
    var u = null;
    staffRows(ctx).forEach(function (x) { if (x.id === String(args && args.id)) u = x; });
    if (!ctx.can('manageStaff') || !u) return deny(w('lgStaff'));
    var pin = mayPin(ctx.role, u.role, u.id, me), ren = mayRename(ctx.role, u.role), del = mayDelete(ctx.role, u.id, me);
    if (!pin && !ren) return deny(u.name);
    var off = null;
    var draw = function () {
      if (offline()) return k.group({ rows: [offlineRow()] });
      var rows = [];
      if (pin) rows.push(k.row({ icon: { name: 'key', tone: 'grey' }, title: w('lgNewPin'), act: 'lgNewPinGo', chevron: true, control: 'lg-newpin' }));
      if (ren) rows.push(k.row({ icon: { name: 'person', tone: 'grey' }, title: w('lgRename'), act: 'lgRenameGo', chevron: true, control: 'lg-rename' }));
      var out = k.group({ rows: rows });
      if (del) out += k.group({ rows: [k.row({ title: { html: '<span class="fl-danger">' + esc(w('lgDelete')) + '</span>' }, act: 'lgDeleteGo', control: 'lg-delete' })] });
      return out;
    };
    return {
      name: 'lgStaff', title: u.name, sub: roleWord(u.role), detent: 'large', body: draw(),
      onClose: function () { if (off) off(); off = null; },
      onOpen: function (h) {
        if (off) off();
        off = watchOnline(function () { h.update(draw()); });
        staffRows(ctx).forEach(function (x) { if (x.id === u.id) u = x; });      // renamed in a sheet over this one: as above
        setLine(h, 'title', u.name);
        k.on(h.el, 'lgNewPinGo', function (b) { newPinFlow(ctx, { id: u.id, name: u.name, role: u.role }, b); });
        k.on(h.el, 'lgRenameGo', function (b) { ctx.open('lgRename', { id: u.id }, b); });
        k.on(h.el, 'lgDeleteGo', function (b) {
          k.dialog({ title: w('lgDeleteQ', [u.name]), body: w('lgDeleteMsg'), ok: w('lgDelete'), danger: true }).then(function (yes) {
            if (!yes || busy) return;
            busy = true;
            var undo = working(b);
            var gone = function () {
              busy = false; undo();
              seen.gone[u.id] = true;
              k.toast(w('lgDeleted'));
              if (redrawList) redrawList();
              h.close();
            };
            Promise.resolve(root.Sync.deleteStaff(u.id)).then(gone, function (e) {
              /* no such login: it is gone, which is what was asked. The answer to the first press may have been lost. */
              if (e && e.status === 404) { gone(); return; }
              busy = false; undo();
              k.toast(refusedOrFailed(e, 'lgRefused', 'shNotSaved'));
            });
          });
        });
      }
    };
  }

  /* ===== lgRename =========================================================================================== */

  function renameSpec(args, ctx) {
    var k = K(), off = null;
    var id = String(args && args.id), cur = null;
    staffRows(ctx).forEach(function (x) { if (x.id === id) cur = x; });
    if (!cur) { var cu = userById(ctx, id); if (cu) cur = { id: id, name: String(cu.name || cu.id), role: String(cu.role) }; }
    if (!ctx.can('manageCrewLogins') || !cur || !mayRename(ctx.role, cur.role)) return deny(w('lgRename'));
    /* `val` is what the box holds and what Save sends. The box is drawn from it too: it was drawn from the old name, so a
       signal that went and came back showed the old name while Save sent the one typed before (review, 22 Dec 2026). */
    var val = cur.name, saving = false;
    var form = function () {
      return offline() ? k.group({ rows: [offlineRow()] })
        : k.group({ rows: [k.field({ id: 'lg-name', label: w('lgName'), value: val, stack: true })] });
    };
    var acts = function () {
      if (offline()) return '';
      var ok = String(val).replace(/\s+/g, ' ').replace(/^ | $/g, '') !== '';
      return k.button({ label: saving ? w('shSaving') : w('lgSaveName'), act: 'lgSaveGo', disabled: !ok || saving, hint: ok ? undefined : w('lgNeedName') });
    };
    return {
      name: 'lgRename', title: w('lgRename'), sub: cur.name, detent: 'medium', body: form(), actions: [acts()],
      onClose: function () { if (off) off(); off = null; },
      onOpen: function (h) {
        off = watchForm(h, form, acts);
        h.el.addEventListener('input', function (ev) {
          if (ev.target && ev.target.id === 'lg-name') { val = ev.target.value; setAct(h, acts()); }
        });
        k.on(h.el, 'lgSaveGo', function (b) {
          if (saving) return;
          var nm = String(val).replace(/\s+/g, ' ').replace(/^ | $/g, '');
          if (!nm) { k.shake(b); return; }
          saving = true; setAct(h, acts());
          Promise.resolve(root.Sync.renameStaff(id, nm)).then(function () {
            seen.names[id] = nm;
            k.toast(w('lgNameSaved'));
            if (redrawList) redrawList();
            h.close();
          }, function (e) {
            saving = false; setAct(h, acts());
            k.toast(refusedOrFailed(e, 'lgRefused', 'shNotSaved'));
          });
        });
      }
    };
  }

  /* ===== lgAdd ============================================================================================== */

  function addSpec(args, ctx) {
    var k = K(), off = null;
    var roles = addRoles(ctx.role);
    if (!ctx.can('manageStaff') || !roles.length) return deny(w('lgNew'));
    /* name, role and PIN are typed into this closure and nowhere else; the PIN is cleared before the sheet closes */
    var st = { name: '', role: '', pin: '', saving: false, err: '' };
    var okPin = function () { return /^\d{4}$/.test(st.pin); };
    var missing = function () {
      if (!String(st.name).replace(/\s+/g, '')) return w('lgNeedName');
      if (!st.role) return w('lgNeedRole');
      if (!okPin()) return w('lgNeedPin');
      return '';
    };
    var form = function () {
      if (offline()) return k.group({ rows: [offlineRow()] });
      return k.group({ rows: [k.field({ id: 'lg-name', label: w('lgName'), value: st.name, stack: true })] }) +
        '<div class="k-section"><h2 class="k-section-t">' + esc(w('lgRole')) + '</h2></div>' +
        k.chips({ id: 'lgRole', on: st.role, items: roles.map(function (r) { return { id: r, label: roleWord(r) }; }) }) +
        '<div class="sh-gap"></div>' +
        k.group({ rows: [k.field({ id: 'lg-pin', label: w('lgPin'), type: 'text', inputmode: 'numeric', maxlength: 4, placeholder: w('lgPinPh'), value: st.pin })] }) +
        '<p class="sh-err" id="lg-err"' + (st.err ? '' : ' hidden') + '>' + esc(st.err) + '</p>';
    };
    var acts = function () {
      if (offline()) return '';
      var m = missing();
      return k.button({ label: st.saving ? w('shSaving') : w('lgAddSave'), act: 'lgAddGo', disabled: !!m || st.saving, hint: m || undefined });
    };
    return {
      name: 'lgAdd', title: w('lgNew'), detent: 'large', body: form(), actions: [acts()],
      onClose: function () { if (off) off(); off = null; st.pin = ''; st.name = ''; st.gone = true; },
      onOpen: function (h) {
        off = watchForm(h, form, acts);
        var showErr = function (t) {
          st.err = t;
          var e = h.el.querySelector('#lg-err');
          if (e) { e.textContent = t; if (t) e.removeAttribute('hidden'); else e.setAttribute('hidden', ''); }
        };
        h.el.addEventListener('input', function (ev) {
          var t = ev.target;
          if (!t) return;
          if (t.id === 'lg-name') st.name = t.value;
          else if (t.id === 'lg-pin') {
            var digits = String(t.value).replace(/\D/g, '').slice(0, 4);
            if (digits !== t.value) t.value = digits;
            st.pin = digits;
            if (st.err) showErr('');
          } else return;
          setAct(h, acts());
        });
        k.on(h.el, 'lgRole', function (b) { st.role = String(b.args); setAct(h, acts()); });
        k.on(h.el, 'lgAddGo', function (b) {
          if (st.saving) return;
          if (missing()) { k.shake(b); return; }
          var name = String(st.name).replace(/\s+/g, ' ').replace(/^ | $/g, '');
          var keys = askedBy(ctx).keys, id = st.role + ' ' + name;
          st.saving = true; setAct(h, acts());
          if (st.err) showErr('');
          Promise.resolve(root.Sync.addStaff({ name: name, role: st.role, pin: st.pin, key: keyFor(keys, id, st) })).then(function (u) {
            delete keys[id];
            var f = h.el.querySelector('#lg-pin');
            if (f) f.value = '';
            st.pin = '';
            if (u && u.id) seen.added.push({ id: String(u.id), name: String(u.name || name), role: String(u.role || st.role) });
            k.toast(w('lgAdded', [name]));
            if (redrawList) redrawList();
            h.close();
          }, function (e) {
            st.saving = false; setAct(h, acts());
            var msg = String(e && e.message);
            if (/\b403\b/.test(msg)) k.toast(w('lgRefused'));
            /* this form's login was made, its answer lost, and the owner has deleted it since */
            else if (/\b409\b/.test(msg)) { delete keys[id]; showErr(w('lgWasDel', [name])); }
            else if (/\b400\b/.test(msg)) showErr(w('lgEasy'));
            else if (e && e.unsure && !st.gone) showErr(w('lgMaybe'));
            else k.toast(w(e && e.unsure ? 'lgMaybe' : 'shNotSaved'));
          });
        });
      }
    };
  }

  /* ===== slots and registration ============================================================================= */

  function selfId(ctx) { return ctx.user ? String(ctx.user.id) : ''; }
  var offlineTitle = function () { return { html: '<span class="k-muted">' + esc(w('shOffline')) + '</span>' }; };

  if (typeof App !== 'undefined') {
    /* the sheets each carry the control they declare; manageStaff's is Profile's own row (profile-staff) */
    App.defineSheet('staffLogins', staffSpec, { manageStaff: { id: 'lg-add', where: 'sheet:staffLogins' } });
    App.defineSheet('lgStaff', staffOneSpec, { manageCrewLogins: { id: 'lg-newpin', where: 'sheet:lgStaff' } });
    App.defineSheet('lgAdd', addSpec);
    App.defineSheet('lgRename', renameSpec);
    App.defineSheet('lgNewPin', newPinSheet);
    App.defineSheet('lgMakeOne', makeOneSheet);
    App.defineSheet('lgBusPins', busPinsSheet);

    /* personSignin: rec is the person (a drivers row). Offline, the first action row says "Needs a connection" and
       the others vanish: the slot cannot draw a row without its chevron, so that row still opens a sheet, and the
       sheet says the same in a toast. */
    var action = function (ctx, d) { var u = loginOf(ctx, d); return !u || mayPin(ctx.role, u.role, u.id, selfId(ctx)) || mayRename(ctx.role, u.role); };
    App.slot('personSignin', [
      { cap: 'manageCrewLogins', order: 10, icon: 'key',
        title: function (ctx, d) { var u = loginOf(ctx, d); return u ? w('lgSignsAs', [String(u.name || u.id)]) : arriving(ctx) || w('lgNone'); },
        sub: function (ctx, d) { var u = loginOf(ctx, d); return u ? roleWord(u.role) : null; } },
      { cap: 'manageCrewLogins', order: 20, icon: 'key', sheet: 'lgNewPin', control: 'person-signin',
        args: function (ctx, d) { return { id: loginIdOf(d) }; },
        title: function (ctx, d) {
          var u = loginOf(ctx, d);
          if (offline()) return action(ctx, d) ? offlineTitle() : null;
          return u && mayPin(ctx.role, u.role, u.id, selfId(ctx)) ? w('lgNewPin') : null;
        },
        right: function (ctx, d) { return atWork('login', loginIdOf(d)); } },
      { cap: 'manageCrewLogins', order: 30, icon: 'person', sheet: 'lgRename', control: 'person-rename',
        args: function (ctx, d) { return { id: loginIdOf(d) }; },
        title: function (ctx, d) { var u = loginOf(ctx, d); return !offline() && u && mayRename(ctx.role, u.role) ? w('lgRename') : null; } },
      { cap: 'manageCrewLogins', order: 40, icon: 'key', sheet: 'lgMakeOne', control: 'person-makepin',
        args: function (ctx, d) { return { id: String(d.id) }; },
        title: function (ctx, d) { return !offline() && !loginOf(ctx, d) && !arriving(ctx) ? w('lgMakeOne', [String(d.name || d.id)]) : null; } }
    ]);

    /* busCrew: rec is the bus; the row is gone when every seat-holder already has a login */
    App.slot('busCrew', { cap: 'manageCrewLogins', order: 10, icon: 'key', sheet: 'lgBusPins', control: 'bus-makepins',
      args: function (ctx, bus) { return { busId: String(bus.id) }; },
      title: function (ctx, bus) {
        var n = atWork('bus', bus.id) ? making.n : arriving(ctx) ? 0 : busNeeds(ctx, bus).length;
        if (!n) return null;
        return offline() ? offlineTitle() : w('lgBusRow', [n]);
      },
      right: function (ctx, bus) { return atWork('bus', bus.id); } });
  }

  var api = { freshPin: freshPin, mayPin: mayPin, mayRename: mayRename, mayDelete: mayDelete, addRoles: addRoles, isHeld: function () { return shown !== null; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
