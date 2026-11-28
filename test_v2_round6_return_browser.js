/* Garage Saathi v2 -- round 6, sent back (evidence/round6-check/RETURN-ORDER.md), in a REAL Chrome against the REAL
 * server, on round 6's records shaped like the garage's own (test_v2_real_records_browser.js's FIXTURE and AFTER).
 * Run: node test_v2_round6_return_browser.js     Exits non-zero on any failure.
 *
 *   1. Point 1, Jobs: the supervisor opens Jobs from Today's "Standing in the yard: See all"; a search typed there
 *      narrows the list, and stays; a tab pressed there stays when another device's change arrives.
 *   2. Point 1 and small point 2, Store: the storekeeper opens Store from "Order these soon: See all (n)"; the list is
 *      named "Order these soon (n)"; a search typed there narrows the list, and stays when another device's change
 *      arrives.
 *   3. Point 1, Attention: the owner opens Attention from "What needs you: See all"; Safety pressed stays when
 *      another device's change arrives.
 *   4. Point 2: an Aadhaar number shown whole is masked when the person is opened again; shown again, then a sign-out
 *      and a crew manager signing in on the same page (no reload): masked, and no button to show or hide it.
 *   5. Point 3: the owner's "Repair cost, 30 days" is parts, labour and outside work on the cards of the 30 days, from
 *      the records, and not the running cost (diesel and all).
 *   6. Small point 1: "Find a person" says how many it found.
 *   7 to 10. Sent back a second time (evidence/round6-check/RETURN-ORDER-2.md): the count pressed again after the
 *      browser's own Back opens the count's list, whatever the person left there -- Jobs after a tab (7) and after a
 *      search (8), Attention after a tab (9), Store after a search (10). Red on 0c43280, where the second press made a
 *      new step at the position of the first, and the place was known by its position.
 *
 * ANOTHER DEVICE'S CHANGE is a record written through the test server's own push (S.push, its rules) as the owner, the
 * way another device's push arrives; this file asks for it with a small file in the run's folder, and waits until the
 * device under test has pulled it before it looks again. EVERY TOUCH ON THE DEVICE UNDER TEST IS REAL INPUT; the page
 * is only read. The server's database is read read-only.
 *
 * RED ON THE COMMIT ROUND 6 FIRST ENDED AT (1 to 6; for 7 to 10, the first return's 0c43280): git -C <worktree> archive 239db24 | tar -x -C <dir>, then from the worktree
 * V2R6R_ROOT=<dir> V2R6R_KEEPGOING=1 node test_v2_round6_return_browser.js. Knobs: V2R6R_PORT (8965 unless said: the
 * records' photo addresses carry the port; never 8766, never 8800-8919), V2R6R_ROOT, V2R6R_ONLY, V2R6R_KEEPGOING,
 * CHROME_BIN, PYTHON. No PIN is printed or kept (v2_browser_kit.js). Every heavy run goes through
 * ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh.
 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
process.env.V2R6R_PORT = process.env.V2R6R_PORT || '8965';
const fs = require('fs');
const path = require('path');
const { R, DAY } = require('./v2_real_records.js');
const ROUND6 = require('./test_v2_real_records_browser.js');     // its records only: the module returns when required

const ELSEWHERE = `
# ======== test_v2_round6_return_browser.js: another device's change, on request ========
import threading
R6R_DIR = os.path.dirname(pinfile)
def r6r_watch():
    done = set()
    while True:
        try:
            names = sorted(n for n in os.listdir(R6R_DIR) if n.startswith("r6r-push-") and n.endswith(".json"))
        except Exception:
            names = []
        for n in names:
            if n in done:
                continue
            done.add(n)
            try:
                spec = json.load(open(os.path.join(R6R_DIR, n)))
                c = S.db()
                try:
                    r = c.execute("SELECT data FROM records WHERE store=? AND id=?", (spec["store"], spec["id"])).fetchone()
                finally:
                    c.close()
                d = json.loads(r[0]) if r else {}
                d.update(spec.get("patch") or {})
                d["id"] = spec["id"]
                d["updatedAt"] = int(time.time() * 1000)
                who = row(spec.get("by") or "u-owner")
                out = S.push([{"store": spec["store"], "id": spec["id"], "data": d, "updatedAt": d["updatedAt"]}],
                             {"id": who[0], "name": who[1], "role": who[2]})
                json.dump(out, open(os.path.join(R6R_DIR, n.replace("r6r-push-", "r6r-done-")), "w"))
            except Exception as e:
                json.dump({"error": str(e)}, open(os.path.join(R6R_DIR, n.replace("r6r-push-", "r6r-done-")), "w"))
        time.sleep(0.2)
threading.Thread(target=r6r_watch, daemon=True).start()
`;

const kit = require('./v2_browser_kit.js');
const K = kit({ prefix: 'V2R6R', tag: 'r6r', root: __dirname, pinUsers: ['u-owner', 'u-sup', 'u-store'],
  fixture: ROUND6.FIXTURE, after: ROUND6.AFTER + ELSEWHERE });
const { check, device, signIn, go, sleep, assert, fail, inSheet } = K;

const D = {};
const LOGINS = { own: ['owner', () => 'u-owner'], sup: ['supervisor', () => 'u-sup'], st: ['store', () => 'u-store'],
                 crew: ['crewmanager', () => K.idOf('crew')] };
async function dev(key) {
  if (D[key]) return D[key];
  const t = await device(key);
  await signIn(t, LOGINS[key][0], LOGINS[key][1]());
  D[key] = t;
  return t;
}

const pf = (fn, ...args) => '(' + fn.toString() + ')(' + args.map((a) => JSON.stringify(a)).join(', ') + ')';
async function settle(t, expr, what, ms) {
  const end = Date.now() + (ms || 30000);
  let last = null, same = 0;
  for (;;) {
    let v;
    try { v = await t.eval(expr); } catch (e) { v = null; }
    const k = v == null ? null : JSON.stringify(v);
    if (k !== null && k === last) { if (++same >= 4) return v; } else { same = 0; last = k; }
    if (Date.now() > end) fail('[' + t.tag + '] ' + what + ' never settled; the last read was ' + (last || '(nothing drawn)'));
    await sleep(250);
  }
}

/* Another device's change: a record written on the server through its own push, as the owner (a new record, or
 * fields of one). Then, on the device under test: the screen as drawn now is marked (an expando on an element the
 * frame replaces when it draws the screen again: read-only to the app); the change is waited for in the device's copy,
 * and then for the screen to be DRAWN AGAIN -- a change that draws nothing again tests nothing, and the first version
 * of this check passed on the broken commit for exactly that reason -- and 1.5 s more, as the audit looked. */
