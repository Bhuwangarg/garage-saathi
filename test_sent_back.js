/* A job sent back while somebody's phone had no signal, or while the photos of their closing were still going up.
 * Run: node test_sent_back.js         (no browser; exits non-zero on any failure)
 *
 * THE SEAM. A start, a finish, a closing and a sign-off are each of one repair, and how often a copy of the card says
 * the job was sent back says of which (contract 4.4, `jobcards`). Two halves read it: sync_server.py from the copy a phone
 * sends (test_rework.py, by hand), and v2/pullapply.js from the copy it is about to put a waiting change on
 * (test_v2_pullapply.js, by hand). Here both, with the whole of the sync between them.
 *
 *   1  a closing waits for its photos while another closes the job and the owner sends it back: the job stays open, the
 *      phone says so at once, and the photos and the hours still land
 *   2  the same from a phone with no signal, which sends before it hears
 *   3  a closed job sent back, repaired and closed again on one phone with no signal: all of it stands
 *   4  random days: three who close, sign and send back, a mechanic and a storekeeper on a bad line. No sending back, no
 *      photo and no part asked for is lost without a word, no job is closed by a closing that was sent back, no time of
 *      the repair before stands on the next one, and every phone ends with what the server has
 *
 * The devices are the sync engine's own files against the real server on a clock the checks move (sync_days_kit.js).
 * Seen red: 1 with v2/pullapply.js as it was, 2, 3 and 4 with the server as it was.
 *
 * Env: SENTBACK_PORT, SENTBACK_SERVER and SENTBACK_CLIENT (another tree, for its server or its v2/), SENTBACK_ONLY (a
 * pattern of case names), SENTBACK_FROM and SENTBACK_COUNT (other days, more of them), SENTBACK_LOG=1 (every push). */
'use strict';
const kit = require('./sync_days_kit.js');
const { rng } = kit;
const K = kit({ prefix: 'SENTBACK' });
const { check } = K;

const J = JSON.stringify;
const FROM = Number(process.env.SENTBACK_FROM || 40), COUNT = Number(process.env.SENTBACK_COUNT || 20);
const CLOSERS = ['u-sup', 'u-sup2', 'u-own'];
/* What a sending back takes off the card and keeps in its entry (next/screens/jobcard.js). */
const TAKEN_OFF = ['closedAt', 'closedBy', 'verifiedAt', 'verifiedBy', 'startAt', 'completeAt', 'outAt'];
const isTime = (v) => typeof v === 'number' && isFinite(v);
const closed = (c) => c.status === 'done' || c.status === 'verified';
const back = (c) => c.reworks || [];
const photosSince = (c) => new Set(c.afterPhotos || []).size - (back(c).length ? back(c)[back(c).length - 1].after || 0 : 0);

/* The garage: one bus, one job on it with its two photos from before, everybody up to date. */
async function garage(skew) {
  const w = await K.world(), devs = {};
  await w.seed('u-own', [['buses', 'b1', { regNo: 'XX00 SY 0001', company: 'Test Travels', model: 'Test Coach', odometer: 1000 }]]);
  await w.seed('u-sup', [['jobcards', 'j1', { busId: 'b1', problem: 'AC', priority: 'medium', status: 'open', reportedBy: 'u-sup', assignedTo: 'u-m1',
    assignees: [{ userId: 'u-m1', task: '' }], startAt: null, completeAt: null, outAt: null, beforePhotos: ['/uploads/b1.jpg', '/uploads/b2.jpg'], afterPhotos: [],
    partsUsed: [], partRequests: [], labourHours: 0, remark: '', closedAt: null, closedBy: null, verifiedAt: null, verifiedBy: null, createdAt: w.t }]]);
  for (const u of CLOSERS.concat('u-m1', 'u-store')) devs[u] = await w.open(u, { skew: skew ? skew() : 0 });
  await w.run(9000);
  return [w, devs];
}

