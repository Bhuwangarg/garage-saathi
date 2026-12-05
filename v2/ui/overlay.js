/* Garage Saathi overlays: a sheet, a confirmation dialog and a toast. Plain script, ES5, no module system, no
 * dependencies. Needs ui/tokens.css and ui/components.css; uses icon() from ui/icons.js when it is loaded and still
 * shows every word when it is not. Test: test_ui_overlay.js (it drives real Chrome).
 *
 * THE API LIVES ON ONE GLOBAL, V2: V2.openSheet, V2.closeSheet, V2.confirmDialog, V2.toast. The bare names are NOT attached
 * to window, on purpose. The live app.js already defines openSheet, closeSheet and toast with other arguments, and screens
 * migrate one at a time, so a single page will hold both files for a long while; attaching bare names would silently replace
 * the live functions for every call site that has not migrated. Loading this file changes nothing on a page that has not
 * opted in (test_ui_overlay.js proves it against a page that defines all four names itself).
 *
 *   V2.openSheet(title, html, opts)   a modal panel on the bottom edge. title is plain text; html is markup you trust
 *                                  (the same contract as the live app's openSheet). opts {onClose: function}. Returns
 *                                  the <dialog>. Only one sheet is open at a time: opening another replaces it.
 *   V2.closeSheet()                plays the exit, then closes. Safe to call twice, or with nothing open.
 *   V2.confirmDialog(text, opts)   a modal question. Returns a Promise of a boolean. opts {title, yes, no, danger,
 *                                  focusOnNo: the element the cursor goes to when the answer is no}.
 *   V2.toast(text, opts)           a short message. opts {kind: 'ok' | 'warn' | 'bad', ms}. Returns the <dialog>.
 *
 * ALL THREE ARE <dialog>. showModal() gives a sheet and a confirmation a focus trap, an inert page behind them and
 * Escape (the `cancel` event) without a line of script. A toast is the non-modal kind: it must not take focus or make
 * the page inert.
 *
 * A DISMISSED CONFIRMATION IS "NO". confirmDialog resolves true only from a click on its Confirm button. Escape, a click
 * on the backdrop, Cancel, a script calling close() (even close('confirm')) and anything else that ends the dialog all
 * resolve false, and focus starts on Cancel so a reflexive Enter says no. An undecided dialog that is merely removed from
 * the page (a screen redrawing itself with innerHTML on <body>) is noticed (a MutationObserver on <body> while a modal is
 * open) and treated as closed: a confirmation resolves false, scroll is unlocked, focus goes back if it can.
 *
 * FOCUS. A sheet or a confirmation records document.activeElement when it opens and puts focus back there when it
 * closes. Current Chrome also does this on dialog.close(); older ones may not, and the explicit restore also covers a
 * sheet opened from inside another sheet (it goes back to the page element that opened the FIRST).
 *
 * WHERE THEY LIVE. Each dialog is appended to <body> and carries data-v2 itself, plus the app's data-theme and the
 * data-density of the place it was opened from (tokens.css says both belong on the data-v2 element). That keeps it out
 * of the app's own tree, so the app redrawing its root does not remove an open overlay, and keeps it themed whatever
 * wrapper the app mounted data-v2 on. The ::backdrop pseudo-element is not used: before Chrome 122 it does not inherit
 * the custom properties, so a scrim coloured from a token cannot be drawn there. The dialog fills the viewport and holds
 * its own scrim; a click whose target is the dialog or the scrim, and which BEGAN on one, is a backdrop click (so a text
 * selection that starts in the panel and ends outside it does not dismiss anything).
 *
 * MOTION. Only transform and opacity, CSS transitions (no keyframes, so a toast asked for again halfway through its
 * exit reverses from where it is). @starting-style does not exist before Chrome 117, so the enter uses the data-mounted
 * pattern: the dialog is rendered once without data-mounted, the style is flushed, and then data-mounted is set so the
 * browser sees a change between two frames. The exit removes data-mounted and waits as long as the exit transition lasts
 * (read back from the computed style, so a stylesheet change cannot leave a timer out of step, and a page with no
 * transitions closes at once instead of waiting for a transitionend that never comes).
 *
 * TOASTS. Never take focus, never block the page, say their kind in WORDS (Done / Warning / Error) as well as by
 * colour and drawing. At most three are on screen. The same message asked for again is the same toast, kept longer.
 * ms: how long it stays; 0 means until Close is pressed; anything else that is not a positive number gets the default
 * for the kind (errors stay longest). A toast shown while a modal is open lives INSIDE that modal for the time being: the
 * top layer paints above everything outside it, so a toast left in the page would be hidden behind the sheet.
 * The Close button inside a toast is reachable with Tab but never receives focus by itself.
 *
 * SCROLL LOCK. showModal() makes the page inert but does not stop it scrolling, so while ANY modal is open the document
 * element gets overflow: hidden (the inline overflow and padding-right the app had are saved and put back exactly on the
 * last close; stacked overlays count). Where a classic scrollbar disappears, its width is added to padding-right so the page
 * does not jump sideways. The lock is released first thing in the close path, before anything that could throw, and by the
 * <body> observer if the dialog is wiped, so no failure leaves the page stuck. It locks the document's scroll; an app that
 * scrolls inside its own container must lock that itself. A toast never locks (it is not modal).
 *
 * KNOWN LIMITS. The live region attributes are tested; what a screen reader does with them is not (no screen reader is
 * run here). The sheet body does not chain its own scroll to the page. */