let pushes = 0;
async function elsewhere(t, rec, pulled, drawnSel) {
  await t.eval('(function(){ var e = document.querySelector(' + JSON.stringify(drawnSel) + '); if (e) e.__r6rDrawn = 1; return !!e; })()');
  const n = ++pushes;
  const file = path.join(K.DATA, 'r6r-push-' + String(n).padStart(3, '0') + '.json');
  fs.writeFileSync(file, JSON.stringify(Object.assign({ by: 'u-owner' }, rec)));
  const done = file.replace('r6r-push-', 'r6r-done-');
  await K.srvWait('the change from elsewhere on the server', () => fs.existsSync(done), 20000);
  const out = JSON.parse(fs.readFileSync(done, 'utf8'));
  if (out.error || (out.refused && out.refused.length)) fail('the change from elsewhere was refused: ' + JSON.stringify(out));
  await t.waitFor(pulled, 60000, 'the device to pull the change from elsewhere');
  await t.waitFor('(function(){ var e = document.querySelector(' + JSON.stringify(drawnSel) + '); return !e || !e.__r6rDrawn; })()', 20000,
    'the screen to be drawn again with the change from elsewhere (without it this check proves nothing)');
  await sleep(1500);
}
const now = () => Date.now();
// A job card made on another device, as the app makes one (the fields the old app writes; status open, no mechanic).
const newCard = (id, problem) => ({ store: 'jobcards', id: id, patch: { busId: R.buses.b1, problem: problem, priority: 'medium',
  status: 'open', enterAt: now(), createdAt: now(), assignees: [], assignedTo: null, partsUsed: [], partRequests: [],
  beforePhotos: [], afterPhotos: [], labourHours: 0 } });