/* What people do to the card, each as its screen does it: the card read, changed, put back. False: not theirs to do on
 * the card their phone shows. `made` gives every photo, reason, note and request a name of its own. */
let made = 0;
async function change(d, fn) {
  const c = await d.DB.get('jobcards', 'j1');
  if (!c || fn(c, d.Sync.now()) === false) return false;
  await d.DB.put('jobcards', c);
  return true;
}
const ACTS = {
  photo: async (d, n) => { const p = Array.from({ length: n || 1 }, () => '/uploads/a' + (++made) + '.jpg'); return await change(d, (c) => { if (closed(c)) return false; c.afterPhotos = (c.afterPhotos || []).concat(p); }) && { photos: p }; },
  start: async (d) => { let at; return await change(d, (c, now) => { if (closed(c) || isTime(c.startAt)) return false; at = c.startAt = now; }) && { at }; },
  finish: async (d) => { const p = ['/uploads/a' + (++made) + '.jpg', '/uploads/a' + (++made) + '.jpg']; return await change(d, (c, now) => { if (closed(c) || !isTime(c.startAt) || isTime(c.completeAt)) return false; c.completeAt = now; c.afterPhotos = (c.afterPhotos || []).concat(p); }) && { photos: p }; },
  close: async (d) => { let at; return await change(d, (c, now) => { if (closed(c) || photosSince(c) < 2) return false; at = now; Object.assign(c, { status: 'done', closedAt: now, labourHours: (c.labourHours || 0) + 0.5, _closedHere: d.uid }); }) && { at }; },
  sign: async (d) => change(d, (c, now) => { if (c.status !== 'done' || c._closedHere || c.closedBy === d.uid) return false; Object.assign(c, { status: 'verified', verifiedAt: now, verifiedBy: d.uid }); }),
  back: async (d) => { const reason = 'Reason ' + (++made); let of, own; return await change(d, (c, now) => {
    if (!closed(c)) return false;
    of = c.closedAt; own = !!c._closedHere;
    const e = { id: 'rw-' + made, reason, at: now, by: d.uid, from: c.status, crew: c.assignees.map((a) => a.userId), after: new Set(c.afterPhotos || []).size, labourHours: c.labourHours };
    TAKEN_OFF.forEach((f) => { e[f] = c[f] === undefined ? null : c[f]; c[f] = null; });
    delete c._closedHere;
    Object.assign(c, { status: 'open', reworks: back(c).concat([e]), reworkCount: (c.reworkCount || 0) + 1 });
  }) && { reason, of, own }; },
  out: async (d) => change(d, (c, now) => { if (c.status !== 'verified' || isTime(c.outAt)) return false; c.outAt = now; }),
  note: async (d) => change(d, (c) => { c.remark = 'Note ' + (++made); }),
  ask: async (d) => { const id = 'pr-' + (++made); return await change(d, (c) => { c.partRequests = (c.partRequests || []).concat([{ id, partId: 'p1', qty: 1, status: 'requested', by: d.uid }]); }) && { id }; },
};
const did = async (d, what, n) => { const r = await ACTS[what](d, n); if (!r) throw new Error(d.uid + ' could not do it: ' + what); return r; };
async function same(w, devs) {
  const bad = [];
  for (const d of Object.values(devs)) {
    if (d.waiting().length) bad.push(d.name + ' still owes ' + d.waiting());
    if (!Object.keys(d.refused()).length) bad.push(...await K.differs(d, 'jobcards', 'j1'));
  }
  return bad;
}

const CASES = [];

