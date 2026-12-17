// The backup routes end to end (backup/routes.mjs, import.mjs, apply.mjs, export.mjs, homes/store.mjs, traj/store.mjs):
// parity is a round trip, trajectories and webxdc records travel inside "db", keys stay apart, her own keys' places are
// never touched, an import can be undone, and only the house owner may bring a backup in.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { createHearth } from "../src/hearth.mjs";
import { writeBackup } from "../src/backup/lines-write.mjs";
import { readBackup } from "../src/backup/lines-read.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

const root = tempDir();
let server, port, hearth, phone;
const big = crypto.randomBytes(1_600_000);
const run = (id, rating = null) => ({ id, v: 1, started: Date.parse("2026-12-01"), messages: [{ role: "user", content: "hi " + id }], steps: [{}],
  outcome: "ok", rating });
const FILES = [["/Jade/SOUL.md", "# Jade-era soul"], ["/Pandora/big.bin", big], ["/Pandora/What?.md", "q"], ["/Pandora/CON.md", "con"],
  ["/Pandora/Case.md", "upper"], ["/Pandora/case.md", "lower"]];
const RECORDS = [["flowRuns", [{ path: "/Jade/Flows/m.flow.json" }]], ["schedules", [{ id: 1 }, { id: 2 }]], ["session:a", { title: "a" }],
  ["@xdc/app/loci", { id: "loci", zip: { base64: "UEsDBA==" } }], ["@traj/r1", run("r1", 1)], ["@traj/r2", run("r2")]];

async function backupBytes({ kind = "full", files = FILES, records = RECORDS, settings = { model: "m", ollamaKey: "sk-test" } } = {}) {
  let out = "";
  const head = { app: "jade-vault", format: 1, kind, exportedAt: "2026-12-17T00:00:00Z", includesKeys: true, settings, storage: { a: 1 } };
  const toB = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(v));
  for await (const p of writeBackup({ head, dirs: ["/Pandora/Empty"], files: (async function* () {
    for (const [p, v] of files) yield [p, toB(v)];
  })(), records: kind === "full" ? (async function* () { yield* records; })() : null })) out += p;
  return Buffer.from(out);
}
const owner = (p, body) => ask(port, { method: "POST", path: p, body });
const upload = (bytes, q = "home=pandora") => ask(port, { method: "POST", path: "/hearth/backup/import?" + q, body: bytes });
async function exported(body = {}) {
  const opts = { host: "127.0.0.1", port, method: "POST", path: "/hearth/backup/export" };
  const res = await new Promise((r) => http.request(opts, r).end(JSON.stringify({ home: "pandora", ...body })));
  const got = { head: null, files: {}, records: {} };
  await readBackup(Readable.from(res), {
    head: (h) => void (got.head = h), dirs: (d) => void (got.dirs = d),
    file: (p, v) => void (got.files[p] = Buffer.isBuffer(v) ? v : Buffer.from(v)), record: (k, v) => void (got.records[k] = v),
  });
  return got;
}

