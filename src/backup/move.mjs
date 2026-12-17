// Moving a home's things aside and back without ever deleting: what an import replaces is kept, so it can be undone.
// Harvested from pandora-dee host/backup.cjs @ de00390 (moveAside, moveInto, moveChildrenExcept, holdsHers), with
// vault names read through HEARTH's stand-ins, so her own keys' places are recognised by their real names.

import fs from "node:fs";
import path from "node:path";
import { decodeName, isTemp } from "../vault/names.mjs";

/** Move a file or folder; across drives, copy then remove. */
export function moveAside(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.renameSync(from, to);
  } catch (err) {
    if (err.code !== "EXDEV") throw err;
    fs.cpSync(from, to, { recursive: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/** Into a place that may already be there: folders merge, and a file never lands on another (it gets " (2)"). */
export function moveInto(from, to) {
  if (fs.existsSync(to) && fs.statSync(to).isDirectory() && fs.statSync(from).isDirectory()) {
    for (const name of fs.readdirSync(from)) moveInto(path.join(from, name), path.join(to, name));
    try {
      fs.rmdirSync(from);
    } catch {
      /* something stayed: kept */
    }
    return;
  }
  let dest = to;
  for (let i = 2; fs.existsSync(dest); i++) dest = `${to} (${i})`;
  moveAside(from, dest);
}

function holdsHers(dir, vp, isHers) {
  let list;
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  return list.some((e) => {
    const v = vp + "/" + decodeName(e.name);
    return isHers(v) || (e.isDirectory() && !e.isSymbolicLink() && holdsHers(path.join(dir, e.name), v, isHers));
  });
}

/** Move a vault folder's contents elsewhere, except her own keys' places, which stay (with the folders holding them). */
export function moveVaultExcept(fromDir, toDir, isHers, vpBase = "") {
  let n = 0;
  fs.mkdirSync(toDir, { recursive: true });
  const list = fs.existsSync(fromDir) ? fs.readdirSync(fromDir, { withFileTypes: true }) : [];
  for (const e of list) {
    if (isTemp(e.name)) continue;
    const vp = vpBase + "/" + decodeName(e.name);
    const full = path.join(fromDir, e.name);
    if (isHers(vp)) continue;
    if (e.isDirectory() && !e.isSymbolicLink() && holdsHers(full, vp, isHers)) {
      n += moveVaultExcept(full, path.join(toDir, e.name), isHers, vp);
      continue;
    }
    moveInto(full, path.join(toDir, e.name));
    n++;
  }
  return n;
}

/** Move every entry of a folder into another (merging). */
export function moveAll(fromDir, toDir) {
  if (!fs.existsSync(fromDir)) return 0;
  fs.mkdirSync(toDir, { recursive: true });
  let n = 0;
  for (const name of fs.readdirSync(fromDir)) {
    moveInto(path.join(fromDir, name), path.join(toDir, name));
    n++;
  }
  return n;
}
