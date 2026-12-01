/* Garage Saathi v2 -- one build of the app on a device, whole, and every open page moved onto a new build together:
 * checks 5 to 12 of test_v2_one_build_browser.js, run from that file (round 7's branch, the audit's point 10 of 29 Nov:
 * no check file above about half of the suite's 300 s on this Mac under the suite's own load; the one file ran at 194 to
 * 205 s). That file runs checks 1 to 4. Each file has its own server, database and Chrome; every check sets up its own
 * build and devices, so none depends on another. Run: node test_v2_one_build_2_browser.js   Exits non-zero on any
 * failure. Knobs: V2OB2_PORT (asked of the OS unless said), V2OB2_ROOT, V2OB2_ONLY, V2OB2_ROUND2, CHROME_BIN, PYTHON.
 * No PIN is written anywhere: the demo accounts are given random PINs as the server first starts. */
'use strict';
global.__V2OB_PART = 2;
require('./test_v2_one_build_browser.js');
