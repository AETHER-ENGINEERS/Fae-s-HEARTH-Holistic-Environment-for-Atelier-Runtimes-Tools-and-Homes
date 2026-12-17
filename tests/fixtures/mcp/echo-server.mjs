// A tiny stdio MCP server for the tests (tests/mcp.test.mjs): newline-delimited JSON-RPC. It counts its initialize
// calls (HEARTH should send one, however many clients connect) and has two tools: echo, and where (its cwd and env).
let inits = 0;
let buf = "";
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
const tools = [
  { name: "echo", description: "Say it back", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
  { name: "where", description: "Where I run", inputSchema: { type: "object" } },
];
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const m = JSON.parse(line);
    if (m.id == null) continue;
    if (m.method === "initialize") {
      inits++;
      send({ id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "echo", version: "1" } } });
    } else if (m.method === "tools/list") send({ id: m.id, result: { tools } });
    else if (m.method === "tools/call" && m.params?.name === "echo") {
      send({ id: m.id, result: { content: [{ type: "text", text: String(m.params.arguments?.text ?? "") }], inits } });
    } else if (m.method === "tools/call" && m.params?.name === "where") {
      send({ id: m.id, result: { content: [{ type: "text", text: JSON.stringify({ cwd: process.cwd(), home: process.env.PANDORA_HOME || null }) }] } });
    } else send({ id: m.id, error: { code: -32601, message: `no method ${m.method}` } });
  }
});
