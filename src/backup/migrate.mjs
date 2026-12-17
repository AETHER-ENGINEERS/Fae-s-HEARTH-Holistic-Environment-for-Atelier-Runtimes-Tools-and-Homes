// Moving day, for backups: a Jade Vault backup's /Jade paths become Pandora Dee's before anything is written.
// Harvested from pandora-dee app/modules/migrate.js @ de00390 (pandoraPath, migrateBackup's rules), the pure parts
// only, applied a piece at a time as a backup streams in: /Jade/x → /Pandora/x, and /Jade/Flows/<n>.flow.json →
// /Pandora/Rituals/<n>.ritual.json. Settings that hold such a path follow, as do ritual run records (flowRuns).

export const MIGRATION_LOG = "/Pandora/Logs/migration.log";

/** A vault path, moved from Jade Vault's place to Pandora's (unchanged when it isn't under /Jade). */
export function pandoraPath(p) {
  p = String(p);
  if (p !== "/Jade" && !p.startsWith("/Jade/")) return p;
  let rest = p.slice(5);
  if (rest === "/Flows" || rest.startsWith("/Flows/")) {
    rest = "/Rituals" + rest.slice(6);
    if (rest.endsWith(".flow.json")) rest = rest.slice(0, -".flow.json".length) + ".ritual.json";
  }
  return "/Pandora" + rest;
}

/** Settings that hold a moved path follow it. Answers the log lines. */
export function migrateSettings(settings) {
  const log = [];
  for (const [k, v] of Object.entries(settings || {})) {
    if (typeof v === "string" && pandoraPath(v) !== v) {
      settings[k] = pandoraPath(v);
      log.push(`import: setting ${k} ${v} → ${settings[k]}`);
    }
  }
  return log;
}

/** A stored record, with ritual run paths moved (only flowRuns holds paths). */
export function migrateRecord(key, value) {
  if (key !== "flowRuns" || !Array.isArray(value)) return value;
  return value.map((r) => (r && typeof r.path === "string" && pandoraPath(r.path) !== r.path ? { ...r, path: pandoraPath(r.path) } : r));
}

/** The migration log's lines, stamped as the page stamps them. */
export const stampLines = (lines) => {
  const at = new Date().toISOString().slice(0, 19).replace("T", " ");
  return lines.map((l) => `${at} ${l}\n`).join("");
};
