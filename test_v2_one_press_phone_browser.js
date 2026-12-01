/* Garage Saathi v2 -- ONE PRESS AFTER A SEARCH with a FINGER, at 360 x 740 (a phone's screen and touch), on every page
 * with a search of its own: the box touched, words typed with real keys, the cursor left in the box, the first row
 * found touched once -- it opens (round 7's branch, the audit's look of 29 Nov: Store lost the first touch too). The
 * touch is a touch down and up at the row's middle, out of which the browser makes its own tap. What is pressed on each
 * page, and why one tab: v2_one_press.js.
 * Run: node test_v2_one_press_phone_browser.js     Exits non-zero on any failure.
 * RED ON 560b8a7: git archive 560b8a7 | tar -x -C <dir> && V2ONE_ROOT=<dir> node test_v2_one_press_phone_browser.js
 */
'use strict';
require('./v2_one_press.js')({ tag: 'one-phone', root: __dirname, width: 360, height: 740, touch: true,
  name: 'at 360 with a finger, on every page with a search of its own: words typed, the cursor left in the box, the first row found touched once -- it opens' });
