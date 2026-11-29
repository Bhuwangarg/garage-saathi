/* Garage Saathi v2 — the one cost basis for a bus.
 *
 * Pure: arrays in, numbers out. No store, no DOM; the clock is an ARGUMENT.
 *
 * THERE IS ONE COST BASIS, AND IT IS COMPUTED HERE. v1 had five per-bus cost
 * lenses — busreport, busacct, the bus detail's "Lifetime repair cost", the
 * money-pit list, history — each with a different basis, and they disagreed, so
 * people stopped reading all of them. Money (#7) and Buses (#5) both READ this
 * and neither recomputes it, because the only arrangement in which two screens
 * cannot disagree is that exactly one of them computes
 * (screens-assets.md §1.2; money-people §1.1).
 *
 * The rule that makes it reconcile: ONE RUPEE, ONE SOURCE RECORD, ONE PART. A
 * part is defined by the records it reads, never by a category somebody typed,
 * so no rupee can land in two parts and none can go missing.
 *
 *   id      part              reads
 *   fuel    Fuel & AdBlue     fuel.cost + def.cost, for this bus, `at` in window
 *   parts   Parts             jobcards.partsUsed line costs, healed from ledger
 *   labour  Labour            jobcards.labourHours x garage.labourRate
 *   outside Outside work      jobcards.externalCost + components.history[].cost
 *                             where type is send-out or return
 *   trip    Trip cash         trips.expenses[].amount, every category
 *   misc    Misc              incidents.cost
 *
 * Deliberately NOT in the total — each would count a rupee twice or change the
 * question: supplier bills (a bill buys stock; the stock is cost when it is
 * ISSUED to a card, so counting both counts it twice), challans (a liability),
 * audit shrinkage (Store's number). `notIn` names them so a screen can say so in
 * one line. `rows.purchases` is accepted and ignored for that reason.
 *
 * THE TOTAL IS WHAT COULD BE READ, MARKED AS NOT COMPLETE, WITH WHAT IS MISSING
 * NAMED (round 6, item 3; until then it was withheld whenever any one record
 * could not be read, and the owner's "Repair cost" tile was a dash on every
 * visit). `total` sums the parts that could be read; `complete` is true only when
 * every part was read and nothing was left out; `left` names what was left out,
 * by part and reason, and `leftWords` says it. A screen draws "Not complete" and
 * those words beside every total that is not complete: a smaller number is never
 * presented as complete. Two ways the total is still null:
 *   - nothing at all could be read (`why: 'unknown'`);
 *   - the parts do not sum to the total. That cannot happen while this file is
 *     right, and it is checked anyway, by a second path, because a total that
 *     disagrees with its parts is exactly how five bases happened. `why` says
 *     'mismatch'. A wrong total is worse than no total.
 * Zero and unknown are different, and still never look alike: a part that was
 * read and found nothing is 0 with `n: 0`; a part none of whose stores could be
 * read (or labour with hours and no rate) is null, drawn as a dash in its own
 * row, never as 0. `n` is how many records the part counted.
 *
 * What is left out, so the next reader does not have to guess. A field that IS
 * the record — fuel.cost, def.cost, an expense's amount, a part line's cost, a
 * ledger row's price — missing or not a finite number leaves that record out
 * ('no-amount', or 'no-price' for a part issue). A record that cannot be placed
 * in time is left out ('no-date'). A field that is optional by design —
 * labourHours, externalCost, an incident's cost, a send-out (which carries no
 * cost) — absent means nothing was recorded against it, which is 0; present but
 * not a number leaves it out. A store the part reads that was not read makes the
 * part unknown ('unread'). The garage labour rate is needed only if some card in the
 * window has hours: with hours and no rate, labour is unknown ('no-rate', with
 * the number of cards), and v1's silent fallback to 250 is not carried over
 * because it invents money.
 *
 * Each part is rounded to the whole rupee BEFORE the total is summed, so what
 * the screen draws adds up exactly: no card of six rounded figures whose sum is
 * a rupee away from the unrounded total's rounding.
 */
