'use strict';
/* ==========================================================================
 *  FREIGHT REGISTER DASHBOARD — app.js
 *  State, boot/login, data load, filters, summary, table, pagination, exports
 * ========================================================================== */

var APP_TITLE = 'Freight Register Dashboard';
var LS_CFG = 'freight_cfg_v1';
var LS_COLS = 'freight_columns_v1';
var LS_FILTERS = 'freight_filters_v1';
var PAGE_SIZE = 100;
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var EMPTY_FILTERS = {
  period: '', dvsn: '', dateFrom: '', dateTo: '', stationFrom: '', stationTo: '',
  commodity: '', consignee: '', paymentMode: '', minFinal: '', maxFinal: '', search: ''
};
var FILTER_BINDINGS = [
  ['period', 'fPeriod'], ['dvsn', 'fDvsn'], ['dateFrom', 'fDateFrom'], ['dateTo', 'fDateTo'],
  ['stationFrom', 'fStationFrom'], ['stationTo', 'fStationTo'], ['commodity', 'fCommodity'],
  ['consignee', 'fConsignee'], ['paymentMode', 'fPaymentMode'], ['minFinal', 'fMinFinal'],
  ['maxFinal', 'fMaxFinal'], ['search', 'fSearch']
];
/* explicit column list — raw_payload kabhi select nahi hota */
var VIEW_COLS = 'id,batch_id,dvsn,period_from,period_to,paid_type,data_basis,' +
  'rr_number,rr_date,station_from,station_to,rr_type,is_e_rr,is_et_rr,traffic_type,fli_flag,invoice_no,invoice_date,' +
  'commodity_code,commodity_name,consignor_code,consignee_code,payment_mode,paid_by,epayment_id,' +
  'wagon_count,siding_type,rake_type,wagon_type,chbl_class,' +
  'distance_km,weight_charged_t,weight_actual_t,weight_pol1_t,weight_pol2_t,rate_per_t,freight_per_tonne,' +
  'basic_freight,other_charge_total,rebate_total,total_freight,' +
  'gst_igst,gst_cgst,gst_sgst,gst_utgst,gst_cess,gst_total,tds_total,final_freight';

var state = {
  sb: null, session: null, userId: null, profile: null, isAdmin: false,
  registers: [], itemsByReg: new Map(), registry: [], codes: [], batches: [], templates: [],
  columns: [], filters: Object.assign({}, EMPTY_FILTERS),
  sort: { key: 'rr_date', dir: 'desc' }, page: 1, filtered: [], parsedUpload: null,
  colDraft: [], loadingCount: 0
};

function $(id) { return document.getElementById(id); }

/* ------------------------------ formatting ------------------------------ */
var FMT_2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
var FMT_0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

function fmtINR(v) { return '\u20B9' + FMT_2.format(Number(v) || 0); }
function fmtNum(v) { return FMT_2.format(Number(v) || 0); }
function fmtInt(v) { return FMT_0.format(Number(v) || 0); }
function isNumType(t) { return t === 'currency' || t === 'number' || t === 'integer'; }

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

function monthLabel(iso) {
  if (!iso) return '';
  var y = String(iso).slice(0, 4), m = parseInt(String(iso).slice(5, 7), 10);
  return (MONTHS[m - 1] || '') + ' ' + y;
}

function dtTime(ts) {
  if (!ts) return '';
  var d = new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  function p(n) { return String(n).padStart(2, '0'); }
  return p(d.getDate()) + '-' + p(d.getMonth() + 1) + '-' + d.getFullYear() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function showToast(msg, kind) {
  var el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast show ' + (kind || 'info');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(function () { el.className = 'toast'; }, 4200);
}

function showLoading(text) {
  state.loadingCount++;
  $('loadingText').textContent = text || 'Please wait...';
  $('loadingOverlay').classList.remove('hidden');
}
function hideLoading() {
  state.loadingCount = Math.max(0, state.loadingCount - 1);
  if (state.loadingCount === 0) $('loadingOverlay').classList.add('hidden');
}

function setLoginMsg(text, isError) {
  var el = $('loginMsg');
  if (!el) return;
  el.textContent = text || '';
  el.className = 'msg' + (isError ? ' error' : '');
}

/* ------------------------------ config / views ------------------------------ */
function loadCfg() {
  var file = (typeof window !== 'undefined' && window.FREIGHT_CONFIG) || {};
  var ls = {};
  try { ls = JSON.parse(localStorage.getItem(LS_CFG) || '{}') || {}; } catch (e) { ls = {}; }
  return {
    url: String(file.url || '').trim().replace(/\/+$/, '') || String(ls.url || '').trim().replace(/\/+$/, ''),
    key: String(file.key || '').trim() || String(ls.key || '').trim()
  };
}
function saveCfg(url, key) {
  try { localStorage.setItem(LS_CFG, JSON.stringify({ url: url, key: key })); } catch (e) {}
}

function showView(name) {
  var map = { setup: 'setupView', login: 'loginView', app: 'appView' };
  Object.keys(map).forEach(function (k) {
    var el = $(map[k]);
    if (el) el.classList.toggle('hidden', k !== name);
  });
}

function switchTab(name) {
  if (name === 'upload' && !state.isAdmin) name = 'report';
  document.querySelectorAll('.tab-btn').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === name);
  });
  ['report', 'upload', 'months'].forEach(function (t) {
    var el = $('tab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (el) el.classList.toggle('hidden', t !== name);
  });
}

