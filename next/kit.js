/* Saathi Next kit: every component the screens are drawn from. Plain script, ES5, one global (Kit).
 * Styles: next/kit.css (tokens in next/tokens.css). Words: W (next/words.js). Icons: Icon (next/icons.js).
 * Test: test_next_kit.js. Spec: saathi-next-frontend-slices.md "N1", saathi-next-ui.md section 4, and the Juice
 * files for the look.
 *
 * HOW A COMPONENT WORKS. Every component but the overlays returns an HTML string. The screen puts the string in
 * the page and wires it once with Kit.on(root, act, fn): one delegated click listener per root, matched on
 * data-act. The element a handler gets is the one that carries data-act, with `el.args` already set to the
 * `args` the component was drawn with (a string stays a string; anything else went through JSON). Text options
 * (title, sub, right, label) are plain text and are escaped here; pass { html: '...' } where markup is meant.
 * What is drawn again for a reason of its own (a save, a photo, the signal), and not in answer to the press it is
 * wired to, is drawn through Kit.afterPress(fn): it would take the button from under a finger (see there).
 *
 * The overlays (sheet, dialog, toast, note, picker) draw themselves into document.body and hand back a handle.
 *
 * WHAT A SHEET'S HANDLE HAS. el, update(html), renew(html) (the same view as things are now), close() -- which never asks -- and
 * three about what was typed:
 *   clean()   nothing typed here is unsaved now; the next `input` inside the sheet makes it dirty again. A control that saves the
 *             moment it is chosen (a file box, a select) carries data-k-saved: its `input` is not typing and never makes it dirty
 *   dirty()   true while closing it would ask; dirty(true) and dirty(false) say so
 *   ask()     a promise: true when it may be closed, after asking if it is dirty, in the sheet's own words
 * The desk's pane hands out the same names (next/desk.js handleFor), so a sheet need not know where it is drawn.
 *
 * W and Icon are looked up when something is drawn, never at load, so the script order in index.html does not
 * matter and a node test can require this file alone. */
