# Open Atlas

**Open-source global mapping, 3D maps, live location sharing, offline maps and intelligent navigation platform.**

Open Atlas is being built as a self-hostable, privacy-conscious mapping platform. The first milestone is a responsive web map with place search, draggable destination pin, browser GPS, reverse geocoding, driving directions and shareable live locations.

## Current implementation

- MapLibre GL JS map canvas with the OpenFreeMap Liberty style.
- OpenStreetMap Nominatim place search and reverse geocoding.
- 500 ms UI debounce, request cancellation, in-memory result caching and a conservative request-spacing guard for the public Nominatim service.
- Browser GPS tracking with `watchPosition`.
- Tap-to-drop and drag-to-move destination pin.
- OSRM driving route rendered as a GeoJSON line.
- Timed live location sharing with Redis TTL sessions, owner-only GPS updates, Socket.IO viewer broadcasts and a public `/share/:id` map page.
- Responsive mobile-first drawer and search UI.
- Installable PWA with a limited offline app-shell fallback. Map tiles, geocoding and routing still require internet.
- Docker deployment baseline for the web app, sharing API and Redis, with Nginx SPA/WebSocket proxy and a Caddy HTTPS example.

## Stack

| Layer | Technology |
| --- | --- |
| Map renderer | MapLibre GL JS |
| Initial map style | OpenFreeMap Liberty |
| Geocoding | Nominatim / OpenStreetMap |
| Routing | OSRM (driving only) |
| UI | React + TypeScript + Vite |
| Location | Browser Geolocation API |
| Live sharing | Node.js + Express + Socket.IO + Redis |
| Deployment | Docker Compose + Nginx + Caddy (host) |

## Run locally

Requirements: Node.js 20.19+ or 22.12+.

```bash
npm install
cp .env.example .env
npm run dev
```

Production build and checks:

```bash
npm run typecheck
npm run server:check
npm run server:test
npm run build
npm run preview
```

## Docker deployment

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the single-host deployment guide.

Quick local backend + frontend container start:

```bash
cp .env.server.example .env.server
docker compose up --build
```

The web app is available at http://localhost:8081 and the API health endpoint at http://localhost:8080/healthz. For a public deployment, configure the exact APP_ORIGIN and PUBLIC_APP_URL in .env.server and put Caddy or another correctly configured HTTPS reverse proxy in front of the web container. The API and Redis are not intended to be exposed directly to the public internet.

## Live sharing API

The API requires Redis and refuses to start without it. `POST /api/shares` creates a 15-minute, 1-hour or 8-hour share and returns a private owner token plus a public share URL. Keep the owner token secret. Viewers can read the current location and subscribe to Socket.IO updates; only the owner can publish updates or revoke a share. Redis TTL removes expired sessions.

## Offline maps

Regional offline map downloads are not implemented yet. The current PWA caches only the app shell and same-origin static assets. See [docs/OFFLINE_MAPS.md](docs/OFFLINE_MAPS.md) for the proposed PMTiles package architecture, storage lifecycle and acceptance tests.

## Routing

The current route provider supports driving only through OSRM. Walking and cycling modes are not implemented. See [docs/ROUTING.md](docs/ROUTING.md) for the planned Valhalla/GraphHopper provider abstraction and multi-modal routing work.

## Public data services

The app currently defaults to public demo endpoints. They are not production service-level agreements and have usage policies, capacity limits and availability constraints. Before opening the app to significant public traffic, deploy managed/self-hosted tile, geocoding and routing infrastructure or select providers whose terms fit the use case. Do not proxy public services to evade their policies.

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

Never publish the private owner token or store it in a public share URL.

## Attribution and licenses

- MapLibre GL JS: BSD-3-Clause.
- OpenStreetMap data: © OpenStreetMap contributors, ODbL.
- OpenFreeMap tiles/styles: follow the current OpenFreeMap service and attribution terms.
- Nominatim and OSRM: open-source projects; public demo servers have separate usage policies.

Keep visible map attribution enabled. Review upstream licenses and service terms before redistributing data, operating public infrastructure or changing providers.

## Project status

Early development — not yet production-ready. CI currently typechecks and builds the frontend and runs live-sharing integration tests against Redis. The deployment files are a baseline and have not yet been exercised on a public server. Offline regional downloads, walking/cycling routing, turn-by-turn guidance, production data infrastructure, observability and load/security testing remain future milestones.
