(function () {
      var mainCard = document.getElementById('mainCard');
      var loadingCard = document.getElementById('loadingCard');
      var ref = new URLSearchParams(window.location.search).get('reference');

      function esc(s) {
        if (s == null) return '';
        var d = document.createElement('div');
        d.textContent = s;
        return d.innerHTML;
      }

      /* Only absolute http(s) URLs are safe to use as an image source. */
      function safeImageUrl(u) {
        var s = String(u || '').trim();
        return /^https?:\/\/[^\s"'<>]+$/i.test(s) ? esc(s) : '';
      }

      function showLoading(show) {
        if (loadingCard) loadingCard.style.display = show ? '' : 'none';
        if (mainCard) mainCard.style.display = show ? 'none' : '';
      }

      /* Reuse the receipt card as a clear error state — never show a fake receipt. */
      function showError(msg) {
        showLoading(false);
        if (!mainCard) return;
        var header = mainCard.querySelector('.card-header');
        if (header) {
          header.innerHTML =
            '<div class="checkmark warning"><svg viewBox="0 0 24 24" fill="none" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 8v5"/><path d="M12 17h.01"/></svg></div>' +
            '<h1 class="warning">Payment Not Confirmed</h1>' +
            '<p id="paymentErrorMessage"></p>' +
            '<p style="margin-top:16px;"><a href="/" style="color:#FFD700;">Continue Shopping →</a></p>';
          var msgEl = document.getElementById('paymentErrorMessage');
          if (msgEl) msgEl.textContent = msg || 'We could not confirm your payment.';
        }
        var body = mainCard.querySelector('.card-body');
        var footer = mainCard.querySelector('.card-footer');
        if (body) body.style.display = 'none';
        if (footer) footer.style.display = 'none';
        mainCard.style.display = '';
      }

      function showSuccess() {
        showLoading(false);
        if (mainCard) mainCard.style.display = '';
      }

      if (!ref) {
        showError('Missing payment reference. Please return through the link in your payment confirmation.');
        return;
      }

      document.getElementById('ref').textContent = 'Ref: ' + ref;
      showLoading(true);

      function readResponse(r) {
        return r.json().catch(function () { return {}; }).then(function (body) {
          if (!r.ok) throw new Error((body && body.error) || 'Payment confirmation failed');
          return body || {};
        });
      }

      fetch('/api/confirm-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: ref }),
      })
        .then(readResponse)
        .then(function (d) {
          if (!d.status || !d.order) {
            showError(d.error || 'We could not confirm your payment. Please contact support if you were charged.');
            return;
          }
          var o = d.order;
          document.getElementById('orderIdDisplay').textContent = '#' + (o.id || '—');

          /* Items — every dynamic value is escaped before entering innerHTML */
          var items = o.items || [];
          var itemsHtml = '';
          if (items.length > 0) {
            itemsHtml += '<div class="section-title">Items</div>';
            items.forEach(function (it) {
              var subtotal = (it.price || 0) * (it.quantity || 1);
              itemsHtml += '<div class="item-row">' +
                '<img src="' + safeImageUrl(it.image) + '" alt="" class="item-img" loading="lazy">' +
                '<div class="item-info"><div class="item-name">' + esc(it.productName || 'Cap') + '</div><div class="item-qty">x' + esc(it.quantity || 1) + '</div></div>' +
                '<div class="item-price">KES ' + esc(subtotal.toLocaleString()) + '</div></div>';
            });
            itemsHtml += '<div class="total-row"><span>Total</span><span>KES ' + esc((o.amount || 0).toLocaleString()) + '</span></div>';
          } else {
            itemsHtml += '<div class="item-row"><div class="item-info"><div class="item-name">' + esc(o.product_name || 'Cap') + '</div></div><div class="item-price">KES ' + esc((o.amount || 0).toLocaleString()) + '</div></div>';
          }
          document.getElementById('orderItems').innerHTML = itemsHtml;

          /* Shipping */
          var s = o.shipping || {};
          document.getElementById('shipName').textContent = s.name || '—';
          document.getElementById('shipAddress').textContent = (s.address || '') + (s.city ? ', ' + s.city : '') + (s.country ? ', ' + s.country : '');
          document.getElementById('shipContact').textContent = (s.email || '') + (s.phone ? ' · ' + s.phone : '');

          /* Status bubbles */
          document.getElementById('paymentStatus').textContent = o.status === 'paid' ? 'Paid ✓' : 'Pending';
          document.getElementById('shippingStatus').textContent = o.shipping_status || 'Pending';

          showSuccess();
          if (d.trackingToken) {
            var footer = mainCard.querySelector('.card-footer');
            if (footer) {
              var link = document.createElement('p');
              link.style.marginTop = '12px';
              link.innerHTML = '<a href="/track-order.html?token=' + encodeURIComponent(d.trackingToken) + '" style="color:#888;font-size:0.8rem;text-decoration:underline;">Track this order</a>';
              footer.appendChild(link);
            }
          }
        })
        .catch(function (err) {
          showError(err && err.message ? err.message : 'Connection error. Please try again.');
        });
    })();
