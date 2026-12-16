/* Saathi Next -- who changed what. Plain script, ES5; global NextChangelog. No stylesheet of its own: Kit rows only.
 * Words: prefix cl. Test: test_next_changelog.js (node, no browser). Spec: docs/v2/plan/saathi-next-changelog-{ux,ui}.md.
 *
 * WHAT IS HERE: the sheet `changes`, for viewAdoption (the owner). It asks the server's GET /changelog (Sync.changelog)
 * when it opens and when a filter changes. The log is written by the server as each change is accepted and no phone
 * keeps a copy, so the sheet needs a signal; offline or a failed call says so, with a row to try again.
 *
 * Args: { store, recId } for one record (the fill sheet's "Show changes"), or nothing for everything (Me). */
var NextChangelog = (function (root) {
  'use strict';

  W.register({
    clTitle: { en: 'Change log', hi: 'बदलाव का रिकॉर्ड' },
    clTitleOne: { en: 'Changes to this record', hi: 'इस रिकॉर्ड में बदलाव' },
    clShow: { en: 'Show changes', hi: 'बदलाव देखें' },
    clAll: { en: 'All', hi: 'सब' },
    clKFuel: { en: 'Diesel', hi: 'डीज़ल' },
    clKDef: { en: 'AdBlue', hi: 'AdBlue' },
    clKBuses: { en: 'Buses', hi: 'बसें' },
    clKCrew: { en: 'Crew', hi: 'क्रू' },
    clKJobs: { en: 'Job cards', hi: 'जॉब कार्ड' },
    clKParts: { en: 'Parts', hi: 'पुर्ज़े' },
    clPerson: { en: 'Person', hi: 'व्यक्ति' },
    clEveryone: { en: 'Everyone', hi: 'सभी' },
    clAdd: { en: '{0} added {1}', hi: '{0} ने {1} जोड़ा' },
    clEdit: { en: '{0} changed {1}', hi: '{0} ने {1} बदला' },
    clDelete: { en: '{0} deleted {1}', hi: '{0} ने {1} हटाया' },
    clRestore: { en: '{0} restored {1}', hi: '{0} ने {1} वापस लाया' },
    clMoreF: { en: '+{0} more', hi: '+{0} और' },
    clNone: { en: 'No changes yet', hi: 'अभी कोई बदलाव नहीं' },
    clNoneF: { en: 'No changes match', hi: 'कोई बदलाव मेल नहीं खाता' },
    clNoneSub: { en: 'Changes are kept from 16 Dec 2026, when the log started.', hi: 'बदलाव 16 दिसंबर 2026 से रखे जा रहे हैं, जब यह रिकॉर्ड शुरू हुआ।' },
    clOffline: { en: 'No signal. The change log is on the server.', hi: 'सिग्नल नहीं है। बदलाव का रिकॉर्ड सर्वर पर है।' },
    clFailed: { en: 'Could not load the change log ({0})', hi: 'बदलाव का रिकॉर्ड नहीं खुला ({0})' },
    clCap: { en: 'Showing the latest {0}', hi: 'नवीनतम {0} दिखा रहे हैं' },
    clBlank: { en: 'empty', hi: 'खाली' },
    clYes: { en: 'yes', hi: 'हाँ' },
    clNo: { en: 'no', hi: 'नहीं' },
    clThing_fuel: { en: 'a diesel fill', hi: 'डीज़ल फ़िल' },
    clThing_def: { en: 'an AdBlue fill', hi: 'AdBlue फ़िल' },
    clThing_buses: { en: 'bus', hi: 'बस' },
    clThing_drivers: { en: 'crew', hi: 'क्रू' },
    clThing_jobcards: { en: 'a job card', hi: 'जॉब कार्ड' },
    clThing_parts: { en: 'a part', hi: 'पुर्ज़ा' },
    clThing_other: { en: '{0}', hi: '{0}' },
    clF_litres: { en: 'Litres', hi: 'लीटर' },
    clF_cost: { en: 'Amount', hi: 'रकम' },
    clF_amount: { en: 'Amount', hi: 'रकम' },
    clF_odometer: { en: 'Km reading', hi: 'किमी रीडिंग' },
    clF_at: { en: 'Date', hi: 'तारीख़' },
    clF_loggedAt: { en: 'Logged', hi: 'दर्ज' },
    clF_busId: { en: 'Bus', hi: 'बस' },
    clF_full: { en: 'Full tank', hi: 'फ़ुल टैंक' },
    clF_noKm: { en: 'No km reading', hi: 'किमी रीडिंग नहीं' },
    clF_pump: { en: 'Pump', hi: 'पंप' },
    clF_place: { en: 'Place', hi: 'जगह' },
    clF_status: { en: 'Status', hi: 'स्थिति' },
    clF_qty: { en: 'Quantity', hi: 'मात्रा' },
    clF_name: { en: 'Name', hi: 'नाम' },
    clF_regNo: { en: 'Registration', hi: 'रजिस्ट्रेशन' },
    clF_phone: { en: 'Phone', hi: 'फ़ोन' },
    clF_photo: { en: 'Photo', hi: 'फ़ोटो' },
    clF_notes: { en: 'Notes', hi: 'नोट' },
    clF_by: { en: 'Logged by', hi: 'दर्ज करने वाले' },
    clF_createdAt: { en: 'Created', hi: 'बनाया' },
    adPl_changes: { en: 'Change log', hi: 'बदलाव का रिकॉर्ड' }
  });

  var ROW_CAP = 200;
  var KINDS = [
    { id: 'all', word: 'clAll', store: null },
    { id: 'fuel', word: 'clKFuel', store: 'fuel' },
    { id: 'def', word: 'clKDef', store: 'def' },
    { id: 'buses', word: 'clKBuses', store: 'buses' },
    { id: 'drivers', word: 'clKCrew', store: 'drivers' },
    { id: 'jobcards', word: 'clKJobs', store: 'jobcards' },
    { id: 'parts', word: 'clKParts', store: 'parts' }
  ];
  var MONEY = { cost: 1, amount: 1, price: 1, total: 1 };
  var DATES = { at: 1, loggedAt: 1, fittedAt: 1, date: 0 };

  function esc(s) { return root.Kit.esc(s); }
  function arr(a) { return Array.isArray(a) ? a : []; }
  function cacheNow() { return (root.S && root.S.cache) || {}; }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function dayText(ms) { var d = new Date(ms); return d.getDate() + ' ' + MON[d.getMonth()]; }
  function timeText(ms) { var d = new Date(ms); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }

  function nameOf(id, c) {
    var u = arr(c.users), i;
    for (i = 0; i < u.length; i++) if (u[i] && String(u[i].id) === String(id)) return String(u[i].name || id);
    return String(id || '');
  }
  function regOf(busId, c) {
    var b = arr(c.buses), i;
    for (i = 0; i < b.length; i++) if (b[i] && String(b[i].id) === String(busId)) return String(b[i].regNo || b[i].id);
    return '';
  }

  var FIELD_WORDS = ['litres', 'cost', 'amount', 'odometer', 'at', 'loggedAt', 'busId', 'full', 'noKm', 'pump', 'place',
    'status', 'qty', 'name', 'regNo', 'phone', 'photo', 'notes', 'by', 'createdAt'];
  /* a field with a word of its own reads as that word; any other is shown by its key */
  function fieldWord(k) { return FIELD_WORDS.indexOf(k) >= 0 ? W.t('clF_' + k) : String(k); }

  /* one value as a person reads it */
  function valText(k, v, c) {
    if (v === null || v === undefined || v === '') return W.t('clBlank');
    if (v === true) return W.t('clYes');
    if (v === false) return W.t('clNo');
    if (typeof v === 'number') {
      var u = root.NextToday && root.NextToday.util;
      if (MONEY[k]) return u && u.rupees ? u.rupees(v) : '₹' + String(Math.round(v));
      if ((DATES[k] || /At$/.test(k)) && v > 1e11) return dayText(v) + ' ' + timeText(v);
      return u && u.group && v === Math.round(v) ? u.group(v) : String(v);
    }
    if (k === 'busId') { var r = regOf(v, c); if (r) return r; }
    if (k === 'by' || k === 'assignedTo') return nameOf(v, c);
    if (typeof v === 'object') { try { return JSON.stringify(v); } catch (e) { return '…'; } }
    return String(v);
  }

  function pairText(k, p, c) {
    var was = arr(p)[0], now = arr(p)[1];
    return fieldWord(k) + ': ' + (was === null || was === undefined ? '' : valText(k, was, c) + ' → ') + valText(k, now, c);
  }

  /* an edit that did not move the bus carries no busId: the phone's own copy of the record knows it */
  function busOfRecord(row, c) {
    var l = arr(c[row.store]), i;
    for (i = 0; i < l.length; i++) if (l[i] && String(l[i].id) === String(row.recId)) return l[i].busId;
    return '';
  }

  /* "a diesel fill MP44ZF2198" / "bus MP09AB1234" / "crew Ramesh" */
  function thingText(row, c) {
    var f = row.fields || {}, now = function (k) { return f[k] ? f[k][1] : undefined; };
    var label = '';
    if (row.store === 'fuel' || row.store === 'def') label = regOf(now('busId') || (f.busId && f.busId[0]) || busOfRecord(row, c), c);
    else if (row.store === 'buses') label = String(now('regNo') || regOf(row.recId, c) || '');
    else if (row.store === 'drivers') label = String(now('name') || '');
    var word = ['fuel', 'def', 'buses', 'drivers', 'jobcards', 'parts'].indexOf(row.store) >= 0 ? W.t('clThing_' + row.store) : W.t('clThing_other', [row.store]);
    if (!label && row.store !== 'fuel' && row.store !== 'def') label = String(row.recId || '').slice(0, 12);
    return label ? word + ' ' + label : word;
  }

  var ACTION = { add: 'clAdd', edit: 'clEdit', delete: 'clDelete', restore: 'clRestore' };

  /* the row for one change: title, up to three field pairs, the time */
  function rowFor(row, c, open) {
    var K = root.Kit, keys = Object.keys(row.fields || {});
    var title = W.t(ACTION[row.action] || 'clEdit', [nameOf(row.by, c), thingText(row, c)]);
    var shown = open ? keys : keys.slice(0, 3);
    var sub = shown.map(function (k) { return pairText(k, row.fields[k], c); }).join(' · ');
    if (!open && keys.length > 3) sub += ' · ' + W.t('clMoreF', [keys.length - 3]);
    /* tapped open: every changed field on a line of its own, under the change's own row */
    if (open && shown.length) {
      return K.row({ act: 'clRow', args: row.id, title: title, right: { text: timeText(row.at) } }) +
        shown.map(function (k) { return K.row({ title: { html: '<span class="k-muted">' + esc(pairText(k, row.fields[k], c)) + '</span>' } }); }).join('');
    }
    return K.row({ act: 'clRow', args: row.id, title: title, sub: sub || undefined, right: { text: timeText(row.at) } });
  }

  /* the list, grouped by day, newest first */
  function listHtml(rows, c, ui) {
    var K = root.Kit, out = '', day = null, dayMs = 0, buf = [];
    function flush() { if (buf.length) out += K.group({ head: dayText(dayMs), rows: buf }); buf = []; }
    rows.slice(0, ROW_CAP).forEach(function (r) {
      var k = dayKey(r.at);
      if (k !== day) { flush(); day = k; dayMs = r.at; }
      buf.push(rowFor(r, c, ui.open === r.id));
    });
    flush();
    return out;
  }

  function people(rows) {
    var seen = {}, out = [];
    rows.forEach(function (r) { if (r.by && !seen[r.by]) { seen[r.by] = true; out.push(r.by); } });
    return out;
  }

  function bodyHtml(st, ctx) {
    var K = root.Kit, c = cacheNow(), ui = st.ui, out = '';
    if (!st.one) {
      out += K.chips({ id: 'clKind', on: ui.kind, items: KINDS.map(function (k) { return { id: k.id, label: W.t(k.word) }; }) });
      out += K.group({ rows: [K.row({ act: 'clWho', title: W.t('clPerson'), right: { text: ui.by ? nameOf(ui.by, c) : W.t('clEveryone') }, chevron: true })] });
    }
    if (st.state === 'loading') return out + K.skeleton(4);
    if (st.state === 'offline') return out + K.error({ act: 'clRetry', title: W.t('clOffline') });
    if (st.state === 'failed') return out + K.error({ act: 'clRetry', title: W.t('clFailed', [st.code]) });
    var rows = arr(st.rows);
    if (!rows.length) return out + K.empty({ icon: 'clock', title: W.t(ui.kind !== 'all' || ui.by ? 'clNoneF' : 'clNone'), sub: W.t('clNoneSub') });
    out += listHtml(rows, c, ui);
    if (st.more || rows.length > ROW_CAP) out += '<p class="k-foot">' + esc(W.t('clCap', [ROW_CAP])) + '</p>';
    return out;
  }

  function query(st) {
    var q = { limit: ROW_CAP };
    if (st.one) { q.store = st.one.store; q.id = st.one.recId; }
    else {
      var k = KINDS.filter(function (x) { return x.id === st.ui.kind; })[0];
      if (k && k.store) q.store = k.store;
      if (st.ui.by) q.by = st.ui.by;
    }
    return q;
  }

  function lockedSpec() {
    return { name: 'changes', title: W.t('clTitle'), detent: 'large', body: root.Kit.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function changesSpec(args, ctx) {
    if (!ctx.can('viewAdoption')) return lockedSpec();
    var K = root.Kit;
    var st = { state: 'loading', rows: [], more: false, code: 0, closed: false, seq: 0,
      one: args && args.store && args.recId ? { store: String(args.store), recId: String(args.recId) } : null,
      ui: { kind: 'all', by: args && args.by ? String(args.by) : '', open: null } };
    var whoList = [];
    return {
      name: 'changes', title: W.t(st.one ? 'clTitleOne' : 'clTitle'), detent: 'large',
      body: bodyHtml(st, ctx),
      onClose: function () { st.closed = true; },
      onOpen: function (h) {
        function draw() { if (!st.closed) h.update(bodyHtml(st, ctx)); }
        function load() {
          var my = ++st.seq, S = root.Sync;
          st.state = 'loading'; draw();
          var p = S && typeof S.changelog === 'function' ? S.changelog(query(st)) : Promise.resolve({ failed: 0 });
          Promise.resolve(p).then(function (r) {
            if (st.closed || my !== st.seq) return;
            if (r && r.ok) {
              st.rows = arr(r.body && r.body.rows); st.more = !!(r.body && r.body.more); st.state = 'ready';
              if (!st.ui.by && st.ui.kind === 'all') whoList = people(st.rows);
            } else if (r && r.offline) st.state = 'offline';
            else { st.state = 'failed'; st.code = (r && r.failed) || 0; }
            draw();
          }, function () { if (!st.closed && my === st.seq) { st.state = 'offline'; draw(); } });
        }
        K.on(h.el, 'clKind', function (b) { st.ui.kind = String(b.args || 'all'); st.ui.open = null; load(); });
        K.on(h.el, 'clRetry', function () { load(); });
        K.on(h.el, 'clRow', function (b) { st.ui.open = st.ui.open === b.args ? null : b.args; draw(); });
        K.on(h.el, 'clWho', function () {
          var c = cacheNow(), ids = whoList.length ? whoList : arr(c.users).filter(function (u) { return u && !u._deleted; }).map(function (u) { return u.id; });
          var items = [{ id: '', title: W.t('clEveryone') }].concat(ids.map(function (id) { return { id: id, title: nameOf(id, c) }; }));
          if (!K.picker) return;
          Promise.resolve(K.picker({ title: W.t('clPerson'), items: items, search: items.length > 8 })).then(function (pick) {
            if (!pick) return;
            st.ui.by = String(pick.id || ''); st.ui.open = null; load();
          });
        });
        load();
      }
    };
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('changes', changesSpec, { viewAdoption: { id: 'changes-open', where: 'sheet:changes' } });
  }
  /* "Show changes" on a diesel or AdBlue fill's sheet, under "Edit this fill" (ui 4) */
  if (typeof App !== 'undefined' && App.slot) {
    App.slot('fillActions', {
      cap: 'viewAdoption', title: function () { return W.t('clShow'); }, icon: 'clock', sheet: 'changes', order: 20, control: 'fuel-changes',
      args: function (ctx, rec) { return { store: rec.kind, recId: rec.id }; }
    });
  }

  var api = { changesSpec: changesSpec, rowFor: rowFor, thingText: thingText, pairText: pairText, valText: valText, query: query, bodyHtml: bodyHtml, ROW_CAP: ROW_CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.NextChangelog = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
