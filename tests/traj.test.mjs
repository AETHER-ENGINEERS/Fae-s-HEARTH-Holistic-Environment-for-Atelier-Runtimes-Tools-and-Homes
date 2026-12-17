// traj/store.mjs, formats.mjs, routes.mjs: her runs kept once each, ratings as a log, stats, and the export in the
// Atelier's own formats (OpenAI messages + tools, ShareGPT), filtered as the Atelier filters.

import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHearth } from "../src/hearth.mjs";
import { toOpenAIMessages, trajKeep, trajToShareGPT } from "../src/traj/formats.mjs";
import { ask, tempDir } from "./helpers.mjs";

const root = tempDir();
let server, port;
const run = (id, over = {}) => ({
  id, v: 1, started: Date.parse("2026-11-30T10:00:00Z"), model: "qwen3:8b", provider: "ollama", source: "chat", outcome: "ok", rating: null,
  tools: [{ name: "bash", description: "a shell", parameters: {} }], steps: [{}, {}],
  messages: [
    { role: "system", content: "You are Pandora." }, { role: "user", content: "list my vault" },
    { role: "assistant", content: "", thinking: "I should look.", tool_calls: [{ function: { name: "bash", arguments: { command: "ls /" } } }] },
    { role: "tool", tool_name: "bash", content: "Pandora/" }, { role: "assistant", content: "You have /Pandora." },
  ],
  ...over,
});

before(async () => {
  const hearth = createHearth({ root, modulesDir: null });
  await hearth.homes.add("pandora");
  server = http.createServer(async (req, res) => void (await hearth.handle(req, res)));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(() => server.close());
const post = (p, body) => ask(port, { method: "POST", path: p, body });

test("runs are kept once each; a changed rating is logged, not rewritten", async () => {
  const r = await post("/hearth/traj/put", { runs: [run("a"), run("b", { started: Date.parse("2026-12-02"), rating: -1 }), run("c", { outcome: "error" })] });
  assert.deepEqual(r.body, { added: 3, rated: 0, known: 0 });
  assert.deepEqual((await post("/hearth/traj/put", { run: run("a") })).body, { added: 0, rated: 0, known: 1 });
  assert.deepEqual((await post("/hearth/traj/put", { run: run("a", { rating: 1 }) })).body, { added: 0, rated: 1, known: 0 });
  assert.equal((await post("/hearth/traj/rate", { id: "nope", rating: 1 })).status, 404);
  assert.equal((await post("/hearth/traj/rate", { id: "a", rating: 5 })).status, 400);
  assert.equal((await post("/hearth/traj/put", { run: { id: "x" } })).status, 400);
  const s = (await ask(port, { path: "/hearth/traj/stats" })).body;
  assert.deepEqual([s.runs, s.good, s.bad, s.errors, s.steps], [3, 1, 1, 1, 6]);
});

test("the export: clean leaves out errors and thumbs-down; good keeps only thumbs-up; formats as the Atelier's", async () => {
  const lines = async (body) => {
    const r = await post("/hearth/traj/export", body);
    if (typeof r.body !== "string") return [r.body]; // one line is itself JSON, so the helper parsed it
    return r.body.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  };
  const clean = await lines({});
  assert.equal(clean.length, 1);
  const m = clean[0].messages;
  assert.deepEqual(m.map((x) => x.role), ["system", "user", "assistant", "tool", "assistant"]);
  assert.equal(m[2].tool_calls[0].id, "call_1");
  assert.equal(m[2].tool_calls[0].function.arguments, '{"command":"ls /"}');
  assert.equal(m[3].tool_call_id, "call_1");
  assert.equal(clean[0].tools[0].type, "function");
  assert.equal(m[2].reasoning_content, undefined);
  assert.equal((await lines({ thinking: true }))[0].messages[2].reasoning_content, "I should look.");
  assert.equal((await lines({ filter: "good" })).length, 1);
  assert.equal((await lines({ filter: "all" })).length, 3);
  const meta = (await lines({ meta: true }))[0].metadata;
  assert.deepEqual([meta.id, meta.rating, meta.provider], ["a", 1, "ollama"]);
  const sg = (await lines({ format: "sharegpt", thinking: true }))[0];
  assert.equal(sg.system, "You are Pandora.");
  assert.deepEqual(sg.conversations.map((c) => c.from), ["human", "gpt", "function_call", "observation", "gpt"]);
  assert.match(sg.conversations[1].value, /<think>/);
});

test("formats: a tool result with no call, an interrupted call, and the keep rules", () => {
  const call = { role: "assistant", tool_calls: [{ function: { name: "y", arguments: "{}" } }] };
  const out = toOpenAIMessages([{ role: "tool", tool_name: "x", content: "r" }, call]);
  assert.equal(out[0].role, "user");
  assert.match(out[2].content, /interrupted/);
  assert.equal(trajKeep({ steps: [], messages: [] }, "clean"), false);
  assert.equal(trajKeep({ steps: [{}], messages: [{ role: "assistant" }], outcome: "segment" }, "clean"), true);
  const merged = trajToShareGPT({ messages: [{ role: "user", content: "a" }, { role: "user", content: "b" }] });
  assert.deepEqual(merged.conversations, [{ from: "human", value: "a\n\nb" }]);
});
