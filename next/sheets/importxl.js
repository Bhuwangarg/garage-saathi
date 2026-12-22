/* Saathi Next -- Import from Excel. Plain script, ES5; global NextImport. Styles: next/sheets/importxl.css (ix-).
 * Words: prefix ix. Test: test_next_s10.js (node, no browser; a stand-in XML parser, see the test's header).
 * Spec: saathi-next-owner-yes-ui.md 6.2 and 6.3, ux I1. Slice S10 of saathi-next-owner-yes.
 *
 * WHAT IS HERE: the sheet `importExcel` (owner), which loads the billing system's parts master, vendor master or bus
 * roster. It is one state machine, choose -> reading -> found -> adding -> done, plus a refusal that is the choose state
 * with one line under the file control.
 *
 * NOTHING IS WRITTEN UNTIL "ADD n". Found is a preview: what the file is, how many rows are new, how many are already
 * here. That one tap is what stands between the owner and 2,407 unwanted records (ux I1); it must not be removed to
 * save a tap.
 *
 * READING A FILE WITHOUT A LIBRARY. An .xlsx is a zip. The zip's central directory is read here (about 60 lines), the
 * few entries needed are inflated with DecompressionStream('deflate-raw') (Chrome 103+; Windows 7's Chrome 109 has it,
 * by the release notes and not by a run on that PC), and the XML goes through DOMParser. Where deflate-raw is missing,
 * CSV (Excel's "Save as CSV") reads the same rows. Excel 2003 XML is read too; binary .xls is refused, because there is
 * no honest way to read it here. v1 pulled fflate from a CDN; there is no network dependency now.
 *
 * MATCHING IS AGAINST EVERY ROW, DELETED ONES INCLUDED (DB._rawAll). A deleted part is a part the garage already knew;
 * writing the file's row over it would bring it back from the dead. Ids for rows with no id column are made from the
 * row's own words (part-n-<hash of name|part no>), so a second run of one file finds its own rows and adds nothing.
 *
 * EXISTING PARTS ARE NEVER TOUCHED: their quantity, cost and shelf are the store's. A roster fills a bus's company and
 * route only where they are blank, and reads its driver and conductor columns and ignores them (ux section 5: v1 made
 * four logins of one Sumit that way).
 *
 * WRITES ARE BATCHES OF 100 through one DB.bulkPut each, with a setTimeout between so the progress paints and input is
 * not starved; the cache is reloaded once at the end, never per row (ctx.write reloads per call and is not used).
 * 100 is a starting value, not a measured one: see the report's timing before lowering it. */
