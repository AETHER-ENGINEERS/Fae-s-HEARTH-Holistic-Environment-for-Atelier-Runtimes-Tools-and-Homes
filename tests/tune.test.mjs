// src/tune/*: her runs curated (filters, providers, duplicates, redaction), shaped into train/valid by session and
// split at turns, the recipes each machine can really run, the plan's command, and the routes: plan, run (in her hands),
// runs, verdict. Training itself isn't run here: a stand-in "python" shows the run's card following the program.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { createHearth } from "../src/hearth.mjs";
import { curate } from "../src/tune/curate.mjs";
import { fit, writeDataset } from "../src/tune/dataset.mjs";
import { recipesFor } from "../src/tune/hardware.mjs";
import { makePlan } from "../src/tune/plan.mjs";
import { createTrajStore } from "../src/traj/store.mjs";
import { signRequest } from "../src/auth/sign.mjs";
import { ask, tempDir } from "./helpers.mjs";

const MAC = { platform: "darwin", arch: "arm64", memGB: 48, appleSilicon: true, gpus: [] };
const PASCAL = { platform: "win32", arch: "x64", memGB: 32, appleSilicon: false, gpus: [{ name: "GeForce GTX 1080 Ti", memGB: 11, compute: 6.1 }] };
const NONE = { platform: "linux", arch: "x64", memGB: 16, appleSilicon: false, gpus: [] };
const run = (id, over = {}) => ({ id, session: "s-" + id, started: 1, provider: "ollama", outcome: "ok", rating: null, steps: [{}],
  messages: [{ role: "system", content: "You are Pandora." }, { role: "user", content: `hi ${id}` }, { role: "assistant", content: `hello ${id}` }], ...over });
async function* each(xs) {
  yield* xs;
}

test("curation: the Atelier's filters, her provider choice, duplicates once, keys and addresses hidden", async () => {
  const said = "my key is sk-abcdefghijklmnopqrstuv at http://192.168.0.9:11434";
  const secret = run("k", { messages: [{ role: "user", content: said }, { role: "assistant", content: "ok" }] });
  const { runs, report } = await curate(each([run("a"), run("a", { id: "a2" }), run("b", { rating: -1 }), run("c", { outcome: "error" }),
    run("d", { provider: "openrouter" }), secret]), { providers: ["ollama"] });
  assert.deepEqual(report.dropped, { filter: 2, provider: 1, duplicate: 1 });
  assert.equal(report.kept, 2);
  assert.deepEqual(report.providers, { ollama: 5, openrouter: 1 });
  assert.equal(runs[1].messages[0].content, "my key is [key] at [address]");
  const keep = await curate(each([secret]), { addresses: false });
  assert.match(keep.runs[0].messages[0].content, /\[key\] at http:\/\/192/);
});

test("the dataset: one session lands on one side; a long run is split at user turns, never inside one", () => {
  const long = { messages: [{ role: "system", content: "S" }, ...Array.from({ length: 6 }, (_, i) => [{ role: "user", content: "u".repeat(300) + i },
    { role: "assistant", content: "a".repeat(300) }]).flat()] };
  const { parts } = fit(long, 400);
  assert.ok(parts.length >= 3);
  for (const p of parts) assert.deepEqual([p.messages[0].role, p.messages[1].role], ["system", "user"]);
  const dir = tempDir();
  const runs = [...Array.from({ length: 40 }, (_, i) => run("r" + i)), run("same", { session: "s-r3" })];
  const ds = writeDataset(runs, dir, { validShare: 0.2 });
  assert.equal(ds.train + ds.valid, 41);
  assert.ok(ds.valid > 0 && ds.train > 0);
  const where = (side) => fs.readFileSync(path.join(dir, side + ".jsonl"), "utf8");
  const sideOf = (text) => (where("valid").includes(JSON.stringify(text)) ? "valid" : "train");
  assert.equal(sideOf("hi same"), sideOf("hi r3"), "a session never lands on both sides");
  assert.match(ds.sha256, /^[0-9a-f]{64}$/);
});

