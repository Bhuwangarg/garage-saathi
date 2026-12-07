# Leaflet 1.9.4 (vendored)

BSD-2-Clause, see LICENSE. Source: https://registry.npmjs.org/leaflet/-/leaflet-1.9.4.tgz
(tarball sha1 23fae724e282fa25745aff82ca4d394748db7d8d, the registry's own `dist.shasum`).

Copied unchanged from the tarball's `dist/`: `leaflet.js`, `leaflet.css`, `images/*`; plus the package `LICENSE`.
The `//# sourceMappingURL` line at the end of leaflet.js points at a map file that is not copied; devtools may
ask for it and get a 404, nothing else.

sha256 leaflet.js  db49d009c841f5ca34a888c96511ae936fd9f5533e90d8b2c4d57596f4e5641a
sha256 leaflet.css a7837102824184820dfa198d1ebcd109ff6d0ff9a2672a074b9a1b4d147d04c6

Loaded lazily by next/sheets/busmap.js, only when the busMap sheet opens. It is NOT in index.html and NOT in
next/sw.js SHELL: it is not kept offline (a map with no tiles is no use), so the sheet's own ring picture is
the offline picture. Upgrading: replace these files from a new tarball, update the hashes here and the hash in
test_next_s8.js.
