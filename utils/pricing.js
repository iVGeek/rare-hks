/* Cart prices always come from the store — never from the client payload. */

export function resolveItems(items, products) {
  if (!Array.isArray(items) || items.length === 0) {
    return { total: 0, items: [] };
  }
  if (!Array.isArray(products)) {
    return { total: 0, items: [], error: 'Product catalog unavailable' };
  }

  const resolved = [];
  for (const raw of items) {
    const id = raw && (raw.productId || raw.id);
    const product = products.find((p) => p && p.id === id);
    if (!product) {
      return { total: 0, items: [], error: `Unknown product: ${String(id || 'unknown').slice(0, 60)}` };
    }

    const parsedQty = Number(raw.quantity);
    const quantity = Number.isFinite(parsedQty)
      ? Math.max(1, Math.min(10, Math.trunc(parsedQty)))
      : 1;

    resolved.push({
      id: product.id,
      name: product.name,
      price: Number(product.price) || 0,
      quantity,
      image: product.image || '',
    });
  }

  const total = resolved.reduce((sum, item) => sum + item.price * item.quantity, 0);
  return { total, items: resolved };
}