const inCopy = (store, id) => '(S.cache.' + store + ' || []).some(function (r) { return r && r.id === ' + JSON.stringify(id) + '; })';

/* Today's "See all (n)" on the card with that title: the element, for a press. */
function seeAllOf(title) {
  var cards = document.querySelectorAll('#app section.card');
  for (var i = 0; i < cards.length; i++) {
    var h = cards[i].querySelector('h3');
    if (h && h.textContent.trim() === title) return cards[i].querySelector('a.today-all');
  }
  return null;
}
async function fromCount(t, title, screen) {
  await go(t, 'today');
  await t.waitFor(pf(function (x) { var cards = document.querySelectorAll('#app section.card'); for (var i = 0; i < cards.length; i++) { var h = cards[i].querySelector('h3'); if (h && h.textContent.trim() === x) return !!cards[i].querySelector('a.today-all'); } return false; }, title),
    30000, 'Today\'s "' + title + '" with its See all');
  const n = await t.eval(pf(function (x) { var cards = document.querySelectorAll('#app section.card'); for (var i = 0; i < cards.length; i++) { var h = cards[i].querySelector('h3'); if (h && h.textContent.trim() === x) { var a = cards[i].querySelector('a.today-all'); var m = /\(([\d,]+)\)/.exec(a.textContent); return m ? Number(m[1].replace(/,/g, '')) : null; } } return null; }, title));
  await t.pressEl(pf(seeAllOf, title), '"' + title + '": See all');
  await t.waitFor('window.Router && Router.current().id === ' + JSON.stringify(screen), 8000, screen + ' from "' + title + '"');
  await sleep(600);
  return n;
}
async function typeInto(t, sel, text) {
  await t.pressEl('document.querySelector(' + JSON.stringify(sel) + ')', sel);
  await t.type(text, 40);
  await sleep(900);
}

/* ======================================================================================================== */

check('1. point 1, Jobs from "Standing in the yard: See all": a search narrows and stays; a tab pressed stays when another device\'s change arrives', async () => {
  const t = await dev('sup');
  await fromCount(t, 'Standing in the yard', 'jobs');
  const rows = () => t.eval('Array.prototype.map.call(document.querySelectorAll("#app .jb-list [data-card]"), function (e) { return e.textContent; })');
  const before = await settle(t, pf(function () { var l = document.querySelectorAll('#app .jb-list [data-card]'); return l.length ? l.length : null; }), 'the Open list');
  await typeInto(t, '#app input[data-jb-find]', 'clutch');
  let after = await rows();
  const box = () => t.eval('(document.querySelector("#app input[data-jb-find]") || {}).value');
  assert(await box() === 'clutch', '[sup] the search box holds ' + JSON.stringify(await box()));
  assert(after.length >= 1 && after.length < before && after.every((x) => /clutch/i.test(x)),
    '[sup] typed "clutch" on the list a count opened: ' + before + ' rows before, ' + after.length + ' after, ' + JSON.stringify(after.slice(0, 3)));
  /* Another device's change (a new card that the search finds too): the search stays, and the new card is in it. The
   * person moves on from the box first (Tab): a background redraw never lands under a field that has the cursor (round
   * 2, audit A4), so with the cursor in the box the change would draw nothing again until they leave it. */
  await t.tab();
  await elsewhere(t, newCard('j-r6r-1', 'Test fault: clutch cable frayed'), inCopy('jobcards', 'j-r6r-1'), '#app .jb-tabs');
  after = await rows();
  assert(await box() === 'clutch' && after.length >= 1 && after.every((x) => /clutch/i.test(x)),
    '[sup] another device\'s change undid the search: the box holds ' + JSON.stringify(await box()) + ', ' + after.length + ' rows: ' + JSON.stringify(after.slice(0, 3)));
  assert(after.some((x) => /clutch cable frayed/.test(x)), '[sup] the new card from elsewhere is not in the searched list');
  // A tab pressed, then another device's change: the tab stays.
  await t.pressFor('#app [data-filter="done"]', '!!document.querySelector(\'#app [data-filter="done"][aria-selected="true"]\')', 'Completed');
  await elsewhere(t, newCard('j-r6r-2', 'Test fault: door handle loose'), inCopy('jobcards', 'j-r6r-2'), '#app .jb-tabs');
  const on = await t.eval('(document.querySelector(\'#app .jb-tabs [aria-selected="true"]\') || {}).getAttribute ? document.querySelector(\'#app .jb-tabs [aria-selected="true"]\').getAttribute("data-filter") : null');
  assert(on === 'done', '[sup] another device\'s change put the list back on ' + JSON.stringify(on) + ' after Completed was pressed');
});

