/* Stock arrived, from the photograph of the bill to the stock on the server: a real Chrome, the real server, the browser's
 * own file chooser standing in for the camera (next_cdp.js page.camera), and the server's own reader (read_bill,
 * bill_ai.py) with a stand-in for Claude behind it, because no key is on this machine and none should be.
 *
 *   A1  the storekeeper's phone: a photo and nothing typed, and the X asks (C2); the bill read while he types, and what he
 *       types stays with the cursor in it (C6); lines matched, by hand left alone (C7), and the rest listed
 *   A2  a line of no part becomes a new part, and one becomes a part there is; an item tapped opens (C11) and Remove gives
 *       its line back; a name there is already is not offered as new (C10)
 *   A3  saved once, with the answer to the first sending lost: the bill, the parts and the stock lines are on the server
 *       once, the amount is the bill's total (C9), and no stock change stands unexplained
 *   A4  the same with no signal, typed by hand: it says so, saves on the phone, and arrives when the signal is back; and a
 *       save the phone could not make writes nothing and keeps the form
 *   A5  the reader away, no bill in the photo, the day's readings used up: each said, and the form goes on
 *   A6  an answer after the sheet was closed, or after the photo was taken again, draws nothing and writes nothing (C8)
 *   A7  "Reorder at" set on the part's sheet: the level and not the count, and typing in it is asked about
 *   A8  Hindi at 360x740: no word of the bill, the item and the part is cut (C17)
 *   A9  the supervisor at a desk: the same in the pane, where the bill waits under the item
 *   A10 B6: a read bill of 40 lines against 2,400 parts, applied and drawn, on a processor slowed six times
 *   A11 the answer lands while an item is open over the bill: the part he finishes is on the bill once, as he typed it, and
 *       on the shelf once; a long number and a long name are there to be read to the end; how many is asked for as a number
 *       of pieces; and a second photo, of another bill, takes the first one's number with it
 *
 * Run: node test_next_arrivals_browser.js        (exits non-zero on any failure)
 * Env: NEXTARRIVE_PORT   port for the server (default 8798; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTARRIVE_ROOT   the tree under test, by default this one
 *      NEXTARRIVE_SHOTS  a folder: a picture of every state goes there
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0.
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTARRIVE_ROOT || __dirname);
const PORT = Number(process.env.NEXTARRIVE_PORT || 8798);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const PHONE = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 };

/* The parts and suppliers, and the stand-in: READ.bill is what the bill says, READ.wait how long it takes to say it,
   READ.down that the service is away. The day's limit is the server's own number. */
const SEED = `
S.READ = {"bill": {}, "wait": 0, "down": False}
real = S.read_bill
def answer(method, path, body=None):
    time.sleep(S.READ["wait"])
    if S.READ["down"]: raise RuntimeError("away")
    return {"content": [{"type": "tool_use", "name": "record_bill", "input": S.READ["bill"]}]}
S.read_bill = lambda me, photo: real(me, photo, answer)
c = S.db(); rev = S._base_rev(c); now = S.now_ms()
for i, name, no, qty, unit, level in (("p-clu", "Clutch plate 1512", "CLU-1512", 6, "pc", 2), ("p-pad", "Brake pad set", "BRK-2231", 3, "set", 4), ("p-oil", "Engine oil 15W-40", "", 40, "L", 0), ("p-belt", "Fan belt", "", 5, "pc", 0)):
    rev = S._upsert_record(c, "parts", i, {"id": i, "name": name, "partNo": no, "category": "Test", "qty": qty, "unit": unit, "reorderLevel": level, "unitCost": 100}, now, rev)
rev = S._upsert_record(c, "vendors", "v-1", {"id": "v-1", "name": "Test Spares", "category": "", "phone": "", "gstin": ""}, now, rev)
rev = S._upsert_record(c, "purchases", "pur-old", {"id": "pur-old", "supplier": "Test Spares", "vendorId": "v-1", "billNo": "TS-9", "amount": 500, "items": "x", "lines": [], "paymentStatus": "paid", "at": now - 5 * 86400000, "by": "u-store"}, now, rev)
c.commit(); c.close()`;
const line = (name, qty, unit, rate, more) => Object.assign({ name, partNo: '', hsn: '', qty, unit, rate, amount: qty * rate, gstPct: 28 }, more);
const BILL = { supplier: 'Test Traders', gstin: '08AAACS1234K1Z5', billNo: 'TT-101', date: '2026-12-05', lines: [
  line('CLUTCH PLATE ASSY', 2, 'NOS', 4350, { partNo: 'CLU-1512' }), line('engine oil 15w-40', 20, 'LTR', 300), line('Relay 24V 5 pin', 4, 'PCS', 250, { partNo: 'RLY-24' }),
  line('Brake pads front', 1, 'SET', 2400), line('Freight', 1, '', 600)], subtotal: 18700, gst: 5236, roundOff: 0, total: 23936 };

const own = fs.mkdtempSync(path.join(os.tmpdir(), 'next-arrive-'));
process.on('exit', () => { try { fs.rmSync(own, { recursive: true, force: true }); } catch (e) { /* tmp */ } });

/* The processor slowed `rate` times on the page that shows `url`: a second line to the same browser (next_cdp.js has no
   call for it). The setting lasts as long as the line. */
