# Insurance tracker: the owner's answers (2026-12-15) and what they change

**Amends** `insurance-tracker-ux.md`, `-ui.md` and `-contract.md`. Where this file and those disagree, this file wins.
Source: the owner's reply on Slack, 2026-12-15 17:18 IST, to the nine "Owner must decide" questions.

## 0. A correction to the live-data facts in the UX doc

The UX doc counted **273 bus records**. That count included deleted records (tombstones: `_deleted: true`). Read
again on 2026-12-15 as the owner, read-only:

| | Count |
|---|---|
| Bus records that are live (not deleted) | **105** |
| Live records with an Insurance paper | 30, every one expired, none with a number or a picture |
| Registrations in service by the rule in §1 (last 30 days) | **about 76 to 78**, depending on two AirFi records that look like repeats of other buses |
| ... of which have a bus record | all but the next row |
| ... seen on redBus only, with **no bus record** | 9 |
| ... in service and holding an (expired) Insurance paper | 24 |
| Live records not in service, repeats or cabs | listed for the office to confirm (sent to the owner 2026-12-15) |

The owner confirms what the numbers suggested: "every insurance paper in the app currently shows an expired date,
including buses that are running, so I think the renewals were never entered." The office will upload the current
policies. The review amendment in UX §3.D (lapses over 60 days fold into the one counted row, not Safety) stands.

## 1. In service: which buses the tracker is about

**Rule (owner, answer 1):** a bus is ours if it shows up in **GPS, redBus assignments or fuel fills in the last 30
days**.

- Sources: `fuel` records (`at` within 30 days, `busId` a live bus), `rbassign` records (`date` within 30 days, any
  `obs[].vehicleNo`), and the GPS feed (`lastPing` within 30 days, `LIVE_GPS` / what `/gps/fleet` serves).
- Registrations are compared in one canonical form: letters and digits only, upper case, state code + two-digit
  district + series letters + four-digit number (`NL07B687` and `NL07B0687` are the same bus). The registration is
  read from the **start** of the name and a trailing suffix is ignored: `NL07B0684 - hault` is `NL07B0684`. That bus is
  running (fuel and GPS in the window) and its only record carries the suffix, so treating the name as "not a bus"
  would drop a running bus. A name that does not start with a registration (`1217`) is not a bus.
- Two live records with one canonical registration give one entry with one `busId`: the record with fuel fills in
  the window, else the one already written canonically, else the lowest id.
- **Computed on the server, once.** The office login does not read `fuel`, and the WhatsApp reminder (§5) runs on
  the server and needs the same answer, so there is one rule in one place.
- New read route **`GET /insurance/active`**, for the insurance roles only (401 without a session, 403 for any
  other role): `{asOf: ms, days: 30, buses: [{busId: string|null, reg: canonical, sources: ['gps'|'fuel'|'redbus'],
  lastSeen: ms}]}`. `busId` is the live bus record whose canonical `regNo` matches; `null` means running with no bus
  record.
- **On the device:** the Policies screen and Attention fetch it when online (at most once per 10 minutes) and keep
  the last answer on the device only (never synced). Until the device has ever had an answer, every bus counts as
  in service and the register says it could not check which buses are running (the safe direction: over-warn).
- **What changes on screen:** only in-service buses are counted, walked, warned about and put on Attention. A bus
  not seen in 30 days moves to a "Not seen in 30 days" section of the register, not counted as uninsured. The 9
  running buses with no record show as one line at the top of the register for whoever holds `addBus`: "{n} buses
  are running but are not in the bus list", listing their registrations.
- **"Not on the road" stays** as a manual mark for a bus that is still seen but being sold or laid up.

