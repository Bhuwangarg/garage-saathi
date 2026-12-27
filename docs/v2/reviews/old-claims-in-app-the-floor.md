# Old claims in the app: review, the floor

**Verdict: FIX FIRST. Nothing in this cut fails to render on Chrome 109. What is missing is the one number stage 2 said to take before release, and it was taken in the wrong browser.**

Stage 5, one lens only: **Chrome 109 on a Core 2 Duo.** Branch `old-claims-in-app`, tip `650fce9`, 2026-12-26 (server clock).
I did not change any source. Every mutation and every instrument change was made in a throwaway copy of the repo in the
session scratchpad. `git status` in the real worktree shows only this review's sibling files, and `HEAD` did not move.
No production system was touched. Every server was the repo's own test server on 127.0.0.1, on a temporary SQLite database.

Reviewed against `old-claims-in-app-ux.md`, `-ui.md`, `-contract.md` and `-assembly.md`. Whether the whole feature
ships is not this review's decision. The authorization and flow reviews are separate, and assembly §6 items 1 and 3 are
outside this lens and untouched here.

**What was new in this review:** I ran the cut in a real **Chromium 109.0.5414.0** (the official Chromium snapshot at
base position 1070081; the assembly and every suite before it used Chrome 158). Every Chrome-109 figure and pass below
comes from that binary on this machine (4-vCPU Xeon @ 2.30 GHz, Linux, headless, GPU off).

---

## Findings, worst first

### 1. The Claims draw budget was never taken in the office browser. In Chrome 109 the margin is about half what the handover says, and a 4x CPU slowdown puts it over the budget.

**What the spec required.** UX §6 (the slowest machine): *"Measure it on the fleet fixture with 120 claims before
release, not after."* UI §8.3 is more specific: *"how long the Claims list takes to draw with 120 claims and 120 notes
on an office PC (Core 2 Duo, Chrome 109) ... The budget is the desk's 200-row figure in predeploy-gate.sh (250 ms, still
a placeholder). If it is over, lower group 4's share and measure again."*

**What the assembly reports.** §5.1: 24.7 to 35.1 ms. It calls that *"a 7x to 10x margin on this machine"*, taken in
headless Chrome 158. The doc is honest that this is not the office PC. But the only figure the owner has is from a
browser 49 versions newer than the office's.

**Re-measured** with `scripts/measure-oldclaims.js`, unchanged except for `CHROME_BIN`, on its own fleet bed (80,799
server rows, 40,000 of them GPS events, 60 open + 30 closed + 120 old claims + 120 notes, so 200 rows drawn):

| Browser, CPU | Desk 1280 x 800, three runs | Phone 360 x 740, three runs |
|---|---|---|
| Chrome 158, 1x (repeats the assembly) | 38.1, 23.7, 24.9 ms | 35.3, 26.1, 30.5 ms |
| **Chromium 109, 1x** | **63.7, 53.7, 57.8 ms** | **58.9, 50.3, 55.2 ms** |
| Chromium 109, CPU throttled 4x (CDP `Emulation.setCPUThrottlingRate`), session 1 | **363.0, 328.5, 325.7 ms** | NOT MEASURED (the instrument found the machine 43% busy and declined) |
| Chromium 109, CPU throttled 4x, session 2 | **349.5, 280.0, 288.1 ms** | not run |
| Chromium 109, 4x, **same bed with 0 old claims** (80 rows) | 125.9, 110.5, 110.4 ms | not run |
| Chromium 109, 1x, same bed with 0 old claims | 27.1, 18.0, 20.5 ms | not run |

To get the throttled and 0-old-claim rows I made two edits to the scratch copy of the instrument. One sets the throttle
after sign-in, and the other makes `N_OLD` and desk-only selectable. The bed, the clock and the row checks are the
script's own.

**The concrete case.** A supervisor at the desk opens Money > Insurance claims once the ~111 old claims have arrived.
On the office's own browser engine, on this machine, the draw costs 2.2x what the assembly measured, so the margin
against 250 ms is **3.9x to 4.7x, not 7x to 10x**. With the CPU slowed 4x, the fastest of six desk runs is 280 ms and
every run is over 250 ms. The same list without old claims stays at 110 to 126 ms. **This feature is what takes the
desk draw over the placeholder under that slowdown.**

**What I am not claiming.** I did not measure a Core 2 Duo. Whether an office PC is more or less than 4x slower than one
core of this Xeon is **not known**. CPU throttling slows only the renderer, not Windows 7, the disk or IndexedDB. 250 ms
is a placeholder. So this is not "the desk is over budget". It is this: the budget stage 2 set as a release condition
has not been measured on the hardware it names, the number given in its place is from the wrong browser, and a
plausible slowdown in the right one crosses it.

**What it costs.** The supervisor's main list for chasing ~111 claims may draw slower than the agreed budget on the
office PCs. A wrong figure in the handover means nobody runs the decision rule the spec wrote for exactly this case
("lower group 4's share and measure again"). No data is wrong and nothing is lost. That is why this finding is FIX
FIRST and not SEND BACK.

