/* The owner's change log in a real Chrome on the real server: the lines are written by changes other people really make
 * (their own sign-in, the server's /push and rename), and the page is read as the owner reads it.
 * docs/v2/plan/saathi-next-changelog-{ux,ui}.md. The page's text alone: test_next_changelog.js.
 *   S  from Me the owner opens "Change log": a fill edited, a licence date moved, a part added to a job card and a login
 *      renamed each read as a sentence with the right names
 *   F  a chip and a person ask the server and the list follows; "Everyone" and "All" bring them back; a line opens and
 *      closes; Back returns to Me
 *   O  more than 200 lines: "Show older changes" adds the rest below, nothing moves and nothing is there twice; the time to
 *      draw 200 lines with the processor slowed six times
 *   R  "Show changes" on a fill's sheet lists that fill alone; a supervisor and a crew manager have neither way in
 *   N  no signal: it says so, and trying again brings the list once the line is back
 *   L  in Hindi at 360 px nothing is cut and nothing scrolls sideways
 *
 * Run: node test_next_changelog_browser.js        (exits non-zero on any failure)
 * Env: NEXTCHANGELOG_PORT   port for the server (default 8786; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTCHANGELOG_SHOTS  a folder for a picture of each state, to look at
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
process.env.TZ = 'Asia/Kolkata';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTCHANGELOG_PORT || 8786), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const SMALL = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 };
const PADS = 'Test brake pads';

/* The records as they stood before anybody changed them: put straight in, so none of this has a line in the log. */
const SEED = `
now = S.now_ms(); D = 86400000
c = S.db(); rev = [S._base_rev(c)]
def put(st, i, d): rev[0] = S._upsert_record(c, st, i, dict(d, id=i), now - 5 * D, rev[0])
put("buses", "b-cl-1", {"regNo": "XX00 LK 0001", "model": "Test Coach", "status": "active", "odometer": 100000})
put("parts", "p-cl-1", {"name": "Test brake pads", "qty": 40, "unit": "pcs", "category": "Brakes"})
out["fill"] = {"busId": "b-cl-1", "at": now - 2 * D, "litres": 375, "odometer": 99000, "full": True, "by": "u-sup", "createdAt": now - 2 * D}
put("fuel", "f-cl-1", out["fill"])
out["person"] = {"name": "Test Arun", "crewRole": "driver", "active": True, "docs": {"license": {"number": "TEST-1", "expiry": 0}}}
out["card"] = {"busId": "b-cl-1", "problem": "Test brake noise", "priority": "medium", "type": "general", "status": "open", "assignedTo": "", "assignees": [],
    "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - 3 * D}
put("jobcards", "j-cl-1", out["card"])
c.commit(); c.close()`;

/* 230 new fills in one push by the supervisor: one save, so they share a millisecond and the older page has to tell them apart */
const MANY = `
now = S.now_ms()
recs = [{"store": "fuel", "id": "f-many-%03d" % i, "updatedAt": now, "data": {"id": "f-many-%03d" % i, "busId": "b-cl-1", "at": now - i * 60000, "litres": 100 + i, "odometer": 100000 + i, "full": True}} for i in range(230)]
out["refused"] = S.push(recs, {"id": "u-sup", "name": "Vajid (Supervisor)", "role": "supervisor"})["refused"]`;

const chromeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'next-changelog-chrome-'));

