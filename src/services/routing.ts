import type { Coordinates, RouteSummary } from "../types";

const BASE = (import.meta.env.VITE_OSRM_URL || "https://router.project-osrm.org").replace(/\/$/, "");

export async function getDrivingRoute(from: Coordinates, to: Coordinates, signal?: AbortSignal): Promise<RouteSummary> {
  const url = `${BASE}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
  const response = await fetch(url, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`Routing service failed (HTTP ${response.status}).`);
  const data = await response.json() as {
    code: string;
    routes?: Array<{ distance: number; duration: number; geometry: GeoJSON.LineString }>;
  };
  if (data.code !== "Ok" || !data.routes?.length) {
    throw new Error("No drivable route found between these locations.");
  }
  const route = data.routes[0];
  return {
    distanceKm: route.distance / 1000,
    durationMinutes: route.duration / 60,
    geometry: route.geometry,
  };
}