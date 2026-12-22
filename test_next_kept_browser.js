/* What a person typed, chose or changed is still there when the page draws itself again: a real Chrome against the real
 * server. Small faults of the sweep (22 Dec 2026), each of them seen in the app and each red on the build before.
 *   K1  a paper of a person, a second photo chosen while the first is still being opened, or sent: the one chosen last is
 *       on the slot, and it is the one saved. The page threw and the second was not sent, or the first was saved over it.
 *   K2  the same form, the signal gone and back: the number, the expiry and the photo are in it as they were left, and are
 *       what Save sends. They were what is on file.
 *   K3  the garage setup, the signal gone and back: what was typed stands, and is what Save sends.
 *   K4  staff logins at the desk: a name saved, a login added and one deleted in the pane over the list are in the list when
 *       it is back, and the login's own page says the new name. It was the list as it had been opened.
 *   K5  the sign-in, the names arriving while the first digit, or the first button on a new phone, is held down: the press
 *       is taken.
 *   K6  somebody signs out while the app is still coming up: the PIN pad is there. The page was blank.
 *
 * Run: node test_next_kept_browser.js        (exits non-zero on any failure)
 * Env: NEXTKEPT_PORT  port for the server (default 8794; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTKEPT_ROOT  the tree under test, by default this one
 *
 * No PIN and no token is written or printed (next_seam_kit.js). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTKEPT_ROOT || __dirname);
const PORT = Number(process.env.NEXTKEPT_PORT || 8794);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { sleep, until } = K;
const j = JSON.stringify;

const SEED = `
c = S.db(); rev = S._base_rev(c); now = S.now_ms()
for n in (1, 2, 3, 4):
    rev = S._upsert_record(c, "drivers", "kp-%d" % n, {"id": "kp-%d" % n, "name": "Kept Person %d" % n, "crewRole": "driver", "status": "active", "docs": {}}, now, rev)
c.commit(); c.close()`;

/* In the page. __pics: while it is a list, a picture chosen is not opened until the check opens it; __ups: the same for the
   answers to the photos sent. So what comes first is the check's to say, however fast the machine is. */
const TOOLS = `(() => {
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'), up = Sync.uploadPhoto;
  window.__pics = window.__ups = null;
  Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: src.get, set(v) {
    if (window.__pics && String(v).indexOf('blob:') === 0) window.__pics.push(() => src.set.call(this, v)); else src.set.call(this, v); } });
  Sync.uploadPhoto = function (data) {
    const got = up.call(Sync, data);
    return window.__ups ? new Promise((go) => window.__ups.push(() => got.then(go, () => go('')))) : got;
  };
  window.__colour = async (u) => {
    const i = new Image(); i.src = u; await i.decode();
    const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data; return d[0] > d[1] ? 'red' : 'green';
  };
  return true; })()`;