CASES.push(['1  a closing waits for its photos, and the job is sent back meanwhile', async () => {
  const [w, devs] = await garage(), sup = devs['u-sup'], mine = ['data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,BBBB'];
  let line = false, n = 0;
  sup.onUpload = () => (line ? { status: 200, body: { url: '/uploads/mine' + (++n) + '.jpg' } } : null);
  await change(sup, (c, now) => {
    c.afterPhotos = mine.slice(); mine.forEach((p) => sup.Sync.markTaken(c, 'afterPhotos', p));
    Object.assign(c, { status: 'done', startAt: now - 60000, closedAt: now, labourHours: 4, _closedHere: 'u-sup' });
  });
  mine.forEach((p) => sup.Sync.queuePhoto('jobcards', 'j1', 'afterPhotos', p));
  await w.run(9000);
  check('the closing waits on the phone for its photos', sup.sent.length === 0 && (await sup.DB.get('jobcards', 'j1')).status === 'done');
  await did(devs['u-sup2'], 'photo', 2); await did(devs['u-sup2'], 'close');
  await w.run(9000);
  const { reason } = await did(devs['u-own'], 'back');
  await w.run(9000);
  const c = await sup.DB.get('jobcards', 'j1');
  check('the phone says that the job is open again, and why, with nothing of the closing on it', c.status === 'open' && !c.closedAt && !c.startAt && !c._closedHere
    && back(c).length === 1 && back(c)[0].reason === reason, J(c));
  check('its own photos and hours are still on the card', mine.every((p) => c.afterPhotos.indexOf(p) >= 0) && c.labourHours === 4, J([c.afterPhotos, c.labourHours]));
  line = true;
  await w.settle();
  const s = await w.data('jobcards', 'j1');
  check('the job is still open at the end: that closing was of the repair before', s.status === 'open' && !s.closedAt && !s.closedBy && !s.startAt && back(s).length === 1 && s.reworkCount === 1, J(s));
  check('and both photos and the hours are there', s.afterPhotos.length === 4 && s.labourHours === 4, J([s.afterPhotos, s.labourHours]));
  const bad = await same(w, devs);
  check('every phone has what the server has, and nobody was told anything', !bad.length && !sup.told.length, bad.concat(sup.told).join('\n        '));
  await w.close();
}]);

CASES.push(['2  the same from a phone with no signal, which sends before it hears', async () => {
  const [w, devs] = await garage(), sup = devs['u-sup'];
  sup.online = false;
  const { photos } = await did(sup, 'photo', 2); await did(sup, 'close');
  await did(devs['u-sup2'], 'photo', 2); await did(devs['u-sup2'], 'close');
  await w.run(9000);
  await did(devs['u-own'], 'back');
  await w.run(9000);
  await w.settle();
  const s = await w.data('jobcards', 'j1');
  check('the job stays open', s.status === 'open' && !s.closedAt && !s.closedBy && back(s).length === 1, J(s));
  check('its photos are there, as photos of the repair before', photos.every((p) => s.afterPhotos.indexOf(p) >= 0) && photosSince(s) === 0, J([s.afterPhotos, back(s)]));
  const bad = await same(w, devs);
  check('every phone has what the server has', !bad.length, bad.join('\n        '));
  await w.close();
}]);

CASES.push(['3  sent back, repaired and closed again on one phone with no signal', async () => {
  const [w, devs] = await garage(), sup = devs['u-sup'];
  await did(devs['u-sup2'], 'photo', 2); const first = await did(devs['u-sup2'], 'close');
  await w.run(9000);
  sup.online = false;
  const { reason } = await did(sup, 'back');
  await w.run(60000);
  await did(sup, 'photo', 2); const second = await did(sup, 'close');
  await w.settle();
  const s = await w.data('jobcards', 'j1');
  check('it is closed, by the one who closed it now', s.status === 'done' && s.closedAt === second.at && s.closedBy === 'u-sup', J(s));
  check('and the sending back stands, about the closing before', back(s).length === 1 && back(s)[0].reason === reason && back(s)[0].closedAt === first.at && back(s)[0].closedBy === 'u-sup2', J(back(s)));
  const bad = await same(w, devs);
  check('every phone has what the server has, and nobody was told anything', !bad.length && !sup.told.length, bad.concat(sup.told).join('\n        '));
  await w.close();
}]);

