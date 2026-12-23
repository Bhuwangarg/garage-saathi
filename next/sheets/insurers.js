/* Saathi Next -- the insurers: the list of them (Garage setup -> Insurers) and one insurer. Plain script, ES5; global NextInsurers (the
 * sheets are registered through App). Styles: next/sheets/insurance.css (in-). Words: here, prefix meIns. Test: test_next_insurers.js.
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.3, 2.7 to 2.9, 4.12, 5, 8.5, 8.7. v2/ui/claims.js (Claim.insurers, Claim.insurerSheet)
 * is the behaviour it is checked against.
 *
 *   insurers   the list, from the Garage setup row (owner, supervisor)               control insurers-add
 *   insurer    one insurer ({ id } to change, { id: null, linkNumber } for a new one)  control insurer-save
 *
 * NO RULE IS RESTATED HERE. ClaimRules answers what an insurer may be saved with (insurerProblem), what it is as written
 * (insurerRecord), its window in hours (windowHours), which policy numbers are linked to it (policiesOf), and does the write
 * (saveInsurer, removeInsurer: the garage row read again, only the insurers part changed, written back whole; a copy of it without its
 * money fields is refused). InsureWords says the problem in words. What is here is drawing, wiring and the sheet's own bookkeeping.
 *
 * ONE SHARED RECORD (UX 6). Two copies of the garage row would overwrite each other, so Save, Remove and Add are off without a
 * connection, with `shOffline` as the reason. Reading is not. A write re-tests the capability at the moment of writing (section 5).
 *
 * THE LIST IS DRAWN FROM THE ROW AS IT STANDS ON THE DEVICE NOW (read from the database, not the cache: a second person may have saved a
 * minute ago). A sync that lands draws it again, scroll kept, only if what it would say changed. The one insurer is a form: a sync
 * never draws it again and never moves the cursor. */
