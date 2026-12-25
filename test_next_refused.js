/* Saathi Next: a change the server does not accept is said when it happens, in a real Chrome against the real server.
 *
 * A person who tapped Allow out with no signal, or started a card they had meanwhile been taken off, read "saved" and
 * never learned that the server refused it, unless they opened Profile and looked; and there it was called
 * "gatechecks gc-m1x2...". So, with a refusal the server really makes:
 *   F1-F4  a supervisor allows a bus out with no signal, the owner holds the same check meanwhile, and the supervisor
 *          is typing a new job card when the signal comes back. On the phone (360x640) and at the desk (1366x768), in
 *          English and in Hindi: the note says it at once, with the bus and the server's reason, and where it is kept;
 *          it covers neither the form's buttons, nor the field, nor the desk's list; the form and the cursor stay as they
 *          were; a tap opens Not sent, which names the check in words and shows the whole reason.
 *          F1 waits: it is still up after 4 s.
 *   F5     a mechanic starts a card the supervisor has taken them off: their screen has no bar at the foot. Send again,
 *          refused again: it is back in the open list, with no note over it, and said again when the list is closed;
 *          dropped in another tab, the step goes back to the list; and signing out takes the note down.
 *   F6     where the note sits and how long it stays, asked of the kit itself: over the tab bar, beside a toast, clear of
 *          the field and of the phone's keyboard; its X; its time, which does not run while the page is hidden.
 *   K1-K3  the step of a refused change: each kind of record opens in its own sheet with its id, from a phone that has
 *          read none of that sheet's stores; dropping asks first; a record with no sheet, or gone from the phone, is not
 *          offered to be opened; the server's sentences of the small rules in Hindi; and at the desk. Here the refused
 *          list itself is the test's own (Sync.refused is replaced): the records are real ones on the phone.
 *   K4     what was refused of a bus's insurance because somebody else was first: one row for all of that bus, the whole
 *          sentence, no Send again, the policy to look at; and dropping it lets go of every part of it.
 *   K5     with the list itself on the screen a refusal is a row there and no note over it; one that came while a step
 *          stood there goes when the list is back; and two people changing one thing, which is no row, is still said.
 *
 * Run: node test_next_refused.js
 * Env: NEXTREF_PORT   the server's port (8981 unless said; scripts/run-tests.py hands it one of its own; never 8766 or
 *                     8800-8919)
 *      CHROME_BIN     the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTREF_ONLY   a pattern: only the checks whose name it matches run
 *      NEXTREF_SHOTS  a folder: what the note and the list look like is written there, at their size
 * The records are v2_real_records.js's (everything invented), plus a bus and its driver per check and a card for a
 * mechanic who has no other. The server is sync_server.py from this tree on a throwaway database (v2_browser_kit.js);
 * what the other people do goes through its own /push, by their own logins. Every login gets a random PIN there, never
 * printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTREF_PORT = process.env.NEXTREF_PORT || '8981';
const fs = require('fs');
const path = require('path');
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

/* This suite's own buses, invented like the rest ("XX00": no state has that code), each with the driver who takes it out. */
const REG = { 'phone-en': 'XX00 RR 0501', 'phone-hi': 'XX00 RR 0502', 'desk-en': 'XX00 RR 0503', 'desk-hi': 'XX00 RR 0504', mechanic: 'XX00 RR 0505' };
const busOf = (k) => 'b-ref-' + k, crewOf = (k) => 'c-ref-' + k, CARD = 'j-ref-mechanic';
const FIXTURE = '\n# ---- test_next_refused.js: a bus and its driver per check, and one card for a mechanic who has no other ----\n' +
  'for bid, reg, cid in ' + JSON.stringify(Object.keys(REG).map((k) => [busOf(k), REG[k], crewOf(k)])) + ':\n' +
  '    rec("buses", bid, {"regNo": reg, "routeLabel": "Test City A - Test City B", "status": "active", "odometer": 100000})\n' +
  '    rec("drivers", cid, {"name": "Test Driver " + reg[-4:], "phone": "00000 00000", "crewRole": "driver", "status": "active",\n' +
  '        "busId": bid, "driverSlot": 1, "docs": {}, "userId": None})\n' +
  'card("' + CARD + '", "' + busOf('mechanic') + '", "Test fault: horn is weak", "open", 0.1, assignees=[{"userId": "u-m3", "task": "Electrical"}], assignedTo="u-m3")\n' +
  'make_user("sup2", "Test Second Supervisor", "supervisor")\n' +
  'rec("incidents", "inc-ref", {"crewId": "c-r-lic", "busId": "b-r-01", "at": now - DAY, "type": "other", "note": "Test incident"})\n' +
  'rec("crewnotes", "cn-ref", {"crewId": "c-r-lic", "at": now - DAY, "text": "Test note", "by": "u-owner"})\n' +
  'rec("def", "def-ref", {"busId": "b-r-03", "litres": 20, "cost": 1200, "odometer": 400800, "at": now - DAY, "by": "u-sup"})\n' +
  'rec("trips", "trip-ref", {"busId": "b-r-01", "driverId": "c-r-lic", "allowance": 5000, "startedAt": now - DAY, "status": "active", "by": "u-sup", "expenses": []})\n' +
  'rec("breakdowns", "bd-ref", {"busId": "b-r-01", "system": "engine", "description": "Test breakdown", "at": now - DAY, "place": "Test Place", "odometer": 0, "downtimeHours": 1, "towed": False, "jobId": None, "reportedBy": "u-sup"})\n' +
  'rec("incidents", "inc-ref-acc", {"driverId": "c-r-lic", "busId": "b-r-01", "at": now - DAY, "type": "accident", "note": "Test accident", "by": "u-sup"})\n' +
  'rec("claims", "cl-inc-ref-acc", {"incidentId": "inc-ref-acc", "driverId": "c-r-lic"})\n' +
  'rec("ledger", "l-ref-nopart", {"partId": "p-none", "type": "out", "qty": 1, "at": now - DAY, "by": "u-store"})\n';