check('2. point 1 and small point 2, Store from "Order these soon: See all (n)": the list is named so, and a search narrows and stays', async () => {
  const t = await dev('st');
  const n = await fromCount(t, 'Order these soon', 'store');
  const head = await settle(t, '((document.querySelector("#app h3.st-listh") || {}).textContent || "").trim() || null', 'the list\'s name', 15000).catch(() => null);
  assert(head === 'Order these soon (' + n + ')', '[st] the list a count of ' + n + ' opened is named ' + JSON.stringify(head));
  const rows = () => t.eval('Array.prototype.map.call(document.querySelectorAll("#app a.st-row"), function (e) { return e.textContent; })');
  const before = (await rows()).length;
  await typeInto(t, '#app input[data-field="stSearch"]', 'Wiper');
  let after = await rows();
  const box = () => t.eval('(document.querySelector("#app input[data-field=stSearch]") || {}).value');
  assert(after.length >= 1 && after.length < before && after.every((x) => /wiper/i.test(x)),
    '[st] typed "Wiper" on the list a count opened: ' + before + ' rows before, ' + after.length + ' after, ' + JSON.stringify(after.slice(0, 3)));
  // Another device's change (a new part, low and a wiper): the search stays, and the new part is in it. (Tab first: see 1.)
  await t.tab();
  await elsewhere(t, { store: 'parts', id: 'p-r6r-1', patch: { name: 'Test Wiper Arm', partNo: 'TWA-07', category: 'Test', unit: 'pc',
    unitCost: 120, reorderLevel: 3, qty: 1, supplier: '', warrantyMonths: 0, lifeMonths: 0 } }, inCopy('parts', 'p-r6r-1'), '#app .st-head');
  after = await rows();
  assert(await box() === 'Wiper' && after.length >= 1 && after.every((x) => /wiper/i.test(x)),
    '[st] another device\'s change undid the search: the box holds ' + JSON.stringify(await box()) + ', ' + after.length + ' rows: ' + JSON.stringify(after.slice(0, 3)));
  assert(after.some((x) => /Wiper Arm/.test(x)), '[st] the new part from elsewhere is not in the searched list');
});

check('3. point 1, Attention from "What needs you: See all": Safety pressed stays when another device\'s change arrives', async () => {
  const t = await dev('own');
  await fromCount(t, 'What needs you', 'attention');
  await t.pressFor('#app [data-act="filter"][data-f="safety"]', '!!document.querySelector(\'#app [data-f="safety"][aria-selected="true"]\')', 'Safety');
  await elsewhere(t, newCard('j-r6r-3', 'Test fault: seat torn'), inCopy('jobcards', 'j-r6r-3'), '#app .att-tabs');
  const on = await t.eval('(function(){ var e = document.querySelector(\'#app .att-tabs [aria-selected="true"]\'); return e ? e.getAttribute("data-f") : null; })()');
  assert(on === 'safety', '[own] another device\'s change put Attention back on ' + JSON.stringify(on) + ' after Safety was pressed');
});

/* ---------- sent back a second time: Back, and the same count pressed again (7 to 10) ----------
 * Each: the count pressed on Today, what its list is then (the tab, the search box, the rows); the person changes it
 * (a tab, or a search typed); the BROWSER'S OWN Back (t.back: chrome.tabs.goBack, the Back button's own call) to
 * Today; the same count pressed again: the list must be the count's again, as it was the first time. */
