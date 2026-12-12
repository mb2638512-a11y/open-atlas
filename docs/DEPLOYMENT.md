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
