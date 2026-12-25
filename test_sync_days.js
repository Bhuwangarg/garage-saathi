/* Days on a bad line: several people on the same records, drawn from fixed seeds, and nothing anybody changed goes missing.
 * Run: node test_sync_days.js         (no browser; exits non-zero on any failure)
 *
 * test_sync_sendings.js holds the cases somebody thought of. This one draws them: every day is a seed, and in it people
 * save, put back, make cards, run and decide gate checks, open the app in two tabs, close it, lose the signal, lose the
 * answer to what they sent, or have it land after they gave it up, on clocks that are hours off. At the end every line
 * is good again, everything is sent, and three things must hold:
 *
 *   ONE COPY       every device holds what the server holds, and owes nothing
 *   THE LAST WORD  a field has the value of the last change of it to reach the server: a change counts once, when it
 *                  first gets there; one sent again does not come back over somebody's later one; a value put back to
 *                  where the server never saw it leave counts for nothing
 *   NOBODY GUESSES a change that did not go through is told to the one who made it, and nobody is told of one that did
 *
 * What a day is made of is its kind (KINDS): fields only one person changes, fields two change, cards made on the phone,
 * a gate check with its sendings and decisions, a change the server refuses, two tabs of one person, the office's papers.
 *
 * The devices are the sync engine's own files against the real server on a clock the days move (sync_days_kit.js).
 *
 * Env: SYNCDAYS_PORT (scripts/run-tests.py gives it one), SYNCDAYS_SERVER and SYNCDAYS_CLIENT (another tree, for its
 * server or its v2/), SYNCDAYS_ONLY (a pattern of day kinds), SYNCDAYS_FROM and SYNCDAYS_COUNT (other seeds, more of
 * them: with a SYNCDAYS_FROM those alone), SYNCDAYS_LOG=1 (every push and its answer), SYNCDAYS_TRACE=1 (what happened on a bad day, from its start). */
'use strict';
const kit = require('./sync_days_kit.js');
const { same, clone, rng } = kit;
const K = kit({ prefix: 'SYNCDAYS' });
const J = (v) => (v === undefined ? '(none)' : JSON.stringify(v));
/* A field's value in a record. 'docs/license' is one paper of a crew member's: people change different ones, and each is a field of its own here. */
const val = (rec, f) => f.split('/').reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), rec);
const brief = (items) => ITEMS.filter((k) => items[k]).map((k) => k + (items[k].ok ? ' ok' : ' FAILED') + ' (' + (items[k].photo || items[k].note).replace(/\D/g, '') + ')').join(', ');

const CARD = { busId: 'b1', problem: 'Clutch', priority: 'normal', status: 'in-progress', remark: '', notes: '', assignees: [{ userId: 'u-m1' }], assignedTo: 'u-m1',
  labourHours: 0, partRequests: [], beforePhotos: ['/uploads/b.jpg'], afterPhotos: ['/uploads/a.jpg'] };
