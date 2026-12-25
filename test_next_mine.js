/* Tests for next/sheets/mine.js (a crew member's own papers, reviews and notes) and the place next/screens/me.js gives it.
 * Run: node test_next_mine.js   (needs no browser; asks sync_server.py in a Python of its own for one check)
 * Spec: docs/v2/plan/saathi-next-follow-up-ui.md section 3.
 *
 * What must not happen: a driver sees a passenger's name, another person's phone number or another person's papers; one
 * person's answer is shown to the next one signed in; an answer is left on the phone. */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { Sync.reset(); NextMine.forget(); W.setLang('en'); await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* any touch of the phone's storage is a failure of "kept in a variable, never stored" */
const stored = [];
const storage = { getItem: () => null, setItem: (k) => stored.push(k), removeItem() {}, key: () => null, length: 0 };
global.localStorage = storage;
global.sessionStorage = storage;
global.indexedDB = { open() { stored.push('indexedDB'); return {}; } };

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
Kit.setClock(() => new Date(2026, 11, 7, 12, 0).getTime());
global.Caps = require(path.join(ROOT, 'v2', 'caps.js'));
global.fmt = require(path.join(ROOT, 'v2', 'fmt.js'));
global.Seats = require(path.join(ROOT, 'v2', 'seats.js'));
global.Night = require(path.join(ROOT, 'v2', 'night.js'));
global.Odo = require(path.join(ROOT, 'v2', 'odo.js'));
global.Cost = require(path.join(ROOT, 'v2', 'cost.js'));
global.Outside = require(path.join(ROOT, 'v2', 'outside.js'));
global.S = { user: null, cache: {} };

const sheets = {};
global.App = { screen() {}, slot() {}, defineSheet(n, fn) { sheets[n] = fn; } };

/* the server's answers, one at a time, as Sync.mine gives them */
global.Sync = {
  asked: [], queue: [],
  reset() { this.asked = []; this.queue = []; },
  mine(p) { this.asked.push(p); const a = this.queue.shift(); return a && a.then ? a : Promise.resolve(a || { ok: false, kind: 'server', status: 0 }); }
};
const ok = (body) => ({ ok: true, status: 200, body });
const off = { ok: false, kind: 'offline', status: 0 };

/* the words these pages borrow are registered by the files that own them */
['fleet', 'ontime', 'counter', 'inbox'].forEach((s) => require(path.join(NEXT, 'screens', s + '.js')));
require(path.join(NEXT, 'sheets', 'crew.js'));
const NextMine = require(path.join(NEXT, 'sheets', 'mine.js'));
global.NextMine = NextMine;
global.Profile = require(path.join(NEXT, 'screens', 'profile.js'));
const M = require(path.join(NEXT, 'screens', 'me.js'));

const NOW = new Date(2026, 11, 7, 12, 0).getTime();
const DAY = 86400000;
const day = (n) => new Date(2026, 11, 7 + n).getTime();
const ctxOf = (id, cache, extra) => Object.assign({
  user: { id, role: 'driver', name: 'Ram' }, now: () => NOW, rows: (s) => (cache && cache[s]) || [], can: (c) => global.Caps.can('driver', c), open() {}
}, extra);
const text = (h) => String(h).replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const tick = () => new Promise((r) => setImmediate(r));

/* one sheet as the kit opens it: its spec, then onOpen with a handle whose body is read and whose buttons are pressed */
async function open(name, ctx) {
  const spec = sheets[name]({}, ctx);
  let click = null;
  const el = { addEventListener: (t, f) => { if (t === 'click') click = f; }, contains: () => true };
  const h = { el, html: spec.body, update(x) { h.html = x; } };
  h.press = (act) => {
    const b = { getAttribute: (a) => (a === 'data-act' ? act : null), closest: () => b, parentElement: null };
    click({ target: b });
  };
  h.first = spec.body;
  spec.onOpen(h);
  await tick();
  return h;
}

const me = { id: 'd-ram', name: 'Ramlal', userId: 'u-ram', docs: {
  license: { number: 'RJ1420110012345', expiry: day(400) }, police: { expiry: day(30) }, medical: { expiry: day(-1) } } };
const other = { id: 'd-sym', name: 'Shyam', userId: 'u-sym', phone: '9829000111', docs: {
  license: { number: 'MP0920150054321', expiry: day(7) }, police: { expiry: day(-40) }, medical: {} } };

const meHtml = (crew, extra) => M.html(ctxOf('u-ram', { drivers: crew }, extra), { failed: false });

test('the three papers: far off says until when, 30 days off counts the days, over is red; a tap does nothing', () => {
  const h = meHtml([other, me]), t = text(h);
  assert.ok(t.includes('Licence Until 11 Jan 2028'), t);
  assert.ok(t.includes('Police verification 30 days left'), t);
  assert.ok(t.includes('Medical Ran out 6 Dec'), t);
  assert.ok(/k-tone-amber">30 days left/.test(h) && /k-tone-red">Ran out/.test(h), 'the tones');
  assert.ok(!/<button[^>]*>(?:(?!<\/button>).)*Licence/.test(h), 'a paper is no button');
});

test('a paper 31 days off is not yet amber, today is the last day, and one with no date says it is not recorded', () => {
  const t = (docs) => meHtml([Object.assign({}, me, { docs })]);
  const h = t({ license: { expiry: day(31) }, police: { expiry: day(0) }, medical: { number: 'x' } });
  assert.ok(text(h).includes('Licence Until 7 Jan 2027'), text(h));
  assert.ok(text(h).includes('Police verification Last day today'), text(h));
  assert.ok(text(h).includes('Medical Not recorded'), text(h));
  assert.ok(text(t({})).includes('Licence Not recorded'));
  const one = text(t({ license: { expiry: '2026-12-08' } }));
  assert.ok(one.includes('Licence 1 day left') && !one.includes('1 days left'), 'a date written as text is that day here: ' + one);
  W.setLang('hi');
  try { assert.ok(text(t({ license: { expiry: '2026-12-08' } })).includes('1 दिन बाकी')); } finally { W.setLang('en'); }
});

test("another person's papers are not read: with their record in the cache only one's own is shown", () => {
  for (const crew of [[me, other], [other, me]]) {
    const t = text(meHtml(crew));
    assert.ok(!t.includes('Ran out 28 Oct') && !t.includes('7 days left'), t);
    assert.ok(t.includes('Until 11 Jan 2028'), t);
  }
  const none = text(meHtml([other]));
  assert.ok(none.includes('not linked to your crew record'), none);
  assert.ok(!none.includes('Police') && !none.includes('passengers') && !none.includes('Notes'), 'in place of all three: ' + none);
});

test('a tap on a row of About you opens its sheet', () => {
  let click = null;
  const opened = [];
  const el = { addEventListener: (t, f) => { if (t === 'click') click = f; }, contains: () => true };
  NextMine.wire(el, () => ({ open: (n) => opened.push(n) }));
  const rows = meHtml([me]).match(/data-act="miOpen" data-args="[^"]*"/g).map((r) => r.split('"')[3]);
  for (const name of rows) {
    const b = { getAttribute: (a) => (a === 'data-act' ? 'miOpen' : a === 'data-args' ? name : null), closest: () => b, parentElement: null };
    click({ target: b });
  }
  assert.deepStrictEqual(opened, ['myReviews', 'myNotes']);
  assert.ok(opened.every((n) => sheets[n]));
});

test('while the crew record is still arriving, the login is not called unlinked', () => {
  const t = text(meHtml([], { arriving: () => 'Loading' }));
  assert.ok(!t.includes('not linked'), t);
  assert.ok(t.includes('Your papers Loading'), t);
});

/* What the server itself sends the driver, from records that hold a passenger's name and phone number and another
   person's papers. A made-up number, made here. */
const phone = '9' + String(crypto.randomInt(1e8, 1e9));
function fromServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-mine-'));
  const env = Object.assign({}, process.env, { DB_PATH: path.join(dir, 't.db'), PYTHONDONTWRITEBYTECODE: '1' });
  ['DATABASE_URL', 'TURSO_URL', 'TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'].forEach((k) => { delete env[k]; });
  try {
    const out = execFileSync('python3', ['-c', `
import json, sys
import crew_trace as CT, sync_server as S
phone = sys.argv[1]
def put(store, data):
    c = S.db()
    S._upsert_record(c, store, data["id"], data, S.now_ms(), c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0])
    c.commit()
    c.close()
now, D = S.now_ms(), 86400000
ist = lambda t: CT._ist(t).strftime("%Y-%m-%d %H:%M:%S")
put("buses", {"id": "b1", "regNo": "XX00 RR 0101"})
put("drivers", {"id": "d-ram", "name": "Ramlal", "userId": "u-ram", "busId": "b1"})
put("dutylog", {"id": "dl1", "at": now - 60 * D, "crewId": "d-ram", "role": "driver", "busId": "b1"})
put("rbservices", {"id": "501", "routeIds": ["9001"], "startTime": "21:00"})
dep = CT.parse_local(ist(now - 3 * D)[:10] + " 21:00:00")
put("gatechecks", {"id": "g1", "serviceId": "501", "startedAt": dep - 3600000, "busId": "b1", "regNo": "XX00 RR 0101", "driverId": "d-ram"})
put("rbreviews", {"id": "rv1", "pnr": "PNR777001", "routeId": "9001", "boardAt": ist(dep + 3600000), "stars": 2, "seats": ["U7"],
    "name": "Testpassenger Qx", "passengerName": "Testpassenger Qx", "mobile": phone, "tags": ["TagNotShown"],
    "comment": "rash driving, call " + phone, "source": "Jaipur", "dest": "Indore"})
put("coachai", {"id": "co-1", "crewId": "d-ram", "week": "2026-11-30", "status": "approved",
    "hi": {"good": "a", "fix": "b", "tip": "c " + phone}, "en": {"good": "On time", "fix": "Slow down", "tip": "Ring " + phone}})
print(json.dumps({"reviews": S.crew_reviews_for("u-ram"), "coaching": S.my_coaching("u-ram")}))
`, phone], { cwd: ROOT, env, encoding: 'utf8' });
    return JSON.parse(out.trim().split('\n').pop());
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

test("what the server sends and the sheets draw holds no passenger's name, seat, booking number or phone number", async () => {
  const s = fromServer();
  assert.strictEqual(s.reviews.reviews.length, 1, 'the fixture is traced to the driver');
  Sync.queue = [ok(s.reviews), ok(s.coaching)];
  const ctx = ctxOf('u-ram', {});
  const seen = text((await open('myReviews', ctx)).html) + ' ' + text((await open('myNotes', ctx)).html);
  assert.ok(seen.includes('rash driving') && seen.includes('Ring ••••'), seen);
  [phone, 'Testpassenger', 'PNR777001', 'U7'].forEach((x) => assert.ok(!seen.includes(x), x + ' is shown: ' + seen));
  assert.deepStrictEqual(Sync.asked, ['/my/reviews', '/my/coaching']);
});

const review = (i, extra) => Object.assign({ id: 'r' + i, stars: 4, date: '2026-12-0' + (1 + i % 6), source: 'Jaipur', dest: 'Indore',
  regNo: 'XX00 RR 0101', comment: 'words ' + i, tags: ['TagNotShown'], vias: ['gate'], role: 'driver', faults: ['FaultNotShown'],
  topics: ['TopicNotShown'], hi: 'ReadingNotShown', en: 'ReadingNotShown', passengerName: 'NameNotShown' }, extra);

test('a review card: stars, day, leg, bus and words, and nothing else of the answer; twenty at a time', async () => {
  const all = [review(0), review(1, { comment: '' })];
  for (let i = 2; i < 25; i++) all.push(review(i));
  Sync.queue = [ok({ reviews: all, days: 90 })];
  const h = await open('myReviews', ctxOf('u-ram', {}));
  const t = text(h.html);
  assert.ok(t.includes('25 in the last 90 days'), t);
  assert.ok(t.includes('1 Dec Jaipur to Indore · XX00 RR 0101 “words 0”'), t);
  assert.ok(t.includes('Stars only, no words'), t);
  assert.ok(h.html.includes('aria-label="4 of 5 stars"'));
  assert.ok(!/NotShown|gate/.test(h.html), h.html.match(/.{20}(NotShown|gate).{20}/));
  assert.strictEqual(h.html.split('n4-rv"').length - 1, 20);
  h.press('miMore');
  assert.strictEqual(h.html.split('n4-rv"').length - 1, 25);
  assert.ok(!h.html.includes('miMore'));
  assert.strictEqual(Sync.asked.length, 1, 'Show more asks nothing');
});

test('a note: the week and three lines, in the language of the app', async () => {
  const notes = [{ week: '2026-11-30', hi: { good: 'अच्छा', fix: 'गति', tip: 'ब्रेक' }, en: { good: 'On time', fix: 'Slow down', tip: 'Brake early' } }];
  Sync.queue = [ok({ notes }), ok({ notes })];
  let t = text((await open('myNotes', ctxOf('u-ram', {}))).html);
  assert.ok(t.includes('Week of 30 Nov Going well On time To improve Slow down Tip Brake early'), t);
  W.setLang('hi');
  t = text((await open('myNotes', ctxOf('u-ram', {}))).html);
  assert.ok(t.includes('अच्छा चल रहा है अच्छा सुधारें गति सुझाव ब्रेक'), t);
});

test('empty lists say so, each in its own words', async () => {
  Sync.queue = [ok({ reviews: [], days: 90 }), ok({ notes: [] })];
  assert.ok(text((await open('myReviews', ctxOf('u-ram', {}))).html).includes('No reviews in the last 90 days'));
  assert.ok(text((await open('myNotes', ctxOf('u-ram', {}))).html).includes('No notes yet'));
});

test('no signal and no answer: said, with Try again, which asks again; a kept answer stays with its time', async () => {
  const ctx = ctxOf('u-ram', {});
  for (const [res, word] of [[off, 'No signal. This shows when there is a signal.'], [{ ok: false, kind: 'server', status: 0 }, 'Could not load. Try again.'],
    [{ ok: false, kind: 'refused', status: 403 }, 'Could not load. Try again.'], [ok({ nothing: 1 }), 'Could not load. Try again.']]) {
    NextMine.forget();
    Sync.queue = [res, ok({ reviews: [review(1)], days: 90 })];
    const h = await open('myReviews', ctx);
    assert.ok(text(h.first).includes('Loading'), 'asking is a skeleton');
    assert.ok(text(h.html).includes(word) && text(h.html).includes('Try again'), text(h.html));
    assert.ok(!text(h.html).includes('No reviews'), 'what did not load is not empty');
    h.press('miRetry');
    await tick();
    assert.ok(text(h.html).includes('words 1'), text(h.html));
  }
  Sync.queue = [off, { ok: false, kind: 'server', status: 502 }];
  let h = await open('myReviews', ctx);
  assert.ok(text(h.first).includes('words 1'), 'the last answer while asking: ' + text(h.first));
  assert.ok(text(h.html).includes('No signal. This is from') && text(h.html).includes('words 1'), text(h.html));
  h = await open('myReviews', ctx);
  assert.ok(text(h.html).includes('Could not load') && text(h.html).includes('words 1'), text(h.html));
});

test('another person signing in finds nothing kept', async () => {
  Sync.queue = [ok({ reviews: [review(1)], days: 90 }), off];
  await open('myReviews', ctxOf('u-ram', {}));
  const h = await open('myReviews', ctxOf('u-sym', {}));
  assert.ok(!(h.first + h.html).includes('words 1'), text(h.html));
});

test('a sign-out finds nothing kept, also when the answer arrives after it', async () => {
  Sync.queue = [ok({ reviews: [review(1)], days: 90 })];
  await open('myReviews', ctxOf('u-ram', {}));
  NextMine.forget();
  let land;
  Sync.queue = [off, new Promise((r) => { land = r; }), off];
  let h = await open('myReviews', ctxOf('u-ram', {}));
  assert.ok(!(h.first + h.html).includes('words 1'), text(h.html));
  await open('myReviews', ctxOf('u-ram', {}));               // still asking
  NextMine.forget();                                          // signed out while it is on its way
  land(ok({ reviews: [review(2)], days: 90 }));
  await tick();
  h = await open('myReviews', ctxOf('u-ram', {}));
  assert.ok(!(h.first + h.html).includes('words 2'), text(h.html));
});

test('nothing is written to the phone', async () => {
  Sync.queue = [ok({ reviews: [review(1)], days: 90 }), ok({ notes: [] })];
  await open('myReviews', ctxOf('u-ram', {}));
  await open('myNotes', ctxOf('u-ram', {}));
  assert.deepStrictEqual(stored.filter((k) => k !== 'nextLang'), []);      // the language is words.js's own
});

runAll();
