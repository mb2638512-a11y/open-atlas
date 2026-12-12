import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { io } from "socket.io-client";

const API = "http://127.0.0.1:8080";
let server;
let ownerSocket;
let viewerSocket;

before(async () => {
  server = spawn(process.execPath, ["server/index.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: "8080",
      REDIS_URL: "redis://127.0.0.1:6379",
      APP_ORIGIN: "http://localhost:5173",
      PUBLIC_APP_URL: "http://localhost:5173",
    },
    stdio: "ignore",
  });

  let ready = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (server.exitCode !== null) throw new Error("Sharing API exited before becoming healthy.");
    try {
      const response = await fetch(`${API}/healthz`);
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(ready, true, "Sharing API did not become healthy.");
});

after(async () => {
  ownerSocket?.disconnect();
  viewerSocket?.disconnect();
  if (server && server.exitCode === null) {
    server.kill("SIGTERM");
    await new Promise((resolve) => {
      server.once("exit", resolve);
      setTimeout(resolve, 3000).unref();
    });
  }
});

function connectSocket(auth) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { auth, transports: ["websocket"], reconnection: false, timeout: 5000 });
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

test("creates, authorizes, broadcasts and revokes a live share", async () => {
  const invalid = await fetch(`${API}/api/shares`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ location: { lat: 999, lng: 10 }, durationMinutes: 15 }),
  });
  assert.equal(invalid.status, 400);

  const createdResponse = await fetch(`${API}/api/shares`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      location: { lat: 30.1798, lng: 66.975 },
      durationMinutes: 15,
    }),
  });
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.match(created.shareId, /^[a-f0-9]{24}$/);
  assert.match(created.ownerToken, /^[a-f0-9]{64}$/);

  const publicResponse = await fetch(`${API}/api/shares/${created.shareId}`);
  assert.equal(publicResponse.status, 200);
  const publicData = await publicResponse.json();
  assert.deepEqual(
    { lat: publicData.location.lat, lng: publicData.location.lng },
    { lat: 30.1798, lng: 66.975 },
  );
  assert.equal("ownerTokenHash" in publicData, false);

  const unauthorizedDelete = await fetch(`${API}/api/shares/${created.shareId}`, { method: "DELETE" });
  assert.equal(unauthorizedDelete.status, 403);

  ownerSocket = await connectSocket({ shareId: created.shareId, ownerToken: created.ownerToken });
  viewerSocket = await connectSocket({ shareId: created.shareId });
  const initialState = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Viewer did not receive initial location state.")), 5000);
    viewerSocket.once("share:state", (state) => { clearTimeout(timer); resolve(state); });
  });
  assert.equal(initialState.lat, 30.1798);

  const updatePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Viewer did not receive live GPS update.")), 5000);
    viewerSocket.once("location:update", (value) => { clearTimeout(timer); resolve(value); });
  });
  const ackPromise = new Promise((resolve) => {
    ownerSocket.emit("location:update", { lat: 30.18, lng: 66.976, address: "Test update" }, resolve);
  });
  const [update, ack] = await Promise.all([updatePromise, ackPromise]);
  assert.equal(ack.ok, true);
  assert.equal(update.lat, 30.18);
  assert.equal(update.lng, 66.976);

  const endedPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Viewer was not notified that sharing ended.")), 5000);
    viewerSocket.once("share:ended", (value) => { clearTimeout(timer); resolve(value); });
  });
  const revokeResponse = await fetch(`${API}/api/shares/${created.shareId}`, {
    method: "DELETE",
    headers: { "x-share-owner-token": created.ownerToken },
  });
  assert.equal(revokeResponse.status, 204);
  const ended = await endedPromise;
  assert.equal(ended.reason, "revoked");

  const expiredResponse = await fetch(`${API}/api/shares/${created.shareId}`);
  assert.equal(expiredResponse.status, 404);
});
