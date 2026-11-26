/* Garage Saathi v2 -- what an OPEN page does while a new build takes over (round 2b, sent back by the audit's hand
 * check of 26 Nov 2026: evidence/round2b-check/RETURN-ORDER.md). Run: node test_v2_open_page.js
 * Exits non-zero on any failure.
 *
 * WHAT THE AUDIT MEASURED ON 8be2002, with real mouse and keys in a real Chrome:
 *   1. the page's own reload threw away input on the screen itself, outside any sheet: three ticks on the duty board
 *      became none (m1), and a driver's photo on the gate round went, the person back on the list (m2);
 *   2. a page that waited stopped syncing with no time limit: the cursor left in the Store search box, 72 s with no
 *      pull and no push and another device's job card never arriving (m3); and a second deploy inside two minutes
 *      left a page silent for 98 s under a note that said somebody was entering something, which nobody was (p4);
 *   3. [read] the worker reloaded every page that did not answer in 1.5 s -- right for a page from before round 2b,
 *      which cannot answer, and wrong for a page of this round whose main thread was busy at that moment.
 *
 * WHAT IS REQUIRED NOW, and checked below:
 *   1. a screen holds input -- an `input` or `change` from a form control outside any <dialog> that is not a search
 *      box, or a click on a file field outside one -- until the person leaves it (the router's id or params change):
 *      not on a timer, not when the cursor leaves the field, not when the page is out of sight; a view that changes
 *      inside the screen keeps it;
 *   2. a page that waits keeps fetching and sending as the build it is, and stops (Sync.standDown) only when the
 *      build in charge keeps records under other rules (its copy contract, said in both of the worker's messages,
 *      is not this page's) or the page was put together by the worker from before round 2b;
 *   3. the worker reloads a silent page only on a device where no worker of round 2b has activated before, a fact
 *      it keeps in IndexedDB (the old app's worker deletes every cache but its own), under a name no person's copy
 *      can take; when the fact cannot be read or written, it reloads silent pages, as before;
 *   and the note says what the page waits for, and only that, in both languages.
 *
 * HOW. The REAL v2/sw.js runs in a VM with a small browser around it (the harness of test_v2_one_build.js, plus an
 * IndexedDB that lives on the device across workers, and can be made to fail). The REAL v2/boot.js's page half runs
 * in a stub window whose document delivers events with real targets (tag, type, and whether a <dialog> holds them)
 * and whose router changes screens. The REAL v2/shell.js says the note, with the real words table.
 *
 * RED ON 8be2002: export it and point this at it --
 *     git archive 8be2002 | tar -x -C /tmp/gs-8be2002 && V2OP_ROOT=/tmp/gs-8be2002 node test_v2_open_page.js
 * The checks marked GUARD hold there too (rules this change must not break); every other one fails there.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.V2OP_ROOT || __dirname);
const ONLY = process.env.V2OP_ONLY || '';
const ORIGIN = 'http://device.localhost:8899';
const SW_URL = ORIGIN + '/v2/sw.js';

let fails = 0;
let ran = 0;
const cases = [];
function check(name, fn) { cases.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

/* The copy contract this tree keeps records under: v2/db.js's, which v2/sync.js holds itself to. */
function dbContract() {
  const m = /copyContract:\s*(\d+)/.exec(read('v2/db.js'));
  return m ? Number(m[1]) : null;
}
/* The name every copy of a person's records is given (v2/db.js), and the rule DB.deleteNamed keeps. */
const COPY_BASE = (/const DB_NAME = '([^']+)'/.exec(read('v2/db.js')) || [])[1];
const aCopyName = (n) => n === COPY_BASE || String(n).indexOf(COPY_BASE + ':') === 0;

/* ===================================================================================================================
 * THE WORKER'S DEVICE (as in test_v2_one_build.js), with an IndexedDB that outlives every worker on it
 * =================================================================================================================== */
function shellOf() {
  const m = read('v2/sw.js').match(/const SHELL = \[([\s\S]*?)\];/);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => new URL(x[1], SW_URL).pathname);
}

