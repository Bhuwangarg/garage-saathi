# Review: saathi-next-claims

**Verdict: FIX FIRST.** On a phone, a claim whose stoppers are already cleared can be prepared and sent from
Saathi Next, and nobody gets data their role should not see. But two wiring faults break the rest of the job on
a phone. (1) Every sheet the claim opens arrives without its own Save button: "Told the insurer another way",
"Add an insurer", "Open {insurer}" and "Open the bus's papers". (2) The Insurers rows in Garage setup do nothing
when tapped, because they call an `App.open` that does not exist. Together they mean that on a phone in Saathi
Next nobody can record an insurer as told, nobody can add or change an insurer, and nobody can fix a missing
paper from the claim. The design is right. Neither fix needs it to change.

Branch `claude/project-thread-vos9lc`, `git diff c55d5d3..HEAD`, test-flake commits 65f4a00 and cb27e33 looked at
only for weakening. Reviewed against `saathi-next-claims-ux.md`, `-ui.md`, `-frontend-slices.md`, and v2's
`insurance-claim-mail-*` where those defer to it. There is no assembly doc for this slug. Reviewed 2026-12-16.

---

## Findings, most severe first

### 1. HIGH: on a phone, every sheet opened from the claim loses its Save, so "told", insurers and papers cannot be fixed from the claim
`next/sheets/claim.js:1066-1070` (`leave`), `:1138-1159` (the four openers); the cause is `next/kit.js:516-522`

The kit keeps at most two sheets. A third one replaces only the second sheet's **body and title**:

```js
if (stack.length >= 2) { var top = stack[stack.length - 1]; var h2 = handleOf(top);
  h2.update(spec.body || ''); ...title...; return h2; }
```

The `.k-sheet-act` footer, where `claimTold`, `insurer` and `busPaper` put their Save, is never redrawn. On a
phone the claim is **always** the second sheet:
- Inbox/Today row -> `inboxItem` (sheet 1) -> "Open the claim" -> `claim` (sheet 2), at `inbox.js:684`, `:848`;
- Crew > person (sheet 1) -> "Insurance claim" row -> `claim` (sheet 2);
- person (1) -> Log an incident (2) -> "Prepare the insurance claim". The incident sheet closes first, so the claim
  is sheet 2.

`leave()` notices this (`sheetsOpen() >= 2`) and marks the claim dead so that it reopens later. It does nothing
about the footer.

**Reproduced in Chrome** with the real `next/kit.js`, `next/words.js`, `v2/ui/claims.js` and `next/sheets/claim.js`.
The harness was a stub `App.sheet` that copies `app.js:387-396` and a ctx over a one-accident cache. Sheet 1
"inboxItem", then `claim`, then a tap on "Told the insurer another way":

```
CLAIM:          n=2 name=claim title="Insurance claim: RJ14 PA 1023" foot="clSend:Send to the insurer | clTold:Told the insurer another way"
AFTER TOLD TAP: n=2 name=claim title="Told the insurer another way"  foot="clSend:Send to the insurer | clTold:Told the insurer another way"
                body = the told form (How / Reference / When)
clToldSave present anywhere: false
```

"Add an insurer" gave the same result: the insurer form showed in the body, the claim's dead Send and Told stayed in
the footer, and `clInsSave` was absent. In the control run the claim was sheet 1, and the insurer sheet opened
normally with `foot="clInsSave:Save"`. So the cause is the stack depth, not the harness. Both footer buttons are
no-ops while `c.dead` (`claim.js:1137-1139`). The person sees a form with no way to save it. Closing it reopens the
claim, unchanged.

**What it costs.** For an insurer that takes intimation only by phone, portal or agent, the claim can never be
recorded as told in Saathi Next on a phone. That accident then stays in everyone's Inbox, in the red Safety band
once late, for ever (v2 UX D2 exists to prevent exactly this). The stoppers "No insurers", "{insurer} has no claim
email address" and "{reg} has no Insurance paper" cannot be fixed from the claim, which UX B and UI 2 part 2
promise. The Send path itself works when nothing stops it. Unaffected: the bus picker (it has no footer and closes
on a pick) and the desk layout (`desk.js` keeps its own pane stack and draws each entry's actions).
`test_next_claim.js` cannot see this because it drives the sheets through a stub App and ctx, not the kit.

Ways out, none of them decided here: open the child as a replacement (close the claim, reopen it on the child's
close, which the code already half does), teach the kit's third-sheet path to swap the footer too (that affects
every sheet in the app and needs its own commit), or close the `inboxItem` when it opens the claim.

### 2. HIGH: Garage setup's Insurers rows do nothing when tapped; the test that covers the tap monkeypatches the missing API
`next/sheets/setup.js:306-309`, `test_next_s10.js:653`