/* ------------------------------ auth ------------------------------ */
async function boot() {
  bindCoreEvents();
  if (typeof bindAdminEvents === 'function') bindAdminEvents();
  var cfg = loadCfg();
  if (!cfg.url || !cfg.key) { showView('setup'); return; }
  startSupabase(cfg);
}

async function startSupabase(cfg) {
  if (typeof supabase === 'undefined' || !supabase || typeof supabase.createClient !== 'function') {
    setLoginMsg('Supabase library load nahi hui — internet connection check karke page reload karein', true);
    showView('login');
    return;
  }
  try {
    state.sb = supabase.createClient(cfg.url, cfg.key);
  } catch (e) {
    setLoginMsg('Supabase config galat hai: ' + e.message, true);
    showView('login');
    return;
  }
  state.sb.auth.onAuthStateChange(function (event) {
    if (event === 'SIGNED_OUT') showView('login');
  });
  try {
    var res = await state.sb.auth.getSession();
    var session = res && res.data ? res.data.session : null;
    if (session) await onLoggedIn(session);
    else showView('login');
  } catch (e) {
    setLoginMsg('Supabase se connection nahi bana: ' + (e && e.message ? e.message : e), true);
    showView('login');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  setLoginMsg('');
  var email = $('loginEmail').value.trim(), password = $('loginPassword').value;
  var btn = $('loginBtn');
  if (!email || !password) { setLoginMsg('Email aur password dono likhein', true); return; }
  if (!state.sb) { setLoginMsg('Supabase se connection nahi bana — page reload karein ya "Supabase connection setup" check karein', true); return; }
  btn.disabled = true;
  var oldText = btn.textContent;
  btn.textContent = 'Login ho raha hai...';
  try {
    var res = await state.sb.auth.signInWithPassword({ email: email, password: password });
    if (res.error) throw res.error;
    $('loginPassword').value = '';
    await onLoggedIn(res.data.session);
  } catch (err) {
    setLoginMsg(friendlyAuthError(err), true);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

function friendlyAuthError(err) {
  var m = (err && err.message) ? err.message : String(err);
  if (/invalid login credentials/i.test(m)) return 'Email ya password galat hai';
  if (/email not confirmed/i.test(m)) return 'Email confirm nahi hua — Supabase Dashboard > Authentication > Users me user confirm karein';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Supabase se connection nahi bana — internet aur URL/key check karein';
  return m;
}

async function onLoggedIn(session) {
  state.session = session;
  state.userId = session.user.id;
  showLoading('Profile check...');
  var prof;
  try {
    prof = await state.sb.from('app_users')
      .select('user_id,email,role,is_active')
      .eq('user_id', state.userId)
      .maybeSingle();
  } catch (e) {
    hideLoading();
    setLoginMsg('Profile check fail: ' + e.message, true);
    showView('login');
    return;
  }
  hideLoading();

  if (prof.error) { setLoginMsg('Profile check fail: ' + prof.error.message, true); showView('login'); return; }
  if (!prof.data || !prof.data.is_active) {
    try { await state.sb.auth.signOut(); } catch (e2) {}
    setLoginMsg('Is account ko access nahi hai. Admin se apna email add karwayein.', true);
    showView('login');
    return;
  }

  state.profile = prof.data;
  state.isAdmin = prof.data.role === 'admin';
  $('userChip').textContent = (prof.data.email || session.user.email || '') + (state.isAdmin ? ' \u00B7 Admin' : ' \u00B7 Staff');
  document.querySelectorAll('.admin-only').forEach(function (el) { el.classList.toggle('hidden', !state.isAdmin); });
  showView('app');
  switchTab('report');
  await reloadAll();
}

async function handleLogout() {
  try { await state.sb.auth.signOut(); } catch (e) {}
  state.registers = []; state.itemsByReg = new Map(); state.filtered = [];
  state.batches = []; state.templates = []; state.parsedUpload = null; state.columns = [];
  showView('login');
}

function handleSetupSave(e) {
  e.preventDefault();
  var url = $('setupUrl').value.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  var key = $('setupKey').value.trim();
  var msg = $('setupMsg');
  if (url === '' || key === '') { msg.textContent = 'Dono cheezein paste karein'; msg.className = 'msg error'; return; }
  saveCfg(url, key);
  location.reload();
}

/* ------------------------------ data load ------------------------------ */
async function fetchPaged(table, select, orderCol) {
  var pageSize = 1000, out = [], from = 0;
  for (;;) {
    var res = await state.sb.from(table).select(select).order(orderCol, { ascending: true }).range(from, from + pageSize - 1);
    if (res.error) throw res.error;
    var chunk = res.data || [];
    for (var i = 0; i < chunk.length; i++) out.push(chunk[i]);
    if (chunk.length < pageSize) break;
    from += pageSize;
    if (out.length >= 100000) break;
  }
  return out;
}

async function reloadAll() {
  showLoading('Data load ho raha hai...');
  try {
    var results = await Promise.all([
      state.sb.from('freight_column_registry')
        .select('column_key,label,data_type,group_name,sort_order,is_default_visible')
        .order('sort_order', { ascending: true }),
      state.sb.from('freight_charge_codes')
        .select('category,code,label,sort_order,is_active')
        .order('sort_order', { ascending: true }),
      state.sb.from('freight_import_batches')
        .select('id,file_name,dvsn,period_from,period_to,paid_type,data_basis,rows_imported,rows_skipped,charge_rows,computed_basic_freight,computed_final_freight,reported_final_freight,status,warnings,imported_at')
        .eq('status', 'imported')
        .order('period_from', { ascending: false }),
      fetchPaged('v_freight_registers', VIEW_COLS, 'id'),
      fetchPaged('freight_charge_items', 'id,register_id,category,charge_code,amount', 'id'),
      state.sb.from('freight_report_templates')
        .select('id,name,columns,filters,is_shared,created_by,updated_at')
        .order('updated_at', { ascending: false })
    ]);
    for (var i = 0; i < results.length; i++) {
      if (results[i] && results[i].error) throw results[i].error;
    }
    state.registry = results[0].data || [];
    state.codes = results[1].data || [];
    state.batches = results[2].data || [];
    state.registers = results[3] || [];
    state.itemsByReg = groupItems(results[4] || []);
    state.templates = results[5].data || [];
    colMapCache.stamp = '';

    initColumns();
    populateFilterOptions();
    sanitizeFilters();
    syncFilterInputs();
    applyFilters();
    renderBatches();
  } catch (err) {
    showToast('Data load fail: ' + (err && err.message ? err.message : err), 'error');
  } finally {
    hideLoading();
  }
}

function groupItems(items) {
  var map = new Map();
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var m = map.get(it.register_id);
    if (!m) { m = new Map(); map.set(it.register_id, m); }
    m.set(it.category + '|' + it.charge_code, Number(it.amount) || 0);
  }
  return map;
}

function getChargeAmount(reg, cat, code) {
  var m = state.itemsByReg.get(reg.id);
  if (!m) return 0;
  return m.get(cat + '|' + code) || 0;
}

/* ------------------------------ columns ------------------------------ */
function registryColumns() {
  return state.registry.map(function (r) {
    return {
      key: r.column_key, label: r.label, type: r.data_type, group: r.group_name || 'Other',
      order: r.sort_order || 500, isDefault: !!r.is_default_visible, charge: false
    };
  });
}

function chargeColumns() {
  return state.codes.map(function (c) {
    var isRebate = c.category === 'rebate';
    var label = (c.label && c.label !== c.code) ? (c.label + ' (' + c.code + ')') : c.code;
    return {
      key: 'charge:' + c.category + ':' + c.code, label: label, type: 'currency',
      group: isRebate ? 'Rebates' : 'Other Charges', order: 1000 + (c.sort_order || 500),
      isDefault: false, charge: true, cat: c.category, code: c.code, isNew: c.is_active === false
    };
  });
}

function getAvailableColumns() {
  var reg = registryColumns();
  var chg = chargeColumns();
  reg.sort(function (a, b) { return a.order - b.order; });
  chg.sort(function (a, b) { return a.order - b.order || a.label.localeCompare(b.label); });
  return reg.concat(chg);
}

var colMapCache = { stamp: '', map: {} };
function getColMap() {
  var stamp = state.registry.length + '|' + state.codes.length + '|' + state.codes.map(function (c) { return c.code + (c.is_active ? '1' : '0'); }).join(',');
  if (colMapCache.stamp !== stamp) {
    var m = {};
    getAvailableColumns().forEach(function (c) { m[c.key] = c; });
    colMapCache = { stamp: stamp, map: m };
  }
  return colMapCache.map;
}
function colDef(key) { return getColMap()[key] || null; }

function defaultColumns() {
  return registryColumns().filter(function (c) { return c.isDefault; })
    .sort(function (a, b) { return a.order - b.order; })
    .map(function (c) { return c.key; });
}

function initColumns() {
  var avail = getColMap();
  var saved = [];
  try { saved = JSON.parse(localStorage.getItem(LS_COLS) || 'null') || []; } catch (e) { saved = []; }
  if (!Array.isArray(saved)) saved = [];
  var cols = saved.filter(function (k) { return !!avail[k]; });
  state.columns = cols.length ? cols : defaultColumns();
}
function saveColumns() {
  try { localStorage.setItem(LS_COLS, JSON.stringify(state.columns)); } catch (e) {}
}

/* ------------------------------ filters ------------------------------ */
function uniqueSorted(arr) {
  var seen = {}, out = [];
  (arr || []).forEach(function (v) {
    if (v === null || v === undefined || String(v) === '') return;
    var s = String(v);
    if (!seen[s]) { seen[s] = 1; out.push(s); }
  });
  out.sort(function (a, b) { return a.localeCompare(b, 'en', { numeric: true }); });
  return out;
}

function fillSelect(sel, options, allLabel) {
  if (!sel) return;
  var html = '<option value="">' + esc(allLabel) + '</option>';
  options.forEach(function (o) { html += '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>'; });
  sel.innerHTML = html;
}
function fillDatalist(dl, values) {
  if (!dl) return;
  dl.innerHTML = values.map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join('');
}
function simpleOpt(v) { return { value: v, label: v }; }

function populateFilterOptions() {
  var regs = state.registers;
  var periods = uniqueSorted(regs.map(function (r) { return r.period_from; })).reverse();
  fillSelect($('fPeriod'), periods.map(function (p) { return { value: p, label: monthLabel(p) }; }), 'All months');
  fillSelect($('fDvsn'), uniqueSorted(regs.map(function (r) { return r.dvsn; })).map(simpleOpt), 'All divisions');
  fillSelect($('fCommodity'), uniqueSorted(regs.map(function (r) { return r.commodity_name; })).map(simpleOpt), 'All commodities');
  fillSelect($('fConsignee'), uniqueSorted(regs.map(function (r) { return r.consignee_code; })).map(simpleOpt), 'All consignees');
  fillSelect($('fPaymentMode'), uniqueSorted(regs.map(function (r) { return r.payment_mode; })).map(simpleOpt), 'All modes');
  fillDatalist($('dlStationFrom'), uniqueSorted(regs.map(function (r) { return r.station_from; })));
  fillDatalist($('dlStationTo'), uniqueSorted(regs.map(function (r) { return r.station_to; })));
}

function sanitizeFilters() {
  var f = state.filters;
  function hasOption(id, val) {
    var opts = $(id).options;
    for (var i = 0; i < opts.length; i++) if (opts[i].value === val) return true;
    return false;
  }
  if (f.period && !hasOption('fPeriod', f.period)) f.period = '';
  if (f.dvsn && !hasOption('fDvsn', f.dvsn)) f.dvsn = '';
  if (f.commodity && !hasOption('fCommodity', f.commodity)) f.commodity = '';
  if (f.consignee && !hasOption('fConsignee', f.consignee)) f.consignee = '';
  if (f.paymentMode && !hasOption('fPaymentMode', f.paymentMode)) f.paymentMode = '';
}

function syncFilterInputs() {
  FILTER_BINDINGS.forEach(function (b) {
    var el = $(b[1]);
    if (el) el.value = state.filters[b[0]] == null ? '' : state.filters[b[0]];
  });
}

function loadSavedFilters() {
  try {
    var s = JSON.parse(localStorage.getItem(LS_FILTERS) || 'null');
    if (s && typeof s === 'object') state.filters = Object.assign({}, EMPTY_FILTERS, s);
  } catch (e) {}
  var clean = {};
  Object.keys(EMPTY_FILTERS).forEach(function (k) {
    clean[k] = state.filters[k] == null ? '' : String(state.filters[k]);
  });
  state.filters = clean;
}
function saveFilters() {
  try { localStorage.setItem(LS_FILTERS, JSON.stringify(state.filters)); } catch (e) {}
}

function applyFilters() {
  var f = state.filters;
  var q = String(f.search || '').trim().toLowerCase();
  var from = f.dateFrom || '', to = f.dateTo || '';
  var sf = String(f.stationFrom || '').trim().toUpperCase();
  var st = String(f.stationTo || '').trim().toUpperCase();
  var minF = f.minFinal === '' ? null : Number(f.minFinal);
  var maxF = f.maxFinal === '' ? null : Number(f.maxFinal);
  var regs = state.registers, out = [];
  for (var i = 0; i < regs.length; i++) {
    var r = regs[i];
    if (f.period && r.period_from !== f.period) continue;
    if (f.dvsn && r.dvsn !== f.dvsn) continue;
    if (from && r.rr_date < from) continue;
    if (to && r.rr_date > to) continue;
    if (sf && String(r.station_from || '').toUpperCase().indexOf(sf) < 0) continue;
    if (st && String(r.station_to || '').toUpperCase().indexOf(st) < 0) continue;
    if (f.commodity && r.commodity_name !== f.commodity) continue;
    if (f.consignee && r.consignee_code !== f.consignee) continue;
    if (f.paymentMode && r.payment_mode !== f.paymentMode) continue;
    if (minF !== null && isFinite(minF) && (Number(r.final_freight) || 0) < minF) continue;
    if (maxF !== null && isFinite(maxF) && (Number(r.final_freight) || 0) > maxF) continue;
    if (q) {
      var hay = [r.rr_number, r.commodity_name, r.consignee_code, r.consignor_code,
                 r.station_from, r.station_to, r.invoice_no, r.epayment_id].join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) continue;
    }
    out.push(r);
  }
  state.filtered = out;
  state.page = 1;
  saveFilters();
  renderSummary();
  renderTable();
}

/* ------------------------------ summary ------------------------------ */
function summarize(rows) {
  var s = { rows: rows.length, weight: 0, basic: 0, other: 0, rebate: 0, total: 0, gst: 0, final: 0 };
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    s.weight += Number(r.weight_actual_t) || 0;
    s.basic += Number(r.basic_freight) || 0;
    s.other += Number(r.other_charge_total) || 0;
    s.rebate += Number(r.rebate_total) || 0;
    s.total += Number(r.total_freight) || 0;
    s.gst += Number(r.gst_total) || 0;
    s.final += Number(r.final_freight) || 0;
  }
  return s;
}