function serverFor(build) {
  return {
    build,
    answer(pathname) {
      let rel = (pathname === '/' || pathname === '/v2' || pathname === '/v2/') ? 'v2/index.html' : pathname.replace(/^\//, '');
      const full = path.join(ROOT, rel);
      if (!rel || rel.indexOf('..') >= 0 || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return { status: 404, headers: [['Content-Type', 'application/json']], body: '{"error":"not found"}' };
      }
      let body = fs.readFileSync(full, 'utf8');
      if (rel === 'v2/index.html' || rel === 'v2/sw.js') body = body.split('__GS_BUILD__').join(build);
      const headers = [['Content-Type', 'text/plain']];
      if (rel.indexOf('v2/') === 0) headers.push(['X-GS-Build', build]);
      return { status: 200, headers, body };
    },
  };
}

class FakeRequest {
  constructor(input, init) {
    init = init || {};
    const src = typeof input === 'string' ? null : input;
    this.url = new URL(src ? src.url : input, SW_URL).href;
    this.method = init.method || (src && src.method) || 'GET';
    this.mode = init.mode || (src && src.mode) || 'cors';
    this.cache = init.cache || (src && src.cache) || 'default';
    this.credentials = init.credentials || (src && src.credentials) || 'same-origin';
    this.headers = new Headers(init.headers || (src && src.headers) || {});
  }
}
class FakeChannel {
  constructor() {
    const a = { onmessage: null }, b = { onmessage: null };
    a.postMessage = (m) => setTimeout(() => { if (b.onmessage) b.onmessage({ data: m }); }, 0);
    b.postMessage = (m) => setTimeout(() => { if (a.onmessage) a.onmessage({ data: m }); }, 0);
    this.port1 = a; this.port2 = b;
  }
}

/* IndexedDB, as much of it as a worker uses: open (with the upgrade), one object store, get and put in a
 * transaction. `mode`: 'ok' | 'throws' (open throws) | 'errors' (open fails) | 'hangs' (open never answers) |
 * 'writeFails' (a put aborts its transaction). */
function fakeIDB() {
  const I = { dbs: new Map(), opened: [], mode: 'ok' };
  I.open = function (name) {
    I.opened.push(name);
    if (I.mode === 'throws') throw new Error('IndexedDB is not available here');
    const rq = { result: null, error: null, onupgradeneeded: null, onsuccess: null, onerror: null, onblocked: null };
    const mode = I.mode;
    setTimeout(() => {
      if (mode === 'hangs') return;
      if (mode === 'errors') { rq.error = new Error('open failed'); if (rq.onerror) rq.onerror({}); return; }
      let fresh = false;
      if (!I.dbs.has(name)) { I.dbs.set(name, new Map()); fresh = true; }
      const stores = I.dbs.get(name);
      const db = {
        closed: false,
        createObjectStore(s) { if (!stores.has(s)) stores.set(s, new Map()); return {}; },
        close() { db.closed = true; },
        transaction(s) {
          const st = stores.get(s);
          if (!st) throw new Error('NotFoundError: no object store ' + s);
          const t = { oncomplete: null, onerror: null, onabort: null, error: null };
          t.objectStore = () => ({
            get(key) {
              const q = { result: undefined, onsuccess: null, onerror: null };
              setTimeout(() => { q.result = st.get(key); if (q.onsuccess) q.onsuccess({}); }, 0);
              return q;
            },
            put(value, key) {
              setTimeout(() => {
                if (I.mode === 'writeFails') { t.error = new Error('QuotaExceededError'); if (t.onabort) t.onabort({}); else if (t.onerror) t.onerror({}); return; }
                st.set(key, JSON.parse(JSON.stringify(value)));
                if (t.oncomplete) t.oncomplete({});
              }, 0);
              return {};
            },
          });
          return t;
        },
      };
      rq.result = db;
      if (fresh && rq.onupgradeneeded) rq.onupgradeneeded({});
      if (rq.onsuccess) rq.onsuccess({});
    }, 0);
    return rq;
  };
  return I;
}

function device(server) {
  const d = { server, requests: [], windows: [], seq: 0, idb: fakeIDB() };
  d.fetch = async function (input) {
    const url = new URL(typeof input === 'string' ? input : input.url, SW_URL);
    d.requests.push(url.pathname);
    if (url.origin !== ORIGIN) throw new TypeError('cross-origin, in a test');
    const a = d.server.answer(url.pathname);
    return new Response(a.body, { status: a.status, headers: a.headers });
  };
  const store = new Map();
  const keyOf = (req) => { const u = new URL(typeof req === 'string' ? req : req.url, SW_URL); u.hash = ''; return u.href; };
  const toRes = (e) => new Response(e.body, { status: e.status, headers: e.headers });
  function cacheObj(name) {
    const m = store.get(name);
    return {
      async match(req) { const k = keyOf(req); return m.has(k) ? toRes(m.get(k)) : undefined; },
      async put(req, res) { const body = await res.text(); m.set(keyOf(req), { status: res.status, headers: [...res.headers.entries()], body }); },
      async add(req) { const res = await d.fetch(req); if (!res.ok) throw new TypeError('add: bad status ' + res.status); await this.put(req, res); },
      async delete(req) { return m.delete(keyOf(req)); },
      async keys() { return [...m.keys()].map((u) => ({ url: u })); },
    };
  }
  d.caches = {
    _store: store,
    async open(name) { if (!store.has(name)) store.set(name, new Map()); return cacheObj(name); },
    async has(name) { return store.has(name); },
    async delete(name) { return store.delete(name); },
    async keys() { return [...store.keys()]; },
    async match(req, opts) {
      const names = opts && opts.cacheName ? (store.has(opts.cacheName) ? [opts.cacheName] : []) : [...store.keys()];
      for (const n of names) { const r = await cacheObj(n).match(req); if (r) return r; }
      return undefined;
    },
  };
  d.window = (opts) => {
    const w = {
      id: 'w' + (++d.seq), type: 'window', url: ORIGIN + (opts.path || '/'), got: [], navigatedTo: null,
      answers: opts.answers || 'none', build: opts.build || '',
      postMessage(msg, transfer) {
        w.got.push(msg);
        const port = transfer && transfer[0];
        if (msg && msg.type === 'gs-build?' && w.answers === 'page' && port) port.postMessage({ type: 'gs-page', build: w.build });
      },
      async navigate(url) {
        w.navigatedTo = url;
        const now = d.window({ path: new URL(url).pathname, answers: 'page', build: d.server.build });
        w.closed = true;
        return now;
      },
    };
    d.windows.push(w);
    return w;
  };
  d.clientsApi = {
    async matchAll(o) { return d.windows.filter((w) => !w.closed && (!o || !o.type || o.type === 'all' || o.type === w.type)); },
    async claim() {},
    async get(id) { return d.windows.find((w) => w.id === id) || null; },
  };
  return d;
}

function worker(d) {
  const src = read('v2/sw.js').split('__GS_BUILD__').join(d.server.build);
  const handlers = {};
  const ctx = {
    location: new URL(SW_URL), URL, Response, Headers, Promise, Set, Map, Error, TypeError, JSON, console, Object, Array,
    setTimeout, clearTimeout, MessageChannel: FakeChannel, Request: FakeRequest,
    caches: d.caches, clients: d.clientsApi, fetch: d.fetch, indexedDB: d.idb,
    registration: { update: async () => {} },
    skipWaiting: async () => {},
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'v2/sw.js (build ' + d.server.build + ')' });
  return { build: d.server.build, handlers };
}

