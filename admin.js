'use strict';
/* ==========================================================================
 *  FREIGHT REGISTER DASHBOARD — admin.js
 *  Column picker, report templates, CSV upload (admin), months list
 * ========================================================================== */

/* ============================== COLUMN PICKER ============================== */
function openColumnModal() {
  state.colDraft = state.columns.slice();
  $('colSearch').value = '';
  renderColAvailable();
  renderColSelected();
  $('columnModal').classList.remove('hidden');
}

function renderColAvailable() {
  var cols = getAvailableColumns();
  var q = String($('colSearch').value || '').trim().toLowerCase();
  var qn = normalizeHeader($('colSearch').value);
  var groups = new Map();
  cols.forEach(function (c) {
    if (q) {
      var hay = (c.label + ' ' + c.key + ' ' + c.group).toLowerCase();
      if (hay.indexOf(q) < 0 && normalizeHeader(c.label).indexOf(qn) < 0) return;
    }
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(c);
  });
  var html = '';
  groups.forEach(function (arr, g) {
    html += '<div class="col-group"><div class="col-group-title">' + esc(g) + '</div>';
    arr.forEach(function (c) {
      var checked = state.colDraft.indexOf(c.key) >= 0;
      html += '<label class="col-opt">' +
        '<input type="checkbox" data-col-key="' + esc(c.key) + '"' + (checked ? ' checked' : '') + '>' +
        '<span>' + esc(c.label) + '</span>' +
        (c.isNew ? '<span class="badge badge-new">new</span>' : '') +
        '</label>';
    });
    html += '</div>';
  });
  $('colAvailable').innerHTML = html || '<div class="muted small">No columns found</div>';
}

function renderColSelected() {
  var map = getColMap();
  $('selCount').textContent = '(' + state.colDraft.length + ')';
  if (!state.colDraft.length) {
    $('colSelected').innerHTML = '<div class="muted small">Select columns from the left side.</div>';
    return;
  }
  $('colSelected').innerHTML = state.colDraft.map(function (key, idx) {
    var c = map[key];
    return '<div class="sel-item" draggable="true" data-idx="' + idx + '">' +
      '<span class="drag" title="Drag to reorder">\u22EE\u22EE</span>' +
      '<span class="sel-label">' + esc(c ? c.label : key) + '</span>' +
      '<button type="button" class="sel-remove" data-remove-key="' + esc(key) + '" title="Remove">\u00D7</button>' +
      '</div>';
  }).join('');
}

/* ============================== TEMPLATES ============================== */
function openTemplateModal() {
  $('tplName').value = '';
  $('tplShared').checked = false;
  $('tplSharedWrap').classList.toggle('hidden', !state.isAdmin);
  renderTemplates();
  $('templateModal').classList.remove('hidden');
}

function renderTemplates() {
  var el = $('tplList');
  if (!state.templates.length) {
    el.innerHTML = '<div class="muted small">No saved templates yet. Save the current columns + filters below.</div>';
    return;
  }
  el.innerHTML = state.templates.map(function (t) {
    var canDelete = state.isAdmin || t.created_by === state.userId;
    return '<div class="tpl-item">' +
      '<div><strong>' + esc(t.name) + '</strong> ' +
      '<span class="badge ' + (t.is_shared ? 'badge-shared' : '') + '">' + (t.is_shared ? 'Shared' : 'Personal') + '</span> ' +
      '<span class="muted small">' + ((t.columns || []).length) + ' columns</span></div>' +
      '<div class="tpl-actions">' +
      '<button class="btn btn-sm" data-tpl-load="' + esc(t.id) + '">Load</button>' +
      (canDelete ? '<button class="btn btn-sm btn-danger-ghost" data-tpl-del="' + esc(t.id) + '">Delete</button>' : '') +
      '</div></div>';
  }).join('');
}

function applyTemplate(t) {
  var avail = getColMap();
  var cols = (Array.isArray(t.columns) ? t.columns : []).filter(function (k) { return !!avail[k]; });
  if (cols.length) state.columns = cols;
  state.filters = Object.assign({}, EMPTY_FILTERS, (t.filters && typeof t.filters === 'object') ? t.filters : {});
  Object.keys(EMPTY_FILTERS).forEach(function (k) {
    state.filters[k] = state.filters[k] == null ? '' : String(state.filters[k]);
  });
  sanitizeFilters();
  syncFilterInputs();
  saveColumns();
  applyFilters();
  $('templateModal').classList.add('hidden');
  showToast('Template "' + t.name + '" loaded', 'ok');
}

