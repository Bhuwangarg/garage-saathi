/* Saathi Next -- who was on a bus that day. Plain script, ES5; global NextWhoWas. Spec: docs/v2/plan/saathi-next-parity-ui.md section 10.
 * Not built yet: the page and the worker name the file already (the parity groundwork). */
var NextWhoWas = (function (root) {
  'use strict';
  var api = {};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
