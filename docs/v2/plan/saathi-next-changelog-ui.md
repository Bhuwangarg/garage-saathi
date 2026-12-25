# Change log (UI and contract)

Reads `saathi-next-changelog-ux.md`. Chrome 109 floor; Kit components only; no new CSS beyond one file of `cl-` rules.

## 1. Server: the `changelog` table and `GET /changelog`

A table of its own, not a store in `records`: `/pull` reads only `records`, so no phone downloads the log, and no
phone's IndexedDB needs a new object store (a schema bump on every device in the fleet for an owner-only page).
The sheet asks the server when it opens; the log needs a signal, like "Who changed what" questions usually do.

```
changelog(id TEXT PRIMARY KEY, at BIGINT, store TEXT, recid TEXT, action TEXT, byid TEXT, byname TEXT, role TEXT,
          about TEXT, fields TEXT)
indexes: changelog(at), changelog(store, recid)
```

The server makes the table itself at its first start, after its own commit and one statement at a time: nothing about
the log may stop a start (two containers can start at once and collide here).

Written by `sync_server.py push()`, on the same connection and in the same commit as the records. Each record that
passes every rule and wins the timestamp comparison adds its line to a list, and the list is written once, just before
the commit, many lines in one statement (a phone back from a dead spot sends 400 records). Only when the push has an
`actor` (a signed-in person) and the store is not in `CHANGELOG_SKIP` (`usage` and everything in `SERVER_INGEST_ONLY`).
On Postgres it stands behind a savepoint: if the log cannot be written, the save stands and the server prints it. A
line that cannot be made (a record of a shape nobody thought of) is printed and left out, and the save stands too.
On Postgres the table has row level security on with no policy, so that the database's own web address (Supabase's
REST API, open to whoever holds the project's public key) reads nothing of it. The server owns the table and is not
held by it.
One row per accepted change, id `cl-<16 hex digits>`:

```
{ id, at (server ms), store, recId, action: "add" | "edit" | "delete" | "restore",
  by (login id), byName (the name then), byRole,
  about: { what the line is about, see below },
  fields: { <key>: [was, now], ... } }
```

`about` is kept with every line, because an edit names only the fields that moved and the record may be gone when the log
is read:

| Store | Keys, in the order the page shows them |
|---|---|
| `fuel`, `def`, `breakdowns` | `busId`, `at` |
| `trips` | `busId`, `startedAt` |
| `jobcards`, `driverreports` | `busId`, `problem` |
| `gatechecks` | `busId`, `date` |
| `claims` | `busId` |
| `components` | `label`, `kind`, `busId` |
| `incidents` | `driverId`, `busId`, `at` |
| `crewnotes` | `crewId` |
| `attendance` | `userId`, `at` |
| `dutylog` | `crewName`, `regNo` |
| `nightlist` | `date` |
| `triplog` | `busId`, `day` |
| `ledger` | `partId` |
| `purchases` | `billNo`, `supplier`, `at` |
| `gatepasses` | `no`, `unitName` |
| `audits` | `at` |
| every other store | `name`, `regNo` |

- `fields` compares top-level keys of the old and new record. Skipped keys: `updatedAt`, `rev`, `id`, and any key
  that starts with `_` (`_deleted` decides the action and is not listed in fields).
- A value is clipped: a string starting `data:` (a photo) becomes `"(photo)"`; a string over 200 characters becomes
  its first 200 + "…"; an object becomes `"(changed)"`.
- A list is `[what went, what came]`: the entries only one side has. An entry keeps only what tells it apart (`userId`,
  `partId`, `partName`, `name`, `title`, `label`, `type`, `cat`, `mode`, `qty`, `amount`, `cost`, `status`, `busId`,
  `from`, `to`). At most six on each side, then, as a number, how many more there were. The same entries in another
  order: `["(changed)", "(changed)"]`.
- Four objects are opened, and each part that moved stands under its own path: a bus's and a person's `docs`
  (`docs/license/expiry`), a gate check's `items` (`items/ac/ok`), a night's `buses` (`buses/<bus id>/running`). In the
  last two a part that was not there before is the filling in of a list, not a change.
- An `edit` whose `fields` come out empty (only stamps moved) writes no row.
- `add` keeps the new record's fields as `[null, now]`, at most 30. `delete` keeps what the record held as
  `[was, null]`, `restore` what it holds again as `[null, now]`, each up to 30 beside the fields that moved.
- A picture deleted for good (`/upload/delete`, 25 Dec) writes a line of the store `uploads`, whose `recId` is its file's
  name: a picture is no record, and it cannot be had back.