async function saveTemplate() {
  var name = $('tplName').value.trim();
  if (!name) { showToast('Please enter a template name', 'error'); return; }
  var shared = state.isAdmin && $('tplShared').checked;
  var btn = $('btnTplSave');
  btn.disabled = true;
  try {
    var res = await state.sb.from('freight_report_templates').insert({
      name: name, columns: state.columns, filters: state.filters,
      is_shared: !!shared, created_by: state.userId
    }).select('id,name,columns,filters,is_shared,created_by,updated_at').single();
    if (res.error) throw res.error;
    state.templates.unshift(res.data);
    $('tplName').value = '';
    $('tplShared').checked = false;
    renderTemplates();
    showToast('Template saved', 'ok');
  } catch (err) {
    showToast('Failed to save template: ' + (err && err.message ? err.message : err), 'error');
  } finally {
    btn.disabled = false;
  }
}

async function deleteTemplate(id) {
  if (!confirm('Delete this template?')) return;
  try {
    var res = await state.sb.from('freight_report_templates').delete().eq('id', id);
    if (res.error) throw res.error;
    state.templates = state.templates.filter(function (t) { return t.id !== id; });
    renderTemplates();
    showToast('Template deleted', 'ok');
  } catch (err) {
    showToast('Delete failed: ' + (err && err.message ? err.message : err), 'error');
  }
}

/* ============================== UPLOAD (ADMIN) ============================== */
function bindUploadEvents() {
  var dz = $('dropZone'), input = $('csvFileInput');
  if (!dz || !input) return;

  $('btnPickFile').addEventListener('click', function (ev) {
    ev.preventDefault();
    ev.stopPropagation();
    input.click();
  });
  input.addEventListener('change', function () {
    if (input.files && input.files[0]) handleUploadFile(input.files[0]);
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) {
      e.preventDefault(); e.stopPropagation();
      dz.classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) {
      e.preventDefault(); e.stopPropagation();
      dz.classList.remove('drag');
    });
  });
  dz.addEventListener('drop', function (e) {
    var files = e.dataTransfer && e.dataTransfer.files;
    if (files && files[0]) handleUploadFile(files[0]);
  });

  $('uploadPreview').addEventListener('click', function (e) {
    if (e.target && e.target.id === 'btnDoImport') doImport();
  });
}

async function handleUploadFile(file) {
  $('uploadResult').innerHTML = '';
  if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') {
    $('uploadResult').innerHTML = '<div class="result result-error">Only .csv files can be uploaded (received: ' + esc(file.name) + ')</div>';
    return;
  }

  var text;
  try { text = await file.text(); }
  catch (e) {
    $('uploadResult').innerHTML = '<div class="result result-error">Could not read file: ' + esc(e && e.message ? e.message : e) + '</div>';
    return;
  }

  var parsed;
  try {
    parsed = parseRegisterFile(text);
  } catch (err) {
    state.parsedUpload = null;
    $('uploadPreview').classList.remove('hidden');
    $('uploadPreview').innerHTML = '<div class="result result-error">' + esc(err && err.message ? err.message : err) + '</div>';
    return;
  }

  if (!parsed.meta.dvsn || !parsed.meta.period_from || !parsed.meta.period_to) {
    state.parsedUpload = null;
    $('uploadPreview').classList.remove('hidden');
    $('uploadPreview').innerHTML = '<div class="result result-error">Division / From Date / To Date not found in the file header block. ' +
      'Line 2 of a FOIS register CSV should contain <code>[ Dvsn: ..., From Date: ..., To Date: ... ]</code>.</div>';
    return;
  }

  state.parsedUpload = { file: file, text: text, parsed: parsed };
  renderUploadPreview();
}

