# Changelog

A line here for every change a fork or a mount must know about: the module contract (`modules/README.md`), the
handler's inputs (`createHearth`), or the routes' shapes. Newest first.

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
