/* Sync.importOldClaims (old-claims contract 7.1, 2.1; slice BE-OC4): one POST, the answer handed back whole, never
 * queued, never retried, nothing written to the device.
 * Run: node test_v2_oldclaims_sync.js
 * OLDCLAIMS_SYNC points at a changed copy of v2/sync.js, for the tripwire runs.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

let fails = 0;
function check(name, cond, detail) {
  console.log((cond ? '  ok  ' : ' FAIL ') + name + (cond || detail === undefined ? '' : '\n        ' + detail));
  if (!cond) fails++;
}
const SYNC = fs.readFileSync(process.env.OLDCLAIMS_SYNC || path.join(__dirname, 'v2', 'sync.js'), 'utf8');
const DB = fs.readFileSync(path.join(__dirname, 'v2', 'db.js'), 'utf8');

/* One page; `answer(url, opts)` is the server. A setTimeout asked for 60000 ms fires at once, so a stall is a stall
 * without a minute's wait; every other timer is real. Writes to the device are counted. */
function page(answer) {
  const calls = [], writes = [], ls = { v2Token: 'u-own.' + (Math.floor(Date.now() / 1000) + 3600) + '.sig', v2SyncActor: 'u-own' };
  const sandbox = {
    console: { log() {}, info() {}, warn() {}, error() {} },
    JSON, Math, Date, Promise, Set, Map, Object, Array, Number, String, Error, TypeError, URL, RegExp, AbortController,
    location: { hostname: 'localhost', protocol: 'http:', origin: 'http://localhost' },
    setTimeout: (fn, ms) => (ms === 60000 ? setImmediate(fn) : setTimeout(fn, ms)),
    clearTimeout: (id) => clearTimeout(id), setInterval: () => 0, clearInterval() {},
    indexedDB: { open() { writes.push('indexedDB.open'); throw new Error('no db in this check'); } },
    addEventListener() {},
    fetch: (url, opts) => { calls.push({ url, opts }); return answer(url, opts); },
  };
  sandbox.window = sandbox; sandbox.self = sandbox;
  sandbox.localStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(ls, k) ? ls[k] : null),
    setItem: (k, v) => { writes.push('ls:' + k); ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(DB, ctx, { filename: 'v2/db.js' });
  // Anything the page's DB does from here on is counted.
  vm.runInContext("for (const k of ['put','putMany','get','getAll','delete','transaction']) { if (typeof DB[k]==='function') { const o = DB[k]; DB[k] = function(){ __w.push('DB.'+k); return o.apply(this, arguments); }; } }",
    Object.assign(ctx, { __w: writes }));
  vm.runInContext(SYNC, ctx, { filename: 'v2/sync.js' });
  const Sync = vm.runInContext('Sync', ctx);
  writes.length = 0;                                  // what loading the file wrote (its own ids) is not the call's
  return { Sync, calls, writes };
}
const reply = (status, body) => async () => ({ ok: status >= 200 && status < 300, status, json: async () => body });

(async () => {
  const items = [{ n: 1 }, { n: 2 }];
  let p = page(reply(200, { ok: true, imported: 2 }));
  check('importOldClaims is exported', typeof p.Sync.importOldClaims === 'function');
  if (typeof p.Sync.importOldClaims !== 'function') { process.exit(1); }

  let r = await p.Sync.importOldClaims(items);
  const c = p.calls[0] || {};
  check('POSTs to <base>/claim/import-old', p.calls.length === 1 && c.url === 'http://localhost:8766/claim/import-old' && c.opts.method === 'POST', JSON.stringify(c.url));
  check('bearer header carried', /^Bearer \S+/.test((c.opts && c.opts.headers && c.opts.headers.Authorization) || ''));
  check('body is {claims:[...]}', c.opts && c.opts.body === JSON.stringify({ claims: items }), c.opts && c.opts.body);
  check('200 body returned whole with status 200', r.ok === true && r.imported === 2 && r.status === 200, JSON.stringify(r));
  check('no device write on 200', p.writes.length === 0, p.writes.join(','));

  p = page(async () => ({ ok: true, status: 200, json: async () => ({}) }));
  await p.Sync.importOldClaims('nope');
  check('a non-array is sent as an empty list', p.calls[0].opts.body === '{"claims":[]}', p.calls[0].opts.body);

  p = page(reply(403, { ok: false, code: 'no_permission' }));
  r = await p.Sync.importOldClaims(items);
  check('403 keeps its code', r.code === 'no_permission' && r.status === 403 && p.calls.length === 1, JSON.stringify(r));
  check('no device write on 403', p.writes.length === 0, p.writes.join(','));

  p = page(reply(429, { retryAfterSec: 7 }));
  r = await p.Sync.importOldClaims(items);
  check('429 without a code -> rate_limited with retryAfterSec', r.code === 'rate_limited' && r.retryAfterSec === 7 && r.status === 429 && p.calls.length === 1, JSON.stringify(r));
  check('no device write on 429', p.writes.length === 0, p.writes.join(','));

  p = page(reply(500, {}));
  r = await p.Sync.importOldClaims(items);
  check('500 without a code -> server_error, not retried', r.code === 'server_error' && r.status === 500 && p.calls.length === 1, JSON.stringify(r));
  check('no device write on 500', p.writes.length === 0, p.writes.join(','));

  p = page(async () => { throw new Error('offline'); });
  r = await p.Sync.importOldClaims(items);
  check('thrown fetch -> no_answer, status 0, not retried', r.ok === false && r.code === 'no_answer' && r.status === 0 && p.calls.length === 1, JSON.stringify(r));
  check('no device write on throw', p.writes.length === 0, p.writes.join(','));

  p = page((url, opts) => new Promise((_, rej) => { opts.signal.addEventListener('abort', () => rej(new Error('aborted'))); }));
  r = await p.Sync.importOldClaims(items);
  check('a stall past 60 s -> no_answer, status 0, not retried', r.ok === false && r.code === 'no_answer' && r.status === 0 && p.calls.length === 1, JSON.stringify(r));
  check('no device write on stall', p.writes.length === 0, p.writes.join(','));

  console.log(fails ? '\n' + fails + ' FAILED' : '\nall ok');
  process.exit(fails ? 1 : 0);
})();
