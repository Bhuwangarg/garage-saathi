/* Tests for v2/ui/passes.js (OR2): the three shared gate-pass sheets, their writes and the print rule.
 * Run: node test_v2_passes.js
 *
 * At the repo ROOT because scripts/run-tests.py discovers test_*.js at the root only. Node, no browser: the real
 * icons.js, words.js, states.js, photos.js, fmt.js, outside.js and passes.js load in a vm context holding a stub
 * window, and the assertions are on the markup STRING the sheets return and on what the writes put in a fake DB.
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

function fakeDB(seed) {
  const stores = JSON.parse(JSON.stringify(seed));
  return {
    calls: { putMany: 0, put: 0 },
    stores,
    async get(n, id) { const r = (stores[n] || []).filter((x) => x.id === id)[0]; return r ? JSON.parse(JSON.stringify(r)) : null; },
    async all(n) { return JSON.parse(JSON.stringify(stores[n] || [])); },
    async put() { this.calls.put++; },
    async putMany(entries) {
      this.calls.putMany++;
      entries.forEach((e) => {
        const l = stores[e.store] = stores[e.store] || [];
        const i = l.findIndex((x) => x.id === e.obj.id);
        const c = JSON.parse(JSON.stringify(e.obj));
        if (i >= 0) l[i] = c; else l.push(c);
      });
    }
  };
}

function load(seed, file) {
  const db = fakeDB(seed || {});
  // Round 8 (item 9): a root that keeps its attributes, so the print's mark can be read.
  const attrs = {};
  const sb = {
    console, setTimeout, Date, JSON, Promise,
    document: { addEventListener() {}, querySelector() { return null; },
                documentElement: { setAttribute(k, v) { attrs[k] = String(v); }, removeAttribute(k) { delete attrs[k]; },
                                   getAttribute(k) { return k in attrs ? attrs[k] : null; } } },
    DB: db, S: { user: null, cache: {} }, V2: {}
  };
  sb.window = sb;
  const ctx = vm.createContext(sb);
  /* The REAL caps.js, not a stub: `returnWrite` asks it whether the actor may
   * set an outside cost, and a stub would let the two role lists drift. */
  /* Round 8 (item 9): cost.js too, because the paper names the garage from its settings record (Cost.garageOf), as
   * index.html loads it before passes.js (changed on purpose: a module passes.js now asks). */
  ['caps.js', 'ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/photos.js', 'fmt.js', 'outside.js', 'cost.js'].forEach((f) => {
    vm.runInContext(read('v2', f), ctx, { filename: f });
  });
  vm.runInContext(file || read('v2', 'ui', 'passes.js'), ctx, { filename: 'ui/passes.js' });
  return { P: sb.Passes, db, win: sb };
}

/* A BUS AS THE buses STORE ACTUALLY HOLDS ONE: `engine` and `chassis`, which is
 * what db.js:706 seeds and sync_server.py:3670 lists. This fixture used to
 * carry `engineNo`/`chassisNo` -- the pass's field names, not the bus's -- so
 * the identifier check below was green against the only bus in the world
 * shaped that way, while every real slip printed both of them blank. The
 * fixture was the decoration, not the check. */
const BUS = { id: 'b1', regNo: 'RJ14 PA 1023', engine: 'ENG88231', chassis: 'MAT4470' };
const ME = { id: 'u-sup', name: 'Mohan', role: 'supervisor' };
const alt = (o) => Object.assign({ id: 'c1', label: 'Alternator', serial: 'ALT-77120', kind: 'part', state: 'in-service',
  busId: 'b1', position: 'engine', history: [], refurbCount: 0 }, o || {});
const pass = (o) => Object.assign({ id: 'gp-1', no: 'OJ-261109-AB12', status: 'out', vendorName: 'Sharma', busId: 'b1', jobId: null,
  componentId: 'c1', regNo: BUS.regNo, engineNo: BUS.engineNo, chassisNo: BUS.chassisNo, unitName: 'Alternator',
  unitSerial: 'ALT-77120', remark: '', issuedBy: 'u-sup', issuedAt: Date.now() - 86400000 }, o || {});