/* A day: who does what, when the line goes and which answers are lost, all from its seed. */
const DRAWN = ['photo', 'start', 'start', 'finish', 'finish', 'close', 'shut', 'shut', 'shut', 'shut', 'sign', 'sign', 'sign', 'back', 'back', 'back', 'back', 'back', 'out', 'out', 'note', 'ask'];
const MECHANIC = ['start', 'finish', 'note', 'ask'], STORE = ['ask'];
async function day(seed) {
  const r = rng(seed), pick = (l) => l[Math.floor(r() * l.length)];
  const [w, devs] = await garage(() => Math.floor(r() * 5) * 40000 - 80000);
  const acts = [], bad = [];
  for (let i = 14 + Math.floor(r() * 22); i > 0; i--) {
    const d = devs[pick(Object.keys(devs))], q = r(), what = pick(DRAWN);
    if (q < 0.18) { d.online = !d.online; if (d.online) d.fire('online'); } else if (q < 0.3) d.loseAnswer++; else if (q < 0.36) d.neverArrives++;
    const may = CLOSERS.indexOf(d.uid) >= 0 ? ['start', 'finish'].indexOf(what) < 0 : (d.uid === 'u-m1' ? MECHANIC : STORE).indexOf(what) >= 0;
    for (const one of !may ? [] : what === 'shut' ? ['photo', 'photo', 'close'] : [what]) {
      const got = await ACTS[one](d);
      if (got) acts.push(Object.assign({ by: d.uid, what: one }, got));
      if (what === 'shut') await w.run(200);
    }
    await w.run(pick([200, 900, 3000, 8000, 30000]));
  }
  await w.settle();
  const s = await w.data('jobcards', 'j1'), es = back(s), told = (uid) => devs[uid].told.length > 0;
  if (es.length !== (s.reworkCount || 0)) bad.push(es.length + ' entries, and the count is ' + s.reworkCount);
  if (new Set(es.map((e) => e.closedAt)).size !== es.length) bad.push('one closing sent back twice');
  if (closed(s) !== isTime(s.closedAt) || closed(s) !== !!s.closedBy) bad.push(s.status + ', closed at ' + s.closedAt + ' by ' + s.closedBy);
  if ((s.status === 'verified') !== isTime(s.verifiedAt) || (s.verifiedBy && s.verifiedBy === s.closedBy)) bad.push(s.status + ', signed at ' + s.verifiedAt + ' by ' + s.verifiedBy);
  ['closedAt', 'startAt', 'completeAt', 'outAt'].forEach((f) => { if (isTime(s[f]) && es.some((e) => e[f] === s[f])) bad.push(f + ' is of a repair before'); });
  acts.forEach((a) => {
    // `own`: of a closing that had not left the phone. Where somebody else's stood by then, neither counts, nor is it told.
    if (a.what === 'back' && !a.own && !told(a.by) && !es.some((e) => e.reason === a.reason || e.closedAt === a.of)) bad.push('a sending back is lost: ' + J(a));
    if (a.photos && !told(a.by) && !a.photos.every((p) => (s.afterPhotos || []).indexOf(p) >= 0)) bad.push('a photo is lost: ' + J(a));
    if (a.what === 'ask' && !told(a.by) && !(s.partRequests || []).some((x) => x.id === a.id)) bad.push('a part asked for is lost: ' + J(a));
  });
  bad.push(...await same(w, devs));
  await w.close();
  return { bad, backs: es.length };
}
CASES.push(['4  random days', async () => {
  let backs = 0;
  for (let seed = FROM; seed < FROM + COUNT; seed++) {
    const o = await day(seed);
    backs += o.backs;
    if (o.bad.length) check('day ' + seed, false, o.bad.join('\n        '));
  }
  check(COUNT + ' days, with ' + backs + ' sendings back that stand', backs >= COUNT / 4, backs);
}]);

K.run(CASES);
