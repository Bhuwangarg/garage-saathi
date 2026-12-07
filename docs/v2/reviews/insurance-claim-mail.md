# Review: insurance-claim-mail

**Verdict: FIX FIRST.** Authorization, the one-mail-per-claim lock and "sent is the server's word" all hold, and I
verified each one. Three things need fixing before the owner puts SMTP credentials on the deploy. (1) The SMTP
password goes over the wire in clear text if STARTTLS is missing or stripped. (2) A mail that went but was not
recorded is shown to the sender as "Not sent", which leads to a second mail ten minutes later. (3) Send can be
pressed before the server's preview has arrived, which breaks the binding rule in UI §13.6 that the insurer gets
what the sender saw. Each fix is small. None of them needs the design to change.

Branch `feature/insurance-claim-mail`, 12 commits, `git diff main..HEAD`. Reviewed against the ux, ui, contract and
backend-slices docs, with UX "Answered on the owner's behalf" and UI §13 taken as binding. Reviewed 2026-12-05.

---

## Findings, most severe first

### 1. MEDIUM-HIGH: the SMTP login goes in clear text when the server does not offer STARTTLS
`claim_mail.py:656-663`

```python
s = smtp_module.SMTP(cfg["host"], cfg["port"], timeout=SMTP_TIMEOUT_S)
s.ehlo()
if s.has_extn("starttls"):
    s.starttls(context=ssl.create_default_context())
    s.ehlo()
...
if cfg.get("user"):
    s.login(cfg["user"], cfg.get("password") or "")
```

**Failing case.** Use any port except 465 (the default is 587) and a server whose EHLO reply has no `STARTTLS`
line. That can be a misconfigured relay, or an attacker on the path who strips the line, which is the classic
STARTTLS downgrade. The code skips the upgrade and sends `AUTH PLAIN` with the app password over the open
connection. Your own test proves it: the stub in `test_claim_mail.py:104-117` offers only `250-AUTH PLAIN LOGIN`
and no STARTTLS, and `test_claim_mail.py:398` asserts that the login succeeded, so the password crossed a plaintext
socket.

**Cost.** The company mailbox's app password is exposed. Anyone holding it can send mail as the company to the
insurers. Contract §0.8 says "No secret anywhere but the server's environment". On this path the secret is on the
wire. Gmail and Workspace always offer STARTTLS on 587, so the realistic exposure is an active attacker on the path
or a wrong `SMTP_HOST`, not everyday use. Still, it should be closed before the credentials are set.

**Fix shape (for the builder).** When `user` is set and the connection is not TLS, refuse with `smtp_other`
("the mail server does not offer encryption") instead of logging in. If ever needed, an explicit env opt-out can
be added. The test stub would then need to offer STARTTLS, or the test should assert the refusal.

### 2. MEDIUM: a mail that went but was not recorded is shown as "Not sent", and a second mail follows
`v2/ui/claims.js:907-918` (`failWords`), server side `sync_server.py:2632-2638`, and the contract's own mapping
in §2.3 (`sent_not_recorded` -> `pcFailOther`)

The server answers `sent_not_recorded` (HTTP 500) when SMTP accepted the mail but the database write failed. The
client sends that code through the generic branch, `pcFailOther` = `"Not sent: {words}"`. I ran it through the real
module in the `test_v2_claims.js` harness:

```
sent_not_recorded -> Not sent: The mail went, but the server could not record it. Do not send it again.
```

In Hindi the sender gets `नहीं भेजा: The mail went, ...`, so the only words they can read say "not sent".

**Failing case.** A Postgres blip during `_claim_write_sent`. The supervisor reads "Not sent" and presses again.
For 10 minutes the kept lock answers `sending` ("Not sent: This claim is being sent by Ravi now."). After that a
press sends a second intimation to the insurer, the agent and the company mailbox. Meanwhile the claim never gets
`sentAt`, so the Attention row "insurer not told, N hours left" stays and goes **late**, and invites exactly that
second press. Nothing in the app can mark it sent, except "Told the insurer another way", which records a falsehood.

