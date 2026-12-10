import { states, summarize, matches, activity } from './data.js';
import { labs, hostnameFor, renderTemplate } from './templates.js';

const byId = id => document.getElementById(id);
const controls = ['range', 'service', 'state', 'search', 'demo'].map(byId);
const [range, service, state, search, demo] = controls;
const rate = byId('rate');
const tbody = byId('issue-rows');
const tableScroll = tbody.closest('.table-scroll');
const chart = byId('timeline');
const chartContext = chart.getContext('2d');
const formatTime = new Intl.DateTimeFormat(undefined, {
  month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});
const shortTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const statusClass = value => value.toLowerCase().replaceAll(' ', '-');
const rootCause = {
  'parcel-simulation': 'The parcel carrier adapter opened its circuit in the simulation.',
  'workshop-simulation': 'The workshop availability endpoint intentionally delayed its response.',
};
const expanded = new Set();
let snapshot;
let chartData = [];
let chartHours = 24;
let limit = 20;
let oldestFirst = false;
let rowSignature;
let timer;
let refreshing = false;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text != null) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function updateServices(issues) {
  const names = [...new Set(issues.map(issue => issue.service || 'Unassigned'))]
    .sort((a, b) => a.localeCompare(b));
  const current = [...service.options].slice(1).map(option => option.value);
  if (JSON.stringify(current) === JSON.stringify(names)) return;
  const previous = service.value;
  service.replaceChildren(new Option('All services', ''), ...names.map(name => new Option(name)));
  if (names.includes(previous)) service.value = previous;
}

