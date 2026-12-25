/* Saathi Next -- the Profile sheet, and the attendance every role shares. Plain script, ES5; globals Profile and,
 * through App.defineSheet, the sheets `profile`, `pfCheck` (the selfie sheet), `pfPin` (your own PIN) and `pfRefused`.
 * Spec: saathi-next-ui.md 7.2 (Profile) and 7.8 (the check-in the driver's Me shares), ux.md principle 3 ("You, not
 * a menu") and Sign-in D. Test: test_next_frame.js.
 *
 * Opened by the avatar every home header carries (the frame wires data-act="profile"). Attendance, language, the
 * owner's few extras, what has not been sent, sign out.
 *
 * RULES FROM v2, re-implemented (no v2/ui or v2/screens file is loaded):
 *   - Check in / check out, and its record: v2/screens/me.js checkSheet(), saveCheck(), geo(), metres(), isLate().
 *     The selfie comes first (no photo, no record -- attendance is unverifiable without proof of who came), the
 *     location may fail and the record is saved anyway, marked (`flagged`), after asking. Same store, same fields.
 *   - Whether the person is in: v2/screens/me.js checkedIn() -- the newest of THEIR records dated today says in.
 *   - The photo is made small first, as v2/ui/photos.js shrinkPhoto() does (900 px, JPEG), then uploaded; the data
 *     URL stands if the upload cannot be made, so a capture is never thrown away for want of signal.
 *   - Refused changes, one per record: v2/screens/me.js refusals(), refusalDrop(), recordTitle(); the sync calls are
 *     Sync.refused, Sync.retry, Sync.discard. Said when it happens: v2/shell.js refusedNow(), forgetSaid().
 *   - The sign-out question: v2/screens/me.js signOut and v2/cache.js REMOVE_ON_SIGN_OUT (the three answers, in the
 *     order ui.md 7.2 gives them).
 *
 * Rows that open sheets this slice does not own ("Who opened what", "Import from Excel", "Garage setup", "Staff
 * logins") open them by name through App.sheet, resolved at the tap: `adoption`, `importExcel`, `garageSetup`,
 * `staffLogins`. No slice in the cut defines them yet; until one does, the tap says so (App.sheet's toast). */
