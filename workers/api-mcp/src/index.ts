export interface Env {
  NOMINATIM_URL?: string;
  OSRM_URL?: string;
  ALLOWED_ORIGINS?: string;
}

type Json = Record<string, unknown>;
const VERSION = "0.1.0";
const PROTOCOL = "2025-03-26";
const corsHeaders = (origin: string, env: Env): HeadersInit => {
  const allowed = (env.ALLOWED_ORIGINS || "*").split(",").map((v) => v.trim());
  return {
    "Access-Control-Allow-Origin": allowed.includes("*") || allowed.includes(origin) ? origin || "*" : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
    "Vary": "Origin",
  };
};

function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}
function error(message: string, status = 400): Response {
  return json({ error: { message, status } }, status);
}
function validPoint(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}
function getBase(value: string | undefined, fallback: string): string {
  return (value || fallback).replace(/\/$/, "");
}

async function searchPlaces(query: string, env: Env): Promise<unknown[]> {
  if (query.trim().length < 3) throw new Error("q must contain at least 3 characters.");
  const url = new URL(getBase(env.NOMINATIM_URL, "https://nominatim.openstreetmap.org") + "/search");
  url.search = new URLSearchParams({ q: query.trim(), format: "jsonv2", limit: "7", addressdetails: "1" }).toString();
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "OpenAtlas/0.1 (https://github.com/mb2638512-a11y/open-atlas)" } });
  if (!response.ok) throw new Error(`Geocoding provider returned HTTP ${response.status}.`);
  const data = await response.json() as Array<{ place_id: number; lat: string; lon: string; display_name: string; type?: string }>;
  return data.map((p) => ({
    id: String(p.place_id), lat: Number(p.lat), lng: Number(p.lon),
    name: p.display_name, type: p.type || null,
  }));
}

async function reverseGeocode(lat: number, lng: number, env: Env): Promise<unknown> {
  if (!validPoint(lat, lng)) throw new Error("lat/lng are outside valid coordinate ranges.");
  const url = new URL(getBase(env.NOMINATIM_URL, "https://nominatim.openstreetmap.org") + "/reverse");
  url.search = new URLSearchParams({ lat: String(lat), lon: String(lng), format: "jsonv2", zoom: "18", addressdetails: "1" }).toString();
  const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "OpenAtlas/0.1 (https://github.com/mb2638512-a11y/open-atlas)" } });
  if (!response.ok) throw new Error(`Geocoding provider returned HTTP ${response.status}.`);
  const data = await response.json() as { display_name?: string; lat?: string; lon?: string; address?: unknown };
  return { lat, lng, address: data.display_name || null, details: data.address || null };
}

async function directions(fromLat: number, fromLng: number, toLat: number, toLng: number, env: Env): Promise<unknown> {
  if (!validPoint(fromLat, fromLng) || !validPoint(toLat, toLng)) throw new Error("All coordinates must be valid latitude/longitude values.");
  const base = getBase(env.OSRM_URL, "https://router.project-osrm.org");
  const url = `${base}/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Routing provider returned HTTP ${response.status}.`);
  const data = await response.json() as { code: string; routes?: Array<{ distance: number; duration: number; geometry: unknown; legs?: unknown[] }> };
  if (data.code !== "Ok" || !data.routes?.length) throw new Error("No driving route found.");
  const route = data.routes[0];
  return { distanceMeters: route.distance, distanceKm: route.distance / 1000, durationSeconds: route.duration, durationMinutes: route.duration / 60, geometry: route.geometry, legs: route.legs || [] };
}

const toolDefinitions = [
  { name: "search_places", description: "Search for places and addresses by text.", inputSchema: { type: "object", properties: { query: { type: "string", minLength: 3 } }, required: ["query"], additionalProperties: false } },
  { name: "reverse_geocode", description: "Convert latitude and longitude into a human-readable address.", inputSchema: { type: "object", properties: { lat: { type: "number", minimum: -90, maximum: 90 }, lng: { type: "number", minimum: -180, maximum: 180 } }, required: ["lat", "lng"], additionalProperties: false } },
  { name: "get_directions", description: "Get a driving route between two coordinates. Returns distance, duration and GeoJSON geometry.", inputSchema: { type: "object", properties: { fromLat: { type: "number" }, fromLng: { type: "number" }, toLat: { type: "number" }, toLng: { type: "number" } }, required: ["fromLat", "fromLng", "toLat", "toLng"], additionalProperties: false } },
];

