var TOKEN = null;
var LIMITS = { products: 50, orders: 50, messages: 50 };
var currentEditId = null;
var currentEditProduct = null;
var resetTargetId = null;
var currentUser = null;
var TOKEN_KEY = 'rarehooks_admin_token';

function saveToken(token) {
  TOKEN = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch (_) {}
}

function loadSavedToken() {
  try { return sessionStorage.getItem(TOKEN_KEY); } catch (_) { return null; }
}

function showDashboard(user) {
  currentUser = user;
  document.getElementById('currentUser').textContent = user.username;
  document.getElementById('currentRole').textContent = user.role;
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
  loadProducts();
  loadOrders();
  loadAccounts();
}

function login() {
  var username = document.getElementById('loginUsername').value.trim() || null;
  var password = document.getElementById('loginPassword').value;

  fetch('/api/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username, password: password }),
  })
    .then(function (r) { return r.json().catch(function () { return {}; }); })
    .then(function (d) {
      if (d.status && d.token) {
        saveToken(d.token);
        showDashboard(d.user);
      } else {
        document.getElementById('loginError').textContent = d.error || 'Invalid credentials';
        document.getElementById('loginError').style.display = 'block';
      }
    })
    .catch(function () {
      document.getElementById('loginError').textContent = 'Connection error — server may be offline';
      document.getElementById('loginError').style.display = 'block';
    });
}

function logout() {
  fetch('/api/admin/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-token': TOKEN },
  }).finally(function () {
    saveToken(null); currentUser = null;
    document.getElementById('loginScreen').style.display = 'flex';
    document.getElementById('dashboard').style.display = 'none';
    document.getElementById('loginPassword').value = '';
    document.getElementById('loginError').style.display = 'none';
  });
}

function restoreSession() {
  var saved = loadSavedToken();
  if (!saved) return;
  TOKEN = saved;
  fetch('/api/admin/session', { headers: { 'x-admin-token': saved } })
    .then(function (r) { return r.json().catch(function () { return {}; }); })
    .then(function (d) {
      if (d.status && d.user) {
        showDashboard(d.user);
      } else {
        saveToken(null);
      }
    })
    .catch(function () { /* stay on login screen when server is unreachable */ });
}

restoreSession();

/* ───── Forgot Password ───── */

function openForgotPassword() {
  document.getElementById('fpStep1').style.display = 'block';
  document.getElementById('fpStep2').style.display = 'none';
  document.getElementById('fpCode').value = '';
  document.getElementById('fpNewPw').value = '';
  document.getElementById('fpConfirmPw').value = '';
  document.getElementById('fpError').style.display = 'none';
  document.getElementById('forgotPwModal').classList.add('open');
}

function sendResetCode() {
  var email = document.getElementById('fpEmail').value.trim();
  if (!email) { document.getElementById('fpError').textContent = 'Enter your email'; document.getElementById('fpError').style.display = 'block'; return; }
  var btn = document.querySelector('#fpStep1 .save');
  btn.disabled = true; btn.textContent = 'Sending...';
  document.getElementById('fpError').style.display = 'none';
  fetch('/api/admin/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email }),
  }).then(function (r) { return r.json(); }).then(function (d) {
    btn.disabled = false; btn.textContent = 'Send Code';
    if (d.status) {
      document.getElementById('fpStep1').style.display = 'none';
      document.getElementById('fpStep2').style.display = 'block';
      if (d.message.indexOf('console') > -1) alert('Email not configured. Check the server console for the code.');
    } else {
      document.getElementById('fpError').textContent = d.error || 'Failed to send code';
      document.getElementById('fpError').style.display = 'block';
    }
  }).catch(function () {
    btn.disabled = false; btn.textContent = 'Send Code';
    document.getElementById('fpError').textContent = 'Connection error';
    document.getElementById('fpError').style.display = 'block';
  });
}

