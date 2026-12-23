/* Garage Saathi v2 — People (#8). Plain script, no module system.
 * Test: test_v2_people.js. Spec: docs/v2/plan/screens-money-people.md §2
 * (lines 368–678).
 *
 *   People.render(model) -> string     the whole body, ONE string, pure
 *   People.mount()                     ONE delegated click listener, installed once
 *
 * "Who is on the roll, how are they doing, and what did we do about it?"
 *
 * FOUR FIELD RULES, AND THREE OF THEM ARE RECORDED LEAKS. Everything else on
 * this screen is layout; these are the reason it was written by hand instead of
 * copied off the crew bank.
 *
 * 1. ANOTHER PERSON'S IDENTITY DOCUMENTS REACH NOBODY OUTSIDE
 *    `manageDrivers`-OR-SELF (§2.5). It leaked once — [C] `02 §6.2`, commit
 *    `c5c11a1`: a driver and a conductor opened another driver's document
 *    locker, and the write path had no check either. So the test here is PER
 *    RECORD and not per route (`canDocs`, below, which is v1's own
 *    `canDriverDocs(id)` at `app.js:1867`): a flat route permission cannot
 *    express "or self", and that is exactly how that bug lived. The same
 *    predicate guards the WRITE, because the original bug was on both paths.
 *    Either the whole block is drawn or it is ABSENT with one line in its place
 *    — never a card of blanked rows, because a row that exists and is empty
 *    teaches people to ask why.
 *
 * 2. THE CONVERSATION LOG NEVER REACHES THE PERSON IT IS ABOUT (§2.6).
 *    [E] `4a42e38`: a note written knowing its subject will read it stops being
 *    a record and becomes a performance. The server denies `crewnotes` BY ROLE,
 *    which is not the same question — a driver promoted to supervisor, or a
 *    conductor given the office login, would be handed every note written about
 *    them. So the rule here is by SUBJECT (`note.crewId !== myCrewId`) and the
 *    card is absent when the person on screen is the reader's own crew record.
 *    The server half is stage-3 item §7.7; a client rule has been walked around
 *    six times in this codebase (`02 §6.1`), so this one is a second lock and
 *    not the lock.
 *    The log is append-only in the store (`02 §4.4`), so there is no edit and no
 *    delete control — not disabled ones, ABSENT ones.
 *
 * 3. SALARY SHOWS ONLY FOR A ROLE HOLDING `money` (§2.4). That is v1's own
 *    `canSeePay` (`app.js:11425`) and it needs no answer to the owner's open
 *    Q4. THE DEPENDENCY, EXACTLY: if the owner answers "pay is a people
 *    matter", the gate below becomes `manageDrivers` instead of `money` — one
 *    row appears on the crew manager's view and one field in the edit sheet, and
 *    NOTHING ELSE on this screen changes. That is the whole cost of the open
 *    question, which is why it was not waited for. It is one constant,
 *    `SALARY_GATE`, so the answer is a one-line change rather than a hunt.
 *    AND THE HIDING IS COSMETIC FOR ONE ROLE TODAY: `crewmanager` is in
 *    `PII_ROLES`, so a crew manager's `/pull` carries every crew member's pay
 *    while this screen hides it (`LIVE-ISSUES.md §7.2`). A client rule here is a
 *    SCREEN rule and not protection.
 *
 * 4. AND ONE THAT IS VERIFIED AND FIXED NOWHERE (`LIVE-ISSUES.md §7.3, §7.4`).
 *    The crew EMERGENCY CONTACT and REFERENCE numbers (`emgName`, `emgPhone`,
 *    `emgRelation`, `refName`, `refPhone`), the EXIT AND REHIRE fields
 *    (`leftAt`, `leftReason`, `leftReasonKey`, `leftNote`, `rehire`) and the
 *    crew member's FACE PHOTO (`photo`) are hidden here by the same per-record
 *    rule as the documents — and for the face photo and the exit fields THE
 *    SERVER STILL SENDS THEM TO EVERY SIGNED-IN ROLE, including a `conductor`
 *    holding zero capabilities. Hiding a field that is still sent is a curtain,
 *    not a protection: the records are on the device and a devtools console
 *    reads them. Stage-3 items §7.3 and §7.4, and they are the server's.
 *    (The emergency and reference fields have since been added to
 *    `v2_perms.FIELD_REDACT['drivers']`, so those five are withheld from
 *    `office` and below today and still reach `crewmanager`, who holds
 *    `manageDrivers` — see this slice's report.)
 *
 * ONE SCORE, WITH ITS PARTS ON SCREEN (§2.3). Five ordered lists of the same
 * people use three different scores today (`01 §5.2`), which is why people
 * stopped reading them. There is one here, out of 100, worst first, and it shows
 * what it is made of. A part that cannot be read is `figure(null)` WITH ITS
 * REASON and the score is still drawn, saying how many parts it came from — a
 * score that silently drops a part is the five-bases bug in a new place.
 *
 * NO `at` ON A FIGURE INSIDE A ROW. `at` adds `.figure-note` as a block
 * element, triples the row height and runs the age words once per row. 164 rows
 * is the densest list in this cut, so the list states its freshness ONCE, in its
 * header, and the one aggregate figure there is the only one carrying `at` and
 * `stale`.
 *
 * A PIN IS NEVER DRAWN TWICE AND NEVER WRITTEN DOWN (§2.9). The minted PINs
 * live in one module variable for the life of one sheet, are shown at `--t3` so
 * they can be read out at arm's length, and are never put in a row, a toast, a
 * note, `usage` or `localStorage` — which is where v1 kept them. Closing the
 * sheet drops them, and the server will not return an existing PIN.
 */
