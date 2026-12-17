// Modules: the extension point, so a fork's own features live in their own folders and syncing with upstream never
// collides (docs/forks.md). A module is a folder with module.mjs, whose default export (or named exports) is:
//   name     its id: lower-case letters, digits and "-"; its routes sit under /hearth/<name>/…
//   routes   { "METHOD /path": { run(ctx), home?: false } }, run as core routes are, with ctx.module added.
//            Every module route needs a trusted asker (no open routes), and a home unless `home: false`.
//   tools    { <tool>: { description, run(args, ctx) } }, listed as "<name>.<tool>" for tool calls
//   start    async ({ root, homes, log }) once loaded;  stop  async () when HEARTH closes
// Where they come from: every folder under the repo's modules/ that has module.mjs, then each folder listed in
// <root>/.hearth/modules.json ({ "modules": ["<folder>", …] }). A module that fails to load is skipped and reported.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const NAME = /^[a-z][a-z0-9-]{0,31}$/;
/** First path names the core keeps for itself, now or in its design (docs/DESIGN.md §9). */
export const RESERVED = new Set(["hello", "modules", "vault", "backup", "traj", "tune", "tool", "tools", "mcp", "events",
  "pair", "devices", "homes", "ca.crt", "state", "loop", "schedule", "journal", "bridges", "web", "models"]);

/** Module folders: those under `modulesDir` with a module.mjs, then those listed in `listFile`. */
export function moduleFolders({ modulesDir, listFile }) {
  const out = [];
  if (modulesDir && fs.existsSync(modulesDir)) {
    for (const d of fs.readdirSync(modulesDir, { withFileTypes: true })) {
      if (d.isDirectory() && fs.existsSync(path.join(modulesDir, d.name, "module.mjs"))) out.push(path.join(modulesDir, d.name));
    }
  }
  if (listFile && fs.existsSync(listFile)) {
    const listed = JSON.parse(fs.readFileSync(listFile, "utf8")).modules;
    if (Array.isArray(listed)) for (const f of listed) out.push(path.resolve(path.dirname(listFile), String(f)));
  }
  return out.sort((a, b) => (a < b ? -1 : 1)).filter((f, i, all) => all.indexOf(f) === i);
}

function check(mod, dir, taken) {
  const m = mod.default && typeof mod.default === "object" ? mod.default : mod;
  if (!NAME.test(String(m.name || ""))) throw new Error(`its name should be lower-case letters, digits and -, got "${m.name}"`);
  if (RESERVED.has(m.name)) throw new Error(`"${m.name}" is a name HEARTH's core keeps for itself`);
  if (taken.has(m.name)) throw new Error(`another module is already called "${m.name}"`);
  const routes = {};
  for (const [key, r] of Object.entries(m.routes || {})) {
    const [method, sub] = key.split(" ");
    if (!/^(GET|POST|PUT|DELETE)$/.test(method) || !sub?.startsWith("/")) throw new Error(`route "${key}" should be "METHOD /path"`);
    if (typeof r?.run !== "function") throw new Error(`route "${key}" has no run()`);
    if (r.open) throw new Error(`route "${key}" asks to be open; module routes always need a trusted asker`);
    routes[`${method} /${m.name}${sub === "/" ? "" : sub}`] = { home: r.home, run: r.run };
  }
  const tools = {};
  for (const [t, def] of Object.entries(m.tools || {})) {
    if (typeof def?.run !== "function") throw new Error(`tool "${t}" has no run()`);
    tools[`${m.name}.${t}`] = { description: String(def.description || ""), run: def.run };
  }
  return { name: m.name, dir, routes, tools, start: m.start, stop: m.stop };
}

/** Load every module folder. Answers { loaded: [module], failed: [{ dir, error }] }. */
export async function loadModules(folders) {
  const loaded = [];
  const failed = [];
  const taken = new Set();
  for (const dir of folders) {
    try {
      const mod = await import(pathToFileURL(path.join(dir, "module.mjs")).href);
      const m = check(mod, dir, taken);
      taken.add(m.name);
      loaded.push(m);
    } catch (err) {
      failed.push({ dir: path.basename(dir), error: String(err.message || err) });
    }
  }
  return { loaded, failed };
}
