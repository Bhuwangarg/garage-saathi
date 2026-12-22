/* A photo taken over a sheet that is drawn again meanwhile, in a real Chrome against the real server, with the browser's
 * own file chooser standing in for the camera (next_cdp.js page.camera).
 *
 * The camera covers the page for as long as somebody takes over a photo. The sheet under it was drawn again in that time
 * by the photo before it landing, the browser handed the new picture to the box the camera had been opened from, and that
 * box was no longer on the page: the photo was gone without a word (22 Dec 2026). Three things of the gate check need a
 * photo each, and a job card needs two before and two after, so on a slow line it happened most nights.
 *   C1  gate check: the second photo, taken while the first is still going up, is on the check, on the sheet and on the
 *       server
 *   C2  gate check: a note half typed when a photo lands keeps its words and the cursor, and typing goes on in it
 *   C3  job card on the phone and at the desk: two after photos taken one after the other are both on it, once each
 *   C4  a new job card's form: the same two photos, and what was typed in it stays
 *   C5  a sheet drawn again and then closed while the camera was open: the photo is still on the card it was taken for
 *
 * Run: node test_next_camera_browser.js        (exits non-zero on any failure)
 * Env: NEXTCAM_PORT  port for the server (default 8797; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTCAM_ROOT  the tree under test, by default this one: on one from before next/kit.js watched the box, C1, C3 and
 *                    C4 are red
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTCAM_ROOT || __dirname);
const PORT = Number(process.env.NEXTCAM_PORT || 8797);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const BUS = 'b-cam-1';

/* a bus with a driver, two job cards on it, and an upload that takes as long as it is told */
const SEED = `
S.SLOW = {"s": 0}
real = S.Handler.do_POST
def do_POST(self):
    if self.path.split("?")[0] == "/upload" and S.SLOW["s"]: time.sleep(S.SLOW["s"])
    return real(self)
S.Handler.do_POST = do_POST
c = S.db(); rev = S._base_rev(c); now = S.now_ms()
rev = S._upsert_record(c, "buses", "${BUS}", {"id": "${BUS}", "regNo": "XX00 CM 0001", "model": "Test", "status": "active", "odometer": 100000}, now, rev)
rev = S._upsert_record(c, "drivers", "d-cam-1", {"id": "d-cam-1", "name": "Test Driver", "crewRole": "driver", "status": "active", "busId": "${BUS}", "driverSlot": 1, "docs": {}}, now, rev)
for n in ("phone", "desk"):
    rev = S._upsert_record(c, "jobcards", "j-cam-" + n, {"id": "j-cam-" + n, "busId": "${BUS}", "problem": "Brake noise", "priority": "medium", "type": "general", "status": "open",
        "assignedTo": "", "assignees": [], "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now, "createdBy": "u-sup"}, now, rev)
c.commit(); c.close()`;

