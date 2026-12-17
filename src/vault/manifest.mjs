// A vault's whole shape in one answer, for a client's first sync: every folder and file under a vault path, by vault
// name, with size and mtime. After that, the client follows the changes (src/events/routes.mjs) from the `seq` it got.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { decodeName, isTemp, joinVaultPath, splitVaultPath } from "./names.mjs";
import { find } from "./resolve.mjs";

export const MANIFEST_MAX = 200000;

export async function manifest(vaultDir, vp = "/") {
  const names = splitVaultPath(vp || "/");
  const hit = await find(vaultDir, names);
  if (!hit || !hit.stat.isDirectory()) throw new HearthError(404, `There's no folder ${joinVaultPath(names)} in this vault.`);
  const files = [];
  const dirs = [];
  const go = async (dir, base) => {
    let list = [];
    try {
      list = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      if (isTemp(e.name) || e.isSymbolicLink()) continue;
      const p = (base === "/" ? "" : base) + "/" + decodeName(e.name);
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        dirs.push(p);
        await go(full, p);
      } else if (e.isFile()) {
        const st = await fs.promises.stat(full).catch(() => null);
        if (st) files.push({ path: p, size: st.size, mtime: st.mtimeMs });
      }
      if (files.length + dirs.length > MANIFEST_MAX) throw new HearthError(413, "This folder holds too much for one manifest: ask for a smaller one.");
    }
  };
  await go(hit.file, joinVaultPath(names));
  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  return { path: joinVaultPath(names), dirs: dirs.sort(), files };
}
