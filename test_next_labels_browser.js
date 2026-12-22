/* A row with a value in it, measured in a real Chrome: the label is read whole and the value gives way, at 360 x 640 and
 * on a desk 1366 wide, in both languages.
 *
 * Until 22 Dec 2026 the value of a row (next/kit.css .k-row-r) kept its whole width whatever it held, and the label had
 * what was left. At 360 px a mechanic who had chosen "Air Suspension Bellow (rear axle, LH) - BharatBenz 1624 AC
 * Sleeper" saw no "Part" at all, and the name ran out of its row at both ends; the store saw "Suppli".
 *   L1  the sheets where a long name is chosen, as a person fills them: Need a part, Stock arrived, Give a part, a
 *       bus's company
 *   L2  every kind of row the kit draws, one of each: the label has its own words or 96 px of them, nothing leaves the
 *       row, a value that fits is on one line and no wider than it is, and a long one is there to its last word
 *   L3  the desk's list, whose rows are all one height: the value is one line there, and cut; what fits is not, to the
 *       last sign, also one that hangs over the end of its word
 *
 * Run: node test_next_labels_browser.js        (exits non-zero on any failure)
 * Env: NEXTLABELS_PORT  port for the server (default 8793; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTLABELS_ROOT  the tree under test, by default this one
 *
 * No PIN is written here or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTLABELS_ROOT || __dirname);
const PORT = Number(process.env.NEXTLABELS_PORT || 8793);
const ORIGIN = 'http://127.0.0.1:' + PORT;

const PART = 'Air Suspension Bellow (rear axle, LH) - BharatBenz 1624 AC Sleeper';
const SUPPLIER = 'Shree Balaji Auto Spares and Hydraulics, Transport Nagar, Jaipur';
const COMPANY = 'Shree Balaji Tours and Travels Private Limited, Transport Nagar';
const RECORDS = [
  ['buses', { id: 'lab-b', regNo: 'XX00 LB 0001', model: 'Test', status: 'active', company: COMPANY }],
  ['parts', { id: 'lab-p', name: PART, qty: 12, unit: 'set', minStock: 2 }],
  ['vendors', { id: 'lab-v', name: SUPPLIER }],
  ['jobcards', { id: 'lab-j', busId: 'lab-b', problem: 'AC not cooling, the compressor makes a noise when the bus stands', priority: 'medium', type: 'general', status: 'open', assignees: [{ userId: 'u-m1', task: '' }], createdAt: Date.now() - 3600000, startAt: Date.now() - 1800000 }]
];

/* What a row looks like, in whole pixels: how wide the label's words are and how wide they are drawn, where the value
   ends and where the row does, and whether either has words that are not to be seen. */