**Cost.** A duplicate claim mail to a third party, plus a false "late" alarm for the owner. It is rare (it needs a
database failure in a narrow window), but it is the one path where the app tells the person the opposite of what
happened.

**Fix shape.** Give `sent_not_recorded` its own block, worded as "It went. Do not send again", and draw it as
sent-unconfirmed, not as a failure. Optionally, record a `claimsend` marker that the next preview reads as sent.

### 3. MEDIUM: Send is pressable before the server's preview arrives, and then it sends without the digest check
`v2/ui/claims.js:761-773` (`whyNot`), `:1177` (`c.preview && c.preview.digest`), `v2/sync.js:1480`
(`digest || ''`), `sync_server.py:2601` (`if want and ...`)

`whyNot` blocks Send only while `pstate === 'asking'`. After 9 s (`CHECK_MS`) the state becomes `slow`. A refused
preview (`rate_limited`, `server_error`, `incident_not_on_server`) gives `failed`. Before the first request it is
`none`. In all three states Send is pressable, and the mail region still shows only "pcMailWait". I confirmed this
in the harness:

```
slow   whyNot= null send pressable= true mail text shown= false
failed whyNot= null send pressable= true mail text shown= false
none   whyNot= null send pressable= true mail text shown= false
```

The press sends `digest: ''`. The server treats an empty digest as "no check" (`if want and want != ...`) and mails
its own render.

**Failing case.** The office PC is on a slow line and Vercel is cold. The preview takes more than 9 s. The
supervisor presses Send and the server mails a text nobody on that screen has seen. That text may include a
different bus, insurer or note than the person assumes, because the claim was edited on another device and that
edit had already synced.

**Cost.** This breaks binding UI §13.6 and owner answer 7 ("what goes to the insurer is what the sender saw"), and
the contract §2.2 rule that "the client must send it". UI 2.6 row 5's 9-second rule was written for a *health*
check, before §13.6 moved the mail text to the server. It no longer fits.

**Fix shape.** Keep Send off until a preview with `pstate === 'ok'` is held. An alternative: have the server answer
a send without a digest with `preview_changed` and the full preview, so the first press always shows the mail and
the second press sends it.

### 4. LOW-MEDIUM: insurer address refused, copies accepted: the agent and the company get the claim, the app says "Not sent"
`claim_mail.py:692-695`, UI word `pcFailAddress` (`v2/ui/claims.js:144`)

This happens when the mail server refuses the insurer's `RCPT` but accepts the copies, for example a typo in the
insurer's address on a domain the server checks. The mail is delivered to the agent (insurer `cc`) and to
`CLAIM_MAIL_CC`, and nothing is recorded, which is correct. `test_claim_mail.py:466-469` asserts that the copies
went. The sheet then says "Not sent. The mail server would not take the address X." Once the address is fixed and
the claim is sent again, the agent and the company mailbox get a **second** copy. The broker may already have acted
on the first one.

**Cost.** Confusion with the broker, and a duplicate in the company mailbox. It does not leak data or lose a write.
At minimum the words should say the copies went. "Sent" is correctly not recorded, so priority (2) holds.

