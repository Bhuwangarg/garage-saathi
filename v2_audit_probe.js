/* Audit probe -- injected by the tester, NOT part of the app.
   window.__audit() measures what a person would see as "broken layout":
   text drawn on top of other text, content running off the screen, text cut off,
   untranslated-word markers like "Jobs [scJobs]", and tap targets too small to hit.
   Everything is measured from real boxes on the page; nothing is guessed. */
(function () {
  function vis(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    }
    return true;
  }
  function clips(v) { return /(hidden|auto|scroll|clip)/.test(v); }
  function clipRect(el, r) {
    var x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
    for (var e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      var cs = getComputedStyle(e);
      if (clips(cs.overflowX) || clips(cs.overflowY)) {
        var b = e.getBoundingClientRect();
        if (clips(cs.overflowX)) { x1 = Math.max(x1, b.left); x2 = Math.min(x2, b.right); }
        if (clips(cs.overflowY)) { y1 = Math.max(y1, b.top); y2 = Math.min(y2, b.bottom); }
      }
      if (cs.position === 'fixed') break;
    }
    return { l: x1, t: y1, r: x2, b: y2, w: x2 - x1, h: y2 - y1 };
  }
  function layerOf(el) {
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var cs = getComputedStyle(e);
      if (cs.position === 'fixed' || cs.position === 'sticky') return e;
      var role = e.getAttribute && e.getAttribute('role');
      if (role === 'dialog' || role === 'alertdialog') return e;
    }
    return document.body;
  }
  function tag(el) {
    if (!el || !el.tagName) return '';
    var s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    var c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.');
    if (c) s += '.' + c;
    return s;
  }
  function path(el) {
    var out = [];
    for (var e = el, i = 0; e && e.nodeType === 1 && i < 4; e = e.parentElement, i++) out.unshift(tag(e));
    return out.join(' > ');
  }
  function rnd(n) { return Math.round(n * 10) / 10; }

  window.__audit = function (opts) {
    opts = opts || {};
    var vw = window.innerWidth, vh = window.innerHeight;
    var items = [], markers = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var n;
    while ((n = walker.nextNode())) {
      var txt = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      var el = n.parentElement;
      if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TITLE|OPTION|TEXTAREA)$/.test(el.tagName)) continue;
      if (!vis(el)) continue;
      var m = txt.match(/[^\[\]]{0,40}\[[A-Za-z][A-Za-z0-9_.-]*\]/g);
      var range = document.createRange();
      range.selectNodeContents(n);
      var rects = range.getClientRects();
      var any = false;
      for (var i = 0; i < rects.length; i++) {
        var c = clipRect(el, rects[i]);
        if (c.w < 3 || c.h < 3) continue;
        any = true;
        items.push({ el: el, t: txt.slice(0, 48), r: c });
      }
      if (m && any) for (var k = 0; k < m.length; k++) markers.push(m[k].trim());
    }

    // 1. text on top of text (same layer only: a sheet over the page is not a defect)
    var overlaps = [], seen = {};
    for (var a = 0; a < items.length; a++) {
      var A = items[a];
      for (var b = a + 1; b < items.length; b++) {
        var B = items[b];
        if (A.el === B.el) continue;
        var ow = Math.min(A.r.r, B.r.r) - Math.max(A.r.l, B.r.l);
        var oh = Math.min(A.r.b, B.r.b) - Math.max(A.r.t, B.r.t);
        if (ow < 4 || oh < 5) continue;
        var minH = Math.min(A.r.h, B.r.h);
        if (oh < minH * 0.35) continue;
        if (layerOf(A.el) !== layerOf(B.el)) continue;
        var key = A.t + '|' + B.t;
        if (seen[key]) continue;
        seen[key] = 1;
        overlaps.push({ a: A.t, b: B.t, overlapPx: rnd(ow) + 'x' + rnd(oh),
                        at: Math.round(Math.max(A.r.l, B.r.l)) + ',' + Math.round(Math.max(A.r.t, B.r.t)),
                        aEl: path(A.el), bEl: path(B.el) });
      }
    }

    // 2. content running off the right edge / page scrolling sideways
    var doc = document.documentElement;
    var sideScroll = doc.scrollWidth > vw + 1 ? (doc.scrollWidth - vw) : 0;
    var offRight = [];
    var all = document.body.querySelectorAll('*');
    for (var j = 0; j < all.length; j++) {
      var e2 = all[j];
      if (!e2.getClientRects().length) continue;
      var r2 = e2.getBoundingClientRect();
      if (r2.width < 2 || r2.height < 2) continue;
      if (r2.right > vw + 2 && r2.left < vw && vis(e2)) {
        // ignore things inside a deliberate horizontal scroller
        var inScroller = false;
        for (var p = e2.parentElement; p && p !== document.body; p = p.parentElement) {
          var pcs = getComputedStyle(p);
          if (/(auto|scroll)/.test(pcs.overflowX) && p.scrollWidth > p.clientWidth) { inScroller = true; break; }
          if (pcs.overflowX === 'hidden') { var pb = p.getBoundingClientRect(); if (pb.right <= vw + 2) { inScroller = true; break; } }
        }
        if (!inScroller && offRight.length < 12) offRight.push({ el: path(e2), right: Math.round(r2.right), vw: vw, text: (e2.innerText || '').replace(/\s+/g, ' ').slice(0, 40) });
      }
    }

    // 3. text cut off inside its own box (ellipsis or hard clip)
    var cut = [];
    for (var q = 0; q < all.length; q++) {
      var e3 = all[q];
      if (e3.children.length > 3) continue;
      var t3 = (e3.textContent || '').replace(/\s+/g, ' ').trim();
      if (!t3 || t3.length > 120) continue;
      if (e3.scrollWidth > e3.clientWidth + 1 && e3.clientWidth > 6) {
        var cs3 = getComputedStyle(e3);
        if (clips(cs3.overflowX) && cs3.overflowX !== 'auto' && cs3.overflowX !== 'scroll' && vis(e3)) {
          if (cut.length < 25) cut.push({ text: t3.slice(0, 60), shown: e3.clientWidth, needs: e3.scrollWidth, ellipsis: cs3.textOverflow === 'ellipsis', el: path(e3) });
        }
      }
    }

    // 4. tap targets too small (only meaningful on phone widths)
    var small = [];
    if (vw <= 480) {
      var taps = document.body.querySelectorAll('button, a[href], [role=button], [data-act], [data-nav], input[type=checkbox], input[type=radio], select');
      for (var s = 0; s < taps.length; s++) {
        var e4 = taps[s];
        if (!e4.getClientRects().length || !vis(e4)) continue;
        var r4 = e4.getBoundingClientRect();
        if (r4.width < 2 || r4.height < 2) continue;
        if (r4.bottom < 0 || r4.top > vh) continue;
        if (r4.height < 36 || r4.width < 36) {
          if (small.length < 20) small.push({ text: (e4.innerText || e4.getAttribute('aria-label') || e4.getAttribute('data-act') || '').replace(/\s+/g, ' ').slice(0, 30), size: Math.round(r4.width) + 'x' + Math.round(r4.height), el: tag(e4) });
        }
      }
    }

    var uniqMarkers = [], mseen = {};
    for (var u = 0; u < markers.length; u++) if (!mseen[markers[u]]) { mseen[markers[u]] = 1; uniqMarkers.push(markers[u]); }

    var out = {
      viewport: vw + 'x' + vh,
      screen: (doc.getAttribute('data-screen') || (document.querySelector('[data-screen]') || {}).getAttribute && document.querySelector('[data-screen]') && document.querySelector('[data-screen]').getAttribute('data-screen')) || null,
      hash: location.hash || location.pathname,
      title: document.title,
      textNodes: items.length,
      overlapCount: overlaps.length,
      overlaps: overlaps.slice(0, opts.max || 25),
      sideScrollPx: sideScroll,
      offRight: offRight,
      cutOffCount: cut.length,
      cutOff: cut.slice(0, opts.maxCut || 12),
      untranslatedCount: uniqMarkers.length,
      untranslated: uniqMarkers.slice(0, opts.maxMarkers || 30),
      smallTapCount: small.length,
      smallTaps: small.slice(0, 12)
    };
    return out;
  };
  window.__auditReady = true;
})();
