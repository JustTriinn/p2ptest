const WebSocket = require("ws");

const URL = process.env.WS_URL || "ws://localhost:3000/ws";
const HTTP = process.env.HTTP_URL || "http://localhost:3000";
const EXPECT_TURN = process.env.EXPECT_TURN === "1";
const results = [];
let failures = 0;

function check(name, cond, extra = "") {
  results.push(`${cond ? "PASS" : "FAIL"} ${name} ${extra}`);
  if (!cond) failures++;
}

async function httpChecks() {
  for (const [path, expect] of [["/", "P2P Chatroom"], ["/app.js", "RTCPeerConnection"], ["/style.css", "--bg"]]) {
    const res = await fetch(`${HTTP}${path}`);
    const text = await res.text();
    check(`GET ${path} -> 200`, res.status === 200);
    check(`GET ${path} contains "${expect}"`, text.includes(expect));
  }
  const res404 = await fetch(`${HTTP}/nope.html`);
  check("GET /nope.html -> 404", res404.status === 404);
  const resTraversal = await fetch(`${HTTP}/../server.js`);
  check("path traversal blocked", !(await resTraversal.text()).includes("WebSocketServer"));
}

function client(name) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL);
    const c = { ws, name, messages: [], waiters: [] };
    ws.on("open", () => resolve(c));
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      const w = c.waiters.find((w) => w.filter(msg));
      if (w) { c.waiters.splice(c.waiters.indexOf(w), 1); w.resolve(msg); }
      else c.messages.push(msg);
    });
  });
}

function waitFor(c, filter, timeout = 3000) {
  const existing = c.messages.findIndex((m) => filter(m));
  if (existing >= 0) return Promise.resolve(c.messages.splice(existing, 1)[0]);
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${c.name}: timeout waiting for message`)), timeout);
    c.waiters.push({ filter, resolve: (m) => { clearTimeout(t); resolve(m); } });
  });
}

const send = (c, msg) => c.ws.send(JSON.stringify(msg));

async function main() {
  await httpChecks();

  const alice = await client("alice");
  send(alice, { type: "join", name: "alice", room: "test-room" });
  const joined = await waitFor(alice, (m) => m.type === "joined");
  check("alice joined, gets id", typeof joined.id === "string" && joined.id.length > 0);
  check("alice sees empty room", Array.isArray(joined.peers) && joined.peers.length === 0);
  check("joined.iceServers includes STUN",
    Array.isArray(joined.iceServers) && joined.iceServers.some((s) => String(s.urls).startsWith("stun:")),
    JSON.stringify(joined.iceServers));
  check(EXPECT_TURN ? "joined.iceServers includes TURN" : "no TURN advertised (unset env)",
    Array.isArray(joined.iceServers) &&
      joined.iceServers.some((s) => String(s.urls).startsWith("turn:")) === EXPECT_TURN);
  if (EXPECT_TURN) {
    const turn = joined.iceServers.find((s) => String(s.urls).startsWith("turn:"));
    check("TURN carries username+credential", turn.username === "chat" && turn.credential === "s3cret");
  }

  const bob = await client("bob");
  send(bob, { type: "join", name: "bob", room: "test-room" });
  const bobJoined = await waitFor(bob, (m) => m.type === "joined");
  check("bob sees alice as existing peer", bobJoined.peers.length === 1 && bobJoined.peers[0].name === "alice", JSON.stringify(bobJoined.peers));

  const aliceSeesBob = await waitFor(alice, (m) => m.type === "peer-joined");
  check("alice notified of bob", aliceSeesBob.name === "bob" && aliceSeesBob.id === bobJoined.id);

  // Signal relay bob -> alice
  const fakeSdp = { sdp: { type: "offer", sdp: "v=0 fake" } };
  send(bob, { type: "signal", to: bobJoined.peers[0].id, data: fakeSdp });
  const relayed = await waitFor(alice, (m) => m.type === "signal");
  check("signal relayed with correct from", relayed.from === bobJoined.id);
  check("signal payload intact", JSON.stringify(relayed.data) === JSON.stringify(fakeSdp));

  // Signal to unknown peer should be silently dropped (no crash)
  send(bob, { type: "signal", to: "deadbeef", data: fakeSdp });

  // bob leaves -> alice gets peer-left
  bob.ws.close();
  const left = await waitFor(alice, (m) => m.type === "peer-left");
  check("alice notified bob left", left.id === bobJoined.id);

  // Malformed message shouldn't crash server
  alice.ws.send("not json {{{");
  send(alice, { type: "signal", to: "x" }); // missing data, not joined room issues
  await new Promise((r) => setTimeout(r, 300));
  const carol = await client("carol");
  send(carol, { type: "join", name: "carol", room: "test-room" });
  const carolJoined = await waitFor(carol, (m) => m.type === "joined");
  check("server survived malformed input", carolJoined.peers.length === 1);

  alice.ws.close(); carol.ws.close();
  console.log(results.join("\n"));
  console.log(failures === 0 ? "ALL TESTS PASSED" : `${failures} TEST(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
