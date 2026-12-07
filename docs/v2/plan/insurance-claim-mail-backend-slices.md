# Insurance claim mail — the backend cut

Stage 3, server side. Contract: `insurance-claim-mail-contract.md`. This round's lead built every slice
itself (no builders dispatched), in this order, one commit each; the cut is kept so the reviewer can check each
slice against its own files and its own tripwire.

| # | Slice | Files it owns | Its check (must go red when the slice is broken) |
|---|---|---|---|
| 1 | Auth and the read boundary (lands first) | `v2_perms.py` (`claims` row, `CLAIM_DRAFTERS`, `CLAIM_SENDERS`, `assert_claim_roles`); `sync_server.py` `WRITE_ROLES`, `perms_ok`; `test_readscope.py`, `test_pullscope.py` store lists | `test_claim_guard.py` "roles": an office, crew manager, store, mechanic, driver and conductor receive no claim and the SQL skips the store; drop a role from `WRITE_ROLES["claims"]` and the import raises |
| 2 | The `claims`, `incidents` and `meta/garage` push guards and the incident-delete cascade | `sync_server.py` `_guard_rules`, `_MERGE_STORES`, `_MERGE_BY_KEY`, `push()` | `test_claim_guard.py`: a forged `sentAt` is corrected away, a sent claim cannot be deleted, a claim number before told is refused, a bad insurer address is refused, an unsent claim dies with its incident |
| 3 | The mail: renderer, attachments, size, SMTP | `claim_mail.py` (new, stdlib only, the `wa_client.py` shape) | `test_claim_mail.py`: the UI §6 template line for line, licence off by default, a foreign URL never fetched, the size refusal names the items, each SMTP failure maps to its code |
| 4 | The two routes and the send lock | `sync_server.py` (`claim_preview`, `claim_send`, `/health` `mailSet`) | `test_claim_mail.py`: two presses send one mail, nothing is written as sent on a refusal, a store login is refused 403, `preview_changed` when the papers moved |
| 5 | The client data layer | `v2/db.js` (`claims`, v30), `v2/sync.js` (`STORES`, `claimPreview`, `claimSend`), `v2/caps.js` (`sendClaim`) | `test_v2_stale.js` / `test_v2_night.js`-style source checks in `test_claim_guard.py`; `test_v2_router.js` (a gated capability exists) |

Seams with the frontend are the contract's §11.
