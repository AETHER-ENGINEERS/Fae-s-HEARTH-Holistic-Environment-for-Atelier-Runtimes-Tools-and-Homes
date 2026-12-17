// Bringing a backup in, step one: the file is staged on disk as it uploads (its hash checked against the one the
// request was signed over), then read once to say what it holds. Nothing in the home changes until apply.mjs.
//   <root>/.hearth/staging/<id>.backup   the file      <id>.json   what it holds (the preview), kept a day
// cleanWalk() is the one way a backup is read, here and in apply.mjs: Jade Vault paths moved to Pandora's, the
// person's keys set apart, her own keys' places skipped, and records sorted into db, xdc ("@xdc/…") and traj ("@traj/…").

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { HearthError } from "../http/respond.mjs";
import { openBackup } from "./decode.mjs";
import { readBackup } from "./lines-read.mjs";
import { leaveKeysOut } from "./secrets.mjs";
import { migrateRecord, migrateSettings, pandoraPath } from "./migrate.mjs";

const DAY = 24 * 3600e3;
const stagingDir = (root) => path.join(root, ".hearth", "staging");
const ID = /^[0-9TZ-]+-[0-9a-f]{6}$/;
export const stagedFile = (root, id) => {
  if (!ID.test(String(id))) throw new HearthError(400, "That isn't an import id.");
  return path.join(stagingDir(root), id + ".backup");
};

/** Stream an upload to the staging folder. Answers { id, file, bytes }. A hash that doesn't match is refused. */
export async function stageUpload(req, { root, bodyHash }) {
  const dir = stagingDir(root);
  fs.mkdirSync(dir, { recursive: true });
  for (const n of fs.readdirSync(dir)) if (Date.now() - fs.statSync(path.join(dir, n)).mtimeMs > DAY) fs.rmSync(path.join(dir, n), { force: true });
  const id = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-") + "-" + crypto.randomBytes(3).toString("hex");
  const file = stagedFile(root, id);
  const hash = crypto.createHash("sha256");
  let bytes = 0;
  const out = fs.createWriteStream(file);
  for await (const chunk of req) {
    hash.update(chunk);
    bytes += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  if (bodyHash && hash.digest("hex") !== String(bodyHash).toLowerCase()) {
    fs.rmSync(file, { force: true });
    throw new HearthError(400, "The file that arrived doesn't match the hash it was signed with. Send it again.");
  }
  if (!bytes) throw new HearthError(400, "Send the backup file as the request body.");
  return { id, file, bytes };
}

/** Read a backup once, cleaned. `on`: head(head, keys), dir(vp), file(vp, value), db(k, v), xdc(k, v), traj(run). */
export async function cleanWalk(file, { pass, isHers }, on) {
  const moved = [];
  let leftOut = [];
  let hers = 0;
  await readBackup(openBackup(file, { pass }), {
    async head(h) {
      const s = leaveKeysOut(h.settings);
      const st = leaveKeysOut(h.storage);
      moved.push(...migrateSettings(s.out));
      const keys = h.includesKeys === true ? s.keys : {};
      leftOut = [...(h.includesKeys === true ? [] : Object.keys(s.keys)), ...Object.keys(st.keys).map((k) => "storage:" + k)];
      await on.head({ ...h, settings: s.out, storage: st.out }, keys);
    },
    async dirs(list) {
      for (const d of new Set(list.map(pandoraPath))) if (!isHers(d)) await on.dir(d);
    },
    async file(p, v) {
      const to = pandoraPath(p);
      if (to !== p) moved.push(`import: ${p} → ${to}`);
      if (isHers(to)) return void hers++;
      await on.file(to, v);
    },
    async record(k, v) {
      if (k.startsWith("@traj/")) return on.traj(v);
      if (k.startsWith("@xdc/")) return on.xdc(k.slice(5), v);
      const { out, keys } = leaveKeysOut({ [k]: v });
      if (Object.keys(keys).length) return void leftOut.push("db:" + k);
      if (k in out) await on.db(k, migrateRecord(k, v));
    },
  });
  return { moved, leftOut, hers };
}

/** Step one's answer: what the staged backup holds, in names and counts, never a key. */
export async function preview(root, id, { pass = "", isHers }) {
  const file = stagedFile(root, id);
  if (!fs.existsSync(file)) throw new HearthError(404, "That import is no longer waiting: send the file again.");
  const s = { id, kind: "config", exportedAt: "", files: 0, dirs: 0, chats: 0, schedules: 0, records: 0, traj: 0, xdc: 0, keysToHome: [] };
  const done = await cleanWalk(file, { pass, isHers }, {
    head(h, keys) {
      s.kind = h.kind === "full" ? "full" : "config";
      s.exportedAt = String(h.exportedAt || "");
      s.keysToHome = Object.keys(keys);
    },
    dir: () => void s.dirs++,
    file: () => void s.files++,
    db(k, v) {
      s.records++;
      if (k.startsWith("session:")) s.chats++;
      if (k === "schedules" && Array.isArray(v)) s.schedules = v.length;
    },
    xdc: () => void s.xdc++,
    traj: () => void s.traj++,
  });
  Object.assign(s, { fromJadeVault: done.moved.length > 0, keysLeftOut: done.leftOut, hersLeftAlone: done.hers });
  const day = s.exportedAt.slice(0, 10);
  s.question = s.kind === "full"
    ? `Replace everything in this home (files, chats, schedules, settings, apps) with the backup from ${day}? Trajectories are added to hers.`
    : `Merge config from ${day} (settings, SOUL/AGENTS/SYSTEM, memory, skills)? Her other files and chats stay.`;
  fs.writeFileSync(file.replace(/\.backup$/, ".json"), JSON.stringify(s));
  return s;
}
