FIX FIRST. On the office's floor the hazri renders, parses and stays within its CSS and syntax rules. But a mark made with no signal does not survive a power cut, and two speed budgets are missed by more than the handover says.

# Crew hazri: review, the floor

**Stage 5 of `docs/v2/PIPELINE.md`. Slug: `crew-hazri`. One lens: Chrome 109 on a Core 2 Duo.**
Reviewed 2026-12-27 at `894f63b` on `claude/project-thread-knaref`. Read against `crew-hazri-ux.md`, `crew-hazri-ui.md`
(section 15: budgets and method), `crew-hazri-contract.md` and `crew-hazri-assembly.md` (6.1 and 7).

Read-only on source. Every check I broke was broken in a throwaway copy made with `git archive HEAD` in the session
scratchpad and then restored. `git status` in the repo was clean before this file was written, and `HEAD` did not move.
Every server was the repo's own `sync_server.py`, started by `v2_browser_kit.js` on a port the system picked, with an
invented fixture. Production was not touched. All browser runs used Chrome 109.0.5414.119 (`/tmp/c109/chrome109`) on a
4-core Xeon at 2.10 GHz. The CPU was slowed 6x as the stand-in for a Core 2 Duo. **None of these figures comes from an
office PC.** Load is printed beside each figure: 0.2 to 1.5 for every one used below, except where a figure is marked
otherwise.

My scripts and logs are in `/tmp/claude-0/-home-user/0838ea12-bdbd-5caf-b888-e77b69fd450c/scratchpad/floor-review/`
(the measures are in `m/`; none is committed).

---

## Findings, by cost to the business

### the-floor-1 (must-fix): a mark made with no signal is never sent if the power goes within about half a minute

**Where.** `v2/sync.js:2083` (`markDirty` writes the outbox list to localStorage, after the record has landed) and
`v2/sync.js:469` (at start the outbox is read only from localStorage). The hazri's writes reach it through
`next/sheets/hazri.js:1050` (`put`, via `ctx.write` and then `DB.put`, `v2/db.js:741-742`).

**The case, constructed six times out of six.** The crew manager, signed in, with no signal
(`Network.emulateNetworkConditions offline`), marks a man Absent for tonight through the app's own
`NextHazri.write`. The record is in IndexedDB and the key `hazri|<id>` is in `v2Outbox`. Then every Chrome process is
killed at once (SIGKILL to the process group: nothing is flushed, as when the mains go). Chrome is started again on the
same profile, with signal. First a plain page of the same origin reads the profile before any of the app runs. Then the
app runs.

| Cut after the mark | IndexedDB on disk | `v2Outbox` on disk | Server, 40 s after restart with signal |
|---|---|---|---|
| 1 s, 4 s (three runs), 10 s, 30 s, offline | the mark, whole | **not listed** | **nothing** |
| 60 s, 120 s, offline | the mark | listed | stored |
| 4 s, offline, a **clean** browser close (control) | the mark | listed | stored |
| 0 s, signal on (inside the 600 ms push delay) | the mark | not listed | **nothing** |
| 1 s, signal on (already pushed) | the mark | not listed | stored |

After the restart, the crew manager's own device reads `NextHazri.markOf(S.cache, man, tonight) === 'absent'`. The server
holds no hazri entry for him. The device never sends the entry: it is not on the list, and the only start-time rebuild of
the list from records is `requeueUnsent` (`v2/sync.js:2909-2955`), which handles photos only. Nobody is told.

**The "half-written record" asked about.** No record was ever torn: IndexedDB held each mark whole in every run. The
half that is lost is the list that says the mark still has to be sent. Chrome 109 commits IndexedDB at once but holds
localStorage writes back (here, more than 30 s and less than 60 s). A second half exists for multi-night writes.
`putAll` (`hazri.js:1057`) is N separate `DB.put` transactions, so a cut part-way through "Leave until" or a
"which buses ran" answer leaves the first nights written and the rest not. That window is the time to the promise,
measured at 6x: 51 ms for 7 nights, 217 ms for 31 and 489 ms for 61.

**What it costs.** This is a payroll record that the person who made it sees as saved. His device shows the man Absent.
The server holds nothing, so nothing that reads the server has the mark either: the owner's device, the night the server
stores at 06:00, the month's Close and the salary CSV. Wherever the night would otherwise count him On duty, he is paid
for a night he did not come. Every hazri write goes through the same `put`, so a hand Leave or an answered item is cut
the same way. (I constructed the Absent case only.) The mechanism belongs to the v2 data layer and predates this branch,
but the hazri is where it costs money. The hazri also has a cheap, exact fix on its own side: every `hz-` entry the
server has accepted carries the server's `receivedAt`, and one made here does not (`hazri.js:1036-1047`). So at sign-in, local `hz-` entries with no `receivedAt` that are not on
the list can be listed again, as `requeueUnsent` does for photos. Making the multi-night writes one `DB.putMany`
transaction closes the second half.

