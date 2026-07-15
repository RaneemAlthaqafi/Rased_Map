# syntax=docker/dockerfile:1

FROM caddy:2-alpine

COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=10s --retries=5 --start-period=15s \
  CMD wget -qO- http://127.0.0.1/api/build-version >/dev/null 2>&1 || exit 1
