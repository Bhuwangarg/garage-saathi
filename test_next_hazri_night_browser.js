/* The crew hazri's night (next/sheets/hazrinight.js) pressed as a person presses it, in a real Chrome against the real
 * server: an answered card goes and the figures change where they stand (C10), the states of UI 5.5, "Choose who was on
 * it" and "Which buses ran?" saved, and nothing cut at 360px, in a 600px sheet or on the desk, in both languages (C5).
 * Spec: docs/v2/plan/crew-hazri-ui.md 5 and 7. The words and the markup are test_next_hazri_night.js (node).
 *
 * The night list, the held gate check and the stored night are put on the device: the server makes them only by its own
 * clock. Every check but the last keeps its marks on the device, so each starts from the same night.
 *
 * Run: node test_next_hazri_night_browser.js     (NEXTHZN_PORT unset: a port the system picks)
 * Env: NEXTHZN_ONLY a pattern; NEXTHZN_SHOTS a folder for photographs; CHROME_BIN.
 * Every record is invented ("XX00": no state has that code); every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const path = require('path');
const fs = require('fs');
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const FIXTURE = `
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
for i in (1, 2, 3):
    rec("buses", "b-hz-%d" % i, {"regNo": "XX00 HZ 000%d" % i, "model": "Test Coach", "status": "active", "odometer": 1000, "company": "Test Company"})
def crew(rid, name, role, bus=None, **more):
    d = {"name": name, "crewRole": role, "status": "active", "busId": bus}
    d.update(more)
    rec("drivers", rid, d)
crew("hz-d1", "Ravi Testwala One", "driver", "b-hz-1", driverSlot=1)
crew("hz-d2", "Sunil Testwala Two", "driver", "b-hz-1", driverSlot=2)
crew("hz-d3", "Om Prakash Extra Testwala", "driver", "b-hz-1")
crew("hz-c1", "Mahendra Singh Conductorwala", "conductor", "b-hz-1")
crew("hz-d4", "Dinesh Held", "driver", "b-hz-3", driverSlot=1)
crew("hz-c2", "Kailash Held", "conductor", "b-hz-3")
crew("hz-d5", "Bhagwan Sahay Free Driver", "driver")
crew("hz-d6", "Gopal Free", "driver")
crew("hz-c3", "Naresh Free Conductor", "conductor")
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const K = kit({ prefix: 'NEXTHZN', tag: 'hzn', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE });
let ORIGIN = '';
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 }, SMALL = { width: 1280, height: 720 };
const SHOTS = process.env.NEXTHZN_SHOTS || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (cond, why) => { if (!cond) throw new Error(why); };
const json = (v) => JSON.stringify(v);

let browser = null;
const CHECKS = [];
const check = (name, who, vp, fn, o) => CHECKS.push(Object.assign({ name, who, vp, fn }, o));

async function until(p, fn, arg, why, ms) {
  try { await p.waitForFunction(fn, arg, { timeout: ms || 8000 }); } catch (e) { throw new Error(why); }
}
/* a press as a person makes it: brought on screen, then the mouse */
async function press(p, sel) {
  await until(p, (x) => !!document.querySelector(x), sel, 'not there to press: ' + sel);
  await p.evaluate((x) => { document.querySelector(x).scrollIntoView({ block: 'center' }); return true; }, sel);
  await sleep(350);
  await p.click(sel);
}
const type = (p, sel, v) => p.evaluate((a) => { const e = document.querySelector(a.s); e.focus(); e.value = a.v; e.dispatchEvent(new Event('input', { bubbles: true })); return true; }, { s: sel, v });
async function fresh(uid, vp, sends) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((a) => {
    try { localStorage.setItem('v2SyncUrl', a.u); } catch (e) { /* none */ }
    if (a.sends) return;
    const real = window.fetch;
    window.fetch = function (url) { return /\/push(\?|$)/.test(String(url && url.url || url)) ? Promise.reject(new TypeError('held by the check')) : real.apply(this, arguments); };
  }, { u: ORIGIN, sends: !!sends });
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
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt; } catch (e) { return false; } }, null, { timeout: 90000 });
  await sleep(700);
  /* every toast as it is drawn, the kit's own included (a held control says why) */
  await p.evaluate(() => {
    window.__toasts = [];
    const seen = new WeakMap();
    new MutationObserver(() => document.querySelectorAll('.k-toast').forEach((e) => {
      if (seen.get(e) !== e.textContent) { seen.set(e, e.textContent); window.__toasts.push(e.textContent.trim()); }
    })).observe(document.body, { subtree: true, childList: true, characterData: true });
    return true;
  });
  return { ctx, p, errors };
}

