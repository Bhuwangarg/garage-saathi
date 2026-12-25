/* Garage Saathi v2 -- round 7, item 0: the screens the layout sweep visits, per login, and the places on each. Not a
 * check. Read from the code (file:line beside each, in v2/screens/ unless said; caps.js decides who reaches what).
 *
 * A PLACE is { name, press: [selectors pressed in turn], then ONE of:
 *     sheet: true          a sheet opens (dialog.ov-sheet); measured, then closed with its Close
 *     sheetOr: 'sel'       a sheet, or an element in the page (Reviews at desk shows the review beside the list)
 *     screen: 'id'         the route changes to that screen; measured; `then` places there; back with Back
 *     ready: 'sel'         the same route with other params (a bus's page, a person's page): wait for 'sel'
 *     changed: true        the route changes to wherever the row leads (Today's and Attention's rows)
 *     (nothing)            measured where it is: a tab
 *   inner: [places]        sheets opened from inside this sheet (each opens the outer sheet again first)
 *   then: [places]         places on the screen or page this place opened
 *   back: 'sel'            a back control of the page itself, instead of the browser's Back
 *   (a press selector starting "?" is pressed only where it is drawn: a tab bar some logins do not get)
 *   roles: [...]           only these logins (the control is not drawn for the others)
 *   shot: 'name'           a screenshot here for the owner's before-and-after pictures (V2LAYOUT_SHOTS) }
 *
 * NEVER PRESSED (each writes, costs or prints at once, from the inventory): Save buttons of every sheet; jobStart,
 * jobDone, jobVerify, jobDeleteGo, jobBack (asks, then writes), an outside card's jobClose (closes at once when its bill
 * is in); stMarkPaid, stIssueSave, stReceiveSave, stReadBill (server AI), stSaveCount; moChallans (a paid lookup, no
 * question), moReport and ojPrint (the print dialog), moSave*; pePins (makes PINs on the server), peStaffDel,
 * peCoachOk/Skip, peShowNum; busChallans (asks, then a paid lookup); duty's pick, unseat and save; gate start, pass,
 * problem, send and the hold; ftSave*; rvConfirm, rvGeneric, rvGroup, rvPickCrew, rvAsk*, rvLookup (ITS), rvTraceRetry;
 * Attention's Ask (a server AI call); meLang and meTheme (the sweep switches the language itself, once), mePinSave
 * with a PIN typed (with nothing typed it is pressed once, to see where its note lands: it writes nothing),
 * meCheckSave, meSend, meSignOut (pressed once, at the very end). Round 8: peNewPin (asks, then makes a PIN on the
 * server), pePinDone, peRenameSave, jobMoveSave, ftScrap (asks, then writes), ftSaveFitMany, ftSaveAdd. Insurance (14 Dec
 * 2026): on the policy sheet and in the walk (data-po) poSaveNext, poRenewSave, poSave, poOffSave, poOffSaveNext,
 * poHandMark, poHandClear, poBackOn; on the claim sheet (data-pc) pcStepSave, pcFollowAdd, pcSettle, pcRejectSave,
 * pcWithdrawSave, pcReopen, pcNotClaimSave, pcSuggestSave, pcSuggestDrop, pcClaimIt (the last two write at once). */
'use strict';

const OWN = 'owner', SUP = 'supervisor', CRM = 'crewmanager', OFF = 'office', STO = 'store', MEC = 'mechanic';
const ALL = [OWN, SUP, CRM, OFF, STO, MEC, 'driver', 'conductor'];
const tab = (attr, id) => '[role="tab"][' + attr + '="' + id + '"]';

/* TYPED INTO (round 7 returned, the audit's faults 1 and 4): every picker the app has -- a part, a job card, a bus, a
 * person, a trip -- given words that find several of the fleet's rows (v2_layout_fleet.py: 2,400 parts with "Bearing"
 * in many, buses numbered "RJ14 ...", crew named "... Kumar"), and Store's search, whose first result must start in the
 * top half of the screen (`search`). v2_layout_stops.js `typed` says what is done. */
