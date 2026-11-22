#!/usr/bin/env bash
# Create a named Cloudflare tunnel for ChipIn and point PUBLIC_HOSTNAME at it.
# Requires: cloudflared logged in (cloudflared tunnel login) with cert.pem in ~/.cloudflared.
set -euo pipefail

: "${PUBLIC_HOSTNAME:?set PUBLIC_HOSTNAME, e.g. chipin.example.com}"
TUNNEL_NAME="${CLOUDFLARE_TUNNEL_NAME:-chipin}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
CF_DIR="$ROOT/infra/cloudflared"

cd "$ROOT"
if [ -f "$CF_DIR/cert.pem" ]; then
  export TUNNEL_ORIGIN_CERT="$CF_DIR/cert.pem"
fi

TUNNEL_ID="$(cloudflared tunnel list --output json | node -e '
  const rows = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const name = process.env.TUNNEL_NAME;
  const row = rows.find((r) => r.name === name);
  if (row) process.stdout.write(row.id);
' TUNNEL_NAME="$TUNNEL_NAME" 2>/dev/null || true)"

if [ -z "${TUNNEL_ID:-}" ]; then
  TUNNEL_ID="$(cloudflared tunnel create "$TUNNEL_NAME" --output json | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).id)')"
fi

cp "$HOME/.cloudflared/$TUNNEL_ID.json" "$CF_DIR/$TUNNEL_ID.json"
sed -e "s|CLOUDFLARE_TUNNEL_ID|$TUNNEL_ID|g" -e "s|PUBLIC_HOSTNAME|$PUBLIC_HOSTNAME|g" \
  "$CF_DIR/config.yml" > "$CF_DIR/config.generated.yml"
mv "$CF_DIR/config.generated.yml" "$CF_DIR/config.yml"

cloudflared tunnel route dns "$TUNNEL_NAME" "$PUBLIC_HOSTNAME" || true

echo "Tunnel $TUNNEL_NAME ($TUNNEL_ID) → $PUBLIC_HOSTNAME"
echo "Now: docker compose --profile public up -d"
