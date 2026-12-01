/* Garage Saathi v2 -- round 6b, the audit's list of 29 Nov 2026: what the browser kit does to each tab after a failed
 * check, before the next one (v2_browser_kit.js, recoverTabs).
 *
 * FAIL 5 of the pre-push run of 29 Nov 12:30 ("[rvw] waited 8000 ms for the one review found") was this step. It
 * pressed Escape twice on EVERY tab once any check had failed. Check 1 of test_v2_round6b_return_browser.js had failed
 * (the old app's sign-in), so before check 5 the Reviews tab got two Escapes with the cursor in its search box and no
 * dialog open -- and Escape in a search box is Chrome's own "empty this box". The whole list came back, and check 5,
 * which builds on check 4's words in the box, waited for the one review "brake" finds. Measured in
 * evidence/round6b/flake/ (the run replayed with check 1 made to fail: before and after).
 *
 * The step now presses Escape only on a tab while a modal dialog (a sheet, a confirmation) is open there, at most
 * twice, asking again before each. Held here with fake tabs, no browser:
 *   1. a tab with a search box and no dialog open is sent no key;
 *   2. a tab with one sheet open gets one Escape, and no second once it has closed;
 *   3. a sheet over a confirmation: two;
 *   4. a dialog that does not close: two, and no more;
 *   5. a tab that cannot be asked (closed, crashed) gets nothing, and the tabs after it still get theirs;
 *   6. every tab in the list is seen, in its order.
 * Then the step broken three ways (from its own source, in memory), each seen to turn a check red.
 * Run: node test_v2_kit_recover.js     Exits non-zero on any failure. Light: no browser, no server, no lock. */
'use strict';
const kit = require('./v2_browser_kit.js');

function tab(name, modals, opts) {
  const t = { name, modals, keys: 0, asked: 0, order: null };
  t.eval = async (expr) => {
    t.asked++;
    if (!/dialog:modal/.test(expr)) throw new Error('the step asked the page something else: ' + expr);
    if (opts && opts.dead) throw new Error('Target closed');
    return t.modals > 0;
  };
  t.esc = async () => { t.keys++; if (!(opts && opts.stuck) && t.modals > 0) t.modals--; };
  return t;
}

const CHECKS = [
  ['1. a tab with a search box and no dialog open is sent no key', async (recover) => {
    const search = tab('reviews, "brake" in the box', 0);
    await recover([search]);
    return search.keys === 0 ? null : 'it got ' + search.keys + ' Escape(s)';
  }],
  ['2. a tab with one sheet open gets one Escape, and no second once the sheet has closed', async (recover) => {
    const sheet = tab('a sheet left open', 1);
    await recover([sheet]);
    return sheet.keys === 1 && sheet.modals === 0 ? null : 'it got ' + sheet.keys + ', ' + sheet.modals + ' still open';
  }],
  ['3. a sheet over a confirmation gets two', async (recover) => {
    const two = tab('a confirmation over a sheet', 2);
    await recover([two]);
    return two.keys === 2 && two.modals === 0 ? null : 'it got ' + two.keys + ', ' + two.modals + ' still open';
  }],
  ['4. a dialog that does not close gets two Escapes and no more', async (recover) => {
    const stuck = tab('a dialog that stays', 1, { stuck: true });
    await recover([stuck]);
    return stuck.keys === 2 ? null : 'it got ' + stuck.keys;
  }],
  ['5. a tab that cannot be asked gets nothing, and the tabs after it still get theirs', async (recover) => {
    const dead = tab('a closed tab', 1, { dead: true }), after = tab('a sheet after it', 1);
    try { await recover([dead, after]); } catch (e) { return 'the step threw: ' + e.message; }
    return dead.keys === 0 && after.keys === 1 ? null : 'the closed tab got ' + dead.keys + ', the one after it ' + after.keys;
  }],
  ['6. every tab in the list is seen, in its order', async (recover) => {
    const seen = [];
    const list = [tab('a', 1), tab('b', 0), tab('c', 1)];
    for (const t of list) { const e = t.esc; t.esc = async () => { seen.push(t.name); return e(); }; }
    await recover(list);
    return seen.join('') === 'ac' && list.every((t) => t.asked >= 1) ? null : 'the Escapes went to ' + JSON.stringify(seen);
  }]
];

async function battery(recover, say) {
  const red = [];
  for (const [name, fn] of CHECKS) {
    let why = null;
    try { why = await fn(recover); } catch (e) { why = 'threw: ' + e.message; }
    if (say) console.log((why ? ' FAIL ' : '  ok  ') + name + (why ? '\n        ' + why : ''));
    if (why) red.push(name);
  }
  return red;
}

// The step broken, from its own source with one text changed.
function mutant(old, now) {
  const src = kit.recoverTabs.toString();
  if (src.indexOf(old) < 0) return null;
  return new Function('return (' + src.replace(old, now) + ')')();
}
const BREAKS = [
  ['Escape on every tab again, as before round 6b', 'if (!(await t.eval(\'!!document.querySelector("dialog:modal")\').catch(() => false))) break;', ''],
  ['a third Escape', 'i < 2', 'i < 3'],
  ['a tab that cannot be asked stops the step', '.catch(() => false)', ''],
];

(async () => {
  let failed = 0;
  console.log('The kit\'s step after a failed check (v2_browser_kit.js recoverTabs)');
  if (typeof kit.recoverTabs !== 'function') { console.log(' FAIL the kit has no recoverTabs'); process.exit(1); }
  failed += (await battery(kit.recoverTabs, true)).length;
  for (const [what, old, now] of BREAKS) {
    const m = mutant(old, now);
    if (!m) { console.log(' FAIL MUTANT ' + what + ': its text is not in recoverTabs, so it proves nothing'); failed++; continue; }
    const red = await battery(m, false);
    console.log((red.length ? '  ok  ' : ' FAIL ') + 'MUTANT must fail: ' + what + (red.length ? '  (red: ' + red.map((n) => n.split('.')[0]).join(', ') + ')' : ''));
    if (!red.length) failed++;
  }
  console.log(failed ? '\n' + failed + ' FAILED' : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
