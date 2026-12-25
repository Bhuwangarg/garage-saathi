/* Saathi Next -- Insurance: the register of every bus's policy, as a screen, as a sheet and at the desk. Plain script, ES5; global NextInsurance.
 * Styles: next/sheets/insurance.css (in-). Words: here for the list; next/sheets/insurance.js for the sheets. Test: test_next_insurance.js.
 * Spec: docs/v2/plan/insurance-tracker-next-ui.md 2.3, 2.4, 2.6, 3, 4.1, 5, 8.2.
 *
 * WHAT IS HERE
 *   NextInsurance.body(el, ctx, frame)   the one body of the list. frame is 'screen' (the office's tab: a header, then the body),
 *                                        'sheet' (the owner's and supervisor's `insuranceList`, titled by the sheet) or 'desk'
 *                                        (the list pane: no header, the sidebar names it). Called again on the same element it
 *                                        patches: each region is built as a string, compared with the last, and touched only when it
 *                                        differs, so the scroll stays and the search box is never replaced (2.3).
 *   NextInsurance.number(ctx)            how many running buses have no policy in force, or null (2.4)
 *   the screen `insurance`, and the `busesTop` slot row "Insurance" on Fleet > Buses for the owner and the supervisor.
 *
 * NO RULE IS RESTATED HERE. What is expired, soon, missing, in hand and what the walk would visit are Insure's answers
 * (listOf, walkList, stateOf); what is said about them is InsureWords'. A number is drawn only from a list that has been read:
 * a store that is not read, or could not be read, draws "-" and never a 0 (2.4).
 *
 * THE WALK HOLDS THIS LIST STILL. While `insWalk` is open the list beneath is not drawn (about 105 rows behind a form would be
 * felt in every key on a Core 2 Duo): body() notes that it is behind, and the walk's close calls NextInsurance.walking(false),
 * which draws it once. */
