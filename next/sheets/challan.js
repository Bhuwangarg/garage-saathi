/* Saathi Next -- a bus's challans, in its own sheet: what the last check found, when, and for the owner "Check now".
 * Plain script, ES5; global NextChallan. Words: prefix cc (n4FlChallans and n4FlChallanLine are fleet.js's). No styles of
 * its own. Spec: docs/v2/plan/saathi-next-follow-up-ui.md section 4. Test: test_next_challan.js. next/screens/fleet.js
 * calls group() and wire().
 *
 * A CHECK SPENDS A PAID CREDIT, so only a tap and then a yes asks, one question per bus at a time, and it says `again`:
 * the time of the result the owner was shown, so the server does not sell the same answer twice.
 *
 * AN OUTAGE IS NOT A RESULT (providerUnavailable): read as one, its empty list says the bus has no challans. Nor is a
 * result that found nothing under an old spelling of the plate (app.js challanSnapshots: that lookup may have matched
 * no vehicle at all).
 *
 * WHAT IS KEPT HERE, per registration, only until the page is closed: that a check is running (closing the sheet does
 * not stop it, and it must not be asked twice), the answer until the pull has brought the stored copy, and the sentence
 * of a check that did not go through. */
var NextChallan = (function (root) {
  'use strict';

  W.register({
    ccNone: { en: 'No open challans', hi: 'कोई चालान बाकी नहीं' },
    ccUnknown: { en: 'Not known yet', hi: 'अभी पता नहीं' },
    ccNever: { en: 'Never checked', hi: 'कभी जाँच नहीं हुई' },
    ccWhen: { en: 'Checked {0}', hi: '{0} जाँच हुई' },
    ccDownThen: { en: 'The service did not answer {0}', hi: '{0} सर्विस से जवाब नहीं आया' },
    ccCheck: { en: 'Check now', hi: 'अभी जाँचें' },
    ccCost: { en: 'Uses 1 paid credit', hi: '1 पेड क्रेडिट लगेगा' },
    ccCostLeft: { en: 'Uses 1 paid credit, {0} left', hi: '1 पेड क्रेडिट लगेगा, {0} बाकी' },
    ccAsk: { en: 'Check {0} now?', hi: '{0} की अभी जाँच करें?' },
    ccYes: { en: 'Check, 1 credit', hi: 'जाँचें, 1 क्रेडिट' },
    ccAskBody: { en: 'This costs 1 paid credit. {0}.', hi: 'इसमें 1 पेड क्रेडिट लगेगा। {0}।' },
    ccAskAgain: { en: 'This bus was checked {0}. Checking again costs 1 more credit.', hi: 'इस बस की जाँच {0} हो चुकी है। फिर जाँचने पर 1 और क्रेडिट लगेगा।' },
    ccRunning: { en: 'Checking. It can take a minute.', hi: 'जाँच हो रही है। एक मिनट लग सकता है।' },
    ccDone: { en: 'Checked', hi: 'जाँच हो गई' },
    ccHeld: { en: 'Already checked {0}. No credit was used.', hi: '{0} जाँच हो चुकी थी। क्रेडिट नहीं लगा।' },
    ccNoCredits: { en: 'No credits left. Nothing was checked.', hi: 'क्रेडिट ख़त्म हैं। जाँच नहीं हुई।' },
    ccNoSignal: { en: 'Checking needs a signal', hi: 'जाँच के लिए सिग्नल चाहिए' },
    ccDown: { en: 'The challan service is not working now. Try later.', hi: 'चालान सर्विस अभी काम नहीं कर रही। बाद में कोशिश करें।' },
    ccSetup: { en: 'Not set up on the server', hi: 'सर्वर पर चालू नहीं है' },
    ccNotYou: { en: 'Only the owner can check', hi: 'सिर्फ़ मालिक जाँच सकते हैं' },
    ccNoAnswer: { en: 'No answer. Press again in a minute. A check that went through is not paid twice.', hi: 'जवाब नहीं आया। एक मिनट बाद फिर दबाएं। हो चुकी जाँच का क्रेडिट दोबारा नहीं लगेगा।' }
  });

  var DAY = 86400000;

  var running = {};            // plate -> true while the server is asked
  var asking = false;          // the question is up
  var answers = {};            // plate -> the answer of a check made here, until the pull brings it
  var notes = {};              // plate -> { word, seen }: why it did not go through, while the same result stands above

  function K() { return root.Kit; }
  function esc(s) { return K().esc(s); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function wrap(s) { return { html: '<span class="ct-wrap">' + esc(s) + '</span>' }; }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }

  /* sync_server.py norm_reg(): the official plate pads the district to two digits and the number to four, and that is
     the key a result is stored under, while the fleet list dropped the zero on some buses. */
  function plate(s) {
    var n = String(s === null || s === undefined ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    return m ? m[1] + ('0' + m[2]).slice(-2) + m[3] + ('000' + m[4]).slice(-4) : n;
  }

  function when(r) { return num(r.fetchedAt) ? r.fetchedAt : (num(r.updatedAt) ? r.updatedAt : 0); }
  function every(rows) { return (rows || []).concat(Object.keys(answers).map(function (k) { return answers[k]; })).filter(function (r) { return !!r && !r._deleted && !!r.rc; }); }

  /* is `r` the result to go by for this plate, and not `was` ? */
  function better(r, was, rc) {
    var own = r.rc === rc;
    if (r.providerUnavailable || (!own && !(r.total > 0 || r.pendingCount > 0))) return false;
    return !was || (own && was.rc !== rc) || (own === (was.rc === rc) && when(r) > when(was));
  }
  /* { result, outage }: the newest result of this plate, and when there is none, the newest outage kept for it. */
  function newest(rows, rc) {
    var out = { result: null, outage: null };
    every(rows).forEach(function (r) {
      if (plate(r.rc) !== rc) return;
      if (r.providerUnavailable) { if (!out.outage || when(r) > when(out.outage)) out.outage = r; }
      else if (better(r, out.result, rc)) out.result = r;
    });
    return out;
  }
  /* The one result to go by of every bus, for a list of them (Money, the Inbox). One under an old spelling of the plate
     stays in the store when a check under the official one has come: a second row for the bus, with challans that are paid. */
  function current(rows) {
    var best = Object.create(null);
    every(rows).forEach(function (r) { var rc = plate(r.rc); if (better(r, best[rc], rc)) best[rc] = r; });
    return Object.keys(best).map(function (rc) { return best[rc]; });
  }

  /* what the newest answer about any bus said was left */
  function creditsLeft(rows) {
    var best = null;
    every(rows).forEach(function (r) { if (num(r.creditsLeft) && (!best || when(r) > when(best))) best = r; });
    return best ? best.creditsLeft : null;
  }

  function util() { return root.NextToday.util; }
  function rowsNow() {
    var c = util().cacheNow().challans;
    return Array.isArray(c) ? c : null;
  }

  function group(ctx, bus) {
    if (!ctx.can('challans')) return '';
    var T = util(), rows = rowsNow(), rc = plate(bus.regNo), now = ctx.now();
    function head(list) { return K().group({ head: W.t('n4FlChallans'), rows: list }); }
    if (rows === null || (ctx.arriving && ctx.arriving())) {
      if (rows === null) T.ensureLoaded(ctx, ['challans']);
      return head([K().row({ title: { html: '<span class="k-muted">' + esc(W.t('kitLoading')) + '</span>' } })]);
    }
    var found = newest(rows, rc), r = found.result, title = W.t('ccUnknown');
    if (r && r.pendingCount > 0) title = W.t('n4FlChallanLine', [r.pendingCount, num(r.pendingFine) ? T.rupees(r.pendingFine) : '—']);
    else if (r && r.pendingCount === 0) title = W.t('ccNone');
    var sub = r ? W.t('ccWhen', [K().ago(when(r), now)]) : (found.outage ? W.t('ccDownThen', [K().ago(when(found.outage), now)]) : W.t('ccNever'));
    var list = [K().row({ title: title, sub: wrap(sub) })];

    if (ctx.can('checkChallans') && rc) {
      var note = notes[rc], shown = r ? String(when(r)) : '';
      if (note && note.seen !== shown) { delete notes[rc]; note = null; }       // a newer result has come since
      var left = creditsLeft(rows);
      var o = { title: W.t('ccCheck'), icon: { name: 'search', tone: 'blue' }, control: 'bus-challan-check' };
      if (running[rc]) o.sub = wrap(W.t('ccRunning'));
      else {
        o.act = 'ccCheck';
        o.args = shown;
        o.sub = wrap(offline() ? W.t('ccNoSignal') : note ? W.t(note.word) : left === null ? W.t('ccCost') : W.t('ccCostLeft', [left]));
      }
      list.push(K().row(o));
    }
    return head(list);
  }

  /* The sentence for an answer that brought no result (spec section 4, the state table). */
  function why(res) {
    if (res.kind === 'offline') return 'ccNoSignal';
    if (res.status === 402) return 'ccNoCredits';
    if (res.status === 501) return 'ccSetup';
    if (res.status === 403) return 'ccNotYou';
    if (res.kind === 'server' && !res.status) return 'ccNoAnswer';
    return 'ccDown';
  }

  /* `shown` is the time of the result on the screen at the tap, '' when there was none. */
  function check(ctx, bus, shown) {
    var rc = plate(bus.regNo), reg = String(bus.regNo || bus.id);
    if (asking || running[rc]) return Promise.resolve();
    if (offline()) { ctx.redraw(); return Promise.resolve(); }
    var at = shown ? Number(shown) : null, now = ctx.now();
    var body = at !== null && now - at < DAY ? W.t('ccAskAgain', [K().ago(at, now)]) : W.t('ccAskBody', [at === null ? W.t('ccNever') : W.t('ccWhen', [K().ago(at, now)])]);
    asking = true;
    return K().dialog({ title: W.t('ccAsk', [reg]), body: body, ok: W.t('ccYes') }).then(function (yes) {
      asking = false;
      if (!yes) return null;
      running[rc] = true;
      delete notes[rc];
      ctx.redraw();
      return root.Sync.challanCheck(String(bus.regNo), shown || undefined).then(function (res) { return res; }, function () { return { ok: false, kind: 'server', status: 0 }; }).then(function (res) {
        delete running[rc];
        var b = res.ok ? res.body : null;
        if (b && !b.providerUnavailable && b.rc) {
          answers[rc] = b;
          K().toast(b.held ? W.t('ccHeld', [K().ago(when(b), ctx.now())]) : W.t('ccDone'));
          if (root.Sync.kick) root.Sync.kick();
        } else notes[rc] = { word: why(res), seen: shown };
        ctx.redraw();
      });
    });
  }

  function wire(h, ctx, bus) {
    K().on(h.el, 'ccCheck', function (b) { check(ctx, bus, b.args || ''); });
  }

  function reset() { running = {}; answers = {}; notes = {}; asking = false; }

  var api = { group: group, wire: wire, check: check, plate: plate, newest: newest, current: current, _reset: reset };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
