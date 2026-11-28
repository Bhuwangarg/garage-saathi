/* Garage Saathi v2: the one type-to-search picker. Plain script, ES5, no module system, no dependencies.
 * Spec: docs/v2/plan/round3-daily-work-ui.md section 1. Test: test_v2_picker.js.
 *
 *   Picker.source(name, items, extra)   items: an array, or a function returning one, of
 *                                       {id, label, sub, find}; `find` is more text to match (a part number).
 *                                       extra(query, shownCount): optional markup drawn after the rows.
 *   Picker.html(opts) -> string         opts {name, label, placeholder, max, value}
 *   Picker.value(root) -> id | ''       the chosen id, read off the root's data-value
 *   Picker.match(item, query) -> bool   the matching rule, exported so screens and checks use the same one
 *
 * WHY THIS EXISTS (audit D3, D4; round 3 item 3). "I need a part" was a drop-down of all 2,401 parts with the first
 * one already chosen, and Store -> Issue's search box held one letter: every key rebuilt the sheet, the box with
 * it, so the cursor and the keyboard went after the first letter. This picker is built for a bus, a job card and a
 * person too (round 5), so its rules are written once:
 *
 *   1. IT OPENS WITH NOTHING CHOSEN. A pre-chosen part is how a part was charged to the wrong bus (d738a6e).
 *   2. TYPING REDRAWS THE LIST UNDER THE BOX, AND NOTHING ELSE. The box that has the cursor is never replaced,
 *      re-created or given a value by this file; the one `input` listener below writes only [data-pk-list].
 *      A screen that holds a picker must not redraw its sheet on the picker's typing either -- its own field
 *      handler sees an input with no data-field and leaves it alone.
 *   3. THE CATALOGUE'S MATCHING RULE: case-insensitive substring over the label and `find`, nothing else. No
 *      stemming, no "did you mean": FULE FILTER is spelt that way on the shelf (store.js `matches`).
 *   4. AT MOST `max` ROWS (20) are drawn, with how many more matched. 2,401 parts filtered per key is one pass
 *      over an array and twenty rows of markup; the list's own height is fixed, so nothing below it moves.
 *   5. IN NAME ORDER, AN EXACT NAME FIRST, then the names that START with what was typed, then the rest. Found by the
 *      round-3 hand run on the 100-bus fleet: 58 parts match "oil filter", the list held them in storage order
 *      (p1, p10, p100, ...), and the plain "Oil Filter" was not among the first 20 -- typing a part's whole name could
 *      not reach it. The old app sorted the part list by name (app.js:9158). The order is worked out once per
 *      registration, not per key.
 *
 * CHOOSING is a press on a row. The box and the list give way to the chosen item and a Change control, the root
 * carries `data-value`, and a `picker-change` event bubbles from the root with {name, id} (id '' after Change).
 * The screen listens for that event; it may redraw then, because the cursor is on the pressed row, not in a box.
 *
 * ONE listener per event type on the document, installed at load, in the shape of ui/photos.js: a markup string
 * cannot carry a function, and this runs before any screen's own handler. A row is a button with no data-act, so a
 * screen's delegated click handler finds nothing to do with it. Load order: after ui/words.js and ui/icons.js.
 */
