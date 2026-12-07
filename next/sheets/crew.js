/* Saathi Next -- crew records: people, documents, notes, incidents, names to confirm. Plain script, ES5. Styles: next/sheets/crew.css (prefix cr-). Words: prefix cr.
 * Owned by slice S2 of saathi-next-gaps (docs/v2/plan/saathi-next-gaps-ui.md section 5); empty until that slice lands.
 *
 * S0 made this file so the slice owns only files that already exist: index.html loads it, sw.js keeps it and
 * test_next_caps.js requires it. A slice registers here, through the seams in next/app.js:
 *   App.defineSheet(name, fn, { cap: { id, where } })     a sheet, with the control it declares
 *   App.slot(slotName, { cap, sheet, args, title, icon, order, ... })    a row on a screen that drew a hook for it
 * A slot entry with no cap is drawn for nobody. */