const pick = (name, what, text) => ({ what, into: '[data-picker="' + name + '"] [data-pk-q]', text, found: '[data-picker="' + name + '"] .pk-row' });
const PART = 'Bearing', BUS = 'RJ14', PERSON = 'Kumar';
/* ...and every search box that narrows a page's own list (Jobs, Buses, People, Reviews, Duty's tonight's buses, Fuel's
 * fills and pieces), whose first result must start in the top half of the screen as Store's must (`found`), and the
 * two that narrow a sheet's list: Duty's seat sheet's name search and Fuel's bus finder. `hidden` rows are the ones a search has put away (duty.js, fuel.js). */
const find = (what, into, text, found) => ({ what, into, text, found, search: true });
/* ...and each again with words that leave one row (round 7's branch, the audit's look at 5b65063, SEEN-ON-THE-RETURN.md
 * B): with few rows left the page was shorter than the screen and fell back, and the first result with it. The fleet's
 * own rows for it (v2_layout_fleet.py, the end): the register's first bus, a job card's fault, a person and a fill's place
 * that no other has. */
const ONE_BUS = 'AR06 A 2257', ONE_JOB = 'Speedometer', ONE_PERSON = 'Bhanwar Lal', ONE_FILL = 'Kishangarh';
const ONE_PART = 'Coolant (LH)';

/* The places of a job card (jobcard.js; who sees each control is gated in its model, :1335-1350). */
const CARD_SHEETS = [
  { name: 'a time', press: ['[data-act="jobTime"]'], sheet: true, roles: [OWN, SUP] },                     // :986, :2090
  { name: 'the odometer', press: ['[data-act="jobOdo"]:not([aria-disabled="true"])'], sheet: true, roles: [OWN, SUP] },   // :1021
  { name: 'ask for a part', press: ['[data-act="jobRequest"]'], sheet: true, roles: [OWN, SUP, MEC] },     // :1075, :2119
  { name: 'who is on it', press: ['[data-act="jobCrew"]'], sheet: true, roles: [OWN, SUP] },               // :928, :2124
  { name: 'a part\'s issues', press: ['button.v2row[data-act="jobLedger"]'], sheet: true },                // :1057, :2241
  { name: 'the bus is away', press: ['[data-act="jobAway"]'], sheet: true, roles: [OWN, SUP] },            // :1285, :2274
  { name: 'send a unit out', press: ['[data-act="jobSendOut"]'], sheet: true, roles: [OWN, SUP] },         // :1288, passes.js
  { name: 'a gate pass', press: ['button.v2row[data-act="jobPass"]'], sheet: true, roles: [OWN, SUP],      // :1259, :2368
    inner: [{ name: 'record it back', press: ['[data-act="ojReceiveOpen"]'], sheet: true }] },             // passes.js:259
  { name: 'change the bus', press: ['[data-act="jobMove"]'], sheet: true, roles: [OWN, SUP] },           // round 8, item 1
  { name: 'delete the card', press: ['[data-act="jobDelete"]'], sheet: true, roles: [OWN] },               // :1298 (its Delete is never pressed)
];
// On an open card only, the card's two pickers typed into (round 7 returned).
const CARD_SHEETS_TYPED = CARD_SHEETS.map((p) =>
  p.name === 'ask for a part' ? Object.assign({}, p, { type: pick('jcPart', 'the part picker', PART) })
    : p.name === 'change the bus' ? Object.assign({}, p, { type: pick('jcMoveTo', 'the bus picker', BUS) }) : p);

