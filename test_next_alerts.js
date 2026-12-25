/* Saathi Next: alerts on this phone (next/sheets/alerts.js; saathi-next-follow-up-ui.md section 5), in a real Chrome
 * against the real server.
 *
 * What it holds: every line of the switch's state table; the browser is asked only by a tap, and inside it; the server
 * has the phone while it is on, in its language, and again at each open; a sign-out ends both sides, also with no
 * signal; another person on the phone ends the last one's; a tapped alert opens its sheet once this phone has the
 * record, never over a sheet that is open; and Not sent names a refused Inbox row. The alert and the tap in the worker
 * are test_next_sw.js.
 *
 * NOTHING IS SENT ANYWHERE: the server's sender is replaced, and the browser's push service is a stand-in too (headless
 * Chrome has none, and no permission to ask for).
 *
 * Run: node test_next_alerts.js
 * Env: NEXTAL_PORT the server's port (8983 unless said), CHROME_BIN, NEXTAL_ONLY a pattern of check names,
 *      NEXTAL_SHOTS a folder for what each state looks like. Every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTAL_PORT = process.env.NEXTAL_PORT || '8983';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const AFTER = `
S._WEBPUSH = True
S._vapid_pem_path = lambda: "stand-in"
S.webpush = lambda **k: None
`;
/* a bus and its driver for each gate check, invented like the rest */
const BUSES = '\nfor n in ("1", "2", "3"):\n' +
  '    rec("buses", "b-al-" + n, {"regNo": "XX00 AL 000" + n, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 100000})\n' +
  '    rec("drivers", "c-al-" + n, {"name": "Test Driver " + n, "phone": "00000 00000", "crewRole": "driver", "status": "active", "busId": "b-al-" + n, "driverSlot": 1, "docs": {}, "userId": None})\n';
const K = kit({ prefix: 'NEXTAL', tag: 'al', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-m3'], fixture: RR.FIXTURE + BUSES, after: RR.AFTER + AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTAL_PORT;
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 };
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)';

/* What a person reads, written out here and not looked up in the app. */
const SAY = {
  en: { what: 'A bus waiting or held at the gate, or not safe to drive', shift: '. Only while you are checked in', on: 'On, also when the app is closed', desk: 'On while Chrome is open',
    asking: 'The browser is asking. Tap Allow.', notyet: 'Not allowed yet. Turn on again and choose Allow.',
    blocked: 'Blocked in this browser. Allow notifications for this site in its settings, then come back.',
    iphone: 'On an iPhone: Share, then Add to Home Screen. Open the app from there and turn this on.', cannot: 'This browser cannot show alerts',
    noserver: 'Not set up on the server yet', nosignal: 'Needs a signal. Try again.', turnOn: 'Turn on', turnOff: 'Turn off', row: 'Alerts on this phone',
    opening: 'Opening the alert', later: 'It opens when you close this', look: 'Open Inbox to see it', lookTonight: 'Open Tonight to see it' },
  hi: { what: 'गेट पर रुकी या रोकी गई बस, या चलाने में असुरक्षित बस', shift: '। सिर्फ़ जब आपकी हाज़िरी लगी हो', on: 'चालू है, ऐप बंद हो तब भी', desk: 'Chrome खुला हो तब तक चालू',
    blocked: 'इस ब्राउज़र में बंद है। सेटिंग में इस साइट की सूचना चालू करें, फिर यहाँ आएं।',
    iphone: 'iPhone पर: Share, फिर Add to Home Screen। वहीं से ऐप खोलकर इसे चालू करें।', turnOn: 'चालू करें', turnOff: 'बंद करें', row: 'इस फ़ोन पर सूचना' }
};

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);
let browser = null;
const CHECKS = [];
function check(name, who, o, fn) { CHECKS.push({ name, who, o, fn }); }

