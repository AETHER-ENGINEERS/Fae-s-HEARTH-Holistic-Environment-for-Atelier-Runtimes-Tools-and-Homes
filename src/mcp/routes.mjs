// MCP servers shared through HEARTH: any MCP client adds http(s)://<seaside or hearth>/hearth/mcp/<server> as a tool
// server (with its device key, or as the house owner), and every client sees the same tools.
//   GET    /hearth/mcp            → { servers: [{ name, from: "house" | "home", hands }] }
//   POST   /hearth/mcp/<server>   MCP streamable HTTP (bridge.mjs)
//   GET    /hearth/mcp/<server>   405: no server-to-client stream yet        DELETE: ends a client's session (204)
// Where servers come from (stdio servers: a command HEARTH starts):
//   the house's  <root>/.hearth/mcp.json  { "mcpServers": { "<name>": { command, args, env, cwd, timeout } } }
//                set up by the house owner, shared with everyone HEARTH lets in, one process for the whole house
//   her home's   /Pandora/mcp.json in her vault (the same file her Atelier reads; only its stdio servers are started
//                here). They start a program on the host, so a device needs her home's hands (tools/hands.mjs).
//                One process per home; its cwd is a folder in her vault (default the vault's top).
// A home's own server with the same name as a house server wins, for that home.

import fs from "node:fs";
import path from "node:path";
import { HearthError } from "../http/respond.mjs";
import { find } from "../vault/resolve.mjs";
import { splitVaultPath } from "../vault/names.mjs";
import { connectStdio } from "./stdio.mjs";
import { answerMcp } from "./bridge.mjs";

const servers = (j) => Object.fromEntries(Object.entries(j?.mcpServers || j?.servers || {}).filter(([, c]) => c && typeof c.command === "string"));
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

export function createMcpRoutes({ root, hands, log }) {
  const live = new Map(); // key → { cfgText, conn }

  async function homeServers(home) {
    const hit = await find(home.vault, ["Pandora", "mcp.json"]);
    return hit ? servers(readJson(hit.file)) : {};
  }
  async function lookup(name, home) {
    const mine = (await homeServers(home))[name];
    if (mine) return { from: "home", cfg: mine, key: `home:${home.id}:${name}` };
    const house = servers(readJson(path.join(root, ".hearth", "mcp.json")))[name];
    if (house) return { from: "house", cfg: house, key: `house:${name}` };
    return null;
  }
  async function connection({ from, cfg, key }, name, home) {
    let run = { ...cfg };
    if (from === "home") {
      const dir = await find(home.vault, splitVaultPath(cfg.cwd || "/"));
      if (!dir || !dir.stat.isDirectory()) throw new HearthError(400, `${name}'s cwd isn't a folder in her vault.`);
      run = { ...cfg, cwd: dir.file, env: { ...(cfg.env || {}), PANDORA_HOME: home.vault, HEARTH_HOME: home.vault } };
    }
    const text = JSON.stringify(run);
    const now = live.get(key);
    if (now && now.cfgText === text) return now.conn;
    if (now) await now.conn.close(); // the config changed: start it afresh
    const conn = connectStdio(name, run, { log: (e) => log.add(home.id, e) });
    live.set(key, { cfgText: text, conn });
    return conn;
  }

  const routes = {
    "GET /mcp": {
      async run({ home }) {
        const house = Object.keys(servers(readJson(path.join(root, ".hearth", "mcp.json"))));
        const mine = Object.keys(await homeServers(home));
        const theirs = house.filter((n) => !mine.includes(n));
        return { servers: [...mine.map((name) => ({ name, from: "home", hands: true })), ...theirs.map((name) => ({ name, from: "house", hands: false }))] };
      },
    },
    "POST /mcp/*": {
      bytes: true, // the body is JSON-RPC (one message or a batch), handed over as it came; ?home= names the home
      async run({ bytes, rest, who, home }) {
        const name = decodeURIComponent(rest);
        const found = await lookup(name, home);
        if (!found) throw new HearthError(404, `There's no MCP server called ${name} here. GET /hearth/mcp says which there are.`);
        if (found.from === "home" && !hands.may(who, home.id)) {
          throw new HearthError(403, `${name} is started on the host itself, and that isn't in this home's hands. The house owner can turn it on.`);
        }
        return { reply: await answerMcp(await connection(found, name, home), bytes) };
      },
    },
    "GET /mcp/*": {
      run: () => ({
        reply: { status: 405, headers: { Allow: "POST, DELETE" }, body: { error: "No server-to-client stream here yet: POST messages instead." } },
      }),
    },
    "DELETE /mcp/*": { run: () => ({ reply: { status: 204 } }) },
  };
  const close = async () => {
    const all = [...live.values()].map(({ conn }) => conn.close());
    live.clear();
    await Promise.all(all);
  };
  return { routes, close };
}
