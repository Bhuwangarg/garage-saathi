/* Saathi Next's service worker (next/sw.js), run in a vm against a fake server, a fake Cache Storage and the page's
 * own requests: what a warm open costs, what a deploy does to the next open, and what is kept for an open with no
 * signal. The paths in a real Chrome against the real server are test_next_sw_browser.js.
 *
 * Run: node test_next_sw.js                    (needs no browser; exits non-zero on any failure)
 *      NEXT_SW_ROOT=<a tree> node test_next_sw.js   runs the checks against that tree's next/sw.js
 *
 * The speed audit of 17 Dec (#5a): the worker asked the network first for every shell file, so every open
 * downloaded the whole shell (69 requests, 1.86 MB) before anything showed. What it must do instead, and what it
 * must not give up for it:
 *   1. a warm open of the build it keeps asks the server one small question and no file of the shell, and gives the
 *      page nothing that makes Chrome fetch the file again behind it (the server's stale-while-revalidate)
 *   2. the very next open after a deploy runs the new build, however slow the line, as long as files keep coming;
 *      the build before goes only once the new one is whole, and the deploy's files are downloaded once
 *   3. a deploy that cannot be taken whole (a file failing, a file of v2 saying another build, the server moving on
 *      while the files come, a file that never comes) is never run and never kept: the open runs the build kept
 *      before, whole, and so does an open with no signal. Builds never mix, in a page or in a cache
 *   4. with no signal, the newest whole build opens, every file from it
 *   5. a server that names no build the worker can key on ("dev-..." is named by v2/'s files alone; or no name at
 *      all) gets the rules before this change: each file from the network first, its copy kept; and a device moving
 *      between such a server and one that names its builds opens, with no signal, what it last ran
 *   6. "/" that is no longer this app's (NEXT_AT_ROOT switched off) is v2's page as the server sends it
 *   7. a page opened from one build keeps getting that build's files while the next is on its way
 *   8. a line slower than every wait of the worker still installs, and still gets each deploy: by the open after the
 *      one that heard of it late, at the latest
 *   9. a deploy that adds a shell file or takes one away (it brings a worker of its own) runs at the very next open,
 *      from the server and not from the browser's copies of the build before; the worker in charge keeps none of it,
 *      so the deploy's own worker keeps it whole, the new file with it
 *  10. two workers share the device's caches (the one in charge and the deploy's own, installing): neither deletes
 *      what the other is writing or has kept whole -- the build before may be gone by then -- and once one has a build
 *      whole the other writes nothing more into it
 *  11. a page that is left open and asks which build is newest is told the server's once that is whole on the device, so
 *      that loading it again shows it at once; of a build that cannot be had it hears nothing (next/session.js,
 *      test_next_left_open_browser.js)
 * Each was broken once in next/sw.js, alone, and watched go red; the commits that added and changed this file name the
 * breaks.
 *
 * RED BEFORE: NEXT_SW_ROOT=<a tree of the commit before> node test_next_sw.js. Against the network-first worker every
 * check is red but 5, 6 and 12: GUARDS, what it got right and the fast open must not give up. (15, 18 and 19 are red
 * there only because it keeps no cache per build to wait for; 16 because its warm open on the slow line downloads the
 * shell.) 16-19 were also red against the first version of this change: a device on a slow line could not install
 * it (16); a deploy that added a shell file was kept without that file (17); a download ending badly deleted the build
 * the other worker was writing (18), or the one it had kept whole in place of the build before, leaving the device
 * with no build at all (19). */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(process.env.NEXT_SW_ROOT || __dirname);
const SRC = fs.readFileSync(path.join(ROOT, 'next', 'sw.js'), 'utf8');
const ORIGIN = 'https://garage.test';
const SW_URL = ORIGIN + '/next/sw.js';

