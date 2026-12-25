/* Garage Saathi v2 -- round 3, returned: a phone camera's photo onto a job card, in a REAL Chrome against the REAL
 * server, with the upload limit the live site has (MAX_UPLOAD_MB=4).
 *   evidence/round3-check/RETURN-ORDER.md, point 1: "A photo from a phone camera cannot be put on a card."
 * Run: node test_v2_phone_photos_browser.js     Exits non-zero on any failure.
 *
 *   1. Four 12-megapixel pictures of over 4 MB, two before and two after, then Close: all four on the card at once,
 *      the card closes, and the server holds four links, each stored file under 200 KB and 900 px on its longest side.
 *   2. The same with no signal while the four are taken and Close is pressed, then signal.
 *   3. Thirty photos with no signal: none lost -- the phone's small storage either never refuses, or the person is
 *      told in words, once, when it does; with signal all thirty reach the server.
 *   4. A photo the server refuses (one queued as a build before this one queued it: not a JPEG): the next photo still
 *      uploads, the refused one is not tried again, and its tile says so.
 *   ROUND 3, RETURNED TWICE (evidence/round3-check/RETURN-ORDER-2.md): a photo could end up on a card twice, as its
 *   link and its bytes, on the device and on the server, by two roads. 5. A new card saved and its before photo chosen
 *   at once (road 1). 6. Uploads dropped while every other request gets through, then let through (road 2), with the
 *   owner's device saving the card's odometer meanwhile and, at the end, holding the card too. Each: the photo once, as
 *   its link, on the device, on the server, on the other device and in the tiles, and no tile left saying "Sending".
 *   7. A refused photo's words read in full at 1366 and at 390. Each was red on fa8606d.
 *   ROUND 3, RETURNED A THIRD TIME (the audit's ph4 "lost"): 8. A second photo taken while the card draws the first one:
 *   Take photo pressed again before the card has drawn the first photo, the card drawn under the open camera, then the
 *   second photo handed back to the button it was taken from: both photos on the card, each once, at this PC's speed,
 *   slowed 6 times, and slowed 6 times with the second press 400 ms later. Red on 090dcf9.
 *   AND (evidence/round3-check/RETURN-ORDER-3.md): 9. A card closed on a weak signal while its photos wait: nobody is
 *   told the server refused it, a part asked for meanwhile reaches the server, and the card is closed there by itself
 *   once its photos have gone, each once. 10. With no signal the person who pressed Close is not offered Sign off; with
 *   signal the card is closed on the server and waits for somebody else. 11. A full phone: four photos with no signal,
 *   Close, the page reloaded; with signal all four go and the card is closed on the server. 12. A card holding the old
 *   app's offline photos as bytes (the server has them): none says "Sending", one after photo, Close, and the server
 *   takes the close, each photo once, the old ones not uploaded again. Each red on 090dcf9.
 *   AND (evidence/round3-check/RETURN-ORDER-4.md, point 1): 13. A card closed on a weak signal while its photos wait, and
 *   the owner asks for a part on it from another device: the closer is told nothing about a change the server did not
 *   take, nothing is set aside, and once the photos have gone the server holds the close, the four photos once each and
 *   the owner's request. Red on ba3771a.
 *   25 Dec 2026: 14 (it stands after 8). Take photo held down while the card is to be drawn again, a photo having gone
 *   up: the drawing waits for the press, the camera opens, and the card is as high while a photo is sent as once it has
 *   gone. Red on 163f60c.
 * The pictures are made by the page's own canvas in the run's folder (v2_browser_kit.js bigPhoto), never kept here.
 *
 * EVERY TOUCH IS REAL INPUT (mouse presses, keys, the page's own file chooser); the page is READ from script, except in 4,
 * where the refused photo is put on the card and the waiting list from script, as an older build left it.
 *
 * RED ON THE COMMIT THIS STARTED FROM: git archive 098fe5b | tar -x -C <dir> && V2PHOTO_ROOT=<dir> V2PHOTO_KEEPGOING=1
 * node test_v2_phone_photos_browser.js. Knobs: V2PHOTO_PORT, V2PHOTO_ROOT, V2PHOTO_ONLY, V2PHOTO_KEEPGOING, CHROME_BIN,
 * PYTHON. No PIN is printed or kept: the accounts get random PINs when the server starts (v2_browser_kit.js).
 *
 * Round 7's branch, the audit's point 10 of 29 Nov: this file runs checks 1 to 7 (the first seven above) and
 * test_v2_phone_photos_2_browser.js checks 8 to 14, each with its own server and Chrome; the checks are in
 * v2_phone_photos_checks.js, unchanged. Knobs as above; the second file's are V2PHOTO2_PORT, V2PHOTO2_ROOT,
 * V2PHOTO2_ONLY, V2PHOTO2_KEEPGOING. */
'use strict';
require('./v2_phone_photos_checks.js')({ prefix: 'V2PHOTO', tag: 'photo', part: 1 });
