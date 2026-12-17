// auth/sign.mjs, auth/devices.mjs, auth/local.mjs and net/hello.mjs: who is asking, and how they came in.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createDevices } from "../src/auth/devices.mjs";
import { createNonces, deviceFor, signRequest } from "../src/auth/sign.mjs";
import { loopbackOwner } from "../src/auth/local.mjs";
import { isLoopback, via } from "../src/net/hello.mjs";
import { fakeReq, tempDir } from "./helpers.mjs";

test("the way in is told apart by address and name", () => {
  assert.equal(via(fakeReq()), "loopback");
  assert.equal(via(fakeReq({ host: "127.0.0.1:8750" })), "loopback");
  assert.equal(via(fakeReq({ host: "[::1]:8750", remote: "::1" })), "loopback");
  assert.equal(via(fakeReq({ host: "pc.example.ts.net" })), "tailnet");
  assert.equal(via(fakeReq({ host: "pc.example.ts.net", remote: "100.101.1.2" })), "tailnet");
  assert.equal(via(fakeReq({ host: "pc.example.ts.net", remote: "192.168.0.9" })), "plain");
  assert.equal(via(fakeReq({ host: "192.168.0.5:8750", remote: "192.168.0.9" })), "plain");
  assert.equal(via(fakeReq({ host: "192.168.0.5:8750", remote: "192.168.0.9", encrypted: true })), "tls");
  // a local address with an outside name is a relayed request, not this computer (DNS rebinding)
  assert.equal(isLoopback(fakeReq({ host: "evil.example" })), false);
  assert.equal(loopbackOwner(fakeReq()), "owner");
  assert.equal(loopbackOwner(fakeReq({ remote: "192.168.0.9" })), null);
});

test("devices: added with a key shown once, listed without it, removed for good", async () => {
  const file = path.join(tempDir(), ".hearth", "devices.json");
  const devices = createDevices(file);
  const d = await devices.add("Pixel tablet", "pandora");
  assert.match(d.secret, /^[\w-]{43}$/);
  assert.equal(devices.list()[0].secret, undefined);
  assert.equal(createDevices(file).get(d.id).home, "pandora"); // another process sees it
  assert.ok(await devices.remove(d.id));
  assert.equal(devices.get(d.id), null);
  await assert.rejects(devices.add("bad/name", "pandora"), /device name/);
  if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o077, 0);
});

test("signed requests: right key, right body, right time, once", async () => {
  const devices = createDevices(path.join(tempDir(), "d.json"));
  const d = await devices.add("phone", "pandora");
  const nonces = createNonces();
  const body = Buffer.from('{"path":"/a.md"}');
  const now = 1_800_000_000;
  const signed = (over = {}) =>
    fakeReq({ method: "POST", url: "/hearth/vault/read", headers: { authorization: signRequest({ id: d.id, secret: d.secret, method: "POST",
      path: "/hearth/vault/read", body, ts: now, nonce: over.nonce || "n1", ...over }) } });
  const check = (req, b = body, at = now) => deviceFor({ req, body: b, devices, nonces, isPrivate: false, now: at });

  assert.equal(check(signed()).id, d.id);
  assert.throws(() => check(signed()), /already used/);
  assert.throws(() => check(signed({ nonce: "n2" }), Buffer.from("{}")), /doesn't match/);
  assert.throws(() => check(signed({ nonce: "n3", secret: "wrong" })), /doesn't match/);
  assert.throws(() => check(signed({ nonce: "n4" }), body, now + 301), /clock/);
  assert.throws(() => check(signed({ nonce: "n5", path: "/hearth/vault/write" })), /doesn't match/);
  assert.equal(check(fakeReq()), null);
});

test("a bare key is taken only on a private connection", async () => {
  const devices = createDevices(path.join(tempDir(), "d.json"));
  const d = await devices.add("mac", "pandora");
  const req = fakeReq({ headers: { authorization: `Bearer ${d.id}.${d.secret}` } });
  const check = (isPrivate) => deviceFor({ req, body: Buffer.alloc(0), devices, nonces: createNonces(), isPrivate });
  assert.equal(check(true).id, d.id);
  assert.throws(() => check(false), /plain HTTP/);
  const wrong = fakeReq({ headers: { authorization: `Bearer ${d.id}.nope` } });
  assert.throws(() => deviceFor({ req: wrong, body: Buffer.alloc(0), devices, nonces: createNonces(), isPrivate: true }), /isn't known/);
});
