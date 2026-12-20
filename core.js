'use strict';
/* ==========================================================================
 *  FREIGHT REGISTER DASHBOARD — core.js
 *  Pure helpers: CSV parser, header mapping, CSV -> import payload builder.
 *  Koi DOM access nahi — Node me bhi test ho sakta hai (module.exports).
 * ========================================================================== */

/* Normalized header (uppercase, sirf A-Z 0-9) -> schema field */
var FIELD_BY_NORMALIZED_HEADER = {
  DVSN: 'dvsn',
  STATIONFROM: 'station_from',
  STATIONTO: 'station_to',
  RRNUMBER: 'rr_number',
  RRDATE: 'rr_date',
  RRTYPE: 'rr_type',
  RRERR: 'is_e_rr',
  RRETRR: 'is_et_rr',
  TRFCTYPE: 'traffic_type',
  PAIDTYPE: 'paid_type',
  FLIFLAG: 'fli_flag',
  INVOICENO: 'invoice_no',
  INVOICEDATE: 'invoice_date',
  CMDTCODECODE: 'commodity',
  CNSRCODE: 'consignor_code',
  CNSGCODE: 'consignee_code',
  '8WHLR': 'wagon_count',
  PYMTMODE: 'payment_mode',
  PAIDBY: 'paid_by',
  DISTANCECHRG: 'distance_km',
  WEIGHTCHRG: 'weight_charged_t',
  WEIGHTACTL: 'weight_actual_t',
  WEIGHTPOL1: 'weight_pol1_t',
  WEIGHTPOL2: 'weight_pol2_t',
  CHBLCLASS: 'chbl_class',
  RATET: 'rate_per_t',
  BASICFRGT: 'basic_freight',
  BASICFREIGHT: 'basic_freight',
  OTHERCHARGETOTAL: 'other_charge_total',
  OTHERCHARGES: 'other_charge_total',
  REBATETOTAL: 'rebate_total',
  TOTALFRGT: 'total_freight',
  TOTALFREIGHT: 'total_freight',
  GSTDETAILSIGST: 'gst_igst',
  GSTDETAILSCGST: 'gst_cgst',
  GSTDETAILSSGST: 'gst_sgst',
  GSTDETAILSUTGST: 'gst_utgst',
  GSTDETAILSCESS: 'gst_cess',
  GSTDETAILSTOTLGST: 'gst_total',
  GSTTOTAL: 'gst_total',
  TOTALGST: 'gst_total',
  FINALFRGTINCLSRVCTAXGST: 'final_freight',
  FINALFREIGHT: 'final_freight',
  FINALFRGT: 'final_freight',
  TDSDETAILSTOTLTDS: 'tds_total',
  TDSTOTAL: 'tds_total',
  TOTALTDS: 'tds_total',
  EPAYMENTID: 'epayment_id',
  SIDINGTYPE: 'siding_type',
  RAKETYPE: 'rake_type',
  WAGONTYPE: 'wagon_type'
};

/* Columns jo file me hote hain par schema me alag column nahi (sirf raw_payload) */
var RAW_ONLY_HEADERS = {
  TDSDETAILSIGST: 1, TDSDETAILSCGST: 1, TDSDETAILSSGST: 1, TDSDETAILSUTGST: 1, TDSDETAILSCESS: 1
};

var MONEY_FIELDS = {
  basic_freight: 1, other_charge_total: 1, rebate_total: 1, total_freight: 1,
  gst_igst: 1, gst_cgst: 1, gst_sgst: 1, gst_utgst: 1, gst_cess: 1, gst_total: 1,
  tds_total: 1, final_freight: 1
};
var DECIMAL_FIELDS = { weight_charged_t: 1, weight_actual_t: 1, weight_pol1_t: 1, weight_pol2_t: 1, rate_per_t: 1 };
var INT_FIELDS = { wagon_count: 1, distance_km: 1 };
var BOOL_FIELDS = { is_e_rr: 1, is_et_rr: 1 };
var DATE_FIELDS = { rr_date: 1, invoice_date: 1 };

/* ------------------------------ CSV parser ------------------------------ */
/* RFC-4180 style: quoted fields, "" escapes, commas/newlines inside quotes,
   BOM + CRLF handling. Returns array of rows (array of strings). */
