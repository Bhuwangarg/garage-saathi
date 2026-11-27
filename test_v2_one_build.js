/* Garage Saathi v2 -- after a deploy, a device runs every file of ONE build of the app or none, and every open page
 * moves onto the new build together (round 2b of the 22 Nov 2026 audit). Run: node test_v2_one_build.js
 * Exits non-zero on any failure.
 *
 * WHAT WAS WRONG (measured by the audit session on round 2's code, 1234fde, and on the live 0965f96):
 *   1. v2/sw.js answered each shell file from its cache and refreshed THAT FILE ALONE behind the page, so the first
 *      open after a deploy ran the previous build;
 *   2. an open could run files of two builds (evidence/round2-check/first-ready-version/half-arrived-deploy-run.log.txt);
 *      round 2's copyContract makes db.js and sync.js fail closed in that state, a seat belt and not the cure;
 *   3. a tab left open ran the previous build for as long as it stayed open, while a new tab ran the new one.
 * And, on the old app: once the new app had been opened on a device, the old app at /index.html no longer opened
 * with no server, because this worker holds "/" and passed the old app's document to the network
 * (evidence/round2-check/limits-list-crew-manager-run.FIXED.log.txt, H1-H4).
 *
 * HOW THIS CHECKS IT. The REAL v2/sw.js runs in a VM with a small browser around it: a Cache Storage, a network that
 * answers the way sync_server.py serves a tree (the build written into v2/index.html and v2/sw.js, X-GS-Build on
 * every v2 file), windows that answer or do not, and the install / activate / fetch / message events with their
 * waitUntil and respondWith. Every file the emulated server sends ends in a line naming the build it came from, so a
 * page put together from two builds can be SEEN. The REAL v2/boot.js's page half (Boot._watchBuild) runs in a stub
 * window with a service-worker container, a clock and a document whose sheet, field and visibility the checks set.
 * The server's own half (stamping and the header) is test_v2_build_stamp.py; the paths in a real Chrome against the
 * real server are test_v2_one_build_browser.js.
 *
 * RED ON ROUND 2: export 1234fde and point this at it --
 *     git archive 1234fde | tar -x -C /tmp/gs-1234fde && V2OB_ROOT=/tmp/gs-1234fde node test_v2_one_build.js
 * The checks marked GUARD hold on both (rules round 2b must not break), every other one fails there.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.V2OB_ROOT || __dirname);
const ONLY = process.env.V2OB_ONLY || '';
const ORIGIN = 'http://device.localhost:8899';
const SW_URL = ORIGIN + '/v2/sw.js';
const OLD_APP_CACHE = 'garage-saathi-v149';

let fails = 0;
let ran = 0;
const results = [];
const cases = [];
function check(name, fn) { cases.push({ name, fn }); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* The shell, as v2/sw.js lists it (round 2b did not change the list). Read from the file under test. */
function shellOf(root) {
  const src = fs.readFileSync(path.join(root, 'v2/sw.js'), 'utf8');
  const m = src.match(/const SHELL = \[([\s\S]*?)\];/);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => new URL(x[1], SW_URL).pathname);
}
const SHELL = shellOf(ROOT);
const DOCS = ['/v2/', '/v2/index.html'];
const FILES = SHELL.filter((p) => DOCS.indexOf(p) < 0);

/* ===================================================================================================================
 * THE SERVER: a tree served the way sync_server.py serves it, for one build
 * =================================================================================================================== */