const FIXTURE = [
  ['buses', 'b1', { regNo: 'XX00 SY 0001', company: 'Test Travels', model: 'Test Coach', color: 'white', odometer: 1000 }],
  ['buses', 'b2', { regNo: 'XX00 SY 0002', company: 'Test Travels', model: 'Test Coach', odometer: 2000 }],
  ['drivers', 'c1', { name: 'Driver One', userId: 'd-one', busId: 'b1', status: 'active', docs: { license: { number: 'L', expiry: 1 }, police: { expiry: 1 }, medical: { expiry: 1 } } }],
  ['jobcards', 'j1', CARD],
  ['jobcards', 'j2', Object.assign({}, CARD, { problem: 'Brakes' })],
  ['parts', 'p1', { name: 'Clutch plate', partNo: 'SY-1', unit: 'pc', qty: 10, minQty: 2, unitCost: 500, rack: 'A1' }],
  ['breakdowns', 'bd1', { busId: 'b1', problem: 'Fan belt', place: 'On the road', odometer: null, downtimeHours: null, towed: false, jobId: '' }],
  ['vendors', 'v1', { name: 'Test Spares', phone: '1', city: '', gstin: '', notes: '' }],
  ['purchases', 'pb1', { supplier: 'Test Spares', vendorId: 'v1', billNo: 'T-1', amount: 1000, paymentStatus: 'pending', billPhoto: '' }],
];
const CREWS = [[{ userId: 'u-m1' }], [{ userId: 'u-m2' }], [{ userId: 'u-m1' }, { userId: 'u-m2' }]];
const ITEMS = ['ac', 'blankets', 'cabin', 'charging', 'water', 'tyres', 'fuel', 'papers', 'safety', 'uniform'];
/* Fields one person changes and nobody else: [store, id, field, values]. */
const OWN = {
  'u-sup': [['jobcards', 'j1', 'priority', ['normal', 'high', 'urgent']], ['jobcards', 'j1', 'assignees', CREWS], ['buses', 'b1', 'odoBroken', [true, false, undefined]],
    ['drivers', 'c1', 'busId', ['b1', 'b2', '']], ['jobcards', 'j2', 'vendorNote', ['x', 'y', undefined]]],
  'u-own': [['jobcards', 'j1', 'remark', ['', 'see me', 'before Friday']], ['jobcards', 'j2', 'priority', ['normal', 'high']], ['buses', 'b1', 'model', ['Test Coach', 'Test Coach 2', '']],
    ['drivers', 'c1', 'phone2', ['1', '2', undefined]], ['parts', 'p1', 'minQty', [1, 2, 3]]],
  'u-sup2': [['jobcards', 'j1', 'notes', ['', 'n1', 'n2']], ['jobcards', 'j2', 'remark', ['', 'r1']], ['buses', 'b1', 'color', ['white', 'blue']], ['drivers', 'c1', 'status', ['active', 'leave']]],
};
/* On a day with refusals: a mechanic may not close a job, nor write on a card the supervisor has taken them off. */
const CARDS = {
  'u-m1': [['jobcards', 'j1', 'mechNote', ['', 'm1', 'm2']], ['jobcards', 'j2', 'mechNote', ['', 'm1', 'm2']], ['jobcards', 'j1', 'status', ['in-progress', 'done']], ['jobcards', 'j2', 'status', ['in-progress', 'done']]],
  'u-sup': [['jobcards', 'j1', 'assignees', CREWS], ['jobcards', 'j2', 'assignees', CREWS], ['jobcards', 'j1', 'priority', ['normal', 'high', 'urgent']]],
  'u-own': [['jobcards', 'j1', 'remark', ['', 'see me', 'before Friday']], ['jobcards', 'j2', 'remark', ['', 'r1']], ['jobcards', 'j2', 'priority', ['normal', 'high']]],
};
/* The office's papers: a breakdown one of them makes the job card for while another writes the hours off the road, a
 * supplier's phone and GST number, a bill marked paid while its photo goes up, a driver's papers put right by each. */
const PAPERS = {
  'u-sup': [['breakdowns', 'bd1', 'jobId', ['', 'j1', 'j2']], ['vendors', 'v1', 'phone', ['1', '2', '3']], ['purchases', 'pb1', 'billPhoto', ['', '/uploads/p1.jpg', '/uploads/p2.jpg']],
    ['drivers', 'c1', 'docs/license', [{ number: 'L', expiry: 1 }, { number: 'L', expiry: 2 }, { number: 'L-2', expiry: 3 }]]],
  'u-own': [['breakdowns', 'bd1', 'downtimeHours', [null, 2, 5]], ['vendors', 'v1', 'gstin', ['', '08AAAAA0000A1Z5']], ['purchases', 'pb1', 'paymentStatus', ['pending', 'paid']],
    ['drivers', 'c1', 'docs/police', [{ expiry: 1 }, { expiry: 2 }, { expiry: 3, photo: '/uploads/v.jpg' }]]],
  'u-sup2': [['breakdowns', 'bd1', 'place', ['On the road', 'Beawar', 'Kishangarh']], ['vendors', 'v1', 'notes', ['', 'closed on Sunday']], ['purchases', 'pb1', 'billNo', ['T-1', 'T-01']],
    ['drivers', 'c1', 'docs/medical', [{ expiry: 1 }, { expiry: 2 }]], ['drivers', 'c1', 'docs/aadhaar', [{ number: '1' }, { number: '2' }]]],
};
/* Fields any of them changes. Every value typed is a new one, so that whose it was can be read off the record. */
const BOTH = [['jobcards', 'j1', 'problem'], ['jobcards', 'j2', 'notes'], ['jobcards', 'j2', 'problem'], ['drivers', 'c1', 'alias'], ['buses', 'b1', 'model'], ['jobcards', 'j1', 'towNote']];
const MADE = ['problem', 'priority', 'remark', 'towNote'];