function parseCsv(text) {
  if (text == null) return [];
  text = String(text);
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  var rows = [], row = [], field = '', inQuotes = false, i, c;
  for (i = 0; i < text.length; i++) {
    c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/* ------------------------------ value helpers ------------------------------ */
function normalizeHeader(s) {
  return String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function parseMoney(v) {
  if (v == null) return 0;
  var s = String(v).trim().replace(/,/g, '').replace(/\s+/g, '');
  if (s === '') return 0;
  var n = Number(s);
  return isFinite(n) ? n : 0;
}

function parseBool(v) {
  var s = String(v == null ? '' : v).trim().toUpperCase();
  if (s === '') return null;
  if (s === 'Y' || s === 'YES' || s === 'TRUE' || s === '1') return true;
  if (s === 'N' || s === 'NO' || s === 'FALSE' || s === '0') return false;
  return null;
}

/* 'dd-mm-yyyy' (or dd/mm/yyyy) -> 'yyyy-mm-dd' | null */
function parseDdMmYyyy(s) {
  if (!s) return null;
  var m = String(s).trim().match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/);
  if (!m) return null;
  var d = parseInt(m[1], 10), mo = parseInt(m[2], 10), y = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}

/* 'yyyy-mm-dd' -> 'dd-mm-yyyy' */
function isoToDmy(iso) {
  if (!iso) return '';
  var p = String(iso).slice(0, 10).split('-');
  if (p.length !== 3) return String(iso);
  return p[2] + '-' + p[1] + '-' + p[0];
}

/* ------------------------------ header mapping ------------------------------ */
/* Har CSV column ko schema me map karo:
   { index, header, kind: 'field'|'charge'|'raw_only'|'unknown',
     field?, category?, code? } */
function mapHeaderColumns(headers) {
  return (headers || []).map(function (rawHeader, index) {
    var header = String(rawHeader == null ? '' : rawHeader).trim();
    var norm = normalizeHeader(header);
    var m;
    if (FIELD_BY_NORMALIZED_HEADER[norm]) {
      return { index: index, header: header, kind: 'field', field: FIELD_BY_NORMALIZED_HEADER[norm] };
    }
    if (RAW_ONLY_HEADERS[norm]) {
      return { index: index, header: header, kind: 'raw_only' };
    }
    /* OTHER CHARGE DPCN / OTHER CHARGE BRIDGE (naya code bhi) */
    m = header.match(/^OTHER\s*CHARGE\s+(.+)$/i);
    if (m) {
      return { index: index, header: header, kind: 'charge', category: 'other_charge',
               code: m[1].trim().toUpperCase().replace(/\s+/g, '_') };
    }
    /* REBATE FAOC / REBATE XYZ (naya code bhi) */
    m = header.match(/^REBATE\s+(.+)$/i);
    if (m) {
      return { index: index, header: header, kind: 'charge', category: 'rebate',
               code: m[1].trim().toUpperCase().replace(/\s+/g, '_') };
    }
    return { index: index, header: header, kind: 'unknown' };
  });
}

/* ------------------------------ row builder ------------------------------ */
function buildRowFromCells(cells, mapping, headers) {
  var raw = {};
  headers.forEach(function (h, i) {
    if (h) raw[h] = cells[i] == null ? '' : String(cells[i]).trim();
  });

  var row = {
    rr_number: '', rr_date: null, station_from: null, station_to: null, rr_type: null,
    is_e_rr: null, is_et_rr: null, traffic_type: null, fli_flag: null,
    invoice_no: null, invoice_date: null,
    commodity_code: null, commodity_name: null, consignor_code: null, consignee_code: null,
    payment_mode: null, paid_by: null, epayment_id: null, wagon_count: null,
    siding_type: null, rake_type: null, wagon_type: null, chbl_class: null,
    distance_km: null, weight_charged_t: 0, weight_actual_t: 0, weight_pol1_t: 0,
    weight_pol2_t: 0, rate_per_t: 0,
    basic_freight: 0, other_charge_total: 0, rebate_total: 0, total_freight: 0,
    gst_igst: 0, gst_cgst: 0, gst_sgst: 0, gst_utgst: 0, gst_cess: 0, gst_total: 0,
    tds_total: 0, final_freight: 0,
    items: [], raw: raw
  };

  for (var k = 0; k < mapping.length; k++) {
    var col = mapping[k];
    var val = cells[col.index] == null ? '' : String(cells[col.index]).trim();

    if (col.kind === 'charge') {
      var amt = parseMoney(val);
      if (amt !== 0) row.items.push({ category: col.category, code: col.code, amount: Math.round(amt * 100) / 100 });
      continue;
    }
    if (col.kind !== 'field') continue;

    var f = col.field;
    if (f === 'commodity') {
      var di = val.indexOf('-');
      row.commodity_code = (di >= 0 ? val.slice(0, di) : val).trim() || null;
      row.commodity_name = (di >= 0 ? val.slice(di + 1) : '').trim() || null;
    } else if (MONEY_FIELDS[f]) {
      row[f] = Math.round(parseMoney(val) * 100) / 100;
    } else if (DECIMAL_FIELDS[f]) {
      row[f] = Math.round(parseMoney(val) * 1000) / 1000;
    } else if (INT_FIELDS[f]) {
      row[f] = val === '' ? null : Math.round(parseMoney(val));
    } else if (BOOL_FIELDS[f]) {
      row[f] = parseBool(val);
    } else if (DATE_FIELDS[f]) {
      row[f] = parseDdMmYyyy(val);
    } else if (f === 'dvsn' || f === 'paid_type' || f === 'data_basis') {
      /* batch-level — header block se aata hai, row me nahi */
    } else {
      row[f] = val === '' ? null : val;   /* rr_number, stations, codes, text */
    }
  }
  return row;
}

/* ------------------------------ full file parser ------------------------------ */
/* Returns { meta, headers, rows, skippedTotalRows, blankRows, grandTotal,
             warnings, stats } */
function parseRegisterFile(text) {
  var table = parseCsv(text);
  if (!table.length) throw new Error('File is empty');

  var headerIdx = -1, i, j;
  for (i = 0; i < Math.min(table.length, 40); i++) {
    if (table[i].map(normalizeHeader).indexOf('RRNUMBER') >= 0) { headerIdx = i; break; }
  }
  if (headerIdx < 0) {
    throw new Error('Header row not found (a row containing the "RR NUMBER" column). Is this a FOIS Freight Register CSV?');
  }

  var headers = table[headerIdx].map(function (h) { return String(h == null ? '' : h).trim(); });
  var mapping = mapHeaderColumns(headers);

  /* metadata: header row ke upar ki lines (title + [ Dvsn: ... ]) */
  var preText = table.slice(0, headerIdx).map(function (r) { return r.join(' , '); }).join(' ');
  function pick(re) { var m = preText.match(re); return m ? String(m[1]).trim() : ''; }
  var meta = {
    dvsn: pick(/Dvsn\s*:\s*([^,\]]+)/i),
    period_from: parseDdMmYyyy(pick(/From\s*Date\s*:\s*(\d{2}[-\/]\d{2}[-\/]\d{4})/i)),
    period_to: parseDdMmYyyy(pick(/To\s*Date\s*:\s*(\d{2}[-\/]\d{2}[-\/]\d{4})/i)),
    paid_type: pick(/Paid\s*type\s*:\s*([^,\]]+)/i),
    data_basis: pick(/Data\s*:\s*([^,\]]+)/i)
  };

  var warnings = [];
  var unknownHeaders = mapping.filter(function (c) { return c.kind === 'unknown' && c.header; })
                              .map(function (c) { return c.header; });
  if (unknownHeaders.length) {
    warnings.push('Unrecognized columns (will be stored in raw_payload only): ' + unknownHeaders.join(', '));
  }

  var presentFields = {};
  mapping.forEach(function (c) { if (c.kind === 'field') presentFields[c.field] = 1; });
  var requiredFields = { rr_number: 'RR NUMBER', rr_date: 'RR DATE', basic_freight: 'BASIC FRGT', final_freight: 'FINAL FRGT' };
  Object.keys(requiredFields).forEach(function (f) {
    if (!presentFields[f]) warnings.push('Required column not found in file: ' + requiredFields[f]);
  });
  var chargeCols = mapping.filter(function (c) { return c.kind === 'charge'; });
  if (!chargeCols.length) warnings.push('No OTHER CHARGE / REBATE column found — charge items will be empty');

  var rows = [], grandTotal = null, skippedTotalRows = 0, blankRows = 0, badDateRows = 0;

  for (i = headerIdx + 1; i < table.length; i++) {
    var cells = table[i];
    if (!cells || cells.every(function (c) { return String(c).trim() === ''; })) { blankRows++; continue; }

    var get = function (field) {
      for (var q = 0; q < mapping.length; q++) {
        if (mapping[q].kind === 'field' && mapping[q].field === field) {
          var x = mapping[q].index < cells.length ? cells[mapping[q].index] : '';
          return String(x == null ? '' : x).trim();
        }
      }
      return '';
    };

    var stationFromNorm = normalizeHeader(get('station_from'));
    if (stationFromNorm === 'TOTAL' || stationFromNorm === 'GRANDTOTAL') {
      skippedTotalRows++;
      if (stationFromNorm === 'GRANDTOTAL') {
        grandTotal = {
          basic_freight: parseMoney(get('basic_freight')),
          other_charge_total: parseMoney(get('other_charge_total')),
          rebate_total: parseMoney(get('rebate_total')),
          total_freight: parseMoney(get('total_freight')),
          gst_total: parseMoney(get('gst_total')),
          final_freight: parseMoney(get('final_freight')),
          weight_actual_t: parseMoney(get('weight_actual_t'))
        };
      }
      continue;
    }

    if (!get('rr_number')) { blankRows++; continue; }

    var row = buildRowFromCells(cells, mapping, headers);
    if (!row.rr_date) badDateRows++;
    rows.push(row);
  }

  if (badDateRows > 0) warnings.push(badDateRows + ' row(s): RR DATE could not be parsed (dd-mm-yyyy expected) — those rows will be saved without a date');
  if (!rows.length) warnings.push('No data rows found in the file');
  if (!grandTotal) warnings.push('GRAND TOTAL row not found — totals cross-check will not be possible');

  var itemsCount = 0;
  for (j = 0; j < rows.length; j++) itemsCount += rows[j].items.length;

  return {
    meta: meta, headers: headers, rows: rows, skippedTotalRows: skippedTotalRows,
    blankRows: blankRows, grandTotal: grandTotal, warnings: warnings,
    stats: { rows: rows.length, items: itemsCount, skippedTotals: skippedTotalRows }
  };
}

