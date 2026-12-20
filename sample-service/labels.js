export function stockState(qty) {
  if (Number.isNaN(qty)) {
    return "unknown";
  }
  return qty > 0 ? "in-stock" : "out";
}
