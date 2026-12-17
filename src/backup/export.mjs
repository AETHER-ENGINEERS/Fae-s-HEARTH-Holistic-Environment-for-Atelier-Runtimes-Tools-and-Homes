// A home as the Atelier's own backup file, so the HTML and APK versions import it with their Import button, and HEARTH
// imports it back the same: parity is a round trip (docs/backup-and-tuning.md).
//   kind "full"    settings, storage, every vault file and folder, every stored record; then, with their toggles on,
//                  webxdc records ("@xdc/<key>") and trajectories ("@traj/<id>"), inside "db" so every Atelier opens it
//   kind "config"  settings, storage, and the config files only (as the page's isConfigPath)
// The person's keys are never written out (includesKeys: false); her own keys' places are never read.

import fs from "node:fs";
import path from "node:path";
import { createStore } from "../homes/store.mjs";
import { createTrajStore } from "../traj/store.mjs";
import { decodeName, isTemp } from "../vault/names.mjs";
import { writeBackup } from "./lines-write.mjs";

/** As the page's isConfigPath (app/modules/extras/02-backup.js). */
export const isConfigPath = (p) =>
  /^\/(pandora|jade)\/(soul|system|agents|memory|heartbeat|curiosity)\.md$/i.test(p) || /^\/(pandora|jade)\/mcp\.json$/i.test(p) ||
  /^\/(pandora|jade)\/skills\//i.test(p) || /^\/agents\.md$/i.test(p);

/** Every vault folder and file under `vaultDir` by vault path, her keys' places and links left out. */
function walk(vaultDir, isHers) {
  const files = [];
  const dirs = [];
  const go = (dir, base) => {
    let list = [];
    try {
      list = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      if (isTemp(e.name) || e.isSymbolicLink()) continue;
      const vp = base + "/" + decodeName(e.name);
      if (isHers(vp)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        dirs.push(vp);
        go(full, vp);
      } else if (e.isFile()) files.push([vp, full]);
    }
  };
  go(vaultDir, "");
  files.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return { files, dirs };
}

/** The backup file, as pieces. Answers { stream, stats } (stats fill in as the stream is read). */
export function buildExport(home, { kind = "full", traj = true, xdc = true, isHers = () => false } = {}) {
  const store = createStore(home.dir);
  const full = kind === "full";
  const stats = { files: 0, records: 0, xdc: 0, traj: 0 };
  const head = {
    app: "jade-vault", format: 1, kind: full ? "full" : "config", exportedAt: new Date().toISOString(), includesKeys: false,
    from: "hearth", sections: { traj: full && traj, xdc: full && xdc }, settings: store.settings(), storage: store.storage(),
  };
  const w = walk(home.vault, isHers);
  async function* files() {
    for (const [vp, file] of w.files) {
      if (!full && !isConfigPath(vp)) continue;
      stats.files++;
      yield [vp, await fs.promises.readFile(file)];
    }
  }
  async function* records() {
    for await (const r of store.records("db")) yield (stats.records++, r);
    if (xdc) for await (const [k, v] of store.records("xdc")) yield (stats.xdc++, ["@xdc/" + k, v]);
    if (traj) for await (const run of createTrajStore(home.dir).all()) yield (stats.traj++, ["@traj/" + run.id, run]);
  }
  const stream = writeBackup({ head, dirs: full ? w.dirs : [], files: files(), records: full ? records() : null });
  return { stream, stats };
}
