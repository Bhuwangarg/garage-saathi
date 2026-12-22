/* Saathi Next: the items on a bill being written in "Stock arrived" (next/screens/counter.js, the stockIn and ctItem
 * sheets), in a real Chrome against the real server.
 *
 * The gaps sweep, A9. A storekeeper who tapped an item on the bill to put its quantity right lost the item: the tap took
 * it off the bill at once, with no question and no undo, and the line had to be found and typed again. A tap on an item
 * now opens it to be changed, with Remove inside it.
 *
 *   S1  the store, phone 360x640, from the Counter: an item added and tapped opens with its part, its quantity and its
 *       price, under "Item"; the quantity changed and Done, the bill shows the change and still one line for
 *       it; a second item added, tapped and removed; the bill saved, and the server holds the lines as they were left
 *       (the changed quantity, not the first one, and nothing of the removed item, in the bill or on the shelf).
 *   S2  the supervisor, office PC 1366x768, Fleet's Stock > Stock arrived, in the desk's detail pane: the same tap, a
 *       changed price, and Remove.
 *   S3  the store, phone: a file that is no picture is said under the photo (small rules R6f), the file box is emptied,
 *       an earlier picture and what was typed stay, and the next good picture takes the line away.
 *
 * Run: node test_next_stockin.js
 * Env: NEXTSTOCKIN_PORT  the server's port (8978 unless said; scripts/run-tests.py hands it one of its own; never 8766
 *                        or 8800-8919). The fixture's old-style photo addresses carry it, so it is fixed before the
 *                        server starts.
 *      CHROME_BIN        the Chrome to drive (next_cdp.js finds one otherwise)
 *      NEXTSTOCKIN_ONLY  a pattern: only the checks whose name it matches run
 * The records are v2_real_records.js's (everything invented). The server is sync_server.py from this tree on a throwaway
 * database (v2_browser_kit.js); every login gets a random PIN there, read when it is typed and never printed.
 *
 * Each claim was broken once, alone, and watched go red; the commit that brought it says how. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.NEXTSTOCKIN_PORT = process.env.NEXTSTOCKIN_PORT || '8978';
const RR = require('./v2_real_records.js');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const K = kit({ prefix: 'NEXTSTOCKIN', tag: 'stockin', root: __dirname, pinUsers: ['u-store', 'u-sup'], fixture: RR.FIXTURE, after: RR.AFTER });
const ORIGIN = 'http://127.0.0.1:' + process.env.NEXTSTOCKIN_PORT;
const PHONE = { width: 360, height: 640 }, DESK = { width: 1366, height: 768 };
/* two of the fixture's parts, with the stock it gives them (v2_real_records.js PARTS) */
const PAD = { id: RR.R.parts.pad, name: 'Test Brake Pad', find: 'brake', qty: 20 };
const OIL = { id: RR.R.parts.oil, name: 'Test Engine Oil 5L', find: 'engine oil', qty: 12 };

function must(cond, why) { if (!cond) throw new Error(why); }
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
function check(name, who, vp, fn) { CHECKS.push({ name, who, vp, fn }); }

/* ---------- a signed-in tab ---------- */
async function fresh(uid, vp) {
  const ctx = await browser.newContext({ viewport: vp });
  /* v2/sync.js talks to 8766 on a local host unless told otherwise (test_next_browser.js does the same) */
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, ORIGIN);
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
  try { await p.waitForFunction(fn, arg, { timeout: ms || 5000 }); } catch (e) { throw new Error(typeof why === 'function' ? await why() : why); }
}
function noErrors(t) { must(!t.errors.length, 'page errors: ' + t.errors.join(' | ')); }

/* Where a sheet is drawn, and how to wait for it to be the one in front: on the phone the top sheet of the kit's stack,
   on the desk the detail pane's one entry. */
function phone(p) {
  const sheets = () => p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet')).map((e) => e.getAttribute('data-sheet')));
  return {
    at: (name) => '.k-sheet[data-sheet="' + name + '"]',
    top: (name) => waitFor(p, (n) => { const s = document.querySelectorAll('.k-sheet'); return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n; }, name, 8000,
      async () => 'waited for the sheet "' + name + '" on top; the sheets are ' + json(await sheets().catch(() => 'unreadable')))
  };
}
function desk(p) {
  return {
    at: (name) => '.dk-detail .dk-d[data-sheet="' + name + '"]',
    top: (name) => waitFor(p, (n) => { const d = document.querySelector('.dk-detail .dk-d'); return !!d && d.getAttribute('data-sheet') === n; }, name, 8000,
      async () => 'waited for "' + name + '" in the desk\'s detail pane; it holds ' +
        json(await p.evaluate(() => { const d = document.querySelector('.dk-detail .dk-d'); return d ? d.getAttribute('data-sheet') : null; })))
  };
}

