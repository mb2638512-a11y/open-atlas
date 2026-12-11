export type Coordinates = { lat: number; lng: number };

export type PlaceResult = Coordinates & {
  id: string;
  displayName: string;
  shortName: string;
};

export type SharedLocationPayload = {
  type: "location";
  lat: number;
  lng: number;
  address: string;
  isLive: boolean;
  expiresAt: string | null;
};

export type RouteSummary = {
  distanceKm: number;
  durationMinutes: number;
  geometry: GeoJSON.LineString;
};