/* tonight: the list set, XX00 HZ 0001 with a driver too many, 0002 with nobody, 0003 held at its gate. Three items. */
const seed = (p) => p.evaluate(async () => {
  const now = Sync.now(), tonight = NextHazri.nightOf(now), buses = {};
  ['b-hz-1', 'b-hz-2', 'b-hz-3'].forEach((b) => { buses[b] = { running: true, at: now - 1000 }; });
  await DB.putRaw('nightlist', { id: 'nl-' + tonight, date: tonight, buses, updatedAt: now });
  await DB.putRaw('gatechecks', { id: 'gc-hz-1', busId: 'b-hz-3', status: 'held', night: tonight, date: tonight, startedAt: now - 2000, boardAt: now - 2000, items: {}, updatedAt: now });
  await Cache.load(NextHazri.STORES);
  Session.redraw();
  return tonight;
});
/* yesterday stored with no list set, as the server stores it: one question, which buses ran */
const seedYesterday = (p) => p.evaluate(async () => {
  const now = Sync.now(), y = NextHazri.nightOf(NextHazri.nightBounds(NextHazri.nightOf(now)).start - 3600000);
  await Cache.load(NextHazri.STORES);
  const rec = Object.assign(NextHazri.propose(S.cache, y, now), { id: 'hn-' + y, entries: [], updatedAt: now });
  await DB.putRaw('hazri', rec);
  await Cache.load(NextHazri.STORES);
  Session.redraw();
  return y;
});