- A login made, renamed or deleted, or given a new PIN, writes a line of the store `users` from the request that did it
  (`/auth/users`, `/auth/users/rename`, `/auth/users/delete`, `/auth/setpin`, `/auth/roster`). A new PIN is
  `{ "pin": [null, "(changed)"] }`, never the PIN.
- No endpoint writes to it, and none deletes from it except the retention sweep.

`GET /changelog` (signed in, **owner only**, else 403). Query: `store`, `id` (with store), `by`, `before` and `last` (the
time and the id of the last row shown, for the next page: one save can carry many records, and they share a
millisecond), `limit` (default 200, max 500). Answers `{ rows: [...newest first], more: bool, since }`, `Cache-Control:
no-store`. `since` is when the oldest change still kept was made, null while there is none. `store` may name several
stores with commas between; `not` leaves the named ones out.

- `fuel` and `def` have no time limit (`CHANGELOG_FOREVER`). Every other row older than `CHANGELOG_DAYS` (env, default
  365) is not returned and is swept on read, at most 5,000 at a time.
- An `add` of `attendance`, `dutylog`, `nightlist`, `gatechecks`, `ledger` or `triplog` writes no row
  (`CHANGELOG_NO_ADD`): the record says who and when. A gate check writes none while its stored status is still empty or
  "open": its driver is filling it in. An `add` of `users` writes none either: the login's own line stands there from
  `/auth/users`.
- A deletion of something the server never held writes no row (a phone can make a record and remove it again before it
  has a signal).
- A row names at most 200 fields, each name cut at 80 characters. No key called `pin`, `salt`, `pin_hash` or `token` is
  ever written, whatever record it stands in.
- The fields only the server writes (`_SERVER_ONLY`: `prevAssignees`, `wholeAt`) are skipped with the stamps.

## 2. App: who opens it

The owner, by a right no other role has: `viewAdoption` ("Who opened what"). No right of its own: a second one
with the same holder would only be one more thing to keep in step with the server, which answers nobody but the owner.

## 3. Sheet `changes` (next/sheets/changelog.js, global NextChangelog)

`App.defineSheet('changes', spec)`, detent large. Args: `{ store?, recId?, by? }`.

- Title: "Change log" (hi "बदलाव का रिकॉर्ड"). With a record: "Changes to this fill" style title from the store's
  name: "Changes to this record".
- Top: chips (`K.chips`) for kind when no record is given (6.1).
  Then a person row "Person: Everyone", chevron. Its list: the people in the lines shown first, then everybody else
  with a login, by name, with a box to search in when there are more than eight. It is a step inside the same sheet
  (`NextStep`, with its Back row): opened from Me the log is the second sheet already, and a third would take its place.
- List: one `K.group` per day (head "16 Dec"), rows newest first.
  - Row title: "{who} changed {kind} {label}" / "added" / "deleted" / "restored". Kind and label: 6.1.
  - Row sub: up to 3 "Field: was → now" pairs, joined by " · "; more as "+2 more". Words of fields and values: 6.2.
  - Right: time "14:38".
  - A line is a sentence: its title and its fields wrap, and nothing of them is cut at the end of a line.
  - Tapping a row opens it expanded in place: every changed field, one line each.
- Empty: K.empty "No changes yet" / with a filter: "No changes match".
- Shows 200 rows, then "Show older changes" (6.3).

## 4. Entry points

- The sheet fetches `/changelog` with the session's token on open and on a filter change; offline or a failed
  call says which of the two it was, with a row to try again.
- Me (profile.js), owner: row "Change log", icon clock grey, under "Who opened what". control `profile-changelog`.
- Fill sheet (fleet.js `fillSpec`), owner: slot `fillActions` row "Show changes", order 20, control `fuel-changes`,
  opens `changes` with `{ store: kind, recId: id }`.

## 5. Words

All strings in `W.register` with en + hi. Sheet label `adPl_changes` for "Who opened what".

## 6. Brought up to the version of 22 December

The sheet of 16 December stands. What is added to it:

### 6.1 Names of things
Every store a person writes has a word, then what the line is about (`about`, section 1): its keys in order, joined by
" · ". "Asha changed a breakdown MP09 AB 1234 · 3 Dec", "Ravi deleted a diesel fill MP44 ZF 2198 · 14 Dec".

- `busId`: the registration. `driverId`, `crewId`, `userId`, `partId`: the name. One this device cannot name is left out.
- `at`, `startedAt`, `date`, `day`: the day (with its year when it is another year).
- `kind` is left out when there is a `label`. A text is cut at 42 letters.
- Never the record's id. Nothing to say: the word alone.
- Who: the login's name now, else the name in the line, else "A login that is gone".