/* SHELL and ALSO, read out of the source as test_next_frame.js reads them: what a page of this app asks for. */
const quoted = (m) => (m ? (m[1].match(/'([^']+)'/g) || []).map((q) => q.slice(1, -1)) : []);
const SHELL = quoted(/const SHELL = \[([\s\S]*?)\];/.exec(SRC));
const ALSO = quoted(/const ALSO = \[([\s\S]*?)\];/.exec(SRC));
const abs = (u) => new URL(u, SW_URL).href;
const FILES = Array.from(new Set(SHELL.concat(ALSO).map(abs)));
const KEPT = new Set(FILES.map((u) => new URL(u).pathname));
const DOCS = new Set([abs('./'), abs('index.html')]);
/* What the page itself asks for once its document is in: everything but the document. */
const PAGE_FILES = FILES.filter((u) => !DOCS.has(u));
const isShellFile = (href) => { const u = new URL(href); return !u.search && KEPT.has(u.pathname); };
/* The <link>/<script> list a page names: SHELL without the document, as index.html has it. */
const NAMED = SHELL.filter((u) => u !== './' && u !== 'index.html');
/* next/sw.js as a deploy that adds or removes shell files ships it: SHELL changed, and nothing else. */
function srcWith(add, drop) {
  return SRC.replace(/const SHELL = \[([\s\S]*?)\];/, (m, body) => {
    let b = body;
    (drop || []).forEach((u) => { b = b.replace("  '" + u + "',\n", ''); });
    return 'const SHELL = [' + b.replace("  'desk.js',\n", (add || []).map((u) => "  '" + u + "',\n").join('') + "  'desk.js',\n") + '];';
  });
}

/* Timers run a hundred times faster than the worker asks: its waits for an answer are seconds, these are tens of ms.
 * What this machine has to do itself is not the server's time, so a wait starts once all that is there already has been
 * handed over. Counted from the moment it was asked for, the worker's 3 s (30 ms here) ran out on a busy machine with the
 * server's answer lying ready: 53 answers of the download that had just failed were handed over first (1 Jan 2027: check
 * 3 red in 1 of 2 runs on GitHub, in 6 of 48 with 24 at once here). */
function later(f, ms) { const t = { on: null, at: setImmediate(() => { t.on = setTimeout(f, ms); }) }; return t; }
function forget(t) { if (t) { clearImmediate(t.at); clearTimeout(t.on); } }
const fast = { setTimeout: (f, ms) => later(f, Math.max(1, (ms || 0) / 100)), clearTimeout: forget };

/* ---------------------------------------------------------------- the world: a server, the device's caches */

const named = (name, words) => Object.assign(new Error(words), { name });

function world() {
  const srv = {
    build: 'a1b2c3d',        // what every file of v2 says it is (X-GS-Build); null: the server says nothing
    rev: 1,                  // what changes between two "dev-" builds that the build's name does not show
    root: 'next',            // what the server answers "/" with: 'next' (NEXT_AT_ROOT=1) or 'v2'
    saysRoot: true,          // the server says beside its build when "/" is this app's (X-GS-Root); one from before does not
    down: false,             // no signal: every request fails at once
    fail: new Set(),         // paths answered 500
    hang: new Set(),         // paths never answered
    lose: new Set(),         // paths whose next answer is lost on the way (once)
    lie: {},                 // path of a v2 file -> the build it says, when not srv.build
    onRequest: null,         // called with each request's address as it arrives (a deploy in the middle of a take)
    slow: 0,                 // ms between one file's answer and the next (a slow line): files come one at a time
    nextAt: 0,
    queued: false,           // with slow: each file is what the server has when its turn comes, and fails if the signal
                             // has gone by then (a request waiting behind others), not what it had when it was asked
    delivered: 0,            // with slow: the files that came (a download stopped before its turn is not one)
    paused: null,            // with slow, an array: files asked for wait in it, in turn, until they are let go
    late: 0,                 // ms before the server says which build it is (a line slower than the worker's waits)
    work: 0,                 // ms this machine has to work for each answer, as on a busy one: not the server's time
    add: [],                 // shell entries a deploy adds: its page names them, and they are served
    drop: [],                // shell entries a deploy removes: its page no longer names them, and they are gone
    log: []                  // every address the server was asked for, in order
  };
  const stores = new Map();  // cache name -> Map(href -> response), in the order the caches were made
  const keyOf = (q) => new URL(typeof q === 'string' ? q : q.url, SW_URL).href;

  /* An answer. Its body travels as `body` (what a worker passes on to new Response) and is read as _body. body.beside:
   * a clone of it was read to its end, which a page must not be given (openApp holds it). */
  function respond(href, status, body, headers) {
    const h = new Headers(headers || {}), b = { cancel() {}, _text: body, beside: false };
    const read = (v) => () => Promise.resolve(v());
    const r = {
      url: href, status, ok: status >= 200 && status < 300, redirected: false, body: b,
      headers: h,
      clone: () => {
        const c = respond(href, status, body, h);
        ['text', 'blob', 'arrayBuffer'].forEach((k) => { const f = c[k]; c[k] = () => f().then((v) => { b.beside = true; return v; }); });
        return c;
      },
      text: read(() => body),
      blob: read(() => ({ _text: body })),
      arrayBuffer: read(() => Buffer.from(body)),
      _body: body
    };
    return r;
  }
  /* What the server sends: the build and the file it is, so a check can read off every answer which build it came from. */
  const pathOf = (u) => new URL(u, SW_URL).pathname;
  function serve(href) {
    const u = new URL(href);
    let p = u.pathname;
    if (srv.fail.has(p)) return respond(href, 500, 'server error', {});
    if (p === '/next' || p === '/next/') p = '/next/index.html';
    if (p === '/' && srv.root === 'v2') return respond(href, 200, '<base href="/v2/"> v2 page ' + srv.build, {});
    if (p === '/') p = '/next/index.html';
    if (srv.fail.has(p)) return respond(href, 500, 'server error', {});
    const named = NAMED.filter((n) => srv.drop.indexOf(n) < 0).concat(srv.add);
    if (!(KEPT.has(p) && srv.drop.map(pathOf).indexOf(p) < 0) && srv.add.map(pathOf).indexOf(p) < 0) return respond(href, 404, 'not found', {});
    const said = p.indexOf('/v2/') === 0 && srv.build ? srv.lie[p] || srv.build : null;
    // the page names its files as index.html does, after the line that says which build it is
    const page = p === '/next/index.html' ? '<base href="/next/"> ' : '';
    const tags = page ? '\n<!-- <script src="not-a-file.js"></script> -->\n' + named.map((n) => (/\.css$/.test(n)
      ? '<link rel="stylesheet" href="' + n + '">' : '<script src="' + n + '"></script>')).join('\n') + '\n</html>\n' : '';
    // the cache words sync_server.py sends with every file of the app, for the edge and the browser's own cache
    const h = { 'Cache-Control': 'public, max-age=0, s-maxage=600, stale-while-revalidate=86400' };
    if (said) h['X-GS-Build'] = said;
    if (said && srv.root === 'next' && srv.saysRoot) h['X-GS-Root'] = 'next';
    return respond(href, 200, page + 'build ' + srv.build + '.' + srv.rev + ' ' + p + tags, h);
  }
  /* The browser's own HTTP cache, when W.swr: what sync_server.py's cache words (max-age=0, stale-while-revalidate)
   * make Chrome do with a request that does not say otherwise -- answer with the copy it holds at once, however old,
   * and fetch the file again behind it. 'no-cache', 'reload' and 'no-store' go to the server. */
  const http = new Map();
  function fetch(input, init) {
    const href = new URL(typeof input === 'string' ? input : input.url, SW_URL).href;
    const mode = (init && init.cache) || (typeof input === 'object' && input.cache) || 'default';
    const signal = (init && init.signal) || (typeof input === 'object' && input.signal) || null;
    if (W.swr && mode === 'default' && http.has(href)) {
      const old = http.get(href);
      net(href).then((r) => { if (r.ok) http.set(href, r); }, () => {});
      return Promise.resolve(old.clone());
    }
    return net(href, signal).then((r) => { if (W.swr && mode !== 'no-store' && r.ok) http.set(href, r); return r; });
  }
  function net(href, signal) {
    if (srv.down) return Promise.reject(new TypeError('Failed to fetch'));
    srv.log.push(href);
    if (srv.onRequest) srv.onRequest(href);
    const p = new URL(href).pathname;
    if (srv.hang.has(p)) return new Promise(() => {});
    if (srv.lose.delete(p)) return Promise.reject(new TypeError('Failed to fetch'));
    const r = serve(href);
    // which build it is, answered at once and arriving `late` ms after (a slow line)
    if (srv.late && new URL(href).search) return new Promise((res) => later(() => res(r), srv.late));
    if (srv.slow && !new URL(href).search) {
      return new Promise((res, rej) => {
        const go = () => {
          const at = Math.max(Date.now(), srv.nextAt) + srv.slow;
          srv.nextAt = at;
          setTimeout(() => {
            if (signal && signal.aborted) rej(new Error('AbortError'));       // a download stopped: this never comes
            else if (srv.queued && srv.down) rej(new TypeError('Failed to fetch'));
            else { srv.delivered++; res(srv.queued ? serve(href) : r); }
          }, at - Date.now());
        };
        if (srv.paused) srv.paused.push(go); else go();
      });
    }
    return new Promise((res) => setImmediate(() => {
      for (const t0 = Date.now(); Date.now() - t0 < srv.work;);
      res(r);
    }));
  }

  function cacheOf(m, n) {
    return {
      put: (q, r) => {
        if (W.breaks) { W.breaks = false; return Promise.reject(named('NetworkError', 'Cache.put() encountered a network error')); }
        if (W.room <= 0) return Promise.reject(named(W.refusal, 'no room'));
        W.room--;
        m.set(keyOf(q), r);
        if (W.onPut) W.onPut(n, keyOf(q));
        return Promise.resolve();
      },
      match: (q) => Promise.resolve(m.get(keyOf(q))),
      keys: () => Promise.resolve(Array.from(m.keys()).map((url) => ({ url }))),
      delete: (q) => Promise.resolve(m.delete(keyOf(q)))
    };
  }
  /* W.dead: every call to Cache Storage fails, as Chrome's do on a disk that cannot be read. */
  const alive = (f) => function () { return W.dead ? Promise.reject(named('UnknownError', 'Unexpected internal error.')) : f.apply(null, arguments); };
  const caches = {
    open: (n) => { if (!stores.has(n)) stores.set(n, new Map()); return Promise.resolve(cacheOf(stores.get(n), n)); },
    has: (n) => Promise.resolve(stores.has(n)),
    delete: (n) => Promise.resolve(W.deletes ? stores.delete(n) : false),
    keys: () => Promise.resolve(Array.from(stores.keys())),
    match: (q, o) => {
      if (o && o.cacheName) return Promise.resolve(stores.has(o.cacheName) ? stores.get(o.cacheName).get(keyOf(q)) : undefined);
      for (const m of stores.values()) if (m.has(keyOf(q))) return Promise.resolve(m.get(keyOf(q)));
      return Promise.resolve(undefined);
    }
  };
  Object.keys(caches).forEach((k) => { caches[k] = alive(caches[k]); });
  /* deletes: false -- Cache Storage keeps what the worker deletes, as it does when the worker is stopped before it
   * gets that far: two builds kept whole side by side. */
  const W = { srv, stores, caches, fetch, respond, deletes: true, swr: false, onPut: null,   // onPut(cache, href): as each is written
    room: Infinity,          // how many files Cache Storage still takes before it refuses every write (a full disk),
    refusal: 'QuotaExceededError',   // ...and what it calls that
    breaks: false,           // the next file it writes: the download breaks off in the middle
    dead: false };
  return W;
}
/* What a power cut soon after a file was written leaves of it: nothing, or a file cut short, for which Chrome answers
 * nothing either ('gone'); or a file that answers like any other and fails while it is read ('unreadable'). Chrome 109,
 * the office's, does not say so: what it could read of the file is all it gives, as if that were the file, and of the
 * page that was nothing ('empty'; 'half' for a page longer than it reads at once). */
function damage(W, cache, href, how) {
  const m = W.stores.get(cache);
  assert.ok(m && m.has(href), cache + ' does not hold ' + href);
  if (how === 'gone') { m.delete(href); return; }
  if (how === 'empty' || how === 'half') {
    const was = m.get(href);
    m.set(href, W.respond(was.url, was.status, how === 'half' ? was._body.slice(0, was._body.length / 2) : '', was.headers));
    return;
  }
  const lost = () => Promise.reject(new TypeError('Failed to fetch'));
  const r = Object.assign({}, m.get(href), { _body: 'cannot be read', body: { cancel() {}, _text: 'cannot be read' }, text: lost, blob: lost, arrayBuffer: lost });
  r.clone = () => r;
  m.set(href, r);
}

/* A worker of the source under test, in this world. Every instance shares the world's server and caches, as two
 * workers of one device share its Cache Storage. */
function worker(W, src) {
  const listeners = {};
  const self = {
    location: { href: SW_URL, origin: ORIGIN, pathname: '/next/sw.js' },
    addEventListener: (n, f) => { listeners[n] = f; },
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve(), matchAll: () => Promise.resolve([]) },
    registration: { scope: ORIGIN + '/next/', update: () => { made.updates++; return Promise.resolve(); } }
  };
  const made = { listeners, updates: 0 };                  // updates: how often it asked the browser for its own newer copy
  self.self = self;
  function Request(u, init) {
    const from = u && typeof u === 'object' && u.url ? u : { url: String(u) };   // a Request made from another keeps its address and mode
    this.url = new URL(from.url, SW_URL).href; this.method = 'GET'; this.mode = from.mode; this.cache = from.cache;
    Object.assign(this, init || {});
  }
  function Response(body, init) {
    const passed = body && typeof body === 'object' && '_text' in body;
    const r = W.respond('', (init && init.status) || 200, passed ? body._text : String(body), (init && init.headers) || {});
    if (passed) r.body.beside = body.beside;
    return r;
  }
  const ctx = vm.createContext(Object.assign({ self, URL, Request, Response, Headers, AbortController, fetch: W.fetch, caches: W.caches, console }, fast));
  vm.runInContext(src || SRC, ctx);
  return made;
}

