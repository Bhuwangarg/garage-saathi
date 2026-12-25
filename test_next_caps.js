/* Every capability a role holds has a control it can reach in Saathi Next, or an honest line saying it does not.
 * Run: node test_next_caps.js   (plain node, no browser; exits non-zero on any failure)
 *
 * v2/caps.js PERMS says what a role MAY do; each next/ screen and sheet module declares, in `controls`, the control
 * (a data-control id) behind each capability it reaches (App.screen / App.defineSheet in next/app.js). A capability a
 * role holds that no control on its way leads to is a permission with no button: the same shape as the v1 leaks that
 * v2/caps.js was written against, seen from the other side, and it is invisible until somebody asks "where do I tap".
 *
 * REACHABLE for a role = the screens of its home and tabs (App.homes), then every sheet those screens open, then every
 * sheet those sheets open, to a fixed point. This was once "every sheet counts for every role", which let a capability
 * whose only control lives on a sheet the role can never open read as covered (a supervisor with issuePart and no way to
 * the store; a Reviews control on Fleet with no Reviews segment). The walk is STATIC, over the source text, because the
 * sheets draw their openers at open time and need a live store to run:
 *   - a screen's edges are the sheet names its file opens (ctx.open('x' / swap(h, ctx, 'x') / sheet: 'x'), plus the
 *     files of the Next* modules it draws through body()/wire()/partsGroup() (Fleet's Stock and Money segments);
 *   - a sheet's edges are the same patterns in its own spec function (the function named in its App.defineSheet);
 *   - a slot entry (App.slot, recorded as modules register) is an edge from any reachable node that draws that slot to
 *     its sheet, when the role holds the entry's cap (the same test slotEntries applies at draw time);
 *   - Fleet's controls are per SEGMENT: a control counts only when NextFleet.segments(role, can) holds its segment.
 * The browser suite (test_next_browser.js) is what proves each declared screen control is on its screen.
 *
 * This loads the real modules against the real App, as next/index.html does, so a declaration that is renamed in a
 * screen is read here as it is. next/desk.js is not loaded: the desk draws the same screens, adds no capability, and
 * is another slice's file.
 *
 * ALLOWLIST is the capabilities a role holds that have NO control, each with the reason, each checked against the
 * code when this file was written (the grep is named in the reason). It is not a place to park a gap: an entry that
 * is no longer a gap is red too (stale), so the list cannot outlive the fix.
 *
 * What is loaded is checked too (insurance slice 5b): every screens/*.js that registers a screen, and v2/claimrules.js
 * then v2/insure.js in next/index.html's order. Shown red by break-and-run (5b fix round 1): the screen insurance taken
 * out of SCREENS_LOADED, ClaimRules or Insure taken out of V2_LOADED, the two swapped -- each red, the file restored. */
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const NEXT = path.join(__dirname, 'next');
const V2 = path.join(__dirname, 'v2');

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
const V2_LOADED = [['fmt', 'fmt'], ['Night', 'night'], ['Odo', 'odo'], ['Cost', 'cost'], ['Outside', 'outside'], ['Seats', 'seats'],
 ['CrewRv', 'crewrv'], ['Caps', 'caps'], ['ClaimRules', 'claimrules'], ['Insure', 'insure']];
V2_LOADED.forEach((p) => { global[p[0]] = require(path.join(V2, p[1] + '.js')); });
global.App = require(path.join(NEXT, 'app.js'));
/* record every slot entry as modules register it (the registry keeps them private), for the reachability walk */
const SLOTS = [];
const realSlot = App.slot;
App.slot = function (name, entry) { (Array.isArray(entry) ? entry : [entry]).forEach((e) => SLOTS.push({ name, e })); return realSlot.apply(App, arguments); };
const SCREENS_LOADED = ['today', 'inbox', 'money', 'fleet', 'yard', 'jobcard', 'tonight', 'mywork', 'counter', 'me', 'profile', 'ontime', 'insurance'];
SCREENS_LOADED
  .forEach((s) => require(path.join(NEXT, 'screens', s + '.js')));
/* The gaps slices' sheets (saathi-next-gaps): every file in next/sheets/ is loaded, so a sheet a slice defines is read
   for its controls and a slot it registers is in the registry, with no edit to this file. Empty stubs load as nothing. */
fs.readdirSync(path.join(NEXT, 'sheets')).filter((f) => /\.js$/.test(f)).sort().forEach((f) => require(path.join(NEXT, 'sheets', f)));