function renderUploadPreview() {
  var box = $('uploadPreview');
  var up = state.parsedUpload;
  if (!up) { box.classList.add('hidden'); box.innerHTML = ''; return; }

  var p = up.parsed, m = p.meta;
  var html = '<div class="preview-box">';
  html += '<div class="preview-title">' + esc(up.file.name) +
          ' <span class="muted small">(' + fmtInt((up.file.size || 0) / 1024) + ' KB)</span></div>';
  html += '<div class="kv-grid">';
  var kv = [
    ['Division', m.dvsn],
    ['Period', isoToDmy(m.period_from) + ' to ' + isoToDmy(m.period_to)],
    ['Paid type', m.paid_type || '-'],
    ['Data', m.data_basis || '-'],
    ['RR rows (to import)', fmtInt(p.stats.rows)],
    ['Charge items (non-zero)', fmtInt(p.stats.items)],
    ['TOTAL rows to skip', fmtInt(p.stats.skippedTotals)],
    ['GRAND TOTAL found', p.grandTotal
      ? 'Yes (Basic ' + fmtINR(p.grandTotal.basic_freight) + ' | Final ' + fmtINR(p.grandTotal.final_freight) + ')'
      : 'No']
  ];
  kv.forEach(function (row) {
    html += '<div class="kv"><div class="kv-k">' + esc(row[0]) + '</div><div class="kv-v">' + esc(row[1]) + '</div></div>';
  });
  html += '</div>';

  if (p.warnings.length) {
    html += '<ul class="warn-list">' + p.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
  }

  html += '<div class="preview-actions">';
  if (p.stats.rows > 0) {
    html += '<button id="btnDoImport" class="btn btn-primary">Import ' + fmtInt(p.stats.rows) + ' rows</button>';
    html += '<span class="muted small">If ' + esc(monthLabel(m.period_from)) + ' already has data, it will be replaced.</span>';
  } else {
    html += '<span class="msg error">No data rows found in the file &mdash; cannot import.</span>';
  }
  html += '</div></div>';

  box.innerHTML = html;
  box.classList.remove('hidden');
}

