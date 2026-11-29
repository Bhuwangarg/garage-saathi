/* Garage Saathi v2 -- ONE PRESS AFTER A SEARCH with a MOUSE, at 1366 x 768 (the office's screen), on every page with a
 * search of its own: words typed with real keys, the cursor left in the box, the first row found pressed once -- it
 * opens (round 7's branch, the audit's look of 29 Nov). What is pressed on each page, and why one tab: v2_one_press.js.
 * Run: node test_v2_one_press_desk_browser.js     Exits non-zero on any failure.
 * RED ON 560b8a7: git archive 560b8a7 | tar -x -C <dir> && V2ONE_ROOT=<dir> node test_v2_one_press_desk_browser.js
 */
'use strict';
require('./v2_one_press.js')({ tag: 'one-desk', root: __dirname, width: 1366, height: 768, touch: false,
  name: 'at 1366 with a mouse, on every page with a search of its own: words typed, the cursor left in the box, the first row found pressed once -- it opens' });
