/* Garage Saathi v2 -- ONE PRESS AFTER A SEARCH, on every page with a search of its own (round 7's branch; the audit's
 * look of 29 Nov: Store loses the first press in the live version and on this branch, Jobs on round 8's code).
 *
 * What a person does: types a word in a page's own search, leaves the cursor in the box, and presses one row it found,
 * once. A search box fires `change` when it loses the cursor, and it loses the cursor at that very press (the button
 * going down); a screen that draws its list again on that `change` puts a new row where the pressed one was before the
 * button comes up, and the press opens nothing. For each page this presses the page's own box, empties it and types
 * the words with real keys, waits 1.5 s, makes sure the cursor IS still in the box and the box holds the words, presses
 * the first row found once, and asks whether it did what it says within 3.5 s:
 *   Store         a part: its sheet; at desk, also a part's Issue on its row: the Issue sheet
 *   Jobs          open, and Completed: the card
 *   Buses         the bus           People   the person
 *   Reviews       the review (a sheet; at desk, the panel beside the list)
 *   Fuel & tyres  Pieces: a found piece's own first button, its sheet (the rows there are not buttons; the fills open
 *                 nothing and are not pressed); Gate passes (round 8): a found pass, its paper
 *   Duty          a seat's name list: a found name put in the seat (the sheet goes); tonight's list: a found bus ticked
 * A first press that does nothing is pressed again once, only to say which it was: a press lost (the second opens it)
 * or a row that does not open at all. Either way the stop fails.
 *
 * ONE TAB, AND THE CURSOR LOOKED AT BEFORE THE PRESS. Round 5's find check pressed a found part after typing into ten
 * boxes in ten tabs; a tab sent behind blurs its box, so that `change` and its redraw came long before the press, and
 * that check passed on the live version's fault. Here every page is visited in the one tab, and a stop whose box no
 * longer has the cursor, or no longer holds the words, when the press is due fails and says so. The words of each stop
 * differ from what its box held before (a `change` comes only for a box whose words changed), and that is checked too.
 *
 * Used by test_v2_one_press_desk_browser.js (a mouse, at 1366 x 768) and test_v2_one_press_phone_browser.js (a finger,
 * at 360 x 740, a phone's screen and touch: the press is a touch down and up at the row's middle, out of which the
 * browser makes its own tap). Both as the owner, who has every page.
 * RED ON 560b8a7 (round 7's tip before Store's fix): git archive 560b8a7 | tar -x -C <dir> && V2ONE_ROOT=<dir> node
 * test_v2_one_press_desk_browser.js. Knobs: V2ONE_ROOT, V2ONE_PORT, CHROME_BIN, PYTHON.
 * Every touch is real input (Input.dispatchMouseEvent / dispatchTouchEvent / dispatchKeyEvent); the page is only read.
 * No PIN is printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js).
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');

const FIXTURE = `
today = time.strftime('%Y-%m-%d', time.gmtime(time.time() + 19800))
for i in range(1, 13):
    rec("buses", "b-p-%02d" % i, {"regNo": "RJ14 PB %04d" % (1000 + i), "routeLabel": "Jaipur - Delhi", "status": "active",
                                  "odometer": 50000 + i * 10, "serviceIntervalKm": 10000})
PARTS = [("Hub seal", "HS"), ("Fan belt", "FB"), ("Brake pad", "BP")]
for n in range(1, 31):
    nm, ab = PARTS[(n - 1) % 3]
    k = (n - 1) // 3 + 1
    rec("parts", "p-p-%02d" % n, {"name": "%s %02d" % (nm, k), "partNo": "%s-%02d" % (ab, k), "qty": 6, "unit": "pc",
                                  "unitCost": 250, "reorderLevel": 2, "category": nm.split(" ")[0]})
for i in range(1, 9):
    rec("drivers", "c-d-%02d" % i, {"name": "Ramesh Sharma %02d" % i, "crewRole": "driver", "phone": "98290%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
for i in range(1, 5):
    rec("drivers", "c-c-%02d" % i, {"name": "Suresh Verma %02d" % i, "crewRole": "conductor", "phone": "98291%05d" % i,
                                    "status": "active", "busId": None, "driverSlot": None, "docs": {}})
rec("drivers", "c-imran", {"name": "Imranullah Khan", "crewRole": "driver", "phone": "9829200001", "status": "active",
                           "busId": None, "driverSlot": None, "docs": {}})
rec("nightlist", "nl-" + today, {"date": today, "buses": dict(("b-p-%02d" % i, {"running": True}) for i in range(1, 7)),
                                 "createdAt": now})
for i in range(1, 11):
    rec("components", "cmp-t-%02d" % i, {"kind": "tyre", "label": "Tyre FL", "serial": "MRF 7700 %02d" % i,
                                         "busId": "b-p-%02d" % i, "position": "FL", "state": "in-service", "history": []})
for k in range(1, 13):
    rec("jobcards", "j-p-done-%02d" % k, {"busId": "b-p-%02d" % k,
        "problem": ("Wiring fault %02d" % k) if k % 2 == 0 else ("Brake noise %02d" % k), "priority": "medium",
        "status": "done", "assignedTo": "u-m1", "assignees": [{"userId": "u-m1", "task": ""}],
        "enterAt": now - k * 3600000 - 7200000, "startAt": now - k * 3600000 - 5400000,
        "completeAt": now - k * 3600000 - 600000, "closedAt": now - k * 3600000, "closedBy": "u-sup",
        "beforePhotos": ["/uploads/p-%02d-b.jpg" % k], "afterPhotos": ["/uploads/p-%02d-a.jpg" % k],
        "partsUsed": [], "partRequests": [], "coreReturns": [], "createdAt": now - k * 3600000 - 7200000})
for k in range(1, 9):
    rec("jobcards", "j-p-open-%02d" % k, {"busId": "b-p-%02d" % k,
        "problem": ("Brake noise open %02d" % k) if k <= 5 else ("Wiring fault open %02d" % k), "priority": "medium",
        "status": "open", "assignedTo": None, "assignees": [], "enterAt": now - k * 600000, "startAt": None,
        "completeAt": None, "beforePhotos": [], "afterPhotos": [], "partsUsed": [], "partRequests": [],
        "coreReturns": [], "createdAt": now - k * 600000})
for k in range(1, 13):
    rec("fuel", "fl-p-%02d" % k, {"busId": "b-p-%02d" % k, "litres": 120, "cost": 11000, "odometer": 50000 + k * 300,
        "at": now - k * 1800000, "pump": "HP Ajmer Road", "place": "Jaipur", "full": True, "by": "u-sup"})
for k in range(1, 7):
    # Fuel & tyres, Gate passes (round 8): passes out with two vendors, so a vendor's name finds some and not all.
    rec("gatepasses", "gp-p-%02d" % k, {"no": "OJ-261129-P%03d" % k, "status": "out",
        "vendorName": "CoolAir Jaipur" if k % 2 == 0 else "Sharma Auto Electricals", "busId": "b-p-%02d" % k,
        "regNo": "RJ14 PB %04d" % (1000 + k), "unitName": "Alternator", "unitSerial": "ALT-%03d" % k,
        "issuedAt": now - k * 3600000})
REVIEWS = []
for k in range(1, 11):
    REVIEWS.append(("rv-p-%02d" % k, {"id": "rv-p-%02d" % k, "stars": 2 if k % 2 == 0 else 4,
        "comment": ("Seat belts missing in row %d" % k) if k % 2 == 0 else ("Driver was polite and on time %d" % k),
        "source": "Jaipur", "dest": "Delhi", "boardAt": today + " 21:30", "routeId": "r-p-1", "serviceId": "s-p-1",
        "updatedAt": now}))
`;
/* redBus reviews come from the server's own reader, not from a device (no role may push them), so the fixture writes
 * them into the server's database the way that reader does (as test_v2_find_browser.js does). */
