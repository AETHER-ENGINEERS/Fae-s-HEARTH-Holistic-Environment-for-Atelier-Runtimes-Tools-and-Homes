// Who is asking: a device proves itself with its key. Two ways, chosen by the connection (net/hello.mjs):
//   private connection (loopback, tailnet, house TLS): "Authorization: Bearer <id>.<secret>", or a signed request;
//   plain LAN HTTP: a signed request only, so a key is never sent in the clear and a request can't be replayed:
//     Authorization: HEARTH-HMAC id=<device>,ts=<unix seconds>,nonce=<random>,sig=<base64url>
//     sig = HMAC-SHA256(secret, METHOD \n path-and-query \n ts \n nonce \n sha256-hex(body))
// A signature is good for five minutes either side of HEARTH's clock, and each nonce is taken once.

import crypto from "node:crypto";
import { HearthError } from "../http/respond.mjs";

export const WINDOW_SECONDS = 300;

const sha256hex = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const hmac = (secret, text) => crypto.createHmac("sha256", secret).update(text).digest("base64url");
const canonical = ({ method, path, ts, nonce, body, bodyHash }) =>
  [String(method).toUpperCase(), path, ts, nonce, bodyHash || sha256hex(body || Buffer.alloc(0))].join("\n");

/** The Authorization header for a request (used by clients and tests). */
export function signRequest({ id, secret, method, path, body, bodyHash, ts = Math.floor(Date.now() / 1000), nonce }) {
  nonce ||= crypto.randomBytes(12).toString("base64url");
  const sig = hmac(secret, canonical({ method, path, ts, nonce, body, bodyHash }));
  return `HEARTH-HMAC id=${id},ts=${ts},nonce=${nonce},sig=${sig}`;
}

/** Nonces seen inside the window, forgotten once they are too old to matter. */
export function createNonces() {
  const seen = new Map();
  return {
    /** True the first time a nonce is offered; false after. */
    take(nonce, now) {
      if (seen.size > 5000) for (const [n, at] of seen) if (now - at > 2 * WINDOW_SECONDS) seen.delete(n);
      if (seen.has(nonce)) return false;
      seen.set(nonce, now);
      return true;
    },
  };
}

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

function parseSigned(value) {
  const fields = {};
  for (const part of value.split(",")) {
    const at = part.indexOf("=");
    if (at > 0) fields[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return fields;
}

/** The SHA-256 of some bytes, as hex: what a streamed upload names in X-Hearth-Body-Sha256 and is signed over. */
export const bodySha256 = sha256hex;

/**
 * The device a request comes from, or null when it carries no key at all.
 * A streamed upload (a backup) is signed over `bodyHash`, the hash it names; the route checks the bytes against it.
 * Throws 401 for a key that is wrong, old, replayed, or sent in the clear.
 */
export function deviceFor({ req, body, bodyHash, devices, nonces, isPrivate, now = Math.floor(Date.now() / 1000) }) {
  const header = String(req.headers.authorization || "");
  if (!header) return null;
  const bad = (why) => new HearthError(401, why);
  if (/^Bearer /i.test(header)) {
    if (!isPrivate) throw bad("Keys aren't taken over plain HTTP on the network: sign the request (HEARTH-HMAC) instead.");
    const [id, secret] = header.slice(7).trim().split(".");
    const device = devices.get(id);
    if (!device || !same(device.secret, secret)) throw bad("That device key isn't known here. Pair the device again.");
    return device;
  }
  if (!/^HEARTH-HMAC /i.test(header)) throw bad("HEARTH takes a Bearer key or a HEARTH-HMAC signature.");
  const f = parseSigned(header.slice(12));
  const ts = Number(f.ts);
  if (!f.id || !f.nonce || !f.sig || !Number.isInteger(ts)) throw bad("The signature is missing a part (id, ts, nonce, sig).");
  if (Math.abs(now - ts) > WINDOW_SECONDS) throw bad("The signature's time is too far from HEARTH's clock. Check the device's clock.");
  const device = devices.get(f.id);
  if (!device) throw bad("That device isn't known here. Pair the device again.");
  const path = req.url || "/";
  const want = hmac(device.secret, canonical({ method: req.method, path, ts: f.ts, nonce: f.nonce, body, bodyHash }));
  if (!same(want, f.sig)) throw bad("The signature doesn't match this request.");
  if (!nonces.take(`${f.id}:${f.nonce}`, now)) throw bad("This signed request was already used once.");
  return device;
}
