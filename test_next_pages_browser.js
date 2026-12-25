/* A page says what is true now, and a half-filled form is still there when what stood over it is gone: a real Chrome
 * against the real server, on the phone and at the office desk (app.js Pages, desk.js showTop).
 *
 * Real saves of 22 Dec 2026 showed both on the live build. A bus or a person is a page: drawn when it opens, and at the
 * desk drawn again as it had been when the sheet over it closed. A note was saved and the person still had "No notes yet";
 * a company, "Not recorded". And a form at the desk came back empty when another sheet had stood over it: ten lines of a
 * new driver, the question "Already in the crew bank?", back to correct the number, and nothing was there.
 *
 *   G1  a company, a paper, a policy, a job card saved from a bus's page, a name, a note, an incident and a paper from a person's:
 *       the page under the sheet says each of them when it is back. Phone and desk.
 *   G2  a change made elsewhere is on the page that is open, which stays scrolled to where it was; and with a form over
 *       the page, what is being typed in the form stays.
 *   G3  a page that has nothing new to say is not drawn: what stands on it is the same element as before.
 *   G4  the change comes while a row of the page is pressed: the row opens.
 *   G5  at the desk, a new person's form with "Already in the crew bank?" over it: every line is as it was typed when it is
 *       back, and Save sends them.
 *   G6  at the desk, a page scrolled down, a job card opened from it and closed: it stands where it was left.
 *   G7  what is searched for in a list, or chosen in a sheet, is the sheet's own, and it follows the records all the same:
 *       bills, suppliers and one supplier, parts running low and one part, tyres and parts on buses, gate passes and one
 *       pass, every job card and those of one bus, the workshop, a job card, who was on a bus, a person's paper. A change
 *       made elsewhere is on each while it is open, with the cursor in its search box, which stays the box it was: a word
 *       the phone's keyboard is still making goes on. With nothing new to say, a row stays the element it was.
 *   G8  a step that is filled in inside a sheet stays while the record under it changes: a new reorder level, the ticks of
 *       "Who is on it?"; and the sheet says the change when the step is over. One that is only read, a bill in its
 *       supplier's sheet, says it at once.
 *   G9  at the desk, with the cursor in the search box of the list, the page beside it says a change at once.
 *
 * Run: node test_next_pages_browser.js       (exits non-zero on any failure)
 * Env: NEXTPAGES_PORT  port for the server (default 8795; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTPAGES_ROOT  the tree under test, by default this one
 *
 * Every record is invented. No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the
 * suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTPAGES_ROOT || __dirname);
const PORT = Number(process.env.NEXTPAGES_PORT || 8795);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;

/* `w` keeps the phone's records and the desk's apart: both walks run at once, on one server */
const seed = (w, n) => `
c = S.db(); rev = S._base_rev(c); now = S.now_ms(); w = "${w}"
def put(store, id, r):
    global rev
    r = dict(r); r["id"] = w + id; rev = S._upsert_record(c, store, w + id, r, now, rev)
put("buses", "bus", {"regNo": "XX00 PG 000${n}", "model": "Test Coach", "status": "active", "odometer": 1000})
put("drivers", "drv", {"name": "Page Driver", "crewRole": "driver", "status": "active", "phone": "900000000${n}", "docs": {}, "busId": w + "bus", "driverSlot": 1})
put("drivers", "doc", {"name": "Paper Person " + w, "crewRole": "conductor", "status": "active", "phone": "910000000${n}", "docs": {"license": {"number": "OLD-1", "expiry": now + 90 * 86400000}}})
put("dutylog", "dl", {"crewId": w + "drv", "crewName": "Page Driver", "role": "driver", "busId": w + "bus", "at": now - 30 * 86400000, "reason": "baseline"})
put("parts", "belt", {"name": "Fan belt " + w, "partNo": "FB-" + w, "category": "Engine", "qty": 1, "unit": "pc", "reorderLevel": 4, "unitCost": 100})
put("vendors", "ven", {"name": "Traders " + w, "category": "", "phone": "920000000${n}", "gstin": "", "city": "Oldtown"})
put("purchases", "bill", {"supplier": "Traders " + w, "vendorId": w + "ven", "billNo": "B-" + w, "amount": 700, "items": "belt", "lines": [], "paymentStatus": "pending", "at": now - 4 * 86400000, "by": "u-store"})
put("gatepasses", "gp", {"no": "GP-" + w, "busId": w + "bus", "vendorName": "Works " + w, "items": "pump", "status": "out", "outAt": now - 2 * 86400000, "at": now - 2 * 86400000, "by": "u-store"})
put("components", "tyre", {"kind": "tyre", "type": "tyre", "name": "Tyre " + w, "serial": "TY-" + w, "busId": w + "bus", "position": "Front left", "state": "in-service", "fittedAt": now - 20 * 86400000, "events": []})
for k in range(5):
    put("jobcards", "job%d" % k, {"busId": w + "bus", "problem": "Old noise %d" % k, "priority": "medium", "type": "general", "status": "in-progress",
        "assignees": [{"userId": "u-m1", "task": ""}], "createdAt": now - (9 - k) * 86400000, "enterAt": now - (9 - k) * 86400000})
c.commit(); c.close()`;
/* one field of a record changed on the server, as another person's phone would have it */
const elsewhere = (s, store, id, field, value) => s.py(`
c = S.db(); r = json.loads(c.execute("SELECT data FROM records WHERE store=? AND id=?", (${JSON.stringify(store)}, ${JSON.stringify(id)})).fetchone()[0])
r[${JSON.stringify(field)}] = json.loads(${JSON.stringify(JSON.stringify(value))}); r["updatedAt"] = S.now_ms()
S._upsert_record(c, ${JSON.stringify(store)}, ${JSON.stringify(id)}, r, S.now_ms(), S._base_rev(c)); c.commit(); c.close()`);

