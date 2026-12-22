/* Saathi Next -- finding old reviews: what a search over them finds, and the sheet of every review of one person. Plain
 * script, ES5; global NextReviewFind and the sheet `personReviews`. Words: prefix rf. Test: test_next_reviewfind.js (node),
 * test_next_lookups_browser.js (in Chrome). Spec: docs/v2/plan/saathi-next-parity-ui.md section 9.
 *
 * ONE SEARCH, TWO PLACES. Reviews (screens/fleet.js reviewsList) searches every review, the sheet here those of one
 * person, both through found(): every word typed is in the review's text, and that is its bus, the crew it is traced to,
 * the passenger's words, and the day as the card shows it, in both languages and with the month in full in English, so "8
 * Dec", "8 दिस॰" and "8 december" find the same day. A number beside a month is that day and nothing else (words()). The
 * card is fleet.js's own (rvCard), so a review reads the same in both.
 *
 * FROM THE SERVER, NEVER FROM THIS DEVICE. The reviews are the server's answer (v2/crewrv.js), held for this page alone.
 * With no signal and nothing held the sheet says it needs a connection, and asks again by itself when there is one.
 *
 * EVERY REVIEW TRACED TO THE PERSON is here, however old: the score line above counts the last 90 days, as the server
 * does, and the number under the search counts the cards. */
