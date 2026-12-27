/* The old claims in Saathi Next, in a real Chrome against the real server (old-claims-in-app-ui.md 1.5, 2.1, 2.3, 2.4.2, 3;
 * slice FE-OC7 of old-claims-in-app-frontend-slices.md). Everything the suites over a page of their own (test_next_oldclaims_list.js,
 * test_next_oldclaims.js) cannot say, because it is about what the browser lays out and what a press does on a real page:
 *
 *   OC1  at 360 px in Hindi, a group 4 row whose insurer is 90 characters is exactly as high as one with a short insurer, and each
 *        of its two .oc-l is one line (scrollHeight is the short row's, and it is cut: its text is wider than the line)
 *   OC2  the Claim file row of an old claim with a valid Drive id is an <a> to ClaimRules.driveLink, target _blank,
 *        rel "noopener noreferrer"; the row of an id that is no Drive id is not a link
 *   OC3  with Sync.importOldClaims stubbed to note the time of its first call, the oc-bring button reads the words of ocBringing
 *        at pointerdown, before that first call has been made
 *   OC4  Escape while bringing in asks "Stop bringing them in?" (ocStopQ), and it is not stopped until it is answered
 *
 * Every record is made up: no real claim, Drive id, phone, name or registration. The stub stands in for the one write the app
 * makes: nothing here writes to a server but the test's own, on a throwaway database.
 *
 * Run: node test_next_oldclaims_browser.js        (exits non-zero on any failure)
 * Env: NEXTOC_PORT   port for the server (default 8991; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTOC_ROOT   the tree under test, by default this one: how this check is shown to be able to fail (a copy whose
 *                    insurance.css has `.oc-l { white-space: normal }` turns OC1 red)
 *
 * No PIN and no token is written or printed (next_seam_kit.js: the owner's login is made here, its PIN drawn and typed on the
 * keypad). No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTOC_ROOT || __dirname);
const PORT = Number(process.env.NEXTOC_PORT || 8991);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const { until } = K;
const PHONE = { viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 };

const own = fs.mkdtempSync(path.join(os.tmpdir(), 'next-oc-'));
process.on('exit', () => { try { fs.rmSync(own, { recursive: true, force: true }); } catch (e) { /* tmp */ } });

/* ---- the made-up claims. Every stamp is the import's one time, so none of them reads as picked up (ClaimRules.pickedUp). */
const DAY = 86400000;
const day = (off) => new Date(Date.now() + off * DAY).toISOString().slice(0, 10);
const LONG_HI = ('टेस्ट जनरल बीमा कंपनी लिमिटेड नमूना शाखा कार्यालय परीक्षण बीमा '.repeat(3)).slice(0, 90);
const WORD_ID = (t) => 'TestFileId_' + t + '_abcdef';
function oldClaim(tid, o) {
  const at = Date.now() - 6 * 3600000;
  const claim = { id: 'cl-old-' + tid, incidentId: 'old-' + tid, toldOtherWayAt: Date.now() - 400 * DAY, toldHow: 'before', toldOtherWayBy: null, updatedAt: at,
    accidentAt: Date.now() - 420 * DAY, before: { trackerId: tid, vehicle: 'ZZ99 OC 000' + tid.length, insurer: o.insurer, office: 'Test Office Town', policyNo: 'OCPOL-' + tid,
      driver: 'Test Old Driver', mode: ['od'], workshop: 'Test Workshop', stage: 'survey', docsPending: ['Test document one'], lastMailOn: day(-30),
      fileId: Object.prototype.hasOwnProperty.call(o, 'fileId') ? o.fileId : WORD_ID(tid), folderId: 'TestFolderId_' + tid + '_abcdef', by: 'u-imp', at } };
  if (o.claimNo) { claim.claimNo = o.claimNo; claim.claimNoBy = 'u-imp'; claim.claimNoAt = at; }
  const note = { id: 'cn-old-' + tid, claimId: claim.id, incidentId: claim.incidentId, text: 'Test next action ' + tid, lookAgain: o.look || null, from: 'before', by: 'u-imp', at };
  return [['claims', claim], ['claimnotes', note]];
}
/* short: the plain row. long: 90 characters of insurer. nolink: a file that is no Drive id. badge: a look-again day that has come, so a
   badge stands beside the title (asserted: the row is as high as the rest). */
