/* Tests for slice C1 of saathi-next-claims: next/sheets/claim.js (the claim, "told", one insurer, and the exports the
 * Inbox, the crew sheet, the person page and Garage setup are written against).
 * Run: node test_next_claim.js   (plain node, no browser; exits non-zero on any failure)
 *
 * What it holds (saathi-next-claims-ui.md section 8, "New"):
 *   1. a fixture accident, a bus with an Insurance paper, a linked insurer: no stoppers; Send is aria-disabled until a
 *      stubbed claimPreview answers; one tap calls claimSend once with (incidentId, draft, digest); the sent state is
 *      drawn from the stub's answer, and nothing here writes a sent field
 *   2. each stopper shows its row and its tap opens the right sheet (the bus picker, busPaper, insurer)
 *   3. the licence ticks are off by default and its picture is not loaded
 *   4. offline: Send disabled with "Needs a connection", and the server is not asked
 *   5. the draft is v2's: the same store and key (Claim.claimIdOf), read on open and kept as it is typed
 *   6. "told" and the insurer sheet write what v2 writes; a role without logIncident gets the locked body
 *   7. the exports: inboxItems / untoldFor / hoursWords from Claim.attentionItems, [] and null without root.Claim
 *   8. every word has English and Hindi, nothing has an emoji; the claim sheet's control is the contract's
 *
 * The real v2/ui/claims.js is loaded as the rules (in node it registers nothing). The sheet runs against a stand-in for
 * its dialog: what the kit would put in the page is read back as HTML, and a tap on a control drawn aria-disabled is
 * refused here as the kit refuses it (Kit.on), so "disabled" is what a person would meet, not only what a handler checks. */
const assert = require('assert');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = __dirname;
const NEXT = path.join(ROOT, 'next');
const V2 = path.join(ROOT, 'v2');

let fails = 0;
const QUEUE = [];
function test(name, fn) { QUEUE.push({ name, fn }); }
async function runAll() {
  for (const t of QUEUE) {
    try { await t.fn(); console.log('  ok  ' + t.name); }
    catch (e) { console.log(' FAIL ' + t.name + '\n        ' + String(e && e.stack || e).split('\n').slice(0, 6).join('\n        ')); fails++; }
    finally { cleanup(); }
  }
  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
}

/* ------------------------------------------------------------------------------------------------- the environment */

global.W = require(path.join(NEXT, 'words.js'));
global.Icon = require(path.join(NEXT, 'icons.js'));
global.Kit = require(path.join(NEXT, 'kit.js'));
global.Caps = require(path.join(V2, 'caps.js'));
global.S = { user: null, cache: {} };
global.App = require(path.join(NEXT, 'app.js'));
global.Claim = require(path.join(V2, 'ui', 'claims.js'));
require(path.join(NEXT, 'sheets', 'changelog.js'));        // holds clTitle: the two must load side by side
const NC = require(path.join(NEXT, 'sheets', 'claim.js'));
const SHEETS = App.registry().sheets;