async function slowed(rate, work) {
  const at = fs.readFileSync(path.join(own, 'DevToolsActivePort'), 'utf8').split('\n'), ws = new WebSocket('ws://127.0.0.1:' + at[0] + at[1]);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('no second line to the browser')); });
  const waits = new Map(); let id = 0;
  ws.onmessage = (m) => { const r = JSON.parse(m.data), w = waits.get(r.id); if (w) { waits.delete(r.id); if (r.error) w[1](new Error(r.error.message)); else w[0](r.result); } };
  const send = (method, params, sessionId) => new Promise((res, rej) => { waits.set(++id, [res, rej]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  try {
    for (const t of (await send('Target.getTargets')).targetInfos.filter((x) => x.type === 'page' && x.url.indexOf(ORIGIN) === 0)) {
      const { sessionId } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      await send('Emulation.setCPUThrottlingRate', { rate }, sessionId);
    }
    return await work();
  } finally { ws.close(); }
}

K.run(() => launch({ dir: own }), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const reads = (o) => s.py(Object.keys(o).map((k) => 'S.READ[' + JSON.stringify(k) + '] = json.loads(' + JSON.stringify(JSON.stringify(o[k])) + ')').join('\n'));
  const rows = async (store) => (await s.py('c = S.db(); out["r"] = [json.loads(r[0]) for r in c.execute("SELECT data FROM records WHERE store=\'' + store + '\'").fetchall()]; c.close()')).r.filter((r) => !r._deleted);
  const strange = async () => (await rows('stockmoves')).filter((m) => m.justified === false);
  const phone = await K.pageOn(await K.device(browser, ORIGIN, PHONE)), desk = await K.pageOn(await K.device(browser, ORIGIN, K.DESK));
  await Promise.all([[phone, 'u-store'], [desk, 'u-sup']].map(async ([p, u]) => { await p.goto(ORIGIN + '/next/'); await K.signIn(p, u); await K.synced(p); }));

  const pics = [];
  for (const colour of ['#ddd', '#cde']) {
    const b64 = await phone.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 600; cv.height = 800; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 600, 800); g.fillStyle = '#333'; g.font = '40px sans-serif'; g.fillText('TEST BILL', 180, 90); return cv.toDataURL('image/png').split(',')[1]; }, colour);
    pics.push(path.join(dir, 'bill' + pics.length + '.png'));
    fs.writeFileSync(pics[pics.length - 1], Buffer.from(b64, 'base64'));
  }
  let shots = 0;
  const shot = async (p, name) => { if (process.env.NEXTARRIVE_SHOTS) { await sleep(350); await p.screenshot({ path: path.join(process.env.NEXTARRIVE_SHOTS, String(++shots).padStart(2, '0') + '-' + name + '.png') }); } };

  const BILLS = '[data-sheet="stockIn"]', ITEM = '[data-sheet="ctItem"]', SLOT = BILLS + ' label:has(> #ct-bill-photo)';
  const dialog = (p) => p.evaluate(() => { const d = document.querySelector('.k-dialog'); return d ? d.innerText : ''; });
  const answer = async (p, v) => { await p.click('.k-dialog [data-v="' + v + '"]'); await until(async () => !(await dialog(p)), 3000); await sleep(100); };
  const val = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.value : null; }, sel);
  const has = (p, sel, words, ms) => until(async () => { const t = (await K.text(p, sel)).replace(/\n/g, ' '); return t.indexOf(words) >= 0 ? t : false; }, ms || 5000);
  const at = (p, act) => p.evaluate((a) => { const b = document.querySelector(a); return b ? b.getAttribute('aria-disabled') !== 'true' : null; }, act);
  const hint = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q + ' .k-sheet-act .k-hint'); return e && !e.hidden ? e.textContent : ''; }, sel);
  const gone = (p, sel) => until(() => p.evaluate((q) => !document.querySelector(q), sel), 5000);
  const open = async (p) => { await p.evaluate(() => { App.sheet('stockIn'); return true; }); await p.waitForSelector(BILLS + ' [data-act="ctAddItem"]', { timeout: 8000 }); await sleep(350); };
  const photo = async (p, n) => { await (await p.camera(SLOT)).take(pics[n || 0]); await p.waitForSelector(BILLS + ' .ct-slot-img', { timeout: 8000 }); };
  const drop = async (p) => { await p.click(BILLS + ' .k-close'); if (await until(() => dialog(p), 1500)) await answer(p, 1); await gone(p, BILLS); };
  const read = async (p) => { await p.click(BILLS + ' [data-act="brRead"]'); return has(p, BILLS + ' #br-read', 'Read by Claude. Check every line.', 9000); };
  const add = async (p, find, id, qty, rate) => {
    await p.click(BILLS + ' [data-act="ctAddItem"]');
    await p.click(ITEM + ' [data-act="ctPickPart"]');
    await p.type(ITEM + ' #ct-pick-q', find);
    await p.click(ITEM + ' [data-act="ctPickIt"][data-args="' + id + '"]');
    await p.type(ITEM + ' #ct-item-qty', qty); await p.type(ITEM + ' #ct-item-rate', rate);
    await p.click(ITEM + ' [data-act="ctItemAdd"]');
    await gone(p, ITEM);
    await p.waitForSelector(BILLS + ' [data-act="ctAddItem"]');
  };
  const p = phone;

  /* ---- A1 */
  await p.click('#screen [data-act="ctStockIn"]');
  await p.waitForSelector(SLOT);
  check('A1 nothing yet: Save is grey and asks for the photo first', (await at(p, BILLS + ' [data-act="ctSaveBill"]')) === false && (await hint(p, BILLS)) === 'Take the photo of the bill.', await hint(p, BILLS));
  await shot(p, 'phone-empty');
  await photo(p);
  await shot(p, 'phone-photo');
  check('A1 a photo, not read yet: "Read the bill" stands under it', await has(p, BILLS + ' #br-read', 'Read the bill'));
  await p.click(BILLS + ' .k-close');
  const asks = await until(() => dialog(p), 2000);
  check('C2 a photo and nothing typed: the X asks "Discard this?"', /Discard this\?/.test(asks || ''), asks || 'it closed');
  if (asks) await answer(p, 0); else { await open(p); await photo(p); }
  await add(p, 'clutch', 'p-clu', '5', '4000');
  check('A1 typed by hand, the total follows the items', (await val(p, '#ct-bill-total')) === '20000', await val(p, '#ct-bill-total'));
  await reads({ bill: BILL, wait: 2.2 });
  await p.click(BILLS + ' [data-act="brRead"]');
  const during = await has(p, BILLS + ' #br-read', 'Reading the bill');
  await shot(p, 'phone-reading');
  await p.type(BILLS + ' #ct-bill-no', 'mine 7');
  await p.evaluate(() => { document.querySelector('#ct-bill-no').setSelectionRange(2, 2); return true; });
  check('A1 while it is read it says so, counts the seconds and can be typed in', /You can keep typing\./.test(during || '') && await has(p, BILLS + ' #br-read', '· 1 s', 3000), during);
  const done = await has(p, BILLS + ' #br-read', 'Read by Claude. Check every line.', 6000);
  let v = await p.evaluate(() => { const b = document.querySelector('#ct-bill-no'); return { no: b.value, on: document.activeElement === b, at: b.selectionStart, date: document.querySelector('#ct-bill-date').value, sup: document.querySelector('#ct-new-supplier').value, total: document.querySelector('#ct-bill-total').value }; });
  check('C6 the answer leaves the field he is typing in, with the cursor where it was, and fills the others', done && v.no === 'mine 7' && v.on && v.at === 2 && v.date === '2026-12-05' && v.sup === 'Test Traders' && v.total === '23936', v);
  let t = (await K.text(p, BILLS + ' .k-sheet-body')).replace(/\n/g, ' ');
  check('C7 the line of the part he had added is left out, the other is matched by its name, the rest is listed with what it costs',
    /Clutch plate 1512 × 5 · ₹4,000 each ₹20,000 Engine oil 15W-40 × 20 · ₹300 each ₹6,000 Add an item/.test(t) && /Not matched to a part Relay 24V 5 pin × 4 · ₹1,000 Choose Brake pads front × 1 · ₹2,400 Choose Freight × 1 · ₹600 Choose/.test(t), t);
  check('A1 a supplier who is not on the list is said to be new, with the GSTIN of the bill', /GSTIN 08AAACS1234K1Z5/.test(t) && /New supplier\. It is added to the list when you save\./.test(t), t);
  check('A1 the sum that is too far from the subtotal is said', /The items add up to ₹30,000\. The bill's subtotal is ₹18,700\./.test(t), t);
  await shot(p, 'phone-read-top');
  await p.evaluate(() => { const b = document.querySelector('[data-sheet="stockIn"] .k-sheet-body'); b.scrollTop = b.scrollHeight; return true; });
  await shot(p, 'phone-read-end');

  /* ---- A2 */
  await p.click(await K.row(p, BILLS, 'Clutch plate 1512'));
  await until(() => p.$(ITEM + ' #ct-item-qty'), 4000);
  v = { title: await K.text(p, ITEM + ' .k-sheet-title'), qty: await val(p, '#ct-item-qty'), rate: await val(p, '#ct-item-rate'), n: await p.evaluate(() => document.querySelectorAll('[data-sheet="stockIn"] [data-act="ctItemOpen"]').length) };
  check('C11 a tap on an item opens it as it is, and takes nothing off the bill', v.title === 'Item' && v.qty === '5' && v.rate === '4000' && v.n === 2, v);
  await shot(p, 'phone-item');
  await p.clear(ITEM + ' #ct-item-qty'); await p.type(ITEM + ' #ct-item-qty', '2');
  await p.clear(ITEM + ' #ct-item-rate'); await p.type(ITEM + ' #ct-item-rate', '4350');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);

  await p.click(await K.row(p, BILLS, 'Relay 24V 5 pin'));
  await p.waitForSelector(ITEM + ' [data-act="ctPickNew"]');
  check('A2 a line of no part opens on the search with the bill\'s own words in it', (await val(p, '#ct-pick-q')) === 'Relay 24V 5 pin' && await has(p, ITEM, 'Add “Relay 24V 5 pin” as a new part'));
  await shot(p, 'phone-finder');
  await p.click(ITEM + ' [data-act="ctPickNew"]');
  await p.waitForSelector(ITEM + ' #ct-new-name');
  v = { name: await val(p, '#ct-new-name'), level: await val(p, '#ct-new-level'), unit: await K.text(p, ITEM + ' .k-chip.on'), qty: await val(p, '#ct-item-qty'), rate: await val(p, '#ct-item-rate'), said: await K.text(p, ITEM + ' .k-sheet-body') };
  check('A2 the new part starts from the bill: its name, pieces, a level of 2, how many and the price', v.name === 'Relay 24V 5 pin' && v.level === '2' && v.unit === 'pc' && v.qty === '4' && v.rate === '250' && /On the bill: Relay 24V 5 pin/.test(v.said) && /Part number RLY-24, from the bill/.test(v.said), v);
  await shot(p, 'phone-new-part');
  await p.clear(ITEM + ' #ct-new-level'); await p.type(ITEM + ' #ct-new-level', '2.5');
  await p.click(ITEM + ' [data-act="ctUnit"][data-args="set"]');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  check('A2 a level that is not a whole number is said, and nothing is lost', await has(p, ITEM, 'Type a whole number, 0 or more.', 2000) && (await val(p, '#ct-new-name')) === 'Relay 24V 5 pin');
  await p.clear(ITEM + ' #ct-new-level'); await p.type(ITEM + ' #ct-new-level', '3');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);

  await p.click(await K.row(p, BILLS, 'Brake pads front'));
  await p.waitForSelector(ITEM + ' #ct-pick-q');
  const rowsNow = () => p.evaluate(() => Array.from(document.querySelectorAll('[data-sheet="ctItem"] #ct-pick-list .k-row')).map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
  const search = async (q) => { await p.clear(ITEM + ' #ct-pick-q'); await p.type(ITEM + ' #ct-pick-q', q); await sleep(120); return rowsNow(); };
  const exact = await search('  BRAKE  pad set ');
  check('C10 a name there is already is the first row, and nothing offers it as a new part', /^Brake pad set/.test(exact[0]) && !exact.some((r) => /as a new part/.test(r)), exact);
  const twice = await search('relay 24v 5 pin');
  check('C10 a part made on this bill is found too, and not offered again', /New part Relay 24V 5 pin/.test(twice[0]) && !twice.some((r) => /as a new part/.test(r)), twice);
  await search('brake');
  await p.click(ITEM + ' [data-act="ctPickIt"][data-args="p-pad"]');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);
  await p.click(await K.row(p, BILLS, 'Brake pad set'));
  await p.click(ITEM + ' [data-act="ctItemRemove"]');
  await gone(p, ITEM);
  t = (await K.text(p, BILLS + ' .k-sheet-body')).replace(/\n/g, ' ');
  check('A2 Remove gives the line back to the bill, where it stood', /Not matched to a part Brake pads front × 1 · ₹2,400 Choose Freight/.test(t) && !/Brake pad set/.test(t), t);
  await p.click(await K.row(p, BILLS, 'Brake pads front'));
  await search('brake');
  await p.click(ITEM + ' [data-act="ctPickIt"][data-args="p-pad"]');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);
  t = (await K.text(p, BILLS + ' .k-sheet-body')).replace(/\n/g, ' ');
  check('A2 the new part is an item with its badge; what does not fit any more is not said', /New part Relay 24V 5 pin × 4 · ₹250 each ₹1,000/.test(t) && !/add up to/.test(t), t);
  await shot(p, 'phone-checked');

  /* ---- A3 */
  const before = await rows('stockmoves');
  await s.asked();
  await s.rule('mute', '/push', 1);
  const save = BILLS + ' [data-act="ctSaveBill"]';
  await p.evaluate((q) => { const b = document.querySelector(q); b.scrollIntoView(); b.click(); b.click(); return true; }, save);
  const told = await until(async () => /Bill saved\. 4 parts added to the book\./.test(await K.toasts(p)), 5000);
  check('A3 one press more while it saves changes nothing: it is saved, said, and the sheet closes', told && await gone(p, BILLS), await K.toasts(p));
  await until(async () => (await rows('purchases')).length > 1, 20000);
  await K.sent(p);
  const asked = (await s.asked()).filter((r) => r[1] === '/push').length;
  const bill = (await rows('purchases')).filter((b) => b.supplier === 'Test Traders'), parts = await rows('parts'), led = (await rows('ledger')).filter((l) => l.type === 'in');
  const relay = parts.filter((x) => x.name === 'Relay 24V 5 pin');
  check('C9 the bill on the server, once: its total as the amount, every line in its words, the reading and the GSTIN with it',
    bill.length === 1 && bill[0].amount === 23936 && bill[0].billNo === 'mine 7' && bill[0].items === 'Clutch plate 1512 ×2, Engine oil 15W-40 ×20, Relay 24V 5 pin ×4, Brake pad set ×1, Freight ×1' && bill[0].gstin === BILL.gstin && bill[0].readByAi.lines.length === 5 && bill[0].readByAi.total === 23936 && bill[0].lines.length === 4, bill);
  check('C9 the new part, once, with its number, its unit, its level and its first stock', relay.length === 1 && relay[0].partNo === 'RLY-24' && relay[0].unit === 'set' && relay[0].reorderLevel === 3 && relay[0].qty === 4 && relay[0].unitCost === 250, relay);
  v = { clu: parts.filter((x) => x.id === 'p-clu')[0].qty, pad: parts.filter((x) => x.id === 'p-pad')[0].qty, oil: parts.filter((x) => x.id === 'p-oil')[0].qty, lines: led.length, asked };
  check('A3 the shelves and the stock lines, once, though the answer to the first sending was lost', v.clu === 8 && v.pad === 4 && v.oil === 60 && v.lines === 4 && asked > 1, v);
  v = { sup: (await rows('vendors')).filter((x) => x.name === 'Test Traders'), odd: await strange(), moves: (await rows('stockmoves')).length - before.length };
  check('A3 the supplier is on the list once, and no stock change of the bill stands unexplained', v.sup.length === 1 && v.sup[0].gstin === BILL.gstin && !v.odd.length && v.moves === 3, v);
  const pic = await until(async () => { const b = await s.rec('purchases', bill[0].id); return b.billPhoto && !/^data:/.test(b.billPhoto) ? b.billPhoto : null; }, 15000);
  check('A3 the photo of the bill is on it', pic, 'none');

  /* ---- A4 */
  await open(p);
  await photo(p);
  await p.setOffline(true);
  check('A4 no signal: it says that reading needs one, and has no button', await has(p, BILLS + ' #br-read', 'Reading the bill needs a connection. Enter it by hand.', 4000) && !(await p.$(BILLS + ' [data-act="brRead"]')));
  await shot(p, 'phone-offline');
  await p.setOffline(false);
  check('A4 the signal back: the button is there again by itself', await until(() => p.$(BILLS + ' [data-act="brRead"]'), 9000), await K.text(p, BILLS + ' #br-read'));
  await p.setOffline(true);
  await p.click(BILLS + ' [data-act="ctPickSupplier"]');
  await p.click('[data-act="ctPickIt"][data-args="v-1"]');
  await gone(p, '[data-sheet="ctPick"]');
  await p.type(BILLS + ' #ct-bill-no', ' ts-9');
  check('A4 a bill with this number from this supplier is said', await has(p, '#ct-bill-warn', 'This supplier\'s bill ts-9 was already entered on'), await K.text(p, '#ct-bill-warn'));
  await add(p, 'fan', 'p-belt', '3', '120');
  await p.clear(BILLS + ' #ct-bill-total');
  check('A4 a total he emptied is asked for', (await hint(p, BILLS)) === 'Type the bill total.', await hint(p, BILLS));
  await p.type(BILLS + ' #ct-bill-total', '424.8');
  /* the bill's own stores counted, not what waits to be sent: the app writes its usage row once a minute, and that waits too */
  const kept = () => p.evaluate(() => Promise.all(['purchases', 'ledger', 'parts', 'vendors'].map((n) => DB.all(n).then((r) => r.length))));
  const inBook = await kept();
  await p.evaluate(() => { window.__put = DB.putMany; DB.putMany = () => Promise.reject(new Error('full')); return true; });
  await p.click(save);
  const failed = await until(async () => /Not saved\. Nothing was added to the book\. Try again\./.test(await K.toasts(p)), 4000);
  v = { no: await val(p, '#ct-bill-no'), total: await val(p, '#ct-bill-total'), on: await until(() => at(p, save), 2000), rows: await kept(), was: inBook, qty: await p.evaluate(() => DB.get('parts', 'p-belt').then((x) => x.qty)) };
  check('A4 a save the phone could not make says so, writes nothing and keeps what was typed', failed && v.no === ' ts-9' && v.total === '424.8' && v.on && JSON.stringify(v.rows) === JSON.stringify(inBook) && v.qty === 5, v);
  await p.evaluate(() => { DB.putMany = window.__put; return true; });
  await p.click(save);
  check('A4 saved with no signal: it says that it is on this phone, and closes', await until(async () => /[Ss]aved on this phone/.test(await K.toasts(p)), 4000) && await gone(p, BILLS), await K.toasts(p));
  check('A4 and nothing of it is on the server yet', !(await rows('purchases')).some((b) => b.billNo === 'ts-9'));
  await p.setOffline(false);
  const late = await until(async () => (await rows('purchases')).filter((b) => b.billNo === 'ts-9')[0], 30000);
  await K.sent(p);
  check('A4 the signal back: the bill and its stock arrive', late && late.amount === 424.8 && late.vendorId === 'v-1' && !('readByAi' in late) && (await s.rec('parts', 'p-belt')).qty === 8 && !(await strange()).length, { late, odd: await strange() });

  /* ---- A5 */
  await open(p);
  await photo(p);
  await reads({ wait: 0, down: true });
  await p.click(BILLS + ' [data-act="brRead"]');
  check('A5 the reader is away: said, with "Read it again"', await has(p, BILLS + ' #br-read', 'The bill could not be read. Enter it by hand. Read it again', 6000), await K.text(p, BILLS + ' #br-read'));
  await shot(p, 'phone-failed');
  await reads({ down: false, bill: {} });
  await s.rule('fail 503', '/ai/bill', 1);
  for (const what of ['a server that is busy (503)', 'a photo with no bill in it']) {
    await p.click(BILLS + ' [data-act="brRead"]');
    await sleep(500);
    check('A5 ' + what + ': the same', await has(p, BILLS + ' #br-read', 'The bill could not be read. Enter it by hand. Read it again', 6000), await K.text(p, BILLS + ' #br-read'));
  }
  await s.py('S.LIMIT = S.AI_BILL_DAILY; S.AI_BILL_DAILY = 0');
  await p.click(BILLS + ' [data-act="brRead"]');
  check('A5 the day\'s readings are used up: said, and no button', await has(p, BILLS + ' #br-read', 'Today\'s bill readings are used up. Enter the bill by hand.', 6000) && !(await p.$(BILLS + ' [data-act="brRead"]')), await K.text(p, BILLS + ' #br-read'));
  await shot(p, 'phone-limit');
  await s.py('S.AI_BILL_DAILY = 1000');
  await p.type(BILLS + ' #ct-new-supplier', 'By Hand');
  check('A5 the form goes on by hand', (await hint(p, BILLS)) === 'Add an item with its part and how many.', await hint(p, BILLS));
  await drop(p);

  /* ---- A6 */
  await open(p);
  await photo(p);
  await reads({ bill: BILL, wait: 1.1 });
  await p.click(BILLS + ' [data-act="brRead"]');
  await has(p, BILLS + ' #br-read', 'Reading the bill');
  await photo(p, 1);
  await (await p.camera(SLOT)).take(pics[1]);
  const back = await has(p, BILLS + ' #br-read', 'Read the bill', 4000);
  await sleep(1500);
  t = await K.text(p, BILLS + ' .k-sheet-body');
  check('C8 the photo taken again while the one before was read: that answer draws nothing', back && !/Test Traders|Relay|Read by Claude/.test(t) && (await val(p, '#ct-new-supplier')) === '' && /Read the bill/.test(t), t);
  await p.click(BILLS + ' [data-act="brRead"]');
  await has(p, BILLS + ' #br-read', 'Reading the bill');
  await drop(p);
  const n0 = (await rows('purchases')).length;
  await open(p);
  await sleep(1600);
  t = await K.text(p, BILLS + ' .k-sheet-body');
  v = { sup: await val(p, '#ct-new-supplier'), pending: await p.evaluate(() => Sync.info().pending), bills: (await rows('purchases')).length - n0, wrong: K.threw(p) };
  check('C8 the sheet closed while it was read: the answer writes nothing, and the next sheet is empty', !/Relay|Clutch/.test(t) && v.sup === '' && v.pending === 0 && v.bills === 0 && !v.wrong.length, { t, v });
  await drop(p);

  /* ---- A11 */
  await open(p);
  await photo(p);
  await reads({ bill: Object.assign({}, BILL, { supplier: 'Test Traders and Spare Parts Jaipur', billNo: 'TT/2026-27/004512' }), wait: 1.6 });
  await p.click(BILLS + ' [data-act="brRead"]');
  await has(p, BILLS + ' #br-read', 'Reading the bill');
  await p.click(BILLS + ' [data-act="ctAddItem"]');
  await p.click(ITEM + ' [data-act="ctPickPart"]');
  await p.type(ITEM + ' #ct-pick-q', 'engine');
  await p.click(ITEM + ' [data-act="ctPickIt"][data-args="p-oil"]');
  await p.type(ITEM + ' #ct-item-rate', '310');
  await p.type(ITEM + ' #ct-item-qty', '0.4');
  const less = await hint(p, ITEM);
  await p.clear(ITEM + ' #ct-item-qty'); await p.type(ITEM + ' #ct-item-qty', '20');
  const landed = await has(p, BILLS + ' #br-read', 'Read by Claude. Check every line.', 6000) && !!(await p.$(ITEM));
  check('A11 less than one piece: it asks for a whole number, and not for what is there already', less === 'Type how many as a whole number, 1 or more.', less);
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);
  v = await p.evaluate(() => { const cut = (q) => { const e = document.querySelector(q); return e.scrollWidth - e.clientWidth; };
    return { rows: Array.from(document.querySelectorAll('[data-sheet="stockIn"] [data-act="ctItemOpen"]')).map((e) => e.innerText.replace(/\n/g, ' ')), no: cut('#ct-bill-no'), name: cut('#ct-new-supplier') }; });
  check('A11 the bill was read while an item was open: the part he finished is on it once, as he typed it', landed && v.rows.filter((r) => /Engine oil/.test(r)).join() === 'Engine oil 15W-40 × 20 · ₹310 each ₹6,200' && /Clutch plate 1512 × 2/.test(v.rows.join()), { landed, v });
  check('A11 the number and the name that were read can be read to the end', v.no <= 0 && v.name <= 0, v);
  await shot(p, 'phone-long-number');
  await photo(p, 1);
  await reads({ bill: Object.assign({}, BILL, { supplier: 'Test Spares', gstin: '', billNo: '', date: '', lines: [line('Clutch plate 1512', 1, 'PC', 90)], subtotal: 90, gst: 0, total: 90 }), wait: 0 });
  await has(p, BILLS + ' #br-read', 'Read the bill', 4000);
  await read(p);
  t = (await K.text(p, BILLS + ' .k-sheet-body')).replace(/\n/g, ' ');
  v = { no: await val(p, '#ct-bill-no'), date: await val(p, '#ct-bill-date'), today: await p.evaluate(() => { const d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }) };
  check('A11 the right bill photographed after a wrong one, with no number or GSTIN on it: those of the first are gone', v.no === '' && v.date === v.today && !/08AAACS1234K1Z5/.test(t) && /Supplier Test Spares/.test(t), { v, t });
  const oil = (await s.rec('parts', 'p-oil')).qty;
  await p.click(BILLS + ' [data-act="ctSaveBill"]');
  await gone(p, BILLS);
  await K.synced(p);
  check('A11 saved: what he typed himself is on the shelf once', (await until(async () => (await s.rec('parts', 'p-oil')).qty !== oil, 8000)) && (await s.rec('parts', 'p-oil')).qty === oil + 20, { was: oil, is: (await s.rec('parts', 'p-oil')).qty });

  /* ---- A7 */
  const PART = '[data-sheet="part"]';
  await p.evaluate(() => { App.sheet('part', { id: 'p-belt' }); return true; });
  await p.waitForSelector(PART + ' [data-act="ctLevel"]');
  await shot(p, 'phone-part');
  await p.click(PART + ' [data-act="ctLevel"]');
  await p.waitForSelector(PART + ' #ct-level');
  v = { v: await val(p, '#ct-level'), on: await at(p, PART + ' [data-act="ctLevelSave"]'), hint: await hint(p, PART), t: await K.text(p, PART + ' .k-sheet-body') };
  check('A7 a part with no level: the box is empty, and Save asks for a number', v.v === '' && v.on === false && v.hint === 'Type the number.' && /0 means not set\./.test(v.t), v);
  await p.type(PART + ' #ct-level', '2.5');
  await p.click(PART + ' [data-act="ctLevelSave"]');
  check('A7 what is not a whole number is said', await until(() => p.evaluate(() => { const e = document.querySelector('[data-ct-level-bad]'); return e && !e.hidden && e.textContent === 'Type a whole number, 0 or more.'; }), 2000));
  await shot(p, 'phone-level');
  await p.click(PART + ' .k-close');
  const ask7 = await until(() => dialog(p), 2000);
  check('A7 a number typed and not saved: the X asks', /Discard this\?/.test(ask7 || ''), ask7);
  if (ask7) await answer(p, 0);
  await p.clear(PART + ' #ct-level'); await p.type(PART + ' #ct-level', '7');
  await p.click(PART + ' [data-act="ctLevelSave"]');
  const saved = await until(async () => /Reorder level saved/.test(await K.toasts(p)), 4000);
  t = (await has(p, PART + ' .ct-stats', 'Reorder at 7 Change', 4000)) || await K.text(p, PART);
  check('A7 saved: said, and the sheet shows it', saved && /Reorder at 7 Change/.test(t), t);
  await K.sent(p);
  v = await until(async () => { const x = await s.rec('parts', 'p-belt'); return x.reorderLevel === 7 ? x : null; }, 15000);
  check('C14 the server has the level, the count is what it was, and no stock change stands unexplained', v && v.qty === 8 && v.levelAt > 0 && !(await strange()).length, v);
  await p.click(PART + ' .k-close');
  check('A7 nothing left to ask about: the X closes', await gone(p, PART) && !(await dialog(p)));

  /* ---- A8 */
  const cut = (sel) => p.evaluate((q) => Array.from(document.querySelectorAll(['.k-btn', '.k-btn span', '.k-seg-b', '.k-chip', '.k-field-l', '.k-row-sub'].map((x) => q + ' ' + x).join(','))).filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.className + ': ' + e.innerText), sel);
  await p.evaluate(() => { W.setLang('hi'); Session.redraw({ route: true }); return true; });
  await reads({ wait: 0, bill: Object.assign({}, BILL, { lines: [line('Clutch plate 1512', 12500, 'NOS', 1043505), line('Radiator hose pipe upper long 24 inch', 4, 'PCS', 250, { partNo: 'RAD-0024-UPPER' })].concat(BILL.lines.slice(3)) }) });
  await open(p);
  await photo(p);
  let bad = await cut(BILLS);
  await p.click(BILLS + ' [data-act="brRead"]');
  await p.waitForSelector(BILLS + ' [data-act="ctLineOpen"]', { timeout: 6000 });
  bad = bad.concat(await cut(BILLS));
  await shot(p, 'hi-read');
  await p.evaluate(() => { const b = document.querySelector('[data-sheet="stockIn"] .k-sheet-body'); b.scrollTop = b.scrollHeight; return true; });
  await shot(p, 'hi-read-end');
  await p.click(await K.row(p, BILLS, 'Radiator hose'));
  await p.waitForSelector(ITEM + ' [data-act="ctPickNew"]');
  await shot(p, 'hi-finder');
  bad = bad.concat(await cut(ITEM));
  await p.click(ITEM + ' [data-act="ctPickNew"]');
  await p.waitForSelector(ITEM + ' #ct-new-name');
  bad = bad.concat(await cut(ITEM));
  await shot(p, 'hi-new-part');
  await p.click(ITEM + ' [data-act="ctItemAdd"]');
  await gone(p, ITEM);
  await drop(p);
  await p.evaluate(() => { App.sheet('part', { id: 'p-belt' }); return true; });
  await p.waitForSelector(PART + ' [data-act="ctLevel"]');
  bad = bad.concat(await cut(PART));
  await shot(p, 'hi-part');
  await p.click(PART + ' [data-act="ctLevel"]');
  await p.waitForSelector(PART + ' #ct-level');
  bad = bad.concat(await cut(PART));
  await shot(p, 'hi-level');
  check('C17 Hindi, 360x740: no word of the bill, the item or the part is cut', !bad.length, bad);
  await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.close(); W.setLang('en'); Session.redraw({ route: true }); return true; });
  await gone(p, PART);

  /* ---- A9 */
  const d = desk;
  await reads({ bill: Object.assign({}, BILL, { supplier: 'Test Spares', gstin: '', billNo: 'TS-55', lines: [line('Wiper motor', 1, 'NOS', 2500, { amount: 2600 }), line('Fan belt', 2, 'NOS', 150)], subtotal: 2800, gst: 504, total: 3304 }), wait: 0.8 });
  await d.click('.dk-side [data-act="dkGo"][data-args="stock"]');
  await d.click('.dk-list [data-act="skIn"]');
  await d.waitForSelector(SLOT);
  await photo(d);
  await shot(d, 'desk-photo');
  await d.click(BILLS + ' [data-act="ctAddItem"]');
  await d.waitForSelector(ITEM);
  await d.click(ITEM + ' .k-close, ' + ITEM + ' [data-act="dkClose"], .dk-detail [data-act="dkBack"]').catch(() => {});
  await d.waitForSelector(BILLS + ' [data-act="brRead"]', { timeout: 5000 });
  check('A9 desk: the bill comes back from under the item with its photo', await d.$(BILLS + ' .ct-slot-img'));
  check('A9 desk: read', await read(d), await K.text(d, BILLS + ' #br-read'));
  t = (await K.text(d, BILLS)).replace(/\n/g, ' ');
  check('A9 desk: the supplier is chosen from the list, and what does not add up is said', /Supplier Test Spares/.test(t) && !/New supplier\. It/.test(t) && /Line 1: 1 × ₹2,500 is ₹2,500, but the bill says ₹2,600\./.test(t), t);
  await shot(d, 'desk-read');
  await d.click(await K.row(d, BILLS, 'Wiper motor'));
  await d.waitForSelector(ITEM + ' [data-act="ctPickNew"]');
  await shot(d, 'desk-finder');
  await d.click(ITEM + ' [data-act="ctPickNew"]');
  await d.waitForSelector(ITEM + ' #ct-new-name');
  await shot(d, 'desk-new-part');
  await d.click(ITEM + ' [data-act="ctItemAdd"]');
  t = await has(d, BILLS, 'New part Wiper motor × 1 · ₹2,500 each', 5000);
  v = await d.evaluate(() => { const b = document.querySelector('[data-sheet="stockIn"] .k-sheet-body').getBoundingClientRect(), r = document.querySelector('[data-sheet="stockIn"] [data-act="ctItemOpen"]').getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom; });
  check('A9 desk: the new part is on the bill in the pane, which stands where it was left, at its items', t && v, { seen: v, t: await K.text(d, '.dk-detail') });
  await shot(d, 'desk-checked');
  await d.click(BILLS + ' [data-act="ctSaveBill"]');
  const sup = await until(async () => (await rows('purchases')).filter((b) => b.billNo === 'TS-55')[0], 20000);
  await K.sent(d);
  const wiper = (await rows('parts')).filter((x) => x.name === 'Wiper motor');
  check('A9 desk: saved, and on the server', sup && sup.amount === 3304 && sup.vendorId === 'v-1' && wiper.length === 1 && wiper[0].qty === 1 && (await s.rec('parts', 'p-belt')).qty === 10 && !(await strange()).length, { sup, wiper, odd: await strange() });

  /* ---- A10 */
  await s.py(`c = S.db(); rev = S._base_rev(c); now = S.now_ms()
for i in range(2400): rev = S._upsert_record(c, "parts", "p-many-%d" % i, {"id": "p-many-%d" % i, "name": "Catalogue part %d" % i, "partNo": "CAT-%d" % i, "category": "Test", "qty": i % 40, "unit": "pc", "reorderLevel": 2, "unitCost": 100}, now, rev)
c.commit(); c.close()`);
  await p.evaluate(() => { Sync.kick(); return true; });
  await until(() => p.evaluate(() => S.cache.parts.length >= 2400), 40000);
  const lines = []; for (let i = 0; i < 40; i++) lines.push(i % 4 === 3 ? line('Something else ' + i, 1, 'NOS', 90) : line('Catalogue part ' + (i * 57), 2, 'NOS', 150, i % 2 ? { name: 'As written ' + i, partNo: 'cat-' + (i * 57) } : {}));
  const times = [];
  for (let i = 0; i < 5; i++) {
    await open(p);
    await photo(p, i % 2);
    times.push(await slowed(6, () => p.evaluate((a) => new Promise((res) => {
      const real = Sync.aiBill; let t0 = 0;
      Sync.aiBill = () => new Promise((ok) => setTimeout(() => { t0 = performance.now(); ok(a); }, 300));
      const look = () => { if (!document.querySelector('[data-sheet="stockIn"] .pa-arrive')) { requestAnimationFrame(look); return; }
        requestAnimationFrame(() => setTimeout(() => { Sync.aiBill = real; res({ ms: Math.round(performance.now() - t0), items: document.querySelectorAll('[data-sheet="stockIn"] [data-act="ctItemOpen"]').length, lines: document.querySelectorAll('[data-sheet="stockIn"] [data-act="ctLineOpen"]').length }); }, 0)); };
      document.querySelector('[data-sheet="stockIn"] [data-act="brRead"]').click();
      requestAnimationFrame(look);
    }), { ok: true, bill: Object.assign({}, BILL, { lines }), checks: [], model: 'm' })));
    await drop(p);
  }
  const best = Math.min.apply(null, times.map((x) => x.ms));
  check('B6 a read bill of 40 lines against 2,400 parts, applied and drawn, six times slower: ' + best + ' ms of 250 (all five: ' + times.map((x) => x.ms).join(', ') + ')', best <= 250 && times.every((x) => x.items === 30 && x.lines === 10), times);

  const wrong = K.threw(phone).concat(K.threw(desk));
  check('nothing went wrong on either page', !wrong.length, wrong);
});
