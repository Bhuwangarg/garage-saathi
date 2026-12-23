# Photos and papers open only for somebody signed in (UX)

Asked for in the list of 22 December, point 2, and answered by the owner the same evening: **only somebody signed in can
open them.** Today anybody who has a photo's address can open it, for ever, with no sign-in: `LIVE-ISSUES.md` 7 and 7b.

## What it is about

Every picture taken in the app is kept in the photo store under a long random address: licences and Aadhaar cards, faces,
check-in selfies, gate-check pictures, supplier bills, repairs before and after. The address cannot be guessed. But it can
get out: a screenshot of the address bar, a forwarded message, a shared computer, the phone of somebody who has left. Then
it opens for whoever has it, and nothing can stop it.

## The jobs

1. **A person signed in sees every picture exactly as today**, on every screen, in the same places, with nothing to press.
2. **Anybody else who opens a picture's address is told to sign in.** No picture, no name, nothing about whose it is.
3. **Somebody who leaves loses the pictures with their login**: the next time their phone reaches the server, and with them
   those the phone had kept. A session that has only run its twelve hours takes nothing away: the same person signs in again.
4. **A picture seen once is there again at once, also without signal.** The phone keeps it for thirty days. Signing out
   removes what the phone kept; a sign-out without signal is made good when the signal is back.
5. **A paper that is a PDF opens.** DigiLocker gives a licence as a PDF, and the older app took them. Saathi Next said "No
   photo of this document yet" of such a paper; it gets one row, **Open the PDF** / **PDF खोलें**, and the phone's own reader
   opens it.

## What does not change

- Nobody learns a new step. The only new words are those of the row for a PDF.
- Taking a picture, also without signal; a picture that waits for its upload; the pictures inside old records.
- Who may see whose papers on the screens. This is about the address of a picture, not about the screens.
- The list of names on the sign-in page. It carries no pictures.

## When it goes live: two steps, in this order

1. **The app goes live** and fetches its pictures through the garage's own server. From that moment new phones need the
   sign-in. The old addresses still open, because the photo store itself is still open to all: phones that have not
   fetched the new app yet need that.
2. **Some days later the owner closes the photo store**, once every phone has the new app. It is one switch in Cloudflare:
   R2, the bucket, Settings, Public Development URL, Disable. Only after this step are the old addresses dead. It can be
   switched on again the same way if anything is missing.

Between the two steps nothing is worse than today.

**Before step 2, two things to look at.** `/health` says `"read": "ok"` under `r2`: the server can fetch pictures with its own
keys. And the server's log has had no line "read by its public address" for some days: it has not needed the open address.
Until the store is closed nothing on any screen would show that it does, because such a picture still comes.

**Going back to an older version after step 2:** open the store again first (the same switch). The versions before this one
fetch every picture by its public address, and would show none.

## What it does not do

- It does not stop a person who is signed in from taking a screenshot or saving a picture.
- Somebody signed in who has a picture's address can open it whatever their role is. The addresses reach only those who
  receive the record, as today.
- The old apps (the ones before Saathi Next) show no pictures after step 2. Nobody should be on them; the server's log
  tells before the step is taken.

## Why through our own server and not with short-lived links

A short-lived link is still a link: copied from the address bar it opens for anybody until it runs out, and it changes
every few hours, so a phone would load the same faces again and again. Through our own server there is one address, it
never changes, the phone keeps the picture, and without the sign-in it opens for nobody.

## Costs (estimates, not measured)

About 300 new pictures a day, some 200 KB each, seen by a handful of people: well under half a gigabyte a day through the
server, a few dollars a month of what the hosting plan includes. The public address it replaces is "rate-limited and should
only be used for development purposes" in Cloudflare's own words, so this also takes away a limit nobody had noticed.
