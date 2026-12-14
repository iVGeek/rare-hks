import { hashPassword } from '../utils/security.js';
import { isReservationExpired } from '../utils/reservation.js';
import supabase from './supabase.js';

/* ───── In-memory store (source of truth) ───── */

const store = {
  admins: [],
  products: [],
  orders: [],
  messages: [],
};

/* ───── Sync helpers ───── */

let syncErrorAt = 0;
const SYNC_BACKOFF_MS = 30000;

function shouldSync() {
  return supabase && Date.now() - syncErrorAt > SYNC_BACKOFF_MS;
}

function syncFailed() {
  syncErrorAt = Date.now();
}

const baseImg = process.env.STORE_IMAGE_BASE_URL || 'https://aabyxfcrrqivjupawxdu.supabase.co/storage/v1/object/public/store-images/4aa43748-90b3-4c4b-b74f-d337ea5b63e1/a1b59555-a5c2-4397-b7de-7ff0cc0e8670/products';

const defaultProducts = [
  { id: 'jungle-green', name: 'Jungle Green', price: 2500, currency: 'KES', tag: 'Ready-Made', stock: 10, image: baseImg + '/1780164202396.jpeg', description: 'Deep green precision cap with custom charm detail. Adjustable fit. NY edition.' },
  { id: 'blue-dream', name: 'Blue Dream', price: 2500, currency: 'KES', tag: 'Made to Order', stock: 5, image: baseImg + '/1780164297370.png', description: 'Clean blue build with signature charm. Adjustable. That West Coast energy.' },
  { id: 'cream-la', name: 'Cream LA', price: 2500, currency: 'KES', tag: 'Made to Order', stock: 5, image: baseImg + '/1780164466247.png', description: 'Neutral tone. Clean finish. Adjustable with charm detail. LA classic.' },
  { id: 'pink-haze', name: 'Pink Haze', price: 2500, currency: 'KES', tag: 'Made to Order', stock: 5, image: baseImg + '/1780250877970.jpeg', description: 'Bold pink statement cap with charm detail. Adjustable fit. NY edition.' },
  { id: 'bronx', name: 'Bronx', price: 2500, currency: 'KES', tag: 'Ready-Made', stock: 8, image: baseImg + '/1780930702522.png', description: 'Beige and navy. Clean build. Minimal. Straight out the borough.' },
  { id: 'blood-blue', name: 'Blood & Blue', price: 4500, currency: 'KES', tag: 'Bundle', stock: 3, image: baseImg + '/1780250840434.jpeg', description: 'Two-cap set. Red and blue builds with charm details. Double the drip.' },
];

async function loadFromSupabase() {
  if (!supabase) return false;
  try {
    const results = await Promise.all([
      supabase.from('admin_accounts').select('*'),
      supabase.from('products').select('*'),
      supabase.from('orders').select('*'),
      supabase.from('contact_messages').select('*'),
    ]);
    const failed = results
      .map((result) => result.error)
      .filter(Boolean)
      .map((error) => error.message);
    if (failed.length) {
      console.warn('Store: Supabase query failed:', failed.join('; '));
      return false;
    }

    let anyLoaded = false;
    const sets = [
      { data: results[0].data, arr: store.admins },
      { data: results[1].data, arr: store.products },
      { data: results[2].data, arr: store.orders },
      { data: results[3].data, arr: store.messages },
    ];
    for (const { data, arr } of sets) {
      if (data && data.length > 0) {
        arr.length = 0; arr.push(...data);
        if (!anyLoaded) anyLoaded = true;
      }
    }
    return anyLoaded;
  } catch (err) {
    console.warn('Store: Supabase query failed:', err.message);
    return false;
  }
}

async function initStore() {
  const loaded = await loadFromSupabase();

  /* The master account and default catalog are required even when Supabase is
     reachable but its tables are empty (e.g. a fresh project). */
  if (store.admins.length === 0) {
    const masterHash = process.env.ADMIN_PASSWORD_HASH
      || (process.env.ADMIN_PASSWORD ? await hashPassword(process.env.ADMIN_PASSWORD) : null);
    if (masterHash) {
      store.admins.push({
        id: 'master',
        username: 'master',
        email: (process.env.ADMIN_EMAIL || '').trim().toLowerCase() || null,
        password_hash: masterHash,
        role: 'superadmin',
        created_at: new Date().toISOString(),
      });
      if (masterHash !== process.env.ADMIN_PASSWORD_HASH) {
        await syncInsert('admin_accounts', store.admins[0]);
      }
    } else {
      console.warn('Store: No admin credentials configured. Set ADMIN_PASSWORD or ADMIN_PASSWORD_HASH in .env / Render env vars.');
    }
  }

  if (store.products.length === 0 && !loaded) {
    store.products.push(...defaultProducts.map(p => ({ ...p, created_at: new Date().toISOString() })));
    for (const product of store.products) await syncInsert('products', product);
  }

  console.log(`Store: initialized${loaded ? ' from Supabase' : ''} (${store.admins.length} admins, ${store.products.length} products)`);
}

