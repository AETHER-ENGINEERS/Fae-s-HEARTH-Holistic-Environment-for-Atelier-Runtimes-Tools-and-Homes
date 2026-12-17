// The route table: "METHOD /path" (under HEARTH's prefix) → { open?, run(ctx) }. An open route answers anyone;
// every other route needs someone HEARTH trusts (auth/) and a home they may enter (homes/registry.mjs).
// A key ending in "/*" ("POST /mcp/*") answers everything under that path; the rest of the path is the route's `rest`.

/**
 * @param {Record<string, { open?: boolean, run: Function }>} table
 * @returns {(method: string, sub: string) => ({ open?: boolean, run: Function } | null | "method")}
 *   the route, null when there is no such path, or "method" when the path exists with other methods
 */
export function createRouter(table) {
  const byPath = new Map();
  for (const [key, route] of Object.entries(table)) {
    const [method, sub] = key.split(" ");
    if (!byPath.has(sub)) byPath.set(sub, new Map());
    byPath.get(sub).set(method, route);
  }
  const stars = [...byPath.keys()].filter((k) => k.endsWith("/*")).map((k) => [k.slice(0, -1), byPath.get(k)]);
  return (method, sub) => {
    let methods = byPath.get(sub);
    let rest;
    if (!methods) {
      const hit = stars.find(([base]) => sub.startsWith(base) && sub.length > base.length);
      if (!hit) return null;
      [, methods] = hit;
      rest = sub.slice(hit[0].length);
    }
    const route = methods.get(method);
    if (!route) return "method";
    return rest === undefined ? route : { ...route, rest };
  };
}
