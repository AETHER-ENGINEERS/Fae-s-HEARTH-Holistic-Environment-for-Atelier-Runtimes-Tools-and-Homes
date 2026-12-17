// The vault routes: read, write and list her files on disk, by vault path (/Pandora/SOUL.md).
//   POST /hearth/vault/read  { home?, path, as?: "base64" } → { path, text | base64, size, mtime }
//   POST /hearth/vault/write { home?, path, text | base64, ifMtime? } → { path, size, mtime, created }
//   POST /hearth/vault/list  { home?, path? } → { path, entries: [{ name, dir, size, mtime }] }
// Text is UTF-8 that reads cleanly (the Atelier's own isText rule); anything else travels as base64.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { joinVaultPath, splitVaultPath } from "./names.mjs";
import { entries, find, place } from "./resolve.mjs";
import { writeAtomic } from "./fsops.mjs";

export const READ_LIMIT = 48 * 1024 * 1024;
const decoder = new TextDecoder("utf-8", { fatal: true });

/** The Atelier's rule (extras/02-backup.js isText): valid UTF-8, no control characters in its first 4000 bytes. */
export function isText(bytes) {
  if (bytes.length > 4e6) return false;
  try {
    decoder.decode(bytes);
  } catch {
    return false;
  }
  return !/[\x00-\x08\x0e-\x1f]/.test(Buffer.from(bytes.subarray(0, 4000)).toString("utf8"));
}

function fileNames(body) {
  const names = splitVaultPath(body.path);
  if (!names.length) throw new HearthError(400, "Name a file, not the vault's top.");
  return names;
}

export async function read({ home, body }) {
  const names = fileNames(body);
  const hit = await find(home.vault, names);
  if (!hit) throw new HearthError(404, `There's no ${joinVaultPath(names)} in this vault.`);
  if (hit.stat.isDirectory()) throw new HearthError(400, `${joinVaultPath(names)} is a folder: list it instead.`);
  if (hit.stat.size > READ_LIMIT) throw new HearthError(413, "That file is too big to read in one piece here.");
  const bytes = await fs.promises.readFile(hit.file);
  const out = { path: joinVaultPath(names), size: bytes.length, mtime: hit.stat.mtimeMs };
  if (body.as !== "base64" && isText(bytes)) out.text = bytes.toString("utf8");
  else out.base64 = bytes.toString("base64");
  return out;
}

export async function write({ home, body }) {
  const names = fileNames(body);
  let bytes;
  if (typeof body.text === "string") bytes = Buffer.from(body.text, "utf8");
  else if (typeof body.base64 === "string") bytes = Buffer.from(body.base64, "base64");
  else throw new HearthError(400, "Send the file as text or as base64.");
  const spot = await place(home.vault, names);
  if (spot.stat && body.ifMtime != null && spot.stat.mtimeMs > Number(body.ifMtime)) {
    throw new HearthError(409, `${joinVaultPath(names)} changed since that copy was read. Read it again first.`);
  }
  await writeAtomic(spot.file, bytes);
  const st = await fs.promises.stat(spot.file);
  return { path: joinVaultPath(names), size: st.size, mtime: st.mtimeMs, created: !spot.stat };
}

export async function list({ home, body }) {
  const names = splitVaultPath(body.path || "/");
  const hit = await find(home.vault, names);
  if (!hit) throw new HearthError(404, `There's no ${joinVaultPath(names)} in this vault.`);
  if (!hit.stat.isDirectory()) throw new HearthError(400, `${joinVaultPath(names)} is a file: read it instead.`);
  const out = [];
  for (const e of await entries(hit.file)) {
    const st = await fs.promises.lstat(path.join(hit.file, e.disk)).catch(() => null);
    if (!st || st.isSymbolicLink()) continue;
    out.push({ name: e.name, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtimeMs });
  }
  out.sort((a, b) => (a.dir !== b.dir ? (a.dir ? -1 : 1) : a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { path: joinVaultPath(names), entries: out };
}

/** The vault's rows for the route table (src/hearth.mjs). */
export const vaultRoutes = {
  "POST /vault/read": { run: read },
  "POST /vault/write": { run: write },
  "POST /vault/list": { run: list },
};