const H = 3600000;
const NOW = Date.parse('2026-12-09T10:00:00');
const tick = () => new Promise((r) => setImmediate(r));
async function flush(n) { for (let i = 0; i < (n || 6); i++) await tick(); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
function deferred() { let res; const p = new Promise((r) => { res = r; }); p.resolve = res; return p; }

/* the records: one accident five hours ago on a seated bus, an Insurance paper, one insurer linked to its policy */
function fixture() {
  return {
    incidents: [{ id: 'i1', type: 'accident', driverId: 'd1', busId: 'b1', at: NOW - 5 * H, note: 'Hit the divider near Shahpura' }],
    claims: [],
    buses: [{ id: 'b1', regNo: 'RJ14 PB 8117', company: 'Tata', model: 'Starbus', chassis: 'CH-77', engine: 'EN-55',
              docs: [{ type: 'Insurance', number: 'POL 123', expiry: '2027-03-31', photo: '/uploads/pol.jpg' }] },
            { id: 'b2', regNo: 'RJ14 PB 9001', docs: [] }],
    drivers: [{ id: 'd1', name: 'Ramlal', docs: { license: { number: 'RJ14 2010 77', expiry: '2028-01-01', photo: '/uploads/lic-front.jpg', photoBack: '/uploads/lic-back.jpg' } } }],
    meta: [{ key: 'garage', insurers: [{ id: 'ins1', name: 'New India', email: 'claims@newindia.example', cc: [], hours: 48 }],
             policyInsurer: { POL123: 'ins1' } }],
    users: [{ id: 'u-owner', name: 'Vajid' }]
  };
}

/* the database: what DB.get reads is what the fixture holds; every put is kept for the test to read */
let DBS = {}, PUTS = [];
function setDb(fx) {
  DBS = {}; PUTS = [];
  Object.keys(fx).forEach((s) => { DBS[s] = {}; fx[s].forEach((r) => { DBS[s][s === 'meta' ? r.key : r.id] = clone(r); }); });
  S.cache = clone(fx);
}
global.DB = {
  get: (s, id) => Promise.resolve(clone((DBS[s] || {})[id]) || undefined),
  put: (s, o) => { PUTS.push([s, clone(o)]); (DBS[s] = DBS[s] || {})[s === 'meta' ? o.key : o.id] = clone(o); return Promise.resolve(o); },
  all: (s) => Promise.resolve(Object.values(DBS[s] || {}).map(clone))
};

/* the server: each call a promise the test answers */
let PREVIEWS = [], SENDS = [];
global.Sync = {
  claimPreview: (incId, draft) => { const d = deferred(); PREVIEWS.push({ incId, draft: clone(draft), d }); return d; },
  claimSend: (incId, draft, digest) => { const d = deferred(); SENDS.push({ incId, draft: clone(draft), digest, d }); return d; },
  kick() {}
};
const OK_PREVIEW = { ok: true, state: 'draft', subject: 'Accident intimation: RJ14 PB 8117, policy POL 123', body: 'Dear Sir,\nThe bus RJ14 PB 8117 ...',
                     digest: 'dg-42', stoppers: [], mailSet: true };

function ctxFor(role, user) {
  const opens = [];
  const c = {
    role, user: user || { id: 'u-' + role, name: 'Vajid', role },
    can: (cap) => Caps.can(role, cap), now: () => NOW,
    rows: (s) => S.cache[s] || [], load: () => Promise.resolve(), redraw() {}, go() {},
    open: (name, args) => { opens.push([name, clone(args)]); return null; },
    write: (s, o) => DB.put(s, o).then(() => o)
  };
  c.opens = opens;
  return c;
}

/* A stand-in for the sheet the kit opens: querySelector hands back one node per selector, made on first ask, so what
   the sheet writes into its regions, its footer and its title is kept and read back. */
function node(o) {
  const a = {};
  return Object.assign({ innerHTML: '', textContent: '', value: '', style: {}, _a: a,
    setAttribute(k, v) { a[k] = String(v); }, getAttribute(k) { return k in a ? a[k] : null }, removeAttribute(k) { delete a[k]; },
    hasAttribute(k) { return k in a; } }, o || {});
}
const OPEN = [];
function openSheet(name, args, ctx) {
  const spec = SHEETS[name](args, ctx);
  const nodes = {}, listeners = {};
  const el = {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    querySelector(sel) { return nodes[sel] || (nodes[sel] = node()); },
    hasAttribute() { return false; }, contains() { return true; }
  };
  nodes['.k-sheet-act'] = node({ innerHTML: (spec.actions || []).join('') });
  const sh = {
    spec, el, nodes, body: spec.body, closed: false,
    update(html) { sh.body = html; Object.keys(nodes).forEach((k) => { if (/^\[data-cl-region=/.test(k)) delete nodes[k]; }); },
    close() { sh.closed = true; if (spec.onClose) spec.onClose(); },
    actions() { return nodes['.k-sheet-act'].innerHTML; },
    region(name) {
      const k = '[data-cl-region="' + name + '"]';
      if (nodes[k]) return nodes[k].innerHTML;
      return regionOf(sh.body, name);
    },
    view() { return sh.body + sh.actions(); },
    fire(type, target) { (listeners[type] || []).forEach((fn) => fn({ target, stopPropagation() {} })); },
    field(id, value) { const n = el.querySelector('#' + id); n.id = id; if (value !== undefined) n.value = value; return n; }
  };
  const h = { el, update: sh.update, close: sh.close };
  if (spec.onOpen) spec.onOpen(h);
  OPEN.push(sh);
  return sh;
}
function regionOf(html, name) {
  const start = html.indexOf('<div data-cl-region="' + name + '">');
  if (start < 0) return null;
  let i = start + 1, depth = 1;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = i;
  let m;
  while ((m = re.exec(html))) { depth += m[0] === '</div>' ? -1 : 1; if (!depth) return html.slice(start, m.index + 6); }
  return html.slice(start);
}
/* a tap as the kit makes it: refused when the control is drawn aria-disabled (or was set so since) */
function tap(sh, act, args) {
  const n = sh.nodes['[data-act="' + act + '"]'];
  if (n && n.getAttribute('aria-disabled') === 'true') return 'refused';
  const m = new RegExp('<[^>]*data-act="' + act + '"[^>]*>').exec(sh.view());
  if (!n || n.getAttribute('aria-disabled') === null) {
    assert.ok(m, act + ' is not drawn');
    if (/aria-disabled="true"/.test(m[0])) return 'refused';
  }
  let a = args;
  if (a === undefined && m) { const am = /data-args="([^"]*)"/.exec(m[0]); a = am ? am[1].replace(/&quot;/g, '"') : undefined; }
  sh.el.__kitActs[act]({ args: a, getAttribute: () => null }, {});
  return 'ran';
}
const sendTag = (sh) => (/<button[^>]*data-act="clSend"[^>]*>/.exec(sh.actions()) || [''])[0];
const hintAfterSend = (sh) => ((/data-act="clSend"[\s\S]*?<\/button><p class="k-hint"[^>]*>([^<]*)<\/p>/.exec(sh.actions()) || [])[1] || '');
const unesc = (s) => String(s).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function cleanup() {
  while (OPEN.length) { const sh = OPEN.pop(); if (!sh.closed && sh.spec.onClose) sh.spec.onClose(); }
  NC._reset();
  PREVIEWS = []; SENDS = [];
  delete globalThis.navigator;
}

async function openClaim(fx, role) {
  setDb(fx);
  const ctx = ctxFor(role || 'owner', { id: 'u-owner', name: 'Vajid', role: role || 'owner' });
  const sh = openSheet('claim', { incidentId: 'i1' }, ctx);
  await flush();
  sh.ctx = ctx;
  return sh;
}

/* ============================================================================================== 1. the happy path */

test('a linked insurer and an Insurance paper: no stoppers, and the claim is drawn from the records', async () => {
  const sh = await openClaim(fixture());
  assert.strictEqual(sh.region('stop'), '<div data-cl-region="stop"></div>', 'no stopper may be drawn: ' + sh.region('stop'));
  assert.ok(sh.body.indexOf(W.t('clStopTitle')) < 0, '"Before it can go" with nothing in the way');
  const body = unesc(sh.body);
  ['RJ14 PB 8117', 'Tata Starbus', 'CH-77', 'EN-55', 'POL 123', 'New India', 'claims@newindia.example', 'Ramlal', 'RJ14 2010 77',
   'Hit the divider near Shahpura'].forEach((s) => assert.ok(body.indexOf(s) >= 0, s + ' is not on the claim'));
  assert.strictEqual(sh.nodes['.k-sheet-title'].textContent, W.t('clClaimTitle', { name: 'RJ14 PB 8117' }));
  assert.ok(/43 hours left/.test(sh.region('state')), 'the state line says the hours left: ' + sh.region('state'));
});

test('Send is aria-disabled until the stubbed claimPreview answers, then pressable, with the contract\'s control', async () => {
  const sh = await openClaim(fixture());
  assert.strictEqual(PREVIEWS.length, 1, 'the preview is asked once on open');
  assert.ok(/aria-disabled="true"/.test(sendTag(sh)), 'Send must wait for the preview: ' + sendTag(sh));
  assert.strictEqual(hintAfterSend(sh), W.t('clWhyChecking'));
  assert.strictEqual(tap(sh, 'clSend'), 'refused');
  // the handler's own floor: even called straight, nothing goes before the preview has answered
  sh.el.__kitActs.clSend({ args: undefined }, {});
  assert.strictEqual(SENDS.length, 0, 'claimSend was called before the preview answered');
  PREVIEWS[0].d.resolve(clone(OK_PREVIEW));
  await flush();
  assert.ok(!/aria-disabled="true"/.test(sendTag(sh)), 'the preview answered and Send is still off: ' + hintAfterSend(sh));
  assert.ok(/data-control="claim-send"/.test(sendTag(sh)));
  assert.ok(unesc(sh.actions()).indexOf('Send to New India (claims@newindia.example)') >= 0, 'Send names the insurer and the address');
  assert.ok(unesc(sh.region('mail')).indexOf(OK_PREVIEW.subject) >= 0, 'the mail part shows the server\'s subject');
});

test('one tap calls claimSend once, with (incidentId, draft, digest); a second tap while it is out is refused', async () => {
  const sh = await openClaim(fixture());
  PREVIEWS[0].d.resolve(clone(OK_PREVIEW));
  await flush();
  assert.strictEqual(tap(sh, 'clSend'), 'ran');
  await flush();
  assert.strictEqual(SENDS.length, 1);
  assert.strictEqual(SENDS[0].incId, 'i1');
  assert.strictEqual(SENDS[0].digest, 'dg-42', 'Send carries the digest of the mail that was shown');
  assert.deepStrictEqual(SENDS[0].draft, PREVIEWS[0].draft, 'the draft sent is the draft previewed');
  assert.ok(/aria-disabled="true"/.test(sendTag(sh)), 'Send stays off while the answer is out');
  assert.ok(unesc(sh.actions()).indexOf(W.t('clSending', { insurer: 'New India' })) >= 0, 'the button reads Sending');
  assert.strictEqual(tap(sh, 'clSend'), 'refused');
  sh.el.__kitActs.clSend({ args: undefined }, {});
  await flush();
  assert.strictEqual(SENDS.length, 1, 'claimSend went twice');
});

test('the sent state is drawn from the stub\'s answer, and nothing here writes a sent field', async () => {
  const sh = await openClaim(fixture());
  PREVIEWS[0].d.resolve(clone(OK_PREVIEW));
  await flush();
  tap(sh, 'clSend');
  await flush();
  SENDS[0].d.resolve({ ok: true, sent: true, claim: { id: 'cl-i1', incidentId: 'i1', sentAt: NOW + 60000, sentByName: 'Vajid From Server',
    sentTo: ['claims@answer.example'], sentCc: [], sentFrom: 'office@answer.example', sentSubject: 'Subject the server sent', sentAttached: ['Insurance paper'] } });
  await flush();
  const body = unesc(sh.body);
  ['claims@answer.example', 'Vajid From Server', 'Subject the server sent', 'office@answer.example', W.t('clStateSent')].forEach((s) =>
    assert.ok(body.indexOf(s) >= 0, s + ' is not on the sent claim'));
  assert.ok(body.indexOf('k-b-green') >= 0, 'a green badge');
  assert.ok(sh.view().indexOf('data-act="clSend"') < 0, 'no Send on a sent claim');
  assert.ok(body.indexOf('id="cl-claimno"') >= 0, 'the claim number field is there');
  assert.ok(!PUTS.some((p) => p[0] === 'claims' && p[1].sentAt), 'a sent field was written on the phone');
});

test('a refusal is said in this app\'s words and leaves the draft as it was', async () => {
  const sh = await openClaim(fixture());
  PREVIEWS[0].d.resolve(clone(OK_PREVIEW));
  await flush();
  tap(sh, 'clSend');
  await flush();
  SENDS[0].d.resolve({ ok: false, code: 'mail_not_set', error: 'SMTP_HOST missing' });
  await flush();
  assert.ok(unesc(sh.actions()).indexOf(W.t('clFailNoMail')) >= 0, 'the refusal is not drawn: ' + sh.actions());
  assert.ok(sh.actions().indexOf('SMTP_HOST') < 0, 'the server\'s English was drawn');
  assert.ok(!/aria-disabled="true"/.test(sendTag(sh)), 'Send is pressable again');
});

/* ============================================================================================== 2. the stoppers */

async function stopCase(edit) {
  const fx = fixture();
  edit(fx);
  return openClaim(fx);
}

test('no bus: the row, and its tap opens the bus picker over the live buses; the pick is kept on the draft', async () => {
  const realPicker = Kit.picker;
  let asked = null;
  const pick = deferred();
  Kit.picker = (o) => { asked = o; return pick; };
  try {
    const sh = await stopCase((fx) => { delete fx.incidents[0].busId; });
    const stop = unesc(sh.region('stop'));
    assert.ok(stop.indexOf(W.t('clStopNoBus')) >= 0, stop);
    assert.ok(/aria-disabled="true"/.test(sendTag(sh)));
    assert.strictEqual(tap(sh, 'clFixBus'), 'ran');
    assert.ok(asked && asked.title === W.t('clFixBus') && asked.search === true, 'the picker, titled Choose the bus, with search');
    assert.deepStrictEqual(asked.items.map((i) => i.id), ['b1', 'b2']);
    pick.resolve({ id: 'b1', title: 'RJ14 PB 8117' });
    await flush(10);
    const kept = PUTS.filter((p) => p[0] === 'claims').pop();
    assert.ok(kept && kept[1].busId === 'b1' && kept[1].id === Claim.claimIdOf('i1'), 'the pick is on the draft');
    assert.ok(!PUTS.some((p) => p[0] === 'incidents'), 'the incident is left as it was written');
    assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoBus')) < 0, 'the stopper went with the pick');
  } finally { Kit.picker = realPicker; }
});

test('no Insurance paper, and a paper with no number: the row opens busPaper for that bus\'s insurance', async () => {
  let sh = await stopCase((fx) => { fx.buses[0].docs = []; });
  assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoPaper', { reg: 'RJ14 PB 8117' })) >= 0, sh.region('stop'));
  assert.strictEqual(tap(sh, 'clFixPaper'), 'ran');
  assert.deepStrictEqual(sh.ctx.opens, [['busPaper', { busId: 'b1', kind: 'insurance' }]]);
  cleanup();
  sh = await stopCase((fx) => { fx.buses[0].docs[0].number = ''; });
  assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoNumber')) >= 0, sh.region('stop'));
  tap(sh, 'clFixPaper');
  assert.deepStrictEqual(sh.ctx.opens, [['busPaper', { busId: 'b1', kind: 'insurance' }]]);
});

test('no insurers: the row opens insurer with the policy and the way back', async () => {
  const sh = await stopCase((fx) => { fx.meta[0].insurers = []; fx.meta[0].policyInsurer = {}; });
  assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoInsurers')) >= 0, sh.region('stop'));
  tap(sh, 'clAddInsurer');
  assert.deepStrictEqual(sh.ctx.opens, [['insurer', { forPolicy: 'POL 123', back: 'i1' }]]);
});

test('not linked: the row has no tap and says Choose it below; the insurer select is drawn', async () => {
  const sh = await stopCase((fx) => { fx.meta[0].policyInsurer = {}; });
  const stop = unesc(sh.region('stop'));
  assert.ok(stop.indexOf(W.t('clStopNoInsurer', { policy: 'POL 123' })) >= 0, stop);
  assert.ok(stop.indexOf(W.t('clChooseBelow')) >= 0);
  assert.ok(stop.indexOf('data-act') < 0, 'not linked has no tap');
  assert.ok(/<select class="k-field-in" id="cl-ins">/.test(sh.region('to')), 'the select is missing');
  assert.strictEqual(hintAfterSend(sh), W.t('clWhyNoInsurer'));
});

test('choosing the insurer writes the link to meta/garage at once, and the stopper goes', async () => {
  const sh = await stopCase((fx) => { fx.meta[0].policyInsurer = {}; });
  sh.fire('change', Object.assign(node({ value: 'ins1' }), { id: 'cl-ins' }));
  await flush(10);
  const w = PUTS.filter((p) => p[0] === 'meta').pop();
  assert.ok(w && w[1].policyInsurer.POL123 === 'ins1', 'the link is not on the garage row');
  assert.ok(w[1].insurers.length === 1, 'the rest of the garage row was kept');
  assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoInsurer', { policy: 'POL 123' })) < 0, 'the stopper stayed');
});

test('no claim address: the row opens that insurer', async () => {
  const sh = await stopCase((fx) => { fx.meta[0].insurers[0].email = ''; });
  assert.ok(unesc(sh.region('stop')).indexOf(W.t('clStopNoAddress', { insurer: 'New India' })) >= 0, sh.region('stop'));
  tap(sh, 'clOpenInsurer');
  assert.deepStrictEqual(sh.ctx.opens, [['insurer', { id: 'ins1', back: 'i1' }]]);
});

test('an accident time later than now stops it, with no tap', async () => {
  const sh = await stopCase((fx) => { fx.incidents[0].at = NOW + 2 * H; });
  const stop = unesc(sh.region('stop'));
  assert.ok(stop.indexOf(W.t('clStopFuture')) >= 0, stop);
  assert.ok(stop.indexOf('data-act') < 0);
});

/* ============================================================================================== 3-5 */

test('the licence ticks are off by default and its picture is not loaded; the paper goes by default', async () => {
  const sh = await openClaim(fixture());
  const att = sh.region('att');
  assert.ok(/data-cl-tick="licFront"(?![^>]*checked)/.test(att), 'the licence front is ticked: ' + att);
  assert.ok(/data-cl-tick="licBack"(?![^>]*checked)/.test(att), 'the licence back is ticked');
  assert.ok(/data-cl-tick="paper"[^>]*checked/.test(att), 'the paper is not ticked');
  assert.ok(att.indexOf('lic-front.jpg') < 0 && att.indexOf('lic-back.jpg') < 0, 'a licence picture loads before it is ticked');
  assert.ok(att.indexOf('src="/uploads/pol.jpg"') >= 0, 'the paper thumbnail is a plain img');
  assert.ok(unesc(att).indexOf(W.t('clAttLicWhy')) >= 0);
  sh.fire('change', node({ getAttribute: (k) => (k === 'data-cl-tick' ? 'licFront' : null), checked: true }));
  assert.ok(sh.region('att').indexOf('lic-front.jpg') >= 0, 'ticked, the licence front loads');
});

test('offline: Send is disabled with "Needs a connection", and the server is not asked', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, configurable: true, writable: true });
  const sh = await openClaim(fixture());
  assert.strictEqual(PREVIEWS.length, 0, 'the preview was asked offline');
  assert.ok(/aria-disabled="true"/.test(sendTag(sh)));
  assert.ok(hintAfterSend(sh).indexOf('Needs a connection') === 0, 'the reason: ' + hintAfterSend(sh));
  assert.strictEqual(tap(sh, 'clSend'), 'refused');
  assert.ok(unesc(sh.region('mail')).indexOf(W.t('clMailOffline')) >= 0);
});

