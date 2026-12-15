# Diesel fill, the original app's way — UX (14 Dec)

Asked by the owner: "make the diesel filling like it used to be in the earlier garage saathi logic they liked that
only. So make the process like that."

Reading taken: "the earlier Garage Saathi" is the original app (root `app.js`, `sheetAddFuel` / `saveFuel` /
`fuelOdoPanel`). Staff still open it from its installed icon (14 Dec photo), and v2's form was a copy of it. Saathi
Next's form drifted from it over 7-12 Dec (no full tank, refusals with tick boxes, amount required). This brings the
**process of logging a fill** back to the original; the Diesel page, trips, history and edit stay as they are.

## The form, top to bottom (the original order)

1. Diesel / AdBlue switch (Saathi Next's; the original had AdBlue as a second sheet).
2. **Bus.** Opened from a bus, it is already chosen.
3. **Litres** and **Amount (₹)**. Litres must be above 0. Amount may be left empty (saved as 0), as in the original.
4. **Odometer now (km)**, filled in with the bus's last reading when the bus is chosen, so the person only changes
   the digits that moved. A reading typed by hand is never overwritten by changing the bus.
5. **The live panel** (the original's `fuelOdoPanel`), redrawn on every key:
   - Last fill · its date · its pump — its reading · its litres
   - Run since that fill — the km, or "type the reading above", or in red "Lower than the last fill. Check the reading."
   - This tank — km/l (red when below 80% of usual), or "type the litres above"; a part fill says
     "part fill — counted in the next full tank"
   - usual {x} km/l, when the bus has trips with a figure
   - No earlier fill: "First fill for this bus — km/l starts from the next one."
   - Odometer ticked as not working: "Odometer marked not working — no run or km/l for this fill."
6. **Odometer not working on this bus** (tick). Ticked: no reading is asked, the fill saves without one and its
   litres ride into the next trip (record `noKm: true`, as the 7 Dec "No km reading" tick did). Pre-ticked on a bus
   already marked broken.
7. **Pump / filling station** (with the pumps used before), **Where (optional)**, **Use my location**.
8. **Filled to full (needed for accurate km/l)** tick, on by default. Unticked: the record has `full: false`, and its
   litres ride into the next full tank's trip (trips() already does this).
9. **Date of fill**, today by default (kept from 7 Dec; owner asked on a card whether to keep it).
10. **Save.**

## Saving (the original's rules)

- Needs: a bus, litres above 0, and a reading unless the odometer tick is on.
- **A reading lower than the last one** is not refused. The first Save says "Reading is lower than last time — tap
  Save again to record it"; the second Save records it (marked `odoBelowLast`, as before).
- A back-dated fill **above a later fill's reading**: the same, "tap Save again" (marked `odoAboveNext`).
- No tick boxes for either case any more.

## Unchanged

Diesel page, Last fill logged, Fill history, trips and km/l, fill sheet, edit form (it gains the Full tank tick and
the odometer tick's new name so a fill saved wrong can be corrected), server, permissions.
