/* Garage Saathi v2 -- round 7, item 0: the layout sweep at 1024x768, the supervisor, in English
 * (evidence/round7-check/ORDER.md). One of fifteen files, five at each width, so that a run that fails says which
 * width and which logins, and no run holds the heavy lock for long. The sweep itself, its rules and its knobs are in
 * v2_layout_sweep.js, where it goes in v2_layout_stops.js and v2_layout_screens.js, and what it measures in
 * v2_layout_measure.js and the audit's probe (v2_audit_probe.js). Port 8947 unless V2L1024SE_PORT says otherwise (round 6's
 * old-style photo addresses carry the port, so it is known before the server starts; never 8766, 8794, 8797, 8798
 * or 8800-8919). Run: ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh node test_v2_layout_1024_supervisor_en_browser.js */
'use strict';
require('./v2_layout_sweep.js')({ width: 1024, height: 768, prefix: 'V2L1024SE', port: 8947, tag: 'l1024se',
  logins: ['supervisor'], langs: ['en'] });
