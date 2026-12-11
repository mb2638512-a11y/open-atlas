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
- One-time and timed live-location payload generation.
- Responsive mobile-first drawer and search UI.\n- Installable PWA with a limited offline app-shell fallback (map tiles and search/routing still require internet).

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

## Offline behavior\n\nThe PWA caches the app shell and same-origin static assets for faster repeat launches. It does not download map regions or cache third-party map tiles, geocoding responses or routes. Offline regional maps are a separate roadmap feature.\n\n## Configuration

Set optional service URLs in `.env`:

- `VITE_MAP_STYLE_URL`
- `VITE_NOMINATIM_URL`
- `VITE_OSRM_URL`

The app defaults to the public demo endpoints. Those endpoints are **not** a production service-level agreement and have usage policies, capacity limits and availability constraints. Before opening the app to significant public traffic, deploy managed/self-hosted tile, geocoding and routing infrastructure or select providers whose terms fit the use case. Do not proxy public services to evade their policies.

## Important production roadmap

1. Add an application backend, authenticated sessions and Socket.IO/WebSocket delivery for live sharing. The current UI creates the required payload and uses the device share sheet or clipboard; it does not yet deliver continuous location updates to another user.
2. Add Valhalla or GraphHopper as a second routing engine and walking/cycling profiles.
3. Add offline regional packages using PMTiles/MBTiles and a service worker.
4. Add a tile/data pipeline, self-hosted geocoding and routing, observability, quotas and caching.
5. Add turn-by-turn guidance, rerouting, route alternatives, voice instructions and map matching.
6. Add mobile apps and a documented SDK/API.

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

For actual live sharing, the client must send periodic GPS updates to an authenticated backend until `expiresAt`; the initial UI only prepares and shares the payload.

## Attribution and licenses

- MapLibre GL JS: BSD-3-Clause.
- OpenStreetMap data: © OpenStreetMap contributors, ODbL.
- OpenFreeMap tiles/styles: follow the current OpenFreeMap service and attribution terms.
- Nominatim and OSRM: open-source projects; public demo servers have separate usage policies.

Keep visible map attribution enabled. Review the upstream license and service terms before redistributing data, operating public infrastructure or changing providers.

## Project status

Early development — not yet production-ready. Public demo endpoints, live chat transport, offline downloads, navigation guidance, authentication and a self-hosted data stack remain future milestones.
