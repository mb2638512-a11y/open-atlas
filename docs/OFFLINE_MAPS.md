# Offline maps architecture

Status: design only. Open Atlas currently caches its app shell; it does not download or render offline map regions.

## Recommended format

Use PMTiles for read-only vector basemaps. A PMTiles archive is a single range-readable file that can be hosted on object storage/CDN and read by MapLibre through the PMTiles protocol adapter. Keep the source attribution and data-license metadata with every regional package. MBTiles remains a useful import/build format, but should not be the browser delivery format unless a region is explicitly converted or served through a tile server.

## Region package lifecycle

1. User chooses a named region and sees estimated archive size, date, zoom range and attribution.
2. Backend catalog returns a signed/allowlisted PMTiles URL plus a manifest containing region ID, version, byte size, checksum, min/max zoom and source attribution.
3. Browser checks available storage with the Storage API where supported and asks for explicit download confirmation.
4. Download the archive with resumable/range-capable logic where the host supports it. Verify checksum before marking it ready.
5. Store the archive in OPFS (preferred for large files where supported) or IndexedDB for smaller files. Do not assume Cache Storage can safely hold arbitrarily large files.
6. Register the PMTiles archive as a MapLibre source when online or offline. Keep the online style as the default fallback.
7. Show package state (queued/downloading/ready/outdated/failed), size, last updated date and a delete action. Deleting a package must not delete user data.
8. Update packages atomically: download and verify a new version before switching the active manifest, then remove the old archive only after success.

## Important implementation constraints

- Never silently download a large region or consume metered data.
- Respect browser storage quotas and handle storage quota errors, eviction and private-browsing limitations.
- A service worker app-shell cache is not a substitute for a vector-tile archive.
- The style, glyphs, sprites and any required fonts/sprites must also be available offline; a PMTiles archive alone is not a complete offline map.
- Geocoding and route calculation remain online until separate offline search and routing datasets are installed.
- Clearly label stale map data and provide a manual package refresh.
- Do not scrape or bulk-download public tile demo servers. Use a provider with suitable offline/redistribution rights or build regional extracts from properly licensed OpenStreetMap data.

## Build sequence

1. Add a package catalog schema and test fixtures.
2. Add PMTiles protocol support to MapLibre and a single locally bundled test archive.
3. Add package download, checksum verification, storage quota checks and deletion.
4. Add region selection and package status UI.
5. Add offline style assets and an offline-mode indicator.
6. Add regional QA for missing tiles, zoom limits, attribution and low-storage devices.

## Acceptance tests

- A downloaded test region renders with network disabled.
- An uninstalled region displays a clear offline-unavailable message.
- Interrupted downloads can resume or restart safely.
- A corrupt archive never becomes active.
- Storage quota failure leaves the previous package intact.
- Removing a package frees its storage and does not affect another region.