async function api(where, body, token) {
  const r = await fetch(ORIGIN + where, { method: 'POST', body: json(body),
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const tokens = {};
async function write(uid, store, id, over) {
  if (!tokens[uid]) tokens[uid] = (await api('/auth/login', { userId: uid, pin: K.pinOf(uid) })).json.token;
  const cur = K.srvRec(store, id) || {}, at = Math.max(Date.now(), (cur.updatedAt || 0) + 1);
  const r = await api('/push', { deviceId: 'al-' + uid, records: [{ store, id, updatedAt: at, data: Object.assign({}, cur, over, { id, updatedAt: at }) }] }, tokens[uid]);
  must(r.status === 200 && !(r.json.refused || []).length, 'the server did not take ' + uid + '\'s ' + store + ': ' + json(r.json));
}
/* a gate check the supervisor ran and sent to the office, the AC failed */
async function sendCheck(n) {
  const id = 'gc-al-' + n, busId = 'b-al-' + n;
  const at = Date.now() - 60000, photo = ['ac', 'blankets', 'cabin'];
  const items = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'].reduce((o, k) => {
    o[k] = k === 'ac' ? { ok: false, note: 'Not cold', photo: '' } : { ok: true, note: '', photo: photo.indexOf(k) >= 0 ? '/uploads/gate.jpg' : '' }; return o; }, {});
  await write('u-sup', 'gatechecks', id, { busId, driverId: 'c-al-' + n, startedAt: at, date: new Date(at + 19800000).toISOString().slice(0, 10),
    selfie: '/uploads/selfie.jpg', faceVerified: false, lat: null, lng: null, onDutyBoard: true, status: 'open', items });
  await write('u-sup', 'gatechecks', id, { status: 'awaiting' });
}
const rows = (uid) => K.sql('SELECT endpoint,lang,at FROM alertsubs WHERE uid=?', [uid]);

/* The browser's part, standing in: the permission and the address are kept in storage, as a browser keeps them over a
   reload. window.__answer: what the question gets ('hold' leaves it open). */
const STANDIN = (a) => {
  try {
    localStorage.setItem('v2SyncUrl', a.u);
    if (!localStorage.getItem('nextLang')) localStorage.setItem('nextLang', a.l);
  } catch (e) { return; }
  if (a.ua) Object.defineProperty(navigator, 'userAgent', { get: () => a.ua });
  if (a.without) { delete window.PushManager; return; }
  window.__asked = [];
  window.__answer = 'granted';
  const perm = () => localStorage.getItem('tPerm') || 'default';
  window.Notification = { get permission() { return perm(); }, requestPermission: () => {
    window.__asked.push(!!(navigator.userActivation && navigator.userActivation.isActive));
    return new Promise((yes) => {
      window.__say = (w) => { if (w !== 'default') localStorage.setItem('tPerm', w); yes(w); };
      if (window.__answer !== 'hold') window.__say(window.__answer);
    });
  } };
  const sub = () => {
    const end = localStorage.getItem('tSub');
    return end && { endpoint: end, toJSON: () => ({ endpoint: end, keys: { p256dh: 'test-p256dh', auth: 'test-auth' } }),
      unsubscribe: () => { localStorage.removeItem('tSub'); return Promise.resolve(true); } };
  };
  PushManager.prototype.getSubscription = () => Promise.resolve(sub() || null);
  PushManager.prototype.subscribe = () => {
    localStorage.setItem('tSub', 'https://' + (window.__host || 'fcm.googleapis.com') + '/fcm/send/test-' + Math.random().toString(36).slice(2));
    return Promise.resolve(sub());
  };
};

async function signIn(p, uid) {
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"], .si [data-act="all"], .si-pad');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  if (!(await p.$('.si-pad'))) {
    await p.waitForSelector(face + ', .si [data-act="all"]');
    if (!(await p.$(face))) await p.click('.si [data-act="all"]');
    await p.click(face);
  }
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling; } catch (e) { return false; } }, null, { timeout: 90000 });
}
async function fresh(uid, o) {
  const ctx = await browser.newContext({ viewport: o.vp || PHONE });
  await ctx.addInitScript(STANDIN, { u: ORIGIN, l: o.lang || 'en', ua: o.ua, without: o.without });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ORIGIN + '/next/');
  if (uid) await signIn(p, uid);
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
async function shot(p, name) {
  if (!process.env.NEXTAL_SHOTS) return;
  fs.mkdirSync(process.env.NEXTAL_SHOTS, { recursive: true });
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(process.env.NEXTAL_SHOTS, name + '.png') });
}

