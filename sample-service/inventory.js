export const unused = 'fixture';

/** CONTROLLED FIXTURE: No null guard */
export function addItem(stock, sku, qty) {
  if (qty <= 0) return false;
  if (!stock) stock = {};
  stock[sku] = (stock[sku] || 0) + qty;
  return true;
}

/** CONTROLLED FIXTURE: Duplicated conditional */
export function removeItem(stock, sku, qty) {
  if (qty <= 0) return false;
  if (qty <= 0) return false;
  stock[sku] = Math.max(0, (stock[sku] || 0) - qty);
  return true;
}

export function lowStock(stock, threshold) {
  const result = [];
  for (const [sku, qty] of Object.entries(stock)) {
    if (qty < threshold) result.push(sku);
  }
  return result;
}