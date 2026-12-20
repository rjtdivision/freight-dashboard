'use strict';
/* ==========================================================================
 *  FREIGHT REGISTER DASHBOARD — app.js
 *  State, boot/login, data load, filters, summary, table, pagination, exports
 * ========================================================================== */

var APP_TITLE = 'Outward Freight Details - Rajkot Division';
var LS_CFG = 'freight_cfg_v1';
var LS_COLS = 'freight_columns_v1';
var LS_FILTERS = 'freight_filters_v1';
var PAGE_SIZE = 100;
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var EMPTY_FILTERS = {
  fy: '', period: '', dateFrom: '', dateTo: '', stationFrom: '', stationTo: '',
  commodity: '', consignee: '', paymentMode: '', search: ''
};
var MULTI_FILTERS = ['fy', 'period', 'commodity', 'consignee', 'paymentMode'];
function isMultiFilter(k) { return MULTI_FILTERS.indexOf(k) >= 0; }
/* filters: multi keys are arrays (empty = all); legacy single strings are converted */
function normalizeFilters(src) {
  var out = {};
  Object.keys(EMPTY_FILTERS).forEach(function (k) {
    var v = src && src[k] != null ? src[k] : '';
    if (isMultiFilter(k)) {
      var arr = Array.isArray(v) ? v : (v === '' ? [] : [v]);
      out[k] = arr.map(String).filter(function (x) { return x !== ''; });
    } else {
      out[k] = Array.isArray(v) ? '' : String(v);
    }
  });
  return out;
}

var FILTER_BINDINGS = [
  ['fy', 'fFY'], ['period', 'fPeriod'], ['dateFrom', 'fDateFrom'], ['dateTo', 'fDateTo'],
  ['stationFrom', 'fStationFrom'], ['stationTo', 'fStationTo'], ['commodity', 'fCommodity'],
  ['consignee', 'fConsignee'], ['paymentMode', 'fPaymentMode'],
  ['search', 'fSearch']
];
var SMART_SELECT_IDS = ['fStnTo', 'fStnComm', 'fFY', 'fDashFY', 'fPeriod', 'fCommodity', 'fConsignee', 'fPaymentMode', 'fDashMonth'];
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
  columns: [], filters: normalizeFilters(null),
  sort: { key: 'rr_date', dir: 'desc' }, page: 1, filtered: [], parsedUpload: null,
  users: [], colDraft: [], loadingCount: 0,
  dashMonth: [], dashFY: [], stn: null, searchCtx: null, searchPlan: null, _searchCtxStamp: ''
};

function $(id) { return document.getElementById(id); }

/* ------------------------------ smart (searchable) dropdown ------------------------------ */
var smartSelectRegistry = [];

function enhanceSmartSelect(sel) {
  if (!sel || sel._smart) return;
  sel._smart = true;
  var multi = !!sel.multiple;
  var wrap = document.createElement('div');
  wrap.className = 'smart-select';
  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  sel.classList.add('smart-native');
  sel.setAttribute('tabindex', '-1');
  sel.setAttribute('aria-hidden', 'true');

  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'smart-btn';
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  btn.innerHTML = '<span class="smart-value"></span><span class="smart-caret">\u25BE</span>';

  var panel = document.createElement('div');
  panel.className = 'smart-panel hidden';
  var search = document.createElement('input');
  search.type = 'text';
  search.className = 'smart-search';
  search.placeholder = 'Type to search...';
  search.setAttribute('autocomplete', 'off');
  search.setAttribute('spellcheck', 'false');
  search.setAttribute('aria-label', 'Search options');
  var list = document.createElement('div');
  list.className = 'smart-list';
  list.setAttribute('role', 'listbox');
  panel.appendChild(search);
  if (multi) {
    var actions = document.createElement('div');
    actions.className = 'smart-actions';
    actions.innerHTML = '<button type="button" data-act="all">Select all</button><button type="button" data-act="none">Clear</button><button type="button" data-act="done">Done</button>';
    panel.appendChild(actions);
    actions.addEventListener('mousedown', function (e) { e.preventDefault(); });
    actions.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!b) return;
      e.stopPropagation();
      var act = b.getAttribute('data-act');
      if (act === 'done') { close(); return; }
      if (act === 'all') matching().forEach(function (o) { o.selected = true; });
      if (act === 'none') options().forEach(function (o) { o.selected = false; });
      refreshLabel();
      renderList();
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  panel.appendChild(list);
  wrap.appendChild(btn);
  wrap.appendChild(panel);
  var activeIdx = -1;

  function options() { return Array.prototype.slice.call(sel.options || []); }
  function selectedOption() {
    var opts = options();
    for (var i = 0; i < opts.length; i++) if (opts[i].value === sel.value) return opts[i];
    return opts[0] || null;
  }
  function refreshLabel() {
    var valEl = btn.querySelector('.smart-value');
    if (multi) {
      var chosen = options().filter(function (op) { return op.selected && op.value !== ''; });
      var txt = !chosen.length ? (sel.getAttribute('data-all') || 'All')
        : (chosen.length === 1 ? chosen[0].textContent : chosen[0].textContent + ' +' + (chosen.length - 1));
      if (valEl) valEl.textContent = txt;
      btn.classList.toggle('has-sel', chosen.length > 0);
      return;
    }
    var o = selectedOption();
    if (valEl) valEl.textContent = o ? o.textContent : '';
  }
  function renderList() {
    var q = String(search.value || '').trim().toLowerCase();
    var opts = options().filter(function (o) {
      if (!q) return true;
      return String(o.textContent).toLowerCase().indexOf(q) >= 0 || String(o.value).toLowerCase().indexOf(q) >= 0;
    });
    activeIdx = -1;
    if (!opts.length) { list.innerHTML = '<div class="smart-empty">No options found</div>'; return; }
    list.innerHTML = opts.map(function (o) {
      var on = multi ? o.selected : (o.value === sel.value);
      var cls = 'smart-opt' + (multi ? ' multi' : '') + (on ? ' selected' : '');
      return '<div class="' + cls + '" role="option" aria-selected="' + (on ? 'true' : 'false') + '" data-val="' + esc(o.value) + '">' +
        (multi ? '<span class="chk"></span>' : '') + '<span class="opt-text">' + esc(o.textContent) + '</span></div>';
    }).join('');
  }
  function open() {
    closeAllSmart(wrap);
    wrap.classList.add('open');
    panel.classList.remove('hidden');
    btn.setAttribute('aria-expanded', 'true');
    search.value = '';
    renderList();
    setTimeout(function () { try { search.focus(); } catch (e) {} }, 0);
  }
  function close() {
    wrap.classList.remove('open');
    panel.classList.add('hidden');
    btn.setAttribute('aria-expanded', 'false');
  }
  function matching() {
    var q = String(search.value || '').trim().toLowerCase();
    return options().filter(function (o) {
      if (!q) return true;
      return String(o.textContent).toLowerCase().indexOf(q) >= 0 || String(o.value).toLowerCase().indexOf(q) >= 0;
    });
  }
  function pick(val) {
    if (multi) {
      options().forEach(function (o) { if (o.value === val) o.selected = !o.selected; });
      refreshLabel();
      var keep = list.scrollTop;
      renderList();
      list.scrollTop = keep;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    sel.value = val;
    refreshLabel();
    close();
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }

  btn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (wrap.classList.contains('open')) close(); else open();
  });
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', function (e) {
    var items = Array.prototype.slice.call(list.querySelectorAll('.smart-opt'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!items.length) return;
      activeIdx = e.key === 'ArrowDown' ? (activeIdx + 1) % items.length : (activeIdx - 1 + items.length) % items.length;
      items.forEach(function (it, k) { it.classList.toggle('active', k === activeIdx); });
      if (items[activeIdx].scrollIntoView) { try { items[activeIdx].scrollIntoView({ block: 'nearest' }); } catch (er) {} }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      var target = (activeIdx >= 0 && items[activeIdx]) ? items[activeIdx] : (items.length === 1 ? items[0] : null);
      if (target) pick(target.getAttribute('data-val'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      btn.focus();
    }
  });
  list.addEventListener('mousedown', function (e) { e.preventDefault(); });
  list.addEventListener('click', function (e) {
    e.stopPropagation();
    var opt = e.target && e.target.closest ? e.target.closest('.smart-opt') : null;
    if (opt) pick(opt.getAttribute('data-val'));
  });
  sel.addEventListener('change', refreshLabel);

  sel._smartRefresh = function () {
    refreshLabel();
    if (wrap.classList.contains('open')) renderList();
  };
  sel._smartClose = close;
  smartSelectRegistry.push(sel);
  refreshLabel();
}

