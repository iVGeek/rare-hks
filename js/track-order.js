(function () {
      var token = new URLSearchParams(window.location.search).get('token');
      var body = document.getElementById('body');
      var subtitle = document.getElementById('subtitle');
      function esc(s) { if (s == null) return ''; var d = document.createElement('div'); d.textContent = String(s); return d.innerHTML; }
      function showError(msg) {
        subtitle.textContent = 'We could not find that order.';
        body.innerHTML = '<p class="error">' + esc(msg || 'Invalid tracking link.') + '</p><p style="text-align:center"><a class="btn" href="/">Back to shop</a></p>';
      }
      if (!token) { showError('Missing tracking token.'); return; }
      fetch('/api/track-order?token=' + encodeURIComponent(token))
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (!res.ok || !res.d.status || !res.d.order) { showError(res.d.error || 'Order not found.'); return; }
          var o = res.d.order;
          subtitle.textContent = 'Order #' + (o.id || '');
          var items = (o.items || []).map(function (it) {
            return '<div class="item"><span class="item-name">' + esc(it.productName || 'Cap') + ' × ' + esc(it.quantity || 1) + '</span><span class="item-meta">KES ' + esc(((it.price||0)*(it.quantity||1)).toLocaleString()) + '</span></div>';
          }).join('');
          var statusClass = ['paid','pending','cancelled','expired'].indexOf(o.status) > -1 ? o.status : 'pending';
          body.innerHTML =
            '<div class="row"><span>Payment</span><span class="status ' + statusClass + '">' + esc(o.status || 'pending') + '</span></div>' +
            '<div class="row"><span>Shipping</span><span>' + esc(o.shipping_status || 'Pending') + '</span></div>' +
            '<div class="row"><span>Placed</span><span>' + esc(o.created_at ? new Date(o.created_at).toLocaleString() : '—') + '</span></div>' +
            '<div class="items">' + (items || '<p class="muted">No items</p>') + '</div>' +
            '<div class="total"><span>Total</span><span>KES ' + esc((o.amount || 0).toLocaleString()) + '</span></div>' +
            '<p class="muted">Need help? Email <a href="mailto:rarehooks@gmail.com" style="color:#FFD700">rarehooks@gmail.com</a></p>' +
            '<p style="text-align:center"><a class="btn" href="/">Continue shopping</a></p>';
        })
        .catch(function () { showError('Connection error. Please try again.'); });
    })();