**Not verified.** An Android phone whose Chrome is killed in the background is probably the commonest way to get this
cut, but I did not run Chrome on Android. A real power cut also loses what the OS had not written to disk. A kill
leaves that alone, so the table above is the kinder case.

### the-floor-2 (must-fix): B2 and B3 are missed by more than the handover says

**Where.** `next/sheets/hazrinight.js:185` (`nightSpec`, B2) and `next/sheets/hazripersonmonth.js:190` (`sheet`, B3).
The figures are in `docs/v2/plan/crew-hazri-assembly.md:268-269` and `:341-345`.

**The case.** `test_next_hazri_speed_browser.js`, unchanged: Chrome 109 at 6x, fastest of five after a warm-up, 164
crew, a year stored. Four runs: two in full, and two through B3 (`NEXTHZS_ONLY=B3`). Loads are printed by the suite.

| # | Budget | Assembly 6.1, after the speed commits | Mine: run 1 / 2 / 3 / 4 (load) |
|---|---|---|---|
| B2 phone, opened | 200 | 358.4 | 399.8 / 294.2 / 408.5 / 432.7 (1.0 / 1.5 / 0.5 / 0.4) |
| B2 phone, stepped | 200 | **272.0** | 383.3 / 362.3 / 343.0 / 403.1 |
| B2 desk, opened | 200 | 327.3 | 444.1 / 310.7 / 357.4 / 443.2 (0.9 / 1.4 / 0.5 / 0.4) |
| B2 desk, stepped | 200 | 370.2 | 425.8 / 340.6 / 496.6 / 506.6 |
| B3 his month | 50 | **118.3** | 201.2 / 145.7 / 174.0 / 192.0 (0.8 / 1.4 / 0.5 / 0.5) |

Section 7 says "B2 ... up to 1.85x" and "B3 ... 2.4x". On this machine it is up to 2.5x for B2 and 2.9x to 4.0x for B3.
None of my four runs reached the doc's B3 figure or its B2 phone-stepped figure.

**What it costs.** These are the sheets the crew manager opens every morning: a night, and a man's month. On the
stand-in for the office PC they take 0.3 to 0.5 s and 0.15 to 0.2 s, where the spec allows 0.2 s and 0.05 s. The gate
is red on them, as it should be. The builders named in 6.1 will size their work from figures that are 23 to 70 per cent
too kind. Section 7 item 1 and the 6.1 table should carry a range across runs, not one run.

### the-floor-3 (should-fix): "Leave until" a far date re-reads the whole hazri store once per night, so the PC stutters for seconds

**Where.** `next/sheets/hazri.js:1057` (`putAll`: one `ctx.write` per night) and `:1066-1078` (`writeLeave`, up to 61
nights). `next/app.js:367-381` (`ctx.write` is `DB.put` and then `Cache.load([store])`).

**The case.** The crew manager, 360 px, a year stored on the server and 70 nights on the device, 6x, load 0.4-0.9.
`NextHazri.writeLeave` is called directly, the way the "until" chip and the Other date field call it. `DB.all` and
`NextHazri.open` were wrapped to count calls, and the long tasks in the 12 s after the call were summed:

| Write | Records | To the promise (the toast) | Long tasks after it | `DB.all('hazri')` calls |
|---|---|---|---|---|
| One mark | 1 | 16.7 ms | 5, summing 768 ms | 2 |
| Until the 6th night (a chip) | 7 | 50.7 ms | 11, summing 1,647 ms | 8 |
| Until 30 nights ahead (Other date) | 31 | 217.2 ms | 32, summing 2,986 ms | 32 |
| Until 60 nights ahead (the most) | 61 | 489.2 ms | 68, summing 6,255 ms, longest 244 ms | 63 |

Each night written sets off one full re-read of the hazri store, about 90 ms at 6x on 70 nights. On the
`measure-hazri.py` fixture each re-read moves 2.7 MB, not the 1 MB here. A second run without the counters gave the
same shape (6,121 ms for 61 nights).