function renderSummary() {
  var s = summarize(state.filtered);
  var cards = [
    ['Records', fmtInt(s.rows), 'filter me'],
    ['Weight (T)', fmtNum(s.weight), 'actual'],
    ['Basic Freight', fmtINR(s.basic), ''],
    ['Other Charges', fmtINR(s.other), ''],
    ['Rebate', fmtINR(s.rebate), ''],
    ['Total Freight', fmtINR(s.total), ''],
    ['GST', fmtINR(s.gst), ''],
    ['Final Freight', fmtINR(s.final), '']
  ];
  $('summaryCards').innerHTML = cards.map(function (c) {
    return '<div class="card stat"><div class="stat-label">' + esc(c[0]) + '</div>' +
           '<div class="stat-value">' + esc(c[1]) + '</div>' +
           '<div class="stat-sub">' + esc(c[2]) + '</div></div>';
  }).join('');
  $('rowCountLabel').textContent = fmtInt(s.rows) + ' records';
}

/* ------------------------------ table ------------------------------ */
function getCellValue(reg, col) {
  if (!col) return null;
  if (col.charge) return getChargeAmount(reg, col.cat, col.code);
  return reg[col.key];
}

function formatDisplay(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'currency') return fmtINR(value);
  if (type === 'number') return fmtNum(value);
  if (type === 'integer') return fmtInt(value);
  if (type === 'date') return isoToDmy(value);
  if (type === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function rowComparator() {
  var sortKey = state.sort.key;
  var dir = state.sort.dir === 'asc' ? 1 : -1;
  var col = colDef(sortKey);
  var type = col ? col.type : 'text';

  function tie(a, b) {
    if (a.rr_date !== b.rr_date) return a.rr_date < b.rr_date ? 1 : -1;
    var c = String(a.rr_number).localeCompare(String(b.rr_number));
    if (c) return c;
    return (Number(a.id) || 0) - (Number(b.id) || 0);
  }

  return function (a, b) {
    var va = col ? getCellValue(a, col) : a[sortKey];
    var vb = col ? getCellValue(b, col) : b[sortKey];
    var aEmpty = (va === null || va === undefined || va === '');
    var bEmpty = (vb === null || vb === undefined || vb === '');
    if (aEmpty && bEmpty) return tie(a, b);
    if (aEmpty) return 1;
    if (bEmpty) return -1;
    var d;
    if (type === 'currency' || type === 'number' || type === 'integer') d = (Number(va) || 0) - (Number(vb) || 0);
    else if (type === 'date') d = (String(va) < String(vb)) ? -1 : (String(va) > String(vb) ? 1 : 0);
    else if (type === 'boolean') d = (va ? 1 : 0) - (vb ? 1 : 0);
    else d = String(va).localeCompare(String(vb), 'en', { numeric: true });
    if (d) return d * dir;
    return tie(a, b);
  };
}

function renderTable() {
  var cols = state.columns.map(colDef).filter(Boolean);
  var rows = state.filtered.slice();
  rows.sort(rowComparator());
  state._sorted = rows;

  var total = rows.length;
  var pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (state.page > pages) state.page = pages;
  if (state.page < 1) state.page = 1;
  var start = (state.page - 1) * PAGE_SIZE;
  var pageRows = rows.slice(start, start + PAGE_SIZE);

  var hasData = total > 0 && cols.length > 0;
  $('tableWrap').classList.toggle('hidden', !hasData);
  $('emptyState').classList.toggle('hidden', hasData);

  if (!hasData) {
    $('emptyState').innerHTML = !cols.length
      ? '<h3>Koi column select nahi hai</h3><p>"Columns" button se columns choose karein.</p>'
      : (state.registers.length
          ? '<h3>Koi row nahi mili</h3><p>Filters change karein ya "Reset filters" dabayein.</p>'
          : '<h3>Abhi koi data import nahi hua</h3><p>Admin "Upload" tab se monthly CSV import karega, phir yahan report dikhegi.</p>');
    $('tableHead').innerHTML = '';
    $('tableBody').innerHTML = '';
    $('tableFoot').innerHTML = '';
    $('pagerInfo').textContent = '0 records';
    $('pageLabel').textContent = '';
    $('btnPrevPage').disabled = true;
    $('btnNextPage').disabled = true;
    return;
  }

  /* head */
  var headHtml = '<tr>';
  cols.forEach(function (c) {
    var sorted = state.sort.key === c.key;
    headHtml += '<th data-sort="' + esc(c.key) + '" class="' + (isNumType(c.type) ? 'num ' : '') + (sorted ? 'sorted' : '') + '">' +
                esc(c.label) + (sorted ? '<span class="sort-mark">' + (state.sort.dir === 'asc' ? '\u25B2' : '\u25BC') + '</span>' : '') + '</th>';
  });
  headHtml += '</tr>';
  $('tableHead').innerHTML = headHtml;

  /* body (ek page) */
  var bodyParts = [];
  pageRows.forEach(function (r) {
    bodyParts.push('<tr>');
    cols.forEach(function (c) {
      var raw = getCellValue(r, c);
      var cls = isNumType(c.type) ? 'num' : (c.type === 'boolean' ? 'center' : '');
      bodyParts.push('<td class="' + cls + '">' + esc(formatDisplay(raw, c.type)) + '</td>');
    });
    bodyParts.push('</tr>');
  });
  $('tableBody').innerHTML = bodyParts.join('');

  /* foot totals — sirf display; export flat rehta hai (pivot-friendly) */
  var labelIdx = -1;
  for (var li = 0; li < cols.length; li++) { if (!isNumType(cols[li].type)) { labelIdx = li; break; } }
  var footParts = [];
  if (labelIdx < 0) footParts.push('<td class="foot-label">Total \u00B7 ' + fmtInt(total) + ' rows</td>');
  cols.forEach(function (c, idx) {
    if (isNumType(c.type)) {
      var sum = 0;
      for (var i = 0; i < rows.length; i++) sum += Number(getCellValue(rows[i], c)) || 0;
      footParts.push('<td class="num foot-num">' + esc(c.type === 'integer' ? fmtInt(sum) : (c.type === 'currency' ? fmtINR(sum) : fmtNum(sum))) + '</td>');
    } else if (idx === labelIdx) {
      footParts.push('<td class="foot-label">Total \u00B7 ' + fmtInt(total) + ' rows</td>');
    } else {
      footParts.push('<td></td>');
    }
  });
  $('tableFoot').innerHTML = '<tr>' + footParts.join('') + '</tr>';

  /* pager */
  $('pagerInfo').textContent = 'Showing ' + fmtInt(start + 1) + '\u2013' + fmtInt(Math.min(start + PAGE_SIZE, total)) + ' of ' + fmtInt(total);
  $('pageLabel').textContent = 'Page ' + state.page + ' / ' + pages;
  $('btnPrevPage').disabled = state.page <= 1;
  $('btnNextPage').disabled = state.page >= pages;
}

/* ------------------------------ exports ------------------------------ */
function ensureExportable() {
  if (!state.filtered.length || !state.columns.length) {
    showToast('Export ke liye koi row nahi hai', 'error');
    return false;
  }
  return true;
}
function exportCols() { return state.columns.map(colDef).filter(Boolean); }
function sortedFiltered() {
  var arr = state.filtered.slice();
  arr.sort(rowComparator());
  return arr;
}

function exportBaseName() {
  var rows = state.filtered, periods = {};
  rows.forEach(function (r) { periods[r.period_from] = 1; });
  var keys = Object.keys(periods).sort();
  var tag = 'report';
  if (keys.length === 1) tag = keys[0].slice(0, 7);
  else if (keys.length > 1) tag = keys[0].slice(0, 7) + '_to_' + keys[keys.length - 1].slice(0, 7);
  var d = new Date();
  var day = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  return 'freight_' + tag + '_' + day;
}

function downloadBlob(blob, filename) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function csvEscape(v) {
  var s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function csvExportValue(r, c) {
  var v = getCellValue(r, c);
  if (c.type === 'currency' || c.type === 'number') return (Number(v) || 0).toFixed(2);
  if (c.type === 'integer') return String(Math.round(Number(v) || 0));
  if (c.type === 'boolean') return (v === null || v === undefined) ? '' : (v ? 'Yes' : 'No');
  if (c.type === 'date') return v ? isoToDmy(v) : '';
  return (v === null || v === undefined) ? '' : String(v);
}

function exportCsv() {
  if (!ensureExportable()) return;
  var cols = exportCols(), rows = sortedFiltered(), lines = [];
  lines.push(cols.map(function (c) { return csvEscape(c.label); }).join(','));
  rows.forEach(function (r) {
    lines.push(cols.map(function (c) { return csvEscape(csvExportValue(r, c)); }).join(','));
  });
  downloadBlob(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), exportBaseName() + '.csv');
  showToast('CSV download ho gaya', 'ok');
}

function excelExportValue(r, c) {
  var v = getCellValue(r, c);
  if (c.type === 'currency' || c.type === 'number' || c.type === 'integer') return Number(v) || 0;
  if (c.type === 'boolean') return (v === null || v === undefined) ? '' : (v ? 'Yes' : 'No');
  if (c.type === 'date') return v ? new Date(String(v).slice(0, 10) + 'T00:00:00') : '';
  return (v === null || v === undefined) ? '' : String(v);
}

function exportExcel() {
  if (!ensureExportable()) return;
  if (typeof XLSX === 'undefined') {
    showToast('Excel library load nahi hui — internet check karke page reload karein', 'error');
    return;
  }
  try {
    var cols = exportCols(), rows = sortedFiltered();
    var aoa = [cols.map(function (c) { return c.label; })];
    rows.forEach(function (r) { aoa.push(cols.map(function (c) { return excelExportValue(r, c); })); });

    var ws = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
    var range = XLSX.utils.decode_range(ws['!ref']);
    for (var R = 1; R <= range.e.r; R++) {
      for (var C = 0; C <= range.e.c; C++) {
        var cell = ws[XLSX.utils.encode_cell({ r: R, c: C })];
        if (!cell) continue;
        var t = cols[C].type;
        if (t === 'currency') cell.z = '"\u20B9"#,##0.00';
        else if (t === 'number') cell.z = '#,##0.00';
        else if (t === 'integer') cell.z = '#,##0';
        else if (t === 'date') cell.z = 'dd-mm-yyyy';
      }
    }

    /* column widths */
    ws['!cols'] = cols.map(function (c) {
      var w = c.label.length + 2;
      var lim = Math.min(rows.length, 150);
      for (var i = 0; i < lim; i++) {
        var s = csvExportValue(rows[i], c);
        if (s.length > w) w = s.length;
      }
      return { wch: Math.max(11, Math.min(48, w)) };
    });

    /* auto-filter (pivot-friendly flat table, row 1 = headers) */
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: cols.length - 1 } }) };

    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Report');
    XLSX.writeFile(wb, exportBaseName() + '.xlsx', { cellDates: true, compression: true });
    showToast('Excel download ho gaya (' + fmtInt(rows.length) + ' rows)', 'ok');
  } catch (err) {
    showToast('Excel export fail: ' + (err && err.message ? err.message : err), 'error');
  }
}

