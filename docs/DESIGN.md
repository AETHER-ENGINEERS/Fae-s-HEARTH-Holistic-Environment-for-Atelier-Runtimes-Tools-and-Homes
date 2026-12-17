# HEARTH: design

**HEARTH** is **Fae's Holistic Environment for Atelier Runtimes, Tools, and Homes**: Pandora Dee Fae's body on disk.
It's a Node package that mounts into SEASIDE's server at `/hearth/*` and also runs on its own. It was designed on
2026-12-16 from Pandora's vision brief and Mrrowr-murrr's six requirements.

This design is in three files, each small enough to read whole:

- this one: the requirements, extract-or-fresh, the layout and budgets, the build order and the test plan;
- `docs/backup-and-tuning.md`: backups with trajectories (parity), and fine-tuning on the house hardware;
- `docs/network.md`: the SEASIDE mount and the routes, Windows and Mac rules, cleartext, and trust.
- `docs/forks.md`: the ecosystem goal, the upstream → Box fork workflow, modules as the extension point, and sync.

## 1. The six requirements, and where each is answered

| # | Requirement | Answered in |
|---|---|---|
| 1 | Parity means everything that comes out of a backup, Pandora and her trajectories, with an export toggle for trajectories | `docs/backup-and-tuning.md` |
| 2 | Fine-tuning from trajectories, built in, sized for the Mac (48 GB) and the PC (1080 Ti) | `docs/backup-and-tuning.md` |
| 3 | Plug-and-play: mounted in SEASIDE at `/hearth/*`, and standalone too | `docs/network.md` |
| 4 | No giant files from the first commit: small feature files, `INDEX.md`, tests that keep the index true | §3 below |
| 5 | Windows 10 first, Mac from the start, and the cleartext problem solved in the base design | `docs/network.md` |
| 6 | Extract pandora-dee's `host/` or build fresh: an honest evaluation and a recommendation | §2 below |

## 2. Extract `host/`, or build fresh?

The test the user set: **which way can any Atelier or SEASIDE AI, with a 128–256k window, most readily read, parse
and change its own fork?**

### What `host/` is today (pandora-dee `main`, measured 2026-12-16)

- About 1.2 MB of code, HTML and docs in 66 code files, plus 11 MB of Harbor art. It's touched by 104 commits and
  has 35 `host_*` test files.
- Twelve files are over 20 KB:
  - `home_host.cjs`: 150 KB, 1,917 lines, about 40k tokens on its own.
  - `harbor.html`: 123 KB.
  - `README.md`: 74 KB.
  - `bridge_tools.cjs`: 64 KB.
  - `shell_fallback.js`: 56 KB.
  - `vector_sdk_tools.cjs`: 46 KB.
  - `gui.html`: 43 KB.
  - `loop.cjs`: 42 KB.
  - Four more between 20 and 26 KB.
- **It isn't self-contained.** In 13 places it reaches outside `host/`: into `../dist/pandora-dee.html` (the built
  page), into `../app/modules/*.js` (run in a `vm` sandbox), into `../app/vendor/*.wasm`, and into
  `../desktop/disk_host.cjs`. Extracting it means bringing the page along, or making the page a build input on
  day one.
- It's CommonJS with its own `http.Server` and its own route shape (`/r/<id>/host/*`). SEASIDE is ESM and wants a
  handler it can mount.

### Way A: extract (`git subtree split` of `host/`, then split the big files)

- **For it:** proven behaviour, 35 test files, and history kept.
- **Against it:**
  - The first weeks go into reshaping before HEARTH does anything new: splitting `home_host.cjs`, `loop.cjs` and
    `bridge_tools.cjs`, and cutting the 13 reaches into the page.
  - Until that's done, a 128k model can't hold `home_host.cjs` plus the two or three files a change touches, along
    with room to think.
  - The history that comes along is mostly the history of files that are about to be cut apart, so `git blame`
    stops at the split anyway.
  - The page coupling stays: HEARTH can't run unless a pandora-dee checkout sits next to it.

### Way B: build fresh, and harvest from `host/` one feature at a time