const sentOut = () => alt({ state: 'sent-out', history: [{ id: 'h-0', type: 'send-out', at: 1, busId: 'b1', position: 'engine', passId: 'gp-1' }] });

/* ---- (1) no cost field ---------------------------------------------------------------------------------- */
test('issueSheet has no input whose data-field is cost', () => {
  const { P } = load({});
  const h = P.issueSheet({ bus: BUS, pieces: [alt()], card: null, piece: null, role: 'supervisor' });
  assert(h.indexOf('data-sheet="pass"') > -1);
  assert(!/data-field="cost"/.test(h), 'a cost field on the issue sheet is a guess that becomes a figure on Money');
  assert(/data-field="vendor"/.test(h) && /data-field="unit"/.test(h) && /data-field="serial"/.test(h));
});

/* ---- (2) serial never pre-filled ------------------------------------------------------------------------ */
test('returnSheet never pre-fills the serial', () => {
  const { P } = load({});
  const h = P.returnSheet({ pass: pass(), piece: sentOut(), bus: BUS, ageWords: '4 minutes ago' });
  const tag = h.match(/<input[^>]*data-field="serial"[^>]*>/)[0];
  assert(!/\svalue=/.test(tag), 'serial input carries a value attribute: ' + tag);
  const attrs = (h.match(/<[^>]+>/g) || []).join('');
  assert(attrs.indexOf('ALT-77120') === -1, 'the pass serial appears inside a tag attribute');
  assert(/data-sheet="return"/.test(h));
});

/* ---- (3) a mismatch never refuses a return -------------------------------------------------------------- */
function seed() { return { gatepasses: [pass()], components: [sentOut()], jobcards: [] }; }

test('returnWrite with a different serial: pass returned, serial recorded, piece back in service', async () => {
  const { P, db } = load(seed());
  const r = await P.returnWrite({ vals: { serial: 'ALT-77999', cost: '1500', remark: '', hid: 'h-9', fit: 'back', bill: 'data:x' },
    pass: pass(), piece: sentOut(), me: ME, now: 5000 });
  assert(r.ok, JSON.stringify(r));
  const p = db.stores.gatepasses[0], c = db.stores.components[0];
  assert.strictEqual(p.status, 'returned');
  assert.strictEqual(p.returnSerial, 'ALT-77999');
  assert.strictEqual(p.cost, 1500);
  assert.strictEqual(c.state, 'in-service');
  assert.strictEqual(c.busId, 'b1');
  assert.strictEqual(c.position, 'engine');
  assert.strictEqual(c.refurbCount, 1);
  assert.strictEqual(db.calls.putMany, 1, 'one save is one putMany');
  assert.strictEqual(db.calls.put, 0);
});

test('returnWrite onto the shelf: refurbished with busId null', async () => {
  const { P, db } = load(seed());
  const r = await P.returnWrite({ vals: { serial: 'ALT-77120', cost: '', hid: 'h-9', fit: 'shelf' }, pass: pass(), piece: sentOut(), me: ME });
  assert(r.ok);
  assert.strictEqual(db.stores.components[0].state, 'refurbished');
  assert.strictEqual(db.stores.components[0].busId, null);
  assert.strictEqual(db.stores.gatepasses[0].cost, null, 'blank is null, never 0');
});