async function lifecycle(wk, type) {
  const waits = [];
  const e = { waitUntil(p) { waits.push(Promise.resolve(p)); } };
  (wk.handlers[type] || []).forEach((h) => h(e));
  try { await Promise.all(waits); return true; } catch (err) { return err; }
}
async function takeOver(d, build) {
  d.server = serverFor(build);
  const wk = worker(d);
  const ok = await lifecycle(wk, 'install');
  assert(ok === true, 'the worker for build ' + build + ' did not install: ' + (ok && ok.message));
  const t0 = Date.now();
  assert((await lifecycle(wk, 'activate')) === true, 'the worker for build ' + build + ' did not activate');
  await sleep(30);
  return { wk, ms: Date.now() - t0 };
}
function askWorker(wk, data) {
  return new Promise((resolve) => {
    const ch = new FakeChannel();
    ch.port1.onmessage = (ev) => resolve(ev.data);
    const e = { data, ports: [ch.port2], source: null, waitUntil(p) { Promise.resolve(p).catch(() => {}); } };
    (wk.handlers.message || []).forEach((h) => h(e));
    setTimeout(() => resolve(null), 600);
  });
}

/* ===================================================================================================================
 * THE PAGE: v2/boot.js's half of a move, in a stub window whose events carry real targets
 * =================================================================================================================== */
function page(opts) {
  opts = opts || {};
  const clock = { t: 1700000000000 };
  const timers = [];
  let timerSeq = 0;
  const listeners = {};
  const docListeners = {};
  const swListeners = {};
  const routeListeners = [];
  const p = {
    clock, reloads: 0, standDowns: 0, notices: [], movedSaid: 0,
    sheet: false, field: false, hidden: false, online: true,
    controller: opts.controller === undefined ? { scriptURL: ORIGIN + '/v2/sw.js', build: opts.page || 'A', contract: 1 } : opts.controller,
    session: {}, cur: { id: 'jobs', params: null },
  };
  const NowDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } };
  const workerObj = (ctl) => ctl && Object.assign({
    postMessage(msg, transfer) {
      const port = transfer && transfer[0];
      if (msg && msg.type === 'gs-build?' && port && ctl.build != null && /\/v2\/sw\.js$/.test(ctl.scriptURL)) {
        const reply = { type: 'gs-build', build: ctl.build, whole: ctl.whole !== false };
        if (ctl.contract !== undefined) reply.contract = ctl.contract;
        port.postMessage(reply);
      }
    },
  }, ctl);
  const sw = {
    get controller() { return workerObj(p.controller); },
    addEventListener(type, fn) { (swListeners[type] = swListeners[type] || []).push(fn); },
    startMessages() {},
    getRegistration() { return Promise.resolve({ active: workerObj(p.controller), update() { return Promise.resolve(); } }); },
  };
  const doc = {
    get hidden() { return p.hidden; },
    documentElement: { getAttribute(n) { return n === 'data-build' ? (opts.page || 'A') : null; }, setAttribute() {}, dataset: {}, style: {} },
    get activeElement() { return p.field ? { tagName: 'INPUT', type: 'text' } : { tagName: 'BODY' }; },
    querySelector(sel) { return (/^dialog\[open\]/.test(sel) && p.sheet) ? { tagName: 'DIALOG' } : null; },
    querySelectorAll() { return []; }, getElementById() { return null; },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener() {},
    createElement() { return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }; },
    head: { appendChild() {} }, body: null,
  };
  const w = {
    Date: NowDate, Math, JSON, Promise, Object, Array, String, Number, Boolean, Error, RegExp, console,
    MessageChannel: FakeChannel,
    navigator: { get onLine() { return p.online; }, serviceWorker: sw, userAgent: 'node', language: 'en' },
    location: { href: ORIGIN + '/', origin: ORIGIN, pathname: '/', reload() { p.reloads++; } },
    document: doc,
    sessionStorage: { getItem(k) { return k in p.session ? p.session[k] : null; }, setItem(k, v) { p.session[k] = String(v); }, removeItem(k) { delete p.session[k]; } },
    localStorage: { _d: {}, getItem(k) { return k in this._d ? this._d[k] : null; }, setItem(k, v) { this._d[k] = String(v); }, removeItem(k) { delete this._d[k]; } },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    /* Each timer by its own id: advance() sorts the list, so an index would clear another timer. */
    setTimeout(fn, ms) { const id = ++timerSeq; timers.push({ id, at: clock.t + (ms || 0), fn }); return id; },
    clearTimeout(id) { const x = timers.find((t) => t.id === id); if (x) x.fn = null; },
    setInterval() { return 0; }, clearInterval() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    Sync: {
      standDown() { p.standDowns++; },
      settleOwn() { return opts.holdStart ? new Promise((res) => { p.releaseStart = res; }) : Promise.resolve(); },
      settleCopies() { return Promise.resolve(0); },
    },
    Shell: {
      updateNotice(reason) { p.notices.push(reason === undefined ? null : reason); return {}; },
      updatedWhileOpen() { p.movedSaid++; return {}; },
    },
    Router: {
      current() { return { id: p.cur.id, params: p.cur.params ? JSON.parse(JSON.stringify(p.cur.params)) : null }; },
      onChange(fn) { if (routeListeners.indexOf(fn) < 0) routeListeners.push(fn); },
    },
  };
  if (opts.contract !== null) w.DB = { copyContract: opts.contract === undefined ? 1 : opts.contract };
  w.window = w; w.self = w;
  const ctx = vm.createContext(w);
  vm.runInContext(read('v2/boot.js'), ctx, { filename: 'v2/boot.js' });
  p.Boot = ctx.Boot;
  p.signedIn = (yes) => { ctx.Boot.S.user = yes ? { id: 'u-owner', role: 'owner' } : null; };
  p.touch = () => (listeners.pointerdown || []).forEach((f) => f({}));
  /* A form control as a screen draws it: its tag, its type, and whether a <dialog> (a sheet) holds it. */
  p.control = (tag, type, inSheet) => ({
    tagName: tag, type: type || '',
    closest(sel) { return (inSheet && /dialog/.test(sel)) ? { tagName: 'DIALOG' } : null; },
  });
  /* An event from the person, as the browser delivers it: capture on the window, then the document. */
  p.fire = (type, target) => {
    const ev = { type, target };
    (listeners[type] || []).forEach((f) => f(ev));
    (docListeners[type] || []).forEach((f) => f(ev));
  };
  /* The cursor, as a real document moves it (round 2c, item 3: the audit's break "the mark is dropped when the cursor
   * leaves the field" -- a focusout listener -- left this file green, 18 of 18). Leaving a field fires `blur` and then
   * `focusout` at it; arriving fires `focus` and then `focusin`; document.activeElement is the new one when they do. */
  let field = false;
  const fieldEl = p.control('INPUT', 'text');
  Object.defineProperty(p, 'field', {
    enumerable: true, configurable: true,
    get() { return field; },
    set(v) {
      v = !!v;
      if (v === field) return;
      field = v;
      if (v) { p.fire('focus', fieldEl); p.fire('focusin', fieldEl); } else { p.fire('blur', fieldEl); p.fire('focusout', fieldEl); }
    },
  });
  p.go = (id, params) => {
    p.cur = { id, params: params || null };
    routeListeners.slice().forEach((f) => f({ id, params: params || null }));
  };
  // The router telling its listeners again, with the screen unchanged (a view changing inside the screen).
  p.renotify = () => routeListeners.slice().forEach((f) => f({ id: p.cur.id, params: p.cur.params }));
  p.settle = async () => { for (let i = 0; i < 4; i++) await sleep(2); };
  p.advance = async (ms) => {
    const end = clock.t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers.find((x) => x.fn && x.at <= end);
      if (!next) break;
      clock.t = Math.max(clock.t, next.at);
      const fn = next.fn; next.fn = null; fn();
      await p.settle();
    }
    clock.t = end;
  };
  // The worker taking over asks this page which build it runs, and says its own (and, since 26 Nov, its contract).
  p.workerAsks = async (build, extra) => {
    const ch = new FakeChannel();
    let answer = null;
    ch.port1.onmessage = (ev) => { answer = ev.data; };
    const src = { scriptURL: ORIGIN + '/v2/sw.js' };
    (swListeners.message || []).forEach((f) => f({ data: Object.assign({ type: 'gs-build?', build }, extra || {}), ports: [ch.port2], source: src }));
    await p.settle();
    return answer;
  };
  p.controllerChanges = async (ctl) => { p.controller = ctl; (swListeners.controllerchange || []).forEach((f) => f({})); await p.settle(); };
  p.watch = async () => { assert(typeof ctx.Boot._watchBuild === 'function', 'v2/boot.js has no page half of a move'); ctx.Boot._watchBuild(); await p.settle(); };
  p.said = () => p.notices.filter((x) => x !== null);
  p.lastNote = () => (p.notices.length ? p.notices[p.notices.length - 1] : null);
  return p;
}

