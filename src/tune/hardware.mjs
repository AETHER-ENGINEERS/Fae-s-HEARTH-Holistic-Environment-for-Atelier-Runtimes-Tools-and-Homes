// What this machine can realistically train (docs/backup-and-tuning.md, "What the house hardware can do"):
//   Apple silicon      MLX (mlx-lm's LoRA). The forge: up to ~30B 4-bit (QLoRA) with 48 GB; 7–9B is the default.
//   NVIDIA, Pascal     (compute 6.x, a GTX 1080 Ti): fp32 LoRA of 0.5–1.5B models only. No bf16, fp16 is very slow,
//                      Unsloth and FlashAttention-2 need newer cards, and bitsandbytes 4-bit isn't to be relied on.
//   NVIDIA, 7.0 and up PEFT LoRA in fp16/bf16, sized by its memory.
//   anything else      planning and datasets only; the training goes to a machine that can.

import os from "node:os";
import { execFileSync } from "node:child_process";

/** This machine: { platform, arch, memGB, appleSilicon, gpus: [{ name, memGB, compute }] }. */
export function describeMachine() {
  const gpus = [];
  try {
    const out = execFileSync("nvidia-smi", ["--query-gpu=name,memory.total,compute_cap", "--format=csv,noheader,nounits"],
      { encoding: "utf8", timeout: 5000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    for (const line of out.trim().split("\n").filter(Boolean)) {
      const [name, mem, cc] = line.split(",").map((s) => s.trim());
      gpus.push({ name, memGB: Math.round(Number(mem) / 1024), compute: Number(cc) || null });
    }
  } catch {
    /* no NVIDIA card, or no driver */
  }
  return {
    platform: process.platform, arch: process.arch, memGB: Math.round(os.totalmem() / 2 ** 30),
    appleSilicon: process.platform === "darwin" && process.arch === "arm64", gpus,
  };
}

/** The recipes this machine can run, smallest first: { sizes: [min, max] in billions, runner, quant, seq, batch, note }. */
export function recipesFor(m) {
  if (m.appleSilicon) {
    const big = m.memGB >= 40;
    return [
      { sizes: [0, 4], runner: "mlx", quant: "bf16", seq: 4096, batch: 2, layers: 16, note: "easy; a fast way to try a recipe" },
      { sizes: [4, 9], runner: "mlx", quant: "4bit", seq: 4096, batch: 1, layers: 16, note: "the default: overnight for a few thousand runs" },
      ...(m.memGB >= 24 ? [{ sizes: [9, 14], runner: "mlx", quant: "4bit", seq: 2048, batch: 1, layers: 16, note: "slower; nothing else heavy"
      }] : []),
      ...(big ? [{ sizes: [14, 34], runner: "mlx", quant: "4bit", seq: 2048, batch: 1, layers: 8, note: "at the edge: the Mac is busy all run" }] : []),
    ];
  }
  const gpu = m.gpus[0];
  if (!gpu) return [];
  if ((gpu.compute || 0) < 7) {
    return [{ sizes: [0, 1.5], runner: "peft", quant: "fp32", seq: 2048, batch: 1, note: "small models only: a draft model, a router, a classifier" }];
  }
  const max = gpu.memGB >= 22 ? 14 : gpu.memGB >= 14 ? 8 : 3;
  return [{ sizes: [0, max], runner: "peft", quant: "bf16", seq: 4096, batch: 1, note: `LoRA up to ~${max}B on ${gpu.memGB} GB` }];
}
