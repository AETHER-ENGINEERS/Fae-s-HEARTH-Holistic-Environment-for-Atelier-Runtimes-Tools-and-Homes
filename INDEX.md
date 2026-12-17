# INDEX: where everything in HEARTH lives

Read this first. Each feature is a few small files (each under 12 KB), so you can read a whole feature, change it,
and still have most of your window left. `tests/index.test.mjs` fails when a file is missing from this list, when
this list names a file that isn't there, or when a file grows past its budget. Planned features (not built yet) are
in `docs/DESIGN.md` §9, not here.

## Entry points

| File | What it is |
|---|---|
| `src/hearth.mjs` | `createHearth({ root, trust, prefix, modulesDir })` → `{ handle, ready, close }`: the one handler SEASIDE mounts and `bin/` runs. The route table is here, and modules join it. |
| `bin/hearth.mjs` | Standalone: `hearth serve` (`--https-port`), `tls make`, `home add`, `device add/list/remove`. |

## HTTP

| File | What it is |
|---|---|
| `src/http/respond.mjs` | `send`, `fail`, `HearthError`: JSON answers, errors in plain words. |
| `src/http/body.mjs` | Reading a request body (with a limit) and parsing it as JSON. |
| `src/http/router.mjs` | The route table lookup: `"METHOD /path"` → route; `"/*"` routes answer a whole subtree. |

## Who is asking

| File | What it is |
|---|---|
| `src/auth/local.mjs` | The house owner: whom the mount vouches for (standalone: loopback only). |
| `src/auth/devices.mjs` | Device keys in `<root>/.hearth/devices.json`: add, list, get, remove. |
| `src/auth/sign.mjs` | Bearer keys (private connections only) and signed requests (`HEARTH-HMAC`), nonces, the clock window. |
| `src/net/ca.mjs` | The house certificate: a house CA and this host's HTTPS certificate (openssl), `GET /hearth/ca.crt`. |
| `clients/android/network_security_config.xml` | The Android clients' network rules: system and user CAs, cleartext for the LAN. |
| `src/net/hello.mjs` | Which way a client came in (`loopback`, `tailnet`, `tls`, `plain`), and `GET /hearth/hello`. |

## Homes

| File | What it is |
|---|---|
| `src/homes/registry.mjs` | One folder per resident; the walls (a device enters only its own home). |

## Backups: parity (docs/backup-and-tuning.md)

| File | What it is |
|---|---|
| `src/backup/routes.mjs` | `POST /hearth/backup/import` (preview), `/apply`, `/undo`, `GET /imports`, `POST /export`. |
| `src/backup/lines-read.mjs` | Reading the Atelier's line format as it streams (and the old one-object format). |
| `src/backup/lines-write.mjs` | Writing the line format, exactly as the page's backupStream. |
| `src/backup/decode.mjs` | Plain, gzip, or the encrypted envelope of a scheduled backup. |
| `src/backup/import.mjs` | Staging an upload (hash checked), the cleaned walk through a backup, the preview. |
| `src/backup/apply.mjs` | Apply (full replaces, config merges; what was there kept) and undo; trajectories only ever added. |
| `src/backup/export.mjs` | A home as a backup file, with toggles for trajectories and webxdc records. |
| `src/backup/secrets.mjs` | Keys kept apart: the person's to `keys/`, hers never touched (harvested from host/backup.cjs). |
| `src/backup/migrate.mjs` | Jade Vault paths → Pandora's (harvested from the page's migrate.js). |
| `src/backup/move.mjs` | Moving aside and back without deleting, around her keys' places. |
| `src/homes/store.mjs` | A home's settings, storage, and records (`db/`, `xdc/`) on disk. |
| `src/traj/store.mjs` | Her trajectories: monthly JSONL, one run per id, ratings as an append log. |
| `src/traj/routes.mjs` | `POST /hearth/traj/put`, `/rate`, `GET /traj/stats`, `POST /traj/export` (JSONL). |
| `src/traj/formats.mjs` | Runs as training data: OpenAI messages + tools, ShareGPT; the Atelier's keep filters. |
| `src/vault/bulk.mjs` | Writing many vault files into a fresh folder (an import), stand-ins remembered per folder. |