/* A page signed in on `route`, with nothing touched for a minute: the state in which a page of 8be2002 moved. */
async function quietPage(route, opts) {
  const p = page(Object.assign({ page: 'A' }, opts || {}));
  await p.watch();
  p.signedIn(true);
  if (route) p.go(route.id, route.params);
  await p.advance(60000);
  return p;
}

/* ===================================================================================================================
 * 1. A SCREEN THAT HOLDS INPUT
 * =================================================================================================================== */

check('a tick on the screen in front holds the move until the person leaves that screen: not on a timer, not when the cursor leaves the box, not when the page is out of sight', async () => {
  const p = await quietPage({ id: 'duty' });
  // Three boxes ticked by mouse (m1): each click is a change, and an input, from a checkbox outside any sheet.
  p.field = true;
  for (let i = 0; i < 3; i++) { const box = p.control('INPUT', 'checkbox'); p.fire('input', box); p.fire('change', box); }
  await p.workerAsks('B', { contract: 1 });
  p.field = false;                                  // one click on the heading: the cursor is on nothing
  await p.advance(10 * 60000);
  assert(p.reloads === 0, 'the page reloaded with three ticks on the duty board and the person still on it (m1: 3 ticked -> 0)');
  p.hidden = true;                                  // reading the register, or WhatsApp
  await p.advance(5 * 60000);
  assert(p.reloads === 0, 'the page reloaded with the ticks on it once it was out of sight');
  p.hidden = false;
  p.go('jobs');                                     // the person leaves Duty
  await p.advance(16000);
  assert(p.reloads === 1, 'the page did not move once the person had left the screen: reloads ' + p.reloads);
});

check('a click on a file field outside a sheet holds the move (the camera is about to open), and the photo it brings back keeps it held', async () => {
  const p = await quietPage({ id: 'gate' });
  const file = p.control('INPUT', 'file');
  p.fire('click', file);                            // the label's click reaches its hidden file field
  await p.workerAsks('B', { contract: 1 });
  await p.advance(3 * 60000);
  assert(p.reloads === 0, 'the page reloaded while the camera was open');
  p.fire('change', file);                           // the photo arrives (m2): on screen, not yet a check
  p.renotify();                                     // the bus's check is drawn: the same screen, another view
  await p.advance(60000);
  assert(p.reloads === 0, 'the page reloaded a minute after the photo arrived, nothing touched (m2: the photo went)');
  p.go('today');
  await p.advance(16000);
  assert(p.reloads === 1, 'the page did not move once the person had left the gate round');
});