### 5. LOW: crafted values make the send crash with an uncaught `ValueError` (not an injection)
`claim_mail.py:64` and `:115` (`_ADDRESS` uses `$`, which in Python matches before a trailing `\n`), `:308-310`
(cc is checked without `strip`), `:559` and `:617-619` (a `data:` URL's mime type is used unchecked)

- `is_address("a@b.com\n")` is `True`, so `insurers_problem` accepts `cc: ["a@b.com\n"]`. At send time smtplib
  raises `ValueError: command and arguments contain prohibited newline characters` (checked on Python 3.12.10).
  That is neither `SMTPException` nor `OSError`, so `send()` does not catch it and the request dies with a 500.
- The same happens with a damage photo `data:image/png\r\nBcc: x@evil;base64,...`: `make_message` raises
  `ValueError: Header values may not contain linefeed...`.

In both cases the email library refuses, so there is **no header injection**. The `finally` releases the lock and
nothing is sent. Only owner and supervisor can write these values, and the insurer sheet's own input trims them
(`ccList` -> `text`), so the case needs a crafted push. **Cost:** that claim cannot be sent, and the sender sees
"server_error" or "No answer... it may still have gone" instead of a reason. Use `\Z` or `fullmatch`, and catch
`ValueError` in `send()` as `smtp_other`.

### 6. LOW: several refusals are worded in English for a Hindi user
`v2/ui/claims.js:917-918`

`sending`, `photo_not_on_server`, `attachment_unreachable`, `bad_request`, `incident_not_on_server`,
`not_an_accident`, `smtp_other` and `unauthorized` are all drawn as `pcFailOther` with the server's English
`error` text. The contract wants `sending` drawn as "being sent by {name}" (from `byName`), and the client has
`res.byName` available. In Hindi the person reads `नहीं भेजा:` followed by an English sentence. `unauthorized`
also never reaches "sign in again" (contract §2.3).

### 7. LOW (coverage): the `overlay.js` `[data-kept]` change is not exercised by any test that can run
`v2/ui/overlay.js:360-372`

`test_v2_claims.js:309` only asserts that the claim sheet's HTML carries `data-kept`. Nothing checks that
`sheetPrint` skips those fields, or that other sheets still ask before losing typed input.
`test_ui_overlay.js` is a browser-environment baseline failure here (`spawn /bin/sh ENOENT`). I read the change: it
narrows `sheetPrint` only for elements inside `[data-kept]`, and only the claim draft carries the attribute (the
sent and told bodies, which hold the claim-number box, do not). I believe it is correct. It is unproven by a check.

---

## Checked and found correct (do not redo)

**Authorization (priority 1)**
- `claims` read: `STORE_READ_ROLES["claims"] = MANAGERS` (`v2_perms.py:81`). `never_for` puts it in the SQL skip
  for crewmanager, office, store, mechanic, driver and conductor. `test_claim_guard.py` asserts all six receive
  nothing, and the HTTP pull as office in `test_claim_mail.py:413` returns no claim. No other route reads `claims`:
  `grep "claims"` in `sync_server.py` finds only the guard, the cascade, the two claim routes and the write.
- `claims` write: `WRITE_ROLES["claims"]` is the same set object as `incidents`. `assert_claim_roles` raises at
  import on drift and `/health permsOk` re-asks it.
- `/claim/preview` checks `may_draft_claim` and `/claim/send` checks `may_send_claim`, both after `_auth_user`. A
  store login gets 403 (tested over HTTP), office gets 403, and no session gets 401. The `/v1/` alias goes through
  the same check.
- Forging: pushed `sent*` fields are put back to the stored value (`_guard_claim` `keep(SENT_FIELDS)`).
  `toldOtherWayBy`, `claimNoBy` and `claimNoAt` are stamped from the token. `claimNo` before sent or told is
  refused. A sent or told claim cannot be deleted. Its draft and told fields are frozen. The replay shortcut
  (`_REPLAY_STAMPED`) only skips writes and never stores the forged fields. I broke `keep(SENT_FIELDS)` and
  `test_claim_guard.py` went red ("a pushed sentAt is not stored").
- The insurer list rides `meta/garage` to every role. The contract names this as an owner decision (§3, §9b). It
  holds names, addresses and the policy-to-insurer map, and policy numbers already reach every role on bus papers.
  Not a defect, but the owner should know.

**One press, one mail; never "sent" on refusal (priority 2)**
- The `sys` row `claimsend:<id>` uses `INSERT ... ON CONFLICT DO NOTHING` with a read-back. `k` is the PRIMARY KEY
  (`sync_server.py:714`), so it holds across serverless containers. "Already sent" is re-checked inside the lock. A
  stale row is taken over only after 10 minutes, which is longer than Vercel's 300 s limit. Client side,
  `inFlight[incId]` ignores a second press while one is out. I removed the lock and the in-lock re-check, and the
  "two presses at the same moment" test went red ("exactly one mail went").
- `sentAt` is written only after `send()` returns. Every SMTP failure raises before the write. Insurer `RCPT`
  refused while copies are accepted raises `smtp_address` (`to in refused`), and I broke that line and three tests
  went red. A copy-only refusal is recorded in `sentRefused`.
- Told and sent race in both orders: the guard corrects a late told push on a sent claim, and send refuses
  `told_other_way`.

**Secrets (priority 3)**: apart from finding 1, none appears in code, tests, docs or logs. Tests use a placeholder
password and assert it is absent from responses, prints and stored claims. `smtp_auth` has fixed words. `smtp_other`
text goes through `_scrub` (user and password removed, cut to 200 characters). Log lines carry only the claim id and
the code. `/health` carries only `mailSet` and `mailMaxMb`, and the test asserts no host, user or address.

**Mail content and fetch (priority 4)**
- Headers: To is the insurer email, stripped and `is_address`-checked as a stopper. Cc entries are filtered by
  `is_address`. The subject goes through `_one_line`. The insurer name, place and note appear only in the plain-text
  body. Python's `email.policy.default` refuses CR/LF in any header in any case (see finding 5).
- SSRF: `load_attachment` fetches only a URL that starts with `R2_PUBLIC_URL + "/"`. I probed
  `https://pub.r2.dev.evil.com/...` and `https://pub.r2.dev\@evil.com/...`: both are refused without a fetch, and a
  test covers this. The `/uploads/<name>` form reads only from local disk and requires `_UPLOAD_NAME`
  (`^[0-9a-f]{32}\.(jpg|png|pdf)$`), so `..\..\sync.db` is refused. A foreign host before `/uploads/` reads the
  local file, never the host. With R2 off, nothing is fetched over HTTP.
- Size: limited to base64 size against `CLAIM_MAIL_MAX_MB` and checked before SMTP, item by item. The 12-photo
  stopper bounds the count, and the router's `MAX_REQUEST_BYTES` bounds inline bytes in the request.

**Seams between backend and frontend**
- Every server code in contract §2.3 reaches `failWords` or a dedicated branch. `incident_gone`, `told_other_way`
  and `preview_changed` redraw. `no_answer` says "may still have gone". `rate_limited` and `server_error` are
  synthesized by `claimCall` (contract §12.1).
- Field names (`busId`, `accidentAt`, `place`, `note`, `photos`, `attach`, `inc:<n>`, `cl:<n>`, `paper`,
  `licFront`, `licBack`) match on both sides. The policy key rule matches (`' ab 12 / 34 '` -> `AB12/34`, tested on
  both sides). Tick defaults match (licence off).
- Who writes what: the client writes the draft, told, `claimNo` and its own `*By`/`*At` (the server restamps).
  After a send the client does **not** `DB.put` the returned claim (`claims.js:1191`) and kicks a pull instead.
- `PHOTO_STORES` gains `incidents` and `claims` (`v2/sync.js:2211`), so `requeueUnsent` rebuilds their queue after
  a reload (`test_v2_claims.js` 5.1). These stores are not in `JOINED`, so a photo whose upload is not going travels
  inline in the record. That is the fallback the design intends (UX §6), and the server's `load_attachment` accepts
  it.
- `DB_VERSION` 29 -> 30 with `claims: 'id'`. `onupgradeneeded` creates missing stores. v1 has no such store and
  drops pulled records for unknown stores. `test_v2_outside_db.js` and `test_v2_boot.js` pass.
- Attention kind `claim` sits at `KINDS[12]` (checked: 13 kinds, `claim` last), is gated on `sendClaim`, and puts
  each row in band 1 or 3 based on the window.

**The flow as a supervisor (priority 5)**, by reading the code (it cannot be driven here). A tap on an Attention row
routes to People with `params.claim`. `claimFromRoute` opens the sheet, the preview fills it, and Send is the second
tap. From an incident: Save, then "Prepare the insurance claim", then Send. Both match UX §7's "2 taps when nothing
is missing". There is no confirmation dialog, and the button names the insurer and address (`sendWords`).

**Hardware floor**: `claims.css` uses tokens only. The only transition is `opacity`, with a reduced-motion override.
No `oklch`, `color-mix`, nesting or `@starting-style`. `:has()` is fine on Chrome 105+. `test_v2_claims.js` 4.3 and
4.4 (floor, no emoji) pass, and `scripts/check-css-floor.sh` result is below.

**Tests run**: `test_claim_mail.py`, `test_claim_guard.py`, `test_readscope.py`, `test_pullscope.py`,
`test_v2_claims.js` (every check has a mutant), `test_v2_attention.js`, `test_v2_boot.js`, `test_v2_buses.js`,
`test_v2_me.js`, `test_v2_outside_db.js`, `test_v2_people.js` and `test_v2_router.js` all pass. **Full sweep:** I ran all 113 non-browser `test_*.py` and `test_*.js` files. Six failed, and every one is on the
known baseline list: `test_pullcost.py`, `test_uploads.py`, `test_ui_overlay.js` (`spawn /bin/sh ENOENT`),
`test_v2_kit_server.js`, `test_v2_login.js` and `test_v2_words.js`. The words failure is
`v2\ui\states.js:183 "Updated "`, a file this branch does not touch. `scripts/check-css-floor.sh` says "within the
Chrome 109 floor". `predeploy-gate.sh` skipped itself because gstack is not installed.

**Checks broken on purpose** (in a throwaway worktree, since removed): deleting `keep(SENT_FIELDS)` turns
`test_claim_guard.py` red. Disabling `if to in refused` turns three `test_claim_mail.py` checks red. Removing the
send lock and the in-lock re-check turns "exactly one mail went" red. These checks are real.

## What I could not check

- **A real browser walk and tap count.** gstack is not installed and real-browser tests cannot run on this box, and
  `predeploy-gate.sh` skipped itself. The tap count above comes from reading the code, not from a measurement.
- **A send against a real mail server or R2**, and the production time budget. I sent no real mail and probed
  nothing in production. The contract's local figure (median 1,986 ms, 19.5 MB, stub SMTP) I did not re-measure.
  The owner still has to measure one real send (UX §6, contract §9d).
- **Postgres behaviour of the lock under true multi-container concurrency.** I reasoned from the PRIMARY KEY and
  READ COMMITTED semantics. Only SQLite was exercised.
- **Whether `overlay.js` still asks on other sheets** (finding 7).

## Fixes (2026-12-06)

| # | Finding | Commit |
|---|---|---|
| 1 | AUTH over an open connection | 81da847 (`smtp_no_tls`; 465 = SMTP_SSL; certificate and host name verified) |
| 2 | `sent_not_recorded` read as "Not sent", re-sendable | 0ea7fee |
| 3 | Send before the preview | 383f351 (client waits for a digest; server refuses an empty one) |
| 4 | Copies go when the insurer's address is refused | ad55273 (insurer RCPT first; RSET before any copy) |
| 5 | Crafted address / media type crash the send | 600c76f (fullmatch; clean 400) |
| 6 | Server English after a Hindi prefix | 68e4cde |
| 7 | `[data-kept]` unproven | 96a1891 (node check with mutants) |

Full `scripts/run-tests.py` after the fixes: the same 24 environmental baseline suites fail on this Windows box,
nothing new. Not run here: real-browser checks, a real mail server, Postgres under several containers.