**What it costs.** After a long leave is saved, the office PC answers every tap 0.1 to 0.25 s late for 3 to 6 seconds.
Spec section 12 says the local write is "one frame at most". The toast here comes at 0.2 to 0.5 s for 31 and 61
nights. A long leave is rare, so this is a should-fix, not a must-fix. The house already learned this lesson: `v2/db.js` says of `putMany` that "Three
put() calls are three transactions ... both shapes shipped in this repo and both had to be undone". One `putMany` and
one re-read is the fix, and it also closes the second half of the-floor-1.

### the-floor-4 (nit): two floor rules of the spec have no check over the hazri files

**Where.** `scripts/check-floor.py` (no ES5 syntax test) and `test_next_hazri_ui.js:41` (runs the floor script over
`hazri.css` and nothing else). Spec 1.1 and the slice briefs (`crew-hazri-frontend-slices.md:108`, `:499`) require ES5
and "only transform and opacity move".

**The case.** In the copy, I replaced `tail()` in `hazri.js` with a `const`, an arrow function and a template string, and
added `background-color 300ms linear, height 300ms linear` to `.hz-mrow::before`'s transition. Then I ran
`check-css-floor.sh v2 next`, `check-floor.py`, `test_floor_check.py`, `test_next_kit.js`, `test_next_floor.js`,
`test_next_hazri_ui.js`, the six other node hazri suites, `test_next_s10.js`, `test_next_frame.js` and
`test_next_caps.js`. **All stayed green.** Other features carry such a check, for example `test_next_s4.js:579` (ES5 in
`passes.js`) and `test_next_s8.js:812`.

**What it costs.** Nothing today: both rules hold (see below). Chrome 109 runs ES2015, so a slip would break no office
PC, but a height transition would stutter on one. One line in `test_next_hazri_ui.js` would catch both.

### the-floor-5 (nit): B8 is a coin toss at this noise level

**Where.** `test_next_hazri_speed_browser.js` B8 (judges `|with - without| <= 5 ms`). The handover is
`crew-hazri-assembly.md:274` and `:345`.

**The case.** Both full runs, same code, load 0.9 and 0.4 (fastest of five, in ms):

| Run | With the row | Without | B8 |
|---|---|---|---|
| Run 1 | 87.9 | 80.1 | 7.8, red, with the row the slower |
| Run 4 | 80.2 | 82.1 | 1.9, green, with the row the faster |

Within one run the five figures spread by 15 to 40 ms (run 4: 80.2 to 119.4 with the row). The handover's one run
(8.1, red, with the row the faster) cannot be read as the row's cost in either direction.

**What it costs.** The gate goes red or green on B8 by chance. Its owner is already asked to decide about it (section 7
item 1). The data above is for that decision. I did not change the check.

### the-floor-6 (nit): spec C4's way to turn B4 red does not turn it red

**Where.** `docs/v2/plan/crew-hazri-ui.md:1412` ("B4: the same", meaning removing `content-visibility` from `.hz-mrow`).

**The case.** I ran `NEXTHZS_BREAK=cv NEXTHZS_ONLY=B4` (load 1.3 to 2.5: as a break, not a figure). B1 went red (734.8 /
759.0 ms against 150). B4 got **faster**: 31.5 / 24.0 ms, against 44.6 / 42.6 with `content-visibility` (run 1), so it
stayed green. The suite's header already says so and uses `NEXTHZS_BREAK=slow` instead. That does turn B4 red (123.4 / 124.7 ms). The check is real; the spec's
"Red by" column is wrong. That needs a one-line correction in the spec.

---

## The questions asked, answered

**Is the first open acceptable on a 10 Mbps office line in Chrome 109? Yes, as measured.** The figures:
- **`scripts/measure-hazri.py` reproduces.** The 70-night first sync is 16,779,535 bytes, of which hazri is 2,683,088
  (16.0%), in 10 pages. At 10 Mbps that is 2.1 s of a 13.4 s first sync if sent uncompressed. Gzipped it is 240,628
  bytes, or 0.19 s of 0.6 s. `sync_server.py` does not compress. Whether Vercel compresses `/pull` in production I could
  not verify, and I did not probe production.
- **In the browser** (speed-suite fixture, 10 Mbps and 40 ms by `Network.emulateNetworkConditions`, CPU 6x, from the
  last PIN key to the first copy): with 70 stored nights 2,290 ms desk and 2,282 ms phone. With the hazri begun tonight
  1,463 ms and 1,357 ms. The hazri adds 1.10 MB and 0.8 to 0.9 s, almost all of it the line.
