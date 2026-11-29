/* Garage Saathi v2 -- the phone-photos checks, part 2: checks 8 to 13 of test_v2_phone_photos_browser.js's list (the
 * second photo while the card is drawn again, the weak-signal closes, Sign off with no signal, a full phone, the old
 * app's photos as bytes). Split off on round 7's branch (the audit's point 10 of 29 Nov), each part with its own server
 * and Chrome; the checks are in v2_phone_photos_checks.js, unchanged.
 * Run: node test_v2_phone_photos_2_browser.js     Exits non-zero on any failure.
 * Knobs: V2PHOTO2_PORT (asked of the OS unless said), V2PHOTO2_ROOT, V2PHOTO2_ONLY, V2PHOTO2_KEEPGOING, CHROME_BIN,
 * PYTHON. Run it through ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh. */
'use strict';
require('./v2_phone_photos_checks.js')({ prefix: 'V2PHOTO2', tag: 'photo2', part: 2 });