async function backToToday(t) {
  const said = await t.back();
  await t.waitFor('window.Router && Router.current().id === "today"', 8000, 'Today after the browser\'s Back (it said ' + JSON.stringify(said) + ')');
  await sleep(600);
}
const jobsView = (t) => t.eval('(function(){ var on = document.querySelector(\'#app .jb-tabs [aria-selected="true"]\'); var box = document.querySelector("#app input[data-jb-find]");'
  + ' return { tab: on ? on.getAttribute("data-filter") : null, box: box ? box.value : null, rows: document.querySelectorAll("#app .jb-list [data-card]").length }; })()');

check('7. sent back twice, Jobs: the count, Completed pressed, the browser\'s Back, the count again: the count\'s own list', async () => {
  const t = await dev('sup');
  await fromCount(t, 'Standing in the yard', 'jobs');
  await settle(t, pf(function () { var l = document.querySelectorAll('#app .jb-list [data-card]'); return l.length ? l.length : null; }), 'the list the count opened');
  const first = await jobsView(t);
  await t.pressFor('#app [data-filter="done"]', '!!document.querySelector(\'#app [data-filter="done"][aria-selected="true"]\')', 'Completed');
  await backToToday(t);
  await fromCount(t, 'Standing in the yard', 'jobs');
  const again = await settle(t, '(function(){ var on = document.querySelector(\'#app .jb-tabs [aria-selected="true"]\'); var box = document.querySelector("#app input[data-jb-find]");'
    + ' return { tab: on ? on.getAttribute("data-filter") : null, box: box ? box.value : null, rows: document.querySelectorAll("#app .jb-list [data-card]").length }; })()', 'the list the count opened again');
  assert(again.tab === first.tab && again.rows === first.rows,
    '[sup] the count pressed again after Back opened ' + JSON.stringify(again) + '; the first time it opened ' + JSON.stringify(first) + ' (the tab the person left there came back)');
});

check('8. sent back twice, Jobs: the count, a search typed, the browser\'s Back, the count again: the count\'s own list, the box empty', async () => {
  const t = await dev('sup');
  await fromCount(t, 'Standing in the yard', 'jobs');
  await settle(t, pf(function () { var l = document.querySelectorAll('#app .jb-list [data-card]'); return l.length ? l.length : null; }), 'the list the count opened');
  const first = await jobsView(t);
  await typeInto(t, '#app input[data-jb-find]', 'clutch');
  const typed = await jobsView(t);
  assert(typed.box === 'clutch' && typed.rows < first.rows, '[sup] the search did not narrow the list (' + JSON.stringify(typed) + '): nothing to measure');
  await backToToday(t);
  await fromCount(t, 'Standing in the yard', 'jobs');
  const again = await settle(t, '(function(){ var on = document.querySelector(\'#app .jb-tabs [aria-selected="true"]\'); var box = document.querySelector("#app input[data-jb-find]");'
    + ' return { tab: on ? on.getAttribute("data-filter") : null, box: box ? box.value : null, rows: document.querySelectorAll("#app .jb-list [data-card]").length }; })()', 'the list the count opened again');
  assert(again.box === '' && again.tab === first.tab && again.rows === first.rows,
    '[sup] the count pressed again after Back opened ' + JSON.stringify(again) + '; the first time ' + JSON.stringify(first) + ' (the search the person left there came back)');
});

check('9. sent back twice, Attention: the count, Safety pressed, the browser\'s Back, the count again: the count\'s own tab', async () => {
  const t = await dev('own');
  await fromCount(t, 'What needs you', 'attention');
  const tabNow = () => t.eval('(function(){ var e = document.querySelector(\'#app .att-tabs [aria-selected="true"]\'); return e ? e.getAttribute("data-f") : null; })()');
  const first = await settle(t, '(function(){ var e = document.querySelector(\'#app .att-tabs [aria-selected="true"]\'); return e ? e.getAttribute("data-f") : null; })()', 'Attention\'s tab');
  assert(first !== 'safety', '[own] the count already opened Safety: nothing to measure');
  await t.pressFor('#app [data-act="filter"][data-f="safety"]', '!!document.querySelector(\'#app [data-f="safety"][aria-selected="true"]\')', 'Safety');
  await backToToday(t);
  await fromCount(t, 'What needs you', 'attention');
  await sleep(600);
  const again = await tabNow();
  assert(again === first, '[own] the count pressed again after Back opened Attention on ' + JSON.stringify(again) + '; the first time on ' + JSON.stringify(first));
});

