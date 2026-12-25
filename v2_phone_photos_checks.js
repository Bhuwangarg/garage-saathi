/* Garage Saathi v2 -- the phone-photos checks, in two parts (round 7's branch, the audit's point 10 of 29 Nov): one file
 * of thirteen ran at 217 to 247 s of the suite's 300 s a file, so on a busier Mac it ran out and refused a push for a
 * reason that was not the app's. Not a check itself (no `test_` prefix): test_v2_phone_photos_browser.js runs checks 1
 * to 7 and test_v2_phone_photos_2_browser.js checks 8 to 14, each with its own server and Chrome, every check as it was
 * with its own limits. What the checks are, and how to see them red, is in the first file's header, which was this
 * file's. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const fs = require('fs');
const path = require('path');
const kit = require('./v2_browser_kit.js');

module.exports = function photoChecks(opts) {


const FIXTURE = `
for i in range(1, 6):
    rec("buses", "b-p-%02d" % i, {"regNo": "RJ14 PH %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 362000 + i, "serviceIntervalKm": 10000})
for k, bus in (("on", 2), ("off", 3), ("many", 4), ("ref", 5)):
    rec("jobcards", "j-p-" + k, {"busId": "b-p-%02d" % bus, "problem": "Photos " + k, "priority": "medium", "status": "in-progress",
        "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
        "createdAt": now - 7200000})
# Round 3, returned twice: three buses with no card for road 1's new cards, and a card of its own for road 2.
for i in range(6, 10):
    rec("buses", "b-p-%02d" % i, {"regNo": "RJ14 PH %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 362000 + i, "serviceIntervalKm": 10000})
# Round 3, returned a third time: a close on a weak signal, the closer and Sign off, a full phone; and a part to ask for.
# Returned a fourth time: "held", a close held while its photos wait, and the owner's part request from another device.
for k in ("weak", "own", "full", "held"):
    rec("jobcards", "j-p-" + k, {"busId": "b-p-07", "problem": "Photos " + k, "priority": "medium", "status": "in-progress",
        "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
        "createdAt": now - 7200000})
rec("parts", "p-p-01", {"name": "Oil filter 0001", "partNo": "OF-0001", "qty": 6, "unit": "pc", "unitCost": 250})
# Point 5: a card whose photos the old app took with no signal, kept as bytes, on the server as the old app left it.
OLD_APP = ["data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
           "data:image/gif;base64,R0lGODlhAQABAPAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==",
           "data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs="]
rec("jobcards", "j-p-oldapp", {"busId": "b-p-07", "problem": "Photos oldapp", "priority": "medium", "status": "in-progress",
    "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
    "completeAt": None, "beforePhotos": OLD_APP[0:2], "afterPhotos": OLD_APP[2:3], "partsUsed": [], "partRequests": [],
    "coreReturns": [], "createdAt": now - 7200000})
for k in ("lost1", "lost2", "lost3"):
    rec("jobcards", "j-p-" + k, {"busId": "b-p-08", "problem": "Photos " + k, "priority": "medium", "status": "in-progress",
        "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
        "createdAt": now - 7200000})
rec("jobcards", "j-p-flaky", {"busId": "b-p-09", "problem": "Photos flaky", "priority": "medium", "status": "in-progress",
    "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}], "enterAt": now - 7200000, "startAt": now - 5400000,
    "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [],
    "createdAt": now - 7200000})
`;

const K = kit({ prefix: opts.prefix, tag: opts.tag, root: __dirname, pinUsers: ['u-owner', 'u-sup'], fixture: FIXTURE,
  env: { MAX_UPLOAD_MB: '4' } });
const { check, device, signIn, go, sleep, assert, fail, sees, noteSaid } = K;
const D = {};
/* The supervisor's device, signed in once and shared by the checks of a part: made by whichever check of the part comes
 * first (checks 1 and 8), as check 1 made it when there was one file. */
async function sup() {
  if (!D.sup) { const t = await device('sup'); await signIn(t, 'supervisor', 'u-sup'); D.sup = t; }
  return D.sup;
}
/* Which part this file runs (round 7's branch, the audit's point 10 of 29 Nov): checks 1 to 7 or 8 to 14, in their order.
 * Check 7 reads the refused photo check 4 leaves on its card, so they stay in one part. */
let seq = 0;
const pcheck = (name, fn) => { seq++; if (opts.part === 1 ? seq <= 7 : seq >= 8) check(name, fn); };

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
  /* CHANGED ON PURPOSE, round 6 item 3: Close on a card done in the garage asks for the labour hours first, and the
   * card closes when the hours sheet's own Close is pressed (as test_v2_daily_work.js 1e and K3). Every card these
   * checks close is done in the garage. */
  await t.waitFor('!!document.querySelector(\'dialog.ov-sheet[open] [data-act="jobCloseHours"]\')', 6000, 'the labour hours sheet');
  await t.press('dialog.ov-sheet[open] [data-act="jobCloseHours"]', 'Close this card, with its hours');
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