/* ---- what the server should hold ---------------------------------------------------------------------------------
 * `vals` are the values a field may have, the last change of it to reach the server deciding; more than one only where
 * a value put back crossed a copy that came down, and either reading of it is right. */
class Book {
  constructor() { this.fields = new Map(); this.made = new Set(); this.bad = []; }
  field(k, start) { if (!this.fields.has(k)) this.fields.set(k, { vals: [start], by: {} }); return this.fields.get(k); }
  /* `who` changed field `k` from `was` to `v`, on a copy the server stamped `base`. */
  change(k, who, was, v, base, n) {
    const f = this.field(k, was), mine = f.by[who] || (f.by[who] = { ops: [], seen: -1, from: undefined, chain: [] });
    if (!mine.chain.length) { mine.from = was; mine.base = base; }
    mine.ops.push({ v: clone(v), n });
    mine.chain.push(mine.ops.length - 1);
  }
  /* The server took a record from `who`: `data` as it went, read when `n` changes had been made. `fresh`: it had none. */
  took(key, who, data, base, n, fresh) {
    for (const [k, f] of this.fields) {
      if (k.slice(0, key.length + 1) !== key + '|') continue;
      const name = k.slice(key.length + 1), mine = f.by[who];
      if (!mine) { if (fresh) f.vals = [clone(val(data, name))]; continue; }
      let i = mine.ops.length - 1;
      while (i >= 0 && mine.ops[i].n > n) i--;                       // made after the record was read
      if (i < 0 || i <= mine.seen) { if (fresh) f.vals = [clone(val(data, name))]; continue; }
      const back = !fresh && same(mine.ops[i].v, mine.from) && mine.chain.indexOf(i) >= 0;
      if (!same(val(data, name), mine.ops[i].v)) {
        if (!back) this.bad.push('SENT WITHOUT IT ' + k + ': ' + who + ' set ' + J(mine.ops[i].v) + ', and what went says ' + J(val(data, name)));
        continue;
      }
      if (!back) f.vals = [clone(val(data, name))];
      else if (mine.base !== base) f.vals = f.vals.concat([clone(val(data, name))]);
      mine.seen = i;
      mine.chain = mine.chain.filter((x) => x > i);                  // what they do next is a change of what the server has now
      if (!back) mine.from = clone(val(data, name));
      mine.base = undefined;
    }
  }
  /* `who` threw away what they had changed of a record and the server had not taken; the names of its fields. */
  drop(key, who) {
    const out = [];
    for (const [k, f] of this.fields) {
      const mine = k.slice(0, key.length + 1) === key + '|' && f.by[who];
      if (!mine) continue;
      if (mine.seen < mine.ops.length - 1) out.push(k.slice(key.length + 1));
      mine.seen = mine.ops.length - 1;
      mine.chain = [];
    }
    return out;
  }
  /* What was never sent, though it was a change. */
  unsent() {
    const out = [];
    for (const [k, f] of this.fields) {
      for (const who of Object.keys(f.by)) {
        const mine = f.by[who], last = mine.ops.length - 1;
        if (last <= mine.seen) continue;
        if (same(mine.ops[last].v, mine.from)) continue;             // put back before the server saw any of it
        out.push('NEVER SENT ' + k + ': ' + who + ' set ' + J(mine.ops[last].v));
      }
    }
    return out;
  }
}

