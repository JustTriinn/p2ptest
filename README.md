# 🔗 P2P Chatroom

[![CI](https://github.com/JustTriinn/p2ptest/actions/workflows/ci.yml/badge.svg)](https://github.com/JustTriinn/p2ptest/actions/workflows/ci.yml)

A simple peer-to-peer chatroom that works over the internet. Peers discover each other through a tiny WebSocket **signaling server**, but all chat messages travel **directly between browsers** over WebRTC data channels — the server never sees your conversation.

## Deploy it in one click

No API keys, no database, no environment secrets. The repo is ready to deploy as-is:

| Platform | Deploy | Notes |
|---|---|---|
| Render | [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/JustTriinn/p2ptest) | Uses [`render.yaml`](render.yaml); free plan works (WebSocket supported, HTTPS automatic). Free instances sleep after inactivity. |
| Fly.io | [![Deploy on Fly.io](https://fly.io/public/images/deploy-button.svg)](https://fly.io/launch?repo=https://github.com/JustTriinn/p2ptest) | Uses [`fly.toml`](fly.toml); requires the `flyctl` CLI for the launch flow. |
| Railway / any Docker host | — | Auto-detects the [`Dockerfile`](Dockerfile): `docker build -t p2p-chatroom . && docker run -p 3000:3000 p2p-chatroom` |

> **Run a single instance.** Room state lives in server memory, so peers must hit the same process. Don't scale horizontally without adding a shared pub/sub (e.g. Redis) for signaling.

After deploying, share the URL — others can deep-link straight into a room with a hash: `https://your-host/#my-room`.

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

Use one of the one-click options above, or run the Docker image on any VPS behind a reverse proxy (Caddy/nginx). Browsers require a **secure context (HTTPS/WSS)** for WebRTC on remote origins — Render and Fly provide this automatically.

CI runs the smoke tests on every push (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml) and [`test/smoke.js`](test/smoke.js)).

### NAT traversal notes

- Public STUN (`stun.l.google.com`) is configured by default and handles most home/office NATs.
- Peers behind **symmetric NATs** (some corporate/mobile networks) may fail to connect directly — the UI will say so explicitly after retries ("failed — TURN required"). For those cases, run a TURN relay and configure the server with it:

```bash
# 1. Start coturn on any VPS with a public IPv4 (UDP open):
cd turn && docker compose up -d      # config: turn/.env, docs: turn/README.md

# 2. Give the signaling server the relay credentials, then redeploy:
TURN_URL=turn:<vps-ip>:3478
TURN_USERNAME=<from turn/.env>
TURN_PASSWORD=<from turn/.env>
```

Every client then receives the full ICE config automatically when joining — no per-user setup. (Render users: dashboard → Environment. The `render.yaml` declares these vars as optional.)

TURN relays traffic only when direct P2P fails, so it is a fallback, not the default path. As a last resort (e.g. app hosted statically), you can also pass a relay via URL params: `https://your-host/?turn=turn:host:3478&turnUser=USER&turnPass=PASS#room`.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Peers visible but all stuck on "connecting", then "failed" | Both sides behind symmetric NAT or UDP blocked → add a TURN server (above). |
| "WebRTC is blocked" on the join screen | Page served over plain HTTP from a non-localhost origin. Browsers require HTTPS (secure context) for WebRTC. |
| Old behavior after redeploy | Hard-refresh (Ctrl/Cmd+Shift+R) — the browser cached the old `app.js`. |
| Works on LAN, fails over internet | Expected for strict NATs without TURN; STUN-only covers most home networks, not all. |
| Messages say "(not delivered)" | No data channel is open yet — watch the peer sidebar; `p2p` (green) means delivered. |

## Project structure

```
├── server.js          # HTTP static file server + WebSocket signaling relay
├── package.json
├── Dockerfile         # container image (also used by Railway etc.)
├── render.yaml        # Render blueprint (one-click deploy)
├── fly.toml           # Fly.io app config (one-click launch)
├── turn/              # coturn compose file + setup guide (optional relay)
├── .github/workflows/ci.yml   # smoke tests on every push
├── test/smoke.js      # signaling + HTTP smoke tests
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