async function sha256Hex(text) {
  try {
    if (window.crypto && window.crypto.subtle && window.TextEncoder) {
      var buf = new TextEncoder().encode(text);
      var digest = await window.crypto.subtle.digest('SHA-256', buf);
      return Array.from(new Uint8Array(digest)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
    }
  } catch (e) {}
  return null;
}

function friendlyRpcError(err) {
  var m = (err && err.message) ? err.message : String(err);
  if (/Only admin|Sirf admin/i.test(m)) return 'Only an admin can import data';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Network problem — check your internet connection and try again';
  /* fallbacks for older SQL messages (re-run 03_import.sql for native English errors) */
  var dup = m.match(/Ye hi file \(same content\) pehle se (.+?) me import hai\./i);
  if (dup) return 'This same file (identical content) is already imported in ' + dup[1] + '. Delete that import from the "Months" tab first, or upload the correct file.';
  if (/Payload me rows nahi hain/i.test(m)) return 'Payload contains no rows';
  if (/File header se Dvsn \/ From Date \/ To Date nahi mile/i.test(m)) return 'Division / From Date / To Date not found in the file header';
  if (/To Date, From Date se pehle hai/i.test(m)) return 'To Date is earlier than From Date';
  if (/File me koi TOTAL\/GRAND TOTAL row nahi mili/i.test(m)) return 'No TOTAL/GRAND TOTAL row found in the file — check the file format';
  if (/Sirf admin import delete kar sakta hai/i.test(m)) return 'Only an admin can delete an import';
  if (/Import batch nahi mila/i.test(m)) return 'Import batch not found';
  return m;
}

async function doImport() {
  var up = state.parsedUpload;
  if (!up) return;
  var btn = $('btnDoImport');
  if (btn) { btn.disabled = true; btn.textContent = 'Importing...'; }
  try {
    var sha = await sha256Hex(up.text);
    var payload = buildPayload(up.parsed, up.file.name, sha || ('local-' + Date.now() + '-' + up.file.size));
    var res = await state.sb.rpc('import_freight_batch', { p_payload: payload });
    if (res.error) throw res.error;
    state.parsedUpload = null;
    $('csvFileInput').value = '';
    renderUploadPreview();
    renderImportResult(res.data);
    await reloadAll();
    switchTab('upload');
  } catch (err) {
    $('uploadResult').innerHTML = '<div class="result result-error">Import failed — nothing was saved: ' +
      esc(friendlyRpcError(err)) + '</div>';
    var b = $('btnDoImport');
    if (b) { b.disabled = false; b.textContent = 'Import'; }
  }
}

function renderImportResult(data) {
  if (!data) { $('uploadResult').innerHTML = ''; return; }
  var warnings = Array.isArray(data.warnings) ? data.warnings : [];
  var t = data.totals || {};
  var html = '<div class="result ' + (warnings.length ? 'result-warn' : 'result-ok') + '">';
  html += '<div class="result-title">' + (warnings.length ? 'Imported with warnings' : 'Import successful \u2713') + '</div>';
  html += '<div class="kv-grid">';
  var kv = [
    ['Rows imported', fmtInt(data.rows_imported)],
    ['TOTAL rows skipped', fmtInt(data.rows_skipped)],
    ['Charge items', fmtInt(data.items_imported)],
    ['Replaced existing data', data.replaced_existing ? 'Yes' : 'No'],
    ['Basic freight', fmtINR(t.basic_freight)],
    ['Other charges', fmtINR(t.other_charge_total)],
    ['Rebate', fmtINR(t.rebate_total)],
    ['Total freight', fmtINR(t.total_freight)],
    ['GST', fmtINR(t.gst_total)],
    ['Final freight', fmtINR(t.final_freight)],
    ['Weight (T)', fmtNum(t.weight_actual_t)]
  ];
  kv.forEach(function (row) {
    html += '<div class="kv"><div class="kv-k">' + esc(row[0]) + '</div><div class="kv-v">' + esc(row[1]) + '</div></div>';
  });
  html += '</div>';
  if (warnings.length) {
    html += '<ul class="warn-list">' + warnings.map(function (w) {
      return '<li>' + esc(w && w.message ? w.message : String(w)) + '</li>';
    }).join('') + '</ul>';
  } else {
    html += '<div class="small muted">Totals match the file GRAND TOTAL \u2713</div>';
  }
  html += '</div>';
  $('uploadResult').innerHTML = html;
}

/* ============================== MONTHS (BATCHES) ============================== */
function renderBatches() {
  var tbody = $('batchesBody');
  if (!tbody) return;
  var empty = $('batchesEmpty');
  if (!state.batches.length) {
    tbody.innerHTML = '';
    if (empty) empty.classList.remove('hidden');
    return;
  }
  if (empty) empty.classList.add('hidden');
  tbody.innerHTML = state.batches.map(function (b) {
    var del = state.isAdmin
      ? '<button class="btn btn-sm btn-danger-ghost" data-batch-del="' + esc(b.id) + '">Delete</button>'
      : '';
    return '<tr>' +
      '<td><strong>' + esc(monthLabel(b.period_from)) + '</strong><div class="muted small">' +
        esc(isoToDmy(b.period_from) + ' to ' + isoToDmy(b.period_to)) + '</div></td>' +
      '<td>' + esc(b.dvsn) + '</td>' +
      '<td>' + esc(b.paid_type || '-') + ' / ' + esc(b.data_basis || '-') + '</td>' +
      '<td class="small">' + esc(b.file_name) + '</td>' +
      '<td class="num">' + fmtInt(b.rows_imported) + '</td>' +
      '<td class="num">' + fmtInt(b.charge_rows) + '</td>' +
      '<td class="num">' + fmtINR(b.computed_basic_freight) + '</td>' +
      '<td class="num">' + fmtINR(b.computed_final_freight) + '</td>' +
      '<td class="small">' + esc(dtTime(b.imported_at)) + '</td>' +
      '<td>' + del + '</td>' +
      '</tr>';
  }).join('');
}

async function deleteBatch(id) {
  var b = state.batches.filter(function (x) { return x.id === id; })[0];
  var label = b ? (monthLabel(b.period_from) + ' (' + b.dvsn + ')') : 'This month';
  if (!confirm(label + ' — all imported data for this month will be deleted. Continue?')) return;
  showToast('Deleting...', 'info');
  try {
    var res = await state.sb.rpc('delete_freight_batch', { p_batch_id: id });
    if (res.error) throw res.error;
    showToast('Deleted (' + fmtInt(res.data && res.data.deleted_registers) + ' rows)', 'ok');
    await reloadAll();
  } catch (err) {
    showToast('Delete failed: ' + friendlyRpcError(err), 'error');
  }
}

/* ============================== USERS (ADMIN) ============================== */
var USER_ROLE_LABEL = { admin: 'Admin', viewer: 'Staff' };

function friendlyUserError(err) {
  var m = (err && err.message) ? err.message : String(err);
  if (/Only an admin|Sirf admin/i.test(m)) return 'Only an admin can manage users';
  if (/already exists/i.test(m)) return 'A user with this email already exists';
  if (/valid email/i.test(m)) return 'Please enter a valid email address';
  if (/at least 8/i.test(m)) return 'Password must be at least 8 characters';
  if (/Password must be/i.test(m)) return 'Password must be at least 8 characters';
  if (/Role must be/i.test(m)) return 'Role must be admin or viewer';
  if (/cannot (delete|remove) your own/i.test(m)) return 'You cannot remove your own account';
  if (/At least one admin/i.test(m)) return 'At least one admin account must remain';
  if (/User not found/i.test(m)) return 'User not found';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Network problem — check your internet connection and try again';
  return m;
}

async function loadUsers() {
  var body = $('usersBody');
  if (!body || !state.sb) return;
  body.innerHTML = '<tr><td colspan="6" class="muted small">Loading users...</td></tr>';
  if ($('usersEmpty')) $('usersEmpty').classList.add('hidden');
  try {
    var res = await state.sb.rpc('admin_list_users');
    if (res.error) throw res.error;
    state.users = Array.isArray(res.data) ? res.data : [];
    renderUsers();
  } catch (err) {
    state.users = [];
    body.innerHTML = '<tr><td colspan="6" class="msg error">' + esc(friendlyUserError(err)) + '</td></tr>';
  }
}

function renderUsers() {
  var body = $('usersBody'), empty = $('usersEmpty');
  if (!body) return;
  var list = state.users || [];
  if (!list.length) {
    body.innerHTML = '';
    if (empty) empty.classList.remove('hidden');
    return;
  }
  if (empty) empty.classList.add('hidden');
  body.innerHTML = list.map(function (u) {
    var isSelf = u.user_id === state.userId;
    var roleLabel = USER_ROLE_LABEL[u.role] || u.role || '';
    return '<tr>' +
      '<td>' + esc(u.email || '') + (isSelf ? ' <span class="badge badge-new">you</span>' : '') + '</td>' +
      '<td><span class="badge ' + (u.role === 'admin' ? 'badge-admin' : 'badge-shared') + '">' + esc(roleLabel) + '</span></td>' +
      '<td>' + (u.is_active ? 'Active' : 'Inactive') + '</td>' +
      '<td class="small">' + esc(dtTime(u.created_at)) + '</td>' +
      '<td class="small">' + esc(u.last_sign_in_at ? dtTime(u.last_sign_in_at) : 'Never') + '</td>' +
      '<td>' + (isSelf ? '' : '<button class="btn btn-sm btn-danger-ghost" data-user-del="' + esc(u.user_id) + '">Remove</button>') + '</td>' +
      '</tr>';
  }).join('');
}

function generatePassword() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  var out = '';
  var arr = new Uint32Array(10);
  if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(arr);
  else for (var i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 4294967296);
  for (var j = 0; j < 10; j++) out += chars.charAt(arr[j] % chars.length);
  $('newUserPassword').value = out;
  $('newUserPassword').focus();
  $('newUserPassword').select();
}