var NextImport = (function (root) {
  'use strict';

  W.register({
    ixTitle: { en: 'Import from Excel', hi: 'Excel से लाएँ' },
    ixCanRead: { en: 'It can read', hi: 'यह पढ़ सकता है' },
    ixParts: { en: 'Parts master', hi: 'पुर्ज़ों की सूची' },
    ixVendors: { en: 'Vendor master', hi: 'मिस्त्री/विक्रेता सूची' },
    ixRoster: { en: 'Bus roster', hi: 'बसों की सूची' },
    ixChoose: { en: 'Choose a file', hi: 'फ़ाइल चुनें' },
    ixReading: { en: 'Reading the file', hi: 'फ़ाइल पढ़ रहे हैं' },
    ixWhat: { en: 'What it is', hi: 'यह क्या है' },
    ixFile: { en: 'File', hi: 'फ़ाइल' },
    ixRows: { en: 'Rows read', hi: 'पढ़ी गई पंक्तियाँ' },
    ixNew: { en: 'New', hi: 'नए' },
    ixHere: { en: 'Already here', hi: 'पहले से हैं' },
    ixSkipped: { en: 'Skipped', hi: 'छोड़े गए' },
    ixRowNos: { en: 'Rows {0}', hi: 'पंक्ति {0}' },
    ixNewBuses: { en: 'New buses', hi: 'नई बसें' },
    ixFillCo: { en: 'Company to fill in', hi: 'कंपनी भरनी है' },
    ixFillRoute: { en: 'Route to fill in', hi: 'रूट भरना है' },
    ixFirst: { en: 'First {0} new', hi: 'पहले {0} नए' },
    ixPartNo: { en: 'Part no. {0}', hi: 'पुर्ज़ा नं. {0}' },
    ixAnother: { en: 'Choose another file', hi: 'दूसरी फ़ाइल चुनें' },
    ixAdd: { en: 'Add {0}', hi: '{0} जोड़ें' },
    ixNothing: { en: 'Nothing new to add', hi: 'जोड़ने को कुछ नया नहीं' },
    ixNotSynced: { en: 'This phone has not finished loading the garage records. Wait for it to finish, then choose Add again.', hi: 'इस फ़ोन पर गैराज के रिकॉर्ड अभी पूरे नहीं आए। पूरे आने दें, फिर जोड़ें दबाएँ।' },
    ixReplanned: { en: 'The records finished loading, so the counts above are new. Check them, then choose Add.', hi: 'रिकॉर्ड पूरे आ गए, इसलिए ऊपर की गिनती नई है। देखकर जोड़ें दबाएँ।' },
    ixNeedNet: { en: 'Needs a connection to add', hi: 'जोड़ने के लिए इंटरनेट चाहिए' },
    ixAdding: { en: 'Adding', hi: 'जोड़ रहे हैं' },
    ixProgress: { en: '{0} of {1}', hi: '{1} में से {0}' },
    ixAdded: { en: 'Added', hi: 'जोड़े गए' },
    ixRefusedN: { en: 'Refused', hi: 'नहीं माने गए' },
    ixStopped: { en: 'Stopped after {0} of {1}.', hi: '{1} में से {0} के बाद रोका।' },
    ixDone: { en: 'Done', hi: 'हो गया' },
    ixCloseQ: { en: 'Close without adding?', hi: 'बिना जोड़े बंद करें?' },
    ixCloseMsg: { en: 'The file is read but nothing is added.', hi: 'फ़ाइल पढ़ी गई पर कुछ जोड़ा नहीं गया।' },
    ixClose: { en: 'Close', hi: 'बंद करें' },
    ixKeep: { en: 'Keep it open', hi: 'खुला रखें' },
    ixStopQ: { en: 'Stop adding?', hi: 'जोड़ना रोकें?' },
    ixStopMsg: { en: '{0} are added. The rest are not. Choosing the file again adds only the rest.', hi: '{0} जुड़ गए। बाकी नहीं। फ़ाइल फिर चुनने पर सिर्फ़ बाकी जुड़ेंगे।' },
    ixStop: { en: 'Stop', hi: 'रोकें' },
    ixKeepAdding: { en: 'Keep adding', hi: 'जोड़ते रहें' },
    ixOldXls: { en: 'This is an old .xls file. Save it as .xlsx in Excel and choose it again.', hi: 'यह पुरानी .xls फ़ाइल है। Excel में .xlsx में सहेजकर फिर चुनें।' },
    ixNoInflate: { en: 'This browser cannot open .xlsx. In Excel, save it as CSV and choose that.', hi: 'यह ब्राउज़र .xlsx नहीं खोल सकता। Excel में CSV में सहेजकर वह चुनें।' },
    ixBad: { en: 'Could not read this file. Save it again in Excel and choose it again.', hi: 'यह फ़ाइल नहीं पढ़ी जा सकी। Excel में फिर सहेजकर चुनें।' },
    ixUnknown: { en: 'This does not look like a parts master, vendor master or bus roster.', hi: 'यह पुर्ज़ों, विक्रेताओं या बसों की सूची नहीं लगती।' },
    ixBig: { en: 'This file is too big. The most is 15 MB.', hi: 'फ़ाइल बहुत बड़ी है। ज़्यादा से ज़्यादा 15 MB।' },
    ixTooMany: { en: 'This file has {0} rows. The most at once is 5,000. Split it and choose each part.', hi: 'इस फ़ाइल में {0} पंक्तियाँ हैं। एक बार में ज़्यादा से ज़्यादा 5,000। बाँटकर हर हिस्सा चुनें।' },
    ixEmpty: { en: 'This file has no rows under the headings.', hi: 'शीर्षकों के नीचे कोई पंक्ति नहीं है।' }
  });

  var MAX_BYTES = 15 * 1024 * 1024;
  var MAX_ROWS = 5000;
  var MAX_UNZIPPED = 100 * 1024 * 1024;     // an entry that inflates past this is a zip bomb or a wrong file
  var MAX_TOTAL = 30 * 1024 * 1024;         // and all the entries together: five 20 MB entries are a bomb with no one big entry
  var MAX_SHEET_ROW = 200000;               // a row number past this is a corrupt sheet, not a long one
  var BATCH = 100;
  var FIRST_N = 5;

  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function esc(s) { return root.Kit.esc(s); }
  function trim(s) { return String(s == null ? '' : s).replace(/^\s+|\s+$/g, ''); }

  /* A refusal: ixCode names the row of the refusal table (ui 6.2) and the sheet turns it into the sentence. */
  function fail(code, n) { var e = new Error('import: ' + code); e.ixCode = code; e.n = n; return e; }

  /* ===== Reading a file ===================================================================================== */

  function canInflate() {
    try { new root.DecompressionStream('deflate-raw'); return true; } catch (e) { return false; }
  }

  function u16(dv, p) { return dv.getUint16(p, true); }
  function u32(dv, p) { return dv.getUint32(p, true); }
  function utf8(u8) { return new root.TextDecoder('utf-8').decode(u8); }

  /* The zip's central directory: { name: { method, csize, usize, flags, off } }. Sizes come from here and never from
     the local header, whose sizes are zero when bit 3 (a data descriptor) is set. */
  function zipDir(u8) {
    var n = u8.length, dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), i, eocd = -1;
    for (i = n - 22; i >= Math.max(0, n - 22 - 65535); i--) { if (u32(dv, i) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw fail('bad');
    var count = u16(dv, eocd + 10), cdOff = u32(dv, eocd + 16);
    if (count === 0xFFFF || cdOff === 0xFFFFFFFF || u32(dv, eocd + 12) === 0xFFFFFFFF) throw fail('bad');   // ZIP64
    var out = {}, p = cdOff, k;
    for (k = 0; k < count; k++) {
      if (p + 46 > n || u32(dv, p) !== 0x02014b50) throw fail('bad');
      var nl = u16(dv, p + 28), xl = u16(dv, p + 30), cl = u16(dv, p + 32);
      if (p + 46 + nl > n) throw fail('bad');
      out[utf8(u8.subarray(p + 46, p + 46 + nl))] = { flags: u16(dv, p + 8), method: u16(dv, p + 10), csize: u32(dv, p + 20), usize: u32(dv, p + 24), off: u32(dv, p + 42) };
      p += 46 + nl + xl + cl;
    }
    return out;
  }

  function concat(chunks, total) {
    var out = new Uint8Array(total), at = 0;
    chunks.forEach(function (c) { out.set(c, at); at += c.length; });
    return out;
  }

  /* One raw-DEFLATE entry. It is read through a reader so that a wrong size in the directory cannot make this inflate
     more than the cap: the stream is cancelled the moment it passes it. */
  function inflateRaw(slice, limit) {
    if (!canInflate()) return Promise.reject(fail('noinflate'));
    var reader = new root.Blob([slice]).stream().pipeThrough(new root.DecompressionStream('deflate-raw')).getReader();
    var chunks = [], total = 0;
    function pump() {
      return reader.read().then(function (r) {
        if (r.done) return concat(chunks, total);
        total += r.value.length;
        if (total > limit) { try { reader.cancel(); } catch (e) { /* already ending */ } throw fail('bad'); }
        chunks.push(r.value);
        return pump();
      }, function (e) { throw e && e.ixCode ? e : fail('bad'); });      // the stream's own error is a corrupt file, not a crash
    }
    return pump();
  }

  /* The bytes of one entry, or null when the archive does not have it. A local header's own name and extra lengths place
     the data (they can differ from the central ones). Encrypted entries are refused. */
  function entryBytes(u8, dir, name, budget) {
    var e = dir[name], n = u8.length;
    if (!e) return Promise.resolve(null);
    if ((e.flags & 1) || e.csize === 0xFFFFFFFF || e.usize === 0xFFFFFFFF || e.usize > MAX_UNZIPPED) return Promise.reject(fail('bad'));
    if (e.usize > budget.left) return Promise.reject(fail('bad'));
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (e.off + 30 > n || u32(dv, e.off) !== 0x04034b50) return Promise.reject(fail('bad'));
    var start = e.off + 30 + u16(dv, e.off + 26) + u16(dv, e.off + 28);
    if (start + e.csize > n) return Promise.reject(fail('bad'));
    var slice = u8.subarray(start, start + e.csize);
    /* what comes out is charged to the one budget as it is read, whatever the directory claimed, so the sum of the
       entries is capped and not only each one */
    function charge(b) { budget.left -= b.length; if (budget.left < 0) throw fail('bad'); return b; }
    if (e.method === 0) return Promise.resolve(slice).then(charge);
    if (e.method === 8) return inflateRaw(slice, Math.min(MAX_UNZIPPED, budget.left)).then(charge);
    return Promise.reject(fail('bad'));
  }

  function entryText(u8, dir, name, budget) {
    return entryBytes(u8, dir, name, budget).then(function (b) { return b ? utf8(b) : null; });
  }

  function parseXml(text) {
    var doc;
    try { doc = new root.DOMParser().parseFromString(text, 'application/xml'); } catch (e) { throw fail('bad'); }
    if (!doc || doc.getElementsByTagName('parsererror').length) throw fail('bad');
    return doc;
  }

  /* "C5" -> 2. The letters give the column, so a cell Excel left out (a blank) keeps the ones after it in place. */
  function colIndex(ref) {
    var m = /^([A-Za-z]+)/.exec(String(ref || '')), c = 0, i;
    if (!m) return -1;
    for (i = 0; i < m[1].length; i++) c = c * 26 + (m[1].toUpperCase().charCodeAt(i) - 64);
    return c - 1;
  }

  /* ui 6.3: a number cell is text as Excel would show it. 1.1000000000000001 is 1.1 (more than 10 decimals is rounded to
     10 significant digits). */
  function numText(v) {
    var s = trim(v);
    if (s === '') return '';
    var n = Number(s);
    if (!isFinite(n)) return s;
    var t = String(n), dot = t.indexOf('.');
    if (t.indexOf('e') < 0 && dot >= 0 && t.length - dot - 1 > 10) t = String(Number(n.toPrecision(10)));
    return t;
  }

  function textOf(node) { return node ? (node.textContent || '') : ''; }

  function sharedStrings(doc) {
    var out = [], sis = doc.getElementsByTagName('si'), i, j;
    for (i = 0; i < sis.length; i++) {
      var ts = sis[i].getElementsByTagName('t'), s = '';
      for (j = 0; j < ts.length; j++) {
        var par = ts[j].parentNode;
        if (par && par.nodeName === 'rPh') continue;       // the phonetic guide, not the text
        s += textOf(ts[j]);
      }
      out.push(s);
    }
    return out;
  }

  /* -> rows (arrays of text), each at its own sheet row number: rows[0] is sheet row 1, so an index is a row a person
     can find in Excel */
  function sheetRows(doc, shared) {
    var rowEls = doc.getElementsByTagName('row'), rows = [], i, j, prev = 0;
    for (i = 0; i < rowEls.length; i++) {
      var re = rowEls[i], r = Number(re.getAttribute('r')) || prev + 1;
      if (r > MAX_SHEET_ROW) throw fail('bad');
      prev = r;
      var cells = re.getElementsByTagName('c'), arr = [], col = -1;
      for (j = 0; j < cells.length; j++) {
        var c = cells[j], ref = c.getAttribute('r'), t = c.getAttribute('t'), v;
        col = ref ? colIndex(ref) : col + 1;
        if (col < 0 || col > 16383) continue;
        if (t === 's') { v = shared[Number(textOf(c.getElementsByTagName('v')[0]))]; v = v === undefined ? '' : v; }
        else if (t === 'inlineStr') { var is = c.getElementsByTagName('is')[0], ts = is ? is.getElementsByTagName('t') : [], k2; v = ''; for (k2 = 0; k2 < ts.length; k2++) v += textOf(ts[k2]); }
        else if (t === 'str' || t === 'b' || t === 'd') v = textOf(c.getElementsByTagName('v')[0]);
        else if (t === 'e') v = '';
        else v = numText(textOf(c.getElementsByTagName('v')[0]));
        arr[col] = v;
      }
      for (j = 0; j < arr.length; j++) if (arr[j] === undefined) arr[j] = '';
      rows[r - 1] = arr;
    }
    for (i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }

  function targetPath(t) {
    t = String(t || '');
    if (t.charAt(0) === '/') return t.slice(1);
    var parts = ('xl/' + t).split('/'), out = [];
    parts.forEach(function (p) { if (p === '..') out.pop(); else if (p !== '.') out.push(p); });
    return out.join('/');
  }

  function xlsxRows(u8) {
    var dir = zipDir(u8), budget = { left: MAX_TOTAL };
    return entryText(u8, dir, 'xl/workbook.xml', budget).then(function (wb) {
      if (wb === null) throw fail('bad');
      var sh = parseXml(wb).getElementsByTagName('sheet')[0];
      if (!sh) throw fail('bad');
      var rid = sh.getAttribute('r:id');
      return entryText(u8, dir, 'xl/_rels/workbook.xml.rels', budget).then(function (rels) {
        var target = 'xl/worksheets/sheet1.xml';
        if (rels !== null && rid) {
          var rs = parseXml(rels).getElementsByTagName('Relationship'), i;
          for (i = 0; i < rs.length; i++) if (rs[i].getAttribute('Id') === rid) { target = targetPath(rs[i].getAttribute('Target')); break; }
        }
        return entryText(u8, dir, 'xl/sharedStrings.xml', budget).then(function (ss) {
          var shared = ss === null ? [] : sharedStrings(parseXml(ss));
          return entryText(u8, dir, target, budget).then(function (sx) {
            if (sx === null) throw fail('bad');
            return sheetRows(parseXml(sx), shared);
          });
        });
      });
    });
  }

  /* Excel 2003 XML: the first Worksheet's Table; ss:Index on a Row or a Cell jumps to that (1-based) place */
  function excelXmlRows(text) {
    var doc = parseXml(text), table = doc.getElementsByTagName('Table')[0];
    if (!table) throw fail('bad');
    var rowEls = table.getElementsByTagName('Row'), rows = [], i, j, r = 0;
    for (i = 0; i < rowEls.length; i++) {
      var ri = Number(rowEls[i].getAttribute('ss:Index'));
      r = ri > 0 ? ri : r + 1;
      if (r > MAX_SHEET_ROW) throw fail('bad');
      var cells = rowEls[i].getElementsByTagName('Cell'), arr = [], col = -1;
      for (j = 0; j < cells.length; j++) {
        var ci = Number(cells[j].getAttribute('ss:Index'));
        col = ci > 0 ? ci - 1 : col + 1;
        arr[col] = textOf(cells[j].getElementsByTagName('Data')[0]);
      }
      for (j = 0; j < arr.length; j++) if (arr[j] === undefined) arr[j] = '';
      rows[r - 1] = arr;
    }
    for (i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }

  /* RFC 4180: quoted fields, doubled quotes, newlines inside quotes. The separator is a comma, or a semicolon when the
     first line has more of them (some Excel locales save that way). */
  function csvRows(text) {
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    var nl = text.indexOf('\n'), first = nl < 0 ? text : text.slice(0, nl);
    var sep = first.split(';').length > first.split(',').length ? ';' : ',';
    var rows = [], row = [], f = '', q = false, i = 0, n = text.length, c;
    while (i < n) {
      c = text.charAt(i);
      if (q) {
        if (c === '"') { if (text.charAt(i + 1) === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += c; i++; continue;
      }
      if (c === '"' && f === '') { q = true; i++; continue; }
      if (c === sep) { row.push(f); f = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        if (c === '\r' && text.charAt(i + 1) === '\n') i++;
        row.push(f); f = ''; rows.push(row); row = []; i++; continue;
      }
      f += c; i++;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  /* An ArrayBuffer -> Promise of rows. What the first bytes say decides, never the file's name. */
  function readRows(buf) {
    return Promise.resolve().then(function () {
      var u8 = new Uint8Array(buf), n = u8.length;
      if (n >= 4 && u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 0x03 && u8[3] === 0x04) return xlsxRows(u8);
      if (n >= 4 && u8[0] === 0xD0 && u8[1] === 0xCF && u8[2] === 0x11 && u8[3] === 0xE0) throw fail('xls');
      var text = utf8(u8);
      if (/^\s*(﻿)?<\?xml/.test(text) && text.indexOf('urn:schemas-microsoft-com:office:spreadsheet') >= 0) return excelXmlRows(text);
      return csvRows(text);
    });
  }

  /* ===== Kind and mapping (v1 app.js 6900-6960, ported) ===================================================== */

  function normText(s) { return trim(s).toLowerCase().replace(/\s+/g, ' '); }

  /* the registration as the register compares it (busadmin normReg): digit runs padded, for comparing only */
  function normReg(s) {
    var n = String(s == null ? '' : s).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    var m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(n);
    function pad(x, k) { x = String(x); while (x.length < k) x = '0' + x; return x; }
    return m ? m[1] + pad(m[2], 2) + m[3] + pad(m[4], 4) : n;
  }

  /* two 32-bit hashes side by side (FNV-1a and a shifted multiply), so a 5,000-row file does not collide by chance */
  function hash(s) {
    var a = 0x811c9dc5, b = 5381, i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charCodeAt(i);
      a ^= c; a = Math.imul(a, 0x01000193);
      b = (Math.imul(b, 33) + c) | 0;
    }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36);
  }

  /* -> { kind: 'parts' | 'vendors' | 'roster', headers: [lowercased], data: [{ n: sheet row number, c: cells }] } */
  function detect(rows) {
    var hi = -1, i, lim = Math.min(rows.length, 10);
    for (i = 0; i < lim; i++) {
      var low = (rows[i] || []).map(function (c) { return String(c || '').toLowerCase(); });
      if (low.some(function (c) { return /vendor name|parts name|bus\s?no/.test(c); })) { hi = i; break; }
    }
    if (hi < 0) throw fail('unknown');
    var headers = rows[hi].map(function (h) { return trim(h).toLowerCase(); });
    var kind = headers.some(function (h) { return /bus\s?no/.test(h); }) ? 'roster'
      : headers.some(function (h) { return h.indexOf('vendor name') >= 0; }) ? 'vendors' : 'parts';
    var data = [];
    for (i = hi + 1; i < rows.length; i++) {
      var r = rows[i] || [];
      if (r.some(function (c) { return c && trim(c); })) data.push({ n: i + 1, c: r });
    }
    if (!data.length) throw fail('empty');
    if (data.length > MAX_ROWS) throw fail('many', data.length);
    return { kind: kind, headers: headers, data: data };
  }

  function colOf(headers, re) { var i; for (i = 0; i < headers.length; i++) if (re.test(headers[i])) return i; return -1; }
  function cell(r, i) { return i >= 0 && r[i] != null ? trim(r[i]) : ''; }
  /* v1 clean(): a cell that is only dashes or dots is no value */
  function clean(s) { s = trim(s); return /^[-–—\s.]*$/.test(s) ? '' : s; }

  /* The ids of every row there is (deleted included) and the keys the rows can be told apart by. */
  function indexOf(raw, keyFn) {
    var ids = {}, keys = {}, i;
    for (i = 0; i < (raw || []).length; i++) {
      var r = raw[i];
      if (!r) continue;
      if (r.id != null) ids[String(r.id)] = true;
      var k = keyFn(r);
      if (k !== null) keys[k] = r;
    }
    return { ids: ids, keys: keys };
  }

  var partKey = function (name, no) { return normText(name) + '|' + normText(no); };

  /* The whole plan, no writes: what is new, what is here, what was skipped, and for a roster what would be filled.
     `exist` = { parts, vendors, buses }: the raw rows of the one store the kind concerns, tombstones included. */
  function plan(found, exist, now) {
    var kind = found.kind, h = found.headers, data = found.data;
    var out = { kind: kind, read: data.length, fresh: [], here: 0, skipped: [], fills: [], fillCo: 0, fillRoute: 0 };
    var seenId = {}, seenKey = {};
    now = now || Date.now();
    function skip(n) { out.skipped.push(n); }
    var i, r, ix;

    if (kind === 'parts') {
      ix = indexOf(exist.parts, function (p) { return p.name ? partKey(p.name, p.partNo) : null; });
      var cName = colOf(h, /^parts name$/), cId = colOf(h, /^id$/), cAlert = colOf(h, /^alert days$/), cSer = colOf(h, /^serial no$/), cRe = colOf(h, /^re-useable$/);
      for (i = 0; i < data.length; i++) {
        r = data[i].c;
        var name = cell(r, cName), partNo = '';
        if (!name) { skip(data[i].n); continue; }
        var idm = /^ID\s+(\S+)\s+(.+)$/i.exec(name);                  // the billing system writes "ID <oem-no> <description>"
        if (idm) { partNo = idm[1]; name = trim(idm[2]); }
        var ext = cell(r, cId), key = partKey(name, partNo);
        var id = ext ? 'part-' + ext : 'part-n-' + hash(key);
        if (ix.ids[id] || ix.keys[key] || seenId[id] || seenKey[key]) { out.here++; continue; }
        seenId[id] = seenKey[key] = true;
        out.fresh.push({ id: id, extId: ext, name: name, partNo: partNo, category: '', unit: 'pc', qty: 0, reorderLevel: 0, unitCost: 0,
          alertDays: Number(cell(r, cAlert)) || 0, serialTracked: /^y/i.test(cell(r, cSer)), reusable: /^y/i.test(cell(r, cRe)), createdAt: now });
      }
    } else if (kind === 'vendors') {
      ix = indexOf(exist.vendors, function (v) { return v.name ? normText(v.name) : null; });
      var vName = colOf(h, /^vendor name$/), vId = colOf(h, /^id$/), vRep = colOf(h, /^is repairvendor$/), vPer = colOf(h, /^contact person$/),
        vAddr = colOf(h, /^address$/), vCity = colOf(h, /^city name$/), vTel = colOf(h, /^contact number$/), vMail = colOf(h, /^email id$/), vGst = colOf(h, /^gst no$/);
      for (i = 0; i < data.length; i++) {
        r = data[i].c;
        var vn = cell(r, vName);
        if (!vn) { skip(data[i].n); continue; }
        var vext = cell(r, vId), vk = normText(vn), vid = vext ? 'vend-' + vext : 'vend-n-' + hash(vk);
        if (ix.ids[vid] || ix.keys[vk] || seenId[vid] || seenKey[vk]) { out.here++; continue; }
        seenId[vid] = seenKey[vk] = true;
        var repair = /^y/i.test(cell(r, vRep)), city = cell(r, vCity);
        out.fresh.push({ id: vid, extId: vext, name: vn, category: repair ? 'Repair' : 'Parts', isRepairVendor: repair,
          phone: cell(r, vTel), email: cell(r, vMail), gstin: cell(r, vGst), city: city,
          notes: [cell(r, vPer) ? 'Contact: ' + cell(r, vPer) : '', cell(r, vAddr), city].filter(function (x) { return !!x; }).join(' · '), createdAt: now });
      }
    } else {
      /* a roster: buses by normReg against every row. The driver and conductor columns are not read at all. */
      var byReg = {}, rawB = exist.buses || [];
      for (i = 0; i < rawB.length; i++) {
        var b = rawB[i];
        if (!b || b.regNo == null) continue;
        var nr0 = normReg(b.regNo);
        if (nr0 === '') continue;
        if (!byReg[nr0] || (byReg[nr0]._deleted && !b._deleted)) byReg[nr0] = b;     // a live row outranks a tombstone
      }
      var ids = indexOf(rawB, function () { return null; }).ids;
      var cBus = colOf(h, /bus\s?no/); if (cBus < 0) cBus = colOf(h, /bus/);
      var cCo = colOf(h, /company|operator/), cRt = colOf(h, /route/);
      for (i = 0; i < data.length; i++) {
        r = data[i].c;
        var reg = clean(cell(r, cBus)).replace(/\s+/g, ' ');
        if (!reg) { skip(data[i].n); continue; }
        var nr = normReg(reg);
        if (seenKey[nr]) { out.here++; continue; }
        seenKey[nr] = true;
        var co = clean(cell(r, cCo)), rt = clean(cell(r, cRt)), cur = byReg[nr];
        if (cur) {
          out.here++;
          if (cur._deleted) continue;                                   // a deleted bus is known, and is left as it is
          var fill = { id: String(cur.id) }, any = false;
          if (co && !trim(cur.company)) { fill.company = co; out.fillCo++; any = true; }
          if (rt && !trim(cur.routeLabel)) { fill.routeLabel = rt; out.fillRoute++; any = true; }
          if (any) out.fills.push(fill);
          continue;
        }
        var bid = 'bus-' + nr;
        if (ids[bid]) { out.here++; continue; }
        out.fresh.push({ id: bid, regNo: reg.toUpperCase(), company: co, model: '', chassis: '', engine: '', serviceIntervalKm: 10000,
          docs: [], photos: [], routeLabel: rt, createdAt: now });
      }
    }
    return out;
  }

  /* what "Add n" adds: new rows, and for a roster the buses that get a blank filled */
  /* the key a row is told apart by, the one plan() matches on; null where a row has none */
  function keyOfRow(kind, r) {
    if (kind === 'parts') return r.name ? partKey(r.name, r.partNo) : null;
    if (kind === 'vendors') return r.name ? normText(r.name) : null;
    var nr = r.regNo == null ? '' : normReg(r.regNo);
    return nr === '' ? null : nr;
  }

  function addCount(p) { return p.fresh.length + p.fills.length; }
  function storeOf(kind) { return kind === 'parts' ? 'parts' : kind === 'vendors' ? 'vendors' : 'buses'; }

  /* ===== Writing: batches, a yield between, one reload by the caller ======================================== */

  /* hooks: { onBatch(done, n), stop() -> bool }. Resolves { n, done, added, refused, stopped }. `done` counts rows
     handled (written or refused). A batch that the database rejects is counted refused and the next one is tried. */
  function runWrites(p, D, hooks) {
    hooks = hooks || {};
    var store = storeOf(p.kind), n = addCount(p), res = { n: n, done: 0, added: 0, refused: 0, already: 0, stopped: false };
    var jobs = [], i;
    for (i = 0; i < p.fresh.length; i += BATCH) jobs.push({ fresh: p.fresh.slice(i, i + BATCH) });
    for (i = 0; i < p.fills.length; i += BATCH) jobs.push({ fills: p.fills.slice(i, i + BATCH) });
    var at = 0;
    return new Promise(function (resolve) {
      function step() {
        if (at >= jobs.length) { resolve(res); return; }
        if (hooks.stop && hooks.stop()) { res.stopped = true; resolve(res); return; }
        var job = jobs[at++];
        prepare(job).then(function (prep) {
          var rows = prep.rows, size = job.fresh ? job.fresh.length : job.fills.length;
          res.refused += prep.refused;
          if (!rows.length) return size;
          return Promise.resolve(D.bulkPut(store, rows)).then(function () { res.added += rows.length; return size; },
            function () { res.refused += rows.length; return size; });
        }).then(function (size) {
          res.done += size;
          if (hooks.onBatch) hooks.onBatch(res.done, n);
          setTimeout(step, 0);
        }, function () {
          var size = job.fresh ? job.fresh.length : job.fills.length;
          res.refused += size; res.done += size;
          if (hooks.onBatch) hooks.onBatch(res.done, n);
          setTimeout(step, 0);
        });
      }
      /* CREATE-ONLY. The preview was planned from this device's copy, which may be a copy that has not finished its
         first pull; a full record written over a record the server has (qty 0, no shelf) wins last-write-wins and
         wipes it fleet-wide. So just before each batch every row there is (tombstones too) is read again, and a row
         whose id or key is there now is not written: it is counted as already there. */
      function createOnly(rows) {
        return Promise.resolve(D._rawAll(store)).then(function (raw) {
          var ix = indexOf(raw, function (r) { return keyOfRow(p.kind, r); }), keep = [];
          rows.forEach(function (r) {
            var k = keyOfRow(p.kind, r);
            if (ix.ids[String(r.id)] || (k !== null && has(ix.keys, k))) res.already++; else keep.push(r);
          });
          return keep;
        });
      }
      /* a fill re-reads the bus and sets a field only while it is still blank; a bus that has been filled, or deleted,
         since the preview is refused, which is the honest word for "not written" */
      function prepare(job) {
        if (job.fresh) return createOnly(job.fresh).then(function (keep) { return { rows: keep, refused: 0 }; });
        return Promise.all(job.fills.map(function (f) {
          return Promise.resolve(D.get('buses', f.id)).then(function (b) {
            if (!b) return null;
            var changed = false;
            if (f.company && !trim(b.company)) { b.company = f.company; changed = true; }
            if (f.routeLabel && !trim(b.routeLabel)) { b.routeLabel = f.routeLabel; changed = true; }
            return changed ? b : null;
          }, function () { return null; });
        })).then(function (bs) {
          var rows = bs.filter(function (b) { return !!b; });
          return { rows: rows, refused: bs.length - rows.length };
        });
      }
      step();
    });
  }

  /* A File -> Promise of { f: detect()'s answer }. The size is checked before a byte is read (15 MB). */
  function loadFile(file) {
    if (!file || file.size > MAX_BYTES) return Promise.reject(fail('big'));
    return Promise.resolve(file.arrayBuffer()).then(readRows).then(detect);
  }

  /* The writes, then the ONE reload of the store (ctx.load, never ctx.write: that reloads after every call) and the one
     redraw. It reloads whatever happened, because batches already written are in the database even when the rest were
     not. */
  function commit(p, D, ctx, hooks) {
    return runWrites(p, D, hooks).then(function (res) {
      return Promise.resolve(ctx.load([storeOf(p.kind)])).then(null, function () { /* the next sync reloads it */ }).then(function () {
        ctx.redraw();
        return res;
      });
    });
  }

  /* ===== The sheet ========================================================================================== */

  var ACCEPT = '.xlsx,.xls,.xml,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv';

  /* has this device finished its first pull? Session's replica() is v2/boot.js's: tableMax 0 (no pull ever came back)
     and a store it could not read both read as not complete. No answer at all is not complete either. */
  function synced() {
    try { var b = root.Boot; return !!(b && b.replica && b.replica().complete); } catch (e) { return false; }
  }

  function offline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function kindWord(k) { return W.t(k === 'parts' ? 'ixParts' : k === 'vendors' ? 'ixVendors' : 'ixRoster'); }
  function fmtN(n) { return root.fmt && root.fmt.groupIndian ? root.fmt.groupIndian(Number(n)) : String(n); }

  function errText(e) {
    var c = e && e.ixCode;
    if (c === 'xls') return W.t('ixOldXls');
    if (c === 'noinflate') return W.t('ixNoInflate');
    if (c === 'unknown') return W.t('ixUnknown');
    if (c === 'big') return W.t('ixBig');
    if (c === 'many') return W.t('ixTooMany', [fmtN(e.n)]);
    if (c === 'empty') return W.t('ixEmpty');
    return W.t('ixBad');
  }

  function infoRow(title, right, tone) { return root.Kit.row({ title: title, right: right === undefined ? undefined : { text: String(right), tone: tone } }); }

  function pickHtml(label, disabled) {
    return '<label class="k-btn k-btn-secondary ix-pick" data-control="import-open"' + (disabled ? ' aria-disabled="true"' : '') + '><span>' + esc(label) + '</span>' +
      (disabled ? '' : '<input type="file" class="k-vh" accept="' + esc(ACCEPT) + '">') + '</label>';
  }

  function canReadGroup() {
    var K = root.Kit;
    return K.group({ head: W.t('ixCanRead'), rows: [
      K.row({ icon: { name: 'box', tone: 'grey' }, title: W.t('ixParts') }),
      K.row({ icon: { name: 'truck', tone: 'grey' }, title: W.t('ixVendors') }),
      K.row({ icon: { name: 'bus', tone: 'grey' }, title: W.t('ixRoster') })
    ] });
  }

  function chooseBody(errMsg) {
    return canReadGroup() + pickHtml(W.t('ixChoose'), false) + (errMsg ? '<p class="sh-err" role="alert">' + esc(errMsg) + '</p>' : '');
  }

  function foundBody(f, p) {
    var K = root.Kit, rows = [];
    rows.push(infoRow(W.t('ixWhat'), kindWord(p.kind)));
    rows.push(K.row({ title: W.t('ixFile'), sub: { html: '<span class="sh-wrap">' + esc(f.name) + '</span>' } }));
    rows.push(infoRow(W.t('ixRows'), fmtN(p.read)));
    rows.push(infoRow(W.t('ixNew'), fmtN(p.fresh.length), p.fresh.length > 0 ? 'green' : undefined));
    rows.push(infoRow(W.t('ixHere'), fmtN(p.here)));
    if (p.skipped.length) rows.push(K.row({ title: W.t('ixSkipped'), sub: { html: '<span class="sh-wrap">' + esc(W.t('ixRowNos', [p.skipped.slice(0, 3).join(', ')])) + '</span>' }, right: { text: fmtN(p.skipped.length) } }));
    var out = K.group({ rows: rows });
    if (p.kind === 'roster') {
      out += K.group({ rows: [infoRow(W.t('ixNewBuses'), fmtN(p.fresh.length)), infoRow(W.t('ixFillCo'), fmtN(p.fillCo)), infoRow(W.t('ixFillRoute'), fmtN(p.fillRoute))] });
    }
    if (p.fresh.length) {
      var first = p.fresh.slice(0, FIRST_N).map(function (x) {
        var sub = p.kind === 'parts' ? (x.partNo ? W.t('ixPartNo', [x.partNo]) : '') : p.kind === 'vendors' ? x.city : x.company;
        return K.row({ title: p.kind === 'roster' ? x.regNo : x.name, sub: sub ? { html: '<span class="sh-wrap">' + esc(sub) + '</span>' } : undefined });
      });
      out += K.group({ head: W.t('ixFirst', [Math.min(FIRST_N, p.fresh.length)]), rows: first });
    }
    out += K.group({ rows: [K.row({ act: 'ixAgain', title: { html: '<span class="k-link">' + esc(W.t('ixAnother')) + '</span>' } })] });
    out += '<p class="sh-err" id="ix-err" role="alert" hidden></p>';
    return out;
  }

  function addingBody(done, n) {
    var K = root.Kit;
    return K.group({ rows: [K.row({ title: { html: '<span id="ix-prog" aria-live="polite">' + esc(W.t('ixProgress', [fmtN(done), fmtN(n)])) + '</span>' } })] }) +
      '<div class="ix-bar"><i id="ix-bar" style="transform: scaleX(' + (n ? (done / n).toFixed(3) : 0) + ')"></i></div>';
  }

  function doneBody(p, res) {
    var K = root.Kit;
    var out = K.group({ rows: [
      infoRow(W.t('ixAdded'), fmtN(res.added)),
      infoRow(W.t('ixHere'), fmtN(p.here + (res.already || 0))),
      infoRow(W.t('ixRefusedN'), fmtN(res.refused), res.refused > 0 ? 'red' : undefined)
    ] });
    if (res.stopped) out += '<p class="sh-fact">' + esc(W.t('ixStopped', [fmtN(res.done), fmtN(res.n)])) + '</p>';
    return out;
  }

  function setFooter(h, html) {
    var a = h.el.querySelector('.k-sheet-act');
    if (!a) return;
    a.innerHTML = html;
    a.style.display = html ? '' : 'none';
  }

  function lockedSpec() {
    return { name: 'importExcel', title: W.t('ixTitle'), detent: 'large', body: root.Kit.empty({ icon: 'lock', title: W.t('shNoOpen'), sub: W.t('shAsk') }) };
  }

  function spec(args, ctx) {
    if (!(ctx.can('viewAdoption') && ctx.can('addPurchase'))) return lockedSpec();
    var cc = { title: W.t('ixCloseQ'), body: W.t('ixCloseMsg'), ok: W.t('ixClose'), cancel: W.t('ixKeep') };
    var live = { closed: false, adding: false, stop: false, off: null };
    return {
      name: 'importExcel', title: W.t('ixTitle'), detent: 'large',
      body: offline() ? root.Kit.group({ rows: [root.Kit.row({ icon: { name: 'cloud-off', tone: 'grey' }, title: W.t('shOffline') })] }) : chooseBody(''),
      actions: [''],
      /* the kit asks before closing only once something bubbled an `input` event (markDirty below), and reads these
         words at that moment, so changing them in place is how "Stop adding?" replaces "Close without adding?" */
      confirmClose: cc,
      onClose: function () {
        live.closed = true;
        if (live.adding) live.stop = true;
        if (live.off && root.removeEventListener) { root.removeEventListener('online', live.off); root.removeEventListener('offline', live.off); }
      },
      onOpen: function (h) { wire(h, ctx, cc, live); }
    };
  }

  function wire(h, ctx, cc, live) {
    var K = root.Kit, el = h.el, D = root.DB;
    var state = 'choose', found = null, plan0 = null, errMsg = '', result = null, parsed = null, syncedAtPlan = false, store0 = '';

    function q(sel) { return el.querySelector(sel); }

    /* the kit marks a sheet "dirty" (so closing asks first) when an `input` event bubbles inside it; the file control's
       own event is stopped on the control, and this is the one that says "a file is read and nothing is added" */
    function markDirty() {
      var d = el.ownerDocument, ev = d && d.createEvent ? d.createEvent('Event') : null;
      if (ev) { ev.initEvent('input', true, false); el.dispatchEvent(ev); }
    }

    function bindPick() {
      var inp = q('.ix-pick input[type="file"]');
      if (inp) inp.addEventListener('input', function (ev) { ev.stopPropagation(); });
    }

    function draw() {
      if (live.closed) return;
      if (offline() && state === 'choose') {
        h.update(K.group({ rows: [K.row({ icon: { name: 'cloud-off', tone: 'grey' }, title: W.t('shOffline') })] }));
        setFooter(h, '');
        return;
      }
      if (state === 'choose') { h.update(chooseBody(errMsg)); setFooter(h, ''); bindPick(); }
      else if (state === 'reading') { h.update(canReadGroup() + pickHtml(W.t('ixReading'), true) + K.skeleton(2)); setFooter(h, ''); }
      else if (state === 'found') {
        h.update(foundBody(found, plan0));
        var n = addCount(plan0);
        setFooter(h, K.button({ label: W.t('ixAdd', [fmtN(n)]), act: 'ixAdd', control: 'import-add', disabled: n === 0, hint: n === 0 ? W.t('ixNothing') : '' }));
      } else if (state === 'adding') {
        h.update(addingBody(0, addCount(plan0)));
        setFooter(h, K.button({ label: W.t('ixAdding'), act: 'ixAdd', disabled: true }));
      } else if (state === 'done') {
        h.update(doneBody(plan0, result));
        setFooter(h, K.button({ label: W.t('ixDone'), act: 'ixClose' }));
      }
    }

    function refuse(e) { state = 'choose'; errMsg = errText(e); draw(); }

    function readFile(file) {
      state = 'reading'; errMsg = ''; draw();
      var name = String(file.name || '');
      /* one yield, so "Reading the file" paints before the parse (a synchronous DOMParser call) takes the thread */
      setTimeout(function () {
        loadFile(file).then(function (f) {
          var store = storeOf(f.kind);
          if (live.closed) return null;
          return Promise.resolve(D._rawAll(store)).then(function (raw) {
            if (live.closed) return;
            var exist = {}; exist[store] = raw;
            parsed = f; store0 = store; syncedAtPlan = synced();
            found = { name: name }; plan0 = plan(f, exist, ctx.now());
            state = 'found'; draw(); markDirty();
          });
        }).then(null, function (e) { if (!live.closed) refuse(e && e.ixCode ? e : fail('bad')); });
      }, 0);
    }

    el.addEventListener('change', function (ev) {
      var t = ev && ev.target;
      if (!t || t.type !== 'file' || state !== 'choose') return;
      var f = t.files && t.files[0];
      if (f) readFile(f);
    });

    K.on(el, 'ixAgain', function () { state = 'choose'; errMsg = ''; draw(); });
    K.on(el, 'ixClose', function () { h.close(); });

    K.on(el, 'ixAdd', function () {
      if (state !== 'found' || !plan0) return;
      var n = addCount(plan0);
      if (n === 0) return;
      function say(w) { var e = q('#ix-err'); if (e) { e.textContent = W.t(w); e.hidden = false; } }
      if (offline()) { say('ixNeedNet'); return; }
      /* nothing is added from a copy that has not finished its first pull: what looks new may be the server's */
      if (!synced()) { say('ixNotSynced'); return; }
      if (!syncedAtPlan) {
        /* planned before the pull finished: plan again from the complete copy and let the owner see the true counts */
        Promise.resolve(D._rawAll(store0)).then(function (raw) {
          if (live.closed) return;
          var exist = {}; exist[store0] = raw;
          plan0 = plan(parsed, exist, ctx.now()); syncedAtPlan = true; state = 'found'; draw();
          var e2 = q('#ix-err'); if (e2) { e2.textContent = W.t('ixReplanned'); e2.hidden = false; }
        }, function () { say('ixBad'); });
        return;
      }
      if (root.App && root.App.count) root.App.count('importExcel:add');
      state = 'adding'; live.adding = true; draw();
      cc.title = W.t('ixStopQ'); cc.ok = W.t('ixStop'); cc.cancel = W.t('ixKeepAdding');
      cc.body = W.t('ixStopMsg', ['0']);
      commit(plan0, D, ctx, {
        stop: function () { return live.stop; },
        onBatch: function (done, total) {
          cc.body = W.t('ixStopMsg', [fmtN(done)]);
          if (live.closed) return;
          var p = q('#ix-prog'), b = q('#ix-bar');
          if (p) p.textContent = W.t('ixProgress', [fmtN(done), fmtN(total)]);
          if (b) b.style.transform = 'scaleX(' + (total ? (done / total).toFixed(3) : 0) + ')';
        }
      }).then(function (res) {
        live.adding = false;
        result = res;
        if (live.closed) { if (res.stopped) K.toast(W.t('ixStopped', [fmtN(res.done), fmtN(res.n)])); return; }
        state = 'done'; draw();
      });
    });

    var again = function () { if (state === 'choose') K.afterPress(draw); };      // the signal went or came back, whatever is pressed
    live.off = again;
    if (root.addEventListener) { root.addEventListener('online', again); root.addEventListener('offline', again); }
    draw();
  }

  if (typeof App !== 'undefined' && App.defineSheet) {
    App.defineSheet('importExcel', spec, {
      addPurchase: { id: 'import-add', where: 'sheet:importExcel' },
      viewAdoption: { id: 'import-open', where: 'sheet:importExcel' }
    });
  }

  var api = {
    readRows: readRows, loadFile: loadFile, commit: commit, xlsxRows: xlsxRows, excelXmlRows: excelXmlRows, csvRows: csvRows, detect: detect, plan: plan, runWrites: runWrites,
    addCount: addCount, keyOfRow: keyOfRow, synced: synced, hash: hash, normReg: normReg, canInflate: canInflate, numText: numText, colIndex: colIndex, errText: errText, spec: spec,
    MAX_BYTES: MAX_BYTES, MAX_ROWS: MAX_ROWS, BATCH: BATCH
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