/* 16 Dec review, finding 4: a refused preview left Send off with no way to ask again but closing the claim */
test('a preview the server refuses: Send off with its reason and a "Try again" that asks again; it goes once the answer comes', async () => {
  const sh = await openClaim(fixture());
  assert.ok(sh.actions().indexOf('data-act="clAskAgain"') < 0, 'Try again before anything failed');
  PREVIEWS[0].d.resolve({ ok: false, code: 'server_error' });
  await flush();
  assert.ok(/aria-disabled="true"/.test(sendTag(sh)));
  assert.strictEqual(hintAfterSend(sh), W.t('clWhyNoPreview'));
  assert.ok(sh.actions().indexOf('data-act="clAskAgain"') >= 0, 'no Try again under a failed preview: ' + sh.actions());
  assert.ok(sh.actions().indexOf('>' + W.t('clAskAgain') + '<') >= 0, 'it says Try again');
  assert.strictEqual(tap(sh, 'clAskAgain'), 'ran');
  assert.strictEqual(PREVIEWS.length, 2, 'Try again did not ask the server again');
  PREVIEWS[1].d.resolve(clone(OK_PREVIEW));
  await flush();
  assert.ok(!/aria-disabled="true"/.test(sendTag(sh)), 'Send is still off after the second answer: ' + hintAfterSend(sh));
  assert.ok(sh.actions().indexOf('data-act="clAskAgain"') < 0, 'Try again stays after the preview came');
});

