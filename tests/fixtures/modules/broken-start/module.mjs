// A test module whose start() fails, so it must be left out with the reason (tests/modules.test.mjs).
export default {
  name: "broken-start",
  routes: { "GET /x": { home: false, run: () => ({}) } },
  async start() {
    throw new Error("no spark");
  },
};