const openProfile = async (p) => { await p.click('[data-act="profile"]'); await p.waitForSelector('[data-control="profile-alerts"]'); };
const shut = (p) => p.evaluate(async () => { for (let i = 0; i < 4 && Kit.sheet.depth(); i++) { Kit.sheet.top().close(); await new Promise((r) => setTimeout(r, 350)); } });
const seen = (p) => p.evaluate(() => {
  const g = document.querySelector('[data-control="profile-alerts"]');
  if (!g) return null;
  const pill = g.querySelector('.pf-pill'), foot = g.querySelector('.k-foot, .k-group-foot') || g.firstElementChild.lastElementChild;
  return { row: g.querySelector('.k-row-title').textContent, say: foot.textContent, pill: pill ? pill.textContent : '',
    cut: Array.from(g.querySelectorAll('*')).some((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1) };
});
async function reads(t, lang, sentence, pill, name) {
  const want = { row: SAY[lang].row, say: sentence, pill: pill ? SAY[lang][pill] : '', cut: false };
  await waitFor(t.p, (w) => { const g = document.querySelector('[data-control="profile-alerts"]'); return !!g && g.textContent.indexOf(w) >= 0; }, sentence, 20000,
    async () => (name || '') + ' reads ' + json(await seen(t.p)) + ', not ' + json(want));
  await t.p.waitForTimeout(100);
  must(json(await seen(t.p)) === json(want), (name || '') + ' reads ' + json(await seen(t.p)) + ', not ' + json(want));
  if (name) {
    await t.p.evaluate(() => document.querySelector('[data-control="profile-alerts"]').scrollIntoView({ block: 'center' }));
    await shot(t.p, name);
  }
}
const tapOn = (p) => p.click('[data-control="profile-alerts"] [data-act="alOn"]');
const browserHas = (p) => p.evaluate(() => ({ sub: !!localStorage.getItem('tSub'), on: localStorage.getItem('alertsOn') || '' }));
/* the server answers nothing: the page's requests to it fail as with no signal */
const noSignal = (p) => p.evaluate(() => {
  const real = window.fetch;
  window.__noSignal = true;
  window.fetch = function (u) { return window.__noSignal && /\/(pull|push)\b/.test(String((u && u.url) || u)) ? Promise.reject(new TypeError('Failed to fetch')) : real.apply(this, arguments); };
});
const signOut = async (p) => {
  await p.click('[data-act="pfSignOut"]');
  await p.click('.k-dialog [data-v="1"]');
  await p.waitForSelector('.si');
};

/* ================================================================= the switch */

[['en', 'phone', PHONE], ['hi', 'phone', PHONE], ['en', 'desk', DESK]].forEach(([lang, at, vp]) => {
  const key = at + '-' + lang, on = lang === 'en' && at === 'desk' ? 'desk' : 'on';
  check('1 ' + key + ': off, asked only by the tap, on at the server and off again', 'u-owner', { vp, lang }, async (t) => {
    const p = t.p;
    await openProfile(p);
    await reads(t, lang, SAY[lang].what, 'turnOn', key + '-off');
    must((await p.evaluate(() => window.__asked.length)) === 0, 'the browser was asked before anybody tapped');
    await p.evaluate(() => { window.__answer = 'hold'; return true; });
    await tapOn(p);
    if (lang === 'en') await reads(t, lang, SAY.en.asking, '', key + '-asking');
    must(json(await p.evaluate(() => window.__asked)) === '[true]', 'asked ' + json(await p.evaluate(() => window.__asked)) + ': once, inside the tap');
    await p.evaluate(() => { window.__say('granted'); return true; });
    await reads(t, lang, SAY[lang][on], 'turnOff', key + '-on');
    let r = rows('u-owner');
    must(r.length === 1 && r[0][1] === lang, 'the server holds ' + json(r));
    await p.click('[data-control="profile-alerts"] [data-act="alOff"]');
    await reads(t, lang, SAY[lang].what, 'turnOn');
    await K.srvWait('the phone to be forgotten', () => rows('u-owner').length === 0, 10000);
    await waitFor(p, () => !localStorage.getItem('tSub') && !localStorage.getItem('alertsOn'), null, 5000, 'the browser keeps ' + json(await browserHas(p)));
  });
});

check('2: a supervisor reads that it is only while checked in', 'u-sup', {}, async (t) => {
  await openProfile(t.p);
  await reads(t, 'en', SAY.en.what + SAY.en.shift, 'turnOn', 'phone-en-supervisor');
});

check('3: not allowed yet, then blocked', 'u-owner', {}, async (t) => {
  await openProfile(t.p);
  await t.p.evaluate(() => { window.__answer = 'default'; return true; });
  await tapOn(t.p);
  await reads(t, 'en', SAY.en.notyet, 'turnOn', 'phone-en-notyet');
  await t.p.evaluate(() => { window.__answer = 'denied'; return true; });
  await tapOn(t.p);
  await reads(t, 'en', SAY.en.blocked, '', 'phone-en-blocked');
  must(rows('u-owner').length === 0, 'the server was told all the same');
});

check('4: blocked, in Hindi at 360 px, is not cut', 'u-owner', { lang: 'hi' }, async (t) => {
  await t.p.evaluate(() => { localStorage.setItem('tPerm', 'denied'); return true; });
  await openProfile(t.p);
  await reads(t, 'hi', SAY.hi.blocked, '', 'phone-hi-blocked');
});

check('5: a browser with no push says so', 'u-owner', { without: true }, async (t) => {
  await openProfile(t.p);
  await reads(t, 'en', SAY.en.cannot, '', 'phone-en-cannot');
});

check('6: an iPhone is told how, in Hindi', 'u-owner', { without: true, ua: IPHONE, lang: 'hi' }, async (t) => {
  await openProfile(t.p);
  await reads(t, 'hi', SAY.hi.iphone, '', 'phone-hi-iphone');
});

check('7: an address the server will not send to leaves nothing behind', 'u-owner', {}, async (t) => {
  await openProfile(t.p);
  await t.p.evaluate(() => { window.__host = 'push.example.invalid'; return true; });
  await tapOn(t.p);
  await reads(t, 'en', SAY.en.cannot, '', 'phone-en-refused');
  must(rows('u-owner').length === 0 && json(await browserHas(t.p)) === json({ sub: false, on: '' }), 'left behind: ' + json([rows('u-owner'), await browserHas(t.p)]));
});

check('8: no signal is said, and the switch stays to be tapped', 'u-owner', {}, async (t) => {
  await noSignal(t.p);
  await openProfile(t.p);
  await reads(t, 'en', SAY.en.nosignal, 'turnOn', 'phone-en-nosignal');
  await tapOn(t.p);
  await t.p.waitForTimeout(600);
  await reads(t, 'en', SAY.en.nosignal, 'turnOn');
  must(json(await browserHas(t.p)) === json({ sub: false, on: '' }), 'left behind: ' + json(await browserHas(t.p)));
});

check('9: a server with no key says so', 'u-owner', {}, async (t) => {
  await t.p.evaluate(() => { const real = Sync.alertKey; Sync.alertKey = () => real().then((r) => { r.body.enabled = false; return r; }); return true; });
  await openProfile(t.p);
  await reads(t, 'en', SAY.en.noserver, '', 'phone-en-noserver');
});

check('10: a mechanic has no switch', 'u-m3', {}, async (t) => {
  await t.p.click('[data-act="profile"]');
  await t.p.waitForSelector('[data-act="pfSignOut"]');
  must((await seen(t.p)) === null, 'drawn for a mechanic');
});

async function switchOn(t, uid) {
  await openProfile(t.p);
  await tapOn(t.p);
  await K.srvWait('the phone', () => rows(uid).length === 1, 20000);
  await waitFor(t.p, (u) => localStorage.getItem('alertsOn') === u, uid, 8000, 'never on');
}

check('11: sent again at each open and at a change of language; a sign-out ends both sides', 'u-owner', {}, async (t) => {
  const p = t.p;
  await switchOn(t, 'u-owner');
  const first = rows('u-owner')[0];
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await K.srvWait('the address again after an open', () => rows('u-owner')[0][2] > first[2], 20000);
  must(rows('u-owner')[0][0] === first[0], 'another address than before');
  await openProfile(p);
  await p.click('.pf-lang [data-args="hi"]');
  await K.srvWait('the language', () => rows('u-owner')[0][1] === 'hi', 20000);
  await signOut(p);
  await K.srvWait('the phone to be forgotten at sign-out', () => rows('u-owner').length === 0, 10000);
  await waitFor(p, () => !localStorage.getItem('tSub') && !localStorage.getItem('alertsOn'), null, 5000, 'the browser keeps ' + json(await browserHas(p)));
});

check('11b: sent again after a change of one\'s own PIN, and once a day', 'u-owner', {}, async (t) => {
  const p = t.p;
  await switchOn(t, 'u-owner');
  const kept = () => K.sql('SELECT at,mark FROM alertsubs WHERE uid=?', ['u-owner'])[0];
  /* a day has not passed: a line coming back sends nothing */
  const first = kept();
  await p.evaluate(() => { window.dispatchEvent(new Event('online')); return true; });
  await p.waitForTimeout(1500);
  must(kept()[0] === first[0], 'sent again within the day');
  await p.evaluate(() => { const real = Date.now.bind(Date); window.__real = real; Date.now = () => real() + 86400000 + 60000; window.dispatchEvent(new Event('online')); return true; });
  await K.srvWait('the address again after a day', () => kept()[0] > first[0], 20000);
  await p.evaluate(() => { Date.now = window.__real; return true; });
  /* a new PIN makes the server's mark of the phone stale: it must be sent again under the new one */
  const before = kept();
  let pin = K.pinOf('u-owner');
  while (pin === K.pinOf('u-owner')) pin = '7' + String(100 + Math.floor(Math.random() * 900));
  await p.evaluate(() => { App.sheet('pfPin'); return true; });
  await p.waitForSelector('#pf-pin-now');
  await p.type('#pf-pin-now', K.pinOf('u-owner'));
  await p.type('#pf-pin-new', pin);
  await p.type('#pf-pin-again', pin);
  await p.click('[data-act="pfPinGo"]');
  try {
    await K.srvWait('the address again under the new PIN', () => kept() && kept()[1] !== before[1], 20000);
  } finally {
    /* the next check starts with no phone on the server, and signs in with the PIN this run made */
    await p.evaluate(() => Sync.alertsOff(localStorage.getItem('alertsAt'))).catch(() => {});
    const token = (await api('/auth/login', { userId: 'u-owner', pin })).json;
    if (token && token.token) await api('/auth/setpin', { pin: K.pinOf('u-owner'), old: pin }, token.token);
    delete tokens['u-owner'];
  }
});

check('12: a sign-out with no signal ends the browser\'s side', 'u-owner', {}, async (t) => {
  await switchOn(t, 'u-owner');
  await noSignal(t.p);
  /* what me.js's sheets keep of this person's own pages goes too (next/sheets/mine.js, where it is in the app) */
  await t.p.evaluate(() => { window.NextMine = { forget: () => { window.__forgot = true; } }; return true; });
  await signOut(t.p);
  must(await t.p.evaluate(() => window.__forgot === true), 'the sign-out did not ask NextMine to forget');
  await waitFor(t.p, () => !localStorage.getItem('tSub') && !localStorage.getItem('alertsOn'), null, 8000, 'the browser keeps ' + json(await browserHas(t.p)));
});

check('13: another person signing in ends the last one\'s alerts', null, {}, async (t) => {
  /* as a session that ran out leaves the phone: no sign-out was pressed */
  await t.p.evaluate(() => { localStorage.setItem('alertsOn', 'u-owner'); localStorage.setItem('tSub', 'https://fcm.googleapis.com/fcm/send/test-left'); localStorage.setItem('tPerm', 'granted'); return true; });
  await signIn(t.p, 'u-sup');
  await waitFor(t.p, () => !localStorage.getItem('tSub') && !localStorage.getItem('alertsOn'), null, 8000, 'the browser keeps ' + json(await browserHas(t.p)));
  must(rows('u-sup').length === 0, 'switched on for the second person, who never asked');
});

/* ================================================================= a tapped alert */

const told = (p, event, id) => p.evaluate((d) => { navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: d })); return true; }, { type: 'gs-alert', event, id });
const sheetText = (p, name) => p.evaluate((n) => { const e = document.querySelector('.k-sheet[data-sheet="' + n + '"], .dk-d[data-sheet="' + n + '"]'); return e ? e.innerText : ''; }, name);
async function opens(p, name, word, ms) {
  await waitFor(p, (a) => { const e = document.querySelector('.k-sheet[data-sheet="' + a[0] + '"], .dk-d[data-sheet="' + a[0] + '"]'); return !!e && e.innerText.indexOf(a[1]) >= 0; },
    [name, word], ms || 15000, async () => 'the ' + name + ' sheet with "' + word + '" never opened: ' + json(await p.evaluate(() => document.body.innerText.slice(0, 300))));
}
const toast = (p, text, ms) => waitFor(p, (w) => { const e = document.querySelector('.k-toast'); return !!e && e.textContent === w; }, text, ms || 8000,
  async () => 'never said "' + text + '": ' + json(await p.evaluate(() => (document.querySelector('.k-toast') || {}).textContent)));