const ROOTS = '.k-sheet, .dk-detail .dk-d';
const NIGHT = '[data-sheet="hazriNight"]';
const top = (p, name) => until(p, (n) => {
  const d = document.querySelector('.dk-detail .dk-d');
  if (d && d.getAttribute('data-sheet') === n) return true;
  const s = document.querySelectorAll('.k-sheet');
  return s.length > 0 && s[s.length - 1].getAttribute('data-sheet') === n;
}, name, 'waited for "' + name + '" on top');
const openNight = async (p, args) => {
  await p.evaluate((a) => { App.context(App.isDesk()).open('hazriNight', a); return true; }, args || {});
  await top(p, 'hazriNight');
  await sleep(500);
};
const shut = async (p) => { await p.evaluate(() => { Kit.sheet.close(); return true; }); await until(p, () => !document.querySelector('.k-sheet'), null, 'the sheet stays'); await sleep(200); };
const night = (p) => p.evaluate((s) => {
  const root = document.querySelector(s), q = (x) => Array.from(root.querySelectorAll(x)), t = (e) => e.textContent.replace(/\s+/g, ' ').trim();
  const a = document.activeElement;
  return {
    head: q('#hz-n-settle .k-section-t').map(t)[0] || '', cards: q('.hz-item').map((e) => e.getAttribute('data-item')), counts: q('.hz-counts').map(t)[0] || '',
    chips: q('.k-chip').map(t), groups: q('#hz-n-groups .k-section-t').map(t), rows: q('[data-act="hzPerson"]').map(t),
    focus: a ? (a.id || (a.closest('.hz-item') ? a.closest('.hz-item').getAttribute('data-item') + ' ' + a.getAttribute('data-args').split(':').pop() : a.tagName)) : ''
  };
}, NIGHT);
/* press an answer and time the card: when it began to fade and when it left the page, in ms from the press */
const watch = (p, id) => p.evaluate((i) => {
  const card = document.querySelector('.hz-item[data-item="' + i + '"]');
  window.__gone = { fade: null, out: null };
  let t0 = null;
  card.addEventListener('click', () => { t0 = performance.now(); }, true);
  new MutationObserver((ms, o) => {
    if (t0 === null) return;
    if (window.__gone.fade === null && card.classList.contains('sh-gone')) window.__gone.fade = performance.now() - t0;
    if (!card.isConnected) { window.__gone.out = performance.now() - t0; o.disconnect(); }
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  return true;
}, id);
const gone = async (p, id) => {
  await until(p, (i) => !document.querySelector('.hz-item[data-item="' + i + '"]') && window.__gone.out !== null, id, 'the card ' + id + ' stays', 4000);
  const g = await p.evaluate(() => window.__gone);
  must(g.fade !== null, 'the card left without fading');
  /* from the fade: how long the write itself takes is the machine's */
  must(g.out - g.fade <= 300 && g.out - g.fade >= 120, 'the card: faded at ' + Math.round(g.fade) + ' ms, gone at ' + Math.round(g.out) + ' ms');
};
const answerSel = (id, i) => NIGHT + ' [data-act="hzAns"][data-args="' + id + ':' + i + '"]';
/* text cut or spilling sideways. The chips scroll sideways by the kit's design; what is in them is still looked at. */
const cut = (p) => p.evaluate((s) => {
  const out = [];
  document.querySelectorAll(s).forEach((root) => root.querySelectorAll('*').forEach((e) => {
    if (!e.offsetParent || e.closest('.k-vh, svg') || !e.clientWidth || e.matches('.k-chips') || !e.textContent.trim()) return;
    if (e.scrollWidth > e.clientWidth + 1) out.push((e.className || e.tagName) + ': ' + e.textContent.slice(0, 40));
  }));
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push('the page scrolls sideways');
  document.querySelectorAll('.k-sheet-body, .dk-d-body').forEach((b) => { if (b.scrollWidth > b.clientWidth + 1) out.push('the sheet scrolls sideways'); });
  return out;
}, ROOTS);
const shot = async (p, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await sleep(450); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); } };

/* ================================================================= C10 */

