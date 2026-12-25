/* Saathi Next -- the diesel calendar: one bus's fills by date, to put the old ones right. Plain script, ES5; global
 * NextDieselCal. Styles: next/sheets/dieselcal.css (prefix dc-). Words: prefix dc. Tests: test_next_dieselcal.js (node),
 * test_next_dieselcal_browser.js. Spec: docs/v2/plan/saathi-next-diesel-calendar-ui.md.
 *
 * It only reads, but for Put back. A fill is corrected on busadmin.js's fuelEdit and added on fleet.js's fuelEntry, each
 * opened as a page over the month, which tells this file what it saved. */
var NextDieselCal = (function (root) {
  'use strict';

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function live(r) { return !!r && !r._deleted; }
  function p2(n) { return (n < 10 ? '0' : '') + n; }

  /* ===== the month, as plain functions ====================================================================== */

  /* A day is 'yyyy-mm-dd' by this device's clock, which sorts as text; a month is years * 12 + the month. */
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }
  function keyDate(key) { return new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10))); }
  function monthNo(ms) { var d = new Date(ms); return d.getFullYear() * 12 + d.getMonth(); }
  function monthFirst(no) { return new Date(Math.floor(no / 12), no % 12, 1); }
  function monthDays(no) { return new Date(Math.floor(no / 12), no % 12 + 1, 0).getDate(); }

  /* the first month of the log: that of the earliest live diesel fill of any bus, this month with none */
  function logStart(fills, now) {
    var first = null, i;
    for (i = 0; i < fills.length; i++) if (live(fills[i]) && isNum(fills[i].at) && (first === null || fills[i].at < first)) first = fills[i].at;
    return first === null ? monthNo(now) : Math.min(monthNo(first), monthNo(now));
  }

  /* six rows of seven, Sunday first, so the block is as tall in every month: null where there is no day */
  function cells(no, now) {
    var out = [], lead = monthFirst(no).getDay(), days = monthDays(no), today = dayKey(now), i;
    for (i = 0; i < 42; i++) {
      var d = i - lead + 1;
      if (d < 1 || d > days) { out.push(null); continue; }
      var key = dayKey(new Date(Math.floor(no / 12), no % 12, d).getTime());
      out.push({ day: d, key: key, today: key === today, future: key > today });
    }
    return out;
  }

  /* One bus's live fills, oldest first, with what was saved from this calendar laid over the cache, which is re-read
     only after the form has gone. over: {id: {rec} | {gone: true}}. */
  function laid(rows, busId, over) {
    var out = [], seen = {}, i, r, id;
    for (i = 0; i < rows.length; i++) {
      r = rows[i];
      if (!live(r)) continue;
      id = String(r.id);
      if (over[id]) { seen[id] = true; if (over[id].gone) continue; r = over[id].rec; }
      out.push(r);
    }
    for (id in over) if (!seen[id] && !over[id].gone) out.push(over[id].rec);
    return out.filter(function (f) { return live(f) && isNum(f.at) && String(f.busId) === String(busId); }).sort(function (a, b) { return a.at - b.at; });
  }

  /* lets go of what the cache has caught up with: a record at least as new, a removed one it no longer has */
  function settle(rows, over) {
    var have = {}, i, id;
    for (i = 0; i < rows.length; i++) if (live(rows[i])) have[String(rows[i].id)] = rows[i];
    for (id in over) {
      if (over[id].gone ? !have[id] : (have[id] && (have[id].updatedAt || 0) >= (over[id].rec.updatedAt || 0))) delete over[id];
    }
  }

  function hasReading(f) { return isNum(f.odometer) && f.odometer > 0; }

  /* Two fills of one day with the same litres (within 0.1) and the same reading, or neither with one: typed twice. */
  function copies(fills) {
    var byDay = {}, out = {}, i, j, k, list;
    for (i = 0; i < fills.length; i++) { k = dayKey(fills[i].at); (byDay[k] || (byDay[k] = [])).push(fills[i]); }
    for (k in byDay) {
      list = byDay[k];
      for (i = 0; i < list.length; i++) {
        for (j = i + 1; j < list.length; j++) {
          var a = list[i], b = list[j];
          if (!(Math.abs((a.litres || 0) - (b.litres || 0)) <= 0.1000001)) continue;
          if (hasReading(a) || hasReading(b) ? a.odometer !== b.odometer : false) continue;
          out[a.id] = true; out[b.id] = true;
        }
      }
    }
    return out;
  }

  /* What asks to be looked at (UI 6.8): a trip that runs backwards, stands still or does not fit; a fill that looks like
     a copy; a save the server refused. `trips` is NextFleet.trips of the same fills; refused: {id: reason}.
     -> {byDay: {key: true}, days: [key, sorted], copy: {id: true}} */
  function marks(fills, trips, refused, removed) {
    var byDay = {}, copy = copies(fills);
    fills.forEach(function (f) {
      var t = trips.byFill[f.id];
      if ((t && (t.why === 'back' || t.why === 'same' || t.why === 'odd')) || copy[f.id] || refused[f.id] !== undefined) byDay[dayKey(f.at)] = true;
    });
    (removed || []).forEach(function (f) { if (refused[f.id] !== undefined && isNum(f.at)) byDay[dayKey(f.at)] = true; });
    return { byDay: byDay, days: Object.keys(byDay).sort(), copy: copy };
  }

  /* a month's figures of one bus: its fills, and km over litres of the trips that close in it and have a figure */
  function figures(fills, busTrips, no) {
    var out = { n: 0, litres: 0, cost: 0, kmpl: null }, km = 0, lit = 0;
    fills.forEach(function (f) {
      if (monthNo(f.at) !== no) return;
      out.n++;
      if (isNum(f.litres)) out.litres += f.litres;
      if (isNum(f.cost)) out.cost += f.cost;
    });
    (busTrips || []).forEach(function (t) { if (t.kmpl !== null && monthNo(t.at) === no) { km += t.km; lit += t.litres; } });
    if (lit > 0) out.kmpl = km / lit;
    return out;
  }

  /* the day a month opens on: today in this one, else its first day with a fill, else the 1st */
  function choose(no, fills, now) {
    if (no === monthNo(now)) return dayKey(now);
    var best = null;
    fills.forEach(function (f) { if (monthNo(f.at) === no && (best === null || f.at < best)) best = f.at; });
    return dayKey(best === null ? monthFirst(no).getTime() : best);
  }

  function jump(days, key, dir) {
    var i;
    if (dir > 0) { for (i = 0; i < days.length; i++) if (days[i] > key) return days[i]; }
    else for (i = days.length - 1; i >= 0; i--) if (days[i] < key) return days[i];
    return null;
  }

  /* where a key on a day goes, or null where it does nothing: past today, or before the first month of the log */
  function step(key, name, now, start, fills) {
    var d = keyDate(key), y = d.getFullYear(), m = d.getMonth(), no = y * 12 + m, to = null;
    var by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[name];
    if (by) to = new Date(y, m, d.getDate() + by);
    else if (name === 'Home') to = new Date(y, m, 1);
    else if (name === 'End') to = no === monthNo(now) ? new Date(now) : new Date(y, m + 1, 0);
    else if (name === 'PageUp' || name === 'PageDown') {
      var next = no + (name === 'PageUp' ? -1 : 1);
      return next < start || next > monthNo(now) ? null : choose(next, fills, now);
    } else return null;
    var out = dayKey(to.getTime());
    return out > dayKey(now) || monthNo(to.getTime()) < start ? null : out;
  }

  var api = {
    dayKey: dayKey, monthNo: monthNo, logStart: logStart, cells: cells, laid: laid, settle: settle,
    copies: copies, marks: marks, figures: figures, choose: choose, jump: jump, step: step
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