function describeFilters() {
  var f = state.filters, parts = [];
  if (f.period) parts.push('Month: ' + monthLabel(f.period));
  if (f.dvsn) parts.push('Division: ' + f.dvsn);
  if (f.dateFrom || f.dateTo) parts.push('RR Date: ' + (f.dateFrom ? isoToDmy(f.dateFrom) : 'start') + ' to ' + (f.dateTo ? isoToDmy(f.dateTo) : 'end'));
  if (f.stationFrom) parts.push('From: ' + f.stationFrom);
  if (f.stationTo) parts.push('To: ' + f.stationTo);
  if (f.commodity) parts.push('Commodity: ' + f.commodity);
  if (f.consignee) parts.push('Consignee: ' + f.consignee);
  if (f.paymentMode) parts.push('Payment: ' + f.paymentMode);
  if (f.minFinal !== '' || f.maxFinal !== '') parts.push('Final Freight: ' + (f.minFinal || '0') + ' - ' + (f.maxFinal || 'max'));
  if (f.search) parts.push('Search: ' + f.search);
  return parts.length ? parts.join('  |  ') : 'None (all records)';
}

function exportPdf() {
  if (!ensureExportable()) return;
  try {
    var cols = exportCols(), rows = sortedFiltered();
    var pageSize = cols.length > 14 ? 'A3' : 'A4';
    var fs = cols.length > 28 ? 6 : cols.length > 22 ? 6.5 : cols.length > 16 ? 7.5 : cols.length > 10 ? 8.5 : 9.5;
    $('pageStyle').textContent = '@page { size: ' + pageSize + ' landscape; margin: 7mm; }';

    var divs = uniqueSorted(rows.map(function (r) { return r.dvsn; }));
    var periods = uniqueSorted(rows.map(function (r) { return r.period_from; }));
    var periodText = periods.length === 1
      ? monthLabel(periods[0])
      : (monthLabel(periods[0]) + ' to ' + monthLabel(periods[periods.length - 1]));

    var html = '<div class="p-head">' +
      '<div class="p-title">Outward Freight Register</div>' +
      '<div class="p-meta"><strong>Division:</strong> ' + esc(divs.join(', ')) +
        ' &nbsp;|&nbsp; <strong>Period:</strong> ' + esc(periodText) +
        ' &nbsp;|&nbsp; <strong>Records:</strong> ' + fmtInt(rows.length) + '</div>' +
      '<div class="p-meta"><strong>Filters:</strong> ' + esc(describeFilters()) + '</div>' +
      '<div class="p-meta"><strong>Generated:</strong> ' + esc(dtTime(new Date().toISOString())) + '</div>' +
      '</div>';

    html += '<table class="p-table" style="font-size:' + fs + 'px"><thead><tr>';
    cols.forEach(function (c) {
      html += '<th class="' + (isNumType(c.type) ? 'num' : '') + '">' + esc(c.label) + '</th>';
    });
    html += '</tr></thead><tbody>';
    rows.forEach(function (r) {
      html += '<tr>';
      cols.forEach(function (c) {
        html += '<td class="' + (isNumType(c.type) ? 'num' : '') + '">' + esc(formatDisplay(getCellValue(r, c), c.type)) + '</td>';
      });
      html += '</tr>';
    });

    /* totals row */
    var labelIdx = -1;
    for (var li = 0; li < cols.length; li++) { if (!isNumType(cols[li].type)) { labelIdx = li; break; } }
    html += '<tr class="p-total">';
    if (labelIdx < 0) html += '<td>TOTAL</td>';
    cols.forEach(function (c, idx) {
      if (isNumType(c.type)) {
        var sum = 0;
        for (var i = 0; i < rows.length; i++) sum += Number(getCellValue(rows[i], c)) || 0;
        html += '<td class="num">' + esc(c.type === 'integer' ? fmtInt(sum) : (c.type === 'currency' ? fmtINR(sum) : fmtNum(sum))) + '</td>';
      } else if (idx === labelIdx) {
        html += '<td>TOTAL (' + fmtInt(rows.length) + ')</td>';
      } else html += '<td></td>';
    });
    html += '</tr></tbody></table>';

    $('printArea').innerHTML = html;
    document.title = exportBaseName();
    document.body.classList.add('printing');
    setTimeout(function () { window.print(); }, 80);
  } catch (err) {
    showToast('PDF export fail: ' + (err && err.message ? err.message : err), 'error');
  }
}

