// src/modules/loader.mjs and its wiring in src/hearth.mjs: modules load from a folder and from modules.json, their
// routes sit under /hearth/<name>/, the walls and trust hold for them, and a bad module is left out with its reason.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createHearth } from "../src/hearth.mjs";
import { loadModules, moduleFolders } from "../src/modules/loader.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "modules");
const REPO_MODULES = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "modules");
const root = tempDir();
let server, port, hearth, phone;

before(async () => {
  hearth = createHearth({ root, modulesDir: FIXTURES });
  await hearth.homes.add("pandora");
  await hearth.homes.add("jade");
  phone = await hearth.devices.add("phone", "pandora");
  server = http.createServer(async (req, res) => {
    if (!(await hearth.handle(req, res))) res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(async () => {
  server.close();
  await hearth.close();
});

test("upstream ships no modules: the repo's modules/ folder holds only its README and index", async () => {
  assert.deepEqual(moduleFolders({ modulesDir: REPO_MODULES }), []);
  assert.deepEqual(fs.readdirSync(REPO_MODULES).sort(), ["INDEX.md", "README.md"]);
});

test("good modules load; a reserved name or a failing start() is left out, with the reason", async () => {
  const r = await ask(port, { path: "/hearth/modules" });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.modules, [{ name: "echo", routes: ["POST /echo/say", "GET /echo/about"], tools: ["echo.say"] }]);
  const why = Object.fromEntries(r.body.failed.map((f) => [f.dir, f.error]));
  assert.match(why["bad-name"], /core keeps/);
  assert.match(why["broken-start"], /no spark/);
  assert.equal(await hearth.tools.get("echo.say").run({ text: "hi" }).then((x) => x.said), "hi");
});

test("a module's routes get the asker's home, and the walls hold", async () => {
  const say = await ask(port, { method: "POST", path: "/hearth/echo/say", body: { home: "jade", text: "hello" } });
  assert.deepEqual(say.body, { said: "hello", home: "jade", module: "echo" });
  const p = "/hearth/echo/say";
  const send = (body) => {
    const bytes = Buffer.from(JSON.stringify(body));
    const authorization = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: p, body: bytes });
    return ask(port, { method: "POST", path: p, body: bytes, headers: { host: "192.168.0.5:8750", authorization } });
  };
  assert.equal((await send({ text: "from phone" })).body.home, "pandora");
  assert.equal((await send({ home: "jade", text: "x" })).status, 403);
  assert.equal((await ask(port, { path: "/hearth/echo/about" })).body.who, "owner");
});

test("module routes are never open", async () => {
  const lan = await ask(port, { path: "/hearth/echo/about", headers: { host: "192.168.0.5:8750" } });
  assert.equal(lan.status, 401);
  assert.equal((await ask(port, { path: "/hearth/modules", headers: { host: "192.168.0.5:8750" } })).status, 401);
  const dir = tempDir();
  fs.mkdirSync(path.join(dir, "open"));
  fs.writeFileSync(path.join(dir, "open", "module.mjs"), '// open\nexport default { name: "open", routes: { "GET /x": { open: true, run() {} } } };\n');
  const { failed } = await loadModules([path.join(dir, "open")]);
  assert.match(failed[0].error, /always need a trusted asker/);
});

test("modules listed in <root>/.hearth/modules.json load too, and names stay unique", async () => {
  const r2 = tempDir();
  fs.mkdirSync(path.join(r2, ".hearth"), { recursive: true });
  fs.writeFileSync(path.join(r2, ".hearth", "modules.json"), JSON.stringify({ modules: [path.join(FIXTURES, "echo")] }));
  const h = createHearth({ root: r2, modulesDir: null });
  await h.ready;
  assert.deepEqual(h.modules().modules.map((m) => m.name), ["echo"]);
  const twice = await loadModules([path.join(FIXTURES, "echo"), path.join(FIXTURES, "echo")]);
  assert.equal(twice.loaded.length, 1);
  assert.match(twice.failed[0].error, /already called/);
});
