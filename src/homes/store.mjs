// A home's Atelier things beside her vault: what a page keeps in its browser, on disk instead.
//   <home>/settings.json   her Atelier settings (never keys: those go to keys/, see backup/secrets.mjs)
//   <home>/storage.json    the page's other saved values (localStorage "jvault:*")
//   <home>/db/             one file per stored record (IndexedDB "jade-vault" kv: chats, schedules, …)
//   <home>/xdc/            one file per webxdc record (IndexedDB "jade-xdc": apps and their updates)
// A record's file is named by a hash of its key and holds { k, v }, so any key is safe on any disk (case included).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { writeAtomic } from "../vault/fsops.mjs";
import { isTemp } from "../vault/names.mjs";

export const SECTIONS = ["db", "xdc"];
const fileOf = (dir, key) => path.join(dir, crypto.createHash("sha256").update(String(key)).digest("hex").slice(0, 40) + ".json");

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") return fallback;
    throw err;
  }
}

export function createStore(homeDir) {
  const dirOf = (section) => {
    if (!SECTIONS.includes(section)) throw new Error(`no record section ${section}`);
    return path.join(homeDir, section);
  };
  const writeJson = async (file, value) => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    await writeAtomic(file, Buffer.from(JSON.stringify(value)));
  };
  return {
    settings: () => readJson(path.join(homeDir, "settings.json"), {}),
    storage: () => readJson(path.join(homeDir, "storage.json"), {}),
    setSettings: (v) => writeJson(path.join(homeDir, "settings.json"), v),
    setStorage: (v) => writeJson(path.join(homeDir, "storage.json"), v),
    get: (section, key) => readJson(fileOf(dirOf(section), key), { v: undefined }).v,
    put: (section, key, value) => writeJson(fileOf(dirOf(section), key), { k: String(key), v: value }),
    /** Every record of a section as [key, value], in key order. */
    async *records(section) {
      const dir = dirOf(section);
      let names = [];
      try {
        names = (await fs.promises.readdir(dir)).filter((n) => n.endsWith(".json") && !isTemp(n));
      } catch (err) {
        if (err.code !== "ENOENT") throw err;
      }
      const keyed = [];
      for (const n of names) {
        const r = readJson(path.join(dir, n), null);
        if (r && typeof r.k === "string") keyed.push([r.k, n]);
      }
      keyed.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      for (const [k, n] of keyed) yield [k, readJson(path.join(dir, n), { v: null }).v];
    },
    /** The person's configured keys, from an import with "include keys": written, merged, never read back out. */
    async addKeys(keys) {
      const file = path.join(homeDir, "keys", "atelier-keys.json");
      const now = readJson(file, {});
      await fs.promises.mkdir(path.dirname(file), { recursive: true });
      await writeAtomic(file, Buffer.from(JSON.stringify({ ...now, ...keys }, null, 1)), { mode: 0o600 });
      return Object.keys(keys);
    },
  };
}