check('a view that changes inside the screen keeps the mark; another screen, or the same screen for another record, ends it', async () => {
  const p = await quietPage({ id: 'jobcard', params: { id: 'j1' } });
  p.fire('input', p.control('TEXTAREA', 'textarea'));
  await p.workerAsks('B', { contract: 1 });
  p.renotify();
  await p.advance(2 * 60000);
  assert(p.reloads === 0, 'the router telling its listeners the same screen again ended the mark');
  p.go('jobcard', { id: 'j2' });                    // the same screen, another job card: the first one was left
  await p.advance(16000);
  assert(p.reloads === 1, 'a change of params did not end the mark');
  const q = await quietPage({ id: 'fuel' });
  q.fire('change', q.control('SELECT', 'select-one'));
  await q.workerAsks('B', { contract: 1 });
  await q.advance(60000);
  assert(q.reloads === 0, 'a choice made in a list on the screen did not hold the move');
  q.go('buses');
  await q.advance(16000);
  assert(q.reloads === 1, 'leaving the screen did not end the mark');
});

check('the mark is the screen\'s whenever the input came: input made before the new build was known still holds it', async () => {
  const p = await quietPage({ id: 'duty' });
  p.fire('change', p.control('INPUT', 'checkbox'));
  await p.advance(5 * 60000);                       // the build arrives five minutes after the tick
  await p.workerAsks('B', { contract: 1 });
  await p.advance(5 * 60000);
  assert(p.reloads === 0, 'a tick made before the new build was known did not hold the move');
});

check('GUARD a search box is not input, and what is typed inside a sheet is the sheet\'s: neither holds the move once the cursor and the sheet are gone', async () => {
  const p = await quietPage({ id: 'store' });
  p.fire('input', p.control('INPUT', 'search'));
  await p.workerAsks('B', { contract: 1 });
  await p.advance(16000);
  assert(p.reloads === 1, 'a search box held the move like input');
  const q = await quietPage({ id: 'jobs' });
  q.sheet = true;
  q.fire('input', q.control('INPUT', 'text', true));
  q.fire('change', q.control('INPUT', 'number', true));
  q.fire('click', q.control('INPUT', 'file', true));
  await q.workerAsks('B', { contract: 1 });
  await q.advance(60000);
  assert(q.reloads === 0, 'the page reloaded with a sheet open');
  q.sheet = false;                                  // saved, or closed
  await q.advance(16000);
  assert(q.reloads === 1, 'input inside a sheet held the move after the sheet had closed');
});

/* ===================================================================================================================
 * 2. A PAGE THAT WAITS KEEPS SYNCING, UNLESS IT MUST NOT
 * =================================================================================================================== */

check('a page that waits keeps fetching and sending as the build it is, while the build in charge keeps records under the same rules', async () => {
  const c = dbContract();
  assert(c !== null, 'v2/db.js has no copy contract to compare');
  const p = await quietPage({ id: 'store' });
  p.field = true;                                   // m3: the cursor left in the Store search box
  await p.workerAsks('B', { contract: c });
  await p.advance(10 * 60000);
  assert(p.reloads === 0, 'the page reloaded with the cursor in a box');
  assert(p.standDowns === 0, 'a page that waits stopped syncing though the build in charge keeps records under its rules (m3: 72 s, 0 pulls)');
  // Told by the worker it now has, after its controller changed, the same.
  const q = await quietPage({ id: 'duty' });
  q.field = true;
  await q.controllerChanges({ scriptURL: ORIGIN + '/v2/sw.js', build: 'B', contract: c });
  await q.advance(60000);
  assert(q.standDowns === 0, 'a page that asked the worker in charge stopped syncing under the same rules');
});

check('GUARD it stops syncing where an older page must not sync: the build in charge says another copy contract, or none, or the page cannot say its own', async () => {
  const c = dbContract();
  const p = await quietPage({ id: 'jobs' });
  p.field = true;
  await p.workerAsks('B', { contract: c + 1 });
  assert(p.standDowns === 1, 'a page kept syncing while the build in charge keeps records under other rules');
  const q = await quietPage({ id: 'jobs' });
  q.field = true;
  await q.workerAsks('B');
  assert(q.standDowns === 1, 'a page kept syncing while the build in charge did not say its rules');
  const r = await quietPage({ id: 'jobs' }, { contract: null });
  r.field = true;
  await r.workerAsks('B', { contract: c });
  assert(r.standDowns === 1, 'a page whose own files say no contract kept syncing');
});

check('GUARD a page put together by the worker from before round 2b stops syncing once it has to move, whatever the contract', async () => {
  const c = dbContract();
  const p = page({ page: 'B', controller: { scriptURL: ORIGIN + '/v2/sw.js', build: null } });
  await p.watch();
  p.signedIn(true);
  p.field = true;
  await p.advance(4000);
  await p.workerAsks('B', { contract: c });
  await p.advance(2000);
  assert(p.standDowns >= 1, 'a page that may be files of two builds kept syncing while it waited');
  // The other order: the new build is learnt before the page knows that its worker cannot answer.
  const q = page({ page: 'B', controller: { scriptURL: ORIGIN + '/v2/sw.js', build: null } });
  await q.watch();
  q.signedIn(true);
  q.field = true;
  await q.workerAsks('C', { contract: c });
  await q.advance(4000);
  assert(q.standDowns >= 1, 'a page found to be put together by the worker before round 2b, after it had learnt of a new build, kept syncing');
});

check('a second deploy within two minutes of a move: the page keeps syncing while the two minutes run, says nothing, and moves after them (p4)', async () => {
  const c = dbContract();
  const p = page({ page: 'B', controller: { scriptURL: ORIGIN + '/v2/sw.js', build: 'B', contract: c } });
  p.session.v2Moved = JSON.stringify({ at: p.clock.t - 20000 });      // it moved onto B 20 s ago
  await p.watch();
  p.signedIn(true);
  await p.workerAsks('C', { contract: c });
  await p.advance(90000);
  assert(p.reloads === 0, 'the page moved again within two minutes of its last move');
  assert(p.standDowns === 0, 'the page stopped syncing while the two minutes ran (p4: 98 s silent)');
  assert(!p.said().length, 'the page said it waits for something being entered, and nothing was: ' + JSON.stringify(p.notices));
  await p.advance(15000);
  assert(p.reloads === 1, 'the page did not move after the two minutes: reloads ' + p.reloads);
});

