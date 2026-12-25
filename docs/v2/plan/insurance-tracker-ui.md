# Insurance tracker: UI spec (stage 2)

**Stage 2 (UI) of `docs/v2/PIPELINE.md`. Slug: `insurance-tracker`.** Written 2026-12-14. Builds to
`insurance-tracker-ux.md` (7effd24), with its section "Answered on the owner's behalf (2026-12-14)" taken as signed off,
including the review amendment in §3 D: expired insurance goes to Safety (band 1) only for the first **60 days** after
the lapse; an older lapse is folded into the one counted "no current insurance recorded" row. Where that section and the
earlier text differ, the answered section is what this spec draws. The "Owner must decide" questions do not block it;
where one changes a screen, the place is named (section 12). v2 only (`/v2`).

It extends two existing specs and repeats neither: `insurance-claim-mail-ui.md` (the claim sheet, `v2/ui/claims.js`,
and Insurers) and `round9-change-and-refuse-ui.md` §1 (a bus's papers, the paper in force). Where this spec says "as the
claim sheet" or "as round 9", that spec's words, ids and rules hold unchanged.

The floor holds: Chrome 109 on Windows 7, no framework, no polyfill, no emoji in a rendered string, icons from
`v2/ui/icons.js` only (one is added, section 0), motion on `transform` and `opacity` only. Words are given in English and
Hindi; every Hindi line here is new and marked **[HI DRAFT]** for the owner, written into each id's `hi` with a
`// NEW (draft)` comment, as `claims.js` and `me.js` keep theirs.

Not covered, because the UX doc puts them out of scope or drops them: Fitness, PUC, Permit and Road tax in the register
or the walk; a sheet import; AI reading of a policy PDF; premium totals; a stage dropdown; editing or deleting a
follow-up; WhatsApp or SMS reminders; v1.

---

## 0. What is reused, and the little that is new

**Tokens** (`v2/ui/tokens.css`, the one token file). **Nothing is added to it.** Used here:

| Use | Token |
|---|---|
| Text, quiet text, surfaces, hairlines | `--ink`, `--ink-dim`, `--surface`, `--surface-raised`, `--line` |
| Primary buttons, focus rings | `--accent`, `--accent-ink` |
| Quiet buttons, links, "In hand" words | `--accent-text` |
| Status (never colour alone: always a mark and a word too) | `--ok` (insured, a step done), `--warn` (renew soon, no policy recorded, a quiet claim), `--bad` (expired, urgent, rejected) |
| Space | `--s1` 4, `--s2` 8, `--s3` 12, `--s4` 16, `--s5` 20, `--pad` (16 yard / 8 desk) |
| Type | `--t2` the walk's registration and the count figures (through `.stat .v`), `--t3` sheet titles, `--t4` the walk's "Bus N of M", `--t5` body and fields, `--t6` captions, section heads, reasons |
| Sizes | `--tap` (48 / 32), `--row-h` (56 / 32), `--thumb` (72 / 56), `--btn-max` 320, `--field-max` 480 |
| Line height | `--lh` (Latin 1.4, Hindi 1.7 via `:lang(hi)`) |

There are no radius or shadow tokens; as in the claim mail, only the component layer's two literals are used: `8px`
(controls, tiles) and `12px` (cards, sheets), by reusing the components.

**Components reused, unchanged** (`components.css`, `overlay.js`, `photos.js`, `picker.js`, `states.js`): the sheet
(`V2.openSheet`, one at a time; the round 7 centred dialog at a desk), `V2.confirmDialog`, the toast, `.btn` /
`.btn-primary` / `.btn-quiet` / `.btn-danger`, `.field`, `.select`, `textarea.field`, `label.num` with `.num-l`,
`.v2row` and `button.v2row` with `.lead` / `.txt` / `.t` / `.sub` / `.act`, `.v2row-why` with `.crit` / `.warn` on
Attention, `.card`, `.badge` (neutral) and `.badge-ok|warn|bad`, `.stat` with `.k` / `.v`, `figure()` (rupees and
counts, with its "Not complete" and stale notes), `photoCapture` and its "Sending" / "Not sent" / "On this phone only"
words, `emptyState`, `offlineState`, `errorState`, `skeleton`, `.v2form`, `.sr-only`.

**Classes reused from `v2/ui/claims.css`** (the claim mail's block; they carry no screen's name in their meaning):
`.pe-claim-h` (a section heading in a sheet), `.pe-claim-src` (a caption saying where something came from),
`.pe-claim-fact` and `.pe-claim-facts` (fact pairs, two to a line at a desk), `.pe-claim-why` (a reason or warning line
with its mark), `.pe-claim-state` with `data-mounted` (the one fade), `.pe-claim-warn|bad|ok|dim` (a mark's colour),
`.pe-claim-lines`. `claims.css` is therefore loaded wherever `insurance.css` is: both are linked once in `v2/index.html`
beside the other `ui/` sheets. `.pe-docnum` (people.css: a value with a quiet button beside it) is reused the same way.

**Icons:** existing `doc`, `bus`, `seat`, `warn`, `ok`, `bad`, `clock`, `alert`, `offline`, `search`, `add`, `edit`,
`camera`, `back`, `money`, `person`. **One new mark, `shield`** (the Policies screen and Attention's insurance rows), one
path on the 24 grid, inside 1..23, 1.75 stroke, as `test_ui_icons.js` requires (the set goes from 31 to 32 of its 34):

```
shield: 'M12 2.6 4.2 5.6v6c0 4.7 3.3 8.5 7.8 9.8 4.5-1.3 7.8-5.1 7.8-9.8v-6z M8.6 12l2.4 2.4 4.4-4.6'
```

Why a new mark and not `doc`: Attention already draws every paper row and every claim row with `doc`, and the owner's
rail would carry Policies and Claims side by side; two identical marks next to each other on the rail is exactly the
`tyre` / `battery` problem `icons.js` records. `doc` stays the claim's mark, so Claims keeps it.

**New CSS:** one new file, `v2/ui/insurance.css` (Policies, the walk, the policy and renew sheets, Claims), and one
short block appended to `v2/ui/claims.css` (the claim's "What has happened since"). Section 9 has both whole. They add no
colour and no size of their own. Both were run through `scripts/check-css-floor.sh`: "within the Chrome 109 floor", 0
violations (and a `color-mix()` line fed to it went red, so the check can fail).

**New capability:** `insurance: ['owner', 'supervisor']` in `v2/caps.js` PERMS beside `fleet`. Policies declares it;
Buses and Attention list it in their `gates` (the bus page's Insurance row and Attention's insurance rows use it).

**Two new screens** in `Caps.SCREENS` (section 1). The policy sheet and the renew sheet are a `ui/` file,
`v2/ui/policy.js` (`Policy.open(busId)`, `Policy.renew(busId)`, `Policy.attentionItems(read, now)`, `Policy.stateOf(bus,
records, now)`), on the reasoning `claims.js` gives for itself: a sheet reached from three screens (Policies, Attention
through Policies, and Buses) is not a screen.

**One rule, one place.** Every reader of "is this bus insured" (the register, the counts, the walk's list, the policy
sheet, the bus page's Insurance row, Attention) calls `Policy.stateOf`, which reads round 9's paper in force for type
Insurance (a removed paper skipped) and the matching policy record (same bus, same policy number by `policyKey`,
spaces out and upper case, as `claims.js`). It returns one of `offroad`, `none`, `expired`, `soon`, `insured`, plus
`days` (to or since expiry, whole local days), `inHand`, `detailsMissing` and `oldAppDates` (section 3.1).
`SOON_DAYS = 45`, `URGENT_DAYS = 15`, `SAFETY_DAYS = 60`: constants beside it, nowhere else.

---

## 1. The two new screens in the shell

| | Policies | Claims |
|---|---|---|
| `Caps.SCREENS` id | `policies` | `claims` |
| Module | `v2/screens/policies.js` | `v2/screens/claims.js` |
| `title` / `word` | "Policies" / `scPolicies` ([HI DRAFT] "पॉलिसियाँ") | "Claims" / `scClaims` ([HI DRAFT] "क्लेम") |
| `mark` | `shield` | `doc` |
| `declares` | `['insurance']` | `['logIncident']` |
| `gates` | `['addBus']` | `['sendClaim']` |
| `order` | directly after Buses (6); every later screen's `order` moves down by 2 (Store 8 ... Me 15) | directly after Policies (7) |
| `nav` | true | true |

- **Phone (yard density):** neither is in `NAV_SLOTS`, so for the owner and the supervisor both land in the More sheet,
  in rail order, as the UX doc places them. No other role holds either capability, so no other role sees either.
- **Desk:** the owner's rail carries both (every screen fits at a desk: 15 items at `--tap` 32 is 480 px of a 768 px
  screen). The supervisor's does not: `RAIL_OFF.supervisor` gains `'policies', 'claims'`, so they sit behind More with
  Money, People and Reviews, per the owner's 2026-11-09 decision recorded at `RAIL_OFF` ("five things in front of him").
  Attention is his daily door to both, as the UX doc says.
- **This changes a pinned number on purpose.** caps.js says "thirteen screens" (DECISIONS.md §15), and
  `test_v2_router.js`, `test_v2_shell.js` and the layout sweeps count them. Those assertions move to fifteen in the same
  commit as the entries, with this line as the reason. The UX doc names both as new screens in More; the claim mail
  could stay a sheet because it is about one incident, and a list of every bus or every claim is not.

---

## 2. Policies (the register)

Module `v2/screens/policies.js`. Who: `insurance`. Reads, from the device: `buses`, the policy records, `meta` (the
garage row's `insurers` and `policyInsurer`), `users` (names for "In hand" and "Entered by"). No server call to draw.

### 2.1 Structure, phone (360 px), top to bottom

Inside `.po`:

1. **The freshness line**, as Buses' `.bs-fresh` (reused class): "{n} buses" (`poCountBuses`, `{one, other}`, [HI
   DRAFT] "{n} बसें") with the list's age, and offline the `offline` mark and "Offline. As of {time}." (Buses'
   `bsOffHead`). One age for the whole list, never one per row (the Buses rule).
2. **The counts** (`.po-counts`): five `button.po-count`, each a `.stat` inside (`.k` the word, `.v` the figure,
   `--t2`), in this order, each with its own tone class on the tile's left edge and the word beside the figure saying
   the same thing:

   | Tile | Word (`.k`) | Tone class | Counts |
   |---|---|---|---|
   | 1 | "Expired" (`poCExpired`, [HI DRAFT] "खत्म हो चुकी") | `bad` | `expired`, all of them (the 60-day split is Attention's, not the register's) |
   | 2 | "No policy recorded" (`poCNone`, [HI DRAFT] "कोई पॉलिसी दर्ज नहीं") | `warn` | `none` |
   | 3 | "Renew soon" (`poCSoon`, [HI DRAFT] "जल्दी रिन्यू करें") | `warn` | `soon` (0 to 45 days) |
   | 4 | "Insured" (`poCInsured`, [HI DRAFT] "बीमा है") | `ok` | `insured` |
   | 5 | "Not on the road" (`poCOff`, [HI DRAFT] "सड़क पर नहीं") | `dim` | `offroad` |

   Two to a line at 360 px (the grid's `calc(var(--tap) * 3)` minimum), five across at a desk. A tile whose count is 0
   is still drawn, with "0": the owner's question is answered by the zeros as much as by the rest. **Press:** moves the
   focus to that section's heading in the list below (`tabindex="-1"`, `.po-sec:focus` ring), which scrolls it into
   view; no smooth scroll. A tile with 0 is `aria-disabled="true"` (there is no section to go to) and keeps its press
   feedback off. On 2026-12-14 the tiles read 30, 243, 0, 0, 0.
3. **"Fill in policies"** (`poFill`, [HI DRAFT] "पॉलिसियाँ भरें"), `.btn .btn-primary`, full width on a phone, with
   the count: "Fill in policies ({n} buses)" (`poFillN`, `{one, other}`, [HI DRAFT] "पॉलिसियाँ भरें ({n} बसें)"),
   n = `expired` + `none`. Drawn only when n > 0. Under it, `.pe-claim-src`: "One bus after another. Stop whenever you
   like; it starts again at the first bus still without a policy." (`poFillHint`, [HI DRAFT] "एक के बाद एक बस। जब चाहें
   रुकिए; अगली बार यह उस पहली बस से शुरू होगा जिसकी पॉलिसी अभी नहीं है।"). Press: the walk (section 3).
4. **The search bar** (`.po-bar`): Buses' search field (`.field.bs-find` with its `input type="search"`), label and
   placeholder "Search registration" (`poSearch`, [HI DRAFT] "रजिस्ट्रेशन खोजें"). Matching is Buses' (case and spaces
   ignored, any part of the registration). A typed letter redraws the results box only, never the bar (Buses'
   `data-bs-results` pattern), so the cursor stays. No tabs, no filter, no sort: the list's order is the filter.
5. **The list**, in sections, each a `h2.po-sec` heading with its count and the rows under it, in this order:
   1. "Expired ({n})" (`poSecExpired`, [HI DRAFT] "खत्म हो चुकी ({n})"): longest expired first.
   2. "No policy recorded ({n})" (`poSecNone`, [HI DRAFT] "कोई पॉलिसी दर्ज नहीं ({n})"): by registration.
   3. "Renew soon ({n})" (`poSecSoon`, [HI DRAFT] "जल्दी रिन्यू करें ({n})"): nearest expiry first.
   4. "Insured ({n})" (`poSecInsured`, [HI DRAFT] "बीमा है ({n})"): nearest expiry first.
   5. "Not on the road ({n})" (`poSecOff`, [HI DRAFT] "सड़क पर नहीं ({n})"): by registration.

   An empty section draws no heading. Ties break by registration.

### 2.2 A row

`button.v2row.po-row`, `data-po-bus="<busId>"`. Press: `Policy.open(busId)` (section 4) over the register.

| Part | Content |
|---|---|
| `.lead` | the `shield` mark, 20 (16 at a desk), coloured by state: `.bad` expired or 0-15 days, `.warn` none or 16-45 days, `.ok` insured, `.dim` not on the road |
| `.t` | the registration |
| `.sub` | the state sentence (below), then " · " and each of these that applies, in this order: the insurer's name (or "Insurer not known", `poNoInsurer`, [HI DRAFT] "बीमा कंपनी पता नहीं"); "In hand: {name}, since {date}" in `.po-hand` (`poInHand`, [HI DRAFT] "काम चालू: {name}, {date} से"); "Details missing" (`poDetailsMissing`, [HI DRAFT] "जानकारी अधूरी"); "Dates changed in the old app: check" (`poOldApp`, [HI DRAFT] "पुराने ऐप में तारीख़ बदली: जाँचिए"); "Document still uploading" (`poDocSending`, [HI DRAFT] "कागज़ अभी अपलोड हो रहा है") |
| `.act` | a badge: expired `.badge-bad` "Expired" (`poBExpired`, [HI DRAFT] "खत्म"); 0-15 days `.badge-bad` "{n} days" (`poBDays`, `{one, other}`, [HI DRAFT] "{n} दिन"); 16-45 `.badge-warn` "{n} days"; insured `.badge-ok` "Insured" (`poBInsured`, [HI DRAFT] "बीमा है"); none `.badge-warn` "None" (`poBNone`, [HI DRAFT] "नहीं"); not on the road `.badge` (neutral) "Off road" (`poBOff`, [HI DRAFT] "सड़क से बाहर") |

**The state sentence** (`.sub`, first part):

| State | Words |
|---|---|
| expired | "Expired {date}, {n} days ago" (`poSubExpired`, [HI DRAFT] "{date} को खत्म, {n} दिन पहले") |
| none | "No policy recorded" (`poSubNone`, [HI DRAFT] "कोई पॉलिसी दर्ज नहीं") |
| soon | "Runs out {date}, in {n} days" (`poSubSoon`, [HI DRAFT] "{date} को खत्म, {n} दिन में"); 0 days: "Runs out today" (`poSubToday`, [HI DRAFT] "आज खत्म") |
| insured | "Insured to {date}" (`poSubInsured`, [HI DRAFT] "{date} तक बीमा") |
| offroad | "Not on the road: {reason}" (`poSubOff`, [HI DRAFT] "सड़क पर नहीं: {reason}") |

**"Details missing"** means the policy in force lacks any of: an insurer link, a document, a premium. IDV and cover type
may be left "not known" without the flag (most office records will never carry an IDV). A paper with no policy record
behind it (the 30 papers today, or a renewal typed in v1) is always "Details missing". It is never counted as
uninsured (UX §6).

### 2.3 Desk (1024 px and up)

Density `desk`: rows are one line at `--row-h` 32. The row's `.txt` becomes a two-column grid (`.po-row .txt` at desk,
section 9): the registration in a fixed first column (`calc(var(--tap) * 4)`, 128 px) and the `.sub` in the second, cut
with an ellipsis when it overflows (the full sentence is the row's `title` attribute and is read in full by the sheet).
The counts sit five across; "Fill in policies" is as wide as its words up to `--btn-max`, beside the search field in
`.po-bar` (search capped at `--field-max`). The screen's column is not capped (`--read-w` is for reading screens; this is
a list). The policy sheet opens as the round 7 centred dialog over the list.

### 2.4 Too much, one, none

- **Cap:** 200 rows drawn across all sections, in section order, then the round 9 pattern: the remainder line
  "{shown} shown. {more} more." (`poShown`, [HI DRAFT] "{shown} दिखाई गईं। {more} और।") and a `.btn` "Show {n} more"
  (`poMore`, [HI DRAFT] "{n} और दिखाएँ"), n = 200 or what is left. A press draws the next rows under the drawn ones
  (`Shell.into`), focus on the first new row. Search filters every bus before the cap. A section split by the cap keeps
  its heading once. 273 records today means one press shows them all.
- **Draw budget:** one string, one `insertAdjacentHTML`, as Attention. **Not measured here**: stage 3 measures the
  register's first draw at 273 buses (and at the fixture's fleet) on the desk budget Attention's 200-row cap was set
  against, and reports the figure in its commit. If it is over, the cap drops; the cap is the one knob.