/* Payload jo Supabase RPC import_freight_batch(p_payload) ko jata hai */
function buildPayload(parsed, fileName, fileSha) {
  var fileTotals = { rows: parsed.rows.length };
  if (parsed.grandTotal) {
    Object.keys(parsed.grandTotal).forEach(function (k) { fileTotals[k] = parsed.grandTotal[k]; });
  }
  return {
    file_name: fileName || 'upload.csv',
    file_sha: fileSha || null,
    meta: parsed.meta,
    file_totals: fileTotals,
    rows_skipped: parsed.skippedTotalRows || 0,
    rows: parsed.rows
  };
}

/* ==========================================================================
 *  SMART SEARCH — plain-language query -> conditions
 *  e.g. "rakes from PRTK", "salt", "payment E", "final > 50000", "Nov 2026"
 *  Pure helpers (no DOM) so they are testable in Node as well.
 * ========================================================================== */
var SMART_MONTHS = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
};
var SMART_MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var SMART_MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* Comparison fields — only used when followed by an operator + number */
var SMART_COMPARE_FIELDS = {
  final: { field: 'final_freight', label: 'Final freight', money: true },
  freight: { field: 'final_freight', label: 'Final freight', money: true },
  finalfreight: { field: 'final_freight', label: 'Final freight', money: true },
  basic: { field: 'basic_freight', label: 'Basic freight', money: true },
  basicfreight: { field: 'basic_freight', label: 'Basic freight', money: true },
  total: { field: 'total_freight', label: 'Total freight', money: true },
  totalfreight: { field: 'total_freight', label: 'Total freight', money: true },
  other: { field: 'other_charge_total', label: 'Other charges', money: true },
  othercharge: { field: 'other_charge_total', label: 'Other charges', money: true },
  othercharges: { field: 'other_charge_total', label: 'Other charges', money: true },
  charges: { field: 'other_charge_total', label: 'Other charges', money: true },
  rebate: { field: 'rebate_total', label: 'Rebate', money: true },
  rebates: { field: 'rebate_total', label: 'Rebate', money: true },
  gst: { field: 'gst_total', label: 'GST', money: true },
  tax: { field: 'gst_total', label: 'GST', money: true },
  tds: { field: 'tds_total', label: 'TDS', money: true },
  weight: { field: 'weight_actual_t', label: 'Weight (T)', money: false },
  wt: { field: 'weight_actual_t', label: 'Weight (T)', money: false },
  tonnage: { field: 'weight_actual_t', label: 'Weight (T)', money: false },
  weightactual: { field: 'weight_actual_t', label: 'Weight (T)', money: false },
  distance: { field: 'distance_km', label: 'Distance (km)', money: false },
  lead: { field: 'distance_km', label: 'Distance (km)', money: false },
  km: { field: 'distance_km', label: 'Distance (km)', money: false },
  wagons: { field: 'wagon_count', label: 'Wagons', money: false },
  wagon: { field: 'wagon_count', label: 'Wagons', money: false },
  wagoncount: { field: 'wagon_count', label: 'Wagons', money: false },
  rate: { field: 'rate_per_t', label: 'Rate (Rs/T)', money: true }
};

