// One door for her tools: POST /hearth/tool/call runs any tool HEARTH has, for the asker's home.
//   GET  /hearth/tool/list                 → { tools: [{ name, description, inputSchema, hands }] }
//   POST /hearth/tool/call  { home?, tool, args } → the tool's answer (as JSON)
//   POST /hearth/tool/hands { home, on }   house owner only: whether this home's devices may use tools with hands
// The tools: HEARTH's own (shell), then every module's ("<module>.<tool>", src/modules/loader.mjs). A tool with
// `hands: true` acts on the host itself and needs the home's hands (tools/hands.mjs). Every call is logged per home.

import { HearthError } from "../http/respond.mjs";
import { shellTool } from "./shell.mjs";

export const CORE_TOOLS = { shell: shellTool };

/** The tool routes, over the core tools and the modules' `tools` map. */
export function createToolRoutes({ moduleTools, hands, log }) {
  const all = () => new Map([...Object.entries(CORE_TOOLS), ...moduleTools]);
  const describe = ([name, t]) => ({ name, description: t.description || "", inputSchema: t.inputSchema || { type: "object" }, hands: Boolean(t.hands) });
  return {
    "GET /tool/list": {
      run: ({ who, home }) => ({ tools: [...all()].map(describe), hands: hands.may(who, home.id) }),
    },
    "POST /tool/call": {
      async run(ctx) {
        const { body, who, home } = ctx;
        const name = String(body.tool || "");
        const tool = all().get(name);
        if (!tool) throw new HearthError(404, `There's no tool called ${name || "(none)"} here. GET /hearth/tool/list says which there are.`);
        const by = who.kind === "device" ? `device:${who.device.id}` : "owner";
        if (tool.hands && !hands.may(who, home.id)) {
          log.add(home.id, { event: "tool.refused", tool: name, by });
          throw new HearthError(403, `${name} acts on the host itself, and it isn't in this home's hands. The house owner can turn it on, on the host.`);
        }
        const args = body.args && typeof body.args === "object" ? body.args : {};
        const t0 = Date.now();
        try {
          const out = await tool.run(args, ctx);
          const shell = name === "shell" ? { command: String(args.command).slice(0, 500), code: out.code } : {};
          log.add(home.id, { event: "tool", tool: name, by, ms: Date.now() - t0, ...shell });
          return out;
        } catch (err) {
          log.add(home.id, { event: "tool.failed", tool: name, by, ms: Date.now() - t0 });
          throw err;
        }
      },
    },
    "POST /tool/hands": {
      owner: true,
      run: async ({ body, home }) => ({ home: home.id, hands: await hands.set(home.id, body.on === true) }),
    },
  };
}
