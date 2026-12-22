/* Logins on a bad line, in a real Chrome against the real server: the server takes a call and never answers it, or does
 * what was asked and its answer is lost. The sheets are Saathi Next's own (next/sheets/logins.js), pressed as a person
 * presses them; what the server has made of it is read back from the server.
 *
 * Until 22 Dec 2026 none of the calls that make or change a login had a limit, so "Working" and "Saving" stayed for as
 * long as the server hung; and every failure was told as "not done", which after a lost answer is untrue. A login added
 * that way was said to be "Not saved", and the second press made a second login of the same name.
 *   L1  each of the five calls is given up on; it is known apart whether the server said no, the phone has no
 *       connection, or nobody can say; an answer that is slow but comes is taken
 *   L2  a login renamed or deleted: no answer is told as no answer, and pressed again it is done and said to be done
 *   L3  a login added: however often it is pressed, in the same form or in one opened again, there is one login, and the
 *       PIN typed last is its PIN
 *
 * Run: node test_next_login_line_browser.js        (exits non-zero on any failure)
 * Env: NEXTLOGIN_PORT  port for the server (default 8799; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTLOGIN_ROOT  the tree under test, by default this one
 *      NEXTLOGIN_ONLY  a pattern: only the scenes whose name it matches run
 *
 * THE LINE is told apart by person and by path, so the scenes run side by side, each with a person of its own on a phone
 * of their own: "hang" never answers till it is told something else, "mute" does the work and loses the answer, "cut"
 * closes the line with nothing done, "slow 3" answers three seconds later, "fail 403" says so. It stands until it is
 * taken off: Chrome sends a request again by itself when a kept connection closes on it.
 * THE PAGE'S CLOCK. A wait of a second and more is divided by window.__hurry, so a limit is not waited out in full; it is
 * one again as soon as the call is out, so nothing else is hurried.
 * WHAT WAS SAID: every toast is kept in window.__said, since one is gone after three seconds.
 *
 * No PIN is written here or printed: they are drawn when the check runs, and compared inside the server or the page.
 * No Chrome: NOT MEASURED, and the suite exits 0. */
'use strict';
const { randomInt } = require('crypto');
const { launch } = require('./next_cdp.js');
const K = require('./next_seam_kit.js');
const path = require('path');

const ROOT = path.resolve(process.env.NEXTLOGIN_ROOT || __dirname);
const PORT = Number(process.env.NEXTLOGIN_PORT || 8799);
const ORIGIN = 'http://127.0.0.1:' + PORT;
const ONLY = process.env.NEXTLOGIN_ONLY ? new RegExp(process.env.NEXTLOGIN_ONLY) : null;
const { sleep, until, text } = K;

/* what becomes of a person's calls to /auth/, by "<person> <path>" or "<person> *" */
const LINE = `
import io
T = S.TOLD = {}
real = S.Handler.do_POST
def do_POST(self):
    who = (self.headers.get("Authorization") or "").replace("Bearer ", "").split(".")[0]
    told = lambda: T.get(who + " " + self.path) or T.get(who + " *")
    how = told() if self.path.startswith("/auth/") else None
    if how == "hang":
        while told() == "hang": time.sleep(0.05)
        return self._drop()
    if how == "cut": return self._drop()
    if how and how.startswith("slow"): time.sleep(float(how.split()[1]))
    if how and how.startswith("fail"):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        return self._send(int(how.split()[1]), {"error": "told to fail by the check"})
    if how != "mute": return real(self)
    line, self.wfile = self.wfile, io.BytesIO()
    try: real(self)
    finally:
        self.wfile = line
        self._drop()
S.Handler.do_POST = do_POST
`;
const PAGE = () => {
  const real = window.setTimeout;
  window.__hurry = 1; window.__said = [];
  window.setTimeout = function (fn, ms) { const a = Array.prototype.slice.call(arguments); if (ms >= 1000) a[1] = ms / window.__hurry; return real.apply(window, a); };
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => { if (n.classList && n.classList.contains('k-toast')) window.__said.push(n.textContent); }))).observe(document, { childList: true, subtree: true });
};
const MAYBE = 'No answer came. It may be done already. Press again to be sure.';