function closeAllSmart(exceptWrap) {
  smartSelectRegistry.forEach(function (sel) {
    if (!sel._smartClose) return;
    var wrap = sel.closest ? sel.closest('.smart-select') : null;
    if (exceptWrap && wrap === exceptWrap) return;
    sel._smartClose();
  });
}
function syncSmartSelects() {
  smartSelectRegistry.forEach(function (sel) { if (sel._smartRefresh) sel._smartRefresh(); });
}
function initSmartSelects() {
  SMART_SELECT_IDS.forEach(function (id) { if ($(id)) enhanceSmartSelect($(id)); });
}

/* ------------------------------ formatting ------------------------------ */
var FMT_2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
var FMT_0 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

function fmtINR(v) { return '\u20B9' + FMT_2.format(Number(v) || 0); }
function fmtNum(v) { return FMT_2.format(Number(v) || 0); }
function fmtInt(v) { return FMT_0.format(Number(v) || 0); }
var FMT_1 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
function fmtWt(v) { return FMT_1.format(Number(v) || 0); }
function fmtRs0(v) { return '\u20B9' + FMT_0.format(Math.round(Number(v) || 0)); }
function fmtCr(v) { return FMT_2.format((Number(v) || 0) / 1e7) + ' Cr.'; }
/* money -> '<amount>' + '(x.xx Cr.)' (crore shown from 1 lakh upwards) */
function moneyHtml(v, block) {
  v = Number(v) || 0;
  var cr = Math.abs(v) >= 1e5 ? '<span class="cr' + (block === false ? ' cr-inline' : '') + '">(' + esc(fmtCr(v)) + ')</span>' : '';
  return '<span class="amt">' + esc(fmtRs0(v)) + '</span>' + cr;
}
function isNumType(t) { return t === 'currency' || t === 'number' || t === 'integer'; }

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}

/* Indian financial year (Apr-Mar): '2026-11-01' -> '2026-2027' */
function fyOf(iso) {
  if (!iso) return '';
  var y = parseInt(String(iso).slice(0, 4), 10), m = parseInt(String(iso).slice(5, 7), 10);
  if (!y || !m) return '';
  var s = m >= 4 ? y : y - 1;
  return s + '-' + (s + 1);
}
function fyLabel(fy) { return 'F.Y. ' + fy; }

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
  if ((name === 'upload' || name === 'months' || name === 'users') && !state.isAdmin) name = 'dashboard';
  document.querySelectorAll('.tab-btn').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === name);
  });
  ['dashboard', 'report', 'upload', 'months', 'users'].forEach(function (t) {
    var el = $('tab' + t.charAt(0).toUpperCase() + t.slice(1));
    if (el) el.classList.toggle('hidden', t !== name);
  });
  if (name === 'dashboard') renderDashboard();
  if (name === 'months' && typeof renderBatches === 'function') renderBatches();
  if (name === 'users' && typeof loadUsers === 'function') loadUsers();
}

/* ------------------------------ auth ------------------------------ */
async function boot() {
  bindCoreEvents();
  initSmartSelects();
  if (typeof bindAdminEvents === 'function') bindAdminEvents();
  var cfg = loadCfg();
  if (!cfg.url || !cfg.key) { showView('setup'); return; }
  startSupabase(cfg);
}