async function createUser() {
  var email = $('newUserEmail').value.trim();
  var password = $('newUserPassword').value;
  var role = $('newUserRole').value;
  var msg = $('userMsg');
  msg.className = 'msg';
  msg.textContent = '';
  if (!email) { msg.textContent = 'Please enter an email address'; msg.className = 'msg error'; return; }
  if (password.length < 8) { msg.textContent = 'Password must be at least 8 characters'; msg.className = 'msg error'; return; }
  var btn = $('btnCreateUser');
  btn.disabled = true;
  btn.textContent = 'Creating...';
  try {
    var res = await state.sb.rpc('admin_create_user', { p_email: email, p_password: password, p_role: role });
    if (res.error) throw res.error;
    var data = res.data || {};
    msg.textContent = 'User created: ' + (data.email || email) + ' (' + (USER_ROLE_LABEL[data.role] || role) + '). Share this password with them: ' + password;
    msg.className = 'msg ok';
    $('newUserEmail').value = '';
    $('newUserPassword').value = '';
    $('newUserRole').value = 'viewer';
    await loadUsers();
    showToast('User created', 'ok');
  } catch (err) {
    msg.textContent = friendlyUserError(err);
    msg.className = 'msg error';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Create user';
  }
}

async function deleteUser(id) {
  var u = (state.users || []).filter(function (x) { return x.user_id === id; })[0];
  var label = u ? u.email : 'this user';
  if (!confirm('Remove access for ' + label + '? They will no longer be able to sign in. Continue?')) return;
  showToast('Removing user...', 'info');
  try {
    var res = await state.sb.rpc('admin_delete_user', { p_user_id: id });
    if (res.error) throw res.error;
    showToast('User removed', 'ok');
    await loadUsers();
  } catch (err) {
    showToast('Could not remove user: ' + friendlyUserError(err), 'error');
  }
}