(function (root) {
  'use strict';

  var ID = 'people';

  /* The selector the one delegated listener returns early on, declared as a
   * constant and read BEFORE `[data-act]` — the shape duty.js uses and the one
   * predeploy-gate.sh's per-screen check accepts. */
  var FIELDS = 'input, select, textarea, label, .num';

  var CREW_CAP = 200;              // §2.10 "far too many": 200 rows, remainder stated
  var INC_CAP = 10;                // §2.1's incidents card
  var NOTE_CAP = 20;               // the log, newest first
  var FACE_ROW = 24;               // a crew member's face in a list row (round 6b; the mark is 20)
  var FACE_HEAD = 40;              // and in the person's header, filling .greet-av
  var MARK = 20;                   // a .v2row lead mark, matching the nav's
  var DMARK = 16;                  // a .drow-i mark: .drow-i svg is 16px
  var DAY_MS = 86400000;
  var SOON_DAYS = 30;              // a document inside a month of running out
  var SCORE_DAYS = 90;             // the window every part is read over
  var RV_MIN = 10;                 // no star average under ten rated trips (REDPRO_TRACE.md)
  var GPS_PEN_CAP = 40;            // v1's cap on auto GPS penalties, transcribed

  /* THE ONE GATE SALARY SITS BEHIND (§2.4, and rule 3 in the header). Q4 is
   * open; if the owner answers "pay is a people matter" this becomes
   * 'manageDrivers' and nothing else on this screen moves. */
  var SALARY_GATE = 'money';

  /* Who may decide a coaching note, from the SERVER's own list
   * (`sync_server.py:2976` COACH_DECIDERS). `office` holds `crewNote` and is not
   * in it, so for the office the coaching card is absent: a draft written for
   * somebody else, shown to a reader who cannot act on it, is neither a record
   * nor a decision. The log is the office's one write and it still has it. */
  var DECIDERS = ['owner', 'supervisor', 'crewmanager'];

  /* The six crew documents, in v1's order and under v1's keys — the record's
   * shape, not a new one (`app.js:11153` DRIVER_DOCS). `expiry: true` is the
   * three that carry a date. */
  var DOCS = [
    { key: 'license', word: 'peDocLicence', expiry: true },
    { key: 'aadhaar', word: 'peDocAadhaar', expiry: false },
    { key: 'pan', word: 'peDocPan', expiry: false },
    { key: 'police', word: 'peDocPolice', expiry: true },
    { key: 'medical', word: 'peDocMedical', expiry: true },
    { key: 'photo', word: 'peDocPhoto', expiry: false }
  ];

  /* The incident penalties, transcribed from v1's `INCIDENT` (`app.js:1709`)
   * rather than re-weighted: the number on screen has to be the number the crew
   * bank has been showing, or this is a sixth basis instead of the one. The
   * labels are registered ids; the KEYS are what the record carries. */
  var INCIDENT = {
    scratch: { word: 'peIncScratch', pen: 3 },
    dent: { word: 'peIncDent', pen: 8 },
    'harsh-brake': { word: 'peIncHarsh', pen: 5 },
    overspeed: { word: 'peIncOverspeed', pen: 6 },
    late: { word: 'peIncLate', pen: 2 },
    cleanliness: { word: 'peIncClean', pen: 3 },
    accident: { word: 'peIncAccident', pen: 20 },
    other: { word: 'peIncOther', pen: 4 }
  };

  // v1's `GPS_EVENT` penalties (`app.js:1877`), same reason.
  var GPS_PEN = { overspeed: 4, harshbrake: 3, night: 5, idle: 1 };

  var NOTE_KINDS = [
    { key: 'talked', word: 'peKindTalked' },
    { key: 'warned', word: 'peKindWarned' },
    { key: 'praised', word: 'peKindPraised' },
    { key: 'other', word: 'peKindOther' }
  ];

  // v1's four exit reasons, under v1's keys (`leftReasonKey`).
  var EXIT_REASONS = [
    { key: 'left', word: 'peReasonLeft' },
    { key: 'dismissed', word: 'peReasonDismissed' },
    { key: 'retired', word: 'peReasonRetired' },
    { key: 'other', word: 'peReasonOther' }
  ];

  /* The eight roles a staff login can hold, and who may mint each. The server
   * is the authority (`may_manage`, `sync_server.py:954`: the owner any of the
   * eight, a supervisor store/mechanic/driver/conductor) — offering a role the
   * server will refuse is a form filled in for nothing. */
  var ROLES = [
    { key: 'owner', word: 'peRoleOwner' },
    { key: 'supervisor', word: 'peRoleSupervisor' },
    { key: 'crewmanager', word: 'peRoleCrewmanager' },
    { key: 'office', word: 'peRoleOffice' },
    { key: 'store', word: 'peRoleStore' },
    { key: 'mechanic', word: 'peRoleMechanic' },
    { key: 'driver', word: 'peRoleDriver' },
    { key: 'conductor', word: 'peRoleConductor' }
  ];
  var SUPERVISOR_MANAGES = ['store', 'mechanic', 'driver', 'conductor'];

  /* ---------- the words -------------------------------------------------- */

  var WORDS = {
    /* The screen's one name, under the id the frame and the nav read
     * (`Caps.SCREENS.people.word`), so ONE word fills the nav label, the header
     * and More instead of the header translating from one id and the body from
     * a synonym. */
    scPeople: { en: 'People', hi: 'लोग' },  // FROM i18n-hi.js line 18 (people). The screen's own name, so that all thirteen are translated together

    peTabCrew: { en: 'Crew', hi: '' },
    peTabStaff: { en: 'Staff logins', hi: '' },
    peTabPins: { en: 'Crew PINs', hi: '' },
    peFiltWorst: { en: 'Worst first', hi: '' },
    peFiltDocs: { en: 'Documents missing', hi: '' },
    peFiltLeft: { en: 'Left', hi: '' },
    // Round 6, item 4: the old app's third state, its own filter, with the old app's own Hindi (i18n-hi.js:298).
    peFiltArchived: { en: 'Archived', hi: 'पुराने रिकॉर्ड' },
    peArchivedBadge: { en: 'Archived', hi: 'पुराना' },
    peEmptyArchived: { en: 'No archived records', hi: 'कोई पुराना रिकॉर्ड नहीं' },
    peFind: { en: 'Find a person', hi: '' },
    peAdd: { en: 'Add a person', hi: '' },

    // {score} is the crew score, {inc} the incidents clause, {lic} the licence clause.
    peSubScore: { en: 'Score {score}', hi: '' },
    peIncN: { en: { one: '{n} incident', other: '{n} incidents' }, hi: '' },
    peLicIn: { en: 'licence expires in {d} days', hi: '' },
    peLicGone: { en: 'licence expired', hi: '' },
    peCount: { en: '{total} people. {shown} shown.', hi: '' },
    peCountCap: { en: '{total} people. {shown} shown. Use the search or a filter.', hi: '' },
    // Round 9, item 5 (round9-change-and-refuse-ui.md section 5): past the cap, the rest are a press away.
    peMore: { en: 'Show {n} more', hi: '{n} और दिखाएँ' },  // v2's own Hindi for these words (jbMore, ftPiecesMore)
    // Round 6, item 4: the search looks through everybody in the filter, not only the rows drawn.
    peFound: { en: '{n} found for {q}.', hi: '{q} के लिए {n} मिले।' },
    peFoundCap: { en: '{n} found for {q}. The first {shown} are shown: type more of it.', hi: '{q} के लिए {n} मिले। पहले {shown} दिख रहे हैं: थोड़ा और लिखिए।' },
    peFindNone: { en: 'Nothing matched {q}', hi: '{q} से कुछ नहीं मिला' },

    peJoined: { en: 'Joined {date}', hi: '' },
    peSeat: { en: 'Seat: {reg}, {role} {slot}', hi: '' },
    peSeatNone: { en: 'No bus', hi: '' },
    pePhone: { en: 'Phone', hi: '' },
    peAltPhone: { en: 'Second phone', hi: '' },
    peSalary: { en: 'Salary', hi: '' },
    peSalaryMonth: { en: '{amount} / month', hi: '' },
    peEmergency: { en: 'Emergency contact', hi: '' },
    peReference: { en: 'Reference', hi: '' },
    peFace: { en: 'Photograph', hi: '' },

    peScore: { en: 'Crew score', hi: '' },
    pePartsOf: { en: 'Worked out from {known} of {total} parts.', hi: '' },
    pePartRv: { en: 'Reviews', hi: '' },
    pePartInc: { en: 'Incidents', hi: '' },
    pePartAtt: { en: 'Attendance', hi: '' },
    pePartGps: { en: 'Safety events', hi: '' },
    peRvStars: { en: '{stars} stars from {count} reviews', hi: '' },
    peIncCost: { en: { one: '{n} incident, {cost} rupees', other: '{n} incidents, {cost} rupees' }, hi: '' },
    peAttLate: { en: 'Late {late} of {days} days', hi: '' },
    peGpsLine: { en: '{over} overspeed, {harsh} harsh brakes', hi: '' },
    peNoGps: { en: 'No GPS for your login', hi: '' },
    peNoAtt: { en: 'No attendance on this device', hi: '' },
    peNoInc: { en: 'No incidents on this device', hi: '' },
    /* Round 6b: the review part is the server's answer (GET /crew/reviews, v2/crewrv.js), the same for every login
     * that reads crew performance. `peNoRvTrace` is gone with the fixed line it was. Hindi: drafts for the owner,
     * from hindi/HINDI-WORDS.md where the word is there (रिव्यू, स्टार, गेट चेक, ड्यूटी बोर्ड, कनेक्शन). */
    peRvLine: { en: '{n} reviews count \u00b7 average {avg}', hi: '{n} रिव्यू गिने गए \u00b7 औसत {avg}' },  // NEW
    peRvFew: { en: 'Fewer than 10 reviews count ({n})', hi: 'गिनती में 10 से कम रिव्यू ({n})' },  // NEW
    peRvAsking: { en: 'Asking the server', hi: 'सर्वर से पूछ रहे हैं' },  // NEW
    peRvFailed: { en: 'Could not be fetched from the server', hi: 'सर्वर से नहीं मिल सका' },  // NEW
    peNoScore: { en: 'Could not work out the score', hi: '' },

    peDocs: { en: 'Documents', hi: '' },
    peDocAdd: { en: 'Add a document', hi: '' },
    peDocExpIn: { en: 'Expires in {d} days', hi: '' },
    peDocExpired: { en: 'Expired', hi: '' },
    peDocOnFile: { en: 'On the record', hi: '' },
    // Round 6, item 5: the Aadhaar number masked to its last four, one shown in full at a time (the old app's words,
    // with its Hindi, i18n-hi.js:292).
    peShowNum: { en: 'Show full number', hi: 'पूरा नंबर दिखाएं' },
    peHideNum: { en: 'Hide the number', hi: 'नंबर छिपाएं' },
    peDocMissing: { en: 'Not on the record', hi: '' },
    peDocsHidden: { en: 'Documents are not shown for your login.', hi: '' },
    peDocLicence: { en: 'Driving licence', hi: 'ड्राइविंग लाइसेंस' },      // FROM i18n-hi.js line 274 (docLicense)
    peDocAadhaar: { en: 'Aadhaar card', hi: 'आधार कार्ड' },                // FROM i18n-hi.js line 274 (docAadhaar)
    peDocPhoto: { en: 'Photograph', hi: 'फोटो' },                          // FROM i18n-hi.js line 274 (docPhoto)
    peDocPan: { en: 'PAN card', hi: 'पैन कार्ड' },                          // FROM i18n-hi.js line 275 (docPan)
    peDocPolice: { en: 'Police verification', hi: 'पुलिस वेरिफिकेशन' },     // FROM i18n-hi.js line 275 (docPolice)
    peDocMedical: { en: 'Medical certificate', hi: 'मेडिकल सर्टिफिकेट' },   // FROM i18n-hi.js line 275 (docMedical)
    peDocsMissingBadge: { en: 'Documents missing', hi: '' },

    peIncidents: { en: 'Incidents', hi: '' },
    peIncLog: { en: 'Log an incident', hi: '' },
    peIncNone: { en: 'Clean record', hi: '' },
    peIncKind: { en: 'What happened', hi: '' },
    peIncNote: { en: 'Note', hi: '' },
    peIncCostField: { en: 'What it cost', hi: '' },
    /* insurance-claim-mail-ui.md section 1: the incident sheet's bus and photos, what it offers after an Accident, and
     * the claim's state on an Accident's row. Hindi drafts for the owner ([HI DRAFT] in the spec). */
    peIncBus: { en: 'Bus', hi: 'बस' },  // NEW (draft)
    peIncBusSeat: { en: '{reg} (his seat)', hi: '{reg} (उसकी सीट)' },  // NEW (draft)
    peIncBusOther: { en: 'Not this bus', hi: 'यह बस नहीं' },  // NEW (draft)
    // The job card's jcFindBus words under People's own id, so People does not depend on that module being loaded.
    peIncFindBus: { en: 'Type the bus number', hi: 'बस नंबर लिखिए' },  // NEW (draft)
    peIncNoSeat: { en: 'He has no seat on a bus. Type the bus number if this happened on one.',
                   hi: 'उसकी किसी बस पर सीट नहीं है। अगर यह किसी बस पर हुआ तो बस नंबर लिखिए।' },  // NEW (draft)
    peIncPhotos: { en: 'Photos', hi: 'फोटो' },  // NEW (draft)
    peIncPhotosHint: { en: 'Photos of the damage. They can go to the insurer with the claim.',
                       hi: 'नुकसान की फोटो। ये क्लेम के साथ बीमा कंपनी को जा सकती हैं।' },  // NEW (draft)
    pcAccidentSaved: { en: 'Accident saved. The insurer has not been told yet.', hi: 'दुर्घटना सेव हुई। बीमा कंपनी को अभी नहीं बताया गया है।' },  // NEW (draft)
    pcPrepare: { en: 'Prepare the insurance claim', hi: 'बीमा क्लेम तैयार करें' },  // NEW (draft)
    pcNotNow: { en: 'Not now', hi: 'अभी नहीं' },  // NEW (draft)
    peIncClaimLeft: { en: 'Insurer not told · {hours}', hi: 'बीमा कंपनी को नहीं बताया · {hours}' },  // NEW (draft)
    peIncClaimSent: { en: 'Claim sent {date}', hi: 'क्लेम भेजा {date}' },  // NEW (draft)
    peIncClaimTold: { en: 'Insurer told {date}', hi: 'बीमा कंपनी को बताया {date}' },  // NEW (draft)
    peIncScratch: { en: 'Scratch', hi: '' },
    peIncDent: { en: 'Dent', hi: '' },
    peIncHarsh: { en: 'Harsh braking', hi: '' },
    peIncOverspeed: { en: 'Overspeeding', hi: '' },
    peIncLate: { en: 'Late trip', hi: '' },
    peIncClean: { en: 'Cleanliness', hi: '' },
    peIncAccident: { en: 'Accident', hi: '' },
    peIncOther: { en: 'Other', hi: '' },

    peReviews: { en: 'Their reviews', hi: 'उनके रिव्यू' },  // round 6b: रिव्यू from the glossary
    peRvCount: { en: '{n} reviews in the last 90 days', hi: 'पिछले 90 दिन में {n} रिव्यू' },  // NEW
    peRvNone: { en: 'No reviews in the last 90 days', hi: 'पिछले 90 दिन में कोई रिव्यू नहीं' },  // NEW
    peRvSeeAll: { en: 'See them in Reviews', hi: 'रिव्यू में देखें' },  // NEW
    peRvNoWords: { en: 'Stars only, nothing written', hi: 'सिर्फ़ स्टार, कुछ लिखा नहीं' },  // NEW
    peRvBus: { en: 'Bus {reg}', hi: 'बस {reg}' },  // NEW: बस from the glossary
    peRvShown: { en: 'The newest {shown} of {n} are here; the rest are in Reviews.', hi: 'यहाँ {n} में से सबसे नए {shown} हैं; बाकी रिव्यू में।' },  // NEW
    /* How a review was traced to this person: the server's `vias` (crew_trace.py). */
    peViaGate: { en: 'Gate check', hi: 'गेट चेक' },        // FROM hindi/HINDI-WORDS.md
    peViaDuty: { en: 'Duty board', hi: 'ड्यूटी बोर्ड' },    // FROM hindi/HINDI-WORDS.md
    peViaRedpro: { en: 'redBus name', hi: 'redBus नाम' },   // NEW
    peViaIts: { en: 'ITS driver', hi: 'ITS ड्राइवर' },      // NEW

    peCoach: { en: "This week's coaching note", hi: '' },
    /* The list Today's "Coaching notes to approve (n)" opens (round 6, item 11), named as that card is; Hindi drafted
     * for the owner to correct. */
    peListNotes: { en: 'Coaching notes to approve', hi: 'मंज़ूरी के लिए सलाह' },
    peListAll: { en: 'Show every person', hi: 'सब लोग दिखाएँ' },
    /* The list the office's "Needs a talk (n)" opens (round 6b), named as that card is. */
    peListTalk: { en: 'Needs a talk', hi: 'बात करनी है' },                     // FROM hindi/HINDI-WORDS.md
    peTalkNone: { en: 'Nobody needs a talk', hi: 'किसी से बात करनी बाकी नहीं' },  // FROM hindi/HINDI-WORDS.md
    peSomeone: { en: 'A crew member not on this device', hi: 'स्टाफ़ का कोई सदस्य जो इस डिवाइस पर नहीं है' },  // NEW
    peCoachLabel: { en: 'Shown to {name} once you approve it.', hi: '' },
    peCoachApprove: { en: 'Approve and send', hi: '' },
    peCoachSkip: { en: 'Skip this week', hi: '' },
    peCoachSending: { en: 'Sending...', hi: '' },
    peCoachNone: { en: 'No note waiting this week', hi: '' },
    peCoachGood: { en: 'What went well', hi: '' },
    peCoachFix: { en: 'What to fix', hi: '' },
    peCoachTip: { en: 'One tip', hi: '' },
    peCoachSent: { en: 'Sent', hi: '' },
    peCoachSkipped: { en: 'Skipped', hi: '' },

    peLog: { en: 'Conversation log', hi: '' },
    peLogLabel: { en: 'Office record. {name} never sees this.', hi: '' },
    peLogWrite: { en: 'Write what was said', hi: '' },
    peLogGuard: { en: 'Once saved, this cannot be changed or deleted. Author and time are recorded.', hi: '' },
    peLogEmpty: { en: 'Nothing written down yet', hi: '' },
    peLogKind: { en: 'What kind', hi: '' },
    peLogWhat: { en: 'What was said', hi: '' },
    peLogSave: { en: 'Save', hi: '' },
    peLogSaved: { en: 'Note saved', hi: '' },
    peLogNotSaved: { en: 'Not saved until you press Save', hi: '' },
    peKindTalked: { en: 'Talked', hi: '' },
    peKindWarned: { en: 'Warned', hi: '' },
    peKindPraised: { en: 'Praised', hi: '' },
    peKindOther: { en: 'Other', hi: '' },

    peRoll: { en: 'On the roll', hi: '' },
    peMarkLeft: { en: 'Mark as left', hi: '' },
    peLeftReason: { en: 'Reason', hi: '' },
    peLeftNote: { en: 'Note', hi: '' },
    peLeftDay: { en: 'Last day', hi: '' },
    peLeftAsk: { en: 'Mark {name} as left?', hi: '' },
    peLeftSeat: { en: 'His seat on {reg} becomes empty for tonight.', hi: '' },
    peLeftNoSeat: { en: 'He is not on a bus tonight.', hi: '' },
    peLeftAlready: { en: 'Left', hi: '' },
    peLeftOn: { en: 'Left {date}', hi: '' },
    peRehire: { en: 'Take back again?', hi: '' },
    peRehireYes: { en: 'Yes', hi: '' },
    peRehireMaybe: { en: 'Maybe', hi: '' },
    peRehireNo: { en: 'No', hi: '' },
    peReasonLeft: { en: 'Left', hi: '' },
    peReasonDismissed: { en: 'Dismissed', hi: '' },
    peReasonRetired: { en: 'Retired', hi: '' },
    peReasonOther: { en: 'Other', hi: '' },

    peJoinName: { en: 'Name', hi: '' },
    peJoinRole: { en: 'Driver or conductor', hi: '' },
    peJoinPhone: { en: 'Phone', hi: '' },
    peJoinSave: { en: 'Save and add documents later', hi: '' },
    peNeedNamePhone: { en: 'A name and a phone number are needed.', hi: '' },
    peDupTitle: { en: 'Looks like somebody already on the roll', hi: '' },
    peDupOpen: { en: 'Open this person', hi: '' },
    peDupBack: { en: 'Bring back', hi: '' },
    peDupAnyway: { en: 'No, this is a different person — add anyway', hi: '' },

    /* `{crew}` and not `{n}`: `w()` fills `{n}` itself from the count argument
     * and empties it when there is none, so a named slot that collides with it
     * comes out blank. */
    pePinsMake: { en: 'Make PINs for this bus ({crew})', hi: '' },
    pePinsMaking: { en: 'Making PINs...', hi: '' },
    pePinsOnce: { en: 'Write these down now. They are shown once.', hi: '' },
    pePinsClose: { en: 'Close? These PINs cannot be shown again.', hi: '' },
    pePinsNone: { en: 'Every crew member on this bus already has a PIN.', hi: '' },
    pePinsFailed: { en: 'The PINs were not made. Try again.', hi: '' },
    pePinsNoCrew: { en: 'Nobody is on this bus', hi: '' },
    pePinsNoBuses: { en: 'No buses on this device', hi: '' },

    peStaff: { en: 'Staff logins', hi: '' },
    peStaffAdd: { en: 'Add a login', hi: '' },
    peStaffRole: { en: 'Role', hi: '' },
    peStaffName: { en: 'Name', hi: '' },
    peStaffPin: { en: 'PIN for this login', hi: '' },
    peStaffPinHint: { en: 'Four digits, no letters.', hi: '' },
    peStaffNoSelf: { en: 'You cannot delete your own login.', hi: '' },
    peStaffDelete: { en: 'Delete this login', hi: '' },
    peStaffAsk: { en: 'Delete {name}? They will not be able to sign in again.', hi: '' },
    peStaffNone: { en: 'No staff logins on this device', hi: '' },
    peRoleOwner: { en: 'Owner', hi: '' },
    peRoleSupervisor: { en: 'Supervisor', hi: '' },
    peRoleCrewmanager: { en: 'Crew manager', hi: '' },
    peRoleOffice: { en: 'Office', hi: '' },
    peRoleStore: { en: 'Storekeeper', hi: '' },
    peRoleMechanic: { en: 'Mechanic', hi: '' },
    peRoleDriver: { en: 'Driver', hi: 'ड्राइवर' },                 // FROM i18n-hi.js line 230 (roleDriver)
    peRoleConductor: { en: 'Conductor', hi: 'कंडक्टर' },            // FROM i18n-hi.js line 230 (roleConductor)

    peBack: { en: 'Crew', hi: '' },
    peSaving: { en: 'Saving...', hi: '' },
    peSaveFailed: { en: 'Not saved. Try again.', hi: '' },
    // Round 5 (audit D5, order item 3): each of these saves shows what it saved at once, and says so once.
    peCrewSaved: { en: 'Saved. {name} is on the crew list.', hi: 'सेव हो गया। {name} स्टाफ़ की सूची में हैं।' },
    peStaffSaved: { en: 'Saved. {name} can sign in now.', hi: 'सेव हो गया। {name} अब साइन इन कर सकते हैं।' },
    peChooseRole: { en: 'Choose the role', hi: 'भूमिका चुनिए' },
    peNeedsNet: { en: 'Needs a connection', hi: 'कनेक्शन चाहिए' },  // round 6b: FROM hindi/HINDI-WORDS.md
    // Round 8, item 8 (round8-old-app-features-ui.md section 8): the old app's New PIN and Rename, its words where it
    // had them (renameBtn and the rest, app.js and i18n-hi.js); "New PIN" and its sentences were English only there.
    peNewPin: { en: 'New PIN', hi: 'नया पिन' },  // NEW (me.js has mePinNew for one's own)
    pePinAsk: { en: 'Give {name} ({post}) a new PIN? Their current PIN stops working at once, and they are signed out on every phone.',
                hi: '{name} ({post}) को नया पिन दें? उनका अभी का पिन तुरंत बंद हो जाएगा, और वे हर फ़ोन से साइन आउट हो जाएँगे।' },  // NEW, the old app's English (draft Hindi)
    pePinFor: { en: 'New PIN for {name}', hi: '{name} का नया पिन' },  // NEW, the old app's
    pePinGive: { en: 'Give it to {name} now — it is not saved on this phone. Their old PIN no longer works.',
                 hi: '{name} को अभी दे दीजिए — यह इस फ़ोन पर सेव नहीं है। उनका पुराना पिन अब काम नहीं करेगा।' },  // NEW, the old app's English (draft Hindi)
    pePinDone: { en: 'Done', hi: 'हो गया' },  // NEW
    pePinRefused: { en: 'Not allowed to reset this account', hi: 'इस खाते का पिन बदलने की अनुमति नहीं' },  // NEW, the old app's English (draft Hindi)
    pePinFailed: { en: 'Could not reset — check you are online', hi: 'पिन नहीं बदला — इंटरनेट देखिए' },  // NEW, the old app's English (draft Hindi)
    peRename: { en: 'Rename', hi: 'नाम बदलें' },  // NEW, the old app's renameBtn
    peRenameTitle: { en: 'New name for this login', hi: 'इस लॉगिन का नया नाम' },  // NEW, the old app's renamePrompt
    peRenameNote: { en: 'The PIN does not change. If this is a different person, give them a New PIN as well.',
                    hi: 'पिन नहीं बदलता। अगर आदमी बदला है तो नया पिन भी दीजिए।' },  // NEW, the old app's renamePinNote
    peRenamed: { en: 'Renamed to {name}', hi: 'नाम बदला: {name}' },  // NEW, the old app's renamedOk and the name
    peRenameSame: { en: 'That is already the name', hi: 'यही नाम पहले से है' },  // NEW, the old app's renameSame
    peRenameNeed: { en: 'Type a name', hi: 'नाम लिखिए' },  // NEW, the old app's renameNeed
    peLoginHead: { en: 'Signing in', hi: 'साइन इन' },  // NEW (draft): the crew page's card for their login
    peLoginAs: { en: 'Signs in as {name}', hi: '{name} के नाम से साइन इन' },  // NEW (draft)
    peOffSince: { en: 'No connection since {time}.', hi: '' },
    /* AND THE SAME SENTENCE WITH NO TIME IN IT, because a phone that has never
     * sent anything has no "since". REV-FLOW F6 was `lastSyncAt` seeded to 0
     * rather than null, so the epoch rendered as a clock time and this read
     * "No connection since 05:30" on a device that had never synced. With the honest
     * null the one above would render with an empty slot instead — a dangling
     * sentence, which is the same defect wearing better manners — so there are
     * two words for the two facts. */
    peOffEver: { en: 'This phone has not sent anything yet.', hi: '' },
    peEmpty: { en: 'Nobody on the roll yet', hi: '' },
    peEmptyHint: { en: 'Add a person, or import the roster.', hi: '' },
    peEmptyLeft: { en: 'Nobody marked as left', hi: '' },
    peEmptyDocs: { en: 'Nobody with a document missing', hi: '' },
    peError: { en: 'Could not read the crew list', hi: '' },
    peCardFailed: { en: 'This part could not be drawn.', hi: '' },
    peGone: { en: 'That person is not on this device', hi: '' },

    /* Round 9, item 3 (round9-change-and-refuse-ui.md section 3): a crew member's record changed again, the old app's
     * sheets. Its words with its Hindi (i18n-hi.js, the cb* keys named beside each); a sentence the old app said in
     * English only, or did not say, has a draft (NEW, draft), listed in the round's note. */
    peEditDetails: { en: 'Edit details', hi: 'जानकारी बदलें' },                       // FROM i18n-hi.js (cbEditDetails)
    peArchive: { en: 'Archive this record', hi: 'रिकॉर्ड पुराना करें' },               // FROM i18n-hi.js (cbArchiveBtn)
    peRestore: { en: 'Bring back', hi: 'वापस लाएं' },                                  // FROM i18n-hi.js (cbRestoreBtn)
    peFullName: { en: 'Full name', hi: 'पूरा नाम' },                                   // FROM i18n-hi.js (cbFullName)
    pePhoneField: { en: 'Phone', hi: 'फ़ोन' },                                         // FROM i18n-hi.js (cbPhone)
    peAltPhoneField: { en: 'Alternate phone', hi: 'दूसरा फ़ोन' },                      // FROM i18n-hi.js (cbAltPhone)
    peJoinDate: { en: 'Joining date', hi: 'भर्ती की तारीख़' },                          // FROM i18n-hi.js (cbJoinDate)
    peDob: { en: 'Date of birth', hi: 'जन्म तारीख़' },                                 // FROM i18n-hi.js (cbDob)
    peAddress: { en: 'Address (village / town)', hi: 'पता (गाँव / शहर)' },             // FROM i18n-hi.js (cbAddress)
    peBlood: { en: 'Blood group', hi: 'ब्लड ग्रुप' },                                  // FROM i18n-hi.js (cbBlood)
    peSalaryField: { en: 'Monthly salary ₹', hi: 'महीने की तनख्वाह ₹' },               // FROM i18n-hi.js (cbSalary)
    peEmgName: { en: 'Emergency contact', hi: 'आपात संपर्क' },                         // FROM i18n-hi.js (cbEmgName)
    peEmgPhone: { en: 'Their phone', hi: 'उनका फ़ोन' },                                // FROM i18n-hi.js (cbEmgPhone)
    peEmgRel: { en: 'Relation', hi: 'रिश्ता' },                                         // FROM i18n-hi.js (cbEmgRel)
    peRefName: { en: 'Reference (who vouches)', hi: 'सिफ़ारिश (कौन जानता है)' },        // FROM i18n-hi.js (cbRefName)
    peRefPhone: { en: 'Reference phone', hi: 'सिफ़ारिश का फ़ोन' },                     // FROM i18n-hi.js (cbRefPhone)
    peSave: { en: 'Save', hi: 'सेव' },                                                  // FROM i18n-hi.js (save)
    peNeedNameNotEmpty: { en: 'Name cannot be empty', hi: 'नाम खाली नहीं हो सकता' },   // FROM i18n-hi.js (cbNeedNameNotEmpty)
    peDupPhoneOn: { en: 'That phone is already on:', hi: 'यह फ़ोन पहले से इन पर है:' }, // FROM i18n-hi.js (cbDupPhoneOn)
    peSaveAnyway: { en: 'Save anyway?', hi: 'फिर भी सेव करें?' },                       // FROM i18n-hi.js (cbSaveAnyway)
    peDetailsSaved: { en: 'Details saved', hi: 'जानकारी सेव हुई' },                     // FROM i18n-hi.js (cbSaved)
    peArchivedToast: { en: '{name} archived — still searchable', hi: '{name} पुराना कर दिया — खोजने पर मिलेगा' },  // FROM i18n-hi.js (cbArchivedToast)
    peRestoredToast: { en: '{name} is back on the roster', hi: '{name} दोबारा काम पर' },  // FROM i18n-hi.js (cbRestoredToast)
    peArchiveLogin: { en: 'His login stops until he is brought back.', hi: 'वापस लाए जाने तक उसका लॉगिन बंद रहेगा।' },  // NEW (draft)
    peArchiveAsk: { en: '{name} still has: {open}. Archiving takes him off every working list — settle this first, or it stays open with nobody watching it. Archive anyway?',
                    hi: '{name} के नाम अभी यह बाकी है: {open}। पुराना करने पर वह हर काम की सूची से हट जाएगा — पहले इसे निपटाइए, वरना यह खुला रहेगा और कोई नहीं देखेगा। फिर भी पुराना करें?' },  // NEW (draft): the old app's, English only
    peOpenTrip: { en: 'an open trip — {allowance} allowance, {spent} spent, not closed', hi: 'एक खुली ट्रिप — {allowance} भत्ता, {spent} खर्च, बंद नहीं' },  // NEW (draft)
    peOpenJobs: { en: { one: '1 job card still assigned', other: '{n} job cards still assigned' },
                  hi: { one: '1 जॉब कार्ड अभी उसके नाम', other: '{n} जॉब कार्ड अभी उसके नाम' } },  // NEW (draft)
    peSeatD1: { en: 'Driver 1', hi: 'ड्राइवर 1' },                                      // FROM i18n-hi.js (asDriverN), as Duty's dtSeatDriver1
    peSeatD2: { en: 'Driver 2', hi: 'ड्राइवर 2' },                                      // FROM i18n-hi.js (asDriverN)
    peSeatCon: { en: 'Conductor', hi: 'कंडक्टर' },                                      // FROM i18n-hi.js (roleConductor)
    peRestoreSeatAsk: { en: '{seat} on {bus} is {other}\'s now. Bring {name} back to it? {other} comes off it.',
                        hi: '{bus} पर {seat} अब {other} की है। {name} को वापस उस पर लाएं? {other} उससे हट जाएगा।' },  // NEW (draft)
    peJoinSeatAsk: { en: '{seat} on {bus} is {other}\'s now. Put {name} in it? {other} comes off it.',
                     hi: '{bus} पर {seat} अब {other} की है। {name} को उस पर रखें? {other} उससे हट जाएगा।' },  // NEW (draft)
    peNumberOf: { en: '{doc} number', hi: '{doc} नंबर' },                               // FROM i18n-hi.js (cbNumberWord)
    peEnterIt: { en: 'Type it in', hi: 'डालें' },                                       // FROM i18n-hi.js (cbEnterOrScan, without the scan)
    peExpiryDate: { en: 'Expiry date', hi: 'खत्म होने की तारीख़' },                     // FROM i18n-hi.js (cbExpiryDate)
    peChange: { en: 'Change', hi: 'बदलें' },                                            // FROM i18n-hi.js (cbChangeWord)
    peDocNeedPhoto: { en: 'Take a photo of the document', hi: 'कागज़ की फोटो लें' },   // FROM i18n-hi.js (cbDocNeedPhoto)
    peSaveDoc: { en: 'Save document', hi: 'कागज़ सेव करें' },                          // FROM i18n-hi.js (cbSaveDoc)
    peDocSaved: { en: 'Document saved', hi: 'कागज़ सेव हुआ' },                          // FROM i18n-hi.js (cbDocSaved)
    peNewJoining: { en: 'New joining', hi: 'नई भर्ती' },                                // FROM i18n-hi.js (cbNewJoining)
    peAddToBank: { en: 'Add to the bank', hi: 'रजिस्टर में जोड़ें' },                   // FROM i18n-hi.js (cbAddBtn)
    peDocsLater: { en: 'Document photos (licence, Aadhaar, police verification) are added afterwards from his Documents screen.',
                   hi: 'कागज़ों की फोटो (लाइसेंस, आधार, पुलिस वेरिफिकेशन) बाद में उसकी कागज़ात स्क्रीन से जोड़ें।' },  // FROM i18n-hi.js (cbDocsLater)
    peNeedName: { en: 'Enter his name', hi: 'उसका नाम डालें' },                         // FROM i18n-hi.js (cbNeedName)
    peNeedPhone10: { en: 'Enter a 10-digit phone number', hi: '10 अंकों का फ़ोन नंबर डालें' },  // FROM i18n-hi.js (cbNeedPhone)
    peNeedLicence: { en: 'A driver needs a licence number', hi: 'ड्राइवर का लाइसेंस नंबर ज़रूरी है' },  // FROM i18n-hi.js (cbNeedLicence)
    peNeedAadhaar12: { en: 'Aadhaar must be 12 digits', hi: 'आधार 12 अंकों का होना चाहिए' },  // FROM i18n-hi.js (cbNeedAadhaar12)
    peLicenceNo: { en: 'Licence no.', hi: 'लाइसेंस नंबर' },                             // FROM i18n-hi.js (cbLicenceNo)
    peLicenceExp: { en: 'Licence expiry', hi: 'लाइसेंस वैधता' },                       // FROM i18n-hi.js (cbLicenceExp)
    peAadhaarNo: { en: 'Aadhaar no.', hi: 'आधार नंबर' },                                // FROM i18n-hi.js (cbAadhaarNo)
    peAssignBus: { en: 'Assign to bus', hi: 'बस दें' },                                 // FROM i18n-hi.js (cbAssignBus)
    peUnassigned: { en: '— unassigned —', hi: '— कोई बस नहीं —' },                      // FROM i18n-hi.js (cbUnassigned)
    peTakePhoto: { en: 'Take his photo', hi: 'फोटो लें' },                              // FROM i18n-hi.js (cbTakePhoto)
    peEmgHint: { en: 'Who do we call if something happens to him on the road?', hi: 'रास्ते में कुछ हो जाए तो किसे फ़ोन करें?' },  // FROM i18n-hi.js (cbEmgHint)
    peNamePh: { en: 'e.g. Ramesh Kumar', hi: 'जैसे रमेश कुमार' },                       // FROM i18n-hi.js (cbNamePh)
    pePh10: { en: '10 digits', hi: '10 अंक' },                                          // FROM i18n-hi.js (cbPh10)
    pePh12: { en: '12 digits', hi: '12 अंक' },                                          // FROM i18n-hi.js (cbPh12)
    peRelPh: { en: 'e.g. brother, wife', hi: 'जैसे भाई, पत्नी' },                       // FROM i18n-hi.js (cbRelPh)
  };

  var registered = false;
  function register() {
    if (registered || !root.W || typeof root.W.register !== 'function') return;
    root.W.register(WORDS);
    registered = true;
  }

  function put(s, vals) {
    return String(s).replace(/\{([A-Za-z0-9]+)\}/g, function (all, k) {
      return vals && has(vals, k) ? String(vals[k]) : '';
    });
  }

  /* `w()` throws on an id nobody registered, which is the whole point of the
   * table — but one thrown word must cost a word and not the screen, so every
   * call falls back to the English beside the id. The id itself is never
   * swallowed: test_v2_words.js is what makes a missing one loud at build time.
   */
  function say(id, vals, n) {
    register();
    /* A count named in the values is the count (round 9): w() takes the count as its second argument and strips a
     * {n} it was not given, so "Show {n} more" read "Show  more" wherever the count came in the values, as the job
     * card's say() already knew (measured: evidence/round9/tools/countword9.js in the audit's folder). */
    if ((n === undefined || n === null) && vals && vals.n !== undefined) n = vals.n;
    var s = null;
    if (registered && typeof root.w === 'function') {
      try { s = root.w(id, n); } catch (e) { s = null; }
    }
    if (s == null || s === '') {
      var e2 = WORDS[id] && WORDS[id].en;
      if (e2 == null) return '';
      s = typeof e2 === 'string' ? e2 : (n === 1 ? (e2.one || e2.other) : (e2.other || e2.one));
      if (n !== undefined && n !== null) s = String(s).replace(/\{n\}/g, String(n));
    }
    return vals ? put(s, vals) : s;
  }

  /* ---------- the primitives, each absent-safe --------------------------- */

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* Every dependency resolved at CALL time, never captured at load — the idiom
   * of router.js, night.js and shell.js, and what makes index.html's order a
   * dependency order rather than a load-time coupling. */
  function caps() { return (root && root.Caps) || null; }
  function router() { return (root && root.Router) || null; }
  function shell() { return (root && root.Shell) || null; }
  function sync() { return (root && root.Sync) || null; }
  function cacheMod() { return (root && root.Cache) || null; }
  function db() { return (root && root.DB) || null; }
  function fmtOf() { return (root && root.fmt) || null; }
  function overlay() { return (root && root.V2) || null; }
  function doc() { return (root && root.document) || null; }

  function draw(name, size) {
    return typeof root.icon === 'function' ? root.icon(name, { size: size }) : '';
  }

  function fig(v, o) { return typeof root.figure === 'function' ? root.figure(v, o) : ''; }

  function empty(text, mark, hint) {
    return typeof root.emptyState === 'function'
      ? root.emptyState(text, { icon: mark, hint: hint })
      : '<p>' + esc(text) + '</p>';
  }

  function skel(n) { return typeof root.skeleton === 'function' ? root.skeleton(n) : ''; }

  function offState() {
    return typeof root.offlineState === 'function' ? root.offlineState() : '';
  }

  /* ONE retry function, hoisted, not a fresh closure per render: ui/states.js
   * keys its retry handlers by function identity and caps the list at 200, so a
   * new arrow per redraw would add an entry on every sync tick. */
  function redraw() {
    var s = shell();
    if (s && s.mount) s.mount(ID, paramsNow());
  }

  function errState(text) {
    return typeof root.errorState === 'function' ? root.errorState(text, redraw)
      : '<p>' + esc(text) + '</p>';
  }

  function card(heading, body, cls) {
    return '<div class="card' + (cls ? ' ' + cls : '') + '">'
      + (heading ? '<h3>' + esc(heading) + '</h3>' : '') + body + '</div>';
  }

  // A fact. A .drow is not a .v2row and has no two-line rule, which is why the
  // facts can carry a figure.
  function drow(mark, label, value) {
    return '<div class="drow"><span class="drow-i">' + draw(mark, DMARK) + '</span>'
      + '<span class="drow-l">' + esc(label) + '</span>'
      + '<span class="drow-v">' + (value == null ? '' : value) + '</span></div>';
  }

  function badge(kind, mark, text) {
    return '<span class="badge badge-' + kind + '">' + draw(mark, 14) + ' ' + esc(text) + '</span>';
  }

  function btn(act, label, cls, data) {
    var extra = '';
    if (data) {
      var k;
      for (k in data) if (has(data, k) && data[k] != null) extra += ' data-' + k + '="' + esc(data[k]) + '"';
    }
    return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + esc(act) + '"'
      + extra + '>' + esc(label) + '</button>';
  }

  /* ---------- reading the model ------------------------------------------ */

  function rows(m, store) {
    var c = (m && m.cache) || {};
    return has(c, store) ? c[store] : undefined;
  }

  function list(m, store) {
    var v = rows(m, store);
    return v === undefined ? [] : (v || []);
  }

  /* THE SERVER'S CREW ANSWER (round 6b): handed in by a check as `m.crewRv`, else what the page holds (v2/crewrv.js),
   * for a login that reads crew performance. { state, body, at }; never IndexedDB. */
  function crewRvMod() {
    var C = root.CrewRv;
    return C && typeof C.personOf === 'function' ? C : null;
  }
  /* Asked from the draw, not from `mount()`: the frame draws again on every background redraw and mounts once per
   * visit. `ensure()` asks the server (never IndexedDB) only when nothing is held, it is a minute old, or a connection
   * is back. */
  function rvOf(m) {
    if (m && m.crewRv !== undefined) return m.crewRv;
    var C = crewRvMod();
    if (!C || !can(m, 'crewPerf') || typeof C.ensure !== 'function') return null;
    try { return C.ensure(); } catch (e) { return null; }
  }
  // Retry on the reviews card: ask the server again (not the stores), and draw the skeleton while it is out.
  function askAgain() {
    var C = crewRvMod();
    if (C && typeof C.get === 'function') C.get(true);
    redraw();
  }

  /* A crew member's face where this device holds one (round 6b, item 4; ui/photos.js, the old app's crewFace): the
   * joining photo, else the Photograph document -- that one only for a login that may see the documents (rule 1). The
   * server does not send `docs` to the others anyway; this keeps the screen's rule and the server's one rule. */
  function face(m, d, px) {
    if (!d || typeof root.faceHtml !== 'function') return '';
    return root.faceHtml(canDocs(m, d) ? d : { photo: d.photo }, px);
  }

  /* Not loaded yet. `undefined` is the only honest "we have not read it": a
   * failed read leaves `[]` (cache.js), and `[]` means "I asked, and there are
   * none". The whole score depends on telling those two apart. */
  function unread(v) { return v === undefined; }

  function user(m) { return (m && m.user) || null; }

  function can(m, cap) {
    var c = caps();
    return !!(c && c.can && c.can(m && m.role, cap));
  }

  function byId(arr, id) {
    for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return arr[i];
    return null;
  }

  function live(arr) {
    var out = [], i;
    for (i = 0; i < arr.length; i++) if (arr[i] && !arr[i]._deleted) out.push(arr[i]);
    return out;
  }

  function crewRoleOf(d) { return d && d.crewRole === 'conductor' ? 'conductor' : 'driver'; }

  function regOf(m, busId) {
    var b = byId(list(m, 'buses'), busId);
    return b ? String(b.regNo || b.id) : '';
  }

  function nameOfUser(m, id) {
    var u = byId(list(m, 'users'), id);
    return u ? String(u.name || u.id) : '';
  }

  /* The reader's own crew-bank record, by the same rule the server uses
   * (`_crew_record_for`: `drivers.userId` === the token's user). This is one
   * half of both rule 1 ("or self") and rule 2 ("never its subject"), so it has
   * exactly one definition. */
  function myCrew(m) {
    var u = user(m);
    var all = list(m, 'drivers');
    if (!u) return null;
    for (var i = 0; i < all.length; i++) if (all[i] && all[i].userId === u.id) return all[i];
    return null;
  }

  /* RULE 1, AND IT IS PER RECORD. v1 needed `canDriverDocs(id)` for exactly
   * this reason: a flat route check cannot say "or self", and that is how a
   * driver came to be holding another driver's licence.
   *
   * Everything in §2.5's single block is behind this one predicate — `docs`,
   * `license`, `dob`, `address`, `bloodGroup`, `phone`, `altPhone` — and so are
   * the four fields of rule 4, because a screen that hides the licence and
   * shows the emergency number has not hidden anything. */
  function canDocs(m, person) {
    if (!person) return false;
    if (can(m, 'manageDrivers')) return true;
    var u = user(m);
    return !!(u && person.userId && person.userId === u.id);
  }

  /* RULE 2. `crewNote` opens the log, and the SUBJECT closes it: the person on
   * screen being the reader's own crew record is the one case where holding the
   * capability is not enough. The server denies by role, which is a different
   * question (stage-3 §7.7). */
  function canLog(m, person) {
    if (!person || !can(m, 'crewNote')) return false;
    var mine = myCrew(m);
    return !(mine && mine.id === person.id);
  }

  // RULE 3. One call site, one constant; see the header.
  function canSalary(m) { return can(m, SALARY_GATE); }

  function canCoach(m, person) {
    if (!canLog(m, person)) return false;          // the subject rule applies here too
    return DECIDERS.indexOf(String(m && m.role)) !== -1;
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function clock(ms) {
    if (ms == null) return null;
    var d = new Date(Number(ms));
    if (d.getTime() !== d.getTime()) return null;
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* A date as digits, and deliberately not "14 Mar 2024". §2.12's copy table
   * spells the month, which would need twelve month names in both languages —
   * and the Hindi for them is nowhere in i18n-hi.js, so it would be twelve
   * guesses on a screen where a guessed word is a word nobody is told is
   * missing. Digits read the same in both languages. Flagged in this slice's
   * report. */
  function dateWords(ms) {
    if (ms == null || ms === '') return null;
    var d = new Date(Number(ms));
    if (d.getTime() !== d.getTime()) return null;
    return pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear();
  }

  // Whole days from now to a date string, negative once it has passed.
  /* An expiry is a date ("2026-12-01") or, as the old app stores it, a number of milliseconds (app.js:11356,
   * `entry.expiry = new Date(...).getTime()`). Date.parse of a number gives nothing, so no document entered in the
   * old app ever warned (round 6, item 5; REPORT.md E9). */
  function whenOf(date) {
    if (typeof date === 'number') return isFinite(date) ? date : null;
    var str = String(date);
    if (/^\d{10,}$/.test(str)) return Number(str);
    var t = Date.parse(str);
    return t === t ? t : null;
  }
  function daysLeft(date) {
    if (!date) return null;
    var t = whenOf(date);
    if (t === null) return null;
    return Math.ceil((t - Date.now()) / DAY_MS);
  }

  /* AADHAAR IS SHOWN MASKED, as the old app shows it (maskAadhaar, app.js:1858-1862): the last four digits, enough to
   * tell two people apart. The owner and the supervisor may show one number in full at a time, on a press (round 6,
   * item 5; REPORT.md E10: this list printed 207 people's numbers whole). */
  function maskAadhaar(n) {
    var dg = String(n || '').replace(/\D/g, '');
    return dg.length < 5 ? '' : 'XXXX XXXX ' + dg.slice(-4);
  }
  /* SHOWN FOR ONE OPENING, BY ONE LOGIN (round 6 returned, point 2). The old app opens a stored Aadhaar masked every
   * time (sheetDriverDoc, app.js: "A stored Aadhaar opens masked"). A number shown whole stayed whole here: after the
   * person was opened again, and for the next login on the same page, who was offered no button to hide it. So the
   * press remembers who made it and which opening it was (the history entry the tab stands on: a new one each time a
   * person is opened); another opening, another person, another screen, a sign-out or another login mask it again, and
   * a login that may not show the number never sees it whole, whatever an earlier login did on this page. Who may
   * show it is unchanged (the owner and the supervisor; the old app also lets the crew manager: the owner's question). */
  var shownFull = null;            // { key: '<person id>|<document key>', user: '<login id>', at: '<this opening>' } or null
  var openings = 0;                // a person opened, when there is no history to tell one opening from another
  function mayReveal(m) { var r = String(m && m.role); return r === 'owner' || r === 'supervisor'; }
  function openingNow() {
    var H = root.GsHistory, k = H && typeof H.arrival === 'function' ? H.arrival() : null;
    return k !== null && k !== undefined ? 'h' + k : 'o' + openings;
  }
  function shownWhole(m, key) {
    var u = user(m);
    return !!(shownFull && shownFull.key === key && mayReveal(m) && u && shownFull.user === String(u.id)
              && shownFull.at === openingNow());
  }
  function toggleNum(el) {
    var k = el.getAttribute('data-key') || '', m = model(), u = user(m);
    if (!mayReveal(m) || !u) return;
    shownFull = shownWhole(m, k) ? null : { key: k, user: String(u.id), at: openingNow() };
    redraw();
  }

  function group(n) {
    var f = fmtOf();
    if (!f || typeof n !== 'number' || !isFinite(n)) return null;
    return f.groupIndian(n);
  }

  // A whole count, grouped the Indian way. The RAW value goes to figure() with
  // a `format`: formatting first is how "we do not know" becomes "it is zero".
  function count(n) {
    var f = fmtOf();
    return fig(n, f ? { format: f.groupIndian } : null);
  }

  function lastSyncAt() {
    var s = sync();
    if (!s || typeof s.info !== 'function') return null;
    try { var i = s.info(); return i && i.lastSyncAt ? i.lastSyncAt : null; } catch (e) { return null; }
  }

  // The server's own last refusal, in its own words. Not a message to show: the
  // one bit this screen needs is whether the last read failed at all.
  function syncError() {
    var s = sync();
    if (!s || typeof s.info !== 'function') return false;
    try { var i = s.info(); return !!(i && i.lastError); } catch (e) { return false; }
  }

  /* ---------- THE SCORE (§2.3) ------------------------------------------- */

  /* THE CREW<->REVIEW ATTRIBUTION, AND WHY THERE IS STILL NO `People.crewIndex`.
   *
   *   1. `rbreviews` CARRIES NO `crewId`. A review names a route and a PNR. The attribution is the seven-store trace
   *      in `crew_trace.py`: review -> service (`rbservices.routeIds`) -> that night's departure -> three independent
   *      answers for the bus (`gatechecks`, `rbassign`, `itslookup`) -> the bus -> the crew on it at that time
   *      (`dutylog`), with `rbalias` adding a confirmed redBus name. A disagreement between the sources is shown,
   *      never averaged.
   *   2. THE STORES DO NOT REACH THE SAME LOGINS. `itslookup` reaches the owner and the supervisor only, and the
   *      office holds `dutylog` and `gatechecks` only through the old app's compatibility rows
   *      (`v2_perms.V1_COMPAT_READ`, which go at the cutover). A device-side index would resolve a different set of
   *      reviews on a crew manager's phone than on the owner's -- one number, several answers, the five-bases defect
   *      (`01 §5.2`) arriving in the screen that exists to end it.
   *
   * SO THE SERVER ANSWERS, ONCE (round 6b; this was the first of the two ways this comment named): GET
   * /crew/reviews, `index_by_crew`'s own trace, worked out on the server for every login that reads crew performance
   * and the same for all of them, held in the page's memory by v2/crewrv.js. This screen draws the reviews part of
   * the score and "Their reviews" from it (`rvPart`, `reviewsCard`), Today draws "Needs a talk" from it and Reviews
   * draws who each review is about, so one person's count is one number on all three. */
  var SCORE_STORES = ['incidents', 'gpsevents', 'attendance', 'drivers', 'buses'];
  var scoreMemo = { key: null, map: null };
  var stats = { scoreBuilds: 0 };

  /* Built ONCE PER CONTENT SIGNATURE, never per render and never per row. v1's
   * `driverOverall` runs for all 110 crew and re-read forty thousand GPS rows
   * on each check — 200 ms of the same work, measured. The signature comes from
   * the write path (`Cache.sig`), not from reading the content. */
  function scoreSig(m) {
    /* `Cache.sig` answers "has this store changed?" from the device's own write
     * path, which is the cheap half. But it reads the GLOBAL cache, and what is
     * blended is whatever cache the MODEL was handed — so the model's own store
     * shape goes into the key too. Without it a render from a different cache
     * than the session holds would be answered from the previous one's memo,
     * which is a stale score drawn as a current one. The lengths are O(1) per
     * store; nothing here walks a row. */
    var parts = [], i;
    for (i = 0; i < SCORE_STORES.length; i++) {
      var v = rows(m, SCORE_STORES[i]);
      parts.push(v === undefined ? 'u' : String(v.length));
    }
    var C = cacheMod();
    if (C && C.sigOf) {
      try { parts.push(C.sigOf.apply(null, SCORE_STORES)); } catch (e) { /* the lengths stand */ }
    }
    // And the server's crew answer the reviews part reads (round 6b): a new answer is a new score.
    var rv = rvOf(m);
    parts.push('rv:' + (rv ? String(rv.state) + ':' + String(rv.at || 0) : 'none'));
    return parts.join('|');
  }

  function scoreIndex(m) {
    var key = scoreSig(m) + '|' + String(m && m.role);
    if (scoreMemo.key === key && scoreMemo.map) return scoreMemo.map;
    scoreMemo.key = key;
    scoreMemo.map = buildScores(m);
    stats.scoreBuilds++;
    return scoreMemo.map;
  }

  /* A part is {label, value, format, unit, line, reason}. `value` null with a
   * `reason` is a part that could not be read — drawn as the dash with its
   * reason beside it, and left out of the blend. `sub` is the part's own 0..100
   * reading; the score is the mean of the parts that have one, which is the
   * most obvious decomposable blend and is what lets the card say "worked out
   * from 3 of 4 parts". §2.3 gives the parts and how they are shown and does not
   * give the arithmetic; flagged in this slice's report. */
  function buildScores(m) {
    var crew = live(list(m, 'drivers'));
    var since = Date.now() - SCORE_DAYS * DAY_MS;
    var incStore = rows(m, 'incidents');
    var gpsStore = rows(m, 'gpsevents');
    var attStore = rows(m, 'attendance');
    var incBy = groupIncidents(incStore, since);
    var gpsByReg = groupGps(gpsStore, since);
    var attBy = groupAttendance(attStore, since);
    var map = {};
    for (var i = 0; i < crew.length; i++) {
      map[crew[i].id] = oneScore(m, crew[i], incBy, gpsByReg, attBy, incStore, gpsStore, attStore);
    }
    return map;
  }

  function groupIncidents(store, since) {
    var by = {};
    if (unread(store)) return by;
    for (var i = 0; i < store.length; i++) {
      var r = store[i];
      if (!r || r._deleted || !r.driverId) continue;
      if ((Number(r.at) || 0) < since) continue;
      if (!by[r.driverId]) by[r.driverId] = [];
      by[r.driverId].push(r);
    }
    return by;
  }

  function normReg(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }

  /* Grouped once, by registration, exactly as v1 learned to: per-driver
   * normalising of every GPS row was 4.4 million string rewrites and 808 ms on
   * a fleet-sized device. */
  function groupGps(store, since) {
    var by = {};
    if (unread(store)) return by;
    for (var i = 0; i < store.length; i++) {
      var e = store[i];
      if (!e || e._deleted) continue;
      if ((Number(e.at) || 0) < since) continue;
      var k = normReg(e.reg);
      if (!by[k]) by[k] = [];
      by[k].push(e);
    }
    return by;
  }

  function groupAttendance(store, since) {
    var by = {};
    if (unread(store)) return by;
    for (var i = 0; i < store.length; i++) {
      var a = store[i];
      if (!a || a._deleted || !a.userId || a.type !== 'in') continue;
      if ((Number(a.at) || 0) < since) continue;
      if (!by[a.userId]) by[a.userId] = { days: 0, late: 0 };
      by[a.userId].days++;
      if (a.late) by[a.userId].late++;
    }
    return by;
  }

  /* THE REVIEWS PART (round 6b, item 4). The server's answer for this person: "{counted} reviews count, average
   * {avg}", and the passenger score, (average - 1) / 4 x 100, as its 0 to 100 reading -- the old app's `overallFrom`,
   * worked out once on the server. Fewer than 10 that count is no reading (the old app's RV_MIN_SAMPLE), so the part
   * is the dash with that reason and the score says how many parts it came from. With no answer yet, or none to be
   * had, the dash says which. */
  function rvPart(m, d) {
    var rv = rvOf(m), C = crewRvMod();
    var p = rv && rv.body && C ? C.personOf(rv.body, d.id) : null;
    var part = { mark: 'star', label: say('pePartRv') };
    if (!p) {
      part.value = null;
      part.reason = say(rv && rv.state === 'offline' ? 'peNeedsNet' : (rv && rv.state === 'failed' ? 'peRvFailed' : 'peRvAsking'));
      return part;
    }
    if (typeof p.score !== 'number' || !isFinite(p.score)) {
      part.value = null;
      part.reason = say('peRvFew', null, p.counted || 0);
      return part;
    }
    part.value = p.score;
    part.line = say('peRvLine', { avg: typeof p.avg === 'number' ? p.avg.toFixed(1) : '' }, p.counted);
    part.sub = p.score;
    return part;
  }

  function oneScore(m, d, incBy, gpsByReg, attBy, incStore, gpsStore, attStore) {
    var f = fmtOf();
    var parts = [];

    // 1. Passenger reviews, from the server's answer (round 6b, item 4): the figures Today and Reviews draw too.
    parts.push(rvPart(m, d));

    // 2. Incidents.
    var incs = incBy[d.id] || [];
    var pen = 0, cost = 0, i;
    for (i = 0; i < incs.length; i++) {
      pen += (INCIDENT[incs[i].type] || INCIDENT.other).pen;
      cost += Number(incs[i].cost) || 0;
    }
    if (unread(incStore)) {
      parts.push({ mark: 'warn', label: say('pePartInc'), value: null, reason: say('peNoInc') });
    } else {
      parts.push({ mark: 'warn', label: say('pePartInc'), value: incs.length,
                   format: f ? f.groupIndian : null,
                   line: say('peIncCost', { cost: group(cost) }, incs.length),
                   sub: Math.max(0, 100 - pen) });
    }

    // 3. Attendance. No defaulted denominator: zero days read is not "never
    // late", it is no reading, so the part is the dash and leaves the blend.
    var att = attBy[(d.userId || '')] || null;
    if (!att || !att.days) {
      parts.push({ mark: 'clock', label: say('pePartAtt'), value: null, reason: say('peNoAtt') });
    } else {
      parts.push({ mark: 'clock', label: say('pePartAtt'), value: att.late,
                   format: f ? f.groupIndian : null,
                   line: say('peAttLate', { late: att.late, days: att.days }),
                   sub: Math.round(100 * (1 - att.late / att.days)) });
    }

    /* 4. Safety events, from the live GPS of the bus they are on — and only for
     * a DRIVER, never a conductor: they are the ones driving (v1's own rule in
     * `driverScore`). §2.3 reads them "for the buses they drove (dutylog)",
     * which would be a dated walk of a store `office` is not sent; the current
     * seat is v1's rule transcribed, and the difference is flagged in this
     * slice's report.
     *
     * `gpsevents` reaches owner and supervisor only (`02 §5.1`), so for a crew
     * manager and the office this is the dash with its reason — which §2.3
     * names word for word. */
    if (unread(gpsStore)) {
      parts.push({ mark: 'bad', label: say('pePartGps'), value: null, reason: say('peNoGps') });
    } else if (crewRoleOf(d) !== 'driver' || !d.busId) {
      parts.push({ mark: 'bad', label: say('pePartGps'), value: 0, format: f ? f.groupIndian : null,
                   line: say('peGpsLine', { over: 0, harsh: 0 }), sub: 100 });
    } else {
      var evs = gpsByReg[normReg(regOf(m, d.busId))] || [];
      var gp = 0, over = 0, harsh = 0;
      for (i = 0; i < evs.length; i++) {
        gp += GPS_PEN[evs[i].type] || 0;
        if (evs[i].type === 'overspeed') over++;
        if (evs[i].type === 'harshbrake') harsh++;
      }
      parts.push({ mark: 'bad', label: say('pePartGps'), value: evs.length,
                   format: f ? f.groupIndian : null,
                   line: say('peGpsLine', { over: over, harsh: harsh }),
                   sub: Math.max(0, 100 - Math.min(GPS_PEN_CAP, gp)) });
    }

    var sum = 0, known = 0;
    for (i = 0; i < parts.length; i++) {
      if (typeof parts[i].sub === 'number') { sum += parts[i].sub; known++; }
    }
    return { id: d.id, parts: parts, known: known, total: parts.length,
             score: known ? Math.round(sum / known) : null,
             incidents: incs.length };
  }

  /* ---------- the crew list ---------------------------------------------- */

  var TABS = ['crew', 'staff', 'pins'];
  /* ARCHIVED IS NOT CURRENT CREW (round 6, item 4; REPORT.md E3). The old app has three states, active, archived and
   * left (`crewStatusOf`, app.js:1746): archived is old paperwork being replaced, not a departure, and "drops out of
   * every working list" -- shown only under its own filter (`crewMatchesFilter`, app.js:11390-11394). The garage has
   * 92 such records; this list showed them all as current crew. */
  var VIEWS = ['worst', 'docs', 'left', 'archived'];
  // Local, never a route: a back press must leave the screen, not walk back
  // through filters.
  var tab = 'crew';
  var view = 'worst';
  /* PAST THE CAP, THE REST ARE A PRESS AWAY (round 9, item 5), under the list and under what the box found: each
   * press draws CREW_CAP more; another view, or other words in the box, start again at the first 200. */
  var crewLimit = CREW_CAP;

  function tabsFor(m) {
    var out = ['crew'];
    if (can(m, 'manageStaff')) out.push('staff');
    if (can(m, 'manageCrewLogins')) out.push('pins');
    return out;
  }

  function viewsFor(m) {
    /* The "Documents missing" filter is a DOCUMENT question, so it is absent
     * for a login that may not hold documents — and for that login the server
     * strips `docs` anyway, so a count drawn there could never reach zero
     * ([E] `5eb8c6e`, "110 of 110 missing documents"). */
    return can(m, 'manageDrivers') ? VIEWS : ['worst', 'left', 'archived'];
  }

  function setTab(id) {
    if (TABS.indexOf(String(id)) >= 0) tab = String(id);
    return tab;
  }

  function setView(id) {
    if (VIEWS.indexOf(String(id)) >= 0 && view !== String(id)) crewLimit = CREW_CAP;
    if (VIEWS.indexOf(String(id)) >= 0) view = String(id);
    return view;
  }

  function docsMissing(d) {
    var held = (d && d.docs) || {};
    for (var i = 0; i < DOCS.length; i++) {
      var cur = held[DOCS[i].key];
      if (!cur || (!cur.photo && !cur.number)) return true;
    }
    return false;
  }

  function licenceClause(m, d) {
    // A document field, so it is behind rule 1 like every other one.
    if (!canDocs(m, d)) return null;
    var cur = ((d.docs || {}).license) || null;
    if (!cur || !cur.expiry) return null;
    var left = daysLeft(cur.expiry);
    if (left == null) return null;
    if (left < 0) return say('peLicGone');
    if (left > SOON_DAYS) return null;
    return say('peLicIn', { d: left });
  }

  function rowSub(m, d, sc) {
    var bits = [];
    /* The licence warning first (round 6, item 5): in the list beside an open person the line is cut at its end, and
     * "licence expires in 10 days" was the part cut (the real-browser check, at the desk width). */
    var lic = licenceClause(m, d);
    if (lic) bits.push(lic);
    bits.push(say('peSubScore', { score: sc && sc.score != null ? sc.score : '—' }));
    if (sc) bits.push(say('peIncN', null, sc.incidents));
    /* A joiner saved with no documents says so here and has a place in the
     * "Documents missing" filter — and it does NOT go to Attention until a
     * document exists and is expiring, because "110 of 110 missing documents"
     * is a count that could never reach zero ([E] `5eb8c6e`). Behind rule 1
     * like every other document fact. */
    if (canDocs(m, d) && docsMissing(d)) bits.push(say('peDocsMissingBadge'));
    if (d.status === 'left') bits.push(say('peLeftAlready'));
    if (d.status === 'archived') bits.push(say('peArchivedBadge'));
    return bits.join(' · ');
  }

  function gone(d) { return d.status === 'left' || d.status === 'archived'; }
  function matchesView(m, d, which) {
    if (which === 'left') return d.status === 'left';
    if (which === 'archived') return d.status === 'archived';
    if (gone(d)) return false;
    if (which === 'docs') return docsMissing(d);
    return true;
  }

  /* Worst first, and an UNKNOWN score is not the worst — it sorts to the end,
   * because "we could not work it out" and "41 out of 100" must never look
   * alike. */
  function byWorst(scores) {
    return function (a, b) {
      var x = scores[a.id] && scores[a.id].score;
      var y = scores[b.id] && scores[b.id].score;
      if (x == null && y == null) return String(a.name || '').localeCompare(String(b.name || ''));
      if (x == null) return 1;
      if (y == null) return -1;
      return x - y || String(a.name || '').localeCompare(String(b.name || ''));
    };
  }

  function crewModel(m) {
    var store = rows(m, 'drivers');
    var which = viewsFor(m).indexOf(view) === -1 ? 'worst' : view;
    if (unread(store)) return { loading: true, view: which };
    var all = live(store), picked = [], i;
    for (i = 0; i < all.length; i++) if (matchesView(m, all[i], which)) picked.push(all[i]);
    var scores = scoreIndex(m);
    picked.sort(byWorst(scores));
    return { loading: false, view: which, scores: scores, total: picked.length,
             shown: picked.slice(0, crewLimit), all: picked, anyCrew: all.length > 0 };
  }

  /* WHERE A PERSON SITS, from the one seat rule (v2/seats.js; round 6, item 11, the audit's D11): the Driver 1 the
   * Duty board, the Gate round and Today name, the old app's rule. Worked out once per crew list, not once per row. A
   * person who has left or whose papers are archived keeps the bus on the record and sits nowhere. */
  var seatMemo = { arr: null, seats: null };
  function seatsOf(m) {
    var S = root.Seats, arr = list(m, 'drivers');
    if (!S || typeof S.of !== 'function') return null;
    if (seatMemo.arr !== arr || !seatMemo.seats) { seatMemo.arr = arr; seatMemo.seats = S.of(live(arr)); }
    return seatMemo.seats;
  }
  function seatOf(m, d) { var s = seatsOf(m); return s && d ? s.where(d.id) : null; }

  function crewRow(m, d, sc) {
    var at = seatOf(m, d);
    var reg = at ? regOf(m, at.busId) : '';
    /* The name is the row's title and the role and bus are its first line under it (the People artboard): they ride
     * in the `.sub`, after its words in the markup and before them on screen (people.css), so the title beside the
     * score stays a name and a long one is never three lines. */
    var head = [d.name || d.id, say(crewRoleOf(d) === 'conductor' ? 'peRoleConductor' : 'peRoleDriver')];
    if (reg) head.push(reg);
    // The Saathi row (People artboard): a face where this device holds one, else the first letter of the name on a
    // round tint, and the score as a capsule whose tint is the score's own band (under 55, under 70, the rest).
    var faced = face(m, d, FACE_ROW);
    var lead = faced ? '<span class="lead">' + faced + '</span>'
      : '<span class="lead pe-ini pe-c' + tintOf(d.id || d.name) + '">' + esc(initialOf(d)) + '</span>';
    var score = sc && typeof sc.score === 'number' ? sc.score : null;
    var band = score === null ? '' : (score < 55 ? ' pe-s-bad' : (score < 70 ? ' pe-s-warn' : ' pe-s-ok'));
    return '<a class="v2row pe-person" href="#" data-person="' + esc(d.id) + '">'
      + lead
      + '<div class="txt"><div class="t">' + esc(head[0]) + '</div>'
      + '<div class="sub">' + esc(rowSub(m, d, sc)) + '<span class="pe-rl">' + esc(head.slice(1).join(' · '))
      + '</span></div></div>'
      + '<div class="act pe-score' + band + '">' + fig(sc ? sc.score : null, { unit: '/100' }) + '</div></a>';
  }

  // One of six tints for a person, the same every time: the sum of the id's characters.
  function tintOf(key) {
    var k = String(key == null ? '' : key), n = 0, i;
    for (i = 0; i < k.length; i++) n += k.charCodeAt(i);
    return n % 6;
  }

  function initialOf(d) {
    var nm = String((d && (d.name || d.id)) || '').replace(/^\s+/, '');
    return nm ? nm.charAt(0).toUpperCase() : '';
  }

  function crewList(m, v) {
    if (v.loading) return skel(12);
    if (!v.anyCrew) {
      /* Three different nothings, and they must not look alike. No signal and
       * nothing local is the offline state; a read that FAILED is an error with
       * a Retry (cache.js leaves `[]` for both a failure and an empty store, so
       * the sync error is the only thing that tells them apart); and a store
       * that really is empty is the empty state with the one next thing to do.
       */
      if (m.offline) return offState();
      if (syncError()) return errState(say('peError'));
      return empty(say('peEmpty'), 'person', say('peEmptyHint'));
    }
    if (!v.shown.length) {
      if (v.view === 'left') return empty(say('peEmptyLeft'), 'person');
      if (v.view === 'archived') return empty(say('peEmptyArchived'), 'person');
      if (v.view === 'docs') return empty(say('peEmptyDocs'), 'doc');
      return empty(say('peEmpty'), 'person', say('peEmptyHint'));
    }
    var out = '', i;
    for (i = 0; i < v.shown.length; i++) {
      out += crewRow(m, v.shown[i], v.scores[v.shown[i].id]);
    }
    // One item draws no count line (§2.10).
    if (v.total > 1) {
      var id = v.total > v.shown.length ? 'peCountCap' : 'peCount';
      out += '<p class="pe-count">' + esc(say(id, { total: group(v.total), shown: group(v.shown.length) })) + '</p>';
    }
    if (v.total > v.shown.length) out += moreBtn(v.total - v.shown.length);
    return out;
  }

  /* The freshness line, and the ONLY place on this screen an age appears: a
   * list states its freshness once, in its header. */
  /* The freshness line, and the screen's ONE aggregate figure — so it is the
   * one figure that carries `at` and `stale`. A row's score is a per-record
   * reading and is not made stale by a short replica; marking it so would put a
   * `.figure-note` in all 164 rows, which is the rule this line exists to
   * satisfy instead. */
  function header(m, v) {
    var at = lastSyncAt();
    // "361 Crew" and its age on one line (round 7): the word was written after the figure, so it landed after the
    // figure's age note, which is a block -- "361", then "Updated just now Crew" under it. It is the figure's unit.
    var head = v.loading ? fig(null, null)
      : fig(v.total, { at: m.offline ? null : at, stale: m.stale, unit: say('peTabCrew'),
                       format: function (n) { return group(n); } });
    var off = m.offline
      ? ' <span class="pe-off">' + draw('offline', 14) + ' '
        + esc(clock(at) ? say('peOffSince', { time: clock(at) }) : say('peOffEver')) + '</span>' : '';
    return '<p class="pe-fresh">' + head + off + '</p>';
  }

  function tabBar(ids, cur, attr, labels) {
    var out = '', i;
    for (i = 0; i < ids.length; i++) {
      out += '<button type="button" role="tab" aria-selected="' + (ids[i] === cur ? 'true' : 'false')
        + '" data-' + attr + '="' + esc(ids[i]) + '">' + esc(say(labels[ids[i]])) + '</button>';
    }
    return '<div class="tabs" role="tablist">' + out + '</div>';
  }

  var TAB_WORD = { crew: 'peTabCrew', staff: 'peTabStaff', pins: 'peTabPins' };
  var VIEW_WORD = { worst: 'peFiltWorst', docs: 'peFiltDocs', left: 'peFiltLeft', archived: 'peFiltArchived' };

  /* A `label.num`, which is in the one selector the delegated handler returns
   * early on — so a tap on the search box belongs to the box and can never
   * reach a row's handler. The mark is inside the label beside the words. */
  function findBox(typed) {
    // The search capsule (People artboard): the glass on the left, the words as the placeholder. The label's own words
    // stay in the markup for a screen reader and are not drawn (people.css).
    return '<label class="num pe-find"><span class="num-l">' + draw('search', DMARK)
      + '<span class="pe-find-w"> ' + esc(say('peFind')) + '</span></span>'
      + '<input class="field num-in" type="search" autocomplete="off" enterkeyhint="search"'
      + ' placeholder="' + esc(say('peFind')) + '" aria-label="' + esc(say('peFind')) + '"'
      + (typed ? ' value="' + esc(typed) + '"' : '') + '></label>';
  }

  /* WHAT WAS TYPED IN "FIND A PERSON", KEPT FOR THE ARRIVAL IT WAS TYPED ON (round 6b returned, point 2). The box is
   * never drawn again while it has the cursor: the search writes the list below it (filterRows), and the frame's
   * background redraw waits for the box to let go (audit A4). But the screen IS drawn again then, and it drew the box
   * empty and the whole list: the server's answer arriving while somebody typed took their search the moment they
   * left the box, or pressed one of the people it had found. So the words are kept with the arrival they were typed on
   * (the history entry the tab stands on, GsHistory.arrival: the same through every redraw and on Back, a new one for
   * each step; else this opening, in a check with no history) and with the login that typed them, and a redraw draws
   * the box with them and the list they found. Another arrival, or another login, starts with an empty box. */
  var typedFor = null;             // { at: '<this arrival>', user: '<login id>', typed: '<the box's value>' } or null
  function typedNow(m) {
    var u = user(m);
    return typedFor && u && typedFor.user === String(u.id) && typedFor.at === openingNow() ? typedFor.typed : '';
  }
  function trimmed(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }

  /* The rows of the people the words find, from everybody in the filter (round 6, item 4), and the count line under
   * them: what the box writes into the list as it is typed in, and what a redraw draws for the words it kept. */
  // "Show {n} more" under a capped list: n is the cap, or what is left when less (round 9, item 5).
  function moreBtn(left) {
    return '<button type="button" class="btn pe-more" data-act="peMore">' + esc(say('peMore', { n: group(Math.min(CREW_CAP, left)) })) + '</button>';
  }

  function foundHtml(m, v, raw) {
    var q = raw.toLowerCase(), hits = [], k;
    for (k = 0; k < v.all.length; k++) if (personText(m, v.all[k]).indexOf(q) >= 0) hits.push(v.all[k]);
    var html = '';
    for (k = 0; k < hits.length && k < crewLimit; k++) html += crewRow(m, hits[k], v.scores[hits[k].id]);
    html += '<p class="pe-count">' + esc(!hits.length ? say('peFindNone', { q: raw })
        /* The count goes in as the count (round 6 returned, small point 1): words.js fills {n} from the count argument
         * and empties it when there is none, before the values are put in, so "{n} found for {q}." read "found for
         * X." with its number gone. */
        : hits.length > crewLimit ? say('peFoundCap', { q: raw, shown: group(crewLimit) }, group(hits.length))
          : say('peFound', { q: raw }, group(hits.length))) + '</p>';
    if (hits.length > crewLimit) html += moreBtn(hits.length - crewLimit);
    return html;
  }

  /* What the Find box looks through: everybody in the filter, not the 200 rows drawn (round 6, item 4; REPORT.md
   * E11: up to 57 current crew could not be found). The old app's search reads the name, the phone, the licence,
   * the last four of the Aadhaar and the bus (app.js:11437-11439); the document numbers only for a login that may
   * see documents. */
  var lastCrew = null;
  /* "Show {n} more" pressed (round 9, item 5): the list, or what the box found, drawn again in place with CREW_CAP more.
   * The box keeps its words and its cursor: only the list under it is written. */
  function moreCrew() {
    crewLimit += CREW_CAP;
    var d = doc(), host = d && d.querySelector ? d.querySelector('.pe-list') : null;
    if (!host || !lastCrew) return redraw();
    var m = lastCrew.m, v = crewModel(m);
    lastCrew.v = v;
    var box = d.querySelector('.pe-find input');
    var raw = trimmed(box ? box.value : '');
    host.innerHTML = raw ? foundHtml(m, v, raw) : crewList(m, v);
  }
  function personText(m, d) {
    var bits = [d.name, d.phone, d.busId ? regOf(m, d.busId) : ''];
    if (canDocs(m, d)) {
      var docs = d.docs || {};
      bits.push(d.license || '', (docs.license && docs.license.number) || '');
      var aad = String((docs.aadhaar && docs.aadhaar.number) || '').replace(/\D/g, '');
      if (aad.length >= 4) bits.push(aad.slice(-4));
    }
    return bits.join(' ').toLowerCase();
  }

  /* THE PEOPLE THE SERVER'S ANSWER MARKS FOR A TALK (round 6b), lowest score first, as Today's "Needs a talk" orders
   * them: what its "See all (n)" opens, so the count opens what it counted (round 6, item 11). Somebody the answer
   * marks whom this device does not hold is still a row, so the two numbers stay one. null while there is no
   * answer. */
  function talkList(m) {
    var rv = rvOf(m), crew = rv && rv.body && rv.body.crew && typeof rv.body.crew === 'object' ? rv.body.crew : null;
    if (!crew) return null;
    var have = {}, all = live(list(m, 'drivers')), marked = [], i, k;
    for (i = 0; i < all.length; i++) have[String(all[i].id)] = all[i];
    for (k in crew) if (has(crew, k) && crew[k] && crew[k].needsTalk === true) marked.push(k);
    marked.sort(function (a, b) {
      var x = crew[a], y = crew[b];
      if (x.score !== y.score) return (typeof x.score === 'number' ? x.score : 1e9) - (typeof y.score === 'number' ? y.score : 1e9);
      if ((x.low30 || 0) !== (y.low30 || 0)) return (y.low30 || 0) - (x.low30 || 0);
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    var out = [];
    for (i = 0; i < marked.length; i++) out.push(have[marked[i]] || { id: marked[i], name: say('peSomeone') });
    return out;
  }

  function crewPane(m) {
    var counted = countList(m);
    if (counted !== null) return counted;
    var parts = crewParts(m);
    return parts.head + parts.list;
  }

  // A list opened from a count (Today's "Needs a talk (n)", "Coaching notes to approve (n)"), or null for the crew list.
  function countList(m) {
    // Opened from the office's "Needs a talk (n)": exactly the people the answer marks (round 6b).
    if (m && m.params && m.params.list === 'talk' && can(m, 'crewPerf')) {
      var talk = talkList(m), rv = rvOf(m);
      var head = '<h3 class="pe-listh" data-pe-list="talk">' + esc(say('peListTalk'))
        + (talk === null ? '' : ' (' + esc(String(talk.length)) + ')') + '</h3>' + btn('peListAll', say('peListAll'), 'pe-wide');
      if (talk === null) {
        if (rv && rv.state === 'offline') return head + '<p class="pe-hidden">' + esc(say('peNeedsNet')) + '</p>';
        if (rv && rv.state === 'failed') {
          return head + (typeof root.errorState === 'function' ? root.errorState(say('peRvFailed'), askAgain) : '');
        }
        return head + skel(6);
      }
      var talkRows = '', t, sc = scoreIndex(m);
      for (t = 0; t < talk.length; t++) talkRows += crewRow(m, talk[t], sc[talk[t].id] || null);
      return head + '<div class="pe-list">' + (talkRows || empty(say('peTalkNone'), 'person')) + '</div>';
    }
    // Opened from Today's count: exactly the people it counted, under the count's name (round 6, item 11).
    if (m && m.params && m.params.list === 'notes' && mayDecideNotes(m.role || (m.user && m.user.role))) {
      var who = notesWaiting(m);
      if (who === null) return skel(6);
      var rowsOut = '', k;
      for (k = 0; k < who.length; k++) rowsOut += crewRow(m, who[k], null);
      return '<h3 class="pe-listh" data-pe-list="notes">' + esc(say('peListNotes')) + ' (' + esc(String(who.length)) + ')</h3>'
        + btn('peListAll', say('peListAll'), 'pe-wide')
        + '<div class="pe-list">' + (rowsOut || empty(say('peCoachNone'), 'star')) + '</div>';
    }
    return null;
  }

  /* The crew list in two parts: what sits above it (the count, Find a person, the views, Add a person) and the list
   * itself. At a desk, beside a person, the first part runs across both columns and the list column holds only the
   * list (round 7, round7-desk-layout-ui.md section 6): stacked in a 320 px column, the four of them pushed the first
   * name 355 px down and cut the views to "Left A...". The two lists opened from a count keep their own heading. */
  function crewParts(m) {
    var counted = countList(m);
    if (counted !== null) return { head: '', list: counted };
    var v = crewModel(m);
    lastCrew = { m: m, v: v };
    var add = can(m, 'manageDrivers')
      ? btn('peAdd', say('peAdd'), 'btn-primary pe-wide') : '';
    // The words this arrival's box was given, and the people they found (round 6b returned, point 2). `data-pe-q` is
    // what the list was drawn for, so the same words typed again draw nothing again (filterRows).
    var typed = v.all ? typedNow(m) : '', raw = trimmed(typed);
    return {
      head: '<div class="pe-top">' + header(m, v) + findBox(typed) + tabBar(viewsFor(m), v.view, 'view', VIEW_WORD) + add + '</div>',
      list: '<div class="pe-list" data-pe-q="' + esc(raw.toLowerCase()) + '">' + (raw ? foundHtml(m, v, raw) : crewList(m, v)) + '</div>',
    };
  }

  /* ---------- the person ------------------------------------------------- */

  function whoCard(m, d) {
    var body = '<div class="greet"><span class="greet-av">' + (face(m, d, FACE_HEAD) || draw('person', MARK)) + '</span>'
      + '<div><div class="greet-hi">' + esc(d.name || d.id) + '</div>'
      + '<div class="small">' + esc([say(crewRoleOf(d) === 'conductor' ? 'peRoleConductor' : 'peRoleDriver'),
                                     seatOf(m, d) ? regOf(m, seatOf(m, d).busId) : say('peSeatNone')].join(' · ')) + '</div></div></div>';
    var joined = dateWords(d.joinedAt);
    if (joined) body += drow('clock', say('peJoined', { date: joined }), '');
    // The seat number is Driver 1 or 2 as the one seat rule places them; a conductor's seat has no number.
    var at = seatOf(m, d);
    body += drow('bus', at
      ? say('peSeat', { reg: regOf(m, at.busId),
                        role: say(crewRoleOf(d) === 'conductor' ? 'peRoleConductor' : 'peRoleDriver'),
                        slot: at.seat === 'd1' ? 1 : (at.seat === 'd2' ? 2 : '') }).replace(/\s+$/, '')
      : say('peSeatNone'), '');
    /* The phone is in §2.5's single block, so it is behind rule 1 — and absent,
     * never a blanked row. */
    if (canDocs(m, d) && d.phone) body += drow('person', say('pePhone'), esc(d.phone));
    /* RULE 3. Absent without `money`, not masked and not greyed. The hiding is
     * cosmetic for `crewmanager` today — see the header. */
    if (canSalary(m) && d.salaryMonthly) {
      var f = fmtOf();
      body += drow('money', say('peSalary'),
                   esc(say('peSalaryMonth', { amount: f ? f.rupees(Number(d.salaryMonthly)) : d.salaryMonthly })));
    }
    return card(null, body);
  }

  function scoreCard(m, d) {
    var sc = scoreIndex(m)[d.id];
    if (!sc) return card(null, drow('star', say('peNoScore'), fig(null, null)));
    // The card names itself ONCE, in the `.stat`, and carries no heading of its
    // own: a card headed "Crew score" above a stat labelled "Crew score" is the
    // same words twice on the densest card of the screen.
    var body = '<div class="stat"><span class="k">' + esc(say('peScore')) + '</span>'
      + '<span class="v">' + fig(sc.score, { unit: '/100' }) + '</span></div>';
    for (var i = 0; i < sc.parts.length; i++) {
      var p = sc.parts[i];
      /* A part that cannot be read is the dash WITH ITS REASON, and the score is
       * still drawn: a score that silently drops a part is the five-bases bug in
       * a new place. */
      body += drow(p.mark, p.value == null ? p.label + ' · ' + p.reason : p.label + ' · ' + p.line,
                   fig(p.value, p.format ? { format: p.format } : null));
    }
    body += '<p class="pe-parts">' + esc(say('pePartsOf', { known: sc.known, total: sc.total })) + '</p>';
    return card(null, body);
  }

  /* RULE 1 and RULE 4 ON SCREEN. Either the whole block is drawn, or ONE LINE
   * stands in its place — never a card of blanked rows.
   *
   * What the reader is trusted with here: the documents and their dates, the
   * phone numbers, the emergency contact, the reference, and the face. The
   * document NUMBER is drawn because this screen's reader is the office that
   * types it; the document's URL is not drawn at all — it reaches an `<img>`
   * only through `photoGrid`/`V2.openPhoto`, which is what carries
   * `referrerpolicy="no-referrer"` and makes the tile a button rather than an
   * anchor. `GET /uploads/<32 hex>` needs no login (`02 §4.5`), so anybody
   * holding the URL holds the document: until stage-3 §7.5 authenticates that
   * route, the screen's rule is that the URL does not leave the image element.
   * No link, no copy, no share, no download, no toast. */
  function docsCard(m, d) {
    if (!canDocs(m, d)) {
      return card(say('peDocs'), '<p class="pe-hidden">' + esc(say('peDocsHidden')) + '</p>');
    }
    var held = (d.docs || {}), body = '', tiles = [], i;
    for (i = 0; i < DOCS.length; i++) {
      var def = DOCS[i], cur = held[def.key] || null;
      var right = '';
      if (!cur || (!cur.photo && !cur.number)) {
        right = badge('warn', 'warn', say('peDocMissing'));
      } else if (def.expiry && cur.expiry) {
        var left = daysLeft(cur.expiry);
        right = left == null ? esc(say('peDocOnFile'))
          : (left < 0 ? badge('bad', 'bad', say('peDocExpired'))
            : (left <= SOON_DAYS ? badge('warn', 'clock', say('peDocExpIn', { d: left }))
              : esc(say('peDocOnFile'))));
      } else {
        right = esc(say('peDocOnFile'));
      }
      var num = cur && cur.number ? String(cur.number) : '';
      var key = String(d.id) + '|' + def.key;
      var masked = def.key === 'aadhaar' && !!num && !shownWhole(m, key);
      var label = say(def.word) + (num ? ' · ' + (masked ? maskAadhaar(num) : num) : '');
      body += drow('doc', label, right);
      if (def.key === 'aadhaar' && num && mayReveal(m)) {
        body += '<button type="button" class="btn btn-quiet pe-shownum" data-act="peShowNum" data-key="' + esc(key) + '">'
          + esc(say(masked ? 'peShowNum' : 'peHideNum')) + '</button>';
      }
      if (cur && cur.photo) tiles.push({ url: cur.photo, caption: say(def.word),
                                         local: /^data:/.test(String(cur.photo)) });
    }
    // The face photo, by the same rule as the documents (rule 4). The server
    // still sends it to every role; this screen does not draw it for them.
    if (d.photo) tiles.push({ url: d.photo, caption: say('peFace'), local: /^data:/.test(String(d.photo)) });
    if (tiles.length && typeof root.photoGrid === 'function') body += root.photoGrid(tiles, {});
    var emg = [d.emgName, d.emgRelation, d.emgPhone].filter(Boolean).join(' · ');
    if (emg) body += drow('person', say('peEmergency'), esc(emg));
    var ref = [d.refName, d.refPhone].filter(Boolean).join(' · ');
    if (ref) body += drow('person', say('peReference'), esc(ref));
    if (d.altPhone) body += drow('person', say('peAltPhone'), esc(d.altPhone));
    /* The capture needs the network, and the control is absent offline with the
     * reason said in the body BEFORE anything is pressed (§2.10 offline). */
    if (m.offline) body += '<p class="pe-hint">' + esc(say('peNeedsNet')) + '</p>';
    else body += btn('peDocAdd', say('peDocAdd'), 'pe-wide', { person: d.id });
    return card(say('peDocs'), body);
  }

  function incidentsCard(m, d) {
    var store = rows(m, 'incidents');
    var body = '';
    if (unread(store)) body = skel(3);
    else {
      var mine = [], i;
      for (i = 0; i < store.length; i++) {
        if (store[i] && !store[i]._deleted && store[i].driverId === d.id) mine.push(store[i]);
      }
      mine.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      if (!mine.length) body = empty(say('peIncNone'), 'ok');
      else {
        var f = fmtOf();
        for (i = 0; i < mine.length && i < INC_CAP; i++) {
          var r = mine[i];
          var kind = (INCIDENT[r.type] || INCIDENT.other).word;
          var sub = [dateWords(r.at), r.note].filter(Boolean).join(' · ');
          var cost = r.cost ? esc(f ? f.rupees(Number(r.cost)) : r.cost) : '';
          /* An Accident's row opens its insurance claim, for a holder of `logIncident` only (insurance-claim-mail-ui.md
           * 1.4): the claim record is withheld from every other role by the server, and for them the row is today's. */
          var cl = r.type === 'accident' ? claimRow(m, r) : null;
          if (cl) {
            body += '<button type="button" class="v2row" data-act="peIncClaim" data-incident="' + esc(r.id) + '">'
              + '<span class="lead">' + draw('warn', MARK) + '</span>'
              + '<div class="txt"><div class="t">' + esc(say(kind)) + '</div>'
              + '<div class="sub">' + (sub ? esc(sub) + ' · ' : '') + '<span class="pe-claim-' + cl.tone + '">' + esc(cl.words) + '</span></div></div>'
              + '<div class="act">' + cost + '</div></button>';
            continue;
          }
          body += '<div class="v2row"><span class="lead">' + draw('warn', MARK) + '</span>'
            + '<div class="txt"><div class="t">' + esc(say(kind)) + '</div>'
            + '<div class="sub">' + esc(sub) + '</div></div>'
            + '<div class="act">' + cost + '</div></div>';
        }
      }
    }
    if (can(m, 'logIncident')) body += btn('peIncLog', say('peIncLog'), 'pe-wide', { person: d.id });
    return card(say('peIncidents'), body);
  }

  /* The claim's state on an Accident's row (insurance-claim-mail-ui.md 1.4), from the one rule in v2/ui/claims.js:
   * not told with the hours left or late, sent, or told another way. null when the row stays a plain row.
   * The state is said in its tone at the end of the second line, not as a badge in .act beside the cost (UI 1.4): the
   * Incidents card is a narrow column at a desk, and a badge there left the title "Accident" 8 lines of one letter
   * each at 1024 (test_v2_layout_1024_*, 12 Dec). */
  function claimRow(m, r) {
    var C = root.Claim;
    if (!C || typeof C.rowState !== 'function' || !can(m, 'logIncident')) return null;
    var cl = byId(list(m, 'claims'), C.claimIdOf(r.id));
    var garage = null, meta = list(m, 'meta'), i;
    for (i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') garage = meta[i];
    var st = C.rowState(r, cl, garage, list(m, 'buses'), Date.now());
    if (st.state === 'sent') {
      return { words: say('peIncClaimSent', { date: dateWords(st.at) }), tone: 'ok' };
    }
    if (st.state === 'told') {
      return { words: say('peIncClaimTold', { date: dateWords(st.at) }), tone: 'ok' };
    }
    /* Closed as not claimed (insurance-tracker-ui.md 6.6): no hours are left on it, so none are said. A plain badge,
     * no colour and no mark: nothing is wrong and nothing is done (Claim's own badge for it is the same). */
    if (st.state === 'notclaimed') {
      return { words: say('pcClosedNot'), badge: '<span class="badge">' + esc(say('pcClosedNot')) + '</span>' };
    }
    var hw = C.hoursWords(st.h);
    var late = !!(st.h && st.h.late);
    return { words: say('peIncClaimLeft', { hours: hw }), tone: late ? 'bad' : 'warn' };
  }

  /* THEIR REVIEWS (round 6b, item 4): the reviews the server traced to this person in the last 90 days, newest
   * first, as the server's answer gives them (crew_trace.crew_copy: what was said and about which trip, never who said
   * it). Each row: the stars as the figure, the passenger's words in full, and under them the bus and how the review
   * was traced; the journey's day only when the answer carries it (the office's is off unless the owner turns it on,
   * and then it says so once, here, rather than leave a dash on every row). The count is the answer's `n90`, the
   * number Today's row and Reviews filtered to this person say too.
   *
   * Not on the device: no connection is "Needs a connection", on its way is the skeleton, a real failure is the error
   * with a Retry that asks the server again. Nothing reads as "no reviews" unless the answer says so. */
  var RV_CAP = 20;
  var VIA_WORD = { gate: 'peViaGate', duty: 'peViaDuty', redpro: 'peViaRedpro', its: 'peViaIts' };

  function reviewsCard(m, d) {
    var rv = rvOf(m), C = crewRvMod();
    var p = rv && rv.body && C ? C.personOf(rv.body, d.id) : null;
    if (!p) {
      if (rv && rv.state === 'offline') return card(say('peReviews'), '<p class="pe-hidden">' + esc(say('peNeedsNet')) + '</p>');
      if (rv && rv.state === 'failed') {
        return card(say('peReviews'), typeof root.errorState === 'function'
          ? root.errorState(say('peRvFailed'), askAgain) : '<p>' + esc(say('peRvFailed')) + '</p>');
      }
      return card(say('peReviews'), skel(3));
    }
    var n = typeof p.n90 === 'number' ? p.n90 : p.reviews.length;
    var body = '<p class="pe-label">' + esc(n ? say('peRvCount', null, group(n)) : say('peRvNone')) + '</p>';
    var i;
    for (i = 0; i < p.reviews.length && i < RV_CAP; i++) body += rvRow(p.reviews[i], d.id);
    if (p.reviews.length > RV_CAP) {
      body += '<p class="pe-hint">' + esc(say('peRvShown', { shown: RV_CAP }, group(n))) + '</p>';
    }
    if (n) body += btn('peRvAll', say('peRvSeeAll'), 'pe-wide', { person: d.id });
    return card(say('peReviews'), body);
  }

  /* The day of each review's journey, for every login that reads them: the office is sent it as the other three are
   * (round 6b returned, point 1). A review in a person's 90 days always has one: the server counts no review it cannot
   * place in time. */
  function rvRow(r, crewId) {
    var how = [], i, j, c;
    for (i = 0; i < (r.crew || []).length; i++) {
      c = r.crew[i];
      if (!c || String(c.crewId) !== String(crewId)) continue;
      for (j = 0; j < (c.vias || []).length; j++) if (VIA_WORD[c.vias[j]]) how.push(say(VIA_WORD[c.vias[j]]));
    }
    var under = [r.regNo ? say('peRvBus', { reg: r.regNo }) : '', how.join(', '),
                 r.date ? dayWords(r.date) : ''].filter(Boolean).join(' \u00b7 ');
    var words = r.comment ? String(r.comment) : say('peRvNoWords');
    return '<div class="v2row pe-rv" data-rv="' + esc(r.id) + '"><span class="lead">' + draw('star', MARK) + '</span>'
      + '<div class="txt"><div class="t">' + esc(words) + '</div>'
      + '<div class="sub">' + esc(under) + '</div></div>'
      + '<div class="act">' + fig(typeof r.stars === 'number' ? r.stars : null, null) + '</div></div>';
  }

  // A journey's day as the answer gives it, "YYYY-MM-DD", drawn in this screen's digits.
  function dayWords(ymd) {
    var mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    return mt ? mt[3] + '/' + mt[2] + '/' + mt[1] : '';
  }

  function noteLines(n) {
    var hi = n && n.hi ? n.hi : {}, en = n && n.en ? n.en : {};
    var keys = [['good', 'peCoachGood'], ['fix', 'peCoachFix'], ['tip', 'peCoachTip']];
    var out = '';
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i][0];
      // Both languages, because the note is read out to the crew member in one
      // and approved by a reader of the other.
      var both = [en[k], hi[k]].filter(Boolean).join(' · ');
      if (both) out += drow('star', say(keys[i][1]) + ' · ' + both, '');
    }
    return out;
  }

  function weekOf(n) { return String((n && n.week) || ''); }

  function draftFor(m, d) {
    var store = rows(m, 'coachai');
    if (unread(store)) return undefined;
    var best = null;
    for (var i = 0; i < store.length; i++) {
      var n = store[i];
      if (!n || n._deleted || n.crewId !== d.id || n.status !== 'draft') continue;
      if (!best || weekOf(n) > weekOf(best)) best = n;
    }
    return best;
  }

  /* THE LIST TODAY'S "Coaching notes to approve (n)" OPENS (round 6, item 11; the audit's D11): the people with a note
   * waiting, one row each, the note their own page shows (draftFor: the newest week's draft), for a reader who may
   * decide one (DECIDERS; the office may not, so it is not offered the count either). Today counts with this, so the
   * count and the rows it opens are one list. null while a store is not read. */
  function mayDecideNotes(role) { return DECIDERS.indexOf(String(role)) >= 0; }
  function notesWaiting(m) {
    var store = rows(m, 'drivers'), out = [], all, i;
    if (unread(store) || unread(rows(m, 'coachai'))) return null;
    all = live(store);
    for (i = 0; i < all.length; i++) if (draftFor(m, all[i])) out.push(all[i]);
    return out;
  }

  /* THE COACHING NOTE IS THE OPPOSITE OF THE LOG AND MUST NEVER LOOK LIKE IT
   * (§2.6). It is FOR the person — `/my/coaching` returns it to them and
   * approving it sends it — so it carries the opposite label in the same
   * words-first style, it sits ABOVE the incidents card, and the log sits at the
   * bottom of the screen. Different cards, different buttons, never adjacent in
   * the DOM order. */
  function coachCard(m, d) {
    var n = draftFor(m, d);
    var label = '<p class="pe-label">' + esc(say('peCoachLabel', { name: d.name || '' })) + '</p>';
    if (n === undefined) return card(say('peCoach'), label + skel(3));
    if (!n) return card(say('peCoach'), label + empty(say('peCoachNone'), 'star'));
    var body = label + noteLines(n);
    /* Approving needs the network and is NEVER drawn optimistically: on a 30–36
     * second cold server a button that is withdrawn is a button somebody presses
     * twice. Offline it is absent, with the reason in the body. */
    if (m.offline) body += '<p class="pe-hint">' + esc(say('peNeedsNet')) + '</p>';
    else {
      /* Both halves carry the person as well as the note, so the decision does
       * not depend on the route still being where it was when the card was
       * drawn: the subject rule is re-checked against the record, not against a
       * remembered id. */
      body += btn('peCoachOk', say('peCoachApprove'), 'btn-primary pe-wide',
                  { note: n.id, person: d.id })
        + btn('peCoachSkip', say('peCoachSkip'), 'pe-wide', { note: n.id, person: d.id });
    }
    return card(say('peCoach'), body);
  }

  /* RULE 2 ON SCREEN. The label is ABOVE the list and always drawn: the reader
   * has to know what kind of writing this is before they write. There is no
   * edit control and no delete control — not disabled ones, absent ones —
   * because `crewnotes` is immutable and undeletable in the store, owner
   * included (`02 §4.4`). */
  function logCard(m, d) {
    var store = rows(m, 'crewnotes');
    var label = '<p class="pe-label">' + esc(say('peLogLabel', { name: d.name || '' })) + '</p>';
    var body = label;
    if (unread(store)) body += skel(3);
    else {
      var mine = [], i;
      for (i = 0; i < store.length; i++) {
        var n = store[i];
        if (!n || n._deleted || n.crewId !== d.id) continue;
        mine.push(n);
      }
      mine.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
      if (!mine.length) body += empty(say('peLogEmpty'), 'review');
      else {
        for (i = 0; i < mine.length && i < NOTE_CAP; i++) {
          var r = mine[i];
          var kindWord = 'peKindOther', k;
          for (k = 0; k < NOTE_KINDS.length; k++) if (NOTE_KINDS[k].key === r.kind) kindWord = NOTE_KINDS[k].word;
          var who = [dateWords(r.at), nameOfUser(m, r.by)].filter(Boolean).join(' · ');
          // The note in full, wrapping (round 6b, item 4): a row's second line is cut to one line everywhere else.
          body += '<div class="v2row pe-note"><span class="lead">' + draw('review', MARK) + '</span>'
            + '<div class="txt"><div class="t">' + esc(say(kindWord) + ' · ' + who) + '</div>'
            + '<div class="sub">' + esc(r.text || '') + '</div></div></div>';
        }
      }
    }
    body += btn('peLogNew', say('peLogWrite'), 'pe-wide', { person: d.id });
    return card(say('peLog'), body);
  }

  function rollCard(m, d) {
    var body = '';
    if (d.status === 'left') {
      /* RULE 4: the exit fields are behind the documents rule. The STATUS is
       * not one of them, so the roll still says the person left — it is the
       * date, the reason, the note and the rehire flag that the server sends to
       * every role today and that this card does not draw for them (§7.4). */
      if (canDocs(m, d)) {
        var when = dateWords(d.leftAt);
        body += drow('clock', when ? say('peLeftOn', { date: when }) : say('peLeftAlready'), '');
        if (d.leftReasonKey || d.leftNote) {
          var rWord = 'peReasonOther', i;
          for (i = 0; i < EXIT_REASONS.length; i++) if (EXIT_REASONS[i].key === d.leftReasonKey) rWord = EXIT_REASONS[i].word;
          body += drow('edit', say('peLeftReason'), esc([say(rWord), d.leftNote].filter(Boolean).join(' — ')));
        }
        if (d.rehire) {
          var hWord = d.rehire === 'yes' ? 'peRehireYes' : d.rehire === 'no' ? 'peRehireNo' : 'peRehireMaybe';
          body += drow('person', say('peRehire'), esc(say(hWord)));
        }
      } else {
        body += drow('clock', say('peLeftAlready'), '');
      }
      return card(say('peRoll'), body);
    }
    // Absent without manageDrivers, and absent on somebody already left.
    if (!can(m, 'manageDrivers')) return '';
    /* Round 9, item 3: an archived record is brought back, not marked as left (it offered "Mark as left"); an active
     * one is edited and archived beside it, as the old app's crew record. */
    if (d.status === 'archived') return card(say('peRoll'), btn('peRestore', say('peRestore'), 'btn-primary pe-wide', { person: d.id }));
    return card(say('peRoll'), btn('peEdit', say('peEditDetails'), 'pe-wide', { person: d.id })
      + btn('peArchive', say('peArchive'), 'pe-wide', { person: d.id })
      + btn('peLeave', say('peMarkLeft'), 'btn-danger pe-wide', { person: d.id }));
  }

  /* Each card inside its own guard: one card failing inside a person does not
   * blank the person (§2.10 error). That card takes its own errorState and the
   * rest stays. */
  function guarded(fn, m, d, heading) {
    try {
      var html = fn(m, d);
      return html == null ? '' : String(html);
    } catch (e) {
      if (typeof console !== 'undefined' && console.error) {
        console.error('[v2] people: a card could not be drawn', e);
      }
      return card(heading, errState(say('peCardFailed')));
    }
  }

  function personPane(m, id) {
    var store = rows(m, 'drivers');
    if (unread(store)) return skel(8);
    var d = byId(live(store), id);
    if (!d) return empty(say('peGone'), 'person');
    var body = '<a class="btn btn-quiet pe-back" href="#" data-person="">'
      + draw('back', MARK) + ' ' + esc(say('peBack')) + '</a>';
    body += guarded(whoCard, m, d, null);
    body += guarded(scoreCard, m, d, say('peScore'));
    body += guarded(docsCard, m, d, say('peDocs'));
    // The coaching card sits ABOVE the incidents card and the log at the
    // bottom, so the two can never be read as the same kind of writing (§2.6).
    if (canCoach(m, d)) body += guarded(coachCard, m, d, say('peCoach'));
    body += guarded(incidentsCard, m, d, say('peIncidents'));
    if (can(m, 'crewPerf')) body += guarded(reviewsCard, m, d, say('peReviews'));
    if (canLog(m, d)) body += guarded(logCard, m, d, say('peLog'));
    body += guarded(loginCard, m, d, say('peLoginHead'));
    body += guarded(rollCard, m, d, say('peRoll'));
    return '<div class="pe-detail">' + body + '</div>';
  }

  /* ---------- crew PINs (§2.9) ------------------------------------------- */

  // Who is crewed to a bus, from the one seat rule: its seats, then anybody else on it (round 6, item 11).
  function crewOnBus(m, busId) {
    var s = seatsOf(m);
    if (!s) return [];
    var b = s.bus(busId);
    return [b.d1, b.d2, b.con].filter(function (x) { return !!x; }).concat(b.over);
  }

  /* PINs are minted BY BUS, not for the whole roll: 165 of them were read out
   * one by one over five to six hours (`v2-ux.md §2.3` friction #6), for an app
   * those people do not open. */
  function pinsPane(m) {
    var buses = live(list(m, 'buses'));
    if (!buses.length) return empty(say('pePinsNoBuses'), 'bus');
    var out = '', i;
    buses.sort(function (a, b) { return String(a.regNo || '').localeCompare(String(b.regNo || '')); });
    for (i = 0; i < buses.length; i++) {
      var crew = crewOnBus(m, buses[i].id);
      out += '<div class="v2row"><span class="lead">' + draw('bus', MARK) + '</span>'
        + '<div class="txt"><div class="t">' + esc(buses[i].regNo || buses[i].id) + '</div>'
        + '<div class="sub">' + esc(crew.length ? crewNames(crew) : say('pePinsNoCrew')) + '</div></div>'
        + '<div class="act">' + count(crew.length) + '</div></div>';
      /* Minting needs the network (`POST /auth/register-roster`), so the row
       * says so BEFORE it is pressed rather than after, and offline the control
       * is absent. */
      if (!crew.length) continue;
      out += m.offline
        ? '<p class="pe-hint">' + esc(say('peNeedsNet')) + '</p>'
        : btn('pePins', say('pePinsMake', { crew: crew.length }), 'pe-wide', { bus: buses[i].id });
    }
    return out;
  }

  function crewNames(crew) {
    var names = [], i;
    for (i = 0; i < crew.length; i++) names.push(crew[i].name || crew[i].id);
    return names.join(' · ');
  }

  /* ---------- staff logins (§2.9) ---------------------------------------- */

  function manageable(role) {
    if (String(role) === 'owner') return ROLES.slice();
    var out = [], i;
    for (i = 0; i < ROLES.length; i++) {
      if (SUPERVISOR_MANAGES.indexOf(ROLES[i].key) !== -1) out.push(ROLES[i]);
    }
    return out;
  }

  function roleWord(key) {
    for (var i = 0; i < ROLES.length; i++) if (ROLES[i].key === key) return ROLES[i].word;
    return 'peRoleOffice';
  }

  function staffPane(m) {
    var all = live(list(m, 'users'));
    var me = user(m) || {};
    var out = btn('peStaffNew', say('peStaffAdd'), 'btn-primary pe-wide');
    var shown = [], i;
    for (i = 0; i < all.length; i++) {
      // Crew logins are the PINs tab's business; this tab is the staff accounts.
      if (all[i].role === 'driver' || all[i].role === 'conductor') continue;
      shown.push(all[i]);
    }
    if (!shown.length) return out + empty(say('peStaffNone'), 'person');
    shown.sort(function (a, b) { return String(a.name || '').localeCompare(String(b.name || '')); });
    for (i = 0; i < shown.length; i++) {
      var u = shown[i];
      /* Delete is OWNER-ONLY, not self, and the line says why rather than
       * leaving a missing control unexplained. A supervisor sees no delete at
       * all — absent, not disabled. */
      var ownRow = u.id === me.id;
      var del = (String(m.role) === 'owner' && !ownRow)
        ? btn('peStaffDel', say('peStaffDelete'), 'btn-quiet', { who: u.id })
        : (ownRow && String(m.role) === 'owner'
          ? '<span class="pe-hint">' + esc(say('peStaffNoSelf')) + '</span>' : '');
      /* Round 8: a login can carry three controls now (Rename, New PIN, Delete), which do not fit beside a name on a
       * 360 px phone; they go on their own line under the row and wrap there, as a piece's actions do (fuel.css). */
      var acts = loginActs(m, u) + del;
      out += '<div class="v2row"><span class="lead">' + draw('person', MARK) + '</span>'
        + '<div class="txt"><div class="t">' + esc(u.name || u.id) + '</div>'
        + '<div class="sub">' + esc(say(roleWord(u.role))) + '</div></div></div>'
        + (acts ? '<div class="pe-acts">' + acts + '</div>' : '');
    }
    return out;
  }

  /* ---------- a new PIN and a new name (round 8, item 8) ------------------ */

  /* THE SERVER'S TWO RULES, mirrored only to choose what to draw; the server decides. A new PIN is `may_manage`
   * (/auth/setpin): the owner for any login, the supervisor for the store, mechanics, drivers and conductors, and never
   * one's own here (Me changes it, typed twice). A new name is /auth/users/rename's own rule, which is not may_manage:
   * the owner or the supervisor, an owner's login by the owner only. */
  function mayNewPin(m, u) {
    var me = user(m) || {};
    if (!u || !u.id || u.id === me.id) return false;
    var role = String(m.role);
    if (role === 'owner') return true;
    return role === 'supervisor' && SUPERVISOR_MANAGES.indexOf(String(u.role)) !== -1;
  }

  function mayRename(m, u) {
    if (!u || !u.id) return false;
    var role = String(m.role);
    if (role === 'owner') return true;
    return role === 'supervisor' && String(u.role) !== 'owner';
  }

  // A staff row's two controls, each present only where the server takes it; offline, one line in their place.
  function loginActs(m, u) {
    var pin = mayNewPin(m, u), name = mayRename(m, u);
    if (!pin && !name) return '';
    if (m.offline) return '<span class="pe-hint">' + esc(say('peNeedsNet')) + '</span>';
    return (name ? btn('peRename', say('peRename'), 'btn-quiet', { who: u.id }) : '')
      + (pin ? btn('peNewPin', say('peNewPin'), 'btn-quiet', { who: u.id }) : '');
  }

  /* THE OLD APP'S freshPin (app.js): four random digits, never one of the easy ones and never one digit four times. The
   * server refuses a published demo PIN and the old shared crew PIN with "choose a different PIN"; newPinFor makes
   * another then. */
  var EASY_PINS = ['0001', '0002', '0003', '0010', '0123', '1234', '2345', '3456', '4567', '5678', '6789', '9876', '4321'];
  function freshPin() {
    var c = root.crypto, a = [0], i, pin;
    for (i = 0; i < 50; i++) {
      if (c && typeof c.getRandomValues === 'function') { a = new Uint32Array(1); c.getRandomValues(a); }
      else a = [Math.floor(Math.random() * 4294967296)];
      pin = String(a[0] % 10000);
      while (pin.length < 4) pin = '0' + pin;
      if (EASY_PINS.indexOf(pin) === -1 && !/^(\d)\1{3}$/.test(pin)) return pin;
    }
    return null;
  }

  function newPinFor(el) {
    var m = model();
    var s = sync();
    var who = el && el.getAttribute ? el.getAttribute('data-who') : null;
    var u = who ? byId(live(list(m, 'users')), who) : null;
    if (!u || !mayNewPin(m, u) || writing) return;
    if (m.offline) { toast(say('peNeedsNet'), 'warn'); return; }
    if (!s || typeof s.setPin !== 'function') return;
    var name = String(u.name || u.id);
    confirmDialog(say('pePinAsk', { name: name, post: say(roleWord(u.role)) }),
                  { title: say('peNewPin'), yes: say('peNewPin') })
      .then(function (yes) {
        if (!yes || writing) return;
        working(el, say('peSaving'));
        writing = true;
        // The server's 400 to a made PIN is "choose a different PIN" (a demo or the old shared one): make another.
        var attempt = function (left) {
          var made = freshPin();
          if (!made) return Promise.reject(new Error('setPin 400'));
          return Promise.resolve(s.setPin(u.id, made)).then(function () { return made; }, function (e) {
            if (left > 1 && /setPin 400/.test(String(e && e.message))) return attempt(left - 1);
            throw e;
          });
        };
        attempt(3).then(function (made) {
          writing = false;
          newPin = { name: name, pin: made };
          newPinSheet();
        }, function (e) {
          writing = false;
          redraw();
          toast(say(/setPin 403/.test(String(e && e.message)) ? 'pePinRefused' : 'pePinFailed'), 'bad');
        });
      });
  }

  /* The one place the new PIN is drawn: its sheet's text, once. Closing it any way at all -- Done, the sheet's own
   * Close, Esc, Back -- drops it (the overlay's onClose), and nothing else ever held it. */
  function newPinSheet() {
    var p = newPin;
    if (!p) return;
    var body = '<p class="pe-label">' + esc(say('pePinGive', { name: p.name })) + '</p>'
      + '<div class="drow"><span class="drow-i">' + draw('person', DMARK) + '</span>'
      + '<span class="drow-l">' + esc(p.name) + '</span>'
      + '<span class="drow-v pe-pin">' + esc(p.pin) + '</span></div>'
      + btn('pePinDone', say('pePinDone'), 'btn-primary pe-wide');
    sheet(say('pePinFor', { name: p.name }), body, { onClose: function () { newPin = null; } });
  }

  function closeNewPin() {
    newPin = null;
    closeSheet();
    redraw();
  }

  function renameSheet(el) {
    var m = model();
    var who = el && el.getAttribute ? el.getAttribute('data-who') : null;
    var u = who ? byId(live(list(m, 'users')), who) : null;
    if (!u || !mayRename(m, u)) return;
    if (m.offline) { toast(say('peNeedsNet'), 'warn'); return; }
    sheet(say('peRenameTitle'),
      '<label class="field"><span class="num-l">' + esc(say('peStaffName')) + '</span>'
      + '<input class="field" id="pe-rename-name" type="text" autocomplete="off" maxlength="60" value="'
      + esc(u.name || '') + '"></label>'
      + '<p class="pe-hint">' + esc(say('peRenameNote')) + '</p>'
      + btn('peRenameSave', say('peLogSave'), 'btn-primary pe-wide', { who: u.id }));
  }

  function saveRename(el) {
    var m = model();
    var s = sync();
    var who = el && el.getAttribute ? el.getAttribute('data-who') : null;
    var u = who ? byId(live(list(m, 'users')), who) : null;
    if (!u || !mayRename(m, u) || writing || !s || typeof s.renameStaff !== 'function') return;
    // Spaces collapsed, as the server does it; the server also cuts at 60.
    var want = field('pe-rename-name').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
    if (!want) { toast(say('peRenameNeed'), 'warn'); return; }
    if (want === String(u.name || '')) { toast(say('peRenameSame'), 'warn'); return; }
    working(el, say('peSaving'));
    writing = true;
    Promise.resolve(s.renameStaff(u.id, want)).then(function (r) {
      writing = false;
      closeSheet();
      var shown = (r && r.user && r.user.name) || want;
      // As a new login: the server holds the name now, the next fetch brings this device's copy, then it is said.
      var tk = s && typeof s.tick === 'function' ? s.tick() : null;
      var said = function () { toast(say('peRenamed', { name: shown }), 'ok'); };
      Promise.resolve(tk).then(afresh, afresh).then(said, said);
    }, function (e) {
      writing = false;
      var msg = String((e && e.message) || '');
      // The server's own words when it gave them ("only the owner can rename an owner account"); else the plain one.
      toast(msg && !/^renameStaff \d+$/.test(msg) ? msg : say('peSaveFailed'), 'bad');
      var b = doc() && doc().querySelector ? doc().querySelector('[data-act="peRenameSave"]') : null;
      if (b && b.removeAttribute) { b.removeAttribute('aria-disabled'); b.textContent = say('peLogSave'); }
    });
  }

  /* A driver's or a conductor's own page: their login, and a new PIN for it, where they have one on this device. */
  function loginCard(m, d) {
    var u = d && d.userId ? byId(live(list(m, 'users')), d.userId) : null;
    if (!u || !mayNewPin(m, u)) return '';
    var body = drow('person', say('peLoginAs', { name: u.name || u.id }), '');
    body += m.offline
      ? '<p class="pe-hint">' + esc(say('peNeedsNet')) + '</p>'
      : btn('peNewPin', say('peNewPin'), 'pe-wide', { who: u.id });
    return card(say('peLoginHead'), body);
  }

  /* ---------- render ----------------------------------------------------- */

  /* `mo` and not `model`, which is the name of the function an ACTION rebuilds
   * its own model with: render is handed the frame's model and must never reach
   * for a second one. */
  function render(m) {
    register();
    var mo = m || {};
    var allowed = tabsFor(mo);
    var cur = allowed.indexOf(tab) === -1 ? 'crew' : tab;
    var id = (mo.params && mo.params.id) || null;
    var desk = mo.density === 'desk';
    var store = rows(mo, 'drivers');

    var body;
    if (cur === 'staff') body = staffPane(mo);
    else if (cur === 'pins') body = pinsPane(mo);
    else if (id) {
      /* Master–detail at desk: the list stays beside the person (§2.2). At yard
       * the person replaces the list — one screen's width, one thing on it. */
      body = desk ? split(mo, personPane(mo, id), id) : personPane(mo, id);
    } else if (!unread(store) && desk && live(store).length === 1) {
      // One person at desk opens that person rather than an empty right pane.
      body = split(mo, personPane(mo, live(store)[0].id));
    } else {
      body = crewPane(mo);
    }

    /* A tab whose gate the reader does not hold is ABSENT, so the bar is only
     * drawn when there is more than one thing to choose between: one tab is a
     * lie about there being somewhere else to go. */
    var bar = allowed.length > 1 ? tabBar(allowed, cur, 'tab', TAB_WORD) : '';
    return '<div class="pe">' + bar + body + '</div>';
  }

  // The desk's list beside a person: the list's heading across both columns, then the list and the person.
  function split(mo, person, sel) {
    var parts = crewParts(mo);
    // The person shown is tinted in the list (aria-current, the stylesheet's), once, on the first row that holds it.
    if (sel != null) parts.list = parts.list.replace('data-person="' + esc(sel) + '"', 'data-person="' + esc(sel) + '" aria-current="true"');
    return parts.head + '<div class="pe-split"><div class="pe-master">' + parts.list + '</div>'
      + '<div class="pe-slave">' + person + '</div></div>';
  }

  /* ---------- the one delegated listener --------------------------------- */

  var bound = false;
  var writing = false;              // a write is in flight
  var pendingPhoto = '';            // the last capture, waiting for its write
  var dupSeen = false;              // the joiner's duplicate list has been shown
  /* The minted PINs, for the life of ONE sheet. Never a row, never a toast,
   * never a note, never `usage`, and never localStorage — which is where v1
   * kept them. */
  var mintedPins = null;
  /* Round 8, item 8: ONE new PIN, {name, pin}, for the life of its sheet, by the same rule: never a row, a toast, a note,
   * an attribute, `usage` or storage. Done and the sheet's own close both drop it. */
  var newPin = null;

  /* THE STORES THIS SCREEN READS, MINUS ONE. `dutylog` (where a crew member has
   * been) and `coachai` (the coaching drafts) are in no other load list in all
   * of v2, and `crewnotes` only reaches this device because it is in
   * `PullApply.FIRST_STORES` for a driver's Me. That is REV-FLOW F3 on this
   * screen.
   *
   * `gpsevents` is in `SCORE_STORES` and is deliberately NOT here, for the
   * reason `buses.js`'s own list gives at length: it is 40,000 rows against 700
   * for everything else, `pullapply.js` defers it from the first sync on that
   * measured ground, and the cost of a `getAll` over it is the one part of the
   * cost that cannot be measured from node. The crew score already says it was
   * built from three parts of four when a part is missing, which is the honest
   * state and not a blank. */
  /* insurance-claim-mail: `claims` and `meta` too, for an Accident's row (its claim's state and the insurer's hours).
   * `claims` reaches only the owner and a supervisor; for every other login the store is empty on the device. */
  var STORES = ['users', 'buses', 'drivers', 'attendance', 'incidents',
                'coachai', 'crewnotes', 'dutylog', 'claims', 'meta'];

  /* The read, and the only place this screen asks IndexedDB for anything. From
   * `mount()` and nowhere else; the `.then` is what puts the rows on screen
   * without waiting for `boot.js`'s next four-second tick, and `loading` keeps
   * a mount that lands mid-read from stacking a second one over the first. */
  var loading = false;

  function load() {
    var c = cacheMod();
    if (loading || !c || typeof c.load !== 'function') return null;
    loading = true;
    return c.load(STORES).then(function () { loading = false; reread(); },
                               function () { loading = false; });
  }

  /* After a save: the copy read again, whatever read is already on its way (that one may have started before the
   * write landed), then the screen drawn from it. Resolves when drawn. */
  function afresh() {
    var c = cacheMod();
    if (!c || typeof c.load !== 'function') { reread(); return Promise.resolve(); }
    return c.load(STORES).then(reread, reread);
  }

  // Only while this is still the screen on the page.
  function reread() {
    var r = router();
    var cur = r && r.current ? r.current() : null;
    if (!cur || cur.id !== ID) return;
    redraw();
  }

  /* THE CLAIM FROM A ROUTE (insurance-claim-mail-ui.md 2, "Opened from"): Attention routes here with
   * `params: { id: <driver>, claim: <incident> }`, and People opens the person's page and then the sheet -- once per
   * arrival, not on every redraw (Shell.mount calls mount() again on each). A login without `logIncident` never gets it:
   * the param is ignored. With the person's record not on this device, the sheet opens over the list. */
  var claimShown = null;
  function claimFromRoute() {
    var p = paramsNow();
    var want = p && p.claim ? String(p.claim) : null;
    if (!want) { claimShown = null; return; }
    if (want === claimShown) return;
    claimShown = want;
    var C = root.Claim;
    if (!C || typeof C.open !== 'function' || !can(model(), 'logIncident')) return;
    root.setTimeout(function () { C.open(want); }, 0);
  }

  function mount() {
    // The read is the first statement, above the listener guard. `duty.js`'s
    // mount says why the position and not the guard is the point.
    load();
    claimFromRoute();
    var d = doc();
    if (!d || typeof d.addEventListener !== 'function') return false;
    if (bound) return true;
    bound = true;
    d.addEventListener('click', onClick);
    /* `input` keeps the search live and the count honest while a thumb is still
     * on the box; `change` is the file capture's one event — a camera is reached
     * on Chrome 109 only through a label-wrapped file input, and the click on
     * that label must NOT be intercepted, which is exactly what the first line
     * of onClick guarantees. Neither can move the route. */
    d.addEventListener('input', onField);
    d.addEventListener('change', onField);
    return true;
  }

  /* The other half of `mount()`, and INTEGRATION-NOTES 17's step 2. `Shell.mount`
   * calls it when it mounts a different screen, so what `mount()` added comes
   * off exactly when this screen stops being the one on the page.
   *
   * It removes the SAME function references `mount()` registered — every handler
   * here is a named module-level function for that reason: `removeEventListener`
   * matches on identity, and a fresh closure per mount would remove nothing
   * while looking exactly like this. The flag goes back with them, or the screen
   * would never re-arm. */
  function unmount() {
    var d = doc();
    if (bound && d && typeof d.removeEventListener === 'function') {
      d.removeEventListener('click', onClick);
      d.removeEventListener('input', onField);
      d.removeEventListener('change', onField);
    }
    bound = false;
    claimShown = null;               // the next arrival with a claim in its params opens it again
    shownFull = null;                // another screen masks a number shown whole again (round 6 returned, point 2)
    return true;
  }

  function onClick(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;

    /* THE LINE. A tap on a field, on its label or on a count cell belongs to
     * that field and to nothing else, and it is read BEFORE `[data-act]` and
     * `[data-person]` so a field inside a row can never reach the row's
     * handler. This exact check was missing once: a shelf-count field sat
     * inside a pressable row, the row's handler caught the click and the
     * storekeeper was thrown off the screen mid-count. */
    if (t.closest(FIELDS)) return;

    var tabEl = t.closest('[data-tab]');
    if (tabEl) {
      if (ev.preventDefault) ev.preventDefault();
      setTab(tabEl.getAttribute('data-tab'));
      inPlace();                      // round 5: a tab is a view inside this screen, not a step Back goes through
      go(null);
      return;
    }
    var viewEl = t.closest('[data-view]');
    if (viewEl) {
      if (ev.preventDefault) ev.preventDefault();
      setView(viewEl.getAttribute('data-view'));
      redraw();
      return;
    }
    var person = t.closest('[data-person]');
    /* Round 5 (audit D7): the person page's own back link is Back -- to where the person came from -- and only with
     * nothing of this sign-in behind it the crew list, in place (v2/history.js up()). */
    if (person && !person.getAttribute('data-person') && root.GsHistory && typeof root.GsHistory.up === 'function') {
      if (ev.preventDefault) ev.preventDefault();
      root.GsHistory.up(function () { go(null); return true; });
      return;
    }
    if (person && !t.closest('[data-act]')) {
      if (ev.preventDefault) ev.preventDefault();
      go(person.getAttribute('data-person') || null);
      return;
    }
    var el = t.closest('[data-act]');
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (!act || !has(ACTS, act)) return;
    if (ev.preventDefault) ev.preventDefault();
    try { ACTS[act](el); } catch (e) {
      if (typeof console !== 'undefined' && console.error) console.error('[v2] people: ' + act, e);
    }
  }

  /* The search draws the rows that match, from everybody in the filter, into the list below the box -- the box
   * itself is never redrawn, so the cursor stays where the thumb put it (a re-render of the screen per keystroke takes
   * the focus out of the box). Nothing here measures a row. */
  function onField(ev) {
    var t = ev && ev.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('.pe-find')) { filterRows(t); return; }
    // The incident sheet's damage photos (insurance-claim-mail-ui.md 1.1 part 5), apart from a document's capture.
    if (t.type === 'file' && t.getAttribute && t.getAttribute('name') === 'peIncPhoto') { incPhotoTaken(t); return; }
    if (t.type === 'file') { takePhoto(t); return; }
    if (ev.type === 'change' && t.id === 'pe-inc-kind') { incKindChanged(); return; }
    // Round 9, item 3: a `change` on the kind select (not a search box), so the press that made it is done.
    if (ev.type === 'change' && t.id === 'pe-doc-kind') { repaintDocFields(); return; }
  }

  function filterRows(input) {
    var d = doc();
    if (!d || !d.querySelectorAll) return;
    var typed = String(input.value == null ? '' : input.value);
    var raw = trimmed(typed);
    var q = raw.toLowerCase();
    var host = d.querySelector ? d.querySelector('.pe-list') : null;
    if (host && lastCrew && lastCrew.v && lastCrew.v.all) {
      var u = user(lastCrew.m);
      typedFor = typed && u ? { at: openingNow(), user: String(u.id), typed: typed } : null;
      /* The same words draw nothing again. `change` comes again when a press on a found row takes the cursor out of
       * the box, between the press going down and coming up; rows drawn again then are new rows under the finger, and
       * the press reached none of them (round 6's real-browser check 5: "press 1 on Zz Test Lastrow's row opened
       * nothing"). A list the screen drew says what it was drawn for (`data-pe-q`, round 6b returned): nothing for
       * the whole list, the kept words for the people a redraw found with them. So the first words typed always draw,
       * and the kept words pressed out of the box draw nothing again. */
      if (host.__peQ === undefined && typeof host.getAttribute === 'function') host.__peQ = host.getAttribute('data-pe-q');
      if (host.__peQ === q) return;
      host.__peQ = q;
      crewLimit = CREW_CAP;
      var v = lastCrew.v, m = lastCrew.m;
      host.innerHTML = q ? foundHtml(m, v, raw) : crewList(m, v);
      return;
    }
    var list2 = d.querySelectorAll('.pe-person'), i, shown = 0;
    for (i = 0; i < list2.length; i++) {
      var hit = !q || String(list2[i].textContent || '').toLowerCase().indexOf(q) >= 0;
      list2[i].hidden = !hit;
      if (hit) shown++;
    }
    /* The count line is kept honest while the box is being typed in — a list
     * that says "164 shown" over three visible rows is the kind of small lie
     * that teaches people not to read the line at all. Only its text changes;
     * nothing is measured and nothing is re-rendered. */
    var line = d.querySelector ? d.querySelector('.pe-count') : null;
    if (line && 'textContent' in line) {
      line.textContent = say('peCount', { total: group(list2.length), shown: group(shown) });
    }
  }

  function paramsNow() {
    var r = router();
    var c = r && r.current ? r.current() : null;
    return (c && c.id === ID && c.params) || null;
  }

  // The route, not a sheet: a sheet two people hold at once is the whole-record
  // last-write-wins problem (`v2-ux.md §6`).
  function go(id) {
    // A person opened (or the list): any number shown whole is masked again (round 6 returned, point 2).
    shownFull = null;
    openings++;
    var r = router();
    if (r && r.go) r.go(ID, id ? { id: id } : null);
    else redraw();
  }
  function inPlace() { if (root.GsHistory && typeof root.GsHistory.inPlace === 'function') root.GsHistory.inPlace(); }

  /* The model an action works from. `Shell.mount` hands `render` the frame's
   * own model and does not export it, so an action rebuilds it from the same
   * sources the frame uses rather than keeping a copy of the last render's: a
   * screen holding a stale model is a screen writing against data that moved. */
  function model() {
    var S = (root && root.S) || {};
    var b = (root && root.Boot) || null;
    var d = doc();
    var el = d && d.documentElement;
    var dens = (el && el.getAttribute && el.getAttribute('data-density'))
      || (b && b.density ? b.density() : 'yard');
    var rep = (b && b.replica ? b.replica() : null) || { behind: 0, complete: false };
    var i = {};
    try { var s = sync(); i = s && s.info ? s.info() : {}; } catch (e) { i = {}; }
    return { route: ID, params: paramsNow(), role: (S.user && S.user.role) || null,
             user: S.user || null, cache: S.cache || {},
             density: dens === 'desk' ? 'desk' : 'yard',
             replica: rep, stale: rep.complete !== true,
             // Not `lastError`: a refused session or a server error is not a
             // missing network (audit A1/A2). Shell.isOffline() is the same rule.
             offline: !!(i.status === 'offline'
                         || (root.navigator && root.navigator.onLine === false)) };
  }

  function sheet(title, html, opts) {
    var V = overlay();
    if (V && typeof V.openSheet === 'function') V.openSheet(title, html, opts);
  }

  function closeSheet() {
    var V = overlay();
    if (V && typeof V.closeSheet === 'function') V.closeSheet();
  }

  function toast(text, kind) {
    var V = overlay();
    if (V && typeof V.toast === 'function') V.toast(text, { kind: kind });
  }

  function confirmDialog(text, opts) {
    var V = overlay();
    if (V && typeof V.confirmDialog === 'function') return V.confirmDialog(text, opts);
    return { then: function () { return this; } };
  }

  /* While a write is in flight the control says what it is doing — no spinner,
   * no animation. `aria-disabled`, not `disabled`: the label has to stay
   * readable, and this is the one case the foundation allows it. */
  function working(el, word) {
    if (!el || !el.setAttribute) return;
    el.setAttribute('aria-disabled', 'true');
    if (typeof el.textContent === 'string' || el.textContent === '') el.textContent = word;
  }

  function field(id) {
    var d = doc();
    var el = d && d.getElementById ? d.getElementById(id) : null;
    return el && el.value != null ? String(el.value) : '';
  }

  function uid(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function stamp() {
    var s = sync();
    try { return s && s.now ? s.now() : Date.now(); } catch (e) { return Date.now(); }
  }

  function personOf(el) {
    var m = model();
    var id = el && el.getAttribute ? el.getAttribute('data-person') : null;
    if (!id) {
      var p = paramsNow();
      id = p && p.id;
    }
    return byId(live(list(m, 'drivers')), id);
  }

  function selectOf(id, items, cur, prompt) {
    // `prompt`: a first option that is chosen and cannot be chosen again, so nothing the person did not pick is.
    var out = prompt ? '<option value="" disabled' + (cur == null ? ' selected' : '') + '>' + esc(prompt) + '</option>' : '', i;
    for (i = 0; i < items.length; i++) {
      out += '<option value="' + esc(items[i].key) + '"'
        + (cur === items[i].key ? ' selected' : '') + '>' + esc(say(items[i].word)) + '</option>';
    }
    return '<select class="select" id="' + esc(id) + '">' + out + '</select>';
  }

  function labelled(word, inner) {
    return '<label class="field"><span class="num-l">' + esc(say(word)) + '</span>' + inner + '</label>';
  }

  /* ---------- the conversation log write (§2.6) -------------------------- */

  /* The sheet SAYS the record cannot be changed before the text box, not after:
   * the reader has to know what kind of writing this is before they write. */
  function noteSheet(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !canLog(m, d)) return;           // rule 2, on the write path too
    sheet(say('peLogWrite'),
      '<p class="pe-label">' + esc(say('peLogGuard')) + '</p>'
      + labelled('peLogKind', selectOf('pe-kind', NOTE_KINDS, 'talked'))
      + '<label class="field"><span class="num-l">' + esc(say('peLogWhat')) + '</span>'
      + '<textarea class="field" id="pe-note" rows="4"></textarea></label>'
      + '<p class="pe-hint">' + esc(say('peLogNotSaved')) + '</p>'
      + btn('peLogSave', say('peLogSave'), 'btn-primary pe-wide', { person: d.id }));
  }

  function saveNote(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    var text = field('pe-note').replace(/^\s+|\s+$/g, '');
    if (!d || !canLog(m, d) || !D || writing) return;
    if (!text) { el.setAttribute('aria-disabled', 'true'); return; }
    var u = user(m) || {};
    var now = stamp();
    working(el, say('peSaving'));
    writing = true;
    /* Existing fields only, in v1's own shape (`saveCrewNote`). Under
     * whole-record last-write-wins a field v2 invents is erased the next time a
     * v1 device writes the record. */
    var rec = { id: uid('cn-'), crewId: d.id, at: now, by: u.id || null,
                kind: field('pe-kind') || 'talked', text: text,
                scoreAt: null, starsAt: null, reviewsAt: 0,
                createdAt: now, updatedAt: now };
    var sc = scoreIndex(m)[d.id];
    if (sc && sc.score != null) rec.scoreAt = sc.score;
    Promise.resolve(D.put('crewnotes', rec)).then(function () {
      writing = false;
      closeSheet();
      // Round 5 (audit D5): the log shows the note at once, not after a reload -- drawn first, then said.
      afresh().then(function () { toast(say('peLogSaved'), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ---------- an incident ------------------------------------------------ */

  /* insurance-claim-mail-ui.md section 1: the sheet takes the bus (his seat's, or one picked: "Not this bus") and up to
   * six photos, through the photo queue, never kept inline only. After an Accident it offers the claim in place. */
  var INC_PHOTOS = 6;
  var INC_BUS_PICK = 'pe-inc-bus';
  var incPhotos = [];               // the open incident sheet's photos, held until Save

  function incBusPicker(m) {
    var P = root.Picker;
    if (!P || typeof P.html !== 'function') return '';
    var buses = live(list(m, 'buses'));
    if (typeof P.source === 'function') {
      P.source(INC_BUS_PICK, function () {
        return buses.map(function (b) { return { id: b.id, label: String(b.regNo || b.id) }; });
      });
    }
    // Opens with nothing chosen (the picker's rule 1): a pre-chosen bus is how a claim goes out for the wrong vehicle.
    return P.html({ name: INC_BUS_PICK, label: say('peIncFindBus') });
  }

  // The bus line: his seat's bus with "Not this bus", or, with no seat, the picker at once.
  function incBusHtml(m, d) {
    var seat = seatOf(m, d);
    var reg = seat && seat.busId ? regOf(m, seat.busId) : '';
    var body = (seat && seat.busId && reg)
      ? '<p class="pe-claim-fact">' + esc(say('peIncBusSeat', { reg: reg })) + '</p>'
        + btn('peIncBusOther', say('peIncBusOther'), 'btn-quiet')
      : '<p class="pe-hint">' + esc(say('peIncNoSeat')) + '</p>' + incBusPicker(m);
    return '<div class="v2form" data-pe-incbus data-bus="' + esc(seat && seat.busId && reg ? seat.busId : '') + '">'
      + '<span class="num-l">' + esc(say('peIncBus')) + '</span>' + body + '</div>';
  }

  function incPhotosHtml(accident) {
    var tiles = incPhotos.map(function (p) { return { url: p, pending: true }; });
    var grid = typeof root.photoGrid === 'function'
      ? root.photoGrid(tiles, { capture: true, max: INC_PHOTOS, label: say('phAdd'), name: 'peIncPhoto' }) : '';
    return grid + '<p class="photos-hint" data-pe-inchint' + (accident ? '' : ' hidden') + '>' + esc(say('peIncPhotosHint')) + '</p>';
  }

  function incidentSheet(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !can(m, 'logIncident')) return;
    var kinds = [], k;
    for (k in INCIDENT) if (has(INCIDENT, k)) kinds.push({ key: k, word: INCIDENT[k].word });
    incPhotos = [];
    sheet(say('peIncLog'),
      '<div class="v2form" data-sheet="incident">'
      + labelled('peIncKind', selectOf('pe-inc-kind', kinds, 'scratch'))
      + incBusHtml(m, d)
      + '<label class="num"><span class="num-l">' + esc(say('peIncCostField')) + '</span>'
      + '<input class="field num-in" id="pe-inc-cost" type="text" inputmode="numeric" pattern="[0-9]*"'
      + ' autocomplete="off" enterkeyhint="done" data-kind="whole"></label>'
      + '<label class="field"><span class="num-l">' + esc(say('peIncNote')) + '</span>'
      + '<textarea class="field" id="pe-inc-note" rows="3"></textarea></label>'
      + '<div class="v2form"><span class="num-l">' + esc(say('peIncPhotos')) + '</span><div data-pe-incphotos>' + incPhotosHtml(false) + '</div></div>'
      + btn('peIncSave', say('peLogSave'), 'btn-primary pe-wide', { person: d.id })
      + '</div>');
  }

  function incSheetEl(sel) {
    var dd = doc();
    return dd && dd.querySelector ? dd.querySelector('[data-sheet="incident"] ' + sel) : null;
  }

  // "Not this bus": the line, not the sheet, gives way to the picker, its cursor in the box.
  function incBusOther() {
    var host = incSheetEl('[data-pe-incbus]');
    if (!host) return;
    host.setAttribute('data-bus', '');
    host.innerHTML = '<span class="num-l">' + esc(say('peIncBus')) + '</span>' + incBusPicker(model());
    var q = host.querySelector ? host.querySelector('[data-pk-q]') : null;
    if (q && typeof q.focus === 'function') q.focus();
  }

  // The bus the incident is written with: the picked one, else his seat's, else none (v1 writes null too).
  function incBusChosen() {
    var host = incSheetEl('[data-pe-incbus]');
    if (!host) return null;
    var pk = host.querySelector ? host.querySelector('[data-picker]') : null;
    var picked = pk && root.Picker && typeof root.Picker.value === 'function' ? root.Picker.value(pk) : '';
    return picked || host.getAttribute('data-bus') || null;
  }

  function incPhotoTaken(t) {
    var file = t.files && t.files[0];
    var V2 = root.V2;
    if (!file || !V2 || typeof V2.shrinkPhoto !== 'function') return;
    V2.shrinkPhoto(file, 900).then(function (data) {
      try { t.value = ''; } catch (e) { /* the next choice still fires */ }
      if (!data || incPhotos.length >= INC_PHOTOS) return;
      incPhotos.push(data);
      var box = incSheetEl('[data-pe-incphotos]');
      if (box) box.innerHTML = incPhotosHtml(field('pe-inc-kind') === 'accident');
    });
  }

  // The hint under the photos is drawn only for an Accident; nothing else on the sheet moves.
  function incKindChanged() {
    var hint = incSheetEl('[data-pe-inchint]');
    if (hint) hint.hidden = field('pe-inc-kind') !== 'accident';
  }

  function saveIncident(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    if (!d || !can(m, 'logIncident') || !D || writing) return;
    var u = user(m) || {};
    working(el, say('peSaving'));
    writing = true;
    var cost = Number(String(field('pe-inc-cost')).replace(/[^0-9]/g, ''));
    var photos = incPhotos.slice(0, INC_PHOTOS);
    var rec = { id: uid('inc-'), driverId: d.id, type: field('pe-inc-kind') || 'other',
                at: stamp(), cost: isFinite(cost) ? cost : 0,
                note: field('pe-inc-note').replace(/^\s+|\s+$/g, ''), by: u.id || null,
                busId: incBusChosen() };
    var S = sync();
    if (photos.length) {
      rec.photos = photos;
      // Marked as this phone's in the very write that puts the bytes on the record (v2/sync.js markTaken).
      if (S && typeof S.markTaken === 'function') photos.forEach(function (p) { try { S.markTaken(rec, 'photos', p); } catch (e) { /* still on the record */ } });
    }
    Promise.resolve(D.put('incidents', rec)).then(function () {
      writing = false;
      incPhotos = [];
      if (S && typeof S.queuePhoto === 'function') {
        photos.forEach(function (p) { try { S.queuePhoto('incidents', rec.id, 'photos', p); } catch (e) { /* still on the record */ } });
      }
      if (rec.type === 'accident' && root.Claim && typeof root.Claim.open === 'function') { accidentSaved(rec); redraw(); return; }
      closeSheet();
      redraw();
    }, function () {
      writing = false;
      el.removeAttribute && el.removeAttribute('aria-disabled');
      if (typeof el.textContent === 'string') el.textContent = say('peLogSave');
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* After an Accident the sheet is NOT closed: its body is replaced in place (the sheet does not open again, so it
   * does not play its entry again), offering the claim (insurance-claim-mail-ui.md 1.3). */
  function accidentSaved(rec) {
    var dd = doc();
    var host = dd && dd.querySelector ? dd.querySelector('[data-sheet="incident"]') : null;
    if (!host) { closeSheet(); return; }
    host.innerHTML = '<p class="pe-claim-state" data-mounted>' + '<span class="pe-claim-ok">' + draw('ok', DMARK) + '</span> '
      + esc(say('pcAccidentSaved')) + '</p>'
      + '<button type="button" class="btn btn-primary pe-wide" data-act="pcPrepare" data-incident="' + esc(rec.id) + '">'
      + draw('doc', DMARK) + ' ' + esc(say('pcPrepare')) + '</button>'
      + btn('pcNotNow', say('pcNotNow'), 'btn-quiet pe-wide');
  }

  function openClaim(el) {
    var id = el && el.getAttribute ? el.getAttribute('data-incident') : null;
    var C = root.Claim;
    if (id && C && typeof C.open === 'function' && can(model(), 'logIncident')) C.open(id);
  }

  /* ---------- the coaching decision -------------------------------------- */

  function decide(el, decision) {
    var m = model();
    var s = sync();
    var d = personOf(el);
    var noteId = el && el.getAttribute ? el.getAttribute('data-note') : null;
    if (!noteId || !d || !canCoach(m, d) || !s || typeof s.coachDecide !== 'function') return;
    if (m.offline || writing) return;
    working(el, say('peCoachSending'));
    writing = true;
    Promise.resolve(s.coachDecide(noteId, decision)).then(function () {
      writing = false;
      toast(say(decision === 'approve' ? 'peCoachSent' : 'peCoachSkipped'), 'ok');
      redraw();
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ---------- documents: the write path, behind the same predicate ------- */

  function docSheet(el) {
    var m = model();
    var d = personOf(el);
    /* RULE 1 ON THE WRITE PATH. The original bug was on both paths, so the
     * predicate is the same one the card uses — not a second reading of it. */
    if (!d || !canDocs(m, d)) return;
    if (m.offline) { toast(say('peNeedsNet'), 'warn'); return; }
    pendingPhoto = '';
    var kind = (el && el.getAttribute && el.getAttribute('data-kind')) || 'license';
    var cap = typeof root.photoCapture === 'function' ? root.photoCapture(say('peDocAdd'), 'peDoc') : '';
    sheet(say('peDocAdd'),
      /* v2form: the sheet's controls sit in this wrapper, not straight in .ov-body, so the body's own spacing rule
       * cannot reach them (the layout sweep, "gap": the kind's box on the photo with 0 px). The grid's gap does. */
      '<div class="v2form" data-pe-doc="' + esc(d.id) + '">'
      + labelled('peDocs', selectOf('pe-doc-kind', DOCS, kind))
      + '<div class="photos">' + cap + '</div>' + errLine('pe-doc-photo')
      + '<div class="v2form" data-pe-docfields>' + docFields(m, d, kind) + '</div>'
      + btn('peDocSave', say('peSaveDoc'), 'btn-primary pe-wide', { person: d.id })
      + '</div>');
  }

  /* Round 9, item 3: the number and the expiry, for the kinds that carry them (the old app's DRIVER_DOCS), filled
   * from what is on the record. A stored Aadhaar opens masked and read-only, with "Show full number" for the logins
   * that may see it whole (mayReveal) and "Change" (the old app's revealDocNum and editDocNum). */
  var docNumCur = '';
  function docFields(m, d, kind) {
    var cur = ((d && d.docs) || {})[kind] || {}, out = '';
    var num = cur.number ? String(cur.number) : '';
    docNumCur = num;
    if (DOC_NUM[kind]) {
      var masked = kind === 'aadhaar' && !!num;
      out += textBox('pe-doc-num', say('peNumberOf', { doc: say(docWord(kind)) }), masked ? maskAadhaar(num) : num,
                     ' placeholder="' + esc(say('peEnterIt')) + '"' + (masked ? ' readonly' : ''));
      if (masked) {
        out += '<div class="pe-docnum">' + (mayReveal(m) ? btn('peDocNumShow', say('peShowNum'), 'btn-quiet', { person: d.id }) : '')
          + btn('peDocNumChange', say('peChange'), 'btn-quiet', { person: d.id }) + '</div>';
      }
    }
    if (DOC_EXP[kind]) out += dateBox('pe-doc-exp', say('peExpiryDate'), cur.expiry ? utcDay(cur.expiry) : '');
    return out;
  }
  function repaintDocFields() {
    var m = model(), d0 = doc();
    var box = d0 && d0.querySelector ? d0.querySelector('[data-pe-doc]') : null;
    var host = box && box.querySelector ? box.querySelector('[data-pe-docfields]') : null;
    if (!host) return;
    var person = byId(live(list(m, 'drivers')), box.getAttribute('data-pe-doc'));
    host.innerHTML = docFields(m, person, field('pe-doc-kind') || 'license');
  }
  function docNumShow() {
    var m = model(), d0 = doc();
    if (!mayReveal(m)) return;
    var inp = d0 && d0.getElementById ? d0.getElementById('pe-doc-num') : null;
    if (inp) inp.value = docNumCur;
  }
  function docNumChange() {
    var d0 = doc();
    var inp = d0 && d0.getElementById ? d0.getElementById('pe-doc-num') : null;
    if (!inp) return;
    inp.value = '';
    if (inp.removeAttribute) inp.removeAttribute('readonly');
    if (typeof inp.focus === 'function') inp.focus();
    docNumCur = '';
  }

  /* A capture's bytes. The upload is attempted and the DATA URL is the fallback
   * — the record keeps the photograph either way, so a capture is never thrown
   * away because the network was not there. */
  function takePhoto(t) {
    if (!t.files || !t.files[0]) return;
    var file = t.files[0];
    /* A document's picture is made small first, at 1400 px as the old app makes a document (uploadDocFile,
     * app.js:862; round 3, returned). A PDF, if one is ever taken here, stays as it is: the capture takes images. */
    var V2 = root.V2;
    var read = /pdf/i.test(String(file.type || '')) ? whole(file)
      : (V2 && typeof V2.shrinkPhoto === 'function' ? V2.shrinkPhoto(file, 1400) : Promise.resolve(''));
    read.then(function (data) {
      if (!data) return;
      pendingPhoto = data;
      var s = sync();
      if (!s || typeof s.uploadPhoto !== 'function') return;
      Promise.resolve(s.uploadPhoto(data)).then(function (url) {
        if (url) pendingPhoto = url;
      }, function () { /* the data URL stands: the photograph is not lost */ });
    });
  }
  function whole(file) {
    return new Promise(function (res) {
      try {
        var fr = new root.FileReader();
        fr.onload = function () { res(String(fr.result || '')); };
        fr.onerror = function () { res(''); };
        fr.readAsDataURL(file);
      } catch (e) { res(''); }
    });
  }

  /* The document is replaced WHOLE, as the old app's saveDriverDoc writes it and as the server's keyed map keeps it:
   * its photo (a new one, else the one it has), the back if it has one, who and when, the number and the expiry. A new
   * document needs its photo (the old app's cbDocNeedPhoto); one that has a photo takes its number and expiry alone. */
  function docEntry(prev, photo, numTyped, expTyped, by) {
    var entry = { photo: photo, at: stamp(), by: by || null };
    if (prev && prev.photoBack) entry.photoBack = prev.photoBack;
    if (numTyped !== null) {
      var v = trimmed(numTyped);
      // A masked field nobody touched still reads "XXXX XXXX 1234": saving that would put the mask over the number.
      entry.number = (/^X{4}/i.test(v) || (!v && docNumCur)) ? docNumCur : v;
    }
    if (expTyped) entry.expiry = utcMidnight(expTyped);
    return entry;
  }

  function saveDoc(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    if (!d || !canDocs(m, d) || !D || writing) return;
    var key = field('pe-doc-kind') || 'license';
    var prev = ((d.docs || {})[key]) || null;
    var photo = pendingPhoto || (prev && prev.photo) || '';
    if (!flagField('pe-doc-photo', photo ? '' : say('peDocNeedPhoto'))) return;
    var d0 = doc();
    var numEl = DOC_NUM[key] && d0 && d0.getElementById ? d0.getElementById('pe-doc-num') : null;
    var entry = docEntry(prev, photo, numEl ? String(numEl.value == null ? '' : numEl.value) : null,
                         DOC_EXP[key] ? field('pe-doc-exp') : '', (user(m) || {}).id);
    working(el, say('peSaving'));
    writing = true;
    fresh(d).then(function (cur) {
      var docs = {}, k;
      for (k in (cur.docs || {})) if (has(cur.docs, k)) docs[k] = cur.docs[k];
      docs[key] = entry;
      // The whole record, with one field changed: the store is whole-record
      // last-write-wins and a partial put is a record with holes in it.
      var rec = copyOf(cur);
      rec.docs = docs;
      rec.updatedAt = stamp();
      return D.put('drivers', rec);
    }).then(function () {
      writing = false;
      pendingPhoto = '';
      closeSheet();
      afresh().then(function () { redraw(); toast(say('peDocSaved'), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ---------- round 9, item 3: a crew member's record, changed again (the old app's sheets) ------------------
   * Edit details (sheetCrewProfile, saveCrewProfile), Archive and Bring back (archiveCrew, restoreCrew), a
   * document's number and expiry (sheetDriverDoc, saveDriverDoc) and the joining form (sheetAddCrew, saveCrew,
   * commitNewCrew), for the three logins that write a crew record (manageDrivers). Salary only with `money`. A field
   * a login is not sent is not drawn for it, and a field not drawn is never written: every write is the record read
   * again, copied key by key, with only the drawn fields changed. */

  // The old app's nine blood groups (app.js BLOOD), the empty one first.
  var BLOOD = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
  // Which documents carry a number, and which an expiry: the old app's DRIVER_DOCS.
  var DOC_NUM = { license: true, aadhaar: true, pan: true };
  var DOC_EXP = { license: true, police: true, medical: true };
  var SEAT_WORDS = { d1: 'peSeatD1', d2: 'peSeatD2', con: 'peSeatCon' };

  function titleCase(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\b([a-z])/g, function (x, c) { return c.toUpperCase(); });
  }
  function digitsOf(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function phoneKey(s) { var d = digitsOf(s); return d.length >= 10 ? d.slice(-10) : ''; }
  function idKey(s) { return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function licenceNo(d) {
    return trimmed(d && d.license) || trimmed(((d && d.docs && d.docs.license) || {}).number);
  }
  function aadhaarNo(d) { return trimmed(((d && d.docs && d.docs.aadhaar) || {}).number); }
  function docWord(key) { for (var i = 0; i < DOCS.length; i++) if (DOCS[i].key === key) return DOCS[i].word; return 'peDocs'; }

  /* A date as a record holds it: a stamp, or a day written as text (an imported roster's "1988-04-02"). Read either
   * way, as the old app reads them (new Date(v)), so a sheet saved untouched loses neither. */
  function asDate(v) {
    if (v == null || v === '') return null;
    var t = new Date(typeof v === 'number' ? v : String(v));
    return isNaN(t.getTime()) ? null : t;
  }
  // A date's LOCAL day as a date box holds it, and back to local midnight, as the old app keeps joining and birth.
  function dayBox(v) {
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    var t = asDate(v);
    return t ? t.getFullYear() + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate()) : '';
  }
  function localMidnight(v) { var t = Date.parse(String(v) + 'T00:00:00'); return t === t ? t : null; }
  // A document's expiry as the old app's document sheet keeps and shows it: the day's UTC midnight.
  function utcDay(v) { var t = asDate(v); return t ? t.toISOString().slice(0, 10) : ''; }
  function utcMidnight(v) { var t = Date.parse(String(v)); return t === t ? t : null; }

  function textBox(id, label, value, extra) {
    return '<label class="field"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field" id="' + esc(id) + '" type="text" autocomplete="off" value="' + esc(value == null ? '' : value) + '"'
      + (extra || '') + ' aria-invalid="false"></label>';
  }
  function dateBox(id, label, value) {
    return '<label class="field"><span class="num-l">' + esc(label) + '</span>'
      + '<input class="field" id="' + esc(id) + '" type="date" value="' + esc(value || '') + '"></label>';
  }
  function bloodBox(id, cur) {
    var out = '', i;
    for (i = 0; i < BLOOD.length; i++) {
      out += '<option value="' + esc(BLOOD[i]) + '"' + (BLOOD[i] === String(cur || '') ? ' selected' : '') + '>' + esc(BLOOD[i]) + '</option>';
    }
    return '<label class="field"><span class="num-l">' + esc(say('peBlood')) + '</span><select class="select" id="' + esc(id) + '">'
      + out + '</select></label>';
  }
  // A field that is refused says so in words under it, with aria-invalid (the --bad border), never by colour alone.
  function errLine(id) { return '<span class="pe-err" data-err="' + esc(id) + '" role="alert" hidden></span>'; }
  function flagField(id, message) {
    var d = doc();
    var inp = d && d.getElementById ? d.getElementById(id) : null;
    var er = d && d.querySelector ? d.querySelector('[data-err="' + id + '"]') : null;
    if (inp && inp.setAttribute) {
      inp.setAttribute('aria-invalid', message ? 'true' : 'false');
      if (message && typeof inp.focus === 'function') inp.focus();
    }
    if (er) {
      er.textContent = message || '';
      if (message) er.removeAttribute('hidden'); else er.setAttribute('hidden', '');
    }
    return !message;
  }
  function copyOf(d) { var rec = {}, k; for (k in d) if (has(d, k)) rec[k] = d[k]; return rec; }
  // The record as it is now in the database (another device's write may have come in), else the one in hand.
  function fresh(d) {
    var D = db();
    return Promise.resolve(D && typeof D.get === 'function' ? D.get('drivers', String(d.id)) : null)
      .then(function (cur) { return cur || d; }, function () { return d; });
  }
  function dutyApi() { return (root && root.Duty) || null; }
  function dutyRow(d, busId, reason) {
    var at = stamp();
    // No `by`: the server stamps it from the token (04 §4.4), as the Duty board's own rows.
    return { id: 'dl-' + at.toString(36) + '-' + String(d.id) + '-' + Math.random().toString(36).slice(2, 6),
             at: at, crewId: String(d.id), crewName: d.name || '', role: crewRoleOf(d),
             busId: busId == null ? null : String(busId), regNo: '', reason: reason };
  }

  /* EDIT DETAILS: the old app's fields in its order. Not in it, as there: licence, Aadhaar, bus, role, photo. */
  function editSheet(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || gone(d)) return;
    sheet(say('peEditDetails') + ' — ' + (d.name || ''),
      textBox('pe-e-name', say('peFullName'), d.name) + errLine('pe-e-name')
      + textBox('pe-e-phone', say('pePhoneField'), d.phone, ' inputmode="tel"')
      + textBox('pe-e-phone2', say('peAltPhoneField'), d.altPhone, ' inputmode="tel"')
      + dateBox('pe-e-joined', say('peJoinDate'), dayBox(d.joinedAt))
      + dateBox('pe-e-dob', say('peDob'), dayBox(d.dob))
      + textBox('pe-e-addr', say('peAddress'), d.address)
      + bloodBox('pe-e-blood', d.bloodGroup)
      + (canSalary(m) ? textBox('pe-e-sal', say('peSalaryField'), d.salaryMonthly ? String(d.salaryMonthly) : '', ' inputmode="numeric"') : '')
      + textBox('pe-e-emg', say('peEmgName'), d.emgName)
      + textBox('pe-e-emgph', say('peEmgPhone'), d.emgPhone, ' inputmode="tel"')
      + textBox('pe-e-emgrel', say('peEmgRel'), d.emgRelation)
      + textBox('pe-e-ref', say('peRefName'), d.refName)
      + textBox('pe-e-refph', say('peRefPhone'), d.refPhone, ' inputmode="tel"')
      + btn('peEditSave', say('peSave'), 'btn-primary pe-wide', { person: d.id }));
  }

  function dupLine(m, x) {
    return [x.name || x.id, say(crewRoleOf(x) === 'conductor' ? 'peRoleConductor' : 'peRoleDriver'),
            x.busId ? regOf(m, x.busId) : ''].filter(Boolean).join(' · ');
  }

  function saveEdit(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || gone(d) || !db() || writing) return;
    var name = titleCase(trimmed(field('pe-e-name'))).replace(/\s+/g, ' ');
    if (!flagField('pe-e-name', name ? '' : say('peNeedNameNotEmpty'))) return;
    var phone = trimmed(field('pe-e-phone'));
    // A phone already on another active record asks once, as the old app (crewDuplicates, active ones only).
    var others = phoneKey(phone) ? live(list(m, 'drivers')).filter(function (x) {
      return String(x.id) !== String(d.id) && !gone(x) && (phoneKey(x.phone) === phoneKey(phone));
    }) : [];
    var vals = {
      name: name, phone: phone, altPhone: trimmed(field('pe-e-phone2')), joined: field('pe-e-joined'), dob: field('pe-e-dob'),
      address: trimmed(field('pe-e-addr')), bloodGroup: field('pe-e-blood'), salary: canSalary(m) ? field('pe-e-sal') : null,
      emgName: trimmed(field('pe-e-emg')), emgPhone: trimmed(field('pe-e-emgph')), emgRelation: trimmed(field('pe-e-emgrel')),
      refName: trimmed(field('pe-e-ref')), refPhone: trimmed(field('pe-e-refph'))
    };
    if (!others.length) return writeEdit(el, d, vals);
    confirmDialog(say('peDupPhoneOn') + ' ' + others.map(function (x) { return dupLine(m, x); }).join('; ') + '. ' + say('peSaveAnyway'),
      { title: say('peEditDetails'), yes: say('peSave') }).then(function (yes) { if (yes) writeEdit(el, d, vals); });
  }

  // The fields of the sheet onto the record read again; a date left as it was shown keeps the stamp it had.
  function editPatch(d, vals) {
    var rec = copyOf(d);
    rec.name = vals.name;
    rec.phone = vals.phone;
    rec.altPhone = vals.altPhone;
    if (vals.joined && vals.joined !== dayBox(d.joinedAt)) rec.joinedAt = localMidnight(vals.joined);
    rec.dob = !vals.dob ? null : (vals.dob === dayBox(d.dob) ? d.dob : localMidnight(vals.dob));
    rec.address = vals.address;
    rec.bloodGroup = vals.bloodGroup;
    if (vals.salary !== null && vals.salary !== undefined) rec.salaryMonthly = Number(digitsOf(vals.salary)) || 0;
    rec.emgName = vals.emgName;
    rec.emgPhone = vals.emgPhone;
    rec.emgRelation = vals.emgRelation;
    rec.refName = vals.refName;
    rec.refPhone = vals.refPhone;
    rec.updatedAt = stamp();
    return rec;
  }

  function writeEdit(el, d, vals) {
    var D = db();
    working(el, say('peSaving'));
    writing = true;
    fresh(d).then(function (cur) { return D.put('drivers', editPatch(cur, vals)); }).then(function () {
      writing = false;
      closeSheet();
      afresh().then(function () { redraw(); toast(say('peDetailsSaved'), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ARCHIVE: not a departure -- no reason, no rehire flag, and his bus stays on the record, so bringing him back
   * restores what he drove (the old app's archiveCrew). What is still open in his name is said first (crewOpenWork):
   * his open trip, and the open job cards his login is on. The server stops an archived person's login
   * (`_sync_disabled_login`), and the question and the note say so. */
  function onCardOf(c, uid) {
    var a = Array.isArray(c.assignees) && c.assignees.length ? c.assignees : (c.assignedTo ? [{ userId: c.assignedTo }] : []), i;
    for (i = 0; i < a.length; i++) if (a[i] && a[i].userId === uid) return true;
    return false;
  }
  function openWorkOf(d, trips, cards) {
    var out = [], f = fmtOf(), i;
    var money = function (v) { return f && typeof f.rupees === 'function' ? f.rupees(v) : String(v); };
    for (i = 0; i < (trips || []).length; i++) {
      var t = trips[i];
      if (!t || t._deleted || String(t.driverId) !== String(d.id) || t.status !== 'active') continue;
      var spent = 0, e = Array.isArray(t.expenses) ? t.expenses : [], j;
      for (j = 0; j < e.length; j++) spent += Number(e[j] && e[j].amount) || 0;
      out.push(say('peOpenTrip', { allowance: money(Number(t.allowance) || 0), spent: money(spent) }));
      break;
    }
    if (d.userId) {
      var n = 0;
      for (i = 0; i < (cards || []).length; i++) {
        var c = cards[i];
        if (c && !c._deleted && (c.status === 'open' || c.status === 'in-progress') && onCardOf(c, d.userId)) n++;
      }
      if (n) out.push(say('peOpenJobs', { n: n }, n));
    }
    return out;
  }
  function archive(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || gone(d) || !D || writing) return;
    var all = function (store) { return Promise.resolve(typeof D.all === 'function' ? D.all(store) : []).then(null, function () { return []; }); };
    return Promise.all([all('trips'), all('jobcards')]).then(function (r) {
      var open = openWorkOf(d, r[0], r[1]);
      if (!open.length) return writeArchive(el, d, m);
      return confirmDialog(say('peArchiveAsk', { name: d.name || '', open: open.join('; ') }) + ' ' + say('peArchiveLogin'),
        { title: say('peArchive'), yes: say('peArchive'), danger: true })
        .then(function (yes) { if (yes) return writeArchive(el, d, m); });
    });
  }
  function writeArchive(el, d0, m) {
    var D = db();
    var at = seatOf(m, d0);                       // the seat he held, by the one seat rule
    working(el, say('peSaving'));
    writing = true;
    return fresh(d0).then(function (cur) {
      var rec = copyOf(cur);
      rec.status = 'archived';
      rec.archivedAt = stamp();
      rec.updatedAt = stamp();
      return Promise.resolve(D.put('drivers', rec)).then(function () {
        // His seat is empty from now: one duty row, as the old app's putCrew writes when his duty bus changes.
        if (at && cur.busId) return D.put('dutylog', dutyRow(cur, null, 'archived'));
      });
    }).then(function () {
      writing = false;
      afresh().then(function () { redraw(); toast(say('peArchivedToast', { name: d0.name || '' }) + ' ' + say('peArchiveLogin'), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* BRING BACK: active again, and back in his seat as the old app's _takeSeat, written by the Duty board's own seat
   * writer (Duty.seat: the record's seat, the duty row, the bus's old-app field), so the board, People and the old app
   * read one seat. A seat that is someone else's now is asked about first, naming him; Cancel writes nothing. */
  function seatFor(m, d, busId) {
    if (!busId) return null;
    if (crewRoleOf(d) === 'conductor') return 'con';
    if (d.driverSlot === 1 || d.driverSlot === 2) return d.driverSlot === 2 ? 'd2' : 'd1';
    var s = seatsOf(m), on = s && typeof s.bus === 'function' ? s.bus(String(busId)) : null;
    return !on || !on.d1 ? 'd1' : (!on.d2 ? 'd2' : 'd1');
  }
  function holderOf(m, busId, key, notId) {
    var s = seatsOf(m), on = busId && s && typeof s.bus === 'function' ? s.bus(String(busId)) : null;
    var h = on && key ? on[key] : null;
    return h && String(h.id) !== String(notId) ? h : null;
  }
  function restore(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || d.status !== 'archived' || !db() || writing) return;
    var busId = d.busId ? String(d.busId) : null;
    var key = seatFor(m, d, busId);
    var other = holderOf(m, busId, key, d.id);
    if (!other) return writeRestore(el, d, busId, key, null);
    return confirmDialog(say('peRestoreSeatAsk', { seat: say(SEAT_WORDS[key]), bus: regOf(m, busId), other: other.name || '', name: d.name || '' }),
      { title: say('peRestore'), yes: say('peRestore') })
      .then(function (yes) { if (yes) return writeRestore(el, d, busId, key, other); });
  }
  function writeRestore(el, d0, busId, key, other) {
    var D = db(), Duty = dutyApi();
    working(el, say('peSaving'));
    writing = true;
    var p = Promise.resolve(true);
    if (other && Duty && typeof Duty.unseat === 'function') {
      p = Promise.resolve(Duty.unseat(busId, key, other.id)).then(function (ok) { if (ok === false) throw new Error('people: the seat was not emptied'); });
    }
    return p.then(function () { return fresh(d0); }).then(function (cur) {
      var rec = copyOf(cur);
      rec.status = 'active';
      rec.archivedAt = null;
      rec.rejoinedAt = stamp();
      rec.updatedAt = stamp();
      return D.put('drivers', rec);
    }).then(function () {
      if (busId && key && Duty && typeof Duty.seat === 'function') return Duty.seat(busId, key, d0.id);
    }).then(function () {
      writing = false;
      afresh().then(function () { redraw(); toast(say('peRestoredToast', { name: d0.name || '' }), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ---------- add a joiner, with duplicate detection (§2.7) -------------- */

  /* NEW JOINING (round 9, item 3): the old app's form in its order (sheetAddCrew). Name, phone and, for a driver,
   * the licence are needed, each refused under its own field; an Aadhaar is twelve digits. */
  function joinSheet() {
    var m = model();
    if (!can(m, 'manageDrivers')) return;
    dupSeen = false;
    pendingPhoto = '';
    var buses = live(list(m, 'buses')).slice().sort(function (a, b) {
      var x = String(a.regNo || a.id), y = String(b.regNo || b.id); return x < y ? -1 : x > y ? 1 : 0;
    });
    var opts = '<option value="">' + esc(say('peUnassigned')) + '</option>', i;
    for (i = 0; i < buses.length; i++) opts += '<option value="' + esc(buses[i].id) + '">' + esc(buses[i].regNo || buses[i].id) + '</option>';
    var cap = typeof root.photoCapture === 'function' ? root.photoCapture(say('peTakePhoto'), 'peFace') : '';
    sheet(say('peNewJoining'),
      labelled('peJoinRole', selectOf('pe-crew-role',
          [{ key: 'driver', word: 'peRoleDriver' }, { key: 'conductor', word: 'peRoleConductor' }], 'driver'))
      + '<div class="photos">' + cap + '</div>'
      + textBox('pe-name', say('peFullName') + ' *', '', ' placeholder="' + esc(say('peNamePh')) + '"') + errLine('pe-name')
      + textBox('pe-phone', say('pePhoneField') + ' *', '', ' inputmode="tel" placeholder="' + esc(say('pePh10')) + '"') + errLine('pe-phone')
      + textBox('pe-j-phone2', say('peAltPhoneField'), '', ' inputmode="tel"')
      + textBox('pe-j-lic', say('peLicenceNo'), '') + errLine('pe-j-lic')
      + dateBox('pe-j-licexp', say('peLicenceExp'), '')
      + textBox('pe-j-aadhaar', say('peAadhaarNo'), '', ' inputmode="numeric" placeholder="' + esc(say('pePh12')) + '"') + errLine('pe-j-aadhaar')
      + dateBox('pe-j-joined', say('peJoinDate'), dayBox(stamp()))
      + dateBox('pe-j-dob', say('peDob'), '')
      + '<label class="field"><span class="num-l">' + esc(say('peAssignBus')) + '</span><select class="select" id="pe-j-bus">' + opts + '</select></label>'
      + textBox('pe-j-addr', say('peAddress'), '')
      + bloodBox('pe-j-blood', '')
      + (canSalary(m) ? textBox('pe-j-sal', say('peSalaryField'), '', ' inputmode="numeric"') : '')
      + '<p class="pe-hint">' + esc(say('peEmgHint')) + '</p>'
      + textBox('pe-j-emg', say('peEmgName'), '', ' placeholder="' + esc(say('peFullName')) + '"')
      + textBox('pe-j-emgph', say('peEmgPhone'), '', ' inputmode="tel"')
      + textBox('pe-j-emgrel', say('peEmgRel'), '', ' placeholder="' + esc(say('peRelPh')) + '"')
      + textBox('pe-j-ref', say('peRefName'), '', ' placeholder="' + esc(say('peFullName')) + '"')
      + textBox('pe-j-refph', say('peRefPhone'), '', ' inputmode="tel"')
      + '<div class="pe-dup"></div>'
      + btn('peJoinSave', say('peAddToBank'), 'btn-primary pe-wide')
      + '<p class="pe-hint">' + esc(say('peDocsLater')) + '</p>');
  }

  function foldName(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').replace(/^ | $/g, '');
  }

  function last10(s) {
    var d = String(s == null ? '' : s).replace(/[^0-9]/g, '');
    return d.length > 10 ? d.slice(-10) : d;
  }

  /* Duplicate detection runs BEFORE the save, not after, and it is a local read
   * — so it works offline. Every status is searched, `active`, `left` and
   * `archived`, because the record the office is about to retype is most often
   * one that left. */
  function duplicates(m, name, phone, aadhaar, licence) {
    var all = live(list(m, 'drivers'));
    var n = foldName(name), p = last10(phone);
    // Round 9, item 3: the old app's crewDuplicates also matches the Aadhaar (8 digits or more) and the licence (5 or more).
    var aa = digitsOf(aadhaar), li = idKey(licence);
    var out = [], i;
    for (i = 0; i < all.length; i++) {
      var d = all[i];
      var hitName = n && foldName(d.name) === n;
      var hitPhone = p && (last10(d.phone) === p || last10(d.altPhone) === p);
      var hitAadhaar = aa.length >= 8 && digitsOf(aadhaarNo(d)) === aa;
      var hitLicence = li.length >= 5 && idKey(licenceNo(d)) === li;
      if (hitName || hitPhone || hitAadhaar || hitLicence) out.push({ d: d, byPhone: !!hitPhone, byAadhaar: hitAadhaar, byLicence: hitLicence });
    }
    return out;
  }

  function dupList(m, hits) {
    var out = '<p class="pe-label">' + esc(say('peDupTitle')) + '</p>', i;
    for (i = 0; i < hits.length; i++) {
      var d = hits[i].d;
      var bits = [d.name || d.id, say(crewRoleOf(d) === 'conductor' ? 'peRoleConductor' : 'peRoleDriver')];
      if (d.busId) bits.push(regOf(m, d.busId));
      // The exit DATE is behind rule 4; the status is not.
      if (d.status === 'left') bits.push(canDocs(m, d) && dateWords(d.leftAt)
        ? say('peLeftOn', { date: dateWords(d.leftAt) }) : say('peLeftAlready'));
      out += '<div class="v2row"><span class="lead">' + draw('person', MARK) + '</span>'
        + '<div class="txt"><div class="t">' + esc(bits.join(' · ')) + '</div></div>'
        + '<div class="act">'
        + (d.status === 'left'
          ? btn('peRehireDo', say('peDupBack'), 'btn-quiet', { person: d.id })
          : btn('peDupOpen', say('peDupOpen'), 'btn-quiet', { person: d.id }))
        + '</div></div>';
    }
    /* "Add anyway" is always available and is NEVER the default: 107 drivers and
     * 57 conductors share first names heavily, so a name-only match is a
     * question and not a block. */
    out += btn('peJoinSave', say('peDupAnyway'), 'btn-quiet pe-wide', { force: 'yes' });
    return out;
  }

  function saveJoiner(el) {
    var m = model();
    var D = db();
    if (!can(m, 'manageDrivers') || !D || writing) return;
    var role = field('pe-crew-role') === 'conductor' ? 'conductor' : 'driver';
    var name = titleCase(trimmed(field('pe-name'))).replace(/\s+/g, ' ');
    var phone = trimmed(field('pe-phone')), lic = trimmed(field('pe-j-lic')), aadhaar = trimmed(field('pe-j-aadhaar'));
    // Each refusal under its own field, all of them at once (the old app said the first, in a toast).
    var ok = flagField('pe-name', name ? '' : say('peNeedName'));
    ok = flagField('pe-phone', phoneKey(phone) ? '' : say('peNeedPhone10')) && ok;
    ok = flagField('pe-j-lic', role === 'driver' && !lic ? say('peNeedLicence') : '') && ok;
    ok = flagField('pe-j-aadhaar', aadhaar && digitsOf(aadhaar).length !== 12 ? say('peNeedAadhaar12') : '') && ok;
    if (!ok) return;
    var force = (el && el.getAttribute && el.getAttribute('data-force')) === 'yes';
    if (!force && !dupSeen) {
      var hits = duplicates(m, name, phone, aadhaar, lic);
      if (hits.length) {
        dupSeen = true;
        var d = doc();
        var box = d && d.querySelector ? d.querySelector('.pe-dup') : null;
        if (box && 'innerHTML' in box) box.innerHTML = dupList(m, hits);
        return;
      }
    }
    var rec = joinerRecord(m, role, name, phone, lic, aadhaar);
    var busId = field('pe-j-bus') || null;
    var key = seatFor(m, rec, busId), other = holderOf(m, busId, key, rec.id);
    if (!other) return writeJoiner(el, rec, busId, key, null);
    confirmDialog(say('peJoinSeatAsk', { seat: say(SEAT_WORDS[key]), bus: regOf(m, busId), other: other.name || '', name: name }),
      { title: say('peNewJoining'), yes: say('peAddToBank') }).then(function (yes) { if (yes) writeJoiner(el, rec, busId, key, other); });
  }

  /* The record in the old app's shape (commitNewCrew): the numbers typed at joining go into the document vault at
   * once, so the licence's expiry is watched from today and the card's photo can follow. Created with no seat; a bus
   * chosen seats him through the Duty board's writer once the record exists. */
  function joinerRecord(m, role, name, phone, lic, aadhaar) {
    var now = stamp(), by = (user(m) || {}).id || null;
    var docs = {};
    if (lic) docs.license = { number: lic, at: now, by: by, expiry: field('pe-j-licexp') ? localMidnight(field('pe-j-licexp')) : null };
    if (aadhaar) docs.aadhaar = { number: digitsOf(aadhaar), at: now, by: by };
    var joined = field('pe-j-joined'), dob = field('pe-j-dob');
    var rec = { id: uid('crew-'), name: name, crewRole: role, phone: phone, altPhone: trimmed(field('pe-j-phone2')),
                license: lic, busId: null, driverSlot: null, userId: null, status: 'active',
                joinedAt: joined ? localMidnight(joined) : now, dob: dob ? localMidnight(dob) : null,
                address: trimmed(field('pe-j-addr')), bloodGroup: field('pe-j-blood'),
                emgName: trimmed(field('pe-j-emg')), emgPhone: trimmed(field('pe-j-emgph')), emgRelation: trimmed(field('pe-j-emgrel')),
                refName: trimmed(field('pe-j-ref')), refPhone: trimmed(field('pe-j-refph')),
                tripsLogged: 0, salaryMonthly: 0, docs: docs, photo: pendingPhoto || '', source: 'v2-people',
                createdAt: now, updatedAt: now };
    if (canSalary(m)) rec.salaryMonthly = Number(digitsOf(field('pe-j-sal'))) || 0;
    if (rec.joinedAt === null) rec.joinedAt = now;
    return rec;
  }

  function writeJoiner(el, rec, busId, key, other) {
    var D = db(), Duty = dutyApi();
    working(el, say('peSaving'));
    writing = true;
    Promise.resolve(D.put('drivers', rec)).then(function () {
      if (!busId || !key || !Duty) return true;
      return Promise.resolve(other && typeof Duty.unseat === 'function' ? Duty.unseat(busId, key, other.id) : true)
        .then(function () { return typeof Duty.seat === 'function' ? Duty.seat(busId, key, rec.id) : true; });
    }).then(function () {
      writing = false;
      pendingPhoto = '';
      closeSheet();
      /* AUDIT D5: the person page opened on the copy from before the save and said "That person is not on this
       * device", with no word of the save, until a reload. The copy is read again first; then their page; then it
       * is said once. */
      afresh().then(function () { go(rec.id); toast(say('peCrewSaved', { name: rec.name }), 'ok'); });
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  // "Bring back" writes the EXISTING record rather than making a second one.
  function rehire(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || !D || writing) return;
    working(el, say('peSaving'));
    writing = true;
    var rec = {}, k;
    for (k in d) if (has(d, k)) rec[k] = d[k];
    rec.status = 'active';
    rec.leftAt = null; rec.leftReason = ''; rec.leftReasonKey = null; rec.leftNote = '';
    rec.rehire = null; rec.rejoinedAt = stamp(); rec.updatedAt = stamp();
    Promise.resolve(D.put('drivers', rec)).then(function () {
      writing = false;
      closeSheet();
      go(rec.id);
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  /* ---------- mark a leaver (§2.8) --------------------------------------- */

  function leaveSheet(el) {
    var m = model();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || d.status === 'left') return;
    sheet(say('peMarkLeft'),
      labelled('peLeftReason', selectOf('pe-exit-reason', EXIT_REASONS, 'left'))
      + '<label class="field"><span class="num-l">' + esc(say('peLeftNote')) + '</span>'
      + '<textarea class="field" id="pe-exit-note" rows="3"></textarea></label>'
      + '<label class="field"><span class="num-l">' + esc(say('peLeftDay')) + '</span>'
      + '<input class="field" id="pe-exit-date" type="date"></label>'
      + labelled('peRehire', selectOf('pe-exit-rehire',
          [{ key: 'yes', word: 'peRehireYes' }, { key: 'maybe', word: 'peRehireMaybe' },
           { key: 'no', word: 'peRehireNo' }], 'maybe'))
      + btn('peLeaveSave', say('peMarkLeft'), 'btn-danger pe-wide', { person: d.id }));
  }

  /* The confirm NAMES THE CONSEQUENCE — the seat that becomes empty tonight —
   * because nothing clears a seat the person did not touch (`05 §4` row 26):
   * the seat is named before the press rather than discovered on the duty board
   * at 20:00. Focus starts on Cancel (overlay.js puts it on the no button). */
  function saveLeaver(el) {
    var m = model();
    var D = db();
    var d = personOf(el);
    if (!d || !can(m, 'manageDrivers') || !D || writing) return;
    var reg = d.busId ? regOf(m, d.busId) : '';
    var text = say('peLeftAsk', { name: d.name || '' }) + ' '
      + (reg ? say('peLeftSeat', { reg: reg }) : say('peLeftNoSeat'));
    var reason = field('pe-exit-reason') || 'left';
    var note = field('pe-exit-note').replace(/^\s+|\s+$/g, '');
    var day = field('pe-exit-date');
    var rehireAnswer = field('pe-exit-rehire') || 'maybe';
    confirmDialog(text, { title: say('peMarkLeft'), yes: say('peMarkLeft'), danger: true })
      .then(function (yes) {
        if (!yes) return;
        working(el, say('peSaving'));
        writing = true;
        var when = day ? Date.parse(day + 'T00:00:00') : stamp();
        var rec = {}, k;
        for (k in d) if (has(d, k)) rec[k] = d[k];
        var reasonWord = 'peReasonOther';
        for (k = 0; k < EXIT_REASONS.length; k++) if (EXIT_REASONS[k].key === reason) reasonWord = EXIT_REASONS[k].word;
        rec.status = 'left';
        rec.leftAt = when !== when ? stamp() : when;
        rec.leftReasonKey = reason;
        rec.leftNote = note;
        // English, for the CSV, exactly as v1 writes it.
        rec.leftReason = [WORDS[reasonWord].en, note].filter(Boolean).join(' — ');
        rec.rehire = rehireAnswer;
        rec.busId = null;
        rec.driverSlot = null;
        rec.updatedAt = stamp();
        var u = user(m) || {};
        /* One `dutylog` row with the reason, append-only and immutable, with
         * `by` from the token: the duty board only knows who is on a bus now,
         * and this is who was on it on a given day. */
        var log = { id: uid('dl-'), crewId: d.id, crewName: d.name || '', busId: d.busId || null,
                    role: crewRoleOf(d), slot: d.driverSlot || null, from: null, at: stamp(),
                    reason: 'left', by: u.id || null };
        Promise.resolve(D.put('drivers', rec)).then(function () {
          return Promise.resolve(D.put('dutylog', log));
        }).then(function () {
          writing = false;
          closeSheet();
          redraw();
        }, function () {
          writing = false;
          toast(say('peSaveFailed'), 'bad');
        });
      });
  }

  /* ---------- crew PINs (§2.9) ------------------------------------------- */

  /* The PINs appear ONCE, grouped by person, at `--t3` so they can be read out
   * at arm's length. They are never in a list row, never in a toast, never in
   * the conversation log and never in `usage`; this function is the only place
   * in the file that touches one, and it does not log, store or format it into
   * anything that outlives the sheet. */
  function pinSheet() {
    var pins = mintedPins || {};
    var ids = Object.keys(pins);
    if (!ids.length) { sheet(say('peTabPins'), empty(say('pePinsNone'), 'person')); return; }
    var body = '<p class="pe-label">' + esc(say('pePinsOnce')) + '</p>', i;
    for (i = 0; i < ids.length; i++) {
      body += '<div class="drow"><span class="drow-i">' + draw('person', DMARK) + '</span>'
        + '<span class="drow-l">' + esc(pins[ids[i]].name) + '</span>'
        + '<span class="drow-v pe-pin">' + esc(pins[ids[i]].pin) + '</span></div>';
    }
    body += btn('pePinsDone', say('peLogSave'), 'pe-wide');
    sheet(say('peTabPins'), body);
  }

  function mintPins(el) {
    var m = model();
    var s = sync();
    var busId = el && el.getAttribute ? el.getAttribute('data-bus') : null;
    if (!busId || !can(m, 'manageCrewLogins') || m.offline || writing) return;
    if (!s || typeof s.registerRoster !== 'function') return;
    var crew = crewOnBus(m, busId);
    var users = live(list(m, 'users'));
    var want = [], i;
    for (i = 0; i < crew.length; i++) {
      var u = crew[i].userId ? byId(users, crew[i].userId) : null;
      if (u && (u.role === 'driver' || u.role === 'conductor')) {
        want.push({ id: u.id, name: u.name || crew[i].name, role: u.role });
      }
    }
    working(el, say('pePinsMaking'));
    writing = true;
    Promise.resolve(s.registerRoster(want)).then(function (r) {
      writing = false;
      var pins = (r && r.pins) || {};
      var out = {}, k;
      for (k in pins) if (has(pins, k)) out[k] = { name: nameOfUser(m, k) || k, pin: pins[k] };
      mintedPins = out;
      pinSheet();
    }, function () {
      writing = false;
      toast(say('pePinsFailed'), 'bad');
    });
  }

  // Closing the sheet drops them, and the server will not return an existing
  // PIN — so the confirm says the one true thing about pressing it.
  function closePins() {
    confirmDialog(say('pePinsClose'), { title: say('peTabPins'), yes: say('peLogSave') })
      .then(function (yes) {
        if (!yes) return;
        mintedPins = null;
        closeSheet();
        redraw();
      });
  }

  /* ---------- staff logins (§2.9) ---------------------------------------- */

  function staffSheet() {
    var m = model();
    if (!can(m, 'manageStaff')) return;
    if (m.offline) { toast(say('peNeedsNet'), 'warn'); return; }
    sheet(say('peStaffAdd'),
      '<label class="field"><span class="num-l">' + esc(say('peStaffName')) + '</span>'
      + '<input class="field" id="pe-staff-name" type="text" autocomplete="off"></label>'
      /* Only the roles this person may manage: the server refuses the rest
       * (`may_manage`), and offering one is a form filled in for nothing. */
      /* Round 5: the role starts on a prompt. It started on the first role there was -- Owner, for an owner -- so an
       * owner who did not touch it made another owner. */
      + labelled('peStaffRole', selectOf('pe-staff-role', manageable(m.role), null, say('peChooseRole')))
      /* `type="text"` with `inputmode="numeric"`, never `type="number"`: a
       * number input puts spinners in a 32px desk row and CHANGES ITS VALUE on
       * a mouse wheel. The digits go straight to `Sync.addStaff` and are never
       * drawn back, toasted, stored or logged. */
      + '<label class="num"><span class="num-l">' + esc(say('peStaffPin')) + '</span>'
      + '<input class="field num-in" id="pe-staff-pin" type="text" inputmode="numeric"'
      + ' pattern="[0-9]*" autocomplete="off" enterkeyhint="done" maxlength="4"'
      + ' data-kind="whole"><span class="num-h">' + esc(say('peStaffPinHint')) + '</span></label>'
      + btn('peStaffSave', say('peLogSave'), 'btn-primary pe-wide'));
  }

  /* A new login needs a PIN, and this screen does not invent one: `addStaff`
   * takes it, so the field is a `.num` the manager types and the value goes
   * straight to the server. It is never drawn back, never toasted and never
   * written to a record. */
  function saveStaff(el) {
    var m = model();
    var s = sync();
    if (!can(m, 'manageStaff') || !s || typeof s.addStaff !== 'function' || writing) return;
    var name = field('pe-staff-name').replace(/^\s+|\s+$/g, '');
    var role = field('pe-staff-role');
    var pin = field('pe-staff-pin');
    if (!name) { toast(say('peNeedNamePhone'), 'warn'); return; }
    if (!role) { toast(say('peChooseRole'), 'warn'); return; }
    // Said before the request rather than after the server's 400.
    if (!/^\d{4}$/.test(pin)) { toast(say('peStaffPinHint'), 'warn'); return; }
    working(el, say('peSaving'));
    writing = true;
    Promise.resolve(s.addStaff({ name: name, role: role, pin: pin })).then(function () {
      writing = false;
      closeSheet();
      /* AUDIT D5: the login appeared 2 to 5 s later, with no word. The server made it; it reaches this device with
       * the next fetch, so that is asked for now, the copy read again, and the screen drawn from it -- then said. */
      // The list first, the note after it, so the note is never over a list without the login in it.
      var tk = s && typeof s.tick === 'function' ? s.tick() : null;
      var said = function () { toast(say('peStaffSaved', { name: name }), 'ok'); };
      Promise.resolve(tk).then(afresh, afresh).then(said, said);
    }, function () {
      writing = false;
      toast(say('peSaveFailed'), 'bad');
    });
  }

  function deleteStaff(el) {
    var m = model();
    var s = sync();
    var who = el && el.getAttribute ? el.getAttribute('data-who') : null;
    var me = user(m) || {};
    // Owner only, never self. Both halves are also the server's.
    if (!who || String(m.role) !== 'owner' || who === me.id) return;
    if (!s || typeof s.deleteStaff !== 'function' || writing) return;
    confirmDialog(say('peStaffAsk', { name: nameOfUser(m, who) }),
                  { title: say('peStaffDelete'), yes: say('peStaffDelete'), danger: true })
      .then(function (yes) {
        if (!yes) return;
        writing = true;
        Promise.resolve(s.deleteStaff(who)).then(function () {
          writing = false;
          redraw();
        }, function () {
          writing = false;
          toast(say('peSaveFailed'), 'bad');
        });
      });
  }

  /* ---------- the action table ------------------------------------------ */

  var ACTS = {
    peAdd: joinSheet,
    // Out of the list a count opened, to everybody (round 6, item 11).
    peListAll: function () { var R = root.Router; if (R && typeof R.go === 'function') R.go(ID, null); },
    // Their reviews, all of them, in Reviews filtered to this person (round 6b, item 4).
    peRvAll: function (el) {
      var R = root.Router, who = el && el.getAttribute ? el.getAttribute('data-person') : null;
      if (who && R && typeof R.go === 'function') R.go('reviews', { crew: who });
    },
    peJoinSave: saveJoiner,
    peDupOpen: function (el) { closeSheet(); go(el.getAttribute('data-person')); },
    peRehireDo: rehire,
    peLeave: leaveSheet,
    peLeaveSave: saveLeaver,
    peDocAdd: docSheet,
    peMore: moreCrew,
    peShowNum: toggleNum,
    peDocSave: saveDoc,
    // Round 9, item 3: the record changed again.
    peEdit: editSheet,
    peEditSave: saveEdit,
    peArchive: archive,
    peRestore: restore,
    peDocNumShow: docNumShow,
    peDocNumChange: docNumChange,
    peIncLog: incidentSheet,
    peIncSave: saveIncident,
    peIncBusOther: incBusOther,
    pcPrepare: openClaim,
    pcNotNow: function () { closeSheet(); },
    peIncClaim: openClaim,
    peLogNew: noteSheet,
    peLogSave: saveNote,
    peCoachOk: function (el) { decide(el, 'approve'); },
    peCoachSkip: function (el) { decide(el, 'skip'); },
    pePins: mintPins,
    pePinsDone: closePins,
    peStaffNew: staffSheet,
    peStaffSave: saveStaff,
    peStaffDel: deleteStaff,
    peNewPin: newPinFor,
    pePinDone: closeNewPin,
    peRename: renameSheet,
    peRenameSave: saveRename
  };

  /* ---------- registration ---------------------------------------------- */

  register();

  var api = {
    render: render,
    mount: mount,
    unmount: unmount,
    // Round 6 (item 11): the list Today's coaching count opens, and who may decide a note.
    notesWaiting: notesWaiting, mayDecideNotes: mayDecideNotes, draftFor: draftFor,
    // The predicates, exported so the suite can test the RULES rather than the
    // markup that happens to express them today.
    canDocs: canDocs,
    canLog: canLog,
    canSalary: canSalary,
    duplicates: duplicates,
    // Round 9, item 3: the pure halves of the writes, so the suite tests the record and not only the markup.
    editPatch: editPatch, docEntry: docEntry, openWorkOf: openWorkOf, seatFor: seatFor, dayBox: dayBox,
    scoreIndex: scoreIndex,
    /* `People.crewIndex` IS DELIBERATELY ABSENT, and the reason is written out
     * in full beside the score above: the attribution is a seven-store server
     * trace whose stores do not reach every login that needs the number, so the
     * server answers it once (GET /crew/reviews, v2/crewrv.js, round 6b) and
     * Today, People and Reviews all draw that answer. A device-side index would
     * be the five-bases defect. */
    tab: setTab,
    view: setView,
    // Test seams only, the shape of Router._reset and Shell._reset: a node
    // suite cannot reload a classic script per case.
    _reset: function () {
      tab = 'crew'; view = 'worst'; writing = false; pendingPhoto = '';
      dupSeen = false; mintedPins = null; newPin = null; shownFull = null; openings = 0;
      scoreMemo = { key: null, map: null }; stats.scoreBuilds = 0;
    },
    _stats: function () { return { scoreBuilds: stats.scoreBuilds }; }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.People = api;
    // Registered at load, like every screen: it draws nothing until Shell.mount
    // asks. Router refuses an unknown id and a module with no render, which is
    // the deny-by-default shape.
    var r = router();
    if (r && typeof r.register === 'function') r.register(ID, api);
    /* NO `mount()` here. The listener used to go on at script load, which was
     * the only thing that ever installed it (`Shell.mount` rendered and nothing
     * else), and it then outlived the screen for the whole session —
     * INTEGRATION-NOTES 17. `Shell.mount` now calls `mount()` on the way in and
     * `unmount()` on the way out, so a screen's listeners exist exactly while
     * the screen is the one on the page. A screen's load registers and nothing
     * more, which is what `index.html`'s script order has always claimed. */
  }
})(typeof window !== 'undefined' ? window : this);
