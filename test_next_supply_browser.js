/* A road breakdown and its job card (next/sheets/breakdown.js), and the suppliers and what each is owed
 * (next/sheets/suppliers.js), walked as the people who use them walk them: in a real Chrome on the real server, on the
 * phone and at the desk, with a signal and without. docs/v2/plan/saathi-next-parity-ui.md sections 11 and 12.
 *   P5  the supervisor on the phone, and the owner at the desk, open a bus, log what failed, save it, make its job card
 *       from there, and the bus shows it; the server has the record, the link (C3) and the bus's own
 *       odometer as it was (C19); again with no signal
 *   I   the Inbox names a bus that broke down three times, in words (C18)
 *   P6  the storekeeper finds a supplier by its phone, sees what is owed, pays a bill, corrects the details; the server
 *       has them and the name as it was (C21); again with no signal; the owner comes to the same list from Money
 *   C17 in Hindi at 360 by 740 nothing in these sheets is cut
 *   C22 a login without the capability gets the lock sheet
 *   B3  the suppliers from the tap to the list drawn, 60 suppliers and 2,000 bills, on a processor six times slower than
 *       this one: under 250 ms, the fastest of five
 *
 * Run: node test_next_supply_browser.js        (exits non-zero on any failure)
 * Env: NEXTSUPPLY_PORT  port for the server (default 8799; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTSUPPLY_ROOT  another copy of the tree to run against
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const PORT = Number(process.env.NEXTSUPPLY_PORT || 8799), ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const PHONE = { viewport: { width: 360, height: 740 } };

/* Slowing the processor is not a call next_cdp.js has: a second line to the same Chrome, held while it is measured. */
let line = null;
const Socket = global.WebSocket;
if (Socket) global.WebSocket = class extends Socket { constructor(u) { super(u); line = line || u; } };
async function slowed(origin, rate, work) {
  const ws = new Socket(line), waits = new Map();
  let n = 0;
  await new Promise((go, no) => { ws.onopen = go; ws.onerror = no; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (waits.has(m.id)) { waits.get(m.id)(m); waits.delete(m.id); } };
  const send = (method, params, sessionId) => new Promise((go) => { waits.set(++n, go); ws.send(JSON.stringify({ id: n, method, params, sessionId })); });
  const pages = (await send('Target.getTargets', {})).result.targetInfos.filter((t) => t.type === 'page' && t.url.indexOf(origin) === 0);
  for (const t of pages) {
    const { sessionId } = (await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })).result;
    const r = await send('Emulation.setCPUThrottlingRate', { rate }, sessionId);
    if (r.error) throw new Error('the processor was not slowed: ' + r.error.message);
  }
  try { return await work(); } finally { ws.close(); }
}