(function (window) {
  'use strict';

  /* `word` is a WORD ID, not a word: v2-foundation-ui.md section 6.3. A toast that says its kind in English to
   * a Hindi reader is the defect that file names, and a fixed word written here is one nobody is ever told is
   * missing. The ids are resolved through w() below and their Hindi is in v2/ui/words.js. */
  var KINDS = {
    ok:   { word: 'toastOk',   icon: 'ok',   ms: 4000 },
    warn: { word: 'toastWarn', icon: 'warn', ms: 7000 },
    bad:  { word: 'toastBad',  icon: 'bad',  ms: 10000 }
  };
  var MAX_TOASTS = 3;
  var SLACK_MS = 30;                   // after the last frame of an exit, before the element is removed
  var seq = 0;
  var scrollSaved = null;              // {overflow, paddingRight} of <html> before the lock, or null when not locked
  var watcher = null;                  // MutationObserver on <body> while a modal is open

  var modals = [];                     // records of the open modal dialogs, oldest first
  var sheet = null;                    // the record of the open sheet, if any
  var lane = null;                     // the one element that holds every toast
  var toasts = [];                     // [{key, el, timer, leaving, gone}]

  function doc() { return window.document; }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // A drawing, or nothing when icons.js is not loaded: the words never depend on it.
  function draw(name, size) {
    return typeof window.icon === 'function' ? window.icon(name, { size: size }) : '';
  }

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ---------- the fixed words ---------- */

  /* Every fixed word these three overlays draw, registered under an id. The English half stays in this file
   * because test_ui_overlay.js pins it to be pure ASCII, comments included, so the Devanagari cannot be here;
   * the Hindi half is in v2/ui/words.js, which merges the two by id, and test_v2_words.js fails on an id that
   * has an English half and no Hindi key anywhere. Caller text - a sheet's title, a question, a message - is
   * never in here: it arrives as an argument, in whatever language the caller passed. */
  var CHROME = {
    close: { en: 'Close' },
    confirm: { en: 'Confirm' },
    cancel: { en: 'Cancel' },
    toastOk: { en: 'Done' },
    toastWarn: { en: 'Warning' },
    toastBad: { en: 'Error' },
    // Round 5 (audit D6): the one question before a sheet with something entered in it is closed.
    ovAskClose: { en: 'Close without saving? What you entered here will be lost.' },
    ovKeepEntering: { en: 'Keep entering' },
    ovCloseIt: { en: 'Close it' }
  };
  var registered = false;

  // Registered at load when words.js is already on the page, and on first use when it arrives after this
  // file (index.html's order is not this file's business). Either way the table is in one place.
  function register() {
    if (registered || !window.W || typeof window.W.register !== 'function') return;
    window.W.register(CHROME);
    registered = true;
  }

  // words.js, when the page has loaded it. When it is not there - a page that has not opted in, or a test that
  // loads this file alone - this table is all there is and every word is English, which is not the defect
  // section 6.3 names: there is no Hindi in the build for a reader to be missing.
  function lookup() {
    register();
    return registered && typeof window.w === 'function' ? window.w : null;
  }

  function w(id) {
    var t = lookup();
    return t ? t(id) : CHROME[id].en;
  }

  /* ---------- skin: the app's theme and density, on a dialog that lives outside the app's tree ---------- */

  function isOverlay(el) {
    return el.classList.contains('ov-modal') || el.classList.contains('ov-toasts');
  }

  // The element the app put data-v2 on (a wrapper, or <html>), ignoring our own.
  function v2Root() {
    var list = doc().querySelectorAll('[data-v2]'), i;
    for (i = 0; i < list.length; i++) if (!isOverlay(list[i])) return list[i];
    return null;
  }

  function copyAttr(to, name, from) {
    var v = from ? from.getAttribute(name) : null;
    if (v === null || v === undefined) to.removeAttribute(name); else to.setAttribute(name, v);
  }

  // source: the element the overlay was opened from (or null). Density is the nearest one above it; theme is the
  // app's, from the data-v2 element or, failing that, from <html>.
  function skin(el, source) {
    var root = v2Root(), html = doc().documentElement;
    el.setAttribute('data-v2', '');
    var themed = root && root.hasAttribute('data-theme') ? root : html;
    copyAttr(el, 'data-theme', themed);
    var dense = source && typeof source.closest === 'function' ? source.closest('[data-density]') : null;
    copyAttr(el, 'data-density', dense || root);
  }

  /* ---------- motion helpers ---------- */

  // Force the browser to compute style now, so what is set next is a CHANGE between two frames and transitions.
  function flush(el) { return window.getComputedStyle(el).opacity; }

  function parseTimes(list) {
    var out = [], parts = String(list).split(','), i, t;
    for (i = 0; i < parts.length; i++) {
      t = parts[i].replace(/^\s+|\s+$/g, '');
      out.push(/ms$/.test(t) ? parseFloat(t) : parseFloat(t) * 1000);
    }
    return out;
  }

  // The longest transition (duration + delay) now resolved on an element, in ms. 0 when nothing will animate.
  function transitionMs(el) {
    var cs = window.getComputedStyle(el), d = parseTimes(cs.transitionDuration), l = parseTimes(cs.transitionDelay), i, max = 0, v;
    for (i = 0; i < d.length; i++) {
      v = (isNaN(d[i]) ? 0 : d[i]) + (isNaN(l[i % l.length]) ? 0 : l[i % l.length]);
      if (v > max) max = v;
    }
    return max;
  }

  /* ---------- focus ---------- */

  function restoreFocus(el) {
    var d = doc();
    if (el && el.nodeType === 1 && el.isConnected && el !== d.body && el !== d.documentElement && typeof el.focus === 'function') el.focus();
  }

  /* ---------- scroll lock ---------- */

  function lockScroll() {
    if (scrollSaved) return;
    var el = doc().documentElement, bar = window.innerWidth - el.clientWidth;
    scrollSaved = { overflow: el.style.overflow, paddingRight: el.style.paddingRight };
    if (bar > 0) el.style.paddingRight = (parseFloat(window.getComputedStyle(el).paddingRight) || 0) + bar + 'px';
    el.style.overflow = 'hidden';
  }

  function unlockScroll() {
    if (!scrollSaved) return;
    var el = doc().documentElement;
    el.style.overflow = scrollSaved.overflow;
    el.style.paddingRight = scrollSaved.paddingRight;
    scrollSaved = null;
  }

  // The app wiped <body> under an open modal: no close event will ever come, so notice it here.
  function sweep() {
    var i, list = modals.slice();
    for (i = 0; i < list.length; i++) if (!list[i].dlg.isConnected) finish(list[i]);
  }

  // Escape goes to the topmost modal. We take the key ourselves (on keydown, after anything inside the dialog had its
  // say) instead of waiting for the dialog's `cancel` event: Chrome hands the close request to the NEWEST dialog of any
  // kind, so with a toast on screen (a toast is a <dialog> too) the request never reached the modal beneath it.
  function onKey(ev) {
    if ((ev.key === 'Escape' || ev.key === 'Esc') && !ev.defaultPrevented && !ev.isComposing && modals.length) {
      ev.preventDefault();
      modals[modals.length - 1].onCancel();
    }
  }

  function watch() {
    if (watcher || typeof window.MutationObserver !== 'function' || !doc().body) return;
    watcher = new window.MutationObserver(sweep);
    watcher.observe(doc().body, { childList: true });
    doc().addEventListener('keydown', onKey);
  }

  function unwatch() {
    if (watcher && !modals.length) { watcher.disconnect(); watcher = null; doc().removeEventListener('keydown', onKey); }
  }

  /* ---------- modal dialogs (sheet and confirmation) ---------- */

  function isBackdrop(rec, target) { return target === rec.dlg || target === rec.scrim; }

  function build(cls, source, inner) {
    var dlg = doc().createElement('dialog');
    dlg.className = 'ov-modal ' + cls;
    skin(dlg, source);
    dlg.innerHTML = '<div class="ov-scrim" aria-hidden="true"></div>' + inner;
    return dlg;
  }

  function wire(rec) {
    var dlg = rec.dlg;
    /* Any other close request (Escape is taken in onKey; a phone's Back arrives here, Chrome 120 and later): the default
     * would close at once, with no exit. CHROME LETS A PAGE REFUSE ONE ONLY ONCE PER TOUCH (the audit's probe,
     * evidence/round5-check/drivers/closewatch-probe.js): after that the request comes with cancelable false and the
     * dialog closes whatever the page says. Asking then would put a question over a sheet that is already gone, so
     * the request is let through and noted: a question it closes is a "no" (its `after`), and a sheet it closes while
     * something is entered in it is shown again as it was, every letter kept (gone(), below). */
    dlg.addEventListener('cancel', function (ev) {
      if (!ev.cancelable) { rec.forcedAt = Date.now(); return; }
      ev.preventDefault(); rec.onCancel();
    });
    /* However the dialog ended (script close(), a close request Chrome will not let us refuse), tidy up, once. WATCHED
     * ON ITS `open` ATTRIBUTE AS WELL AS ITS `close` EVENT: a dialog that a close request closed lost its `open` and got
     * no `close` event, in Chrome 158 headless, here and in the audit's own probe (evidence/round5/returned/probes/
     * reshow-probe.txt). */
    dlg.addEventListener('close', function () {
      if (dlg.open) return;                                  // shown again (gone(), below) before this event came
      if (rec.closing || rec.done) { finish(rec); return; }  // ours on its way out: finish, whose own guard keeps it once
      gone(rec);
    });
    if (typeof window.MutationObserver === 'function') {
      rec.openWatch = new window.MutationObserver(function () { if (!dlg.open) gone(rec); });
      rec.openWatch.observe(dlg, { attributes: true, attributeFilter: ['open'] });
    }
    dlg.addEventListener('pointerdown', function (ev) { rec.downOnBackdrop = isBackdrop(rec, ev.target); });
    dlg.addEventListener('click', function (ev) {
      var hit = rec.downOnBackdrop && isBackdrop(rec, ev.target);
      rec.downOnBackdrop = false;
      if (hit) rec.onCancel();
    });
  }

  function mountModal(rec) {
    doc().body.appendChild(rec.dlg);
    wire(rec);
    rec.dlg.showModal();
    modals.push(rec);
    lockScroll();
    watch();
    placeLane();
    flush(rec.panel);                                   // render the unmounted state once...
    rec.dlg.setAttribute('data-mounted', '');           // ...then change it, so it transitions
  }

  // Start the exit; the dialog is removed when it has played. `how` says what closed a sheet (the trail needs it).
  function dismiss(rec, how) {
    if (rec.closing || rec.done) return;
    rec.closing = true;
    if (how && !rec.how) rec.how = how;
    if (rec.isSheet && how === 'app') settle(function (x) { return x.sheet === rec && x.turn < rec.turn; });
    rec.dlg.removeAttribute('data-mounted');
    var ms = Math.max(transitionMs(rec.panel), transitionMs(rec.scrim));
    if (ms <= 0) { finish(rec); return; }
    rec.timer = window.setTimeout(function () { finish(rec); }, ms + SLACK_MS);
  }

  function finish(rec) {
    if (rec.done) return;
    rec.done = true;
    if (rec.openWatch) { rec.openWatch.disconnect(); rec.openWatch = null; }
    window.clearTimeout(rec.timer);
    var i = modals.indexOf(rec);
    if (i >= 0) modals.splice(i, 1);
    if (sheet === rec) sheet = null;
    if (!modals.length) { unlockScroll(); unwatch(); }  // first, before anything below can throw
    placeLane();                                        // before the dialog goes: the toasts must not go with it
    if (rec.dlg.open) { try { rec.dlg.close(); } catch (e) { /* already closed */ } }
    if (rec.dlg.parentNode) rec.dlg.parentNode.removeChild(rec.dlg);
    if (rec.restore !== false) restoreFocus(rec.opener);
    if (typeof rec.after === 'function') rec.after();
    if (rec.isSheet) tell(rec.replaced ? 'replace' : 'close', rec.how || 'app');
  }

  /* A dialog the browser closed itself (its `open` went, and not on its way out by our hand). A question is a "no"
   * (finish runs its `after`). A sheet that a close request closed while something was entered in it is shown again as
   * it was -- on the next turn, once the browser has done with the request -- and anything else is tidied up. */
  function gone(rec) {
    if (rec.done || rec.closing || rec.dlg.open || rec.reshowing) return;
    if (rec.isSheet && rec.forcedAt && Date.now() - rec.forcedAt < 2000 && holds(rec)) {
      rec.reshowing = true;
      window.setTimeout(function () {
        rec.reshowing = false;
        if (rec.done || rec.closing || rec.dlg.open) return;
        if (!rec.dlg.isConnected || !again(rec)) finish(rec);
      }, 0);
      return;
    }
    finish(rec);
  }

  /* ---------- a sheet that holds something entered (round 5, audit D6) ----------
   *
   * Esc, a press on the dimmed page, the sheet's own Close and the browser's Back ask before a sheet with something
   * entered in it is closed (docs/v2/plan/round5-back-and-sheets-ui.md section 3). "Entered" is measured against the
   * sheet as it was when the person first touched it -- the first pointerdown, keydown or input inside it -- so what
   * the app wrote into it before that (a reading carried over, a part already chosen) is the sheet as opened, and a
   * sheet nobody touched asks nothing. A search box is not something entered (round 2b's rule): type=search, the
   * picker's own box included, is not counted. V2.closeSheet() -- a screen closing its sheet after a save or its own
   * action -- never asks. */
  var SKIP_TYPES = /^(search|hidden|button|submit|reset|file|image)$/;
  /* A field inside [data-kept] is kept on the device as it is typed (the insurance claim's draft, v2/ui/claims.js), so
   * closing the sheet loses nothing and is not asked about: "What you entered here will be lost" would be untrue. */
  function kept(e) { return !!(e && typeof e.closest === 'function' && e.closest('[data-kept]')); }
  function sheetPrint(dlg) {
    var out = [], els = dlg.querySelectorAll('input, textarea, select'), i, e, t, pk;
    for (i = 0; i < els.length; i++) {
      e = els[i]; t = String(e.type || '').toLowerCase();
      if (SKIP_TYPES.test(t) || e.hasAttribute('data-pk-q') || kept(e)) continue;
      out.push(t === 'checkbox' || t === 'radio' ? (e.checked ? '1' : '0') : String(e.value == null ? '' : e.value));
    }
    pk = dlg.querySelectorAll('[data-picker]');
    for (i = 0; i < pk.length; i++) if (!kept(pk[i])) out.push('pk:' + (pk[i].getAttribute('data-value') || ''));
    out.push('ph:' + dlg.querySelectorAll('.photos .photo').length);
    return out.join('\u0001');
  }
  function holds(rec) { return !!(rec && rec.snap != null && sheetPrint(rec.dlg) !== rec.snap); }
  function sheetHolds() {
    var rec = sheet;
    return !!(rec && !rec.closing && !rec.done && holds(rec));
  }
  /* A sheet the browser closed by itself (a close request it would not let the page refuse) while something was
   * entered in it: the same dialog, its fields as they were, shown again, and the cursor back in the box it was in. */
  function again(rec) {
    rec.forcedAt = 0;
    try { rec.dlg.showModal(); } catch (e) { return false; }
    rec.dlg.setAttribute('data-mounted', '');
    placeLane();
    var f = rec.lastFocus;
    if (f && f.isConnected && rec.dlg.contains(f) && typeof f.focus === 'function') { try { f.focus(); } catch (e) { /* not focusable now */ } }
    return true;
  }
  function askCloseSheet(how) {
    var rec = sheet;
    if (!rec || rec.closing || rec.done) return Promise.resolve(true);
    if (rec.asking) return rec.asking;
    if (!sheetHolds()) { dismiss(rec, how); return Promise.resolve(true); }
    rec.asking = confirmDialog(w('ovAskClose'), { yes: w('ovCloseIt'), no: w('ovKeepEntering'), danger: true }).then(function (yes) {
      rec.asking = null;
      if (yes && !rec.done) { dismiss(rec, how); return true; }
      return false;
    });
    return rec.asking;
  }
  /* Open, and not on its way out: a sheet whose exit is playing (150 to 180 ms) is closed already as far as Back is
   * concerned. Counting it as open was the audit's item 2: a second Back in that time was taken as "Back closes the
   * sheet", the screen stayed, and the next Back skipped one. */
  function sheetOpen() { return !!(sheet && !sheet.done && !sheet.closing); }
  function questionOpen() { var top = modals[modals.length - 1]; return !!(top && top.isQuestion && !top.done); }
  function answerNo() { var top = modals[modals.length - 1]; if (top && top.isQuestion) top.onCancel(); }

  /* Who wants to know when a sheet opens and closes: the trail (v2/history.js). */
  var sheetHear = [];
  function onSheet(fn) { if (typeof fn === 'function' && sheetHear.indexOf(fn) < 0) sheetHear.push(fn); }
  function tell(kind, how) {
    var i;
    for (i = 0; i < sheetHear.length; i++) { try { sheetHear[i](kind, how); } catch (e) { /* a listener's own trouble */ } }
  }

  /* ---------- the sheet ---------- */

  function openSheet(title, html, opts) {
    opts = opts || {};
    var active = doc().activeElement;
    var opener = sheet && sheet.dlg.contains(active) ? sheet.opener : active;   // a sheet opened from a sheet goes back to the page
    if (sheet) { sheet.restore = false; sheet.replaced = true; finish(sheet); }
    var id = 'ov-t' + (++seq);
    var dlg = build('ov-sheet', opener,
      '<div class="ov-panel"><div class="ov-head"><h2 class="ov-title" id="' + id + '">' + esc(title == null ? '' : title) + '</h2>'
      + '<button type="button" class="btn btn-quiet ov-close">' + esc(w('close')) + '</button></div>'
      + '<div class="ov-body">' + (html == null ? '' : String(html)) + '</div></div>');
    dlg.setAttribute('aria-labelledby', id);
    /* The browser does not close a sheet by itself (Chrome 134 and later): a phone's Back then moves the tab's history
     * as the Back button does, and v2/history.js asks before a sheet with something entered is closed, as many times
     * as Back is pressed. Older Chrome ignores the attribute; the close listener in wire() covers 120 to 133. A
     * question keeps the default: the browser closing a question is a "no". */
    dlg.setAttribute('closedby', 'none');
    var rec = { dlg: dlg, panel: dlg.querySelector('.ov-panel'), scrim: dlg.querySelector('.ov-scrim'), opener: opener, after: opts.onClose, isSheet: true };
    rec.panel.addEventListener('focusin', function (ev) { rec.lastFocus = ev.target; });
    // Esc, a press on the dimmed page and the Close button ask first when something is entered (askCloseSheet).
    rec.onCancel = function () { askCloseSheet('esc'); };
    dlg.querySelector('.ov-close').addEventListener('click', function () { askCloseSheet('close'); });
    // The sheet as the person first touched it: what "entered" is measured against.
    var first = function () { if (rec.snap == null) rec.snap = sheetPrint(dlg); };
    rec.panel.addEventListener('pointerdown', first, true);
    rec.panel.addEventListener('keydown', first, true);
    rec.panel.addEventListener('input', first, true);
    // Each press or key in it is a turn; a note raised in the sheet knows its turn (toast, "about").
    rec.turn = 0;
    var turn = function () { rec.turn++; };
    rec.panel.addEventListener('pointerdown', turn, true);
    rec.panel.addEventListener('keydown', turn, true);
    sheet = rec;
    mountModal(rec);
    tell('open', null);
    return dlg;
  }

  function closeSheet() {
    if (sheet) dismiss(sheet, 'app');
  }

  /* ---------- the confirmation ---------- */

  function confirmDialog(text, opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var tid = 'ov-t' + (++seq), qid = 'ov-q' + (++seq), decided = false;
      var hasTitle = opts.title != null && String(opts.title) !== '';
      var yes = opts.yes == null || String(opts.yes) === '' ? w('confirm') : String(opts.yes);
      var no = opts.no == null || String(opts.no) === '' ? w('cancel') : String(opts.no);
      var opener = doc().activeElement;
      var dlg = build('ov-confirm', opener,
        '<div class="ov-panel">' + (hasTitle ? '<h2 class="ov-title" id="' + tid + '">' + esc(opts.title) + '</h2>' : '')
        + '<p class="ov-text" id="' + qid + '">' + esc(text == null ? '' : text) + '</p>'
        + '<div class="ov-actions"><button type="button" class="btn ov-no">' + esc(no) + '</button>'
        + '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + ' ov-yes">' + esc(yes) + '</button></div></div>');
      dlg.setAttribute('role', 'alertdialog');
      dlg.setAttribute('aria-labelledby', hasTitle ? tid : qid);
      dlg.setAttribute('aria-describedby', qid);
      var rec = { dlg: dlg, panel: dlg.querySelector('.ov-panel'), scrim: dlg.querySelector('.ov-scrim'), opener: opener, isQuestion: true };
      // Only a click on the Confirm button is a yes. Every other way the dialog can end is a no.
      function decide(answer) { if (decided) return; decided = true; resolve(answer === true); }
      /* opts.focusOnNo, an element (round 9, item 8): a question that ends as a no by its own No or Escape gives the
       * cursor to it as it closes, in place of whatever held the cursor when it opened. "Change it" on a far odometer
       * reading puts the cursor back in the reading this way: focused by its caller once the answer was in, the
       * reading lost the cursor again when the question finished closing and gave it back to the Save that had been
       * pressed (round 9's real-browser check 5). A yes gives the cursor back to the opener, as before. */
      var noTo = opts.focusOnNo && opts.focusOnNo.nodeType === 1 ? opts.focusOnNo : null;
      function asNo() { if (noTo) rec.opener = noTo; decide(false); dismiss(rec); }
      rec.onCancel = asNo;
      rec.after = function () { decide(false); };
      dlg.querySelector('.ov-no').addEventListener('click', asNo);
      dlg.querySelector('.ov-yes').addEventListener('click', function () { decide(true); dismiss(rec); });
      mountModal(rec);
      dlg.querySelector('.ov-no').focus();              // the safe answer has focus, so a reflexive Enter is a no
    });
  }

  /* ---------- the toast ---------- */

  // The lane lives in the page, or inside the topmost open modal (see TOASTS in the header).
  function placeLane() {
    if (!lane) return;
    var host = modals.length ? modals[modals.length - 1].dlg : doc().body;
    if (lane.parentNode !== host) host.appendChild(lane);
  }

  function ensureLane() {
    if (!lane) {
      lane = doc().createElement('div');
      lane.className = 'ov-toasts';
      lane.setAttribute('role', 'status');
      lane.setAttribute('aria-live', 'polite');
    }
    skin(lane, null);
    placeLane();
    return lane;
  }

  function kindOf(kind) {
    if (kind == null) return 'ok';
    return typeof kind === 'string' && has(KINDS, kind) ? kind : 'warn';   // a typo is not "Done"
  }

  // A toast whose element is no longer in the document (the app wiped <body>) is not a toast any more.
  function purge() {
    var i;
    for (i = toasts.length - 1; i >= 0; i--) if (!toasts[i].el.isConnected) drop(toasts[i]);
  }

  function findToast(key) {
    var i;
    for (i = 0; i < toasts.length; i++) if (toasts[i].key === key && !toasts[i].gone) return toasts[i];
    return null;
  }

  function drop(t) {
    if (t.gone) return;
    t.gone = true;
    window.clearTimeout(t.timer);
    window.clearTimeout(t.removeTimer);
    var i = toasts.indexOf(t);
    if (i >= 0) toasts.splice(i, 1);
    if (t.el.parentNode) t.el.parentNode.removeChild(t.el);
  }

  function leave(t) {
    if (t.leaving || t.gone) return;
    t.leaving = true;
    window.clearTimeout(t.timer);
    t.el.removeAttribute('data-mounted');
    var ms = transitionMs(t.el);
    if (ms <= 0) { drop(t); return; }
    t.removeTimer = window.setTimeout(function () { drop(t); }, ms + SLACK_MS);
  }

  function arm(t) {
    window.clearTimeout(t.timer);
    if (t.ms > 0) t.timer = window.setTimeout(function () { leave(t); }, t.ms);
  }

  /* A NOTE THAT IS NO LONGER TRUE GOES WHEN ITS OPPOSITE IS SAID (round 5's order, item 3). Two ways, one rule:
   * - a note that says what it is about (opts.about, a string) replaces any other note about the same thing: the
   *   card's "Not closed yet. Still needed: ..." goes when "Card closed. Waiting for sign-off." is said;
   * - a warning raised in a sheet is about that sheet: when the app closes the sheet (its save went through), the
   *   sheet's warnings from before the press that saved it go ("Choose a role", "Not saved: try again"), and what that
   *   press said itself stays ("Saved" and "Not sent yet" are both true then). A person closing the sheet keeps them:
   *   nothing was settled.
   * opts.about === null: about nothing (the frame's own notes: an update, a refusal), never sent away by either. */
  function settle(pred) {
    var all = toasts.slice(), i;
    for (i = 0; i < all.length; i++) if (!all[i].leaving && !all[i].gone && pred(all[i])) leave(all[i]);
  }

  function liveCount() {
    var n = 0, i;
    for (i = 0; i < toasts.length; i++) if (!toasts[i].leaving && !toasts[i].gone) n++;
    return n;
  }

  function toast(text, opts) {
    opts = opts || {};
    var kind = kindOf(opts.kind), k = KINDS[kind];
    var message = text == null ? '' : String(text);
    var ms = typeof opts.ms === 'number' && isFinite(opts.ms) && opts.ms >= 0 ? opts.ms : k.ms;
    var key = kind + '|' + message;
    var about = typeof opts.about === 'string' && opts.about !== '' ? opts.about : null;
    var own = opts.about === undefined && kind !== 'ok' && sheet && !sheet.closing && !sheet.done ? sheet : null;

    purge();
    if (about) settle(function (x) { return x.about === about && x.key !== key; });
    var t = findToast(key);
    if (t) {                                            // the same message again: the same toast, kept longer
      t.ms = ms;
      if (about) t.about = about;
      if (own) { t.sheet = own; t.turn = own.turn; }
      if (t.leaving) {                                  // halfway through leaving: reverse from where it is
        t.leaving = false;
        window.clearTimeout(t.removeTimer);
        t.el.setAttribute('data-mounted', '');
      }
      arm(t);
      return t.el;
    }

    while (liveCount() >= MAX_TOASTS) {                 // a burst must not bury the screen: the oldest makes room
      var i;
      for (i = 0; i < toasts.length; i++) if (!toasts[i].leaving && !toasts[i].gone) { leave(toasts[i]); break; }
    }

    var el = doc().createElement('dialog');
    el.className = 'ov-toast ov-toast-' + kind;
    el.innerHTML = '<div class="ov-toast-msg"' + (kind === 'bad' ? ' role="alert"' : '') + '>'
      + '<span class="ov-toast-kind">' + draw(k.icon, 18) + '<span>' + esc(w(k.word)) + '</span></span>'
      + '<span class="ov-toast-text">' + esc(message) + '</span></div>'
      + '<button type="button" class="btn btn-quiet ov-toast-close">' + esc(w('close')) + '</button>';
    el.setAttribute('open', '');                        // not show(): that runs the focusing steps and would take focus
    t = { key: key, el: el, ms: ms, leaving: false, gone: false, about: about, sheet: own, turn: own ? own.turn : 0 };
    toasts.push(t);
    el.querySelector('.ov-toast-close').addEventListener('click', function () { leave(t); });
    ensureLane().appendChild(el);
    flush(el);
    el.setAttribute('data-mounted', '');
    arm(t);
    return el;
  }

  register();

  window.V2 = { openSheet: openSheet, closeSheet: closeSheet, confirmDialog: confirmDialog, toast: toast,
    // Round 5: the question before a sheet with something entered is closed, and what the trail listens to.
    sheetHolds: sheetHolds, askCloseSheet: askCloseSheet, sheetOpen: sheetOpen, questionOpen: questionOpen, answerNo: answerNo,
    onSheet: onSheet };
})(window);