/* ---- (4) no pass, and where the money goes -------------------------------------------------------------- */
test('a return with no pass writes, and carries cost and billPhoto; with a pass it carries passId and no money', async () => {
  const legacy = alt({ state: 'sent-out', history: [{ type: 'send-out', at: 1, vendor: 'Old' }] });
  const a = load({ components: [legacy], gatepasses: [] });
  const r = await a.P.returnWrite({ vals: { serial: '', cost: '800', hid: 'h-5', fit: 'back', bill: 'data:y' }, pass: null, piece: legacy, me: ME });
  assert(r.ok, JSON.stringify(r));
  const e1 = a.db.stores.components[0].history.filter((h) => h.id === 'h-5')[0];
  assert.strictEqual(e1.cost, 800);
  assert.strictEqual(e1.billPhoto, 'data:y');
  assert.strictEqual(e1.passId, null);
  const b = load(seed());
  await b.P.returnWrite({ vals: { serial: 'ALT-77120', cost: '800', hid: 'h-5', fit: 'back', bill: 'data:y' }, pass: pass(), piece: sentOut(), me: ME });
  const e2 = b.db.stores.components[0].history.filter((h) => h.id === 'h-5')[0];
  assert.strictEqual(e2.passId, 'gp-1');
  assert(!('cost' in e2) && !('billPhoto' in e2), 'money on the piece entry as well as the pass');
  assert.strictEqual(b.db.stores.gatepasses[0].cost, 800);
});

/* THE "WILL PRINT" LINE, which is the only place he can notice a missing
 * identifier: contract 4.1 freezes all three at issue. It read `chassisNo` /
 * `engineNo` -- the PASS's field names on a BUS object -- so it showed the
 * registration alone for every bus in the fleet, and the slip that followed
 * was blank in the same two places. Not the same line as the write: both had
 * to be fixed, and a check that only covered the write let this one stand.
 *
 * Red when you: read either field by the pass's name again. */
test('the issue sheet promises the chassis and engine it will actually print', () => {
  const { P } = load({});
  const h = P.issueSheet({ bus: BUS, card: { id: 'j1' }, me: ME });
  assert(h.indexOf('MAT4470') > -1, 'the chassis is not in the Will-print line: ' + h.slice(0, 400));
  assert(h.indexOf('ENG88231') > -1, 'the engine number is not in the Will-print line');

  // And the slip draws them from the pass, which is where they are frozen.
  const slip = P.slipSheet({
    pass: { id: 'gp-1', no: 'OJ-261109-AB12', status: 'out', vendorName: 'Sharma',
            regNo: BUS.regNo, chassisNo: 'MAT4470', engineNo: 'ENG88231',
            unitName: 'Alternator', unitSerial: 'ALT-77120', issuedBy: 'u-sup', issuedAt: 1 },
    bus: BUS
  });
  assert(slip.indexOf('MAT4470') > -1, 'the printed slip has no chassis: ' + slip.slice(0, 400));
  assert(slip.indexOf('ENG88231') > -1, 'the printed slip has no engine number');
});

/* THE CARD ENTRY IS FOR `outsideJob` ROLES ONLY -- the reconciliation UX 8 and
 * contract 6.1 never had. Decision 3 let a storekeeper and a crew manager
 * receive a unit, and `openPassOf` hands them a pass issued from a job card,
 * so the return built a `jobcards` write the server refuses (v2_outside.py:81
 * for store, the store list itself for crewmanager): one quarantined record
 * per return, with a Retry that can never succeed. The money is on the pass
 * and the server derives the card's figure from the card's returned passes
 * (sync_server.py:1505), so dropping the entry loses nothing.
 *
 * Red when you: drop the capability test, or widen it to a role without
 * `outsideJob`. Both directions are asserted, because a guard that refuses
 * EVERYONE would also stop the supervisor's figure reaching his own card. */
