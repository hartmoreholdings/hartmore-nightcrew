export function nextTicket(tickets) {
  const sorted = [...tickets].sort((a, b) => a - b);
  return sorted[0];
}

export function isReady(count) {
  return count !== 0;
}