async function startSupabase(cfg) {
  if (typeof supabase === 'undefined' || !supabase || typeof supabase.createClient !== 'function') {
    setLoginMsg('Supabase library failed to load — check your internet connection and reload the page', true);
    showView('login');
    return;
  }
  try {
    state.sb = supabase.createClient(cfg.url, cfg.key);
  } catch (e) {
    setLoginMsg('Invalid Supabase configuration: ' + e.message, true);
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
    setLoginMsg('Could not connect to Supabase: ' + (e && e.message ? e.message : e), true);
    showView('login');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  setLoginMsg('');
  var email = $('loginEmail').value.trim(), password = $('loginPassword').value;
  var btn = $('loginBtn');
  if (!email || !password) { setLoginMsg('Please enter both email and password', true); return; }
  if (!state.sb) { setLoginMsg('Not connected to Supabase — reload the page and try again', true); return; }
  btn.disabled = true;
  var oldText = btn.textContent;
  btn.textContent = 'Signing in...';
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
  if (/invalid login credentials/i.test(m)) return 'Incorrect email or password';
  if (/email not confirmed/i.test(m)) return 'Email not confirmed — confirm the user in Supabase Dashboard > Authentication > Users';
  if (/failed to fetch|networkerror|load failed/i.test(m)) return 'Could not connect to Supabase — check your internet connection and URL/key';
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
    setLoginMsg('This account does not have access. Ask the admin to add your email.', true);
    showView('login');
    return;
  }

  state.profile = prof.data;
  state.isAdmin = prof.data.role === 'admin';
  $('userChip').textContent = (prof.data.email || session.user.email || '') + (state.isAdmin ? ' \u00B7 Admin' : ' \u00B7 Staff');
  document.querySelectorAll('.admin-only').forEach(function (el) { el.classList.toggle('hidden', !state.isAdmin); });
  showView('app');
  switchTab('dashboard');
  await reloadAll();
}

async function handleLogout() {
  try { await state.sb.auth.signOut(); } catch (e) {}
  state.registers = []; state.itemsByReg = new Map(); state.filtered = [];
  state.batches = []; state.templates = []; state.parsedUpload = null; state.columns = []; state.users = [];
  state.dashMonth = []; state.dashFY = []; state.searchCtx = null; state.searchPlan = null; state._searchCtxStamp = '';
  if ($('usersBody')) $('usersBody').innerHTML = '';
  if ($('userMsg')) { $('userMsg').textContent = ''; $('userMsg').className = 'msg'; }
  if ($('dashKpis')) $('dashKpis').innerHTML = '';
  if ($('dashInsights')) $('dashInsights').innerHTML = '';
  showView('login');
}

