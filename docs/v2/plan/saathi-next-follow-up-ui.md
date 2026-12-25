# Saathi Next follow-up: five things left over (UI)

Slug: `saathi-next-follow-up`. Stage 2 of the pipeline (`docs/v2/PIPELINE.md`), for `saathi-next-follow-up-ux.md`. Code
read at `76fe105`. What is said about the code comes from reading it. Nothing was run, so the tests have to show it.

## 0. Rules for all five

- Everything drawn is the kit's or already in use: no new colour, motion or CSS file. Sheets keep the anatomy of
  `saathi-next-gaps-ui.md` section 3. At 360px Hindi takes a second line, never a cut. The Hindi here is a draft.
- A save is local first. What the server refuses stands in Profile under "Not sent" with its sentence, and `WHY` in
  `next/screens/profile.js` gives a new sentence its words. While the first copy is arriving, nothing is called empty.
- Each file registers its own words. The prefixes `rw`, `aw`, `mi`, `cc` and `al` are free. Reused: `cancel`,
  `kitLoading`, `n4SavedPhone`, `n4NotSaved`, `n4TryAgain`, `shNotRecorded`, `ctShowMore`, `btLeg`.

## 1. F1. A poor repair goes back

**Where.** `next/screens/jobcard.js`, `jobBodyHtml()`: the first row of the card's own actions, when `closed(c)` and
`ctx.can('verifyJob')` (owner and supervisor, no new cap). Act `jRework`, control `job-rework`, icon `back` amber,
chevron. The footer keeps its button. The row opens the new sheet `jobRework`, in the same file, built and opened as
`jobNoBill` is: one box of 3 lines, at most 200 characters (`clip()`), a note under it, one button.