/* ---- a day ------------------------------------------------------------------------------------------------------- */
async function day(kind, seed) {
  const R = rng(seed), pick = (a) => a[Math.floor(R() * a.length)], chance = (p) => R() < p;
  const w = await K.world();
  await w.seed('u-own', FIXTURE);
  const book = new Book(), trace = [], people = PEOPLE[kind] ? PEOPLE[kind](seed) : ['u-sup', 'u-own', 'u-sup2'], tabs = {}, stamps = new Map();
  const runner = kind === 'gate' ? people[2] : null, checks = new Map();       // who runs the gate checks, and each one: { last, given }
  const said = (x) => trace.push(((w.t - T0) / 1000).toFixed(1) + ' ' + x);
  let T0 = w.t, n = 0, made = 0;
  const lat = () => (chance(0.05) ? 3000 + R() * 9000 : chance(0.02) ? 16000 + R() * 20000 : 50 + R() * 700);
  /* A device, listened to: how many changes had been made when a push was read, and what the server made of it. */
  function hear(d) {
    const read = new Map();
    d.onSend = (body) => { read.set(body.records, n); return null; };
    d.onTaken = async (e) => {
      const at = read.get(e.records);
      if (e.status !== 200) return;
      for (const r of e.records) {
        const key = r.store + '|' + r.id;
        if (e.took.indexOf(key) < 0) continue;
        const fresh = book.made.has(key) && !stamps.has(key);
        book.took(key, d.uid, r.data, r.base, at, fresh);
        if (book.made.has(key)) stamps.set(key, 1);
        const now = await w.data(r.store, r.id);
        if (r.store === 'gatechecks') counted(r.id, now);
        for (const [k, f] of book.fields) {
          if (k.slice(0, key.length + 1) !== key + '|' || f.wrong) continue;
          const name = k.slice(key.length + 1);
          if (f.vals.some((v) => same(v, val(now, name)))) continue;
          f.wrong = true;
          book.bad.push('LOST ' + k + ' at ' + ((w.t - T0) / 1000).toFixed(1) + ': the server has ' + J(val(now, name)) + ' after ' + d.name + '\'s push, not ' + f.vals.map(J).join(' or '));
        }
      }
    };
    return d;
  }
  /* A go or a hold counts for the sending it was given on: the items its author saw are the ones it answers. */
  function counted(id, now) {
    const on = [now.decision].concat(now.pastDecisions).filter(Boolean);
    for (const g of checks.get(id).given) {
      if (g.on || !on.some((x) => x.by === g.who && x.reason === g.reason)) continue;
      g.on = true;
      if (!same(g.saw, now.items)) book.bad.push('A GO OR A HOLD FOR ANOTHER SENDING: ' + g.who + ' answered ' + brief(g.saw) + ', and it stands on ' + brief(now.items));
    }
  }
  for (const p of people) tabs[p] = [hear(await w.open(p, { skew: pick([0, 0, 3 * 3600e3, -2 * 3600e3, 20e3, -20e3]), up: lat, down: lat, random: rng(seed * 31 + people.indexOf(p)) }))];
  await w.run(15000);
  T0 = w.t;
  const save = async (p, store, id, f, v) => {
    const d = pick(tabs[p]), cur = await d.DB.get(store, id);
    if (!cur || same(val(cur, f), v)) return;
    const snap = await d.DB._rawGet('outboxbase', store + '|' + id);
    n++;
    book.change(store + '|' + id + '|' + f, p, clone(val(cur, f)), v, snap ? snap.baseAt : cur.updatedAt, n);
    const [top, paper] = f.split('/');
    await d.save(store, id, { [top]: paper ? Object.assign({}, cur[top], { [paper]: v }) : v });
    said(d.name + ' ' + store + '|' + id + '.' + f + ' = ' + J(v) + (d.online ? '' : ' (no signal)'));
  };
  const shared = BOTH.slice();
  const act = {
    async own(p) {
      const mine = (kind === 'refused' ? CARDS : kind === 'papers' ? PAPERS : OWN)[p] || [];
      const [store, id, f, vals] = pick(mine.filter((o) => kind !== 'gate' || o[2] !== 'busId')) || [];      // a gate check is for the driver's own bus
      if (store) await save(p, store, id, f, pick(vals));
    },
    async same(p) {
      const [store, id, f] = pick(shared), d = tabs[p][0], cur = await d.DB.get(store, id);
      if (!cur) return;
      // Something new, or back to what they saw there before their last change.
      const b = book.fields.get(store + '|' + id + '|' + f), mine = b && b.by[p];
      await save(p, store, id, f, mine && mine.was !== undefined && chance(0.4) ? mine.was : p.slice(2) + ' ' + (n + 1));
      const after = book.fields.get(store + '|' + id + '|' + f);
      if (after && after.by[p] && !same(cur[f], after.by[p].was)) after.by[p].was = clone(cur[f]) === undefined ? '' : clone(cur[f]);
    },
    async made(p) {
      if (made >= 3) return act.same(p);
      const id = 'm' + (++made), d = pick(tabs[p]), data = Object.assign({}, CARD, { problem: 'made by ' + p });
      n++;
      book.made.add('jobcards|' + id);
      for (const f of MADE) { book.change('jobcards|' + id + '|' + f, p, undefined, data[f], 0, n); shared.push(['jobcards', id, f]); }
      await d.make('jobcards', id, data);
      said(d.name + ' makes jobcards|' + id + (d.online ? '' : ' (no signal)'));
    },
    /* Gate checks of one bus, one after the other: whoever runs them answers ten items and sends the check, the office
     * lets the bus go or holds it, and after a hold the check is gone over and sent again. */
    async gate(p) {
      const d = pick(tabs[p]), no = d.online ? '' : ' (no signal)';
      n++;
      if (p !== runner) {
        const waiting = [];
        for (const id of checks.keys()) { const c = await d.DB.get('gatechecks', id); if (c && c.status === 'awaiting') waiting.push(c); }
        const c = pick(waiting);
        if (!c) return act.own(p);
        const go = chance(0.3), reason = p + ' ' + n;
        checks.get(c.id).given.push({ who: p, reason, saw: clone(c.items), on: false });
        await d.save('gatechecks', c.id, { status: go ? 'approved' : 'held', decision: { reason } });
        said(d.name + (go ? ' lets ' + c.id + ' go' : ' holds ' + c.id) + ': ' + reason + ', on the sending of ' + c.sentAt + no);
        return;
      }
      const id = 'g' + checks.size, c = checks.size ? await d.DB.get('gatechecks', id) : null;
      if (checks.size && !c) return;
      if (!c || c.status === 'approved' || c.status === 'released') {
        const next = 'g' + (checks.size + 1);
        checks.set(next, { last: { status: 'open', items: {} }, given: [] });
        await d.make('gatechecks', next, { busId: 'b1', regNo: 'XX00 SY 0001', driverId: 'c1', driverName: 'Driver One', date: '2026-12-22', selfie: '/uploads/s.jpg', startedAt: w.t, status: 'open', items: {} });
        said(d.name + ' starts ' + next + no);
        return;
      }
      if (c.status !== 'open' && c.status !== 'held') return;
      const items = clone(c.items || {}), left = ITEMS.filter((k) => !items[k]), answer = () => (chance(0.8) ? { ok: true, photo: '/uploads/' + n + '.jpg' } : { ok: false, note: 'worn ' + n });
      let status = 'open';                                              // an answer changed on a held check opens it again
      if (left.length) left.slice(0, chance(0.8) ? left.length : 4).forEach((k) => { items[k] = answer(); });
      else if (chance(0.4)) items[pick(ITEMS)] = answer();
      else status = ITEMS.some((k) => !items[k].ok) ? 'awaiting' : 'released';
      await d.save('gatechecks', id, status === 'open' ? { items, status } : { status });
      checks.get(id).last = { status, items };
      said(d.name + (status === 'open' ? ' answers ' + id + ' ' + brief(items) : status === 'awaiting' ? ' sends ' + id + ' to the office' : ' lets ' + id + ' go, all passed') + no);
    },
    /* A change the server does not take, and what its author does about it: sends it again, or throws it away. */
    async refused(p) {
      if (p !== 'u-m1') return act.own(p);
      const d = pick(tabs[p]), key = pick(d.Sync.refused().map((r) => r.key));
      if (!key || chance(0.6)) return act.own(p);
      if (chance(0.5)) { d.Sync.retry(key); said(d.name + ' sends ' + key + ' again'); return; }
      await d.Sync.discard(key);
      said(d.name + ' throws away what they changed of ' + key + ': ' + book.drop(key, p));
    },
  };
  const often = PEOPLE[kind] ? people[2] : null;             // whoever runs the checks, or is refused, does the most
  const twice = kind === 'tabs' || (!!often && seed % 3 === 0);                 // a person may open the app in a second tab
  const steps = (often ? 30 : 14) + Math.floor(R() * 20);
  for (let i = 0; i < steps; i++) {
    const p = often && chance(0.4) ? often : pick(people), x = R(), here = tabs[p], d = pick(here);
    if (x < 0.62) await act[pick(KINDS[kind])](p);
    else if (x < 0.77) { const on = !here[0].online; here.forEach((t) => { t.online = on; if (on) t.fire('online'); }); said(p + (on ? ' has signal' : ' has no signal')); }
    else if (x < 0.85) { d.loseAnswer = 1; said(d.name + ' loses the answer to its next push'); }
    else if (x < 0.88) { d.neverArrives = 1; said(d.name + '\'s next push never arrives'); }
    else if (x < 0.95) {
      const k = here.indexOf(d);
      if (twice && here.length < 2) { here.push(hear(await d.tab({ name: p + ' (2)' }))); said(p + ' opens a second tab'); }
      else if (twice && chance(0.6)) { here.splice(k, 1); d.close(); said(d.name + ' is closed'); }
      else { here[k] = hear(await d.again({ name: d.name })); said(d.name + ' is closed and opened again'); }
    } else if (chance(0.4)) { const skew = pick([0, 3 * 3600e3, -2 * 3600e3]); here.forEach((t) => { t.skew = skew; }); said(p + '\'s clock is ' + skew / 3600e3 + ' h off'); }
    await w.run(pick([300, 1200, 2500, 5000, 9000, 20000]));
  }
  said('every line is good again');
  const devs = [].concat(...people.map((p) => tabs[p]));
  await w.settle(devs);
  const bad = book.bad, holds = (d, store) => (d.uid === 'u-m1' ? store === 'jobcards' : d.uid === 'd-one' ? store === 'gatechecks' : true);
  /* What was refused is on its author's list, told, with everybody else's changes under it; and thrown away, it is gone. */
  for (const p of people) {
    for (const key of new Set([].concat(...tabs[p].map((d) => d.Sync.refused().map((r) => r.key))))) {
      const [store, id] = key.split('|'), theirs = book.drop(key, p).concat(store === 'gatechecks' ? ['status', 'decision'] : []);
      if (!tabs[p][0].told.length) bad.push('NOT TOLD ' + p + ' ' + key);
      for (const d of tabs[p]) {
        const behind = (await K.differs(d, store, id)).filter((x) => theirs.indexOf(x.slice(0, x.indexOf(':'))) < 0);
        if (behind.length) bad.push('BEHIND ' + key + ' ' + behind.join(', '));
      }
      for (const d of tabs[p]) await d.Sync.discard(key);
    }
  }
  if (kind === 'refused' || kind === 'gate') await w.settle(devs);
  bad.push(...book.unsent());
  const all = FIXTURE.map((r) => r[0] + '|' + r[1]).concat([...book.made], [...checks.keys()].map((id) => 'gatechecks|' + id));
  for (const [id, c] of checks) {
    const row = await w.data('gatechecks', id);
    if (!row) { bad.push('LOST ' + id + ': the server never had it'); continue; }
    if (!same(row.items, c.last.items)) bad.push('LOST items of ' + id + ': the server has ' + brief(row.items) + ', not ' + brief(c.last.items));
    const at = c.last.status, answered = row.decision && row.decision.at >= row.sentAt, now = !answered ? 'awaiting' : row.decision.verdict === 'go' ? 'approved' : 'held';
    if (row.status !== (at === 'awaiting' ? now : at)) bad.push('LOST a step of ' + id + ': ' + runner + ' left it ' + at + ', and the server has ' + row.status + ' ' + J(row.decision));
  }
  // Every go and every hold either counts or is told to its author as not counting, once, and never both.
  const given = [].concat(...[...checks.values()].map((c) => c.given));
  for (const p of people) {
    const not = given.filter((g) => g.who === p && !g.on), told = tabs[p][0].told.filter((t) => GATE.test(t)).length;
    if (not.length !== told) bad.push('GO OR HOLD: of ' + p + '\'s ' + (not.map((g) => g.reason).join(', ') || 'none') + ' do not count, and they were told ' + told + ' times');
  }
  for (const [k, f] of book.fields) {
    const [store, id, name] = k.split('|'), row = await w.data(store, id);
    if (!f.wrong && row && !f.vals.some((v) => same(v, val(row, name)))) bad.push('LOST ' + k + ': the server ends with ' + J(val(row, name)) + ', not ' + f.vals.map(J).join(' or '));
    if (!row) bad.push('LOST ' + k + ': the server never had the record');
  }
  for (const d of devs) {
    if (d.waiting().length) bad.push('OWED ' + d.name + ' ' + d.waiting());
    if (d.Sync.refused().length || Object.keys(d.refused()).length) bad.push('REFUSED ' + d.name + ' ' + J(d.Sync.refused()) + ' ' + J(d.refused()));
    for (const k of all) { const df = holds(d, k.split('|')[0]) ? await K.differs(d, k.split('|')[0], k.split('|')[1]) : []; if (df.length) bad.push('APART ' + k + ' ' + df.join(', ')); }
    // Two people changing one field may each be told so, and a refusal is said; nothing else may be.
    const odd = d.told.filter((t) => !(MAY_BE_TOLD[kind] || (() => false))(t, d, runner));
    if (odd.length) bad.push('TOLD ' + d.name + ' ' + J(odd));
  }
  await w.close();
  return { bad, trace };
}