function serverFor(root, build) {
  const s = {
    root, build,
    broken: {},        // pathname -> 'status500' | 'drop' | 'dropOnce' | 'otherBuild' | 'docOtherBuild'
    answer(pathname) {
      const how = s.broken[pathname];
      if (how === 'drop') throw new TypeError('Failed to fetch (the connection dropped)');
      if (how === 'dropOnce') { delete s.broken[pathname]; throw new TypeError('Failed to fetch (the connection dropped)'); }
      if (how === 'status500') return { status: 500, headers: [['Content-Type', 'text/plain']], body: 'server error' };
      let rel = null;
      if (pathname === '/' || pathname === '/v2' || pathname === '/v2/') rel = 'v2/index.html';
      else rel = pathname.replace(/^\//, '');
      const full = path.join(root, rel);
      if (!rel || rel.indexOf('..') >= 0 || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return { status: 404, headers: [['Content-Type', 'application/json']], body: '{"error":"not found"}' };
      }
      let body = fs.readFileSync(full, 'utf8');
      const v2 = rel.indexOf('v2/') === 0;
      const said = how === 'otherBuild' ? 'some-other-build' : build;
      if (rel === 'v2/index.html' || rel === 'v2/sw.js') body = body.split('__GS_BUILD__').join(how === 'docOtherBuild' ? 'some-other-build' : build);
      // So that a page put together from two builds can be seen in the bytes it ran.
      body += '\n<!-- served as build ' + said + ' -->\n';
      const headers = [['Content-Type', 'text/plain']];
      if (v2) headers.push(['X-GS-Build', said]);
      return { status: 200, headers, body };
    },
  };
  return s;
}
const builtAs = (text) => { const m = /served as build ([^ ]+) -->/.exec(String(text || '')); return m ? m[1] : null; };

/* ===================================================================================================================
 * THE DEVICE: a Cache Storage, a network, windows, and the workers it has run
 * =================================================================================================================== */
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

function device(server) {
  const d = { server, offline: false, requests: [], puts: [], deleted: [], updates: 0, skipped: 0, claimed: 0, windows: [], seq: 0 };
  d.fetch = async function (input, init) {
    const url = new URL(typeof input === 'string' ? input : input.url, SW_URL);
    const mode = (init && init.cache) || (input && typeof input === 'object' && input.cache) || 'default';
    d.requests.push({ path: url.pathname, href: url.href, cache: mode, by: d._by || 'worker' });
    if (d.offline) throw new TypeError('Failed to fetch (no network)');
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
      async match(req, opts) {
        const k = keyOf(req);
        if (m.has(k)) return toRes(m.get(k));
        if (opts && opts.ignoreSearch) {
          const base = k.split('?')[0];
          for (const [kk, e] of m) if (kk.split('?')[0] === base) return toRes(e);
        }
        return undefined;
      },
      async put(req, res) {
        d.puts.push({ cache: name, href: keyOf(req) });
        const body = await res.text();
        m.set(keyOf(req), { status: res.status, headers: [...res.headers.entries()], body });
      },
      async add(req) {
        const res = await d.fetch(req);
        if (!res.ok) throw new TypeError('add: bad status ' + res.status);
        await this.put(req, res);
      },
      async delete(req) { return m.delete(keyOf(req)); },
      async keys() { return [...m.keys()].map((u) => ({ url: u })); },
    };
  }
  d.caches = {
    _store: store,
    async open(name) { if (!store.has(name)) store.set(name, new Map()); return cacheObj(name); },
    async has(name) { return store.has(name); },
    async delete(name) { d.deleted.push(name); return store.delete(name); },
    async keys() { return [...store.keys()]; },
    async match(req, opts) {
      const names = opts && opts.cacheName ? (store.has(opts.cacheName) ? [opts.cacheName] : []) : [...store.keys()];
      for (const n of names) { const r = await cacheObj(n).match(req, opts); if (r) return r; }
      return undefined;
    },
  };
  d.entries = (name) => (store.has(name) ? [...store.get(name).keys()].map((h) => new URL(h).pathname) : []);
  d.bodyIn = (name, pathname) => { const m = store.get(name); const e = m && m.get(ORIGIN + pathname); return e ? e.body : null; };
  d.window = (opts) => {
    const w = {
      id: 'w' + (++d.seq), type: 'window', url: ORIGIN + (opts.path || '/'), focused: false, visibilityState: 'visible',
      got: [], navigatedTo: null, answers: opts.answers || 'none', build: opts.build || '',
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
    async claim() { d.claimed++; },
    async get(id) { return d.windows.find((w) => w.id === id) || null; },
  };
  return d;
}

/* One worker: the file as the server serves it for the device's current build, run in a fresh global. */
function worker(d, root) {
  const src = fs.readFileSync(path.join(root || ROOT, 'v2/sw.js'), 'utf8').split('__GS_BUILD__').join(d.server.build);
  const handlers = {};
  const ctx = {
    location: new URL(SW_URL), URL, Response, Headers, Promise, Set, Map, Error, TypeError, JSON, console, Object, Array,
    setTimeout, clearTimeout, MessageChannel: FakeChannel, Request: FakeRequest,
    caches: d.caches, clients: d.clientsApi, fetch: d.fetch,
    registration: { update: async () => { d.updates++; } },
    skipWaiting: async () => { d.skipped++; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'v2/sw.js (build ' + d.server.build + ')' });
  return { build: d.server.build, handlers, ctx };
}

async function lifecycle(wk, type) {
  const waits = [];
  const e = { waitUntil(p) { waits.push(Promise.resolve(p)); } };
  (wk.handlers[type] || []).forEach((h) => h(e));
  try { await Promise.all(waits); return true; } catch (err) { return err; }
}
const install = (wk) => lifecycle(wk, 'install');
const activate = (wk) => lifecycle(wk, 'activate');

/* A request through the worker. If the worker does not answer it, the browser goes to the network itself. */
async function via(d, wk, p, opts) {
  opts = opts || {};
  const request = new FakeRequest(ORIGIN + p, { mode: opts.nav ? 'navigate' : (opts.mode || 'no-cors'), method: opts.method || 'GET' });
  let responded = null;
  const e = { request, clientId: opts.clientId || '', resultingClientId: opts.resultingClientId || '',
    respondWith(x) { responded = Promise.resolve(x); }, waitUntil(x) { Promise.resolve(x).catch(() => {}); } };
  (wk.handlers.fetch || []).forEach((h) => h(e));
  if (!responded) {
    d._by = 'browser';
    try {
      const res = await d.fetch(request.url);
      return { passed: true, ok: res.ok, status: res.status, text: await res.text() };
    } catch (err) { return { passed: true, error: true }; } finally { d._by = null; }
  }
  try {
    const res = await responded;
    if (!res || res.type === 'error') return { passed: false, error: true };
    return { passed: false, ok: res.ok, status: res.status, text: await res.text() };
  } catch (err) { return { passed: false, error: true, thrown: String(err && err.message) }; }
}

/* A page asks the worker which build is in charge. */
function askWorker(wk, data) {
  return new Promise((resolve) => {
    const ch = new FakeChannel();
    ch.port1.onmessage = (ev) => resolve(ev.data);
    const e = { data, ports: [ch.port2], source: null, waitUntil(p) { Promise.resolve(p).catch(() => {}); } };
    (wk.handlers.message || []).forEach((h) => h(e));
    setTimeout(() => resolve(null), 600);
  });
}

/* A device whose worker for build `b` is installed and in charge, with nothing else on it. */
async function deviceAt(b) {
  const d = device(serverFor(ROOT, b));
  const wk = worker(d);
  const ok = await install(wk);
  assert(ok === true, 'the worker for build ' + b + ' did not install: ' + (ok && ok.message));
  assert((await activate(wk)) === true, 'the worker for build ' + b + ' did not activate');
  d.requests.length = 0;
  return { d, wk };
}
const cacheOf = (b) => 'garage-saathi-v2-' + b;

/* ===================================================================================================================
 * THE WORKER
 * =================================================================================================================== */

check('install takes every file of the shell from the network with no-store, never from the browser\'s own cache', async () => {
  const d = device(serverFor(ROOT, 'A1'));
  const ok = await install(worker(d));
  assert(ok === true, 'the install failed: ' + (ok && ok.message));
  const shellReqs = d.requests.filter((r) => SHELL.indexOf(r.path) >= 0);
  const missing = SHELL.filter((p) => !shellReqs.some((r) => r.path === p && r.cache === 'no-store'));
  assert(!missing.length, 'not fetched with no-store: ' + missing.join(', '));
  const other = shellReqs.filter((r) => r.cache !== 'no-store');
  assert(!other.length, 'fetched through the browser\'s cache: ' + other.map((r) => r.path + ' (' + r.cache + ')').join(', '));
});

check('the cache is named for the build, and holds every file of the shell, each of that build', async () => {
  const { d } = await deviceAt('A2');
  const keys = await d.caches.keys();
  assert(keys.indexOf(cacheOf('A2')) >= 0, 'no cache named for the build: ' + keys.join(', '));
  const have = d.entries(cacheOf('A2'));
  const missing = SHELL.filter((p) => have.indexOf(p) < 0);
  assert(!missing.length, 'the build\'s cache lacks: ' + missing.join(', '));
  const wrong = SHELL.filter((p) => builtAs(d.bodyIn(cacheOf('A2'), p)) !== 'A2');
  assert(!wrong.length, 'files of another build in the cache: ' + wrong.join(', '));
});

check('one file failing fails the whole install, nothing of that build is kept, and the build in charge stays whole', async () => {
  const { d, wk } = await deviceAt('A3');
  d.server = serverFor(ROOT, 'B3');
  d.server.broken['/v2/screens/me.js'] = 'status500';
  const ok = await install(worker(d));
  assert(ok !== true, 'the install completed with screens/me.js answering 500');
  assert(!d.entries(cacheOf('B3')).length, 'files of the failed build were kept: ' + d.entries(cacheOf('B3')).slice(0, 5).join(', '));
  d.requests.length = 0;
  const seen = [];
  for (const p of FILES) { const r = await via(d, wk, p); seen.push([p, r.passed ? 'network' : builtAs(r.text)]); }
  const nav = await via(d, wk, '/', { nav: true });
  seen.push(['/ (navigation)', nav.passed ? 'network' : builtAs(nav.text)]);
  const notA = seen.filter((x) => x[1] !== 'A3');
  assert(!notA.length, 'the build in charge did not stay whole: ' + notA.slice(0, 6).map((x) => x[0] + '=' + x[1]).join(', '));
});

check('a file that says it is another build fails the install (a deploy landing half-way through the download)', async () => {
  const d = device(serverFor(ROOT, 'B4'));
  d.server.broken['/v2/db.js'] = 'otherBuild';
  const ok = await install(worker(d));
  assert(ok !== true, 'the install took db.js of another build');
  assert(!d.entries(cacheOf('B4')).length, 'files were kept from an install that should have failed');
});

check('a page that does not say it is this build fails the install', async () => {
  const d = device(serverFor(ROOT, 'B5'));
  d.server.broken['/v2/index.html'] = 'docOtherBuild';
  const ok = await install(worker(d));
  assert(ok !== true, 'the install took a page that says another build');
});

check('a dropped connection is tried again, and the install completes with every file', async () => {
  const d = device(serverFor(ROOT, 'B6'));
  d.server.broken['/v2/sync.js'] = 'dropOnce';
  const ok = await install(worker(d));
  assert(ok === true, 'one dropped connection failed the install: ' + (ok && ok.message));
  const have = d.entries(cacheOf('B6'));
  assert(have.indexOf('/v2/sync.js') >= 0, 'sync.js is not in the build\'s cache: ' + have.length + ' file(s) cached');
});

check('after a failed install the next try completes whole, and activating it drops the build before', async () => {
  const { d } = await deviceAt('A7');
  d.server = serverFor(ROOT, 'B7');
  d.server.broken['/v2/boot.js'] = 'drop';
  assert((await install(worker(d))) !== true, 'the first try completed with boot.js unreachable');
  delete d.server.broken['/v2/boot.js'];
  const again = worker(d);
  const ok = await install(again);
  assert(ok === true, 'the next try did not complete: ' + (ok && ok.message));
  assert((await activate(again)) === true, 'the next try did not activate');
  const missing = SHELL.filter((p) => builtAs(d.bodyIn(cacheOf('B7'), p)) !== 'B7');
  assert(!missing.length, 'the new build is not whole: ' + missing.join(', '));
  assert((await d.caches.keys()).indexOf(cacheOf('A7')) < 0, 'the build before is still kept');
});

check('fetch answers every file of the shell from its own build, and nothing is refreshed behind the page', async () => {
  const { d, wk } = await deviceAt('A8');
  d.server = serverFor(ROOT, 'B8');               // a deploy: the server now serves another build
  for (let round = 1; round <= 2; round++) {
    const seen = [];
    for (const p of FILES) { const r = await via(d, wk, p); seen.push([p, r.passed ? 'network' : builtAs(r.text)]); }
    for (const p of ['/', '/v2/', '/v2/anything']) { const r = await via(d, wk, p, { nav: true }); seen.push([p + ' (navigation)', r.passed ? 'network' : builtAs(r.text)]); }
    await sleep(30);
    const notA = seen.filter((x) => x[1] !== 'A8');
    assert(!notA.length, 'open ' + round + ' ran files of another build: ' + notA.slice(0, 6).map((x) => x[0] + '=' + x[1]).join(', '));
  }
  const net = d.requests.filter((r) => SHELL.indexOf(r.path) >= 0);
  assert(!net.length, 'shell files were fetched behind the page: ' + net.slice(0, 5).map((r) => r.path).join(', '));
});

check('GUARD activate never deletes the old app\'s cache, and takes the open pages', async () => {
  const d = device(serverFor(ROOT, 'B9'));
  const c = await d.caches.open(OLD_APP_CACHE); await c.put(ORIGIN + '/index.html', new Response('the old app'));
  const wk = worker(d);
  assert((await install(wk)) === true, 'the install failed');
  assert((await activate(wk)) === true, 'the activation failed');
  assert((await d.caches.keys()).indexOf(OLD_APP_CACHE) >= 0, 'the old app\'s cache was deleted');
  assert(d.claimed >= 1, 'the open pages were not taken');
});

check('activate drops today\'s cache of this app (garage-saathi-v2-1) and every other build of it', async () => {
  const d = device(serverFor(ROOT, 'B9b'));
  for (const n of ['garage-saathi-v2-1', 'garage-saathi-v2-0965f96']) {
    const c = await d.caches.open(n); await c.put(ORIGIN + '/v2/db.js', new Response('an older db.js'));
  }
  const wk = worker(d);
  assert((await install(wk)) === true, 'the install failed');
  assert((await activate(wk)) === true, 'the activation failed');
  const keys = await d.caches.keys();
  assert(keys.indexOf('garage-saathi-v2-1') < 0 && keys.indexOf('garage-saathi-v2-0965f96') < 0, 'an older build of this app was kept: ' + keys.join(', '));
  assert(keys.filter((k) => k.indexOf('garage-saathi-v2-') === 0).length === 1, 'more than one build of this app is kept: ' + keys.join(', '));
});

check('activate moves every page of this app: one that answers is told the build, one that cannot is reloaded and told why, the old app\'s are left alone', async () => {
  const { d } = await deviceAt('A10');
  const asks = d.window({ path: '/', answers: 'page', build: 'A10' });
  const mute = d.window({ path: '/', answers: 'none' });
  const mute2 = d.window({ path: '/v2/', answers: 'none' });
  const same = d.window({ path: '/', answers: 'page', build: 'B10' });
  const oldApp = d.window({ path: '/index.html', answers: 'none' });
  d.server = serverFor(ROOT, 'B10');
  const wk = worker(d);
  assert((await install(wk)) === true, 'the install failed');
  assert((await activate(wk)) === true, 'the activation failed');
  await sleep(50);
  const told = asks.got.find((m) => m && m.type === 'gs-build?');
  assert(told && told.build === 'B10', 'the page that answers was not told the build in charge: ' + JSON.stringify(asks.got));
  assert(!asks.navigatedTo && !same.navigatedTo, 'a page that answered was reloaded from under the person using it');
  assert(mute.navigatedTo === mute.url && mute2.navigatedTo === mute2.url, 'a page that could not answer was not reloaded onto the new build');
  const after = d.windows.filter((w) => !w.closed && w.got.some((m) => m && m.type === 'gs-moved'));
  assert(after.length === 2, 'the reloaded pages were not told why: ' + after.length);
  assert(!oldApp.got.length && !oldApp.navigatedTo, 'the old app\'s page was asked or moved: ' + JSON.stringify(oldApp.got));
});

check('a page that asks is told the build in charge, and that it is held whole', async () => {
  const { wk } = await deviceAt('A11');
  const r = await askWorker(wk, { type: 'gs-build?' });
  assert(r && r.type === 'gs-build' && r.build === 'A11' && r.whole === true, 'the worker said: ' + JSON.stringify(r));
});

check('the old app opens with no signal: its document and files from its own saved copy, never this app\'s, never written', async () => {
  const { d, wk } = await deviceAt('A12');
  const own = await d.caches.open(OLD_APP_CACHE);
  await own.put(ORIGIN + '/index.html', new Response('<html>the old app, as its own worker saved it</html>'));
  await own.put(ORIGIN + '/app.js', new Response('/* the old app.js, as its own worker saved it */'));
  await own.put(ORIGIN + '/pull?since=0', new Response('{"records":["a pull the old app\'s worker kept"]}'));
  await own.put(ORIGIN + '/', new Response('<html data-v2>this app, as the old app\'s worker saved it</html>'));
  const puts = d.puts.length;
  // With signal: exactly as before, the network.
  const online = await via(d, wk, '/index.html', { nav: true });
  assert(online.ok && /served as build A12/.test(online.text) && !/as its own worker saved it/.test(online.text),
    'with signal the old app\'s page did not come from the network: ' + String(online.text).slice(0, 80));
  d.offline = true;
  const page = await via(d, wk, '/index.html', { nav: true });
  assert(!page.error && /the old app, as its own worker saved it/.test(page.text), 'with no signal the old app did not open from its own copy: ' + JSON.stringify(page).slice(0, 160));
  const js = await via(d, wk, '/app.js');
  assert(!js.error && /the old app\.js, as its own worker saved it/.test(js.text), 'with no signal the old app\'s app.js did not come from its own copy');
  const pull = await via(d, wk, '/pull?since=0');
  assert(pull.error, 'a /pull was answered from the old app\'s cache: ' + String(pull.text).slice(0, 80));
  const ours = await via(d, wk, '/', { nav: true });
  assert(!ours.error && builtAs(ours.text) === 'A12', 'this app\'s page was not its own build with no signal: ' + String(ours.text).slice(0, 80));
  assert(d.puts.slice(puts).every((p) => p.cache !== OLD_APP_CACHE), 'something was written to the old app\'s cache');
  assert((await d.caches.keys()).indexOf(OLD_APP_CACHE) >= 0, 'the old app\'s cache is gone');
});

check('a page the worker had to answer from the network gets its files from the network too, never this cache under another build\'s page', async () => {
  const { d, wk } = await deviceAt('A13');
  // Something outside cleared the document from this build's cache, and the server has moved on.
  const c = await d.caches.open(cacheOf('A13'));
  await c.delete(ORIGIN + '/v2/index.html'); await c.delete(ORIGIN + '/v2/');
  d.server = serverFor(ROOT, 'C13');
  const nav = await via(d, wk, '/', { nav: true, resultingClientId: 'page-1' });
  assert(!nav.error && builtAs(nav.text) === 'C13', 'the page did not come from the network: ' + JSON.stringify(nav).slice(0, 120));
  const js = await via(d, wk, '/v2/db.js', { clientId: 'page-1' });
  assert(!js.error && builtAs(js.text) === 'C13', 'that page ran a file of the cache\'s build under the network\'s page: ' + builtAs(js.text));
  await sleep(20);
  assert(d.updates >= 1, 'the browser was not asked for a newer worker');
});

check('GUARD never the worker itself, nothing from another origin, nothing but GET', async () => {
  const { d, wk } = await deviceAt('A14');
  d.server = serverFor(ROOT, 'B14');
  const self = await via(d, wk, '/v2/sw.js');
  assert(self.passed, 'the worker answered a request for itself');
  const post = await via(d, wk, '/push', { method: 'POST' });
  assert(post.passed, 'a POST was intercepted');
  let crossAnswered = false;
  const req = new FakeRequest('https://elsewhere.example/v2/db.js', { mode: 'cors' });
  const e = { request: req, clientId: '', resultingClientId: '', respondWith() { crossAnswered = true; }, waitUntil() {} };
  (wk.handlers.fetch || []).forEach((h) => h(e));
  assert(!crossAnswered, 'a request to another origin was intercepted');
});

/* ===================================================================================================================
 * THE PAGE (v2/boot.js, "Moving to a new build")
 * =================================================================================================================== */

/* A stub window with what the page half reads: a service-worker container, a clock, a document whose open sheet,
 * focused field and visibility a check sets, session storage, and a reload that is only recorded. */
function page(opts) {
  opts = opts || {};
  const clock = { t: 1700000000000 };
  const timers = [];
  let timerSeq = 0;
  const listeners = {};
  const swListeners = {};
  const p = {
    clock, reloads: 0, standDowns: 0, waiting: 0, movedSaid: 0, answers: [],
    sheet: false, toastOnly: false, field: false, hidden: false, online: true,
    controller: opts.controller === undefined ? { scriptURL: ORIGIN + '/v2/sw.js', build: opts.page || 'A' } : opts.controller,
    session: {},
  };
  const NowDate = class extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } };
  const workerObj = (ctl) => ctl && Object.assign({
    postMessage(msg, transfer) {
      const port = transfer && transfer[0];
      if (msg && msg.type === 'gs-build?' && port && ctl.build != null && /\/v2\/sw\.js$/.test(ctl.scriptURL)) {
        port.postMessage({ type: 'gs-build', build: ctl.build, whole: ctl.whole !== false });
      }
    },
  }, ctl);
  const sw = {
    get controller() { return workerObj(p.controller); },
    addEventListener(type, fn) { (swListeners[type] = swListeners[type] || []).push(fn); },
    startMessages() { p.started = true; },
    getRegistration() { return Promise.resolve({ active: workerObj(p.controller), update() { p.updates = (p.updates || 0) + 1; return Promise.resolve(); } }); },
  };
  const doc = {
    get hidden() { return p.hidden; },
    documentElement: { getAttribute(n) { return n === 'data-build' ? (opts.page || 'A') : null; }, setAttribute() {}, dataset: {}, style: {} },
    get activeElement() { return p.field ? { tagName: 'INPUT' } : { tagName: 'BODY' }; },
    querySelector(sel) {
      if (/^dialog\[open\]/.test(sel)) {
        if (p.sheet) return { tagName: 'DIALOG' };
        if (p.toastOnly && sel === 'dialog[open]') return { tagName: 'DIALOG', className: 'ov-toast' };
        return null;
      }
      return null;
    },
    querySelectorAll() { return []; }, getElementById() { return null; },
    addEventListener(type, fn) { (listeners['doc:' + type] = listeners['doc:' + type] || []).push(fn); },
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
    /* Each timer by its own id: advance() sorts the list, so an index cleared another timer (found 26 Nov: a
     * page's wait for its worker's answer was cancelled by its own move timer). */
    setTimeout(fn, ms) { const id = ++timerSeq; timers.push({ id, at: clock.t + (ms || 0), fn }); return id; },
    clearTimeout(id) { const x = timers.find((t) => t.id === id); if (x) x.fn = null; },
    setInterval() { return 0; }, clearInterval() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    Sync: {
      standDown() { p.standDowns++; },
      // Boot.start() awaits these before it enters (round 2's once-per-device moves); a check can hold the first.
      settleOwn() { return opts.holdStart ? new Promise((res) => { p.releaseStart = res; }) : Promise.resolve(); },
      settleCopies() { return Promise.resolve(0); },
    },
    // Since 26 Nov the note says what the page waits for (test_v2_open_page.js): counted here when one is put up.
    Shell: { updateNotice(reason) { if (reason) p.waiting++; return {}; }, updatedWhileOpen() { p.movedSaid++; return {}; } },
    Router: { current() { return { id: 'jobs', params: null }; } },
  };
  w.window = w; w.self = w;
  const ctx = vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'v2/boot.js'), 'utf8'), ctx, { filename: 'v2/boot.js' });
  p.Boot = ctx.Boot;
  p.signedIn = (yes) => { ctx.Boot.S.user = yes ? { id: 'u-owner', role: 'owner' } : null; };
  p.touch = () => (listeners.pointerdown || []).forEach((f) => f({}));
  // Let the page's promises settle (a MessageChannel answer is a real tick).
  p.settle = async () => { for (let i = 0; i < 4; i++) await sleep(2); };
  // Move the clock and run what fell due.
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
  // The worker taking over asks this page which build it runs, and says its own.
  p.workerAsks = async (build, extra) => {
    const ch = new FakeChannel();
    let answer = null;
    ch.port1.onmessage = (ev) => { answer = ev.data; p.answers.push(ev.data); };
    const src = { scriptURL: ORIGIN + '/v2/sw.js' };
    (swListeners.message || []).forEach((f) => f({ data: Object.assign({ type: 'gs-build?', build }, extra || {}), ports: [ch.port2], source: src }));
    await p.settle();
    return answer;
  };
  p.workerSays = async (data) => { (swListeners.message || []).forEach((f) => f({ data, ports: [], source: { scriptURL: ORIGIN + '/v2/sw.js' } })); await p.settle(); };
  p.controllerChanges = async (ctl) => { p.controller = ctl; (swListeners.controllerchange || []).forEach((f) => f({})); await p.settle(); };
  p.watch = async () => { assert(typeof ctx.Boot._watchBuild === 'function', 'v2/boot.js has no page half of a move (Boot._watchBuild)'); ctx.Boot._watchBuild(); await p.settle(); };
  p.state = () => ctx.Boot._moveState();
  return p;
}

