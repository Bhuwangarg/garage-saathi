# Saathi design (from scratch) — UX

Owner sign-off: the clickable canvas, "I love this" (6 Dec 2026), and "Design all of it and complete the work".
Canvas: https://claude.ai/artifact/XQQMLuKvqfYrZt2o1sHwPa (artboards listed below). UI spec: `saathi-design-ui.md`.

## What changes and what does not

This is a visual and structural redesign. **No job is added or dropped, no capability moves between roles, no
record changes shape.** Every screen keeps its data, its rules (the Today cap of four blocks, counts that reach
zero, rows a person may not act on are not drawn) and its actions. What changes is how each screen reads:

1. One idea per screen, said by its hero. Each front door opens with the one figure or action the role came for
   (owner: running cost; supervisor: buses in the yard; mechanic: the job in hand; store: Issue a part; driver:
   check in), then the list behind it.
2. Grouped lists on a grey page. Lists sit in white rounded groups with their heading outside, in the iOS
   "inset grouped" way, so the page reads as a few blocks instead of a column of bordered boxes.
3. A large title that shrinks the chrome. Each screen's name is a 34px title with the date or context above it;
   the top bar holds only Back and one trailing action.
4. A floating tab bar. At most five tabs in a glass capsule above the content; More holds the rest.
5. Sheets for every task. A job card, a new part request, a check-in: all slide up as a sheet with a grabber and
   one primary button at the bottom.
6. The office desk is a split view: sidebar, list, detail, as the canvas Desk artboard.

## Screens, by role (each traces to the canvas artboard that specifies it)

| Role | Front door | Screens | Canvas artboard |
|---|---|---|---|
| everyone | Sign in | sign in (who are you, PIN) | Main |
| owner | Today | Today, Attention (Inbox), Money, Buses, Bus, People, Fuel, Reviews, Me | OwnerToday, Inbox, Money, Buses, Bus, People, Fuel, Reviews |
| supervisor | Today (yard) | Today, Jobs, job card, Gate, Duty, Buses, Me | Yard, JobCard, Duty, Buses |
| crew manager | Today | Duty, People, Reviews, Me | Duty, People, Reviews |
| office | Today | desk split view over Attention, Money, Buses, People, Reviews | Desk |
| store | Store (counter) | Store, Me | Store |
| mechanic | Today (my job) | job card, Me | Mechanic, JobCard |
| driver / conductor | Me | Me (check in), Fuel | Driver |

## Dropped

Nothing. Copy is shortened where the canvas shows a shorter line for the same meaning; every rule a sentence
carried (for example "these six add up to the total") stays reachable.

## Done when

Every screen above renders in the new grammar for its role at 360, 1024 and 1366 px, in English and Hindi, and
the layout sweep finds no overlap, cut name or hidden tab.