async function syncInsert(table, row) {
  if (!shouldSync()) return;
  try {
    const { error } = await supabase.from(table).insert([row]);
    if (error) { console.warn(`Store sync insert ${table}:`, error.message); syncFailed(); }
  } catch (_) { syncFailed(); }
}

async function syncUpdate(table, match, updates) {
  if (!shouldSync()) return;
  try {
    const { error } = await supabase.from(table).update(updates).eq(match.key, match.value);
    if (error) { console.warn(`Store sync update ${table}:`, error.message); syncFailed(); }
  } catch (_) { syncFailed(); }
}

async function syncDelete(table, match) {
  if (!shouldSync()) return;
  try {
    const { error } = await supabase.from(table).delete().eq(match.key, match.value);
    if (error) { console.warn(`Store sync delete ${table}:`, error.message); syncFailed(); }
  } catch (_) { syncFailed(); }
}

/* ───── Public API ───── */

export async function getAdmins() {
  return store.admins;
}

export async function getProducts() {
  return store.products;
}

export async function getOrders() {
  return store.orders;
}

export async function addProduct(product) {
  store.products.push(product);
  await syncInsert('products', product);
  return product;
}

export async function updateProduct(id, updates) {
  const idx = store.products.findIndex(p => p.id === id);
  if (idx === -1) return null;
  Object.assign(store.products[idx], updates);
  await syncUpdate('products', { key: 'id', value: id }, updates);
  return store.products[idx];
}

/* Check and deduct stock in one synchronous pass, then sync to Supabase.
   This prevents two concurrent checkouts from overselling the same product. */
export async function reserveStock(items) {
  if (!Array.isArray(items) || items.length === 0) return { ok: true };

  const normalized = items.map((item) => ({
    id: item && (item.id || item.productId),
    quantity: Math.max(1, Math.min(10, Math.trunc(Number(item && item.quantity)) || 1)),
  }));

  // Prefer atomic DB reservation when Supabase is configured.
  if (shouldSync()) {
    try {
      const { error } = await supabase.rpc('reserve_stock', { items: normalized });
      if (error) {
        const msg = /out of stock|Unknown product/i.test(error.message || '') ? error.message : 'Could not reserve stock';
        return { ok: false, error: msg };
      }
      for (const item of normalized) {
        const product = store.products.find((p) => p.id === item.id);
        if (product) product.stock = Math.max(0, (Number(product.stock) || 0) - item.quantity);
      }
      return { ok: true };
    } catch (err) {
      console.warn('reserve_stock RPC failed, falling back to in-memory:', err.message);
    }
  }

  for (const item of normalized) {
    const product = store.products.find((p) => p.id === item.id);
    if (!product) return { ok: false, error: 'Unknown product in cart' };
    if ((Number(product.stock) || 0) < item.quantity) {
      return { ok: false, error: `${product.name} is out of stock` };
    }
  }

  const syncs = [];
  for (const item of normalized) {
    const product = store.products.find((p) => p.id === item.id);
    product.stock = Math.max(0, (Number(product.stock) || 0) - item.quantity);
    syncs.push(syncUpdate('products', { key: 'id', value: product.id }, { stock: product.stock }));
  }
  await Promise.all(syncs);
  return { ok: true };
}

/* Used when a pending order is cancelled — puts reserved units back. */
export async function releaseStock(items) {
  if (!Array.isArray(items)) return;
  const normalized = items.map((item) => ({
    id: item && (item.id || item.productId),
    quantity: Math.max(1, Math.min(10, Math.trunc(Number(item && item.quantity)) || 1)),
  }));

  if (shouldSync()) {
    try {
      const { error } = await supabase.rpc('release_stock', { items: normalized });
      if (!error) {
        for (const item of normalized) {
          const product = store.products.find((p) => p.id === item.id);
          if (product) product.stock = (Number(product.stock) || 0) + item.quantity;
        }
        return;
      }
      console.warn('release_stock RPC failed, falling back to in-memory:', error.message);
    } catch (err) {
      console.warn('release_stock RPC failed, falling back to in-memory:', err.message);
    }
  }

  const syncs = [];
  for (const item of normalized) {
    const product = store.products.find((p) => p.id === item.id);
    if (!product) continue;
    product.stock = (Number(product.stock) || 0) + item.quantity;
    syncs.push(syncUpdate('products', { key: 'id', value: product.id }, { stock: product.stock }));
  }
  await Promise.all(syncs);
}