const K = kit({ prefix: 'NEXTREF', tag: 'ref', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-m3'], fixture: RR.FIXTURE + FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTREF_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };

/* What a person reads, written out here and not looked up in the app. The reason is the server's own sentence, shown as
   it came, but for the two about a gate check that the app says in the person's language. */
const SAY = {
  en: { title: 'The server did not take a change', gate: 'Gate check: ', job: 'Job card: ', where: 'It is in Profile, under Not sent.', list: 'Not sent' },
  hi: { title: 'सर्वर ने एक बदलाव नहीं लिया', gate: 'गेट चेक: ', job: 'जॉब कार्ड: ', where: 'यह प्रोफ़ाइल में "भेजा नहीं गया" के नीचे है।', list: 'भेजा नहीं गया' }
};
const KNOWN = {
  'this check changed after you decided: look at it again, then decide': {
    en: 'This check changed after you decided. Look at it again, then decide.', hi: 'आपके फ़ैसले के बाद यह जाँच बदल गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' },
  'this check was sent again after you opened it: look at it again, then decide': {
    en: 'This check was sent again after you opened it. Look at it again, then decide.', hi: 'यह जाँच आपके खोलने के बाद फिर से भेजी गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' }
};
const reasonIn = (why, lang) => (KNOWN[why] ? KNOWN[why][lang] : why);

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, lang, fn) { CHECKS.push({ name, who, vp, lang, fn }); }

/* ---------- the other people's devices: their own logins, over the server's own requests ---------- */
async function api(where, body, token) {
  const r = await fetch(ORIGIN + where, { method: 'POST', body: JSON.stringify(body),
    headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const tokens = {};
async function tokenFor(uid) {
  if (!tokens[uid]) {
    const r = await api('/auth/login', { userId: uid, pin: K.pinOf(uid) });
    must(r.status === 200 && r.json && r.json.token, 'could not sign ' + uid + ' in over HTTP: ' + r.status);
    tokens[uid] = r.json.token;
  }
  return tokens[uid];
}
/* `over` written onto the record as the server holds it, by this login; the record as the server then holds it */
async function write(uid, store, id, over) {
  const cur = K.srvRec(store, id) || {};
  const at = Math.max(Date.now(), (cur.updatedAt || 0) + 1);
  const r = await api('/push', { deviceId: 'ref-' + uid, records: [{ store, id, updatedAt: at, data: Object.assign({}, cur, over, { id, updatedAt: at }) }] }, await tokenFor(uid));
  must(r.status === 200 && r.json && !(r.json.refused || []).length, 'the server did not take ' + uid + '\'s ' + store + ' ' + json(over).slice(0, 80) + ': ' + r.status + ' ' + json(r.json));
  return K.srvRec(store, id);
}
const KEYS = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'];
const PHOTO = ['ac', 'blankets', 'cabin'];
/* The first supervisor starts a check, the AC fails, and it goes to the office. */
async function sendCheck(key, id) {
  const at = Date.now() - 60000;
  const items = KEYS.reduce((o, k) => { o[k] = k === 'ac' ? { ok: false, note: 'Not cold at the back', photo: '' } : { ok: true, note: '', photo: PHOTO.indexOf(k) >= 0 ? '/uploads/gate.jpg' : '' }; return o; }, {});
  await write('u-sup', 'gatechecks', id, { busId: busOf(key), regNo: REG[key], driverId: crewOf(key), startedAt: at, date: new Date(at + 19800000).toISOString().slice(0, 10),
    selfie: '/uploads/selfie.jpg', faceVerified: false, lat: null, lng: null, onDutyBoard: true, status: 'open', items });
  return write('u-sup', 'gatechecks', id, { status: 'awaiting' });
}

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp, lang) {
  const ctx = await browser.newContext({ viewport: vp });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((a) => { try { localStorage.setItem('v2SyncUrl', a.u); localStorage.setItem('nextLang', a.l); } catch (e) { /* none */ } }, { u: ORIGIN, l: lang });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(ORIGIN + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await p.waitForSelector(face + ', .si [data-act="all"]');
  if (!(await p.$(face))) await p.click('.si [data-act="all"]');
  await p.click(face);
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling; } catch (e) { return false; } }, null, { timeout: 90000 });
  return { ctx, p, errors };
}
async function waitFor(p, fn, arg, ms, why) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
/* the signal goes: nothing the sync asks is answered. It comes back as Chrome says it does, with `online`. */
const signal = (p, on) => p.evaluate((o) => {
  if (!window.__fetch) {
    window.__fetch = window.fetch;
    window.fetch = function (u) { return window.__noSignal && /\/(pull|push)\b/.test(String((u && u.url) || u)) ? Promise.reject(new TypeError('Failed to fetch')) : window.__fetch.apply(this, arguments); };
  }
  window.__noSignal = !o;
  if (o) window.dispatchEvent(new Event('online'));
  return true;
}, on);
const lines = (p) => p.evaluate(() => { const e = document.querySelector('.k-note.in .k-note-b'); return e ? e.innerText.split('\n').map((s) => s.trim()).filter(Boolean) : null; });
const refusedNow = (p, key) => p.evaluate((k) => { const r = Sync.refused().filter((x) => x.key === k)[0]; return r ? r.reason : null; }, key);
/* The note, once the server has answered: its lines are the title, the record, the reason and where it is kept. */
async function saysRefused(t, key, record) {
  const say = SAY[t.lang];
  await waitFor(t.p, (k) => Sync.refused().some((r) => r.key === k), key, 30000, 'the server took the change, or never answered, so there is nothing to say');
  await waitFor(t.p, () => !!document.querySelector('.k-note.in'), null, 3000, async () => 'the server did not take the change ("' + await refusedNow(t.p, key) + '") and nothing on the screen says so');
  const want = [say.title, record, reasonIn(await refusedNow(t.p, key), t.lang), say.where], got = await lines(t.p);
  must(json(got) === json(want), 'the note reads ' + json(got) + ', not ' + json(want));
}
/* The whole of what shares the screen with the note, as the person sees it. `seen`: nothing is drawn over the note. */
const place = (p) => p.evaluate(() => {
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null; };
  const n = document.querySelector('.k-note'), r = box(n), a = document.activeElement, q = (s) => box(document.querySelector(s));
  const sheets = document.querySelectorAll('.k-sheet'), top = sheets[sheets.length - 1] || document.querySelector('.dk-d');
  const hits = !r ? [] : [[r.left + 24, r.top + 6], [(r.left + r.right) / 2, (r.top + r.bottom) / 2], [r.right - 24, r.bottom - 6]].map((x) => document.elementFromPoint(x[0], x[1]));
  return { note: r, seen: !!n && getComputedStyle(n).visibility === 'visible' && hits.length === 3 && hits.every((h) => !!h && n.contains(h)), view: { w: innerWidth, h: innerHeight },
    bar: sheets.length ? null : q('.k-tabbar-in'), head: top ? box(top.querySelector('.k-sheet-head')) : null, buttons: top ? box(top.querySelector('.k-sheet-act')) : null,
    side: q('.dk-side'), list: q('.dk-list'), field: a && /^(INPUT|TEXTAREA)$/.test(a.tagName) ? box(a) : null, toast: q('.k-toast') };
});
/* it slides in, for as long as a busy machine takes: measured before it rests, it is lower than it will be */
const rests = (p) => waitFor(p, () => { const n = document.querySelector('.k-note'), c = n && getComputedStyle(n); return !!c && c.opacity === '1' && c.transform === 'none'; }, null, 5000, 'the note never comes to rest');
const apart = (a, b) => !a || !b || a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left;
function wellPlaced(w) {
  must(w.note && w.seen, 'the note cannot be seen: ' + json(w));
  must(w.note.top >= 0 && w.note.left >= 0 && w.note.bottom <= w.view.h && w.note.right <= w.view.w, 'the note is off the screen: ' + json(w));
  ['bar', 'head', 'buttons', 'side', 'list', 'field', 'toast'].forEach((k) => must(apart(w.note, w[k]), 'the note covers the ' + k + ': ' + json({ note: w.note, [k]: w[k] })));
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }
async function shot(p, name) {
  if (!process.env.NEXTREF_SHOTS) return;
  fs.mkdirSync(process.env.NEXTREF_SHOTS, { recursive: true });
  await p.waitForTimeout(350);                       // sheets and notes slide in
  await p.screenshot({ path: path.join(process.env.NEXTREF_SHOTS, name + '.png') });
}
/* text put in as the keyboard puts it, wherever the cursor is now: nothing is clicked first */
const keys = (p, text) => p.evaluate((x) => document.execCommand('insertText', false, x), text);
const field = (p) => p.evaluate(() => { const a = document.activeElement; return { id: a && a.id, value: a && a.value }; });