test('only a role holding outsideJob writes the card on return; store and crewmanager do not', async () => {
  const seedWithCard = () => ({
    components: [sentOut()],
    gatepasses: [pass({ jobId: 'j1' })],
    jobcards: [{ id: 'j1', busId: 'b1', outside: true }]
  });
  const vals = { serial: 'ALT-77120', cost: '3200', hid: 'h-7', fit: 'back', bill: 'data:z' };

  const sup = load(seedWithCard());
  const rs = await sup.P.returnWrite({ vals: vals, pass: pass({ jobId: 'j1' }), piece: sentOut(), me: ME });
  assert(rs.ok, JSON.stringify(rs));
  assert.strictEqual(sup.db.stores.jobcards[0].externalCost, 3200,
    "the supervisor's own card did not get the figure");

  for (const role of ['store', 'crewmanager']) {
    const h = load(seedWithCard());
    const r = await h.P.returnWrite({ vals: vals, pass: pass({ jobId: 'j1' }), piece: sentOut(),
      me: { id: 'u-x', role: role } });
    assert(r.ok, role + ' could not receive the unit at all: ' + JSON.stringify(r));
    assert(!('externalCost' in h.db.stores.jobcards[0]),
      role + ' wrote the card, which the server refuses: ' + JSON.stringify(h.db.stores.jobcards[0]));
    assert.strictEqual(r.card, null, role + ': returnWrite still reports a card it did not write');
    // The return itself must be whole: the money is on the pass, the piece is back.
    assert.strictEqual(h.db.stores.gatepasses[0].status, 'returned', role + ': the pass did not return');
    assert.strictEqual(h.db.stores.gatepasses[0].cost, 3200, role + ": the vendor's charge was dropped too");
    assert.strictEqual(h.db.stores.components[0].state, 'in-service', role + ': the piece did not go back');
  }
});

test('the return sheet with no pass says so and still has a serial field', () => {
  const { P } = load({});
  const h = P.returnSheet({ pass: null, piece: alt({ state: 'sent-out', history: [{ id: 'h-0', type: 'send-out', at: 1 }] }), bus: null, ageWords: '' });
  assert(h.indexOf('before gate passes were kept') > -1);
  assert(!/role="tab"/.test(h), 'no tabs for a piece that came off no bus');
});

/* ---- (5) issueWrite ------------------------------------------------------------------------------------- */
test('issueWrite writes a date-first number and copies the bus identifiers', async () => {
  const { P, db, win } = load({ components: [alt()], jobcards: [{ id: 'j1', externalVendor: '' }], gatepasses: [] });
  const html = P.issueSheet({ bus: BUS, pieces: [alt()], card: { id: 'j1' }, piece: null, role: 'supervisor' });
  const pid = html.match(/data-pid="([^"]+)"/)[1], no = html.match(/data-no="([^"]+)"/)[1], hid = html.match(/data-hid="([^"]+)"/)[1];
  assert(/^OJ-\d{6}-[A-Z0-9]{4}$/.test(no), no);
  assert.strictEqual(no, win.Outside.passNo(pid, Date.now()));
  const v = { id: pid, no, hid, vendor: 'Sharma', unit: 'Alternator', serial: 'ALT-77120', remark: 'rewind', piece: 'c1' };
  const r = await P.issueWrite({ vals: v, bus: BUS, card: { id: 'j1' }, me: ME, now: 7000 });
  assert(r.ok, JSON.stringify(r));
  const g = db.stores.gatepasses[0];
  assert.strictEqual(g.no, no);
  assert.strictEqual(g.regNo, 'RJ14 PA 1023');
  assert.strictEqual(g.engineNo, 'ENG88231');
  assert.strictEqual(g.chassisNo, 'MAT4470');
  assert.strictEqual(g.status, 'out');
  assert.strictEqual(g.jobId, 'j1');
  assert.strictEqual(db.stores.components[0].state, 'sent-out');
  assert.strictEqual(db.stores.jobcards[0].gatePassNo, no);
  assert.strictEqual(db.stores.jobcards[0].externalVendor, 'Sharma');
  assert.strictEqual(db.calls.putMany, 1);
  assert.strictEqual(db.calls.put, 0);
  await P.issueWrite({ vals: v, bus: BUS, card: { id: 'j1' }, me: ME, now: 9000 });
  assert.strictEqual(db.stores.gatepasses.length, 1, 'a second save of one draft is the same row');
  assert.strictEqual(db.stores.components[0].history.length, 1);
});

test('issueWrite refuses with no draft rather than minting one', async () => {
  const { P } = load({});
  const r = await P.issueWrite({ vals: { vendor: 'x', unit: 'y' }, bus: BUS, me: ME });
  assert.strictEqual(r.ok, false);
});

