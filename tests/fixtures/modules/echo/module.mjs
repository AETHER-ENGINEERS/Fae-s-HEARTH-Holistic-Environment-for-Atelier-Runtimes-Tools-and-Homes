// A test module: echoes what it is given, with the home and module it ran in (tests/modules.test.mjs).
export default {
  name: "echo",
  routes: {
    "POST /say": { run: ({ body, home, module }) => ({ said: body.text, home: home.id, module: module.name }) },
    "GET /about": { home: false, run: ({ who }) => ({ about: "echo", who: who.kind }) },
  },
  tools: { say: { description: "Say it back", run: async (args) => ({ said: args.text }) } },
  async start({ log }) {
    log("started");
  },
};