K.run(() => launch({ dir: chromeDir }), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: __dirname, port: PORT, dir }).start();
  const seed = await s.py(SEED);
  const logins = await s.addLogins(['crewmanager']), cm = logins.crewmanager;

  /* each person signs in for themselves and sends their change, as their phone would */
  const call = async (p, token, body) => {
    const r = await fetch(ORIGIN + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}), body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok || (j.refused && j.refused.length)) throw new Error(p + ' ' + r.status + ' ' + JSON.stringify(j.refused || j.error));
    return j;
  };
  const as = async (u, pin) => (await call('/auth/login', '', { userId: u, pin: pin || K.PINS[u] })).token;
  const push = (token, store, id, data) => call('/push', token, { deviceId: 'dev-test', records: [{ store, id, data: Object.assign({ id }, data), updatedAt: Date.now() }] });
  const FROM = new Date(2031, 0, 3).getTime(), TO = new Date(2036, 0, 3).getTime();
  const sup = await as('u-sup'), crewm = await as(cm[0], cm[1]), store = await as('u-store');
  const person = (expiry) => Object.assign({}, seed.person, { docs: { license: { number: 'TEST-1', expiry } } });
  const c0 = await s.py('c = S.db(); r = S._base_rev(c); S._upsert_record(c, "drivers", "d-cl-1", dict(' + 'json.loads(' + JSON.stringify(JSON.stringify(person(FROM))) + '), id="d-cl-1"), S.now_ms() - 60000, r); c.commit(); c.close()');
  if (c0.err) throw new Error(c0.err);
  await push(sup, 'fuel', 'f-cl-1', Object.assign({}, seed.fill, { litres: 357 }));
  await push(crewm, 'drivers', 'd-cl-1', person(TO));
  await push(store, 'jobcards', 'j-cl-1', Object.assign({}, seed.card, { partsUsed: [{ partId: 'p-cl-1', name: PADS, qty: 2, unitCost: 500 }] }));
  await call('/auth/users/rename', sup, { id: 'u-d1', name: 'Test Dev' });

  const open = async (size, u, pin) => { const p = await K.pageOn(await K.device(browser, ORIGIN, size)); await p.goto(ORIGIN + '/next/'); await K.signIn(p, u, pin); await K.synced(p); return p; };
  const own = await open(SMALL, 'u-owner'), supPage = await open(SMALL, 'u-sup'), cmPage = await open(SMALL, cm[0], cm[1]);

  const shot = async (p, name) => { if (process.env.NEXTCHANGELOG_SHOTS) { await sleep(350); await p.screenshot({ path: path.join(process.env.NEXTCHANGELOG_SHOTS, name + '.png') }); } };
  const sheet = (n) => '.k-sheet[data-sheet="' + n + '"]';
  const LOG = sheet('changes'), ROW = LOG + ' [data-act="clRow"]';
  const say = async (p, sel) => (await K.text(p, sel)).replace(/\s+/g, ' ');
  const says = (p, sel, re, ms) => until(async () => re.test(await say(p, sel)), ms || 6000);
  const lines = (p) => p.evaluate((q) => Array.from(document.querySelectorAll(q)).map((e) => e.innerText.replace(/\s+/g, ' ').trim()), ROW);
  const count = (p) => p.evaluate((q) => document.querySelectorAll(q).length, ROW);
  const counts = (p, n) => until(async () => (await count(p)) === n, 8000);
  const press = (p, sel) => p.evaluate((q) => { document.querySelector(q).click(); return true; }, sel);
  const me = async (p) => { await p.click('[data-act="profile"]'); await p.waitForSelector(sheet('profile'), { timeout: 8000 }); await sleep(420); };
  const shut = async (p) => { for (let i = 0; i < 4 && await p.$('.k-sheet'); i++) { await p.evaluate(() => { history.back(); return true; }); await sleep(450); } };
  const asked = async () => (await s.asked()).filter((a) => a[1].indexOf('changelog') >= 0).map((a) => decodeURIComponent(a[1].split('changelog')[1]));
  /* the same, once something has been asked: a list that was empty already says nothing of the answer having come */
  const nextAsked = async () => { let got = []; await until(async () => (got = got.concat(await asked())).length, 5000); return got; };

  /* ---- S: from Me, whole sentences */
  await me(own);
  await own.click('[data-control="profile-changelog"]');
  check('S from Me the owner opens the change log, with the four changes', await counts(own, 4), await say(own, LOG));
  await sleep(350);
  const all = await lines(own);
  const find = (re) => all.filter((t) => re.test(t)).length === 1;
  check('S a fill edited: who, which bus and day, the litres before and after, the time',
    find(/^Vajid \(Supervisor\) changed a diesel fill XX00 LK 0001 · \d+ [A-Z][a-z]{2}( \d{4})? Litres: 375 → 357 \d\d:\d\d$/), all);
  check('S a licence date moved: the person, the paper, both dates', find(/^Seam crewmanager changed crew Test Arun Licence, valid until: 3 Jan 2031 → 3 Jan 2036 \d\d:\d\d$/), all);
  check('S a part added to a job card: the bus, the fault, the part and how many',
    find(/^Suresh \(Store\) changed a job card XX00 LK 0001 · Test brake noise Parts used: added Test brake pads × 2 \d\d:\d\d$/), all);
  check('S a login renamed: by whom, from what to what', find(/^Vajid \(Supervisor\) changed a login Test Dev Name: Ramlal \(Driver\) → Test Dev \d\d:\d\d$/), all);
  check('S one day, one head, and since when the log is kept', /Changes are kept since \d+ [A-Z][a-z]{2}\./.test(await say(own, LOG)), await say(own, LOG));
  await shot(own, 'log-en');

  /* ---- F: filters, a line, Back */
  await s.asked();
  await own.click(LOG + ' [data-act="clKind"][data-args="drivers"]');
  let v = (await counts(own, 1)) && await lines(own), q = await asked();
  check('F the Crew chip asks the server for crew alone, and the list follows', !!v && /changed crew Test Arun/.test(v[0]) && q.join() === '?limit=200&store=drivers', { v, q });
  await s.asked();
  await own.click(LOG + ' [data-act="clKind"][data-args="money"]');
  await nextAsked();
  check('F a filter with nothing under it says so', await says(own, LOG, /No changes match/) && (await count(own)) === 0, await say(own, LOG));
  await own.click(LOG + ' [data-act="clKind"][data-args="other"]');
  q = await nextAsked();
  check('F Other leaves out every store a chip names, and finds nothing else here', q.join() === '?limit=200&not=fuel,def,buses,drivers,jobcards,parts,purchases,vendors,trips,users' && await says(own, LOG, /No changes match/), q);
  await own.click(LOG + ' [data-act="clKind"][data-args="all"]');
  check('F All brings all back', await counts(own, 4), await lines(own));
  const pick = (id) => LOG + ' [data-act="clPick"][data-args="' + id + '"]';
  const who = async (id) => { await own.click(LOG + ' [data-act="clWho"]'); await own.waitForSelector(pick(id), { timeout: 5000 }); await own.click(pick(id)); };
  await own.click(LOG + ' [data-act="clWho"]');
  await own.waitForSelector(pick(''), { timeout: 5000 });
  const names = await own.evaluate((q2) => Array.from(document.querySelectorAll(q2 + ' [data-act="clPick"] .k-row-title')).map((e) => e.innerText), LOG);
  check('F the person list stands in the log\'s own sheet: Everyone, those in the lines, then the other logins', names[0] === 'Everyone' &&
    names.slice(1, 4).sort().join() === 'Seam crewmanager,Suresh (Store),Vajid (Supervisor)' && names.indexOf('Mukesh') > 3 && names.indexOf('Test Dev') > 3, names);
  await own.type(LOG + ' #cl-q', 'muk');
  check('F its box finds a name', await until(async () => (await own.evaluate((q2) => Array.from(document.querySelectorAll(q2 + ' [data-act="clPick"]')).map((e) => e.innerText.trim()).join(), LOG)) === 'Mukesh', 3000), await say(own, LOG));
  await own.click(LOG + ' [data-act="stepBack"]');
  check('F its Back row brings the log back as it was', await counts(own, 4), await say(own, LOG));
  await s.asked();
  await who(cm[0]);
  v = (await counts(own, 1)) && await lines(own); q = await asked();
  check('F a person asks the server for that person, and the row says who', !!v && /^Seam crewmanager changed crew/.test(v[0]) && q.join() === '?limit=200&by=' + cm[0] && /Person Seam crewmanager/.test(await say(own, LOG + ' [data-act="clWho"]')), { v, q });
  await who('');
  check('F "Everyone" brings all back', await counts(own, 4) && /Person Everyone/.test(await say(own, LOG + ' [data-act="clWho"]')), await lines(own));
  const fill = await own.evaluate((q2) => Array.from(document.querySelectorAll(q2)).filter((e) => /a diesel fill/.test(e.innerText))[0].getAttribute('data-args'), ROW);
  const one = LOG + ' [data-act="clRow"][data-args="' + fill + '"]';
  const under = () => own.evaluate((q2) => { const n = document.querySelector(q2).nextElementSibling; return n && !n.getAttribute('data-act') ? n.innerText.trim() : ''; }, one);
  await own.click(one);
  check('F a line opens: each field on a line under it', await until(async () => (await under()) === 'Litres: 375 → 357', 3000) && !/Litres/.test(await say(own, one)), [await under(), await say(own, one)]);
  await own.click(one);
  check('F and closes again', await until(async () => (await under()) === '', 3000) && /Litres: 375 → 357/.test(await say(own, one)), await say(own, one));
  await own.evaluate(() => { history.back(); return true; });
  check('F Back closes the log and returns to Me', await until(async () => !(await own.$(LOG)) && !!(await own.$(sheet('profile') + ' [data-control="profile-changelog"]')), 5000), await say(own, '.k-sheet'));
  await shut(own);

  /* ---- O: more than 200 */
  const many = await s.py(MANY);
  check('O the 230 changes were taken', Array.isArray(many.refused) && !many.refused.length, many);
  await me(own);
  await own.click('[data-control="profile-changelog"]');
  check('O 200 lines and "Show older changes"', await counts(own, 200) && /Show older changes/.test(await say(own, LOG + ' [data-act="clOlder"]')), await count(own));
  await sleep(400);
  const where = () => own.evaluate((q2) => { const b = document.querySelector(q2.log + ' .k-sheet-body'), r = document.querySelectorAll(q2.row)[199]; return r ? { scroll: b.scrollTop, top: Math.round(r.getBoundingClientRect().top), id: r.getAttribute('data-args') } : { scroll: b.scrollTop }; }, { log: LOG, row: ROW });
  await own.evaluate((q2) => { const b = document.querySelector(q2); b.scrollTop = b.scrollHeight; return true; }, LOG + ' .k-sheet-body');
  await sleep(200);
  const before = await where();
  await s.asked();
  await press(own, LOG + ' [data-act="clOlder"]');
  const added = await counts(own, 234);
  const after = await where(), ids = await own.evaluate((q2) => Array.from(document.querySelectorAll(q2)).map((e) => e.getAttribute('data-args')), ROW);
  q = await asked();
  check('O the rest come below, asked for after the last line shown', added && ids[199] === before.id && q.length === 1 && q[0].indexOf('&last=' + before.id) > 0 && /&before=\d+/.test(q[0]), { n: ids.length, q });
  check('O the list stays where it was', before.scroll > 1000 && after.scroll === before.scroll && after.top === before.top, { before, after });
  check('O no line is there twice, and the button has gone', new Set(ids).size === 234 && !(await own.$(LOG + ' [data-act="clOlder"]')), { different: new Set(ids).size });

  /* the drawing alone, from the server's answer to the lines laid out and painted, on a processor six times slower */
  const at = K.lineTo(chromeDir), ws = new WebSocket(at), waits = new Map();
  let n = 0;
  await new Promise((go, no) => { ws.onopen = go; ws.onerror = () => no(new Error('no second line to the browser')); });
  ws.onmessage = (e) => { const m = JSON.parse(e.data), w = waits.get(m.id); if (w) { waits.delete(m.id); if (m.error) w[1](new Error(m.error.message)); else w[0](m.result); } };
  const cdp = (method, params, sessionId) => new Promise((go, no) => { waits.set(++n, [go, no]); ws.send(JSON.stringify({ id: n, method, params: params || {}, sessionId })); });
  const title = await own.evaluate(() => { const t = document.title; document.title = 'timed'; return t; });
  const target = await until(async () => (await cdp('Target.getTargets')).targetInfos.filter((x) => x.type === 'page' && x.title === 'timed')[0], 5000);
  const { sessionId } = await cdp('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  await own.evaluate((t) => { document.title = t; const real = Sync.changelog; Sync.changelog = (q2) => real(q2).then((r) => { window.__answered = performance.now(); return r; }); return true; }, title);
  await cdp('Emulation.setCPUThrottlingRate', { rate: 6 }, sessionId);
  const times = [];
  for (let i = 0; i < 3; i++) {
    await press(own, LOG + ' [data-act="clKind"][data-args="money"]');
    await says(own, LOG, /No changes match/, 20000);
    times.push(await own.evaluate((q2) => new Promise((done) => {
      const see = new MutationObserver(() => {
        if (document.querySelectorAll(q2.row).length < 200) return;
        see.disconnect();
        document.querySelector(q2.log).getBoundingClientRect();
        requestAnimationFrame(() => setTimeout(() => done(Math.round(performance.now() - window.__answered)), 0));
      });
      see.observe(document.body, { childList: true, subtree: true });
      document.querySelector(q2.log + ' [data-act="clKind"][data-args="all"]').click();
    }), { log: LOG, row: ROW }));
  }
  await cdp('Emulation.setCPUThrottlingRate', { rate: 1 }, sessionId);
  ws.close();
  const best = Math.min(...times), load = os.loadavg()[0];
  console.log('      200 lines drawn, processor slowed 6 times: ' + times.join(', ') + ' ms (load ' + load.toFixed(1) + ')');
  if (load < 6) check('O 200 lines are drawn in under 600 ms with the processor slowed 6 times', best < 600, times);
  else console.log('      not judged: the machine is too busy (load ' + load.toFixed(1) + ')');
  await shut(own);

  /* ---- R: one fill's changes, and who has no way in */
  const fillSheet = (p) => p.evaluate(() => { App.sheet('fuelFill', { key: 'fuel:f-cl-1' }); return true; });
  await fillSheet(own);
  await own.waitForSelector('[data-control="fuel-changes"]', { timeout: 8000 });
  await sleep(400);
  await s.asked();
  await own.click('[data-control="fuel-changes"]');
  v = (await counts(own, 1)) && await lines(own); q = await asked();
  check('R "Show changes" on a fill lists that fill alone, with no filters', !!v && /Litres: 375 → 357/.test(v[0]) && q.join() === '?limit=200&store=fuel&id=f-cl-1' &&
    /Changes to this record/.test(await say(own, LOG)) && !(await own.$(LOG + ' [data-act="clKind"]')) && !(await own.$(LOG + ' [data-act="clWho"]')), { v, q });
  await shot(own, 'one-fill-en');
  await shut(own);
  for (const [name, p] of [['supervisor', supPage], ['crew manager', cmPage]]) {
    await fillSheet(p);
    await p.waitForSelector(sheet('fuelFill') + ' .k-row', { timeout: 8000 });
    await sleep(300);
    const onFill = !!(await p.$('[data-control="fuel-changes"]'));
    await shut(p);
    await me(p);
    const onMe = !!(await p.$('[data-control="profile-changelog"]'));
    await shut(p);
    await s.asked();
    await p.evaluate(() => { App.sheet('changes', {}); return true; });
    const locked = await says(p, LOG, /You cannot open this/, 4000);
    check('R a ' + name + ' has neither way in, and gets the lock sheet if it gets there anyway, with nothing asked', !onFill && !onMe && !!locked && !(await asked()).length, { onFill, onMe, sheet: await say(p, LOG) });
    await shut(p);
  }

  /* ---- N: no signal */
  await me(own);
  await own.setOffline(true);
  await own.click('[data-control="profile-changelog"]');
  check('N no signal: it says so, with a row to try again', await says(own, LOG, /No signal\. The change log is on the server\./) && !!(await own.$(LOG + ' [data-act="clRetry"]')) && (await count(own)) === 0, await say(own, LOG));
  await shot(own, 'offline-en');
  await own.setOffline(false);
  await sleep(400);
  await own.click(LOG + ' [data-act="clRetry"]');
  check('N the line back: trying again brings the list', await counts(own, 200), await say(own, LOG));
  await shut(own);

  /* ---- L: Hindi at 360 px. Cut: wider than its box, or taller than the lines its box shows. A fault told at length, as
     drivers tell it: the longest title a line can have */
  await push(sup, 'jobcards', 'j-cl-1', Object.assign({}, seed.card, { partsUsed: [{ partId: 'p-cl-1', name: PADS, qty: 2, unitCost: 500 }],
    problem: 'पीछे के दाएँ पहिए से ब्रेक लगाने पर तेज़ आवाज़ आती है और गाड़ी एक तरफ़ खिंचती है' }));
  await own.evaluate(() => { localStorage.setItem('nextLang', 'hi'); return true; });
  await own.goto(ORIGIN + '/next/'); await K.inside(own);
  const cut = () => own.evaluate((q2) => ({
    cut: Array.from(document.querySelectorAll(q2 + ' .k-chip, ' + q2 + ' .k-row-title, ' + q2 + ' .k-row-sub, ' + q2 + ' .k-row-sub .sh-wrap, ' + q2 + ' .k-row-r, ' + q2 + ' .k-btn'))
      .filter((e) => e.offsetParent && getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2)).map((e) => e.innerText).slice(0, 5),
    side: document.querySelector(q2 + ' .k-sheet-body').scrollWidth - document.querySelector(q2 + ' .k-sheet-body').clientWidth }), LOG);
  await own.evaluate(() => { App.sheet('changes', {}); return true; });
  await counts(own, 200);
  await own.click(LOG + ' [data-act="clKind"][data-args="drivers"]'); await counts(own, 1); await sleep(300);
  const seen = { crew: await cut() };
  await press(own, LOG + ' [data-act="clKind"][data-args="jobcards"]'); await counts(own, 2); await sleep(200);
  seen.job = await cut(); await shot(own, 'log-hi');
  const hi = await say(own, ROW);
  await press(own, ROW); await sleep(300); seen.open = await cut();
  await press(own, LOG + ' [data-act="clKind"][data-args="all"]'); await counts(own, 200); await sleep(200); seen.all = await cut();
  check('L in Hindi at 360 px nothing is cut and nothing scrolls sideways', /ने बदला: जॉब कार्ड XX00 LK 0001/.test(hi) && Object.keys(seen).every((k) => !seen[k].cut.length && seen[k].side <= 0), { hi, seen });

  const wrong = [own, supPage, cmPage].reduce((a, p) => a.concat(K.threw(p)), []);
  check('nothing went wrong on the three pages', !wrong.length, wrong);
});
process.on('exit', () => { try { fs.rmSync(chromeDir, { recursive: true, force: true }); } catch (e) { /* tmp */ } });