check('the worker says its copy contract in both messages, and it is the one v2/db.js and v2/sync.js keep records under', async () => {
  const c = dbContract();
  const s = /const COPY_CONTRACT = (\d+)/.exec(read('v2/sync.js'));
  assert(s && Number(s[1]) === c, 'v2/sync.js and v2/db.js do not keep the same contract');
  const d = device(serverFor('A1'));
  const open = d.window({ path: '/', answers: 'page', build: 'A0' });
  const { wk } = await takeOver(d, 'A1');
  const asked = open.got.find((m) => m && m.type === 'gs-build?');
  assert(asked && asked.contract === c, 'the worker taking over did not say its contract to the open page: ' + JSON.stringify(asked));
  const r = await askWorker(wk, { type: 'gs-build?' });
  assert(r && r.type === 'gs-build' && r.contract === c, 'the worker did not say its contract to a page that asked: ' + JSON.stringify(r));
});

/* ===================================================================================================================
 * 3. A SILENT PAGE IS RELOADED ONLY WHERE IT CAN BE FROM BEFORE ROUND 2B
 * =================================================================================================================== */

check('GUARD on a device where no worker of round 2b has activated before, a page that cannot answer is reloaded onto the new build and told why', async () => {
  const d = device(serverFor('B1'));
  const mute = d.window({ path: '/', answers: 'none' });
  await takeOver(d, 'B1');
  assert(mute.navigatedTo === mute.url, 'a page from before round 2b was not reloaded at the first activation');
  const now = d.windows.find((w) => !w.closed && w.got.some((m) => m && m.type === 'gs-moved'));
  assert(now, 'the reloaded page was not told why');
});

check('from the second activation on, a page that does not answer is left alone: it is a page of this round, busy, and it was told the build in charge', async () => {
  const d = device(serverFor('A2'));
  await takeOver(d, 'A2');                          // a worker of this round has activated here
  const busy = d.window({ path: '/', answers: 'none' });
  await takeOver(d, 'B2');
  assert(!busy.navigatedTo, 'a page that was busy for 1.5 s was reloaded from under the person using it');
  const told = busy.got.find((m) => m && m.type === 'gs-build?');
  assert(told && told.build === 'B2', 'the busy page was not told the build in charge, to act on when it gets to it');
});

check('the fact outlives the old app\'s worker taking the address, and is kept under a name no person\'s copy can take', async () => {
  const d = device(serverFor('A3'));
  await takeOver(d, 'A3');
  // The old app is opened: its worker takes "/" and deletes every cache but its own (sw.js:61).
  d.caches._store.clear();
  const busy = d.window({ path: '/v2/', answers: 'none' });
  await takeOver(d, 'B3');
  assert(!busy.navigatedTo, 'with the old app\'s worker having deleted the caches, a busy page of this round was reloaded');
  const names = [...new Set(d.idb.opened)];
  assert(names.length === 1, 'the worker opened ' + names.length + ' databases: ' + JSON.stringify(names));
  assert(COPY_BASE && !aCopyName(names[0]), 'the worker keeps its fact under a name a person\'s copy can take: ' + names[0]);
  assert(names[0] !== 'garage-saathi', 'the worker keeps its fact in the old app\'s database');
});

check('GUARD if the fact cannot be read or written, a page that cannot answer is reloaded, as before, and the activation is not held up', async () => {
  for (const mode of ['throws', 'errors', 'hangs']) {
    const d = device(serverFor('A4'));
    await takeOver(d, 'A4');
    d.idb.mode = mode;
    const mute = d.window({ path: '/', answers: 'none' });
    const r = await Promise.race([takeOver(d, 'B4'), sleep(8000).then(() => ({ ms: Infinity }))]);
    assert(r.ms < 6000, 'with IndexedDB that ' + mode + ', the activation was held up: ' + r.ms + ' ms');
    assert(mute.navigatedTo === mute.url, 'with IndexedDB that ' + mode + ', a page that could not answer was not reloaded');
  }
  // Written never: every activation behaves as before.
  const d = device(serverFor('A5'));
  d.idb.mode = 'writeFails';
  await takeOver(d, 'A5');
  const mute = d.window({ path: '/', answers: 'none' });
  await takeOver(d, 'B5');
  assert(mute.navigatedTo === mute.url, 'with a fact that could not be written, a page that could not answer was left');
});

check('GUARD a page of this round that was busy when the worker took over moves itself once it gets to the message', async () => {
  const p = await quietPage({ id: 'jobs' });
  // Its main thread was held past the worker's 1.5 s: the worker has stopped listening, and did not reload it.
  const answer = await p.workerAsks('B', { contract: dbContract() });
  assert(answer && answer.type === 'gs-page', 'the page did not answer when it got to the message');
  await p.advance(16000);
  assert(p.reloads === 1, 'the page did not move itself onto the build in charge: reloads ' + p.reloads);
});

/* ===================================================================================================================
 * THE NOTE: TRUE FOR ITS REASON, IN BOTH LANGUAGES
 * =================================================================================================================== */

