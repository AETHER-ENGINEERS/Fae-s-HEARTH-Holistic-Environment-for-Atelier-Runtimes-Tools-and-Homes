// Bringing a backup in, step two (after the person's yes), and the way back. Harvested in spirit from pandora-dee
// host/backup.cjs @ de00390 createImports(): a full import replaces the home's things, a config import merges, and
// what was there is kept in <root>/.hearth/imports/<id>/before/, never deleted, so an import can be undone.
//   - A full import is written to <id>/incoming/ first, then swapped in, so a failure halfway leaves the home as it was.
//   - Trajectories are only ever added (by id), in both kinds, and an undo leaves them: they are hers.
//   - Her own keys' places in the vault stay where they are through all of it; the person's keys go to keys/.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { createStore } from "../homes/store.mjs";
import { createTrajStore } from "../traj/store.mjs";
import { createPlacer } from "../vault/bulk.mjs";
import { place } from "../vault/resolve.mjs";
import { encodeName, splitVaultPath } from "../vault/names.mjs";
import { writeAtomic } from "../vault/fsops.mjs";
import { cleanWalk, stagedFile } from "./import.mjs";
import { moveAll, moveAside, moveVaultExcept } from "./move.mjs";
import { MIGRATION_LOG, stampLines } from "./migrate.mjs";

const SIDE = ["settings.json", "storage.json", "db", "xdc"]; // a home's things a full import replaces, beside the vault
const boxOf = (root, id) => path.join(root, ".hearth", "imports", id);
const recFile = (root, id) => path.join(boxOf(root, id), "record.json");
// where a replaced file is kept: case-safe stand-ins, so two names that differ in case never share a place
const keepNames = (vp) => splitVaultPath(vp).map((n) => encodeName(n, { caseSafe: true }));
const toBytes = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(typeof v === "string" ? v : JSON.stringify(v), "utf8"));

