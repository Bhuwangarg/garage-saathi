/* Tests for slice S10 of saathi-next-owner-yes: next/sheets/setup.js, importxl.js, adoption.js and the usage counter in
 * next/app.js. Run: node test_next_s10.js   (needs no browser; exits non-zero on any failure)
 *
 * What it holds (saathi-next-owner-yes-ui.md 6.1 - 6.5):
 *   1. THE COUNTER NEVER WRITES A TYPED VALUE. The marker ZQX-7731 is typed and tapped into three sheets, one is saved, and
 *      the `usage` row must not contain it; every key carries the `n:` prefix; a key that is not a registered code name
 *      is dropped; a flush adds to the row already there instead of replacing it.
 *   2. Import reads a real .xlsx (built here: stored and deflated entries, a data descriptor, a longer local extra field,
 *      shared strings with rich text, inline strings, float noise, skipped cells), Excel 2003 XML and CSV, and refuses
 *      the rest with the right reason: .xls, encrypted, ZIP64, garbage, a corrupt stream, unknown headers, no rows, 5,001
 *      rows, over 15 MB.
 *   3. Import never writes in the preview, matches deleted rows too (so a re-import cannot resurrect a deleted part),
 *      gives id-less rows the same id on a second run, never touches an existing part, fills a bus only where blank, and
 *      ignores the roster's driver and conductor columns.
 *   4. Writes are 100 per bulkPut, the store is reloaded once (ctx.write is absent from the test's ctx, so using it throws),
 *      a stop halts after the batch in flight, and a rejected batch is counted refused.
 *   5. Garage setup: the refusals in v2's order, HH:MM made from 630, only drawn fields changed, a fix worse than 100 m not
 *      taken, a redacted copy drawn with no input and no Save, and no "Start fresh" anywhere.
 *   6. Who opened what counts only `n:` keys, puts Money first, shows never-signed-in by v2's rule, aggregates once per
 *      signature, and EVERY sheet in the registry has an adPl_ label in both languages (the names the other slices
 *      registered are labelled here too; see the report).
 *   7. Every word has English and Hindi, nothing has an emoji, and the controls the sheets declare are the ones caps sees.
 *   8. While the first copy of the records is arriving, Garage setup draws no form of blanks over a row that has not come,
 *      and Who opened what says of nobody that they never signed in.
 *
 * The node run has no DOMParser. A small XML reader below stands in for it; it implements only what importxl.js asks of the
 * DOM (getElementsByTagName, getAttribute, textContent, nodeName, parentNode), so what is proved here is the zip reader,
 * the cell model and the mapping, and NOT Chrome's own parser. That part is for the browser. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e).split('\n').slice(0, 6).join('\n        ')); fails++; }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------------------------------------- the environment */

global.W = require(path.join(NEXT, 'words.js'));
const realRegister = global.W.register;
const MINE = {};          // word id -> words, for the ids the three sheets register
let collecting = false;
global.W.register = function (o) { if (collecting) Object.keys(o).forEach((k) => { MINE[k] = o[k]; }); return realRegister.call(global.W, o); };
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
[['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'],
 ['CrewRv', 'crewrv'], ['Caps', 'caps']].forEach((p) => { global[p[0]] = require(path.join(ROOT, 'v2', p[1] + '.js')); });
global.S = { user: null, route: null, stack: [], cache: {} };
global.App = require(path.join(NEXT, 'app.js'));            // the real frame: it holds the counter and the registry