(function (root) {
  'use strict';

  const DAY = 86400000;

  const COPY = {
    costFuel:    { en: 'Fuel & AdBlue', hi: '' },
    costParts:   { en: 'Parts', hi: '' },
    costLabour:  { en: 'Labour', hi: '' },
    costOutside: { en: 'Outside work', hi: '' },
    costTrip:    { en: 'Trip cash', hi: '' },
    costMisc:    { en: 'Misc', hi: '' },
    /* What a total left out (round 6, item 3). The Hindi is drafted for the owner to correct, from
     * hindi/HINDI-WORDS.md where the word is there: मज़दूरी (labour), "पूरा" (complete), "अभी नहीं पढ़ा" (not read yet). */
    costNotComplete: { en: 'Not complete', hi: 'पूरा नहीं' },
    costLeftRate:    { en: { one: 'Labour on 1 card not counted: no rate set', other: 'Labour on {n} cards not counted: no rate set' },
                       hi: '{n} कार्ड की मज़दूरी नहीं गिनी: रेट तय नहीं' },
    costLeftHours:   { en: { one: 'Labour on 1 card not counted: its hours are not a number', other: 'Labour on {n} cards not counted: their hours are not a number' },
                       hi: '{n} कार्ड की मज़दूरी नहीं गिनी: घंटे सही नहीं लिखे' },
    costLeftPrice:   { en: { one: '1 part issue with no price not counted', other: '{n} part issues with no price not counted' },
                       hi: 'बिना दाम के {n} पुर्जे नहीं गिने' },
    costLeftDate:    { en: { one: '{part}: 1 record with no date not counted', other: '{part}: {n} records with no date not counted' },
                       hi: '{part}: बिना तारीख़ के {n} रिकॉर्ड नहीं गिने' },
    costLeftAmount:  { en: { one: '{part}: 1 record with no amount not counted', other: '{part}: {n} records with no amount not counted' },
                       hi: '{part}: बिना रकम के {n} रिकॉर्ड नहीं गिने' },
    costLeftUnread:  { en: '{part}: not read on this device yet', hi: '{part}: इस डिवाइस पर अभी नहीं पढ़ा' },
  };
  if (root.W && typeof root.W.register === 'function') root.W.register(COPY);

  const PARTS = [['fuel', 'costFuel'], ['parts', 'costParts'], ['labour', 'costLabour'],
                 ['outside', 'costOutside'], ['trip', 'costTrip'], ['misc', 'costMisc']];
  const NOT_IN = ['bills', 'challans', 'shrinkage'];

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function same(a, b) { return a != null && b != null && String(a) === String(b); }
  // null / undefined = nothing recorded (0); a number is itself; anything else
  // present is not money and the part that read it is unknown.
  function optional(v) { return v == null ? 0 : (isNum(v) ? v : null); }
  function live(r) { return r && !r._deleted; }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(ms) {
    const d = new Date(ms);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  /* Accumulator for one part (round 6, item 3). `unread`: none of the stores the part reads could be read, so the
   * part is unknown -- null, never 0. `left`: what the part could not count, by reason (and store), record by record;
   * everything else it read still counts. Before round 6 one bad record made the whole part unknown, the part made
   * the bus's total unknown and one bus the fleet's, so the owner's "Repair cost" tile was a dash on every visit. */
  function acc() { return { sum: 0, n: 0, unread: false, noRate: false, left: {} }; }
  function leave(a, why, store, n) {
    const k = why + '|' + (store || '');
    a.left[k] = (a.left[k] || 0) + (n == null ? 1 : n);
  }
  function add(a, v) { a.sum += v; a.n++; }
  // A record whose time cannot be placed, or whose money is not a number, is left out and named; the rest counts.
  function addRecord(a, w, money) {
    if (w === null) leave(a, 'no-date');
    else if (money === null) leave(a, 'no-amount');
    else add(a, money);
  }

  /* THREE OF forBus's PARTS, LIFTED OUT WORD FOR WORD (round 8, item 11) so that one card's cost (forCard) is
   * worked out by the same rules as a bus's: the parts of these cards healed from the ledger, their labour at the
   * garage's rate, and their outside cost. `a` is that part's accumulator. */
  function partsOf(cards, rows, a) {
    const ids = {};
    cards.forEach(function (j) { ids[String(j.id)] = true; });
    const want = {};                       // jobId -> key -> {qty, cost, unknown}
    rows.ledger.forEach(function (l) {
      if (!live(l) || l.type !== 'out' || l.jobId == null || !ids[String(l.jobId)]) return;
      const qty = Number(l.qty);
      if (!(qty > 0)) return;
      const key = String(l.partId) + '|' + (l.reused ? 'r' : 'n');
      const m = want[l.jobId] || (want[l.jobId] = {});
      const c = m[key] || (m[key] = { qty: 0, cost: 0, unknown: false });
      c.qty += qty;
      // A ledger row older than the price column has no unitCost; v1 falls back
      // to the part's current price. We hold no parts table, so it has no price
      // here — and only matters if the card does not already cover that quantity.
      if (isNum(l.unitCost)) c.cost += qty * l.unitCost; else c.unknown = true;
    });
    cards.forEach(function (j) {
      const got = {};
      (j.partsUsed || []).forEach(function (line) {
        const key = String(line.partId) + '|' + (line.reused ? 'r' : 'n');
        if (!isNum(line.cost) || optional(line.qty) === null) { leave(a, 'no-price'); return; }
        const g = got[key] || (got[key] = { qty: 0, cost: 0 });
        g.qty += line.qty == null ? 0 : line.qty; g.cost += line.cost;
        add(a, line.cost);
      });
      const w = want[j.id] || {};
      Object.keys(w).forEach(function (key) {
        const g = got[key] || { qty: 0, cost: 0 };
        if (w[key].qty - g.qty > 1e-9) {          // the ledger saw more leave than the card shows
          if (w[key].unknown) leave(a, 'no-price');
          else add(a, Math.max(0, w[key].cost - g.cost));
        }
      });
    });
  }

  function labourOf(cards, rows, a) {
    let hours = 0, withHours = 0, bad = 0;
    cards.forEach(function (j) {
      const h = optional(j.labourHours);
      if (h === null) bad++; else { hours += h; if (h > 0) withHours++; }
      a.n++;
    });
    if (bad) leave(a, 'bad-hours', null, bad);
    const rate = rows.garage && rows.garage.labourRate;
    if (hours === 0) a.sum = 0;
    else if (isNum(rate) && rate > 0) a.sum = hours * rate;
    else { a.noRate = true; leave(a, 'no-rate', null, withHours); }
  }

  function cardsOutsideOf(cards, a) {
    cards.forEach(function (j) {
      const v = optional(j.externalCost);
      if (v === null) leave(a, 'no-amount'); else add(a, v);
    });
  }

  function forBus(busId, days, rows, now) {
    if (!isNum(days) || days <= 0) throw new TypeError('Cost.forBus needs a positive number of days');
    if (!isNum(now)) throw new TypeError('Cost.forBus needs `now` as an argument — the module reads no clock');
    rows = rows || {};
    const lo = now - days * DAY, hi = now;
    const loY = ymd(lo), hiY = ymd(hi);
    // true / false / null (cannot be placed in time).
    function inWin(at) { return isNum(at) ? (at >= lo && at <= hi) : null; }

    const A = { fuel: acc(), parts: acc(), labour: acc(), outside: acc(), trip: acc(), misc: acc() };
    const have = function (k) { return Array.isArray(rows[k]); };

    /* Fuel & AdBlue — two stores, and either one not read makes the part unknown: a part with a store nobody has
     * read is never drawn as a figure in its own row (a ₹0 for the AdBlue alone would read as no fuel at all). */
    if (!have('fuel') || !have('def')) A.fuel.unread = true;
    ['fuel', 'def'].forEach(function (k) {
      if (!have(k)) return;
      rows[k].forEach(function (r) {
        if (!live(r) || !same(r.busId, busId)) return;
        const w = inWin(r.at);
        if (w === false) return;
        addRecord(A.fuel, w, isNum(r.cost) ? r.cost : null);
      });
    });

    /* Cards in the window — the denominator of three parts. A card's date is its
     * jobDate, falling back to enter/create time; a card with none cannot be
     * placed, so its parts, labour and outside work are left out and named rather
     * than guessed into the window. */
    let cards = [];
    if (!have('jobcards')) {
      A.parts.unread = A.labour.unread = A.outside.unread = true;
    } else {
      rows.jobcards.forEach(function (j) {
        if (!live(j) || !same(j.busId, busId)) return;
        let day = typeof j.jobDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(j.jobDate) ? j.jobDate.slice(0, 10) : null;
        if (!day) {
          const t = isNum(j.enterAt) ? j.enterAt : (isNum(j.createdAt) ? j.createdAt : null);
          day = t === null ? null : ymd(t);
        }
        if (day === null) { leave(A.parts, 'no-date'); leave(A.labour, 'no-date'); leave(A.outside, 'no-date'); return; }
        if (day >= loY && day <= hiY) cards.push(j);
      });
    }

    /* Parts — the ledger is the record, the card is the copy. reconcileJobParts
     * heals a card from the ledger; this does the same sum without writing, so a
     * card that lost a line to a stale save still counts the part that left the
     * store. A line's `cost` is the LINE TOTAL (v1 writes qty x unit into it),
     * not a unit price. A line with no price, or an issue the ledger saw with no
     * price that the card does not cover, is left out and counted by name
     * ("3 part issues with no price not counted"); the priced ones still count.
     * The ledger not read: the part is unknown, as the card alone may be short. */
    if (!A.parts.unread && !have('ledger')) A.parts.unread = true;
    if (!A.parts.unread) partsOf(cards, rows, A.parts);

    /* Labour — hours on the same cards x the garage rate. Hours with no rate set:
     * no labour rupee can be worked out, so the part is unknown and says on how
     * many cards ("Labour on 4 cards not counted: no rate set"); v1's silent 250
     * is not used. A card whose hours are not a number is left out and named. */
    if (!A.labour.unread) labourOf(cards, rows, A.labour);

    /* Outside work — card externalCost, plus rotables sent out or returned, which
     * carry a cost and no card. */
    if (!A.outside.unread && !have('components')) A.outside.unread = true;
    if (!A.outside.unread) {
      cardsOutsideOf(cards, A.outside);
      rows.components.forEach(function (c) {
        if (!live(c)) return;
        (c.history || []).forEach(function (h) {
          if (!h || (h.type !== 'send-out' && h.type !== 'return')) return;
          // The entry names its bus when it was written with one; v1's send-out and
          // return entries do not, and then the piece's own bus is the best record.
          if (!same(h.busId != null ? h.busId : c.busId, busId)) return;
          const w = inWin(h.at);
          if (w === false) return;
          addRecord(A.outside, w, optional(h.cost));
        });
      });
    }

    /* Trip cash — every expense on this bus's trips, every category, road-side
     * diesel included: that rupee is not in `fuel`, which is the pump log. */
    if (!have('trips')) A.trip.unread = true;
    else rows.trips.forEach(function (t) {
      if (!live(t) || !same(t.busId, busId)) return;
      const w = inWin(t.startedAt);
      if (w === false) return;
      if (w === null) { leave(A.trip, 'no-date'); return; }
      (t.expenses || []).forEach(function (e) { addRecord(A.trip, true, e && isNum(e.amount) ? e.amount : null); });
    });

    /* Misc — damage the business paid for that never became a card. */
    if (!have('incidents')) A.misc.unread = true;
    else rows.incidents.forEach(function (i) {
      if (!live(i) || !same(i.busId, busId)) return;
      const w = inWin(i.at);
      if (w === false) return;
      addRecord(A.misc, w, optional(i.cost));
    });

    // Assemble. Round each part, then sum the ROUNDED parts that could be read.
    const left = [];
    const parts = PARTS.map(function (p) {
      const a = A[p[0]];
      const value = a.unread || a.noRate ? null : Math.round(a.sum);
      // A part not read at all is that one fact; what it might have left out record by record is moot.
      const mine = a.unread ? [{ part: p[0], why: 'unread', store: null, n: 1 }]
        : Object.keys(a.left).map(function (k) {
          const i = k.indexOf('|');
          return { part: p[0], why: k.slice(0, i), store: k.slice(i + 1) || null, n: a.left[k] };
        });
      mine.forEach(function (x) { left.push(x); });
      return { id: p[0], label: COPY[p[1]].en, value: value, n: a.n, left: mine };
    });
    const unknown = parts.filter(function (p) { return p.value === null; }).map(function (p) { return p.id; });

    /* THE TOTAL IS WHAT COULD BE READ, AND SAYS SO (round 6, item 3). It is the sum of the parts that could be
     * read; `complete` is true only when every part was read and nothing was left out, and `left` names what was.
     * A screen draws "Not complete" and those words beside any total that is not complete: a smaller number is
     * never presented as complete. With nothing read at all there is no total. */
    let total = null;
    for (let i = 0; i < parts.length; i++) if (parts[i].value !== null) total = (total || 0) + parts[i].value;
    const complete = total !== null && left.length === 0;
    const out = { busId: busId, days: days, from: lo, to: hi, total: total, complete: complete, parts: parts,
                  unknown: unknown, left: left, why: complete ? null : (total === null ? 'unknown' : 'incomplete'),
                  notIn: NOT_IN.slice() };
    // The second path. If a future edit lets the parts and the total drift, the
    // total is withheld here, not drawn.
    if (total !== null && !reconciles(out)) { out.total = null; out.complete = false; out.why = 'mismatch'; }
    return out;
  }

  /* ONE CARD'S REPAIR COST (round 8, item 11): the old app's jobCost -- parts, labour, outside -- on forBus's own
   * rules (the helpers above): the card's parts healed from the ledger, its labour at the garage's rate (hours with no
   * rate set are not counted, and that is said), its outside cost. The shape of forBus's result over the three repair
   * parts: `total` is what could be read, and `complete` only when nothing was left out. `hours` is the card's own. */
  function forCard(card, rows) {
    rows = rows || {};
    const A = { parts: acc(), labour: acc(), outside: acc() };
    const cards = card && live(card) ? [card] : [];
    if (!Array.isArray(rows.ledger)) A.parts.unread = true;
    else partsOf(cards, rows, A.parts);
    labourOf(cards, rows, A.labour);
    cardsOutsideOf(cards, A.outside);
    const left = [];
    const parts = PARTS.filter(function (p) { return REPAIR.indexOf(p[0]) >= 0; }).map(function (p) {
      const a = A[p[0]];
      const value = a.unread || a.noRate ? null : Math.round(a.sum);
      const mine = a.unread ? [{ part: p[0], why: 'unread', store: null, n: 1 }]
        : Object.keys(a.left).map(function (k) {
          const i = k.indexOf('|');
          return { part: p[0], why: k.slice(0, i), store: k.slice(i + 1) || null, n: a.left[k] };
        });
      mine.forEach(function (x) { left.push(x); });
      return { id: p[0], label: COPY[p[1]].en, value: value, n: a.n, left: mine };
    });
    let total = null;
    for (let i = 0; i < parts.length; i++) if (parts[i].value !== null) total = (total || 0) + parts[i].value;
    const complete = total !== null && left.length === 0;
    const hours = card ? optional(card.labourHours) : 0;
    const out = { cardId: card ? card.id : null, hours: hours === null ? null : hours, total: total,
                  complete: complete, parts: parts, left: left,
                  why: complete ? null : (total === null ? 'unknown' : 'incomplete') };
    // forBus's second path, for the same reason: parts and total that drift apart withhold the total.
    if (total !== null && !reconciles(out)) { out.total = null; out.complete = false; out.why = 'mismatch'; }
    return out;
  }

  /* Do the parts that could be read add up to the total, to the rupee? A screen
   * re-asks this before drawing the hero: if it is false, the hero is
   * `figure(null)` and an errorState, not a number. A null total never
   * reconciles, nor does a part that is neither a number nor null. */
  function reconciles(result) {
    if (!result || !isNum(result.total) || !Array.isArray(result.parts)) return false;
    let sum = 0, any = false;
    for (let i = 0; i < result.parts.length; i++) {
      const v = result.parts[i] ? result.parts[i].value : undefined;
      if (v === null) continue;
      if (!isNum(v)) return false;
      sum += v; any = true;
    }
    return any && sum === result.total;
  }

  /* What a total left out, in words, one line each, merged by part and reason (a fleet's buses each saying
   * "Labour on 1 card not counted" is one line, "Labour on 4 cards"). The one place these words are made, for
   * Today, Money and Buses alike. `w` is the word table (root.w), or nothing for English. */
  function mergeLeft(lists) {
    const by = {}, order = [];
    (lists || []).forEach(function (list) {
      (list || []).forEach(function (x) {
        if (!x) return;
        const k = x.part + '|' + x.why + '|' + (x.store || '');
        if (!by[k]) { by[k] = { part: x.part, why: x.why, store: x.store || null, n: 0 }; order.push(k); }
        // A store not read is one fact for the whole device, however many buses say it.
        by[k].n = x.why === 'unread' ? 1 : by[k].n + (x.n || 0);
      });
    });
    return order.map(function (k) { return by[k]; });
  }
  function leftWords(left, w) {
    const say = function (id, n) {
      if (typeof w === 'function') { try { return w(id, n); } catch (e) { /* fall through to English */ } }
      const e = COPY[id] ? COPY[id].en : '';
      const s = typeof e === 'string' ? e : (n === 1 ? e.one : e.other);
      return n == null ? s : String(s).replace(/\{n\}/g, String(n));
    };
    const label = {};
    PARTS.forEach(function (p) { label[p[0]] = say(p[1]); });
    return mergeLeft([left]).map(function (x) {
      const id = x.why === 'no-rate' ? 'costLeftRate' : x.why === 'bad-hours' ? 'costLeftHours'
        : x.why === 'no-price' ? 'costLeftPrice' : x.why === 'no-date' ? 'costLeftDate'
        : x.why === 'no-amount' ? 'costLeftAmount' : 'costLeftUnread';
      return String(id === 'costLeftUnread' ? say(id) : say(id, x.n)).replace('{part}', label[x.part] || x.part);
    });
  }

  /* Cost per km — a division, and so the place 8db78e7 lived. Never a seventh
   * part and never a basis of its own: it is the total over a km the caller got
   * from Odo.kmOver. Both must be real; neither is defaulted.
   *   entries [{busId, total, km}]   total is Cost.forBus().total, km is
   *                                  Odo.kmOver().km — either may be null
   * -> {ranked: [{busId, total, km, perKm}] highest first,
   *     excluded: [{busId, reason}]}   reason 'no-km' | 'no-total'
   *
   * A bus whose figure cannot be computed is not ranked at all — not at zero
   * (the bottom) and not as the quotient of a missing divisor (the top). */
  function usable(e) {
    const hasTotal = isNum(e.total) && e.total >= 0;
    const hasKm = isNum(e.km) && e.km > 0;
    return { hasTotal: hasTotal, hasKm: hasKm, ok: hasTotal && hasKm };
  }
  function rankPerKm(entries) {
    const ranked = [], excluded = [];
    (entries || []).forEach(function (e) {
      const u = usable(e);
      if (u.ok) ranked.push({ busId: e.busId, total: e.total, km: e.km, perKm: e.total / e.km });
      else excluded.push({ busId: e.busId, reason: u.hasKm ? 'no-total' : 'no-km' });
    });
    ranked.sort(function (a, b) {
      return b.perKm - a.perKm || String(a.busId).localeCompare(String(b.busId));
    });
    return { ranked: ranked, excluded: excluded };
  }

  /* The fleet's cost per km: only the rupees AND the km of buses that have both.
   * Dividing every bus's rupees by only the km that exist would be the
   * 8db78e7 error in aggregate — an excluded bus's money inflating the figure. */
  function fleetPerKm(entries) {
    let total = 0, km = 0, buses = 0, excluded = 0;
    (entries || []).forEach(function (e) {
      if (usable(e).ok) { total += e.total; km += e.km; buses++; } else excluded++;
    });
    return { perKm: km > 0 ? total / km : null, total: total, km: km, buses: buses, excluded: excluded };
  }

  /* THE GARAGE'S SETTINGS, FOUND ONE WAY (round 6, item 3). The old app keeps them in `meta` under the key
   * 'garage' (app.js:1259, `S.cache.garage = await DB.get('meta', 'garage')`; saveGarage writes the labour rate there,
   * app.js:7074); a cache may also carry the record already resolved as `garage`. Today, Money and Buses each looked
   * for it their own way, and Today never found it: one card with labour hours then made Labour unknown on the
   * owner's "Repair cost" tile. Every screen that works out a cost asks here. No record, no rate: nothing is assumed. */
  function garageOf(cache) {
    if (!cache) return null;
    if (cache.garage && typeof cache.garage === 'object' && !cache.garage._deleted) return cache.garage;
    const meta = Array.isArray(cache.meta) ? cache.meta : [];
    for (let i = 0; i < meta.length; i++) if (meta[i] && meta[i].key === 'garage' && !meta[i]._deleted) return meta[i];
    return null;
  }

  /* SOME OF ONE RESULT'S PARTS, ADDED THE ONE WAY (round 6 returned, point 3). The owner's "Repair cost, 30 days" is the
   * old app's costLast30 -- job cards only, `jobCost(j).total`: parts, labour and outside work (viewOwnerHome,
   * app.js) -- and not the six-part running cost, which is ten times it on the garage's records, most of it diesel.
   * This is the same result's own rounded parts, added as `forBus` adds them; `complete` and `left` speak for these
   * parts only. No second sum anywhere: a screen that wants the repair cost asks for these three of the six. */
  const REPAIR = ['parts', 'labour', 'outside'];
  function subtotal(result, ids) {
    if (!result || !Array.isArray(result.parts)) return null;
    const want = Array.isArray(ids) ? ids : REPAIR;
    let total = null, readAll = true;
    const left = [];
    result.parts.forEach(function (p) {
      if (!p || want.indexOf(p.id) < 0) return;
      if (p.value === null) readAll = false; else total = (total || 0) + p.value;
      (p.left || []).forEach(function (x) { left.push(x); });
    });
    return { total: total, complete: total !== null && readAll && left.length === 0, left: left, parts: want.slice() };
  }

  const api = { forBus: forBus, forCard: forCard, reconciles: reconciles, rankPerKm: rankPerKm,
                fleetPerKm: fleetPerKm, garageOf: garageOf, mergeLeft: mergeLeft, leftWords: leftWords,
                subtotal: subtotal, REPAIR: REPAIR, COPY: COPY, NOT_IN: NOT_IN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Cost = api;
})(typeof window !== 'undefined' ? window : this);
