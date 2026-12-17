// events/bus.mjs, watch.mjs, routes.mjs, vault/manifest.mjs: a first sync from the manifest, then every change
// (HEARTH's own writes and changes made on disk by anything else) by SSE or by polling, resumable, with "resync"
// when changes are no longer kept or a backup came in.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createHearth } from "../src/hearth.mjs";
import { createBus } from "../src/events/bus.mjs";
import { ask, tempDir } from "./helpers.mjs";

let server, port, hearth;
after(async () => {
  server.close();
  await hearth.close();
});
const root = tempDir();
const until = async (fn, ms = 5000) => {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await new Promise((r) => setTimeout(r, 50))) if (await fn()) return true;
  return false;
};

before(async () => {
  hearth = createHearth({ root, modulesDir: null });
  await hearth.homes.add("pandora");
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
const write = (p, text) => ask(port, { method: "POST", path: "/hearth/vault/write", body: { path: p, text } });

test("the manifest gives the whole vault by vault name, and the seq to follow from", async () => {
  await write("/Pandora/SOUL.md", "soul");
  await write("/Pandora/What?.md", "q");
  const m = (await ask(port, { path: "/hearth/vault/manifest" })).body;
  assert.deepEqual(m.dirs, ["/Pandora"]);
  assert.deepEqual(m.files.map((f) => f.path), ["/Pandora/SOUL.md", "/Pandora/What?.md"]);
  assert.equal(typeof m.seq, "number");
  assert.equal((await ask(port, { path: "/hearth/vault/manifest?path=/nope" })).status, 404);
});

test("changes are told, HEARTH's own and those made on disk; a poller catches up from its seq", async () => {
  const from = (await ask(port, { path: "/hearth/vault/changes" })).body.seq;
  await write("/Pandora/new.md", "hello");
  fs.writeFileSync(path.join(root, "pandora", "vault", "Pandora", "by-hand.txt"), "made on disk");
  let got = [];
  await until(async () => {
    got = (await ask(port, { path: `/hearth/vault/changes?since=${from}` })).body.events.map((e) => `${e.kind} ${e.path}`);
    return got.includes("write /Pandora/new.md") && got.includes("write /Pandora/by-hand.txt");
  });
  assert.ok(got.includes("write /Pandora/new.md"), got.join(", "));
  assert.ok(got.includes("write /Pandora/by-hand.txt"), got.join(", "));
  assert.ok(!got.some((x) => x.includes("%hearth-tmp")), "temporary files are never told");
});

test("SSE: a client follows live, and resumes from Last-Event-ID", async () => {
  const seen = [];
  const res = await new Promise((r) => http.get({ host: "127.0.0.1", port, path: "/hearth/events" }, r));
  assert.match(res.headers["content-type"], /text\/event-stream/);
  res.setEncoding("utf8");
  let text = "";
  res.on("data", (d) => {
    text += d;
    for (const m of text.matchAll(/id: (\d+)\nevent: (\w+)\ndata: (.*)\n\n/g)) {
      if (!seen.some((s) => s.id === m[1])) seen.push({ id: m[1], ...JSON.parse(m[3]) });
    }
  });
  await new Promise((r) => setTimeout(r, 100));
  await write("/Pandora/live.md", "live");
  assert.ok(await until(() => seen.some((e) => e.path === "/Pandora/live.md")), "the change arrived live");
  res.destroy();
  const last = seen.at(-1).id;
  await write("/Pandora/while-away.md", "x");
  await until(async () => (await ask(port, { path: `/hearth/vault/changes?since=${last}` })).body.events.length > 0);
  const again = await new Promise((r) => http.get({ host: "127.0.0.1", port, path: "/hearth/events", headers: { "last-event-id": last } }, r));
  let t2 = "";
  again.setEncoding("utf8");
  again.on("data", (d) => (t2 += d));
  assert.ok(await until(() => t2.includes("/Pandora/while-away.md")), "it caught up on what it missed");
  again.destroy();
});

test("the bus says resync when what a client missed is no longer kept", () => {
  const bus = createBus();
  for (let i = 0; i < 2100; i++) bus.emit("h", { type: "vault" });
  assert.equal(bus.since("h", 5).resync, true);
  assert.equal(bus.since("h", 2099).resync, false);
  assert.equal(bus.since("h", 2099).events.length, 1);
  assert.equal(bus.since("h", 2100).events.length, 0);
});

test("bringing a backup in tells clients to resync", async () => {
  const from = (await ask(port, { path: "/hearth/vault/changes" })).body.seq;
  const head = JSON.stringify({ app: "jade-vault", format: 1, kind: "config", settings: {}, storage: {} }).slice(0, -1);
  const file = `${head},\n"vault":{"dirs":[],"files":{\n"/Pandora/SOUL.md":"new soul"\n}}\n}\n`;
  const pre = await ask(port, { method: "POST", path: "/hearth/backup/import", body: Buffer.from(file) });
  await ask(port, { method: "POST", path: "/hearth/backup/apply", body: { id: pre.body.id } });
  const ev = (await ask(port, { path: `/hearth/vault/changes?since=${from}` })).body.events;
  assert.ok(ev.some((e) => e.type === "resync"));
});

test("mkdir, move and delete; delete keeps her things in the home's trash; her keys' places stay", async () => {
  const post = (p, body) => ask(port, { method: "POST", path: p, body });
  assert.equal((await post("/hearth/vault/mkdir", { path: "/A/B/C" })).status, 200);
  assert.equal((await ask(port, { path: "/hearth/vault/manifest?path=/A" })).body.dirs.includes("/A/B/C"), true);
  await write("/A/Note.md", "n");
  await write("/A/other.md", "o");
  assert.equal((await post("/hearth/vault/move", { from: "/A/Note.md", to: "/A/B/note.md" })).status, 200);
  assert.equal((await post("/hearth/vault/move", { from: "/A/other.md", to: "/A/B/note.md" })).status, 409);
  assert.equal((await post("/hearth/vault/move", { from: "/A", to: "/A/B/x" })).status, 400);
  assert.equal((await post("/hearth/vault/read", { path: "/A/B/note.md" })).body.text, "n");
  assert.equal((await post("/hearth/vault/delete", { path: "/A/B/note.md" })).body.trashed, true);
  assert.equal((await post("/hearth/vault/read", { path: "/A/B/note.md" })).status, 404);
  const trash = fs.readdirSync(path.join(root, "pandora", "trash"));
  assert.equal(trash.length, 1);
  await write("/Pandora/wallets/dmd.json", "{}");
  assert.equal((await post("/hearth/vault/delete", { path: "/Pandora/wallets/dmd.json" })).status, 403);
  assert.equal((await post("/hearth/vault/move", { from: "/Pandora/wallets/dmd.json", to: "/x.json" })).status, 403);
});
