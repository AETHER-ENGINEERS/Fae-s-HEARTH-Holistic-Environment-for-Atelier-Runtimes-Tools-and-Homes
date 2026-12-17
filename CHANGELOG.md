# Changelog

A line here for every change a fork or a mount must know about: the module contract (`modules/README.md`), the
handler's inputs (`createHearth`), or the routes' shapes. Newest first.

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