test('the draft is v2\'s: a draft kept by v2 opens here, and what is typed is kept under the same key', async () => {
  const fx = fixture();
  fx.claims = [{ id: Claim.claimIdOf('i1'), incidentId: 'i1', driverId: 'd1', place: 'NH 48, from the v2 sheet', updatedAt: NOW - H }];
  const sh = await openClaim(fx);
  assert.ok(unesc(sh.body).indexOf('value="NH 48, from the v2 sheet"') >= 0, 'v2\'s draft is not on the claim');
  assert.ok(PREVIEWS[0].draft.place === 'NH 48, from the v2 sheet', 'the preview is asked for the kept draft');
  sh.fire('input', sh.field('cl-place', 'NH 48 near Shahpura'));
  assert.ok(/aria-disabled="true"/.test(sendTag(sh)), 'a change takes Send off until the next preview');
  assert.strictEqual(PUTS.length, 0, 'kept on every key, not at most every half second');
  await sleep(650);
  const kept = PUTS.filter((p) => p[0] === 'claims');
  assert.strictEqual(kept.length, 1);
  assert.strictEqual(kept[0][1].id, 'cl-i1');
  assert.strictEqual(kept[0][1].place, 'NH 48 near Shahpura');
  assert.strictEqual(kept[0][1].createdAt, undefined, 'v2\'s record was replaced, not added to');
  assert.ok(/k-foot/.test(sh.region('state')) && unesc(sh.region('state')).indexOf('Draft kept on this phone') >= 0, 'the kept line');
  await sleep(400);
  assert.strictEqual(PREVIEWS.length, 2, 'the preview is asked again after the change');
  assert.strictEqual(PREVIEWS[1].draft.place, 'NH 48 near Shahpura');
});

