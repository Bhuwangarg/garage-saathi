#!/usr/bin/env python3
"""Run every test file in the repo and say what failed.

There are 47 of them -- 38 Python, 9 JavaScript -- and before this script
nothing ran any of them. Not the pre-deploy gate, not the pre-push hook, not
CI. They were written alongside real fixes, they encode what those fixes were
for, and they had quietly become documentation: a test nobody runs cannot fail,
so it stops being a test.

They are safe to run anywhere. Every Python test pops DATABASE_URL, TURSO_URL
and TURSO_DATABASE_URL from the environment and points DB_PATH at a tempfile,
so none of them can reach production. That was checked before this ran the
first time, and it is the reason this script does not need a flag to be safe.

Success is judged by EXIT CODE, not by scraping output. The first version of
this grepped for "all passed" and reported two healthy suites as failures: one
prints "all ok" and the other prints nothing at all on success.

Suites run in parallel, so the wall clock is the slowest suite rather than the
sum of all of them -- 181s instead of about 330s. subprocess releases the GIL
while it waits, so threads are the right tool and there is no process pool to
reason about.

Usage:  scripts/run-tests.py [-q] [--fast] [name-fragment ...]
Exit 0 = everything passed. Exit 1 = something failed, named below.
"""
import concurrent.futures
import os
import pathlib
import signal
import subprocess
import sys
import time

# A suite's time limit: for one that hangs, so well past what the longest takes. It was 300 s, and on 1 Jan 2027 the
# longest (test_v2_layout_1024_owner_hi_browser.js) took 287 s on one of GitHub's machines and 189 s on another, the same
# commit at the same time. GS_TEST_TIMEOUT shortens it, for one thing only: cutting a run off on purpose, to show that
# what it started does not live on (round 6b, the audit's list of 29 Nov, point 6). The hook never sets it.
TIMEOUT = int(os.environ.get("GS_TEST_TIMEOUT") or 600)
SLOW_S = 20            # anything over this is reported, so slowness stays visible

# Suites too slow to sit in a pre-push hook, with the measured time and the
# reason. --fast skips these and SAYS SO; nothing here is ever skipped silently,
# because a silent cap reads as "everything passed" when it did not run.
#
# EMPTY, and the pre-push hook no longer passes --fast: every suite runs on
# every push. test_ui_overlay.js was the only entry -- 181s for 100 checks, of
# which 174s was 57 sleeps waiting out real animation durations. It now asserts
# the declared durations and waits on the state it is really waiting for.
#
# It is still the slowest file here, and both its numbers are worth quoting, not
# just the best one. Run back to back against the old version on the same
# machine: 67s against 190s at a load average of 7, and 57s against 164s at a
# load average of 5. On an idle machine it has done 40s; under heavier load it
# has taken 83-111s. The whole set comes in at 84-104s wall, which a hook can
# carry. Its few wall-clock checks report NOT MEASURED, loudly and without
# failing, where the machine will not keep its own timers -- see unmeasurable()
# in that file. The mechanism here stays for the next suite that earns a place in
# it; nothing is skipped while this is bare.
SLOW = {}

