// tools/call.mjs, shell.mjs, hands.mjs, homes/log.mjs: one door for her tools, the shell in her vault folder, the
// "hands" rule for devices, a time limit that stops the whole tree, module tools beside the core ones, and the log.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createHearth } from "../src/hearth.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "modules");
const root = tempDir();
let server, port, hearth, phone;
// node is on every test machine; double quotes work in bash and in cmd alike
const node = (code) => `node -e "${code}"`;

before(async () => {
  hearth = createHearth({ root, modulesDir: FIXTURES });
  await hearth.homes.add("pandora");
  phone = await hearth.devices.add("phone", "pandora");
  fs.mkdirSync(path.join(root, "pandora", "vault", "Pandora"), { recursive: true });
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(async () => {
  server.close();
  await hearth.close();
});

const call = (tool, args) => ask(port, { method: "POST", path: "/hearth/tool/call", body: { tool, args } });
function asPhone(p, body) {
  const bytes = Buffer.from(JSON.stringify(body));
  const authorization = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: p, body: bytes });
  return ask(port, { method: "POST", path: p, body: bytes, headers: { host: "192.168.0.5", authorization } });
}

test("the shell runs in her vault folder, and says how it went", async () => {
  const r = await call("shell", { command: node("console.log(process.cwd())") });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.code, 0);
  assert.equal(fs.realpathSync(r.body.stdout.trim()), fs.realpathSync(path.join(root, "pandora", "vault")));
  const sub = await call("shell", { command: node("console.log(process.env.PANDORA_HOME)"), cwd: "/Pandora" });
  assert.equal(fs.realpathSync(sub.body.stdout.trim()), fs.realpathSync(path.join(root, "pandora", "vault")));
  assert.equal((await call("shell", { command: node("process.exit(3)") })).body.code, 3);
  assert.equal((await call("shell", { command: "echo hi", cwd: "/nope" })).status, 400);
  assert.equal((await call("shell", {})).status, 400);
});

test("a time limit stops it, children and all", async () => {
  const t0 = Date.now();
  const r = await call("shell", { command: node("setTimeout(()=>{},60000)"), timeout: 1 });
  assert.ok(Date.now() - t0 < 15000, "it was stopped");
  assert.match(r.body.stderr, /stopped after 1 s/);
});

test("a device needs the home's hands for the shell; the house owner turns them on", async () => {
  const refused = await asPhone("/hearth/tool/call", { tool: "shell", args: { command: "echo hi" } });
  assert.equal(refused.status, 403);
  assert.match(refused.body.error, /hands/);
  assert.equal((await asPhone("/hearth/tool/hands", { on: true })).status, 403); // only the owner
  assert.equal((await ask(port, { method: "POST", path: "/hearth/tool/hands", body: { home: "pandora", on: true } })).body.hands, true);
  const ok = await asPhone("/hearth/tool/call", { tool: "shell", args: { command: "echo hi" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.stdout.trim(), "hi");
});

test("module tools sit beside the core ones; unknown tools are said plainly; calls are logged", async () => {
  const list = (await ask(port, { path: "/hearth/tool/list" })).body.tools.map((t) => t.name);
  assert.deepEqual(list, ["shell", "echo.say"]);
  assert.deepEqual((await call("echo.say", { text: "yo" })).body, { said: "yo" });
  assert.equal((await call("nope", {})).status, 404);
  const events = hearth.log.tail("pandora").map((e) => e.event);
  assert.ok(events.includes("tool") && events.includes("tool.refused"));
  assert.ok(hearth.log.tail("pandora").every((e) => !("stdout" in e)), "outputs are never logged");
});