/* ---- (6) work.css print rule --------------------------------------------------------------------------- */
function rules(text) {
  const out = []; let i = 0, depth = 0, start = 0, media = null, mediaDepth = -1;
  const css = stripComments(text);
  for (i = 0; i < css.length; i++) {
    const ch = css[i];
    if (ch === '{') {
      const head = css.slice(start, i).trim();
      if (/^@media/.test(head)) { media = head; mediaDepth = depth; }
      else out.push({ sel: head, media: media, bodyStart: i });
      depth++; start = i + 1;
    } else if (ch === '}') {
      if (out.length && out[out.length - 1].body === undefined) out[out.length - 1].body = css.slice(out[out.length - 1].bodyStart + 1, i);
      depth--; start = i + 1;
      if (media && depth === mediaDepth) { media = null; mediaDepth = -1; }
    }
  }
  return out;
}

test('work.css: the print block draws the slip rules as real borders; every selector is scoped; no @page', () => {
  const css = read('v2', 'ui', 'work.css');
  const rs = rules(css);
  const hit = rs.filter((r) => r.media && /print/.test(r.media) && r.sel === '[data-v2] .jc-pass .v2row')[0];
  assert(hit, 'no [data-v2] .jc-pass .v2row inside @media print');
  assert(/box-shadow:\s*none/.test(hit.body) && /border-bottom:\s*1px solid var\(--line\)/.test(hit.body), hit.body);
  rs.forEach((r) => r.sel.split(',').forEach((s) => assert(/^\[data-v2\]/.test(s.trim()), 'unscoped selector: ' + s.trim())));
  const bare = stripComments(css);
  assert(!/@page/.test(bare), 'an @page rule');
  assert(!/print-color-adjust/.test(bare), 'print-color-adjust');
});

/* ---- ROUND 8, item 9: the paper in the owner's layout, only the paper printed, any pass opened again ------- */
const R8PASS = { id: 'gp-r8', no: 'OJ-261129-R8A1', status: 'out', vendorName: 'Test Vendor Rewinding', issuedAt: Date.UTC(2026, 10, 29, 6, 0),
                 regNo: 'RJ14PB1234', engineNo: 'ENG-0001', chassisNo: 'CHS-0002', unitSerial: 'ALT-77120', unitName: 'Alternator',
                 remark: 'rewind and test', busId: 'b-pass', issuedBy: 'u-store' };
