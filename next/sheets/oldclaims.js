/* Saathi Next -- Bring in old claims. Plain script, ES5; global NextOldClaims. Styles: next/sheets/insurance.css (oc-), and
 * importxl.css for the file button and the bar (ix-). Words: prefix oc. Test: test_next_oldclaims.js (real Chrome over next_cdp.js).
 * Spec: docs/v2/plan/old-claims-in-app-ui.md 2.1, 3, 4, 5.1, 6, 7. Contract: old-claims-in-app-contract.md 2.1, 2.2, 7.1, 7.3.
 * Slice OC4 of old-claims-in-app (docs/v2/plan/old-claims-in-app-frontend-slices.md).
 *
 * WHAT IS HERE: the sheet `oldClaims` (owner only, importOldClaims), which brings the open claims of the old insurance tracker into
 * Saathi. It is one state machine like importExcel's, choose -> reading -> found -> bringing -> done, and a refused file is the choose
 * state with one line under the file button.
 *
 * NOTHING IS WRITTEN UNTIL "BRING IN", AND THIS SHEET NEVER WRITES TO THE DEVICE AT ALL. Found is a preview: the owner's one look
 * at what is about to reach every supervisor's phone, so that one press must not be removed to save a tap, and there is no
 * confirm before or after it (the preview is the confirmation). The press sends the claims to the server in batches of 20, one
 * Sync.importOldClaims call each; the claims reach this device, like everyone's, by the next pull. Done's counts are the
 * SERVER'S answers, never the preview's: the preview counts "already in" from this device's copy, which may not be whole.
 *
 * THE RULES ARE NOT HERE. Reading the file, the tracker's field names, the told day, the Drive id out of a link, the nine
 * refusals of the server in the server's order and the groups of the preview are v2/claimrules.js's (ClaimRules.oldRead, oldIn,
 * oldJudge, oldPlan: contract 7.3), looked up at call time. This file draws what oldPlan answers and counts nothing itself.
 * The ONE place a plan entry becomes a request is requestOf() below: the contract's OldClaimIn is what oldIn built.
 *
 * THE LISTS UNDER THE COUNTS ARE BUILT WHEN THEIR DETAILS FIRST OPENS (the toggle event), never at Found: a file of 277 then
 * costs nothing until somebody looks, and a Core 2 Duo is never asked for 2,000 rows. At most 200 rows, then "{n} more not shown".
 * A count of 0 cannot open. The progress bar is scaleX set inline per batch with no transition: it reads out a count that moves
 * in steps. */