const at = (name) => '[data-sheet="' + name + '"]';
const open = async (p, name, args) => { await p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args }); await p.waitForSelector(at(name), { timeout: 8000 }); };
const gone = (p, name) => until(async () => !(await p.$(at(name))), 5000);
const value = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return e ? e.value : null; }, sel);
const SLOT = 'label:has(> #cr-docphoto)', SAVE = at('crewDoc') + ' [data-act="crSave"]:not([aria-disabled="true"])';
const shown = (p) => p.evaluate(() => { const i = document.querySelector('.ct-slot-img'); return i ? window.__colour(i.src) : ''; });
const take = async (p, file) => (await p.camera(SLOT)).take(file);
/* the signal gone, `is` seen, and back */
const flicker = async (p, is) => { await p.setOffline(true); const went = await until(is, 5000); await p.setOffline(false); return went; };
const paper = async (s, id) => ((await s.rec('drivers', id)).docs || {}).license || {};
const savedColour = async (p, s, id) => {
  const url = await until(async () => { const u = (await paper(s, id)).photo; return /\/uploads\//.test(u || '') && u; }, 10000);
  return url ? p.evaluate((u) => window.__colour(u), url) : 'none';
};

/* ---- K1, K2, K3: on the owner's phone */
async function forms(check, { person, s, pics }) {
  const p = await person('u-owner', K.PHONE);
  /* two photos chosen, and what is kept waiting (`list`) let go in the order given, 0.3 s apart */
  const two = async (list, order, between) => {
    await p.evaluate((l) => { window[l] = []; return true; }, list);
    await take(p, pics.red);
    if (between) await until(() => p.evaluate((l) => window[l].length === 1, list), 4000);
    await take(p, pics.green);
    await until(() => p.evaluate((l) => window[l].length === 2, list), 4000);
    await p.evaluate(async (a) => { const l = window[a.list]; window[a.list] = null; l[a.order[0]](); await new Promise((r) => setTimeout(r, 300)); l[a.order[1]](); return true; }, { list, order });
  };
  const both = [
    ['chosen before the first is open', () => two('__pics', [0, 1])],
    ['and open before the first', () => two('__pics', [1, 0])],
    ['and sent before the first', () => two('__ups', [1, 0], true)]
  ];
  for (let i = 0; i < both.length; i++) {
    const id = 'kp-' + (i + 1), before = K.threw(p).length;
    await open(p, 'crewDoc', { crewId: id, kind: 'license' });
    await both[i][1]();
    await sleep(400);
    const on = await shown(p);
    await p.click(SAVE);
    await gone(p, 'crewDoc');
    const kept = await savedColour(p, s, id), threw = K.threw(p).slice(before);
    check('K1 a second photo, ' + both[i][0] + ': it is on the slot and it is the one saved', on === 'green' && kept === 'green' && !threw.length, { on, kept, threw });
  }

  await open(p, 'crewDoc', { crewId: 'kp-4', kind: 'license' });
  await p.type('#cr-num', 'KP 1234');
  await p.evaluate(() => { const e = document.querySelector('#cr-exp'); e.value = '2031-05-06'; e.dispatchEvent(new Event('input', { bubbles: true })); return true; });
  await take(p, pics.green);
  await until(async () => await shown(p) === 'green', 5000);
  const went = await flicker(p, async () => !(await p.$('#cr-num')));
  const back = await until(() => p.$('#cr-num'), 5000);
  const stands = { num: await value(p, '#cr-num'), exp: await value(p, '#cr-exp'), on: await shown(p) };
  check('K2 a paper half filled in, the signal gone and back: its boxes went, and are back as they were left', !!went && !!back && j(stands) === j({ num: 'KP 1234', exp: '2031-05-06', on: 'green' }), { went, stands });
  await p.click(SAVE);
  await gone(p, 'crewDoc');
  const colour = await savedColour(p, s, 'kp-4'), doc = await paper(s, 'kp-4');
  check('K2 ...and Save sends them', doc.number === 'KP 1234' && !!doc.expiry && new Date(doc.expiry).toISOString().slice(0, 10) === '2031-05-06' && colour === 'green', { number: doc.number, expiry: doc.expiry, colour });

  await open(p, 'garageSetup', {});
  await p.waitForSelector('#gs-biz', { timeout: 8000 });
  await p.clear('#gs-biz'); await p.type('#gs-biz', 'Kept Travels');
  await p.clear('#gs-rate'); await p.type('#gs-rate', '120');
  await flicker(p, () => p.evaluate(() => navigator.onLine === false));
  await until(() => p.evaluate(() => navigator.onLine), 5000);
  await sleep(300);
  const biz = await value(p, '#gs-biz'), rate = await value(p, '#gs-rate');
  check('K3 the garage setup half filled in, the signal gone and back: what was typed stands', biz === 'Kept Travels' && rate === '120', { biz, rate });
  await p.click(at('garageSetup') + ' [data-act="gsSave"]');
  const garage = await until(async () => { const r = await s.rec('meta', 'garage'); return r && r.biz === 'Kept Travels' && Number(r.labourRate) === 120; }, 8000);
  check('K3 ...and Save sends it', !!garage, await s.rec('meta', 'garage'));
}

/* ---- K4: at the owner's desk */
async function desk(check, { person }) {
  const p = await person('u-owner', K.DESK);
  const list = at('staffLogins'), says = () => K.text(p, list);
  const count = async () => Number(await until(async () => (/\d+/.exec(await K.text(p, list + ' .k-sheet-sub')) || [])[0], 5000));
  await open(p, 'staffLogins', {});
  const n0 = await count(), who = await p.evaluate(() => S.cache.users.filter((u) => u.id === 'u-m1')[0].name);
  await p.click(list + ' [data-act="lgStaffOpen"][data-args="u-m1"]');
  await p.waitForSelector(at('lgStaff'), { timeout: 8000 });
  await p.click('[data-act="lgRenameGo"]');
  await p.waitForSelector(at('lgRename'), { timeout: 8000 });
  await p.clear('#lg-name'); await p.type('#lg-name', 'Kept Name');
  await p.click('[data-act="lgSaveGo"]');
  await p.waitForSelector(at('lgStaff'), { timeout: 8000 });
  const head = await K.text(p, at('lgStaff') + ' .k-sheet-title');
  check('K4 a name saved: the login\'s page under it says the new name', head === 'Kept Name', { head });
  await p.click('[data-act="dkBack"]');
  await p.waitForSelector(list, { timeout: 8000 });
  let now = await says();
  check('K4 ...and so does the list under that', now.indexOf('Kept Name') >= 0 && now.split('\n').indexOf(who) < 0, now);

  await p.click('[data-act="lgAddOpen"]');
  await p.waitForSelector(at('lgAdd'), { timeout: 8000 });
  await p.type('#lg-name', 'Kept Store');
  await p.click('[data-act="lgRole"][data-args="store"]');
  const pin = String(1000 + Math.floor(Math.random() * 8999));
  await p.type('#lg-pin', pin);
  await p.click('[data-act="lgAddGo"]');
  await p.waitForSelector(list, { timeout: 8000 });
  now = await says();
  const n1 = await count();
  check('K4 a login added: it is in the list, and counted', now.indexOf('Kept Store') >= 0 && n1 === n0 + 1, { now, n0, n1 });

  await p.click(await K.row(p, list, 'Kept Store'));
  await p.waitForSelector(at('lgStaff'), { timeout: 8000 });
  await p.click('[data-act="lgDeleteGo"]');
  await p.waitForSelector('.k-dialog [data-v="1"]', { timeout: 8000 });
  await p.click('.k-dialog [data-v="1"]');
  await p.waitForSelector(list, { timeout: 8000 });
  now = await says();
  const n2 = await count();
  check('K4 ...and deleted: it is not', now.indexOf('Kept Store') < 0 && n2 === n0, { now, n0, n2 });
  check('K4 nothing was thrown', !K.threw(p).length, K.threw(p));
}

/* ---- K5, K6: the sign-in */
async function signin(check, { browser }) {
  const p = await K.pageOn(await K.device(browser, ORIGIN, K.PHONE));
  await p.goto(ORIGIN + '/next/'); await K.signIn(p, 'u-owner');
  await p.evaluate(() => App.signOut());                      // the frame is there, and the pad is still on its way out
  await sleep(1200);
  const pad = await p.evaluate(() => ({ gate: !document.getElementById('gate').hidden, keys: document.querySelectorAll('.si-pad [data-act="key"]').length, says: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 60) }));
  check('K6 somebody signs out while the app is still coming up: the PIN pad is there', pad.gate && pad.keys === 10, pad);

  for (const [what, step, sel, taken] of [
    ['the first digit of the PIN', 'back', '.si-pad [data-act="key"][data-args="1"]', () => SignIn._state().digits === 1],
    ['the first button on a new phone', 'welcome', '.si [data-act="start"]', () => SignIn._state().step === 'who']
  ]) {
    await p.evaluate((st) => {
      const load = Cache.load, g = document.getElementById('gate'); let go = null;
      window.__came = () => { Cache.load = load; go(); return true; };
      Cache.load = function () { const a = arguments; return new Promise((r) => { go = () => r(load.apply(Cache, a)); }); };
      g.hidden = false;
      SignIn.mount(g, { step: st, userId: 'u-owner' });
      return true;
    }, step);
    await p.waitForSelector(sel, { timeout: 5000 });
    const q = await p.evaluate((x) => { const e = document.querySelector(x), r = e.getBoundingClientRect(); window.__key = e; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
    await p.mouse.move(q.x, q.y); await p.mouse.down();
    await p.evaluate(() => window.__came());
    await sleep(250);
    const there = await p.evaluate(() => window.__key.isConnected);
    await p.mouse.up();
    const yes = await until(() => p.evaluate(taken), 1500), drawn = await until(() => p.evaluate(() => !window.__key.isConnected), 3000);
    check('K5 the names come while ' + what + ' is pressed: it is taken, and the page is drawn after it', there && !!yes && !!drawn, { there, yes, drawn });
  }
}

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const maker = await browser.newPage(), pics = {};
  for (const [name, colour] of [['red', '#c33'], ['green', '#3c3']]) {
    const b64 = await maker.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 400, 300); return cv.toDataURL('image/png').split(',')[1]; }, colour);
    pics[name] = path.join(dir, name + '.png');
    fs.writeFileSync(pics[name], Buffer.from(b64, 'base64'));
  }
  const person = async (id, size) => {
    const p = await K.pageOn(await K.device(browser, ORIGIN, size));
    await p.goto(ORIGIN + '/next/'); await K.signIn(p, id); await K.synced(p); await p.evaluate(TOOLS);
    return p;
  };
  const all = { browser, person, s, pics };
  await Promise.all([['forms', forms], ['desk', desk], ['signin', signin]].map(([name, go]) => go(check, all).catch((e) => check(name + ': the run', false, (e && e.stack) || String(e)))));
});
