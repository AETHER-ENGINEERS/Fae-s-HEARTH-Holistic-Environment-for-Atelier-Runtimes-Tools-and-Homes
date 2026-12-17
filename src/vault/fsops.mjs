// Writing files so a crash or a busy file never leaves half a file: the bytes go to a temporary file in the same
// folder, then a rename puts it in place. On Windows a rename can fail for a moment while an antivirus scanner or the
// search indexer holds the file (EPERM, EBUSY, EACCES), so it is tried again a few times with a short wait.
// File bytes are written exactly as given: no line-ending changes, ever.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { HearthError } from "../http/respond.mjs";
import { TEMP_PREFIX } from "./names.mjs";

const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Rename `from` over `to`, trying again while Windows has the file busy (about two seconds in all). */
export async function renameRetry(from, to, tries = 8) {
  for (let i = 0; ; i++) {
    try {
      return await fs.promises.rename(from, to);
    } catch (err) {
      if (!BUSY.has(err.code) || i >= tries - 1) throw err;
      await sleep(15 * 2 ** i);
    }
  }
}

/** Write `bytes` to `file` in one step: a reader sees the old file or the new one, never a part. */
export async function writeAtomic(file, bytes, { mode } = {}) {
  const temp = path.join(path.dirname(file), TEMP_PREFIX + crypto.randomBytes(6).toString("hex"));
  try {
    await fs.promises.writeFile(temp, bytes, mode ? { mode } : undefined);
    await renameRetry(temp, file);
  } catch (err) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    if (BUSY.has(err.code)) throw new HearthError(423, `${path.basename(file)} is held open by another program. Try again shortly.`);
    throw err;
  }
}
