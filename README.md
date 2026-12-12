# Open Atlas

**Open-source global mapping, 3D maps, live location sharing, offline maps and intelligent navigation platform.**

Open Atlas is being built as a self-hostable, privacy-conscious mapping platform. The first milestone is a responsive web map with place search, draggable destination pin, browser GPS, reverse geocoding, driving directions and a shareable location payload.

## Current implementation

- MapLibre GL JS map canvas with the OpenFreeMap Liberty style.
- OpenStreetMap Nominatim place search and reverse geocoding.
- 500 ms UI debounce, request cancellation, in-memory result caching and a conservative request-spacing guard for the public Nominatim service.
- Browser GPS tracking with `watchPosition`.
- Tap-to-drop and drag-to-move destination pin.
- OSRM driving route rendered as a GeoJSON line.
- One-time location payload generation.
- End-to-end timed live location sharing with Redis TTL sessions, owner-only GPS updates, Socket.IO viewer broadcasts and a public `/share/:id` map page.
- Responsive mobile-first drawer and search UI.
- Installable PWA with a limited offline app-shell fallback (map tiles and search/routing still require internet).

## Stack

| Layer | Technology |
| --- | --- |
| Map renderer | MapLibre GL JS |
| Initial map style | OpenFreeMap Liberty |
| Geocoding | Nominatim / OpenStreetMap |
| Routing | OSRM |
| UI | React + TypeScript + Vite |
| Location | Browser Geolocation API |

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
cp .env.example .env
npm run dev
```

Production build:

```bash
npm run typecheck
npm run build
npm run preview
```

## Offline behavior

The PWA caches the app shell and same-origin static assets for faster repeat launches. It does not download map regions or cache third-party map tiles, geocoding responses or routes. Offline regional maps are a separate roadmap feature.

## Configuration

Set optional service URLs in `.env`:

- `VITE_MAP_STYLE_URL`
- `VITE_NOMINATIM_URL`
- `VITE_OSRM_URL`
- `VITE_SHARING_API_URL` (leave blank when the API is reverse-proxied on the same origin; set it to the API origin for a separate host)

The app defaults to the public demo endpoints. Those endpoints are **not** a production service-level agreement and have usage policies, capacity limits and availability constraints. Before opening the app to significant public traffic, deploy managed/self-hosted tile, geocoding and routing infrastructure or select providers whose terms fit the use case. Do not proxy public services to evade their policies.

## Important production roadmap

1. Deploy and load-test the sharing API, verify HTTPS/reverse-proxy behavior, and add automated end-to-end tests for owner/viewer sessions and expiry.
2. Add Valhalla or GraphHopper as a second routing engine and walking/cycling profiles.
3. Add offline regional packages using PMTiles/MBTiles and a service worker.
4. Add a tile/data pipeline, self-hosted geocoding and routing, observability, quotas and caching.
5. Add turn-by-turn guidance, rerouting, route alternatives, voice instructions and map matching.
6. Add mobile apps and a documented SDK/API.

## Live sharing API (backend preview)

The live-sharing API is implemented separately from the map UI. It requires Redis; the service intentionally refuses to start without persistent TTL storage.

```bash
cp .env.server.example .env.server
# Edit APP_ORIGIN and PUBLIC_APP_URL for your deployed frontend.
docker compose up --build
```

The API listens on port `8080`. `GET /healthz` is its health check. `POST /api/shares` creates a 15-minute, 1-hour or 8-hour share and returns a private owner token plus a public share URL. The owner token must remain secret. Viewers can read the current location and subscribe to Socket.IO updates; only the owner can publish updates or revoke a share. Redis TTL removes expired sessions. Configure `APP_ORIGIN` as a comma-separated exact origin allowlist and put the API behind HTTPS and a trusted reverse proxy before public deployment. The browser UI creates timed sessions, opens the share link, sends current GPS updates over Socket.IO and renders the receiver's live marker at `/share/:id`. The API URL defaults to the same origin; for a separate API host set `VITE_SHARING_API_URL` in the frontend build environment. This is an early implementation and still needs deployment, automated integration tests, HTTPS/reverse-proxy configuration and production load/security review.

## Location sharing payload

```json
{
  "type": "location",
  "lat": 24.8607,
  "lng": 67.0011,
  "address": "Example address",
  "isLive": true,
  "expiresAt": "2026-12-11T18:00:00.000Z"
}
```

The live-sharing API uses a private owner token for update/revoke authorization. Never publish that token or store it in a public share URL.

## Attribution and licenses

- MapLibre GL JS: BSD-3-Clause.
- OpenStreetMap data: © OpenStreetMap contributors, ODbL.
- OpenFreeMap tiles/styles: follow the current OpenFreeMap service and attribution terms.
- Nominatim and OSRM: open-source projects; public demo servers have separate usage policies.

Keep visible map attribution enabled. Review the upstream license and service terms before redistributing data, operating public infrastructure or changing providers.

## Project status

Early development — not yet production-ready. Public demo map/geocoding/routing endpoints, offline regional downloads, turn-by-turn navigation, user accounts and full production operations remain future milestones. Live location sharing is implemented but has not yet been deployed or independently end-to-end tested.