var SMART_STOPWORDS = {};
(function () {
  var words = ('show me all a an the of for with having and or please list display records record rows row data ' +
    'details detail entry entries where is are in on which what find search filter give sorted sort also ' +
    'rakes rake trains train rrs rr numbers number only freight final basic total charges charge amount ' +
    'wagons wagon siding sidingtraffic class traffic mode payment paid commodity commodities consignee consignor ' +
    'related connected serving touching involving reach reaching going coming ' +
    'top total by type name code month period report see check want need').split(' ');
  for (var i = 0; i < words.length; i++) SMART_STOPWORDS[words[i]] = 1;
  /* common Hinglish filler words users may type in the search box (never shown in UI) */
  var hinglish = 'ke ki ka ko se wale wali wala sab sabhi karo dikhao batao chahiye kitne kitni kya hai hain aur bhi '.split(' ');
  for (var j = 0; j < hinglish.length; j++) if (hinglish[j]) SMART_STOPWORDS[hinglish[j]] = 1;
})();

function smartCleanToken(s) {
  return String(s == null ? '' : s).replace(/^["'(\[]+|["')\],.;:!?]+$/g, '');
}
function smartCleanLower(s) { return smartCleanToken(s).toLowerCase(); }
function smartPad2(n) { return String(n).padStart(2, '0'); }

function smartMonthLabel(period) {
  var p = String(period || '').split('-');
  var y = p[0], m = parseInt(p[1], 10);
  if (!y || !m || m < 1 || m > 12) return String(period || '');
  return SMART_MONTH_ABBR[m - 1] + ' ' + y;
}

function buildSearchContext(rows) {
  var ctx = {
    stations: {}, commodityTexts: [], consignees: {}, paymentModes: {}, paidBy: {},
    rakeTypes: [], wagonTypes: [], sidingTypes: [], trafficTypes: {}, chblClasses: []
  };
  var seen = { com: {}, rake: {}, wag: {}, sid: {}, chbl: {} };
  function addSet(obj, v) {
    v = String(v == null ? '' : v).trim().toLowerCase();
    if (v) obj[v] = 1;
  }
  function addArr(arr, seenMap, v) {
    v = String(v == null ? '' : v).trim().toLowerCase();
    if (v && !seenMap[v]) { seenMap[v] = 1; arr.push(v); }
  }
  (rows || []).forEach(function (r) {
    addSet(ctx.stations, r.station_from);
    addSet(ctx.stations, r.station_to);
    addSet(ctx.consignees, r.consignee_code);
    addSet(ctx.paymentModes, r.payment_mode);
    addSet(ctx.paidBy, r.paid_by);
    addSet(ctx.trafficTypes, r.traffic_type);
    addArr(ctx.rakeTypes, seen.rake, r.rake_type);
    addArr(ctx.wagonTypes, seen.wag, r.wagon_type);
    addArr(ctx.sidingTypes, seen.sid, r.siding_type);
    addArr(ctx.chblClasses, seen.chbl, r.chbl_class);
    var ct = (String(r.commodity_code || '') + ' ' + String(r.commodity_name || '')).trim().toLowerCase();
    if (ct && !seen.com[ct]) { seen.com[ct] = 1; ctx.commodityTexts.push(ct); }
  });
  return ctx;
}

function smartAnyIncludes(list, sub) {
  for (var i = 0; i < list.length; i++) if (list[i].indexOf(sub) >= 0) return true;
  return false;
}

function parseSmartQuery(q, ctx) {
  var raw = String(q == null ? '' : q).trim();
  var plan = { raw: raw, conditions: [], chips: [] };
  if (!raw) return plan;
  ctx = ctx || {
    stations: {}, commodityTexts: [], consignees: {}, paymentModes: {}, paidBy: {},
    rakeTypes: [], wagonTypes: [], sidingTypes: [], trafficTypes: {}, chblClasses: []
  };

  var text = raw.toLowerCase()
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u20B9/g, '')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/\bgreater\s+than\s+or\s+equal(?:\s+to)?\b/g, '>=')
    .replace(/\bmore\s+than\s+or\s+equal(?:\s+to)?\b/g, '>=')
    .replace(/\bless\s+than\s+or\s+equal(?:\s+to)?\b/g, '<=')
    .replace(/\bat\s+least\b/g, '>=')
    .replace(/\bat\s+most\b/g, '<=')
    .replace(/\bno\s+more\s+than\b/g, '<=')
    .replace(/\bgreater\s+than\b/g, '>')
    .replace(/\bmore\s+than\b/g, '>')
    .replace(/\babove\b/g, '>')
    .replace(/\bover\b/g, '>')
    .replace(/\bless\s+than\b/g, '<')
    .replace(/\bbelow\b/g, '<')
    .replace(/\bunder\b/g, '<')
    .replace(/\bup\s*to\b/g, '<=');

  var tokens = text.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  var used = {};

  function addCond(c) {
    var key = c.type + '|' + (c.field || '') + '|' + (c.op || '') + '|' + (c.type === 'num' ? c.value : String(c.value || '').toLowerCase());
    if (used[key]) return;
    used[key] = 1;
    plan.conditions.push(c);
  }
  function addNum(def, op, numStr) {
    var n = parseFloat(numStr);
    if (!isFinite(n)) return false;
    addCond({ type: 'num', field: def.field, op: op, value: n, label: def.label, money: !!def.money });
    return true;
  }
  function valAt(idx) {
    if (idx < 0 || idx >= tokens.length) return '';
    return smartCleanToken(tokens[idx]);
  }
  function monthAt(idx) {
    var t = valAt(idx);
    if (!t) return null;
    var low = t.toLowerCase();
    var pm = /^(\d{4})-(\d{1,2})$/.exec(low);
    if (pm) {
      var m1 = parseInt(pm[2], 10);
      if (m1 >= 1 && m1 <= 12) return { cond: { type: 'period', value: pm[1] + '-' + smartPad2(m1), label: 'Month' }, used: 1 };
    }
    var pm2 = /^(\d{1,2})[-\/](\d{4})$/.exec(low);
    if (pm2) {
      var m2 = parseInt(pm2[1], 10);
      if (m2 >= 1 && m2 <= 12) return { cond: { type: 'period', value: pm2[2] + '-' + smartPad2(m2), label: 'Month' }, used: 1 };
    }
    if (SMART_MONTHS[low]) {
      var mo = SMART_MONTHS[low], year = null, n = 1;
      var nxt = valAt(idx + 1);
      if (/^(19|20)\d{2}$/.test(nxt)) { year = nxt; n = 2; }
      if (year) return { cond: { type: 'period', value: year + '-' + smartPad2(mo), label: 'Month' }, used: n };
      return { cond: { type: 'month_only', value: smartPad2(mo), label: 'Month' }, used: 1 };
    }
    return null;
  }

  var i = 0;
  while (i < tokens.length) {
    var rawTok = tokens[i];
    var phrase = false;
    if (rawTok.length >= 2 && ((rawTok.charAt(0) === '"' && rawTok.charAt(rawTok.length - 1) === '"') ||
        (rawTok.charAt(0) === "'" && rawTok.charAt(rawTok.length - 1) === "'"))) {
      phrase = true;
      rawTok = rawTok.slice(1, -1);
    }
    var t = smartCleanToken(rawTok);
    if (!t) { i++; continue; }
    var low = t.toLowerCase();

    /* inline form: final>50000, gst>=10000 */
    var inl = /^([a-z_]+)(>=|<=|>|<|=)(\d+(?:\.\d+)?)$/.exec(low);
    if (inl && SMART_COMPARE_FIELDS[inl[1]]) {
      addNum(SMART_COMPARE_FIELDS[inl[1]], inl[2], inl[3]);
      i++;
      continue;
    }

    /* pattern: "PRTK to EOLD" */
    if (!phrase && low !== 'from' && low !== 'to' && !SMART_MONTHS[low] && i + 2 < tokens.length) {
      var mid = smartCleanLower(tokens[i + 1]);
      if (mid === 'to' || tokens[i + 1] === '->' || tokens[i + 1] === '\u2192') {
        var a = smartCleanToken(tokens[i]), b = valAt(i + 2);
        if (a && b && !SMART_STOPWORDS[a.toLowerCase()]) {
          addCond({ type: 'station_from', value: a.toUpperCase(), label: 'From' });
          addCond({ type: 'station_to', value: b.toUpperCase(), label: 'To' });
          i += 3;
          continue;
        }
      }
    }

    /* comparison: field [alias] op number */
    var fdef = SMART_COMPARE_FIELDS[low];
    if (fdef && !phrase) {
      var opIdx = -1;
      if (i + 1 < tokens.length && /^(>=|<=|>|<|=)$/.test(tokens[i + 1])) opIdx = i + 1;
      else if (i + 2 < tokens.length) {
        var midLow = smartCleanLower(tokens[i + 1]);
        var second = SMART_COMPARE_FIELDS[midLow];
        var suffixOk = (second && second.field === fdef.field) ||
          (midLow === 'freight' && (fdef.field === 'final_freight' || fdef.field === 'basic_freight' || fdef.field === 'total_freight')) ||
          ((midLow === 'charges' || midLow === 'charge') && fdef.field === 'other_charge_total');
        if (suffixOk && /^(>=|<=|>|<|=)$/.test(tokens[i + 2])) opIdx = i + 2;
      }
      if (opIdx >= 0 && opIdx + 1 < tokens.length) {
        var numTok = smartCleanToken(tokens[opIdx + 1]);
        if (/^-?\d+(?:\.\d+)?$/.test(numTok)) {
          addNum(fdef, tokens[opIdx], numTok);
          i = opIdx + 2;
          continue;
        }
      }
    }

    if (!phrase) {
      /* month / period / year */
      if (low === 'month' || low === 'period') {
        var mj = i + 1;
        if (smartCleanLower(tokens[mj]) === 'of') mj++;
        var mi = monthAt(mj);
        if (mi) { addCond(mi.cond); i = mj + mi.used; continue; }
        var yr = valAt(mj);
        if (/^(19|20)\d{2}$/.test(yr)) { addCond({ type: 'year', value: yr, label: 'Year' }); i = mj + 1; continue; }
        i++;
        continue;
      }
      var mOnly = monthAt(i);
      if (mOnly) { addCond(mOnly.cond); i += mOnly.used; continue; }
      if (/^(19|20)\d{2}$/.test(low)) { addCond({ type: 'year', value: low, label: 'Year' }); i++; continue; }

      /* station keywords */
      if (low === 'from' || low === 'ex' || low === 'originating') {
        var fj = i + 1;
        if (smartCleanLower(tokens[fj]) === 'station') fj++;
        var fv = valAt(fj);
        if (fv && !SMART_STOPWORDS[fv.toLowerCase()]) {
          addCond({ type: 'station_from', value: fv.toUpperCase(), label: 'From' });
          i = fj + 1;
          continue;
        }
        i++;
        continue;
      }
      if (low === 'to' || low === 'towards' || low === 'destination') {
        var tj = i + 1;
        if (smartCleanLower(tokens[tj]) === 'station') tj++;
        var tv = valAt(tj);
        if (tv && !SMART_STOPWORDS[tv.toLowerCase()]) {
          addCond({ type: 'station_to', value: tv.toUpperCase(), label: 'To' });
          i = tj + 1;
          continue;
        }
        i++;
        continue;
      }

      /* payment / paid by */
      if (low === 'payment' || low === 'paymode' || low === 'pymt' || low === 'mode' || low === 'paid') {
        var pj = i + 1, byFlag = false;
        var pn = smartCleanLower(tokens[pj]);
        if (pn === 'by') { byFlag = true; pj++; }
        else if (pn === 'mode' || pn === 'type' || pn === 'method') { pj++; }
        var pv = valAt(pj);
        if (pv && !SMART_STOPWORDS[pv.toLowerCase()]) {
          var pvLow = pv.toLowerCase();
          var isPay = !!(ctx.paymentModes && ctx.paymentModes[pvLow]);
          var isPaidBy = !!(ctx.paidBy && ctx.paidBy[pvLow]);
          var type = (byFlag || (isPaidBy && !isPay)) ? 'paid_by' : 'payment';
          if (isPay) type = 'payment';
          addCond({ type: type, value: pv.toUpperCase(), label: type === 'paid_by' ? 'Paid by' : 'Payment' });
          i = pj + 1;
          continue;
        }
        i++;
        continue;
      }

      /* commodity [name|code] value */
      if (low === 'commodity' || low === 'commodities' || low === 'cmdty' || low === 'material') {
        var cj = i + 1, ctype = 'commodity';
        var cn = smartCleanLower(tokens[cj]);
        if (cn === 'name') { ctype = 'commodity_name'; cj++; }
        else if (cn === 'code') { ctype = 'commodity_code'; cj++; }
        var cv = valAt(cj);
        if (cv && !SMART_STOPWORDS[cv.toLowerCase()]) {
          addCond({ type: ctype, value: cv.toLowerCase(), label: 'Commodity' });
          i = cj + 1;
          continue;
        }
        i++;
        continue;
      }
      /* consignee / consignor */
      if (low === 'consignee' || low === 'consignor') {
        var gj = i + 1;
        if (smartCleanLower(tokens[gj]) === 'code') gj++;
        var gv = valAt(gj);
        if (gv && !SMART_STOPWORDS[gv.toLowerCase()]) {
          addCond({ type: low === 'consignee' ? 'consignee' : 'consignor', value: gv.toUpperCase(), label: low === 'consignee' ? 'Consignee' : 'Consignor' });
          i = gj + 1;
          continue;
        }
        i++;
        continue;
      }
      /* rake / wagon / siding type value */
      if (low === 'rake' || low === 'wagon' || low === 'siding') {
        if (smartCleanLower(tokens[i + 1]) === 'type') {
          var rv = valAt(i + 2);
          if (rv && !SMART_STOPWORDS[rv.toLowerCase()]) {
            addCond({ type: low + '_type', value: rv.toUpperCase(), label: low === 'rake' ? 'Rake' : (low === 'wagon' ? 'Wagon' : 'Siding') });
            i += 3;
            continue;
          }
        }
        i++;
        continue;
      }
      if (low === 'rake_type' || low === 'wagon_type' || low === 'siding_type' || low === 'traffic_type' || low === 'chbl_class') {
        var tv2 = valAt(i + 1);
        if (tv2 && !SMART_STOPWORDS[tv2.toLowerCase()]) {
          addCond({ type: low, value: tv2.toUpperCase(), label: 'Filter' });
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (low === 'traffic') {
        var trv = valAt(i + 1);
        if (trv && !SMART_STOPWORDS[trv.toLowerCase()]) {
          addCond({ type: 'traffic_type', value: trv.toUpperCase(), label: 'Traffic' });
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      if (low === 'class' || low === 'chbl') {
        var clv = valAt(i + 1);
        if (clv && !SMART_STOPWORDS[clv.toLowerCase()]) {
          addCond({ type: 'chbl_class', value: clv.toUpperCase(), label: 'Class' });
          i += 2;
          continue;
        }
        i++;
        continue;
      }
      /* RR number / invoice */
      if ((low === 'rr' || low === 'rrno' || low === 'rrnumber' || low === 'rr_number') && valAt(i + 1)) {
        addCond({ type: 'rr_number', value: valAt(i + 1), label: 'RR' });
        i += 2;
        continue;
      }
      if ((low === 'invoice' || low === 'invoiceno' || low === 'invoice_no' || low === 'inv') && valAt(i + 1)) {
        addCond({ type: 'invoice_no', value: valAt(i + 1), label: 'Invoice' });
        i += 2;
        continue;
      }
    }

    /* stopwords (not for quoted phrases) */
    if (!phrase && SMART_STOPWORDS[low]) { i++; continue; }

    /* classify a value token */
    var uv = t.toUpperCase();
    if (!phrase && ctx.stations[low]) {
      addCond({ type: 'station_any', value: uv, label: 'Station' });
      i++;
      continue;
    }
    if (!phrase && ctx.paidBy[low]) {
      addCond({ type: 'paid_by', value: uv, label: 'Paid by' });
      i++;
      continue;
    }
    if (!phrase && ctx.paymentModes[low] && low.length <= 2) {
      addCond({ type: 'payment', value: uv, label: 'Payment' });
      i++;
      continue;
    }
    if (!phrase && ctx.trafficTypes[low] && low.length <= 3) {
      addCond({ type: 'traffic_type', value: uv, label: 'Traffic' });
      i++;
      continue;
    }
    if (!phrase && ctx.consignees[low]) {
      addCond({ type: 'consignee', value: uv, label: 'Consignee' });
      i++;
      continue;
    }
    if (low.length >= 2 && smartAnyIncludes(ctx.commodityTexts, low)) {
      addCond({ type: 'commodity', value: low, label: 'Commodity' });
      i++;
      continue;
    }
    if (low.length >= 3) {
      if (smartAnyIncludes(ctx.wagonTypes, low)) {
        addCond({ type: 'wagon_type', value: uv, label: 'Wagon' });
        i++;
        continue;
      }
      if (smartAnyIncludes(ctx.rakeTypes, low)) {
        addCond({ type: 'rake_type', value: uv, label: 'Rake' });
        i++;
        continue;
      }
      if (smartAnyIncludes(ctx.sidingTypes, low)) {
        addCond({ type: 'siding_type', value: uv, label: 'Siding' });
        i++;
        continue;
      }
      if (smartAnyIncludes(ctx.chblClasses, low)) {
        addCond({ type: 'chbl_class', value: uv, label: 'Class' });
        i++;
        continue;
      }
    }
    addCond({ type: 'text', value: low, label: 'Match' });
    i++;
  }

  plan.chips = plan.conditions.map(function (c) {
    switch (c.type) {
      case 'station_any': return 'Station: ' + c.value;
      case 'station_from': return 'From: ' + c.value;
      case 'station_to': return 'To: ' + c.value;
      case 'commodity': return 'Commodity: ' + c.value;
      case 'commodity_name': return 'Commodity: ' + c.value;
      case 'commodity_code': return 'Commodity code: ' + c.value;
      case 'consignee': return 'Consignee: ' + c.value;
      case 'consignor': return 'Consignor: ' + c.value;
      case 'payment': return 'Payment: ' + c.value;
      case 'paid_by': return 'Paid by: ' + c.value;
      case 'rake_type': return 'Rake: ' + c.value;
      case 'wagon_type': return 'Wagon: ' + c.value;
      case 'siding_type': return 'Siding: ' + c.value;
      case 'traffic_type': return 'Traffic: ' + c.value;
      case 'chbl_class': return 'Class: ' + c.value;
      case 'rr_number': return 'RR: ' + c.value;
      case 'invoice_no': return 'Invoice: ' + c.value;
      case 'period': return 'Month: ' + smartMonthLabel(c.value);
      case 'month_only': return 'Month: ' + (SMART_MONTH_FULL[parseInt(c.value, 10) - 1] || c.value);
      case 'year': return 'Year: ' + c.value;
      case 'num': return c.label + ' ' + c.op + ' ' + (c.money ? '\u20B9' : '') + c.value;
      case 'text': return 'Match: "' + c.value + '"';
      default: return String(c.value || '');
    }
  });
  return plan;
}

function smartRowHaystack(r) {
  var parts = [r.rr_number, r.rr_date, r.station_from, r.station_to, r.rr_type, r.traffic_type, r.fli_flag,
    r.invoice_no, r.invoice_date, r.commodity_code, r.commodity_name, r.consignor_code, r.consignee_code,
    r.payment_mode, r.paid_by, r.epayment_id, r.siding_type, r.rake_type, r.wagon_type, r.chbl_class,
    r.dvsn, r.paid_type, r.data_basis, r.period_from, r.period_to];
  for (var i = 0; i < parts.length; i++) parts[i] = parts[i] == null ? '' : String(parts[i]);
  return parts.join(' ').toLowerCase();
}

function smartFieldHas(v, sub) {
  return String(v == null ? '' : v).toLowerCase().indexOf(String(sub == null ? '' : sub).toLowerCase()) >= 0;
}

function matchesSmartQuery(reg, plan) {
  if (!reg || !plan || !plan.conditions || !plan.conditions.length) return true;
  var hay = null;
  function getHay() { if (hay === null) hay = smartRowHaystack(reg); return hay; }
  for (var i = 0; i < plan.conditions.length; i++) {
    var c = plan.conditions[i], ok = true;
    switch (c.type) {
      case 'station_any': ok = smartFieldHas(reg.station_from, c.value) || smartFieldHas(reg.station_to, c.value); break;
      case 'station_from': ok = smartFieldHas(reg.station_from, c.value); break;
      case 'station_to': ok = smartFieldHas(reg.station_to, c.value); break;
      case 'commodity': ok = smartFieldHas(reg.commodity_name, c.value) || smartFieldHas(reg.commodity_code, c.value); break;
      case 'commodity_name': ok = smartFieldHas(reg.commodity_name, c.value); break;
      case 'commodity_code': ok = smartFieldHas(reg.commodity_code, c.value); break;
      case 'consignee': ok = smartFieldHas(reg.consignee_code, c.value); break;
      case 'consignor': ok = smartFieldHas(reg.consignor_code, c.value); break;
      case 'payment': ok = smartFieldHas(reg.payment_mode, c.value); break;
      case 'paid_by': ok = smartFieldHas(reg.paid_by, c.value); break;
      case 'rake_type': ok = smartFieldHas(reg.rake_type, c.value); break;
      case 'wagon_type': ok = smartFieldHas(reg.wagon_type, c.value); break;
      case 'siding_type': ok = smartFieldHas(reg.siding_type, c.value); break;
      case 'traffic_type': ok = smartFieldHas(reg.traffic_type, c.value); break;
      case 'chbl_class': ok = smartFieldHas(reg.chbl_class, c.value); break;
      case 'rr_number': ok = smartFieldHas(reg.rr_number, c.value); break;
      case 'invoice_no': ok = smartFieldHas(reg.invoice_no, c.value); break;
      case 'period': ok = String(reg.period_from || '').slice(0, 7) === c.value; break;
      case 'month_only': ok = String(reg.period_from || '').slice(5, 7) === c.value; break;
      case 'year': ok = String(reg.period_from || '').slice(0, 4) === c.value; break;
      case 'num': {
        var n = Number(reg[c.field]) || 0, v = Number(c.value);
        if (c.op === '>') ok = n > v;
        else if (c.op === '<') ok = n < v;
        else if (c.op === '>=') ok = n >= v;
        else if (c.op === '<=') ok = n <= v;
        else if (c.op === '=') ok = n === v;
        break;
      }
      case 'text': ok = getHay().indexOf(c.value) >= 0; break;
      default: ok = true;
    }
    if (!ok) return false;
  }
  return true;
}

/* ------------------------------ node export ------------------------------ */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseCsv: parseCsv,
    parseRegisterFile: parseRegisterFile,
    buildPayload: buildPayload,
    mapHeaderColumns: mapHeaderColumns,
    normalizeHeader: normalizeHeader,
    parseMoney: parseMoney,
    parseDdMmYyyy: parseDdMmYyyy,
    isoToDmy: isoToDmy,
    buildSearchContext: buildSearchContext,
    parseSmartQuery: parseSmartQuery,
    matchesSmartQuery: matchesSmartQuery,
    smartRowHaystack: smartRowHaystack
  };
}