const at = (name) => '[data-sheet="' + name + '"]';
/* the row that opens `sheet`, by what it opens: a mark put on it would go with the next draw of the page */
const to = (sheet, more) => '[data-act="slot"][data-args*=\'"sheet":"' + sheet + '"\']' + (more ? '[data-args*=\'' + more + '\']' : '');
const open = async (p, name, args) => { await p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args }); await p.waitForSelector(at(name), { timeout: 8000 }); };
const gone = (p, name) => until(async () => !(await p.$(at(name))), 6000);
const flat = async (p, sel) => (await K.text(p, sel)).replace(/\n/g, ' ');
const value = (p, sel) => p.evaluate((x) => { const e = document.querySelector(x); return e ? e.value : null; }, sel);
/* a date box takes no typing: its value, and the event the browser sends with it */
const date = (p, sel, v) => p.evaluate((a) => { const e = document.querySelector(a.sel); e.focus(); e.value = a.v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return true; }, { sel, v });
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const back = (p) => p.click('.dk-detail [data-act="dkBack"]');
const shut = async (p, desk, name) => { await p.click(desk ? '.dk-detail [data-act="dkBack"]' : at(name) + ' .k-close'); await gone(p, name); };

/* From the page `page`: the row or button `row` pressed, `fill` done, `save` pressed; the page says `says`, and does not say `not`. */
async function saved(p, check, where, what, page, row, sheet, fill, save, says, not) {
  await p.click(at(page) + ' ' + row);
  await p.waitForSelector(at(sheet), { timeout: 8000 });
  await fill();
  await p.click(at(sheet) + ' ' + save);
  const shutIt = await gone(p, sheet);
  const now = await until(async () => { const t = await flat(p, at(page)); return t.indexOf(says) >= 0 && (!not || t.indexOf(not) < 0) && t; }, 1500);
  check('G1 ' + where + ': ' + what, !!shutIt && !!now, { closed: !!shutIt, wanted: says, says: await flat(p, at(page)) });
}

