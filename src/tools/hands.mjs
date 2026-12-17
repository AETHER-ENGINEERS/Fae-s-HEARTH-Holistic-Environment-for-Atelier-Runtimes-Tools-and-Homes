// "Her hands": whether a home's devices may use tools that act on the host itself (the shell, starting programs).
// Those run as HEARTH's own account, which can reach every home, so they are off for a home's devices until the house
// owner turns them on, on the host. The house owner always may. Kept in <root>/.hearth/hands.json: { "<home>": true }.
// A home walled off as its own OS account (a later step) can have them on safely.

import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "../vault/fsops.mjs";

export function createHands(root) {
  const file = path.join(root, ".hearth", "hands.json");
  const read = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      return {};
    }
  };
  return {
    /** True when this asker may use a tool that needs hands in this home. */
    may: (who, homeId) => who.kind === "owner" || read()[homeId] === true,
    isOn: (homeId) => read()[homeId] === true,
    async set(homeId, on) {
      await writeAtomic(file, Buffer.from(JSON.stringify({ ...read(), [homeId]: Boolean(on) }, null, 1)));
      return Boolean(on);
    },
  };
}