/* ---------------------------------------------------------------------------------------------- the allowlist */
const ALLOW = [
  /* Owner's decisions (saathi-next-gaps-ux.md section 8), not gaps to park: each stays out until he answers. */
  { roles: ['owner', 'supervisor'], caps: ['people'],
    why: '"people" is a v2 tab name, not an action; Saathi Next gates its People segment on crewPerf' },
  { roles: ['owner'], caps: ['gateCheck'],
    why: 'the owner has no Tonight tab (UX "Owner: three places", four tabs at most); grep -n "tonight" next/app.js next/desk.js shows Tonight only in the supervisor and crew manager homes. Gate decisions reach him through Inbox (gateDecide). Whether to add a Tonight place for him is his call' },
  { roles: ['owner'], caps: ['bulkArchiveCrew'],
    why: 'never built in v2 (a v1 button that empties every bus); the owner decides whether to build it or drop the cap' }
];
const ALLOWLIST = {};
ALLOW.forEach((e) => e.roles.forEach((r) => e.caps.forEach((c) => { ALLOWLIST[r + ':' + c] = e.why; })));

/* -------------------------------------------------------------------------------------------------- the checks */
let fails = 0;
function test(name, fn) {
  try { fn(); console.log('  ok  ' + name); }
  catch (e) { console.log(' FAIL ' + name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); fails++; }
}

const controls = App.controls();
const reg = App.registry();
const roles = Object.keys(App.HOMES);
const NextFleet = global.NextFleet || require(path.join(NEXT, 'screens', 'fleet.js'));

