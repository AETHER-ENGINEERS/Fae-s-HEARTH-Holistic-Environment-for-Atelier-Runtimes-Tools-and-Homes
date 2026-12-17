// The vault's other changes, so a client (her Atelier syncing, a window, a tool) can do all it does locally:
//   POST /hearth/vault/mkdir  { home?, path }        a folder, and any folders above it
//   POST /hearth/vault/move   { home?, from, to }    a file or folder, to a place that isn't taken
//   POST /hearth/vault/delete { home?, path }        to the home's trash/<when>/…, never gone: her things are kept
// Her own keys' places (backup/secrets.mjs, and the house's list) are never moved or deleted this way.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { HearthError } from "../http/respond.mjs";
import { encodeName, joinVaultPath, splitVaultPath } from "./names.mjs";
import { find, place } from "./resolve.mjs";
import { renameRetry } from "./fsops.mjs";
import { herKeys } from "../backup/secrets.mjs";

function guard(root, home, names) {
  if (!names.length) throw new HearthError(400, "Name something in the vault, not the vault's top.");
  let listed = [];
  try {
    listed = JSON.parse(fs.readFileSync(path.join(root, ".hearth", "her-keys.json"), "utf8"))[home.id] || [];
  } catch {
    /* none listed */
  }
  if (herKeys(listed)(joinVaultPath(names))) throw new HearthError(403, "That is one of her own keys' places: HEARTH leaves it where it is.");
}

export async function mkdir({ home, body }) {
  const names = splitVaultPath(body.path);
  if (!names.length) return { path: "/", created: false };
  const hit = await find(home.vault, names);
  if (hit) {
    if (!hit.stat.isDirectory()) throw new HearthError(409, `${joinVaultPath(names)} is a file.`);
    return { path: joinVaultPath(names), created: false };
  }
  const spot = await place(home.vault, [...names, ".keep"]); // makes every folder on the way
  return { path: joinVaultPath(names), created: Boolean(spot) };
}

export async function move({ home, body, root }) {
  const from = splitVaultPath(body.from);
  const to = splitVaultPath(body.to);
  guard(root, home, from);
  guard(root, home, to);
  const hit = await find(home.vault, from);
  if (!hit) throw new HearthError(404, `There's no ${joinVaultPath(from)} in this vault.`);
  if (joinVaultPath(to).startsWith(joinVaultPath(from) + "/")) throw new HearthError(400, "A folder can't move into itself.");
  if (await find(home.vault, to)) throw new HearthError(409, `${joinVaultPath(to)} is already there.`);
  const dest = await place(home.vault, to); // its folders made, and a stand-in that never lands on a case twin
  await renameRetry(hit.file, dest.file);
  return { from: joinVaultPath(from), to: joinVaultPath(to) };
}

export async function remove({ home, body, root }) {
  const names = splitVaultPath(body.path);
  guard(root, home, names);
  const hit = await find(home.vault, names);
  if (!hit) throw new HearthError(404, `There's no ${joinVaultPath(names)} in this vault.`);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-") + "-" + crypto.randomBytes(2).toString("hex");
  const dest = path.join(home.dir, "trash", stamp, ...names.map((n) => encodeName(n, { caseSafe: true })));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  await renameRetry(hit.file, dest);
  return { path: joinVaultPath(names), trashed: true };
}

export const changeRoutes = {
  "POST /vault/mkdir": { run: mkdir },
  "POST /vault/move": { run: move },
  "POST /vault/delete": { run: remove },
};