/* An event's lifetime: what it was answered with, and every promise it was kept alive for, waited out. */
function lifetime() {
  const held = [];
  return {
    waitUntil: (p) => { held.push(Promise.resolve(p).catch(() => {})); },
    async settle() { let n; do { n = held.length; await Promise.all(held); } while (held.length !== n); }
  };
}
async function install(w) {
  const life = lifetime();
  let p = null;
  w.listeners.install({ waitUntil: (x) => { p = Promise.resolve(x); life.waitUntil(x); } });
  await p;
  if (w.listeners.activate) {
    const a = lifetime();
    w.listeners.activate({ waitUntil: a.waitUntil });
    await a.settle();
  }
}
/* One fetch event. `called`: the worker answered it (respondWith); otherwise the browser would go to the network. */
function ask(w, href, o) {
  const life = lifetime();
  let answered = null;
  w.listeners.fetch(Object.assign({
    request: { method: 'GET', url: href, mode: (o && o.mode) || 'no-cors' },
    clientId: (o && o.clientId) || '', resultingClientId: (o && o.resultingClientId) || '',
    respondWith: (x) => { answered = Promise.resolve(x); life.waitUntil(answered); },
    waitUntil: life.waitUntil
  }));
  return { called: answered !== null, answered: answered || Promise.resolve(null), settle: life.settle };
}
/* An open of the app: the page, then every file the page asks for, as one tab (`client`) would. Each answer is read for
 * the build it came from. A file the worker leaves to the network is fetched from the server, as the browser would. */
async function openApp(W, w, at, client, o) {
  const nav = ask(w, ORIGIN + at, { mode: 'navigate', resultingClientId: client });
  assert.ok(nav.called, 'the worker did not answer the page at ' + at);
  const doc = await nav.answered.catch((e) => ({ error: e }));
  const atDoc = Array.from(W.stores.keys());              // the caches there were when the page was answered
  const files = {};
  const byWorker = new Set();                              // the files the worker answered (the rest went to the network)
  const want = (o && o.files) || PAGE_FILES;
  if (!doc.error && doc.ok !== false) {
    await Promise.all(want.map(async (href) => {
      const q = ask(w, href, { clientId: client });
      if (q.called) byWorker.add(new URL(href).pathname);
      const p = q.called ? q.answered : W.fetch(href);
      // A file that never comes: asked for, as the page asks, and not waited for.
      if (o && o.skip && o.skip.has(new URL(href).pathname)) { p.catch(() => {}); files[new URL(href).pathname] = { skipped: true }; return; }
      files[new URL(href).pathname] = await p.catch((e) => ({ error: e }));
      await q.settle();
    }));
  }
  if (!(o && o.noSettle)) await nav.settle();
  /* Chrome now and then gave a page nothing of an answer whose clone the worker had read to its end first (next/sw.js,
     again): kit.js came empty at 5 opens of 172 on a slowed machine, and the app was a blank page. Every open here. */
  const beside = [['the page', doc]].concat(Object.keys(files).map((k) => [k, files[k]])).filter(([, r]) => r && r.body && r.body.beside).map(([k]) => k);
  assert.deepStrictEqual(beside, [], 'given to the page beside a clone that was read first');
  return { doc, files, atDoc, byWorker };
}
/* Waits, in real time, until fn() is true. */
async function until(fn) {
  for (let i = 0; i < 1000 && !fn(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(fn(), 'waited 5 s for ' + fn);
}
const buildOf = (r) => (r && r._body && (/build (\S+)\.\d+ /.exec(r._body) || [])[1]) || (r && r.error ? 'error' : r && r.status ? 'status ' + r.status : 'nothing');
/* Every answer of an open, by the build it came from. */
function builds(o) {
  const out = {};
  [['(the page)', o.doc]].concat(Object.keys(o.files).map((k) => [k, o.files[k]])).forEach(([k, r]) => {
    if (r && r.skipped) return;
    const b = buildOf(r);
    (out[b] = out[b] || []).push(k);
  });
  return out;
}
function allOf(o, build, what) {
  const by = builds(o);
  const others = Object.keys(by).filter((b) => b !== build);
  assert.ok(!others.length, what + ': answers of another build or none: '
    + others.map((b) => b + ' x' + by[b].length + ' (' + by[b].slice(0, 3).join(', ') + ')').join('; '));
}
const shellAsked = (log) => log.filter(isShellFile);
/* What of [name, answer] a page was given that says stale-while-revalidate: the server's words, for the edge and the
 * browser's own cache. Given to a page with them, a file is fetched again by Chrome behind the page, past the worker --
 * 54 of the shell's on a warm open, measured in test_next_sw_browser.js. */
const sayStale = (pairs) => pairs.filter(([, r]) => /stale-while-revalidate/.test((r && r.headers && r.headers.get('Cache-Control')) || '')).map(([k]) => k);

/* ---------------------------------------------------------------- the checks, one after another */

const checks = [];
function check(name, fn) { checks.push({ name, fn }); }

check('1. a warm open of the build the device keeps asks the server one small question, and no file of the shell', async () => {
  const W = world(), w = worker(W);
  await install(w);
  await openApp(W, w, '/next/', 'tab-1');
  W.srv.log = [];
  const o = await openApp(W, w, '/next/', 'tab-2');
  allOf(o, 'a1b2c3d', 'the warm open');
  assert.deepStrictEqual(shellAsked(W.srv.log), [], 'files of the shell downloaded again on a warm open (' + shellAsked(W.srv.log).length + ')');
  assert.ok(W.srv.log.length <= 1, 'a warm open asked the server ' + W.srv.log.length + ' things: ' + W.srv.log.slice(0, 4).join(', '));
  // ...and none behind it
  const behind = sayStale([['(the page)', o.doc]].concat(Object.keys(o.files).map((k) => [k, o.files[k]])));
  assert.deepStrictEqual(behind, [], 'answers given from the build kept still say stale-while-revalidate (' + behind.length + ')');
});

check('2. the very next open after a deploy runs the new build, downloading each file once; the next open is warm again', async () => {
  const W = world(), w = worker(W);
  await install(w);
  await openApp(W, w, '/next/', 'tab-1');
  W.srv.build = 'b2c3d4e';
  W.srv.log = [];
  const o = await openApp(W, w, '/next/', 'tab-2');
  allOf(o, 'b2c3d4e', 'the first open after the deploy');
  const twice = shellAsked(W.srv.log).filter((h, i, a) => a.indexOf(h) !== i);
  assert.deepStrictEqual(twice, [], 'the deploy\'s files were downloaded twice (page and cache apart)');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-3'), 'b2c3d4e', 'an open with no signal after the deploy');
  W.srv.down = false;
  W.srv.log = [];
  allOf(await openApp(W, w, '/next/', 'tab-4'), 'b2c3d4e', 'the warm open after');
  assert.deepStrictEqual(shellAsked(W.srv.log), [], 'the open after the deploy\'s open downloaded the shell again');
  W.srv.build = 'c3d4e5f';
  W.srv.late = 20;                                         // 2 s in the worker's time, which waits for 3
  allOf(await openApp(W, w, '/next/', 'tab-5'), 'c3d4e5f', 'the first open after a deploy the server took 2 s to name');
});

check('3. a deploy whose files cannot all be taken is never run and never kept: the build kept before opens whole, with signal and without, and the deploy arrives once it can', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.work = 1;            // a busy machine: the files asked for with the one that fails are still being handed over at the last open
  W.srv.fail.add('/next/screens/money.js');
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'a1b2c3d', 'the open of a deploy one of whose files failed');
  assert.ok(!W.stores.has('garage-saathi-next-build-b2c3d4e'), 'the files of a deploy that could not be taken were left in Cache Storage');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal after a deploy that could not be taken whole');
  W.srv.down = false;
  W.srv.fail.clear();
  allOf(await openApp(W, w, '/next/', 'tab-3'), 'b2c3d4e', 'the open once the deploy can be taken');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-4'), 'b2c3d4e', 'with no signal after that');
});

