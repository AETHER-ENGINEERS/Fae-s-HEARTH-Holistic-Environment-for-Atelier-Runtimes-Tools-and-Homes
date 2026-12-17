// Writing many vault files into a fresh folder at once (a backup coming in): the same names and stand-ins as
// resolve.mjs place(), with each folder's entries remembered instead of read again for every file.

import fs from "node:fs";
import path from "node:path";
import { encodeName, splitVaultPath } from "./names.mjs";
import { writeAtomic } from "./fsops.mjs";

/** A placer for an empty (or new) vault folder: write(vaultPath, bytes), mkdir(vaultPath). */
export function createPlacer(vaultDir) {
  const dirs = new Map(); // disk folder → { byName: Map(vault name → disk name), lower: Set(lower-case disk names) }
  const known = (dir) => {
    if (!dirs.has(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      dirs.set(dir, { byName: new Map(), lower: new Set() });
    }
    return dirs.get(dir);
  };
  const child = (dir, name, isDir) => {
    const k = known(dir);
    let disk = k.byName.get(name);
    if (!disk) {
      const plain = encodeName(name);
      const clash = [...k.byName.keys()].some((n) => n.toLowerCase() === name.toLowerCase()) || k.lower.has(plain.toLowerCase());
      disk = clash ? encodeName(name, { caseSafe: true }) : plain;
      k.byName.set(name, disk);
      k.lower.add(disk.toLowerCase());
      if (isDir) fs.mkdirSync(path.join(dir, disk), { recursive: true });
    }
    return path.join(dir, disk);
  };
  const folderOf = (names) => names.reduce((dir, n) => child(dir, n, true), vaultDir);

  return {
    mkdir(vp) {
      folderOf(splitVaultPath(vp));
    },
    async write(vp, bytes) {
      const names = splitVaultPath(vp);
      if (!names.length) throw new Error("a file needs a name");
      const file = child(folderOf(names.slice(0, -1)), names.at(-1), false);
      await writeAtomic(file, bytes);
    },
  };
}