var Kit = (function () {
  'use strict';

  /* ------------------------------------------------------------------ lookups */
  function words() { return typeof W !== 'undefined' ? W : require('./words.js'); }
  function icons() { return typeof Icon !== 'undefined' ? Icon : require('./icons.js'); }
  function t(id, a) { return words().t(id, a); }
  function ic(name, size) { return icons()(name, size); }
  function hasDom() { return typeof document !== 'undefined'; }

  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  /* text that may be markup: a string is escaped, { html } is trusted */
  function txt(v) { return v && typeof v === 'object' && v.html !== undefined ? v.html : esc(v); }
  function has(v) { return v !== undefined && v !== null && v !== ''; }

  function attrs(o) {
    var s = '';
    if (o.act) s += ' data-act="' + esc(o.act) + '"';
    if (o.args !== undefined) s += ' data-args="' + esc(typeof o.args === 'string' ? o.args : JSON.stringify(o.args)) + '"' + (typeof o.args === 'string' ? '' : ' data-json="1"');
    if (o.control) s += ' data-control="' + esc(o.control) + '"';
    return s;
  }

  /* ------------------------------------------------------------------ events */
  function parseArgs(el) {
    var a = el.getAttribute('data-args');
    if (a === null) return undefined;
    /* a string drawn as a string stays one ("7" is not 7): only args that were not strings carry data-json */
    if (el.getAttribute('data-json') === '1') { try { return JSON.parse(a); } catch (e) { return a; } }
    return a;
  }

  /* the reason a disabled control gives: its data-why, the hint line drawn after it (button()), or the hint of the
     sheet's action bar; the generic sentence when none says anything */
  function whyNot(el) {
    var hint = null, why = el.getAttribute('data-why') || '';
    if (!why) {
      var n = el.nextElementSibling;
      if (n && n.classList && n.classList.contains('k-hint')) hint = n;
      if (!hint && el.parentElement) hint = el.parentElement.querySelector('.k-hint');
      if (!hint && el.closest) { var sh = el.closest('.k-sheet'); if (sh) hint = sh.querySelector('.k-sheet-act .k-hint'); }
      why = hint && hint.textContent ? hint.textContent.replace(/^\s+|\s+$/g, '') : '';
    }
    if (hint && why) {
      hint.classList.add('k-hint-err');
      if (hint.scrollIntoView) { try { hint.scrollIntoView({ block: 'nearest' }); } catch (e) { hint.scrollIntoView(false); } }
    }
    shake(el);
    toast(why || t('kitNotYet'));
  }

  function on(root, act, fn) {
    var m = root.__kitActs;
    if (!m) {
      m = root.__kitActs = {};
      root.addEventListener('click', function (ev) {
        var el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
        while (el && root.contains(el)) {
          var f = m[el.getAttribute('data-act')];
          if (f) {
            /* a disabled control is still tappable so it can say why (owner, 11 Dec: a Save that would not save, with
               the reason off the bottom of the screen, looked like a broken app): the reason as a toast, the line
               under the button turned red and scrolled into view, and a shake. Nothing else runs. */
            if (el.getAttribute('aria-disabled') === 'true') { whyNot(el); return; }
            el.args = parseArgs(el);
            f(el, ev);
            return;
          }
          el = el.parentElement ? el.parentElement.closest('[data-act]') : null;
        }
      });
    }
    m[act] = fn;
  }

  /* A PRESS IS NOT LOST BECAUSE THE PAGE DREW THE BUTTON AGAIN UNDER IT (22 Dec 2026). Everything here is drawn with
     innerHTML, so drawing a screen or a sheet again replaces the very button somebody is pressing. Between the finger
     coming down and the click that takes the button's click away: with a mouse no click comes at all, with a finger it
     goes to whatever is under it by then, the next row or nothing. The tap was not taken, and nobody was told (measured
     with a mouse: a note written on the gate check and the next item pressed, nine presses of nine). So what draws for a
     reason other than the press itself asks here first: a save that landed, a photo that came back, a field that was
     left, a change a colleague made. What the press itself asked for is drawn at once, as before.

     No press on: fn runs now, before afterPress returns. A press on: fn runs just after the click it ends in, after that
     click's own handlers, once however often it was asked for, and in the order asked. A press is on from pointerdown
     until its click comes. What the click's handlers ask for themselves is not held: the desk draws the sheet under a
     closed one as it first was and, in the same moment, again as it is now, and with the second held back a bill stood
     there without its lines. The click comes after the lift: for a mouse at once, for a finger about 1 ms later (125 ms
     on a page kept busy, the most measured), and a finger's click brings the `change` and the blur of the field it
     leaves with it. So the lift is followed for CLICK_MS, which is also how long a press that ends in no click is waited
     for. One the browser took for a scroll says so (pointercancel), and what waited runs then. Nothing waits longer than
     PRESS_MS, whatever became of the press; that is longer than the gate's hold to release (screens/tonight.js HOLD_MS),
     which a redraw in the middle throws away.
     The space bar on a button is a press as well: its click comes when the key goes up, and to no button when another one
     stands there by then. Enter clicks as it goes down. */
  var CLICK_MS = 400, PRESS_MS = 2000;
  var press = null, afterIt = [], afterTimer = null;      // press: { id: the pointer's, ends: the timer that ends it, clicked }
  function afterPress(fn) {
    if (!press || press.clicked) { fn(); return; }
    if (afterIt.indexOf(fn) < 0) afterIt.push(fn);
    if (afterTimer === null) afterTimer = setTimeout(pressOver, PRESS_MS);
  }
  function pressOver() {
    var fns = afterIt;
    if (press) clearTimeout(press.ends);
    clearTimeout(afterTimer);
    press = null; afterIt = []; afterTimer = null;
    fns.forEach(function (fn) { try { fn(); } catch (x) { setTimeout(function () { throw x; }, 0); } });
  }
  /* A page that sends no presses (the node suites draw on a stand-in) has none on, ever. */
  if (hasDom() && document.addEventListener) {
    document.addEventListener('pointerdown', function (ev) {
      if (ev.button || ev.isPrimary === false) return;      // another button of the mouse, a second finger: neither clicks
      if (press) clearTimeout(press.ends);                  // a new press before the last one's click: what waits, waits for this one
      press = { id: ev.pointerId, ends: null, clicked: false };
      before = tap; tap = null;
    }, true);
    document.addEventListener('pointerup', function (ev) {
      if (press && ev.pointerId === press.id) press.ends = setTimeout(pressOver, CLICK_MS);
    }, true);
    document.addEventListener('pointercancel', function (ev) {
      if (press && ev.pointerId === press.id) pressOver();
    }, true);
    document.addEventListener('keydown', function (ev) {
      tap = before = null;
      if (ev.key !== ' ' || ev.repeat || !ev.target || !ev.target.closest || !ev.target.closest('button, summary, input[type="checkbox"], input[type="radio"]')) return;
      if (press) clearTimeout(press.ends);
      press = { id: 'space', ends: null, clicked: false };
    }, true);
    document.addEventListener('keyup', function (ev) {
      if (press && press.id === 'space' && ev.key === ' ') press.ends = setTimeout(pressOver, CLICK_MS);
    }, true);
    /* seen on its way down, before any handler has it: the timer runs when they are through, whatever they do with it */
    document.addEventListener('click', function (ev) {
      if (press) { press.clicked = true; clearTimeout(press.ends); press.ends = setTimeout(pressOver, 0); }
      if (tapAgain(ev)) { ev.stopImmediatePropagation(); ev.preventDefault(); }
    }, true);
  }

  /* THE SECOND OF TWO QUICK TAPS (25 Dec 2026). A Save closes its sheet on the first one, and the second fell on what
     stood in that place by then: a button of the sheet below, a row of the list. Thumbs do it, and so does everybody who
     double-clicks at the desk. So for SHUT_MS after a sheet has closed or a question was answered on a tap in it, one more
     tap on the same place is not taken. One on any other place is the person's next. So is one on a close or a back
     button: who closes two sheets, one after the other, presses twice in one place. A key pressed since then (Escape,
     Enter), a drag and Back are no tap, and a click that a script makes is nobody's. */
  var SHUT_MS = 500, SHUT_PX = 40, CLOSES = '.k-close, .k-pageback, .dk-back';
  var tap = null, before = null;               // the last tap and, from the next finger down, the one before it: { x, y, on: what it was on, up to the page, shut: when that closed }
  function tapAgain(ev) {
    if (!(ev.detail > 0)) return false;
    var was = before, ms = was && was.shut ? Date.now() - was.shut : -1;
    before = null;
    tap = { x: ev.clientX, y: ev.clientY, on: ev.composedPath ? ev.composedPath() : [], shut: 0 };
    if (!(ms >= 0 && ms < SHUT_MS) || Math.abs(was.x - tap.x) > SHUT_PX || Math.abs(was.y - tap.y) > SHUT_PX) return false;
    if (ev.target.closest && ev.target.closest(CLOSES)) return false;
    tap.shut = was.shut;                                    // a third one
    return true;
  }
  /* `el` has closed: a sheet, its scrim, a dialog (desk.js: a sheet in the pane) */
  function shut(el) { [tap, before].forEach(function (x) { if (x && el && x.on.indexOf(el) >= 0) x.shut = Date.now(); }); }

  /* ------------------------------------------------------------------ drawn again */
  /* renew(el, html): `html` where an earlier drawing of the same view stands, for what draws by itself: a change that
     somebody else made, a load that landed. It answers whether it drew.
     Nothing is drawn when it says what it said: a row that the keyboard has reached keeps its focus.
     A search box that has the cursor stays the element it is, and what is around it is drawn. A new box in its place ends
     the word that a phone's keyboard is still making, and at the desk everything around the box would have to wait until
     it is left (session.js editing): a list of what is owed went on saying the old sums meanwhile.
     `el.__said` is what was put there last. A drawing inside an element changes what the outer ones hold, so theirs goes. */
  function said(el, html) {
    if (!el) return;
    el.__said = html;
    for (var p = el.parentNode; p; p = p.parentNode) if (p.__said !== undefined) p.__said = null;
  }
  /* keepPlace(el, draw): draw() puts new elements into `el`, and whoever works with the keyboard keeps their place in it.
     The control that Tab had reached is another element by then, and the browser gives the focus of one that is gone to the
     page: the Enter that followed did nothing, without a word, and the way there with Tab began anew (25 Dec 2026, the
     office's desk with the keyboard alone: 3 walks of 60, each time a sync had drawn the page between the Tab and the
     Enter). So the focus goes to the same control in the new drawing: with several alike to the one at the same turn, and
     to none when it is not there any more. What draws may give the focus a place of its own, and then that holds.
     Only for a control the keyboard has reached (:focus-visible). The focus a click leaves is seen by nobody and goes with
     what was clicked, as ever: after a click on a place at the desk the arrows move in its list (desk.js onKey). A box
     that is typed in is not one: a search box is kept by renew (below) or app.js underTyping, and a form is not drawn over. */
  function knownBy(x) {
    var act = x.getAttribute('data-act');
    return act !== null ? 'act ' + act + ' ' + x.getAttribute('data-args') : x.id ? 'id ' + x.id : x.getAttribute('href') ? 'to ' + x.getAttribute('href') : '';
  }
  function reached(x) {
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName)) return false;
    try { return x.matches(':focus-visible'); } catch (e) { return false; }      // a browser that does not know the word
  }
  function keepPlace(el, draw) {
    var at = el && hasDom() ? document.activeElement : null, name = '', turn = 0;
    function alike() { return Array.prototype.filter.call(el.querySelectorAll('[data-act], [id], [href]'), function (x) { return knownBy(x) === name; }); }
    if (at && at !== el && el.contains(at) && reached(at)) name = knownBy(at);
    if (name) turn = alike().indexOf(at);
    var r = draw();
    if (name && (!document.activeElement || document.activeElement === document.body)) {
      var now = alike(), to = now[Math.min(turn, now.length - 1)];
      if (to) to.focus({ preventScroll: true });
    }
    return r;
  }
  function renew(el, html) {
    if (!el || el.__said === html) return false;
    said(el, html);
    var box = hasDom() ? document.activeElement : null, made = null, twin = null;
    if (box && box.id && box.classList && box.classList.contains('k-search-in') && el.contains(box)) {
      made = document.createElement('div');
      made.innerHTML = html;
      twin = made.querySelector('[id="' + box.id + '"]');
    }
    /* up from the box to `el`, at each step what stands beside it is taken from the new drawing */
    while (twin && box !== el && twin !== made) {
      var p = box.parentNode, q = twin.parentNode;
      while (p.firstChild !== box) p.removeChild(p.firstChild);
      while (p.lastChild !== box) p.removeChild(p.lastChild);
      while (q.firstChild !== twin) p.insertBefore(q.firstChild, box);
      while (twin.nextSibling) p.appendChild(twin.nextSibling);
      box = p; twin = q;
    }
    if (!twin || box !== el || twin !== made) keepPlace(el, function () { el.innerHTML = html; });      // no box, or it stands somewhere else now
    return true;
  }

  /* ------------------------------------------------------------------ avatar */
  /* section 4.16. Latin: first letter of the first word and of the last word. Devanagari: one initial, the
     first consonant plus its nukta, one vowel sign and one candrabindu/anusvara; a virama ends it, so a
     conjunct shows its first consonant only. */
  function initials(name) {
    var n = String(name === null || name === undefined ? '' : name).replace(/^\s+|\s+$/g, '');
    // A role note in brackets ("Bhuwan (Owner)") is not part of the name: initials skip it.
    var bare = n.replace(/\s*[\(\[][^\)\]]*[\)\]]?/g, '').replace(/^\s+|\s+$/g, '');
    if (bare) n = bare;
    if (!n) return '?';
    var words2 = n.split(/\s+/);
    var first = words2[0];
    var c0 = first.charCodeAt(0);
    if (c0 >= 0x0900 && c0 <= 0x097F) {
      var out = first.charAt(0), i = 1, c;
      c = first.charCodeAt(i);
      if (c === 0x093C) { out += first.charAt(i); i++; }
      c = first.charCodeAt(i);
      if (c >= 0x093E && c <= 0x094C) { out += first.charAt(i); i++; }
      c = first.charCodeAt(i);
      if (c === 0x0901 || c === 0x0902) { out += first.charAt(i); }
      return out;
    }
    var a = firstChar(first).toUpperCase();
    if (words2.length >= 2) a += firstChar(words2[words2.length - 1]).toUpperCase();
    return a;
  }
  /* a word's first character, whole: charAt(0) of a name that starts with an emoji is half of it (client sweep, C1) */
  function firstChar(w) {
    var c = w.charCodeAt(0), d = w.charCodeAt(1);
    return c >= 0xD800 && c <= 0xDBFF && d >= 0xDC00 && d <= 0xDFFF ? w.slice(0, 2) : w.charAt(0);
  }

  /* djb2 over the UTF-16 units of the lower-cased, trimmed English name; index = hash mod 8 */
  function avatarColour(name) {
    var s = String(name === null || name === undefined ? '' : name).replace(/^\s+|\s+$/g, '').toLowerCase();
    var h = 5381;
    for (var i = 0; i < s.length; i++) h = ((h * 33) + s.charCodeAt(i)) >>> 0;
    var idx = h % 8;
    return { bg: 'var(--av-' + idx + ')', fg: 'var(--ink)', index: idx };
  }

  function avatar(o) {
    var size = o.size || 34;
    var c = avatarColour(o.name);
    var fs = size < 30 ? 11 : size < 40 ? 13 : size < 70 ? 14 : Math.round(size * 0.3);
    return '<span class="k-av"' + (has(o.id) ? ' data-id="' + esc(o.id) + '"' : '') +
      ' style="width:' + size + 'px;height:' + size + 'px;font-size:' + fs + 'px;background-color:' + c.bg + ';color:' + c.fg + '" aria-hidden="true">' +
      esc(initials(o.name)) + (face(o.src) ? '<img class="k-av-img" src="' + pic(o.src) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') + '</span>';
  }

  /* A face photo over the initials (owner, 17 Dec: "the People section doesn't show the images of people"). A PDF is not
     a face. The initials stay underneath, so a picture that will not load (offline, a deleted upload) is taken away and
     leaves them, never a broken-image mark: one capture listener on the document, since 'error' does not bubble. */
  function face(src) {
    return typeof src === 'string' && src !== '' && !/^data:application\/pdf[;,]/i.test(src) && !/\.pdf(?:$|[?#])/i.test(src);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('error', function (e) {
      var el = e.target, av = el && el.tagName === 'IMG' && el.className === 'k-av-img';
      if (el && el.tagName === 'IMG' && toAskAgain(el)) { if (av) el.style.visibility = 'hidden'; return; }
      if (av && el.parentNode) el.parentNode.removeChild(el);
    }, true);
    document.addEventListener('click', watchCamera, true);
  }

  /* THE ADDRESS A PICTURE IS ASKED AT, escaped, for `src`: every <img> of a record's picture takes it from here
     (saathi-next-photos-signed-in-ui.md 3). An upload of ours, wherever its record says it lies -- the photo store's public
     address, this server's disk -- is asked of the server itself, which opens it for somebody signed in. Anything else, a
     picture still on this phone among them, is as it is. The record keeps the address it has. */
  var UPLOAD = /^(?:https?:\/\/[^\/?#]+)?\/(?:[^?#]*\/)?([0-9a-f]{32}\.(?:jpg|png|pdf))$/;
  function pic(src) {
    var m = typeof src === 'string' ? UPLOAD.exec(src) : null;
    return esc(m ? '/photos/' + m[1] : src);
  }

  /* One the server did not give is asked for once more after its next answer (session.js, picsAgain): a phone that was off
     for two days has no pass for pictures until its first pull brings one, a moment after the first screen is drawn. */
  var missed = [];
  function toAskAgain(el) {
    if (el.__kMissed || String(el.getAttribute('src')).indexOf('/photos/') !== 0) return false;
    el.__kMissed = true;
    missed = missed.filter(function (x) { return document.contains(x); });   // drawn over since, all through a day with no signal
    missed.push(el);
    return true;
  }
  function picsAgain() {
    var list = missed;
    missed = [];
    list.forEach(function (el) {
      if (!document.contains(el)) return;
      el.style.visibility = '';
      el.setAttribute('src', el.getAttribute('src'));
    });
  }

  /* A PICTURE THAT COMES BACK TO A BOX NO LONGER ON THE PAGE (22 Dec 2026). The camera covers the page for as long as
     somebody takes over a photo, and the sheet under it can be drawn again meanwhile, by the photo before it landing. The
     browser hands the picture to the very box the camera was opened from: taken off the page by then, its `change` reached
     nobody, and the photo was gone without a word (measured on a slow line: the gate check's second photo of two taken one
     after the other, and the job card's). So a box that has opened the camera is listened to itself. A picture that finds
     it taken off its sheet is handed to that sheet, in a copy of the box, as if it had been chosen there. `cameraBox` is
     what keeps it: the browser holds a box that is off the page only loosely, and could clear it away with its picture. */
  var cameraBox = null;
  function watchCamera(ev) {
    var box = ev.target, host;
    if (!box || box.tagName !== 'INPUT' || box.type !== 'file' || !box.closest) return;
    cameraBox = box;
    host = box.__kSheet ? null : box.closest('[data-sheet]');
    if (!host) return;
    box.__kSheet = host;
    box.addEventListener('change', function () {
      var copy;
      if (host.contains(box) || !box.files || !box.files.length) return;
      copy = box.cloneNode(false);
      copy.files = box.files;
      host.appendChild(copy);
      copy.dispatchEvent(new Event('input', { bubbles: true }));
      copy.dispatchEvent(new Event('change', { bubbles: true }));
      if (copy.parentNode) copy.parentNode.removeChild(copy);
    });
  }

  /* ------------------------------------------------------------------ plain components */
  function badge(text, tone) {
    return '<span class="k-badge k-b-' + esc(tone || 'grey') + '">' + esc(text) + '</span>';
  }

  function header(o) {
    var av = o.avatar ? '<button type="button" class="k-avatar-btn" data-act="profile" aria-label="' + esc(t('kitProfile')) + '">' +
      avatar({ id: o.avatar.id, name: o.avatar.name, size: 34 }) + '</button>' : '';
    return '<header class="k-header"><div class="k-header-t"><h1 class="k-title">' + txt(o.title) + '</h1>' +
      (has(o.sub) ? '<p class="k-sub">' + txt(o.sub) + '</p>' : '') + '</div>' + av + '</header>';
  }

  function search(o) {
    return '<label class="k-search">' + ic('search', 15) +
      '<input class="k-search-in" id="' + esc(o.id) + '" type="search" autocomplete="off" placeholder="' + esc(o.placeholder) + '" aria-label="' + esc(o.placeholder) + '">' +
      '</label>';
  }

  function group(o) {
    var head = '';
    if (o.head && typeof o.head === 'object' && o.head.title !== undefined) {
      var l = o.head.link;
      head = '<div class="k-section"><h2 class="k-section-t">' + txt(o.head.title) + '</h2>' +
        (l ? '<button type="button" class="k-link"' + attrs(l) + '>' + esc(l.label) + '</button>' : '') + '</div>';
    } else if (has(o.head)) {
      head = '<div class="k-section"><h2 class="k-section-t">' + txt(o.head) + '</h2></div>';
    }
    return '<section class="k-groupw">' + head + '<div class="k-group">' + (o.rows || []).join('') + '</div>' +
      (has(o.foot) ? '<p class="k-foot">' + txt(o.foot) + '</p>' : '') + '</section>';
  }

  function row(o) {
    var lead = '';
    if (o.dot) lead = '<span class="k-dot-s k-bg-' + esc(o.dot) + '"></span>';
    else if (o.icon) lead = '<span class="k-tile-ic k-t-' + esc(o.icon.tone || 'grey') + '">' + ic(o.icon.name, 17) + '</span>';
    else if (o.avatar) lead = avatar({ id: o.avatar.id, name: o.avatar.name, src: o.avatar.src, size: 34 });
    var right = '';
    if (has(o.right)) {
      var r = o.right;
      var tone = r && typeof r === 'object' && r.tone ? ' k-tone-' + esc(r.tone) : '';
      var inner = r && typeof r === 'object' && r.text !== undefined ? esc(r.text) : txt(r);
      right = '<span class="k-row-r' + tone + '">' + inner + '</span>';
    }
    var tag = o.act ? 'button' : 'div';
    return '<' + tag + (o.act ? ' type="button"' : '') + ' class="k-row' + (o.act ? ' k-row-tap' : '') + '"' + attrs(o) + '>' +
      lead +
      '<span class="k-row-main"><span class="k-row-title">' + txt(o.title) + '</span>' +
      (has(o.sub) ? '<span class="k-row-sub">' + txt(o.sub) + '</span>' : '') + '</span>' +
      right + (o.badge || '') + (o.chevron ? '<span class="k-chev">' + ic('chevron', 14) + '</span>' : '') +
      '</' + tag + '>';
  }

  /* segmented control: the thumb is its own element so it can slide (transform only). The track's data-i is
     the selected index, which is all the stylesheet needs to place the thumb. */
  function segmented(o) {
    var on = 0;
    var btns = o.items.map(function (it, i) {
      var sel = it.id === o.on;
      if (sel) on = i;
      return '<button type="button" role="tab" class="k-seg-b' + (sel ? ' on' : '') + '" aria-selected="' + sel + '" data-act="' + esc(o.id) + '" data-args="' + esc(it.id) + '">' + esc(it.label) + '</button>';
    }).join('');
    return '<div class="k-seg" role="tablist" data-i="' + on + '" style="--n:' + o.items.length + '"><span class="k-seg-thumb"></span>' + btns + '</div>';
  }

  /* A count that is still being read is asked for as `count: undefined`: its place is kept, as wide as one figure, or the
     buttons go to a second line when the counts come and everything under them moves down. */
  function chips(o) {
    return '<div class="k-chips" role="tablist">' + o.items.map(function (it) {
      var sel = it.id === o.on, known = it.count !== undefined && it.count !== null;
      return '<button type="button" role="tab" class="k-chip' + (sel ? ' on' : '') + '" aria-selected="' + sel + '" data-act="' + esc(o.id) + '" data-args="' + esc(it.id) + '">' +
        esc(it.label) + (known ? ' <span class="k-chip-n">' + esc(it.count) + '</span>' : 'count' in it ? ' <span class="k-chip-n" aria-hidden="true">\u2007</span>' : '') + '</button>';
    }).join('') + '</div>';
  }

  /* hero: the one big card a home opens with. kind 'figure' (default) is the Today / Money total; 'action' is
     the in-hand job and the driver's check-in, with the bigger radius. */
  function hero(o) {
    var tag = o.act ? 'button' : 'div';
    return '<' + tag + (o.act ? ' type="button"' : '') + ' class="k-hero' + (o.kind === 'action' ? ' k-hero-act' : '') + (o.act ? ' k-press' : '') + '"' + attrs(o) + '>' +
      '<span class="k-hero-main">' +
      (has(o.label) ? '<span class="k-hero-label">' + txt(o.label) + '</span>' : '') +
      (has(o.value) ? '<span class="k-hero-value">' + txt(o.value) + (has(o.unit) ? ' <span class="k-hero-unit">' + esc(o.unit) + '</span>' : '') + '</span>' : '') +
      (has(o.sub) ? '<span class="k-hero-sub k-tone-' + esc(o.tone || 'grey') + '">' + txt(o.sub) + '</span>' : '') +
      (o.body || '') +
      '</span>' + (o.aside || '') + '</' + tag + '>' +
      (has(o.foot) ? '<p class="k-foot k-foot-hero">' + txt(o.foot) + '</p>' : '');
  }

  /* tile: a stat tile, or with tone 'dark' the black action tile of the Counter (label, icon, no value) */
  function tile(o) {
    var tag = o.act ? 'button' : 'div';
    return '<' + tag + (o.act ? ' type="button"' : '') + ' class="k-tile' + (o.tone === 'dark' ? ' k-tile-dark' : '') + (o.act ? ' k-press' : '') + '"' + attrs(o) + '>' +
      (o.icon ? '<span class="k-tile-i">' + ic(o.icon, 20) + '</span>' : '') +
      '<span class="k-tile-label">' + txt(o.label) + '</span>' +
      (has(o.value) ? '<span class="k-tile-value">' + txt(o.value) + (has(o.unit) ? ' <span class="k-tile-unit">' + esc(o.unit) + '</span>' : '') + '</span>' : '') +
      '</' + tag + '>';
  }

  /* button: primary (black pill), secondary (grey pill), plain (text). aria-disabled, never the disabled
     attribute, and a disabled button always has a hint line saying what is missing. */
  function button(o) {
    var kind = o.kind || 'primary';
    var dis = o.disabled ? ' aria-disabled="true"' : '';
    return '<button type="button" class="k-btn k-btn-' + esc(kind) + '"' + attrs(o) + dis + '>' +
      (o.icon ? ic(o.icon, 18) : '') + '<span>' + txt(o.label) + '</span></button>' +
      (has(o.hint) ? '<p class="k-hint" aria-live="polite">' + esc(o.hint) + '</p>' : '');
  }

  /* the floating white pill. Buttons carry data-act="tab" and data-args=<item id>. */
  function tabbar(o) {
    return '<nav class="k-tabbar"><div class="k-tabbar-in" style="--n:' + o.items.length + '">' + o.items.map(function (it) {
      var sel = it.id === o.on;
      return '<button type="button" class="k-tab' + (sel ? ' on' : '') + '" data-act="tab" data-args="' + esc(it.id) + '"' + (sel ? ' aria-current="page"' : '') + '>' +
        '<span class="k-tab-ic">' + ic(it.icon, 19) + (it.count ? '<span class="k-tab-n">' + (it.count > 99 ? '99+' : esc(it.count)) + '</span>' : '') + '</span>' +
        '<span class="k-tab-l">' + esc(it.label) + '</span></button>';
    }).join('') + '</div></nav>';
  }

  function empty(o) {
    return '<div class="k-empty">' + ic(o.icon || 'check-circle', 44) + '<h2 class="k-empty-t">' + txt(o.title) + '</h2>' +
      (has(o.sub) ? '<p class="k-empty-s">' + txt(o.sub) + '</p>' : '') + '</div>';
  }

  /* static grey shapes, nothing moves (section 4.19) */
  function skeleton(n) {
    var rows = '';
    for (var i = 0; i < (n || 3); i++) rows += '<div class="k-sk-row"><span class="k-sk-sq"></span><span class="k-sk-bars"><i class="k-sk-bar k-sk-a"></i><i class="k-sk-bar k-sk-b"></i></span></div>';
    return '<div class="k-group k-sk" aria-busy="true"><span class="k-vh">' + esc(t('kitLoading')) + '</span>' + rows + '</div>';
  }

  function error(o) {
    return '<div class="k-group">' + row({ act: o.act, args: o.args, title: o.title, sub: t('kitTapRetry'), icon: { name: 'warning', tone: 'red' } }) + '</div>';
  }

  /* section 4.19 "Time". ts and now are epoch milliseconds. A ts that is no date at all (NaN, a missing field) draws
     nothing: it would reach t('kitMon' + NaN), an unregistered word, and the throw takes the whole screen with it. */
  function ago(ts, now) {
    if (!isFinite(new Date(ts).getTime())) return '';
    var diff = now - ts;
    if (diff < 60000) return t('justNow');
    var min = Math.floor(diff / 60000);
    if (min < 60) return t('minAgo', [min]);
    var h = Math.floor(diff / 3600000);
    if (h < 24) return t('hAgo', [h]);
    var d = new Date(ts), n = new Date(now);
    var p2 = function (x) { return (x < 10 ? '0' : '') + x; };
    var hm = p2(d.getHours()) + ':' + p2(d.getMinutes());
    var dayBefore = new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1);
    if (d.getFullYear() === dayBefore.getFullYear() && d.getMonth() === dayBefore.getMonth() && d.getDate() === dayBefore.getDate()) return t('kitYesterdayAt', [hm]);
    var mon = t('kitMon' + d.getMonth());
    /* "3 Jan at 14:05" is this year's: one of last January, not a year old yet, says its year */
    if (diff > 365 * 86400000 || (diff > 180 * 86400000 && d.getFullYear() !== n.getFullYear())) return t('kitDateYear', [d.getDate(), mon, d.getFullYear()]);
    return t('kitDateAt', [d.getDate(), mon, hm]);
  }

  /* A day as the screens write it, "3 Dec", or "3 Dec 2025" with the year; month() is the month alone. The screens'
     day helpers draw through these rather than look the month word up themselves, so one guard holds for them all:
     a ts that is no date draws nothing, as in ago(), for the same reason. */
  function month(ts) {
    var d = new Date(ts);
    return isFinite(d.getTime()) ? t('kitMon' + d.getMonth()) : '';
  }
  /* The app's clock, handed over once at its start (app.js): what "this year" is told by. Without one, as in the node
     suites, which fix a time of their own, today is not known and no year is added. */
  var clock = null;
  function setClock(fn) { clock = typeof fn === 'function' ? fn : null; }
  function otherYear(ts) { return !!clock && new Date(ts).getFullYear() !== new Date(clock()).getFullYear(); }
  /* `withYear` left out: with the year when it is not this one's, so a bill of last December is not taken for one of the
     next. True or false is the caller's own choice. */
  function day(ts, withYear) {
    var d = new Date(ts), mon = month(d);
    if (!mon) return '';
    return (withYear === undefined ? otherYear(ts) : withYear) ? t('kitDateYear', [d.getDate(), mon, d.getFullYear()]) : d.getDate() + ' ' + mon;
  }

  /* Optional extras, all backwards compatible (a call with only id, label, type, value, inputmode draws as it
     always did): placeholder, maxlength, list (a datalist id), min and max, autocap 'characters', unit (text after the input),
     stack (label above a full-width input). Their styles are next/sheets/sheets.css (sh-). */
  function field(o) {
    var caps = o.autocap === 'characters';
    return '<label class="k-field' + (o.stack ? ' sh-stack' : '') + '" for="' + esc(o.id) + '"><span class="k-field-l">' + txt(o.label) + '</span>' +
      '<input class="k-field-in" id="' + esc(o.id) + '" type="' + esc(o.type || 'text') + '"' +
      (has(o.value) ? ' value="' + esc(o.value) + '"' : '') + (o.inputmode ? ' inputmode="' + esc(o.inputmode) + '"' : '') +
      (has(o.placeholder) ? ' placeholder="' + esc(o.placeholder) + '"' : '') +
      (has(o.maxlength) ? ' maxlength="' + esc(o.maxlength) + '"' : '') +
      (has(o.list) ? ' list="' + esc(o.list) + '"' : '') +
      (has(o.min) ? ' min="' + esc(o.min) + '"' : '') + (has(o.max) ? ' max="' + esc(o.max) + '"' : '') +
      (caps ? ' autocapitalize="characters" spellcheck="false"' : '') + ' autocomplete="off">' +
      (has(o.unit) ? '<span class="sh-unit">' + esc(o.unit) + '</span>' : '') + '</label>';
  }

  function photo(o) {
    return '<div class="k-photo"><span class="k-photo-l">' + txt(o.label) + '</span>' +
      '<label class="k-photo-slot" aria-label="' + esc(t('kitTakePhoto')) + '">' + ic('camera', 22) +
      '<input class="k-vh" id="' + esc(o.id) + '" type="file" accept="image/*" capture="environment"></label></div>';
  }

  /* The line for a chosen file that is no picture, put under its box. A form that draws itself again says `on`; one that
     does not takes `hidden` off the line it has. The box is emptied by whoever says it, so the same file can be chosen. */
  function picBad(id, on) {
    return '<p class="sh-err" id="' + esc(id) + '" role="alert"' + (on ? '' : ' hidden') + '>' + esc(t('kPicBad')) + '</p>';
  }

  function dots(total, filled) {
    var s = '';
    for (var i = 0; i < total; i++) s += '<span class="k-dotp' + (i < filled ? ' on' : '') + '"></span>';
    return '<div class="k-dots" role="img" aria-label="' + esc(t('kitDigits', [filled, total])) + '">' + s + '</div>';
  }

  /* data-empty is set while no digit is entered, which hides the delete key (fade). The screen removes it
     with el.removeAttribute('data-empty') on the first digit. */
  function keypad() {
    var k = '';
    for (var i = 1; i <= 9; i++) k += '<button type="button" class="k-key" data-act="key" data-args="' + i + '">' + i + '</button>';
    return '<div class="k-keypad" data-empty="1">' + k + '<span class="k-key-gap"></span>' +
      '<button type="button" class="k-key" data-act="key" data-args="0">0</button>' +
      '<button type="button" class="k-key k-key-del" data-act="del" aria-label="' + esc(t('kitDelete')) + '">' + ic('delete-key', 22) + '</button></div>';
  }

  function shake(el) {
    if (!el) return;
    el.classList.remove('k-shake');
    void el.offsetWidth;
    el.classList.add('k-shake');
    var done = function () { el.classList.remove('k-shake'); el.removeEventListener('animationend', done); };
    el.addEventListener('animationend', done);
    setTimeout(done, 400);
  }

  /* ------------------------------------------------------------------ overlays */
  function layer(cls) {
    var d = document.createElement('div');
    d.className = 'k-layer ' + cls;
    document.body.appendChild(d);
    return d;
  }
  function reduced() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  var stack = [];          /* open sheets and the pages on them (openPage), innermost last */
  var sheetHost = null;    /* desk: fn(spec) renders into the detail pane */
  var asking = [];         /* each question up (dialog), as the call that answers it, newest last */
  var inerted = [];
  var ignorePops = 0;
  var wired = false;
  var uid = 0;

  function setInert(on) {
    if (on) {
      if (inerted.length) return;
      for (var i = 0; i < document.body.children.length; i++) {
        var c = document.body.children[i];
        if (/\bk-layer\b/.test(c.className) || c.hasAttribute('inert') || c.tagName === 'SCRIPT') continue;
        c.setAttribute('inert', '');
        inerted.push(c);
      }
    } else {
      inerted.forEach(function (c) { c.removeAttribute('inert'); });
      inerted = [];
    }
  }

  function actionsHtml(a) {
    if (!a) return '';
    var list = Array.isArray(a) ? a : [a];
    return '<div class="k-sheet-act k-n' + list.length + '">' + list.join('') + '</div>';
  }

  /* A medium sheet rests showing half the window, or all of its content when that is taller, never less: the part
     of a sheet below the window cannot be scrolled to, so content cut there was out of reach. On the Windows 7 desk
     (16 Dec, a crew manager's recording) the diesel fill sheet stopped at "Logged" and "Edit this fill" sat below the
     taskbar with no way to it. Content taller than the sheet rests at large, where the body scrolls. */
  function restingTransform(e) {
    if (e.detent !== 'medium') return '';
    var h = e.el.offsetHeight;
    var b = e.el.querySelector('.k-sheet-body');
    var need = 0;
    if (b && b.lastElementChild) {
      /* the body is flex: 1, so its scrollHeight is never below the sheet's: measure to the end of its last child */
      var cs = getComputedStyle(b), lc = b.lastElementChild;
      var used = lc.getBoundingClientRect().bottom - b.getBoundingClientRect().top + b.scrollTop +
        (parseFloat(getComputedStyle(lc).marginBottom) || 0) + (parseFloat(cs.paddingBottom) || 0);
      need = h - b.clientHeight + Math.ceil(used);
    }
    var off = Math.max(0, h - Math.max(Math.round(window.innerHeight * 0.5), need));
    return off > 0 ? 'translateY(' + off + 'px)' : '';
  }

  /* What a sheet with typing asks before it goes, closed or replaced by a third. A sheet that opened with
     confirmClose says its own words (a show-once PIN is not "Discard this?"). Resolves true on Discard. */
  function askDiscard(e) {
    var cc = e.confirmClose || {};
    return dialog({ title: has(cc.title) ? cc.title : t('kitDiscardTitle'), body: has(cc.body) ? cc.body : t('kitDiscardMsg'),
      ok: has(cc.ok) ? cc.ok : t('kitDiscard'), cancel: has(cc.cancel) ? cc.cancel : t('kitKeepEditing'), danger: true });
  }

  function requestClose(e) {
    /* every way a person closes a sheet, except Save, asks first when they typed something */
    if (e.dirty) {
      askDiscard(e).then(function (ok) {
        if (ok) closeEntry(e, false);
        else snapBack(e);
      });
      return;
    }
    closeEntry(e, false);
  }

  function snapBack(e) {
    if (!e.page) {                                          // a page has no scrim and nothing of it moved
      e.el.style.transition = '';
      e.el.style.transform = e.rest;
      /* as the sheet opened it: the stylesheet's own opacity for a scrim is 0, so '' took the scrim away from a sheet still
         open (after Keep editing, and after a drag let go short) */
      e.scrim.style.opacity = '1';
    }
    if (e.popped) { e.popped = false; e.pushed = false; pushEntry(e); }
  }

  /* Every sheet pushes one history entry, so the phone's Back closes it, and closing it goes Back once (closeEntry).
     That Back lands later, as a popstate, and an entry pushed before it lands is the one it takes away (client sweep,
     17 Dec, F5): a picker's close and the next sheet's open come in one tick (the seat picker after the bus, the note
     for the person picked), the new sheet was left with no entry of its own, and closing or saving it went Back past
     the app's first page, out of the app. So while a Back of the kit's own is on its way, a push waits, and the
     popstate that ends the wait makes it (flushPushes). */
  function pushEntry(e) {
    if (ignorePops > 0) { e.pushLater = true; return; }
    try { history.pushState({ kitSheet: e.id }, ''); e.pushed = true; } catch (err) { e.pushed = false; }
  }
  function flushPushes() {
    for (var i = 0; i < stack.length; i++) {
      if (stack[i].pushLater) { stack[i].pushLater = false; pushEntry(stack[i]); }
    }
  }
  /* an entry of the kit's whose sheet is no longer open: one a Back of the kit's own is still on its way past */
  function deadEntry(st) {
    if (!st || typeof st.kitSheet !== 'string') return false;
    for (var i = 0; i < stack.length; i++) if (stack[i].id === st.kitSheet && stack[i].pushed && !stack[i].popped) return false;
    return true;
  }

  function closeEntry(e, viaPop) {
    var i = stack.indexOf(e);
    if (i < 0) return;
    /* a page stands in its sheet's place: with that gone it has none, so the pages on this one go first */
    for (var n = 0; n < 9 && stack[i + 1] && stack[i + 1].page; n++) closeEntry(stack[i + 1], false);
    i = stack.indexOf(e);
    if (i < 0) return;                                      // a page's onClose closed it
    stack.splice(i, 1);
    if (!viaPop && !e.popped) { shut(e.el); shut(e.scrim); }
    if (!viaPop && e.pushed && !e.popped) { ignorePops++; history.back(); }
    if (e.onClosing) e.onClosing();
    var origin = e.origin && e.origin.isConnected ? e.origin : null;
    /* A page goes at once, and in this order: it is off the page, what it covered can be used, the cursor is back where
       it came from without the list under it moving, and only then its onClose draws whatever it draws. */
    if (e.page) {
      if (e.el.parentNode) e.el.parentNode.removeChild(e.el);
      if (stack.length) stack[stack.length - 1].el.removeAttribute('inert');
      if (origin && typeof origin.focus === 'function') origin.focus({ preventScroll: true });
      if (e.onClose) e.onClose();
      return;
    }
    e.el.style.transition = '';
    e.scrim.style.opacity = '0';
    if (!reduced()) {
      var dy = '100%';
      if (origin) {
        var oy = origin.getBoundingClientRect().top - e.el.getBoundingClientRect().top;
        if (oy > 48 && oy < window.innerHeight) { dy = oy + 'px'; e.el.style.opacity = '0'; }
      }
      e.el.style.transform = 'translateY(' + dy + ')';
    } else e.el.style.opacity = '0';
    if (!stack.length) setInert(false);
    else if (stack.length) stack[stack.length - 1].el.removeAttribute('inert');
    setTimeout(function () {
      if (e.el.parentNode) e.el.parentNode.removeChild(e.el);
      if (e.scrim.parentNode) e.scrim.parentNode.removeChild(e.scrim);
      if (origin && origin.isConnected && typeof origin.focus === 'function') origin.focus();
      if (e.onClose) e.onClose();
    }, 270);
  }

  function wireGlobal() {
    if (wired) return;
    wired = true;
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && stack.length && !document.querySelector('.k-dialog')) {
        ev.preventDefault();
        requestClose(stack[stack.length - 1]);
      }
      if (ev.key === 'Tab' && stack.length) {
        var e = stack[stack.length - 1];
        var f = e.el.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (ev.shiftKey && (document.activeElement === first || !e.el.contains(document.activeElement))) { ev.preventDefault(); last.focus(); }
        else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
      }
    });
    window.addEventListener('popstate', function (ev) {
      if (ignorePops > 0) {
        ignorePops--;
        /* Two closes in one tick (app.js closeSheets, crew.js closeAll) go Back twice. Chrome lands each Back as a
           popstate of its own (measured on the tests' Chromium; the office's Chrome 109 is not measured), so the first
           lands on the closed sheet's own entry. Landing anywhere else means the Backs were taken as one and no more
           are coming: waiting for them would hold every push from then on. */
        if (ignorePops > 0 && !deadEntry(ev.state)) ignorePops = 0;
        if (ignorePops === 0) flushPushes();
        return;
      }
      if (stack.length && asking.length) {
        /* Back while a question is up answers it as Escape does, with its safe answer. It used to reach the sheet under
           the question, which asked again: a second "Discard this?" over the first (review, 19 Dec). The Back took the
           newest entry of the kit's still on the history: the top sheet's, or the one under it when the question came
           from a Back already. It is put back, so every sheet open still has its own; the top sheet's comes back when
           its question is answered (snapBack). */
        for (var i = stack.length - 1; i >= 0; i--) {
          if (stack[i].pushed && !stack[i].popped) { stack[i].pushed = false; pushEntry(stack[i]); break; }
        }
        asking[asking.length - 1](false);
        return;
      }
      if (stack.length) {
        var e = stack[stack.length - 1];
        e.popped = true;
        requestClose(e);
      }
    });
  }

  /* The grab and the head drag the sheet. A press on one listens to the whole page until it is let go, so a drag that
     leaves the handle goes on. The pointer used to be taken onto the sheet's element at the press (setPointerCapture),
     and every move went there, where nothing listens: no sheet ever moved, so none closed by a drag (review, 19 Dec).
     Nothing takes the pointer now, because a taken pointer takes its click with it: Chrome sends that click to the
     element holding the pointer (measured on the tests' Chrome; the office's Chrome 109 is not measured), so a mouse's
     click on the job card's Edit, in the head, never reached the button. A press that moves less than a few pixels is
     a tap, and leaves the sheet as it was. */
  function wireDrag(e) {
    var y0 = null, id = null, moved = false, last = 0, lastT = 0, v = 0;
    function listen(on) {
      var f = on ? 'addEventListener' : 'removeEventListener';
      document[f]('pointermove', move);
      document[f]('pointerup', up);
      document[f]('pointercancel', up);
    }
    function down(ev) {
      if (ev.button !== undefined && ev.button !== 0) return;
      if (ev.target.closest && ev.target.closest('.k-close')) return;
      if (y0 !== null) return;                                   // a second finger
      y0 = ev.clientY; id = ev.pointerId; moved = false; last = y0; lastT = Date.now(); v = 0;
      listen(true);
    }
    function move(ev) {
      if (ev.pointerId !== id) return;
      var dy = ev.clientY - y0;
      if (!moved) {
        if (Math.abs(dy) < 4) return;
        moved = true;
        e.el.style.transition = 'none';
      }
      var base = e.rest ? parseFloat(e.rest.replace(/[^\d.]/g, '')) || 0 : 0;
      /* upward past the resting place moves at 0.15x, capped at 24px */
      var shown = dy < 0 ? Math.max(-24, dy * 0.15) : dy;
      e.el.style.transform = 'translateY(' + (base + shown) + 'px)';
      var now = Date.now();
      if (now - lastT > 0) v = (ev.clientY - last) / (now - lastT);
      last = ev.clientY; lastT = now;
      var h = e.el.offsetHeight || 1;
      e.scrim.style.opacity = String(Math.max(0, 1 - Math.max(0, dy) / h));
    }
    function up(ev) {
      if (ev.pointerId !== id) return;
      listen(false);
      var dy = ev.clientY - y0;
      y0 = null; id = null;
      if (!moved) return;
      e.el.style.transition = '';
      var h = e.el.offsetHeight || 1;
      if (dy > h * 0.25 || v > 0.4) requestClose(e);
      else snapBack(e);
    }
    [e.el.querySelector('.k-grab'), e.el.querySelector('.k-sheet-head')].forEach(function (hnd) { hnd.addEventListener('pointerdown', down); });
  }

  /* A sheet's element, drawn whole from its spec: grab, head (title, sub-line, X), body and buttons. `id` names its
     title (aria-labelledby, and the sheet's history entry). Not on the page yet. With `back`, the words of a page's back
     row, it is a page: that row where the grab bar was, and no X. */
  function sheetEl(spec, id, detent, back) {
    var el = document.createElement('div');
    el.className = 'k-layer k-sheet k-sheet-' + detent + (back ? ' k-page' : '');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', id);
    if (spec.name) el.setAttribute('data-sheet', spec.name);
    el.innerHTML =
      (back ? '<button type="button" class="k-pageback">' + ic('back', 16) + '<span>' + esc(back) + '</span></button>'
        : '<div class="k-grab" aria-hidden="true"><i></i></div>') +
      '<div class="k-sheet-head"><div class="k-sheet-ttl"><h2 class="k-sheet-title" id="' + id + '" tabindex="-1">' + txt(spec.title) + '</h2>' +
      (has(spec.sub) ? '<p class="k-sheet-sub">' + txt(spec.sub) + '</p>' : '') + '</div>' +
      (back ? '' : '<button type="button" class="k-close" aria-label="' + esc(t('kitClose')) + '">' + ic('close', 16) + '</button>') + '</div>' +
      '<div class="k-sheet-body">' + (spec.body || '') + '</div>' + actionsHtml(spec.actions);
    said(el.querySelector('.k-sheet-body'), spec.body || '');
    return el;
  }

  /* Whether an `input` is typing that closing a sheet would lose: any but a search box's (search() above). A search only
     narrows a list, and counting it as typing (review of the third sheet's question, 19 Dec) made a sheet searched in
     ask "Discard this?" before every row tapped in it and on its X: Tonight's buses, the bills, the tyres of a part.
     The desk's pane counts typing by this rule too (desk.js paintEntry). */
  function typed(ev) {
    var t = ev && ev.target;
    if (!t) return true;
    if (t.classList && t.classList.contains('k-search-in')) return false;
    /* data-k-saved on a file box or a select that is written the moment it is chosen: Chrome fires `input` before `change`
       for those, and what was just saved is not "typed, unsaved" (insurance spec 2.2) */
    return !(typeof t.hasAttribute === 'function' && t.hasAttribute('data-k-saved'));
  }

  /* What the kit hears on a sheet's element: typing marks it changed, its X (a page's back row) asks to close, a text
     field lifts a medium sheet, the grab and the head drag it (a page cannot be dragged). Wired on each element an entry
     is given. */
  function wireSheet(e) {
    var el = e.el;
    el.addEventListener('input', function (ev) { if (typed(ev)) e.dirty = true; });
    el.querySelector(e.page ? '.k-pageback' : '.k-close').addEventListener('click', function () { requestClose(e); });
    el.addEventListener('focusin', function (ev) {
      /* a text field gaining focus lifts a medium sheet to large, out from under the keyboard */
      if (e.detent === 'medium' && /^(INPUT|TEXTAREA)$/.test(ev.target.tagName)) { e.detent = 'large'; e.rest = ''; el.style.transform = ''; }
    });
    if (!e.page) wireDrag(e);
  }

  /* what a page's back row says: "Back to" the covered entry's backAs, else its title as it reads now */
  function backWords(under) {
    var line = has(under.backAs) ? null : under.el.querySelector('.k-sheet-title');
    return t('kitBackTo', [line ? line.textContent : String(under.backAs || '')]);
  }
  /* two sheets are the most there are (below); a page is in a sheet's place and does not count */
  function sheetCount() {
    return stack.filter(function (e) { return !e.page; }).length;
  }

  /* At most two sheets: a third takes the second's place (section 4, "replaces the second sheet's content"), and takes
     it whole. Only the body and the title were swapped before (client sweep, 17 Dec, F2 and F3): the buttons, the
     sub-line, the name, the question before closing and the onClose stayed the replaced sheet's, so "Away for repair"
     over a job card opened from a bus showed the card's "Close the job" and no Save, a note over a person opened from a
     bus had no Save at all, and a picker opened third never resolved. The entry keeps its place in the stack, its
     history entry, its scrim and where it came from; the rest is drawn from the new spec onto a new element, so nothing
     wired on the old one (the old sheet's listeners, a late redraw through its handle) reaches what took its place. */
  function replaceTop(spec) {
    var e = stack[stack.length - 1];
    /* what was typed in it is let go here (openSheet asked first), so a hook below that opens a sheet is not asked about it */
    e.dirty = false;
    /* The replaced content is gone for good, so its onClose runs now, before the new content is drawn: a picker's
       promise is never left hanging, a sheet's listeners come off, and the hook can never fire later against the new
       content. A hook that opens a sheet itself (routes.js: closing routeStop reopens its route) lands in this entry
       and is replaced in its turn by the sheet asked for here. One that throws is reported (app.js oops), and the
       sheet the person tapped still opens. */
    for (var n = 0; n < 3 && e.onClose && stack[stack.length - 1] === e; n++) {
      var gone = e.onClose;
      e.onClose = null;
      try { gone(); } catch (x) { setTimeout(function () { throw x; }, 0); }
    }
    if (sheetCount() < 2 || stack[stack.length - 1] !== e) return openSheet(spec);   // a hook closed it

    var old = e.el;
    /* what takes a page's place is a page too: there are two sheets already */
    var detent = spec.detent === 'medium' && !e.page ? 'medium' : 'large';
    var el = sheetEl(spec, e.id, detent, e.page ? backWords(stack[stack.length - 2]) : '');
    el.style.zIndex = old.style.zIndex;
    /* from where the old content rested to where the new one rests: a medium sheet grows to keep all of it in reach */
    el.style.transition = 'none';
    el.style.transform = old.style.transform;
    if (old.parentNode) old.parentNode.replaceChild(el, old);
    else document.body.appendChild(el);
    e.el = el;
    e.detent = detent;
    e.dirty = !!spec.confirmClose;
    e.confirmClose = spec.confirmClose || null;
    e.onClose = spec.onClose;
    e.backAs = spec.backAs;
    e.onClosing = spec.onClosing;             // the replaced one's way back (app.js swap) went with it
    wireSheet(e);
    e.rest = restingTransform(e);
    void el.offsetWidth;
    el.style.transition = '';
    el.style.transform = e.rest;
    var title = el.querySelector('.k-sheet-title');
    if (title && title.focus) title.focus({ preventScroll: true });
    return handleOf(e);
  }

  /* A PAGE (spec.page; the diesel calendar, UI 2.1 K1): drawn in the place of the top sheet, in its box, one layer above
     it. That one stays under it as it was, inert and untouched: its scroll, what was typed and what listens in it. A page
     has no scrim, no motion and no drag, is always large, and closes like a sheet: its back row, Esc, the phone's Back,
     a tap on the scrim of what is under it. It does not count towards the two sheets, and a page can stand on a page.
     Asked for with nothing open it is a sheet like any other (openSheet). The desk has its own way (desk.js host). */
  function openPage(spec) {
    var under = stack[stack.length - 1];
    var id = 'k-sheet-' + (++uid);
    var el = sheetEl(spec, id, 'large', backWords(under));
    el.style.zIndex = String((parseInt(getComputedStyle(under.el).zIndex, 10) || 0) + 1);
    document.body.appendChild(el);
    var e = { id: id, page: true, el: el, scrim: null, detent: 'large', origin: spec.origin || null, dirty: !!spec.confirmClose, confirmClose: spec.confirmClose || null, backAs: spec.backAs, pushed: false, pushLater: false, popped: false, rest: '', onClose: spec.onClose, onClosing: spec.onClosing };
    under.el.setAttribute('inert', '');
    stack.push(e);
    wireSheet(e);
    pushEntry(e);
    var title = el.querySelector('.k-sheet-title');
    if (title && title.focus) title.focus({ preventScroll: true });
    return handleOf(e);
  }

  function openSheet(spec) {
    if (sheetHost) return sheetHost(spec);
    wireGlobal();
    if (spec.page && stack.length) return openPage(spec);
    /* The picker is the exception: it is a question about the sheet under it, so it is a layer of its own over both. Drawn
       in the second sheet's place it took what was typed there with it, and its pick had nothing left to be written to. */
    if (sheetCount() >= 2 && spec.name !== 'picker') {
      var second = stack[stack.length - 1];
      if (!second.dirty) return replaceTop(spec);
      /* The third takes the second's place and what was typed there with it, which it did without a word (18 Dec)
         while closing the same sheet asks. So it asks what closing asks, and nothing opens until the answer: the
         caller gets no handle (App.sheet takes null as nothing opened, as on the desk, desk.js host) and the kit hands
         the spec's onOpen its handle when it draws it. Keep editing leaves the second as it was and tells the sheet
         that never opened through its onClose, so a picker's promise does not hang. If the second went while the
         question was up, the open is decided again against what is there now. */
      askDiscard(second).then(function (ok) {
        if (!ok) { if (spec.onClose) spec.onClose(); return; }
        var h = stack[stack.length - 1] === second ? replaceTop(spec) : openSheet(spec);
        if (h && typeof spec.onOpen === 'function') spec.onOpen(h);
      });
      return null;
    }

    var id = 'k-sheet-' + (++uid);
    var scrim = layer('k-scrim');
    var lift = stack.length > 1 ? (stack.length - 1) * 2 : 0;     // a picker over two sheets: above both, still under the toast
    scrim.style.zIndex = !stack.length ? '' : lift ? 'calc(var(--z-sheet-2) + ' + lift + ')' : 'var(--z-sheet-2)';
    var detent = spec.detent === 'medium' ? 'medium' : 'large';
    var el = sheetEl(spec, id, detent);
    if (stack.length) el.style.zIndex = 'calc(var(--z-sheet-2) + ' + (lift + 1) + ')';
    document.body.appendChild(el);

    var e = { id: id, page: false, el: el, scrim: scrim, detent: detent, origin: spec.origin || null, dirty: !!spec.confirmClose, confirmClose: spec.confirmClose || null, backAs: spec.backAs, pushed: false, pushLater: false, popped: false, rest: '', onClose: spec.onClose, onClosing: spec.onClosing };
    stack.length && stack[stack.length - 1].el.setAttribute('inert', '');
    stack.push(e);
    setInert(true);

    /* a tap outside closes what is on top here: this sheet, or a page on it (one still fading away closes nothing) */
    scrim.addEventListener('click', function () { if (stack.indexOf(e) >= 0) requestClose(stack[stack.length - 1]); });
    wireSheet(e);

    /* start state, then one frame later the resting state: a transition, so a close tapped mid-open reverses
       from where the sheet is */
    var from = '100%';
    var useOpacity = reduced();
    if (!useOpacity && spec.origin && spec.origin.getBoundingClientRect) {
      var oy = spec.origin.getBoundingClientRect().top - (parseFloat(getComputedStyle(el).top) || 74);
      from = Math.max(oy, 48) + 'px';
      el.style.opacity = '0';
    }
    el.style.transition = 'none';
    el.style.transform = useOpacity ? '' : 'translateY(' + from + ')';
    if (useOpacity) el.style.opacity = '0';
    scrim.style.opacity = '0';
    void el.offsetWidth;
    el.style.transition = '';
    e.rest = restingTransform(e);
    el.style.transform = e.rest;
    el.style.opacity = '';
    scrim.style.opacity = '1';

    pushEntry(e);
    var title = el.querySelector('.k-sheet-title');
    if (title && title.focus) title.focus({ preventScroll: true });

    return handleOf(e);
  }

  /* A handle belongs to the content it was opened with. Once a third sheet has taken that content's place
     (replaceTop), a late redraw or close through it (a save that lands, a load that finishes) would draw over, or
     close, a sheet it never knew: it does nothing. */
  function handleOf(e) {
    var el = e.el;
    function draw(html, over) {
      if (e.el !== el) return;
      var b = el.querySelector('.k-sheet-body');
      var s = b.scrollTop;
      if (over) { said(b, html); keepPlace(b, function () { b.innerHTML = html; }); } else if (!renew(b, html)) return;
      b.scrollTop = s;
      /* new content can be taller: a medium sheet grows to keep all of it in reach */
      if (e.detent === 'medium') { e.rest = restingTransform(e); el.style.transform = e.rest; }
    }
    return {
      el: el,
      update: function (html) { draw(html, true); },
      renew: function (html) { draw(html, false); },          // the same view by itself, as things are now (renew, above)
      /* Whether the X asks "Discard this?" (parity UI 2.1, K6). dirty(false): what was typed here is saved, though the
         sheet stays open. dirty(true): it holds work no `input` told of: a photo, a bill read, a chip, an item taken
         off. With nothing passed, how it stands. Typing marks it by itself, as ever. */
      dirty: function (on) { if (on !== undefined && e.el === el) e.dirty = !!on; return e.el === el && e.dirty; },
      clean: function () { if (e.el === el) e.dirty = false; },          // dirty(false), as the insurance sheets say it
      /* a promise: true when it may be closed, after asking if it is dirty, in the sheet's own words */
      ask: function () { return e.el === el && e.dirty ? askDiscard(e) : Promise.resolve(true); },
      close: function () { if (e.el === el) closeEntry(e, false); }
    };
  }

  var sheet = {
    open: openSheet,
    close: function () { if (stack.length) closeEntry(stack[stack.length - 1], false); },
    top: function () { return stack.length ? handleOf(stack[stack.length - 1]) : null; },
    depth: function () { return sheetCount(); },     /* how many are open; a dialog is not one, nor a page, which is in its sheet's place */
    typed: function () { return stack.some(function (e) { return e.dirty; }); },     /* closing one of them would ask: something typed is unsaved */
    setHost: function (fn) { sheetHost = fn || null; }
  };

  function dialog(o) {
    return new Promise(function (resolve) {
      var scrim = layer('k-scrim k-scrim-d');
      var d = layer('k-dialog');
      d.setAttribute('role', 'alertdialog');
      d.setAttribute('aria-modal', 'true');
      d.innerHTML = '<div class="k-dialog-b"><h2 class="k-dialog-t">' + txt(o.title) + '</h2>' +
        (has(o.body) ? '<p class="k-dialog-m">' + txt(o.body) + '</p>' : '') + '</div>' +
        '<div class="k-dialog-act">' +
        '<button type="button" class="k-dlg-b" data-v="0">' + esc(o.cancel === undefined ? t('cancel') : o.cancel) + '</button>' +
        '<button type="button" class="k-dlg-b k-dlg-ok' + (o.danger ? ' k-dlg-danger' : '') + '" data-v="1">' + esc(o.ok) + '</button></div>';
      var finished = false;
      function finish(v) {
        if (finished) return;
        finished = true;
        var at = asking.indexOf(finish);
        if (at >= 0) asking.splice(at, 1);
        document.removeEventListener('keydown', key, true);
        shut(d);
        d.style.opacity = '0'; scrim.style.opacity = '0';
        setTimeout(function () { d.remove(); scrim.remove(); }, 160);
        resolve(v);
      }
      function key(ev) { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); finish(false); } }
      document.addEventListener('keydown', key, true);
      asking.push(finish);
      d.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-v]');
        if (b) finish(b.getAttribute('data-v') === '1');
      });
      void d.offsetWidth;
      d.classList.add('in'); scrim.style.opacity = '1';
      /* focus starts on the safe button, the one that does not destroy */
      d.querySelector('[data-v="0"]').focus();
    });
  }

  var toastEl = null, toastTimer = null;
  function toast(text) {
    if (!hasDom()) return;
    if (toastEl && toastEl.parentNode) toastEl.parentNode.removeChild(toastEl);
    clearTimeout(toastTimer);
    var el = layer('k-toast');
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.textContent = text;
    el.addEventListener('click', function () { clearTimeout(toastTimer); el.remove(); });
    toastEl = el;
    void el.offsetWidth;
    el.classList.add('in');
    toastTimer = setTimeout(function () { el.classList.remove('in'); setTimeout(function () { el.remove(); }, 170); }, 3000);
  }

  /* A note: a toast with more to say, for something nobody may miss and that can come while they are in the middle of
     something else (a change the server did not accept, screens/profile.js). A toast is one line for 3 s. This one stays
     15 s, enough for its few lines at an unhurried pace, not counting the time the page is hidden; a tap runs onTap (a
     chevron says that it opens something), and its X takes it down. It belongs to no sheet: nothing is closed, drawn
     again or made inert for it, and it never takes the cursor.
       o: { title, lines: [text], onTap(el), onGone() }  ->  { el, close() }
     One at a time: the next one takes its place, on the same element. onGone runs when it leaves for good. */
  var NOTE_MS = 15000, NOTE_TICK_MS = 250;
  var noteUp = null;
  function note(o) {
    if (!hasDom()) return null;
    /* what a toast said a moment ago ("Saved") is what this may take back */
    if (toastEl && toastEl.parentNode) { clearTimeout(toastTimer); toastEl.parentNode.removeChild(toastEl); }
    var n = noteUp;
    if (!n) {
      n = noteUp = { el: layer('k-note') };
      n.el.setAttribute('role', 'status');
      n.el.setAttribute('aria-live', 'polite');
      /* a press on it would take the cursor out of the field being typed in */
      n.el.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
      n.el.addEventListener('click', function (ev) {
        if (n.o.onTap && ev.target.closest('.k-note-b')) n.o.onTap(n.el);
        else closeNote(n);
      });
      n.timer = setInterval(function () {
        placeNote();
        if (!document.hidden) n.left -= NOTE_TICK_MS;
        if (n.left <= 0) closeNote(n);
      }, NOTE_TICK_MS);
    }
    n.o = o;
    n.left = NOTE_MS;
    n.el.innerHTML = '<button type="button" class="k-note-b">' + ic('warning', 20) + '<span class="k-note-t"><b>' + txt(o.title) + '</b>' +
      o.lines.map(function (l) { return '<span>' + txt(l) + '</span>'; }).join('') + '</span>' + (o.onTap ? ic('chevron', 14) : '') + '</button>' +
      '<button type="button" class="k-note-x" aria-label="' + esc(t('kitClose')) + '">' + ic('close', 16) + '</button>';
    placeNote();
    void n.el.offsetWidth;
    n.el.classList.add('in');
    return { el: n.el, close: function () { if (n.o === o) closeNote(n); } };
  }
  function closeNote(n) {
    if (noteUp !== n) return;
    noteUp = null;
    clearInterval(n.timer);
    n.el.classList.remove('in');
    setTimeout(function () { n.el.remove(); }, 170);
    if (n.o.onGone) n.o.onGone();
  }

  /* Where the note sits: just above whatever has the foot of the window (the buttons of the sheet on top or of the desk's
     pane, the tab bar, a toast; the phone's keyboard, where visualViewport ends), and just above the field being typed in
     when it would cover that. Measured, and again on every tick, because all of these come and go under it. */
  function placeNote() {
    var el = noteUp.el, h = el.offsetHeight, vv = window.visualViewport;
    var top = stack.length ? stack[stack.length - 1].el : document.querySelector('.dk-d');
    var sky = vv ? vv.offsetTop : 0, foot = vv ? sky + vv.height : window.innerHeight, gap = 24;
    [top && top.querySelector('.k-sheet-act'), document.querySelector('.k-tabbar-in'), toastEl].forEach(function (x) {
      var r = x && x.isConnected ? x.getBoundingClientRect() : null;
      if (r && r.height && r.top < foot) { foot = r.top; gap = 8; }
    });
    var y = foot - gap - h, a = document.activeElement;
    var f = a && /^(INPUT|TEXTAREA)$/.test(a.tagName) ? a.getBoundingClientRect() : null;
    if (f && f.bottom > y - 8 && f.top < y + h + 8 && f.top - 8 - h >= sky) y = f.top - 8 - h;
    el.style.top = Math.max(sky, Math.round(y)) + 'px';
  }

  /* the bus / mechanic / part picker: a medium sheet with a search field and a list; resolves the chosen item,
     or null if the person closes it. Matching ignores case and spaces ("rj14pb81" finds "RJ14 PB 8117"). */
  function picker(o) {
    return new Promise(function (resolve) {
      var done = false;
      function listHtml(q) {
        var n = String(q || '').toLowerCase().replace(/\s+/g, '');
        var hits = o.items.filter(function (it) {
          return !n || (String(it.title) + String(it.sub || '')).toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0;
        });
        if (!hits.length) return '<div class="k-group">' + row({ title: { html: '<span class="k-muted">' + esc(t('kitNoResults', [q])) + '</span>' } }) + '</div>';
        return '<div class="k-group">' + hits.map(function (it) { return row({ act: 'pick', args: String(it.id), title: it.title, sub: it.sub }); }).join('') + '</div>';
      }
      function wire(h) {
        var el = h.el;
        on(el, 'pick', function (b) {
          var it = o.items.filter(function (x) { return String(x.id) === b.args; })[0];
          done = true;
          resolve(it || null);
          h.close();
        });
        var q = el.querySelector('#k-picker-q');
        if (q) q.addEventListener('input', function () { el.querySelector('.k-picker-list').innerHTML = listHtml(q.value); });
      }
      /* over a second sheet with typing it opens after the question, or never (openSheet): wired when it does */
      var h = openSheet({
        name: 'picker', title: o.title, detent: 'medium',
        body: (o.search ? search({ id: 'k-picker-q', placeholder: o.title }) : '') + '<div class="k-picker-list">' + listHtml('') + '</div>',
        onOpen: wire,
        onClose: function () { if (!done) { done = true; resolve(null); } }
      });
      if (h) wire(h);
    });
  }

  /* a segmented control or a chip row changes its own selected look at once, in place, before the screen's
     handler (which usually redraws) runs: the thumb slides when the screen does not redraw, and the "exactly
     one on" rule holds either way */
  if (hasDom()) {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('.k-seg-b, .k-chip') : null;
      if (!b) return;
      var wrap = b.parentNode;
      var sibs = wrap.children, idx = 0, i;
      for (i = 0; i < sibs.length; i++) {
        var s = sibs[i];
        if (s.tagName !== 'BUTTON') continue;
        var sel = s === b;
        s.classList.toggle('on', sel);
        s.setAttribute('aria-selected', String(sel));
      }
      if (/\bk-seg\b/.test(wrap.className)) {
        var btns = wrap.querySelectorAll('.k-seg-b');
        for (i = 0; i < btns.length; i++) if (btns[i] === b) idx = i;
        wrap.setAttribute('data-i', String(idx));
      }
    });
  }

  return {
    esc: esc, on: on, afterPress: afterPress, shut: shut, renew: renew, said: said, keepPlace: keepPlace, header: header, search: search, group: group, row: row, badge: badge,
    segmented: segmented, chips: chips, hero: hero, tile: tile, button: button, tabbar: tabbar,
    avatar: avatar, avatarColour: avatarColour, initials: initials, pic: pic, picsAgain: picsAgain,
    empty: empty, skeleton: skeleton, error: error, ago: ago, day: day, month: month, setClock: setClock, otherYear: otherYear, field: field, photo: photo, picBad: picBad,
    dots: dots, keypad: keypad, shake: shake, picker: picker, sheet: sheet, dialog: dialog, toast: toast, note: note, typed: typed
  };
}());

if (typeof module !== 'undefined' && module.exports) module.exports = Kit;
