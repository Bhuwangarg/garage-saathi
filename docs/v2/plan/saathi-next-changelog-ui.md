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

`GET /changelog` (signed in, **owner only**, else 403). Query: `store`, `id` (with store), `by`, `before` and `last` (the
time and the id of the last row shown, for the next page: one save can carry many records, and they share a
millisecond), `limit` (default 200, max 500). Answers `{ rows: [...newest first], more: bool, since }`, `Cache-Control:
no-store`. `since` is when the oldest change still kept was made, null while there is none.

- `fuel` and `def` have no time limit (`CHANGELOG_FOREVER`). Every other row older than `CHANGELOG_DAYS` (env, default
  365) is not returned and is swept on read, at most 500 at a time.
- An `add` of `attendance`, `dutylog` or `nightlist` writes no row (`CHANGELOG_NO_ADD`): the record says who and when.
- The fields only the server writes (`_SERVER_ONLY`: `prevAssignees`, `wholeAt`) are skipped with the stamps.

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

## 6. Brought up to the version of 22 December

The sheet of 16 December stands. What is added to it:

### 6.1 Names of things
Every store a person writes has a word, in the row ("Asha changed a breakdown MP09 AB 1234"):

| Store | English | Hindi (draft) | Label after it |
|---|---|---|---|
| `breakdowns` | a breakdown | ब्रेकडाउन | the bus |
| `vendors` | supplier | सप्लायर | the name |
| `purchases` | a supplier's bill | सप्लायर का बिल | the bill number, else the supplier |
| `trips` | trip cash | ट्रिप का कैश | the bus |
| `gatechecks` | a gate check | गेट चेक | the bus |
| `driverreports` | a driver's report | ड्राइवर की रिपोर्ट | the bus |
| `gatepasses` | a gate pass | गेट पास | the pass number |
| `components` | a fitted part | लगा हुआ पुर्ज़ा | its name, else the bus |
| `incidents` | an incident | घटना | the person |
| `claims` | an insurance claim | बीमा क्लेम | the bus |
| `crewnotes` | a note about a person | व्यक्ति पर नोट | the person |
| `attendance` | attendance | हाज़िरी | the person |
| `dutylog` | a seat on the duty board | ड्यूटी बोर्ड की सीट | the bus |
| `nightlist` | tonight's list | आज रात की सूची | the bus |
| `ledger` | a stock entry | स्टॉक एंट्री | the part |
| `audits` | a stock count | स्टॉक की गिनती | none |
| `routes` | a route | रूट | its name |
| `meta` | the garage's settings | गैराज की सेटिंग | none |
| `users` | a login | लॉगिन | the name |
| `rbalias` | a name on redBus | redBus पर नाम | the name |
| `triplog` | a trip entry | ट्रिप एंट्री | the bus |

A label that is not in the change itself is looked up in the phone's own copy of the record. None found: the word alone.
Never the record's id.

The chips keep the first six kinds and gain "Money" (`purchases`, `vendors`, `trips`, `ledger`) and "Other" (all that no
chip names). A chip with more than one store asks the server for them together: `store=a,b,c`; "Other" asks
`not=<every store a chip names>`.

### 6.2 Values
- A field with no word of its own: its key in plain letters, first letter large ("partsUsed" reads "Parts used").
- A list: names when its items have one (`name`, `title`, `label`, or a `userId` the phone knows), up to three, then
  "+2 more"; else "3 items", and "none" for an empty one. An object: "changed". Never program text.
- A time (`…At`, `at`, `date`, `day`) as a day and a time; a day of another year says its year.
- Money in rupees as everywhere (`cost`, `amount`, `price`, `total`, `rate`, `labourCost`, `partsCost`, `allowance`).
- `status` in the words the app already has for it where it has them, else plain letters.

### 6.3 Older changes
Under a full page: a row "Show older changes". It asks with `before` and `last` and adds the answer below; the list
stays where it is. The foot "Showing the latest 200" goes.

### 6.4 The start of the log
Under the last row, and in the empty state: "Changes are kept since {day}." with the server's `since`. With `since`
null: "The log starts with the next change." Diesel's rows say nothing more: they have no limit.

## 7. Tests

- `test_changelog.py`: push add, edit (fields carry old and new), delete, restore; a replay writes nothing; a refused
  write writes nothing; a stamp-only edit writes nothing; a photo is clipped; `usage` is not logged; only the owner
  reads `/changelog` (403 for every other role, 401 signed out); filters by store+id and by person; `/pull` never
  carries it.
- `test_next_changelog.js`: row text for add / edit / delete; filter by store and person; field words; older pages; every
  store of `WRITE_ROLES` that is logged has a word (read out of `sync_server.py`), and no value reads as program text.