- **The first screen.** The six hazri scripts cost 11.9 ms of script evaluation cold and 5.6 to 7.5 ms warm, of 92 to
  137 ms for all of `next/`, at 6x (Chrome's own trace). Tonight's Hazri row costs 33 to 39 ms at 6x when a sync has just
  replaced one of the five stores it reads (a gate check arriving), and 0.4 to 2.5 ms otherwise. With no stored nights
  it is 5.6 to 6.0 ms. There is no Tonight budget in the spec, and this is inside any reasonable one.
- **Not measured here, and bigger:** contract section 14 says the new read scope makes every owner, supervisor and crew
  manager device drain *everything* again once, at its next sign-in after the deploy. On one shared 10 Mbps line, that
  is the morning-after cost, not the hazri's 2.7 MB.

**The service worker precache holds every hazri file:** `next/sw.js:83` and `:135-140` match `next/index.html:57` and
`:154-159`, and `test_next_sw.js` is green (26). The seven files are 200,797 bytes (63,108 gzipped), 8.0% of the
2,513,196-byte shell.

**A power cut on a half-written hazri record:** the-floor-1.

---

## What I checked and found correct

- **The floor checks are green on the tip:** `check-css-floor.sh` (bare: `v2/` only, 67 files; with `v2 next`: 153
  files), `check-floor.py next` (86 files), `check-v2-isolation.sh` (21 checks), and `test_floor_check.py` (49).
  **Each goes red when broken once in the copy, then restored:** nesting `:active` inside `.hz-a` (spec C1's own break,
  with no `&`), `oklch()` in `.hz-c-absent`, `color-mix()` in `.hz-note`, `@starting-style`, an emoji in `hzTitle`, and
  the same emoji written as `\u2705`. Each gave exit 1, naming the file and line. Restored files compared equal with
  `cmp`. Note: run bare, `check-css-floor.sh` checks `v2/` only. The pre-push hook and `test_next_kit.js` pass `next`.
- **ES5:** every hazri file, and every `next/` file this branch touched, parses with acorn at `ecmaVersion: 5`.
  Runtime APIs used are all below Chrome 109 (`Promise.all`, `ResizeObserver`, `navigator.clipboard`,
  `focus({ preventScroll })`).
- **CSS:** `hazri.css` uses `content-visibility` (85), `contain-intrinsic-size: auto` (95), `contain` (52),
  `:focus-visible`, `:lang(hi)`, flex `gap` and `font-variant-numeric`. It uses no `:has()`, `@container`, `@layer`,
  hex, `rgba()` or `inset` shorthand.
- **Motion:** transitions in `hazri.css` touch `transform` (lines 8, 28) and `opacity` (80); the one animation is
  opacity (97-98); reduced motion is handled (134-137, and C19 in `test_next_hazri_paths_browser.js`). No hazri script
  sets a transition, an animation or smooth scrolling.
- **No emoji in rendered strings:** the scan of all of `next/` finds none. No hazri string is built from code points.
- **No framework or polyfill arrived:** six plain IIFEs and one stylesheet.
- **The month holds the UX doc's promise:** `month_open.js` gives desk with a year 167.7 ms (median 202.7), desk with 70
  nights 157.3 (194.3), phone 168.6 / 158.8. The doc says 160.4 and 200.7: the year reproduces, and the 70-night figure
  is better here.
- **Budgets inside on every run:** B1 phone 112.2 to 124.7 and desk 121.8 to 137.8 (150). B4 phone 31.4 to 44.6 and desk
  34.2 to 42.6 (60). B5 59.5 to 59.8 (100). B6 30.2 to 36.9 (50). B7 28.4 to 42.2 (50). B1 "as the app is" on the desk
  was 137.1 to 157.4. It is printed and not judged.
- **The speed checks are not decoration:** with `content-visibility` gone, B1 went red. With work injected at the
  scroll, B4 went red.
- `test_next_kit.js`, `test_next_floor.js`, `test_next_hazri_ui.js` (26), `test_next_hazri_ui_browser.js` (5),
  `test_next_me.js` and `test_next_sw.js` are green on the tip.

## What I could not check, and why

- **An office PC.** None was available. 6x on a Xeon stands in for it, as everywhere in this repo. The number that
  decides is still unmeasured.
- **Chrome on Android being killed in the background,** and a real loss of power (rather than SIGKILL). See the-floor-1.
- **Whether production compresses `/pull`.** That would need a probe of production, which I did not make.
- **The read-scope re-drain on the office line** (contract section 14). It needs the whole-fleet fixture and several
  devices at once, and I did not build that.
- **`scripts/predeploy-gate.sh`** I did not run. Assembly section 7 item 5 says its final run on the tip is still to
  come. Until it is, nobody should read it as green.
- **WhatsApp Web on Chrome 109 / Windows 7** (spec "Before stage 3", item 2). It is still unknown.