/* a tiny XML reader standing in for DOMParser (see the header) */
class XNode {
  constructor(name, attrs) { this.nodeName = name; this.attrs = attrs || {}; this.children = []; this.parentNode = null; this.text = null; }
  getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; }
  get textContent() { return this.text !== null ? this.text : this.children.map((c) => c.textContent).join(''); }
  getElementsByTagName(n) {
    const out = [];
    (function walk(x) { x.children.forEach((c) => { if (c.text === null) { if (c.nodeName === n) out.push(c); walk(c); } }); })(this);
    return out;
  }
}
function decodeEnt(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e];
  });
}
class FakeDOMParser {
  parseFromString(text) {
    const doc = new XNode('#document');
    const bad = () => { const d = new XNode('#document'); d.children.push(new XNode('parsererror')); return d; };
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m, cur = doc, last = 0;
    while ((m = re.exec(text))) {
      if (m.index !== last) return bad();
      last = re.lastIndex;
      if (m[1] !== undefined) { const t = new XNode('#text'); t.text = m[1]; t.parentNode = cur; cur.children.push(t); }
      else if (m[2] !== undefined) { if (cur.nodeName !== m[2]) return bad(); cur = cur.parentNode; }
      else if (m[3] !== undefined) {
        const attrs = {}; String(m[4]).replace(/([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g, (x, k, v, a, b) => { attrs[k] = decodeEnt(a !== undefined ? a : b); return ''; });
        const n = new XNode(m[3], attrs); n.parentNode = cur; cur.children.push(n);
        if (!m[5]) cur = n;
      } else if (m[6] !== undefined) { if (cur === doc) { if (/\S/.test(m[6])) return bad(); } else { const t = new XNode('#text'); t.text = decodeEnt(m[6]); t.parentNode = cur; cur.children.push(t); } }
    }
    if (last !== text.length || cur !== doc || !doc.children.length) return bad();
    return doc;
  }
}
global.DOMParser = FakeDOMParser;

const first = require('./next_first_copy.js');
collecting = true;
const SETUP = require(path.join(NEXT, 'sheets', 'setup.js'));
const IMP = require(path.join(NEXT, 'sheets', 'importxl.js'));
const ADO = require(path.join(NEXT, 'sheets', 'adoption.js'));
collecting = false;

/* the rest of the app, loaded as test_next_caps.js loads it, so the registry is the whole one. A file another slice has
   not finished (it throws on load) is named in the output and does not stop this slice's checks. */
const NOT_LOADED = [];
['today', 'inbox', 'money', 'fleet', 'yard', 'jobcard', 'tonight', 'mywork', 'counter', 'me', 'profile'].forEach((s) => {
  try { require(path.join(NEXT, 'screens', s + '.js')); } catch (e) { NOT_LOADED.push('screens/' + s + ' (' + e.message + ')'); }
});
fs.readdirSync(path.join(NEXT, 'sheets')).filter((f) => /\.js$/.test(f)).sort().forEach((f) => {
  try { require(path.join(NEXT, 'sheets', f)); } catch (e) { NOT_LOADED.push('sheets/' + f + ' (' + e.message + ')'); }
});
if (NOT_LOADED.length) console.log('  note: did not load: ' + NOT_LOADED.join('; '));

/* ------------------------------------------------------------------------------------------- an .xlsx, built by hand */

function crc32(buf) {
  let c, crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 0xFF; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
/* entries: { name, data: Buffer|string, method: 0|8, bit3?, localExtra?: Buffer, flags?: number } -> Buffer */
function makeZip(entries, opts) {
  opts = opts || {};
  const parts = [], central = [];
  let off = 0;
  entries.forEach((e) => {
    const raw = Buffer.from(e.data), body = e.method === 0 ? raw : zlib.deflateRawSync(raw);
    const name = Buffer.from(e.name), extra = e.localExtra || Buffer.alloc(0), crc = crc32(raw);
    const flags = (e.flags || 0) | (e.bit3 ? 8 : 0);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(flags, 6); lh.writeUInt16LE(e.method, 8);
    lh.writeUInt32LE(e.bit3 ? 0 : crc, 14); lh.writeUInt32LE(e.bit3 ? 0 : body.length, 18); lh.writeUInt32LE(e.bit3 ? 0 : raw.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(extra.length, 28);
    parts.push(lh, name, extra, body);
    let dd = Buffer.alloc(0);
    if (e.bit3) { dd = Buffer.alloc(16); dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(body.length, 8); dd.writeUInt32LE(raw.length, 12); parts.push(dd); }
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(flags, 8); ch.writeUInt16LE(e.method, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + extra.length + body.length + dd.length;
  });
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(opts.count !== undefined ? opts.count : entries.length, 8); end.writeUInt16LE(opts.count !== undefined ? opts.count : entries.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(parts.concat([cd, end]));
}
const xe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function colName(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
/* rows -> { sheet, shared } xml. A string is a shared string (rich text for any that contains "~"), a number is a number cell, null is a missing cell */
function sheetXml(rows, opts) {
  opts = opts || {};
  const shared = [];
  const sidx = (s) => { let i = shared.indexOf(s); if (i < 0) { shared.push(s); i = shared.length - 1; } return i; };
  const body = rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, ci) => {
    if (v === null || v === undefined) return '';
    const ref = colName(ci) + (ri + 1);
    if (typeof v === 'number') return '<c r="' + ref + '"><v>' + v + '</v></c>';
    if (v && v.inline) return '<c r="' + ref + '" t="inlineStr"><is><t>' + xe(v.inline) + '</t></is></c>';
    return '<c r="' + ref + '" t="s"><v>' + sidx(v) + '</v></c>';
  }).join('') + '</row>').join('');
  const sharedXml = '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="x" count="' + shared.length + '" uniqueCount="' + shared.length + '">' +
    shared.map((s) => s.indexOf('~') >= 0 ? '<si><r><t>' + xe(s.split('~')[0]) + '</t></r><r><rPr><b/></rPr><t>' + xe(s.split('~')[1]) + '</t></r></si>' : '<si><t xml:space="preserve">' + xe(s) + '</t></si>').join('') + '</sst>';
  return { sheet: '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="x"><sheetData>' + body + '</sheetData></worksheet>', shared: sharedXml };
}
function makeXlsx(rows, o) {
  o = o || {};
  const x = sheetXml(rows);
  const entries = [
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="t"/>', method: 8 },
    { name: 'xl/workbook.xml', data: '<?xml version="1.0"?><workbook xmlns="x" xmlns:r="r"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId7"/></sheets></workbook>', method: 8, bit3: !!o.bit3 },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0"?><Relationships xmlns="r"><Relationship Id="rId3" Type="t" Target="styles.xml"/><Relationship Id="rId7" Type="t" Target="worksheets/data.xml"/></Relationships>', method: 0 },
    { name: 'xl/sharedStrings.xml', data: x.shared, method: 8, localExtra: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) },
    { name: 'xl/worksheets/data.xml', data: x.sheet, method: 8, bit3: !!o.bit3 }
  ];
  return makeZip(entries);
}
const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

const PARTS_HEAD = ['ID', 'Parts Name', 'Alert Days', 'Serial No', 'Re-Useable'];
function partsRows(n) {
  const r = [['Parts Master', null, null], PARTS_HEAD];
  for (let i = 1; i <= n; i++) r.push([i % 3 ? String(1000 + i) : null, (i % 5 ? 'ID OEM' + i + ' ' : '') + 'Brake pad set ' + i, 0, 'N', 'Y']);
  return r;
}

/* ------------------------------------------------------------------------------------------ a fake database */

function fakeDB(seed) {
  const stores = {};
  Object.keys(seed || {}).forEach((k) => { stores[k] = seed[k].map((x) => Object.assign({}, x)); });
  const key = (s) => (s === 'meta' ? 'key' : 'id');
  const db = {
    stores, puts: [], batches: [], rejectBatch: null,
    async get(s, id) { const r = (stores[s] || []).find((x) => x[key(s)] === id); return r && !r._deleted ? Object.assign({}, r) : null; },
    async _rawAll(s) { return (stores[s] || []).map((x) => Object.assign({}, x)); },
    async put(s, o) { db.puts.push({ s, o: JSON.parse(JSON.stringify(o)) }); const a = stores[s] = stores[s] || []; const i = a.findIndex((x) => x[key(s)] === o[key(s)]); if (i >= 0) a[i] = o; else a.push(o); return o; },
    async bulkPut(s, rows) {
      db.batches.push({ s, n: rows.length });
      if (db.rejectBatch && db.rejectBatch(db.batches.length)) throw new Error('rejected');
      const a = stores[s] = stores[s] || [];
      rows.forEach((o) => { const i = a.findIndex((x) => x.id === o.id); if (i >= 0) a[i] = o; else a.push(o); });
      return rows.length;
    }
  };
  return db;
}

/* =========================================================================================== 1. the usage counter */

const MARKER = 'ZQX-7731';

/* a sheet handle as the kit gives one: an element that takes listeners, and fires them with a target we choose */
function fakeEl() {
  const L = {};
  return { addEventListener(t, f) { (L[t] = L[t] || []).push(f); }, fire(t, target) { (L[t] || []).forEach((f) => f({ target })); } };
}
const primaryBtn = { getAttribute: () => 'false' };
function fieldTarget(value) { return { value, closest: () => null, getAttribute: () => null }; }
function btnTarget() { return { value: '', closest: (sel) => (/k-btn-primary/.test(sel) ? primaryBtn : null), getAttribute: () => null }; }

function withCounter(fn) {
  const db = fakeDB({ usage: [] });
  global.DB = db;
  global.S.user = { id: 'u-own', name: 'Owner', role: 'owner' };
  const opened = [];
  const realOpen = Kit.sheet.open;
  Kit.sheet.open = function (spec) { const h = { el: fakeEl(), close() { if (spec.onClose) spec.onClose(); }, update() {} }; opened.push({ spec, h }); return h; };
  const q = App._usage.queue();
  Object.keys(q).forEach((k) => delete q[k]);
  return Promise.resolve(fn(db, opened)).then(() => { Kit.sheet.open = realOpen; global.S.user = null; delete global.DB; },
    (e) => { Kit.sheet.open = realOpen; global.S.user = null; delete global.DB; throw e; });
}

const TEST_SHEETS = ['sheetOne', 'sheetTwo', 'sheetThree'];      // defined here to be typed into; not part of the app
TEST_SHEETS.forEach((n) => {
  /* each of the three sheets is handed the marker as an argument, the way a screen hands a bus id or a typed search */
  if (!App.registry().sheets[n]) App.defineSheet(n, (args) => ({ title: 'T', body: '<input value="' + (args && args.q) + '">', actions: ['<button class="k-btn k-btn-primary">Save</button>'] }));
});

test('1. the marker typed into three sheets and tapped never reaches the usage row; the keys are code names with the n: prefix', () => withCounter(async (db, opened) => {
  const TEST_SHEETS = ['sheetOne', 'sheetTwo', 'sheetThree'];      // defined here to be typed into; not part of the app
TEST_SHEETS.forEach((n) => {
    App.sheet(n, { q: MARKER });
    const h = opened[opened.length - 1].h;
    h.el.fire('input', fieldTarget(MARKER));         // typed
    h.el.fire('click', fieldTarget(MARKER));         // tapped into
  });
  const one = opened[0].h;
  one.el.fire('click', btnTarget());                 // the Save button of the first
  one.close();                                       // and it closes: a save
  await App._usage.flush();
  const rows = db.stores.usage;
  assert.strictEqual(rows.length, 1);
  const json = JSON.stringify(rows[0]);
  assert.ok(json.indexOf(MARKER) < 0, 'the marker reached the usage row: ' + json);
  assert.strictEqual(rows[0].screens['n:sheetOne'], 1);
  assert.strictEqual(rows[0].screens['n:sheetTwo'], 1);
  assert.strictEqual(rows[0].acts['n:sheetOne:save'], 1);
  assert.strictEqual(rows[0].acts['n:sheetTwo:save'], undefined, 'only the sheet whose Save was tapped and closed is a save');
  Object.keys(rows[0].screens).concat(Object.keys(rows[0].acts)).forEach((k) => assert.ok(/^n:/.test(k), 'key without the n: prefix: ' + k));
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['acts', 'date', 'firstAt', 'id', 'lastAt', 'name', 'role', 'screens', 'slow', 'taps', 'userId']);
  assert.ok(rows[0].id === 'u-own|' + rows[0].date);
}));

test('1b. a key that is not a registered code name is dropped, whatever it is: typed text, a label, an id', () => withCounter(async (db) => {
  const k = App._usage.key;
  assert.strictEqual(k('screens', MARKER), null);
  assert.strictEqual(k('screens', 'Brake pad set'), null);
  assert.strictEqual(k('acts', 'slot:' + MARKER), null);
  assert.strictEqual(k('acts', MARKER + ':save'), null);
  assert.strictEqual(k('acts', 'importExcel:add'), 'n:importExcel:add');
  assert.strictEqual(k('acts', 'seg:money'), 'n:seg:money');
  assert.strictEqual(k('acts', 'slot:garageSetup'), 'n:slot:garageSetup');
  assert.strictEqual(k('screens', 'today'), 'n:today');
  App.count(MARKER); App.opened(MARKER); App.count('importExcel:add'); App.opened('today');
  await App._usage.flush();
  const r = db.stores.usage[0];
  assert.deepStrictEqual(Object.keys(r.acts), ['n:importExcel:add']);
  assert.deepStrictEqual(Object.keys(r.screens), ['n:today']);
}));

test('1c. a flush adds to the row already there (v1 keys kept), and nothing is counted before sign-in', () => withCounter(async (db) => {
  const date = new Date(); const d = date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
  db.stores.usage.push({ id: 'u-own|' + d, userId: 'u-own', name: 'Owner', role: 'owner', date: d, screens: { today: 4, 'n:today': 2 }, acts: { oldAct: 1 }, slow: {}, taps: 5, firstAt: 1, lastAt: 2 });
  App.opened('today'); App.opened('today');
  await App._usage.flush();
  const r = db.stores.usage[0];
  assert.strictEqual(r.screens.today, 4);
  assert.strictEqual(r.screens['n:today'], 4);
  assert.strictEqual(r.acts.oldAct, 1);
  global.S.user = null;
  App.opened('today');
  assert.deepStrictEqual(Object.keys(App._usage.queue()), [], 'counted with nobody signed in');
}));

/* =========================================================================================== 2. reading the files */

test('2. an .xlsx is read: deflated and stored entries, a data descriptor, a longer local extra, shared and inline strings, gaps', async () => {
  const rows = [['Parts Master', null], ['ID', 'Parts Name', 'Note', 'Qty'],
    ['12', 'Brake pad ~front', { inline: 'inline text' }, 1.1000000000000001],
    [null, 'Tom & Jerry <b>', 'x', 3],
    ['13', 'Gap row follows', null, 0.5]];
  for (const bit3 of [false, true]) {
    const got = await IMP.readRows(ab(makeXlsx(rows, { bit3 })));
    assert.deepStrictEqual(got[0], ['Parts Master']);
    assert.deepStrictEqual(got[1], ['ID', 'Parts Name', 'Note', 'Qty']);
    assert.deepStrictEqual(got[2], ['12', 'Brake pad front', 'inline text', '1.1'], 'rich text joined, inline string, float noise');
    assert.deepStrictEqual(got[3], ['', 'Tom & Jerry <b>', 'x', '3'], 'a missing first cell keeps the others in their columns');
    assert.deepStrictEqual(got[4], ['13', 'Gap row follows', '', '0.5']);
  }
});

test('2b. a row number is kept: a blank row in the sheet is still a row, so "Rows 14" is a row a person can find', async () => {
  const rows = partsRows(3); rows.splice(3, 0, []);
  const f = IMP.detect(await IMP.readRows(ab(makeXlsx(rows))));
  assert.deepStrictEqual(f.data.map((d) => d.n), [3, 5, 6], 'the empty row 4 was not a data row, the next ones keep their sheet numbers');
});

test('2c. Excel 2003 XML (ss:Index jumps a column) and CSV (BOM, quotes, a newline inside quotes, semicolons) read the same rows', async () => {
  const xml = '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="A"><Table>' +
    '<Row><Cell><Data ss:Type="String">Vendor Name</Data></Cell><Cell><Data ss:Type="String">City Name</Data></Cell></Row>' +
    '<Row><Cell><Data ss:Type="String">Rajat</Data></Cell><Cell ss:Index="3"><Data ss:Type="String">Jaipur</Data></Cell></Row></Table></Worksheet></Workbook>';
  assert.deepStrictEqual(await IMP.readRows(ab(Buffer.from(xml))), [['Vendor Name', 'City Name'], ['Rajat', '', 'Jaipur']]);
  const csv = '\uFEFFID,Parts Name\r\n1,"Pad, front"\r\n2,"say ""hi""\nsecond line"\r\n';
  assert.deepStrictEqual(await IMP.readRows(ab(Buffer.from(csv))), [['ID', 'Parts Name'], ['1', 'Pad, front'], ['2', 'say "hi"\nsecond line']]);
  assert.deepStrictEqual(await IMP.readRows(ab(Buffer.from('ID;Parts Name\n1;Pad\n'))), [['ID', 'Parts Name'], ['1', 'Pad']]);
});

test('2d. the refusals: .xls, encrypted, ZIP64, garbage, corrupt stream, no workbook, unknown headers, no rows, 5,001 rows, over 15 MB', async () => {
  const code = async (p) => { try { await p; } catch (e) { return e.ixCode + (e.n ? ':' + e.n : ''); } return 'read'; };
  const file = (buf, size) => ({ size: size === undefined ? buf.length : size, name: 'f', arrayBuffer: async () => ab(buf) });
  assert.strictEqual(await code(IMP.readRows(ab(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0, 0, 0, 0])))), 'xls');
  const enc = makeZip([{ name: 'xl/workbook.xml', data: '<x/>', method: 8, flags: 1 }]);
  assert.strictEqual(await code(IMP.readRows(ab(enc))), 'bad');
  assert.strictEqual(await code(IMP.readRows(ab(makeZip([{ name: 'a', data: 'x', method: 0 }], { count: 0xFFFF })))), 'bad', 'ZIP64');
  assert.strictEqual(await code(IMP.readRows(ab(Buffer.concat([Buffer.from([0x50, 0x4B, 3, 4]), Buffer.alloc(40)])))), 'bad');
  const noWb = makeZip([{ name: 'other.xml', data: '<x/>', method: 8 }]);
  assert.strictEqual(await code(IMP.readRows(ab(noWb))), 'bad');
  const good = makeZip([{ name: 'xl/workbook.xml', data: '<?xml version="1.0"?><workbook xmlns="x" xmlns:r="r"><sheets><sheet r:id="rId1"/></sheets></workbook>', method: 8 }]);
  const corrupt = Buffer.from(good);
  const at = corrupt.indexOf(Buffer.from('xl/workbook.xml')) + 'xl/workbook.xml'.length;
  for (let i = at; i < at + 12; i++) corrupt[i] = 0xFF;
  assert.strictEqual(await code(IMP.readRows(ab(corrupt))), 'bad', 'a corrupt deflate stream is a refusal and not a crash');
  assert.strictEqual(await code(IMP.loadFile(file(Buffer.from('a,b\n1,2\n')))), 'unknown');
  assert.strictEqual(await code(IMP.loadFile(file(Buffer.from('ID,Parts Name\n')))), 'empty');
  let big = 'ID,Parts Name\n'; for (let i = 0; i < 5001; i++) big += i + ',Part ' + i + '\n';
  assert.strictEqual(await code(IMP.loadFile(file(Buffer.from(big)))), 'many:5001');
  let ok = 'ID,Parts Name\n'; for (let i = 0; i < 5000; i++) ok += i + ',Part ' + i + '\n';
  assert.strictEqual(await code(IMP.loadFile(file(Buffer.from(ok)))), 'read', '5,000 rows is the limit and is allowed');
  let called = false;
  assert.strictEqual(await code(IMP.loadFile({ size: 15 * 1024 * 1024 + 1, name: 'f', arrayBuffer: async () => { called = true; return new ArrayBuffer(0); } })), 'big');
  assert.strictEqual(called, false, 'the size is checked before a byte is read');
  assert.strictEqual(await code(IMP.loadFile(file(Buffer.from('ID,Parts Name\n1,A\n'), 15 * 1024 * 1024))), 'read', '15 MB exactly is allowed');
  ['xls', 'noinflate', 'unknown', 'big', 'many', 'empty', 'bad'].forEach((c) => assert.ok(IMP.errText({ ixCode: c, n: 5001 }).length > 20, c));
  assert.ok(/5,001/.test(IMP.errText({ ixCode: 'many', n: 5001 })), 'the row count is in the sentence');
});