var NextInsurers = (function (root) {
  'use strict';

  W.register({
    meIns: { en: 'Insurers', hi: 'बीमा कंपनियाँ' },
    meInsRowSub: { en: '{address} · {hours} hours to tell them', hi: '{address} · बताने के लिए {hours} घंटे' },
    meInsNoMail: { en: 'No claim email address', hi: 'क्लेम ईमेल पता नहीं' },
    meInsAdd: { en: 'Add an insurer', hi: 'बीमा कंपनी जोड़ें' },
    meInsNone: { en: 'No insurers yet', hi: 'अभी कोई बीमा कंपनी नहीं' },
    meInsName: { en: 'Insurer\'s name', hi: 'बीमा कंपनी का नाम' },
    meInsNamePh: { en: 'As it is written on the policy', hi: 'जैसा पॉलिसी पर लिखा है' },
    meInsMail: { en: 'Claim email address', hi: 'क्लेम का ईमेल पता' },
    meInsCc: { en: 'Copy to (optional)', hi: 'कॉपी (ज़रूरी नहीं)' },
    meInsCcHint: { en: 'The agent or broker. More than one: put a comma between them.', hi: 'एजेंट या ब्रोकर। एक से ज़्यादा हों तो बीच में कॉमा लगाइए।' },
    meInsHours: { en: 'Hours to tell them after an accident', hi: 'दुर्घटना के बाद बताने के घंटे' },
    meInsHoursHint: { en: 'From the policy. 48 if left empty.', hi: 'पॉलिसी से। खाली छोड़ें तो 48।' },
    meInsPolicies: { en: 'Policies with this insurer', hi: 'इस बीमा कंपनी की पॉलिसियाँ' },
    meInsPolicyNoBus: { en: 'On no bus now', hi: 'अभी किसी बस पर नहीं' },
    meInsSave: { en: 'Save', hi: 'सेव' },
    meInsSaved: { en: 'Insurer saved', hi: 'बीमा कंपनी सेव हुई' },
    meInsRemove: { en: 'Remove this insurer', hi: 'यह बीमा कंपनी हटाएं' },
    meInsRemoveAsk: { en: 'Remove {name}? {n} policies point at it; their next claim will ask for an insurer again. Claims already sent keep what was sent.', hi: '{name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।' },
    meInsRemoveAskOne: { en: 'Remove {name}? 1 policy points at it; its next claim will ask for an insurer again. Claims already sent keep what was sent.', hi: '{name} हटाएं? {n} पॉलिसी इससे जुड़ी हैं; उनके अगले क्लेम में फिर से बीमा कंपनी पूछी जाएगी। भेजे जा चुके क्लेम वैसे ही रहेंगे।' },
    meInsRemoveAskNone: { en: 'Remove {name}?', hi: '{name} हटाएं?' },
    meInsRemoveYes: { en: 'Remove', hi: 'हटाएं' },
    meInsRemoved: { en: 'Insurer removed', hi: 'बीमा कंपनी हटाई गई' },
    adPl_insurers: { en: 'Insurers', hi: 'बीमा कंपनियाँ' },
    adPl_insurer: { en: 'One insurer', hi: 'एक बीमा कंपनी' }
  });

  var SHOW = 10;          /* the policies group draws this many before "Show more" (spec 4.12) */
  var SKELETON_AFTER = 150;   /* 2.7: nothing for 150 ms, then the skeleton */

  function Kt() { return root.Kit; }
  function C() { return root.ClaimRules; }
  function IW() { return root.InsureWords; }
  function esc(s) { return Kt().esc(s); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }
  function coarse() { return typeof root.matchMedia === 'function' && root.matchMedia('(pointer: coarse)').matches; }
  function offline() { return !!C().offline(); }

  function lockedSpec(name, modal) {
    var o = { name: name, title: W.t('meIns'), detent: 'large', body: Kt().empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
    if (modal) o.modal = true;
    return o;
  }

  /* spec section 5: a write tests the capability again at the moment of writing, from the login as it is now, not as it was at open */
  function mayWrite() {
    var ok = false;
    try { ok = !!(root.App && root.App.context && root.App.context(false).can('garageSetup')); } catch (e) { ok = false; }
    if (!ok) Kt().toast(W.t('shNoOpen'));
    return ok;
  }

  /* 2.7: could not read the device is its own state and wins over loading. The database is asked itself (ClaimRules' own reads swallow a
     failure), and the cache's word for `meta` counts too. -> a promise of the garage row ({ key: 'garage' } when there is none yet) */
  function unreadNow(names) {
    var Ca = root.Cache, l = [], i, j;
    try { l = Ca && typeof Ca.unread === 'function' ? Ca.unread() || [] : []; } catch (e) { l = []; }
    for (i = 0; i < l.length; i++) for (j = 0; j < names.length; j++) if (l[i] === names[j]) return true;
    return false;
  }
  /* No row while the first copy of the data is arriving (app.js ctx.arriving) is one that is not here yet: null then, and `again` is
     called when it is. A list drawn from it said "No insurers yet", and one saved on it took the place of the whole list. */
  function readGarage(ctx, again) {
    var D = root.DB;
    if (!D || typeof D.get !== 'function' || unreadNow(['meta'])) return Promise.reject(new Error('unread'));
    return Promise.resolve(D.get('meta', 'garage')).then(function (g) { return g || (ctx.arriving && ctx.arriving(again) ? null : { key: 'garage' }); });
  }
  function failHtml() { return Kt().error({ title: W.t('shCouldNot', [W.t('meIns')]), act: 'inRetry' }); }

  /* One listener per element and kind, however often onOpen runs on the same handle (2.3: the desk runs it again). The listener calls the
     newest function given for the key, so it never stacks. */
  function onceOn(el, type, key, fn) {
    var m = el.__ieW || (el.__ieW = {});
    if (!m[key]) {
      m[key] = { fn: null };
      el.addEventListener(type, function (ev) { if (m[key].fn) m[key].fn(ev); });
    }
    m[key].fn = fn;
  }
  function primaryBtn(el) { return el.querySelector('.k-sheet-act .k-btn-primary'); }
  function setPrimary(el, disabled, hint, label) {
    var b = primaryBtn(el);
    if (!b) return;
    if (disabled) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
    if (label !== undefined) { var sp = b.querySelector('span'); if (sp) sp.textContent = label; }
    var p = el.querySelector('.k-sheet-act .k-hint');
    if (p) { p.textContent = hint || '\u00a0'; p.classList.remove('k-hint-err'); }
  }
  function footHtml(label, act, control, disabled, hint) {
    return Kt().button({ label: label, act: act, control: control, disabled: !!disabled, hint: hint || '\u00a0' });
  }
  function setFoot(el, html) { var a = el.querySelector('.k-sheet-act'); if (a) a.innerHTML = html; }
  function setTitle(el, text) { var t = el.querySelector('.k-sheet-title'); if (t) t.textContent = text; }
  function focusId(el, id) { var n = el.querySelector('#' + id); if (n && typeof n.focus === 'function') n.focus(); }

  /* 2.8: Enter in a one-line box presses the sheet's primary button, as a click would. Not while composing (Hindi typing), not held down. */
  function enterSaves(el) {
    onceOn(el, 'keydown', 'enter', function (ev) {
      if (ev.key !== 'Enter') return;
      var t = ev.target;
      if (!t || t.tagName !== 'INPUT' || !/^(text|number|date|time|search|tel|email|url|password)$/.test(t.type || 'text')) return;
      if (ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      if (ev.repeat) return;
      var b = primaryBtn(el);
      if (b && typeof b.click === 'function') b.click();
    });
  }

  function subscribe(v, fn) {
    if (v.off) { v.off(); v.off = null; }
    v.off = root.App.onData(fn);
  }
  /* the window's online and offline events, one pair per sheet however often it is opened again */
  function watchLine(v, fn) {
    if (v.line) { v.line(); v.line = null; }
    if (!root.addEventListener) return;
    root.addEventListener('online', fn); root.addEventListener('offline', fn);
    v.line = function () { root.removeEventListener('online', fn); root.removeEventListener('offline', fn); };
  }

  /* ===================================================================================================== */
  /* insurers (4.12)                                                                                         */
  /* ===================================================================================================== */

  function nameOf(i) { return trim(i && i.name); }
  function byName(a, b) { return nameOf(a).localeCompare(nameOf(b)); }

  function rowSub(ins) {
    var mail = trim(ins.email);
    if (!C().isAddress(mail)) return { html: '<span class="k-tone-amber">' + esc(W.t('meInsNoMail')) + '</span>' };
    return W.t('meInsRowSub', { address: mail, hours: C().windowHours(ins) });
  }

  function listHtml(g) {
    var K = Kt(), list = C().insurersOf(g).slice().sort(byName);
    if (!list.length) return K.empty({ icon: 'shield', title: W.t('meInsNone') });
    return K.group({ rows: list.map(function (ins) {
      return K.row({ act: 'inOpen', args: String(ins.id), title: nameOf(ins), sub: rowSub(ins), chevron: true });
    }) });
  }

  function listSpec(args, ctx) {
    if (!ctx.can('garageSetup')) return lockedSpec('insurers', false);
    var v = { off: null, line: null, closed: false, shown: null, timer: null, token: 0 };
    function addFoot() { return footHtml(W.t('meInsAdd'), 'inAdd', 'insurers-add', offline(), offline() ? W.t('shOffline') : ''); }
    return {
      name: 'insurers', detent: 'large', title: W.t('meIns'), body: '', actions: [addFoot()],
      onClose: function () {
        v.closed = true;
        if (v.off) { v.off(); v.off = null; }
        if (v.line) { v.line(); v.line = null; }
        if (v.timer) { root.clearTimeout(v.timer); v.timer = null; }
      },
      onOpen: function (h) {
        var el = h.el, K = Kt();
        v.closed = false;
        function body() { return el.querySelector('.k-sheet-body'); }
        /* what is drawn is replaced only when it would say something else (2.3) */
        function put(html) {
          if (v.shown === html) return;
          v.shown = html;
          h.update(html);
        }
        function paintFoot() { setFoot(el, addFoot()); }
        function draw(g) {
          if (v.timer) { root.clearTimeout(v.timer); v.timer = null; }
          if (v.closed) return;
          put(g === false ? failHtml() : listHtml(g));
          if (g === false) setFoot(el, ''); else paintFoot();
        }
        function load(fresh) {
          var mine = ++v.token;
          if (fresh) {
            v.shown = null;
            if (v.timer) root.clearTimeout(v.timer);
            v.timer = root.setTimeout(function () { v.timer = null; if (!v.closed && v.token === mine) put(K.skeleton(4)); }, SKELETON_AFTER);
          }
          readGarage(ctx, again).then(function (g) {
            if (v.token !== mine) return;
            if (g) draw(g); else if (!v.closed) put(K.skeleton(4));
          }, function () { if (v.token === mine) draw(false); });
        }
        function again() { load(false); }
        subscribe(v, again);
        watchLine(v, function () { if (!v.closed && v.shown !== null && !el.querySelector('[data-act="inRetry"]')) paintFoot(); });
        K.on(el, 'inRetry', function () { load(true); });
        K.on(el, 'inOpen', function (b) { root.App.swap(h, 'insurer', { id: String(b.args) }, { el: b }); });
        K.on(el, 'inAdd', function (b) {
          if (offline()) { K.toast(W.t('shOffline')); return; }
          if (!mayWrite()) return;
          root.App.swap(h, 'insurer', { id: null }, { el: b });
        });
        load(true);
      }
    };
  }

  /* ===================================================================================================== */
  /* insurer (4.12)                                                                                          */
  /* ===================================================================================================== */

  var IDS = { name: 'ie-name', email: 'ie-mail', cc: 'ie-cc', hours: 'ie-hours' };

  function busOfPolicy(buses, key) {
    var i, p;
    for (i = 0; i < buses.length; i++) {
      if (!buses[i] || buses[i]._deleted) continue;
      p = C().paperInForce(buses[i]);
      if (p && C().policyKey(p.number) === key) return trim(buses[i].regNo) || String(buses[i].id);
    }
    return '';
  }

  function policiesHtml(keys, buses, all) {
    var K = Kt(), shown = all ? keys : keys.slice(0, SHOW), rows = shown.map(function (k) {
      return K.row({ title: k, sub: busOfPolicy(buses, k) || W.t('meInsPolicyNoBus') });
    });
    if (keys.length > shown.length) rows.push(K.row({ act: 'inMore', title: { html: '<span class="k-muted">' + esc(W.t('shMore', [keys.length - shown.length])) + '</span>' } }));
    return K.group({ head: W.t('meInsPolicies'), rows: rows });
  }

  function formHtml(ins, keys, buses, isNew) {
    var K = Kt(), cc = Array.isArray(ins.cc) ? ins.cc.join(', ') : trim(ins.cc);
    var hours = typeof ins.hours === 'number' && isFinite(ins.hours) && ins.hours > 0 ? String(ins.hours) : '';
    return '<div class="in-form">' +
      K.group({ rows: [
        K.field({ id: IDS.name, label: W.t('meInsName'), stack: true, maxlength: 60, placeholder: W.t('meInsNamePh'), value: nameOf(ins) }),
        K.field({ id: IDS.email, label: W.t('meInsMail'), stack: true, type: 'email', inputmode: 'email', value: trim(ins.email) }),
        K.field({ id: IDS.cc, label: W.t('meInsCc'), stack: true, value: cc }),
        '<p class="k-foot">' + esc(W.t('meInsCcHint')) + '</p>',
        K.field({ id: IDS.hours, label: W.t('meInsHours'), inputmode: 'numeric', value: hours }),
        '<p class="k-foot">' + esc(W.t('meInsHoursHint')) + '</p>'
      ] }) +
      (!isNew && keys.length ? '<div data-ie-pol>' + policiesHtml(keys, buses, false) + '</div>' : '') +
      (isNew ? '' : '<div data-ie-rm></div>') +
      '</div>';
  }
  function removeRowHtml() {
    return Kt().group({ rows: [Kt().row({ act: 'inRemove', title: { html: '<span class="fl-danger">' + esc(W.t('meInsRemove')) + '</span>' } })] });
  }

  function insurerSpec(args, ctx) {
    if (!ctx.can('garageSetup')) return lockedSpec('insurer', true);
    var wantId = args && args.id != null ? String(args.id) : null;
    var link = args && args.linkNumber ? trim(args.linkNumber) : '';
    var v = { line: null, closed: false, timer: null, token: 0, saving: false, g: null, ins: null, isNew: wantId === null, keys: [], buses: [], more: false };
    return {
      name: 'insurer', modal: true, detent: 'large', title: v.isNew ? W.t('meInsAdd') : ' ', body: '',
      actions: [footHtml(W.t('meInsSave'), 'inSave', 'insurer-save', true, '')],
      onClose: function () {
        v.closed = true;
        if (v.line) { v.line(); v.line = null; }
        if (v.timer) { root.clearTimeout(v.timer); v.timer = null; }
      },
      onOpen: function (h) {
        var el = h.el, K = Kt();
        v.closed = false;
        function q(id) { return el.querySelector('#' + id); }
        function vals() {
          var o = {}, k;
          for (k in IDS) if (Object.prototype.hasOwnProperty.call(IDS, k)) { var n = q(IDS[k]); o[k] = n ? n.value : ''; }
          return o;
        }
        function problem() { return C().insurerProblem(vals(), C().insurersOf(v.g), v.ins.id); }
        function paint() {
          if (!v.ins || v.saving) return;
          var p = problem(), off = offline(), n, k;
          setPrimary(el, !!(p || off), off ? W.t('shOffline') : (p ? IW().insurerWhy(p) : ''));
          for (k in IDS) if (Object.prototype.hasOwnProperty.call(IDS, k)) {
            n = q(IDS[k]);
            if (!n) continue;
            if (p && p.field === k) n.setAttribute('aria-invalid', 'true'); else n.removeAttribute('aria-invalid');
          }
          var rm = el.querySelector('[data-act="inRemove"]');
          if (rm) {
            if (off) { rm.setAttribute('aria-disabled', 'true'); rm.setAttribute('data-why', W.t('shOffline')); }
            else { rm.removeAttribute('aria-disabled'); rm.removeAttribute('data-why'); }
          }
        }
        function showPolicies() {
          var host = el.querySelector('[data-ie-pol]');
          if (host) host.innerHTML = policiesHtml(v.keys, v.buses, v.more);
        }
        function draw(g) {
          if (v.timer) { root.clearTimeout(v.timer); v.timer = null; }
          if (v.closed) return;
          if (g === false) { h.update(failHtml()); setFoot(el, ''); return; }
          v.g = g;
          var list = C().insurersOf(g), i, found = null;
          if (!v.isNew) for (i = 0; i < list.length; i++) if (String(list[i].id) === wantId) found = list[i];
          /* an insurer taken out on another phone since: the form for a new one, as v2's is */
          if (!v.ins) v.ins = found || { id: C().mintInsurerId(), name: '', email: '', cc: [], hours: null };
          if (!found && !v.isNew) v.isNew = true;
          v.keys = v.isNew ? [] : C().policiesOf(g, v.ins.id).sort();
          v.buses = ctx.rows('buses');
          setTitle(el, v.isNew ? W.t('meInsAdd') : nameOf(v.ins));
          h.update(formHtml(v.ins, v.keys, v.buses, v.isNew));
          var rm = el.querySelector('[data-ie-rm]');
          if (rm) rm.innerHTML = removeRowHtml();
          setFoot(el, footHtml(W.t('meInsSave'), 'inSave', 'insurer-save', true, ''));
          paint();
          if (!coarse()) focusId(el, IDS.name);
        }
        function load() {
          var mine = ++v.token;
          if (v.timer) root.clearTimeout(v.timer);
          v.timer = root.setTimeout(function () { v.timer = null; if (!v.closed && v.token === mine) h.update(K.skeleton(4)); }, SKELETON_AFTER);
          Promise.resolve(ctx.load(['buses'])).then(function () { return readGarage(ctx, load); }).then(function (g) {
            if (v.token !== mine) return;
            if (!g) { if (!v.closed) h.update(K.skeleton(4)); return; }
            if (unreadNow(['buses'])) { draw(false); return; }
            draw(g);
          }, function () { if (v.token === mine) draw(false); });
        }

        onceOn(el, 'input', 'input', function () { paint(); });
        /* a press on a disabled Save: the cursor goes to the field the reason is about (the kit shakes it and says why) */
        onceOn(el, 'click', 'disabled', function (ev) {
          var b = ev.target && ev.target.closest ? ev.target.closest('.k-sheet-act .k-btn-primary') : null;
          if (!b || b.getAttribute('aria-disabled') !== 'true' || !v.ins) return;
          var p = problem();
          if (p && !offline() && IDS[p.field]) focusId(el, IDS[p.field]);
        });
        enterSaves(el);
        watchLine(v, function () { if (!v.closed) paint(); });
        K.on(el, 'inRetry', function () { load(); });
        K.on(el, 'inMore', function () { v.more = true; showPolicies(); });
        K.on(el, 'inSave', function () {
          if (v.saving || !v.ins) return;
          if (offline()) { K.toast(W.t('shOffline')); return; }
          if (!mayWrite()) return;
          if (problem()) return;
          var rec = C().insurerRecord(v.ins, vals());
          v.saving = true;
          setPrimary(el, true, W.t('shSaving'), W.t('shSaving'));
          C().saveInsurer(rec, v.isNew ? link : '').then(function () {
            return Promise.resolve(ctx.load(['meta'])).then(function () {
              C().kick();
              K.toast(W.t('meInsSaved'));
              h.close();
              ctx.redraw();
            });
          }, function () {
            v.saving = false;
            setPrimary(el, false, '', W.t('meInsSave'));
            K.toast(W.t('shNotSaved'));
            paint();
          });
        });
        K.on(el, 'inRemove', function () {
          if (v.saving || !v.ins || v.isNew) return;
          if (offline()) { K.toast(W.t('shOffline')); return; }
          var n = v.keys.length, name = nameOf(v.ins);
          K.dialog({ title: n ? IW().say('meInsRemoveAsk', { name: name, n: n }, n) : W.t('meInsRemoveAskNone', { name: name }), ok: W.t('meInsRemoveYes'), cancel: W.t('cancel'), danger: true }).then(function (yes) {
            if (!yes || v.closed) return null;
            if (offline()) { K.toast(W.t('shOffline')); return null; }
            if (!mayWrite()) return null;
            v.saving = true;
            return C().removeInsurer(v.ins.id).then(function () {
              return Promise.resolve(ctx.load(['meta'])).then(function () {
                C().kick();
                K.toast(W.t('meInsRemoved'));
                h.close();
                ctx.redraw();
              });
            }, function () { v.saving = false; K.toast(W.t('shNotSaved')); });
          });
        });
        load();
      }
    };
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('insurers', listSpec, { garageSetup: { id: 'insurers-add', where: 'sheet:insurers' } });
    App.defineSheet('insurer', insurerSpec, { garageSetup: { id: 'insurer-save', where: 'sheet:insurer' } });
  }

  var api = { listHtml: listHtml, rowSub: rowSub, policiesHtml: policiesHtml, formHtml: formHtml, listSpec: listSpec, insurerSpec: insurerSpec, SHOW: SHOW };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
