# Saathi Next — a new app, from scratch (UX)

Slug: `saathi-next`. Stage 1 of the pipeline. UI spec: `saathi-next-ui.md`.

## Why this exists

Round 4 (`saathi-design-ux.md`) said "no structural change": it kept v2's six tabs, its screens, its sign-in and its
copy, and restyled them. The owner's verdict on the preview (7 Dec 2026): *"You just made the buttons Apple style,
didn't change the layout or anything, or the style, or the way it interprets, or the UX of the app. Even the login
is same... I asked for a full product which is built the way Apple would build it, from scratch. The login flow, the
app flow should be like that."*

The canvas he approved (`canvas-r3/*.html`, https://claude.ai/artifact/XQQMLuKvqfYrZt2o1sHwPa, "I love this", 6 Dec)
already proposed a different product: role-first sign-in, an owner with three places, a supervisor who opens on the
yard. This doc makes that product real and finishes what the canvas left out.

**Rule for every later stage: nothing from `v2/screens/*.js` or `v2/ui/*.css` is restyled or reused as a view.**
The new app lives in its own folder (`next/`) with its own shell, its own components and its own screens. It reuses
only the layers under the views: the local database and sync (`v2/db.js`, `v2/sync.js`, `v2/pullapply.js`,
`v2/cache.js`), permissions (`v2/caps.js` PERMS, not its NAV_SLOTS), formatting and money rules (`v2/fmt.js`,
`v2/cost.js`, `v2/odo.js`, `v2/seats.js`, `v2/history.js`, `v2/night.js`, `v2/crewrv.js`, `v2/outside.js`), and
the server API. Business rules a v2 screen holds inline are moved into a shared module or re-implemented, never
copied with the markup.

## How Apple would build it: the principles, made checkable

1. **One place, one question.** Every screen answers one question in its title. If a screen needs a paragraph to
   explain itself, the screen is wrong. On-screen explanatory sentences are banned; a footnote under a group (13px,
   grey, one line) is the most a screen may say about itself.
2. **Fewer places.** No role has more than four tabs. No "More" tab exists. Mechanic, store-at-counter and driver
   have no tab bar at all: one screen, everything as sheets from it.
3. **You, not a menu.** Your profile (attendance, language, sign out) is your avatar in the top-right of every
   home screen, opening a sheet. It is never a tab.
4. **Detail is a sheet.** Opening a bus, a job card, a person, a request slides up a sheet over where you were.
   Closing it puts you back exactly where you were, scrolled where you were.
5. **Search is everywhere.** Every home has a search field under the large title (pull down on a phone). It finds
   buses, people, parts and job cards in one list, grouped.
6. **Motion explains.** Things move from where they came from: a sheet rises from the row you tapped, sign-in
   "unlocks" into the home, a wrong PIN shakes. Nothing animates for decoration.
7. **Numbers carry their time.** Every figure says when it was last true ("4 min ago").
8. **Hindi is a first-class language**, not a translation: every string through the word table, layouts checked
   in both.

## Sign-in: the lock screen, not a login form

Today's sign-in is a form listing every account. The new one works like unlocking an iPhone.

**A. First time on this device** (no one has signed in here before)
1. *Welcome*: the app icon, "Garage Saathi", "Mahalaxmi Travels" under it, one button "Get started". Language is a
   small "English / हिन्दी" toggle at the top-right, remembered.
2. *Who are you?*: a large title, a search field, then people as round avatars (initials on a colour derived from
   the name) in a grid of four across, grouped by role with the role as a small heading: Owner, Supervisors, Store,
   Mechanics, Drivers and conductors, Office. With 100+ people the search field is focused-ready and filters as you
   type (Hindi names too).
3. Tap your face: the avatar flies up to the top and the *passcode* view forms under it (see C).

**B. This device has been used before**
1. Opens straight on the passcode view for the last person who signed in here: their avatar, "Welcome back, Vajid".
2. Below the keypad: "Not Vajid?" which shows the people who have used this device (up to six faces) and
   "Someone else" which goes to A.2. A shared office PC therefore shows its few regulars as faces.

**C. The passcode view**
- Four dots, an iPhone-style round keypad (1-9, 0, delete). Physical keyboard digits work on the desk.
- The fourth digit submits by itself; there is no Sign in button.
- Wrong PIN: the dots shake (300ms) and clear, the phone vibrates where it can, and the line under the dots says
  "Wrong passcode" in red for two seconds. After the server's lockout, "Try again in N minutes" replaces the keypad.
- Right PIN: the passcode view scales down and fades while the home scales up from 96% (an unlock, 250ms).
- Offline with a cached login: the same view works offline exactly as v2's cached sign-in does today.
- A published demo PIN on a live server: refused as v2 refuses it, with "This passcode has to be changed. Ask the
  owner." No setting a PIN here (minting PINs is the owner's, via People).

**D. Signing out** is in your profile sheet. It returns to B for you, so the next person taps "Not Vajid?".

## The app, by role

Each role's home is named by what that person is there to do. Tabs are listed in order. "Sheet" means it opens
over the current screen.

### Owner: three places
| Tab | Question it answers | What is on it |
|---|---|---|
| **Today** | "How is the business doing?" | Running cost hero (30 days, trend bars, vs last month) opens Money; four tiles (Buses on road, In the workshop, Owed to suppliers, Diesel this week); "Waiting for you" (top 3 from Inbox, See all); "This week, in a sentence" (the AI summary, one paragraph, the only prose allowed). |
| **Inbox** | "What needs my decision?" | One list, worst first, filter chips (All, Safety, Money, Papers, Waiting). Each row: coloured icon, what, which bus, how long. Tap = sheet with the decision buttons (approve, assign, dismiss). Swipe left on a phone to dismiss. Replaces Attention. "Ask about the business" moves here as the search field: typing a question asks the AI. |
| **Money** | "Where does the money go?" | Period segmented control (Month, Last month, 3 months, Year). Total, one stacked bar, then the six categories as rows with share and amount; tap a category = sheet listing its entries. Cost per km per bus as a ranked list. Owed to suppliers. |
| **Fleet** | "What do I have?" | Segmented: Buses, People, Fuel, Reviews. Buses: searchable list with status dots; tap = bus sheet (canvas One bus). People: crew list, tap = person sheet (logins and PINs live here, owner/supervisor only). Fuel: fills and tyres. Reviews: redBus reviews traced to crew. |

Profile sheet (avatar): attendance check in/out, language, who opened what (adoption), import from Excel, garage
setup, sign out.

### Supervisor: the yard
| Tab | Question | What is on it |
|---|---|---|
| **Yard** | "What is standing and why?" | Hero: buses in the workshop now. List of open job cards, oldest first, each row: bus number, fault, mechanic, days standing, coloured by age. Big "+ New job card" button (sheet). Segmented: In the yard, Away (outside work), Done today. Tap = job card sheet. |
| **Tonight** | "Who and what leaves tonight?" | The duty board (canvas Duty) and the gate: buses going out tonight, crew assigned, gate check status; tap a bus = gate check sheet. |
| **Inbox** | "What needs me?" | Same as the owner's, scoped by caps. |
| **Fleet** | "What do I have?" | Buses, People, Fuel (same as owner, scoped by caps; no Money). |

### Mechanic: one screen, "My work"
No tab bar. Large title "My work", avatar top-right. Hero card: the job in hand (bus, fault, started when) with two
big buttons: "Need a part" (request sheet) and "Done" (finish sheet with note and photo). Below: "Next" (jobs
assigned to me) and "Done today". Tap a job = job card sheet.

### Store: one screen, "Counter"
No tab bar. Large title "Counter". Two big tiles: "Issue a part" and "Stock arrived" (photograph the bill). Then
"Waiting at the counter" (part requests, oldest first; tap = issue sheet). Search field finds any part; tap = part
sheet with pieces, history and count. Counts and bills are rows at the bottom ("Count a shelf", "Bills").

### Driver and conductor: one screen, "Me"
No tab bar. Large title is the person's name. Hero: "Check in" (one huge button; after check-in it becomes the
time and "Check out"). Then "Your bus tonight" (number, route, departure), "Report a problem" (sheet: what, photo,
send), "Add fuel" (for drivers who fill), "Your attendance" (last 7 days).