/** Every import into `homeId`, newest first. */
export function listImports(root, homeId) {
  const dir = path.join(root, ".hearth", "imports");
  const ids = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  return ids.map((id) => {
    try {
      return JSON.parse(fs.readFileSync(recFile(root, id), "utf8"));
    } catch {
      return null;
    }
  }).filter((r) => r && r.home === homeId).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

async function appendLog(vaultDir, lines) {
  if (!lines.length) return;
  const spot = await place(vaultDir, splitVaultPath(MIGRATION_LOG));
  const prev = spot.stat ? fs.readFileSync(spot.file) : Buffer.alloc(0);
  await writeAtomic(spot.file, Buffer.concat([prev, Buffer.from(stampLines(lines))]));
}

export async function applyImport(root, home, id, { pass = "", by = "owner", isHers }) {
  const file = stagedFile(root, id);
  if (!fs.existsSync(file)) throw new HearthError(404, "That import is no longer waiting: send the file again.");
  const box = boxOf(root, id);
  if (fs.existsSync(recFile(root, id))) throw new HearthError(409, "That import was already applied.");
  const before = path.join(box, "before");
  const traj = createTrajStore(home.dir);
  const rec = { id, home: home.id, at: new Date().toISOString(), by, kind: "config", written: 0, records: 0, xdc: 0, trajAdded: 0,
    keysSet: [], added: [], replaced: [], undone: null };
  let kind = "config";
  let keys = {};
  let head = null;
  const incoming = path.join(box, "incoming");
  const placer = createPlacer(path.join(incoming, "vault"));
  const inStore = createStore(incoming);
  const live = createStore(home.dir);

  const done = await cleanWalk(file, { pass, isHers }, {
    head(h, k) {
      head = h;
      keys = k;
      kind = rec.kind = h.kind === "full" ? "full" : "config";
    },
    dir: (d) => (kind === "full" ? placer.mkdir(d) : undefined),
    async file(vp, v) {
      if (kind === "full") await placer.write(vp, toBytes(v));
      else {
        const spot = await place(home.vault, splitVaultPath(vp));
        if (spot.stat) {
          const keep = path.join(before, "vault", ...keepNames(vp));
          fs.mkdirSync(path.dirname(keep), { recursive: true });
          fs.copyFileSync(spot.file, keep);
          rec.replaced.push(vp);
        } else rec.added.push(vp);
        await writeAtomic(spot.file, toBytes(v));
      }
      rec.written++;
    },
    db: (k, v) => (kind === "full" ? (rec.records++, inStore.put("db", k, v)) : undefined),
    xdc: (k, v) => (kind === "full" ? (rec.xdc++, inStore.put("xdc", k, v)) : undefined),
    traj: async (run) => ((await traj.put(run)) === "added" ? rec.trajAdded++ : 0),
  });

  if (kind === "full") {
    await inStore.setSettings(head.settings || {});
    await inStore.setStorage(head.storage || {});
    for (const n of SIDE) if (fs.existsSync(path.join(home.dir, n))) moveAside(path.join(home.dir, n), path.join(before, n));
    rec.keptAside = moveVaultExcept(home.vault, path.join(before, "vault"), isHers);
    for (const n of SIDE) if (fs.existsSync(path.join(incoming, n))) moveAside(path.join(incoming, n), path.join(home.dir, n));
    moveAll(path.join(incoming, "vault"), home.vault);
    fs.rmSync(incoming, { recursive: true, force: true });
  } else {
    fs.mkdirSync(before, { recursive: true });
    for (const n of ["settings.json", "storage.json"]) if (fs.existsSync(path.join(home.dir, n))) fs.copyFileSync(path.join(home.dir, n), path.join(before, n));
    await live.setSettings({ ...live.settings(), ...(head.settings || {}) });
    await live.setStorage({ ...live.storage(), ...(head.storage || {}) });
  }
  await appendLog(home.vault, done.moved);
  if (Object.keys(keys).length) rec.keysSet = await live.addKeys(keys);
  Object.assign(rec, { keysLeftOut: done.leftOut, hersLeftAlone: done.hers });
  fs.mkdirSync(box, { recursive: true });
  fs.writeFileSync(recFile(root, id), JSON.stringify(rec, null, 1));
  fs.rmSync(file, { force: true });
  fs.rmSync(file.replace(/\.backup$/, ".json"), { force: true });
  return rec;
}

/** Back to how the home was before an import (the latest one not yet undone). What it brought is kept in <id>/undone/. */
export async function undoImport(root, home, id, { by = "owner", isHers }) {
  const all = listImports(root, home.id);
  const rec = all.find((r) => r.id === id);
  if (!rec) throw new HearthError(404, "No import with that id in this home.");
  if (rec.undone) throw new HearthError(409, "That import was already undone.");
  if (all.some((r) => !r.undone && String(r.at) > String(rec.at))) throw new HearthError(409, "A later import came after this one: undo that one first.");
  const before = path.join(boxOf(root, id), "before");
  const undone = path.join(boxOf(root, id), "undone");
  if (rec.kind === "full") {
    for (const n of SIDE) if (fs.existsSync(path.join(home.dir, n))) moveAside(path.join(home.dir, n), path.join(undone, n));
    moveVaultExcept(home.vault, path.join(undone, "vault"), isHers);
    for (const n of SIDE) if (fs.existsSync(path.join(before, n))) moveAside(path.join(before, n), path.join(home.dir, n));
    moveAll(path.join(before, "vault"), home.vault);
  } else {
    for (const vp of rec.added) {
      const spot = await place(home.vault, splitVaultPath(vp));
      if (spot.stat) moveAside(spot.file, path.join(undone, "vault", ...keepNames(vp)));
    }
    for (const vp of rec.replaced) {
      const spot = await place(home.vault, splitVaultPath(vp));
      await writeAtomic(spot.file, fs.readFileSync(path.join(before, "vault", ...keepNames(vp))));
    }
    for (const n of ["settings.json", "storage.json"]) if (fs.existsSync(path.join(before, n))) fs.copyFileSync(path.join(before, n), path.join(home.dir, n));
  }
  rec.undone = { at: new Date().toISOString(), by };
  fs.writeFileSync(recFile(root, id), JSON.stringify(rec, null, 1));
  return rec;
}
