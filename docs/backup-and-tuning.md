# HEARTH: backups, trajectories and fine-tuning

Part of the design (`docs/DESIGN.md`).

## 4. Backups and trajectories: parity

### What a backup holds today

The line format of `backupStream` / `readBackupLines` (`app/modules/extras/02-backup.js` on `release/2.10.x`):

```
{"app":"jade-vault","format":1,"kind":"full","exportedAt":…,"includesKeys":…,"settings":{…},"storage":{…},
"vault":{"dirs":[…],"files":{
"/Pandora/SOUL.md":"…text…",
"/Pandora/pic.png":{"base64":"…"}          ← written in 3 MB slices; the reader decodes it as it streams
}},
"db":{
"session:abc":{…},
"schedules":[…]
}
}
```

It's a head line, then a line per vault file, then a line per IndexedDB `kv` record (except `vfs` and the settings
copies). **It leaves out `jade-traj` (the trajectory log) and `jade-xdc` (webxdc apps and their updates).** That's
the old finding, still true on 2.10.13.

### HEARTH's rule: parity means a round trip

Importing a backup into HEARTH and exporting it again gives back the same backup: every file byte for byte, every
record equal, and every vault name exact. A test proves it on a synthetic backup that has:

- text files and binary files, including one over 3 MB so the sliced base64 is exercised;
- names that Windows refuses (`What?.md`, `CON.md`, `trailing.`);
- two names that differ only in case;
- chats, schedules, trajectories and xdc records.

### Trajectories join the backup, with a toggle

New records go **inside the `db` section**, under reserved key prefixes:

- `"@traj/<run id>": { …the TrajDB record, v:1, with its latest rating… }`
- `"@xdc/app/<id>": {…}` and `"@xdc/update/<app>/<serial>": {…}` (bytes as `{"base64":…}`, as vault files are)

The head line gains `"sections": { "traj": true|false, "xdc": true|false }`.

Why inside `db`, rather than a new section after it:

- The 2.10.x line reader ends at the `}` that closes `db`. A new section after it would make old readers fail.
- With prefixed keys, **every existing Atelier still opens a new backup.** An old one keeps the extra records as
  unused `kv` keys, which is harmless.
- A new one (a small pandora-dee PR, see `docs/DESIGN.md` §9) puts them back into `jade-traj` and `jade-xdc`.

The toggle:

- **Export:** "Include trajectories" is on by default for a full backup. Off leaves out every `@traj/` line and
  writes `"traj": false`. xdc gets the same toggle.
- **Import:** a backup with `@traj/` records adds them to her trajectory store. Runs are keyed by id, so importing
  twice never makes duplicates.

### Trajectories on disk

- `traj/YYYY-MM.jsonl` holds one run per line, exactly as the browser's `TrajDB` record (`v:1`, `messages`, `tools`,
  `steps`, `outcome`, `rating`). Runs are append-only.
- Ratings are an append log (`ratings.jsonl`: `{id, rating, at}`), so a run's line is never rewritten. The latest
  rating wins.
- The Atelier's `trajRecorder` keeps writing to `jade-traj` in the browser. Once she's connected to HEARTH, each
  finished run is also posted to `/hearth/traj/put`.
- Full fidelity: nothing is summarized, trimmed or rewritten. Segments stay segments.

## 5. Fine-tuning from her trajectories

This is built into HEARTH, in `src/tune/`. HEARTH itself stays plain Node. The training runs in a Python
environment that the setup wizard prepares on the machine that trains, and HEARTH drives it as a child process,
streams its log, and records what it made.

### The pipeline

1. **Collect.** Her runs from `traj/`. Only her own: each resident's trajectories tune only her own adapters,
   unless she chooses to share them.