const textOf = (p, s) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.innerText : ''; }, s);
/* every button at the foot of the step is on the screen, with its words whole */
const whole = (p) => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet-act .k-btn, .dk-detail .k-btn')).every((b) => {
  const r = b.getBoundingClientRect(), w = b.querySelector('span');
  return r.bottom <= innerHeight && r.right <= innerWidth && w.scrollWidth <= b.clientWidth;
}));

/* ================================================================= F1-F4: Allow out, refused while they type */

const LIST = { phone: '.k-sheet[data-sheet="pfRefused"]', desk: '.dk-detail .dk-d[data-sheet="pfRefused"]' };
const FORM = { phone: '.k-sheet[data-sheet="newJob"]', desk: '.dk-detail .dk-d[data-sheet="newJob"]' };

/* Not sent, open: this one row says the record and the whole reason, is pressed as a whole, and nothing on it is an id. */
async function listNames(t, at, id, record, why) {
  await t.p.waitForSelector(LIST[at]);
  await waitFor(t.p, (a) => { const e = document.querySelector(a.s); return !!e && e.innerText.indexOf(a.w) >= 0; }, { s: LIST[at], w: record }, 5000,
    async () => 'Not sent does not name the record: ' + json(await t.p.evaluate((s) => document.querySelector(s).innerText, LIST[at])));
  const row = await t.p.evaluate((s) => {
    const e = document.querySelector(s), r = e.querySelector('.k-row'), sub = r.querySelector('.k-row-sub'), b = sub.getBoundingClientRect();
    return { all: e.innerText, title: r.querySelector('.k-row-title').innerText, sub: sub.innerText, cut: sub.scrollWidth > sub.clientWidth || sub.scrollHeight > sub.clientHeight,
      pressed: r.tagName === 'BUTTON' && !e.querySelector('.pf-pill'), inView: b.right <= innerWidth };
  }, LIST[at]);
  must(row.title === record && row.sub === why, 'the row reads ' + json([row.title, row.sub]) + ', not ' + json([record, why]));
  must(!row.cut && row.inView && row.pressed, 'the reason is cut, or the row is not one to press: ' + json(row));
  must(row.all.indexOf(id) < 0 && !/gatechecks|jobcards/.test(row.all), 'the list shows an id or a table\'s name: ' + json(row.all));
}

