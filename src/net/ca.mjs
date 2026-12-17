// The house certificate: HTTPS on the home network without Tailscale (way B in docs/network.md). A house certificate
// authority (CA) is made once; each device installs its certificate (GET /hearth/ca.crt) and then trusts this host's
// HTTPS, with a secure context everywhere (crypto.subtle, service workers, Android's cleartext rules satisfied).
//   <root>/.hearth/tls/ca.key, ca.crt           the house CA (its key never leaves this folder; owner-only file)
//   <root>/.hearth/tls/server.key, server.crt   this host's certificate, for localhost, 127.0.0.1, its LAN addresses,
//                                               and any names the house adds; 825 days (Apple's limit), remade any time
// Keys are made with Node's own crypto (EC P-256). openssl only signs: from PATH, else Git for Windows' copy, else the
// Mac's /usr/bin/openssl (LibreSSL), so the extensions are given in a config file both understand.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { HearthError } from "../http/respond.mjs";

const CANDIDATES = ["C:\\Program Files\\Git\\usr\\bin\\openssl.exe", "C:\\Program Files\\Git\\mingw64\\bin\\openssl.exe",
  "C:\\Program Files\\OpenSSL-Win64\\bin\\openssl.exe", "/usr/bin/openssl", "/opt/homebrew/bin/openssl", "/usr/local/bin/openssl"];

/** The openssl to use, or null. */
export function findOpenssl() {
  if (process.env.HEARTH_OPENSSL) return process.env.HEARTH_OPENSSL;
  try {
    execFileSync("openssl", ["version"], { stdio: "ignore", windowsHide: true });
    return "openssl";
  } catch {
    return CANDIDATES.find((p) => fs.existsSync(p)) || null;
  }
}

export const tlsDir = (root) => path.join(root, ".hearth", "tls");
export const tlsFiles = (root) => {
  const d = tlsDir(root);
  return { caKey: path.join(d, "ca.key"), caCrt: path.join(d, "ca.crt"), key: path.join(d, "server.key"), crt: path.join(d, "server.crt") };
};

/** This computer's LAN and tailnet addresses (IPv4), for the certificate's names. */
export function ownAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
}

const ecKey = () => crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({ type: "pkcs8", format: "pem" });

function run(openssl, args, cwd) {
  try {
    execFileSync(openssl, args, { cwd, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
  } catch (err) {
    throw new HearthError(500, `openssl couldn't make the certificate: ${String(err.stderr || err.message).trim().split("\n")[0]}`);
  }
}

/**
 * Make (or remake) the house certificates. The CA is kept when it exists (devices that installed it keep trusting this
 * host); `newCa: true` makes a new one. Answers { names, ips, caMade, files }.
 */
export function makeHouseTls(root, { names = [], ips = ownAddresses(), newCa = false } = {}) {
  const openssl = findOpenssl();
  if (!openssl) throw new HearthError(500, "openssl isn't on this computer (Git for Windows brings one): set HEARTH_OPENSSL to its path.");
  const f = tlsFiles(root);
  const dir = tlsDir(root);
  fs.mkdirSync(dir, { recursive: true });
  const conf = path.join(dir, "openssl.cnf");
  const dns = ["localhost", ...names.filter((n) => /^[a-z0-9.-]+$/i.test(n))];
  const ipList = ["127.0.0.1", ...ips.filter((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip))];
  const alt = [...new Set(dns)].map((n) => `DNS:${n}`).concat([...new Set(ipList)].map((ip) => `IP:${ip}`)).join(",");
  fs.writeFileSync(conf, [
    "[req]", "distinguished_name = dn", "prompt = no", "[dn]", "CN = HEARTH", "[ca]",
    "basicConstraints = critical,CA:TRUE,pathlen:0", "keyUsage = critical,keyCertSign,cRLSign", "subjectKeyIdentifier = hash",
    "[server]", "basicConstraints = critical,CA:FALSE", "keyUsage = critical,digitalSignature,keyEncipherment",
    "extendedKeyUsage = serverAuth", `subjectAltName = ${alt}`, "",
  ].join("\n"));
  let caMade = false;
  if (newCa || !fs.existsSync(f.caKey) || !fs.existsSync(f.caCrt)) {
    fs.writeFileSync(f.caKey, ecKey(), { mode: 0o600 });
    run(openssl, ["req", "-x509", "-new", "-key", f.caKey, "-sha256", "-days", "3650", "-subj", "/CN=HEARTH house CA",
      "-config", conf, "-extensions", "ca", "-out", f.caCrt], dir);
    caMade = true;
  }
  fs.writeFileSync(f.key, ecKey(), { mode: 0o600 });
  const csr = path.join(dir, "server.csr");
  run(openssl, ["req", "-new", "-key", f.key, "-subj", "/CN=HEARTH", "-config", conf, "-out", csr], dir);
  const serial = "0x" + crypto.randomBytes(12).toString("hex");
  run(openssl, ["x509", "-req", "-in", csr, "-CA", f.caCrt, "-CAkey", f.caKey, "-set_serial", serial, "-sha256", "-days", "825",
    "-extfile", conf, "-extensions", "server", "-out", f.crt], dir);
  fs.rmSync(csr, { force: true });
  return { names: [...new Set(dns)], ips: [...new Set(ipList)], caMade, files: { ca: f.caCrt, cert: f.crt } };
}

/** { key, cert } for an HTTPS server (SEASIDE's Vite, or bin/hearth.mjs), or null when there are none yet. */
export function houseTls(root) {
  const f = tlsFiles(root);
  if (!fs.existsSync(f.key) || !fs.existsSync(f.crt)) return null;
  return { key: fs.readFileSync(f.key), cert: fs.readFileSync(f.crt) };
}

/** GET /hearth/ca.crt: the house CA's certificate (public), for devices to install. Open to anyone. */
export const caRoute = {
  "GET /ca.crt": {
    open: true,
    run({ root }) {
      const f = tlsFiles(root);
      if (!fs.existsSync(f.caCrt)) throw new HearthError(404, "This house has no certificate yet: run `hearth tls make` on the host.");
      return { stream: [fs.readFileSync(f.caCrt)], type: "application/x-x509-ca-cert", filename: "hearth-house-ca.crt" };
    },
  },
};
