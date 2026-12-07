/* Saathi Next -- buses and fuel: add a bus, papers, tracker, service, fill correction. Plain script, ES5. Styles: next/sheets/busadmin.css (prefix ba-). Words: prefix ba.
 * Owned by slice S1 of saathi-next-gaps (docs/v2/plan/saathi-next-gaps-ui.md section 4); empty until that slice lands.
 *
 * S0 made this file so the slice owns only files that already exist: index.html loads it, sw.js keeps it and
 * test_next_caps.js requires it. A slice registers here, through the seams in next/app.js:
 *   App.defineSheet(name, fn, { cap: { id, where } })     a sheet, with the control it declares
 *   App.slot(slotName, { cap, sheet, args, title, icon, order, ... })    a row on a screen that drew a hook for it
 * A slot entry with no cap is drawn for nobody. */