const AFTER = `
c = S.db()
for rid, data in REVIEWS:
    rev = c.execute("SELECT COALESCE(MAX(rev),0) FROM records").fetchone()[0]
    S._upsert_record(c, "rbreviews", rid, data, now, rev)
c.commit()
c.close()
`;

/* Where the screen is, read from the page: the screen and what it was opened on, the sheet open (its title), whether
 * that is Store's Issue sheet, Reviews' panel beside the list (desk), and how many buses Duty's list has ticked. */
function whereInPage() {
  var c = (window.Router && window.Router.current && window.Router.current()) || {};
  var s = document.querySelector('dialog.ov-sheet[open]'), p = document.querySelector('.rv-panel');
  var title = s ? s.querySelector('.ov-title') : null;
  return JSON.stringify({
    route: c.id || null, params: JSON.stringify(c.params || null),
    sheet: s ? String((title && title.textContent) || '(a sheet)').trim().slice(0, 60) : null,
    issue: !!(s && s.querySelector('[data-sheet="issue"]')),
    panel: p ? String(p.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60) : null,
    ticked: document.querySelectorAll('input.dt-tick:checked').length
  });
}
const WHERE = '(' + whereInPage.toString() + ')()';
const KEYS = ['route', 'params', 'sheet', 'issue', 'panel', 'ticked'];
const changed = (a, b) => KEYS.some((k) => a[k] !== b[k]);
function said(a, b) {
  if (b.sheet !== a.sheet) return b.sheet ? 'a sheet ("' + b.sheet + '")' : 'the sheet went ("' + a.sheet + '")';
  if (b.route !== a.route) return 'the ' + b.route + ' screen';
  if (b.params !== a.params) return 'the ' + b.route + ' screen on ' + b.params;
  if (b.panel !== a.panel) return 'the panel beside the list ("' + String(b.panel).slice(0, 30) + '")';
  if (b.ticked !== a.ticked) return 'a tick (' + b.ticked + ' ticked, ' + a.ticked + ' before)';
  return 'nothing';
}
// Elements matching `sel` that are drawn (a row a search hid has no box), in the page's order.
const drawn = (sel) => '(function(){ var all = document.querySelectorAll(' + JSON.stringify(sel) + '), out = [];'
  + ' for (var i = 0; i < all.length; i++) { if (all[i].getClientRects().length) out.push(all[i]); } return out; })()';
