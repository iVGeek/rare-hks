import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getProducts, getOrders, addMessage, addOrder, updateOrder, reserveStock,
  releaseStock, expireReservations, waitForStore, confirmOrderPaid,
} from './db/store.js';
import paymentRoutes from './routes/payments.js';
import ordersRoutes from './routes/orders.js';
import adminRoutes, { sendOrderConfirmation, sendEmail } from './routes/admin.js';
import uploadRoutes from './routes/upload.js';
import { resolveItems } from './utils/pricing.js';
import { validateContact, validateShipping, cleanString } from './utils/validate.js';
import { createLimiter } from './utils/rateLimit.js';
import { isValidWebhookSignature } from './utils/paystack.js';
import { makeTrackingToken, readTrackingToken } from './utils/track.js';

const app = express();
const PORT = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REFERENCE_RE = /^[A-Za-z0-9_-]{1,100}$/;

const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map((origin) => origin.trim()).filter(Boolean);

const contactLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 5 });
const orderLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const confirmingReferences = new Set();

async function sendAdminAlert(subject, text) {
  const to = process.env.ADMIN_EMAIL;
  if (!to) { console.warn('[ALERT]', subject, text); return; }
  try {
    await sendEmail({ to, subject: `[RAREHOOKS] ${subject}`, html: `<pre style="font-family:monospace;white-space:pre-wrap">${String(text).replace(/[<>&]/g, (c) => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]))}</pre>` });
  } catch (err) {
    console.error('[ALERT] Failed to send admin alert:', err.message);
  }
}

app.use(cors(allowedOrigins.length
  ? {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'x-admin-token'],
  }
  : { origin: false }));
app.use(express.json({
  limit: '100kb',
  verify: (req, _res, buf) => { req.rawBody = Buffer.from(buf); },
}));
app.set('trust proxy', true);

app.use((req, res, next) => {
  /* Static assets can be cached; pages and APIs must always be fresh. */
  if (/^\/(css|js|uploads)\//.test(req.path)) {
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
  } else {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
  }
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.set('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "img-src 'self' https: data:",
    // Style attributes remain in markup; script elements are externalized.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "style-src-attr 'unsafe-inline'",
    "font-src 'self' https://fonts.gstatic.com data:",
    "script-src 'self' https://unpkg.com",
    "script-src-attr 'unsafe-inline'",
    "connect-src 'self' https:",
    "frame-src https://checkout.paystack.com https://js.paystack.co",
    "form-action 'self'",
  ].join('; '));
  next();
});

/* Only public assets are served — source, config and db files stay private. */
const sendPage = (file) => (_req, res) => res.sendFile(path.join(__dirname, file));
app.get('/', sendPage('index.html'));
app.get('/admin', sendPage('admin.html'));
app.get('/payment-success.html', sendPage('payment-success.html'));
app.get('/track-order.html', sendPage('track-order.html'));
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

/* Liveness probe for uptime monitors. */
app.get('/api/health', (_req, res) => {
  res.json({ status: true, uptime: Math.round(process.uptime()), time: new Date().toISOString() });
});

/* Public, tokenized order tracking (no listing, no PII). */
app.get('/api/track-order', async (req, res) => {
  const orderId = readTrackingToken(req.query.token);
  if (!orderId) return res.status(400).json({ error: 'Invalid tracking link' });
  const order = (await getOrders()).find((o) => o.id === orderId);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  res.json({
    status: true,
    order: {
      id: order.id,
      status: order.status,
      shipping_status: order.shipping_status || 'Pending',
      amount: order.amount,
      currency: order.currency || 'KES',
      items: (order.items || []).map((i) => ({ productName: i.productName || i.name, quantity: i.quantity || 1, price: i.price || 0 })),
      created_at: order.created_at || order.createdAt,
      updated_at: order.updated_at || order.updatedAt,
    },
  });
});