check('a page answers the worker that takes over with the build it runs', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  const a = await p.workerAsks('B');
  assert(a && a.type === 'gs-page' && a.build === 'A', 'the page answered: ' + JSON.stringify(a));
});

/* Since 26 Nov a page that waits keeps syncing unless the build in charge keeps records under other rules
 * (test_v2_open_page.js); here the worker says another copy contract, so this page must stop at once. */
check('a page of another build whose worker keeps records under other rules stops fetching and sending at once, and moves when nobody is in the middle of anything', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(true);
  p.touch();
  await p.workerAsks('B', { contract: 2 });
  assert(p.standDowns === 1, 'the page did not stop its sync when a newer build with other copy rules took charge');
  assert(p.reloads === 0, 'the page reloaded 0 s after a touch');
  await p.advance(16000);
  assert(p.reloads === 1, 'the page did not move after 15 s untouched: reloads ' + p.reloads);
  /* CHANGED ON PURPOSE, round 5 (27 Nov 2026): the screen to come back to is no longer written into the move's own
   * note. It is the entry the tab is on in its own history, kept by v2/history.js on every move and read at the next
   * start for a reload and a move alike (the order: one mechanism; test_v2_history.js holds that half). The note says
   * when the page moved and from which build to which, which is what the move-again guard reads. */
  const kept = JSON.parse(p.session.v2Moved || 'null');
  assert(kept && kept.from === 'A' && kept.to === 'B' && kept.at > 0, 'the move did not note when and from which build it moved: ' + p.session.v2Moved);
  assert(!('id' in kept) && !('params' in kept), 'the move note still carries a screen of its own: ' + p.session.v2Moved);
});