const firstOf = (sel) => '(' + drawn(sel) + '[0] || null)';
const rowWords = (expr) => '(function(e){ if (!e) return ""; var r = (e.closest && (e.closest(".ft-piece") || e.closest(".v2row"))) || e;'
  + ' return String(r.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 48); })(' + expr + ')';

/* The pages, in the order visited. `ready` is what is pressed first to reach the box (a tab, a sheet), and `ok` what
 * the press must have done beyond moving the screen. Duty's tonight's list comes last: its ticks are not saved. */
/* Store opens on its Counter (the Store artboard: requests waiting, the shelf), which has no search; the catalogue, and
 * its box, is the next tab, pressed first. */
const CATALOGUE = { press: '[data-tab="catalogue"]', ok: '!!document.querySelector(\'[data-tab="catalogue"][aria-selected="true"]\')', what: 'the Catalogue tab' };
const STOPS = [
  { name: 'Store, a part', page: 'store', box: '[data-field="stSearch"]', words: 'Hub seal', rows: 'a.st-row',
    ready: CATALOGUE, ok: (w) => !!w.sheet && !w.issue },
  { name: 'Store, a part\'s Issue (desk)', desk: true, page: 'store', box: '[data-field="stSearch"]', words: 'Fan belt',
    rows: 'a.st-row [data-act="stIssuePart"]', ready: CATALOGUE, ok: (w) => w.issue },
  { name: 'Jobs, open', page: 'jobs', box: '[data-jb-find]', words: 'Brake noise', rows: '.jb-list [data-card]',
    ok: (w) => w.route === 'jobcard' },
  { name: 'Jobs, Completed', page: 'jobs', box: '[data-jb-find]', words: 'Wiring fault', rows: '.jb-list [data-card]',
    ready: { press: '[data-filter="done"]', ok: '!!document.querySelector(\'[data-filter="done"][aria-selected="true"]\')', what: 'Completed' },
    ok: (w) => w.route === 'jobcard' },
  { name: 'Buses', page: 'buses', box: '[data-bs-find]', words: 'RJ14 PB 100', rows: 'a.bs-row' },
  { name: 'People', page: 'people', box: '.pe-find input', words: 'Ramesh Sh', rows: '.pe-person' },
  { name: 'Reviews', page: 'reviews', box: '[data-rv-find]', words: 'seat belts', rows: '.rv-row' },
  { name: 'Fuel & tyres, Pieces (a found piece\'s own button)', page: 'fuel', box: '[data-ft-piecefind]', words: 'MRF 7700',
    rows: '.ft-piece .ft-pacts button',
    ready: { press: '[data-act="ftTab"][data-tab="pieces"]', ok: '!!document.querySelector("[data-ft-piecefind]")', what: 'Pieces' },
    ok: (w) => !!w.sheet },
  { name: 'Fuel & tyres, Gate passes (a found pass)', page: 'fuel', box: '[data-ft-passfind]', words: 'CoolAir', rows: '.ft-passrow',
    ready: { press: '[data-act="ftTab"][data-tab="passes"]', ok: '!!document.querySelector("[data-ft-passfind]")', what: 'Gate passes' },
    ok: (w) => !!w.sheet },
  { name: 'Duty, a seat\'s name list', page: 'duty', box: 'dialog.ov-sheet[open] .dt-sheet-search', words: 'Imranullah',
    rows: 'dialog.ov-sheet[open] .dt-person[data-free="yes"]',
    ready: { press: '[data-act="seat"][data-bus="b-p-02"][data-seat="d1"]', ok: '!!document.querySelector("dialog.ov-sheet[open] .dt-sheet-search")', what: 'Driver 1 of RJ14 PB 1002' } },
  { name: 'Duty, tonight\'s list (a found bus ticked)', page: 'duty', box: '.dt-search', words: 'RJ14 PB 100', rows: '.dt-pick',
    ready: { press: '[data-act="entry"]', ok: '!!document.querySelector(".dt-search")', what: 'tonight\'s list' } }
];

