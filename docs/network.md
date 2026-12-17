# HEARTH: the mount, the network, and trust

Part of the design (`docs/DESIGN.md`).

## 6. Plug-and-play: HEARTH in SEASIDE, and on its own

### One entry, two ways in

```js
import { createHearth } from "<hearth>/src/hearth.mjs";
const hearth = createHearth({ root, prefix: "/hearth", trust });
// in any Node http server or middleware:
if (await hearth.handle(req, res)) return;   // true when it answered
```

**Inside SEASIDE.** A small route file, `server/routes/hearth.mjs`, plus one line in `plugin.mjs`'s `handle()`
(next to `/paired/`):

- **Where HEARTH lives:** `pdd.config.json` gets `"hearth": { "dir": "<HEARTH checkout>", "root": "<homes folder>" }`,
  or the environment variables `HEARTH_DIR` and `HEARTH_ROOT`. SEASIDE loads it with a dynamic `import()`.
- **If it isn't there,** `/hearth/*` answers 404 with "HEARTH isn't set up on this SEASIDE" and the setting to
  change. SEASIDE works exactly as before: plug-and-play both ways.
- **`trust(req)`:** SEASIDE tells HEARTH when a request is SEASIDE's own page on this PC (`onThisPc` and
  `fromOwnPage`, the same rule `/api/desk` uses). That page is the house owner.
- **Everyone else** (a phone, the Mac, another program) needs a device key, the same as standalone.
- A row in SEASIDE's route table (`GET /api/`) says where `/hearth/*` goes.

**On its own.** `node bin/hearth.mjs serve --root <folder> --port 8750` (8741 is the old host's port, so it stays
free). It listens on loopback by default; `--lan` opens it to the network. It's the same handler, with
`trust = loopback only`.

### The routes, in brief

Every route is a POST with JSON in and JSON out. Errors are `{ "error": "plain words" }`, as in `host/API.md`.

| Route | First body | What it does |
|---|---|---|
| `GET /hearth/hello` | ★ | Who's here, the HEARTH version, how this client is connected (`docs/network.md`), and whether it's trusted |
| `POST /hearth/vault/read` `{home?, path}` | ★ | `{path, text}` or `{path, base64}`, plus `size` and `mtime` |
| `POST /hearth/vault/write` `{home?, path, text \| base64, ifMtime?}` | ★ | An atomic write that makes parent folders. `ifMtime` refuses to overwrite a newer copy. |
| `POST /hearth/vault/list` `{home?, path}` | ★ | A folder's entries |
| `POST /hearth/vault/search` | | Search across her notes |
| `GET /hearth/events` | | SSE: vault changes, for sync |
| `POST /hearth/backup/import` and `/export?traj=1&xdc=1` | | `docs/backup-and-tuning.md` |
| `POST /hearth/traj/put`, `/traj/rate`, `/traj/export` | | `docs/backup-and-tuning.md` |
| `POST /hearth/tune/plan`, `/tune/run`, `GET /tune/runs` | | `docs/backup-and-tuning.md` |
| `POST /hearth/tool/call` `{tool, args}` | | A shell first, then the rest |
| `/hearth/mcp/<server>` | | stdio MCP servers over streamable HTTP, shared by every SEASIDE client |

`home` may be left out when there's one home. A device belongs to one home and can never name another: those are
the walls. The house owner may name any home.

## 7. Windows 10 first, Mac from the start, and cleartext

### Windows and Mac differences, handled in `vault/names.mjs` and `vault/fsops.mjs`

- **Names.**
  - A browser vault allows names that Windows refuses: `<>:"|?*`, control characters, a trailing dot or space,
    `CON`, `NUL`, `COM1`, and the rest of the reserved names (with any extension).
  - A colon would make an NTFS alternate data stream, so it's always refused as a raw character.
  - Such a name is stored under a reversible stand-in: the refused character is written `%XX` (its UTF-8 bytes), and
    `%` itself is always `%25`, so the stand-in decodes back to the exact original with no lookup table. Export
    gives back the original, so the round trip in `docs/backup-and-tuning.md` holds.
- **Case.** NTFS and the Mac's default APFS both ignore case, and the browser vault doesn't, so `Notes.md` and
  `notes.md` would land on one file. The second gets a case-safe stand-in: every letter that has a case is written
  `%XX`, so no two such names fold to the same disk name, and it still decodes exactly.
- **The same rules everywhere.** Stand-ins are used on Linux too, so a home folder copied between Windows and the
  Mac means the same on both.
- **Paths.**
  - Every request path is resolved under the home's `vault/`.
  - `..`, absolute paths, drive letters and UNC paths are refused.
  - Symlinks that lead out of the home are refused.
