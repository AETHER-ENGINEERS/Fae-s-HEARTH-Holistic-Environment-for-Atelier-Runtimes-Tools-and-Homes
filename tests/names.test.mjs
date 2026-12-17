// vault/names.mjs: every vault name has a disk name that Windows and the Mac accept, and comes back exactly.

import test from "node:test";
import assert from "node:assert/strict";
import { decodeName, encodeName, isTemp, splitVaultPath, TEMP_PREFIX } from "../src/vault/names.mjs";

const WINDOWS_OK = (d) => !/[<>:"/\\|?*\u0000-\u001f]/.test(d) && !/[. ]$/.test(d) && !/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(d);

test("plain names are stored as they are", () => {
  for (const n of ["SOUL.md", "notes 2026.md", "Ünïcödé ✨.txt", ".hidden"]) assert.equal(encodeName(n), n);
});

test("names Windows refuses get a reversible stand-in", () => {
  const names = ["What?.md", "a:b", 'say "hi"', "pipe|it", "star*", "<tag>", "back\\slash", "tab\tname", "CON", "con.md",
    "NUL.txt", "COM1", "lpt9.log", "trailing.", "trailing ", "100%", "%41"];
  for (const n of names) {
    const d = encodeName(n);
    assert.ok(WINDOWS_OK(d), `${JSON.stringify(n)} → ${d} should be legal on Windows`);
    assert.equal(decodeName(d), n, `${d} should come back as ${JSON.stringify(n)}`);
  }
});

test("case-safe names never fold together, and still come back exactly", () => {
  const names = ["Notes.md", "notes.md", "NOTES.md", "nOtes.md", "aB", "Ab", "ÉTÉ", "été"];
  const disks = names.map((n) => encodeName(n, { caseSafe: true }));
  assert.equal(new Set(disks.map((d) => d.toLowerCase())).size, names.length);
  disks.forEach((d, i) => assert.equal(decodeName(d), names[i]));
  // and a case-safe name never folds onto any plain name
  for (const d of disks) for (const n of names) assert.notEqual(d.toLowerCase(), encodeName(n).toLowerCase());
});

test("hand-made disk names that aren't escapes are their own names", () => {
  assert.equal(decodeName("50%off"), "50%off");
  assert.equal(decodeName("%4e"), "%4e");
  assert.equal(decodeName("a%2Fb"), "a%2Fb");
});

test("HEARTH's temporary files can't be confused with a vault name", () => {
  assert.ok(isTemp(TEMP_PREFIX + "abc"));
  assert.ok(!isTemp(encodeName(TEMP_PREFIX + "abc")));
});

test("vault paths can't leave the vault", () => {
  assert.deepEqual(splitVaultPath("/Pandora/SOUL.md"), ["Pandora", "SOUL.md"]);
  assert.deepEqual(splitVaultPath("Pandora//x"), ["Pandora", "x"]);
  assert.deepEqual(splitVaultPath("/a\\..\\b"), ["a\\..\\b"]);
  for (const p of ["/../x", "/a/../../b", "/./a", "", null, "/a\u0000b"]) assert.throws(() => splitVaultPath(p), /vault path/);
});

test("a name too long for a disk is refused in words", () => {
  assert.throws(() => encodeName("?".repeat(100)), /too long/);
});