function submitNewPassword() {
  var email = document.getElementById('fpEmail').value.trim();
  var code = document.getElementById('fpCode').value.trim();
  var newPw = document.getElementById('fpNewPw').value;
  var confirmPw = document.getElementById('fpConfirmPw').value;
  if (!code || code.length < 6) { document.getElementById('fpError').textContent = 'Enter the 6-digit code'; document.getElementById('fpError').style.display = 'block'; return; }
  if (!newPw || newPw.length < 6) { document.getElementById('fpError').textContent = 'Password must be at least 6 characters'; document.getElementById('fpError').style.display = 'block'; return; }
  if (newPw !== confirmPw) { document.getElementById('fpError').textContent = 'Passwords do not match'; document.getElementById('fpError').style.display = 'block'; return; }
  var btn = document.querySelector('#fpStep2 .save');
  btn.disabled = true; btn.textContent = 'Resetting...';
  document.getElementById('fpError').style.display = 'none';
  fetch('/api/admin/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email, code: code, newPassword: newPw }),
  }).then(function (r) { return r.json(); }).then(function (d) {
    btn.disabled = false; btn.textContent = 'Reset Password';
    if (d.status) {
      closeModal('forgotPwModal');
      alert('Password reset successful! Log in with your new password.');
      document.getElementById('loginPassword').focus();
    } else {
      document.getElementById('fpError').textContent = d.error || 'Failed to reset';
      document.getElementById('fpError').style.display = 'block';
    }
  }).catch(function () {
    btn.disabled = false; btn.textContent = 'Reset Password';
    document.getElementById('fpError').textContent = 'Connection error';
    document.getElementById('fpError').style.display = 'block';
  });
}

function api(path, opts) {
  opts = opts || {};
  opts.headers = opts.headers || {};
  opts.headers['x-admin-token'] = TOKEN;
  opts.headers['Content-Type'] = 'application/json';
  if (opts.body && typeof opts.body === 'object') opts.body = JSON.stringify(opts.body);
  return fetch('/api/admin' + path, opts).then(function (r) {
    return r.json().catch(function () { return {}; }).then(function (body) {
      if (r.status === 401) {
        saveToken(null);
        document.getElementById('loginScreen').style.display = 'flex';
        document.getElementById('dashboard').style.display = 'none';
      }
      if (!r.ok) throw new Error((body && body.error) || 'Request failed');
      return body;
    });
  });
}

/* Shared notifier for rejected api() calls — keeps the UI from failing silently. */
function showAdminError(err) {
  var msg = (err && err.message) || (typeof err === 'string' ? err : 'Request failed');
  alert(msg);
}

function switchTab(btn, tabId) {
  document.querySelectorAll('.tabs button').forEach(function (b) { b.classList.remove('active'); });
  document.querySelectorAll('.tab-content').forEach(function (t) { t.classList.remove('active'); });
  btn.classList.add('active');
  document.getElementById(tabId).classList.add('active');
  if (tabId === 'productsTab') loadProducts();
  if (tabId === 'ordersTab') loadOrders();
  if (tabId === 'accountsTab') loadAccounts();
  if (tabId === 'messagesTab') loadMessages();
}

/* ───── Products ───── */

function loadProducts() {
  api('/products').then(function (d) {
    if (!d.status) return;
    var html = '';
    d.products.forEach(function (p) {
      html += '<tr>' +
        '<td style="font-family:monospace;font-size:0.75rem;color:#666;">' + esc(p.id) + '</td>' +
        '<td>' + esc(p.name) + '</td>' +
        '<td style="color:#FFD700;">KES ' + p.price.toLocaleString() + '</td>' +
        '<td><span class="badge ' + p.tag.toLowerCase().replace(/\s+/g, '-') + '">' + esc(p.tag) + '</span></td>' +
        '<td>' + (p.stock <= 0 ? '<span class="badge sold-out">Sold Out</span>' : '<span class="badge ' + (p.stock <= 3 ? 'stock-low' : 'stock-ok') + '">' + p.stock + '</span>') + '</td>' +
        '<td class="actions"><button class="edit" onclick="openEditProduct(\'' + esc(p.id) + '\')">Edit</button><button class="delete" onclick="deleteProduct(\'' + esc(p.id) + '\')">Del</button></td></tr>';
    });
    document.getElementById('productsTableBody').innerHTML = html;
    document.getElementById('productsCount').textContent = d.products.length + ' / ' + (d.total || d.products.length) + ' products';
  }).catch(showAdminError);
}

function openAddProduct() {
  currentEditId = null;
  document.getElementById('productModalTitle').textContent = 'Add Product';
  document.getElementById('pfId').value = ''; document.getElementById('pfId').disabled = false;
  document.getElementById('pfName').value = ''; document.getElementById('pfPrice').value = '';
  document.getElementById('pfStock').value = '10'; document.getElementById('pfTag').value = 'Ready-Made';
  document.getElementById('pfImage').value = ''; document.getElementById('pfDescription').value = '';
  document.getElementById('productModal').classList.add('open');
  document.getElementById('productModalSave').onclick = saveProduct;
}

