// Replies: JSON in, JSON out. An error is a status and { error: "plain words" }, written for the person reading it,
// never a stack trace or another program's own error text (the rule from pandora-dee host/API.md).

/** An error a route throws on purpose: its status and its words go back to the client as they are. */
export class HearthError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Send a JSON answer. Nothing is cached: every answer is about the vault as it is now. */
export function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(text);
}

/** Send an error: a HearthError keeps its own status and words; anything else is a plain 500. */
export function fail(res, err) {
  if (err instanceof HearthError) return send(res, err.status, { error: err.message });
  console.error("[hearth]", err);
  return send(res, 500, { error: "Something went wrong in HEARTH. The details are in its log." });
}

/**
 * Send a long answer as it is made: `out.stream` is an async iterable of strings or Buffers (a backup file, for one).
 * Once the first piece is out the status can't change, so a failure after that ends the answer early.
 */
export async function streamOut(res, out) {
  const head = { "Content-Type": out.type || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (out.filename) head["Content-Disposition"] = `attachment; filename="${String(out.filename).replace(/["\\\r\n]/g, "_")}"`;
  res.writeHead(200, head);
  try {
    for await (const piece of out.stream) {
      if (!res.write(piece)) await new Promise((r) => res.once("drain", r));
    }
    res.end();
  } catch (err) {
    console.error("[hearth] stream", err);
    res.destroy(err);
  }
}

/** A route's own answer, when it needs its status or headers (MCP: 202, Mcp-Session-Id): `out.reply`. */
export function sendReply(res, { status = 200, headers = {}, body } = {}) {
  if (body === undefined) {
    res.writeHead(status, { "Cache-Control": "no-store", ...headers });
    return void res.end();
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(text);
}