module.exports = function onePress(o) {
  const K = kit({ prefix: 'V2ONE', tag: o.tag, root: o.root, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER });
  const { check, device, signIn, go, sleep, assert } = K;
  const where = async (t) => JSON.parse(await t.eval(WHERE));

  /* ONE press: a mouse's button down and up at the element's middle, or a finger's touch down and up there. Nothing
   * else first (no tab brought to the front: there is one tab, and it is in front). Aimed as the kit's own presses are,
   * once the element stands still (t.aimed): Duty's name list slides 48 px up as it opens, and on a busy machine its
   * search box was read on the way and pressed 20 to 33 px below where it stood by then (2 runs of 14 at once). */
  async function pressOnce(t, expr, what) {
    const seen = await t.at(expr, what), p = (await t.aimed(expr)) || seen;
    if (!o.touch) { await t.pressAt(p); return; }
    await t.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: Math.round(p.x), y: Math.round(p.y) }] });
    await sleep(60);
    await t.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(150);
  }
  // Whatever a stop left open, closed by its own Close (not Escape: in a search box Escape empties the box).
  async function closeAll(t) {
    for (let i = 0; i < 4; i++) {
      const open = await t.eval('document.querySelector("dialog.ov-confirm[open] .ov-yes") ? "confirm" : (document.querySelector("dialog.ov-sheet[open] .ov-close") ? "sheet" : "")');
      if (!open) return;
      if (open === 'confirm') await t.press('dialog.ov-confirm[open] .ov-yes', 'Yes, close it');
      else await t.press('dialog.ov-sheet[open] .ov-close', 'the sheet\'s Close');
      await sleep(400);
    }
  }

  async function stop(t, s) {
    const box = 'document.querySelector(' + JSON.stringify(s.box) + ')';
    await go(t, s.page);
    if (s.ready) await t.pressFor(s.ready.press, s.ready.ok, s.ready.what);
    await t.waitFor('!!(' + box + ')', 10000, 'the search of ' + s.name);
    await pressOnce(t, box, 'the search of ' + s.name);
    await sleep(200);
    if (!(await t.eval('document.activeElement === (' + box + ')'))) throw new Error('pressing the search box did not put the cursor in it');
    const had = await t.eval('String((' + box + ').value || "")');
    if (had === s.words) throw new Error('the box held "' + s.words + '" already: no `change` would come, so nothing would be measured');
    if (had) { await t.key('End', 'End', 35); for (let i = 0; i < had.length; i++) await t.key('Backspace', 'Backspace', 8); }
    await t.type(s.words, 35);
    await sleep(1500);
    const pre = JSON.parse(await t.eval('JSON.stringify({ held: document.activeElement === (' + box + '), value: String(((' + box + ') || {}).value || ""),'
      + ' rows: ' + drawn(s.rows) + '.length, row: ' + rowWords(firstOf(s.rows)) + ' })'));
    if (!pre.held) throw new Error('the cursor left the box by itself before the press ("' + s.words + '" typed)');
    if (pre.value !== s.words) throw new Error('the box holds "' + pre.value + '", not the "' + s.words + '" typed');
    if (!pre.rows) throw new Error('"' + s.words + '" found no row');
    const w0 = await where(t);
    await pressOnce(t, firstOf(s.rows), 'the first row "' + s.words + '" found');
    let w1 = w0, ok = false;
    for (let i = 0; i < 14 && !ok; i++) { await sleep(250); w1 = await where(t); ok = changed(w0, w1) && (!s.ok || s.ok(w1, w0)); }
    let second = '';
    if (!ok && !changed(w0, w1) && (await t.eval(drawn(s.rows) + '.length > 0'))) {
      await pressOnce(t, firstOf(s.rows), 'the first row "' + s.words + '" found, a second time');
      let w2 = w1, moved = false;
      for (let i = 0; i < 14 && !moved; i++) { await sleep(250); w2 = await where(t); moved = changed(w1, w2); }
      second = moved ? said(w1, w2) : 'nothing either';
    }
    const r = { name: s.name, ok, line: s.name + ': typed "' + s.words + '" (' + pre.rows + ' found), the cursor still in the box; ONE press on "'
      + pre.row + '": ' + (ok ? 'opened ' + said(w0, w1) : changed(w0, w1) ? 'did the wrong thing, ' + said(w0, w1) : 'opened NOTHING')
      + (second ? '; a second press: ' + second : '') };
    await closeAll(t);
    return r;
  }

  check(o.name, async () => {
    const t = await device(o.tag);
    await t.send('Emulation.setDeviceMetricsOverride', { width: o.width, height: o.height, deviceScaleFactor: o.touch ? 2 : 1, mobile: !!o.touch });
    if (o.touch) await t.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await signIn(t, 'owner', 'u-owner');
    console.log('    (' + K.ROOT + ', at ' + o.width + ' x ' + o.height + (o.touch ? ', a finger' : ', a mouse') + ')');
    const res = [];
    for (const s of STOPS) {
      if (s.desk && o.touch) { console.log('    ' + s.name + ': not on a phone\'s row (at desk only)'); continue; }
      let r;
      try { r = await stop(t, s); } catch (e) {
        r = { name: s.name, ok: false, line: s.name + ': STOPPED, ' + String((e && e.message) || e).split('\n')[0].slice(0, 300) };
        await closeAll(t).catch(() => {});
      }
      console.log('    ' + r.line);
      res.push(r);
    }
    const bad = res.filter((r) => !r.ok);
    assert(!bad.length, bad.length + ' of ' + res.length + ' pages did not do it at the first press:\n' + bad.map((r) => r.line).join('\n'));
  });

  K.run({ independent: true });
};
