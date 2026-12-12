#!/usr/bin/env bash
set -euo pipefail

# Default to the Pakistan regional extract. Override with any Geofabrik .osm.pbf URL.
OSM_PBF_URL="${OSM_PBF_URL:-https://download.geofabrik.de/asia/pakistan-latest.osm.pbf}"
TARGET_DIR="${OSM_DATA_DIR:-data/osm}"
TARGET_FILE="$TARGET_DIR/region.osm.pbf"

mkdir -p "$TARGET_DIR"
if [[ -s "$TARGET_FILE" ]]; then
  echo "Existing extract found: $TARGET_FILE"
  echo "Delete it first if you want to download a fresh snapshot."
  exit 0
fi

echo "Downloading OpenStreetMap extract:"
echo "$OSM_PBF_URL"
curl --fail --location --retry 3 --continue-at - "$OSM_PBF_URL" --output "$TARGET_FILE"
echo "Saved $TARGET_FILE"
