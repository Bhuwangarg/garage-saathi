/* What a screen or a sheet may say while a person's first copy of the records is still arriving (next/app.js, "The first
 * copy"). Not a check (no `test_` prefix). For the suites that draw a screen in plain node: each asks the same two things
 * of it, in both languages.
 *   - While the copy is coming it says nothing that is only true of the whole of it: not that there is nothing, no count,
 *     no 0. It says "Loading", or draws the kit's skeleton, and draws the rows that have come.
 *   - When the copy is here it says all of it, as it did before. That is asked too because a word that nobody draws any
 *     more is "not said" for ever, and the first half would hold nothing.
 *
 *   const first = require('./next_first_copy.js');
 *   first.bothWays((over) => html of the screen with `over` in its ctx, {
 *     whole: () => [W.t('flYEmptyYard'), W.t('flYSub', [0])],     what is only true of the whole copy
 *     drawn: () => ['XX00 RR 0102'],                              what is drawn in both cases (the rows that have come)
 *     silent: true                                                it says no "Loading" of its own, only the skeleton
 *     quiet: true                                                 it says nothing of it: what has come is all there is to draw
 *     zeros: true                                                 the 0s it says are not counted out of the copy
 *   });
 *
 * When the copy ends is ctx.arriving's own business (test_next_frame.js), and with the server's own pages in a browser
 * test_next_first_copy_browser.js's. */
'use strict';
const assert = require('assert');

/* what a person reads: the skeleton's own word is for a screen reader and is not on the screen */
function words(html) {
  return String(html).replace(/<span class="k-vh">[^<]*<\/span>/g, '').replace(/<[^>]*>/g, ' ')
    .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}
const ZERO = /(?:^|[\s(·₹])0(?=$|[\s)·])/;

function bothWays(draw, o) {
  const W = global.W, was = W.lang();
  try {
    ['en', 'hi'].forEach((lang) => {
      W.setLang(lang);
      const word = W.t('kitLoading'), whole = (o.whole ? o.whole() : []).map(words), drawn = (o.drawn ? o.drawn() : []).map(words);
      const html = String(draw({ arriving: () => word })), coming = words(html), here = words(draw({ arriving: () => '' }));
      assert.deepStrictEqual(whole.filter((w) => coming.indexOf(w) >= 0), [], lang + ', while it is coming, says what only the whole copy can say: ' + coming);
      assert.ok(o.zeros || !ZERO.test(coming), lang + ', while it is coming, says 0: ' + coming);
      assert.ok(o.quiet || coming.indexOf(word) >= 0 || (o.silent && html.indexOf('aria-busy="true"') >= 0), lang + ', while it is coming, does not say so: ' + coming);
      assert.deepStrictEqual(drawn.filter((w) => coming.indexOf(w) < 0), [], lang + ', while it is coming, does not draw what has come: ' + coming);
      assert.deepStrictEqual(whole.concat(drawn).filter((w) => here.indexOf(w) < 0), [], lang + ', when it is here, does not say what it said: ' + here);
      assert.ok(here.indexOf(word) < 0, lang + ', when it is here, goes on saying that it is loading: ' + here);
    });
  } finally { W.setLang(was); }
}

module.exports = { words, bothWays };