check('Tonight\'s row opens the night, and an answered card goes: the figures, chips and his row change where they stand', 'cm', PHONE, async ({ p }) => {
  await seed(p);
  await until(p, () => /3 to settle/.test((document.querySelector('[data-control="hazri-night"]') || {}).textContent || ''), null, 'Tonight has no row with 3 to settle');
  await press(p, '[data-control="hazri-night"]');
  await top(p, 'hazriNight');
  await sleep(600);
  let n = await night(p);
  must(n.head === 'To settle · 3' && json(n.cards) === json(['over:hz-d3', 'empty:b-hz-2', 'held:b-hz-3']), 'the items: ' + json(n));
  must(n.counts === '5 on duty · 0 leave · 0 absent · 4 off', 'the counts: ' + n.counts);

  /* somebody typing in the search while the card goes keeps the box, its text and the cursor */
  await type(p, '#hz-nq', 'extra');
  await p.evaluate(() => { window.__q = document.querySelector('#hz-nq'); window.__q.focus(); return true; });
  n = await night(p);
  must(n.rows.length === 1 && /To settle/.test(n.rows[0]) && json(n.groups) === json(['Off · 1']), 'the search: ' + json(n));
  await watch(p, 'over:hz-d3');
  await p.evaluate((s) => { document.querySelector(s).click(); return true; }, answerSel('over:hz-d3', 1));
  await gone(p, 'over:hz-d3');
  n = await night(p);
  must(n.head === 'To settle · 2' && n.counts === '6 on duty · 0 leave · 0 absent · 3 off', 'after the first answer: ' + json(n));
  must(n.chips.indexOf('On duty 6') >= 0 && n.chips.indexOf('Off 3') >= 0 && n.chips.indexOf('All 9') >= 0, 'the chips: ' + json(n.chips));
  must(json(n.groups) === json(['On duty · 1']) && !/To settle/.test(n.rows[0]) && /Extra driver/.test(n.rows[0]), 'his row: ' + json(n));
  must(await p.evaluate(() => document.querySelector('#hz-nq') === window.__q && window.__q.value === 'extra' && document.activeElement === window.__q), 'the search box lost its text or the cursor');
  must((await p.evaluate(() => window.__toasts.join('|'))).indexOf('Om Prakash Extra Testwala: On duty') >= 0, 'no toast');

  /* a tap on a card: the cursor goes on to the next one, and after the last to the search */
  await type(p, '#hz-nq', '');
  await watch(p, 'empty:b-hz-2');
  await press(p, answerSel('empty:b-hz-2', 0));
  await gone(p, 'empty:b-hz-2');
  n = await night(p);
  must(n.head === 'To settle · 1' && n.focus === 'held:b-hz-3 0', 'the cursor is not on the next card\'s first answer: ' + json(n));
  await watch(p, 'held:b-hz-3');
  await press(p, answerSel('held:b-hz-3', 0));
  await gone(p, 'held:b-hz-3');
  n = await night(p);
  must(n.head === '' && !n.cards.length && n.focus === 'hz-nq', 'after the last: ' + json(n));
});

check('the arrows step a night and keep the cursor; a chip narrows the groups; the month row never makes a third sheet', 'cm', PHONE, async ({ p }) => {
  await seed(p);
  const y = await seedYesterday(p);
  await openNight(p);
  await press(p, NIGHT + ' .hz-arrow[data-args="1"]');
  must((await p.evaluate(() => window.__toasts.join('|'))).indexOf('This is tonight.') >= 0, 'Night after is not held on tonight');
  await press(p, NIGHT + ' .hz-arrow[data-args="-1"]');
  await until(p, (d) => !!document.querySelector('[data-view="ok:' + d + '"]'), y, 'the night before is not drawn');
  must(await p.evaluate(() => document.activeElement.getAttribute('data-args') === '-1' && document.activeElement.classList.contains('hz-arrow')), 'the cursor left the arrow');
  must(await p.evaluate(() => document.querySelector('.hz-arrow[data-args="-1"]').getAttribute('aria-disabled') === 'true'), 'the first night can be left backwards');
  await press(p, NIGHT + ' .k-chip[data-args="off"]');
  let n = await night(p);
  must(n.groups.length === 1 && /^Off · /.test(n.groups[0]), 'the chip: ' + json(n.groups));
  await press(p, NIGHT + ' [data-act="hzMonth"]');
  await sleep(500);
  must(await p.evaluate(() => document.querySelectorAll('.k-sheet:not(.k-page)').length <= 2), 'more than two sheets');
});

/* ================================================================= the night drawn once, and never an old one */

/* The sheet is specified (its model and body made) and a mark arrives before the kit draws it: the night that opens is
 * the one there is now, at once, before any later redraw could mend it. onOpen used to draw the body a second time
 * whatever it said, which laid 164 people out twice (B2); it now draws only what differs. Taking the second drawing
 * away altogether turns this red. Asked on the phone and on the desk, whose hosts draw the spec's body first. */