pcheck('four 12-megapixel pictures of over 4 MB, with the live upload limit: all four on the card at once, it closes, and the server holds four links, each under 200 KB and 900 px on its longest side', async () => {
  const t = await sup();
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

pcheck('the same with no signal while the four are taken and Close is pressed, then signal: closed at once on the phone, and on the server with four links once there is signal', async () => {
  const t = await sup();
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

pcheck('thirty photos with no signal: none lost; the small storage never refused, or the person was told once, in words; with signal all thirty reach the server', async () => {
  const t = await sup();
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

pcheck('a photo the server refuses: the next photo still uploads, the refused one is not tried again, and its tile says so', async () => {
  const t = await sup();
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

const show = (list) => JSON.stringify((list || []).map((p) => (/^data:/.test(String(p)) ? 'BYTES(' + String(p).length + ')' : String(p).replace(/^.*\/uploads\//, '/uploads/'))));
const devPhotos = (t, id) => t.eval('DB.get("jobcards", ' + JSON.stringify(id) + ').then(function (c) { return c ? { b: c.beforePhotos || [], a: c.afterPhotos || [] } : null; })');
const tileWords = (t, which) => t.eval('(function(){ var g = document.querySelectorAll(".jc-photos .photos")[' + which + ']; return g ? (g.innerText || "") : ""; })()');

pcheck('road 1: a new card saved and its before photo chosen at once, three times with a different picture each: each card holds the photo once, as its link, on the device and on the server, and its tile stops saying "Sending"', async () => {
  const t = await sup();
  const bad = [];
  for (let i = 0; i < 3; i++) {
    const pic = await K.bigPhoto(t, 1.2 * 1024 * 1024);
    await go(t, 'jobs');
    await t.pressFor('[data-act="jobNew"]', K.inSheet('[data-sheet="newjob"]'), 'New job card');
    /* CHANGED ON PURPOSE, round 5 put on round 3's second return (27 Nov 2026): the new card's bus is round 5's
     * type-to-search picker, not a <select> typed into (round 5's order, item 2: a hundred buses in a drop-down), as
     * in test_v2_daily_work_browser.js. The same bus, found by typing its number, and checked to be the one chosen. */
    await t.pressEl(K.inSheet('[data-picker="jbBus"] [data-pk-q]'), 'the bus search');
    await t.type('100' + (i + 6), 60);
    await sleep(300);
    await t.key('Enter', 'Enter', 13);
    await t.waitFor(K.inSheet('[data-picker="jbBus"]') + '.getAttribute("data-value") === "b-p-0' + (i + 6) + '"', 4000, 'RJ14 PH 100' + (i + 6) + ' chosen by typing its number');
    await t.fill(K.inSheet('[data-field="problem"]'), 'Photo once ' + (i + 1), 'the fault');
    await t.press('[data-act="jobNewSave"]', 'Save');
    await t.waitFor('Router.current().id === "jobcard" && !!document.querySelector(\'.jc-photos input[name="before"]\')', 10000, 'the new card, drawn with its Take photo');
    const id = await t.eval('Router.current().params.id');
    // Straight after Save, at an office PC's pace: the send Save asked for falls due while the picture is made small.
    await t.throttle(4);
    try { await photo(t, 'before', 1, pic.file); } finally { await t.throttle(1); }
    await K.srvWait('card ' + (i + 1) + ' on the server with its link', () => { const c = K.srvRec('jobcards', id); return c && hosted({ beforePhotos: c.beforePhotos }).length >= 1 ? c : null; }, 60000);
    await t.waitFor('Sync.info().photosPending === 0 && Sync.info().pending === 0', 30000, 'nothing left to send');
    await sleep(3000);
    const srv = K.srvRec('jobcards', id), dev = await devPhotos(t, id), n = await tiles(t, 0), words = await tileWords(t, 0);
    const right = srv.beforePhotos.length === 1 && hosted({ beforePhotos: srv.beforePhotos }).length === 1
      && dev.b.length === 1 && !/^data:/.test(String(dev.b[0])) && n === 1 && !/Sending/.test(words);
    if (!right) bad.push('card ' + (i + 1) + ': server ' + show(srv.beforePhotos) + ', device ' + show(dev.b) + ', ' + n + ' tile(s)' + (/Sending/.test(words) ? ', one saying "Sending"' : ''));
  }
  assert(!bad.length, bad.join('\n'));
});

pcheck('road 2: uploads dropped on the way while every other request gets through, then let through; a second before photo; two after photos: the server never takes the bytes, and the card holds each photo once at every step, on the device, on the server and in its tiles', async () => {
  const t = await sup();
  await openCard(t, 'j-p-flaky');
  const bad = [];
  // One step's state: the device's lists, the server's, the tiles, and any tile still saying "Sending".
  const step = async (what, nb, na) => {
    await t.waitFor('Sync.info().photosPending === 0 && Sync.info().pending === 0', 40000, what + ': everything sent');
    await sleep(3000);                                        // a pull and the redraw after it
    const srv = K.srvRec('jobcards', 'j-p-flaky'), dev = await devPhotos(t, 'j-p-flaky');
    const tb = await tiles(t, 0), ta = await tiles(t, 1), words = (await tileWords(t, 0)) + (await tileWords(t, 1));
    const sb = srv.beforePhotos || [], sa = srv.afterPhotos || [];
    const right = sb.length === nb && hosted({ beforePhotos: sb }).length === nb && sa.length === na && hosted({ afterPhotos: sa }).length === na
      && dev.b.length === nb && dev.a.length === na && ![].concat(dev.b, dev.a).some((p) => /^data:/.test(String(p)))
      && tb === nb && ta === na && !/Sending/.test(words);
    if (!right) bad.push(what + ': server before ' + show(sb) + ' after ' + show(sa) + '; device before ' + show(dev.b) + ' after ' + show(dev.a)
      + '; tiles ' + tb + ' and ' + ta + (/Sending/.test(words) ? '; a tile says "Sending"' : ''));
  };
  await t.dropUploads(true);
  let mid;
  try {
    await photo(t, 'before', 1, K.pic());
    await sleep(10000);                                       // the card's sends get through meanwhile
    mid = K.srvRec('jobcards', 'j-p-flaky');
    /* Another device changes the card meanwhile: the owner saves its odometer. This phone pulls the newer copy, which
     * the server holds without the photo (it never had it), and keeps its waiting photo on the card, once. */
    const o = D.own = await device('own');
    await signIn(o, 'owner', 'u-owner');
    await openCard(o, 'j-p-flaky');
    await o.pressFor('[data-act="jobOdo"]', K.inSheet('[data-sheet="odo"]'), 'the odometer Change, on the owner\'s device');
    await o.fill(K.inSheet('[data-field="odometer"]'), '362100', 'the odometer, on the owner\'s device');
    await o.press('[data-act="jobOdoSave"]', 'Save on the odometer sheet, on the owner\'s device');
    await t.waitFor('DB.get("jobcards", "j-p-flaky").then(function (c) { return !!c && Number(c.odometer) === 362100; })', 40000, 'the owner\'s odometer pulled on this phone');
    await sleep(2500);                                        // the redraw after the pull
    const devMid = await devPhotos(t, 'j-p-flaky'), tilesMid = await tiles(t, 0);
    if (!(devMid.b.length === 1 && tilesMid === 1)) bad.push('while its upload waited, the photo was not on the card once after a pull of the owner\'s change: device before ' + show(devMid.b) + ', ' + tilesMid + ' tile(s)');
  } finally { await t.dropUploads(false); }
  assert(t.dropped >= 1, 'no upload was dropped: the check did not run what it names');
  if ((mid && mid.beforePhotos || []).some((p) => /^data:/.test(String(p)))) bad.push('while uploads were dropped the server took the photo\'s bytes: ' + show(mid.beforePhotos));
  await step('the first before photo, once uploads go', 1, 0);
  await photo(t, 'before', 2, K.pic());
  await step('a second before photo', 2, 0);
  await photo(t, 'after', 1, K.pic());
  await photo(t, 'after', 2, K.pic());
  await step('two after photos', 2, 2);
  // Another device that pulls the card: the owner's holds and shows each photo once, as its link.
  const o = D.own;
  await o.waitFor('DB.get("jobcards", "j-p-flaky").then(function (c) { return !!c && (c.afterPhotos || []).length >= 2; })', 40000, 'the after photos pulled on the owner\'s device');
  await sleep(2500);
  const od = await devPhotos(o, 'j-p-flaky'), ob = await tiles(o, 0), oa = await tiles(o, 1);
  const whole = (l) => l.length === new Set(l.map(String)).size && !l.some((p) => /^data:/.test(String(p)));
  if (!(od.b.length === 2 && od.a.length === 2 && whole(od.b) && whole(od.a) && ob === 2 && oa === 2)) {
    bad.push('on the owner\'s device: before ' + show(od.b) + ' after ' + show(od.a) + '; tiles ' + ob + ' and ' + oa);
  }
  console.log('        ' + t.dropped + ' upload(s) dropped on the way');
  assert(!bad.length, bad.join('\n'));
});

pcheck('the words of a refused photo can be read in full, at 1366 and at 390', async () => {
  const t = await sup();
  await openCard(t, 'j-p-ref');
  const bad = [];
  try {
    for (const [w, h] of [[1366, 900], [390, 844]]) {
      await t.viewport(w, h);
      await sleep(800);                                       // the density follows the width (boot's resize, debounced)
      /* Each word of each state line, against the box that clips it: a tile is a button, and Chrome clips what a button
       * holds to the button. A word wider than that box loses its last letters (RETURN-ORDER-2, small thing 2), and a
       * word broken across two lines is not read whole either: each word must be on one line, inside its box. */
      const r = await t.eval('(function(){ var g = document.querySelector(".jc-photos"); if (!g) return null; var cut = [];'
        + ' Array.prototype.forEach.call(g.querySelectorAll(".badge, .photos-hint, .photo-note"), function (e) {'
        + '   var box = (e.closest("button") || e.closest(".jc-photos")).getBoundingClientRect(), out = e.scrollWidth > e.clientWidth + 1;'
        + '   var tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), n, m, re, rg, rs, i, k;'
        + '   while ((n = tw.nextNode())) { re = /\\S+/g; while ((m = re.exec(n.nodeValue))) {'
        + '     rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length); rs = rg.getClientRects();'
        + '     for (k = 0, i = 0; i < rs.length; i++) { if (!rs[i].width) continue; k++;'
        + '       if (rs[i].left < box.left - 0.5 || rs[i].right > box.right + 0.5 || rs[i].right > innerWidth + 0.5 || rs[i].left < -0.5) out = true; }'
        + '     if (k > 1) out = true; } }'
        + '   if (out) cut.push((e.innerText || "").replace(/\\s+/g, " ").trim()); });'
        + ' var e = g.querySelector(".photos-refused");'
        + ' return { said: !!e && (e.innerText || "").indexOf("The server did not take this photo") >= 0, cut: cut,'
        + '   tile: document.documentElement.getAttribute("data-density") + " " + ((g.querySelector("button.photo") || {}).offsetWidth || 0) + " px" }; })()');
      if (!r || !r.said || r.cut.length) bad.push(w + ' wide (' + (r ? r.tile : 'no photos') + '): ' + (!r ? 'no photo block' : (!r.said ? 'the sentence is not said in full anywhere; ' : '') + (r.cut.length ? 'cut off: ' + JSON.stringify(r.cut) : '')));
      else console.log('        ' + w + ' wide (' + r.tile + '): every word whole, on one line, inside its box');
    }
  } finally { await t.viewport(); }
  assert(!bad.length, 'the refused photo\'s words are not all readable: ' + bad.join('; '));
});

/* Take photo pressed and its camera left open: the file chooser the page opened, not yet answered. A press that opens
 * nothing is pressed again soon, as a person would, at most six times, each written down: the browser may still be
 * finishing the camera before, or the card drew the first photo's tile where Take photo was just as the press came
 * down, and the press opened that photo large instead; it is closed first (Esc), as a person would close it. */
async function pressCamera(t, field, what) {
  for (let i = 1; i <= 6; i++) {
    if (await t.eval('!!document.querySelector("img.photo-full")')) {
      K.RETRIES.push('[' + t.tag + '] ' + what + ': press ' + (i - 1) + ' opened a photo large; closed it');
      await t.esc();
      await sleep(400);
    }
    t.chooser = null;
    await t.pressEl('document.querySelector(\'.jc-photos input[name="' + field + '"]\').closest("label")', what);
    const end = Date.now() + 700;
    while (!t.chooser && Date.now() < end) await sleep(30);
    if (t.chooser) { const c = t.chooser; t.chooser = null; return c; }
    K.RETRIES.push('[' + t.tag + '] ' + what + ': press ' + i + ' opened no file chooser');
  }
  fail('six presses on ' + what + ' opened no file chooser');
}
// Where the button a camera was opened from is now: still on the page, or drawn over.
async function buttonNow(t, chooser) {
  try {
    const r = await t.send('DOM.resolveNode', { backendNodeId: chooser.backendNodeId });
    const v = await t.send('Runtime.callFunctionOn', { objectId: r.object.objectId, functionDeclaration: 'function () { return this.isConnected; }', returnByValue: true });
    return v.result.value ? 'still on the page' : 'no longer on the page';
  } catch (e) { return 'no longer anywhere'; }
}

pcheck('a second photo taken while the card is drawn again under the camera: both photos on the card, each once (the audit\'s ph4 "lost": at this PC\'s speed, slowed 6 times, and slowed 6 times with the second press 400 ms later)', async () => {
  const t = await sup();
  const bad = [];
  for (const [name, rate, later, id] of [['at this PC\'s speed', 1, 0, 'j-p-lost1'], ['slowed 6 times', 6, 0, 'j-p-lost2'], ['slowed 6 times, the second press 400 ms later', 6, 400, 'j-p-lost3']]) {
    const p1 = await K.bigPhoto(t, 1.2 * 1024 * 1024), p2 = await K.bigPhoto(t, 1.2 * 1024 * 1024);
    await openCard(t, id);
    let where = 'not reached';
    await t.throttle(rate);
    try {
      const c1 = await pressCamera(t, 'before', 'Take photo (before 1), ' + name);
      await t.send('DOM.setFileInputFiles', { files: [p1.file], backendNodeId: c1.backendNodeId });
      if (later) await sleep(later);
      const c2 = await pressCamera(t, 'before', 'Take photo (before 2), ' + name);
      // The card draws the first photo while the second camera is open; then the second photo comes back.
      await t.waitFor('(function(){ var g = document.querySelectorAll(".jc-photos .photos")[0]; return !!g && g.querySelectorAll("button.photo").length >= 1; })()', 30000, 'the first photo drawn on the card, ' + name);
      where = await buttonNow(t, c2);
      try { await t.send('DOM.setFileInputFiles', { files: [p2.file], backendNodeId: c2.backendNodeId }); } catch (e) { where += '; the photo could not be handed back to it (' + (e && e.message) + ')'; }
      const end = Date.now() + 20000;
      while (Date.now() < end && (await tiles(t, 0)) < 2) await sleep(250);
    } finally { await t.throttle(1); }
    await sleep(1500);
    const dev = await devPhotos(t, id), n = await tiles(t, 0);
    console.log('        ' + name + ': the second camera\'s button was ' + where + ' when its photo came back; the card holds ' + dev.b.length + ' before photo(s), in ' + n + ' tile(s)');
    if (!(dev.b.length === 2 && new Set(dev.b.map(String)).size === 2 && n === 2)) bad.push(name + ': the card holds ' + show(dev.b) + ' in ' + n + ' tile(s); the second camera\'s button was ' + where);
  }
  assert(!bad.length, bad.join('\n'));
});

const REFUSAL = /The server did not take|did not take this card|to fix or discard/;
const refusedOnMe = (t) => t.eval('(function(){ try { return (Sync.refused && Sync.refused().length) || 0; } catch (e) { return -1; } })()');
async function photosOn(t, id, field, pics) {
  for (let i = 0; i < pics.length; i++) await photo(t, field, i + 1, pics[i]);
}
const fourOnServer = (id) => () => {
  const c = K.srvRec('jobcards', id);
  return c && c.status === 'done' && hosted({ beforePhotos: c.beforePhotos }).length === 2 && hosted({ afterPhotos: c.afterPhotos }).length === 2
    && (c.beforePhotos || []).length === 2 && (c.afterPhotos || []).length === 2 ? c : null;
};

/* 25 Dec 2026. The photo before is on its way up and the card is drawn again when it has gone: between a press and its
 * lift that took the button from under the finger, and no camera opened (check 1 red once in twenty runs on a busy
 * machine; its press said "pointerdown Take photo, drawn, pointerup", and no click). Red on 163f60c, every time. */
pcheck('Take photo held down while the card is to be drawn again: the drawing waits for the press, the camera opens, and the card stays as high when the photo has gone up', async () => {
  const t = await sup();
  await openCard(t, 'j-p-lost1');
  const button = 'document.querySelector(\'.jc-photos input[name="before"]\').closest("label")';
  await t.at(button, 'Take photo');
  const a = await t.aimed(button);
  assert(a && !a.over, 'Take photo is not there to be pressed: ' + JSON.stringify(a));
  t.chooser = null;
  await t.eval('(function(){ window.__held = ' + button + '; return true; })()');
  const mouse = (type, buttons) => t.send('Input.dispatchMouseEvent', { type, x: a.x, y: a.y, button: 'left', buttons, clickCount: 1 });
  await mouse('mousePressed', 1);
  await t.eval('(function(){ Boot.redraw(); return true; })()');
  await sleep(400);                                            // a slow finger; the drawing is due after 120 ms
  const under = await t.eval('window.__held.isConnected');
  await mouse('mouseReleased', 0);
  const end = Date.now() + 5000;
  while (!t.chooser && Date.now() < end) await sleep(50);
  assert(under, 'the card was drawn again under the finger');
  assert(t.chooser, 'the press opened no camera');
  /* What waited is drawn, with the photo from that camera. And the card does not move when the photo has gone up: the word
   * "Sending" had a line of its own over the picture, and with it went 22 px of the card, from under a finger that was
   * about to press what stands below (the same check, red in 2 runs of 54 with the press on the heading "After"). */
  const n0 = await tiles(t, 0), grid = 'document.querySelectorAll(".jc-photos .photos")[0]', high = grid + '.getBoundingClientRect().height';
  let going;
  await t.dropUploads(true);                                   // on its way for as long as it takes to look
  try {
    await t.send('DOM.setFileInputFiles', { files: [K.pic()], backendNodeId: t.chooser.backendNodeId });
    t.chooser = null;
    await t.waitFor('!window.__held.isConnected && ' + grid + '.querySelectorAll("button.photo").length === ' + (n0 + 1)
      + ' && /Sending/.test(' + grid + '.innerText)', 10000, 'the card drawn again with the photo on its way');
    going = await t.eval(high);
  } finally { await t.dropUploads(false); }
  await t.waitFor('!/Sending/.test(' + grid + '.innerText)', 30000, 'the photo gone up');
  const gone = await t.eval(high);
  assert(going === gone, 'the photos are ' + going + ' px high with one on its way and ' + gone + ' once it has gone');
});

pcheck('a card closed on a weak signal while its photos wait: nobody is told the server refused it, a part asked for meanwhile reaches the server, and once the photos have gone the card is closed there by itself, each photo once', async () => {
  const t = await sup();
  await openCard(t, 'j-p-weak');
  const n0 = (await t.notes()).length;
  await t.dropUploads(true);
  let mid;
  try {
    await photosOn(t, 'j-p-weak', 'before', [K.pic(), K.pic()]);
    // A part asked for on the open card while its photos wait: it goes now.
    const q = K.inSheet('[data-picker="jcPart"] [data-pk-q]');
    await t.pressFor('[data-act="jobRequest"]', q, 'Ask for a part');
    await t.pressEl(q, 'the part picker');
    await t.type('Oil', 60);
    await t.waitFor('!!document.querySelector("dialog.ov-sheet[open] [data-pk-id]")', 6000, 'the part offered');
    await t.pressEl('document.querySelector("dialog.ov-sheet[open] [data-pk-id]")', 'Oil filter 0001');
    await t.waitFor(K.inSheet('.pk-chosen'), 4000, 'the part chosen');
    await t.fill(K.inSheet('[data-field="qty"]'), '2', 'how many');
    await t.waitFor('!' + K.inSheet('[data-act="jobRequestSave"]') + '.hasAttribute("aria-disabled")', 4000, 'Save pressable');
    await t.press('dialog.ov-sheet[open] [data-act="jobRequestSave"]', 'Save the request');
    await K.srvWait('the part asked for on the server while the photos wait', () => {
      const c = K.srvRec('jobcards', 'j-p-weak');
      return c && (c.partRequests || []).some((r) => r.partId === 'p-p-01') ? c : null;
    }, 30000);
    await photosOn(t, 'j-p-weak', 'after', [K.pic(), K.pic()]);
    await closeCard(t);
    await sleep(12000);                                       // sends and pulls go on meanwhile; uploads do not
    mid = K.srvRec('jobcards', 'j-p-weak');
    assert(await t.eval('Sync.info().photosPending > 0'), 'the photos were not waiting: the check did not run what it names');
  } finally { await t.dropUploads(false); }
  await K.srvWait('the card closed on the server with its four photos, each once as a link', fourOnServer('j-p-weak'), 60000);
  await sleep(3000);
  const said = (await t.notes()).slice(n0).filter((x) => REFUSAL.test(x));
  const onCard = REFUSAL.test(await t.text());
  const onMe = await refusedOnMe(t);
  assert(!(mid && (mid.beforePhotos || []).concat(mid.afterPhotos || []).some((p) => /^data:/.test(String(p)))), 'the server took the bytes');
  assert(!said.length && !onCard && onMe === 0, 'the person was told the server did not take the close: notes ' + JSON.stringify(said) + ', on the card ' + onCard + ', set aside on Me ' + onMe);
});

pcheck('with no signal, the person who pressed Close is not offered Sign off on that card; with signal it is closed on the server and waits for somebody else', async () => {
  const t = await sup();
  await openCard(t, 'j-p-own');
  await t.offline(true);
  let before;
  try {
    await photosOn(t, 'j-p-own', 'before', [K.pic(), K.pic()]);
    await photosOn(t, 'j-p-own', 'after', [K.pic(), K.pic()]);
    await closeCard(t);
    await sleep(1500);
    before = await t.eval('document.querySelectorAll("[data-act=\\"jobVerify\\"]").length');
  } finally { await t.offline(false); }
  await K.srvWait('the card closed on the server by the supervisor, with its four photos', () => {
    const c = fourOnServer('j-p-own')();
    return c && c.closedBy === 'u-sup' ? c : null;
  }, 60000);
  await sleep(4000);                                          // the server's copy back on the phone
  const after = await t.eval('document.querySelectorAll("[data-act=\\"jobVerify\\"]").length');
  const srv = K.srvRec('jobcards', 'j-p-own');
  assert(before === 0, 'with no signal the closer was offered Sign off on their own close (' + before + ' button(s))');
  assert(after === 0, 'once the server had the close the closer was offered Sign off (' + after + ' button(s))');
  assert(srv.status === 'done' && !srv.verifiedBy, 'the card is not waiting for somebody else on the server: ' + JSON.stringify([srv.status, srv.verifiedBy]));
  await sees(t, 'You closed it', 8000, 'the card telling the closer somebody else checks it');
});

pcheck('a full phone: four photos with no signal, the person told once, Close, the page reloaded; with signal all four go and the card is closed on the server, each photo once', async () => {
  const t = await sup();
  await openCard(t, 'j-p-full');
  const pics = [];
  for (let i = 0; i < 4; i++) pics.push(await K.bigPhoto(t, 1.2 * 1024 * 1024));
  // The phone's small storage all but full: room for a few small notes, none for a photo's waiting-list entry.
  const room = await t.eval('(function(){ var i = 0, big = new Array(100001).join("x"), small = new Array(4001).join("x");'
    + ' try { for (;;) localStorage.setItem("zz-full-" + (i++), big); } catch (e) {}'
    + ' try { for (;;) localStorage.setItem("zz-full-" + (i++), small); } catch (e) {}'
    + ' localStorage.removeItem("zz-full-" + (i - 1)); return i; })()');
  const n0 = (await t.notes()).length;
  await t.offline(true);
  try {
    await photosOn(t, 'j-p-full', 'before', [pics[0].file, pics[1].file]);
    await photosOn(t, 'j-p-full', 'after', [pics[2].file, pics[3].file]);
    const told = (await t.notes()).slice(n0).filter((x) => NOTE.test(x)).length;
    assert(told === 1, 'the person was told ' + told + ' time(s) that the phone cannot store more photos (storage filled in ' + room + ' writes)');
    await closeCard(t);
    await sleep(1000);
    await t.reload();                                         // the phone closed the page; still no signal
    await sleep(3000);
    const kept = await t.eval('DB.get("jobcards", "j-p-full").then(function (c) { return c ? (c.beforePhotos || []).concat(c.afterPhotos || []).length : -1; })');
    assert(kept === 4, 'after the reload the card on the phone holds ' + kept + ' photos');
  } finally {
    await t.offline(false);
    await t.eval('(function(){ for (var i = localStorage.length - 1; i >= 0; i--) { var k = localStorage.key(i); if (/^zz-full-/.test(k)) localStorage.removeItem(k); } return 1; })()');
  }
  await K.srvWait('the card closed on the server with its four photos, each once as a link', fourOnServer('j-p-full'), 90000);
  const files = filesOf(K.srvRec('jobcards', 'j-p-full'));
  assert(files.length === 4 && files.every((f) => f.bytes > 0), 'the server holds ' + files.length + ' picture files for the four photos');
});

pcheck('a card holding the old app\'s offline photos as bytes, which the server has: none says "Sending", and with one more after photo it closes, the server takes it, each photo once, the old ones not uploaded again', async () => {
  const t = await sup();
  const old = (K.srvRec('jobcards', 'j-p-oldapp').beforePhotos || []).concat(K.srvRec('jobcards', 'j-p-oldapp').afterPhotos || []);
  await openCard(t, 'j-p-oldapp');
  await sleep(4000);                                          // a tick or two: anything that would go, goes
  const words = (await tileWords(t, 0)) + (await tileWords(t, 1));
  const files0 = fs.readdirSync(path.join(K.DATA, 'uploads')).length;
  const n0 = (await t.notes()).length;
  await photo(t, 'after', 2, K.pic());
  await t.waitFor('Sync.info().photosPending === 0 && Sync.info().pending === 0', 30000, 'the new photo sent');
  await closeCard(t);
  await K.srvWait('the card closed on the server', () => { const c = K.srvRec('jobcards', 'j-p-oldapp'); return c && c.status === 'done' ? c : null; }, 30000);
  await sleep(3000);
  const srv = K.srvRec('jobcards', 'j-p-oldapp');
  const said = (await t.notes()).slice(n0).filter((x) => REFUSAL.test(x));
  const files = fs.readdirSync(path.join(K.DATA, 'uploads')).length - files0;
  assert(old.length === 3 && old.every((p) => /^data:/.test(p)), 'the card did not start with the old app\'s three photos as bytes');
  assert(!/Sending/.test(words), 'the old app\'s photos say "Sending" on the new app');
  assert(!said.length, 'the person was told the server did not take the close: ' + JSON.stringify(said));
  assert(JSON.stringify(srv.beforePhotos) === JSON.stringify(old.slice(0, 2)), 'the server\'s before list is ' + show(srv.beforePhotos));
  assert(srv.afterPhotos.length === 2 && srv.afterPhotos[0] === old[2] && hosted({ afterPhotos: [srv.afterPhotos[1]] }).length === 1, 'the server\'s after list is ' + show(srv.afterPhotos));
  assert(files === 1, files + ' picture files were stored for one new photo: the old ones were uploaded again');
});

/* Round 3, returned a fourth time (evidence/round3-check/RETURN-ORDER-4.md, point 1; the audit's heldmerge). The close
 * waits for its photos and is not sent; the owner, on another device, sees the card open and asks for a part on it.
 * The supervisor's phone pulls that within seconds. On ba3771a it said "The server did not take a change:
 * stale-conflict (status). It is on Me, to fix or discard." about a change nobody had refused. */
pcheck('a card closed on a weak signal while its photos wait, and the owner asks for a part on it from another device: the closer is told nothing about a change the server did not take, nothing is set aside, and once the photos have gone the server holds the close, the four photos once each and the owner\'s request', async () => {
  const t = await sup();
  await openCard(t, 'j-p-held');
  const n0 = (await t.notes()).length;
  await t.dropUploads(true);
  let mid, said = [], onMe = 0, onCard = false;
  try {
    await photosOn(t, 'j-p-held', 'before', [K.pic(), K.pic()]);
    await photosOn(t, 'j-p-held', 'after', [K.pic(), K.pic()]);
    await closeCard(t);
    await sleep(6000);                                        // sends and pulls go on meanwhile; uploads do not
    assert(await t.eval('Sync.info().photosPending > 0'), 'the photos were not waiting: the check did not run what it names');
    mid = K.srvRec('jobcards', 'j-p-held');
    assert(mid && mid.status !== 'done', 'the close reached the server while its photos waited: the check did not run what it names');
    // The owner, on a device of their own, opens the card the server still holds open and asks for a part on it.
    const o = await device('own-held');
    await signIn(o, 'owner', 'u-owner');
    await openCard(o, 'j-p-held');
    const q = K.inSheet('[data-picker="jcPart"] [data-pk-q]');
    await o.pressFor('[data-act="jobRequest"]', q, 'Ask for a part, on the owner\'s device');
    await o.pressEl(q, 'the part picker, on the owner\'s device');
    await o.type('Oil', 60);
    await o.waitFor('!!document.querySelector("dialog.ov-sheet[open] [data-pk-id]")', 6000, 'the part offered');
    await o.pressEl('document.querySelector("dialog.ov-sheet[open] [data-pk-id]")', 'Oil filter 0001, on the owner\'s device');
    await o.waitFor(K.inSheet('.pk-chosen'), 4000, 'the part chosen');
    await o.fill(K.inSheet('[data-field="qty"]'), '1', 'how many, on the owner\'s device');
    await o.waitFor('!' + K.inSheet('[data-act="jobRequestSave"]') + '.hasAttribute("aria-disabled")', 4000, 'Save pressable');
    await o.press('dialog.ov-sheet[open] [data-act="jobRequestSave"]', 'Save the request, on the owner\'s device');
    await K.srvWait('the owner\'s request on the server', () => {
      const c = K.srvRec('jobcards', 'j-p-held');
      return c && (c.partRequests || []).some((r) => r.partId === 'p-p-01') ? c : null;
    }, 30000);
    // The supervisor's phone pulls the owner's change while its close still waits.
    await t.waitFor('DB.get("jobcards", "j-p-held").then(function (c) { return !!c && (c.partRequests || []).length > 0 && c.status === "done"; })', 40000,
      'the owner\'s request pulled on the supervisor\'s phone, its close kept');
    await sleep(4000);                                        // a note, if one comes, comes with the pull
    said = (await t.notes()).slice(n0).filter((x) => REFUSAL.test(x));
    onCard = REFUSAL.test(await t.text());
    onMe = await refusedOnMe(t);
    assert(await t.eval('Sync.info().photosPending > 0'), 'the photos stopped waiting before the pull: the check did not run what it names');
  } finally { await t.dropUploads(false); }
  const end = await K.srvWait('the card closed on the server with its four photos, each once as a link', fourOnServer('j-p-held'), 60000);
  assert(!said.length && !onCard && onMe === 0, 'the closer was told of a change the server did not take: notes ' + JSON.stringify(said) + ', on the card ' + onCard + ', set aside on Me ' + onMe);
  assert((end.partRequests || []).some((r) => r.partId === 'p-p-01'), 'the owner\'s request is not on the server at the end: ' + JSON.stringify(end.partRequests));
  assert(end.closedBy === 'u-sup', 'the server says the card was closed by ' + end.closedBy);
});

K.run({ independent: true });
};
