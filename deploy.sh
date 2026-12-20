#!/usr/bin/env bash
#
# Deploy apps to their subdomains: each top-level app folder <slug>/ is
# rsynced to $REMOTE_PATH/<slug>/ on the server, which nginx serves at
# https://<slug>.$APPS_DOMAIN/ (see server/ in the static-utilities repo).
#
# Usage:
#   ./deploy.sh --dry-run          # preview every app
#   ./deploy.sh                    # deploy every app
#   ./deploy.sh [--dry-run] a b    # only apps a and b
#
# Settings come from .env (copy .env.example). Two repos deploy into the same
# $REMOTE_PATH, so each app folder on the server gets a .source file naming
# the repo it came from, and a deploy refuses to overwrite another repo's app.

set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -f .env ]]; then
  echo "Error: .env not found. Copy .env.example to .env and fill it in." >&2
  exit 1
fi
# shellcheck disable=SC1091
source .env
: "${REMOTE_USER:?set in .env}" "${REMOTE_HOST:?set in .env}" "${REMOTE_PATH:?set in .env}" "${APPS_DOMAIN:?set in .env}"

DRY=()
APPS=()
for arg in "$@"; do
  case "$arg" in
    --dry-run|-n) DRY=(--dry-run) ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *) APPS+=("${arg%/}") ;;
  esac
done

# An app is any top-level folder with an index.html.
if [[ ${#APPS[@]} -eq 0 ]]; then
  for d in */; do
    d=${d%/}
    [[ -f "$d/index.html" ]] && APPS+=("$d")
  done
fi
for app in "${APPS[@]}"; do
  [[ -f "$app/index.html" ]] || { echo "Error: $app/index.html not found." >&2; exit 1; }
  [[ "$app" =~ ^[a-z0-9-]+$ ]] || { echo "Error: '$app' is not a valid subdomain name." >&2; exit 1; }
done

REPO=$(basename "$(git rev-parse --show-toplevel 2>/dev/null || pwd)")
SSH="${REMOTE_USER}@${REMOTE_HOST}"

# ── Refuse to overwrite an app another repo deployed ─────────────────────────
owners=$(ssh "$SSH" "cd '$REMOTE_PATH' 2>/dev/null && for f in */.source; do [ -f \"\$f\" ] && echo \"\${f%/.source} \$(cat \"\$f\")\"; done; true")
for app in "${APPS[@]}"; do
  owner=$(awk -v a="$app" '$1 == a { print $2 }' <<<"$owners")
  if [[ -n "$owner" && "$owner" != "$REPO" ]]; then
    echo "Error: $app.$APPS_DOMAIN was deployed from $owner, not $REPO. Rename one of them." >&2
    exit 1
  fi
done

# ── Deploy stamp (see the deploy-stamping pattern: public on purpose) ────────
COMMIT=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
BRANCH=$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)
DIRTY=false; git diff --quiet HEAD -- 2>/dev/null || DIRTY=true
STAMP=$(printf '{"deployed_at":"%s","commit":"%s","branch":"%s","dirty":%s,"repo":"%s"}' \
  "$(date -u +%FT%TZ)" "$COMMIT" "$BRANCH" "$DIRTY" "$REPO")
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

# ── Each app: copy symlinks as real files (base.css, site.js…), drop the
#    card sources (card.json, logo.svg), add the stamp and the owner marker.
#    card/ ships: the portfolio's tiles load their images from there. ───────
for app in "${APPS[@]}"; do
  echo "── $app → https://$app.$APPS_DOMAIN/"
  mkdir -p "$STAGE/$app"
  printf '%s\n' "$STAMP" > "$STAGE/$app/deploy.json"
  printf '%s\n' "$REPO" > "$STAGE/$app/.source"
  rsync -a --copy-links \
    --exclude 'card.json' --exclude 'logo.svg' --exclude '.DS_Store' \
    "$app/" "$STAGE/$app/"
  rsync -avz --delete --mkpath "${DRY[@]}" "$STAGE/$app/" "$SSH:$REMOTE_PATH/$app/"
done

[[ ${#DRY[@]} -gt 0 ]] && { echo; echo "Dry run: nothing was uploaded."; exit 0; }

# ── TLS: is every deployed app on the shared certificate? ────────────────────
missing=()
sans=$(echo | openssl s_client -connect "${REMOTE_HOST}:443" -servername "${APPS[0]}.$APPS_DOMAIN" 2>/dev/null \
  | openssl x509 -noout -ext subjectAltName 2>/dev/null || true)
for app in "${APPS[@]}"; do
  grep -q "DNS:$app.$APPS_DOMAIN\b" <<<"$sans" || missing+=("$app")
done
if [[ ${#missing[@]} -gt 0 ]]; then
  echo
  echo "Not on the apps certificate yet: ${missing[*]}"
  echo "Add them (every current name plus the new ones) with server/add-certificate-names.sh."
fi

# The deployed apps' addresses, last, so the terminal makes them clickable.
echo
echo "Done. Deployed:"
for app in "${APPS[@]}"; do echo "  https://$app.$APPS_DOMAIN/"; done