async function openedAsNow({ p }) {
  await seed(p);
  const r = await p.evaluate(() => {
    const reg = App.registry().sheets, made = reg.hazriNight, tonight = NextHazri.nightOf(Sync.now());
    const groupOf = (root) => { const row = root.querySelector('#hz-n-groups [data-act="hzPerson"][data-args="hz-d6"]'); return row ? row.closest('.k-groupw').querySelector('.k-section-t').textContent : null; };
    const counts = (root) => (root.querySelector('.hz-counts') || {}).textContent || '';
    let specified = null;
    reg.hazriNight = function (args, ctx) {
      reg.hazriNight = made;
      const spec = made(args, ctx);
      const was = document.createElement('div');
      was.innerHTML = spec.body;
      specified = { group: groupOf(was), counts: counts(was) };
      /* Gopal Free, on no bus and so Off, is marked on Leave by somebody else while the sheet opens */
      const mark = { id: 'hz-' + tonight + '-hz-d6-leave-check', night: tonight, crewId: 'hz-d6', mark: 'leave', busId: null, seat: null,
        over: [], via: 'night', madeAt: Sync.now(), receivedAt: Sync.now(), byName: 'Test', updatedAt: Sync.now() };
      S.cache.hazri.push(mark);
      DB.putRaw('hazri', mark);              // and on the device, so that a later load of the store keeps it
      return spec;
    };
    try { App.context(App.isDesk()).open('hazriNight', { date: tonight }); } finally { reg.hazriNight = made; }
    const root = document.querySelector('.dk-detail .dk-d[data-sheet="hazriNight"]') || Array.from(document.querySelectorAll('.k-sheet[data-sheet="hazriNight"]')).pop();
    return { specified, opened: root ? { group: groupOf(root), counts: counts(root) } : null };
  });
  must(r.specified && r.specified.group === 'Off · 4' && /0 leave/.test(r.specified.counts), 'the check did not specify the night before the mark: ' + json(r));
  must(r.opened && r.opened.group === 'Leave · 1' && /1 leave · 0 absent · 3 off/.test(r.opened.counts), 'the night opened as it was specified, not as it is: ' + json(r));
  await sleep(600);
  const n = await night(p);
  must(n.groups.indexOf('Leave · 1') >= 0 && n.rows.some((x) => /Gopal Free/.test(x) && /Marked by Test/.test(x)), 'after a moment: ' + json(n));
}
check('a night specified before a mark arrives opens with the mark (the phone)', 'cm', PHONE, openedAsNow);
check('a night specified before a mark arrives opens with the mark (the desk)', 'u-owner', DESK, openedAsNow);

/* ================================================================= the states of UI 5.5 */