const MEASURE = (sel) => Array.from(document.querySelectorAll(sel)).map((row) => {
  const t = row.querySelector('.k-row-title'), v = row.querySelector('.k-row-r'), r = row.getBoundingClientRect(), cs = getComputedStyle(row);
  const words = (e) => { const g = document.createRange(); g.selectNodeContents(e); const b = Array.from(g.getClientRects()).filter((q) => q.width > 0.5); return { w: Math.max(0, ...b.map((q) => q.width)), left: Math.min(...b.map((q) => q.left)), right: Math.max(...b.map((q) => q.right)), top: Math.min(...b.map((q) => q.top)), bottom: Math.max(...b.map((q) => q.bottom)), lines: new Set(b.map((q) => Math.round(q.top / 6))).size }; };
  /* how wide its words would be on one line, were there room for all of them */
  const own = (e) => { const c = e.cloneNode(true); c.style.cssText = 'position:absolute;visibility:hidden;display:block;width:max-content;min-width:0;max-width:none;white-space:nowrap'; row.appendChild(c); const w = c.getBoundingClientRect().width; c.remove(); return w; };
  const lv = words(v), vb = v.getBoundingClientRect(), tb = t.getBoundingClientRect(), n = (x) => Math.round(x * 10) / 10, in0 = r.left + parseFloat(cs.paddingLeft), in1 = r.right - parseFloat(cs.paddingRight);
  const inner = v.children.length === 1 ? v.firstElementChild : v, cut = [v, inner].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow === 'ellipsis' && getComputedStyle(e).overflowX === 'hidden');
  return { label: t.textContent, value: v.textContent, own: n(own(t)), room: n(tb.width), cutLabel: t.scrollWidth > t.clientWidth + 1 || t.scrollHeight > t.clientHeight + 1, vOwn: n(own(v)), vWide: n(vb.width), vLines: lv.lines, vCut: cut,
    leaves: vb.left < tb.right - 0.5 || vb.right - parseFloat(getComputedStyle(v).paddingRight) > in1 + 0.5 || tb.left < in0 - 0.5 || (!cut && (lv.left < vb.left - 1 || lv.right > vb.right + 1)) || lv.top < r.top - 0.5 || lv.bottom > r.bottom + 0.5, high: n(r.height), wide: n(r.width) };
});
/* What is wrong with a row a person filled in: '' when its label is whole and nothing leaves it. */
const wrong = (m) => (!m ? 'the row is not there' : m.cutLabel || m.room < Math.min(m.own, 96) - 0.6 ? '"' + m.label + '" is ' + m.own + ' px of words in ' + m.room + ' px' : m.leaves ? 'something leaves the row' : '');

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir, build: K.sha('aa') }).start();
  await s.py('c = S.db(); rev = S._base_rev(c)\nfor store, rec in json.loads(' + JSON.stringify(JSON.stringify(RECORDS)) + '): rev = S._upsert_record(c, store, rec["id"], rec, S.now_ms(), rev)\nc.commit(); c.close()');
  const open = async (uid, size) => { const p = await K.pageOn(await K.device(browser, ORIGIN, size)); await p.goto(ORIGIN + '/next/'); await K.signIn(p, uid); await K.synced(p); return p; };
  const say = (p, lang) => p.evaluate((l) => { while (Kit.sheet.top()) Kit.sheet.close(); W.setLang(l); Session.redraw({ route: true }); return document.documentElement.lang; }, lang);
  const sheet = async (p, name, args) => { await p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args }); await p.waitForSelector('[data-sheet="' + name + '"]', { timeout: 8000 }); };
  const top = (p) => p.evaluate(() => Array.from(document.querySelectorAll('[data-sheet]')).pop().getAttribute('data-sheet'));
  /* the row pressed, the long name chosen from what opens (a list in the sheet's own place, or a sheet over it) */
  const choose = async (p, name, row, pick) => { await p.click('[data-sheet="' + name + '"] ' + row); await p.click('[data-sheet] ' + pick); await p.waitForSelector('[data-sheet="' + name + '"] ' + row, { timeout: 8000 }); await K.until(async () => (await top(p)) === name, 5000); await K.sleep(350); };
  const rowOf = async (p, name, row) => (await p.evaluate(MEASURE, '[data-sheet="' + name + '"] ' + row))[0];
  const pages = [];

  /* ---- L1 the sheets where a long name is chosen */
  for (const [where, size] of [['at 360', K.PHONE], ['at the desk', K.DESK]]) {
    const mech = await open('u-m1', size), store = await open('u-store', size), owner = await open('u-owner', size);
    pages.push(mech, store, owner);
    for (const lang of ['en', 'hi']) {
      const at = where + ', ' + lang + ': ', told = async (what, p, name, row, holds) => { const m = await rowOf(p, name, row), w = wrong(m); check('L1 ' + at + what, !w && m.value.indexOf(holds) >= 0, w ? { w, m } : m); };
      await say(mech, lang); await sheet(mech, 'needPart', { id: 'lab-j' }); await choose(mech, 'needPart', '[data-act="npPart"]', '[data-act="ipPick"][data-args="lab-p"]');
      await told('Need a part says "Part", and the part chosen', mech, 'needPart', '[data-act="npPart"]', PART);
      await say(store, lang); await sheet(store, 'stockIn'); await choose(store, 'stockIn', '[data-act="ctPickSupplier"]', '[data-act="ctPickIt"][data-args="lab-v"]');
      await told('Stock arrived says "Supplier", and who', store, 'stockIn', '[data-act="ctPickSupplier"]', SUPPLIER);
      await say(store, lang); await sheet(store, 'issue');
      await choose(store, 'issue', '[data-act="ctPickCard"]', '[data-act="ctPickIt"][data-args="lab-j"]'); await choose(store, 'issue', '[data-act="ctPickPart"]', '[data-act="ctPickIt"][data-args="lab-p"]');
      await told('Give a part says "Job card", and which', store, 'issue', '[data-act="ctPickCard"]', 'XX00 LB 0001');
      await told('Give a part says "Part", and which', store, 'issue', '[data-act="ctPickPart"]', PART);
      await say(owner, lang); await sheet(owner, 'bus', { id: 'lab-b' }); await owner.waitForSelector('[data-sheet="bus"] [data-control="bus-company"]', { timeout: 8000 });
      await told('a bus says "Company", and whose it is', owner, 'bus', '[data-control="bus-company"]', COMPANY);
    }
  }

  /* ---- L2 every kind of row the kit draws */
  const LABELS = ['Part', 'Which supplier', 'A label of many words that does not fit on one line of its row'];
  const VALUES = { short: '12', money: '\u20b91,20,000', time: '11 Dec at 09:38', long: PART + ', ' + SUPPLIER, unbroken: 'RJ14PA4161'.repeat(8) };
  const [, , phone, , , desk] = pages;
  const drawn = (p, into) => p.evaluate((a) => {
    const rows = [];
    a.LABELS.forEach((title) => Object.keys(a.VALUES).forEach((k) => [{}, { chevron: true, act: 'x' }, { icon: { name: 'wrench', tone: 'grey' }, chevron: true, act: 'x', sub: 'A line under the label that is much too long to be read whole on a phone' }]
      .forEach((o) => rows.push(Kit.row(Object.assign({ title, right: a.VALUES[k] }, o))))));
    const g = document.createElement('div'); g.id = 't-rows'; g.className = 'k-group'; g.innerHTML = rows.join('');
    const old = document.getElementById('t-rows'); if (old) old.remove();
    const all = document.querySelectorAll(a.into), at = all[all.length - 1]; at.insertBefore(g, at.firstChild);
    return rows.length;
  }, { into, LABELS, VALUES });
  for (const [where, p] of [['at 360', phone], ['at the desk', desk]]) for (const lang of ['en', 'hi']) {
    await say(p, lang); await sheet(p, 'bus', { id: 'lab-b' }); await K.sleep(350);
    const n = await drawn(p, '[data-sheet="bus"] .k-sheet-body, [data-sheet="bus"] .dk-d-body'), ms = await p.evaluate(MEASURE, '#t-rows .k-row');
    const bad = ms.filter((m) => m.leaves || m.room < Math.min(m.own, 96) - 0.6 || (m.own <= 96 && m.cutLabel));
    check('L2 ' + where + ', ' + lang + ': in each of ' + n + ' rows the label has its words, or 96 px of them, and nothing leaves the row', n === 45 && ms.length === n && !bad.length, bad.slice(0, 3));
    /* a value that fits beside the label is where it was before: one line, its own width, against the edge */
    const fits = ms.filter((m) => m.vOwn + 96 + 100 < m.wide), moved = fits.filter((m) => m.vLines !== 1 || Math.abs(m.vWide - m.vOwn) > 1);
    check('L2 ' + where + ', ' + lang + ': a value that fits is on one line, as wide as it is', fits.length >= 18 && !moved.length, { fits: fits.length, moved: moved.slice(0, 3) });
    const lost = ms.filter((m) => m.vCut); check('L2 ' + where + ', ' + lang + ': a long value is there to its last word', !lost.length, lost.slice(0, 2));
  }

  /* ---- L3 the desk's list: one height, so one line */
  for (const lang of ['en', 'hi']) {
    await say(desk, lang); await desk.click('.dk-item[data-args="buses"]'); await desk.waitForSelector('.dk-list [data-act="n4Bus"]', { timeout: 8000 });
    await drawn(desk, '.dk-list-body');
    const ms = await desk.evaluate(MEASURE, '#t-rows .k-row'), bad = ms.filter((m) => m.leaves || m.vLines !== 1 || m.room < Math.min(m.own, 96) - 0.6 || m.high !== (lang === 'hi' ? 72 : 62));
    check('L3 ' + lang + ': in the list of the desk the value is one line, cut where it must be, and the label has its room', ms.length === 45 && ms.some((m) => m.vCut) && !bad.length, bad.slice(0, 3));
    /* the same row twice, as it is and with nothing cut off, is the same picture. It stands over the page, where no redraw reaches it. */
    const at = await desk.evaluate(() => {
      const old = document.getElementById('t-twice'); if (old) old.remove();
      const host = document.createElement('div'), row = Kit.row({ title: 'V', right: '0 pc \u092c\u091a\u0947, 20 \u092a\u0930 \u092e\u0901\u0917\u093e\u090f\u0901' });
      host.id = 't-twice'; host.className = 'dk-list'; host.style.cssText = 'position:fixed;left:0;top:0;width:420px;height:200px;z-index:9999;background:#fff'; host.innerHTML = row + row;
      document.body.appendChild(host);
      host.querySelectorAll('.k-row-r')[1].style.overflow = 'visible';
      return Array.from(host.querySelectorAll('.k-row')).map((r) => { r.style.border = '0'; const q = r.getBoundingClientRect(); return { x: q.left, y: q.top, width: q.width, height: q.height }; });
    });
    const asIs = await desk.screenshot({ clip: at[0] }), whole = await desk.screenshot({ clip: at[1] });
    check('L3 ' + lang + ': a value that fits is there to its last sign', at[0].width > 300 && at[1].y > at[0].y && asIs.length > 500 && asIs.equals(whole), { at, bytes: [asIs.length, whole.length] });
  }

  const threw = pages.reduce((a, p) => a.concat(K.threw(p)), []);
  check('nothing went wrong on any page', !threw.length, threw.slice(0, 4));
});
