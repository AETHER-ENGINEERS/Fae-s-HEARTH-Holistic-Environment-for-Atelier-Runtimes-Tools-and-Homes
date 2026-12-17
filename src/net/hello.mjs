// How a client reached HEARTH, and the better ways in. See docs/network.md for the three ways:
//   loopback  this computer, to a local name (localhost, 127.0.0.1, [::1])
//   tailnet   Tailscale HTTPS (`tailscale serve` hands requests over from loopback, under a *.ts.net name)
//   tls       HTTPS on the LAN with the house certificate
//   plain     plain HTTP on the LAN: requests must be signed, and keys never travel this way

const LOOPBACK_ADDR = /^(127\.|::1$|::ffff:127\.)/;
const LOOPBACK_NAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const TAILNET_ADDR = /^(::ffff:)?100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./; // 100.64.0.0/10

/** The Host header's name, without its port, lower case. */
export function hostName(req) {
  const host = String(req.headers.host || "").toLowerCase();
  if (host.startsWith("[")) return host.slice(0, host.indexOf("]") + 1);
  return host.replace(/:\d+$/, "");
}

const remote = (req) => String(req.socket?.remoteAddress || "");

/** Made on this computer, to a local name: not a request relayed in from Tailscale or the network. */
export function isLoopback(req) {
  const name = hostName(req);
  return LOOPBACK_ADDR.test(remote(req)) && (LOOPBACK_NAMES.has(name) || name.endsWith(".localhost"));
}

/** Which way this request came in: "loopback", "tailnet", "tls" or "plain". */
export function via(req) {
  if (isLoopback(req)) return "loopback";
  const name = hostName(req);
  if (name.endsWith(".ts.net") && (LOOPBACK_ADDR.test(remote(req)) || TAILNET_ADDR.test(remote(req)))) return "tailnet";
  if (req.socket?.encrypted) return "tls";
  return "plain";
}

/** True when a secret may travel on this connection (anything but plain LAN HTTP). */
export const isPrivate = (way) => way !== "plain";

/** GET /hearth/hello: open to anyone, it says only what a client needs to connect well. */
export function hello({ version, way, who, homes }) {
  const out = { ok: true, app: "hearth", version, via: way, private: isPrivate(way), who: who?.kind || null };
  if (who?.kind === "device") out.home = who.device.home;
  if (who?.kind === "owner") out.homes = homes;
  if (way === "plain") {
    out.note =
      "This is plain HTTP on the network: requests must be signed (HEARTH-HMAC) and keys never travel this way. " +
      "Tailscale HTTPS or the house certificate is the private way in.";
  }
  return out;
}
