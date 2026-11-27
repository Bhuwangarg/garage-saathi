/* Garage Saathi v2 -- round 3, returned: a phone camera's photo onto a job card, in a REAL Chrome against the REAL
 * server, with the upload limit the live site has (MAX_UPLOAD_MB=4).
 *   evidence/round3-check/RETURN-ORDER.md, point 1: "A photo from a phone camera cannot be put on a card."
 * Run: node test_v2_phone_photos_browser.js     Exits non-zero on any failure.
 *
 *   1. Four 12-megapixel pictures of over 4 MB, two before and two after, then Close: all four on the card at once,
 *      the card closes, and the server holds four links, each stored file under 200 KB and 900 px on its longest side.
 *   2. The same with no signal while the four are taken and Close is pressed, then signal.
 *   3. Thirty photos with no signal: none lost -- the phone's small storage either never refuses, or the person is
 *      told in words, once, when it does; with signal all thirty reach the server.
 *   4. A photo the server refuses (one queued as a build before this one queued it: not a JPEG): the next photo still
 *      uploads, the refused one is not tried again, and its tile says so.
 * The pictures are made by the page's own canvas in the run's folder (v2_browser_kit.js bigPhoto), never kept here.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses, the page's own file chooser); the page is READ from script, except in 4,
 * where the refused photo is put on the card and the waiting list from script, as an older build left it.
 *
 * RED ON THE COMMIT THIS STARTED FROM: git archive 098fe5b | tar -x -C <dir> && V2PHOTO_ROOT=<dir> V2PHOTO_KEEPGOING=1
 * node test_v2_phone_photos_browser.js. Knobs: V2PHOTO_PORT, V2PHOTO_ROOT, V2PHOTO_ONLY, V2PHOTO_KEEPGOING, CHROME_BIN,
 * PYTHON. No PIN is printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js).
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
for i in range(1, 6):
    rec("buses", "b-p-%02d" % i, {"regNo": "RJ14 PH %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 362000 + i, "serviceIntervalKm": 10000})
for k, bus in (("on", 2), ("off", 3), ("many", 4), ("ref", 5)):
    rec("jobcards", "j-p-" + k, {"busId": "b-p-%02d" % bus, "problem": "Photos " + k, "priority": "medium", "status": "in-progress",
        "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
        "createdAt": now - 7200000})
`;

const K = kit({ prefix: 'V2PHOTO', tag: 'photo', root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE,
  env: { MAX_UPLOAD_MB: '4' } });
const { check, device, signIn, go, sleep, assert, fail, sees, noteSaid } = K;
const D = {};

const links = (c) => [].concat(c.beforePhotos || [], c.afterPhotos || []);
// A link the server gave: it answers with its own address in front (https://<host>/uploads/<name>.jpg).
const hosted = (c) => links(c).filter((u) => !/^data:/.test(String(u)) && /\/uploads\/[^/]+$/.test(String(u)));
const tiles = (t, which) => t.eval('(function(){ var g = document.querySelectorAll(".jc-photos .photos")[' + which + ']; return g ? g.querySelectorAll("button.photo").length : -1; })()');

async function openCard(t, id) {
  if (!(await t.eval('Router.current().id === "jobs"'))) await go(t, 'jobs');
  await t.pressFor('[data-filter="open"]', '!!document.querySelector(\'.jb-list [data-card="' + id + '"]\')', 'the Open tab');
  await t.press('.jb-list [data-card="' + id + '"]', 'the card ' + id);
  await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector(\'.jc-actions [data-act="jobClose"]\')', 10000, 'the card ' + id + ', drawn');
}
// One photo through the page's own file chooser, then its tile on the card: how long the person waits, in ms.
async function photo(t, field, n, file) {
  const t0 = Date.now();
  await t.photo('document.querySelector(\'.jc-photos input[name="' + field + '"]\').closest("label")', file, 'Take photo (' + field + ' ' + n + ')');
  await t.waitFor('(function(){ var g = document.querySelectorAll(".jc-photos .photos")[' + (field === 'before' ? 0 : 1) + ']; return !!g && g.querySelectorAll("button.photo").length >= ' + n + '; })()',
    20000, field + ' photo ' + n + ' on the card');
  return Date.now() - t0;
}
async function closeCard(t) {
  await t.waitFor('!document.querySelector(".jc-actions [data-act=\\"jobClose\\"]").hasAttribute("aria-disabled")', 8000, 'Close pressable');
  const n0 = (await t.notes()).length;
  await t.press('.jc-actions [data-act="jobClose"]', 'Close this card');
  await noteSaid(t, /^Card closed\. Waiting for sign-off\.$/, n0, 'the close');
  await sees(t, 'Waiting for sign-off', 6000, 'the card closed on the card');
}
function filesOf(c) {
  return hosted(c).map((u) => {
    const buf = fs.readFileSync(path.join(K.DATA, 'uploads', path.basename(String(u))));
    const sz = K.jpegSize(buf);
    return { url: u, bytes: buf.length, w: sz ? sz.w : null, h: sz ? sz.h : null };
  });
}
const NOTE = /This phone cannot store more photos/;

check('four 12-megapixel pictures of over 4 MB, with the live upload limit: all four on the card at once, it closes, and the server holds four links, each under 200 KB and 900 px on its longest side', async () => {
  const t = D.sup = await device('sup');
  await signIn(t, 'supervisor', 'u-sup');
  const pics = [];
  for (let i = 0; i < 4; i++) pics.push(await K.bigPhoto(t));
  await openCard(t, 'j-p-on');
  const waits = [];
  waits.push(await photo(t, 'before', 1, pics[0].file)); waits.push(await photo(t, 'before', 2, pics[1].file));
  waits.push(await photo(t, 'after', 1, pics[2].file)); waits.push(await photo(t, 'after', 2, pics[3].file));
  console.log('        pictures of ' + pics.map((p) => (p.bytes / 1048576).toFixed(2) + ' MB').join(', ') + '; each on the card after ' + waits.join(', ') + ' ms');
  await closeCard(t);
  const srv = await K.srvWait('the card closed on the server with four links', () => {
    const c = K.srvRec('jobcards', 'j-p-on');
    return c && c.status === 'done' && hosted(c).length === 4 && links(c).length === 4 ? c : null;
  }, 90000);
  const files = filesOf(srv);
  console.log('        stored: ' + files.map((f) => Math.round(f.bytes / 1024) + ' KB ' + f.w + 'x' + f.h).join(', '));
  for (const f of files) assert(f.bytes < 200 * 1024 && f.w && f.h && Math.max(f.w, f.h) <= 900, 'a stored photo is ' + f.bytes + ' bytes, ' + f.w + 'x' + f.h);
});

check('the same with no signal while the four are taken and Close is pressed, then signal: closed at once on the phone, and on the server with four links once there is signal', async () => {
  const t = D.sup;
  const pics = [];
  for (let i = 0; i < 4; i++) pics.push(await K.bigPhoto(t));
  await openCard(t, 'j-p-off');
  await t.offline(true);
  try {
    await photo(t, 'before', 1, pics[0].file); await photo(t, 'before', 2, pics[1].file);
    await photo(t, 'after', 1, pics[2].file); await photo(t, 'after', 2, pics[3].file);
    await closeCard(t);
    const mid = K.srvRec('jobcards', 'j-p-off');
    assert(mid && mid.status !== 'done', 'the server had the close with no signal');
  } finally { await t.offline(false); }
  const srv = await K.srvWait('the card closed on the server with four links, once there was signal', () => {
    const c = K.srvRec('jobcards', 'j-p-off');
    return c && c.status === 'done' && hosted(c).length === 4 && links(c).length === 4 ? c : null;
  }, 120000);
  for (const f of filesOf(srv)) assert(f.bytes < 200 * 1024 && Math.max(f.w, f.h) <= 900, 'a stored photo is ' + f.bytes + ' bytes, ' + f.w + 'x' + f.h);
});

check('thirty photos with no signal: none lost; the small storage never refused, or the person was told once, in words; with signal all thirty reach the server', async () => {
  const t = D.sup;
  const pics = [];
  for (let i = 0; i < 30; i++) pics.push(await K.bigPhoto(t, 1024 * 1024, { w: 2000, h: 1500 }));
  await openCard(t, 'j-p-many');
  const n0 = (await t.notes()).length;
  await t.offline(true);
  let kept = null, told = 0;
  try {
    for (let i = 1; i <= 30; i++) await photo(t, i <= 15 ? 'before' : 'after', i <= 15 ? i : i - 15, pics[i - 1].file);
    assert((await tiles(t, 0)) === 15 && (await tiles(t, 1)) === 15, 'the card shows ' + (await tiles(t, 0)) + ' before and ' + (await tiles(t, 1)) + ' after');
    // What the phone itself kept of the waiting list, and what the person was told.
    kept = await t.eval('(function(){ try { return Object.keys(JSON.parse(localStorage.getItem("v2PhotoQueue") || "{}")).length; } catch (e) { return -1; } })()');
    told = (await t.notes()).slice(n0).filter((x) => NOTE.test(x)).length;
    console.log('        the phone kept ' + kept + ' of 30 on its waiting list; told ' + told + ' time(s); photos waiting: ' + (await t.eval('Sync.info().photosPending')));
    assert(kept === 30 ? told === 0 : told === 1, kept + ' of 30 kept on the phone, and the person was told ' + told + ' time(s)');
  } finally { await t.offline(false); }
  const srv = await K.srvWait('all thirty on the server', () => {
    const c = K.srvRec('jobcards', 'j-p-many');
    return c && hosted(c).length === 30 && links(c).length === 30 ? c : null;
  }, 150000);
  assert(srv, 'not all thirty reached the server');
});

check('a photo the server refuses: the next photo still uploads, the refused one is not tried again, and its tile says so', async () => {
  const t = D.sup;
  await openCard(t, 'j-p-ref');
  // As a build before this one left it: a picture that is not a JPEG on the card and on the waiting list.
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  await t.eval('(async function(){ await DB.patch("jobcards", "j-p-ref", function (c) { c.beforePhotos = (c.beforePhotos || []).concat([' + JSON.stringify(GIF) + ']); return true; });'
    + ' Sync.queuePhoto("jobcards", "j-p-ref", "beforePhotos", ' + JSON.stringify(GIF) + '); return 1; })()');
  await photo(t, 'after', 1, K.pic());
  const srv = await K.srvWait('the photo behind the refused one on the server', () => {
    const c = K.srvRec('jobcards', 'j-p-ref');
    return c && (c.afterPhotos || []).length === 1 && hosted({ afterPhotos: c.afterPhotos }).length === 1 ? c : null;
  }, 60000);
  assert(srv, 'the next photo was held up');
  await t.waitFor('Sync.info().photosPending === 0', 20000, 'nothing left waiting: the refused photo is not tried again');
  await sees(t, 'The server did not take this photo', 10000, 'the refused photo\'s tile saying so');
  await sleep(6000);
  assert(await t.eval('Sync.info().photosPending === 0'), 'the refused photo went back on the waiting list');
});

K.run({ independent: true });
