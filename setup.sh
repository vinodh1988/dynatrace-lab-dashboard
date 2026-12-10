#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
for tool in docker curl; do command -v "$tool" >/dev/null; done
: "${DASHBOARD_ORIGIN:?Set DASHBOARD_ORIGIN to the public HTTPS dashboard URL}"
: "${ISSUE_BOARD_ORIGIN:?Set ISSUE_BOARD_ORIGIN to the existing public issue board URL}"
export PROXY_NETWORK="${PROXY_NETWORK:-dynatrace-dashboard-public}"
export ISSUE_BOARD_ORIGIN
for origin in "$DASHBOARD_ORIGIN" "$ISSUE_BOARD_ORIGIN"; do
  [[ "$origin" =~ ^https://[A-Za-z0-9.-]+/?$ ]] ||
    { echo 'Use HTTPS origins on standard port 443 without a path.' >&2; exit 1; }
done
dashboard=${DASHBOARD_ORIGIN%/}
board=${ISSUE_BOARD_ORIGIN%/}
curl -fsS --max-time 10 "$board/api/issues" >/dev/null
compose() {
  set -- -p dynatrace-lab-dashboard "$@"
  if command -v docker-compose >/dev/null; then docker-compose "$@"
  elif docker image inspect docker/compose:1.29.2 >/dev/null 2>&1; then
    docker run --rm --pull=never -e COMPOSE_API_VERSION=1.44 -e DOCKER_API_VERSION=1.44 \
      -e PROXY_NETWORK -e ISSUE_BOARD_ORIGIN -v /var/run/docker.sock:/var/run/docker.sock \
      -v "$PWD:$PWD" -w "$PWD" docker/compose:1.29.2 "$@"
  else docker compose "$@"; fi
}
docker network inspect "$PROXY_NETWORK" >/dev/null 2>&1 || docker network create "$PROXY_NETWORK" >/dev/null
compose config --quiet
# Compose v1 may not preserve image metadata needed for automatic recreation.
# Replace only this stateless service when there is a new image or a new setting.
compose build dashboard
current=$(docker ps -aq --filter label=com.docker.compose.project=dynatrace-lab-dashboard --filter label=com.docker.compose.service=dashboard | head -1)
desired=$(docker image inspect -f '{{.Id}}' dynatrace-lab-dashboard:local 2>/dev/null || true)
existing_env=''
existing_image=''
existing_proxy=''
if [[ -n "$current" ]]; then
  existing_env=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$current" | sed -n 's/^ISSUE_BOARD_ORIGIN=//p')
  existing_image=$(docker inspect -f '{{.Image}}' "$current")
  existing_proxy=$(docker inspect -f '{{range $name, $value := .NetworkSettings.Networks}}{{println $name}}{{end}}' "$current")
fi
if [[ -n "$current" && ( "$existing_image" != "$desired" || "$existing_env" != "$ISSUE_BOARD_ORIGIN" || "$existing_proxy" != "$PROXY_NETWORK" ) ]]; then
  compose stop dashboard
  compose rm -f dashboard
fi
compose up -d --no-build --no-deps --no-recreate dashboard
if [[ "$PROXY_NETWORK" == dynatrace-dashboard-public ]]; then
  install -d -m 0700 .lab-runtime
  printf '%s {\n    reverse_proxy dynatrace-lab-dashboard-app:3000\n}\n' "$dashboard" > .lab-runtime/Caddyfile
  if docker container inspect dynatrace-lab-dashboard-https >/dev/null 2>&1; then
    docker start dynatrace-lab-dashboard-https >/dev/null
    docker exec dynatrace-lab-dashboard-https caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
  else
    docker run -d --name dynatrace-lab-dashboard-https --restart unless-stopped --network "$PROXY_NETWORK" \
      -p 80:80 -p 443:443 -v "$PWD/.lab-runtime/Caddyfile:/etc/caddy/Caddyfile:ro" \
      -v dynatrace-lab-dashboard-certificates:/data caddy:2 >/dev/null
  fi
fi
curl -fsS --retry 12 --retry-delay 5 --retry-all-errors --max-time 10 "$dashboard/api/snapshot" >/dev/null
printf 'Dashboard: %s/\nIssue board: %s/\n' "$dashboard" "$board"
