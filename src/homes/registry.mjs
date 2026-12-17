// Homes: one folder per resident under HEARTH's root (<root>/<home>/vault/ and, later, her chats, trajectories and
// tunes beside it). The walls: a device belongs to one home and can never name another; the house owner may name any.
// A home is made on purpose (`hearth home add <id>`), never by a request that names one that isn't there.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export function createHomes(root) {
  const dirOf = (id) => path.join(root, id);
  const exists = (id) => ID.test(id) && fs.existsSync(path.join(dirOf(id), "vault"));

  return {
    /** Every home's id, sorted. */
    list() {
      let names = [];
      try {
        names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
      return names.filter(exists).sort();
    },
    /** Make a home (its vault folder). Answers its folder. */
    async add(id) {
      if (!ID.test(String(id || ""))) throw new HearthError(400, "A home's id is letters, digits, - and _, up to 64, starting with a letter or digit.");
      await fs.promises.mkdir(path.join(dirOf(id), "vault"), { recursive: true });
      return dirOf(id);
    },
    exists,
    /**
     * The home a request may use. `who` is { kind: "owner" } or { kind: "device", device }; `asked` is the body's home.
     * Answers { id, dir, vault }.
     */
    enter(who, asked) {
      let id = asked == null || asked === "" ? null : String(asked);
      if (who.kind === "device") {
        if (id && id !== who.device.home) throw new HearthError(403, "This device belongs to another home.");
        id = who.device.home;
      } else if (!id) {
        const all = this.list();
        if (all.length > 1) throw new HearthError(400, "Name a home: " + all.join(", ") + ".");
        if (!all.length) throw new HearthError(404, "There are no homes yet: `hearth home add <id>`.");
        id = all[0];
      }
      if (!exists(id)) throw new HearthError(404, `There's no home called ${id} here.`);
      return { id, dir: dirOf(id), vault: path.join(dirOf(id), "vault") };
    },
  };
}
