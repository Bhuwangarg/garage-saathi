/* Garage Saathi v2 -- round 7, item 0: WHERE the layout sweep goes (v2_layout_sweep.js does the measuring). Not a check.
 *
 * For each of the eight logins: the sign-in screen on the way in (the roles, the names, the PIN pad), every screen on
 * that login's nav (bar, rail or More), every tab of each, one opened row of each list (the detail screen or the sheet
 * it opens), every sheet the login can open from those screens (v2_layout_screens.js lists them, with where each comes
 * from in the code), and the sign-in screen again after signing out. A control that is not on the page for this login
 * (a role that may not, a list that is empty in this fleet) is written down as "not offered" and the sweep goes on:
 * the stop list is a list of places to look, not a claim that each exists for everybody.
 *
 * NOTHING IS SAVED. A sheet is opened, measured and closed with its own Close (`.ov-close`); the controls that write at
 * once are never pressed (v2_layout_screens.js names them), except Sign out at the very end. Two specific measures of
 * the order's item 4 live here because they belong to one place:
 *   pinpad    the PIN pad's back arrow and its delete-a-digit key draw the same mark (phone/findings.md #3)
 *   scroll    after signing out, the sign-in screen opens scrolled down (phone/findings.md #21: scrollY 99.5)
 *
 * TRAVEL IS QUICK ON PURPOSE (the suite gives a file 300 s). A press is one round trip: the target is scrolled to,
 * checked to be the thing under the pointer, and pressed with the browser's own mouse events (Input.dispatchMouseEvent,
 * as v2_browser_kit.js presses). Waits poll every 25 ms for the state they are waiting for and never sleep a fixed
 * time; the pages are told the person prefers reduced motion (the sweep sets it; the app honours it with the same
 * layout and no movement), so a sheet is where it stops as soon as it is open. */
'use strict';

const LOGINS = [
  { key: 'owner', role: 'owner', uid: () => 'u-owner' },
  { key: 'supervisor', role: 'supervisor', uid: () => 'u-sup' },
  { key: 'crewmanager', role: 'crewmanager', uid: (K) => K.idOf('crew') },
  { key: 'office', role: 'office', uid: (K) => K.idOf('office') },
  { key: 'store', role: 'store', uid: () => 'u-store' },
  { key: 'mechanic', role: 'mechanic', uid: () => 'u-m2' },
  { key: 'driver', role: 'driver', uid: () => 'u-d1' },
  { key: 'conductor', role: 'conductor', uid: (K) => K.idOf('cond') },
];

const q = (s) => JSON.stringify(s);
const shown = (sel) => '(function(){ var e = document.querySelector(' + q(sel) + '); if (!e) return false; var r = e.getBoundingClientRect();'
  + ' return r.width > 0 && r.height > 0; })()';
const SHEET_OPEN = '!!document.querySelector("dialog.ov-sheet[open][data-mounted]")';
// A sheet or a question, not a note: a toast is a <dialog open> too, and it stays for its 4 seconds after a sheet closes.
const ANY_OPEN = '!!document.querySelector("dialog.ov-modal[open]")';
const ROUTE = 'JSON.stringify(window.Router && Router.current ? Router.current() : null)';
const DRAWN = '(function(){ var b = document.getElementById("screen"); return !!b && b.children.length > 0 && !b.querySelector(".skeleton"); })()';
/* The route changes before the shell draws the new body, so "the route says money" is not "Money is drawn": the body
 * being left is MARKED first (an expando on its first element, read-only to the app), and the new screen counts as drawn
 * once that element is gone and the body holds something that is not a skeleton. */
const MARK_OLD = '(function(){ var b = document.getElementById("screen"); if (b && b.firstElementChild) b.firstElementChild.__sweepOld = 1; return true; })()';
const NEW_DRAWN = '(function(){ var b = document.getElementById("screen"); return !!b && !!b.firstElementChild && !b.firstElementChild.__sweepOld'
  + ' && !b.querySelector(".skeleton"); })()';

