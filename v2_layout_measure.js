/* Garage Saathi v2 -- round 7, item 0: the sweep's own measures, beside the audit's probe (v2_audit_probe.js, a byte
 * copy of ~/Downloads/garage-saathi-audit-2026-11-22/repro/audit-probe.js). Not a check (no `test_` prefix).
 *
 * PAGE() is injected into the page as a string and defines window.__layout(). Everything is read from real boxes on the
 * page; nothing is changed. It measures what the round's order names, one entry per rule, each with where it was seen:
 *
 *   centre    a list row (.v2row) with one line of text: the centre of its title (.t) against the centre of the row.
 *             More than 1 px apart is a fault (section 7's row; the audit's F1).
 *   markup    a .v2row whose children are not the one documented markup: an optional span.lead, ONE div.txt holding a
 *             div.t and an optional div.sub, an optional div.act (components.css, MARKUP CONTRACT; the order's item 1).
 *   lines     a row with a second line: the title and the second line share a line box; or the pair is not in the
 *             middle of the row (more than 1 px off); or it has less than 4 px of the row above or below it at desk
 *             (the audit's "two-line rows squeezed to 40.6 px", desk/findings.md), 1 px on a phone, where a Hindi
 *             pair takes 52.7 of 56 px by the foundation's own budget (v2-foundation-ui.md 2.1).
 *   heights   one list (rows with one parent) whose one-line rows are not all one height (Buses: 35.8 and 32 px); and
 *             a row of a windowed list (Store's catalogue, Reviews) not the --row-h its window counts.
 *   textout   a button, a tab, a photo tile or a nav entry whose text runs outside its own box ("Photograph the bill"
 *             sticks out of its tile; "Fuel & ..." on the bottom bar is cut, which the probe's cut list also names).
 *   under     at the end of the page, a control that the bottom bar still covers ("Save half under the bottom bar").
 *   wide      at desk width (1024 and over): a button or a search box wider than the limit of the round's UI note
 *             (docs/v2/plan/round7-desk-layout-ui.md), and a sheet that is not a dialog in the middle of the window.
 *   tabs      a tab strip that does not show all of its tabs: a tab outside the strip's box or the window.
 *   columns   at desk, a two-column page that leaves one column blank beside the other: two cards side by side
 *             more than 120 px apart in height (a bus's page: 154 beside 334), or two column stacks more than 400 px
 *             apart (Money's left column blank for 1,500 px beside its right).
 *   name      a bus number, a person's name or a part's name cut by its box (window.__names, read by the sweep from
 *             the server): its last letter lands past the box's edge. Item 4: "never cut while there is room on the
 *             row, and never cut so short that two different ones read the same. Where there is no room, the row
 *             takes a second line." Each is written down with what it showed and needed, and whether it reads the
 *             same as another cut one.
 *   toast     a note (a toast) lying over a control of the open sheet (phone/findings.md #20: Change PIN's warning on
 *             its own button). Over the page behind it is round 5's design: notes at the top edge, presses through.
 *   gap       in a sheet, two controls one under the other with less than 4 px between them (phone/findings.md #14:
 *             the driver's problem sheet, five controls with 0 px between; #9: the photo tile on the button).
 *   twice     the same action drawn twice: two visible buttons with the same data-act and the same data, not one in
 *             each item of a list (the job card's "Sign off" at its top and again at its bottom; the order's "one
 *             action, one place").
 *
 * Round 7 returned (the audit's list of 29 Nov, evidence/round7-check/SEEN-BEFORE-THE-REPORT.md), each red on 4b111b1:
 *   words     a word of a row's title or second line broken across two lines ("Dies / el / leak" beside "Waiting for
 *             sign-off", 42 px of a 262 px row on a phone). A word wider than the whole row must break, and is not
 *             counted; a line may still end at a hyphen or a slash.
 *   barslot   a slot of the bottom bar narrower than 44 px (the crew manager's "Me", 30 px at 360).
 *   found     at a stop where a search was typed (opts.found, from the stops): its first result starts below the middle
 *             of the screen (Store at 360: 367 px under the box, the first result's last 4 px under the bar).
 *   inset     a box's words that start less than 6 px inside its edge (Duty's "Search a bus number", 1 px).
 *   cut2      at a desk, in a column of a two-column page, a row's title or second line cut sideways (a person's
 *             incident lines, 117 to 269 px shown of the 284 to 295 they need).
 *   wrap      at a desk, a tab strip on more than one line (People's four views on three lines at 1024).
 *   room      on a phone, a card that starts on the rule of the tab strip above it (Money's first card).
 * And one red on the return's own first form, not on 4b111b1:
 *   hidden    an element the page has marked hidden that is still drawn: a search's hidden rows must leave the screen
 *             (the return's phone row rule outweighed round 5's `.v2row[hidden]`, and Duty's tonight's buses kept every
 *             bus on screen while "RJ14" was typed).
 * And a row whose action has gone under its words (a phone row with an action wraps, components.css) is two lines: it
 * is measured as a pair, with room above and below, and not by the one-line rules.
 *
 * The limits of `wide` are the UI note's, passed in by the sweep (opts.btnMax, opts.searchMax); the other rules have no
 * number but the order's own (1 px, and 4 px for the room around two lines). */
'use strict';