const SEED = `c = S.db(); rev = S._base_rev(c); now = S.now_ms(); DAY = 86400000
def put(store, r):
    global rev
    rev = S._upsert_record(c, store, r["id"], r, now, rev)
for i in range(1, 5): put("buses", {"id": "b-su-%d" % i, "regNo": "XX00 SU 000%d" % i, "model": "Test", "status": "active", "odometer": 100000})
for i, s in enumerate(["brakes", "engine", "brakes"]):
    put("breakdowns", {"id": "bd-su-%d" % i, "busId": "b-su-4", "system": s, "description": "test %d" % i, "at": now - (i + 1) * DAY, "place": "NH48 near Testpur, past the second toll", "odometer": 0, "downtimeHours": 6.5, "towed": True, "jobId": None, "reportedBy": "u-sup"})
for i in range(60):
    put("vendors", {"id": "v-su-%02d" % i, "name": "Test Supplier %02d" % i, "phone": "90000 000%02d" % i, "gstin": "", "city": "Testpur", "notes": "Ask for the foreman before anybody is sent there. Closed on Tuesday and on the last Friday."})
put("vendors", {"id": "v-su-99", "name": "Zz Test Auto Electricals, Sanganer", "phone": "98290 51234", "gstin": "08AABCS1429B1Z5", "city": "Sanganer", "notes": "Closed on Tuesday. Ask for the foreman before anybody is sent there."})
put("purchases", {"id": "p-su-a", "vendorId": "v-su-99", "supplier": "Zz Test Auto Electricals, Sanganer", "billNo": "GA/2026/1187", "amount": 12450, "paymentStatus": "pending", "at": now - 40 * DAY, "items": "Test relays"})
put("purchases", {"id": "p-su-b", "supplier": "zz test auto electricals, sanganer ", "billNo": "", "amount": 550, "paymentStatus": "pending", "at": now - 2 * DAY})
for i in range(2000):
    put("purchases", {"id": "p-su-%04d" % i, "vendorId": "v-su-%02d" % (i % 50), "supplier": "Test Supplier %02d" % (i % 50), "billNo": "T-%d" % i, "amount": 100 + i, "paymentStatus": "pending" if i % 4 == 0 else "paid", "at": now - (i % 300) * DAY})
c.commit(); c.close()`;

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: process.env.NEXTSUPPLY_ROOT || __dirname, port: PORT, dir }).start();
  await s.py(SEED);
  const [phone, desk, store, mech] = await Promise.all([PHONE, K.DESK, PHONE, PHONE].map(async (z) => K.pageOn(await K.device(browser, ORIGIN, z))));
  await Promise.all([[phone, 'u-sup'], [desk, 'u-owner'], [store, 'u-store'], [mech, 'u-m1']].map(async ([p, u]) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u); await K.synced(p); }));

  const T = (n) => '[data-sheet="' + n + '"]';
  /* what a sheet says: on the desk every sheet is the pane */
  const pane = (p, n) => (p === desk ? '.dk-d' : T(n));
  const says = (p, sel) => K.text(p, sel).then((t) => t.replace(/\s+/g, ' '));
  const shows = (p, sel, re, ms) => until(async () => re.test(await says(p, sel)), ms || 6000);
  const toast = (p, re) => until(async () => re.test(await K.toasts(p)), 6000);
  const rec = (p, st, f) => p.evaluate((a) => { const r = S.cache[a.st].filter(new Function('x', 'return ' + a.f)); return r[r.length - 1] || null; }, { st, f });
  const go = (p, place) => p.click(p === desk ? '.dk-side [data-act="dkGo"][data-args="' + place + '"]' : '[data-act="tab"][data-args="' + place + '"]');
  /* the row that says so, pressed; found again when the screen was drawn between the two (a write of somebody else came in) */
  const press = async (p, scope, has) => { for (let i = 0; ; i++) { try { await p.click(await K.row(p, scope, has), { timeout: 2000 }); return; } catch (e) { if (i > 2) throw e; } } };
  const openBus = async (p, reg) => {
    await go(p, p === desk ? 'buses' : 'fleet');
    await press(p, p === desk ? '.dk-list' : '#frame', reg);
    await shows(p, pane(p, 'bus'), /Breakdowns, last 90 days/);
  };

  /* ================================================================ the Inbox, while no other bus has broken down */
  await go(phone, 'inbox');
  check('C18 the Inbox names the bus with three breakdowns, in words, against the whole fleet', await shows(phone, '#frame', /XX00 SU 0004 3 breakdowns in 30 days: brakes, engine\. The fleet average is \d\.\d\./), (await says(phone, '#frame')).slice(0, 400));

  /* ================================================================ P5, the phone and the desk, at once */
  const walk = async ([where, p, bus, reg, who]) => {
    await openBus(p, reg);
    const B = pane(p, 'bus'), D = pane(p, 'breakdown');
    check('P5 ' + where + ': the bus sheet has no breakdown in 90 days, and Log a breakdown', /Log a breakdown No breakdowns in 90 days/.test(await says(p, B)), await says(p, B));
    await press(p, B, 'Log a breakdown');
    await p.waitForSelector('#bd-what', { timeout: 5000 });
    check('P5 ' + where + ': which bus, and what Save waits for', new RegExp('Bus ' + reg).test(await says(p, D)) && /Save the breakdown Type what happened/.test(await says(p, D)), await says(p, D));
    await p.click('[data-act="bdSys"][data-args="brakes"]');
    await p.type('#bd-what', 'pedal went soft');
    await p.type('#bd-place', 'NH48 near Testpur');
    await p.type('#bd-odo', '412345');
    await p.click('#bd-towed');
    await p.click('[data-act="bdSave"]');
    const said = await toast(p, /Breakdown saved/);
    const again = await shows(p, D, /Make the job card for this/);
    check('P5 ' + where + ': saved, it says so and stays, as the breakdown just logged', said && again && /Logged by /.test(await says(p, D)) && /Save the changes/.test(await says(p, D)), await says(p, D));
    const made = await rec(p, 'breakdowns', 'x.busId === "' + bus + '"');
    await K.sent(p);
    let r = await s.rec('breakdowns', made.id);
    check('P5 ' + where + ': the server has it: what, where, the km, the tow, who', r && r.system === 'brakes' && r.description === 'pedal went soft' && r.place === 'NH48 near Testpur' && r.odometer === 412345 && r.towed === true && r.downtimeHours === null && r.jobId === null && r.reportedBy === who && Math.abs(r.at - Date.now()) < 180000, r);
    check('C19 ' + where + ': the bus keeps its own odometer, on the device and on the server', (await s.rec('buses', bus)).odometer === 100000 && (await rec(p, 'buses', 'x.id === "' + bus + '"')).odometer === 100000, await s.rec('buses', bus));
    await p.click('[data-act="bdMakeJob"]');
    await p.waitForSelector('#fl-nj-problem', { timeout: 5000 });
    const form = await p.evaluate(() => ({ what: document.querySelector('#fl-nj-problem').value, on: Array.from(document.querySelectorAll('.k-seg-b.on')).map((e) => e.innerText).join() }));
    check('C3 ' + where + ': the new job card has the bus, the words and High', form.what === 'Brakes: pedal went soft' && /\bHigh$/.test(form.on) && new RegExp(reg).test(await says(p, pane(p, 'newJob'))), form);
    await p.click('[data-act="njSave"]');
    const linked = await until(async () => { const b = await rec(p, 'breakdowns', 'x.id === "' + made.id + '"'); return b && b.jobId; }, 6000);
    await K.sent(p);
    r = await s.rec('breakdowns', made.id);
    const job = linked && await s.rec('jobcards', linked);
    check('C3 ' + where + ': its number is on the breakdown, here and on the server', !!linked && r.jobId === linked && job && job.busId === bus && job.priority === 'high' && r.place === 'NH48 near Testpur', { linked, r });
    check('P5 ' + where + ': back on the bus, the breakdown has its job card, and once it is sent no longer says "Not sent yet"', await shows(p, B, /Brakes: pedal went soft [^·]*· NH48 near Testpur · towed Job card/), await says(p, B));
  };
  await Promise.all([['phone', phone, 'b-su-1', 'XX00 SU 0001', 'u-sup'], ['desk', desk, 'b-su-2', 'XX00 SU 0002', 'u-owner']].map(walk));

  /* with no signal; then the same one corrected */
  await phone.setOffline(true);
  await press(phone, T('bus'), 'Log a breakdown');
  await phone.waitForSelector('#bd-what');
  check('P5 no signal: it says this bus has one from today, and does not refuse', await shows(phone, T('breakdown'), /This bus has a breakdown logged .*: Brakes\. Open it/), await says(phone, T('breakdown')));
  await phone.type('#bd-what', 'belt gone');
  await phone.click('[data-act="bdSave"]');
  const kept = await toast(phone, /Saved on this phone/);
  await shows(phone, T('breakdown'), /Make the job card for this/);
  await phone.click(T('breakdown') + ' .k-close');
  check('P5 no signal: it is saved on the phone, the bus says "Not sent yet", and the X asks nothing', kept && await shows(phone, T('bus'), /Other: belt gone [^·]*· Not sent yet No job card/) && !(await phone.$('.k-dialog')), await says(phone, T('bus')));
  const off = await rec(phone, 'breakdowns', 'x.description === "belt gone"');
  await phone.setOffline(false);
  await K.sent(phone);
  check('P5 the signal is back: the server has it', (await until(async () => (await s.rec('breakdowns', off.id)) || null, 15000) || {}).system === 'other');
  await until(() => phone.evaluate((t) => !document.querySelector(t), T('breakdown')), 3000);
  await press(phone, T('bus'), 'belt gone');
  await phone.waitForSelector('#bd-hours');
  /* what somebody else puts in, on another phone */
  const elsewhere = (st, id, k, v) => s.py('with S._lock:\n  c = S.db(); st, i, k, v = json.loads(' + JSON.stringify(JSON.stringify([st, id, k, v])) + '); r = json.loads(c.execute("SELECT data FROM records WHERE store=? AND id=?", (st, i)).fetchone()[0]); r[k] = v; r["updatedAt"] = S.now_ms(); S._upsert_record(c, st, i, r, S.now_ms(), S._base_rev(c)); c.commit(); c.close()');
  await elsewhere('breakdowns', off.id, 'place', 'Kotputli');
  /* it comes to the phone while the sheet stands open on the copy from before it */
  await until(async () => { await phone.evaluate(() => { Sync.tick(); return true; }); await sleep(300); return (await rec(phone, 'breakdowns', 'x.id === "' + off.id + '"')).place === 'Kotputli'; }, 10000);
  await phone.type('#bd-hours', '721');
  await phone.click('[data-act="bdSave"]');
  check('P5 721 hours is refused under its box', await until(() => phone.evaluate(() => { const e = document.querySelector('#bd-e-hours'); return !e.hidden && /Type the hours/.test(e.innerText); }), 3000));
  await phone.clear('#bd-hours');
  await phone.type('#bd-hours', '6.5');
  await phone.click('[data-act="bdSave"]');
  await toast(phone, /Changes saved/);
  await K.sent(phone);
  const both = await until(async () => { const r = await s.rec('breakdowns', off.id); return r.downtimeHours === 6.5 && r; }, 8000) || await s.rec('breakdowns', off.id);
  check('P5 a correction writes the hours alone: what somebody else put in meanwhile stays', both.downtimeHours === 6.5 && both.place === 'Kotputli' && both.description === 'belt gone', both);
  /* and when this phone has not heard of it: no signal while the hours are typed, and the server has the other change first */
  await phone.setOffline(true);
  await elsewhere('breakdowns', off.id, 'jobId', 'jc-su-x');
  await phone.clear('#bd-hours');
  await phone.type('#bd-hours', '7');
  await phone.click('[data-act="bdSave"]');
  await toast(phone, /Saved on this phone/);
  await phone.setOffline(false);
  await K.sent(phone);
  const two = await until(async () => { const r = await s.rec('breakdowns', off.id); return r.downtimeHours === 7 && r; }, 8000) || await s.rec('breakdowns', off.id);
  check('P5 no signal, and somebody linked its job card meanwhile: the server has the hours and the card, and nobody is told anything', two.downtimeHours === 7 && two.jobId === 'jc-su-x' && two.place === 'Kotputli' && !(await phone.evaluate(() => Sync.info().quarantined || 0)), two);
  await phone.click(T('breakdown') + ' .k-close');

  /* ================================================================ P6, the storekeeper */
  await press(store, '#frame', 'Suppliers');
  const L = T('suppliers'), V = T('supplier');
  check('P6 the list: who is owed first, with what, and no sum over them', await shows(store, L, /Owed Test Supplier \d\d Testpur · \d+ bills unpaid ₹/) && !/Total/.test(await says(store, L)), (await says(store, L)).slice(0, 200));
  await store.type('#sp-q', '+91 9829051234');
  check('P6 a phone typed with its country code finds its supplier, and it is still in the box', await shows(store, L, /^Suppliers Owed Zz Test Auto Electricals, Sanganer Sanganer · 2 bills unpaid ₹13,000 Updated/) && await store.evaluate(() => document.activeElement.id === 'sp-q'), await says(store, L));
  await press(store, L, 'Zz Test Auto');
  check('P6 the supplier: details, what is unpaid, the oldest bill first', await shows(store, V, /98290 51234 City Sanganer GSTIN 08AABCS1429B1Z5 Notes Closed on Tuesday\. Ask for .* Supplies Parts Correct the details Unpaid Total ₹13,000 Bills 2 Oldest 40 days .*Bills Bill GA\/2026\/1187 .*₹12,450 Unpaid No bill number .*₹550 Unpaid/), await says(store, V));
  await press(store, V, 'GA/2026/1187');
  await shows(store, V, /Test relays/);
  await store.click('[data-act="ctMarkPaid"]');
  await store.click('.k-dialog [data-v="1"]');
  check('P6 a bill marked paid: the supplier again, with one bill left, and the list under it too', await shows(store, V, /Unpaid Total ₹550 Bills 1 Oldest 2 days .*₹12,450 Paid/) && await shows(store, L, /1 bill unpaid ₹550/), await says(store, V));
  await K.sent(store);
  let bill = await s.rec('purchases', 'p-su-a');
  check('P6 the server has it paid, and by whom', bill.paymentStatus === 'paid' && bill.paidBy === 'u-store' && bill.amount === 12450, bill);
  /* the details */
  await store.click('[data-act="spFix"]');
  await store.waitForSelector('#sp-gstin');
  await store.clear('#sp-gstin');
  await store.type('#sp-gstin', '08 aabcs 1429');
  await store.click('[data-act="spFixSave"]');
  check('P6 a GSTIN too short is refused under its box', await until(() => store.evaluate(() => /15 letters/.test(document.querySelector('#sp-e-gstin').innerText)), 3000));
  await store.type('#sp-gstin', ' b1z7');
  await store.clear('#sp-notes');
  await store.click('[data-act="spFixSave"]');
  check('P6 the details are saved, and the supplier drawn with them', await toast(store, /Details saved/) && await shows(store, V, /GSTIN 08AABCS1429B1Z7 Notes Not recorded/), await says(store, V));
  await K.sent(store);
  let v = await s.rec('vendors', 'v-su-99');
  check('C21 the server has the GSTIN and the notes, and the name and the phone as they were', v.gstin === '08AABCS1429B1Z7' && v.notes === '' && v.name === 'Zz Test Auto Electricals, Sanganer' && v.phone === '98290 51234', v);
  /* again with no signal, and meanwhile somebody else, whose changes this phone has not heard of, writes a note on the
     supplier and what is on the bill */
  await store.setOffline(true);
  await elsewhere('vendors', 'v-su-99', 'notes', 'Paid by cheque');
  await elsewhere('purchases', 'p-su-b', 'items', 'Test fuses');
  await store.click('[data-act="spFix"]');
  await store.waitForSelector('#sp-city');
  await store.clear('#sp-city'); await store.type('#sp-city', 'Jaipur');
  await store.click('[data-act="stepBack"]');
  const asks = await until(() => store.$('.k-dialog'), 3000);
  await store.click('.k-dialog [data-v="0"]');
  await until(async () => !(await store.$('.k-dialog')), 3000);
  await store.click('[data-act="spFixSave"]');
  const here = await toast(store, /Saved on this phone/);
  await shows(store, V, /City Jaipur/);
  await press(store, V, 'No bill number');
  await store.click('[data-act="ctMarkPaid"]');
  await store.click('.k-dialog [data-v="1"]');
  check('P6 no signal: Back asks before typing goes; the details and a bill are saved on the phone', asks && here && await shows(store, V, /Unpaid Nothing owed .*No bill number [^₹]*Not sent yet ₹550 Paid/), await says(store, V));
  await store.setOffline(false);
  check('P6 the signal is back: the server has both, and the bill no longer says "Not sent yet"', await until(async () => (await s.rec('vendors', 'v-su-99')).city === 'Jaipur' && (await s.rec('purchases', 'p-su-b')).paymentStatus === 'paid' && !/Not sent yet/.test(await says(store, V)), 20000), await says(store, V));
  v = await s.rec('vendors', 'v-su-99'); bill = await s.rec('purchases', 'p-su-b');
  check('P6 and what somebody else had put in meanwhile is there beside both, and is drawn', v.notes === 'Paid by cheque' && v.gstin === '08AABCS1429B1Z7' && bill.items === 'Test fuses' && await shows(store, V, /Notes Paid by cheque/), { v, bill, said: await says(store, V) });

  /* the owner, at the desk, from Money */
  await go(desk, 'money');
  await press(desk, '.dk', 'By supplier');
  await shows(desk, '.dk-d', /^Suppliers/);
  await desk.type('.dk-d #sp-q', 'zz sanganer');
  await press(desk, '.dk-d', 'Zz Test Auto');
  check('P6 desk: from Money to the supplier; the number is there to read and dials nothing', await shows(desk, '.dk-d', /98290 51234 City/) && !(await desk.$('[data-act="spCall"]')), await says(desk, '.dk-d'));

  /* ================================================================ C22 */
  const locked = async (p, n, a) => { await p.evaluate((x) => { App.sheet(x.n, x.a); return true; }, { n, a }); const t = await until(async () => /You cannot open this/.test(await says(p, T(n))) && says(p, T(n)), 3000); await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.close(); return true; }); await sleep(400); return t && !/₹|belt|Test Supplier/.test(t); };
  check('C22 a mechanic gets the lock sheet for all three', await locked(mech, 'breakdown', { id: off.id }) && await locked(mech, 'suppliers', {}) && await locked(mech, 'supplier', { id: 'v-su-99' }));

  /* ================================================================ C17 */
  const cut = () => { const out = []; const top = Kit.sheet.top(); top.el.querySelectorAll('.k-btn span, .k-seg-b, .k-chip, .k-field-l, .k-row-sub, .sh-wrap, .fl-lab-t, .k-section-t').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) out.push(e.className + ': ' + e.innerText); });
    if (top.el.scrollWidth > top.el.clientWidth + 1) out.push('the sheet itself'); return out; };
  const hindi = async (p, list) => {
    await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.close(); W.setLang('hi'); return true; });
    await sleep(500);
    for (const [name, a, act] of list) {
      await p.evaluate((x) => { App.sheet(x.name, x.a); return true; }, { name, a });
      await p.waitForSelector(T(name) + ' .k-sheet-body > *', { timeout: 5000 });
      await sleep(100);
      if (act) { await p.click(T(name) + ' ' + act); await sleep(150); }
      const c = await p.evaluate(cut), hi = await p.evaluate((n) => /[\u0900-\u097f]/.test(document.querySelector(n + ' .k-sheet-body').innerText), T(name));
      check('C17 ' + name + (act ? ' ' + act : name === 'breakdown' && a.id ? ' logged' : '') + ': in Hindi at 360 nothing is cut', !c.length && hi, c);
      await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.close(); return true; });
      await sleep(200);
    }
  };
  await hindi(phone, [['bus', { id: 'b-su-4' }], ['breakdown', { busId: 'b-su-1' }], ['breakdown', { id: off.id }], ['suppliers', {}], ['supplier', { id: 'v-su-01' }], ['supplier', { id: 'v-su-99' }, '[data-act="spFix"]'], ['supplier', { id: 'v-su-01' }, '[data-act="spBill"]']]);

  /* ================================================================ B3 */
  const times = await slowed(ORIGIN, 6, async () => {
    const out = [];
    for (let i = 0; i < 5; i++) {
      out.push(await store.evaluate(async () => {
        while (Kit.sheet.top()) Kit.sheet.close();
        await new Promise((go) => setTimeout(go, 500));
        const t0 = performance.now();
        App.sheet('suppliers', {});
        while (!document.querySelector('[data-sp-list] .k-row')) await new Promise((go) => setTimeout(go, 0));
        await new Promise((go) => requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = go; c.port2.postMessage(0); }));      // drawn: after the frame it is in
        return Math.round(performance.now() - t0);
      }));
    }
    return out;
  });
  console.log('      B3 on a processor six times slower: ' + times.join(', ') + ' ms');
  check('B3 the suppliers are drawn in 250 ms', Math.min.apply(null, times) <= 250, times);

  const wrong = [phone, desk, store, mech].reduce((a, p) => a.concat(K.threw(p)), []);
  check('nothing went wrong on the four pages', !wrong.length, wrong);
});