check('10. sent back twice, Store: the count, a search typed, the browser\'s Back, the count again: the count\'s own list, named, the box empty', async () => {
  const t = await dev('st');
  const n = await fromCount(t, 'Order these soon', 'store');
  const view = '(function(){ var h = document.querySelector("#app h3.st-listh"); var box = document.querySelector("#app input[data-field=stSearch]");'
    + ' return { head: h ? h.textContent.trim() : null, box: box ? box.value : null, rows: document.querySelectorAll("#app a.st-row").length }; })()';
  const first = await settle(t, view, 'the list the count opened');
  assert(first.head === 'Order these soon (' + n + ')', '[st] the list is named ' + JSON.stringify(first.head) + ': nothing to measure');
  await typeInto(t, '#app input[data-field="stSearch"]', 'Wiper');
  const typed = await t.eval(view);
  assert(typed.box === 'Wiper' && typed.rows < first.rows, '[st] the search did not narrow the list (' + JSON.stringify(typed) + '): nothing to measure');
  await backToToday(t);
  await fromCount(t, 'Order these soon', 'store');
  const again = await settle(t, view, 'the list the count opened again');
  assert(again.head === first.head && again.box === '' && again.rows === first.rows,
    '[st] the count pressed again after Back opened ' + JSON.stringify(again) + '; the first time ' + JSON.stringify(first) + ' (the search the person left there came back)');
});

const AAD_WHOLE = R.aadhaar, AAD_MASKED = 'XXXX XXXX ' + R.aadhaar.replace(/\D/g, '').slice(-4);
async function openAadhaarPerson(t) {
  await go(t, 'people');
  if (await t.eval('!!document.querySelector("#app .pe-back")')) {
    await t.pressFor('#app .pe-back', '!document.querySelector("#app .pe-detail")', 'back to the list');
  }
  await t.pressEl('document.querySelector("#app .pe-find input")', 'Find a person');
  const v = await t.eval('(document.querySelector("#app .pe-find input") || {}).value || ""');
  for (let i = 0; i < v.length; i++) await t.key('Backspace', 'Backspace', 8);
  await t.type('Test Conductor Aadhaar', 30);
  await sleep(800);
  await t.pressFor('#app .pe-list [data-person="' + R.crew.aadhaar + '"]', '!!document.querySelector("#app .pe-detail")', 'Test Conductor Aadhaar');
  return settle(t, '((document.querySelector("#app .pe-detail") || {}).innerText || "").indexOf("Aadhaar") >= 0 ? document.querySelector("#app .pe-detail").innerText : null', 'the person\'s page', 15000);
}

check('4. point 2: an Aadhaar number shown whole is masked when the person is opened again, and for the next login on the page', async () => {
  const t = await device('aad');
  await signIn(t, 'owner', 'u-owner');
  let text = await openAadhaarPerson(t);
  assert(text.indexOf(AAD_MASKED) >= 0 && text.indexOf(AAD_WHOLE) < 0, '[aad] the number does not open masked');
  await t.press('#app [data-act="peShowNum"]', 'Show full number');
  await t.waitFor('document.querySelector("#app .pe-detail").innerText.indexOf(' + JSON.stringify(AAD_WHOLE) + ') >= 0', 6000, 'the number shown whole');
  // Back to the list, and the person opened again.
  await t.pressFor('#app .pe-back', '!document.querySelector("#app .pe-detail")', 'back to the list');
  await t.pressFor('#app .pe-list [data-person="' + R.crew.aadhaar + '"]', '!!document.querySelector("#app .pe-detail")', 'Test Conductor Aadhaar again');
  text = await settle(t, '((document.querySelector("#app .pe-detail") || {}).innerText || "") || null', 'the person again');
  assert(text.indexOf(AAD_WHOLE) < 0 && text.indexOf(AAD_MASKED) >= 0, '[aad] opened again, the number is still whole');
  // Shown again; the owner signs out and a crew manager signs in on the same page.
  await t.press('#app [data-act="peShowNum"]', 'Show full number');
  await t.waitFor('document.querySelector("#app .pe-detail").innerText.indexOf(' + JSON.stringify(AAD_WHOLE) + ') >= 0', 6000, 'the number shown whole again');
  await go(t, 'me');
  await t.press('[data-act="meSignOut"]', 'Sign out');
  await t.waitFor('!!document.querySelector("dialog.ov-confirm[open]")', 6000, 'the sign-out question');
  await t.press('dialog.ov-confirm .ov-yes', 'Sign out, yes');
  await t.waitFor('!!document.querySelector(\'[data-act="role"]\')', 15000, 'the sign-in screen');
  await signIn(t, 'crewmanager', K.idOf('crew'), { goto: false });
  text = await openAadhaarPerson(t);
  const btn = await t.eval('!!document.querySelector(\'#app [data-act="peShowNum"]\')');
  assert(text.indexOf(AAD_WHOLE) < 0 && text.indexOf(AAD_MASKED) >= 0, '[aad] the crew manager who signed in next sees the number whole');
  assert(!btn, '[aad] the crew manager is offered a button to show or hide the number');
});