['en', 'hi'].forEach((lang) => ['phone', 'desk'].forEach((at) => {
  const key = at + '-' + lang, id = 'gc-ref-' + key, record = SAY[lang].gate + REG[key], first = key === 'phone-en';
  check('F' + (['phone-en', 'desk-en', 'phone-hi', 'desk-hi'].indexOf(key) + 1) + ', supervisor, ' + (at === 'phone' ? 'phone 360x640' : 'desk 1366x768') + ', ' + (lang === 'en' ? 'English' : 'Hindi') +
    ': Allow out that the server does not take is said while they type a new job card, without touching the form, and a tap opens Not sent, which names the check', 'sup2', at === 'phone' ? PHONE : DESK, lang, async (t) => {
    const p = t.p, go = (place) => p.click(at === 'phone' ? '.k-tab[data-args="' + place + '"]' : '.dk-side [data-act="dkGo"][data-args="' + place + '"]');
    const screen = at === 'phone' ? '#screen' : '.dk-list', item = at === 'phone' ? '.k-sheet[data-sheet="inboxItem"]' : '.dk-detail .dk-d[data-sheet="inboxItem"]';
    await sendCheck(key, id);
    await waitFor(p, (i) => ((S.cache && S.cache.gatechecks) || []).some((c) => c.id === i && c.status === 'awaiting'), id, 30000, 'the device never got the check');
    await signal(p, false);
    await go('inbox');
    await p.click(screen + ' [data-act="n4Item"][data-args="gateDecide:' + id + '"]');
    await p.type(item + ' #n4-reason', 'Test: AC is fine for one trip');
    await p.click(item + ' [data-act="n4Go"]');
    await waitFor(p, (i) => Promise.resolve(DB.get('gatechecks', i)).then((c) => c.status === 'approved'), id, 8000, 'Allow out was not saved on the device');
    await write('u-owner', 'gatechecks', id, { status: 'held', decision: { reason: 'Test: fix the AC first' } });
    /* a new job card, half typed */
    await go('yard');
    await p.click(screen + ' [data-act="flNew"]');
    await p.type(FORM[at] + ' #fl-nj-problem', 'Test: wiper');
    await p.evaluate((s) => { document.querySelector(s).__same = true; return true; }, FORM[at]);
    await signal(p, true);
    await saysRefused(t, 'gatechecks|' + id, record);
    const cameAt = Date.now();
    await rests(p);
    wellPlaced(await place(p));
    must((await field(p)).id === 'fl-nj-problem', 'the note took the cursor: it is on ' + json(await field(p)));
    await keys(p, ' motor dead');
    must((await field(p)).value === 'Test: wiper motor dead', 'the typing went elsewhere: ' + json(await field(p)));
    must(await p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.__same === true; }, FORM[at]), 'the form was closed or drawn again');
    await shot(p, key + '-note');
    if (first) {
      await p.waitForTimeout(Math.max(0, cameAt + 4000 - Date.now()));
      must(await lines(p), 'the note is gone after 4 s');
    }
    /* On the desk the list takes the form's place in the pane, so it asks first; Keep editing leaves both. */
    await p.click('.k-note-b');
    if (at === 'desk') {
      await p.click('.k-dialog [data-v="0"]');
      await waitFor(p, () => !document.querySelector('.k-dialog'), null, 3000, 'the question stays');
      must(await p.evaluate((s) => document.querySelector(s + ' #fl-nj-problem').value, FORM.desk) === 'Test: wiper motor dead', 'Keep editing lost the form');
      must(await lines(p), 'the note went although its list was not opened');
      await p.click('.k-note-b');
      await p.click('.k-dialog [data-v="1"]');
    }
    const why = reasonIn(await refusedNow(p, 'gatechecks|' + id), lang);
    await listNames(t, at, id, record, why);
    must((await p.evaluate((s) => document.querySelector(s + ' .k-sheet-title').innerText, LIST[at])) === SAY[lang].list, 'the list is not called Not sent');
    await waitFor(p, () => !document.querySelector('.k-note'), null, 2000, 'the list is open and the note is still over it');
    await shot(p, key + '-list');
    if (at === 'phone') must(await p.evaluate((s) => { const e = document.querySelector(s); return !!e && e.__same === true && e.querySelector('#fl-nj-problem').value === 'Test: wiper motor dead'; }, FORM.phone), 'the form under the list is gone');
    noErrors(t);
  });
}));

/* ================================================================= F5: a mechanic, whose screen has no bar */

check('F5, mechanic, phone 360x640: a card started after the supervisor took them off it is said to be refused, with its bus and fault; refused again after Send again it is back in the open list, and said again when the list is closed; dropped in another tab, its step goes back to the list; and signing out takes the note down', 'u-m3', PHONE, 'en', async (t) => {
  const p = t.p, start = '#screen [data-act="flStart"][data-args="' + CARD + '"]', record = SAY.en.job + REG.mechanic + ' · Test fault: horn is weak';
  await p.waitForSelector(start);
  await signal(p, false);
  await p.click(start);
  await waitFor(p, (i) => Promise.resolve(DB.get('jobcards', i)).then((c) => c.startAt > 0), CARD, 8000, 'Start was not saved on the device');
  await write('u-sup', 'jobcards', CARD, { assignees: [{ userId: 'u-m1', task: 'Electrical' }], assignedTo: 'u-m1' });
  await signal(p, true);
  await saysRefused(t, 'jobcards|' + CARD, record);
  await rests(p);
  wellPlaced(await place(p));
  await shot(p, 'mechanic-note');
  await p.click('.k-note-b');
  const why = await refusedNow(p, 'jobcards|' + CARD);
  await listNames(t, 'phone', CARD, record, why);
  /* Its step says why and when, and offers the card, which is still on this phone as they started it */
  await p.click(LIST.phone + ' [data-act="pfFix"]');
  await p.waitForSelector(LIST.phone + ' [data-act="pfAgain"]');
  const step = await textOf(p, LIST.phone);
  must([record, 'Why', why, 'When', 'It opens with your change in it. Put it right and save, or drop it.'].every((x) => step.indexOf(x) >= 0), 'the step reads ' + json(step));
  must(await p.$(LIST.phone + ' [data-act="pfOpenIt"]') && await p.$(LIST.phone + ' [data-act="pfDropMine"]'), 'the step lacks a button');
  must(await whole(p), 'a button of the step is off the screen or its words are cut');
  await shot(p, 'mechanic-step');
  /* Send again sends it as it is, so the server refuses it again: the list, open all the while, has it back, and no note
     lies over it */
  const again = async () => {
    await p.click(LIST.phone + ' [data-act="pfAgain"]');
    await waitFor(p, () => !Sync.refused().length, null, 2000, 'Send again did not take it off the list');
  };
  await again();
  await waitFor(p, (k) => Sync.refused().some((r) => r.key === k), 'jobcards|' + CARD, 30000, 'sent again, and the server took it, or never answered');
  await listNames(t, 'phone', CARD, record, why);
  await p.waitForTimeout(500);
  must(!(await lines(p)), 'the open list has it back, and a note over it says it once more: ' + json(await lines(p)));
  await shot(p, 'mechanic-again');
  /* sent again, and the list left before the server answers: said again */
  await signal(p, false);
  await p.click(LIST.phone + ' [data-act="pfFix"]');
  await p.waitForSelector(LIST.phone + ' [data-act="pfAgain"]');
  await again();
  await p.click(LIST.phone + ' .k-close');
  await waitFor(p, (s) => !document.querySelector(s), LIST.phone, 5000, 'the list did not close');
  await signal(p, true);
  await saysRefused(t, 'jobcards|' + CARD, record);
  await rests(p);
  wellPlaced(await place(p));
  await p.click('.k-note-b');
  await listNames(t, 'phone', CARD, record, why);
  /* a second tab of the same phone drops it while its step is open in the first */
  await p.click(LIST.phone + ' [data-act="pfFix"]');
  await p.waitForSelector(LIST.phone + ' [data-act="pfDropMine"]');
  const other = await t.ctx.newPage();
  await other.goto(ORIGIN + '/next/');
  await other.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await waitFor(other, () => Sync.refused().length === 1, null, 10000, 'the second tab does not have the refused change');
  await other.evaluate(() => Promise.resolve(Sync.discard(Sync.refused()[0].key)).then(() => true));
  await waitFor(p, (s) => { const e = document.querySelector(s); return !!e && !e.querySelector('[data-act="pfDropMine"]') && !e.querySelector('[data-act="pfFix"]') && e.innerText.indexOf('Not sent') >= 0; }, LIST.phone, 5000,
    async () => 'dropped in another tab, and this one still shows: ' + json(await textOf(p, LIST.phone)));
  await p.evaluate(() => { App.signOut(); return true; });
  await p.waitForSelector('.si-pad');
  await waitFor(p, () => !document.querySelector('.k-note'), null, 2000, 'signed out, and the note is left up for the next person');
  noErrors(t);
});

