/* A page says what is true now, and a half-filled form is still there when what stood over it is gone: a real Chrome
 * against the real server, on the phone and at the office desk (app.js Pages, desk.js showTop).
 *
 * Real saves of 22 Dec 2026 showed both on the live build. A bus or a person is a page: drawn when it opens, and at the
 * desk drawn again as it had been when the sheet over it closed. A note was saved and the person still had "No notes yet";
 * a company, "Not recorded". And a form at the desk came back empty when another sheet had stood over it: ten lines of a
 * new driver, the question "Already in the crew bank?", back to correct the number, and nothing was there.
 *
 *   G1  a company, a paper, a job card saved from a bus's page, a name, a note, an incident and a paper from a person's:
 *       the page under the sheet says each of them when it is back. Phone and desk.
 *   G2  a change made elsewhere is on the page that is open, which stays scrolled to where it was; and with a form over
 *       the page, what is being typed in the form stays.
 *   G3  a page that has nothing new to say is not drawn: what stands on it is the same element as before.
 *   G4  the change comes while a row of the page is pressed: the row opens.
 *   G5  at the desk, a new person's form with "Already in the crew bank?" over it: every line is as it was typed when it is
 *       back, and Save sends them.
 *   G6  at the desk, a page scrolled down, a job card opened from it and closed: it stands where it was left.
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

async function walk(check, { person, s }, where, size, w) {
  const desk = size === K.DESK, p = await person('u-owner', size), bus = w + 'bus', drv = w + 'drv';

  /* ---- G1: the bus's page */
  await open(p, 'bus', { id: bus });
  await saved(p, check, where, 'a company saved from a bus is on the bus', 'bus', '[data-control="bus-company"]', 'busCompany',
    () => p.type('#co-company', 'Page Motors ' + w), '[data-act="coSave"]', 'Page Motors ' + w);
  await saved(p, check, where, 'an insurance paper saved from a bus is on the bus', 'bus', to('busPaper', '"insurance"'), 'busPaper',
    () => date(p, '#ba-pp-exp', inDays(200)), '[data-act="baSave"]', 'Insurance in 200 d');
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
  await elsewhere(s, 'buses', bus, 'model', 'Under ' + w);
  await until(() => p.evaluate((a) => S.cache.buses.filter((b) => b.id === a.id)[0].model === a.model, { id: bus, model: 'Under ' + w }), 15000);
  await sleep(400);
  const typed = await value(p, '#co-company');
  await p.click(desk ? '.dk-detail [data-act="dkBack"]' : at('busCompany') + ' .k-close');
  await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 5000 }); await p.click('.k-dialog [data-v="1"]');
  await gone(p, 'busCompany');
  const under = await until(async () => (await flat(p, at('bus'))).indexOf('Under ' + w) >= 0, 1500);
  check('G2 ' + where + ': ...with a form over the page, what is typed in the form stands, and the page under it has the change', typed === 'Half typed' && !!under, { typed, under: !!under });

  if (desk) await atDesk(p, check, s);
  check(where + ': nothing was thrown', !K.threw(p).length, K.threw(p));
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
