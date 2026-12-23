#!/usr/bin/env bash
# setup.sh — one-time server setup for Pocket Web, run once as root on the RackNerd box.
# Creates the service user and folders, installs the systemd unit, and adds the Caddy site block.
# It does NOT need Postgres. Run deploy/release.sh (via `npm run ship` from the laptop/phone) after this.
# DNS for pocketweb.pulsegateway.dev must already point at this box (A record, DNS-only) so Caddy can
# fetch a certificate.
set -euo pipefail

id pocket >/dev/null 2>&1 || useradd --system --home /var/lib/pocket-web --shell /usr/sbin/nologin pocket
install -d -o pocket -g pocket -m 750 /var/lib/pocket-web
install -d -m 755 /opt/pocket-web /opt/pocket-web/releases /etc/pocket-web

# The release script lives at a fixed path so `ssh pulse /opt/pocket-web/release.sh` works.
install -m 755 "$(dirname "$0")/release.sh" /opt/pocket-web/release.sh
install -m 644 "$(dirname "$0")/pocket-web.service" /etc/systemd/system/pocket-web.service
systemctl daemon-reload
systemctl enable pocket-web

# Caddy site block (HTTPS + gzip, reverse proxy to the service on 8082). Added once.
CADDY=/etc/caddy/Caddyfile
if ! grep -q "pocketweb.pulsegateway.dev" "$CADDY"; then
  cat >> "$CADDY" <<'BLOCK'

# Pocket Web (open agentic web phone app), repo pocket-web.
pocketweb.pulsegateway.dev {
	encode gzip
	reverse_proxy 127.0.0.1:8082
}
BLOCK
  caddy validate --config "$CADDY" --adapter caddyfile && systemctl reload caddy
  echo "Caddy block added and reloaded."
else
  echo "Caddy block already present."
fi
echo "Setup done. Now deploy the code: npm run ship -- \"first deploy\" (or git archive HEAD | ssh pulse /opt/pocket-web/release.sh <sha>)."
