import { Router } from 'express';
import axios from 'axios';
import { getProducts } from '../db/store.js';
import { resolveItems } from '../utils/pricing.js';
import { cleanString, isValidEmail } from '../utils/validate.js';
import { createLimiter } from '../utils/rateLimit.js';

const router = Router();
const PAYSTACK_SECRET = process.env.PAYSTACK_SECRET_KEY;
const BASE = 'https://api.paystack.co';
const REFERENCE_RE = /^[A-Za-z0-9_-]{1,100}$/;
const paymentLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 30 });

router.post('/initialize-payment', async (req, res) => {
  try {
    const limit = paymentLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many payment requests — try again later' });
    }
    if (!PAYSTACK_SECRET) return res.status(500).json({ error: 'Payments are not configured' });
    const body = req.body || {};
    const email = cleanString(body.email, 180);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'A valid email is required' });
    }

    const metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};
    const productId = cleanString(body.productId, 120);
    const productName = cleanString(body.productName, 200);
    const rawItems = Array.isArray(metadata.items) && metadata.items.length
      ? metadata.items
      : (productId ? [{ productId, quantity: 1 }] : []);

    if (rawItems.length === 0) return res.status(400).json({ error: 'Cart is empty' });

    /* Resolve every price against our own catalog — the client's price is ignored. */
    const products = await getProducts();
    const cart = resolveItems(rawItems, products);
    if (cart.error) return res.status(400).json({ error: cart.error });

    const baseUrl = req.headers['x-forwarded-proto']
      ? `${req.headers['x-forwarded-proto']}://${req.get('host')}`
      : `${req.protocol}://${req.get('host')}`;

    const response = await axios.post(
      `${BASE}/transaction/initialize`,
      {
        email,
        amount: Math.round(cart.total * 100),
        currency: 'KES',
        metadata: {
          productId: productId || cart.items[0].id,
          productName: productName || cart.items[0].name,
          items: cart.items,
        },
        callback_url: `${baseUrl}/payment-success.html`,
      },
      {
        headers: {
          Authorization: `Bearer ${PAYSTACK_SECRET}`,
          'Content-Type': 'application/json',
        },
      }
    );

    res.json(response.data);
  } catch (err) {
    console.error('Paystack init error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Payment initialization failed' });
  }
});

router.get('/verify-payment/:reference', async (req, res) => {
  try {
    const limit = paymentLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many requests — try again later' });
    }
    if (!PAYSTACK_SECRET) return res.status(500).json({ error: 'Payments are not configured' });
    const reference = req.params.reference;
    if (!REFERENCE_RE.test(reference)) {
      return res.status(400).json({ error: 'Invalid payment reference' });
    }

    const response = await axios.get(
      `${BASE}/transaction/verify/${reference}`,
      { headers: { Authorization: `Bearer ${PAYSTACK_SECRET}` } }
    );

    res.json(response.data);
  } catch (err) {
    console.error('Paystack verify error:', err.response?.data || err.message);
    res.status(500).json({ error: 'Payment verification failed' });
  }
});

export default router;