check('a page waits while a sheet is open or a field has the cursor, says why (never over a sheet), and moves when they finish', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(true);
  p.sheet = true; p.field = true;      // somebody typing in the sheet (26 Nov: the cursor too, so "nothing over a sheet" is held here)
  await p.workerAsks('B');
  await p.advance(120000);
  assert(p.reloads === 0, 'the page reloaded with a sheet open');
  // A toast opens inside an open sheet, at its foot, over its Save (seen by hand): nothing is said over a sheet.
  assert(p.waiting === 0, 'a note was put up over an open sheet');
  p.sheet = false; p.field = true;
  await p.advance(60000);
  assert(p.reloads === 0, 'the page reloaded with a field holding the cursor');
  assert(p.waiting === 1, 'the person was not told a new version waits for them (' + p.waiting + ')');
  p.field = false;
  p.touch();
  await p.advance(5000);
  assert(p.reloads === 0, 'the page reloaded 5 s after the last touch');
  await p.advance(12000);
  assert(p.reloads === 1, 'the page did not move once they had finished');
});

check('a toast is not a sheet: a page with only a toast up still moves', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(true);
  p.toastOnly = true;
  await p.workerAsks('B');
  await p.advance(16000);
  assert(p.reloads === 1, 'a toast held the move like a sheet');
});