function openEditProduct(id) {
  currentEditId = id;
  currentEditProduct = null;
  document.getElementById('productModalTitle').textContent = 'Edit Product';
  document.getElementById('pfId').disabled = true;
  api('/products').then(function (d) {
    if (!d.status) return;
    var p = d.products.find(function (x) { return x.id === id; });
    if (!p) return;
    currentEditProduct = p;
    document.getElementById('pfId').value = p.id; document.getElementById('pfName').value = p.name;
    document.getElementById('pfPrice').value = p.price; document.getElementById('pfStock').value = p.stock;
    document.getElementById('pfTag').value = p.tag; document.getElementById('pfImage').value = p.image || '';
    document.getElementById('pfDescription').value = p.description || '';
  }).catch(showAdminError);
  document.getElementById('productModal').classList.add('open');
  document.getElementById('productModalSave').onclick = saveProduct;
}

function saveProduct() {
  var id = document.getElementById('pfId').value.trim();
  var name = document.getElementById('pfName').value.trim();
  var price = parseFloat(document.getElementById('pfPrice').value);
  if (!id || !name || !price) { alert('ID, Name, and Price are required.'); return; }
  var body;
  if (currentEditId && currentEditProduct) {
    body = {};
    var fields = ['name', 'price', 'stock', 'tag', 'image', 'description', 'currency'];
    var vals = { name: name, price: price, stock: parseInt(document.getElementById('pfStock').value) || 0, tag: document.getElementById('pfTag').value, image: document.getElementById('pfImage').value.trim(), description: document.getElementById('pfDescription').value.trim(), currency: 'KES' };
    for (var k = 0; k < fields.length; k++) {
      var key = fields[k];
      if (vals[key] !== currentEditProduct[key]) body[key] = vals[key];
    }
  } else {
    body = { id: id, name: name, price: price, stock: parseInt(document.getElementById('pfStock').value) || 0, tag: document.getElementById('pfTag').value, image: document.getElementById('pfImage').value.trim(), description: document.getElementById('pfDescription').value.trim(), currency: 'KES' };
  }
  var promise = currentEditId ? api('/products/' + currentEditId, { method: 'PATCH', body: body }) : api('/products', { method: 'POST', body: body });
  promise.then(function (d) {
    if (d.status) { closeModal('productModal'); loadProducts(); }
    else { alert('Error: ' + (d.error || 'Failed')); }
  }).catch(showAdminError);
}

function deleteProduct(id) {
  if (!confirm('Delete "' + id + '"?')) return;
  api('/products/' + id, { method: 'DELETE' }).then(function (d) { if (d.status) loadProducts(); else alert(d.error || 'Failed'); }).catch(showAdminError);
}

/* ───── Image Upload ───── */

function uploadImage(input) {
  var file = input.files[0];
  if (!file) return;
  var status = document.getElementById('pfUploadStatus');
  status.textContent = 'Uploading...';
  var fd = new FormData();
  fd.append('image', file);
  fetch('/api/admin/upload', { method: 'POST', headers: { 'x-admin-token': TOKEN }, body: fd })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.status && d.url) {
        document.getElementById('pfImage').value = d.url;
        status.innerHTML = 'Uploaded <span style="color:#FFD700;">✓</span>';
        setTimeout(function () { status.textContent = ''; }, 3000);
      } else {
        status.textContent = 'Upload failed: ' + (d.error || 'unknown');
      }
    })
    .catch(function () { status.textContent = 'Upload error — check connection'; });
}

/* ───── Orders ───── */