/* What the records say the repair cost is: on every card entered in the 30 days, its priced part lines and any priced
 * ledger issue past what the card shows, its labour hours at the garage's rate, and its outside cost -- the old app's
 * costLast30 (jobCost: parts, labour, outside). And the running cost, the same plus diesel and AdBlue. */
const ymd = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function repairExpect(days) {
  const now = Date.now(), lo = now - days * DAY, loY = ymd(lo), hiY = ymd(now);
  const live = (r) => r && !r._deleted;
  const garage = K.srvRec('meta', 'garage');
  const rate = garage && typeof garage.labourRate === 'number' ? garage.labourRate : 0;
  const fleet = new Set(K.srvRows('buses').filter(live).map((b) => String(b.id)));
  const cards = K.srvRows('jobcards').filter((j) => live(j) && fleet.has(String(j.busId))).filter((j) => {
    const d = typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate) ? j.jobDate.slice(0, 10) : ymd(j.enterAt != null ? j.enterAt : j.createdAt);
    return d >= loY && d <= hiY;
  });
  let parts = 0, hours = 0, outside = 0, fuel = 0;
  const ids = new Set(cards.map((j) => String(j.id))), led = {};
  K.srvRows('ledger').forEach((l) => {
    if (!live(l) || l.type !== 'out' || l.jobId == null || !ids.has(String(l.jobId)) || !(Number(l.qty) > 0)) return;
    const k = l.jobId + '|' + l.partId + '|' + (l.reused ? 'r' : 'n');
    const e = led[k] || (led[k] = { qty: 0, cost: 0, unknown: false });
    e.qty += Number(l.qty);
    if (typeof l.unitCost === 'number') e.cost += Number(l.qty) * l.unitCost; else e.unknown = true;
  });
  cards.forEach((j) => {
    const got = {};
    (j.partsUsed || []).forEach((line) => {
      const k = j.id + '|' + line.partId + '|' + (line.reused ? 'r' : 'n');
      const g = got[k] || (got[k] = { qty: 0, cost: 0 });
      g.qty += Number(line.qty) || 0; g.cost += Number(line.cost) || 0;
      parts += Number(line.cost) || 0;
    });
    Object.keys(led).filter((k) => k.indexOf(j.id + '|') === 0).forEach((k) => {
      const g = got[k] || { qty: 0, cost: 0 };
      if (led[k].qty - g.qty > 1e-9 && !led[k].unknown) parts += Math.max(0, led[k].cost - g.cost);
    });
    hours += Number(j.labourHours) || 0;
    outside += Number(j.externalCost) || 0;
  });
  if (K.srvRows('components').filter(live).length) fail('the records now hold rotables: work the outside cost out again');
  K.srvRows('fuel').concat(K.srvRows('def')).forEach((r) => {
    if (live(r) && typeof r.at === 'number' && r.at >= lo && r.at <= now && typeof r.cost === 'number') fuel += r.cost;
  });
  const repair = Math.round(parts) + Math.round(hours * rate) + Math.round(outside);
  return { repair, fuel: Math.round(fuel), parts: Math.round(parts), labour: Math.round(hours * rate), outside: Math.round(outside) };
}
const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');

