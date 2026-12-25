# Saathi Next follow-up: assembly

Branch `sweep/follow`, not pushed. Assembled 25 Dec 2026.

## Slices

L, S, A and B (`sweep/fu-s`, `sweep/fu-ab`) and the small rules were on the branch at `275e4ac`. Joined here: C and D
(`sweep/fu-cd`), then E (`sweep/fu-e`), without conflicts. The diesel calendar was merged in after the join.

## Seams, and how each was checked

`test_next_follow_up_browser.js` walks all of them against the real server on two phones. Each of its ten steps was seen
red with the thing it covers broken.

| Seam | Step |
|---|---|
| Send-back entry from the card to the server; new photos, hours and count on the way back | 1, 2 |
| `away:` rows between two logins; day reached, matter worse; the server's refusal | 3 to 6 |
| `/my/reviews` and the notes to the crew's sheets | 7 |
| `/challans` to the bus sheet and Money; 403 for a supervisor | 8 |
| `/push/subscribe`, the alert the server builds, the tap, `/push/unsubscribe` | 9, 10 |

Shared lines: `index.html`, `SHELL`, four `adPl_` labels, change log words, contract 4.4, 4.7 and the route table. The
one stand-in left by a builder (the alerts suite naming its own file) is gone.

## Mended at the join

- A tapped alert with a sheet open said to look in the Inbox. It now says that it opens when this is closed, and does,
  once, the latest only; a sign-out forgets it. At the desk a pane with nothing typed is replaced.
- "1 days left" (the crew's page and the paper view). Money now matches a padded plate to the bus record.
- "Inbox" in Latin letters in a Hindi sentence. The change log named a paper by its code.

One check changed with its rule: `test_next_alerts.js` 24.

## Checks

105 named suites, 105 pass (67 without a browser together, 38 browser suites two at a time). The three floor scripts pass.
**`scripts/predeploy-gate.sh` was not run to any effect:** it needs the gstack browser, which this machine lacks, and it
then skips and allows.

## Numbers

The UX document promised none. Nothing was measured here. Builder S's figures (SQLite, made-up data, not re-measured):
job sent back reads 3 rows 2.3 KB, writes 1.9 KB; row put away reads 1 row, writes 603 bytes; held challan answer 2 rows
0.9 KB; alert to six phones 16 rows 7.7 KB; a crew member's weekly notes 76 KB (was 5.3 MB).

## Still open

- No alert was delivered to a real phone and the real challan service was not called. Without `VAPID_PRIVATE_KEY` on the
  server nothing is sent. After the deploy nobody gets alerts until they switch them on again.
- Not tried on Chrome 109.
- From builder A: a legacy `startedAt` is not emptied when a job is sent back.

## Mended after the join (25 Dec, beside the check)

- "Put away" says what each row is about: one bus can have two.
- A driver's report names its part in the reader's language, and one of today says today, not "0 days ago".
- Money and the Inbox take one challan result per bus: an old one under another spelling of the plate made a second row.
- `/agent/coaching` covers long numbers in the notes, as the crew's own page does.

## Mended after the check (25 Dec)

- A send-back was lost when the same phone, with no signal, closed the job again before it had gone; and a start, a
  finish or a closing made before its person had heard of a send-back counted for the next repair. Rule 10 of the UI
  file's section 1: how often a copy says the job was sent back says which repair it is about, on the server and on the
  phone. `test_rework.py`, `test_v2_pullapply.js`, `test_sent_back.js`; 585 random days with nothing lost.
- A passenger's number written with a dot, a stroke, a comma, brackets or a long dash reached the crew member.
- A crew member's reviews page read every review there is; it reads those of the 90 days it shows (3.7 to 1.8 MB with
  4,000 invented reviews).
- A supervisor could put away the row about the parts they took themselves.
- **Going back:** the version before sends the put-away rows to every login, on no screen. Before it goes back the owner
  runs `DELETE FROM records WHERE store='meta' AND id LIKE 'away:%';`.
