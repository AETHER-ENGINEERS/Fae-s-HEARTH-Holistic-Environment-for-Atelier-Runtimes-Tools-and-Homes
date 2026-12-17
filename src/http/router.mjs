// The route table: "METHOD /path" (under HEARTH's prefix) → { open?, run(ctx) }. An open route answers anyone;
// every other route needs someone HEARTH trusts (auth/) and a home they may enter (homes/registry.mjs).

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
  return (method, sub) => {
    const methods = byPath.get(sub);
    if (!methods) return null;
    return methods.get(method) || "method";
  };
}