check('the note says what the page waits for, and only that: the cursor in a field, or a screen that holds input; nothing for a sheet, the page\'s start or a touch a moment ago', async () => {
  const p = await quietPage({ id: 'duty' });
  p.touch();
  await p.workerAsks('B', { contract: 1 });
  await p.advance(5000);
  assert(!p.said().length, 'a touch a moment ago was taken for somebody entering something: ' + JSON.stringify(p.notices));
  p.field = true;
  await p.advance(10000);
  assert(p.lastNote() === 'entering', 'with the cursor in a field the note did not say they are entering something: ' + JSON.stringify(p.notices));
  assert(p.said().length === 1, 'the note was put up again and again for the same reason: ' + JSON.stringify(p.notices));
  p.field = false;
  p.fire('change', p.control('INPUT', 'checkbox'));
  await p.advance(2000);
  assert(p.lastNote() === 'leave', 'with a tick on the screen the note did not say it opens when they leave this screen: ' + JSON.stringify(p.notices));
  p.sheet = true;
  await p.advance(2000);
  assert(p.lastNote() === null, 'a note stayed up over an open sheet: ' + JSON.stringify(p.notices));
  p.sheet = false;
  await p.advance(2000);
  // Round 2c (changed on purpose): each note at most once on a load of the page -- it does not come back.
  assert(p.lastNote() === null && p.said().filter((x) => x === 'leave').length === 1, 'the note came back when the sheet closed: ' + JSON.stringify(p.notices));
  const before = p.reloads;
  p.go('jobs');
  p.touch();
  await p.advance(5000);
  assert(p.reloads === before && p.lastNote() === null, 'after they left the screen the note still said to leave it: ' + JSON.stringify(p.notices));
  // The page's own start: nothing said while the once-per-device moves run.
  const q = page({ page: 'A', holdStart: true });
  const started = q.Boot.start();
  await q.settle();
  q.field = true;
  await q.workerAsks('B', { contract: 1 });
  await q.advance(30000);
  assert(!q.said().length, 'a note was put up while the page was still starting: ' + JSON.stringify(q.notices));
  q.releaseStart();
  await started;
});

/* The frame's half: v2/shell.js with the real words table, and a toast that is recorded. */
function frame(lang, opts) {
  opts = opts || {};
  const html = { lang: lang || 'en', setAttribute(n, v) { if (n === 'lang') html.lang = v; }, getAttribute() { return null; }, hasAttribute() { return false }, dataset: {}, style: {} };
  const toasts = [];
  /* `lane: true` (round 2c): each toast sits in one lane, as v2/ui/overlay.js keeps them, and its own Close leaves it
   * there for its exit, as overlay.js's leave() does -- so "on screen together" can be counted. */
  const lane = { children: [] };
  lane.removeChild = (x) => { const i = lane.children.indexOf(x); if (i >= 0) lane.children.splice(i, 1); x.parentNode = null; x.isConnected = false; x.closed = true; return x; };
  const sandbox = {
    navigator: { onLine: true, userAgent: 'node', language: 'en' },
    location: { href: 'http://localhost/v2/', pathname: '/v2/' },
    document: {
      documentElement: html, title: '', body: null,
      addEventListener() {}, removeEventListener() {}, getElementById() { return null; },
      querySelector() { return null; }, querySelectorAll() { return []; },
      createElement() { return { style: {}, setAttribute() {}, appendChild() {}, classList: { add() {}, remove() {} } }; },
      head: { appendChild() {} },
    },
    getComputedStyle() { return { opacity: '0' }; },
    addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout,
    console: { warn() {}, error() {}, info() {}, log() {} },
    S: { user: { id: 'u1', role: 'owner', name: 'A' }, route: null, stack: [], cache: {} },
    Boot: { density() { return 'yard'; }, replica() { return { behind: 0, complete: true }; } },
    Sync: { info() { return { pending: 0, lastError: '', status: 'synced', complete: true }; } },
    V2: {
      openSheet() { return { dialog: true }; },
      toast(text, o) {
        const t = { text: String(text), kind: o && o.kind, ms: o && o.ms, closed: false, isConnected: true };
        t.querySelector = (sel) => (sel === '.ov-toast-close' ? { click() { t.closed = true; if (opts.lane) t.leaving = true; else t.isConnected = false; } } : null);
        if (opts.lane) { t.parentNode = lane; lane.children.push(t); }
        toasts.push(t);
        return t;
      },
    },
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const f of ['ui/icons.js', 'ui/words.js', 'ui/states.js', 'ui/nav.js', 'fmt.js', 'caps.js', 'router.js', 'shell.js']) {
    vm.runInContext(read('v2/' + f), ctx, { filename: 'v2/' + f });
  }
  return { Shell: sandbox.Shell, toasts, html, lane };
}

check('the note in both languages: entering and leaving the screen have words of their own, in English and in Hindi, and a new reason takes the old note down', async () => {
  // Round 2c (changed on purpose): the toasts sit in a lane, as real ones do -- the note before is taken out of it at once.
  const f = frame('en', { lane: true });
  assert(typeof f.Shell.updateNotice === 'function', 'v2/shell.js has no note that says what the page waits for (Shell.updateNotice)');
  f.Shell.updateNotice('entering');
  f.Shell.updateNotice('leave');
  f.Shell.updateNotice(null);
  const [entering, leave] = f.toasts;
  assert(f.toasts.length === 2, 'expected two notes, got ' + f.toasts.length + ': ' + JSON.stringify(f.toasts.map((t) => t.text)));
  assert(/finish what you are entering/.test(entering.text) && !/leave this screen/.test(entering.text), 'the note for a field says: ' + entering.text);
  assert(/leave this screen/.test(leave.text) && !/entering/.test(leave.text), 'the note for a screen that holds input says: ' + leave.text);
  assert(entering.closed && leave.closed, 'a note stayed up after its reason had gone');
  // A warning (26 Nov, changed on purpose: no longer left up until closed -- see the check below).
  assert(entering.kind === 'warn' && leave.kind === 'warn', 'a note is not a warning: ' + JSON.stringify([entering.kind, leave.kind]));
  const h = frame('hi', { lane: true });
  h.Shell.updateNotice('entering');
  h.Shell.updateNotice('leave');
  const deva = /[ऀ-ॿ]/;
  assert(h.toasts.length === 2 && h.toasts.every((t) => deva.test(t.text)), 'the notes are not in Hindi: ' + JSON.stringify(h.toasts.map((t) => t.text)));
  assert(h.toasts[0].text !== h.toasts[1].text, 'in Hindi the two notes say the same thing');
});

