// Curated runs → a dataset folder the trainers read (mlx-lm and PEFT alike): train.jsonl and valid.jsonl, one
// { messages, tools } per line (traj/formats.mjs, OpenAI style).
//   - Split by chat session, never by run, so one conversation never lands on both sides.
//   - Each example is checked against max_seq_len (estimated, ~3.5 characters a token). One that is too long is split
//     at a turn boundary (a user message), each part keeping the system message; it is never cut inside a turn.
//     A single turn still too long is left out and counted.
// Answers { train, valid, split, tooLong, tokens, sha256 }.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { trajToOpenAI } from "../traj/formats.mjs";

export const estTokens = (o) => Math.ceil(JSON.stringify(o).length / 3.5);

/** One example, split at user turns until each part fits. */
export function fit(example, maxTokens) {
  if (estTokens(example) <= maxTokens) return { parts: [example], dropped: 0 };
  const msgs = example.messages;
  const system = msgs[0]?.role === "system" ? [msgs[0]] : [];
  const turns = [];
  for (const m of msgs.slice(system.length)) {
    if (m.role === "user" || !turns.length) turns.push([]);
    turns.at(-1).push(m);
  }
  const parts = [];
  let dropped = 0;
  let cur = [];
  const make = (ms) => ({ ...example, messages: [...system, ...ms] });
  for (const t of turns) {
    if (estTokens(make([...cur, ...t])) <= maxTokens) cur.push(...t);
    else {
      if (cur.length) parts.push(make(cur));
      if (estTokens(make(t)) <= maxTokens) cur = [...t];
      else (dropped++, (cur = []));
    }
  }
  if (cur.length) parts.push(make(cur));
  // a part must hold an answer to learn from
  return { parts: parts.filter((p) => p.messages.some((m) => m.role === "assistant")), dropped };
}

/** Which side a session lands on: the same session always lands the same way. */
const isValid = (session, share) => parseInt(crypto.createHash("sha256").update(String(session)).digest("hex").slice(0, 8), 16) % 1000 < share * 1000;

export function writeDataset(runs, dir, { thinking = false, maxTokens = 4096, validShare = 0.1 } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const files = { train: path.join(dir, "train.jsonl"), valid: path.join(dir, "valid.jsonl") };
  const lines = { train: [], valid: [] };
  const stats = { train: 0, valid: 0, split: 0, tooLong: 0, tokens: 0 };
  for (const r of runs) {
    const { parts, dropped } = fit(trajToOpenAI(r, { thinking }), maxTokens);
    stats.tooLong += dropped;
    if (parts.length > 1) stats.split++;
    const side = isValid(r.session || r.id, validShare) ? "valid" : "train";
    for (const p of parts) {
      lines[side].push(JSON.stringify(p));
      stats[side]++;
      stats.tokens += estTokens(p);
    }
  }
  // mlx-lm wants a validation set: with few sessions, the last training example is lent to it
  if (!lines.valid.length && lines.train.length > 1) (lines.valid.push(lines.train.pop()), stats.train--, stats.valid++);
  const sha = crypto.createHash("sha256");
  for (const side of ["train", "valid"]) {
    const text = lines[side].join("\n") + (lines[side].length ? "\n" : "");
    fs.writeFileSync(files[side], text);
    sha.update(text);
  }
  return { ...stats, sha256: sha.digest("hex"), files };
}
