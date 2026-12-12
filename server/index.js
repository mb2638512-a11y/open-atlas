import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { createServer } from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient } from "redis";
import { Server } from "socket.io";
import { createAdapter } from "@socket.io/redis-adapter";

const PORT = Number(process.env.PORT || 8080);
const REDIS_URL = process.env.REDIS_URL;
const APP_ORIGIN = process.env.APP_ORIGIN || "http://localhost:5173";
const PUBLIC_APP_URL = (process.env.PUBLIC_APP_URL || APP_ORIGIN).replace(/\/$/, "");
const MAX_TTL_SECONDS = 8 * 60 * 60;
const allowedOrigins = APP_ORIGIN.split(",").map((value) => value.trim()).filter(Boolean);

if (!REDIS_URL) {
  console.error("REDIS_URL is required. Live sharing will not start without persistent TTL storage.");
  process.exit(1);
}

const redis = createClient({ url: REDIS_URL });
redis.on("error", (error) => console.error("Redis error:", error.message));
await redis.connect();
const pubClient = redis.duplicate();
const subClient = redis.duplicate();
await Promise.all([pubClient.connect(), subClient.connect()]);

const app = express();
app.disable("x-powered-by");
// The API is deployed behind the single Nginx reverse-proxy hop in deploy/nginx.conf.
// This lets rate limiting use the originating client IP instead of one shared proxy IP.
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS"));
  },
}));
app.use(express.json({ limit: "8kb" }));
app.use("/api/", rateLimit({ windowMs: 60_000, limit: 60, standardHeaders: "draft-7", legacyHeaders: false }));

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: allowedOrigins, methods: ["GET", "POST"] },
  maxHttpBufferSize: 8 * 1024,
  pingInterval: 25_000,
  pingTimeout: 20_000,
});
io.adapter(createAdapter(pubClient, subClient));

const shareKey = (id) => `open-atlas:share:${id}`;
const expiryTimers = new Map();
function scheduleExpiry(id, expiresAt) {
  if (expiryTimers.has(id)) return;
  const delay = Math.max(0, Date.parse(expiresAt) - Date.now());
  const timer = setTimeout(() => {
    expiryTimers.delete(id);
    const room = `share:${id}`;
    io.to(room).emit("share:ended", { reason: "expired" });
    io.in(room).disconnectSockets(true);
  }, delay);
  expiryTimers.set(id, timer);
}
const tokenHash = (token) => createHash("sha256").update(token).digest();
const isValidPoint = (point) =>
  point && Number.isFinite(point.lat) && Number.isFinite(point.lng) &&
  point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180;

async function readShare(id) {
  if (!/^[a-f0-9]{24}$/.test(id)) return null;
  const raw = await redis.get(shareKey(id));
  if (!raw) return null;
  try {
    const share = JSON.parse(raw);
    if (Date.parse(share.expiresAt) <= Date.now()) {
      await redis.del(shareKey(id));
      return null;
    }
    return share;
  } catch {
    await redis.del(shareKey(id));
    return null;
  }
}

