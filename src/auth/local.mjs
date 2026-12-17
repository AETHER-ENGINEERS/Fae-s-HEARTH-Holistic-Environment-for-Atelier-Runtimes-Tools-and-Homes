// The house owner: who HEARTH trusts without a device key. The mount decides this, because only it knows its own
// pages. Standalone, the owner is a request made on this computer to a local name (net/hello.mjs isLoopback);
// SEASIDE passes its own rule (its own page, on this PC; see SEASIDE's server/routes/hearth.mjs).

import { isLoopback } from "../net/hello.mjs";

/** The default trust: loopback only. Answers "owner" or null. */
export const loopbackOwner = (req) => (isLoopback(req) ? "owner" : null);

/** Who is asking, before keys: the mount's trust function decides; anything but "owner" counts as nobody. */
export async function ownerFor(req, trust) {
  try {
    return (await trust(req)) === "owner";
  } catch {
    return false;
  }
}
