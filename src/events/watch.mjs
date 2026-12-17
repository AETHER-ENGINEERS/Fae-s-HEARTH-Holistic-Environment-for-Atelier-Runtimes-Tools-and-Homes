// Watching a home's vault folder, so every change is told: HEARTH's own writes, and anything her shell, her programs or
// a person changes on disk. fs.watch with recursive (Windows, the Mac, and Linux on Node 20+); each change is looked
// at once things settle (a short wait), its disk names turned back into vault names, and emitted on the bus as
//   { type: "vault", path, kind: "write" | "delete" | "dir", size?, mtime? }
// HEARTH's own temporary files are never told. A home is watched only while something listens or keeps a log.

import fs from "node:fs";
import path from "node:path";
import { decodeName, isTemp } from "../vault/names.mjs";

const SETTLE_MS = 120;

export function watchVault(vaultDir, onChange) {
  const waiting = new Map(); // disk relative path → timer
  const look = (rel) => {
    waiting.delete(rel);
    const parts = rel.split(/[\\/]/).filter(Boolean);
    if (!parts.length || parts.some(isTemp)) return;
    const vp = "/" + parts.map(decodeName).join("/");
    let st = null;
    try {
      st = fs.lstatSync(path.join(vaultDir, ...parts));
    } catch {
      /* gone */
    }
    if (st?.isSymbolicLink()) return;
    if (!st) onChange({ type: "vault", path: vp, kind: "delete" });
    else if (st.isDirectory()) onChange({ type: "vault", path: vp, kind: "dir", mtime: st.mtimeMs });
    else onChange({ type: "vault", path: vp, kind: "write", size: st.size, mtime: st.mtimeMs });
  };
  fs.mkdirSync(vaultDir, { recursive: true });
  const w = fs.watch(vaultDir, { recursive: true }, (_type, name) => {
    if (!name) return;
    const rel = String(name);
    clearTimeout(waiting.get(rel));
    waiting.set(rel, setTimeout(() => look(rel), SETTLE_MS));
  });
  w.on("error", () => {});
  return () => {
    for (const t of waiting.values()) clearTimeout(t);
    w.close();
  };
}