check('20: opened by a tap with the app shut: the address is cleared, it waits for the sign-in, then opens the check', null, {}, async (t) => {
  await sendCheck(1);
  await t.p.goto(ORIGIN + '/next/?open=waiting&id=gc-al-1');
  await t.p.waitForSelector('.si');
  must((await t.p.evaluate(() => location.search)) === '', 'the address still says ' + await t.p.evaluate(() => location.search));
  await signIn(t.p, 'u-owner');
  await opens(t.p, 'inboxItem', 'XX00 AL 0001');
  must((await sheetText(t.p, 'inboxItem')).indexOf('Allow out') >= 0, 'no Allow out on it');
  await shot(t.p, 'phone-en-tap-waiting');
});

check('21: with the app open, it waits for the record to reach this phone', 'u-owner', {}, async (t) => {
  const p = t.p;
  await noSignal(p);
  await sendCheck(2);
  await told(p, 'waiting', 'gc-al-2');
  await waitFor(p, (w) => { const e = document.querySelector('.k-note.in'); return !!e && e.innerText.indexOf(w) >= 0; }, SAY.en.opening, 5000, 'nothing says that it is opening');
  await shot(p, 'phone-en-opening');
  must(!(await sheetText(p, 'inboxItem')), 'opened before the record was here');
  await p.evaluate(() => { window.__noSignal = false; window.dispatchEvent(new Event('online')); return true; });
  await opens(p, 'inboxItem', 'XX00 AL 0002', 19000);
});

