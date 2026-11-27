/* Garage Saathi v2 — who sits on which seat, read in ONE place (round 6, item 11; the audit's D11).
 *
 * The Duty board, the Gate round, Today, People, a bus's crew card and Attention each read the seats their own way,
 * and named different people as Driver 1 of one bus (evidence/round6-check/ORDER.md, item 11). Every screen that
 * names who sits on a bus asks here now. The rule is the old app's, which is still live and still writing, so both
 * apps name the same people; where the old app did a thing, its behaviour is the requirement:
 *   - only ACTIVE crew sit. `left` and `archived` keep their busId on the record ("bringing him back restores it")
 *     and sit nowhere (crewStatusOf and activeCrew, app.js:1746, :1753);
 *   - a record with no crewRole is a driver (crewRoleOf, app.js:1738);
 *   - the conductor is the first active conductor on the bus in id order (conductorOfBus, app.js:1766, which finds
 *     in the store's id order);
 *   - the two driver seats are the old app's Duty.driverSeats (duty.js:104-127): in id order, a record that names its
 *     seat (driverSlot 1 or 2) takes it if it is free; the rest fill the free seats in id order; a third or later
 *     driver overflows. Of two records claiming one seat, the lower id keeps it.
 * The seat is the crew record's (busId, driverSlot, crewRole), which is also what the server checks a gate check's
 * driver against (sync_server.py:2215-2219). The duty log is the history of those seats ("since when", "who drove
 * on the 21st"), not the seat itself.
 *
 * Pure: rows in, seats out. No store, no DOM, no clock.
 *
 *   Seats.of(drivers) -> { bus(busId) -> {d1, d2, con, over: []}   each a crew record or null
 *                          where(crewId) -> {busId, seat: 'd1'|'d2'|'con'|'over'} | null }
 *   Seats.active(d), Seats.roleOf(d)   the two rules above, for a screen that lists crew
 */
(function (root) {
  'use strict';

  function live(d) { return !!d && !d._deleted; }
  function active(d) { var s = d && d.status; return s !== 'left' && s !== 'archived'; }
  function roleOf(d) { return d && d.crewRole === 'conductor' ? 'conductor' : 'driver'; }
  function byId(a, b) { var x = String(a.id), y = String(b.id); return x < y ? -1 : x > y ? 1 : 0; }
  // duty.js:117 reads the slot strictly, so a slot stored any other way is a record with no seat named.
  function slotOf(d) { return d.driverSlot === 1 || d.driverSlot === 2 ? d.driverSlot : 0; }
  var NONE = { d1: null, d2: null, con: null, over: [] };

  function of(drivers) {
    var on = {};
    (drivers || []).forEach(function (d) {
      if (!live(d) || !active(d) || d.busId == null || d.busId === '') return;
      var k = String(d.busId);
      (on[k] || (on[k] = [])).push(d);
    });
    var seats = {}, where = {};
    Object.keys(on).forEach(function (k) {
      var crew = on[k].slice().sort(byId);
      var s = { d1: null, d2: null, con: null, over: [] }, loose = [];
      crew.forEach(function (d) {
        if (roleOf(d) === 'conductor') { if (!s.con) s.con = d; else s.over.push(d); return; }
        var n = slotOf(d);
        if (n === 1 && !s.d1) s.d1 = d;
        else if (n === 2 && !s.d2) s.d2 = d;
        else loose.push(d);
      });
      loose.forEach(function (d) {
        if (!s.d1) s.d1 = d; else if (!s.d2) s.d2 = d; else s.over.push(d);
      });
      seats[k] = s;
      ['d1', 'd2', 'con'].forEach(function (seat) { if (s[seat]) where[String(s[seat].id)] = { busId: k, seat: seat }; });
      s.over.forEach(function (d) { where[String(d.id)] = { busId: k, seat: 'over' }; });
    });
    return {
      bus: function (busId) { return seats[String(busId)] || NONE; },
      where: function (crewId) { return where[String(crewId)] || null; }
    };
  }

  var api = { of: of, active: active, roleOf: roleOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Seats = api;
})(typeof window !== 'undefined' ? window : this);