/* The bill's lines for a part, as the person sees them: each row's sub (the quantity and the price) and its figure on the right. */
function linesOf(p, scope, name) {
  return p.evaluate((a) => Array.from(document.querySelectorAll(a.s + ' .k-row')).filter((r) => {
    const t = r.querySelector('.k-row-title'); return !!t && t.textContent === a.n;
  }).map((r) => ({ sub: (r.querySelector('.k-row-sub') || {}).textContent || '', right: (r.querySelector('.k-row-r') || {}).textContent || '' })), { s: scope, n: name });
}
/* A tap on the line for a part, wherever on the line the person's finger lands (its title is in the middle of it). */
async function tapLine(p, scope, name) {
  const found = await p.evaluate((a) => {
    Array.prototype.forEach.call(document.querySelectorAll('[data-t-line]'), (e) => e.removeAttribute('data-t-line'));
    const r = Array.from(document.querySelectorAll(a.s + ' .k-row')).filter((x) => { const t = x.querySelector('.k-row-title'); return !!t && t.textContent === a.n; })[0];
    if (!r) return false;
    r.setAttribute('data-t-line', '1');
    return true;
  }, { s: scope, n: name });
  must(found, 'no line for ' + name + ' on the bill');
  await p.click(scope + ' [data-t-line]');
}
/* What the item sheet shows: its title, the part chosen, the two boxes, and whether it offers Remove. */
function itemForm(p, scope) {
  return p.evaluate((s) => {
    const x = document.querySelector(s);
    if (!x) return null;
    const val = (q) => { const e = x.querySelector(q); return e ? e.value : null; };
    const txt = (q) => { const e = x.querySelector(q); return e ? e.textContent : null; };
    return { title: txt('.k-sheet-title'), part: txt('[data-act="ctPickPart"] .ct-val'), qty: val('#ct-item-qty'), rate: val('#ct-item-rate'),
      remove: !!x.querySelector('[data-act="ctItemRemove"]') };
  }, scope);
}
/* "Add an item" on the bill, a part found by name, how many and the price, then Add. */
async function addItem(p, v, part, qty, rate) {
  await p.click(v.at('stockIn') + ' [data-act="ctAddItem"]');
  await v.top('ctItem');
  const s = v.at('ctItem');
  await p.click(s + ' [data-act="ctPickPart"]');
  await p.type(s + ' #ct-pick-q', part.find);
  await p.click(s + ' [data-act="ctPickIt"][data-args="' + part.id + '"]');
  await p.type(s + ' #ct-item-qty', String(qty));
  await p.type(s + ' #ct-item-rate', String(rate));
  await p.click(s + ' [data-act="ctItemAdd"]');
  await v.top('stockIn');
}
/* The tap on a line, and the sheet it opens: anything else (the line gone, nothing opened) is said as what it is. */
async function openLine(p, v, part) {
  await tapLine(p, v.at('stockIn'), part.name);
  try { await v.top('ctItem'); } catch (e) {
    const left = await linesOf(p, v.at('stockIn'), part.name);
    throw new Error('tapping the line for ' + part.name + ' did not open it' + (left.length ? '' : ', and took it off the bill') + '. ' + e.message);
  }
  return v.at('ctItem');
}
async function doneFrom(p, scope) {
  await waitFor(p, (s) => { const b = document.querySelector(s + ' [data-act="ctItemAdd"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, scope, 4000,
    async () => 'the item sheet\'s button is grey: ' + await p.evaluate((s) => { const a = document.querySelector(s + ' .k-sheet-act'); return a ? a.textContent : 'no action bar'; }, scope));
  await p.click(scope + ' [data-act="ctItemAdd"]');
}

/* ================================================================= S1: the store, on the phone, through to a saved bill */

check('S1, store, phone 360x640: a line tapped opens to be changed; the change is the line the bill keeps, and Remove takes a line off', 'u-store', PHONE, async (t) => {
  const p = t.p, v = phone(p), supplier = 'Test Supplier A9';
  await p.click('#screen [data-act="ctStockIn"]');
  await v.top('stockIn');
  await addItem(p, v, PAD, 4, 450);
  must(json(await linesOf(p, v.at('stockIn'), PAD.name)) === json([{ sub: '× 4 · ₹450 each', right: '₹1,800' }]), 'the line as added: ' + json(await linesOf(p, v.at('stockIn'), PAD.name)));

  /* the tap opens the line, as it is */
  let s = await openLine(p, v, PAD);
  const shown = await itemForm(p, s);
  must(json(shown) === json({ title: 'Item', part: PAD.name, qty: '4', rate: '450', remove: true }), 'the line opened as ' + json(shown));
  await p.clear(s + ' #ct-item-qty');
  await p.type(s + ' #ct-item-qty', '6');
  await doneFrom(p, s);
  await v.top('stockIn');
  const changed = await linesOf(p, v.at('stockIn'), PAD.name);
  must(json(changed) === json([{ sub: '× 6 · ₹450 each', right: '₹2,700' }]), 'after the change the bill shows ' + json(changed) + ' (one line, 6 at 450)');

  /* a second line, tapped and removed */
  await addItem(p, v, OIL, 2, 1800);
  s = await openLine(p, v, OIL);
  await p.click(s + ' [data-act="ctItemRemove"]');
  await v.top('stockIn');
  must(json(await linesOf(p, v.at('stockIn'), OIL.name)) === '[]', 'Remove left the line: ' + json(await linesOf(p, v.at('stockIn'), OIL.name)));
  must(json(await linesOf(p, v.at('stockIn'), PAD.name)) === json([{ sub: '× 6 · ₹450 each', right: '₹2,700' }]), 'Remove took the wrong line: ' + json(await linesOf(p, v.at('stockIn'), PAD.name)));

  /* the bill's photograph, as the file box hands one over (a picture drawn here; the camera is not what is checked),
     a new supplier, and Save */
  await p.evaluate((sel) => new Promise((res) => {
    const c = document.createElement('canvas'); c.width = 40; c.height = 30;
    const g = c.getContext('2d'); g.fillStyle = '#888'; g.fillRect(0, 0, 40, 30);
    c.toBlob((b) => {
      const dt = new DataTransfer(); dt.items.add(new File([b], 'bill.png', { type: 'image/png' }));
      const box = document.querySelector(sel); box.files = dt.files; box.dispatchEvent(new Event('change', { bubbles: true })); res(true);
    }, 'image/png');
  }), v.at('stockIn') + ' #ct-bill-photo');
  await p.waitForSelector(v.at('stockIn') + ' .ct-slot-img', { timeout: 8000 });
  await p.type(v.at('stockIn') + ' #ct-new-supplier', supplier);
  await waitFor(p, (sc) => { const b = document.querySelector(sc + ' [data-act="ctSaveBill"]'); return !!b && b.getAttribute('aria-disabled') !== 'true'; }, v.at('stockIn'), 4000, 'Save the bill stays grey');
  await p.click(v.at('stockIn') + ' [data-act="ctSaveBill"]');
  const bill = await K.srvWait('the bill from ' + supplier, () => K.srvRows('purchases').filter((x) => x.supplier === supplier)[0], 30000);
  must(json(bill.lines) === json([{ partId: PAD.id, qty: 6, cost: 450 }]) && bill.amount === 2700,
    'the server holds the bill as ' + json({ lines: bill.lines, amount: bill.amount }) + '; it was left as 6 of ' + PAD.name + ' at 450');
  const shelf = await K.srvWait('the shelf moved by the bill', () => { const x = K.srvRec('parts', PAD.id); return x && x.qty !== PAD.qty ? x : null; }, 30000);
  must(shelf.qty === PAD.qty + 6, PAD.name + ' on the shelf: ' + shelf.qty + ', not ' + (PAD.qty + 6));
  must(K.srvRec('parts', OIL.id).qty === OIL.qty, 'the removed line still reached the shelf: ' + OIL.name + ' at ' + K.srvRec('parts', OIL.id).qty);
  must(!K.srvRows('ledger').some((l) => l.partId === OIL.id && l.type === 'in' && /Test Supplier A9/.test(String(l.reason))), 'the removed line is in the book');
  noErrors(t);
});

/* ================================================================= S3: a file that is no picture */

/* A file handed to the bill's box as the camera or the gallery hands one over: a picture drawn here, or bytes that are none. */
function chooseFile(p, sel, good) {
  return p.evaluate((a) => new Promise((res) => {
    const give = (file) => {
      const dt = new DataTransfer(); dt.items.add(file);
      const box = document.querySelector(a.sel); box.files = dt.files; box.dispatchEvent(new Event('change', { bubbles: true })); res(true);
    };
    if (!a.good) { give(new File(['this is no picture'], 'bill.jpg', { type: 'image/jpeg' })); return; }
    const c = document.createElement('canvas'); c.width = 40; c.height = 30;
    c.getContext('2d').fillRect(0, 0, 20, 20);
    c.toBlob((b) => give(new File([b], 'bill.png', { type: 'image/png' })), 'image/png');
  }), { sel, good });
}

check('S3, store, phone 360x640: a file that is no picture is said under the photo and can be chosen again; what was typed and the picture before it stay', 'u-store', PHONE, async (t) => {
  const p = t.p, v = phone(p), at = v.at('stockIn'), box = at + ' #ct-bill-photo';
  const said = () => p.evaluate((s) => { const e = document.querySelector(s + ' .sh-err[role="alert"]'); return e ? e.textContent : ''; }, at);
  const state = () => p.evaluate((s) => ({ photo: (document.querySelector(s + ' .ct-slot-img') || {}).src || '', files: document.querySelector(s + ' #ct-bill-photo').files.length,
    typed: document.querySelector(s + ' #ct-new-supplier').value }), at);
  const WORDS = 'This picture could not be opened. Take it again.';
  await p.click('#screen [data-act="ctStockIn"]');
  await v.top('stockIn');
  await p.type(at + ' #ct-new-supplier', 'Test Supplier R6f');
  await chooseFile(p, box, false);
  await waitFor(p, (s) => !!document.querySelector(s + ' .sh-err[role="alert"]'), at, 4000, 'a file that is no picture: nothing is said');
  let now = await state();
  must(await said() === WORDS && now.photo === '' && now.files === 0 && now.typed === 'Test Supplier R6f', 'after a bad file: ' + json(now) + ' and ' + json(await said()));

  await chooseFile(p, box, true);
  await p.waitForSelector(at + ' .ct-slot-img', { timeout: 8000 });
  must(await said() === '', 'a good picture left the line: ' + await said());
  const good = (await state()).photo;

  await chooseFile(p, box, false);
  await waitFor(p, (s) => !!document.querySelector(s + ' .sh-err[role="alert"]'), at, 4000, 'the second bad file: nothing is said');
  now = await state();
  must(now.photo === good && now.files === 0 && now.typed === 'Test Supplier R6f', 'a bad file after a good one: the picture before it or the typing went: ' + json({ kept: now.photo === good, files: now.files, typed: now.typed }));
  noErrors(t);
});

/* ================================================================= S2: the supervisor, on the desk */

check('S2, supervisor, desk 1366x768: in the detail pane a line tapped opens to be changed, a new price is kept, and Remove takes it off', 'u-sup', DESK, async (t) => {
  const p = t.p, v = desk(p);
  must(await p.evaluate(() => !!document.querySelector('.dk')), 'the supervisor at 1366x768 is not on the desk');
  await p.click('.dk-side [data-act="dkGo"][data-args="stock"]');
  await p.click('.dk-list [data-act="skIn"]');
  await v.top('stockIn');
  await addItem(p, v, PAD, 4, 450);
  let s = await openLine(p, v, PAD);
  const shown = await itemForm(p, s);
  must(json(shown) === json({ title: 'Item', part: PAD.name, qty: '4', rate: '450', remove: true }), 'the line opened as ' + json(shown));
  await p.clear(s + ' #ct-item-rate');
  await p.type(s + ' #ct-item-rate', '500');
  await doneFrom(p, s);
  await v.top('stockIn');
  const changed = await linesOf(p, v.at('stockIn'), PAD.name);
  must(json(changed) === json([{ sub: '× 4 · ₹500 each', right: '₹2,000' }]), 'after the change the bill shows ' + json(changed) + ' (one line, 4 at 500)');
  s = await openLine(p, v, PAD);
  must((await itemForm(p, s)).rate === '500', 'the line opened again without its new price: ' + json(await itemForm(p, s)));
  await p.click(s + ' [data-act="ctItemRemove"]');
  await v.top('stockIn');
  must(json(await linesOf(p, v.at('stockIn'), PAD.name)) === '[]', 'Remove left the line: ' + json(await linesOf(p, v.at('stockIn'), PAD.name)));
  must(await p.evaluate((sc) => !!document.querySelector(sc + ' [data-act="ctAddItem"]'), v.at('stockIn')), '"Add an item" is gone from the bill');
  noErrors(t);
});

/* ================================================================= the run */

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTSTOCKIN_ONLY || new RegExp(process.env.NEXTSTOCKIN_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who, c.vp);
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
