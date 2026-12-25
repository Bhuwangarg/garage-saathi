/* Garage Saathi v2 photos: a grid of thumbnails, a capture control, and the full size inside a sheet.
 * Plain script, ES5, no module system, no dependencies. Needs ui/tokens.css and ui/components.css; uses
 * icon() from ui/icons.js and V2.openSheet from ui/overlay.js when they are loaded, and still shows every
 * word when icons.js is not. Test: test_v2_ui.js.
 *
 *   photoGrid(list, opts) -> string   list: [{url, caption, pending, failed, local}]
 *                                     opts {max, capture, label, name}
 *   photoCapture(label, name) -> string            the capture control on its own
 *   V2.openPhoto(src, caption) -> <dialog>|null    full size, INSIDE V2.openSheet
 *   crewFace(d) -> string               a crew member's face, the old app's rule (round 6b), or ''
 *   faceHtml(d, px) -> string            that face as a small round <img>, or '' when there is none
 *
 * The first two return a markup STRING, like ui/states.js: a screen builds its whole body as one string
 * and sets it with one insertAdjacentHTML. Everything passed in is escaped.
 *
 * THE UPLOAD URL IS THE WHOLE REASON THIS FILE IS CAREFUL. GET /uploads/<name> authenticates NOTHING
 * (LIVE-ISSUES 7, and 7b for what was and was not done about it). The 128-bit name is the only thing
 * standing between an unauthenticated request and a crew member's licence; there is no revocation, and
 * every rule about who may see a crew member's documents is bypassed by holding the link. The fix is a
 * client change across 32 image sites and it is the owner's call, so what this interface owes is to stop
 * ADDING ways the URL travels:
 *
 *   1. NEVER A LINK AND NEVER A SHARE AFFORDANCE. An upload URL appears only as the `src` of an <img>
 *      inside this component -- a tile, or the viewer. No <a href>, no "Open in new tab", no "Copy link",
 *      no "Share", no "Download", no target="_blank". A thumbnail is a BUTTON. That is why .photo is a
 *      button in the markup contract rather than as a matter of style.
 *   2. referrerpolicy="no-referrer" ON EVERY <img>. It closes the one leak on the issue's list that the
 *      interface owns, costs nothing, and is inside the floor (Chrome 70+).
 *   3. WORDS BEFORE PICTURES. A tile's words come before its picture, in the markup and on the screen;
 *      and a tile with NO `url` draws its words and a mark and makes no request at all. That is how Me's
 *      "Your documents" lists a licence by type and expiry and loads nothing until an explicit tap: a
 *      photograph nobody asked to see is an unauthenticated request nobody asked for, and it puts the URL
 *      in the cache and history of whatever device is in that person's hand.
 *
 * None of that is a fix and this file does not pretend otherwise.
 *
 * THE CAPTURE CONTROL IS A LABEL WRAPPING A FILE INPUT, because that is the only way to reach a camera on
 * Chrome 109 without script. The input is .sr-only -- clipped, still in the accessibility tree, NEVER
 * display: none, which would take it out of the tree and off the keyboard -- and the LABEL carries the
 * focus ring through :focus-within.
 *
 * THE STATES ARE WORDS. "Sending" (in the outbox), "Not sent" (the upload failed; the tile STAYS TAPPABLE
 * and the photo is not lost, it is in the record) and "On this phone only" (the named 20 MB case: a photo
 * that could not be uploaded travels inside the record as a data URL). Never colour alone, never a
 * spinner: an uploading tile says the word.
 *
 * THE VIEWER IS A SHEET, not a screen and not a new overlay kind. overlay.js has 100 checks behind its
 * focus, scroll lock and dismissal behaviour and a second modal mechanism would have none of them. One
 * delegated click listener on the document opens it, in the shape of states.js's Retry: a markup string
 * cannot carry a function, and one listener on the document is cheaper than one per tile on a 12-tile
 * grid. A tile with no `url` is left alone by it, so the screen's own handler can decide what an explicit
 * tap on an unloaded document means.
 *
 * LOAD ORDER. This file adds openPhoto to the existing V2 object, so it must load AFTER ui/overlay.js
 * (which assigns window.V2 wholesale). v2/index.html's order is icons -> words -> states -> overlay ->
 * photos -> nav. */
