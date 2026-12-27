(() => {
  "use strict";

  const $ = (sel) => document.querySelector(sel);

  const joinScreen = $("#join-screen");
  const chatScreen = $("#chat-screen");
  const nameInput = $("#name-input");
  const roomInput = $("#room-input");
  const joinBtn = $("#join-btn");
  const joinError = $("#join-error");
  const leaveBtn = $("#leave-btn");
  const roomTitle = $("#room-title");
  const connStatus = $("#conn-status");
  const peerList = $("#peer-list");
  const peerCount = $("#peer-count");
  const messages = $("#messages");
  const sendForm = $("#send-form");
  const msgInput = $("#msg-input");

  const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];

  let ws = null;
  let myId = null;
  let myName = "";
  let room = "";
  // peers: Map<peerId, { name, pc, dc, state }>
  const peers = new Map();

  // ---------- UI helpers ----------

  function addMessage(text, who, cls = "") {
    const div = document.createElement("div");
    div.className = `msg ${cls}`.trim();
    if (cls !== "system") {
      const meta = document.createElement("div");
      meta.className = "meta";
      const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      meta.textContent = `${who} · ${time}`;
      div.appendChild(meta);
    }
    const body = document.createElement("div");
    body.textContent = text;
    div.appendChild(body);
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
  }

  function renderPeers() {
    peerList.innerHTML = "";
    let connected = 0;
    for (const [id, p] of peers) {
      const li = document.createElement("li");
      if (p.state === "connected") { li.classList.add("p2p"); connected++; }
      const dot = document.createElement("span");
      dot.className = "dot";
      const name = document.createElement("span");
      name.textContent = p.name + (id === myId ? " (you)" : "");
      const via = document.createElement("span");
      via.className = "via";
      via.textContent = p.state === "connected" ? "p2p" : p.state;
      li.append(dot, name, via);
      peerList.appendChild(li);
    }
    peerCount.textContent = String(peers.size);
    connStatus.textContent =
      peers.size === 0 ? "alone in room" :
      connected === peers.size ? `${connected} p2p connection${connected === 1 ? "" : "s"}` :
      connected > 0 ? `${connected}/${peers.size} p2p` : "connecting…";
    connStatus.className = "badge" + (connected === peers.size && peers.size > 0 ? " ok" : peers.size > 0 && connected === 0 ? " err" : "");
  }

  // ---------- WebRTC ----------

  function signal(to, data) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "signal", to, data }));
    }
  }

  function makePeer(id, name, initiator) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { name, pc, dc: null, state: "connecting" };
    peers.set(id, peer);

    pc.onicecandidate = (e) => {
      if (e.candidate) signal(id, { candidate: e.candidate });
    };

    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        peer.state = "failed";
        renderPeers();
      }
    };

    const wireChannel = (dc) => {
      peer.dc = dc;
      dc.onopen = () => {
        peer.state = "connected";
        renderPeers();
        addMessage(`${name} connected peer-to-peer`, "system", "system");
        dc.send(JSON.stringify({ type: "hello", name: myName }));
      };
      dc.onclose = () => {
        peer.state = "closed";
        renderPeers();
      };
      dc.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.type === "hello") {
          peer.name = msg.name || peer.name;
          renderPeers();
        } else if (msg.type === "chat") {
          addMessage(msg.text, peer.name);
        }
      };
    };

    if (initiator) {
      wireChannel(pc.createDataChannel("chat"));
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => signal(id, { sdp: pc.localDescription }))
        .catch(console.error);
    } else {
      pc.ondatachannel = (e) => wireChannel(e.channel);
    }

    renderPeers();
    return peer;
  }

  async function handleSignal(from, data) {
    let peer = peers.get(from);
    if (!peer) peer = makePeer(from, from, false);

    try {
      if (data.sdp) {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        if (data.sdp.type === "offer") {
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          signal(from, { sdp: peer.pc.localDescription });
        }
      } else if (data.candidate) {
        await peer.pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    } catch (err) {
      console.error("signaling error", err);
    }
  }

  // ---------- Signaling socket ----------

  function connect(name, roomName) {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => ws.send(JSON.stringify({ type: "join", name, room: roomName }));

    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }

      if (msg.type === "joined") {
        myId = msg.id;
        for (const p of msg.peers) makePeer(p.id, p.name, true);
        renderPeers();
      } else if (msg.type === "peer-joined") {
        addMessage(`${msg.name} joined the room`, "system", "system");
        // Existing peers wait; the newcomer initiates the offer.
      } else if (msg.type === "peer-left") {
        const p = peers.get(msg.id);
        if (p) {
          addMessage(`${p.name} left the room`, "system", "system");
          p.pc.close();
          peers.delete(msg.id);
          renderPeers();
        }
      } else if (msg.type === "signal") {
        handleSignal(msg.from, msg.data);
      }
    };

    ws.onclose = () => {
      connStatus.textContent = "server disconnected";
      connStatus.className = "badge err";
      addMessage("Lost connection to signaling server", "system", "system");
    };
  }

  // ---------- Events ----------

  function join() {
    const name = nameInput.value.trim();
    const roomName = (roomInput.value.trim() || "lobby").toLowerCase();
    if (!name) { joinError.textContent = "Please enter a nickname."; return; }
    joinError.textContent = "";

    myName = name;
    room = roomName;
    roomTitle.textContent = `#${room}`;
    joinScreen.classList.add("hidden");
    chatScreen.classList.remove("hidden");
    addMessage(`You joined #${room} as "${name}". Chat traffic is peer-to-peer via WebRTC.`, "system", "system");
    connect(name, room);
    msgInput.focus();
  }

  joinBtn.addEventListener("click", join);
  [nameInput, roomInput].forEach((el) => el.addEventListener("keydown", (e) => { if (e.key === "Enter") join(); }));

  leaveBtn.addEventListener("click", () => location.reload());

  sendForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = msgInput.value.trim();
    if (!text) return;
    let sent = 0;
    const payload = JSON.stringify({ type: "chat", text });
    for (const [, p] of peers) {
      if (p.dc && p.dc.readyState === "open") { p.dc.send(payload); sent++; }
    }
    addMessage(text + (sent === 0 && peers.size > 0 ? " (not delivered — no p2p connections yet)" : ""), myName + " (you)", "mine");
    msgInput.value = "";
    msgInput.focus();
  });

  // Prefill room from URL hash, e.g. /#my-room
  if (location.hash.length > 1) roomInput.value = location.hash.slice(1, 65);
})();