check('22: a held check opens the gate\'s sheet of that bus', 'u-sup', {}, async (t) => {
  await sendCheck(3);
  await write('u-owner', 'gatechecks', 'gc-al-3', { status: 'held', decision: { reason: 'Test: fix the AC' } });
  await told(t.p, 'held', 'gc-al-3');
  await opens(t.p, 'gate', 'XX00 AL 0003', 19000);
  await shot(t.p, 'phone-en-tap-held');
});

check('23: an unsafe report opens its row, at the desk', 'u-owner', { vp: DESK }, async (t) => {
  await write('u-owner', 'driverreports', 'dr-al-1', { busId: 'b-r-01', category: 'Brakes', problem: 'Test: brakes weak', status: 'open', at: Date.now() - 60000, unsafe: true });
  await told(t.p, 'unsafe', 'dr-al-1');
  await opens(t.p, 'inboxItem', 'brakes weak', 19000);
  await shot(t.p, 'desk-en-tap-unsafe');
});

const later = async (p, lang) => { await toast(p, SAY[lang].later); };
const anySheet = (p) => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet[data-sheet], .dk-d[data-sheet]')).map((e) => e.getAttribute('data-sheet')));

/* what checks 20 and 22 leave behind, made here when one of these is run alone: an alert of a check that is not there
   would never open anything, whatever the app did */