/* Signed Paystack webhook — confirmed independently of the browser callback. */
app.post('/api/webhooks/paystack', async (req, res) => {
  if (!isValidWebhookSignature(req.rawBody, req.headers['x-paystack-signature'], process.env.PAYSTACK_SECRET_KEY)) {
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  if (req.body?.event !== 'charge.success') return res.json({ status: true, ignored: true });
  const reference = cleanString(req.body?.data?.reference, 100);
  if (!REFERENCE_RE.test(reference)) return res.json({ status: true, ignored: true });

  try {
    res.json(await confirmPaidOrder(reference));
  } catch (err) {
    console.error('Paystack webhook error:', err);
    res.status(500).json({ error: 'Webhook processing failed' });
  }
});

app.use('/api', paymentRoutes);
app.use('/api', ordersRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', uploadRoutes);

app.post('/api/contact', async (req, res) => {
  try {
    const limit = await contactLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many messages — try again later' });
    }

    const { valid, errors, value } = validateContact(req.body || {});
    if (!valid) return res.status(400).json({ error: errors[0] });

    await addMessage({ id: Date.now(), ...value, read: false, created_at: new Date().toISOString() });
    console.log('Contact inquiry:', value.name, value.email);
    res.json({ status: true, message: 'Inquiry received' });
  } catch (err) {
    console.error('Contact error:', err);
    res.status(500).json({ error: 'Failed to save inquiry' });
  }
});

app.get('/api/products', async (_req, res) => {
  const products = await getProducts();
  res.json(products);
});

/* Orders created before payment — totals are re-verified against our catalog
   and stock is reserved immediately so two checkouts cannot oversell. */
app.post('/api/create-order', async (req, res) => {
  try {
    const limit = await orderLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many order requests — try again later' });
    }
    const body = req.body || {};
    const { valid, errors, value: shipping } = validateShipping(body.shipping);
    if (!valid) return res.status(400).json({ error: errors[0] });

    const reference = cleanString(body.paymentReference, 100);
    if (!REFERENCE_RE.test(reference)) {
      return res.status(400).json({ error: 'Valid payment reference required' });
    }

    const existing = (await getOrders()).find((o) => o.payment_reference === reference);
    if (existing) {
      return res.json({ status: true, orderId: existing.id, order: existing, trackingToken: makeTrackingToken(existing.id), existing: true });
    }

    const productId = cleanString(body.productId, 120);
    const rawItems = Array.isArray(body.items) && body.items.length
      ? body.items
      : (productId ? [{ productId, quantity: 1 }] : []);
    if (rawItems.length === 0) return res.status(400).json({ error: 'Cart is empty' });

    const cart = resolveItems(rawItems, await getProducts());
    if (cart.error) return res.status(400).json({ error: cart.error });

    const requestedAmount = Number(body.amount);
    if (!Number.isFinite(requestedAmount) || Math.round(requestedAmount) !== Math.round(cart.total)) {
      return res.status(400).json({ error: 'Order amount does not match the current catalog' });
    }

    const reservation = await reserveStock(cart.items);
    if (!reservation.ok) return res.status(400).json({ error: reservation.error });

    const orderId = 'ORD-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).substring(2, 6).toUpperCase();
    const order = {
      id: orderId,
      product_id: productId || cart.items[0].id,
      product_name: cart.items[0].name,
      items: cart.items,
      amount: cart.total,
      currency: 'KES',
      payment_reference: reference,
      shipping,
      status: 'pending',
      shipping_status: 'Pending',
      stock_reserved: true,
      admin_notes: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    try {
      await addOrder(order);
    } catch (err) {
      await releaseStock(cart.items);
      throw err;
    }
    console.log('Order created:', orderId, '(pending payment)');
    res.json({ status: true, orderId, order, trackingToken: makeTrackingToken(orderId) });
  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Failed to create order' });
  }
});

/* Shared by the callback page and the signed webhook. Idempotent once paid. */
async function confirmPaidOrder(reference) {
  if (confirmingReferences.has(reference)) {
    return { status: false, error: 'Payment confirmation already in progress' };
  }
  confirmingReferences.add(reference);
  try {
  const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;
  if (!PAYSTACK_SECRET) return { status: false, error: 'Payments are not configured' };

  const paystackRes = await fetch(`https://api.paystack.co/transaction/verify/${reference}`, {
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` },
  });
  const paystackData = await paystackRes.json().catch(() => null);

  if (!paystackData || !paystackData.status || !paystackData.data || paystackData.data.status !== 'success') {
    return { status: false, error: 'Payment not confirmed' };
  }

  const order = (await getOrders()).find((o) => o.payment_reference === reference);
  if (!order) return { status: false, error: 'Order not found' };
  if (order.status === 'paid') return { status: true, order, alreadyConfirmed: true, trackingToken: makeTrackingToken(order.id) };

  const paidAmount = Number(paystackData.data.amount) / 100;
  if (Math.round(paidAmount) !== Math.round(Number(order.amount))
    || (paystackData.data.currency || 'KES').toUpperCase() !== (order.currency || 'KES').toUpperCase()) {
    console.error(`Payment mismatch for ${order.id}: paid ${paidAmount}, expected ${order.amount}`);
    return { status: false, error: 'Payment amount does not match the order' };
  }

  /* A customer can still pay after the reservation window: re-reserve if stock
     remains, otherwise tell them to contact support for a refund. */
  if (order.status === 'expired') {
    const retry = await reserveStock(order.items || []);
    if (!retry.ok) {
      console.error('[ALERT] Paid-after-expiry but stock unavailable; manual refund required', { orderId: order.id, reference: order.payment_reference, email: order.shipping?.email, amount: order.amount });
      sendAdminAlert('Manual refund required: ' + order.id, `Order ${order.id} (${order.payment_reference}) was paid after reservation expiry but stock could not be re-reserved. Amount: ${order.amount} ${order.currency || 'KES'}. Customer: ${order.shipping?.email || 'unknown'}.`).catch(() => {});
      return { status: false, error: 'Reservation expired and stock is no longer available - contact support for a refund' };
    }
    await updateOrder(order.id, { status: 'pending', stock_reserved: true, updated_at: new Date().toISOString() });
    order.status = 'pending';
    order.stock_reserved = true;
  }

  /* Legacy orders (created before reservations) reserve stock here instead. */
  if (!order.stock_reserved) {
    const reservation = await reserveStock(order.items || []);
    if (!reservation.ok) return { status: false, error: reservation.error };
    await updateOrder(order.id, { stock_reserved: true });
    order.stock_reserved = true;
  }

  const confirmed = await confirmOrderPaid(order.id, order.payment_reference || reference);
  if (!confirmed.ok && confirmed.reason !== 'not_confirmable') {
    return { status: false, error: 'Order could not be confirmed' };
  }
  order.status = 'paid';
  order.updated_at = new Date().toISOString();
  order.stock_reserved = true;

  const trackingToken = makeTrackingToken(order.id);
  const baseUrl = process.env.PUBLIC_BASE_URL || '';
  const trackingUrl = trackingToken && baseUrl ? `${baseUrl.replace(/\/$/, '')}/track-order.html?token=${encodeURIComponent(trackingToken)}` : '';
  sendOrderConfirmation(order, trackingUrl).then((sent) => {
    console.log(`Payment confirmed for ${order.id}: email ${sent ? 'sent' : 'not sent (Gmail not configured)'}`);
  }).catch((err) => {
    console.error(`Order ${order.id}: email error:`, err.message);
  });

  return { status: true, order, trackingToken };
  } finally {
    confirmingReferences.delete(reference);
  }
}

app.post('/api/confirm-payment', async (req, res) => {
  try {
    const limit = await orderLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many requests — try again later' });
    }
    const reference = cleanString(req.body?.reference, 100);
    if (!REFERENCE_RE.test(reference)) {
      return res.status(400).json({ error: 'Valid payment reference required' });
    }
    res.json(await confirmPaidOrder(reference));
  } catch (err) {
    console.error('Confirm payment error:', err);
    res.status(500).json({ error: 'Payment confirmation failed' });
  }
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found' }));

app.use((err, _req, res, _next) => {
  const badJson = err.type === 'entity.parse.failed';
  if (!badJson) console.error('Request error:', err.message);
  res.status(badJson ? 400 : 500).json({ error: badJson ? 'Invalid JSON body' : 'Internal server error' });
});

await waitForStore();

/* Release any reservations that expired while the server was down. */
expireReservations().catch((err) => console.warn('Startup expiry error:', err.message));

/* Every five minutes, release stock held by abandoned pending orders. */
const expiryTimer = setInterval(() => {
  expireReservations()
    .then((count) => { if (count) console.log(`Released ${count} expired order reservation(s)`); })
    .catch((err) => console.warn('Reservation expiry error:', err.message));
}, 5 * 60 * 1000);
expiryTimer.unref();

app.listen(PORT, () => {
  console.log(`RAREHOOKS running on http://localhost:${PORT}`);
});
