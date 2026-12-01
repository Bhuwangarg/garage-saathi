# Round 6b: the office login, and each person's reviews (UI spec, short)

Builds to `round6b-office-reviews-ux.md`. The floor holds: Chrome 109, no framework, no emoji in rendered strings.

## The server's answer: `GET /crew/reviews`, asked at `/v2/data/crew/reviews` through `v2/sync.js`

```
{ asOf, days: 90,
  rule: { minReviews: 10, below: 60 },
  fleet: { n7, n30, avg30, low30 },                          // every review, traced or not
  reviews: [ { id, stars, comment, tags, source, dest,         // newest journey first
               regNo, busId, confidence,                       // "high" | "medium" | "conflict" | "none"
               crew: [ { crewId, role, vias } ],               // vias: "gate" | "duty" | "redpro" | "its"
               date?,                                          // the journey's day, "YYYY-MM-DD", for every login
               ai? } ],                                        // Claude's reading: faults, topics, en, hi
  crew: { <crewId>: { n7, n30, n90, low30, counted, avg, score, needsTalk, ids: [review ids, newest first] } } }
```

401 without a session, 403 for a login without `crewPerf`. `Cache-Control: no-store`, like every answer under
`/v2/data/`. `Sync.crewReviews()` returns `{ ok, body }`, `{ offline: true }` or `{ failed: status }`; nothing is written
to IndexedDB. One page-wide holder, `v2/crewrv.js` (`CrewRv.get(force)`, `CrewRv.state()`), asks at most once a minute
unless pressed, and Today, People and Reviews read it. When an answer arrives, the screen showing is drawn again by the
frame's own background redraw (`Boot.redraw`), which waits while somebody is typing in it (round 6b returned, point 2).

`date` is the day of the journey, sent to all four logins alike: a review with no journey time the server can read has
none. The office is sent the day as the other three are, because its own copy of every review already carries the
journey's date and time (`boardAt`, `doj`), as the live server sends them, and the old app's office screens are worked
out from them (round 6b returned, point 1; DECISIONS.md section 18 stays the owner's question).

## Today, the office's home

- **Needs a talk:** one row per person the answer marks, lowest score first (a tie: more 1 or 2 star reviews first):
  the name (and the face when the device holds one), under it "{n} reviews in 90 days · {low} with 1 or 2 stars in
  30", and the score as the row's figure. At a desk the row is one line, so the count follows the name on it. A press
  opens that person. "See all" opens People. Empty: "Nobody needs a talk".
- **States:** on its way: skeleton. No connection: "Needs a connection" and nothing else. Failed: the error with Retry,
  and Retry asks again (`CrewRv.get(true)`).
- **The office's figures** (the KPI row) come from `fleet`: reviews in 30 days, the average, 1 or 2 stars in 30 days.

## People

- **A row:** the face (a small round picture) where the record holds one, the old app's `crewFace`: the joining
  photo `photo`, else the Photograph document `docs.photo.photo`; a PDF is not a face. A `data:` picture shows. A login
  that is not sent the picture today gets none now (the server's redaction is unchanged). No face: the person mark, as
  now.
- **A person's page:** the face in the header. **Their reviews** replaces "Reviews are traced on the server": "{n}
  reviews in the last 90 days" and one row per review, newest first: the stars as a figure, the passenger's words (the
  whole text), and under them the bus, how it was traced ("Gate check", "Duty board", "redBus name", "ITS driver")
  and the day of the journey. "See them in Reviews" opens Reviews filtered to this person.
- **The score's reviews part:** "{counted} reviews count · average {avg}", the passenger score as its 0 to 100
  contribution. Under 10: "Fewer than 10 reviews count", the dash, and the score says it was worked out from fewer parts.
- **The conversation log:** each note's text in full, wrapping, never cut to one line.

## Reviews

- **A row:** the stars, the day of the journey (the dash when it cannot be read), the bus number, the crew's names, and
  the first words of what was said (one line, cut with an ellipsis). Untraced: "Nobody traced yet". A disagreement:
  "The sources disagree".
- **Every review reachable:** the list is drawn a window at a time as it scrolls, over all of them; the count line says
  how many.
- **Search:** by bus number, crew name or a word of the review. A search box keeps its words, its cursor and the rows it
  found while the server's answer arrives; People's "Find a person" keeps them through every redraw of the same
  arrival (round 6b returned, point 2).
- **Filtered to one person** (from their page): only that person's reviews of the last 90 days, the count the same as
  on their page and on the office's home.
- **An opened review:** "Bus {reg}" by its number, never an internal id. **Write what was said** is offered when the
  review traces to somebody; with two people, the sheet asks which. Saved notes about this review are listed under it.
- **Owner and supervisor, untraced review:** "Look up in ITS". While asking: "Asking ITS...". Then the review shows the
  crew ITS found, or "ITS had nothing for this booking." The booking's reference is read on their device only to be
  sent to our server, never drawn. "Ask Claude to read this" is theirs too: the server refuses anybody else, and the
  old app offered both only to them (`aiReviewsCard`, `itsCard`: `can(role, 'dashboard')`).
- **Every review reachable:** the window draws the rows inside the scroll box and leaves the box where it is, and a
  redraw (a sync tick, a tab) puts the box back where the reader left it. Measured before: the list jumped to its
  top on every window move, so 202 of 251 reviews never came into view.
- **A note** is the old app's crew note (`saveCrewNote`: kind, text, the score as it stood) plus `reviewId`, the
  review it is about: a note is written once and never rewritten, so no older device can drop the field.

## Words (new), with Hindi

From `hindi/HINDI-WORDS.md` where the word is there: crew = स्टाफ़, review = रिव्यू, bus = बस, needs a talk = बात करनी है
(the glossary's draft for `cardNeedsTalk`). The rest are drafts for the owner, listed in `ROUND-6B-FIXES.md`.
