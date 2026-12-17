// backup/lines-read.mjs, lines-write.mjs, decode.mjs, migrate.mjs, secrets.mjs: the Atelier's backup format, read
// and written exactly, gzip and encrypted envelopes opened, the old one-object format read, keys kept apart.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import { writeBackup } from "../src/backup/lines-write.mjs";
import { readBackup } from "../src/backup/lines-read.mjs";
import { openBackup, isEncrypted } from "../src/backup/decode.mjs";
import { pandoraPath } from "../src/backup/migrate.mjs";
import { herKeys, leaveKeysOut } from "../src/backup/secrets.mjs";
import { tempDir } from "./helpers.mjs";

const big = crypto.randomBytes(3_500_000); // over the 3 MB slice, and a line over 1 MB: decoded as it streams
const sample = () => ({
  head: { app: "jade-vault", format: 1, kind: "full", exportedAt: "2026-12-17T00:00:00.000Z", includesKeys: false, settings: { model: "x" }, storage: {} },
  dirs: ["/Pandora", "/Pandora/Empty"],
  files: [["/Pandora/SOUL.md", Buffer.from("# Pandora\r\n✨")], ["/Pandora/big.bin", big], ["/Pandora/zero.bin", Buffer.from([0, 1, 2])]],
  records: [["schedules", [{ id: 1 }]], ["session:a", { title: "hi", messages: [{ role: "user", content: "line\nbreak" }] }]],
});
async function text(parts) {
  let out = "";
  for await (const p of parts) out += p;
  return out;
}
async function* list(xs) {
  yield* xs;
}
async function read(stream) {
  const got = { head: null, dirs: [], files: {}, records: {} };
  await readBackup(stream, {
    head: (h) => void (got.head = h),
    dirs: (d) => void (got.dirs = d),
    file: (p, v) => void (got.files[p] = Buffer.isBuffer(v) ? v : Buffer.from(v, "utf8")),
    record: (k, v) => void (got.records[k] = v),
  });
  return got;
}
const chunked = (s, n = 65536) => Readable.from((function* () {
  const b = Buffer.from(s, "utf8");
  for (let i = 0; i < b.length; i += n) yield b.subarray(i, i + n);
})());

test("what HEARTH writes is valid JSON, a line per piece, and reads back exactly", async () => {
  const s = sample();
  const out = await text(writeBackup({ ...s, files: list(s.files), records: list(s.records) }));
  const whole = JSON.parse(out); // the joined lines are one ordinary backup, as every Atelier expects
  assert.equal(whole.vault.files["/Pandora/big.bin"].base64, big.toString("base64"));
  assert.equal(whole.vault.files["/Pandora/SOUL.md"], "# Pandora\r\n✨");
  const lines = out.split("\n");
  assert.ok(lines[0].startsWith('{"app":"jade-vault"') && lines[0].endsWith(","));
  assert.ok(lines[1].startsWith('"vault":{"dirs":'));
  const got = await read(chunked(out));
  assert.deepEqual(got.head, s.head);
  assert.deepEqual(got.dirs, s.dirs);
  for (const [p, b] of s.files) assert.ok(got.files[p].equals(b), p);
  assert.deepEqual(got.records, Object.fromEntries(s.records));
});

test("a config backup has no db section, and still reads", async () => {
  const s = sample();
  const out = await text(writeBackup({ ...s, head: { ...s.head, kind: "config" }, files: list(s.files.slice(0, 1)), records: null }));
  assert.equal(JSON.parse(out).db, undefined);
  const got = await read(chunked(out, 7));
  assert.deepEqual(Object.keys(got.files), ["/Pandora/SOUL.md"]);
});

test("an old one-object backup (any layout) gives the same events", async () => {
  const files = { "/Jade/a.md": "a", "/Jade/b.bin": { base64: "AAEC" } };
  const old = { app: "jade-vault", format: 1, kind: "full", settings: {}, storage: {}, vault: { dirs: ["/Jade"], files }, db: { x: 1 } };
  const got = await read(chunked(JSON.stringify(old, null, 2), 5));
  assert.equal(got.files["/Jade/a.md"].toString(), "a");
  assert.deepEqual([...got.files["/Jade/b.bin"]], [0, 1, 2]);
  assert.deepEqual(got.records, { x: 1 });
  await assert.rejects(read(chunked('{"app":"other"}')), /isn't a Pandora Dee/);
  await assert.rejects(read(chunked('{"app":"jade-vault","format":1,\n"vault":{"dirs":[],"files":{\n')), /ends early/);
});

test("gzip and the encrypted envelope open as the page writes them", async () => {
  const dir = tempDir();
  const plain = await text(writeBackup({ ...sample(), files: list([["/a.md", Buffer.from("a")]]), records: list([]) }));
  const gz = path.join(dir, "b.json.gz");
  fs.writeFileSync(gz, zlib.gzipSync(plain));
  assert.equal((await read(openBackup(gz))).files["/a.md"].toString(), "a");
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync("open sesame", salt, 1000, 32, "sha256");
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(zlib.gzipSync(plain)), c.final(), c.getAuthTag()]);
  const b64 = (b) => b.toString("base64");
  const env = { app: "jade-vault-encrypted", v: 1, kdf: "PBKDF2-SHA256", iter: 1000, salt: b64(salt), iv: b64(iv), data: b64(data) };
  const enc = path.join(dir, "b.enc.json");
  fs.writeFileSync(enc, JSON.stringify(env));
  assert.ok(isEncrypted(enc));
  assert.equal((await read(openBackup(enc, { pass: "open sesame" }))).files["/a.md"].toString(), "a");
  assert.throws(() => openBackup(enc, { pass: "wrong" }), /Wrong passphrase/);
  assert.throws(() => openBackup(enc), /passphrase/);
});

test("Jade Vault paths move to Pandora's; keys are told apart from settings", () => {
  assert.equal(pandoraPath("/Jade/SOUL.md"), "/Pandora/SOUL.md");
  assert.equal(pandoraPath("/Jade/Flows/morning.flow.json"), "/Pandora/Rituals/morning.ritual.json");
  assert.equal(pandoraPath("/Notes/x.md"), "/Notes/x.md");
  const { out, keys } = leaveKeysOut({ model: "m", ollamaKey: "k1", myToken: "t", trajOn: true, emptyKey: "" });
  assert.deepEqual(out, { model: "m", trajOn: true, emptyKey: "" }); // an empty key-like setting holds no key
  assert.deepEqual(Object.keys(keys), ["ollamaKey", "myToken"]);
  const hers = herKeys(["/Pandora/Private"]);
  for (const p of ["/Pandora/wallets/dmd.json", "/x/me.nsec", "/x/.env", "/Pandora/Private/a.md"]) assert.ok(hers(p), p);
  assert.ok(!hers("/Pandora/SOUL.md"));
});