**Data work, not code (owner's call, hand-over only, CLAUDE.md):** add the 9 bus records; remove the AirFi repeats,
the two cabs and the "hault" entries once the office confirms the list. Nothing in this branch writes or deletes a
bus record. The list goes to the owner with the PR.

## 2. Who keeps policies (answer 3)

`insurance` = **owner, supervisor, office** (was owner, supervisor). `INSURANCE_ROLES` in `v2_perms.py` and
`PERMS.insurance` in `v2/caps.js` move together; `assert_insurance_roles` keeps them equal.

## 3. Who may see the document and the premium (answer 4)

Only the owner, the office and the supervisor: exactly the insurance roles. Drivers, conductors, mechanics, store
and crew manager see neither.

- **Every policy document, picture or PDF, goes on the policy record** (`policies` store, insurance roles only).
  This replaces the contract's split ("a picture on the paper's `photo`"). v2 never writes a photo onto an Insurance
  paper again. The paper keeps the number and the expiry, which every login may still see, as today.
- **The server strips `photo` from any Insurance paper** in a bus record pulled by a role outside the insurance
  roles (field redaction, both v1 and v2 clients pull through it). Live data holds no such photo today; this closes
  the old app's paper picker as a way round. The roles that write bus records (owner, supervisor) are all insurance
  roles, so no redacted copy is ever written back over the stored one; the backend checks this claim and says so.
- **The claim mail's "Insurance paper" is the policy's document** (integrator, 2026-12-15; this line said "no policy
  document" before). The approved claim design attaches the Insurance paper's photo, and this section moved that photo to
  the policy record, so the mail would have gone without it. The item keeps its key (`paper`), its name and its default
  tick; its source is the document on the policy in force, picture or PDF, else an old photo still on the paper. The
  sender sees it in the preview and can untick it. Only owner and supervisor can send.

## 4. Renewal dates (answer 5) and claim money (answer 6)

No change: one renewal date per bus (the design already keys each term by bus and expiry), and both "paid to the
company" and "cashless at the garage" are kept, as built. Whether any policy covers several buses is open with the
office; the design already handles it as one record per bus sharing a number.

## 5. WhatsApp reminders (answer 8)

To the owner and the office, **45 days before expiry and again at 15 days**, in addition to Attention.

- A server job, started by the existing scheduler (`.github/workflows/ai-jobs.yml`, `AI_CRON_TOKEN`), at
  `POST /ai/insurance`.
- It looks at in-service buses (§1) whose current policy (the Insurance paper that runs out last, as `Policy.stateOf`
  reads it) expires within 45 days, and within 15 days. Each **(bus, expiry, threshold)** is sent **once**, and the
  record of what was sent is kept on the server only. A renewal brings a new expiry and so starts afresh. A policy
  already expired is not reminded (Attention carries it).
- One message per recipient per run, listing every bus due: registration, expiry date, days left.
- Sends only between 09:00 and 20:00 IST; outside those hours the job does nothing and the next run picks it up.
- **Recipients:** env `INSURANCE_WA_TO`, comma-separated numbers, set by the owner. No number is written in the repo.
- **Template:** a business-initiated WhatsApp needs a Meta-approved template. Env `WA_INSURANCE_TEMPLATE` (with
  `WA_TEMPLATE_LANG`), body parameters `{{1}}` = number of buses, `{{2}}` = the list. If the token, phone id,
  template or recipients are missing, the job answers 200 with `configured: false` and sends nothing. `/health` gains
  `insuranceWaSet`.
- Uses `wa_client.send_template` through the existing `WA_TOKEN` / `WA_PHONE_ID`, the same as the odometer prompt.

## 6. Not claiming (answer 7)

**The supervisor can suggest not claiming; only the owner can mark it.**

- `notClaimed` on a claim may be set (and cleared) **only by the owner**. The server refuses it from any other role.
- New `notClaimSuggest {why}` on a claim, writable by the supervisor (and the owner), the server stamping `by`/`at`.
  Clearing it is allowed to the same roles. The owner marking not-claimed, or the claim being sent, makes the
  suggestion moot (kept for history, no longer shown as waiting).
- The owner sees a suggestion on the claim sheet ("{name} suggests not claiming: {why}", with "Mark not claiming"
  and "Claim it" beside it), at the top of the Claims list, and on Attention as a Waiting (band 3) row. A supervisor
  sees "You suggested not claiming" and can withdraw it.

- `suggestLog` on the claim is written by the server alone (like `closeLog`). It is how a supervisor's old offline copy is
  recognised: such a copy never brings back a suggestion that was cleared, nor undoes or restores `notClaimed`, while the
  rest of that edit still lands.

## 6a. What an office save may touch (follows from §2)

A policy save also writes the bus's Insurance paper and the garage's insurer link, which only the owner and the supervisor
may write. The office was given policies, not bus editing, so its write is narrow: the server keeps the **stored** record
and takes only the Insurance paper (number, expiry) or only `policyInsurer` from the body. The office cannot create or
delete a bus, change another paper, or add or edit an insurer (their addresses decide where claims are mailed).

- The office's copies are redacted (crew phone, money fields), and a redacted copy is never pushed. The one exception is a
  record marked `_insurancePart` by the policy save, on `buses` and the garage row only; a full writer's `_redacted` body is
  still refused.
- `/pull` adds `_insuranceSeen` to those copies: what the office was shown. A save that would undo a number, expiry or link
  somebody else has changed since is refused as stale. It is never stored.
- A reminder number that fails is tried at most 3 times a day (IST).

## 7. Nothing else changes

Answers 2 (no policy sheet yet) and 9 (no open claims) change nothing. If the office sends a sheet, an import is a
separate piece of work.
