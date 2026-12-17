// Which of her runs become training data (docs/backup-and-tuning.md, "The pipeline", step 2):
//   filter     the Atelier's: "clean" (finished, not thumbed down), "good" (thumbed up), "all"
//   providers  only runs whose provider she allows (null: all). Some providers' terms limit training on their
//              outputs; the choice is hers, and the run's card records it.
//   duplicates the same conversation twice is kept once
//   redaction  keys always; addresses and this computer's names unless she turns that off (redact.mjs)
// Answers { runs, report: { seen, kept, dropped: { filter, provider, duplicate }, providers: { name: count } } }.

import crypto from "node:crypto";
import { trajKeep } from "../traj/formats.mjs";
import { createRedactor } from "./redact.mjs";

export async function curate(runs, { filter = "clean", providers = null, addresses = true } = {}) {
  const allow = Array.isArray(providers) && providers.length ? new Set(providers.map(String)) : null;
  const redact = createRedactor({ addresses });
  const seen = new Set();
  const report = { seen: 0, kept: 0, dropped: { filter: 0, provider: 0, duplicate: 0 }, providers: {} };
  const out = [];
  for await (const r of runs) {
    report.seen++;
    const prov = String(r.provider || "unknown");
    report.providers[prov] = (report.providers[prov] || 0) + 1;
    if (!trajKeep(r, filter)) {
      report.dropped.filter++;
      continue;
    }
    if (allow && !allow.has(prov)) {
      report.dropped.provider++;
      continue;
    }
    const sig = crypto.createHash("sha256").update(JSON.stringify(r.messages || [])).digest("hex");
    if (seen.has(sig)) {
      report.dropped.duplicate++;
      continue;
    }
    seen.add(sig);
    out.push(redact.run(r));
    report.kept++;
  }
  return { runs: out, report };
}
