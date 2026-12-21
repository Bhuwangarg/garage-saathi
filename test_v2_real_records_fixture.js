/* Garage Saathi v2 -- v2_real_records.js puts on the server every job card it describes, in the state it describes.
 *
 * WHY (18 Dec). The records' two signed-off cards (R.cards.ver, R.cards.ver2) went in the one write the kit makes as the
 * owner, and the server refuses that: signing off is a second act, by somebody else, on a card already closed ("a job
 * must be closed before it can be signed off", sync_server.py). So every suite on these records ran without the two
 * cards, and with four part issues pointing at cards the server never held. Nothing failed; the kit printed "note: the
 * server refused 2 seed record(s)". Only test_v2_real_records_browser.js had them, because it sends them again itself
 * (its header's (b)). The records now make each one as the old app made it: closed by the supervisor at its closedAt,
 * then signed off by the owner at its verifiedAt.
 *
 * No page is opened: what reached the server is read from its database (v2_browser_kit.js srvRec), on the records
 * exactly as every suite gets them (FIXTURE, then AFTER).
 *
 * Run: node test_v2_real_records_fixture.js     Exits non-zero on any failure.
 * Env: V2RRFIX_PORT  the server's port (a free one the system picks unless said; scripts/run-tests.py hands it one of
 *                    its own; never 8766 or 8800-8919). The records are invented (v2_real_records.js's header); every
 *                    login gets a random PIN when the server starts, and none is read here. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2RRFIX_PORT = process.env.V2RRFIX_PORT || '0';
const RR = require('./v2_real_records.js');
const { R, DAY } = RR;
const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2RRFIX', tag: 'rrfix', root: __dirname, pinUsers: [], fixture: RR.FIXTURE, after: RR.AFTER });
const { check, assert, srvRec, srvRows } = K;
const J = JSON.stringify;

/* The state each card is written in, by its comment in v2_real_records.js. */
const STATE = { open: 'open', prog: 'in-progress', done: 'done', ver: 'verified', ver2: 'verified', del: 'in-progress', hours: 'in-progress' };

check('every job card the records describe is on the server, in the state they describe, and every part issue in them points at a card the server holds', async () => {
  const held = {};
  Object.keys(STATE).forEach((k) => { const c = srvRec('jobcards', R.cards[k]); held[k] = c ? c.status : null; });
  assert(J(held) === J(STATE), 'the server holds the records\' cards as ' + J(held) + ', not ' + J(STATE));
  const lost = srvRows('ledger').filter((l) => l.jobId && /^l-r-/.test(String(l.id)) && !srvRec('jobcards', l.jobId)).map((l) => l.id + ' -> ' + l.jobId);
  assert(!lost.length, 'part issues whose card the server does not hold: ' + lost.join(', '));
});

check('a signed-off card was closed by one person and signed off by another, at the times the records give', async () => {
  const near = (at, daysAgo) => typeof at === 'number' && Math.abs(at - (Date.now() - daysAgo * DAY)) < 30 * 60000;
  for (const [k, closed, signed] of [['ver', 11, 10], ['ver2', 19, 18]]) {
    const c = srvRec('jobcards', R.cards[k]);
    assert(c && c.status === 'verified', R.cards[k] + ' is not on the server signed off: ' + J(c && c.status));
    assert(c.closedBy === 'u-sup' && c.verifiedBy === 'u-owner', R.cards[k] + ' was closed by ' + J(c.closedBy) + ' and signed off by ' + J(c.verifiedBy)
      + ', not closed by the supervisor and signed off by the owner');
    assert(near(c.closedAt, closed) && near(c.verifiedAt, signed), R.cards[k] + ' was closed ' + J(c.closedAt) + ' and signed off ' + J(c.verifiedAt)
      + ', not ' + closed + ' and ' + signed + ' days ago');
  }
});

K.run({ independent: true });
