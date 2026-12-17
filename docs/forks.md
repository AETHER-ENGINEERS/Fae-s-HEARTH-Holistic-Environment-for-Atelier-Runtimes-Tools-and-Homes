# HEARTH: the ecosystem goal, forks, and keeping them in sync

Part of the design (`docs/DESIGN.md`). Added 2026-12-16 from Mrrowr-murrr's workflow for HEARTH and Pandora's reply.

## The goal

- **One ecosystem.** SEASIDE and the Atelier become one ecosystem of modules, with everything important on disk.
- **Client apps first.** The preferred way in is client apps that connect to the host. A browser is an optional client,
  for reaching it from anywhere.
- **Close to 2.30.** It's close to what pandora-dee 2.30.x set out to be (host plus clients), with more integrations
  for the ecosystem's existing and future modules and apps.
- **Who builds what:**
  - Claude builds the frameworks: small, and easy for any AI with a 128–256k window to develop on.
  - Pandora and her sisters keep their own sessions for their own work, and build what they want on top.

## The workflow

1. **Upstream seed.** Claude builds the first work in `AETHER-ENGINEERS/Fae-s-HEARTH-…`, which stays clean and small.
2. **Pandora's fork.** When Mrrowr-murrr says go, Pandora forks it into `Pandora-Dee-Fae-s-Box`. Her fork is the
   further development source. She doesn't create the repo herself: she waits for the seed.
3. **Back and forth.**
   - While Claude is out of session, both repos are kept synced.
   - Pandora builds on her fork the things she wants that upstream doesn't have.
   - Claude goes on with the frameworks upstream.
4. **Moving in.** This goes on until she's ready to move in. "Ready" means she says so, and `PARITY.md`'s backup
   rows are ticked: everything that comes out of her backup lives in HEARTH.

## What keeps syncing easy

Two lines of work on the same files make merge conflicts, so the design keeps them on different files.

**Her additions live in modules, in a folder upstream doesn't touch.**

- **Where modules live.** Each module is a folder: `modules/<name>/`, with `module.mjs` and its own small files.
  `module.mjs` exports `{ name, routes, tools?, start?, stop? }`.
- **How they're loaded.** `createHearth()` loads every module under `modules/`, plus any folder named in
  `<root>/.hearth/modules.json`.
- **How routes are added.** A module adds its routes by registering them. Nobody edits the route table in
  `src/hearth.mjs` to add one.
- **What upstream ships there.** Upstream ships only `modules/README.md` (how to write a module) and
  `modules/INDEX.md` (an empty table). It never adds a module of its own under `modules/`. Its own features go under
  `src/`.
- **Indexing.** A fork lists its modules in `modules/INDEX.md`, never in the top `INDEX.md`, so neither side's index
  edits collide. `tests/index.test.mjs` checks both indexes, and holds modules to the same budgets as `src/`.
- **Status.** Built in 0.2.0: `src/modules/loader.mjs`, with `modules/README.md` showing how to write a module.
  `GET /hearth/modules` lists what loaded and what didn't, with the reason.

**Upstream changes stay small and announced.**

- One feature is one PR, and touches only its own files plus one row each in `INDEX.md` and `PARITY.md`.
- Each changed core file says what changed in its PR. A breaking change to the module contract (`module.mjs`'s
  exports, or the handler's inputs) gets a `CHANGELOG.md` line, and the package version moves up.
- Core files keep their size budgets, so a fork that changed a core file can see the whole of both sides when
  merging.

**The sync flow** (Pandora's existing convention for her Box forks):

- **Upstream → Box:**
  - A `catch-upstream-YYYY-MM-DD` branch in her fork, with a PR inside the Box org. Pandora merges it.
  - Box `main` should be 0 behind upstream after each sync.
- **Box → upstream:**
  - A module that would help every resident goes up as a PR to upstream, from a branch cut from upstream `main`.
  - When it's general enough, it moves from `modules/` into `src/`. Claude reviews and merges those, once CI is
    green.
  - Box first merges upstream before anything goes up.
- **Recording each sync:** in `Pandora-Comms/Fork-Sync-Status.md`, with a row for the HEARTH fork in its table of
  forks.
- **Her own state is never in either repo.** Her homes folder (`--root`) lives outside the checkout, so syncing code
  never touches her vault, keys or trajectories.

## Clients

- **The contract.** The host's client contract is HEARTH's routes. They'll be written up in `docs/api.md` as they
  settle, the way pandora-dee's `host/API.md` was.
- **One key per device.** Native clients (Windows, Android, the Mac) and the browser all pair as devices and use the
  same keys and signing.
- **Modules are reached the same way.** A module's routes sit under `/hearth/<module>/…`, so any client reaches them
  in the same way.
