export const labs = {
  issue: { title: 'Issue Tracking', folder: 'dynatrace/cli-project/issue-tracking', repo: 'https://github.com/vinodh1988/issue-tracking', service: 'Issue Tracking' },
  parcel: { title: 'Parcel Issue Tracker', folder: 'parcel-issue-tracker', repo: 'https://github.com/vinodh1988/issue-tracking/tree/main/lab-scripts', service: 'Parcel tracking' },
  workshop: { title: 'User Sessions', folder: 'user-session-demo', repo: 'https://github.com/vinodh1988/user-session-demo', service: 'Workshop Registration' },
  train: { title: 'Train Booking', folder: 'dynatrace/cli-project/train-booking-synthetic-lab', repo: 'https://github.com/vinodh1988/train-booking-synthetic-lab', service: 'Train Booking' },
};

const quoteBash = value => "'" + String(value).replaceAll("'", "'\"'\"'") + "'";
const quotePS = value => "'" + String(value).replaceAll("'", "''") + "'";
export const hostnameFor = (ip, label) => `${label}.${ip}.sslip.io`;

function env(values) {
  return Object.entries(values).map(([name, value]) => name + '=' + quoteBash(value)).join(' ');
}

export function renderTemplate(kind, project, values) {
  const lab = labs[project];
  const { ip, boardHost, trainHost, context, linuxUser, location, hostId, actorId } = values;
  const boardOrigin = 'https://' + boardHost;
  const boardEnv = '/home/' + linuxUser + '/dynatrace/cli-project/issue-tracking/.env';
  const workspace = '/home/' + linuxUser + '/' + lab.folder;
  const webhook = boardOrigin + '/webhooks/dynatrace';
  const tenant = {
    DTCTL_CONTEXT: context, ISSUE_BOARD_ENV: boardEnv, RUN_SMOKE: '1',
  };
  const task = project === 'issue'
    ? { PUBLIC_BASE_URL: boardOrigin }
    : project === 'train'
      ? { ...tenant, TRAIN_ORIGIN: 'https://' + trainHost, SYNTHETIC_LOCATION_ID: location, EXECUTE_MONITORS: '1' }
      : { ...tenant, DT_HOST_ID: hostId, DT_ACTOR_ID: actorId };
  const command = 'cd ' + quoteBash(workspace) + ' && ' + env(task) + ' bash setup.sh';
  switch (kind) {
    case 'powershell':
      return [
        '# Run from Windows PowerShell with an authorized SSH key.',
        "$key = 'C:\\path\\to\\ec2-key.pem'",
        '$remote = ' + quotePS(command),
        'ssh -i $key ' + quotePS(linuxUser + '@' + ip) + ' $remote',
      ].join('\n');
    case 'markdown':
      return [
        '# ' + lab.title + ' setup',
        '',
        '- VM: `' + linuxUser + '@' + ip + '`',
        '- Issue board: ' + boardOrigin + '/',
        '- Webhook: `' + webhook + '`',
        '',
        'Run in Bash on the VM, with Docker and the required Dynatrace permissions:',
        '',
        '```bash', command, '```',
        '',
        'Open the board and check the new issue for this lab.',
        '',
        '[Project source](' + lab.repo + ')',
      ].join('\n');
    case 'json':
      return JSON.stringify({
        externalId: values.exampleId || 'LAB-' + project.toUpperCase() + '-001',
        title: values.exampleTitle || lab.title + ' classroom verification',
        service: lab.service,
      }, null, 2);
    default:
      return ['# Run in Bash on the Ubuntu VM.', command, '', 'curl -fsS ' + quoteBash(boardOrigin + '/api/issues')].join('\n');
  }
}
