/* Saathi Next -- suppliers and what they are owed. Plain script, ES5; global NextSuppliers. Spec: docs/v2/plan/saathi-next-parity-ui.md section 12.
 * Not built yet: the page and the worker name the file already (the parity groundwork). */
var NextSuppliers = (function (root) {
  'use strict';
  var api = {};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
