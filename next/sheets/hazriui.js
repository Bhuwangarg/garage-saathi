/* Saathi Next -- what two or more of the hazri sheets draw. Plain script, ES5; global NextHazriUi. Words: prefix hz (those
 * that only one sheet says are registered by that sheet). Styles: hazri.css. Spec: docs/v2/plan/crew-hazri-ui.md sections
 * 5.2, 10 and 14, and crew-hazri-frontend-slices.md section 2.2. Tests: test_next_hazri_ui.js (node),
 * test_next_hazri_ui_browser.js (Chrome).
 *
 * It reads no store and decides no mark. An item arrives already worked out, the proposed answer first
 * (NextHazri, hazri.js), and what an answer writes is the host's to do: here it is only drawn, held while the write runs,
 * and said. The seat question is the same: it asks and answers, and the seat picker writes. */
var NextHazriUi = (function (root) {
  'use strict';

  var WORDS = {
    hzTitle: { en: 'Hazri', hi: 'हाज़िरी' },
    hzNightOf: { en: 'Night of {0}', hi: '{0} की रात' },
    hzFirstNight: { en: 'Nights before {0} were not recorded.', hi: '{0} से पहले की रातें दर्ज नहीं हैं।' },
    hzClosedOther: { en: '{0} is closed. Only the owner can change it.', hi: '{0} बंद है। सिर्फ़ मालिक बदल सकते हैं।' },
    hzOffline: { en: 'No signal. This is what this phone holds. Marks you make are sent when there is a signal.', hi: 'सिग्नल नहीं है। यह इस फ़ोन में रखी जानकारी है। आपकी लगाई हाज़िरी सिग्नल मिलने पर भेजी जाएगी।' },
    hzWaitArrive: { en: 'Wait until everything has arrived.', hi: 'सब कुछ आने तक रुकें।' },
    hzNotOnPhone: { en: '{0} is not on this phone.', hi: '{0} इस फ़ोन में नहीं है।' },
    hzBegan: { en: 'The hazri began on the night of {0}.', hi: 'हाज़िरी {0} की रात से शुरू हुई।' },
    hzThisNight: { en: 'this night', hi: 'यह रात' },
    hzToSettle: { en: 'To settle', hi: 'तय करना है' },
    hzNToSettle: { en: '{0} to settle', hi: '{0} तय करने हैं' },
    hzOneToSettle: { en: '1 to settle', hi: '1 तय करना है' },
    hzDuty: { en: 'On duty', hi: 'ड्यूटी पर' },
    hzOff: { en: 'Off', hi: 'खाली' },
    hzLeave: { en: 'Leave', hi: 'अवकाश' },
    hzAbsent: { en: 'Absent', hi: 'ग़ैरहाज़िर' },
    hzAll: { en: 'All', hi: 'सभी' },
    hzSearch: { en: 'Search a name', hi: 'नाम खोजें' },
    hzMonthBefore: { en: 'Month before', hi: 'पिछला महीना' },
    hzMonthAfter: { en: 'Month after', hi: 'अगला महीना' },
    hzThisMonth: { en: 'This is the current month.', hi: 'यह चालू महीना है।' },
    hzOpen: { en: 'Not closed. It may still change.', hi: 'बंद नहीं हुआ। अभी बदल सकता है।' },
    hzClosedBy: { en: 'Closed on {0} by {1}', hi: '{1} ने {0} को बंद किया' },
    hzUntilShort: { en: 'Until {0}', hi: '{0} तक' },
    hzShared: { en: 'This number is also on {0}\'s record. Fix it in the crew bank.', hi: 'यह नंबर {0} के रिकॉर्ड पर भी है। क्रू बैंक में ठीक करें।' },
    hzNoNumber: { en: 'No number in the crew bank.', hi: 'क्रू बैंक में नंबर नहीं है।' },
    hzCounted: { en: 'Counted for now: {0}', hi: 'अभी गिना जा रहा है: {0}' },
    hzCountedNotRun: { en: 'Counted for now: did not run', hi: 'अभी गिना जा रहा है: नहीं चली' },
    hzCountedWillNot: { en: 'Counted for now: will not run', hi: 'अभी गिना जा रहा है: नहीं चलेगी' },
    hzCountedRan: { en: 'Counted for now: ran', hi: 'अभी गिना जा रहा है: चली' },
    hzWSeated: { en: 'Marked {0} by {1} at {2}. On the board at {3}: {4}, {5}.', hi: '{1} ने {2} बजे {0} लगाई। {3} बजे बोर्ड पर: {4}, {5}।' },
    hzWSeatedNow: { en: 'Marked {0} by {1} at {2}. On the board now: {3}, {4}.', hi: '{1} ने {2} बजे {0} लगाई। अभी बोर्ड पर: {3}, {4}।' },
    hzAtGate: { en: '{0}, gate check', hi: '{0}, गेट चेक' },
    hzWTwo: { en: 'On two buses that went through the gate: {0} at {1}, and {2} at {3}.', hi: 'दो बसों पर था जो गेट से निकलीं: {0} {1} बजे, और {2} {3} बजे।' },
    hzWOver: { en: 'Extra {0} on {1}. A bus has seats for 2 drivers and 1 conductor.', hi: '{1} पर अतिरिक्त {0}। बस में 2 ड्राइवर और 1 कंडक्टर की सीट होती है।' },
    hzDriverLc: { en: 'driver', hi: 'ड्राइवर' },
    hzConductorLc: { en: 'conductor', hi: 'कंडक्टर' },
    hzExtraDriver: { en: 'Extra driver', hi: 'अतिरिक्त ड्राइवर' },
    hzExtraConductor: { en: 'Extra conductor', hi: 'अतिरिक्त कंडक्टर' },
    hzWEmpty: { en: 'On the night\'s list. Nobody was on its seats at {t}, and it had no gate check.', hi: 'रात की सूची में थी। सुबह {t} बजे इसकी सीटों पर कोई नहीं था, और गेट चेक नहीं हुआ।' },
    hzWEmptyNow: { en: 'On the night\'s list. Nobody is on its seats now, and it has had no gate check.', hi: 'रात की सूची में है। अभी इसकी सीटों पर कोई नहीं है, और गेट चेक नहीं हुआ।' },
    hzWHeld: { en: 'Held at the gate check at {0}. Nobody let it go.', hi: '{0} बजे गेट चेक पर रोकी गई। किसी ने जाने नहीं दिया।' },
    hzWOffList: { en: 'Let go at the gate at {0}. It is not on the night\'s list.', hi: '{0} बजे गेट से जाने दी गई। यह रात की सूची में नहीं है।' },
    hzWTwoMarks: { en: 'Two different marks for this night.', hi: 'इस रात के लिए दो अलग हाज़िरी लगी हैं।' },
    hzWLate: { en: 'This mark reached the server after the night ended.', hi: 'यह हाज़िरी रात खत्म होने के बाद सर्वर पर पहुंची।' },
    hzOwnLate: { en: 'Your own late mark: give a reason to take it.', hi: 'यह आपकी अपनी लगाई हाज़िरी है: इसे लेने के लिए वजह लिखें।' },
    hzWUnset: { en: 'Nobody set the list for this night. {0} buses had crew on the board.', hi: 'इस रात की सूची किसी ने तय नहीं की। बोर्ड पर {0} बसों में स्टाफ़ था।' },
    hzWUnsetOne: { en: 'Nobody set the list for this night. 1 bus had crew on the board.', hi: 'इस रात की सूची किसी ने तय नहीं की। बोर्ड पर 1 बस में स्टाफ़ था।' },
    hzAOnBus: { en: 'On duty on {0}', hi: '{0} पर ड्यूटी पर' },
    hzAGateAt: { en: '{0} · gate check {1}', hi: '{0} · गेट चेक {1}' },
    hzADidNotRun: { en: 'It did not run', hi: 'नहीं चली' },
    hzAWillNotRun: { en: 'It will not run', hi: 'नहीं चलेगी' },
    hzAChooseWho: { en: 'Choose who was on it', hi: 'चुनें कौन था' },
    hzAWentLater: { en: 'It went later', hi: 'बाद में गई' },
    hzADidNotGo: { en: 'It did not go', hi: 'नहीं गई' },
    hzARan: { en: 'It ran', hi: 'चली' },
    hzAAllRan: { en: 'Yes, all {0} ran', hi: 'हां, सभी {0} चलीं' },
    hzAAllRanOne: { en: 'Yes, it ran', hi: 'हां, चली' },
    hzAChooseRan: { en: 'Choose which ran', hi: 'चुनें कौन-सी चलीं' },
    hzAThey: { en: '{0}: On duty', hi: '{0}: ड्यूटी पर' },
    hzATheyOff: { en: '{0}: Off', hi: '{0}: खाली' },
    hzAndMore: { en: 'and {0} more', hi: 'और {0}' },
    hzAStored: { en: 'Stored at {t}', hi: 'सुबह {t} बजे दर्ज' },
    hzMade: { en: '{0} · {1}', hi: '{0} · {1}' },
    hzMadeReached: { en: '{0} · made {1} · reached {2}', hi: '{0} · {1} बजे लगाई · {2} बजे पहुंची' },
    hzSettled: { en: '{0}: {1}', hi: '{0}: {1}' },
    hzRanTitle: { en: 'Which buses ran?', hi: 'कौन-सी बसें चलीं?' },
    hzTheList: { en: 'the list', hi: 'सूची' },
    hzQ: { en: 'Why is {0} leaving the seat?', hi: '{0} सीट क्यों छोड़ रहा है?' },
    hzQSub: { en: '{0} · {1} · tonight', hi: '{0} · {1} · आज रात' },
    hzQGoes: { en: '{0} goes on the seat.', hi: '{0} को सीट पर बिठाया जाएगा।' },
    hzQAbsent: { en: '{0} did not come', hi: '{0} नहीं आया' },
    hzQAbsentS: { en: 'Marked Absent for tonight', hi: 'आज रात ग़ैरहाज़िर लगेगी' },
    hzQLeave: { en: '{0} is on leave tonight', hi: '{0} आज रात अवकाश पर है' },
    hzQLeaveS: { en: 'Marked Leave for tonight', hi: 'आज रात अवकाश लगेगा' },
    hzQMove: { en: 'Only moving {0}', hi: '{0} को सिर्फ़ हटा रहे हैं' },
    hzQMoveS: { en: 'No mark', hi: 'कोई हाज़िरी नहीं लगेगी' }
  };
  W.register(WORDS);

  /* India is 5 h 30 min ahead all year. The phone's own zone is not asked, so 06:00 is 06:00 on a phone set wrong. */
  var IST = 19800000;
  var MARK_WORD = { duty: 'hzDuty', off: 'hzOff', leave: 'hzLeave', absent: 'hzAbsent', settle: 'hzToSettle' };
  var TONE = { off: 'grey', leave: 'blue', absent: 'red', settle: 'orange' };
  var SEAT_WORD = { d1: 'flTSeatD1', d2: 'flTSeatD2', con: 'flTSeatCon' };      // tonight.js's words, read and not registered
  var BUS_KIND = { unset: 1, empty: 1, held: 1, offList: 1 };

  function K() { return root.Kit; }
  function ic(name, size) { return root.Icon(name, size); }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function locale(lang) { return (lang || W.lang()) === 'hi' ? 'hi-IN' : 'en-IN'; }
  /* the hour a night ends, from the one constant when the rules are loaded (hazri.js, looked up when it is said) */
  function endsAt() { return two((root.NextHazri && root.NextHazri.END_HOUR) || 6) + ':00'; }

  /* ===== Small words and markup ============================================================================ */

  function markWord(mark) { return MARK_WORD[mark] ? tt(MARK_WORD[mark]) : ''; }
  function toneClass(mark) { return 'hz-t-' + mark; }
  /* On duty is black, the app's one primary colour, which the kit has no badge tone for */
  function badge(mark) {
    return mark === 'duty' ? '<span class="k-badge hz-b-duty">' + esc(markWord(mark)) + '</span>' : K().badge(markWord(mark), TONE[mark]);
  }
  function clock(ms) {
    var d = new Date(Number(ms) + IST);
    return isFinite(d.getTime()) ? two(d.getUTCHours()) + ':' + two(d.getUTCMinutes()) : '';
  }
  /* a date of the calendar, held at noon so that no zone moves it to the day beside it */
  function noon(date) { var p = String(date).split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2] || 15), 12); }
  function dayShort(date) { return K().day(noon(date).getTime()); }
  /* A month's name, and the first night's, are the same every time they are asked in the same language, and Chrome 109
     builds a formatter for each one asked: 0.7 ms a call at 6x when warm, 2.5 to 6.4 ms of a night's draw in the CPU
     profiles of 27 Dec (the night asks twice, the month and a person's month as well). Each is made once per language:
     the key is the locale the words are in now, so a change of language is a new name. */
  var named = Object.create(null);
  function once(key, make) { return named[key] !== undefined ? named[key] : (named[key] = make()); }
  function monthName(ym, lang) {
    var loc = locale(lang);
    return once('m|' + loc + '|' + ym, function () { return noon(ym).toLocaleDateString(loc, { month: 'long', year: 'numeric' }); });
  }

  /* A time made well before it reached the server shows both, and the gap is the warning. Where the server replaced the
     phone's time (its clock ran ahead), only the server's is true. */
  function madeSub(line) {
    var made = line.madeAt, got = line.receivedAt;
    if (line.replaced) return tt('hzMade', [line.byName, clock(got || made)]);
    if (!got || Math.floor(got / 60000) === Math.floor(made / 60000)) return tt('hzMade', [line.byName, clock(made)]);
    return tt('hzMadeReached', [line.byName, clock(made), clock(got)]);
  }
  function names(list) {
    var l = list || [], shown = l.slice(0, 3).join(', ');
    return l.length > 3 ? shown + ' ' + tt('hzAndMore', [l.length - 3]) : shown;
  }

  function arrow(o, icon) {
    return '<button type="button" class="hz-arrow" data-act="' + esc(o.act) + '"' +
      (o.args === undefined ? '' : ' data-args="' + esc(typeof o.args === 'string' ? o.args : JSON.stringify(o.args)) + '"' + (typeof o.args === 'string' ? '' : ' data-json="1"')) +
      ' aria-label="' + esc(o.label) + '"' + (o.why ? ' aria-disabled="true" data-why="' + esc(o.why) + '"' : '') + '>' + ic(icon, 18) + '</button>';
  }
  function bar(o) {
    return '<div class="hz-bar">' + arrow(o.before, 'back') + '<h3 class="hz-bn">' + esc(o.title) + '</h3>' + arrow(o.after, 'chevron') + '</div>';
  }
  function stateLine(o) {
    return '<p class="hz-state' + (o.ok ? ' hz-state-ok' : '') + '">' + (o.icon ? ic(o.icon, 14) : '') + esc(o.text) + '</p>';
  }
  function noteLine(icon, text) { return '<p class="hz-note">' + ic(icon, 16) + '<span>' + esc(text) + '</span></p>'; }
  /* with no signal the first copy is not coming either, so that is the one thing said */
  function note(ctx, again) {
    if (offline()) return noteLine('cloud-off', tt('hzOffline'));
    var coming = ctx.arriving ? ctx.arriving(again) : '';
    return coming ? noteLine('clock', coming) : '';
  }

  /* the first night, or month, that the hazri recorded, as the sentence says it */
  function firstName(first) {
    var s = String(first || '');
    if (/^\d{4}-\d\d$/.test(s)) return monthName(s);
    if (/^\d{4}-\d\d-\d\d$/.test(s)) {
      var loc = locale();
      return once('d|' + loc + '|' + s, function () { return noon(s).toLocaleDateString(loc, { day: 'numeric', month: 'long' }); });
    }
    return s;
  }
  function state(kind, o) {
    o = o || {};
    if (kind === 'notHere') return K().empty({ icon: 'cloud-off', title: tt('shOffline'), sub: tt('hzNotOnPhone', [o.what]) });
    if (kind === 'before') return K().empty({ icon: 'calendar', title: tt('shNotRecorded'), sub: tt('hzBegan', [firstName(o.first)]) });
    if (kind === 'noOpen') return K().empty({ icon: 'lock', title: tt('shNoOpen'), sub: tt('shAsk') });
    if (kind === 'loadError') return K().error({ title: tt('shCouldNot', [o.what]), act: o.act });
    throw new Error('NextHazriUi.state: unknown state "' + kind + '"');
  }

  /* ===== An item card ====================================================================================== */

  function seatWord(seat) { return SEAT_WORD[seat] ? tt(SEAT_WORD[seat]) : ''; }

  /* `running`: the night has not ended, so nothing is said of its end */
  function why(item, running) {
    var f = item.facts || {};
    switch (item.kind) {
      case 'unset': return f.n === 1 ? tt('hzWUnsetOne') : tt('hzWUnset', [f.n]);
      case 'seated':
        // a board read at no time yet is the board now (NextHazri: readAt null), never the minute it is drawn
        if (!f.gate && (f.readAt === null || f.readAt === undefined)) return tt('hzWSeatedNow', [markWord(f.mark), f.byName, clock(f.madeAt), f.reg, seatWord(f.seat)]);
        return tt('hzWSeated', [markWord(f.mark), f.byName, clock(f.madeAt), f.gate ? tt('hzAtGate', [clock(f.readAt)]) : clock(f.readAt), f.reg, seatWord(f.seat)]);
      case 'twoGates': return tt('hzWTwo', [f.a.reg, clock(f.a.gateAt), f.b.reg, clock(f.b.gateAt)]);
      case 'overflow': return tt('hzWOver', [tt(f.role === 'conductor' ? 'hzConductorLc' : 'hzDriverLc'), f.reg]);
      case 'empty': return running ? tt('hzWEmptyNow') : tt('hzWEmpty', { t: endsAt() });
      case 'held': return tt('hzWHeld', [clock(f.gateAt)]);
      case 'offList': return tt('hzWOffList', [clock(f.gateAt)]);
      case 'twoMarks': return tt('hzWTwoMarks');
      case 'late': return tt('hzWLate');
    }
    return '';
  }

  /* an answer as [its words, the line under them or ''] */
  function answerWords(item, a, running) {
    var f = item.facts || {}, kind = item.kind;
    if (a.opens) return [tt(a.opens === 'hazriBus' ? 'hzAChooseWho' : 'hzAChooseRan'), ''];
    if (kind === 'unset') return [f.n === 1 ? tt('hzAAllRanOne') : tt('hzAAllRan', [f.n]), ''];
    if (BUS_KIND[kind]) {
      if (kind === 'held') return [tt(a.ran ? 'hzAWentLater' : 'hzADidNotGo'), a.names && a.names.length ? tt(a.ran ? 'hzAThey' : 'hzATheyOff', [names(a.names)]) : ''];
      if (a.ran) return [tt('hzARan'), a.names && a.names.length ? tt('hzAThey', [names(a.names)]) : ''];
      return [tt(running && kind === 'empty' ? 'hzAWillNotRun' : 'hzADidNotRun'), ''];
    }
    if (kind === 'twoMarks') return [markWord(a.mark), madeSub(a)];
    if (kind === 'late') return [markWord(a.mark), a.stored ? tt('hzAStored', { t: endsAt() }) : madeSub(a)];
    if (a.mark !== 'duty') return [markWord(a.mark), ''];
    var sub = kind === 'overflow' ? tt(f.role === 'conductor' ? 'hzExtraConductor' : 'hzExtraDriver') : seatWord(a.seat);
    if (kind === 'twoGates') sub = tt('hzAGateAt', [sub, clock(a.gateAt)]);
    return [tt('hzAOnBus', [a.reg]), sub];
  }

  /* what the proposal counts while nobody has answered */
  function counted(first, running) {
    if (first.mark) return tt('hzCounted', [markWord(first.mark)]);
    if (first.ran === true) return tt('hzCountedRan');
    if (first.ran === false) return tt(running ? 'hzCountedWillNot' : 'hzCountedNotRun');
    return '';
  }

  /* The month a closed card says is closed: given as 'YYYY-MM', or else read from the night in a late mark's id, which is
     the only item a closed month can still hold (Close needs none open). */
  function closedMonth(item, closed) {
    var m = /^\d{4}-\d\d$/.test(String(closed)) ? [0, String(closed)] : /hz-(\d{4}-\d\d)-\d\d/.exec(String(item.id));
    return m ? monthName(m[1]) : tt('hzThisNight');
  }

  function itemCard(item, o) {
    o = o || {};
    var bus = BUS_KIND[item.kind] === 1;
    var title = item.kind === 'unset' ? tt('hzRanTitle') : item.title;
    var lead = bus ? '<span class="k-tile-ic k-t-grey">' + ic('bus', 17) + '</span>' : K().avatar({ id: item.crewId, name: title, size: 34 });
    var held = o.closed ? tt('hzClosedOther', [closedMonth(item, o.closed)]) : o.wait ? tt('hzWaitArrive') : '';
    var running = !!o.running && item.kind === 'empty';
    var now = counted(item.answers[0], running);
    return '<article class="hz-item" data-item="' + esc(item.id) + '">' +
      '<div class="hz-item-h">' + lead + '<h4 class="hz-item-t">' + esc(title) + '</h4></div>' +
      '<p class="hz-item-w">' + esc(why(item, running)) + '</p>' +
      (now ? '<p class="hz-item-now">' + esc(now) + '</p>' : '') +
      (o.own ? '<p class="hz-item-w">' + esc(tt('hzOwnLate')) + '</p>' : '') +
      '<div class="hz-ans">' + item.answers.map(function (a, i) {
        var w = answerWords(item, a, running);
        return '<button type="button" class="hz-a" data-act="hzAns" data-args="' + esc(item.id + ':' + i) + '"' +
          (held ? ' aria-disabled="true" data-why="' + esc(held) + '"' : '') + '>' + esc(w[0]) + (w[1] ? '<small>' + esc(w[1]) + '</small>' : '') + '</button>';
      }).join('') + '</div></article>';
  }

  /* One tap writes. Both answers are held while it does, so the other one cannot be tapped over it. Taking the card away,
     the counts and the focus are the host's. */
  function answerItem(ctx, card, run, said) {
    var btns = Array.prototype.slice.call(card.querySelectorAll('.hz-a'));
    btns.forEach(function (b) { b.setAttribute('aria-disabled', 'true'); });
    return new Promise(function (done) { done(run()); }).then(function () {
      card.classList.add('sh-gone');
      K().toast(offline() ? tt('shSavedPhone') : said);
      return true;
    }, function () {
      btns.forEach(function (b) { b.removeAttribute('aria-disabled'); });
      K().toast(tt('shNotSaved'));
      return false;
    });
  }

  /* ===== The seat picker's question ========================================================================= */

  /* Drawn in the seat picker's own sheet: there are two sheets already, and a question about this one is no third. The
     search box goes with its field, and both come back when the question leaves the page, however it leaves: Back here,
     or the picker drawing its list again after a write that failed. */
  function askWhy(h, o) {
    var q = h.el.querySelector('#fl-sp-q'), body = h.el.querySelector('#fl-sp-body');
    var field = (q.closest && q.closest('.k-search')) || q;
    var was = body.innerHTML;
    function row(args, icon, tone, id, sub) {
      return K().row({ act: 'hzQ', args: args, icon: { name: icon, tone: tone }, title: tt(id, [o.name]), sub: { html: '<span class="hz-l sh-wrap">' + esc(tt(sub)) + '</span>' } });
    }
    field.style.display = 'none';
    body.innerHTML = '<div class="hz-q hz-in">' +
      '<button type="button" class="fl-backrow" data-act="hzQBack">' + ic('back', 14) + '<span>' + esc(tt('kitBackTo', [tt('hzTheList')])) + '</span></button>' +
      '<h3 class="hz-q-t" tabindex="-1">' + esc(tt('hzQ', [o.name])) + '</h3>' +
      '<p class="hz-q-s">' + esc(tt('hzQSub', [o.seatWord, o.reg])) + '</p>' +
      (o.newName ? '<p class="hz-q-s">' + esc(tt('hzQGoes', [o.newName])) + '</p>' : '') +
      '<div class="k-group">' + row('absent', 'close', 'red', 'hzQAbsent', 'hzQAbsentS') + row('leave', 'calendar', 'blue', 'hzQLeave', 'hzQLeaveS') +
      row('move', 'bus', 'grey', 'hzQMove', 'hzQMoveS') + '</div></div>';
    var head = body.querySelector('.hz-q-t');
    if (head) head.focus({ preventScroll: true });

    return new Promise(function (resolve) {
      var settled = false, watch = null;
      var drawn = body.firstChild;
      function answer(v) { if (!settled) { settled = true; resolve(v); } }
      function gone() { if (watch) watch.disconnect(); watch = null; field.style.display = ''; }
      K().on(h.el, 'hzQ', function (b) {
        if (settled) return;
        Array.prototype.slice.call(body.querySelectorAll('[data-act="hzQ"]')).forEach(function (r) { r.setAttribute('aria-disabled', 'true'); });
        answer(b.getAttribute('data-args'));
      });
      K().on(h.el, 'hzQBack', function () {
        if (settled) return;
        gone();
        body.innerHTML = was;
        answer(null);
        q.focus();
      });
      /* a sheet tells nobody that it closed but the one who opened it, so the question watches for its own leaving */
      if (root.MutationObserver && drawn) {
        watch = new root.MutationObserver(function () {
          if (root.document.contains(drawn)) return;
          gone();
          answer(null);
        });
        watch.observe(root.document.documentElement, { childList: true, subtree: true });
      }
    });
  }

  /* A phone dials; the desk and a mouse PC do not (suppliers.js dials, the same rule). */
  function dials(ctx) {
    if (ctx.desk) return false;
    try { return !root.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return true; }
  }

  return {
    WORDS: WORDS, markWord: markWord, toneClass: toneClass, badge: badge, clock: clock, dayShort: dayShort, monthName: monthName,
    madeSub: madeSub, names: names, bar: bar, stateLine: stateLine, note: note, state: state, itemCard: itemCard,
    answerItem: answerItem, askWhy: askWhy, dials: dials
  };
}(typeof window !== 'undefined' ? window : globalThis));

if (typeof module !== 'undefined' && module.exports) module.exports = NextHazriUi;