# Suites that bind a real TCP port. These ran serially until now, because
# test_clist.py and test_agent_key.py both default to 8839 and the first
# parallel run failed with "Address already in use" -- the clash had been latent
# since both were written, so parallelism revealed it rather than caused it.
#
# Each of them reads its port from the environment, so each now gets one of its
# own and they run in the parallel batch with everything else. The objection
# recorded here before was that "the variable name differs per file and a wrong
# guess reads as a passing test that never bound anything" -- which is true, and
# is why _unread_port_vars() below exists: a name its suite no longer mentions
# stops the run instead of quietly falling back to 8839. Every name here was
# checked by pointing it at port 1 and confirming the suite fails to bind.
#
# test_its_lookup.py is deliberately NOT here. It asks for port 0 and reads back
# whatever the kernel gave it (test_its_lookup.py:104), so it cannot collide with
# anything and needs no port of its own; it was serialised for a hazard it never
# had.
PORT_VARS = {
    "test_agent_key.py": "AGENT_KEY_PORT",
    "test_clist.py": "CLIST_PORT",
    "test_alist.py": "ALIST_PORT",
    "test_thief.py": "THIEF_PORT",
    "test_pin_rotation.py": "TEST_PORT",
    "test_agent_endpoints.py": "AGENT_ENDPOINTS_PORT",
    # A new login asked for again after a lost answer (22 Dec 2026).
    "test_login_repeat.py": "LOGINREPEAT_PORT",
    # A push given up on is sent again in smaller ones (22 Dec 2026): what the real server makes of its records.
    "test_sync_line_server.js": "SYNCLINE_PORT",
    # Audit A2 (22 Nov 2026): /pull renews a session that is close to its end.
    "test_session_renew.py": "RENEW_PORT",
    # The owner's sign-in sentences in a real browser against the real server (audit
    # section 7). It starts sync_server.py on this port and Chrome on a port of its own.
    "test_v2_signin_browser.js": "V2E2E_PORT",
    # Round 2b: one build on a device, whole, and open pages moved onto a new build together -- in a real browser,
    # with the server restarted on the same port between builds.
    "test_v2_one_build_browser.js": "V2OB_PORT",
    # Round 3: the garage's own day in a real browser -- a card made, two mechanics, a part issued, photos through a
    # real file chooser, the close; a part asked for; stock received; a tyre fitted; a service logged.
    "test_v2_daily_work_browser.js": "V2DW_PORT",
    # Round 3, returned: a phone camera's picture onto a card with the live upload limit, and a tyre fitted with the old
    # app reading it, in a real browser (v2_browser_kit.js reads <PREFIX>_PORT).
    "test_v2_phone_photos_browser.js": "V2PHOTO_PORT",
    "test_v2_fit_browser.js": "V2FIT_PORT",
    # Round 5: the owner's three sentences, each in a real browser against the real server -- "I type in a search box
    # and it finds", "I save and I can see that it saved", "I press Back and it goes back".
    "test_v2_find_browser.js": "V2FIND_PORT",
    "test_v2_save_browser.js": "V2SAVE_PORT",
    "test_v2_back_browser.js": "V2BACK_PORT",
    # v2_real_records.js (18 Dec): every job card the records describe reaches the server, the two signed-off ones
    # included, read back from the server's database.
    "test_v2_real_records_fixture.js": "V2RRFIX_PORT",
    # The desk split (the Saathi design): list and detail side by side from 1280, Back and reload kept. The sixteenth,
    # which fills a block of sixteen exactly.
    "test_v2_split_browser.js": "V2SPLIT_PORT",
    # Saathi Next in a real browser: every demo login through the face grid and keypad, a wrong PIN, and NEXT_AT_ROOT=1.
    "test_next_browser.js": "NEXT_PORT",
    # A medium sheet's last row inside a short window (16 Dec: "Edit this fill" below the Windows 7 desk's window).
    "test_next_sheet_reach.js": "NEXT_PORT",
    # Saathi Next's worker against the real server (17 Dec speed audit, #5a): a warm open downloads no file of the
    # shell, the very next open after a deploy runs it, and an open with no signal runs the build kept.
    "test_next_sw_browser.js": "NEXTSW_PORT",
    # ...and that worker's first deploy over the one before it, the deploy taken back, and put forward again (22 Dec).
    "test_next_sw_upgrade_browser.js": "NEXTSWUP_PORT",
    # The kit's two sheets (client sweep, 17 Dec): a third takes the second's place whole, and a sheet opened as
    # another closes keeps its own history entry, so closing it never leaves the app.
    "test_next_sheet_stack.js": "NEXTSTACK_PORT",
    # The job card pressed as a person presses it, phone and desk (client sweep, 17 Dec): what a save leaves on the
    # server is read back.
    "test_next_jobcard.js": "NEXTJOB_PORT",
    # "Edit this fill" by each login that may correct a fill (18 Dec): what was taken off a fill stays off on the
    # server and on the phone, read back after the phone has pulled the server's copy.
    "test_next_fuel.js": "NEXTFUEL_PORT",
    # The diesel calendar (25 Dec): the month, Put back, and a fill added on a day, phone, office PC and desk.
    "test_next_dieselcal_browser.js": "NEXTDC_PORT",
    # The correction form of a diesel fill (the diesel calendar, UI 7, 8.1): what each correction leaves on the server,
    # two people on one fill, removal, offline, Hindi at 360.
    "test_next_fueledit_browser.js": "NEXTFUELEDIT_PORT",
    # Pictures and papers for somebody signed in (22 Dec): a real browser, the server and a photo store closed to the public.
    "test_next_photos_browser.js": "NEXTPHOTOS_PORT",
    # The desk's pane asks before a click in the list or the sidebar, its own Back or the browser's Back throws away
    # what was typed in it (client sweep, 17 Dec, F6).
    "test_next_desk_browser.js": "NEXTDESK_PORT",
    # Stock arrived: a line on the bill tapped opens to be changed, not taken off (gaps sweep, A9), phone and desk,
    # and the bill the server keeps is read back.
    "test_next_stockin.js": "NEXTSTOCKIN_PORT",
    # A bus's job history (gaps sweep, A3): "See all" on the bus sheet, the phone's two sheets and the desk's pane, and
    # a search that is not something typed into a form.
    "test_next_jobhistory_browser.js": "NEXTJH_PORT",
    # Trip cash (parity P7): an allowance, the expenses of two people at once, a trip closed while a phone has no signal,
    # each read back from the server.
    "test_next_tripcash_browser.js": "NEXTTRIPCASH_PORT",
    # The two halves together (22 Dec, the sweep's seams): the real pages of Saathi Next, a device a person and no
    # browser, against the real server (v2_seam_kit.js). This one: two people on one record, one with no signal.
    "test_seam_data.js": "SEAMDATA_PORT",
    # The same devices on a bad line: the server keeps a change, its answer never arrives and the phone sends it again;
    # and bus positions posted beside five people at work.
    "test_seam_data_line.js": "SEAMLINE_PORT",
    # The stops of a bus's route, taken off and added on two phones at once.
    "test_next_route.js": "NEXTROUTE_PORT",
    # A device the build before left with changes still to send, opened on this build, and the other way round when this
    # build is taken back: both builds' own pages and servers, on one database.
    "test_seam_data_upgrade.js": "SEAMUP_PORT",
    # The insurance of one bus changed by two and three people at once, one of them without signal, on the same devices: the
    # policy, the paper on the bus, the garage's settings and a claim, and a phone that had yesterday's version open.
    "test_insurance_seam.js": "INSSEAM_PORT",
    # The sync engine alone, on a clock the checks move (sync_days_kit.js): what a phone sends again after an answer that
    # never came counts once, a value put back counts, and what somebody else has changed since stays.
    "test_sync_sendings.js": "SYNCSEND_PORT",
    # The same engine in two tabs of one person, and a save that lands while a pull is being written.
    "test_sync_tabs.js": "SYNCTABS_PORT",
    "test_sync_days.js": "SYNCDAYS_PORT",
    # Go or hold on a gate check (22 Dec): a check held, gone over again and sent again while its sheet was open is
    # shown as it now stands, and nothing is decided on the one before, on the phone and in the desk's pane.
    "test_next_gate.js": "NEXTGATE_PORT",
    # A change the server does not accept is said when it happens (22 Dec), over whatever is open, and named in words on
    # Not sent, on the phone and at the desk, in both languages.
    "test_next_refused.js": "NEXTREF_PORT",
    # Logins on a bad line (22 Dec): a server that hangs or loses its answer, and the same button pressed again.
    "test_next_login_line_browser.js": "NEXTLOGIN_PORT",
    # A row's label beside a long value (22 Dec), measured at 360 px and on the desk, in both languages: the label is read
    # whole and the value gives way.
    "test_next_labels_browser.js": "NEXTLABELS_PORT",
    # The first copy on its way (22 Dec): what every place and sheet says before the records are here, with the server's
    # pages held back one by one, for all eight roles.
    "test_next_first_copy_browser.js": "NEXTFIRST_PORT",
    # On time against the real server (the seams, 22 Dec): the timetable, the positions and the recompute of one half as
    # the other half draws them, for the owner's phone and the supervisor's desk, and refused to everybody else.
    "test_next_ontime_browser.js": "NEXTBUS_PORT",
    # A press the page drew the button away from under (22 Dec): the mouse and a finger on the gate check, the job card,
    # the Yard and every other sheet that draws itself, on the phone and at the desk.
    "test_next_press_browser.js": "NEXTPRESS_PORT",
    # What was typed, chosen or changed is still there when the page draws itself again (22 Dec): the papers of a person,
    # the garage setup, staff logins at the desk, the first press at the sign-in.
    "test_next_kept_browser.js": "NEXTKEPT_PORT",
    # Somebody signs in again on the page left open, and a page opened before its data is read (25 Dec): every place of every
    # role says what it says after a fresh open, and nothing on it moves under a finger.
    "test_next_memory_browser.js": "NEXTMEM_PORT",
    # A page nobody closes (28 Dec): it moves to a new version by itself, when it is left alone and at no other time.
    "test_next_left_open_browser.js": "NEXTOPEN_PORT",
    # A bus's or a person's page says what was saved from it, and a form at the desk stands under another sheet (22 Dec).
    "test_next_pages_browser.js": "NEXTPAGES_PORT",
    # Photos on a line that hangs: seven phones on a real server of its own.
    "test_next_photo_line_browser.js": "NEXTPHOTO_PORT",
    # A photo taken while the sheet under the camera is drawn again: the gate check, the job card, the new card's form.
    "test_next_camera_browser.js": "NEXTCAM_PORT",
    # A step inside a sheet, unsaved work, a new job card told what to start with, the rows from other files.
    "test_next_step_browser.js": "NEXTSTEP_PORT",
    # Every job card, the reviews by their words, who was on a bus that day: found on the phone and at the desk, and again
    # with no signal.
    "test_next_lookups_browser.js": "NEXTLOOKUPS_PORT",
    # A road breakdown and its job card, and the suppliers and what each is owed (22 Dec): walked, saved, read back.
    "test_next_supply_browser.js": "NEXTSUPPLY_PORT",
    # The owner's change log (22 Dec): the lines that real changes by other people write, filters, older pages, one fill, no signal.
    "test_next_changelog_browser.js": "NEXTCHANGELOG_PORT",
    # A part's level and its count, a closed trip and expenses from a phone that has not heard of the close.
    "test_level_and_close.js": "LEVELCLOSE_PORT",
    # A job sent back while a phone had no signal, or while its closing waited for its photos.
    "test_sent_back.js": "SENTBACK_PORT",
    # A supplier's bill photographed, read, checked and saved, and a part's level set, in a real browser.
    "test_next_arrivals_browser.js": "NEXTARRIVE_PORT",
    # The small rules walked through on phones and at the desk (25 Dec 2026).
    "test_next_small_rules_browser.js": "NEXTSMALL_PORT",
    # The five follow-up features walked through on two phones: sent back, put away, the crew's own pages, challans, alerts.
    "test_next_follow_up_browser.js": "NEXTFU_PORT",
}

