/* Saathi Next -- the job card: the rules of a card, and its sheets. Plain script, ES5; global NextJob and, through
 * App.defineSheet, the sheets `job`, `newJob`, `mechPicker`, `needPart`, `done`, and the card's own small ones
 * (`jobAway`, `jobMove`, `jobTime`, `jobHours`, `jobNoBill`, `jobRework`). Styles: next/screens/floor.css. Test: test_next_floor.js.
 * Spec: saathi-next-ui.md 7.5.2-7.5.4 (the card, the mechanic picker, the new card), 7.6.2-7.6.3 (Need a part, Done),
 * saathi-next-ux.md "Supervisor" and "Mechanic". Look: docs/v2/plan/juice/floor.html, the job card sheet.
 *
 * WHAT IS IN THIS FILE, AND WHY ONE FILE. The card's rules (who is on it, whether it may close, whose sign-off it
 * waits for) are asked by three screens -- the Yard lists cards, My work picks the one in hand, the card itself
 * decides which button it offers. v2 learned (jobs.js header, c5c11a1) that a rule written twice is a rule that
 * leaks: the mechanic's own-cards guard was computed in one place and enforced in another. So the rules are here once,
 * as NextJob, and yard.js and mywork.js call them; nothing in those files has an idea of its own about who is on a job.
 *
 * RULES FROM v2, re-implemented (v2/screens/jobcard.js and jobs.js are not loaded):
 *   - who is on a card: jobcard.js crew(), onJob(); the mechanic's own-cards rule: guard()
 *   - the stage of a card: jobcard.js stage() (status first, the old app almost never writes startAt)
 *   - the close gate: jobcard.js gateReady(), PHOTOS_NEEDED, with v2/outside.js gateMet for a card that is away
 *   - nobody signs off their own close: jobcard.js mayVerify() (server: "you closed this job")
 *   - the writes: stamp(), close(), verify(), saveFields(), moveWrite(), doDelete() of jobcard.js; create() of jobs.js.
 *     Each reads the STORED card, sets the fields it owns and puts the rest back (v2: "there is no whole-card form"),
 *     and no field is invented: a field v2 invents is erased the next time a v1 device writes that card.
 *
 * SHEET DEPTH. The kit holds two sheets; a third replaces the second's content. The card is one sheet, and what it
 * opens (Ask the store for a part, Move to another bus) is the second, so a part or a bus is chosen INSIDE that
 * sheet (a list that replaces the form, with a Back row), never in a third. */
