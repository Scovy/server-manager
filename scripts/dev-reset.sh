#!/usr/bin/env bash
# Reset the dev stack (DB, Caddy certs/config, marketplace routes) back to a clean
# first-run state so the Setup Wizard can be tested from scratch.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "==> Stopping dev stack and removing backend/caddy volumes..."
docker compose -f docker-compose.dev.yml down
docker volume rm -f \
  "$(basename "$ROOT_DIR")_dev_backend_data" \
  "$(basename "$ROOT_DIR")_dev_caddy_data" \
  "$(basename "$ROOT_DIR")_dev_caddy_config" 2>/dev/null || true

echo "==> Resetting Caddy bootstrap config to :80..."
cat > caddy/generated_globals.caddy <<'EOF'
{
    email admin@example.com
    acme_ca https://acme-v02.api.letsencrypt.org/directory
}
EOF

cat > caddy/generated_site.caddy <<'EOF'
:80 {
    handle /api/containers/*/logs {
        reverse_proxy backend:8000 {
            flush_interval -1
        }
    }

    handle /api/* {
        reverse_proxy backend:8000
    }

    handle /ws/* {
        reverse_proxy backend:8000
    }

    handle {
        reverse_proxy frontend:3000
    }

    encode gzip zstd
}
EOF

cat > caddy/marketplace_apps.caddy <<'EOF'
# Auto-generated marketplace routes.
# Managed by backend service and Caddy reload.
EOF

echo "==> Starting dev stack..."
docker compose -f docker-compose.dev.yml up -d
echo "==> Ready! Open http://$(hostname -I | awk '{print $1}')/setup"
