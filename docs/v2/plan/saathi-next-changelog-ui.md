# Change log (UI and contract)

Reads `saathi-next-changelog-ux.md`. Chrome 109 floor; Kit components only; no new CSS beyond one file of `cl-` rules.

## 1. Server: the `changelog` table and `GET /changelog`

A table of its own, not a store in `records`: `/pull` reads only `records`, so no phone downloads the log, and no
phone's IndexedDB needs a new object store (a schema bump on every device in the fleet for an owner-only page).
The sheet asks the server when it opens; the log needs a signal, like "Who changed what" questions usually do.

```
changelog(id TEXT PRIMARY KEY, at BIGINT, store TEXT, recid TEXT, action TEXT, byid TEXT, role TEXT, fields TEXT)
indexes: changelog(at), changelog(store, recid)
```

Written in `sync_server.py push()`, on the same connection and in the same commit as the record, after the record
passes every rule and wins the timestamp comparison, right before `_upsert_record`; only when the push has an
`actor` (a signed-in person) and the store is not in `CHANGELOG_SKIP` (`usage` and everything in
`SERVER_INGEST_ONLY`). One row per accepted change, id `cl-<uuid hex>`:

```
{ id, at (server ms), store, recId, action: "add" | "edit" | "delete" | "restore",
  by (login id), byRole, fields: { <key>: [was, now], ... } }
```

- `fields` compares top-level keys of the old and new record. Skipped keys: `updatedAt`, `rev`, `id`, and any key
  that starts with `_` (`_deleted` decides the action and is not listed in fields).
- A value is clipped: a string starting `data:` (a photo) becomes `"(photo)"`; a string over 200 characters becomes
  its first 200 + "…"; a list or object is kept when its JSON is under 200 characters, else `"(changed)"`.
- An `edit` whose `fields` come out empty (only stamps moved) writes no row.
- `add` keeps the new record's fields as `[null, now]`, clipped the same way, at most 30 keys.
- No endpoint writes to it, and none deletes from it except the retention sweep.

`GET /changelog` (signed in, **owner only**, else 403). Query: `store`, `id` (with store), `by`, `before` (ms, for the
next page), `limit` (default 200, max 500). Answers `{ rows: [...newest first], more: bool }`, `Cache-Control:
no-store`. Rows older than `CHANGELOG_DAYS` (env, default 365) are not returned and are swept on read, at most 500
at a time.

## 2. App: capability `viewChangelog` (owner)

Owner only, in `next/caps.js` beside `viewAdoption`.

## 3. Sheet `changes` (next/sheets/changelog.js, global NextChangelog)

`App.defineSheet('changes', spec)`, detent large. Args: `{ store?, recId?, by? }`.

- Title: "Change log" (hi "बदलाव का रिकॉर्ड"). With a record: "Changes to this fill" style title from the store's
  name: "Changes to this record".
- Top: chips (`K.chips`) for kind when no record is given: All, Diesel, AdBlue, Buses, Crew, Job cards, Parts, Other.
  Then a person row "Person: Everyone" (picker of people who appear in the log), chevron.
- List: one `K.group` per day (head "16 Dec"), rows newest first.
  - Row title: "{who} changed {kind} {label}" / "added" / "deleted" / "restored". Label = bus reg for fuel/def/buses
    (looked up from `busId` or the record), crew name for drivers, else the record id cut to 12.
  - Row sub: up to 3 "Field: was → now" pairs, joined by " · "; more as "+2 more". Field names are the raw keys
    with a small word table for the common ones (litres, cost = Amount, odometer = Km reading, at = Date,
    busId = Bus, full = Full tank, noKm = No km reading, pump, place, status, qty, name).
  - Right: time "14:38".
  - Tapping a row opens it expanded in place: every changed field, one line each.
- Empty: K.empty "No changes yet" / with a filter: "No changes match".
- Shows at most 200 rows, then a foot "Showing the latest 200".
- Rupee values print with `u.rupees` when the key is `cost`/`amount`; dates (`at`, `loggedAt`) with dayShort.

## 4. Entry points

- The sheet fetches `/changelog` with the session's token on open and on a filter change; offline or a failed
  call shows K.empty "Can't load the change log" with the reason, and a Try again button.
- Me (profile.js), owner: row "Change log", icon clock grey, under "Who opened what". control `profile-changelog`.
- Fill sheet (fleet.js `fillSpec`), owner: slot `fillActions` row "Show changes", order 20, control `fuel-changes`,
  opens `changes` with `{ store: kind, recId: id }`.

## 5. Words

All strings in `W.register` with en + hi. Sheet label `adPl_changes` for "Who opened what".

## 6. Tests

- `test_changelog.py`: push add, edit (fields carry old and new), delete, restore; a replay writes nothing; a refused
  write writes nothing; a stamp-only edit writes nothing; a photo is clipped; `usage` is not logged; only the owner
  reads `/changelog` (403 for every other role, 401 signed out); filters by store+id and by person; `/pull` never
  carries it.
- `test_next_changelog.js`: row text for add / edit / delete; filter by store and person; field words; the 200 cap.
