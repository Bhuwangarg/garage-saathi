# Diesel for the crew manager — UI (7 Dec)

Kit parts only; nothing new in kit.css. Chrome 109 floor as everywhere.

- Tab: `diesel`, word `fuel` ("Fuel"/"ईंधन"), icon `fuel`, crew manager tabs `tonight, diesel, people, reviews`.
  Renders the Fuel segment through `drawSolo('fuel', 'fuel')`, control `fleet-fuel` for `addFuel`.
- Fuel body order: Log a fill button; `k-tiles` with 2 or 3 `K.tile`s ("Diesel this month" litres, "Spent this month"
  rupees when `money`, "Fleet km/l"); `K.group` "By bus (30 days)" rows: title reg no, sub "Last trip {km/l}", right
  30-day km/l, tap opens the bus; worst first, 8 shown then "See all"; `K.group` "Readings to check" with the reason
  as sub; `K.group` "Recent fills" (10) with sub "{litres} L · {ago} · {km} km · {km/l}".
- Fill sheet: adds rows "Trip" ({km} km) and "km/l", dash with reason when there is no figure.
- Fill form: field label "Km reading" (no "optional") for diesel, kept "Odometer (optional)" for AdBlue; Save hint
  "Type the km reading." when blank. Full/Part chips and footnotes removed from the new-fill and edit forms.
- Empty: no trips yet -> the tiles show a dash; the By bus group is left out.
