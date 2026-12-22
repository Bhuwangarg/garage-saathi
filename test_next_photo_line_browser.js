/* Photos on a bad line, in a real Chrome against the real server: an upload that hangs, one the server fails, a line that
 * crawls, a sign-out in the middle. The pages are Saathi Next's own, on v2/sync.js; the records are written with the
 * calls the screens make (ctx.write, Sync.markTaken, Sync.queuePhoto), and everything is read back from the server.
 *
 * Until 22 Dec 2026 a photo was uploaded inside the sync's own tick, before anything else and with no limit: with one
 * upload that never answered, three saves made after it waited 70 seconds and more, and nothing came in either.
 *   P1  one upload hangs: everything else goes out and comes in; the job card goes without its picture, the bill waits
 *       for its picture's link; one upload is out at a time, however many ticks go by; the person is told what waits;
 *       the line back, each picture goes, as a link
 *   P2  one picture that never gets an answer, and one the server fails on every time, hold up nobody else's: they are
 *       given up on, the others go, and they are tried again later, or at once when the signal comes back
 *   P3  a line that crawls but moves: the upload is let finish, however long it takes, in one try; so is one the phone's
 *       own system has taken whole and is still sending
 *   P4  signed out in the middle, and somebody else signed in on the same phone: their work goes at once, nothing of the
 *       first person's goes under their name, and the first person's picture goes when they are back
 *   P5  the server says it cannot keep photos: the bill goes with its picture inside (contract 12); one whose upload was
 *       cut off waits for its link; a change thrown away while its picture is on its way stays thrown away
 *   P6  the sync's own requests fail beside a picture that fills the line: once it is through they go at once, and the
 *       back-off they had run up is not waited out
 *   P7  a bill that has to carry its picture and never gets through goes alone, once, and holds nothing else back
 *   P8  a crew member's paper put on file from its sheet, with Save pressed before the photo is up: the link lands in the
 *       paper, where the bytes were, and the office, who may not see papers, is not sent it
 *
 * Run: node test_next_photo_line_browser.js        (exits non-zero on any failure)
 * Env: NEXTPHOTO_PORT  port for the server (default 8796; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTPHOTO_ROOT  the tree under test, by default this one
 *      NEXTPHOTO_ONLY  a pattern: only the scenes whose name it matches run
 *
 * A PICTURE CARRIES ITS NAME in its bytes, so the server can be told what to do with each one: TOLD["how"][name] is
 * "hang" (read whole, never answered), "slow" (answered once it is told something else), "cut" (the line closed), "fail"
 * (500) or "store" (503, no place to keep it), until it is taken off; TOLD["seen"] lists every upload that arrived, by
 * name ("?" for one that carries none), and TOLD["at"] when. TOLD["no"] holds the people whose other requests all have
 * their line closed; TOLD["nobytes"] is one whose pushes fail when a picture is in them, each listed in TOLD["failed"].
 * The scenes run side by side, each on a phone of its own.
 *
 * THE PAGE'S CLOCK. An upload may stand still for a minute and more before it is given up on, which is not waited for:
 * window.__hurry divides the long delays the page asks setTimeout for (20 seconds and over). Nothing else is changed.
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTPHOTO_ROOT || __dirname);
const PORT = Number(process.env.NEXTPHOTO_PORT || 8796);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const ONLY = process.env.NEXTPHOTO_ONLY ? new RegExp(process.env.NEXTPHOTO_ONLY) : null;
const { sleep, until, text } = K;

/* what the server does with each upload, by the name in the picture; every other request goes as it came */
const UPLOADS = `
import base64, io
T = S.TOLD = {"how": {}, "seen": [], "at": [], "who": [], "no": {}, "nobytes": "", "failed": []}
real, real_get = S.Handler.do_POST, S.Handler.do_GET
def person(self): return (self.headers.get("Authorization") or "").replace("Bearer ", "").split(".")[0]
def do_GET(self): return self._drop() if T["no"].get(person(self)) else real_get(self)
def as_it_came(self, body):
    kept, self.rfile = self.rfile, io.BytesIO(body)
    try: real(self)
    finally: self.rfile = kept
def do_POST(self):
    body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
    if self.path.split("?")[0] != "/upload":
        if T["nobytes"] and person(self) == T["nobytes"] and b"data:image" in body:
            T["failed"].append([r.get("id") for r in json.loads(body)["records"]])
            return self._send(500, {"error": "told to fail by the check"})
        if T["no"].get(person(self)): return self._drop()
        return as_it_came(self, body)
    try: name = base64.b64decode(json.loads(body)["data"].partition(",")[2]).partition(b"photo:")[2].partition(b";")[0].decode() or "?"
    except Exception: name = "?"
    T["seen"].append(name); T["at"].append([name, time.time()])
    T["who"].append([name, person(self)])
    while T["how"].get(name) == "slow": time.sleep(0.05)
    how = T["how"].get(name)
    if how == "hang":
        while T["how"].get(name) == "hang": time.sleep(0.05)
        return self._drop()
    if how == "cut": return self._drop()
    if how == "fail": return self._send(500, {"error": "told to fail by the check"})
    if how == "store": return self._send(503, {"error": "photo storage unavailable on the server", "storage": True})
    as_it_came(self, body)
S.Handler.do_POST, S.Handler.do_GET = do_POST, do_GET
c = S.db(); rev = S._base_rev(c)
for i in range(6):
    rev = S._upsert_record(c, "buses", "b-ph-%d" % i, {"id": "b-ph-%d" % i, "regNo": "XX00 PH 000%d" % i, "model": "Test", "status": "active"}, S.now_ms(), rev)
rev = S._upsert_record(c, "drivers", "d-ph-1", {"id": "d-ph-1", "name": "Test Person", "crewRole": "driver", "status": "active", "docs": {"license": {"number": "TEST-0001"}}}, S.now_ms(), rev)
rev = S._upsert_record(c, "parts", "p-ph-1", {"id": "p-ph-1", "name": "Test Part", "qty": 5, "min": 1, "unitCost": 100}, S.now_ms(), rev)
c.commit(); c.close()
`;
const HURRY = () => {
  const real = window.setTimeout;
  window.__hurry = 1;
  window.setTimeout = function (fn, ms) { const a = Array.prototype.slice.call(arguments); if (ms >= 20000) a[1] = ms / window.__hurry; return real.apply(window, a); };
};
/* a JPEG by its first bytes, `kb` big, with its name in it */
const picture = (name, kb) => 'data:image/jpeg;base64,' + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('photo:' + name + ';'), Buffer.alloc((kb || 1) * 768, 7)]).toString('base64');

