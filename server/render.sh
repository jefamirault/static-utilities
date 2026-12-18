#!/usr/bin/env bash
#
# Fill in the server/*.in templates from .env and write them to server/out/
# (gitignored), ready to copy to the server. See README.md § Hosting.
set -euo pipefail
cd "$(dirname "$0")/.."
# shellcheck disable=SC1091
source .env
: "${APPS_DOMAIN:?set in .env}" "${REMOTE_PATH:?set in .env}" "${HOME_URL:?set in .env}"
export APPS_DOMAIN HOME_URL
export APPS_ROOT="$REMOTE_PATH"
export APPS_DOMAIN_RE="${APPS_DOMAIN//./\\.}"
export CERT_NAME="${CERT_NAME:-static-apps}"
mkdir -p server/out
for t in server/*.in; do
  out="server/out/$(basename "${t%.in}")"
  envsubst '${APPS_DOMAIN} ${APPS_DOMAIN_RE} ${APPS_ROOT} ${CERT_NAME} ${HOME_URL}' < "$t" > "$out"
  echo "wrote $out"
done
cp server/add-certificate-names.sh server/out/