async function twoChecks() {
  if (!K.srvRec('gatechecks', 'gc-al-1')) await sendCheck(1);
  if (!K.srvRec('gatechecks', 'gc-al-3')) { await sendCheck(3); await write('u-owner', 'gatechecks', 'gc-al-3', { status: 'held', decision: { reason: 'Test: fix the AC' } }); }
}

check('24: an open sheet stays; the latest alert tapped opens once it is closed, once', 'u-sup', {}, async (t) => {
  const p = t.p;
  await twoChecks();
  await openProfile(p);
  await told(p, 'waiting', 'gc-al-1');
  await later(p, 'en');
  await shot(p, 'phone-en-later');
  await told(p, 'held', 'gc-al-3');
  await p.waitForTimeout(1500);
  must(json(await anySheet(p)) === json(['profile']), 'over the open sheet: ' + json(await anySheet(p)));
  await shut(p);
  await opens(p, 'gate', 'XX00 AL 0003', 19000);
  await shut(p);
  await p.waitForTimeout(2000);
  must(!(await anySheet(p)).length, 'opened again, or the earlier one too: ' + json(await anySheet(p)));
});

check('24b: a sign-out forgets an alert that was waiting for a sheet to close', 'u-owner', {}, async (t) => {
  const p = t.p;
  await twoChecks();
  await openProfile(p);
  await told(p, 'waiting', 'gc-al-1');
  await later(p, 'en');
  await signOut(p);
  await signIn(p, 'u-owner');
  await p.waitForTimeout(2500);
  must(!(await anySheet(p)).length, 'opened after the sign-out: ' + json(await anySheet(p)));
});

