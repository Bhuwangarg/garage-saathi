/* A small Chrome DevTools client for the test_next_* suites. Not a check (no `test_` prefix).
 *
 * This repository carries no browser-automation package: its browser suites drive a real Chrome over the DevTools
 * protocol with node 22's built-in WebSocket (test_ui_overlay.js, v2_browser_kit.js), and CI installs nothing. These
 * suites were first written against one and failed on the runner with "Cannot find module", so this gives them the
 * few calls they used, with the same meaning:
 *
 *   const { launch } = require('./next_cdp.js');
 *   const browser = await launch();                      // browser.newContext(o), browser.newPage(o), browser.close()
 *   launch({ dir }) runs it on a folder of the caller's and leaves that there, so a computer can be shut and opened again;
 *   newContext({ profile: true }) is that folder's own profile (a window without it is private: kept in memory, gone with it)
 *   ctx = await browser.newContext({ viewport, deviceScaleFactor }); ctx.addInitScript(fn, arg); ctx.newPage(); ctx.close()
 *   page: goto, goBack, setContent, addStyleTag, addScriptTag, evaluate, $, $$, $$eval, click, type, clear, press, waitForSelector,
 *         waitForFunction, waitForTimeout, setOffline, slowUpload, room, camera, screenshot, on('console'|'pageerror'|'requestfailed'|'response'|'dialog'), context(),
 *         mouse.move/down/up, touch.start/move/end
 *
 * Only what the suites call is here. click() waits for the element to be drawn, scrolls
 * it into view, waits for it to hold still, and presses at its middle with real mouse events, as those libraries do, so a control covered by
 * something else is a failed click rather than a silent pass. type() is that click, then the text as the keyboard puts it in
 * (Input.insertText: an `input` event, which is what a form and the kit's "you typed something" both listen for).
 * Chrome is found the way the other kits find it
 * (CHROME_BIN first) and is ended with this process by v2_proc_guard.js however the process ends. */
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const GUARD = require('./v2_proc_guard.js');

function chromePath() {
  const c = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'];
  return c.find((p) => p && fs.existsSync(p)) || null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lit = (v) => (v === undefined ? 'undefined' : JSON.stringify(v));

async function launch(own) {
  const exe = chromePath();
  if (!exe) throw new Error('no Chrome found (set CHROME_BIN)');
  if (typeof WebSocket !== 'function') throw new Error('this node has no built-in WebSocket (needs node 22+)');
  const dir = (own && own.dir) || fs.mkdtempSync(path.join(os.tmpdir(), 'next-chrome-'));
  /* the --blink-settings give headless Linux Chrome the mouse an office PC has (it reports no pointer at all otherwise) */
  const proc = spawn(exe, ['--headless=new', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
    '--remote-debugging-port=0', '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  GUARD.watchAfterMe(proc.pid, '--user-data-dir=' + dir);
  const url = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chrome did not start: ' + buf.slice(0, 300))), 20000);
    proc.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(timer); resolve(m[1]); } });
    proc.on('error', (e) => { clearTimeout(timer); reject(e); });
    proc.on('exit', () => { clearTimeout(timer); reject(new Error('Chrome exited early: ' + buf.slice(0, 300))); });
  });
  proc.stderr.removeAllListeners('data'); proc.stderr.destroy();
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('could not open the DevTools socket')); });
  const b = { id: 0, pending: new Map(), listeners: new Set() };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && b.pending.has(m.id)) { const { res, rej } = b.pending.get(m.id); b.pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else if (m.method) b.listeners.forEach((l) => l(m));
  };
  const send = (method, params, sessionId) => new Promise((res, rej) => { const id = ++b.id; b.pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params: params || {}, sessionId })); });

  const browser = {
    async newContext(o) {
      o = o || {};
      const { browserContextId } = o.profile ? {} : await send('Target.createBrowserContext');
      const ctx = { initScripts: [], pages: [] };
      ctx.addInitScript = async (fn, arg) => { ctx.initScripts.push('(' + fn + ')(' + lit(arg) + ');'); };
      ctx.newPage = async () => {
        const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
        const page = makePage(send, b, sessionId, ctx);
        ctx.pages.push(page);
        await page._init(o, ctx.initScripts);
        return page;
      };
      ctx.close = async () => { if (browserContextId) await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}); };
      return ctx;
    },
    async newPage(o) { const ctx = await browser.newContext(o); return ctx.newPage(); },
    async close() {
      try { ws.close(); } catch (e) { /* already closed */ }
      const gone = new Promise((res) => proc.once('exit', res));
      proc.kill();
      const t = setTimeout(() => proc.kill('SIGKILL'), 3000);
      await gone; clearTimeout(t);
      if (!(own && own.dir)) try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* Chrome may still hold a lock file */ }
    }
  };
  return browser;
}