check('on the sign-in screen, and when out of sight, a page moves at once', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(false);
  p.touch();
  await p.workerAsks('B');
  await p.advance(1000);
  assert(p.reloads === 1, 'the sign-in screen did not move at once');
  const q = page({ page: 'A' });
  await q.watch();
  q.signedIn(true);
  q.touch();
  q.hidden = true;
  await q.workerAsks('B');
  await q.advance(1000);
  assert(q.reloads === 1, 'a page out of sight waited 15 s');
  const r = page({ page: 'A' });
  await r.watch();
  r.signedIn(true);
  r.hidden = true; r.sheet = true;
  await r.workerAsks('B');
  await r.advance(60000);
  assert(r.reloads === 0, 'a page out of sight was reloaded with a sheet open');
});

check('a page of the build in charge stays, unless the worker before round 2b put it together', async () => {
  const p = page({ page: 'B', controller: { scriptURL: ORIGIN + '/v2/sw.js', build: 'B' } });
  await p.watch();
  p.signedIn(true);
  await p.workerAsks('B');
  await p.advance(30000);
  assert(p.reloads === 0 && p.standDowns === 0, 'a page of the build in charge moved or stopped syncing');
  // Served by a worker that cannot say which build it serves: it refreshed each file on its own.
  const q = page({ page: 'B', controller: { scriptURL: ORIGIN + '/v2/sw.js', build: null } });
  await q.watch();
  q.signedIn(true);
  await q.advance(4000);
  await q.workerAsks('B');
  await q.advance(16000);
  assert(q.reloads === 1, 'a page put together by the worker before round 2b did not move onto the whole build');
  // Loaded from the network (no worker yet, or the old app's): the server's build, and it stays.
  const n = page({ page: 'B', controller: null });
  await n.watch();
  n.signedIn(true);
  await n.workerAsks('B');
  await n.advance(30000);
  assert(n.reloads === 0, 'a page loaded from the network moved onto the same build');
});

