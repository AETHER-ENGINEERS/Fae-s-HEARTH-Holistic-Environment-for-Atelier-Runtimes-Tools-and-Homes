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