check('5. point 3: the owner\'s "Repair cost, 30 days" is parts, labour and outside work, not the running cost', async () => {
  const t = await dev('own');
  await go(t, 'today');
  const want = repairExpect(30);
  console.log('        the records, 30 days: parts ' + rupees(want.parts) + ', labour ' + rupees(want.labour) + ', outside ' + rupees(want.outside)
    + ' = ' + rupees(want.repair) + '; diesel and AdBlue ' + rupees(want.fuel));
  assert(want.fuel > 0, 'the records hold no diesel in the 30 days, so this check could not tell the two figures apart');
  const tile = await settle(t, pf(function () {
    var k = Array.prototype.filter.call(document.querySelectorAll('#app .kpi'), function (e) { var l = e.querySelector('.kpi-l'); return l && l.textContent.trim() === 'Repair cost, 30 days'; })[0];
    if (!k || k.querySelector('.kpi-skel')) return null;
    var f = k.querySelector('.kpi-v .figure');
    return f && f.firstElementChild ? f.firstElementChild.textContent : null;
  }), 'the "Repair cost, 30 days" tile', 40000);
  console.log('        the tile: ' + tile);
  /* Beside it, what the old app's own tile gives on the same records: its labourRate, jobCost and costLast30, the
   * source text taken from app.js and run over the server's records (S.cache.jobs = the job cards, S.cache.garage =
   * the garage's settings). For the owner's note (round 6 returned, point 3), not a pass or fail. */
  try {
    const app = fs.readFileSync(path.join(K.ROOT, 'app.js'), 'utf8');
    const fn = (name) => { const m = new RegExp('\\nfunction ' + name + '\\([^)]*\\) \\{[\\s\\S]*?\\n\\}').exec(app); return m ? m[0] : ''; };
    const rate = (/const DEFAULT_LABOUR_RATE = (\d+)/.exec(app) || [])[1];
    const vm = require('vm');
    const ctx = vm.createContext({ S: { cache: { jobs: K.srvRows('jobcards').filter((j) => !j._deleted), garage: K.srvRec('meta', 'garage') } },
                                   DEFAULT_LABOUR_RATE: Number(rate), day: 86400000, Date: Date, Number: Number });
    vm.runInContext(fn('labourRate') + fn('jobCost') + fn('costLast30') + '; this.old = costLast30();', ctx);
    console.log('        the old app\'s costLast30() on the same records: ' + rupees(ctx.old) + ' (its window is closedAt || createdAt; parts from the card\'s lines only)');
  } catch (e) { console.log('        the old app\'s costLast30() could not be run here: ' + e.message); }
  assert(tile === rupees(want.repair), '[own] "Repair cost, 30 days" shows ' + tile + ', not the ' + rupees(want.repair)
    + ' of parts, labour and outside work (with diesel it would be about ' + rupees(want.repair + want.fuel) + ')');
});

check('6. small point 1: "Find a person" says how many it found', async () => {
  const t = await dev('own');
  await go(t, 'people');
  if (await t.eval('!!document.querySelector("#app .pe-back")')) await t.pressFor('#app .pe-back', '!document.querySelector("#app .pe-detail")', 'back to the list');
  await t.pressEl('document.querySelector("#app .pe-find input")', 'Find a person');
  const v = await t.eval('(document.querySelector("#app .pe-find input") || {}).value || ""');
  for (let i = 0; i < v.length; i++) await t.key('Backspace', 'Backspace', 8);
  await t.type('Test Conductor', 30);
  await sleep(900);
  const shown = await t.eval('document.querySelectorAll("#app .pe-list [data-person]").length');
  const line = await t.eval('((document.querySelector("#app .pe-count") || {}).textContent || "").trim()');
  assert(line === shown + ' found for Test Conductor.', '[own] the found line reads ' + JSON.stringify(line) + ' over ' + shown + ' rows');
});

K.run({ independent: true });