var Profile = (function (root) {
  'use strict';

  /* ===== Words (prefix pf: this file's, so no other slice can collide) ===================================== */

  W.register({
    pfTitle: { en: 'Profile', hi: 'प्रोफ़ाइल' },
    pfAttendance: { en: 'Attendance', hi: 'हाज़िरी' },
    pfCheckedInAt: { en: 'Checked in at {0}', hi: '{0} बजे हाज़िरी लगी' },
    pfCheckOut: { en: 'Check out', hi: 'ड्यूटी खत्म' },
    pfCheckingIn: { en: 'Checking in', hi: 'हाज़िरी लग रही है' },
    pfCheckingOut: { en: 'Checking out', hi: 'ड्यूटी खत्म हो रही है' },
    pfCheckedInToast: { en: 'Checked in at {0}', hi: '{0} बजे हाज़िरी लगी' },
    pfCheckedOutToast: { en: 'Checked out at {0}', hi: '{0} बजे ड्यूटी खत्म हुई' },
    pfFace: { en: 'Your face', hi: 'आपका चेहरा' },
    pfFaceNeeded: { en: 'Take a photo of your face first.', hi: 'पहले अपने चेहरे की फ़ोटो लीजिए।' },
    pfPhotoBad: { en: 'This picture could not be opened. Take it again.', hi: 'यह फ़ोटो खुल नहीं सकी। फिर से लीजिए।' },
    pfNoLocationTitle: { en: 'No location', hi: 'लोकेशन नहीं मिली' },
    pfNoLocationMsg: { en: 'Location is off, so this will be marked. Save without it?', hi: 'लोकेशन बंद है, इसलिए यह निशान के साथ दर्ज होगा। बिना लोकेशन के दर्ज करें?' },
    pfSaveWithout: { en: 'Save without it', hi: 'बिना लोकेशन दर्ज करें' },
    pfCheckFailed: { en: 'Could not save. Try again.', hi: 'दर्ज नहीं हो सका। फिर कोशिश करें।' },
    pfAdoption: { en: 'Who opened what', hi: 'किसने क्या खोला' },
    pfChangelog: { en: 'Change log', hi: 'बदलाव का रिकॉर्ड' },
    pfImport: { en: 'Import from Excel', hi: 'एक्सेल से लाएं' },
    pfSetup: { en: 'Garage setup', hi: 'गैराज सेटअप' },
    pfStaff: { en: 'Staff logins', hi: 'स्टाफ़ लॉगिन' },
    pfNotSent: { en: 'Not sent', hi: 'भेजा नहीं गया' },
    pfWaiting: { en: '{0} waiting to send', hi: '{0} भेजने के इंतज़ार में' },
    pfRefused: { en: '{0} not accepted by the server', hi: '{0} सर्वर ने नहीं लिए' },
    /* change your own PIN */
    pfPin: { en: 'Change your PIN', hi: 'अपना PIN बदलें' },
    adPl_pfPin: { en: 'Change your PIN', hi: 'अपना PIN बदलें' },     // "who opened what" (adoption.js reads adPl_{name})
    pfPinNow: { en: 'The PIN you use now', hi: 'अभी का PIN' },
    pfPinNew: { en: 'New PIN', hi: 'नया PIN' },
    pfPinAgain: { en: 'New PIN again', hi: 'नया PIN फिर से' },
    pfPinSave: { en: 'Change the PIN', hi: 'PIN बदलें' },
    pfPinSaving: { en: 'Changing', hi: 'बदल रहे हैं' },
    pfPinNeed: { en: 'Type all three, four digits each.', hi: 'तीनों भरिए, हर एक में चार अंक।' },
    pfPinDiffer: { en: 'The two new PINs are not the same.', hi: 'दोनों नए PIN एक जैसे नहीं हैं।' },
    pfPinSame: { en: 'That is the PIN you have now.', hi: 'यह तो आपका अभी का PIN है।' },
    pfPinWrong: { en: 'The PIN you use now is not right.', hi: 'अभी का PIN सही नहीं है।' },
    pfPinLocked: { en: 'Too many wrong PINs. Try again in {0} min.', hi: 'कई बार गलत PIN डाला गया। {0} मिनट बाद फिर कोशिश कीजिए।' },
    pfPinNo: { en: 'This PIN cannot be used. Choose another.', hi: 'यह PIN नहीं रखा जा सकता। दूसरा चुनिए।' },
    pfPinUnsure: { en: 'No answer came. The PIN may have changed. When asked to sign in, try the new PIN first, then the old one.', hi: 'जवाब नहीं आया। PIN शायद बदल चुका है। लॉगिन माँगा जाए तो पहले नया PIN डालिए, फिर पुराना।' },
    pfPinDone: { en: 'PIN changed. Your other phones will ask for the new one.', hi: 'PIN बदल गया। आपके दूसरे फ़ोन नया PIN माँगेंगे।' },
    pfDiscard: { en: 'Discard', hi: 'हटाएं' },
    pfSentAgain: { en: 'Sent again', hi: 'फिर भेज दिया' },
    pfDiscardTitle: { en: 'Discard this change?', hi: 'यह बदलाव हटा दें?' },
    pfDiscardMsg: { en: 'It is taken off this phone and is not sent.', hi: 'यह इस फ़ोन से हट जाएगा और भेजा नहीं जाएगा।' },
    /* said when it happens: v2's sentence (v2/shell.js shRefusedNow), in the lines the note has */
    pfRefusedNow: { en: 'The server did not take a change', hi: 'सर्वर ने एक बदलाव नहीं लिया' },
    pfRefusedNowN: { en: 'The server did not take {0} changes', hi: 'सर्वर ने {0} बदलाव नहीं लिए' },
    pfRefusedMore: { en: '{0}, and {1} more', hi: '{0} और {1} अन्य' },
    pfRefusedWhere: { en: 'It is in Profile, under Not sent.', hi: 'यह प्रोफ़ाइल में "भेजा नहीं गया" के नीचे है।' },
    pfRefusedWhereN: { en: 'They are in Profile, under Not sent.', hi: 'ये प्रोफ़ाइल में "भेजा नहीं गया" के नीचे हैं।' },
    pfClash: { en: 'Two people changed the same thing', hi: 'दो लोगों ने एक ही चीज़ बदली' },
    pfClashKept: { en: 'What you saved was kept and is on its way.', hi: 'आपका बदलाव रखा गया है और भेजा जा रहा है।' },
    pfWhyStale: { en: 'Someone else changed this record first, and your change could not be put on top. Open it, look, and save again.', hi: 'किसी और ने यही रिकॉर्ड पहले बदल दिया और आपका बदलाव उस पर नहीं लग सका। उसे खोलकर देखें और फिर से सेव करें।' },
    pfWhyPaid: { en: 'Only the owner or a supervisor marks a bill as paid.', hi: 'बिल चुकाया गया है, यह सिर्फ़ मालिक या सुपरवाइज़र लिखते हैं।' },
    pfWhyBill: { en: 'A bill cannot be changed after it is entered.', hi: 'दर्ज होने के बाद बिल नहीं बदला जा सकता।' },
    pfWhyReport: { en: 'This report is already being dealt with, so it was not taken back.', hi: 'इस रिपोर्ट पर काम शुरू हो चुका है, इसलिए यह वापस नहीं ली गई।' },
    pfWhyOdoOwner: { en: 'Only the owner corrects the odometer of a bus.', hi: 'बस के मीटर की रीडिंग सिर्फ़ मालिक ठीक करते हैं।' },
    pfWhyOdoMoved: { en: 'The reading of this bus changed after you opened it. Drop your change, look at the bus, then correct it again.', hi: 'आपके खोलने के बाद इस बस की रीडिंग बदल गई। अपना बदलाव हटाइए, बस देखिए, फिर ठीक कीजिए।' },
    pfWhyHead: { en: 'Why', hi: 'वजह' },
    pfWhenHead: { en: 'When', hi: 'कब' },
    pfOpenIt: { en: 'Open it', hi: 'खोलें' },
    pfAgain: { en: 'Send again', hi: 'फिर भेजें' },
    pfDropMine: { en: 'Drop my change', hi: 'मेरा बदलाव हटाएं' },
    pfMineShown: { en: 'It opens with your change in it. Put it right and save, or drop it.', hi: 'यह आपके बदलाव के साथ खुलेगा। ठीक करके दर्ज कीजिए, या बदलाव हटाइए।' },
    pfWhyDecidedOld: { en: 'This check changed after you decided. Look at it again, then decide.', hi: 'आपके फ़ैसले के बाद यह जाँच बदल गई है। इसे दोबारा देखें, फिर फ़ैसला करें।' },
    pfWhyFillGone: { en: 'This fill was removed meanwhile, so your change to it was not saved.', hi: 'यह फ़िल इस बीच हटा दी गई, इसलिए आपका बदलाव सेव नहीं हुआ।' },
    pfWhyPartGone: { en: 'This part was deleted meanwhile, so the part was not changed. A stock entry made for it is kept.',
      hi: 'यह पुर्ज़ा इस बीच हटा दिया गया, इसलिए पुर्ज़े में बदलाव नहीं हुआ। इसकी स्टॉक एंट्री रखी गई है।' },
    /* a record's kind: v2's words where it had one (v2/screens/me.js meRec...), then the words the screens use */
    pfRecJob: { en: 'Job card', hi: 'जॉब कार्ड' },
    pfRecBus: { en: 'Bus', hi: 'बस' },
    pfRecCrew: { en: 'Crew', hi: 'स्टाफ़' },
    pfRecPart: { en: 'Part', hi: 'पार्ट' },
    pfRecFuel: { en: 'Fuel fill', hi: 'डीज़ल भराई' },
    pfRecDuty: { en: 'Duty board', hi: 'ड्यूटी बोर्ड' },
    pfRecOther: { en: 'Record', hi: 'रिकॉर्ड' },
    pfStaffLogin: { en: 'Staff login', hi: 'स्टाफ़ का लॉगिन' },
    pfRecGate: { en: 'Gate check', hi: 'गेट चेक' },
    pfRecPass: { en: 'Gate pass', hi: 'गेट पास' },
    pfRecBill: { en: 'Bill', hi: 'बिल' },
    pfRecSupplier: { en: 'Supplier', hi: 'सप्लायर' },
    pfRecStock: { en: 'Stock', hi: 'स्टॉक' },
    pfRecCount: { en: 'Stock count', hi: 'स्टॉक की गिनती' },
    pfRecReport: { en: 'Report', hi: 'रिपोर्ट' },
    pfRecIncident: { en: 'Incident', hi: 'घटना' },
    pfRecNote: { en: 'Note', hi: 'नोट' },
    pfRecPiece: { en: 'Tyres and batteries', hi: 'टायर और बैटरी' },
    pfRecBreakdown: { en: 'Breakdown', hi: 'ब्रेकडाउन' },
    pfRecClaim: { en: 'Insurance claim', hi: 'बीमा क्लेम' },
    pfRecPolicy: { en: 'Insurance policy', hi: 'बीमा पॉलिसी' },
    pfRecClaimNote: { en: 'Note on a claim', hi: 'क्लेम पर नोट' },
    pfWhyBackReason: { en: 'Say why the job goes back, then send it.', hi: 'जॉब वापस क्यों जा रहा है, यह लिखकर भेजें।' },
    pfWhyAwayKept: { en: 'An Inbox row is brought back, not deleted.', hi: 'इनबॉक्स की लाइन वापस लाई जाती है, हटाई नहीं जाती।' },
    pfRecRoute: { en: 'Route', hi: 'रूट' },
    pfRecAlias: { en: 'redBus name', hi: 'redBus नाम' },
    pfSignOutTitle: { en: 'Sign out?', hi: 'लॉगआउट करें?' },
    pfSignOutWaiting: { en: '{0} entries are waiting to be sent. They go when you next sign in with signal.', hi: '{0} एंट्री भेजने के इंतज़ार में हैं। अगली बार सिग्नल के साथ लॉगिन करने पर चली जाएँगी।' },
    pfSignOutRemoved: { en: 'Your records are taken off this phone. Your next sign-in downloads them again.', hi: 'आपके रिकॉर्ड इस फ़ोन से हट जाएँगे। अगली बार लॉगिन करने पर फिर डाउनलोड होंगे।' },
    pfSignOutPlain: { en: 'Your next sign-in on this phone needs signal.', hi: 'इस फ़ोन पर अगले लॉगिन के लिए सिग्नल चाहिए।' }
  });

  var ROLE_WORD = {
    owner: 'roleOwner', supervisor: 'roleSupervisor', crewmanager: 'roleCrewManager', store: 'roleStore',
    mechanic: 'roleMechanic', driver: 'roleDriver', conductor: 'roleConductor', office: 'roleOffice'
  };

  /* ===== Pure rules (tested in node) ======================================================================= */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function clock(ms) { var d = new Date(Number(ms)); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function dayKey(ms) { var d = new Date(Number(ms)); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); }

  /* v2/screens/me.js checkedIn(): this person's records, newest first; the newest dated TODAY decides. Nothing
     today, or a check-out newest, means the next thing is a check in. */
  function state(rows, userId, now) {
    var mine = (rows || []).filter(function (a) { return a && a.userId === userId; })
      .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    var today = dayKey(now);
    if (mine.length && dayKey(mine[0].at) === today) return { checkedIn: mine[0].type === 'in', at: mine[0].at, type: mine[0].type };
    return { checkedIn: false, at: null, type: null };
  }

  /* What this phone still has to send: the records on its list, and those that have gone without a picture that is still
     on its way (v2/sync.js info().owed; `pending` alone from a build before it). */
  function owed(info) { return Number(info.owed) || Number(info.pending) || 0; }

  /* The sign-out dialog's sentence, in the order ui.md 7.2 gives: work waiting, else a role whose records are
     taken off the phone at sign-out (Cache.REMOVE_ON_SIGN_OUT; empty today), else the plain one. */
  function signOutMessage(o) {
    if (o.pending > 0) return { id: 'pfSignOutWaiting', args: [o.pending] };
    if ((o.removeRoles || []).indexOf(o.role) >= 0) return { id: 'pfSignOutRemoved' };
    return { id: 'pfSignOutPlain' };
  }

  /* v2/screens/me.js isLate(): by the garage's configured shift start. */
  function isLate(at, cutoff) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(cutoff || ''));
    if (!m) return false;
    var d = new Date(Number(at));
    return (d.getHours() * 60 + d.getMinutes()) > (Number(m[1]) * 60 + Number(m[2]));
  }

  /* v2/screens/me.js metres(): great-circle distance. */
  function metres(a, b, c, d) {
    var R = 6371000, rad = Math.PI / 180;
    var dLat = (c - a) * rad, dLon = (d - b) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
  }

  /* The record v2/screens/me.js saveCheck() writes, field for field. `garage` is the meta row with key 'garage'. */
  function record(o) {
    var g = o.garage, lat = null, lng = null, dist = null;
    if (o.pos && o.pos.coords) {
      lat = o.pos.coords.latitude; lng = o.pos.coords.longitude;
      /* Only against a REAL garage point: until the owner captures one the stored coordinates are a placeholder,
         and a distance off a placeholder means nothing. `dist` stays null instead of lying. */
      if (g && g.locSet) dist = metres(g.lat, g.lng, lat, lng);
    }
    return {
      id: o.id, userId: o.userId || null, type: o.kind, at: o.at, lat: lat, lng: lng, dist: dist, selfie: o.selfie,
      late: o.kind === 'in' && isLate(o.at, (g && g.lateCutoff) || ''),
      flagged: lat === null || !!(g && g.locSet && dist !== null && dist > g.radiusM)
    };
  }

  /* ===== Browser pieces ===================================================================================== */

  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  function geo() {
    var nav = root.navigator;
    if (!nav || !nav.geolocation || !nav.geolocation.getCurrentPosition) return Promise.resolve(null);
    return new Promise(function (res) {
      var done = false;
      try {
        nav.geolocation.getCurrentPosition(function (p) { if (!done) { done = true; res(p); } },
          function () { if (!done) { done = true; res(null); } }, { enableHighAccuracy: true, timeout: 8000 });
      } catch (e) { res(null); }
    });
  }

  /* v2/ui/photos.js shrinkPhoto(): long side to `max`, JPEG. Resolves a data URL, or '' when the file will not
     decode. */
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

  function A() { return root.App; }
  function Ki() { return root.Kit; }
  function ic(n, s) { return root.Icon(n, s); }

  /* ===== The attendance sheet (selfie, then location, then save) =========================================== */

  var flow = null;     // { kind, ctx, photo, saving, saved, done }

  /* Resolves { ok, kind, at } when the sheet is closed: ok true if a record was saved. Shared by the Profile
     sheet and the driver's Me (N6 calls Profile.checkIn(ctx) / Profile.checkOut(ctx)). */
  function begin(kind, ctx) {
    return new Promise(function (resolve) {
      flow = { kind: kind, ctx: ctx, photo: '', saving: false, saved: null, resolve: resolve };
      ctx.load(['meta']).catch(function () {});
      ctx.open('pfCheck', { kind: kind });
    });
  }
  function checkIn(ctx) { return begin('in', ctx); }
  function checkOut(ctx) { return begin('out', ctx); }

  function checkSpec(args, ctx) {
    var kind = args && args.kind === 'out' ? 'out' : 'in';
    var K = Ki();
    if (!flow || flow.kind !== kind) flow = { kind: kind, ctx: ctx, photo: '', saving: false, saved: null, resolve: function () {} };
    var f = flow;
    var label = W.t(kind === 'out' ? 'pfCheckOut' : 'checkIn');
    return {
      name: 'pfCheck', title: label, detent: 'large',
      body: K.photo({ id: 'pf-face', label: W.t('pfFace') }) + '<p class="sh-err" id="pf-bad" role="alert" hidden></p>',
      actions: [K.button({ label: label, kind: 'primary', act: 'pfSave', disabled: true, control: 'profile-check-save', hint: W.t('pfFaceNeeded') })],
      onClose: function () { var r = f.resolve; flow = null; r({ ok: !!f.saved, kind: kind, at: f.saved }); },
      onOpen: function (h) { wireCheck(h, f); }
    };
  }

  function wireCheck(h, f) {
    var el = h.el, K = Ki();
    var input = el.querySelector('#pf-face');
    var save = el.querySelector('[data-act="pfSave"]');
    var hint = el.querySelector('.k-hint');
    var label = W.t(f.kind === 'out' ? 'pfCheckOut' : 'checkIn');
    /* The FRONT camera: this is a selfie, and the photo slot of the kit asks for the back one. */
    if (input) input.setAttribute('capture', 'user');
    if (input) input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      shrink(file, 900).then(function (data) {
        var bad = el.querySelector('#pf-bad');
        if (!data) {                        // said, and the box emptied so the same picture can be chosen again
          input.value = '';
          if (bad) { bad.textContent = W.t('pfPhotoBad'); bad.hidden = false; }
          return;
        }
        if (bad) bad.hidden = true;
        f.photo = data;
        save.removeAttribute('aria-disabled');
        if (hint) hint.hidden = true;
        var slot = el.querySelector('.k-photo-slot');
        if (slot) slot.style.backgroundImage = 'url(' + data + ')';
        slot && slot.classList.add('pf-has');
        var s = root.Sync;
        if (s && typeof s.uploadPhoto === 'function') {
          Promise.resolve(s.uploadPhoto(data)).then(function (url) { if (url) f.photo = url; }, function () { /* the data URL stands */ });
        }
      });
    });
    K.on(el, 'pfSave', function () {
      if (!f.photo || f.saving) return;
      f.saving = true;
      save.setAttribute('aria-disabled', 'true');
      save.querySelector('span').textContent = W.t(f.kind === 'out' ? 'pfCheckingOut' : 'pfCheckingIn');
      var back = function () { f.saving = false; save.removeAttribute('aria-disabled'); save.querySelector('span').textContent = label; };
      geo().then(function (p) {
        if (p && p.coords) return p;
        /* No position: asked before anything is saved (the old app's confirm). Cancel saves nothing and leaves the
           photo on the sheet. */
        return K.dialog({ title: W.t('pfNoLocationTitle'), body: W.t('pfNoLocationMsg'), ok: W.t('pfSaveWithout') }).then(function (yes) {
          if (!yes) throw { cancelled: true };
          return null;
        });
      }).then(function (p) {
        var ctx = f.ctx, at = ctx.now();
        var garage = null, meta = ctx.rows('meta');
        for (var i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage') { garage = meta[i]; break; }
        var rec = record({ id: uid('a-'), userId: ctx.user && ctx.user.id, kind: f.kind, at: at, selfie: f.photo, pos: p, garage: garage });
        return ctx.write('attendance', rec).then(function () {
          f.saved = at;
          h.close();
          K.toast(W.t(f.kind === 'out' ? 'pfCheckedOutToast' : 'pfCheckedInToast', [clock(at)]));
        });
      }).then(null, function (e) {
        back();
        if (e && e.cancelled) return;
        K.toast(W.t('pfCheckFailed'));
      });
    });
  }

  /* ===== Change your PIN =================================================================================== */

  var PIN_FIELDS = [['pf-pin-now', 'pfPinNow', 'old'], ['pf-pin-new', 'pfPinNew', 'pin'], ['pf-pin-again', 'pfPinAgain', 'again']];
  function offline() { var n = root.navigator; return !!n && n.onLine === false; }

  /* what became of a change that did not go through (v2/sync.js changePin), in words */
  function pinWhy(e) {
    if (e && e.unsure) return W.t('pfPinUnsure');
    if (e && e.status === 403) return W.t('pfPinWrong');
    if (e && e.status === 429) return W.t('pfPinLocked', [Math.max(1, Math.ceil((e.retryAfterSec || 60) / 60))]);
    if (e && e.status === 400) return W.t('pfPinNo');
    return W.t('shNotSaved');
  }

  /* The PINs are typed into this closure and nowhere else. Nothing is written as a record: the server is asked, and the
     only thing kept is the PIN this phone signs in with when there is no signal, where it keeps one. */
  function pinSpec(args, ctx) {
    var K = Ki(), st = { old: '', pin: '', again: '', working: false, open: true }, off = null;
    var four = function (v) { return /^\d{4}$/.test(v); };
    var missing = function () {
      if (offline()) return W.t('shOffline');
      return four(st.old) && four(st.pin) && four(st.again) ? '' : W.t('pfPinNeed');
    };
    return {
      name: 'pfPin', title: W.t('pfPin'), detent: 'large',
      body: K.group({ rows: PIN_FIELDS.map(function (f) { return K.field({ id: f[0], label: W.t(f[1]), type: 'password', inputmode: 'numeric', maxlength: 4, stack: true }); }) }) +
        '<p class="sh-err" id="pf-pin-err" role="alert" hidden></p>',
      actions: [K.button({ label: W.t('pfPinSave'), act: 'pfPinGo', disabled: true, control: 'profile-pin-save', hint: missing() || W.t('pfPinNeed') })],
      onClose: function () { st.open = false; st.old = st.pin = st.again = ''; if (off) off(); off = null; },
      onOpen: function (h) {
        var el = h.el;
        var say = function (words) {
          var line = el.querySelector('#pf-pin-err');
          if (line) { line.textContent = words; line.hidden = !words; }
        };
        var foot = function () {
          var why = missing(), bt = el.querySelector('[data-act="pfPinGo"]'), hint = el.querySelector('.k-hint');
          if (!bt) return;
          if (why || st.working) bt.setAttribute('aria-disabled', 'true'); else bt.removeAttribute('aria-disabled');
          bt.querySelector('span').textContent = W.t(st.working ? 'pfPinSaving' : 'pfPinSave');
          if (st.working) bt.setAttribute('data-why', W.t('pfPinSaving')); else bt.removeAttribute('data-why');   // said on a second press
          if (hint) { hint.textContent = why; hint.hidden = !why || st.working; }
        };
        root.addEventListener('online', foot);
        root.addEventListener('offline', foot);
        off = function () { root.removeEventListener('online', foot); root.removeEventListener('offline', foot); };
        el.addEventListener('input', function (ev) {
          var t = ev.target;
          PIN_FIELDS.forEach(function (f) {
            if (!t || t.id !== f[0]) return;
            var digits = String(t.value).replace(/\D/g, '').slice(0, 4);
            if (digits !== t.value) t.value = digits;
            st[f[2]] = digits;
            say('');
            foot();
          });
        });
        K.on(el, 'pfPinGo', function () {
          if (st.working || missing()) return;
          if (st.pin !== st.again) return say(W.t('pfPinDiffer'));
          if (st.pin === st.old) return say(W.t('pfPinSame'));
          var user = ctx.user, pin = st.pin;
          st.working = true; say(''); foot();
          /* A sheet closed meanwhile still takes the answer, and says it. */
          Promise.resolve(root.Sync.changePin(st.old, pin)).then(function (r) {
            /* not for a person who has signed out of this phone meanwhile: their kept PIN is forgotten */
            if (r && r.here && root.SignIn) root.SignIn.keepPin(user, pin);
            if (r && r.here && root.NextAlerts) root.NextAlerts.pinChanged();    // the server dropped the phone's address
            if (st.open) h.close();
            K.toast(W.t('pfPinDone'));
          }).then(null, function (e) {
            st.working = false;
            if (!st.open) return K.toast(pinWhy(e));
            say(pinWhy(e));
            var now = el.querySelector('#pf-pin-now');
            if (e && e.status === 403 && now) { now.value = ''; st.old = ''; now.focus(); }
            foot();
          });
        });
        foot();
      }
    };
  }

  /* ===== The Profile sheet ================================================================================= */

  function profileBody(ctx) {
    var K = Ki(), u = ctx.user || {};
    var st = state(ctx.rows('attendance'), u.id, ctx.now());
    var rows = [];

    var top = '<div class="pf-top">' + K.avatar({ id: u.id, name: u.name, size: 64 }) +
      '<h3 class="pf-name">' + K.esc(u.name || '') + '</h3>' +
      '<p class="pf-role">' + K.esc(ROLE_WORD[u.role] ? W.t(ROLE_WORD[u.role]) : String(u.role || '')) + '</p></div>';

    var attendance;
    if (st.checkedIn) {
      attendance = K.row({
        title: W.t('pfCheckedInAt', [clock(st.at)]), icon: { name: 'power', tone: 'green' },
        right: { html: '<button type="button" class="pf-pill" data-act="pfCheckOut" data-control="profile-checkout">' + K.esc(W.t('pfCheckOut')) + '</button>' }
      });
    } else {
      attendance = K.row({ act: 'pfCheckIn', title: W.t('checkIn'), icon: { name: 'power', tone: 'green' }, control: 'profile-checkin' });
    }

    var lang = K.row({
      title: W.t('language'),
      right: { html: '<span class="pf-lang">' + K.segmented({ id: 'pfLang', on: W.lang(), items: [{ id: 'en', label: 'English' }, { id: 'hi', label: 'हिन्दी' }] }) + '</span>' }
    });

    var extra = [K.row({ act: 'pfOpen', args: 'pfPin', title: W.t('pfPin'), icon: { name: 'key', tone: 'grey' }, chevron: true, control: 'profile-pin' })];
    if (ctx.can('viewAdoption')) extra.push(K.row({ act: 'pfOpen', args: 'adoption', title: W.t('pfAdoption'), icon: { name: 'people', tone: 'grey' }, chevron: true, control: 'profile-adoption' }));
    /* who changed what, asked of the server when it opens (saathi-next-changelog-ui.md 4) */
    if (ctx.can('viewAdoption')) extra.push(K.row({ act: 'pfOpen', args: 'changes', title: W.t('pfChangelog'), icon: { name: 'clock', tone: 'grey' }, chevron: true, control: 'profile-changelog' }));
    if (ctx.can('viewAdoption') && ctx.can('addPurchase')) extra.push(K.row({ act: 'pfOpen', args: 'importExcel', title: W.t('pfImport'), icon: { name: 'box', tone: 'grey' }, chevron: true, control: 'profile-import' }));
    if (ctx.can('garageSetup')) extra.push(K.row({ act: 'pfOpen', args: 'garageSetup', title: W.t('pfSetup'), icon: { name: 'wrench', tone: 'grey' }, chevron: true, control: 'profile-setup' }));
    if (ctx.can('manageStaff')) extra.push(K.row({ act: 'pfOpen', args: 'staffLogins', title: W.t('pfStaff'), icon: { name: 'person', tone: 'grey' }, chevron: true, control: 'profile-staff' }));

    var out = top;
    out += K.group({ head: W.t('pfAttendance'), rows: [attendance] });
    out += K.group({ head: W.t('language'), rows: [lang] });
    if (root.NextAlerts) out += root.NextAlerts.group(ctx);
    out += K.group({ rows: extra });

    var s = root.Sync, info = {}, refused = refusedList();
    try { info = (s && s.info) ? s.info() : {}; } catch (e) { info = {}; }
    var pending = owed(info);
    if (pending > 0 || refused.length) {
      if (pending > 0) rows.push(K.row({ title: { html: '<span class="k-muted">' + K.esc(W.t('pfWaiting', [pending])) + '</span>' } }));
      if (refused.length) rows.push(K.row({ act: 'pfRefusedOpen', title: W.t('pfRefused', [refused.length]), chevron: true, icon: { name: 'warning', tone: 'red' } }));
      out += K.group({ head: W.t('pfNotSent'), rows: rows });
    }

    out += K.group({ rows: [K.row({ act: 'pfSignOut', title: { html: '<span class="pf-danger">' + K.esc(W.t('signOut')) + '</span>' }, control: 'profile-signout' })] });
    return out;
  }

  var profileUp = null;    // the open Profile sheet: "Open it" on a refused change leaves it too

  function profileSpec(args, ctx) {
    var K = Ki(), mine = null, unwatch = null;
    return {
      name: 'profile', title: W.t('pfTitle'),
      /* ui.md 7.2 says the starting detent is medium. The kit (next/kit.js) can leave medium only by a text field
         taking focus: dragging up snaps back and scrolling does not lift it (4.13 asks for both), so the rows below
         the fold -- Sign out among them -- cannot be reached from a medium sheet. Large until the kit has both. */
      detent: 'large',
      body: profileBody(ctx),
      onClose: function () { if (profileUp === mine) profileUp = null; if (unwatch) unwatch(); },
      onOpen: function (h) {
        var el = h.el;
        profileUp = mine = h;
        var again = function () {
          var b = el.querySelector('.k-sheet-body');
          if (!b) return;
          h.update(profileBody(ctx));
          el.querySelector('.k-sheet-title').textContent = W.t('pfTitle');
        };
        /* The attendance and the garage row are read now: a device that has not read `attendance` yet must still
           be offered Check in (v2/screens/me.js checkedIn: the right default for both). */
        ctx.load(['attendance', 'meta']).then(again, again);
        if (root.NextAlerts) unwatch = root.NextAlerts.opened(el, again);
        K.on(el, 'pfCheckIn', function () { checkIn(ctx).then(function () { again(); }); });
        K.on(el, 'pfCheckOut', function () { checkOut(ctx).then(function () { again(); }); });
        K.on(el, 'pfLang', function (b) {
          W.setLang(String(b.args)); ctx.redraw(); again();
          if (root.NextAlerts) root.NextAlerts.langChanged();      // the alerts come in the phone's language
        });
        K.on(el, 'pfOpen', function (b) { A().sheet(String(b.args), undefined, b); });
        K.on(el, 'pfRefusedOpen', function (b) { A().sheet('pfRefused', undefined, b); });
        K.on(el, 'pfSignOut', function () {
          var s = root.Sync, info = {};
          try { info = (s && s.info) ? s.info() : {}; } catch (e) { info = {}; }
          var C = root.Cache;
          var m = signOutMessage({ pending: owed(info), role: ctx.role, removeRoles: (C && C.REMOVE_ON_SIGN_OUT) || [] });
          K.dialog({ title: W.t('pfSignOutTitle'), body: W.t(m.id, m.args), ok: W.t('signOut'), danger: true }).then(function (yes) {
            if (yes) { h.close(); A().signOut(); }
          });
        });
      }
    };
  }

  /* ===== A change the server did not accept: named, and said when it happens =============================== */

  function refusedList() {
    var s = root.Sync;
    try { return (s && s.refused && s.refused()) || []; } catch (e) { return []; }
  }

  /* What a refused record is called: its kind, then what names it where it is shown (v2/screens/me.js recordTitle, which
     looked in the cache alone and named by one field). A name here is worked out below, or is the record's own field. */
  var KINDS = {
    jobcards: ['pfRecJob', 'bus', 'problem'], buses: ['pfRecBus', 'regNo'], drivers: ['pfRecCrew', 'name'], users: ['pfStaffLogin', 'name'],
    parts: ['pfRecPart', 'name'], ledger: ['pfRecStock', 'part', 'day'], audits: ['pfRecCount', 'day'],
    purchases: ['pfRecBill', 'supplier', 'billNo'], vendors: ['pfRecSupplier', 'name'],
    fuel: ['pfRecFuel', 'bus', 'day'], def: ['pfRecFuel', 'bus', 'day'],
    dutylog: ['pfRecDuty', 'crew', 'bus'], nightlist: ['pfRecDuty', 'day'],
    gatechecks: ['pfRecGate', 'bus'], gatepasses: ['pfRecPass', 'no', 'bus'], components: ['pfRecPiece', 'label', 'serial'],
    driverreports: ['pfRecReport', 'bus', 'problem'], breakdowns: ['pfRecBreakdown', 'bus', 'day'], claims: ['pfRecClaim', 'bus'],
    policies: ['pfRecPolicy', 'bus'], claimnotes: ['pfRecClaimNote', 'day'],
    incidents: ['pfRecIncident', 'crew', 'day'], crewnotes: ['pfRecNote', 'crew', 'day'], attendance: ['pfAttendance', 'day'],
    routes: ['pfRecRoute', 'name'], rbalias: ['pfRecAlias', 'name'], meta: ['pfSetup']
  };
  var NAMES = {
    bus: function (r) { return other('buses', r.busId, 'regNo', r.regNo); },
    crew: function (r) { return other('drivers', r.crewId || r.driverId, 'name', r.crewName); },
    part: function (r) { return other('parts', r.partId, 'name'); },
    supplier: function (r) { return r.supplier || other('vendors', r.vendorId, 'name'); },
    day: function (r) {
      var d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(r.date || ''));
      return Ki().day(d ? new Date(Number(d[1]), d[2] - 1, Number(d[3])).getTime() : r.at || r.loggedAt);
    }
  };

  /* Read by its id from the device's own copy: Profile does not load every store, and a record its refused change deletes
     is still there, marked. One that cannot be read is not known, and the names go on without it. */
  function row(store, id) {
    return Promise.resolve().then(function () { return id ? root.DB._rawGet(store, id) : null; }).then(null, function () { return null; });
  }
  function other(store, id, field, known) { return row(store, id).then(function (r) { return (r && r[field]) || known; }); }

  function nameOf(r) {
    var k = KINDS[r.store] || ['pfRecOther', 'name', 'bus'];
    /* a row put away from the Inbox is kept with the garage's settings, and is none of them */
    if (r.store === 'meta' && /^away:/.test(String(r.id))) return Promise.resolve(W.t('inbox'));
    var kind = W.t(k[0]);
    if (k.length === 1) return Promise.resolve(kind);
    return row(r.store, r.id).then(function (rec) {
      return Promise.all(k.slice(1).map(function (f) { return !rec ? '' : NAMES[f] ? NAMES[f](rec) : rec[f]; }));
    }).then(function (parts) {
      parts = parts.map(function (v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }).filter(Boolean);
      return kind + ': ' + (parts.join(' \u00b7 ') || r.id);
    });
  }

  /* The server's sentence is shown as it comes, as v2 does. These the app knows (v2/sync.js, v2/pullapply.js, and the rules
     of sync_server.py), so it says them in the person's language: only for exactly these, because a sentence that merely
     looks like one of them says something else. */
  var WHY = {
    'stale-unresolved': 'pfWhyStale',
    'this check changed after you decided: look at it again, then decide': 'pfWhyDecidedOld',
    'this check was sent again after you opened it: look at it again, then decide': 'gateSentAgain',
    'this fill was removed, so the change to it was not saved': 'pfWhyFillGone',
    'this part was deleted, so the change to it was not saved': 'pfWhyPartGone',
    'only the owner or a supervisor marks a bill as paid': 'pfWhyPaid',
    'a bill cannot be changed after it is entered': 'pfWhyBill',
    'this report is already being dealt with': 'pfWhyReport',
    'only the owner corrects the odometer of a bus': 'pfWhyOdoOwner',
    /* rw and aw words are jobcard.js's and inbox.js's */
    'a job sent back needs new after photos to close': 'rwWhyPhotos',
    'sending a job back needs a reason': 'pfWhyBackReason',
    "a gate check or a driver's report cannot be put away": 'awWhyKind',
    'parts you took yourself are for somebody else to put away': 'awWhyOwn',
    'an Inbox row is brought back, not deleted': 'pfWhyAwayKept',
    'the reading of this bus changed after it was opened': 'pfWhyOdoMoved'
  };
  function whyText(reason) { return WHY.hasOwnProperty(reason) ? W.t(WHY[reason]) : reason; }
  /* Not a refusal, though it arrives with them (v2/sync.js noteConflict): two people changed the same field, this person's
     value stands and is sent again. It is not on the refused list, so nothing may say that it is. */
  function isClash(reason) { return /^stale-conflict( \([^()]*\))?$/.test(String(reason)); }

  var said = {};          // each refusal told so far: its key, and when the server refused it
  var told = [];          // the refusals the note is about, newest first
  var clash = false;      // and whether it is also, or only, about two people changing one thing
  var note = null;        // the note that is up (Kit.note), or null
  var turn = 0;           // moves on with what is to be said: a name still being read for the one before is dropped
  var drawList = null;    // the open Not sent list, drawn again; its shows() says whether the list itself is on show

  /* A change the server did not take, said the moment its answer arrives (session.js onRefused; v2/shell.js refusedNow,
     audit D17): the person has read "saved", and has gone on to something else. Once for each: the `n` newest on the list
     that have not been told. One that comes while the note is up is added to it. With the list on the screen it is a row
     there, and no note: a note lies over the rows, says what they say, and took the tap that was meant for one of them. */
  function refusedNow(n, reasons) {
    var clashes = (reasons || []).filter(isClash).length, left = n - clashes;
    var fresh = refusedList().filter(function (r) { return said[r.key] !== r.at && left-- > 0; });
    if (!fresh.length && !clashes) return;
    fresh.forEach(function (r) { said[r.key] = r.at; });
    var listed = !!drawList && drawList.shows();
    if (!listed) told = fresh.concat(told.filter(function (o) { return !fresh.some(function (r) { return r.key === o.key; }); }));
    if (clashes) clash = true;
    if (drawList) Ki().afterPress(drawList);      // the server's answer, whatever is being pressed in the list
    if (listed && !clashes) return;
    var mine = ++turn, r = told[0], many = told.length - 1;
    (r ? nameOf(r) : Promise.resolve()).then(function (name) {
      if (mine !== turn) return;
      var title = W.t('pfClash'), lines = [W.t('pfClashKept')];
      if (r) {
        if (clash) lines = [title + '. ' + lines[0]];
        else lines = [];
        title = many ? W.t('pfRefusedNowN', [many + 1]) : W.t('pfRefusedNow');
        lines = [many ? W.t('pfRefusedMore', [name, many]) : name, whyText(r.reason), W.t(many ? 'pfRefusedWhereN' : 'pfRefusedWhere')].concat(lines);
      }
      note = Ki().note({
        title: title, lines: lines,
        /* The list's onOpen takes the note down. When a form in the desk's pane is asked about first and the person keeps
           it, no list opens and the note stays. */
        onTap: function (el) { if (!r || drawList) note.close(); else A().sheet('pfRefused', undefined, el); },
        onGone: function () { note = null; if (mine === turn) { told = []; clash = false; } }
      });
    });
  }

  /* Signed out, or the session ended (session.js): what was said to the person who was here is not left up for the next
     one (v2/shell.js forgetSaid), nor put up late, by a name that was still being read. */
  function forgetSaid() {
    turn++; told = []; clash = false;
    if (note) note.close();
  }

  /* Insurance spec 2.6, last row: what was refused of a bus's policy (or of a bus that has one), and of the garage's
     insurers, is read through InsureWords.refusals, which makes one of all the keys of a bus. */
  function insRefusals(list, ctx) {
    var IW = root.InsureWords;
    if (!IW || typeof IW.refusals !== 'function' || !ctx || !ctx.rows) return [];
    try { return IW.refusals(list, ctx.rows('buses'), ctx.role, ctx.user) || []; } catch (e) { return []; }
  }

  /* The rows of the list: a refused record each, or all that was refused of one bus's policy. `id` names the row (its first
     key), `keys` are what is sent again or dropped with it, `why` the whole reason, `sub` what the list has room for.
     `again`: not for insurance when somebody else was first, for it was put on the newer copy twice already. `mine`: this
     device still shows the change, so the record opens with it. `names` by the record's key: until one is read, its kind. */
  function itemsOf(names, ctx) {
    var list = refusedList(), taken = {}, out = [];
    insRefusals(list, ctx).forEach(function (g) {
      var first = g.kind !== 'plain', why = whyText(String(g.reason || '')), at = 0;
      g.keys.forEach(function (k) { taken[k] = true; });
      list.forEach(function (r) { if (g.keys.indexOf(r.key) >= 0 && r.at > at) at = r.at; });
      out.push({ id: g.keys[0], keys: g.keys, busId: g.busId, rec: null, name: g.busId ? W.t('inRefRow', { reg: g.reg }) : W.t('inRefInsRow'),
        sub: first ? W.t('inRefShort') : why, why: first ? g.line + (g.more ? ' ' + g.more : '') : why, at: at, again: !first, mine: !first });
    });
    list.forEach(function (r) {
      if (taken[r.key]) return;
      var why = whyText(r.reason);
      out.push({ id: r.key, keys: [r.key], busId: null, rec: r, name: names[r.key] || W.t((KINDS[r.store] || ['pfRecOther'])[0]),
        sub: why, why: why, at: r.at, again: true, mine: true });
    });
    return out;
  }

  /* The sheet a refused record can be opened in, and the stores that sheet draws from: Profile loads few of them, and a
     sheet whose rows are not read says that nothing is there. */
  var DRAWS = {
    job: ['jobcards', 'buses', 'users', 'drivers', 'parts', 'ledger', 'meta'],
    bus: ['buses', 'jobcards', 'drivers', 'fuel', 'challans', 'meta'],
    person: ['drivers', 'incidents', 'attendance', 'buses', 'crewnotes', 'meta'],
    part: ['parts', 'ledger', 'jobcards', 'buses', 'users', 'purchases', 'vendors', 'meta'],
    fuelFill: ['fuel', 'def', 'buses', 'users'],
    ctBill: ['purchases', 'parts', 'vendors', 'ledger'],
    supplier: ['vendors', 'purchases'],
    trip: ['trips', 'buses', 'drivers', 'users'],
    breakdown: ['breakdowns', 'jobcards', 'buses', 'users'],
    policy: ['buses', 'policies', 'meta'],
    claim: ['claims', 'incidents', 'claimnotes', 'buses', 'drivers', 'users', 'meta', 'policies']
  };
  /* The record's own sheet as [name, args]. null for a kind that has none, for a record, or the one it is shown in, that is
     deleted on this phone, and for a policy or a claim of somebody who has no page for it. */
  function opener(it, ctx) {
    var r = it.rec, mayIns = ctx.can('insurance');
    if (!r) return Promise.resolve(it.busId && mayIns ? ['policy', { busId: it.busId }] : null);
    function at(sheet, store, id) {
      return row(store, id).then(function (x) { return x && !x._deleted ? [sheet, { id: String(id) }] : null; });
    }
    return row(r.store, r.id).then(function (rec) {
      var s = r.store;
      if (!rec || rec._deleted) return null;
      if (s === 'jobcards') return ['job', { id: r.id }];
      if (s === 'buses') return ['bus', { id: r.id }];
      if (s === 'drivers') return ['person', { id: r.id }];
      if (s === 'incidents' || s === 'crewnotes') return at('person', 'drivers', rec.crewId || rec.driverId);
      if (s === 'parts') return ['part', { id: r.id }];
      if (s === 'ledger') return at('part', 'parts', rec.partId);
      if (s === 'fuel' || s === 'def') return ['fuelFill', { key: s + ':' + r.id }];
      if (s === 'purchases') return ['ctBill', { id: r.id }];
      if (s === 'vendors') return ['supplier', { id: r.id, name: rec.name }];
      if (s === 'trips') return ['trip', { id: r.id }];
      if (s === 'breakdowns') return ['breakdown', { id: r.id }];
      if (s === 'policies') return mayIns && rec.busId ? ['policy', { busId: String(rec.busId) }] : null;
      if (s === 'claims' || s === 'claimnotes') return ctx.can('logIncident') && rec.incidentId ? ['claim', { incidentId: String(rec.incidentId) }] : null;
      return null;
    });
  }

  /* The refused records one by one, each named and with its reason (v2/screens/me.js refusals). A row opens a step that
     says why and when, with what can be done: open the record where it has a sheet (saving it there takes it off the
     list), send it again as it is (Sync.retry), or drop the change, asking first (Sync.discard, which fetches the
     server's copy again). The row's act keeps the name pfFix: test_next_press_browser.js presses it. */
  function refusedBody(names, ctx) {
    var K = Ki(), list = itemsOf(names, ctx);
    if (!list.length) return K.empty({ icon: 'check-circle', title: W.t('pfNotSent') });
    return '<div class="pf-refs">' + K.group({ rows: list.map(function (it) {
      return K.row({ act: 'pfFix', args: it.id, chevron: true, title: it.name, sub: it.sub });
    }) }) + '</div>';
  }

  function stepBody(it, name, canOpen) {
    var K = Ki(), rows = [K.row({ title: W.t('pfWhyHead'), sub: it.why })];
    if (it.at) rows.push(K.row({ title: W.t('pfWhenHead'), sub: K.day(it.at) + ', ' + clock(it.at) }));
    return '<div class="pf-refs">' + K.group({ head: name, rows: rows, foot: canOpen && it.mine ? W.t('pfMineShown') : undefined }) + '</div>';
  }
  function stepFoot(it, canOpen) {
    var K = Ki();
    return (canOpen ? K.button({ label: W.t('pfOpenIt'), act: 'pfOpenIt' }) : '') +
      (it.again ? K.button({ label: W.t('pfAgain'), kind: canOpen ? 'secondary' : 'primary', act: 'pfAgain' }) : '') +
      K.button({ label: W.t('pfDropMine'), kind: 'secondary', act: 'pfDropMine' });
  }

  function refusedSpec(args, ctx) {
    var K = Ki(), names = {}, draw = null, heard = null;
    return {
      name: 'pfRefused', title: W.t('pfNotSent'), detent: 'large', body: refusedBody(names, ctx),
      onClose: function () {
        if (drawList === draw) drawList = null;
        draw = null;
        if (heard && root.removeEventListener) root.removeEventListener('storage', heard);
      },
      onOpen: function (h) {
        var s = root.Sync, step = null, on = null, asked = 0, drawn = '';
        function item(id) { return itemsOf(names, ctx).filter(function (it) { return it.id === id; })[0] || null; }
        function onList() { return JSON.stringify(refusedList().map(function (r) { return [r.key, r.at]; })); }
        function paint() {
          if (step && step.on()) return;      // the step stands in the list's place, and draws it when it ends
          drawn = onList();
          h.update(refusedBody(names, ctx));
          if (told.length && !clash) forgetSaid();      // what came while a step stood here is on the list now
        }
        var again = draw = function () {
          if (step && step.on()) {
            if (!item(on.id)) step.end();     // sent again or dropped by another road: back to the list
            return;
          }
          paint();
          Promise.all(refusedList().map(function (r) {
            return names[r.key] ? false : nameOf(r).then(function (name) { names[r.key] = name; return true; });
          })).then(function (read) { if (read.some(Boolean)) K.afterPress(paint); });
        };
        draw.shows = function () { return !(step && step.on()); };
        draw();
        drawList = draw;
        if (told.length) forgetSaid();      // the list shows them
        /* settled in another tab of this phone, which says nothing to this one but that storage changed */
        heard = function () { if (draw === again && onList() !== drawn) K.afterPress(again); };
        if (root.addEventListener) root.addEventListener('storage', heard);
        K.on(h.el, 'pfFix', function (b) {
          var id = String(b.args), it = item(id), mine = ++asked;
          if (!it) { again(); return; }
          Promise.all([names[id] || !it.rec ? it.name : nameOf(it.rec), opener(it, ctx)]).then(function (got) {
            if (mine !== asked || draw !== again || (step && step.on()) || !item(id)) return;
            on = { id: id, to: got[1] };
            step = root.NextStep.open(h, { body: stepBody(it, got[0], !!on.to), footer: stepFoot(it, !!on.to), n: 1, onBack: again, from: b });
          });
        });
        K.on(h.el, 'pfOpenIt', function () {
          if (!step || !step.on() || !on.to) return;
          var to = on.to, here = step;
          Promise.resolve(ctx.load ? ctx.load(DRAWS[to[0]]) : null).then(null, function () { /* the sheet says what it lacks */ }).then(function () {
            if (draw !== again || !here.on()) return;      // closed, or gone back, while the stores were read
            h.close();
            if (profileUp) profileUp.close();
            setTimeout(function () { A().sheet(to[0], to[1]); }, 300);       // as the counter's swap does
          });
        });
        K.on(h.el, 'pfAgain', function () {
          var it = step && step.on() ? item(on.id) : null;
          if (!it) return;
          if (it.keys.filter(function (k) { return s.retry(k); }).length) K.toast(W.t('pfSentAgain'));
          step.end();
        });
        K.on(h.el, 'pfDropMine', function () {
          if (!step || !step.on()) return;
          var id = on.id;
          K.dialog({ title: W.t('pfDiscardTitle'), body: W.t('pfDiscardMsg'), ok: W.t('pfDiscard'), danger: true }).then(function (yes) {
            var it = yes && item(id);
            if (!it) return;
            /* every key is tried; one that could not be let go of is said, and the list has it still */
            Promise.all(it.keys.map(function (k) { return Promise.resolve().then(function () { return s.discard(k); }); }))
              .then(again, function () { K.toast(W.t('shNotSaved')); again(); });
          });
        });
      }
    };
  }

  /* ===== Registration ====================================================================================== */

  if (typeof App !== 'undefined') {
    App.defineSheet('profile', profileSpec, {
      viewAdoption: { id: 'profile-adoption', where: 'sheet:profile' },
      garageSetup: { id: 'profile-setup', where: 'sheet:profile' },
      manageStaff: { id: 'profile-staff', where: 'sheet:profile' },
      gateDecide: { id: 'profile-alerts', where: 'sheet:profile' }
    });
    App.defineSheet('pfCheck', checkSpec);
    App.defineSheet('pfPin', pinSpec);
    App.defineSheet('pfRefused', refusedSpec);
  }

  var api = { checkIn: checkIn, checkOut: checkOut, state: state, signOutMessage: signOutMessage, record: record, isLate: isLate, metres: metres, refusedNow: refusedNow, forgetSaid: forgetSaid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
