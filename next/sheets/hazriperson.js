/* Saathi Next -- a person's night: "why is this his mark?" (hazriPerson). Plain script, ES5; global NextHazriPerson. What
 * the mark is and what it rests on come from NextHazri (hazri.js), the pieces two sheets share from NextHazriUi; this file
 * reads no hazri record and decides no mark. Spec: docs/v2/plan/crew-hazri-ui.md section 6. Tests:
 * test_next_hazri_person.js (node), test_next_hazri_person_browser.js (Chrome). */
var NextHazriPerson = (function (root) {
  'use strict';

  var WORDS = {
    hzWasOn: { en: 'Was on {0} · {1}', hi: '{0} · {1} पर था' },
    hzRestsGate: { en: 'Rests on the board at the gate check, {0}', hi: 'गेट चेक ({0}) के बोर्ड पर आधारित' },
    hzRestsEnd: { en: 'Rests on the board at {t}', hi: 'सुबह {t} के बोर्ड पर आधारित' },
    hzRestsNow: { en: 'Rests on the board now. It is read again at the gate check or at {t}.', hi: 'अभी के बोर्ड पर आधारित। गेट चेक पर या सुबह {t} बजे फिर पढ़ा जाएगा।' },
    hzRestsMark: { en: 'Rests on {0}\'s mark, {1}', hi: '{0} की लगाई हाज़िरी पर आधारित, {1} बजे' },
    hzRestsNothing: { en: 'Not on a bus on the list', hi: 'सूची की किसी बस पर नहीं' },
    hzPicGate: { en: 'Gate check, {0}', hi: 'गेट चेक, {0}' },
    hzPicBank: { en: 'Crew bank', hi: 'क्रू बैंक' },
    hzPicNoGate: { en: 'No gate check photo', hi: 'गेट चेक की फ़ोटो नहीं' },
    hzPicNoBank: { en: 'No photo in the crew bank', hi: 'क्रू बैंक में फ़ोटो नहीं' },
    hzMarkHead: { en: 'Mark for this night', hi: 'इस रात की हाज़िरी' },
    hzDutySub: { en: 'On a bus on the night\'s list', hi: 'रात की सूची की बस पर' },
    hzOffSub: { en: 'Not on a bus this night', hi: 'इस रात किसी बस पर नहीं' },
    hzLeaveSub: { en: 'Asked for the night off', hi: 'रात का अवकाश मांगा' },
    hzAbsentSub: { en: 'Was on the board and did not come', hi: 'बोर्ड पर था, नहीं आया' },
    hzNow: { en: 'Now', hi: 'अभी' },
    hzWhichBus: { en: 'Which bus?', hi: 'कौन-सी बस?' },
    hzWhichSeat: { en: 'Which seat on {0}?', hi: '{0} पर कौन-सी सीट?' },
    hzUntil: { en: 'Leave until', hi: 'अवकाश कब तक' },
    hzTonightOnly: { en: 'Tonight only', hi: 'सिर्फ़ आज रात' },
    hzThisNightOnly: { en: 'This night only', hi: 'सिर्फ़ इसी रात' },
    hzOtherDate: { en: 'Other date', hi: 'दूसरी तारीख' },
    hzLeaveSaved: { en: '{0}: Leave until {1}', hi: '{0}: {1} तक अवकाश' },
    hzWhyQ: { en: 'Why are you changing it?', hi: 'आप इसे क्यों बदल रहे हैं?' },
    hzWhyPh: { en: 'For example: came at 23:00 on the next bus', hi: 'जैसे: अगली बस से 23:00 बजे आया' },
    hzSaveChange: { en: 'Save the change', hi: 'बदलाव सहेजें' },
    hzPickFirst: { en: 'Pick another mark first.', hi: 'पहले दूसरी हाज़िरी चुनें।' },
    hzWriteWhy: { en: 'Write why first.', hi: 'पहले वजह लिखें।' },
    hzPutSeat: { en: 'Put somebody on his seat', hi: 'उसकी सीट पर किसी और को बिठाएं' },
    hzCall: { en: 'Call {0}', hi: '{0} को कॉल करें' },
    hzNumber: { en: '{0}\'s number: {1}', hi: '{0} का नंबर: {1}' },
    hzHistory: { en: 'Marks for this night', hi: 'इस रात लगी हाज़िरी' },
    hzHistWhy: { en: 'Why: {0}', hi: 'वजह: {0}' },
    hzHistNone: { en: 'No marks made by hand.', hi: 'हाथ से कोई हाज़िरी नहीं लगी।' },
    hzNotOnNight: { en: '{0} was not on the hazri this night.', hi: '{0} इस रात हाज़िरी में नहीं था।' },
    hzLateT: { en: 'Arrived after {0} was closed', hi: '{0} बंद होने के बाद पहुंची' },
    hzLeaveIt: { en: 'Leave it as stored', hi: 'जैसी दर्ज है वैसी रहने दें' },
    hzTakeIt: { en: 'Take it: {0}', hi: 'इसे लें: {0}' },
    adPl_hazriPerson: { en: 'Hazri: a person\'s night', hi: 'हाज़िरी: एक व्यक्ति की रात' }
  };
  W.register(WORDS);

  var MARKS = ['duty', 'off', 'leave', 'absent'];
  var SUB = { duty: 'hzDutySub', off: 'hzOffSub', leave: 'hzLeaveSub', absent: 'hzAbsentSub' };
  var SEAT_WORD = { d1: 'flTSeatD1', d2: 'flTSeatD2', con: 'flTSeatCon' };      // tonight.js's words, read and not registered
  /* a letter in either script: a reason of dots or figures says nothing */
  var LETTER = /[^\s\d!-\/:-@\[-`{-~\u0964\u0965\u0966-\u096F]/;

  function K() { return root.Kit; }
  function H() { return root.NextHazri; }
  function U() { return root.NextHazriUi; }
  function ic(name, size) { return root.Icon(name, size); }
  function tt(id, a) { return W.t(id, a); }
  function esc(s) { return K().esc(s); }
  function offline() { return !!(root.navigator && root.navigator.onLine === false); }
  function cacheNow() { return (typeof S !== 'undefined' && S && S.cache) || {}; }
  function addNights(date, n) { return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function seatWord(seat) { return SEAT_WORD[seat] ? tt(SEAT_WORD[seat]) : ''; }
  function endHour() { var h = H().END_HOUR; return (h < 10 ? '0' : '') + h + ':00'; }
  function muted(icon, text) {
    return K().row({ icon: icon ? { name: icon, tone: 'grey' } : undefined, title: '', sub: { html: '<span class="hz-l sh-wrap">' + esc(text) + '</span>' } });
  }
  function group(rows, head) { return K().group({ head: head, rows: rows }); }
  function held(html, why) {
    return why ? html.replace('<button type="button"', '<button type="button" aria-disabled="true" data-why="' + esc(why) + '"') : html;
  }

  function sheet(args, ctx) {
    var crewId = String(args.crewId), date = args.date || H().nightOf(ctx.now());
    var H0 = null, st = { chosen: null, reason: '', busy: false, saving: false, fading: false, picking: false,
      other: false, otherValue: '', fetching: false, fetched: false, loading: false, failed: false,
      /* take: a late mark of his own being taken, so a reason is asked first; args.take is the night sheet's tap */
      take: args.take || null, asked: false };

    function own() { return ctx.rows('drivers').filter(function (d) { return String(d.id) === crewId; })[0] || null; }

    /* ----- what there is to draw ---------------------------------------------------------------------------- */

    function load() {
      if (st.loading) return;
      st.loading = true;
      Promise.resolve(ctx.load(H().STORES)).then(function () { st.loading = false; draw(); },
        function () { st.loading = false; st.failed = true; draw(); });
    }

    /* { html } when the whole body is one state, else the night and his place in it */
    function model() {
      if (!ctx.can('hazri')) return { html: U().state('noOpen') };
      var night = H().night(cacheNow(), date, ctx.now());
      if (st.failed) return { night: night, html: U().state('loadError', { act: 'hzRetry', what: tt('hzThisNight') }) };
      if (night.state === 'loading') { load(); return { night: night, html: K().skeleton(4) }; }
      if (night.state === 'notHere') {
        if (!offline() && !st.fetched) {
          if (!st.fetching) {
            st.fetching = true;
            Promise.resolve(H().fetchMonth(ctx, H().monthOf(date))).then(fetched, fetched);
          }
          return { night: night, html: K().skeleton(4) };
        }
        return { night: night, html: U().state('notHere', { what: night.name }) };
      }
      if (night.state === 'before') return { night: night, html: U().state('before', { first: night.first }) };
      var p = night.people.filter(function (x) { return String(x.crewId) === crewId; })[0] || null;
      var rec = own();
      if (!rec) return { night: night, html: K().empty({ icon: 'person', title: tt('n4FlLoadError') }) };
      if (!p) return { night: night, html: '<div class="hz-now"><p class="hz-now-s">' + esc(tt('hzNotOnNight', [rec.name || crewId])) + '</p></div>' };
      var reasoned = night.ended || !!night.closed;
      var mine = function (id) { return night.items.filter(function (i) { return i.id === id && String(i.crewId) === crewId; })[0]; };
      return { night: night, p: p, rec: rec, reasoned: reasoned,
        locked: !!night.closed && !ctx.can('hazriClose'),
        wait: night.wait || !!(ctx.arriving && ctx.arriving(draw)),
        /* the one being taken is the card drawn, though another of his waits too */
        item: (st.take && mine(st.take)) || (p.item ? night.items.filter(function (i) { return i.id === p.item; })[0] || null : null) };
    }
    function fetched() { st.fetching = false; st.fetched = true; draw(); }

    /* The seat he still holds tonight while he is not coming: the one seat rule over the crew bank, for a bus on the list. */
    function heldSeat(m) {
      if (!m.night.tonight || m.night.ended || (m.p.mark !== 'absent' && m.p.mark !== 'leave')) return null;
      var seats = H().rules.seatsOf(ctx.rows('drivers')), out = null;
      H().busChoices(cacheNow(), date, ctx.now()).forEach(function (b) {
        var s = seats[b.busId];
        if (s) ['d1', 'd2', 'con'].forEach(function (k) { if (!out && String(s[k]) === crewId) out = { busId: b.busId, reg: b.reg, seat: k }; });
      });
      return out;
    }

    /* a different mark from the one that stands; on duty on another bus or seat is different */
    function changed(m) {
      var c = st.chosen;
      if (!c) return false;
      return !!c.item || c.mark !== m.p.mark || (c.mark === 'duty' && (c.busId !== m.p.busId || c.seat !== m.p.seat));
    }

    /* ----- markup -------------------------------------------------------------------------------------------- */

    function markCard(m) {
      var p = m.p, tone = p.item ? 'settle' : p.mark, lines = [], was, r = p.rests;
      if (p.mark === 'duty' && p.reg) lines.push(p.reg + (p.seat ? ' · ' + seatWord(p.seat) : ''));
      if (p.mark === 'absent' || p.mark === 'leave') {
        was = m.item && m.item.kind === 'seated' ? m.item.facts : heldSeat(m);
        if (was) lines.push(tt('hzWasOn', [was.reg, seatWord(was.seat)]));
      }
      if (p.mark === 'leave' && p.until) lines.push(tt('hzUntilShort', [U().dayShort(p.until)]));
      var rests = r.by === 'gate' ? tt('hzRestsGate', [U().clock(r.at)])
        : r.by === 'end' ? tt('hzRestsEnd', { t: endHour() })
        : r.by === 'now' ? tt('hzRestsNow', { t: endHour() })
        : r.by === 'mark' ? tt('hzRestsMark', [r.who || '', U().clock(r.at)])
        : tt('hzRestsNothing');
      return '<div class="hz-now"><div class="hz-now-m ' + U().toneClass(tone) + '">' + esc(U().markWord(tone)) + '</div>' +
        lines.map(function (l) { return '<div class="hz-now-s">' + esc(l) + '</div>'; }).join('') +
        '<div class="hz-now-r">' + esc(rests) + '</div></div>';
    }

    function lateCards(m) {
      if (!ctx.can('hazriClose')) return '';
      return m.night.late.filter(function (l) { return String(l.crewId) === crewId; }).map(function (l) {
        var why = m.wait ? tt('hzWaitArrive') : '';
        function btn(act, label) { return held('<button type="button" class="hz-a" data-act="' + act + '" data-args="' + esc(l.id) + '">' + esc(label) + '</button>', why); }
        return '<article class="hz-item" data-late="' + esc(l.id) + '"><h4 class="hz-item-t">' + esc(tt('hzLateT', [U().monthName(H().monthOf(date))])) + '</h4>' +
          '<p class="hz-item-w">' + esc(U().markWord(l.mark) + ' · ' + U().madeSub(l)) + '</p>' +
          '<div class="hz-ans">' + btn('hzLateLeave', tt('hzLeaveIt')) + btn('hzLateTake', tt('hzTakeIt', [U().markWord(l.mark)])) + '</div></article>';
      }).join('');
    }

    function picture(src, caption, none) {
      return src ? '<figure class="hz-pic"><img alt="' + esc(caption) + '" src="' + root.Kit.pic(src) + '"><figcaption>' + esc(caption) + '</figcaption></figure>'
        : '<div class="hz-pic"><div class="hz-pic-none">' + esc(none) + '</div></div>';
    }
    /* side by side for a person to look at; nothing is compared */
    function pictures(m) {
      var gate = m.p.gate, face = root.NextFleet ? root.NextFleet.faceOf(m.rec) : '';
      if (!gate && !face) return '';
      return '<div class="hz-pics">' + picture(gate && gate.photo, gate ? tt('hzPicGate', [U().clock(gate.at)]) : '', tt('hzPicNoGate')) +
        picture(face, tt('hzPicBank'), tt('hzPicNoBank')) + '</div>';
    }

    function marks(m) {
      var label = '<p class="hz-lbl">' + esc(tt('hzMarkHead')) + '</p>';
      if (m.locked) return label + group([muted('lock', tt('hzClosedOther', [U().monthName(H().monthOf(date))]))]);
      var on = st.chosen ? st.chosen.mark : m.p.mark, why = m.wait ? tt('hzWaitArrive') : '';
      return label + group(MARKS.map(function (mk) {
        return held(K().row({ act: 'hzMark', args: mk, title: { html: '<span class="' + U().toneClass(mk) + '">' + esc(U().markWord(mk)) + '</span>' },
          sub: { html: '<span class="hz-l sh-wrap">' + esc(tt(SUB[mk])) + '</span>' },
          right: mk === on ? { html: '<span class="hz-cur">' + ic('check', 18) + '<span class="k-vh">' + esc(tt('hzNow')) + '</span></span>' } : '' }), why);
      }));
    }

    function leaveUntil(m) {
      if (m.locked || m.wait || m.reasoned || m.p.mark !== 'leave') return '';
      var nights = [date], i;
      for (i = 1; i <= 6; i++) nights.push(addNights(date, i));
      var until = m.p.until || date, other = st.other || nights.indexOf(until) < 0;
      var items = nights.map(function (d, n) {
        return { id: d, label: n ? U().dayShort(d) : tt(m.night.tonight ? 'hzTonightOnly' : 'hzThisNightOnly') };
      });
      items.push({ id: 'other', label: tt('hzOtherDate') });
      return '<div class="hz-until hz-in"><p class="hz-lbl">' + esc(tt('hzUntil')) + '</p>' + K().chips({ id: 'hzUntil', on: other ? 'other' : until, items: items }) +
        (other ? '<div class="k-group">' + K().field({ id: 'hz-date', type: 'date', label: tt('hzOtherDate'), min: addNights(date, 1), max: addNights(date, H().rules.MAX_AHEAD), stack: true }) + '</div>' : '') +
        '</div>';
    }

    /* the typed words are put in by paint(), so that typing never makes the markup differ and take the box away */
    function reason(m) {
      if (m.locked || !m.reasoned || !changed(m)) return '';
      return '<div class="hz-in"><label class="hz-lbl" for="hz-why">' + esc(tt('hzWhyQ')) + '</label>' +
        '<textarea class="hz-reason" id="hz-why" rows="2" maxlength="' + H().rules.REASON_MAX + '" placeholder="' + esc(tt('hzWhyPh')) + '"></textarea></div>';
    }

    function putSeat(m) {
      if (m.locked || !ctx.can('assignDriver') || !heldSeat(m)) return '';
      return group([K().row({ act: 'hzPutSeat', title: { html: '<span class="fl-tinttext">' + esc(tt('hzPutSeat')) + '</span>' }, chevron: true })]);
    }

    function call(m) {
      var own10 = H().ownNumber(m.rec, ctx.rows('drivers')), n = m.p.name;
      if (!own10.last10) return group([muted('phone', tt('hzNoNumber'))]);
      if (own10.shared.length) return group([muted('phone', tt('hzShared', [own10.shared[0].name]))]);
      if (U().dials(ctx)) return group([K().row({ act: 'hzCall', icon: { name: 'phone', tone: 'grey' }, title: tt('hzCall', [n]) })]);
      return group([K().row({ icon: { name: 'phone', tone: 'grey' }, title: tt('hzNumber', [n, own10.last10.slice(0, 5) + ' ' + own10.last10.slice(5)]) })]);
    }

    function history() {
      var lines = H().history(cacheNow(), crewId, date);
      var rows = lines.map(function (l) {
        var sub = l.stored ? tt('hzAStored', { t: endHour() }) : U().madeSub(l);
        return K().row({ title: { html: '<span class="' + U().toneClass(l.mark) + '">' + esc(U().markWord(l.mark)) + '</span>' },
          sub: { html: '<span class="hz-l sh-wrap">' + esc(sub) + '</span>' + (l.reason ? '<span class="hz-hist-why sh-wrap">' + esc(tt('hzHistWhy', [l.reason])) + '</span>' : '') } });
      });
      if (!lines.some(function (l) { return !l.stored; })) rows.unshift(muted(null, tt('hzHistNone')));
      return group(rows, tt('hzHistory'));
    }

    function body(m) {
      var inner = m.html !== undefined ? m.html
        : markCard(m) + lateCards(m) +
          (m.item ? U().itemCard(m.item, { wait: m.wait, closed: m.locked ? H().monthOf(date) : false, own: H().ownLate(ctx, m.item, 1) }) : '') +
          pictures(m) + marks(m) + leaveUntil(m) + reason(m) + putSeat(m) + call(m) + history();
      var note = ctx.can('hazri') ? U().note(ctx, draw) : '';
      return '<div data-control="hazri-person">' + note + inner + '</div>';
    }

    /* "Save the change": only where the night has ended and this reader may change it */
    function footer(m) {
      if (st.picking || !m.p || m.locked || !m.reasoned) return '';
      var hint = m.wait ? tt('hzWaitArrive') : !changed(m) ? tt('hzPickFirst') : !LETTER.test(st.reason) ? tt('hzWriteWhy') : '';
      var html = K().button({ label: tt(st.saving ? 'shSaving' : 'hzSaveChange'), act: 'hzSave', disabled: st.saving || !!hint, hint: st.saving ? '' : hint });
      return st.saving ? html.replace('aria-disabled="true"', 'aria-disabled="true" data-why="' + esc(tt('shSaving')) + '"') : html;
    }

    function titleOf() {
      var d = ctx.can('hazri') ? own() : null;
      return d && d.name ? String(d.name) : tt('hzTitle');
    }

    /* ----- drawing ------------------------------------------------------------------------------------------- */

    function setFooter(html) {
      var act = H0.el.querySelector('.k-sheet-act');
      if (!html) { if (act && act.parentNode) act.parentNode.removeChild(act); return; }
      if (!act) {
        act = root.document.createElement('div');
        H0.el.appendChild(act);
      } else if (act.__hz === html) return;
      act.className = 'k-sheet-act k-n1' + (H0.pane ? ' dk-d-acts' : '');
      act.innerHTML = html;
      act.__hz = html;
    }

    function paint(html) {
      var box = H0.el.querySelector('.hz-reason');
      var typing = !!box && !!root.document && root.document.activeElement === box;
      var from = typing ? box.selectionStart : 0, to = typing ? box.selectionEnd : 0;
      H0.renew(html);
      box = H0.el.querySelector('.hz-reason');
      if (box && box.value !== st.reason) box.value = st.reason;
      if (box && typing && root.document.activeElement !== box) { box.focus({ preventScroll: true }); box.setSelectionRange(from, to); }
      var date0 = H0.el.querySelector('#hz-date');
      if (date0) {
        date0.setAttribute('data-k-saved', '1');          // written when chosen, so it is nothing to ask about at the close
        if (!date0.value && st.otherValue) date0.value = st.otherValue;
      }
    }

    function draw() {
      /* a list to pick from, or a card on its way out, is not drawn over */
      if (!H0 || st.picking || st.fading) return;
      var m = model();
      var title = H0.el.querySelector('.k-sheet-title');
      if (title && title.textContent !== titleOf()) title.textContent = titleOf();
      var ask = chooseOwn(m);
      paint(body(m));
      setFooter(footer(m));
      var box = ask && H0.el.querySelector('.hz-reason');
      if (box) { box.scrollIntoView({ block: 'center' }); box.focus({ preventScroll: true }); }
    }

    /* His own late mark, to be taken (NextHazri.ownLate): its mark, bus and seat are chosen once, and Save writes the
       take with the reason, as the owner's "Take it" is written. Closed without Save, nothing was written. */
    function chooseOwn(m) {
      if (!st.take || st.asked || !m.item || m.item.id !== st.take || m.locked || m.wait) return false;
      st.asked = true;
      if (!H().ownLate(ctx, m.item, 1)) return false;
      var a = m.item.answers[1];
      st.chosen = { mark: a.mark, busId: a.busId || null, seat: a.seat || null, item: m.item.id };
      return true;
    }

    /* ----- what a tap does ----------------------------------------------------------------------------------- */

    function commit(run, said) {
      st.busy = true;
      return run().then(function () {
        st.busy = false;
        draw();
        K().toast(offline() ? tt('shSavedPhone') : said);
      }, function () {
        st.busy = false;
        draw();
        K().toast(tt('shNotSaved'));
      });
    }
    function said(m, mark) { return tt('hzSettled', [m.p.name, U().markWord(mark)]); }

    /* Which bus, then for a driver which seat, both inside this sheet. done(busId, seat). */
    function pickDuty(m, done) {
      var role = m.p.role, back = tt('kitBackTo', [m.p.name]);
      var buses = H().busChoices(cacheNow(), date, ctx.now());
      function end() { st.picking = false; draw(); }
      function into(title, placeholder, items, pick) {
        root.NextJob.pickInto(H0, { items: items, placeholder: placeholder, backLabel: back, back: end, pick: pick });
        var row = H0.el.querySelector('.fl-backrow');
        if (row) row.insertAdjacentHTML('afterend', '<p class="hz-lbl">' + esc(title) + '</p>');
      }
      st.picking = true;
      setFooter('');
      into(tt('hzWhichBus'), tt('flTListSearch'), buses.map(function (b) { return { id: b.busId, title: b.reg }; }), function (bus) {
        if (role === 'conductor') { end(); done(String(bus.id), 'con'); return; }
        var title = tt('hzWhichSeat', [bus.title]);
        into(title, title, ['d1', 'd2'].map(function (s) { return { id: s, title: seatWord(s) }; }), function (seat) {
          end();
          done(String(bus.id), seat.id);
        });
      });
    }

    function choose(m, mark, item) {
      function take(busId, seat) {
        st.chosen = { mark: mark, busId: busId, seat: seat, item: item };
        draw();
      }
      if (mark === 'duty') pickDuty(m, take); else take(null, null);
    }

    function tapMark(mark) {
      var m = model();
      if (st.busy || !m.p || m.locked || m.wait) return;
      if (m.reasoned) { choose(m, mark); return; }
      function write(busId, seat) {
        commit(function () { return H().write(ctx, { crewId: crewId, date: date, mark: mark, busId: busId, seat: seat }); }, said(m, mark));
      }
      st.other = false;
      st.otherValue = '';
      if (mark === 'duty') pickDuty(m, write);
      /* already marked so by hand: a second entry would say nothing, and a Leave would lose its last night */
      else if (m.p.mark !== mark || m.p.rests.by !== 'mark') write();
    }

    function leaveTo(until) {
      var m = model();
      if (st.busy || !m.p || until === (m.p.until || date)) { draw(); return; }
      commit(function () { return H().writeLeave(ctx, crewId, date, until); },
        until === date ? said(m, 'leave') : tt('hzLeaveSaved', [m.p.name, U().dayShort(until)]));
    }

    function save() {
      var m = model();
      if (st.saving || st.busy || !m.p || m.locked || !changed(m) || !LETTER.test(st.reason)) return;
      var c = st.chosen, words = said(m, c.mark);
      st.saving = true;
      draw();
      H().write(ctx, { crewId: crewId, date: date, mark: c.mark, busId: c.busId, seat: c.seat, reason: st.reason, item: c.item }).then(function () {
        st.saving = false;
        st.chosen = null;
        st.reason = '';
        H0.dirty(false);
        draw();
        K().toast(offline() ? tt('shSavedPhone') : words);
      }, function () {
        st.saving = false;
        draw();
        K().toast(tt('shNotSaved'));
      });
    }

    /* an item's answers and the late card's "Leave it as stored": the card fades, then the sheet says what is so now */
    function fade(card, run, words) {
      st.fading = true;
      U().answerItem(ctx, card, run, words).then(function (ok) {
        if (!ok) { st.fading = false; return; }
        root.setTimeout(function () { st.fading = false; draw(); }, 150);
      });
    }

    function answer(btn) {
      var m = model(), at = btn.args.lastIndexOf(':'), i = Number(btn.args.slice(at + 1)), item = m.item;
      if (st.fading || !item || item.id !== btn.args.slice(0, at)) return;
      var a = item.answers[i];
      if (a.opens) { ctx.open(a.opens, { date: date, busId: item.busId, itemId: item.id }, btn); return; }
      if (H().ownLate(ctx, item, i)) {
        if (!st.busy && !m.locked && !m.wait) { st.take = item.id; st.asked = false; draw(); }
        return;
      }
      /* answered the other way: the take that was waiting for its reason is let go */
      if (st.chosen && st.chosen.item === item.id) { st.take = null; st.chosen = null; st.reason = ''; H0.dirty(false); }
      var word = a.mark ? U().markWord(a.mark) : a.ran ? tt('hzARan') : tt('hzADidNotRun');
      fade(btn.closest('.hz-item'), function () { return H().answer(ctx, item, i); }, tt('hzSettled', [item.title, word]));
    }

    function lateOf(m, id) { return m.night && m.night.late ? m.night.late.filter(function (l) { return l.id === id; })[0] : null; }

    function wire(h) {
      H0 = h;
      var el = h.el, k = K();
      k.on(el, 'hzMark', function (b) { tapMark(b.args); });
      k.on(el, 'hzUntil', function (b) {
        st.other = b.args === 'other';
        if (st.other) draw(); else { st.otherValue = ''; leaveTo(b.args); }
      });
      k.on(el, 'hzSave', save);
      k.on(el, 'hzAns', answer);
      k.on(el, 'hzLateLeave', function (b) {
        var m = model(), l = lateOf(m, b.args);
        if (st.fading || !l || !ctx.can('hazriClose')) return;
        fade(b.closest('.hz-item'), function () { return H().leaveAsStored(ctx, l); }, said(m, l.stored));
      });
      k.on(el, 'hzLateTake', function (b) {
        var m = model(), l = lateOf(m, b.args);
        if (l && m.p && ctx.can('hazriClose')) choose(m, l.mark, l.id);
      });
      k.on(el, 'hzPutSeat', function (b) {
        var m = model(), s = m.p && heldSeat(m);
        if (s) ctx.open('seatPicker', { busId: s.busId, seat: s.seat, why: m.p.mark, page: true, backAs: m.p.name }, b);
      });
      k.on(el, 'hzCall', function () {
        var d = own(), n = d && H().ownNumber(d, ctx.rows('drivers'));
        if (n && n.last10 && !n.shared.length) root.location.href = 'tel:+91' + n.last10;
      });
      k.on(el, 'hzRetry', function () { st.failed = false; draw(); });
      if (!el.__hzPerson) {
        el.__hzPerson = true;
        el.addEventListener('input', function (ev) {
          if (!ev.target || ev.target.id !== 'hz-why') return;
          st.reason = ev.target.value;
          setFooter(footer(model()));
        });
        el.addEventListener('change', function (ev) {
          var t = ev.target;
          if (!t || t.id !== 'hz-date') return;
          /* a year half typed reads as a date long past: only a night that may be asked for is written */
          if (t.value < t.getAttribute('min') || t.value > t.getAttribute('max')) return;
          st.otherValue = t.value;
          leaveTo(t.value);
        });
      }
      draw();
    }

    var first = model();
    return {
      name: 'hazriPerson', title: titleOf(), sub: ctx.can('hazri') ? tt('hzNightOf', [first.night.name]) : '',
      detent: 'large', page: !!args.page, body: body(first), onOpen: wire,
      fresh: function (h) { H0 = h; draw(); },
      onReturn: function (h) { H0 = h; draw(); }              // the desk puts a sheet with a box back as it was
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('hazriPerson', sheet, { hazri: { id: 'hazri-person', where: 'sheet:hazriPerson' } });
  }

  return { WORDS: WORDS, spec: sheet };
}(typeof window !== 'undefined' ? window : globalThis));

if (typeof module !== 'undefined' && module.exports) module.exports = NextHazriPerson;