const PAGE = String.raw`(function () {
  // Visible: nothing on the way up is display none, hidden or fully transparent. Remembered for the length of one
  // measure (VIS is reset each call): every ancestor was walked again for every element, which on a 200-row page under
  // four tabs at once was most of the sweep's time.
  var VIS = null;
  function vis(el) {
    if (!el || el.nodeType !== 1) return true;
    if (VIS && VIS.has(el)) return VIS.get(el);
    var cs = getComputedStyle(el);
    var v = !(cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) && vis(el.parentElement);
    if (VIS) VIS.set(el, v);
    return v;
  }
  function box(el) { var r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; }
  function txt(el) { return (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function rnd(n) { return Math.round(n * 10) / 10; }
  function tag(el) {
    if (!el || !el.tagName) return '';
    var s = el.tagName.toLowerCase(), a = el.getAttribute('data-act'), c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.');
    if (c) s += '.' + c;
    if (a) s += '[data-act=' + a + ']';
    return s;
  }
  function where(el) {
    var out = [];
    for (var e = el, i = 0; e && e.nodeType === 1 && i < 3; e = e.parentElement, i++) out.unshift(tag(e));
    return out.join(' > ');
  }
  // The open sheet, if any: the measures of a stop with a sheet open are of the sheet only.
  function scope() {
    var d = document.querySelector('dialog.ov-sheet[open]') || document.querySelector('dialog.ov-confirm[open]');
    return d || document.getElementById('app') || document.body;
  }
  // The text of 'el' as drawn: each line box, cut to whatever clips it between the text and 'el' (an overflow that
  // hides, or the screen-reader-only clip). Text nobody can see is not text outside its box.
  function textRects(el) {
    var out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n;
    while ((n = w.nextNode())) {
      if (!n.nodeValue.trim()) continue;
      var p = n.parentElement;
      if (!p || !vis(p) || p.closest('.sr-only')) continue;
      var r = document.createRange();
      r.selectNodeContents(n);
      var rs = r.getClientRects();
      for (var i = 0; i < rs.length; i++) {
        var x1 = rs[i].left, y1 = rs[i].top, x2 = rs[i].right, y2 = rs[i].bottom;
        for (var a = p; a && a !== el; a = a.parentElement) {
          var acs = getComputedStyle(a);
          if (/(hidden|clip|auto|scroll)/.test(acs.overflowX + acs.overflowY) || acs.clip !== 'auto') {
            var ab = a.getBoundingClientRect();
            x1 = Math.max(x1, ab.left); x2 = Math.min(x2, ab.right); y1 = Math.max(y1, ab.top); y2 = Math.min(y2, ab.bottom);
          }
        }
        if (x2 - x1 > 0.5 && y2 - y1 > 0.5) out.push({ left: x1, top: y1, right: x2, bottom: y2 });
      }
    }
    return out;
  }

  window.__layout = function (opts) {
    opts = opts || {};
    VIS = new Map();
    var T0 = performance.now(), TT = {};
    var lap = function (k) { var n = performance.now(); TT[k] = Math.round(n - T0); T0 = n; };
    var vw = window.innerWidth, vh = window.innerHeight, root = scope();
    var res = { vw: vw, vh: vh, rows: 0, oneLine: 0, twoLine: 0, centre: [], markup: [], lines: [], heights: [], textout: [],
                under: [], wide: [], tabs: [], twice: [], columns: [], name: [], gap: [], toast: [], sheet: null,
                words: [], barslot: [], found: [], inset: [], cut2: [], wrap: [], room: [], hidden: [],
                beside2: [], touch: [], searchbox: [], catstack: [], catname: [],
                facts: { maxOff: 0, minRoom: null, widestBtn: 0, widestSearch: 0 } };

    // ---- rows ----
    var rows = root.querySelectorAll('.v2row'), groups = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!vis(r)) continue;
      var rb = box(r);
      if (!rb) continue;
      res.rows++;
      // A windowed list's rows have one height (2.3, rule 6; the order: "Do not let this change a row's height; measure
      // it before and after"): each height seen, by kind, is written down for the note.
      var wk = r.classList.contains('st-row') ? 'st-row' : r.classList.contains('rv-row') ? 'rv-row' : r.classList.contains('rv-q') ? 'rv-q' : null;
      if (wk) {
        res.facts.winRowH = res.facts.winRowH || {}; var whk = wk + ' ' + rnd(rb.height); res.facts.winRowH[whk] = (res.facts.winRowH[whk] || 0) + 1;
        // ...and it must be the height the window counts (--row-h): taller or shorter, every row after it is out of
        // place. The one-line comparison below cannot see it: these rows hold two lines on a phone.
        var wantH = parseFloat(getComputedStyle(r).getPropertyValue('--row-h'));
        if (wantH && Math.abs(rb.height - wantH) > 0.5 && res.heights.length < 20)
          res.heights.push({ heights: rnd(rb.height) + ' px in a windowed list that counts ' + wantH + ' px a row', text: txt(r), at: where(r) });
      }
      var kids = r.children, lead = 0, tx = null, act = 0, bad = [];
      for (var k = 0; k < kids.length; k++) {
        var c = kids[k], cl = c.classList;
        if (cl.contains('lead') && !tx && !act && !lead) lead++;
        else if (cl.contains('txt') && !tx && !act && c.tagName === 'DIV') tx = c;
        else if (cl.contains('act') && tx && !act && c.tagName === 'DIV') act++;
        else bad.push(tag(c));
      }
      var t = tx ? tx.querySelector('.t') : null, sub = tx ? tx.querySelector('.sub') : null;
      if (!tx) bad.push('no div.txt');
      else {
        if (!t || t.tagName !== 'DIV' || t.parentElement !== tx) bad.push('the title is not a div.t inside div.txt');
        if (sub && (sub.tagName !== 'DIV' || sub.parentElement !== tx)) bad.push('the second line is not a div.sub inside div.txt');
      }
      if (bad.length && res.markup.length < 40) res.markup.push({ text: txt(r), why: bad.join(', '), at: where(r) });
      var title = t || (tx && tx.firstElementChild) || null;
      if (!title || !vis(title)) continue;
      var tb = box(title);
      if (!tb) continue;
      // A row whose action has gone under its words holds two lines, the words and then the action: measured as a pair,
      // in the middle of the row with room above and below, not by the one-line rules (round 7 returned).
      var ae2 = r.querySelector(':scope > .act'), ab2 = ae2 && vis(ae2) ? box(ae2) : null, xb2 = tx ? box(tx) : null;
      if (ab2 && xb2 && ab2.top >= xb2.bottom - 1) {
        res.twoLine++;
        var aboveS = xb2.top - rb.top, belowS = rb.bottom - ab2.bottom, roomS = vw >= 1024 ? 4 : 1;
        if ((aboveS < roomS || belowS < roomS || Math.abs(aboveS - belowS) > 2) && res.lines.length < 40)
          res.lines.push({ text: txt(title), second: '(the action, under the words)', shared: false, above: rnd(aboveS), below: rnd(belowS), rowH: rnd(rb.height), at: where(r) });
        continue;
      }
      var second = sub && vis(sub) && box(sub) && txt(sub) ? sub : null;
      // A title that wraps onto a second line (the row's title may take two where the list is not windowed) is two
      // lines of text: it is not held to the one-line centre and height rules, and its pair is measured as two lines.
      var lh = parseFloat(getComputedStyle(title).lineHeight) || tb.height;
      var titleLines = Math.round(tb.height / lh);
      if (!second && titleLines >= 2) {
        res.twoLine++;
        var above3 = tb.top - rb.top, below3 = rb.bottom - tb.bottom, room3 = vw >= 1024 ? 4 : 1;
        if ((above3 < room3 || below3 < room3 || Math.abs(above3 - below3) > 2) && res.lines.length < 40)
          res.lines.push({ text: txt(title), second: '(the title on ' + titleLines + ' lines)', shared: false, above: rnd(above3), below: rnd(below3), rowH: rnd(rb.height), at: where(r) });
        continue;
      }
      if (!second) {
        res.oneLine++;
        var off = (tb.top + tb.height / 2) - (rb.top + rb.height / 2);
        if (Math.abs(off) > res.facts.maxOff) res.facts.maxOff = rnd(Math.abs(off));
        if (Math.abs(off) > 1 && res.centre.length < 40) res.centre.push({ text: txt(title), off: rnd(off), rowH: rnd(rb.height), at: where(r) });
        var g = null;
        for (var q = 0; q < groups.length; q++) if (groups[q].p === r.parentElement) { g = groups[q]; break; }
        if (!g) { g = { p: r.parentElement, h: {}, sample: {} }; groups.push(g); }
        var hk = String(rnd(rb.height));
        g.h[hk] = (g.h[hk] || 0) + 1;
        if (!g.sample[hk]) g.sample[hk] = txt(title);
      } else {
        var sb = box(second);
        // A second line set BESIDE the title (the job card's outside rows at desk) is one line of text: it is
        // measured as one, by its title. One drawn over the title is the fault the 8 Nov patch was for.
        if (sb.left >= tb.right - 0.5 && sb.top < tb.bottom && sb.bottom > tb.top) {
          res.oneLine++;
          var off2 = (tb.top + tb.height / 2) - (rb.top + rb.height / 2);
          if (Math.abs(off2) > 1 && res.centre.length < 40) res.centre.push({ text: txt(title), off: rnd(off2), rowH: rnd(rb.height), at: where(r) });
          continue;
        }
        res.twoLine++;
        var shared = sb.top < tb.bottom - 0.5;
        // The room is measured around the whole text block (div.txt): a ranked row can carry more than one second line.
        var xb = box(tx) || tb;
        var above = xb.top - rb.top, below = rb.bottom - xb.bottom;
        if (res.facts.minRoom === null || Math.min(above, below) < res.facts.minRoom) res.facts.minRoom = rnd(Math.min(above, below));
        // Room around the two lines: 4 px at desk, where the audit measured rows of 40.6 px with nothing above or
        // below; on a phone a Hindi pair of lines takes 52.7 of the row's 56 px by the foundation's own budget
        // (v2-foundation-ui.md 2.1), so 1 px there. At both, the pair sits in the middle of its row (within 1 px).
        var room = vw >= 1024 ? 4 : 1;
        if ((shared || above < room || below < room || Math.abs(above - below) > 2) && res.lines.length < 40)
          res.lines.push({ text: txt(title), second: txt(second), shared: shared, above: rnd(above), below: rnd(below), rowH: rnd(rb.height), at: where(r) });
      }
    }
    for (var gi = 0; gi < groups.length; gi++) {
      var ks = Object.keys(groups[gi].h);
      if (ks.length > 1 && res.heights.length < 20) {
        var seenH = ks.map(function (h) { return h + ' px x' + groups[gi].h[h] + ' ("' + groups[gi].sample[h] + '")'; });
        res.heights.push({ heights: seenH.join(', '), at: where(groups[gi].p) });
      }
    }

    lap('rows');
    // ---- text outside its own box: buttons, tabs, photo tiles, nav entries ----
    var boxes = root.querySelectorAll('button, a.btn, [role="tab"], .photo, .nav-i, label.btn');
    for (var b = 0; b < boxes.length; b++) {
      var el = boxes[b];
      if (el.classList.contains('v2row') || !vis(el)) continue;
      var eb = box(el);
      if (!eb) continue;
      var cs = getComputedStyle(el);
      var clipX = /(hidden|clip)/.test(cs.overflowX), clipY = /(hidden|clip)/.test(cs.overflowY);
      var rects = textRects(el), worst = 0;
      for (var x = 0; x < rects.length; x++) {
        var tr = rects[x];
        var out = Math.max(eb.left - tr.left, tr.right - eb.right, eb.top - tr.top, tr.bottom - eb.bottom, 0);
        if (out > worst) worst = out;
      }
      // Clipped text is not drawn outside; it is cut, which shows as an element narrower than its text.
      var cut = (clipX && el.scrollWidth > el.clientWidth + 1) || (clipY && el.scrollHeight > el.clientHeight + 1);
      var sticks = !clipX && !clipY && worst > 1;
      var inner = el.querySelector('.nav-l, .photo-l, .btn-l');
      var innerCut = inner && inner.scrollWidth > inner.clientWidth + 1 && /(hidden|clip)/.test(getComputedStyle(inner).overflowX);
      if ((sticks || cut || innerCut) && res.textout.length < 30)
        res.textout.push({ text: txt(el), how: sticks ? 'outside by ' + rnd(worst) + ' px' : 'cut', w: rnd(eb.width), at: where(el) });
    }

    lap('textout');
    // ---- at the end of the page, nothing under the bottom bar ----
    var nav = document.querySelector('.nav');
    var nb = nav && vis(nav) ? box(nav) : null;
    // Only where the page really is at its end: a stop asked for at the end but not there is not judged (it is said).
    var atEndNow = (window.scrollY + vh) >= document.documentElement.scrollHeight - 1;
    if (opts.atEnd && !atEndNow) res.facts.notAtEnd = true;
    // At the end of the page every control is judged. Anywhere else only one that stays put on the screen -- sticky
    // or fixed, as Duty's and Fuel's Save bars are -- because a control scrolled under the bar mid-page is just not
    // in view yet; a pinned one is under it for as long as the page is open (phone/findings.md #61, "Save half under
    // the bottom bar": a sticky Save is in its own place at the page's end, so the first version, judging only there,
    // could not see it).
    var allOfIt = !!(opts.atEnd && atEndNow);
    if (nb && !document.querySelector('dialog.ov-modal[open]') && nb.width > vw / 2 && (allOfIt || !opts.atEnd)) {
      var ctl = document.querySelectorAll('#app button, #app input, #app select, #app textarea, #app a[href], #app [data-act]');
      for (var u = 0; u < ctl.length; u++) {
        var ce = ctl[u];
        if (nav.contains(ce) || !vis(ce)) continue;
        var cb = box(ce);
        if (!cb) continue;
        if (!allOfIt) {
          if (cb.bottom <= nb.top + 1 || cb.top >= vh) continue;          // clear of the bar, or below the window
          var pinned = false;
          for (var pa = ce; pa && pa !== document.body; pa = pa.parentElement) {
            var ppos = getComputedStyle(pa).position;
            if (ppos === 'sticky' || ppos === 'fixed') { pinned = true; break; }
          }
          if (!pinned) continue;
        }
        // What of it can be seen: cut to every box that scrolls or clips around it (a row scrolled out of Store's own
        // list box is not under the bar; it is out of view).
        var top = cb.top, bot = cb.bottom;
        for (var sa = ce.parentElement; sa && sa !== document.body; sa = sa.parentElement) {
          var scs = getComputedStyle(sa);
          if (/(auto|scroll|hidden|clip)/.test(scs.overflowY)) { var sb2 = sa.getBoundingClientRect(); top = Math.max(top, sb2.top); bot = Math.min(bot, sb2.bottom); }
        }
        if (bot - top <= 1) continue;
        // The figure after, for the note: how far above the bar the lowest control ends (negative: under it).
        if (top < vh && (res.facts.barClear == null || nb.top - bot < res.facts.barClear)) res.facts.barClear = rnd(nb.top - bot);
        var overlap = Math.min(bot, nb.bottom) - Math.max(top, nb.top);
        if (overlap > 1 && top < vh && res.under.length < 12) res.under.push({ text: txt(ce), covered: rnd(Math.min(overlap, bot - top)) + ' of ' + rnd(bot - top) + ' px', at: where(ce),
          page: { scrollY: rnd(window.scrollY), innerHeight: vh, scrollHeight: document.documentElement.scrollHeight, barTop: rnd(nb.top), bodyPadBottom: getComputedStyle(document.body).paddingBottom } });
      }
    }

    lap('under');
    // ---- desk: widths, and the sheet's place ----
    if (vw >= 1024) {
      var btnMax = opts.btnMax || 0, searchMax = opts.searchMax || 0;
      var all = root.querySelectorAll('.btn, button.btn, input.field, input[type="search"], .search input');
      for (var w2 = 0; w2 < all.length; w2++) {
        var be = all[w2];
        if (!vis(be)) continue;
        // A search box written as label.field > input: the label is the box a person sees, so it is what is measured
        // (Jobs' was an 856 px box around a 154 px input at 1024, and the first version of this rule read the input).
        var seenBox = be.tagName === 'INPUT' && be.parentElement && be.parentElement.matches('label.field') ? be.parentElement : be;
        var bb = box(seenBox);
        if (!bb) continue;
        var isSearch = be.tagName === 'INPUT' && (be.type === 'search' || /search|find/i.test(be.getAttribute('placeholder') || '') || /search/i.test(be.getAttribute('data-act') || '') || !!be.closest('.search'));
        // A field in a sheet is bounded by the dialog's own width (the UI note, section 2); a button in one is not.
        var inDialog = !!be.closest('dialog');
        var lim = be.tagName === 'INPUT' ? (isSearch && !inDialog ? searchMax : 0) : btnMax;
        if (be.tagName === 'INPUT') { if (isSearch && !inDialog && bb.width > res.facts.widestSearch) res.facts.widestSearch = rnd(bb.width); }
        else if (bb.width > res.facts.widestBtn) res.facts.widestBtn = rnd(bb.width);
        if (lim && bb.width > lim + 0.5 && res.wide.length < 20) res.wide.push({ text: txt(be) || be.getAttribute('placeholder') || '', w: rnd(bb.width), limit: lim, at: where(be) });
      }
      var sh = document.querySelector('dialog.ov-sheet[open] .ov-panel');
      if (sh) {
        var pb = box(sh);
        if (pb) {
          var dx = (pb.left + pb.width / 2) - vw / 2, gapB = vh - pb.bottom, gapT = pb.top;
          res.sheet = { w: rnd(pb.width), h: rnd(pb.height), dx: rnd(dx), top: rnd(gapT), bottom: rnd(gapB) };
          if ((Math.abs(dx) > 1 || gapB < 16 || Math.abs(gapB - gapT) > 1 && gapT > 16) && res.wide.length < 20)
            res.wide.push({ text: 'the sheet "' + txt(sh.querySelector('.ov-title') || sh) + '"', w: rnd(pb.width), limit: 'a dialog in the middle',
                            at: 'centre ' + rnd(dx) + ' px off; ' + rnd(gapT) + ' px above it, ' + rnd(gapB) + ' px below' });
        }
      }
    }

    lap('tabs');
    // ---- desk: a two-column page fills its columns ----
    // Every grid of exactly two tracks: two CARDS side by side differ in height by no more than 120 px (a bus's page
    // paired a 154 px box with a 334 px one); two COLUMN WRAPPERS (each a stack of cards) differ by no more than
    // 400 px, about half a 768 px window (Money's left column was blank for 1,500 px beside its right).
    if (vw >= 1024 && !document.querySelector('dialog.ov-modal[open]')) {
      var grids = [], gw = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, { acceptNode: function (n) {
        // A row's insides and an icon's are never a page's columns: skipped whole.
        return n.classList && n.classList.contains('v2row') || n.tagName === 'svg' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } }), gn;
      while ((gn = gw.nextNode())) grids.push(gn);
      for (var gq = 0; gq < grids.length && res.columns.length < 10; gq++) {
        var ge = grids[gq], gcs = getComputedStyle(ge);
        if (gcs.display !== 'grid') continue;
        var tracks = gcs.gridTemplateColumns.split(' ').filter(Boolean);
        if (tracks.length !== 2 || !vis(ge)) continue;
        var kids2 = [], scrolls = false;
        for (var kq = 0; kq < ge.children.length; kq++) {
          var kb = box(ge.children[kq]);
          if (/(auto|scroll)/.test(getComputedStyle(ge.children[kq]).overflowY)) scrolls = true;
          if (kb && vis(ge.children[kq]) && kb.width < box(ge).width * 0.75) kids2.push({ el: ge.children[kq], b: kb });
        }
        // A list beside a record that scrolls in its own panel (People's list beside a person) is a window, not a
        // column of the page: its height is the panel's, by design.
        if (scrolls) continue;
        for (var p1 = 0; p1 < kids2.length; p1++) {
          for (var p2 = p1 + 1; p2 < kids2.length; p2++) {
            var A1 = kids2[p1], B1 = kids2[p2];
            if (Math.abs(A1.b.top - B1.b.top) > 2 || Math.abs(A1.b.left - B1.b.left) < 2) continue;
            var cards = A1.el.classList.contains('card') || B1.el.classList.contains('card') || A1.el.tagName === 'SECTION';
            var gapH = Math.abs(A1.b.height - B1.b.height), lim = cards ? 120 : 400;
            if (gapH > lim && res.columns.length < 10)
              res.columns.push({ blank: rnd(gapH), limit: lim, beside: txt(A1.b.height < B1.b.height ? A1.el : B1.el).slice(0, 40), at: where(ge) });
          }
        }
      }
    }

    lap('columns');
    // ---- names are never cut (item 4) ----
    // A text box that clips and holds one of the fleet's names (window.__names: bus numbers, people, parts): is every
    // letter of the name drawn? A box clips one of two ways. SIDEWAYS (one line, overflow hidden or clip): a letter
    // past the box's right edge, or under its "...", is cut. DOWNWARDS (a title held to two lines, -webkit-line-clamp,
    // since round 7): a letter on a line below the box is cut, and so is one under the "..." at the end of the last line
    // shown -- the first version of this rule looked only sideways and passed "Test Seat Driver Tw..." on the Duty board.
    // Two cut ones that show the same letters are the order's "two different ones read the same".
    var NM = window.__names || [];
    if (NM.length) {
      var shownAs = {};
      var cand = root.querySelectorAll('*');
      // The rect of the letter at index 'idx' of the box's text with its white space folded and trimmed (as 'full' is):
      // a run of white space counts once, a leading one not at all. A letter that is not laid out has no size: it is
      // returned as { zero: true }, and is not drawn.
      var letterRect = function (el, idx) {
        var walker2 = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), tn, n = 0, prevSpace = true;
        while ((tn = walker2.nextNode())) {
          var raw = tn.nodeValue;
          for (var k = 0; k < raw.length; k++) {
            var sp = /\s/.test(raw[k]);
            if (sp && prevSpace) continue;
            if (n === idx) {
              var rg = document.createRange();
              rg.setStart(tn, k); rg.setEnd(tn, k + 1);
              var lb = rg.getBoundingClientRect();
              return lb.width > 0 || lb.height > 0 ? lb : { zero: true };
            }
            n++; prevSpace = sp;
          }
        }
        return null;
      };
      for (var ci = 0; ci < cand.length && res.name.length < 30; ci++) {
        var ce2 = cand[ci];
        if (ce2.children.length > 3 || ce2.clientWidth <= 6) continue;
        var wide2 = ce2.scrollWidth > ce2.clientWidth + 1, tall2 = ce2.scrollHeight > ce2.clientHeight + 1;
        if (!wide2 && !tall2) continue;
        var ccs = getComputedStyle(ce2);
        var clipX = wide2 && /(hidden|clip)/.test(ccs.overflowX), clipY = tall2 && /(hidden|clip)/.test(ccs.overflowY);
        if ((!clipX && !clipY) || !vis(ce2)) continue;
        var full = (ce2.textContent || '').replace(/\s+/g, ' ').trim();
        if (!full) continue;
        var cb2 = ce2.getBoundingClientRect();
        var padR = parseFloat(ccs.paddingRight) || 0;
        var edge = cb2.right - padR - (ccs.textOverflow === 'ellipsis' ? 10 : 0);
        var bottomEdge = cb2.bottom - (parseFloat(ccs.paddingBottom) || 0);
        var lh2 = parseFloat(ccs.lineHeight) || 16;
        var hiddenAt = function (rr) {
          if (!rr) return false;
          if (rr.zero) return true;
          if (clipX && rr.right > edge + 0.5) return true;
          if (clipY) {
            if (rr.top >= bottomEdge - 0.5) return true;                                          // a line the clamp hides
            if (rr.bottom > bottomEdge - lh2 + 0.5 && rr.right > cb2.right - padR - 12) return true;  // under the "..."
          }
          return false;
        };
        for (var ni = 0; ni < NM.length; ni++) {
          var nmv = NM[ni], pos = full.indexOf(nmv);
          if (pos < 0) continue;
          var lastR = letterRect(ce2, pos + nmv.length - 1);
          if (!hiddenAt(lastR)) continue;
          // Cut: how much of it shows -- the letters before the first one that is not drawn.
          var visibleChars = 0;
          for (var li = 0; li < nmv.length; li++) { if (hiddenAt(letterRect(ce2, pos + li))) break; visibleChars = li + 1; }
          var shownTxt = nmv.slice(0, visibleChars);
          var same = shownAs[shownTxt] && shownAs[shownTxt] !== nmv;
          shownAs[shownTxt] = nmv;
          // A row of a WINDOWED list has one fixed height (v2-foundation-ui.md 2.3, rule 6) and so no room for more
          // lines: there a name may be cut, but never so short that two different ones read the same. So is a row
          // its own screen holds to one height whether or not this list is long enough to window: Reviews' and
          // Store's rows, two lines on a phone and one at a desk (components.css, reviews.css, store.css).
          var windowed = !!(ce2.closest && ce2.closest('.st-win, .rv-win, .rv-row, .rv-q, .st-row'));
          if (!windowed || same)
            res.name.push({ name: nmv.slice(0, 50), shows: shownTxt.slice(0, 50), how: clipY && !clipX ? 'held to its lines' : 'cut at the side',
                            shown: rnd(Math.max(0, edge - cb2.left)), needs: lastR ? rnd(lastR.right - cb2.left) : null, readsSame: !!same, windowed: windowed, at: where(ce2) });
          break;
        }
      }
    }

    lap('name');
    // ---- a note does not lie over a control (phone/findings.md #20: Change PIN's warning on top of its button) ----
    var toasts = document.querySelectorAll('dialog.ov-toast[open]');
    if (toasts.length) {
      // The controls of the task in hand: the open sheet's (phone/findings.md #20, Change PIN's warning on its own
      // button). A note over the page behind is round 5's design -- notes sit at the top edge and let presses through.
      var ctls = document.querySelectorAll('dialog.ov-sheet[open] button, dialog.ov-sheet[open] input, dialog.ov-sheet[open] select, dialog.ov-sheet[open] textarea');
      for (var tq = 0; tq < toasts.length && res.toast.length < 6; tq++) {
        var tbx = box(toasts[tq]);
        if (!tbx || !vis(toasts[tq])) continue;
        for (var cq = 0; cq < ctls.length && res.toast.length < 6; cq++) {
          var cbx = box(ctls[cq]);
          if (!cbx || !vis(ctls[cq]) || toasts[tq].contains(ctls[cq])) continue;
          var ox = Math.min(tbx.right, cbx.right) - Math.max(tbx.left, cbx.left), oy = Math.min(tbx.bottom, cbx.bottom) - Math.max(tbx.top, cbx.top);
          if (ox > 2 && oy > 2) res.toast.push({ note: txt(toasts[tq]).slice(0, 40), over: txt(ctls[cq]) || tag(ctls[cq]), px: rnd(ox) + 'x' + rnd(oy) });
        }
      }
    }

    // ---- a sheet's controls do not touch: 4 px at least between two stacked one under the other ----
    var sheetBody = document.querySelector('dialog.ov-sheet[open] .ov-body');
    if (sheetBody) {
      var cands = sheetBody.querySelectorAll('label.field, .field, select, textarea, input:not([type="hidden"]), .photos, .btn, .num');
      var outer = [];
      for (var oc = 0; oc < cands.length; oc++) {
        var ocEl = cands[oc];
        if (!vis(ocEl) || !box(ocEl) || ocEl.classList.contains('sr-only')) continue;
        var inside = false;
        for (var op = 0; op < cands.length; op++) if (cands[op] !== ocEl && cands[op].contains(ocEl)) { inside = true; break; }
        if (!inside) outer.push(ocEl);
      }
      for (var oq = 0; oq + 1 < outer.length && res.gap.length < 10; oq++) {
        var ga = box(outer[oq]), gb = box(outer[oq + 1]);
        var overlapX = Math.min(ga.right, gb.right) - Math.max(ga.left, gb.left);
        if (overlapX < Math.min(ga.width, gb.width) * 0.5) continue;
        if (gb.top < ga.bottom - 1) continue;              // side by side, or not one under the other
        var gpx = gb.top - ga.bottom;
        if (res.facts.minGap == null || gpx < res.facts.minGap) res.facts.minGap = rnd(gpx);   // the figure after, for the note
        if (gpx < 4) res.gap.push({ between: (txt(outer[oq]) || tag(outer[oq])).slice(0, 30) + ' / ' + (txt(outer[oq + 1]) || tag(outer[oq + 1])).slice(0, 30), px: rnd(gpx), at: where(outer[oq + 1]) });
      }
    }

    // ---- one action, one place: no two visible controls with the same action and the same data ----
    // Buttons only: a list's row that opens its own field (a missing time on a job card) is that record's affordance,
    // not a second copy of a command. The order's case is "Sign off" and "Close this card", at the top and the bottom.
    var acts = root.querySelectorAll('button.btn[data-act], a.btn[data-act]'), seenAct = {};
    for (var ai = 0; ai < acts.length; ai++) {
      var ae = acts[ai];
      if (!vis(ae) || !box(ae)) continue;
      var key = [];
      for (var at2 = 0; at2 < ae.attributes.length; at2++) {
        var nm = ae.attributes[at2].name;
        if (nm.indexOf('data-') === 0) key.push(nm + '=' + ae.attributes[at2].value);
      }
      key = key.sort().join('&');
      if (seenAct[key] && res.twice.length < 10) {
        // The same control in each of a list's items (a "Remove" on every crew row) is one per item, not one action
        // drawn twice: the two sit in sibling items of the same kind under their nearest common ancestor.
        var first = seenAct[key].el, lca = first.parentElement;
        while (lca && !lca.contains(ae)) lca = lca.parentElement;
        var ia = first, ib = ae;
        while (ia && ia.parentElement !== lca) ia = ia.parentElement;
        while (ib && ib.parentElement !== lca) ib = ib.parentElement;
        var same = ia && ib && ia !== ib && ia.tagName === ib.tagName && (ia.getAttribute('class') || '') === (ib.getAttribute('class') || '');
        if (!same) res.twice.push({ act: ae.getAttribute('data-act'), text: txt(ae), first: seenAct[key].text, at: where(ae) });
      } else if (!seenAct[key]) seenAct[key] = { text: txt(ae) || ae.getAttribute('data-act'), el: ae };
    }

    lap('wide');
    // ---- tab strips: every tab shown, inside the strip and the window ----
    var strips = root.querySelectorAll('[role="tablist"], .tabs');
    for (var s = 0; s < strips.length; s++) {
      var st = strips[s];
      if (!vis(st)) continue;
      var sbx = box(st);
      if (!sbx) continue;
      var tabs = st.querySelectorAll('[role="tab"]'), hidden = [];
      for (var ti = 0; ti < tabs.length; ti++) {
        var tb2 = box(tabs[ti]);
        if (!tb2) continue;
        if (tb2.right > Math.min(sbx.right, vw) + 1 || tb2.left < Math.max(sbx.left, 0) - 1) hidden.push(txt(tabs[ti]));
      }
      if (hidden.length && res.tabs.length < 10) res.tabs.push({ hidden: hidden.join(' | '), of: tabs.length, at: where(st) });
    }
    // ==== round 7 returned: the audit's list of 29 Nov ====
    // ---- words: no word of a row's title or second line is broken across two lines (fault 2) ----
    var WORD = /[^\s\-\/]+[\-\/]?/g;
    for (var wi = 0; wi < rows.length && res.words.length < 40; wi++) {
      var wr = rows[wi];
      if (!vis(wr)) continue;
      var wrb = box(wr);
      if (!wrb) continue;
      var wcs = getComputedStyle(wr), wlead = wr.querySelector(':scope > .lead'), wlb = wlead && vis(wlead) ? box(wlead) : null;
      var inner = wrb.width - (parseFloat(wcs.paddingLeft) || 0) - (parseFloat(wcs.paddingRight) || 0) - (wlb ? wlb.width : 0);
      var lines3 = wr.querySelectorAll(':scope > .txt > .t, :scope > .txt > .sub');
      for (var pj = 0; pj < lines3.length && res.words.length < 40; pj++) {
        var pe3 = lines3[pj];
        if (!vis(pe3)) continue;
        var lh3 = parseFloat(getComputedStyle(pe3).lineHeight) || 16;
        var tw3 = document.createTreeWalker(pe3, NodeFilter.SHOW_TEXT, null), tn3, done3 = false;
        while (!done3 && (tn3 = tw3.nextNode())) {
          if (!tn3.parentElement || tn3.parentElement.closest('.sr-only')) continue;
          var sv3 = tn3.nodeValue, mm3;
          WORD.lastIndex = 0;
          while ((mm3 = WORD.exec(sv3))) {
            if (mm3[0].length < 2) continue;
            var rg3 = document.createRange();
            rg3.setStart(tn3, mm3.index);
            rg3.setEnd(tn3, mm3.index + mm3[0].length);
            var rr3 = rg3.getClientRects(), tops3 = [], ww3 = 0;
            for (var ri3 = 0; ri3 < rr3.length; ri3++) {
              var q3 = rr3[ri3];
              // Only what is drawn inside the row: a line clamp's hidden lines are not a word on two lines.
              if (q3.width < 0.5 || q3.top >= wrb.bottom - 1 || q3.bottom <= wrb.top + 1) continue;
              ww3 += q3.width;
              if (!tops3.some(function (x) { return Math.abs(x - q3.top) < lh3 / 2; })) tops3.push(q3.top);
            }
            if (tops3.length < 2 || ww3 > inner) continue;
            res.words.push({ word: mm3[0], lines: tops3.length, wordW: rnd(ww3), room: rnd(inner), row: txt(wr), at: where(pe3) });
            done3 = true;
            break;
          }
        }
      }
    }
    /* ---- beside2 and touch (round 7's branch, the audit's look at 5b65063, SEEN-ON-THE-RETURN.md A and F): on a phone,
     * beside a row's action -- a button or a badge on the same line as its words -- the title takes at most two lines
     * ("This bus is / not / matched to / a tracker" beside "Link GPS" took four), and the words that share a line with the
     * action end at least 4 px before it ("Kesar Jangid9882168672"). An empty action is nothing beside the words. ---- */
    if (vw < 1024) {
      for (var bi1 = 0; bi1 < rows.length && (res.beside2.length < 30 || res.touch.length < 30); bi1++) {
        var br1 = rows[bi1];
        if (!vis(br1)) continue;
        var ba1 = br1.querySelector(':scope > .act'), bx1 = br1.querySelector(':scope > .txt');
        if (!ba1 || !bx1 || !vis(ba1) || !vis(bx1)) continue;
        if (!ba1.textContent.trim() && !ba1.querySelector('svg, img, input, button, select')) continue;
        var bab1 = box(ba1), bxb1 = box(bx1);
        if (!bab1 || !bxb1 || bab1.width < 1) continue;
        if (!(bab1.top < bxb1.bottom - 2 && bab1.bottom > bxb1.top + 2 && bab1.left >= bxb1.left + 1)) continue;   // not beside
        var bt1 = bx1.querySelector(':scope > .t');
        if (bt1 && vis(bt1) && res.beside2.length < 30) {
          var blh1 = parseFloat(getComputedStyle(bt1).lineHeight) || 16, bb1 = box(bt1), tops1 = [];
          var tw1 = document.createTreeWalker(bt1, NodeFilter.SHOW_TEXT, null), tn1;
          while ((tn1 = tw1.nextNode())) {
            if (!tn1.nodeValue.trim() || !tn1.parentElement || tn1.parentElement.closest('.sr-only')) continue;
            var rg1 = document.createRange(); rg1.selectNodeContents(tn1);
            var rr1 = rg1.getClientRects();
            for (var ri1 = 0; ri1 < rr1.length; ri1++) {
              var q1 = rr1[ri1];
              // Only lines drawn inside the title's own box: a line clamp's hidden lines are not lines beside the action.
              if (q1.width < 0.5 || (bb1 && (q1.top >= bb1.bottom - 1 || q1.bottom <= bb1.top + 1))) continue;
              if (!tops1.some(function (x) { return Math.abs(x - q1.top) < blh1 / 2; })) tops1.push(q1.top);
            }
          }
          if (tops1.length > 2) res.beside2.push({ title: txt(bt1), lines: tops1.length, act: txt(ba1), titleW: rnd(bb1 ? bb1.width : 0), at: where(bt1) });
        }
        if (res.touch.length < 30) {
          var rt1 = null, tw2 = document.createTreeWalker(bx1, NodeFilter.SHOW_TEXT, null), tn2;
          while ((tn2 = tw2.nextNode())) {
            if (!tn2.nodeValue.trim() || !tn2.parentElement || tn2.parentElement.closest('.sr-only') || !vis(tn2.parentElement)) continue;
            var rg2 = document.createRange(); rg2.selectNodeContents(tn2);
            var rr2 = rg2.getClientRects();
            for (var ri2 = 0; ri2 < rr2.length; ri2++) {
              var q2 = rr2[ri2];
              if (q2.width < 0.5 || q2.bottom <= bab1.top + 1 || q2.top >= bab1.bottom - 1) continue;   // not on the action's lines
              if (rt1 === null || q2.right > rt1) rt1 = q2.right;
            }
          }
          if (rt1 !== null && bab1.left - rt1 < 4) res.touch.push({ words: txt(bx1), gap: rnd(bab1.left - rt1), act: txt(ba1), at: where(bx1) });
        }
      }
    }
    /* ---- searchbox (round 7's branch, the audit's look at 5b65063, C): with the cursor in a page's own search, the box
     * has one ring -- the input inside a box it does not draw itself (label.field) draws none of its own -- and its
     * letters start at its left ("People": right-aligned, 293 px into a 328 px box). ---- */
    if (opts.foundBox) {
      var se1 = document.activeElement;
      res.facts.searchFocus = se1 ? tag(se1) : null;
      if (se1 && se1.tagName === 'INPUT' && String(se1.type || '').toLowerCase() === 'search') {
        var sc1 = getComputedStyle(se1), sbx1 = se1.classList.contains('field') ? se1 : (se1.closest('.field') || se1);
        var ring1 = sc1.outlineStyle !== 'none' && (parseFloat(sc1.outlineWidth) || 0) > 0;
        if (sbx1 !== se1 && ring1) {
          res.searchbox.push({ why: 'a second ring inside the box', ring: sc1.outlineStyle + ' ' + sc1.outlineWidth + ' ' + sc1.outlineColor,
                               box: se1.getAttribute('placeholder') || txt(sbx1), at: where(se1) });
        }
        var al1 = sc1.textAlign, rtl1 = sc1.direction === 'rtl';
        var right1 = al1 === 'right' || al1 === 'center' || (al1 === 'end' && !rtl1) || (al1 === 'start' && rtl1);
        if (right1) res.searchbox.push({ why: 'its letters start in the right half of the box', align: al1, box: se1.getAttribute('placeholder') || txt(sbx1), at: where(se1) });
      }
    }
    /* What a name in a row shows, read as a person sees it: the letters whose box is inside the name's. A name cut at
     * its last line ends in the clamp's "…", which covers the letters under it (they keep their boxes): on that line a
     * letter counts only where it ends before the "…" can start, the name's right edge less the width of a "…" in its
     * own font, and the "…" is written after them. */
    function shows(el) {
      var nb = el.getBoundingClientRect(), out = '', tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), tn, rg = document.createRange();
      var cut = el.scrollHeight > el.clientHeight + 2, ell = 0, last = -1, ls = [];
      if (cut) { var cv = document.createElement('canvas').getContext('2d'); cv.font = getComputedStyle(el).font; ell = cv.measureText('\u2026').width; }
      while ((tn = tw.nextNode())) {
        for (var li = 0; li < tn.nodeValue.length; li++) {
          rg.setStart(tn, li); rg.setEnd(tn, li + 1);
          var lr = rg.getBoundingClientRect();
          if (lr.width === 0 && lr.height === 0) { ls.push({ c: tn.nodeValue[li], top: null, right: 0 }); continue; }
          if (lr.bottom <= nb.bottom + 1 && lr.right <= nb.right + 1) { ls.push({ c: tn.nodeValue[li], top: lr.top, right: lr.right }); if (lr.top > last) last = lr.top; }
        }
      }
      for (var lk = 0; lk < ls.length; lk++) {
        if (cut && ls[lk].top !== null && Math.abs(ls[lk].top - last) < 2 && ls[lk].right > nb.right - ell + 0.5) continue;
        out += ls[lk].c;
      }
      out = out.replace(/\s+/g, ' ').trim();
      return cut ? out + '\u2026' : out;
    }
    /* ---- catstack (round 7's branch, the audit's look at 5b65063, D): on a phone, in Store's catalogue, a part's badge
     * stands under its quantity, not beside it, so the name has the width the wider of the two leaves ("Coolant (LH) —…",
     * two lines of the five it needed, beside "Not counted yet"). The narrowest name is a fact. ---- */
    if (vw < 1024) {
      var cs1 = root.querySelectorAll('.st-cat .st-row'), nm1 = null, ne1 = null;
      for (var ci1 = 0; ci1 < cs1.length && res.catstack.length < 12; ci1++) {
        if (!vis(cs1[ci1])) continue;
        var ca1 = cs1[ci1].querySelector(':scope > .act'), ct1 = cs1[ci1].querySelector(':scope > .txt > .t');
        var tb1 = ct1 && vis(ct1) ? box(ct1) : null;
        if (tb1 && (nm1 === null || tb1.width < nm1)) { nm1 = tb1.width; ne1 = ct1; }
        if (!ca1) continue;
        var kids1 = Array.prototype.filter.call(ca1.children, function (k) { return vis(k) && box(k); });
        for (var kj1 = 1; kj1 < kids1.length; kj1++) {
          var k0 = box(kids1[kj1 - 1]), k1 = box(kids1[kj1]);
          if (k1.top < k0.bottom - 2 && k1.bottom > k0.top + 2) {   // on one line: side by side
            res.catstack.push({ name: ct1 ? txt(ct1) : '', nameW: rnd(tb1 ? tb1.width : 0), beside: txt(kids1[kj1 - 1]) + ' | ' + txt(kids1[kj1]), at: where(ca1) });
            break;
          }
        }
      }
      if (nm1 !== null) res.facts.catNameMin = rnd(nm1);
      // ...and what that narrowest name shows (D: "so that the two lines show at least 'Coolant (LH) — Volvo 9600…'").
      if (ne1) res.facts.catNarrow = { name: txt(ne1).slice(0, 60), shows: shows(ne1), w: rnd(nm1), h: rnd(ne1.getBoundingClientRect().height) };
      // ---- catname (D): a stop that names the words a part's name must show ("shows", the audit's part) finds the
      // catalogue row whose name begins with them, and its two lines show them whole ----
      if (opts.shows) {
        for (var cn1 = 0; cn1 < cs1.length; cn1++) {
          var cnt1 = vis(cs1[cn1]) ? cs1[cn1].querySelector(':scope > .txt > .t') : null;
          if (!cnt1 || (cnt1.textContent || '').replace(/\s+/g, ' ').trim().indexOf(opts.shows) !== 0) continue;
          var cns1 = shows(cnt1);
          if (cns1.replace(/\u2026$/, '').indexOf(opts.shows) !== 0)
            res.catname.push({ name: txt(cnt1).slice(0, 60), shows: cns1, wanted: opts.shows + '\u2026', nameW: rnd(box(cnt1).width), at: where(cnt1) });
          break;
        }
      }
    }
    // ---- barslot: no slot of the bottom bar is narrower than 44 px (fault 3); measured with no sheet over it ----
    if (vw < 1024 && root === document.getElementById('app')) {
      var slots4 = document.querySelectorAll('.nav .nav-i');
      for (var bi4 = 0; bi4 < slots4.length; bi4++) {
        var sb4 = vis(slots4[bi4]) ? box(slots4[bi4]) : null;
        if (sb4 && sb4.width < 43.5 && res.barslot.length < 12) res.barslot.push({ slot: txt(slots4[bi4]), width: rnd(sb4.width), at: where(slots4[bi4]) });
      }
    }
    // ---- found: once a search is typed, its first result starts in the top half of the screen (fault 4) ----
    if (opts.found) {
      var fl5 = document.querySelectorAll(opts.found), fe5 = null, fb5 = null;
      for (var fi5 = 0; fi5 < fl5.length; fi5++) { if (vis(fl5[fi5]) && box(fl5[fi5])) { fe5 = fl5[fi5]; fb5 = box(fe5); break; } }
      res.facts.found = fb5 ? rnd(fb5.top) : null;
      // ...with where the box itself is and how far the page is scrolled, so a fault says why (round 7 returned).
      var bx5 = opts.foundBox ? document.querySelector(opts.foundBox) : null, bb5 = bx5 && box(bx5);
      var se5 = document.scrollingElement || document.documentElement;
      res.facts.foundBox = bb5 ? rnd(bb5.top) : null;
      res.facts.scrolled = se5 ? rnd(se5.scrollTop) : null;
      if (!fb5) res.found.push({ why: 'nothing the search found is drawn', selector: opts.found });
      else if (fb5.top >= vh / 2) res.found.push({ first: txt(fe5), top: rnd(fb5.top), half: rnd(vh / 2), box: res.facts.foundBox, scrolled: res.facts.scrolled, at: where(fe5) });
    }
    // ---- hidden: an element marked hidden is not drawn (round 7 returned) ----
    var hd7 = root.querySelectorAll('[hidden]');
    for (var hi7 = 0; hi7 < hd7.length && res.hidden.length < 20; hi7++) {
      var he7 = hd7[hi7], hb7 = he7.getBoundingClientRect();
      if (hb7.width > 0 && hb7.height > 0 && getComputedStyle(he7).display !== 'none') {
        res.hidden.push({ el: txt(he7) || tag(he7), w: rnd(hb7.width), h: rnd(hb7.height), at: where(he7) });
      }
    }
    // ---- inset: a box's words start at least 6 px inside its edge (Duty's "Search a bus number": 1 px) ----
    var ins6 = root.querySelectorAll('input, textarea');
    for (var ii6 = 0; ii6 < ins6.length && res.inset.length < 12; ii6++) {
      var ie6 = ins6[ii6], ty6 = (ie6.getAttribute('type') || 'text').toLowerCase();
      if (ie6.tagName !== 'TEXTAREA' && !/^(text|search|number|tel|email)$/.test(ty6)) continue;
      if (!vis(ie6) || ie6.closest('.sr-only')) continue;
      var ib6 = box(ie6);
      if (!ib6 || ib6.width < 20) continue;
      var ics6 = getComputedStyle(ie6), bg6 = ics6.backgroundColor;
      // The box a person sees: the input's own when it draws a border or a background, else the field that draws it.
      var own6 = (parseFloat(ics6.borderLeftWidth) || 0) > 0 || (bg6 && bg6 !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg6));
      var bx6 = own6 ? ie6 : (ie6.closest('.field') || ie6), bb6 = box(bx6);
      if (!bb6) continue;
      var in6 = ib6.left + (parseFloat(ics6.borderLeftWidth) || 0) + (parseFloat(ics6.paddingLeft) || 0) - bb6.left;
      if (in6 < 6) res.inset.push({ box: ie6.getAttribute('placeholder') || ie6.getAttribute('aria-label') || txt(bx6), inset: rnd(in6), at: where(ie6) });
    }
    // ---- cut2: at a desk, in a column of a two-column page, a row's lines are not cut sideways ----
    if (vw >= 1024) {
      // ...and People's list beside an open person (round 7's branch, the audit's look at 5b65063, E).
      var cr7 = root.querySelectorAll('.jc-cols .v2row, .bs-grid .v2row, .mo-cols .v2row, .pe-detail .v2row, .pe-master .v2row');
      for (var ci7 = 0; ci7 < cr7.length && res.cut2.length < 20; ci7++) {
        if (!vis(cr7[ci7])) continue;
        var ls7 = cr7[ci7].querySelectorAll(':scope > .txt > .t, :scope > .txt > .sub');
        for (var li7 = 0; li7 < ls7.length; li7++) {
          var le7 = ls7[li7];
          if (!vis(le7) || le7.clientWidth <= 6) continue;
          if (le7.scrollWidth > le7.clientWidth + 1) res.cut2.push({ text: txt(le7), shown: rnd(le7.clientWidth), needs: rnd(le7.scrollWidth), at: where(le7) });
        }
      }
    }
    // ---- wrap: at a desk a tab strip is one line ----
    if (vw >= 1024) {
      var st8 = root.querySelectorAll('.tabs');
      for (var si8 = 0; si8 < st8.length && res.wrap.length < 10; si8++) {
        if (!vis(st8[si8])) continue;
        var ts8 = st8[si8].querySelectorAll('[role="tab"]'), tops8 = [];
        for (var tj8 = 0; tj8 < ts8.length; tj8++) {
          var b8 = box(ts8[tj8]);
          if (b8 && !tops8.some(function (x) { return Math.abs(x - b8.top) < 4; })) tops8.push(b8.top);
        }
        if (tops8.length > 1) res.wrap.push({ lines: tops8.length, tabs: ts8.length, strip: txt(st8[si8]), at: where(st8[si8]) });
      }
    }
    // ---- room: on a phone, a card under a tab strip starts below the strip's rule, with room ----
    if (vw < 1024) {
      var st9 = root.querySelectorAll('.tabs');
      for (var sk9 = 0; sk9 < st9.length && res.room.length < 10; sk9++) {
        var sb9 = vis(st9[sk9]) ? box(st9[sk9]) : null;
        if (!sb9) continue;
        var nx9 = st9[sk9].nextElementSibling;
        while (nx9 && !(vis(nx9) && box(nx9))) nx9 = nx9.nextElementSibling;
        if (!nx9) continue;
        var cd9 = nx9.classList.contains('card') ? nx9 : (nx9.firstElementChild && nx9.firstElementChild.classList.contains('card') ? nx9.firstElementChild : null);
        var cb9 = cd9 && vis(cd9) ? box(cd9) : null;
        if (cb9 && cb9.top - sb9.bottom < 4) res.room.push({ card: txt(cd9), gap: rnd(cb9.top - sb9.bottom), at: where(cd9) });
      }
    }
    lap('returned');
    // ---- evidence only (opts.cuts, V2LAYOUT_CUTS): every text cut inside its own box, sideways or by its line clamp ----
    // Not a rule: what the round's note reports for each row of the findings files ("its measure after"). The probe's
    // own list of cut text looks sideways only, so it cannot see a title held to two lines.
    if (opts.cuts) {
      var cutList = [], cands2 = root.querySelectorAll('*');
      for (var cq = 0; cq < cands2.length && cutList.length < 40; cq++) {
        var e4 = cands2[cq];
        if (e4.children.length > 3 || e4.clientWidth <= 6) continue;
        var wx = e4.scrollWidth > e4.clientWidth + 1, hy = e4.scrollHeight > e4.clientHeight + 1;
        if (!wx && !hy) continue;
        var cs4 = getComputedStyle(e4);
        var cx = wx && /(hidden|clip)/.test(cs4.overflowX), cy = hy && /(hidden|clip)/.test(cs4.overflowY);
        if ((!cx && !cy) || !vis(e4)) continue;
        var t4 = (e4.textContent || '').replace(/\s+/g, ' ').trim();
        if (!t4 || t4.length > 200) continue;
        cutList.push({ text: t4.slice(0, 80), how: cx ? 'side' : 'lines', w: rnd(e4.clientWidth), needsW: rnd(e4.scrollWidth), h: rnd(e4.clientHeight), needsH: rnd(e4.scrollHeight), at: where(e4) });
      }
      res.facts.cuts = cutList;
    }
    lap('rest');
    res.facts.ms = TT;
    VIS = null;
    res.facts.sheet = res.sheet;
    res.facts.namesCut = res.name.length;
    res.facts.tabsHidden = res.tabs.length;
    // The window as the page sees it, for the sweep's side-scroll rule: a phone ZOOMS OUT a page wider than itself, and
    // then window.innerWidth -- the probe's width -- grows with the page, so the probe reads no side scroll at all.
    var de = document.documentElement, vv = window.visualViewport;
    res.facts.view = { iw: window.innerWidth, cw: de.clientWidth, sw: de.scrollWidth,
                       scale: vv ? Math.round(vv.scale * 1000) / 1000 : null };
    return res;
  };
  window.__layoutReady = true;
})();`;

module.exports = { PAGE };