/* ---------- quick travel ---------- */
async function until(t, expr, ms) {
  const end = Date.now() + (ms || 8000);
  for (;;) {
    let v;
    try { v = await t.eval(expr); } catch (e) { v = undefined; }
    if (v) return v;
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
}
/* A press as a person makes it: scrolled into view, the middle of the target, the browser's own mouse events. A target
 * with something over it (it never should have) is waited for a second and then pressed anyway, and that is written
 * down; the press lands where a finger would. */
async function tap(api, sel, what) {
  const { t, ctx } = api;
  const aim = '(function(){ var e = document.querySelector(' + q(sel) + '); if (!e) return null; e.scrollIntoView({ block: "center", behavior: "instant" });'
    + ' var r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return null; var x = r.left + r.width / 2, y = r.top + r.height / 2;'
    + ' var h = document.elementFromPoint(x, y); var ok = !!h && (h === e || e.contains(h) || (h.closest && h.closest("label") === e));'
    + ' return { x: x, y: y, ok: ok, over: ok ? "" : (h ? h.tagName + "." + String(h.className || "").split(" ")[0] : "nothing") }; })()';
  let p = await t.eval(aim);
  if (!p) return false;
  for (let i = 0; i < 20 && !p.ok; i++) { await new Promise((r) => setTimeout(r, 50)); p = (await t.eval(aim)) || p; }
  if (!p.ok) ctx.skipped.push((what || sel) + ' (pressed with ' + p.over + ' over it)');
  await t.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
  await t.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
  await t.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
  return true;
}
/* A screen through the nav (the bar, the rail, or More), as kit.go() does it, with the sweep's quick waits. */
async function go(api, id) {
  const { t, K } = api;
  const there = 'window.Router && Router.current() && Router.current().id === ' + q(id) + ' && !document.querySelector("dialog.ov-modal[open]")';
  const navNow = '(function(){ var e = document.querySelector(\'[data-nav="' + id + '"]\'); var m = document.querySelector(\'[data-nav="more"]\');'
    + ' var on = function(x){ if (!x) return false; var r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !x.closest("dialog"); };'
    + ' return on(e) ? "bar" : (on(m) ? "more" : ""); })()';
  // Already there -- but the screen a login lands on when it signs in may still be drawing (a card's skeleton while its
  // records are read). It is waited for as a screen just opened is: the mechanic's Today, at a desk in English, was
  // measured with 0 rows and its places written down as not offered.
  if (await t.eval(there)) {
    if (!await until(t, DRAWN, 15000)) api.ctx.skipped.push(id + ' (still drawing after 15 s)');
    return true;
  }
  for (let i = 1; i <= 3; i++) {
    const where = await until(t, navNow, 10000);
    if (!where) K.fail('[' + t.tag + '] no ' + id + ' on the nav, nor More');
    await t.eval(MARK_OLD);
    if (where === 'bar') await tap(api, '[data-nav="' + id + '"]', 'the ' + id + ' entry on the nav');
    else {
      await tap(api, '[data-nav="more"]', 'More');
      if (!await until(t, shown('dialog.ov-sheet[open] [data-nav="' + id + '"]'), 4000)) continue;
      await tap(api, 'dialog.ov-sheet[open] [data-nav="' + id + '"]', id + ' under More');
    }
    if (await until(t, there, 6000)) {
      if (!await until(t, NEW_DRAWN, 8000)) K.fail('[' + t.tag + '] the ' + id + ' screen\'s route changed but its body was never drawn');
      return true;
    }
    K.RETRIES.push('[' + t.tag + '] the ' + id + ' screen: press ' + i + ' moved nothing');
    if (await t.eval(ANY_OPEN)) { await t.esc(); await until(t, '!(' + ANY_OPEN + ')', 2000); }
  }
  K.fail('[' + t.tag + '] three presses did not open the ' + id + ' screen');
}

/* ---------- the sign-in screen, and signing in ---------- */
async function signInScreen(api, L) {
  const { K, t } = api;
  await t.goto('/');
  if (!await until(t, '!!document.querySelector(\'[data-act="role"]\')', 60000)) K.fail('[' + t.tag + '] the sign-in screen never drew its roles');
  await api.measure('sign-in: the roles', { shot: L.key === 'owner' ? 'signin-roles' : null });
  await tap(api, '[data-act="role"][data-role="' + L.role + '"]', 'the ' + L.role + ' row');
  if (!await until(t, '!!document.querySelector(\'[data-act="who"][data-who="' + api.uid + '"]\')', 10000)) K.fail('[' + t.tag + '] no name list');
  await api.measure('sign-in: the names of ' + L.role);
  await tap(api, '[data-act="who"][data-who="' + api.uid + '"]', 'the name');
  if (!await until(t, '!!document.querySelector(\'[data-k="1"]\')', 8000)) K.fail('[' + t.tag + '] no PIN pad');
  await api.measure('sign-in: the PIN pad');
  const marks = await t.eval('(function(){ var a = document.querySelector(".lg-back svg"), b = document.querySelector(\'[data-k="back"] svg\');'
    + ' if (!a || !b) return null; var d = function(s){ return Array.prototype.map.call(s.querySelectorAll("path,line,polyline,circle,rect"), function(p){ return p.outerHTML; }).join(""); };'
    + ' return { same: d(a) === d(b), back: d(a).slice(0, 80) }; })()');
  if (marks && marks.same) api.ctx.faults.push({ width: api.W, lang: api.ctx.lang, login: L.key, stop: 'sign-in: the PIN pad', rule: 'pinpad',
    what: { why: 'the back arrow and the delete-a-digit key draw the same mark', mark: marks.back } });
  // The PIN pressed on the pad's own keys, as on a phone: with four logins signing in side by side, typed keys would
  // depend on which tab has the focus. Never printed: it is read here and pressed.
  for (const d of String(K.pinOf(api.uid))) await tap(api, '[data-k="' + d + '"]', 'a key of the PIN pad');
  if (!await until(t, K.SIGNED_IN(api.uid), 20000)) K.fail('[' + t.tag + '] ' + L.key + ' did not sign in');
  if (!await until(t, K.SYNCED, 180000)) K.fail('[' + t.tag + '] ' + L.key + '\'s copy never filled');
}

/* ---------- the language, switched on Me as a person switches it (me.js toggleLang, data-act="meLang") ---------- */
async function toMe(api, L) {
  const { t, K } = api;
  if (L.role === 'driver' || L.role === 'conductor') {          // Me is the whole app for them: no nav (nav.js, ONE SLOT)
    if (!await until(t, shown('[data-act="meLang"]'), 15000)) K.fail('[' + t.tag + '] Me never drew');
    return;
  }
  await go(api, 'me');
}
async function setLang(api, lang) {
  const { t, K } = api;
  const L = LOGINS.find((x) => x.key === api.ctx.login);
  await toMe(api, L);
  if (await t.eval('document.documentElement.lang') === lang) return;
  if (!await until(t, shown('[data-act="meLang"]'), 8000)) K.fail('[' + t.tag + '] no Language row on Me');
  await tap(api, '[data-act="meLang"]', 'the Language row on Me');
  if (!await until(t, 'document.documentElement.lang === ' + q(lang), 8000)) K.fail('[' + t.tag + '] the page never switched to ' + lang);
}

/* ---------- signing out, and the sign-in screen it leaves ---------- */
async function signOut(api, L) {
  const { t, K } = api;
  await toMe(api, L);
  if (!await until(t, shown('[data-act="meSignOut"]'), 8000)) K.fail('[' + t.tag + '] no Sign out on Me');
  // Sign out is at the end of Me, and a person scrolls down to it: the sign-in screen it leaves to must open at its
  // top all the same (the 'scroll' rule below). Pressed from wherever the last stop left the page, the rule saw a
  // scrolled page on one run and not on the next.
  for (let i = 0; i < 12 && !await t.eval(AT_END); i++) await t.wheel(8000);
  await tap(api, '[data-act="meSignOut"]', 'Sign out on Me');
  if (!await until(t, shown('dialog.ov-confirm[open] .ov-yes'), 8000)) K.fail('[' + t.tag + '] no sign-out question');
  await tap(api, 'dialog.ov-confirm[open] .ov-yes', 'Sign out in the question');
  if (!await until(t, '!!document.querySelector(\'[data-act="role"]\')', 20000)) K.fail('[' + t.tag + '] no sign-in screen after signing out');
  await until(t, 'false', 400);                              // the screen's own scroll is set as it is drawn
  const y = await t.eval('Math.round((window.scrollY || document.documentElement.scrollTop || 0) * 10) / 10');
  if (y > 0) api.ctx.faults.push({ width: api.W, lang: api.ctx.lang, login: L.key, stop: 'sign-in after signing out', rule: 'scroll',
    what: { why: 'the sign-in screen opened scrolled down', scrollY: y } });
  await api.measure('sign-in after signing out: the roles');
}

/* ---------- the screens ---------- */
const SCREENS = require('./v2_layout_screens.js');

const AT_END = '(window.scrollY + innerHeight) >= document.documentElement.scrollHeight - 1';
async function atEnd(api, name) {
  const { t, ctx } = api;
  for (let i = 0; i < 12; i++) {
    if (await t.eval(AT_END)) break;
    await t.wheel(4000);
  }
  // The wheel, as a person scrolls; where it has not got there (a page still growing as it is drawn), the page is put at
  // its end from script, and that is written down. The measure judges "under the bar" only at the real end.
  if (!await t.eval(AT_END)) {
    await t.eval('window.scrollTo(0, document.documentElement.scrollHeight)');
    await until(t, AT_END, 1000);
    ctx.skipped.push(name + ' (put at its end from script: the wheel did not get there)');
  }
  await api.measure(name + ' (at its end)', { atEnd: true });
  for (let i = 0; i < 12 && await t.eval('window.scrollY > 0'); i++) await t.wheel(-8000);
}

async function closeSheet(api, what) {
  const { t, K } = api;
  /* A question a stop's own press opened ("Delete the card?") is answered No. The one that Close (or Escape) asks over a
   * sheet that holds something entered -- overlay.js askCloseSheet, "Close it" / "Keep entering": a bill typed by hand
   * to reach its line's picker (round 7 returned) -- is answered "Close it": what was entered is let go, not saved. */
  let asked = false;
  for (let i = 0; i < 3 && await t.eval(ANY_OPEN); i++) {
    if (await t.eval(shown('dialog.ov-confirm[open] .ov-no'))) {
      if (asked) await tap(api, 'dialog.ov-confirm[open] .ov-yes', '"Close it" in the question Close asked over ' + what);
      else await tap(api, 'dialog.ov-confirm[open] .ov-no', 'No in the question over ' + what);
      asked = false;
    } else if (await t.eval(shown('dialog.ov-sheet[open] .ov-close'))) { await tap(api, 'dialog.ov-sheet[open] .ov-close', 'Close on ' + what); asked = true; }
    else { await t.esc(); asked = true; }
    await until(t, '!(' + ANY_OPEN + ')', 1500);
  }
  if (await t.eval(ANY_OPEN)) {
    // What is still open, so that the failure says it by itself (round 7 returned).
    const left = await t.eval('Array.prototype.map.call(document.querySelectorAll("dialog[open]"), function (d) { return String(d.className) + ": " + String(d.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 140); })').catch(() => null);
    K.fail('[' + t.tag + '] ' + what + ' did not close; open: ' + JSON.stringify(left));
  }
}

/* TYPED INTO (round 7 returned, the audit's faults 1 and 4: the sweep had never typed, so it never saw a picker's
 * results lie on each other, nor where a search's first result starts). A place's `type` is one box or a list of them:
 * { what, into, text, found, search, pre }. The box is pressed with the browser's own mouse events and given real keys
 * (v2_browser_kit.js t.type), what it found is waited for, the page (or the open sheet) is measured -- for a page's
 * search with `found`, where its first result starts -- and the box is emptied again with Backspace, so the next stop
 * sees the list as it was. Nothing is chosen and nothing is saved. */
async function typed(api, name, spec, inSheet) {
  const { t, ctx } = api;
  const at = (sel) => (inSheet ? 'dialog.ov-sheet[open] ' : '') + sel;
  const stop = name + ' > "' + spec.text + '" typed in ' + spec.what;
  // `pre`: a control pressed first, where the box is drawn only after it (a bill's line, once the bill is typed by hand).
  if (spec.pre) {
    if (!await until(t, shown(at(spec.pre)), 3000)) { ctx.skipped.push(stop + ' (nothing to press first)'); return false; }
    await tap(api, at(spec.pre), stop + ', first');
  }
  if (!await until(t, shown(at(spec.into)), 3000)) { ctx.skipped.push(stop + ' (no box to type into)'); return false; }
  await tap(api, at(spec.into), stop);
  await t.type(spec.text, 10);
  if (!await until(t, shown(at(spec.found)), 5000)) ctx.skipped.push(stop + ' (nothing found)');
  else await api.measure(stop, { shot: spec.shot, found: spec.search ? at(spec.found) : null, foundBox: spec.search ? at(spec.into) : null, shows: spec.shows || null });
  for (let i = 0; i < Array.from(spec.text).length + 2; i++) {
    await t.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
    await t.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 });
  }
  await until(t, '(function(){ var e = document.querySelector(' + q(at(spec.into)) + '); return !e || e.value === ""; })()', 2000);
  // ...and, the box emptied, the screen is its own height again (round 7's branch, the audit's look at 5b65063, B:
  // while a page's search has letters the screen is held tall enough to keep the box at the top; boot.js holdForSearch).
  if (spec.search && !inSheet) {
    const held = await t.eval('(function(){ var s = document.getElementById("screen"); return s && s.style ? s.style.minHeight : ""; })()');
    if (held) ctx.faults.push({ width: api.W, lang: ctx.lang, login: ctx.login, stop, rule: 'held',
      what: { why: 'the search was emptied and the screen kept the height it was held at for it', minHeight: held } });
  }
  return true;
}