const SCREENS = [
  /* ---------------- Today: every login with a menu lands here (today.js) ---------------- */
  { id: 'today', roles: [OWN, SUP, MEC, STO, CRM, OFF], shot: 'today', places: () => [
    { name: 'its first row', press: ['a.v2row[data-act="open"]'], changed: true },                         // :1844, :1987
    { name: 'See all', press: ['a.today-all[data-act="open"]'], changed: true },                           // :1778
    { name: 'this week', press: ['button[data-act="digest"]'], sheet: true, roles: [OWN] },                // :765
    { name: 'how it is counted', press: ['button[data-act="howcounted"]'], sheet: true, roles: [MEC] },     // :1031
  ] },

  /* ---------------- Attention (attention.js) ---------------- */
  { id: 'attention', roles: [OWN, SUP], shot: 'attention', places: () => {
    const out = [];
    for (const f of ['all', 'safety', 'money', 'papers', 'waiting']) {                                       // :1219, :1243
      out.push({ name: 'tab ' + f, press: [tab('data-f', f)] });
      out.push({ name: 'tab ' + f + ', its first row', press: [tab('data-f', f), 'a.v2row[data-act="go"]'], changed: true });   // :1285
    }
    return out;
  } },

  /* ---------------- Jobs and the job card (jobs.js, jobcard.js) ---------------- */
  { id: 'jobs', roles: [OWN, SUP, STO, MEC], shot: 'jobs', places: () => [
    { name: 'tab open', press: [tab('data-filter', 'open')],                                               // :511
      type: find('Jobs\' search', '[data-jb-find]', BUS, 'button.v2row[data-card]') },
    { name: 'tab open, one card', press: [tab('data-filter', 'open')],
      type: find('Jobs\' search', '[data-jb-find]', ONE_JOB, 'button.v2row[data-card]') },
    { name: 'tab done', press: [tab('data-filter', 'done')] },
    { name: 'tab away', press: [tab('data-filter', 'away')], roles: [OWN, SUP] },
    { name: 'tab workload', press: [tab('data-filter', 'workload')], roles: [OWN, SUP, STO] },
    { name: 'new job card', press: ['button.jb-new[data-act="jobNew"]'], sheet: true, roles: [OWN, SUP], shot: 'sheet-newjob',   // :664
      type: pick('jbBus', 'the bus picker', BUS) },
    { name: 'an open card', press: [tab('data-filter', 'open'), 'button.v2row[data-card]'], screen: 'jobcard', shot: 'jobcard',      // :572
      then: CARD_SHEETS_TYPED },
    { name: 'the card with its photos', press: [tab('data-filter', 'open'), 'button.v2row[data-card="j-r-hours"]'], screen: 'jobcard',
      then: [{ name: 'close it: the hours', press: ['[data-act="jobClose"]:not([aria-disabled="true"])'], sheet: true, roles: [OWN, SUP] }] },   // :1863
    { name: 'a finished card', press: [tab('data-filter', 'done'), 'button.v2row[data-card]'], screen: 'jobcard', then: CARD_SHEETS },
    { name: 'an away card', press: [tab('data-filter', 'away'), 'button.v2row[data-card]'], screen: 'jobcard', roles: [OWN, SUP], shot: 'jobcard-away',
      then: CARD_SHEETS },
  ] },

  /* ---------------- Buses and a bus's page (buses.js) ---------------- */
  { id: 'buses', roles: [OWN, SUP], places: () => [
    { name: 'its search', press: [], type: find('the bus search', '[data-bs-find]', BUS, 'a.v2row.bs-row[data-bs-open]') },
    { name: 'its search, one bus', press: [], type: find('the bus search', '[data-bs-find]', ONE_BUS, 'a.v2row.bs-row[data-bs-open]') },
    { name: 'sort', press: ['[data-act="busSort"]'], sheet: true },                                         // :1096
    { name: 'add a bus', press: ['[data-act="busAdd"]'], sheet: true },                                      // :1100
    { name: 'a bus\'s page', press: ['a.v2row.bs-row[data-bs-open]'], ready: '.bs-one', back: 'button.bs-back[data-act="busBack"]', shot: 'bus',   // :1115, :1183
      then: [
        { name: 'log a service', press: ['[data-act="busService"]'], sheet: true },                          // :1261
        { name: 'link its GPS', press: ['[data-act="busLinkGps"]'], sheet: true },                           // :1196
        { name: 'a job from a report', press: ['[data-act="busMakeJob"]'], sheet: true },                    // :1429
      ] },
  ] },

  /* ---------------- Policies and the policy sheet (policies.js, ui/policy.js) ---------------- */
  // The office too: it keeps the policies (insurance-tracker-owner-answers.md 2, 15 Dec 2026; caps.js `insurance`).
  { id: 'policies', roles: [OWN, SUP, OFF], shot: 'policies', places: () => {
    const out = [];
    for (const sec of ['expired', 'none', 'soon', 'insured', 'offroad']) {                                   // the tiles; one at 0 goes nowhere
      out.push({ name: 'tile ' + sec, press: ['[data-act="poCount"][data-po-sec="' + sec + '"]:not([aria-disabled="true"])'] });
    }
    out.push(
      { name: 'its search', press: [], type: find('the policies\' search', '[data-po-find]', BUS, 'button.v2row.po-row[data-po-bus]') },
      { name: 'its search, one bus', press: [], type: find('the policies\' search', '[data-po-find]', ONE_BUS, 'button.v2row.po-row[data-po-bus]') },
      // The register's first row is a lapsed policy (there is a paper to renew or correct); the first under "No policy on
      // record" has none, and its sheet offers Add.
      { name: 'a bus\'s policy', press: ['button.v2row.po-row[data-po-bus]'], sheet: true, shot: 'sheet-policy',
        inner: [
          { name: 'renew', press: ['[data-po="poRenew"]'], sheet: true },
          { name: 'correct', press: ['[data-po="poCorrect"]'], sheet: true },
        ] },
      { name: 'a bus with no policy', press: ['h2.po-sec[data-po-sec="none"] ~ button.v2row.po-row[data-po-bus]'], sheet: true,
        inner: [{ name: 'add', press: ['[data-po="poAdd"]'], sheet: true }] },
      { name: 'fill in policies', press: ['[data-act="poFill"]'], ready: '.po-walk', back: '[data-act="poStop"]', shot: 'policies-walk',
        then: [{ name: 'not on the road', press: ['[data-act="poOffBtn"]'] }] });                              // a panel in the page
    return out;
  } },

  /* ---------------- Claims (claims.js; the sheet is ui/claims.js) ---------------- */
  { id: 'claims', roles: [OWN, SUP], shot: 'claims', places: () => [
    { name: 'a claim', press: ['button.v2row[data-cs-open]'], sheet: true, shot: 'sheet-claim' },
  ] },

  /* ---------------- Store (store.js) ---------------- */
  { id: 'store', roles: [OWN, SUP, STO, MEC], shot: 'store', places: () => [
    { name: 'tab catalogue', press: [tab('data-tab', 'catalogue')] },                                       // :923
    { name: 'its search', press: [tab('data-tab', 'catalogue')], shot: 'store-search',
      type: { what: 'Store\'s search', into: '[data-field="stSearch"]', text: PART, found: '.st-cat a.v2row.st-row', search: true } },
    // The part the audit saw cut beside "Not counted yet" (SEEN-ON-THE-RETURN.md D; the fleet's last record): its two
    // lines show at least "Coolant (LH) — Volvo 9600" (`catname`), as the audit asked.
    { name: 'its search, the audit\'s part', press: [tab('data-tab', 'catalogue')], shot: 'store-coolant',
      type: { what: 'Store\'s search', into: '[data-field="stSearch"]', text: ONE_PART, found: '.st-cat a.v2row.st-row', search: true,
              shows: 'Coolant (LH) \u2014 Volvo 9600', shot: 'store-coolant-typed' } },
    { name: 'tab pieces', press: [tab('data-tab', 'pieces')] },
    // The counter (the Saathi design, 6 Dec): the requests waiting and the shelf's count, which were two tabs.
    { name: 'tab counter', press: [tab('data-tab', 'counter')], roles: [OWN, SUP, STO] },
    { name: 'tab bills', press: [tab('data-tab', 'bills')], roles: [OWN, SUP, STO] },
    { name: 'a part', press: [tab('data-tab', 'catalogue'), 'a.v2row.st-row[data-open-part]'], sheet: true,          // :968
      inner: [{ name: 'issue it', press: ['[data-act="stIssuePart"]'], sheet: true }] },                     // :1451
    { name: 'a piece', press: [tab('data-tab', 'pieces'), 'a.v2row[data-open-piece]'], sheet: true },       // :1052
    { name: 'a request', press: [tab('data-tab', 'counter'), 'button.v2row[data-act="stFulfil"]'], sheet: true },    // :1087
    { name: 'a bill', press: [tab('data-tab', 'bills'), 'button.v2row[data-act="stOpenBill"]'], sheet: true },        // :1109
    { name: 'start a count', press: [tab('data-tab', 'counter'), '[data-act="stStartCount"]'], sheet: true },          // :1203
    { name: 'issue a part', press: [tab('data-tab', 'catalogue'), '[data-act="stIssue"]'], sheet: true, shot: 'sheet-issue',   // :908
      type: [pick('stIssueCard', 'the job card picker', BUS), Object.assign(pick('stIssuePart', 'the part picker', PART), { shot: 'issue-picker' })] },
    { name: 'receive stock', press: [tab('data-tab', 'catalogue'), '[data-act="stReceive"]'], sheet: true,          // :912
      // A bill's line has its picker once the bill is typed by hand ("Type it by hand"; nothing is saved).
      type: { what: 'a bill line\'s part picker', pre: '[data-act="stHandBill"]', into: '[data-picker^="stLine:"] [data-pk-q]', text: PART, found: '[data-picker^="stLine:"] .pk-row' } },
    { name: 'filter', press: [tab('data-tab', 'catalogue'), '[data-act="stFilterSheet"]'], sheet: true },             // :1014
  ] },

  /* ---------------- Money (money.js) ---------------- */
  { id: 'money', roles: [OWN, SUP], shot: 'money', places: () => [
    { name: 'last month', press: [tab('data-period', 'last')] },                                            // :948
    { name: 'three months', press: [tab('data-period', 'm3')] },
    { name: 'the year', press: [tab('data-period', 'year')] },
    { name: 'per km', press: [tab('data-period', 'this'), tab('data-pit', 'perkm')] },                      // :1123
    { name: 'dates', press: ['[role="tab"][data-act="moDates"]'], sheet: true },                             // :962
    { name: 'give allowance', press: ['[data-act="moGive"]'], sheet: true,                                   // :1212
      type: [pick('moBus', 'the bus picker', BUS), pick('moDriver', 'the person picker', PERSON)] },
    { name: 'trip back', press: ['[data-act="moBack"]'], sheet: true, type: pick('moTrip', 'the trip picker', BUS) },   // :1214
    { name: 'a bus from the pit', press: [tab('data-pit', 'total'), 'a.v2row[data-bus]'], ready: '.bs-one' }, // :1115
  ] },

  /* ---------------- People and a person's page (people.js) ---------------- */
  { id: 'people', roles: [OWN, SUP, CRM, OFF], shot: 'people', places: () => [
    { name: 'tab staff', press: [tab('data-tab', 'staff')], roles: [OWN, SUP] },                            // :993
    { name: 'tab crew PINs', press: [tab('data-tab', 'pins')], roles: [OWN, SUP] },
    { name: 'view worst', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'worst')],                     // :1000
      type: find('Find a person', '.pe-find input', PERSON, 'a.v2row.pe-person[data-person]') },
    { name: 'view worst, one person', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'worst')],
      type: find('Find a person', '.pe-find input', ONE_PERSON, 'a.v2row.pe-person[data-person]') },
    { name: 'view documents', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'docs')], roles: [OWN, SUP, CRM] },
    { name: 'view left', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'left')] },
    { name: 'view archived', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'archived')] },
    { name: 'add a person', press: ['?' + tab('data-tab', 'crew'), '[data-act="peAdd"]'], sheet: true, roles: [OWN, SUP, CRM] },   // :1253
    { name: 'add a staff login', press: [tab('data-tab', 'staff'), '[data-act="peStaffNew"]'], sheet: true, roles: [OWN, SUP] },  // :1684
    { name: 'rename a login', press: [tab('data-tab', 'staff'), '[data-act="peRename"]'], sheet: true, roles: [OWN, SUP] },   // round 8, item 8
    { name: 'a person', press: ['?' + tab('data-tab', 'crew'), tab('data-view', 'worst'), 'a.v2row.pe-person[data-person]'], ready: '.pe-detail',   // :1110
      shot: 'person', then: [
        { name: 'add a document', press: ['[data-act="peDocAdd"]'], sheet: true },                           // :1365
        { name: 'log an incident', press: ['[data-act="peIncLog"]'], sheet: true },                          // :1393
        { name: 'write what was said', press: ['[data-act="peLogNew"]'], sheet: true },                      // :1556
        { name: 'mark as left', press: ['[data-act="peLeave"]'], sheet: true },                              // :1586
      ] },
  ] },

  /* ---------------- Duty board (duty.js) ---------------- */
  { id: 'duty', roles: [OWN, SUP, CRM], shot: 'duty', places: () => [
    { name: 'tab look up', press: [tab('data-tab', 'lookup')], type: pick('dtLookBus', 'the bus picker', BUS) },   // :760
    { name: 'a seat', press: [tab('data-tab', 'tonight'), 'button.dt-seat[data-act="seat"]'], sheet: true,  // :903, :1596
      type: { what: 'the seat\'s name search', into: 'input.dt-sheet-search', text: PERSON, found: '.v2row.dt-person:not([hidden])' } },
    // Tonight's buses, picked again: the list of every bus with its tick and the sticky Save (phone/findings.md #61,
    // "Save half under the bottom bar"). The Save is drawn only here, so without this stop no rule ever saw it. Last
    // in the list: Back returns to the board, and the next screen is reached through the nav either way.
    // No tab pressed first: 'a seat' above leaves the board on Tonight. Duty changes its views in place (round 5:
    // GsHistory.inPlace, a view is not a step), so Back would leave the Duty board altogether; the way back to the
    // board is its own Tonight tab, drawn over every view (duty.js render).
    { name: "tonight's buses, picked again", press: ['button.dt-entry[data-act="entry"]'], changed: true,
      back: '[role="tab"][data-tab="tonight"]',                                                              // :884, :1431, :1071
      then: [{ name: 'its search', press: [], type: find('the bus search', 'input.dt-search', BUS, 'label.v2row.dt-pick:not([hidden])') },
             { name: 'its search, one bus', press: [], type: find('the bus search', 'input.dt-search', ONE_BUS, 'label.v2row.dt-pick:not([hidden])') }] },
  ] },

  /* ---------------- Gate (gate.js) ---------------- */
  { id: 'gate', roles: [OWN, SUP], places: () => [
    { name: 'a bus', press: ['button.v2row[data-act="open"][data-bus]'], ready: '.gate-panel, [data-act="start"]', back: '[data-act="close"]',   // :649, :712
      then: [{ name: 'somebody else drives', press: ['[data-act="pickDriver"]'], sheet: true }] },          // :743
  ] },

  /* ---------------- Fuel & tyres (fuel.js) ---------------- */
  { id: 'fuel', roles: [OWN, SUP, STO, CRM], shot: 'fuel', places: () => [
    { name: 'tab mileage', press: [tab('data-tab', 'mileage')] },                                           // :916
    { name: 'tab pieces', press: [tab('data-tab', 'pieces')],
      type: find('Find a piece', '[data-ft-piecefind]', 'Tyre', '.ft-piece:not([hidden])') },
    { name: 'its fill search', press: [tab('data-tab', 'fills')], type: find('the fill search', '[data-ft-fillfind]', BUS, '.ft-fill:not([hidden])') },
    { name: 'its fill search, one fill', press: [tab('data-tab', 'fills')], type: find('the fill search', '[data-ft-fillfind]', ONE_FILL, '.ft-fill:not([hidden])') },
    { name: 'log diesel', press: [tab('data-tab', 'fills'), '[data-act="ftLog"][data-kind="fuel"]'], sheet: true,    // :902
      // Fuel's own bus finder (busPicker: the same in every Fuel sheet that asks for a bus), typed into.
      type: { what: 'the bus finder', into: '.ft-find input', text: BUS, found: 'label.v2row.ft-pick:not([hidden])' } },
    { name: 'log AdBlue', press: [tab('data-tab', 'fills'), '[data-act="ftLog"][data-kind="def"]'], sheet: true },
    /* Round 8 (items 6, 7, 9): the two Fit buttons open the old app's several-at-once sheet; "Add a piece"; a piece
     * fitted from its own row; a unit's gate pass; the Gate passes tab and a pass opened from it, with Record it back. */
    { name: 'fit tyres to a bus', press: [tab('data-tab', 'fills'), '[data-act="ftFitMany"][data-kind="tyre"]'], sheet: true },
    { name: 'fit batteries to a bus', press: [tab('data-tab', 'fills'), '[data-act="ftFitMany"][data-kind="battery"]'], sheet: true },
    { name: 'add a piece', press: [tab('data-tab', 'fills'), '[data-act="ftAddPiece"]'], sheet: true },
    { name: 'fit a piece from the shelf', press: [tab('data-tab', 'pieces'), '[data-act="ftFit"]'], sheet: true },
    { name: 'a unit\'s gate pass', press: [tab('data-tab', 'pieces'), '[data-act="ftPass"]'], sheet: true },
    { name: 'tab gate passes', press: [tab('data-tab', 'passes')] },
    { name: 'a gate pass from the list', press: [tab('data-tab', 'passes'), 'button.v2row.ft-passrow[data-act="ftPass"]'], sheet: true,
      inner: [{ name: 'record it back', press: ['[data-act="ojReceiveOpen"]'], sheet: true }] },
    { name: 'correct a fill', press: [tab('data-tab', 'fills'), '[data-act="ftEditFill"]'], sheet: true, roles: [OWN, SUP] },   // :963
    { name: 'take a piece off', press: [tab('data-tab', 'pieces'), '[data-act="ftRemove"]'], sheet: true },  // :1099
    { name: 'send a piece out', press: [tab('data-tab', 'pieces'), '[data-act="ftSend"]'], sheet: true },    // :1103
    { name: 'a piece back', press: [tab('data-tab', 'pieces'), '[data-act="ftReturn"]'], sheet: true },      // :1107
    { name: 'a bus\'s mileage', press: [tab('data-tab', 'mileage'), 'a.v2row.ft-bus[data-act="ftOpenBus"]'], ready: '.bs-one', roles: [OWN, SUP] },   // :1001
  ] },

  /* ---------------- Reviews (reviews.js) ---------------- */
  { id: 'reviews', roles: [OWN, SUP, CRM, OFF], shot: 'reviews', places: () => [
    { name: 'its search', press: [tab('data-tab', 'reviews'), tab('data-filter', 'all')],
      // The fleet's reviews are not yet traced to a bus: their route and words are searched ("Jaipur").
      type: find('the review search', '[data-rv-find]', 'Jaipur', 'button.rv-row[data-review]') },
    { name: 'filter low', press: [tab('data-tab', 'reviews'), tab('data-filter', 'low')] },                  // :802
    { name: 'filter conflict', press: [tab('data-tab', 'reviews'), tab('data-filter', 'conflict')] },
    { name: 'filter untraced', press: [tab('data-tab', 'reviews'), tab('data-filter', 'untraced')] },
    { name: 'tab complaints', press: [tab('data-tab', 'complaints')] },                                      // :786
    { name: 'tab names', press: [tab('data-tab', 'names')], roles: [OWN, SUP, CRM] },
    { name: 'a review', press: [tab('data-tab', 'reviews'), tab('data-filter', 'all'), 'button.rv-row[data-review]'], sheetOr: '.rv-panel',   // :868, :1596
      inner: [
        { name: 'write what was said', press: ['[data-act="rvNote"]'], sheet: true },                        // :1122
        { name: 'log an incident', press: ['[data-act="rvIncident"]'], sheet: true },                        // :1124
      ] },
    { name: 'a complaint', press: [tab('data-tab', 'complaints'), 'button.rv-row[data-case]'], sheet: true },  // :880
    { name: 'somebody else', press: [tab('data-tab', 'names'), '[data-act="rvElse"]'], sheet: true, roles: [OWN, SUP, CRM] },   // :915
  ] },

  /* ---------------- Me: the last slot for six logins, the whole app for a driver and a conductor (me.js) ---------------- */
  { id: 'me', roles: ALL, shot: 'me', places: () => [
    { name: 'check in', press: ['[data-act="meCheck"]'], sheet: true, shot: 'sheet-checkin' },              // :681
    { name: 'something is wrong with my bus', press: ['[data-act="meReport"]'], sheet: true, roles: ['driver', 'conductor'] },   // :763
    { name: 'documents', press: ['[data-act="meDocs"]'], sheet: true },                                     // :921
    { name: 'reviews', press: ['[data-act="meReviews"]'], sheet: true },                                    // :926
    { name: 'coaching', press: ['[data-act="meCoaching"]'], sheet: true },                                  // :937
    { name: 'score', press: ['[data-act="meScore"]'], sheet: true, roles: [MEC] },                          // :940
    { name: 'device and server', press: ['[data-act="meDevice"]'], sheet: true },                            // :1121
    { name: 'change PIN', press: ['[data-act="mePin"]'], sheet: true,                                       // :1148
      // Save with nothing typed: the screen says "four digits" in a note and writes nothing (me.js savePin returns
      // before any request). The one Save the sweep presses, to see where that note lands.
      inner: [{ name: 'Save with nothing typed', press: ['[data-act="mePinSave"]'] }] },
    { name: 'who opened the app', press: ['[data-act="meUsage"]'], sheet: true, roles: [OWN],               // :1166
      inner: [{ name: '30 days', press: ['[role="tab"][data-act="meUsageDays"][data-days="30"]'] }] },
    { name: 'import', press: ['[data-act="meImport"]'], sheet: true, roles: [OWN] },
    { name: 'setup', press: ['[data-act="meSetup"]'], sheet: true, roles: [OWN] },
  ] },
];

/* The More sheet, measured once where a login has one (nav.js navMore; caps.js navFor): opened on the screen the
 * login lands on. */
const MORE = { name: 'More', press: ['a.nav-i[data-nav="more"]'], sheet: true };

function forRole(role) {
  return SCREENS.filter((s) => s.roles.indexOf(role) >= 0).map((s) => ({
    id: s.id, shot: s.shot,
    places: (r) => {
      const ps = s.places().filter((p) => !p.roles || p.roles.indexOf(r) >= 0);
      const keep = (p) => Object.assign({}, p, {
        then: p.then ? p.then.filter((q) => !q.roles || q.roles.indexOf(r) >= 0).map(keep) : undefined,
        inner: p.inner ? p.inner.filter((q) => !q.roles || q.roles.indexOf(r) >= 0).map(keep) : undefined,
      });
      const out = ps.map(keep);
      if (s.id === 'today') out.unshift(MORE);           // skipped where the login has no More at this width
      return out;
    },
  }));
}

module.exports = { SCREENS, forRole, MORE };
