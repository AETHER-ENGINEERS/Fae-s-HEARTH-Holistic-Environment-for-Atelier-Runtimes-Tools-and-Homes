// Writing the Atelier's backup a line at a time, exactly as pandora-dee's backupStream does (app/modules/extras/02-backup.js
// @ release/2.10.x), so every Atelier, HTML and APK, imports what HEARTH exports: a head line, the vault's dirs, a line
// per vault file (a binary file as base64, in 3 MB slices so it is never one string), then, for a full backup, a line
// per stored record. Nothing is held whole: each piece is yielded and let go.
//
//   for await (const piece of writeBackup({ head, dirs, files, records })) …
//   files: async iterable of [vaultPath, Buffer]; records: async iterable of [key, value], or null for a config backup

import { isText } from "../vault/routes.mjs";

const SLICE = 3 << 20; // whole 3-byte groups, so the slices join into one valid base64 string
const J = JSON.stringify;

function* filePieces(p, bytes, last) {
  const tail = last ? "\n" : ",\n";
  if (isText(bytes)) {
    yield J(p) + ":" + J(bytes.toString("utf8")) + tail;
    return;
  }
  yield J(p) + ':{"base64":"';
  for (let i = 0; i < bytes.length; i += SLICE) yield bytes.subarray(i, i + SLICE).toString("base64");
  yield '"}' + tail;
}

export async function* writeBackup({ head, dirs = [], files, records = null }) {
  yield J(head).slice(0, -1) + ",\n";
  yield '"vault":' + J({ dirs: [...dirs].sort() }).slice(0, -1) + ',"files":{\n';
  let prev = null; // held until we know whether another follows (its line ends with a comma if so)
  for await (const [p, data] of files) {
    if (prev) yield* filePieces(prev[0], prev[1], false);
    prev = [p, Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8")];
  }
  if (prev) yield* filePieces(prev[0], prev[1], true);
  if (!records) {
    yield "}}\n";
    yield "}\n";
    return;
  }
  yield "}},\n";
  yield '"db":{\n';
  let held = null;
  for await (const [k, v] of records) {
    if (held) yield held + ",\n";
    held = J(k) + ":" + J(v ?? null);
  }
  if (held) yield held + "\n";
  yield "}\n";
  yield "}\n";
}
