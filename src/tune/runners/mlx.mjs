// The MLX runner (Apple silicon): mlx-lm's LoRA trainer, in the Python environment the setup wizard makes on the Mac
// (pip install mlx-lm). It reads train.jsonl / valid.jsonl with { messages, tools } (chat format) and writes the
// adapter to adapterDir. Afterwards the adapter is served by `mlx_lm.server --adapter-path`, fused (`mlx_lm.fuse`), or
// given to Ollama with an ADAPTER line, for architectures Ollama takes adapters for.

/** The arguments after the Python executable. */
export function mlxArgs({ base, dataDir, adapterDir, iters, recipe }) {
  return [
    "-m", "mlx_lm.lora", "--model", String(base), "--train", "--data", dataDir, "--adapter-path", adapterDir,
    "--iters", String(iters), "--batch-size", String(recipe.batch), "--max-seq-length", String(recipe.seq),
    "--num-layers", String(recipe.layers || 16), "--steps-per-eval", "100", "--save-every", "100",
    ...(recipe.quant === "4bit" ? ["--grad-checkpoint"] : []),
  ];
}

/** The latest validation loss in a run's log ("Iter 200: Val loss 1.234, ..."), or null. */
export function lastValLoss(log) {
  const all = [...String(log).matchAll(/Val loss ([0-9.]+)/g)];
  return all.length ? Number(all.at(-1)[1]) : null;
}