const PAPER = ['Outside job', 'Vendor name', 'Date', 'Registration no.', 'Engine no.', 'Chassis no.', 'Unit serial no.', 'Unit name', 'Remark', 'Auth. Sig'];
function paperOf(html) {
  const i = html.indexOf('data-gp-paper'), j = html.indexOf('class="gp-screen"');
  return { paper: i >= 0 && j > i ? html.slice(i, j) : '', screen: j >= 0 ? html.slice(j) : '' };
}
function ruleP91(l) {
  l.win.S.cache = { meta: [{ key: 'garage', biz: 'Test Garage Travels', name: 'Test Garage, Jaipur' }] };
  const html = l.P.slipSheet({ pass: R8PASS, bus: { id: 'b-card', regNo: 'RJ09PA0001' }, mayReceive: true });
  const { paper, screen } = paperOf(html);
  assert(paper, 'no paper in the slip');
  const words = paper.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  PAPER.forEach((w) => assert(words.indexOf(w) >= 0, 'the paper has no "' + w + '": ' + words));
  assert(words.indexOf('Test Garage Travels') >= 0, 'the paper does not name the garage from its settings (biz): ' + words);
  ['OJ-261129-R8A1', 'Test Vendor Rewinding', 'RJ14PB1234', 'ENG-0001', 'CHS-0002', 'ALT-77120', 'Alternator', 'rewind and test', '2026'].forEach((v) => assert(words.indexOf(v) >= 0, 'the paper does not hold ' + v));
  assert(words.indexOf('RJ09PA0001') < 0, 'the paper names the card\'s bus, not the pass\'s own');
  assert(!/data-act=/.test(paper) && !/badge/.test(paper), 'a button or a badge is on the paper');
  assert(/data-act="ojPrint"/.test(screen) && /data-act="ojReceiveOpen"/.test(screen) && /At vendor/.test(screen), 'the screen part under the paper');
  const blank = paperOf(l.P.slipSheet({ pass: Object.assign({}, R8PASS, { engineNo: '', remark: '' }), bus: {} })).paper;
  assert(/Engine no\.<\/span><span class="gp-val"><\/span>/.test(blank), 'a value not recorded is not a blank line to write on');
  l.win.S.cache = {};
  assert(l.P.garageName() === '' || typeof l.P.garageName() === 'string', 'no garage record');
}
test('round 8: the gate pass is the owner\'s paper -- his ten lines, the garage\'s name, the pass\'s own bus -- and nothing else on it', () => ruleP91(load({})));
test('round 8 MUTANT must fail: the paper loses its line to sign', () => {
  const src = read('v2', 'ui', 'passes.js');
  const from = "      + '<div class=\"gp-sig\"><div class=\"gp-sigline\"></div><div class=\"gp-sigcap\">' + esc(say('ojAuthSig')) + '</div></div>'";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in passes.js');
  let red = false;
  try { ruleP91(load({}, src.replace(from, ''))); } catch (e) { red = true; }
  assert(red, 'the paper check stayed green with no "Auth. Sig"');
});
test('round 8 MUTANT must fail: the paper names the card\'s bus again', () => {
  const src = read('v2', 'ui', 'passes.js');
  const from = "      + line(say('ojReg'), p.regNo || (bus && bus.regNo) || '')";
  assert(src.indexOf(from) >= 0, 'the mutation target is not in passes.js');
  let red = false;
  try { ruleP91(load({}, src.replace(from, "      + line(say('ojReg'), (bus && bus.regNo) || p.regNo || '')"))); } catch (e) { red = true; }
  assert(red, 'the paper check stayed green with the card\'s bus on it');
});

test('round 8: Print marks the page for the paper and prints; the browser\'s own after-print takes the mark off', () => {
  const l = load({});
  let printed = 0;
  l.win.print = () => { printed++; };
  l.P.print();
  assert.strictEqual(printed, 1, 'Print did not print');
  assert.strictEqual(l.win.document.documentElement.getAttribute('data-print'), 'gp', 'the page is not marked for the paper');
});

function printRules() {
  const rs = rules(read('v2', 'ui', 'work.css')).filter((r) => r.media && /print/.test(r.media) && /data-print="gp"/.test(r.sel));
  const by = (part) => rs.filter((r) => r.sel.indexOf(part) >= 0).map((r) => r.body).join(' ');
  return { rs, by };
}
test('round 8: with the mark, the print hides all but the paper, and lets no panel height cut it off', () => {
  const { rs, by } = printRules();
  assert(rs.length >= 4, 'the print rules for the paper are not there');
  ['.ov-head', '.gp-screen', '.ov-toasts', '.ov-close'].forEach((c) => assert(/display:\s*none/.test(by(c)), c + ' is not hidden in the paper\'s print'));
  assert(/max-height:\s*none/.test(by('.ov-panel')) && /overflow:\s*visible/.test(by('.ov-panel')) && /transform:\s*none/.test(by('.ov-panel')), 'the panel can still cut the paper off');
  assert(/overflow:\s*visible/.test(by('.ov-body')), 'the sheet\'s body can still cut the paper off');
  // Found by looking at the printed PDF (round 8): the bottom sheet's full-height flex put the pass in the lower half.
  assert(/display:\s*block/.test(by('.ov-sheet')) && /height:\s*auto/.test(by('.ov-sheet')), 'the sheet is still a full-height box that sets the paper at the bottom of the page');
  rs.forEach((r) => r.sel.split(',').forEach((s) => assert(/^\[data-v2\]\[data-print="gp"\]/.test(s.trim()), 'a paper print rule that applies to every print: ' + s.trim())));
  const css = stripComments(read('v2', 'ui', 'work.css'));
  const paper = rules(css).filter((r) => !r.media && r.sel === '[data-v2] .gp-paper')[0];
  assert(paper && /var\(--paper\)/.test(paper.body) && /var\(--paper-ink\)/.test(paper.body), 'the paper is not black on white by its own tokens');
  const tokens = stripComments(read('v2', 'ui', 'tokens.css'));
  assert((tokens.match(/--paper:/g) || []).length === 1 && (tokens.match(/--paper-ink:/g) || []).length === 1, 'the paper\'s colours are redefined for a theme');
});

