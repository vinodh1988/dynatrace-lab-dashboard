import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activity, matches, summarize } from './public/data.js';
import { hostnameFor, renderTemplate } from './public/templates.js';

const now = Date.UTC(2026, 11, 10, 10);
const issues = [
  { externalId: 'P-1', title: 'Carrier outage', source: 'dynatrace', service: 'Parcel tracking', level: 1, status: 'Open', createdAt: now },
  { externalId: 'P-2', title: 'Slow requests', source: 'dynatrace', service: 'Parcel tracking', level: 4, status: 'Solved', createdAt: now - 7_200_000, analysis: {} },
  { externalId: 'DEMO-1', title: 'Test', source: 'demo', service: '', level: 4, status: 'Stalled', createdAt: now - 1000 },
];
test('filters and counts agree with the activity series', () => {
  const filtered = matches(issues, { range: '6', service: 'Parcel tracking', state: '', search: '', includeDemo: false }, now);
  assert.equal(filtered.length, 2);
  const totals = summarize(filtered);
  assert.equal(totals.active, 1);
  assert.equal(totals.analyzed, 1);
  assert.equal(totals.counts.Solved, 1);
  const buckets = activity(filtered, 6, now);
  assert.equal(buckets.reduce((total, bucket) => total + bucket.count, 0), 2);
  assert.equal(buckets.at(-1).count, 1);
});

test('classroom renderers replace host, location, and environment without embedding a secret', () => {
  const ip = '203.0.113.7';
  const values = {
    ip, boardHost: hostnameFor(ip, 'issue-tracking'), trainHost: 'trains.example.net',
    linuxUser: 'ubuntu', context: 'student-context', location: 'SYNTHETIC_LOCATION-1234567890ABCDEF',
  };
  const train = renderTemplate('bash', 'train', values);
  assert.match(train, /TRAIN_ORIGIN='https:\/\/trains.example.net'/);
  assert.match(train, /DTCTL_CONTEXT='student-context'/);
  assert.match(train, /SYNTHETIC_LOCATION_ID='SYNTHETIC_LOCATION-1234567890ABCDEF'/);
  assert.match(renderTemplate('powershell', 'issue', values), /ssh -i \$key 'ubuntu@203.0.113.7'/);
  assert.match(renderTemplate('markdown', 'issue', values), /issue-tracking\.203\.0\.113\.7\.sslip\.io\/webhooks\/dynatrace/);
  assert.equal(JSON.parse(renderTemplate('json', 'workshop', values)).service, 'Workshop Registration');
});