```js
K.on(el, 'gsInsurer', function (b) {
  var a = b.args;
  if (typeof App !== 'undefined' && App.open) App.open('insurer', a && a.id ? { id: a.id } : {});
});
```

`App` (`next/app.js:680-707`) exports `sheet`, not `open`. `node -e` on the real module prints
`App.open: undefined App.sheet: function`. So in the app, a tap on "Add an insurer" or on any insurer row in
Me > Garage setup fails the guard and does nothing. There is no toast and no error.

Test 5g in `test_next_s10.js` loads the **real** `app.js` as `global.App` (line 58). It then assigns
`global.App.open = (n, a) => opened.push(...)` (line 653) and asserts that the tap called it. The test proves only
that the handler calls a function the test itself put there. It is green against an API that does not exist. That
is the "check that cannot fail" CLAUDE.md warns about.

**What it costs.** Combined with finding 1, on a phone Saathi Next has **no** working way to add, change or
remove an insurer. If no insurers are set up yet, or a claim address is wrong, every claim stops at "No insurers
are set up yet" or "{insurer} has no claim email address" until someone goes to `/v2/` or a desk PC. That is the
"only way to send is to know that /v2/ exists" problem UX section 0 was written to end. The fix is one line
(`ctx.open('insurer', ...)` or `App.sheet`), plus a test that does not supply the method it tests.

### 3. MEDIUM: a person's claim row can say "Not told, 18 hours left" for a claim that was sent, or for one already 6 hours late
`next/screens/fleet.js:1080-1086`; the stores it relies on, `:206` (`CREW_STORES`)

`untoldFor` reads `claims` and `meta` straight from `S.cache` (`list(cache[s]) || []`). Neither store is in
`CREW_STORES`, so the person page never loads them. Unlike the Inbox (`inbox.js:554-555`, where a kind whose
stores are not loaded is skipped), it does not check that they are there. An absent `claims` reads as "no claim
sent". An absent `meta` reads as "no insurer", which means the default 48-hour window.

Reproduced in node with `test_next_person_claim.js`'s own harness. The accident is 30 hours old:
```
claims loaded, claim SENT                     -> row? false
claims store not in cache, same SENT claim    -> row? true   "Not told, 18 hours left"
insurer window 24 h, meta in cache            -> "Not told, 6 hours late"   red
same, meta not in cache                       -> "Not told, 18 hours left"  amber
```

**When it happens.** It happens whenever the person sheet is built before anything has put `claims` and `meta` in
`S.cache`. On a phone, Today normally loads them first (`today.js:389-390`), so the window is narrow: the first
seconds after start, or a sign-in that returns to the Crew route (`app.js:643`). I did not measure how often that
occurs in the served app. The second case is the costly one: the page tells a supervisor there is time when the
insurer's window has already passed. The sheet is built once and does not redraw when the stores arrive.

### 4. MEDIUM-LOW: a preview that fails once leaves Send off with no "Try again"
`next/sheets/claim.js:918-923`, `:483`, `:655`

If `claimPreview` answers `{ ok: false }` with any code other than `no_answer` or `incident_gone` (for example
`server_error` or `rate_limited`), `pstate` becomes `'failed'`. Nothing asks again until the person edits a field
or reopens the sheet. Send reads "The mail could not be shown, so it cannot be sent yet." v2 draws a "Try again"
button in exactly this state (`v2/ui/claims.js:812`, `:866`, `:1631`). The word `clAskAgain` was copied into this
file and is never drawn. The cost is that a person with a working connection sees a dead Send. The workaround is to
close the claim and open it again. UX B says the states are v2's, so this is a deviation.

### 5. LOW: after logging an Accident, the person page underneath is not refreshed
`next/sheets/crew.js:1067-1078`, `:378-381`

`afterIncident` keeps the incident sheet open for the offer, then calls `refreshPerson`. That returns at once
because the top sheet is `incident`, not `person`. "Done" and "Prepare the insurance claim" only close the sheet.
So the person page still shows the old "Incidents N" and no "Insurance claim" row until it is reopened. Before
this change the sheet closed first and the refresh landed. The regression affects the Accident kind only.

### 6. LOW (for the owner): the Inbox reaches the claim in two taps, where UX C2 says one
`next/screens/inbox.js:318`, `:684`, `:848`

UX C2: "Tapping it opens B." The build: row -> the item sheet (facts) -> "Open the claim" -> claim. That is
UI section 4's `links: [{ word: 'clLink', sheet: 'claim' }]`, so the build follows the UI spec. The two stage
docs disagree, and the build chose the UI spec. From the code, a claim with no stoppers takes three taps from the
Inbox to sending: row, "Open the claim", Send. I counted these from the code and did not walk them in a served app
(see below). The item sheet in between is also what makes the claim sheet 2 in finding 1.

---

## Checked and found correct

