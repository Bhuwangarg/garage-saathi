/* "Hazri for the month" (next/sheets/hazrimonth.js) in a real Chrome against the real server: the owner's Close with an
 * item open and with none, the strip's scale and the sticky head, Download with no signal, and nothing cut off in either
 * language at the four widths. Spec: docs/v2/plan/crew-hazri-ui.md checks C5, C13 and C18. The markup, the file and the
 * footer's states are test_next_hazri_month.js (node).
 *
 * The stored nights of last month are written into the server's table by the fixture, as its own night-end does, with
 * the hazri's first night set to the first of that month. The item is answered and the month closed by the real server.
 *
 * Run: node test_next_hazri_month_browser.js     (NEXTHZM_PORT unset: a port the system picks)
 * Env: NEXTHZM_ONLY  a pattern of check names · CHROME_BIN */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';
const kit = require('./v2_browser_kit.js');
const { launch } = require('./next_cdp.js');

const now = new Date();
const PM = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const YM = PM.getFullYear() + '-' + String(PM.getMonth() + 1).padStart(2, '0');
const N = new Date(PM.getFullYear(), PM.getMonth() + 1, 0).getDate();

const FIXTURE = `
rec("meta", "garage", {"key": "garage", "name": "Test Garage"})
rec("buses", "b-hz-1", {"regNo": "XX00 HZ 0001", "model": "Test Coach", "status": "active", "odometer": 100, "company": "Test Company"})
for i in range(1, 101):
    rec("drivers", "d-hz-%03d" % i, {"name": "Test Driver %03d" % i, "crewRole": "driver" if i <= 70 else "conductor", "status": "active", "busId": "b-hz-1"})
make_user("cm", "Test Crew Manager", "crewmanager")
`;
const AFTER = `
c = S.db()
top = c.execute("SELECT MAX(rev) FROM records").fetchone()[0] or 0
for d in range(1, ${N} + 1):
    date = "${YM}-%02d" % d
    people = {}
    for i in range(1, 101):
        mark = ("duty", "duty", "duty", "off", "leave", "absent")[(i + d) % 6]
        people["d-hz-%03d" % i] = {"mark": mark, "rests": "end", "busId": "b-hz-1" if mark == "duty" else None, "seat": None}
    items = []
    if d == 5:
        people["d-hz-007"] = {"mark": "off", "rests": "end", "item": "over:d-hz-007"}
        items = [{"id": "over:d-hz-007", "kind": "over", "crewId": "d-hz-007", "ref": {"busId": "b-hz-1"}, "answers": [
            {"effects": [{"crewId": "d-hz-007", "mark": "off"}]},
            {"effects": [{"crewId": "d-hz-007", "mark": "duty", "busId": "b-hz-1", "seat": "d1"}]}]}]
    S._upsert_record(c, "hazri", "hn-" + date, {"id": "hn-" + date, "night": date, "entries": [], "people": people, "items": items,
        "list": ["b-hz-1"], "listSet": True, "buses": {"b-hz-1": {"reg": "XX00 HZ 0001", "checks": []}},
        "busCounts": {"noGate": 1, "emptySeat": 0}}, now, top + d)
c.commit()
c.close()
`;
const K = kit({ prefix: 'NEXTHZM', tag: 'hzm', root: __dirname, pinUsers: ['u-owner'], fixture: FIXTURE, after: AFTER,
  env: { HAZRI_FIRST_NIGHT: YM + '-01' } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (cond, why) => { if (!cond) throw new Error(why); };
const PHONE = { width: 360, height: 740 }, SHEET = { width: 1200, height: 768 }, PC = { width: 1366, height: 768 };
const DESK = PC, SMALLDESK = { width: 1280, height: 720 };

let browser = null;
async function fresh(uid, vp) {
  const origin = 'http://127.0.0.1:' + K.port();
  const ctx = await browser.newContext({ viewport: vp });
  await ctx.addInitScript((u) => { try { localStorage.setItem('v2SyncUrl', u); } catch (e) { /* none */ } }, origin);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(origin + '/next/');
  await p.waitForSelector('.si [data-act="start"], .si [data-act="face"]');
  if (await p.$('.si [data-act="start"]')) await p.click('.si [data-act="start"]');
  const face = '.si [data-act="face"][data-args="' + uid + '"]';
  await p.waitForSelector(face + ', .si [data-act="all"]');
  if (!(await p.$(face))) await p.click('.si [data-act="all"]');
  await p.click(face);
  await p.waitForSelector('.si-pad');
  for (const d of K.pinOf(uid)) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]');
  await p.waitForSelector('#frame:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => { try { const r = Session.replica(); return !!r && !r.filling && !!Sync.info().lastSyncAt && (Cache.load(NextHazri.STORES), (S.cache.hazri || []).length > 0); } catch (e) { return false; } }, null, { timeout: 90000 });
  await p.evaluate(() => { window.__toasts = []; const was = Kit.toast; Kit.toast = function (m) { window.__toasts.push(String(m)); return was.apply(this, arguments); }; return true; });
  await sleep(500);
  return { ctx, p, errors };
}
const SHEETSEL = '[data-sheet="hazriMonth"]';
const openMonth = async (p, ym) => {
  await p.evaluate((a) => { App.context(false).open('hazriMonth', { ym: a }); return true; }, ym);
  await p.waitForSelector(SHEETSEL + ' .hz-mrow');
  await sleep(450);
};
const closeAll = async (p) => { await p.evaluate(() => { while (Kit.sheet.top()) { Kit.sheet.close(); break; } return true; }); await sleep(450); };
const has = (p, sel) => p.evaluate((s) => !!document.querySelector(s), sel);

/* every element that holds words of its own is as wide as they are, and nothing scrolls sideways */
const cut = (p, root) => p.evaluate((sel) => {
  const out = [];
  document.querySelectorAll(sel).forEach((top) => {
    [top].concat(Array.from(top.querySelectorAll('*'))).forEach((e) => {
      /* the night numbers spill over their own cell by design (hazri.css) */
      if (e.closest('.hz-scale')) return;
      const words = Array.from(e.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
      const scrolls = /k-sheet-body|dk-d-body/.test(e.className);
      if ((words || scrolls) && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) out.push((e.className || e.tagName) + ' "' + e.textContent.slice(0, 40) + '"');
    });
  });
  return out.slice(0, 6);
}, root);

const CHECKS = [];
const check = (name, who, vp, fn) => CHECKS.push({ name, who, vp, fn });

check('C5: nothing cut off, English and Hindi, at the phone, the 600px sheet and both desks', 'u-owner', PHONE, async (t) => {
  for (const [vp, who] of [[PHONE, 'phone'], [SHEET, '600px sheet'], [DESK, 'desk 1366'], [SMALLDESK, 'desk 1280']]) {
    const x = vp === PHONE ? t : await fresh('u-owner', vp);
    try {
      for (const lang of ['en', 'hi']) {
        await x.p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
        await openMonth(x.p, YM);
        const root = (await has(x.p, '.dk-d' + SHEETSEL)) ? '.dk-d' + SHEETSEL : '.k-sheet' + SHEETSEL;
        must(/desk/.test(who) === /dk-d/.test(root), who + ': drawn in ' + root);
        must(await has(x.p, root + ' [data-act="hzSettle"]'), who + ': no footer');
        let bad = await cut(x.p, root);
        must(!bad.length, who + ' ' + lang + ': ' + bad.join(' | '));
        /* the dialog, with the item taken out of what this page holds */
        await x.p.evaluate((ym) => {
          const rec = S.cache.hazri.filter((r) => r.id === 'hn-' + ym + '-05')[0];
          window.__items = rec.items; rec.items = []; return true;
        }, YM);
        await closeAll(x.p);
        await openMonth(x.p, YM);
        await x.p.click(SHEETSEL + ' [data-act="hzClose"]');
        await x.p.waitForSelector('.k-dlg-ok');
        await sleep(350);
        bad = await cut(x.p, '.k-dialog');
        bad = bad.concat(await cut(x.p, root));
        must(!bad.length, who + ' ' + lang + ' close: ' + bad.join(' | '));
        await x.p.click('.k-dialog [data-v="0"]');
        await sleep(300);
        await x.p.evaluate((ym) => { S.cache.hazri.filter((r) => r.id === 'hn-' + ym + '-05')[0].items = window.__items; return true; }, YM);
        await closeAll(x.p);
      }
      must(!x.errors.length, 'page errors: ' + x.errors.join(' | '));
    } finally { if (x !== t) await x.ctx.close(); }
  }
});

/* the-flow-7: a registration wider than the fixture's (152px of 162 for "Conductor · XX00 HZ 0001") is what tells one
 * conductor's bus from another's, so it is the role word that gives way, never the registration. */
check('C5: a wide registration stays whole on a phone, in English and Hindi; the role gives way', 'u-owner', PHONE, async (t) => {
  await t.p.evaluate(() => { S.cache.buses = S.cache.buses.map((b) => b.id === 'b-hz-1' ? Object.assign({}, b, { regNo: 'WW00 MW 0000' }) : b); return true; });
  for (const lang of ['en', 'hi']) {
    await t.p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
    await openMonth(t.p, YM);
    const rows = await t.p.evaluate((sel) => Array.from(document.querySelectorAll(sel + ' .hz-mrow')).map((r) => {
      const sub = r.querySelector('.hz-mname > span'), box = sub.getBoundingClientRect(), range = document.createRange();
      const text = sub.textContent, at = text.indexOf('WW00 MW 0000');
      let node = null, off = at;
      const walk = document.createTreeWalker(sub, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) { const n = walk.currentNode; if (off < n.textContent.length) { node = n; break; } off -= n.textContent.length; }
      if (!node || off + 12 > node.textContent.length) return { text, whole: false };
      range.setStart(node, off); range.setEnd(node, off + 12);
      const reg = range.getBoundingClientRect();
      return { text, whole: reg.left >= box.left - 0.5 && reg.right <= box.right + 0.5 && reg.width > 40 };
    }), SHEETSEL);
    must(rows.length >= 30, lang + ': ' + rows.length + ' rows');
    const cut = rows.filter((r) => !r.whole), after = rows.filter((r) => !/^WW00 MW 0000 · /.test(r.text));
    must(!cut.length, lang + ': the registration is cut in ' + cut.length + ' rows, e.g. "' + (cut[0] || {}).text + '"');
    must(!after.length, lang + ': the role comes first, so the ellipsis would take the registration, in ' + after.length + ' rows, e.g. "' + (after[0] || {}).text + '"');
    await closeAll(t.p);
  }
});

check('C5: the 600px sheet at 1366x768 (the crew manager), no footer', 'cm', PC, async (t) => {
  for (const lang of ['en', 'hi']) {
    await t.p.evaluate((l) => { W.setLang(l); Session.redraw(); return true; }, lang);
    await openMonth(t.p, YM);
    const bad = await cut(t.p, '.k-sheet' + SHEETSEL);
    must(!bad.length, lang + ': ' + bad.join(' | '));
    must(!(await has(t.p, SHEETSEL + ' [data-act="hzClose"], ' + SHEETSEL + ' [data-act="hzSettle"]')), 'a footer without hazriClose');
    await closeAll(t.p);
  }
});

check('C18: the scale is hidden below 600px and a grid from 600px; the head sticks', 'u-owner', PHONE, async (t) => {
  for (const [vp, shown] of [[PHONE, 'none'], [SHEET, 'grid'], [DESK, 'grid']]) {
    const x = vp === PHONE ? t : await fresh('u-owner', vp);
    try {
      await openMonth(x.p, YM);
      const got = await x.p.evaluate(() => {
        const head = document.querySelector('.hz-head'), body = head.closest('.k-sheet-body, .dk-d-body');
        const out = { scale: getComputedStyle(document.querySelector('.hz-scale')).display, position: getComputedStyle(head).position };
        body.scrollTop = 3000;
        return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => {
          out.scrolled = body.scrollTop; out.gap = head.getBoundingClientRect().top - body.getBoundingClientRect().top; done(out);
        })));
      });
      must(got.scale === shown, vp.width + 'px: .hz-scale is ' + got.scale);
      must(got.position === 'sticky' && got.scrolled >= 2900 && Math.abs(got.gap) <= 1, vp.width + 'px: ' + JSON.stringify(got));
    } finally { if (x !== t) await x.ctx.close(); }
  }
});