/* ======================================================================================= 3. what import matches */

const exists = (o) => Object.assign({ parts: [], vendors: [], buses: [] }, o);
async function planOf(csv, exist) { return IMP.plan(IMP.detect(await IMP.readRows(ab(Buffer.from(csv)))), exists(exist), 1000); }

test('3. parts: the "ID oem desc" split, ids from the id column, and a re-import of the same file finds itself (id-less rows too)', async () => {
  const csv = 'ID,Parts Name\n55,ID OEM-9 Brake pad\n,ID OEM-7 Oil filter\n,Wiper blade\n,Wiper  Blade\n';
  const p1 = await planOf(csv);
  assert.strictEqual(p1.read, 4);
  assert.deepStrictEqual(p1.fresh.map((x) => x.name), ['Brake pad', 'Oil filter', 'Wiper blade']);
  assert.strictEqual(p1.fresh[0].id, 'part-55');
  assert.strictEqual(p1.fresh[0].partNo, 'OEM-9');
  assert.ok(/^part-n-[0-9a-z]+$/.test(p1.fresh[1].id), 'a deterministic id, not a random one');
  assert.strictEqual(p1.here, 1, 'the same name twice in one file is one part');
  assert.strictEqual(p1.fresh[0].qty, 0); assert.strictEqual(p1.fresh[0].unitCost, 0); assert.strictEqual(p1.fresh[0].reorderLevel, 0);
  const p2 = await planOf(csv, { parts: p1.fresh });
  assert.strictEqual(p2.fresh.length, 0, 'a second run adds nothing');
  assert.strictEqual(p2.here, 4);
  const again = await planOf(csv);
  assert.deepStrictEqual(again.fresh.map((x) => x.id), p1.fresh.map((x) => x.id), 'two runs make the same ids');
});

