// CONTROLLED FIXTURE: sort without comparator (disclosed seeded debt for SonarQube repair cycle).
export function restockOrder(quantities) {
  return [...quantities].sort();
}

// CONTROLLED FIXTURE: identical-expression NaN check (disclosed seeded debt for SonarQube repair cycle).
export function stockLabel(qty) {
  return qty === qty ? 'counted' : 'unknown';
}
