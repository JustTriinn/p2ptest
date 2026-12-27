# TURN server (coturn)

WebRTC with STUN alone fails when peers are behind **symmetric NAT** or when a
network blocks outbound UDP (mobile carriers, corporate Wi-Fi). A TURN server
fixes that by relaying only the connections that can't go direct.

**Requirements:** a small Linux VPS with a **public IPv4** (UDP must be
allowed). It cannot run on Render's free web service — no custom UDP ports
there.

## Run it

```bash
# on the VPS
git clone https://github.com/JustTriinn/p2ptest
cd p2ptest/turn

# create .env — long random password, username without ':'
cat > .env <<EOF
EXTERNAL_IP=<public-ipv4-of-this-vps>
INTERNAL_IP=<private-ipv4, e.g. from 'hostname -I'; same as EXTERNAL_IP on most VPS providers>
TURN_USERNAME=chat
TURN_PASSWORD=<openssl rand -hex 24>
EOF

sudo ufw allow in on eth0 to any port 3478 proto udp
sudo ufw allow in on eth0 to any port 49160:49200 proto udp   # skip if VPC firewall handles it

docker compose up -d
docker logs -f coturn        # should show "Refresh of IP addresses done" without errors
```

## Point the chatroom at it

In the signaling server's environment (Render dashboard → your service →
Environment):

```
TURN_URL=turn:<public-ipv4>:3478
TURN_USERNAME=<the username from turn/.env>
TURN_PASSWORD=<the TURN_PASSWORD from turn/.env>
```

Restart the deploy. The server now injects the TURN credentials into every
client's WebRTC config automatically — users just open the normal room link.

> **Security notes:** credentials are static and shared (fine for a private
> room; anyone with the app URL can use the relay while it runs). The compose
> file blocks relaying to private/loopback ranges so the server can't be used
> to attack internal networks. For production-grade auth, switch to coturn's
> REST/ephemeral mode (`--use-auth-secret`) and have the signaling server mint
> short-lived credentials, and serve TURN over TLS on port 5349.

## Verify

```bash
# from a machine on the internet
turnutils_uclient -v -u <TURN_USERNAME> -w <TURN_PASSWORD> <public-ipv4>
```

Look for `turn allocate successful` and a relay address. Or just deploy, join a
room from a phone on **mobile data** + a laptop, and check the peer goes green.

## Cheap $0/low-cost hosting options

| Host | Cost | Payment info needed |
|---|---|---|
| Oracle Cloud Always Free (ARM VM, 4 cores/24 GB) | $0 | card at signup (not charged) |
| Google Cloud e2-micro (free tier) | ~$0 | card at signup |
| Hetzner Cloud CX22 | ~€4/mo | easiest, no surprises |
| Fly.io (same machine as app, UDP forwarded) | ~$2/mo | card |