- **Atomic writes.** HEARTH writes to a temp file in the same folder, then renames it over the old one. On Windows a
  rename can fail for a moment (`EPERM` or `EBUSY`, when an antivirus or indexer holds the file), so it retries
  with a short backoff before giving up in plain words.
- **Line endings.** File bytes are kept as they are: no CRLF conversion, ever. `.gitattributes` sets the repo's own
  files to `eol=lf` so tests don't differ by OS.
- **Services, later.** On Windows it starts at logon the way `host/service/` does. On the Mac it's a launchd agent.
  Both go in `bin/`.

### Cleartext: three ways in

The problem has four parts:

- **Plain HTTP on the LAN** can be read by anyone on that network.
- **Browsers** treat `http://192.168.x.x` as an insecure context: there's no `crypto.subtle`, no service worker, no
  clipboard writing, no microphone. And an HTTPS page can't fetch an HTTP address at all (mixed content).
- **Chrome** also asks before a public site may reach the LAN.
- **Android** apps (API level 28 and up) refuse cleartext unless their network security config allows it.

`GET /hearth/hello` always says which way this client came in (`via`), and lists the better ways in, in order:

| Way | How | What it gives |
|---|---|---|
| **A. Tailnet** (recommended) | `tailscale serve` → `https://<pc>.<tailnet>.ts.net` → SEASIDE's port. SEASIDE already allows `*.ts.net`. | A real certificate with nothing to install. A secure context everywhere, Android included. It works away from home too. |
| **B. House TLS** | HEARTH makes a house certificate authority (`net/ca.mjs`: openssl from Git for Windows or the Mac, or mkcert if present). SEASIDE opts in with `"https": true` in `pdd.config.json`, and Vite serves its one port over TLS with the house certificate. Each device installs the CA once, from `/hearth/ca.crt`. | A secure context on the LAN without Tailscale. The CA's private key never leaves `.hearth/`. |
| **C. Plain LAN** (for old devices) | Plain HTTP, as today. | Every request is **signed** (below), so it can't be forged or replayed, but it can be read. HEARTH refuses to send or receive keys, and refuses key-bearing tools, this way. |

**Signed requests** (`auth/sign.mjs`). These are for a device that isn't on loopback and doesn't have TLS:

```
Authorization: HEARTH-HMAC id=<device>,ts=<unix seconds>,nonce=<random>,sig=<base64url>
sig = HMAC-SHA256(device secret, METHOD \n path \n ts \n nonce \n sha256-hex(body))
```

- A request is accepted only within 5 minutes of `ts`, and each nonce only once.
- Over A or B, a plain `Authorization: Bearer <secret>` is accepted too.
- The client code ships a small pure-JS SHA-256 and HMAC, because an insecure page has no `crypto.subtle`.

**Pairing.** On loopback, the tailnet or house TLS, pairing is the PIN flow from `host/` (harvested). On plain LAN,
pairing works too, with a warning on the host, because the PIN and the new key could be sniffed there; the house can
turn it off with `"pairOverPlainLan": false`. For the first body, `hearth device add <name>` makes a key on the host
itself.

**Mixed content.** HEARTH serves the Atelier page from its own origin, so the page and its API are always the same
origin. An HTTPS page somewhere else (an artifact, a hosted page) uses address A. CORS answers only origins on the
house's allow-list, and adds `Access-Control-Allow-Private-Network: true` for them.

**Android.** `clients/android/network_security_config.xml` is a template that HEARTH's APK clients build with:

```xml
<network-security-config>
  <base-config cleartextTrafficPermitted="true">   <!-- way C, for LAN addresses: an IP range can't be listed -->
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />                    <!-- way B: the house CA, once installed on the phone -->
    </trust-anchors>
  </base-config>
</network-security-config>
```

The house CA is never built into a public APK (no house details in public pushes). A household that wants it built
in puts it in a gitignored file and builds its own copy.

## 8. Walls, keys and trust

- **Who can ask.** There are three kinds of asker: the house owner (SEASIDE's own page on this PC, or loopback when
  standalone), a device key bound to one home, and nobody. Nobody gets `hello` and nothing else.
- **Device keys** live in `.hearth/devices.json`. The secret is kept, because HMAC needs it, and the file is
  readable by HEARTH's own account only. Removing a device stops its key at once.
- **Her own keys** are out of HEARTH's reach entirely (`docs/DESIGN.md` §3).
- **Configured API keys** from an import with "include keys" go into `keys/`, which is write-only: they're never
  served back and never logged.
- **The log.** Every refusal, pairing, write and tool call is logged per home, without bodies or keys.
