// net/ca.mjs: the house CA and this host's certificate, made with openssl from wherever it is; a device that trusts the
// CA speaks HTTPS to HEARTH, which counts that connection as private ("tls"): a bare key is taken there.
// Skipped where there is no openssl.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import crypto from "node:crypto";
import { createHearth } from "../src/hearth.mjs";
import { findOpenssl, houseTls, makeHouseTls, tlsFiles } from "../src/net/ca.mjs";
import { ask, tempDir } from "./helpers.mjs";

const skip = !findOpenssl() && "no openssl on this computer";

test("the house CA signs a certificate for localhost, 127.0.0.1, the LAN addresses and the house's names", { skip }, () => {
  const root = tempDir();
  const r = makeHouseTls(root, { names: ["hearth.lan"], ips: ["192.168.0.5"] });
  assert.equal(r.caMade, true);
  const f = tlsFiles(root);
  const ca = new crypto.X509Certificate(fs.readFileSync(f.caCrt));
  const cert = new crypto.X509Certificate(fs.readFileSync(f.crt));
  assert.equal(ca.ca, true);
  assert.equal(cert.ca, false);
  assert.ok(cert.verify(ca.publicKey), "signed by the house CA");
  assert.ok(cert.checkIssued(ca));
  for (const n of ["DNS:localhost", "DNS:hearth.lan", "IP Address:127.0.0.1", "IP Address:192.168.0.5"]) assert.ok(cert.subjectAltName.includes(n), n);
  const days = (Date.parse(cert.validTo) - Date.now()) / 86400e3;
  assert.ok(days > 800 && days <= 826, `825 days, not ${days}`);
  if (process.platform !== "win32") assert.equal(fs.statSync(f.caKey).mode & 0o077, 0);
  // remade: the CA stays, so devices that installed it keep trusting this host
  const again = makeHouseTls(root, { names: ["other.lan"], ips: [] });
  assert.equal(again.caMade, false);
  assert.ok(new crypto.X509Certificate(fs.readFileSync(f.crt)).verify(ca.publicKey));
});

test("HTTPS with the house certificate: a device trusting the CA gets in privately, and can fetch the CA", { skip }, async () => {
  const root = tempDir();
  const hearth = createHearth({ root, modulesDir: null });
  await hearth.homes.add("pandora");
  const phone = await hearth.devices.add("phone", "pandora");
  const plain = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => plain.listen(0, "127.0.0.1", r));
  assert.equal((await ask(plain.address().port, { path: "/hearth/ca.crt" })).status, 404);
  makeHouseTls(root, { names: ["hearth.lan"], ips: [] });
  const ca = await ask(plain.address().port, { path: "/hearth/ca.crt" });
  assert.match(String(ca.body), /BEGIN CERTIFICATE/);
  plain.close();

  const server = https.createServer(houseTls(root), async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const get = (p, headers = {}) => new Promise((resolve, reject) => {
    const opts = { host: "127.0.0.1", servername: "hearth.lan", port: server.address().port, path: p, ca: fs.readFileSync(tlsFiles(root).caCrt), headers };
    https.get(opts, (res) => {
      let t = "";
      res.on("data", (d) => (t += d));
      res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(t) }));
    }).on("error", reject);
  });
  const hello = await get("/hearth/hello", { host: "hearth.lan" });
  assert.equal(hello.body.via, "tls");
  assert.equal(hello.body.private, true);
  const list = await get("/hearth/vault/list", { host: "hearth.lan", authorization: `Bearer ${phone.id}.${phone.secret}` });
  assert.equal(list.status, 405); // list is a POST: the key was taken (not 401), over TLS
  await assert.rejects(new Promise((resolve, reject) => {
    https.get({ host: "127.0.0.1", port: server.address().port, path: "/hearth/hello" }, resolve).on("error", reject);
  }), /self.signed|unable to verify|certificate/i, "a device without the CA is refused by its own TLS");
  server.close();
});