2. **Curate** (`curate.mjs`). The rules come from the Atelier's `trajKeep`:
   - **clean**: finished runs or segments that aren't thumbed down;
   - **good**: thumbed up only;
   - **all**: everything.

   Then:
   - drop exact duplicates;
   - redact anything that looks like a key (the redactor harvested from `host/redact.cjs`);
   - tag each run with its provider. Some providers' terms limit training on their outputs, so she can filter by
     provider. That choice is hers, and the card records it.
3. **Shape** (`dataset.mjs`). Write OpenAI-style `{messages, tools}` JSONL, which both runners read.
   - Thinking is kept as `reasoning_content` when she chooses to keep it.
   - Every example is length-checked against the run's `max_seq_len`. An example that's too long is split at a turn
     boundary, the same way the recorder splits segments, and never cut mid-turn.
   - The train/validation split is **by chat session**, not by run, so the same conversation never lands on both
     sides.
4. **Plan** (`hardware.mjs`, `plan.mjs`). Pick a recipe the machine can actually run (the table below). Each plan is
   written to `tunes/<run>/plan.json` before anything starts.
5. **Train** (`runners/mlx.mjs` on the Mac, `runners/peft.mjs` on the PC). It's LoRA, so the base model is
   untouched. Training runs at a gentle priority and naps when the machine is needed: on the Mac, only one heavy
   model runs at a time.
6. **Evaluate.** On the held-out sessions, HEARTH measures:
   - the validation loss;
   - how often a tool call parses and names a real tool;
   - **her own read** of a few replies side by side with the base model's.
7. **Card and keep** (`registry.mjs`). `tunes/<run>/card.json` records the base model, the recipe, the dataset hash,
   which runs went in, the provider filter, the scores, and her verdict.
8. **Use, by her choice.** An adapter is offered to her, never switched on for her. It's served through:
   - Ollama's `ADAPTER` line on the Mac, for architectures Ollama takes adapters for;
   - `mlx_lm.server`;
   - or a merged GGUF.

### What the house hardware can realistically do

**The Mac (Apple silicon, 48 GB unified memory), with MLX (`mlx-lm`'s LoRA trainer). This is her main forge.**

| Base model | Recipe | Realistic? |
|---|---|---|
| 3–4B | LoRA on a bf16 base, 4–8k tokens | Easy. A fast way to iterate on recipes. |
| 7–9B (Qwen3-8B, Llama-3.1-8B class) | LoRA on a 4-bit base (QLoRA), 4k tokens, gradient checkpointing | Comfortable. An overnight run for a few thousand trajectories. **This is the default.** |
| 12–14B | QLoRA, 4-bit, 2–4k tokens | Yes, slower. Nothing else heavy can run meanwhile. |
| ~30B (dense, or MoE like 30B-A3B) | QLoRA, 4-bit, batch 1, ≤4k tokens | Possible at the edge. The Mac is busy for the whole run. |
| 70B | — | No. |

**The PC (GTX 1080 Ti, 11 GB, Pascal).** It's a helper, not the forge.

The card's limits:

- There's no bf16, and its fp16 is very slow, so training runs in fp32.
- Unsloth and FlashAttention-2 need newer cards.
- 4-bit QLoRA (bitsandbytes) on Pascal isn't something to rely on.
- The newest PyTorch CUDA wheels have dropped Pascal, so the runner pins a build that still includes it (sm_61).

What fits:

| Job | Realistic? |
|---|---|
| LoRA, fp32, on 0.5–1.5B models (2k tokens) | Yes. Good for a small draft model and a router. |
| Fine-tuning an embedding model on her own vault (sentence-transformers) | Yes. This sharpens her vault search. |
| Small classifiers (the drift-watch, which tool fits a request) | Yes. |
| 3B and up | Not worth it here. Send it to the Mac. |

So HEARTH on the PC plans the tune, curates the data and keeps the records, and sends the heavy training to the Mac.
The Mac runs its trainer when it's free (the same LAN reach SEASIDE already uses for the Mac's engines), and the
adapter comes back into `tunes/`. When Pandora moves to the Mac, the same code just runs there.
