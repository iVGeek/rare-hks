import { Router } from 'express';
import nodemailer from 'nodemailer';
import {
  getAdmins, getProducts, getOrders, getMessages, addProduct, updateProduct,
  deleteProduct, updateOrder, addAdmin, updateAdmin, deleteAdmin, markMessageRead,
  releaseStock,
} from '../db/store.js';
import { hashPassword, verifyPassword, needsUpgrade, escapeHtml, safeUrl } from '../utils/security.js';
import { cleanString, isValidEmail } from '../utils/validate.js';
import { createLimiter } from '../utils/rateLimit.js';
import { issueSession, verifySession } from '../utils/session.js';
import { generateResetCode, isValidResetCode } from '../utils/resetCode.js';
import { makeTrackingToken } from '../utils/track.js';

const router = Router();

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
}

/* ───── Email transport ───── */

function createTransporter() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  return nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
}

async function sendEmail(to, subject, html) {
  const transporter = createTransporter();
  if (!transporter) {
    console.log(`[EMAIL] To: ${to} | Subject: ${subject} | Body: ${html.replace(/<[^>]*>/g, ' ').trim().substring(0, 200)}`);
    return false;
  }
  try {
    await transporter.sendMail({ from: `"RAREHOOKS Admin" <${process.env.GMAIL_USER}>`, to, subject, html });
    return true;
  } catch (err) {
    console.error('Email send error:', err.message);
    return false;
  }
}

/* ───── Sessions & limiters ───── */

const loginLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 10 });
const forgotLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 3 });
const resetAttemptLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 5 });

/* ───── Auth middleware ───── */

async function requireAuth(req, res, next) {
  try {
    const token = req.headers['x-admin-token'] || req.query.token;
    const admins = await getAdmins();
    let session = null;
    for (const admin of admins) {
      session = verifySession(token, admin);
      if (session) break;
    }
    if (!session) return res.status(401).json({ error: 'Unauthorized or expired session' });

    req.admin = session;
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ error: 'Authentication error' });
  }
}

/* ───── Login / Logout ───── */