var NextInsurance = (function (root) {
  'use strict';

  W.register({
    insurance: { en: 'Insurance', hi: 'बीमा' },
    poCountBuses: { en: '{n} buses', hi: '{n} बसें' },
    poCountBusesOne: { en: '1 bus', hi: '{n} बसें' },
    poAsOf: { en: 'No connection. Last updated {time}.', hi: 'कनेक्शन नहीं। आख़िरी अपडेट {time}।' },
    poCExpired: { en: 'Expired', hi: 'खत्म हो चुकी' },
    poCInsured: { en: 'Insured', hi: 'बीमा है' },
    poFillN: { en: 'Fill in policies ({n} buses)', hi: 'पॉलिसियाँ भरें ({n} बसें)' },
    poFillNOne: { en: 'Fill in policies (1 bus)', hi: 'पॉलिसियाँ भरें ({n} बसें)' },
    poSearch: { en: 'Search registration', hi: 'रजिस्ट्रेशन खोजें' },
    poSecExpired: { en: 'Expired ({n})', hi: 'खत्म हो चुकी ({n})' },
    poSecNone: { en: 'No policy recorded ({n})', hi: 'कोई पॉलिसी दर्ज नहीं ({n})' },
    poSecSoon: { en: 'Renew soon ({n})', hi: 'जल्दी रिन्यू करें ({n})' },
    poSecInsured: { en: 'Insured ({n})', hi: 'बीमा है ({n})' },
    poSecOff: { en: 'Not on the road ({n})', hi: 'सड़क पर नहीं ({n})' },
    poSecNotSeen: { en: 'Not seen in 30 days ({n})', hi: '30 दिन से नहीं दिखीं ({n})' },
    poNotChecked: { en: 'Could not check which buses are running, so every bus is counted.', hi: 'कौन सी बसें चल रही हैं, यह पता नहीं चल सका, इसलिए हर बस गिनी गई है।' },
    poNoMatch: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },
    poEmpty: { en: 'No buses yet', hi: 'अभी कोई बस नहीं' },
    poReadFail: { en: 'Could not read the buses on this device.', hi: 'इस डिवाइस पर बसें नहीं पढ़ सके।' },
    inSoon: { en: 'Soon', hi: 'जल्दी' },
    inUnlisted: { en: '{n} buses are running but are not in the bus list', hi: '{n} बसें चल रही हैं पर बसों की सूची में नहीं हैं' },
    inUnlistedOne: { en: '1 bus is running but is not in the bus list', hi: '1 बस चल रही है पर बसों की सूची में नहीं है' },
    inAdd: { en: 'Add', hi: 'जोड़ें' }
  });

  var STORES = ['buses', 'policies', 'meta'];
  var SECTION_WORD = { expired: 'poSecExpired', none: 'poSecNone', soon: 'poSecSoon', insured: 'poSecInsured', offroad: 'poSecOff', notseen: 'poSecNotSeen' };
  var COUNT_WORD = [['expired', 'poCExpired'], ['none', 'poBNone'], ['soon', 'inSoon'], ['insured', 'poCInsured'], ['offroad', 'poBOff']];
  var SECTION_ROWS = 200, REFUSED_ROWS = 5, UNLISTED_ROWS = 3;

  function Kt() { return root.Kit; }
  function R() { return root.Insure; }
  function IW() { return root.InsureWords; }
  function esc(s) { return Kt().esc(s); }
  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function isNum(n) { return typeof n === 'number' && isFinite(n); }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  /* While the first copy of the data is arriving (app.js ctx.arriving): what to say of it, '' once it is here. A bus that has come
     before its policy would stand under "No policy recorded", so no bus is drawn until then. */
  function arriving(ctx, redraw) { return ctx.arriving ? ctx.arriving(redraw) : ''; }

  /* ===== what has been read ================================================================================== */

  function unreadSet() {
    var C = root.Cache, o = {};
    try { (C && typeof C.unread === 'function' ? C.unread() : []).forEach(function (n) { o[n] = true; }); } catch (e) { /* none is unread */ }
    return o;
  }

  /* 'fail' (a store the device could not read: it wins over loading), 'loading', or 'ready' */
  function readState() {
    var un = unreadSet(), c = cacheNow(), missing = false, i;
    for (i = 0; i < STORES.length; i++) {
      if (un[STORES[i]]) return 'fail';
      if (!Array.isArray(c[STORES[i]])) missing = true;
    }
    return missing ? 'loading' : 'ready';
  }

  function liveBuses(c) {
    var out = [], b = c.buses || [], i;
    for (i = 0; i < b.length; i++) if (b[i] && b[i].id && !b[i]._deleted) out.push(b[i]);
    return out;
  }

  /* ===== 2.4: when a number may be shown ===================================================================== */

  var memo = { b: null, p: null, m: null, day: '', val: null };

  /* The count of running buses with no policy in force (expired plus none), or null: until the three stores have each been read,
     none of them is unread, there is at least one bus, and a sync has landed at least once. Kept per (the three row arrays,
     today), so the tab badge, the sidebar and the Fleet row asking in one draw cost one pass. */
  function number(ctx) {
    var c = cacheNow();
    if (readState() !== 'ready') return null;
    if (!liveBuses(c).length) return null;
    var S = root.Sync, info = null;
    try { info = S && typeof S.info === 'function' ? S.info() : null; } catch (e) { info = null; }
    if (!info || !info.lastSyncAt) return null;
    var Rr = R(), now = ctx && typeof ctx.now === 'function' ? ctx.now() : Date.now(), day = Rr.dayOf(now) || '';
    if (memo.b === c.buses && memo.p === c.policies && memo.m === c.meta && memo.day === day && memo.val !== null) return memo.val;
    var l = Rr.listOf(function (store) { return c[store] || []; }, now), n = l.counts.expired + l.counts.none;
    memo = { b: c.buses, p: c.policies, m: c.meta, day: day, val: n };
    return n;
  }

  /* The number's stores asked for, once for each copy in memory (S.cache is a new one at every sign-in). The tab and the sidebar are drawn
     before anybody has opened Insurance: the office starts on People, which reads no policy, and had no number until it came here. */
  var askedFor = null;
  function askFor(ctx) {
    var c = cacheNow();
    if (askedFor === c || readState() !== 'loading' || typeof ctx.load !== 'function') return;
    askedFor = c;
    Promise.resolve(ctx.load(STORES.filter(function (n) { return !Array.isArray(c[n]); }))).then(function () { ctx.redraw(); }, function () { askedFor = null; });
  }

  /* ===== the walk is open: this list is behind =============================================================== */

  var walkOpen = 0, behind = [];

  function walking(on) {
    walkOpen = Math.max(0, walkOpen + (on ? 1 : -1));
    if (walkOpen) return;
    var list = behind;
    behind = [];
    list.forEach(function (el) {
      var s = el.__in;
      if (s && s.ctx && el.isConnected !== false) { try { body(el, s.ctx, s.frame); } catch (e) { /* the next sync draws it */ } }
    });
  }

  /* ===== the parts =========================================================================================== */

  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\s\-]+/g, ''); }

  function nameOf(id, users) { return R().nameOf(id, users); }

  /* a bus row: the tone's dot, the registration, the state's line and the facts that are true, a badge for "soon" only (4.1) */
  function busRow(e, users, frame) {
    var K = Kt(), st = e.st, I = IW(), sw = I.state(st), facts = [sw.line], more = [];
    if (st.inHand) more.push(I.say('poInHand', { name: nameOf(st.inHand.by, users), date: I.date(st.inHand.at) }));
    if (st.detailsMissing) more.push(W.t('poDetailsMissing'));
    if (st.docState === 'sending') more.push(W.t('poDocSending'));
    /* at the desk a row is 62 px with one line of sub: the state and the first of the others; the policy beside it has them all */
    facts = facts.concat(frame === 'desk' ? more.slice(0, 1) : more);
    return K.row({
      dot: sw.tone, title: R().regOf(e.bus), sub: { html: '<span class="sh-wrap">' + esc(facts.join(' \u00b7 ')) + '</span>' },
      badge: st.state === 'soon' && sw.badge ? K.badge(sw.badge.text, sw.badge.tone) : '', chevron: true, act: 'inBus', args: String(e.bus.id)
    });
  }

  function moreRow(act, args, n) { return Kt().row({ title: W.t('shMore', [n]), act: act, args: args }); }

  function countsHtml(list) {
    var cells = COUNT_WORD.map(function (cw) {
      var n = list ? list.counts[cw[0]] : null, label = W.t(cw[1]);
      var inner = '<span class="in-count-n">' + (n === null ? '-' : esc(n)) + '</span><span class="in-count-l">' + esc(label) + '</span>';
      /* a count of 0 has nothing to jump to: a span, not a button; a count not yet known is a span too */
      if (!n) return '<span class="in-count">' + inner + '</span>';
      return '<button type="button" class="in-count" data-act="inJump" data-args="' + cw[0] + '" aria-label="' + esc(label + ' ' + n) + '">' + inner + '</button>';
    }).join('');
    return '<div class="in-counts">' + cells + '</div>';
  }

  /* 2.6: the saves the server refused, one row per bus, at most five */
  function refusalRows(ctx, buses) {
    var S = root.Sync, list = [];
    try { list = S && typeof S.refused === 'function' ? S.refused() : []; } catch (e) { list = []; }
    return IW().refusals(list, buses, ctx.role, ctx.user && ctx.user.id);
  }
  function refusedHtml(rows, all) {
    var K = Kt();
    if (!rows.length) return '';
    var shown = all ? rows : rows.slice(0, REFUSED_ROWS), out = shown.map(function (r, i) {
      return r.busId
        ? K.row({ title: r.reg, sub: W.t('inRefShort'), chevron: true, act: 'inBus', args: String(r.busId) })
        : K.row({ title: W.t('inRefInsRow'), sub: W.t('inRefShort'), act: 'inRefIns', args: String(i) });
    });
    if (shown.length < rows.length) out.push(moreRow('inMoreRef', '', rows.length - shown.length));
    return K.group({ head: IW().say('inRefHead', { n: rows.length }, rows.length), rows: out });
  }

  function fillHtml(n, frame) {
    if (!n) return '';
    return Kt().button({ label: IW().say('poFillN', { n: n }, n), kind: 'primary', icon: 'plus', act: 'inFill', control: frame === 'sheet' ? 'ins-list-fill' : 'ins-fill' });
  }

  function unlistedHtml(ctx, regs, all) {
    var K = Kt();
    if (!regs.length || !ctx.can('addBus')) return '';
    var shown = all ? regs : regs.slice(0, UNLISTED_ROWS), rows = shown.map(function (reg) {
      return K.row({ title: reg, right: { text: W.t('inAdd'), tone: 'blue' }, act: 'inAddBus', args: { reg: reg } });
    });
    if (shown.length < regs.length) rows.push(moreRow('inMoreUnl', '', regs.length - shown.length));
    return K.group({ head: IW().say('inUnlisted', { n: regs.length }, regs.length), rows: rows });
  }

  function sectionsHtml(list, q, s, users, frame) {
    var K = Kt(), needle = norm(q), out = '', any = false;
    list.sections.forEach(function (sec) {
      var rows = needle ? sec.rows.filter(function (e) { return norm(R().regOf(e.bus)).indexOf(needle) >= 0; }) : sec.rows;
      if (!rows.length) return;
      any = true;
      var all = s.all[sec.key], shown = all ? rows : rows.slice(0, SECTION_ROWS);
      var html = shown.map(function (e) { return busRow(e, users, frame); });
      if (shown.length < rows.length) html.push(moreRow('inMoreSec', sec.key, rows.length - shown.length));
      var g = K.group({ head: IW().say(SECTION_WORD[sec.key], { n: rows.length }, rows.length), rows: html });
      /* the head's h2 takes the focus on a jump (tabindex -1: not a Tab stop) */
      g = g.replace('<h2 class="k-section-t">', '<h2 class="k-section-t" tabindex="-1">');
      out += '<div id="in-s-' + sec.key + '">' + g + '</div>';
    });
    if (!any && needle) out = '<div class="k-group">' + K.row({ title: { html: '<span class="k-muted">' + esc(W.t('poNoMatch', { q: q })) + '</span>' } }) + '</div>';
    return out;
  }

  /* ===== body ================================================================================================ */

  var REGIONS = ['head', 'counts', 'refused', 'fill', 'unlisted', 'notchecked', 'search', 'secs'];

  function newState(frame) { return { frame: frame, mode: '', r: {}, q: '', all: {}, unl: false, ref: false, loading: false, wired: false }; }

  function shell(frame) {
    return '<div class="in-root" data-in-root="1">' + REGIONS.map(function (r) {
      return r === 'search' ? '<div data-r="search"></div>' : '<div data-r="' + r + '"></div>';
    }).join('') + '</div>';
  }

  function region(el, name) { return el.querySelector('[data-r="' + name + '"]'); }
  function put(el, s, name, html) {
    if (s.r[name] === html) return;
    var node = region(el, name);
    if (!node) return;
    node.innerHTML = html;
    s.r[name] = html;
  }

  function wire(el, s) {
    var K = Kt();
    if (s.wired) return;
    s.wired = true;
    function ctx() { return s.ctx; }
    K.on(el, 'inBus', function (b) { ctx().open('policy', { busId: String(b.args) }, b); });
    K.on(el, 'inJump', function (b) {
      var sec = el.querySelector('#in-s-' + String(b.args));
      if (!sec) return;
      if (sec.scrollIntoView) sec.scrollIntoView({ block: 'start' });
      var h = sec.querySelector('h2');
      if (h && h.focus) h.focus({ preventScroll: true });
    });
    K.on(el, 'inFill', function (b) { ctx().open('insWalk', {}, b); });
    K.on(el, 'inAddBus', function (b) { ctx().open('busAdd', { reg: b.args && b.args.reg }, b); });
    K.on(el, 'inMoreSec', function (b) { s.all[String(b.args)] = true; body(el, ctx(), s.frame); });
    K.on(el, 'inMoreUnl', function () { s.unl = true; body(el, ctx(), s.frame); });
    K.on(el, 'inMoreRef', function () { s.ref = true; body(el, ctx(), s.frame); });
    K.on(el, 'inRetry', function () { s.loading = false; s.mode = ''; load(el, s); });
    K.on(el, 'inRefIns', function (b) {
      var row = (s.refRows || [])[Number(b.args)];
      if (!row) return;
      if (R().offline()) { K.toast(W.t('shOffline')); return; }
      K.dialog({ title: W.t('inRefInsRow'), body: W.t('inRefIns'), ok: W.t('inRefLeave') }).then(function (ok) {
        if (!ok || !root.Sync) return null;
        return Promise.all(row.keys.map(function (k) { return root.Sync.discard(k); })).then(function () { return ctx().load(['meta', 'buses', 'policies']); }).then(function () { ctx().redraw(); });
      }).then(null, function () { K.toast(W.t('shNotSaved')); });
    });
    /* the search box: only the results below it are replaced. One listener per element, whatever state it holds now. */
    if (!el.__inInput) {
      el.__inInput = true;
      el.addEventListener('input', function (ev) {
        var t = ev.target, cur = el.__in;
        if (!t || t.id !== 'in-q' || !cur) return;
        cur.q = t.value;
        if (cur.list) put(el, cur, 'secs', sectionsHtml(cur.list, cur.q, cur, cur.ctx.rows('users'), cur.frame));
      });
    }
  }

  /* the stores a first draw has not got are asked for once; the draw that follows is the frame's own redraw */
  function load(el, s) {
    if (s.loading) return;
    s.loading = true;
    var c = cacheNow(), want = STORES.concat(['users']).filter(function (n) { return !Array.isArray(c[n]); });
    Promise.resolve(s.ctx.load(want)).then(function () { s.loading = false; s.ctx.redraw(); }, function () { s.loading = false; s.ctx.redraw(); });
  }

  /* -> { n, offline }: how many buses (null when not read), for the sheet's own sub-line. `again`: the sheet's own draw, for the
     moment the first copy is here (a screen is drawn again by itself) */
  function body(el, ctx, frame, again) {
    var K = Kt(), s = el.__in, mount = s ? el.querySelector('[data-in-root]') : null;
    if (!s || !mount) { s = el.__in = newState(frame); mount = null; }
    s.ctx = ctx; s.frame = frame; s.again = again || s.again;
    if (mount && walkOpen) {                                  /* a form is open over this list: it is drawn once when the walk closes */
      if (behind.indexOf(el) < 0) behind.push(el);
      return s.info || { n: null, offline: false };
    }
    var rs = readState(), c = cacheNow(), buses = rs === 'ready' ? liveBuses(c) : [], coming = rs === 'fail' ? '' : arriving(ctx, s.again);
    var mode = coming ? 'loading' : rs === 'ready' && !buses.length ? 'empty' : rs;
    if (mode !== s.mode || !mount) {                          /* a different shape: the whole body, and the search starts empty */
      el.innerHTML = shell(frame);
      s.r = {}; s.mode = mode; s.q = '';
    }
    wire(el, s);
    var offline = R().offline(), info = { n: null, offline: offline }, now = ctx.now(), n = null, list = null;
    if (mode === 'ready') {
      list = s.list = R().listOf(function (store) { return ctx.rows(store); }, now);
      n = buses.length;
    } else s.list = null;
    info.n = n;
    s.info = info;
    var sub = '';
    if (offline) {
      var at = root.Sync && root.Sync.info ? (root.Sync.info() || {}).lastSyncAt : null;
      sub = isNum(at) ? IW().say('poAsOf', { time: IW().time(at) }) : W.t('shOffline');
    } else if (coming) sub = coming;
    else if (n !== null) sub = IW().say('poCountBuses', { n: n }, n);
    info.sub = sub;
    var u = ctx.user || {};
    if (frame === 'screen') put(el, s, 'head', K.header({ title: W.t('insurance'), sub: sub, avatar: { id: u.id, name: u.name } }));
    if (mode === 'ready' && !s.asked) {
      /* which buses are in service: asked as the screen opens (Insure.refreshActive paces itself), drawn again only if the answer moved */
      s.asked = true;
      s.asking = true;
      var unanswered = !list.checked, over = function (changed) {
        s.asking = false;
        if (changed || unanswered) ctx.redraw({ arrived: true });          // the answer comes by itself, and puts the buses under other heads
      };
      Promise.resolve(R().refreshActive()).then(over, function () { over(false); });
    }
    if (mode === 'loading') {
      put(el, s, 'counts', countsHtml(null));
      put(el, s, 'secs', K.skeleton(6));
      if (rs === 'loading') load(el, s);
      return info;
    }
    if (mode === 'fail') { put(el, s, 'secs', K.error({ title: W.t('poReadFail'), act: 'inRetry' })); return info; }
    if (mode === 'empty') { put(el, s, 'secs', K.empty({ icon: 'bus', title: W.t('poEmpty') })); return info; }
    var users = ctx.rows('users');
    put(el, s, 'counts', countsHtml(list));
    s.refRows = refusalRows(ctx, buses);
    put(el, s, 'refused', refusedHtml(s.refRows, s.ref));
    put(el, s, 'fill', fillHtml(R().walkList(function (store) { return ctx.rows(store); }, now).length, frame));
    put(el, s, 'unlisted', unlistedHtml(ctx, list.unlisted, s.unl));
    /* "Could not check" is said once the asking is over: said while the server was still being asked, on the first open of a
       phone, it was not so, and every bus went up by its two lines when the answer came */
    put(el, s, 'notchecked', list.checked || s.asking ? '' : '<p class="k-foot">' + esc(W.t('poNotChecked')) + '</p>');
    if (!s.r.search) { var sn = region(el, 'search'); sn.innerHTML = K.search({ id: 'in-q', placeholder: W.t('poSearch') }); s.r.search = 'drawn'; }
    put(el, s, 'secs', sectionsHtml(list, s.q, s, users, frame));
    return info;
  }

  /* ===== registration ======================================================================================== */

  function render(el, ctx) { body(el, ctx, ctx.desk ? 'desk' : 'screen'); }

  /* The Fleet > Buses row: the number, red above 0 and not drawn where it is unknown. Not drawn at the desk (the sidebar has it). */
  function busesRow() {
    return {
      cap: 'insurance', icon: 'shield', sheet: 'insuranceList', control: 'fleet-insurance', order: 20,
      title: function (ctx) { return ctx.desk ? null : W.t('insurance'); },
      args: function () { return {}; },
      right: function (ctx) { var n = number(ctx); return n === null ? null : { text: String(n), tone: n > 0 ? 'red' : undefined }; }
    };
  }

  if (typeof App !== 'undefined') {
    App.screen('insurance', {
      word: 'insurance', icon: 'shield', render: render,
      count: function (ctx) { askFor(ctx); return number(ctx) || 0; },
      controls: { insurance: { id: 'ins-fill', where: 'screen' } }
    });
    App.slot('busesTop', busesRow());
  }

  var api = { body: body, number: number, walking: walking, SECTION_ROWS: SECTION_ROWS, _state: function () { return { walkOpen: walkOpen, behind: behind.length }; } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