/* ============================== EVENT BINDINGS ============================== */
function bindAdminEvents() {
  bindUploadEvents();

  /* ---- column modal ---- */
  $('btnColReset').addEventListener('click', function () {
    state.colDraft = defaultColumns();
    renderColAvailable();
    renderColSelected();
  });
  $('colSearch').addEventListener('input', renderColAvailable);
  $('colAvailable').addEventListener('change', function (e) {
    var cb = e.target;
    var key = cb && cb.getAttribute ? cb.getAttribute('data-col-key') : null;
    if (!key) return;
    var i = state.colDraft.indexOf(key);
    if (cb.checked) { if (i < 0) state.colDraft.push(key); }
    else if (i >= 0) state.colDraft.splice(i, 1);
    renderColSelected();
  });
  $('colSelected').addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-remove-key]') : null;
    if (!btn) return;
    var key = btn.getAttribute('data-remove-key');
    var i = state.colDraft.indexOf(key);
    if (i >= 0) state.colDraft.splice(i, 1);
    renderColSelected();
    renderColAvailable();
  });

  var dragFrom = -1;
  $('colSelected').addEventListener('dragstart', function (e) {
    var item = e.target && e.target.closest ? e.target.closest('.sel-item') : null;
    if (!item) return;
    dragFrom = Number(item.getAttribute('data-idx'));
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(dragFrom)); } catch (er) {}
    item.classList.add('dragging');
  });
  $('colSelected').addEventListener('dragend', function (e) {
    var item = e.target && e.target.closest ? e.target.closest('.sel-item') : null;
    if (item) item.classList.remove('dragging');
    dragFrom = -1;
  });
  $('colSelected').addEventListener('dragover', function (e) { e.preventDefault(); });
  $('colSelected').addEventListener('drop', function (e) {
    e.preventDefault();
    var item = e.target && e.target.closest ? e.target.closest('.sel-item') : null;
    if (!item || dragFrom < 0) return;
    var to = Number(item.getAttribute('data-idx'));
    if (isNaN(to) || to === dragFrom) return;
    var moved = state.colDraft.splice(dragFrom, 1)[0];
    state.colDraft.splice(to, 0, moved);
    renderColSelected();
  });

  $('btnColApply').addEventListener('click', function () {
    var map = getColMap(), seen = {}, final = [];
    state.colDraft.forEach(function (k) { if (map[k] && !seen[k]) { seen[k] = 1; final.push(k); } });
    if (!final.length) { showToast('Select at least one column', 'error'); return; }
    state.columns = final;
    saveColumns();
    $('columnModal').classList.add('hidden');
    state.page = 1;
    renderTable();
    showToast(final.length + ' columns applied', 'ok');
  });

  /* ---- template modal ---- */
  $('btnTplSave').addEventListener('click', saveTemplate);
  $('tplList').addEventListener('click', function (e) {
    var loadBtn = e.target && e.target.closest ? e.target.closest('[data-tpl-load]') : null;
    var delBtn = e.target && e.target.closest ? e.target.closest('[data-tpl-del]') : null;
    if (loadBtn) {
      var id = loadBtn.getAttribute('data-tpl-load');
      var t = state.templates.filter(function (x) { return x.id === id; })[0];
      if (t) applyTemplate(t);
    } else if (delBtn) {
      deleteTemplate(delBtn.getAttribute('data-tpl-del'));
    }
  });

  /* ---- months tab ---- */
  $('batchesBody').addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-batch-del]') : null;
    if (btn) deleteBatch(btn.getAttribute('data-batch-del'));
  });

  /* ---- users tab ---- */
  if ($('btnCreateUser')) $('btnCreateUser').addEventListener('click', createUser);
  if ($('btnRefreshUsers')) $('btnRefreshUsers').addEventListener('click', loadUsers);
  if ($('btnGenPassword')) $('btnGenPassword').addEventListener('click', generatePassword);
  if ($('usersBody')) $('usersBody').addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-user-del]') : null;
    if (btn) deleteUser(btn.getAttribute('data-user-del'));
  });

  /* ---- modal close buttons ---- */
  document.querySelectorAll('[data-close]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var m = btn.closest ? btn.closest('.modal') : null;
      if (m) m.classList.add('hidden');
    });
  });
}