check('4. a file of v2 that says another build, or the server moving on while the files come, writes nothing: builds never mix', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.lie['/v2/db.js'] = 'f00f00f';
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'a1b2c3d', 'the open of a deploy whose db.js said another build');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal after a take where db.js said another build');

  const W2 = world(), w2 = worker(W2);
  await install(w2);
  W2.srv.build = 'b2c3d4e';
  let n = 0;
  // a deploy lands while the files come, after the last of v2's (which say their build): only the server's own
  // answer once they are all in can show it
  W2.srv.onRequest = (href) => { if (++n === 60) { assert.ok(new URL(href).pathname.indexOf('/next/') === 0, href); W2.srv.build = 'c3d4e5f'; } };
  allOf(await openApp(W2, w2, '/next/', 'tab-1'), 'a1b2c3d', 'the open during which another deploy landed');
  W2.srv.onRequest = null;
  W2.srv.down = true;
  const o = await openApp(W2, w2, '/next/', 'tab-2');
  const by = builds(o);
  assert.strictEqual(Object.keys(by).length, 1, 'an open with no signal after a deploy landed mid-take mixes builds: ' + JSON.stringify(Object.keys(by).map((b) => b + ' x' + by[b].length)));
  assert.ok(by.a1b2c3d, 'the build kept is not the one taken whole before: ' + Object.keys(by)[0]);
});

check('5. with no signal, the newest whole build opens, every file from it; and an install with no signal keeps nothing', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'a1b2c3d', 'the open with no signal');
  allOf(await openApp(W, w, '/', 'tab-2'), 'a1b2c3d', 'the open of "/" with no signal');
  W.srv.down = false;
  W.srv.hang.add('/v2/seats.js');                          // a signal that carries nothing: the one question is never answered
  allOf(await openApp(W, w, '/next/', 'tab-3', { noSettle: true }), 'a1b2c3d', 'the open with a signal that carries nothing');
  const W2 = world(), w2 = worker(W2);
  W2.srv.down = true;
  let failed = false;
  await install(w2).catch(() => { failed = true; });
  assert.ok(failed, 'an install with no signal did not fail (the worker before it would be replaced by one holding nothing)');
  assert.strictEqual(Array.from(W2.stores.values()).reduce((s, m) => s + m.size, 0), 0, 'an install with no signal kept something');
});

check('6. a server that names no build to key on ("dev-..." or none): each file from the network first and its copy kept, so a change to next/ alone still arrives', async () => {
  for (const said of ['dev-0123456789', null]) {
    const W = world(), w = worker(W);
    W.srv.build = said;
    await install(w);
    const label = said || 'no name';
    W.srv.rev = 2;                             // next/ changed; a "dev-" name does not (it is v2/'s files alone)
    W.srv.log = [];
    const o = await openApp(W, w, '/next/', 'tab-1');
    const bodies = Object.keys(o.files).map((k) => o.files[k]._body || '');
    assert.ok(bodies.every((b) => / ?build \S+\.2 /.test(b)), label + ': a change the build name does not show did not arrive: ' + bodies.filter((b) => !/\.2 /.test(b)).slice(0, 2).join(' | '));
    assert.ok(shellAsked(W.srv.log).length >= PAGE_FILES.length, label + ': the files were not asked of the network first');
    W.srv.down = true;
    const off = await openApp(W, w, '/next/', 'tab-2');
    const kept = [off.doc._body || ''].concat(Object.keys(off.files).map((k) => off.files[k]._body || ''));
    assert.ok(kept.every((b) => /\.2 /.test(b)), label + ': with no signal the copies kept are not the newest: ' + kept.filter((b) => !/\.2 /.test(b)).slice(0, 2).join(' | '));
  }
});

check('7. "/" that is no longer this app\'s (NEXT_AT_ROOT switched off) is v2\'s page as the server sends it, and its files are not answered from this app\'s copy', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.log = [];
  const own = await openApp(W, w, '/', 'tab-1');
  allOf(own, 'a1b2c3d', '"/" while it is this app');
  assert.deepStrictEqual(shellAsked(W.srv.log).filter((h) => new URL(h).pathname !== '/'), [], '"/" while it is this app downloaded the shell');
  W.srv.root = 'v2';
  W.srv.build = 'b2c3d4e';
  const page = ask(w, ORIGIN + '/', { mode: 'navigate', resultingClientId: 'tab-2' });
  const r = await page.answered;
  await page.settle();
  assert.ok(r && /v2 page/.test(r._body || ''), '"/" is not v2\'s page once the server says so: ' + (r && r._body));
  assert.ok(!r.body.beside, 'v2\'s page at "/" was given beside a clone that was read first');
  const dep = ask(w, ORIGIN + '/v2/db.js', { clientId: 'tab-2' });
  const got = dep.called ? await dep.answered : null;
  assert.ok(!dep.called || buildOf(got) === 'b2c3d4e', 'v2\'s page at "/" was given ' + buildOf(got) + '\'s db.js from this app\'s copy');
  W.srv.lose.add('/v2/sync.js');                           // nor when the server's answer is lost on the way
  const dep2 = ask(w, ORIGIN + '/v2/sync.js', { clientId: 'tab-2' });
  assert.ok(!dep2.called || !(await dep2.answered.catch(() => null)), 'v2\'s page at "/" was given this app\'s copy of sync.js when the server\'s was lost on the way');
  W.srv.lose.clear();
  // the worker started again since (it remembers no page): v2's page still gets v2's file from the server
  const again = ask(worker(W), ORIGIN + '/v2/db.js', { clientId: 'tab-2' });
  const got2 = again.called ? await again.answered : await W.fetch(ORIGIN + '/v2/db.js');
  assert.strictEqual(buildOf(got2), 'b2c3d4e', 'v2\'s page at "/", asking a worker started again since, was given ' + buildOf(got2) + '\'s db.js');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-3'), 'a1b2c3d', '/next/ with no signal after "/" went to v2');
});

check('8. a page opened from one build keeps that build\'s files while the next is on its way; a deploy that stops coming is not waited on for ever, and arrives once it comes', async () => {
  const W = world(), w = worker(W);
  await install(w);
  const late = abs('screens/profile.js');
  const before = await openApp(W, w, '/next/', 'tab-old', { files: PAGE_FILES.filter((h) => h !== late) });
  allOf(before, 'a1b2c3d', 'the page of the first build');
  W.srv.build = 'b2c3d4e';
  W.srv.hang.add('/next/fonts/inter-600.woff2');          // one file of the new build never comes
  const B = 'garage-saathi-next-build-b2c3d4e';
  const stuck = await openApp(W, w, '/next/', 'tab-new', { noSettle: true });
  allOf(stuck, 'a1b2c3d', 'the open whose deploy stopped coming');
  // answered while the download was still under way: after STALL_MS with nothing coming, not once it was given up
  assert.ok(stuck.atDoc.indexOf(B) >= 0, 'the open waited until the stalled download was given up, not STALL_MS');
  const again = await openApp(W, w, '/next/', 'tab-again', { noSettle: true });
  allOf(again, 'a1b2c3d', 'an open while the stalled download is still quiet');
  assert.ok(again.atDoc.indexOf(B) >= 0, 'an open that found the download already quiet waited for it again');
  const q = ask(w, late, { clientId: 'tab-old' });       // the old page asks for a file late
  const r = q.called ? await q.answered : await W.fetch(late);
  assert.strictEqual(buildOf(r), 'a1b2c3d', 'a page of the first build was given ' + buildOf(r) + '\'s ' + late);
  await until(() => !W.stores.has(B));                    // the download given up, and what it wrote deleted
  W.srv.hang.clear();
  allOf(await openApp(W, w, '/next/', 'tab-next'), 'b2c3d4e', 'the open once the deploy comes');
});

check('9. the page of a deploy that does not come: the build kept before answers, whole', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.fail.add('/next/index.html');
  const o = await openApp(W, w, '/next/', 'tab-1');
  allOf(o, 'a1b2c3d', 'an open whose new page answered 500');
  W.srv.fail.add('/v2/seats.js');                          // and the question of which build it is, too
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'an open of a server answering 500 to everything');
});

