# Saathi Next follow-up: assembly

Branch `sweep/follow`, not pushed. Assembled 25 Dec 2026.

## Slices

L, S, A and B (`sweep/fu-s`, `sweep/fu-ab`) and the small rules were on the branch at `275e4ac`. Joined here: C and D
(`sweep/fu-cd`), then E (`sweep/fu-e`), without conflicts. The diesel calendar's repair is not in yet.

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
- "Put away" lists a row by its title only, as planned: two rows of one bus read alike.
- A driver's report names its part in English on a Hindi Inbox ("Brakes").
- From reading the code, not tried: Money lists a bus twice if an old result under the short plate still has challans.
- From builder A: a legacy `startedAt` is not emptied when a job is sent back.
- From builder S, seen and not tested: `/agent/coaching` sends long numbers in Hindi notes uncovered.
