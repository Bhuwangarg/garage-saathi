/* Pictures and papers open only for somebody signed in, as a person meets it: a real Chrome on the real server, the
 * photo store a stand-in whose PUBLIC address is closed. docs/v2/plan/saathi-next-photos-signed-in-ui.md section 6.
 * The records hold the old address (the store's public one), as the fleet's records do.
 *   S  after sign-in these are really seen, each from /photos/<name>: faces on People and on a person's page; a person's
 *      paper, front and back; a job card's before and after pictures; a gate check's pictures, and the selfie just taken;
 *      a supplier's bill photo. The store's public side was asked nothing. A paper that is a PDF has a link that opens it
 *   N  with no signal, and the app opened again, a picture once seen is there again
 *   P  a phone signed in that has no pass for pictures is opened again: faces and an open paper come by themselves once
 *      the first pull has answered, with nothing pressed
 *   G  a picture that was deleted: the face leaves the initials, no broken mark, and the server is asked for it at most twice
 *   O  signed out from Me: the pass is gone, the picture's address in that same browser says to sign in (not the kept
 *      picture), and the app still opens with no signal, on its sign-in page. Signed out with no signal: the same, as
 *      soon as the signal is back
 *   L  a login that is deleted: at its phone's next pull the pictures that phone had seen open no more
 *   X  nothing went wrong on any page
 *
 * Run: node test_next_photos_browser.js        (exits non-zero on any failure)
 * Env: NEXTPHOTOS_PORT   port for the server (default 8787; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTPHOTOS_ROOT   another copy of the tree to run against
 *      NEXTPHOTOS_SHOTS  a folder for pictures of the pages
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTPHOTOS_PORT || 8787), ORIGIN = 'http://127.0.0.1:' + PORT;
const SHOTS = process.env.NEXTPHOTOS_SHOTS;
const { sleep, until } = K;
const PHONE = { viewport: { width: 360, height: 740 } };
const own = fs.mkdtempSync(path.join(os.tmpdir(), 'next-photos-'));
process.on('exit', () => { try { fs.rmSync(own, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold a lock file */ } });

const name = (ext) => crypto.randomBytes(16).toString('hex') + '.' + (ext || 'jpg');
const P = { face1: name(), face2: name('png'), gone: name(), front: name(), back: name('png'), before: name(), after: name(), gac: name(), gbl: name(), gcab: name(), bill: name(), pdf: name('pdf') };

/* ---- the photo store: a private read with a signature is given a picture; its public address is closed to all */
const pictures = {}, publicAsked = [], privateAsked = [];
const store = http.createServer((req, res) => {
  const file = req.url.split('?')[0].split('/').pop();
  let code = 200, body = pictures[file.split('.').pop()];
  if (req.url.startsWith('/public/')) { publicAsked.push(file); code = 401; }
  else if (!req.headers.authorization) code = 403;
  else { privateAsked.push(file); if (file === P.gone) code = 404; }
  if (code !== 200) body = Buffer.from('<Error/>');
  res.writeHead(code, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length });
  res.end(body);
});

const useStore = (base, secret) => `S._USE_R2 = True
S.R2_ACCOUNT_ID, S.R2_BUCKET, S.R2_ACCESS_KEY, S.R2_SECRET_KEY = "a" * 32, "test-bucket", "test-access", ${JSON.stringify(secret)}
S.R2_PUBLIC_URL = ${JSON.stringify(base + '/public')}
S.photo_store.STORE = ${JSON.stringify(base)}
S._r2_client = lambda: type("Put", (), {"put_object": lambda self, **k: None})()`;