check('Download: saved with a signal, held with none', 'u-owner', PHONE, async (t) => {
  await openMonth(t.p, YM);
  await t.p.evaluate(() => { window.__files = []; const was = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__files.push(this.download); else was.apply(this); }; return true; });
  await t.p.click(SHEETSEL + ' [data-act="hzDl"]');
  must((await t.p.evaluate(() => window.__files.join())) === 'hazri-' + YM + '.csv', 'no file');
  await closeAll(t.p);
  await t.p.setOffline(true);
  await openMonth(t.p, YM);
  must(await has(t.p, SHEETSEL + ' [data-act="hzDl"][aria-disabled="true"]'), 'Download is not held with no signal');
  await t.p.click(SHEETSEL + ' [data-act="hzDl"]');
  must((await t.p.evaluate(() => window.__files.length)) === 1, 'a file was made with no signal');
  await t.p.setOffline(false);
});

check('C13: an item open: Settle first, which opens its night; none open: the dialog, then green', 'u-owner', PHONE, async (t) => {
  const p = t.p;
  await openMonth(p, YM);
  const label = await p.evaluate((s) => document.querySelector(s + ' .k-sheet-act').textContent, SHEETSEL);
  must(label === 'Settle 1 item first', 'the footer reads "' + label + '"');
  must(!(await has(p, SHEETSEL + ' [data-act="hzClose"]')), 'Close is drawn with an item open');
  /* hazriNight is another slice's: what it is asked for is what is judged */
  await p.evaluate(() => { const reg = App.registry().sheets; window.__night = reg.hazriNight; reg.hazriNight = (a) => { window.__asked = a.date; return { name: 'hazriNight', title: 'night', body: '' }; }; return true; });
  await p.click(SHEETSEL + ' [data-act="hzSettle"]');
  await sleep(500);
  must((await p.evaluate(() => window.__asked)) === YM + '-05', 'the oldest night was not opened');
  await closeAll(p);
  await closeAll(p);

  /* the item answered for real, and the answer on the server before Close is asked */
  await p.evaluate((date) => {
    const ctx = App.context(false), cache = {};
    NextHazri.STORES.forEach((n) => { cache[n] = ctx.rows(n); });
    return NextHazri.answer(ctx, NextHazri.night(cache, date, Date.now()).items[0], 0).then(() => { Sync.tick(); return true; });
  }, YM + '-05');
  await K.srvWait('the answer', () => K.srvRows('hazri').some((r) => r.item === 'over:d-hz-007'));
  await openMonth(p, YM);
  await p.click(SHEETSEL + ' [data-act="hzClose"]');
  await p.waitForSelector('.k-dlg-ok');
  await sleep(350);
  must(!(await has(p, SHEETSEL + ' .hz-state-ok')), 'drawn closed before the dialog was answered');
  await p.click('.k-dlg-ok');
  await p.waitForSelector(SHEETSEL + ' .hz-state-ok', { timeout: 20000 });
  await sleep(300);
  const after = await p.evaluate((s) => ({ foot: document.querySelector(s + ' .k-sheet-act').textContent, toasts: window.__toasts.join('|'),
    focus: document.activeElement.className }), SHEETSEL);
  must(after.foot === '' && /is closed/.test(after.toasts) && /k-sheet-title/.test(after.focus), JSON.stringify(after));
  must(!!K.srvRec('hazri', 'hm-' + YM), 'the server holds no closed month');
});

async function main() {
  try { await K.startServer(); } catch (e) { console.log(' FAIL the server did not start: ' + e.message); process.exit(1); }
  browser = await launch();
  let fails = 0;
  try {
    for (const c of CHECKS.filter((x) => !process.env.NEXTHZM_ONLY || new RegExp(process.env.NEXTHZM_ONLY).test(x.name))) {
      let t = null;
      try {
        t = await fresh(c.who === 'cm' ? K.idOf('cm') : c.who, c.vp);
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