/* ============================================================================================== 6 */

test('told another way: chips, then Save writes the told fields as v2 does', async () => {
  setDb(fixture());
  const ctx = ctxFor('supervisor', { id: 'u-sup', role: 'supervisor' });
  const sh = openSheet('claimTold', { incidentId: 'i1' }, ctx);
  assert.strictEqual(sh.spec.detent, 'medium');
  assert.strictEqual(tap(sh, 'clToldSave'), 'refused', 'Save before "how" is chosen');
  sh.field('cl-tdate', '2026-12-09'); sh.field('cl-ttime', '09:30'); sh.field('cl-ref', 'Call 7781');
  tap(sh, 'clHow', 'phone');
  assert.strictEqual(tap(sh, 'clToldSave'), 'ran');
  await flush(10);
  const w = PUTS.filter((p) => p[0] === 'claims').pop();
  assert.ok(w, 'nothing written');
  assert.strictEqual(w[1].id, 'cl-i1');
  assert.strictEqual(w[1].toldHow, 'phone');
  assert.strictEqual(w[1].toldRef, 'Call 7781');
  assert.strictEqual(w[1].toldOtherWayAt, Date.parse('2026-12-09T09:30:00'));
  assert.strictEqual(w[1].toldOtherWayBy, 'u-sup');
  assert.strictEqual(w[1].busId, 'b1');
  assert.ok(sh.closed, 'back to the claim on save');
});

