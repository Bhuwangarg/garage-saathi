/* A person's month of the crew hazri (next/sheets/hazripersonmonth.js) in a real Chrome against the real server:
 * checks C5, C15 and C20 of docs/v2/plan/crew-hazri-ui.md. The words, the message and the roster rules are
 * test_next_hazri_personmonth.js (node).
 *
 * The server does not serve the hazri yet (its own slice), so last month's stored nights and its close are put into the
 * phone's own database here, in the shape the server writes them, and nothing in this file sends a mark.
 *
 * Run: node test_next_hazri_personmonth_browser.js
 * Env: NEXTHZPM_PORT   unset: a port the system picks
 *      NEXTHZPM_ONLY   a pattern: only the checks whose name it matches run
 *      CHROME_BIN      the Chrome to drive
 * Every record is invented; every login gets a random PIN, never printed. */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const FIXTURE = `
rec("buses", "b-hz-1", {"regNo": "XX00 HZ 0001", "model": "Test Coach", "status": "active", "odometer": 1000})
def man(rid, name, phone, **more):
    data = {"name": name, "crewRole": "driver", "status": "active", "phone": phone}
    data.update(more)
    rec("drivers", rid, data)
man("d-hz-1", "Test Ramesh Kumar Shekhawat", "9000000001", busId="b-hz-1")
man("d-hz-3", "Test Dinesh", "9000000003")
man("d-hz-4", "Test Mahesh Sharing", "9000000003")
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const K = kit({ prefix: 'NEXTHZPM', tag: 'hzpm', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE });
const PHONE = { width: 360, height: 740 }, DESK = { width: 1366, height: 768 }, SMALL = { width: 1280, height: 720 };
const SHEET = '[data-sheet="hazriPersonMonth"]';
const SEND = SHEET + ' [data-act="hzSend"]';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (cond, why) => { if (!cond) throw new Error(why); };
const json = (v) => JSON.stringify(v);
let ORIGIN = '', browser = null;

async function fresh(uid, vp, lang) {
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((a) => { try { localStorage.setItem('v2SyncUrl', a.u); } catch (e) { /* none */ } }, { u: ORIGIN });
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
  if (lang) await p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
  /* last month, stored and closed, as the server would have written it: d-hz-1 and d-hz-3 on duty but for a few nights */
  await p.evaluate(async () => {
    const tonight = NextHazri.nightOf(Sync.now());
    const y = Number(tonight.slice(0, 4)), m = Number(tonight.slice(5, 7));
    const ym = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
    const days = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) {
      const night = ym + '-' + String(d).padStart(2, '0');
      const mark = d === 3 || d === 4 ? 'off' : d >= 10 && d <= 12 ? 'leave' : d === 20 ? 'absent' : 'duty';
      const one = { mark, busId: mark === 'duty' ? 'b-hz-1' : null, seat: mark === 'duty' ? 'd1' : null, rests: 'end' };
      /* the server's own shape, from the rules it shares with the phone, with this night's two marks put in */
      const rec = NextHazri.rules.propose({ night, ended: true, at: NextHazri.nightBounds(night).end, crew: S.cache.drivers, logins: {}, buses: S.cache.buses, list: null, checks: [], entries: [] });
      Object.assign(rec, { id: 'hn-' + night, people: { 'd-hz-1': one, 'd-hz-3': one }, items: [], entries: [] });
      await DB.putRaw('hazri', rec);
    }
    await DB.putRaw('hazri', { id: 'hm-' + ym, month: ym, closedByName: 'Test Owner', closedAt: NextHazri.nightBounds(tonight).start - 3600000 });
    await Cache.load(NextHazri.STORES);
    window.__opened = []; window.__copied = []; window.__toasts = [];
    window.open = function (u) { window.__opened.push(String(u)); return null; };
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (t) => { window.__copied.push(String(t)); return Promise.resolve(); } } });
    const was = Kit.toast; Kit.toast = function (s) { window.__toasts.push(String(s)); return was.apply(this, arguments); };
    return true;
  });
  await sleep(500);
  return { ctx, p, errors };
}
async function until(p, fn, arg, why) {
  try { await p.waitForFunction(fn, arg, { timeout: 8000 }); } catch (e) { throw new Error(why); }
}
async function open(p, crewId) {
  await p.evaluate((id) => { App.sheet('hazriPersonMonth', { crewId: id }); return true; }, crewId);
  await until(p, (s) => !!document.querySelector(s + ' .hz-tiles'), SHEET, 'the person\'s month never drew');
  await sleep(500);
}
async function monthBefore(p) {
  await p.click(SHEET + ' [data-act="hzBefore"]');
  await until(p, (s) => !!document.querySelector(s + ' .hz-state-ok'), SHEET, 'the month before is not drawn closed');
}
const button = (p) => p.evaluate((s) => {
  const b = document.querySelector(s), h = b.parentNode.querySelector('.k-hint');
  return { off: b.getAttribute('aria-disabled') === 'true', hint: h ? h.textContent : '' };
}, SEND);
const word = (p, id, args) => p.evaluate((a) => W.t(a.id, a.args), { id, args });
const opened = (p) => p.evaluate(() => window.__opened.slice());

const CHECKS = [];
const check = (name, who, vp, fn, lang) => CHECKS.push({ name, who, vp, fn, lang });

check('C20: the person sheet\'s duty nights are the month\'s On duty total for him, and there is no Days in', 'cm', PHONE, async (t) => {
  const p = t.p;
  await p.evaluate(() => { App.sheet('person', { id: 'd-hz-1' }); return true; });
  const row = '[data-sheet="person"] [data-control="hazri-person-month"]';
  await until(p, (s) => { const r = document.querySelector(s); return !!r && /\d/.test((r.querySelector('.k-row-right') || r).textContent); }, row, 'no duty nights row with a figure');
  const got = await p.evaluate((s) => {
    const now = Sync.now(), ym = NextHazri.monthOf(NextHazri.nightOf(now));
    const him = NextHazri.month(S.cache, ym, now).people.filter((x) => x.crewId === 'd-hz-1')[0];
    const r = document.querySelector(s);
    return { row: r.textContent, total: him ? him.totals.duty : 0, sheet: document.querySelector('[data-sheet="person"]').textContent, days: W.t('n4FlAttendance'), title: W.t('hzTitle') };
  }, row);
  must(new RegExp('\\D' + got.total + '$').test(got.row.trim()), 'the row says ' + json(got.row) + ', the month ' + got.total);
  must(got.sheet.indexOf(got.days) < 0, 'a crew record\'s sheet says ' + got.days);
  must(got.sheet.indexOf(got.title) >= 0, 'no ' + got.title + ' head');
  await sleep(400);
  await p.click(row);
  await until(p, (s) => !!document.querySelector(s + ' .hz-tiles'), SHEET, 'the row does not open his month');
});

check('C15: Send waits for the close; in a closed month it opens WhatsApp to his own number with both blocks', 'cm', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'd-hz-1');
  let b = await button(p);
  must(b.off && b.hint === await word(p, 'hzSendWhy'), 'an open month: ' + json(b));
  await p.click(SEND);
  await sleep(300);
  must((await opened(p)).length === 0, 'an open month was sent');
  await monthBefore(p);
  b = await button(p);
  must(!b.off && !b.hint, 'a closed month, his own number: ' + json(b));
  must(await p.evaluate((s) => document.querySelector(s + ' [data-act="hzBefore"]').getAttribute('aria-disabled') === 'true', SHEET), 'a month before the first can be stepped to');
  must(await p.evaluate((s) => document.activeElement !== document.body, SHEET), 'the focus is lost after a month change');
  await p.click(SEND);
  await until(p, () => window.__opened.length === 1, null, 'Send opened nothing');
  const url = (await opened(p))[0];
  must(/^https:\/\/wa\.me\/919000000001\?text=/.test(url), 'not wa.me with 91 and ten digits: ' + url.slice(0, 40));
  const msg = decodeURIComponent(url.split('?text=')[1]);
  const blocks = msg.split('\n\n');
  must(blocks.length === 2 && /महालक्ष्मी ट्रैवल्स/.test(blocks[0]) && /Mahalaxmi Travels: hazri for /.test(blocks[1]), 'not the two blocks: ' + msg);
  must(/Off: 2 · Leave: 3 · Absent: 1/.test(blocks[1]) && /Leave: 10, 11, 12 /.test(blocks[1]) && /by Test Owner/.test(blocks[1]), 'the English block: ' + blocks[1]);
});

check('C15: a number on two records is not sent to, and the other name is said', 'cm', PHONE, async (t) => {
  const p = t.p;
  await open(p, 'd-hz-3');
  await monthBefore(p);
  const b = await button(p);
  must(b.off && b.hint === await word(p, 'hzShared', ['Test Mahesh Sharing']), 'a shared number: ' + json(b));
  await p.click(SEND);
  await sleep(300);
  must((await opened(p)).length === 0, 'a shared number was sent to');
});

check('C15: on the desk the clipboard holds the same words', 'u-owner', DESK, async (t) => {
  const p = t.p;
  await open(p, 'd-hz-1');
  await monthBefore(p);
  await p.click(SEND);
  await until(p, () => window.__opened.length === 1 && window.__copied.length === 1, null, 'the desk did not both open and copy');
  const r = await p.evaluate(() => ({ url: window.__opened[0], text: window.__copied[0], toasts: window.__toasts.slice(), said: W.t('hzCopied') }));
  must(decodeURIComponent(r.url.split('?text=')[1]) === r.text, 'the clipboard differs from the message');
  must(r.toasts.indexOf(r.said) >= 0, 'the copy is not said: ' + json(r.toasts));
});

/* C5: nothing in the sheet or its footer is wider than its box */
const WIDE = (s) => {
  const root = document.querySelector(s), bad = [];
  Array.from(root.querySelectorAll('*')).concat([root]).forEach((e) => {
    const own = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
    const box = /k-sheet-body|dk-d-body|k-sheet-act/.test(String(e.className));
    if ((own || box) && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && !/k-vh/.test(String(e.className))) bad.push(e.className + ' "' + e.textContent.slice(0, 40) + '" ' + e.scrollWidth + '>' + e.clientWidth);
  });
  return { bad, foot: !!root.querySelector('.k-sheet-act [data-act="hzSend"]'), rows: root.querySelectorAll('[data-act="hzNight"]').length };
};
[['360x740', 'cm', PHONE], ['a 600px sheet at 1366x768', 'cm', DESK], ['the desk at 1366x768', 'u-owner', DESK], ['the desk at 1280x720', 'u-owner', SMALL]].forEach(([name, who, vp]) => {
  ['en', 'hi'].forEach((lang) => check('C5: ' + name + ', ' + lang, who, vp, async (t) => {
    const p = t.p;
    for (const crewId of ['d-hz-1', 'd-hz-3']) {
      await p.evaluate(() => { if (!document.querySelector('.dk-detail .dk-d')) Kit.sheet.close(); return true; });
      await sleep(400);
      await open(p, crewId);
      for (const step of [0, 1]) {
        if (step) await monthBefore(p);
        const r = await p.evaluate(WIDE, SHEET);
        must(r.foot && (!step || r.rows > 20), 'not drawn: ' + json(r));
        must(!r.bad.length, crewId + ' wider than its box: ' + json(r.bad));
      }
    }
  }, lang));
});

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  ORIGIN = 'http://127.0.0.1:' + K.port();
  browser = await launch();
  let fails = 0;
  const only = process.env.NEXTHZPM_ONLY;
  try {
    for (const c of CHECKS.filter((x) => !only || new RegExp(only).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp, c.lang);
        await c.fn(t);
        must(!t.errors.length, 'page errors: ' + t.errors.join(' | '));
        console.log('  ok  ' + c.name);
      } catch (e) {
        fails++;
        console.log(' FAIL ' + c.name + '\n        ' + String((e && e.message) || e).split('\n').join('\n        '));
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
main().catch(async (e) => { console.log(' FAIL harness\n        ' + ((e && e.stack) || e)); await K.stopServer().catch(() => {}); process.exit(1); });