/* A record saved as the screens save one with photos: marked as this phone's in the write, listed for upload after it
   (`poll`: with whole ticks of the sync landing between the two, as one may; one already running is let end). */
const save = (page, store, rec, field, photos, poll) => page.evaluate(async (a) => {
  const c = App.context(false), rec2 = Object.assign({ createdAt: c.now() }, a.rec);
  if (a.field === 'billPhoto') rec2.billPhoto = a.photos[0]; else if (a.field) { rec2[a.field] = a.photos; a.photos.forEach((p) => Sync.markTaken(rec2, a.field, p)); }
  await c.write(a.store, rec2);
  for (let i = 0; a.poll && i < 5; i++) { await Sync.tick(); await new Promise((r) => setTimeout(r, 100)); }
  (a.photos || []).forEach((p) => Sync.queuePhoto(a.store, rec2.id, a.field, p));
  return true;
}, { store, rec, field, photos, poll: !!poll });
const job = (id, bus, more) => Object.assign({ id, busId: 'b-ph-' + bus, problem: 'Test fault', status: 'open', priority: 'medium', assignees: [], beforePhotos: [] }, more);
const bill = (id, no) => ({ id, supplier: 'Test Supplier', vendorId: null, billNo: no, billPhoto: '', amount: 100, items: 'Test Part x1', lines: [{ partId: 'p-ph-1', qty: 1, cost: 100 }], paymentStatus: 'pending', paidAt: null, paidBy: null, at: Date.now() });
const links = (l) => Array.isArray(l) && l.length > 0 && l.every((p) => /\/uploads\/[0-9a-f]{32}\.jpg$/.test(p));
const inside = (rec) => JSON.stringify(rec || null).indexOf('data:image') >= 0;
const left = (page) => page.evaluate(() => { const i = Sync.info(); return JSON.stringify({ pending: i.pending, photos: i.photosPending, status: i.status }); });

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir, build: K.sha('aa') }).start();
  await s.py(UPLOADS);
  const how = (name, what) => s.py('S.TOLD["how"][' + JSON.stringify(name) + '] = ' + JSON.stringify(what || '') + '\n');
  const line = (uid, up) => s.py('S.TOLD["no"][' + JSON.stringify(uid) + '] = ' + (up ? 0 : 1) + '\n');
  const tries = async (name) => (await s.py('out["n"] = S.TOLD["seen"].count(' + JSON.stringify(name) + ')')).n;
  const phone = async (uid, pin) => {
    const dev = await K.device(browser, ORIGIN, K.PHONE);
    await dev.addInitScript(HURRY);
    const p = await K.pageOn(dev);
    await p.goto(ORIGIN + '/next/'); await K.signIn(p, uid, pin); await K.synced(p);
    return p;
  };
  /* Signed out, the pad is still the last person's: "Not you?", "Someone else" where others have signed in here before,
     then the next one's face and PIN. Not before the last sign-in has played out: it ends by emptying the gate. */
  const next = async (p, uid) => {
    await p.waitForFunction(() => document.getElementById('gate').hidden);
    await p.evaluate(() => { App.signOut(); return true; });
    await p.click('.si [data-act="notme"]');
    await p.waitForSelector('.k-sheet [data-act="else"], .si [data-act="face"]');
    if (await p.$('.k-sheet [data-act="else"]')) await p.click('.k-sheet [data-act="else"]');
    await K.signIn(p, uid);
    return K.synced(p, 20000).then(() => true, () => false);
  };
  const scene = async (name, work) => {
    if (ONLY && !ONLY.test(name)) return;
    try { await work(); } catch (e) { check(name + ' ran to its end', false, (e && e.stack) || String(e)); }
  };
  const quiet = (p) => { const w = K.threw(p); return w.length ? w : null; };

  await Promise.all([
    scene('P1', async () => {
      const p = await phone('u-owner');
      await how('one', 'hang'); await how('bill', 'hang');
      await save(p, 'jobcards', job('j-p1-photo', 0), 'beforePhotos', [picture('one')]);
      check('P1 an upload is under way and gets no answer (the check runs what it names)', await until(async () => (await tries('one')) === 1, 8000));
      const t0 = Date.now();
      await save(p, 'purchases', bill('pur-p1', 'PH-1'), 'billPhoto', [picture('bill')]);
      await save(p, 'jobcards', job('j-p1-plain', 1));
      await p.evaluate(async () => { const c = App.context(false), x = await DB.get('parts', 'p-ph-1'); x.min = 9; await c.write('parts', x); return true; });
      await s.py('c = S.db(); S._upsert_record(c, "buses", "b-ph-5", {"id": "b-ph-5", "regNo": "XX00 PH 0005", "model": "Changed elsewhere", "status": "active"}, S.now_ms(), S._base_rev(c)); c.commit(); c.close()');
      const out = await until(async () => !!(await s.rec('jobcards', 'j-p1-plain')) && ((await s.rec('parts', 'p-ph-1')) || {}).min === 9, 10000);
      const outMs = Date.now() - t0;
      check('P1 two saves made while it hangs are on the server within 10 s', out, 'after ' + outMs + ' ms: ' + (await left(p)));
      const came = await until(() => p.evaluate(async () => ((await DB.get('buses', 'b-ph-5')) || {}).model === 'Changed elsewhere'), 10000);
      check('P1 ...and what somebody else changed is on this phone', came, await left(p));
      const card = await until(() => s.rec('jobcards', 'j-p1-photo'), 12000);
      check('P1 the job card itself has gone too, without its picture', !!card && !inside(card) && !(card.beforePhotos || []).length, card ? { beforePhotos: String(card.beforePhotos).slice(0, 60) } : await left(p));
      const told = await p.evaluate(() => { App.sheet('profile'); return true; }) && await until(async () => /waiting to send/.test(await text(p, '.k-sheet[data-sheet="profile"]')), 6000);
      check('P1 the profile says what waits: the card whose picture is on its way, and the bill', told && /\b2 waiting to send/.test(await text(p, '.k-sheet[data-sheet="profile"]')), (await text(p, '.k-sheet[data-sheet="profile"]')).replace(/\n/g, ' / ').slice(0, 400) + ' ' + (await left(p)));
      await sleep(Math.max(0, 9000 - (Date.now() - t0)));        // two ticks and more since the bill was saved
      check('P1 the bill waits for its picture\'s link: it has not gone with the picture inside it', !(await s.rec('purchases', 'pur-p1')), inside(await s.rec('purchases', 'pur-p1')) ? 'it went with the bytes' : 'it went');
      check('P1 one upload is out at a time, however many ticks have gone by', (await tries('one')) === 1 && (await tries('bill')) === 0, { one: await tries('one'), bill: await tries('bill') });
      await how('one'); await how('bill');
      const all = await until(async () => links((await s.rec('jobcards', 'j-p1-photo') || {}).beforePhotos) && links([(await s.rec('purchases', 'pur-p1') || {}).billPhoto]), 20000);
      const here = await p.evaluate(async () => [(await DB.get('jobcards', 'j-p1-photo')).beforePhotos, (await DB.get('purchases', 'pur-p1')).billPhoto]);
      check('P1 the line back, the card has its picture as a link and so has the bill, on the server and here', all && links(here[0]) && here[0].length === 1 && links([here[1]]) && await K.sent(p, 10000), await left(p));
      check('P1 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P2', async () => {
      const p = await phone('u-owner');
      await p.evaluate(() => { window.__hurry = 20; return true; });          // a minute's standing still is three seconds here
      await how('never', 'hang'); await how('broken', 'fail');
      await save(p, 'jobcards', job('j-p2-never', 1), 'beforePhotos', [picture('never')]);
      check('P2 the first picture is on its way and gets no answer', await until(async () => (await tries('never')) === 1, 8000));
      await save(p, 'jobcards', job('j-p2-broken', 2), 'beforePhotos', [picture('broken')]);
      await save(p, 'jobcards', job('j-p2-good', 3), 'beforePhotos', [picture('good')]);
      await save(p, 'buses', { id: 'b-ph-4', regNo: 'XX00 PH 0004', model: 'Test', status: 'active', photos: [] }, 'photos', [picture('good2')]);
      const went = await until(async () => links((await s.rec('jobcards', 'j-p2-good') || {}).beforePhotos) && links((await s.rec('buses', 'b-ph-4') || {}).photos), 25000);
      check('P2 the pictures of two other records reach the server while one gets no answer and one is failed', went, { never: await tries('never'), broken: await tries('broken'), good: await tries('good'), good2: await tries('good2'), left: await left(p) });
      check('P2 the two that did not go are tried again later', await until(async () => (await tries('never')) >= 2 && (await tries('broken')) >= 2, 20000), { never: await tries('never'), broken: await tries('broken') });
      const at = (await s.py('out["at"] = [t for n, t in S.TOLD["at"] if n == "broken"]')).at;
      check('P2 ...not at every tick: a quarter of a minute after the first try', at[1] - at[0] > 14, at.map((t) => Math.round((t - at[0]) * 10) / 10));
      await p.setOffline(true);
      await how('never'); await how('broken');
      await p.setOffline(false);
      check('P2 the signal back, they go at once and wait for no turn of theirs', await until(async () => links((await s.rec('jobcards', 'j-p2-never') || {}).beforePhotos) && links((await s.rec('jobcards', 'j-p2-broken') || {}).beforePhotos), 9000), await left(p));
      check('P2 the two good ones were sent once each', (await tries('good')) === 1 && (await tries('good2')) === 1, { good: await tries('good'), good2: await tries('good2') });
      check('P2 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P3', async () => {
      const p = await phone('u-owner');
      await p.evaluate(() => { window.__hurry = 20; return true; });
      await p.slowUpload(8000);                                               // eight thousand bytes a second
      const t0 = Date.now();
      await save(p, 'jobcards', job('j-p3', 4), 'beforePhotos', [picture('slow', 90)]);
      await sleep(3000);
      await save(p, 'jobcards', job('j-p3-plain', 4));
      check('P3 a save made while the picture crawls goes at once', await until(() => s.rec('jobcards', 'j-p3-plain'), 9000), await left(p));
      const up = await until(async () => links((await s.rec('jobcards', 'j-p3') || {}).beforePhotos), 45000);
      const took = Date.now() - t0;
      check('P3 a 90 KB picture on a line of 8 KB a second gets there, in one try', up && (await tries('slow')) === 1, { up, tries: await tries('slow'), ms: took, left: await left(p) });
      check('P3 ...and it took longer than an upload may stand still (the check runs what it names)', took > 9000, took + ' ms');
      // A minute of standing still is three seconds here, and the time 120 KB takes at 2 KB a second another three.
      await p.slowUpload(0); await how('taken', 'slow');
      await save(p, 'jobcards', job('j-p3-taken', 4), 'beforePhotos', [picture('taken', 90)]);
      const began = await until(async () => (await tries('taken')) === 1, 8000);
      await sleep(4300); await how('taken');
      check('P3 a picture the system took whole at once is given the time its bytes need', began && await until(async () => links((await s.rec('jobcards', 'j-p3-taken') || {}).beforePhotos), 9000) && (await tries('taken')) === 1, { tries: await tries('taken'), left: await left(p) });
      check('P3 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P4', async () => {
      const p = await phone('u-owner');
      await how('his', 'hang');
      await save(p, 'jobcards', job('j-p4-his', 2), 'beforePhotos', [picture('his')]);
      check('P4 the first person\'s picture is on its way and gets no answer', await until(async () => (await tries('his')) === 1, 8000));
      check('P4 the next person on the phone signs in, and their records come', await next(p, 'u-store'), await left(p));
      const t0 = Date.now();
      await save(p, 'purchases', bill('pur-p4', 'PH-4'), 'billPhoto', [picture('theirs')]);
      await p.evaluate(async () => { const c = App.context(false), now = c.now(); await c.write('attendance', { id: 'att-p4', userId: 'u-store', type: 'in', at: now }); return true; });
      const theirs = await until(async () => links([(await s.rec('purchases', 'pur-p4') || {}).billPhoto]) && !!(await s.rec('attendance', 'att-p4')), 12000);
      check('P4 ...they save, and it is on the server with its picture', theirs, 'after ' + (Date.now() - t0) + ' ms: ' + (await left(p)));
      const who = (await s.py('out["who"] = S.TOLD["who"]')).who;
      check('P4 nothing of the first person\'s went under the next one\'s name', !who.some((w) => w[0] === 'his' && w[1] !== 'u-owner') && !who.some((w) => w[0] === 'theirs' && w[1] !== 'u-store'), who);
      check('P4 the next person\'s copy knows nothing of the first one\'s picture', await p.evaluate(() => Sync.info().photosPending === 0), await left(p));
      await how('his');
      await next(p, 'u-owner');
      const his = await until(async () => links((await s.rec('jobcards', 'j-p4-his') || {}).beforePhotos), 15000);
      check('P4 the first person back, their picture goes', his && (await s.rec('jobcards', 'j-p4-his')).beforePhotos.length === 1 && await K.sent(p, 8000), await left(p));
      check('P4 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P5', async () => {
      const p = await phone('u-owner');
      await how('full', 'store'); await how('cut', 'cut');
      await save(p, 'purchases', bill('pur-p5-cut', 'PH-51'), 'billPhoto', [picture('cut')], true);
      check('P5 a poll landing between a bill\'s saving and the listing of its picture does not send the picture in it', !(await s.rec('purchases', 'pur-p5-cut')), 'it went' + (inside(await s.rec('purchases', 'pur-p5-cut')) ? ', bytes and all' : ''));
      await save(p, 'purchases', bill('pur-p5-full', 'PH-5'), 'billPhoto', [picture('full')]);
      await save(p, 'jobcards', job('j-p5', 3));
      check('P5 a save beside them goes at once', await until(() => s.rec('jobcards', 'j-p5'), 10000), await left(p));
      const went = await until(() => s.rec('purchases', 'pur-p5-full'), 15000);
      check('P5 the server has no place for the picture: the bill goes with it inside, as the contract has it', !!went && inside(went), went ? 'without it' : await left(p));
      const again = await until(async () => (await tries('cut')) >= 2, 12000);
      check('P5 a bill whose upload is cut off on the way is tried again, and waits for its link', again && !(await s.rec('purchases', 'pur-p5-cut')), { tries: await tries('cut'), there: !!(await s.rec('purchases', 'pur-p5-cut')) });
      await how('cut');
      check('P5 ...and goes with it', await until(async () => links([(await s.rec('purchases', 'pur-p5-cut') || {}).billPhoto]), 15000), await left(p));
      await how('gone', 'slow');
      await save(p, 'buses', { id: 'b-ph-3', regNo: 'XX00 PH 0003', model: 'Test', status: 'active', photos: [] }, 'photos', [picture('gone')]);
      const flying = await until(async () => (await tries('gone')) === 1, 8000);
      const gone = await p.evaluate(() => Sync.discard('buses|b-ph-3')) && await until(() => p.evaluate(async () => !!(await DB.get('buses', 'b-ph-3'))), 9000);
      await how('gone');                                                       // the server's own copy of the bus is back by now
      await sleep(5000);
      check('P5 a change thrown away while its picture is on its way stays thrown away, on the server and here', flying && gone && !((await s.rec('buses', 'b-ph-3')).photos || []).length
        && await p.evaluate(async () => { const b = await DB.get('buses', 'b-ph-3'); return !!b && !(b.photos || []).length; }), { flying, gone, there: String((await s.rec('buses', 'b-ph-3')).photos).slice(0, 80) });
      check('P5 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P6', async () => {
      const p = await phone('u-sup');
      const pause = () => p.evaluate(() => { const k = Object.keys(localStorage).filter((x) => /syncPauseUntil/i.test(x))[0]; return k ? Number(localStorage.getItem(k)) - Date.now() : 0; });
      await how('heavy', 'slow');
      await save(p, 'jobcards', job('j-p6', 1), 'beforePhotos', [picture('heavy')]);
      const up = await until(async () => (await tries('heavy')) === 1, 8000);
      await line('u-sup', false);
      await save(p, 'jobcards', job('j-p6-plain', 2));
      const waits = await until(async () => (await pause()) > 10000, 40000);
      check('P6 the sync has run up a back-off of ten seconds and more beside a picture on its way (the check runs what it names)', up && waits && (await tries('heavy')) === 1, { up, pause: await pause(), left: await left(p) });
      await line('u-sup', true); await how('heavy');
      check('P6 the picture through, both cards are on the server at once, the picture on its own', await until(async () => !!(await s.rec('jobcards', 'j-p6-plain')) && links((await s.rec('jobcards', 'j-p6') || {}).beforePhotos), 5000), { pause: await pause(), left: await left(p) });
      check('P6 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P7', async () => {
      const p = await phone('u-store');
      const failed = async () => (await s.py('out["f"] = S.TOLD["failed"]')).f;
      const mark = (id) => save(p, 'attendance', { id, userId: 'u-store', type: 'in', at: Date.now() });
      await how('big', 'slow'); await s.py('S.TOLD["nobytes"] = "u-store"');
      await save(p, 'purchases', bill('pur-p7', 'PH-7'), 'billPhoto', [picture('big')]);
      await until(async () => (await tries('big')) >= 1, 8000);
      await line('u-store', false);                                            // both on the list when the line is back
      await mark('att-p7-1'); await how('big', 'store'); await sleep(800);
      await line('u-store', true); await p.evaluate(() => window.dispatchEvent(new Event('online')));
      const lost = await until(async () => (await failed()).length >= 1, 15000);
      check('P7 a bill that has to carry its picture went, alone, and did not get through', lost && (await failed())[0].join() === 'pur-p7' && !!(await s.rec('attendance', 'att-p7-1')), await failed());
      await mark('att-p7-2');
      check('P7 what is saved after it goes all the same', await until(() => s.rec('attendance', 'att-p7-2'), 12000), await left(p));
      await mark('att-p7-3');
      const third = await until(() => s.rec('attendance', 'att-p7-3'), 8000);
      await sleep(6000);                                                       // and ticks with nothing else to send
      check('P7 the bill is not sent over and over meanwhile', third && (await failed()).length === 1, await failed());
      await how('big');
      check('P7 the server able to keep pictures again, the bill goes with its link', await until(async () => links([(await s.rec('purchases', 'pur-p7') || {}).billPhoto]), 25000), await left(p));
      check('P7 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('P8', async () => {
      const who = await s.addLogins(['crewmanager', 'office']);
      const [p, m] = await Promise.all([phone(...who.crewmanager), phone(...who.office)]);
      const paper = async () => (((await s.rec('drivers', 'd-ph-1')) || {}).docs || {}).aadhaar || {};
      const top = (rec) => Object.keys(rec || {}).filter((k) => /^docs./.test(k));
      await how('?', 'slow');                                                  // the page draws a chosen picture again: no name in it
      await p.evaluate(() => { App.sheet('crewDoc', { crewId: 'd-ph-1', kind: 'aadhaar' }); return true; });
      await p.waitForSelector('#cr-docphoto');
      await p.evaluate(async () => {
        const c = document.createElement('canvas'); c.width = 60; c.height = 40; c.getContext('2d').fillRect(5, 5, 20, 20);
        const file = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], 'paper.png', { type: 'image/png' });
        const d = new DataTransfer(), i = document.querySelector('#cr-docphoto'); d.items.add(file); i.files = d.files;
        i.dispatchEvent(new Event('change', { bubbles: true })); return true;
      });
      await p.waitForSelector('.ct-slot-has');
      await p.click('.k-sheet[data-sheet="crewDoc"] [data-act="crSave"]');
      const saved = await until(() => p.evaluate(async () => /^data:/.test((((await DB.get('drivers', 'd-ph-1')).docs || {}).aadhaar || {}).photo || '')), 6000);
      await sleep(9000);                                                       // two ticks and more
      check('P8 a paper saved before its photo is up waits for the link (the check runs what it names)', saved && (await tries('?')) >= 1 && !(await paper()).at, { saved, tries: await tries('?'), sent: inside(await paper()) ? 'with the bytes' : JSON.stringify(await paper()) });
      await p.evaluate(async () => { window.__was = await DB.get('drivers', 'd-ph-1'); return true; });
      await how('?');
      const up = await until(async () => links([(await paper()).photo]), 15000), rec = await s.rec('drivers', 'd-ph-1');
      check('P8 its photo up, the paper on the server holds the link and no bytes', up && !inside(rec) && (rec.docs.license || {}).number === 'TEST-0001', { photo: String((await paper()).photo).slice(0, 40), beside: top(rec), left: await left(p) });
      check('P8 ...and nothing is written beside the papers', !!rec && !top(rec).length, top(rec));
      await K.synced(m);
      const seen = await until(() => m.evaluate(async () => { const r = await DB.get('drivers', 'd-ph-1'); return r && r._redacted ? JSON.stringify(r) : ''; }), 9000);
      check('P8 the office is sent the person, not the paper nor its photo\'s link', /Test Person/.test(seen) && !/uploads|docs/.test(seen), seen || 'no record');
      await p.evaluate(async () => { const c = App.context(false), r = window.__was; r.bloodGroup = 'O+'; r.updatedAt = c.now(); await c.write('drivers', r); return true; });
      const over = await until(async () => ((await s.rec('drivers', 'd-ph-1')) || {}).bloodGroup === 'O+', 12000);
      check('P8 a save made from a copy older than the link does not bring the bytes back', over && links([(await paper()).photo]) && !inside(await s.rec('drivers', 'd-ph-1')), { over, photo: String((await paper()).photo).slice(0, 40) });
      await how('dropped', 'slow');
      await p.evaluate(async (pic) => {
        const c = App.context(false), r = await DB.get('drivers', 'd-ph-1'), put = (d) => { r.docs = Object.assign({}, r.docs, d); r.updatedAt = c.now(); return c.write('drivers', r); };
        await put({ pan: { photo: pic, at: c.now() } }); Sync.queuePhoto('drivers', 'd-ph-1', 'docs.pan.photo', pic); return true;
      }, picture('dropped'));
      const flies = await until(async () => (await tries('dropped')) === 1, 8000);
      await p.evaluate(async () => { const c = App.context(false), r = await DB.get('drivers', 'd-ph-1'); delete r.docs.pan; r.bloodGroup = 'A+'; r.updatedAt = c.now(); await c.write('drivers', r); return true; });
      await how('dropped');
      const done = await until(async () => ((await s.rec('drivers', 'd-ph-1')) || {}).bloodGroup === 'A+' && await K.sent(p, 500), 12000);
      check('P8 a paper taken off while its photo is on its way is not brought back by it, and nothing waits for it', flies && done && !((await s.rec('drivers', 'd-ph-1')).docs || {}).pan && !top(await s.rec('drivers', 'd-ph-1')).length, { flies, done, left: await left(p) });
      check('P8 nothing went wrong on the page', !quiet(p) && !quiet(m), quiet(p) || quiet(m));
    }),
  ]);
});
