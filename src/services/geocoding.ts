import type { Coordinates, PlaceResult } from "../types";

const BASE = (import.meta.env.VITE_NOMINATIM_URL || "https://nominatim.openstreetmap.org").replace(/\/$/, "");
const cache = new Map<string, PlaceResult[] | string>();
let lastRequestAt = 0;
let queue: Promise<void> = Promise.resolve();

async function publicRateLimit(): Promise<void> {
  const run = queue.then(async () => {
    const wait = Math.max(0, 1100 - (Date.now() - lastRequestAt));
    if (wait) await new Promise((resolve) => window.setTimeout(resolve, wait));
    lastRequestAt = Date.now();
  });
  queue = run.catch(() => undefined);
  await run;
}

async function request<T>(url: string, signal?: AbortSignal): Promise<T> {
  await publicRateLimit();
  const response = await fetch(url, {
    signal,
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(response.status === 429
      ? "Address service is busy. Please wait a moment and try again."
      : `Address lookup failed (HTTP ${response.status}).`);
  }
  return response.json() as Promise<T>;
}

export async function searchPlaces(query: string, signal?: AbortSignal): Promise<PlaceResult[]> {
  const normalized = query.trim().toLowerCase();
  if (normalized.length < 3) return [];
  const cached = cache.get(`search:${normalized}`);
  if (Array.isArray(cached)) return cached;

  const params = new URLSearchParams({
    format: "jsonv2",
    q: query,
    limit: "7",
    addressdetails: "1",
  });
  const data = await request<Array<{ place_id: number; lat: string; lon: string; display_name: string }>>(
    `${BASE}/search?${params}`, signal,
  );
  const results = data.map((item) => ({
    id: String(item.place_id),
    lat: Number(item.lat),
    lng: Number(item.lon),
    displayName: item.display_name,
    shortName: item.display_name.split(",").slice(0, 2).join(","),
  })).filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lng));
  cache.set(`search:${normalized}`, results);
  return results;
}

export async function reverseGeocode(point: Coordinates, signal?: AbortSignal): Promise<string> {
  const key = `reverse:${point.lat.toFixed(5)}:${point.lng.toFixed(5)}`;
  const cached = cache.get(key);
  if (typeof cached === "string") return cached;

  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(point.lat),
    lon: String(point.lng),
    zoom: "18",
    addressdetails: "1",
  });
  const data = await request<{ display_name?: string }>(`${BASE}/reverse?${params}`, signal);
  const address = data.display_name || "Dropped pin";
  cache.set(key, address);
  return address;
}