/* Saathi Next -- the crew hazri: which night it is, what each person is proposed as, the night and month models, and
 * every read and write of a hazri record. Plain script, ES5; global NextHazri. No words, styles or sheets here.
 * Spec: docs/v2/plan/crew-hazri-{ux,ui,contract}.md. Tests: test_next_hazri_model.js.
 *
 * NO OTHER FILE IN next/ READS A HAZRI RECORD, A GATE CHECK OR A SEAT TO DECIDE A MARK. The sheets are handed models,
 * and `rules` below is the only place a mark is worked out: it is hazri_rules.py again, held to it by
 * hazri_vectors.json, so a rule changes in the vectors first and then in both. A later one (a bus away on a round
 * trip, contract Q11) is a clause in rules.propose and nowhere else.
 *
 * The readers take `cache` (store name to rows, as S.cache is) and `now`, and read no clock of their own. */
var NextHazri = (function (root) {
  'use strict';

  var END_HOUR = 6, INBOX_HOUR = 9, MAX_AHEAD = 60, REASON_MAX = 200, OVER_MAX = 50;
  var STORES = ['hazri', 'drivers', 'nightlist', 'gatechecks', 'buses', 'users'];
  /* The nights the server sends (contract §11). An ended night older than this with no stored record is one the phone
     was never given; a newer one is still being stored. */
  var HISTORY_DAYS = 70;
  var DAY = 86400000, IST = 19800000;
  var NIGHT_UTC = END_HOUR * 3600000 - IST;
  var SEATED = ['d1', 'd2', 'con'];
  var KIND = { offlist: 'offList', two: 'twoGates', over: 'overflow', marks: 'twoMarks' };

  function arr(v) { return Array.isArray(v) ? v : []; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function live(r) { return !!r && !r._deleted; }
  function active(d) { return d.status !== 'left' && d.status !== 'archived'; }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function nul(v) { return v === undefined ? null : v; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }
  function byStr(a, b) { return cmp(String(a), String(b)); }
  function byId(a, b) { return byStr(a.id, b.id); }
  // Object.keys gives strings, and the default order of strings is byStr's: the same order, without a call per comparison
  function keys(o) { return Object.keys(o).sort(); }
  function mapById(rows) { var o = Object.create(null); arr(rows).forEach(function (r) { if (r && r.id != null) o[r.id] = r; }); return o; }

  /* ===== the rules: hazri_rules.py, the same JSON in and out ================================================ */

  function iso(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function nightOf(ms) { return iso(Math.floor((ms - NIGHT_UTC) / DAY) * DAY); }
  function nightStart(date) { return Date.parse(date + 'T00:00:00Z') + NIGHT_UTC; }
  function addNights(date, n) { return iso(Date.parse(date + 'T00:00:00Z') + n * DAY); }
  // the night after: asked for each night of Leave in a month, and the same answer every time
  var dayAfter = Object.create(null);
  function nextNight(date) { return dayAfter[date] !== undefined ? dayAfter[date] : (dayAfter[date] = addNights(date, 1)); }

  /* v2/seats.js with ids for records (contract §6 rule 2). Its own copy, because the server has its own and the
     vectors run all three. */
  function seatsOf(crew) {
    var on = Object.create(null), out = {};
    arr(crew).forEach(function (d) {
      if (!live(d) || !active(d) || d.busId === null || d.busId === undefined || d.busId === '') return;
      var k = String(d.busId);
      (on[k] || (on[k] = [])).push(d);
    });
    keys(on).forEach(function (bus) {
      var s = { d1: null, d2: null, con: null, over: [] }, loose = [];
      on[bus].slice().sort(byId).forEach(function (d) {
        if (d.crewRole === 'conductor') { if (s.con === null) s.con = d.id; else s.over.push(d.id); return; }
        var n = d.driverSlot;
        if (n === 1 && s.d1 === null) s.d1 = d.id;
        else if (n === 2 && s.d2 === null) s.d2 = d.id;
        else loose.push(d.id);
      });
      loose.forEach(function (who) {
        if (s.d1 === null) s.d1 = who; else if (s.d2 === null) s.d2 = who; else s.over.push(who);
      });
      out[bus] = s;
    });
    return out;
  }

  function loginsOf(users) {
    var o = Object.create(null);
    arr(users).forEach(function (u) { if (live(u)) o[u.id] = u.role; });
    return o;
  }
  /* Contract §6 rule 1. A login id that names no login takes nobody off. */
  function inRoster(d, logins) {
    if (!live(d) || !active(d)) return false;
    var r = d.crewRole;
    if (r !== undefined && r !== null && r !== '' && r !== 'driver' && r !== 'conductor') return false;
    var login = d.userId ? logins[d.userId] : undefined;
    return login === undefined || login === null || login === 'driver' || login === 'conductor';
  }

  function byMade(a, b) {
    return (num(b.madeAt) - num(a.madeAt)) || (num(b.receivedAt) - num(a.receivedAt)) || byStr(b.id, a.id);
  }
  /* One person's current marks for one night, latest made first (§6.1). Empty when he has no hand mark. */
  function heads(entries) {
    var over = Object.create(null);
    entries.forEach(function (e) { arr(e.over).forEach(function (id) { over[id] = true; }); });
    return entries.filter(function (e) {
      return e.mark !== null && e.mark !== undefined && e.mark !== 'clear' && !over[e.id];
    }).sort(byMade);
  }
  function says(e) { return String(e.mark) + '|' + (e.mark === 'duty' ? String(nul(e.busId)) : ''); }
  function effect(crewId, mark, bus, seat) {
    var o = { crewId: crewId, mark: mark };
    if (mark === 'duty') { o.busId = nul(bus); o.seat = nul(seat); }
    return o;
  }
  function effectOf(crewId, e) { return effect(crewId, e.mark, e.busId, e.seat); }
  function twoHeads(crewId, top) {
    var other = null, i;
    for (i = 1; i < top.length; i++) if (says(top[i]) !== says(top[0])) { other = top[i]; break; }
    return [{ effects: [effectOf(crewId, top[0])] }, { effects: [effectOf(crewId, other)] }];
  }
  function differ(top) { return top.some(function (x) { return says(x) !== says(top[0]); }); }
  function count(people) {
    var c = { duty: 0, off: 0, leave: 0, absent: 0 }, ks = Object.keys(people), i, m;
    for (i = 0; i < ks.length; i++) {
      m = people[ks[i]].mark;
      if (m === 'duty' || m === 'off' || m === 'leave' || m === 'absent') c[m]++;
    }
    return c;
  }

  // sync_server.norm_reg: bus items are ordered by it on both sides
  function normReg(s) {
    var n = String(s || '').toUpperCase().replace(/[ -]/g, '');
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    if (!m) return n;
    return m[1] + ('0' + m[2]).slice(-2) + m[3] + ('000' + m[4]).slice(-4);
  }
  function boardOf(s) {
    s = s || {};
    return { d1: nul(s.d1), d2: nul(s.d2), con: nul(s.con), over: arr(s.over).slice() };
  }
  function seatedOn(board) {
    var out = [];
    SEATED.forEach(function (seat) { if (board[seat] !== null) out.push([seat, board[seat]]); });
    return out;
  }
  function when(k) { return num(k.boardAt) || num(k.startedAt); }
  function byWhen(a, b) { return (when(a) - when(b)) || byStr(a.id, b.id); }
  function letGoStatus(k) { return k.status === 'released' || k.status === 'approved'; }
  function heldStatus(k) { return k.status === 'held' || k.status === 'awaiting'; }
  // best first: a gate reading beats the end board, and a later gate reading an earlier one
  function byPlace(a, b) {
    return (b.gate - a.gate) || (b.at - a.at) || byStr(b.check, a.check) || byStr(b.bus, a.bus) || cmp(b.seat, a.seat);
  }

  function propose(inp) {
    var night = inp.night, ended = !!inp.ended, at = inp.at;
    var crew = arr(inp.crew), logins = inp.logins || {};
    var onRoster = [], rosterSet = Object.create(null);
    crew.forEach(function (d) {
      if (d && inRoster(d, has(logins, d.userId) ? logins : {})) { onRoster.push(d.id); rosterSet[d.id] = true; }
    });
    onRoster.sort(byStr);
    var regs = Object.create(null);
    arr(inp.buses).forEach(function (b) { if (live(b)) regs[b.id] = normReg(b.regNo); });
    var busIds = keys(regs);
    var seats = seatsOf(crew), end = Object.create(null);
    busIds.forEach(function (b) { end[b] = boardOf(seats[b]); });

    // Once a night has ended, only what had reached the server by its end is read. `afterClose` is inert.
    var byPerson = Object.create(null);
    arr(inp.entries).slice().sort(byId).forEach(function (e) {
      if ((e.night === undefined ? night : e.night) !== night || e._deleted || e.afterClose) return;
      if (e.crewId === null || e.crewId === undefined) return;
      if (ended && !(num(e.receivedAt) < at)) return;
      (byPerson[e.crewId] || (byPerson[e.crewId] = [])).push(e);
    });

    var checks = Object.create(null);
    arr(inp.checks).slice().sort(byId).forEach(function (k) {
      if (live(k) && regs[k.busId] !== undefined) (checks[k.busId] || (checks[k.busId] = [])).push(k);
    });

    var gate = Object.create(null), letGo = Object.create(null), held = Object.create(null);
    var counted = Object.create(null);
    busIds.forEach(function (b) {
      var mine = (checks[b] || []).slice().sort(byWhen);
      var released = mine.filter(letGoStatus), stuck = mine.filter(heldStatus);
      if (released.length) letGo[b] = true;
      else if (stuck.length) held[b] = stuck[stuck.length - 1].id;
      // a check from before this build has no stamped board: the bus was let go, and the end board is read
      gate[b] = released.filter(function (k) { return !!k.board; });
      counted[b] = gate[b].length ? boardOf(gate[b][gate[b].length - 1].board) : end[b];
    });
    function lastGate(b) { return gate[b][gate[b].length - 1]; }

    var listSet = live(inp.list), listed = Object.create(null), offList = Object.create(null);
    if (listSet) {
      var ticks = inp.list.buses || {};
      Object.keys(ticks).forEach(function (b) {
        var t = ticks[b];
        if (regs[b] !== undefined && t && t.running === true && (!ended || (num(t.at) && t.at < at))) listed[b] = true;
      });
      busIds.forEach(function (b) { if (letGo[b] && !listed[b]) offList[b] = true; });
    } else {
      busIds.forEach(function (b) { if (seatedOn(end[b]).length || letGo[b]) listed[b] = true; });
    }

    function refReading(b, ref) {
      ref.counted = gate[b].length ? 'gate' : 'end';
      if (gate[b].length) ref.checkId = lastGate(b).id;
      return ref;
    }
    function crewOn(board) { return seatedOn(board).filter(function (p) { return rosterSet[p[1]]; }); }
    function onDuty(b, same) { return { effects: same.map(function (p) { return effect(p[1], 'duty', b, p[0]); }) }; }
    function off(same) { return { effects: same.map(function (p) { return effect(p[1], 'off'); }) }; }

    var unset = [], busItems = [], covered = Object.create(null);
    // an empty proposed list asks nothing: no answer could move anybody (contract §6.2, review the-flow-5)
    if (!listSet && ended && keys(listed).length) {
      unset.push({ id: 'unset', kind: 'unset', ref: { buses: keys(listed) }, answers: [{ effects: [] }, { choose: 'buses' }] });
    }
    if (listSet) {
      busIds.slice().sort(function (a, b) { return cmp(regs[a], regs[b]) || byStr(a, b); }).forEach(function (b) {
        var kind = null, ref = {}, answers, same;
        if (offList[b]) {
          same = crewOn(counted[b]);
          kind = 'offlist';
          // with no stamped reading the server names the last let-go check by id, not by time
          ref = { checkId: (gate[b].length ? lastGate(b) : checks[b].filter(letGoStatus).pop()).id };
          answers = [onDuty(b, same), off(same)];
        } else if (listed[b] && held[b] !== undefined) {
          same = crewOn(end[b]);
          kind = 'held';
          ref = { checkId: held[b] };
          answers = [onDuty(b, same), off(same)];
        } else if (listed[b] && !letGo[b] && !seatedOn(end[b]).length) {
          kind = 'empty';
          answers = [{ effects: [] }, { choose: 'bus' }];
        }
        if (!kind) return;
        busItems.push({ id: kind + ':' + b, kind: kind, busId: b, ref: ref, answers: answers });
        if (kind !== 'empty') covered[b] = kind + ':' + b;
      });
    }

    // every (bus, seat) a person has in a counted reading, on the list or on an off-list bus the gate let go
    var places = Object.create(null), overflow = Object.create(null);
    busIds.forEach(function (b) {
      if (!listed[b] && !(offList[b] && gate[b].length)) return;
      var k = gate[b].length ? lastGate(b) : null;
      seatedOn(counted[b]).forEach(function (p) {
        (places[p[1]] || (places[p[1]] = [])).push({ gate: k ? 1 : 0, at: k ? when(k) : 0, check: k ? String(k.id) : '', bus: b, seat: p[0] });
      });
      if (listed[b]) counted[b].over.forEach(function (who) { if (overflow[who] === undefined) overflow[who] = b; });
    });

    var people = {}, personItems = [];
    onRoster.forEach(function (c) {
      var top = heads(byPerson[c] || []);
      var atSeat = (places[c] || []).slice().sort(byPlace);
      function add(kind, ref, answers) {
        personItems.push({ id: kind + ':' + c, kind: kind, crewId: c, ref: ref, answers: answers });
        return kind + ':' + c;
      }
      function person(mark, rests, bus, seat, entry, item) {
        var p = { mark: mark, rests: rests };
        if (mark === 'duty') { p.busId = nul(bus); p.seat = nul(seat); }
        if (entry) p.entryId = entry;
        if (item) p.item = item;
        people[c] = p;
      }
      var i, pl, item;
      if (top.length) {
        var e = top[0], mark = e.mark;
        var listedSeat = atSeat.filter(function (x) { return listed[x.bus]; });
        if (differ(top)) {
          item = add('marks', { entries: top.map(function (x) { return x.id; }) }, twoHeads(c, top));
          person(mark, 'mark', e.busId, e.seat, e.id, item);
        } else if (mark === 'duty') {
          // the bus he was answered onto if he sat there, else wherever he did sit, else the entry's word
          pl = atSeat[0] || null;
          for (i = 0; i < atSeat.length; i++) if (atSeat[i].bus === e.busId) { pl = atSeat[i]; break; }
          person(mark, 'mark', pl ? pl.bus : e.busId, pl ? pl.seat : e.seat, e.id);
        } else if ((mark === 'absent' || mark === 'leave') && listedSeat.length) {
          var b = listedSeat[0].bus, seat = listedSeat[0].seat;
          item = add('seated', refReading(b, { entryId: e.id, busId: b, seat: seat }),
            [{ effects: [effect(c, mark)] }, { effects: [effect(c, 'duty', b, seat)] }]);
          person(mark, 'mark', null, null, e.id, item);
        } else {
          person(mark, 'mark', null, null, e.id);
        }
      } else if (atSeat.length) {
        var gates = atSeat.filter(function (x) { return x.gate; });
        item = covered[atSeat[0].bus];
        if (gates.length > 1) {
          item = add('two', { checks: [gates[0].check, gates[1].check] },
            [{ effects: [effect(c, 'duty', gates[0].bus, gates[0].seat)] },
              { effects: [effect(c, 'duty', gates[1].bus, gates[1].seat)] }]);
        }
        pl = atSeat[0];
        person('duty', pl.gate ? 'gate' : 'end', pl.bus, pl.seat, null, item);
      } else if (overflow[c] !== undefined) {
        var ob = overflow[c];
        item = add('over', refReading(ob, { busId: ob }),
          [{ effects: [effect(c, 'off')] }, { effects: [effect(c, 'duty', ob, 'extra')] }]);
        person('off', 'none', null, null, null, item);
      } else {
        person('off', 'none');
      }
    });

    var buses = {};
    busIds.forEach(function (b) {
      if (!listed[b] && !checks[b] && !seatedOn(end[b]).length) return;
      buses[b] = {
        reg: regs[b],
        onList: listSet ? !!listed[b] : null,
        end: end[b],
        checks: (checks[b] || []).slice().sort(byWhen).map(function (k) {
          return { id: k.id, status: nul(k.status), at: when(k), board: k.board ? boardOf(k.board) : null };
        }),
        counted: gate[b].length ? 'gate' : 'end',
        checkId: gate[b].length ? lastGate(b).id : null
      };
    });
    var listIds = keys(listed);
    var emptySeat = busIds.filter(function (b) {
      var ran = letGo[b] || (listed[b] && seatedOn(counted[b]).length);
      return ran && (!counted[b].d1 || !counted[b].con);
    }).length;
    var start = nightStart(night);
    return {
      night: night, rules: 1, at: start, endAt: start + DAY,
      listSet: listSet, list: listIds,
      people: people, buses: buses, items: unset.concat(busItems, personItems),
      counts: count(people),
      busCounts: { noGate: listIds.filter(function (b) { return !letGo[b]; }).length, emptySeat: emptySeat }
    };
  }

  /* The stored night with what came later laid over it (§7). `month` and `now` are in the signature both sides share;
     no rule reads them (an entry carries its own `late` and `afterClose`). */
  function settle(stored, entries, month, now) {
    var night = stored.night;
    var mine = arr(entries).filter(function (e) { return (e.night === undefined ? night : e.night) === night && !e._deleted; });
    mine.sort(function (a, b) { return (num(a.receivedAt) - num(b.receivedAt)) || byStr(a.id, b.id); });
    var read = Object.create(null);
    arr(stored.entries).forEach(function (id) { read[id] = true; });
    var post = mine.filter(function (e) { return !read[e.id]; });
    /* Each person's hand marks from after, in post's order, gathered once: a month settles 164 people a night for 31
       nights, and nearly all of them have none. A crew id is a string; any other never matched a person's key. */
    var hand = Object.create(null);
    post.forEach(function (e) {
      if (typeof e.crewId !== 'string' || e.late || e.afterClose || e.mark === null || e.mark === undefined || !(e.reason || e.item)) return;
      (hand[e.crewId] || (hand[e.crewId] = [])).push(e);
    });

    // counted as each is settled: count(people) again would walk all 164 a second time
    var was = stored.people || {}, people = {}, derived = [], counts = { duty: 0, off: 0, leave: 0, absent: 0 };
    function tally(m) { if (m === 'duty' || m === 'off' || m === 'leave' || m === 'absent') counts[m]++; }
    keys(was).forEach(function (c) {
      var after = hand[c], top = after ? heads(after) : null;
      if (!top || !top.length) {
        var w0 = was[c], p0 = {};
        if (has(w0, 'mark')) p0.mark = w0.mark;
        if (has(w0, 'busId')) p0.busId = w0.busId;
        if (has(w0, 'seat')) p0.seat = w0.seat;
        if (has(w0, 'rests')) p0.rests = w0.rests;
        if (has(w0, 'entryId')) p0.entryId = w0.entryId;
        people[c] = p0;
        tally(p0.mark);
        return;
      }
      var e = top[0], p = { mark: e.mark, rests: 'mark', entryId: e.id };
      if (e.mark === 'duty') { p.busId = nul(e.busId); p.seat = nul(e.seat); }
      people[c] = p;
      tally(p.mark);
      if (differ(top)) {
        derived.push({ id: 'marks:' + c + ':' + e.id, kind: 'marks', crewId: c,
          ref: { entries: top.map(function (x) { return x.id; }) }, answers: twoHeads(c, top), derived: true });
      }
    });

    var late = [];
    post.forEach(function (e) {
      var c = e.crewId;
      if (!(e.late || e.afterClose) || e.mark === null || e.mark === undefined || !has(people, c)) return;
      if (says(e) === says(people[c])) return;
      var item = { id: 'late:' + e.id, kind: 'late', crewId: c, ref: { entryId: e.id },
        answers: [{ effects: [effectOf(c, people[c])] }, { effects: [effectOf(c, e)] }], derived: true };
      if (e.afterClose) item.ref.afterClose = item.afterClose = true;
      late.push(item);
    });

    var named = Object.create(null);
    mine.forEach(function (e) { if (e.item && !e.afterClose && named[e.item] === undefined) named[e.item] = e.id; });
    var items = arr(stored.items).concat(derived, late).map(function (i) {
      var o = {};
      Object.keys(i).forEach(function (k) { o[k] = i[k]; });
      o.settled = named[i.id] === undefined ? null : named[i.id];
      return o;
    });
    return {
      people: people, items: items,
      open: items.filter(function (i) { return i.settled === null && !i.afterClose; }).length,
      afterClose: items.filter(function (i) { return i.afterClose && i.settled === null; }).map(function (i) { return i.ref.entryId; }),
      counts: counts
    };
  }

  /* The send window (§11): a hazri id is judged by the night in it. */
  function kept(id, now, days) {
    var night = nightOf(now - days * DAY), s = String(id);
    return s.indexOf('hm-') === 0 ? s.slice(3, 10) >= night.slice(0, 7) : s.slice(3, 13) >= night;
  }

  var rules = {
    NIGHT_END_HOUR: END_HOUR, INBOX_HOUR: INBOX_HOUR, MAX_AHEAD: MAX_AHEAD, REASON_MAX: REASON_MAX, OVER_MAX: OVER_MAX,
    nightOf: nightOf, nightStart: nightStart, seatsOf: seatsOf, propose: propose, settle: settle, kept: kept
  };

  /* ===== what the phone holds =============================================================================== */

  /* Older months asked of the server, in memory only: a stored one would be pruned again and never pushed. */
  var held = { user: null, months: Object.create(null), first: null, gen: 0 };
  /* Who made a mark on this phone, until the server's copy says so itself: `byName` is the server's stamp. */
  var madeHere = Object.create(null);
  var memo = null;

  function byName(e) { return e.byName || madeHere[e.id] || ''; }

  /* The hazri rows by kind and night. Built once per rows array: a year of stored nights is read on every draw. */
  function hazriIndex(rows) {
    if (memo && memo.rows === rows && memo.n === arr(rows).length && memo.gen === held.gen) return memo;
    var x = { rows: rows, n: arr(rows).length, gen: held.gen, hn: Object.create(null), hz: Object.create(null),
      hm: Object.create(null), byId: Object.create(null), firstHn: null, firstHz: null };
    function take(r) {
      if (!live(r) || r.id == null) return;
      var id = String(r.id), kind = id.slice(0, 3);
      if (kind === 'hm-') { x.hm[r.month || id.slice(3)] = r; return; }
      var date = r.night || id.slice(3, 13);
      if (kind === 'hn-') {
        x.hn[date] = r;
        if (!x.firstHn || date < x.firstHn) x.firstHn = date;
      } else if (kind === 'hz-' && !x.byId[id]) {
        x.byId[id] = r;
        (x.hz[date] || (x.hz[date] = [])).push(r);
        if (!x.firstHz || date < x.firstHz) x.firstHz = date;
      }
    }
    arr(rows).forEach(take);
    Object.keys(held.months).forEach(function (ym) { held.months[ym].forEach(take); });
    memo = x;
    return x;
  }

  /* What the readers work out from the stores, kept while none of it can have changed: each night as the models read it
     and each proposal, filled in as they are asked for. A month draw, the person's month opened from it, the Inbox and a
     night stepped back to read the same nights again; a year of them is settled once per change, not once per draw.

     It is the same rows when every store is the same array of the same length (an array is replaced when its store is
     read again, v2/cache.js load(); a mark made here is pushed onto it, intoRows), the same months held, the same night
     tonight, and the same rule functions. Nothing else in a night's model can change: the rules read no clock (`at`
     only once a night has ended, and then it is the night's end), so `now` counts only as which night tonight is.
     And the records of that night are as they were: see `stamp`. */
  var shared = null;
  function sharedFor(c, x, tonight) {
    var s = shared, i;
    if (s && s.x === x && s.tonight === tonight && s.propose === api.propose && s.rulesPropose === api.rules.propose &&
        s.settle === api.rules.settle) {
      for (i = 0; i < STORES.length; i++) if (s.stores[i] !== c[STORES[i]] || s.lengths[i] !== arr(c[STORES[i]]).length) break;
      if (i === STORES.length) return s;
    }
    s = { x: x, tonight: tonight, propose: api.propose, rulesPropose: api.rules.propose, settle: api.rules.settle,
      stores: STORES.map(function (n) { return c[n]; }), lengths: STORES.map(function (n) { return arr(c[n]).length; }),
      drivers: mapById(c.drivers), buses: mapById(c.buses), nights: Object.create(null), proposals: Object.create(null),
      months: Object.create(null) };
    shared = s;
    return s;
  }

  function world(cache, now) {
    var c = cache || {}, x = hazriIndex(c.hazri), tonight = nightOf(now), s = sharedFor(c, x, tonight);
    var w = { cache: c, now: now, x: x, tonight: tonight, s: s,
      loading: !STORES.every(function (n) { return Array.isArray(c[n]); }),
      drivers: s.drivers, buses: s.buses };
    /* The first night. The server says it with a fetched month. Failing that it is the earliest night held, but only
       where that is clearly inside what the server sends: a phone's oldest night is otherwise just its oldest. */
    var x = w.x, seen = w.tonight;
    if (x.firstHn && x.firstHn < seen) seen = x.firstHn;
    if (x.firstHz && x.firstHz < seen) seen = x.firstHz;
    w.known = !!held.first || !x.firstHn || x.firstHn > nightOf(now - (HISTORY_DAYS - 1) * DAY);
    w.first = held.first || seen;
    return w;
  }

  function endOf(date) { return nightStart(date) + DAY; }
  function notHere(w, date) {
    return !w.x.hn[date] && date < w.tonight && !held.months[date.slice(0, 7)] && !kept('hn-' + date, w.now, HISTORY_DAYS);
  }

  function checksFor(cache, date) {
    return arr(cache.gatechecks).filter(function (k) {
      return live(k) && (k.night || (num(k.startedAt) ? nightOf(k.startedAt) : '')) === date;
    });
  }
  function listFor(cache, date) {
    var rec = null;
    arr(cache.nightlist).forEach(function (r) { if (live(r) && String(r.date) === date) rec = r; });
    return rec;
  }

  /* THE proposal for one night: the contract's §6 input out of the cache, and the rules over it. */
  function proposeNight(cache, date, now) {
    var c = cache || {}, ended = now >= endOf(date);
    return api.rules.propose({
      night: date, ended: ended, at: ended ? endOf(date) : now,
      crew: arr(c.drivers), logins: loginsOf(c.users), buses: arr(c.buses),
      list: listFor(c, date), checks: checksFor(c, date), entries: (hazriIndex(c.hazri).hz[date] || []).slice()
    });
  }

  /* A night's own records, each with its own values and the length of each list among them, to tell whether one was
     changed where it stands rather than replaced (the month's browser check C5 takes the items out of a stored night in
     the page's rows). One level deep. A record of a whole store (a driver, a bus) is not stamped: it is replaced, never
     changed where it stands (v2/cache.js sig()), and the array it is in is compared above. */
  var END = {};
  function stamp(recs) {
    var out = [], i, k, r, v;
    for (i = 0; i < recs.length; i++) {
      r = recs[i];
      out.push(r);
      if (!r || typeof r !== 'object') continue;
      for (k in r) {
        if (!has(r, k)) continue;
        v = r[k];
        out.push(k, v, Array.isArray(v) ? v.length : -1);
      }
      out.push(END);
    }
    return out;
  }
  function unchanged(was, recs) {
    var now = stamp(recs), i;
    if (now.length !== was.length) return false;
    for (i = 0; i < now.length; i++) if (now[i] !== was[i]) return false;
    return true;
  }
  /* what one night is read from: the stored night, its month's close and its entries; or, until it is stored, its
     entries, its list and its gate checks */
  function recordsOf(w, date) {
    var hn = w.x.hn[date] || null, entries = w.x.hz[date] || [];
    if (hn) return [hn, w.x.hm[date.slice(0, 7)] || null].concat(entries);
    return [listFor(w.cache, date)].concat(entries, checksFor(w.cache, date));
  }

  /* One night as the models read it: the stored night with what came after, or until that arrives the proposal. With
     `only`, the same for one person, so a person's month does not work out everybody's. */
  function nightData(w, date, only) {
    var whole = only === undefined, had = whole ? w.s.nights[date] : undefined;
    if (had !== undefined && unchanged(had.stamp, recordsOf(w, date))) return had;
    var hn = w.x.hn[date] || null, ended = !!hn || w.now >= endOf(date);
    var all = w.x.hz[date] || [];
    var src = hn || proposalOf(w, date);
    var people = src.people || {}, items = arr(src.items), entries = all;
    if (only !== undefined) {
      var sp = has(people, only) ? people[only] : null, p1 = {};
      if (sp) p1[only] = sp;
      people = p1;
      items = items.filter(function (i) { return i.crewId === only || (sp && sp.item === i.id); });
      entries = all.filter(function (e) { return e.crewId === only || (sp && sp.item && e.item === sp.item); });
    }
    /* A night not yet stored is settled as if it had been stored with everything held: nothing is "after", and an item
       somebody has answered is settled by the same rule as on an ended one. */
    var stored = { night: date, entries: hn ? hn.entries : all.map(function (e) { return e.id; }), people: people, items: items };
    var res = api.rules.settle(stored, entries, w.x.hm[date.slice(0, 7)] || null, w.now);
    var open = arr(res.items).filter(function (i) { return i.settled === null && !i.afterClose; });
    var openIds = Object.create(null), mineOpen = Object.create(null);
    open.forEach(function (i) { openIds[i.id] = true; if (i.crewId) mineOpen[i.crewId] = i.id; });
    var data = { date: date, hn: hn, src: src, res: res, ended: ended, endsAt: endOf(date), open: open, openIds: openIds, mineOpen: mineOpen,
      entries: all };
    if (whole) { data.stamp = stamp(recordsOf(w, date)); w.s.nights[date] = data; }
    return data;
  }
  function proposalOf(w, date) {
    var had = w.s.proposals[date];
    if (had !== undefined && unchanged(had.stamp, recordsOf(w, date))) return had.p;
    var p = api.propose(w.cache, date, w.now);
    w.s.proposals[date] = { p: p, stamp: stamp(recordsOf(w, date)) };
    return p;
  }
  /* The open item each person's mark on that night waits on: worked out the first time it is asked, and kept with the
     night, so a month drawn again reads it and does not work it out again. */
  function itemOf(data, c) { return data.open.length ? waitsOf(data)[c] || null : null; }
  function waitsOf(data) {
    var m = data.waits;
    if (m) return m;
    m = data.waits = Object.create(null);
    who(data).forEach(function (k) {
      var from = data.src.people && data.src.people[k];
      var id = data.mineOpen[k] || (from && from.item && data.openIds[from.item] ? from.item : null);
      if (id) m[k] = id;
    });
    return m;
  }
  // the people of a night's model, kept with it for the same reason
  function who(data) { return data.who || (data.who = Object.keys(data.res.people)); }

  /* ===== the night ========================================================================================== */

  function locale() { return root.W && root.W.lang() === 'hi' ? 'hi-IN' : 'en-IN'; }
  /* A name is the same every time it is asked in the same language, and the browser is slow to give one (1 to 2 ms a
     month model on Chrome 109 at 6x, the profile of 27 Dec): each is worked out once. */
  var dateNames = Object.create(null);
  function once(key, make) { return dateNames[key] !== undefined ? dateNames[key] : (dateNames[key] = make()); }
  // Tonight's dateLine, word for word
  function nightName(date) {
    var loc = locale();
    return once('n|' + loc + '|' + date, function () {
      var d = new Date(date + 'T12:00:00Z');
      try {
        return d.toLocaleDateString(loc, { weekday: 'long', timeZone: 'UTC' }) + ', ' + d.getUTCDate() + ' ' + d.toLocaleDateString(loc, { month: 'long', timeZone: 'UTC' });
      } catch (e) { return date; }
    });
  }
  function monthName(ym) {
    var loc = locale();
    return once('m|' + loc + '|' + ym, function () {
      try { return new Date(ym + '-15T12:00:00Z').toLocaleDateString(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' }); } catch (e) { return ym; }
    });
  }

  function roleOf(d) { return d && d.crewRole === 'conductor' ? 'conductor' : 'driver'; }
  function nameOf(w, c) { var d = w.drivers[c]; return d && d.name ? String(d.name) : ''; }
  function regOf(w, data, busId) {
    if (!busId) return '';
    var b = w.buses[busId];
    if (b && b.regNo) return b.regNo;
    var s = data && data.src.buses && data.src.buses[busId];
    return (s && s.reg) || '';
  }
  function byNameThenId(a, b) { return cmp(a.name.toLowerCase(), b.name.toLowerCase()) || byStr(a.crewId, b.crewId); }
  function seatName(seat) { return SEATED.indexOf(seat) >= 0 ? seat : null; }
  function replaced(e) { return typeof e.receivedAt === 'number' && e.madeAt === e.receivedAt; }

  function checkAt(data, busId, checkId) {
    var b = data.src.buses && data.src.buses[busId], found = null;
    arr(b && b.checks).forEach(function (k) { if (k.id === checkId) found = k.at; });
    return found;
  }
  function busOfCheck(data, checkId) {
    var out = null;
    Object.keys(data.src.buses || {}).forEach(function (b) {
      arr(data.src.buses[b].checks).forEach(function (k) { if (k.id === checkId) out = b; });
    });
    return out;
  }

  /* The gate check to look at beside a person on a bus: the counted one, or else the last there was. */
  function gatePhoto(w, data, busId) {
    var b = busId && data.src.buses && data.src.buses[busId];
    if (!b || !arr(b.checks).length) return null;
    var k = b.checks[b.checks.length - 1];
    b.checks.forEach(function (x) { if (x.id === b.checkId) k = x; });
    var photo = null;
    arr(w.cache.gatechecks).forEach(function (g) { if (g && g.id === k.id) photo = g.selfie || null; });
    return { at: k.at, photo: photo };
  }

  function answerOf(w, data, a) {
    var e = a.effects && a.effects[0];
    if (!e) return {};
    var o = { mark: e.mark };
    if (e.mark === 'duty') { o.busId = e.busId; o.reg = regOf(w, data, e.busId); o.seat = e.seat; }
    return o;
  }
  function madeBy(o, e) {
    o.byName = byName(e);
    o.madeAt = e.madeAt;
    o.receivedAt = nul(e.receivedAt);
    o.replaced = replaced(e);
    return o;
  }

  /* One item of the rules as the card and `answer` take it (ui §5.2). `_night` and `_answers` are what answering
     writes; no screen reads them. */
  function itemModel(w, data, it) {
    var ref = it.ref || {}, c = it.crewId || null, busId = it.busId || ref.busId || null;
    var out = { id: it.id, kind: KIND[it.kind] || it.kind, crewId: c, busId: busId, title: '', facts: {}, answers: [], _night: data.date, _answers: it.answers };
    out.title = c ? nameOf(w, c) : busId ? regOf(w, data, busId) : '';
    var a = it.answers.map(function (x) { return answerOf(w, data, x); });
    var reg = regOf(w, data, busId);
    function names(x) { return arr(x.effects).map(function (e) { return nameOf(w, e.crewId); }); }
    function entry(id) { return w.x.byId[id] || {}; }

    if (it.kind === 'unset') {
      out.facts = { n: arr(ref.buses).length };
      a = [{ ran: true }, { opens: 'hazriRan' }];
    } else if (it.kind === 'seated') {
      /* readAt: when the board he is seated on was read, at the gate check or at the night's end. On a night still
         running with neither it is read now, which is no time (null; "board now", as the rows and his night say it). It
         was the clock of the call, so the night said another minute each minute, and whatever drew it again after one had
         turned (Back from the seat picker, a pull landing) made the whole body anew: the cursor went to the page, and
         test_next_hazri_paths_browser.js C6 was red whenever a minute turned inside it (CI on 2f7fa3d, 27 Dec). */
      var e = entry(ref.entryId);
      out.facts = { mark: e.mark, byName: byName(e), madeAt: e.madeAt, reg: reg, seat: ref.seat, gate: ref.counted === 'gate',
        readAt: ref.counted === 'gate' ? checkAt(data, busId, ref.checkId) : data.ended ? data.endsAt : null };
    } else if (it.kind === 'two') {
      var later = busOfCheck(data, ref.checks[0]), earlier = busOfCheck(data, ref.checks[1]);
      a[0].gateAt = checkAt(data, later, ref.checks[0]);
      a[1].gateAt = checkAt(data, earlier, ref.checks[1]);
      out.facts = { a: { reg: a[1].reg, seat: a[1].seat, gateAt: a[1].gateAt }, b: { reg: a[0].reg, seat: a[0].seat, gateAt: a[0].gateAt } };
    } else if (it.kind === 'over') {
      out.facts = { role: roleOf(w.drivers[c]), reg: reg };
    } else if (it.kind === 'empty') {
      out.facts = { reg: reg };
      a = [{ ran: false }, { opens: 'hazriBus' }];
    } else if (it.kind === 'held' || it.kind === 'offlist') {
      out.facts = { reg: reg, gateAt: checkAt(data, busId, ref.checkId) };
      a = [{ ran: true, names: names(it.answers[0]) }, { ran: false }];
      if (it.kind === 'held') a[1].names = names(it.answers[1]);
    } else if (it.kind === 'marks') {
      // answer 0 is the latest head; answer 1 the first after it that says something else
      var top = arr(ref.entries).map(entry);
      var other = top.filter(function (x) { return says(x) !== says(top[0]); })[0] || {};
      madeBy(a[0], top[0] || {});
      madeBy(a[1], other);
    } else if (it.kind === 'late') {
      a[0].stored = true;
      var lateOne = entry(ref.entryId);
      madeBy(a[1], lateOne);
      out.by = lateOne.by || null;          // the login the server stamped on it (ownLate)
    }
    out.answers = a;
    return out;
  }

  function lateOf(w, data) {
    return arr(data.res.items).filter(function (i) { return i.afterClose && i.settled === null; }).map(function (i) {
      var e = w.x.byId[i.ref.entryId] || {};
      return madeBy({ id: i.id, crewId: i.crewId, name: nameOf(w, i.crewId), date: data.date, mark: e.mark,
        stored: data.res.people[i.crewId].mark }, e);
    });
  }

  /* His latest consecutive night of hand Leave from `date`, or null when it is that night only. */
  function leaveUntil(w, crewId, date) {
    var last = date, next = date, i;
    for (i = 1; i <= MAX_AHEAD; i++) {
      next = nextNight(next);
      var top = handHeads(w.x, crewId, next);
      if (!top.length || top[0].mark !== 'leave') break;
      last = next;
    }
    return last === date ? null : last;
  }

  function mine(x, crewId, date) {
    return (x.hz[date] || []).filter(function (e) { return e.crewId === crewId && !e.afterClose; });
  }
  function handHeads(x, crewId, date) { return x.hz[date] ? heads(mine(x, crewId, date)) : []; }

  function unsentIds() {
    var S = root.Sync, ids = null, o = Object.create(null);
    try { ids = S && typeof S.pendingIds === 'function' ? S.pendingIds('hazri') : null; } catch (e) { ids = null; }
    arr(ids).forEach(function (id) { o[id] = true; });
    return o;
  }

  function personOf(w, data, c, waiting) {
    var p = data.res.people[c], d = w.drivers[c] || null;
    var duty = p.mark === 'duty', busId = duty ? nul(p.busId) : null;
    var by = p.rests === 'none' ? 'nothing' : p.rests === 'end' && !data.ended ? 'now' : p.rests;
    var e = p.entryId ? w.x.byId[p.entryId] : null, at = null;
    if (by === 'gate') {
      var bus = data.src.buses && data.src.buses[busId];
      at = bus ? checkAt(data, busId, bus.checkId) : null;
    } else if (by === 'end') at = data.endsAt;
    else if (by === 'now') at = w.now;
    else if (by === 'mark' && e) at = e.madeAt;
    return {
      crewId: c, name: nameOf(w, c), role: roleOf(d), rec: d, mark: p.mark, busId: busId, reg: regOf(w, data, busId),
      seat: duty ? seatName(p.seat) : null,
      rests: { by: by, at: at, who: by === 'mark' && e ? byName(e) : null },
      until: p.mark === 'leave' ? leaveUntil(w, c, data.date) : null,
      item: itemOf(data, c) || null,
      unsent: data.entries.some(function (x) { return x.crewId === c && waiting[x.id]; }),
      gate: gatePhoto(w, data, busId)
    };
  }

  function closedOf(w, ym) {
    var m = w.x.hm[ym];
    return m ? { byName: m.closedByName || '', at: m.closedAt } : null;
  }

  function night(cache, date, now) {
    var w = world(cache, now), ended = !!w.x.hn[date] || now >= endOf(date);
    var out = {
      date: date, name: nightName(date), state: 'ok', first: w.first, tonight: date === w.tonight, ended: ended, endsAt: endOf(date),
      stored: !!w.x.hn[date], wait: ended && !w.x.hn[date], closed: closedOf(w, date.slice(0, 7)), list: 'unset',
      items: [], people: [], counts: { all: 0, duty: 0, leave: 0, absent: 0, off: 0 }, buses: { noGate: 0, emptySeat: 0 }, late: []
    };
    if (w.loading) out.state = 'loading';
    else if (w.known && date < w.first && !w.x.hn[date]) out.state = 'before';
    else if (notHere(w, date)) out.state = 'notHere';
    if (out.state !== 'ok') { out.wait = false; return out; }

    var data = nightData(w, date), waiting = unsentIds();
    out.list = !data.src.listSet ? 'unset' : arr(data.src.list).length ? 'set' : 'none';
    out.people = keys(data.res.people).map(function (c) { return personOf(w, data, c, waiting); }).sort(byNameThenId);
    out.people.forEach(function (p) { out.counts.all++; out.counts[p.mark]++; });
    out.buses = { noGate: data.src.busCounts.noGate, emptySeat: data.src.busCounts.emptySeat };
    out.items = data.open.map(function (i) { return itemModel(w, data, i); }).sort(function (a, b) {
      var ra = a.kind === 'unset' ? 0 : a.crewId ? 1 : 2, rb = b.kind === 'unset' ? 0 : b.crewId ? 1 : 2;
      return (ra - rb) || cmp(a.title.toLowerCase(), b.title.toLowerCase()) || byStr(a.id, b.id);
    });
    out.late = lateOf(w, data);
    return out;
  }

  /* The nights with an item open: every stored one held, the last week's still being stored, and tonight. */
  function open(cache, now) {
    var w = world(cache, now), out = { total: 0, nights: [] };
    if (w.loading) return out;
    var dates = Object.create(null), i, d;
    Object.keys(w.x.hn).forEach(function (k) { if (k < w.tonight) dates[k] = true; });
    for (i = 1; i <= 7; i++) {
      d = addNights(w.tonight, -i);
      if (d >= w.first) dates[d] = true;
    }
    dates[w.tonight] = true;
    keys(dates).forEach(function (date) {
      var data = nightData(w, date), n = data.res.open;
      if (!n) return;
      out.total += n;
      out.nights.push({ date: date, n: n, ended: data.ended, endedAt: data.endsAt });
    });
    return out;
  }

  /* ===== the month ========================================================================================== */

  // the nights of a month, the same every time: kept, and read, never changed
  var monthNights = Object.create(null);
  function nightsOf(ym) {
    if (monthNights[ym] !== undefined) return monthNights[ym];
    var out = [], d = ym + '-01';
    while (d.slice(0, 7) === ym) { out.push(d); d = nextNight(d); }
    return (monthNights[ym] = out);
  }
  function addTo(t, m) {
    if (m === 'duty') t.duty++; else if (m === 'off') t.off++; else if (m === 'leave') t.leave++; else if (m === 'absent') t.absent++;
    else t[m]++;
  }

  /* month() and personMonth() are one body: `only` keeps each night's work to one person. */
  function monthData(w, ym, only) {
    var dates = nightsOf(ym), last = dates[dates.length - 1];
    var out = {
      ym: ym, name: monthName(ym), n: dates.length, state: 'ok', first: w.first.slice(0, 7), current: ym === w.tonight.slice(0, 7),
      ended: w.now >= endOf(last), closed: closedOf(w, ym), open: [], people: [], totals: { duty: 0, off: 0, leave: 0, absent: 0 },
      late: [], nr: false
    };
    if (w.loading) out.state = 'loading';
    else if (w.known && last < w.first) out.state = 'before';
    else if (dates.some(function (d) { return (!w.known || d >= w.first) && notHere(w, d); })) out.state = 'notHere';
    if (out.state !== 'ok') return out;

    var nights = dates.map(function (date) {
      if ((date < w.first && !w.x.hn[date]) || date > w.tonight) return null;
      return nightData(w, date, only);
    });
    /* who is on any of them: kept with the month while it is the same nights */
    var whole = only === undefined, got = whole ? w.s.months[ym] : undefined, i;
    for (i = 0; got && i < nights.length; i++) if (got.nights[i] !== nights[i]) got = undefined;
    if (got === undefined) {
      var ids = Object.create(null);
      nights.forEach(function (data) { if (data) who(data).forEach(function (c) { ids[c] = true; }); });
      got = { nights: nights, ids: keys(ids) };
      if (whole) w.s.months[ym] = got;
    }
    var waits = nights.map(function (data) {
      if (!data) return null;
      if (data.res.open) out.open.push({ date: data.date, n: data.res.open });
      out.late = out.late.concat(lateOf(w, data));
      return data.open.length ? waitsOf(data) : null;
    });

    out.people = got.ids.map(function (c) {
      var d = w.drivers[c] || null;
      var row = {
        crewId: c, name: nameOf(w, c), role: roleOf(d), rec: d,
        reg: d && active(d) && d.busId ? regOf(w, null, d.busId) : '',
        leftOn: d && d.status === 'left' && num(d.leftAt) ? nightOf(d.leftAt) : null,
        nights: [], totals: { duty: 0, off: 0, leave: 0, absent: 0 }
      };
      row.nights = dates.map(function (date, i) {
        var data = nights[i], cell = { date: date, s: 'nr', open: false };
        if (date > w.tonight) { cell.s = 'future'; return cell; }
        var p = data && data.res.people[c];
        /* Tonight has not ended: drawn as still to come, with its proposal beside it in `mark` and in the totals. */
        if (date === w.tonight && !(data && data.ended)) cell.s = 'future';
        if (!p) { if (cell.s === 'nr') out.nr = true; return cell; }
        if (cell.s === 'future') cell.mark = p.mark; else if ((cell.s = p.mark) === 'nr') out.nr = true;
        cell.open = !!(waits[i] && waits[i][c]);
        if (p.mark === 'duty') { cell.reg = regOf(w, data, p.busId); cell.seat = seatName(p.seat); }
        if (p.mark === 'leave') { var u = leaveUntil(w, c, date); if (u) cell.until = u; }
        addTo(row.totals, p.mark);
        addTo(out.totals, p.mark);
        return cell;
      });
      return row;
    }).sort(byNameThenId);
    return out;
  }

  function month(cache, ym, now) { return monthData(world(cache, now), ym); }

  /* With `month`, an object, it is also told what month() says of the month itself (its nights, state, first month and
     close), from the same reading: a person's month sheet needs those, and month() builds every row of the month to say
     them (7 to 10 ms of B3's draw at 6x, the profile of 27 Dec). */
  var MONTH_FACTS = ['ym', 'name', 'n', 'state', 'first', 'current', 'ended', 'closed'];
  /* A person's month is asked for again with nothing it is read from changed: the person sheet's duty nights row, then
     his month opened from it, each time either is drawn again, and Send (1.6 to 3.6 ms at 6x, B8's and B3's profiles of
     27 Dec, round 2). So it is kept with the shared reading (sharedFor: the same stores, months held, night tonight and
     rules), as a night is, and used again while every record it was read from is as it was (stamp): each night of the
     month it reads, the month's close, and the hand marks of the nights after the last of them, which a run of Leave is
     read on through (leaveUntil, up to MAX_AHEAD nights). What is handed out is a copy each time. */
  function personRecords(w, ym) {
    var dates = nightsOf(ym), recs = [w.x.hm[ym] || null], last = null, d, i;
    function add(list) { for (var j = 0; j < list.length; j++) recs.push(list[j]); }
    for (i = 0; i < dates.length; i++) {
      d = dates[i];
      if ((d < w.first && !w.x.hn[d]) || d > w.tonight) continue;
      add(recordsOf(w, d));
      last = d;
    }
    for (i = 0, d = last; last !== null && i < MAX_AHEAD; i++) {
      d = nextNight(d);
      if (w.x.hz[d]) add(w.x.hz[d]);
    }
    return recs;
  }
  function copied(o) {
    if (!o || typeof o !== 'object') return o;
    var c = {}, k;
    for (k in o) if (has(o, k)) c[k] = o[k];
    return c;
  }
  function personMonth(cache, crewId, ym, now, month) {
    var w = world(cache, now), saved = w.s.persons || (w.s.persons = Object.create(null)), key = crewId + '|' + ym;
    var recs = personRecords(w, ym), had = saved[key], m, i;
    if (had !== undefined && unchanged(had.stamp, recs)) m = had.m;
    else { m = monthData(w, ym, crewId); saved[key] = { m: m, stamp: stamp(recs) }; }
    if (month && typeof month === 'object') {
      for (i = 0; i < MONTH_FACTS.length; i++) month[MONTH_FACTS[i]] = copied(m[MONTH_FACTS[i]]);
      month.name = monthName(ym);                // in the language it is now
    }
    if (m.people.length) {
      var row = copied(m.people[0]);
      row.nights = row.nights.map(copied);
      row.totals = copied(row.totals);
      return row;
    }
    var d = w.drivers[crewId] || null;
    return { crewId: crewId, name: nameOf(w, crewId), role: roleOf(d), rec: d, reg: '', leftOn: null, nights: [],
      totals: { duty: 0, off: 0, leave: 0, absent: 0 } };
  }

  /* ===== one person, and the lists a sheet picks from ======================================================= */

  function onHazri(rec, users) { return inRoster(rec, loginsOf(users)); }

  function markOf(cache, crewId, date) {
    var top = handHeads(hazriIndex(cache && cache.hazri), crewId, date);
    return top.length ? top[0].mark : null;
  }

  function history(cache, crewId, date) {
    var x = hazriIndex(cache && cache.hazri);
    // a `clear` is a shortened Leave taking a night back, not a mark: the Leave it took back stays listed
    var out = (x.hz[date] || []).filter(function (e) {
      return e.crewId === crewId && e.mark && e.mark !== 'clear';
    }).sort(byMade).map(function (e) {
      return madeBy({ mark: e.mark, reason: e.reason || '', stored: false }, e);
    });
    var hn = x.hn[date], p = hn && hn.people && hn.people[crewId];
    if (p) out.push({ mark: p.mark, byName: '', madeAt: hn.endAt || endOf(date), receivedAt: null, replaced: false, reason: '', stored: true });
    return out;
  }

  function busChoices(cache, date, now) {
    var w = world(cache, now), data = nightData(w, date), ids = Object.create(null);
    arr(data.src.list).forEach(function (b) { ids[b] = true; });
    if (data.ended) {
      Object.keys(data.src.buses || {}).forEach(function (b) {
        if (arr(data.src.buses[b].checks).some(letGoStatus)) ids[b] = true;
      });
    }
    return Object.keys(ids).map(function (b) { return { busId: b, reg: regOf(w, data, b) }; })
      .sort(function (a, b) { return cmp(a.reg, b.reg) || byStr(a.busId, b.busId); });
  }

  function freeOn(cache, date, now, role) {
    return night(cache, date, now).people.filter(function (p) { return p.role === role && p.mark !== 'duty'; })
      .map(function (p) { return { crewId: p.crewId, name: p.name, rec: p.rec }; });
  }

  /* The buses an unset list is ticked from: every live one, ticked where the rules' proposed list has it. */
  function ranCandidates(cache, date) {
    var c = cache || {}, hn = hazriIndex(c.hazri).hn[date], ticked = Object.create(null);
    if (hn) arr(hn.list).forEach(function (b) { ticked[b] = true; });
    else {
      var seats = seatsOf(c.drivers);
      Object.keys(seats).forEach(function (b) { if (seats[b].d1 || seats[b].d2 || seats[b].con) ticked[b] = true; });
    }
    return arr(c.buses).filter(live).map(function (b) {
      return { busId: b.id, reg: b.regNo || '', model: b.model || '', ticked: !!ticked[b.id] };
    }).sort(function (a, b) { return cmp(a.reg, b.reg) || byStr(a.busId, b.busId); });
  }

  // the last ten digits, as sync_server.py bus_by_phone matches them: crew give a number a different way each time
  function tail(phone) {
    var t = String(phone || '').replace(/\D/g, '').slice(-10);
    return t.length === 10 ? t : null;
  }
  function ownNumber(rec, drivers) {
    var last10 = tail(rec && rec.phone), shared = [];
    if (last10) {
      arr(drivers).forEach(function (d) {
        if (live(d) && active(d) && d.id !== rec.id && tail(d.phone) === last10) shared.push({ crewId: d.id, name: d.name || '' });
      });
    }
    return { last10: last10, shared: shared };
  }

  /* ===== writes: contract §4, row for row =================================================================== */

  function newId(date, now) {
    return 'hz-' + date + '-' + now.toString(36) + '-' + Math.floor(Math.random() * 2176782336).toString(36) +
      Math.floor(Math.random() * 46656).toString(36);
  }

  /* A record that is on the device goes into the rows the screens are drawn from at once: the store is read again only
     after `early`, and a second tap before that must name this mark in its `over`, or the two would make an item. */
  function intoRows(ctx, rec) {
    var rows = ctx.rows('hazri');
    if (!rows.some(function (r) { return r && r.id === rec.id; })) rows.push(rec);
  }

  function entryOf(ctx, o, x, now) {
    var crewId = o.crewId || null;
    var rec = {
      id: newId(o.date, now), night: o.date, crewId: crewId, mark: o.mark || null,
      busId: o.mark === 'duty' ? o.busId || null : null, seat: o.mark === 'duty' ? o.seat || null : null,
      over: crewId ? handHeads(x, crewId, o.date).map(function (e) { return e.id; }).slice(0, OVER_MAX) : [],
      via: o.via, madeAt: now
    };
    var reason = o.reason ? String(o.reason).trim() : '';
    if (reason) rec.reason = reason.slice(0, REASON_MAX);
    if (o.until) rec.until = o.until;
    if (o.item) { rec.item = o.item; rec.answer = o.answer; }
    if (o.buses) rec.buses = o.buses;
    return rec;
  }
  function put(ctx, o) {
    var rec = entryOf(ctx, o, hazriIndex(ctx.rows('hazri')), ctx.now());
    var who = ctx.user && ctx.user.name;
    return new Promise(function (done, fail) {
      ctx.write('hazri', rec, { early: function (saved) {
        if (who) madeHere[rec.id] = who;
        intoRows(ctx, saved || rec);
        done(saved || rec);
      } }).then(done, fail);
    });
  }
  /* The entries of one act (a Leave night by night, an answer's effects, "which ran" and its Offs) are written together:
     one transaction, so a cut part way keeps all or none, and one read of the store after it, not one a night (review
     the-floor-1, the-floor-3). Each names the heads that stood before the act, as when they were written one by one. */
  function putAll(ctx, list) {
    var x = hazriIndex(ctx.rows('hazri')), now = ctx.now();
    var recs = list.map(function (o) { return entryOf(ctx, o, x, now); });
    var who = ctx.user && ctx.user.name;
    return new Promise(function (done, fail) {
      ctx.writeMany('hazri', recs, { early: function () {
        recs.forEach(function (rec) {
          if (who) madeHere[rec.id] = who;
          intoRows(ctx, rec);
        });
        done(recs);
      } }).then(done, fail);
    });
  }

  /* o.via says where it was made (UX §7 counts it): the person's night unless the caller says otherwise. With o.item
     it is a "Take it" on a late mark written with a reason: the owner's, or a person's own (ownLate). */
  function write(ctx, o) {
    return put(ctx, { crewId: o.crewId, date: o.date, mark: o.mark, busId: o.busId, seat: o.seat, reason: o.reason,
      item: o.item, answer: 1, via: o.via || 'night' });
  }

  function writeLeave(ctx, crewId, date, until) {
    var far = addNights(date, MAX_AHEAD), last = until && until > date ? (until < far ? until : far) : date;
    var list = [], d;
    for (d = date; d <= last; d = addNights(d, 1)) list.push({ crewId: crewId, date: d, mark: 'leave', until: last, via: 'leave' });
    // a shorter end takes back the Leave that ran on from it, night by night
    var x = hazriIndex(ctx.rows('hazri'));
    for (d = addNights(last, 1); d <= addNights(far, 1); d = addNights(d, 1)) {
      var top = handHeads(x, crewId, d);
      if (!top.length || top[0].mark !== 'leave') break;
      list.push({ crewId: crewId, date: d, mark: 'clear', via: 'leave' });
    }
    return putAll(ctx, list);
  }

  /* Contract §5 #15a: a supervisor or the crew manager who takes (answer 1) a late mark he made himself, or one that
     names no maker, gives a reason, so the sheets ask for it and write() the take. The owner is not held to it. */
  function ownLate(ctx, item, i) {
    if (!item || item.kind !== 'late' || i !== 1 || ctx.role === 'owner') return false;
    return !item.by || (!!ctx.user && String(item.by) === String(ctx.user.id));
  }

  function answer(ctx, item, i, extra) {
    var a = item && item._answers && item._answers[i];
    if (!a || a.choose === 'buses') return Promise.reject(new Error('hazri: not an answer'));
    function entry(o) { o.date = item._night; o.item = item.id; o.answer = i; return o; }
    if (a.choose === 'bus') {
      var chosen = arr(extra && extra.people);
      if (!chosen.length) return Promise.reject(new Error('hazri: nobody chosen'));
      return putAll(ctx, chosen.map(function (p) {
        return entry({ crewId: p.crewId, mark: 'duty', busId: item.busId, seat: p.seat, via: 'bus' });
      }));
    }
    var effects = arr(a.effects);
    if (!effects.length) return putAll(ctx, [entry({ crewId: item.crewId, mark: null, via: 'item' })]);
    return putAll(ctx, effects.map(function (f) {
      return entry({ crewId: f.crewId, mark: f.mark, busId: f.busId, seat: f.seat, via: 'item' });
    }));
  }

  /* The unset list answered: which buses ran, kept in the hazri and not in that night's list, then Off for whoever
     stood on duty on a bus left unticked. A man somebody marked by hand keeps his mark. */
  function setRan(ctx, date, busIds) {
    var cache = {};
    STORES.forEach(function (s) { cache[s] = ctx.rows(s); });
    var w = world(cache, ctx.now()), data = nightData(w, date), ran = Object.create(null);
    var ticked = arr(busIds).map(String);
    ticked.forEach(function (b) { ran[b] = true; });
    var list = [{ crewId: null, date: date, mark: null, item: 'unset', answer: 1, buses: ticked, via: 'ran' }];
    keys(data.res.people).forEach(function (c) {
      var p = data.res.people[c];
      if (p.mark === 'duty' && p.busId && !ran[p.busId] && arr(data.src.list).indexOf(p.busId) >= 0) {
        list.push({ crewId: c, date: date, mark: 'off', item: 'unset', answer: 1, via: 'ran' });
      }
    });
    return putAll(ctx, list);
  }

  function markSeated(ctx, crewId, busId, seat) {
    var date = nightOf(ctx.now()), m = markOf({ hazri: ctx.rows('hazri') }, crewId, date);
    if (m !== 'absent' && m !== 'leave') return Promise.resolve(false);
    return put(ctx, { crewId: crewId, date: date, mark: 'duty', busId: busId, seat: seat, via: 'seat' })
      .then(function () { return true; });
  }

  function leaveAsStored(ctx, late) {
    return put(ctx, { crewId: late.crewId, date: late.date, mark: null, item: late.id, answer: 0, via: 'item' });
  }

  /* The server's record is applied as a pulled one is, so the month reads closed at once and nothing is sent back. */
  function applyPulled(ctx, record) {
    var data = record && record.data;
    if (!data) return Promise.resolve();
    if (!data.updatedAt) data.updatedAt = record.updatedAt;
    intoRows(ctx, data);
    var D = root.DB;
    if (!D || !D.putRaw) return Promise.resolve();
    // a write that fails is not a close that failed: the next pull brings the record
    return Promise.resolve(D.putRaw('hazri', data)).then(null, function () {});
  }

  function close(ctx, ym) {
    var S = root.Sync;
    if (!S || typeof S.hazriClose !== 'function') return Promise.resolve({ ok: false, why: 'offline' });
    return Promise.resolve(S.hazriClose(ym)).then(function (r) {
      if (r && r.ok) return applyPulled(ctx, r.body && r.body.record).then(function () { return { ok: true }; });
      if (!r || r.offline) return { ok: false, why: 'offline' };
      var b = r.body || {};
      if (r.failed === 409 && b.error === 'items_open') return { ok: false, why: 'items_open', nights: b.nights };
      return { ok: false, why: b.error || 'failed' };
    }, function () { return { ok: false, why: 'offline' }; });
  }

  function fetchMonth(ctx, ym) {
    var S = root.Sync, user = ctx && ctx.user ? ctx.user.id : null;
    if (!S || typeof S.hazriMonth !== 'function') return Promise.resolve(false);
    return Promise.resolve(S.hazriMonth(ym)).then(function (r) {
      if (!r || !r.ok || !r.body) return false;
      if (held.user !== user) { held.months = Object.create(null); held.first = null; held.user = user; }
      held.months[ym] = arr(r.body.records).map(function (x) { return x.data; }).filter(Boolean);
      if (r.body.firstNight) held.first = r.body.firstNight;
      held.gen++;
      return true;
    }, function () { return false; });
  }

  var api = {
    END_HOUR: END_HOUR, INBOX_HOUR: INBOX_HOUR, STORES: STORES, rules: rules,
    nightOf: nightOf,
    nightBounds: function (date) { return { start: nightStart(date), end: endOf(date) }; },
    nightName: nightName,
    monthOf: function (date) { return String(date).slice(0, 7); },
    onHazri: onHazri, propose: proposeNight, night: night, month: month, personMonth: personMonth, open: open,
    markOf: markOf, history: history, busChoices: busChoices, freeOn: freeOn, ranCandidates: ranCandidates, ownNumber: ownNumber,
    write: write, writeLeave: writeLeave, answer: answer, setRan: setRan, markSeated: markSeated, close: close,
    leaveAsStored: leaveAsStored, ownLate: ownLate, fetchMonth: fetchMonth
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
