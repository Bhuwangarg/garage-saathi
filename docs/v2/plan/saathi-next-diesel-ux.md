# Diesel for the crew manager — UX (7 Dec)

Asked by the owner, about Mohan ji (crew manager): "show him diesel stats also give him option to edit data of
previous trips of diesel. odometer broken options and not part fill and full tank should get removed their kilometer
reading and a per trip diesel stat."

Reading taken (sent to the owner the same day; build went ahead on it):

1. **Diesel stats for the crew manager.** He gets a Diesel tab (Tonight, Diesel, People, Reviews). It is the same
   Fuel page the owner and supervisor already have in Fleet, so all three see the same numbers.
2. **Edit past fills.** The crew manager may correct a fill (litres, rupees, km reading, pump, place) like the owner
   and supervisor. Permission: `editFuelFill` gains `crewmanager`; the server lets a crew manager change fuel and
   AdBlue records (it refused any change by a non-manager before).
3. **Simpler fill form, for everyone.** No Full tank / Part fill choice. No "odometer broken" skip on the diesel
   form: the km reading is always asked and is required for diesel (AdBlue keeps it optional). A reading lower than
   the bus's last one is still refused.
4. **Per-trip diesel figure.** A trip is the run between two diesel fills of one bus: km = this reading minus the
   previous reading; litres = this fill's litres (plus the litres of any fill in between that has no reading, or
   that an older record marks as a part fill). km/l = km / litres, shown only inside Odo's plausible band; otherwise
   a dash and the reason.

## What the Fuel page shows (top to bottom)

- Log a fill (as today).
- This month: diesel litres, diesel rupees (only with the `money` capability, as everywhere), km/l over this month's
  trips (total km / total litres of the trips that have a figure).
- By bus: each bus with trips in the last 30 days, its last trip's km/l and its 30-day km/l, worst first. Buses whose
  readings do not give a figure are listed under "Readings to check", never ranked (Odo's rule 2).
- Recent fills: each row now also says the trip ("620 km · 4.2 km/l"). Tap opens the fill, which shows the trip and
  "Edit this fill" for whoever may edit.
- The bus sheet's Mileage tile uses the bus's 30-day trip km/l.

## Dropped

- Full/Part chips and their two footnotes. Old records keep their `full` field; it is only read to ride an old part
  fill's litres into the next trip.
- The odometer-broken skip on fuel forms. The job card's "Odometer not working" switch is untouched (not asked).

## Addendum, 7 Dec 2:32 PM: when a fill was logged

Owner: "Show when was the last fuel logged. Also show ... the fuel history logging details ... because sometimes he
puts 2 or 3 days data together in the log."

- The fill form gets **Date of fill** (today by default; not after today, not more than 31 days back). The record's
  `at` is that day (at the time of day it was typed, so fills typed for one day keep their order); a new
  `loggedAt` is when it was typed. Old records have no `loggedAt`: they were typed in when they happened.
- A fill dated back is checked against the readings either side of it: not lower than the last fill before that day,
  not higher than the first fill after it.
- Fuel page: a **Last fill logged** row at the top (bus, who, how long ago). **Fill history** replaces Recent fills,
  ordered by fill date, each row: date, litres, trip; a second line "Logged {when} by {who}", in amber with
  "{n} d after the fill" when it was typed in on a later day. "Show more" adds 20 at a time.
- The fill sheet shows **Filled on** and **Logged** (when, who, how late).

## Addendum, 7 Dec 3:52 PM: "No km reading"

Owner: "km reading optional tick option so that form gets submitted". The diesel form (new and edit) gets a
"No km reading" tick box under the figures. Ticked: the km field goes, the fill saves with no reading and is marked
`noKm: true`; its litres ride into the bus's next trip, as any fill with no reading does.

## Addendum, 11 Dec: the form would not save, and the last reading was not shown

Owner: in Mohan ji's login the km reading was filled and the form gave no way to save, and did not show the earlier
reading. Under the km field the form now says "Last reading {km} km, {day}" (the bus's own reading or its fills').
A reading lower than that is still refused, but a tick box appears, "The last reading ({km} km) is wrong. Save mine.",
and ticking it saves the fill (marked `odoBelowLast`). Litres, amount and km typed with commas, spaces or ₹ are read
as numbers. Same on the edit form.
