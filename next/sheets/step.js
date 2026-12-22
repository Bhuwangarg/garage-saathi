/* Saathi Next -- a step inside a sheet. Plain script, ES5; global NextStep. No words of its own.
 * Spec: docs/v2/plan/saathi-next-parity-ui.md 2.2. Test: test_next_step_browser.js (Chrome, the phone and the desk).
 *
 * The kit draws two sheets at most, so choosing a bus, making a part or adding expenses is drawn in the sheet that asked,
 * in place of its view, under a Back row: what NextJob.pickInto and the counter's finder do, said once.
 *
 *   NextStep.open(h, o) -> step
 *     h          the sheet's handle, as the kit or the desk gave it to onOpen
 *     o.body     html under the Back row
 *     o.footer   html of the foot's buttons, o.n how many; without it the foot goes
 *     o.guard    function -> true while the step holds typing nobody has saved: Back asks "Discard this?" first
 *     o.onBack   draws the sheet's own view again, from its own state (kept html may be old by then)
 *     o.from     the control that opened the step, which has the focus again on the way back (default: the focused one)
 *     o.fresh    function -> the body as it is now, for a step that is read and not filled in (a bill in its supplier's
 *                sheet): it is drawn again as the records change, as a page is (app.js Pages). Every other step is let be
 *   step.end()   the view again and nothing asked: after a save, or a choice made
 *   step.on()    whether this step is still the one on show (a save that lands late asks before it draws)
 *
 * The step's own acts are wired by whoever opens it, on h.el. A step is no history entry: the phone's Back, the X and
 * the scrim close the whole sheet, and ask when it is dirty (h.dirty, kit.js). It is not animated: it takes the view's
 * place at once. */
var NextStep = (function (root) {
  'use strict';

  function K() { return root.Kit; }
  function t(id) { return W.t(id); }

  /* The foot of a sheet or of the desk's pane entry: its own classes stay (NextJob.setFooter writes the phone's). */
  function foot(el, html, n, cls) {
    var act = el.querySelector('.k-sheet-act');
    if (!html) { if (act) act.parentNode.removeChild(act); return; }
    if (!act) { act = root.document.createElement('div'); act.className = cls || 'k-sheet-act'; el.appendChild(act); }
    act.className = act.className.replace(/\s*k-n\d+/g, '') + ' k-n' + (n || 1);
    act.innerHTML = html;
  }

  function keyOf(node, el) {
    var b = node && node.closest ? node.closest('[data-act]') : null;
    return b && el.contains(b) ? b.getAttribute('data-act') + '|' + b.getAttribute('data-args') : null;
  }
  function focusOn(el, key) {
    var all = key ? el.querySelectorAll('[data-act]') : [], to = null, i;
    for (i = 0; i < all.length && !to; i++) if (keyOf(all[i], el) === key) to = all[i];
    to = to || el.querySelector('.k-sheet-title');
    if (to && to.focus) to.focus({ preventScroll: true });
  }

  function open(h, o) {
    var el = h.el, body = el.querySelector('.k-sheet-body'), act = el.querySelector('.k-sheet-act');
    var was = {
      top: body.scrollTop, foot: act ? act.innerHTML : '', cls: act ? act.className : '',
      n: act && /k-n(\d+)/.test(act.className) ? Number(RegExp.$1) : 1,
      key: keyOf(o.from || root.document.activeElement, el), dirty: h.dirty()
    };
    var step = { on: function () { return h.el === el && el.__step === step; }, end: function () { leave(false); } };
    function leave(dropped) {
      if (!step.on()) return;
      el.__step = null;
      if (dropped) h.dirty(was.dirty);                 // what was typed in the step went with it; the rest stands
      foot(el, was.foot, was.n, was.cls);              // before onBack, which may set the foot from what it knows now
      o.onBack();
      var b = el.querySelector('.k-sheet-body');
      if (b) b.scrollTop = was.top;
      focusOn(el, was.key);
    }
    el.__step = step;
    var top = '<button type="button" class="fl-backrow" data-act="stepBack">' + root.Icon('back', 16) + '<span>' + K().esc(t('back')) + '</span></button>';
    h.update(top + (o.body || ''));
    if (o.fresh) step.fresh = function () { var now = step.on() ? o.fresh() : null; if (now) h.renew(top + now); };
    foot(el, o.footer, o.n, was.cls);
    body.scrollTop = 0;
    K().on(el, 'stepBack', function () {
      if (!step.on()) return;
      if (!o.guard || !o.guard()) { leave(true); return; }
      K().dialog({ title: t('kitDiscardTitle'), body: t('kitDiscardMsg'), ok: t('kitDiscard'), cancel: t('kitKeepEditing'), danger: true })
        .then(function (yes) { if (yes) leave(true); });
    });
    var back = el.querySelector('[data-act="stepBack"]');
    if (back) back.focus({ preventScroll: true });
    return step;
  }

  var api = { open: open };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
