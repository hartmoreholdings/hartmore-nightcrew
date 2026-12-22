export function restockOrder(quantities) {
  return [...quantities].sort((a, b) => a - b);
}

export function stockLabel(qty) {
  return Number.isNaN(qty) ? 'unknown' : 'counted';
}
