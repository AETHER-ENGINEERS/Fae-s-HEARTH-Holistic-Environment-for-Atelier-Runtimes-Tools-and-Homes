// The PEFT runner (NVIDIA): src/tune/runners/peft_train.py, in a Python environment with torch, transformers, peft
// (the setup wizard pins a PyTorch build that still includes Pascal for a GTX 10-series card). It trains a LoRA in
// fp32 on Pascal, or bf16/fp16 on newer cards, and writes the adapter to adapterDir.

import { fileURLToPath } from "node:url";

export const PEFT_SCRIPT = fileURLToPath(new URL("./peft_train.py", import.meta.url));

/** The arguments after the Python executable. */
export function peftArgs({ base, dataDir, adapterDir, epochs, recipe }) {
  return [
    PEFT_SCRIPT, "--model", String(base), "--data", dataDir, "--out", adapterDir, "--seq", String(recipe.seq),
    "--epochs", String(epochs), "--batch", String(recipe.batch), "--precision", recipe.quant,
  ];
}