# 9200 up, in a block of its own per process. NOT 8800-8919: that is
# scripts/predeploy-gate.sh's own range, 8800 + (pid % 120), and the gate runs
# from the same pre-push hook. GS_TEST_PORT_BASE overrides it, which is how the
# delivery of these variables is verified -- set it to 1 and every suite in
# PORT_VARS must fail to bind.
# Sixteen to a block (round 5): fifteen suites take a port now (round 3's return added two, round 5 three), and with
# eight to a block two runs a few pids apart shared ports. 9200 + 149 * 16 + 15 is still under 11,600.
# Sixty-four to a block (22 Dec): thirty-two suites take a port now, which fills a block of thirty-two exactly, so the
# next one would have run on the port of the next pid's first. 9200 + 149 * 64 + 63 is 18,799, and no suite here has a
# fixed port between 14,200 (where the blocks of thirty-two ended) and there. main() stops when a block overflows.
BLOCK = 64
PORT_BASE = int(os.environ.get("GS_TEST_PORT_BASE", 9200 + (os.getpid() % 150) * BLOCK))
# A browser opens nothing on some ports, whoever answers there (Chrome's own list, ERR_UNSAFE_PORT). One of them is among
# ours: one run in 150 handed it to test_v2_one_build_browser.js, whose page then never drew (a run of 23 Dec). The suite
# that would get it takes the last port of the block instead, which main() keeps free.
BROWSER_REFUSES = {10080}


