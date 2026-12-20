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
    isoToDmy: isoToDmy
  };
}