## Fine-tuning from her trajectories (docs/backup-and-tuning.md)

| File | What it is |
|---|---|
| `src/tune/routes.mjs` | `GET /hearth/tune/machine`, `POST /tune/plan`, `/tune/run` (hands), `GET /tune/runs`, `POST /tune/verdict`. |
| `src/tune/curate.mjs` | Which runs: the Atelier's filters, her provider choice, duplicates once, redaction. |
| `src/tune/redact.mjs` | Keys always, addresses and this computer's names by default (harvested from host/redact.cjs). |
| `src/tune/dataset.mjs` | train.jsonl / valid.jsonl, split by session; long runs split at user turns. |
| `src/tune/hardware.mjs` | This machine (Apple silicon, NVIDIA and its compute), and the recipes it can really run. |
| `src/tune/plan.mjs` | The recipe for a base model on this machine, its length, and its command; refusals in words. |
| `src/tune/registry.mjs` | Her tunes' folders and cards: run the trainer, follow it, record her verdict. |
| `src/tune/runners/mlx.mjs` | mlx-lm's LoRA trainer (Apple silicon): its arguments, and reading its validation loss. |
| `src/tune/runners/peft.mjs` | The PEFT runner (NVIDIA): its arguments. |
| `src/tune/runners/peft_train.py` | The PEFT trainer itself (Python: torch, transformers, peft, datasets). |

## Tools

| File | What it is |
|---|---|
| `src/tools/call.mjs` | `GET /hearth/tool/list`, `POST /tool/call` (core and module tools), `POST /tool/hands` (owner). |
| `src/tools/shell.mjs` | The shell tool: a real shell in her vault folder, output capped, a time limit that stops the tree. |
| `src/tools/hands.mjs` | Whether a home's devices may use tools that act on the host itself. |
| `src/homes/log.mjs` | What was done in each home, one JSON line per event; never outputs or keys. |

## Live changes and sync

| File | What it is |
|---|---|
| `src/events/routes.mjs` | `GET /hearth/events` (SSE, resumable), `GET /vault/changes?since=`, `GET /vault/manifest`. |
| `src/events/bus.mjs` | Each home's numbered changes: a ring, listeners, "resync" when a client fell too far behind. |
| `src/events/watch.mjs` | Watching a vault folder: every change, by vault name, HEARTH's temporary files left out. |
| `src/vault/manifest.mjs` | A vault's whole shape (folders, files with size and mtime), for a first sync. |

## MCP servers, shared

| File | What it is |
|---|---|
| `src/mcp/routes.mjs` | `GET /hearth/mcp`, `/hearth/mcp/<server>`: the house's servers and her home's own (hands). |
| `src/mcp/bridge.mjs` | MCP streamable HTTP in front of one shared stdio server: initialize cached, ids mapped. |
| `src/mcp/stdio.mjs` | One stdio MCP server, started and initialized by HEARTH (harvested from host/mcp_client.cjs). |

## Modules: the extension point

| File | What it is |
|---|---|
| `src/modules/loader.mjs` | Finds and checks modules (a `module.mjs` in each folder under `modules/`, and `<root>/.hearth/modules.json`); `GET /hearth/modules`. |
| `modules/README.md` | How to write a module. Upstream ships no modules: a fork's own go in `modules/`, listed in `modules/INDEX.md`. |
| `modules/INDEX.md` | A fork's own module files (empty upstream). |

## The vault on disk