test('3b. a DELETED part is a part the garage knew: it is "already here" and is not written (no resurrection); live parts are never touched', async () => {
  const exist = { parts: [
    { id: 'part-55', name: 'Brake pad', partNo: 'OEM-9', qty: 12, _deleted: true },
    { id: 'p-x', name: 'Oil filter', partNo: 'OEM-7', qty: 3, unitCost: 90 }] };
  const p = await planOf('ID,Parts Name\n55,ID OEM-9 Brake pad\n,ID OEM-7 Oil filter\n,Fan belt\n', exist);
  assert.deepStrictEqual(p.fresh.map((x) => x.name), ['Fan belt']);
  assert.strictEqual(p.here, 2);
  assert.ok(p.fresh.every((x) => x.id !== 'part-55' && x.id !== 'p-x'));
});

test('3c. a row with no name is skipped and named by its sheet row; the preview wrote nothing', async () => {
  const db = fakeDB({ parts: [] });
  const p = await planOf('Title\nID,Parts Name\n1,A\n2,\n3,B\n,\n4,C\n', { parts: await db._rawAll('parts') });
  assert.deepStrictEqual(p.skipped, [4]);
  assert.strictEqual(p.read, 4, 'a wholly blank row is not a row');
  assert.strictEqual(db.puts.length + db.batches.length, 0);
});

test('3d. vendors: id from the id column or from the name, repair flag, notes; deleted vendors are here', async () => {
  const csv = 'ID,Vendor Name,Is RepairVendor,Contact Person,Address,City Name,Contact Number\n9,Rajat Motors,Yes,Rajat,Sindhi Camp,Jaipur,98290\n,New Tyres,No,,,Ajmer,\n';
  const p = await planOf(csv, { vendors: [{ id: 'vend-x', name: 'rajat motors', _deleted: true }] });
  assert.strictEqual(p.kind, 'vendors');
  assert.deepStrictEqual(p.fresh.map((x) => x.name), ['New Tyres']);
  assert.ok(/^vend-n-/.test(p.fresh[0].id));
  const q = await planOf(csv);
  assert.strictEqual(q.fresh[0].id, 'vend-9');
  assert.strictEqual(q.fresh[0].category, 'Repair');
  assert.strictEqual(q.fresh[0].notes, 'Contact: Rajat \u00b7 Sindhi Camp \u00b7 Jaipur');
});

test('3e. roster: new buses by normReg (deleted ones counted), fills only blanks, drivers and conductors ignored', async () => {
  const csv = 'Bus No,Route,Company,Driver Name,Conductor,Contact\n' +
    'RJ14 PB 8117,JPR to Khatu,Shree Travels,Ramesh,Suresh,98290\n' +
    'RJ14PB811,Jaipur-Delhi,,Mohan,,\n' +
    'RJ14 PA 4161,Jaipur-Agra,Raj Tours,x,y,z\n' +
    'RJ14 PA 5000,Old route,Gone Co,x,y,z\n' +
    '-,Nothing,Nobody,x,y,z\n';
  const buses = [
    { id: 'b1', regNo: 'RJ14 PB 8117', company: '', routeLabel: 'Kept route' },
    { id: 'b2', regNo: 'RJ14 PA 4161', company: 'Own Co', routeLabel: '' },
    { id: 'b3', regNo: 'RJ14PA5000', company: '', routeLabel: '', _deleted: true }];
  const p = await planOf(csv, { buses });
  assert.strictEqual(p.kind, 'roster');
  assert.deepStrictEqual(p.fresh.map((b) => b.id), ['bus-RJ14PB0811'], 'RJ14PB811 is RJ14 PB 0811, a new bus, with its id from normReg');
  assert.strictEqual(p.fresh[0].regNo, 'RJ14PB811');
  assert.strictEqual(p.fresh[0].routeLabel, 'Jaipur-Delhi');
  assert.deepStrictEqual(p.fills, [{ id: 'b1', company: 'Shree Travels' }, { id: 'b2', routeLabel: 'Jaipur-Agra' }], 'only blanks, never overwrites "Own Co" or "Kept route", never the deleted bus');
  assert.strictEqual(p.fillCo, 1); assert.strictEqual(p.fillRoute, 1);
  assert.deepStrictEqual(p.skipped, [6], 'the dash is no registration');
  assert.strictEqual(p.here, 3);
  assert.strictEqual(IMP.addCount(p), 3);
  const flat = JSON.stringify(p);
  ['Ramesh', 'Suresh', 'Mohan', '98290', 'driver', 'conductor'].forEach((w) => assert.ok(flat.indexOf(w) < 0, 'the crew column leaked: ' + w));
});

/* ========================================================================================== 4. writing, in batches */

function fakeCtx() {
  const log = { loads: [], redraws: 0 };
  return { log, ctx: { load: async (n) => { log.loads.push(n); }, redraw: () => { log.redraws++; }, write() { throw new Error('ctx.write reloads per call and must not be used'); } } };
}

test('4. 250 rows go in as 100 + 100 + 50, the store is reloaded once, and progress is reported per batch', async () => {
  const fresh = []; for (let i = 0; i < 250; i++) fresh.push({ id: 'part-' + i, name: 'P' + i });
  const db = fakeDB({ parts: [] }), { ctx, log } = fakeCtx(), seen = [];
  const res = await IMP.commit({ kind: 'parts', fresh, fills: [] }, db, ctx, { onBatch: (d, n) => seen.push(d + '/' + n) });
  assert.deepStrictEqual(db.batches.map((b) => b.n), [100, 100, 50]);
  assert.deepStrictEqual(seen, ['100/250', '200/250', '250/250']);
  assert.strictEqual(res.added, 250); assert.strictEqual(res.refused, 0); assert.strictEqual(res.stopped, false);
  assert.deepStrictEqual(log.loads, [['parts']], 'one reload, one store');
  assert.strictEqual(log.redraws, 1);
});