- **Authorization, server side.** This diff changes no server code. `claims` is readable only by `MANAGERS`
  (owner, supervisor), per `v2_perms.py:81`, with deny-by-default for unknown stores (`:41-43`). `/claim/preview`
  refuses non-drafters and `/claim/send` refuses non-senders (`sync_server.py:2488`, `:2711`). Writes to `meta`
  are owner and supervisor only (`sync_server.py:1375`), and `policyInsurer` is merged per key (`:4493`). No new
  route, no new store.
- **Authorization, client side.** `claim` and `claimTold` are gated on `logIncident`, and `insurer` on
  `garageSetup`. All three are owner and supervisor in `v2/caps.js:104,108,184`. A locked role gets the kit's
  no-open body. The Inbox kind's cap is `sendClaim` and is checked before any store is read. The person row needs
  `logIncident`. Store, mechanic, driver, conductor, crew manager and office get no row, no Inbox kind and no
  sheet body. `test_next_caps.js` is green with no ALLOWLIST entry for `sendClaim`.
- **v2's live claim at `/v2/` is unchanged.** The only edit to `v2/ui/claims.js` is the `register()` guard. In
  v2, `ui/words.js` (line 97 of `v2/index.html`) sets `window.w` at load (`words.js:198`), before `ui/claims.js`
  (line 111), so v2 still registers its words. `test_v2_claims.js` passes, mutants included. In Saathi Next the
  file runs no DOM code at load: it defines `root.Claim` and the guarded `register()`, nothing else.
- **The `test_next_frame.js` exception is tight.** It is an exact string match on `/v2/ui/claims.js` after `abs()`.
  `/v2/ui/people.js`, `../v2/ui/claims.js`, `/v2/ui/claims.js?v=2` and `/v2/screens/attention.js` are all still
  rejected (checked in node). SHELL in `sw.js` equals the page's asset list, and the cache name went from -4 to -5.
- **The floor.** `scripts/check-css-floor.sh next` is clean. `claim.css` has no motion, colours only through
  tokens, and `accent-color`, flex `gap` and `overflow-wrap: anywhere` are all within Chrome 109. The new JS has no
  `?.`, `??`, arrow functions, `let`, `const` or `toSorted`, apart from the existing `sw.js` style. There is no
  emoji in any changed file (scanned). No framework or runtime was added.
- **Rules not re-implemented.** Stoppers, attachments, windows, the insurer for a policy and Inbox items all come
  from `root.Claim`. Send carries the preview digest, and `whyNot` keeps Send off until a preview for the current
  draft generation answers. The licence is not loaded until ticked. "Sent" is never written by the client.
- **Inbox parity.** The `claim` kind matches v2 Attention row for row, for every role (`test_next_owner.js`). Late
  is band 1 and crit, inside the window is band 3, and no time is unranked.
- **The checks bite.** In scratch copies I removed the preview gate from `whyNot` (`test_next_claim.js` failed 2),
  dropped the `logIncident` check on the person row (`test_next_person_claim.js` failed 1), and dropped the late
  band override (`test_next_owner.js` failed 2). The exception is test 5g in `test_next_s10.js` (finding 2).
- **Suites green on this head:** `test_next_claim`, `test_next_person_claim`, `test_next_owner`, `test_next_caps`,
  `test_next_frame`, `test_next_s2`, `test_next_s10` and `test_v2_claims`.
- **The flake commits.** `test_v2_find_browser.js` replaces fixed sleeps with waits for the same condition and the
  same failure text. `test_ui_overlay.js` raises `settled()`'s give-up from 3 s to 15 s. That timeout only decides
  when to stop waiting. The motion checks still assert the durations. Neither commit weakens a verdict.
- **Cost on a large record set (measured).** In node, `NextClaim.inboxItems` over 20,000 incidents (2,000 accidents,
  1,000 sent) took 5.8 ms per call. `untoldFor` took 1.5 ms. I did not run this on the 80,700-row fixture.

## Could not check

- **Walking the flow in the served app as owner and supervisor.** Finding 1 was reproduced in Chrome with the real
  kit and claim code but a stub App. I did not start `sync_server.py` with a fixture DB and sign in, because that
  needs login PINs set up and a mail server for preview and send. The tap counts above come from the code.
- **The desk layout end to end.** From reading `desk.js`, a child sheet gets its own footer there and the claim is
  remounted when the child closes, so findings 1 and 6 do not apply on the desk. I did not run it.
- **Chrome 109 itself.** I used the installed current Chrome. The floor was checked by script and by reading.
- **How many old accidents with no claim exist in production.** The Inbox lists every live Accident without a sent
  or told claim, with no age limit (as v2 Attention does and as the v2 UX says). If there is a backlog, it lands in
  the red Safety band for owner and supervisor on day one. On a phone, "told another way" is the way to clear it,
  and it is broken (finding 1). I did not look at production.
