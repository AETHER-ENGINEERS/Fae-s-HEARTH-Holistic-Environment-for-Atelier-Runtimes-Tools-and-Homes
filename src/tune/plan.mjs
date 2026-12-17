// A tune's plan, written before anything runs (<home>/tunes/<id>/plan.json): which recipe this machine runs for this
// base model, how long, and the exact command. A model this machine can't train is refused in plain words, with
// where it can be trained instead.

import { HearthError } from "../http/respond.mjs";
import { recipesFor } from "./hardware.mjs";
import { mlxArgs } from "./runners/mlx.mjs";
import { peftArgs } from "./runners/peft.mjs";

/**
 * @param {object} o { machine, base, sizeB, examples, epochs?, dataDir, adapterDir }
 * @returns {{ recipe, iters, epochs, runner, args, notes }}
 */
export function makePlan({ machine, base, sizeB, examples, epochs = 2, dataDir, adapterDir }) {
  if (!base) throw new HearthError(400, "Name the base model (a Hugging Face name or a folder), and its size in billions.");
  const size = Number(sizeB);
  if (!(size > 0)) throw new HearthError(400, "Give the base model's size in billions of parameters (sizeB), e.g. 8.");
  const all = recipesFor(machine);
  const recipe = all.find((r) => size > r.sizes[0] && size <= r.sizes[1]);
  if (!recipe) {
    const most = all.length ? Math.max(...all.map((r) => r.sizes[1])) : 0;
    if (machine.appleSilicon) throw new HearthError(400, `This Mac trains up to ${most}B (${machine.memGB} GB); a ${size}B model is too big for it.`);
    throw new HearthError(400, most
      ? `This machine trains up to ${most}B; a ${size}B model goes to the Mac (MLX), which takes up to ~30B 4-bit.`
      : "This machine can't train (no Apple silicon, no NVIDIA card): plan here, and train on the Mac.");
  }
  if (!(examples > 1)) throw new HearthError(400, "There aren't enough of her runs to learn from yet (at least two are needed).");
  const iters = Math.min(20000, Math.max(50, Math.ceil((examples * epochs) / recipe.batch)));
  const notes = [recipe.note];
  if (recipe.runner === "mlx" && recipe.quant === "4bit") notes.push("Use a 4-bit MLX base (an mlx-community …-4bit model): that makes it QLoRA.");
  if (recipe.runner === "peft" && recipe.quant === "fp32") notes.push("Pin a PyTorch build that still includes Pascal (sm_61): the newest wheels don't.");
  const args = recipe.runner === "mlx"
    ? mlxArgs({ base, dataDir, adapterDir, iters, recipe })
    : peftArgs({ base, dataDir, adapterDir, epochs, recipe });
  return { recipe, iters, epochs, runner: recipe.runner, args, notes };
}
