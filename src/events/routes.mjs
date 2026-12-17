// Following a home's changes, so a client stays in step without asking again and again.
//   GET /hearth/events?since=<seq>        Server-Sent Events: "id: <seq>", "event: vault" | "resync", "data: {…}".
//                                         Resumes from Last-Event-ID (or ?since). A comment every 25 s keeps it open.
//                                         A browser's EventSource can't send a key: read it with fetch() instead.
//   GET /hearth/vault/changes?since=<seq> → { seq, events, resync }   for clients that poll
//   GET /hearth/vault/manifest?path=/     → { seq, path, dirs, files: [{ path, size, mtime }] }   a first sync
// "resync" means: some changes are no longer kept (or a backup was brought in), so read the manifest again.
// A home is watched from the first time a client asks about it, until HEARTH closes.

import { manifest } from "../vault/manifest.mjs";
import { watchVault } from "./watch.mjs";

const BEAT_MS = 25000;

export function createEventRoutes({ bus }) {
  const watching = new Map(); // home id → stop()
  const watch = (home) => {
    if (!watching.has(home.id)) watching.set(home.id, watchVault(home.vault, (e) => bus.emit(home.id, e)));
  };
  const line = (e) => `id: ${e.seq}\nevent: ${e.type === "resync" ? "resync" : "vault"}\ndata: ${JSON.stringify(e)}\n\n`;

  function events(req, home, since) {
    const queue = [];
    let wake = null;
    let open = true;
    const push = (piece) => {
      queue.push(piece);
      wake?.();
    };
    const stop = bus.listen(home.id, (e) => push(line(e)));
    const beat = setInterval(() => push(": still here\n\n"), BEAT_MS);
    req.on("close", () => {
      open = false;
      wake?.();
    });
    const back = bus.since(home.id, since);
    if (back.resync) push(line({ seq: back.seq, type: "resync" }));
    else for (const e of back.events) push(line(e));
    return (async function* () {
      try {
        yield `retry: 3000\n: hearth ${home.id} at ${bus.seq(home.id)}\n\n`;
        while (open) {
          while (queue.length) yield queue.shift();
          if (open) await new Promise((r) => (wake = r));
          wake = null;
        }
      } finally {
        stop();
        clearInterval(beat);
      }
    })();
  }

  return {
    routes: {
      "GET /events": {
        run({ req, body, home }) {
          watch(home);
          const since = req.headers["last-event-id"] ?? body.since ?? bus.seq(home.id);
          return { stream: events(req, home, since), type: "text/event-stream; charset=utf-8" };
        },
      },
      "GET /vault/changes": {
        run({ body, home }) {
          watch(home);
          return bus.since(home.id, body.since);
        },
      },
      "GET /vault/manifest": {
        async run({ body, home }) {
          watch(home);
          const seq = bus.seq(home.id);
          return { seq, ...(await manifest(home.vault, body.path || "/")) };
        },
      },
    },
    /** Tell a home's clients to read everything again (after a backup is brought in or undone). */
    resync: (homeId) => bus.emit(homeId, { type: "resync" }),
    close() {
      for (const stop of watching.values()) stop();
      watching.clear();
    },
  };
}