var NextOldClaims = (function (root) {
  'use strict';

  W.register({
    ocTitle: { en: 'Bring in old claims', hi: 'पुराने क्लेम लाइए' },
    ocRow: { en: 'Bring in old claims', hi: 'पुराने क्लेम लाइए' },
    ocRowSub: { en: 'Open claims from the insurance tracker', hi: 'बीमा ट्रैकर से खुले क्लेम' },
    ocRowSubDone: { en: '{n} brought in', hi: '{n} लाए गए' },
    ocRowSubDoneOne: { en: '1 brought in', hi: '{n} लाया गया' },
    ocWhat: { en: 'What this does', hi: 'यह क्या करता है' },
    ocWhat1: { en: "Brings the open claims in the tracker's claims file into Saathi.", hi: 'ट्रैकर की क्लेम फ़ाइल के खुले क्लेम सारथी में लाता है।' },
    ocWhat2: { en: 'Settled, closed and rejected claims stay in the tracker.', hi: 'सेटल, बंद और खारिज क्लेम ट्रैकर में ही रहते हैं।' },
    ocWhat3: { en: 'A claim already in Saathi is never changed. Running it twice is safe.', hi: 'जो क्लेम सारथी में पहले से है, वह नहीं बदलता। दो बार चलाना सुरक्षित है।' },
    ocWhat4: { en: 'Supervisors will see these claims and their Drive links.', hi: 'सुपरवाइज़र ये क्लेम और इनके Drive लिंक देखेंगे।' },
    ocChoose: { en: 'Choose the claims file', hi: 'क्लेम फ़ाइल चुनिए' },
    ocReading: { en: 'Reading the file', hi: 'फ़ाइल पढ़ रहे हैं' },
    /* ocFileName, not the spec's ocFile: claims.js registers ocFile as "Claim file", and two texts for one id throw at load
       (frontend cut 0.1.4, seam S5) */
    ocFileName: { en: 'File', hi: 'फ़ाइल' },
    ocInFile: { en: 'Claims in the file', hi: 'फ़ाइल में क्लेम' },
    ocToBring: { en: 'To bring in', hi: 'लाने हैं' },
    ocAlready: { en: 'Already in Saathi', hi: 'सारथी में पहले से' },
    ocLeftOut: { en: 'Left out', hi: 'छोड़े गए' },
    ocLinksOff: { en: 'Coming in without a link', hi: 'बिना लिंक के आएँगे' },
    /* these three are claims.js's too, with the same text: a difference throws at load, which is the tripwire (spec 5.2) */
    ocRowNo: { en: 'No. {no}', hi: 'नं. {no}' },
    ocRowNoNone: { en: 'No claim number', hi: 'क्लेम नंबर नहीं' },
    ocNoVehicle: { en: 'Vehicle not stated', hi: 'गाड़ी नहीं लिखी' },
    ocRowTNoDate: { en: '{reg} · accident day not known', hi: '{reg} · दुर्घटना की तारीख़ पता नहीं' },
    ocWhyNotOpen: { en: 'Not open: {stage}.', hi: 'खुला नहीं: {stage}।' },
    ocWhySameNo: { en: 'Claim number {no} is already on the claim for {reg}, accident {date}.', hi: 'क्लेम नंबर {no} पहले से {reg} के क्लेम पर है, दुर्घटना {date}।' },
    ocWhyNotRecord: { en: 'Not a claim record.', hi: 'यह क्लेम का रिकॉर्ड नहीं है।' },
    /* a real record with one field the server would refuse is named by that field (flow review, finding 2), not "not a claim record" */
    ocBadDate: { en: '{what} is not a date.', hi: '{what} तारीख़ नहीं है।' },
    ocBadNumber: { en: '{what} is not a number.', hi: '{what} संख्या नहीं है।' },
    ocBadText: { en: '{what} is not text, or is too long.', hi: '{what} लिखा हुआ पाठ नहीं है, या बहुत लंबा है।' },
    ocBadList: { en: '{what} is not a list, or is too long.', hi: '{what} सूची नहीं है, या बहुत लंबी है।' },
    ocBadOther: { en: '{what} cannot be read.', hi: '{what} पढ़ा नहीं जा सका।' },
    ocFldstage: { en: 'Stage', hi: 'स्टेज' },
    ocFldtoldOn: { en: 'Date the insurer was told', hi: 'बीमा कंपनी को बताने की तारीख़' },
    ocFldregisteredOn: { en: 'Registered date', hi: 'रजिस्टर की तारीख़' },
    ocFldaccidentDay: { en: 'Accident date', hi: 'दुर्घटना की तारीख़' },
    ocFldlastMailOn: { en: 'Last mail date', hi: 'आख़िरी मेल की तारीख़' },
    ocFldvehicle: { en: 'Vehicle', hi: 'गाड़ी' },
    ocFldplace: { en: 'Place', hi: 'जगह' },
    ocFldclaimNo: { en: 'Claim number', hi: 'क्लेम नंबर' },
    ocFldinsurer: { en: 'Insurer', hi: 'बीमा कंपनी' },
    ocFldoffice: { en: 'Insurer office', hi: 'बीमा कंपनी का दफ़्तर' },
    ocFldworkshop: { en: 'Workshop', hi: 'वर्कशॉप' },
    ocFldpolicyNo: { en: 'Policy number', hi: 'पॉलिसी नंबर' },
    ocFlddriver: { en: 'Driver', hi: 'ड्राइवर' },
    ocFldmode: { en: 'Mode', hi: 'तरीका' },
    ocFlddocsPending: { en: 'Documents pending', hi: 'बाकी काग़ज़' },
    ocFldamountClaimed: { en: 'Amount claimed', hi: 'क्लेम की रकम' },
    ocFldsurveyor: { en: 'Surveyor', hi: 'सर्वेयर' },
    ocFldnextAction: { en: 'Next action', hi: 'अगला काम' },
    ocWhyToldLater: { en: 'The day the insurer was told is after today.', hi: 'बीमा कंपनी को बताने का दिन आज के बाद का है।' },
    ocWhyAccLater: { en: 'The accident day is after today.', hi: 'दुर्घटना का दिन आज के बाद का है।' },
    ocWhyNotRecordT: { en: 'Record {n} in the file', hi: 'फ़ाइल का रिकॉर्ड {n}' },
    ocLinkFileOff: { en: 'The claim file link is not a Google Drive link. The claim comes in without it.', hi: 'क्लेम फ़ाइल का लिंक Google Drive का नहीं है। क्लेम उसके बिना आएगा।' },
    ocLinkFolderOff: { en: 'The claim folder link is not a Google Drive link. The claim comes in without it.', hi: 'क्लेम फ़ोल्डर का लिंक Google Drive का नहीं है। क्लेम उसके बिना आएगा।' },
    ocLinkBothOff: { en: 'Neither link is a Google Drive link. The claim comes in without them.', hi: 'कोई भी लिंक Google Drive का नहीं है। क्लेम उनके बिना आएगा।' },
    /* the fields the preview checks for (flow review, finding 1): a name the reader knows that no record in the file has */
    ocAbsent: { en: 'No record in this file has {what} ({field}). Check the file before bringing it in.', hi: 'इस फ़ाइल के किसी भी रिकॉर्ड में {what} ({field}) नहीं है। लाने से पहले फ़ाइल जाँच लीजिए।' },
    ocAbsentfile: { en: 'a Drive file link', hi: 'Drive फ़ाइल लिंक' },
    ocAbsentfolder: { en: 'a Drive folder link', hi: 'Drive फ़ोल्डर लिंक' },
    ocAbsentaccident: { en: 'an accident date', hi: 'दुर्घटना की तारीख़' },
    ocAbsenttold: { en: 'a date the insurer was told', hi: 'बीमा कंपनी को बताने की तारीख़' },
    ocAbsentclaimNo: { en: 'a claim number', hi: 'क्लेम नंबर' },
    ocAbsentinsurer: { en: 'an insurer', hi: 'बीमा कंपनी' },
    ocAbsentdue: { en: 'a next-action due date', hi: 'अगले काम की तारीख़' },
    ocCut: { en: '{n} more not shown.', hi: '{n} और नहीं दिखाए।' },
    ocNotSynced: { en: 'This device has not finished loading the claims, so "Already in Saathi" may be too low. The server checks every claim again when you press Bring in.', hi: 'इस डिवाइस पर क्लेम पूरे नहीं आए, इसलिए "सारथी में पहले से" कम हो सकता है। "लाइए" दबाने पर सर्वर हर क्लेम फिर जाँचेगा।' },
    ocAnother: { en: 'Choose another file', hi: 'दूसरी फ़ाइल चुनिए' },
    ocBring: { en: 'Bring in {n} claims', hi: '{n} क्लेम लाइए' },
    ocBringOne: { en: 'Bring in 1 claim', hi: '1 क्लेम लाइए' },
    ocNothing: { en: 'Nothing to bring in. Every claim in this file is already in Saathi or left out.', hi: 'लाने को कुछ नहीं। इस फ़ाइल का हर क्लेम सारथी में पहले से है या छोड़ा गया।' },
    ocNoNet: { en: 'No connection. Bringing claims in needs a connection.', hi: 'कनेक्शन नहीं। क्लेम लाने के लिए कनेक्शन चाहिए।' },
    ocBringing: { en: 'Bringing in', hi: 'ला रहे हैं' },
    ocProgress: { en: '{done} of {n}', hi: '{n} में से {done}' },
    ocKeepOpen: { en: 'Keep this open until it finishes.', hi: 'पूरा होने तक इसे खुला रखिए।' },
    ocBrought: { en: 'Brought in', hi: 'लाए गए' },
    ocNotGone: { en: 'Did not go', hi: 'नहीं गए' },
    ocWhyNoNet: { en: 'The connection dropped. Run it again.', hi: 'कनेक्शन टूट गया। फिर चलाइए।' },
    ocDoneFoot: { en: 'The claims are in Money, Insurance claims. Supervisors get them the next time their phone connects.', hi: 'क्लेम पैसा, बीमा क्लेम में हैं। सुपरवाइज़र को अगली बार फ़ोन जुड़ने पर मिलेंगे।' },
    ocRunAgainSafe: { en: 'Running it again sends only the claims that did not go.', hi: 'फिर चलाने पर सिर्फ़ वही क्लेम जाएँगे जो नहीं गए।' },
    ocRunAgain: { en: 'Run it again', hi: 'फिर चलाइए' },
    ocClose: { en: 'Done', hi: 'हो गया' },
    ocCloseQ: { en: 'Close without bringing them in?', hi: 'बिना लाए बंद करें?' },
    ocCloseMsg: { en: 'The file is read. Nothing is brought in yet.', hi: 'फ़ाइल पढ़ ली गई। अभी कुछ नहीं लाया गया।' },
    ocCloseOk: { en: 'Close', hi: 'बंद कीजिए' },
    ocKeep: { en: 'Keep it open', hi: 'खुला रखिए' },
    ocStopQ: { en: 'Stop bringing them in?', hi: 'लाना रोकें?' },
    ocStopMsg: { en: '{n} are in. The rest are not. Run it again later to bring in the rest.', hi: '{n} आ गए। बाकी नहीं। बाकी लाने के लिए बाद में फिर चलाइए।' },
    ocStop: { en: 'Stop', hi: 'रोकिए' },
    ocKeepGoing: { en: 'Keep going', hi: 'चलने दीजिए' },
    ocStopped: { en: 'Stopped. {done} of {n} brought in.', hi: 'रोका। {n} में से {done} लाए गए।' },
    ocBadFile: { en: 'Could not read this file. Get the claims file from the tracker again and choose it.', hi: 'यह फ़ाइल नहीं पढ़ी जा सकी। ट्रैकर से क्लेम फ़ाइल फिर लेकर चुनिए।' },
    ocNotClaims: { en: 'This is not a claims file from the insurance tracker.', hi: 'यह बीमा ट्रैकर की क्लेम फ़ाइल नहीं है।' },
    ocTooBig: { en: 'This file is too big. The most is 5 MB.', hi: 'फ़ाइल बहुत बड़ी है। ज़्यादा से ज़्यादा 5 MB।' },
    ocTooMany: { en: 'This file has {n} claims. The most at once is 2,000.', hi: 'इस फ़ाइल में {n} क्लेम हैं। एक बार में ज़्यादा से ज़्यादा 2,000।' },
    ocEmptyFile: { en: 'This file has no claims in it.', hi: 'इस फ़ाइल में कोई क्लेम नहीं है।' },
    adPl_oldClaims: { en: 'Bring in old claims', hi: 'पुराने क्लेम लाइए' }
  });

  /* UI 2.1: the refusals that keep a Core 2 Duo from parsing something it cannot finish. Guards, not policy. */
  var MAX_BYTES = 5 * 1024 * 1024;
  var MAX_RECORDS = 2000;
  var BATCH = 20;            // a starting value, not a measured one (UI 2.1)
  var LIST_MAX = 200;
  var ACCEPT = '.json,application/json';

  function esc(s) { return root.Kit.esc(s); }
  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function fmtN(n) { return root.fmt && root.fmt.groupIndian ? root.fmt.groupIndian(Number(n)) : String(n); }
  /* a word with its values; a count of exactly one takes the id's One form (InsureWords.say) */
  function say(id, vals, n) { var I = root.InsureWords; return I && I.say ? I.say(id, vals, n) : W.t(id, vals); }
  function dayText(d) { var I = root.InsureWords, s = I && I.day ? I.day(d) : ''; return s || String(d || ''); }
  function stageText(code) { var I = root.InsureWords; return I && I.trackerStage ? I.trackerStage(code) : String(code || ''); }
  function synced() { var N = root.NextImport; return !!(N && N.synced && N.synced()); }

  /* ===== Reading and counting: ClaimRules' rules, in this sheet's words ================================== */

  var READ_CODE = { bad_file: 'bad', not_claims: 'notClaims', empty: 'empty', too_many: 'tooMany' };

  /* text (and its size in bytes, when known) -> { ok: true, records } | { ok: false, code, n? }. The size is judged first, before a
     byte is parsed. */
  function read(text, bytes) {
    if (typeof bytes === 'number' && bytes > MAX_BYTES) return { ok: false, code: 'tooBig' };
    var C = root.ClaimRules;
    if (!C || typeof C.oldRead !== 'function') return { ok: false, code: 'bad' };
    var r = C.oldRead(String(text == null ? '' : text));
    if (r.ok) return { ok: true, records: r.records };
    var out = { ok: false, code: READ_CODE[r.code] || 'bad' };
    if (out.code === 'tooMany') out.n = r.n;
    return out;
  }

  /* the field oldJudge named for a record it would refuse (OLD_KEYS), and the kind of thing it should have been */
  var BAD_KIND = { toldOn: 'ocBadDate', registeredOn: 'ocBadDate', accidentDay: 'ocBadDate', lastMailOn: 'ocBadDate', amountClaimed: 'ocBadNumber',
    stage: 'ocBadText', vehicle: 'ocBadText', place: 'ocBadText', claimNo: 'ocBadText', insurer: 'ocBadText', office: 'ocBadText',
    workshop: 'ocBadText', policyNo: 'ocBadText', driver: 'ocBadText', mode: 'ocBadList', docsPending: 'ocBadList',
    surveyor: 'ocBadOther', nextAction: 'ocBadOther' };

  var WHY_LINK = { file: 'ocLinkFileOff', folder: 'ocLinkFolderOff', both: 'ocLinkBothOff' };

  /* One line of ClaimRules.oldPlan as an item this sheet draws. `why` is the id of the reason's word and `whyVals` its values. */
  function itemOf(e, records, group) {
    var v = e.view, it = { rec: records[e.index], index: e.index, trackerId: e.item ? e.item.trackerId : '', reg: v.reg, vehicle: v.vehicle,
      accidentDay: v.accidentDay, claimNo: v.claimNo, insurer: v.insurer, why: '', whyVals: {}, code: e.code, item: e.item, left: group === 'leftOut' };
    if (group === 'leftOut') {
      if (e.code === 'not_open') { it.why = 'ocWhyNotOpen'; it.whyVals = { stage: stageText(e.stage) }; }
      else if (e.code === 'same_claim_no') {
        var m = e.match || {};
        it.why = 'ocWhySameNo';
        it.whyVals = { no: v.claimNo, reg: m.reg || W.t('ocNoVehicle'), date: m.accidentDay ? dayText(m.accidentDay) : '' };
      } else if (e.code === 'told_later') {
        it.why = 'ocWhyToldLater';
      } else if (e.code === 'accident_later') {
        it.why = 'ocWhyAccLater';
      } else if (e.code === 'bad_record' && BAD_KIND[e.field]) {
        it.why = BAD_KIND[e.field]; it.whyVals = { what: W.t('ocFld' + e.field) };
      } else it.why = 'ocWhyNotRecord';        // not a record, and the refusals the spec has no sentence for (see the report)
    } else if (group === 'linksOff') {
      it.why = WHY_LINK[e.which] || 'ocLinkBothOff'; it.which = e.which;
    }
    return it;
  }

  /* records (the file's), claims (every claims row on this device, deleted included), buses -> the preview's four groups. Nothing is
     written. */
  function count(records, claims, buses) {
    var C = root.ClaimRules, out = { inFile: 0, toBring: [], already: [], leftOut: [], linksOff: [], absent: [] };
    if (!C || typeof C.oldPlan !== 'function') return out;
    var p = C.oldPlan(records, { claims: claims || [], buses: buses || [], now: Date.now() });
    out.inFile = p.inFile.length;
    out.absent = (p.absent || []).map(function (x) { return { key: x.key, field: x.field }; });
    ['toBring', 'already', 'leftOut', 'linksOff'].forEach(function (g) {
      out[g] = p[g].map(function (e) { return itemOf(e, records, g); });
    });
    return out;
  }

  function batches(items) {
    var out = [], i;
    for (i = 0; i < (items || []).length; i += BATCH) out.push(items.slice(i, i + BATCH));
    return out;
  }

  /* THE ONE MAPPING from what the preview holds to what goes to the server. The shape is the contract's OldClaimIn (2.1), and
     ClaimRules.oldIn built it from the tracker's record when the file was counted: a change of the contract's shape lands there and
     here, and nowhere else. */
  function requestOf(it) { return it.item; }

  /* ===== Bringing in: batches, in order, the server's answers kept as they came ============================== */

  /* The answer of one call as a list of per-claim answers, or null when the call as a whole did not answer 200. The contract's
     body is { ok, results: [{ trackerId, outcome, reason }] } in request order; a bare list of those is read the same. */
  function answersOf(r, size) {
    var list = Array.isArray(r) ? r : (r && r.ok !== false && Array.isArray(r.results) ? r.results : null);
    return list && list.length === size ? list : null;
  }

  /* items -> Promise of { n, done, added, already, refused, gone: [{ it, text }], stopped }.
     hooks: { onBatch(done, n), stop() -> bool }. Never rejects. A batch that did not answer fails whole, and nothing after it is sent
     (offline in the middle: the batch in flight fails, the rest are not sent). `text` is the server's own sentence, or the word
     ocWhyNoNet's text. The server's counts are summed; the device counts none of its own. */
  function run(items, hooks) {
    hooks = hooks || {};
    var res = { n: items.length, done: 0, added: 0, already: 0, refused: 0, gone: [], stopped: false };
    var jobs = batches(items), at = 0, failed = false;
    function noNet() { return W.t('ocWhyNoNet'); }
    function lose(list, text) { list.forEach(function (it) { res.gone.push({ it: it, text: text }); }); }
    return new Promise(function (resolve) {
      function next() {
        if (at >= jobs.length) { resolve(res); return; }
        var job = jobs[at++];
        if (failed) { lose(job, noNet()); res.done += job.length; next(); return; }
        if (hooks.stop && hooks.stop()) { res.stopped = true; failed = true; lose(job, noNet()); res.done += job.length; next(); return; }
        var call;
        try {
          var S = root.Sync;
          call = S && typeof S.importOldClaims === 'function' ? Promise.resolve(S.importOldClaims(job.map(requestOf))) : Promise.reject(new Error('no Sync.importOldClaims'));
        } catch (e) { call = Promise.reject(e); }
        call.then(function (r) {
          var list = answersOf(r, job.length);
          if (!list) {
            /* the call as a whole did not answer 200: nothing of it is known to have landed, so every claim in it did not go. The
               server's own sentence is shown when it gave one for a refusal; no answer at all is the dropped connection. */
            failed = true;
            lose(job, r && r.code !== 'no_answer' && r.status && typeof r.error === 'string' && r.error ? r.error : noNet());
            return;
          }
          job.forEach(function (it, i) {
            var a = list[i] || {};
            if (a.outcome === 'added') res.added++;
            else if (a.outcome === 'already') res.already++;
            else { res.refused++; res.gone.push({ it: it, text: typeof a.reason === 'string' && a.reason ? a.reason : noNet() }); }
          });
        }, function () { failed = true; lose(job, noNet()); }).then(function () {
          res.done += job.length;
          if (hooks.onBatch) { try { hooks.onBatch(res); } catch (e) { /* the screen is not the work */ } }
          setTimeout(next, 0);
        });
      }
      next();
    });
  }

  /* ===== Drawing =========================================================================================== */

  function lineHtml(cls, text) { return '<span class="' + cls + '">' + esc(text) + '</span>'; }

  /* A claim as one row: the registration if it matches a bus, else the tracker's vehicle text (blank: ocNoVehicle), and the accident
     day. `left`: a record with no vehicle and no day is named by its place in the file. */
  function titleOf(it, left) {
    if (left && !it.reg && !it.vehicle && !it.accidentDay) return W.t('ocWhyNotRecordT', { n: fmtN(it.index + 1) });
    var reg = it.reg || it.vehicle || W.t('ocNoVehicle');
    return it.accidentDay ? W.t('csRowT', { reg: reg, date: dayText(it.accidentDay) }) : W.t('ocRowTNoDate', { reg: reg });
  }

  function numberLine(it) {
    return (it.claimNo ? W.t('ocRowNo', { no: it.claimNo }) : W.t('ocRowNoNone')) + (it.insurer ? ' · ' + it.insurer : '');
  }

  /* kind: 'plain' (to bring in, already in), 'why' (left out, links off) or 'gone' (Done: the server's own sentence per claim) */
  function listRow(it, kind, text) {
    var sub = kind === 'plain' ? lineHtml('oc-l', numberLine(it)) : lineHtml('oc-l oc-why', kind === 'gone' ? text : W.t(it.why, it.whyVals));
    return root.Kit.row({ title: titleOf(it, kind === 'why' && it.left), sub: { html: sub } });
  }

  function listHtml(entries, kind) {
    var shown = entries.slice(0, LIST_MAX), rows = shown.map(function (e) { return kind === 'gone' ? listRow(e.it, 'gone', e.text) : listRow(e, kind); });
    var cut = entries.length - shown.length;
    return '<div class="oc-list">' + rows.join('') + (cut > 0 ? '<p class="oc-cut">' + esc(W.t('ocCut', { n: fmtN(cut) })) + '</p>' : '') + '</div>';
  }

  /* a count: <details> whose summary is a k-row (the kit's row, its tag changed). A count of 0 cannot open: aria-disabled, no
     chevron. Its list is not here; it is built on the first toggle. */
  function countHtml(key, label, n, tone) {
    var K = root.Kit, r = K.row({ title: label, right: { text: fmtN(n), tone: n > 0 ? tone : undefined }, chevron: n > 0 });
    r = r.replace(/^<div class="k-row"/, '<summary class="k-row k-row-tap oc-sum"' + (n > 0 ? '' : ' aria-disabled="true"')).replace(/<\/div>$/, '</summary>');
    return '<details data-oc="' + key + '">' + r + '</details>';
  }

  function whatGroup() {
    var K = root.Kit;
    function line(icon, id) { return K.row({ icon: { name: icon, tone: 'grey' }, title: { html: '<span class="sh-wrap">' + esc(W.t(id)) + '</span>' } }); }
    return K.group({ head: W.t('ocWhat'), rows: [line('doc', 'ocWhat1'), line('check-circle', 'ocWhat2'), line('clock', 'ocWhat3'), line('lock', 'ocWhat4')] });
  }

  function pickHtml(label, disabled) {
    return '<label class="k-btn k-btn-secondary ix-pick"' + (disabled ? ' aria-disabled="true"' : '') + '><span>' + esc(label) + '</span>' +
      (disabled ? '' : '<input type="file" class="k-vh" accept="' + esc(ACCEPT) + '">') + '</label>';
  }

  var REFUSAL = { bad: 'ocBadFile', notClaims: 'ocNotClaims', tooBig: 'ocTooBig', tooMany: 'ocTooMany', empty: 'ocEmptyFile' };
  function refusalText(r) { return W.t(REFUSAL[r.code] || 'ocBadFile', { n: r.n === undefined ? '' : fmtN(r.n) }); }

  function chooseBody(errMsg) {
    return whatGroup() + pickHtml(W.t('ocChoose'), false) + (errMsg ? '<p class="sh-err" role="alert">' + esc(errMsg) + '</p>' : '');
  }

  function foundBody(name, p) {
    var K = root.Kit;
    var out = K.group({ rows: [
      K.row({ title: W.t('ocFileName'), sub: { html: '<span class="sh-wrap">' + esc(name) + '</span>' } }),
      K.row({ title: W.t('ocInFile'), right: { text: fmtN(p.inFile) } })
    ] });
    out += '<section class="k-groupw"><div class="k-group oc-counts">' +
      countHtml('toBring', W.t('ocToBring'), p.toBring.length, 'green') + countHtml('already', W.t('ocAlready'), p.already.length) +
      countHtml('leftOut', W.t('ocLeftOut'), p.leftOut.length) + countHtml('linksOff', W.t('ocLinksOff'), p.linksOff.length) + '</div></section>';
    /* not a block: the press stays as it was. It is the owner's one look before a press that cannot be undone. */
    p.absent.forEach(function (x) {
      out += '<p class="oc-absent" data-oc-absent="' + esc(x.key) + '">' + esc(W.t('ocAbsent', { what: W.t('ocAbsent' + x.key), field: x.field })) + '</p>';
    });
    if (!synced()) out += '<p class="sh-fact">' + esc(W.t('ocNotSynced')) + '</p>';
    out += K.group({ rows: [K.row({ act: 'ocAgain', title: { html: '<span class="k-link">' + esc(W.t('ocAnother')) + '</span>' } })] });
    return out + '<p class="sh-err" id="oc-err" role="alert" hidden></p>';
  }

  function bringingBody(done, n) {
    var K = root.Kit;
    return K.group({ rows: [K.row({ title: { html: '<span id="oc-prog" aria-live="polite">' + esc(W.t('ocProgress', { done: fmtN(done), n: fmtN(n) })) + '</span>' } })] }) +
      '<div class="ix-bar"><i id="oc-bar" style="transform: scaleX(' + scale(done, n) + ')"></i></div>' +
      '<p class="sh-fact">' + esc(W.t('ocKeepOpen')) + '</p>';
  }

  function scale(done, n) { return n ? (done / n).toFixed(3) : '0'; }

  function doneBody(t, gone) {
    var K = root.Kit, rows = [
      K.row({ title: W.t('ocBrought'), right: { text: fmtN(t.added), tone: t.added > 0 ? 'green' : undefined } }),
      K.row({ title: W.t('ocAlready'), right: { text: fmtN(t.already) } })
    ];
    if (gone.length) {
      var s = K.row({ title: W.t('ocNotGone'), right: { text: fmtN(gone.length), tone: 'red' }, chevron: true })
        .replace(/^<div class="k-row"/, '<summary class="k-row k-row-tap oc-sum"').replace(/<\/div>$/, '</summary>');
      rows.push('<details data-oc="gone">' + s + '</details>');
    }
    var out = K.group({ rows: rows }) + '<p class="sh-fact">' + esc(W.t('ocDoneFoot')) + '</p>';
    if (gone.length) out += '<p class="sh-fact">' + esc(W.t('ocRunAgainSafe')) + '</p>';
    return '<div class="oc-arrive">' + out + '</div>';
  }

  function setFooter(h, html) {
    var a = h.el.querySelector('.k-sheet-act');
    if (!a) return;
    a.innerHTML = html;
    a.style.display = html ? '' : 'none';
  }

  function lockedSpec() {
    return { name: 'oldClaims', title: W.t('ocTitle'), sub: ' ', detent: 'large', modal: true,
      body: root.Kit.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  /* ===== The sheet ========================================================================================== */

  function spec(args, ctx) {
    if (!ctx.can('importOldClaims')) return lockedSpec();
    var cc = { title: W.t('ocCloseQ'), body: W.t('ocCloseMsg'), ok: W.t('ocCloseOk'), cancel: W.t('ocKeep') };
    var live = { closed: false, bringing: false, stop: false, off: null };
    return {
      name: 'oldClaims', title: W.t('ocTitle'), sub: ' ', detent: 'large', modal: true,
      body: chooseBody(''),
      actions: [''],
      /* the kit reads these words when it asks, so changing them in place is how "Stop bringing them in?" replaces "Close without
         bringing them in?". A sheet with confirmClose opens dirty; wire() makes it clean until a file is read. */
      confirmClose: cc,
      onClose: function () {
        live.closed = true;
        if (live.bringing) live.stop = true;
        if (live.off && root.removeEventListener) { root.removeEventListener('online', live.off); root.removeEventListener('offline', live.off); }
      },
      onOpen: function (h) { wire(h, ctx, cc, live); }
    };
  }

  function wire(h, ctx, cc, live) {
    var K = root.Kit, el = h.el, D = root.DB;
    var state = 'choose', fileName = '', plan = null, errMsg = '', totals = null, gone = [], busy = false;

    function q(sel) { return el.querySelector(sel); }

    /* the kit marks a sheet dirty (so closing asks first) when an `input` event bubbles inside it. One, after Found draws. */
    function markDirty() {
      var d = el.ownerDocument, ev = d && d.createEvent ? d.createEvent('Event') : null;
      if (ev) { ev.initEvent('input', true, false); el.dispatchEvent(ev); }
    }

    function bindPick() {
      var inp = q('.ix-pick input[type="file"]');
      if (inp) inp.addEventListener('input', function (ev) { ev.stopPropagation(); });
    }

    function footer() {
      if (live.closed) return;
      if (state === 'found') {
        var n = plan.toBring.length;
        setFooter(h, K.button({ label: n === 1 ? W.t('ocBringOne') : say('ocBring', { n: n }, n), act: 'ocBring', control: 'oc-bring', disabled: n === 0 || offline(),
          hint: n === 0 ? W.t('ocNothing') : (offline() ? W.t('ocNoNet') : '') }));
      } else if (state === 'bringing') {
        setFooter(h, K.button({ label: W.t('ocBringing'), act: 'ocBring', disabled: true }));
      } else if (state === 'done') {
        setFooter(h, gone.length ?
          K.button({ label: W.t('ocRunAgain'), act: 'ocBring', disabled: offline(), hint: offline() ? W.t('ocNoNet') : '' }) + K.button({ label: W.t('ocClose'), kind: 'secondary', act: 'ocClose' }) :
          K.button({ label: W.t('ocClose'), act: 'ocClose' }));
      } else setFooter(h, '');
    }

    function draw() {
      if (live.closed) return;
      if (state === 'choose') { h.update(chooseBody(errMsg)); bindPick(); }
      else if (state === 'reading') h.update(whatGroup() + pickHtml(W.t('ocReading'), true) + K.skeleton(2));
      else if (state === 'found') h.update(foundBody(fileName, plan));
      else if (state === 'bringing') h.update(bringingBody(0, busy));
      else if (state === 'done') h.update(doneBody(totals, gone));
      footer();
    }

    function refuse(r) { state = 'choose'; errMsg = refusalText(r); plan = null; h.clean(); draw(); }

    function readFile(file) {
      state = 'reading'; errMsg = ''; draw();
      fileName = String(file.name || '');
      /* one yield, so "Reading the file" paints before the parse takes the thread */
      setTimeout(function () {
        if (live.closed) return;
        if (file.size > MAX_BYTES) { refuse({ code: 'tooBig' }); return; }
        Promise.resolve(file.text ? file.text() : new Promise(function (ok, no) {
          var fr = new root.FileReader(); fr.onload = function () { ok(fr.result); }; fr.onerror = no; fr.readAsText(file);
        })).then(function (text) {
          var r = read(text, file.size);
          if (!r.ok) { if (!live.closed) refuse(r); return null; }
          return Promise.all([D._rawAll('claims'), D._rawAll('buses')]).then(function (rows) {
            if (live.closed) return;
            plan = count(r.records, rows[0], rows[1]);
            state = 'found'; draw(); markDirty();
            var first = q('.oc-counts summary'); if (first && first.focus) first.focus();
          });
        }).then(null, function () { if (!live.closed) refuse({ code: 'bad' }); });
      }, 0);
    }

    el.addEventListener('change', function (ev) {
      var t = ev && ev.target;
      if (!t || t.type !== 'file' || state !== 'choose') return;
      var f = t.files && t.files[0];
      if (f) readFile(f);
    });

    /* A count's list is built when it first opens, and never before. */
    el.addEventListener('toggle', function (ev) {
      var d = ev.target;
      if (!d || !d.getAttribute || d.getAttribute('data-oc') === null || !d.open || d.querySelector('.oc-list')) return;
      var key = d.getAttribute('data-oc');
      if (key === 'gone') d.insertAdjacentHTML('beforeend', listHtml(gone, 'gone'));
      else if (plan) d.insertAdjacentHTML('beforeend', listHtml(plan[key], key === 'toBring' || key === 'already' ? 'plain' : 'why'));
    }, true);

    /* a count of 0 does not open */
    el.addEventListener('click', function (ev) {
      var s = ev.target && ev.target.closest ? ev.target.closest('summary.oc-sum') : null;
      if (s && s.getAttribute('aria-disabled') === 'true') ev.preventDefault();
    });

    /* ON POINTERDOWN THE LABEL CHANGES BEFORE ANY WORK STARTS, so a slow PC shows the press inside 100 ms. A press that ends with no
       click (dragged off) puts the label back. */
    var bringLabel = null;
    function bringBtn() { return q('.k-sheet-act [data-act="ocBring"]'); }
    el.addEventListener('pointerdown', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('.k-sheet-act [data-act="ocBring"]') : null;
      if (!b || b.getAttribute('aria-disabled') === 'true' || (state !== 'found' && state !== 'done') || offline()) return;
      var s = b.querySelector('span');
      if (s) { bringLabel = s.textContent; s.textContent = W.t('ocBringing'); }
    });
    function giveLabelBack() {
      setTimeout(function () {
        var b = bringBtn(), s = b && b.querySelector('span');
        /* Put the label back only where the press started nothing: the button is still the one pressed (state found or done) and still
           says "Bringing in". A press that began the work has redrawn the footer, so at Done after a fast failure the button says "Run
           it again" and is left alone: the saved "Bring in {n} claims" is not its label. A press dragged off (pointercancel, no click)
           leaves "Bringing in" on the button at Found or at Done, and this is what takes it off. */
        if (s && bringLabel !== null && (state === 'found' || state === 'done') && s.textContent === W.t('ocBringing')) s.textContent = bringLabel;
        bringLabel = null;
      }, 500);
    }
    el.addEventListener('pointerup', giveLabelBack);
    el.addEventListener('pointercancel', giveLabelBack);

    K.on(el, 'ocAgain', function () { state = 'choose'; errMsg = ''; plan = null; h.clean(); draw(); });
    K.on(el, 'ocClose', function () { h.close(); });

    K.on(el, 'ocBring', function () {
      if (busy || (state !== 'found' && state !== 'done') || !ctx.can('importOldClaims')) return;
      var items = state === 'found' ? plan.toBring : gone.map(function (g) { return g.it; });
      if (!items.length) return;
      if (offline()) {
        var e = q('#oc-err');
        if (e) { e.textContent = W.t('ocNoNet'); e.hidden = false; } else K.toast(W.t('ocNoNet'));
        footer();
        return;
      }
      if (root.App && root.App.count) root.App.count('oldClaims:bring');
      var first = state === 'found';
      busy = items.length; state = 'bringing'; live.bringing = true; draw();
      h.dirty(true);
      cc.title = W.t('ocStopQ'); cc.ok = W.t('ocStop'); cc.cancel = W.t('ocKeepGoing'); cc.body = W.t('ocStopMsg', { n: '0' });
      var total = items.length;
      run(items, {
        stop: function () { return live.stop; },
        onBatch: function (r) {
          cc.body = W.t('ocStopMsg', { n: fmtN(r.added + r.already) });
          if (live.closed) return;
          var p = q('#oc-prog'), b = q('#oc-bar');
          if (p) p.textContent = W.t('ocProgress', { done: fmtN(r.done), n: fmtN(total) });
          if (b) b.style.transform = 'scaleX(' + scale(r.done, total) + ')';
        }
      }).then(function (res) {
        live.bringing = false; busy = false;
        /* the counts are the server's, summed over the runs of this open sheet; "did not go" is this run's */
        totals = first || !totals ? { added: res.added, already: res.already } : { added: totals.added + res.added, already: totals.already + res.already };
        gone = res.gone;
        if (live.closed) { if (res.stopped) K.toast(W.t('ocStopped', { done: fmtN(res.added + res.already), n: fmtN(total) })); return; }
        state = 'done'; draw(); h.clean();
        var rowEl = q('.k-group .k-row');
        if (rowEl) { rowEl.setAttribute('tabindex', '-1'); if (rowEl.focus) rowEl.focus(); }
        try { if (root.Sync && root.Sync.kick) root.Sync.kick(); } catch (x) { /* the next poll pulls them */ }
      });
    });

    /* the signal going or coming back redraws only the footer, never the body: a count that was opened stays open */
    var again = function () { if (state === 'found' || state === 'done') K.afterPress(footer); };
    live.off = again;
    if (root.addEventListener) { root.addEventListener('online', again); root.addEventListener('offline', again); }
    h.clean();
    draw();
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('oldClaims', spec, { importOldClaims: { id: 'oc-bring', where: 'sheet:oldClaims' } });
  }

  var api = { read: read, count: count, batches: batches, requestOf: requestOf, run: run, spec: spec, MAX_BYTES: MAX_BYTES, MAX_RECORDS: MAX_RECORDS, BATCH: BATCH, LIST_MAX: LIST_MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
