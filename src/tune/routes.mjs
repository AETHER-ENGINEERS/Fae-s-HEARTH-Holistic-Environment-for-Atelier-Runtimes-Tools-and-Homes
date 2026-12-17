// Fine-tuning from her own trajectories (docs/backup-and-tuning.md): plan here, train on a machine that can.
//   GET  /hearth/tune/machine   → this machine and the recipes it can run
//   POST /hearth/tune/plan      { base, sizeB, filter?, providers?, addresses?, thinking?, maxTokens?, validShare?, epochs? }
//                               → curates her runs, writes the dataset and the plan; nothing runs yet
//   POST /hearth/tune/run       { id }   starts the plan's trainer on this machine (it acts on the host: her hands)
//   GET  /hearth/tune/runs      → her tunes' cards, newest first
//   POST /hearth/tune/verdict   { id, verdict: "adopt" | "decline", note? }   hers to give; HEARTH only records it
// Only her own runs train her own adapters.

import fs from "node:fs";
import { HearthError } from "../http/respond.mjs";
import { createTrajStore } from "../traj/store.mjs";
import { curate } from "./curate.mjs";
import { writeDataset } from "./dataset.mjs";
import { describeMachine, recipesFor } from "./hardware.mjs";
import { makePlan } from "./plan.mjs";
import { createTunes, pythonFor } from "./registry.mjs";

/** Curate her runs, write the dataset and the plan into the tune folder `t`, and answer its card. */
async function planTune({ m, body, home, tunes, t }) {
  const filter = ["clean", "good", "all"].includes(body.filter) ? body.filter : "clean";
  const addresses = body.addresses !== false;
  const { runs, report } = await curate(createTrajStore(home.dir).all(), { filter, providers: body.providers, addresses });
  const opts = { thinking: Boolean(body.thinking), maxTokens: Number(body.maxTokens) || 4096, validShare: Number(body.validShare) || 0.1 };
  const ds = writeDataset(runs, t.dataDir, opts);
  const epochs = Number(body.epochs) || 2;
  const plan = makePlan({ machine: m, base: body.base, sizeB: body.sizeB, examples: ds.train, epochs, dataDir: t.dataDir, adapterDir: t.adapterDir });
  const card = {
    id: t.id, at: new Date().toISOString(), base: String(body.base), sizeB: Number(body.sizeB), filter, providers: body.providers || null,
    addresses, thinking: opts.thinking, report, recipe: plan.recipe, iters: plan.iters,
    dataset: { train: ds.train, valid: ds.valid, split: ds.split, tooLong: ds.tooLong, tokens: ds.tokens, sha256: ds.sha256 },
    machine: { platform: m.platform, arch: m.arch, memGB: m.memGB, gpu: m.gpus[0]?.name || null }, status: "planned", verdict: null,
  };
  return { ...tunes.save(card, plan), notes: plan.notes };
}

export function createTuneRoutes({ hands, machine = describeMachine }) {
  return {
    "GET /tune/machine": {
      home: false,
      run: () => {
        const m = machine();
        return { machine: m, recipes: recipesFor(m) };
      },
    },
    "POST /tune/plan": {
      async run({ body, home }) {
        const tunes = createTunes(home.dir);
        const t = tunes.open();
        try {
          return await planTune({ m: machine(), body, home, tunes, t });
        } catch (err) {
          fs.rmSync(t.dir, { recursive: true, force: true }); // a plan that can't be made leaves nothing behind
          throw err;
        }
      },
    },
    "POST /tune/run": {
      run({ body, who, home, root }) {
        if (!hands.may(who, home.id)) throw new HearthError(403, "Training starts a program on the host, and that isn't in this home's hands.");
        return createTunes(home.dir).run(String(body.id || ""), pythonFor(root));
      },
    },
    "GET /tune/runs": { run: ({ home }) => ({ tunes: createTunes(home.dir).list() }) },
    "POST /tune/verdict": { run: ({ body, home }) => createTunes(home.dir).verdict(String(body.id || ""), body.verdict, body.note) },
  };
}