/* ================================================================= F6: where it sits, and how long it stays */

check('F6, phone 360x640: the note keeps off the tab bar, a toast, the field and the keyboard, its X leaves the cursor alone, and it stays for some 15 seconds of being looked at', 'sup2', PHONE, 'en', async (t) => {
  const p = t.p, up = () => p.evaluate(() => !!document.querySelector('.k-note.in'));
  const put = () => p.evaluate(() => { Kit.note({ title: 'Test note', lines: ['Test <i>line</i> one', 'Test line two that is long enough to need a second row on a phone'], onTap: function () {} }); return true; });
  const settled = async () => { await p.waitForTimeout(600); await rests(p); };       // it is placed again four times a second
  must(await p.evaluate(() => typeof Kit.note === 'function'), 'the kit has no note');
  await p.waitForSelector('.k-tabbar-in');
  /* what was said before it is taken down ("Saved", when it was not); what is said after it stands beside it */
  await p.evaluate(() => { Kit.toast('Test: saved'); return true; });
  await put();
  must(!(await p.evaluate(() => Array.from(document.querySelectorAll('.k-toast')).some((e) => e.innerText === 'Test: saved'))), 'the toast from before it still says "saved"');
  must((await lines(p))[1] === 'Test <i>line</i> one', 'what a person typed is not shown as they typed it: ' + json(await lines(p)));
  await settled();
  let w = await place(p);
  wellPlaced(w);
  must(w.bar && w.bar.top - w.note.bottom <= 16, 'it floats away from the tab bar: ' + json(w));
  await p.evaluate(() => { Kit.toast('Test: a toast long enough to take three rows of the phone, so that it stands well above the bar at the foot of the screen'); return true; });
  await settled();
  w = await place(p);
  must(w.toast, 'the toast did not show');
  wellPlaced(w);
  await shot(p, 'kit-note-and-toast');
  await waitFor(p, () => !document.querySelector('.k-toast'), null, 6000, 'the toast stays');
  must(await up(), 'the toast took the note with it');
  /* a field where the note would sit: it goes above it, and its X does not take the cursor */
  await p.click('#screen [data-act="flNew"]');
  await p.click(FORM.phone + ' #fl-nj-problem');
  const fieldAt = (margin, scroll) => p.evaluate((a) => {
    const f = document.querySelector(a.s + ' #fl-nj-problem');
    f.style.marginTop = a.m + 'px'; document.querySelector(a.s + ' .k-sheet-body').scrollTop = a.y; f.focus({ preventScroll: true });
    return true;
  }, { s: FORM.phone, m: margin, y: scroll });
  await fieldAt(120, 0);
  await put();
  await settled();
  w = await place(p);
  must(w.field && w.buttons.top - w.field.bottom < w.note.bottom - w.note.top, 'the check itself: the field is not where the note would sit: ' + json(w));
  wellPlaced(w);
  await p.click('.k-note-x');
  await waitFor(p, () => !document.querySelector('.k-note'), null, 2000, 'its X does not take it down');
  must((await field(p)).id === 'fl-nj-problem', 'its X took the cursor');
  /* the phone's keyboard: what is behind it nobody sees. Where the field and it leave no other room, the sheet's title is
     what the note may be over, never the field. */
  await put();
  for (const k of [{ keyboard: 500, scroll: 0 }, { keyboard: 330, scroll: 0 }, { keyboard: 330, scroll: 70, tight: true }]) {
    await fieldAt(0, k.scroll);
    await p.evaluate((h) => { Object.defineProperty(window, 'visualViewport', { configurable: true, value: { offsetTop: 0, offsetLeft: 0, width: innerWidth, height: h, scale: 1 } }); return true; }, k.keyboard);
    await settled();
    w = await place(p);
    if (k.tight) { must(w.field.top - w.head.bottom < w.note.bottom - w.note.top && k.keyboard - w.field.bottom < w.note.bottom - w.note.top, 'the check itself: there is room beside the field: ' + json(w)); w.head = null; }
    wellPlaced(w);
    must(w.note.bottom <= k.keyboard, 'it is behind the keyboard: ' + json(w));
  }
  await p.evaluate(() => { delete window.visualViewport; return true; });
  await settled();                                   // the keyboard is gone: the note goes back to where it was, and its X with it
  await p.click('.k-note-x');
  await waitFor(p, () => !document.querySelector('.k-note'), null, 2000, 'its X does not take it down');
  /* its time, counted by hand: the kit's own ticks, run here as fast as they go. On a page nobody looks at none of it passes. */
  await p.evaluate(() => { const real = window.setInterval; window.setInterval = (fn, ms) => { window.__tick = { fn, ms }; return 0; }; Kit.note({ title: 'Test note', lines: [] }); window.setInterval = real; return true; });
  const pass = (seconds) => p.evaluate((s) => { for (let i = 0; i < s * 1000 / __tick.ms && document.querySelector('.k-note.in'); i++) __tick.fn(); return !!document.querySelector('.k-note.in'); }, seconds);
  await p.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); return true; });
  must(await pass(120), 'its time ran out while the page was hidden');
  await p.evaluate(() => { delete document.hidden; return true; });
  must(await pass(10), 'it is gone within 10 s of being looked at');
  await put();                                       // the next one takes its place, with a time of its own
  must(await pass(10), 'the next one had only what was left of the time of the one before');
  must(!(await pass(10)), 'it is still up after 20 s of being looked at');
  noErrors(t);
});