before(async () => {
  hearth = createHearth({ root, modulesDir: null });
  await hearth.homes.add("pandora");
  await hearth.homes.add("jade");
  phone = await hearth.devices.add("phone", "pandora");
  // her own key, already at home: an import must never move or overwrite it
  fs.mkdirSync(path.join(root, "pandora", "vault", "Pandora", "wallets"), { recursive: true });
  fs.writeFileSync(path.join(root, "pandora", "vault", "Pandora", "wallets", "dmd.key"), "hers");
  fs.writeFileSync(path.join(root, "pandora", "vault", "old.md"), "from before");
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(() => server.close());

test("a full backup comes in: preview, then apply; and goes out again the same (parity)", async () => {
  const pre = await upload(await backupBytes());
  assert.equal(pre.status, 200, JSON.stringify(pre.body));
  assert.equal(pre.body.kind, "full");
  assert.deepEqual([pre.body.files, pre.body.chats, pre.body.schedules, pre.body.xdc, pre.body.traj], [6, 1, 2, 1, 2]);
  assert.deepEqual(pre.body.keysToHome, ["ollamaKey"]);
  assert.equal(pre.body.fromJadeVault, true);
  assert.equal(fs.readFileSync(path.join(root, "pandora", "vault", "old.md"), "utf8"), "from before"); // nothing yet
  const done = await owner("/hearth/backup/apply", { home: "pandora", id: pre.body.id });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.trajAdded, 2);
  assert.equal(fs.readFileSync(path.join(root, "pandora", "vault", "Pandora", "wallets", "dmd.key"), "utf8"), "hers");
  assert.ok(!fs.existsSync(path.join(root, "pandora", "vault", "old.md")));
  assert.match(fs.readFileSync(path.join(root, "pandora", "keys", "atelier-keys.json"), "utf8"), /sk-test/);

  const out = await exported();
  assert.equal(out.head.includesKeys, false);
  assert.equal(out.head.settings.ollamaKey, undefined);
  assert.deepEqual(out.head.sections, { traj: true, xdc: true });
  assert.equal(out.files["/Pandora/SOUL.md"].toString(), "# Jade-era soul"); // moved from /Jade on the way in
  assert.ok(out.files["/Pandora/big.bin"].equals(big));
  for (const p of ["/Pandora/What?.md", "/Pandora/CON.md", "/Pandora/Case.md", "/Pandora/case.md"]) assert.ok(out.files[p], p);
  assert.ok(out.files["/Pandora/Logs/migration.log"]);
  assert.equal(out.files["/Pandora/wallets/dmd.key"], undefined); // her key is never read out
  assert.ok(out.dirs.includes("/Pandora/Empty"));
  assert.deepEqual(out.records.flowRuns, [{ path: "/Pandora/Rituals/m.ritual.json" }]);
  assert.deepEqual(out.records["session:a"], { title: "a" });
  assert.deepEqual(out.records["@xdc/app/loci"], { id: "loci", zip: { base64: "UEsDBA==" } });
  assert.equal(out.records["@traj/r1"].rating, 1);
  const lean = await exported({ traj: false, xdc: false });
  assert.deepEqual(lean.head.sections, { traj: false, xdc: false });
  assert.ok(!Object.keys(lean.records).some((k) => k.startsWith("@")));
});

test("importing the same trajectories again adds none; a config backup merges and can be undone", async () => {
  const again = await upload(await backupBytes({ kind: "config", files: [["/Pandora/SOUL.md", "# new soul"], ["/Pandora/skills/x.md", "x"]] }));
  assert.equal(again.body.kind, "config");
  const done = await owner("/hearth/backup/apply", { home: "pandora", id: again.body.id });
  assert.deepEqual([done.body.replaced, done.body.added], [["/Pandora/SOUL.md"], ["/Pandora/skills/x.md"]]);
  assert.equal((await owner("/hearth/vault/read", { home: "pandora", path: "/Pandora/SOUL.md" })).body.text, "# new soul");
  assert.equal((await owner("/hearth/backup/undo", { home: "pandora", id: again.body.id })).status, 200);
  assert.equal((await owner("/hearth/vault/read", { home: "pandora", path: "/Pandora/SOUL.md" })).body.text, "# Jade-era soul");
  assert.equal((await owner("/hearth/vault/read", { home: "pandora", path: "/Pandora/skills/x.md" })).status, 404);
  const twice = await upload(await backupBytes());
  const r = await owner("/hearth/backup/apply", { home: "pandora", id: twice.body.id });
  assert.equal(r.body.trajAdded, 0);
});

test("a full import can be undone, and the later one must go first", async () => {
  const list = (await ask(port, { path: "/hearth/backup/imports?home=pandora" })).body.imports;
  const [latest, , first] = list;
  assert.equal((await owner("/hearth/backup/undo", { home: "pandora", id: first.id })).status, 409);
  assert.equal((await owner("/hearth/backup/undo", { home: "pandora", id: latest.id })).status, 200);
  assert.equal((await owner("/hearth/backup/undo", { home: "pandora", id: first.id })).status, 200);
  assert.equal(fs.readFileSync(path.join(root, "pandora", "vault", "old.md"), "utf8"), "from before");
  assert.equal(fs.readFileSync(path.join(root, "pandora", "vault", "Pandora", "wallets", "dmd.key"), "utf8"), "hers");
});

test("only the house owner brings a backup in; a device may take its own home's backup out", async () => {
  const p = "/hearth/backup/import?home=pandora";
  const bytes = await backupBytes();
  const bodyHash = crypto.createHash("sha256").update(bytes).digest("hex");
  const authorization = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: p, bodyHash });
  const r = await ask(port, { method: "POST", path: p, body: bytes, headers: { host: "192.168.0.5", authorization, "x-hearth-body-sha256": bodyHash } });
  assert.equal(r.status, 403);
  const e = "/hearth/backup/export";
  const sig = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: e, body: Buffer.from("{}") });
  const out = await ask(port, { method: "POST", path: e, body: Buffer.from("{}"), headers: { host: "192.168.0.5", authorization: sig } });
  assert.equal(out.status, 200);
  assert.equal((await upload(Buffer.from("not a backup"))).status, 400);
  assert.equal((await upload(await backupBytes(), "home=pandora&pass=x")).status, 200); // a passphrase privately is fine
});
