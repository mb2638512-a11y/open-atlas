import { io, type Socket } from "socket.io-client";
import type { Coordinates } from "../types";

const API_BASE = (import.meta.env.VITE_SHARING_API_URL || "").replace(/\/$/, "");

export type LiveShareCreated = {
  shareId: string;
  ownerToken: string;
  shareUrl: string;
  expiresAt: string;
};

export type SharedLocation = Coordinates & {
  address: string;
  updatedAt: string;
};

export async function createLiveShare(
  location: Coordinates & { address: string },
  durationMinutes: 15 | 60 | 480,
): Promise<LiveShareCreated> {
  const response = await fetch(`${API_BASE}/api/shares`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ location, durationMinutes }),
  });
  const data = await response.json() as LiveShareCreated & { error?: string };
  if (!response.ok) throw new Error(data.error || `Could not create live link (HTTP ${response.status}).`);
  return data;
}

export async function revokeLiveShare(shareId: string, ownerToken: string): Promise<void> {
  const response = await fetch(`${API_BASE}/api/shares/${shareId}`, {
    method: "DELETE",
    headers: { "x-share-owner-token": ownerToken },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(data.error || "Could not stop live sharing.");
  }
}

export async function fetchSharedLocation(shareId: string): Promise<SharedLocation> {
  const response = await fetch(`${API_BASE}/api/shares/${shareId}`, { headers: { Accept: "application/json" } });
  const data = await response.json() as { location?: SharedLocation; error?: string };
  if (!response.ok || !data.location) throw new Error(data.error || "This share link is unavailable.");
  return data.location;
}

export function connectOwnerSocket(shareId: string, ownerToken: string): Socket {
  return io(API_BASE || undefined, { auth: { shareId, ownerToken }, transports: ["websocket", "polling"] });
}

export function connectViewerSocket(shareId: string): Socket {
  return io(API_BASE || undefined, { auth: { shareId }, transports: ["websocket", "polling"] });
}
