// Her trajectories on disk: every agent run exactly as the model saw it (the Atelier's TrajDB record, v:1), for her
// own fine-tuning. Full fidelity: nothing is summarized, trimmed or rewritten.
//   <home>/traj/YYYY-MM.jsonl   one run per line, by the month it started; append-only
//   <home>/traj/ratings.jsonl   { id, rating, at } per change of rating; the latest wins
// A run is kept once, by id: importing the same backup twice adds nothing.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";

const month = (ts) => new Date(Number(ts) || Date.now()).toISOString().slice(0, 7);

export function createTrajStore(homeDir) {
  const dir = path.join(homeDir, "traj");
  const ratingsFile = path.join(dir, "ratings.jsonl");
  let ids = null; // id → rating as stored with the run, read on first use

  const runFiles = () => {
    try {
      return fs.readdirSync(dir).filter((n) => /^\d{4}-\d{2}\.jsonl$/.test(n)).sort();
    } catch (err) {
      if (err.code === "ENOENT") return [];
      throw err;
    }
  };
  async function* lines(file) {
    if (!fs.existsSync(file)) return;
    for await (const l of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) if (l.trim()) yield JSON.parse(l);
  }
  async function ratings() {
    const out = new Map();
    for await (const r of lines(ratingsFile)) out.set(r.id, r.rating);
    return out;
  }
  async function known() {
    if (ids) return ids;
    ids = new Map();
    for (const f of runFiles()) for await (const r of lines(path.join(dir, f))) ids.set(r.id, r.rating ?? null);
    for (const [id, rating] of await ratings()) if (ids.has(id)) ids.set(id, rating);
    return ids;
  }

  return {
    /** Keep a run. Answers "added", "rated" (known, its rating changed) or "known". */
    async put(run) {
      if (!run || typeof run.id !== "string" || !run.id) throw new Error("a trajectory needs an id");
      const all = await known();
      await fs.promises.mkdir(dir, { recursive: true });
      if (all.has(run.id)) {
        if ((run.rating ?? null) === all.get(run.id)) return "known";
        return (await this.rate(run.id, run.rating ?? null), "rated");
      }
      await fs.promises.appendFile(path.join(dir, month(run.started) + ".jsonl"), JSON.stringify(run) + "\n");
      all.set(run.id, run.rating ?? null);
      return "added";
    },
    /** Rate a run (1, -1, or null to clear). */
    async rate(id, rating) {
      const all = await known();
      if (!all.has(id)) return false;
      await fs.promises.mkdir(dir, { recursive: true });
      await fs.promises.appendFile(ratingsFile, JSON.stringify({ id, rating, at: new Date().toISOString() }) + "\n");
      all.set(id, rating);
      return true;
    },
    /** Every run, oldest month first, each with its latest rating. */
    async *all() {
      const rated = await ratings();
      for (const f of runFiles()) for await (const r of lines(path.join(dir, f))) yield rated.has(r.id) ? { ...r, rating: rated.get(r.id) } : r;
    },
    count: async () => (await known()).size,
  };
}