**Fix.** (a) Take the reading on one office desk PC before release, as UI §8.3 asks. `measure-oldclaims.js` needs node
and a Chrome it can drive, which an office PC does not have. The gate's design-system gallery already has an
in-page `#perf-bed` readout for this, and the same thing pointed at Next's Claims list would do. (b) Until then, assembly
§5.1 should give the Chrome 109 figures, not the Chrome 158 ones. (c) If the office reading is over, group 4's share is
the UI spec's decision (`LIST_MAX`/`OLD_MIN` in `next/sheets/claims.js:301`), not this review's.

### 2. Nothing in the gate times this feature's list. Even where the gate runs, its desk budget measures other code.

**Where.** `scripts/predeploy-gate.sh:1373-1386`: the `#perf-bed` "200 rows render inside the desk budget" check calls
`renderDemoRows(200)` in **`ui/gallery.html`**, the design-system gallery. It does not draw Next's Claims list or any
old claim. UI §2.3 calls that block "the measured desk budget" that the 200-row cap comes from, and that much is true.
But passing it says nothing about `next/sheets/claims.js`.

**The concrete case.** At the tip, `node scripts/measure-oldclaims.js` **exits 1**, because group 4 rows are 92 and
75 px high at 360 px (finding 3). `scripts/run-tests.py` is 321 of 321 green (my run, 1,214 s wall). `predeploy-gate.sh`
prints "gstack browse binary not found -- skipping ... Push allowed." and exits 0 (re-run here, and assembly §6 item 2).
With gstack present it would time the gallery's demo rows. So no setup of the gate reads the one instrument that measures
this feature, and that instrument currently says FAILED.

**What it costs.** A later change that doubles the Claims list's draw cost (another group, a heavier row) goes through a
green gate. A check that cannot see the thing is not a budget.

**Fix.** Not mine to choose. Either the Claims list gets a perf-bed-style timed check that can run in the gate, or the
handover says plainly that the 250 ms budget is not enforced for this screen.

### 3. The "one fixed row height" promise is broken in Chrome 109 too, and the browser check that covers it cannot fail on it. Already reported. Confirmed, not new.

Assembly §6 item 4 reports this, and I am crediting it, not finding it again. In Chromium 109 the instrument gives the
same result as in 158: at 360 px, **15 of 120 group 4 rows are 92 px against 75 px**, in English. These are the rows
that carry a look-again badge, whose title then takes two lines. `test_next_oldclaims_browser.js` under Chromium 109:
13 ok, exit 0, and it prints `NOTE the row with a look-again badge is 108 px high, the others 86 px` (Hindi). It
reports this and asserts nothing, so it is decoration for this promise. On the floor lens this matters for one reason.
UI §2.3 justified the uniform row as *"the desk's list then lays out at a known cost"*. The desk rows **are** uniform
(75 px, every run). The phone rows are not. So the cost claim holds where it was made, and the jumping rows land on a
supervisor's phone. That is the flow lens's to weigh.

---

## Checked and found correct (so the next reviewer need not redo it)

**The floor checker, at the tip.**
- `scripts/check-css-floor.sh v2 next`: within the floor, **147 files**, exit 0. `check-floor.py v2 ui`: **75 files**.
  `check-floor.py next`: **80 files**. `check-v2-isolation.sh`: isolated. All three match the assembly's table.
- Every shipped file this cut touches is under `v2/` or `next/`, so the hook's floor run covers all of it.
  `next/sw.js` adds `sheets/oldclaims.js` to the shell. The other root-level files the branch adds are test harnesses and
  `scripts/`, which are not served to the office.

**By hand, over all 1,142 added lines of `next/` and `v2/`.**
- No `oklch(`, `color-mix(`, `@starting-style`, nesting, `:has(`, `@container`, `@layer`, `text-wrap`, `inert`,
  `structuredClone`, `.at(`, `?.`, `??`, `replaceAll`, `Object.hasOwn`, `findLast`, `AbortSignal.any`, iterator helpers,
  `details[name]`, `::details-content`, `field-sizing`, `scrollbar-*` or `Intl.*` in code. The only `const`/arrow is
  one line in `v2/sync.js`, which was already ES2015+.
- The non-ASCII characters outside Devanagari are only U+00A7 and U+00B7, in comments and the `·` separator. The
  rupee sign is written `\u20b9` in `next/sheets/claims.js`. It is not an emoji, and it was already in use before this branch
  (13 occurrences in `next/sheets/claims.js` alone at `99f77c3`).
- `next/sheets/oldclaims.js` is ES5 as its header says (`var`, `function`, `Promise`, `closest`, `insertAdjacentHTML`,
  `File.text()` with a `FileReader` fallback).

**Motion.** The `oc-` block has exactly two moving rules. `.oc-sum .k-chev` transitions `transform`. `.oc-arrive`
animates keyframes of `opacity` and `transform`, and under reduced motion it uses `oc-fade` (opacity only). The progress
bar is `transform: scaleX()` set inline with no transition. Nothing animates layout.

