import test from 'node:test';
import assert from 'node:assert/strict';
import { isReservationExpired, RESERVATION_TTL_MS } from '../utils/reservation.js';

const now = Date.UTC(2026, 0, 1, 12, 0, 0);
const old = new Date(now - RESERVATION_TTL_MS - 1000).toISOString();
const recent = new Date(now - 60 * 1000).toISOString();

function order(overrides = {}) {
  return {
    id: 'ORD-1',
    status: 'pending',
    stock_reserved: true,
    created_at: old,
    ...overrides,
  };
}

test('a pending order past the grace period is expired', () => {
  assert.equal(isReservationExpired(order(), now), true);
});

test('a recent pending order is still active', () => {
  assert.equal(isReservationExpired(order({ created_at: recent }), now), false);
});

test('paid or cancelled orders never expire', () => {
  assert.equal(isReservationExpired(order({ status: 'paid' }), now), false);
  assert.equal(isReservationExpired(order({ status: 'cancelled' }), now), false);
});

test('orders without reserved stock are not expired', () => {
  assert.equal(isReservationExpired(order({ stock_reserved: false }), now), false);
});

test('invalid timestamps are treated as not expired', () => {
  assert.equal(isReservationExpired(order({ created_at: 'not-a-date' }), now), false);
  assert.equal(isReservationExpired(null, now), false);
});