const RECORDS = [].concat(
  oldClaim('short', { insurer: 'Test Insurer', claimNo: 'TCL/1' }),
  oldClaim('long', { insurer: LONG_HI, claimNo: 'TCL/2' }),
  oldClaim('nolink', { insurer: 'Test Insurer Two', claimNo: 'TCL/3', fileId: 'not a drive id!' }),
  oldClaim('bare', { insurer: '' }),
  oldClaim('badge', { insurer: 'Test Insurer Three', claimNo: 'TCL/4', look: day(0) }),
  oldClaim('badgeod', { insurer: 'Test Insurer Four', claimNo: 'TCL/5', look: day(-3) }),
  oldClaim('badgefut', { insurer: 'Test Insurer Five', claimNo: 'TCL/6', look: day(5) }));
RECORDS.push(['users', { id: 'u-imp', name: 'Test Importer', role: 'owner' }]);
const SEED = `
c = S.db(); rev = S._base_rev(c); now = S.now_ms()
for store, rec in json.loads(${JSON.stringify(JSON.stringify(RECORDS))}):
    rev = S._upsert_record(c, store, rec["id"], rec, now, rev)
c.commit(); c.close()`;

/* the tracker's own file for the import sheet (its key names, not the contract's: ClaimRules.oldIn maps them): three open claims no claim on this server has */
const TRACKER = JSON.stringify([1, 2, 3].map((n) => ({ id: 'T-BR-' + n, stage: 'survey', intimatedOn: day(-200), accidentDate: day(-210), vehicle: 'ZZ99 BR 000' + n,
  claimNo: 'TBR/' + n, insurer: 'Test Insurer', fileLink: WORD_ID('br' + n), folderLink: 'TestFolderId_br' + n + '_abcdef' })));

async function shut(p) {
  for (let i = 0; i < 4; i++) {
    await p.evaluate(() => { const d = document.querySelector('.k-dialog [data-v="1"]'); if (d) d.click(); else if (Kit.sheet.top()) Kit.sheet.close(); return true; });
    if (await until(() => p.evaluate(() => !document.querySelector('[data-sheet]') && !document.querySelector('.k-dialog')), 700)) return;
  }
}
const centre = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s), r = e && e.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, sel);

