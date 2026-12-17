// Her trajectories as training data, in the formats the fine-tuning tools read. Harvested from pandora-dee
// app/modules/traj.js (trajToOpenAI, trajToShareGPT, trajKeep) and app/modules/providers.js (toOpenAIMessages)
// @ release/2.10.x, so HEARTH's export matches the Atelier's own. One change: tool call ids are numbered
// (call_1, call_2, …) instead of random, so the same runs always make the same file.
//   openai    { messages, tools } per line: Unsloth, Axolotl, TRL, OpenAI, and mlx-lm read it
//   sharegpt  { conversations, system, tools } per line: LLaMA-Factory reads it

/** Ollama-style history → OpenAI chat messages (tool calls get ids that tool results point back to). */
export function toOpenAIMessages(msgs) {
  const out = [];
  let seq = 0;
  let pending = [];
  const flush = () => {
    for (const p of pending) out.push({ role: "tool", tool_call_id: p.id, content: "(no result: the run was interrupted)" });
    pending = [];
  };
  for (const m of msgs) {
    if (m.role === "tool") {
      let k = pending.findIndex((p) => p.name === m.tool_name);
      if (k < 0) k = 0;
      if (pending.length) {
        const p = pending.splice(k, 1)[0];
        const name = p.name || m.tool_name;
        out.push({ role: "tool", tool_call_id: p.id, ...(name ? { name } : {}), content: String(m.content ?? "") });
      } else out.push({ role: "user", content: `[Result of ${m.tool_name || "a tool"}]\n${m.content ?? ""}` });
      continue;
    }
    flush();
    if (m.role === "assistant" && m.tool_calls?.length) {
      const calls = m.tool_calls.map((t) => {
        const id = "call_" + ++seq;
        pending.push({ id, name: t.function?.name });
        const args = t.function?.arguments;
        return { id, type: "function", function: { name: t.function?.name, arguments: typeof args === "string" ? args : JSON.stringify(args || {}) } };
      });
      out.push({ role: "assistant", content: m.content || null, tool_calls: calls });
    } else out.push({ role: m.role, content: String(m.content ?? "") });
  }
  flush();
  return out;
}

export function trajToOpenAI(r, { thinking = false } = {}) {
  const msgs = toOpenAIMessages(r.messages || []);
  if (thinking) {
    const th = (r.messages || []).filter((m) => m.role === "assistant");
    let k = 0;
    for (const m of msgs) if (m.role === "assistant") {
      const src = th[k++];
      if (src?.thinking) m.reasoning_content = src.thinking;
    }
  }
  const out = { messages: msgs };
  if (r.tools?.length) out.tools = r.tools.map((f) => ({ type: "function", function: f }));
  return out;
}

export function trajToShareGPT(r, { thinking = false } = {}) {
  const conv = [];
  let system = "";
  for (const m of r.messages || []) {
    if (m.role === "system") system = m.content;
    else if (m.role === "user") conv.push({ from: "human", value: m.content });
    else if (m.role === "assistant") {
      const think = thinking && m.thinking ? `<think>\n${m.thinking}\n</think>\n\n` : "";
      if (m.tool_calls?.length) {
        if (m.content || think) conv.push({ from: "gpt", value: think + (m.content || "") });
        for (const t of m.tool_calls) conv.push({ from: "function_call", value: JSON.stringify({ name: t.function.name, arguments: t.function.arguments }) });
      } else conv.push({ from: "gpt", value: think + (m.content || "") });
    } else if (m.role === "tool") conv.push({ from: "observation", value: m.content });
  }
  // LLaMA-Factory wants human/observation at odd positions and gpt/function_call at even ones: merge neighbours that break that
  const side = (x) => (x.from === "human" || x.from === "observation" ? 0 : 1);
  const fixed = [];
  for (const c of conv) {
    const prev = fixed.at(-1);
    if (prev && side(prev) === side(c) && prev.from === c.from && c.from !== "function_call") prev.value += "\n\n" + c.value;
    else fixed.push(c);
  }
  return { conversations: fixed, system, tools: JSON.stringify(r.tools || []) };
}

/** Which runs a filter keeps: "all"; "clean" (finished runs or segments, not thumbed down); "good" (thumbed up). */
export function trajKeep(r, filter = "clean") {
  if (filter === "all") return true;
  if (!r.steps?.length || !(r.messages || []).some((m) => m.role === "assistant")) return false;
  if (r.outcome !== "ok" && r.outcome !== "segment") return false;
  if (r.rating === -1) return false;
  if (filter === "good") return r.rating === 1;
  return true;
}

/** One line of the export for a run. `meta` adds where it came from, for her own records. */
export function trajLine(r, { format = "openai", thinking = false, meta = false } = {}) {
  const o = format === "sharegpt" ? trajToShareGPT(r, { thinking }) : trajToOpenAI(r, { thinking });
  if (meta) {
    o.metadata = { id: r.id, started: new Date(r.started).toISOString(), model: r.models?.join(",") || r.model, provider: r.provider,
      source: r.source, outcome: r.outcome, rating: r.rating, steps: r.steps };
  }
  return JSON.stringify(o);
}