test('4b. a batch between two others is a macrotask: the page is not starved', async () => {
  const fresh = []; for (let i = 0; i < 300; i++) fresh.push({ id: 'p' + i, name: 'P' + i });
  const db = fakeDB({ parts: [] }); let ticks = 0, during = 0;
  const timer = setInterval(() => { ticks++; }, 0);
  const res = await IMP.runWrites({ kind: 'parts', fresh, fills: [] }, db, { onBatch: () => { during = ticks; } });
  clearInterval(timer);
  assert.strictEqual(res.added, 300);
  assert.ok(ticks >= 2, 'other tasks ran between batches (ticks ' + ticks + ')');
});

test('4c. Stop halts after the batch in flight; a rejected batch is counted refused and the next one still runs', async () => {
  const fresh = []; for (let i = 0; i < 350; i++) fresh.push({ id: 'p' + i, name: 'P' + i });
  let db = fakeDB({ parts: [] }), stop = false;
  let res = await IMP.runWrites({ kind: 'parts', fresh, fills: [] }, db, { stop: () => stop, onBatch: () => { stop = true; } });
  assert.strictEqual(res.stopped, true); assert.strictEqual(res.done, 100); assert.strictEqual(res.added, 100); assert.strictEqual(db.batches.length, 1);
  db = fakeDB({ parts: [] }); db.rejectBatch = (n) => n === 2;
  res = await IMP.runWrites({ kind: 'parts', fresh, fills: [] }, db, {});
  assert.strictEqual(res.added, 250); assert.strictEqual(res.refused, 100); assert.strictEqual(res.done, 350);
});

test('4d. a roster writes new buses, then the fills; a fill re-reads the bus and only fills a blank that is still blank', async () => {
  const db = fakeDB({ buses: [
    { id: 'b1', regNo: 'A', company: '', routeLabel: '' },
    { id: 'b2', regNo: 'B', company: 'Filled meanwhile', routeLabel: '' },
    { id: 'b3', regNo: 'C', company: 'Already', routeLabel: 'Already' }] });
  const p = { kind: 'roster', fresh: [{ id: 'bus-N', regNo: 'N' }], fills: [{ id: 'b1', company: 'Co' }, { id: 'b2', company: 'Co' }, { id: 'b3', company: 'Co' }, { id: 'gone', company: 'Co' }] };
  const res = await IMP.runWrites(p, db, {});
  assert.strictEqual(res.added, 2, 'the new bus and b1');
  assert.strictEqual(res.refused, 3, 'b2 and b3 were filled meanwhile, and "gone" is not there');
  assert.strictEqual(db.stores.buses.find((b) => b.id === 'b1').company, 'Co');
  assert.strictEqual(db.stores.buses.find((b) => b.id === 'b2').company, 'Filled meanwhile');
  assert.strictEqual(db.stores.buses.find((b) => b.id === 'b3').company, 'Already');
  assert.ok(db.batches.every((b) => b.s === 'buses'));
});

test('4e. the sheet opens for the owner only; offline it is the connection row and no file control', () => {
  const body = (o) => IMP.spec(undefined, o).body;
  const yes = { can: () => true, now: () => 1 }, no = { can: (c) => c !== 'addPurchase', now: () => 1 };
  assert.ok(/ix-pick/.test(body(yes)) && /type="file"/.test(body(yes)));
  assert.ok(/accept="[^"]*\.xlsx[^"]*\.csv[^"]*"/.test(body(yes)));
  assert.ok(!/type="file"/.test(body(no)) && body(no).indexOf(Kit.esc(W.t('shNoOpen'))) >= 0);
  assert.ok(!/ix-pick/.test(IMP.spec(undefined, no).body));
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
  const off = body(yes);
  delete globalThis.navigator;
  assert.ok(!/type="file"/.test(off) && off.indexOf(W.t('shOffline')) >= 0 && /cloud-off|k-tile-ic/.test(off));
});

/* ---- review fixes: create-only writes, the first-pull gate, the cumulative zip cap ---- */

test('4f. HALF-SYNCED: a record the server had, which arrives between the preview and the batch, is never written over (id or key), and is counted already there', async () => {
  const db = fakeDB({ parts: [] });                                  // the preview was planned from this empty copy
  const p = await planOf('ID,Parts Name\n1,Brake pad\n2,Oil filter\n3,Clutch plate\n', { parts: [] });
  assert.strictEqual(p.fresh.length, 3);
  db.stores.parts.push({ id: 'part-1', name: 'Brake pad', qty: 50, unitCost: 120, shelf: 'A3', updatedAt: 5 });      // pull lands, same id
  db.stores.parts.push({ id: 'srv-77', name: 'Oil Filter', partNo: '', qty: 9, unitCost: 80, updatedAt: 5 });         // pull lands, other id, same name
  const res = await IMP.runWrites(p, db, {});
  assert.strictEqual(res.added, 1, 'only the clutch plate');
  assert.strictEqual(res.already, 2);
  assert.strictEqual(res.refused, 0);
  const bp = db.stores.parts.find((x) => x.id === 'part-1');
  assert.strictEqual(bp.qty, 50); assert.strictEqual(bp.shelf, 'A3'); assert.strictEqual(bp.updatedAt, 5);
  assert.strictEqual(db.stores.parts.filter((x) => /oil filter/i.test(x.name)).length, 1);
  const body = IMP.spec(undefined, { can: () => true, now: () => 1 });
  assert.ok(body);
});

test('4g. create-only holds for vendors and the roster too, and a deleted row counts as there', async () => {
  let db = fakeDB({ vendors: [{ id: 'vend-1', name: 'Sharma Motors', phone: '99', _deleted: true }] });
  let res = await IMP.runWrites({ kind: 'vendors', fresh: [{ id: 'vend-1', name: 'Sharma Motors' }, { id: 'vend-2', name: 'New Co' }], fills: [] }, db, {});
  assert.strictEqual(res.added, 1); assert.strictEqual(res.already, 1);
  assert.strictEqual(db.stores.vendors.find((v) => v.id === 'vend-1').phone, '99');
  db = fakeDB({ buses: [{ id: 'srv-bus-9', regNo: 'MH 12 AB 1234', company: 'Mahalaxmi', model: 'Volvo', chassis: 'C1', engine: 'E1' }] });
  res = await IMP.runWrites({ kind: 'roster', fresh: [{ id: 'bus-MH12AB1234', regNo: 'MH12AB1234', company: '', model: '', chassis: '', engine: '' }], fills: [] }, db, {});
  assert.strictEqual(res.added, 0); assert.strictEqual(res.already, 1);
  assert.strictEqual(db.stores.buses.length, 1); assert.strictEqual(db.stores.buses[0].model, 'Volvo');
});

test('4h. the sheet refuses Add until this device has finished its first pull, then re-plans before adding anything', async () => {
  assert.strictEqual(IMP.synced(), false, 'no Boot at all is not synced');
  global.Boot = { replica: () => ({ complete: false }) };
  assert.strictEqual(IMP.synced(), false);
  global.Boot = { replica: () => { throw new Error('x'); } };
  assert.strictEqual(IMP.synced(), false);
  global.Boot = { replica: () => ({ complete: true }) };
  assert.strictEqual(IMP.synced(), true);
  // the sheet itself, driven by a fake element
  const db = fakeDB({ parts: [] }); global.DB = db;
  let complete = false; global.Boot = { replica: () => ({ complete }) };
  const L = {}, errEl = { textContent: '', hidden: true }, upd = [];
  const el = { __x: 1, addEventListener(t, f) { (L[t] = L[t] || []).push(f); }, contains: () => true, querySelector: (s) => (s === '#ix-err' ? errEl : null),
    ownerDocument: null, dispatchEvent() {} };
  const fire = (t, ev) => (L[t] || []).forEach((f) => f(ev));
  const spec = IMP.spec(undefined, { can: () => true, now: () => 1000, load: async () => {}, redraw() {} });
  spec.onOpen({ el, update: (h) => upd.push(h), close() {} });
  fire('change', { target: { type: 'file', files: [{ name: 'p.csv', size: 30, arrayBuffer: async () => ab(Buffer.from('ID,Parts Name\n1,Brake pad\n2,Oil filter\n')) }] } });
  await new Promise((r) => setTimeout(r, 20));
  const add = { closest: () => add, getAttribute: (a) => (a === 'data-act' ? 'ixAdd' : null) };
  fire('click', { target: add });
  assert.strictEqual(errEl.textContent, W.t('ixNotSynced'));
  assert.strictEqual(db.batches.length, 0, 'nothing written');
  db.stores.parts.push({ id: 'part-1', name: 'Brake pad', qty: 50 });
  complete = true; errEl.hidden = true; errEl.textContent = '';
  fire('click', { target: add });
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(db.batches.length, 0, 'planned before the pull finished: re-planned, not written');
  fire('click', { target: add });
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(db.stores.parts.find((x) => x.id === 'part-1').qty, 50);
  assert.strictEqual(db.stores.parts.length, 2, 'only the oil filter was added');
  delete global.DB; delete global.Boot;
});

