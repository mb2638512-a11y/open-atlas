import { useCallback, useEffect, useRef, useState } from "react";
import maplibregl, { type Map as MapLibreMap, type Marker } from "maplibre-gl";
import { reverseGeocode, searchPlaces } from "./services/geocoding";
import { getDrivingRoute } from "./services/routing";
import { connectOwnerSocket, createLiveShare, revokeLiveShare, type LiveShareCreated } from "./services/sharing";
import SharedLocationPage from "./SharedLocationPage";
import type { Coordinates, PlaceResult, RouteSummary, SharedLocationPayload } from "./types";

const MAP_STYLE = import.meta.env.VITE_MAP_STYLE_URL || "https://tiles.openfreemap.org/styles/liberty";
function formatDistance(km: number) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}
function formatDuration(minutes: number) {
  const value = Math.max(1, Math.round(minutes));
  return value >= 60 ? `${Math.floor(value / 60)} hr ${value % 60} min` : `${value} min`;
}

export default function App() {
  const mapNode = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const gpsRef = useRef<Coordinates | null>(null);
  const searchTimer = useRef<number | undefined>(undefined);
  const searchAbort = useRef<AbortController | null>(null);
  const reverseAbort = useRef<AbortController | null>(null);
  const routeAbort = useRef<AbortController | null>(null);
  const ownerSocketRef = useRef<import("socket.io-client").Socket | null>(null);
  const shareId = window.location.pathname.match(/^\\/share\\/([a-f0-9]{24})$/)?.[1] ?? null;
  const [selected, setSelected] = useState<Coordinates>({ lat: 24.8607, lng: 67.0011 });
  const [gps, setGps] = useState<Coordinates | null>(null);
  const [address, setAddress] = useState("Move the pin to choose a place");
  const [gpsStatus, setGpsStatus] = useState("Location not enabled");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [route, setRoute] = useState<RouteSummary | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [shareMenu, setShareMenu] = useState(false);
  const [liveDuration, setLiveDuration] = useState<15 | 60 | 480>(15);
  const [liveSession, setLiveSession] = useState<LiveShareCreated | null>(null);
  const [shareLink, setShareLink] = useState("");

  const lookupAddress = useCallback(async (point: Coordinates) => {
    reverseAbort.current?.abort();
    const controller = new AbortController();
    reverseAbort.current = controller;
    setAddress("Finding address…");
    try {
      const result = await reverseGeocode(point, controller.signal);
      setAddress(result);
    } catch (error) {
      if (controller.signal.aborted) return;
      setAddress("Address unavailable — coordinates are still shareable");
    }
  }, []);

  const movePin = useCallback((point: Coordinates, fly = false) => {
    setSelected(point);
    routeAbort.current?.abort();
    setRouteLoading(false);
    setRoute(null);
    setMessage("");
    const map = mapRef.current;
    if (map) {
      if (map.getLayer("open-atlas-route-line")) map.removeLayer("open-atlas-route-line");
      if (map.getLayer("open-atlas-route-casing")) map.removeLayer("open-atlas-route-casing");
      if (map.getSource("open-atlas-route")) map.removeSource("open-atlas-route");
    }
    markerRef.current?.setLngLat([point.lng, point.lat]);
    if (fly) mapRef.current?.flyTo({ center: [point.lng, point.lat], zoom: 16, essential: true });
    void lookupAddress(point);
  }, [lookupAddress]);

  useEffect(() => {
    if (shareId || !mapNode.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapNode.current,
      style: MAP_STYLE,
      center: [selected.lng, selected.lat],
      zoom: 12,
      pitch: 42,
      maxPitch: 70,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-left");

    const pin = document.createElement("div");
    pin.className = "destination-pin";
    pin.setAttribute("aria-label", "Selected destination");
    const marker = new maplibregl.Marker({ element: pin, draggable: true, anchor: "bottom" })
      .setLngLat([selected.lng, selected.lat]).addTo(map);
    markerRef.current = marker;
    marker.on("dragend", () => {
      const p = marker.getLngLat();
      movePin({ lat: p.lat, lng: p.lng });
    });
    map.on("click", (event) => movePin({ lat: event.lngLat.lat, lng: event.lngLat.lng }));

    map.on("load", () => {
      const style = map.getStyle();
      for (const layer of style.layers || []) {
        if (layer.type === "symbol" && "text-field" in layer.layout! && String(layer.id).includes("place")) {
          // Keep labels above the 3D building layer.
        }
      }
      const buildingSource = Object.entries(style.sources || {}).find(([, source]) =>
        source.type === "vector" && "url" in source && String(source.url).includes("openfreemap"));
      if (buildingSource && !map.getLayer("open-atlas-3d-buildings")) {
        try {
          map.addLayer({
            id: "open-atlas-3d-buildings",
            source: buildingSource[0],
            "source-layer": "building",
            type: "fill-extrusion",
            minzoom: 14,
            paint: {
              "fill-extrusion-color": ["interpolate", ["linear"], ["get", "render_height"], 0, "#d6e0eb", 80, "#8fa9c2"],
              "fill-extrusion-height": ["coalesce", ["get", "render_height"], 0],
              "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
              "fill-extrusion-opacity": 0.82,
            },
          });
        } catch {
          // Some styles expose a different building source-layer; the base map remains usable.
        }
      }
    });

    void lookupAddress(selected);
    return () => {
      marker.remove();
      map.remove();
      markerRef.current = null;
      mapRef.current = null;
    };
    // Map instance is intentionally created once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([]);
      setSearching(false);
      return;
    }
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(async () => {
      if (query.trim().length < 3) return;
      searchAbort.current?.abort();
      const controller = new AbortController();
      searchAbort.current = controller;
      setSearching(true);
      try {
        setSuggestions(await searchPlaces(query, controller.signal));
      } catch (error) {
        if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : "Search failed.");
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 500);
    return () => window.clearTimeout(searchTimer.current);
  }, [query]);

  useEffect(() => {
    if (shareId) return;
    if (!("geolocation" in navigator)) {
      setGpsStatus("GPS is not supported by this browser");
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const point = { lat: position.coords.latitude, lng: position.coords.longitude };
        gpsRef.current = point;
        setGps(point);
        setGpsStatus("GPS connected");
        const map = mapRef.current;
        if (map && !map.getSource("open-atlas-user")) {
          map.addSource("open-atlas-user", {
            type: "geojson",
            data: { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [point.lng, point.lat] } },
          });
          map.addLayer({
            id: "open-atlas-user-halo",
            type: "circle",
            source: "open-atlas-user",
            paint: { "circle-radius": 17, "circle-color": "#2788ff", "circle-opacity": 0.18 },
          });
          map.addLayer({
            id: "open-atlas-user-dot",
            type: "circle",
            source: "open-atlas-user",
            paint: { "circle-radius": 7, "circle-color": "#1684ff", "circle-stroke-color": "#ffffff", "circle-stroke-width": 3 },
          });
        } else if (map?.getSource("open-atlas-user")) {
          (map.getSource("open-atlas-user") as maplibregl.GeoJSONSource).setData({
            type: "Feature",
            properties: {},
            geometry: { type: "Point", coordinates: [point.lng, point.lat] },
          });
        }
      },
      (error) => setGpsStatus(error.code === 1 ? "Location permission denied" : "Waiting for GPS signal"),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (!liveSession) return;
    const socket = connectOwnerSocket(liveSession.shareId, liveSession.ownerToken);
    ownerSocketRef.current = socket;
    socket.on("connect", () => {
      const point = gpsRef.current;
      if (point) socket.emit("location:update", { ...point, address });
    });
    socket.on("connect_error", (error) => setMessage(`Live sharing connection: ${error.message}`));
    socket.on("share:ended", () => {
      setLiveSession(null);
      setMessage("Live sharing has ended.");
    });
    return () => {
      socket.disconnect();
      if (ownerSocketRef.current === socket) ownerSocketRef.current = null;
    };
  }, [liveSession]);

  useEffect(() => {
    const socket = ownerSocketRef.current;
    if (!liveSession || !gps || !socket?.connected) return;
    socket.emit("location:update", { ...gps, address }, (result: { ok: boolean; error?: string }) => {
      if (!result.ok && result.error) setMessage(result.error);
    });
  }, [gps, liveSession, address]);

  const recenter = () => {
    if (!gpsRef.current) {
      setMessage("Allow location access and wait for a GPS fix first.");
      return;
    }
    mapRef.current?.flyTo({ center: [gpsRef.current.lng, gpsRef.current.lat], zoom: 16, pitch: 48, essential: true });
  };

  const selectSuggestion = (place: PlaceResult) => {
    setQuery(place.shortName);
    setSuggestions([]);
    movePin({ lat: place.lat, lng: place.lng }, true);
  };

  const directions = async () => {
    if (!gpsRef.current) {
      setMessage("Your GPS location is needed to calculate a route.");
      return;
    }
    routeAbort.current?.abort();
    const controller = new AbortController();
    routeAbort.current = controller;
    setRouteLoading(true);
    setMessage("");
    try {
      const result = await getDrivingRoute(gpsRef.current, selected, controller.signal);
      setRoute(result);
      const map = mapRef.current;
      if (map) {
        const source = map.getSource("open-atlas-route") as maplibregl.GeoJSONSource | undefined;
        if (source) source.setData({ type: "Feature", properties: {}, geometry: result.geometry });
        else {
          map.addSource("open-atlas-route", { type: "geojson", data: { type: "Feature", properties: {}, geometry: result.geometry } });
          map.addLayer({ id: "open-atlas-route-casing", type: "line", source: "open-atlas-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#ffffff", "line-width": 9, "line-opacity": 0.9 } });
          map.addLayer({ id: "open-atlas-route-line", type: "line", source: "open-atlas-route", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#147cff", "line-width": 5 } });
        }
        const bounds = new maplibregl.LngLatBounds([gpsRef.current.lng, gpsRef.current.lat], [selected.lng, selected.lat]);
        for (const coord of result.geometry.coordinates) bounds.extend(coord as [number, number]);
        map.fitBounds(bounds, { padding: { top: 100, right: 70, bottom: 300, left: 70 }, duration: 900 });
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        setMessage(error instanceof Error ? error.message : "Could not calculate route.");
      }
    } finally {
      if (!controller.signal.aborted) setRouteLoading(false);
    }
  };

  const startLiveSharing = async () => {
    const point = gpsRef.current;
    if (!point) {
      setMessage("Live sharing needs a current GPS fix. Allow location access and try again.");
      return;
    }
    try {
      const created = await createLiveShare({ ...point, address }, liveDuration);
      setLiveSession(created);
      setShareLink(created.shareUrl);
      setShareMenu(false);
      setMessage("Live link created. Your current GPS location will update while sharing is active.");
      if (navigator.share) {
        try { await navigator.share({ title: "Live location — Open Atlas", text: "Follow my live location:", url: created.shareUrl }); }
        catch (error) { if (!(error instanceof Error) || error.name !== "AbortError") setMessage("Live link created. You can copy the link below."); }
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(created.shareUrl);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not start live sharing. Check the sharing API connection.");
    }
  };

  const stopLiveSharing = async () => {
    if (!liveSession) return;
    try {
      await revokeLiveShare(liveSession.shareId, liveSession.ownerToken);
      setLiveSession(null);
      setShareLink("");
      setMessage("Live location sharing stopped.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not stop live sharing.");
    }
  };

  const shareLocation = async (isLive: boolean) => {
    const expiresAt = isLive ? new Date(Date.now() + liveDuration * 60_000).toISOString() : null;
    const payload: SharedLocationPayload = {
      type: "location",
      lat: selected.lat,
      lng: selected.lng,
      address,
      isLive,
      expiresAt,
    };
    const text = JSON.stringify(payload);
    try {
      if (navigator.share) await navigator.share({ title: "My location — Open Atlas", text });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setMessage("Location payload copied. Connect your chat backend to send it to a conversation.");
      } else setMessage(text);
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") setMessage("Unable to share this location.");
    }
    setShareMenu(false);
  };

  if (shareId) return <SharedLocationPage shareId={shareId} />;

  return (
    <main className="app-shell">
      <div ref={mapNode} className="map-canvas" />
      <header className="topbar">
        <a className="brand" href="#" aria-label="Open Atlas home">
          <span className="brand-mark">◎</span><span>OPEN <b>ATLAS</b></span>
        </a>
        <div className="search-wrap">
          <span className="search-icon">⌕</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Escape") { setQuery(""); setSuggestions([]); } }}
            placeholder="Search places, streets, addresses…"
            aria-label="Search places"
          />
          {searching && <span className="spinner small" />}
          {suggestions.length > 0 && (
            <div className="suggestions">
              {suggestions.map((place) => (
                <button key={place.id} className="suggestion" onClick={() => selectSuggestion(place)}>
                  <span className="suggestion-pin">⌖</span>
                  <span><b>{place.shortName}</b><small>{place.displayName}</small></span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="gps-chip"><span className={gps ? "status-dot live" : "status-dot"} />{gpsStatus}</div>
      </header>

      <button className="recenter-button" onClick={recenter} title="Recenter to my GPS">
        <span>◎</span><span className="recenter-label">My location</span>
      </button>

      <section className="bottom-panel">
        <div className="panel-handle" />
        <div className="panel-heading">
          <div><span className="eyebrow">SELECTED DESTINATION</span><h1>{address}</h1></div>
          <button className="icon-button" onClick={() => mapRef.current?.flyTo({ center: [selected.lng, selected.lat], zoom: 16 })} title="Focus pin">⌖</button>
        </div>
        <div className="coordinates">{selected.lat.toFixed(6)}°, {selected.lng.toFixed(6)}°</div>
        {route && <div className="route-summary"><span>↗ {formatDistance(route.distanceKm)}</span><span>◷ {formatDuration(route.durationMinutes)}</span><small>Driving estimate</small></div>}
        {message && <p className="notice" role="status">{message}</p>}
        {liveSession && <div className="active-share-link"><div><b>Live sharing active</b><small>Expires {new Date(liveSession.expiresAt).toLocaleTimeString()}</small></div><button onClick={() => { void navigator.clipboard?.writeText(shareLink); setMessage("Live link copied."); }}>Copy link</button><button onClick={() => void stopLiveSharing()}>Stop</button></div>}
        <div className="action-row">
          <button className="primary-action" onClick={() => setShareMenu((open) => !open)}>↗ Share location</button>
          <button className="secondary-action" onClick={directions} disabled={routeLoading}>
            {routeLoading ? <><span className="spinner" /> Finding route…</> : "➤ Get directions"}
          </button>
        </div>
        {shareMenu && (
          <div className="share-options">
            <button onClick={() => void shareLocation(false)}>Share one-time location</button>
            <div className="live-share">
              <div><b>Live location</b><small>Share your GPS position until the timer ends</small></div>
              <select value={liveDuration} onChange={(event) => setLiveDuration(Number(event.target.value) as 15 | 60 | 480)} disabled={!!liveSession}>
                <option value={15}>15 minutes</option><option value={60}>1 hour</option><option value={480}>8 hours</option>
              </select>
              {liveSession
                ? <button className="live-button" onClick={() => void stopLiveSharing()}>Stop sharing</button>
                : <button className="live-button" onClick={() => void startLiveSharing()}>Start sharing</button>}
            </div>
            {liveSession && <div className="active-share-link"><small>Live link active until {new Date(liveSession.expiresAt).toLocaleTimeString()}</small><button onClick={() => { void navigator.clipboard?.writeText(shareLink); setMessage("Live link copied."); }}>Copy link</button></div>}
          </div>
        )}
        <div className="panel-footer"><span>⌖ Tap map or drag pin to choose a place</span><span>© OpenStreetMap contributors</span></div>
      </section>
    </main>
  );
}