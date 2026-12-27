# 🔗 P2P Chatroom

A simple peer-to-peer chatroom that works over the internet. Peers discover each other through a tiny WebSocket **signaling server**, but all chat messages travel **directly between browsers** over WebRTC data channels — the server never sees your conversation.

## How it works

```
Browser A ──┐                     ┌── Browser B
            │  1. join room (WS)  │
            ├────────► Server ◄───┤
            │  2. SDP/ICE relay   │
            │                     │
            ◄════ 3. chat ═══════►
                 (WebRTC data channel, direct P2P)
```

1. Each client connects to the signaling server and joins a named room.
2. The server introduces peers and relays WebRTC offers/answers and ICE candidates.
3. Peers establish a full mesh of `RTCPeerConnection`s and exchange chat messages over data channels — no server in the data path.

## Quick start

Requires Node.js 18+.

```bash
npm install
npm start
```

Open http://localhost:3000 in two or more browser tabs (or share the URL with friends), pick a nickname and a room name, and start chatting.

To run on a different port:

```bash
PORT=8080 npm start
```

## Using it over the internet

- Deploy the signaling server anywhere with a public address (a small VPS, Fly.io, Render, Railway, etc.).
- Put it behind HTTPS/WSS (most platforms do this automatically; otherwise use a reverse proxy like Caddy/nginx). Browsers require a secure context for WebRTC on remote origins.
- Share the URL. Others can deep-link straight into a room with a hash: `https://your-host/#my-room`.

### NAT traversal notes

- Public STUN (`stun.l.google.com`) is configured by default and handles most home/office NATs.
- Peers behind **symmetric NATs** (some corporate/mobile networks) may fail to connect directly. For those cases, add a TURN server to `ICE_SERVERS` in [`public/app.js`](public/app.js) — e.g. a free/self-hosted [coturn](https://github.com/coturn/coturn) instance:

```js
const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "turn:your-turn-server:3478", username: "user", credential: "pass" },
];
```

Note that TURN relays traffic when direct P2P fails, so it is a fallback, not the default path.

## Project structure

```
├── server.js          # HTTP static file server + WebSocket signaling relay
├── package.json
└── public/
    ├── index.html     # Join screen + chat UI
    ├── style.css
    └── app.js         # WebRTC mesh client
```

## Limitations (by design — it's simple!)

- No message history or persistence; messages are ephemeral.
- No end-to-end encryption layer on top of DTLS (WebRTC data channels are already encrypted in transit, but there are no identity keys / verification).
- Full mesh topology — fine for small rooms (up to ~6–8 peers), not for large ones.
- The signaling server knows who is in a room (peer IPs/nicknames), but not message content.

## License

MIT
