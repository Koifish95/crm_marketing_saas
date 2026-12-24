#!/usr/bin/env bash
set -euo pipefail

# Renew all Let's Encrypt certs and copy live PEMs into deploy/edge/certs/.
# Intended for daily cron. After copy, reload nginx if the edge container is up.
#
# A failed step does not stop the later ones: whatever is valid is still copied and served.
# The result goes to $EDGE_ROOT/renew-status.txt, which the Control Plane reads for
# "Needs attention", and the script exits 1 when anything failed.

ROOT=${EDGE_ROOT:-$(cd "$(dirname "$0")" && pwd)}
WEBROOT="$ROOT/acme"
LE="$ROOT/letsencrypt"
CERTS="$ROOT/certs"
STATUS_FILE="$ROOT/renew-status.txt"

mkdir -p "$WEBROOT" "$LE" "$CERTS"

result=ok
log=""

note() {
  log+="$*"$'\n'
}

fail() {
  result=failed
  note "$*"
}

# The status file never holds a key or an email address, whatever the tools print.
write_status() {
  {
    echo "time=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "result=$result"
    echo "output:"
    printf '%s' "$log" \
      | sed -E -e '/-----BEGIN/,/-----END/d' -e 's/[^[:space:]@]+@[^[:space:]@]+/[email removed]/g' \
      | tail -n 20 | cut -c1-300
  } >"$STATUS_FILE.tmp"
  chmod 0644 "$STATUS_FILE.tmp"
  mv -f "$STATUS_FILE.tmp" "$STATUS_FILE"
}

if output=$(docker run --rm \
  -v "$WEBROOT:/var/www/acme" \
  -v "$LE:/etc/letsencrypt" \
  certbot/certbot renew --webroot -w /var/www/acme --non-interactive 2>&1); then
  note "$output"
else
  note "$output"
  fail "certbot renew failed."
fi

if [[ -d "$LE/live" ]]; then
  for live in "$LE/live"/*; do
    [[ -d "$live" ]] || continue
    name=$(basename "$live")
    [[ -f "$live/fullchain.pem" && -f "$live/privkey.pem" ]] || continue
    if ! openssl x509 -checkend 0 -noout -in "$live/fullchain.pem" >/dev/null 2>&1; then
      fail "$name: the renewed certificate is expired or unreadable; not copied."
      continue
    fi
    if ! { mkdir -p "$CERTS/$name" \
      && cp -L "$live/fullchain.pem" "$CERTS/$name/fullchain.pem" \
      && cp -L "$live/privkey.pem" "$CERTS/$name/privkey.pem" \
      && chmod 0644 "$CERTS/$name/fullchain.pem" \
      && chmod 0600 "$CERTS/$name/privkey.pem"; }; then
      fail "$name: could not copy the certificate files."
    fi
  done
fi

if docker inspect -f '{{.State.Running}}' sic-production-edge 2>/dev/null | grep -q true; then
  if ! output=$(docker exec sic-production-edge nginx -t 2>&1); then
    note "$output"
    fail "nginx -t failed; nginx was not reloaded."
  elif ! output=$(docker exec sic-production-edge nginx -s reload 2>&1); then
    note "$output"
    fail "nginx reload failed."
  fi
fi

write_status
if [[ $result != ok ]]; then
  cat "$STATUS_FILE" >&2
  exit 1
fi