/* G7: the sheet, what is searched for in it and in which box, the change made elsewhere, and what it says then */
const FOLLOW = (w, n) => [
  ['bills', {}, '#ct-bq', 'Traders ' + w, ['purchases', 'bill', 'amount', 4320 + n], '\u20b94,32' + n],
  ['suppliers', {}, '#sp-q', 'Traders ' + w, ['purchases', 'bill', 'amount', 5430 + n], '\u20b95,43' + n],
  ['supplier', { id: w + 'ven' }, null, '', ['vendors', 'ven', 'city', 'Newtown ' + w], 'Newtown ' + w],
  ['ctLow', {}, null, '', ['parts', 'belt', 'name', 'Long belt ' + w], 'Long belt ' + w],
  ['part', { id: w + 'belt' }, null, '', ['parts', 'belt', 'qty', 37], '37'],
  ['pieces', {}, '#gp-q', 'TY-' + w, ['components', 'tyre', 'position', 'Rear left'], 'Rear left'],
  ['passes', {}, '#gp-q', 'GP-' + w, ['gatepasses', 'gp', 'vendorName', 'Second Works ' + w], 'Second Works ' + w],
  ['pass', { id: w + 'gp' }, null, '', ['gatepasses', 'gp', 'vendorName', 'Third Works ' + w], 'Third Works ' + w],
  ['jobHistory', {}, '#jh-q', 'PG000' + n, ['jobcards', 'job1', 'problem', 'Hiss one ' + w], 'Hiss one ' + w],
  ['jobHistory', { busId: w + 'bus' }, '#jh-q', w + 'job1', ['jobcards', 'job1', 'problem', 'Hiss two ' + w], 'Hiss two ' + w],
  ['workshop', {}, '#fl-yard-q', 'PG000' + n, ['jobcards', 'job1', 'problem', 'Hiss three ' + w], 'Hiss three ' + w],
  ['job', { id: w + 'job1' }, null, '', ['jobcards', 'job1', 'problem', 'Hiss four ' + w], 'Hiss four ' + w],
  ['whoWas', { busId: w + 'bus' }, null, '', ['drivers', 'drv', 'name', 'Seated ' + w], 'Seated ' + w],
  ['crewDocView', { crewId: w + 'doc', kind: 'license' }, null, '', ['drivers', 'doc', 'docs', { license: { number: 'NEW-2', expiry: Date.now() + 90 * 86400000 } }], 'NEW-2']
];
async function follow(p, check, s, where, desk, w, [sheet, args, box, typed, change, says]) {
  await open(p, sheet, args);
  await sleep(400);                                     // what it reads as it opens has come
  const half = typed.slice(0, 4);
  if (box) {
    await p.click(box);
    await p.compose(half);                              // the keyboard is in the middle of the word
    await p.evaluate((x) => { window.__box = document.querySelector(x); return true; }, box);
    await sleep(200);
  }
  const before = await flat(p, at(sheet));
  await elsewhere(s, change[0], w + change[1], change[2], change[3]);
  const came = await until(async () => (await flat(p, at(sheet))).indexOf(says) >= 0, 15000);
  let kept = true, ends = '';
  if (box) {
    kept = await p.evaluate(() => window.__box.isConnected && document.activeElement === window.__box);
    await p.compose(typed);
    await p.keys(typed);
    await sleep(300);
    ends = await value(p, box);
  }
  /* nothing new: the row under the search is the one it was */
  const same = await p.evaluate(async (x) => {
    const rows = document.querySelectorAll(x + ' .k-sheet-body [data-act]'), row = rows[rows.length - 1];
    Session.redraw(); await new Promise((r) => setTimeout(r, 500));
    return !row || row.isConnected;
  }, at(sheet));
  const now = await flat(p, at(sheet));
  check('G7 ' + where + ': ' + sheet + (args.busId || args.id ? ' of one' : '') + ' says a change made elsewhere while it is open' + (box ? ', around the box somebody is typing in' : ''),
    before.indexOf(says) < 0 && !!came && kept && ends === typed && same && now.indexOf(says) >= 0,
    { before: before.indexOf(says) < 0, came: !!came, 'the same box': kept, typed: ends, 'the same row': same, now: now.slice(0, 400) });
  await shut(p, desk, sheet);
}