function loadOrders() {
  api('/orders').then(function (d) {
    if (!d.status) return;
    var html = '';
    if (d.orders.length === 0) {
      html = '<tr><td colspan="7" class="empty">No orders yet</td></tr>';
    } else {
      d.orders.forEach(function (o) {
        var items = o.items || [];
        var itemsLabel = items.length > 0
          ? items.map(function (i) { return esc(i.name || i.productName || 'Item') + ' x' + (i.quantity || 1); }).join(', ')
          : esc(o.product_name || '—');
        html += '<tr class="order-row" onclick="toggleOrderDetail(\'' + esc(o.id) + '\')">' +
          '<td style="font-family:monospace;font-size:0.75rem;color:#666;">' + esc(o.id) + '</td>' +
          '<td>' + esc(o.shipping?.name || '—') + '<br><span style="font-size:0.7rem;color:#555;">' + esc(o.shipping?.email || '') + '</span></td>' +
          '<td style="max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + itemsLabel + '">' + itemsLabel + '</td>' +
          '<td style="color:#FFD700;">KES ' + (o.amount || 0).toLocaleString() + '</td>' +
          '<td><span class="badge ' + (o.status || 'pending') + '">' + esc(o.status || 'pending') + '</span></td>' +
          '<td><span class="badge ' + ((o.shipping_status || 'Pending').toLowerCase().replace(/\s+/g, '-')) + '">' + esc(o.shipping_status || 'Pending') + '</span></td>' +
          '<td style="font-size:0.75rem;color:#666;">' + new Date(o.created_at || o.createdAt).toLocaleDateString() + '</td></tr>';
        html += '<tr id="detail-' + esc(o.id) + '" style="display:none;"><td colspan="7"><div class="order-detail open">' +
          '<strong>Items:</strong><br>';
        if (items.length > 0) {
          items.forEach(function (i) {
            html += '&nbsp;&nbsp;' + esc(i.name || i.productName || 'Item') + ' x' + (i.quantity || 1) + ' - KES ' + ((i.price || 0) * (i.quantity || 1)).toLocaleString() + '<br>';
          });
        } else {
          html += '&nbsp;&nbsp;' + esc(o.product_name || '—') + '<br>';
        }
        html += '<strong>Phone:</strong> ' + esc(o.shipping?.phone || '—') + '<br>' +
          '<strong>Address:</strong> ' + esc(o.shipping?.address || '—') + '<br>' +
          '<strong>City:</strong> ' + esc(o.shipping?.city || '—') + '<br>' +
          '<strong>Country:</strong> ' + esc(o.shipping?.country || '—') + '<br>' +
          '<strong>Postal Code:</strong> ' + esc(o.shipping?.postalCode || '—') + '<br>' +
          '<strong>Notes:</strong> ' + esc(o.shipping?.notes || '—') + '<br>' +
          '<strong>Payment Ref:</strong> ' + esc(o.payment_reference || '—') + '<br>' +
          '<strong>Ship Status:</strong> <span id="shipStatus-' + esc(o.id) + '">' + esc(o.shipping_status || 'Pending') + '</span>' +
          ' <button onclick="updateShipStatus(\'' + esc(o.id) + '\')" style="font-size:0.7rem;padding:2px 8px;background:#333;color:#FFD700;border:none;border-radius:3px;cursor:pointer;">Update</button>' +
          (o.status === 'paid' || o.status === 'cancelled' ? '' :
            ' <button onclick="cancelOrder(\'' + esc(o.id) + '\')" style="font-size:0.7rem;padding:2px 8px;background:#3a2020;color:#ff8a8a;border:none;border-radius:3px;cursor:pointer;">Cancel &amp; Restock</button>') + '<br>' +
          '<strong>Ordered:</strong> ' + new Date(o.created_at || o.createdAt).toLocaleString() + '</div></td></tr>';
      });
    }
    document.getElementById('ordersTableBody').innerHTML = html;
    document.getElementById('ordersCount').textContent = d.orders.length + ' / ' + (d.total || d.orders.length) + ' orders';
  }).catch(showAdminError);
}

function toggleOrderDetail(id) {
  var row = document.getElementById('detail-' + id);
  if (row) row.style.display = row.style.display === 'none' ? 'table-row' : 'none';
}

function updateShipStatus(id) {
  var statuses = ['Pending', 'Processing', 'Shipped', 'Delivered'];
  var current = document.getElementById('shipStatus-' + id).textContent;
  var next = statuses[(statuses.indexOf(current) + 1) % statuses.length];
  if (!confirm('Update shipping status for ' + id + ' from "' + current + '" to "' + next + '"?')) return;
  api('/orders/' + id, { method: 'PATCH', body: { status: undefined, shipping_status: next } }).then(function (d) {
    if (d.status) loadOrders(); else alert(d.error || 'Failed');
  }).catch(showAdminError);
}

function cancelOrder(id) {
  if (!confirm('Cancel order ' + id + ' and return its items to stock?')) return;
  api('/orders/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }).then(function (d) {
    if (!d.status) { alert(d.error || 'Failed to cancel order'); return; }
    loadOrders();
    loadProducts();
  }).catch(showAdminError);
}

/* ───── Messages ───── */

function loadMessages() {
  api('/messages').then(function (d) {
    if (!d.status) return;
    var html = '';
    d.messages.forEach(function (m) {
      html += '<tr>' +
        '<td>' + esc(m.name) + '</td>' +
        '<td><a href="mailto:' + esc(m.email) + '" style="color:#888;">' + esc(m.email) + '</a></td>' +
        '<td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + esc(m.message) + '">' + esc(m.message) + '</td>' +
        '<td style="font-size:0.75rem;color:#666;">' + new Date(m.created_at).toLocaleString() + '</td>' +
        '<td><span class="badge ' + (m.read ? 'stock-ok' : 'pending') + '">' + (m.read ? 'Read' : 'New') + '</span></td></tr>';
    });
    document.getElementById('messagesTableBody').innerHTML = html;
    document.getElementById('messagesCount').textContent = d.messages.length + ' / ' + (d.total || d.messages.length) + ' messages';
  }).catch(showAdminError);
}

