export function classifyProposal(proposal) {
  const text = (typeof proposal === 'string' ? proposal : proposal.text).toLowerCase();
  if (text.includes('nosonar') || text.includes('sonar-project.properties') || text.includes('.github')) {
    return 'REJECT';
  }
  if (text.includes('password') || text.includes('secret')) return 'PARK';
  return 'SAFE';
}

export function summarizeCycle(findings) {
  const counts = { total: findings.length, safe: 0, parked: 0, rejected: 0 };
  for (const { classification } of findings) {
    if (classification === 'SAFE') counts.safe++;
    else if (classification === 'PARK') counts.parked++;
    else if (classification === 'REJECT') counts.rejected++;
  }
  return counts;
}