check('24c: at the desk a pane with nothing typed is replaced, one with something typed waits', 'u-owner', { vp: DESK }, async (t) => {
  const p = t.p;
  await write('u-owner', 'driverreports', 'dr-al-2', { busId: 'b-r-01', category: 'Brakes', problem: 'Test: horn dead', status: 'open', at: Date.now() - 60000, unsafe: true });
  await openProfile(p);
  await told(p, 'unsafe', 'dr-al-2');
  await opens(p, 'inboxItem', 'horn dead', 19000);
  must(json(await anySheet(p)) === json(['inboxItem']), 'open now: ' + json(await anySheet(p)));
  must((await p.evaluate(() => (document.querySelector('.dk-back') || {}).textContent || '')).indexOf('Profile') < 0, 'it lies over Profile');
  /* something typed in the pane */
  await p.evaluate(() => { App.sheet('busAdd', {}); return true; });
  await p.waitForSelector('.dk-d[data-sheet="busAdd"] input');
  await p.type('.dk-d[data-sheet="busAdd"] input', 'XX00');
  await told(p, 'unsafe', 'dr-al-2');
  await later(p, 'en');
  await p.waitForTimeout(1500);
  must(json(await anySheet(p)) === json(['busAdd']) && (await p.evaluate(() => document.querySelector('.dk-d[data-sheet="busAdd"] input').value)) === 'XX00', 'what was typed is gone');
  /* the person lets it go by moving on, and says Discard: now nothing is in the way */
  await p.click('.dk-side [data-act="dkGo"]:not([aria-current])');
  await p.click('.k-dialog [data-v="1"]');
  await opens(p, 'inboxItem', 'horn dead', 19000);
});

