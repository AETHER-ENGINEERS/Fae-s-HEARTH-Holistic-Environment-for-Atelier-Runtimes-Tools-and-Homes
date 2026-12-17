// Keys stay out. Harvested from pandora-dee host/backup.cjs @ de00390 (KEY_NAMES, isKey, leaveKeysOut, herKeys).
// Two kinds of keys, kept apart:
//   - the person's: keys they configured in the Atelier's settings (model providers, bridges, the backup server).
//     A backup carries them only when "Include API keys" was ticked; then they go to the home's write-only
//     keys/atelier-keys.json, never served back. Without the tick, any found anyway are left out, by name.
//   - hers: her nsec, wallets, her own API keys, wherever she keeps them in her own space. Anything in the vault named
//     like a key (or in a place the house lists) is never read, moved, overwritten or exported by a backup.

// the page's SECRET_KEYS (app/modules/extras/02-backup.js), and the other tokens a page's settings hold
export const KEY_NAMES = new Set(["ollamaKey", "groqKey", "oaiKey", "lcppKey", "ollayaKey", "mcpSecrets", "secrets", "vecToken",
  "aicKey", "dcToken", "embedKey", "sshHosts", "abToken", "abPass", "sidecarToken", "seasidePair", "apiToken"]);
const KEYLIKE = /(?:key|keys|token|tokens|secret|secrets|pass|passphrase|password|nsec|privkey|seed)$/i;

/** True for a setting that holds a key: by its name, or named like one and holding something. */
export const isKey = (k, v) => KEY_NAMES.has(k) || (KEYLIKE.test(k) && v != null && typeof v !== "boolean" && typeof v !== "number" && v !== "");

/** Split an object into what may travel (`out`) and the keys found in it (`keys`, by name). */
export function leaveKeysOut(obj) {
  const out = {};
  const keys = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (isKey(k, v)) {
      if (v !== "" && v != null) keys[k] = v;
    } else out[k] = v;
  }
  return { out, keys };
}

const HER_EXT = /\.(?:nsec|key|keys|pem|p12|pfx|kdbx|keystore|jks|age|gpg|asc|wallet|seed)$/i;
const HER_NAME = /^(?:id_(?:rsa|ed25519|ecdsa|dsa)(?:\.pub)?|\.env(?:\..+)?|nsec1.*|\.ssh|\.gnupg|\.secrets?|\.keys?)$/i;
const HER_WORD = /(?:^|[-_. ])(?:wallet|wallets|keys|keyring|keychain|secret|secrets|credential|credentials|nsec|seed ?phrase)(?:[-_. ]|$)/i;

/**
 * (vaultPath) → true for her own keys' places: named like keys, or inside a place listed in `places`.
 * Only names are looked at; such a place's contents are never read.
 */
export function herKeys(places = []) {
  const norm = (x) => ("/" + String(x || "").split("/").filter(Boolean).join("/")).toLowerCase();
  const listed = (Array.isArray(places) ? places : []).map(norm).filter((x) => x !== "/");
  return (vp) => {
    const v = norm(vp);
    if (v === "/") return false;
    if (listed.some((l) => v === l || v.startsWith(l + "/"))) return true;
    return v.split("/").filter(Boolean).some((seg) => HER_EXT.test(seg) || HER_NAME.test(seg) || HER_WORD.test(seg));
  };
}