(function (window) {
  'use strict';

  var MAX = 20;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function draw(name, size) { return typeof window.icon === 'function' ? window.icon(name, { size: size }) : ''; }

  /* Every fixed word here, in one table, so the Hindi parity check sees it. The local copy is the fallback for a
   * page that loads the primitives without ui/words.js, as ui/photos.js keeps. */
  var local = {};
  var W = {
    register: function (table) {
      var k;
      for (k in table) if (has(table, k)) local[k] = table[k];
      if (window.W && typeof window.W.register === 'function') window.W.register(table);
    }
  };
  W.register({
    pkSearch: { en: 'Search', hi: 'खोजें' },
    pkStart: { en: 'Type a few letters of the name or the number.', hi: 'नाम या नंबर के कुछ अक्षर लिखिए।' },
    pkMore: { en: '{shown} of {total} shown. Type more to narrow.', hi: '{total} में से {shown} दिख रहे। और लिखकर छाँटिए।' },
    pkNone: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },
    pkChange: { en: 'Change', hi: 'बदलें' },
    pkChosen: { en: 'Chosen', hi: 'चुना गया' }
  });
  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && has(vals, k) ? String(vals[k]) : '';
    });
  }
  // A missing word costs a word, never the sheet the picker sits in (ui/photos.js says why).
  function say(id, vals) {
    var t = '';
    if (typeof window.w === 'function') {
      try { t = window.w(id); } catch (e) { t = ''; }
    }
    if (t == null || String(t) === '') t = local[id] ? local[id].en : '';
    return vals ? put(t, vals) : t;
  }

  /* ---------- the lists, by name ---------- */

  var sources = {};
  function source(name, items, extra) {
    sources[String(name)] = { items: items, extra: typeof extra === 'function' ? extra : null, sorted: null };
  }
  function lower(v) { return String(v == null ? '' : v).toLowerCase(); }
  /* The list in name order, worked out the first time it is asked for after the screen registered it (a sheet
   * registers its list as it is drawn, so the order is fresh for each sheet and costs nothing per key). */
  function itemsOf(name) {
    var s = sources[String(name)];
    if (!s) return [];
    if (s.sorted) return s.sorted;
    var v = typeof s.items === 'function' ? s.items() : s.items;
    var list = (v && typeof v.length === 'number') ? Array.prototype.slice.call(v) : [];
    var keyed = [], i;
    for (i = 0; i < list.length; i++) if (list[i]) keyed.push({ k: lower(list[i].label == null ? list[i].id : list[i].label), it: list[i] });
    keyed.sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : 0; });
    s.sorted = [];
    for (i = 0; i < keyed.length; i++) s.sorted.push(keyed[i].it);
    return s.sorted;
  }
  function find(name, id) {
    var list = itemsOf(name), i;
    for (i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
    return null;
  }

  function match(it, q) {
    if (!it) return false;
    var needle = String(q == null ? '' : q).replace(/^\s+|\s+$/g, '').toLowerCase();
    if (needle === '') return true;
    if (String(it.label == null ? '' : it.label).toLowerCase().indexOf(needle) >= 0) return true;
    var more = String(it.find == null ? '' : it.find).toLowerCase();
    return more !== '' && more.indexOf(needle) >= 0;
  }

  /* ---------- markup ---------- */

  function rowHtml(it) {
    return '<button type="button" class="v2row pk-row" data-pk-id="' + esc(it.id) + '">'
      + '<span class="lead">' + draw(it.mark || 'part', 20) + '</span>'
      + '<div class="txt"><div class="t">' + esc(it.label == null ? it.id : it.label) + '</div>'
      + (it.sub ? '<div class="sub">' + esc(it.sub) + '</div>' : '') + '</div>'
      + '</button>';
  }

  // The rows for a query: the hint before anything is typed, then at most `max` matches and what was left out.
  function listHtml(name, q, max) {
    var cap = Number(max) > 0 ? Math.floor(Number(max)) : MAX;
    var query = String(q == null ? '' : q).replace(/^\s+|\s+$/g, '');
    var s = sources[String(name)];
    var extra = s && s.extra ? s.extra : null;
    if (query === '') return '<p class="pk-hint">' + esc(say('pkStart')) + '</p>';
    var list = itemsOf(name), out = '', shown = 0, total = 0, i;
    var needle = query.toLowerCase(), exact = [], starts = [], rest = [];
    for (i = 0; i < list.length; i++) {
      if (!match(list[i], query)) continue;
      total++;
      var lab = lower(list[i].label);
      // Three buckets, each in name order: the whole name typed, the name begun, the name containing it.
      if (lab === needle) exact.push(list[i]);
      else if (lab.indexOf(needle) === 0) { if (starts.length < cap) starts.push(list[i]); }
      else if (rest.length < cap) rest.push(list[i]);
    }
    var ranked = exact.concat(starts, rest);
    for (i = 0; i < ranked.length && shown < cap; i++) { out += rowHtml(ranked[i]); shown++; }
    if (!total) out = '<p class="pk-hint">' + esc(say('pkNone', { q: '“' + query + '”' })) + '</p>';
    else if (total > shown) out += '<p class="pk-hint">' + esc(say('pkMore', { shown: shown, total: total })) + '</p>';
    if (extra) out += extra(query, shown) || '';
    return out;
  }

  function chosenHtml(it) {
    return '<div class="v2row pk-chosen"><span class="lead">' + draw(it.mark || 'part', 20) + '</span>'
      + '<div class="txt"><div class="t"><span class="sr-only">' + esc(say('pkChosen')) + ' </span>' + esc(it.label == null ? it.id : it.label) + '</div>'
      + (it.sub ? '<div class="sub">' + esc(it.sub) + '</div>' : '') + '</div>'
      + '<div class="act"><button type="button" class="btn btn-quiet" data-pk-change>' + esc(say('pkChange')) + '</button></div></div>';
  }

  function findHtml(name, opts) {
    var label = opts.label == null || String(opts.label) === '' ? say('pkSearch') : String(opts.label);
    return '<label class="num pk-find"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field" type="search" autocomplete="off" spellcheck="false" enterkeyhint="search" data-pk-q'
      + (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : '') + '></label>'
      + '<div class="pk-list" data-pk-list role="listbox">' + listHtml(name, '', opts.max) + '</div>';
  }

  /* The whole picker. `value` draws it already chosen -- only for a choice the PERSON made earlier (a line read
   * off a bill and matched, a part chosen before the sheet redrew), never as a default. */
  function html(opts) {
    var o = opts || {};
    var name = String(o.name || 'picker');
    var chosen = o.value != null && String(o.value) !== '' ? find(name, o.value) : null;
    return '<div class="pk" data-picker="' + esc(name) + '" data-value="' + esc(chosen ? chosen.id : '') + '"'
      + ' data-max="' + esc(Number(o.max) > 0 ? Math.floor(Number(o.max)) : MAX) + '"'
      + (o.label ? ' data-label="' + esc(o.label) + '"' : '')
      + (o.placeholder ? ' data-ph="' + esc(o.placeholder) + '"' : '')
      + (o.key != null ? ' data-pk-key="' + esc(o.key) + '"' : '') + '>'
      + (chosen ? chosenHtml(chosen) : findHtml(name, o)) + '</div>';
  }

  function value(root) { return root && root.getAttribute ? String(root.getAttribute('data-value') || '') : ''; }
  function optsOf(root) {
    return { label: root.getAttribute('data-label') || '', placeholder: root.getAttribute('data-ph') || '',
             max: Number(root.getAttribute('data-max')) || MAX };
  }

  function announce(root, id) {
    var Ev = window.CustomEvent;
    if (typeof Ev !== 'function' || !root.dispatchEvent) return;
    root.dispatchEvent(new Ev('picker-change', { bubbles: true,
      detail: { name: root.getAttribute('data-picker'), id: id, key: root.getAttribute('data-pk-key') } }));
  }

  function choose(root, id) {
    var it = find(root.getAttribute('data-picker'), id);
    if (!it) return;
    root.setAttribute('data-value', String(it.id));
    root.innerHTML = chosenHtml(it);
    var ch = root.querySelector('[data-pk-change]');
    if (ch && typeof ch.focus === 'function') ch.focus();
    announce(root, String(it.id));
  }

  function clear(root) {
    root.setAttribute('data-value', '');
    root.innerHTML = findHtml(root.getAttribute('data-picker'), optsOf(root));
    var q = root.querySelector('[data-pk-q]');
    if (q && typeof q.focus === 'function') q.focus();
    announce(root, '');
  }

  /* ---------- the listeners: the list under the box, and the presses ---------- */

  function rootOf(el) { return el && typeof el.closest === 'function' ? el.closest('[data-picker]') : null; }

  function onInput(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.hasAttribute !== 'function' || !t.hasAttribute('data-pk-q')) return;
    var root = rootOf(t);
    var list = root ? root.querySelector('[data-pk-list]') : null;
    if (!list) return;
    // THE LIST, AND NOTHING ELSE. `t`, the box with the cursor, is not touched.
    list.innerHTML = listHtml(root.getAttribute('data-picker'), t.value, root.getAttribute('data-max'));
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    var row = t.closest('[data-pk-id]');
    var root = rootOf(row || t);
    if (!root) return;
    if (row) { if (ev.preventDefault) ev.preventDefault(); return choose(root, row.getAttribute('data-pk-id')); }
    if (t.closest('[data-pk-change]')) { if (ev.preventDefault) ev.preventDefault(); return clear(root); }
  }

  /* Enter in the box chooses the only match, and never submits whatever form the picker sits in. The down arrow
   * goes to the first row, so the office PC's keyboard can walk the list without the mouse. */
  function onKey(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.hasAttribute !== 'function' || !t.hasAttribute('data-pk-q')) return;
    var root = rootOf(t);
    if (!root) return;
    var rows = root.querySelectorAll('[data-pk-id]');
    if (ev.key === 'Enter') {
      if (ev.preventDefault) ev.preventDefault();
      if (rows.length === 1) choose(root, rows[0].getAttribute('data-pk-id'));
    } else if (ev.key === 'ArrowDown' && rows.length) {
      if (ev.preventDefault) ev.preventDefault();
      rows[0].focus();
    }
  }

  if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
    document.addEventListener('input', onInput);
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
  }

  window.Picker = { html: html, source: source, value: value, match: match, listHtml: listHtml, max: MAX };
})(window);