test('a new insurer from a claim: Claim.insurerRecord written into the garage row, and the policy linked to it', async () => {
  const fx = fixture();
  fx.meta[0].insurers = []; fx.meta[0].policyInsurer = {}; fx.meta[0].name = 'Mahalaxmi Garage';
  setDb(fx);
  const sh = openSheet('insurer', { forPolicy: 'POL 123', back: 'i1' }, ctxFor('owner'));
  sh.field('cl-iname', 'United India'); sh.field('cl-imail', 'bad address'); sh.field('cl-icc', ''); sh.field('cl-ihours', '24');
  sh.fire('input', {});
  assert.strictEqual(tap(sh, 'clInsSave'), 'refused', 'a bad address is refused');
  assert.ok(sh.nodes['.k-sheet-act .k-hint'].textContent.indexOf('bad address') >= 0, 'the reason names it');
  sh.field('cl-imail', 'motor.claims@uiic.example');
  sh.fire('input', {});
  assert.strictEqual(tap(sh, 'clInsSave'), 'ran');
  await flush(10);
  const g = PUTS.filter((p) => p[0] === 'meta').pop()[1];
  assert.strictEqual(g.name, 'Mahalaxmi Garage', 'the rest of the garage row was lost');
  assert.strictEqual(g.insurers.length, 1);
  assert.deepStrictEqual(g.insurers[0], Claim.insurerRecord({ id: g.insurers[0].id }, { name: 'United India', email: 'motor.claims@uiic.example', cc: '', hours: '24' }));
  assert.strictEqual(g.policyInsurer.POL123, g.insurers[0].id);
  assert.ok(sh.closed);
});