test('2e. the zip is capped in total: two entries each under the cap but over it together are refused as a bad file', async () => {
  const pad = (n) => '<!--' + ' '.repeat(n) + '-->';
  const wb = '<?xml version="1.0"?><workbook xmlns="x" xmlns:r="r"><sheets><sheet r:id="rId1"/></sheets></workbook>';
  const mk = (n) => makeZip([{ name: 'xl/workbook.xml', data: wb, method: 8 }, { name: 'xl/sharedStrings.xml', data: '<sst>' + pad(n) + '</sst>', method: 8 },
    { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData>' + pad(n) + '</sheetData></worksheet>', method: 8 }]);
  const code = async (p) => { try { await p; } catch (e) { return e.ixCode; } return 'read'; };
  assert.strictEqual(await code(IMP.readRows(ab(mk(16 * 1024 * 1024)))), 'bad', '2 x 16 MB is over 30 MB');
  assert.strictEqual(await code(IMP.readRows(ab(mk(10 * 1024 * 1024)))), 'read', '2 x 10 MB is under it');
});

/* =========================================================================================== 5. garage setup */

test('5. setupNeed follows v2: radius, then the late time, then the labour rate', () => {
  const ok = { radiusM: '200', lateCutoff: '09:30', labourRate: '150' };
  assert.strictEqual(SETUP.setupNeed(ok), null);
  assert.strictEqual(SETUP.setupNeed(Object.assign({}, ok, { radiusM: '0' })), 'gsNeedRadius');
  assert.strictEqual(SETUP.setupNeed({ radiusM: '', lateCutoff: 'x', labourRate: '' }), 'gsNeedRadius');
  assert.strictEqual(SETUP.setupNeed({ radiusM: '5', lateCutoff: 'x', labourRate: '' }), 'gsNeedLate');
  assert.strictEqual(SETUP.setupNeed({ radiusM: '5', lateCutoff: '9:30', labourRate: '' }), 'gsNeedRate', '9:30 is made 09:30, so it is a time');
  assert.strictEqual(SETUP.setupNeed(Object.assign({}, ok, { lateCutoff: '24:00' })), 'gsNeedLate');
  assert.strictEqual(SETUP.setupNeed(Object.assign({}, ok, { labourRate: '-3' })), 'gsNeedRate');
});

test('5b. the time field: 630, 0630 and 6:30 are 06:30; a value that is no time stays as typed', () => {
  ['630', '0630', '6:30', '06:30', ' 06:30 '].forEach((v) => assert.strictEqual(SETUP.normTime(v), '06:30', v));
  assert.strictEqual(SETUP.normTime('2560'), '2560');
  assert.strictEqual(SETUP.normTime('abc'), 'abc');
  assert.strictEqual(SETUP.normTime('9'), '9');
  assert.strictEqual(SETUP.normTime('25:61'), '25:61');
});

test('5c. save changes only the drawn fields: the row keeps what it had, and the place moves only on a fix taken here', () => {
  const cur = { key: 'garage', name: 'Old', biz: 'Biz', lat: 26.9, lng: 75.7, locSet: true, radiusM: 100, otherSlice: { keep: 1 }, updatedAt: 5, lateCutoff: '09:00', labourRate: 90, geoNote: 'x' };
  const v = { biz: '', name: 'New garage', radiusM: '250', lateCutoff: '930', labourRate: '120', latePenalty: '50', lateGraceDays: '2', latePenaltyCap: '' };
  const g = SETUP.setupRecord(cur, v, null);
  assert.strictEqual(g.key, 'garage');
  assert.strictEqual(g.name, 'New garage'); assert.strictEqual(g.biz, 'Biz', 'a blank business name keeps the old one');
  assert.strictEqual(g.lat, 26.9); assert.strictEqual(g.lng, 75.7); assert.strictEqual(g.locSet, true);
  assert.deepStrictEqual(g.otherSlice, { keep: 1 }); assert.strictEqual(g.geoNote, 'x');
  assert.strictEqual(g.radiusM, 250); assert.strictEqual(g.lateCutoff, '09:30'); assert.strictEqual(g.labourRate, 120);
  assert.strictEqual(g.latePenalty, 50); assert.strictEqual(g.lateGraceDays, 2); assert.strictEqual(g.latePenaltyCap, 0);
  const at = SETUP.setupRecord({ key: 'garage' }, v, { lat: 1.5, lng: 2.5 });
  assert.strictEqual(at.lat, 1.5); assert.strictEqual(at.locSet, true);
  assert.strictEqual(SETUP.setupRecord({ key: 'garage' }, v, null).locSet, undefined, 'saving does not make a location up');
  assert.strictEqual(cur.name, 'Old', 'the row it was given is not edited');
});

test('5d. a fix worse than 100 m is not taken; one at 100 m is', () => {
  assert.strictEqual(SETUP.fixOk(101), false); assert.strictEqual(SETUP.fixOk(100), true); assert.strictEqual(SETUP.fixOk(8), true);
  assert.strictEqual(SETUP.fixOk(undefined), false); assert.strictEqual(SETUP.fixOk(NaN), false);
  assert.ok(/12[^0-9]*m|\{0\} m/.test(W.all().gsAccuracy.en));
});

test('5e. the sheet: not for a role without the cap; offline it is the connection row; a redacted copy is rows of information with no field and no Save', () => {
  const yes = { can: () => true }, no = { can: () => false };
  const locked = SETUP.spec(undefined, no);
  assert.ok(!/<input/.test(locked.body) && !locked.actions);
  const s = SETUP.spec(undefined, yes);
  assert.strictEqual(s.name, 'garageSetup');
  const redacted = SETUP.redactedBody({ _redacted: true, key: 'garage', biz: 'Mahalaxmi', name: 'Yard', locSet: true, lat: 1, lng: 2 });
  assert.ok(!/<input/.test(redacted) && !/gsSave/.test(redacted));
  assert.ok(redacted.indexOf('Mahalaxmi') >= 0);
  assert.ok(redacted.indexOf(Kit.esc(W.t('gsNotOnCopy'))) >= 0, 'a field missing from the copy says so');
  const form = SETUP.formBody({ key: 'garage', biz: 'B', radiusM: 150 });
  ['gs-biz', 'gs-name', 'gs-radius', 'gs-late', 'gs-rate', 'gs-pen', 'gs-free', 'gs-cap'].forEach((id) => assert.ok(form.indexOf('id="' + id + '"') >= 0, id));
  assert.ok(/maxlength="80"/.test(form) && /placeholder="06:30"/.test(form) && /value="200"|value="150"/.test(form));
});

test('5f. "Start fresh" is not in any of the three files, and none of them touches another store than its own', () => {
  ['setup.js', 'importxl.js', 'adoption.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'sheets', f), 'utf8');
    assert.ok(!/start fresh|startFresh|clearAll|localStorage\.clear|indexedDB\.deleteDatabase/i.test(src.replace(/^\s*\*.*$/mg, '').replace(/\/\*[\s\S]*?\*\//g, '')), f + ' wipes something');
  });
  const imp = fs.readFileSync(path.join(NEXT, 'sheets', 'importxl.js'), 'utf8');
  assert.ok(!/'drivers'|'crew|createCrewLogins|'users'/.test(imp.replace(/\/\*[\s\S]*?\*\//g, '')), 'import writes crew or logins');
});

/* ============================================================================================ 6. who opened what */

const NOW = Date.UTC(2026, 11, 7, 6, 0);
const dk = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const DAYMS = 86400000;
function usageRow(user, role, daysAgo, screens, acts, lastAt) {
  return { id: user + '|' + dk(NOW - daysAgo * DAYMS), userId: user, name: user.toUpperCase(), role, date: dk(NOW - daysAgo * DAYMS), screens, acts: acts || {}, slow: {}, taps: 1, firstAt: 1, lastAt: lastAt || NOW - daysAgo * DAYMS };
}
const USAGE = [
  usageRow('amit', 'owner', 0, { 'n:today': 3, 'n:money': 2, 'n:garageSetup': 1 }, {}, NOW - 1000),
  usageRow('amit', 'owner', 1, { 'n:today': 1 }),
  usageRow('bina', 'supervisor', 2, { 'n:yard': 5, 'n:fleet': 2 }, { 'n:seg:money': 4 }),
  usageRow('chet', 'mechanic', 0, { 'n:mywork': 2 }, {}, NOW - 5000),
  usageRow('dev', 'store', 20, { 'n:counter': 9 }),
  usageRow('elan', 'driver', 0, { today: 9, money: 9 }, { oldAct: 1 })                  // a v1 row: no n: key at all
];
const USERS = [
  { id: 'amit', name: 'Amit', role: 'owner' }, { id: 'bina', name: 'Bina', role: 'supervisor' }, { id: 'chet', name: 'Chet', role: 'mechanic' },
  { id: 'dev', name: 'Dev', role: 'store' }, { id: 'elan', name: 'Elan', role: 'driver' },
  { id: 'fay', name: 'Fay', role: 'driver' }, { id: 'gus', name: 'Gus', role: 'driver', lastLoginAt: 5 }, { id: 'hal', name: 'Hal', role: 'driver', _deleted: true }];

test('6. only n: keys count: a v1 row is not Saathi Next use; Money (a screen or the Fleet segment) is first; then last opened', () => {
  const ix = ADO.usageIndex(USAGE);
  assert.ok(!ix.byUser.elan, 'a person with only v1 keys is not a Saathi Next user');
  const w = ADO.windowOf(ix, 7, NOW);
  assert.deepStrictEqual(w.people.map((p) => p.userId), ['bina', 'amit', 'chet'], 'bina 4 via the segment, amit 2 via the screen, chet 0 and the newer... then last opened');
  const amit = w.people.find((p) => p.userId === 'amit');
  assert.strictEqual(amit.days, 2); assert.strictEqual(amit.money, 2);
  assert.strictEqual(w.people.find((p) => p.userId === 'bina').money, 4);
  assert.strictEqual(ADO.windowOf(ix, 30, NOW).people.length, 4, 'dev joins at 30 days');
  assert.strictEqual(ix.first, dk(NOW - 20 * DAYMS));
});

test('6b. never signed in: no usage row of any kind on any day and no lastLoginAt; deleted users are not listed', () => {
  const ix = ADO.usageIndex(USAGE);
  assert.deepStrictEqual(ADO.neverSignedIn(USERS, ix).map((u) => u.id), ['fay'], 'elan has a v1 row, gus has lastLoginAt, dev opened it 20 days ago, hal is deleted');
});

test('6c. the index is built once per usage signature; a changed list builds again', () => {
  const list = USAGE.slice();
  ADO._memo.key = null;
  const b0 = ADO._memo.builds;
  ADO.usageIndex(list); ADO.windowOf(ADO.usageIndex(list), 7, NOW); ADO.windowOf(ADO.usageIndex(list), 30, NOW);
  assert.strictEqual(ADO._memo.builds, b0 + 1, 'the window switch did not rescan');
  const next = list.concat([usageRow('zed', 'owner', 0, { 'n:today': 1 })]);
  ADO.usageIndex(next);
  assert.strictEqual(ADO._memo.builds, b0 + 2);
});

/* a usage row dated with no such month ("2026-00-15") reached W.t('kitMon-1'), an unregistered word: the adoption
   sheet threw (client sweep, L1) */
test('6d0. a usage row whose date has no such month: the body draws, its foot shows the date as written (L1)', () => {
  global.S.cache = { usage: USAGE.concat([Object.assign(usageRow('ivy', 'owner', 0, { 'n:today': 1 }), { date: '2026-00-15' })]), users: USERS };
  try {
    let html;
    assert.doesNotThrow(() => { html = ADO.bodyHtml({ now: () => NOW }, { win: 7, limit: 200 }); });
    assert.ok(/ad-tiles/.test(html) && html.indexOf('2026-00-15') >= 0 && !/NaN|undefined/.test(html));
  } finally { global.S.cache = {}; }
});

test('6d. the body: three tiles with no "out of", the window segment, never-signed-in, people, the places row, the foot with the first date', () => {
  global.S.cache = { usage: USAGE, users: USERS };
  const ctx = { now: () => NOW };
  const html = ADO.bodyHtml(ctx, { win: 7, limit: 200 });
  assert.ok(/ad-tiles/.test(html) && (html.match(/k-tile-value/g) || []).length === 3);
  assert.ok(!/ out of |\bof \d/.test(html));
  assert.ok(/data-act="adWin"/.test(html) && html.indexOf(W.t('ad30')) > 0);
  assert.ok(html.indexOf(W.t('adNever', [1])) >= 0 && html.indexOf(W.t('adPeople', [3])) >= 0);
  assert.ok(html.indexOf(W.t('adMoney', [4])) >= 0 && /k-tone-amber/.test(html));
  assert.ok(/data-act="adPlacesOpen"/.test(html));
  assert.ok(html.indexOf(Number(dk(NOW - 20 * DAYMS).slice(8)) + ' Nov 2026') >= 0, 'the foot names the earliest n: row (20 days before 7 Dec)');
  global.S.cache = { usage: [usageRow('elan', 'driver', 0, { today: 9 })], users: USERS };
  const empty = ADO.bodyHtml(ctx, { win: 7, limit: 200 });
  assert.ok(empty.indexOf(W.t('adNone')) >= 0 && !/ad-tiles/.test(empty), 'no n: rows at all: the empty state');
  assert.ok(empty.indexOf(W.t('adNever', [5])) >= 0, 'never-signed-in is still drawn under the empty state (everyone but elan, who has a v1 row, gus, who has logged in, and deleted hal)');
  global.S.cache = {};
});

test('6e. adoptionPlaces lists registry names with no n: open in the window, not picker or pinOnce; adoptionPerson ranks the top 20 by count', () => {
  global.S.cache = { usage: USAGE, users: USERS };
  const ctx = { can: () => true, now: () => NOW };
  const reg = App.registry();
  const zero = ADO.zeroPlaces(ADO.windowOf(ADO.usageIndex(USAGE), 7, NOW));
  assert.ok(zero.indexOf('today') < 0 && zero.indexOf('yard') < 0 && zero.indexOf('garageSetup') < 0 && zero.indexOf('mywork') < 0, 'opened places are not listed');
  assert.ok(zero.indexOf('counter') >= 0 && zero.indexOf('importExcel') >= 0, 'dev opened counter 20 days ago: outside 7 days');
  assert.ok(zero.every((n) => ADO.NOT_PLACES.indexOf(n) < 0));
  const places = reg.sheets.adoptionPlaces({ win: 7 }, ctx);
  assert.ok(places.body.indexOf(W.t('adPl_importExcel')) >= 0);
  const p = reg.sheets.adoptionPerson({ userId: 'amit', win: 7 }, ctx);
  assert.strictEqual(p.title, 'AMIT');
  assert.ok(p.body.indexOf(W.t('adTimes', [4])) >= 0, 'today 3+1 = 4');
  assert.ok(p.body.indexOf(W.t('adOnce')) >= 0, 'garageSetup opened once');
  assert.ok(p.body.indexOf(W.t('adPl_garageSetup')) >= 0 && p.body.indexOf('n:') < 0, 'a sheet is shown by its label, never its key');
  const none = reg.sheets.adoptionPerson({ userId: 'nobody', win: 7 }, ctx);
  assert.ok(none.body.indexOf(W.t('adNothing', [7])) >= 0);
  const all = App.registry();
  assert.strictEqual(typeof all.sheets.adoption, 'function');
  global.S.cache = {};
});

test('6f. EVERY sheet in the registry has an adPl_ label, in both languages (a later slice that adds a sheet adds its label)', () => {
  const reg = App.registry(), all = W.all();
  const names = Object.keys(reg.sheets).filter((n) => ADO.NOT_PLACES.indexOf(n) < 0 && TEST_SHEETS.indexOf(n) < 0);
  const missing = names.filter((n) => !all['adPl_' + n] || !all['adPl_' + n].en || !all['adPl_' + n].hi);
  assert.deepStrictEqual(missing, [], 'sheets with no label: ' + missing.join(', ') + '. Add adPl_<name> words in next/sheets/adoption.js');
  Object.keys(reg.screens).forEach((s) => assert.ok(reg.screens[s].word, 'screen ' + s + ' has no word'));
  const orphans = Object.keys(all).filter((k) => /^adPl_/.test(k)).map((k) => k.slice(5)).filter((n) => !reg.sheets[n]);
  console.log('        labelled with no sheet loaded here (a slice not present in this tree): ' + (orphans.join(', ') || 'none'));
});

test('6g. the adoption sheet is for viewAdoption only, and says it is waiting while usage loads', () => {
  const reg = App.registry();
  global.S.cache = {};
  const no = reg.sheets.adoption(undefined, { can: () => false, now: () => NOW });
  assert.ok(no.body.indexOf(Kit.esc(W.t('shNoOpen'))) >= 0 && !/ad-tiles/.test(no.body));
  const loading = reg.sheets.adoption(undefined, { can: () => true, now: () => NOW });
  assert.ok(/aria-busy="true"/.test(loading.body));
});

/* ======================================================================================== 7. words and controls */

test('7. every word the three files register has English and Hindi; the ids use the files\' prefixes; no emoji anywhere in them', () => {
  const ids = Object.keys(MINE);
  assert.ok(ids.length > 150, 'collected ' + ids.length);
  ids.forEach((id) => {
    assert.ok(/^(gs|ix|ad)[A-Z0-9a-z_]/.test(id), id + ' has none of the prefixes gs, ix, ad');
    assert.ok(MINE[id].en && MINE[id].hi, id + ' is missing a language');
  });
  ['setup.js', 'importxl.js', 'adoption.js', 'importxl.css', 'adoption.css'].forEach((f) => {
    const src = fs.readFileSync(path.join(NEXT, 'sheets', f), 'utf8');
    assert.ok(!/[\u2600-\u27BF\u{1F000}-\u{1FFFF}\uFE0F]/u.test(src), f + ' has an emoji');
  });
  ['importxl.css', 'adoption.css'].forEach((f) => {
    const css = fs.readFileSync(path.join(NEXT, 'sheets', f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch|color-mix|transition|animation/.test(css), f + ' has a hex colour, rgba, new motion, or a post-109 function');
  });
});

test('7b. the controls the sheets declare are the ones caps sees, each for a real capability', () => {
  const c = App.controls();
  assert.deepStrictEqual(c.garageSetup, { garageSetup: { id: 'setup-save', where: 'sheet:garageSetup' } });
  assert.deepStrictEqual(Object.keys(c.importExcel).sort(), ['addPurchase', 'viewAdoption']);
  ['adoption', 'adoptionPerson', 'adoptionPlaces'].forEach((n) => assert.ok(c[n].viewAdoption, n));
  const names = [].concat(Object.keys(c.garageSetup), Object.keys(c.importExcel), Object.keys(c.adoption));
  names.forEach((cap) => assert.ok(Object.prototype.hasOwnProperty.call(Caps.PERMS, cap), cap));
  assert.strictEqual(Caps.can('owner', 'viewAdoption') && Caps.can('owner', 'addPurchase') && Caps.can('owner', 'garageSetup'), true);
  assert.strictEqual(Caps.can('supervisor', 'garageSetup'), true);
  assert.strictEqual(Caps.can('supervisor', 'viewAdoption'), false, 'adoption is the owner\'s');
});

test('7c. the profile rows already open these three names (profile.js is not edited)', () => {
  const src = fs.readFileSync(path.join(NEXT, 'screens', 'profile.js'), 'utf8');
  ['adoption', 'importExcel', 'garageSetup'].forEach((n) => assert.ok(src.indexOf("args: '" + n + "'") >= 0, n));
  const reg = App.registry().sheets;
  ['adoption', 'importExcel', 'garageSetup'].forEach((n) => assert.strictEqual(typeof reg[n], 'function', n));
});

/* ======================================================================================== 8. the first copy arriving */

test('8. garage setup: a row that has not come is not a form of blanks; the form is drawn when the copy is here', async () => {
  const was = global.DB, turn = () => new Promise((r) => setTimeout(r, 0));
  let row, coming = true;
  const asked = [];
  global.DB = { get: async () => row };
  const ctx = { can: () => true, arriving: (redraw) => { if (!coming) return ''; if (asked.indexOf(redraw) < 0) asked.push(redraw); return 'Loading'; } };
  const open = () => {
    const h = { body: '', el: { addEventListener() {}, querySelector: () => null }, update(html) { h.body = html; } };
    const s = SETUP.spec(undefined, ctx);
    h.body = s.body; s.onOpen(h);
    return { h, close: s.onClose };
  };
  try {
    let s = open();
    await turn();
    assert.ok(/aria-busy="true"/.test(s.h.body) && !/gs-biz/.test(s.h.body), 'a form of blanks over a row that has not come');
    assert.strictEqual(asked.length, 1);
    coming = false; row = { key: 'garage', biz: 'Two Gates', radiusM: 150 };
    asked[0](); await turn();
    assert.ok(/id="gs-biz"/.test(s.h.body) && s.h.body.indexOf('Two Gates') >= 0, 'the copy is here and the form is not');
    s.close();
    coming = true;                                               /* the row can be here before the rest of the copy */
    s = open(); await turn();
    assert.ok(s.h.body.indexOf('Two Gates') >= 0, 'the row is here and is not drawn');
    s.close();
    coming = false; row = undefined;                             /* a garage nobody has set up: the blanks, as before */
    s = open(); await turn();
    assert.ok(/id="gs-biz"/.test(s.h.body), 'a garage with no row has no form');
    s.close();
  } finally { global.DB = was; }
});

test('8b. who opened what: nobody is said never to have signed in, and nothing is counted, before the days have come', async () => {
  const open = (cache, load) => (over) => {
    global.S.cache = cache;
    const s = App.registry().sheets.adoption(undefined, Object.assign({ can: () => true, now: () => NOW, load: load || (async () => {}) }, over));
    return { s, html: '<p>' + s.sub + '</p>' + s.body };
  };
  const draw = (cache) => (over) => open(cache)(over).html;
  first.bothWays(draw({ usage: [], users: USERS }), { whole: () => [W.t('adLogins', [7]), W.t('adNone'), W.t('adNever', [6])] });
  first.bothWays(draw({ usage: USAGE, users: USERS }), { whole: () => [W.t('adLogins', [7]), W.t('adNever', [1]), W.t('adPeople', [3])] });
  /* read off the phone while the copy is coming: what is there is drawn no more than what was not */
  const cache = { users: USERS }, sub = { textContent: '' };
  const h = { body: '', el: { addEventListener() {}, querySelector: (q) => (q === '.k-sheet-sub' ? sub : null) }, update(html) { h.body = html; } };
  let coming = true;
  const o = open(cache, async () => { cache.usage = USAGE; })({ arriving: () => (coming ? 'Loading' : '') });
  o.s.onOpen(h);
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(/aria-busy="true"/.test(h.body) && !/ad-tiles/.test(h.body) && sub.textContent === 'Loading', 'half the days are drawn as all of them: ' + sub.textContent + ' ' + h.body.slice(0, 200));
  global.S.cache = {};
});

runAll();