### Crew manager: two places
**Tonight** (duty board, assign crew to buses) and **People** (crew bank, documents, reviews as a section of a
person). Fuel entry is a button on Tonight, because the crew manager is at the pump.

### Office: the desk
The office uses a PC. The desk is a Mac-style three-pane window (canvas Office desk): sidebar (Inbox, Money,
Fleet, People, Reviews, with counts), list, detail. Sheets become the detail pane. Same split view for the owner
and supervisor when the window is 1280px or wider; below that the phone layout is used as is.

## What is dropped or moved, from v2

| v2 place | Where it goes | Why |
|---|---|---|
| Today (per role, blocks) | Owner Today keeps the hero idea; every other role's Today is its single home above | One home per role |
| Attention | Inbox | Same job, clearer name |
| Jobs tab (Open, Completed, Away, Mechanic workload) | Supervisor Yard (segments); workload is a row group on Yard | The supervisor's job is the yard |
| Store tabs (Catalogue, Pieces, Requests, Bills, Counts) | Counter (requests first), search for parts, rows for counts and bills | The counter is what the store person does all day |
| More tab | Gone | Apple has no More tab in apps of this size |
| Me tab | Profile sheet from the avatar (except driver/conductor, whose home is Me) | You are not a destination |
| Gate screen | Supervisor Tonight | The gate is about tonight's departures |
| Explanatory sentences on screens ("Search is the quickest way through 2,407 parts", "This takes up to a minute") | Removed | Principle 1 |

No capability is lost: every PERMS entry a role holds today is reachable from the new structure. The builder checks
this with a test that walks `Caps.PERMS` and asserts each role's capabilities each have a control in the new app.

## Done when

- The preview opens on the new sign-in (A/B/C above) and each of the seven roles lands on the home above.
- Side by side with the canvas artboards, each screen matches its artboard's structure.
- Every v2 capability a role holds has a reachable control (the PERMS walk test).
- Phone 360/390 px, desk 1366 px, English and Hindi: no overlap or cut text.
- Chrome 109 floor holds (`scripts/check-css-floor.sh`), and `v2/` is unchanged by this work.