test('a role without logIncident gets the locked body; garageSetup guards the insurer sheet', () => {
  setDb(fixture());
  const s = SHEETS.claim({ incidentId: 'i1' }, ctxFor('store'));
  assert.ok(s.body.indexOf(W.t('shNoOpen')) >= 0 && !s.onOpen, 'the store opened a claim');
  assert.ok(SHEETS.insurer({}, ctxFor('mechanic')).body.indexOf(W.t('shNoOpen')) >= 0);
  assert.ok(SHEETS.claimTold({ incidentId: 'i1' }, ctxFor('driver')).body.indexOf(W.t('shNoOpen')) >= 0);
});

/* ============================================================================================== 7. the exports */

test('inboxItems: Claim.attentionItems in this file\'s words, late by the hours late, waiting by the hours since', () => {
  const fx = fixture();
  fx.incidents.push({ id: 'i2', type: 'accident', driverId: 'd1', at: NOW - 60 * H });
  fx.incidents.push({ id: 'i3', type: 'breakdown', driverId: 'd1', busId: 'b1', at: NOW - H });
  fx.claims = [{ id: 'cl-i9', incidentId: 'i9', sentAt: NOW }];
  const read = (s) => fx[s] || [];
  const items = NC.inboxItems(read, NOW);
  assert.strictEqual(items.length, 2, 'one row per untold accident');
  const a = items.filter((x) => x.incidentId === 'i1')[0], b = items.filter((x) => x.incidentId === 'i2')[0];
  assert.deepStrictEqual(Object.keys(a).sort(), ['basis', 'driverId', 'facts', 'hours', 'incidentId', 'late', 'title', 'why']);
  assert.strictEqual(a.late, false);
  assert.ok(Math.abs(a.basis - 5) < 1e-9, 'waiting: the hours since the accident');
  assert.strictEqual(a.hours, 43);
  assert.strictEqual(a.title, 'Accident: RJ14 PB 8117');
  assert.strictEqual(a.why, 'Ramlal. Insurer not told, 43 hours left.');
  assert.deepStrictEqual(a.facts, [{ word: 'clFactBus', value: 'RJ14 PB 8117' }, { word: 'clFactDriver', value: 'Ramlal' }, { word: 'clInsurer', value: 'New India' }]);
  assert.strictEqual(b.late, true);
  assert.strictEqual(b.basis, 12, 'late: the hours late');
  assert.strictEqual(b.title, W.t('clRowNoBus'));
  assert.strictEqual(b.why, 'Ramlal. Insurer not told, 12 hours late.');
});