check('no loop: the old app\'s worker moves nothing, a build not held whole is not moved onto, and a page moves once', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(true);
  await p.controllerChanges({ scriptURL: ORIGIN + '/sw.js', build: null });
  await p.advance(30000);
  assert(p.reloads === 0 && p.standDowns === 0, 'the old app\'s worker taking the scope moved this page');
  const q = page({ page: 'A' });
  await q.watch();
  q.signedIn(true);
  await q.workerAsks('B', { whole: false });
  await q.advance(30000);
  assert(q.reloads === 0, 'the page moved onto a build its worker does not hold whole');
  const r = page({ page: 'A' });
  r.session.v2Moved = JSON.stringify({ at: r.clock.t - 1000 });
  await r.watch();
  r.signedIn(true);
  await r.workerAsks('B');
  await r.advance(60000);
  assert(r.reloads === 0, 'the page moved again within two minutes of its last move');
  await r.advance(70000);
  assert(r.reloads === 1, 'the page never moved after the two minutes');
  const s = page({ page: 'A' });
  await s.watch();
  s.signedIn(true);
  await s.workerAsks('B');
  await s.workerAsks('C');
  await s.advance(40000);
  assert(s.reloads === 1, 'one page reloaded ' + s.reloads + ' times');
});

check('with the old app\'s worker in charge and no signal, a page waits rather than reload into nothing', async () => {
  const p = page({ page: 'A' });
  await p.watch();
  p.signedIn(true);
  p.touch();
  await p.workerAsks('B');
  assert(p.reloads === 0, 'the page reloaded at once, 0 s after a touch');
  p.controller = { scriptURL: ORIGIN + '/sw.js', build: null };
  p.online = false;
  await p.advance(60000);
  assert(p.reloads === 0, 'the page reloaded with no signal and no worker of this app to open it');
  p.online = true;
  await p.advance(2000);
  assert(p.reloads === 1, 'the page did not move once the signal was back');
});

