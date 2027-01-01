/* Garage Saathi v2 -- round 5, the owner's first sentence in a REAL Chrome against the REAL server:
 *   "I type in a search box and it finds."            (audit D4; evidence/round5-check/ORDER.md items 1 and 2)
 * Run: node test_v2_find_browser.js     Exits non-zero on any failure.
 *
 * Every search box of the app, ten letters each, typed one every 2 s with real key presses -- the Store catalogue,
 * Store Pieces, Store Issue's part picker and its quantity box, Buses, Jobs (new), Fuel fills (new), the Duty board's
 * bus search and its seat sheet's name search, People, Reviews -- and for each: all ten letters are in the box, the
 * cursor never left it (the very same element held it after every letter), and the list under it shows only rows
 * that match. The boxes are typed into side by side, one key in each per 2-second step, so the ten boxes take 20 s and
 * not 200. Then the Store catalogue once more with the CPU slowed six times (Emulation.setCPUThrottlingRate), over
 * 2,401 parts. Then the catalogue's order: the part whose whole name was typed first. Then Jobs, Completed: newest
 * first, and every card reachable past the first 200; Fuel & tyres, Pieces: every piece reachable past the first 200.
 * Then a new job card for a bus found by four characters of its number, by keyboard alone.
 *
 * EVERY TOUCH IS REAL INPUT (Input.dispatchMouseEvent / dispatchKeyEvent). The page is READ from script; the one thing
 * written into it is a marker on the box (an expando property) so that "the same element" can be checked.
 *
 * RED ON THE COMMIT ROUND 5 STARTED FROM: git archive 098fe5b | tar -x -C <dir> && V2FIND_ROOT=<dir> V2FIND_KEEPGOING=1
 * node test_v2_find_browser.js. Knobs: V2FIND_PORT, V2FIND_ROOT, V2FIND_ONLY, V2FIND_KEEPGOING, CHROME_BIN, PYTHON.
 * No PIN is printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js).
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const path = require('path');
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
today = time.strftime('%Y-%m-%d', time.gmtime(time.time() + 19800))
make_user('crew', 'Kishan (Crew)', 'crewmanager')
for i in range(1, 41):
    rec("buses", "b-f-%02d" % i, {"regNo": "RJ14 PB %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 50000 + i * 10, "serviceIntervalKm": 10000})
for i in range(1, 7):
    rec("buses", "b-ar-%02d" % i, {"regNo": "AR06 KA 44%02d" % i, "routeLabel": "Jaipur - Guwahati", "status": "active",
                                   "odometer": 70000 + i, "serviceIntervalKm": 10000})
BASES = [("Fuel filter", "FF"), ("Oil filter", "OF"), ("Air filter", "AF"), ("Brake pad", "BP"), ("Clutch plate", "CP"),
         ("Fan belt", "FB"), ("Wiper blade", "WB"), ("Head lamp", "HL"), ("Tail lamp", "TL"), ("Horn relay", "HR"),
         ("Wheel bearing", "WBR"), ("Kingpin kit", "KK"), ("Shock absorber", "SA"), ("Radiator hose", "RH"),
         ("Starter relay", "SR"), ("Alternator belt", "ALB"), ("Gear oil", "GO"), ("Coolant", "CO"),
         ("Brake liner", "BL"), ("Spring leaf", "SL")]
for n in range(1, 2402):
    nm, ab = BASES[(n - 1) % len(BASES)]
    k = (n - 1) // len(BASES) + 1
    name = "%s %04d" % (nm, k)
    # The catalogue's order (round 5): the plain "Air Filter" is the LAST part on the shelf, and five more hold the
    # words not at the start; "air filter" must bring the plain one first, past the 120 "Air filter 0001"... before it.
    if n == 2401: name = "Air Filter"
    elif n >= 2396: name = "Cabin air filter %d" % (n - 2395)
    rec("parts", "p-f-%04d" % n, {"name": name, "partNo": "%s-%04d" % (ab, k), "qty": 6, "unit": "pc",
                                  "unitCost": 250, "reorderLevel": 2, "category": nm.split(" ")[0]})
for i in range(1, 41):
    rec("drivers", "c-d-%02d" % i, {"name": "Ramesh Sharma %02d" % i, "crewRole": "driver", "phone": "98290%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
for i in range(1, 23):
    rec("drivers", "c-c-%02d" % i, {"name": "Suresh Verma %02d" % i, "crewRole": "conductor", "phone": "98291%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
rec("drivers", "c-imran", {"name": "Imranullah Khan", "crewRole": "driver", "phone": "9829200001", "status": "active",
                           "busId": None, "driverSlot": None, "docs": {}})
rec("nightlist", "nl-" + today, {"date": today, "buses": dict(("b-f-%02d" % i, {"running": True}) for i in range(1, 11)),
                                 "createdAt": now})
for i in range(1, 31):
    rec("components", "cmp-t-%02d" % i, {"kind": "tyre", "label": "Tyre FL", "serial": "MRF 7700 %02d" % i,
                                         "busId": "b-f-%02d" % ((i % 40) + 1), "position": "FL", "state": "in-service",
                                         "history": []})
for i in range(1, 11):
    rec("components", "cmp-b-%02d" % i, {"kind": "battery", "label": "Battery Main", "serial": "EXIDE 5500 %02d" % i,
                                         "busId": "b-f-%02d" % i, "position": "Main", "state": "in-service", "history": []})
for i in range(1, 201):
    # Fuel & tyres, Pieces (round 5): 240 pieces in all, so the first 200 are not all of them.
    rec("components", "cmp-x-%03d" % i, {"kind": "tyre", "label": "Tyre RR", "serial": "CEAT 4400 %03d" % i,
                                         "busId": "b-f-%02d" % ((i % 40) + 1), "position": "RR", "state": "in-service",
                                         "history": []})
for k in range(1, 231):
    rec("jobcards", "j-f-done-%03d" % k, {"busId": "b-f-%02d" % ((k % 40) + 1),
        "problem": ("Brake noise %03d" % k) if k % 3 == 0 else ("Wiring fault %03d" % k), "priority": "medium",
        "status": "done", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}],
        "enterAt": now - k * 3600000 - 7200000, "startAt": now - k * 3600000 - 5400000,
        "completeAt": now - k * 3600000 - 600000, "closedAt": now - k * 3600000, "closedBy": "u-sup",
        "beforePhotos": ["/uploads/f-%03d-b.jpg" % k], "afterPhotos": ["/uploads/f-%03d-a.jpg" % k],
        "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - k * 3600000 - 7200000})
for k in range(1, 26):
    # 15 that the Jobs search must find, and 10 that it must hide.
    rec("jobcards", "j-f-open-%02d" % k, {"busId": "b-f-%02d" % k, "problem": ("Brake noise open %02d" % k) if k <= 15 else ("Wiring fault open %02d" % k),
        "priority": "medium", "status": "open", "assignedTo": None, "assignees": [], "enterAt": now - k * 600000,
        "startAt": None, "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [],
        "coreReturns": [], "createdAt": now - k * 600000})
for k in range(1, 231):
    rec("fuel", "fl-f-%03d" % k, {"busId": "b-f-%02d" % ((k % 40) + 1), "litres": 120, "cost": 11000,
        "odometer": 50000 + k * 300, "at": now - k * 1800000, "pump": "IOCL Sikar Road" if k % 4 == 0 else "HP Ajmer Road",
        "place": "Jaipur", "full": True, "by": "u-sup"})
REVIEWS = []
for k in range(1, 41):
    REVIEWS.append(("rv-f-%02d" % k, {"id": "rv-f-%02d" % k, "stars": 2 if k % 5 == 0 else 4,
        "comment": "Seat belts missing in row %d" % k if k % 5 == 0 else "Driver was polite and on time %d" % k,
        "source": "Jaipur", "dest": "Delhi", "boardAt": today + " 21:30", "routeId": "r-f-1", "serviceId": "s-f-1",
        "updatedAt": now}))
`;
/* redBus reviews come from the server's own reader, not from a device: no role may push them (the server refuses the
 * owner too), so the fixture writes them into the server's database the way that reader does. */
