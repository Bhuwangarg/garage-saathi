/* Saathi Next asks the server itself for every picture of a record (docs/v2/plan/saathi-next-photos-signed-in-ui.md 3).
 *   A  Kit.pic: the address for each kind of picture a record can hold, escaped
 *   B  every <img> written anywhere in next/ takes its address from it
 *   C  one that did not load is asked for once more after a sync, and only once; a face leaves its initials meanwhile
 *   D  signing out asks the server to take the pictures away, and waits for nothing; with no signal it stays owed until the
 *      server has answered; a session that ran out while the app was shut is shown to the server, which knows whether
 *      its login is still there
 * In a browser, against the server: test_next_photos_browser.js.
 *
 * Run: node test_next_photos.js        (exits non-zero on any failure) */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
let failed = 0;
function check(name, ok, detail) {
  console.log((ok ? '  ok  ' : ' FAIL ') + name + (ok || detail === undefined ? '' : '\n        ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500)));
  if (!ok) failed++;
}
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');

/* the kit in a page of our own: a document that hands us its listeners */
const heard = {}, inPage = new Set();
const document = { addEventListener: (type, f) => { (heard[type] = heard[type] || []).push(f); }, contains: (x) => inPage.has(x), documentElement: { lang: 'en' } };
const box = { window: null, document, console, setTimeout, clearTimeout, Promise, navigator: { onLine: true }, localStorage: { getItem: () => null, setItem: () => {} } };
box.window = box; box.globalThis = box; box.root = box;
vm.createContext(box);
for (const f of ['next/words.js', 'next/icons.js', 'next/kit.js']) vm.runInContext(read(f), box, { filename: f });
const Kit = box.Kit;

/* ---- A */
const HEX = '0123456789abcdef0123456789abcdef', OURS = '/photos/' + HEX + '.jpg';
const same = (list, want) => list.every((s) => Kit.pic(s) === (want === undefined ? Kit.esc(s) : want));
check('A an upload is asked of the server, wherever its record says it lies', same(['https://pub-0a1b.r2.dev/' + HEX + '.jpg', 'https://pictures.example/garage/' + HEX + '.jpg',
  'https://old.example/uploads/' + HEX + '.jpg', 'http://127.0.0.1:8766/uploads/' + HEX + '.jpg', '/uploads/' + HEX + '.jpg', OURS], OURS));
check('A a PNG and a paper too', Kit.pic('https://pub-0a1b.r2.dev/' + HEX + '.png') === '/photos/' + HEX + '.png' && Kit.pic('/uploads/' + HEX + '.pdf') === '/photos/' + HEX + '.pdf');
check('A anything else is as it is: a picture still on the phone, one of somebody else, another name', same(['data:image/jpeg;base64,AAAA', 'blob:http://x/1', 'https://x.example/face.jpg',
  '/uploads/u2.jpg', 'https://x.example/' + HEX + '.jpg?size=2', 'https://x.example/' + HEX + '.jpg#a', 'https://x.example/' + HEX + '.gif', 'https://x.example/' + HEX.toUpperCase() + '.jpg', HEX + '.jpg', '', 'icon.svg']));
check('A and escaped', Kit.pic('https://x.example/"><b>\'&.jpg') === 'https://x.example/&quot;&gt;&lt;b&gt;&#39;&amp;.jpg', Kit.pic('https://x.example/"><b>\'&.jpg'));
check('A nothing is not the word "undefined"', Kit.pic(undefined) === Kit.esc(undefined) && Kit.pic(null) === Kit.esc(null), [Kit.pic(undefined), Kit.pic(null)]);
check('A a face is asked of the server', Kit.avatar({ name: 'A B', src: 'https://pub-0a1b.r2.dev/' + HEX + '.jpg' }).indexOf('src="' + OURS + '"') > 0);

/* ---- B */
const files = [];
(function walk(d) {
  fs.readdirSync(path.join(__dirname, d), { withFileTypes: true }).forEach((e) => {
    if (e.isDirectory()) { if (e.name !== 'vendor') walk(d + '/' + e.name); } else if (/\.(js|html)$/.test(e.name)) files.push(d + '/' + e.name);
  });
})('next');
/* the comments out, then each <img and what is written into its src */
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const wrong = [];
let seen = 0;
files.forEach((f) => {
  const re = /<img\b[^\n]*?\bsrc="(' \+ )?((?:[\w$.]*\.)?\w+\()?/g, s = code(read(f));
  const all = (s.match(/<img\b/g) || []).length;
  let m, n = 0;
  while ((m = re.exec(s))) { n++; if (!m[1] || !/(^|\.)pic\($/.test(m[2] || '')) wrong.push(f + ': ' + m[0].slice(0, 90)); }
  if (n !== all) wrong.push(f + ': ' + (all - n) + ' <img> with no src this check can read');
  seen += all;
  if (/new\s+(root\.)?Image\(\)[\s\S]{0,400}?\.src = (?!url\b)/.test(s)) wrong.push(f + ': an Image() loads something but a file just chosen');
});
check('B every <img> in next/ takes its address from Kit.pic', seen >= 13 && !wrong.length, { seen, wrong });

/* ---- C */
const img = (src, cls) => { const a = { src }, el = { tagName: 'IMG', className: cls || '', style: {}, parentNode: { removeChild: (x) => { inPage.delete(x); el.gone = true; } }, asked: 0,
  getAttribute: (k) => a[k], setAttribute: (k, v) => { a[k] = v; if (k === 'src') el.asked++; } }; inPage.add(el); return el; };
const fails = (el) => heard.error.forEach((f) => f({ target: el }));
const face = img(OURS, 'k-av-img'), photo = img(OURS, 'fl-thumb'), other = img('https://x.example/face.jpg', 'k-av-img'), left = img(OURS, 'fl-thumb');
[face, photo, other, left].forEach(fails);
check('C a face that did not come leaves the initials, and is not thrown away yet', !face.gone && face.style.visibility === 'hidden' && !photo.style.visibility);
check('C one that is not the server\'s goes at once, as before', other.gone === true);
check('C nothing is asked again before the server has answered', face.asked === 0 && photo.asked === 0);
inPage.delete(left);
Kit.picsAgain();
check('C after a sync each is asked for once more, and one drawn over since is not', face.asked === 1 && photo.asked === 1 && left.asked === 0 && face.style.visibility === '');
[face, photo].forEach(fails);
Kit.picsAgain();
check('C and never a third time: the face goes, the other stays an empty tile', face.gone === true && face.asked === 1 && photo.asked === 1 && !photo.gone);

/* ---- D: next/session.js itself, opened again and again on one phone (what is kept in localStorage stays) */
const phone = {}, sentOut = [];
let line = 'up';                                          // up; down: a request fails; silent: it never ends
const HOUR = 3600, session = (who, left) => who + '.' + (Math.floor(Date.now() / 1000) + left) + '.sig';
function open() {
  const on = {}, pads = [], timers = [];
  const page = { document: { addEventListener: () => {}, querySelector: () => null }, console, setTimeout: (f, ms) => timers.push([f, ms]), clearTimeout: () => {}, Promise, JSON, Date,
    localStorage: { getItem: (k) => (k in phone ? phone[k] : null), setItem: (k, v) => { phone[k] = String(v); }, removeItem: (k) => { delete phone[k]; } },
    addEventListener: (type, f) => { on[type] = f; },
    fetch: (url, o) => { sentOut.push([o.method, url, (o.headers || {}).Authorization || '']); return line === 'up' ? Promise.resolve({ ok: true }) : line === 'silent' ? new Promise(() => {}) : Promise.reject(new Error('no signal')); },
    DB: { get: (s, id) => Promise.resolve({ id, name: id, role: 'driver' }) },
    Sync: { personNames: ['v2Token', 'v2SyncActor'], logout: () => { delete phone.v2Token; }, setActor: () => {}, setActorHere: () => {}, start: () => {}, now: Date.now,
      tokenUser: () => (phone.v2Token || '').split('.')[0], tokenExpiry: () => Number((phone.v2Token || '').split('.')[1] || 0) * 1000 } };
  page.window = page;
  vm.createContext(page);
  vm.runInContext(read('next/session.js') + '\n;window.T = { S: S, Session: Session };', page, { filename: 'next/session.js' });
  page.T.Session.setHooks({ askPin: (u) => { pads.push(u && u.id); } });
  return { S: page.T.S, Session: page.T.Session, on, pads, timers };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const asked = () => sentOut.splice(0);
const OUT = ['POST', '/photos/out', ''];
const is = (got, want) => JSON.stringify(got) === JSON.stringify(want);
async function opened() { const p = open(); await p.Session.start(); await settle(); return p; }
async function D() {
  phone.v2Token = session('u-a', HOUR);
  let p = await opened();
  check('D somebody signed in opens the app: nothing is asked', p.S.user && p.S.user.id === 'u-a' && is(asked(), []));
  line = 'silent';
  p.Session.signOut();
  check('D a chosen sign-out asks for it, and nothing waits: the PIN page is there', is(asked(), [OUT]) && is(p.pads, ['u-a']) && !p.S.user, p.pads);
  line = 'down';
  p = await opened();
  check('D asked with no signal, it is still owed: asked again at the next open', is(asked(), [OUT]) && phone.nextPicturesOut === 'out');
  p.on.online(); await settle();
  check('D ...and when the signal is said to be back', is(asked(), [OUT]) && phone.nextPicturesOut === 'out');
  p = await opened(); asked();
  const waits = [];
  for (let i = 0; i < 9; i++) {
    const t = p.timers.filter((x) => x[1] !== 8000 || i === 1).pop();        // the other one is the house-keeping after the first paint (PRUNE_DELAY_MS)
    if (!t) break;
    p.timers.length = 0; waits.push(t[1]); t[0](); await settle();
  }
  check('D ...and by itself, less and less often: a phone says "online" before anything gets through', is(waits, [4000, 8000, 16000, 32000, 64000, 128000, 256000, 300000, 300000]) && asked().length === 9, waits);
  line = 'up';
  const b = phone.v2Token = session('u-b', HOUR);
  await p.Session.enter({ id: 'u-b', name: 'b', role: 'driver' }); await settle();
  check('D ...and when somebody else has signed in since: with their session, so that the pass will be theirs', is(asked(), [['POST', '/photos/out', 'Bearer ' + b]]));
  p.on.online(); await opened();
  check('D once the server has answered it is asked no more', is(asked(), []) && !('nextPicturesOut' in phone), phone);

  const old = phone.v2Token = session('u-b', -HOUR);
  line = 'down';
  p = await opened();
  check('D a session that ran out while the app was shut is shown to the server: it knows whether the login is still there', is(asked(), [['POST', '/photos/out', 'Bearer ' + old]]) && is(p.pads, ['u-b']), p.pads);
  await opened();
  check('D ...with no signal then, at the next open', is(asked(), [['POST', '/photos/out', 'Bearer ' + old]]) && !phone.v2Token);
  await p.Session.enter({ id: 'u-b', name: 'b', role: 'driver' }); await settle();
  check('D ...and not once somebody has signed in: that login is good', is(asked(), []) && !('nextPicturesOut' in phone), phone);
  phone.nextPicturesOut = 'out';
  phone.v2Token = session('u-b', -HOUR);
  await opened();
  check('D a sign-out that is owed is never forgotten for a session that ran out', is(asked(), [OUT]) && phone.nextPicturesOut === 'out');
  check('D a sync that went through asks for the missed pictures', /st === 'synced'\) \{[^}]*picsAgain\(\)/.test(code(read('next/session.js'))));
}

D().then(() => {
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
  process.exit(failed ? 1 : 0);
}, (e) => { console.log(' FAIL D ' + (e && e.stack || e)); process.exit(1); });
