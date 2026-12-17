// mcp/stdio.mjs, bridge.mjs, routes.mjs, and the router's "/*" routes: a stdio MCP server shared over streamable
// HTTP, started once for the house however many clients connect; a home's own servers need her hands.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createHearth } from "../src/hearth.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "mcp", "echo-server.mjs");
let server, port, hearth, phone;
// HEARTH closes (stopping its servers) before the temporary folder they ran in is removed
after(async () => {
  server.close();
  await hearth.close();
});
const root = tempDir();
const rpc = (id, method, params) => ({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
const post = (p, body, headers) => ask(port, { method: "POST", path: p, body, headers });

before(async () => {
  hearth = createHearth({ root, modulesDir: null });
  await hearth.homes.add("pandora");
  phone = await hearth.devices.add("phone", "pandora");
  fs.writeFileSync(path.join(root, ".hearth", "mcp.json"), JSON.stringify({ mcpServers: { echo: { command: process.execPath, args: [SERVER] } } }));
  fs.mkdirSync(path.join(root, "pandora", "vault", "Pandora", "Tools"), { recursive: true });
  const mine = { mcpServers: { mine: { command: process.execPath, args: [SERVER], cwd: "/Pandora/Tools" }, web: { url: "https://example.invalid/mcp" } } };
  fs.writeFileSync(path.join(root, "pandora", "vault", "Pandora", "mcp.json"), JSON.stringify(mine));
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
test("the servers are listed: her own (with hands), then the house's", async () => {
  const r = await ask(port, { path: "/hearth/mcp" });
  assert.deepEqual(r.body.servers, [{ name: "mine", from: "home", hands: true }, { name: "echo", from: "house", hands: false }]);
});

test("a client speaks MCP to the house server: initialize, tools, a batch; one process for all", async () => {
  const init = await post("/hearth/mcp/echo", rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t" } }));
  assert.equal(init.status, 200, JSON.stringify(init.body));
  assert.equal(init.body.id, 1);
  assert.equal(init.body.result.serverInfo.name, "echo");
  assert.equal((await post("/hearth/mcp/echo", { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
  const tools = await post("/hearth/mcp/echo", rpc("a", "tools/list"));
  assert.deepEqual(tools.body.result.tools.map((t) => t.name), ["echo", "where"]);
  // a second client, and a batch with the same ids as the first: each gets its own answers back
  await post("/hearth/mcp/echo", rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "u" } }));
  const batch = await post("/hearth/mcp/echo", [rpc(1, "tools/call", { name: "echo", arguments: { text: "one" } }),
    rpc(2, "tools/call", { name: "echo", arguments: { text: "two" } }), rpc(3, "nope/nope")]);
  assert.deepEqual(batch.body.map((a) => a.id), [1, 2, 3]);
  assert.equal(batch.body[1].result.content[0].text, "two");
  assert.equal(batch.body[1].result.inits, 1, "the server was initialized once, by HEARTH");
  assert.equal(batch.body[2].error.code, -32601);
  assert.equal((await post("/hearth/mcp/echo", rpc(9, "ping"))).body.result.constructor, Object);
});

test("plain refusals: no such server, not JSON-RPC, GET has no stream", async () => {
  assert.equal((await post("/hearth/mcp/nope", rpc(1, "tools/list"))).status, 404);
  assert.equal((await post("/hearth/mcp/echo", { hello: 1 })).status, 400);
  assert.equal((await ask(port, { path: "/hearth/mcp/echo" })).status, 405);
  assert.equal((await ask(port, { method: "DELETE", path: "/hearth/mcp/echo" })).status, 204);
  assert.equal((await post("/hearth/mcp/web", rpc(1, "tools/list"))).status, 404); // her url servers stay her Atelier's
});

test("her own server runs in her vault, and a device needs her hands for it", async () => {
  const where = await post("/hearth/mcp/mine", rpc(1, "tools/call", { name: "where", arguments: {} }));
  const w = JSON.parse(where.body.result.content[0].text);
  assert.equal(fs.realpathSync(w.cwd), fs.realpathSync(path.join(root, "pandora", "vault", "Pandora", "Tools")));
  const p = "/hearth/mcp/mine";
  const bytes = Buffer.from(JSON.stringify(rpc(1, "tools/list")));
  const signed = () => ({ host: "192.168.0.5", authorization: signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: p, body: bytes }) });
  assert.equal((await ask(port, { method: "POST", path: p, body: bytes, headers: signed() })).status, 403);
  await hearth.hands.set("pandora", true);
  assert.equal((await ask(port, { method: "POST", path: p, body: bytes, headers: signed() })).status, 200);
  const house = "/hearth/mcp/echo";
  const auth = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: house, body: bytes });
  assert.equal((await ask(port, { method: "POST", path: house, body: bytes, headers: { host: "192.168.0.5", authorization: auth } })).status, 200);
});