function handleSetupSave(e) {
  e.preventDefault();
  var url = $('setupUrl').value.trim().replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
  var key = $('setupKey').value.trim();
  var msg = $('setupMsg');
  if (url === '' || key === '') { msg.textContent = 'Please paste both fields'; msg.className = 'msg error'; return; }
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
  showLoading('Loading data...');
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
    state._searchCtxStamp = '';

    initColumns();
    populateFilterOptions();
    sanitizeFilters();
    syncFilterInputs();
    applyFilters();
    renderBatches();
    populateDashFilters();
    renderDashboard();
  } catch (err) {
    showToast('Failed to load data: ' + (err && err.message ? err.message : err), 'error');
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

function getMulti(sel) {
  var out = [];
  if (!sel) return out;
  for (var i = 0; i < sel.options.length; i++) {
    if (sel.options[i].selected && sel.options[i].value !== '') out.push(sel.options[i].value);
  }
  return out;
}
function setMulti(sel, vals) {
  if (!sel) return;
  vals = vals || [];
  for (var i = 0; i < sel.options.length; i++) sel.options[i].selected = vals.indexOf(sel.options[i].value) >= 0;
  if (sel._smartRefresh) sel._smartRefresh();
}
function fillSelect(sel, options, allLabel) {
  if (!sel) return;
  var html = '';
  if (sel.multiple) sel.setAttribute('data-all', allLabel);
  else html = '<option value="">' + esc(allLabel) + '</option>';
  options.forEach(function (o) { html += '<option value="' + esc(o.value) + '">' + esc(o.label) + '</option>'; });
  sel.innerHTML = html;
  if (sel._smartRefresh) sel._smartRefresh();
}
function fillDatalist(dl, values) {
  if (!dl) return;
  dl.innerHTML = values.map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join('');
}
function simpleOpt(v) { return { value: v, label: v }; }

function populateFilterOptions() {
  var regs = state.registers;
  var periods = uniqueSorted(regs.map(function (r) { return r.period_from; })).reverse();
  fillSelect($('fFY'), uniqueSorted(regs.map(function (r) { return fyOf(r.period_from); })).reverse().map(function (f) { return { value: f, label: fyLabel(f) }; }), 'All F.Y.');
  fillSelect($('fPeriod'), periods.map(function (p) { return { value: p, label: monthLabel(p) }; }), 'All months');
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
  [['fy', 'fFY'], ['period', 'fPeriod'], ['commodity', 'fCommodity'], ['consignee', 'fConsignee'], ['paymentMode', 'fPaymentMode']].forEach(function (p) {
    f[p[0]] = (f[p[0]] || []).filter(function (v) { return hasOption(p[1], v); });
  });
}

function syncFilterInputs() {
  FILTER_BINDINGS.forEach(function (b) {
    var el = $(b[1]);
    if (!el) return;
    if (isMultiFilter(b[0])) setMulti(el, state.filters[b[0]]);
    else el.value = state.filters[b[0]] == null ? '' : state.filters[b[0]];
  });
  syncSmartSelects();
}

function loadSavedFilters() {
  var s = null;
  try { s = JSON.parse(localStorage.getItem(LS_FILTERS) || 'null'); } catch (e) {}
  state.filters = normalizeFilters(s && typeof s === 'object' ? s : null);
}
function saveFilters() {
  try { localStorage.setItem(LS_FILTERS, JSON.stringify(state.filters)); } catch (e) {}
}

function getSearchContext() {
  var stamp = state.registers.length + ':' + (state.registers[0] ? state.registers[0].id : '');
  if (!state.searchCtx || state._searchCtxStamp !== stamp) {
    state.searchCtx = buildSearchContext(state.registers);
    state._searchCtxStamp = stamp;
  }
  return state.searchCtx;
}

function renderSearchPlan() {
  var el = $('searchPlan');
  if (!el) return;
  var plan = state.searchPlan;
  if (!plan || !plan.raw) {
    el.innerHTML = '';
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  if (!plan.conditions.length) {
    el.innerHTML = '<span class="muted small">Showing all RRs &mdash; type a station, commodity, month or amount.</span>';
    return;
  }
  el.innerHTML = '<span class="plan-prefix">Smart search:</span>' + plan.chips.map(function (c) {
    return '<span class="plan-chip">' + esc(c) + '</span>';
  }).join('');
}

function applyFilters() {
  var f = state.filters;
  var q = String(f.search || '').trim();
  var plan = q ? parseSmartQuery(q, getSearchContext()) : null;
  state.searchPlan = plan;
  var from = f.dateFrom || '', to = f.dateTo || '';
  var sf = String(f.stationFrom || '').trim().toUpperCase();
  var st = String(f.stationTo || '').trim().toUpperCase();
  var regs = state.registers, out = [];
  for (var i = 0; i < regs.length; i++) {
    var r = regs[i];
    if (f.fy.length && f.fy.indexOf(fyOf(r.period_from)) < 0) continue;
    if (f.period.length && f.period.indexOf(r.period_from) < 0) continue;
    if (from && r.rr_date < from) continue;
    if (to && r.rr_date > to) continue;
    if (sf && String(r.station_from || '').toUpperCase().indexOf(sf) < 0) continue;
    if (st && String(r.station_to || '').toUpperCase().indexOf(st) < 0) continue;
    if (f.commodity.length && f.commodity.indexOf(r.commodity_name) < 0) continue;
    if (f.consignee.length && f.consignee.indexOf(r.consignee_code) < 0) continue;
    if (f.paymentMode.length && f.paymentMode.indexOf(r.payment_mode) < 0) continue;
    if (plan && !matchesSmartQuery(r, plan)) continue;
    out.push(r);
  }
  state.filtered = out;
  state.page = 1;
  saveFilters();
  renderSummary();
  renderTable();
  renderSearchPlan();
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
    ['No. of RRs', fmtInt(s.rows), 'one row per RR'],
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
  $('rowCountLabel').textContent = 'No. of RRs: ' + fmtInt(s.rows);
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
      ? '<h3>No columns selected</h3><p>Choose columns using the "Columns" button.</p>'
      : (state.registers.length
          ? '<h3>No matching RRs</h3><p>Change the filters or click "Reset filters".</p>'
          : '<h3>No data imported yet</h3><p>The admin can import a monthly CSV from the "Upload CSV" tab; the report will then appear here.</p>');
    $('tableHead').innerHTML = '';
    $('tableBody').innerHTML = '';
    $('tableFoot').innerHTML = '';
    $('pagerInfo').textContent = '0 RRs';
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
  if (labelIdx < 0) footParts.push('<td class="foot-label">Total \u00B7 ' + fmtInt(total) + ' RRs</td>');
  cols.forEach(function (c, idx) {
    if (isNumType(c.type)) {
      var sum = 0;
      for (var i = 0; i < rows.length; i++) sum += Number(getCellValue(rows[i], c)) || 0;
      footParts.push('<td class="num foot-num">' + esc(c.type === 'integer' ? fmtInt(sum) : (c.type === 'currency' ? fmtINR(sum) : fmtNum(sum))) + '</td>');
    } else if (idx === labelIdx) {
      footParts.push('<td class="foot-label">Total \u00B7 ' + fmtInt(total) + ' RRs</td>');
    } else {
      footParts.push('<td></td>');
    }
  });
  $('tableFoot').innerHTML = '<tr>' + footParts.join('') + '</tr>';

  /* pager */
  $('pagerInfo').textContent = 'Showing ' + fmtInt(start + 1) + '\u2013' + fmtInt(Math.min(start + PAGE_SIZE, total)) + ' of ' + fmtInt(total) + ' RRs';
  $('pageLabel').textContent = 'Page ' + state.page + ' / ' + pages;
  $('btnPrevPage').disabled = state.page <= 1;
  $('btnNextPage').disabled = state.page >= pages;
}

/* ------------------------------ dashboard ------------------------------ */
var DASH_COLORS = ['#0a2540', '#06b6d4', '#0e7490', '#22d3ee', '#155e75', '#f59e0b', '#64748b', '#0ea5e9'];

function fmtINRShort(v) {
  v = Number(v) || 0;
  var sign = v < 0 ? '-' : '';
  v = Math.abs(v);
  if (v >= 1e7) return sign + '\u20B9' + (v / 1e7).toFixed(2) + ' Cr';
  if (v >= 1e5) return sign + '\u20B9' + (v / 1e5).toFixed(2) + ' L';
  if (v >= 1e3) return sign + '\u20B9' + (v / 1e3).toFixed(1) + ' K';
  return sign + fmtINR(v);
}

function sumBy(rows, keyFn, valFn) {
  var m = new Map();
  for (var i = 0; i < rows.length; i++) {
    var k = keyFn(rows[i]);
    k = (k === null || k === undefined || String(k).trim() === '') ? '(not set)' : String(k);
    var v = valFn ? (Number(valFn(rows[i])) || 0) : 1;
    m.set(k, (m.get(k) || 0) + v);
  }
  return m;
}

function sortedEntries(map, limit) {
  var arr = Array.from(map.entries()).sort(function (a, b) {
    return b[1] - a[1] || String(a[0]).localeCompare(String(b[0]));
  });
  return limit ? arr.slice(0, limit) : arr;
}

function shareOf(v, total) {
  return total ? (v / total * 100).toFixed(1) + '%' : '0%';
}

function barListHtml(entries, fmt, metaFn, colorOffset) {
  if (!entries.length) return '<div class="muted small">No data</div>';
  var max = 0;
  entries.forEach(function (e) { if (e[1] > max) max = e[1]; });
  if (!max) max = 1;
  return '<div class="bar-list">' + entries.map(function (e, i) {
    var pct = Math.max(0, Math.min(100, (e[1] / max) * 100));
    var color = DASH_COLORS[((colorOffset || 0) + i) % DASH_COLORS.length];
    var meta = metaFn ? metaFn(e) : '';
    return '<div class="bar-row" data-label="' + esc(e[0]) + '" data-value="' + esc(e[1]) + '">' +
      '<div class="bar-head"><span class="bar-label" title="' + esc(e[0]) + '">' + esc(e[0]) + '</span>' +
      '<span class="bar-val">' + esc(fmt(e[1])) + (meta ? ' <span class="bar-sub">' + esc(meta) + '</span>' : '') + '</span></div>' +
      '<div class="bar-track"><div class="bar-fill" style="width:' + pct.toFixed(1) + '%;background:' + color + '"></div></div>' +
      '</div>';
  }).join('') + '</div>';
}

function donutHtml(entries, total, centerLabel, centerSub) {
  if (!entries.length || !total) return '<div class="muted small">No data</div>';
  var acc = 0, stops = [], legend = '';
  entries.forEach(function (e, i) {
    var color = DASH_COLORS[i % DASH_COLORS.length];
    var start = (acc / total) * 100;
    acc += e[1];
    var end = (acc / total) * 100;
    stops.push(color + ' ' + start.toFixed(2) + '% ' + end.toFixed(2) + '%');
    legend += '<div class="legend-row" data-label="' + esc(e[0]) + '" data-value="' + esc(e[1]) + '">' +
      '<span class="legend-dot" style="background:' + color + '"></span>' +
      '<span class="legend-label">' + esc(e[0]) + '</span>' +
      '<span class="legend-val">' + esc(fmtInt(e[1])) + ' <span class="muted">' + shareOf(e[1], total) + '</span></span></div>';
  });
  return '<div class="donut-wrap">' +
    '<div class="donut" style="background: conic-gradient(' + stops.join(', ') + ')">' +
      '<div class="donut-hole"><div class="donut-total">' + esc(centerLabel) + '</div><div class="donut-sub">' + esc(centerSub) + '</div></div>' +
    '</div>' +
    '<div class="donut-legend">' + legend + '</div></div>';
}

function kpiCardHtml(c) {
  return '<div class="card kpi-card tone-' + esc(c.tone) + '" data-kpi="' + esc(c.key) + '">' +
    '<div class="kpi-top"><span class="kpi-icon">' + esc(c.icon) + '</span><span class="kpi-label">' + esc(c.label) + '</span></div>' +
    '<div class="kpi-value" title="' + esc(c.value) + '">' + esc(c.value) + '</div>' +
    '<div class="kpi-sub">' + esc(c.sub) + '</div></div>';
}

function populateDashFY() {
  var selF = $('fDashFY');
  if (!selF) return;
  var fys = uniqueSorted((state.registers || []).map(function (r) { return fyOf(r.period_from); })).reverse();
  state.dashFY = (state.dashFY || []).filter(function (f) { return fys.indexOf(f) >= 0; });
  fillSelect(selF, fys.map(function (f) { return { value: f, label: fyLabel(f) }; }), 'All F.Y.');
  setMulti(selF, state.dashFY);
}

function populateDashMonths() {
  var selM = $('fDashMonth');
  if (!selM) return;
  var fy = state.dashFY || [];
  var periods = uniqueSorted((state.registers || []).filter(function (r) { return !fy.length || fy.indexOf(fyOf(r.period_from)) >= 0; })
    .map(function (r) { return r.period_from; })).reverse();
  state.dashMonth = (state.dashMonth || []).filter(function (p) { return periods.indexOf(p) >= 0; });
  fillSelect(selM, periods.map(function (p) { return { value: p, label: monthLabel(p) }; }), 'All months');
  setMulti(selM, state.dashMonth);
}

function populateDashFilters() { populateDashFY(); populateDashMonths(); }

/* ---- aggregation helpers for the dashboard ---- */
function aggRows(rows) {
  var a = { rrs: rows.length, wagons: 0, weight: 0, basic: 0, gst: 0, final: 0 };
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    a.wagons += Number(r.wagon_count) || 0;
    a.weight += Number(r.weight_charged_t) || 0;
    a.basic += Number(r.basic_freight) || 0;
    a.gst += Number(r.gst_total) || 0;
    a.final += Number(r.final_freight) || 0;
  }
  return a;
}

function groupRows(rows, keyFn) {
  var m = new Map();
  for (var i = 0; i < rows.length; i++) {
    var k = keyFn(rows[i]);
    if (k === null || k === undefined || String(k).trim() === '') k = '(not set)';
    k = String(k);
    var list = m.get(k);
    if (!list) { list = []; m.set(k, list); }
    list.push(rows[i]);
  }
  return m;
}

var STAT_DEFS = [
  ['rrs', 'Total RRs', false],
  ['wagons', 'Total Wagons', false],
  ['weight', 'Total Weight Charged (T)', false],
  ['basic', 'Basic Freight', true],
  ['gst', 'GST', true],
  ['final', 'Total Freight', true]
];

/* one dashboard value -> html (money gets Cr. line, weight has 1 decimal) */
function statValHtml(key, val) {
  if (key === 'rrs' || key === 'wagons') return esc(fmtInt(val));
  if (key === 'weight') return esc(fmtWt(val));
  return moneyHtml(val);
}

function dashRows() {
  var fy = state.dashFY || [], mo = state.dashMonth || [];
  return (state.registers || []).filter(function (r) {
    if (fy.length && fy.indexOf(fyOf(r.period_from)) < 0) return false;
    if (mo.length && mo.indexOf(r.period_from) < 0) return false;
    return true;
  });
}

function periodText() {
  var parts = [];
  var fy = (state.dashFY || []).slice().sort();
  var mo = (state.dashMonth || []).slice().sort();
  if (fy.length) parts.push('F.Y. ' + fy.join(', '));
  parts.push(!mo.length ? 'All months' : (mo.length <= 2 ? mo.map(monthLabel).join(', ') : mo.length + ' months'));
  return parts.join(' \u00B7 ');
}

function renderDashboard() {
  var kpis = $('dashKpis'), content = $('dashContent'), empty = $('dashEmpty');
  if (!kpis) return;
  var all = state.registers || [];
  var hasAny = all.length > 0;
  if (empty) {
    empty.classList.toggle('hidden', hasAny);
    if (!hasAny) empty.innerHTML = '<h3>No data imported yet</h3><p>The admin can import a monthly CSV from the "Upload CSV" tab &mdash; the dashboard will then show the station-wise data here.</p>';
  }
  if (content) content.classList.toggle('hidden', !hasAny);
  var rows = dashRows();
  var tot = aggRows(rows);
  if ($('dashSubtitle')) {
    $('dashSubtitle').textContent = !hasAny
      ? 'Station-wise freight overview'
      : (periodText() + ' \u00B7 ' + fmtInt(tot.rrs) + ' RRs \u00B7 ' + fmtINRShort(tot.final) + ' total freight');
  }
  if (!hasAny) { kpis.innerHTML = ''; return; }

  /* 1. division totals (top) */
  var tones = ['navy', 'cyan', 'teal', 'blue', 'cyan', 'navy'];
  var icons = ['#', 'W', 'T', '\u20B9', '%', '\u03A3'];
  kpis.innerHTML = STAT_DEFS.map(function (d, i) {
    return '<div class="card kpi-card tone-' + tones[i] + '" data-kpi="' + d[0] + '">' +
      '<div class="kpi-top"><span class="kpi-icon">' + esc(icons[i]) + '</span><span class="kpi-label">' + esc(d[1]) + '</span></div>' +
      '<div class="kpi-value">' + statValHtml(d[0], tot[d[0]]) + '</div>' +
      '<div class="kpi-sub">' + esc(periodText()) + '</div></div>';
  }).join('');

  /* 2. from-station cards */
  renderStationCards(rows);

  /* 3. commodity wise (bottom) : table + pie */
  var comm = groupRows(rows, function (r) { return r.commodity_name || r.commodity_code; });
  var list = Array.from(comm.entries()).map(function (e) { return { name: e[0], a: aggRows(e[1]) }; })
    .sort(function (x, y) { return y.a.final - x.a.final || x.name.localeCompare(y.name); });
  $('commBody').innerHTML = list.map(function (c) {
    return '<tr><td title="' + esc(c.name) + '">' + esc(c.name) + '</td>' + statCellsHtml(c.a) + '</tr>';
  }).join('');
  $('commFoot').innerHTML = '<tr><td>TOTAL</td>' + statCellsHtml(tot) + '</tr>';
  renderCommodityPie(list, tot.final);
}

var PIE_COLORS = ['#0a2540', '#06b6d4', '#f59e0b', '#0e7490', '#22c55e', '#8b5cf6', '#ef4444', '#ec4899', '#64748b'];
function renderCommodityPie(list, total) {
  var box = $('commPie');
  if (!box) return;
  var items = list.filter(function (c) { return c.a.final > 0; });
  if (!items.length || !total) { box.innerHTML = '<div class="muted small">No data</div>'; return; }
  var top = items.slice(0, 8), rest = items.slice(8);
  var entries = top.map(function (c) { return { name: c.name, v: c.a.final }; });
  if (rest.length) {
    entries.push({ name: 'Others (' + rest.length + ')', v: rest.reduce(function (s, c) { return s + c.a.final; }, 0) });
  }
  var acc = 0, stops = [], legend = '';
  entries.forEach(function (en, i) {
    var color = PIE_COLORS[i % PIE_COLORS.length];
    var start = acc / total * 100;
    acc += en.v;
    stops.push(color + ' ' + start.toFixed(3) + '% ' + (acc / total * 100).toFixed(3) + '%');
    legend += '<div class="pie-row"><span class="legend-dot" style="background:' + color + '"></span>' +
      '<span class="pie-name" title="' + esc(en.name) + '">' + esc(en.name) + '</span>' +
      '<span class="pie-val"><strong>' + shareOf(en.v, total) + '</strong> <span class="muted">' + esc(fmtCr(en.v)) + '</span></span></div>';
  });
  box.innerHTML = '<div class="pie" style="background: conic-gradient(' + stops.join(', ') + ')" role="img" aria-label="Commodity share by final freight"></div>' +
    '<div class="pie-legend">' + legend + '</div>';
}

function renderStationCards(rows) {
  var box = $('stnCards');
  if (!box) return;
  var q = ($('stnSearch') ? $('stnSearch').value : '').trim().toLowerCase();
  var groups = groupRows(rows, function (r) { return r.station_from; });
  var list = Array.from(groups.entries()).map(function (e) { return { name: e[0], a: aggRows(e[1]), rows: e[1] }; })
    .filter(function (g) { return !q || g.name.toLowerCase().indexOf(q) >= 0; })
    .sort(function (x, y) { return y.a.final - x.a.final || x.name.localeCompare(y.name); });
  if (!list.length) { box.innerHTML = '<div class="muted small">No station found.</div>'; return; }
  var rowDefs = [['rrs', 'Total RRs'], ['wagons', 'Total Wagons'], ['weight', 'Weight Charged (T)'], ['basic', 'Basic Freight'], ['gst', 'GST']];
  box.innerHTML = list.map(function (g) {
    return '<button type="button" class="card stn-card" data-station="' + esc(g.name) + '">' +
      '<div class="stn-period">' + esc(periodRangeText(g.rows)) + '</div>' +
      '<div class="stn-card-head"><span class="stn-name">' + esc(g.name) + '</span><span class="stn-open">View &rsaquo;</span></div>' +
      '<div class="stn-total"><span class="stn-total-l">Total Freight</span><span class="stn-total-v">' + statValHtml('final', g.a.final) + '</span></div>' +
      '<div class="stn-rows">' + rowDefs.map(function (d) {
        return '<div class="stn-row"><span class="stn-row-l">' + esc(d[1]) + '</span><span class="stn-row-v">' + statValHtml(d[0], g.a[d[0]]) + '</span></div>';
      }).join('') + '</div></button>';
  }).join('');
}

/* 'OCT - 2026 to NOV - 2026'  |  'NOV - 2026'  |  'F.Y. 2026-2027' (April..March of one year) */
function monthShort(iso) {
  var m = parseInt(String(iso).slice(5, 7), 10);
  return (MONTHS[m - 1] || '').toUpperCase() + ' - ' + String(iso).slice(0, 4);
}
function periodRangeText(rows) {
  var min = '', max = '';
  for (var i = 0; i < rows.length; i++) {
    var p = rows[i].period_from;
    if (!p) continue;
    if (!min || p < min) min = p;
    if (!max || p > max) max = p;
  }
  if (!min) return '';
  if (min === max) return monthShort(min);
  var fyMin = fyOf(min);
  if (fyMin === fyOf(max) && parseInt(min.slice(5, 7), 10) === 4 && parseInt(max.slice(5, 7), 10) === 3) return fyLabel(fyMin);
  return monthShort(min) + ' to ' + monthShort(max);
}

/* ---- station drill-down modal: months -> dates ---- */
function openStationModal(station) {
  state.stn = { station: station, month: '', to: [], comm: [] };
  $('stationModal').classList.remove('hidden');
  renderStationModal();
}

function statCardsHtml(a) {
  return '<div class="stn-summary">' + STAT_DEFS.map(function (d) {
    return '<div class="stn-sum-item"><span class="stn-stat-l">' + esc(d[1]) + '</span><span class="stn-sum-v">' + statValHtml(d[0], a[d[0]]) + '</span></div>';
  }).join('') + '</div>';
}

function statCellsHtml(a) {
  return '<td class="num">' + esc(fmtInt(a.rrs)) + '</td><td class="num">' + esc(fmtInt(a.wagons)) + '</td>' +
    '<td class="num">' + esc(fmtWt(a.weight)) + '</td><td class="num">' + moneyHtml(a.basic) + '</td>' +
    '<td class="num">' + moneyHtml(a.gst) + '</td><td class="num">' + moneyHtml(a.final) + '</td>';
}

var STAT_HEADS = '<th class="num">RRs</th><th class="num">Wagons</th><th class="num">Weight Charged (T)</th>' +
  '<th class="num">Basic Freight</th><th class="num">GST</th><th class="num">Total Freight</th>';

function renderStationModal() {
  var st = state.stn;
  if (!st) return;
  var rows = (state.registers || []).filter(function (r) {
    if ((state.dashFY || []).length && state.dashFY.indexOf(fyOf(r.period_from)) < 0) return false;
    return String(r.station_from || '(not set)') === st.station;
  });
  var body = $('stnModalBody');
  var back = $('stnBack');
  if ($('stnFilters')) $('stnFilters').classList.toggle('hidden', !st.month);
  if (!st.month) {
    /* month-wise */
    back.classList.add('hidden');
    $('stnModalTitle').textContent = 'From Station: ' + st.station + ((state.dashFY || []).length ? ' \u00B7 F.Y. ' + state.dashFY.slice().sort().join(', ') : '') + ' \u00B7 Month wise';
    var byMonth = groupRows(rows, function (r) { return r.period_from; });
    var keys = Array.from(byMonth.keys()).sort().reverse();
    body.innerHTML = statCardsHtml(aggRows(rows)) +
      '<p class="muted small stn-hint">Click a month to see date-wise data.</p>' +
      '<div class="table-wrap stn-table"><table class="data-table static-table"><thead><tr><th>Month</th>' + STAT_HEADS + '</tr></thead><tbody>' +
      keys.map(function (k) {
        return '<tr class="click-row" data-month="' + esc(k) + '"><td><strong>' + esc(monthLabel(k)) + '</strong> &rsaquo;</td>' + statCellsHtml(aggRows(byMonth.get(k))) + '</tr>';
      }).join('') + '</tbody><tfoot><tr><td>TOTAL</td>' + statCellsHtml(aggRows(rows)) + '</tr></tfoot></table></div>';
  } else {
    /* date-wise */
    back.classList.remove('hidden');
    $('stnModalTitle').textContent = 'From Station: ' + st.station + ' \u00B7 ' + monthLabel(st.month) + ' \u00B7 Date wise';
    var mrows = rows.filter(function (r) {
      if (r.period_from !== st.month) return false;
      if (st.to.length && st.to.indexOf(r.station_to || '(not set)') < 0) return false;
      if (st.comm.length && st.comm.indexOf(r.commodity_name || r.commodity_code || '(not set)') < 0) return false;
      return true;
    });
    var byKey = groupRows(mrows, function (r) { return [r.rr_date || '', r.station_to || '', r.commodity_name || r.commodity_code || ''].join('\u0001'); });
    var items = Array.from(byKey.entries()).map(function (e) {
      var p = e[0].split('\u0001');
      return { date: p[0], to: p[1] || '(not set)', comm: p[2] || '(not set)', a: aggRows(e[1]) };
    }).sort(function (x, y) {
      return x.date < y.date ? -1 : x.date > y.date ? 1 : (x.to.localeCompare(y.to) || x.comm.localeCompare(y.comm));
    });
    body.innerHTML = statCardsHtml(aggRows(mrows)) +
      '<div class="table-wrap stn-table"><table class="data-table static-table"><thead><tr>' +
      '<th>Date</th><th>From Station</th><th>To Station</th><th>Commodity Name</th>' + STAT_HEADS + '</tr></thead><tbody>' +
      items.map(function (it) {
        return '<tr><td>' + esc(it.date ? isoToDmy(it.date) : '') + '</td><td>' + esc(st.station) + '</td><td>' + esc(it.to) +
          '</td><td title="' + esc(it.comm) + '">' + esc(it.comm) + '</td>' + statCellsHtml(it.a) + '</tr>';
      }).join('') + '</tbody><tfoot><tr><td colspan="4">TOTAL</td>' + statCellsHtml(aggRows(mrows)) + '</tr></tfoot></table></div>';
  }
  var tw = body.querySelector('.stn-table'); if (tw) tw.scrollTop = 0;
}

/* fill the To Station / Commodity filters for the opened month (date-wise view) */
function prepStnFilters() {
  var st = state.stn;
  if (!st) return;
  var mrows = (state.registers || []).filter(function (r) {
    if ((state.dashFY || []).length && state.dashFY.indexOf(fyOf(r.period_from)) < 0) return false;
    return String(r.station_from || '(not set)') === st.station && r.period_from === st.month;
  });
  st.to = []; st.comm = [];
  fillSelect($('fStnTo'), uniqueSorted(mrows.map(function (r) { return r.station_to || '(not set)'; })).map(simpleOpt), 'All stations');
  fillSelect($('fStnComm'), uniqueSorted(mrows.map(function (r) { return r.commodity_name || r.commodity_code || '(not set)'; })).map(simpleOpt), 'All commodities');
  setMulti($('fStnTo'), []);
  setMulti($('fStnComm'), []);
}

function bindDashboardEvents() {
  if ($('fStnTo')) $('fStnTo').addEventListener('change', function () { if (state.stn) { state.stn.to = getMulti($('fStnTo')); renderStationModal(); } });
  if ($('fStnComm')) $('fStnComm').addEventListener('change', function () { if (state.stn) { state.stn.comm = getMulti($('fStnComm')); renderStationModal(); } });
  if ($('stnFilterReset')) $('stnFilterReset').addEventListener('click', function () {
    if (!state.stn) return;
    state.stn.to = []; state.stn.comm = [];
    setMulti($('fStnTo'), []); setMulti($('fStnComm'), []);
    renderStationModal();
  });
  if ($('stnCards')) {
    $('stnCards').addEventListener('click', function (e) {
      var c = e.target && e.target.closest ? e.target.closest('.stn-card') : null;
      if (c) openStationModal(c.getAttribute('data-station'));
    });
  }
  if ($('stnSearch')) $('stnSearch').addEventListener('input', function () { renderStationCards(dashRows()); });
  if ($('stnModalBody')) {
    $('stnModalBody').addEventListener('click', function (e) {
      var tr = e.target && e.target.closest ? e.target.closest('tr[data-month]') : null;
      if (tr && state.stn) { state.stn.month = tr.getAttribute('data-month'); prepStnFilters(); renderStationModal(); }
    });
  }
  if ($('stnBack')) $('stnBack').addEventListener('click', function () { if (state.stn) { state.stn.month = ''; state.stn.to = []; state.stn.comm = []; renderStationModal(); } });
}

/* ------------------------------ exports ------------------------------ */
function ensureExportable() {
  if (!state.filtered.length || !state.columns.length) {
    showToast('No RRs available to export', 'error');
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
  showToast('CSV downloaded', 'ok');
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
    showToast('Excel library failed to load — check your internet connection and reload the page', 'error');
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
        else if (t === 'date') cell.z = 'dd/mm/yyyy';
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
    showToast('Excel downloaded (' + fmtInt(rows.length) + ' RRs)', 'ok');
  } catch (err) {
    showToast('Excel export failed: ' + (err && err.message ? err.message : err), 'error');
  }
}

function describeFilters() {
  var f = state.filters, parts = [];
  if (f.fy.length) parts.push('F.Y.: ' + f.fy.join(', '));
  if (f.period.length) parts.push('Month: ' + f.period.map(monthLabel).join(', '));
  if (f.dateFrom || f.dateTo) parts.push('RR Date: ' + (f.dateFrom ? isoToDmy(f.dateFrom) : 'start') + ' to ' + (f.dateTo ? isoToDmy(f.dateTo) : 'end'));
  if (f.stationFrom) parts.push('From: ' + f.stationFrom);
  if (f.stationTo) parts.push('To: ' + f.stationTo);
  if (f.commodity.length) parts.push('Commodity: ' + f.commodity.join(', '));
  if (f.consignee.length) parts.push('Consignee: ' + f.consignee.join(', '));
  if (f.paymentMode.length) parts.push('Payment: ' + f.paymentMode.join(', '));
  if (f.search) parts.push('Search: ' + f.search);
  return parts.length ? parts.join('  |  ') : 'None (all RRs)';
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
      '<div class="p-title">OUTWARD FREIGHT DETAILS - RAJKOT DIVISION</div>' +
      '<div class="p-meta"><strong>Division:</strong> ' + esc(divs.join(', ')) +
        ' &nbsp;|&nbsp; <strong>Period:</strong> ' + esc(periodText) +
        ' &nbsp;|&nbsp; <strong>No. of RRs:</strong> ' + fmtInt(rows.length) + '</div>' +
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
        html += '<td>TOTAL (' + fmtInt(rows.length) + ' RRs)</td>';
      } else html += '<td></td>';
    });
    html += '</tr></tbody></table>';

    $('printArea').innerHTML = html;
    document.title = exportBaseName();
    document.body.classList.add('printing');
    setTimeout(function () { window.print(); }, 80);
  } catch (err) {
    showToast('PDF export failed: ' + (err && err.message ? err.message : err), 'error');
  }
}

