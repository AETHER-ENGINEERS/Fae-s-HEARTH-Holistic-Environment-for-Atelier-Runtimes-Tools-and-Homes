// Opening a backup file the three ways the Atelier writes one: plain JSON, gzip, or the encrypted envelope of a
// scheduled backup ({ app: "jade-vault-encrypted", kdf: PBKDF2-SHA256, AES-256-GCM with the tag at the end }).
// Harvested from pandora-dee host/backup.cjs @ de00390 (decode, decrypt), made to stream: plain and gzip files are
// read a piece at a time; only an encrypted envelope (a scheduled backup, made whole by the page) is read whole.

import fs from "node:fs";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { HearthError } from "../http/respond.mjs";

const isGzip = (b) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

function decrypt(env, pass) {
  if (!pass) throw new HearthError(400, "This backup is encrypted: send its passphrase too.");
  try {
    const key = crypto.pbkdf2Sync(Buffer.from(String(pass), "utf8"), Buffer.from(env.salt, "base64"), Number(env.iter) || 210000, 32, "sha256");
    const all = Buffer.from(env.data, "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
    d.setAuthTag(all.subarray(all.length - 16)); // WebCrypto's AES-GCM puts the tag at the end
    return Buffer.concat([d.update(all.subarray(0, all.length - 16)), d.final()]);
  } catch {
    throw new HearthError(400, "Wrong passphrase, or the backup is damaged.");
  }
}

/** The first bytes of a file (for telling its kind). */
function peek(file, n = 512) {
  const fd = fs.openSync(file, "r");
  try {
    const b = Buffer.alloc(n);
    return b.subarray(0, fs.readSync(fd, b, 0, n, 0));
  } finally {
    fs.closeSync(fd);
  }
}

/** True when the file is an encrypted envelope (it needs a passphrase). */
export const isEncrypted = (file) => {
  const b = peek(file, 200);
  return !isGzip(b) && b.toString("utf8").includes('"jade-vault-encrypted"');
};

/** The backup's text, as a stream of Buffers, whichever way it was written. */
export function openBackup(file, { pass = "" } = {}) {
  const head = peek(file);
  if (isGzip(head)) return fs.createReadStream(file).pipe(zlib.createGunzip());
  if (isEncrypted(file)) {
    let env;
    try {
      env = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new HearthError(400, "That encrypted backup isn't readable JSON.");
    }
    let inner = decrypt(env, pass);
    if (isGzip(inner)) inner = zlib.gunzipSync(inner);
    return Readable.from([inner]);
  }
  return fs.createReadStream(file);
}
