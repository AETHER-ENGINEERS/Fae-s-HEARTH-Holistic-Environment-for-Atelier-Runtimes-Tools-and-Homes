// Her trajectory routes. Her own clients post each finished run here, so HEARTH holds them whatever device she ran on.
//   POST /hearth/traj/put    { home?, run } or { runs: [...] } → { added, rated, known }   (the Atelier's TrajDB record)
//   POST /hearth/traj/rate   { home?, id, rating: 1 | -1 | null }
//   GET  /hearth/traj/stats  → { runs, steps, good, bad, errors, bytes }
//   POST /hearth/traj/export { home?, format?: "openai" | "sharegpt", filter?: "clean" | "good" | "all", thinking?, meta? }
//        → JSONL, one run per line (formats.mjs), as the Atelier's own trajectory export

import { HearthError } from "../http/respond.mjs";
import { createTrajStore } from "./store.mjs";
import { trajKeep, trajLine } from "./formats.mjs";

const MAX_RUNS = 5000;

export const trajRoutes = {
  "POST /traj/put": {
    async run({ body, home }) {
      const runs = Array.isArray(body.runs) ? body.runs : body.run ? [body.run] : [];
      if (!runs.length) throw new HearthError(400, "Send a run, or runs.");
      if (runs.length > MAX_RUNS) throw new HearthError(413, `Send at most ${MAX_RUNS} runs at once.`);
      const store = createTrajStore(home.dir);
      const out = { added: 0, rated: 0, known: 0 };
      for (const r of runs) {
        if (!r || typeof r.id !== "string" || !Array.isArray(r.messages)) throw new HearthError(400, "A run needs its id and messages.");
        out[await store.put(r)]++;
      }
      return out;
    },
  },
  "POST /traj/rate": {
    async run({ body, home }) {
      const rating = body.rating === 1 || body.rating === -1 ? body.rating : body.rating == null ? null : NaN;
      if (Number.isNaN(rating)) throw new HearthError(400, "A rating is 1, -1, or null.");
      if (!(await createTrajStore(home.dir).rate(String(body.id || ""), rating))) throw new HearthError(404, "No run with that id here.");
      return { ok: true };
    },
  },
  "GET /traj/stats": {
    async run({ home }) {
      const s = { runs: 0, steps: 0, good: 0, bad: 0, errors: 0, bytes: 0 };
      for await (const r of createTrajStore(home.dir).all()) {
        s.runs++;
        s.steps += r.steps?.length || 0;
        s.bytes += JSON.stringify(r).length;
        if (r.rating === 1) s.good++;
        if (r.rating === -1) s.bad++;
        if (r.outcome === "error") s.errors++;
      }
      return s;
    },
  },
  "POST /traj/export": {
    run({ body, home }) {
      const opts = { format: body.format === "sharegpt" ? "sharegpt" : "openai", thinking: Boolean(body.thinking), meta: Boolean(body.meta) };
      const filter = ["clean", "good", "all"].includes(body.filter) ? body.filter : "clean";
      const runs = createTrajStore(home.dir).all();
      const stream = (async function* () {
        for await (const r of runs) if (trajKeep(r, filter)) yield trajLine(r, opts) + "\n";
      })();
      const day = new Date().toISOString().slice(0, 10);
      return { stream, type: "application/x-ndjson", filename: `${home.id}-trajectories-${opts.format}-${day}.jsonl` };
    },
  },
};