def port_env(name):
    """The environment a port-bound suite runs with; None means inherit."""
    var = PORT_VARS.get(name)
    if not var:
        return None
    port = PORT_BASE + sorted(PORT_VARS).index(name)
    env = dict(os.environ)
    env[var] = str(PORT_BASE + BLOCK - 1 if port in BROWSER_REFUSES else port)
    return env


def _unread_port_vars():
    """Entries in PORT_VARS whose suite no longer reads that variable.

    Without this a renamed variable is invisible: the suite falls back to 8839,
    binds it, passes, and two of them meeting is a flake nobody can place.
    """
    out = []
    for name, var in sorted(PORT_VARS.items()):
        f = HERE / name
        if f.exists() and var not in f.read_text():
            out.append((name, var))
    return out

# Suites whose subject is a DURATION, which eight sibling processes on this pool
# change. These are now the ONLY serial suites -- the port binders left for the
# pool once each had a port of its own -- and the reason they stay is measured
# rather than assumed.
#
# test_outside_cost.py holds contract 8's "< 5 ms added per /push of an outside
# card". On this machine, same code, same fixture, same day:
#
#   in this pool, 8 workers   8.69 / 8.50 / 17.17 ms  -> red
#   in this pool, 8 workers   5.41 /  7.93 /  8.65 ms -> red
#   run by itself             1.57 /  2.03 /  1.70 ms -> green
#   the harness, 60 reps      +3.66 ms                -> green
#
# The file reasons that "load can only add time to a run, never take it away, so
# the minimum is the cost and a busy machine does not redden the build". That is
# true of one timing; it is NOT true of this number, which is a DIFFERENCE of two
# medians taken at different instants -- load inflates the with-recompute half
# more than the without half, and the fastest of three differences is still wrong.
# So the budget is unchanged and the assertion is untouched: what moves is where
# it is measured. A timing check run beside eight competitors reports the pool,
# not the code, and a gate that goes red for the machine teaches people to ignore
# it.
#
# test_next_hazri_speed_browser.js holds crew-hazri-ui.md 15's budgets B1-B8 at
# 6x. On this machine, same code, same fixture, 27 Dec 2026:
#
#   in this pool, 8 workers   killed at 300 s, load 12-27 (twice)   -> TIMEOUT
#   run by itself             171 s, load 0.2-1.1, 6 budgets missed -> red
#
# It judges a figure only below load 6, so in the pool even a run that finished
# would print "not judged". Here it finishes and is judged. Nothing in it moved.
TIMED = {"test_outside_cost.py", "test_next_hazri_speed_browser.js"}