check('loading is a skeleton with no search, and arrives; before the hazri, and a night not on this phone, say so', 'cm', PHONE, async ({ p }) => {
  const tonight = await seed(p);
  await p.evaluate(() => { window.__load = Cache.load; Cache.load = () => new Promise(() => {}); delete S.cache.hazri; return true; });
  await openNight(p);
  must(await p.evaluate((s) => !!document.querySelector(s + ' .k-sk') && !document.querySelector('#hz-nq') && !document.querySelector(s + ' .k-chips'), NIGHT), 'loading is not a skeleton alone');
  await shut(p);
  await p.evaluate(() => { Cache.load = window.__load; return true; });
  await openNight(p);
  await until(p, () => !!document.querySelector('#hz-nq'), null, 'the night did not arrive');
  await shut(p);

  const back = (days) => new Date(Date.parse(tonight + 'T12:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  await openNight(p, { date: back(1) });
  let words = await p.evaluate((s) => document.querySelector(s).textContent, NIGHT);
  must(/Not recorded/.test(words) && /The hazri began on the night of/.test(words), 'before the hazri: ' + words);
  await shut(p);

  await p.evaluate(async (d) => { await DB.putRaw('hazri', { id: 'hn-' + d, night: d, people: {}, items: [], entries: [], updatedAt: Sync.now() }); await Cache.load(['hazri']); return true; }, back(100));
  await p.evaluate(() => { window.__asked = []; NextHazri.fetchMonth = (ctx, ym) => { window.__asked.push(ym); return Promise.resolve(false); }; return true; });
  await openNight(p, { date: back(90) });
  await until(p, (s) => /is not on this phone/.test(document.querySelector(s).textContent), NIGHT, 'the night not on the phone does not say so');
  must(await p.evaluate((d) => window.__asked.length === 1 && window.__asked[0] === d.slice(0, 7) && !document.querySelector('.hz-counts'), back(90)), 'not asked for once, or drawn as an empty night');
});

check('while the first copy arrives the answers are held and say why', 'cm', PHONE, async ({ p }) => {
  await seed(p);
  await p.evaluate(() => { Sync.info = () => ({ status: 'syncing', lastSyncAt: null, tableMax: 9e9, lastRev: 1, lastRevDeferred: 1 }); return true; });
  await openNight(p);
  must(await p.evaluate(() => { const a = document.querySelectorAll('.hz-a'); return a.length === 6 && Array.from(a).every((b) => b.getAttribute('aria-disabled') === 'true' && b.getAttribute('data-why') === 'Wait until everything has arrived.'); }), 'the answers are not held');
  must(await p.evaluate(() => !!document.querySelector('.hz-note') && !!document.querySelector('#hz-nq')), 'no note, or no night');
  await press(p, answerSel('empty:b-hz-2', 0));
  await sleep(400);
  must(await p.evaluate(() => document.querySelectorAll('.hz-item').length === 3 && window.__toasts.indexOf('Wait until everything has arrived.') >= 0), 'a held answer ran, or said nothing');
});

check('with no signal the note shows, a mark is saved on the phone, and his row says Not sent yet', 'cm', PHONE, async ({ p }) => {
  await seed(p);
  await p.setOffline(true);
  await openNight(p);
  must(await p.evaluate(() => /No signal/.test((document.querySelector('.hz-note') || {}).textContent || '')), 'no note');
  await watch(p, 'over:hz-d3');
  await press(p, answerSel('over:hz-d3', 0));
  await gone(p, 'over:hz-d3');
  const n = await night(p);
  must(n.rows.some((r) => /Om Prakash Extra Testwala/.test(r) && /Not sent yet/.test(r)), 'no Not sent yet: ' + json(n.rows));
  must(await p.evaluate(() => window.__toasts.indexOf(W.t('shSavedPhone')) >= 0), 'the toast');
});

/* ================================================================= C5 */

async function sizes({ p }, lang, tag) {
  await seed(p);
  const y = await seedYesterday(p);
  await p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
  const look = async (name) => { await sleep(400); await shot(p, tag + '-' + lang + '-' + name); const c = await cut(p); must(!c.length, name + ' (' + lang + '): ' + c.join(' | ')); };
  await openNight(p);
  await look('night');
  await press(p, answerSel('empty:b-hz-2', 1));
  await top(p, 'hazriBus');
  await look('bus');
  await press(p, '[data-act="hzSeat"][data-args="d1"]');
  await look('bus-names');
  await press(p, '[data-act="ipPick"][data-args="hz-d5"]');
  await look('bus-chosen');
  if (await p.$('.k-sheet')) await p.evaluate(() => { Kit.sheet.closeAll ? Kit.sheet.closeAll() : Kit.sheet.close(); return true; });
  await sleep(700);
  await openNight(p, { date: y });
  await look('yesterday');
  await press(p, answerSel('unset', 1));
  await top(p, 'hazriRan');
  await look('ran');
}
for (const lang of ['en', 'hi']) {
  check('nothing is cut at 360x740, ' + lang, 'cm', PHONE, (t) => sizes(t, lang, 'phone'));
  check('nothing is cut in a 600px sheet at 1366x768, ' + lang, 'cm', DESK, (t) => sizes(t, lang, 'wide'));
  check('nothing is cut on the desk at 1366x768, ' + lang, 'u-owner', DESK, (t) => sizes(t, lang, 'desk'));
  check('nothing is cut on the desk at 1280x720, ' + lang, 'u-owner', SMALL, (t) => sizes(t, lang, 'small'));
}

/* ================================================================= the two choosing sheets: last, because their marks reach the server and stay there */

check('"Choose who was on it" saves On duty for each chosen person and the card goes; "Choose which ran" saves', 'cm', PHONE, async ({ p }) => {
  await seed(p);
  const y = await seedYesterday(p);
  await openNight(p);
  await press(p, answerSel('empty:b-hz-2', 1));
  await top(p, 'hazriBus');
  await sleep(500);
  const save = '[data-sheet="hazriBus"] [data-act="hzBusSave"]';
  must(await p.evaluate((s) => document.querySelector(s).getAttribute('aria-disabled') === 'true' && document.querySelectorAll('[data-act="hzSeat"]').length === 3, save), 'Save is not held, or not three seats');
  const pick = async (seat, who) => {
    await press(p, '[data-sheet="hazriBus"] [data-act="hzSeat"][data-args="' + seat + '"]');
    await press(p, '[data-sheet="hazriBus"] [data-act="ipPick"][data-args="' + who + '"]');
  };
  await pick('d1', 'hz-d5');
  await pick('con', 'hz-c3');
  must(await p.evaluate((s) => document.querySelector(s).textContent.trim() === 'Save: 2 on duty', save), 'the Save label');
  await press(p, save);
  await until(p, () => !document.querySelector('[data-sheet="hazriBus"]') && !document.querySelector('.hz-item[data-item="empty:b-hz-2"]'), null, 'the sheet or the card stays');
  const n = await night(p);
  must(n.head === 'To settle · 2' && n.counts.indexOf('7 on duty') === 0, 'the night after: ' + json(n));
  must(await p.evaluate(() => window.__toasts.indexOf('XX00 HZ 0002: 2 on duty') >= 0), 'the toast');
  await K.srvWait('the two marks', () => {
    const m = K.srvRows('hazri').filter((r) => r.mark === 'duty' && r.busId === 'b-hz-2');
    return m.length === 2 && json(m.map((r) => r.crewId + ' ' + r.seat).sort()) === json(['hz-c3 con', 'hz-d5 d1']);
  }, 30000);
  await shut(p);

  await openNight(p, { date: y });
  await press(p, answerSel('unset', 1));
  await top(p, 'hazriRan');
  await sleep(500);
  const ran = '[data-sheet="hazriRan"] ';
  const before = await p.evaluate((s) => document.querySelectorAll(s + '.fl-check').length, ran);
  must(before === 2, 'the buses with crew are not ticked: ' + before);
  await type(p, ran + '#hz-rq', '0003');
  await press(p, ran + '[data-act="hzTick"][data-args="b-hz-3"]');
  must(await p.evaluate((s) => document.querySelector(s + '[data-act="hzRanSave"]').textContent.trim() === 'Save: 1 bus ran', ran), 'the Save label');
  await press(p, ran + '[data-act="hzRanSave"]');
  await until(p, () => !document.querySelector('[data-sheet="hazriRan"]') && !document.querySelector('.hz-item[data-item="unset"]'), null, 'the sheet or the question stays');
  /* on the phone only: the server takes no mark for a night before the one its own hazri began on, which is today */
  const kept = await p.evaluate(async (d) => (await DB._rawAll('hazri')).filter((r) => r.night === d && r.item === 'unset').map((r) => [r.crewId, r.mark, r.buses || null]).sort(), y);
  must(json(kept) === json([[null, null, ['b-hz-1']], ['hz-c2', 'off', null], ['hz-d4', 'off', null]]), 'what was saved: ' + json(kept));
}, { sends: true });

/* ================================================================= the run */

async function main() {
  try { ORIGIN = 'http://127.0.0.1:' + (await K.startServer()).info.port; } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTHZN_ONLY || new RegExp(process.env.NEXTHZN_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp, c.sends);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message || e).split('\n').join('\n        '));
        if (t) await shot(t.p, 'fail-' + fails).catch(() => {});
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