test('round 8: a pass opens again by its id for a login holding gatePass, and for nobody else', () => {
  const l = load({});
  const opened = [];
  l.win.V2.openSheet = (title, body) => { opened.push({ title, body: String(body) }); return {}; };
  l.win.S.cache = { gatepasses: [R8PASS], buses: [{ id: 'b-pass', regNo: 'RJ14PB1234' }], components: [] };
  l.win.S.user = { id: 'u-m1', role: 'mechanic' };
  assert.strictEqual(l.P.openPass('gp-r8'), false, 'a mechanic opened a pass');
  l.win.S.user = { id: 'u-store', role: 'store' };
  assert.strictEqual(l.P.openPass('gp-r8'), true, 'the store could not open a pass');
  assert(opened.length === 1 && opened[0].title === 'OJ-261129-R8A1' && /data-standalone="1"/.test(opened[0].body) && /data-gp-paper/.test(opened[0].body) && /ojReceiveOpen/.test(opened[0].body), 'the opened sheet: ' + JSON.stringify(opened[0] && opened[0].title));
  assert.strictEqual(l.P.openPass('gp-none'), false, 'a pass that is not on the device opened something');
});

/* ---- (7) the class contract ---------------------------------------------------------------------------- */
test('every class of the contract exists in work.css or fuel.css', () => {
  const css = stripComments(read('v2', 'ui', 'work.css') + read('v2', 'ui', 'fuel.css'));
  ['jc-out', 'jc-out-cap', 'jc-pass', 'jc-pass-no', 'jc-pass-by', 'oj-sheet', 'oj-stat', 'oj-why', 'oj-err', 'ft-pacts'].forEach((c) => {
    assert(new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(css), 'missing .' + c);
  });
});

/* ---- (8) the floor ------------------------------------------------------------------------------------- */
test('scripts/check-css-floor.sh v2 ui exits 0', () => {
  const r = spawnSync('bash', [path.join(ROOT, 'scripts', 'check-css-floor.sh'), 'v2', 'ui'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
});

test('words: the new ids are pending, every id has a Hindi key, ojConfirmMismatch lost its \\n\\n and #', () => {
  const { P } = load({});
  Object.keys(P.WORDS).forEach((k) => assert('hi' in P.WORDS[k] && P.WORDS[k].en, k));
  assert(!/[\n#]/.test(P.WORDS.ojConfirmMismatch.hi) && !/[\n#]/.test(P.WORDS.ojConfirmMismatch.en));
  ['jcPassIssuedBy', 'jcPassReceivedBy', 'jcPassMaking', 'jcPassWork', 'ftReturnAge', 'ftReturnNoPass', 'ftReturnFitBack',
   'ftReturnShelf', 'ftReturnCharge', 'ftReturnRemarkPh', 'ftReturnRecording', 'ftMismatchYes', 'ftMismatchNo']
    .forEach((k) => assert.strictEqual(P.WORDS[k].hi, '', k));
});

(async () => {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); } catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e.message).split('\n').join('\n        ')); fails++; }
  }
  console.log(fails ? fails + ' FAILED' : 'passes: ' + QUEUE.length + ' checks');
  process.exit(fails ? 1 : 0);
})();
