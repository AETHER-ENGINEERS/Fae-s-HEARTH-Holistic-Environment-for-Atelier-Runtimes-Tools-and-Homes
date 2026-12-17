// vault/resolve.mjs and vault/fsops.mjs: finding and placing files by exact vault name, on this disk.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { entries, find, place } from "../src/vault/resolve.mjs";
import { writeAtomic } from "../src/vault/fsops.mjs";
import { tempDir } from "./helpers.mjs";

test("a placed file is found again by its exact name", async () => {
  const vault = path.join(tempDir(), "vault");
  const spot = await place(vault, ["Pandora", "Notes", "What?.md"]);
  assert.equal(spot.stat, null);
  await writeAtomic(spot.file, Buffer.from("hi"));
  const hit = await find(vault, ["Pandora", "Notes", "What?.md"]);
  assert.equal(fs.readFileSync(hit.file, "utf8"), "hi");
  assert.equal(await find(vault, ["Pandora", "notes", "What?.md"]), null);
});

test("names that differ only in case are two files, on any disk", async () => {
  const vault = path.join(tempDir(), "vault");
  for (const [n, text] of [["Notes.md", "upper"], ["notes.md", "lower"], ["NOTES.md", "all"]]) {
    await writeAtomic((await place(vault, [n])).file, Buffer.from(text));
  }
  assert.equal(fs.readdirSync(vault).length, 3);
  assert.equal(fs.readFileSync((await find(vault, ["notes.md"])).file, "utf8"), "lower");
  assert.equal(fs.readFileSync((await find(vault, ["Notes.md"])).file, "utf8"), "upper");
  assert.equal(fs.readFileSync((await find(vault, ["NOTES.md"])).file, "utf8"), "all");
  assert.deepEqual((await entries(vault)).map((e) => e.name).sort(), ["NOTES.md", "Notes.md", "notes.md"]);
});

test("a folder in the way of a file, or a file in the way of a folder, is refused", async () => {
  const vault = path.join(tempDir(), "vault");
  await writeAtomic((await place(vault, ["a"])).file, Buffer.from("x"));
  await assert.rejects(place(vault, ["a", "b"]), /is a file/);
  await place(vault, ["d", "e"]);
  await assert.rejects(place(vault, ["d"]), /is a folder/);
});

test("a link out of the vault is never followed", async () => {
  const dir = tempDir();
  const vault = path.join(dir, "vault");
  const outside = path.join(dir, "outside");
  fs.mkdirSync(vault);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "secret.txt"), "no");
  fs.symlinkSync(outside, path.join(vault, "door"), "junction"); // a junction needs no admin rights on Windows
  await assert.rejects(find(vault, ["door", "secret.txt"]), /link/);
  await assert.rejects(place(vault, ["door", "new.txt"]), /link/);
});

test("an atomic write replaces a file whole and leaves no temporary file", async () => {
  const dir = tempDir();
  const file = path.join(dir, "f.bin");
  await writeAtomic(file, Buffer.from("old"));
  await writeAtomic(file, Buffer.from([0, 1, 2, 13, 10]));
  assert.deepEqual([...fs.readFileSync(file)], [0, 1, 2, 13, 10]);
  assert.deepEqual(fs.readdirSync(dir), ["f.bin"]);
});
