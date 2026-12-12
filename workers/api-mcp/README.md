# Open Atlas REST API + MCP

This folder contains a standalone Cloudflare Worker that exposes the first Open Atlas developer API and a remote MCP endpoint.

## Deploy

From this folder, with Wrangler authenticated to the Cloudflare account:

```bash
npx wrangler deploy
```

The Worker name is `open-atlas`; with the Open Atlas account's workers.dev subdomain, the expected base URL is:

```
https://open-atlas.openatlas.workers.dev
```

If the account's workers.dev route is configured differently, use the URL printed by Wrangler. This deployment is separate from the account root `openatlas.workers.dev` hostname.

## REST endpoints

- `GET /api/v1/search?q=Quetta`
- `GET /api/v1/reverse?lat=30.1798&lng=66.975`
- `GET /api/v1/directions?fromLat=30.18&fromLng=66.99&toLat=30.20&toLng=67.01`
- `GET /healthz`

Example:

```bash
curl "https://YOUR_WORKER_URL/api/v1/search?q=Quetta"
```

JavaScript:

```js
const response = await fetch(
  "https://YOUR_WORKER_URL/api/v1/search?q=Quetta"
);
const { results } = await response.json();
console.log(results);
```

Directions currently support driving only and return distance, duration and GeoJSON route geometry.

## Remote MCP

MCP endpoint: `POST https://YOUR_WORKER_URL/mcp`

The server supports JSON-RPC `initialize`, `ping`, `tools/list` and `tools/call` using the Streamable HTTP JSON response mode. Available tools:

- `search_places` — `{ "query": "Quetta" }`
- `reverse_geocode` — `{ "lat": 30.1798, "lng": 66.975 }`
- `get_directions` — `{ "fromLat": 30.18, "fromLng": 66.99, "toLat": 30.20, "toLng": 67.01 }`

Example MCP initialize request:

```bash
curl -X POST "https://YOUR_WORKER_URL/mcp" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"my-project","version":"1.0.0"}}}'
```

Then send `notifications/initialized` and call `tools/list` or `tools/call`.

## Important production notes

- This initial developer preview does **not** issue API keys, authenticate callers, meter usage, or provide a global rate-limit/quota system. Do not treat it as a paid/public production API yet.
- It calls the public Nominatim and OSRM demo services by default. Those services have independent policies, capacity limits and rate restrictions; this Worker does not grant unlimited usage or bypass those policies. For real traffic, configure providers you operate or have permission to use.
- Set `ALLOWED_ORIGINS` to trusted browser origins before production use. CORS is not authentication.
- Do not send private or sensitive location data to public demo providers.
- OSM attribution is included in geocoding API responses; map clients must also show the attribution required by their tile/style provider.
- Live-location sharing is not part of this first Worker API/MCP release; it remains in the existing Node/Redis backend.

## Configure provider URLs

Edit `wrangler.toml` or set Worker variables/secrets in Cloudflare. `NOMINATIM_URL` and `OSRM_URL` should point to compatible services whose usage terms permit your workload.