/* G8 */
async function steps(p, check, s, where, desk, w) {
  const cached = (store, id, field, v) => until(() => p.evaluate((a) => S.cache[a.store].some((r) => r.id === a.id && r[a.field] === a.v), { store, id, field, v }), 15000);
  await open(p, 'part', { id: w + 'belt' });
  await p.click(at('part') + ' [data-act="ctLevel"]');
  await p.waitForSelector('#ct-level', { timeout: 5000 });
  await p.clear('#ct-level'); await p.type('#ct-level', '29');
  await elsewhere(s, 'parts', w + 'belt', 'qty', 41);
  await cached('parts', w + 'belt', 'qty', 41); await sleep(500);
  const typed = await value(p, '#ct-level');
  if (typed !== null) await p.click(at('part') + ' [data-act="ctLevelSave"]');
  const page = await until(async () => { const t = await flat(p, at('part')); return /\b41\b/.test(t) && /\b29\b/.test(t) && t; }, 4000);
  check('G8 ' + where + ': a reorder level half typed stays while the stock of the part changes, is saved, and the part says both', typed === '29' && !!page, { typed, page: (await flat(p, at('part'))).slice(0, 300) });
  await shut(p, desk, 'part');

  await open(p, 'job', { id: w + 'job2' });
  await p.click(at('job') + ' [data-act="jCrew"]');
  await p.waitForSelector(at('job') + ' .fl-backrow', { timeout: 5000 });
  const ticks = () => p.evaluate((x) => Array.from(document.querySelectorAll(x + ' .k-sheet-body [data-act]')).map((e) => e.outerHTML.length).join(), at('job'));
  await p.click(at('job') + ' .k-group .k-row:last-child');
  await sleep(200);
  const was = await ticks();
  await elsewhere(s, 'jobcards', w + 'job2', 'problem', 'Under the list ' + w);
  await cached('jobcards', w + 'job2', 'problem', 'Under the list ' + w); await sleep(500);
  const list = !!(await p.$(at('job') + ' .fl-backrow')), still = await ticks();
  if (list) await p.click(at('job') + ' .fl-backrow');
  const card = await until(async () => { const t = await flat(p, at('job')); return t.indexOf('Under the list ' + w) >= 0 && t; }, 3000);
  check('G8 ' + where + ': the list of who is on a job card stays as it was ticked while the card changes, and Back shows the change', list && was === still && !!card, { list, ticked: was === still, card: !!card });
  await shut(p, desk, 'job');

  await open(p, 'supplier', { id: w + 'ven' });
  await p.click(at('supplier') + ' [data-act="spBill"]');
  await p.waitForSelector(at('supplier') + ' [data-act="ctMarkPaid"]', { timeout: 5000 });
  await elsewhere(s, 'purchases', w + 'bill', 'paymentStatus', 'paid');
  const paid = await until(async () => !(await p.$(at('supplier') + ' [data-act="ctMarkPaid"]')) && /Paid/.test(await flat(p, at('supplier'))), 15000);
  const inStep = !!(await p.$(at('supplier') + ' .fl-backrow'));
  if (inStep) await p.click(at('supplier') + ' .fl-backrow');
  const owed = await until(async () => { const t = await flat(p, at('supplier')); return /Nothing owed/i.test(t) && t; }, 3000);
  check('G8 ' + where + ': a bill open in its supplier\'s sheet says at once that somebody else marked it paid, and the supplier under it too', !!paid && inStep && !!owed, { paid: !!paid, inStep, says: (await flat(p, at('supplier'))).slice(0, 300) });
  await shut(p, desk, 'supplier');
}

