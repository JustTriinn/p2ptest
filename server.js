const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

// ICE config handed to every client on join. STUN by default; set TURN_URL
// (plus TURN_USERNAME/TURN_PASSWORD) to add a coturn relay — see turn/.
const ICE_SERVERS = (process.env.STUN_URLS || "stun:stun.l.google.com:19302")
  .split(",")
  .map((url) => url.trim())
  .filter(Boolean)
  .map((urls) => ({ urls }));

if (process.env.TURN_URL) {
  ICE_SERVERS.push({
    urls: process.env.TURN_URL,
    username: process.env.TURN_USERNAME || undefined,
    credential: process.env.TURN_PASSWORD || undefined,
  });
  console.log(`[turn] relay configured: ${process.env.TURN_URL}`);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent(req.url.split("?")[0]);
  if (urlPath === "/") urlPath = "/index.html";

  const filePath = path.join(PUBLIC_DIR, path.normalize(urlPath));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("Not found");
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath)] || "application/octet-stream" });
    res.end(data);
  });
});

// rooms: Map<roomName, Map<peerId, ws>>
const rooms = new Map();

const wss = new WebSocketServer({ server, path: "/ws" });

function send(ws, msg) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

wss.on("connection", (ws) => {
  const id = crypto.randomBytes(8).toString("hex");
  ws.peerId = id;
  ws.room = null;
  ws.name = null;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "join") {
      const room = String(msg.room || "lobby").slice(0, 64).trim().toLowerCase() || "lobby";
      const name = String(msg.name || "anon").slice(0, 32).trim() || "anon";

      if (!rooms.has(room)) rooms.set(room, new Map());
      const peers = rooms.get(room);

      ws.room = room;
      ws.name = name;

      // Tell the newcomer about existing peers and the ICE config to use.
      send(ws, {
        type: "joined",
        id,
        iceServers: ICE_SERVERS,
        peers: [...peers.entries()].map(([pid, pws]) => ({ id: pid, name: pws.name })),
      });

      // Tell existing peers about the newcomer; newcomer initiates offers.
      for (const [, other] of peers) {
        send(other, { type: "peer-joined", id, name });
      }

      peers.set(id, ws);
      console.log(`[room:${room}] ${name} (${id}) joined — ${peers.size} peer(s)`);
      return;
    }

    if (!ws.room) return;
    const peers = rooms.get(ws.room);
    if (!peers) return;

    if (msg.type === "signal") {
      // Relay WebRTC signaling (SDP offers/answers, ICE candidates) verbatim.
      const target = peers.get(String(msg.to));
      if (target) send(target, { type: "signal", from: id, data: msg.data });
      return;
    }
  });

  ws.on("close", () => {
    if (!ws.room) return;
    const peers = rooms.get(ws.room);
    if (!peers) return;
    peers.delete(id);
    for (const [, other] of peers) {
      send(other, { type: "peer-left", id });
    }
    console.log(`[room:${ws.room}] ${ws.name} (${id}) left — ${peers.size} peer(s)`);
    if (peers.size === 0) rooms.delete(ws.room);
  });
});

server.listen(PORT, () => {
  console.log(`P2P chatroom signaling server listening on http://localhost:${PORT}`);
});