| Store | English | Hindi (draft) |
|---|---|---|
| `fuel`, `def` | a diesel fill, an AdBlue fill | डीज़ल फ़िल, AdBlue फ़िल |
| `buses`, `drivers` | bus, crew | बस, क्रू |
| `jobcards`, `parts` | a job card, a part | जॉब कार्ड, पुर्ज़ा |
| `breakdowns` | a breakdown | ब्रेकडाउन |
| `vendors` | supplier | सप्लायर |
| `purchases` | a supplier's bill | सप्लायर का बिल |
| `trips` | trip cash | ट्रिप का कैश |
| `gatechecks` | a gate check | गेट चेक |
| `driverreports` | a driver's report | ड्राइवर की रिपोर्ट |
| `gatepasses` | a gate pass | गेट पास |
| `components` | a fitted part | लगा हुआ पुर्ज़ा |
| `incidents` | an incident | घटना |
| `claims` | an insurance claim | बीमा क्लेम |
| `crewnotes` | a note about a person | व्यक्ति पर नोट |
| `attendance` | attendance | हाज़िरी |
| `dutylog` | a seat on the duty board | ड्यूटी बोर्ड की सीट |
| `nightlist` | the list of a night | एक रात की सूची |
| `ledger` | a stock entry | स्टॉक एंट्री |
| `audits` | a stock count | स्टॉक की गिनती |
| `routes` | a route | रूट |
| `meta` | the garage's settings | गैराज की सेटिंग |
| `users` | a login | लॉगिन |
| `uploads` | a stored photo or paper | रखी हुई फ़ोटो या काग़ज़ |
| `rbalias` | a name on redBus | redBus पर नाम |
| `triplog` | a trip entry | ट्रिप एंट्री |
| any other | something else | कुछ और |

In Hindi the thing stands behind the verb ("आशा ने बदला: ब्रेकडाउन MP09 AB 1234"), so that no verb has to agree with it.

Chips: All, Diesel, AdBlue, Buses, Crew, Job cards, Parts, Money (`purchases`, `vendors`, `trips`), Logins (`users`), Other
(all that no chip names). A chip with more than one store asks for them together, `store=a,b,c`; "Other" asks
`not=<every store a chip names>`. A stock entry is a log of its own and has no line, so Money does not name `ledger`.

### 6.2 Fields and values
- The fields people ask about first come first (litres, amount, km reading, PIN, status, quantity, date, bus...), the rest
  after them by the alphabet. A field with no word of its own: its key in plain letters ("vendorRef" reads "Vendor ref").
- A path: "Licence, valid until". The paper's, item's or bus's own word, then the field's.
- A time as a day and a time, only the day at midnight; an expiry or a birthday always as a day; "2026-12-31" as a day.
- Money in rupees, with the paise when there are any.
- A code (`status`, `priority`, `role`, `mode`...) in the app's word for it, else plain letters.
- An id by its name. One this device cannot name, a photo or an object: "added", "changed" or "removed".
- A list: "added Brake pads × 2, Oil filter × 1", "removed ...", or "x → y" when both; up to three by name, then "+2 more";
  entries with no name are counted ("2 photos", "3 items").
- Both sides reading the same (a time moved by a second): "changed".
- A new, deleted or restored record: one side only. What the title says already is left out, and so are who saved it and
  when, and an id with no name here.

### 6.3 Older changes
Under a full page: a button "Show older changes". It asks with `before` and `last` and adds the answer below; the list
stays where it is. While it runs it says so; when it fails a row to try again stands in its place and the list stays.

### 6.4 The start of the log
Under the last row, and in the empty state: "Changes are kept since {day}." with the server's `since`. With `since`
null: "The log starts with the next change." Diesel's rows say nothing more: they have no limit.

### 6.5 Taps
A line that opens, and the answer of the server, are drawn when no press is under way, so that nothing moves from under a
finger. The page is drawn within 250 ms on the slowest PC in the office with 200 lines.

## 7. Tests

- `test_changelog.py`: push add, edit (fields carry old and new), delete, restore; a replay writes nothing; a refused
  write writes nothing; a stamp-only edit writes nothing; a photo is clipped; `usage` is not logged; only the owner
  reads `/changelog` (403 for every other role, 401 signed out); filters by store+id and by person; `/pull` never
  carries it; what a line is about; lists; opened objects; a gate check while it is filled in; logins, and no PIN
  anywhere in the log; a log that cannot be written leaves the save standing; the sweep.
- `test_next_changelog.js`: row text for add / edit / delete / restore; filter by store and person; older pages; every
  store of `WRITE_ROLES` that is logged has a word and a name for what it is about (read out of `sync_server.py`), and no
  value reads as program text.
- `test_next_changelog_browser.js`: the page in Chrome 109's shape against the real server: opened from Me and from a
  fill, filters, a line opened, older changes, offline; and the time to draw 200 lines on a slowed PC.