/* One place: press what leads there (each a selector, pressed in turn), measure, go deeper, and come back. */
async function pressAll(api, name, press, markLast) {
  const { t, ctx } = api;
  for (let i = 0; i < press.length; i++) {
    let sel = press[i];
    // A selector starting "?" is pressed only where it is drawn: a tab bar a login does not get (People's Crew tab
    // for the crew manager and the office, who hold one tab and so get no bar).
    const optional = sel.charAt(0) === '?';
    if (optional) sel = sel.slice(1);
    // A press before this one can redraw the body (a tab), so a later target is waited for, not looked for once: at
    // 1366 People's "worst" and "documents" views were written down as not offered because the Crew tab pressed just
    // before them had not drawn its strip yet.
    if (!(i === 0 ? await t.eval(shown(sel)) : await until(t, shown(sel), 3000))) { if (optional) continue; ctx.skipped.push(name); return false; }
    // The body is marked just before the press that leaves it (a tab pressed first redraws the body itself).
    if (markLast && i === press.length - 1) {
      await t.eval(MARK_OLD);
      await t.eval('(function(){ var e = document.querySelector(' + q(sel) + '); if (e) e.__sweepPressed = 1; return true; })()');   // read if it does not open
    }
    await tap(api, sel, name);
  }
  return true;
}
async function place(api, scr, p) {
  const { t, ctx } = api;
  const name = scr.id + ' > ' + p.name;
  const home = await t.eval(ROUTE);
  if (!await pressAll(api, name, p.press, !!(p.screen || p.changed))) return false;
  if (p.sheet || p.sheetOr) {
    const cond = p.sheetOr ? '(' + SHEET_OPEN + ' || ' + shown(p.sheetOr) + ')' : SHEET_OPEN;
    if (!await until(t, cond, 8000)) { ctx.skipped.push(name + ' (nothing opened)'); return false; }
    await api.measure(name, { shot: p.shot });
    for (const spec of [].concat(p.type || [])) await typed(api, name, spec, true);
    const isSheet = await t.eval(SHEET_OPEN);
    if (isSheet) await closeSheet(api, name);
    for (const ip of p.inner || []) {
      // A sheet opened from a sheet replaces it: open the outer one again (or its panel), then the inner one.
      if (!await pressAll(api, name, p.press)) break;
      await until(t, cond, 8000);
      const title = await t.eval('(function(){ var h = document.querySelector("dialog.ov-sheet[open] .ov-title"); return h ? h.textContent : ""; })()');
      // Pressed INSIDE the open sheet: the page behind it can hold a control with the same action (Store's desk rows
      // each carry an inline "Issue"), and a press aimed there lands on the dimmed backdrop and closes the sheet.
      const inside = ip.press.map((x) => (x.charAt(0) === '?' ? '?' : '') + 'dialog.ov-sheet[open] ' + x.replace(/^\?/, ''));
      if (!await pressAll(api, name + ' > ' + ip.name, inside)) { await closeSheet(api, name); continue; }
      if (ip.sheet) {
        const changed = '(function(){ var h = document.querySelector("dialog.ov-sheet[open][data-mounted] .ov-title"); return !!h && h.textContent !== ' + JSON.stringify(title) + '; })()';
        if (!await until(t, changed, 8000)) { ctx.skipped.push(name + ' > ' + ip.name + ' (nothing opened)'); await closeSheet(api, name); continue; }
      }
      await api.measure(name + ' > ' + ip.name);
      // A note this press raised ("four digits", for Change PIN's empty Save) is closed with its own Close once it has
      // been measured, so it does not lie over the next sheet for the rest of its four seconds.
      if (await t.eval(shown('dialog.ov-toast[open] .ov-toast-close'))) await tap(api, 'dialog.ov-toast[open] .ov-toast-close', 'the note\'s Close');
      await closeSheet(api, name + ' > ' + ip.name);
    }
    return true;
  }
  if (p.screen || p.ready || p.changed) {
    const cond = p.screen ? 'window.Router && Router.current() && Router.current().id === ' + q(p.screen)
      : p.ready ? p.ready.split(',').map((x) => shown(x.trim())).join(' || ')
      : ROUTE + ' !== ' + q(home);
    if (!await until(t, cond, 10000)) {
      // What was there instead (a sheet, or nothing at all), so a place that goes missing says why: at 1366 Today's
      // first row was once written down as not opened, with nothing to say what the press had done.
      const last = (p.press || []).slice(-1)[0];
      const was = !last ? '' : await t.eval('(function(){ var s = document.querySelector("dialog[open] .ov-title"); var e = document.querySelector(' + q(last.replace(/^\?/, '')) + ');'
        + ' var b = document.getElementById("screen"), again = !!b && !!b.firstElementChild && !b.firstElementChild.__sweepOld;'
        + ' return "; " + (s ? "a sheet open, " + JSON.stringify(s.textContent.trim().slice(0, 40)) : "no sheet") + "; the row " + (e ? JSON.stringify((e.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 50)) + (e.__sweepPressed ? ", the one pressed" : ", drawn again since the press") : "gone")'
        + ' + (again ? "; the screen drawn again" : ""); })()');
      ctx.skipped.push(name + ' (did not open' + (was || '') + ')'); return false;
    }
    if ((p.screen || p.changed) && !await until(t, NEW_DRAWN, 8000)) { ctx.skipped.push(name + ' (its body was never drawn)'); return false; }
    const here = await t.eval(ROUTE);
    await api.measure(name, { shot: p.shot });
    if (api.W < 1024) await atEnd(api, name);
    for (const ip of p.then || []) {
      await place(api, { id: name }, ip);
      if (await t.eval(ROUTE) !== here) break;          // a place that went elsewhere ends this page's tour
    }
    if (!p.ready) await t.eval(MARK_OLD);
    if (p.back && await t.eval(shown(p.back))) await tap(api, p.back, 'back from ' + name);
    else await t.back(null, true);
    const backCond = ROUTE + ' === ' + q(home) + (p.ready ? ' && !(' + cond + ')' : ' && ' + NEW_DRAWN);
    if (!await until(t, backCond, 10000)) { ctx.skipped.push(name + ' (Back did not return; went to ' + scr.id + ' again)'); await go(api, home ? JSON.parse(home).id : scr.id); }
    return true;
  }
  await api.measure(name, { shot: p.shot });
  for (const spec of [].concat(p.type || [])) await typed(api, name, spec, false);
  return true;
}

// V2LAYOUT_SCREENS: a comma list of screen ids to visit (all when unset) -- for a short run on one or two screens.
const ONLY_SCREENS = (process.env.V2LAYOUT_SCREENS || '').split(',').map((x) => x.trim()).filter(Boolean);

async function visit(api, L) {
  for (const scr of SCREENS.forRole(L.role)) {
    if (ONLY_SCREENS.length && ONLY_SCREENS.indexOf(scr.id) < 0) continue;
    if (scr.id !== 'me' || (L.role !== 'driver' && L.role !== 'conductor')) await go(api, scr.id);
    else await toMe(api, L);
    await api.measure(scr.id, { shot: scr.shot });
    if (api.W < 1024) await atEnd(api, scr.id);
    for (const p of scr.places(L.role)) await place(api, scr, p);
  }
}

module.exports = { LOGINS, signInScreen, setLang, signOut, visit, shown, until };
