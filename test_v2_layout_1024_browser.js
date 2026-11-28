/* Garage Saathi v2 -- round 7, item 0: the layout sweep at 1024x768 (evidence/round7-check/ORDER.md). One file per width,
 * so a run that fails says which width; the sweep itself, its rules and its knobs are in v2_layout_sweep.js, where it
 * goes in v2_layout_stops.js and v2_layout_screens.js, and what it measures in v2_layout_measure.js and the audit's
 * probe (v2_audit_probe.js). Port 8963 unless V2L1024_PORT says otherwise (round 6's old-style photo addresses carry the
 * port, so it is known before the server starts; never 8766, never 8800-8919).
 * Run: ~/Downloads/garage-saathi-audit-2026-11-22/tools/heavy.sh node test_v2_layout_1024_browser.js */
'use strict';
require('./v2_layout_sweep.js')({ width: 1024, height: 768, prefix: 'V2L1024', port: 8963, tag: 'l1024' });
