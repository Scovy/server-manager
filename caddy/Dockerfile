# Custom Caddy image with DNS-01 challenge providers (Porkbun, Cloudflare)
# Used when CADDY_ACME_DNS_PROVIDER is configured (e.g. homelab behind NAT/Proxmox).
FROM caddy:2-builder-alpine AS builder

RUN xcaddy build \
    --with github.com/caddy-dns/porkbun \
    --with github.com/caddy-dns/cloudflare

FROM caddy:2-alpine

COPY --from=builder /usr/bin/caddy /usr/bin/caddy
