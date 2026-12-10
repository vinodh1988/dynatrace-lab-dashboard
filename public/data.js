export const states = ['Open', 'Triaged', 'In progress', 'Solved', 'Unsolved', 'Stalled'];
export const isActive = issue => issue.level < 4;

export function matches(issues, { range, service, state, search, includeDemo }, now) {
  const term = search.trim().toLowerCase();
  const earliest = range === 'all' ? -Infinity : now - Number(range) * 3_600_000;
  return issues.filter(issue =>
    issue.createdAt >= earliest && (includeDemo || issue.source !== 'demo')
    && (!service || (issue.service || 'Unassigned') === service)
    && (!state || issue.status === state)
    && (!term || [issue.externalId, issue.title, issue.service].some(value => value?.toLowerCase().includes(term))),
  );
}

export function summarize(issues) {
  const counts = Object.fromEntries(states.map(state => [state, 0]));
  const services = new Map();
  let active = 0;
  let analyzed = 0;
  for (const issue of issues) {
    if (Object.hasOwn(counts, issue.status)) counts[issue.status]++;
    if (isActive(issue)) active++;
    if (issue.analysis) analyzed++;
    const service = issue.service || 'Unassigned';
    const prior = services.get(service) || { name: service, total: 0, active: 0 };
    prior.total++;
    if (isActive(issue)) prior.active++;
    services.set(service, prior);
  }
  return {
    total: issues.length, active, analyzed, counts,
    services: [...services.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name)),
  };
}

export function activity(issues, hours, now) {
  const bucketCount = 12;
  const duration = hours * 3_600_000 / bucketCount;
  const start = now - bucketCount * duration;
  const buckets = Array.from({ length: bucketCount }, (_, i) => ({ start: start + i * duration, count: 0 }));
  for (const issue of issues) {
    if (issue.createdAt < start || issue.createdAt > now) continue;
    buckets[Math.min(bucketCount - 1, Math.floor((issue.createdAt - start) / duration))].count++;
  }
  return buckets;
}
