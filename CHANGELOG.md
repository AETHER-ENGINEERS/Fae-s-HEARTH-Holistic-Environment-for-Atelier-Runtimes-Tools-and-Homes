# Changelog

A line here for every change a fork or a mount must know about: the module contract (`modules/README.md`), the
handler's inputs (`createHearth`), or the routes' shapes. Newest first.

## 0.9.0 (2026-12-17)

- **Fine-tuning from her trajectories**, built in (`docs/backup-and-tuning.md`).
  - `POST /hearth/tune/plan` `{ base, sizeB }`:
    - curates her runs: the Atelier's filters, her provider choice, duplicates kept once, and keys, addresses and
      this computer's names hidden;
    - writes `train.jsonl` and `valid.jsonl`, split by session, with long runs split at user turns;
    - picks the recipe this machine can really run (MLX on Apple silicon; fp32 LoRA of ≤1.5B on Pascal; PEFT on newer
      NVIDIA), and writes the plan.
  - `POST /tune/run` starts the trainer. It needs the home's hands.
  - `GET /tune/runs` lists the cards: what went in, status, validation loss.
  - `POST /tune/verdict` records her `adopt` or `decline`. An adapter is offered, never switched on for her.
  - The trainers are Python, in their own environment: `HEARTH_TUNE_PYTHON`, or `.hearth/tune.json`.
- `createHearth({ machine })`: describe the machine (for tests, or to plan for another machine).

## 0.8.0 (2026-12-17)

- **The house certificate** (way B in `docs/network.md`): `hearth tls make` makes a house CA and this host's HTTPS
  certificate, for `localhost`, `127.0.0.1`, its LAN addresses and any `--names`, valid 825 days. Remaking keeps the
  CA, so devices keep trusting the host. Keys come from Node's crypto; openssl (Git for Windows', the Mac's, or
  Linux's) only signs.
- Devices install the CA once from `GET /hearth/ca.crt` (open). `hearth serve --https-port 8751` serves HTTPS
  beside HTTP, and such connections count as private (`via: "tls"`). For SEASIDE, see its `"https": true`.
- `clients/android/network_security_config.xml`: the template for HEARTH's Android clients.

## 0.7.0 (2026-12-17)

- **Live changes, for sync.** Each home's vault is watched, and every change is numbered: HEARTH's own writes, and
  anything changed on disk by her shell, her programs or a person.
  - `GET /hearth/events` is Server-Sent Events, resumable from `Last-Event-ID`.
  - `GET /hearth/vault/changes?since=` is for clients that poll.
  - `GET /hearth/vault/manifest` gives the whole vault for a first sync, with the `seq` to follow from.
  - `resync` is told when a client fell too far behind, and after a backup is brought in or undone.
- `POST /hearth/vault/mkdir`, `/move` and `/delete`. Delete moves into the home's `trash/<when>/`, never gone. Her
  keys' places are never moved or deleted this way.
- Routes get `events` in their context.

## 0.6.0 (2026-12-17)

- **MCP servers, shared.** Any MCP client adds `/hearth/mcp/<server>` as a tool server (streamable HTTP) and sees the
  same tools as every other client. `GET /hearth/mcp` lists the servers.
  - The house's stdio servers come from `<root>/.hearth/mcp.json` and are shared with everyone HEARTH lets in, one
    process for the whole house.
  - A home's own stdio servers come from `/Pandora/mcp.json` in her vault and run in her vault. A device needs her
    home's hands for them.
  - HEARTH initializes each server once and answers every client's `initialize` from that. Request ids are mapped, so
    clients never collide. Batches work. There is no server-to-client stream yet (GET answers 405).
- **Routes:** a `"/*"` route answers a whole subtree (with `rest`). A `bytes` route gets its body as it came (any
  JSON, signed as usual). A route may answer with its own status and headers (`reply`).

## 0.5.0 (2026-12-17)

- **One door for her tools.** `POST /hearth/tool/call` `{ tool, args }` runs any tool HEARTH has, for the asker's
  home: the core `shell`, and every module's `<module>.<tool>`. `GET /hearth/tool/list` lists them.
- **The shell:** a real shell (Git Bash, `cmd`, bash or sh) in her vault folder, with output capped and a time limit
  that stops the whole process tree.
- **Her hands.** A tool marked `hands: true` acts on the host itself. A home's devices may use such tools only once
  the house owner turns them on (`POST /tool/hands`); the house owner always may.
- Every tool call and refusal is logged per home in `.hearth/log/<home>.jsonl`, never with outputs.
- Module tools may set `hands: true`, and their `run(args, ctx)` gets the route's context.

## 0.4.0 (2026-12-17)

- **Her trajectory routes.** `POST /hearth/traj/put` (one run, or many) keeps each run once, by id.
  `/traj/rate` logs a rating. `GET /traj/stats` counts them.
- `POST /traj/export` writes JSONL in the Atelier's own formats (OpenAI messages + tools, or ShareGPT), with its
  filters (clean, good, all), and with thinking and metadata as choices. Tool call ids are numbered, so the same
  runs always make the same file.

## 0.3.0 (2026-12-17)

- **Backups, for parity.** `POST /hearth/backup/import` takes the Atelier's backup file (the line format, the old
  one-object format, gzip, or an encrypted envelope) and answers a preview. `/apply` replaces (full) or merges
  (config), and keeps what was there; `/undo` goes back. `GET /backup/imports` lists them. `POST /backup/export`
  writes the home out in the same format.
  - Trajectories and webxdc records travel inside `db` as `@traj/<id>` and `@xdc/<key>`, with toggles on export.
  - The person's keys go to `keys/atelier-keys.json` and are never exported. Her own keys' places are never touched.
  - Only the house owner may import.
- **New in a home:** `settings.json`, `storage.json`, `db/`, `xdc/`, `traj/`, `keys/`.
- **Routes:** a route may be `raw` (it reads its own body; a signed upload names its hash in `X-Hearth-Body-Sha256`)
  or `owner` (house owner only), and may answer a stream. GET routes take their parameters from the query.

## 0.2.0 (2026-12-17)

- **Modules, the extension point.** Every folder under `modules/` that has a `module.mjs` loads, and so does each
  folder listed in `<root>/.hearth/modules.json`. A module's routes sit under `/hearth/<name>/…`.
  - Module routes are never open, and get the asker's home unless they say `home: false`.
  - The contract is in `modules/README.md`.
- `GET /hearth/modules` lists what loaded and what didn't, with the reason.
- `createHearth({ modulesDir })`. The handler now returns `ready` and an async `close()`.
- A core route may say `home: false`.

## 0.1.0 (2026-12-16)

- The first body:
  - `createHearth()` and the `/hearth/vault/read`, `/write` and `/list` routes;
  - homes with walls;
  - device keys and `HEARTH-HMAC` signed requests;
  - `GET /hearth/hello`;
  - `INDEX.md` and its tests.
