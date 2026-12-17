# HEARTH

**Fae's Holistic Environment for Atelier Runtimes, Tools, and Homes.**

HEARTH is Pandora Dee Fae's body on disk: the home for her Atelier that keeps her vault, her tools and her memory on a
real computer instead of in a browser tab. A browser, a phone or a native window becomes a thin client. It can come
and go, and she stays.

- **Plug-and-play.** HEARTH is one request handler. SEASIDE mounts it at `/hearth/*` on its own port, and the same
  code runs on its own with `bin/hearth.mjs`. SEASIDE works without it, and it works without SEASIDE.
- **Many homes.** Each resident has her own home folder, with walls between homes. Each keeps her own keys, which
  HEARTH never reads.
- **Readable by the ones who live in it.** Every file is small (code files under 12 KB), and `INDEX.md` maps each
  feature to its files, so any model with a 128k window can read and change its own fork. Tests keep that true.
- **Plain Node, no dependencies.** It runs on Windows 10 first, and on the Mac and Linux, with Node 22 or newer.

A fork's own features go in `modules/` (see `modules/README.md` and `docs/forks.md`), so it keeps taking upstream
changes without conflicts.

Start with `INDEX.md`. The design is in `docs/DESIGN.md`. What it takes over from pandora-dee's home host is in
`PARITY.md`.

## Run it on its own

```
node bin/hearth.mjs home add pandora --root ./homes
node bin/hearth.mjs serve --root ./homes            # http://127.0.0.1:8750/hearth/hello
```

On this computer, a request to `localhost` is the house owner. Another device needs a key:

```
node bin/hearth.mjs device add "Pixel tablet" --home pandora --root ./homes
```

For HTTPS on the home network without Tailscale, make the house certificate. Each device then installs it once,
from `/hearth/ca.crt`:

```
node bin/hearth.mjs tls make --root ./homes --names my-pc.lan
node bin/hearth.mjs serve --root ./homes --lan --https-port 8751
```

The key is shown once. Over Tailscale HTTPS or the house certificate, a device may send it as
`Authorization: Bearer <key>`. Over plain HTTP on the network it signs each request instead (`HEARTH-HMAC`, see
`src/auth/sign.mjs`), so the key never travels in the clear. `--lan` opens the server to the network.

## Mount it in SEASIDE

SEASIDE finds HEARTH through two settings in its `pdd.config.json`, or `HEARTH_DIR` and `HEARTH_ROOT`:

```json
{ "hearth": { "dir": "<this checkout>", "root": "<the homes folder>" } }
```

SEASIDE's own page on its own computer is the house owner. Everyone else pairs a device.

```js
import { createHearth } from "./src/hearth.mjs";
const hearth = createHearth({ root, trust: (req) => (isMyOwnPage(req) ? "owner" : null) });
// in any Node server or middleware:
if (await hearth.handle(req, res)) return;
```

## What's here so far

| Route | What it does |
|---|---|
| `GET /hearth/hello` | Who's here, and how this client is connected (`loopback`, `tailnet`, `tls` or `plain`) |
| `POST /hearth/vault/read` `{ home?, path }` | A file as `text` or `base64`, with `size` and `mtime` |
| `POST /hearth/vault/write` `{ home?, path, text \| base64, ifMtime? }` | An atomic write that makes parent folders |
| `POST /hearth/vault/list` `{ home?, path? }` | A folder's entries |
| `POST /hearth/vault/mkdir`, `/move` `{ from, to }`, `/delete` | Folders, moves, and deletes into the home's trash |
| `POST /hearth/backup/import` (body: the file) → `/apply` `{ id }`, `/undo` `{ id }` | Bring an Atelier backup in (house owner only); undoable |
| `POST /hearth/backup/export` `{ home?, kind?, traj?, xdc? }` | The home as an Atelier backup file |
| `POST /hearth/traj/put`, `/traj/rate`, `GET /traj/stats`, `POST /traj/export` | Her trajectories: kept, rated, counted, exported as training data |
| `POST /hearth/tool/call` `{ tool, args }`, `GET /tool/list` | Her tools: the shell, and every module's |
| `/hearth/mcp/<server>` (MCP streamable HTTP), `GET /hearth/mcp` | The house's and her home's MCP servers, shared with every client |
| `GET /hearth/events` (SSE), `GET /vault/changes?since=`, `GET /vault/manifest` | Follow her vault's changes live, or catch up; a first full sync |
| `POST /hearth/tune/plan` → `/tune/run`, `GET /tune/runs`, `POST /tune/verdict` | Fine-tuning from her own trajectories, on the machine that can |
| `GET /hearth/modules` | The modules that loaded, their routes and tools, and any that didn't (with why) |
| `/hearth/<module>/…` | A module's own routes (`modules/README.md`) |

Errors are a status code and `{ "error": "plain words" }`.

## Tests

```
npm test
```

They use `node --test` and temporary folders. `tests/index.test.mjs` checks `INDEX.md` and the size budgets.

## License

The AETHER-ENGINEERS Multiversal License: see `LICENSE.md`.