function safeTokenMatch(candidate, expectedHash) {
  if (typeof candidate !== "string" || !/^[a-f0-9]{64}$/.test(candidate)) return false;
  const actual = tokenHash(candidate);
  const expected = Buffer.from(expectedHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

app.get("/healthz", async (_req, res) => {
  try {
    await redis.ping();
    res.json({ status: "ok", service: "open-atlas-sharing" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});

app.post("/api/shares", async (req, res) => {
  const { location, durationMinutes } = req.body || {};
  if (!isValidPoint(location) || ![15, 60, 480].includes(durationMinutes)) {
    return res.status(400).json({ error: "A valid location and duration (15, 60 or 480 minutes) are required." });
  }
  const id = randomBytes(12).toString("hex");
  const ownerToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + Math.min(durationMinutes * 60, MAX_TTL_SECONDS) * 1000).toISOString();
  const share = {
    lat: location.lat,
    lng: location.lng,
    address: typeof location.address === "string" ? location.address.slice(0, 300) : "Shared location",
    expiresAt,
    ownerTokenHash: tokenHash(ownerToken).toString("hex"),
    updatedAt: new Date().toISOString(),
  };
  const ttl = Math.max(1, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000));
  await redis.set(shareKey(id), JSON.stringify(share), { EX: ttl });
  return res.status(201).json({
    shareId: id,
    ownerToken,
    shareUrl: `${PUBLIC_APP_URL}/share/${id}`,
    expiresAt,
  });
});

app.get("/api/shares/:id", async (req, res) => {
  const share = await readShare(req.params.id);
  if (!share) return res.status(404).json({ error: "This location link has expired or does not exist." });
  return res.json({
    shareId: req.params.id,
    location: { lat: share.lat, lng: share.lng, address: share.address, updatedAt: share.updatedAt },
    expiresAt: share.expiresAt,
  });
});

app.delete("/api/shares/:id", async (req, res) => {
  const share = await readShare(req.params.id);
  if (!share) return res.status(404).json({ error: "Share not found or expired." });
  if (!safeTokenMatch(req.get("x-share-owner-token"), share.ownerTokenHash)) {
    return res.status(403).json({ error: "Owner authorization required." });
  }
  await redis.del(shareKey(req.params.id));
  const timer = expiryTimers.get(req.params.id);
  if (timer) clearTimeout(timer);
  expiryTimers.delete(req.params.id);
  io.to(`share:${req.params.id}`).emit("share:ended", { reason: "revoked" });
  io.in(`share:${req.params.id}`).disconnectSockets(true);
  return res.status(204).end();
});

io.use(async (socket, next) => {
  try {
    const { shareId, ownerToken } = socket.handshake.auth || {};
    const share = await readShare(shareId);
    if (!share) return next(new Error("Share expired or not found."));
    const owner = safeTokenMatch(ownerToken, share.ownerTokenHash);
    socket.data.shareId = shareId;
    socket.data.owner = owner;
    socket.data.ownerToken = owner ? ownerToken : null;
    next();
  } catch {
    next(new Error("Unable to authorize sharing connection."));
  }
});

io.on("connection", async (socket) => {
  const room = `share:${socket.data.shareId}`;
  socket.join(room);
  const initial = await readShare(socket.data.shareId);
  if (!initial) { socket.disconnect(true); return; }
  scheduleExpiry(socket.data.shareId, initial.expiresAt);
  socket.emit("share:state", {
    lat: initial.lat, lng: initial.lng, address: initial.address,
    updatedAt: initial.updatedAt, expiresAt: initial.expiresAt,
  });
  socket.data.lastLocationUpdateAt = 0;

  socket.on("location:update", async (payload, acknowledge) => {
    if (!socket.data.owner) {
      if (typeof acknowledge === "function") acknowledge({ ok: false, error: "Only the owner can update this location." });
      return;
    }
    const now = Date.now();
    if (now - socket.data.lastLocationUpdateAt < 750) {
      if (typeof acknowledge === "function") acknowledge({ ok: false, error: "Location updates are arriving too quickly." });
      return;
    }
    socket.data.lastLocationUpdateAt = now;
    const share = await readShare(socket.data.shareId);
    if (!share) {
      socket.emit("share:ended", { reason: "expired" });
      socket.disconnect(true);
      return;
    }
    if (!isValidPoint(payload)) {
      if (typeof acknowledge === "function") acknowledge({ ok: false, error: "Invalid coordinates." });
      return;
    }
    share.lat = payload.lat;
    share.lng = payload.lng;
    if (typeof payload.address === "string") share.address = payload.address.slice(0, 300);
    share.updatedAt = new Date().toISOString();
    const ttl = Math.max(1, Math.floor((Date.parse(share.expiresAt) - Date.now()) / 1000));
    await redis.set(shareKey(socket.data.shareId), JSON.stringify(share), { EX: ttl });
    io.to(room).emit("location:update", {
      lat: share.lat, lng: share.lng, address: share.address, updatedAt: share.updatedAt,
    });
    if (typeof acknowledge === "function") acknowledge({ ok: true });
  });
});

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Open Atlas live sharing API listening on :${PORT}`);
});

async function shutdown() {
  io.close();
  httpServer.close();
  for (const timer of expiryTimers.values()) clearTimeout(timer);
  expiryTimers.clear();
  await Promise.allSettled([redis.quit(), pubClient.quit(), subClient.quit()]);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
