// The rules that keep HEARTH readable by any model with a 128k window (docs/DESIGN.md §3):
// every file is in INDEX.md and every INDEX.md path exists; files stay under their size budgets; code lines stay short;
// each code file opens by saying what it is for; nothing is imported from outside the repo; no npm dependencies.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const KB = 1024;
const BUDGET = { code: 12 * KB, test: 16 * KB, doc: 24 * KB, index: 16 * KB };
const LINE = 160;

const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
}
const code = [...walk(path.join(ROOT, "src")), ...walk(path.join(ROOT, "bin"))].map(rel);
const tests = walk(path.join(ROOT, "tests")).map(rel);
// a fork's modules (docs/forks.md): their code is held to the same rules, and listed in modules/INDEX.md instead
const modules = walk(path.join(ROOT, "modules")).map(rel).filter((f) => f.endsWith(".mjs"));
const docs = [...walk(path.join(ROOT, "docs")).map(rel), "README.md", "PARITY.md", "modules/README.md", "modules/INDEX.md"]
  .filter((f) => fs.existsSync(path.join(ROOT, f)));
const index = fs.readFileSync(path.join(ROOT, "INDEX.md"), "utf8");
const size = (f) => fs.statSync(path.join(ROOT, f)).size;
const text = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");

test("every code and test file is in INDEX.md", () => {
  const missing = [...code, ...tests].filter((f) => !index.includes("`" + f + "`"));
  assert.deepEqual(missing, [], "add these to INDEX.md");
  const modIndex = text("modules/INDEX.md");
  const unlisted = modules.filter((f) => !modIndex.includes("`" + f + "`"));
  assert.deepEqual(unlisted, [], "add these to modules/INDEX.md");
});

test("every path INDEX.md names exists", () => {
  const named = [...(index + text("modules/INDEX.md")).matchAll(/`((?:src|bin|tests|docs|clients|modules)\/[^`\s]+\.[a-z]+)`/g)].map((m) => m[1]);
  assert.ok(named.length > 5, "INDEX.md should name the files");
  assert.deepEqual(named.filter((f) => !fs.existsSync(path.join(ROOT, f))), [], "INDEX.md names files that aren't there");
});

test("files stay under their budgets", () => {
  const over = [
    ...[...code, ...modules].filter((f) => size(f) > BUDGET.code).map((f) => `${f}: ${size(f)} > ${BUDGET.code}`),
    ...tests.filter((f) => size(f) > BUDGET.test).map((f) => `${f}: ${size(f)} > ${BUDGET.test}`),
    ...docs.filter((f) => size(f) > BUDGET.doc).map((f) => `${f}: ${size(f)} > ${BUDGET.doc}`),
  ];
  if (size("INDEX.md") > BUDGET.index) over.push(`INDEX.md: ${size("INDEX.md")} > ${BUDGET.index}`);
  assert.deepEqual(over, [], "split these into smaller feature files");
});

test("code lines stay short", () => {
  const long = [...code, ...tests, ...modules].flatMap((f) =>
    text(f).split("\n").map((l, i) => [l, i]).filter(([l]) => l.length > LINE).map(([, i]) => `${f}:${i + 1}`));
  assert.deepEqual(long, [], `lines over ${LINE} characters`);
});

test("each code file opens by saying what it is for", () => {
  // a Python file (a trainer) opens with "# ", the rest with "// "
  const bare = [...code, ...tests, ...modules].filter((f) => !(f.endsWith(".py") ? /^# \S/ : /^(#!.*\n)?\/\/ \S/).test(text(f)));
  assert.deepEqual(bare, []);
});

test("nothing is imported from outside the repo, and there are no npm dependencies", () => {
  const outside = [];
  for (const f of [...code, ...tests, ...modules]) {
    for (const m of text(f).matchAll(/(?:from\s+|import\s*\(\s*)["']([^"']+)["']/g)) {
      const spec = m[1];
      if (spec.startsWith("node:")) continue;
      const target = path.resolve(path.dirname(path.join(ROOT, f)), spec);
      if (!spec.startsWith(".") || !target.startsWith(ROOT + path.sep) || !fs.existsSync(target)) outside.push(`${f} → ${spec}`);
    }
  }
  assert.deepEqual(outside, []);
  const pkg = JSON.parse(text("package.json"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