/* ================================================================= K1-K3: what can be done about a refused change */

/* The refused list is the test's own from here: what the server refused is F1-F5's business. */
const ownList = (p) => p.evaluate(() => {
  window.__refused = []; window.__done = [];
  Sync.refused = () => window.__refused.slice();
  const off = (what, key) => { window.__done.push(what + ' ' + key); window.__refused = window.__refused.filter((r) => r.key !== key); };
  Sync.retry = (key) => { off('sent', key); return true; };
  Sync.discard = (key) => { off('dropped', key); return Promise.resolve(true); };
  window.__opened = [];
  const sheet = App.sheet;
  App.sheet = (name, args, el) => { window.__opened.push([name, args]); return sheet(name, args, el); };
  return true;
});
const refuse = (p, list) => p.evaluate((l) => {
  window.__refused = l.map((r, i) => ({ key: r[0] + '|' + r[1], store: r[0], id: r[1], reason: r[2] || 'test: refused', status: 403, at: Date.now() - i * 1000, by: '' }));
  return true;
}, list);
const row = (at, store, id) => LIST[at] + ' [data-act="pfFix"][data-args="' + store + '|' + id + '"]';
/* a phone that has shown no screen of these kinds has read none of their stores */
const unread = (p) => p.evaluate(() => { Object.keys(S.cache).forEach((k) => { delete S.cache[k]; }); return true; });
const shutAll = async (p) => {
  for (let i = 0; i < 4; i++) {
    const open = await p.evaluate(() => { const all = document.querySelectorAll('.k-sheet .k-close'); if (!all.length) return false; all[all.length - 1].click(); return true; });
    if (!open) break;
    await p.waitForTimeout(450);
  }
  await waitFor(p, () => !document.querySelector('.k-sheet'), null, 3000, 'a sheet stays open');
};

/* store, id, the sheet it opens in, what that is opened with, and what of the record it then shows */
const KINDS = [
  ['jobcards', RR.R.cards.open, 'job', { id: RR.R.cards.open }, RR.R.regs.b1],
  ['buses', RR.R.buses.b2, 'bus', { id: RR.R.buses.b2 }, RR.R.regs.b2],
  ['drivers', RR.R.crew.lic, 'person', { id: RR.R.crew.lic }, 'Test Driver Licence'],
  ['incidents', 'inc-ref', 'person', { id: RR.R.crew.lic }, 'Test Driver Licence'],
  ['crewnotes', 'cn-ref', 'person', { id: RR.R.crew.lic }, 'Test Driver Licence'],
  ['parts', RR.R.parts.pad, 'part', { id: RR.R.parts.pad }, 'Test Brake Pad'],
  ['ledger', 'l-r-1', 'part', { id: RR.R.parts.pad }, 'Test Brake Pad'],
  ['fuel', 'fu-r-3', 'fuelFill', { key: 'fuel:fu-r-3' }, RR.R.regs.b3],
  ['def', 'def-ref', 'fuelFill', { key: 'def:def-ref' }, RR.R.regs.b3],
  ['purchases', RR.R.bill, 'ctBill', { id: RR.R.bill }, 'Test Motors'],
  ['vendors', 'vend-r-1', 'supplier', { id: 'vend-r-1', name: 'Test Motors' }, 'Test Motors'],
  ['trips', 'trip-ref', 'trip', { id: 'trip-ref' }, RR.R.regs.b1],
  ['breakdowns', 'bd-ref', 'breakdown', { id: 'bd-ref' }, RR.R.regs.b1],
  ['claims', 'cl-inc-ref-acc', 'claim', { incidentId: 'inc-ref-acc' }, RR.R.regs.b1],
  ['policies', 'po-' + RR.R.buses.b2 + '-2027-01-01', 'policy', { busId: RR.R.buses.b2 }, RR.R.regs.b2]
];

