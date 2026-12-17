// MCP over streamable HTTP, in front of one stdio server (stdio.mjs) that many clients share. HEARTH is the stdio
// server's one client; each HTTP client is answered as if it had the server to itself:
//   initialize                  answered from the server's own initialize result (asked once), with a session id
//   notifications/initialized   and other notifications from a client: taken (202), not passed on
//   ping                        answered here
//   any other request           passed to the server under an id of HEARTH's own, and answered with the client's id
// A POST may hold one message or a batch. Answers are application/json. There is no server-to-client stream yet (GET
// answers 405, as the specification allows), so the server's own notifications and requests are not passed on.

import crypto from "node:crypto";

const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

async function answerOne(server, msg) {
  const { id, method, params } = msg;
  if (method === "initialize") return { jsonrpc: "2.0", id, result: await server.ready() };
  if (method === "ping") return { jsonrpc: "2.0", id, result: {} };
  try {
    return { jsonrpc: "2.0", id, result: await server.rpc(method, params) };
  } catch (err) {
    return err.rpc ? { jsonrpc: "2.0", id, error: err.rpc } : rpcError(id, -32603, String(err.message || err));
  }
}

/**
 * One HTTP request's messages → the reply: { status, headers, body }.
 * @param {object} server a connectStdio() connection
 * @param {Buffer} bytes the request body
 */
export async function answerMcp(server, bytes) {
  let parsed;
  try {
    parsed = JSON.parse(bytes.toString("utf8"));
  } catch {
    return { status: 400, body: rpcError(null, -32700, "The body isn't JSON.") };
  }
  const batch = Array.isArray(parsed);
  const msgs = batch ? parsed : [parsed];
  if (!msgs.length || msgs.some((m) => !m || typeof m !== "object" || m.jsonrpc !== "2.0")) {
    return { status: 400, body: rpcError(null, -32600, "Send JSON-RPC 2.0 messages.") };
  }
  const requests = msgs.filter((m) => typeof m.method === "string" && m.id != null);
  if (!requests.length) return { status: 202 }; // only notifications or responses: taken
  let answers;
  try {
    answers = await Promise.all(requests.map((m) => answerOne(server, m)));
  } catch (err) {
    return { status: 502, body: rpcError(null, -32603, `The server couldn't start: ${err.message || err}`) };
  }
  const headers = {};
  if (requests.some((m) => m.method === "initialize")) headers["Mcp-Session-Id"] = crypto.randomUUID();
  return { status: 200, headers, body: batch ? answers : answers[0] };
}
