# Dynatrace Lab Dashboard

A read-only companion to the existing Issue Tracking app. It reads the board's public issue API and adds a study dashboard. The issue board remains the webhook destination for all Dynatrace workflows.

| Section | What it shows | Controls |
| --- | --- | --- |
| Overview | Issues created by time bucket, counts by status and service, active issues, outcomes, and root-cause coverage | Time range, service, status, text search, demo-row toggle, refresh rate, and manual refresh |
| Issue register | Issue ID, title, service, status, created time, next stage, and available root-cause notes | Sort by creation time, expand details, and show more rows |
| Classroom | Reusable setup commands and webhook payloads for Issue Tracking, Parcel, User Sessions, and Train Booking | Project and format dropdowns, replaceable host and Dynatrace values, copy, download, and resolved-values table |

The time filter uses the issue's creation time. Statuses are the current values reported by the board. All charts and the issue register apply the same filters. Demo issues start hidden. The dashboard can show the last successful response if its source is temporarily unavailable.

## Deploy with the existing issue board

On the Linux VM, from this checkout, install Docker/Compose and configure a public DNS hostname for the dashboard. The command uses the default dedicated Caddy instance on ports 80 and 443.

    DASHBOARD_ORIGIN=https://YOUR-DASHBOARD-HOST \
      ISSUE_BOARD_ORIGIN=https://YOUR-ISSUE-BOARD-HOST bash setup.sh

To reuse a reverse proxy, set PROXY_NETWORK to its Docker network and route the dashboard hostname to dynatrace-lab-dashboard-app:3000. The script supports standalone docker-compose, the existing 1.29.2 Compose image, or the modern plugin. It validates the source API, builds the stateless app, and verifies the public snapshot endpoint.

No Dynatrace credential is needed to run the dashboard. The existing issue board already publishes the selected training issue fields. The dashboard has no write routes. The classroom templates run in the browser, and the app does not transmit the values students type there.

## Reuse a classroom template

1. Choose a project and Bash, PowerShell, Markdown, or Webhook JSON.
2. Enter the VM's public IPv4 address. Override the generated sslip.io hostname if your class uses custom DNS.
3. Fill in the applicable Dynatrace context, host entity ID, actor UUID, and Synthetic location. For JSON, you can replace the example issue ID and title.
4. Copy or download the result. PowerShell templates connect to the Ubuntu VM over SSH and require your own key path.
5. Read the selected project's runbook for prerequisites and use the resolved-values table to compare the URL and IDs. The generated examples do not ask for tokens or passwords.

## Local development

    npm test
    npm start

Open http://127.0.0.1:3000. Set ISSUE_BOARD_ORIGIN in the environment to read a different board.