/* ---------------------------------------------------------------------------------- static reachability walk */
const SRC = {};   /* path -> text, for every file under next/screens and next/sheets */
['screens', 'sheets'].forEach((d) => fs.readdirSync(path.join(NEXT, d)).filter((f) => /\.js$/.test(f)).forEach((f) => {
  SRC[d + '/' + f] = fs.readFileSync(path.join(NEXT, d, f), 'utf8');
}));
const fileOf = {};      /* screen id / sheet name -> file */
const sheetText = {};   /* sheet name -> the text its opens are read from */
const moduleFile = {};  /* global Next* name -> file */
Object.keys(SRC).forEach((f) => {
  const t = SRC[f];
  let m;
  const mod = /var (Next\w+) = \(function/.exec(t);
  if (mod) moduleFile[mod[1]] = f;
  const sc = /(?:App|A)\.screen\(\s*'(\w+)'/g;
  while ((m = sc.exec(t))) fileOf[m[1]] = f;
  const sh = /(?:App|A)\.defineSheet\(\s*'(\w+)'\s*,([^\n]*)/g;
  while ((m = sh.exec(t))) {
    fileOf[m[1]] = f;
    /* the spec function(s) named on the define line, and every same-file function they call, to a fixed point (a row built
       by a helper is still the sheet's row); if none resolves, the whole file (coarser, never narrower) */
    const ids = (m[2].match(/[A-Za-z_]\w*/g) || []).filter((x) => !/^(App|A|wrap|function|ctx|args)$/.test(x));
    const body = (id) => {
      const at = t.search(new RegExp('\\n  function ' + id + '\\('));
      if (at < 0) return null;
      const rest = t.slice(at + 4);
      const end = rest.search(/\n  (?:function |\/\* =====)/);
      return rest.slice(0, end < 0 ? rest.length : end);
    };
    const seen = {}, todo = ids.slice();
    let txt = '';
    while (todo.length) {
      const id = todo.pop();
      if (seen[id]) continue;
      seen[id] = true;
      const b = body(id);
      if (b === null) continue;
      txt += b;
      (b.match(/\b[A-Za-z_]\w*(?=\()/g) || []).forEach((c) => { if (!seen[c]) todo.push(c); });
    }
    sheetText[m[1]] = txt || t;
  }
});
const OPENS = [/\bact:\s*'pfOpen',\s*args:\s*'(\w+)'/g, /\b(?:open|swap|openSheet)\(\s*(?:[\w.]+\s*,\s*){0,2}'(\w+)'/g, /\bsheet:\s*'(\w+)'/g];
function opensIn(text) {
  const out = new Set();
  OPENS.forEach((re) => { re.lastIndex = 0; let m; while ((m = re.exec(text))) if (reg.sheets[m[1]]) out.add(m[1]); });
  return out;
}
function slotsDrawn(text) {
  const out = new Set(); let m; const re = /\bslot(?:Rows|Group|Link|Tool|Entries)?\(\s*'(\w+)'/g;
  while ((m = re.exec(text))) out.add(m[1]);
  return out;
}
/* Fleet draws its Stock and Money segments through these modules; they count only when the role has the segment */
const FLEET_LINKS = { NextStock: 'stock', NextMoney: 'money' };
const FLEET_SEG_OF = { 'fleet-buses': 'buses', 'fleet-people': 'people', 'fleet-fuel': 'fuel', 'fleet-reviews': 'reviews',
  'fleet-stock': 'stock', 'stock-issue': 'stock', 'stock-in': 'stock', 'fleet-segments': 'money', 'money-bills': 'money', 'money-challans': 'money' };

/* what a role can get to: { screens: Set, sheets: Set } */
function reachFor(role) {
  const h = App.homes(role);
  const can = (c) => Caps.can(role, c);
  const segs = NextFleet.segments(role, can);
  const screens = new Set((h.tabs || []).concat([h.home]));
  /* Fleet's Money segment is the Money screen's body, so its controls are reachable as that screen's */
  if (screens.has('fleet') && segs.indexOf('money') >= 0 && !screens.has('money')) screens.add('money');
  const sheets = new Set();
  const queue = [];
  const textOf = (node) => {
    let t = node in sheetText ? sheetText[node] : SRC[fileOf[node]] || '';
    if (node === 'fleet') {
      Object.keys(FLEET_LINKS).forEach((m) => { if (segs.indexOf(FLEET_LINKS[m]) >= 0 && moduleFile[m]) t += '\n' + SRC[moduleFile[m]]; });
    } else if (/\.(?:body|wire|partsGroup|summaryBlock)\(/.test(t)) {
      /* a place that draws another module's body (My work's Parts group, a sheet that holds Yard's body) opens what that does */
      (t.match(/\bNext\w+/g) || []).forEach((m) => { if (moduleFile[m] && m !== 'NextFleet' && moduleFile[m] !== fileOf[node]) t += '\n' + SRC[moduleFile[m]]; });
    }
    return t;
  };
  const visit = (node) => {
    const t = textOf(node), next = opensIn(t);
    slotsDrawn(t).forEach((host) => SLOTS.forEach((s) => {
      if (s.name === host && typeof s.e.cap === 'string' && can(s.e.cap) && s.e.sheet && reg.sheets[s.e.sheet]) next.add(s.e.sheet);
    }));
    next.forEach((n) => { if (!sheets.has(n)) { sheets.add(n); queue.push(n); } });
  };
  /* every screen draws the avatar, and the avatar opens the profile sheet (UX: "Me tab: profile sheet from the avatar") */
  sheets.add('profile'); queue.push('profile');
  screens.forEach(visit);
  while (queue.length) visit(queue.shift());
  return { screens, sheets, segs };
}

/* what each role's way in declares: the controls on the screens it opens and the sheets those lead to */
function declaredFor(role) {
  const r = reachFor(role), caps = {};
  Object.keys(controls).forEach((id) => {
    const isScreen = id in reg.screens, isSheet = id in reg.sheets;
    if (isScreen && !r.screens.has(id)) return;
    if (!isScreen && isSheet && !r.sheets.has(id)) return;
    Object.keys(controls[id]).forEach((cap) => {
      const c = controls[id][cap];
      /* a control declared on a sheet as where:'screen' is a screen control housed there (viewStore): it counts when
         the place that draws it does, which the segment table says for Fleet's */
      if (c.where === 'screen' && FLEET_SEG_OF[c.id] && r.segs.indexOf(FLEET_SEG_OF[c.id]) < 0 && !(id !== 'fleet' && id in reg.screens && r.screens.has(id))) return;
      (caps[cap] = caps[cap] || []).push(id + ':' + c.id);
    });
  });
  return caps;
}
/* A capability whose v2 home is a LIST or a STORE SCREEN is one a holder should be able to open as a place, not only as a
   group inside a record's sheet or the save button of a sheet that one record opens: crewReviews is Fleet's Reviews
   segment AND each person's reviews group, and a role with only the second can read one person's reviews but never "the
   reviews"; issuePart / receiveStock are the Counter's two tiles AND the buttons of sheets that an Inbox request or a part
   row opens, and a role with only those cannot walk up to the store and hand a part over. Each needs a control on a
   SCREEN the role can open (Fleet's counted per segment). Listed by name: a sheet-only capability (a save button) is
   rightly sheet-level, and a generic rule would read every one of them as a gap. */
const PLACE_CAPS = ['crewReviews', 'issuePart', 'receiveStock'];
function gaps(role) {
  const d = declaredFor(role);
  return Caps.capsOf(role).filter((c) => !d[c] || (PLACE_CAPS.indexOf(c) >= 0 && !d[c].some((x) => {
    const id = x.slice(0, x.indexOf(':'));
    return id in reg.screens && controls[id][c].where === 'screen';
  })));
}

if (process.argv.indexOf('--report') > 0) { roles.forEach((r) => console.log(r + ': ' + gaps(r).join(', '))); process.exit(0); }

/* Insurance slice 5b (spec 11.6: "gains the screen insurance and the two modules in its lists"). The walk is only as true as
   what is loaded: a screen file left out reads as no controls, and the insurance sheets read v2/claimrules.js and
   v2/insure.js as next/index.html loads them. Broken once each and watched go red (5b fix round 1): 'insurance' out of
   SCREENS_LOADED; ClaimRules out of V2_LOADED; Insure out of V2_LOADED; the two swapped. */
test('the screens and v2 rule modules loaded here are the page\'s: every screens/*.js that registers a screen, and claimrules then insure as index.html loads them', () => {
  const onDisk = fs.readdirSync(path.join(NEXT, 'screens')).filter((f) => /\.js$/.test(f) && /App\.screen\(\s*'/.test(fs.readFileSync(path.join(NEXT, 'screens', f), 'utf8')))
    .map((f) => f.replace(/\.js$/, ''));
  assert.deepStrictEqual(onDisk.filter((f) => SCREENS_LOADED.indexOf(f) < 0), [], 'a screen file that registers a screen is not loaded');
  const page = fs.readFileSync(path.join(NEXT, 'index.html'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
  const pageOrder = [];
  page.replace(/<script\b[^>]*\bsrc="\/v2\/(\w+)\.js"/g, (m, f) => { pageOrder.push(f); return m; });
  const rules = ['claimrules', 'insure'];
  rules.forEach((f) => assert.ok(pageOrder.indexOf(f) >= 0, 'index.html does not load v2/' + f + '.js'));
  assert.deepStrictEqual(V2_LOADED.map((p) => p[1]).filter((f) => rules.indexOf(f) >= 0), rules.slice().sort((a, b) => pageOrder.indexOf(a) - pageOrder.indexOf(b)),
    'the rule modules are not loaded here, or not in the page\'s order');
  assert.strictEqual(global.ClaimRules, require(path.join(V2, 'claimrules.js')));
  assert.strictEqual(global.Insure, require(path.join(V2, 'insure.js')));
});
test('every role has a home that is a registered screen, and its tabs are too', () => {
  roles.forEach((r) => {
    const h = App.homes(r);
    assert(reg.screens[h.home], r + ' home "' + h.home + '" is not registered');
    (h.tabs || []).forEach((t) => assert(reg.screens[t], r + ' tab "' + t + '" is not registered'));
  });
});

test('every control declaration names a real capability and a real place', () => {
  Object.keys(controls).forEach((id) => {
    Object.keys(controls[id]).forEach((cap) => {
      const c = controls[id][cap];
      assert(Object.prototype.hasOwnProperty.call(Caps.PERMS, cap), id + ' declares "' + cap + '", which is not in Caps.PERMS (a typo reads as a gate that never opens)');
      assert(c && typeof c.id === 'string' && c.id, id + '/' + cap + ' has no control id');
      assert(c.where === 'screen' || /^sheet:/.test(c.where), id + '/' + cap + ' where is "' + c.where + '"');
      if (c.where.indexOf('sheet:') === 0) assert(reg.sheets[c.where.slice(6)], id + '/' + cap + ' names sheet "' + c.where.slice(6) + '", which is not defined');
    });
  });
});

roles.forEach((role) => {
  test(role + ': every capability held has a control, or a written reason', () => {
    const missing = gaps(role).filter((c) => !(role + ':' + c in ALLOWLIST));
    assert.deepStrictEqual(missing, [], role + ' holds ' + missing.join(', ') + ' with no control on its screens or sheets');
  });
});

/* The follow-up, F4: reading the challans is two roles', paying for a new lookup is one's. The walk above is what asks
   for its button (the bus sheet's `bus-challan-check`). */
test('checking a bus\'s challans now is the owner\'s alone; reading them stays the owner\'s and the supervisor\'s', () => {
  assert.deepStrictEqual(Caps.PERMS.checkChallans, ['owner']);
  assert.deepStrictEqual(Caps.PERMS.challans, ['owner', 'supervisor']);
});

test('ALLOWLIST holds only real gaps (an entry for a cap that now has a control, or is not held, is stale)', () => {
  const real = {};
  roles.forEach((r) => gaps(r).forEach((c) => { real[r + ':' + c] = true; }));
  const stale = Object.keys(ALLOWLIST).filter((k) => !real[k]);
  assert.deepStrictEqual(stale, [], 'stale allowlist entries: ' + stale.join(', '));
});

test('every ALLOWLIST entry has a reason', () => {
  Object.keys(ALLOWLIST).forEach((k) => assert(String(ALLOWLIST[k]).length > 20, k + ' has no reason'));
});

console.log(fails ? '\n' + fails + ' failed' : '\nall ok');
process.exit(fails ? 1 : 0);