**No framework runtime.** One new `<script>` (`sheets/oldclaims.js`, plain), no new dependency, no new stylesheet. The
`oc-` CSS is appended to `next/sheets/insurance.css`, as UI §1.4 says.

**The feature in the office's engine.** Under Chromium 109.0.5414.0 (`CHROME_BIN`; a wrapper log confirmed the binary
was launched):
- `test_next_oldclaims.js` **32 ok, exit 0**: file read, the four counts, lazy `<details>` lists through the `toggle`
  event, 250 rows cut to 200 plus "50 more not shown", pointerdown label, batches, offline in the middle.
- `test_next_oldclaims_list.js` **28 ok, exit 0**.
- `test_next_oldclaims_browser.js` **13 ok, exit 0**, including "no script error was thrown on the page".

So the `<summary>` drawn as a kit row and the capture-phase `toggle` listener both work on 109.

**The import preview on a slow device.** I timed `ClaimRules.oldRead` + `oldPlan` in a page (300 buses, 250 claims on
the device), in Chromium 109:

| File | 1x | CPU 4x |
|---|---|---|
| 111 records (today's real size) | read 0.1-1.2 ms, plan 8.7-16.8 ms | read 0.8-1.3, plan 34.7-37.7 ms |
| 2,000 records (the cap) | read 2.8-4.4, plan 129.8-137.4 ms | read 13.1-16.9, plan 631.2-641.4 ms |

At the real size this is nothing. At the 2,000 cap it blocks the page for about two thirds of a second at 4x, once,
behind "Reading the file", for the owner only. The 2,000 cap does what UI §2.1 says it is for.

**Server batch time, re-measured on a fleet-sized table.** `test_old_claims_route.py`'s own measure (batch of 20, 300
buses, 40 claims) at the tip: median 10/9/9 ms over three runs, matching the assembly's 9 ms. I then ran a scratch copy
with **80,300 fleet rows** (measure-oldclaims.js's mix, 40,000 GPS events) inserted first, because the suite's own bed
is not fleet-sized. That gave median **9, 9 and 12 ms** (worst 13). The table's size does not move it. Imported records
as stored in that run: 100 claims, 72,550 bytes (largest 728). 100 notes, 20,750 bytes. Those items are sparser than a
full tracker record, so they are consistent with the assembly's computed 1,291 + 318 bytes for a fully filled pair.

**Two checks broken on purpose, three in all. Every one went red, and every one went green again on restore.**
- **A. The floor.** I appended `.oc-counts { .oc-sum { color: var(--ink); } }` (nesting with no `&`) and a
  `color-mix()` rule to the `oc-` block, and put `\u2705` in `ocBrought`'s English.
  `check-css-floor.sh v2 next`: **3 violations, exit 1**, each named at its line. `test_next_oc_look.js`: **2 failed**.
  `.githooks/pre-push` fed a push to `refs/heads/main` (nesting only): **"blocked by the Chrome 109 floor", exit 1**.
- **B. Motion.** `@keyframes oc-arrive` animated `margin-top` instead of `transform`. The floor checker stayed green,
  as it should, because that is not its job. `test_next_oc_look.js` "keyframes touch opacity and transform only":
  **red**. `run-tests.py` globs every `test_*.js` and `SLOW` is empty, so the hook runs it.
- **C. The 200-row cap.** `var LIST_MAX = 5000` in `next/sheets/claims.js`. `test_next_oldclaims_list.js`: **1 FAILED**
  ("150 open + 30 closed + 100 old draws 150 + 20 + 30 and 'more' ..."), exit 1.

**The suite at the tip.** `scripts/run-tests.py -q` in the scratch copy: **321 passed, 0 failed**, 1,214 s wall on an
idle machine. That is one clean full run, which none of the assembly's three runs at `a577718` managed. It says nothing
about how often the suite flakes (assembly §6 item 8). It does show the hook's "about 84 s" comment is far off on this
machine, though that is not this feature's to fix.

---

## What I could not check, and why

1. **Windows 7 and a Core 2 Duo.** Not available. The browser was Chromium 109.0.5414.0 for Linux, the branch-point
   snapshot, not Chrome 109.0.5414.120 for Windows (the last Windows 7 build). Rendering of Devanagari and `₹` in
   Windows 7's fonts was not checked. **I give no Core 2 Duo multiplier.** The 4x rows above are a CPU throttle, not a
   model of the office PC.
2. **The phone view at 4x.** The instrument refused it twice as "too busy" (43% and 72% of cores). I did not force it.
3. **Painting.** The instrument stops its clock at a forced layout with the GPU off. Paint on an office GPU is not in
   any figure here.
4. **`predeploy-gate.sh`'s browser checks.** No gstack `browse` here, so it skips and exits 0. They have not run on this
   branch (assembly §6 item 2 still stands).
5. **Postgres**, and **the pull's bytes on the wire** with gzip: no local Postgres. Pull size is still computed, not
   measured.
6. **`/v2/` on Chrome 109.** `test_v2_old_claim.js` (5 ok) runs in node with no browser. The v2 change is three lines
   of ES5 in `v2/ui/claims.js` and passes the floor checker, but I did not draw it in Chromium 109.
