// From a vault path to the real file under a home's vault/ folder, a name at a time. Each step reads the folder and
// picks the entry whose decoded name (names.mjs) is exactly the vault name, so case and stand-ins are honoured on
// every system. A symbolic link or junction on the way is refused: nothing reached through the vault leaves it.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { decodeName, encodeName, isTemp } from "./names.mjs";

/** The folder's entries as { disk, name }, HEARTH's temporary files left out. Empty when the folder isn't there. */
export async function entries(dir) {
  let list;
  try {
    list = await fs.promises.readdir(dir);
  } catch (err) {
    if (err.code === "ENOENT" || err.code === "ENOTDIR") return [];
    throw err;
  }
  return list.filter((d) => !isTemp(d)).map((disk) => ({ disk, name: decodeName(disk) }));
}

async function refuseLink(file) {
  const st = await fs.promises.lstat(file);
  if (st.isSymbolicLink()) throw new HearthError(403, "That path goes through a link out of the vault; HEARTH doesn't follow it.");
  return st;
}

/**
 * Find a vault path. Answers { file, stat } for an existing path, or null when any part is missing.
 * @param {string} vaultDir the home's vault folder
 * @param {string[]} names the path's names (names.mjs splitVaultPath)
 */
export async function find(vaultDir, names) {
  let file = vaultDir;
  let stat = await refuseLink(file);
  for (const name of names) {
    if (!stat.isDirectory()) return null;
    const hit = (await entries(file)).find((e) => e.name === name);
    if (!hit) return null;
    file = path.join(file, hit.disk);
    stat = await refuseLink(file);
  }
  return { file, stat };
}

/** The disk name for a new entry `name` in `dir`: its stand-in, case-safe when another entry differs only in case. */
async function newDiskName(dir, name) {
  const all = await entries(dir);
  const lower = name.toLowerCase();
  const clash = all.some((e) => e.name.toLowerCase() === lower || e.disk.toLowerCase() === encodeName(name).toLowerCase());
  return encodeName(name, { caseSafe: clash });
}

/**
 * Where a vault path is, or will be: its folders are made as needed. Answers { file, stat|null }.
 * Refuses when a folder on the way is a file, or when the path itself is a folder.
 */
export async function place(vaultDir, names) {
  let dir = vaultDir;
  await fs.promises.mkdir(dir, { recursive: true });
  for (let i = 0; i < names.length; i++) {
    const last = i === names.length - 1;
    const hit = (await entries(dir)).find((e) => e.name === names[i]);
    if (hit) {
      const file = path.join(dir, hit.disk);
      const stat = await refuseLink(file);
      if (last) {
        if (stat.isDirectory()) throw new HearthError(409, `${names.join("/")} is a folder, not a file.`);
        return { file, stat };
      }
      if (!stat.isDirectory()) throw new HearthError(409, `${names.slice(0, i + 1).join("/")} is a file, not a folder.`);
      dir = file;
      continue;
    }
    const file = path.join(dir, await newDiskName(dir, names[i]));
    if (last) return { file, stat: null };
    await fs.promises.mkdir(file);
    dir = file;
  }
  throw new HearthError(400, "Name a file, not the vault's top.");
}
