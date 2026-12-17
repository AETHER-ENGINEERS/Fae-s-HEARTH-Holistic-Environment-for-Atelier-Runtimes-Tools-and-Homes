#!/usr/bin/env node
// HEARTH on its own: the same handler SEASIDE mounts, in a plain Node server.
//   hearth serve [--root <folder>] [--port 8750] [--lan] [--https-port 8751]   loopback only unless --lan
//   hearth tls make [--names a.lan,b.local] [--new-ca]     the house certificate (docs/network.md, way B)
//   hearth home add <id> [--root <folder>]
//   hearth device add <name> --home <id> [--root <folder>]  shows the device's key once
//   hearth device list | device remove <id> [--root <folder>]
// The root is --root, else HEARTH_ROOT, else ./hearth-homes.

import http from "node:http";
import https from "node:https";
import path from "node:path";
import { createHearth, VERSION } from "../src/hearth.mjs";
import { houseTls, makeHouseTls } from "../src/net/ca.mjs";

function options(argv) {
  const words = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) words.push(a);
    else if (a === "--lan") flags.lan = true;
    else if (a === "--new-ca") flags.newCa = true;
    else flags[a.slice(2)] = argv[++i];
  }
  return { words, flags };
}

const out = (line) => process.stdout.write(line + "\n");

async function main(argv) {
  const { words, flags } = options(argv);
  const root = path.resolve(flags.root || process.env.HEARTH_ROOT || "hearth-homes");
  const hearth = createHearth({ root });
  const [cmd, sub, arg] = words;

  if (cmd === "serve") {
    const port = Number(flags.port || process.env.HEARTH_PORT || 8750);
    const host = flags.lan ? "0.0.0.0" : "127.0.0.1";
    const server = http.createServer(async (req, res) => {
      if (await hearth.handle(req, res)) return;
      res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "HEARTH lives under /hearth/." }));
    });
    const shown = host === "0.0.0.0" ? "<this computer>" : host;
    server.listen(port, host, () => out(`HEARTH ${VERSION} on http://${shown}:${port}/hearth/hello · homes in ${root}`));
    if (flags["https-port"]) {
      const tls = houseTls(root);
      if (!tls) throw new Error("No house certificate yet: run `hearth tls make` first.");
      const secure = https.createServer(tls, server.listeners("request")[0]);
      const sp = Number(flags["https-port"]);
      secure.listen(sp, host, () => out(`HEARTH ${VERSION} also on https://${shown}:${sp}/hearth/hello (house certificate)`));
    }
    return;
  }
  if (cmd === "tls" && sub === "make") {
    const names = String(flags.names || "").split(",").filter(Boolean);
    const r = makeHouseTls(root, { names, newCa: Boolean(flags.newCa) });
    out(`${r.caMade ? "A new house CA, and a" : "A"} certificate for ${[...r.names, ...r.ips].join(", ")} (825 days).`);
    out(`Each device installs the house CA once: ${r.files.ca}, or GET /hearth/ca.crt from the device.`);
    return;
  }
  if (cmd === "home" && sub === "add" && arg) return out(`Home ${arg} is ready: ${await hearth.homes.add(arg)}`);
  if (cmd === "device" && sub === "add" && arg) {
    if (!flags.home || !hearth.homes.exists(flags.home)) throw new Error("Name an existing home with --home <id> (see `hearth home add`).");
    const d = await hearth.devices.add(arg, flags.home);
    out(`Device ${d.name} (${d.id}) belongs to home ${d.home}.`);
    out(`Its key, shown this once: ${d.id}.${d.secret}`);
    return;
  }
  if (cmd === "device" && sub === "list") {
    for (const d of hearth.devices.list()) out(`${d.id}  ${d.home}  ${d.name}  (added ${d.added})`);
    return;
  }
  if (cmd === "device" && sub === "remove" && arg) return out((await hearth.devices.remove(arg)) ? "Removed." : "No such device.");
  out("hearth serve | tls make | home add <id> | device add <name> --home <id> | device list | device remove <id>   [--root <folder>]");
  process.exitCode = cmd ? 1 : 0;
}

main(process.argv.slice(2)).catch((err) => {
  process.stderr.write(`hearth: ${err.message}\n`);
  process.exitCode = 1;
});
