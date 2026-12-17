// HEARTH's one entry: createHearth() gives a request handler that answers everything under its prefix (/hearth).
// SEASIDE mounts it in its server; bin/hearth.mjs runs it on its own. Both are the same code.
//
//   const hearth = createHearth({ root, trust });
//   if (await hearth.handle(req, res)) return;   // true when HEARTH answered
//
// root   the folder of homes (<root>/<home>/vault/…) and HEARTH's own state (<root>/.hearth/)
// trust  (req) → "owner" | null: who the mount vouches for (default: a request on this computer, to a local name)
// modulesDir  where modules are looked for (default: this repo's modules/); more are listed in <root>/.hearth/modules.json.
//             Modules load in the background: `await hearth.ready` to know they are in (handle() waits for it itself).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRouter } from "./http/router.mjs";
import { parseJson, readBody } from "./http/body.mjs";
import { fail, HearthError, send } from "./http/respond.mjs";
import { createDevices } from "./auth/devices.mjs";
import { createNonces, deviceFor } from "./auth/sign.mjs";
import { loopbackOwner, ownerFor } from "./auth/local.mjs";
import { createHomes } from "./homes/registry.mjs";
import { hello, isPrivate, via } from "./net/hello.mjs";
import { vaultRoutes } from "./vault/routes.mjs";
import { loadModules, moduleFolders } from "./modules/loader.mjs";

const REPO_MODULES = fileURLToPath(new URL("../modules/", import.meta.url));

export const VERSION = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

export function createHearth({ root, prefix = "/hearth", trust = loopbackOwner, modulesDir = REPO_MODULES } = {}) {
  if (!root) throw new Error("createHearth needs a root folder for the homes.");
  root = path.resolve(root);
  fs.mkdirSync(path.join(root, ".hearth"), { recursive: true });
  const devices = createDevices(path.join(root, ".hearth", "devices.json"));
  const nonces = createNonces();
  const homes = createHomes(root);

  const modules = { loaded: [], failed: [] };
  const tools = new Map();
  const listModules = () => ({
    modules: modules.loaded.map((m) => ({ name: m.name, routes: Object.keys(m.routes), tools: Object.keys(m.tools) })),
    failed: modules.failed,
  });
  const core = {
    "GET /hello": { open: true, run: ({ way, who }) => hello({ version: VERSION, way, who, homes: homes.list() }) },
    "GET /modules": { home: false, run: listModules },
    ...vaultRoutes,
  };
  let route = createRouter(core);

  // modules: loaded, started, then their routes join the table (src/modules/loader.mjs)
  const ready = (async () => {
    const found = await loadModules(moduleFolders({ modulesDir, listFile: path.join(root, ".hearth", "modules.json") }));
    modules.failed.push(...found.failed);
    const extra = {};
    for (const m of found.loaded) {
      try {
        await m.start?.({ root, homes, log: (...a) => console.log(`[hearth:${m.name}]`, ...a) });
      } catch (err) {
        modules.failed.push({ dir: path.basename(m.dir), error: `start() failed: ${err.message || err}` });
        continue;
      }
      modules.loaded.push(m);
      for (const [key, r] of Object.entries(m.routes)) extra[key] = { ...r, run: (ctx) => r.run({ ...ctx, module: m }) };
      for (const [name, t] of Object.entries(m.tools)) tools.set(name, t);
    }
    route = createRouter({ ...extra, ...core });
    for (const f of modules.failed) console.warn(`[hearth] module ${f.dir} not loaded: ${f.error}`);
  })();

  /** Who is asking: { kind: "owner" }, { kind: "device", device }, or null. */
  async function identify(req, bytes, way) {
    const device = deviceFor({ req, body: bytes, devices, nonces, isPrivate: isPrivate(way) });
    if (device) return { kind: "device", device };
    if (await ownerFor(req, trust)) return { kind: "owner" };
    return null;
  }

  async function handle(req, res) {
    const url = new URL(req.url || "/", "http://hearth");
    if (url.pathname !== prefix && !url.pathname.startsWith(prefix + "/")) return false;
    try {
      await ready;
      const sub = url.pathname.slice(prefix.length) || "/";
      const found = route(req.method, sub);
      if (!found) throw new HearthError(404, `HEARTH has no ${sub}.`);
      if (found === "method") throw new HearthError(405, `${sub} doesn't take ${req.method}.`);
      const bytes = req.method === "GET" || req.method === "HEAD" ? Buffer.alloc(0) : await readBody(req);
      const way = via(req);
      // an open route (hello) answers a client with a bad key too: it is how that client learns it must pair again
      const who = found.open ? await identify(req, bytes, way).catch(() => null) : await identify(req, bytes, way);
      if (!who && !found.open) throw new HearthError(401, "HEARTH lets in its own house and paired devices. Pair this device first.");
      const body = parseJson(bytes);
      const home = found.open || found.home === false ? null : homes.enter(who, body.home);
      send(res, 200, await found.run({ req, body, who, way, home }));
    } catch (err) {
      fail(res, err);
    }
    return true;
  }

  async function close() {
    await ready;
    for (const m of modules.loaded) await Promise.resolve(m.stop?.()).catch(() => {});
  }

  return { handle, ready, devices, homes, tools, modules: listModules, root, prefix, close };
}
