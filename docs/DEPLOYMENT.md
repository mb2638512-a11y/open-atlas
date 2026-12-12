# Open Atlas production deployment (single host)

This deploys the static web app, live-sharing API and Redis with Docker Compose. Caddy runs on the host and provides public HTTPS. The API and web containers bind only to loopback ports; Redis is not published to the host.

## 1. Prepare the host

- Use a Linux server with Docker Engine and the Docker Compose plugin.
- Point your domain's A/AAAA records to the server.
- Allow inbound TCP 80 and 443 for Caddy. Keep SSH restricted.
- Install Caddy on the host using its official installation instructions.

## 2. Configure secrets and public origin

```bash
git clone https://github.com/mb2638512-a11y/open-atlas.git
cd open-atlas
cp .env.server.example .env.server
```

Edit .env.server. Set APP_ORIGIN to the exact public frontend origin (scheme + host, no path), and PUBLIC_APP_URL to the public base URL. Example:

```dotenv
PORT=8080
REDIS_URL=redis://redis:6379
APP_ORIGIN=https://maps.example.com
PUBLIC_APP_URL=https://maps.example.com
```

Keep .env.server private and do not commit it. The example file contains local-development defaults only.

Optional frontend build arguments can be placed in a root .env file (not .env.server): VITE_MAP_STYLE_URL, VITE_NOMINATIM_URL, VITE_OSRM_URL and VITE_SHARING_API_URL. Leave VITE_SHARING_API_URL blank for the included same-origin Nginx proxy. Rebuild the web image after changing any VITE_ value.

## 3. Build and start

```bash
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 sharing-api web
```

Local checks:

```bash
curl -fsS http://127.0.0.1:8081/healthz
curl -fsS http://127.0.0.1:8080/healthz
```

## 4. Enable HTTPS with Caddy

Copy deploy/Caddyfile.example into the active Caddy config and replace open-atlas.example.com with your domain. The upstream stays at 127.0.0.1:8081. Validate and reload Caddy using your host's service manager. Caddy should obtain and renew the certificate automatically when DNS and ports 80/443 are correct.

The Nginx container serves the SPA and proxies /api/ and /socket.io/ to the sharing API, including WebSocket upgrades. Do not expose the API or Redis ports publicly.

## 5. Operations

- Back up the Redis volume before upgrades and test restore procedures.
- Monitor container health, disk, memory, Redis persistence and API logs.
- Use a managed Redis with authentication/TLS for multi-host or higher-availability deployments; configure REDIS_URL accordingly.
- Configure firewall rules, host updates, Docker image updates and an external uptime monitor.
- Use a tile/geocoding/routing provider whose capacity and terms fit expected traffic. The default public demo endpoints are not production infrastructure.
- Run `npm run typecheck && npm run server:test && npm run build` before release.
- Roll back by redeploying the previous tested Git commit and image; do not delete the Redis volume during routine updates.

## Limitations

This is a single-host deployment baseline, not a high-availability design. It has not been deployed or load-tested from this repository. Redis persistence, backup/restore, HTTPS, DNS, provider quotas, observability and security configuration must be verified in the target environment before public launch. For multiple API replicas, use a shared Redis deployment and validate sticky/session behavior at the reverse proxy.


## 6. Self-host geocoding and routing (no public demo endpoints)

Open Atlas can run its own Nominatim geocoder and OSRM driving router in the same Docker Compose network. This removes dependence on the public Nominatim/OSRM demo servers; it does **not** make compute, storage, bandwidth or OSM data updates cost-free.

### Clone the upstream engines and prepare a regional extract

Clone the upstream Nominatim and OSRM source repositories for local inspection/development:

```bash
./scripts/clone-map-engines.sh
```

The runtime uses the projects' published Docker images, so you do not need to compile both large codebases just to run the services. The default region is Pakistan. Override it with a Geofabrik extract URL if you want another country/region. Start with a regional extract rather than the entire planet: global Nominatim imports need substantial RAM, CPU and disk.

```bash
./scripts/download-osm-extract.sh
```

The extract is stored in `data/osm/region.osm.pbf` and excluded from Git. Ensure the host has enough free disk before downloading/importing. Initial Nominatim import and OSRM preprocessing can take a long time. Before starting, create or edit the root `.env` file and set a private database password:

```dotenv
NOMINATIM_PASSWORD=use-a-long-random-secret-here
VITE_NOMINATIM_URL=/nominatim
VITE_OSRM_URL=/routing
```

Do not commit `.env`.

### Start the self-hosted engines

```bash
docker compose --profile selfhosted-maps up -d
docker compose ps
docker compose logs -f nominatim osrm
```

Nominatim is exposed only on host loopback port 7070; OSRM only on loopback port 5000. The web Nginx container also proxies them on same-origin paths `/nominatim/` and `/routing/`. Set these Vite build values in the root `.env` and rebuild the web container:

```dotenv
VITE_NOMINATIM_URL=/nominatim
VITE_OSRM_URL=/routing
```

```bash
docker compose up -d --build web
curl 'http://127.0.0.1:7070/search?q=Quetta&format=jsonv2'
curl 'http://127.0.0.1:5000/route/v1/driving/66.975,30.1798;67.01,30.2?overview=false'
```

For public HTTPS, the existing Caddy-to-Nginx setup serves these same-origin paths. Keep the engines' direct ports bound to loopback; do not expose Nominatim's PostgreSQL port. Configure a strong `NOMINATIM_PASSWORD` before production use.

### Data coverage and updates

The default extract is Pakistan-only; search and routes outside the imported region will not work. Set `OSM_PBF_URL` to a suitable Geofabrik extract before running the download script. If you configure `NOMINATIM_REPLICATION_URL`, choose the matching update URL for that same extract and set `NOMINATIM_UPDATE_MODE=continuous`; otherwise the imported snapshot remains static until you manually refresh it. Rebuilding OSRM after a new PBF import is required.

OSM data is free to download under the ODbL, but the servers still consume your own machine/VPS resources. This setup does not promise unlimited capacity. Attribution to © OpenStreetMap contributors remains required.
