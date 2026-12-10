export const RESERVATION_TTL_MS = Math.max(1, Number(process.env.RESERVATION_MINUTES) || 30) * 60 * 1000;

export function isReservationExpired(order, now = Date.now(), ttlMs = RESERVATION_TTL_MS) {
  if (!order || order.status !== 'pending' || !order.stock_reserved) return false;
  const created = new Date(order.created_at || order.createdAt).getTime();
  if (!Number.isFinite(created)) return false;
  return now - created > ttlMs;
}