const seed = (base) => `c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
P = json.loads(${JSON.stringify(JSON.stringify(P))})
url = lambda k: ${JSON.stringify(base + '/public/')} + P[k]
today = time.strftime("%Y-%m-%d", time.localtime(now / 1000))
def put(store, r):
    global rev
    rev = S._upsert_record(c, store, r["id"], r, now, rev)
for i in (1, 2): put("buses", {"id": "b-np-%d" % i, "regNo": "XX00 LK 000%d" % i, "model": "Test", "status": "active", "odometer": 100000})
put("drivers", {"id": "d-np-1", "name": "Test Arun", "role": "driver", "busId": "b-np-2", "phone": "90000 00001", "photo": url("face1"),
                "docs": {"license": {"number": "TEST-0001", "photo": url("front"), "photoBack": url("back"), "at": now - DAY}}})
put("drivers", {"id": "d-np-2", "name": "Test Bhanu", "role": "driver", "busId": "b-np-1", "phone": "90000 00002", "photo": url("face2"),
                "docs": {"license": {"number": "TEST-0002", "photo": url("pdf"), "at": now - DAY}}})
put("drivers", {"id": "d-np-3", "name": "Zed Gone", "role": "driver", "phone": "90000 00003", "photo": url("gone")})
put("jobcards", {"id": "j-np-1", "no": "JC-9001", "busId": "b-np-1", "problem": "test brakes", "priority": "normal", "status": "open", "odometer": 100000,
                 "createdAt": now - DAY, "updatedAt": now - DAY, "beforePhotos": [url("before")], "afterPhotos": [url("after")], "partsUsed": [], "crew": []})
items = {"ac": {"ok": True, "photo": url("gac")}, "blankets": {"ok": True, "photo": url("gbl")}, "cabin": {"ok": True, "photo": url("gcab")}}
put("gatechecks", {"id": "g-np-1", "busId": "b-np-1", "driverId": "d-np-2", "driverName": "Test Bhanu", "startedAt": now - 600000, "date": today,
                   "status": "released", "items": items, "userId": "u-sup", "updatedAt": now - 300000})
put("purchases", {"id": "p-np-1", "supplier": "Test Spares", "billNo": "T-1", "amount": 1200, "paymentStatus": "pending", "at": now - DAY, "billPhoto": url("bill")})
c.commit(); c.close()`;