K.run(() => launch({ dir: own }), async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir }).start();
  await s.py(SEED);
  const [uid, pin] = (await s.addLogins(['owner'])).owner;
  const p = await K.pageOn(await K.device(browser, ORIGIN, PHONE));
  await p.goto(ORIGIN + '/next/');
  await K.signIn(p, uid, pin);
  await K.synced(p);
  await until(() => p.evaluate(() => (S.cache.claims || []).length >= 4 || false), 10000);

  /* ---- OC2: the claim, in English */
  const opened = (name, args) => p.evaluate((a) => { App.sheet(a.name, a.args); return true; }, { name, args });
  await opened('claim', { incidentId: 'old-short' });
  const linked = await until(() => p.$('[data-sheet="claim"] a.oc-link'), 8000);
  const link = !linked ? null : await p.evaluate(() => {
    const a = Array.from(document.querySelectorAll('[data-sheet="claim"] a.oc-link')).filter((x) => x.innerText.indexOf('Claim file') >= 0)[0];
    return a ? { tag: a.tagName, target: a.getAttribute('target'), rel: a.getAttribute('rel'), href: a.getAttribute('href'), want: ClaimRules.driveLink(a.getAttribute('href').split('/')[5], 'file') } : null;
  });
  check('OC2 the Claim file row of an old claim with a valid id is an <a>, target _blank, rel "noopener noreferrer"',
    !!link && link.tag === 'A' && link.target === '_blank' && link.rel === 'noopener noreferrer' && link.href === link.want && /^https:\/\/drive\.google\.com\/file\/d\/TestFileId_short_abcdef\/view$/.test(link.href), link);
  await shut(p);
  await opened('claim', { incidentId: 'old-nolink' });
  await until(() => p.evaluate(() => /Claim file/.test((document.querySelector('[data-sheet="claim"]') || {}).innerText || '')), 8000);
  const plain = await p.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-sheet="claim"] .k-row')).filter((x) => x.innerText.indexOf('Claim file') >= 0);
    return { n: rows.length, tag: rows[0] && rows[0].tagName, href: rows[0] && rows[0].getAttribute('href'), links: document.querySelectorAll('[data-sheet="claim"] a.oc-link').length };
  });
  check('OC2 a file that is no Drive id is not a link (and the folder, which is one, still is)', plain.n === 1 && plain.tag !== 'A' && !plain.href && plain.links === 1, plain);
  await shut(p);

  /* ---- OC3 and OC4: the import sheet with the one write stubbed */
  const file = path.join(dir, 'tracker.json');
  fs.writeFileSync(file, TRACKER);
  await p.evaluate(() => {
    window.__first = null; window.__calls = 0; window.__release = null;
    Sync.importOldClaims = function (batch) {
      if (window.__first === null) window.__first = performance.now();
      window.__calls++;
      return new Promise(function (go) { window.__release = function () { go({ ok: true, results: batch.map(function (i) { return { trackerId: i.trackerId, outcome: 'added' }; }) }); }; });
    };
    window.__down = null;
    document.addEventListener('pointerdown', function (ev) {
      var b = ev.target.closest && ev.target.closest('.k-sheet-act [data-act="ocBring"]');
      if (b) window.__down = { at: performance.now(), label: b.textContent.replace(/\s+/g, ' ').trim(), first: window.__first, ownLabel: (window.W || {}).t ? W.t('ocBringing') : null };
    });
    return true;
  });
  await opened('oldClaims', {});
  await p.waitForSelector('.ix-pick', { timeout: 8000 });
  await (await p.camera('.ix-pick')).take(file);
  const foundOk = await until(() => p.$('.k-sheet-act [data-control="oc-bring"]'), 10000);
  const before = foundOk ? await p.evaluate(() => document.querySelector('.k-sheet-act [data-act="ocBring"]').textContent.replace(/\s+/g, ' ').trim()) : '';
  check('OC3 the file is read and the button says how many it will bring in', before === 'Bring in 3 claims', before);

  let at = await centre(p, '.k-sheet-act [data-act="ocBring"]');
  if (at) {
    await p.mouse.move(at.x, at.y);
    await p.mouse.down();
    await until(() => p.evaluate(() => window.__down !== null), 3000);
    const d = await p.evaluate(() => window.__down);
    const now = await p.evaluate(() => ({ calls: window.__calls, label: document.querySelector('.k-sheet-act [data-act="ocBring"]').textContent.replace(/\s+/g, ' ').trim() }));
    check('OC3 at pointerdown the button already says "Bringing in", and Sync.importOldClaims has not been called',
      !!d && d.label === d.ownLabel && d.label === 'Bringing in' && d.first === null && now.calls === 0, { d, now });
    await p.mouse.up();
    const called = await until(() => p.evaluate(() => window.__first !== null), 5000);
    const order = await p.evaluate(() => ({ down: window.__down && window.__down.at, first: window.__first }));
    check('OC3 the first call comes after the label had changed', called && order.down !== null && order.first > order.down, order);
  } else check('OC3 the Bring in button can be pressed', false, 'no button box');

  /* ---- OC4: still bringing in (the stub has not answered) */
  const bringing = await until(() => p.evaluate(() => !!document.querySelector('#oc-prog')), 3000);
  await p.press('Escape');
  const asked = await until(() => p.evaluate(() => { const d = document.querySelector('.k-dialog'); return d ? d.innerText.replace(/\s+/g, ' ') : ''; }), 3000);
  check('OC4 Escape while bringing in asks "Stop bringing them in?"', bringing && /Stop bringing them in\?/.test(asked || ''), { bringing, asked });
  const stillOpen = await p.evaluate(() => !!document.querySelector('[data-sheet="oldClaims"]'));
  check('OC4 and the sheet is still open until it is answered', stillOpen, stillOpen);
  await p.evaluate(() => { const b = document.querySelector('.k-dialog [data-v="0"], .k-dialog [data-v="cancel"]'); if (b) b.click(); if (window.__release) window.__release(); return true; });
  await until(() => p.evaluate(() => !document.querySelector('.k-dialog')), 3000);
  await shut(p);

  /* ---- OC1: Claims in Hindi at 360 px */
  await p.evaluate(() => { W.setLang('hi'); Session.redraw({ route: true }); return true; });
  await opened('claims', {});
  const rows = await until(() => p.evaluate(() => document.querySelectorAll('[data-control="cl-row"] .oc-l').length >= 8), 10000);
  const m = await p.evaluate(() => {
    const out = { lang: document.documentElement.lang, rows: {} };
    Array.from(document.querySelectorAll('[data-control="cl-row"]')).forEach((r) => {
      const ls = Array.from(r.querySelectorAll('.oc-l'));
      if (!ls.length) return;
      out.rows[r.getAttribute('data-args')] = { h: r.offsetHeight - parseFloat(getComputedStyle(r).borderBottomWidth), t: r.querySelector('.k-row-title').offsetHeight, w: r.offsetWidth,
        /* the registration, the first part of the title before ' · ', must lie wholly inside the title's box: the accident date may be cut, the bus may not */
        reg: (() => { const ti = r.querySelector('.k-row-title'), tn = ti.firstChild, txt = ti.textContent, k = txt.indexOf(' \u00b7 '), rg = document.createRange();
          rg.setStart(tn, 0); rg.setEnd(tn, k < 0 ? txt.length : k); const a = rg.getBoundingClientRect(), b = ti.getBoundingClientRect();
          return { text: txt.slice(0, k < 0 ? txt.length : k), whole: a.right <= b.right + 0.5 && a.width > 0, badge: !!r.querySelector('.k-badge'), below: (() => { const g = r.querySelector('.k-badge'); return !g || g.getBoundingClientRect().top >= b.bottom - 1; })(), lines: a.height < 40 }; })(),
        lines: ls.map((l) => ({ sh: l.scrollHeight, ch: l.clientHeight, lh: parseFloat(getComputedStyle(l).lineHeight), cut: l.scrollWidth > l.clientWidth, t: l.textContent.length })) };
    });
    return out;
  });
  const short = m.rows['old-short'], long = m.rows['old-long'];
  check('OC1 Claims draws its seven group 4 rows, in Hindi, at 360 px', rows && Object.keys(m.rows).length === 7 && /^hi/.test(m.lang) && short && long && long.w <= 360, m);
  if (short && long) {
    check('OC1 the row whose insurer is 90 characters is as high as the one with a short insurer', short.h === long.h && short.h > 0, { short: short.h, long: long.h });
    /* every group 4 row, the one with a look-again badge too: oc-row holds the title to one line, so a badge beside it cannot make the row taller
       (flow review, finding 5: 93 px against 75 at 360 px). The hairline under a row is not counted: the last of a group has none. */
    const allRows = Object.keys(m.rows).map((k) => m.rows[k].h);
    check('OC1 every group 4 row has the one height, the one with a look-again badge included', allRows.length === 7 && allRows.every((h) => h === allRows[0]), m.rows);
    const badged = Object.keys(m.rows).filter((k) => m.rows[k].reg.badge);
    check('OC1 the look-again rows (overdue, today, in the future) show the registration whole, beside no badge on the title line', badged.length === 3 && badged.every((k) => m.rows[k].reg.whole && m.rows[k].reg.below && /^ZZ99 OC \d{4}$/.test(m.rows[k].reg.text)),
      badged.map((k) => [k, m.rows[k].reg]));
    const one = short.lines[0].sh;
    check('OC1 each .oc-l of that row is one line: its scrollHeight is the short row\'s and its line-height\'s, not two lines',
      long.lines.length === 2 && long.lines.every((l) => l.sh === one && l.sh === l.ch && (!isFinite(l.lh) || l.sh === l.lh)), { long: long.lines, one });
    check('OC1 and the 90 characters are cut by the line, not shortened by the fixture (the first line\'s text is wider than the line)', long.lines[0].t >= 90 && long.lines[0].cut, long.lines[0]);
  }
  await shut(p);

  /* the same in English: the 93 px row was English too, and the registration must be whole there as well */
  await p.evaluate(() => { W.setLang('en'); Session.redraw({ route: true }); return true; });
  await opened('claims', {});
  await until(() => p.evaluate(() => document.querySelectorAll('[data-control="cl-row"] .oc-l').length >= 8), 10000);
  const en = await p.evaluate(() => Array.from(document.querySelectorAll('[data-control="cl-row"]')).filter((r) => r.querySelector('.oc-l')).map((r) => {
    const ti = r.querySelector('.k-row-title'), txt = ti.textContent, k = txt.indexOf(' \u00b7 '), rg = document.createRange();
    rg.setStart(ti.firstChild, 0); rg.setEnd(ti.firstChild, k < 0 ? txt.length : k);
    const a = rg.getBoundingClientRect(), b = ti.getBoundingClientRect();
    const g = r.querySelector('.k-badge');
    return { h: r.offsetHeight - parseFloat(getComputedStyle(r).borderBottomWidth), text: txt.slice(0, k < 0 ? txt.length : k), whole: a.right <= b.right + 0.5 && a.width > 0, badge: !!g, below: !g || g.getBoundingClientRect().top >= b.bottom - 1 };
  }));
  check('OC1 in English too: seven rows of one height, and the registration whole on each of the three look-again rows', en.length === 7 && en.every((x) => x.h === en[0].h)
    && en.filter((x) => x.badge).length === 3 && en.filter((x) => x.badge).every((x) => x.whole && x.below && /^ZZ99 OC \d{4}$/.test(x.text)), en);
  await shut(p);

  const bad = K.threw(p);
  check('no script error was thrown on the page', !bad.length, bad);
});