test('untoldFor: the newest untold accident of that person only, or null', () => {
  const fx = fixture();
  fx.incidents.push({ id: 'i0', type: 'accident', driverId: 'd1', busId: 'b1', at: NOW - 70 * H });
  const read = (s) => fx[s] || [];
  assert.deepStrictEqual(NC.untoldFor(read, 'd1', NOW), { incidentId: 'i1', late: false, sub: 'Not told, 43 hours left' });
  assert.strictEqual(NC.untoldFor(read, 'd9', NOW), null);
  fx.claims = [{ id: 'cl-i1', incidentId: 'i1', toldOtherWayAt: NOW - H }];
  assert.deepStrictEqual(NC.untoldFor(read, 'd1', NOW), { incidentId: 'i0', late: true, sub: 'Not told, 22 hours late' });
});

test('hoursWords: Claim.hoursWords with this file\'s 1 / N words', () => {
  assert.strictEqual(NC.hoursWords(Claim.hours(NOW - 47 * H, 48, NOW)), '1 hour left');
  assert.strictEqual(NC.hoursWords(Claim.hours(NOW - 10 * H, 48, NOW)), '38 hours left');
  assert.strictEqual(NC.hoursWords(Claim.hours(NOW - 47.5 * H, 48, NOW)), W.t('clUnderHour'));
  assert.strictEqual(NC.hoursWords(Claim.hours(NOW - 48.5 * H, 48, NOW)), '1 hour late');
  assert.strictEqual(NC.hoursWords(Claim.hours(NOW - 51 * H, 48, NOW)), '3 hours late');
  assert.strictEqual(NC.hoursWords(null), '');
});

test('claim.js loads in node without root.Claim (test_next_caps loads every sheet), and then gives no rows', () => {
  const src = [
    "global.W = require('./next/words.js'); global.Icon = require('./next/icons.js'); global.Kit = require('./next/kit.js');",
    "global.Caps = require('./v2/caps.js'); global.S = { user: null, cache: {} }; global.App = require('./next/app.js');",
    "require('./next/sheets/changelog.js'); const N = require('./next/sheets/claim.js');",
    "process.stdout.write(JSON.stringify([N.inboxItems(() => [{ id: 'x', type: 'accident' }], 0), N.untoldFor(() => [], 'd1', 0), typeof global.Claim]));"
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', src], { cwd: ROOT, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.stdout, '[[],null,"undefined"]');
});

/* ============================================================================================== 8. words and controls */

test('the claim sheet\'s control is the contract\'s, and the three sheets are registered with their labels', () => {
  assert.deepStrictEqual(App.controls().claim, { sendClaim: { id: 'claim-send', where: 'sheet:claim' } });
  ['claim', 'claimTold', 'insurer'].forEach((n) => {
    assert.strictEqual(typeof SHEETS[n], 'function', n + ' is not a sheet');
    const l = W.all()['adPl_' + n];
    assert.ok(l && l.en && l.hi, 'adPl_' + n + ' has no label');
  });
});

test('every cl word has English and Hindi, the contract\'s words are there, and nothing has an emoji', () => {
  const all = W.all();
  const mine = Object.keys(NC.WORDS);
  ['clOffer', 'clRowT', 'clRowNoBus', 'clRowWhy', 'clRowWhyLate', 'clPersonRow', 'clPersonNotTold', 'clLink', 'clInsurers',
   'clHoursLeft1', 'clHoursLeftN', 'clHoursLate1', 'clHoursLateN', 'clUnderHour'].forEach((id) => assert.ok(mine.indexOf(id) >= 0, id + ' missing'));
  mine.forEach((id) => {
    const w = NC.WORDS[id];
    assert.ok(typeof w.en === 'string' && w.en && typeof w.hi === 'string' && w.hi, id + ' has no Hindi');
    assert.deepStrictEqual(all[id], { en: w.en, hi: w.hi }, id + ' is not what W holds');
    [w.en, w.hi].forEach((s) => {
      for (const ch of s) {
        const cp = ch.codePointAt(0);
        assert.ok(!(cp >= 0x1F000 || (cp >= 0x2600 && cp <= 0x27BF) || cp === 0xFE0F), id + ' carries an emoji or symbol: ' + ch);
      }
    });
  });
  // every v2 claim word has its cl copy (a word v2 adds later shows up here)
  const v2src = require('fs').readFileSync(path.join(V2, 'ui', 'claims.js'), 'utf8');
  const v2ids = (v2src.slice(v2src.indexOf('var WORDS = {'), v2src.indexOf('\n  };', v2src.indexOf('var WORDS = {'))).match(/^ {4}(pc|me)[A-Za-z]+(?=:)/gm) || []).map((s) => s.trim());
  assert.ok(v2ids.length > 150, 'read too few v2 words: ' + v2ids.length);
  const missing = v2ids.filter((id) => { const r = 'cl' + id.slice(2); return id !== 'pcTitle' && !all[r] && !all[r + '1']; });
  assert.deepStrictEqual(missing, []);
});

runAll();