**What the phone writes**, with `edit()`. `status` is `open`. Seven fields are null: `closedAt`, `closedBy`, `verifiedAt`,
`verifiedBy`, `startAt`, `completeAt`, `outAt`. `_closedHere` goes, `reworkCount` is one more. The new list `reworks` gets
one entry: `id` (`rw-` and a random part), `reason`, `at`, `by`, `from` (the status before), `crew` (the mechanics' ids),
`after` (how many after photos), `labourHours`, and the seven fields as they were. Photos, parts, notes and hours stay.
With the times empty the job is "not started" on every phone, older ones too, so the lists need no rule of their own.

| Where it shows | What |
|---|---|
| Job card, under the badges | While open, a callout (`fl-callout fl-callout-warn`) with `rwWho` for the last entry. Closed again, a grey line with `rwTimes` |
| `badgesFor()`, the Yard's `cardHtml()`, My work's `heroBody()` and `rowHtml()` | Badge `rwBadge`, orange, while open. In My work also a line under the fault: name and reason |
| `cardAt()`, the age in the Yard and in My work | Not older than the day the job was sent back |
| `figures()` in `next/sheets/workshop.js` | The entries of the 90 days whose `crew` has this mechanic, also on a card the mechanic has left. For a card the mechanic is on now, also what `reworkCount` has beyond the entries (the first app's) |

**Closing again.** `missingPhotos()` and `gateReady()` leave out the first `after` after photos of the last entry: two new
ones are needed, with today's hint. The hours sheet starts at the hours held, as today, with `rwHours` under it.

| State | What is shown |
|---|---|
| Nothing typed | `rwNeed` under the box, nothing is saved |
| No signal | The job is open again on this phone, toast `n4SavedPhone` |
| Refused by the server; not saved here | "Not sent", with the sentence; toast `n4NotSaved`, the text stays |
| Still arriving; open again meanwhile | The job sheet's own skeleton, no row; toast `rwGone`, nothing is written |
| Done | The sheet closes, the card is drawn again, toast `rwDone` |

| Word | English | Hindi |
|---|---|---|
| `rwRow`; `rwTitle` (title, button); `rwBusy` | Send back, work not right; Send back; Sending back | काम ठीक नहीं, वापस भेजें; वापस भेजें; वापस भेज रहे हैं |
| `rwAsk`; `rwNeed` | What is not right?; Write what is not right first. | क्या ठीक नहीं है?; पहले लिखें कि क्या ठीक नहीं है। |
| `rwNote` | It opens again for {0} and counts as sent back. | यह {0} के लिए फिर खुलेगा और वापस भेजा गया गिना जाएगा। |
| `rwNobody` (no mechanic on it) | It opens again. Nobody is on it yet. | यह फिर खुलेगा। अभी इस पर कोई नहीं है। |
| `rwDone`; `rwGone` | Sent back. The job is open again.; This job is open again already. | वापस भेजा। काम फिर खुल गया।; यह काम पहले ही फिर खुल चुका है। |
| `rwBadge`; `rwTimes`; `rwOnce` | Sent back; Sent back {0} times; Sent back once | वापस आया; {0} बार वापस आया; एक बार वापस आया |
| `rwWho` | Sent back by {0} on {1}: {2} | {0} ने {1} को वापस भेजा: {2} |
| `rwHours` | {0} hours are from before. Give the total. | {0} घंटे पहले के हैं। कुल घंटे चुनें। |
| `rwWhyPhotos` (for `WHY`, rule 7) | Take new after photos, then close | बाद की नई फ़ोटो लें, फिर बंद करें |

**Server** (`sync_server.py`). In `_guard_rules`, jobcards, a new `_sent_back()` after the check of the crew list. Later
lines there carry `closedBy` and `verifiedBy` over from the stored card, so the seven fields are emptied after them. In
`_merge_stale_fields()` a new last step for job cards, `_old_round()`, because the merge puts stored times back.

1. On every write `reworks` and `reworkCount` are the stored ones, whatever was sent. Only rules 2 and 3 move them.
2. The owner or a supervisor moves a card from done or verified to a status that is neither, with an entry the card does
   not have. The server takes `id` and `reason` from it, writes the rest from the stored card and the token, adds one to
   the count and empties the seven fields. Without a reason: "sending a job back needs a reason".
3. The same move without an entry but with a larger `reworkCount` (the first app's button): as rule 2, with no reason.
   Any other opening by these two stays as it is today and does not count.
4. The same move when the last entry sent is one the card has: the card was closed again since. Its status and closing
   stay, the rest of the write lands.
5. The same move from done by any other role: status and closing stay, the rest lands. From verified: refused as today.
   A whole card from the first app still opens one that was never sent back (`test_push_base.py` holds it).
6. A move to done with a `closedAt` that an entry holds is the first closing arriving late: the card stays open.
7. A real closing after a send-back, not of an outside job, needs more after photos, stored and sent together, than the
   last entry's `after`. Else: "a job sent back needs new after photos to close".
8. `_old_round()` empties a `startAt`, `completeAt` or `outAt` that is equal to the one in an entry.
9. `_FILLED_IN["jobcards"]` gets `reworks` and `reworkCount`, so that a request sent again is known as the same.
10. **Which repair a copy is about** (the check of 25 Dec) is how often it says the job was sent back: the larger of
   `reworkCount` and the entries, and no clock. *Lower* than the stored card's: status, closing, sign-off, start, finish
   and out stay as stored; the rest lands, and each photo that comes raises `after` of the last entry by one. *Higher*,
   from the owner or a supervisor: the entries the server lacks are new, the first about the stored closing, a later one
   about a closing that phone made itself; what it did since is taken, named or not, and a closing among it is judged as
   a new one (rule 7, its own closer, no signature). *The same*: rules 2 to 8. A second closing that comes late on a
   closed job changes nothing of the first, nor of its signature.
   The phone asks the same (`gateSteps()` in `v2/pullapply.js`): on a copy sent back more often than its own it does not
   put those fields back. A closing waits on the phone for its photos, and closed the next repair when they had gone.

**Two at once, or a lost answer** (contract 4.7). The same request twice counts once: by its `sending`, and without one by
the entry's id. Two people send the job back: the second finds it open, and the first entry stands on both phones. A
sign-off just before the send-back does not stop it; one just after it is refused as today ("a job must be closed before
it can be signed off"). A mechanic's note or photo made meanwhile lands beside it.
**An older phone** shows the job as open, without who and why. If it closes the job on the old photos, rule 7 refuses it.
**Left as it is.** Photos taken before a send-back whose phone heard of it before they had gone count as new ones: to
tell them apart the server would have to refuse a mechanic who never presses Start.

**Tests.** `test_rework.py` (new), each red without the rule in brackets: the server's own entry, count 1, closing and
sign-off gone, also after the next write (2); the same request twice, with `sending`, without it and without `base` (4, 9);
a made-up entry and a count of 9 from a storekeeper, a mechanic and a supervisor on an open card (1); a storekeeper's old
copy with a note (5); a late first closing (6); closing on the old photos (7); the first `completeAt` from an old copy (8).
`test_sent_again.py` and `test_push_base.py` stay green unchanged. `test_next_jobcard.js`: the row, the reason, two new
photos. `test_next_s6.js`: the count stays with who was on it. `test_next_floor.js`: "Up next", with the badge.
`test_sent_back.js` (new): the phones and the server together, a closing that waits for its photos, one phone that sends
back and closes again with no signal, and random days on a bad line (10).

## 2. F2. Put an Inbox row away

**Where.** Only `next/screens/inbox.js`, for `viewAttention` (owner and supervisor).
- `itemBody()`: a last group with one row, act `awPut`, control `inbox-away`, icon `clock` grey. Not drawn for the kinds
  `gateDecide` and `unsafe`. One tap and no second question, because it can be brought back.
- `index()`: rows put away are taken out before the counts and returned as `away`. The number on the tab, Today's list
  and the chips read `index()`, so they follow. `stores()` gains `meta`, which also turns the memo, but stays empty for a
  role without an Inbox kind (`test_next_owner.js` asks for that).
- `listHtml()`: a last row `awList`, chevron, control `inbox-away-list`, under "All" without a search, also when nothing
  else waits. It opens the new sheet `inboxAway`: per row its title, what it is about (`why`, for one bus can have two),
  `awWho`, and at the right the pill `awBack` (`pf-pill`, as on Profile). A row whose matter is settled is not listed.
- `goneSpec()`: a row somebody put away while its sheet was open says `awWho` and offers `awBack`.

**What is kept.** One row of the store `meta`. Its `key` is `away:` and the Inbox row's id, with the characters the server
refuses in an id (`_UNSAFE_ID`) written as `_`, at most 190 long. Fields: `kind`, `row`, `state` (`away` or `back`),
`tap` (random, new for each tap), `was` (the numbers below), `at`, `by`, `until`. Bringing back writes `state: 'back'`.
A row is away while `state` is `away`, `until` is ahead, and none of its numbers is larger than in `was`. Not known is 0.

| Kind | Numbers in `was` | Comes back early when |
|---|---|---|
| `stock`; `outsideUnit` | none | Does not apply (a new count makes a new row) |
| `pilferage`; `breakdown` | issues without a job; breakdowns counted | One more |
| `challan`; `oldBill` | open challans, amount; amount | One more challan, or a larger amount |
| `busPaper`, `crewPaper` | 1 when run out, else 0 | The paper runs out. Already run out: does not apply |
| `verifyJob` | `closedAt` | The job was sent back and closed again |
| `seat` | the night as a number, empty seats | Another night, or one more empty seat |

| State | What is shown |
|---|---|
| No signal | The row leaves this phone's list at once, toast `n4SavedPhone`. The others see it once it is sent |
| Refused by the server | In "Not sent", named "Inbox", with the sentence |
| Empty; still arriving | No last row, an open `inboxAway` says `awNone`; while `meta` has not been read nothing is hidden |
| Done | Toast `awDone` or `awIsBack`; the sheet closes, or its row goes |

| Word | English | Hindi |
|---|---|---|
| `awPut` | Put away for 7 days | 7 दिन के लिए अलग रखें |
| `awPutSub`; `awPutPlain` (cannot get worse) | Back on {0}, or earlier if it gets worse; Back on {0} | {0} को वापस आएगा, बिगड़े तो पहले; {0} को वापस आएगा |
| `awDone`; `awWho` | Put away until {0}; Put away by {0} until {1} | {0} तक अलग रखा; {0} ने {1} तक अलग रखा |
| `awList`; `awTitle`; `awNone` | Put away ({0}); Put away; Nothing is put away | अलग रखे ({0}); अलग रखे; कुछ भी अलग नहीं रखा है |
| `awBack`; `awIsBack` | Bring back; Back in the Inbox | वापस लाएं; इनबॉक्स में वापस |
| `awWhyKind` (for `WHY`, rule 1) | A gate check or a driver's report cannot be put away | गेट चेक या ड्राइवर की रिपोर्ट अलग नहीं रखी जा सकती |
| `awWhyOwn` (for `WHY`, rule 1) | Parts you took yourself are for somebody else to put away | आपके अपने निकाले पुर्जों की लाइन कोई दूसरा ही अलग रख सकता है |

**Server.** `_guard_rules`, `meta`: a key that starts with `away:` goes to a new `_guard_away()`. For any other key but
`garage` the answer stays "only the garage settings are shared". Other roles may not write this store today already.
1. The kind is read from the key, not from the body. `gateDecide` and `unsafe`: "a gate check or a driver's report cannot
   be put away". A kind that is not in the table: today's sentence. A delete: "an Inbox row is brought back, not deleted".
   `pilferage:` and the writer's own id, not the owner's: "parts you took yourself are for somebody else to put away".
2. A `tap` that the stored row has in `taps`: the stored row stands and nothing is refused.
3. Otherwise the row is built again from the fields above: `by` is the login, `at` the server's time, `until` seven days
   later, `was` at most three numbers, `taps` the last ten.
4. `redact_for()`: a `meta` row other than `garage` goes to the owner and the supervisors only, because an id can name a
   person, and to nobody once its `at` is 8 days old, so that these rows do not pile up on new phones.

`v2/sync.js` `markDirty()` lets keys that start with `away:` out, beside `garage`. `DB_VERSION` stays 30.
**Two at once, or a lost answer.** The same tap twice: rule 2, and the 7 days do not start again. Two people: the later
arrival stands, with its name. **An older phone** keeps the row in its list. The first app reads only `garage` there.

**Tests.** `test_away.py` (new): a gate check and a report are refused (1); the same tap a day later leaves `until` (2); a
phone that names somebody else and 70 days (3); a storekeeper's pull has no `away:` row (4). `test_next_away.js` (new): each
line of the table, the same and one more (red when `was` is not compared); back after 7 days; the counts and the tab's
number; `meta` not read hides nothing; the two kinds have no row.

## 3. F3. A crew member's own pages

**Where.** A new file `next/sheets/mine.js` (`NextMine`, words `mi`). `next/screens/me.js` calls it in two guarded places:
`html()` after the attendance week, and `wire()`. Only drivers and conductors have this screen, so there is no new cap.
- `miPapers`: three rows from the person's own crew record (`crewOf()`): `docs.license`, `docs.police`, `docs.medical`,
  titled `crDocLicence`, `crDocPolice`, `crDocMedical`. At the right `miUntil`; amber from 30 days before, `miDays`; red
  when over, `miRanOut`; grey `shNotRecorded` without a date. A tap does nothing.
- `miAbout`: two rows with a chevron, `miReviews` and `miNotes`. They open the new sheets `myReviews` and `myNotes`.
- `myReviews`: `miCount`, then one card each, as Fleet draws them (`n4-card n4-rv`): stars, day, `btLeg` with `source` and
  `dest`, bus, words or `miNoWords`. Twenty at a time, then `ctShowMore`. Not drawn: `tags`, `vias`, `role` and the
  server's reading (`faults`, `topics`, `hi`, `en`).
- `myNotes`: per week `miWeek` and three lines with a small head each, in the app's language.
- Each sheet asks when it is opened: `Sync.mine(path)`, a new call through `busAsk()`, so that a server that never
  answers is given up on after 25 seconds. `myReviews` and `myCoaching` in `v2/sync.js` stay for the older screens.
- The answer is kept in a variable of the file with the person's id and the time, never in storage. It counts only for
  that id, and `NextMine.forget()` empties it at sign-out.

| State | What is shown |
|---|---|
| Asking; still arriving | The skeleton, or the last answer with its time |
| No signal | `miNoSignal` and `n4TryAgain`; with an answer kept, `miOld` above it |
| Refused, failed or no answer | `miFailed` and `n4TryAgain`, above a kept answer if there is one |
| Empty; no crew record for this login | `miNoReviews` or `miNoNotes`; `miNoCrew` in place of all three |

| Word | English | Hindi |
|---|---|---|
| `miPapers`; `miAbout` | Your papers; About you | आपके कागज़ात; आपके बारे में |
| `miUntil`; `miRanOut`; `miDays`; `miToday` | Until {0}; Ran out {0}; {0} days left; Last day today | {0} तक; {0} को ख़त्म; {0} दिन बाकी; आज आख़िरी दिन |
| `miReviews`; `miNotes` | What passengers said; Notes for you | यात्रियों ने क्या कहा; आपके लिए सलाह |
| `miCount`; `miNoReviews` | {0} in the last {1} days; No reviews in the last {0} days | पिछले {1} दिनों में {0}; पिछले {0} दिनों में कोई रिव्यू नहीं |
| `miNoWords`; `miNoNotes`; `miWeek` | Stars only, no words; No notes yet; Week of {0} | सिर्फ़ स्टार, कुछ लिखा नहीं; अभी कोई सलाह नहीं; {0} का हफ़्ता |
| `miGood`; `miFix`; `miTip` | Going well; To improve; Tip | अच्छा चल रहा है; सुधारें; सुझाव |
| `miNoSignal`; `miOld` | No signal. This shows when there is a signal.; No signal. This is from {0}. | सिग्नल नहीं है। सिग्नल आने पर दिखेगा।; सिग्नल नहीं है। यह {0} का है। |
| `miFailed` | Could not load. Try again. | नहीं खुला। फिर कोशिश करें। |
| `miNoCrew` | This login is not linked to your crew record. Ask the office. | यह लॉगिन आपके क्रू रिकॉर्ड से नहीं जुड़ा है। ऑफ़िस से कहें। |

**Server.** Who may ask does not change: both answers are about the token's own crew record. `my_coaching()` covers long
numbers in the three lines with the pattern `crew_copy()` uses for reviews (`crew_trace._LONG_NUMBER`).
**Two at once, or a lost answer.** Nothing is written; asking again is harmless. **An older phone** is not touched.

**Tests.** `test_next_mine.js` (new): the three papers over, soon, far and missing; with a second crew record in the cache
only one's own is read; a dead line with and without a kept answer; another person signing in, and a sign-out, find
nothing kept (red when the id is not compared, and without `forget()`); nothing is written to storage.
`test_coach_ai.py`: a phone number in an approved note is covered in `/my/coaching` (red without the change).

## 4. F4. Check a bus's challans now

**Where.** A new file `next/sheets/challan.js` (`NextChallan`, words `cc`) with `group(ctx, bus)` and `wire(h, ctx, bus)`,
as `NextBreakdown` has for the same sheet. In `next/screens/fleet.js`, `busSpec()`, the challan block becomes that call.
- First row, for the cap `challans` as today: `n4FlChallanLine`, `ccNone` or `ccUnknown`; under it `ccWhen`, `ccNever` or
  `ccDownThen`. It reads the newest result of this registration. One marked `providerUnavailable` is not a result:
  without this rule such a bus would read as having no challans. Money's list and the Inbox take one result per bus by the
  same rule (`NextChallan.current`): an old one stays in the store under another spelling of the plate, and would go on
  asking for challans that the check has found paid.
- Second row, for the new cap `checkChallans: ['owner']` in `v2/caps.js`: `ccCheck`, under it `ccCostLeft` with the
  `creditsLeft` of the newest result of any bus, or `ccCost`. Icon `search` blue, control `bus-challan-check`, named in
  the controls of `App.defineSheet('bus', ...)`, where `test_next_caps.js` looks for it.
- The tap opens `Kit.dialog`: title `ccAsk`, button `ccYes`, body `ccAskBody` with `ccWhen` or `ccNever`; for a result
  younger than 24 hours, `ccAskAgain`.
- Then `Sync.challanCheck(rc, again)`, a new call through `busAsk()` with 60 seconds, because the service itself gets 45.
  `again` is the `fetchedAt` the person was shown, or nothing. The older `Sync.challans` stays for the older screens.

| State | What is shown (the last result stays above it) |
|---|---|
| Running | The second row says `ccRunning` and cannot be tapped, also when the sheet is closed and opened again |
| Done | The first row from the answer, toast `ccDone`, or `ccHeld` when the answer says `held`. `Sync.kick()` brings the stored result |
| No signal; still arriving | `ccNoSignal` in the second row, no dialog; `kitLoading` in the first row and no second |
| 402; 501; 403 | `ccNoCredits`; `ccSetup`; `ccNotYou` |
| 502, or an answer with `providerUnavailable`; no answer in 60 seconds | `ccDown`; `ccNoAnswer` |

| Word | English | Hindi |
|---|---|---|
| `ccNone`; `ccUnknown`; `ccNever` | No open challans; Not known yet; Never checked | कोई चालान बाकी नहीं; अभी पता नहीं; कभी जाँच नहीं हुई |
| `ccWhen`; `ccDownThen` | Checked {0}; The service did not answer {0} | {0} जाँच हुई; {0} सर्विस से जवाब नहीं आया |
| `ccCheck`; `ccCost`; `ccCostLeft` | Check now; Uses 1 paid credit; Uses 1 paid credit, {0} left | अभी जाँचें; 1 पेड क्रेडिट लगेगा; 1 पेड क्रेडिट लगेगा, {0} बाकी |
| `ccAsk`; `ccYes` | Check {0} now?; Check, 1 credit | {0} की अभी जाँच करें?; जाँचें, 1 क्रेडिट |
| `ccAskBody` | This costs 1 paid credit. {0}. | इसमें 1 पेड क्रेडिट लगेगा। {0}। |
| `ccAskAgain` | This bus was checked {0}. Checking again costs 1 more credit. | इस बस की जाँच {0} हो चुकी है। फिर जाँचने पर 1 और क्रेडिट लगेगा। |
| `ccRunning`; `ccDone` | Checking. It can take a minute.; Checked | जाँच हो रही है। एक मिनट लग सकता है।; जाँच हो गई |
| `ccHeld` | Already checked {0}. No credit was used. | {0} जाँच हो चुकी थी। क्रेडिट नहीं लगा। |
| `ccNoCredits`; `ccNoSignal` | No credits left. Nothing was checked.; Checking needs a signal | क्रेडिट ख़त्म हैं। जाँच नहीं हुई।; जाँच के लिए सिग्नल चाहिए |
| `ccDown` | The challan service is not working now. Try later. | चालान सर्विस अभी काम नहीं कर रही। बाद में कोशिश करें। |
| `ccSetup`; `ccNotYou` | Not set up on the server; Only the owner can check | सर्वर पर चालू नहीं है; सिर्फ़ मालिक जाँच सकते हैं |
| `ccNoAnswer` | No answer. Press again in a minute. A check that went through is not paid twice. | जवाब नहीं आया। एक मिनट बाद फिर दबाएं। हो चुकी जाँच का क्रेडिट दोबारा नहीं लगेगा। |

**Server.** `GET /challans`: the owner alone, others 403 "only the owner can check challans". Before the service is asked,
the stored result of the registration is read. If it is younger than 24 hours, has no `providerUnavailable`, and `again`
is not its `fetchedAt`, it is the answer, with `held: true`, and no credit is spent. An answer with `providerUnavailable`
is passed on and not stored: today it replaces the last good one. Who may read the results does not change.
**Two at once, or a lost answer.** The next press gets the result that went through, because `again` names an older one.
Two owners in the same seconds can still spend two credits; that is left so. **An older phone** sends no `again`, so
within 24 hours its button costs nothing. A supervisor's older screen says that the check did not run.

**Tests.** `test_challan_check.py` (new, with a stand-in service that counts its calls): a supervisor gets 403 and no call;
within 24 hours no call; with the right `again` one; with an older one none; after 24 hours one; an outage leaves the
stored result. Each is red without its half sentence above. `test_next_challan.js` (new): who has which row, the question
at 23 and at 25 hours, each sentence, a double tap makes one call, "Cancel" none. `test_next_caps.js`: the new cap.

## 5. F5. Alerts on the phone

**The switch.** `next/sheets/alerts.js` (new, `NextAlerts`, words `al`) draws a group in Profile under "Language", for the
cap `gateDecide` (owner and supervisor): the row `alRow`, a sentence, and a pill at the right. Control `profile-alerts`.

| State, and how it is known | Sentence | Pill |
|---|---|---|
| Off: no `alertsOn` for this login in this phone's storage | `alWhat`, for a supervisor also `alShift` | `alTurnOn` |
| Asking: `Notification.requestPermission()`, the first thing the tap does; then telling the server | `alAsking`; `alTurning` | none |
| On (done): `alertsOn` is this login and the browser allows it | `alOn`, on the desk `alOnDesk` | `alTurnOff` |
| Said no: the permission is still `default` after the question | `alNotYet` | `alTurnOn` |
| Blocked: the permission is `denied` | `alBlocked` | none |
| An iPhone without `PushManager`; any other browser without it, or one whose address the server refuses (400) | `alIphone`; `alCannot` | none |
| No signal or no answer; `/push/vapid` says `enabled` false | `alNoSignal`; `alNoServer` | `alTurnOn`; none |

The key is read when Profile opens, so that nothing stands between the tap and the browser's question.
`NextAlerts.entered()` in `session.js` `enter()` sends the subscription again at every sign-in, so that a new PIN does not
leave "On" on a phone that gets nothing, and once a day. `NextAlerts.langChanged()` in Profile's `pfLang` does it at a
change of language. Sent twice, it is the same row.
`signOut()` calls `NextAlerts.leaving()` before `Sync.logout()`: the server is told, the browser's `unsubscribe()` is called
and `alertsOn` goes. Without a signal the browser's part is enough: the server drops an address that answers 404 or 410, as
today. Another person signing in ends the last one's alerts the same way.

**The tick.** `next/screens/me.js`, the report form, under the words: a row `meUnsafe` with `meUnsafeSub`, and a check mark
when on (`aria-pressed`). The record gets `unsafe: true`, a field the older bus screen reads already. In the Inbox the row
of such a report starts with `n4IUnsafeTick`. It names the part of the bus in the reader's language (`NextMe.areaWord`),
and a report of today says so (`n4IUnsafeToday`), with its hours at the right.

| Event, seen by the server | Alert in English (title, then text) | In Hindi | Tap opens |
|---|---|---|---|
| A check becomes `awaiting` | {bus} is waiting at the gate. {n} things failed. Let it go or hold it. | {bus} गेट पर रुकी है। {n} चीज़ें ठीक नहीं। जाने दें या रोकें। | `inboxItem`, `gateDecide:` and the check |
| A check becomes `held` | {bus} is held at the gate. It stays until it is checked again. | {bus} गेट पर रोकी गई। दोबारा जाँच होने तक नहीं जाएगी। | `gate`, the check's bus |
| A report comes with the tick | {bus} is not safe to drive. Reported by the crew. | {bus} चलाना सुरक्षित नहीं। क्रू ने बताया है। | `inboxItem`, `unsafe:` and the report |
| The server's reading says unsafe, no tick | {bus} may not be safe to drive. Look at the driver's report. | {bus} चलाना असुरक्षित हो सकता है। ड्राइवर की रिपोर्ट देखें। | the same |

**The tap.** `next/sw.js` gets `push` (shows the alert with the event's `tag`) and `notificationclick` (brings an open
window forward and tells it, or opens the app with `?open=`, the event and the id). The page takes only these four, clears
the address, waits for sign-in, asks for a pull, and opens the sheet once its own copy has got there (`sentAt` or `decision`
on the check, or the report). Until then `alOpening`. After 20 seconds, or when a sheet is open already, only `alLook`.

| Word | English | Hindi |
|---|---|---|
| `alRow`; `alTurnOn`; `alTurnOff` | Alerts on this phone; Turn on; Turn off | इस फ़ोन पर सूचना; चालू करें; बंद करें |
| `alWhat` | A bus waiting or held at the gate, or not safe to drive | गेट पर रुकी या रोकी गई बस, या चलाने में असुरक्षित बस |
| `alShift`; `alTurning` | Only while you are checked in; Turning on | सिर्फ़ जब आपकी हाज़िरी लगी हो; चालू हो रही है |
| `alAsking`; `alNotYet` | The browser is asking. Tap Allow.; Not allowed yet. Turn on again and choose Allow. | ब्राउज़र पूछ रहा है। Allow दबाएं।; अभी मंज़ूरी नहीं मिली। फिर चालू करें और Allow चुनें। |
| `alOn`; `alOnDesk` | On, also when the app is closed; On while Chrome is open | चालू है, ऐप बंद हो तब भी; Chrome खुला हो तब तक चालू |
| `alBlocked` | Blocked in this browser. Allow notifications for this site in its settings, then come back. | इस ब्राउज़र में बंद है। सेटिंग में इस साइट की सूचना चालू करें, फिर यहाँ आएं। |
| `alIphone` | On an iPhone: Share, then Add to Home Screen. Open the app from there and turn this on. | iPhone पर: Share, फिर Add to Home Screen। वहीं से ऐप खोलकर इसे चालू करें। |
| `alCannot`; `alNoServer`; `alNoSignal` | This browser cannot show alerts; Not set up on the server yet; Needs a signal. Try again. | यह ब्राउज़र सूचना नहीं दिखा सकता; सर्वर पर अभी तैयार नहीं; सिग्नल चाहिए। फिर कोशिश करें। |
| `alOpening`; `alLook` ({0} is Inbox or Tonight) | Opening the alert; Open {0} to see it | सूचना खुल रही है; देखने के लिए {0} खोलें |
| `meUnsafe`; `meUnsafeSub`; `n4IUnsafeTick` | The bus is not safe to drive; The office is told at once; Not safe to drive. {0} | बस चलाना सुरक्षित नहीं है; ऑफ़िस को तुरंत बताया जाएगा; चलाना सुरक्षित नहीं। {0} |

**Server.**
1. A new table `alertsubs` (`endpoint` the key, `sub`, `uid`, `lang`, `mark`, `at`), made in `db()` as `pushsubs` is, so no
   table in use is changed. `pushsubs` stays and nothing reads it. `OWN_ANSWER_ROUTES` gains `/push/vapid`.
2. `POST /push/subscribe` with `subscription` and `lang`: owner and supervisor, others 403. The login is the token's, `mark`
   is `_token_sig(uid, "push", salt)`, and the address check stays. `POST /push/unsubscribe` (new): only one's own row.
3. `_alert(kind, rec, by)` replaces `send_push()`; `_gate_alert(check)` stays and calls it. It sends to a row when its login
   is not `by` and is the owner, or a supervisor with `_on_shift()`. A row whose login is gone or disabled, whose role
   changed, or whose `mark` no longer fits (a new PIN changes it) is deleted.
4. `_on_shift()`: the login's newest `attendance` record is an `in`, less than 16 hours old. Only the records of the last
   day are read. How long that takes on a year of attendance is not measured; the builder measures it.
5. Sending is side by side, 5 seconds each and after the lock: the save that caused it waits for its answer, and a phone
   gives up on a save after 15 seconds.
6. Callers: `push()`, for a check that moves to `awaiting` (`by` ran it) or to `held` (`by` decided), and for an open report
   whose stored copy had no tick; `report_ai_tick()`, when the report has no tick and its last reading was not unsafe. The
   calls for the Monday summary and for night movement, and `/push/test`, are taken out.
7. `_guard_rules`, `driverreports`: on a new report `unsafe` is kept only when it is `true`.

**Two at once, or a lost answer.** A check or a report makes each move once, under the server's lock, so a save sent again
gives no second alert. A held check sent to the office again is a new event. The two gate alerts of one check share a
`tag`, so "held" takes the place of "waiting". An alert that cannot be delivered is not tried again: the Inbox has it.
**An older phone** gets nothing until it is switched on. The first app's own switch gives the same alerts, in English: the
message keeps `title`, `body` and `url`, which the first app's worker reads.
**Not in this plan.** The key: without `VAPID_PRIVATE_KEY` on the server nothing is sent, and setting it is the owner's.

**Tests.** `test_alerts.py` (new, with a stand-in sender): each event, to whom and in which language; the same save twice,
one alert; a supervisor checked out, one in since yesterday noon, one in since 22:00 at 02:00; the person who acted; after a
new PIN, a disabled login and a changed role, none and the row gone; the tick and then the reading, one; the summary and
night movement, none. Changed on purpose: `test_gatecheck.py`, `test_report_ai.py`, `test_digest_ai.py`.
`test_next_alerts.js` (new): every line of the state table, the question only after a tap, a sign-out ends both sides.
`test_next_sw.js`: `push` shows one alert; a tap with and without an open window. Each is red without its condition.

## 6. Build cut

| Slice | Owns (nobody else edits these) | Holds |
|---|---|---|
| L, first and alone | `v2/sync.js`, `v2/caps.js`, `test_v2_own_answers.js`, `test_next_caps.js` | `away:` in `markDirty()`; `Sync.mine`, `challanCheck`, `alertKey`, `alertsOn`, `alertsOff` (the last three in place of `subscribePush` and `pushTest`), every path written out as a literal; the cap. The route test is green only with part 4 of S, the cap test only with D |
| S, one builder, in this order: F1; F2; F4 and F3's one line; F5 | `sync_server.py`, the four new Python tests and the changed ones | Everything under "Server", each part on its own under an hour |
| A, F1 | `next/screens/jobcard.js`, `mywork.js`, `yard.js`, `next/sheets/workshop.js`, `test_next_jobcard.js`, `test_next_floor.js`, `test_next_s6.js` | Section 1 |
| B, F2 | `next/screens/inbox.js`, `test_next_away.js` | Section 2, and `n4IUnsafeTick` |
| C, F3 | `next/screens/me.js`, `next/sheets/mine.js`, `test_next_mine.js`, `test_next_counter.js` | Section 3, and the tick |
| D, F4 | `next/screens/fleet.js`, `next/sheets/challan.js`, `test_next_challan.js`, `test_next_owner.js` | Section 4 |
| E, F5 | `next/screens/profile.js`, `next/session.js`, `next/sheets/alerts.js`, `next/sw.js` (the two handlers), `test_next_alerts.js`, `test_next_sw.js` | Section 5; `WHY`; an `away:` row named "Inbox" in "Not sent"; in `signOut()` also `NextMine.forget()`, guarded |
| Z, last and alone | The shared lines, and `v2-contract.md` 4.4 and 4.7 | Joining, then a run in the browser with two phones |

After L, the slices S, A, B, C, D and E run side by side. The shared lines are added by Z when the others are done:
`next/index.html` and `SHELL` in `next/sw.js` get `sheets/mine.js`, `sheets/challan.js` and `sheets/alerts.js`, in this
order, before `desk.js`; `next/sheets/adoption.js` gets `adPl_jobRework`, `adPl_inboxAway`, `adPl_myReviews` and
`adPl_myNotes`, with the text of `rwTitle`, `awTitle`, `miReviews` and `miNotes`. Until then `test_next_s10.js` is red for
these four sheets. Words need no shared file: each slice registers its own. B leaves `test_next_owner.js` as it is, and it
has to stay green.