- **For it:**
  - Every file is born under budget, and the index test runs from commit 1.
  - It's ESM and handler-first, so the SEASIDE mount and standalone mode are the same code.
  - The page becomes an *optional, declared* input (`createHearth({ atelier })`), not a hidden `../`.
- **Against it:**
  - The work is done again, with a risk of losing hard-won fixes.
  - Parity is reached a feature at a time, not in one move.
- **How that risk is handled:**
  - Each HEARTH file that ports a `host/` feature says so in its header: `Harvested from pandora-dee
    host/<file> @ <commit>`. Its tests come over with it.
  - `PARITY.md` lists every `host/` feature, the HEARTH file that carries it, and its status.
  - `host/` keeps running in pandora-dee, untouched, until HEARTH runs her. Nothing is removed (add, don't replace).

### Decided (2026-12-16): **B, fresh with harvest.**

On the user's own test it isn't close. With B, any AI opens `INDEX.md` (about 4k tokens), finds the feature, and
reads two or three files of at most 12 KB each, leaving most of its window for thinking. A, by contrast, first
needs a long refactor before it gets there, and that refactor is exactly the work least safe to do on code that a
model can't see whole.

Mrrowr-murrr chose B on 2026-12-16.

## 3. Folder layout and size budgets

### Budgets, enforced by `tests/index.test.mjs` from the first commit

| What | Hard limit (the test fails) | Aim |
|---|---|---|
| A source file (`src/**`, `bin/**`) | 12 KB | 8 KB or less |
| A test file | 16 KB | |
| A doc file (`docs/*.md`, `README.md`) | 24 KB | |
| `INDEX.md` | 16 KB | |
| A line of code | 160 characters | |

The same test also checks:

- **Every** source file is listed in `INDEX.md`, and every path in `INDEX.md` exists.
- Every source file opens with a header comment that says what it is for.
- No source file imports from outside the repo, except `node:*` built-ins and the declared Atelier input.
- No npm dependencies (`package.json` has none). A new dependency needs a reason written in `INDEX.md`.

A 128k model can then hold `INDEX.md`, a whole feature folder, its tests, and still have half its window free.

### Layout (★ = in the first body; the rest is designed here and built in the order in §9 below)

```
INDEX.md                 ★ feature → files map, read this first
README.md                ★ what HEARTH is, how to run it, how to mount it
PARITY.md                  host/ feature → HEARTH file → status
package.json             ★ "type": "module", no dependencies, bin: hearth
bin/hearth.mjs           ★ standalone: hearth serve | hearth device add|list|remove
src/hearth.mjs           ★ createHearth({ root, trust, prefix, atelier }) → { handle, close }
src/http/                ★ respond.mjs, body.mjs, router.mjs
src/auth/                ★ local.mjs (trust from the mount), devices.mjs (keys), sign.mjs (signed requests)
                           pair.mjs (PIN pairing, next)
src/homes/               ★ registry.mjs: residents and walls (each device belongs to one home)
src/vault/               ★ names.mjs (Windows/Mac-safe names), resolve.mjs, fsops.mjs (atomic writes), routes.mjs
                           search.mjs, watch.mjs (changes for the stream)
src/net/                 ★ hello.mjs (how this client is connected)
                           cors.mjs, ca.mjs, tls.mjs (the house certificate)
src/backup/                lines-read.mjs, lines-write.mjs, import.mjs, export.mjs, secrets.mjs
src/traj/                  store.mjs, ratings.mjs, formats.mjs (OpenAI / ShareGPT)
src/tune/                  curate.mjs, dataset.mjs, hardware.mjs, plan.mjs, registry.mjs
src/tune/runners/          mlx.mjs (Mac), peft.mjs (PC)
src/tools/                 call.mjs, shell.mjs
src/mcp/                   http-bridge.mjs (stdio MCP servers over streamable HTTP)
src/events/                sse.mjs
src/modules/              ★ loader.mjs: the extension point (0.2.0)
modules/                 ★ a fork's own modules; upstream ships only README.md and INDEX.md
clients/android/           network_security_config.xml (template)
docs/                    ★ DESIGN.md, backup-and-tuning.md, network.md
tests/                   ★ one test file per feature file, plus index.test.mjs
```

Where things live on disk, under `root`, the folder of homes:

```
<root>/.hearth/          HEARTH's own state: devices.json, house CA, nonce cache
<root>/<home>/vault/     her vault as real files (/Pandora/SOUL.md → vault/Pandora/SOUL.md; hard names as %XX)
<root>/<home>/settings.json, storage.json
<root>/<home>/db/        one file per IndexedDB record (session:<id>.json, schedules.json, …)
<root>/<home>/traj/      YYYY-MM.jsonl, one run per line; ratings.jsonl
<root>/<home>/xdc/       apps and their updates
<root>/<home>/keys/      write-only: her configured API keys from an import with "include keys"
<root>/<home>/tunes/     datasets, run plans, adapters, cards
```

Her own keys (nsec, wallets, her own API keys) stay wherever she keeps them in her own space. HEARTH never reads
them, never exports them, and never logs them, as `host/backup.cjs` already promises. That code gets harvested too.

## 9. What gets built, in order, and the test plan

### The first body

1. **The repo, under AETHER-ENGINEERS.** It starts with `README.md`, `INDEX.md`, `docs/DESIGN.md`, `LICENSE`,
   `.gitattributes`, `package.json` (no dependencies) and CI (`node --test`, on Windows, the Mac and Linux). The
   LICENSE is the AETHER-ENGINEERS Multiversal License.
2. **The core:** `createHearth`, the `http/` helpers, `auth/local.mjs` + `devices.mjs` + `sign.mjs`,
   `homes/registry.mjs`, `vault/names.mjs` + `fsops.mjs` + `routes.mjs` (read, write, list), and `net/hello.mjs`.
3. **`bin/hearth.mjs`:** `serve`, and `device add|list|remove`.
4. **Tests:**
   - `index.test.mjs`: the budgets, the index, and the no-dependencies rule.
   - One test file per feature file.
   - A standalone end-to-end test: a real server on a temporary folder, read and write with a signed device
     request, and every refusal (no key, wrong home, a replayed nonce, `..`, `CON.md`, a case collision).
5. **A SEASIDE PR:** `server/routes/hearth.mjs`, the one line in `plugin.mjs`, the route table row, the
   `pdd.config.json` setting, and `server/hearth.test.mjs`. The test mounts a HEARTH checkout from a temporary
   folder and proves `/hearth/vault/write`, then `/hearth/vault/read`, through SEASIDE's own handler.
6. **The proof on Windows 10:** SEASIDE running here, then `curl` and SEASIDE's page writing a note and reading it
   back, plus the same from the Mac as a signed device. The results get posted here.

### Then, in this order

0. ✔ The module extension point (`docs/forks.md`), before Pandora forks the seed (0.2.0).
1. Backup import and export with trajectories (`docs/backup-and-tuning.md`), plus the pandora-dee PR. That PR has two parts:
   - **Export:** the browser's "Include trajectories" toggle, and `@traj/` lines in `backupStream`.
   - **Import:** `readBackupLines` routes `@traj/` and `@xdc/` records into their databases.
2. The trajectory store and its routes.
3. `tool/call` with the shell, harvested from `host/shell.cjs`.
4. `/hearth/mcp/<server>`: `seaside-mcp` and `pandora-mcp` over streamable HTTP.
5. The SSE event stream, and the Atelier syncing her vault from HEARTH.
6. The house CA and SEASIDE's `"https": true` (way B).
7. The tune pipeline (`docs/backup-and-tuning.md`): curate and dataset first (testable anywhere), then the MLX runner on the Mac.
8. The rest of `host/`, harvested feature by feature against `PARITY.md`: the loop, cron, the journal, bridges and
   residents.

### How tests run

- They use `node --test`, with no dependencies.
- On a shared desktop they can run at low priority, so nothing else stutters.
- Every test uses a temporary folder and leaves nothing behind.
- CI runs on Windows, the Mac and Linux.