HERE = pathlib.Path(__file__).resolve().parent.parent


def kill_tree(pid):
    """A suite at its time limit, and everything it started. Killing the suite alone (subprocess.run's own timeout)
    left its test server and its Chrome running with no parent, the server holding the suite's fixed port, and every
    later run of that suite then failed with "Address already in use" -- the owner's push included (round 6b, the
    audit's list of 29 Nov, point 6). The tree is read before anything in it is killed, so nothing is reparented away
    from it first; the server also stops itself when its parent goes (v2_browser_kit.js)."""
    try:
        rows = subprocess.run(["ps", "-A", "-o", "pid=,ppid="], capture_output=True, text=True).stdout.split("\n")
    except OSError:
        rows = []
    kids = {}
    for r in rows:
        bits = r.split()
        if len(bits) == 2 and bits[0].isdigit() and bits[1].isdigit():
            kids.setdefault(int(bits[1]), []).append(int(bits[0]))
    todo, tree = [pid], []
    while todo:
        q = todo.pop()
        if q not in tree:
            tree.append(q)
            todo.extend(kids.get(q, []))
    for q in reversed(tree):
        try:
            os.kill(q, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass


def runners():
    for f in sorted(HERE.glob("test_*.py")):
        yield f, [sys.executable, f.name]
    for f in sorted(HERE.glob("test_*.js")):
        yield f, ["node", f.name]


def main(argv):
    quiet = "-q" in argv
    fast = "--fast" in argv
    want = [a for a in argv if not a.startswith("-")]
    jobs = [(f, c) for f, c in runners() if not want or any(w in f.name for w in want)]
    if not jobs:
        print("no test files matched")
        return 1

    # Before anything runs: if a suite stopped reading the variable we hand it,
    # it would bind 8839 instead and pass, and the next parallel run would flake
    # somewhere else entirely. Say so and stop.
    stale = _unread_port_vars()
    if stale:
        for name, var in stale:
            print(f"  BROKEN   {name} no longer reads {var} — it would fall back to 8839")
        print("\n❌ PORT_VARS in run-tests.py is out of date; fix it before trusting a parallel run")
        return 1
    # The other way two runs meet on one port: more suites than a block holds, the last of them in the next pid's block.
    # Its last port is the spare for one a browser refuses (BROWSER_REFUSES).
    if len(PORT_VARS) > BLOCK - 1:
        print(f"\n❌ PORT_VARS in run-tests.py names {len(PORT_VARS)} suites and a block holds {BLOCK - 1}: widen BLOCK")
        return 1

    skipped = []
    if fast:
        keep = []
        for f, c in jobs:
            if f.name in SLOW:
                skipped.append(f.name)
            else:
                keep.append((f, c))
        jobs = keep

    def run_one(job):
        f, cmd = job
        t = time.time()
        p = subprocess.Popen(cmd, cwd=HERE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                             env=port_env(f.name))
        try:
            out, err = p.communicate(timeout=TIMEOUT)
        except subprocess.TimeoutExpired:
            kill_tree(p.pid)
            p.communicate()
            return f.name, None, "", time.time() - t
        return f.name, p.returncode, out + err, time.time() - t

    # Parallel for everything that cannot collide. Only the timing suites are
    # serial now: the port binders each got a port of their own above, which is
    # what kept them out of this pool.
    serial_names = TIMED
    wide = [j for j in jobs if j[0].name not in serial_names]
    narrow = [j for j in jobs if j[0].name in serial_names]

    def results():
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            yield from pool.map(run_one, wide)
        for job in narrow:
            yield run_one(job)

    failed, timed_out, passed, slow, t0 = [], [], 0, [], time.time()
    for name, code, out, secs in results():
        if secs > SLOW_S:
            slow.append((name, secs))
        if code is None:
            timed_out.append(name)
            print(f"  TIMEOUT  {name}  (over {TIMEOUT}s)")
        elif code == 0:
            passed += 1
            if not quiet:
                # Most suites print one "ok" line per check; showing the
                # count makes a suite that quietly stopped checking visible.
                n = sum(1 for ln in out.splitlines()
                        if ln.strip().startswith("ok"))
                print(f"  ok       {name}" + (f"  ({n} checks)" if n else ""))
        else:
            failed.append((name, code, out))
            print(f"  FAIL     {name}  (exit {code})")

    print("──")
    print(f"{passed} passed, {len(failed)} failed, {len(timed_out)} timed out, "
          f"{len(jobs)} run ({len(narrow)} serial), {time.time() - t0:.0f}s wall")
    for name in skipped:
        print(f"  SKIPPED  {name} — {SLOW[name]} (--fast); CI runs it")
    for name, secs in sorted(slow, key=lambda x: -x[1]):
        print(f"  slow     {name}  {secs:.0f}s")

    for name, code, out in failed:
        print(f"\n─── {name} (exit {code}) " + "─" * max(0, 46 - len(name)))
        lines = [ln for ln in out.splitlines() if ln.strip()]
        # The FAILING lines first, then the tail. A tail on its own is the
        # wrong report for a long suite: test_ui_overlay.js prints ~50 lines,
        # so when two checks failed EARLY the 18-line window showed seventeen
        # passes and the word FAILED, and CI looked like it was hiding the
        # reason. The diagnostic was hiding the diagnosis.
        # A failing check and the REASON under it. The first version of this
        # kept only lines containing FAIL, which is where a check's name lives
        # and not where it says why -- the suites print the detail on the
        # following line, as node 20 did with "this node has no built-in
        # WebSocket". Printing the name without the reason just moves the
        # question. So: each failing line plus what follows it, up to the next
        # check line.
        def is_check(ln):
            t = ln.lstrip()
            return t.startswith("ok ") or t.startswith("ok\t") or "FAIL" in ln or t.startswith("✗")
        bad = []
        for i, ln in enumerate(lines):
            if "FAIL" in ln or ln.lstrip().startswith("✗"):
                bad.append(ln)
                # Follow to the NEXT CHECK, not a fixed few lines. A check that
                # reports "3 failure(s):" and lists them needs four lines, and a
                # window of three printed two of three -- the same clipping this
                # whole block exists to undo, committed twice by me in a row. The
                # stop condition is the next check line; 12 is only a runaway cap.
                for nxt in lines[i + 1:i + 13]:
                    if is_check(nxt):
                        break
                    bad.append(nxt)
        shown = []
        if bad:
            shown += ["the checks that failed, and why:"] + bad[:40]
            if len(bad) > 40:
                shown += [f"...and {len(bad) - 24} more lines"]
            shown += ["the end of the run:"]
        shown += lines[-18:]
        print("\n".join("  " + ln for ln in shown) or "  (no output)")

    if failed or timed_out:
        print(f"\n❌ {len(failed) + len(timed_out)} suite(s) not passing")
        return 1
    print("\n✅ every test file passes")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