async function walk(check, { person, s }, where, size, w) {
  const desk = size === K.DESK, p = await person('u-owner', size), bus = w + 'bus', drv = w + 'drv';

  /* ---- G1: the bus's page */
  await open(p, 'bus', { id: bus });
  await saved(p, check, where, 'a company saved from a bus is on the bus', 'bus', '[data-control="bus-company"]', 'busCompany',
    () => p.type('#co-company', 'Page Motors ' + w), '[data-act="coSave"]', 'Page Motors ' + w);
  await saved(p, check, where, 'a fitness paper saved from a bus is on the bus', 'bus', to('busPaper', '"fitness"'), 'busPaper',
    () => date(p, '#ba-pp-exp', inDays(200)), '[data-act="baSave"]', 'Fitness in 200 d');
  /* the Insurance row opens the bus's policy, two sheets deep: the form's save closes the form, and the bus says it when the policy is closed */
  await p.click(at('bus') + ' ' + to('policy'));
  await p.waitForSelector(at('policy') + ' [data-control="ins-renew"]:not([aria-disabled="true"])', { timeout: 8000 });
  const none = /No policy recorded/.test(await flat(p, at('policy')));
  await p.click(at('policy') + ' [data-control="ins-renew"]');
  await p.waitForSelector(at('insForm') + ' #in-num', { timeout: 8000 });
  await p.type('#in-num', 'POL-' + w); await date(p, '#in-exp', inDays(200));
  await p.click(at('insForm') + ' [data-control="ins-save"]');
  const formShut = await gone(p, 'insForm');
  const said = await until(async () => { const t = await flat(p, at('policy')); return t.indexOf('POL-' + w) >= 0 && t; }, 3000);
  await shut(p, desk, 'policy');
  await p.waitForSelector(at('bus'), { timeout: 8000 });
  const onBus = await until(async () => /Insurance Insured to \d/.test(await flat(p, at('bus'))), 1500);
  check('G1 ' + where + ': a policy added from a bus is on the policy and on the bus', none && !!formShut && !!said && !!onBus,
    { 'none before': none, 'form closed': !!formShut, 'on the policy': !!said, bus: await flat(p, at('bus')) });
  await saved(p, check, where, 'a job card made from a bus is among its cards', 'bus', '[data-control="bus-newjob"] .k-btn', 'newJob',
    () => p.type('#fl-nj-problem', 'New rattle ' + w), '.k-btn-primary', 'New rattle ' + w);

  /* the person on the bus, renamed: on the phone the edit takes the person's place, and the bus is what comes back */
  await p.click(at('bus') + ' [data-act="n4Person"]');
  await p.waitForSelector(at('person'), { timeout: 8000 });
  await p.click(at('person') + ' ' + to('crewEdit'));
  await p.waitForSelector(at('crewEdit'), { timeout: 8000 });
  await p.clear('#cr-name'); await p.type('#cr-name', 'Renamed Driver');
  await p.click(at('crewEdit') + ' [data-act="crSave"]');
  await gone(p, 'crewEdit');
  if (desk) {
    const names = [await flat(p, at('person') + ' .k-sheet-title'), await flat(p, at('person') + ' h3')];
    check('G1 ' + where + ': a name saved from a person is their page\'s title and head', names.join() === 'Renamed Driver,Renamed Driver', names);
    await back(p); await p.waitForSelector(at('bus'), { timeout: 8000 });
  }
  const crew = await until(async () => { const t = await flat(p, at('bus')); return t.indexOf('Renamed Driver') >= 0 && t.indexOf('Page Driver') < 0 && t; }, 1500);
  check('G1 ' + where + ': ...and on the bus they are crewed to', !!crew, await flat(p, at('bus')));
  await shut(p, desk, 'bus');

  /* ---- G1: the person's page */
  await open(p, 'person', { id: drv });
  await saved(p, check, where, 'a note written from a person is on the person', 'person', to('crewNote'), 'crewNote',
    async () => { await p.type('#cr-text', 'Spoke about speed ' + w); if (await p.$(at('crewNote') + ' [data-act="crKind"]')) await p.click(at('crewNote') + ' [data-act="crKind"]'); },
    '[data-act="crSave"]', 'Spoke about speed ' + w, 'No notes yet');
  await saved(p, check, where, 'an incident logged from a person is counted on the person', 'person', to('incident'), 'incident',
    () => p.click(at('incident') + ' .k-chips [data-act]'), '[data-act="crSave"]', 'Incidents 1');
  await saved(p, check, where, 'an Aadhaar number saved from a person is on file on the person', 'person', to('crewDoc', '"aadhaar"'), 'crewDoc',
    () => p.type('#cr-num', '123412341234'), '[data-act="crSave"]', '1234 On file');
  await shut(p, desk, 'person');

  /* ---- G2: a change made elsewhere */
  await open(p, 'bus', { id: bus });
  const body = at('bus') + ' .k-sheet-body';
  const top = await p.evaluate((x) => { const b = document.querySelector(x); b.scrollTop = 160; return b.scrollTop; }, body);
  await elsewhere(s, 'buses', bus, 'model', 'Repainted ' + w);
  const came = await until(async () => (await flat(p, at('bus'))).indexOf('Repainted ' + w) >= 0, 15000);
  const stands = await p.evaluate((x) => document.querySelector(x).scrollTop, body);
  check('G2 ' + where + ': a change made elsewhere is on the page that is open, and it stays where it was scrolled to', !!came && top > 100 && stands === top, { came, top, stands });

  /* ---- G3: nothing new to say */
  const same = await p.evaluate(async (x) => {
    const first = document.querySelector(x).firstElementChild, draw = Session.hooks.draw; let drawn = 0;
    Session.hooks.draw = function () { drawn++; return draw.apply(this, arguments); };
    Session.redraw(); await new Promise((r) => setTimeout(r, 600));
    Session.hooks.draw = draw;
    return { drawn, same: first.isConnected && document.querySelector(x).firstElementChild === first };
  }, body);
  check('G3 ' + where + ': the screen is drawn again and the page has nothing new to say: it is not drawn', same.drawn > 0 && same.same, same);

  /* ---- G4: a row of the page, pressed while the change comes */
  await p.evaluate((x) => { document.querySelector(x).scrollTop = 0; return true; }, body);
  const q = await p.evaluate((x) => { const e = document.querySelector(x + ' [data-control="bus-company"]'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); window.__row = e; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, body);
  await p.mouse.move(q.x, q.y); await p.mouse.down();
  await p.evaluate((a) => DB.get('buses', a.id).then((b) => { b.model = a.model; return App.context().write('buses', b); }).then(() => new Promise((r) => setTimeout(r, 300))).then(() => true), { id: bus, model: 'Pressed ' + w });
  const held = await p.evaluate(() => window.__row.isConnected);
  await p.mouse.up();
  const opened = await until(() => p.$(at('busCompany')), 2500);
  check('G4 ' + where + ': the change comes while a row of the page is pressed: the row opens', held && !!opened, { held, opened: !!opened });

  /* ---- G2 again, with that form over the page */
  await p.clear('#co-company'); await p.type('#co-company', 'Half typed');
  /* The model written here a moment ago (G4) has gone first: it is the same field, and still on its way it would come to
     the server after the other person's and stand in its place, as it should (GitHub, 25 Dec 2026). */
  await K.sent(p);
  await elsewhere(s, 'buses', bus, 'model', 'Under ' + w);
  const heard = await until(() => p.evaluate((a) => S.cache.buses.filter((b) => b.id === a.id)[0].model === a.model, { id: bus, model: 'Under ' + w }), 15000);
  await sleep(400);
  const typed = await value(p, '#co-company');
  await p.click(desk ? '.dk-detail [data-act="dkBack"]' : at('busCompany') + ' .k-close');
  await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 5000 }); await p.click('.k-dialog [data-v="1"]');
  await gone(p, 'busCompany');
  const under = await until(async () => (await flat(p, at('bus'))).indexOf('Under ' + w) >= 0, 1500);
  check('G2 ' + where + ': ...with a form over the page, what is typed in the form stands, and the page under it has the change', typed === 'Half typed' && !!under, { typed, 'the change had come': !!heard, under: !!under });

  await shut(p, desk, 'bus');
  for (const row of FOLLOW(w, desk ? 2 : 1)) await follow(p, check, s, where, desk, w, row);
  await steps(p, check, s, where, desk, w);
  if (desk) { await open(p, 'bus', { id: bus }); await atDesk(p, check, s); await beside(p, check, s, w); }
  check(where + ': nothing was thrown', !K.threw(p).length, K.threw(p));
}