function makePage(send, b, sessionId, ctx) {
  const S = (method, params) => send(method, params, sessionId);
  const handlers = { console: [], pageerror: [], requestfailed: [], response: [], dialog: [] };
  const emit = (ev, v) => handlers[ev].forEach((h) => h(v));
  const reqs = new Map();
  const waiters = new Set();
  const cameras = [];
  b.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    const p = m.params;
    if (m.method === 'Runtime.consoleAPICalled') {
      emit('console', { type: () => p.type, text: () => p.args.map((a) => (a.value !== undefined ? String(a.value) : a.description || '')).join(' ') });
    } else if (m.method === 'Log.entryAdded') {
      /* the browser's own errors ("Failed to load resource: ... 404") come here, and such libraries report them as console errors too */
      emit('console', { type: () => (p.entry.level === 'error' ? 'error' : p.entry.level), text: () => p.entry.text });
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails;
      emit('pageerror', { message: (d.exception && (d.exception.description || d.exception.value)) || d.text });
    } else if (m.method === 'Network.requestWillBeSent') {
      reqs.set(p.requestId, p.request.url);
    } else if (m.method === 'Network.loadingFailed') {
      const u = reqs.get(p.requestId) || '';
      emit('requestfailed', { url: () => u, failure: () => ({ errorText: p.errorText }) });
    } else if (m.method === 'Network.responseReceived') {
      emit('response', { url: () => p.response.url, status: () => p.response.status });
    } else if (m.method === 'Page.javascriptDialogOpening') {
      /* the page is stopped until it is answered: nothing evaluates there meanwhile, so a check that may meet one listens */
      emit('dialog', { type: () => p.type, message: () => p.message,
        accept: () => S('Page.handleJavaScriptDialog', { accept: true }), dismiss: () => S('Page.handleJavaScriptDialog', { accept: false }) });
    } else if (m.method === 'Page.fileChooserOpened') {
      if (cameras.length) cameras.shift()({ take: (file) => S('DOM.setFileInputFiles', { files: [file], backendNodeId: p.backendNodeId }) });
    } else if (m.method === 'Page.loadEventFired') {
      waiters.forEach((w) => w());
    }
  });

  async function evaluate(fn, arg) {
    const expression = typeof fn === 'function' ? '(' + fn + ')(' + lit(arg) + ')' : String(fn);
    const r = await S('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error((d.exception && (d.exception.description || d.exception.value)) || d.text);
    }
    return r.result.value;
  }
  /* The first element for `sel` that is drawn: a box, not visibility:hidden. Its middle is returned for click(). */
  const boxOf = (sel) => evaluate((s) => {
    const e = document.querySelector(s);
    if (!e) return null;
    const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    if (!r.width || !r.height || cs.visibility === 'hidden') return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, sel);
  /* Asked of a page that is on its way to another one (it opened itself again): not an answer, asked again. */
  const moving = (e) => { if (!/context was destroyed|cannot find (default execution )?context|target navigated/i.test(e.message)) throw e; };
  const frames = () => evaluate('new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { r(true); }); }); })');
  const pointer = { x: 0, y: 0, held: false };

  const page = {
    context: () => ctx,
    on(ev, h) { handlers[ev].push(h); },
    evaluate,
    async _init(o, initScripts) {
      const v = o.viewport || { width: 1280, height: 720 };
      await S('Page.enable'); await S('Runtime.enable'); await S('Network.enable'); await S('Log.enable');
      await S('Emulation.setDeviceMetricsOverride', { width: v.width, height: v.height, deviceScaleFactor: o.deviceScaleFactor || 1, mobile: false });
      for (const source of initScripts) await S('Page.addScriptToEvaluateOnNewDocument', { source });
    },
    async goto(u) {
      const loaded = new Promise((res) => waiters.add(res));
      // Page.navigate itself says nothing until the page has its first answer: one that never answers ends here too
      const went = S('Page.navigate', { url: u }).then((r) => { if (r.errorText) throw new Error('navigation to ' + u + ' failed: ' + r.errorText); return loaded; });
      await Promise.race([went, sleep(30000).then(() => { throw new Error('no load event for ' + u); })]);
    },
    /* The browser's Back, as its button or Alt+Left makes it: a move the browser makes, so a page leaving its document
       is asked first (beforeunload, a 'dialog' here; dismissing it keeps the page). Returns once the move is asked for,
       not when a page has come: one that asks first may never be left. */
    async goBack() {
      const h = await S('Page.getNavigationHistory');
      const e = h.entries[h.currentIndex - 1];
      if (!e) throw new Error('nothing to go back to');
      S('Page.navigateToHistoryEntry', { entryId: e.id }).catch(() => { /* the page went, or asked: the check reads which */ });
    },
    async setContent(html) { await evaluate('document.open(); document.write(' + JSON.stringify(html) + '); document.close(); true'); },
    async addStyleTag(o) { await evaluate((c) => { const s = document.createElement('style'); s.textContent = c; document.head.appendChild(s); return true; }, o.content); },
    async addScriptTag(o) { await evaluate((c) => { const s = document.createElement('script'); s.textContent = c; document.head.appendChild(s); return true; }, o.content); },
    async waitForTimeout(ms) { await sleep(ms); },
    /* The computer's disk has room for so many bytes of this origin's, or without a number for all of them. */
    async room(origin, bytes) { await S('Storage.overrideQuotaForOrigin', bytes === undefined ? { origin } : { origin, quotaSize: bytes }); },
    /* The signal gone, or back: navigator.onLine, the page's own offline and online events, and no request of this page
       gets out. Its worker is another program to the browser and is not cut off by this. */
    /* the page's CPU slowed `rate` times (1 is full speed): what a slow office PC is sometimes stood in for with. It slows the renderer only. */
    async throttleCpu(rate) { await S('Emulation.setCPUThrottlingRate', { rate: rate || 1 }); },
    async setOffline(off) { await S('Network.emulateNetworkConditions', { offline: !!off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); },
    /* What this page sends goes at so many bytes a second, or at full speed again without a number: a phone's weak line. */
    async slowUpload(perSecond) { await S('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: perSecond || -1 }); },
    /* A control that opens the camera or the file list, pressed: the browser's own, held open where a person would be
       looking through it. take(file) is the picture coming back to the very box it was opened from, drawn over or not. */
    async camera(sel) {
      await S('Page.setInterceptFileChooserDialog', { enabled: true });
      let mine = null;
      const open = new Promise((res) => { mine = res; cameras.push(res); });
      try {
        await page.click(sel);
        return await Promise.race([open, sleep(10000).then(() => { throw new Error('no camera opened for ' + sel); })]);
      } catch (e) {               // nobody waits here any more: the next camera is the next one's, or one red check is nine
        const i = cameras.indexOf(mine);
        if (i >= 0) cameras.splice(i, 1);
        throw e;
      }
    },
    async waitForSelector(sel, o) {
      const end = Date.now() + ((o && o.timeout) || 30000);
      for (;;) {
        if (await boxOf(sel).catch(moving)) return { selector: sel, click: () => page.click(sel) };
        if (Date.now() > end) throw new Error('timeout waiting for selector ' + sel);
        await sleep(30);
      }
    },
    async waitForFunction(fn, arg, o) {
      const end = Date.now() + ((o && o.timeout) || 30000);
      for (;;) {
        const v = await evaluate(fn, arg).catch(moving);
        if (v) return { jsonValue: async () => v };
        if (Date.now() > end) throw new Error('timeout waiting for function');
        await sleep(30);
      }
    },
    async $(sel) { return (await evaluate((s) => !!document.querySelector(s), sel)) ? { selector: sel, click: () => page.click(sel) } : null; },
    async $$(sel) { const n = await evaluate((s) => document.querySelectorAll(s).length, sel); return Array.from({ length: n }, () => ({ selector: sel })); },
    $$eval(sel, fn, arg) {
      return evaluate('(function () { var els = Array.prototype.slice.call(document.querySelectorAll(' + JSON.stringify(sel) + ')); return (' + fn + ')(els, ' + lit(arg) + '); })()');
    },
    /* THE PACE OF A PERSON. The app gives nobody the second of two quick taps in one place when a sheet has closed on the
       first (kit.js, tapAgain). A check that goes on to what stood under that sheet has seen it first, as a person has: that
       takes longer than the half second the app waits for. click() asks before it presses, and so does a check that presses
       with the mouse or the finger by itself. Answers whether it waited: the place is looked for again then. */
    async look(x, y) {
      const under = await evaluate((a) => {
        const was = window.__pressed, t = document.elementFromPoint(a.x, a.y), inside = t && t.closest('.k-sheet, .k-scrim, .k-dialog, .dk-d');
        window.__pressed = { x: a.x, y: a.y, inside };
        return !!was && !!was.inside && was.inside !== inside && Math.abs(was.x - a.x) <= 40 && Math.abs(was.y - a.y) <= 40;
      }, { x, y });
      if (under) await sleep(600);
      return under;
    },
    async click(sel, o) {
      const end = Date.now() + ((o && o.timeout) || 30000);
      for (;;) {
        if (await boxOf(sel)) {
          await evaluate((s) => { document.querySelector(s).scrollIntoView({ block: 'center', inline: 'center' }); return true; }, sel);
          /* stable: the same place on three frames running (a sheet sliding in is not yet where it will be pressed) */
          let p = null, still = 0;
          for (let i = 0; i < 100 && still < 3; i++) {
            await frames();
            const q = await boxOf(sel);
            if (q && p && Math.abs(q.x - p.x) < 0.5 && Math.abs(q.y - p.y) < 0.5) still++; else still = 0;
            p = q;
          }
          if (p && still >= 3) {
            /* the press lands on whatever is on top at that point; it must be the element or inside it, or this is not a click on it */
            const hit = await evaluate((a) => { const e = document.querySelector(a.s), t = document.elementFromPoint(a.x, a.y); return !!t && (e === t || e.contains(t)); }, { s: sel, x: p.x, y: p.y });
            if (hit && await page.look(p.x, p.y)) continue;
            if (hit) {
              await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y });
              await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 });
              await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', buttons: 0, clickCount: 1 });
              return;
            }
          }
        }
        if (Date.now() > end) throw new Error('timeout clicking ' + sel + ' (not drawn, or covered)');
        await sleep(50);
      }
    },
    async type(sel, text, o) {
      await page.click(sel, o);
      await S('Input.insertText', { text: String(text) });
    },
    /* the word a phone's keyboard is still making in the box that has the cursor: another call makes it another word, and
       keys(text) ends it with that text */
    async compose(text) { await S('Input.imeSetComposition', { text: String(text), selectionStart: String(text).length, selectionEnd: String(text).length }); },
    async keys(text) { await S('Input.insertText', { text: String(text) }); },
    /* one key as the keyboard sends it: 'Tab' moves the focus on, 'Enter' presses what has it */
    async press(name) {
      const code = { Tab: 9, Enter: 13, Escape: 27, Backspace: 8, ArrowUp: 38, ArrowDown: 40 }[name];
      const key = { key: name, code: name, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
      await S('Input.dispatchKeyEvent', Object.assign(name === 'Enter' ? { type: 'keyDown', text: '\r' } : { type: 'rawKeyDown' }, key));
      await S('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, key));
    },
    /* the space bar, held down until it is let go: a button clicks as it comes up */
    space: {
      down: () => S('Input.dispatchKeyEvent', { type: 'keyDown', text: ' ', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }),
      up: () => S('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 })
    },
    /* a box emptied as a person empties it: a click, its text selected, then Backspace as the keyboard sends it */
    async clear(sel, o) {
      await page.click(sel, o);
      await evaluate((s) => { const e = document.querySelector(s); e.focus(); e.select(); return true; }, sel);
      const key = { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 };
      await S('Input.dispatchKeyEvent', Object.assign({ type: 'rawKeyDown' }, key));
      await S('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, key));
    },
    /* The mouse and a finger, moved step by step by the check itself (a sheet dragged by its head): mouse.move, down and
       up as those libraries have them, and touch.start, move and end, one finger on a touch screen
       (Input.dispatchTouchEvent). None of them waits for anything: the check reads what each step did. */
    mouse: {
      async move(x, y) {
        pointer.x = x; pointer.y = y;
        await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: pointer.held ? 'left' : 'none', buttons: pointer.held ? 1 : 0 });
      },
      async down() { pointer.held = true; await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: pointer.x, y: pointer.y, button: 'left', buttons: 1, clickCount: 1 }); },
      async up() { pointer.held = false; await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pointer.x, y: pointer.y, button: 'left', buttons: 0, clickCount: 1 }); }
    },
    touch: {
      start: (x, y) => S('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }),
      move: (x, y) => S('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] }),
      end: () => S('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    },
    async screenshot(o) {      // o: { path, clip: { x, y, width, height } }
      const r = await S('Page.captureScreenshot', o && o.clip ? { format: 'png', clip: Object.assign({ scale: 1 }, o.clip) } : { format: 'png' });
      const buf = Buffer.from(r.data, 'base64');
      if (o && o.path) fs.writeFileSync(o.path, buf);
      return buf;
    }
  };
  return page;
}

module.exports = { launch, chromePath };
