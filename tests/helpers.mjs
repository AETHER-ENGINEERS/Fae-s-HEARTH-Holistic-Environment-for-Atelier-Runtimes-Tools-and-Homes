// Test helpers: a temporary folder that is removed afterwards, and a small HTTP client for a HEARTH server.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { after } from "node:test";

/** A fresh temporary folder, removed when the test file ends. */
export function tempDir(label = "hearth") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${label}-`));
  // retries: on Windows a folder stays busy for a moment after a program that ran in it is stopped
  after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return dir;
}

/** Ask a server: { status, body }. `headers.host` may name another host, to look like a LAN request. */
export function ask(port, { method = "GET", path: p = "/", body, headers = {} } = {}) {
  const bytes = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers }, (res) => {
      const parts = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => {
        const text = Buffer.concat(parts).toString("utf8");
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {}
        resolve({ status: res.statusCode, body: json ?? text });
      });
    });
    req.on("error", reject);
    if (bytes) req.end(bytes);
    else req.end();
  });
}

/** A request-like object for unit tests of the network rules. */
export const fakeReq = ({ host = "localhost", remote = "127.0.0.1", encrypted = false, headers = {}, method = "GET", url = "/" } = {}) => ({
  headers: { host, ...headers },
  socket: { remoteAddress: remote, encrypted },
  method,
  url,
});
