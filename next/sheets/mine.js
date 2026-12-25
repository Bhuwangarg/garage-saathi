/* Saathi Next -- a crew member's own pages: their papers on Me, what passengers said, the notes approved for them. Plain
 * script, ES5; global NextMine, the sheets `myReviews` and `myNotes`. Words: prefix mi. No styles of its own (owner.css
 * n4-card, fleet.css n4-rv and n4-star, counter.css ct-meta). Spec: docs/v2/plan/saathi-next-follow-up-ui.md section 3.
 * Test: test_next_mine.js. next/screens/me.js calls html() and wire().
 *
 * THE PAPERS are read from this person's own crew record (crewOf, by the login) and from no other. The reviews and notes
 * are asked of the server, which answers for the token's own record, each time a sheet is opened.
 *
 * ONLY WHAT IS NAMED HERE IS DRAWN of an answer: stars, day, leg, bus and words of a review; the week and three lines of
 * a note. Whatever else an answer carries (its tags, the server's reading of whose fault it was) is not for this page.
 *
 * AN ANSWER IS KEPT in a variable, never in storage, for the person it was asked for. Another person signing in finds
 * nothing (the id is compared), and forget() empties it at sign-out. */
var NextMine = (function (root) {
  'use strict';

  W.register({
    miPapers: { en: 'Your papers', hi: 'आपके कागज़ात' },
    miAbout: { en: 'About you', hi: 'आपके बारे में' },
    miUntil: { en: 'Until {0}', hi: '{0} तक' },
    miRanOut: { en: 'Ran out {0}', hi: '{0} को ख़त्म' },
    miDays: { en: '{0} days left', hi: '{0} दिन बाकी' },
    miDayOne: { en: '1 day left', hi: '1 दिन बाकी' },
    miToday: { en: 'Last day today', hi: 'आज आख़िरी दिन' },
    miReviews: { en: 'What passengers said', hi: 'यात्रियों ने क्या कहा' },
    miNotes: { en: 'Notes for you', hi: 'आपके लिए सलाह' },
    miCount: { en: '{0} in the last {1} days', hi: 'पिछले {1} दिनों में {0}' },
    miNoReviews: { en: 'No reviews in the last {0} days', hi: 'पिछले {0} दिनों में कोई रिव्यू नहीं' },
    miNoWords: { en: 'Stars only, no words', hi: 'सिर्फ़ स्टार, कुछ लिखा नहीं' },
    miNoNotes: { en: 'No notes yet', hi: 'अभी कोई सलाह नहीं' },
    miWeek: { en: 'Week of {0}', hi: '{0} का हफ़्ता' },
    miGood: { en: 'Going well', hi: 'अच्छा चल रहा है' },
    miFix: { en: 'To improve', hi: 'सुधारें' },
    miTip: { en: 'Tip', hi: 'सुझाव' },
    miNoSignal: { en: 'No signal. This shows when there is a signal.', hi: 'सिग्नल नहीं है। सिग्नल आने पर दिखेगा।' },
    miOld: { en: 'No signal. This is from {0}.', hi: 'सिग्नल नहीं है। यह {0} का है।' },
    miFailed: { en: 'Could not load. Try again.', hi: 'नहीं खुला। फिर कोशिश करें।' },
    miNoCrew: { en: 'This login is not linked to your crew record. Ask the office.', hi: 'यह लॉगिन आपके क्रू रिकॉर्ड से नहीं जुड़ा है। ऑफ़िस से कहें।' }
  });

  var DAY = 86400000, SOON = 30, PAGE = 20;
  var PAPERS = [['license', 'crDocLicence'], ['police', 'crDocPolice'], ['medical', 'crDocMedical']];

  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function text(v) { return typeof v === 'string' || typeof v === 'number' ? String(v) : ''; }
  function midnight(ms) { var d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

  /* A date of the record or of an answer as this phone's day: a number of ms (crewDoc, the old app), or a date string,
     where "2026-12-07" is that day here and not Date.parse's midnight in London. */
  function dateMs(v) {
    if (typeof v === 'number') return isFinite(v) && v > 0 ? v : null;
    var s = text(v), m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
    if (/^\d{10,}$/.test(s)) return Number(s);
    var t = Date.parse(s);
    return t === t ? t : null;
  }
  function dayText(v) { var ms = dateMs(v); return ms === null ? '' : K().day(ms); }

  /* ===== Me: the two groups ================================================================================= */

  function paperRow(crew, kind, now) {
    var doc = crew.docs && crew.docs[kind[0]], ms = doc ? dateMs(doc.expiry) : null, o = { title: W.t(kind[1]) };
    if (ms === null) o.right = { html: '<span class="k-muted">' + esc(W.t('shNotRecorded')) + '</span>' };
    else {
      var left = Math.round((midnight(ms) - midnight(now)) / DAY);
      if (left < 0) o.right = { text: W.t('miRanOut', [K().day(ms)]), tone: 'red' };
      else if (left === 0) o.right = { text: W.t('miToday'), tone: 'amber' };
      else if (left <= SOON) o.right = { text: left === 1 ? W.t('miDayOne') : W.t('miDays', [left]), tone: 'amber' };
      else o.right = { text: W.t('miUntil', [K().day(ms)]) };
    }
    return K().row(o);
  }

  /* What Me draws after the week. `crew` is this login's own record or null; `coming` is the word for a first copy still
     on its way, when a missing record only may not have come. */
  function html(ctx, crew, coming) {
    if (!crew) {
      return K().group({ head: W.t('miPapers'), rows: [coming ? K().row({ title: { html: '<span class="k-muted">' + esc(coming) + '</span>' } })
        : K().row({ title: { html: '<span class="k-muted ct-wrap">' + esc(W.t('miNoCrew')) + '</span>' } })] });
    }
    var now = ctx.now();
    return K().group({ head: W.t('miPapers'), rows: PAPERS.map(function (p) { return paperRow(crew, p, now); }) }) +
      K().group({ head: W.t('miAbout'), rows: [
        K().row({ act: 'miOpen', args: 'myReviews', title: W.t('miReviews'), chevron: true }),
        K().row({ act: 'miOpen', args: 'myNotes', title: W.t('miNotes'), chevron: true })
      ] });
  }

  function wire(el, ctxNow) {
    K().on(el, 'miOpen', function (b) { ctxNow().open(String(b.args), undefined, b); });
  }

  /* ===== The answers ========================================================================================= */

  var kept = {};               // path -> { id, at, body }
  var era = 0;                 // forget() ends an era: an answer asked before it is not kept

  function forget() { kept = {}; era++; }
  function keptFor(path, id) { var k = kept[path]; return k && k.id === id ? k : null; }

  /* Resolves 'ok', 'offline' or 'failed', and keeps a good answer. `list` is the name of the list a good body holds. */
  function ask(path, list, ctx) {
    var id = ctx.user && ctx.user.id, mine = era, S = root.Sync;
    if (!S || typeof S.mine !== 'function') return Promise.resolve('failed');
    return Promise.resolve(S.mine(path)).then(function (r) {
      if (r && r.ok && r.body && Array.isArray(r.body[list])) {
        if (mine === era) kept[path] = { id: id, at: ctx.now(), body: r.body };
        return 'ok';
      }
      return r && r.kind === 'offline' ? 'offline' : 'failed';
    }, function () { return 'failed'; });
  }

  /* ===== The sheets ========================================================================================== */

  function quiet(word) { return '<div class="k-group">' + K().row({ title: { html: '<span class="k-muted ct-wrap">' + esc(word) + '</span>' } }) + '</div>'; }
  function retry() { return '<div class="n4-bus-act">' + K().button({ label: W.t('n4TryAgain'), kind: 'secondary', act: 'miRetry' }) + '</div>'; }
  function line(word) { return '<p class="k-foot">' + esc(word) + '</p>'; }

  /* The one state table of both sheets (spec section 3). `draw` is given the kept body. */
  function body(st, k, now, draw) {
    var had = k ? draw(k.body) : '';
    if (st === 'asking') return k ? line(K().ago(k.at, now)) + had : K().skeleton(3);
    if (st === 'offline') return k ? line(W.t('miOld', [K().ago(k.at, now)])) + had + retry() : quiet(W.t('miNoSignal')) + retry();
    if (st === 'failed') return quiet(W.t('miFailed')) + retry() + had;
    return had;
  }

  /* A sheet that asks when it is opened. The spec is made once per opening, so this is where the question goes; onOpen
     runs again wherever the sheet is drawn again (the desk), and asks nothing. */
  function sheet(name, title, path, list, draw, ctx, more) {
    var st = 'asking', h = null, id = ctx.user && ctx.user.id;
    function now() { return body(st, keptFor(path, id), ctx.now(), draw); }
    function paint() { if (h) h.update(now()); }
    function go() {
      st = 'asking'; paint();
      ask(path, list, ctx).then(function (got) { st = got; paint(); });
    }
    go();
    return {
      name: name, title: W.t(title), detent: 'large', body: now(),
      onOpen: function (x) {
        h = x;
        paint();
        K().on(h.el, 'miRetry', function () { if (st !== 'asking') go(); });
        if (more) more(h, paint);
      }
    };
  }

  function starsHtml(n) {
    var s = '', i;
    for (i = 1; i <= 5; i++) s += '<span class="n4-star' + (i <= n ? ' on' : '') + '">' + Icon('star', 16) + '</span>';
    return '<span class="n4-stars" role="img" aria-label="' + esc(W.t('n4FlRvStars', [n])) + '">' + s + '</span>';
  }

  function reviewCard(r) {
    var from = text(r.source), to = text(r.dest), said = text(r.comment);
    var trip = [from && to ? W.t('btLeg', [from, to]) : from || to, text(r.regNo)].filter(function (x) { return !!x; }).join(' · ');
    return '<div class="n4-card n4-rv"><div class="n4-rv-h">' + (typeof r.stars === 'number' ? starsHtml(r.stars) : '<span></span>') +
      '<span class="n4-rv-w">' + esc(dayText(r.date)) + '</span></div>' +
      (trip ? '<div class="n4-rv-w">' + esc(trip) + '</div>' : '') +
      (said ? '<p class="n4-rv-t">\u201c' + esc(said) + '\u201d</p>' : '<p class="n4-rv-t"><span class="k-muted">' + esc(W.t('miNoWords')) + '</span></p>') + '</div>';
  }

  function reviewsSpec(args, ctx) {
    var shown = PAGE;
    return sheet('myReviews', 'miReviews', '/my/reviews', 'reviews', function (b) {
      var all = b.reviews.filter(function (r) { return !!r && typeof r === 'object'; }), days = b.days || 90;
      if (!all.length) return quiet(W.t('miNoReviews', [days]));
      return line(W.t('miCount', [all.length, days])) + '<div class="n4-rvs">' + all.slice(0, shown).map(reviewCard).join('') + '</div>' +
        (all.length > shown ? '<button type="button" class="k-btn k-btn-plain n4-more" data-act="miMore">' + esc(W.t('ctShowMore')) + '</button>' : '');
    }, ctx, function (h, paint) {
      K().on(h.el, 'miMore', function () { shown += PAGE; paint(); });
    });
  }

  function noteCard(n) {
    /* the app's language, else the Hindi the note was written in */
    var said = (W.lang() === 'en' && n.en) || n.hi || n.en || {};
    var lines = [['miGood', said.good], ['miFix', said.fix], ['miTip', said.tip]].filter(function (l) { return !!text(l[1]); });
    return '<div class="n4-card n4-rv"><h3 class="k-section-t">' + esc(W.t('miWeek', [dayText(n.week) || text(n.week)])) + '</h3>' +
      lines.map(function (l) { return '<p class="n4-rv-t"><span class="ct-meta">' + esc(W.t(l[0])) + '</span><br>' + esc(text(l[1])) + '</p>'; }).join('') + '</div>';
  }

  function notesSpec(args, ctx) {
    return sheet('myNotes', 'miNotes', '/my/coaching', 'notes', function (b) {
      var all = b.notes.filter(function (n) { return !!n && typeof n === 'object'; });
      return all.length ? '<div class="n4-rvs">' + all.map(noteCard).join('') + '</div>' : quiet(W.t('miNoNotes'));
    }, ctx);
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('myReviews', reviewsSpec);
    App.defineSheet('myNotes', notesSpec);
  }

  var api = { html: html, wire: wire, forget: forget, reviewsSpec: reviewsSpec, notesSpec: notesSpec };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