/* ───── Accounts ───── */

function loadAccounts() {
  api('/accounts').then(function (d) {
    if (!d.status) return;
    var html = '';
    d.accounts.forEach(function (a) {
      var isSelf = currentUser && a.id === currentUser.id;
      html += '<tr>' +
        '<td>' + esc(a.username) + (isSelf ? ' <span style="color:#666;font-size:0.7rem;">(you)</span>' : '') + '</td>' +
        '<td><span class="badge ' + a.role + '">' + esc(a.role) + '</span></td>' +
        '<td style="font-size:0.75rem;color:#666;">' + new Date(a.createdAt).toLocaleDateString() + '</td>' +
        '<td class="actions">' +
          (currentUser?.role === 'superadmin' && a.id !== 'master' ? '<button class="reset-pw" onclick="openResetPw(\'' + esc(a.id) + '\',\'' + esc(a.username) + '\')">Reset PW</button><button class="delete" onclick="deleteAccount(\'' + esc(a.id) + '\',\'' + esc(a.username) + '\')">Delete</button>' : '') +
        '</td></tr>';
    });
    document.getElementById('accountsTableBody').innerHTML = html;
    document.getElementById('accountsCount').textContent = d.accounts.length + ' accounts';
  }).catch(showAdminError);
}

function openCreateAccount() {
  document.getElementById('acUsername').value = '';
  document.getElementById('acPassword').value = '';
  document.getElementById('accountModal').classList.add('open');
}

function createAccount() {
  var username = document.getElementById('acUsername').value.trim();
  var password = document.getElementById('acPassword').value;
  if (!username || !password) { alert('Username and password required'); return; }
  api('/accounts', { method: 'POST', body: { username: username, password: password } }).then(function (d) {
    if (!d.status) { alert(d.error || 'Failed'); return; }
    closeModal('accountModal');
    loadAccounts();
  }).catch(showAdminError);
}

function openResetPw(id, username) {
  resetTargetId = id;
  document.getElementById('resetTargetName').textContent = username;
  document.getElementById('resetNewPw').value = '';
  document.getElementById('resetPwModal').classList.add('open');
}

function resetPassword() {
  var newPw = document.getElementById('resetNewPw').value;
  if (!newPw || newPw.length < 6) { alert('Password must be at least 6 characters'); return; }
  api('/accounts/' + resetTargetId + '/reset-password', { method: 'POST', body: { newPassword: newPw } }).then(function (d) {
    if (!d.status) { alert(d.error || 'Failed'); return; }
    closeModal('resetPwModal');
    alert('Password reset successfully');
  }).catch(showAdminError);
}

function deleteAccount(id, username) {
  if (!confirm('Delete account "' + username + '"?')) return;
  api('/accounts/' + id, { method: 'DELETE' }).then(function (d) {
    if (!d.status) { alert(d.error || 'Failed'); return; }
    loadAccounts();
  }).catch(showAdminError);
}

function changePassword() {
  var current = document.getElementById('changeCurrentPw').value;
  var newPw = document.getElementById('changeNewPw').value;
  if (!current || !newPw) { alert('Fill in both fields'); return; }
  if (newPw.length < 6) { alert('Password must be at least 6 characters'); return; }
  api('/accounts/' + currentUser.id + '/password', { method: 'PATCH', body: { currentPassword: current, newPassword: newPw } }).then(function (d) {
    var el = document.getElementById('pwChangeSuccess');
    if (d.status) {
      el.textContent = 'Password updated successfully';
      el.className = 'success-msg show';
      document.getElementById('changeCurrentPw').value = '';
      document.getElementById('changeNewPw').value = '';
      setTimeout(function () { el.className = 'success-msg'; }, 3000);
    } else {
      alert(d.error || 'Failed to update password');
    }
  }).catch(showAdminError);
}

/* ───── Shared ───── */

function closeModal(id) { document.getElementById(id).classList.remove('open'); }

function esc(s) {
  if (s == null) return '';
  var d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') document.querySelectorAll('.modal.open').forEach(function (m) { m.classList.remove('open'); });
});
