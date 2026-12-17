// What changed in each home, numbered: a ring of the latest events per home, and whoever is listening. A client that
// was away asks for what came after the last number it saw; if that has already left the ring, it is told to resync.
//   emit(home, event) → the numbered event     since(home, seq) → { seq, events, resync }     listen(home, fn) → stop()

const KEEP = 2000;

export function createBus() {
  const homes = new Map(); // home → { seq, ring: [], listeners: Set }
  const of = (home) => {
    if (!homes.has(home)) homes.set(home, { seq: 0, ring: [], listeners: new Set() });
    return homes.get(home);
  };
  return {
    emit(home, event) {
      const h = of(home);
      const e = { seq: ++h.seq, at: Date.now(), ...event };
      h.ring.push(e);
      if (h.ring.length > KEEP) h.ring.splice(0, h.ring.length - KEEP);
      for (const fn of h.listeners) {
        try {
          fn(e);
        } catch {
          /* one listener's trouble isn't the others' */
        }
      }
      return e;
    },
    /** Events after `seq`. `resync` is true when some of them are no longer kept (start over from the manifest). */
    since(home, seq = 0) {
      const h = of(home);
      const n = Number(seq) || 0;
      const first = h.ring[0]?.seq ?? h.seq + 1;
      return { seq: h.seq, events: h.ring.filter((e) => e.seq > n), resync: n < h.seq && n < first - 1 };
    },
    seq: (home) => of(home).seq,
    listen(home, fn) {
      const h = of(home);
      h.listeners.add(fn);
      return () => h.listeners.delete(fn);
    },
    listening: (home) => of(home).listeners.size,
  };
}
