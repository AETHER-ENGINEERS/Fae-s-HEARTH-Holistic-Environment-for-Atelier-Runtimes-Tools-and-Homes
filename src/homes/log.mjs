// What was done in each home, one JSON line per event, in <root>/.hearth/log/<home>.jsonl: tool calls, refusals,
// imports. Never bodies, outputs or keys: a command is kept to its first 500 characters, and nothing it printed.

import fs from "node:fs";
import path from "node:path";

export function createLog(root) {
  const dir = path.join(root, ".hearth", "log");
  return {
    /** Add an event for a home. Never throws: a full disk mustn't stop her work. */
    add(homeId, event) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, `${homeId}.jsonl`), JSON.stringify({ at: new Date().toISOString(), ...event }) + "\n");
      } catch {
        /* kept going */
      }
    },
    /** The last `n` events of a home, newest last. */
    tail(homeId, n = 100) {
      try {
        return fs.readFileSync(path.join(dir, `${homeId}.jsonl`), "utf8").trim().split("\n").slice(-n).map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
  };
}
