#!/usr/bin/env bash
# Runs on the server (as root), called by scripts/deploy.sh over SSH with the code as a tar on stdin.
# Unpacks it as a new release, installs packages, copies GEMINI_API_KEY out of the shared key vault into
# this service's own secrets file, switches "current", restarts, and checks /health. If the new release
# isn't healthy in 60 s it switches back. Keeps the newest 3.
#   git archive HEAD | ssh pulse /opt/pocket-web/release.sh <commit>
set -euo pipefail
SHA=${1:?commit id}
ROOT=/opt/pocket-web
NEW=$ROOT/releases/$(date -u +%Y%m%d-%H%M%S)-$SHA
OLD=""; [ -L "$ROOT/current" ] && OLD=$(readlink -f "$ROOT/current")   # empty on the very first deploy

mkdir -p "$NEW"
tar -x -C "$NEW"
cd "$NEW"
# Same tight box as the gateways (the 2026-12-22 OOM): reuse the live release's packages when the lock is
# unchanged; otherwise npm ci with a time limit, and never switch to a release that has no node_modules.
if [ -n "$OLD" ] && [ -d "$OLD/node_modules" ] && cmp -s "$OLD/package.json" package.json && cmp -s "$OLD/package-lock.json" package-lock.json; then
  echo "Packages unchanged: reusing $(basename "$OLD")'s node_modules."
  cp -al "$OLD/node_modules" node_modules
else
  echo "Packages changed: npm ci (free memory: $(free -m | awk '/^Mem:/{print $7}') MB)."
  timeout 900 npm ci --omit=dev --no-audit --no-fund --loglevel=error \
    || { echo "npm ci failed or took over 15 minutes. Nothing was switched; the live site is unchanged."; cd /; rm -rf "$NEW"; exit 1; }
fi
[ -d node_modules ] || { echo "No node_modules in the new release. Nothing was switched."; cd /; rm -rf "$NEW"; exit 1; }
echo "$SHA" > REVISION
chown -R root:root "$NEW" && chmod -R go-w "$NEW"

# Pocket Web's one secret is the free Gemini key. Keep secrets on the box (the Pulse way): read it from the
# shared key vault (never printed) into this service's own 600 file, owned by the pocket user.
VK=/var/lib/pulse-gateway/vault.env
install -d -m 755 /etc/pocket-web
if [ -f "$VK" ] && grep -q '^GEMINI_API_KEY=' "$VK"; then
  umask 077
  grep '^GEMINI_API_KEY=' "$VK" > /etc/pocket-web/secrets.env
  chown pocket:pocket /etc/pocket-web/secrets.env
  chmod 600 /etc/pocket-web/secrets.env
  echo "GEMINI_API_KEY copied from the key vault."
else
  echo "WARNING: GEMINI_API_KEY not found in the key vault ($VK). The free model route will refuse until it is set."
fi

ln -sfn "$NEW" "$ROOT/current.tmp" && mv -T "$ROOT/current.tmp" "$ROOT/current"
systemctl restart pocket-web

healthy() { curl -fs --max-time 5 http://127.0.0.1:8082/health | grep -q '"ok":true'; }
for _ in $(seq 30); do healthy && break; sleep 2; done
if healthy; then
  echo "LIVE: $SHA"
  ls -1dt "$ROOT"/releases/*/ | tail -n +4 | xargs -r rm -rf --
  exit 0
fi

echo "NOT HEALTHY after 60 s. Last log lines:"
journalctl -u pocket-web -n 25 --no-pager || true
if [ -n "$OLD" ] && [ -d "$OLD" ]; then
  ln -sfn "$OLD" "$ROOT/current.tmp" && mv -T "$ROOT/current.tmp" "$ROOT/current"
  systemctl restart pocket-web
  echo "Switched back to $(basename "$OLD")."
fi
exit 1
