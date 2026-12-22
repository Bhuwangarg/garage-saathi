/* Saathi Next -- reading a supplier's bill. Plain script, ES5; global NextBillRead. Spec: docs/v2/plan/saathi-next-parity-ui.md sections 5 and 6.
 * Not built yet: the page and the worker name the file already (the parity groundwork). */
var NextBillRead = (function (root) {
  'use strict';
  var api = {};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