| File | What it is |
|---|---|
| `src/vault/names.mjs` | Vault names ↔ disk names: Windows-refused names and case twins get reversible stand-ins. Path splitting. |
| `src/vault/resolve.mjs` | Finding and placing a vault path, a name at a time; links out of the vault refused. |
| `src/vault/fsops.mjs` | Atomic writes, with retries while Windows holds a file busy. |
| `src/vault/routes.mjs` | `POST /hearth/vault/read`, `/write`, `/list`. |
| `src/vault/changes.mjs` | `POST /hearth/vault/mkdir`, `/move`, `/delete` (to the home's trash, never gone). |

## Tests

| File | What it covers |
|---|---|
| `tests/index.test.mjs` | This index, the size budgets, line length, headers, no outside imports, no npm dependencies. |
| `tests/names.test.mjs` | `src/vault/names.mjs` |
| `tests/resolve.test.mjs` | `src/vault/resolve.mjs`, `src/vault/fsops.mjs` |
| `tests/auth.test.mjs` | `src/auth/*`, `src/net/hello.mjs` |
| `tests/vault.test.mjs` | End to end on a real server: the vault routes, walls, refusals, hard names. |
| `tests/modules.test.mjs` | `src/modules/loader.mjs` and its wiring: loading, walls, refusals, modules.json. |
| `tests/fixtures/modules/echo/module.mjs` | A test module that works. |
| `tests/fixtures/modules/bad-name/module.mjs` | A test module with a name the core keeps (left out). |
| `tests/fixtures/modules/broken-start/module.mjs` | A test module whose start() fails (left out). |
| `tests/backup-format.test.mjs` | `src/backup/lines-read.mjs`, `lines-write.mjs`, `decode.mjs`, `migrate.mjs`, `secrets.mjs` |
| `tests/backup-routes.test.mjs` | The backup routes end to end: round trip, toggles, keys, her keys' places, undo, owner only. |
| `tests/traj.test.mjs` | `src/traj/*`: kept once, ratings, stats, the export's formats and filters. |
| `tests/tools.test.mjs` | `src/tools/*`, `src/homes/log.mjs`: the shell, time limits, hands, module tools, the log. |
| `tests/mcp.test.mjs` | `src/mcp/*`: one shared process, batches, ids, refusals, her own server's cwd and hands. |
| `tests/fixtures/mcp/echo-server.mjs` | A tiny stdio MCP server for the tests. |
| `tests/events.test.mjs` | `src/events/*`, `src/vault/manifest.mjs`, `changes.mjs`: manifest, polling, SSE, resync, mkdir/move/delete. |
| `tests/tls.test.mjs` | `src/net/ca.mjs`: the CA and certificate's names and dates, HTTPS counted private (skipped without openssl). |
| `tests/tune.test.mjs` | `src/tune/*`: curation, dataset splits, recipes per machine, plans, and the routes. |
| `tests/helpers.mjs` | Temporary folders and a small HTTP client for the tests. |

## Docs

| File | What it is |
|---|---|
| `docs/DESIGN.md` | The design: requirements, layout and budgets, build order, test plan. |
| `docs/backup-and-tuning.md` | Backups with trajectories (parity), and fine-tuning on the house hardware. |
| `docs/network.md` | The SEASIDE mount, the routes, Windows/Mac rules, cleartext and the three ways in, trust. |
| `docs/forks.md` | The ecosystem goal, the upstream → Box fork workflow, modules as the extension point, the sync flow. |
| `CHANGELOG.md` | What a fork or a mount must know, by version: the module contract, the handler's inputs, routes. |
| `PARITY.md` | pandora-dee `host/` features → HEARTH files → status. |

## Rules for changing HEARTH

- A new feature is a new folder or file under `src/`, listed here, with its own test file. A fork's own features
  go in `modules/` instead (`docs/forks.md`), so syncing with upstream stays clean.
- A file nearing 12 KB is split by feature, not by line count.
- A file ported from pandora-dee `host/` says so in its header: `Harvested from pandora-dee host/<file> @ <commit>`,
  and gets a row in `PARITY.md`.
- No npm dependencies. Python (for tuning) runs as a child process in its own environment.
