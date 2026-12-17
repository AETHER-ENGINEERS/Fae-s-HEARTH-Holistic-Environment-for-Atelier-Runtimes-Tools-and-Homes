// Reading the Atelier's backup a line at a time, as pandora-dee's readBackupLines does (app/modules/extras/02-backup.js
// @ release/2.10.x), so no backup has to be one string: a head line, the vault's dirs, a line per vault file, then a
// line per stored record. A big binary file's line ("path":{"base64":"…"}) is decoded as it streams, a slice at a time.
// A backup made before the line format (one JSON object, any layout) is read whole instead, and gives the same events.
//
//   await readBackup(stream, { head(h), dirs(list), file(path, value), record(key, value) })
//   value of a file: a string (text), or a Buffer (binary); handlers may be async, and are awaited in order.

import { StringDecoder } from "node:string_decoder";
import { HearthError } from "../http/respond.mjs";

const WHOLE_LIMIT = 400 * 1024 * 1024;
const bad = () => new HearthError(400, "That file isn't a Pandora Dee or Jade Vault backup, or it ends early.");
const one = (l) => JSON.parse("{" + l.replace(/,$/, "") + "}");

async function emitWhole(text, on) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw bad();
  }
  if (data?.app !== "jade-vault" || !data.vault) throw bad();
  const { vault, db, ...head } = data;
  await on.head(head);
  await on.dirs(vault.dirs || []);
  for (const [p, v] of Object.entries(vault.files || {})) await on.file(p, v && v.base64 != null ? Buffer.from(v.base64, "base64") : v);
  for (const [k, v] of Object.entries(db || {})) await on.record(k, v);
}

export async function readBackup(stream, on) {
  const dec = new StringDecoder("utf8");
  let state = "head";
  let buf = "";
  let whole = null; // the old one-object format, gathered whole
  let b64 = null; // a big binary file being decoded: { path, parts, carry }

  const line = async (l) => {
    if (!l || state === "end") return;
    if (state === "head") {
      if (!/^\{"app":/.test(l) || !l.endsWith(",")) return void (whole = l + "\n");
      const head = JSON.parse(l.slice(0, -1) + "}");
      if (head.app !== "jade-vault") throw bad();
      await on.head(head);
      state = "vault";
    } else if (state === "vault") {
      if (!/^"vault":/.test(l)) throw bad();
      await on.dirs(JSON.parse("{" + l + "}}}").vault.dirs || []);
      state = "files";
    } else if (state === "files") {
      if (l === "}},") state = "db0";
      else if (l === "}}") state = "end";
      else for (const [p, v] of Object.entries(one(l))) await on.file(p, v && v.base64 != null ? Buffer.from(v.base64, "base64") : v);
    } else if (state === "db0") {
      if (l !== '"db":{') throw bad();
      state = "db";
    } else if (state === "db") {
      if (l === "}") state = "end";
      else for (const [k, v] of Object.entries(one(l))) await on.record(k, v);
    }
  };
  const feed = (s) => {
    b64.carry += s;
    const n = b64.carry.length - (b64.carry.length % 4);
    if (n) b64.parts.push(Buffer.from(b64.carry.slice(0, n), "base64"));
    b64.carry = b64.carry.slice(n);
  };

  for await (const chunk of stream) {
    const text = typeof chunk === "string" ? chunk : dec.write(chunk);
    if (whole != null) {
      whole += text;
      if (whole.length > WHOLE_LIMIT) throw new HearthError(413, "This old-format backup is too big to read whole: export it again from 2.10.9 or newer.");
      continue;
    }
    buf += text;
    for (;;) {
      if (whole != null) {
        whole += buf;
        buf = "";
        break;
      }
      if (b64) {
        const e = buf.indexOf('"}');
        if (e < 0) {
          const k = buf.endsWith('"') ? 1 : 0;
          feed(buf.slice(0, buf.length - k));
          buf = buf.slice(buf.length - k);
          break;
        }
        feed(buf.slice(0, e));
        buf = buf.slice(e + 2).replace(/^,/, "");
        if (b64.carry) b64.parts.push(Buffer.from(b64.carry, "base64"));
        const { path, parts } = b64;
        b64 = null;
        await on.file(path, Buffer.concat(parts));
        continue;
      }
      const i = buf.indexOf("\n");
      if (i < 0) {
        const m = state === "files" && buf.length > 1e6 && /^"((?:[^"\\]|\\.)*)":\{"base64":"/.exec(buf);
        if (m) {
          b64 = { path: JSON.parse('"' + m[1] + '"'), parts: [], carry: "" };
          buf = buf.slice(m[0].length);
          continue;
        }
        break;
      }
      const l = buf.slice(0, i).replace(/\r$/, "");
      buf = buf.slice(i + 1);
      await line(l);
    }
  }
  if (whole != null) return emitWhole(whole + buf + dec.end(), on);
  buf += dec.end();
  const rest = buf.trim();
  if (rest && rest !== "}") await line(rest);
  if (state !== "end") throw bad();
}
