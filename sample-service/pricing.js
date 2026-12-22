export function sortedPrices(prices) {
  return [...prices].sort((a, b) => a - b);
}

export function parseQty(text) {
  return parseInt(text, 10);
}
