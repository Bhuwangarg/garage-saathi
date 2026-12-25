/* Garage Saathi v2 — screen #4, the Job card. Plain script, no module system.
 * Test: test_v2_work.js. Spec: docs/v2/plan/screens-work.md section 3.
 *
 * The most important screen in v2, and the reason screens #3 and #4 are one
 * slice: THE MECHANIC'S OWN-CARDS RULE LIVES HERE, ONCE, as `guard(card, me)`,
 * and Jobs consumes it to narrow its list. `inventory/02 section 6.2` records what
 * happened when the same rule was written twice: in `viewJobDetail` (c5c11a1)
 * `mine` was computed and never enforced, and a mechanic opened another
 * mechanic's card and completed a part request on it. Two expressions, one of
 * which somebody edits, is the whole defect; so there is one expression, and
 * `crew()` beside it mirrors the server's `_job_crew` (sync_server.py:1278)
 * rather than inventing a second idea of who is on a job.
 *
 * WHAT THIS SCREEN WRITES, AND WHY IT IS SAFE ON A PROTOCOL THAT LOSES WRITES.
 * Conflict is whole-record last-write-wins on a device clock and v2 starts with
 * that bug (DECISIONS.md section 14). The field DIVISION is the design, not a
 * hope that the protocol gets fixed:
 *     the supervisor owns the card        enterAt, outAt, odometer, close
 *     the mechanic writes two fields      startAt, completeAt, and nothing else
 *     the storekeeper writes the one      partsUsed, which the server MERGES
 * Every sheet therefore reads the stored card at open, sets only the fields that
 * sheet owns, and puts the rest back untouched. There is no whole-card form.
 *
 * NO NEW FIELD. Every write below lands in a field that already exists
 * (`inventory/03 section 3.1`): a field v2 invents is erased the next time a v1
 * device writes that card, because v1 runs against the same database.
 *
 * ONE DELEGATED LISTENER, and it returns early on
 * `closest('input, select, textarea, label, .num')` BEFORE it reads [data-act].
 * This screen holds a .num (the odometer, the request quantity) and a
 * label-wrapped file input (the photo capture), and predeploy-gate.sh:508-511
 * and the sweep at :1073 already test exactly this regression: a count field
 * inside a pressable row threw the storekeeper off the screen mid-count. A row
 * that holds a field is div.v2row, never button.v2row.
 */
