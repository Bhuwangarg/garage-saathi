# Round 6b: the office login, and each person's reviews (UX, short)

The audit's round 6b order (`evidence/round6b-check/ORDER.md`; REPORT.md E4, D16, group G rows 14, 16, 19). Where the
old app did a thing, its behaviour is the requirement.

## Who and why

The office is one of the four logins that sign in every day. The owner asked for it on 22 Oct as a login that "just
shows drivers and conductor performance with reviews", then said "in office login I cannot see reviews in computer"
(1 Nov) and "section is there but no reviews" (9 Nov). Today its home is a red cross ("Needs a talk — this list could
not be read on this device") with a Retry that does nothing; every person's page says "Reviews are traced on the
server"; the Reviews list shows stars and a date per row and stops at 200.

The new app never traced a review to the crew: the trace needs a store the office and the crew manager are not sent
(the ITS matches reach the owner and the supervisor only; the office holds the duty log and the gate checks only
through the old app's compatibility rows, which go at the cutover), so each login would get its own answer for one
person. The server already traces
(`crew_trace.index_by_crew`, for `/my/reviews`). So the server answers, once, the same for everybody who may see it.

## What each person does

- **The office, at the desk, first thing:** opens the app. The home lists who needs a talk, by name, lowest figure
  first, each with the figure and how many reviews it stands on. A press opens that person.
- **On a person's page:** their reviews, newest first: the stars, the passenger's words, the bus, and how the review
  was traced (gate check, duty board, redBus name, ITS driver). The score's reviews part is filled from the same answer.
  The person's face, where the old app shows one. The conversation log, each note in full.
- **After a talk:** writes what was said, from the person's page or from the review. It shows at once, on the review
  and on the person's page, and still after a reload.
- **On Reviews:** every review can be reached. Each row names the bus, the crew and the first words. The search box
  finds by bus, name or word. An opened review names the bus by its number.
- **The owner and the supervisor, on a review that traces to nobody:** "Look up in ITS". The row then names the crew
  ITS found, or says plainly that ITS had nothing. "Ask Claude to read this" works as before.
- **The owner:** sees the same figures for the same person as the office.

## The rules

1. **One answer, worked out on the server.** For every review it holds: the bus, the crew and how they were found,
   and the stars and words. Per crew member, over the last 90 days: how many reviews (all of them in the last 7, 30
   and 90 days), how many with 1 or 2 stars in the last 30, the average and the passenger score of the ones that
   count, and whether they need a talk. The screens draw what was sent; they work nothing out again.
2. **Needs a talk, written once.** A crew member needs a talk when at least 10 of their reviews from the last 90 days
   count against them and their passenger score is below 60. A review counts against a driver unless Claude's reading
   of it puts the fault somewhere else (the bus, the office, redBus, the passenger, or the conductor alone); the same
   for a conductor. The passenger score is the average stars of the reviews that count, turned into 0 to 100:
   (average − 1) ÷ 4 × 100, rounded. Both are the old app's own (`RV_MIN_SAMPLE`, `rvCountsFor`, `overallFrom`, app.js).
   The old app blended a conduct figure (incidents and GPS events) into the same list; GPS events are not this round's
   (D9), so this figure is the passenger half alone, and the owner's note says so.
3. **Who receives it.** The four logins that read crew performance: owner, supervisor, crew manager, office. The
   driver, the conductor, the mechanic and the store are refused: `/my/reviews` stays a crew member's only way to their
   own.
4. **Nothing wider than today.** What was said and about which trip, never who said it: no PNR, ticket number, seat,
   fare or amount, for anybody; a long number in the words (a phone) is masked.
5. **The journey date, for the office: exactly what it is sent today.** The live server sends the office each review's
   journey date and time (`boardAt`, `doj`) in the records it pulls, and has since 4 and 5 Nov (`0c221c3`, `d26fa65`;
   the comment at `FIELD_REDACT` in `v2_perms.py`); the old app's office home and Reviews are worked out from them, and
   read "—" and zero without them. This round changes nothing in what those records carry, and this answer gives the
   office the day of the journey, as it gives the other three. Every row shows its day. Whether the office should be
   sent the journey's date at all is the owner's question (DECISIONS.md §18); while the old app is live, taking it
   away blanks the old app's office screens. (Round 6b first took the date off the office behind a setting, off; the
   audit's hand check found the old app's office screens blank on that server, and sent it back.)
6. **Not kept on the device.** The answer lives in the page's memory only. With no connection the screens say "Needs a
   connection"; while it is on its way, a skeleton; if the request really failed, the error with a Retry that asks
   again. Nothing reads as zero. **And it never takes anything from a person who is typing:** when it arrives, the
   screen is drawn again the frame's own way, which waits for the box to let go; the words, the cursor and the rows a
   search found stay, and an open sheet being typed in is not touched.
7. **A note says who it is about.** "Write what was said" is offered on a review that traces to somebody; with two
   people on that trip, the writer picks one. The note carries the review, so the review shows it.

## Not in this round

Conduct (incidents, GPS events) in the needs-a-talk figure; complaints on a person's page; a review's own dispute flow.
