/* Saathi Next asks the server itself for every picture of a record (docs/v2/plan/saathi-next-photos-signed-in-ui.md 3).
 *   A  Kit.pic: the address for each kind of picture a record can hold, escaped
 *   B  every <img> written anywhere in next/ takes its address from it
 *   C  one that did not load is asked for once more after a sync, and only once; a face leaves its initials meanwhile
 *   D  signing out asks the server to take the pictures' pass away, and waits for nothing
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

/* ---- D */
const session = code(read('next/session.js'));
check('D a chosen sign-out asks for it, and nothing waits', /function signOut\(\) \{[\s\S]*?picturesOut\(\);[\s\S]*?hooks\.askPin\(/.test(session) && /fetch\('\/photos\/out', \{ method: 'POST', keepalive: true \}\)\.catch\(/.test(session));
check('D a session that ran out does not: the same person comes back to the same pictures', (session.match(/picturesOut\(\)/g) || []).length === 2);
check('D a sync that went through asks for the missed pictures', /st === 'synced'\) \{[^}]*picsAgain\(\)/.test(session));

console.log(failed ? '\n' + failed + ' FAILED' : '\nall ok');
process.exit(failed ? 1 : 0);