check('10. a worker installed over one that already took this build whole downloads nothing; earlier workers\' caches go, v1\'s and v2\'s stay', async () => {
  const W = world();
  await (await W.caches.open('garage-saathi-next-3')).put(abs('kit.js'), W.respond(abs('kit.js'), 200, 'old', {}));
  await (await W.caches.open('garage-saathi-v2-0abcdef')).put(ORIGIN + '/v2/db.js', W.respond(ORIGIN + '/v2/db.js', 200, 'v2', {}));
  await (await W.caches.open('garage-saathi-v7')).put(ORIGIN + '/app.js', W.respond(ORIGIN + '/app.js', 200, 'v1', {}));
  await install(worker(W));
  W.srv.log = [];
  const w2 = worker(W);
  await install(w2);
  assert.deepStrictEqual(shellAsked(W.srv.log), [], 'the second worker downloaded the shell again (' + shellAsked(W.srv.log).length + ' files)');
  const names = Array.from(W.stores.keys());
  assert.ok(names.indexOf('garage-saathi-next-3') < 0, 'an earlier worker\'s cache is still there: ' + names.join(', '));
  W.srv.down = true;
  allOf(await openApp(W, w2, '/next/', 'tab-1'), 'a1b2c3d', 'with no signal after the second worker took over');
  assert.ok(names.indexOf('garage-saathi-v2-0abcdef') >= 0 && names.indexOf('garage-saathi-v7') >= 0, 'v1\'s or v2\'s cache was touched: ' + names.join(', '));
});

check('11. the build is asked for at an address of its own, of a file the shell needs (so it is there while this app is)', () => {
  const m = /const PROBE = new URL\('([^']+)'/.exec(SRC);
  assert.ok(m, 'no PROBE address in next/sw.js');
  const u = new URL(m[1], SW_URL);
  assert.ok(u.pathname.indexOf('/v2/') === 0 && KEPT.has(u.pathname), 'the probe ' + u.pathname + ' is not one of v2\'s files in SHELL: v2 says its build, next/ does not');
  assert.ok(u.search, 'the probe is the file\'s own address: its answer could be taken for the file');
});

check('12. a deploy on a slow line: the open waits for it while its files keep coming, and runs it', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.slow = 25;          // one file every 25 ms: the whole deploy takes 72 x 25 ms, many times the worker's STALL_MS here
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'b2c3d4e', 'the first open after a deploy on a slow line');
});

check('13. two builds kept whole side by side (the build before not deleted yet): a page of each gets its own build\'s files, and with no signal the newer opens', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.deletes = false;
  const late = abs('fonts/inter-600-rupee.woff2');
  allOf(await openApp(W, w, '/next/', 'tab-old', { files: PAGE_FILES.filter((h) => h !== late) }), 'a1b2c3d', 'the page of the first build');
  W.srv.build = 'b2c3d4e';
  allOf(await openApp(W, w, '/next/', 'tab-new'), 'b2c3d4e', 'the open after the deploy');
  assert.ok(W.stores.has('garage-saathi-next-build-a1b2c3d'), 'the world did not keep the build before');
  const q = ask(w, late, { clientId: 'tab-old' });
  assert.strictEqual(buildOf(q.called ? await q.answered : null), 'a1b2c3d', 'the page of the build before was given another build\'s ' + late);
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-3'), 'b2c3d4e', 'with no signal');
});

check('14. a device moving between a server that names its builds and one that does not opens, with no signal, what it last ran', async () => {
  const W = world(), w = worker(W);
  await install(w);                                        // build a1b2c3d, kept whole
  W.srv.build = 'dev-0123456789';                          // then a deploy made from a folder: no build to key on
  W.srv.rev = 2;
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'dev-0123456789', 'the open of a server that names no build');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'dev-0123456789', 'with no signal after an open of a server that names no build');
  W.srv.down = false;
  W.srv.build = 'c3d4e5f';                                 // and a deploy from a push again
  allOf(await openApp(W, w, '/next/', 'tab-3'), 'c3d4e5f', 'the open once the server names its build again');
  W.srv.down = true;
  allOf(await openApp(W, w, '/next/', 'tab-4'), 'c3d4e5f', 'with no signal after that');
  const names = Array.from(W.stores.keys());
  assert.deepStrictEqual(names, ['garage-saathi-next-build-c3d4e5f'], 'caches kept besides the build that runs: ' + names.join(', '));
});

/* A check that waits on something the worker never answers would otherwise end the process quietly, with nothing
 * left to run, and exit 0: each has a limit, and a run that stops before the end is a failure. */
const LIMIT_MS = 20000;
let finished = false;
process.on('exit', () => { if (!finished) { console.log('\nthe checks stopped before the end'); process.exitCode = 1; } });
check('15. two workers share the device\'s caches (the one in charge and the one installing): a build deleted by the other while it is taken, or before the new worker takes charge, is not what the build kept is deleted for', async () => {
  const W = world(), x = worker(W);
  await install(x);                                        // a1b2c3d, whole: worker x is in charge
  const B = 'garage-saathi-next-build-b2c3d4e';
  W.srv.build = 'b2c3d4e';
  W.srv.slow = 10;                                         // b2c3d4e's files come one at a time
  const y = worker(W);                                     // the next worker installs
  let failed = false;
  const installing = install(y).catch(() => { failed = true; });
  await until(() => W.stores.has(B));                      // ...and has started writing b2c3d4e
  W.srv.build = 'a1b2c3d';                                 // x's open hears the build before (it asked a moment earlier)
  await openApp(W, x, '/next/', 'tab-1');                  // so x keeps only that, deleting the half-written b2c3d4e
  W.srv.build = 'b2c3d4e';
  await installing;
  assert.ok(failed, 'an install whose build was deleted while it was taken did not fail');
  W.srv.slow = 0;
  W.srv.down = true;
  allOf(await openApp(W, x, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal after the installing worker\'s build was deleted under it');

  const W2 = world(), x2 = worker(W2);
  await install(x2);
  W2.srv.build = 'b2c3d4e';
  const y2 = worker(W2);
  let p = null;
  y2.listeners.install({ waitUntil: (q) => { p = q; } });
  await p;                                                 // y2 took b2c3d4e whole...
  W2.stores.delete(B);                                     // ...and lost it before taking charge (the other worker, or the browser making room)
  const a = lifetime();
  y2.listeners.activate({ waitUntil: a.waitUntil });
  await a.settle();
  W2.srv.down = true;
  allOf(await openApp(W2, y2, '/next/', 'tab-1'), 'a1b2c3d', 'with no signal after the new worker lost its build before it took charge');
});

check('16. a line slower than every wait of the worker (the server\'s build arrives 15 s after it is asked) still installs, and still gets a deploy, run by the open after the one that heard of it late at the latest', async () => {
  // The worker's waits run a hundred times faster here: PROBE_MS is 30 ms, STALL_MS 100 ms; `late` 150 ms is 15 s.
  const W = world(), w = worker(W);
  W.srv.late = 150;
  let failed = null;
  await install(w).catch((e) => { failed = e; });
  assert.ok(!failed, 'the install on a slow line failed: ' + (failed && failed.message));

  const W2 = world(), w2 = worker(W2);
  await install(w2);
  W2.srv.late = 150;
  W2.srv.log = [];
  allOf(await openApp(W2, w2, '/next/', 'tab-1'), 'a1b2c3d', 'a warm open on a slow line');
  assert.deepStrictEqual(shellAsked(W2.srv.log), [], 'a warm open on a slow line downloaded files of the shell, behind the page or in it');
  W2.srv.build = 'b2c3d4e';
  // the open that hears of it too late to wait for it runs one build, whole: the one kept, or the deploy
  const heard = await openApp(W2, w2, '/next/', 'tab-2');
  const ran = Object.keys(builds(heard));
  assert.ok(ran.length === 1 && ['a1b2c3d', 'b2c3d4e'].indexOf(ran[0]) >= 0, 'the open that heard of the deploy too late to wait for it ran '
    + ran.join(' and '));
  allOf(await openApp(W2, w2, '/next/', 'tab-3'), 'b2c3d4e', 'the open after the one that heard of the deploy late (a device on a slow line never got the deploy)');
  W2.srv.down = true;
  allOf(await openApp(W2, w2, '/next/', 'tab-4'), 'b2c3d4e', 'with no signal after that');
});

/* A deploy that adds a file to index.html or takes one away changes SHELL too (test_next_frame.js holds them equal),
 * so it comes with a worker of its own. Until that worker takes charge, the worker before is asked to open it. */
const ADDED = 'sheets/a-later-deploy.js';   // no file of today's: one that is in SHELL already adds nothing
const GONE = 'sheets/adoption.js';
const pageOf = (add, drop) => NAMED.filter((n) => drop.indexOf(n) < 0).concat(add).concat(ALSO).map(abs);
/* A device's first visit, before it has any worker: the page and its files through the browser's own cache, which
 * keeps them (W.swr) and, under the server's stale-while-revalidate, answers with them later however old. */
async function firstVisit(W) {
  await W.fetch(abs('./'));
  await Promise.all(PAGE_FILES.map((h) => W.fetch(h)));
}

check('17. a deploy that adds a shell file, takes one away or puts one in another\'s place: the very next open runs it, as the server sends it, and the worker before keeps none of it; the deploy\'s own worker keeps it whole, the new file with it', async () => {
  assert.ok(NAMED.indexOf(ADDED) < 0 && NAMED.indexOf(GONE) >= 0, 'the file this deploy adds is not new, or the one it takes away is not there');
  const B = 'garage-saathi-next-build-b2c3d4e';
  for (const [add, drop, what] of [[[ADDED], [], 'adds a file'], [[], [GONE], 'takes a file away'], [[ADDED], [GONE], 'puts one file in another\'s place']]) {
    const W = world(), w = worker(W);
    W.swr = true;
    await firstVisit(W);
    await install(w);
    W.srv.build = 'b2c3d4e';
    W.srv.add = add;
    W.srv.drop = drop;
    const files = pageOf(add, drop);
    const o = await openApp(W, w, '/next/', 'tab-1', { files });
    allOf(o, 'b2c3d4e', 'the very next open after a deploy that ' + what);
    // ...and nothing given from the server that Chrome fetches again behind the page (what the worker answers)
    const behind = sayStale(Array.from(o.byWorker).map((k) => [k, o.files[k]]));
    assert.deepStrictEqual(behind, [], 'files of the deploy the worker before gave from the server still say stale-while-revalidate ('
      + what + ': ' + behind.length + ')');
    assert.ok(!W.stores.has(B), 'the worker before kept a deploy whose page names files it does not (' + what + '): '
      + Array.from(W.stores.keys()).join(', '));
    W.srv.down = true;
    allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal before the deploy\'s own worker took charge (' + what + ')');
    W.srv.down = false;
    const w2 = worker(W, srcWith(add, drop));
    await install(w2);
    W.srv.down = true;
    allOf(await openApp(W, w2, '/next/', 'tab-3', { files }), 'b2c3d4e', 'with no signal once the deploy\'s own worker took charge (' + what + ')');
  }
});