check('a page never moves in the middle of its own start, where the once-per-device moves run', async () => {
  const p = page({ page: 'A', holdStart: true });
  const started = p.Boot.start();
  await p.settle();
  assert(typeof p.releaseStart === 'function', 'the start did not reach round 2\'s once-per-device moves');
  await p.workerAsks('B');
  await p.advance(30000);
  assert(p.reloads === 0, 'the page reloaded while its start was still running');
  p.releaseStart();
  await started;
  await p.advance(2000);
  assert(p.reloads === 1, 'the page did not move once its start had finished: reloads ' + p.reloads);
});

check('a page the worker reloaded says it was updated while it was open', async () => {
  const p = page({ page: 'B' });
  await p.watch();
  await p.workerSays({ type: 'gs-moved', build: 'B' });
  assert(p.movedSaid === 1, 'nothing was said after the worker reloaded the page');
});

/* =================================================================================================================== */
(async () => {
  for (const c of cases) {
    if (ONLY && c.name.indexOf(ONLY) < 0) continue;
    ran++;
    try { await c.fn(); results.push(['ok', c.name]); console.log('  ok    ' + c.name); }
    catch (e) { fails++; results.push(['FAIL', c.name, e.message]); console.log('  FAIL  ' + c.name + '\n        ' + e.message); }
  }
  console.log('\n' + (ran - fails) + ' passed, ' + fails + ' failed (' + ROOT + ')');
  process.exit(fails ? 1 : 0);
})();