- **One bus:** one section, one row; the counts still show all five tiles.
- **No buses on the device:** `emptyState("No buses yet", { icon: 'bus', hint: "Buses added on the Buses screen appear
  here." })` (`poEmpty`, [HI DRAFT] "अभी कोई बस नहीं"; `poEmptyHint`, [HI DRAFT] "बसें स्क्रीन पर जोड़ी गई बसें यहाँ
  दिखेंगी।"). No counts, no Fill button.
- **Search matched nothing:** `emptyState("Nothing matched {q}", { icon: 'search' })` (`poNoMatch`, [HI DRAFT] "{q} से
  कुछ नहीं मिला"). The counts stay (they are the fleet's, not the search's).
- **Every bus insured or off the road:** no Fill button; the counts say it; nothing else is added. That is the screen's
  target state and it needs no banner.

---

## 3. Fill in policies (the walk)

A view of the Policies screen, not a nav entry and not a sheet: route `policies` with `params: { walk: 1 }` (so
Attention's counted row and the Fill button reach it the same way, and Back returns to the register). It replaces the
register in the screen's body; the header keeps the screen's title "Policies" and gains a `.btn-quiet` "Stop for now"
(`poStop`, [HI DRAFT] "अभी रुकिए") at the top of `.po-walk-top`.

**The list it walks** is built once when the walk opens: every bus whose state is `expired` or `none`, leaving out
`offroad`; expired first, then none; **by registration inside each** (the order a person reads the Drive folders in).
M = that count, fixed for the walk. A skipped bus is put at the end of the list, once; at the end, the skipped buses can
be walked again (3.6).

**Before each bus is drawn** it is read again from the device (`DB.get('buses', id)` and its policy records); a bus that
has gained a current policy or an off-the-road mark since the walk began is passed over without being drawn, and the
line under the counter says "Passed over {reg}: {name} entered it at {time}." (`poPassed`, [HI DRAFT] "{reg} छोड़ी:
{name} ने {time} बजे भर दी।"). That line is replaced by the next event; it is not a list.

### 3.1 Structure, phone, top to bottom

1. `.po-walk-top`: `p.po-walk-n` "Bus {n} of {m}" (`poWalkN`, [HI DRAFT] "बस {n} / {m}") with `aria-live="polite"`,
   and "Stop for now". Under it, one `.pe-claim-src` line for the last thing that happened, also `aria-live="polite"`:
   "Saved {reg}." (`poSavedLine`, [HI DRAFT] "{reg} सेव हुई।"), "Skipped {reg}." (`poSkippedLine`, [HI DRAFT] "{reg}
   छोड़ी।"), "{reg} marked not on the road." (`poOffLine`, [HI DRAFT] "{reg} सड़क पर नहीं, दर्ज हुआ।"), or `poPassed`.
   When documents from earlier buses are still uploading, a second line: "{n} documents still uploading. You can go
   on." (`poDocsUp`, `{one, other}`, [HI DRAFT] "{n} कागज़ अभी अपलोड हो रहे हैं। आप आगे बढ़ सकते हैं।").
2. **The bus** (`.card.po-who`):
   - `p.po-reg` the registration, `--t2`.
   - Make and model, `.pe-claim-fact` (the claim sheet's `company` + `model`), or "Make not recorded" (`poNoMake`, [HI
     DRAFT] "मेक दर्ज नहीं") in `--ink-dim`.
   - **Who is on it**, from the one seat rule (`v2/seats.js`): the `seat` mark and "Seated: {names}" (`poSeated`, [HI
     DRAFT] "सीट पर: {names}"), drivers then conductor, comma-separated; or "Nobody seated" (`poNobody`, [HI DRAFT]
     "कोई सीट पर नहीं") in `--ink-dim`. This is how he tells a running bus from a duplicate record.
   - **Last policy**: "Last policy: {number}, ran to {date}" (`poLast`, [HI DRAFT] "पिछली पॉलिसी: {number}, {date} तक")
     with "(no number)" (`poNoNumber`, [HI DRAFT] "(नंबर नहीं)") for the 30 papers that have none; or "No policy ever
     recorded" (`poNever`, [HI DRAFT] "कभी कोई पॉलिसी दर्ज नहीं").
   - **The Drive folder**: when the bus has `docsFolderId`, an `a.btn.btn-quiet` "Open its Drive folder" (`poDrive`,
     [HI DRAFT] "इसका ड्राइव फ़ोल्डर खोलें"), `target="_blank" rel="noopener"`, to the folder (the value as it is when it
     is already a `https://` link, else `https://drive.google.com/drive/folders/{id}`). None: "No Drive folder linked."
     (`poNoDrive`, [HI DRAFT] "कोई ड्राइव फ़ोल्डर नहीं जुड़ा।") in `--ink-dim`.
3. **The policy** (`form.v2form`, `data-po-form="walk"`), the fields of section 3.2 in order.
4. **The actions** (`.po-acts`), in this order: "Save and next" (`poSaveNext`, [HI DRAFT] "सेव करें और अगली"),
   `.btn-primary`, the form's submit button; "Skip" (`poSkip`, [HI DRAFT] "छोड़िए"), `.btn`; "Not on the road"
   (`poOffBtn`, [HI DRAFT] "सड़क पर नहीं"), `.btn-quiet`. Under them, when Save and next cannot be pressed, its one
   reason (3.3).

**Desk (1024 px and up):** `.po-walk` becomes two columns: the bus card on the left third (sticky at the top, so the
registration stays in view while the form scrolls), the form and actions on the right two thirds, fields capped at
`--field-max`, the actions in one row as wide as their words. This is the job's real home (the office PC with the Drive
folder in another tab).

### 3.2 The policy fields (the walk, "Add the policy", Renew and "Correct a mistake" all use this one form)

In this order. Only the number and the expiry are required (the owner's answer 4).

1. **Insurer** (`poInsurer`, [HI DRAFT] "बीमा कंपनी"), a `.select`: first "Choose an insurer" (`pcInsurerPickPh`,
   the claim sheet's words), chosen and disabled as the claim sheet's prompt; then the garage's insurers by name; then
   "Not known yet" (`poInsNotKnown`, [HI DRAFT] "अभी पता नहीं"); then "A new insurer..." (`poInsNew`, [HI DRAFT] "नई बीमा
   कंपनी..."). Choosing "A new insurer..." puts a `label.num` "New insurer's name" (`poInsNewName`, [HI DRAFT] "नई बीमा
   कंपनी का नाम") with an `input.field` (placeholder `meInsNamePh`, "As it is written on the policy") under the select,
   focus in it. The name is checked as Insurers checks it (`meInsNeedName`, `meInsSame`); on Save the insurer is added to
   the garage's list **by name only**, and the `.pe-claim-src` under the field says "Its claim email address can be added
   later in Me -> Garage setup -> Insurers." (`poInsLater`, [HI DRAFT] "इसका क्लेम ईमेल पता बाद में मैं -> गैराज सेटिंग
   -> बीमा कंपनियाँ में जोड़ सकते हैं।").
   - **Offline**, the select is `disabled` with "Choosing the insurer needs a connection. Save without it and choose it
     later." (`poInsOffline`, [HI DRAFT] "बीमा कंपनी चुनने के लिए इंटरनेट चाहिए। इसके बिना सेव कीजिए, बाद में चुनिए।"):
     the insurer link is the garage row's `policyInsurer`, which is not written offline (the claim sheet's rule). The
     policy saves; it is "Details missing" until an insurer is chosen from its sheet.
2. **Policy number** (`poNumber`, [HI DRAFT] "पॉलिसी नंबर"), `input.field type="text"`, `autocomplete="off"`,
   `autocapitalize="characters"`, `spellcheck="false"`, at most 60 characters. If the same number (by `policyKey`) is
   the policy in force on another bus, a `.pe-claim-why` with the `warn` mark under it: "This number is also on {reg}.
   Save it if one policy covers both." (`poSameNumber`, [HI DRAFT] "यह नंबर {reg} पर भी है। अगर एक पॉलिसी दोनों बसों की है
   तो सेव कीजिए।"). Never a refusal (UX §6, fleet policies).
3. **Start and expiry**, side by side in `.po-two` (wrapping under each other below about 300 px of room, as the claim
   sheet's date and time): "Starts" (`poStart`, [HI DRAFT] "शुरू"), `input.field type="date"`; "Runs out"
   (`poExpiry`, [HI DRAFT] "खत्म होने की तारीख़"), `input.field type="date"`. Dates are kept as round 9 keeps a paper's
   (local midnight) and read back as the local day.
4. **Premium and IDV**, side by side in `.po-two`: "Premium (₹)" (`poPremium`, [HI DRAFT] "प्रीमियम (₹)") and "IDV (₹)"
   (`poIdv`, [HI DRAFT] "IDV (₹)"), each `input.field type="text" inputmode="numeric"`, whole rupees, commas and spaces
   ignored when read. Under IDV, `.po-was` when there is an earlier policy with one: "Last policy: ₹{n}. IDV falls every
   year: type this year's." (`poIdvWas`, [HI DRAFT] "पिछली पॉलिसी: ₹{n}। IDV हर साल घटता है: इस साल का लिखिए।"); and
   under Premium, likewise "Last policy: ₹{n}" (`poPremWas`, [HI DRAFT] "पिछली पॉलिसी: ₹{n}"). Neither is ever
   pre-filled.
5. **Cover** (`poCover`, [HI DRAFT] "कवर"), a `.select`: "Not known" (`poCoverNK`, [HI DRAFT] "पता नहीं"), chosen by
   default; "Comprehensive (own damage and third party)" (`poCoverComp`, [HI DRAFT] "कॉम्प्रिहेंसिव (अपना नुकसान और थर्ड
   पार्टी)"); "Third party only" (`poCoverTP`, [HI DRAFT] "सिर्फ़ थर्ड पार्टी").
6. **The document** (`poDoc`, [HI DRAFT] "पॉलिसी का कागज़"), a `.po-docbox`:
   - Nothing attached: a `label.btn` "Attach the policy (photo or PDF)" (`poDocAttach`, [HI DRAFT] "पॉलिसी लगाइए (फोटो
     या PDF)") over a `.sr-only` `input type="file" accept="image/*,application/pdf"` (no `capture`, so a desk gets the
     file dialog and a phone gets its own chooser); on a phone also `photoCapture(say('poDocPhoto'), 'poDocPhoto')`,
     "Take a photo of it" (`poDocPhoto`, [HI DRAFT] "इसकी फोटो लीजिए").
   - A photo is made small as a paper's (1,400 px, `V2.shrinkPhoto`) and sent at once (`Sync.uploadPhoto`, the paper
     sheet's path). A PDF is sent as it is, through the same upload (the server already takes `%PDF-`).
   - Attached: a photo as a `.photo-img` at `--thumb`; a PDF as the `doc` mark at `--thumb` size with its file name and
     size ("policy.pdf, 1.2 MB"); then the state words, reusing `photos.js`'s: "Sending" (`phSending`), nothing once it is
     sent, or "Not sent" (`phNotSent`) with a `.btn-quiet` "Try again" (`poDocRetry`, [HI DRAFT] "फिर कोशिश कीजिए");
     and a `.btn-quiet` "Remove" (`poDocRemove`, [HI DRAFT] "हटाइए") that only drops it from this form.
   - **Too large:** checked on the device before sending, against `DOC_MAX_MB = 4` (the Vercel limit, the smallest the
     server runs with): a `.pe-claim-why` with the `warn` mark, "Too large to send: {size} MB. The limit is 4 MB. Take a
     photo of the first page instead." (`poDocBig`, [HI DRAFT] "भेजने के लिए बहुत बड़ा: {size} MB। सीमा 4 MB है। इसकी
     जगह पहले पन्ने की फोटो लीजिए।"). The server's own refusal, if it comes, is shown the same way with its own limit.
   - **Offline:** the attach controls stay; a chosen file waits in v2's photo queue and is shown "On this phone only"
     (`phOnPhone`) until it goes. Never shown as attached until the upload has answered (UX §6).
   - **Never carried** to the next bus.

**Carried from the last bus (the walk only, owner's answer 5):** after a Save and next, the next bus's form opens with
the previous bus's insurer, cover, start and expiry already in their fields. Each of those four `label.num` gains, after
its word, `span.po-carried` " · from {reg}" (`poFrom`, [HI DRAFT] " · {reg} से"), and above the form one `.pe-claim-src`
line: "Insurer, cover and dates are from {reg}. Check them against this bus's policy." (`poCarriedHint`, [HI DRAFT]
"बीमा कंपनी, कवर और तारीख़ें {reg} से ली गई हैं। इस बस की पॉलिसी से मिलाइए।") with a `.btn-quiet` "Clear them"
(`poCarriedClear`, [HI DRAFT] "इन्हें हटाइए"). Changing a carried field removes its " · from" mark. A Skip or a Not on
the road does not change what is carried. Offline, the insurer is not carried (it is disabled).

### 3.3 Save and next: when it cannot be pressed

Drawn always, `aria-disabled="true"` with **one** reason under it in `.pe-claim-why` (`tabindex="-1"`; a press anyway
moves the focus to the reason), the first that applies:

| Order | When | Reason |
|---|---|---|
| 1 | Number empty | "Type the policy number." (`poNeedNumber`, [HI DRAFT] "पॉलिसी नंबर लिखिए।") |
| 2 | Expiry empty | "A policy needs the date it runs out." (`poNeedExpiry`, [HI DRAFT] "पॉलिसी के खत्म होने की तारीख़ डालिए।") (round 9's rule for every paper) |
| 3 | Start after expiry | "It cannot start after it runs out." (`poStartAfter`, [HI DRAFT] "यह खत्म होने के बाद शुरू नहीं हो सकती।") |
| 4 | "A new insurer..." chosen with no name, or a name already in the list | Insurers' own words (`meInsNeedName`, `meInsSame`) |
| 5 | Premium or IDV not a whole number | "Write the amount in whole rupees." (`poNeedRupees`, [HI DRAFT] "रकम पूरे रुपयों में लिखिए।") |

The field a reason is about gets `aria-invalid="true"`. These do **not** stop it, and are said under the expiry as a
`.pe-claim-why` with the `warn` mark instead: an expiry already past, "This policy has already run out. The bus will
still show as expired." (`poPast`, [HI DRAFT] "यह पॉलिसी पहले ही खत्म हो चुकी है। बस अब भी खत्म दिखेगी।"); a period
longer than 400 days or shorter than 28, "That is {n} days of cover. Check the dates." (`poOddLength`, [HI DRAFT] "यह
{n} दिन का कवर है। तारीख़ें जाँचिए।").

### 3.4 What the presses do

- **Save and next** (also Enter in any text or date field: it is the form's submit button). Writes, in one save, the
  policy record and the bus's Insurance paper (number, expiry, the document's link as the paper's `photo`), as round 9's
  write (the bus read again, the one paper changed, everything else written back as read); with an insurer chosen and
  online, the garage row's `policyInsurer` link for that number (read again, only that key changed, written back whole);
  who and when. Pressed: `scale(0.97)`; the button reads "Saving" (`peSaving`'s words, a `po` copy: `poSaving`, [HI
  DRAFT] "सेव हो रहा है") and is `aria-disabled` until the device's write returns (a local write: well under a second;
  the network is never waited for). Then the next bus is drawn at once, the status line says "Saved {reg}.", and the
  focus goes to **the policy number** when an insurer was carried, else to the insurer select. A failed device write:
  toast `bad` "Not saved. Try again." (`poNotSaved`, [HI DRAFT] "सेव नहीं हुआ। फिर कोशिश कीजिए।"), the same bus
  stays, nothing typed is lost.
- **Skip.** Nothing is written. The bus goes to the end of the walk's list (once), the next is drawn, "Skipped {reg}."
  Focus as above.
- **Not on the road.** Opens, in place under the actions (not a dialog: the UX doc's "no confirmation dialogs"), a
  `.po-off` panel (section 7.1). Its own button writes the mark and moves on.
- **Stop for now.** Back to the register (route back). When the current bus's form holds anything typed in the number,
  premium, IDV or a document, one `V2.confirmDialog`: "Leave {reg} without saving?" (`poLeaveAsk`, [HI DRAFT] "{reg} को
  बिना सेव किए छोड़ें?"), yes "Leave" (`poLeaveYes`, [HI DRAFT] "छोड़ दीजिए"), no "Stay" (`poLeaveNo`, [HI DRAFT]
  "रुकिए"). Carried fields alone do not ask. Nothing already saved is undone.
- **Documents still uploading** when he moves on keep uploading; a bus whose document upload fails after he has moved
  on gets a toast `bad`: "{reg}: the document did not send. Attach it again from its policy." (`poDocFailedLater`, [HI
  DRAFT] "{reg}: कागज़ नहीं गया। उसकी पॉलिसी से फिर लगाइए।"), and its policy says "Document not sent" (4.2).

### 3.5 Keyboard (the desk is where this job is done)

Tab order is the reading order: insurer, (new insurer's name), number, start, runs out, premium, IDV, cover, attach,
Save and next, Skip, Not on the road, then the bus card's Drive link. Enter submits from any field except the select
and the file control. The Drive link is last on purpose: it opens a new tab, and an accidental Enter on it in the middle
of typing would lose his place. No other shortcuts.

### 3.6 The end, and the empty walk

- **Reached the end** (no buses left): the form and the bus card are replaced by an `emptyState` with the `ok` mark:
  "Done for now" (`poWalkDone`, [HI DRAFT] "अभी के लिए हो गया"), hint "{saved} saved, {skipped} skipped, {off} marked
  not on the road." (`poWalkTally`, [HI DRAFT] "{saved} सेव हुईं, {skipped} छोड़ी गईं, {off} सड़क पर नहीं।"). Under it,
  when anything was skipped, `.btn` "Go through the {n} skipped again" (`poWalkAgain`, `{one, other}`, [HI DRAFT] "छोड़ी
  गई {n} बसें फिर से देखिए"), and always `.btn-primary` "Back to Policies" (`poBack`, [HI DRAFT] "पॉलिसियों पर वापस").
- **Nothing to walk when opened** (every bus insured, soon or off the road): the same empty state with "Every bus on the
  road has a policy recorded." (`poWalkNone`, [HI DRAFT] "सड़क पर चल रही हर बस की पॉलिसी दर्ज है।") and "Back to
  Policies".
- No summary between buses (the UX doc's "Must NOT").

---

## 4. One bus's policy (the sheet), and Renew

`v2/ui/policy.js`. `V2.openSheet`, `data-sheet="policy"`, `data-bus="<id>"`. Who: `insurance`; a login without it never
reaches it (no row press, the route param is ignored).

**Opened from:** a Policies row; the bus page's Insurance row (Buses card 3) for a holder of `insurance` (the other four
paper rows keep round 9's paper sheet, unchanged); Attention's insurance rows, through Policies (`to: 'policies',
params: { bus: <id>, sheet: 'renew' }`, which opens the register and then Renew; Renew's Close lands on the register).

**Title** (`.ov-title`, `--t3`): "Insurance: {reg}" (`poSheetTitle`, [HI DRAFT] "बीमा: {reg}").

**Loading:** none: drawn from the device in one string.

### 4.1 Structure, phone, top to bottom (one `.v2form`)

1. **The state line** (`.pe-claim-state`, with `data-mounted` so it fades in after a Renew or a mark, section 8): a
   badge (the row's badge, 2.2) and the row's state sentence.
2. **"Dates changed in the old app"** (only when the paper in force has the policy record's number but a different
   expiry, or the record exists for a paper whose expiry is newer than the record's): `.pe-claim-why` with the `warn`
   mark, "The old app shows this policy running to {paperDate}. The record here says {recordDate}. The old app's date is
   used." (`poOldAppWhy`, [HI DRAFT] "पुराना ऐप यह पॉलिसी {paperDate} तक दिखाता है। यहाँ के रिकॉर्ड में {recordDate}
   है। पुराने ऐप की तारीख़ मानी गई है।") and a `.btn` "Correct the dates" (`poOldAppFix`, [HI DRAFT] "तारीख़ें ठीक
   कीजिए"), which opens "Correct a mistake" (4.4) pre-set to the paper's date.
3. **In hand** (only when the state is `soon` or `expired`):
   - Not in hand: `label.num` "Note (optional)" (`poHandNote`, [HI DRAFT] "नोट (ज़रूरी नहीं)"), `input.field`, placeholder
     "e.g. agent asked for quotes" (`poHandNotePh`, [HI DRAFT] "जैसे एजेंट से कोटेशन माँगे"), at most 120 characters;
     then `.btn` "Mark in hand" (`poHandMark`, [HI DRAFT] "काम चालू दर्ज करें"). One press writes it, with whatever the
     note holds (the UX doc's "one press, with an optional note").
   - In hand: `.pe-claim-fact` in `.po-hand`: "In hand: {name}, since {date}." (`poInHandLine`, [HI DRAFT] "काम चालू:
     {name}, {date} से।") and the note under it as `.pe-claim-src`; a `.btn-quiet` "Clear" (`poHandClear`, [HI DRAFT]
     "हटाइए") beside it in `.pe-docnum`. Anyone holding `insurance` may clear it.
4. **The main act**, `.btn-primary`, full width on a phone: "Renew" (`poRenew`, [HI DRAFT] "रिन्यू करें") when there is a
   policy in force (any state but `none` and `offroad`); "Add the policy" (`poAdd`, [HI DRAFT] "पॉलिसी जोड़ें") when
   `none` (opens 3.2's form in a sheet, empty, nothing carried). Not drawn when `offroad`.
5. **The policy in force** (`.pe-claim-h` "Policy in force", `poInForce`, [HI DRAFT] "चालू पॉलिसी"), `.pe-claim-facts`
   pairs (the claim sheet's `factPair`, its missing-value words "Not recorded", `pcNotRecorded`): Insurer (`poInsurer`);
   Policy number (`poNumber`); Period, "{start} to {expiry}" (`poPeriod`, [HI DRAFT] "{start} से {expiry} तक", or only
   "to {expiry}" when no start, `poPeriodTo`, [HI DRAFT] "{expiry} तक"); Premium (`poPremium`, a rupee `figure()`); IDV
   (`poIdv`); Cover (`poCover`, its select word); Document (below); Entered by, "{name}, {date}" (`poEnteredBy`, [HI
   DRAFT] "दर्ज किया", value `poByOn`, "{name}, {date}", [HI DRAFT] "{name}, {date}").
   - **Document:** sent: `a.btn.btn-quiet` "Open the policy" (`poDocOpen`, [HI DRAFT] "पॉलिसी खोलिए"), `target="_blank"
     rel="noopener"`, with the `doc` mark; still uploading on this device: "Document still uploading" (`poDocSending`);
     failed: "Document not sent" (`poDocNotSent`, [HI DRAFT] "कागज़ नहीं गया") in `--bad` with a `label.btn` "Attach it
     again" (`poDocAgain`, [HI DRAFT] "फिर लगाइए") over the same file input; none: "No document" (`poDocNone`, [HI
     DRAFT] "कोई कागज़ नहीं") with the same attach button ("Attach the policy", `poDocAttach`). Attaching here writes the
     document onto the policy in force and its paper; no other field changes.
   - **Insurer not linked:** the Insurer pair is the 3.2 select in place (online), writing the link on choice as the
     claim sheet does, with `pcInsurerKept`'s words as its caption.
   - **Only a paper, no record** (a paper typed on the bus page or in v1): the pairs it lacks read "Not recorded", and
     one `.pe-claim-src`: "Only the number and date are known: this policy was entered as a paper, not here."
     (`poPaperOnly`, [HI DRAFT] "सिर्फ़ नंबर और तारीख़ पता है: यह पॉलिसी कागज़ के रूप में दर्ज हुई थी, यहाँ नहीं।").
   - **Details missing:** one `.pe-claim-why`, `warn` mark: "Missing: {list}." (`poMissing`, [HI DRAFT] "अधूरा:
     {list}।"), the list from "insurer", "document", "premium" (`poMissIns`, `poMissDoc`, `poMissPrem`; [HI DRAFT] "बीमा
     कंपनी", "कागज़", "प्रीमियम"), joined with ", ".
   - `.btn-quiet` "Correct a mistake" (`poCorrect`, [HI DRAFT] "गलती ठीक कीजिए"), with the `edit` mark (4.4).
6. **Earlier policies** (`.pe-claim-h` "Earlier policies", `poEarlier`, [HI DRAFT] "पिछली पॉलिसियाँ"), only when there
   are any: one plain `.v2row` per earlier Insurance paper on the bus (removed ones included, marked), newest expiry
   first: `.lead` `doc` in `--ink-dim`; `.t` "{number} · {insurer}" (or `poNoNumber`); `.sub` the period, and "Removed"
   (`poRemoved`, [HI DRAFT] "हटाई गई") when it was; `.act` a `.btn-quiet` "Open" (`poOpen`, [HI DRAFT] "खोलिए") when it
   has a document. Read only. More than 10: the first 10 and "Show {n} more" (`poMore`), 10 at a time.
7. **Not on the road** (7.1): `.btn-quiet` "Not on the road" (`poOffBtn`) at the end; when marked, the state line is the
   mark (7.2) and the button is "Back on the road" (`poBackOn`, [HI DRAFT] "फिर से सड़क पर").

**Not on it** (UX §4): claims, other papers, the insurer's claim address.

**Desk:** the round 7 dialog, `max-width: 40rem`; fact pairs two to a line; the main act as wide as its words.

### 4.2 Renew (a sheet that replaces the policy sheet)

`data-sheet="renew"`. Title "Renew: {reg}" (`poRenewTitle`, [HI DRAFT] "रिन्यू: {reg}"). The 3.2 form, filled:

| Field | Opens holding |
|---|---|
| Insurer | the old policy's insurer (its `policyInsurer` link), or the prompt when none |
| Number | empty, focus here when an insurer is filled, else on the insurer |
| Starts | the old expiry + 1 day |
| Runs out | the new start + 1 year - 1 day (so 15 Mar 2026 to 14 Mar 2027) |
| Premium | empty, "Last policy: ₹{n}" under it |
| IDV | empty, `poIdvWas` under it; **never** pre-filled (owner's answer 6) |
| Cover | the old policy's cover |
| Document | empty |

Above the form, `.pe-claim-src`: "Dates are worked out from the old policy. Check them against the new one."
(`poRenewHint`, [HI DRAFT] "तारीख़ें पुरानी पॉलिसी से निकाली गई हैं। नई पॉलिसी से मिलाइए।"). No " · from" marks.

- **The same number as the old policy:** a `.pe-claim-why`, `warn` mark, under the number: "This is the old policy's
  number. A renewal usually has a new one. Check it." (`poSameAsOld`, [HI DRAFT] "यह पुरानी पॉलिसी का नंबर है। रिन्यू
  पर आमतौर पर नया नंबर मिलता है। जाँचिए।"). Not a refusal (section 12, item 3).
- **Save** (`poRenewSave`, "Save the new policy", [HI DRAFT] "नई पॉलिसी सेव करें"), `.btn-primary` full width (as wide
  as its words at a desk), with 3.3's reasons and refusals. It writes a new policy record and a **new** Insurance paper
  under the new number; the old paper stays as it is (not removed); the in-hand mark is cleared. Pressed: "Saving",
  `aria-disabled`. Done: toast `ok` "Saved: {reg} insured to {date}" (`poRenewed`, [HI DRAFT] "सेव हुई: {reg} का बीमा
  {date} तक"), and the policy sheet re-opens on the bus with the new policy in force, its state line fading in. No
  second confirmation (UX §4).
- **"Back"** (`.btn-quiet`, `poBackToPolicy`, "Back to the policy", [HI DRAFT] "पॉलिसी पर वापस") re-opens the policy
  sheet without writing. Close from Attention's route lands on the register.
- **Taps from Attention:** the row (1) -> Renew is open with the number focused -> type the number and premium ->
  attach (2) -> Save (1): **4 plus typing**, the UX doc's figure.

### 4.3 Add the policy

The 3.2 form in a sheet, `data-sheet="addpolicy"`, title "Add the policy: {reg}" (`poAddTitle`, [HI DRAFT] "पॉलिसी
जोड़ें: {reg}"), every field empty, cover "Not known", nothing carried, Save (`poSave`, "Save", the app's सेव). Writes as
the walk's Save. Done: toast `ok` "Saved: {reg} insured to {date}" and the policy sheet re-opens.

### 4.4 Correct a mistake

The 3.2 form in a sheet, `data-sheet="correctpolicy"`, title "Correct the policy: {reg}" (`poCorrectTitle`, [HI DRAFT]
"पॉलिसी ठीक कीजिए: {reg}"), opening with every field of the policy in force as it is. Above it `.pe-claim-src`: "For a
typing mistake. A new policy is a renewal, not a correction." (`poCorrectHint`, [HI DRAFT] "टाइपिंग की गलती के लिए।
नई पॉलिसी रिन्यू होती है, सुधार नहीं।"). Save rewrites the same policy record and its paper: a changed number is
round 9's "changed number" (the paper's number changes, one paper, not two). Toast `ok` "Corrected" (`poCorrected`, [HI
DRAFT] "ठीक हो गया").

---

## 5. Attention: insurance rows and quiet claims

Module `v2/screens/attention.js`. Two new kinds, appended last to `KINDS` so the builders' `KINDS[n]` indexes hold:

```
{ key: 'insurance',  cap: 'insurance',   band: 4, mark: 'shield', tone: 'warn', stores: ['buses', <policy records>, 'meta', 'users'] }
{ key: 'quietClaim', cap: 'logIncident', band: 3, mark: 'doc',    tone: 'warn', stores: ['claims', 'incidents', 'buses', 'users'] }
```

Both drawn by the existing `drawRow` (`a.v2row.v2row-why`), built once per index, never per draw. Nothing else on
Attention changes: the 200 cap, the filters, the remainder line, Today's "What needs you".

**`busPaper` skips type Insurance** (types matched case-blind, as round 9). The other four papers keep the 30-day window
and every word they have. A login holding `fleet` but not `insurance` would lose the Insurance rows; today those are the
same two roles, so nobody does.

### 5.1 The insurance rows

`Policy.attentionItems(read, now)` gives them; a bus marked not on the road gives none. Title for every per-bus row:
the existing `join(reg, 'Insurance')` (the paper rows' shape, so the Papers tab reads as one list).

| Row | When | Band, tone | Reason (sub) | Figure | Basis |
|---|---|---|---|---|---|
| Soon | 45 to 16 days left | 4, `warn` | "Insurance runs out in {n} days." (`attInsSoon`, `{one, other}`, [HI DRAFT] "बीमा {n} दिन में खत्म होगा।") | `figureOf(n, 'attUnitD')` | days left (nearest first, band 4's rule) |
| Urgent | 15 to 0 days left | 4, `crit` | the same words; 0: "Insurance runs out today." (`attInsToday`, [HI DRAFT] "बीमा आज खत्म होगा।") | the same | the same |
| Expired | 1 to 60 days past, no newer policy | **1**, `crit` | "Insurance expired {n} days ago. No newer policy is recorded." (`attInsExpired`, `{one, other}`, [HI DRAFT] "बीमा {n} दिन पहले खत्म हुआ। कोई नई पॉलिसी दर्ज नहीं है।") | days past | days past (longest first, band 1's rule) |
| No current insurance (one row) | any bus on the road with no Insurance paper, or one more than 60 days past | 4, `warn` | see below | the count, `figureOf(n, 'attUnitBus')` ("{n} buses", new unit id, [HI DRAFT] "{n} बसें") | 0, so it heads band 4 |

- **In hand:** the reason gains " In hand: {name}, since {date}." (`attInsHand`, [HI DRAFT] " काम चालू: {name}, {date}
  से।"). The row, its band and its tone stay (UX §3 D).
- **The counted row.** Title "{n} buses have no current insurance recorded" (`attInsNoneT`, `{one, other}`, [HI DRAFT]
  "{n} बसों का कोई चालू बीमा दर्ज नहीं"). Reason: "{a} with none at all, {b} lapsed more than 60 days ago. Fill them
  in, or mark the ones not on the road." (`attInsNoneWhy`, [HI DRAFT] "{a} का कोई बीमा नहीं, {b} का 60 दिन से ज़्यादा
  पहले खत्म। भरिए, या जो बसें सड़क पर नहीं हैं उन्हें दर्ज कीजिए।"); a part that is 0 is left out ("243 with none at
  all." alone, `attInsNoneA`, [HI DRAFT] "{a} का कोई बीमा नहीं।"; "30 lapsed more than 60 days ago." alone, `attInsNoneB`,
  [HI DRAFT] "{b} का 60 दिन से ज़्यादा पहले खत्म।"). Its row id is fixed (`insurance/none`), so it is one row whatever the
  count. Absent at 0.
- **Press:** a per-bus row: `to: 'policies', params: { bus: <id>, sheet: 'renew' }` (4.2). The counted row: `to:
  'policies', params: { walk: 1 }` (section 3).
- **On 2026-12-14** this draws one row: "273 buses have no current insurance recorded" (243 none, 30 lapsed months ago),
  and no band 1 rows, which is the amendment's intent.

### 5.2 The quiet-claim rows

A row for every claim that is **open** (sent or told, not closed: section 6.5) where either nothing (no step, no
follow-up, no claim number) has been written for **14 days** or more, or a follow-up's "look again on" date is today or
past and nothing has been written since that date.

- **Title:** "Claim {claimNo}, {reg}: nothing for {n} days" (`attClaimQuiet`, [HI DRAFT] "क्लेम {claimNo}, {reg}: {n}
  दिन से कुछ नहीं"); with no claim number, "Claim on {reg}: nothing for {n} days" (`attClaimQuietNoNo`, [HI DRAFT] "{reg}
  का क्लेम: {n} दिन से कुछ नहीं"); with no bus, the driver's name in its place. Look-again rows: "Claim {claimNo},
  {reg}: look again today" (`attClaimLook`, [HI DRAFT] "क्लेम {claimNo}, {reg}: आज फिर देखिए"), and its no-number form
  (`attClaimLookNoNo`, [HI DRAFT] "{reg} का क्लेम: आज फिर देखिए").
- **Reason:** "{stage}. Last written {date} by {name}." (`attClaimQuietWhy`, [HI DRAFT] "{stage}। आख़िरी बार {date} को
  {name} ने लिखा।"); a look-again row adds the follow-up's own words, cut to 80 characters: " Note: {text}"
  (`attClaimLookNote`, [HI DRAFT] " नोट: {text}").
- **Figure:** days since last written, `attUnitD`. **Band 3**, tone `warn`, basis = days since last written (longest
  first, band 3's rule). A look-again row whose date is past by 7 days or more is still band 3; it is not escalated.
- **Press:** `to: 'claims', params: { claim: <incidentId> }`: Claims opens and then the claim sheet (`Claim.open`).
- **Leaves** when anything is written on the claim (a step, a follow-up, the claim number) or it is closed; it comes
  back after the next 14 days or the next "look again on" date.

---

## 6. The claim sheet: "What has happened since"

Module `v2/ui/claims.js`. Who: `logIncident`, as the sheet. The draft claim (claim mail UI §2) is unchanged except one
button (6.6). On a **sent** (§2.7) or **told** (§3.1) claim, the body keeps every part it has, in order, and gains one
region after the claim number (`data-pc-region="since"`), drawn in this order. Every write here is an ordinary record
write on the device (works offline, sent with the next sync, sends nothing to anyone), stamped with who and when, and
redraws only its own region.

### 6.1 The stage, on the state line

The existing state line keeps its badge ("Sent" / "Told another way") and gains, after it, a second badge for the
stage, worked out from what is filled in, never chosen (UX §3 E2): the furthest of

| Stage | When | Words | Badge |
|---|---|---|---|
| Told | sent or told, nothing below | (no second badge) | - |
| Claim number | claim number written | "Claim number in" (`pcStageNo`, [HI DRAFT] "क्लेम नंबर मिला") | `.badge` |
| Surveyed | a survey date on or before today | "Surveyed" (`pcStageSurveyed`, [HI DRAFT] "सर्वे हुआ") | `.badge` |
| Estimate sent | estimate amount written | "Estimate sent" (`pcStageEstimate`, [HI DRAFT] "एस्टीमेट भेजा") | `.badge` |
| Approved | approved amount written | "Approved" (`pcStageApproved`, [HI DRAFT] "मंज़ूर") | `.badge-ok` |
| Paid | paid written (either way) | "Paid" (`pcStagePaid`, [HI DRAFT] "भुगतान हुआ") | `.badge-ok` |

and, when closed, the closing replaces the stage: "Settled {date}" (`pcClosedSettled`, [HI DRAFT] "निपटा {date}",
`.badge-ok`), "Rejected {date}" (`pcClosedRejected`, [HI DRAFT] "नामंज़ूर {date}", `.badge-bad`), "Withdrawn {date}"
(`pcClosedWithdrawn`, [HI DRAFT] "वापस लिया {date}", `.badge`), "Not claimed" (`pcClosedNot`, [HI DRAFT] "क्लेम नहीं किया",
`.badge`). The same words are the stage in Claims (section 7) and in Attention's reason (5.2).

### 6.2 The steps

`.pe-claim-h` "What has happened since" (`pcSince`, [HI DRAFT] "तब से क्या हुआ"), then a `.card` with four
`div.v2row.pc-step` rows, in the order a motor claim usually goes (UX §3 E1, inferred):

| Part | Content |
|---|---|
| `.lead` | `ok` mark in `--ok` (`.lead.ok`) when the step has its facts; `clock` mark in `--ink-dim` (`.lead.dim`) when not |
| `.t` | the step's name |
| `.sub` | its facts in one line, or "Not yet" (`pcNotYet`, [HI DRAFT] "अभी नहीं") |
| `.act` | `.btn` "Write" (`pcStepWrite`, [HI DRAFT] "लिखिए") when empty, `.btn-quiet` "Change" (`pcChange`) when filled |

Pressing Write or Change opens **that step's fields in place, under its row** (`.pc-step-form`), never more than one at a
time (opening another closes the first without saving, its typing dropped); focus to its first field. Each has a
`.btn-primary` "Save" (`pcStepSave`, [HI DRAFT] "सेव करें") and a `.btn-quiet` "Cancel" (`pcStepCancel`, the chrome's
`cancel`). Save is `aria-disabled` with one reason in `.pe-err` until its required fields hold a value. Saved: the
fields close, the row's `.sub` is redrawn, the stage badge too, toast `ok` "Saved" (`pcStepSaved`, [HI DRAFT] "सेव हुआ").
A failed device write: toast `bad` `peSaveFailed`'s words (a `pc` copy), the fields stay open as typed.

1. **Surveyor** (`pcStepSurvey`, [HI DRAFT] "सर्वेयर"). Fields: "Surveyor's name" (`pcSurveyName`, [HI DRAFT] "सर्वेयर का
   नाम"), text, 80; "Phone" (`pcSurveyPhone`, [HI DRAFT] "फ़ोन"), `type="tel"`, 15; "Survey date" (`pcSurveyDate`, [HI
   DRAFT] "सर्वे की तारीख़"), date. Required: the name or the date. `.sub`: "{name}, {phone} · surveyed {date}"
   (`pcSurveyDone`, [HI DRAFT] "{name}, {phone} · सर्वे {date}") or "· survey planned {date}" for a date after today
   (`pcSurveyPlanned`, [HI DRAFT] "सर्वे तय {date}"). The phone, when given, is also an `a href="tel:"` in the open
   fields' caption on a phone.
2. **Estimate sent** (`pcStepEstimate`, [HI DRAFT] "एस्टीमेट भेजा"). Fields: "Amount we claimed (₹)" (`pcEstAmount`,
   [HI DRAFT] "हमने जितना क्लेम किया (₹)"), `inputmode="numeric"`, required; "Date" (`pcStepDate`, [HI DRAFT] "तारीख़"),
   date, today by default. `.sub`: "₹{amount} on {date}" (`pcAmountOn`, [HI DRAFT] "₹{amount}, {date}").
   - **"Our repair cost so far"**, under this row **always** (filled or not, open or not), a `.pe-claim-src` line:
     "Our repair cost so far: ₹{n}, from {k} job cards on {reg} since {date}." (`pcRepairSoFar`, `{one, other}` on k, [HI
     DRAFT] "अब तक हमारा मरम्मत खर्च: ₹{n}, {date} से {reg} के {k} जॉब कार्ड से।"); with none, "No job cards on {reg}
     since the accident." (`pcRepairNone`, [HI DRAFT] "दुर्घटना के बाद {reg} पर कोई जॉब कार्ड नहीं।"); with no bus on
     the claim, not drawn. The figure is the per-card cost Buses card 5 already adds up, over job cards on this bus
     opened on or after the accident's day, with card 5's "Not complete" note when a card could not be priced. It is a
     figure shown for comparison and is never copied into the amount (UX §6: "two currencies of truth").
3. **Approved** (`pcStepApproved`, [HI DRAFT] "मंज़ूर हुआ"). Fields: "Approved amount (₹)" (`pcApprAmount`, [HI DRAFT]
   "मंज़ूर रकम (₹)"), required; "Date" (`pcStepDate`); "Deductions (optional)" (`pcApprNote`, [HI DRAFT] "कटौती (ज़रूरी
   नहीं)"), text, 200, placeholder "e.g. depreciation ₹12,000, excess ₹1,000" (`pcApprNotePh`, [HI DRAFT] "जैसे
   डेप्रिसिएशन ₹12,000, एक्सेस ₹1,000"). `.sub`: `pcAmountOn`, then " · " and the note.
4. **Paid** (`pcStepPaid`, [HI DRAFT] "भुगतान"). Fields: a `fieldset.pc-pay` of two native radios, "Paid to us"
   (`pcPaidUs`, [HI DRAFT] "हमें मिला") and "Cashless: the insurer paid the garage" (`pcPaidCashless`, [HI DRAFT]
   "कैशलेस: बीमा कंपनी ने गैराज को दिया"), the first chosen by default; then for paid to us: "Amount received (₹)"
   (`pcPaidAmount`, [HI DRAFT] "मिली रकम (₹)"), required; "Date" (`pcStepDate`); "Payment reference (optional)"
   (`pcPaidRef`, [HI DRAFT] "भुगतान रेफ़रेंस (ज़रूरी नहीं)"), 60. For cashless: "Which garage" (`pcPaidGarage`, [HI
   DRAFT] "कौन सा गैराज"), text, 80, required; "Amount (optional)" (`pcPaidCashAmt`, [HI DRAFT] "रकम (ज़रूरी नहीं)");
   "Date". Switching the radio swaps the fields under it without losing what was typed in the other. `.sub`: "₹{amount}
   received {date} · ref {ref}" (`pcPaidLine`, [HI DRAFT] "₹{amount} मिले {date} · रेफ़ {ref}") or "Cashless to {garage},
   {date}" (`pcCashLine`, [HI DRAFT] "कैशलेस, {garage} को, {date}").

Under the card, when an approved amount and a received amount are both written and differ: `.pe-claim-why`, `warn`
mark, "Received ₹{diff} less than approved." (`pcShort`, [HI DRAFT] "मंज़ूर से ₹{diff} कम मिले।"). Information only.

### 6.3 Follow-ups

`.pe-claim-h` "Follow-ups" (`pcFollow`, [HI DRAFT] "फ़ॉलो-अप"). Then:

- `label.num` "What happened" (`pcFollowWhat`, [HI DRAFT] "क्या हुआ"), `textarea.field`, 2 rows, at most 500
  characters, placeholder "e.g. called the surveyor, he wants the FIR copy" (`pcFollowPh`, [HI DRAFT] "जैसे सर्वेयर को
  फ़ोन किया, उन्हें FIR की कॉपी चाहिए").
- `label.num` "Look again on (optional)" (`pcLookAgain`, [HI DRAFT] "फिर कब देखें (ज़रूरी नहीं)"), `input.field
  type="date"`, `min` today.
- `.btn` "Add the note" (`pcFollowAdd`, [HI DRAFT] "नोट जोड़िए"), `aria-disabled` while the box is empty. Pressed:
  "Saving"; done: the box and date clear, the new note appears at the top of the list, toast `ok` "Note added"
  (`pcFollowAdded`, [HI DRAFT] "नोट जुड़ा").
- The list, newest first: one plain `.v2row` per note, `.t.pc-note-t` the words as written (line breaks kept), `.sub`
  "{name}, {date} {time}" and, when set, " · look again {date}" (`pcLookOn`, [HI DRAFT] " · {date} को फिर देखें"). No
  edit, no delete (UX §5). More than 10: the first 10 and "Show {n} more" (`pcMore`, [HI DRAFT] "{n} और दिखाएँ").
- None yet: nothing but the box (no "no notes" line: the box is the invitation).

### 6.4 Close the claim

`.pe-claim-h` "Close the claim" (`pcCloseH`, [HI DRAFT] "क्लेम बंद कीजिए"), then `.pc-close`, three `.btn`:

- **"Settled"** (`pcSettle`, [HI DRAFT] "निपट गया"): `aria-disabled` with "Write what was paid first." (`pcSettleNeedPaid`,
  [HI DRAFT] "पहले भुगतान लिखिए।") until Paid is written. Pressed once it closes: the press is the confirmation (UX §3
  E4); no dialog.
- **"Rejected"** (`pcReject`, [HI DRAFT] "नामंज़ूर"): opens in place "Date" (`pcStepDate`, today) and "The insurer's
  reason" (`pcRejectWhy`, [HI DRAFT] "बीमा कंपनी का कारण"), textarea, 300, required; `.btn-danger` "Record as rejected"
  (`pcRejectSave`, [HI DRAFT] "नामंज़ूर दर्ज करें").
- **"Withdrawn"** (`pcWithdraw`, [HI DRAFT] "वापस लिया"): opens in place "Why" (`pcWithdrawWhy`, [HI DRAFT] "क्यों"),
  textarea, 300, required, placeholder "e.g. below the excess, not worth the no-claim bonus" (`pcWithdrawPh`, [HI DRAFT]
  "जैसे एक्सेस से कम, नो-क्लेम बोनस के लायक नहीं"); `.btn` "Record as withdrawn" (`pcWithdrawSave`, [HI DRAFT] "वापस लिया
  दर्ज करें").

Closed: toast `ok` "Claim closed" (`pcClosedToast`, [HI DRAFT] "क्लेम बंद हुआ"); the state line fades in with the closing
badge; the steps keep their rows with no Write/Change; follow-ups show the list but not the box; the close buttons are
replaced by "Closed by {name}, {date}." (`pcClosedBy`, [HI DRAFT] "{name} ने बंद किया, {date}।"), the reason when there
is one, and a `.btn-quiet` "Reopen this claim" (`pcReopen`, [HI DRAFT] "क्लेम फिर खोलिए"). Reopen: one press, writes who
and when, keeps the closing in the record's history, toast `ok` "Claim reopened" (`pcReopened`, [HI DRAFT] "क्लेम फिर
खुला").

### 6.5 Which claims are "open"

Open = sent or told, and not closed. A draft (not yet told) is the claim mail's Attention row, not this. "Not claimed"
(6.6) is closed.

### 6.6 Not claiming this one (on a draft)

In the draft's Send bar (claim mail UI §2.1 part 10), after "Told the insurer another way", a `.btn .btn-quiet`
"Not claiming this one" (`pcNotClaim`, [HI DRAFT] "इसका क्लेम नहीं करेंगे"), always pressable except while sending. It
replaces the claim sheet with a small sheet as "Told" does (claim mail UI §3.1), `data-sheet="notclaim"`:

- Title "Not claiming this one" (`pcNotClaim`).
- `.pe-label`: "The accident stays on record. Nothing goes to the insurer, and it leaves Attention." (`pcNotClaimWhy`,
  [HI DRAFT] "दुर्घटना रिकॉर्ड में रहेगी। बीमा कंपनी को कुछ नहीं जाएगा, और यह ध्यान दें से हट जाएगी।").
- "Why" (`pcWithdrawWhy`), textarea, 300, **required**, placeholder "e.g. a scratch, cheaper to repair ourselves"
  (`pcNotClaimPh`, [HI DRAFT] "जैसे खरोंच, खुद ठीक कराना सस्ता").
- `.btn-primary` "Record: not claiming" (`pcNotClaimSave`, [HI DRAFT] "दर्ज करें: क्लेम नहीं"), `aria-disabled` with
  "Write why." (`pcNeedWhy`, [HI DRAFT] "कारण लिखिए।") while empty. "Back to the claim" (`pcBackToClaim`).
- Saved: the claim sheet re-opens showing the `.badge` "Not claimed", "Not claimed: {why}. {name}, {date}."
  (`pcNotClaimLine`, [HI DRAFT] "क्लेम नहीं: {why}। {name}, {date}।") and "Reopen this claim", which takes it back to a
  draft (and the claim mail's Attention row returns if the window still runs). No Send on it. Toast `ok` "Recorded: not
  claiming" (`pcNotClaimed`, [HI DRAFT] "दर्ज हुआ: क्लेम नहीं").
- Who: `logIncident` (owner, supervisor), the UX default; "Owner must decide" 7 may narrow it to the owner, which is a
  capability on this one button and changes no layout.

---

## 7. Claims (the list), and Not on the road

### 7.0 Claims

Module `v2/screens/claims.js` (a screen; the claim sheet stays `v2/ui/claims.js`). Who: `logIncident`. Reads from the
device: `claims`, `incidents`, `buses`, `drivers` (names), `users`. Route param `claim: <incidentId>` opens that claim's
sheet over the list.

**Phone, top to bottom** (`.cs`):

1. The freshness line (`.bs-fresh`): "{n} open claims" (`csCountOpen`, `{one, other}`, [HI DRAFT] "{n} खुले क्लेम"), its
   age; offline as Policies.
2. **The three totals** (`.cs-totals`, three `.stat`, three across even at 360 px: the figures are short), across open
   claims: "Claimed" (`csClaimed`, [HI DRAFT] "क्लेम किया"), "Approved" (`csApproved`, [HI DRAFT] "मंज़ूर"), "Received"
   (`csReceived`, [HI DRAFT] "मिला"), each a rupee `figure()`. Under them one `.pe-claim-src` that says what the totals
   leave out, each part only when it applies: "{k} open claims have no amount yet." (`csNoAmount`, `{one, other}`, [HI
   DRAFT] "{k} खुले क्लेम में अभी कोई रकम नहीं।"); "Cashless ₹{n} went to garages and is not in Received." (`csCashless`,
   [HI DRAFT] "कैशलेस ₹{n} गैराज को गया, मिला में नहीं जोड़ा।"). A total is never drawn without its count beside it (the
   freshness line), as Buses card 5's rule.
3. **Open** (`h2.po-sec` "Open ({n})", `csOpen`, [HI DRAFT] "खुले ({n})"): quiet first, i.e. by days since anything was
   written, most first; ties by accident date, oldest first.
4. **Closed** (`h2.po-sec` "Closed ({n})", `csClosed`, [HI DRAFT] "बंद ({n})"): settled, rejected, withdrawn and not
   claimed together, newest closing first.

**A row:** `button.v2row.cs-row`, press `Claim.open(incidentId)`.

| Part | Content |
|---|---|
| `.lead` | `doc`, 20 (16 at a desk); `.warn` when quiet (5.2's rule holds for it), `.dim` when closed |
| `.t` | "{reg} · accident {date}" (`csRowT`, [HI DRAFT] "{reg} · दुर्घटना {date}"), then " · {claimNo}" when written; no bus: the driver's name |
| `.sub` | the stage (6.1's words; "Told" when no stage: `pcStateToldShort`), then " · claimed ₹{a} · approved ₹{b} · received ₹{c}" (`csAmounts`, [HI DRAFT] " · क्लेम ₹{a} · मंज़ूर ₹{b} · मिला ₹{c}"), each part that has no amount left out |
| `.act` | open: "{n} days" with the `clock` mark (`csDaysQuiet`, `{one, other}`, [HI DRAFT] "{n} दिन"), the days since last written, in `.badge-warn` when quiet, else `.badge`; closed: the closing badge (6.1) |

**Desk:** the Policies desk row grid (registration-and-date in the first column, the stage and amounts in the second);
totals three across at their `.stat` size; not capped in width.

**Too much / one / none:**
- Cap 200 over both sections, then Policies' "Show {n} more" pattern (`poShown`, `poMore` words under `cs` ids:
  `csShown`, `csMore`). Expected size: a handful a year.
- One claim: one row, the totals are its figures.
- **None** (today: 0 claims): `emptyState("No claims yet", { icon: 'doc', hint: ... })` (`csEmpty`, [HI DRAFT] "अभी कोई
  क्लेम नहीं"), hint "A claim starts when an accident is logged on a person: People -> the person -> Incidents. An
  accident from before the app can be logged with the day it happened, then \"Told the insurer another way\"."
  (`csEmptyHint`, [HI DRAFT] "क्लेम तब शुरू होता है जब किसी व्यक्ति पर दुर्घटना दर्ज होती है: लोग -> वह व्यक्ति ->
  घटनाएँ। ऐप से पहले की दुर्घटना उसी दिन की तारीख़ से दर्ज करके \"दूसरे तरीके से बताया\" किया जा सकता है।"). No
  totals drawn when empty.
- Only closed claims: the totals read ₹0 with "No open claims." (`csNoOpen`, [HI DRAFT] "कोई खुला क्लेम नहीं।") in
  place of the Open section.

**Not on it** (UX §4): accidents not yet told; drafting or sending; a search or a filter.

### 7.1 Not on the road: the panel

Used in the walk (under the actions) and the policy sheet (under its button). `.po-off`, opened in place, focus on its
select:

- `.pe-claim-src`: "The bus stays everywhere else as it is. It only leaves Policies' counts and Attention's insurance
  rows. It can be undone." (`poOffWhy`, [HI DRAFT] "बस बाकी हर जगह वैसी ही रहेगी। यह सिर्फ़ पॉलिसियों की गिनती और ध्यान
  दें की बीमा पंक्तियों से हटेगी। इसे वापस किया जा सकता है।").
- "Why" (`poOffReason`, [HI DRAFT] "क्यों"), `.select`: prompt "Choose why" (`poOffPick`, [HI DRAFT] "कारण चुनिए"),
  chosen and disabled; "Sold" (`poOffSold`, [HI DRAFT] "बिक गई"); "Scrapped" (`poOffScrap`, [HI DRAFT] "कबाड़ हो गई");
  "Duplicate record" (`poOffDup`, [HI DRAFT] "दोहरा रिकॉर्ड"); "Not ours" (`poOffNotOurs`, [HI DRAFT] "हमारी नहीं");
  "Other" (`poOffOther`, [HI DRAFT] "और कुछ"). "Other" adds a text field "Say why" (`poOffOtherWhy`, [HI DRAFT] "कारण
  लिखिए"), 120, required.
- `.btn-primary` "Mark not on the road" (`poOffSave`, [HI DRAFT] "सड़क पर नहीं, दर्ज करें"); in the walk "Mark and
  next" (`poOffSaveNext`, [HI DRAFT] "दर्ज करें और अगली"). `aria-disabled` with "Choose why." (`poOffNeed`, [HI DRAFT]
  "कारण चुनिए।") until chosen. `.btn-quiet` "Cancel" closes the panel.
- Writes the mark (reason, who, when) with the policy records (UX 0(e)), never on the bus. Works offline.

### 7.2 Not on the road: marked

- **Register:** the bus moves to the "Not on the road" section, `.badge` "Off road", `.sub` `poSubOff`.
- **Policy sheet:** the state line is the neutral `.badge` "Not on the road" and "{reason}. Marked by {name}, {date}."
  (`poOffBy`, [HI DRAFT] "{reason}। {name} ने दर्ज किया, {date}।"); no Renew, no In hand; the policy facts and earlier
  policies still drawn (history); "Back on the road" (`poBackOn`), `.btn`, one press, writes who and when, toast `ok`
  "{reg} is back in the counts" (`poBackOnDone`, [HI DRAFT] "{reg} फिर से गिनती में").
- **Attention:** no insurance row of any kind for it.
- **Buses:** nothing changes on the bus page. Its Insurance row says what it said, and opens the policy sheet.

---

## 8. Interaction and motion

| Control | Does | Pressed | Focus | Disabled rule | While working |
|---|---|---|---|---|---|
| Count tile | focus to its section heading | `scale(0.97)` 120 ms ease-out | 2 px `--accent` ring, offset 2 | `aria-disabled` at 0 | - |
| Fill in policies | opens the walk | as `.btn` | as `.btn` | absent at 0 | - |
| Search | filters the list (every bus, then the cap) | native | as `.field` | never | results box redrawn, never the bar |
| Policies row / Claims row | opens the sheet | `scale(0.97)` (`button.v2row`) | inset ring | never | - |
| Show {n} more | draws the next rows | as `.btn` | moves to the first new row | absent when none left | - |
| Walk: Save and next | writes, draws the next bus | as `.btn` | moves to number (or insurer) | `aria-disabled` + one reason (3.3) | "Saving", `aria-disabled` |
| Walk: Skip | next bus | as `.btn` | as above | never | - |
| Walk / sheet: Not on the road | opens the panel in place | as `.btn` | to the panel's select | never | - |
| Mark (and next) | writes the mark | as `.btn` | as Save and next | `aria-disabled` until a reason | "Saving" |
| Stop for now | back to the register | as `.btn` | the register's Fill button | never | the question only when something is typed |
| Attach (file) / Take a photo | sends the document | as `.btn` (a `label`) | ring on `:focus-within` | absent while one is attached | "Sending" in the tile |
| Insurer select | sets the insurer; on a policy sheet writes the link | native | as `.select` | `disabled` offline, with its caption | caption "Saving" until written |
| Mark in hand / Clear | writes the mark | as `.btn` | stays on the replaced control's place (the sheet's region) | never | "Saving" |
| Renew / Add the policy / Correct a mistake | replaces the sheet | as `.btn` | the new sheet's first empty required field | never | - |
| Renew: Save the new policy | writes | as `.btn` | the re-opened policy sheet's title | 3.3's | "Saving" |
| Step Write / Change | opens the step's fields in place | as `.btn` | the step's first field | never; closed claim: absent | - |
| Step Save | writes the step | as `.btn` | back to the step's Change button | `aria-disabled` + `.pe-err` reason | "Saving" |
| Add the note | writes a follow-up | as `.btn` | back to the empty box | `aria-disabled` while empty | "Saving" |
| Settled / Rejected / Withdrawn / Reopen | closes / reopens | as `.btn` | the state line (`tabindex="-1"`) | Settled `aria-disabled` until Paid | "Saving" |
| Not claiming this one | opens its sheet | as `.btn` | the Why box | `aria-disabled` while sending | - |
| Attention rows | open Policies / Claims with params | `scale(0.97)` | inset ring | never | - |

**Motion.** Nothing new moves except what already moves:

| What | Property | Duration, curve | Why |
|---|---|---|---|
| Sheets (policy, renew, add, correct, not claiming) | the overlay's own `transform` + `opacity` | 250 ms in / 180 ms out, ease-out (unchanged) | where the panel came from |
| The policy sheet's and the claim sheet's state line after a Renew, a mark, a close or a reopen | `opacity` 0 -> 1 by the `data-mounted` pattern (`.pe-claim-state`, existing) | 200 ms ease-out | the body is redrawn under someone who just pressed; without it a new state appears with nothing to say the screen changed. Once per such act, not a repeated action |
| Every press (including the count tiles) | `transform: scale(0.97)` | 120 ms ease-out | a press that shows nothing reads as broken on a slow machine |

**What deliberately does not animate:** the walk's next bus (it is the most repeated action in this feature, 100 or
more times in a sitting; the counter and the "Saved {reg}." line are its feedback, read by a screen reader through
`aria-live`); a step's fields opening; a follow-up appearing; the register's sections; rows. Reduced motion: presses lose
their scale (the components' rule, and the count tiles' own rule in section 9); the state line appears at once.

---

## 9. The CSS

### 9.1 New file `v2/ui/insurance.css` (floor-checked)

```css
/* insurance-tracker-ui.md section 9. Tokens only. v2/ui/insurance.css: Policies, the walk, the policy and renew
 * sheets, Claims. Px literals only in outline, border and border-radius. The count tiles' press is the only motion. */
[data-v2] .po { padding: 0 var(--pad); }
[data-v2] .po-counts { display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(var(--tap) * 3), 1fr)); gap: var(--s2); margin: var(--s3) 0; }
[data-v2] .po-count { display: block; width: 100%; min-height: var(--tap); padding: var(--s2) var(--s3); margin: 0; text-align: left;
  background: var(--surface-raised); color: var(--ink); border: 1px solid var(--line); border-radius: 8px; font: inherit; cursor: pointer; transition: transform 120ms ease-out; }
[data-v2] .po-count:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
[data-v2] .po-count:active { transform: scale(0.97); }
@media (prefers-reduced-motion: reduce) { [data-v2] .po-count { transition: none; } [data-v2] .po-count:active { transform: none; } }
[data-v2] .po-count.bad { border-left: 4px solid var(--bad); }
[data-v2] .po-count.warn { border-left: 4px solid var(--warn); }
[data-v2] .po-count.ok { border-left: 4px solid var(--ok); }
[data-v2] .po-count.dim { color: var(--ink-dim); }
[data-v2] .po-bar { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s2); margin: 0 0 var(--s3); }
[data-v2] .po-sec { margin: var(--s4) 0 var(--s1); color: var(--ink-dim); font-size: var(--t6); font-weight: 700; line-height: var(--lh); }
[data-v2] .po-sec:focus { outline: 2px solid var(--accent); outline-offset: 2px; }
[data-v2] .po-row .lead.bad { color: var(--bad); }
[data-v2] .po-row .lead.warn { color: var(--warn); }
[data-v2] .po-row .lead.ok { color: var(--ok); }
[data-v2] .po-row .lead.dim { color: var(--ink-dim); }
[data-v2] .po-hand { color: var(--accent-text); }
[data-v2][data-density="desk"] .po-row .txt,
[data-v2] [data-density="desk"] .po-row .txt { display: grid; grid-template-columns: calc(var(--tap) * 4) minmax(0, 1fr); gap: var(--s3); align-items: baseline; }
[data-v2][data-density="desk"] .po-row .sub,
[data-v2] [data-density="desk"] .po-row .sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
@media (min-width: 640px) {
  [data-v2] .po-bar { grid-template-columns: minmax(0, var(--field-max)) auto; justify-content: start; align-items: center; }
}

[data-v2] .po-walk { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s4); padding: 0 var(--pad); }
[data-v2] .po-walk-top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2); }
[data-v2] .po-walk-n { margin: 0; font-size: var(--t4); font-weight: 700; line-height: var(--lh); }
[data-v2] .po-who { padding: var(--pad); }
[data-v2] .po-reg { margin: 0; font-size: var(--t2); font-weight: 700; line-height: var(--lh); overflow-wrap: anywhere; }
[data-v2] .po-carried { color: var(--ink-dim); font-weight: 400; }
[data-v2] .po-acts { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s2); }
[data-v2] .po-acts > .btn { width: 100%; white-space: normal; }
@media (min-width: 1024px) {
  [data-v2] .po-walk { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); align-items: start; }
  [data-v2] .po-walk-top { grid-column: 1 / -1; }
  [data-v2] .po-who { position: sticky; top: 0; }
  [data-v2] .po-acts { grid-template-columns: repeat(3, auto); justify-content: start; }
  [data-v2] .po-acts > .btn { width: auto; max-width: var(--btn-max); }
}
[data-v2] .po-two { display: flex; flex-wrap: wrap; gap: var(--s2); }
[data-v2] .po-two > label { flex: 1 1 calc(var(--tap) * 3); min-width: 0; }
[data-v2] .po-was { margin: 0; color: var(--ink-dim); font-size: var(--t6); line-height: var(--lh); }
[data-v2] .po-docbox { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
[data-v2] .po-docbox .photo-img { width: var(--thumb); height: var(--thumb); }
[data-v2] .po-off { padding: var(--s3); border: 1px solid var(--line); border-radius: 8px; }

[data-v2] .cs { padding: 0 var(--pad); }
[data-v2] .cs-totals { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--s2); margin: var(--s3) 0 var(--s1); }
[data-v2] .cs-row .lead.warn { color: var(--warn); }
[data-v2] .cs-row .lead.dim { color: var(--ink-dim); }
```

The Claims desk row uses the same two-column `.txt` grid: the builder gives `.cs-row` the `.po-row` class too (both
classes on the row) rather than repeating the rule.

### 9.2 Appended to `v2/ui/claims.css` (floor-checked)

```css
/* insurance-tracker-ui.md section 9, appended to v2/ui/claims.css: the claim's "What has happened since". */
[data-v2] .pc-step .lead.ok { color: var(--ok); }
[data-v2] .pc-step .lead.dim { color: var(--ink-dim); }
[data-v2] .pc-step-form { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s3); padding: var(--s3) 0; border-bottom: 1px solid var(--line); }
[data-v2] .pc-pay { margin: 0; padding: 0; border: 0; min-width: 0; display: grid; gap: var(--s2); }
[data-v2] .pc-pay > label { display: flex; align-items: center; gap: var(--s2); min-height: var(--tap); cursor: pointer; }
[data-v2] .pc-pay input[type="radio"] { width: var(--s5); height: var(--s5); margin: 0; accent-color: var(--accent); }
[data-v2] .pc-close { display: flex; flex-wrap: wrap; gap: var(--s2); }
[data-v2] .pc-note-t { white-space: pre-line; overflow-wrap: anywhere; }
```

Both blocks were written out as files and run through `scripts/check-css-floor.sh` on 2026-12-14: "2 file(s) checked
... within the Chrome 109 floor", 0 violations. A one-line `color-mix()` file run through the same command went red
("1 floor violation"), so the check is live. No `:has()`, no nesting, no `oklch()`, no `color-mix()`, no
`@starting-style`, no view transitions. Px literals only in `border`, `outline` and `border-radius`; the media queries'
widths are the ones `buses.css` and `people.css` already use (1024) plus 640 for the search bar.

---

## 10. States, every screen

| Screen | Loading | Empty | Error | Offline | Too much | One | No permission |
|---|---|---|---|---|---|---|---|
| Policies | `skeleton(8)` phone / `skeleton(20)` desk until the device read returns | `poEmpty` (no buses); `poNoMatch` (search) | a failed device read: `errorState` with retry (states.js), words "Could not read the buses on this device." (`poReadFail`, [HI DRAFT] "इस डिवाइस पर बसें नहीं पढ़ सके।") | rows from the device, the offline mark in the freshness line; only an empty-and-offline list is `offlineState()` | cap 200 + Show more | one row, five tiles | absent from nav and More; the route is refused (Router) |
| Walk | none (one bus from the device) | `poWalkNone` | `poNotSaved` toast, same bus | everything saves; insurer select disabled (3.2); documents queue | one bus at a time; M fixed | "Bus 1 of 1" then Done | as Policies |
| Policy sheet | none | n/a (a bus always); `none` state shows "Add the policy" | `poNotSaved` toast | reads and writes; insurer select disabled; Open the policy needs the network (the browser says so) | earlier policies capped at 10 + Show more | - | the row is not a press; the route param ignored |
| Renew / Add / Correct | none | - | `poNotSaved` toast, fields kept | saves; document queues | - | - | as policy sheet |
| Attention rows | Attention's skeleton | the counted row absent at 0; no insurance row for an off-road bus | a bus whose paper date cannot be read goes to "Could not be ranked" (`attUnranked`), as every kind | rows from the device | the 200 cap, and one counted row in place of hundreds | one row | kinds absent without `insurance` / `logIncident` |
| Claim: since | the claim sheet's own `skeleton(4)` | steps "Not yet"; no follow-ups: only the box | `peSaveFailed` toast (pc copy), fields kept | every write works | follow-ups capped at 10 + Show more | - | the sheet's own rule (`logIncident`) |
| Claims | `skeleton(8)` / `skeleton(20)` | `csEmpty`; `csNoOpen` | as Policies' read failure, "Could not read the claims on this device." (`csReadFail`, [HI DRAFT] "इस डिवाइस पर क्लेम नहीं पढ़ सके।") | from the device | cap 200 + Show more | one row | absent; route refused |
| Not on the road panel | - | - | `poNotSaved` | saves | - | - | inside screens that already need `insurance` |

---

## 11. What a builder must not change, and may

**Must not:**
- Add a tab, a filter or a sort control to Policies or Claims. The order is the filter (UX §3 A3).
- Draw a row per uninsured bus on Attention, or put a premium or amount on an insurance row.
- Pre-fill the IDV, or carry the number, premium, IDV or document to the next bus.
- Put a confirmation between buses in the walk, or a summary between them, or animate the next bus.
- Show a policy as having a document before its upload has answered.
- Store the insurer on the policy record as a second copy of `policyInsurer`, or write the garage row offline.
- Mark the old Insurance paper removed on a renewal.
- Offer a stage control on a claim; the stage comes from the facts.
- Offer edit or delete on a follow-up.
- Copy "Our repair cost so far" into the claimed amount, or label the two as one thing.
- Write the "Not on the road" mark on the bus record.
- Add a token, a hex value, or any icon beyond `shield`; animate anything but `transform` and `opacity`.
- Change the other four paper types' rows, window or words.

**May:**
- Put the walk's code in its own `ui/` file loaded by Policies, if `policies.js` grows long.
- Lower the 200 cap if the measured draw is over budget (and say the figure).
- Choose the debounce on the register's search (Buses' own).
- Lay the desk fact pairs in one column if two collide in Hindi at 1024.
- Word a server refusal of a document upload from the server's own message.

---

## 12. Decisions this spec had to make (they belong back in the UX doc)

1. **Two new screens in `Caps.SCREENS`** (Policies, Claims), taking the pinned count from 13 to 15, with the tests that
   pin it changed on purpose; on the supervisor's desk both sit behind More (`RAIL_OFF`). The UX doc says "new" and "in
   More" but not what that does to the thirteen.
2. **The walk is a view of Policies (route param), not a sheet**: it is a sitting's work at a desk with the keyboard.
3. **A renewal under the same number** warns but saves. One policy record per bus and number (UX §6) means that a
   same-number renewal rewrites the old record rather than adding one, and the history of the earlier period is lost
   to the record (the paper keeps one expiry too, as round 9). Stage 3 decides whether the record keys on number + start.
4. **Offline, the insurer cannot be chosen** (the garage row is not written offline, as in the claim sheet). The UX doc
   says the walk "saves offline" and "links the policy number to the insurer"; both cannot hold at once, so the policy
   saves and stays "Details missing" until the insurer is chosen online.
5. **"Details missing" means no insurer, no document or no premium.** IDV and cover may stay unknown without the flag.
6. **The walk orders by registration inside expired and inside none**; the register orders expired by longest expired.
   The UX doc says both.
7. **The bus page's Insurance row opens the policy sheet** for holders of `insurance`, replacing round 9's paper sheet
   for that one type (the UX doc: "the renewal replaces it for insurance").
8. **Buses' "expiring" window for Insurance moves to 45 days** (one constant, `Policy.SOON_DAYS`), so the bus page and
   the register never disagree. The other four papers keep 30.
9. **The document limit is checked on the device at 4 MB** before sending (Vercel's limit), not only refused after.
10. **Received excludes cashless payments**; the cashless total is said beside the totals.
11. **Limits I set:** note 120 (in hand), policy number 60, insurer name as Insurers, surveyor 80, phone 15, deductions
    200, reference 60, garage 80, follow-up 500, reasons 300, "other" reason 120; earlier policies and follow-ups 10 at a
    time; a policy period outside 28-400 days warns.
12. **A look-again row past by any number of days stays band 3.** The UX doc does not say whether it escalates.
13. **A closed claim is read only** until reopened (no new steps or follow-ups on it).
14. **"Not claimed" can be reopened** back to a draft, which brings back the claim mail's Attention row if the window
    still runs.
15. **The register's tiles move focus to their section**; the UX doc says only "counts".

## 13. For stage 3 (the UI needs these; they are not UI decisions)

- **The policy record store**: its name, its key (bus + `policyKey(number)`, see 12.3), the off-the-road mark and the
  in-hand mark living with it, read roles equal to write roles equal to `insurance` (UX §4, asserted as `claims` is).
- **One save for the policy record and the paper** (and the garage link when online): what happens when one write
  lands and the other does not.
- **A PDF in the paper's `photo` field.** v2's paper sheet and photo box draw it as an image today and must draw a `doc`
  tile for a `.pdf` link. **v1 is untouched and will show a broken picture** for a PDF on an Insurance paper; whether
  that is acceptable, or the PDF link goes on a separate field v1 ignores, is a contract decision. The claim mail must
  attach it with `application/pdf` (UX §6).
- **The claim record's new fields** (steps, follow-ups, closing, not claimed, reopen history) on `claims`, with
  follow-ups merged as an append-only list by id, so two devices adding notes offline both keep theirs.
- **"Our repair cost so far"**: the same per-card cost function Buses card 5 uses, available to the claim sheet.
- **The quiet rule's "last written"**: the newest of claim number, any step, any follow-up, reopen; one field the
  record keeps, or computed from them.
- **The walk's re-read before each bus** reads the device; two people on two PCs only see each other's saves after a
  sync pull. Whether the walk asks for a pull every N buses is the backend's (the UI is the same either way).
- **The draw measurement** (2.4) on the fleet fixture, and the figure in the commit.