function drawTimeline() {
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (!width || !height || !chartData.length) return;
  const ratio = window.devicePixelRatio || 1;
  chart.width = Math.round(width * ratio);
  chart.height = Math.round(height * ratio);
  const ctx = chartContext;
  ctx.scale(ratio, ratio);
  const padding = { left: 32, top: 12, bottom: 30, right: 12 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maximum = Math.max(4, Math.ceil(Math.max(...chartData.map(bucket => bucket.count)) / 4) * 4);
  ctx.font = '12px system-ui';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (let i = 0; i <= 4; i++) {
    const y = padding.top + plotHeight - plotHeight * i / 4;
    ctx.fillStyle = '#59738c';
    ctx.fillText(String(maximum * i / 4), padding.left - 8, y);
    ctx.strokeStyle = '#dce9f1';
    ctx.beginPath();
    ctx.moveTo(padding.left, y);
    ctx.lineTo(width - padding.right, y);
    ctx.stroke();
  }
  const step = plotWidth / chartData.length;
  const displayTime = chartHours > 24 ? shortDay : shortTime;
  for (const [index, bucket] of chartData.entries()) {
    const x = padding.left + index * step;
    const bar = plotHeight * bucket.count / maximum;
    ctx.fillStyle = '#15777b';
    if (bar) ctx.fillRect(x + step * 0.18, padding.top + plotHeight - bar, step * 0.64, bar);
    if (index % 3 === 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#59738c';
      ctx.fillText(displayTime.format(bucket.start), x, height - 12);
    }
  }
  chart.setAttribute('aria-label', 'Issues created in ' + chartData.length + ' time buckets. Values follow in the data table.');
}

function drawBars(parent, series, control, maximum, colorFor) {
  const current = [...parent.children];
  const labels = series.map(entry => entry.name);
  const same = current.length === labels.length && current.every((button, index) => button.dataset.label === labels[index]);
  if (!same) {
    const focused = current.find(button => button === document.activeElement)?.dataset.label;
    parent.replaceChildren(...series.map(({ name }) => {
      const button = node('button', null, 'chart-row');
      button.type = 'button';
      button.dataset.label = name;
      button.append(node('span', name, 'bar-label'), node('progress'), node('strong', '0', 'bar-value'));
      button.addEventListener('click', () => {
        if (![...control.options].some(option => option.value === name)) return;
        control.value = control.value === name ? '' : name;
        resetPage();
      });
      return button;
    }));
    if (focused) [...parent.children].find(button => button.dataset.label === focused)?.focus({ preventScroll: true });
  }
  for (const [index, entry] of series.entries()) {
    const button = parent.children[index];
    button.setAttribute('aria-label', entry.name + ', ' + entry.total + ' issues. Filter by ' + entry.name);
    button.setAttribute('aria-pressed', String(control.value === entry.name));
    const meter = button.querySelector('progress');
    meter.max = maximum;
    meter.value = entry.total;
    meter.className = colorFor(entry);
    button.querySelector('strong').textContent = entry.total;
  }
  if (!series.length) parent.replaceChildren(node('p', 'No services match these filters.', 'muted'));
}

function makeRow(issue, now) {
  const row = node('tr');
  const key = issue.source + ':' + issue.externalId;
  row.dataset.key = key;
  const identity = node('th');
  identity.scope = 'row';
  identity.append(node('strong', issue.title), node('small', issue.externalId + (issue.source === 'demo' ? ' · Demo' : ''), 'mono'));
  const stateCell = node('td');
  stateCell.append(node('span', issue.status, 'badge ' + statusClass(issue.status)));
  const dateCell = node('td', null, 'date');
  const time = node('time', formatTime.format(issue.createdAt));
  time.dateTime = new Date(issue.createdAt).toISOString();
  dateCell.append(time);
  const remaining = issue.nextAt ? 'In ' + Math.max(1, Math.ceil((issue.nextAt - now) / 60000)) + ' min' : '—';
  const analysis = node('td', null, 'analysis');
  const detailsText = issue.analysis?.source === 'davis'
    ? 'Dynatrace root-cause entity type: ' + issue.analysis.entityType + '.'
    : rootCause[issue.analysis?.source];
  if (detailsText) {
    const details = node('details');
    details.open = expanded.has(key);
    details.append(node('summary', 'View details'), node('p', detailsText));
    details.addEventListener('toggle', () => {
      if (!details.isConnected) return;
      if (details.open) expanded.add(key);
      else expanded.delete(key);
    });
    analysis.append(details);
  } else analysis.textContent = '—';
  row.append(identity, node('td', issue.service || '—'), stateCell, dateCell, node('td', remaining, 'date'), analysis);
  return row;
}

function drawTable(issues, now) {
  const visible = [...issues].sort((a, b) => (oldestFirst ? a.createdAt - b.createdAt : b.createdAt - a.createdAt)
    || a.externalId.localeCompare(b.externalId)).slice(0, limit);
  const signature = JSON.stringify(visible.map(issue => [issue, issue.nextAt && Math.ceil((issue.nextAt - now) / 60000)]));
  if (signature !== rowSignature) {
    const top = tableScroll.scrollTop;
    const left = tableScroll.scrollLeft;
    const active = document.activeElement;
    const focusedKey = tbody.contains(active) ? active.closest('tr')?.dataset.key : null;
    if (visible.length) tbody.replaceChildren(...visible.map(issue => makeRow(issue, now)));
    else {
      const row = node('tr');
      const empty = node('td', 'No issues match these filters.', 'empty');
      empty.colSpan = 6;
      row.append(empty);
      tbody.replaceChildren(row);
    }
    if (focusedKey) {
      const row = [...tbody.children].find(item => item.dataset.key === focusedKey);
      (row?.querySelector('summary') || tableScroll).focus({ preventScroll: true });
    }
    tableScroll.scrollTop = top;
    tableScroll.scrollLeft = left;
    rowSignature = signature;
  }
  byId('row-count').textContent = 'Showing ' + visible.length + ' of ' + issues.length;
  byId('more').hidden = visible.length >= issues.length;
}

function render() {
  if (!snapshot) return;
  const now = snapshot.sourceNow;
  const issues = matches(snapshot.issues, {
    range: range.value, service: service.value, state: state.value,
    search: search.value, includeDemo: demo.checked,
  }, now);
  const totals = summarize(issues);
  Object.entries({
    total: totals.total, active: totals.active, solved: totals.counts.Solved,
    attention: totals.counts.Unsolved + totals.counts.Stalled, analysis: totals.analyzed,
  }).forEach(([name, value]) => { byId('metric-' + name).textContent = value; });
  const statuses = states.map(name => ({ name, total: totals.counts[name] }));
  drawBars(byId('status-bars'), statuses, state, Math.max(1, ...statuses.map(item => item.total)), entry => statusClass(entry.name));
  drawBars(byId('service-bars'), totals.services, service, Math.max(1, ...totals.services.map(item => item.total)), () => 'service-bar');
  chartHours = range.value === 'all'
    ? Math.max(24, Math.ceil((now - issues.reduce((oldest, issue) => Math.min(oldest, issue.createdAt), now)) / 3_600_000))
    : Number(range.value);
  chartData = activity(issues, chartHours, now);
  byId('timeline-range').textContent = range.selectedOptions[0].textContent;
  byId('buckets').replaceChildren(...chartData.map(bucket => {
    const row = node('tr');
    row.append(node('td', formatTime.format(bucket.start)), node('td', bucket.count));
    return row;
  }));
  drawTimeline();
  drawTable(issues, now);
}

function resetPage() {
  limit = 20;
  tableScroll.scrollTop = 0;
  render();
}
controls.forEach(control => control.addEventListener(control === search ? 'input' : 'change', resetPage));
byId('sort').addEventListener('click', event => {
  oldestFirst = !oldestFirst;
  event.currentTarget.textContent = oldestFirst ? 'Created ↑' : 'Created ↓';
  byId('date-heading').setAttribute('aria-sort', oldestFirst ? 'ascending' : 'descending');
  resetPage();
});
byId('more').addEventListener('click', event => {
  limit += 20;
  render();
  if (event.currentTarget.hidden) tableScroll.focus({ preventScroll: true });
});
states.forEach(value => state.add(new Option(value)));
if ('ResizeObserver' in window) new ResizeObserver(drawTimeline).observe(chart);

function schedule() {
  clearTimeout(timer);
  if (Number(rate.value)) timer = setTimeout(refresh, Number(rate.value) * 1000);
}
function setHealth(text, condition) {
  const health = byId('health');
  if (health.textContent !== text) health.textContent = text;
  health.dataset.condition = condition;
}

async function refresh() {
  if (refreshing) return;
  refreshing = true;
  clearTimeout(timer);
  try {
    const response = await fetch('/api/snapshot', { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error('Issue board unavailable');
    snapshot = await response.json();
    byId('board-link').href = snapshot.boardUrl;
    updateServices(snapshot.issues);
    render();
    setHealth(
      (snapshot.stale ? 'Cached' : 'Updated') + ' · ' + shortTime.format(snapshot.syncedAt),
      snapshot.stale ? 'stale' : 'live',
    );
  } catch {
    setHealth(snapshot ? 'Refresh unavailable · showing last snapshot' : 'Issue board unavailable', 'stale');
    if (!snapshot) tbody.querySelector('td').textContent = 'The issue board could not be reached.';
  } finally {
    refreshing = false;
    schedule();
  }
}
rate.addEventListener('change', schedule);
byId('refresh').addEventListener('click', refresh);

const templateProject = byId('template-project');
const format = byId('format');
const inputs = ['vm-ip', 'board-host', 'linux-user', 'context', 'host-id', 'actor-id', 'train-host', 'location', 'example-id', 'example-title'].map(byId);
const extensions = { bash: 'sh', powershell: 'ps1', markdown: 'md', json: 'json' };
function renderClassroom() {
  const [ip, boardHost, linuxUser, context, hostId, actorId, trainHost, location, exampleId, exampleTitle] =
    inputs.map(input => input.value.trim());
  const actualIp = ip || 'YOUR-PUBLIC-IP';
  const values = {
    ip: actualIp,
    boardHost: boardHost || hostnameFor(actualIp, 'issue-tracking'),
    trainHost: trainHost || hostnameFor(actualIp, 'train-booking'),
    context: context || 'YOUR-WRITE-CONTEXT',
    linuxUser: linuxUser || 'ubuntu',
    hostId: hostId || 'HOST-YOUR-MONITORED-HOST',
    actorId: actorId || 'YOUR-ACTOR-UUID',
    location: location || 'SYNTHETIC_LOCATION-YOUR-LOCATION-ID',
    exampleId, exampleTitle,
  };
  const key = templateProject.value;
  const json = format.value === 'json';
  const shown = {
    json, ssh: !json, tenant: !json && key !== 'issue',
    detector: !json && ['parcel', 'workshop'].includes(key), train: !json && key === 'train',
  };
  document.querySelectorAll('[data-setting]').forEach(label => {
    label.hidden = !shown[label.dataset.setting];
  });
  const octets = ip.split('.');
  const validIp = octets.length === 4 && octets.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  byId('template-note').textContent = ip === '203.0.113.42'
    ? 'The IP shown is an example. Replace it with your VM’s public IPv4.'
    : validIp ? 'Hostname fields override the names derived from your IP.' : 'Enter a valid public IPv4 to derive an sslip.io hostname.';
  byId('template-code').textContent = renderTemplate(format.value, key, values);
  byId('code-title').textContent = format.selectedOptions[0].textContent;
  byId('project-source').href = labs[key].repo;
  const used = [
    ['Issue board', 'https://' + values.boardHost + '/'],
    ['Workflow webhook', 'https://' + values.boardHost + '/webhooks/dynatrace'],
    ...(!json ? [['EC2 SSH target', values.linuxUser + '@' + values.ip]] : []),
    ...(shown.tenant ? [['dtctl context', values.context]] : []),
    ...(shown.detector ? [['Dynatrace host ID', values.hostId], ['Actor UUID', values.actorId]] : []),
    ...(shown.train ? [['Train app', 'https://' + values.trainHost], ['Synthetic location', values.location]] : []),
  ];
  byId('resolved').replaceChildren(...used.map(([label, value]) => {
    const row = node('tr');
    const header = node('th', label);
    header.scope = 'row';
    row.append(header, node('td', value, 'mono'));
    return row;
  }));
}
inputs.forEach(input => input.addEventListener('input', renderClassroom));
[format, templateProject].forEach(select => select.addEventListener('change', renderClassroom));
byId('copy').addEventListener('click', async () => {
  const code = byId('template-code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    byId('template-message').textContent = 'Copied.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(code);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    byId('template-message').textContent = 'Text selected. Use your browser’s copy command.';
  }
});
byId('download').addEventListener('click', () => {
  const blob = new Blob([byId('template-code').textContent + '\n'], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = 'lab-' + templateProject.value + '.' + extensions[format.value];
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
renderClassroom();
refresh();
