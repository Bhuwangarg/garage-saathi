# Photos and papers open only for somebody signed in (UI and contract)

Reads `saathi-next-photos-signed-in-ux.md`. Chrome 109 floor. No new screen, no new style. One new row (section 3, PDF).

## 1. `GET /photos/<name>`

`<name>` is what the server called the upload: 32 hex digits and `.jpg`, `.png` or `.pdf` (`_UPLOAD_NAME`).

| Case | Answer |
|---|---|
| a name of another shape | 404 |
| no pass, or one that is not good (section 2), and no session token either | 401; for a browser that asks for a page (`Accept: text/html`) the page of section 5, else `{"error": "unauthorized"}`; `no-store` |
| the picture is there | 200, its bytes and type, `Cache-Control: private, max-age=2592000, immutable`, `X-Content-Type-Options: nosniff`, no CORS header |
| no such picture | 404, `private, max-age=600`: a page drawn again does not ask again for what was deleted |
| the photo store does not answer, or refuses | 502, `no-store` |

An `Authorization: Bearer` session is as good as a pass (for tools and tests).

The route is answered **before the server's start work and without the database**: a page of faces asks for twenty pictures at
once, and each may land on a container that has only just started. Nothing about it may cost a database connection.

Where the photo store is Cloudflare R2, the server reads the picture from the store's own private interface, signed with the
keys it uploads with. Where it is the local disk, from the disk. `GET /uploads/<name>` (local disk only) follows the same rule.

A store that keeps silent is waited for 10 seconds, and then by nobody for 15: the next pictures are answered 502 at once, and
after that quiet one request asks for all. A browser has six lines to this server where it speaks HTTP/1.1, and a page of
faces held all six: the records waited behind them (measured with a store that never answers: 1 pull in 34 seconds, 9 with
the quiet).

`GET /health` says in `r2.read` whether the signed reading works: "ok", or why not ("HTTP 403", "TimeoutError"). It asks the
store for a picture there is not, at most once in 5 minutes. `r2.ok` is about the uploads, which have a client of their own.

## 2. The pass

`<img>` carries no headers, so the sign-in is shown by a cookie:

```
gs_photos = <login id, percent-encoded>.<good until, seconds>.<signature>
HttpOnly; SameSite=Lax; Path=/; Max-Age=129600; Secure (when the request came over https)
```

- Signed with a key made from the photo store's secret and the deployment's kind (`VERCEL_ENV`; without a store: from the
  server's session secret), so that it can be checked without the database, and so that a pass from a preview with logins of
  its own opens nothing here.
- Good for 36 hours. `GET /pull` gives a new one when the request's pass is missing, wrong, for another login, or has less
  than 24 hours left. So a phone used every day always has one, and phones already signed in when this goes live get theirs
  with their next pull, a few seconds later. `POST /auth/login` gives one with its answer.
- `GET /pull` answered 401 takes it away. Was the login deleted, turned off or given another PIN, the browser is told to drop
  the pictures it kept as well (`Clear-Site-Data: "cache"`). A session that has only run its hours keeps those: the same person
  signs in again (`session_end()` tells the two apart by the signature, which covers the login's PIN).
- `POST /photos/out` does the same when a phone asks for it (section 3):

  | Asked with | Answer |
  |---|---|
  | no session | the pass goes, and what the browser kept |
  | a session that is good | what the browser kept goes; the pass is this person's |
  | a session that has only run its hours | nothing goes: `{"ok": true, "kept": true}` |
  | a session whose login is gone, or has another PIN | the pass goes, and what the browser kept |

- It opens pictures and nothing else. No other route reads it.

## 3. The app

One function in `next/kit.js`: `Kit.pic(address)`: the address to put in `src`, escaped.

- One of our uploads, wherever it says it lies (`https://<anything>/<32 hex>.<jpg|png|pdf>`, `/uploads/<name>`): `/photos/<name>`.
- Anything else (a picture still on the phone, `data:` or `blob:`; an icon): as it is.

Every `<img>` in `next/` whose picture comes out of a record takes its `src` from it. A check reads the files and fails when one
does not. **Records keep the address they have**, and new uploads are stored with the same kind of address as before: an
older phone still finds its picture until the store is closed.

**What a phone owes.** `POST /photos/out` is asked and nothing waits for it. What could not be asked stays written down on the
phone (`nextPicturesOut` in its storage) until the server has answered:

- *somebody signed out*, or
- *a session that ended while the app was shut*, with that session: from the sign-in page no pull asks the server anything, so
  only this tells a phone that its login was deleted. Signing in again with the PIN takes this one off the list.

It is asked at the sign-out, at each start and each sign-in, when the phone says that the signal is back, and after 4 seconds,
8, 16, up to every 5 minutes: a phone says so before anything gets through. A sign-out made good after somebody else has signed
in goes with their session, so that they keep their pass.

**A PDF paper** (a licence, an Aadhaar card and the like in the crew member's documents) gets one row above the pictures: "Open
the PDF" / "PDF खोलें" with "Front" or "Back" on the right. It is a link to `/photos/<name>.pdf` in a new tab. A PDF that never
left the phone it was added on lies in the record itself; browsers open no such address, so it is saved instead (`download`).

A picture that does not load the first time is asked for once more, after the next answer from the server: on a phone that was
off for two days the first pull brings the pass a moment after the first screen is drawn. Not loaded the second time: as today
(a face leaves the initials; any other leaves its empty tile).

## 4. The server's own readers

Two places fetch pictures by their public address today. Both read through the same private reader as section 1:

- the mail of an insurance claim (`claim_mail.load_attachment`);
- the reading of a gate check's pictures by the AI (`gate_ai.image_block`): the picture goes along as bytes instead of as an
  address.

Deleting a picture already goes by its name.

## 5. The page for somebody not signed in

Plain, small, both languages, no script:

> **Sign in to see this picture** / **यह फ़ोटो देखने के लिए साइन इन करें**
> Pictures from the garage open only for people who are signed in. / गैराज की फ़ोटो सिर्फ़ साइन इन किए हुए लोगों को दिखती हैं।
> [Open Garage Saathi]

It does not say whether there is such a picture.

## 6. Tests

- `test_photos_signed_in.py` (server): every row of section 1's table; a pass for another login, changed, run out, from
  another key; given by sign-in and by the first pull of a phone that has none; not given again while it is fresh; taken away
  by a 401 and by `/photos/out`; every row of the table in section 2; no other route takes it for a sign-in; no database is
  touched by a picture; the store's signature against the published example; a stand-in store that answers, refuses, and
  hangs, and the quiet after it; `/health`; the claim's mail and the gate check's reading with the public address closed.
- `test_next_photos.js` (node): `Kit.pic` for each kind of address; every `<img>` in `next/` uses it; what a phone owes, and
  when it asks.
- `test_next_photos_browser.js` (Chrome, real server): faces, a paper, a job card's pictures, a gate check's and a bill's are
  seen after sign-in with the old address closed; without signal once seen; after sign-out the address gives the page of
  section 5, also after a sign-out without signal once it is back; a phone with no pass gets one and draws the picture by
  itself; a PDF opens; the phone of somebody whose login was deleted opens nothing it had seen.

## 7. Build cut

1. Server: `photo_store.py` (the pass, the signature, the reader), the routes and `/pull`, `/auth/login` in `sync_server.py`,
   `claim_mail.py`, `gate_ai.py`, `test_photos_signed_in.py`.
2. App: `Kit.pic`, every `<img>` in `next/`, the second try, sign-out, the two `test_next_photos*.js`.
