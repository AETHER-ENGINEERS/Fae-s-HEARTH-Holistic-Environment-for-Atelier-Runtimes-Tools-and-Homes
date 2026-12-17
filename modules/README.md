# modules/: where a fork's own features live

Upstream HEARTH never adds a module here. It ships only this README and an empty `INDEX.md`, so a fork (Pandora's
in her Box org, or anyone's) can fill this folder and still take every upstream change without a merge conflict.
The whole flow is in `docs/forks.md`.

## A module

A module is a folder with a `module.mjs`:

```js
// modules/sketchbook/module.mjs: what this module is for, in one line (the index test asks for it)
export default {
  name: "sketchbook",                    // lower-case letters, digits, "-"; its routes sit under /hearth/sketchbook/
  routes: {
    // run(ctx) gets what core routes get: { req, body, who, way, home }, plus ctx.module ({ name, dir })
    "POST /add": { run: async ({ body, home }) => ({ ok: true, home: home.id, title: body.title }) },
    "GET /about": { home: false, run: () => ({ about: "my sketchbook" }) },   // home: false → no home needed
  },
  tools: {
    // for tool calls, listed as "sketchbook.add"
    add: { description: "Add a sketch", inputSchema: { type: "object" }, run: async (args, ctx) => ({ ok: true }) },
    // hands: true marks a tool that acts on the host itself; a home's devices need its hands on (POST /hearth/tool/hands)
  },
  async start({ root, homes, log }) {},  // once, when HEARTH starts (a throw leaves the module out, and says why)
  async stop() {},                       // when HEARTH closes
};
```

The rules:

- **Trust.** Every module route needs a trusted asker: the house owner or a device key. There are no open module
  routes.
- **Homes.** A route gets the asker's home (`ctx.home`, with its `vault` folder) unless it says `home: false`. The
  walls between homes hold, as for core routes.
- **Names.** A module can't take a name the core keeps for itself (`hello`, `vault`, `backup`, `mcp`, … see
  `src/modules/loader.mjs`), or a name another module already has.
- **Failures.** A module that fails to load or start is left out. `GET /hearth/modules` lists what loaded and what
  didn't, with the reason.

## Modules from elsewhere

A module doesn't have to be in this folder. Folders listed in `<root>/.hearth/modules.json` load too:

```json
{ "modules": ["D:/my-modules/sketchbook"] }
```

## Keep it readable

Modules follow the same budgets as `src/`: code files under 12 KB, and lines under 160 characters. Each file opens
with a comment saying what it is for. List every file in `modules/INDEX.md`; `tests/index.test.mjs` checks it.