(function (root) {
  'use strict';

  var ID = 'jobcard';
  var YARD_CAP = 20;                   // rows per block before "20 of 63 shown"
  var PHOTOS_NEEDED = 2;               // this document's number, and what the gate line promises
  var HOUR = 3600000;
  var BILL_MAX = 4;                    // jobcards.billPhotos is capped at 4 (contract 4.2); a fifth tile is refused
  var PASS_SHOWN = 3;                  // pass rows in the outside block before "3 of 7 gate passes shown"
  var allPassesOf = null;              // round 8, item 9: the card whose every pass is drawn (its "Show all")
  var REASON_MAX = 500;                // jobcards.closeNoBillReason is <= 500 characters (contract 4.2)

  /* Closing and moving are ROLE rules with no capability behind them, and that
   * is not a shortcut. v1's `mayCloseJob` (app.js:3887) is
   * `['owner','supervisor'].includes(role)` — a helper, not an entry in the
   * permission table — so there is no `mayCloseJob` key in Caps.PERMS and
   * `Caps.can(role, 'mayCloseJob')` is false for EVERYBODY, the owner included.
   * Asking Caps for it would make the close button absent for the only two
   * people who hold it. These two lists are therefore the server's own rules,
   * transcribed: "only an owner or supervisor may close a job" and "only an
   * owner may move a verified job card to another bus" (sync_server.py). The
   * missing capability names are reported to the lead rather than minted here —
   * Caps.PERMS is F1's file and a grant invented in a screen is a grant nobody
   * reviewed.
   *
   * CHANGING THE BUS has two lists since round 8 (item 1; round8-old-app-features-ux.md section 1), the old app's
   * two ways by the card's state (actionsForJob, app.js): a card not signed off, the owner and the supervisor ("Edit /
   * reassign"); a signed-off card, the owner alone ("Change the bus"), and the sheet asks why. Both record the move.
   * The server refuses a signed-off card's move to everybody but the owner, and has no rule for an open card. */
  var CLOSE_ROLES = ['owner', 'supervisor'];
  var MOVE_OPEN_ROLES = ['owner', 'supervisor'];
  var MOVE_SIGNED_ROLES = ['owner'];

  /* ---------------------------------------------------------------------- *
   * WORDS. Every fixed word this screen draws, with its Hindi half beside it.
   * An empty `hi` is PENDING: w() draws the English with its id after it in
   * Hindi mode ("I have started [jobStarted]"), which is the whole of
   * v2-foundation-ui.md section 6.3 — a silent English fallback is how a screen
   * stayed English with every test passing. The nine ids screens-work.md
   * section 6.3 names by hand are first and keep their exact ids, because
   * v2-ux.md section 6 moved the Hindi risk onto the mechanic's two buttons
   * when Trip cash went: they are the first strings asked of the owner, not
   * the last. A builder does not guess Hindi for a word a mechanic acts on.
   * ---------------------------------------------------------------------- */
  var WORDS = {
    /* THE SCREEN'S OWN NAME. `Caps.SCREENS` names this id in its `word` field beside the English
     * `title`, and nothing registered it, so `Shell`'s nameOf() fell through to the title and the
     * nav, the header and every cross-reference to this screen drew UNMARKED English in Hindi mode.
     * Ten of the thirteen were like this. test_v2_words.js now fails on a `word` nobody registers. */
    scJobcard: { en: 'Job card', hi: 'जॉब कार्ड' },  // NEW, on his addJob (line 13)
    jobStarted: { en: 'I have started', hi: '' },
    jobDone: { en: 'I am done', hi: '' },
    jobStartedAt: { en: 'Started {time}', hi: '' },
    jobDoneAt: { en: 'Done {time}', hi: '' },
    jobTellSupervisor: { en: 'Saved on this phone. Tell the supervisor if the time is wrong.', hi: '' },
    jobWorkRecorded: { en: 'Your work is recorded', hi: '' },
    jobNeedPart: { en: 'I need a part', hi: '' },
    jobWaitingSignoff: { en: 'Waiting for sign-off', hi: '' },
    jobYouClosedIt: { en: 'Somebody else has to check this card. You closed it.', hi: '' },

    jcRecordedSub: { en: 'Done {time}. The supervisor closes the card.', hi: '' },
    jcAddEnter: { en: 'Add the enter time', hi: '' },
    jcAddEnterSub: { en: 'When did this bus come into the yard?', hi: '' },
    jcPutSomebody: { en: 'Put somebody on this job', hi: '' },
    jcPutSomebodySub: { en: 'Nobody is carrying it yet.', hi: '' },
    jcWaitPart: { en: 'Waiting for a part', hi: '' },
    jcWaitPartSub: { en: '{part} x{qty}, asked for at {time}. The store issues it.', hi: '' },
    jcAddAfter: { en: 'Add the two after photos', hi: '' },
    jcAddAfterSub: { en: 'The card cannot be closed without them.', hi: '' },
    jcWaitOther: { en: 'Waiting for a supervisor or the owner to check it', hi: '' },
    jcFinished: { en: 'Finished and signed off', hi: '' },
    jcFinishedSub: { en: 'Closed by {closer} {at}, signed off by {verifier} {vat}.', hi: '' },
    jcSignOff: { en: 'Sign off', hi: '' },
    jcSigningOff: { en: 'Signing off...', hi: '' },
    jcNotSignedOff: { en: 'Not signed off. The card is still closed and still waiting.', hi: '' },
    jcClose: { en: 'Close this card', hi: '' },
    jcClosing: { en: 'Closing...', hi: '' },
    // Round 6, item 3: the close asks for the labour hours, as the old app does (its words and Hindi, i18n-hi.js:157-158;
    // the last three are new, drafted for the owner to correct).
    jcHoursTitle: { en: 'Labour hours worked', hi: 'काम के घंटे' },
    jcHoursHint: { en: 'Confirm the hours you worked, then close.', hi: 'काम के घंटे पक्के करें, फिर बंद करें।' },
    jcHoursLess: { en: 'Half an hour less', hi: 'आधा घंटा कम' },
    jcHoursMore: { en: 'Half an hour more', hi: 'आधा घंटा ज़्यादा' },
    jcHoursValue: { en: '{n} hours', hi: '{n} घंटे' },
    // Round 9, item 4 (round9-change-and-refuse-ui.md section 4): the old app's sheetEditJob, for the owner and the
    // supervisor, on a card not signed off; and hours that only go up, here and in round 6's close sheet.
    jcEditCard: { en: 'Edit the card', hi: 'कार्ड बदलें' },  // NEW (draft)
    jcEditProblem: { en: 'Problem reported', hi: 'बताई गई समस्या' },  // NEW (draft)
    jcEditUrgent: { en: 'How urgent?', hi: 'कितना ज़रूरी?' },  // NEW (draft)
    jcEditNotes: { en: 'Notes (optional)', hi: 'नोट (ज़रूरी नहीं)' },  // NEW (draft)
    jcEditNotesPh: { en: 'Any extra detail for the mechanic', hi: 'मैकेनिक के लिए कोई और बात' },  // NEW (draft; the old app's placeholder)
    jcNeedProblem: { en: 'Describe the problem', hi: 'समस्या बताएं' },  // FROM i18n-hi.js (describeProblem)
    jcNotes: { en: 'Notes', hi: 'नोट' },  // NEW (draft)
    jcHoursFloor: { en: 'Hours can only be raised: the card holds {h}.', hi: 'घंटे सिर्फ़ बढ़ाए जा सकते हैं: कार्ड पर {h} हैं।' },  // NEW (draft)
    jcEditSaved: { en: 'Card saved', hi: 'कार्ड सेव हुआ' },  // NEW (draft)
    jcIssuePart: { en: 'Issue the part', hi: '' },
    jcSaving: { en: 'Saving...', hi: '' },

    jcShowing: { en: 'Showing what this phone received {age}', hi: '' },
    /* Round 2, audit A3 option 3: Me's "Open it to fix it" lands on this card, so the card says what the server
     * would not take, in the server's own words. */
    jcRefused: { en: 'The server did not take this card as it is here: {why}. Fix it here and save, or discard the change on Me.', hi: 'सर्वर ने यह कार्ड जैसा यहाँ है वैसा नहीं लिया: {why}। इसे यहीं ठीक करके सेव कीजिए, या "मैं" पर बदलाव हटाइए।' },  // NEW
    jcOfflineAge: { en: 'No connection since {time} — this may be out of date.', hi: '' },
    /* AND THE SAME SENTENCE WITH NO TIME IN IT, because a phone that has never
     * sent anything has no "since". REV-FLOW F6 was `lastSyncAt` seeded to 0
     * rather than null, so the epoch rendered as a clock time and this read
     * "No connection since 05:30" on a device that had never synced. With the honest
     * null the one above would render with an empty slot instead — a dangling
     * sentence, which is the same defect wearing better manners — so there are
     * two words for the two facts. */
    jcOfflineEver: { en: 'This phone has not sent anything yet — this may be out of date.', hi: '' },

    jcGateNeed: { en: 'To close: 2 photos before, 2 after', hi: '' },
    jcGateNeedSub: { en: '{before} before taken, {after} after still needed.', hi: '' },
    jcGateNone: { en: 'None taken yet. A vendor bill can stand in for them.', hi: '' },
    jcGateReady: { en: 'Ready to close', hi: '' },
    jcGateReadySub: { en: '2 before, 2 after. The photos are on the card.', hi: '' },

    jcPrioHigh: { en: 'High priority', hi: '' },
    jcPrioMedium: { en: 'Medium priority', hi: '' },
    jcPrioLow: { en: 'Low priority', hi: '' },
    jcBadgeNotStarted: { en: 'Not started', hi: '' },
    jcBadgeWorking: { en: 'Being worked on', hi: '' },
    jcBadgeVerified: { en: 'Signed off', hi: '' },

    jcCrewHead: { en: 'Who is on it', hi: '' },
    jcNoCrew: { en: 'Nobody is carrying this job yet', hi: '' },
    jcTimesHead: { en: 'The four times', hi: '' },
    /* The four steps drawn as a line (the canvas's job card): one short word each, over its time. */
    jcStepEnter: { en: 'Entered', hi: 'आई' },
    jcStepStart: { en: 'Started', hi: 'शुरू' },
    jcStepDone: { en: 'Done', hi: 'पूरा' },
    jcStepOut: { en: 'Out', hi: 'गई' },
    jcTimeEnter: { en: 'Came in {time}', hi: '' },
    jcTimeStart: { en: 'Work started {time}', hi: '' },
    jcTimeDone: { en: 'Work finished {time}', hi: '' },
    jcTimeOut: { en: 'Left the yard {time}', hi: '' },
    jcMissEnter: { en: 'Enter time — not recorded', hi: '' },
    jcMissStart: { en: 'Start time — not recorded', hi: '' },
    jcMissDone: { en: 'Done time — not recorded', hi: '' },
    jcMissOut: { en: 'Out time — not recorded', hi: '' },
    jcTapToAdd: { en: 'Tap to add it', hi: '' },
    // Round 6, item 1: a closed card says once, in words, which of its times were never recorded. Hindi from
    // hindi/HINDI-WORDS.md's own words for these times (jcMiss*), "not recorded" = दर्ज नहीं.
    jcMissClosed: { en: 'Not recorded on this card: {list}', hi: 'इस कार्ड पर दर्ज नहीं: {list}' },
    jcNmEnter: { en: 'enter time', hi: 'आने का समय' },
    jcNmStart: { en: 'start time', hi: 'शुरू का समय' },
    jcNmDone: { en: 'done time', hi: 'पूरा होने का समय' },
    jcNmOut: { en: 'out time', hi: 'निकलने का समय' },
    jcGapWait: { en: 'Waited {dur} before work started', hi: '' },
    jcGapWorked: { en: 'Worked {dur}', hi: '' },
    jcGapStood: { en: 'Stood {dur} after the work was done', hi: '' },
    jcGapNoEnter: { en: 'Enter time not recorded, so the wait is unknown', hi: '' },
    jcGapNegative: { en: 'Finished before it started — one of these times is wrong.', hi: '' },
    jcChange: { en: 'Change', hi: '' },
    jcHoursMins: { en: '{h} h {m} m', hi: '' },
    jcMinsOnly: { en: '{m} m', hi: '' },

    jcOdoHead: { en: 'Odometer', hi: '' },
    jcOdoWhen: { en: 'Read when the bus came in', hi: '' },
    jcOdoNotRead: { en: 'Not read yet', hi: '' },
    jcOdoBroken: { en: 'Odometer is broken', hi: '' },
    jcOdoLower: { en: 'Lower than the last reading, {last}', hi: '' },
    jcOdoLabel: { en: 'Odometer reading', hi: '' },

    jcPartsHead: { en: 'Parts, as of {age}', hi: '' },
    jcNoParts: { en: 'No parts issued against this card', hi: '' },
    jcIssuedBy: { en: 'Issued by {who} {time}', hi: '' },
    jcReused: { en: 'reused', hi: 'पुराना' },  // NEW round 8, item 3: the old app's isReusedShort
    jcLedgerNote: { en: 'The store’s ledger is what this is counted from.', hi: '' },
    jcRequestsHead: { en: 'Part requests', hi: '' },
    jcNoRequests: { en: 'Nobody has asked for a part', hi: '' },
    jcReqWaiting: { en: 'Waiting at the store, asked for {time}', hi: '' },
    jcCoresHead: { en: 'Old parts returned', hi: '' },
    jcNoCores: { en: 'No old parts returned', hi: '' },
    jcCoreSub: { en: 'Worn, photographed {time} by {who}', hi: '' },
    jcSeeAll: { en: '{shown} of {total} shown. See all', hi: '' },

    jcPhotosHead: { en: 'Photos', hi: '' },
    jcBefore: { en: 'Before ({n})', hi: '' },
    jcAfter: { en: 'After ({n})', hi: '' },
    jcPhotoNeed: { en: 'Two photos before, two after. Needed to close this card.', hi: '' },
    jcPhotoFixed: { en: 'Photos are fixed once the card is closed.', hi: '' },
    jcTakePhoto: { en: 'Take photo', hi: '' },


    // Round 8, item 1 (round8-old-app-features-ui.md section 1): the old app's own words for it (jbChangeBus and the
    // rest, app.js and i18n-hi.js), so the two apps say the same thing about the same move.
    jcMoveBus: { en: 'Change the bus', hi: 'बस बदलें' },  // CHANGED round 8 (was "Move to another bus")
    jcFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },          // round 5, order item 2
    jcMoveTitle: { en: 'Correct the bus on this job card', hi: 'इस जॉब कार्ड की बस ठीक कीजिए' },  // NEW, the old app's
    jcMoveWarn: { en: 'Everything on this card — parts, labour, outside work — moves to the bus you pick.',
                  hi: 'इस कार्ड का सब कुछ — पुर्जे, मज़दूरी, बाहर का काम — उसी बस पर चला जाएगा जो आप चुनेंगे।' },  // NEW
    jcMoveWarnSigned: { en: 'Everything on this card — parts, labour, outside work — moves to the bus you pick. Nothing else on a verified card changes.',
                        hi: 'इस कार्ड का सब कुछ — पुर्जे, मज़दूरी, बाहर का काम — उसी बस पर चला जाएगा जो आप चुनेंगे। जाँचे हुए कार्ड में और कुछ नहीं बदलता।' },  // NEW, the old app's
    jcMovePass: { en: 'This card has a gate pass for {reg}. The pass stays as it was printed.',
                  hi: 'इस कार्ड पर {reg} का गेट पास है। गेट पास जैसा छपा था वैसा ही रहेगा।' },  // NEW (draft)
    jcMoveWhy: { en: 'Why (optional)', hi: 'वजह (ज़रूरी नहीं)' },  // NEW, the old app's
    jcMoveWhyPh: { en: 'e.g. logged against the wrong bus', hi: 'जैसे ग़लत बस पर लिख दिया था' },  // NEW, the old app's
    jcMoved: { en: 'Moved to {reg}', hi: 'भेजा गया {reg}' },  // NEW, the old app's jbMoved and the bus
    jcMoveLine: { en: 'Bus corrected from {bus}', hi: 'बस ठीक की गई — {bus} से' },  // NEW, the old app's jbCorrected
    // Round 8, item 11 (round8-old-app-features-ui.md section 11): the old card's "Cost & impact" lines (app.js
    // viewJobDetail), in the glossary's words: पुर्जे, मज़दूरी, बाहर का काम, and Today's मरम्मत खर्च.
    jcCostHead: { en: 'Cost', hi: 'खर्च' },  // NEW (the old app's heading was "Cost & impact"; the impact is not here)
    jcCostParts: { en: 'Parts', hi: 'पुर्जे' },  // NEW, the old app's
    jcCostLabour: { en: 'Labour ({h} hr)', hi: 'मज़दूरी ({h} घंटे)' },  // NEW, the old app's
    jcCostLabourBare: { en: 'Labour', hi: 'मज़दूरी' },  // NEW: hours that are not a number have no "(h hr)"
    // No hours on the card (0, or none: a card not closed yet, an old app's close, or one away for repair; a close in
    // the garage records at least half an hour since round 6), said as such, not as "0 hr" (round 8's branch, the
    // builder's call on the audit's early look at 02c4504). The figure and the totals are unchanged: they count it as
    // 0, as the old app does.
    jcCostLabourNone: { en: 'Labour (hours not recorded)', hi: 'मज़दूरी (घंटे दर्ज नहीं)' },  // NEW (draft: मज़दूरी the old app's, दर्ज नहीं HINDI-WORDS.md's)
    jcCostOutside: { en: 'Outside work', hi: 'बाहर का काम' },  // NEW (the old app's "Outside")
    jcCostTotal: { en: 'Repair cost', hi: 'मरम्मत खर्च' },  // NEW, the old app's; Hindi as Today's kpiRepair30
    jcDeleteCard: { en: 'Delete this card', hi: '' },
    // Round 6, item 10: the old app's delete sheet, its words and its Hindi (app.js:196-202, i18n-hi.js:187-194).
    jcDjTitle: { en: 'Delete this job card', hi: 'यह जॉब कार्ड मिटाएँ' },
    jcDjWarn: { en: 'The card disappears from every phone. This cannot be undone.', hi: 'कार्ड हर फ़ोन से हट जाएगा। यह वापस नहीं आएगा।' },
    jcDjParts: { en: '{n} parts go back into the store', hi: '{n} पुर्जे स्टोर में वापस चले जाएँगे' },
    jcDjReports: { en: '{n} driver report(s) go back to waiting', hi: '{n} ड्राइवर शिकायत फिर से लंबित हो जाएगी' },
    jcDjKeep: { en: 'If the work really happened, do not delete it: the parts are gone and this card is the only record of where they went.', hi: 'अगर काम सच में हुआ है तो मत मिटाइए — पुर्जे जा चुके हैं और यही कार्ड उनका एकमात्र हिसाब है।' },
    jcDjReason: { en: 'Why (optional)', hi: 'क्यों (ज़रूरी नहीं)' },
    jcDjReasonPh: { en: 'e.g. made while testing', hi: 'जैसे टेस्टिंग में बना था' },
    jcDjGo: { en: 'Yes, delete it', hi: 'हाँ, मिटा दीजिए' },
    jcDjDone: { en: 'Job card deleted. Parts back in the store.', hi: 'जॉब कार्ड मिट गया · पुर्जे स्टोर में वापस' },
    jcDjFailed: { en: 'Not deleted: try again.', hi: 'नहीं मिटा: फिर से कोशिश करें।' },
    // The ledger row's reason: a RECORD value, stored in English as the old app stores it (djLedger, app.js:202).
    jcDjLedger: { en: 'Back from a deleted job card', hi: 'मिटाए गए जॉब कार्ड से वापस' },

    jcNotOnPhone: { en: 'That job card is not on this phone', hi: '' },
    jcBackToJobs: { en: 'Back to jobs', hi: '' },

    jcChangedTitle: { en: 'This card changed', hi: '' },
    jcChangedBody: { en: 'Somebody changed this card while you were typing. If you save, your version replaces theirs.', hi: '' },
    jcSaveMine: { en: 'Save mine', hi: '' },
    jcLookFirst: { en: 'Look first', hi: '' },

    jcSheetEnter: { en: 'Enter time', hi: '' },
    jcSheetStart: { en: 'Start time', hi: '' },
    jcSheetDone: { en: 'Done time', hi: '' },
    jcSheetOut: { en: 'Out time', hi: '' },
    jcSheetDay: { en: 'Day', hi: '' },
    jcSheetTimeLater: { en: 'That is later than right now, {now}.', hi: '' },
    jcSave: { en: 'Save', hi: '' },
    jcQty: { en: 'Quantity', hi: '' },
    jcPartSearch: { en: 'Search a part', hi: '' },
    jcAsking: { en: 'Asking...', hi: '' },
    jcChoosePart: { en: 'Choose the part', hi: '' },

    /* ---- ROUND 3 (docs/v2/plan/round3-daily-work-ui.md section 6). Every one ships with its Hindi; the crew
     * words are the old app's own (i18n-hi.js lines 155, 175-177), copied and not rewritten. ---- */
    jcCrewWho: { en: 'Mechanic', hi: 'मैकेनिक' },
    jcCrewTask: { en: 'Doing', hi: 'क्या कर रहा है' },
    jcCrewTaskPh: { en: 'e.g. Electrical', hi: 'जैसे बिजली का काम' },
    jcCrewChoose: { en: 'Choose a mechanic', hi: 'मैकेनिक चुनिए' },
    jcCrewAdd: { en: 'Add mechanic', hi: 'मैकेनिक जोड़ें' },
    jcCrewRemove: { en: 'Remove', hi: 'हटाएँ' },
    jcCrewTwice: { en: 'The same mechanic is on the job twice', hi: 'एक ही मैकेनिक दो बार जुड़ गया है' },
    jcCrewEveryone: { en: 'Every mechanic is already on this job', hi: 'सारे मैकेनिक पहले से इस काम पर हैं' },
    jcCrewNeedOne: { en: 'Pick who to assign this to', hi: 'किसे सौंपना है चुनें' },
    jcSaved: { en: 'Saved', hi: 'सेव हो गया' },
    jcCloseNeeds: { en: 'Not closed yet. Still needed: {before} before, {after} after.', hi: 'अभी बंद नहीं हुआ। अभी चाहिए: पहले की {before}, बाद की {after}।' },
    jcClosedDone: { en: 'Card closed. Waiting for sign-off.', hi: 'कार्ड बंद हो गया। जाँच बाकी।' },
    jcPhotoUnread: { en: 'The photo could not be read. Take it again.', hi: 'फोटो पढ़ी नहीं जा सकी। दोबारा लीजिए।' },
    jcReqNeed: { en: 'Choose the part and type how many.', hi: 'पुर्जा चुनिए और कितने चाहिए लिखिए।' },
    jcReqSaved: { en: 'Asked. The store has your request.', hi: 'माँग भेज दी। स्टोर के पास आपकी माँग है।' },
    /* The ten trades the old app suggests for "Doing" (app.js:5860), drawn in the reader's language. What is
     * stored is what the person picked or typed: `task` is free text in the old app's records too. */
    jcTradeElectrical: { en: 'Electrical', hi: 'बिजली का काम' },
    jcTradeEngine: { en: 'Engine', hi: 'इंजन' },
    jcTradeBrakes: { en: 'Brakes', hi: 'ब्रेक' },
    jcTradeSuspension: { en: 'Suspension', hi: 'सस्पेंशन' },
    jcTradeGearbox: { en: 'Gearbox', hi: 'गियरबॉक्स' },
    jcTradeTyres: { en: 'Tyres', hi: 'टायर' },
    jcTradeAc: { en: 'AC', hi: 'एसी' },
    jcTradeBody: { en: 'Body / denting', hi: 'बॉडी / डेंटिंग' },
    jcTradePaint: { en: 'Paint', hi: 'पेंट' },
    jcTradeGeneral: { en: 'General', hi: 'आम काम' },

    /* ---- OUTSIDE REPAIR (UI 3, 4.1, 4.2, 4.6, 11). The Hindi for every id below is PENDING except the ones
     * v1 already has, which are copied from i18n-hi.js and never rewritten (UI 11.1). The four ids OR2
     * holds (jcPassIssuedBy, jcPassReceivedBy, jcPassMaking, jcPassWork) are registered in ui/passes.js
     * and not here: a word has one home and W.register throws on a second. */
    jcAwayAction: { en: 'The bus is away for repair', hi: '' },
    jcBackInYard: { en: 'Back in our yard', hi: '' },
    jcSendUnitOut: { en: 'Send a unit out on a gate pass', hi: '' },
    jcAwayHead: { en: 'Away for repair', hi: '' },
    jcOutsideHead: { en: 'Outside repair', hi: '' },
    jcAwayAt: { en: 'In {place}', hi: '' },
    jcAwayNobody: { en: 'Marked away. Nobody from our garage is on it.', hi: '' },
    jcAwayFor: { en: { one: 'Away for {n} day', other: 'Away for {n} days' }, hi: '' },
    jcWasAwayFor: { en: { one: 'Was away {n} day', other: 'Was away {n} days' }, hi: '' },
    jcAwaySince: { en: 'Since {date}', hi: '' },
    jcAwayNoTime: { en: 'No reached-the-workshop time recorded', hi: '' },
    jcNextReached: { en: 'Record when it reached the workshop', hi: '' },
    jcNextReachedWhy: { en: 'Until then nobody can say how many days.', hi: '' },
    jcNextReachedBtn: { en: 'Record the time', hi: '' },
    jcNextBill: { en: 'Add the vendor’s bill', hi: '' },
    jcNextBillWhy: { en: 'A photo of their bill closes this card.', hi: '' },
    jcNextBillBtn: { en: 'Photograph the bill', hi: '' },
    jcAwayReadyWhy: { en: 'The bus is still away. Close it when it is back.', hi: '' },
    jcBillHead: { en: 'Vendor’s bill ({n})', hi: '' },
    jcBillNeed: { en: 'The vendor’s bill. Needed to close this card.', hi: '' },
    jcBillTake: { en: 'Photograph the bill', hi: '' },
    jcGateBillNeed: { en: 'To close: a photo of the vendor’s bill', hi: '' },
    jcGateBillNone: { en: 'No bill photo yet. You can close without it by typing a reason.', hi: '' },
    jcGateBillOnCard: { en: 'The vendor’s bill is on the card.', hi: '' },
    jcGateBillOnPass: { en: 'The vendor’s bill is on gate pass {no}.', hi: '' },
    jcClosedNoBill: { en: 'Closed with no bill', hi: '' },
    jcNoBillTitle: { en: 'Close without the bill', hi: '' },
    jcNoBillState: { en: 'This card has no photo of the vendor’s bill.', hi: '' },
    jcNoBillWarnRow: { en: 'There is no bill photo on this card', hi: '' },
    jcNoBillWarnSub: { en: 'You can add the bill, or close it by typing a reason.', hi: '' },
    jcNoBillAsk: { en: 'Why is it closing without the bill?', hi: '' },
    jcNoBillPh: { en: 'e.g. Vendor will send the bill next week', hi: '' },
    jcNoBillKept: { en: 'This reason stays on the card. Anybody who reads the card will see it.', hi: '' },
    jcNoBillNeed: { en: 'Type the reason. The card cannot close without it.', hi: '' },
    jcNoBillSave: { en: 'Close the card', hi: '' },
    jcNoBillDone: { en: 'Card closed. No bill — your reason is on the card.', hi: '' },
    jcAwayTitle: { en: 'The bus is away', hi: '' },
    jcAwayWho: { en: 'Who is doing the work (if you know)', hi: '' },
    jcAwaySave: { en: 'Save', hi: '' },
    jcAwaySaving: { en: 'Saving...', hi: '' },
    jcAwaySaved: { en: 'Marked away, in {place}', hi: '' },
    jcBackDone: { en: 'Back in our yard', hi: '' },
    jcBackTitle: { en: 'Back in our yard', hi: '' },
    jcBackAsk: { en: { one: 'The bus is back from {vendor}. Away for {n} day.',
                       other: 'The bus is back from {vendor}. Away for {n} days.' }, hi: '' },
    jcBackAskNoTime: { en: 'The bus is back from {vendor}. No reached-the-workshop time was recorded, so the days away cannot be counted.', hi: '' },
    jcBackYes: { en: 'Yes, it is back', hi: '' },
    jcBackNo: { en: 'Not yet', hi: '' },
    jcPassRow: { en: 'Gate pass {no}', hi: '' },
    jcPassOut: { en: { one: '{unit} {serial} · out {n} day', other: '{unit} {serial} · out {n} days' }, hi: '' },
    jcPassBack: { en: 'Back {date} · serial matched', hi: '' },
    jcPassBackBad: { en: 'Back {date} · serial did not match', hi: '' },
    jcPassCap: { en: '{shown} of {total} gate passes shown, newest first.', hi: '' },
    jcPassAll: { en: 'Show all {total} gate passes', hi: '' },  // NEW round 8, item 9 (pending): the rest, in place
    /* THREE WORDS THE SPEC'S TABLE USES BUT UI 11.2 DOES NOT LIST. A row needs a name and the sheet needs
     * a month, and a screen may not draw an English literal; reported as PENDING with the rest. */
    jcOutsideCost: { en: 'Outside cost', hi: '' },
    jcAwayNoVendor: { en: 'No vendor recorded yet', hi: '' },
    jcMonths: { en: 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec', hi: '' },

    /* REUSED, Hindi copied from i18n-hi.js (UI 11.1): lines 180, 181, 183, 185, 186 and 22. */
    owHint: { en: 'Turn this on when the bus itself is away \u2014 standing at a workshop in another town, not in our yard.',
              hi: 'जब बस खुद बाहर खड़ी हो — किसी दूसरे शहर की वर्कशॉप में, अपने यार्ड में नहीं — तब यह चालू कीजिए।' },
    owCity: { en: 'Town or workshop', hi: 'शहर' },
    owCityPh: { en: 'e.g. Jaipur', hi: 'जैसे नोएडा' },
    owAway: { en: 'Away for repair', hi: 'बाहर मरम्मत पर' },
    owNoCity: { en: 'Which town is the bus in?', hi: 'बस किस शहर में है?' },
    owReached: { en: 'Reached the workshop', hi: 'वर्कशॉप पहुँचने का समय' },
    owVendNote: { en: 'The workshop holding the bus. What it charges goes in Outside cost.', hi: 'यही वर्कशॉप बस को रोके हुए है। वह जो लेगी वह “बाहर का खर्च” में डालिए।' },
    owWhere: { en: 'Where it is', hi: 'कहाँ है' },
    owAwayFor: { en: 'Away for', hi: 'कितने दिन से बाहर' },
    addPhotoNote: { en: 'Before AND after photos required to close a job (outside repairs: a bill photo)', hi: 'काम बंद करने के लिए पहले और बाद दोनों की फोटो ज़रूरी हैं (बाहर मरम्मत: बिल की फोटो)' }
  };

  var registered = false;
  function register() {
    if (registered || !root.W || typeof root.W.register !== 'function') return;
    root.W.register(WORDS);
    registered = true;
  }

  /* The {name} substitution. Named rather than positional so the owner filling
   * in the Hindi can see what goes where; w() has already taken care of {n}. */
  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && Object.prototype.hasOwnProperty.call(vals, k) ? String(vals[k]) : '';
    });
  }

  function say(id, vals, n) {
    register();
    /* w() takes the count as its second argument and strips a {n} it was not given, so "Before ({n})" drew
     * "Before ()". A count named in the values is the count. */
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s;
    if (registered && typeof root.w === 'function') s = root.w(id, n);
    else {
      var e = WORDS[id].en;
      s = typeof e === 'string' ? e : (n === 1 ? e.one : e.other);
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : s;
  }

  /* ---------------------------------------------------------------------- *
   * the plumbing every v2 module resolves at CALL time, never at load: S and
   * DB are made by boot.js, which loads last (v2/night.js's db() and
   * v2/router.js's caps() do the same, for the same reason).
   * ---------------------------------------------------------------------- */
  function db() { return root.DB || null; }
  function caps() { return root.Caps || null; }
  function V() { return root.V2 || null; }
  function can(role, cap) { var c = caps(); return !!(c && c.can(role, cap)); }
  function draw(name, size) { return typeof root.icon === 'function' ? root.icon(name, { size: size }) : ''; }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : ''; }
  function outside() { return root.Outside || null; }
  function passesApi() { return root.Passes || null; }

  /* "Is this an outside card" and the close gate are Outside's rules (v2/outside.js), shared by five
   * screens so they cannot drift. They are asked here, never restated. With Outside absent a card reads
   * as an INSIDE one, which fails closed: it then needs two photos before and two after. */
  function isOut(card) { var O = outside(); return !!(O && O.isOutside(card)); }

  /* OUR OWN IDS FROM ui/passes.js (ojAtVendor, ojBack, ojVendorPh, ojNew), read through w(). passes.js
   * registers its table lazily, on the first word it says, so on a card nobody has sent a unit out from
   * yet the ids are not registered and w() would throw. slipSheet({}) says a word and so registers the
   * table, draws nothing here and writes nothing. */
  var passWordsKicked = false;
  function pw(id) {
    var P = passesApi();
    if (!passWordsKicked && P && typeof P.slipSheet === 'function') {
      passWordsKicked = true;
      try { P.slipSheet({}); } catch (e) { /* the table is registered by the first say(), drawn or not */ }
    }
    return typeof root.w === 'function' ? root.w(id) : '';
  }

  /* ====================================================================== *
   * THE RULE. One expression, two consumers: this screen's guard and Jobs'
   * query. Everything about who may see a card is here and nowhere else.
   * ====================================================================== */

  /* Who is on a job card. The mirror of sync_server.py's `_job_crew` and of
   * v1's `jobCrew` (app.js:5862): `assignees` when it has anything, else the
   * single `assignedTo`, de-duplicated. A card written before multi-mechanic
   * jobs has only `assignedTo` and must still have a crew of one — dropping
   * that fallback would quietly lock those mechanics out of their own cards. */
  function crew(card) {
    var raw = (card && card.assignees && card.assignees.length)
      ? card.assignees
      : (card && card.assignedTo ? [{ userId: card.assignedTo, task: '' }] : []);
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var a = raw[i];
      if (!a || !a.userId || seen[a.userId]) continue;
      seen[a.userId] = true;
      out.push({ userId: String(a.userId), task: a.task || '' });
    }
    return out;
  }

  function onJob(card, userId) {
    if (!userId) return false;                       // a signed-out device holds nothing
    var c = crew(card);
    for (var i = 0; i < c.length; i++) if (c[i].userId === String(userId)) return true;
    return false;
  }

  /* MAY THIS PERSON SEE THIS CARD? The one own-cards rule.
   *
   * A mechanic sees only the cards they are on, BY ID — not by name, not by
   * bus, not by role. Everybody else who reached this screen at all reached it
   * through `viewJobs` and sees the whole board, which is the existing
   * arrangement and not this slice's to widen or narrow.
   *
   * Jobs calls this inside the function that BUILDS its array, before any
   * markup exists, which is v2-ux.md section 4.3's "narrowed in the query, not
   * in the view". This screen calls it before it reads a single field off the
   * card. Deny by default: a null card, a null reader and an unknown role all
   * return false.
   *
   * WHAT THIS IS NOT. The server narrows nothing on READ (`inventory/02
   * section 4.6`: `viewJobs` is client-only on the read side), so for a
   * mechanic this is a curtain and not a boundary until that read scope moves.
   * It IS a boundary on the write side — sync_server.py refuses "you are not on
   * this job" — and it is said here so nobody reads this function as more than
   * it is. */
  function guard(card, me) {
    if (!card || !me || !me.id) return false;
    if (String(me.role) !== 'mechanic') return true;
    return onJob(card, me.id);
  }

  /* Closed by this person and waiting for somebody else's sign-off: the supervisor's "Waiting for someone else" on
   * Today and the list it opens on Jobs, one rule in the one home of "is this the signed-in person" (round 6, item 11).
   * `closedBy` is the server's stamp, as mayVerify reads it. */
  function waitingOnOther(card, me) {
    return !!(card && me && me.id && card.status === 'done' && String(card.closedBy || '') === String(me.id));
  }

  /* ====================================================================== *
   * THE OTHER TWO SERVER MIRRORS
   * ====================================================================== */

  /* The close gate. `photoGateReady` in app.js:9018 is the existing client
   * mirror of the server's `_has_proof` (sync_server.py:1271).
   *
   * AN INSIDE CARD wants two photos before and two after, which is the one tightening this client
   * makes over the server (the gate LINE promises two of each, and a client that accepted one and then
   * said "Ready to close" would be lying about its own sentence).
   *
   * AN OUTSIDE CARD WANTS THE VENDOR'S BILL, and a single before photo no longer stands in for it. That
   * is the owner's decision 1: the bill on the card, or on a returned pass of this card, or a reason
   * somebody typed. The rule is Outside.gateMet; `passes` are this card's candidates and Outside picks
   * out the ones that are its own. */
  function gateReady(card, passes) {
    if (!card) return false;
    if (isOut(card)) return outside().gateMet(card, passes || []);
    var b = photoN(card.beforePhotos), a = photoN(card.afterPhotos);
    return b >= PHOTOS_NEEDED && a >= PHOTOS_NEEDED;
  }

  /* NOBODY SIGNS OFF THEIR OWN CLOSE — every role, the owner included
   * (DECISIONS.md section 10, and server-enforced since b1fb43b: "you closed
   * this job — someone else must verify it", with the supervisor's old
   * exemption gone). The control this answers for is ABSENT when it is false,
   * never disabled: the client rule is "never draw an action the server would
   * refuse". The `status === 'done'` half is the server's too — "a job must be
   * closed before it can be signed off". */
  function mayVerify(card, me) {
    if (!card || !me || !me.id) return false;
    if (card.status !== 'done') return false;
    if (!can(me.role, 'verifyJob')) return false;
    /* CLOSED ON THIS DEVICE, AND THE SERVER HAS NOT SAID SO YET (round 3, returned a third time: the audit's point 2).
     * `closedBy` is the server's stamp and comes back with its copy, so until then the person who pressed Close was
     * offered Sign off on their own close; pressed, the card was written as signed off and the server refused it for
     * good ("a job must be closed before it can be signed off"), its photos on no card. The close is marked here
     * (`_closedHere`, v2/sync.js LOCAL_MARKS) until the server's copy comes back; nobody on this device signs off a
     * close the server has not got. DECISIONS 10 is unchanged: the server still refuses anyone's own close. */
    if (card._closedHere) return false;
    return !(card.closedBy && String(card.closedBy) === String(me.id));
  }

  function mayClose(role) { return CLOSE_ROLES.indexOf(String(role)) !== -1; }
  function mayMove(role, card) {
    if (!card || card._deleted) return false;
    return (card.status === 'verified' ? MOVE_SIGNED_ROLES : MOVE_OPEN_ROLES).indexOf(String(role)) !== -1;
  }

  /* ====================================================================== *
   * small readers
   * ====================================================================== */

  function rows(m, name) { return (m && m.cache && m.cache[name]) || []; }
  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return list[i];
    return null;
  }
  function nameOf(users, id) {
    var u = byId(users || [], id);
    return u ? (u.name || u.id) : '';
  }
  function regOf(buses, id) {
    var b = byId(buses || [], id);
    return b ? (b.regNo || b.id) : '';
  }
  function partName(parts, id) {
    var p = byId(parts || [], id);
    return p ? (p.name || p.id) : String(id || '');
  }

  // 24-hour clock, the way a yard reads one. Digits only, so no language is in it.
  function hhmm(ms) {
    if (ms == null) return '';
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '';
    var h = d.getHours(), m = d.getMinutes();
    return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
  }

  function durWords(ms) {
    var mins = Math.round(Math.abs(Number(ms)) / 60000);
    if (mins < 60) return say('jcMinsOnly', { m: mins });
    return say('jcHoursMins', { h: Math.floor(mins / 60), m: mins % 60 });
  }

  function ageWords(at) {
    if (at == null) return '';
    var mins = Math.floor((Date.now() - Number(at)) / 60000);
    if (mins < 1) return say('jcMinsOnly', { m: 0 });
    if (mins < 60) return say('jcMinsOnly', { m: mins });
    return say('jcHoursMins', { h: Math.floor(mins / 60), m: mins % 60 });
  }

  function waitingRequest(card) {
    var r = (card && card.partRequests) || [];
    for (var i = 0; i < r.length; i++) {
      if (r[i] && (r[i].status === 'requested' || !r[i].status)) return r[i];
    }
    return null;
  }

  function lastSyncAt() {
    var s = root.Sync;
    if (!s || typeof s.info !== 'function') return null;
    try { var i = s.info(); return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }

  /* ====================================================================== *
   * THE ONE NEXT STEP (section 3.4). ONE row, for whoever is looking.
   *
   * The resolution order is FIXED so two readers never see two different "one"
   * steps for the same reason: the mechanic's rows first (they are
   * role-exclusive), then closed / verified state, then the store's issue, then
   * enter time, then crew, then part request, then photos, then close. The
   * first match wins and nothing below it is drawn.
   *
   * Returned as a descriptor rather than markup so the ORDER is testable
   * without reading HTML out of a string.
   * ====================================================================== */
  function nextStep(card, me, passes) {
    if (!card || !me) return { kind: 'none' };
    var role = String(me.role);

    if (role === 'mechanic') {
      if (!onJob(card, me.id)) return { kind: 'none' };
      /* A closed card offers neither "I have started" nor "Done" (round 6, item 1): on a signed-off card written by
       * the old app, with no start time, the start control was offered and wrote today's times onto the record. */
      if (isClosed(card)) return { kind: 'none' };
      if (card.startAt == null) return { kind: 'tapStart' };
      if (card.completeAt == null) return { kind: 'tapDone' };
      return { kind: 'recorded' };
    }

    if (card.status === 'verified') return { kind: 'verified' };
    if (card.status === 'done') {
      /* The second signature, foundation section 3.8. The closer's own row is
       * first, BEFORE the capability test, because a supervisor who closed the
       * card holds `verifyJob` and would otherwise match the row below. */
      if (card.closedBy && String(card.closedBy) === String(me.id)) return { kind: 'youClosed' };
      /* Closed on this device, and the server's own copy not back yet (mayVerify, round 3 returned a third time): the
       * closer is told it is theirs to leave, and nobody here is offered Sign off. */
      if (card._closedHere) return { kind: String(card._closedHere) === String(me.id) ? 'youClosed' : 'waitOther' };
      if (can(role, 'verifyJob')) return { kind: 'verify' };
      return { kind: 'waitOther' };
    }

    if (role === 'store') {
      var sq = waitingRequest(card);
      return (sq && can(role, 'issuePart')) ? { kind: 'issue', req: sq } : { kind: 'none' };
    }

    /* A BUS THAT IS AWAY HAS NO CREW STEP, and this branch sits ABOVE the crew branch for that reason.
     * Nobody from our garage is in Jaipur: asking for a crew member would tell the person to undo what
     * the screen just did to them. The order is the UI 3.4 table: when it reached the workshop (the
     * days cannot be counted until then), then the bill, then the close. */
    if (card.outside === true) {
      if (card.enterAt == null) return { kind: 'awayTime' };
      if (!gateReady(card, passes)) return { kind: 'awayBill' };
      return mayClose(role) ? { kind: 'awayReady' } : { kind: 'none' };
    }

    if (card.enterAt == null) return { kind: 'enterTime' };
    if (crew(card).length === 0) return { kind: 'crew' };
    var wq = waitingRequest(card);
    if (wq) return { kind: 'waitPart', req: wq };
    /* A vendor named on a bus that is in OUR yard is an outside card still (its gate is the bill), so the
     * photos step would send the person after two after-photos the gate does not want. */
    if (!gateReady(card, passes)) return { kind: isOut(card) ? 'awayBill' : 'photos' };
    if (mayClose(role)) return { kind: 'close' };
    return { kind: 'none' };
  }

  /* ====================================================================== *
   * markup builders
   * ====================================================================== */

  function row(o) {
    var tag = o.act ? 'button' : 'div';
    var attrs = o.act ? ' type="button" data-act="' + esc(o.act) + '"' + (o.extra || '') : (o.extra || '');
    var cls = 'v2row' + (o.why ? ' v2row-why' : '') + (o.tone ? ' ' + o.tone : '') + (o.cls ? ' ' + o.cls : '');
    return '<' + tag + ' class="' + cls + '"' + attrs + '>'
      + (o.lead ? '<span class="lead">' + o.lead + '</span>' : '')
      + '<div class="txt"><div class="t">' + (o.rawT ? o.t : esc(o.t)) + '</div>'
      + (o.sub ? '<div class="sub">' + (o.rawSub ? o.sub : esc(o.sub)) + '</div>' : '') + '</div>'
      + (o.trail ? '<div class="act">' + o.trail + '</div>' : '')
      + '</' + tag + '>';
  }

  function card_(head, body, cls) {
    return '<section class="card jc-block' + (cls ? ' ' + cls : '') + '">'
      + (head ? '<h2 class="jc-head">' + head + '</h2>' : '') + body + '</section>';
  }

  function badge(kind, mark, text) {
    return '<span class="badge badge-' + kind + '">' + draw(mark, 14) + ' ' + esc(text) + '</span>';
  }

  function btn(o) {
    return '<button type="button" class="btn ' + (o.cls || '') + '" data-act="' + esc(o.act) + '"'
      + (o.field ? ' data-field="' + esc(o.field) + '"' : '')
      + (o.off ? ' aria-disabled="true"' : '') + '>'
      + (o.mark ? draw(o.mark, 20) + ' ' : '') + esc(o.label) + '</button>';
  }

  function emptyLine(text) { return '<p class="jc-none">' + esc(text) + '</p>'; }

  /* ====================================================================== *
   * the blocks
   * ====================================================================== */

  // Block 1. The registration and the status badge.
  //
  // The screen's own NAME ("Job card") is the shell's h1 and is one name in
  // three places (screens-shell.md section 1.6), so the registration cannot go
  // there without becoming a synonym for it. It is the first line of the body
  // instead, with the badge beside it.
  function blockId(v) {
    return '<p class="jc-id"><span class="jc-reg">' + esc(regOf(v.buses, v.card.busId)) + '</span>'
      + statusBadge(v.card) + '</p>' + busMovesLines(v) + closedReason(v);
  }

  /* THE CARD'S MOVES (round 8, item 1): one quiet line each under its bus, oldest first, as the old app's card draws
   * them (app.js, jbCorrected): "Bus corrected from RJ14 PB 1234 · Supervisor · 29 Nov, 10:15 · why". */
  function busMovesLines(v) {
    var moves = Array.isArray(v.card.busMoves) ? v.card.busMoves.slice() : [], out = '', i, mv, bits;
    moves.sort(function (a, b) { return (Number(a && a.at) || 0) - (Number(b && b.at) || 0); });
    for (i = 0; i < moves.length; i++) {
      mv = moves[i];
      if (!mv) continue;
      bits = [say('jcMoveLine', { bus: regOf(v.buses, mv.from) || String(mv.from || '—') })];
      if (mv.by) bits.push(nameOf(v.users, mv.by) || String(mv.by));
      if (mv.at) bits.push(whenWords(mv.at));
      if (mv.reason) bits.push(String(mv.reason));
      out += '<p class="jc-note jc-moved">' + esc(bits.join(' · ')) + '</p>';
    }
    return out;
  }

  /* THE REASON, WHEREVER THE CARD IS READ (UI 3.2, decision 1: "not a silent override"). A card that
   * closed on a typed reason carries that reason, in the words whoever closed it typed, as a --t6 dim
   * line under the card's name, which is where the person signing it off is already looking. Block 4
   * says it again in the card's own state. Absent for a role without `outsideJob`: which vendor holds
   * a bus is not theirs to know. */
  function closedReason(v) {
    var c = v.card;
    if (!v.mayOutside || !isClosed(c) || !isOut(c)) return '';
    var g = outside().gateState(c, v.passes);
    return g.key === 'no-bill-reason' ? '<p class="jc-note jc-nobill">' + esc(g.reason) + '</p>' : '';
  }

  function isClosed(c) { return c.status === 'done' || c.status === 'verified'; }

  /* THE STAGE OF A CARD, read from what the old app writes (round 6, item 1; REPORT.md E1). The old app keeps a
   * card's place in `status` -- open, in-progress, done, verified (app.js:6235, :8959, :9248-9251, :9298) -- and
   * almost never writes `startAt` (3 of the garage's 71 cards carry it), so a badge read from `startAt` said "Not
   * started" on 68 of them. One function, for the list, the card and Today (Jobcard.stage):
   *   verified                                signed off            closed
   *   done                                    waiting for sign-off  closed
   *   in-progress, or any card with a start   being worked on
   *   open with no start                      not started
   * `at` is when the stage began, when that is known (the sign-off, the close, the start), else null. A closed card
   * has no running clock: its `at` is a date, not something to count from. */
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function stage(c) {
    c = c || {};
    if (c.status === 'verified') return { key: 'verified', closed: true, at: num(c.verifiedAt) || num(c.closedAt) || num(c.completeAt) };
    if (c.status === 'done') return { key: 'done', closed: true, at: num(c.closedAt) || num(c.completeAt) };
    var started = num(c.startAt) !== null ? num(c.startAt) : num(c.startedAt);
    if (c.status === 'in-progress' || started !== null) return { key: 'working', closed: false, at: started };
    return { key: 'notStarted', closed: false, at: null };
  }

  function statusBadge(c) {
    var st = stage(c);
    if (st.key === 'verified') return badge('ok', 'ok', say('jcBadgeVerified'));
    // NEVER the word "verified" on a card nobody has verified.
    if (st.key === 'done') return badge('warn', 'clock', say('jobWaitingSignoff'));
    if (st.key === 'working') return badge('ok', 'ok', say('jcBadgeWorking'));
    return badge('warn', 'clock', say('jcBadgeNotStarted'));
  }

  // Block 2. Freshness, stated once for the whole card.
  function blockFresh(v) {
    var when = hhmm(v.at);
    var text = v.offline
      ? (when === '' ? say('jcOfflineEver') : say('jcOfflineAge', { time: when }))
      : say('jcShowing', { age: ageWords(v.at) });
    return '<p class="jc-fresh">' + draw('clock', 14) + ' ' + esc(text) + '</p>';
  }

  /* Block 2b. The server would not take this card as it stands on this phone (v2/sync.js refused()): said on the
   * card, once, with the server's reason. Absent when there is nothing refused, which is nearly always. */
  function blockRefused(v) {
    var S2 = root.Sync;
    var list = S2 && typeof S2.refused === 'function' ? (S2.refused() || []) : [];
    var key = 'jobcards|' + (v.card && v.card.id), i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].key === key) {
        return '<p class="jc-note" data-refused>' + draw('warn', 14) + ' ' + esc(say('jcRefused', { why: list[i].reason || '' })) + '</p>';
      }
    }
    return '';
  }

  // Block 3. The one next step, in the ranked-row slot.
  function blockNext(v) {
    var s = v.step, c = v.card;
    switch (s.kind) {
      case 'tapStart': return tapButton('jobStart', say('jobStarted'));
      case 'tapDone': return tapButton('jobDone', say('jobDone'));
      case 'recorded':
        return slot(row({ why: true, tone: 'ok', lead: draw('ok', 20), t: say('jobWorkRecorded'),
                          sub: say('jcRecordedSub', { time: hhmm(c.completeAt) }) }));
      case 'enterTime':
        return slot(row({ why: true, tone: 'warn', lead: draw('clock', 20), t: say('jcAddEnter'),
                          sub: say('jcAddEnterSub'), act: 'jobTime', extra: ' data-field="enterAt"' }));
      case 'crew':
        return slot(row({ why: true, tone: 'warn', lead: draw('person', 20), t: say('jcPutSomebody'),
                          sub: say('jcPutSomebodySub'), act: 'jobCrew' }));
      case 'waitPart':
        return slot(row({ why: true, tone: 'warn', lead: draw('part', 20), t: say('jcWaitPart'),
                          sub: say('jcWaitPartSub', { part: partName(v.parts, s.req.partId),
                                                      qty: s.req.qty, time: hhmm(s.req.at) }) }));
      case 'photos':
        return slot(row({ why: true, tone: 'warn', lead: draw('camera', 20), t: say('jcAddAfter'),
                          sub: say('jcAddAfterSub'), act: 'jobToPhotos' }));
      /* ONE ACTION, ONE PLACE (round 7, round7-desk-layout-ui.md section 4): "Close this card" and "Sign off" are
       * drawn once, in the card's list of actions (block 14), at every width. This slot says the step in words and
       * draws no second button. A card ready to close says so in its own gate line just below ("Ready to close"),
       * so the slot is empty then. */
      case 'close':
        return '';
      /* THE AWAY CARD'S THREE STEPS (UI 3.4). The first is a pressable row that opens the one-time sheet
       * with its label switched to "Reached the workshop"; the second holds the camera itself, a label
       * wrapping a file input, so it is a div and not a button (a label inside a button is invalid and
       * the early return on `label` would swallow the tap); the third is the close, ENABLED, because on
       * an outside card the close is never a disabled button with a secret. */
      case 'awayTime':
        return slot(row({ why: true, tone: 'warn', lead: draw('clock', 20), t: say('jcNextReached'),
                          sub: say('jcNextReachedWhy'), act: 'jobTime', extra: ' data-field="enterAt"',
                          trail: '<span class="btn btn-primary">' + esc(say('jcNextReachedBtn')) + '</span>' }));
      case 'awayBill':
        return slot(row({ why: true, tone: 'warn', lead: draw('camera', 20), t: say('jcNextBill'),
                          sub: say('jcNextBillWhy'),
                          trail: v.mayCapture && billRoom(c) ? billCapture(say('jcNextBillBtn'), true) : '' }));
      case 'awayReady':
        return slot(row({ why: true, tone: 'ok', lead: draw('ok', 20), t: say('jcGateReady'),
                          sub: say('jcAwayReadyWhy') }));
      /* Issuing is Store's (#6) flow — v2-ux.md section 3.1 step 5 writes the
       * ledger, then the stock, then `partsUsed`, in that order, and this
       * screen owns none of those three. So the control HANDS OVER, carrying
       * this card's id: the store opens with THIS card already chosen and
       * never pre-selected from a list ([E] d738a6e). */
      case 'issue':
        return slot('<button type="button" class="btn btn-primary jc-big" data-act="jobIssue"'
          + ' data-card="' + esc(c.id) + '">' + draw('part', 20) + ' ' + esc(say('jcIssuePart')) + '</button>');
      /* The second signature, copy verbatim from foundation section 3.8. The
       * closer's row MUST NOT PRESS: a row that moves under the thumb and then
       * does nothing is the feedback failure inverted. It is a div, so it is
       * also not in the tab order. */
      case 'youClosed':
        return slot(row({ why: true, tone: 'warn', lead: draw('clock', 20), t: say('jobWaitingSignoff'),
                          sub: say('jobYouClosedIt') }));
      case 'verify':
        return slot(row({ why: true, tone: 'warn', lead: draw('clock', 20), t: say('jobWaitingSignoff') }));
      case 'waitOther':
        return slot(row({ why: true, tone: 'warn', lead: draw('clock', 20), t: say('jobWaitingSignoff'),
                          sub: say('jcWaitOther') }));
      /* The day as well as the time (round 6, item 1: a signed-off card "opens as signed off with its dates"): the
       * old app's cards were closed and signed off days ago, and a bare "14:20" did not say which day. The close
       * falls back to completeAt, which the old app writes beside closedAt (app.js:9242, :9248). */
      case 'verified':
        return slot(row({ why: true, tone: 'ok', lead: draw('ok', 20), t: say('jcFinished'),
                          sub: say('jcFinishedSub', { closer: nameOf(v.users, c.closedBy),
                                                      at: whenWords(c.closedAt != null ? c.closedAt : c.completeAt),
                                                      verifier: nameOf(v.users, c.verifiedBy), vat: whenWords(c.verifiedAt) }) }));
      default: return '';
    }
  }

  function slot(inner) { return '<div class="jc-next">' + inner + '</div>'; }

  /* "Close this card", greyed while an inside card is short of its photos -- the one disabled button that is
   * right here, because the person holds the close and the card is a photo away (screens-work.md 3.14). It is
   * `aria-disabled`, not `disabled`, so a press still reaches it, and `data-why` is what tells that press apart
   * from the "Closing..." of a close in flight: a greyed Close used to say nothing at all (audit D1). */
  function closeBtn(c, v, cls) {
    var short = !isOut(c) && !gateReady(c, v.passes);
    return btn({ act: 'jobClose', cls: cls, mark: 'ok', label: say('jcClose'), off: short })
      .replace('data-act="jobClose"', 'data-act="jobClose"' + (short ? ' data-why="photos"' : ''));
  }

  /* What a greyed Close says when it is pressed: the photos still missing, each side counted. */
  function stillNeeded(c) {
    var b = photoN(c && c.beforePhotos), a = photoN(c && c.afterPhotos);
    return { before: Math.max(PHOTOS_NEEDED - b, 0), after: Math.max(PHOTOS_NEEDED - a, 0) };
  }

  /* The mechanic's tap. The largest control on the screen and the ONLY
   * --accent fill on it, so it is the only orange thing a thumb can land on:
   * dirty hands, possibly gloved, in a pit, on a cracked phone, in bad light.
   * `jc-big` carries min-height: calc(var(--tap) + var(--s2)). */
  function tapButton(act, label) {
    return slot('<button type="button" class="btn btn-primary jc-big" data-act="' + act + '">'
      + draw('ok', 20) + ' ' + esc(label) + '</button>');
  }

  /* What the mechanic sees after the tap, in the slot the button was in.
   * UNPRESSABLE, not focusable, not in the tab order — on a Core 2 Duo a person
   * taps twice and the second tap must land on something that does not write.
   * There is no undo and no correction control for a mechanic, so the copy says
   * who fixes a mis-tap instead of pretending one is not possible. */
  function stampedRow(field, card) {
    var at = card ? card[field] : null;
    var t = field === 'startAt' ? say('jobStartedAt', { time: hhmm(at) }) : say('jobDoneAt', { time: hhmm(at) });
    return row({ why: true, tone: 'ok', lead: draw('ok', 20), t: t, sub: say('jobTellSupervisor') });
  }

  /* Block 4. The close gate, directly under the one next step, so it is never a
   * surprise at the end: "once the part is off the bus you can never take it
   * again". Unpressable — it is a statement of the requirement, not a control.
   *
   * An INSIDE card draws it until the card is closed. An OUTSIDE card draws the four states of UI 3.2,
   * and also draws the one a closed card can be in, "Closed with no bill", because that is the state
   * that must not be silent. A role without `outsideJob` is told nothing about an outside card's gate. */
  function blockGate(v) {
    var c = v.card;
    if (isOut(c)) return v.mayOutside ? outsideGate(v) : '';
    if (isClosed(c)) return '';
    var b = photoN(c.beforePhotos), a = photoN(c.afterPhotos);
    if (gateReady(c)) {
      return row({ cls: 'jc-gate', lead: draw('ok', 20), t: say('jcGateReady'), sub: say('jcGateReadySub'), tone: 'ok' });
    }
    var sub = (b === 0 && a === 0)
      ? say('jcGateNone')
      : say('jcGateNeedSub', { before: b, after: Math.max(PHOTOS_NEEDED - a, 0) });
    return row({ cls: 'jc-gate', lead: draw('camera', 20), t: say('jcGateNeed'), sub: sub, tone: 'warn' });
  }

  function outsideGate(v) {
    var c = v.card, g = outside().gateState(c, v.passes);
    if (isClosed(c)) {
      return g.key === 'no-bill-reason'
        ? row({ cls: 'jc-gate', why: true, tone: 'bad', lead: '<span class="jb-bad">' + draw('warn', 20) + '</span>',
                t: say('jcClosedNoBill'), sub: g.reason })
        : '';
    }
    if (g.key === 'need-bill') {
      return row({ cls: 'jc-gate', tone: 'warn', lead: '<span class="jc-warn">' + draw('camera', 20) + '</span>',
                   t: say('jcGateBillNeed'), sub: say('jcGateBillNone') });
    }
    var sub = g.key === 'bill-card' ? say('jcGateBillOnCard')
      : g.key === 'bill-pass' ? say('jcGateBillOnPass', { no: g.passNo })
        : g.reason;
    return row({ cls: 'jc-gate', tone: 'ok', lead: '<span class="jc-ok">' + draw('ok', 20) + '</span>',
                 t: say('jcGateReady'), sub: sub });
  }

  // Block 5. Fault and priority.
  function blockFault(v) {
    var c = v.card;
    var p = c.priority === 'high' ? badge('bad', 'warn', say('jcPrioHigh'))
      : c.priority === 'low' ? badge('ok', 'ok', say('jcPrioLow'))
        : badge('warn', 'clock', say('jcPrioMedium'));
    // The card's notes, for everyone who sees the card, the mechanic included: written in the old app's edit sheet, and
    // drawn nowhere until round 9 (item 4).
    var notes = typeof c.notes === 'string' && c.notes.replace(/^\s+|\s+$/g, '') !== ''
      ? '<p class="jc-notes"><b>' + esc(say('jcNotes')) + '</b> ' + esc(c.notes) + '</p>' : '';
    return card_('', '<p class="jc-fault">' + esc(c.problem || '') + '</p><p class="jc-prio">' + p + '</p>' + notes);
  }

  /* Block 6. Crew and their tasks: one row per mechanic, the task under the name (round 3, item 2).
   *
   * CHANGE IS FOR WHOEVER MAKES CARDS (`addJob`: the owner and the supervisor), and absent for everybody else. The
   * one crew control the card had was the next step "Put somebody on this job", drawn only while nobody was on it,
   * and its sheet REPLACED the list with one person: a card made with one mechanic could never get a second, and
   * 64 of the 71 real cards carry the old app's list of several. Absent on a closed card, as in the old app, whose
   * crew editor sat in a sheet a closed card did not offer. */
  function blockCrew(v) {
    var c = crew(v.card);
    var head = esc(say('jcCrewHead'))
      + (v.mayCrew && !isClosed(v.card)
        ? ' <button type="button" class="btn btn-quiet jc-crew-chg" data-act="jobCrew">' + draw('edit', 14) + ' '
          + esc(say('jcChange')) + '</button>'
        : '');
    if (!c.length) return card_(head, emptyLine(say('jcNoCrew')), 'jc-crew');
    var out = '';
    for (var i = 0; i < c.length; i++) {
      out += row({ lead: draw('person', 20), t: nameOf(v.users, c[i].userId), sub: c[i].task || '' });
    }
    return card_(head, out, 'jc-crew');
  }

  /* Block 7. The four times and the gaps between them.
   *
   * THE GAP IS THE INFORMATION — a bus that waited eleven hours before anybody
   * touched it is the finding, and four bare timestamps hide it. There is no
   * element here that is four time inputs: a missing time is a ROW that opens
   * ONE sheet with ONE field, which is how "the card asks for one time, not
   * four" is enforced at the markup level rather than in a comment. */
  var TIMES = [
    { field: 'enterAt', has: 'jcTimeEnter', miss: 'jcMissEnter', name: 'jcNmEnter' },
    { field: 'startAt', has: 'jcTimeStart', miss: 'jcMissStart', name: 'jcNmStart' },
    { field: 'completeAt', has: 'jcTimeDone', miss: 'jcMissDone', name: 'jcNmDone' },
    { field: 'outAt', has: 'jcTimeOut', miss: 'jcMissOut', name: 'jcNmOut' }
  ];

  function gapFor(field, c) {
    if (field === 'startAt' && c.startAt != null) {
      if (c.enterAt == null) return { text: say('jcGapNoEnter'), warn: true };
      return { text: say('jcGapWait', { dur: durWords(c.startAt - c.enterAt) }), warn: c.startAt < c.enterAt };
    }
    if (field === 'completeAt' && c.completeAt != null) {
      if (c.startAt == null) return null;
      if (c.completeAt < c.startAt) return { text: say('jcGapNegative'), warn: true };
      return { text: say('jcGapWorked', { dur: durWords(c.completeAt - c.startAt) }), warn: false };
    }
    if (field === 'outAt' && c.outAt != null) {
      if (c.completeAt == null) return null;
      if (c.outAt < c.completeAt) return { text: say('jcGapNegative'), warn: true };
      return { text: say('jcGapStood', { dur: durWords(c.outAt - c.completeAt) }), warn: false };
    }
    return null;
  }

  /* The four times as a line of four dots (the canvas's job card): a step is green once its time is on the card, a
   * line joins two green ones. It says nothing the rows below do not, so it is hidden from a screen reader, which gets
   * the rows (with their gaps) and not the same four times twice. */
  var STEP_WORD = { enterAt: 'jcStepEnter', startAt: 'jcStepStart', completeAt: 'jcStepDone', outAt: 'jcStepOut' };
  function timeline(c) {
    var out = '', i;
    for (i = 0; i < TIMES.length; i++) {
      var f = TIMES[i].field, on = c[f] != null;
      var next = i + 1 < TIMES.length && c[TIMES[i + 1].field] != null;
      out += '<li class="jc-step' + (on ? ' jc-step-on' : '') + (on && next ? ' jc-step-link' : '') + '">'
        + '<span class="jc-dot"></span><span class="jc-sl">' + esc(say(STEP_WORD[f])) + '</span>'
        + '<span class="jc-st">' + (on ? esc(hhmm(c[f])) : '&mdash;') + '</span></li>';
    }
    return '<ol class="jc-steps" aria-hidden="true">' + out + '</ol>';
  }

  function blockTimes(v) {
    var c = v.card, out = timeline(c), i, missing = [];
    /* A CLOSED card says once, in words, which of its times were never recorded (round 6, item 1: "where a figure is
     * missing it says so once in words, not a '—' per row"). The old app never writes a start time, so a closed card
     * of its drew a dash and "Tap to add it" for each. An open card keeps a row per missing time: there each one is
     * a next step. */
    var closed = isClosed(c);
    for (i = 0; i < TIMES.length; i++) {
      var T = TIMES[i], val = c[T.field];
      var change = v.mayEditTimes
        ? '<span class="jc-chg">' + draw('edit', 14) + ' ' + esc(say('jcChange')) + '</span>' : '';
      if (val == null && closed) { missing.push(T); continue; }
      if (val == null) {
        // Not an empty field: a row, with one sheet behind it.
        out += row({ lead: draw('clock', 20), t: say(T.miss), sub: say('jcTapToAdd'), tone: 'warn',
                     trail: fig(null), act: v.mayEditTimes ? 'jobTime' : null,
                     extra: v.mayEditTimes ? ' data-field="' + T.field + '"' : '' });
        continue;
      }
      var gap = gapFor(T.field, c);
      out += row({ lead: draw('clock', 20), t: say(T.has, { time: hhmm(val) }),
                   sub: gap ? gap.text : '', cls: gap && gap.warn ? 'jc-gapwarn' : '',
                   trail: change, act: v.mayEditTimes ? 'jobTime' : null,
                   extra: v.mayEditTimes ? ' data-field="' + T.field + '"' : '' });
    }
    if (missing.length) {
      var names = [];
      for (i = 0; i < missing.length; i++) names.push(say(missing[i].name));
      // One line, and still the way to add the first of them for whoever may change the times.
      out += row({ lead: draw('clock', 20), t: say('jcMissClosed', { list: names.join(', ') }), tone: 'warn',
                   act: v.mayEditTimes ? 'jobTime' : null,
                   extra: v.mayEditTimes ? ' data-field="' + missing[0].field + '"' : '' });
    }
    return card_(esc(say('jcTimesHead')), out, 'jc-times');
  }

  /* Block 8. Odometer.
   *
   * Unknown, zero and stale are three different figures. 0 is a REAL value
   * here: inventory/03 section 3.2 says all 89 seeded buses carry 0 until
   * capture and section 3.1 says 0 means the odometer is broken. So an unknown
   * reading is figure(null) plus "Not read yet"; a real 0 is "0 km" plus
   * "Odometer is broken".
   *
   * The control is DISABLED and not absent on a verified card, which is the one
   * place that is the honest word: the server freezes it and the reason is the
   * card's state, not this person's role. Absent says "not for you"; disabled
   * with the card's badge beside it says "not any more". */
  /* "Odometer is broken" comes from THE BUS's mark (round 8, item 2), never from the card's reading being 0: the old
   * app writes 0 for a card made with no reading, so a 0 is no reading, and a bus whose odometer works read "0 km ·
   * Odometer is broken" (the audit, by hand). */
  function blockOdo(v) {
    var c = v.card, known = typeof c.odometer === 'number' && isFinite(c.odometer) && c.odometer > 0;
    var bus = byId(v.buses, c.busId), broken = !!(bus && bus.odoBroken === true);
    var trail = '<button type="button" class="btn btn-quiet" data-act="jobOdo"'
      + (c.status === 'verified' ? ' aria-disabled="true"' : '') + '>'
      + draw('edit', 14) + ' ' + esc(say('jcChange')) + '</button>';
    var body = known
      ? row({ lead: draw('count', 20), t: root.fmt.km(c.odometer),
              sub: broken ? say('jcOdoBroken') : say('jcOdoWhen'), trail: trail })
      // The dash itself, through figure(): an unknown reading and a real 0 must
      // never look alike, and formatting first is how the second becomes the first.
      : row({ lead: draw('count', 20), t: fig(null), rawT: true,
              sub: broken ? say('jcOdoBroken') : say('jcOdoNotRead'), trail: trail });
    return card_(esc(say('jcOdoHead')), body);
  }

  // Forward only, with the number named. Never blames the reader.
  function odoError(next, last) {
    if (last == null || next == null) return null;
    if (Number(next) >= Number(last)) return null;
    return say('jcOdoLower', { last: root.fmt.km(last) });
  }

  /* Block 9. Parts down, with the store's ledger behind each line.
   *
   * `partsUsed` is THE ONE FIELD THE SERVER MERGES (`_merge_parts_used`), so it
   * is the one block on this card that may legitimately change under a reader
   * while they are looking at it — which is why this heading, and only this
   * heading, carries its own age. */
  function blockParts(v) {
    var used = v.card.partsUsed || [];
    var head = esc(say('jcPartsHead', { age: ageWords(v.at) }));
    if (!used.length) return card_(head, emptyLine(say('jcNoParts')));
    var out = '', n = Math.min(used.length, YARD_CAP), i;
    for (i = 0; i < n; i++) {
      var p = used[i];
      out += row({ lead: draw('part', 20), t: partName(v.parts, p.partId) + ' x' + (p.qty == null ? '' : p.qty),
                   sub: lineSub(v.users, p),
                   trail: fig(p.cost, { format: root.fmt.rupees, stale: v.stale }),
                   act: 'jobLedger', extra: ' data-part="' + esc(p.partId) + '"' + (p.reused ? ' data-reused="1"' : '') });
    }
    if (used.length > n) out += row({ t: say('jcSeeAll', { shown: n, total: used.length }), act: 'jobAllParts' });
    return card_(head, out);
  }

  /* A part line's second line: "reused" for a reused or second-hand line (round 8, item 3; the old card's mark), then
   * who issued it where the line says. A reused line is its own, beside the new line of the same part. */
  function lineSub(users, p) {
    var bits = [];
    if (p && p.reused) bits.push(say('jcReused'));
    if (p && p.by) bits.push(say('jcIssuedBy', { who: nameOf(users, p.by), time: hhmm(p.at) }));
    return bits.join(' \u00b7 ');
  }

  // Block 10. Part requests, and the mechanic's third control.
  function blockRequests(v) {
    var reqs = v.card.partRequests || [], out = '', i;
    for (i = 0; i < reqs.length && i < YARD_CAP; i++) {
      var r = reqs[i], done = r.status === 'fulfilled';
      out += row({ lead: '<span class="' + (done ? 'jc-ok' : 'jc-warn') + '">' + draw('part', 20) + '</span>',
                   t: partName(v.parts, r.partId) + ' x' + (r.qty == null ? '' : r.qty),
                   sub: done ? say('jcIssuedBy', { who: nameOf(v.users, r.by), time: hhmm(r.at) })
                     : say('jcReqWaiting', { time: hhmm(r.at) }) });
    }
    if (!out) out = emptyLine(say('jcNoRequests'));
    // Not on a closed card: the old app offered the request on a live job only (app.js:9120).
    if (v.mayRequest && !isClosed(v.card)) {
      out += btn({ act: 'jobRequest', cls: 'jc-wide', mark: 'add', label: say('jobNeedPart') });
    }
    return card_(esc(say('jcRequestsHead')), out);
  }

  // Block 11. Old parts returned. Read-only for every role: a core return is a
  // store action.
  function blockCores(v) {
    var list = v.card.coreReturns || [], out = '', i;
    for (i = 0; i < list.length && i < YARD_CAP; i++) {
      var r = list[i];
      var lead = r.photo
        ? '<img class="jc-thumb" src="' + esc(r.photo) + '" alt="" referrerpolicy="no-referrer">'
        : draw('part', 20);
      out += row({ lead: lead, t: partName(v.parts, r.partId),
                   sub: say('jcCoreSub', { time: hhmm(r.at), who: nameOf(v.users, r.by) }),
                   act: r.photo ? 'jobCorePhoto' : null, extra: r.photo ? ' data-photo="' + esc(r.photo) + '"' : '' });
    }
    if (!out) out = emptyLine(say('jcNoCores'));
    return card_(esc(say('jcCoresHead')), out);
  }

  /* Block 12. Photos.
   *
   * EMPTY IS NOT emptyState(). It is the capture control plus the requirement
   * in words: the gate IS the content. After the close the capture cell is
   * absent — not disabled — and the grid says the photos are fixed. A mechanic
   * gets the tiles and no capture control: they can look at the before photos,
   * which is often what they need, and v2-ux.md section 3.2 gives them no photo
   * requirement, so a control they may not use is not drawn. */
  function blockPhotos(v) {
    var c = v.card;
    var closed = isClosed(c);
    var capture = v.mayCapture && !closed;
    var grid = function (list, headId, name) {
      var items = photoTiles(list, v.offline, c, PHOTO_FIELD[name]);
      return '<h3 class="jc-subhead">' + esc(say(headId, { n: items.length })) + '</h3>'
        + (typeof root.photoGrid === 'function'
          ? root.photoGrid(items, { capture: capture, label: say('jcTakePhoto'), name: name })
          : '');
    };
    /* THE THIRD GROUP, on an outside card only and only for a role that holds `outsideJob`: the vendor's
     * bill, capped at four. Empty is the capture control plus the requirement in words, never an
     * emptyState(): the gate IS the content. */
    var bill = '', out = v.mayOutside && isOut(c);
    if (out) {
      var tiles = photoTiles(c.billPhotos, v.offline, c, 'billPhotos');
      bill = '<h3 class="jc-subhead">' + esc(say('jcBillHead', { n: tiles.length })) + '</h3>'
        + (typeof root.photoGrid === 'function'
          ? root.photoGrid(tiles, { capture: capture, label: say('jcBillTake'), name: 'bill', max: BILL_MAX })
          : '');
    }
    var note = closed ? '<p class="jc-note">' + esc(say('jcPhotoFixed')) + '</p>'
      : (gateReady(c, v.passes) ? ''
        : out ? (v.mayCapture ? '<p class="jc-note">' + esc(say('jcBillNeed')) + '</p>' : '')
          : '<p class="jc-note">' + esc(say('jcPhotoNeed')) + '</p>');
    return card_(esc(say('jcPhotosHead')),
                 grid(c.beforePhotos, 'jcBefore', 'before') + grid(c.afterPhotos, 'jcAfter', 'after') + bill + note,
                 'jc-photos');
  }

  /* ONE TILE RULE FOR ALL THREE PHOTO LISTS (round 3, item 1). `beforePhotos`, `afterPhotos` and `billPhotos` are
   * lists of URL strings in every record the old app wrote (app.js:8999 `j[field] = [...(j[field] || []), src]`,
   * union by URL in the server's merge); photoGrid wants tiles. The before and after lists were handed to it AS
   * STRINGS, so every one of three months of real photos drew as a blank tile with no picture: a string has no
   * `.url`. A tile already in tile shape (an older v2 write, a check's fixture) is kept as it is.
   *
   * A data: URL is a photo that has not reached the server yet. While there is signal it is on its way -- the
   * sync engine uploads it before its next send -- and says "Sending", which is what screens-work.md 3.14 asks the
   * new tile to say; without signal it says "On this phone only", the 20 MB case (UI 3.3). */
  /* HOW MANY PHOTOS A LIST HOLDS: different photos, not entries (round 3, returned twice: the audit's point 1). The
   * server joins photo lists by value, and a list could hold one photo twice -- "Before (6)" and "Ready to close" for
   * two photos. An entry is a photo's address, or a tile holding one. */
  function photoKeyOf(p) { return p && typeof p === 'object' ? String(p.url || '') : String(p || ''); }
  function photoN(list) {
    var seen = [], i, k, S = root.Sync;
    for (i = 0; i < (list || []).length; i++) {
      k = photoKeyOf(list[i]);
      if (k === '' || seen.indexOf(k) >= 0) continue;
      // A photo the server will never take counts for nothing (small thing 3): nobody else will ever see it.
      if (S && typeof S.photoRefused === 'function' && S.photoRefused(k)) continue;
      seen.push(k);
    }
    return seen.length;
  }
  /* `card` and `field` say whose photos these are (the audit's point 5): bytes that are this phone's own, not on the
   * server yet, say "Sending" (or "On this phone only" with no signal); bytes that are the server's (the old app keeps a
   * photo taken with no signal as bytes) are a photo like any other. */
  function photoTiles(list, offline, card, field) {
    var out = [], seen = [], i, S = root.Sync;
    var own = function (u) {
      if (!card || !field || !S || typeof S.ownPhoto !== 'function') return true;   // nothing to tell them apart by: as before
      return S.ownPhoto('jobcards', card, field, u);
    };
    for (i = 0; i < (list || []).length; i++) {
      var p = list[i];
      var key = photoKeyOf(p);
      if (key === '' || seen.indexOf(key) >= 0) continue;          // each photo once (photoN)
      seen.push(key);
      if (p && typeof p === 'object') { out.push(p); continue; }
      var u = String(p || '');
      if (u === '') continue;
      var mine = /^data:/i.test(u) && own(u);
      out.push({ url: u, pending: mine && !offline, local: mine && !!offline });
    }
    return out;
  }

  function billRoom(c) { return photoN(c.billPhotos) < BILL_MAX; }

  /* photoCapture() is the one capture control; this only gives it the primary fill the next-step row
   * asks for. The input stays .sr-only inside the label, never display:none. */
  function billCapture(label, primary) {
    var h = typeof root.photoCapture === 'function' ? root.photoCapture(label, 'bill') : '';
    return primary ? h.replace('class="btn photo-add"', 'class="btn btn-primary photo-add"') : h;
  }

  /* Block 13. The outside block (UI 3.1). Absent without `outsideJob` — the pass was one of the six
   * recorded route bypasses (`inventory/02 section 6.1` rows 5 and 6), so its absence here is a fix.
   *
   * DRAWN WHEN THE BUS IS AWAY, OR A VENDOR IS NAMED, OR THE CARD HAS A PASS. It used to be drawn only
   * when a vendor was typed, which is wrong in the same direction the Away tab was: a bus away in Jaipur
   * with no vendor typed yet drew nothing at all. The place is `outsideCity` — this block read
   * `outsidePlace`, which no record has ever carried, so the town was blank even where v1 had saved one.
   * One place, in words; the map link and the coordinates are dropped (UX 5). */
  function blockOutside(v) {
    var c = v.card;
    if (!v.mayOutside) return '';
    var passes = outside().passesFor(c, v.passes);
    var vendor = String(c.externalVendor || '').replace(/^\s+|\s+$/g, '');
    if (!c.outside && vendor === '' && passes.length === 0) return '';

    var now = Date.now(), body = '';
    var city = String(c.outsideCity || '').replace(/^\s+|\s+$/g, '');
    var raw = outside().awayDays(c, now);
    var days = raw == null ? null : Math.floor(raw);
    var wasAway = !c.outside && city !== '' && c.enterAt != null && c.outAt != null;

    if (c.outside) {
      body += row({ lead: '<span class="jc-warn">' + draw('map', 20) + '</span>',
                    t: city ? say('jcAwayAt', { place: city }) : say('owWhere'), sub: say('jcAwayNobody') });
    }
    if (c.outside || wasAway) {
      var bad = raw != null && c.outside && raw >= outside().OVERDUE_DAYS;
      var cls = !c.outside ? 'jb-dim' : bad ? 'jb-bad' : 'jc-warn';
      body += row({ lead: '<span class="' + cls + '">' + draw('clock', 20) + '</span>',
                    t: days == null ? say('jcAwayNoTime') : say(c.outside ? 'jcAwayFor' : 'jcWasAwayFor', null, days),
                    sub: c.enterAt != null ? say('jcAwaySince', { date: whenWords(c.enterAt) }) : '',
                    trail: fig(days, { unit: 'd' }) });
    }
    if (vendor !== '' || c.outside) {
      body += row({ lead: '<span class="jb-dim">' + draw('person', 20) + '</span>',
                    t: vendor !== '' ? vendor : say('jcAwayNoVendor'), sub: say('owVendNote'),
                    trail: c.outside && !isClosed(c)
                      ? '<button type="button" class="btn btn-quiet" data-act="jobAway">' + draw('edit', 14) + ' '
                        + esc(say('jcChange')) + '</button>' : '' });
    }
    body += row({ lead: '<span class="jb-dim">' + draw('money', 20) + '</span>', t: say('jcOutsideCost'),
                  trail: fig(Number(c.externalCost) > 0 ? c.externalCost : null, { format: root.fmt.rupees }) });

    if (v.passesFailed && typeof root.errorState === 'function') {
      body += root.errorState('');
    } else {
      // Round 8, item 9: past the newest three, the rest are one press away, in place -- every pass opens again.
      var every = allPassesOf === String(c.id), shown = every ? passes : passes.slice(0, PASS_SHOWN), i;
      for (i = 0; i < shown.length; i++) body += passRow(shown[i], now);
      if (passes.length > PASS_SHOWN && !every) {
        body += '<p class="jc-out-cap">' + esc(say('jcPassCap', { shown: PASS_SHOWN, total: passes.length })) + '</p>'
          + row({ act: 'jobAllPasses', t: say('jcPassAll', { total: passes.length }) });
      }
    }
    if (isClosed(c)) body += '<p class="jc-note">' + esc(say('jcPhotoFixed')) + '</p>';
    var head = (c.outside ? draw('map', 16) + ' ' : '') + esc(say(c.outside ? 'jcAwayHead' : 'jcOutsideHead'));
    return card_(head, body, 'jc-out');
  }

  /* Block 13b. What the job cost (round 8, item 11): the old card's lines -- "Parts", "Labour (3.5 hr)", "Outside
   * work" when there is any, and "Repair cost" under a rule -- without its downtime and "Total impact", which rest on
   * a guessed daily revenue. Every figure is Cost.forCard's; nothing is added up here. A part it could not count
   * (no labour rate set, a part issue with no price, the ledger not read on this device) makes the total "Not
   * complete" with the module's own reasons, the lines the bus's page and Today say. */
  function blockCost(v) {
    var r = v.cost;
    if (!r || !r.parts) return '';
    var money = { format: root.fmt.rupees, stale: v.stale };
    var by = {}, i;
    for (i = 0; i < r.parts.length; i++) by[r.parts[i].id] = r.parts[i];
    var val = function (id) { return by[id] ? by[id].value : null; };
    var body = row({ t: say('jcCostParts'), trail: fig(val('parts'), money), cls: 'jc-cost-r', extra: ' data-cost="parts"' });
    body += row({ t: r.hours == null ? say('jcCostLabourBare')
                  : r.hours === 0 ? say('jcCostLabourNone') : say('jcCostLabour', { h: hoursShown(r.hours) }),
                  trail: fig(val('labour'), money), cls: 'jc-cost-r', extra: ' data-cost="labour"' });
    if (val('outside') !== 0) {
      body += row({ t: say('jcCostOutside'), trail: fig(val('outside'), money), cls: 'jc-cost-r', extra: ' data-cost="outside"' });
    }
    body += row({ t: say('jcCostTotal'), trail: fig(r.total, money), cls: 'jc-cost-r jc-cost-total', extra: ' data-cost="total"' });
    if (!r.complete) {
      body += '<p class="jc-note" data-cost="left">' + badge('warn', 'clock', say('costNotComplete')) + '</p>';
      var why = root.Cost && typeof root.Cost.leftWords === 'function' ? root.Cost.leftWords(r.left, root.w) : [];
      for (i = 0; i < why.length; i++) body += '<p class="jc-note" data-cost="why">' + esc(why[i]) + '</p>';
    }
    return card_(esc(say('jcCostHead')), body, 'jc-cost');
  }

  // The card's hours as written, to two places at most ("3.5", "2.25"): not rounded to the close's half-hour steps,
  // so a v1 card's 2.25 hours is not shown as 2.5 beside the money worked out from 2.25.
  function hoursShown(h) { return String(Math.round(Number(h) * 100) / 100); }

  /* A pass row is a button.v2row and opens the slip. It is the only pressable row in the block, and a
   * RETURNED pass is still pressable: reading the paper is not an action. */
  function passRow(p, now) {
    var back = p.status === 'returned';
    var n = outside().daysOut(p, now);
    var sub = back
      ? say(p.serialMismatch ? 'jcPassBackBad' : 'jcPassBack', { date: whenWords(p.returnedAt) })
      : say('jcPassOut', { unit: p.unitName || '', serial: p.unitSerial || '' }, n == null ? 0 : Math.floor(n));
    var mark = back ? badge('ok', 'ok', pw('ojBack')) : badge('warn', 'clock', pw('ojAtVendor'));
    return row({ act: 'jobPass', extra: ' data-pass="' + esc(p.id) + '"',
                 lead: '<span class="jb-dim">' + draw('doc', 20) + '</span>',
                 t: say('jcPassRow', { no: p.no || '' }), sub: sub, trail: mark });
  }

  // "6 Nov, 09:40": digits and a month word from the table, so the Hindi reader gets the owner's word.
  function whenWords(ms) {
    if (ms == null) return '';
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '';
    var mon = String(say('jcMonths')).split(/\s+/)[d.getMonth()] || '';
    return d.getDate() + ' ' + mon + ', ' + hhmm(ms);
  }

  /* Block 14. The card's own actions. Every control ABSENT when not held. Since
   * round 7 "Sign off" is here only, not also in slot 3 (one action, one place);
   * slot 3 says "Waiting for sign-off" in words. For the closer, block 14 has no
   * verify entry at all: no row, no greyed button, nothing. */
  function blockActions(v) {
    var c = v.card, out = '';
    /* ONE ACTION, ONE PLACE (round 7, round7-desk-layout-ui.md section 4). "Close this card" and "Sign off" were
     * drawn twice: in the next-step slot at the top and again here. This one stays, at every width: it is the card's
     * one list of actions (away or back, send a unit out, close, sign off, move, delete), the same place on every
     * card; and round 5's real-browser checks, which must pass unchanged, close a card here. The slot says the step
     * in words. At a desk this list is below the fold of a 768 px screen: one scroll. */
    /* Away or back first (it is the state of the bus), then the pass, both above "Close this card" and
     * none of them on a closed or verified card: that record is finished. Each is ABSENT when not held. */
    if (v.mayOutside && !isClosed(c)) {
      out += c.outside
        ? btn({ act: 'jobBack', cls: 'jc-wide', mark: 'ok', label: say('jcBackInYard') })
        : btn({ act: 'jobAway', cls: 'jc-wide', mark: 'map', label: say('jcAwayAction') });
    }
    if (v.mayPass && !isClosed(c)) {
      out += btn({ act: 'jobSendOut', cls: 'jc-wide', mark: 'doc', label: say('jcSendUnitOut') });
    }
    if (v.mayClose && !isClosed(c)) {
      out += closeBtn(c, v, 'jc-wide');
    }
    if (v.mayVerify) out += btn({ act: 'jobVerify', cls: 'btn-primary jc-wide', mark: 'ok', label: say('jcSignOff') });
    // The old app's edit, for the owner and the supervisor, on a card not signed off (round 9, item 4).
    if (v.mayCrew && c.status !== 'verified') out += btn({ act: 'jobEdit', cls: 'jc-wide', mark: 'edit', label: say('jcEditCard') });
    // Not signed off: the owner and the supervisor; signed off: the owner alone (mayMove, round 8).
    if (v.mayMove) out += btn({ act: 'jobMove', cls: 'jc-wide', mark: 'bus', label: say('jcMoveBus') });
    if (v.mayDelete) out += btn({ act: 'jobDelete', cls: 'btn-danger jc-wide', mark: 'bad', label: say('jcDeleteCard') });
    return out ? '<div class="jc-actions">' + out + '</div>' : '';
  }

  /* ====================================================================== *
   * model + render
   * ====================================================================== */

  function model(m) {
    register();
    var me = (m && m.user) || null;
    var id = m && m.params ? m.params.id : null;
    var list = rows(m, 'jobcards');
    var loading = !(m && m.cache) || m.cache.jobcards === undefined;
    var c = byId(list, id);

    /* THE GUARD RUNS BEFORE ANY FIELD OF THE CARD IS READ. Not after the
     * markup, not beside it: a card this person may not open never becomes a
     * view model at all. */
    if (!loading && c && !guard(c, me)) return { ok: false, reason: 'guard', loading: false };
    if (loading) return { ok: false, reason: 'loading', loading: true };
    if (!c) return { ok: false, reason: 'missing', loading: false };

    var role = String(me.role);
    var isMech = role === 'mechanic';
    var passes = rows(m, 'gatepasses');
    var unread = root.Cache && typeof root.Cache.unread === 'function' ? root.Cache.unread() : [];
    return {
      ok: true, card: c, me: me, role: role, isMech: isMech,
      users: rows(m, 'users'), buses: rows(m, 'buses'), parts: rows(m, 'parts'),
      density: (m && m.density) || 'yard',
      offline: !!(m && m.offline), stale: !!(m && m.stale),
      at: lastSyncAt(),
      passes: passes, passesFailed: unread.indexOf('gatepasses') >= 0,
      step: nextStep(c, me, passes),
      // Every one of these is "absent, not disabled" at the markup level, and
      // each is the ONE place its block's absence is stated.
      mayEditTimes: !isMech && role !== 'store',
      mayOdo: !isMech && role !== 'store',
      mayCapture: !isMech && role !== 'store',
      // The close gate is the close's explanation, so it goes where the close
      // can go. A mechanic cannot close and is not asked to read the gate.
      mayGate: !isMech,
      mayCores: !isMech,
      mayRequest: isMech || can(role, 'requestPart'),
      // Who is on the job is set by whoever makes cards: jobs.js's new-card sheet has the same gate (round 3).
      mayCrew: can(role, 'addJob'),
      mayOutside: can(role, 'outsideJob'),
      mayPass: can(role, 'outsideJob') && can(role, 'gatePass'),
      mayClose: mayClose(role),
      mayVerify: mayVerify(c, me),
      mayMove: mayMove(role, c),
      mayDelete: can(role, 'deleteJob'),
      // What the job cost (round 8, item 11): not for a mechanic, who is shown no labour hours (screens-work.md
      // section 3.2). The owner, the supervisor and the store are the other logins that open a card (caps.js). The
      // flag is the ONE statement of that absence (render's rule above): the figure is worked out for every card.
      mayCost: !isMech,
      cost: costOf(c, m)
    };
  }

  /* One card's cost from the one cost module (Cost.forCard): its parts healed from the ledger, its hours at the
   * garage's labour rate (the `meta` row, Cost.garageOf), its outside cost. A ledger not read on this device leaves
   * the parts unknown, and says so, as on the bus's page. */
  function costOf(c, m) {
    var C = root.Cost;
    if (!C || typeof C.forCard !== 'function') return null;
    var cache = (m && m.cache) || {};
    return C.forCard(c, { ledger: cache.ledger,
                          garage: typeof C.garageOf === 'function' ? C.garageOf(cache) : null });
  }

  function refusal(v) {
    if (v.loading) {
      return '<div class="jc">' + (typeof root.skeleton === 'function' ? root.skeleton(6) : '') + '</div>';
    }
    /* A card a mechanic may not open and a card that is not on this phone get
     * the SAME answer, deliberately. v2-ux.md section 4.3 and screens-work.md
     * section 2.4 both forbid a "you cannot see this" screen: a control or a
     * screen a person may not use is absent, and absent means indistinguishable
     * from not there. Telling a mechanic "this card exists and is somebody
     * else's" is a fact about the board they were narrowed out of. */
    var back = '<button type="button" class="btn btn-quiet" data-nav="jobs">'
      + draw('back', 16) + ' ' + esc(say('jcBackToJobs')) + '</button>';
    var body = typeof root.errorState === 'function' ? root.errorState(say('jcNotOnPhone')) : '';
    return '<div class="jc">' + body + back + '</div>';
  }

  function render(m) {
    var v = model(m);
    if (!v.ok) return refusal(v);

    /* ONE layout, and every block that is not everybody's is gated by its OWN
     * flag — deny by default, per block. A second shape for the mechanic would
     * be the same rule written twice: the flag would say "no odometer" and the
     * layout would say it again, and a mutation that broke one of them would
     * leave the other standing and the check green. So there is one statement
     * per absence, and it is the flag.
     *
     * A mechanic therefore sees blocks 1, 2, 3, 5, 6, 7, 9, 10 and 12 and
     * nothing else: no close gate, no odometer, no old-part returns, no vendor,
     * no actions at all. Everything else on their card is read-only
     * (v2-ux.md section 3.2). */
    var top = blockId(v) + blockFresh(v) + blockRefused(v) + blockNext(v) + (v.mayGate ? blockGate(v) : '');
    var left = blockFault(v) + blockCrew(v) + blockTimes(v) + (v.mayOdo ? blockOdo(v) : '');
    var right = blockParts(v) + blockRequests(v) + (v.mayCores ? blockCores(v) : '')
      + blockPhotos(v) + blockOutside(v) + (v.mayCost ? blockCost(v) : '');
    var actions = blockActions(v);

    // One string, one insert. Two columns at desk is CSS's; the markup is one
    // shape, so a supervisor opening the desk screen on a 360px phone keeps one
    // column and the bottom bar. Round 7: no column wrappers -- the blocks flow
    // down two balanced columns at desk (work.css), because two fixed ones ended
    // 414 px apart on an away card at 1366, one column blank beside the other.
    return '<div class="jc" data-role="' + esc(v.role) + '">' + top
      + '<div class="jc-cols">' + left + right + '</div>' + actions + '</div>';
  }

  /* ====================================================================== *
   * THE WRITES. Each one reads the stored card, sets only the fields it owns,
   * and puts the rest back untouched. Never a whole-card form.
   * ====================================================================== */

  async function stored(id) {
    var d = db();
    if (!d) return null;
    try { return await d.get('jobcards', id); } catch (e) { return null; }
  }

  /* The mechanic's two taps. ONE field, nothing else.
   *
   * Returns null when the field is already set — the handler's first line, so
   * the second tap of a double tap writes nothing even before the button has
   * been replaced. `status` is NOT touched: `done` is a close, a close needs
   * owner or supervisor and the photo gate, and a mechanic's push that set
   * `status` would be refused by the server. `assignees` is not touched either
   * (the server carries the stored crew over whatever the push says). */
  async function stamp(field, id) {
    if (field !== 'startAt' && field !== 'completeAt') return null;
    var c = await stored(id);
    if (!c) return null;
    if (c[field] != null) return null;
    if (isClosed(c)) return null;                          // a closed card's times are not written (round 6, item 1)
    c[field] = Date.now();
    c.updatedAt = Date.now();
    try { await db().put('jobcards', c); } catch (e) { return null; }
    return c;
  }

  /* Sign-off. Refused here when the reader closed the card, so the client never
   * offers the write the server answers "you closed this job — someone else
   * must verify it" to. Three fields and nothing else. */
  async function verify(id, me) {
    var c = await stored(id);
    if (!c || !mayVerify(c, me)) return null;
    c.status = 'verified';
    c.verifiedBy = me.id;
    c.verifiedAt = Date.now();
    c.updatedAt = Date.now();
    try { await db().put('jobcards', c); } catch (e) { return null; }
    return c;
  }

  async function storedPasses() {
    var d = db();
    if (!d || typeof d.all !== 'function') return [];
    try { return await d.all('gatepasses') || []; } catch (e) { return []; }
  }

  /* The close. Refused here when the gate is short or the role does not hold
   * it: 36e7eee is the live defect where the close button opened for a
   * mechanic, the phone wrote `done` and the server then refused. `closedBy` is
   * server truth and is deliberately NOT sent.
   *
   * `opts.reason` is the one way past an unmet OUTSIDE gate: a reason somebody typed, written to
   * `closeNoBillReason` in the SAME put as the close (one save, one write), so the card can never be
   * closed without its reason or carry a reason it is not closed on. It does nothing for an inside card,
   * whose gate is photos, and nothing for a gate that is already met. */
  async function close(id, me, opts) {
    var c = await stored(id);
    if (!c || !me || !mayClose(me.role)) return null;
    if (c.status === 'done' || c.status === 'verified') return null;
    if (!gateReady(c, await storedPasses())) {
      var reason = opts && typeof opts.reason === 'string' ? opts.reason.replace(/^\s+|\s+$/g, '') : '';
      if (!isOut(c) || reason === '') return null;
      c.closeNoBillReason = reason.slice(0, REASON_MAX);
    }
    // The labour hours the close sheet asked for (round 6, item 3), in the same put as the close.
    var hrs = opts && typeof opts.labourHours === 'number' ? opts.labourHours : NaN;
    if (isFinite(hrs) && hrs >= HOURS_MIN) c.labourHours = hrs;
    c.status = 'done';
    c.closedAt = Date.now();
    c.updatedAt = Date.now();
    c._closedHere = String(me.id);               // closed on this device, until the server's closedBy comes back (mayVerify)
    try { await db().put('jobcards', c); } catch (e) { return null; }
    return c;
  }

  /* One field from one sheet, with the stale-save guard.
   *
   * NO DIALOG ABOUT A CONFLICT and no timestamp as a tie-break: if the stored
   * card's `updatedAt` moved between the sheet opening and its save, the person
   * is asked once, in words, whether their version replaces the other one.
   * "Look first" closes without writing. This is a client-only guard on an
   * unreliable clock and screens-work.md section 9.4 item 3 says so. */
  async function saveField(id, field, value, openedAt, was) {
    var patch = {};
    patch[field] = value;
    return saveFields(id, patch, openedAt, was);
  }

  /* WHAT THE SHEET OPENED ON, for the fields it writes (round 3, item 7). Each sheet carries this as `data-was`.
   * The crew is compared as `crew()` reads it, so a card the old app wrote with only `assignedTo` compares the
   * same before and after. */
  function fieldNow(c, k) { return k === 'assignees' ? crew(c) : (c ? c[k] : null); }
  function wasOf(card, fields) {
    var o = {}, i;
    for (i = 0; i < fields.length; i++) {
      var v = fieldNow(card, fields[i]);
      o[fields[i]] = v === undefined ? null : v;
    }
    return o;
  }
  function wasAttr(card, fields) { return ' data-was="' + esc(JSON.stringify(wasOf(card || {}, fields))) + '"'; }
  function same(a, b) {
    return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
  }
  /* Did a field THIS SHEET WRITES change on the stored card since the sheet opened? Without a record of what it
   * opened on (`was` absent) the answer is "it may have", and the person is asked, as before. */
  function changedUnder(c, patch, was) {
    if (!was || typeof was !== 'object') return true;
    var k;
    for (k in patch) {
      if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
      if (!Object.prototype.hasOwnProperty.call(was, k)) return true;
      if (!same(fieldNow(c, k), was[k])) return true;
    }
    return false;
  }

  /* The same guard for a sheet that owns SEVERAL fields (the away sheet owns three). Only the keys of
   * `patch` are set; the rest of the card goes back as it was read.
   *
   * THE STAMP ALONE IS NOT "SOMEBODY CHANGED THIS CARD" (round 3, item 7; audit D5). Measured on the commit round
   * 3 started from (evidence/round3 x0a): a card this PC made, its enter-time sheet opened 0.3 s later, and within
   * 2 s the server had re-stamped the card -- its guard takes the empty `verifiedBy`/`verifiedAt` off a new card,
   * and a payload the guard changed gets a later `updatedAt` (sync_server.py, push) -- and the pull brought that
   * copy back. Saving then asked "Somebody changed this card while you were typing", and nobody had. The save
   * writes only its own fields onto the card as it is NOW, so the only change it can undo is a change to one of
   * those fields: that, and nothing else, is what is asked about. A changed stamp with the sheet's own fields as
   * they were is the server's bookkeeping, or another person's change to another field, which the save keeps. */
  async function saveFields(id, patch, openedAt, was) {
    var c = await stored(id);
    if (!c) return null;
    if (openedAt != null && c.updatedAt != null && c.updatedAt !== openedAt && changedUnder(c, patch, was)) {
      var v = V();
      var ok = v && typeof v.confirmDialog === 'function'
        ? await v.confirmDialog(say('jcChangedBody'), { title: say('jcChangedTitle'),
                                                        yes: say('jcSaveMine'), no: say('jcLookFirst') })
        : false;
      if (!ok) return null;
      c = await stored(id);
      if (!c) return null;
    }
    var k;
    for (k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) c[k] = patch[k];
    c.updatedAt = Date.now();
    try { await db().put('jobcards', c); } catch (e) { return null; }
    return c;
  }

  /* ====================================================================== *
   * the sheets. Each is a markup string, so each is node-testable.
   * ====================================================================== */

  var TIME_TITLE = { enterAt: 'jcSheetEnter', startAt: 'jcSheetStart',
                     completeAt: 'jcSheetDone', outAt: 'jcSheetOut' };

  /* ONE field. type="time" is inside Chrome 109 and gives the office PC a
   * keyboard entry and the phone a wheel, which is the right split without a
   * line of script. The day is read-only text from the card, not a second
   * field: four empty time fields presented as a form is forbidden, and so is
   * two. */
  // The same one-time sheet; on an away card the enter time is "Reached the workshop", v1's own word.
  function timeWord(field, card) {
    return field === 'enterAt' && card && card.outside === true ? say('owReached') : say(TIME_TITLE[field]);
  }

  /* The day a time typed on the sheet goes on -- the one place both the sheet and the save read it. A card with
   * no job date and no enter time yet takes today, which is where the save has always put it; the sheet used to
   * draw "Day" with nothing after it for exactly that card (round 2's small list). */
  function sheetDay(card) {
    return card && card.jobDate ? card.jobDate : dayOf(card && card.enterAt ? card.enterAt : Date.now());
  }

  function timeSheet(field, card) {
    var day = sheetDay(card);
    return '<form class="jc-sheet" data-sheet="time" data-field="' + esc(field) + '"'
      + ' data-card="' + esc(card ? card.id : '') + '"'
      + ' data-opened="' + esc(card && card.updatedAt != null ? card.updatedAt : '') + '"' + wasAttr(card, [field]) + '>'
      + '<p class="jc-note">' + esc(say('jcSheetDay')) + ' ' + esc(day) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(timeWord(field, card)) + '</span>'
      + '<input class="field" type="time" enterkeyhint="done" data-field="' + esc(field) + '"></label>'
      + btn({ act: 'jobTimeSave', cls: 'btn-primary jc-wide', label: say('jcSave') })
      + '</form>';
  }

  function dayOf(ms) {
    var d = new Date(Number(ms));
    if (isNaN(d.getTime())) return '';
    var mo = d.getMonth() + 1, da = d.getDate();
    return d.getFullYear() + '-' + (mo < 10 ? '0' : '') + mo + '-' + (da < 10 ? '0' : '') + da;
  }

  /* The odometer. NEVER pre-filled, with 0 or with the last reading: a default
   * on an odometer is a wrong reading nobody typed, and 0 is a real value here.
   * type="text" with inputmode, never type="number" — a number input changes
   * its value when the mouse wheel rolls over it. */
  function odoSheet(card, last, lastAt) {
    return '<form class="jc-sheet" data-sheet="odo" data-card="' + esc(card ? card.id : '') + '"'
      + ' data-last="' + esc(last == null ? '' : last) + '" data-last-at="' + esc(lastAt == null ? '' : lastAt) + '"'
      + ' data-opened="' + esc(card && card.updatedAt != null ? card.updatedAt : '') + '"' + wasAttr(card, ['odometer']) + '>'
      + '<label class="num"><span class="num-l">' + esc(say('jcOdoLabel')) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"'
      + ' enterkeyhint="done" data-kind="whole" data-field="odometer">'
      + '<span class="num-h">' + esc(last == null ? '' : root.fmt.km(last)) + '</span></label>'
      + btn({ act: 'jobOdoSave', cls: 'btn-primary jc-wide', label: say('jcSave') })
      + '</form>';
  }

  /* "I need a part" is the mechanic's third control and it is NOT one of the
   * two taps: it needs two values, and DECISIONS.md section 6 grants the
   * mechanic two ONE-TAP writes. It writes `partRequests` only. */
  /* THE PART, THROUGH THE ONE PICKER (round 3, item 3; audit D3). This was a <select> of all 2,401 parts in no
   * order whose first option was a disabled prompt -- so the browser showed the FIRST PART as chosen -- and a Save
   * drawn disabled that nothing ever enabled. Now: the picker (ui/picker.js), opening with nothing chosen; the
   * quantity, blank; Save `aria-disabled` until both are there, with the reason in words beside it
   * (screens-work.md 3.14), and typing the quantity changes only the button and that line. A div, not a form. */
  var PART_PICK = 'jcPart';

  function partItems(parts) {
    var out = [], list = parts || [], i;
    for (i = 0; i < list.length; i++) {
      var p = list[i];
      if (!p || p._deleted) continue;
      out.push({ id: String(p.id), label: String(p.name == null ? p.id : p.name), find: p.partNo ? String(p.partNo) : '',
                 sub: [p.partNo ? String(p.partNo) : '', p.qty != null && p.qty !== '' ? String(p.qty) + (p.unit ? ' ' + p.unit : '') : '']
                   .filter(function (x) { return x !== ''; }).join(' · ') });
    }
    return out;
  }

  function requestSheet(card, parts) {
    var P = root.Picker;
    if (P && typeof P.source === 'function') P.source(PART_PICK, function () { return partItems(parts); });
    var pick = P && typeof P.html === 'function'
      ? P.html({ name: PART_PICK, label: say('jcPartSearch') })
      : '';
    return '<div class="jc-sheet" data-sheet="request" data-card="' + esc(card ? card.id : '') + '">'
      + pick
      + '<label class="num"><span class="num-l">' + esc(say('jcQty')) + '</span>'
      + '<input class="field num-in" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off"'
      + ' enterkeyhint="done" data-kind="whole" data-field="qty"></label>'
      + '<p class="jc-note" data-req-why>' + esc(say('jcReqNeed')) + '</p>'
      + btn({ act: 'jobRequestSave', cls: 'btn-primary jc-wide', label: say('jcSave'), off: true })
      + '</div>';
  }

  // The part chosen on the request sheet, and how many: what Save needs, read off the sheet as it stands.
  function requestNow() {
    var node = sheetNode('request');
    if (!node || !node.querySelector) return null;
    var pk = node.querySelector('[data-picker="' + PART_PICK + '"]');
    var q = node.querySelector('[data-field="qty"]');
    var qty = q ? Number(String(q.value || '').replace(/^\s+|\s+$/g, '')) : NaN;
    var partId = pk && root.Picker ? root.Picker.value(pk) : '';
    return { node: node, card: node.getAttribute('data-card'), partId: partId,
             qty: qty, ok: !!partId && isFinite(qty) && qty > 0 && Math.floor(qty) === qty };
  }

  /* The button and its reason, in place. Nothing else on the sheet is drawn again, so the box being typed in
   * keeps its cursor. */
  function requestReady() {
    var r = requestNow();
    if (!r) return;
    var b = r.node.querySelector('[data-act="jobRequestSave"]'), why = r.node.querySelector('[data-req-why]');
    if (b && b.getAttribute('data-busy') !== 'true') {
      if (r.ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
    }
    if (why) { if (r.ok) why.setAttribute('hidden', ''); else why.removeAttribute('hidden'); }
  }

  /* WHO IS ON THE JOB: one row per mechanic, who and doing what (round 3, item 2; round3-daily-work-ui.md 2.2).
   *
   * The old app's crew editor (app.js:5888-5960), in the record shape it writes and 64 of the 71 real cards carry:
   * `assignees: [{userId, task}]` and `assignedTo` = the first. Both are written together, so a v1 device reading
   * either one sees the same answer, and `crew()` above reads them back preferring `assignees`.
   *
   * WHO CAN BE PICKED: every mechanic, and anybody already on the card even if they are no longer a mechanic --
   * the old app's own rule, or opening the sheet would quietly drop them from it. Nobody is pre-chosen: a card with
   * nobody on it opens on one row reading "Choose a mechanic", and "Add mechanic" adds a row reading the same (the
   * old app filled in the first free mechanic; a person picked for you is how the wrong one ends up on a job).
   *
   * A div and not a form: the task box is a text field, and Enter in a form's text field submits it, and the page
   * that comes back is not this card. */
  var TRADES = ['jcTradeElectrical', 'jcTradeEngine', 'jcTradeBrakes', 'jcTradeSuspension', 'jcTradeGearbox',
                'jcTradeTyres', 'jcTradeAc', 'jcTradeBody', 'jcTradePaint', 'jcTradeGeneral'];

  function crewPeople(card, users) {
    var out = [], seen = {}, list = users || [], i;
    var on = crew(card);
    for (i = 0; i < list.length; i++) {
      var u = list[i];
      if (!u || u._deleted || u.role !== 'mechanic' || seen[u.id]) continue;
      seen[u.id] = true;
      out.push({ id: String(u.id), name: u.name || u.id });
    }
    for (i = 0; i < on.length; i++) {
      if (seen[on[i].userId]) continue;
      seen[on[i].userId] = true;
      out.push({ id: on[i].userId, name: nameOf(list, on[i].userId) || on[i].userId });
    }
    return out;
  }

  function crewRowHtml(people, a) {
    var who = a && a.userId ? String(a.userId) : '';
    // The prompt is the first option and is NOT disabled, so with nobody chosen the browser shows it: a disabled
    // first option makes the browser show the second, which is the pre-chosen part of audit D3.
    var opts = '<option value="">' + esc(say('jcCrewChoose')) + '</option>', i;
    for (i = 0; i < people.length; i++) {
      opts += '<option value="' + esc(people[i].id) + '"' + (people[i].id === who ? ' selected' : '') + '>'
        + esc(people[i].name) + '</option>';
    }
    return '<div class="jc-crewrow" data-crewrow>'
      + '<label class="num"><span class="num-l">' + esc(say('jcCrewWho')) + '</span>'
      + '<select class="select" data-crew-who>' + opts + '</select></label>'
      + '<label class="num"><span class="num-l">' + esc(say('jcCrewTask')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="done" list="jc-trades" maxlength="60"'
      + ' data-crew-task placeholder="' + esc(say('jcCrewTaskPh')) + '" value="' + esc(a && a.task ? a.task : '') + '"></label>'
      + '<button type="button" class="btn btn-quiet jc-crew-rm" data-act="jobCrewRemove">' + esc(say('jcCrewRemove')) + '</button>'
      + '</div>';
  }

  function crewSheet(card, users) {
    var people = crewPeople(card, users), on = crew(card), rows = '', i;
    for (i = 0; i < on.length; i++) rows += crewRowHtml(people, on[i]);
    if (!on.length) rows = crewRowHtml(people, null);
    var trades = '<datalist id="jc-trades">', t;
    for (t = 0; t < TRADES.length; t++) trades += '<option value="' + esc(say(TRADES[t])) + '">';
    trades += '</datalist>';
    return '<div class="jc-sheet" data-sheet="crew" data-card="' + esc(card ? card.id : '') + '"'
      + ' data-opened="' + esc(card && card.updatedAt != null ? card.updatedAt : '') + '"'
      + wasAttr(card, ['assignees', 'assignedTo']) + '>'
      + '<div class="jc-crewrows" data-crewrows>' + rows + '</div>' + trades
      + btn({ act: 'jobCrewAdd', cls: 'jc-crew-add', mark: 'add', label: say('jcCrewAdd') })
      + btn({ act: 'jobCrewSave', cls: 'btn-primary jc-wide', label: say('jcSave') })
      + '</div>';
  }

  /* What the crew sheet holds right now: [{userId, task}], rows with nobody chosen left out (the old app's
   * `.filter((x) => x.userId)`). */
  function crewOf(node) {
    var out = [], rows = node && node.querySelectorAll ? node.querySelectorAll('[data-crewrow]') : [], i;
    for (i = 0; i < rows.length; i++) {
      var who = rows[i].querySelector('[data-crew-who]'), task = rows[i].querySelector('[data-crew-task]');
      var id = who ? String(who.value || '') : '';
      if (!id) continue;
      out.push({ userId: id, task: String(task && task.value ? task.value : '').replace(/^\s+|\s+$/g, '') });
    }
    return out;
  }

  /* The old app's two refusals (readCrewField, app.js:5953): nobody at all, and one person twice. A bus away at a
   * workshop in another town may have nobody of ours on it, as the old app's outside switch allowed. */
  function crewProblem(list, card) {
    if (!list.length && !(card && card.outside === true)) return 'jcCrewNeedOne';
    var seen = {}, i;
    for (i = 0; i < list.length; i++) {
      if (seen[list[i].userId]) return 'jcCrewTwice';
      seen[list[i].userId] = true;
    }
    return null;
  }

  /* Moving a verified card to another bus. The server only lets the owner do
   * it, and only on a verified card, so both halves are already in the
   * controls above; this is the picker and the confirmation naming both buses. */
  /* THE OTHER BUS IS THE TYPE-TO-SEARCH PICKER (round 5, order item 2): it was a drop-down of about 99 buses whose
   * first bus was chosen already (the disabled prompt had no `selected`). It opens with nothing chosen. */
  var MOVE_PICK = 'jcMoveTo';
  /* Round 8, item 1: the old app's sheet (sheetChangeJobBus): what moves with the card, the gate pass that does not,
   * the bus, and on a signed-off card why. `passReg` is the bus of this card's pass still out, when there is one. */
  var MOVE_WHY_MAX = 200;
  function moveSheet(card, buses, passReg) {
    var P = root.Picker, items = [], i, signed = !!(card && card.status === 'verified');
    for (i = 0; i < (buses || []).length; i++) {
      if (!buses[i] || buses[i]._deleted || buses[i].id === (card && card.busId)) continue;
      items.push({ id: String(buses[i].id), label: String(buses[i].regNo || buses[i].id), find: String(buses[i].id) });
    }
    if (P && typeof P.source === 'function') P.source(MOVE_PICK, items);
    return '<form class="jc-sheet" data-sheet="move" data-card="' + esc(card ? card.id : '') + '">'
      + '<p class="jc-note">' + esc(say(signed ? 'jcMoveWarnSigned' : 'jcMoveWarn')) + '</p>'
      + (passReg ? '<p class="jc-note jc-move-pass">' + esc(say('jcMovePass', { reg: passReg })) + '</p>' : '')
      + '<div class="num"><span class="num-l">' + esc(say('jcMoveBus')) + '</span>'
      + (P && typeof P.html === 'function' ? P.html({ name: MOVE_PICK, label: say('jcFindBus') }) : '') + '</div>'
      + (signed ? '<label class="field"><span class="num-l">' + esc(say('jcMoveWhy')) + '</span>'
          + '<input class="field" type="text" data-field="reason" maxlength="' + MOVE_WHY_MAX + '" autocomplete="off" placeholder="'
          + esc(say('jcMoveWhyPh')) + '"></label>' : '')
      + btn({ act: 'jobMoveSave', cls: 'btn-primary jc-wide', label: say('jcSave') })
      + '</form>';
  }

  // The bus of this card's newest gate pass that is still out (not back), as the pass names it; '' when none.
  function passOutReg(c) {
    var list = outside().passesFor(c, cached('gatepasses')), i;
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].status !== 'returned') return String(list[i].regNo || regOf(cached('buses'), list[i].busId) || '');
    }
    return '';
  }

  /* ---------------------------------------------------------------------- *
   * THE THREE SHEETS THIS SCREEN OWNS for outside repair (UI 4.1, 4.2, 4.6). The other three — a new gate
   * pass, the slip, and received back — are ui/passes.js's and are only OPENED from here.
   *
   * None is a whole-card form. Each reads the stored card at open, writes the fields it names and puts
   * the rest back as it found it. Each is a div.oj-sheet and not a <form>: a form holding a single text
   * input submits on Enter, and the page that comes back is not this card.
   * ---------------------------------------------------------------------- */

  function errLine(field) {
    return '<span class="oj-err" data-err="' + field + '" role="alert" hidden></span>';
  }

  function listOf(id, values) {
    var out = '<datalist id="' + id + '">', i;
    for (i = 0; i < values.length; i++) out += '<option value="' + esc(values[i]) + '">';
    return out + '</datalist>';
  }

  /* "The bus is away": two fields. Where is required, vendor is not. The suggestions are a native
   * <datalist> — markup, works offline, inside Chrome 109 — and offer without constraining. ctx is
   * {reg, places, vendors}; they come from the cache and are named by the caller. */
  function awaySheet(card, ctx) {
    ctx = ctx || {};
    var c = card || {};
    return '<div class="oj-sheet" data-sheet="away" data-card="' + esc(c.id || '') + '"'
      + ' data-opened="' + esc(c.updatedAt != null ? c.updatedAt : '') + '"'
      + wasAttr(c, ['outside', 'outsideCity', 'externalVendor']) + '>'
      + '<p class="oj-stat">' + draw('bus', 20) + ' ' + esc((ctx.reg || '') + (c.problem ? ' \u2014 ' + c.problem : '')) + '</p>'
      + '<p class="oj-why">' + esc(say('owHint')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('owCity')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="next" list="jc-places"'
      + ' data-field="where" placeholder="' + esc(say('owCityPh')) + '" aria-invalid="false"'
      + ' value="' + esc(c.outside ? (c.outsideCity || '') : '') + '">' + errLine('where') + '</label>'
      + '<label class="num"><span class="num-l">' + esc(say('jcAwayWho')) + '</span>'
      + '<input class="field" type="text" autocomplete="off" enterkeyhint="done" list="jc-vendors"'
      + ' data-field="vendor" placeholder="' + esc(pw('ojVendorPh')) + '" aria-invalid="false"'
      + ' value="' + esc(c.outside ? (c.externalVendor || '') : '') + '"></label>'
      + listOf('jc-places', ctx.places || []) + listOf('jc-vendors', ctx.vendors || [])
      + btn({ act: 'jobAwaySave', cls: 'btn-primary jc-wide', label: say('jcAwaySave') })
      + '</div>';
  }

  /* "Back in our yard" is ONE question and no fields, so it is V2.confirmDialog and this returns the
   * words for it. "Not yet" is the safe answer and gets focus first from the dialog itself. When the
   * reached-the-workshop time was never recorded the days cannot be counted, and the text says so instead
   * of saying 0. */
  function backConfirm(card) {
    var c = card || {};
    var vendor = String(c.externalVendor || '').replace(/^\s+|\s+$/g, '') || String(c.outsideCity || '');
    var raw = outside() ? outside().awayDays(c, Date.now()) : null;
    var text = raw == null ? say('jcBackAskNoTime', { vendor: vendor })
      : say('jcBackAsk', { vendor: vendor }, Math.floor(raw));
    return { text: text, opts: { title: say('jcBackTitle'), yes: say('jcBackYes'), no: say('jcBackNo') } };
  }

  /* The ordinary close confirmation, on an outside card whose gate is unmet: one row, and in it the
   * visible control to the reason sheet. No long press, no hidden gesture. */
  function closeAskSheet(card) {
    var c = card || {};
    return '<div class="oj-sheet" data-sheet="closeask" data-card="' + esc(c.id || '') + '">'
      + row({ lead: '<span class="jc-warn">' + draw('warn', 20) + '</span>', t: say('jcNoBillWarnRow'),
              sub: say('jcNoBillWarnSub'),
              trail: '<button type="button" class="btn btn-quiet" data-act="jobNoBill">' + esc(say('jcNoBillTitle')) + '</button>' })
      + '</div>';
  }

  /* CLOSING A CARD ASKS FOR THE LABOUR HOURS (round 6, item 3; docs/v2/plan/round6-close-labour-hours.md), as the old
   * app's sheetCloseJob does (app.js:9191-9224): a stepper in half hours that starts at the card's own hours, or 2, and
   * never goes below half an hour (hrsStep, app.js:9225-9230); the close writes them in the same save as the close
   * (confirmCloseJob, app.js:9231-9256). The figure is also in a text box the sheet's "something entered" print reads
   * (ui/overlay.js sheetPrint skips a hidden one): left as it opened, the sheet closes without a question; changed by a
   * press, it asks, as any sheet with something entered does (round 5). */
  var HOURS_START = 2, HOURS_STEP = 0.5, HOURS_MIN = 0.5;
  function hoursOf(c) { var h = Number(c && c.labourHours); return isFinite(h) && h > 0 ? h : HOURS_START; }
  function fmtHours(n) { return String(Math.round(n * 2) / 2); }
  function hoursWords(n) { return say('jcHoursValue', { n: fmtHours(n) }); }
  /* HOURS ONLY GO UP (round 9, item 4). The server keeps the larger of the stored and the sent hours (_MERGE_NONNULL_MAX),
   * so a lower figure would be accepted and then come back up at the next pull, unsaid: the minus stops at the hours
   * the card holds, and says why. A card with none stops at half an hour, as round 6's close sheet always did. */
  function hoursFloor(c) { var h = Number(c && c.labourHours); return isFinite(h) && h > HOURS_MIN ? h : HOURS_MIN; }
  function stepper(c, n) {
    var floor = hoursFloor(c), held = Number(c && c.labourHours);
    return '<p class="num-l" id="jc-hours-l">' + esc(say('jcHoursTitle')) + '</p>'
      + '<div class="jc-stepper" role="group" aria-labelledby="jc-hours-l" data-floor="' + esc(String(floor)) + '">'
      + '<button type="button" class="btn btn-quiet jc-step" data-act="jobHoursLess" aria-label="' + esc(say('jcHoursLess')) + '"'
      + (n <= floor ? ' aria-disabled="true"' : '') + '>&minus;</button>'
      + '<output class="jc-hours" aria-live="polite">' + esc(hoursWords(n)) + '</output>'
      + '<button type="button" class="btn btn-quiet jc-step" data-act="jobHoursMore" aria-label="' + esc(say('jcHoursMore')) + '">+</button>'
      + '</div>'
      + '<input class="sr-only" type="text" tabindex="-1" aria-hidden="true" data-field="labourHours" value="' + esc(fmtHours(n)) + '">'
      + (isFinite(held) && held > 0 ? '<p class="oj-why" data-hours-floor>' + esc(say('jcHoursFloor', { h: fmtHours(held) })) + '</p>' : '');
  }
  function hoursSheet(card) {
    var c = card || {}, n = hoursOf(c);
    return '<div class="jc-sheet" data-sheet="closehours" data-card="' + esc(c.id || '') + '">'
      + stepper(c, n)
      + '<p class="oj-why">' + esc(say('jcHoursHint')) + '</p>'
      + btn({ act: 'jobCloseHours', cls: 'btn-primary jc-wide', mark: 'ok', label: say('jcClose') })
      + '</div>';
  }
  // A press on the stepper: the figure, its words and the minus button change in place, so the cursor stays on the
  // button pressed.
  function stepHours(d) {
    var node = sheetNode('closehours') || sheetNode('editcard');
    var box = node && node.querySelector ? node.querySelector('[data-field="labourHours"]') : null;
    if (!box) return;
    var group = node.querySelector('.jc-stepper');
    var floor = Number(group && group.getAttribute('data-floor'));
    if (!isFinite(floor) || floor < HOURS_MIN) floor = HOURS_MIN;
    var n = Number(box.value);
    if (!isFinite(n) || n <= 0) n = HOURS_START;
    n = Math.max(floor, Math.round((n + d) * 2) / 2);
    box.value = fmtHours(n);
    var out = node.querySelector('.jc-hours');
    if (out) out.textContent = hoursWords(n);
    var less = node.querySelector('[data-act="jobHoursLess"]');
    if (less) { if (n <= floor) less.setAttribute('aria-disabled', 'true'); else less.removeAttribute('aria-disabled'); }
  }
  async function closeWithHours(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var node = sheetNode('closehours');
    var box = node && node.querySelector ? node.querySelector('[data-field="labourHours"]') : null;
    var n = box ? Number(box.value) : NaN, id = node ? node.getAttribute('data-card') : null, me = who();
    if (!id || !me || !(isFinite(n) && n >= HOURS_MIN)) return;
    var label = el.textContent;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcClosing');
    var c = await close(id, me, { labourHours: n });
    if (!c) { el.removeAttribute('aria-disabled'); if ('textContent' in el) el.textContent = label; return; }
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcClosedDone'), 'ok', 'jc-close:' + id);
    refresh();
  }

  /* EDIT THE CARD (round 9, item 4; the old app's sheetEditJob and saveEditJob): the problem, how urgent, the notes and
   * the hours, for the owner and the supervisor, on a card not signed off. The bus and the crew keep their own
   * controls. An empty problem is refused at the field, as this card's other sheets refuse (the button is not greyed). */
  var PRIOS = ['high', 'medium', 'low'];
  var PRIO_WORD = { high: 'jcPrioHigh', medium: 'jcPrioMedium', low: 'jcPrioLow' };
  function editSheet(card) {
    var c = card || {}, held = Number(c.labourHours);
    var n = isFinite(held) && held > 0 ? held : HOURS_START, opts = '', i;
    for (i = 0; i < PRIOS.length; i++) {
      opts += '<option value="' + PRIOS[i] + '"' + ((c.priority || 'medium') === PRIOS[i] ? ' selected' : '') + '>'
        + esc(say(PRIO_WORD[PRIOS[i]])) + '</option>';
    }
    return '<div class="jc-sheet" data-sheet="editcard" data-card="' + esc(c.id || '') + '" data-opened="' + esc(String(c.updatedAt == null ? '' : c.updatedAt)) + '">'
      + '<label class="num"><span class="num-l">' + esc(say('jcEditProblem')) + '</span>'
      + '<textarea class="field" rows="3" data-field="problem" aria-invalid="false">' + esc(c.problem || '') + '</textarea>'
      + errLine('problem') + '</label>'
      + '<label class="num"><span class="num-l">' + esc(say('jcEditUrgent')) + '</span>'
      + '<select class="select" data-field="priority">' + opts + '</select></label>'
      + '<label class="num"><span class="num-l">' + esc(say('jcEditNotes')) + '</span>'
      + '<textarea class="field" rows="2" data-field="notes" placeholder="' + esc(say('jcEditNotesPh')) + '">' + esc(typeof c.notes === 'string' ? c.notes : '') + '</textarea></label>'
      + stepper(c, n)
      + btn({ act: 'jobEditSave', cls: 'btn-primary jc-wide', mark: 'ok', label: say('jcSave') })
      + '</div>';
  }
  function openEdit() {
    var c = currentCard(), me = who();
    if (!c || !me || !can(me.role, 'addJob') || c.status === 'verified') return;
    editWas = { problem: c.problem || '', priority: c.priority || 'medium', notes: typeof c.notes === 'string' ? c.notes : '',
                labourHours: c.labourHours == null ? null : c.labourHours };
    sheet(say('jcEditCard'), editSheet(c));
  }
  var editWas = null;
  // What the sheet changes: only the keys whose value differs from the card's as the sheet opened (pure).
  function editPatch(was, vals, floor) {
    var patch = {}, problem = String(vals.problem == null ? '' : vals.problem).replace(/^\s+|\s+$/g, '');
    if (problem !== was.problem) patch.problem = problem;
    if (PRIOS.indexOf(vals.priority) >= 0 && vals.priority !== was.priority) patch.priority = vals.priority;
    var notes = String(vals.notes == null ? '' : vals.notes);
    if (notes.replace(/^\s+|\s+$/g, '') !== String(was.notes).replace(/^\s+|\s+$/g, '')) patch.notes = notes;
    var h = Number(vals.labourHours);
    if (isFinite(h) && h >= floor && h !== Number(was.labourHours)) patch.labourHours = h;
    return patch;
  }
  async function saveEdit(el) {
    if (el.getAttribute('data-busy') === 'true') return;
    var node = sheetNode('editcard'), me = who();
    if (!node || !me || !can(me.role, 'addJob') || !editWas) return;
    var get = function (f) { var x = node.querySelector('[data-field="' + f + '"]'); return x ? x.value : ''; };
    var vals = { problem: get('problem'), priority: get('priority'), notes: get('notes'), labourHours: get('labourHours') };
    if (String(vals.problem).replace(/^\s+|\s+$/g, '') === '') { flag(node, 'problem', say('jcNeedProblem')); return; }
    flag(node, 'problem', '');
    var group = node.querySelector('.jc-stepper'), floor = Number(group && group.getAttribute('data-floor'));
    var patch = editPatch(editWas, vals, isFinite(floor) ? floor : HOURS_MIN);
    var id = node.getAttribute('data-card'), opened = Number(node.getAttribute('data-opened'));
    if (!Object.keys(patch).length) { if (V() && V().closeSheet) V().closeSheet(); return; }
    var label = el.textContent;
    busy(el, say('jcSaving'));
    var c = await saveFields(id, patch, isFinite(opened) ? opened : null, editWas);
    if (!c) { unbusy(el, label); return; }
    editWas = null;
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcEditSaved'), 'ok', 'jc-edit:' + id);
    refresh();
  }

  /* "Close without the bill". The reason is required; an empty one fails the FIELD, in words and with
   * aria-invalid, and the button stays pressable. */
  function noBillSheet(card) {
    var c = card || {};
    return '<div class="oj-sheet" data-sheet="nobill" data-card="' + esc(c.id || '') + '">'
      + '<p class="oj-stat">' + draw('warn', 20) + ' ' + esc(say('jcNoBillState')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('jcNoBillAsk')) + '</span>'
      + '<textarea class="field" rows="3" maxlength="' + REASON_MAX + '" data-field="reason"'
      + ' placeholder="' + esc(say('jcNoBillPh')) + '" aria-invalid="false"></textarea>' + errLine('reason') + '</label>'
      + '<p class="oj-why">' + esc(say('jcNoBillKept')) + '</p>'
      + btn({ act: 'jobNoBillSave', cls: 'btn-primary jc-wide', label: say('jcNoBillSave') })
      + '</div>';
  }

  /* The ledger behind one part line. The ledger is the source the app uses to
   * heal `partsUsed`, so it is the truth and the card's line is the summary —
   * and the sheet says that in one line rather than leaving the reader to
   * wonder which number is real. */
  function ledgerSheet(line, card, ledger, parts) {
    var out = '', i;
    for (i = 0; i < (ledger || []).length; i++) {
      var L = ledger[i];
      if (!L || L.jobId !== (card && card.id) || L.partId !== line.partId) continue;
      if (line.reused != null && !!L.reused !== !!line.reused) continue;   // the reused line's rows, or the new one's
      /* The row's money is its quantity at its price (a ledger row carries `unitCost`, not `cost`: this was always the
       * dash), and who issued it by name (round 8, item 3). */
      var money = typeof L.unitCost === 'number' && typeof L.qty === 'number' ? L.unitCost * L.qty : null;
      out += row({ lead: draw('part', 20), t: partName(parts, L.partId) + ' x' + (L.qty == null ? '' : L.qty),
                   sub: (L.reused ? say('jcReused') + ' \u00b7 ' : '')
                     + say('jcIssuedBy', { who: nameOf(cached('users'), L.by) || L.by || '', time: hhmm(L.at) }),
                   trail: fig(money, { format: root.fmt.rupees }) });
    }
    return '<div class="jc-sheet">' + (out || emptyLine(say('jcNoParts')))
      + '<p class="jc-note">' + esc(say('jcLedgerNote')) + '</p></div>';
  }

  /* ====================================================================== *
   * ONE delegated listener (section 3.14).
   * ====================================================================== */

  var handler = null;

  /* THE STORES THIS SCREEN READS. `jobcards`, `buses`, `parts` and `users` are
   * in `PullApply.FIRST_STORES`; `ledger` (the part-issue trail behind a part
   * row) and `gatepasses` (the slip an outside job left on) are in no other
   * load list in v2 and reached this device only if the storekeeper's Store or
   * a supervisor's Attention had been opened first.
   *
   * The read happens on every mount even when nothing is missing, for the
   * reason `jobs.js`'s list gives: a rule that holds for all thirteen screens
   * is checkable, and `Cache.load` skips a store that cannot have changed. */
  // `meta` since round 8 (item 11): the garage's row holds the labour rate the card's cost is worked out at.
  var STORES = ['jobcards', 'buses', 'parts', 'users', 'ledger', 'gatepasses', 'vendors', 'components', 'meta'];

  var loading = false;

  function load() {
    var c = root.Cache;
    if (loading || !c || typeof c.load !== 'function') return null;
    loading = true;
    return c.load(STORES).then(function () { loading = false; if (c.landed) c.landed(reread); else reread(); },
                               function () { loading = false; });
  }

  /* Only while this is still the screen on the page, AND with the card the
   * person is actually looking at: `redraw()` below reads `here()` for the id,
   * so a read that settled after they walked away must not remount this. */
  function reread() {
    var cur = root.Router && root.Router.current ? root.Router.current() : null;
    if ((!cur || cur.id !== ID) && here() == null) return;
    redraw();
  }

  function mount() {
    // The read is the first statement, above the listener guard. `duty.js`'s
    // mount says why the position and not the guard is the point.
    load();
    if (handler) return handler;                 // one listener, however many mounts
    handler = onClick;
    if (root.document && typeof root.document.addEventListener === 'function') {
      root.document.addEventListener('click', handler);
      root.document.addEventListener('change', onChange);
      root.document.addEventListener('input', onInput);
      root.document.addEventListener('picker-change', onPick);
    }
    return handler;
  }

  /* The other half of `mount()`, and INTEGRATION-NOTES 17's step 2. `Shell.mount`
   * calls it when it mounts a different screen, so what `mount()` added comes
   * off exactly when this screen stops being the one on the page.
   *
   * It removes the SAME function reference `mount()` registered — every handler
   * here is a named module-level function for that reason: `removeEventListener`
   * matches on identity, and a fresh closure per mount would remove nothing
   * while looking exactly like this. `handler` goes back to null with it, or the
   * screen would never re-arm. */
  function unmount() {
    if (handler && root.document && typeof root.document.removeEventListener === 'function') {
      root.document.removeEventListener('click', handler);
      root.document.removeEventListener('change', onChange);
      root.document.removeEventListener('input', onInput);
      root.document.removeEventListener('picker-change', onPick);
    }
    handler = null;
    return true;
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;

    /* A TAKE PHOTO PRESSED IS HELD, with the card it was pressed for (round 3, returned a third time: the audit's ph4
     * "lost"). If the card is drawn again while the camera is open (its own redraw after the photo before), the photo
     * that comes back still goes on that card, once (v2/ui/photos.js holdCapture). */
    if (isCapture(t)) holdPhoto(t);

    /* THE EARLY RETURN, before [data-act] is read. A count field inside a
     * pressable row threw the storekeeper off the screen mid-count; this screen
     * holds the odometer, a request quantity and a label-wrapped file input. */
    if (t.closest('input, select, textarea, label, .num')) return;

    var el = t.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'jobStart') return tap(el, 'startAt');
    if (act === 'jobDone') return tap(el, 'completeAt');
    if (act === 'jobVerify') return signOff(el);
    if (act === 'jobClose') return closeCard(el);
    if (act === 'jobHoursLess') return stepHours(-HOURS_STEP);
    if (act === 'jobHoursMore') return stepHours(HOURS_STEP);
    if (act === 'jobCloseHours') return closeWithHours(el);
    if (act === 'jobEdit') return openEdit();
    if (act === 'jobEditSave') return saveEdit(el);
    if (act === 'jobDelete') return askDelete(el);
    if (act === 'jobDeleteGo') return doDelete(el);
    if (act === 'jobTime') return openTime(el);
    if (act === 'jobOdo') return openOdo(el);
    if (act === 'jobRequest') return openRequest();
    if (act === 'jobIssue') return handOverToStore(el);
    if (act === 'jobCrew') return openCrew();
    if (act === 'jobMove') return openMove();
    if (act === 'jobLedger') return openLedger(el);
    if (act === 'jobAllParts') return openAllParts();
    if (act === 'jobCorePhoto') return openCorePhoto(el);
    if (act === 'jobToPhotos') return toPhotos();
    if (act === 'jobPass') return openSlip(el);
    if (act === 'jobAllPasses') { var cc = currentCard(); allPassesOf = cc ? String(cc.id) : null; return refresh(); }
    if (act === 'ojReceiveOpen') return openReturn(el);
    if (act === 'jobAway') return openAway(el);
    if (act === 'jobBack') return askBack(el);
    if (act === 'jobSendOut') return openSendOut();
    if (act === 'jobNoBill') return openNoBill();
    if (act === 'jobAwaySave') return saveAway(el);
    if (act === 'jobNoBillSave') return saveNoBill(el);
    if (act === 'jobTimeSave') return saveTime(el);
    if (act === 'jobOdoSave') return saveOdo(el);
    if (act === 'jobRequestSave') return saveRequest(el);
    if (act === 'jobCrewSave') return saveCrew(el);
    if (act === 'jobCrewAdd') return addCrewRow();
    if (act === 'jobCrewRemove') return removeCrewRow(el);
    if (act === 'jobMoveSave') return saveMove(el);
  }

  /* Typing on the request sheet: the quantity changes the Save button and its reason, in place, and nothing else.
   * The picker's own box is the picker's (ui/picker.js) and is never touched here. */
  function onInput(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[data-sheet="request"]') && t.getAttribute('data-field') === 'qty') requestReady();
  }

  // The part was chosen (or Change was pressed): the button follows, and the quantity box gets the cursor.
  function onPick(ev) {
    var d = ev && ev.detail;
    if (!d || d.name !== PART_PICK) return;
    requestReady();
    var node = sheetNode('request');
    var q = d.id && node && node.querySelector ? node.querySelector('[data-field="qty"]') : null;
    if (q && typeof q.focus === 'function') q.focus();
  }

  function cached(name) { return (root.S && root.S.cache && root.S.cache[name]) || []; }
  function currentCard() { return byId(cached('jobcards'), here()); }

  function sheet(title, html) {
    var v = V();
    if (v && typeof v.openSheet === 'function') v.openSheet(title, html);
  }

  function openTime(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var c = currentCard();
    var f = el.getAttribute('data-field');
    if (c && f) sheet(timeWord(f, c), timeSheet(f, c));
  }

  // Disabled on a verified card: the server freezes it and the reason is the
  // card's state, not this person's role.
  function openOdo(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var c = currentCard();
    if (c) sheet(say('jcOdoHead'), odoSheet(c, lastOdo(c), lastOdoAt(c)));
  }

  /* The forward-only floor: the newest odometer reading this phone holds for
   * this bus, which is the bus's own and not this card's. */
  function lastOdo(c) {
    var b = byId(cached('buses'), c.busId);
    var best = b && b.odometer != null ? Number(b.odometer) : null;
    var cards = cached('jobcards'), i;
    for (i = 0; i < cards.length; i++) {
      var j = cards[i];
      if (!j || j.busId !== c.busId || j.id === c.id || j.odometer == null) continue;
      if (best == null || Number(j.odometer) > best) best = Number(j.odometer);
    }
    return best;
  }
  /* The day of that reading, for round 9's "far above" question (item 8): the bus's own `odometerAt`, or the card that
   * carried it (its `enterAt`, else `createdAt`). null when nothing says. */
  function lastOdoAt(c) {
    var b = byId(cached('buses'), c.busId), best = lastOdo(c);
    if (best == null) return null;
    if (b && b.odometer != null && Number(b.odometer) === best && b.odometerAt != null) return b.odometerAt;
    var cards = cached('jobcards'), i;
    for (i = 0; i < cards.length; i++) {
      var j = cards[i];
      if (j && j.busId === c.busId && j.id !== c.id && j.odometer != null && Number(j.odometer) === best) {
        return j.enterAt != null ? j.enterAt : (j.createdAt != null ? j.createdAt : null);
      }
    }
    return null;
  }

  function openRequest() {
    var c = currentCard();
    if (c) sheet(say('jobNeedPart'), requestSheet(c, cached('parts')));
  }

  function openCrew() {
    var c = currentCard();
    if (c) sheet(say('jcCrewHead'), crewSheet(c, cached('users')));
  }

  function openMove() {
    var c = currentCard();
    if (c) sheet(say('jcMoveTitle'), moveSheet(c, cached('buses'), passOutReg(c)));
  }

  // Store (#6) owns the write; this carries the card so the store's own sheet
  // opens against it instead of asking which job.
  function handOverToStore(el) {
    if (root.Router && root.Router.go) root.Router.go('store', { jobId: el.getAttribute('data-card') });
  }

  function openAllParts() {
    var c = currentCard();
    if (!c) return;
    var used = c.partsUsed || [], out = '', i;
    for (i = 0; i < used.length; i++) {
      out += row({ lead: draw('part', 20),
                   t: partName(cached('parts'), used[i].partId) + ' x' + (used[i].qty == null ? '' : used[i].qty),
                   sub: lineSub(cached('users'), used[i]),
                   trail: fig(used[i].cost, { format: root.fmt.rupees }) });
    }
    sheet(say('jcPartsHead', { age: ageWords(lastSyncAt()) }), '<div class="jc-sheet">' + out + '</div>');
  }

  function openCorePhoto(el) {
    var src = el.getAttribute('data-photo');
    if (src && root.V2 && typeof root.V2.openPhoto === 'function') root.V2.openPhoto(src, '');
  }

  /* The photos block is on the page already; this is a scroll, not a route. The
   * gate line said what was missing, so the person is not being told something
   * new — they are being taken to it. */
  function toPhotos() {
    var d = root.document;
    var el = d && d.querySelector ? d.querySelector('.jc-photos') : null;
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
  }

  /* "Add mechanic" and "Remove" change the sheet's rows IN PLACE -- one row inserted or taken out -- so a task
   * being typed in another row keeps its text and its cursor. A sheet rebuilt on every press is the D4 defect. */
  function addCrewRow() {
    var node = sheetNode('crew'), c = currentCard();
    var box = node && node.querySelector ? node.querySelector('[data-crewrows]') : null;
    if (!box || !c) return;
    var people = crewPeople(c, cached('users'));
    var taken = crewOf(node), free = 0, i;
    for (i = 0; i < people.length; i++) {
      var used = false, j;
      for (j = 0; j < taken.length; j++) if (taken[j].userId === people[i].id) used = true;
      if (!used) free++;
    }
    var rows = box.querySelectorAll('[data-crewrow]').length;
    if (!free || rows >= people.length) { toast(say('jcCrewEveryone'), 'warn'); return; }
    box.insertAdjacentHTML('beforeend', crewRowHtml(people, null));
    var last = box.lastElementChild ? box.lastElementChild.querySelector('[data-crew-who]') : null;
    if (last && typeof last.focus === 'function') last.focus();
  }

  function removeCrewRow(el) {
    var r = el && typeof el.closest === 'function' ? el.closest('[data-crewrow]') : null;
    if (r && r.parentNode) r.parentNode.removeChild(r);
  }

  /* Writes `assignees` and `assignedTo` together and nothing else, through the same guard as every other sheet:
   * the person is asked only when the crew itself changed under them (`data-was`). */
  async function saveCrew(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var node = sheetNode('crew'), v = vals('crew');
    if (!node || !v || !v._card) return;
    var list = crewOf(node), c0 = await stored(v._card);
    if (!c0) return;
    var why = crewProblem(list, c0);
    if (why) {
      toast(say(why), 'bad');
      var first = node.querySelector('[data-crew-who]');
      if (first && typeof first.focus === 'function') first.focus();
      return;
    }
    busy(el, say('jcSaving'));
    var out = await saveFields(v._card, { assignees: list, assignedTo: list.length ? list[0].userId : null },
                               v._opened === '' ? null : Number(v._opened), v._was);
    unbusy(el, say('jcSave'));
    if (!out) return;
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcSaved'), 'ok');
    refresh();
  }

  /* Behind a confirmation naming BOTH buses, because the cost of a repair moves
   * with the card and the person has to see which two records change. */
  /* THE MOVE ITSELF (round 8, item 1): one write of the card, read again first -- `busMoves` gains {from, to, by, at,
   * reason} and `busId` becomes the new bus. Refused (null) when this login may not move it now or the bus is the same.
   * The reason is kept on a signed-off card only, the one whose sheet asks it (the old app's "Why (optional)"). */
  async function moveWrite(id, to, me, reason) {
    var c = await stored(id);
    if (!c || !me || !mayMove(me.role, c) || !to || String(to) === String(c.busId)) return null;
    var why = c.status === 'verified' ? String(reason == null ? '' : reason).replace(/\s+/g, ' ').trim().slice(0, MOVE_WHY_MAX) : '';
    c.busMoves = (c.busMoves || []).concat([{ from: c.busId, to: String(to), by: me.id, at: Date.now(), reason: why }]);
    c.busId = String(to);
    c.updatedAt = Date.now();
    await db().put('jobcards', c);
    return c;
  }

  async function saveMove(el) {
    var v = vals('move');
    var P = root.Picker, d = root.document;
    var pk = d && d.querySelector ? d.querySelector('[data-sheet="move"] [data-picker="' + MOVE_PICK + '"]') : null;
    if (v) v.busId = P && pk ? P.value(pk) : '';
    if (!v || !v._card || !v.busId) return;
    var c = await stored(v._card), me = who();
    if (!c || !me || !mayMove(me.role, c) || String(v.busId) === String(c.busId)) return;
    var from = regOf(cached('buses'), c.busId), to = regOf(cached('buses'), v.busId);
    var ov = V();
    var ok = ov && typeof ov.confirmDialog === 'function'
      ? await ov.confirmDialog(from + ' \u2192 ' + to, { title: say('jcMoveTitle'), yes: say('jcSave') })
      : false;
    if (!ok) return;
    try { if (!(await moveWrite(v._card, v.busId, me, v.reason))) return; } catch (e) { return; }
    if (ov && ov.closeSheet) ov.closeSheet();
    toast(say('jcMoved', { reg: to }), 'ok');
    refresh();
  }

  function openLedger(el) {
    var c = currentCard(), pid = el.getAttribute('data-part');
    if (!c || !pid) return;
    var reused = el.getAttribute('data-reused') === '1';
    sheet(partName(cached('parts'), pid),
          ledgerSheet({ partId: pid, reused: reused }, c, cached('ledger'), cached('parts')));
  }

  /* ---------------------------------------------------------------------- *
   * OUTSIDE REPAIR: opening the sheets, and the writes behind the three that are this screen's.
   * ---------------------------------------------------------------------- */

  function distinct(list) {
    var seen = {}, out = [], i;
    for (i = 0; i < list.length; i++) {
      var v = String(list[i] == null ? '' : list[i]).replace(/^\s+|\s+$/g, '');
      if (v === '' || seen[v]) continue;
      seen[v] = true;
      out.push(v);
    }
    return out.sort();
  }

  // The places this garage has used before, and the vendors it knows: the datalists, offered not enforced.
  function knownPlaces() {
    return distinct(cached('jobcards').filter(function (j) { return j && !j._deleted; })
      .map(function (j) { return j.outsideCity; }));
  }
  function knownVendors() {
    return distinct(cached('vendors').map(function (x) { return x && x.name; })
      .concat(cached('jobcards').map(function (j) { return j && j.externalVendor; }))
      .concat(cached('gatepasses').map(function (g) { return g && g.vendorName; })));
  }

  function openAway() {
    var c = currentCard();
    if (!c || !can((who() || {}).role, 'outsideJob') || isClosed(c)) return;
    sheet(say('jcAwayTitle'), awaySheet(c, { reg: regOf(cached('buses'), c.busId),
                                             places: knownPlaces(), vendors: knownVendors() }));
  }

  function sheetNode(kind) {
    var d = root.document;
    return d && d.querySelector ? d.querySelector('[data-sheet="' + kind + '"]') : null;
  }

  /* A field that fails says so in WORDS beside it and with aria-invalid (which draws the --bad border),
   * never by colour alone, and takes the caret back. The BUTTON is not touched: a disabled button on a
   * slow machine reads as broken. */
  function flag(node, field, message) {
    if (!node || !node.querySelector) return;
    var inp = node.querySelector('[data-field="' + field + '"]');
    var er = node.querySelector('[data-err="' + field + '"]');
    if (inp) {
      inp.setAttribute('aria-invalid', message ? 'true' : 'false');
      if (message && typeof inp.focus === 'function') inp.focus();
    }
    if (er) {
      er.textContent = message || '';
      if (message) er.removeAttribute('hidden'); else er.setAttribute('hidden', '');
    }
  }

  function busy(el, word) {
    el.setAttribute('aria-disabled', 'true');
    el.setAttribute('data-busy', 'true');
    if ('textContent' in el) el.textContent = word;
  }
  function unbusy(el, word) {
    el.removeAttribute('aria-disabled');
    el.removeAttribute('data-busy');
    if ('textContent' in el) el.textContent = word;
  }

  /* Writes outside, outsideCity, externalVendor (only if typed) and updatedAt, and nothing else. */
  async function saveAway(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var v = vals('away'), node = sheetNode('away');
    if (!v || !v._card) return;
    var where = String(v.where == null ? '' : v.where).replace(/^\s+|\s+$/g, '');
    var vendor = String(v.vendor == null ? '' : v.vendor).replace(/^\s+|\s+$/g, '');
    flag(node, 'where', where === '' ? say('owNoCity') : '');
    if (where === '') return;
    var patch = { outside: true, outsideCity: where };
    if (vendor !== '') patch.externalVendor = vendor;
    busy(el, say('jcAwaySaving'));
    var out = await saveFields(v._card, patch, v._opened === '' ? null : Number(v._opened), v._was);
    unbusy(el, say('jcAwaySave'));
    if (!out) return;
    if (V() && V().closeSheet) V().closeSheet();
    /* The flagship action of this feature was the one write on the card with
     * no acknowledgement of any kind: the sheet shut and the button settled
     * back to the same label. Re-opening the sheet then showed both fields
     * empty, which reads as "it did not save". */
    toast(say('jcAwaySaved', { place: where }), 'ok');
    refresh();
  }

  /* Writes outside:false and outAt:now. The days away are then fixed by arithmetic and the card returns to
   * Open on the board. */
  async function askBack(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var ov = V(), c = currentCard();
    if (!c || !ov || typeof ov.confirmDialog !== 'function') return;
    var q = backConfirm(c);
    var yes = await ov.confirmDialog(q.text, q.opts);
    if (!yes) return;
    var label = el.textContent;
    busy(el, say('jcSaving'));
    var out = await saveFields(c.id, { outside: false, outAt: Date.now() }, null);
    if (!out) { unbusy(el, label); return; }
    // Silent too, and a second confirm re-stamped outAt because nothing said the first one took.
    toast(say('jcBackDone'), 'ok');
    refresh();
  }

  /* Send a unit out: the sheet is ui/passes.js's. This only says which bus and which card it is for. */
  function openSendOut() {
    var c = currentCard(), P = passesApi(), me = who();
    if (!c || !P || !me || !can(me.role, 'outsideJob') || !can(me.role, 'gatePass') || isClosed(c)) return;
    var bus = byId(cached('buses'), c.busId) || { id: c.busId };
    var pieces = cached('components').filter(function (x) {
      return x && !x._deleted && x.busId === c.busId && (x.state === 'in-service' || x.state === 'removed');
    });
    sheet(pw('ojNew'), P.issueSheet({ bus: bus, pieces: pieces, card: c, piece: null, role: me.role,
                                     vendors: knownVendors(), me: me, onSaved: refresh }));
  }

  function openSlip(el) {
    var c = currentCard(), P = passesApi(), me = who();
    var pass = byId(cached('gatepasses'), el.getAttribute('data-pass'));
    if (!c || !P || !pass || !me || !can(me.role, 'outsideJob')) return;
    // The pass's own bus, which is not the card's once the card has been moved (round 8, item 1).
    sheet(pass.no || '', P.slipSheet({ pass: pass, bus: byId(cached('buses'), pass.busId || c.busId) || {},
                                      mayReceive: can(me.role, 'gatePass') && pass.status !== 'returned' }));
  }

  // The slip's "Received back" opens the return sheet (ui/passes.js's) in place of the slip.
  function openReturn(el) {
    var c = currentCard(), P = passesApi(), me = who();
    var pass = byId(cached('gatepasses'), el.getAttribute('data-pid'));
    if (!c || !P || !pass || !me || !can(me.role, 'gatePass')) return;
    var piece = pass.componentId ? byId(cached('components'), pass.componentId) : null;
    sheet(pw('ojReceive'), P.returnSheet({ pass: pass, piece: piece, bus: byId(cached('buses'), c.busId) || null,
                                          ageWords: ageWords(lastSyncAt()), card: c, me: me, onSaved: refresh }));
  }

  // "Close this card" on an outside card with no bill opens the ordinary confirmation with its one extra row.
  function openNoBill() {
    var c = currentCard();
    if (c) sheet(say('jcNoBillTitle'), noBillSheet(c));
  }

  async function saveNoBill(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var v = vals('nobill'), node = sheetNode('nobill'), me = who();
    if (!v || !v._card || !me) return;
    var reason = String(v.reason == null ? '' : v.reason).replace(/^\s+|\s+$/g, '');
    flag(node, 'reason', reason === '' ? say('jcNoBillNeed') : '');
    if (reason === '') return;
    busy(el, say('jcClosing'));
    var c = await close(v._card, me, { reason: reason });
    if (!c) { unbusy(el, say('jcNoBillSave')); return; }
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcNoBillDone'), 'ok');
    refresh();
  }

  /* THE BILL, CAPTURED. The photo is written into the record at once as a data URL (a bus away is often
   * where there is no signal) and queued for upload; the sync engine swaps the hosted URL in later. The
   * tile says "On this phone only" until it does, which is the word photoGrid draws for a data: URL.
   * Capped at four: a fifth is refused, not silently dropped, and the capture control is already absent
   * at four. */
  // Made small first, the old app's way (v2/ui/photos.js shrinkPhoto; round 3, returned): '' when it cannot be read.
  function readFile(file) {
    var V2 = root.V2;
    return V2 && typeof V2.shrinkPhoto === 'function' ? V2.shrinkPhoto(file, 900) : Promise.resolve('');
  }

  /* THE THREE PHOTO INPUTS, ONE PATH (round 3, item 1; audit D1). The card draws capture controls named `before`,
   * `after` and `bill`, and this listened only for `bill`: a photo chosen for before or after went nowhere, so an
   * ordinary card could never reach its gate and could never be closed. Each is now read, put on the card, queued
   * for upload and the card redrawn, exactly as the bill always was. */
  var PHOTO_FIELD = { before: 'beforePhotos', after: 'afterPhotos', bill: 'billPhotos' };

  function isCapture(t) {
    return String(t.tagName || '').toUpperCase() === 'INPUT' && String(t.type || '').toLowerCase() === 'file'
      && typeof t.getAttribute === 'function' && Object.prototype.hasOwnProperty.call(PHOTO_FIELD, t.getAttribute('name'));
  }
  function holdPhoto(t) {
    var id = here(), v = V();
    if (id && v && typeof v.holdCapture === 'function') v.holdCapture(t, function (ev) { return onChange(ev, id); });
  }

  // `cardId`: the card a Take photo was pressed on, when its photo comes back to a button the card has drawn over.
  async function onChange(ev, cardId) {
    var t = ev && ev.target;
    if (!t || typeof t.getAttribute !== 'function') return;
    var field = PHOTO_FIELD[t.getAttribute('name')];
    if (!field || !Object.prototype.hasOwnProperty.call(PHOTO_FIELD, t.getAttribute('name'))) return;
    var file = t.files && t.files[0];
    var id = cardId || here();
    if (!file || !id) return;
    var data = await readFile(file);
    // The input is emptied, so choosing the same file again is a change the next time.
    try { t.value = ''; } catch (e) { /* a file input may refuse it; the next choice still fires */ }
    if (!data) { toast(say('jcPhotoUnread'), 'bad'); return; }
    await addPhoto(id, field, data);
  }

  /* Who may add which photo, and how many: the bill is `outsideJob`'s and capped at four (contract 4.2); before
   * and after are for whoever the card draws the capture control for (`mayCapture`: not a mechanic, not the store,
   * screens-work.md 3.10). Nothing is added to a closed card: "Photos are fixed once the card is closed." */
  function mayAddPhoto(c, me, field) {
    if (!c || !me || isClosed(c)) return false;
    var role = String(me.role);
    if (field === 'billPhotos') return can(role, 'outsideJob') && billRoom(c);
    return role !== 'mechanic' && role !== 'store';
  }

  /* IN ONE STEP WITH THE READ (round 3, returned: audit point 1.5). It read the card and then wrote it, so a link
   * swapped in or a Close landing between the two was written over. DB.patch reads and writes in one transaction, and
   * who may add the photo is decided there, on the card as it is then. The screen is drawn again whatever happened:
   * a photo the phone could not list for sending is still on the card and still sent (v2/sync.js queuePhoto). */
  async function addPhoto(id, field, data) {
    var me = who(), D = db(), c = null;
    try {
      c = typeof D.patch === 'function'
        ? await D.patch('jobcards', id, function (row) {
          if (!mayAddPhoto(row, me, field)) return false;
          row[field] = (row[field] || []).concat([data]);
          // Marked as this phone's own in the same write (v2/sync.js markTaken; the audit's point 5).
          var SM = root.Sync;
          if (SM && typeof SM.markTaken === 'function') SM.markTaken(row, field, data);
          return true;
        })
        : null;
    } catch (e) { c = null; }
    if (c) {
      var S = root.Sync;
      if (S && typeof S.queuePhoto === 'function') { try { S.queuePhoto('jobcards', id, field, data); } catch (e) { /* still on the card */ } }
    }
    refresh();
    return c;
  }

  /* One form, read once. Every sheet owns the fields it names and nothing else,
   * so the rest of the card goes back untouched. */
  function vals(kind) {
    var d = root.document;
    var form = d && d.querySelector ? d.querySelector('[data-sheet="' + kind + '"]') : null;
    if (!form || !form.querySelectorAll) return null;
    var nodes = form.querySelectorAll('[data-field]'), out = {}, i;
    for (i = 0; i < nodes.length; i++) out[nodes[i].getAttribute('data-field')] = nodes[i].value;
    out._card = form.getAttribute('data-card');
    out._opened = form.getAttribute('data-opened');
    out._last = form.getAttribute('data-last');
    out._lastAt = form.getAttribute('data-last-at');
    var was = form.getAttribute('data-was');
    try { out._was = was ? JSON.parse(was) : null; } catch (e) { out._was = null; }
    return out;
  }

  /* HH:MM on the card's own day, as milliseconds. A time later than now is an
   * error in words, naming the clock it was compared against. */
  function timeMs(day, hm) {
    if (!hm || !/^\d{1,2}:\d{2}/.test(hm)) return null;
    var parts = hm.split(':');
    var base = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(day + 'T00:00:00') : new Date();
    base.setHours(Number(parts[0]), Number(parts[1]), 0, 0);
    var t = base.getTime();
    return isNaN(t) ? null : t;
  }

  async function saveTime(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var v = vals('time');
    if (!v || !v._card) return;
    var field = null, k;
    for (k in TIME_TITLE) if (Object.prototype.hasOwnProperty.call(v, k)) field = k;
    if (!field) return;
    var c = await stored(v._card);
    if (!c) return;
    var ms = timeMs(sheetDay(c), v[field]);
    if (ms == null) return;
    if (ms > Date.now()) { toast(say('jcSheetTimeLater', { now: hhmm(Date.now()) }), 'bad'); return; }
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcSaving');
    var out = await saveField(v._card, field, ms, v._opened === '' ? null : Number(v._opened), v._was);
    el.removeAttribute('aria-disabled');
    if (!out) return;
    if (V() && V().closeSheet) V().closeSheet();
    refresh();
  }

  /* ROUND 9, item 8: Odo.far's question, once, before the reading is saved. -> true to go on; "Change it" writes
   * nothing and puts the cursor back in the odometer sheet's reading. */
  async function farAsk(lastKm, lastAt, n) {
    var O = root.Odo;
    var far = O && typeof O.far === 'function' && lastKm != null ? O.far(lastKm, lastAt, n, Date.now()) : null;
    if (!far) return true;
    var ov = V();
    // "Change it" puts the cursor back in the reading: the question gives it there as it closes (focusOnNo).
    var form = sheetNode('odo'), inp = form && form.querySelector ? form.querySelector('[data-field="odometer"]') : null;
    var yes = ov && typeof ov.confirmDialog === 'function'
      ? await ov.confirmDialog(O.farText(far), { yes: O.farWord('odoFarYes'), no: O.farWord('odoFarNo'), focusOnNo: inp }) : false;
    return !!yes;
  }

  async function saveOdo(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var v = vals('odo');
    if (!v || !v._card) return;
    if (v.odometer === '' || v.odometer == null) return;
    var n = Number(v.odometer);
    if (!isFinite(n) || n < 0) return;
    var err = odoError(n, v._last === '' ? null : Number(v._last));
    if (err) { toast(err, 'bad'); return; }
    // Round 9, item 8: a reading far above the last one is asked about once, before it is saved.
    if (!(await farAsk(v._last === '' || v._last == null ? null : Number(v._last),
                       v._lastAt === '' || v._lastAt == null ? null : Number(v._lastAt), n))) return;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcSaving');
    var out = await saveField(v._card, 'odometer', n, v._opened === '' ? null : Number(v._opened), v._was);
    el.removeAttribute('aria-disabled');
    if (!out) return;
    if (V() && V().closeSheet) V().closeSheet();
    refresh();
  }

  /* `partRequests` only — which the server permits a mechanic to do and has no
   * rule against. It is a sheet and not a tap because it needs two values, and
   * DECISIONS.md section 6 grants the mechanic two ONE-TAP writes. */
  /* THE OLD APP'S SHAPE (app.js:9172): `{id: 'pr-…', partId, partName, qty, status, by, at}`. The `id` is not
   * decoration. The server unions `partRequests` BY ID (`_MERGE_UNION_BY`), so every request written without one
   * had the same key, and the next write of the card from a device that had not seen the newest request kept only
   * one of them; and Store's Requests tab tells requests apart by id when it fulfils one. */
  function requestRecord(partId, qty, parts, me, now) {
    var p = byId(parts || [], partId);
    return { id: 'pr-' + now.toString(36) + '-' + Math.floor(Math.random() * 1e6).toString(36),
             partId: String(partId), partName: p ? String(p.name || '') : '', qty: qty, status: 'requested',
             by: me && me.id ? me.id : null, at: now };
  }

  async function saveRequest(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var r = requestNow();
    if (!r || !r.card || !r.ok) return;
    var c = await stored(r.card);
    if (!c) return;
    busy(el, say('jcAsking'));
    var now = Date.now();
    c.partRequests = (c.partRequests || []).concat([requestRecord(r.partId, r.qty, cached('parts'), who(), now)]);
    c.updatedAt = now;
    try { await db().put('jobcards', c); } catch (e) { unbusy(el, say('jcSave')); return; }
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcReqSaved'), 'ok');
    refresh();
  }

  function here() {
    var r = root.Router;
    var c = r && r.current ? r.current() : null;
    if (c && c.id === ID) return c.params ? c.params.id : null;
    // Beside the Jobs list at wide desk (the split view): the card the pane shows.
    var p = root.Shell && typeof root.Shell.paneOf === 'function' ? root.Shell.paneOf(ID) : null;
    return p == null ? null : p;
  }
  function who() { return (root.S && root.S.user) || null; }
  // `about`: what the note is about, so that a later note about the same thing replaces it (ui/overlay.js, round 5).
  function toast(text, kind, about) {
    var v = V();
    if (v && typeof v.toast === 'function') v.toast(text, about === undefined ? { kind: kind } : { kind: kind, about: about });
  }
  function redraw() {
    // In the pane the card alone is drawn again: the list, and where it is scrolled, stay as they are.
    if (root.Shell && typeof root.Shell.redrawPane === 'function' && root.Shell.redrawPane(ID)) return;
    if (root.Shell && typeof root.Shell.mount === 'function') root.Shell.mount(ID, { id: here() });
  }

  /* WHAT EVERY WRITE ON THIS CARD CALLS, and `redraw()` alone is not enough.
   * `redraw()` is `Shell.mount(ID, ...)`, and a same-screen re-mount returns
   * early from both `leave()` and `enter()` (shell.js:790, :800), so the
   * screen's `mount` hook never fires, `load()` never runs, `Cache.load` is
   * never called, and the body is drawn again from the `S.cache` row as it
   * was BEFORE the write. The person sees their save do nothing: no away
   * block, the action still reading "The bus is away for repair", and -- the
   * case that cost a duplicate gate pass -- no pass row, so the obvious next
   * move is to issue a second slip for the same unit.
   *
   * The store is dirty after a local write, so `Cache.load` re-reads it
   * (cache.js:441) and the redraw that follows has the new row. This is
   * `fuel.js:refresh()` exactly, which is why the piece rows on Fuel & tyres
   * never had this defect.
   *
   * No `loading` guard, unlike `load()`: a guard that swallows the redraw
   * after a write is the defect again, one race away. */
  function refresh() {
    var c = root.Cache;
    if (!c || typeof c.load !== 'function') { redraw(); return; }
    var pr = c.load(STORES);
    if (pr && typeof pr.then === 'function') pr.then(reread, reread); else reread();
  }

  /* The mechanic's tap, end to end and inside the 100 ms tap-to-response
   * budget, because the write is to the local database and the sync is a later,
   * zero-main-thread tick.
   *
   * aria-disabled first, for the in-flight window; then the button is REPLACED
   * IN PLACE by the unpressable row, so the second tap of a double tap lands on
   * something that cannot write; then the toast, because a replacement in place
   * can read as a redraw; then the card is redrawn so block 7's Start row and
   * its gap words — the proof the write landed somewhere real — are right. */
  async function tap(el, field) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var id = here();
    if (!id) return;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcSaving');
    var c = await stamp(field, id);
    if (!c) { el.removeAttribute('aria-disabled'); return; }
    var replacement = stampedRow(field, c);
    var slotEl = el.closest('.jc-next');
    if (slotEl) slotEl.innerHTML = replacement;
    else if ('outerHTML' in el) el.outerHTML = replacement;
    toast(field === 'startAt' ? say('jobStartedAt', { time: hhmm(c[field]) })
      : say('jobDoneAt', { time: hhmm(c[field]) }), 'ok');
    refresh();
  }

  async function signOff(el) {
    if (el.getAttribute('aria-disabled') === 'true') return;
    var id = here(), me = who();
    if (!id || !me) return;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcSigningOff');
    var c = await verify(id, me);
    // The close itself is already saved, so the message says what is still true.
    if (!c) { toast(say('jcNotSignedOff'), 'bad'); el.removeAttribute('aria-disabled'); return; }
    refresh();
  }

  /* A GREYED CLOSE THAT IS PRESSED SAYS WHAT IS MISSING (round 3, item 1; audit D1: "Close greyed out, pressing it
   * says nothing"), and takes the person to the photos. Only the greyed one: a Close that is greyed because it is
   * "Closing..." carries no `data-why` and stays quiet. */
  function explainClose() {
    var c = currentCard();
    if (!c) return;
    var n = stillNeeded(c);
    toast(say('jcCloseNeeds', { before: n.before, after: n.after }), 'warn', 'jc-close:' + c.id);
    toPhotos();
  }

  async function closeCard(el) {
    if (el.getAttribute('aria-disabled') === 'true') {
      if (el.getAttribute('data-why') === 'photos') explainClose();
      return;
    }
    var id = here(), me = who();
    if (!id || !me) return;
    /* An OUTSIDE card with no bill does not close on this tap and does not refuse it either: it opens the
     * confirmation that carries the visible way through. The button was never disabled. */
    var cur = await stored(id);
    if (cur && isOut(cur) && !isClosed(cur) && !gateReady(cur, await storedPasses())) {
      sheet(say('jcClose'), closeAskSheet(cur));
      return;
    }
    /* A card done in the garage asks for the labour hours first (round 6, item 3), and only for a press that would
     * close: whatever stops a close today (the photos, a card already closed, a role that may not) stops it first.
     * An outside card's labour is in its bill: it keeps its own way through and is not asked. */
    if (cur && !isOut(cur) && !isClosed(cur) && mayClose(me.role) && gateReady(cur, await storedPasses())) {
      sheet(say('jcClose'), hoursSheet(cur));
      return;
    }
    var label = el.textContent;
    el.setAttribute('aria-disabled', 'true');
    if ('textContent' in el) el.textContent = say('jcClosing');
    var c = await close(id, me);
    if (!c) { el.removeAttribute('aria-disabled'); if ('textContent' in el) el.textContent = label; return; }
    // Said once, with what is still true: the card is closed and somebody else signs it off (round 3, item 7). It
    // replaces a "Not closed yet" still on screen: that is no longer true (round 5's order, item 3).
    toast(say('jcClosedDone'), 'ok', 'jc-close:' + id);
    refresh();
  }

  /* DELETING A CARD PUTS ITS PARTS BACK (round 6, item 10; REPORT.md E13), as the old app does: its sheet first
   * (app.js:4125-4152) -- the card, the warning, the parts that go back with their value and the drivers' reports
   * that go back to waiting, an optional reason -- then doDeleteJob's three steps in its order (app.js:4154-4183), so
   * an interruption never leaves the store short with nothing to say why:
   *   1. every part issued to the card back on the shelf: a ledger row `in`, its quantity, cost 0, the reason "Back from
   *      a deleted job card · {bus}" (receiveStock, app.js:1599-1611), and the part's stock up by as much;
   *   2. each driver's report and breakdown the card was opened for waiting again (`jobId: null`);
   *   3. the card marked with who deleted it, when and why, then deleted.
   * Deleting stays the owner's alone: the control is drawn for the owner only, and the server refuses anyone else. */
  // A record value from the word table: the English, whatever the reader's language (as store.js recordValue).
  function recordWord(id) { var e = WORDS[id]; return e ? e.en : id; }
  async function deleteFacts(c) {
    var d = db(), all = function (st) { return d && typeof d.all === 'function' ? d.all(st).catch(function () { return []; }) : Promise.resolve([]); };
    var ledger = await all('ledger'), reports = await all('driverreports'), breaks = await all('breakdowns');
    var parts = await all('parts');
    var issued = [], qty = 0, value = 0, i;
    for (i = 0; i < (ledger || []).length; i++) {
      var l = ledger[i];
      if (!l || l._deleted || l.type !== 'out' || String(l.jobId) !== String(c.id) || !(Number(l.qty) > 0)) continue;
      issued.push(l); qty += Number(l.qty);
      var p = byId(parts || [], l.partId);
      var unit = typeof l.unitCost === 'number' && isFinite(l.unitCost) ? l.unitCost : (p && Number(p.unitCost)) || 0;
      value += Number(l.qty) * unit;
    }
    var waiting = [];
    for (i = 0; i < (reports || []).length; i++) if (reports[i] && !reports[i]._deleted && String(reports[i].jobId) === String(c.id)) waiting.push({ store: 'driverreports', rec: reports[i] });
    for (i = 0; i < (breaks || []).length; i++) if (breaks[i] && !breaks[i]._deleted && String(breaks[i].jobId) === String(c.id)) waiting.push({ store: 'breakdowns', rec: breaks[i] });
    return { issued: issued, qty: qty, value: value, waiting: waiting, parts: parts || [] };
  }

  async function askDelete() {
    var id = here();
    if (!id) return;
    var c = await stored(id);
    if (!c) return;
    var f = await deleteFacts(c);
    var reg = regOf(cached('buses'), c.busId);
    var nReports = 0, i;
    for (i = 0; i < f.waiting.length; i++) if (f.waiting[i].store === 'driverreports') nReports++;
    var html = '<div class="oj-sheet" data-sheet="delete" data-card="' + esc(c.id) + '">'
      + '<p class="oj-stat">' + draw('job', 20) + ' ' + esc([reg, c.problem || ''].filter(Boolean).join(' · ')) + '</p>'
      + '<p class="jc-note jc-warn">' + draw('warn', 14) + ' ' + esc(say('jcDjWarn')) + '</p>'
      + (f.issued.length ? '<p class="oj-why">' + draw('part', 14) + ' ' + esc(say('jcDjParts', { n: f.qty }))
          + (f.value > 0 && root.fmt ? ' · ' + esc(root.fmt.rupees(f.value)) : '') + '</p>' : '')
      + (nReports ? '<p class="oj-why">' + draw('review', 14) + ' ' + esc(say('jcDjReports', { n: nReports })) + '</p>' : '')
      + '<p class="oj-why">' + esc(say('jcDjKeep')) + '</p>'
      + '<label class="num"><span class="num-l">' + esc(say('jcDjReason')) + '</span>'
      + '<input class="field" type="text" maxlength="' + REASON_MAX + '" data-field="reason" placeholder="' + esc(say('jcDjReasonPh')) + '"></label>'
      + btn({ act: 'jobDeleteGo', cls: 'btn-danger jc-wide', mark: 'bad', label: say('jcDjGo') })
      + '</div>';
    sheet(say('jcDjTitle'), html);
  }

  async function doDelete(el) {
    var id = here(), me = who();
    if (!id || !me || el.getAttribute('aria-disabled') === 'true') return;
    if (String(me.role) !== 'owner') return;                       // the owner's alone; the server refuses anyone else
    var box = root.document && root.document.querySelector ? root.document.querySelector('dialog.ov-sheet[open] [data-sheet="delete"] [data-field="reason"]') : null;
    var why = box ? String(box.value || '').replace(/^\s+|\s+$/g, '') : '';
    var c = await stored(id);
    if (!c) return;
    el.setAttribute('aria-disabled', 'true');
    var d = db(), now = Date.now();
    try {
      var f = await deleteFacts(c);
      var reg = regOf(cached('buses'), c.busId);
      var i;
      // 1. The parts back on the shelf, the ledger row first (as an issue writes it: stock never short unexplained).
      for (i = 0; i < f.issued.length; i++) {
        var l = f.issued[i], q = Number(l.qty) || 0;
        await d.put('ledger', { id: 'l-' + now.toString(36) + '-del-' + i, partId: l.partId, type: 'in', qty: q, jobId: null,
                                reason: recordWord('jcDjLedger') + (reg ? ' · ' + reg : ''), unitCost: 0,
                                by: me.id, at: now });
        var p = byId(f.parts, l.partId);
        if (p) {
          var np = {}, k;
          for (k in p) if (Object.prototype.hasOwnProperty.call(p, k)) np[k] = p[k];
          np.qty = (Number(p.qty) || 0) + q;
          np.updatedAt = now;
          await d.put('parts', np);
          f.parts[f.parts.indexOf(p)] = np;
        }
      }
      // 2. What the card was opened for is waiting again, not answered.
      for (i = 0; i < f.waiting.length; i++) {
        var w = f.waiting[i], nr = {}, kk;
        for (kk in w.rec) if (Object.prototype.hasOwnProperty.call(w.rec, kk)) nr[kk] = w.rec[kk];
        nr.jobId = null;
        nr.updatedAt = now;
        await d.put(w.store, nr);
      }
      // 3. Who removed it and why, on the record, then the card goes.
      c.deletedBy = me.id;
      c.deletedAt = now;
      c.deleteReason = why;
      c._deleted = true;
      c.updatedAt = now;
      await d.put('jobcards', c);
    } catch (e) {
      el.removeAttribute('aria-disabled');
      toast(say('jcDjFailed'), 'bad');
      return;
    }
    if (V() && V().closeSheet) V().closeSheet();
    toast(say('jcDjDone'), 'ok');
    /* Round 5: back to where the card was opened from (the deleted card's own entry is the one left); with nothing
     * of this sign-in behind it, Jobs, in place (v2/history.js up()). */
    var toJobs = function () { return !!(root.Router && root.Router.go && root.Router.go('jobs')); };
    if (root.GsHistory && typeof root.GsHistory.up === 'function') root.GsHistory.up(toJobs);
    else toJobs();
  }

  /* ====================================================================== */

  register();

  var api = {
    render: render, model: model, mount: mount, unmount: unmount,
    // THE RULE, and the two server mirrors beside it.
    crew: crew, onJob: onJob, guard: guard, waitingOnOther: waitingOnOther, gateReady: gateReady, mayVerify: mayVerify, stage: stage,
    nextStep: nextStep, stampedRow: stampedRow, odoError: odoError, farAsk: farAsk, lastOdoAt: lastOdoAt,
    stamp: stamp, verify: verify, close: close, saveField: saveField,
    timeSheet: timeSheet, odoSheet: odoSheet, requestSheet: requestSheet,
    crewSheet: crewSheet, moveSheet: moveSheet, ledgerSheet: ledgerSheet,
    // Round 8: the move and who may make it (item 1), the cost block (item 11), a reused line's words (item 3).
    moveWrite: moveWrite, mayMove: mayMove, blockCost: blockCost, lineSub: lineSub,
    // Round 9, item 4: the edit sheet, what it changes, and the close sheet with its floor.
    editSheet: editSheet, editPatch: editPatch, hoursSheet: hoursSheet,
    awaySheet: awaySheet, backConfirm: backConfirm, noBillSheet: noBillSheet, closeAskSheet: closeAskSheet,
    saveFields: saveFields,
    // Exported for the same reason `saveFields` is: so the re-read after a
    // write is a thing a check can drive, not a thing only a tap can reach.
    refresh: refresh,
    // Round 3: the rules of the photos, the crew and the request, each a thing a check can drive.
    photoTiles: photoTiles, stillNeeded: stillNeeded, addPhoto: addPhoto, mayAddPhoto: mayAddPhoto,
    crewPeople: crewPeople, crewProblem: crewProblem, requestRecord: requestRecord, partItems: partItems,
    changedUnder: changedUnder, wasOf: wasOf
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.Jobcard = api;
    if (root.Router && typeof root.Router.register === 'function') root.Router.register(ID, api);
    /* NO `mount()` here. The listener used to go on at script load, which was
     * the only thing that ever installed it (`Shell.mount` rendered and nothing
     * else), and it then outlived the screen for the whole session —
     * INTEGRATION-NOTES 17. `Shell.mount` now calls `mount()` on the way in and
     * `unmount()` on the way out, so a screen's listeners exist exactly while
     * the screen is the one on the page. A screen's load registers and nothing
     * more, which is what `index.html`'s script order has always claimed. */
  }
})(typeof window !== 'undefined' ? window : this);