check('K1, owner, phone 360x640: each kind of record opens from its step in its own sheet with its id, and Not sent and Profile are left', 'u-owner', PHONE, 'en', async (t) => {
  const p = t.p, wrong = [];
  await ownList(p);
  for (const [store, id, sheet, args, text] of KINDS) {
    try {
      await refuse(p, [[store, id]]);
      await p.evaluate(() => { App.sheet('profile'); return true; });
      await p.click('.k-sheet[data-sheet="profile"] [data-act="pfRefusedOpen"]');
      await p.click(row('phone', store, id));
      await p.waitForSelector(LIST.phone + ' [data-act="pfOpenIt"]', { timeout: 5000 });
      await unread(p);
      await p.evaluate(() => { window.__opened.length = 0; return true; });
      await p.click(LIST.phone + ' [data-act="pfOpenIt"]');
      await waitFor(p, (a) => { const e = document.querySelector('.k-sheet[data-sheet="' + a[0] + '"]'); return !!e && e.innerText.indexOf(a[1]) >= 0; }, [sheet, text], 6000,
        async () => 'no sheet ' + sheet + ' showing ' + text + '; on the screen: ' + json((await p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet')).map((e) => e.getAttribute('data-sheet') + ': ' + e.innerText.slice(0, 120))))));
      const got = await p.evaluate(() => window.__opened);
      must(json(got) === json([[sheet, args]]), 'opened as ' + json(got) + ', not ' + json([[sheet, args]]));
      must(!(await p.$(LIST.phone)) && !(await p.$('.k-sheet[data-sheet="profile"]')), 'Not sent or Profile is left open under it');
    } catch (e) { wrong.push(store + ': ' + e.message); }
    await shutAll(p);
  }
  must(!wrong.length, wrong.join('\n'));
  noErrors(t);
});

check('K2, owner, phone 360x640, Hindi: dropping asks first; a record with no sheet, or gone from the phone, is not offered to be opened; Back and Send again go to the list', 'u-owner', PHONE, 'hi', async (t) => {
  const p = t.p, job = 'jobcards|' + RR.R.cards.open, MINE = 'यह आपके बदलाव के साथ खुलेगा। ठीक करके दर्ज कीजिए, या बदलाव हटाइए।';
  const step = async (store, id) => { await p.click(row('phone', store, id)); await p.waitForSelector(LIST.phone + ' [data-act="pfDropMine"]', { timeout: 5000 }); return textOf(p, LIST.phone); };
  const listed = () => p.evaluate((s) => Array.from(document.querySelectorAll(s + ' [data-act="pfFix"]')).map((e) => e.getAttribute('data-args')), LIST.phone);
  const none = [['meta', 'garage'], ['jobcards', 'no-such-card'], ['ledger', 'l-ref-nopart'], ['crewnotes', 'cn-ref']];
  await ownList(p);
  await p.evaluate(() => DB.patch('crewnotes', 'cn-ref', (r) => { r._deleted = true; return r; }).then(() => true));
  await refuse(p, [['jobcards', RR.R.cards.open, 'a bill cannot be changed after it is entered']].concat(none));
  await p.evaluate(() => { App.sheet('pfRefused'); return true; });
  await p.waitForSelector(row('phone', 'jobcards', RR.R.cards.open));
  for (const [store, id] of none) {
    const text = await step(store, id);
    must(!(await p.$(LIST.phone + ' [data-act="pfOpenIt"]')) && text.indexOf(MINE) < 0, store + ' ' + id + ' is offered to be opened: ' + json(text));
    await p.click(LIST.phone + ' [data-act="stepBack"]');
    await p.waitForSelector(row('phone', store, id));
  }
  const text = await step('jobcards', RR.R.cards.open);
  must(['वजह', 'दर्ज होने के बाद बिल नहीं बदला जा सकता।', 'कब', MINE, 'खोलें', 'फिर भेजें', 'मेरा बदलाव हटाएं'].every((x) => text.indexOf(x) >= 0), 'the step reads ' + json(text));
  must(await whole(p), 'a button of the step is off the screen or its words are cut');
  /* the note about what the server itself refused meanwhile lies over the step */
  await p.evaluate(() => { const x = document.querySelector('.k-note-x'); if (x) x.click(); return true; });
  await waitFor(p, () => !document.querySelector('.k-note'), null, 2000, 'the note stays');
  await shot(p, 'refused-step-hi');
  await p.click(LIST.phone + ' [data-act="pfDropMine"]');
  await p.waitForSelector('.k-dialog [data-v="0"]');
  must((await textOf(p, '.k-dialog')).indexOf('यह बदलाव हटा दें?') >= 0, 'the question is not asked');
  await p.click('.k-dialog [data-v="0"]');
  await waitFor(p, () => !document.querySelector('.k-dialog'), null, 3000, 'the question stays');
  must(!(await p.evaluate(() => window.__done.length)) && await p.$(LIST.phone + ' [data-act="pfDropMine"]'), 'said no, and it was dropped or the step left');
  await p.click(LIST.phone + ' [data-act="pfDropMine"]');
  await p.click('.k-dialog [data-v="1"]');
  await p.waitForSelector(row('phone', 'meta', 'garage'), { timeout: 5000 });
  must(json(await p.evaluate(() => window.__done)) === json(['dropped ' + job]), 'done: ' + json(await p.evaluate(() => window.__done)));
  must(json(await listed()) === json(none.map((n) => n.join('|'))), 'the list after dropping: ' + json(await listed()));
  await step('meta', 'garage');
  await p.click(LIST.phone + ' [data-act="pfAgain"]');
  await p.waitForSelector(row('phone', 'ledger', 'l-ref-nopart'), { timeout: 5000 });
  must(json(await listed()) === json(none.slice(1).map((n) => n.join('|'))) && (await p.evaluate(() => window.__done))[1] === 'sent meta|garage', 'Send again: ' + json(await listed()));
  noErrors(t);
});

check('K3, owner, desk 1366x768: the step stands in the pane, and Open it puts the job card there in its place', 'u-owner', DESK, 'en', async (t) => {
  const p = t.p;
  await ownList(p);
  await refuse(p, [['jobcards', RR.R.cards.open]]);
  await p.evaluate(() => { App.sheet('profile'); return true; });
  await p.click('.dk-detail [data-act="pfRefusedOpen"]');
  await p.click(row('desk', 'jobcards', RR.R.cards.open));
  await p.waitForSelector(LIST.desk + ' [data-act="pfOpenIt"]');
  must(await whole(p), 'a button of the step is off the screen or its words are cut');
  await shot(p, 'refused-step-desk');
  await unread(p);
  await p.click(LIST.desk + ' [data-act="pfOpenIt"]');
  await waitFor(p, (r) => { const e = document.querySelector('.dk-detail .dk-d[data-sheet="job"]'); return !!e && e.innerText.indexOf(r) >= 0; }, RR.R.regs.b1, 6000, 'the job card is not in the pane');
  must(!(await p.$(LIST.desk)) && !(await p.$('.dk-detail .dk-d[data-sheet="profile"]')), 'Not sent or Profile is still in the pane');
  noErrors(t);
});

check('K4, owner, phone 360x640: what was refused of a bus\'s insurance is one row; its step says the whole sentence, has no Send again and opens the policy; dropping lets go of all of it', 'u-owner', PHONE, 'en', async (t) => {
  const p = t.p, bus = RR.R.buses.b1, reg = RR.R.regs.b1, keys = ['buses|' + bus, 'policies|po-' + bus + '-2027-01-01'];
  const open = async () => {
    await refuse(p, keys.map((k) => k.split('|').concat('stale-unresolved')));
    await p.evaluate(() => { App.sheet('profile'); return true; });
    await p.click('.k-sheet[data-sheet="profile"] [data-act="pfRefusedOpen"]');
    await p.waitForSelector(row('phone', 'buses', bus));
    const list = await p.evaluate((s) => Array.from(document.querySelectorAll(s + ' [data-act="pfFix"]')).map((e) => e.innerText), LIST.phone);
    must(list.length === 1 && list[0].indexOf(reg + '\'s policy') >= 0 && list[0].indexOf('Somebody else changed it first') >= 0, 'the list: ' + json(list));
    await p.click(row('phone', 'buses', bus));
    await p.waitForSelector(LIST.phone + ' [data-act="pfDropMine"]', { timeout: 5000 });
  };
  await ownList(p);
  await open();
  const text = await textOf(p, LIST.phone);
  must(text.indexOf('Not saved: somebody else changed ' + reg + '\'s policy first. This device still shows what you entered.') >= 0, 'the step says ' + json(text));
  must(!(await p.$(LIST.phone + ' [data-act="pfAgain"]')), 'Send again is offered, which means nothing here');
  must(await whole(p), 'a button of the step is off the screen or its words are cut');
  await shot(p, 'refused-step-policy');
  await unread(p);
  await p.evaluate(() => { window.__opened.length = 0; return true; });
  await p.click(LIST.phone + ' [data-act="pfOpenIt"]');
  await waitFor(p, (r) => { const e = document.querySelector('.k-sheet[data-sheet="policy"]'); return !!e && e.innerText.indexOf(r) >= 0; }, reg, 6000, 'the policy is not open');
  must(json(await p.evaluate(() => window.__opened)) === json([['policy', { busId: bus }]]), 'opened as ' + json(await p.evaluate(() => window.__opened)));
  await shutAll(p);
  await open();
  await p.click(LIST.phone + ' [data-act="pfDropMine"]');
  await p.waitForSelector('.k-dialog [data-v="1"]');
  await p.click('.k-dialog [data-v="1"]');
  await waitFor(p, (s) => { const e = document.querySelector(s); return !!e && !e.querySelector('[data-act="pfFix"]') && !e.querySelector('[data-act="pfDropMine"]'); }, LIST.phone, 5000, 'the row is still there');
  must(json(await p.evaluate(() => window.__done)) === json(keys.map((k) => 'dropped ' + k)), 'dropped: ' + json(await p.evaluate(() => window.__done)));
  noErrors(t);
});

/* The note belongs to somebody who has gone on to something else. Over the open list it lay on the rows that say the same,
   and moving down from the step's buttons it took a tap that was meant for one (K2 above, 4 runs of 48 on a busy machine). */
check('K5, owner, phone 360x640: with the list on the screen a refusal is a new row and no note; one that came over a step goes when the list is back; two people changing one thing is said over the list too', 'u-owner', PHONE, 'en', async (t) => {
  const p = t.p, job = ['jobcards', RR.R.cards.open], crew = ['drivers', RR.R.crew.lic], bus = ['buses', RR.R.buses.b2];
  const arrives = async (list, why) => { if (list) await refuse(p, list); await p.evaluate((w) => { Profile.refusedNow(1, [w]); return true; }, why || 'test: refused'); };
  const rows = (n) => waitFor(p, (a) => document.querySelectorAll(a[0] + ' [data-act="pfFix"]').length === a[1], [LIST.phone, n], 4000, 'the list has not ' + n + ' rows');
  const up = () => p.evaluate(() => { const n = document.querySelector('.k-note'); return n ? n.innerText : ''; });
  await ownList(p);
  await refuse(p, [job]);
  await p.evaluate(() => { App.sheet('pfRefused'); return true; });
  await rows(1);
  await arrives([crew, job]);
  await rows(2);
  await p.waitForTimeout(500);
  must(!(await up()), 'the open list has the new row, and a note over it says it once more: ' + json(await up()));
  await p.click(row('phone', job[0], job[1]));
  await p.waitForSelector(LIST.phone + ' [data-act="pfDropMine"]', { timeout: 5000 });
  await arrives([bus, crew, job]);
  await waitFor(p, () => !!document.querySelector('.k-note.in'), null, 3000, 'a step stands in the list\'s place, a refusal came, and nothing says so');
  await p.click(LIST.phone + ' [data-act="stepBack"]');
  await rows(3);
  await waitFor(p, () => !document.querySelector('.k-note'), null, 1000, 'the list is back with the row, and the note about it still lies over it');
  await arrives(null, 'stale-conflict (status)');
  await waitFor(p, (s) => { const n = document.querySelector('.k-note.in'); return !!n && n.innerText.indexOf(s) >= 0; }, await p.evaluate(() => W.t('pfClash')), 3000, 'two people changed one thing, which is no row of the list, and nothing says so');
  noErrors(t);
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTREF_ONLY || new RegExp(process.env.NEXTREF_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'sup2' ? K.idOf('sup2') : c.who, c.vp, c.lang);
        t.lang = c.lang;
        await c.fn(t);
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
      } finally {
        if (t) await t.ctx.close().catch(() => {});
      }
    }
  } finally {
    await browser.close().catch(() => {});
    await K.stopServer().catch(() => {});
  }
  console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
  process.exit(fails ? 1 : 0);
}
main().catch(async (e) => { console.log(' FAIL harness\n        ' + (e && e.stack || e)); await K.stopServer().catch(() => {}); process.exit(1); });
