// One stdio MCP server, started and initialized by HEARTH as its one client. Harvested from pandora-dee
// host/mcp_client.cjs @ de00390 (stdioStart, stdioRpc, init): newline-delimited JSON-RPC on stdin and stdout; the
// server's own stderr stays with it. It is started on first use, and again after it stops.
//   const s = connectStdio("seaside-mcp", { command, args, env, cwd, timeout });
//   await s.ready()  → the server's initialize result     s.rpc(method, params) → its result (or throws its error)

import { spawn } from "node:child_process";

export const PROTOCOL = "2025-06-18";

export function connectStdio(name, cfg, { log = () => {} } = {}) {
  let child = null;
  let buf = "";
  let seq = 0;
  let ready = null;
  const pending = new Map();
  const timeoutMs = (Number(cfg.timeout) || 60) * 1000;

  function start() {
    const args = Array.isArray(cfg.args) ? cfg.args.map(String) : [];
    const env = { ...process.env, ...(cfg.env || {}) };
    child = spawn(cfg.command, args, { cwd: cfg.cwd || undefined, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        const p = msg.id != null && pending.get(msg.id);
        if (!p) continue; // the server's own notifications and requests are not passed on (yet)
        pending.delete(msg.id);
        if (msg.error) p.no(Object.assign(new Error(msg.error.message || "error"), { rpc: msg.error }));
        else p.ok(msg.result);
      }
    });
    child.stderr.on("data", () => {});
    child.stdin.on("error", () => {});
    const gone = (why) => {
      for (const p of pending.values()) p.no(new Error(`${name}: ${why}`));
      pending.clear();
      child = null;
      ready = null;
    };
    child.on("error", (e) => gone(`couldn't start (${e.code || e.message})`));
    child.on("exit", () => gone("the server stopped"));
  }

  function send(method, params, notify) {
    if (!child) start();
    const msg = { jsonrpc: "2.0", method, ...(params ? { params } : {}) };
    if (notify) return void child.stdin.write(JSON.stringify(msg) + "\n");
    const id = ++seq;
    return new Promise((ok, no) => {
      const t = setTimeout(() => {
        pending.delete(id);
        no(new Error(`${name}: no answer in ${timeoutMs / 1000} s`));
      }, timeoutMs);
      pending.set(id, { ok: (v) => (clearTimeout(t), ok(v)), no: (e) => (clearTimeout(t), no(e)) });
      child.stdin.write(JSON.stringify({ ...msg, id }) + "\n");
    });
  }

  const init = () =>
    (ready ||= (async () => {
      const hello = await send("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "hearth", version: "1" } });
      send("notifications/initialized", null, true);
      log({ event: "mcp.started", server: name });
      return hello;
    })().catch((e) => {
      ready = null;
      throw e;
    }));

  return {
    name,
    ready: init,
    async rpc(method, params) {
      await init();
      return send(method, params);
    },
    async notify(method, params) {
      await init();
      send(method, params, true);
    },
    /** Stop it, and answer once it has exited (at most 3 s): on Windows its folder stays busy until then. */
    close() {
      const c = child;
      child = null;
      ready = null;
      if (!c || c.exitCode !== null) return Promise.resolve();
      return new Promise((resolve) => {
        const t = setTimeout(resolve, 3000);
        c.once("exit", () => (clearTimeout(t), resolve()));
        try {
          c.kill();
        } catch {
          clearTimeout(t);
          resolve();
        }
      });
    },
  };
}
