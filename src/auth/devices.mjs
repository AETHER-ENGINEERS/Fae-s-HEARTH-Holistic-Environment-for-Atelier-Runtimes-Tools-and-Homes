// Device keys: each device belongs to one home and has its own secret. The secret is kept (signed requests need it,
// see sign.mjs) in <root>/.hearth/devices.json, which only HEARTH's own account can read. It is shown once, when the
// device is added, and never served back. Removing a device stops its key at once.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { HearthError } from "../http/respond.mjs";
import { writeAtomic } from "../vault/fsops.mjs";

const NAME = /^[\p{L}\p{N} ._-]{1,64}$/u;

export function createDevices(file) {
  let cache = null;
  let seen = -1;
  // read again whenever the file changed (`hearth device add` may run while HEARTH is serving)
  const load = () => {
    let mtime = 0;
    try {
      mtime = fs.statSync(file).mtimeMs;
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
    if (cache && mtime === seen) return cache;
    cache = mtime ? JSON.parse(fs.readFileSync(file, "utf8")) : { devices: [] };
    seen = mtime;
    return cache;
  };
  const save = async () => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    const data = load();
    await writeAtomic(file, Buffer.from(JSON.stringify(data, null, 2)), { mode: 0o600 });
    seen = fs.statSync(file).mtimeMs;
  };
  const visible = ({ secret, ...rest }) => rest;

  return {
    /** A new device for `home`: answers { id, name, home, secret } (the only time the secret is shown). */
    async add(name, home) {
      if (!NAME.test(String(name || ""))) throw new HearthError(400, "A device name is 1–64 letters, digits, spaces, dots, dashes.");
      const device = {
        id: crypto.randomBytes(9).toString("base64url"),
        name: String(name),
        home: String(home),
        secret: crypto.randomBytes(32).toString("base64url"),
        added: new Date().toISOString(),
      };
      load().devices.push(device);
      await save();
      return device;
    },
    /** Every device, without secrets. */
    list: () => load().devices.map(visible),
    /** One device with its secret, for checking a request; null when there is none. */
    get: (id) => load().devices.find((d) => d.id === id) || null,
    async remove(id) {
      const all = load().devices;
      const at = all.findIndex((d) => d.id === id);
      if (at < 0) return false;
      all.splice(at, 1);
      await save();
      return true;
    },
  };
}
