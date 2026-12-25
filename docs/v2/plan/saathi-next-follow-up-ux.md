# Saathi Next follow-up: five things left over (UX)

Slug: `saathi-next-follow-up`. Stage 1 of the pipeline (`docs/v2/PIPELINE.md`). Stage 2, `saathi-next-follow-up-ui.md`,
has the exact words, the server rules and the tests. Code read at `76fe105`. What is said about the code comes from
reading it. Nothing was run.

Every point adds to a screen that exists. No role gains a tab, and no phone gets a new database version. The rules of
`saathi-next-parity-ux.md` hold: one place for one thing, detail in a sheet, figures with their time, Hindi first-class.
"Owner" and "supervisor" below are roles in the app.

## F1. A poor repair goes back

- **Who.** The owner and the supervisors send a job back. Its mechanics see it.
- **Today.** A closed job can only be signed off. The mechanics' figures still read a count of jobs sent back, which the
  first app raises, but nothing in Saathi Next raises it.
- **What changes.** A closed or signed-off job card gets one row, "Send back, work not right". It asks what is not
  right and does not go without an answer. The job is open again for the same mechanics, under "Up next". The card, My
  work and the Yard say "Sent back", by whom and why. It counts once, against the mechanics who were on it.
- **What stays.** The photos, parts, notes and hours of the first repair. The closing, the sign-off and the times come
  off and are kept in the card's history. Closing again needs two new after photos and then a second person's sign-off.
- **Not done.** No list of ready reasons, no undo, no new rule for how a score is worked out, and no sending back from
  the Inbox row (it leads to the card).

## F2. Put an Inbox row away for 7 days

- **Who.** The owner and the supervisors, the only ones with an Inbox.
- **Today.** A row stays until the thing behind it is settled, also when everybody knows that it waits for next week.
- **What changes.** The row's sheet gets "Put away for 7 days". The row leaves the list and every count, for everybody
  with an Inbox. The last line of the Inbox, "Put away (3)", shows what was put away, by whom and until when. Any of
  them can bring a row back.
- **It comes back by itself** after 7 days, or earlier when the thing behind it gets worse: one more breakdown, a larger
  fine, a paper that runs out. The UI file says it for each kind of row.
- **Never.** A gate check waiting for a decision and a driver's report cannot be put away. The row is not there, and the
  server refuses it. A supervisor does not put away the row about the parts they took themselves; the owner may.
- **Not done.** No choice of days, no reason asked, no putting away of a whole kind, nothing new in the older apps.

## F3. A crew member's own pages

- **Who.** Drivers and conductors, on the page they already have.
- **Today.** They see check-in, their bus, their week and their reports. The server can answer with their own reviews
  and approved weekly notes, but Saathi Next never asks. The dates of their papers are on the phone and not shown.
- **What changes.** "Your papers" shows when the licence, the police check and the medical run out. "What passengers
  said" lists their own reviews of the last 90 days. "Notes for you" has their own approved notes, the last six at most.
- **Nobody else.** No passenger's name, seat or booking number is sent to them, and no phone number is shown: one typed
  into a review or a note is covered. A name that a passenger typed into the words cannot be found, and stays.
- **No signal.** The page says so. What it showed last stays until they sign out or close the app. It is not saved.
- **Not done.** No average or rank, no answering a review, no changing a paper, no word on whose fault a review is.

## F4. Check a bus's challans now

- **Who.** The owner alone asks for a check. The supervisors go on seeing the last result.
- **Today.** The bus sheet shows the open challans of a bus and nothing else: not when they were checked, nor that a bus
  never was. Nobody can ask for a check there, and the server would let a supervisor spend a credit.
- **What changes.** The Challans group is always there for those who may see challans, with the time of the last check.
  The owner gets "Check now", one bus at a time, with its cost. A second question comes before a credit is spent.
- **Checked in the last 24 hours.** The question says so first. Checking again is possible, and costs again.
- **While it runs.** "Checking", for up to a minute. The sheet can be closed. No credits left, service down, no signal
  and no answer each have their own sentence, and the last result stays.
- **Not done.** No check of all buses, no check by itself, no paying of a challan.

## F5. Alerts on the phone, for two things

- **Who.** The owner, and a supervisor who is on shift.
- **Today.** The server sends alerts, in English, to every phone of an owner or a supervisor that said yes in the first
  app, on shift or not. Saathi Next has no switch for them and no way to show one.
- **What changes.** Profile gets "Alerts on this phone", off until it is tapped. The browser asks its own question only
  after that tap. The row says what to do when the browser blocks alerts or cannot show them.
- **The two.** A gate check waits for a decision or is held; a bus is reported not safe to drive. At any hour, in the
  person's language, with the bus number and nobody's name. One event gives one alert. A tap opens it.
- **The crew's report form** gets one tick, "The bus is not safe to drive". Today a driver can only write it as text.
- **Ending.** Signing out ends them on that phone. So does a new PIN, until the same person signs in there again.
- **Not done.** No alert for anything else: those for night movement and the Monday summary end. No quiet hours.

## Chosen

- F1: A job sent back waits under "Up next", and the mechanic presses "I have started" again. The first start and finish are kept in the card's history.
- F1: The count stays with the mechanics who were on the job when it was sent back, also when somebody else repairs it again.
- F1: The person who closed a job may also send it back. Only signing off needs a second person.
- F1: When two people send the same job back at the same time, the first stands and counts once. The second one's reason is not kept.
- F1: A storekeeper's or a mechanic's old copy of a card no longer opens a closed job. Today it can, unless the job is signed off. The first app sends whole cards, and an old one of those still opens a job that was never sent back.
- F1: What a person did before their phone had heard that the job was sent back is of the repair before: a start, a finish, a closing or a sign-off then changes nothing, and the note, the hours and the photos stay. Nobody is told so in words: the job says who sent it back, when and why.
- F1: An outside job that was sent back can be closed again on the bill it has. New after photos are asked only for a repair done in the garage.
- F2: What was put away is kept in the settings store (`meta`), which every phone already has, one small row each. Only the owner and the supervisors receive these rows.
- F2: Every open driver's report counts as a bus reported unsafe here, as the Inbox already groups them. So none of them can be put away.
- F2: The 7 days run from when the server hears of it. When two people press at the same time, the later one stands.
- F3: The papers shown are the three that have an end date on the crew record: licence, police check, medical.
- F3: They see all their own reviews, also one that the server reads as somebody else's fault. That reading is not shown.
- F4: A bus checked in the last 24 hours can be checked again, after a question that says so. It is not blocked.
- F4: A lost answer is never paid for twice. The next press gets the check that went through.
- F5: On shift means that the newest attendance record is a check-in less than 16 hours old, so a night shift past midnight counts.
- F5: Reported not safe means the new tick or, without the tick, the server's own reading of the report. That reading exists and is started every ten minutes. One report gives one alert.
- F5: Nobody is alerted about their own act: not the person who ran the check, and not the one who held the bus.
- F5: A phone that said yes in the first app has to be switched on once in Saathi Next. Until then it gets nothing.
- F5: A session that ran out does not end the alerts. Signing out, a new PIN, a removed login or a changed role does.