/* The kinds of day: what people do on it. */
const KINDS = {
  own: ['own'],
  same: ['same', 'same', 'own'],
  made: ['made', 'same', 'same'],
  gate: ['gate', 'gate', 'gate', 'gate', 'own'],
  refused: ['refused'],
  tabs: ['own', 'same'],
  papers: ['own'],
};
const PEOPLE = { gate: (seed) => ['u-sup', 'u-own', seed % 2 ? 'u-sup2' : 'd-one'], refused: () => ['u-sup', 'u-own', 'u-m1'] };
const GATE = /^(this check changed after you decided|this check was sent again after you opened it|only a check waiting for the office can be approved or held)/;
const BOTH_CHANGED = (t) => /^stale-conflict \((problem|notes|model|priority|remark|busId|, )+\)$/.test(t);
const MAY_BE_TOLD = {
  same: BOTH_CHANGED, made: BOTH_CHANGED, tabs: BOTH_CHANGED,
  gate: (t, d, runner) => d.uid !== runner && GATE.test(t),
  refused: (t, d) => d.uid === 'u-m1' && /^(only an owner or supervisor may close a job|you are not on this job)$/.test(t),
};
/* The first ten of each kind; and of the next hundred the ones that went wrong with a part of the sync taken out which none
 * of the ten missed: the server counting a change it has had once more (66), a tab writing the shared list whole (67), a
 * copy left out for a change that is then refused (80), the refusals read once (81), a change the other tab has sent (99). */
const MORE = { same: [66], tabs: [67], refused: [80, 81, 99] };
const FROM = Number(process.env.SYNCDAYS_FROM || 0), COUNT = Number(process.env.SYNCDAYS_COUNT || 10);
K.run(Object.keys(KINDS).map((kind) => [kind, async () => {
  let n = 0;
  const seeds = Array.from({ length: COUNT }, (x, i) => (FROM || 1) + i).concat(FROM ? [] : MORE[kind] || []);
  for (const s of seeds) {
    const r = await day(kind, s);
    if (!r.bad.length) continue;
    n++;
    K.check('day ' + s + ' (' + kind + ')', false, (process.env.SYNCDAYS_TRACE === '1' ? r.trace.join('\n        ') + '\n        ' : '') + r.bad.join('\n        '));
  }
  K.check(seeds.length + ' days: ' + kind, !n, n + ' of them bad');
}]));
