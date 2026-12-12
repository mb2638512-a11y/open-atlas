#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VENDOR_DIR="${MAP_ENGINES_VENDOR_DIR:-$ROOT/vendor/map-engines}"
mkdir -p "$VENDOR_DIR"

clone_or_update() {
  local url="$1"
  local dir="$2"
  if [[ -d "$dir/.git" ]]; then
    git -C "$dir" fetch --depth 1 origin
    git -C "$dir" pull --ff-only
  else
    git clone --depth 1 "$url" "$dir"
  fi
}

clone_or_update https://github.com/osm-search/Nominatim.git "$VENDOR_DIR/Nominatim"
clone_or_update https://github.com/Project-OSRM/osrm-backend.git "$VENDOR_DIR/osrm-backend"

echo "Upstream source checkouts ready in $VENDOR_DIR"
echo "Runtime containers are configured in docker-compose.yml (mediagis/nominatim and osrm/osrm-backend)."