var NextReviewFind = (function (root) {
  'use strict';

  W.register({
    rfSearch: { en: 'Bus, name or words', hi: 'बस, नाम या शब्द' },
    rfSearchOne: { en: 'Bus or words', hi: 'बस या शब्द' },
    rfTitle: { en: 'Reviews of {0}', hi: '{0} के रिव्यू' },
    rfCount: { en: '{0} reviews', hi: '{0} रिव्यू' },
    rfCountOne: { en: '1 review', hi: '1 रिव्यू' }
  });

  var MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  var CAP = 30;

  function K() { return root.Kit; }
  function F() { return root.NextFleet; }
  function esc(s) { return K().esc(s); }
  function text(v) { return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; }
  /* one spelling for letters that can be typed two ways (a Hindi letter with its dot, as one sign or as two), and for the
     digits of a Hindi keyboard */
  function plain(s) {
    s = String(s).toLowerCase();
    if (/[\u0966-\u096f]/.test(s)) s = s.replace(/[\u0966-\u096f]/g, function (c) { return String(c.charCodeAt(0) - 0x966); });
    return s.normalize ? s.normalize('NFC') : s;
  }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }

  /* ===== what a search finds (tested in node) =============================================================== */

  var months = null;                 // [{ en, hi }], asked of the word table once: W.all() copies the whole of it
  function monthNames() {
    if (months) return months;
    for (var i = 0, all = W.all(), l = []; i < 12; i++) l.push(all['kitMon' + i] || { en: '', hi: '' });
    months = l;
    return l;
  }
  /* a month as people type one, with or without its dot: three letters of it or more in English, two in Hindi */
  function monthOf(w) {
    w = w ? w.replace(/[.,\u0970]+$/, '') : '';
    for (var i = 0, l = monthNames(); i < 12; i++) if ((w.length > 2 && MONTHS[i].indexOf(w) === 0) || (w.length > 1 && plain(l[i].hi).indexOf(w) === 0)) return w;
    return '';
  }
  /* What was typed, as what a text must have: words, and { day, year } for a day. "8 dec", "dec 8" and "8dec" are one day.
     As two words they found the 8 in a bus's number and the 18th and the 28th as well: "8063 8 dec" gave every December
     review of the bus, 42 for the 2 of that day (a review, 22 Dec 2026). Four digits after a month are its year, or the
     number of a bus; anywhere else they are never a year. */
  function words(q) {
    var ws = plain(q === null || q === undefined ? '' : q).replace(/(^|\s)(\d{1,2})([^\s\d]{2,})(?=\s|$)/g, function (all, gap, n, w) { return monthOf(w) ? gap + n + ' ' + w : all; }).split(/\s+/).filter(Boolean);
    var out = [], i = 0, n, m;
    function num(w) { return /^\d{1,2},?$/.test(w || '') ? parseInt(w, 10) + ' ' : ''; }
    while (i < ws.length) {
      n = num(ws[i]);
      m = monthOf(ws[n ? i + 1 : i]);
      if (!m) { out.push(ws[i++]); continue; }
      i += n ? 2 : 1;
      if (!n && (n = num(ws[i]))) i++;
      var y = /^\d{4}$/.test(ws[i] || '') ? ws[i++] : '';
      out.push(n || y ? { day: n + m, year: y } : m);
    }
    return out;
  }
  /* the day in each language and with the month in full, "8 dec", "8 दिस॰", "8 december", and its year as one sign that
     nobody types: with its digits there, "2026" would find every review of the year */
  function yearSign(y) { return String.fromCharCode(0xE000 + Number(y) - 2000); }
  function dayText(ms) {
    var d = new Date(ms), m = d.getMonth(), n = d.getDate() + ' ', l = monthNames();
    if (ms === null || !isFinite(d.getTime())) return '';
    return n + l[m].en + '\n' + n + l[m].hi + '\n' + n + MONTHS[m] + '\n' + yearSign(d.getFullYear());
  }
  function hasDay(hay, w) {
    if (w.year && hay.indexOf(yearSign(w.year)) < 0 && hay.indexOf(w.year) < 0) return false;
    for (var i = hay.indexOf(w.day); i >= 0; i = hay.indexOf(w.day, i + 1)) if (!i || !/\d/.test(hay.charAt(i - 1))) return true;
    return false;
  }
  /* The text of one review. Its parts are on lines of their own, so nothing is found across two of them; the bus number is
     there as written and without its spaces and dashes. `names`: person id -> name. */
  function textOf(review, names) {
    var r = review || {}, reg = text(r.regNo), parts = [reg, reg.replace(/[\s\-]+/g, ''), text(r.comment), dayText(F().reviewDay(r).ms)];
    (Array.isArray(r.crew) ? r.crew : []).forEach(function (c) { if (c && names && names[c.crewId]) parts.push(text(names[c.crewId])); });
    return plain(parts.join('\n'));
  }
  function inText(hay, ws) {
    for (var i = 0; i < ws.length; i++) if (typeof ws[i] === 'string' ? hay.indexOf(ws[i]) < 0 : !hasDay(hay, ws[i])) return false;
    return true;
  }
  /* section 9.1's rule for one review: every word of `q` is in it */
  function match(review, q, names) { return inText(textOf(review, names), words(q)); }
  /* the same for an entry of NextFleet.reviewIndex, whose text is made once and kept with it */
  function found(e, ws, names) {
    if (e.hay === null) e.hay = textOf(e.r, names);
    return inText(e.hay, ws);
  }

  /* The texts of a list of entries, made ahead of the first letter, a few at a time between other work: five thousand at once
     are a tenth of a second of an old PC, and the first letter would wait for them. `still` says whether anybody wants them. */
  function prepare(entries, names, still) {
    var i = 0;
    function some() {
      if (!still()) return;
      for (var end = Math.min(entries.length, i + 150); i < end; i++) if (entries[i].hay === null) entries[i].hay = textOf(entries[i].r, names);
      if (i < entries.length) setTimeout(some, 15);
    }
    setTimeout(some, 200);                                   // the screen first
  }

  /* ===== every review of one person ======================================================================== */

  function answer() { return root.CrewRv && root.CrewRv.state ? root.CrewRv.state() : { state: 'failed', body: null }; }
  function held() { var b = answer().body; return b && Array.isArray(b.reviews) ? b : null; }

  function scoreLine(body, id) {
    var p = root.CrewRv.personOf ? root.CrewRv.personOf(body, id) : null;
    if (!p) return '';
    var some = typeof p.score === 'number' && isFinite(p.score), avg = typeof p.avg === 'number' && isFinite(p.avg);
    return '<p class="k-foot">' + esc(some ? W.t('n4FlRvAverage', [p.counted, avg ? p.avg.toFixed(1) : '\u2014']) : W.t('n4FlRvFew')) + '</p>';
  }

  function personReviewsSpec(args, ctx) {
    var K1 = K(), id = String(args && args.id !== undefined && args.id !== null ? args.id : '');
    function titleNow() {
      var d = (Array.isArray(cacheNow().drivers) ? cacheNow().drivers : []).filter(function (x) { return x && !x._deleted && String(x.id) === id; })[0];
      return d ? W.t('rfTitle', [text(d.name) || id]) : W.t('n4FlReviewsHead');
    }
    if (!ctx.can('crewReviews')) {
      return { name: 'personReviews', title: W.t('n4FlReviewsHead'), detent: 'medium', body: K1.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
    }
    var q = '', limit = CAP, redraw = null, listening = null;
    function again() { if (redraw) K1.afterPress(redraw); }
    function coming() { return ctx.arriving ? ctx.arriving(again) : ''; }

    function region() {
      var body = held();
      if (!body) {
        var st = answer().state;
        if (st === 'offline' || st === 'failed') return K1.empty({ icon: 'cloud-off', title: W.t(st === 'offline' ? 'n4FlRvOffline' : 'n4FlRvFailed') });
        return K1.skeleton(3) + '<p class="k-foot">' + esc(W.t('n4FlRvAsking')) + '</p>';
      }
      var ds = cacheNow().drivers, all = F().reviewsOf(body, ds, id), names = F().reviewIndex(body, ds).names;
      if (!all.length) return K1.empty({ icon: 'star', title: W.t('n4FlNoReviewsOf') });
      var ws = words(q), hits = ws.length ? all.filter(function (e) { return found(e, ws, names); }) : all, wait = coming();
      /* a name typed while the crew are still on their way finds nobody yet: no number, and not "Nothing matches" */
      var unsure = ws.length > 0 && !!wait;
      var out = '<p class="n4-count">' + esc(unsure ? wait : hits.length === 1 ? W.t('rfCountOne') : W.t('rfCount', [root.NextToday.util.group(hits.length)])) + '</p>';
      if (!hits.length) return out + (unsure ? K1.skeleton(3) : '<p class="k-foot">' + esc(W.t('shNothing', [q.replace(/^\s+|\s+$/g, '')])) + '</p>');
      var shown = hits.slice(0, limit);
      out += '<div class="n4-rvs">' + shown.map(function (e) { return F().rvCard(e.r, names, wait, ''); }).join('') + '</div>';
      if (hits.length > shown.length) out += '<button type="button" class="k-btn k-btn-plain n4-more" data-act="rfMore">' + esc(W.t('shMore', [Math.min(CAP, hits.length - shown.length)])) + '</button>';
      return out;
    }
    /* the score line and the search box, once there are reviews to search; the box is made once and never drawn again */
    function topHtml(body) {
      if (!body || !F().reviewsOf(body, cacheNow().drivers, id).length) return '';
      var line = scoreLine(body, id);
      return (line ? line + '<div class="sh-gap"></div>' : '') + K1.search({ id: 'rf-q', placeholder: W.t('rfSearchOne') });
    }
    function quiet() {
      if (listening && root.removeEventListener) root.removeEventListener('online', listening);
      listening = null;
    }

    return {
      name: 'personReviews', title: titleNow(), detent: 'large',
      body: '<div data-control="personreviews-list"><div id="rf-top"></div><div id="rf-out"></div></div>', fresh: again,
      onOpen: function (h) {
        var el = h.el;
        function draw() { K1.renew(el.querySelector('#rf-out'), region()); }
        var typing = F().perFrame(draw);
        function top() {
          var t = el.querySelector('#rf-top');
          if (!t || el.querySelector('#rf-q')) return;
          t.innerHTML = topHtml(held());
          var box = el.querySelector('#rf-q');
          if (!box) return;
          box.value = q;
          box.addEventListener('input', function () { q = box.value; limit = CAP; typing(); });
        }
        redraw = function () { top(); draw(); };
        function ask() {
          var CR = root.CrewRv;
          if (held() || !CR || !CR.get) return;
          Promise.resolve(CR.get(false)).then(again, again);
          again();
        }
        K1.on(el, 'rfMore', function () { limit += CAP; draw(); });
        redraw();
        if (!Array.isArray(cacheNow().drivers)) Promise.resolve(ctx.load(['drivers'])).then(again, again);
        ask();
        quiet();
        if (!held() && root.addEventListener) {
          listening = function () { if (held()) quiet(); else ask(); };
          root.addEventListener('online', listening);
        }
      },
      onClose: quiet
    };
  }

  if (typeof App !== 'undefined') App.defineSheet('personReviews', personReviewsSpec, { crewReviews: { id: 'personreviews-list', where: 'sheet:personReviews' } });

  var api = { match: match, words: words, textOf: textOf, found: found, prepare: prepare, CAP: CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