async function runTool(name: string, args: Json, env: Env): Promise<unknown> {
  if (name === "search_places") return searchPlaces(String(args.query || ""), env);
  if (name === "reverse_geocode") return reverseGeocode(Number(args.lat), Number(args.lng), env);
  if (name === "get_directions") return directions(Number(args.fromLat), Number(args.fromLng), Number(args.toLat), Number(args.toLng), env);
  throw new Error(`Unknown tool: ${name}`);
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") return error("MCP endpoint accepts POST requests.", 405);
  let body: Json;
  try { body = await request.json() as Json; } catch { return error("Request body must be valid JSON."); }
  const method = String(body.method || "");
  const id = body.id;
  const params = (body.params && typeof body.params === "object" ? body.params : {}) as Json;
  const reply = (result: unknown) => json({ jsonrpc: "2.0", id: id ?? null, result });
  const rpcError = (code: number, message: string) => json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (method === "notifications/initialized" || method.startsWith("notifications/")) return new Response(null, { status: 202 });
  if (method === "initialize") {
    return reply({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "open-atlas", version: VERSION }, instructions: "Open Atlas provides place search, reverse geocoding and driving directions. OSM/Nominatim and OSRM public demo services have independent usage limits." });
  }
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: toolDefinitions });
  if (method === "tools/call") {
    const name = String(params.name || "");
    const args = (params.arguments && typeof params.arguments === "object" ? params.arguments : {}) as Json;
    try {
      const result = await runTool(name, args, env);
      return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false });
    } catch (e) {
      return reply({ content: [{ type: "text", text: e instanceof Error ? e.message : "Tool call failed." }], isError: true });
    }
  }
  return rpcError(-32601, `Method not found: ${method}`);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin") || "";
    const headers = corsHeaders(origin, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    try {
      if (url.pathname === "/healthz") return json({ status: "ok", service: "open-atlas-api-mcp", version: VERSION }, 200, headers);
      if (url.pathname === "/mcp") {
        const response = await handleMcp(request, env);
        const merged = new Headers(response.headers);
        new Headers(headers).forEach((v, k) => merged.set(k, v));
        merged.set("MCP-Protocol-Version", PROTOCOL);
        return new Response(response.body, { status: response.status, headers: merged });
      }
      if (url.pathname === "/api/v1/search" && request.method === "GET") {
        const results = await searchPlaces(url.searchParams.get("q") || "", env);
        return json({ results, attribution: "© OpenStreetMap contributors" }, 200, headers);
      }
      if (url.pathname === "/api/v1/reverse" && request.method === "GET") {
        const result = await reverseGeocode(Number(url.searchParams.get("lat")), Number(url.searchParams.get("lng")), env);
        return json({ result, attribution: "© OpenStreetMap contributors" }, 200, headers);
      }
      if (url.pathname === "/api/v1/directions" && request.method === "GET") {
        const result = await directions(Number(url.searchParams.get("fromLat")), Number(url.searchParams.get("fromLng")), Number(url.searchParams.get("toLat")), Number(url.searchParams.get("toLng")), env);
        return json({ result }, 200, headers);
      }
      if (url.pathname.startsWith("/api/v1/")) return error("API endpoint not found.", 404);
      return json({ name: "Open Atlas API + MCP", version: VERSION, endpoints: ["/api/v1/search?q=Quetta", "/api/v1/reverse?lat=30.1798&lng=66.975", "/api/v1/directions?fromLat=30.18&fromLng=66.99&toLat=30.20&toLng=67.01", "/mcp", "/healthz"] }, 200, headers);
    } catch (e) {
      return json({ error: { message: e instanceof Error ? e.message : "Upstream request failed." } }, 502, headers);
    }
  },
};