K.run(launch, async ({ browser, dir, check, server }) => {
  const s = await server({ tree: ROOT, port: PORT, dir, build: K.sha('aa') }).start();
  await s.py(LINE);
  const line = (uid, call, how) => s.py('S.TOLD[' + JSON.stringify(uid + ' ' + call) + '] = ' + JSON.stringify(how || ''));
  const phone = async (uid, pin) => {
    const dev = await K.device(browser, ORIGIN, K.PHONE);
    await dev.addInitScript(PAGE);
    const p = await K.pageOn(dev);
    await p.goto(ORIGIN + '/next/'); await K.signIn(p, uid, pin); await K.synced(p);
    return p;
  };
  /* `work` is what presses: the call it makes has a tenth of its time, or 1/n of it, and nothing after it has */
  const hurried = async (p, work, n) => { await p.evaluate((n) => { window.__hurry = n; return true; }, n || 10); const v = await work(); await p.evaluate(() => { window.__hurry = 1; return true; }); return v; };
  const quiet = (p) => { const w = K.threw(p); return w.length ? w : null; };
  /* what was said since the last time it was asked for */
  const said = (p) => p.evaluate(() => window.__said.splice(0).join(' | '));
  const hears = async (p, ms) => (await until(() => p.evaluate(() => window.__said.length > 0), ms || 8000)) && said(p);
  const top = (p) => text(p, '.k-sheet');
  const sheet = (name) => '.k-sheet[data-sheet="' + name + '"]';
  const press = async (p, sel) => { await p.waitForSelector(sel, { timeout: 8000 }); await p.click(sel); };
  const write = async (p, sel, words) => { await p.clear(sel); await p.type(sel, words); };
  const yes = (p) => press(p, '.k-dialog [data-v="1"]');
  const register = async (p) => { await p.evaluate(() => { App.sheet('staffLogins'); return true; }); await p.waitForSelector(sheet('staffLogins')); };
  const login = async (p, id) => { await press(p, sheet('staffLogins') + ' [data-act="lgStaffOpen"][data-args="' + id + '"]'); await p.waitForSelector(sheet('lgStaff')); };
  const dead = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.getAttribute('aria-disabled') === 'true' : null; }, sel);
  const free = (p, sel, ms) => until(async () => (await dead(p, sel)) === false, ms || 8000);
  const users = async (where) => (await s.py('c = S.db(); out["u"] = [list(r) for r in c.execute("SELECT id, name FROM users WHERE ' + where + '").fetchall()]; c.close()')).u;
  const scene = async (name, work) => {
    if (ONLY && !ONLY.test(name)) return;
    try { await work(); } catch (e) { check(name + ' ran to its end', false, (e && e.stack) || String(e)); }
  };
  /* a person of the check's own: [id, PIN] */
  const person = async (role) => (await s.addLogins([role]))[role];

  /* a PIN of the check's own, and whether it is the PIN of the one login that `where` finds */
  const aPin = () => String(1000 + randomInt(9000));
  const isPin = async (where, pin) => (await s.py('c = S.db(); r = c.execute("SELECT salt, pin_hash FROM users WHERE ' + where + '").fetchall(); c.close(); out["is"] = len(r) == 1 and S.hash_pin(r[0][0], ' + JSON.stringify(pin) + ') == r[0][1]')).is;

  /* the five calls at once, each as "done", "said no <status>", "unsure <status>" or "waiting" when nothing came of it */
  const five = (p) => p.evaluate(async () => {
    const n = new Uint32Array(1); crypto.getRandomValues(n);
    const pin = String(1000 + n[0] % 9000);
    const calls = {
      setPin: () => Sync.setPin('u-store', pin), addStaff: () => Sync.addStaff({ name: 'Nobody At All', role: 'store', pin }),
      renameStaff: () => Sync.renameStaff('u-store', 'Nobody At All'), deleteStaff: () => Sync.deleteStaff('u-nobody'), registerRoster: () => Sync.registerRoster([])
    };
    const out = {};
    await Promise.all(Object.keys(calls).map((k) => Promise.race([
      calls[k]().then(() => 'done', (e) => (e.unsure ? 'unsure ' : 'said no ') + (e.status || 0)),
      new Promise((r) => setTimeout(() => r('waiting'), 60000))
    ]).then((v) => { out[k] = v; })));
    return out;
  });
  const all = (got, want) => Object.keys(got).length === 5 && Object.keys(got).every((k) => got[k] === want);

  await Promise.all([
    scene('L1', async () => {
      const [me, pin] = await person('owner'), p = await phone(me, pin);
      for (const [how, want, what] of [
        ['hang', 'unsure 0', 'a server that takes the call and never answers is given up on, and nobody can say whether it was done'],
        ['cut', 'unsure 0', 'so it is when the line is lost'],
        ['fail 500', 'unsure 500', 'and when the server breaks off'],
        ['fail 403', 'said no 403', 'a server that says no has done nothing']]) {
        await line(me, '*', how);
        const got = await (how === 'hang' ? hurried(p, () => five(p)) : five(p));
        await line(me, '*');
        check('L1 ' + how + ', each of the five calls: ' + what, all(got, want), got);
      }
      await p.setOffline(true);
      const off = await five(p);
      await p.setOffline(false);
      check('L1 a phone with no connection sends nothing, and that is no "may be"', all(off, 'said no 0'), off);
      await line(me, '/auth/users/rename', 'slow 1.5');                     // seven and a half seconds of the page's fifteen
      const slow = await hurried(p, () => p.evaluate((id) => Sync.renameStaff(id, 'Line Owner').then((r) => r.user.name, (e) => 'given up: ' + e.message), me), 5);
      check('L1 an answer that takes its time is waited for', slow === 'Line Owner', slow);
      await line(me, '/auth/register-roster', 'slow 3');                    // eighteen seconds
      const pins = await hurried(p, () => p.evaluate(() => Sync.registerRoster([]).then((r) => typeof r.pins, (e) => 'given up: ' + e.message)), 6);
      check('L1 ...and the one that brings PINs, which are answered once, longer than the others', pins === 'object', pins);
      check('L1 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L2', async () => {
      const [me, pin] = await person('owner'), mech = (await person('mechanic'))[0], p = await phone(me, pin);
      const save = sheet('lgRename') + ' [data-act="lgSaveGo"]', del = sheet('lgStaff') + ' [data-act="lgDeleteGo"]';
      const rename = '/auth/users/rename', drop = '/auth/users/delete', now = async () => (await users("id = '" + mech + "'"))[0];
      await register(p); await login(p, mech);
      await press(p, sheet('lgStaff') + ' [data-act="lgRenameGo"]');
      await p.waitForSelector(sheet('lgRename')); await write(p, '#lg-name', 'Line Renamed');
      await line(me, rename, 'hang');
      await hurried(p, () => p.click(save));
      check('L2 a name is being saved (the check runs what it names)', await until(async () => /Saving/.test(await text(p, save)), 3000), await top(p));
      check('L2 the server hangs: Save comes back', await free(p, save), await top(p));
      const w1 = await hears(p);
      check('L2 ...and it is said that no answer came', w1 === MAYBE, w1);
      await line(me, rename, 'mute');
      await p.click(save);
      const w2 = await hears(p);
      check('L2 the name is saved and the answer is lost: the same is said', w2 === MAYBE && (await now())[1] === 'Line Renamed', w2);
      await line(me, rename);
      await free(p, save); await p.click(save);
      const w3 = await hears(p);
      check('L2 pressed again it says that the name is saved', w3 === 'Name saved', w3);

      await until(async () => !(await p.$(sheet('lgRename'))), 3000);
      if (!(await p.$(sheet('lgStaff')))) await login(p, mech);
      await line(me, drop, 'hang');
      await press(p, del); await hurried(p, () => yes(p));
      check('L2 a login is being deleted, and its row says so', await until(async () => (await dead(p, del)) && /Working/.test(await text(p, del)), 3000), await top(p));
      check('L2 the server hangs: the row comes back', await free(p, del), await top(p));
      const w4 = await hears(p);
      check('L2 ...and it is said that no answer came', w4 === MAYBE && !!(await now()), w4);
      await line(me, drop, 'mute');
      await press(p, del); await yes(p);
      const w5 = await hears(p);
      check('L2 the login is deleted and the answer is lost: the same is said', w5 === MAYBE && !(await now()), w5);
      await line(me, drop);
      await free(p, del); await press(p, del); await yes(p);
      const w6 = await hears(p);
      const back = await until(async () => !(await p.$(sheet('lgStaff'))), 3000), listed = await text(p, sheet('staffLogins'));
      check('L2 pressed again it says that the login is deleted, and the list is there without it', w6 === 'Login deleted' && back && /Store/.test(listed) && !/Line Renamed/.test(listed), { w6, back, listed });
      check('L2 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L3', async () => {
      const [me, pin] = await person('owner'), p = await phone(me, pin), add = sheet('lgAdd') + ' [data-act="lgAddGo"]';
      const form = async (name, role, digits) => {
        await press(p, sheet('staffLogins') + ' [data-act="lgAddOpen"]'); await p.waitForSelector(sheet('lgAdd'));
        await p.type('#lg-name', name); await press(p, sheet('lgAdd') + ' [data-act="lgRole"][data-args="' + role + '"]'); await p.type('#lg-pin', digits);
      };
      const err = (ms) => until(async () => (await text(p, sheet('lgAdd') + ' #lg-err')) || false, ms || 8000);
      const named = async (name) => (await users("name = '" + name + "'")).length;
      const one = aPin(); let two = one; while (two === one) two = aPin();
      await register(p);

      await form('Line Store', 'store', one);
      await line(me, '/auth/users', 'mute');
      await p.click(add);
      const w1 = await err();
      check('L3 the login is made and the answer is lost: it is said that no answer came, and the form stays', w1 === MAYBE && (await named('Line Store')) === 1 && await free(p, add), { w1, logins: await named('Line Store') });
      await p.click(add);
      await until(async () => !(await text(p, sheet('lgAdd') + ' #lg-err')), 3000);
      const w2 = await err();
      check('L3 pressed again and lost again: still one login', w2 === MAYBE && (await named('Line Store')) === 1, { w2, logins: await named('Line Store') });
      await line(me, '/auth/users');
      await write(p, '#lg-pin', two); await p.click(add);
      const w3 = await hears(p);
      check('L3 pressed again with another PIN and answered: the login is added, and there is one', w3 === 'Login added for Line Store' && (await named('Line Store')) === 1, { w3, logins: await named('Line Store') });
      check('L3 ...whose PIN is the one typed last', await isPin("name = 'Line Store'", two));
      await until(async () => !(await p.$(sheet('lgAdd'))), 3000);
      check('L3 ...and the list has it once', (await text(p, sheet('staffLogins'))).split('\n').filter((l) => l === 'Line Store').length === 1, await text(p, sheet('staffLogins')));

      await form('Line Mechanic Two', 'mechanic', one);
      await line(me, '/auth/users', 'mute');
      await p.click(add); await err();
      await line(me, '/auth/users', 'hang');
      await hurried(p, () => p.click(add));
      check('L3 a login is being added (the check runs what it names)', await until(async () => /Saving/.test(await text(p, add)), 3000), await top(p));
      check('L3 the server hangs: the button comes back, and it is said that no answer came', await free(p, add) && (await err()) === MAYBE, await top(p));
      await p.evaluate(() => { Kit.sheet.top().close(); return true; });
      if (await until(() => p.$('.k-dialog'), 600)) await yes(p);
      await until(async () => !(await p.$(sheet('lgAdd'))), 3000);
      await line(me, '/auth/users');
      await form('Line Mechanic Two', 'mechanic', two); await p.click(add);
      const w4 = await hears(p);
      check('L3 the sheet closed and opened again for the same name and role: the same login', w4 === 'Login added for Line Mechanic Two' && (await named('Line Mechanic Two')) === 1 && await isPin("name = 'Line Mechanic Two'", two), { w4, logins: await named('Line Mechanic Two') });
      check('L3 nothing went wrong on the page', !quiet(p), quiet(p));
    }),
  ]);
});