/* ------------------------------ events ------------------------------ */
function bindCoreEvents() {
  $('loginForm').addEventListener('submit', handleLogin);
  $('setupForm').addEventListener('submit', handleSetupSave);
  $('btnLogout').addEventListener('click', handleLogout);
  $('btnLinkSetup').addEventListener('click', function () {
    var cfg = loadCfg();
    $('setupUrl').value = cfg.url || '';
    $('setupKey').value = cfg.key || '';
    $('setupMsg').textContent = '';
    showView('setup');
  });
  $('btnSetupBack').addEventListener('click', function () { showView('login'); });

  document.querySelectorAll('.tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
  });

  FILTER_BINDINGS.forEach(function (b) {
    var el = $(b[1]);
    if (!el) return;
    var handler = function () { state.filters[b[0]] = el.value; applyFilters(); };
    el.addEventListener('input', handler);
    el.addEventListener('change', handler);
  });

  $('btnResetFilters').addEventListener('click', function () {
    state.filters = Object.assign({}, EMPTY_FILTERS);
    syncFilterInputs();
    applyFilters();
  });

  $('tableHead').addEventListener('click', function (e) {
    var th = e.target && e.target.closest ? e.target.closest('th[data-sort]') : null;
    if (!th) return;
    var key = th.getAttribute('data-sort');
    if (state.sort.key === key) state.sort.dir = state.sort.dir === 'asc' ? 'desc' : 'asc';
    else {
      var c = colDef(key);
      state.sort = { key: key, dir: (c && (isNumType(c.type) || c.type === 'date' || c.type === 'boolean')) ? 'desc' : 'asc' };
    }
    state.page = 1;
    renderTable();
  });

  $('btnPrevPage').addEventListener('click', function () { if (state.page > 1) { state.page--; renderTable(); } });
  $('btnNextPage').addEventListener('click', function () { state.page++; renderTable(); });

  $('btnExportExcel').addEventListener('click', exportExcel);
  $('btnExportPdf').addEventListener('click', exportPdf);
  $('btnExportCsv').addEventListener('click', exportCsv);
  $('btnColumns').addEventListener('click', function () { if (typeof openColumnModal === 'function') openColumnModal(); });
  $('btnTemplates').addEventListener('click', function () { if (typeof openTemplateModal === 'function') openTemplateModal(); });

  document.querySelectorAll('.modal').forEach(function (m) {
    m.addEventListener('mousedown', function (e) { if (e.target === m) m.classList.add('hidden'); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal:not(.hidden)').forEach(function (m) { m.classList.add('hidden'); });
    }
  });
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('printing');
    document.title = APP_TITLE;
  });
}

function init() {
  loadSavedFilters();
  boot();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
