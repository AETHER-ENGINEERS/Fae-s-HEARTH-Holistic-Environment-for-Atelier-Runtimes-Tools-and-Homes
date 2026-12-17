// HEARTH end to end, on its own: a real server on a temporary folder. The vault routes, the walls between homes,
// and every refusal a client can meet. (SEASIDE's own test mounts this same handler in its server.)

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHearth } from "../src/hearth.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

let server, port, hearth, phone, mac;
const root = tempDir(); // made here, not in before(): an after() registered inside a hook runs when the hook ends
const LAN = "192.168.0.5:8750"; // a network name: the request is "plain", as from another device

before(async () => {
  hearth = createHearth({ root });
  await hearth.homes.add("pandora");
  await hearth.homes.add("jade");
  phone = await hearth.devices.add("phone", "pandora");
  mac = await hearth.devices.add("mac", "jade");
  server = http.createServer(async (req, res) => {
    if (!(await hearth.handle(req, res))) res.writeHead(404).end("not hearth");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(() => server.close());

const owner = (p, body) => ask(port, { method: "POST", path: p, body });
function signed(device, p, body, extra = {}) {
  const bytes = Buffer.from(JSON.stringify(body));
  const authorization = signRequest({ id: device.id, secret: device.secret, method: "POST", path: p, body: bytes });
  return ask(port, { method: "POST", path: p, body: bytes, headers: { host: LAN, authorization, ...extra } });
}

test("hello is open and says how the client came in", async () => {
  const r = await ask(port, { path: "/hearth/hello" });
  assert.equal(r.status, 200);
  assert.equal(r.body.app, "hearth");
  assert.equal(r.body.via, "loopback");
  assert.deepEqual(r.body.homes, ["jade", "pandora"]);
  const lan = await ask(port, { path: "/hearth/hello", headers: { host: LAN } });
  assert.equal(lan.body.via, "plain");
  assert.equal(lan.body.who, null);
  assert.match(lan.body.note, /signed/);
});

test("the house owner writes and reads a note, text and binary", async () => {
  const w = await owner("/hearth/vault/write", { home: "pandora", path: "/Pandora/SOUL.md", text: "# Pandora\r\nhi ✨" });
  assert.equal(w.status, 200);
  assert.equal(w.body.created, true);
  const r = await owner("/hearth/vault/read", { home: "pandora", path: "/Pandora/SOUL.md" });
  assert.equal(r.body.text, "# Pandora\r\nhi ✨");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]);
  await owner("/hearth/vault/write", { home: "pandora", path: "/Pandora/face.png", base64: png.toString("base64") });
  const b = await owner("/hearth/vault/read", { home: "pandora", path: "/Pandora/face.png" });
  assert.equal(b.body.base64, png.toString("base64"));
  const l = await owner("/hearth/vault/list", { home: "pandora", path: "/Pandora" });
  assert.deepEqual(l.body.entries.map((e) => e.name), ["SOUL.md", "face.png"]);
});

test("a signed device works in its own home, and only there", async () => {
  const w = await signed(phone, "/hearth/vault/write", { path: "/Pandora/from-phone.md", text: "hello" });
  assert.equal(w.status, 200, JSON.stringify(w.body));
  assert.equal((await signed(phone, "/hearth/vault/read", { path: "/Pandora/from-phone.md" })).body.text, "hello");
  const wall = await signed(phone, "/hearth/vault/read", { home: "jade", path: "/x.md" });
  assert.equal(wall.status, 403);
  assert.equal((await signed(mac, "/hearth/vault/read", { path: "/Pandora/from-phone.md" })).status, 404);
});

test("refusals come in plain words", async () => {
  const lan = (p, body, headers = {}) => ask(port, { method: "POST", path: p, body, headers: { host: LAN, ...headers } });
  assert.equal((await lan("/hearth/vault/read", { path: "/a" })).status, 401);
  const bare = await lan("/hearth/vault/read", { path: "/a" }, { authorization: `Bearer ${phone.id}.${phone.secret}` });
  assert.equal(bare.status, 401);
  assert.match(bare.body.error, /plain HTTP/);
  assert.equal((await owner("/hearth/vault/read", { home: "pandora", path: "/../../etc/passwd" })).status, 400);
  assert.equal((await owner("/hearth/vault/read", { path: "/a" })).status, 400); // two homes: name one
  assert.equal((await owner("/hearth/vault/read", { home: "nobody", path: "/a" })).status, 404);
  assert.equal((await owner("/hearth/vault/write", { home: "pandora", path: "/a.md" })).status, 400);
  assert.equal((await owner("/hearth/nothing", {})).status, 404);
  assert.equal((await ask(port, { path: "/hearth/vault/read" })).status, 405);
  assert.equal((await ask(port, { path: "/elsewhere" })).body, "not hearth");
});

test("Windows-hard names and case twins survive the trip", async () => {
  const names = ["/Notes/What?.md", "/Notes/CON.md", "/Notes/trailing.", "/Notes/Case.md", "/Notes/case.md"];
  for (const [i, p] of names.entries()) await owner("/hearth/vault/write", { home: "jade", path: p, text: `#${i}` });
  for (const [i, p] of names.entries()) assert.equal((await owner("/hearth/vault/read", { home: "jade", path: p })).body.text, `#${i}`);
  const l = await owner("/hearth/vault/list", { home: "jade", path: "/Notes" });
  assert.deepEqual(l.body.entries.map((e) => e.name).sort(), names.map((p) => p.slice(7)).sort());
});

test("ifMtime keeps a newer copy from being overwritten", async () => {
  const p = "/Pandora/edit.md";
  const first = await owner("/hearth/vault/write", { home: "pandora", path: p, text: "one" });
  await new Promise((r) => setTimeout(r, 20));
  await owner("/hearth/vault/write", { home: "pandora", path: p, text: "two" });
  const stale = await owner("/hearth/vault/write", { home: "pandora", path: p, text: "three", ifMtime: first.body.mtime });
  assert.equal(stale.status, 409);
});