/* Seen in the hand run of 26 Nov (evidence/round2b/return/hand/m1-m1-end.png): a note left up until closed sat over
 * the duty board's "Save tonight's list" -- the screens that hold input keep their Save bar stuck to the bottom of the
 * screen, where toasts are, and on a phone a toast is as wide as the screen. */
check('the note is said for a toast\'s own time and then gets out of the way: never left up over a screen\'s Save bar', async () => {
  const f = frame('en');
  f.Shell.updateNotice('leave');
  f.Shell.updateNotice('entering');
  assert(f.toasts.length === 2 && f.toasts.every((t) => t.kind === 'warn' && t.ms !== 0),
    'a waiting note is left up until closed: ' + JSON.stringify(f.toasts.map((t) => [t.kind, t.ms])));
});

/* ===================================================================================================================
 * ROUND 2C (the audit's order of 26 Nov 2026, item 2). On aa7c3ad the duty board's note came up six times in 100 s,
 * alternating its two forms, twice both at once, each time over the middle of Save (m1, by mouse); and "as soon as you
 * finish what you are entering" is not true on a screen that holds input: the page opens there when the person leaves.
 * =================================================================================================================== */

check('on a screen that holds input the note is "when you leave this screen", whether or not a field has the cursor: three ticks, the cursor still on the last box (m1)', async () => {
  const p = await quietPage({ id: 'duty' });
  p.field = true;
  for (let i = 0; i < 3; i++) { const box = p.control('INPUT', 'checkbox'); p.fire('input', box); p.fire('change', box); }
  await p.workerAsks('B', { contract: 1 });
  await p.advance(3000);
  assert(JSON.stringify(p.said()) === '["leave"]', 'with three ticks on the board and the cursor on a tick box the note said: ' + JSON.stringify(p.notices));
  assert(p.reloads === 0, 'the page reloaded with three ticks on the board');
});

check('each note is said at most once on a load of the page: m1\'s sequence -- three ticks, a click away, a tick, a click away, a tick, a click away -- says one, and a sheet opened and closed does not say it again', async () => {
  const p = await quietPage({ id: 'duty' });
  const tick = () => { p.field = true; const box = p.control('INPUT', 'checkbox'); p.fire('input', box); p.fire('change', box); };
  tick(); tick(); tick();
  await p.workerAsks('B', { contract: 1 });
  await p.advance(3000);
  for (let i = 0; i < 2; i++) {
    p.field = false;                                // a click on the heading: the cursor on nothing
    await p.advance(9000);
    tick();
    await p.advance(9000);
  }
  p.field = false;
  await p.advance(9000);
  p.sheet = true;
  await p.advance(3000);
  p.sheet = false;
  await p.advance(9000);
  assert(JSON.stringify(p.said()) === '["leave"]', 'the note was said ' + p.said().length + ' times: ' + JSON.stringify(p.notices));
  assert(p.reloads === 0, 'the page reloaded with five ticks on the board and the person still on it');
});

check('the cursor in a field of a screen that holds nothing yet: "as soon as you finish"; the first input there makes it "when you leave this screen"; neither is said again on this load', async () => {
  const p = await quietPage({ id: 'jobs' });
  p.field = true;
  await p.workerAsks('B', { contract: 1 });
  await p.advance(3000);
  assert(JSON.stringify(p.said()) === '["entering"]', 'with the cursor in a field and nothing on the screen the note said: ' + JSON.stringify(p.notices));
  p.fire('input', p.control('INPUT', 'text'));
  await p.advance(2000);
  assert(JSON.stringify(p.said()) === '["entering","leave"]', 'once the screen held input the note did not say it opens when they leave it: ' + JSON.stringify(p.notices));
  p.field = false;
  await p.advance(9000);
  p.field = true;
  await p.advance(9000);
  assert(JSON.stringify(p.said()) === '["entering","leave"]', 'a note was said again on this load: ' + JSON.stringify(p.notices));
});

check('never two notes on screen together: a new note takes the one before off the screen at once -- the other form, one still leaving, or the note that the page was updated while it was open', async () => {
  const f = frame('en', { lane: true });
  const up = () => f.lane.children.map((t) => t.text);
  f.Shell.updateNotice('entering');
  f.Shell.updateNotice('leave');
  assert(f.lane.children.length === 1 && /leave this screen/.test(up()[0]), 'with the second form up, the screen shows: ' + JSON.stringify(up()));
  f.Shell.updateNotice(null);                       // its reason ended: it leaves by its own Close, on screen for its exit
  assert(f.lane.children.length === 1 && f.lane.children[0].leaving, 'a note whose reason ended did not leave by its own Close');
  f.Shell.updateNotice('entering');
  assert(f.lane.children.length === 1 && /finish what you are entering/.test(up()[0]), 'a new note came up beside one still leaving: ' + JSON.stringify(up()));
  f.Shell.updatedWhileOpen();
  assert(f.lane.children.length === 1 && /while it was open/.test(up()[0]), 'the note that the page was updated came up beside a waiting note: ' + JSON.stringify(up()));
  f.Shell.updateNotice('leave');
  assert(f.lane.children.length === 1 && /leave this screen/.test(up()[0]), 'a waiting note came up beside the note that the page was updated: ' + JSON.stringify(up()));
});

/* =================================================================================================================== */
(async () => {
  for (const c of cases) {
    if (ONLY && c.name.indexOf(ONLY) < 0) continue;
    ran++;
    try { await c.fn(); console.log('  ok    ' + c.name); }
    catch (e) { fails++; console.log('  FAIL  ' + c.name + '\n        ' + e.message); }
  }
  console.log('\n' + (ran - fails) + ' passed, ' + fails + ' failed (' + ROOT + ')');
  process.exit(fails ? 1 : 0);
})();