/* G9 */
async function beside(p, check, s, w) {
  await p.click('.dk-nav [data-act="dkGo"][data-args="buses"]');
  await p.waitForSelector('#n4-fq', { timeout: 8000 });
  await open(p, 'bus', { id: w + 'bus' });
  await p.click('#n4-fq'); await p.keys('PG');
  await elsewhere(s, 'buses', w + 'bus', 'model', 'Beside ' + w);
  const said = await until(async () => (await flat(p, at('bus'))).indexOf('Beside ' + w) >= 0, 15000);
  const box = await p.evaluate(() => ({ cursor: document.activeElement && document.activeElement.id, value: document.querySelector('#n4-fq').value }));
  check('G9 desk: with the cursor in the search box of the list, the page beside it says a change at once', !!said && box.cursor === 'n4-fq' && box.value === 'PG', { said: !!said, box });
}

async function atDesk(p, check, s) {
  /* ---- G6: the bus's page is open */
  const body = at('bus') + ' .k-sheet-body';
  /* where it stands as the press comes: click() brings the row into view first */
  await p.evaluate((x) => { const b = document.querySelector(x); b.scrollTop = b.scrollHeight; b.addEventListener('pointerdown', () => { window.__left = b.scrollTop; }); return true; }, body);
  await p.click(at('bus') + ' [data-act="n4Job"]'); await p.waitForSelector(at('job'), { timeout: 8000 });
  const before = await p.evaluate((x) => { const e = document.querySelector(x); return e ? e.scrollTop : 0; }, at('job') + ' .k-sheet-body');
  await back(p); await p.waitForSelector(at('bus'), { timeout: 8000 });
  await sleep(300);
  const now = await p.evaluate((x) => document.querySelector(x).scrollTop, body), left = await p.evaluate(() => window.__left);
  check('G6 desk: a page scrolled down, a job card opened from it and closed: it stands where it was left', left > 100 && before === 0 && Math.abs(now - left) <= 2, { left, now, card: before });
  await shut(p, true, 'bus');

  /* ---- G5: "Already in the crew bank?" over a new person's form */
  const lines = { '#cr-name': 'Quite New', '#cr-phone': '9000000002', '#cr-lic': 'PG 7788', '#cr-aadhaar': '432143214321', '#cr-emgn': 'Near One', '#cr-emgp': '9111111111', '#cr-refn': 'Known One' };
  await open(p, 'crewAdd', {});
  for (const id of Object.keys(lines)) await p.type(id, lines[id]);
  await date(p, '#cr-licexp', '2031-02-03');
  await p.click(at('crewAdd') + ' [data-act="crSave"]');
  const asked = await until(() => p.$(at('crewDup')), 5000);
  await back(p); await gone(p, 'crewDup');
  const has = {};
  for (const id of Object.keys(lines).concat('#cr-licexp')) has[id] = await value(p, id);
  const want = Object.assign({}, lines, { '#cr-licexp': '2031-02-03' });
  check('G5 desk: "Already in the crew bank?" over a new person\'s form, and back: every line is as it was typed', !!asked && JSON.stringify(has) === JSON.stringify(want), { asked: !!asked, has });
  await p.clear('#cr-phone'); await p.type('#cr-phone', '9222222222');
  await p.click(at('crewAdd') + ' [data-act="crSave"]');
  await gone(p, 'crewAdd');
  await K.sent(p, 15000);
  const rec = await until(() => p.evaluate((n) => S.cache.drivers.filter((d) => d.name === n)[0], lines['#cr-name']), 3000);
  const kept = rec ? await s.rec('drivers', rec.id) : null;
  check('G5 ...and Save sends them, with the number corrected', !!kept && kept.phone === '9222222222' && kept.emgName === 'Near One' && kept.docs && kept.docs.license && kept.docs.license.number === 'PG 7788', kept);
}

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(seed('p-', 1)); await s.py(seed('d-', 2));
  const person = async (id, size) => {
    const p = await K.pageOn(await K.device(browser, ORIGIN, size));
    await p.goto(ORIGIN + '/next/'); await K.signIn(p, id); await K.synced(p);
    await p.evaluate(() => App.context().load(Object.keys(S.cache)).then(() => true));
    return p;
  };
  const all = { person, s };
  await Promise.all([['phone', K.PHONE, 'p-'], ['desk', K.DESK, 'd-']].map(([where, size, w]) =>
    walk(check, all, where, size, w).catch((e) => check(where + ': the run', false, (e && e.stack) || String(e)))));
});