(function (window) {
  'use strict';

  var MARK_SIZE = 16;                  // beside a word in a --thumb tile
  var ADD_MARK_SIZE = 20;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // A mark, or nothing when icons.js is not loaded: the words never depend on it.
  function draw(name, size) {
    return typeof window.icon === 'function' ? window.icon(name, { size: size }) : '';
  }

  /* Every fixed word in this file lives in this one table, so the Hindi parity check can see it and a
   * Hindi reader is never shown an English literal from here. The local copy is the fallback for a page
   * that loads the primitives without ui/words.js (the gallery does). */
  var local = {};
  var W = {
    register: function (table) {
      var k;
      for (k in table) if (has(table, k)) local[k] = table[k];
      if (window.W && typeof window.W.register === 'function') window.W.register(table);
    }
  };

  W.register({
    phAdd: { en: 'Take photo', hi: '' },
    phView: { en: 'Photo', hi: '' },
    phSending: { en: 'Sending', hi: '' },
    phNotSent: { en: 'Not sent', hi: '' },
    phOnPhone: { en: 'On this phone only', hi: '' },
    // Round 3, returned (audit point 1.4): a photo the server will not take, said on its own tile.
    phRefused: { en: 'The server did not take this photo', hi: 'सर्वर ने यह फोटो नहीं ली' },
    // Round 3, returned twice: the tile is 56 px wide at a desk, and the sentence above was cut off inside it. The tile
    // says the short form; the sentence is said once under the photos, where it reads in full at any width.
    phRefusedShort: { en: 'Not taken', hi: 'नहीं ली' },
    phWifi: { en: 'Sends when there is wifi', hi: '' }
  });

  /* w() throws on an id nobody registered, which is right (a silent English fallback is the defect
   * v2-foundation-ui.md 6.3 is about, and the build-time scan is where it belongs). But a photo grid sits
   * inside a job card and a duty board, and a thrown word would take the whole screen with it, so a
   * missing word costs a word here and the English stands in. */
  function say(id) {
    if (typeof window.w === 'function') {
      try {
        var t = window.w(id);
        if (t != null && String(t) !== '') return t;
      } catch (e) { /* fall through to the English below */ }
    }
    return local[id] ? local[id].en : '';
  }

  function blank(s) { return s == null || /^\s*$/.test(String(s)); }

  /* The state line, which is the whole point of the tile: unknown, sent, in flight, failed and
   * on-this-phone-only must never look alike. Failed is a badge because it is a refusal the person has to
   * act on; the other two are quieter notes. Each carries a word AND a mark. */
  function stateNote(p) {
    if (refused(p)) {
      return '<span class="badge badge-bad">' + draw('offline', MARK_SIZE) + ' ' + esc(say('phRefusedShort')) + '</span>';
    }
    if (p.failed) {
      return '<span class="badge badge-bad">' + draw('offline', MARK_SIZE) + ' ' + esc(say('phNotSent')) + '</span>';
    }
    // Over the foot of its picture (ui/components.css): a line of its own went when the photo had gone up, and the tile
    // got shorter by it, so everything below on the card moved under a finger about to press.
    if (p.pending) return '<span class="photo-note photo-sending">' + esc(say('phSending')) + '</span>';
    /* Round 7 returned (the audit's note of 29 Nov): "On this phone only" in a 56 px tile was one word to a line above
     * the picture. On the tile it is now the mark alone, over the picture's corner (localMark), and the words read here,
     * before the picture, for a reader; the grid says them once in full, under the tiles (photoGrid). */
    if (p.local) return '<span class="sr-only">' + esc(say('phOnPhone')) + '</span>';
    return '';
  }

  function tile(p) {
    // A photo the old app wrote is a plain address (app.js:8956-8958). Every screen turns it into a tile before it
    // gets here today; a tile is made of it here too, so a screen that does not can never draw it as a grey square
    // (round 6, item 2; REPORT.md E14).
    if (typeof p === 'string') p = { url: p, local: /^data:/i.test(p) };
    p = p || {};
    var cap = p.caption;
    var src = blank(p.url) ? '' : String(p.url);
    /* The accessible name. A caption is shown; without one the tile still needs a name, so the generic
     * word goes in sr-only rather than filling a four-tile grid with the word "Photo" four times. */
    var name = blank(cap)
      ? '<span class="sr-only">' + esc(say('phView')) + '</span>'
      : '<span class="photo-note">' + esc(cap) + '</span>';
    var picture = src === ''
      ? '<span class="photo-img photo-blank">' + draw('doc', 24) + '</span>'
      : '<img class="photo-img" src="' + esc(src) + '" alt="" referrerpolicy="no-referrer">';
    return '<button type="button" class="photo" data-photo-src="' + esc(src) + '"'
      + ' data-photo-caption="' + esc(blank(cap) ? '' : cap) + '">'
      + name + stateNote(p) + picture + localMark(p) + '</button>';
  }

  // The mark of a photo held on this phone, over its picture's corner; its words are the tile's own (stateNote).
  function localMark(p) {
    return p && p.local && !refused(p) && !p.failed && !p.pending
      ? '<span class="photo-mark" aria-hidden="true">' + draw('offline', MARK_SIZE) + '</span>' : '';
  }

  // A photo still held as bytes that the server refused (v2/sync.js, photoRefused): it will not be sent again.
  function refused(p) {
    var u = p && p.url != null ? String(p.url) : '';
    var S = window.Sync;
    return u.slice(0, 5) === 'data:' && !!(S && typeof S.photoRefused === 'function' && S.photoRefused(u));
  }

  /* MAKE A PICTURE SMALL, THE OLD APP'S WAY (round 3, returned: audit point 1). A phone camera writes 1 to 5 MB; the
   * new app kept the file whole, so four photos taken with no signal overflowed the waiting list's storage, a 4 MB one
   * was refused by the live server, and a card could not be closed on a phone. The old app makes every capture small
   * before it keeps it (fileToThumb, app.js:766): longest side 900 px, JPEG at 0.72, about 60 KB. This is that, and
   * it settles exactly once: a file the browser cannot read, or 20 s without an answer, gives '' -- and the caller says
   * the photo could not be read. `max` is 1400 for a document (uploadDocFile, app.js:862). */
  var SHRINK_MS = 20000;
  function shrinkDataUrl(src, max) {
    var side = Number(max) > 0 ? Number(max) : 900;
    return new Promise(function (resolve) {
      var done = false, timer = null;
      var finish = function (v) { if (done) return; done = true; window.clearTimeout(timer); resolve(v || ''); };
      timer = window.setTimeout(function () { finish(''); }, SHRINK_MS);
      try {
        var img = new window.Image();
        img.onerror = function () { finish(''); };
        img.onload = function () {
          try {
            var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
            if (!w || !h) { finish(''); return; }
            if (w > h && w > side) { h = h * side / w; w = side; } else if (h > side) { w = w * side / h; h = side; }
            var cv = window.document.createElement('canvas');
            cv.width = Math.round(w); cv.height = Math.round(h);
            cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
            finish(cv.toDataURL('image/jpeg', 0.72));
          } catch (e) { finish(''); }              // a canvas can throw on a huge picture
        };
        img.src = String(src || '');
      } catch (e) { finish(''); }
    });
  }
  function shrinkPhoto(file, max) {
    return new Promise(function (resolve) {
      var done = false;
      var finish = function (v) { if (!done) { done = true; resolve(v || ''); } };
      try {
        var fr = new window.FileReader();
        fr.onerror = function () { finish(''); };
        fr.onabort = function () { finish(''); };
        fr.onload = function () { shrinkDataUrl(String(fr.result || ''), max).then(finish, function () { finish(''); }); };
        fr.readAsDataURL(file);
      } catch (e) { finish(''); }
    });
  }

  /* The capture control. `label` is the words on it; `name` is the input's form name, so a screen that
   * posts more than one of these can tell them apart. capture="environment" asks for the rear camera and
   * is ignored on a desktop, which then opens a file picker -- the office PC path. */
  /* opts.facing 'user' asks the phone for its FRONT camera (round 9, item 6: a check-in's face, as the old app's
   * doAttendance took it); anything else, the rear one, as before. A desk browser ignores `capture` and lets a file
   * be chosen: that is the browser's. */
  function photoCapture(label, name, opts) {
    var text = blank(label) ? say('phAdd') : label;
    var facing = opts && opts.facing === 'user' ? 'user' : 'environment';
    return '<label class="btn photo-add">'
      + '<input type="file" accept="image/*" capture="' + facing + '" class="sr-only"'
      + (blank(name) ? '' : ' name="' + esc(name) + '"') + '>'
      + draw('camera', ADD_MARK_SIZE) + ' ' + esc(text) + '</label>';
  }

  /* opts.max is how many photos this place allows. Past it the capture cell is ABSENT, not disabled --
   * the same rule as a card that has been closed, where capture is absent and the grid says the photos
   * are fixed. A control the person may not use is absent. */
  function photoGrid(list, opts) {
    opts = opts || {};
    var items = (list && typeof list.length === 'number') ? list : [];
    var max = (typeof opts.max === 'number' && isFinite(opts.max) && opts.max >= 0) ? Math.floor(opts.max) : null;
    var shown = (max === null || items.length <= max) ? items.length : max;
    var cells = '', anyLocal = false, anyRefused = false, i;
    for (i = 0; i < shown; i++) {
      cells += tile(items[i]);
      if (items[i] && items[i].local) anyLocal = true;
      if (items[i] && refused(typeof items[i] === 'string' ? { url: items[i] } : items[i])) anyRefused = true;
    }
    if (opts.capture && (max === null || shown < max)) cells += photoCapture(opts.label, opts.name);
    /* The honest half of the 20 MB case: say when it sends, and do not tell the person to do anything
     * else. The manual already tells them to upload on wifi, and that is the whole of what we know. */
    // A photo held on this phone: the mark and its words once for the grid, in full, then when it sends.
    var hint = anyLocal ? '<p class="photos-hint photos-local">' + draw('offline', MARK_SIZE) + ' ' + esc(say('phOnPhone')) + '</p>'
      + '<p class="photos-hint">' + esc(say('phWifi')) + '</p>' : '';
    if (anyRefused) hint += '<p class="photos-hint photos-refused">' + draw('offline', MARK_SIZE) + ' ' + esc(say('phRefused')) + '</p>';
    return '<div class="photos">' + cells + '</div>' + hint;
  }

  /* Full size, inside the one sheet mechanism. The caption is the sheet's TITLE, so the words come before
   * the picture here too, and the <img> carries it as its alt. */
  function openPhoto(src, caption) {
    if (!window.V2 || typeof window.V2.openSheet !== 'function') return null;
    var cap = blank(caption) ? '' : String(caption);
    var title = cap === '' ? say('phView') : cap;
    var body = '<img class="photo-full" src="' + esc(src) + '" alt="' + esc(cap) + '" referrerpolicy="no-referrer">';
    return window.V2.openSheet(title, body);
  }

  function onClick(ev) {
    var target = ev && ev.target;
    var btn = target && typeof target.closest === 'function' ? target.closest('[data-photo-src]') : null;
    if (!btn) return;
    var src = btn.getAttribute('data-photo-src');
    if (!src) return;                  // nothing has been loaded for this tile: the screen's own handler owns the tap
    openPhoto(src, btn.getAttribute('data-photo-caption'));
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('click', onClick);
  }

  /* THE PHOTO THAT COMES BACK TO A BUTTON NO LONGER ON THE PAGE (round 3, returned a third time; the audit's ph4
   * "lost"). A screen hears a chosen photo on the document, as a 'change' bubbling up from its Take photo input. If the
   * screen is drawn again while the camera is open, that input is no longer on the page when the photo comes back, its
   * change reaches no one, and the photo is lost without a word: measured by the audit on 090dcf9, a second camera
   * opened 0.63 s after the first photo was handed over, and the second photo never reached the card.
   * holdCapture(input, handle) keeps a Take photo pressed (so its photo still has somewhere to come back to) and
   * hears that input's own change. Coming back to an input still on the page, it does nothing: the screen's own
   * listener hears it, as always, and nothing is done twice. Coming back to one that has left the page, handle(ev) is
   * called with it. Every button pressed is held until its photo comes back, the last four at most: a press made again
   * on the button the screen drew in its place must not let go of the one whose camera is still open. */
  var held = [];
  function holdCapture(input, handle) {
    if (!input || typeof input.addEventListener !== 'function' || typeof handle !== 'function') return;
    for (var i = 0; i < held.length; i++) if (held[i].input === input) { held[i].handle = handle; return; }
    var rec = { input: input, handle: handle };
    held.push(rec);
    if (held.length > 4) held.shift();
    input.addEventListener('change', function back(ev) {
      input.removeEventListener('change', back);
      var k = held.indexOf(rec);
      if (k >= 0) held.splice(k, 1);
      if (input.isConnected !== false) return;           // still on the page: the screen's own listener has it
      try { rec.handle(ev); } catch (e) { /* the screen says what went wrong */ }
    });
  }

  /* A CREW MEMBER'S FACE, THE OLD APP'S RULE (round 6b, item 4; `crewFace`, app.js:1850). The owner, 17 Sep and 12 Oct:
   * "use the photo as the profile picture everywhere". The joining photo (`photo`) first, else the Photograph document
   * (`docs.photo.photo`); a PDF is not a face (`isPdfSrc`, app.js:843). Only what this device holds: the server strips
   * `docs` from a crew record for every login outside PII (v2_perms.FIELD_REDACT['drivers']), so the office gets the
   * joining photo or nothing, as it does today, and nothing here asks for more. A `data:` picture (a photo kept inside
   * the record) is a face like any other.
   *
   * The URL goes into an <img> with referrerpolicy="no-referrer" and nowhere else (rule 1 above): no link, no copy.
   * A face in a list is a request per face, which is what the old app's lists make too; `loading="lazy"` keeps a long
   * list to the faces on the screen. */
  function isPdfSrc(src) {
    return typeof src === 'string' && (/^data:application\/pdf[;,]/i.test(src) || /\.pdf(?:$|[?#])/i.test(src));
  }
  function crewFace(d) {
    if (!d || typeof d !== 'object') return '';
    var doc = d.docs && typeof d.docs === 'object' && d.docs.photo && typeof d.docs.photo === 'object'
      ? (d.docs.photo.photo || '') : '';
    var pick = d.photo || doc;
    return (typeof pick === 'string' && pick !== '' && !isPdfSrc(pick)) ? pick : '';
  }
  function faceHtml(d, px) {
    var src = crewFace(d);
    if (!src) return '';
    var n = Number(px) > 0 ? Math.round(Number(px)) : 32;
    return '<img class="face" src="' + esc(src) + '" alt="" width="' + n + '" height="' + n
      + '" loading="lazy" referrerpolicy="no-referrer">';
  }

  window.photoGrid = photoGrid;
  window.photoCapture = photoCapture;
  window.crewFace = crewFace;
  window.faceHtml = faceHtml;
  // Added to the existing V2 object, never assigned over it: overlay.js owns the other four names.
  window.V2 = window.V2 || {};
  window.V2.openPhoto = openPhoto;
  window.V2.shrinkPhoto = shrinkPhoto;
  window.V2.shrinkDataUrl = shrinkDataUrl;
  window.V2.holdCapture = holdCapture;
})(window);
