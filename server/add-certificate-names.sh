#!/usr/bin/env bash
#
# Run ON THE SERVER with sudo. Issues (or expands) the one certificate that
# covers every deployed app: one name per folder in APPS_ROOT that has an
# index.html. Run it after the first deploy of any new app.
#
#   sudo bash add-certificate-names.sh <apps-domain> [apps-root] [cert-name]
#   e.g. sudo bash add-certificate-names.sh jefamirault.com /var/www/apps static-apps
set -euo pipefail
DOMAIN=${1:?apps domain, e.g. example.com}
ROOT=${2:-/var/www/apps}
CERT=${3:-static-apps}

names=()
for d in "$ROOT"/*/; do
  slug=$(basename "$d")
  [[ "$slug" =~ ^[a-z0-9-]+$ && -f "$d/index.html" ]] && names+=(-d "$slug.$DOMAIN")
done
[[ ${#names[@]} -gt 0 ]] || { echo "No apps in $ROOT yet: deploy first." >&2; exit 1; }
mkdir -p "$ROOT/_acme"

echo "Certificate $CERT for: ${names[*]//-d /}"
certbot certonly --webroot -w "$ROOT/_acme" --cert-name "$CERT" --non-interactive --keep-until-expiring "${names[@]}"
nginx -t && systemctl reload nginx
