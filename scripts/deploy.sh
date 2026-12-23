#!/usr/bin/env bash
# deploy.sh — send the committed code to the server and release it. Used by `npm run ship`.
# The server is the SSH host named in POCKET_SSH_HOST (default "pulse"). It sends the committed
# tree (git archive HEAD) over SSH; release.sh on the server unpacks, installs, switches and health-checks.
set -euo pipefail
cd "$(dirname "$0")/.."
SERVER="${POCKET_SSH_HOST:-pulse}"
SHA=$(git rev-parse --short HEAD)
echo "Shipping $SHA to $SERVER ..."
git archive HEAD | ssh "$SERVER" /opt/pocket-web/release.sh "$SHA"
echo "Checking the public site ..."
curl -fs --max-time 10 https://pocketweb.pulsegateway.dev/health | head -c 400 || echo "(public health check didn't answer yet; DNS/Caddy may still be warming up)"
echo