check('18. the worker before, opening a deploy it cannot keep while the deploy\'s own worker is taking it, deletes nothing that worker writes', async () => {
  const B = 'garage-saathi-next-build-b2c3d4e';
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.drop = [GONE];
  W.srv.slow = 10;                                         // the deploy's files come one at a time
  const w2 = worker(W, srcWith([], [GONE]));
  let failed = null;
  const installing = install(w2).catch((e) => { failed = e; });
  await until(() => W.stores.has(B));                      // the deploy's own worker is writing it...
  await openApp(W, w, '/next/', 'tab-1', { files: pageOf([], [GONE]) });   // ...when the worker in charge is asked to open it
  await installing;
  assert.ok(!failed, 'the deploy\'s own worker could not keep it: ' + (failed && failed.message));
  W.srv.slow = 0;
  W.srv.down = true;
  allOf(await openApp(W, w2, '/next/', 'tab-2', { files: pageOf([], [GONE]) }), 'b2c3d4e', 'with no signal once the deploy\'s own worker took charge');
});

/* A deploy that changes this file and not SHELL is taken twice at once, into its one cache: by the worker in charge,
 * for the open that hears of it, and by the deploy's own worker, installing. The first to have it whole keeps only it
 * (the build before goes); the other's download can still end badly after that. */
check('19. a deploy taken by both workers at once: once one has it whole, the other writes nothing more into it and deletes nothing, however its own download ends', async () => {
  const A = 'garage-saathi-next-build-a1b2c3d', B = 'garage-saathi-next-build-b2c3d4e';
  const MARK = abs('sw.js?whole');
  const changed = SRC + '\n// the deploy changed this file, and nothing in SHELL\n';
  for (const how of ['the signal goes', 'another deploy lands']) {
    const W = world(), x = worker(W);
    await install(x);                                      // a1b2c3d, whole: x is in charge
    W.srv.build = 'b2c3d4e';
    W.srv.slow = 5;                                        // the deploy's files come one at a time, in turn,
    W.srv.queued = true;
    W.srv.paused = [];                                     // once both have asked for its page
    W.srv.log = [];
    const y = worker(W, changed);
    const opening = openApp(W, x, '/next/', 'tab-1');      // the open asks for the deploy, and the deploy's own worker
    const installed = install(y).then(() => true, () => false);   // installs, at once
    await until(() => W.srv.log.filter((h) => h === abs('index.html')).length === 2);
    const asked = W.srv.paused;
    W.srv.paused = null;
    asked.forEach((go) => go());
    // the moment the first of them has it whole, the files still to come to the other fail, or are the next deploy's
    let atMark = 0;
    W.onPut = (n, href) => {
      if (n !== B || href !== MARK) return;
      W.onPut = null;
      atMark = W.srv.delivered;
      if (how === 'the signal goes') W.srv.down = true; else W.srv.build = 'c3d4e5f';
    };
    allOf(await opening, 'b2c3d4e', 'the open of the deploy (' + how + ')');
    await installed;
    await new Promise((r) => setTimeout(r, Math.max(0, W.srv.nextAt - Date.now()) + 20));   // every file asked for has had its turn
    // ...and stops downloading what is kept already (the file that showed it the build kept, and one more at most)
    assert.ok(W.srv.delivered - atMark <= 2, 'files that came to the other worker after the build was kept whole: ' + (W.srv.delivered - atMark) + ' (' + how + ')');
    assert.ok(!W.stores.has(A), 'the build before was not let go once the deploy was whole (' + how + ')');
    W.srv.down = true;
    allOf(await openApp(W, x, '/next/', 'tab-2'), 'b2c3d4e', 'with no signal after the deploy\'s own worker\'s download ended (' + how + ')');
  }
});