var NextJob = (function (root) {
  'use strict';

  W.register({
    flJNew: { en: 'New job card', hi: 'नया जॉब कार्ड' },
    flJEditTitle: { en: 'Edit job card', hi: 'जॉब कार्ड बदलें' },
    flJEdit: { en: 'Edit', hi: 'बदलें' },
    flJNotFound: { en: 'This job card is not on this phone', hi: 'यह जॉब कार्ड इस फ़ोन पर नहीं है' },
    flJNotStarted: { en: 'Not started', hi: 'शुरू नहीं हुआ' },
    flJStarted: { en: 'Started', hi: 'शुरू हुआ' },
    flJWaitPart: { en: 'Waiting for a part', hi: 'पुर्ज़े का इंतज़ार' },
    flJWaiting: { en: 'Waiting for sign-off', hi: 'जाँच बाकी' },
    flJSigned: { en: 'Signed off', hi: 'जाँचा गया' },
    flJAway: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' },
    flJHigh: { en: 'High', hi: 'ज़रूरी' },
    flJMedium: { en: 'Medium', hi: 'सामान्य' },
    flJLow: { en: 'Low', hi: 'कम' },
    flJHighPrio: { en: 'High priority', hi: 'ज़रूरी काम' },
    flJNobody: { en: 'Nobody on it yet', hi: 'अभी कोई नहीं' },
    flJStartedAgo: { en: '{0} · started {1}', hi: '{0} · {1} शुरू किया' },
    flJWorkshop: { en: 'In the workshop', hi: 'वर्कशॉप में' },
    flJEntered: { en: 'Entered', hi: 'आया' },
    flJStartedStep: { en: 'Started', hi: 'शुरू' },
    flJDoneStep: { en: 'Done', hi: 'पूरा' },
    flJOutStep: { en: 'Out', hi: 'बाहर' },
    flJWaited: { en: 'Waited {0} before work started', hi: 'काम शुरू होने से पहले {0} इंतज़ार' },
    flJSoFar: { en: '{0} so far', hi: 'अब तक {0}' },
    flJMin: { en: '{0} min', hi: '{0} मिनट' },
    flJHM: { en: '{0} h {1} m', hi: '{0} घंटे {1} मिनट' },
    flJOnIt: { en: 'On it', hi: 'काम पर' },
    flJChangeCrew: { en: 'Change who is on it', hi: 'बदलें कौन लगा है' },
    flJParts: { en: 'Parts, from the store', hi: 'पुर्ज़े, स्टोर से' },
    flJNoParts: { en: 'No parts yet', hi: 'अभी कोई पुर्ज़ा नहीं' },
    flJAskedAt: { en: 'Asked at {0}', hi: '{0} बजे माँगा' },
    flJAsk: { en: 'Ask the store for a part', hi: 'स्टोर से पुर्ज़ा माँगें' },
    flJNotes: { en: 'Notes', hi: 'नोट' },
    flJPhotos: { en: 'Photos · needed to close', hi: 'फ़ोटो · बंद करने के लिए ज़रूरी' },
    flJPhotosShort: { en: 'Photos', hi: 'फ़ोटो' },
    flJBefore: { en: 'Before ({0})', hi: 'पहले ({0})' },
    flJAfter: { en: 'After ({0})', hi: 'बाद में ({0})' },
    flJBill: { en: 'Vendor bill ({0})', hi: 'वेंडर बिल ({0})' },
    flJAddPhoto: { en: 'Add a photo', hi: 'फ़ोटो जोड़ें' },
    flJOdometer: { en: 'Odometer', hi: 'ओडोमीटर' },
    flJAwayHead: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' },
    flJAwayAt: { en: 'In {0}', hi: '{0} में' },
    flJAwayDays: { en: '{0} days away', hi: '{0} दिन से बाहर' },
    flJAwayNoVendor: { en: 'No vendor recorded yet', hi: 'वेंडर अभी दर्ज नहीं' },
    flJSendAway: { en: 'Send away for repair', hi: 'मरम्मत के लिए बाहर भेजें' },
    flJBackInYard: { en: 'Back in our yard', hi: 'वापस हमारे यार्ड में' },
    flJMove: { en: 'Move to another bus', hi: 'दूसरी बस पर ले जाएँ' },
    flJDelete: { en: 'Delete this job card', hi: 'यह जॉब कार्ड हटाएँ' },
    flJOutTime: { en: 'Record Out time', hi: 'बाहर जाने का समय लिखें' },
    flJOutToast: { en: 'Out time recorded', hi: 'बाहर जाने का समय लिखा' },
    flJClose: { en: 'Close the job', hi: 'काम बंद करें' },
    flJClosing: { en: 'Closing', hi: 'बंद हो रहा है' },
    flJClosed: { en: 'Job closed', hi: 'काम बंद हुआ' },
    flJClosedWaiting: { en: 'Closed · waiting for sign-off', hi: 'बंद · जाँच बाकी' },
    flJSignOff: { en: 'Sign off', hi: 'जाँच करें' },
    flJSigningOff: { en: 'Signing off', hi: 'जाँच हो रही है' },
    flJSignedToast: { en: 'Signed off', hi: 'जाँच हो गई' },
    flJSaving: { en: 'Saving', hi: 'सेव हो रहा है' },
    flJNeedAfter: { en: 'Take {0} more after photos to close.', hi: 'बंद करने के लिए {0} और बाद की फ़ोटो लें।' },
    flJNeedAfterOne: { en: 'Take 1 more after photo to close.', hi: 'बंद करने के लिए 1 और बाद की फ़ोटो लें।' },
    flJNeedBefore: { en: 'Take {0} more before photos to close.', hi: 'बंद करने के लिए {0} और पहले की फ़ोटो लें।' },
    flJNeedBoth: { en: 'Take {0} before and {1} after photos to close.', hi: 'बंद करने के लिए {0} पहले और {1} बाद की फ़ोटो लें।' },
    flJNeedBill: { en: 'Add the vendor bill to close, or close with a reason.', hi: 'बंद करने के लिए वेंडर बिल जोड़ें, या वजह लिखकर बंद करें।' },
    flJBothIn: { en: 'Both after photos are in.', hi: 'दोनों बाद की फ़ोटो आ गईं।' },
    flJReady: { en: 'Everything needed to close is in.', hi: 'बंद करने की सब चीज़ें हैं।' },
    flJSignedByOther: { en: 'The owner or the other supervisor signs it off.', hi: 'मालिक या दूसरा सुपरवाइज़र इसे जाँचेगा।' },
    flJClosedBy: { en: 'Closed by {0} at {1}.', hi: '{0} ने {1} बजे बंद किया।' },
    flJSheetFootClosed: { en: 'Closed by you.', hi: 'आपने बंद किया।' },
    flJDeleteTitle: { en: 'Delete this job card?', hi: 'यह जॉब कार्ड हटाएँ?' },
    flJDeleteBody: { en: 'Parts issued to it go back on the shelf. Drivers\' reports for it go back to waiting.', hi: 'इस पर दिए पुर्ज़े शेल्फ़ पर लौटेंगे। इसके ड्राइवर रिपोर्ट फिर इंतज़ार में जाएँगे।' },
    flJDeleteGo: { en: 'Delete', hi: 'हटाएँ' },
    flJDeleted: { en: 'Job card deleted', hi: 'जॉब कार्ड हटाया' },
    flJNotDone: { en: 'Not done. Nothing was changed.', hi: 'नहीं हुआ। कुछ नहीं बदला।' },
    flJMoveTitle: { en: 'Move to another bus', hi: 'दूसरी बस पर ले जाएँ' },
    flJMoveWarn: { en: 'The card, its parts and its cost move with it.', hi: 'कार्ड, उसके पुर्ज़े और खर्च साथ जाएँगे।' },
    flJMoveWarnSigned: { en: 'This card is signed off. Its cost moves to the other bus.', hi: 'यह कार्ड जाँचा जा चुका है। इसका खर्च दूसरी बस पर जाएगा।' },
    flJMoveWhy: { en: 'Why (optional)', hi: 'वजह (चाहें तो)' },
    flJMoveTo: { en: 'Move to {0}', hi: '{0} पर ले जाएँ' },
    flJMoved: { en: 'Moved to {0}', hi: '{0} पर ले गए' },
    flJChooseBus: { en: 'Choose the other bus', hi: 'दूसरी बस चुनें' },
    flJAwayTitle: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' },
    flJAwayWhere: { en: 'Where is it?', hi: 'कहाँ है?' },
    flJAwayWho: { en: 'Which workshop or vendor?', hi: 'कौन सा वर्कशॉप या वेंडर?' },
    flJAwayNeed: { en: 'Say where it is.', hi: 'बताएँ कहाँ है।' },
    flJAwaySave: { en: 'Save', hi: 'सेव करें' },
    flJAwaySaved: { en: 'Away in {0}', hi: '{0} में बाहर' },
    flJBackTitle: { en: 'Back in our yard?', hi: 'वापस हमारे यार्ड में?' },
    flJBackBody: { en: 'The days away stop counting now.', hi: 'बाहर के दिन अब गिनना बंद होंगे।' },
    flJBackYes: { en: 'Yes, it is back', hi: 'हाँ, वापस आ गई' },
    flJBackDone: { en: 'Back in the yard', hi: 'यार्ड में वापस' },
    flJTimeCame: { en: 'Set the time it came in', hi: 'आने का समय लिखें' },
    flJTimeReached: { en: 'Set the time it reached the workshop', hi: 'वर्कशॉप पहुँचने का समय लिखें' },
    flJTimeToday: { en: 'Today', hi: 'आज' },
    flJTimeLater: { en: 'That time is later than now ({0}).', hi: 'यह समय अभी ({0}) से आगे का है।' },
    flJTimeNeed: { en: 'Choose a time.', hi: 'समय चुनें।' },
    flJHoursTitle: { en: 'Hours of work', hi: 'काम के घंटे' },
    flJHoursHint: { en: 'How long did the work take? It goes on the cost of the job.', hi: 'काम में कितना समय लगा? यह काम के खर्च में जुड़ेगा।' },
    flJHoursValue: { en: '{0} hours', hi: '{0} घंटे' },
    flJHoursLess: { en: 'Less', hi: 'कम' },
    flJHoursMore: { en: 'More', hi: 'ज़्यादा' },
    flJNoBillTitle: { en: 'Close without the bill', hi: 'बिल के बिना बंद करें' },
    flJNoBillAsk: { en: 'Why is there no bill?', hi: 'बिल क्यों नहीं है?' },
    flJNoBillNeed: { en: 'Write a reason first.', hi: 'पहले वजह लिखें।' },
    flJNoBillKeep: { en: 'The reason stays on the card.', hi: 'वजह कार्ड पर रहेगी।' },
    flJNewSave: { en: 'Save', hi: 'सेव करें' },
    flJNewNeed: { en: 'Choose the bus and write what is wrong.', hi: 'बस चुनें और खराबी लिखें।' },
    flJBus: { en: 'Bus', hi: 'बस' },
    flJChooseBusRow: { en: 'Choose a bus', hi: 'बस चुनें' },
    flJBusHasCard: { en: 'This bus already has an open job card: {0}.', hi: 'इस बस पर पहले से खुला जॉब कार्ड है: {0}।' },
    flJOpenIt: { en: 'Open it', hi: 'खोलें' },
    flJWrong: { en: 'What is wrong?', hi: 'क्या खराबी है?' },
    flJWrongPh: { en: 'For example: clutch slipping under load', hi: 'जैसे: लोड में क्लच फिसल रहा है' },
    flJUrgent: { en: 'How urgent?', hi: 'कितना ज़रूरी?' },
    flJWho: { en: 'Who is on it?', hi: 'कौन लगेगा?' },
    flJMechanic: { en: 'Mechanic', hi: 'मैकेनिक' },
    flJOdo: { en: 'Odometer, km', hi: 'ओडोमीटर, किमी' },
    flJOdoPh: { en: 'Reading', hi: 'रीडिंग' },
    flJOdoBroken: { en: 'Odometer not working on this bus', hi: 'इस बस का ओडोमीटर काम नहीं कर रहा' },
    flJPhotosBefore: { en: 'Photos before', hi: 'पहले की फ़ोटो' },
    flJNewSaved: { en: 'Job card saved for {0}', hi: '{0} का जॉब कार्ड सेव हुआ' },
    flJNewFailed: { en: 'Not saved. Try again.', hi: 'सेव नहीं हुआ। फिर कोशिश करें।' },
    flJEditSaved: { en: 'Job card saved', hi: 'जॉब कार्ड सेव हुआ' },
    flJCrewSaved: { en: 'Saved', hi: 'सेव हुआ' },
    flJNeedProblem: { en: 'Write what is wrong.', hi: 'खराबी लिखें।' },
    flJPickBus: { en: 'Search a bus number', hi: 'बस नंबर खोजें' },
    flJBack: { en: 'Back', hi: 'वापस' },
    flJMechTitle: { en: 'Who is on it?', hi: 'कौन लगा है?' },
    flJMechSearch: { en: 'Search a name', hi: 'नाम खोजें' },
    flJMechNobody: { en: 'Nobody yet', hi: 'अभी कोई नहीं' },
    flJMechJobs: { en: '{0} open jobs', hi: '{0} खुले काम' },
    flJMechJob1: { en: '1 open job', hi: '1 खुला काम' },
    flJDone: { en: 'Done', hi: 'हो गया' },
    flJNeedPartTitle: { en: 'Need a part', hi: 'पुर्ज़ा चाहिए' },
    flJWhichPart: { en: 'Which part', hi: 'कौन सा पुर्ज़ा' },
    flJPart: { en: 'Part', hi: 'पुर्ज़ा' },
    flJPartSearch: { en: 'Search a part', hi: 'पुर्ज़ा खोजें' },
    flJOnShelf: { en: '{0} on the shelf', hi: 'शेल्फ़ पर {0}' },
    flJNoneLeft: { en: 'None left', hi: 'कुछ नहीं बचा' },
    flJHowMany: { en: 'How many', hi: 'कितने' },
    flJQty: { en: 'Quantity', hi: 'मात्रा' },
    flJNote: { en: 'Note', hi: 'नोट' },
    flJNotePh: { en: 'For example: the 12 mm one', hi: 'जैसे: 12 मिमी वाला' },
    flJAskStore: { en: 'Ask the store', hi: 'स्टोर से माँगें' },
    flJAsking: { en: 'Sending', hi: 'भेज रहे हैं' },
    flJChoosePart: { en: 'Choose a part.', hi: 'पुर्ज़ा चुनें।' },
    flJAsked: { en: 'Asked the store for {0}', hi: 'स्टोर से माँगा: {0}' },
    flJTypeToNarrow: { en: 'Type to narrow the list', hi: 'सूची छोटी करने के लिए लिखें' },
    flJFinishTitle: { en: 'Finish the job', hi: 'काम पूरा करें' },
    flJWhatDid: { en: 'What did you do?', hi: 'आपने क्या किया?' },
    flJWhatDidPh: { en: 'For example: replaced the clutch plate and bearing', hi: 'जैसे: क्लच प्लेट और बेयरिंग बदला' },
    flJPhotosAfter: { en: 'Photos after', hi: 'बाद की फ़ोटो' },
    flJPhotosNeed: { en: 'The job card needs 2 after photos to close.', hi: 'जॉब कार्ड बंद करने के लिए 2 बाद की फ़ोटो चाहिए।' },
    flJMarkDone: { en: 'Mark as done', hi: 'पूरा हुआ लिखें' },
    flJDoneAt: { en: 'Done at {0}', hi: '{0} बजे पूरा हुआ' },
    flJStartedAt: { en: 'Started at {0}', hi: '{0} बजे शुरू हुआ' },
    flJGateNote: { en: 'Closing needs two before and two after photos.', hi: 'बंद करने के लिए दो पहले और दो बाद की फ़ोटो चाहिए।' }
  });

  /* A poor repair goes back (saathi-next-follow-up-ui.md section 1). rwWhyPhotos is for Profile's "Not sent". */
  W.register({
    rwRow: { en: 'Send back, work not right', hi: 'काम ठीक नहीं, वापस भेजें' },
    rwTitle: { en: 'Send back', hi: 'वापस भेजें' },
    rwBusy: { en: 'Sending back', hi: 'वापस भेज रहे हैं' },
    rwAsk: { en: 'What is not right?', hi: 'क्या ठीक नहीं है?' },
    rwNeed: { en: 'Write what is not right first.', hi: 'पहले लिखें कि क्या ठीक नहीं है।' },
    rwNote: { en: 'It opens again for {0} and counts as sent back.', hi: 'यह {0} के लिए फिर खुलेगा और वापस भेजा गया गिना जाएगा।' },
    rwNobody: { en: 'It opens again. Nobody is on it yet.', hi: 'यह फिर खुलेगा। अभी इस पर कोई नहीं है।' },
    rwDone: { en: 'Sent back. The job is open again.', hi: 'वापस भेजा। काम फिर खुल गया।' },
    rwGone: { en: 'This job is open again already.', hi: 'यह काम पहले ही फिर खुल चुका है।' },
    rwBadge: { en: 'Sent back', hi: 'वापस आया' },
    rwTimes: { en: 'Sent back {0} times', hi: '{0} बार वापस आया' },
    rwOnce: { en: 'Sent back once', hi: 'एक बार वापस आया' },
    rwWho: { en: 'Sent back by {0} on {1}: {2}', hi: '{0} ने {1} को वापस भेजा: {2}' },
    rwHours: { en: '{0} hours are from before. Give the total.', hi: '{0} घंटे पहले के हैं। कुल घंटे चुनें।' },
    rwWhyPhotos: { en: 'Take new after photos, then close', hi: 'बाद की नई फ़ोटो लें, फिर बंद करें' }
  });

  var HOUR = 3600000, DAY = 86400000, IST = 19800000;
  var PHOTOS_NEEDED = 2;       // v2/screens/jobcard.js PHOTOS_NEEDED: two before and two after, the gate line's own promise
  var BILL_MAX = 4;            // v2/screens/jobcard.js BILL_MAX (contract 4.2)
  var HOURS_START = 2, HOURS_STEP = 0.5, HOURS_MIN = 0.5;   // v2/screens/jobcard.js close sheet (round 6, item 3)

  function K() { return root.Kit; }
  function ic(n, s) { return root.Icon(n, s); }
  function esc(s) { return K().esc(s); }
  function pic(s) { return K().pic(s); }                       // the address a record's picture is asked at
  function A() { return root.App; }
  function tt(id, a) { return W.t(id, a); }

  /* ===== Small readers ===================================================================================== */

  function live(list) { return (list || []).filter(function (x) { return x && !x._deleted; }); }
  function byId(list, id) {
    for (var i = 0; i < (list || []).length; i++) if (list[i] && String(list[i].id) === String(id)) return list[i];
    return null;
  }
  function nameOf(users, id) { var u = byId(users, id); return u ? (u.name || u.id) : ''; }
  function regOf(buses, id) { var b = byId(buses, id); return b ? (b.regNo || b.id) : String(id == null ? '' : id); }
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /* The garage's clock is IST whatever the device says (v2/night.js dayKey, v2/screens/gate.js hhmm): the same
     fixed offset, so "done today" and "21:30" mean one thing on every phone. */
  function clock(ms) {
    if (num(ms) === null) return '';
    var d = new Date(ms + IST);
    return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  }
  function istDay(ms) { return new Date(ms + IST).toISOString().slice(0, 10); }

  /* ===== The rules (pure; tested in node) =================================================================== */

  /* v2/screens/jobcard.js crew(): `assignees` when it has anything, else the single `assignedTo`, once each. A card
     written before multi-mechanic jobs has only `assignedTo` and must still have a crew of one. */
  function crew(card) {
    var raw = (card && card.assignees && card.assignees.length) ? card.assignees
      : (card && card.assignedTo ? [{ userId: card.assignedTo, task: '' }] : []);
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var a = raw[i];
      if (!a || !a.userId || typeof a.userId === 'object' || seen[a.userId]) continue;      // an odd record's object is nobody's id
      seen[a.userId] = true;
      out.push({ userId: String(a.userId), task: a.task || '' });
    }
    return out;
  }
  function onJob(card, userId) {
    if (!userId) return false;
    var c = crew(card);
    for (var i = 0; i < c.length; i++) if (c[i].userId === String(userId)) return true;
    return false;
  }
  /* v2/screens/jobcard.js guard(): the ONE own-cards rule. A mechanic sees the cards they are on, by id; everybody
     else who reached the screen sees the board. Deny by default. */
  function guard(card, me) {
    if (!card || !me || !me.id) return false;
    if (String(me.role) !== 'mechanic') return true;
    return onJob(card, me.id);
  }
  function closed(c) { return !!c && (c.status === 'done' || c.status === 'verified'); }
  /* The last time the card was sent back, or null: `reworks` is in the order it happened. */
  function lastRework(c) {
    var r = c && c.reworks;
    return r && r.length ? r[r.length - 1] || null : null;
  }
  /* How often, as the card says it. The first app raises `reworkCount` with no entry, so the larger of the two. */
  function reworkTimes(c) {
    var n = Number(c && c.reworkCount), list = (c && c.reworks) || [];
    return Math.max(isFinite(n) && n > 0 ? n : 0, list.length || 0);
  }
  function sentBack(c) { return !!c && !closed(c) && reworkTimes(c) > 0; }
  /* v2/screens/jobcard.js stage(): from `status` and the old app's dates, not from `startAt` alone. */
  function stage(c) {
    c = c || {};
    if (c.status === 'verified') return { key: 'verified', closed: true, at: num(c.verifiedAt) || num(c.closedAt) || num(c.completeAt) };
    if (c.status === 'done') return { key: 'done', closed: true, at: num(c.closedAt) || num(c.completeAt) };
    var started = num(c.startAt) !== null ? num(c.startAt) : num(c.startedAt);
    if (c.status === 'in-progress' || started !== null) return { key: 'working', closed: false, at: started };
    return { key: 'notStarted', closed: false, at: null };
  }
  function away(c) { return !!(c && c.outside); }           // v2/screens/jobs.js away(): where the bus IS
  function isOutside(c) { var O = root.Outside; return !!(O && O.isOutside(c)); }
  /* v2/screens/jobs.js matches(): the yard is what stands in OUR yard; a card away is the Away segment's. */
  function inYard(c) { return !closed(c) && !away(c); }
  /* v2/screens/today.js cardAt(), and no older than the day a card was sent back: its bus has not stood in the queue
     since the first repair. */
  function cardAt(c) {
    var at = num(c.enterAt) !== null ? c.enterAt : (num(c.createdAt) !== null ? c.createdAt : null);
    var last = lastRework(c), back = last ? num(last.at) : null;
    return back === null ? at : (at === null ? back : Math.max(at, back));
  }
  function waitingRequest(c) {
    var r = (c && c.partRequests) || [];
    for (var i = 0; i < r.length; i++) if (r[i] && (r[i].status === 'requested' || !r[i].status)) return r[i];
    return null;
  }
  function hasRequested(c) { return !!waitingRequest(c); }

  function photoKey(p) { return p && typeof p === 'object' ? String(p.url || '') : String(p || ''); }
  /* v2/screens/jobcard.js photoN(): different photos, not entries; one the server will never take counts for nothing. */
  function photoN(list) {
    var seen = [], S2 = root.Sync;
    for (var i = 0; i < (list || []).length; i++) {
      var k = photoKey(list[i]);
      if (k === '' || seen.indexOf(k) >= 0) continue;
      if (S2 && typeof S2.photoRefused === 'function' && S2.photoRefused(k)) continue;
      seen.push(k);
    }
    return seen.length;
  }
  /* v2/screens/jobcard.js gateReady(): a card in our yard needs two photos before and two after; a card that is away
     needs the vendor's bill, or a reason typed (Outside.gateMet). */
  function gateReady(c, passes) {
    if (!c) return false;
    if (isOutside(c)) return root.Outside.gateMet(c, passes || []);
    var m = missingPhotos(c);
    return !m.before && !m.after;
  }
  /* A card sent back closes on new after photos: the ones it had then are of the repair that was not right. */
  function newAfterN(c) {
    var last = lastRework(c), old = last ? Number(last.after) : 0;
    return Math.max(photoN(c && c.afterPhotos) - (old > 0 ? old : 0), 0);
  }
  function missingPhotos(c) {
    return { before: Math.max(PHOTOS_NEEDED - photoN(c && c.beforePhotos), 0), after: Math.max(PHOTOS_NEEDED - newAfterN(c), 0) };
  }
  /* v2/screens/jobcard.js mayVerify(): nobody signs off their own close, every role, the owner included (server:
     "you closed this job -- someone else must verify it"). `_closedHere` is the close this device made that the server
     has not stamped yet. `can` is ctx.can. */
  function mayVerify(c, me, can) {
    if (!c || !me || !me.id || c.status !== 'done') return false;
    if (!can('verifyJob')) return false;
    if (c._closedHere) return false;
    return !(c.closedBy && String(c.closedBy) === String(me.id));
  }
  function closedByMe(c, me) {
    if (!c || !me || c.status !== 'done') return false;
    return !!((c.closedBy && String(c.closedBy) === String(me.id)) || (c._closedHere && String(c._closedHere) === String(me.id)));
  }
  /* The bus move, v2/screens/jobcard.js mayMove(): a card not signed off, whoever makes cards (the owner and the
     supervisor, `addJob`); a signed-off card, the owner alone (`moveJobBus`: the server refuses anyone else). */
  function mayMove(c, can) {
    if (!c || c._deleted) return false;
    return c.status === 'verified' ? can('moveJobBus') : (can('addJob') || can('moveJobBus'));
  }

  /* Who adds a photo to a card: whoever may close it, since the photos are what the close waits for. That is the owner and
     the supervisor, and the server takes a job card from both. A mechanic and the storekeeper look at the photos and are
     given no camera (docs/v2/plan/screens-work.md 3.10; v2/screens/jobcard.js mayCapture). A crew manager opens a bus's
     cards too and may write none: the camera he was given kept his photo on his phone, refused by the server (review of
     22 Dec). */
  function mayPhoto(ctx) { return ctx.can('closeJob'); }

  /* What the card's footer is, by state (ui.md 7.5.2's table). Pure: `can` is ctx.can, `passes` the gate passes. */
  function footer(c, me, can, passes) {
    if (!c || !me) return { kind: 'none' };
    if (c.status === 'verified') {
      if (num(c.outAt) === null && can('closeJob')) return { kind: 'out' };
      return { kind: 'none' };
    }
    if (c.status === 'done') {
      if (closedByMe(c, me)) return { kind: 'waiting' };
      if (mayVerify(c, me, can)) return { kind: 'verify' };
      return { kind: 'none' };
    }
    if (!can('closeJob')) return { kind: 'none' };
    var ready = gateReady(c, passes);
    return { kind: 'close', ready: ready, missing: isOutside(c) ? null : missingPhotos(c) };
  }

  function closeHint(c, f) {
    if (isOutside(c)) return f.ready ? tt('flJReady') : tt('flJNeedBill');
    if (f.ready) return tt('flJBothIn');
    var m = f.missing;
    if (m.before && m.after) return tt('flJNeedBoth', [m.before, m.after]);
    if (m.before) return tt('flJNeedBefore', [m.before]);
    return m.after === 1 ? tt('flJNeedAfterOne') : tt('flJNeedAfter', [m.after]);
  }

  /* Idle time as the Yard reads it: "20 h" under 48 hours, "{n} days" after (v2/screens/jobs.js idleWords; Juice's
     pill says "2 days"). The age tone is the pill's colour: fresh under two days, warm from two (v2's STALE_H = 48 h),
     red from four (ui.md 7.5.1). */
  function ageText(ms) {
    var h = Math.floor(Number(ms) / HOUR);
    if (h < 48) return tt('hAgoShort', [Math.max(h, 0)]);
    return tt('flDaysN', [Math.floor(h / 24)]);
  }
  function ageTone(ms) {
    if (ms === null || ms === undefined) return 'fresh';
    var d = ms / DAY;
    return d >= 4 ? 'old' : d >= 2 ? 'warn' : 'fresh';
  }
  W.register({
    hAgoShort: { en: '{0} h', hi: '{0} घंटे' },
    flDaysN: { en: '{0} days', hi: '{0} दिन' }
  });
  function durWords(ms) {
    var mins = Math.round(Math.abs(Number(ms)) / 60000);
    if (mins < 60) return tt('flJMin', [mins]);
    return tt('flJHM', [Math.floor(mins / 60), mins % 60]);
  }

  function ptext(v) { return String(v == null ? '' : v).replace(/^\s+|\s+$/g, ''); }
  /* Free text kept to `n` characters, cut between code points: slice() counts UTF-16 units and can keep the first half
     of an emoji, which Postgres's jsonb cannot read -- one such card stopped every mechanic's sync (sweep of 17 Dec, C1). */
  function clip(v, n) { return Array.from(String(v == null ? '' : v)).slice(0, n).join(''); }

  /* The record v2/screens/jobs.js create() writes, field for field, plus the before photos the new-card form takes. */
  function newRecord(f, who, now) {
    if (!f || !f.busId || !ptext(f.problem)) return null;
    var crewIds = f.crew || [];
    var rec = {
      id: 'j-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
      busId: String(f.busId), problem: ptext(f.problem),
      priority: f.priority ? String(f.priority) : 'medium',
      status: 'open', reportedBy: who && who.id ? who.id : null,
      assignedTo: crewIds.length ? String(crewIds[0]) : null,
      assignees: crewIds.map(function (id) { return { userId: String(id), task: '' }; }),
      enterAt: null, startAt: null, completeAt: null, outAt: null,
      odometer: f.odoBroken === true || f.odometer === '' || f.odometer == null ? null : Number(f.odometer),
      beforePhotos: (f.photos || []).slice(), afterPhotos: [], partsUsed: [], partRequests: [], coreReturns: [],
      externalVendor: '', externalCost: 0,
      closedAt: null, closedBy: null, verifiedBy: null, verifiedAt: null,
      createdAt: now, updatedAt: now
    };
    if (rec.odometer != null && !isFinite(rec.odometer)) rec.odometer = null;
    if (f.reportId) rec.reportIds = [String(f.reportId)];      // made from a driver's report: v2's jobFromReport, the old app's saveJob
    return rec;
  }
  /* v2/screens/jobcard.js requestRecord(): the old app's shape; the `id` matters (the server unions partRequests BY ID). */
  function requestRecord(part, qty, note, me, now) {
    var r = { id: 'pr-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
              partId: String(part.id), partName: String(part.name || ''), qty: qty, status: 'requested',
              by: me && me.id ? me.id : null, at: now };
    if (ptext(note)) r.note = ptext(note);
    return r;
  }

  /* ===== Browser pieces ===================================================================================== */

  /* v2/ui/photos.js shrinkPhoto() (as next/screens/profile.js does): long side to `max`, JPEG; '' when it will not decode. */
  function shrink(file, max) {
    return new Promise(function (res) {
      var url = root.URL.createObjectURL(file);
      var img = new root.Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height));
        var c = root.document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        root.URL.revokeObjectURL(url);
        res(c.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = function () { root.URL.revokeObjectURL(url); res(''); };
      img.src = url;
    });
  }

  /* A photo goes onto the card as bytes at once (a yard is often where there is no signal) and is queued for upload;
     the sync engine swaps the hosted URL in later. v2/screens/jobcard.js addPhoto(): DB.patch reads and writes in one
     transaction, and who may add it is decided there. */
  function addPhoto(id, field, data, allow) {
    var D = root.DB;
    if (!D || typeof D.patch !== 'function') return Promise.resolve(null);
    return D.patch('jobcards', id, function (row) {
      if (allow && !allow(row)) return false;
      row[field] = (row[field] || []).concat([data]);
      var SM = root.Sync;
      if (SM && typeof SM.markTaken === 'function') SM.markTaken(row, field, data);
      return true;
    }).then(function (c) {
      if (c) {
        var S2 = root.Sync;
        if (S2 && typeof S2.queuePhoto === 'function') { try { S2.queuePhoto('jobcards', id, field, data); } catch (e) { /* still on the card */ } }
      }
      return c;
    }, function () { return null; });
  }

  /* Read the stored card, let `fn` set the fields this act owns (return false to stop), stamp it and write it through
     ctx (put, then re-read that store, then the screens are redrawn). Resolves the card, or null. */
  function edit(ctx, id, fn) {
    var D = root.DB;
    if (!D) return Promise.resolve(null);
    return Promise.resolve(D.get('jobcards', id)).then(function (c) {
      if (!c) return null;
      if (fn(c) === false) return null;
      c.updatedAt = Date.now();
      return ctx.write('jobcards', c).then(function () { return c; });
    }).then(null, function () { return null; });
  }

  /* v2/screens/buses.js addressReport(): the driver's report a card was made from is answered by it, so the Inbox stops
     offering it (inbox.js unsafeRows) and the driver sees it taken (me.js). Only a report still waiting: one another
     card answered first keeps that card. It never fails the save: the card is made, and a report it could not answer
     goes on waiting. */
  function answerReport(ctx, reportId, jobId) {
    var D = root.DB;
    if (!reportId || !D) return Promise.resolve(null);
    return Promise.resolve(D.get('driverreports', reportId)).then(function (r) {
      if (!r || r._deleted || r.status !== 'open' || r.jobId) return null;
      var now = Date.now();
      r.status = 'addressed'; r.jobId = jobId; r.resolvedAt = now; r.updatedAt = now;
      return ctx.write('driverreports', r);
    }).then(null, function () { return null; });
  }

  function ensure(ctx, stores) {
    return ctx.load(stores).then(function () {}, function () {});
  }

  function setFooter(h, html, n) {
    var act = h.el.querySelector('.k-sheet-act');
    if (!html) { if (act && act.parentNode) act.parentNode.removeChild(act); return; }
    if (!act) {
      act = root.document.createElement('div');
      h.el.appendChild(act);
    }
    act.className = 'k-sheet-act k-n' + (n || 1);
    act.innerHTML = html;
  }

  /* ===== Blocks ============================================================================================= */

  function block(title, inner, extra) {
    return '<section class="fl-block' + (extra ? ' ' + extra : '') + '">' + (title ? '<p class="fl-block-t">' + esc(title) + '</p>' : '') + inner + '</section>';
  }
  function tint(label, act, control, icon) {
    return '<button type="button" class="fl-tint" data-act="' + act + '" data-control="' + control + '">' + ic(icon || 'plus', 16) + '<span>' + esc(label) + '</span></button>';
  }
  function photoTile(p) {
    var u = photoKey(p);
    if (!u) return '';
    return '<img class="fl-thumb" src="' + pic(u) + '" alt="">';
  }
  /* The photos of one list, and (for whoever may add) the add tile. `name` is the field the input writes. */
  function photoGrid(list, name, canAdd, max) {
    var tiles = [], seen = [], i;
    for (i = 0; i < (list || []).length; i++) {
      var k = photoKey(list[i]);
      if (!k || seen.indexOf(k) >= 0) continue;
      seen.push(k);
      tiles.push(photoTile(list[i]));
    }
    if (canAdd && (!max || tiles.length < max)) {
      tiles.push('<label class="fl-add" aria-label="' + esc(tt('flJAddPhoto')) + '">' + ic('camera', 22) +
        '<input class="k-vh" type="file" accept="image/*" capture="environment" data-photo="' + name + '"></label>');
    }
    return tiles.length ? '<div class="fl-thumbs">' + tiles.join('') + '</div>' : '';
  }

  function badgesFor(c, ctx) {
    var st = stage(c), KT = K(), out = '';
    if (st.key === 'verified') out += KT.badge(tt('flJSigned'), 'green');
    else if (st.key === 'done') out += KT.badge(tt('flJWaiting'), 'blue');
    else if (st.key === 'working') out += KT.badge(tt('flJStarted'), 'green');
    else out += KT.badge(tt('flJNotStarted'), 'red');
    if (sentBack(c)) out += KT.badge(tt('rwBadge'), 'orange');
    if (!st.closed && hasRequested(c)) out += KT.badge(tt('flJWaitPart'), 'orange');
    if (c.priority === 'high') out += KT.badge(tt('flJHigh'), 'red');
    if (away(c) && ctx.can('outsideJob')) out += KT.badge(tt('flJAway'), 'grey');
    return '<div class="fl-badges">' + out + '</div>';
  }

  function personLine(c, users, now) {
    var cr = crew(c), KT = K();
    if (!cr.length) return '<div class="fl-person"><span class="fl-muted">' + esc(tt('flJNobody')) + '</span></div>';
    var nm = nameOf(users, cr[0].userId) || cr[0].userId;
    var st = stage(c);
    var text = st.key === 'working' && st.at != null ? tt('flJStartedAgo', [nm, KT.ago(st.at, now)]) : nm;
    return '<div class="fl-person">' + KT.avatar({ id: cr[0].userId, name: nm, size: 28 }) + '<span>' + esc(text) + '</span></div>';
  }

  /* The four steps (Entered, Started, Done, Out) and the one fact line under them. */
  var STEPS = [['enterAt', 'flJEntered'], ['startAt', 'flJStartedStep'], ['completeAt', 'flJDoneStep'], ['outAt', 'flJOutStep']];
  function timeline(c, now, can) {
    var li = '';
    for (var i = 0; i < STEPS.length; i++) {
      var on = num(c[STEPS[i][0]]) !== null;
      var nextOn = i + 1 < STEPS.length && num(c[STEPS[i + 1][0]]) !== null;
      li += '<li class="fl-step' + (on ? ' on' : '') + (on && nextOn ? ' link' : '') + '"><i></i><b>' + esc(tt(STEPS[i][1])) + '</b><span>' + (on ? esc(clock(c[STEPS[i][0]])) : '&ndash;') + '</span></li>';
    }
    var facts = [];
    if (num(c.enterAt) !== null && num(c.startAt) !== null && c.startAt >= c.enterAt) facts.push(tt('flJWaited', [durWords(c.startAt - c.enterAt)]));
    if (num(c.enterAt) !== null && !closed(c) && now >= c.enterAt) facts.push(tt('flJSoFar', [durWords(now - c.enterAt)]));
    var out = '<ol class="fl-steps">' + li + '</ol>' + (facts.length ? '<p class="fl-fact">' + esc(facts.join(' · ')) + '</p>' : '');
    if (num(c.enterAt) === null && can('addJob') && !closed(c)) {
      out += tint(away(c) ? tt('flJTimeReached') : tt('flJTimeCame'), 'jTime', 'job-time', 'clock');
    }
    return block(tt('flJWorkshop'), out);
  }

  function crewBlock(c, users, can) {
    var cr = crew(c), rows = '';
    for (var i = 0; i < cr.length; i++) {
      var nm = nameOf(users, cr[i].userId) || cr[i].userId;
      rows += '<div class="fl-line"><span class="fl-who">' + K().avatar({ id: cr[i].userId, name: nm, size: 28 }) + '<span>' + esc(nm) + '</span></span>' +
        (cr[i].task ? '<span class="fl-muted">' + esc(cr[i].task) + '</span>' : '') + '</div>';
    }
    if (!rows) rows = '<p class="fl-muted fl-pad">' + esc(tt('flJNobody')) + '</p>';
    if (can('addJob') && !closed(c)) rows += tint(tt('flJChangeCrew'), 'jCrew', 'job-crew', 'people');
    return block(tt('flJOnIt'), rows);
  }

  function partsBlock(c, parts, can, mayAsk) {
    var rows = '', used = c.partsUsed || [], reqs = c.partRequests || [], i;
    for (i = 0; i < used.length; i++) {
      var p = byId(parts, used[i].partId);
      rows += '<div class="fl-line"><span>' + esc((p ? p.name : used[i].partName || used[i].partId) || '') + '</span><span class="fl-qty">' + esc(used[i].qty == null ? '' : used[i].qty) + '</span></div>';
    }
    for (i = 0; i < reqs.length; i++) {
      if (reqs[i].status === 'fulfilled') continue;
      rows += '<div class="fl-line fl-ask"><span>' + esc(reqs[i].partName || (byId(parts, reqs[i].partId) || {}).name || reqs[i].partId) + '</span><span class="fl-qty fl-qty-wait">' + esc(reqs[i].qty == null ? '' : reqs[i].qty) + '</span></div>';
    }
    if (!rows) rows = '<p class="fl-muted fl-pad">' + esc(tt('flJNoParts')) + '</p>';
    if (mayAsk && !closed(c)) rows += tint(tt('flJAsk'), 'jPart', 'job-part', 'plus');
    return block(tt('flJParts'), rows);
  }

  /* Under the badges: while the card is open, who sent it back, when and why; closed again, only how often. */
  function reworkLine(c, users) {
    if (!closed(c)) {
      var last = lastRework(c);
      if (!last) return '';
      var day = K().day(num(last.at) === null ? NaN : last.at);
      return '<div class="fl-callout fl-callout-warn">' + esc(tt('rwWho', [nameOf(users, last.by) || last.by || '', day, last.reason || ''])) + '</div>';
    }
    var n = reworkTimes(c);
    return n ? '<p class="fl-fact">' + esc(n === 1 ? tt('rwOnce') : tt('rwTimes', [n])) + '</p>' : '';
  }

  /* ===== The job card sheet ================================================================================= */

  function jobBodyHtml(ctx, c, bad) {
    var users = ctx.rows('users'), buses = ctx.rows('buses'), parts = ctx.rows('parts'), now = ctx.now();
    var me = ctx.user, isMech = ctx.role === 'mechanic';
    var mayAsk = isMech || ctx.can('requestPart');
    var photoCap = mayPhoto(ctx) && !closed(c);
    var out = badgesFor(c, ctx) + reworkLine(c, users) + personLine(c, users, now);
    out += timeline(c, now, ctx.can);
    out += crewBlock(c, users, ctx.can);
    out += partsBlock(c, parts, ctx.can, mayAsk);
    if (typeof c.notes === 'string' && ptext(c.notes)) out += block(tt('flJNotes'), '<p class="fl-note">' + esc(c.notes) + '</p>');

    function badLine(field) { return bad === field ? K().picBad('fl-bad-' + field, true) : ''; }
    var ph = '<p class="fl-sub">' + esc(tt('flJBefore', [photoN(c.beforePhotos)])) + '</p>' + photoGrid(c.beforePhotos, 'beforePhotos', photoCap) + badLine('beforePhotos') +
      '<p class="fl-sub">' + esc(tt('flJAfter', [photoN(c.afterPhotos)])) + '</p>' + photoGrid(c.afterPhotos, 'afterPhotos', photoCap) + badLine('afterPhotos');
    if (ctx.can('outsideJob') && isOutside(c)) {
      ph += '<p class="fl-sub">' + esc(tt('flJBill', [photoN(c.billPhotos)])) + '</p>' + photoGrid(c.billPhotos, 'billPhotos', !closed(c), BILL_MAX) + badLine('billPhotos');
    }
    out += block(isMech ? tt('flJPhotosShort') : tt('flJPhotos'), ph);

    if (!isMech && num(c.odometer) !== null && c.odometer > 0) {
      out += block(tt('flJOdometer'), '<div class="fl-line"><span>' + esc(root.fmt && root.fmt.km ? root.fmt.km(c.odometer) : c.odometer + ' km') + '</span></div>');
    }
    if (ctx.can('outsideJob') && (c.outside || ptext(c.externalVendor))) {
      var rows = '';
      var O = root.Outside, days = O ? O.awayDays(c, now) : null;
      rows += '<div class="fl-line"><span>' + esc(ptext(c.outsideCity) ? tt('flJAwayAt', [ptext(c.outsideCity)]) : tt('flJAway')) + '</span>' +
        (days == null ? '' : '<span class="fl-qty">' + esc(tt('flJAwayDays', [Math.floor(days)])) + '</span>') + '</div>';
      rows += '<div class="fl-line"><span>' + esc(ptext(c.externalVendor) || tt('flJAwayNoVendor')) + '</span></div>';
      out += block(tt('flJAwayHead'), rows);
    }

    /* the card's own actions: each only with its cap; the footer carries the one primary step */
    var acts = '';
    if (closed(c) && ctx.can('verifyJob')) acts += K().row({ act: 'jRework', title: tt('rwRow'), icon: { name: 'back', tone: 'amber' }, chevron: true, control: 'job-rework' });
    if (ctx.can('outsideJob') && !closed(c)) {
      acts += c.outside
        ? K().row({ act: 'jBack', title: tt('flJBackInYard'), icon: { name: 'check-circle', tone: 'green' }, control: 'job-back' })
        : K().row({ act: 'jAway', title: tt('flJSendAway'), icon: { name: 'truck', tone: 'amber' }, chevron: true, control: 'job-away' });
    }
    if (mayMove(c, ctx.can)) acts += K().row({ act: 'jMove', title: tt('flJMove'), icon: { name: 'bus', tone: 'grey' }, chevron: true, control: 'job-move' });
    if (ctx.can('deleteJob')) acts += K().row({ act: 'jDelete', title: { html: '<span class="fl-danger">' + esc(tt('flJDelete')) + '</span>' }, icon: { name: 'close', tone: 'red' }, control: 'job-delete' });
    /* jobActions: the last rows of this group (S4's "Send a unit out"); the card is the rec */
    if (typeof App !== 'undefined' && App.slotRows) acts += App.slotRows('jobActions', ctx, c).join('');
    if (acts) out += '<div class="fl-actions">' + K().group({ rows: [acts] }) + '</div>';
    return out;
  }

  function footerHtml(ctx, c) {
    var f = footer(c, ctx.user, ctx.can, ctx.rows('gatepasses')), KT = K();
    if (f.kind === 'close') {
      return { n: 1, html: KT.button({ label: tt('flJClose'), kind: 'primary', act: 'jClose', control: 'job-close', disabled: !f.ready && !isOutside(c) ? true : false, hint: closeHint(c, f) }) };
    }
    if (f.kind === 'waiting') {
      return { n: 1, html: '<button type="button" class="k-btn fl-btn-wait" aria-disabled="true" data-control="job-waiting">' + ic('check-circle', 18) + '<span>' + esc(tt('flJClosedWaiting')) + '</span></button><p class="k-hint">' + esc(tt('flJSignedByOther')) + '</p>' };
    }
    if (f.kind === 'verify') {
      var who = nameOf(ctx.rows('users'), c.closedBy) || '';
      return { n: 1, html: KT.button({ label: tt('flJSignOff'), kind: 'primary', act: 'jVerify', control: 'job-verify', hint: who ? tt('flJClosedBy', [who, clock(c.closedAt)]) : '' }) };
    }
    if (f.kind === 'out') return { n: 1, html: KT.button({ label: tt('flJOutTime'), kind: 'primary', act: 'jOut', control: 'job-out' }) };
    return null;
  }

  function jobSpec(args, ctx) {
    var id = args && args.id;
    var c = byId(ctx.rows('jobcards'), id);
    if (!c || !guard(c, ctx.user)) {
      /* while the first copy of the data is arriving (app.js ctx.arriving) it may only not have come */
      var coming = ctx.arriving ? ctx.arriving() : '';
      return { name: 'job', title: coming || tt('flJNotFound'), detent: 'large', body: coming ? K().skeleton(4) : K().empty({ icon: 'warning', title: tt('flJNotFound') }) };
    }
    var KT = K();
    var spec = {
      name: 'job', detent: 'large',
      title: regOf(ctx.rows('buses'), c.busId), sub: c.problem || '',
      body: jobBodyHtml(ctx, c),
      onOpen: function (h) { wireJob(h, ctx, id); },
      fresh: function (h) { if (h.fresh) h.fresh(); }
    };
    return spec;
  }

  function wireJob(h, ctx, id) {
    var KT = K(), el = h.el;
    var D = root.DB;
    function current() { return byId(ctx.rows('jobcards'), id); }
    /* `quiet`: for a change that nobody made here. A card that says what it said is not drawn: "Signing off" stands on its
       button until that save is through, whatever else came in meanwhile. */
    var shown = null, picBad = '';       // the list whose last chosen file was no picture
    function paint(quiet) {
      var c = current();
      if (!c) return;
      var f = footerHtml(ctx, c), mayEdit = ctx.can('addJob') && !closed(c);
      var now = { title: regOf(ctx.rows('buses'), c.busId), sub: c.problem || '', body: jobBodyHtml(ctx, c, picBad), foot: f ? f.html : '', n: f ? f.n : 1, edit: mayEdit };
      if (quiet === true && shown && Object.keys(now).every(function (k) { return now[k] === shown[k]; })) return;
      shown = now;
      h.update(now.body);
      var t = el.querySelector('.k-sheet-title'), s = el.querySelector('.k-sheet-sub');
      if (t) t.textContent = now.title;
      if (s) s.textContent = now.sub;
      setFooter(h, now.foot, now.n);
      /* "Edit" lives in the head, at the right of the title block, next to the close button */
      var head = el.querySelector('.k-sheet-head'), old = el.querySelector('.fl-editbtn');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (head && mayEdit) {
        var b = root.document.createElement('button');
        b.type = 'button'; b.className = 'fl-editbtn'; b.setAttribute('data-act', 'jEdit'); b.setAttribute('data-control', 'job-edit');
        b.textContent = tt('flJEdit');
        head.insertBefore(b, head.querySelector('.k-close'));
      }
    }
    var later = drawLater(h, paint);
    function reread() { return ensure(ctx, ['jobcards', 'buses', 'users', 'parts']).then(later); }
    paint();
    /* the gate passes of an away card (for Outside.gateMet) are not in the first copy of the device */
    ensure(ctx, ['gatepasses']).then(later);

    if (typeof App !== 'undefined' && App.slotOpen) KT.on(el, 'slot', App.slotOpen(ctx));
    KT.on(el, 'jEdit', function (b) { A().sheet('newJob', { id: id }, b); });
    KT.on(el, 'jCrew', function () {
      var c = current();
      if (!c) return;
      crewInto(h, ctx, { selected: crew(c).map(function (x) { return x.userId; }), back: paint, done: function (ids, b) {
        setBusy(b, tt('flJSaving'));
        return edit(ctx, id, function (card) {
          var tasks = {};
          crew(card).forEach(function (x) { tasks[x.userId] = x.task; });
          var list = ids.map(function (u) { return { userId: String(u), task: tasks[u] || '' }; });
          card.assignees = list;
          card.assignedTo = list.length ? list[0].userId : null;
        }).then(function (r) {
          KT.toast(tt(r ? 'flJCrewSaved' : 'flJNotDone'));
          /* this one draws over the list, which is done with; the card is put back where it was once it is drawn (crewInto) */
          return new Promise(function (drawn) { KT.afterPress(function () { paint(); drawn(); }); });
        });
      } });
    });
    KT.on(el, 'jPart', function (b) { A().sheet('needPart', { id: id }, b); });
    KT.on(el, 'jRework', function (b) { A().sheet('jobRework', { id: id }, b); });
    KT.on(el, 'jTime', function (b) { A().sheet('jobTime', { id: id }, b); });
    KT.on(el, 'jAway', function (b) { A().sheet('jobAway', { id: id }, b); });
    KT.on(el, 'jMove', function (b) { A().sheet('jobMove', { id: id }, b); });
    KT.on(el, 'jBack', function () {
      KT.dialog({ title: tt('flJBackTitle'), body: tt('flJBackBody'), ok: tt('flJBackYes') }).then(function (yes) {
        if (!yes) return;
        edit(ctx, id, function (c) { c.outside = false; c.outAt = Date.now(); }).then(function (r) { if (r) { KT.toast(tt('flJBackDone')); later(); } });
      });
    });
    KT.on(el, 'jDelete', function () {
      KT.dialog({ title: tt('flJDeleteTitle'), body: tt('flJDeleteBody'), ok: tt('flJDeleteGo'), danger: true }).then(function (yes) {
        if (!yes) return;
        removeCard(ctx, id).then(function (ok) {
          if (ok) { h.close(); KT.toast(tt('flJDeleted')); } else KT.toast(tt('flJNotDone'));
        });
      });
    });
    KT.on(el, 'jOut', function (b) {
      if (b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      edit(ctx, id, function (c) { if (c.status !== 'verified' || num(c.outAt) !== null) return false; c.outAt = Date.now(); }).then(function (r) {
        if (r) KT.toast(tt('flJOutToast'));
        b.removeAttribute('aria-disabled'); later();
      });
    });
    KT.on(el, 'jVerify', function (b) {
      if (b.getAttribute('aria-disabled') === 'true') return;
      b.setAttribute('aria-disabled', 'true');
      b.querySelector('span').textContent = tt('flJSigningOff');
      edit(ctx, id, function (c) {
        if (!mayVerify(c, ctx.user, ctx.can)) return false;
        c.status = 'verified'; c.verifiedBy = ctx.user.id; c.verifiedAt = Date.now();
      }).then(function (r) { if (r) KT.toast(tt('flJSignedToast')); else KT.toast(tt('flJNotDone')); later(); });
    });
    KT.on(el, 'jClose', function (b) {
      var c = current();
      if (!c) return;
      if (b.getAttribute('aria-disabled') === 'true') {
        /* a greyed Close that is pressed says what is missing (v2: audit D1, "Close greyed out, pressing it says nothing") */
        var hint = el.querySelector('.k-hint');
        if (hint) KT.toast(hint.textContent);
        return;
      }
      if (!ctx.can('closeJob')) return;
      var passes = ctx.rows('gatepasses');
      /* v2/screens/jobcard.js closeCard(): a card away with no bill opens the way through (a reason); a card done in
         the garage asks for the labour hours first; an away card with its bill closes at once (its labour is in the bill) */
      if (isOutside(c) && !gateReady(c, passes)) { A().sheet('jobNoBill', { id: id, onClosed: function () { paint(); } }, b); return; }
      if (!isOutside(c)) { A().sheet('jobHours', { id: id, onClosed: function () { paint(); } }, b); return; }
      closeNow(ctx, id, {}).then(function (r) { if (r) KT.toast(tt('flJClosed')); later(); });
    });
    el.addEventListener('change', function (ev) {
      var t = ev.target;
      var field = t && t.getAttribute ? t.getAttribute('data-photo') : null;
      if (!field || !t.files || !t.files[0]) return;
      var file = t.files[0];
      shrink(file, 900).then(function (data) {
        try { t.value = ''; } catch (e) { /* the next choice still fires */ }
        picBad = data ? '' : field;
        later();
        if (!data) return;
        var role = ctx.role;
        return addPhoto(id, field, data, function (row) {
          if (closed(row)) return false;
          if (field === 'billPhotos') return ctx.can('outsideJob') && photoN(row.billPhotos) < BILL_MAX;
          return mayPhoto(ctx);
        }).then(function () { return reread(); });
      });
    });
    /* A photo is saved the moment it is chosen (above), so choosing one is not typing. Its `input` stops here, short of
       what marks a sheet typed (kit.js wireSheet, desk.js paintEntry): closing the card after a photo asked "Discard
       this?" about nothing, and a sheet opened over a card opened from a bus asked it too. */
    el.addEventListener('input', function (ev) {
      var t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-photo')) ev.stopPropagation();
    }, true);
    h.reread = reread;
    h.fresh = function () { paint(true); };
  }

  /* v2/screens/jobcard.js close(): refused when the role does not hold the close or the gate is short. `closedBy` is the
     server's stamp and is not sent. The hours (or a reason, for a card away with no bill) go in the same save. */
  function closeNow(ctx, id, opts) {
    return edit(ctx, id, function (c) {
      if (!ctx.can('closeJob') || c.status === 'done' || c.status === 'verified') return false;
      if (!gateReady(c, ctx.rows('gatepasses'))) {
        var reason = ptext(opts && opts.reason);
        if (!isOutside(c) || !reason) return false;
        c.closeNoBillReason = clip(reason, 500);
      }
      var hrs = opts && typeof opts.hours === 'number' ? opts.hours : NaN;
      if (isFinite(hrs) && hrs >= HOURS_MIN) c.labourHours = hrs;
      c.status = 'done';
      c.closedAt = Date.now();
      c._closedHere = String(ctx.user.id);       // closed on this device, until the server's closedBy comes back (mayVerify)
    });
  }

  /* v2/screens/jobcard.js doDelete(): a card's parts go back on the shelf and what it was opened for waits again, in
     the old app's three steps and its order, so an interruption never leaves the store short with nothing to say why. */
  function removeCard(ctx, id) {
    var D = root.DB, now = Date.now();
    if (!D) return Promise.resolve(false);
    var all = function (st) { return Promise.resolve(D.all(st)).then(function (r) { return r || []; }, function () { return []; }); };
    return Promise.all([D.get('jobcards', id), all('ledger'), all('driverreports'), all('breakdowns'), all('parts')]).then(function (r) {
      var c = r[0];
      if (!c) return false;
      var issued = (r[1] || []).filter(function (l) { return l && !l._deleted && l.type === 'out' && String(l.jobId) === String(c.id) && Number(l.qty) > 0; });
      var waiting = [];
      (r[2] || []).forEach(function (x) { if (x && !x._deleted && String(x.jobId) === String(c.id)) waiting.push(['driverreports', x]); });
      (r[3] || []).forEach(function (x) { if (x && !x._deleted && String(x.jobId) === String(c.id)) waiting.push(['breakdowns', x]); });
      var reg = regOf(ctx.rows('buses'), c.busId);
      var chain = Promise.resolve();
      issued.forEach(function (l, i) {
        chain = chain.then(function () {
          var q = Number(l.qty) || 0;
          return D.put('ledger', { id: 'l-' + now.toString(36) + '-del-' + i, partId: l.partId, type: 'in', qty: q, jobId: null,
            reason: 'Back from a deleted job card' + (reg ? ' · ' + reg : ''), unitCost: 0, by: ctx.user.id, at: now }).then(function () {
            var p = byId(r[4], l.partId);
            if (!p) return null;
            var np = {};
            for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) np[k] = p[k];
            np.qty = (Number(p.qty) || 0) + q;
            np.updatedAt = now;
            r[4][r[4].indexOf(p)] = np;
            return D.put('parts', np);
          });
        });
      });
      waiting.forEach(function (w) {
        chain = chain.then(function () {
          var nr = {};
          for (var k in w[1]) if (Object.prototype.hasOwnProperty.call(w[1], k)) nr[k] = w[1][k];
          nr.jobId = null; nr.updatedAt = now;
          /* a report the card answered is `addressed` (v2's addressReport, answerReport above): with only the card's id
             taken off it stayed answered, out of the Inbox for good, under a sheet that says it goes back to waiting */
          if (w[0] === 'driverreports' && nr.status === 'addressed') { nr.status = 'open'; nr.resolvedAt = null; }
          return D.put(w[0], nr);
        });
      });
      return chain.then(function () {
        c.deletedBy = ctx.user.id; c.deletedAt = now; c.deleteReason = ''; c._deleted = true; c.updatedAt = now;
        return ctx.write('jobcards', c);
      }).then(function () { return ctx.load(['parts']); }).then(function () { return true; });
    }).then(null, function () { return false; });
  }

  /* ===== Inline pickers (a list that takes the sheet's place; the kit holds only two sheets) =============== */

  function pickView(o) {
    var KT = K(), q = String(o.q || '').toLowerCase().replace(/\s+/g, '');
    var hits = o.items.filter(function (it) {
      return !q || (String(it.title) + String(it.sub || '')).toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0;
    });
    var cap = o.cap || 40, rows;
    if (!hits.length) rows = KT.row({ title: { html: '<span class="k-muted">' + esc(tt('kitNoResults', [o.q])) + '</span>' } });
    else {
      rows = hits.slice(0, cap).map(function (it) { return KT.row({ act: 'ipPick', args: String(it.id), title: it.title, sub: it.sub, right: it.right }); }).join('');
      if (hits.length > cap) rows += KT.row({ title: { html: '<span class="k-muted">' + esc(tt('flJTypeToNarrow')) + '</span>' } });
    }
    return rows;
  }
  /* What draws a sheet again for a reason of its own: a photo that came back, a save or a load that landed. It never lands
     under a press (kit.js afterPress), and it leaves alone a list that is open in the sheet (the two below; their Back row
     says so): a photo that came back to the job card while "Who is on it?" was open took the list off the page and its
     ticks with it (22 Dec 2026). Nothing is lost by it: Back and the choice draw the sheet again, with what came
     meanwhile on it. */
  function drawLater(h, draw) {
    function now() { if (!h.el.querySelector('.fl-backrow')) draw(); }
    return function () { K().afterPress(now); };
  }
  /* Draws the pick view into the sheet and wires it; `back()` restores the form, `pick(item)` is the choice.
     `backLabel` names the back row where "Back" does not say enough. */
  function pickInto(h, o) {
    var KT = K();
    h.update('<button type="button" class="fl-backrow" data-act="ipBack">' + ic('back', 14) + '<span>' + esc(o.backLabel || tt('flJBack')) + '</span></button>' +
      KT.search({ id: 'fl-ip-q', placeholder: o.placeholder }) + '<div class="k-group fl-iplist">' + pickView({ items: o.items, q: '', cap: o.cap }) + '</div>');
    var q = h.el.querySelector('#fl-ip-q'), list = h.el.querySelector('.fl-iplist');
    if (q) q.addEventListener('input', function () { list.innerHTML = pickView({ items: o.items, q: q.value, cap: o.cap }); });
    KT.on(h.el, 'ipBack', function () { o.back(); });
    KT.on(h.el, 'ipPick', function (b) {
      var it = o.items.filter(function (x) { return String(x.id) === b.args; })[0];
      if (it) o.pick(it);
    });
  }
  /* "Who is on it?" the same way, with Done in the footer: as a sheet of its own it was the third whenever the card was
     already the second (from a bus, the Inbox, a mechanic's cards), took the card's place, and Done had no card to go
     back to (client sweep, 17 Dec, F1). The ticks are the list's own until Done; Back leaves the crew as it was.
     `o.back()` draws the card again, `o.done(ids, button)` takes the choice and draws it (a promise when it saves).
     The list opens at its top and the card comes back where it was: the job card's ON IT is below the fold on a phone,
     and the list kept the card's scroll (measured at 360x640, 13 mechanics, the card scrolled to its ON IT: the list
     opened 202 px down, Back and the search out of sight). Counted as the place it was. */
  function crewInto(h, ctx, o) {
    var KT = K(), selected = (o.selected || []).map(String);
    var sb = h.el.querySelector('.k-sheet-body'), was = sb ? sb.scrollTop : 0;
    try { if (typeof App !== 'undefined' && typeof App.opened === 'function') App.opened('mechPicker'); } catch (e) { /* counting never blocks a draw */ }
    h.update('<button type="button" class="fl-backrow" data-act="mpBack">' + ic('back', 14) + '<span>' + esc(tt('flJBack')) + '</span></button>' +
      '<p class="fl-lab-t">' + esc(tt('flJMechTitle')) + '</p>' + KT.search({ id: 'fl-mp-q', placeholder: tt('flJMechSearch') }) +
      '<div class="k-group fl-mplist">' + mechRows(ctx, selected, '') + '</div>');
    if (sb) sb.scrollTop = 0;
    setFooter(h, KT.button({ label: tt('flJDone'), kind: 'primary', act: 'mpDone', control: 'job-mech-done' }), 1);
    var q = h.el.querySelector('#fl-mp-q'), list = h.el.querySelector('.fl-mplist');
    function paint() { list.innerHTML = mechRows(ctx, selected, q.value); }
    function returned() { var b = h.el.querySelector('.k-sheet-body'); if (b) b.scrollTop = was; }
    /* a name looked for is not typing to lose: heard by the kit, the job card (no other typing in it) asked "Discard
       this?" when it was closed after the crew was saved */
    q.addEventListener('input', function (ev) { ev.stopPropagation(); paint(); });
    KT.on(h.el, 'mpBack', function () { o.back(); returned(); });
    KT.on(h.el, 'mpToggle', function (b) {
      var i = selected.indexOf(b.args);
      if (i >= 0) selected.splice(i, 1); else selected.push(b.args);
      paint();
    });
    KT.on(h.el, 'mpNone', function () { selected = []; paint(); });
    KT.on(h.el, 'mpDone', function (b) { Promise.resolve(o.done(selected.slice(), b)).then(returned); });
  }

  /* ===== The small sheets of a card ========================================================================= */

  function areaField(id, label, ph, value, rows) {
    return '<label class="fl-lab"><span>' + esc(label) + '</span><textarea class="fl-text" id="' + id + '" rows="' + (rows || 3) + '" placeholder="' + esc(ph || '') + '">' + esc(value || '') + '</textarea></label>';
  }
  function inputField(id, label, ph, value) {
    return '<label class="fl-lab"><span>' + esc(label) + '</span><input class="fl-in" id="' + id + '" type="text" autocomplete="off" placeholder="' + esc(ph || '') + '" value="' + esc(value || '') + '"></label>';
  }
  function setBusy(btn, word) {
    btn.setAttribute('aria-disabled', 'true');
    var s = btn.querySelector('span');
    if (s) s.textContent = word;
  }
  function unbusy(btn, word) {
    btn.removeAttribute('aria-disabled');
    var s = btn.querySelector('span');
    if (s) s.textContent = word;
  }

  /* "The bus is away": where (required) and the vendor. v2/screens/jobcard.js saveAway(): outside, outsideCity and
     externalVendor (only if typed), nothing else. */
  function awaySpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var KT = K(), id = c.id;
    return {
      name: 'jobAway', title: tt('flJAwayTitle'), sub: regOf(ctx.rows('buses'), c.busId), detent: 'large',
      body: inputField('fl-aw-where', tt('flJAwayWhere'), '', c.outside ? c.outsideCity : '') + '<p class="fl-err" id="fl-aw-err" hidden>' + esc(tt('flJAwayNeed')) + '</p>' +
        inputField('fl-aw-who', tt('flJAwayWho'), '', c.outside ? c.externalVendor : ''),
      actions: [KT.button({ label: tt('flJAwaySave'), kind: 'primary', act: 'awSave', control: 'job-away-save' })],
      onOpen: function (h) {
        KT.on(h.el, 'awSave', function (b) {
          var where = ptext(h.el.querySelector('#fl-aw-where').value), vendor = ptext(h.el.querySelector('#fl-aw-who').value);
          h.el.querySelector('#fl-aw-err').hidden = where !== '';
          if (!where) return;
          setBusy(b, tt('flJSaving'));
          edit(ctx, id, function (card) {
            if (!ctx.can('outsideJob') || closed(card)) return false;
            card.outside = true; card.outsideCity = where;
            if (vendor) card.externalVendor = vendor;
          }).then(function (r) {
            if (!r) { unbusy(b, tt('flJAwaySave')); KT.toast(tt('flJNotDone')); return; }
            h.close(); KT.toast(tt('flJAwaySaved', [where]));
            refreshJob();
          });
        });
      }
    };
  }

  /* When it came in (or, away, reached the workshop): v2's one-time sheet. A time on the card's own day, never later than now. */
  function timeSpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var KT = K(), id = c.id;
    return {
      name: 'jobTime', title: c.outside ? tt('flJTimeReached') : tt('flJTimeCame'), sub: tt('flJTimeToday') + ' ' + istDay(Date.now()), detent: 'large',
      body: '<label class="fl-lab"><span>' + esc(tt('flJEntered')) + '</span><input class="fl-in" id="fl-tm" type="time"></label><p class="fl-err" id="fl-tm-err" hidden></p>',
      actions: [KT.button({ label: tt('flJNewSave'), kind: 'primary', act: 'tmSave', control: 'job-time-save' })],
      onOpen: function (h) {
        KT.on(h.el, 'tmSave', function (b) {
          var v = h.el.querySelector('#fl-tm').value, err = h.el.querySelector('#fl-tm-err');
          var m = /^(\d{1,2}):(\d{2})/.exec(v || '');
          if (!m) { err.textContent = tt('flJTimeNeed'); err.hidden = false; return; }
          /* the typed time is the garage's (IST) time of today */
          var day = istDay(Date.now()), p = day.split('-');
          var ms = Date.UTC(+p[0], +p[1] - 1, +p[2], +m[1], +m[2]) - IST;
          if (ms > Date.now()) { err.textContent = tt('flJTimeLater', [clock(Date.now())]); err.hidden = false; return; }
          err.hidden = true;
          setBusy(b, tt('flJSaving'));
          edit(ctx, id, function (card) { card.enterAt = ms; }).then(function (r) {
            if (!r) { unbusy(b, tt('flJNewSave')); KT.toast(tt('flJNotDone')); return; }
            h.close(); refreshJob();
          });
        });
      }
    };
  }

  /* Move to another bus: v2/screens/jobcard.js moveWrite(): one write; busMoves gains {from, to, by, at, reason}. */
  function moveSpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var KT = K(), id = c.id, signed = c.status === 'verified', chosen = null;
    var items = live(ctx.rows('buses')).filter(function (b) { return String(b.id) !== String(c.busId); })
      .map(function (b) { return { id: b.id, title: b.regNo || b.id, sub: [b.model, b.company].filter(Boolean).join(' · ') }; });
    function form() {
      return '<p class="fl-note">' + esc(tt(signed ? 'flJMoveWarnSigned' : 'flJMoveWarn')) + '</p>' +
        KT.group({ rows: [KT.row({ act: 'mvChoose', title: tt('flJBus'), right: chosen ? chosen.title : tt('flJChooseBus'), chevron: true, control: 'job-move-bus' })] }) +
        (signed ? inputField('fl-mv-why', tt('flJMoveWhy'), '', '') : '');
    }
    function actions(h) {
      var act = h.el.querySelector('.k-sheet-act');
      if (act) act.innerHTML = KT.button({ label: chosen ? tt('flJMoveTo', [chosen.title]) : tt('flJMove'), kind: 'primary', act: 'mvSave', disabled: !chosen, control: 'job-move-save' });
    }
    return {
      name: 'jobMove', title: tt('flJMoveTitle'), sub: regOf(ctx.rows('buses'), c.busId), detent: 'large', body: form(),
      actions: [KT.button({ label: tt('flJMove'), kind: 'primary', act: 'mvSave', disabled: true, control: 'job-move-save' })],
      onOpen: function (h) {
        function show() { h.update(form()); actions(h); }
        KT.on(h.el, 'mvChoose', function () {
          pickInto(h, { items: items, placeholder: tt('flJPickBus'), back: show, pick: function (it) { chosen = it; show(); } });
        });
        KT.on(h.el, 'mvSave', function (b) {
          if (!chosen) return;
          var why = h.el.querySelector('#fl-mv-why'), reason = why ? clip(ptext(why.value), 200) : '';
          setBusy(b, tt('flJSaving'));
          edit(ctx, id, function (card) {
            if (!mayMove(card, ctx.can) || String(chosen.id) === String(card.busId)) return false;
            card.busMoves = (card.busMoves || []).concat([{ from: card.busId, to: String(chosen.id), by: ctx.user.id, at: Date.now(), reason: card.status === 'verified' ? reason : '' }]);
            card.busId = String(chosen.id);
          }).then(function (r) {
            if (!r) { unbusy(b, tt('flJMove')); KT.toast(tt('flJNotDone')); return; }
            h.close(); KT.toast(tt('flJMoved', [chosen.title]));
            refreshJob();
          });
        });
      }
    };
  }

  /* The labour hours a card done in the garage is closed with (v2/screens/jobcard.js hoursSheet, round 6 item 3): a
     stepper in half hours from 2, never below half an hour; written in the same save as the close. */
  function hoursSpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var KT = K(), id = c.id;
    var held = Number(c.labourHours);
    var n = isFinite(held) && held > 0 ? held : HOURS_START;
    var floor = isFinite(held) && held > HOURS_MIN ? held : HOURS_MIN;
    function fmtH(x) { return String(Math.round(x * 2) / 2); }
    function body() {
      return '<p class="fl-lab-t">' + esc(tt('flJHoursTitle')) + '</p><div class="fl-stepper">' +
        '<button type="button" class="fl-step-b" data-act="hrLess" aria-label="' + esc(tt('flJHoursLess')) + '"' + (n <= floor ? ' aria-disabled="true"' : '') + '>&minus;</button>' +
        '<output class="fl-hours">' + esc(tt('flJHoursValue', [fmtH(n)])) + '</output>' +
        '<button type="button" class="fl-step-b" data-act="hrMore" aria-label="' + esc(tt('flJHoursMore')) + '">+</button></div>' +
        '<p class="fl-note">' + esc(tt('flJHoursHint')) + '</p>' +
        /* the hours held are the first repair's as well: the figure given now is the whole job's */
        (lastRework(c) && held > 0 ? '<p class="fl-note">' + esc(tt('rwHours', [fmtH(held)])) + '</p>' : '');
    }
    return {
      name: 'jobHours', title: tt('flJClose'), sub: regOf(ctx.rows('buses'), c.busId), detent: 'large', body: body(),
      actions: [KT.button({ label: tt('flJClose'), kind: 'primary', act: 'hrClose', control: 'job-hours-close' })],
      onOpen: function (h) {
        function step(d) { n = Math.max(floor, Math.round((n + d) * 2) / 2); h.update(body()); }
        KT.on(h.el, 'hrLess', function (b) { if (b.getAttribute('aria-disabled') !== 'true') step(-HOURS_STEP); });
        KT.on(h.el, 'hrMore', function () { step(HOURS_STEP); });
        KT.on(h.el, 'hrClose', function (b) {
          setBusy(b, tt('flJClosing'));
          closeNow(ctx, id, { hours: n }).then(function (r) {
            if (!r) { unbusy(b, tt('flJClose')); KT.toast(tt('flJNotDone')); return; }
            h.close(); KT.toast(tt('flJClosed'));
            if (args && args.onClosed) args.onClosed();
          });
        });
      }
    };
  }

  /* "Close without the bill" (v2/screens/jobcard.js noBillSheet, saveNoBill): the reason is required and stays on the card. */
  function noBillSpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var KT = K(), id = c.id;
    return {
      name: 'jobNoBill', title: tt('flJNoBillTitle'), sub: regOf(ctx.rows('buses'), c.busId), detent: 'large',
      body: areaField('fl-nb', tt('flJNoBillAsk'), '', '', 3) + '<p class="fl-err" id="fl-nb-err" hidden>' + esc(tt('flJNoBillNeed')) + '</p><p class="fl-note">' + esc(tt('flJNoBillKeep')) + '</p>',
      actions: [KT.button({ label: tt('flJClose'), kind: 'primary', act: 'nbSave', control: 'job-nobill-save' })],
      onOpen: function (h) {
        KT.on(h.el, 'nbSave', function (b) {
          var reason = ptext(h.el.querySelector('#fl-nb').value);
          h.el.querySelector('#fl-nb-err').hidden = reason !== '';
          if (!reason) return;
          setBusy(b, tt('flJClosing'));
          closeNow(ctx, id, { reason: reason }).then(function (r) {
            if (!r) { unbusy(b, tt('flJClose')); KT.toast(tt('flJNotDone')); return; }
            h.close(); KT.toast(tt('flJClosed'));
            if (args && args.onClosed) args.onClosed();
          });
        });
      }
    };
  }

  /* The card as it is sent back (UI section 1): open again with its closing, sign-off and times off, all seven kept in
     the entry. The server writes the entry again from the card it holds; this is what the phone shows until then. */
  var SENT_OFF = ['closedAt', 'closedBy', 'verifiedAt', 'verifiedBy', 'startAt', 'completeAt', 'outAt'];
  function sendBack(card, reason, me, now) {
    var entry = { id: 'rw-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36), reason: clip(reason, 200), at: now,
      by: me && me.id ? me.id : null, from: card.status, crew: crew(card).map(function (x) { return x.userId; }),
      after: photoN(card.afterPhotos), labourHours: card.labourHours === undefined ? null : card.labourHours };
    var count = Number(card.reworkCount);
    SENT_OFF.forEach(function (k) { entry[k] = card[k] === undefined ? null : card[k]; card[k] = null; });
    card.reworks = (card.reworks || []).concat([entry]);
    card.reworkCount = (isFinite(count) && count > 0 ? count : 0) + 1;
    card.status = 'open';
    delete card._closedHere;
    return card;
  }

  function reworkSpec(args, ctx) {
    var c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c || !ctx.can('verifyJob')) return null;
    var KT = K(), id = c.id, users = ctx.rows('users');
    var names = crew(c).map(function (m) { return nameOf(users, m.userId) || m.userId; }).join(', ');
    return {
      name: 'jobRework', title: tt('rwTitle'), sub: regOf(ctx.rows('buses'), c.busId), detent: 'large',
      body: areaField('fl-rw', tt('rwAsk'), '', '', 3) + '<p class="fl-err" id="fl-rw-err" hidden>' + esc(tt('rwNeed')) + '</p>' +
        '<p class="fl-note">' + esc(names ? tt('rwNote', [names]) : tt('rwNobody')) + '</p>',
      actions: [KT.button({ label: tt('rwTitle'), kind: 'primary', act: 'rwSave', control: 'job-rework-save' })],
      onOpen: function (h) {
        KT.on(h.el, 'rwSave', function (b) {
          if (b.getAttribute('aria-disabled') === 'true') return;
          var reason = ptext(h.el.querySelector('#fl-rw').value);
          h.el.querySelector('#fl-rw-err').hidden = reason !== '';
          if (!reason) return;
          setBusy(b, tt('rwBusy'));
          var gone = false;
          edit(ctx, id, function (card) {
            gone = !closed(card);                     // sent back from another phone meanwhile: nothing is written
            if (gone || !ctx.can('verifyJob')) return false;
            sendBack(card, reason, ctx.user, Date.now());
          }).then(function (r) {
            if (!r && !gone) { unbusy(b, tt('rwTitle')); KT.toast(tt('n4NotSaved')); return; }
            h.close();
            KT.toast(tt(gone ? 'rwGone' : (root.navigator && root.navigator.onLine === false ? 'n4SavedPhone' : 'rwDone')));
            refreshJob();
          });
        });
      }
    };
  }

  /* After a second-sheet write the card underneath is read again. The job sheet is the one that registered itself last. */
  var lastJob = null;
  function refreshJob() { if (lastJob && lastJob.reread) lastJob.reread(); }

  /* ===== Who is on it (mechanic picker) ===================================================================== */

  function mechRows(ctx, selected, q) {
    var KT = K(), users = live(ctx.rows('users')).filter(function (u) { return u.role === 'mechanic'; });
    var openBy = {}, cards = live(ctx.rows('jobcards'));
    cards.forEach(function (c) { if (inYard(c)) crew(c).forEach(function (x) { openBy[x.userId] = (openBy[x.userId] || 0) + 1; }); });
    var n = String(q || '').toLowerCase().replace(/\s+/g, '');
    users = users.filter(function (u) { return !n || String(u.name || '').toLowerCase().replace(/\s+/g, '').indexOf(n) >= 0; });
    users.sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var rows = '';
    if (!n) rows += KT.row({ act: 'mpNone', title: tt('flJMechNobody'), right: selected.length === 0 ? { html: '<span class="fl-check">' + ic('check', 18) + '</span>' } : '' });
    rows += users.map(function (u) {
      var on = selected.indexOf(String(u.id)) >= 0, k = openBy[u.id] || 0;
      return KT.row({ act: 'mpToggle', args: String(u.id), avatar: { id: u.id, name: u.name }, title: u.name || u.id,
        sub: k === 1 ? tt('flJMechJob1') : tt('flJMechJobs', [k]), right: on ? { html: '<span class="fl-check">' + ic('check', 18) + '</span>' } : '' });
    }).join('');
    return rows;
  }
  /* The list as a sheet of its own. The cards no longer open it (they draw the list inside themselves, crewInto); it
     stays registered for a caller whose sheet is the first, and as the place "Who opened what" counts the list under. */
  function mechSpec(args, ctx) {
    var KT = K();
    var selected = ((args && args.selected) || []).map(String);
    return {
      name: 'mechPicker', title: tt('flJMechTitle'), detent: 'large',
      body: KT.search({ id: 'fl-mp-q', placeholder: tt('flJMechSearch') }) + '<div class="k-group fl-mplist">' + mechRows(ctx, selected, '') + '</div>',
      actions: [KT.button({ label: tt('flJDone'), kind: 'primary', act: 'mpDone', control: 'job-mech-done' })],
      onOpen: function (h) {
        var q = h.el.querySelector('#fl-mp-q'), list = h.el.querySelector('.fl-mplist');
        function paint() { list.innerHTML = mechRows(ctx, selected, q.value); }
        q.addEventListener('input', paint);
        KT.on(h.el, 'mpToggle', function (b) {
          var i = selected.indexOf(b.args);
          if (i >= 0) selected.splice(i, 1); else selected.push(b.args);
          paint();
        });
        KT.on(h.el, 'mpNone', function () { selected = []; paint(); });
        KT.on(h.el, 'mpDone', function () {
          h.close();
          if (args && typeof args.onDone === 'function') args.onDone(selected.slice());
        });
      }
    };
  }

  /* ===== New job card / Edit ================================================================================ */

  function lastReadingFor(ctx, busId, exceptId) {
    var b = byId(ctx.rows('buses'), busId), best = b && b.odometer != null ? Number(b.odometer) : null;
    ctx.rows('jobcards').forEach(function (j) {
      if (!j || j._deleted || String(j.busId) !== String(busId) || j.id === exceptId || j.odometer == null) return;
      if (best == null || Number(j.odometer) > best) best = Number(j.odometer);
    });
    return best;
  }

  function newJobSpec(args, ctx) {
    var KT = K(), editing = args && args.id ? byId(ctx.rows('jobcards'), args.id) : null;
    if (args && args.id && !editing) return null;
    /* A new card comes with what the place it was opened from knows: a bus's sheet its bus (fleet.js n4NewJob), a
       driver's report its bus, its words and itself (inbox.js n4MakeJob). It opened blank, and the card made never
       answered the report, which stayed in the Inbox for the next person to make a second card (client sweep, 17 Dec,
       F4). The bus's own mark sets the tick, as when the bus is chosen (njBus): left off, Save would take the mark off. */
    var from = !editing && args ? args : {};
    var given = from.busId || from.bus ? byId(live(ctx.rows('buses')), from.busId || from.bus) : null;
    var reportId = from.reportId ? String(from.reportId) : null;
    var st = {
      bus: editing ? byId(ctx.rows('buses'), editing.busId) : given,
      problem: editing ? editing.problem || '' : String(from.problem || from.fault || ''),
      priority: editing ? editing.priority || 'medium' : (['high', 'medium', 'low'].indexOf(from.priority) >= 0 ? from.priority : 'medium'),
      crew: [], odo: '', odoBroken: !!(given && given.odoBroken === true), photos: [], picBad: false, notes: editing && typeof editing.notes === 'string' ? editing.notes : ''
    };
    var mayMark = ctx.can('writeBusOdometer');
    /* onDone(cardId): the card this form came to, made here or the open one it offered; never called when it is closed
       without either (parity UI 2.3: a breakdown keeps the number of its card). */
    function tell(cardId) { if (typeof from.onDone === 'function') from.onDone(String(cardId)); }

    function openFor(bus) {
      return live(ctx.rows('jobcards')).filter(function (c) { return String(c.busId) === String(bus.id) && !closed(c) && (!editing || c.id !== editing.id); })[0] || null;
    }
    function crewNames() {
      if (!st.crew.length) return tt('flJNobody');
      return st.crew.map(function (id) { return nameOf(ctx.rows('users'), id) || id; }).join(', ');
    }
    function saveReady() { return editing ? !!ptext(st.problem) : !!(st.bus && ptext(st.problem)); }
    function body() {
      var out = '';
      if (!editing) {
        out += '<p class="fl-lab-t">' + esc(tt('flJBus')) + '</p>' +
          KT.group({ rows: [KT.row({ act: 'njBus', title: tt('flJBus'), right: st.bus ? (st.bus.regNo || st.bus.id) : tt('flJChooseBusRow'), chevron: true, control: 'newjob-bus' })] });
        var dup = st.bus ? openFor(st.bus) : null;
        if (dup) {
          out += '<p class="fl-warn">' + esc(tt('flJBusHasCard', [dup.problem || ''])) + '</p>' +
            KT.group({ rows: [KT.row({ act: 'njOpen', args: String(dup.id), title: { html: '<span class="fl-tinttext">' + esc(tt('flJOpenIt')) + '</span>' }, chevron: true })] });
        }
      }
      out += areaField('fl-nj-problem', tt('flJWrong'), tt('flJWrongPh'), st.problem, 3);
      out += '<p class="fl-lab-t">' + esc(tt('flJUrgent')) + '</p>' + KT.segmented({ id: 'njPrio', on: st.priority, items: [
        { id: 'high', label: tt('flJHigh') }, { id: 'medium', label: tt('flJMedium') }, { id: 'low', label: tt('flJLow') }] });
      if (editing) {
        out += areaField('fl-nj-notes', tt('flJNotes'), '', st.notes, 2);
      } else {
        out += '<p class="fl-lab-t">' + esc(tt('flJWho')) + '</p>' +
          KT.group({ rows: [KT.row({ act: 'njCrew', title: tt('flJMechanic'), right: crewNames(), chevron: true, control: 'newjob-crew' })] });
        if (!st.odoBroken) out += '<p class="fl-lab-t">' + esc(tt('flJOdometer')) + '</p><div class="k-group">' + KT.field({ id: 'fl-nj-odo', label: tt('flJOdo'), inputmode: 'numeric', value: st.odo }) + '</div>';
        if (mayMark) out += '<label class="fl-switch"><input type="checkbox" id="fl-nj-broken" data-control="newjob-odobroken"' + (st.odoBroken ? ' checked' : '') + '><span>' + esc(tt('flJOdoBroken')) + '</span></label>';
        out += '<p class="fl-lab-t">' + esc(tt('flJPhotosBefore')) + '</p><div class="fl-thumbs">' +
          st.photos.map(function (p) { return '<img class="fl-thumb" src="' + pic(p) + '" alt="">'; }).join('') +
          (st.photos.length < 2 ? '<label class="fl-add" aria-label="' + esc(tt('flJAddPhoto')) + '">' + ic('camera', 22) + '<input class="k-vh" type="file" accept="image/*" capture="environment" data-photo="before"></label>' : '') + '</div>' + (st.picBad ? KT.picBad('fl-nj-bad', true) : '');
      }
      return out;
    }
    function actions() {
      return KT.button({ label: tt('flJNewSave'), kind: 'primary', act: 'njSave', disabled: !saveReady(), hint: saveReady() ? '' : tt('flJNewNeed'), control: 'newjob-save' });
    }
    return {
      name: 'newJob', title: editing ? tt('flJEditTitle') : tt('flJNew'), sub: editing ? regOf(ctx.rows('buses'), editing.busId) : '', detent: 'large',
      body: body(), actions: [actions()],
      onOpen: function (h) {
        var el = h.el;
        /* what is typed is kept before the sheet is drawn again, or a picker would wipe it */
        function grab() {
          var p = el.querySelector('#fl-nj-problem'); if (p) st.problem = p.value;
          var n = el.querySelector('#fl-nj-notes'); if (n) st.notes = n.value;
          var o = el.querySelector('#fl-nj-odo'); if (o) st.odo = o.value;
          var b = el.querySelector('#fl-nj-broken'); if (b) st.odoBroken = b.checked;
        }
        function draw() { h.update(body()); drawFoot(); }
        var later = drawLater(h, function () { grab(); draw(); });
        /* The footer is looked up where the sheet is now, not where it first opened: the desk draws a sheet again onto
           a new element when the one above it closes (desk.js showTop), and this form, written into the first one,
           left Save grey under a form that had the bus and the fault (client sweep, 17 Dec, F7). */
        function drawFoot() {
          var act = h.el.querySelector('.k-sheet-act');
          if (act) act.innerHTML = actions();
        }
        el.addEventListener('input', function (ev) {
          grab();
          if (ev.target && ev.target.id === 'fl-nj-problem') drawFoot();
        });
        el.addEventListener('change', function (ev) {
          var t = ev.target;
          if (t && t.id === 'fl-nj-broken') { grab(); draw(); return; }
          if (t && t.getAttribute && t.getAttribute('data-photo') && t.files && t.files[0]) {
            shrink(t.files[0], 900).then(function (data) {
              st.picBad = !data;
              if (data) st.photos.push(data); else t.value = '';
              later();
            });
          }
        });
        KT.on(el, 'njPrio', function (b) { grab(); st.priority = String(b.args); draw(); });
        KT.on(el, 'njBus', function (b) {
          grab();
          var items = live(ctx.rows('buses')).map(function (x) { return { id: x.id, title: x.regNo || x.id, sub: [x.model, x.company].filter(Boolean).join(' · ') }; })
            .sort(function (a, b2) { return String(a.title).localeCompare(String(b2.title)); });
          pickInto(h, { items: items, placeholder: tt('flJPickBus'), back: draw, pick: function (it) {
            st.bus = byId(ctx.rows('buses'), it.id);
            /* the bus's own mark sets the tick (v2/screens/jobs.js onPick), as the old app's sheet did */
            st.odoBroken = !!(st.bus && st.bus.odoBroken === true);
            draw();
          } });
        });
        KT.on(el, 'njOpen', function (b) {
          var id = b.args;
          h.close();
          tell(id);
          setTimeout(function () { A().sheet('job', { id: id }); }, 0);
        });
        KT.on(el, 'njCrew', function () {
          grab();
          crewInto(h, ctx, { selected: st.crew, back: draw, done: function (ids) { st.crew = ids; draw(); } });
        });
        KT.on(el, 'njSave', function (b) {
          grab();
          if (b.getAttribute('aria-disabled') === 'true' || !saveReady()) return;
          if (editing) { saveEdit(b); return; }
          saveNew(b);
        });
        function saveEdit(b) {
          setBusy(b, tt('flJSaving'));
          edit(ctx, editing.id, function (c) {
            var problem = ptext(st.problem);
            if (problem !== (c.problem || '')) c.problem = problem;
            if (['high', 'medium', 'low'].indexOf(st.priority) >= 0 && st.priority !== (c.priority || 'medium')) c.priority = st.priority;
            if (ptext(st.notes) !== ptext(c.notes)) c.notes = st.notes;
          }).then(function (r) {
            if (!r) { unbusy(b, tt('flJNewSave')); KT.toast(tt('flJNewFailed')); return; }
            h.close(); KT.toast(tt('flJEditSaved'));
            refreshJob();
          });
        }
        function saveNew(b) {
          var D = root.DB;
          var n = st.odoBroken || st.odo === '' ? null : Number(st.odo);
          var go = function () {
            var rec = newRecord({ busId: st.bus.id, problem: st.problem, priority: st.priority, crew: st.crew, odometer: st.odo, odoBroken: st.odoBroken, photos: st.photos, reportId: reportId }, ctx.user, Date.now());
            if (!rec) return;
            var SM = root.Sync;
            st.photos.forEach(function (p) { if (SM && typeof SM.markTaken === 'function') SM.markTaken(rec, 'beforePhotos', p); });
            setBusy(b, tt('flJSaving'));
            ctx.write('jobcards', rec).then(function () {
              st.photos.forEach(function (p) { if (SM && typeof SM.queuePhoto === 'function') { try { SM.queuePhoto('jobcards', rec.id, 'beforePhotos', p); } catch (e) { /* still on the card */ } } });
              return answerReport(ctx, reportId, rec.id);      // after the card: a report never names a card that is not there
            }).then(function () {
              /* the tick onto the bus (v2/screens/jobs.js saveNew), only when it changes the mark and only for a login that writes a bus */
              if (mayMark && typeof st.odoBroken === 'boolean') {
                return Promise.resolve(D.get('buses', rec.busId)).then(function (bus) {
                  if (bus && (bus.odoBroken === true) !== st.odoBroken) {
                    bus.odoBroken = st.odoBroken; bus.odoBrokenAt = st.odoBroken ? rec.createdAt : null;
                    return ctx.write('buses', bus);
                  }
                }).then(null, function () { /* the card is saved; the bus keeps its mark */ });
              }
            }).then(function () {
              h.close(); KT.toast(tt('flJNewSaved', [st.bus.regNo || st.bus.id]));
              /* the place the form was opened from, told the card is made (inbox.js: the report it answered) */
              if (typeof from.onSaved === 'function') from.onSaved(rec);
              tell(rec.id);
            }, function () { unbusy(b, tt('flJNewSave')); KT.toast(tt('flJNewFailed')); });
          };
          /* v2/screens/jobs.js readingOk(): below the last reading is refused, far above it is asked about once */
          if (n !== null && isFinite(n) && root.Odo) {
            var last = lastReadingFor(ctx, st.bus.id);
            var low = last != null && typeof root.Odo.check === 'function' ? root.Odo.check(last, n, Date.now()) : null;
            if (low) { KT.toast(low.message); return; }
            var far = last != null && typeof root.Odo.far === 'function' ? root.Odo.far(last, null, n, Date.now()) : null;
            if (far) {
              KT.dialog({ title: tt('flJOdometer'), body: root.Odo.farText(far), ok: root.Odo.farWord('odoFarYes'), cancel: root.Odo.farWord('odoFarNo') }).then(function (yes) { if (yes) go(); });
              return;
            }
          }
          go();
        }
      }
    };
  }

  /* ===== Need a part ======================================================================================== */

  function needPartSpec(args, ctx) {
    var KT = K(), c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c) return null;
    var id = c.id, st = { part: null, qty: '1', note: '' };
    var parts = live(ctx.rows('parts'));
    var items = parts.map(function (p) {
      var q = Number(p.qty);
      return { id: p.id, title: p.name || p.id, sub: p.partNo ? String(p.partNo) : '',
        right: { html: (q > 0 ? '<span class="fl-qtyline">' + esc(tt('flJOnShelf', [String(p.qty) + (p.unit ? ' ' + p.unit : '')])) + '</span>' : '<span class="fl-qtyline fl-red">' + esc(tt('flJNoneLeft')) + '</span>') } };
    });
    function body() {
      return KT.group({ head: tt('flJWhichPart'), rows: [KT.row({ act: 'npPart', title: tt('flJPart'), right: st.part ? st.part.title : tt('flJChoosePart'), chevron: true, control: 'needpart-part' })] }) +
        '<div class="k-section"><h2 class="k-section-t">' + esc(tt('flJHowMany')) + '</h2></div><div class="k-group">' + KT.field({ id: 'fl-np-qty', label: tt('flJQty'), inputmode: 'numeric', value: st.qty }) + '</div>' +
        '<div class="k-section"><h2 class="k-section-t">' + esc(tt('flJNote')) + '</h2></div>' + areaField('fl-np-note', '', tt('flJNotePh'), st.note, 2).replace('<span></span>', '');
    }
    function qtyOk() { var n = Number(String(st.qty).replace(/\s+/g, '')); return isFinite(n) && n > 0 && Math.floor(n) === n; }
    function actions() {
      var ok = !!st.part && qtyOk();
      return KT.button({ label: tt('flJAskStore'), kind: 'primary', act: 'npSend', disabled: !ok, hint: st.part ? '' : tt('flJChoosePart'), control: 'needpart-send' });
    }
    return {
      name: 'needPart', title: tt('flJNeedPartTitle'), sub: regOf(ctx.rows('buses'), c.busId) + ' · ' + (c.problem || ''), detent: 'large',
      body: body(), actions: [actions()],
      onOpen: function (h) {
        var el = h.el;
        function grab() {
          var q = el.querySelector('#fl-np-qty'); if (q) st.qty = q.value;
          var n = el.querySelector('#fl-np-note'); if (n) st.note = n.value;
        }
        function drawFoot() { var act = h.el.querySelector('.k-sheet-act'); if (act) act.innerHTML = actions(); }   // where the sheet is now, as the New job card's
        function draw() { h.update(body()); drawFoot(); }
        el.addEventListener('input', function () { grab(); drawFoot(); });
        KT.on(el, 'npPart', function () {
          grab();
          pickInto(h, { items: items, placeholder: tt('flJPartSearch'), back: draw, pick: function (it) { st.part = it; draw(); } });
        });
        KT.on(el, 'npSend', function (b) {
          grab();
          if (b.getAttribute('aria-disabled') === 'true' || !st.part || !qtyOk()) return;
          setBusy(b, tt('flJAsking'));
          var part = byId(ctx.rows('parts'), st.part.id) || { id: st.part.id, name: st.part.title };
          var qty = Number(String(st.qty).replace(/\s+/g, ''));
          edit(ctx, id, function (card) {
            card.partRequests = (card.partRequests || []).concat([requestRecord(part, qty, st.note, ctx.user, Date.now())]);
          }).then(function (r) {
            if (!r) { unbusy(b, tt('flJAskStore')); KT.toast(tt('flJNewFailed')); return; }
            h.close(); KT.toast(tt('flJAsked', [(part.name || '') + ' × ' + qty]));
            refreshJob();
            if (args && typeof args.onSent === 'function') args.onSent();
          });
        });
      }
    };
  }

  /* ===== Done (mechanic) ==================================================================================== */

  /* The mechanic's finish: completeAt, which the mechanic writes (v2/screens/jobcard.js stamp(): "the mechanic writes two
     fields", startAt and completeAt), plus what ui.md 7.6.3 asks for on the sheet: what was done, and the after photos.
     The note is added to the card's own `notes` (the field v2's edit sheet writes; no new field is made) after what is
     there, never over it; the photos go to `afterPhotos` as the supervisor's do. */
  function doneSpec(args, ctx) {
    var KT = K(), c = byId(ctx.rows('jobcards'), args && args.id);
    if (!c || !guard(c, ctx.user)) return null;
    var id = c.id, photos = [], picBad = false;
    function body() {
      return areaField('fl-dn-note', tt('flJWhatDid'), tt('flJWhatDidPh'), '', 3) +
        '<p class="fl-lab-t">' + esc(tt('flJPhotosAfter')) + '</p><div class="fl-thumbs">' +
        photos.map(function (p) { return '<img class="fl-thumb" src="' + pic(p) + '" alt="">'; }).join('') +
        (photos.length < 2 ? '<label class="fl-add" aria-label="' + esc(tt('flJAddPhoto')) + '">' + ic('camera', 22) + '<input class="k-vh" type="file" accept="image/*" capture="environment" data-photo="after"></label>' : '') + '</div>' + (picBad ? KT.picBad('fl-dn-bad', true) : '') +
        '<p class="k-foot">' + esc(tt('flJPhotosNeed')) + '</p>';
    }
    return {
      name: 'done', title: tt('flJFinishTitle'), sub: regOf(ctx.rows('buses'), c.busId) + ' · ' + (c.problem || ''), detent: 'large',
      body: body(), actions: [KT.button({ label: tt('flJMarkDone'), kind: 'primary', act: 'dnSave', control: 'done-save' })],
      onOpen: function (h) {
        var el = h.el, note = '';
        var later = drawLater(h, function () {
          var n = el.querySelector('#fl-dn-note'); if (n) note = n.value;
          h.update(body());
          var n2 = el.querySelector('#fl-dn-note'); if (n2) n2.value = note;
        });
        el.addEventListener('input', function (ev) { if (ev.target && ev.target.id === 'fl-dn-note') note = ev.target.value; });
        el.addEventListener('change', function (ev) {
          var t = ev.target;
          if (t && t.getAttribute && t.getAttribute('data-photo') && t.files && t.files[0]) {
            shrink(t.files[0], 900).then(function (data) {
              picBad = !data;
              if (data) photos.push(data); else t.value = '';
              later();
            });
          }
        });
        KT.on(el, 'dnSave', function (b) {
          setBusy(b, tt('flJSaving'));
          var SM = root.Sync, when = Date.now();
          edit(ctx, id, function (card) {
            if (closed(card) || num(card.completeAt) !== null || !onJob(card, ctx.user.id)) return false;
            card.completeAt = when;
            var add = ptext(note);
            if (add) card.notes = ptext(card.notes) ? card.notes + '\n' + add : add;
            if (photos.length) {
              card.afterPhotos = (card.afterPhotos || []).concat(photos);
              photos.forEach(function (p) { if (SM && typeof SM.markTaken === 'function') SM.markTaken(card, 'afterPhotos', p); });
            }
          }).then(function (r) {
            if (!r) { unbusy(b, tt('flJMarkDone')); KT.toast(tt('flJNotDone')); return; }
            photos.forEach(function (p) { if (SM && typeof SM.queuePhoto === 'function') { try { SM.queuePhoto('jobcards', id, 'afterPhotos', p); } catch (e) { /* still on the card */ } } });
            h.close(); KT.toast(tt('flJDoneAt', [clock(when)]));
            if (args && typeof args.onDone === 'function') args.onDone();
          });
        });
      }
    };
  }

  /* ===== Registration ======================================================================================= */

  function wrap(fn, name) {
    return function (args, ctx) {
      var spec = fn(args, ctx);
      if (!spec) return null;
      if (name === 'job') {
        var inner = spec.onOpen;
        spec.onOpen = function (h) { lastJob = h; if (inner) inner(h); };
      }
      return spec;
    };
  }

  if (typeof App !== 'undefined') {
    App.defineSheet('job', wrap(jobSpec, 'job'), {
      addJob: { id: 'job-edit', where: 'sheet:job' },
      closeJob: { id: 'job-close', where: 'sheet:job' },
      verifyJob: { id: 'job-verify', where: 'sheet:job' },
      deleteJob: { id: 'job-delete', where: 'sheet:job' },
      moveJobBus: { id: 'job-move', where: 'sheet:job' },
      outsideJob: { id: 'job-away', where: 'sheet:job' },
      requestPart: { id: 'job-part', where: 'sheet:job' }
    });
    App.defineSheet('newJob', newJobSpec, { writeBusOdometer: { id: 'newjob-odobroken', where: 'sheet:newJob' } });
    App.defineSheet('mechPicker', mechSpec);
    App.defineSheet('needPart', needPartSpec);
    App.defineSheet('done', doneSpec);
    App.defineSheet('jobAway', awaySpec);
    App.defineSheet('jobMove', moveSpec);
    App.defineSheet('jobTime', timeSpec);
    App.defineSheet('jobHours', hoursSpec);
    App.defineSheet('jobNoBill', noBillSpec);
    App.defineSheet('jobRework', reworkSpec);
  }

  var api = {
    crew: crew, onJob: onJob, guard: guard, stage: stage, closed: closed, away: away, inYard: inYard, cardAt: cardAt,
    isOutside: isOutside, hasRequested: hasRequested, waitingRequest: waitingRequest, photoN: photoN, gateReady: gateReady,
    mayVerify: mayVerify, mayMove: mayMove, footer: footer, closeHint: closeHint, missingPhotos: missingPhotos,
    lastRework: lastRework, reworkTimes: reworkTimes, sentBack: sentBack, sendBack: sendBack,
    ageText: ageText, ageTone: ageTone, newRecord: newRecord, requestRecord: requestRecord, clock: clock, istDay: istDay,
    byId: byId, live: live, nameOf: nameOf, regOf: regOf, shrink: shrink, ensure: ensure, durWords: durWords, edit: edit,
    pickView: pickView, pickInto: pickInto, drawLater: drawLater, setBusy: setBusy, unbusy: unbusy, areaField: areaField, inputField: inputField, block: block,
    setFooter: setFooter, tint: tint, photoTile: photoTile,
    PHOTOS_NEEDED: PHOTOS_NEEDED
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