/* What the browser is asked past the page's own reach (its cookies), over a second line to it (next_seam_kit.js lineTo). */
async function cdp(page, method, params) {
  const mark = 'cdp ' + Math.random().toString(36).slice(2), was = await page.evaluate((n) => { const t = document.title; document.title = n; return t; }, mark);
  const ws = new WebSocket(K.lineTo(own)), waits = new Map();
  await new Promise((go, no) => { ws.onopen = go; ws.onerror = () => no(new Error('no second line to the browser')); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waits.get(m.id); if (w) { waits.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } };
  let n = 0;
  const send = (mt, p, sessionId) => new Promise((go, no) => { waits.set(++n, [go, no]); ws.send(JSON.stringify({ id: n, method: mt, params: p || {}, sessionId })); });
  try {
    const t = await until(async () => (await send('Target.getTargets')).targetInfos.filter((x) => x.type === 'page' && x.title === mark)[0], 5000);
    const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
    return await send(method, params, sessionId);
  } finally { ws.close(); await page.evaluate((x) => { document.title = x; return true; }, was); }
}
const passes = async (page) => (await cdp(page, 'Network.getCookies', { urls: [ORIGIN + '/photos/x'] })).cookies.filter((c) => c.name === 'gs_photos').length;

/* Each of these pictures, under `scope`: drawn from /photos/<name> and really there. Waits; then says what it found. */
async function seen(page, scope, names, ms) {
  const look = () => page.evaluate((a) => a.names.map((n) => {
    const i = Array.from(document.querySelectorAll(a.scope + ' img')).filter((e) => (e.getAttribute('src') || '').indexOf(n) >= 0)[0];
    if (!i) return { n: n.slice(0, 6), img: 'none' };
    if (!i.__tSeen) { i.__tSeen = true; i.scrollIntoView({ block: 'center' }); }
    const at = i.currentSrc ? new URL(i.currentSrc).pathname : '';
    return { n: n.slice(0, 6), at, w: i.naturalWidth, shown: i.complete && getComputedStyle(i).visibility !== 'hidden' && i.offsetWidth > 0, ok: at === '/photos/' + n && i.naturalWidth > 0 };
  }), { scope, names });
  let got = [];
  await until(async () => (got = await look()).every((x) => x.ok && x.shown), ms || 8000);
  return { all: got.length === names.length && got.every((x) => x.ok && x.shown), got };
}

K.run(() => launch({ dir: own }), async ({ browser, dir, check, server }) => {
  await new Promise((r) => store.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + store.address().port;
  const maker = await browser.newPage();
  for (const [ext, type, colour] of [['jpg', 'image/jpeg', '#2a6'], ['png', 'image/png', '#36c']]) {
    pictures[ext] = Buffer.from((await maker.evaluate((a) => {
      const c = document.createElement('canvas'); c.width = 240; c.height = 180;
      const x = c.getContext('2d'); x.fillStyle = a.colour; x.fillRect(0, 0, 240, 180); x.fillStyle = '#fff'; x.font = '32px sans-serif'; x.fillText('test picture', 30, 100);
      return c.toDataURL(a.type);
    }, { type, colour })).split(',')[1], 'base64');
  }
  pictures.pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');
  const taken = path.join(dir, 'selfie.jpg');
  fs.writeFileSync(taken, pictures.jpg);

  const s = await server({ tree: process.env.NEXTPHOTOS_ROOT || __dirname, port: PORT, dir }).start();
  await s.py(useStore(base, crypto.randomBytes(16).toString('hex')));
  await s.py(seed(base));

  const ownerDevice = await K.device(browser, ORIGIN, PHONE), otherDevice = await K.device(browser, ORIGIN, PHONE);
  const own1 = await K.pageOn(ownerDevice), other = await K.pageOn(otherDevice), sup = await K.pageOn(await K.device(browser, ORIGIN, PHONE));
  const pages = [own1, other, sup];
  for (const [p, u] of [[own1, 'u-owner'], [other, 'u-owner'], [sup, 'u-sup']]) { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u); await K.synced(p); }

  const shot = async (p, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(400); await p.screenshot({ path: path.join(SHOTS, n + '.png') }); } };
  const T = (n) => '[data-sheet="' + n + '"]';
  const sheet = async (p, n, args) => { await p.evaluate((a) => { App.sheet(a.n, a.args); return true; }, { n, args }); await p.waitForSelector(T(n), { timeout: 8000 }); };
  const shut = async (p) => {                       // the top sheet's X first: the bill lies over the list of bills
    const top = () => p.evaluate(() => { document.querySelectorAll('[data-t-x]').forEach((e) => e.removeAttribute('data-t-x')); const a = document.querySelectorAll('.k-sheet .k-close'); if (a.length) a[a.length - 1].setAttribute('data-t-x', ''); return a.length; });
    for (let i = 0, n = await top(); i < 3 && n; i++, n = await top()) { await p.click('[data-t-x]'); await until(async () => (await p.$$('.k-sheet')).length < n, 2000); }
  };
  const people = async (p) => {
    await p.click('.k-tab[data-args="fleet"]');
    await p.click('#screen [data-act="n4Seg"][data-args="people"]');
    await p.waitForSelector('[data-act="n4Person"][data-args="d-np-1"]', { timeout: 15000 });
  };
  const good = (label, v) => check(label, v.all, v.got);

  /* ================================================================ G first: the People page is where the deleted one is */
  await s.asked();
  await people(own1);
  good('S faces on the People page', await seen(own1, '#screen', [P.face1, P.face2]));
  const goneAv = () => own1.evaluate(() => {
    const row = document.querySelector('[data-act="n4Person"][data-args="d-np-3"]');
    if (!row) return null;
    row.scrollIntoView({ block: 'center' });
    const av = row.querySelector('.k-av');
    return { words: av.textContent, img: !!av.querySelector('img'), showing: Array.from(av.querySelectorAll('img')).some((i) => getComputedStyle(i).visibility !== 'hidden') };
  });
  await until(async () => (await goneAv()) && !(await goneAv()).showing, 8000);
  for (let i = 0; i < 3; i++) { await own1.evaluate(() => { Sync.tick(); return true; }); await sleep(900); }
  const gone = await until(async () => { const g = await goneAv(); return g && !g.img && g; }, 4000) || await goneAv();
  check('G a deleted picture leaves the initials, with no broken mark', !!gone && gone.words === 'ZG' && !gone.img, gone);
  const gets = (await s.asked()).filter((a) => a[1].indexOf(P.gone) >= 0).length;
  check('G and the server is asked for it at most twice, over three more syncs', gets >= 1 && gets <= 2, gets + ' times');
  await shot(own1, 'people');

  /* ================================================================ S */
  await own1.click('[data-act="n4Person"][data-args="d-np-1"]');
  good('S the face on a person\'s page', await seen(own1, T('person'), [P.face1]));
  await shot(own1, 'person');
  await shut(own1);
  await sheet(own1, 'crewDocView', { crewId: 'd-np-1', kind: 'license' });
  good('S a person\'s paper, front and back', await seen(own1, T('crewDocView'), [P.front, P.back]));
  await shot(own1, 'paper');
  await shut(own1);
  await sheet(own1, 'crewDocView', { crewId: 'd-np-2', kind: 'license' });
  const pdf = await own1.evaluate(async () => {
    const e = document.querySelector('[data-sheet="crewDocView"]'), a = e.querySelector('a[href]');
    if (!a) return { words: e.innerText };
    const r = await fetch(a.getAttribute('href')), head = (await r.text()).slice(0, 5);
    return { says: a.innerText.replace(/\s+/g, ' ').trim(), at: a.getAttribute('href'), tab: a.target, got: [r.status, r.headers.get('content-type'), head], tall: a.getBoundingClientRect().height >= 44, noPhoto: /No photo of this document/.test(e.innerText) };
  });
  check('S a paper that is a PDF: a link opens it, and the sheet does not say there is no photo', pdf.says === 'Open the PDF Front' && pdf.at === '/photos/' + P.pdf && pdf.tab === '_blank' &&
    pdf.got.join() === '200,application/pdf,%PDF-' && pdf.tall && !pdf.noPhoto, pdf);
  await shot(own1, 'paper-pdf');
  await shut(own1);
  await sheet(own1, 'job', { id: 'j-np-1' });
  good('S a job card\'s before and after pictures', await seen(own1, T('job'), [P.before, P.after]));
  await shot(own1, 'jobcard');
  await shut(own1);
  await sheet(own1, 'gate', { busId: 'b-np-1' });
  good('S a gate check\'s pictures', await seen(own1, T('gate'), [P.gac, P.gbl, P.gcab]));
  await shot(own1, 'gate');
  await shut(own1);
  await sheet(own1, 'bills', {});
  await own1.click(T('bills') + ' [data-act="ctBill"][data-args="p-np-1"]');
  good('S a supplier\'s bill photo', await seen(own1, T('ctBill'), [P.bill]));
  await shot(own1, 'bill');
  await shut(own1);

  await sheet(sup, 'gate', { busId: 'b-np-2' });
  (await sup.camera(T('gate') + ' label.fl-add')).take(taken);
  const src = await until(() => sup.evaluate(() => { const i = document.querySelector('[data-sheet="gate"] img.fl-thumb'); return i && i.complete && i.naturalWidth > 0 && i.getAttribute('src'); }), 10000);
  check('S the selfie just taken at a gate check, from /photos/', /^\/photos\/[0-9a-f]{32}\.jpg$/.test(src || ''), src);
  await shot(sup, 'selfie');

  const read = Object.keys(P).filter((k) => k !== 'gone' && privateAsked.indexOf(P[k]) < 0);
  check('S the server read each from the store\'s private side', !read.length, read);
  check('S the store\'s public side was asked nothing', !publicAsked.length, publicAsked.length + ' asked');

  /* ================================================================ N */
  await own1.setOffline(true);
  await s.rule('cut', '/photos/');
  await own1.goto(ORIGIN + '/next/'); await K.inside(own1);
  await s.asked();
  await people(own1);
  good('N no signal, opened again: the faces are there', await seen(own1, '#screen', [P.face1, P.face2]));
  await sheet(own1, 'crewDocView', { crewId: 'd-np-1', kind: 'license' });
  good('N no signal: and the paper', await seen(own1, T('crewDocView'), [P.front, P.back]));
  await shot(own1, 'paper-offline');
  await shut(own1);
  await s.clear();
  await own1.setOffline(false);

  /* ================================================================ P: a phone that has seen none of them, and has no pass */
  check('P (before) the phone holds a pass', (await passes(other)) === 1);
  await cdp(other, 'Network.deleteCookies', { name: 'gs_photos', url: ORIGIN + '/' });
  check('P the pass is taken off it', (await passes(other)) === 0);
  /* the first pull is held until the page is drawn: the faces are asked for before the pass comes, as on a slow line */
  await s.py(`import threading
S._pulls, S._let = S.Handler.do_GET, threading.Event()
def slow(self):
    if "/pull" in self.path: S._let.wait(40)
    return S._pulls(self)
S.Handler.do_GET = slow`);
  await other.goto(ORIGIN + '/next/'); await K.inside(other);
  await people(other);
  /* a paper over the list too: an open sheet is not drawn again by what a pull brings, so only the second try mends it */
  const refusedIn = (scope) => until(() => other.evaluate((q) => Array.from(document.querySelectorAll(q + ' img')).filter((i) => i.complete && !i.naturalWidth).length >= 2, scope), 15000);
  const faces = await refusedIn('#screen');
  await sheet(other, 'crewDocView', { crewId: 'd-np-1', kind: 'license' });
  const papers = await refusedIn(T('crewDocView'));
  check('P (before the pull answers) neither the faces nor the paper were given', !!faces && !!papers, { faces, papers });
  await s.py('S._let.set()');
  good('P the paper, open all along, comes by itself, nothing pressed', await seen(other, T('crewDocView'), [P.front, P.back], 9000));
  good('P and so do the faces under it', await seen(other, '#screen', [P.face1, P.face2], 9000));
  await s.py('S.Handler.do_GET = S._pulls');
  await shot(other, 'people-after-pass');

  /* ================================================================ O */
  const signOut = async (p) => {
    await sheet(p, 'profile', {});
    await p.click('[data-control="profile-signout"]');
    await p.waitForSelector('.k-dialog', { timeout: 5000 });
    const out = await p.evaluate(() => { const b = Array.from(document.querySelectorAll('.k-dialog button')).filter((x) => /Sign out/.test(x.innerText))[0]; if (b) b.setAttribute('data-t-out', ''); return !!b; });
    if (out) await p.click('.k-dialog [data-t-out]');
    await p.waitForSelector('.si', { timeout: 15000 });
  };
  const atAddress = async (p, n) => { await p.goto(ORIGIN + '/photos/' + n); return p.evaluate(() => ({ h: Array.from(document.querySelectorAll('h1')).map((h) => h.innerText), imgs: document.images.length })); };
  const signInAsked = (v) => v.h[0] === 'Sign in to see this picture' && !v.imgs;
  await signOut(own1);
  check('O signed out: the pass is gone', await until(async () => (await passes(own1)) === 0, 5000));
  await sleep(1000);                       // the browser drops what it kept as that answer lands
  const page = await atAddress(own1, P.face1);
  check('O the picture\'s address now asks to sign in, not the kept picture', signInAsked(page), page);
  await shot(own1, 'signed-out-address');
  await own1.setOffline(true);
  await own1.goto(ORIGIN + '/next/');
  const si = await until(() => own1.$('.si [data-act="start"], .si [data-act="face"], .si-pad'), 15000);
  check('O with no signal the app still opens, on its sign-in page', !!si, await own1.evaluate(() => document.body.innerText.slice(0, 200)));
  await own1.setOffline(false);

  await shut(other);
  await other.setOffline(true);
  await signOut(other);
  check('O (before) signed out with no signal: the pass is still on the phone', (await passes(other)) === 1);
  await other.setOffline(false);
  check('O the signal is back: the pass goes, nothing pressed', await until(async () => (await passes(other)) === 0, 8000));
  await sleep(1000);
  const later = await atAddress(other, P.front);
  check('O and the paper that phone had seen asks to sign in', signInAsked(later), later);

  /* ================================================================ L */
  const selfie = src.split('/').pop();
  await sup.goto(ORIGIN + '/next/'); await K.inside(sup);                 // the half-done gate check is left
  await s.py(`c = S.db(); c.execute("DELETE FROM users WHERE id='u-sup'"); c.commit(); c.close()`);
  await sup.evaluate(() => { Sync.tick(); return true; });
  check('L the login is deleted: its phone comes to the sign-in page and has no pass', !!(await until(() => sup.$('.si'), 15000)) && (await passes(sup)) === 0);
  await sleep(1000);
  const left = await atAddress(sup, selfie);
  check('L and a picture it had seen asks to sign in, not the kept picture', signInAsked(left), left);

  check('S at the end, the store\'s public side was still asked nothing', !publicAsked.length, publicAsked.length + ' asked');
  const wrong = pages.reduce((a, p) => a.concat(K.threw(p)), []);
  check('X nothing went wrong on any page', !wrong.length, wrong);
  store.closeAllConnections(); store.close();
});
