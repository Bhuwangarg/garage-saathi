/* Logins on a bad line, in a real Chrome against the real server: the server takes a call and never answers it, or does
 * what was asked and its answer is lost. The sheets are Saathi Next's own (next/sheets/logins.js), pressed as a person
 * presses them; what the server has made of it is read back from the server.
 *
 * Until 22 Dec 2026 none of the calls that make or change a login had a limit, so "Working" and "Saving" stayed for as
 * long as the server hung; and every failure was told as "not done", which after a lost answer is untrue. A login added
 * that way was said to be "Not saved", and the second press made a second login of the same name; a new PIN was said not
 * to have been made, so nobody knew it and the person it was for was locked out.
 *   L1  each of the five calls is given up on; it is known apart whether the server said no, the phone has no
 *       connection, or nobody can say; an answer that is slow but comes is taken
 *   L2  a login renamed or deleted: no answer is told as no answer, and pressed again it is done and said to be done
 *   L3  a login added: however often it is pressed, in the same form or in one opened again, there is one login, and the
 *       PIN typed last is its PIN
 *   L4  a new PIN: the one that is shown is the one that works, also when the first request arrives after all; without an
 *       answer it is said that it may be working; when whoever asked has signed out, it is not shown to who has the phone
 *   L5  the first PIN of somebody with no login: the answer that had it is lost, and Try again gives one that works
 *   L6  the same for a bus's crew, at the desk: what to do is said, and the pane has the rows to do it with
 *   L7  the signal gone and back while a name, or a new login's PIN, is being typed: the box holds what was typed, the
 *       cursor is where it was, and what is typed on goes in there and is what is saved
 *   L8  a part and a stock line go to the server saying that this phone's counts go by its stock lines
 *   L9  your own PIN changed and the answer lost: it is found out by signing in with the new one, the person stays
 *       signed in, the phone keeps the new PIN, and without a signal the new one lets them in and the old one does not
 *   L10 the answer lost and the sign-in too: nobody can say, and that is what is said; the person signs in again with
 *       the new PIN. Nothing done at the server: "Not saved", and they stay signed in
 *   L11 the form: what is said before anything is sent; a wrong PIN, a PIN that is refused, too many tries, no signal
 *   L12 a send under way on the old session while the PIN is changed is answered 401: that is no sign-out
 *   L13 another tab of the same person open meanwhile: it waits, takes the new session, and stays signed in
 *   L14 the sheet closed while asking: the answer is still taken and said. Signed out meanwhile: no session is made
 *   L15 a renewal of the old session that arrives after the change is not written over the new one
 *
 *
 * Run: node test_next_login_line_browser.js        (exits non-zero on any failure)
 * Env: NEXTLOGIN_PORT  port for the server (default 8799; scripts/run-tests.py hands each browser suite one of its own)
 *      NEXTLOGIN_ROOT  the tree under test, by default this one
 *      NEXTLOGIN_ONLY  a pattern: only the scenes whose name it matches run
 *
 * THE LINE is told apart by person and by path, so the scenes run side by side, each with a person of its own on a phone
 * of their own: "hang" never answers till it is told something else, "mute" does the work and loses the answer, "late"
 * does the same but only once the check lets it go, "cut" closes the line with nothing done, "slow 3" answers three
 * seconds later, "fail 403" says so. It stands until it is taken off: Chrome sends a request again by itself when a kept
 * connection closes on it.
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
    how = told() if self.path.startswith("/auth/") else T.get(who + " /push") if self.path.startswith("/push") else None
    if how == "held":
        while not T.get(who + " go"): time.sleep(0.05)
        how = None
    if how and how.startswith("after"):
        line, self.wfile = self.wfile, io.BytesIO()
        try: real(self)
        finally: said, self.wfile = self.wfile, line
        time.sleep(float(how.split()[1]))
        line.write(said.getvalue())
        return
    if how == "resent":
        # done, the answer lost, and the same call made again (a browser does that by itself on a kept connection that
        # closed): the second carries the session the first one ended
        was, line = self.rfile, self.wfile
        body = was.read(int(self.headers.get("Content-Length") or 0))
        self.rfile, self.wfile = io.BytesIO(body), io.BytesIO()
        try:
            real(self)
            self.rfile, self.wfile = io.BytesIO(body), line
            real(self)
        finally: self.rfile, self.wfile = was, line
        return
    if how == "hang":
        while told() == "hang": time.sleep(0.05)
        return self._drop()
    if how == "cut": return self._drop()
    if how == "late":
        while not T.get(who + " let go"): time.sleep(0.05)
        how = "mute"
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
  const phone = async (uid, pin, size) => {
    const dev = await K.device(browser, ORIGIN, size || K.PHONE);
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
  const sheet = (name) => '[data-sheet="' + name + '"]';                    // the phone's sheet, or the desk's pane
  const press = async (p, sel) => { await p.waitForSelector(sel, { timeout: 8000 }); await p.click(sel); };
  const write = async (p, sel, words) => { await p.clear(sel); await p.type(sel, words); };
  const yes = (p) => press(p, '.k-dialog [data-v="1"]');
  const register = async (p) => { await p.evaluate(() => { App.sheet('staffLogins'); return true; }); await p.waitForSelector(sheet('staffLogins')); };
  const login = async (p, id) => { await press(p, sheet('staffLogins') + ' [data-act="lgStaffOpen"][data-args="' + id + '"]'); await p.waitForSelector(sheet('lgStaff')); };
  const dead = (p, sel) => p.evaluate((q) => { const e = document.querySelector(q); return e ? e.getAttribute('aria-disabled') === 'true' : null; }, sel);
  /* WHAT THE ROWS OF A SHEET SAID WHILE THE SERVER WAS ASKED, each thing once, in turn. Looked at in the page itself every
     50 ms: asked from out here, a busy machine looks when it is over. `make`, `new` and `bus` are "Make a PIN", "New PIN" and a
     bus's row with "Working" on it, `asked` is a question or a PIN in front of the sheet, and `-` is nothing of all this. */
  const looks = (p, name) => p.evaluate((q) => {
    const rows = { make: 'person-makepin', new: 'person-signin', bus: 'bus-makepins' }, was = window.__looked = [];
    clearInterval(window.__looks);
    window.__looks = setInterval(window.__look = () => {
      const at = document.querySelector('.k-dialog, .k-note, [data-sheet="pinOnce"]') ? 'asked' : Object.keys(rows).filter((k) => {
        const r = document.querySelector(q + ' [data-control="' + rows[k] + '"]');
        return r && /Working/.test(r.textContent);
      })[0] || '-';
      if (was[was.length - 1] !== at) was.push(at);
    }, 50);
    return true;
  }, sheet(name));
  const looked = (p) => p.evaluate(() => { window.__look(); clearInterval(window.__looks); return window.__looked.join(' '); });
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

  /* what the server keeps of a login's PIN; whether `pin` is the one that was kept then; the PIN on the screen */
  const kept = async (id) => (await s.py('c = S.db(); out["k"] = list(c.execute("SELECT salt, pin_hash FROM users WHERE id=?", (' + JSON.stringify(id) + ',)).fetchone()); c.close()')).k;
  const matches = async (k, pin) => (await s.py('out["is"] = S.hash_pin(' + JSON.stringify(k[0]) + ', ' + JSON.stringify(pin) + ') == ' + JSON.stringify(k[1]))).is;
  const shown = (p) => until(() => text(p, sheet('pinOnce') + ' .lg-pin'), 8000);
  /* the question that is up, once it begins with `words`; '' when it does not come */
  const asks = async (p, words, ms) => (await until(async () => { const t = await text(p, '.k-dialog'); return t.startsWith(words) && t; }, ms || 8000)) || '';
  /* a record the server has from before; a person's or a bus's sheet */
  const record = (store, rec) => s.py('c = S.db(); S._upsert_record(c, ' + JSON.stringify(store) + ', ' + JSON.stringify(rec.id) + ', json.loads(' + JSON.stringify(JSON.stringify(rec)) + '), S.now_ms(), S._base_rev(c)); c.commit(); c.close()');
  const crew = async (p, name, id) => { await p.evaluate((a) => { App.sheet(a.name, { id: a.id }); return true; }, { name, id }); await p.waitForSelector(sheet(name)); };

  /* Change your PIN, pressed as a person presses it */
  const DONE = 'PIN changed. Your other phones will ask for the new one.';
  const UNSURE = 'No answer came. The PIN may have changed. When asked to sign in, try the new PIN first, then the old one.';
  const change = sheet('pfPin') + ' [data-act="pfPinGo"]';
  const another = (...not) => { let v = aPin(); while (not.indexOf(v) >= 0 || v === '0000') v = aPin(); return v; };
  const pinSheet = async (p) => { await p.evaluate(() => { App.sheet('pfPin'); return true; }); await p.waitForSelector(sheet('pfPin')); };
  const typePins = async (p, now, pin) => { await write(p, '#pf-pin-now', now); await write(p, '#pf-pin-new', pin); await write(p, '#pf-pin-again', pin); };
  const errLine = (p) => text(p, sheet('pfPin') + ' #pf-pin-err');
  const inside = (p) => p.evaluate(() => !!Session.S.user && !document.querySelector('.si-pad'));
  const stored = (p) => p.evaluate(() => localStorage.getItem('v2Token') || '');
  const keptIs = (p, id, pin) => p.evaluate((a) => JSON.parse(localStorage.getItem('creds') || '{}')[a.id] === a.pin, { id, pin });
  const keys = async (p, pin) => { for (const d of pin) await p.click('.si-pad [data-act="key"][data-args="' + d + '"]'); };
  /* a report written on the phone reaches the server: the session it has is good */
  const works = async (p, me, tag) => {
    await p.evaluate((a) => DB.put('driverreports', { id: 'seam-' + a.tag, by: a.me, problem: 'Line', status: 'open', at: Date.now() }).then(() => Sync.tick()).then(() => true), { me, tag });
    return !!(await until(() => s.rec('driverreports', 'seam-' + tag), 15000));
  };
  /* every address the page asks, from now on */
  const spy = (p) => p.evaluate(() => {
    const real = window.fetch;
    window.__asked = [];
    window.fetch = function (url) { window.__asked.push(String(url)); return real.apply(window, arguments); };
    return true;
  });

  /* a roster that makes nobody a login. An empty one would: the server then takes everybody whose record it has, and the
     PINs of the scenes beside this one would go to the wrong page. */
  const NOBODY = [{ id: 'nobody', name: 'Nobody At All', role: 'store' }];
  /* the five calls at once, each as "done", "said no <status>", "unsure <status>" or "waiting" when nothing came of it */
  const five = (p) => p.evaluate(async (nobody) => {
    const n = new Uint32Array(1); crypto.getRandomValues(n);
    const pin = String(1000 + n[0] % 9000);
    const calls = {
      setPin: () => Sync.setPin('u-store', pin), addStaff: () => Sync.addStaff({ name: 'Nobody At All', role: 'store', pin }),
      renameStaff: () => Sync.renameStaff('u-store', 'Nobody At All'), deleteStaff: () => Sync.deleteStaff('u-nobody'), registerRoster: () => Sync.registerRoster(nobody)
    };
    const out = {};
    await Promise.all(Object.keys(calls).map((k) => Promise.race([
      calls[k]().then(() => 'done', (e) => (e.unsure ? 'unsure ' : 'said no ') + (e.status || 0)),
      new Promise((r) => setTimeout(() => r('waiting'), 60000))
    ]).then((v) => { out[k] = v; })));
    return out;
  }, NOBODY);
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
      const pins = await hurried(p, () => p.evaluate((nobody) => Sync.registerRoster(nobody).then((r) => typeof r.pins, (e) => 'given up: ' + e.message), NOBODY), 6);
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

    scene('L4', async () => {
      const [me, pin] = await person('owner'), [who, old] = await person('driver'), set = '/auth/setpin';
      await record('drivers', { id: 'seam-d1', name: 'Line Driver', crewRole: 'driver', status: 'active', userId: who });
      const p = await phone(me, pin);
      const named = (await users("id = '" + who + "'"))[0][1], MAY = 'No answer came\n' + named + '\'s new PIN may already be working. Try again to see it.';
      const his = "id = '" + who + "'", go = sheet('person') + ' [data-control="person-signin"]';
      await line(me, set, 'late');
      await crew(p, 'person', 'seam-d1');
      await press(p, go);
      /* looked at in one moment: the call is hurried, and on a slow machine it had given up between one look and the next */
      const busy = await hurried(p, async () => { await asks(p, 'Give ' + named + ' a new PIN?'); await yes(p); return until(() => p.evaluate((q) => { const e = document.querySelector(q); return !!e && e.getAttribute('aria-disabled') === 'true' && /Working/.test(e.innerText); }, go), 2000); });
      check('L4 a PIN is being made, and the row says so', busy, await text(p, go));
      const w1 = await asks(p, 'No answer came');
      check('L4 the server hangs: it is said that no answer came, that the PIN may be working and what to do', w1.startsWith(MAY), { w1, said: await said(p) });
      check('L4 ...no PIN is shown, and the row is there to be pressed again', !(await p.$(sheet('pinOnce'))) && await free(p, go) && await isPin(his, old), await top(p));
      if (w1) await press(p, '.k-dialog [data-v="0"]');
      await line(me, set);
      await press(p, go); await asks(p, 'Give '); await yes(p);
      const x = await shown(p), k1 = await kept(who);
      check('L4 pressed again and answered: a PIN is shown, and it is the one that works', await isPin(his, x));
      await s.py('S.TOLD[' + JSON.stringify(me + ' let go') + '] = "yes"');
      const late = await until(async () => (await kept(who)).join() !== k1.join(), 5000);
      check('L4 the first request arrives after all: the PIN that was shown still works', late && await isPin(his, x), { late });
      await press(p, sheet('pinOnce') + ' [data-act="lgPinDone"]'); await until(async () => !(await p.$(sheet('pinOnce'))), 3000);

      await line(me, set, 'mute');
      const k2 = (await kept(who)).join();
      await press(p, go); await asks(p, 'Give '); await yes(p);
      const w2 = await asks(p, 'No answer came'), k3 = await kept(who);
      check('L4 the PIN is set and the answer is lost: the same is said, and no PIN is shown', w2.startsWith(MAY) && k3.join() !== k2 && !(await p.$(sheet('pinOnce'))), { w2, said: await said(p) });
      await line(me, set);
      if (w2) await yes(p); else { await press(p, go); await asks(p, 'Give '); await yes(p); }
      const y = await shown(p);
      check('L4 Try again shows the PIN that has been working since', await matches(k3, y) && await isPin(his, y));
      await press(p, sheet('pinOnce') + ' [data-act="lgPinDone"]'); await until(async () => !(await p.$(sheet('pinOnce'))), 3000);

      await line(me, set, 'slow 2');
      await p.evaluate(() => { const real = Sync.setPin; window.__answered = 0; Sync.setPin = (id, pin) => real(id, pin).then((v) => { window.__answered++; return v; }); return true; });
      await press(p, go); await asks(p, 'Give '); await yes(p);
      await until(() => dead(p, go), 2000);
      await p.evaluate(() => { App.signOut(); return true; });
      await p.waitForSelector('.si-pad', { timeout: 8000 });
      const early = await p.evaluate(() => window.__answered);
      await until(() => p.evaluate(() => window.__answered), 8000); await sleep(400);
      check('L4 signed out while a new PIN is on its way: it is not drawn over the sign-in screen', early === 0 && (await p.evaluate(() => window.__answered)) === 1 && !(await p.$('.k-sheet')) && !(await p.$('.k-dialog')),
        { early, sheets: await p.evaluate(() => Array.from(document.querySelectorAll('.k-sheet, .k-dialog')).map((e) => e.getAttribute('data-sheet') || e.className)) });
      check('L4 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L5', async () => {
      const [me, pin] = await person('owner'), roster = '/auth/register-roster';
      await record('drivers', { id: 'seam-d2', name: 'Line Driver Two', crewRole: 'driver', status: 'active' });
      await record('drivers', { id: 'seam-d3', name: 'Line Conductor', crewRole: 'conductor', status: 'active' });
      await record('drivers', { id: 'seam-d6', name: 'Line Driver Six', crewRole: 'driver', status: 'active' });
      const p = await phone(me, pin), one = sheet('person') + ' [data-control="person-makepin"]', next = sheet('person') + ' [data-control="person-signin"]';
      const may = (name) => 'No answer came\n' + name + '\'s new PIN may already be working. Try again to see it.';
      await line(me, roster, 'mute');
      await crew(p, 'person', 'seam-d2'); await press(p, one);
      const w1 = await asks(p, 'No answer came');
      check('L5 a login is made for somebody and the answer with its PIN is lost: that is said', w1.startsWith(may('Line Driver Two')) && (await users("id = 'u-seam-d2'")).length === 1, { w1, said: await said(p) });
      check('L5 ...and the sheet under it has the login, and New PIN in place of the row that would do nothing now', !(await p.$(one)) && !!(await p.$(next)), await top(p));
      await line(me, roster);
      if (w1) await yes(p);
      const x = w1 && await shown(p);
      check('L5 Try again shows a PIN that works', !!x && await isPin("id = 'u-seam-d2'", x), await top(p));
      const shut = async () => { await p.evaluate(() => { while (Kit.sheet.top()) Kit.sheet.top().close(); return true; }); await until(async () => !(await p.$('.k-sheet')), 3000); };
      await shut();

      await line(me, roster, 'held');
      await crew(p, 'person', 'seam-d6'); await press(p, one);
      await shut();
      await crew(p, 'person', 'seam-d2');
      const other = await text(p, sheet('person') + ' [data-control="person-signin"]');
      await s.py('S.TOLD[' + JSON.stringify(me + ' go') + '] = "yes"');
      check('L5 ...and does not say that it is at work: it is somebody else\'s PIN that is being made', other === 'New PIN', other);
      const z = await shown(p), under = await text(p, sheet('person'));
      check('L5 somebody else\'s sheet opened while the answer is on its way stays theirs', await isPin("id = 'u-seam-d6'", z) && /^Line Driver Two\n/.test(under) && /Signs in as Line Driver Two/.test(under), under);
      await shut();

      await line(me, roster, 'hang');
      await crew(p, 'person', 'seam-d3');
      await looks(p, 'person');
      const w2 = await hurried(p, async () => { await press(p, one); return asks(p, 'No answer came', 15000); }), m2 = await looked(p);
      check('L5 a login is being made: the row that was pressed says so, and when the login is written and New PIN stands there, that one, until the answer', m2 === '- make new asked', m2);
      check('L5 the server hangs: the same is said', w2.startsWith(may('Line Conductor')) && !(await users("id = 'u-seam-d3'")).length, { w2, said: await said(p) });
      await line(me, roster, 'slow 1');
      await looks(p, 'person');
      if (w2) await yes(p);
      const y = w2 && await shown(p), m3 = await looked(p);
      check('L5 Try again: the row that is there now says that it is at work', /^asked (- )?new asked$/.test(m3), m3);
      await p.evaluate(() => { Kit.sheet.top().close(); return true; });
      await until(async () => !(await p.$(sheet('pinOnce'))), 3000);
      check('L5 ...and no more when the PIN has been read', await until(async () => (await text(p, next)) === 'New PIN', 3000), await text(p, next));
      check('L5 Try again makes the login, and its PIN works', !!y && await isPin("id = 'u-seam-d3'", y), { shown: !!y, asked: await text(p, '.k-dialog'), said: await said(p), sheet: await top(p) });
      check('L5 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L6', async () => {
      const [me, pin] = await person('owner'), roster = '/auth/register-roster';
      await record('buses', { id: 'seam-b2', regNo: 'XX00 SM 0002', status: 'active' });
      await record('drivers', { id: 'seam-d4', name: 'Line Driver Four', crewRole: 'driver', status: 'active', busId: 'seam-b2', driverSlot: 1 });
      await record('drivers', { id: 'seam-d5', name: 'Line Conductor Five', crewRole: 'conductor', status: 'active', busId: 'seam-b2' });
      const p = await phone(me, pin, K.DESK), all = sheet('bus') + ' [data-control="bus-makepins"]', next = sheet('person') + ' [data-control="person-signin"]';
      await line(me, roster, 'late');
      await crew(p, 'bus', 'seam-b2');
      await press(p, all); await asks(p, 'Make PINs for 2 people'); await looks(p, 'bus'); await yes(p);
      /* the two logins are written, and the pane is drawn for that */
      await until(() => p.evaluate(() => ['u-seam-d4', 'u-seam-d5'].every((id) => (S.cache.users || []).some((u) => u.id === id))), 8000); await sleep(600);
      await s.py('S.TOLD[' + JSON.stringify(me + ' let go') + '] = "yes"');
      const w1 = await until(() => text(p, '.k-note'), 8000), m1 = await looked(p);
      check('L6 a bus\'s logins are being made: its row says so until the answer, also when the logins are written', /^asked (- )?bus asked$/.test(m1), m1);
      check('L6 a bus\'s two logins are made and the answer with their PINs is lost: that is said, and what to do',
        w1 === 'No answer came\nThe PINs may be made, but nobody has seen them.\nOpen each person and press New PIN.' && (await users("id IN ('u-seam-d4', 'u-seam-d5')")).length === 2, { w1, said: await said(p) });
      check('L6 ...and the row that would do nothing now is gone from the pane', !(await p.$(all)) && /Line Driver Four/.test(await text(p, sheet('bus'))), await text(p, sheet('bus')));
      await line(me, roster);
      await p.click(await K.row(p, sheet('bus'), 'Line Driver Four'));
      await press(p, next); await asks(p, 'Give Line Driver Four a new PIN?'); await yes(p);
      check('L6 opened from there, New PIN shows a PIN that works', await isPin("id = 'u-seam-d4'", await shown(p)));
      check('L6 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L7', async () => {
      const [me, pin] = await person('owner'), mech = (await person('mechanic'))[0], p = await phone(me, pin);
      /* what a box holds and where the cursor is in it, null when the cursor is somewhere else; the cursor put there; and
         words typed on at the cursor, wherever that is */
      const box = (id) => p.evaluate((i) => { const b = document.getElementById(i); return b && [b.value, document.activeElement === b ? b.selectionStart : null]; }, id);
      const put = (id, n) => p.evaluate((a) => { document.getElementById(a.id).setSelectionRange(a.n, a.n); return true; }, { id, n });
      const on = (words) => p.evaluate((w) => document.execCommand('insertText', false, w), words);
      /* the signal goes, and the form with it; it comes back */
      const blink = async (name) => {
        await p.setOffline(true);
        const away = await until(async () => /Needs a connection/.test(await text(p, sheet(name))) && !(await p.$(sheet(name) + ' input')), 5000);
        await p.setOffline(false);
        return away && !!(await until(() => p.$(sheet(name) + ' input'), 5000));
      };
      await register(p); await login(p, mech);
      await press(p, sheet('lgStaff') + ' [data-act="lgRenameGo"]');
      await p.waitForSelector(sheet('lgRename')); await write(p, '#lg-name', 'Line Typd'); await put('lg-name', 8);
      check('L7 the signal goes while a login is renamed, and comes back: the box goes and is there again (the check runs what it names)', await blink('lgRename'), await top(p));
      const b1 = await box('lg-name');
      check('L7 the box holds the name that was typed, with the cursor where it was', b1 && b1.join() === 'Line Typd,8', b1);
      await on('e');
      const b2 = await box('lg-name');
      await press(p, sheet('lgRename') + ' [data-act="lgSaveGo"]');
      const w1 = await hears(p), now = (await users("id = '" + mech + "'"))[0];
      check('L7 typed on, it goes in there, and what the box shows is what is saved', b2 && b2.join() === 'Line Typed,9' && w1 === 'Name saved' && now[1] === 'Line Typed', { b2, w1, now });

      await until(async () => !(await p.$(sheet('lgRename'))), 3000);
      await p.evaluate(() => { if (document.querySelector('[data-sheet="lgStaff"]')) Kit.sheet.top().close(); return true; });
      await until(async () => !(await p.$(sheet('lgStaff'))), 3000);
      const digits = aPin();
      await press(p, sheet('staffLogins') + ' [data-act="lgAddOpen"]'); await p.waitForSelector(sheet('lgAdd'));
      await p.type('#lg-name', 'Line Blink'); await press(p, sheet('lgAdd') + ' [data-act="lgRole"][data-args="store"]'); await p.type('#lg-pin', digits.slice(0, 2));
      const gone = await blink('lgAdd'), name = await box('lg-name'), half = await box('lg-pin');
      check('L7 a new login half typed: the name is there, and the PIN so far with the cursor after it', gone && name && name.join() === 'Line Blink,' && half && half[0] === digits.slice(0, 2) && half[1] === 2,
        { gone, name, digits: half && half[0].length, right: !!half && half[0] === digits.slice(0, 2), at: half && half[1] });
      await on(digits.slice(2));
      await press(p, sheet('lgAdd') + ' [data-act="lgAddGo"]');
      const w2 = await hears(p);
      check('L7 typed on and added: the login has the role chosen before and the PIN typed on both sides of the gap', w2 === 'Login added for Line Blink' && await isPin("name = 'Line Blink' AND role = 'store'", digits), w2);

      /* somebody who has gone to another box meanwhile is not pulled back */
      await press(p, sheet('staffLogins') + ' [data-act="lgAddOpen"]'); await p.waitForSelector(sheet('lgAdd'));
      await p.type('#lg-name', 'Line Else');
      await p.setOffline(true);
      await until(async () => !(await p.$(sheet('lgAdd') + ' input')), 5000);
      await p.evaluate(() => { document.querySelector('[data-sheet="lgAdd"] .k-close').focus(); return true; });
      await p.setOffline(false);
      await until(() => p.$(sheet('lgAdd') + ' input'), 5000);
      const b3 = await box('lg-name');
      check('L7 whoever has gone somewhere else meanwhile stays there', b3 && b3.join() === 'Line Else,', b3);
      check('L7 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    /* What a part and a stock line go with (saathi-next-small-rules-ui.md, R6a): the server moves the count by the line
       for a record that says `lines`, and takes the number as before from one that does not. */
    scene('L8', async () => {
      const [me, pin] = await person('store'), p = await phone(me, pin);
      await p.evaluate(() => {
        const real = window.fetch;
        window.__pushed = [];
        window.fetch = function (url, o) {
          if (/\/push$/.test(String(url))) JSON.parse(o.body).records.forEach((r) => window.__pushed.push([r.store, r.id, r.lines === undefined ? null : r.lines, r.data.lines === undefined]));
          return real.apply(window, arguments);
        };
        return true;
      });
      await p.evaluate((me) => DB.put('parts', { id: 'seam-p1', name: 'Line Part', qty: 2, unit: 'pcs' })
        .then(() => DB.put('ledger', { id: 'seam-l1', partId: 'seam-p1', delta: 2, type: 'in', at: Date.now() }))
        .then(() => DB.put('driverreports', { id: 'seam-r1', userId: me, problem: 'Line', status: 'open', createdAt: Date.now() })), me);
      await p.evaluate(() => Sync.tick());
      await K.sent(p);
      const got = await p.evaluate(() => window.__pushed);
      const mark = (store, id) => got.filter((r) => r[0] === store && r[1] === id).map((r) => r[2]);
      check('L8 a part and a stock line go with the mark, beside the record and not in it',
        mark('parts', 'seam-p1')[0] === 1 && mark('ledger', 'seam-l1')[0] === 1 && got.every((r) => r[3]), got);
      check('L8 ...and no other record has it', mark('driverreports', 'seam-r1').length > 0 && mark('driverreports', 'seam-r1').every((v) => v === null), got);
      check('L8 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L9', async () => {
      const [me, old] = await person('driver'), pin = another(old), p = await phone(me, old);
      await press(p, '.ct-screen [data-act="profile"]');
      await press(p, sheet('profile') + ' [data-control="profile-pin"]');
      await p.waitForSelector(sheet('pfPin'));
      await typePins(p, old, pin);
      await line(me, '/auth/setpin', 'mute');
      await press(p, change);
      const w = await hears(p, 20000);
      check('L9 the server changed the PIN and its answer is lost: the person is told that it is changed, and the sheet closes', w === DONE && await isPin("id = '" + me + "'", pin) && !!(await until(async () => !(await p.$(sheet('pfPin'))), 3000)), { w, line: await errLine(p) });
      await line(me, '/auth/setpin');
      check('L9 ...they are still signed in', await inside(p), await top(p));
      check('L9 ...what they write goes, on the new session', await works(p, me, 'l9'), await p.evaluate(() => Sync.info()));
      check('L9 ...and the PIN the phone keeps is the new one', await keptIs(p, me, pin));
      await p.setOffline(true);
      await p.evaluate(() => { Session.expire(); return true; });
      await p.waitForSelector('.si-pad', { timeout: 10000 });
      await keys(p, old);
      await sleep(1500);
      check('L9 without a signal the old PIN lets nobody in', !(await inside(p)) && !!(await p.$('.si-pad')));
      await keys(p, pin);
      check('L9 ...and the new one does', !!(await until(() => inside(p), 8000)), await text(p, '.si'));
      await p.setOffline(false);
      check('L9 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L10', async () => {
      const [me, old] = await person('driver'), pin = another(old), p = await phone(me, old);
      await pinSheet(p); await typePins(p, old, pin);
      await line(me, '/auth/setpin', 'mute'); await line(me, '/auth/login', 'hang');
      const w = await hurried(p, async () => { await press(p, change); return until(() => errLine(p), 30000); });
      check('L10 no answer, and none to signing in with the new PIN: it is said that it may have changed, and which to try', w === UNSURE, { w, said: await said(p) });
      check('L10 ...the sheet stays, and the person is not thrown out under it', !!(await p.$(sheet('pfPin'))) && !(await p.$('.si-pad')));
      check('L10 ...the phone keeps the PIN it had', await keptIs(p, me, old));
      await line(me, '/auth/setpin'); await line(me, '/auth/login');
      await p.evaluate(() => { Kit.sheet.top().close(); return true; });
      await p.evaluate((me) => DB.put('driverreports', { id: 'seam-l10', by: me, problem: 'Line', status: 'open', at: Date.now() }).then(() => Sync.tick()).then(() => true), me);
      check('L10 the change was made, so the server asks them to sign in again', !!(await until(() => p.$('.si-pad'), 15000)));
      await keys(p, pin);
      check('L10 ...the new PIN lets them in, and what waited on the phone is sent', !!(await until(() => inside(p), 15000)) && await K.sent(p) && !!(await s.rec('driverreports', 'seam-l10')));

      const two = another(pin);
      await pinSheet(p); await typePins(p, pin, two);
      await line(me, '/auth/setpin', 'cut');
      await press(p, change);
      const w2 = await until(() => errLine(p), 20000);
      check('L10 the line lost before anything was done: the new PIN is refused, so it is said that nothing is saved', w2 === 'Not saved. Try again.' && await isPin("id = '" + me + "'", pin), w2);
      await line(me, '/auth/setpin');
      check('L10 ...they stay signed in, with the PIN they had', await inside(p) && await works(p, me, 'l10b') && await keptIs(p, me, pin));

      await p.evaluate(() => { Kit.sheet.top().close(); return true; });
      await until(async () => !(await p.$(sheet('pfPin'))), 3000);
      await said(p);
      await pinSheet(p); await typePins(p, pin, two);
      await line(me, '/auth/setpin', 'resent');
      await press(p, change);
      const w3 = await hears(p, 20000);
      await line(me, '/auth/setpin');
      check('L10 the call sent twice, the second answered 401: the change is found and said, and they stay signed in', w3 === DONE && await isPin("id = '" + me + "'", two) && await inside(p) && await works(p, me, 'l10c') && await keptIs(p, me, two), { w3, line: await errLine(p) });
      check('L10 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L11', async () => {
      const [me, old] = await person('driver'), pin = another(old), wrong = another(old, pin), p = await phone(me, old);
      await spy(p);
      const asked = () => p.evaluate(() => window.__asked.filter((u) => /\/auth\//.test(u)).length);
      const hint = () => text(p, sheet('pfPin') + ' .k-hint');
      const same = () => isPin("id = '" + me + "'", old);
      await pinSheet(p);
      check('L11 nothing typed: the button is off, and says what it wants', await dead(p, change) && (await hint()) === 'Type all three, four digits each.', await hint());
      await write(p, '#pf-pin-now', old); await write(p, '#pf-pin-new', pin);
      check('L11 two of the three: still off', await dead(p, change));
      await write(p, '#pf-pin-again', wrong); await press(p, change);
      check('L11 two new PINs that are not the same are said on the phone', (await errLine(p)) === 'The two new PINs are not the same.' && (await asked()) === 0, await errLine(p));
      await typePins(p, old, old); await press(p, change);
      check('L11 ...and so is the PIN they have now', (await errLine(p)) === 'That is the PIN you have now.' && (await asked()) === 0, await errLine(p));
      await typePins(p, old, pin);
      check('L11 a line said is taken away when typing goes on', !(await errLine(p)), await errLine(p));

      await p.setOffline(true);
      check('L11 no signal: the button is off and says why', !!(await until(async () => (await dead(p, change)) && (await hint()) === 'Needs a connection', 3000)), await hint());
      await p.setOffline(false);
      check('L11 ...and on again with the signal', !!(await free(p, change, 3000)), await hint());

      const wrongNow = () => errLine(p).then((w) => w === 'The PIN you use now is not right.');
      await typePins(p, wrong, pin); await press(p, change);
      check('L11 a wrong PIN in use: it is said, the box is emptied and has the cursor', !!(await until(wrongNow, 8000)) &&
        (await p.evaluate(() => { const b = document.querySelector('#pf-pin-now'); return [b.value, document.activeElement === b]; })).join() === ',true' && await same() && await inside(p), await errLine(p));
      check('L11 ...and the button waits for it to be typed again', await dead(p, change));

      await typePins(p, old, '0000'); await press(p, change);
      check('L11 a PIN that may not be had', !!(await until(async () => (await errLine(p)) === 'This PIN cannot be used. Choose another.', 8000)) && await same(), await errLine(p));

      await line(me, '/auth/setpin', 'slow 1.5');
      await typePins(p, wrong, pin); await press(p, change);
      const busy = await until(async () => /Changing/.test(await text(p, change)) && (await dead(p, change)), 3000), sofar = await asked();
      await press(p, change);
      check('L11 while it is asked the button says so, and a second press sends nothing', !!busy && (await asked()) === sofar, { busy, sofar, now: await asked() });
      await until(wrongNow, 8000);
      await line(me, '/auth/setpin');
      for (let i = 0; i < 3; i++) { await typePins(p, wrong, pin); await press(p, change); await until(wrongNow, 8000); }
      await typePins(p, old, pin); await press(p, change);
      check('L11 five wrong ones and the sixth waits, the right one too', !!(await until(async () => (await errLine(p)) === 'Too many wrong PINs. Try again in 5 min.', 8000)) && await same() && await inside(p), await errLine(p));
      check('L11 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L12', async () => {
      const [me, old] = await person('driver'), pin = another(old), p = await phone(me, old);
      await spy(p);
      const sends = () => p.evaluate(() => window.__asked.filter((u) => /\/push$/.test(u)).length);
      await line(me, '/push', 'held');
      await p.evaluate((me) => DB.put('driverreports', { id: 'seam-l12', by: me, problem: 'Line', status: 'open', at: Date.now() }).then(() => { Sync.tick(); return true; }), me);
      check('L12 a send is under way (the check runs what it names)', !!(await until(sends, 8000)));
      await pinSheet(p); await typePins(p, old, pin);
      await line(me, '/auth/setpin', 'after 3');
      await press(p, change);
      await until(() => isPin("id = '" + me + "'", pin), 8000);
      const before = await sends();
      await s.py('S.TOLD[' + JSON.stringify(me + ' go') + '] = "yes"');
      await sleep(800);
      await line(me, '/push');
      await p.evaluate(() => { Sync.tick(); return true; });
      await sleep(300);
      check('L12 the send under way is answered 401 before the new session has come: the session is left as it was', !!(await stored(p)) && await inside(p) && (await said(p)) === '', await top(p));
      check('L12 ...and nothing new is started meanwhile', (await sends()) === before, { before, now: await sends() });
      const w = await hears(p, 10000);
      check('L12 then the answer comes: changed, signed in, and what waited is sent', w === DONE && await inside(p) && await K.sent(p) && !!(await s.rec('driverreports', 'seam-l12')), { w });
      check('L12 nothing went wrong on the page', !quiet(p), quiet(p));
    }),

    scene('L13', async () => {
      const [me, old] = await person('driver'), pin = another(old);
      /* two tabs of one phone. The one in front changes the PIN (a tab behind draws no frames, so nothing is pressed in it) */
      const other = await phone(me, old), p = await K.pageOn(other.context());
      await p.goto(ORIGIN + '/next/'); await p.waitForSelector('#frame:not([hidden])', { timeout: 30000 }); await K.synced(p);
      await spy(other);
      const sends = () => other.evaluate(() => window.__asked.filter((u) => /\/push$/.test(u)).length);
      await line(me, '/push', 'held');
      await other.evaluate((me) => DB.put('driverreports', { id: 'seam-l13', by: me, problem: 'Line', status: 'open', at: Date.now() }).then(() => { Sync.tick(); return true; }), me);
      check('L13 the other tab has a send under way (the check runs what it names)', !!(await until(sends, 8000)));
      await pinSheet(p); await typePins(p, old, pin);
      await line(me, '/auth/setpin', 'after 3');
      await press(p, change);
      await until(() => isPin("id = '" + me + "'", pin), 8000);
      await s.py('S.TOLD[' + JSON.stringify(me + ' go') + '] = "yes"');
      await sleep(800);
      await line(me, '/push');
      const before = await sends();
      await other.evaluate(() => { Sync.tick(); return true; });
      await sleep(300);
      check('L13 the other tab is answered 401 before the new session has come: it is not signed out', !!(await stored(other)) && await inside(other), await top(other));
      check('L13 ...and it starts nothing meanwhile', (await sends()) === before, { before, now: await sends() });
      const w = await hears(p, 10000);
      await other.evaluate(() => Sync.tick().then(() => Sync.tick()).then(() => true));
      check('L13 after it, both tabs are signed in and the other one sends on the new session', w === DONE && await works(other, me, 'l13b') && await inside(other) && await inside(p) && !!(await s.rec('driverreports', 'seam-l13')), { w, other: await other.evaluate(() => Sync.info()) });
      check('L13 nothing went wrong on either page', !quiet(p) && !quiet(other), [quiet(p), quiet(other)]);
    }),

    scene('L14', async () => {
      const [me, old] = await person('driver'), pin = another(old), p = await phone(me, old);
      await pinSheet(p); await typePins(p, old, pin);
      await line(me, '/auth/setpin', 'after 2');
      await press(p, change);
      await p.evaluate(() => { Kit.sheet.top().close(); return true; });
      await until(async () => !(await p.$(sheet('pfPin'))), 3000);
      const early = await said(p), w = await hears(p, 10000);
      check('L14 the sheet closed while asking: the answer is still taken, and said', early === '' && w === DONE && await keptIs(p, me, pin) && await works(p, me, 'l14'), { early, w });
      check('L14 nothing went wrong on the page', !quiet(p), quiet(p));

      const [you, was] = await person('driver'), next = another(was), q = await phone(you, was);
      await pinSheet(q); await typePins(q, was, next);
      await line(you, '/auth/setpin', 'after 2');
      await press(q, change);
      await until(() => isPin("id = '" + you + "'", next), 8000);
      await q.evaluate(() => { App.signOut(); return true; });
      await q.waitForSelector('.si-pad, .si [data-act="start"], .si [data-act="face"]', { timeout: 8000 });
      const w2 = await hears(q, 10000);
      await sleep(500);
      const left = await q.evaluate((id) => ({ session: !!localStorage.getItem('v2Token') || !!Sync.tokenUser(), kept: Object.prototype.hasOwnProperty.call(JSON.parse(localStorage.getItem('creds') || '{}'), id), inside: !!Session.S.user }), you);
      check('L14 signed out while asking: no session is made for them, and no PIN is kept again', w2 === DONE && !left.session && !left.kept && !left.inside, { w2, left });
      check('L14 nothing went wrong on the second page', !quiet(q), quiet(q));
    }),

    scene('L15', async () => {
      const [me, old] = await person('driver'), pin = another(old), p = await phone(me, old);
      /* the next pull is held, and answered with a renewal of the session it was asked on: what the server sends for one
         that is close to its end, when it reads the request before the PIN is changed */
      await p.evaluate(() => {
        const real = window.fetch;
        window.__held = 0; window.__go = false;
        window.fetch = function (url, o) {
          if (window.__held || !/\/pull\?/.test(String(url))) return real.apply(window, arguments);
          window.__held = 1;
          const mine = o.headers.Authorization.slice(7);
          return real.apply(window, arguments).then(async (res) => {
            const j = await res.json();
            while (!window.__go) await new Promise((r) => setTimeout(r, 50));
            j.token = mine;
            window.__held = 2;
            return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
          });
        };
        Sync.tick();
        return true;
      });
      check('L15 a pull is under way (the check runs what it names)', !!(await until(() => p.evaluate(() => window.__held === 1), 8000)));
      await pinSheet(p); await typePins(p, old, pin); await press(p, change);
      const w = await hears(p, 10000);
      const fresh = await stored(p);
      await p.evaluate(() => { window.__go = true; return true; });
      await until(() => p.evaluate(() => window.__held === 2), 8000);
      await sleep(800);
      check('L15 a renewal of the old session that comes after the change is not written over the new one', w === DONE && fresh === await stored(p) && await works(p, me, 'l15') && await inside(p), { w, same: fresh === await stored(p) });
      check('L15 nothing went wrong on the page', !quiet(p), quiet(p));
    }),
  ]);
});
