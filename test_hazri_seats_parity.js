/* The seat rule twice: v2/seats.js on the screen, hazri_rules.seats_of on the server, one set of vectors.
 * Run: node test_hazri_seats_parity.js     (no browser; exits non-zero on any failure)
 *
 * The server stamps each gate check with its own reading of the board and works out every night from it
 * (crew-hazri-contract.md §6 rule 2, §8). A change to seats.js that the port does not follow would name one man
 * on the Duty board and another on the hazri, with nothing else going red. test_hazri_rules.py runs the same
 * `seats` vectors through Python. */
'use strict';
const fs = require('fs');
const path = require('path');
const Seats = require('./v2/seats.js');

const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'hazri_vectors.json'), 'utf8')).seats;
let fails = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok   ' : '  FAIL ') + name + (ok ? '' : '  ' + (detail || '')));
  if (!ok) fails++;
}
const idOf = (d) => (d ? d.id : null);

check('there are seat vectors to hold the two to', Array.isArray(cases) && cases.length > 0);
for (const c of cases) {
  const seats = Seats.of(c.crew);
  // every bus any record names, so a bus one side seats and the other leaves empty is seen
  const buses = new Set(Object.keys(c.want));
  c.crew.forEach((d) => { if (d.busId) buses.add(String(d.busId)); });
  const got = {};
  for (const b of buses) {
    const s = seats.bus(b);
    if (s.d1 || s.d2 || s.con || s.over.length) got[b] = { d1: idOf(s.d1), d2: idOf(s.d2), con: idOf(s.con), over: s.over.map(idOf) };
  }
  const sorted = (o) => JSON.stringify(Object.keys(o).sort().map((k) => [k, o[k].d1, o[k].d2, o[k].con, o[k].over]));
  check(c.name, sorted(got) === sorted(c.want), 'wanted ' + sorted(c.want) + ', seats.js gave ' + sorted(got));
}

console.log(fails ? fails + ' failed' : 'all passed');
process.exit(fails ? 1 : 0);
