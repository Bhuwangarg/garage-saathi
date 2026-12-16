# Diesel fill, the original app's way — UI (14 Dec)

UX: saathi-next-diesel-v1-ux.md. Only `entrySpec` in next/screens/fleet.js and the edit form in
next/sheets/busadmin.js change. Kit pieces only; no new CSS beyond the panel block below. Chrome 109 floor holds.

## Layout (sheet "Log a fill", large detent)

- `K.segmented` Diesel/AdBlue
- group: Bus row (picker)
- `.k-group.n4-fields`: Litres, Amount (₹), Odometer now (km) (hidden when the odometer tick is on)
- `#n4-panel.n4-fpanel`: a card with up to three rows, label left (muted), figure right (semibold, tabular);
  red rows use `var(--k-red)` (existing token); a fourth line "usual …" in the foot style. Single-line messages
  (first fill, odometer off) are one muted line.
- `fl-switch` tick: Odometer not working on this bus (diesel only)
- Pump / Where / Use my location (busadmin fillExtra, unchanged)
- `fl-switch` tick: Filled to full (needed for accurate km/l) (diesel only)
- `.k-group`: Date of fill
- Save (`fuel-save` control). Disabled with its reason while bus/litres/reading are missing. When the only problem is a
  lower (or higher-than-later) reading, the button is enabled and its hint reads the original's "tap Save again"
  line; the first tap arms it and toasts the same line; the second saves.

## Words (en / hi)

- Odometer now (km) / अभी का ओडोमीटर (किमी)
- Odometer not working on this bus / इस बस का ओडोमीटर काम नहीं कर रहा  (also the edit form's tick)
- Filled to full (needed for accurate km/l) / टंकी फुल भरी (सही km/l के लिए ज़रूरी)
- Last fill / पिछली बार डला · Run since that fill / उसके बाद की दूरी · This tank / इस टंकी पर · usual {0} km/l / आमतौर पर {0} km/l
- type the reading above / ऊपर रीडिंग लिखिए · type the litres above / ऊपर लीटर लिखिए
- Lower than the last fill. Check the reading. / पिछली बार से कम है। रीडिंग जाँचिए।
- First fill for this bus — km/l starts from the next one. / इस बस का पहला फ़िल: km/l अगली बार से बनेगा।
- Odometer marked not working — no run or km/l for this fill. / ओडोमीटर खराब बताया है — इस फ़िल की दूरी या km/l नहीं बनेगी।
- part fill — counted in the next full tank / आंशिक फ़िल — अगली फुल टंकी में गिनी जाएगी
- Reading is lower than last time — tap Save again to record it / रीडिंग पिछली बार से कम है — दर्ज करने के लिए फिर से सहेजें दबाइए
- Reading is higher than the {1} fill's ({0} km) — tap Save again to record it / रीडिंग {1} की फ़िल ({0} किमी) से ज़्यादा है — दर्ज करने के लिए फिर से सहेजें दबाइए
- Fill sheet row when `full === false`: Part fill / आंशिक फ़िल