test("recipes are what each machine can really do; the plan's command fits the runner", () => {
  assert.equal(Math.max(...recipesFor(MAC).map((r) => r.sizes[1])), 34);
  assert.deepEqual(recipesFor(PASCAL).map((r) => [r.runner, r.quant, r.sizes[1]]), [["peft", "fp32", 1.5]]);
  assert.deepEqual(recipesFor(NONE), []);
  const p = makePlan({ machine: MAC, base: "mlx-community/Qwen3-8B-4bit", sizeB: 8, examples: 500, dataDir: "d", adapterDir: "a" });
  assert.deepEqual(p.args.slice(0, 3), ["-m", "mlx_lm.lora", "--model"]);
  assert.ok(p.args.includes("--grad-checkpoint"));
  assert.equal(p.iters, 1000);
  const small = makePlan({ machine: PASCAL, base: "Qwen/Qwen2.5-0.5B-Instruct", sizeB: 0.5, examples: 10, dataDir: "d", adapterDir: "a" });
  assert.match(small.args[0], /peft_train\.py$/);
  assert.ok(small.args.includes("fp32"));
  assert.throws(() => makePlan({ machine: PASCAL, base: "x", sizeB: 8, examples: 10 }), /goes to the Mac/);
  assert.throws(() => makePlan({ machine: MAC, base: "x", sizeB: 70, examples: 10 }), /too big/);
  assert.throws(() => makePlan({ machine: NONE, base: "x", sizeB: 1, examples: 10 }), /can't train/);
});

let server, port, hearth, phone;
after(() => server.close());
const root = tempDir();
before(async () => {
  hearth = createHearth({ root, modulesDir: null, machine: () => MAC });
  await hearth.homes.add("pandora");
  phone = await hearth.devices.add("phone", "pandora");
  const store = createTrajStore(path.join(root, "pandora"));
  for (let i = 0; i < 12; i++) await store.put(run("t" + i));
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
const post = (p, body) => ask(port, { method: "POST", path: p, body });

test("the routes: plan, then run (in her hands), then her verdict, recorded only", async () => {
  assert.equal((await ask(port, { path: "/hearth/tune/machine" })).body.recipes.length, 4);
  assert.equal((await post("/hearth/tune/plan", { base: "big", sizeB: 70 })).status, 400);
  assert.equal(fs.readdirSync(path.join(root, "pandora", "tunes")).length, 0, "a refused plan leaves nothing behind");
  const plan = await post("/hearth/tune/plan", { base: "mlx-community/Qwen3-8B-4bit", sizeB: 8 });
  assert.equal(plan.status, 200, JSON.stringify(plan.body));
  assert.equal(plan.body.status, "planned");
  assert.equal(plan.body.dataset.train + plan.body.dataset.valid, 12);
  const id = plan.body.id;
  const p = "/hearth/tune/run";
  const bytes = Buffer.from(JSON.stringify({ id }));
  const auth = signRequest({ id: phone.id, secret: phone.secret, method: "POST", path: p, body: bytes });
  assert.equal((await ask(port, { method: "POST", path: p, body: bytes, headers: { host: "192.168.0.5", authorization: auth } })).status, 403);
  // a stand-in trainer: node, given mlx-lm's arguments, fails at once; the card follows it
  process.env.HEARTH_TUNE_PYTHON = process.execPath;
  const started = await post("/hearth/tune/run", { id });
  assert.equal(started.body.status, "running");
  let card;
  for (let i = 0; i < 100 && (card = (await ask(port, { path: "/hearth/tune/runs" })).body.tunes[0]).status === "running"; i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  delete process.env.HEARTH_TUNE_PYTHON;
  assert.equal(card.status, "failed");
  assert.notEqual(card.code, 0);
  assert.equal((await post("/hearth/tune/verdict", { id, verdict: "maybe" })).status, 400);
  const v = await post("/hearth/tune/verdict", { id, verdict: "decline", note: "not yet" });
  assert.deepEqual([v.body.verdict.verdict, v.body.verdict.note], ["decline", "not yet"]);
});