/* The page takes a second to open a picture: what a slow phone does with a large one. */
const SLOW_PICTURE = `(() => { const real = window.URL.createObjectURL; window.__slow = 0;
  const set = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: set.get, set(v) {
    if (window.__slow && String(v).indexOf('blob:') === 0) { setTimeout(() => set.set.call(this, v), window.__slow); return; }
    set.set.call(this, v); } }); return true; })()`;

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const phone = await K.pageOn(await K.device(browser, ORIGIN, K.PHONE));
  const desk = await K.pageOn(await K.device(browser, ORIGIN, K.DESK));
  await Promise.all([phone, desk].map(async (p) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, 'u-sup'); await K.synced(p); await p.evaluate(SLOW_PICTURE); }));

  const pics = [];
  for (const colour of ['#c33', '#3c3', '#33c']) {
    const b64 = await phone.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png').split(',')[1]; }, colour);
    pics.push(path.join(dir, 'p' + pics.length + '.png'));
    fs.writeFileSync(pics[pics.length - 1], Buffer.from(b64, 'base64'));
  }
  const p = phone;

  /* ---- the gate check */
  const lab = (k) => 'label:has(> [data-gphoto="' + k + '"])';
  const items = () => p.evaluate((b) => { const c = S.cache.gatechecks.filter((x) => x.busId === b)[0]; return c ? c.items : {}; }, BUS);
  const photoOf = async (k) => ((await items())[k] || {}).photo;
  await p.evaluate((b) => { App.sheet('gate', { busId: b }); return true; }, BUS);
  await p.waitForSelector(lab('selfie'));
  await (await p.camera(lab('selfie'))).take(pics[0]);
  await p.waitForSelector('[data-act="gStart"]:not([aria-disabled="true"])', { timeout: 10000 });
  await p.click('[data-act="gStart"]');
  await p.waitForSelector(lab('ac'), { timeout: 10000 });
  await s.py('S.SLOW["s"] = 2');
  await (await p.camera(lab('ac'))).take(pics[1]);
  const second = await p.camera(lab('blankets'));
  await until(() => photoOf('ac'), 9000);
  await sleep(200);
  await second.take(pics[2]);
  await until(() => photoOf('blankets'), 9000);
  const both = await items();
  const urls = ['ac', 'blankets'].map((k) => (both[k] || {}).photo || '');
  const shown = await p.evaluate(() => Array.from(document.querySelectorAll('[data-sheet] img')).map((i) => i.getAttribute('src') || ''));
  check('C1 gate check: the photo taken while the one before was still going up is on the check, and on the sheet',
    urls[0] && urls[1] && urls[0] !== urls[1] && urls.every((u) => shown.indexOf('/photos/' + u.split('/').pop()) >= 0), { urls, shown });   // asked of the server by name (Kit.pic)
  const stored = async () => (await s.py(`c = S.db(); out["items"] = [json.loads(r[0]).get("items") or {} for r in c.execute("SELECT data FROM records WHERE store='gatechecks'").fetchall() if '"${BUS}"' in r[0]]; c.close()`)).items[0] || {};
  const onServer = await until(async () => { const it = await stored(); return (it.ac || {}).photo && (it.blankets || {}).photo ? it : null; }, 15000);
  check('C1 gate check: both reach the server', onServer && onServer.ac.photo === urls[0] && onServer.blankets.photo === urls[1], onServer);

  await p.click('[data-act="gItem"][data-args="tyres:fail"]');
  await p.waitForSelector('[data-gnote="tyres"]');
  await (await p.camera(lab('cabin'))).take(pics[0]);
  await p.click('[data-gnote="tyres"]');
  await p.type('[data-gnote="tyres"]', 'worn to the wire');
  await p.evaluate(() => { document.querySelector('[data-gnote="tyres"]').setSelectionRange(4, 4); return true; });
  await until(() => photoOf('cabin'), 9000);
  await sleep(300);
  const note = await p.evaluate(() => { const t = document.querySelector('[data-gnote="tyres"]'); return { v: t && t.value, in: document.activeElement === t, at: t && t.selectionStart }; });
  check('C2 gate check: a note half typed when a photo lands keeps its words and the cursor where it was', note.v === 'worn to the wire' && note.in && note.at === 4, note);
  await p.evaluate(() => { document.activeElement.blur(); return true; });
  check('C2 gate check: and it is saved', await until(async () => ((await items()).tyres || {}).note === 'worn to the wire', 5000), (await items()).tyres);
  await s.py('S.SLOW["s"] = 0');

  /* ---- the job card, on the phone and at the desk */
  for (const [where, page] of [['phone', phone], ['desk', desk]]) {
    const id = 'j-cam-' + where;
    const after = () => page.evaluate((x) => (S.cache.jobcards.filter((r) => r.id === x)[0] || {}).afterPhotos || [], id);
    const box = 'label:has(> [data-photo="afterPhotos"])';
    await page.evaluate((x) => { App.sheet('job', { id: x }); return true; }, id);
    await page.waitForSelector(box, { timeout: 8000 });
    await page.evaluate(() => { window.__slow = 1000; return true; });
    await (await page.camera(box)).take(pics[0]);
    const next = await page.camera(box);
    await until(async () => (await after()).length === 1, 9000);
    await sleep(300);
    await next.take(pics[1]);
    await until(async () => (await after()).length > 1, 6000);
    await sleep(1500);
    const got = await after();
    check('C3 job card, ' + where + ': two after photos taken one after the other are both on it, once each', got.length === 2 && got[0] !== got[1], got.map((x) => String(x).slice(0, 60)));
    await page.evaluate(() => { window.__slow = 0; return true; });
  }

  /* ---- a new job card's form */
  await p.evaluate((b) => { App.sheet('newJob', { busId: b }); return true; }, BUS);
  const form = '[data-sheet="newJob"]';
  const add = form + ' label:has(> [data-photo])';
  await p.waitForSelector(add, { timeout: 8000 });
  await p.evaluate(() => { window.__slow = 1000; return true; });
  await (await p.camera(add)).take(pics[0]);
  const more = await p.camera(add);
  await p.waitForSelector(form + ' img.fl-thumb', { timeout: 9000 });
  await sleep(300);
  await more.take(pics[1]);
  await sleep(1800);
  const thumbs = await p.evaluate((f) => document.querySelectorAll(f + ' img.fl-thumb').length, form);
  check('C4 new job card: both photos are on the form, once each', thumbs === 2, { thumbs });
  await p.evaluate(() => { window.__slow = 0; return true; });

  /* ---- a sheet drawn again, and then closed, under the camera */
  await p.goto(ORIGIN + '/next/');
  await K.inside(p); await K.synced(p); await p.evaluate(SLOW_PICTURE);
  const card = 'label:has(> [data-photo="beforePhotos"])', taken = () => p.evaluate(() => (S.cache.jobcards.filter((r) => r.id === 'j-cam-phone')[0] || {}).beforePhotos || []);
  await p.evaluate(() => { App.sheet('job', { id: 'j-cam-phone' }); window.__slow = 1000; return true; });
  await p.waitForSelector(card, { timeout: 8000 });
  await (await p.camera(card)).take(pics[0]);
  const late = await p.camera(card);
  await until(async () => (await taken()).length === 1, 9000);
  await p.evaluate(() => { history.back(); return true; });
  const shut = await until(() => p.evaluate(() => !document.querySelector('[data-sheet="job"]')), 5000);
  await late.take(pics[2]);
  await until(async () => (await taken()).length > 1, 6000);
  await sleep(1300);
  check('C5 a sheet closed while the camera was open: the photo is on the card it was taken for, once', shut && (await taken()).length === 2, { shut, n: (await taken()).length });

  const wrong = K.threw(phone).concat(K.threw(desk));
  check('nothing went wrong on either page', !wrong.length, wrong);
});