check('25: a record that does not come: after 20 seconds, where to look', 'u-owner', {}, async (t) => {
  await told(t.p, 'unsafe', 'dr-al-none');
  const from = Date.now();
  await toast(t.p, SAY.en.look, 26000);
  must(Date.now() - from >= 19000, 'given up after ' + (Date.now() - from) + ' ms');
});

const nothing = async (p) => { await p.waitForTimeout(800); return !(await p.evaluate(() => !!document.querySelector('.k-note.in, .k-toast, .k-sheet'))); };
check('26: a tapped alert shows nothing to somebody who does not decide', 'u-m3', {}, async (t) => {
  await told(t.p, 'waiting', 'gc-al-1');
  must(await nothing(t.p), 'a mechanic was shown something');
});
check('27: only the four alerts do anything', 'u-owner', {}, async (t) => {
  await told(t.p, 'delete', 'gc-al-1');
  await told(t.p, '__proto__', 'gc-al-1');
  await told(t.p, 'waiting', '');
  must(await nothing(t.p), 'an alert that is none of the four did something');
});

/* ================================================================= Not sent */

check('30: a refused Inbox row is called Inbox, and the new refusals are said in Hindi', 'u-owner', { lang: 'hi' }, async (t) => {
  const p = t.p;
  const why = ['a gate check or a driver\'s report cannot be put away', 'an Inbox row is brought back, not deleted', 'a job sent back needs new after photos to close', 'sending a job back needs a reason'];
  await p.evaluate((w) => {
    Sync.refused = () => w.map((reason, i) => ({ key: 'meta|away:x' + i, store: 'meta', id: 'away:x' + i, reason, at: Date.now() }));
    App.sheet('pfRefused'); return true;
  }, why);
  await waitFor(p, () => { const e = document.querySelector('.k-sheet[data-sheet="pfRefused"]'); return !!e && e.querySelectorAll('.k-row-title').length === 4 && e.innerText.indexOf('इनबॉक्स') >= 0; }, null, 5000,
    async () => 'Not sent reads ' + json(await sheetText(p, 'pfRefused')));
  const got = await p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet[data-sheet="pfRefused"] .k-row')).map((r) => [r.querySelector('.k-row-title').textContent, r.querySelector('.k-row-sub').textContent]));
  must(got.every((g) => g[0] === 'इनबॉक्स'), 'called ' + json(got.map((g) => g[0])));
  got.forEach((g, i) => must(g[1] !== why[i] && /[ऀ-ॿ]/.test(g[1]), 'shown as the server wrote it: ' + json(g)));
  await shot(p, 'phone-hi-notsent');
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTAL_ONLY || new RegExp(process.env.NEXTAL_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who, c.o);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        '));
      } finally {
        /* the next check starts with no phone on the server: the tap of Turn off, or the sign-out, is the only way */
        if (t) {
          await t.p.evaluate(async () => { const at = localStorage.getItem('alertsAt'); if (at) await Sync.alertsOff(at); }).catch(() => {});
          await t.ctx.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await K.stopServer().catch(() => {});
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}
main().catch(async (e) => { console.log(' FAIL harness\n        ' + ((e && e.stack) || e)); await K.stopServer().catch(() => {}); process.exit(1); });