/* ------------------------------ events ------------------------------ */
function bindCoreEvents() {
  $('loginForm').addEventListener('submit', handleLogin);
  $('setupForm').addEventListener('submit', handleSetupSave);
  $('btnLogout').addEventListener('click', handleLogout);
  if ($('btnLinkSetup')) {
    $('btnLinkSetup').addEventListener('click', function () {
      var cfg = loadCfg();
      $('setupUrl').value = cfg.url || '';
      $('setupKey').value = cfg.key || '';
      $('setupMsg').textContent = '';
      showView('setup');
    });
  }
  $('btnSetupBack').addEventListener('click', function () { showView('login'); });

  document.querySelectorAll('.tab-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { switchTab(btn.getAttribute('data-tab')); });
  });

  if ($('fDashFY')) {
    $('fDashFY').addEventListener('change', function () {
      state.dashFY = getMulti($('fDashFY'));
      populateDashMonths();
      renderDashboard();
    });
  }
  if ($('fDashMonth')) {
    $('fDashMonth').addEventListener('change', function () {
      state.dashMonth = getMulti($('fDashMonth'));
      renderDashboard();
    });
  }
  bindDashboardEvents();
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && e.target.closest('.smart-select')) return;
    closeAllSmart(null);
  });

  FILTER_BINDINGS.forEach(function (b) {
    var el = $(b[1]);
    if (!el) return;
    var handler = function () { state.filters[b[0]] = isMultiFilter(b[0]) ? getMulti(el) : el.value; applyFilters(); };
    el.addEventListener('input', handler);
    el.addEventListener('change', handler);
  });

  $('btnResetFilters').addEventListener('click', function () {
    state.filters = normalizeFilters(null);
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

function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  try { localStorage.setItem('freight_theme', t); } catch (e) {}
  document.querySelectorAll('.theme-toggle').forEach(function (b) {
    b.textContent = t === 'dark' ? '\u2600 Light' : '\u263E Dark';
  });
}
function initTheme() {
  var t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  applyTheme(t);
  document.querySelectorAll('.theme-toggle').forEach(function (b) {
    b.addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
  });
}
function init() {
  initTheme();
  loadSavedFilters();
  boot();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
