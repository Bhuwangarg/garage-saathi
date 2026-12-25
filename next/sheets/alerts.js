/* Saathi Next -- alerts on this phone: the switch in Profile, and what a tap on an alert opens. Plain script, ES5,
 * global NextAlerts. Spec: saathi-next-follow-up-ui.md section 5. Test: test_next_alerts.js. The alert itself is
 * shown by next/sw.js.
 *
 * ONE PHONE, TWO PEOPLE. Alerts are of the person who switched them on. A sign-out ends them on both sides, and the
 * browser's side needs no signal (the server drops an address that is gone). Another person signing in ends them too,
 * for a session that ran out never passed through the sign-out. What was still in the phone's tray goes with them.
 *
 * "ON" IS A PROMISE that a bus waiting at the gate will be heard of, so the phone's address is sent again at every
 * sign-in, at a change of language or PIN, and once a day: the server drops it on a new PIN. */
var NextAlerts = (function (root) {
  'use strict';

  W.register({
    alRow: { en: 'Alerts on this phone', hi: 'इस फ़ोन पर सूचना' },
    alTurnOn: { en: 'Turn on', hi: 'चालू करें' },
    alTurnOff: { en: 'Turn off', hi: 'बंद करें' },
    alWhat: { en: 'A bus waiting or held at the gate, or not safe to drive', hi: 'गेट पर रुकी या रोकी गई बस, या चलाने में असुरक्षित बस' },
    alShift: { en: 'Only while you are checked in', hi: 'सिर्फ़ जब आपकी हाज़िरी लगी हो' },
    alTurning: { en: 'Turning on', hi: 'चालू हो रही है' },
    alAsking: { en: 'The browser is asking. Tap Allow.', hi: 'ब्राउज़र पूछ रहा है। Allow दबाएं।' },
    alNotYet: { en: 'Not allowed yet. Turn on again and choose Allow.', hi: 'अभी मंज़ूरी नहीं मिली। फिर चालू करें और Allow चुनें।' },
    alOn: { en: 'On, also when the app is closed', hi: 'चालू है, ऐप बंद हो तब भी' },
    alOnDesk: { en: 'On while Chrome is open', hi: 'Chrome खुला हो तब तक चालू' },
    alBlocked: { en: 'Blocked in this browser. Allow notifications for this site in its settings, then come back.', hi: 'इस ब्राउज़र में बंद है। सेटिंग में इस साइट की सूचना चालू करें, फिर यहाँ आएं।' },
    alIphone: { en: 'On an iPhone: Share, then Add to Home Screen. Open the app from there and turn this on.', hi: 'iPhone पर: Share, फिर Add to Home Screen। वहीं से ऐप खोलकर इसे चालू करें।' },
    alCannot: { en: 'This browser cannot show alerts', hi: 'यह ब्राउज़र सूचना नहीं दिखा सकता' },
    alNoServer: { en: 'Not set up on the server yet', hi: 'सर्वर पर अभी तैयार नहीं' },
    alNoSignal: { en: 'Needs a signal. Try again.', hi: 'सिग्नल चाहिए। फिर कोशिश करें।' },
    alOpening: { en: 'Opening the alert', hi: 'सूचना खुल रही है' },
    alLater: { en: 'It opens when you close this', hi: 'इसे बंद करते ही खुलेगा' },
    alLook: { en: 'Open {0} to see it', hi: 'देखने के लिए {0} खोलें' }
  });

  /* this phone's storage: who has alerts on, the address the server was given for them, and that the browser's side
     still has to be ended (the app was shut before it was) */
  var ON = 'alertsOn', AT = 'alertsAt', END = 'alertsEnd';
  var DAY = 86400000, WORKER_MS = 15000, WAIT_MS = 20000, STEP_MS = 500;
  var EVENTS = { waiting: 1, held: 1, unsafe: 1, maybeUnsafe: 1 };

  var busy = '';        // 'asking' | 'turning': a tap on Turn on that is not over
  var fail = '';        // why it is not on: 'signal' | 'server' | 'cannot' | 'notyet'
  var key = null;       // the server's public key, read when Profile opens
  var sentAt = 0;       // when the server last took this phone's address
  var drawn = null;     // the open Profile sheet, drawn again
  var want = null;      // a tapped alert that has not been opened: { event, id }
  var turn = 0;         // moves on when a wait for a record is given up
  var queue = Promise.resolve();   // the browser's push calls one after another: an ending must not run over a new start

  function store(k, v) {
    try {
      if (v === undefined) return root.localStorage.getItem(k) || '';
      if (v) root.localStorage.setItem(k, v); else root.localStorage.removeItem(k);
    } catch (e) { /* no storage: reads as off */ }
    return v || '';
  }
  function S() { return root.Session && root.Session.S; }
  function who() { var s = S(); return s && s.user && s.user.id ? String(s.user.id) : ''; }
  function mayHave() { var s = S(); return !!(who() && root.Caps && root.Caps.can(s.user.role, 'gateDecide')); }
  function nav() { return root.navigator || {}; }
  function able() { return !!(nav().serviceWorker && root.PushManager && root.Notification); }
  function permission() { return root.Notification ? root.Notification.permission : ''; }
  function isOn() { return able() && permission() === 'granted' && !!who() && store(ON) === who(); }
  function changed() { if (drawn) drawn(); }

  /* ===== The browser's side ================================================================================= */

  function line(fn) {
    var p = queue.then(fn);
    queue = p.then(null, function () {});
    return p;
  }

  /* the worker that shows the alerts. `ready` never answers where none could be registered. */
  function worker() {
    return new Promise(function (yes, no) {
      var t = setTimeout(function () { no(new Error('no worker')); }, WORKER_MS);
      nav().serviceWorker.ready.then(function (r) { clearTimeout(t); yes(r); }, no);
    });
  }

  function bytes(b64) {
    var s = root.atob((b64 + '===='.slice(b64.length % 4 || 4)).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  /* an address made for another key than the server's gets nothing from it */
  function otherKey(sub) {
    var had = sub.options && sub.options.applicationServerKey;
    if (!had || !key || !key.publicKey) return false;
    return Array.prototype.join.call(new Uint8Array(had)) !== Array.prototype.join.call(bytes(key.publicKey));
  }

  function drop(sub) { return Promise.resolve(sub && sub.unsubscribe()).then(null, function () {}); }

  /* End whatever this phone's browser holds. Needs no signal. */
  function end() {
    store(ON, ''); store(AT, ''); sentAt = 0;
    if (!able()) return Promise.resolve();
    store(END, '1');
    return line(function () {
      return nav().serviceWorker.getRegistration().then(function (reg) {
        if (!reg) return store(END, '');
        var shown = reg.getNotifications ? reg.getNotifications() : [];
        return Promise.all([reg.pushManager.getSubscription(), shown]).then(function (got) {
          (got[1] || []).forEach(function (n) { n.close(); });
          return Promise.resolve(got[0] && got[0].unsubscribe()).then(function () { store(END, ''); });
        });
      });
    }).then(null, function () { /* END stays: the next sign-in does it */ });
  }

  /* ===== Switching on, and keeping it true ================================================================== */

  function readKey() {
    return Promise.resolve(root.Sync.alertKey()).then(function (r) {
      if (!r.ok || !r.body) return 'signal';
      key = r.body;
      return key.enabled && key.publicKey ? '' : 'server';
    });
  }

  /* The browser's address for this phone, told to the server as this person's. `fresh`: a tap that switches it on, so a
     failure leaves nothing behind (the server may have taken it and the answer been lost). Answers why it failed, ''
     when it did not. */
  function tell(fresh) {
    var uid = who();
    return line(function () {
      return worker().then(function (reg) {
        var pm = reg.pushManager;
        return Promise.all([pm.getSubscription(), key ? '' : readKey()]).then(function (got) {
          var sub = got[0];
          if (sub && !otherKey(sub)) return sub;
          if (got[1] || !key || !key.enabled) throw { why: got[1] || 'server' };
          return drop(sub).then(function () { return pm.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key.publicKey) }); });
        }).then(function (sub) {
          if (who() !== uid) return drop(sub).then(function () { return ''; });     // signed out meanwhile
          var data = sub.toJSON ? sub.toJSON() : sub;
          return Promise.resolve(root.Sync.alertsOn(data, W.lang())).then(function (r) {
            if (who() !== uid) return drop(sub).then(function () { return ''; });
            if (r.ok) { store(ON, uid); store(AT, data.endpoint); sentAt = Date.now(); return ''; }
            var no = r.status === 400 || r.status === 403;      // an address it will not send to, or not for this role
            if (no) { store(ON, ''); store(AT, ''); }
            if (no || fresh) return drop(sub).then(function () { return no ? 'cannot' : 'signal'; });
            return 'signal';
          });
        });
      });
    }).then(null, function (e) { return (e && e.why) || (permission() === 'granted' ? 'signal' : 'notyet'); });
  }

  /* Turn on. The browser's question is the first thing the tap does: asked later it is not shown. */
  function turnOn() {
    if (busy || !able() || !mayHave()) return;
    var uid = who(), asked;
    fail = '';
    if (permission() === 'granted') asked = Promise.resolve('granted');
    else { busy = 'asking'; asked = Promise.resolve(root.Notification.requestPermission()); changed(); }
    asked.then(function (answer) {
      if (who() !== uid) return '';
      if (answer !== 'granted') return answer === 'denied' ? '' : 'notyet';
      busy = 'turning'; changed();
      return tell(true);
    }).then(null, function () { return 'signal'; }).then(function (why) {
      busy = ''; fail = who() === uid ? why : ''; changed();
    });
  }

  function turnOff() {
    var at = store(AT);
    if (at) root.Sync.alertsOff(at);
    fail = '';
    end();
    changed();
  }

  /* sent again, with no word to anybody: the switch says On already */
  function again() {
    if (!isOn() || !mayHave()) return;
    tell(false).then(function (why) { if (why === 'cannot') fail = why; changed(); });
  }
  function daily() { if (Date.now() - sentAt >= DAY) again(); }

  /* session.js enter(): somebody is signed in. */
  function entered() {
    var uid = who(), had = store(ON);
    if (!uid) return;
    if (store(END) || (had && (had !== uid || !mayHave()))) end();
    else again();
    openWanted();
  }

  /* session.js signOut(), BEFORE Sync.logout(): the server is told under the session that is about to go. Nothing is
     waited for. */
  function leaving() {
    var at = store(AT);
    if (at && root.Sync) root.Sync.alertsOff(at);
    want = null; turn++; busy = ''; fail = '';
    end();
  }

  /* ===== The group in Profile =============================================================================== */

  /* [the sentence, the pill's act or ''] */
  function view(ctx) {
    var desk = root.App && root.App.isDesk && root.App.isDesk();
    if (!able()) return [W.t(/iPhone|iPad|iPod/.test(String(nav().userAgent)) ? 'alIphone' : 'alCannot'), ''];
    if (permission() === 'denied') return [W.t('alBlocked'), ''];
    if (busy) return [W.t(busy === 'asking' ? 'alAsking' : 'alTurning'), ''];
    if (isOn() && fail !== 'cannot') return [W.t(desk ? 'alOnDesk' : 'alOn'), 'alOff'];
    if (fail === 'cannot') return [W.t('alCannot'), ''];
    if (fail === 'server') return [W.t('alNoServer'), ''];
    if (fail) return [W.t(fail === 'notyet' ? 'alNotYet' : 'alNoSignal'), 'alOn'];
    var what = W.t('alWhat');
    if (ctx.user && ctx.user.role === 'supervisor') what += (W.lang() === 'hi' ? '। ' : '. ') + W.t('alShift');
    return [what, 'alOn'];
  }

  function group(ctx) {
    if (!ctx.can('gateDecide')) return '';
    var K = root.Kit, v = view(ctx);
    var pill = v[1] ? '<button type="button" class="pf-pill" data-act="' + v[1] + '">' + K.esc(W.t(v[1] === 'alOn' ? 'alTurnOn' : 'alTurnOff')) + '</button>' : '';
    /* room around it: its sentence belongs to the row above it, not to the card below */
    return '<div data-control="profile-alerts" style="margin:12px 0">' +
      K.group({ rows: [K.row({ title: W.t('alRow'), right: pill ? { html: pill } : undefined })], foot: v[0] }) + '</div>';
  }

  /* Profile opened: `redraw` draws it again as things change, until the answer of closed() */
  function opened(el, redraw) {
    drawn = redraw;
    root.Kit.on(el, 'alOn', turnOn);
    root.Kit.on(el, 'alOff', turnOff);
    if (fail !== 'cannot') fail = '';
    /* read now, so that nothing stands between the tap and the browser's question */
    if (able() && mayHave()) readKey().then(function (why) { if (why && !busy) { fail = why; changed(); } });
    return function () { if (drawn === redraw) drawn = null; };
  }

  /* ===== A tapped alert ===================================================================================== */

  /* Is something open that a tapped alert must not take away? On the phone any sheet. At the desk the pane's sheet only
     when something is typed in it: one with nothing typed is replaced, as a click in the list replaces it. */
  function inTheWay() {
    var A = root.App;
    if (root.Kit.sheet.depth() > 0 || root.document.querySelector('.k-dialog')) return true;
    return !!(A.isDesk() && root.Desk && root.Desk.typed && root.Desk.typed());
  }

  /* Held until that is closed, and then opened once. A later tap takes its place (`turn`), a sign-out forgets it. */
  function later(w, uid, mine) {
    var free = 0;
    root.Kit.toast(W.t('alLater'));
    (function wait() {
      if (mine !== turn || who() !== uid) return;
      /* free twice running: between a sheet and the one that comes back after it (app.js swap) there is none */
      free = inTheWay() ? 0 : free + 1;
      if (free < 2) { setTimeout(wait, STEP_MS); return; }
      want = w;
      openWanted();
    })();
  }

  /* where to look, in the words of the role's own tab */
  function look(w) {
    var h = root.App.homes(S().user.role), tab = w.event === 'held' && h && h.tabs && h.tabs.indexOf('tonight') >= 0 ? 'tonight' : 'inbox';
    var def = root.App.registry().screens[tab];
    root.Kit.toast(W.t('alLook', [W.t(def && def.word ? def.word : 'inbox')]));
  }

  /* Waits for this phone's own copy to hold what the alert is about, then opens its sheet. A sheet that is open is
     never taken away from under somebody: it may hold what they are typing. */
  function openWanted() {
    if (!want || !who()) return;
    var w = want, uid = who(), mine = ++turn;
    want = null;
    if (!mayHave()) return;
    if (inTheWay()) { later(w, uid, mine); return; }
    var gate = w.event === 'waiting' || w.event === 'held';
    var desk = root.App.isDesk(), ctx = root.App.context(desk), from = Date.now(), note = null, noted = 0;
    /* at the desk a sheet asked for from the page itself takes the pane's place; one with no origin would lie over it */
    function show(name, args) { return ctx.open(name, args, desk ? root.document.body : undefined); }
    var stores = gate ? ['gatechecks', 'buses', 'drivers', 'users', 'meta', 'dutylog', 'nightlist'] : ['driverreports', 'buses'];
    if (w.event !== 'held' && root.NextInbox) stores = root.NextInbox.stores(ctx.role);
    function there() {
      var rows = ctx.rows(gate ? 'gatechecks' : 'driverreports') || [], r = null, i, s = root.Sync, pulled = false;
      for (i = 0; i < rows.length; i++) if (rows[i] && String(rows[i].id) === w.id && !rows[i]._deleted) { r = rows[i]; break; }
      if (!r || !gate) return r;
      if (w.event === 'held') return r.status === 'held' ? r : null;
      try { pulled = s.info().lastSyncAt > from; } catch (e) { pulled = false; }
      /* decided before the tap got here: known for sure only once something has been pulled */
      return (r.status === 'awaiting' && r.sentAt) || (pulled && r.decision) ? r : null;
    }
    function done() { if (note) note.close(); note = null; }
    function step() {
      if (mine !== turn || who() !== uid) return done();
      var r = there();
      if (r) {
        done();
        if (inTheWay()) return later(w, uid, mine);
        if (w.event === 'held') return show('gate', { busId: String(r.busId) });
        return show('inboxItem', { id: (gate ? 'gateDecide:' : 'unsafe:') + w.id });
      }
      var waited = Date.now() - from;
      if (waited >= WAIT_MS) { done(); return look(w); }
      /* a note stays 15 s of the 20 */
      if (!noted || (noted === 1 && waited > 12000)) { noted++; note = root.Kit.note({ title: W.t('alOpening'), lines: [] }); }
      setTimeout(step, STEP_MS);
    }
    if (root.Sync && root.Sync.tick) root.Sync.tick();
    Promise.resolve(ctx.load(stores)).then(step, step);
  }

  /* one of the four, or nothing */
  function tapped(event, id) {
    if (!EVENTS.hasOwnProperty(event) || typeof id !== 'string' || !id) return;
    want = { event: event, id: id };
    openWanted();
  }

  /* The app was opened by a tap with no window of it open: the address says what, and is cleared at once, so that a
     reload does not open it again. */
  function fromAddress() {
    var loc = root.location, q = loc && loc.search;
    if (!q || !/[?&]open=/.test(q)) return;
    var got = {}, rest = [];
    q.slice(1).split('&').forEach(function (pair) {
      var i = pair.indexOf('='), k = i < 0 ? pair : pair.slice(0, i);
      if (k !== 'open' && k !== 'id') { rest.push(pair); return; }
      try { got[k] = decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' ')); } catch (e) { got[k] = ''; }
    });
    root.history.replaceState(root.history.state, '', loc.pathname + (rest.length ? '?' + rest.join('&') : '') + loc.hash);
    tapped(got.open, got.id);
  }

  if (root.document && root.addEventListener) {
    var sw = nav().serviceWorker;
    if (sw && sw.addEventListener) {
      sw.addEventListener('message', function (ev) { var d = ev.data; if (d && d.type === 'gs-alert') tapped(d.event, d.id); });
      if (sw.startMessages) sw.startMessages();
    }
    fromAddress();
    root.addEventListener('online', daily);
    setInterval(daily, 3600000);
  }

  var api = { entered: entered, leaving: leaving, langChanged: again, pinChanged: again, group: group, opened: opened };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
