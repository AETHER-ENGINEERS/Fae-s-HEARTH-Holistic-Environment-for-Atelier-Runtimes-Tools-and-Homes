// Request bodies: read whole (they are signed over their exact bytes, see auth/sign.mjs), with a size limit, then
// parsed as JSON. Big files will get a streaming route of their own; JSON bodies stay under the limit.

import { HearthError } from "./respond.mjs";

export const BODY_LIMIT = 64 * 1024 * 1024;

/** The request's bytes, refused once they pass `limit`. */
export function readBody(req, limit = BODY_LIMIT) {
  return new Promise((resolve, reject) => {
    const parts = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HearthError(413, `That request is bigger than HEARTH takes in one piece (${limit} bytes).`));
        req.destroy();
        return;
      }
      parts.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(parts)));
    req.on("error", reject);
  });
}

/** The bytes as a JSON object. An empty body is {}. */
export function parseJson(bytes) {
  if (!bytes.length) return {};
  let value;
  try {
    value = JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new HearthError(400, "The request body isn't valid JSON.");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HearthError(400, "The request body should be a JSON object.");
  }
  return value;
}
