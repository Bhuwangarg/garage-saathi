/* Trip cash as a person does it: an allowance given, what came back written down, the trip closed, in a real Chrome on the
 * real server, the owner on a phone and the supervisor at the desk; what each save left is read back from the server.
 * docs/v2/plan/saathi-next-parity-ui.md section 13. Rules, words and markup: test_next_tripcash.js.
 *   L1  Money's own row opens the list; C20: a trip open since before the period is on it; the search
 *   G1  an allowance: the bus from its finder with the keyboard, the driver, whole rupees only; what the server keeps
 *   E1  expenses: the mode follows the kind until it is tapped; Save pressed twice is one save
 *   C1  after that save the X closes and asks nothing; typing that is not saved: Back asks, and so does the X
 *   J1  two people add to one trip at once, one of them with no signal: every line is kept, and both see them all
 *   C15 a phone with no signal adds to a trip closed meanwhile: the server keeps it closed, by whom it was, and has the line,
 *       "entered after closing" on both; D18: a phone that knows by the time it saves adds nothing, and says when it closed
 *   X1  closing asks first with the focus on "Keep it open"; closed, the trip has no button left; the server's own name
 *   F1  a save that fails says so, keeps what was typed, and the next one is the only one
 *   O1  an allowance given with no signal is listed as "Not sent yet" until it has gone
 *   C17 nothing is cut in Hindi or in English at 360x740, nor in Hindi at the desk
 *   B5  1,000 trips of 6 expenses: from the press to the list drawn, the CPU slowed six times, fastest of five: 250 ms
 *
 * Run: node test_next_tripcash_browser.js     (exits non-zero on any failure)
 * Env: NEXTTRIPCASH_PORT  the server's port (default 8811; scripts/run-tests.py gives each suite its own)
 *      NEXTTRIPCASH_ROOT  another tree to serve, for breaking it on purpose
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTTRIPCASH_PORT || 8811), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const PHONE = { viewport: { width: 360, height: 740 } };
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'next-tc-'));

/* The CPU of the page with that title slowed `rate` times: a second line to the same Chrome, for next_cdp.js has no call for it. */
async function slowed(title, rate) {
  const [port, tail] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
  const ws = new WebSocket('ws://127.0.0.1:' + port + tail), wait = {};
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait[m.id]) wait[m.id](m); };
  let n = 0;
  const send = (method, params, sessionId) => new Promise((res, rej) => { const id = ++n; wait[id] = (m) => (m.error ? rej(new Error(m.error.message)) : res(m.result)); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const t = (await send('Target.getTargets', {})).targetInfos.filter((x) => x.type === 'page' && x.title === title)[0];
  const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
  await send('Emulation.setCPUThrottlingRate', { rate }, sessionId);
  return () => ws.close();                               // the rate goes with this line
}

const SEED = `import datetime
c = S.db(); rev = S._base_rev(c); now = S.now_ms(); H = 3600000; D = 24*H
d = datetime.datetime.now(); m0 = int(datetime.datetime(d.year, d.month, 1).timestamp()*1000)
def put(st, o):
    global rev
    rev = S._upsert_record(c, st, o["id"], o, now, rev)
for i in range(1, 9): put("buses", {"id": "b-tc-%d" % i, "regNo": "XX00 PA 000%d" % i, "model": "Test Model 12M", "company": "Test Travels", "status": "active", "odometer": 100000})
for i, n in enumerate(["Driver One Of A Long Name", "Driver Two", "Driver Three"]): put("drivers", {"id": "dr-tc-%d" % i, "name": n, "crewRole": "driver", "status": "active"})
def e(i, cat, amt, mode="cash", at=None): return {"id": "e-%s" % i, "cat": cat, "mode": mode, "amount": amt, "note": "", "photo": "", "at": at or now-H, "by": "u-sup"}
def t(i, bus, **o):
    r = {"id": "tr-tc-%s" % i, "busId": "b-tc-%s" % bus, "driverId": None, "fromTo": "", "allowance": 5000, "startedAt": now-2*H, "closedAt": None, "status": "active", "expenses": [], "by": "u-owner"}
    r.update(o); put("trips", r)
t("old", 1, driverId="dr-tc-0", startedAt=now-45*D, allowance=125000)
t("two", 2, driverId="dr-tc-1", startedAt=now-D, expenses=[e("a", "diesel", 42500, "card"), e("b", "breakdown", 130000)])
t("late", 3)
t("know", 4, expenses=[e("c", "toll", 100)])
t("shut", 5, driverId="dr-tc-0", status="closed", startedAt=max(m0+1000, now-3*H), closedAt=now-H, closedBy="u-owner", expenses=[e("d", "food", 900, "cash", now-1800000)])
c.commit(); c.close()`;

K.run(() => launch({ dir: profile }), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: process.env.NEXTTRIPCASH_ROOT || __dirname, port: PORT, dir }).start();
  await s.py(SEED);
  const phone = await K.pageOn(await K.device(browser, ORIGIN, PHONE)), desk = await K.pageOn(await K.device(browser, ORIGIN, K.DESK));
  await Promise.all([[phone, 'u-owner'], [desk, 'u-sup']].map(async ([p, u]) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u); await K.synced(p); }));
  const top = (p) => p.evaluate(() => { const a = document.querySelectorAll('.k-sheet, .dk-d'); a.forEach((e, i) => { if (i === a.length - 1) e.setAttribute('data-top', ''); else e.removeAttribute('data-top'); }); const e = a[a.length - 1]; return e ? e.innerText.replace(/\s+/g, ' ') : ''; });
  const says = (p, re) => until(async () => re.test(await top(p)), 6000);
  const press = async (p, act, args) => { await top(p); await p.click('[data-top] [data-act="' + act + '"]' + (args === undefined ? '' : '[data-args="' + args + '"]')); };
  const dialog = (p) => p.evaluate(() => { const d = document.querySelector('.k-dialog'); return d ? { text: d.innerText.replace(/\s+/g, ' '), on: document.activeElement.innerText } : null; });
  const answer = async (p, v) => { await p.click('.k-dialog [data-v="' + v + '"]'); await until(async () => !(await dialog(p)), 3000); await sleep(80); };
  const open = async (p, name, args) => { await p.evaluate((a) => { App.sheet(a[0], a[1]); return true; }, [name, args]); await sleep(60); await top(p); };
  const shut = async (p) => { await p.evaluate(() => { for (let i = 0; i < 6 && document.querySelector('.k-sheet, .dk-d'); i++) Kit.sheet.close(); return true; }); await until(() => p.evaluate(() => !document.querySelector('.k-sheet')), 3000); };
  const pull = (p) => p.evaluate(() => { Sync.kick(); return true; });
  const rec = (id) => s.rec('trips', id);
  /* one expense typed into the row that is last */
  const expense = async (p, kind, amount) => {
    const k = await p.evaluate(() => { const a = document.querySelectorAll('[data-tc-row]'); return a[a.length - 1].getAttribute('data-tc-row'); });
    await press(p, 'tcKind', k + '|' + kind);
    await p.type('[data-top] #tc-amt-' + k, amount);
    return k;
  };

  /* ---- L1 */
  await phone.click('[data-act="tab"][data-args="money"]');
  await phone.click('[data-control="money-trips"]');
  await sleep(400);
  let v = await top(phone);
  check('L1 C20 Money\'s row opens the list, and the trip open for 45 days is on it, whatever the period', /^Trip cash Open .*XX00 PA 0001 Driver One Of A Long Name · Open since .* expenses not back ₹1,25,000 given.* Closed · [A-Z][a-z]+ XX00 PA 0005/.test(v), v);
  await phone.type('[data-top] #tc-q', 'pa0002');
  v = await until(async () => { const x = await top(phone); return !/0001/.test(x) && x; }, 3000) || await top(phone);
  check('L1 the search leaves the one bus, and the box keeps the cursor', /0002/.test(v) && !/0003/.test(v) && await phone.evaluate(() => document.activeElement.id === 'tc-q'), v);
  await phone.clear('[data-top] #tc-q');

  /* ---- G1 */
  await press(phone, 'tcGive'); await sleep(60); await top(phone);
  await press(phone, 'tcPickBus');
  await phone.type('[data-top] #tc-find', 'xx00 0006'); await sleep(120);
  await phone.evaluate(() => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })); return true; });
  const down = await phone.evaluate(() => document.activeElement.innerText.replace(/\s+/g, ' '));
  await press(phone, 'tcPick', 'b-tc-6');
  await press(phone, 'tcPickDriver'); await phone.type('[data-top] #tc-find', 'two'); await sleep(120); await press(phone, 'tcPick', 'dr-tc-1');
  await phone.type('[data-top] #tc-allow', '3000.5'); await press(phone, 'tcSaveGive');
  v = await top(phone);
  check('G1 the Down arrow goes from the search to the first bus; half a rupee is refused where it was typed', /XX00 PA 0006/.test(down) && /Bus XX00 PA 0006 Driver Driver Two .*Type whole rupees\./.test(v), [down, v]);
  await phone.clear('[data-top] #tc-allow'); await phone.type('[data-top] #tc-allow', '3,000');
  const before = Date.now();
  await press(phone, 'tcSaveGive');
  const gave = await says(phone, /^Trip cash .*XX00 PA 0006 Driver Two · Open since today .*, expenses not back.* ₹3,000 given/);
  await K.sent(phone);
  const made = (await s.py('c = S.db(); out["t"] = [json.loads(r[0]) for r in c.execute("SELECT data FROM records WHERE store=\'trips\'")]; c.close()')).t.filter((t) => t.busId === 'b-tc-6')[0] || {};
  check('G1 saved: the form closes on the list with the trip in it, and the server has it as the old app reads it', gave && /^trip-/.test(made.id) && made.driverId === 'dr-tc-1' && made.allowance === 3000 && made.status === 'active' &&
    made.closedAt === null && made.fromTo === '' && Array.isArray(made.expenses) && !made.expenses.length && made.by === 'u-owner' && Math.abs(made.startedAt - before) < 60000, [gave, made]);

  /* ---- E1, C1 */
  await press(phone, 'tcOpen', made.id); await sleep(60); await press(phone, 'tcAdd');
  const k1 = await expense(phone, 'diesel', '1,200');
  const m1 = await phone.evaluate((k) => document.querySelector('[data-tc-row="' + k + '"] .k-seg-b.on').innerText, k1);
  await press(phone, 'tcMode', k1 + '|cash'); await press(phone, 'tcKind', k1 + '|fastag');
  const m2 = await phone.evaluate((k) => document.querySelector('[data-tc-row="' + k + '"] .k-seg-b.on').innerText, k1);
  await press(phone, 'tcAnother'); await expense(phone, 'food', '300');
  await phone.evaluate(() => { const put = DB.put; window.__puts = 0; DB.put = function (n) { if (n === 'trips') window.__puts++; return put.apply(DB, arguments); }; const b = document.querySelector('[data-act="tcSaveExp"]'); b.click(); b.click(); return true; });
  const shown = await says(phone, /Expenses FASTag Cash · .* ₹1,200 Food Cash · .* ₹300 Spent in cash ₹1,500 .*Left of the allowance .* ₹1,500 Close this trip/);
  await K.sent(phone);
  let t = await rec(made.id);
  const puts = await phone.evaluate(() => window.__puts);
  check('E1 the mode follows the kind until it is tapped by hand; Save tapped twice is one save', puts === 1 && m1 === 'Card' && m2 === 'Cash' && shown && t.expenses.length === 2 &&
    JSON.stringify(t.expenses.map((e) => [e.cat, e.mode, e.amount, e.by])) === '[["fastag","cash",1200,"u-owner"],["food","cash",300,"u-owner"]]' && t.expenses[0].id !== t.expenses[1].id, [puts, m1, m2, shown, t]);
  await phone.click('[data-top] .k-close');
  v = await until(async () => (await dialog(phone)) || (await phone.evaluate(() => document.querySelectorAll('.k-sheet').length === 1)), 3000);
  check('C1 after the save the X closes, and asks nothing', v === true, v);
  if (v !== true) await answer(phone, 1);
  await sleep(200); await top(phone);
  await press(phone, 'tcOpen', made.id); await sleep(60); await press(phone, 'tcAdd');
  await expense(phone, 'rto', '55');
  await press(phone, 'stepBack');
  const q1 = await until(() => dialog(phone), 2000); if (q1) await answer(phone, 0);
  await phone.click('[data-top] .k-close');
  const q2 = await until(() => dialog(phone), 2000); if (q2) await answer(phone, 0);
  v = await phone.evaluate(() => { const i = document.querySelector('[data-tc-row] .k-field-in'); return i && i.value; });
  check('C1 typing that is not saved: Back asks, the X asks, and Keep editing keeps it', q1 && q2 && /Discard/.test(q1.text) && v === '55', [q1, q2, v]);

  /* ---- F1 */
  await phone.evaluate(() => { window.__put = DB.put; DB.put = () => Promise.reject(new Error('the disk is full')); return true; });
  await press(phone, 'tcSaveExp');
  const said = await until(async () => /Not saved/.test(await K.toasts(phone)), 3000);
  v = await phone.evaluate(() => { DB.put = window.__put; const i = document.querySelector('[data-tc-row] .k-field-in'), b = document.querySelector('[data-act="tcSaveExp"]'); return [i && i.value, b && b.innerText, !!document.querySelector('.k-sheet-body[inert]')]; });
  await press(phone, 'tcSaveExp');
  await says(phone, /RTO Cash/); await K.sent(phone);
  t = await rec(made.id);
  check('F1 a save that fails says so and keeps what was typed; the next one adds it once', said && v[0] === '55' && v[1] === 'Save expenses' && !v[2] && t.expenses.filter((e) => e.amount === 55).length === 1, [said, v, t.expenses]);
  await shut(phone);

  /* ---- J1 */
  await open(phone, 'trip', { id: 'tr-tc-two' }); await open(desk, 'trip', { id: 'tr-tc-two' });
  await phone.setOffline(true);
  await press(phone, 'tcAdd'); await expense(phone, 'toll', '111'); await press(phone, 'tcSaveExp');
  const kept = await until(async () => /Saved on this phone/.test(await K.toasts(phone)), 3000) && await says(phone, /Toll in cash .*₹111/);
  await press(desk, 'tcAdd'); await expense(desk, 'police', '222'); await press(desk, 'tcSaveExp');
  await says(desk, /Police .*₹222/); await K.sent(desk);
  const mid = await rec('tr-tc-two');
  await phone.setOffline(false); await pull(phone);
  await K.sent(phone); await pull(desk);
  const both = await until(async () => { await pull(desk); return /₹111/.test(await top(desk)) && /₹222/.test(await top(phone)); }, 15000);
  t = await rec('tr-tc-two');
  check('J1 two people at once, one with no signal: every line is kept on the server, and each sees the other\'s', kept && mid.expenses.length === 3 && t.expenses.map((e) => e.amount).sort((a, b) => a - b).join() === '111,222,42500,130000' && both, [kept, mid.expenses.length, t.expenses, both, await top(desk)]);
  await shut(phone);

  /* ---- X1 and C15 */
  await open(phone, 'trip', { id: 'tr-tc-late' });
  await phone.setOffline(true);
  await shut(desk); await open(desk, 'trip', { id: 'tr-tc-late' });
  await press(desk, 'tcClose');
  const ask = await until(() => dialog(desk), 2000);
  await answer(desk, 0);
  await sleep(200);
  const still = await rec('tr-tc-late'), back = await desk.evaluate(() => document.activeElement.getAttribute('data-act'));
  await press(desk, 'tcClose'); await until(() => dialog(desk), 2000); await answer(desk, 1);
  const closed = await says(desk, /Closed today at .* by .*Closed trips cannot be changed here\./);
  await K.sent(desk);
  const shutRec = await rec('tr-tc-late'), left = await desk.evaluate(() => Array.from(document.querySelectorAll('.dk-d .k-btn')).map((b) => b.innerText));
  check('X1 closing asks, the focus on "Keep it open", which closes nothing; then it is closed, by whom the server knows, and no button is left', ask && ask.on === 'Keep it open' && /Close this trip\?/.test(ask.text) && still.status === 'active' &&
    back === 'tcClose' && closed && shutRec.status === 'closed' && shutRec.closedBy === 'u-sup' && shutRec.closedAt > 0 && !left.length, [ask, still.status, back, closed, shutRec, left]);
  await sleep(1100);                                                                         // the line's time is after the closing on any clock
  await press(phone, 'tcAdd'); await expense(phone, 'food', '333'); await press(phone, 'tcSaveExp');
  await says(phone, /Food .*₹333/);
  await phone.setOffline(false); await pull(phone); await K.sent(phone);
  t = await rec('tr-tc-late');
  const marks = await until(async () => { await pull(desk); await pull(phone); return /₹333/.test(await top(desk)) && /entered after closing/.test(await top(desk)) && /entered after closing.*Closed trips cannot/.test(await top(phone)); }, 15000);
  check('C15 a line added with no signal to a trip closed meanwhile: it stays closed, by whom it was and when, has the line, and both say "entered after closing"', t.status === 'closed' && t.closedBy === 'u-sup' && t.closedAt === shutRec.closedAt &&
    t.expenses.length === 1 && t.expenses[0].amount === 333 && marks, [t, marks, await top(phone)]);
  await shut(phone); await shut(desk);

  /* ---- D18 */
  await open(phone, 'trip', { id: 'tr-tc-know' }); await press(phone, 'tcAdd'); await expense(phone, 'food', '444');
  await open(desk, 'trip', { id: 'tr-tc-know' }); await press(desk, 'tcClose'); await until(() => dialog(desk), 2000); await answer(desk, 1);
  await says(desk, /Closed trips/); await K.sent(desk);
  await until(async () => { await pull(phone); return phone.evaluate(async () => (await DB.get('trips', 'tr-tc-know')).status === 'closed'); }, 15000);
  const typing = await phone.evaluate(() => { const i = document.querySelector('[data-tc-row] .k-field-in'); return i && i.value; });
  await press(phone, 'tcSaveExp');
  const told = await says(phone, /This trip was closed today at \d\d:\d\d\. Nothing was added\./);
  await K.sent(phone); t = await rec('tr-tc-know');
  if (told) await press(phone, 'stepBack'); await until(() => dialog(phone), 1500); if (await dialog(phone)) await answer(phone, 1);
  check('D18 a phone that knows by the time it saves adds nothing and says when it closed; what was typed stood till then, and Back shows it closed', typing === '444' && told && t.expenses.length === 1 && await says(phone, /Closed trips cannot be changed here/), [typing, told, t.expenses]);
  await shut(phone); await shut(desk);

  /* ---- O1 */
  await open(phone, 'n4Trips', { period: 'this' });
  await phone.setOffline(true);
  await press(phone, 'tcGive'); await sleep(60); await press(phone, 'tcPickBus'); await press(phone, 'tcPick', 'b-tc-7');
  await phone.type('[data-top] #tc-allow', '700'); await press(phone, 'tcSaveGive');
  const wait = await says(phone, /XX00 PA 0007 Open since today at \d\d:\d\d, expenses not back · Not sent yet ₹700/);
  await phone.setOffline(false); await pull(phone);
  const gone = await K.sent(phone) && await until(async () => { const x = await top(phone); return /0007/.test(x) && !/Not sent yet/.test(x); }, 5000);
  const seven = (await s.py('c = S.db(); out["n"] = [json.loads(r[0])["busId"] for r in c.execute("SELECT data FROM records WHERE store=\'trips\'")].count("b-tc-7"); c.close()')).n;
  check('O1 given with no signal: listed at once as "Not sent yet", which goes when it has been sent; the server has it once', wait && gone && seven === 1, [wait, gone, seven, await top(phone)]);
  await shut(phone);

  /* ---- C17 */
  const cut = async (p, what, out) => {
    await sleep(60);
    const bad = await p.evaluate(() => { const a = document.querySelectorAll('.k-sheet, .dk-d, .k-dialog'), e = a[a.length - 1], w = document.documentElement.clientWidth;
      const seen = Array.from(e.querySelectorAll('.k-btn span, .k-seg-b, .k-chip, .k-field-l, .k-row-sub, .k-row-title, .k-dlg-b, .k-sheet-title, .k-hint, .sh-err, .fl-warn')).filter((x) => x.offsetWidth);
      return (seen.length ? [] : ['nothing drawn']).concat(seen.filter((x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== 'inline' || x.getBoundingClientRect().right > w + 1).map((x) => x.className + ' "' + x.innerText.slice(0, 50) + '"')); });
    if (bad.length) out.push(what + ': ' + bad.slice(0, 3).join('; '));
  };
  for (const [where, p] of [['360x740', phone], ['the desk', desk]]) {
    const out = [];
    for (const l of where === 'the desk' ? ['hi'] : ['hi', 'en']) {
      await p.evaluate((x) => { W.setLang(x); return true; }, l);
      await open(p, 'n4Trips', { period: 'this' }); await cut(p, l + ' list', out); await shut(p);
      await open(p, 'trip', { id: 'tr-tc-shut' }); await cut(p, l + ' closed', out); await shut(p);
      await open(p, 'trip', { id: 'tr-tc-two' }); await cut(p, l + ' trip', out);
      await press(p, 'tcClose'); await until(() => dialog(p), 2000); await cut(p, l + ' dialog', out); await answer(p, 0);
      await press(p, 'tcAdd'); await press(p, 'tcAnother'); await cut(p, l + ' expenses', out); await shut(p);
      await open(p, 'tripGive'); await cut(p, l + ' give', out); await press(p, 'tcPickDriver'); await cut(p, l + ' drivers', out); await press(p, 'tcPick', 'dr-tc-0');
      await press(p, 'tcPickBus'); await cut(p, l + ' buses', out); await press(p, 'tcPick', 'b-tc-1'); await cut(p, l + ' give, a trip open', out); await shut(p);
      await open(p, 'trip', { id: 'not-here' }); await cut(p, l + ' gone', out); await shut(p);
    }
    check('C17 at ' + where + ' nothing is cut or out of the window', !out.length, out.join('\n        '));
  }

  /* ---- B5: the list over a page's own copy of 1,000 trips */
  await phone.evaluate(() => {
    const now = Date.now(), n = 1000;
    S.cache.buses = Array.from({ length: 60 }, (_, i) => ({ id: 'q' + i, regNo: 'XX00 QA ' + (1000 + i) }));
    S.cache.drivers = Array.from({ length: 120 }, (_, i) => ({ id: 'w' + i, name: 'Driver Number ' + i }));
    S.cache.trips = Array.from({ length: n }, (_, i) => ({ id: 'z' + i, busId: 'q' + (i % 60), driverId: 'w' + (i % 120), allowance: 5000, startedAt: now - i * 60000, status: i % 10 ? 'closed' : 'active', closedAt: i % 10 ? now - i * 30000 : null, by: 'u-sup',
      expenses: Array.from({ length: 6 }, (_, j) => ({ id: 'x' + i + '-' + j, cat: 'toll', mode: j % 2 ? 'cash' : 'card', amount: 100 + j, at: now, by: 'u-sup' })) }));
    return true;
  });
  const loop = () => phone.evaluate(() => { let best = 1e9; for (let k = 0; k < 5; k++) { const t = performance.now(); let x = 0; for (let i = 0; i < 1e7; i++) x += i % 7; best = Math.min(best, performance.now() - t + (x < 0)); } return best; });
  const quick = await loop();
  await phone.evaluate(() => { document.title = 'to be slowed'; return true; });
  const end = await slowed('to be slowed', 6), slow = await loop();
  /* the fastest of five; when that is over, ten more, for a machine that is busy with something else */
  const times = [], fastest = (k) => Math.min(...times.map((x) => x[k]));
  for (let i = 0; i < 15 && (i < 5 || fastest('open') >= 250 || fastest('key') >= 250); i++) {
    const r = await phone.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); }));
      let t = performance.now(); App.sheet('n4Trips', { period: 'year' }); await frame(); const open = performance.now() - t;
      const rows = document.querySelectorAll('[data-tc-list] .k-row').length, box = document.querySelector('#tc-q');
      t = performance.now(); box.value = 'qa 10'; box.dispatchEvent(new Event('input', { bubbles: true })); await frame(); const key = performance.now() - t;
      Kit.sheet.close();
      return { open, key, rows };
    });
    times.push(r); await until(() => phone.evaluate(() => !document.querySelector('.k-sheet')), 3000); await sleep(150);
  }
  end();
  const best = fastest('open'), key = fastest('key');
  check('B5 1,000 trips of 6 expenses, the CPU slowed six times: the list drawn in ' + Math.round(best) + ' ms, a letter of the search in ' + Math.round(key) + ' ms (fastest of ' + times.length + '; 250 ms)', best < 250 && key < 250 && times.every((x) => x.rows === 200) && slow > 2 * quick, [slow / quick, times]);

  check('no page threw', !K.threw(phone).length && !K.threw(desk).length, [K.threw(phone), K.threw(desk)]);
});
process.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold a lock file */ } });