router.post('/login', async (req, res) => {
  try {
    const limit = await loginLimiter(req.ip || 'unknown');
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many attempts — try again later' });
    }

    const body = req.body || {};
    const username = cleanString(body.username, 120) || null;
    const password = typeof body.password === 'string' ? body.password : '';
    if (!password) return res.status(400).json({ error: 'Password required' });

    const admins = await getAdmins();
    let user = null;
    let passwordOk = false;

    if (username) {
      user = admins.find((a) => a.username === username);
      if (user) passwordOk = await verifyPassword(password, user.password_hash);
    } else {
      /* Legacy "master-only" login: find the admin whose hash matches. */
      for (const admin of admins) {
        if (await verifyPassword(password, admin.password_hash)) {
          user = admin;
          passwordOk = true;
          break;
        }
      }
    }

    if (!user || !passwordOk) return res.status(401).json({ error: 'Invalid credentials' });

    if (needsUpgrade(user.password_hash)) {
      await updateAdmin(user.id, { password_hash: await hashPassword(password) });
    }

    const token = issueSession(user);
    res.json({
      status: true,
      token,
      user: { id: user.id, username: user.username, role: user.role },
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

/* Tokens are stateless: the client simply discards its copy on logout. */
router.post('/logout', requireAuth, (_req, res) => {
  res.json({ status: true });
});

router.get('/session', requireAuth, (req, res) => {
  res.json({ status: true, user: req.admin });
});

/* ───── Forgot / Reset Password ───── */

router.post('/forgot-password', async (req, res) => {
  try {
    const email = cleanString(req.body?.email, 180).toLowerCase();
    if (!isValidEmail(email)) return res.status(400).json({ error: 'A valid admin email is required' });

    const limit = forgotLimiter(`${email}:${req.ip || 'unknown'}`);
    if (!limit.allowed) {
      res.set('Retry-After', String(Math.ceil(limit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many requests — try again later' });
    }

    const admins = await getAdmins();
    const admin = admins.find((a) => (a.email || '').toLowerCase() === email);

    /* Always return the same message so callers cannot enumerate accounts. */
    if (!admin) {
      return res.json({ status: true, message: 'If the address matches an admin account, a code has been sent.' });
    }

    const code = generateResetCode(email, admin);
    if (!code) return res.status(500).json({ error: 'Reset codes are not configured' });

    const html = `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px;background:#0A0A0A;color:#F7F7F7;border-radius:12px;border:1px solid rgba(255,215,0,0.15);">
        <h1 style="color:#FFD700;font-size:1.5rem;margin:0 0 8px;">RAREHOOKS</h1>
        <p style="color:#888;margin:0 0 24px;">Password Reset Code</p>
        <div style="background:#1A1A1A;border-radius:8px;padding:24px;text-align:center;">
          <p style="color:#888;margin:0 0 8px;">Your verification code</p>
          <div style="font-size:2.5rem;font-weight:700;letter-spacing:0.2em;color:#FFD700;font-family:monospace;">${code}</div>
          <p style="color:#555;font-size:0.8rem;margin:16px 0 0;">Valid for 15–30 minutes</p>
        </div>
        <p style="color:#555;font-size:0.75rem;margin-top:24px;">If you didn't request this, ignore this email.</p>
      </div>`;

    const sent = await sendEmail(email, 'RAREHOOKS — Password Reset Code', html);
    if (!sent) console.warn(`[RESET] Email not configured — reset code for ${email}: ${code}`);
    res.json({
      status: true,
      message: sent
        ? 'Code sent to email'
        : 'Email not configured — check the server log for the code',
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Failed to send code' });
  }
});

router.post('/reset-password', async (req, res) => {
  try {
    const body = req.body || {};
    const email = cleanString(body.email, 180).toLowerCase();
    const code = cleanString(body.code, 10);
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!email || !code || !newPassword) {
      return res.status(400).json({ error: 'Email, code, and new password required' });
    }
    if (newPassword.length < 6 || newPassword.length > 200) {
      return res.status(400).json({ error: 'Password must be between 6 and 200 characters' });
    }

    const attemptLimit = resetAttemptLimiter(`${email}:${req.ip || 'unknown'}`);
    if (!attemptLimit.allowed) {
      res.set('Retry-After', String(Math.ceil(attemptLimit.retryAfterMs / 1000)));
      return res.status(429).json({ error: 'Too many incorrect attempts — try again later' });
    }

    const admins = await getAdmins();
    const admin = admins.find((a) => (a.email || '').toLowerCase() === email);
    if (!admin) return res.status(400).json({ error: 'Invalid or expired code' });
    if (!isValidResetCode(email, admin, code)) {
      return res.status(400).json({ error: 'Invalid or expired code' });
    }

    await updateAdmin(admin.id, { password_hash: await hashPassword(newPassword) });
    /* Sessions embed a password fingerprint, so this invalidates old tokens. */

    const confirmHtml = `
      <div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:32px;background:#0A0A0A;color:#F7F7F7;border-radius:12px;border:1px solid rgba(0,200,83,0.15);">
        <h1 style="color:#FFD700;font-size:1.5rem;margin:0 0 8px;">RAREHOOKS</h1>
        <p style="color:#00c853;margin:0 0 24px;">Password Reset Successful</p>
        <div style="background:#1A1A1A;border-radius:8px;padding:24px;">
          <p style="color:#ccc;margin:0;">Your admin password has been changed for ${escapeHtml(email)}. If you did not make this change, contact support immediately.</p>
        </div>
      </div>`;

    sendEmail(email, 'RAREHOOKS — Password Changed', confirmHtml);
    res.json({ status: true, message: 'Password reset successful' });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Failed to reset password' });
  }
});

/* ───── Account Management ───── */

router.get('/accounts', requireAuth, async (_req, res) => {
  const admins = await getAdmins();
  const safe = admins.map((a) => ({
    id: a.id,
    username: a.username,
    email: a.email || null,
    role: a.role,
    created_at: a.created_at || a.createdAt,
  }));
  res.json({ status: true, accounts: safe });
});

router.post('/accounts', requireAuth, async (req, res) => {
  if (req.admin.role !== 'superadmin') {
    return res.status(403).json({ error: 'Only the master admin can create accounts' });
  }

  const username = cleanString(req.body?.username, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const email = cleanString(req.body?.email, 180).toLowerCase();

  if (!username || !password) return res.status(400).json({ error: 'Username and password required' });
  if (password.length < 6 || password.length > 200) {
    return res.status(400).json({ error: 'Password must be between 6 and 200 characters' });
  }
  if (email && !isValidEmail(email)) return res.status(400).json({ error: 'Invalid email address' });

  const admins = await getAdmins();
  if (admins.find((a) => a.username === username)) return res.status(400).json({ error: 'Username already exists' });
  if (email && admins.find((a) => (a.email || '').toLowerCase() === email)) {
    return res.status(400).json({ error: 'Email already in use' });
  }

  const newAdmin = {
    id: generateId(),
    username,
    email: email || null,
    password_hash: await hashPassword(password),
    role: 'admin',
    created_at: new Date().toISOString(),
  };
  await addAdmin(newAdmin);

  res.json({
    status: true,
    account: { id: newAdmin.id, username, email: newAdmin.email, role: newAdmin.role, created_at: newAdmin.created_at },
  });
});

router.patch('/accounts/:id/password', requireAuth, async (req, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Current and new password required' });
  if (newPassword.length < 6 || newPassword.length > 200) {
    return res.status(400).json({ error: 'Password must be between 6 and 200 characters' });
  }

  const admins = await getAdmins();
  const admin = admins.find((a) => a.id === req.admin.id);
  if (!admin) return res.status(404).json({ error: 'Account not found' });
  if (!(await verifyPassword(currentPassword, admin.password_hash))) {
    return res.status(401).json({ error: 'Current password is incorrect' });
  }

  await updateAdmin(req.admin.id, { password_hash: await hashPassword(newPassword) });
  res.json({ status: true, message: 'Password updated' });
});

router.post('/accounts/:id/reset-password', requireAuth, async (req, res) => {
  if (req.admin.role !== 'superadmin') return res.status(403).json({ error: 'Only master admin can reset passwords' });

  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (newPassword.length < 6 || newPassword.length > 200) {
    return res.status(400).json({ error: 'Password must be between 6 and 200 characters' });
  }

  const updated = await updateAdmin(req.params.id, { password_hash: await hashPassword(newPassword) });
  if (!updated) return res.status(404).json({ error: 'Account not found' });
  res.json({ status: true, message: 'Password reset successful' });
});

router.delete('/accounts/:id', requireAuth, async (req, res) => {
  if (req.admin.role !== 'superadmin') return res.status(403).json({ error: 'Only master admin can delete accounts' });
  if (req.params.id === 'master') return res.status(400).json({ error: 'Cannot delete master account' });

  await deleteAdmin(req.params.id);
  res.json({ status: true });
});

/* ───── Products ───── */

router.get('/products', requireAuth, async (req, res) => {
  const q = cleanString(req.query.q, 120).toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 200));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  let products = await getProducts();
  if (q) products = products.filter((p) => [p.id, p.name, p.tag, p.description].some((v) => String(v || '').toLowerCase().includes(q)));
  const total = products.length;
  res.json({ status: true, total, products: products.slice(offset, offset + limit) });
});

router.post('/products', requireAuth, async (req, res) => {
  const body = req.body || {};
  const id = cleanString(body.id, 120);
  const name = cleanString(body.name, 200);
  if (!id || !name || !body.price) return res.status(400).json({ error: 'id, name, price are required' });

  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0) return res.status(400).json({ error: 'Invalid price' });

  const existing = await getProducts();
  if (existing.find((p) => p.id === id)) return res.status(400).json({ error: 'Product ID already exists' });

  const product = {
    id,
    name,
    price,
    currency: cleanString(body.currency, 10) || 'KES',
    tag: cleanString(body.tag, 40) || 'New',
    stock: Number.isFinite(Number(body.stock)) ? Math.max(0, Math.trunc(Number(body.stock))) : 0,
    image: safeUrl(body.image) || '',
    description: cleanString(body.description, 2000),
    created_at: new Date().toISOString(),
  };
  await addProduct(product);

  res.json({ status: true, product });
});

router.patch('/products/:id', requireAuth, async (req, res) => {
  const updates = {};
  for (const key of ['name', 'price', 'currency', 'tag', 'stock', 'image', 'description']) {
    if (req.body[key] !== undefined) {
      if (key === 'price' || key === 'stock') updates[key] = Number(req.body[key]);
      else if (key === 'image') updates[key] = safeUrl(req.body[key]) || '';
      else updates[key] = cleanString(req.body[key], key === 'description' ? 2000 : 200);
    }
  }
  if (updates.price !== undefined && (!Number.isFinite(updates.price) || updates.price < 0)) {
    return res.status(400).json({ error: 'Invalid price' });
  }
  if (updates.stock !== undefined) updates.stock = Math.max(0, Math.trunc(updates.stock) || 0);

  const result = await updateProduct(req.params.id, updates);
  if (!result) return res.status(404).json({ error: 'Product not found' });

  res.json({ status: true, product: result });
});

router.delete('/products/:id', requireAuth, async (req, res) => {
  const orders = await getOrders();
  const referenced = orders.some((o) => o.product_id === req.params.id || (o.items || []).some((i) => (i.id || i.productId) === req.params.id));
  if (referenced) return res.status(409).json({ error: 'Product is referenced by orders and cannot be deleted' });
  await deleteProduct(req.params.id);
  res.json({ status: true });
});

/* ───── Orders ───── */

router.get('/orders', requireAuth, async (req, res) => {
  const q = cleanString(req.query.q, 120).toLowerCase();
  const status = cleanString(req.query.status, 30).toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  let orders = await getOrders();
  orders.sort((a, b) => new Date(b.created_at || b.createdAt) - new Date(a.created_at || a.createdAt));
  if (status) orders = orders.filter((o) => String(o.status || '').toLowerCase() === status);
  if (q) orders = orders.filter((o) => [o.id, o.payment_reference, o.product_name, o.shipping?.name, o.shipping?.email, o.shipping?.phone].some((v) => String(v || '').toLowerCase().includes(q)));
  const total = orders.length;
  res.json({ status: true, total, orders: orders.slice(offset, offset + limit) });
});

router.patch('/orders/:id', requireAuth, async (req, res) => {
  const existing = (await getOrders()).find((o) => o.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Order not found' });

  const updates = { updated_at: new Date().toISOString() };
  if (req.body.status) updates.status = cleanString(req.body.status, 30);
  if (req.body.shipping_status) updates.shipping_status = cleanString(req.body.shipping_status, 60);
  if (req.body.notes) updates.admin_notes = cleanString(req.body.notes, 2000);

  const result = await updateOrder(req.params.id, updates);
  if (!result) return res.status(404).json({ error: 'Order not found' });

  if (updates.shipping_status && updates.shipping_status !== existing.shipping_status) {
    const token = makeTrackingToken(result.id);
    const baseUrl = process.env.PUBLIC_BASE_URL || '';
    const trackingUrl = token && baseUrl ? `${baseUrl.replace(/\/$/, '')}/track-order.html?token=${encodeURIComponent(token)}` : '';
    sendShippingUpdate(result, trackingUrl).catch((err) => console.error('Shipping update email error:', err.message));
  }

  res.json({ status: true, order: result });
});

/* Cancel a pending order and return its reserved units to stock. */
router.post('/orders/:id/cancel', requireAuth, async (req, res) => {
  const orders = await getOrders();
  const order = orders.find((o) => o.id === req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'paid') return res.status(400).json({ error: 'Paid orders cannot be cancelled' });

  if (order.status !== 'cancelled') {
    if (order.stock_reserved) {
      await updateOrder(order.id, { status: 'cancelled', shipping_status: 'Cancelled', stock_reserved: true, updated_at: new Date().toISOString() });
      await releaseStock(order.items || []);
      await updateOrder(order.id, { stock_reserved: false, updated_at: new Date().toISOString() });
    } else {
      await updateOrder(order.id, { status: 'cancelled', shipping_status: 'Cancelled', updated_at: new Date().toISOString() });
    }
  }
  res.json({ status: true });
});

/* ───── Messages ───── */

router.get('/messages', requireAuth, async (req, res) => {
  const q = cleanString(req.query.q, 120).toLowerCase();
  const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  let messages = await getMessages();
  messages.sort((a, b) => new Date(b.created_at || b.createdAt || 0) - new Date(a.created_at || a.createdAt || 0));
  if (q) messages = messages.filter((m) => [m.name, m.email, m.message].some((v) => String(v || '').toLowerCase().includes(q)));
  const total = messages.length;
  res.json({ status: true, total, messages: messages.slice(offset, offset + limit) });
});

router.patch('/messages/:id/read', requireAuth, async (req, res) => {
  await markMessageRead(req.params.id);
  res.json({ status: true });
});

export { sendEmail, requireAuth };

export async function sendOrderConfirmation(order, trackingUrl) {
  const esc = escapeHtml;
  const items = order.items || [{ productName: order.product_name || 'Cap', price: order.amount, quantity: 1 }];
  const itemsHtml = items.map((i) => {
    const image = safeUrl(i.image || '');
    const imageHtml = image
      ? `<img src="${esc(image)}" alt="" style="width:36px;height:36px;border-radius:6px;object-fit:cover;margin-right:8px;vertical-align:middle;">`
      : '';
    return `<tr><td style="padding:6px 8px;border-bottom:1px solid #333;color:#ccc;">${imageHtml}${esc(i.productName || i.product_name || 'Cap')}</td><td style="padding:6px 8px;border-bottom:1px solid #333;color:#888;text-align:center;">x${esc(i.quantity || 1)}</td><td style="padding:6px 8px;border-bottom:1px solid #333;color:#FFD700;text-align:right;">KES ${Number((i.price || 0) * (i.quantity || 1) || 0).toLocaleString()}</td></tr>`;
  }).join('');

  const shipping = order.shipping || {};
  const trackBlock = trackingUrl
    ? `<p style="margin:16px 0 0;text-align:center;"><a href="${esc(trackingUrl)}" style="display:inline-block;padding:12px 20px;background:#FFD700;color:#0A0A0A;text-decoration:none;border-radius:6px;font-weight:700;font-size:0.85rem;">Track your order</a></p>`
    : '';
  const html = `
    <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:32px;background:#0A0A0A;color:#F7F7F7;border-radius:12px;border:1px solid rgba(255,215,0,0.12);">
      <h1 style="color:#FFD700;font-size:1.8rem;margin:0 0 4px;font-weight:900;letter-spacing:0.02em;">RAREHOOKS</h1>
      <p style="color:#888;margin:0 0 24px;">Order Confirmation</p>
      <div style="background:#1A1A1A;border-radius:8px;padding:20px;margin-bottom:20px;">
        <p style="color:#FFD700;font-size:1rem;margin:0 0 4px;">Order #${esc(order.id)}</p>
        <p style="color:#555;font-size:0.8rem;margin:0;">Payment: <span style="color:${order.status === 'paid' ? '#00c853' : '#888'}">${esc((order.status || 'pending').toUpperCase())}</span></p>
        <p style="color:#555;font-size:0.8rem;margin:4px 0 0;">Reference: ${esc(order.payment_reference || '—')}</p>
      </div>
      <h3 style="color:#F7F7F7;font-size:0.9rem;margin:0 0 12px;">Items</h3>
      <table style="width:100%;border-collapse:collapse;">
        <thead><tr><th style="text-align:left;padding:6px 8px;color:#888;font-size:0.75rem;border-bottom:1px solid #444;">Item</th><th style="text-align:center;padding:6px 8px;color:#888;font-size:0.75rem;border-bottom:1px solid #444;">Qty</th><th style="text-align:right;padding:6px 8px;color:#888;font-size:0.75rem;border-bottom:1px solid #444;">Amount</th></tr></thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <div style="border-top:1px solid rgba(255,215,0,0.1);margin-top:12px;padding-top:12px;text-align:right;font-size:1.1rem;font-weight:700;color:#FFD700;">Total: KES ${Number(order.amount || 0).toLocaleString()}</div>
      <div style="background:#1A1A1A;border-radius:8px;padding:20px;margin:20px 0;">
        <h3 style="color:#F7F7F7;font-size:0.9rem;margin:0 0 12px;">Shipping To</h3>
        <p style="color:#ccc;margin:0;font-size:0.85rem;">${esc(shipping.name || '—')}</p>
        <p style="color:#888;margin:2px 0;font-size:0.85rem;">${esc(shipping.address || '')}${shipping.city ? ', ' + esc(shipping.city) : ''}</p>
        <p style="color:#888;margin:2px 0;font-size:0.85rem;">${esc(shipping.country || '')}${shipping.postalCode ? ' · ' + esc(shipping.postalCode) : ''}</p>
        <p style="color:#888;margin:2px 0;font-size:0.85rem;">${esc(shipping.email || '')} ${shipping.phone ? ' · ' + esc(shipping.phone) : ''}</p>
      </div>
      <div style="background:rgba(255,215,0,0.05);border:1px solid rgba(255,215,0,0.1);border-radius:8px;padding:16px;margin-bottom:20px;">
        <p style="color:#FFD700;font-size:0.85rem;font-weight:600;margin:0 0 4px;">Shipping Status: <span style="color:#888;">${esc(order.shipping_status || 'Pending')}</span></p>
        <p style="color:#555;font-size:0.8rem;margin:0;">We'll update this as soon as your order ships.</p>
        ${trackBlock}
      </div>
      <p style="color:#555;font-size:0.75rem;margin:0;text-align:center;">RAREHOOKS — Nairobi to the World · <a href="mailto:rarehooks@gmail.com" style="color:#FFD700;">rarehooks@gmail.com</a></p>
    </div>`;

  return sendEmail(shipping.email, `RAREHOOKS — Order Confirmation #${order.id}`, html);
}

export async function sendShippingUpdate(order, trackingUrl) {
  const esc = escapeHtml;
  const shipping = order.shipping || {};
  if (!shipping.email) return false;
  const trackBlock = trackingUrl
    ? `<p style="margin:16px 0 0;"><a href="${esc(trackingUrl)}" style="color:#FFD700;">Track your order</a></p>`
    : '';
  const html = `
    <div style="font-family:sans-serif;max-width:520px;margin:0 auto;padding:32px;background:#0A0A0A;color:#F7F7F7;border-radius:12px;border:1px solid rgba(255,215,0,0.12);">
      <h1 style="color:#FFD700;font-size:1.6rem;margin:0 0 4px;font-weight:900;">RAREHOOKS</h1>
      <p style="color:#888;margin:0 0 20px;">Shipping update</p>
      <div style="background:#1A1A1A;border-radius:8px;padding:20px;">
        <p style="color:#ccc;margin:0 0 8px;">Order <strong style="color:#FFD700;">#${esc(order.id)}</strong></p>
        <p style="color:#ccc;margin:0;">Shipping status: <strong style="color:#FFD700;">${esc(order.shipping_status || 'Pending')}</strong></p>
        ${trackBlock}
      </div>
    </div>`;
  return sendEmail(shipping.email, `RAREHOOKS — Shipping update for #${order.id}`, html);
}

export default router;