const AFTER = `
c = S.db()
for rid, data in REVIEWS:
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    S._upsert_record(c, "rbreviews", rid, data, now, rev)
c.commit()
c.close()
`;

const K = kit({ prefix: 'V2FIND', tag: 'find', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store', 'u-m1'], fixture: FIXTURE, after: AFTER });
const { check, device, sameDevice, signIn, go, sleep, assert, fail, typeTogether } = K;

/* ---------- reading a box and its list (read only) ---------- */
const MARK = '__r5box';
// The rows on screen, read from script: those whose box draws them, and only those the eye can see.
const rowsExpr = (sel) => '(function(){ return Array.prototype.slice.call(document.querySelectorAll(' + JSON.stringify(sel) + '))'
  + '.filter(function(e){ return e.getClientRects().length > 0; }).map(function(e){ return (e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim(); }); })()';
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ');

async function aim(t, boxExpr, what) {
  await t.pressEl(boxExpr, what);
  const ok = await t.eval('(function(){ var b = (' + boxExpr + '); if (!b || document.activeElement !== b) return false; b.' + MARK + ' = true; return true; })()');
  if (!ok) fail('[' + t.tag + '] pressing ' + what + ' did not put the cursor in it');
}
const held = (t) => t.eval('!!(document.activeElement && document.activeElement.' + MARK + ')');
const boxValue = (t) => t.eval('document.activeElement && document.activeElement.' + MARK + ' ? document.activeElement.value : null');

/* Each box: where it is (`box`), how to get there (`ready`), the ten letters, and what its list draws (`rows`). */
const BOXES = [];
const D = {};
function box(b) { BOXES.push(b); }

box({ name: 'Store catalogue', dev: 'st', q: 'fuel filte', rows: 'a.st-row', min: 20,
  box: 'document.querySelector(\'[data-field="stSearch"]\')',
  // Store opens on the Counter (the Store artboard has no search there); the catalogue, and its box, is a tab.
  ready: async (t) => { await go(t, 'store'); await t.pressFor('[data-tab="catalogue"]', '!!document.querySelector(\'[data-tab="catalogue"][aria-selected="true"]\')', 'the Catalogue tab'); } });
box({ name: 'Store, Pieces', dev: 'st', q: 'MRF 7700 0', rows: 'a[data-open-piece]', exact: 9,
  box: 'document.querySelector(\'[data-field="stSearch"]\')',
  ready: async (t) => { await go(t, 'store'); await t.pressFor('[data-tab="pieces"]', '!!document.querySelector(\'[data-tab="pieces"][aria-selected="true"]\')', 'the Pieces tab'); } });
box({ name: 'Store, Issue a part (the part picker)', dev: 'st', q: 'brake pad ', rows: 'dialog.ov-sheet[open] [data-picker="stIssuePart"] .pk-row', min: 5,
  box: 'document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"] [data-pk-q]\')',
  ready: async (t) => { await go(t, 'store'); await t.pressFor('[data-act="stIssue"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"]\')', 'Issue a part'); } });
box({ name: 'Buses', dev: 'sup', q: 'AR06 KA 44', rows: 'a.bs-row', exact: 6,
  box: 'document.querySelector(\'[data-bs-find]\')',
  ready: async (t) => { await go(t, 'buses'); } });
box({ name: 'Jobs (a new box)', dev: 'sup', q: 'Brake nois', rows: '.jb-list [data-card]', exact: 15,
  box: 'document.querySelector(\'[data-jb-find]\')',
  ready: async (t) => { await go(t, 'jobs'); } });
box({ name: 'Fuel fills (a new box)', dev: 'sup', q: 'IOCL Sikar', rows: '.ft-fill', exact: 57,
  box: 'document.querySelector(\'[data-ft-fillfind]\')',
  ready: async (t) => { await go(t, 'fuel'); } });
box({ name: 'Fuel & tyres, Pieces (a new box)', dev: 'sup', q: 'MRF 7700 0', rows: '.ft-piece', exact: 9,
  box: 'document.querySelector(\'[data-ft-piecefind]\')',
  ready: async (t) => { await go(t, 'fuel'); await t.pressFor('[data-act="ftTab"][data-tab="pieces"]', '!!document.querySelector(\'[data-ft-piecefind]\')', 'the Pieces tab'); } });
box({ name: 'Duty board, the bus search', dev: 'crew', q: 'AR06 KA 44', rows: '.dt-pick', exact: 6,
  box: 'document.querySelector(\'.dt-search\')',
  ready: async (t) => { await go(t, 'duty'); await t.pressFor('[data-act="entry"]', '!!document.querySelector(\'.dt-search\')', 'tonight\'s list'); } });
box({ name: 'Duty board, a seat sheet\'s name search', dev: 'crew', q: 'Imranullah', rows: 'dialog.ov-sheet[open] .dt-person', exact: 1,
  box: 'document.querySelector(\'dialog.ov-sheet[open] .dt-sheet-search\')',
  ready: async (t) => { await go(t, 'duty'); await t.pressFor('[data-act="seat"][data-bus="b-f-02"][data-seat="d1"]', '!!document.querySelector(\'dialog.ov-sheet[open] .dt-sheet-search\')', 'Driver 1 of RJ14 PB 1002'); } });
box({ name: 'People', dev: 'crew', q: 'Suresh Ver', rows: '.pe-person', exact: 22,
  box: 'document.querySelector(\'.pe-find input\')',
  ready: async (t) => { await go(t, 'people'); } });
/* A review's row shows its stars and its date, not the passenger's words the search looks through, so for Reviews
 * the rows drawn are compared, by id, with the reviews whose words match. */
box({ name: 'Reviews', dev: 'crew', q: 'seat belts', rows: '.rv-row', exact: 8, idAttr: 'data-review',
  ids: [5, 10, 15, 20, 25, 30, 35, 40].map((k) => 'rv-f-' + String(k).padStart(2, '0')),
  box: 'document.querySelector(\'[data-rv-find]\')',
  ready: async (t) => { await go(t, 'reviews'); } });

async function devices() {
  if (D.st) return;
  D.st = await device('store'); await signIn(D.st, 'store', 'u-store');
  D.sup = await device('sup'); await signIn(D.sup, 'supervisor', 'u-sup');
  D.crew = await device('crew'); await signIn(D.crew, 'crewmanager', K.idOf('crew'));
}

check('ten letters, one every 2 s, into every search box: all ten land, the cursor never leaves the box, and the list shows only rows that match', async () => {
  await devices();
  // One tab per box, each on its own screen: the boxes of one person share that person's device.
  const used = {};
  const bad = [];
  for (const b of BOXES) {
    b.t = used[b.dev] ? await sameDevice(D[b.dev], b.dev + ':' + b.name.split(' ')[0].toLowerCase()) : D[b.dev];
    if (used[b.dev]) await b.t.goto('/');
    used[b.dev] = true;
    await K.sleep(300);
    await b.t.waitFor(K.SIGNED_IN(b.dev === 'st' ? 'u-store' : b.dev === 'sup' ? 'u-sup' : K.idOf('crew')), 30000, 'signed in in this tab');
    // Each box on its own: one that is not there (a version before it was added) is said, and the others still run.
    try {
      await b.ready(b.t);
      await b.t.waitFor('!!(' + b.box + ')', 15000, 'the ' + b.name + ' box');
      await aim(b.t, b.box, 'the ' + b.name + ' box');
      b.ok = true;
    } catch (e) { bad.push(b.name + ': no box to type in (' + String(e.message).slice(0, 120) + ')'); }
  }
  const live = BOXES.filter((b) => b.ok);
  const lost = {};
  await typeTogether(live.map((b) => ({ t: b.t, text: b.q, after: async (i) => { if (!(await held(b.t)) && lost[b.name] == null) lost[b.name] = i + 1; } })), 2000);
  await sleep(800);
  for (const b of live) {
    const val = await boxValue(b.t);
    const rows = await b.t.eval(rowsExpr(b.rows));
    const wrong = b.ids ? [] : rows.filter((r) => norm(r).indexOf(norm(b.q)) < 0);
    if (b.ids) {
      const got = (await b.t.eval('Array.prototype.filter.call(document.querySelectorAll(' + JSON.stringify(b.rows) + '), function(e){ return e.getClientRects().length > 0; }).map(function(e){ return e.getAttribute(' + JSON.stringify(b.idAttr) + '); }).sort()')) || [];
      if (JSON.stringify(got) !== JSON.stringify(b.ids.slice().sort())) wrong.push('the rows drawn are ' + JSON.stringify(got));
    }
    const why = [];
    if (lost[b.name] != null) why.push('the cursor left the box at letter ' + lost[b.name]);
    if (val !== b.q) why.push('the box holds ' + JSON.stringify(val) + ', not ' + JSON.stringify(b.q));
    if (wrong.length) why.push(wrong.length + ' of ' + rows.length + ' rows on screen do not match, e.g. ' + JSON.stringify(wrong[0].slice(0, 80)));
    if (b.exact != null && rows.length !== b.exact) why.push(rows.length + ' rows on screen, not the ' + b.exact + ' that match');
    if (b.min != null && rows.length < b.min) why.push('only ' + rows.length + ' rows on screen');
    if (why.length) bad.push(b.name + ': ' + why.join('; '));
  }
  assert(!bad.length, bad.join('\n'));
});

check('a part the catalogue search found opens when it is pressed: the press is not lost to the list being drawn again', async () => {
  const t = BOXES[0].t;
  const row = 'document.querySelector("a.st-row")';
  await t.waitFor('!!' + row, 5000, 'a row the search found');
  const id = await t.eval(row + '.getAttribute("data-open-part")');
  await t.press('a.st-row', 'the first part found');
  await t.waitFor('!!document.querySelector("dialog.ov-sheet[open]")', 4000, 'its sheet (pressed while the cursor was still in the search box)');
  void id;
  await t.esc(); await sleep(400);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
});

check('Store, Issue a part: the quantity box keeps the cursor and every digit too (round 3, still holds)', async () => {
  const t = BOXES[2].t;
  if (!(await t.eval('!!document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"] .pk-row\')'))) {
    // The sheet the first check left open is gone (a check before this one failed and its sheets were closed): again.
    if (!(await t.eval('!!document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"]\')'))) {
      await t.pressFor('[data-act="stIssue"]', '!!document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"]\')', 'Issue a part');
    }
    await aim(t, BOXES[2].box, 'the part search');
    await t.type('brake pad', 80);
    await sleep(400);
  }
  await t.pressEl('document.querySelector(\'dialog.ov-sheet[open] [data-picker="stIssuePart"] .pk-row\')', 'the first part found');
  const qty = 'document.querySelector(\'dialog.ov-sheet[open] [data-field="stIssueQty"]\')';
  await t.waitFor('!!(' + qty + ')', 8000, 'the quantity box');
  await aim(t, qty, 'the quantity box');
  let lostAt = null;
  for (const [i, ch] of Array.from('12').entries()) { await t.typeOne(ch); await sleep(2000); if (!(await held(t)) && lostAt == null) lostAt = i + 1; }
  assert(lostAt == null, 'the cursor left the quantity box at digit ' + lostAt);
  assert((await boxValue(t)) === '12', 'the quantity box holds ' + JSON.stringify(await boxValue(t)));
  await t.esc(); await sleep(300);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
});

check('the Store catalogue with the CPU slowed six times, over 2,401 parts: ten letters one every 2 s, none lost, the cursor kept', async () => {
  const t = BOXES[0].t;
  const b = BOXES[0].box;
  await aim(t, b, 'the catalogue search');
  for (let i = 0; i < 12; i++) await t.key('Backspace', 'Backspace', 8);
  await sleep(500);
  // Over the fleet, measured: this tab's copy holds every part the device holds (round 5 found it short by 455).
  const whole = await t.eval('DB.all("parts").then(function(r){ return [((S.cache || {}).parts || []).length, r.length]; })');
  assert(whole[0] === 2401 && whole[1] === 2401, 'the screens\' copy holds ' + whole[0] + ' parts and the device ' + whole[1] + ', not 2,401: the run would not be over the fleet');
  await t.throttle(6);
  try {
    let lostAt = null;
    const q = 'clutch pla';
    for (let i = 0; i < q.length; i++) { await t.typeOne(q[i]); await sleep(2000); if (!(await held(t)) && lostAt == null) lostAt = i + 1; }
    await sleep(1500);
    assert(lostAt == null, 'with the CPU slowed six times the cursor left the box at letter ' + lostAt);
    const val = await boxValue(t);
    assert(val === q, 'with the CPU slowed six times the box holds ' + JSON.stringify(val));
    const rows = await t.eval(rowsExpr('a.st-row'));
    assert(rows.length >= 20 && rows.every((r) => norm(r).indexOf(q) >= 0), 'the list under it: ' + rows.length + ' rows, e.g. ' + JSON.stringify(rows[0]));
  } finally { await t.throttle(1); }
});

check('the Store catalogue puts the part whose whole name was typed first, then the names that begin with it: "air filter" brings the plain "Air Filter", the last part on the shelf, to the top', async () => {
  const t = BOXES[0].t;
  await aim(t, BOXES[0].box, 'the catalogue search');
  for (let i = 0; i < 12; i++) await t.key('Backspace', 'Backspace', 8);
  await sleep(500);
  await t.type('air filter', 120);
  await t.waitFor('(document.querySelector(\'[data-field="stSearch"]\') || {}).value === "air filter"', 5000, 'all ten letters in the box');
  await sleep(800);
  // By part: the plain "Air Filter" is p-f-2401, the shelf's last; the first name that begins with the words is
  // "Air filter 0001", p-f-0003.
  const ids = await t.eval('Array.prototype.filter.call(document.querySelectorAll("a.st-row"), function(e){ return e.getClientRects().length > 0; }).map(function(e){ return e.getAttribute("data-open-part"); })');
  const rows = await t.eval(rowsExpr('a.st-row'));
  // What the page holds, said with a failure: the box, the parts of that name on this device, the catalogue's own order.
  const held = () => t.eval('JSON.stringify({ box: (document.querySelector(\'[data-field="stSearch"]\') || {}).value, parts: ((S.cache || {}).parts || []).length, last: (((S.cache || {}).parts || []).filter(function(p){ return p.id === "p-f-2401"; })[0] || {}).name || null, sync: (function(){ try { var i = Sync.info(); return { complete: i.complete, status: i.status, pending: i.pending }; } catch (e) { return null; } })(), plain: ((S.cache || {}).parts || []).filter(function(p){ return String(p.name || "").trim().toLowerCase() === "air filter"; }).length,'
    + ' order: (window.Store && Store.catalogueRows) ? Store.catalogueRows((S.cache || {}).parts || [], "air filter", "all", {}).slice(0, 2).map(function(p){ return p.name; }) : "no Store.catalogueRows" })');
  assert(ids.length >= 20, 'the catalogue drew ' + ids.length + ' rows for "air filter"');
  if (ids[0] !== 'p-f-2401' || ids[1] !== 'p-f-0003') {
    fail('the first rows are ' + JSON.stringify(rows.slice(0, 2)) + ' (' + ids.slice(0, 2).join(', ') + '), not the plain "Air Filter" (p-f-2401) and then "Air filter 0001" (p-f-0003)'
      + (ids.indexOf('p-f-2401') >= 0 ? '' : '; the plain one is not among the ' + ids.length + ' rows drawn') + '; the page holds ' + (await held()));
  }
  for (let i = 0; i < 12; i++) await t.key('Backspace', 'Backspace', 8);
  await sleep(400);
});

check('Fuel & tyres, Pieces: every piece can be reached past the first 200 -- "Show 40 more" brings the other 40 of the 240', async () => {
  const b = BOXES.filter((x) => /^Fuel & tyres, Pieces/.test(x.name))[0];
  const t = b.t;
  assert(await t.eval('!!(' + b.box + ')'), 'the Pieces tab has no search box');
  await aim(t, b.box, 'the Pieces search');
  for (let i = 0; i < 12; i++) await t.key('Backspace', 'Backspace', 8);
  await sleep(800);
  const n1 = (await t.eval(rowsExpr('.ft-piece'))).length;
  const cap = await t.eval('(function(){ var e = document.querySelector(".ft-cap"); return e ? e.textContent : ""; })()');
  assert(n1 === 200 && /200 of 240/.test(cap), n1 + ' pieces drawn, and the list says ' + JSON.stringify(cap));
  await t.pressFor('[data-act="ftPiecesMore"]', 'document.querySelectorAll(".ft-piece").length > 200', 'Show more');
  const n2 = (await t.eval(rowsExpr('.ft-piece'))).length;
  const more = await t.eval('!!document.querySelector(\'[data-act="ftPiecesMore"]\')');
  assert(n2 === 240 && !more, 'after Show more: ' + n2 + ' pieces drawn' + (more ? ', and Show more is still there' : ''));
});

check('Jobs, Completed: the card closed last is first, and every card can be reached past the first 200', async () => {
  const t = BOXES[4].t;
  if (await t.eval('!!(' + BOXES[4].box + ')')) {
    await aim(t, BOXES[4].box, 'the Jobs search');
    for (let i = 0; i < 12; i++) await t.key('Backspace', 'Backspace', 8);
    await sleep(500);
  }
  await t.pressFor('[data-filter="done"]', '!!document.querySelector(\'[data-filter="done"][aria-selected="true"]\')', 'the Completed tab');
  await sleep(600);
  const first = await t.eval('(function(){ var e = document.querySelector(".jb-list [data-card]"); return e ? e.getAttribute("data-card") : null; })()');
  assert(first === 'j-f-done-001', 'the first card on Completed is ' + first + ', not the one closed last (j-f-done-001)');
  const n1 = (await t.eval(rowsExpr('.jb-list [data-card]'))).length;
  assert(n1 === 200, n1 + ' cards drawn before Show more');
  await t.pressFor('[data-act="jobsMore"]', 'document.querySelectorAll(".jb-list [data-card]").length > 200', 'Show more');
  const all = await t.eval('Array.prototype.map.call(document.querySelectorAll(".jb-list [data-card]"), function(e){ return e.getAttribute("data-card"); })');
  assert(all.length === 230 && all[229] === 'j-f-done-230', 'after Show more: ' + all.length + ' cards, the last ' + all[all.length - 1]);
});

check('a new job card for a bus found by four characters of its number, by keyboard alone', async () => {
  const t = BOXES[4].t;
  await t.send('Page.bringToFront');
  /* From the top of the page, Tab to the New job card button, as a person at a PC with no mouse would: a press on the
   * screen's title (nothing to focus there) leaves the cursor nowhere, and Tab starts from the top. */
  await t.pressFor('[data-filter="open"]', '!!document.querySelector(\'[data-filter="open"][aria-selected="true"]\')', 'the Open tab');
  await t.press('.apphead h1', 'the screen\'s title');
  let on = false;
  for (let i = 0; i < 10 && !on; i++) { await t.tab(); on = await t.eval('!!(document.activeElement && document.activeElement.getAttribute("data-act") === "jobNew")'); }
  assert(on, 'ten presses of Tab from the top never reached New job card');
  await t.enter();
  await t.waitFor('!!document.querySelector(\'dialog.ov-sheet[open] [data-picker="jbBus"]\')', 8000, 'the new-card sheet');
  await sleep(300);
  const inBox = await t.eval('!!(document.activeElement && document.activeElement.hasAttribute("data-pk-q") && document.activeElement.closest(\'[data-picker="jbBus"]\'))');
  assert(inBox, 'the cursor is not in the bus search when the sheet opens');
  const chosenFirst = await t.eval('document.querySelector(\'[data-picker="jbBus"]\').getAttribute("data-value")');
  assert(chosenFirst === '', 'a bus was chosen before anybody chose one: ' + chosenFirst);
  await t.type('4403', 150);
  await sleep(400);
  await t.enter();                                       // the only match
  await t.waitFor('document.querySelector(\'[data-picker="jbBus"]\').getAttribute("data-value") === "b-ar-03"', 5000, 'AR06 KA 4403 chosen');
  // Tab on to the fault, type it; Tab on to Save; Enter.
  let atFault = false;
  for (let i = 0; i < 6 && !atFault; i++) { await t.tab(); atFault = await t.eval('!!(document.activeElement && document.activeElement.getAttribute("data-field") === "problem")'); }
  assert(atFault, 'Tab never reached the fault box');
  await t.type('Horn not working', 40);
  let atSave = false;
  for (let i = 0; i < 8 && !atSave; i++) { await t.tab(); atSave = await t.eval('!!(document.activeElement && document.activeElement.getAttribute("data-act") === "jobNewSave")'); }
  assert(atSave, 'Tab never reached Save');
  await t.enter();
  await t.waitFor('Router.current().id === "jobcard"', 10000, 'the new card');
  const srv = await K.srvWait('the new card', () => K.srvRows('jobcards').filter((c) => c.busId === 'b-ar-03' && c.problem === 'Horn not working')[0], 40000);
  assert(srv && srv.status === 'open', 'the server holds ' + JSON.stringify(srv && { busId: srv.busId, status: srv.status }));
});

check('the Duty board\'s lookup: a bus found by typing and a date make Show pressable, and Show shows who was on it', async () => {
  const t = BOXES[7].t;                                  // the crew manager's tab with the board (its seat sheet closed first)
  await t.esc(); await sleep(400);
  if (await t.eval('!!document.querySelector("dialog.ov-confirm")')) await t.press('dialog.ov-confirm .ov-yes', 'Close it');
  await t.pressFor('[data-act="tab"][data-tab="lookup"]', '!!document.querySelector(".dt-look")', 'Who was on a bus');
  const box = 'document.querySelector(\'.dt-look [data-picker="dtLookBus"] [data-pk-q]\')';
  await t.waitFor('!!(' + box + ')', 5000, 'the lookup\'s bus search');
  await aim(t, box, 'the lookup\'s bus search');
  await t.type('AR06 KA 4402', 50);
  await sleep(300);
  await t.enter();
  await t.waitFor('document.querySelector(\'[data-picker="dtLookBus"]\').getAttribute("data-value") === "b-ar-02"', 4000, 'AR06 KA 4402 chosen');
  // The date as a person types it into the date box: the day, the month, the year.
  const d = new Date(Date.now() + 19800000);
  await t.pressEl('document.querySelector(".dt-look-date")', 'the date');
  await t.type(String(d.getUTCDate()).padStart(2, '0') + String(d.getUTCMonth() + 1).padStart(2, '0') + d.getUTCFullYear(), 80);
  await t.waitFor('document.querySelector(".dt-look-go").getAttribute("aria-disabled") !== "true"', 6000, 'with a bus and a date, Show is no longer greyed');
  await t.press('.dt-look-go', 'Show');
  await t.waitFor('!!document.querySelector(".dt-loglist") || (document.getElementById("app").innerText.indexOf("Nobody was recorded on that bus that day") >= 0)', 8000, 'what Show shows');
});

/* THE LOOKUP, WITH A CARD COMING IN WHILE IT IS FILLED IN (CI on 2f7fa3d, 27 Dec 2026). The check above went red once
 * in CI, about 8 suites at once: a bus chosen, a date typed, and Show still greyed, over a bus search drawn empty again.
 * The page had been drawn again 140 ms after the bus was chosen. Run 16 at once here it did the same on 5831185, and the
 * page said why: the job card the check before this one makes on the supervisor's device reached the crew manager's tab
 * (the crew manager holds job cards) while the bus was being typed; the redraw it brought waited for the bus search to
 * let go of the cursor (audit A4), and choosing the bus is what lets go of it, so the redraw landed 120 ms after the
 * choice. The lookup was drawn from the route, which holds a bus and a date only once Show has been pressed, so that
 * redraw took the bus away, and the press on the date landed where the date had been. Alone, the card comes in before
 * the lookup is opened. Here a card is made late on purpose, twice: while the bus is being typed, and after the date is
 * typed and the cursor has left it; each time the check waits until the crew manager's page holds the card and has been
 * drawn again. Red on every run while the lookup is drawn from the route alone, and not a race. */
async function lateCard(fault) {
  const t = BOXES[4].t;                                  // the supervisor's Jobs tab
  await t.send('Page.bringToFront');
  await go(t, 'jobs');
  await t.pressFor('[data-filter="open"]', '!!document.querySelector(\'[data-filter="open"][aria-selected="true"]\')', 'the Open tab');
  const q = 'document.querySelector(\'dialog.ov-sheet[open] [data-picker="jbBus"] [data-pk-q]\')';
  await t.pressFor('[data-act="jobNew"]', '!!(' + q + ')', 'New job card');
  await aim(t, q, 'the new card\'s bus search');
  await t.type('4404', 80);
  await sleep(300);
  await t.enter();
  await t.waitFor('document.querySelector(\'dialog.ov-sheet[open] [data-picker="jbBus"]\').getAttribute("data-value") === "b-ar-04"', 5000, 'AR06 KA 4404 chosen');
  await t.pressEl('document.querySelector(\'dialog.ov-sheet[open] [data-field="problem"]\')', 'the fault box');
  await t.type(fault, 40);
  await t.press('dialog.ov-sheet[open] [data-act="jobNewSave"]', 'Save');
  await K.srvWait('the card "' + fault + '"', () => K.srvRows('jobcards').filter((c) => c.problem === fault)[0], 40000);
}
// The crew manager's tab in front again; it asks the server on its next beat (4 s) or as it takes the focus.
const hasCard = (fault) => '!!(window.S && S.cache && (S.cache.jobcards || []).some(function (c) { return c && c.problem === ' + JSON.stringify(fault) + '; }))';
const LATE = '!!(document.querySelector(".dt-look") && document.querySelector(".dt-look").__late)';

check('the Duty board\'s lookup keeps the bus chosen and the date typed when a job card made on another device comes in while they are entered', async () => {
  const t = BOXES[7].t;                                  // the crew manager's tab that holds the lookup
  /* The crew manager's other tabs are closed first, as on the office PC with the app open once: the tabs of one device
   * share one copy, and a card one of them takes in is not drawn by the others, so with four open it was any one's. */
  for (const b of BOXES) if (b.dev === 'crew' && b.t !== t && !b.t.closed) { await b.t.send('Page.close'); b.t.closed = true; }
  await t.send('Page.bringToFront');
  // A lookup with nothing in it: to People and back to the Duty board on the nav (a press on the screen already on is
  // nothing, shell.js go), then Who was on a bus.
  await go(t, 'people');
  await go(t, 'duty');
  await t.pressFor('[data-act="tab"][data-tab="lookup"]', '!!document.querySelector(".dt-look") && !(Router.current().params || {}).bus', 'Who was on a bus');
  const pk = 'document.querySelector(\'.dt-look [data-picker="dtLookBus"]\')';
  const box = 'document.querySelector(\'.dt-look [data-picker="dtLookBus"] [data-pk-q]\')';
  await t.waitFor('!!(' + box + ')', 5000, 'the lookup\'s bus search, empty');
  await aim(t, box, 'the lookup\'s bus search');
  await t.type('AR06 KA 44', 50);
  // The one thing written into the page: a mark on the lookup, which a redraw does not carry over.
  await t.eval('document.querySelector(".dt-look").__late = true');

  // 1. The card comes in while the bus is being typed: its redraw waits for the box (audit A4).
  await lateCard('Mirror loose, late 1');
  await t.send('Page.bringToFront');
  await t.waitFor(hasCard('Mirror loose, late 1'), 30000, 'the card "Mirror loose, late 1" on the crew manager\'s page');
  await sleep(500);                                      // a redraw that did not wait would have landed by now (120 ms)
  assert(await t.eval(LATE + ' && document.activeElement === ' + box), 'a card that came in drew the page again under the bus search,'
    + ' which has the cursor (audit A4)' + await t.state(Date.now() - 5000, null));
  await t.type('05', 50);
  await sleep(300);
  await t.enter();                                       // the only match: AR06 KA 4405, and the cursor leaves the box
  // The cursor on the screen's title, where there is nothing to focus: whatever was waiting for a field to let go has now.
  await t.press('.apphead h1', 'the screen\'s title');
  await t.waitFor('!' + LATE, 8000, 'the page drawn again, once the bus search had let go of the cursor');
  const bus1 = await t.eval(pk + '.getAttribute("data-value")');
  assert(bus1 === 'b-ar-05', 'a card came in while the bus was being typed, and the redraw it brought, once the bus was chosen, took the bus away:'
    + ' the bus search holds ' + JSON.stringify(bus1) + await t.state(Date.now() - 10000, null));

  // 2. The date typed, the cursor out of it, and a second card comes in.
  const d = new Date(Date.now() + 19800000);
  const ymd = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  await t.pressEl('document.querySelector(".dt-look-date")', 'the date');
  await t.type(String(d.getUTCDate()).padStart(2, '0') + String(d.getUTCMonth() + 1).padStart(2, '0') + d.getUTCFullYear(), 80);
  await t.waitFor('document.querySelector(".dt-look-date").value === ' + JSON.stringify(ymd), 4000, 'the date in its box');
  await t.press('.apphead h1', 'the screen\'s title');
  await t.eval('document.querySelector(".dt-look").__late = true');
  await lateCard('Mirror loose, late 2');
  await t.send('Page.bringToFront');
  await t.waitFor(hasCard('Mirror loose, late 2') + ' && !' + LATE, 30000, 'the card "Mirror loose, late 2" on the crew manager\'s page, and the page drawn again');
  const after = JSON.parse(await t.eval('JSON.stringify({ bus: ' + pk + '.getAttribute("data-value"), date: document.querySelector(".dt-look-date").value,'
    + ' show: document.querySelector(".dt-look-go").getAttribute("aria-disabled") })'));
  assert(after.bus === 'b-ar-05' && after.date === ymd && after.show !== 'true', 'a second card came in after the date was typed, and the lookup did not keep'
    + ' what was in it: ' + JSON.stringify(after) + await t.state(Date.now() - 20000, null));
  await t.press('.dt-look-go', 'Show');
  await t.waitFor('!!document.querySelector(".dt-loglist") || (document.getElementById("app").innerText.indexOf("Nobody was recorded on that bus that day") >= 0)', 8000, 'what Show shows');
  const p = JSON.parse(await t.eval('JSON.stringify(Router.current().params)'));
  assert(p.bus === 'b-ar-05' && p.date === ymd, 'Show asked for something else: ' + JSON.stringify(p));
});

K.run({ independent: false });
