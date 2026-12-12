import { useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { connectViewerSocket, fetchSharedLocation, type SharedLocation } from "./services/sharing";

const MAP_STYLE = import.meta.env.VITE_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";

export default function SharedLocationPage({ shareId }: { shareId: string }) {
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const [location, setLocation] = useState<SharedLocation | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("Connecting to live location…");

  useEffect(() => {
    let active = true;
    void fetchSharedLocation(shareId).then((value) => {
      if (active) { setLocation(value); setStatus("Live location connected"); }
    }).catch((reason: unknown) => {
      if (active) setError(reason instanceof Error ? reason.message : "This share link is unavailable.");
    });

    const socket = connectViewerSocket(shareId);
    socket.on("connect", () => { if (active) setStatus("Live connection active"); });
    socket.on("connect_error", (reason) => {
      if (active) setStatus(reason.message || "Reconnecting…");
    });
    socket.on("share:state", (value: SharedLocation & { expiresAt?: string }) => {
      if (active) { setLocation(value); setError(""); }
    });
    socket.on("location:update", (value: SharedLocation) => {
      if (active) { setLocation(value); setError(""); setStatus("Live location updated"); }
    });
    socket.on("share:ended", () => {
      if (active) { setStatus("Sharing ended"); setError("The owner stopped sharing this location."); }
      socket.disconnect();
    });
    return () => { active = false; socket.disconnect(); };
  }, [shareId]);

  useEffect(() => {
    if (!mapNode.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapNode.current,
      style: MAP_STYLE,
      center: [location?.lng ?? 67.0011, location?.lat ?? 24.8607],
      zoom: 14,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");
    const marker = new maplibregl.Marker({ color: "#147cff" }).setLngLat([
      location?.lng ?? 67.0011, location?.lat ?? 24.8607,
    ]).addTo(map);
    markerRef.current = marker;
    return () => {
      marker.remove();
      map.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!location) return;
    markerRef.current?.setLngLat([location.lng, location.lat]);
    mapRef.current?.easeTo({ center: [location.lng, location.lat], duration: 700 });
  }, [location]);

  return (
    <main className="app-shell share-viewer">
      <div ref={mapNode} className="map-canvas" />
      <header className="topbar viewer-topbar">
        <a className="brand" href="/" aria-label="Open Atlas home">
          <span className="brand-mark">◎</span><span>OPEN <b>ATLAS</b></span>
        </a>
        <div className="gps-chip"><span className={location && !error ? "status-dot live" : "status-dot"} />{status}</div>
      </header>
      <section className="bottom-panel viewer-panel">
        <div className="panel-handle" />
        <span className="eyebrow">SHARED LIVE LOCATION</span>
        <h1>{error || location?.address || "Waiting for location…"}</h1>
        {location && <div className="coordinates">{location.lat.toFixed(6)}°, {location.lng.toFixed(6)}°</div>}
        <p className="viewer-status">{status}</p>
        <div className="panel-footer"><span>Location updates appear automatically</span><span>© OpenStreetMap contributors</span></div>
      </section>
    </main>
  );
}