/* A power cut soon after a deploy was written, on an office PC: the build is marked whole and a file of it is not. */
check('20. a kept file the disk lost or gives back damaged comes from the server, that file alone, and is put back: the next open has it with no signal', async () => {
  const A = 'garage-saathi-next-build-a1b2c3d';
  // the page's last tag is how the worker knows a kept copy for whole: without it every open would ask the server for one
  assert.ok(/<\/html>\s*$/.test(fs.readFileSync(path.join(ROOT, 'next', 'index.html'), 'utf8')), 'next/index.html does not end in </html>');
  for (const [u, how] of [['app.js', 'gone'], ['/v2/sync.js', 'gone'], ['index.html', 'gone'], ['index.html', 'unreadable'], ['index.html', 'empty'], ['index.html', 'half']]) {
    const f = abs(u), what = new URL(f).pathname + ' ' + how;
    const W = world();
    await install(worker(W));
    damage(W, A, f, how);
    const w = worker(W);                                   // the worker started again since, as after a power cut
    W.srv.log = [];
    allOf(await openApp(W, w, '/next/', 'tab-1'), 'a1b2c3d', 'the open that finds ' + what);
    assert.deepStrictEqual(shellAsked(W.srv.log), [f], 'files of the shell downloaded by the open that finds ' + what);
    W.srv.log = [];
    allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'the open after it');
    assert.deepStrictEqual(shellAsked(W.srv.log), [], 'files downloaded again by the open after the one that found ' + what);
    W.srv.down = true;
    allOf(await openApp(W, w, '/next/', 'tab-3'), 'a1b2c3d', 'with no signal after an open found ' + what);
  }
  // the page damaged, on a line slower than the worker's waits: what the open that hears the build late does behind it
  for (const how of ['unreadable', 'empty']) {
    const W2 = world(), w2 = worker(W2);
    await install(w2);
    damage(W2, A, abs('index.html'), how);
    W2.srv.late = 150;
    await openApp(W2, w2, '/next/', 'tab-1');
    W2.srv.late = 0;
    W2.srv.down = true;
    allOf(await openApp(W2, w2, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal after an open on a slow line found the page damaged (' + how + ')');
  }
  // a page open since before the worker was started again, asking for a file of next/ the disk has lost
  const W4 = world(), late = abs('screens/profile.js');
  await install(worker(W4));
  damage(W4, A, late, 'gone');
  const w4 = worker(W4);
  for (const n of [1, 0]) {                                // from the server once, and from the build after that
    W4.srv.log = [];
    const q = ask(w4, late, { clientId: 'tab-old' });
    assert.strictEqual(buildOf(await q.answered), 'a1b2c3d', 'a lost file asked for by a page open since before the worker was started again');
    await q.settle();
    assert.strictEqual(shellAsked(W4.srv.log).length, n, 'times the server was asked for it, ' + (n ? 'the first time' : 'after that'));
  }
  // the whole build thrown away by the browser (it makes room) while the worker runs: taken again at the next open
  const W5 = world(), w5 = worker(W5);
  await install(w5);
  allOf(await openApp(W5, w5, '/next/', 'tab-1'), 'a1b2c3d', 'a warm open');
  W5.stores.delete(A);
  allOf(await openApp(W5, w5, '/next/', 'tab-2'), 'a1b2c3d', 'the open after the browser threw the build away');
  W5.srv.log = [];
  allOf(await openApp(W5, w5, '/next/', 'tab-3'), 'a1b2c3d', 'the open after that');
  assert.deepStrictEqual(shellAsked(W5.srv.log), [], 'files downloaded again by the second open after the browser threw the build away');
  // a deploy has landed since the page opened: its file is not written into the build before (next/ says no build)
  for (const f of ['app.js', '/v2/sync.js'].map(abs)) {
    const W3 = world(), w3 = worker(W3);
    await install(w3);
    await openApp(W3, w3, '/next/', 'tab-1');
    damage(W3, A, f, 'gone');
    W3.srv.build = 'b2c3d4e';
    const q = ask(w3, f, { clientId: 'tab-1' });
    await (q.called ? q.answered : null);
    await q.settle();
    const now = W3.stores.get(A).get(f);
    assert.ok(!now || buildOf(now) === 'a1b2c3d', 'the build kept was given ' + buildOf(now) + '\'s ' + f);
  }
});

check('21. a deploy there is no room to keep (the disk is full) runs all the same at the very next open, from the server; with no signal the build before opens; it is kept once there is room', async () => {
  const B = 'garage-saathi-next-build-b2c3d4e';
  // no room at all; room for thirty of its files; and the two things Chrome says on a disk that is full
  for (const [room, refusal] of [[0, 'QuotaExceededError'], [30, 'QuotaExceededError'], [30, 'UnknownError'], [0, 'InvalidAccessError']]) {
    const what = (room ? 'room for ' + room + ' files' : 'no room') + ', ' + refusal;
    const W = world(), w = worker(W);
    W.refusal = refusal;
    W.swr = true;
    await firstVisit(W);
    await install(w);
    W.srv.build = 'b2c3d4e';
    W.room = room;
    if (!room) {
      // two files do not come the first time the page asks for them, one lost on the way and one answered 500: nothing
      // kept can stand in for them
      const once = new Set(['/next/kit.css']);
      W.srv.lose.add('/next/app.js');
      W.srv.onRequest = (href) => { const p = new URL(href).pathname; if (once.delete(p)) W.srv.fail.add(p); else W.srv.fail.delete(p); };
    }
    const o = await openApp(W, w, '/next/', 'tab-1');
    W.srv.onRequest = null;
    allOf(o, 'b2c3d4e', 'the very next open after a deploy there is no room for (' + what + ')');
    assert.deepStrictEqual(sayStale(Array.from(o.byWorker).map((k) => [k, o.files[k]])), [], 'files given from the server still say stale-while-revalidate (' + what + ')');
    assert.ok(!W.stores.has(B), 'part of a deploy there is no room for was left in Cache Storage (' + what + ')');
    W.srv.down = true;
    allOf(await openApp(W, w, '/next/', 'tab-2'), 'a1b2c3d', 'with no signal after a deploy there was no room for (' + what + ')');
    W.srv.down = false;
    W.room = Infinity;
    allOf(await openApp(W, w, '/next/', 'tab-3'), 'b2c3d4e', 'the open once there is room (' + what + ')');
    W.srv.down = true;
    allOf(await openApp(W, w, '/next/', 'tab-4'), 'b2c3d4e', 'with no signal after that (' + what + ')');
  }
  // a file whose download breaks off while it is written is the line's fault: the build kept opens, whole
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.breaks = true;
  allOf(await openApp(W, w, '/next/', 'tab-1'), 'a1b2c3d', 'the open of a deploy one file of which breaks off as it is written');
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'b2c3d4e', 'the open after it');
});

/* The server answers which build it is from the edge, at once; "/" itself can meet a function that is starting (30 s). */
check('22. an open of "/" waits for the one question and not for "/", when the server says beside its build that this app is there; an error from "/" opens the build kept', async () => {
  const soon = (p, what) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error(what + ' was still waiting after 3 s')), 3000))]);
  const W = world(), w = worker(W);
  await install(w);
  W.srv.hang.add('/');                                     // "/" never answers
  W.srv.log = [];
  allOf(await soon(openApp(W, w, '/', 'tab-1', { noSettle: true }), 'an open of "/", which does not answer,'), 'a1b2c3d', 'an open of "/", which does not answer');
  assert.deepStrictEqual(W.srv.log.map((h) => h.replace(ORIGIN, '')), ['/v2/seats.js?build'], 'what a warm open of "/" asks the server');
  // a deploy, and one that adds a shell file, opened at "/"
  W.srv.build = 'b2c3d4e';
  allOf(await soon(openApp(W, w, '/', 'tab-2', { noSettle: true }), 'the first open of "/" after a deploy'), 'b2c3d4e', 'the first open of "/" after a deploy');
  W.srv.build = 'c3d4e5f';
  W.srv.add = [ADDED];
  allOf(await soon(openApp(W, w, '/', 'tab-3', { noSettle: true, files: pageOf([ADDED], []) }), 'the first open of "/" after a deploy that adds a file'), 'c3d4e5f',
    'the first open of "/" after a deploy that adds a file');
  // a server from before it said so (a deploy taken back) is asked for "/"; an error page from it is no page to show
  const W2 = world(), w2 = worker(W2);
  await install(w2);
  W2.srv.saysRoot = false;
  allOf(await openApp(W2, w2, '/', 'tab-1'), 'a1b2c3d', 'an open of "/" on a server that does not say whose it is');
  W2.srv.fail.add('/');
  allOf(await openApp(W2, w2, '/', 'tab-2'), 'a1b2c3d', 'an open of "/", which answers 500');
});

check('23. with Cache Storage failing altogether (a disk that cannot be read) the app opens from the server, at /next/ and at "/"', async () => {
  for (const at of ['/next/', '/']) {
    for (const saysRoot of [true, false]) {
      const W = world();
      await install(worker(W));
      W.srv.saysRoot = saysRoot;
      W.dead = true;
      const w = worker(W);
      allOf(await openApp(W, w, at, 'tab-1'), 'a1b2c3d', 'an open of ' + at + ' with Cache Storage failing');
      // a page open since before the worker was started again, and one it opened from the build kept before the disk went
      W.dead = false;
      await openApp(W, w, at, 'tab-2');
      W.dead = true;
      for (const c of ['tab-old', 'tab-2']) {
        for (const f of ['screens/profile.js', '/v2/db.js']) {
          assert.strictEqual(buildOf(await ask(w, abs(f), { clientId: c }).answered.catch((e) => ({ error: e }))), 'a1b2c3d', f + ' asked for by ' + c + ' with Cache Storage failing');
        }
      }
    }
  }
  // failing for the page and not for the files after it, on the day of a deploy: nothing kept goes beside the server's page
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.dead = true;
  assert.strictEqual(buildOf(await ask(w, ORIGIN + '/next/', { mode: 'navigate', resultingClientId: 'tab-1' }).answered), 'b2c3d4e', 'the page');
  W.dead = false;
  for (const f of ['app.js', '/v2/db.js']) assert.strictEqual(buildOf(await ask(w, abs(f), { clientId: 'tab-1' }).answered), 'b2c3d4e', f + ' after a page Cache Storage failed for');
});

/* ---------------------------------------------------------------- a page that is left open */

/* What the worker answers such a page: a list, empty when it says nothing. asks.kept: the builds that were whole as it said it. */
async function asks(W, w, data, noPort) {
  const life = lifetime(), said = [];
  assert.ok(w.listeners.message, 'the worker hears no question of a page');
  const port = { postMessage: (m) => { said.push(JSON.parse(JSON.stringify(m))); asks.kept = Array.from(W.stores).filter(([, c]) => c.has(abs('sw.js?whole'))).map(([n]) => n); } };
  w.listeners.message({ data: data === undefined ? { type: 'gs-newest?' } : data, ports: noPort ? [] : [port], waitUntil: life.waitUntil });
  await life.settle();
  return said;
}
const KEEP = (b) => 'garage-saathi-next-build-' + b;

