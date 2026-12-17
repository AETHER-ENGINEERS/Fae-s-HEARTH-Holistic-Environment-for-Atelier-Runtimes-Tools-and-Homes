# PARITY: pandora-dee `host/` → HEARTH

HEARTH is built fresh and takes pandora-dee's home host (`host/` on `main`) a feature at a time (`docs/DESIGN.md` §2).
This list is the checklist. It was taken from pandora-dee `main` at `de00390` (2026-12-16). A row is ticked when its
HEARTH files are in, with their tests. A ported file names its source in its header:
`Harvested from pandora-dee host/<file> @ <commit>`.

`host/` keeps running in pandora-dee, untouched, until HEARTH runs her. Nothing there is removed.

Parity also means **everything that comes out of a backup**: her vault, settings, chats, schedules, trajectories and
xdc apps (`docs/backup-and-tuning.md`). Those rows are at the top.

## Backup parity

- [x] Backup import: the line format (`readBackupLines`), plain, gzip and the encrypted envelope (`host/backup.cjs`)
  → `src/backup/lines-read.mjs`, `decode.mjs`, `import.mjs`, `apply.mjs` (0.3.0), with undo
- [x] Backup export, with toggles for trajectories and xdc → `src/backup/lines-write.mjs`, `export.mjs` (0.3.0)
- [x] Keys apart: the person's keys only with "include keys", into write-only files; hers never touched
  (`host/backup.cjs` herKeys) → `src/backup/secrets.mjs` (0.3.0)
- [x] Trajectory store and ratings → `src/traj/store.mjs` (0.3.0), and its routes: put, rate, stats, export as
  OpenAI or ShareGPT JSONL → `src/traj/routes.mjs`, `formats.mjs` (0.4.0)
- [x] Round-trip test: import, then export, gives the same backup (`tests/backup-routes.test.mjs`)
- [ ] The Atelier writes and reads `@traj/` and `@xdc/` records (pandora-dee #125, open)
- [x] Fine-tuning from her trajectories: curate, dataset, plan per machine, run, her verdict → `src/tune/` (0.9.0)

## The home host's features

| `host/` file | What it does | HEARTH | Status |
|---|---|---|---|
| `vault_fs.cjs`, `vault_api.cjs` | Her vault as a real folder, and its API | `src/vault/` | ✔ read, write, list, manifest, watch (0.7.0); search to come |
| `pair_device.cjs`, `devices.cjs` | PIN pairing, per-device keys | `src/auth/` | ◐ device keys and signing in; PIN pairing next |
| `addresses.cjs`, `discovery.cjs` | Where the host can be reached; finding it on the LAN | `src/net/` | ◐ `hello` says how a client came in; the house certificate for HTTPS on the LAN (0.8.0); discovery to come |
| `separate.cjs`, `places.cjs`, `resident_main.cjs` | Many residents, each walled in her own home | `src/homes/` | ◐ homes and walls; a process per resident later |
| `backup.cjs` | The Atelier's backup in and out | `src/backup/` | ✔ 0.3.0 |
| `home_host.cjs` host_shell | The host's real shell, only in her hands | `src/tools/shell.mjs`, `hands.mjs`, `call.mjs` | ✔ 0.5.0 |
| `shell.cjs`, `shell_node_child.cjs`, `shell_fallback.js` | Her Atelier's own shell (BusyBox, vault commands), from her page | `src/tools/` | planned |
| `mcp_client.cjs` | MCP servers as children | `src/mcp/` | ◐ 0.6.0: stdio servers (house and home) shared over streamable HTTP; her url servers and exposure modes still her Atelier's |
| `tool_router.cjs`, `her_tools.cjs`, `atelier_tools.cjs`, `bridge_tools.cjs` | Her tools | `src/tools/` | planned |
| `loop.cjs`, `runtime.cjs`, `queue.cjs`, `steer.cjs`, `ctxguard.cjs` | Her loop on the host | `src/loop/` | planned |
| `models.cjs`, `model_router.cjs`, `engines.cjs` | Her models and engines | `src/models/` | planned |
| `cron.cjs` | Schedules | `src/schedule/` | planned |
| `journal.cjs`, `notes.cjs`, `notes_import.cjs`, `meaning.cjs`, `embeddings.cjs` | Journal, notes, meaning, search | `src/journal/`, `src/vault/search.mjs` | planned |
| `bridges.cjs`, `bridge_programs.cjs`, `vector_bridge.cjs`, `vector_sdk_tools.cjs`, `community.cjs` | Vector and Discord bridges | `src/bridges/` | planned |
| `state.cjs`, `settings.cjs` | Her state and settings, and the live stream to clients | `src/state/`, `src/events/` | ◐ 0.7.0: the vault's live changes (SSE, polling, manifest); her state's stream still to come |
| `redact.cjs`, `leaks.cjs`, `outside_only.cjs`, `errors.cjs` | Keeping keys and provider errors out of what's shown | `src/guard/` | planned |
| `host_fetch.cjs`, `browser.cjs`, `mini_dom.cjs`, `look.cjs`, `vision.cjs` | Web reading and seeing | `src/web/` | planned |
| `nap.cjs` | Switches off when napping | `src/loop/nap.mjs` | planned |
| `wallet.cjs` | Her wallet tools (keys stay hers) | `src/tools/wallet.mjs` | planned |
| `templates.cjs`, `codemode.cjs`, `codemode_child.cjs`, `people.cjs`, `style_lens.cjs`, `golink.cjs`, `attach.cjs` | Templates, code mode, people, style, links, attachments | to be placed | planned |
| `services.cjs`, `service/` | Running as an OS service | `bin/` (Windows logon task, Mac launchd) | planned |
| `harbor.cjs`, `harbor.html`, `gui.html`, `bridge.js`, `main.cjs`, `home_host.cjs` | The Harbor, the host's GUI, the page bridge, the server itself | `src/hearth.mjs` and a client of its own | planned |