/* Pending orders release their stock after a configurable grace period. */
export async function expireReservations(now = Date.now()) {
  const expired = store.orders.filter((order) => isReservationExpired(order, now));
  for (const order of expired) {
    // Mark first so a crash cannot double-restock on restart.
    await syncUpdate('orders', { key: 'id', value: order.id }, {
      status: 'expired',
      shipping_status: 'Cancelled',
      stock_reserved: true,
      updated_at: new Date().toISOString(),
    });
    order.status = 'expired';
    order.shipping_status = 'Cancelled';
    await releaseStock(order.items || []);
    await syncUpdate('orders', { key: 'id', value: order.id }, { stock_reserved: false, updated_at: new Date().toISOString() });
    order.stock_reserved = false;
  }

  // Recovery: release stock for orders already marked expired but not released.
  const stranded = store.orders.filter((order) => order.status === 'expired' && order.stock_reserved);
  for (const order of stranded) {
    await releaseStock(order.items || []);
    await syncUpdate('orders', { key: 'id', value: order.id }, { stock_reserved: false, updated_at: new Date().toISOString() });
    order.stock_reserved = false;
  }

  return expired.length + stranded.length;
}

export async function deleteProduct(id) {
  const idx = store.products.findIndex(p => p.id === id);
  if (idx !== -1) store.products.splice(idx, 1);
  await syncDelete('products', { key: 'id', value: id });
}

export async function addOrder(order) {
  store.orders.push(order);
  await syncInsert('orders', order);
  return order;
}

export async function updateOrder(id, updates) {
  const idx = store.orders.findIndex(o => o.id === id || o.payment_reference === id);
  if (idx === -1) return null;
  Object.assign(store.orders[idx], updates);
  await syncUpdate('orders', { key: 'id', value: store.orders[idx].id }, updates);
  return store.orders[idx];
}

export async function confirmOrderPaid(orderId, reference) {
  if (shouldSync()) {
    try {
      const { data, error } = await supabase.rpc('confirm_order', { p_order_id: orderId, p_reference: reference });
      if (!error) {
        const row = Array.isArray(data) ? data[0] : data;
        if (row) {
          const idx = store.orders.findIndex((o) => o.id === orderId || o.payment_reference === reference);
          if (idx !== -1) { store.orders[idx].status = 'paid'; store.orders[idx].updated_at = new Date().toISOString(); }
          return { ok: true, atomic: true, order: store.orders[idx] || null };
        }
        return { ok: false, reason: 'not_confirmable' };
      }
      console.warn('confirm_order RPC failed, falling back:', error.message);
    } catch (err) {
      console.warn('confirm_order RPC failed, falling back:', err.message);
    }
  }
  const idx = store.orders.findIndex((o) => o.id === orderId || o.payment_reference === reference);
  if (idx === -1) return { ok: false, reason: 'not_found' };
  if (store.orders[idx].status === 'paid') return { ok: true, atomic: false, order: store.orders[idx] };
  if (!['pending', 'expired'].includes(store.orders[idx].status)) return { ok: false, reason: 'not_confirmable' };
  store.orders[idx].status = 'paid';
  store.orders[idx].updated_at = new Date().toISOString();
  await syncUpdate('orders', { key: 'id', value: store.orders[idx].id }, { status: 'paid', updated_at: store.orders[idx].updated_at });
  return { ok: true, atomic: false, order: store.orders[idx] };
}

export async function addAdmin(admin) {
  store.admins.push(admin);
  await syncInsert('admin_accounts', admin);
  return admin;
}

export async function updateAdmin(id, updates) {
  const idx = store.admins.findIndex(a => a.id === id);
  if (idx === -1) return null;
  Object.assign(store.admins[idx], updates);
  await syncUpdate('admin_accounts', { key: 'id', value: id }, updates);
  return store.admins[idx];
}

export async function deleteAdmin(id) {
  const idx = store.admins.findIndex(a => a.id === id);
  if (idx !== -1) store.admins.splice(idx, 1);
  await syncDelete('admin_accounts', { key: 'id', value: id });
}

export async function addMessage(msg) {
  store.messages.push(msg);
  await syncInsert('contact_messages', msg);
  return msg;
}

export async function getMessages() {
  return store.messages;
}

export async function markMessageRead(id) {
  const idx = store.messages.findIndex(m => String(m.id) === String(id));
  if (idx === -1) return null;
  store.messages[idx].read = true;
  await syncUpdate('contact_messages', { key: 'id', value: store.messages[idx].id }, { read: true });
  return store.messages[idx];
}

/* ───── Boot ───── */

const ready = initStore();

export async function waitForStore() {
  await ready;
}

export default store;