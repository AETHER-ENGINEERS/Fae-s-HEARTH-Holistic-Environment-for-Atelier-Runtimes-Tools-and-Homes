// The backup routes. Import is two steps with the person's yes between them, and only the house owner may do it:
//   POST /hearth/backup/import?home=<id>&pass=…  body: the backup file (plain, gzip or encrypted) → the preview:
//        { id, kind, exportedAt, files, dirs, chats, schedules, records, xdc, traj, keysToHome, keysLeftOut, question }
//        A signed device names the body's SHA-256 in X-Hearth-Body-Sha256. A passphrase travels only privately.
//   POST /hearth/backup/apply  { home?, id, pass? }    replace (full) or merge (config); what was there is kept
//   POST /hearth/backup/undo   { home?, id }           back to before that import
//   GET  /hearth/backup/imports                         this home's imports, newest first
//   POST /hearth/backup/export { home?, kind?: "full" | "config", traj?: true, xdc?: true } → the backup file itself
// Her own keys' places: the house lists more in <root>/.hearth/her-keys.json ({ "<home>": ["/path", …] }).

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { isPrivate } from "../net/hello.mjs";
import { herKeys } from "./secrets.mjs";
import { preview, stageUpload } from "./import.mjs";
import { applyImport, listImports, undoImport } from "./apply.mjs";
import { buildExport } from "./export.mjs";

function hersFor(root, homeId) {
  try {
    return herKeys(JSON.parse(fs.readFileSync(path.join(root, ".hearth", "her-keys.json"), "utf8"))[homeId] || []);
  } catch {
    return herKeys([]);
  }
}
const passOf = (body, way) => {
  const pass = String(body.pass || "");
  if (pass && !isPrivate(way)) throw new HearthError(400, "A passphrase isn't taken over plain HTTP on the network.");
  return pass;
};
const flag = (v, dflt = true) => (v == null || v === "" ? dflt : v !== false && v !== "0" && v !== "false");

export const backupRoutes = {
  "POST /backup/import": {
    owner: true,
    raw: true,
    async run({ req, body, home, root, way, bodyHash }) {
      const { id } = await stageUpload(req, { root, bodyHash });
      return preview(root, id, { pass: passOf(body, way), isHers: hersFor(root, home.id) });
    },
  },
  "POST /backup/apply": {
    owner: true,
    async run({ body, home, root, way, events }) {
      const rec = await applyImport(root, home, String(body.id || ""), { pass: passOf(body, way), isHers: hersFor(root, home.id) });
      events?.resync(home.id); // her clients read everything again
      return rec;
    },
  },
  "POST /backup/undo": {
    owner: true,
    async run({ body, home, root, events }) {
      const rec = await undoImport(root, home, String(body.id || ""), { isHers: hersFor(root, home.id) });
      events?.resync(home.id);
      return rec;
    },
  },
  "GET /backup/imports": { run: ({ home, root }) => ({ imports: listImports(root, home.id) }) },
  "POST /backup/export": {
    run({ body, home, root }) {
      const kind = body.kind === "config" ? "config" : "full";
      const { stream } = buildExport(home, { kind, traj: flag(body.traj), xdc: flag(body.xdc), isHers: hersFor(root, home.id) });
      const day = new Date().toISOString().slice(0, 10);
      return { stream, type: "application/json", filename: `${home.id}-${kind === "full" ? "backup" : "config"}-${day}.json` };
    },
  },
};