check('27. a page left open asks which build is newest: one small question to the server while that is the one kept; a deploy is told once it is whole here, and the next open has it', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.log.length = 0;
  assert.deepStrictEqual(await asks(W, w), [{ type: 'gs-newest', build: 'a1b2c3d' }]);
  assert.strictEqual(W.srv.log.length, 1, 'asked of the server: ' + W.srv.log.join(', '));
  W.srv.build = 'b2c3d4e';
  assert.deepStrictEqual(await asks(W, w), [{ type: 'gs-newest', build: 'b2c3d4e' }]);
  assert.ok(asks.kept.indexOf(KEEP('b2c3d4e')) >= 0, 'told before the build was whole: ' + asks.kept);
  assert.deepStrictEqual(Array.from(W.stores.keys()), [KEEP('b2c3d4e')], 'the build before is gone');
  W.srv.log.length = 0;
  allOf(await openApp(W, w, '/next/', 'tab-2'), 'b2c3d4e', 'the page loaded again');
  assert.strictEqual(shellAsked(W.srv.log).length, 0, 'and it downloads nothing more');
  assert.strictEqual(w.updates, 0);
});

check('28. ...it hears nothing of a deploy that cannot be had whole, with no signal, or from a server that names no build; and of the deploy once it can be had', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.fail.add('/next/app.js');
  assert.deepStrictEqual(await asks(W, w), [], 'a file of it failed');
  assert.deepStrictEqual(Array.from(W.stores.keys()), [KEEP('a1b2c3d')], 'the build kept stays');
  W.srv.fail.clear();
  W.srv.down = true;
  assert.deepStrictEqual(await asks(W, w), [], 'no signal');
  W.srv.down = false;
  W.srv.build = 'dev-0011223344';
  assert.deepStrictEqual(await asks(W, w), [], 'a server that names no build to key on');
  W.srv.build = 'b2c3d4e';
  assert.deepStrictEqual(await asks(W, w), [{ type: 'gs-newest', build: 'b2c3d4e' }]);
  /* the kept page damaged since: the page that asked would be loaded again to nothing, so it is put back first */
  for (const how of ['gone', 'empty', 'half', 'unreadable']) {
    damage(W, KEEP('b2c3d4e'), abs('index.html'), how);
    assert.deepStrictEqual(await asks(W, w), [{ type: 'gs-newest', build: 'b2c3d4e' }], how);
    W.srv.down = true;
    allOf(await openApp(W, w, '/next/', 'tab-' + how), 'b2c3d4e', 'the page loaded again with no signal, its kept copy having been ' + how);
    W.srv.down = false;
  }
});

check('29. ...a deploy with other files, which this worker cannot keep, has it ask the browser for the deploy\'s own worker, which can', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.build = 'b2c3d4e';
  W.srv.add = ['sheets/added.js'];
  assert.deepStrictEqual(await asks(W, w), []);
  assert.strictEqual(w.updates, 1, 'it did not ask for its own newer copy');
  assert.deepStrictEqual(Array.from(W.stores.keys()), [KEEP('a1b2c3d')]);
  const next = worker(W, srcWith(['sheets/added.js']));
  await install(next);
  assert.deepStrictEqual(await asks(W, next), [{ type: 'gs-newest', build: 'b2c3d4e' }]);
  assert.strictEqual(next.updates, 0);
});

check('30. ...and any other message is none of its business', async () => {
  const W = world(), w = worker(W);
  await install(w);
  W.srv.log.length = 0;
  for (const data of [null, 'gs-newest?', { type: 'gs-build?' }, {}]) assert.deepStrictEqual(await asks(W, w, data), [], JSON.stringify(data));
  assert.deepStrictEqual(await asks(W, w, undefined, true), []);       // with nowhere to answer
  assert.deepStrictEqual(W.srv.log, []);
});

/* ---------------------------------------------------------------- alerts (saathi-next-follow-up-ui.md section 5) */

/* The two handlers, with a registration that keeps what it was asked to show and windows at the given addresses. */
function alertWorker(urls) {
  const listeners = {}, did = { shown: [], told: [], focused: [], opened: [] };
  const open = urls.map((u) => ({ url: ORIGIN + u, postMessage: (m) => did.told.push([u, m]), focus: () => { did.focused.push(u); return Promise.resolve(); } }));
  const self = {
    location: { href: SW_URL, origin: ORIGIN },
    addEventListener: (n, f) => { listeners[n] = f; },
    clients: { matchAll: (o) => Promise.resolve(o && o.type === 'window' && o.includeUncontrolled ? open : []), openWindow: (u) => { did.opened.push(u); return Promise.resolve(); } },
    registration: { showNotification: (title, o) => { did.shown.push(Object.assign({ title }, o)); return Promise.resolve(); } }
  };
  const ctx = vm.createContext(Object.assign({ self, URL, caches: {}, console }, fast));
  vm.runInContext(SRC, ctx);
  return { listeners, did };
}
const plain = (v) => JSON.parse(JSON.stringify(v));
async function push(w, message) {
  const life = lifetime();
  w.listeners.push({ data: message === null ? null : { json: () => message }, waitUntil: life.waitUntil });
  await life.settle();
}
async function tap(w, data) {
  const life = lifetime();
  let closed = false;
  w.listeners.notificationclick({ notification: { data, close: () => { closed = true; } }, waitUntil: life.waitUntil });
  await life.settle();
  assert.ok(closed, 'the alert stays in the tray after the tap');
}
const HELD = { title: 'XX00 AL 0001 is held', body: 'It stays.', event: 'held', id: 'gc 1', url: '/next/?open=held&id=gc%201', tag: 'gate-gc 1' };

check('24. a push shows one alert, with its title, its words, the tag that lets the next one take its place (and sound), and what a tap needs', async () => {
  const w = alertWorker([]);
  await push(w, HELD);
  assert.deepStrictEqual(plain(w.did.shown), [{ title: HELD.title, body: HELD.body, icon: '/icons/icon-192.png', data: { event: 'held', id: 'gc 1', url: HELD.url }, tag: 'gate-gc 1', renotify: true }]);
  /* a browser demands an alert of every push: an empty one still gets one, and no tag to renotify with */
  await push(w, null);
  assert.strictEqual(w.did.shown.length, 2);
  assert.strictEqual(w.did.shown[1].title, 'Garage Saathi');
  assert.ok(!('renotify' in w.did.shown[1]) && !('tag' in w.did.shown[1]), 'renotify without a tag is an error in Chrome');
});

check('25. a tap with an open window of this app tells it and brings it forward; no other app\'s window is taken for it', async () => {
  const w = alertWorker(['/', '/v2/', '/next/gallery.html', '/next/']);
  await tap(w, plain({ event: 'held', id: 'gc 1', url: HELD.url }));
  assert.deepStrictEqual(plain(w.did.told), [['/next/', { type: 'gs-alert', event: 'held', id: 'gc 1' }]]);
  assert.deepStrictEqual(w.did.focused, ['/next/']);
  assert.deepStrictEqual(w.did.opened, []);
  /* where Saathi Next is the app at "/", its window is one of its own */
  const r = alertWorker(['/v2/', '/']);
  await tap(r, { event: 'held', id: 'gc 1', url: '/?open=held&id=gc%201' });
  assert.deepStrictEqual(r.did.focused, ['/']);
  assert.deepStrictEqual(r.did.opened, []);
});

check('26. a tap with no window of this app opens Saathi Next with the event and the id, never an older app', async () => {
  const w = alertWorker(['/', '/v2/']);
  await tap(w, { event: 'unsafe', id: 'dr 1&x', url: '/next/?open=unsafe&id=dr%201%26x' });
  assert.deepStrictEqual(w.did.told, []);
  assert.strictEqual(w.did.opened.length, 1);
  const u = new URL(w.did.opened[0]);
  assert.deepStrictEqual([u.origin, u.pathname, u.searchParams.get('open'), u.searchParams.get('id')], [ORIGIN, '/next/', 'unsafe', 'dr 1&x']);
  const r = alertWorker([]);
  await tap(r, { event: 'waiting', id: 'gc-1', url: '/?open=waiting&id=gc-1' });
  assert.strictEqual(r.did.opened[0], ORIGIN + '/?open=waiting&id=gc-1');
  /* an address from somewhere else is not followed, and an alert that says nothing still opens the app */
  const x = alertWorker([]);
  await tap(x, { url: 'https://elsewhere.test/?open=held' });
  await tap(x, undefined);
  assert.deepStrictEqual(x.did.opened, [ORIGIN + '/next/', ORIGIN + '/next/']);
});

(async () => {
  let failed = 0;
  for (const c of checks) {
    let timer = null;
    const limit = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('not done in ' + LIMIT_MS / 1000 + ' s: something was left waiting for ever')), LIMIT_MS);
    });
    try { await Promise.race([c.fn(), limit]); console.log('  ok  ' + c.name); } catch (e) { failed++; console.log(' FAIL ' + c.name + '\n        ' + String(e && e.message).split('\n').join('\n        ')); }
    clearTimeout(timer);
  }
  console.log(failed ? '\n' + failed + ' FAILED (' + ROOT + ')' : '\nall ok');
  finished = true;
  process.exit(failed ? 1 : 0);
})();
