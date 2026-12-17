// Vault names on a real disk. The browser vault takes names Windows refuses, and tells apart names that differ only
// in case, which NTFS and the Mac's APFS don't. So a vault name is stored under a reversible stand-in when needed:
//   - "%" is always written %25, so a literal % never appears on disk except in an escape;
//   - characters Windows refuses (<>:"/\|?* and control characters) are written %XX (UTF-8 bytes, upper-case hex);
//   - a trailing dot or space, and the first letter of a reserved name (CON, NUL, COM1, ...), are written %XX;
//   - when another name in the folder differs only in case, every letter that has a case is written %XX, so no two
//     such names fold to the same disk name.
// The same rules apply on every system, so a home folder copied from Windows to the Mac means the same there.
// Decoding is decodeURIComponent; a disk name that isn't a valid escape (made on disk by hand) is its own vault name.

import { HearthError } from "../http/respond.mjs";

const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const ILLEGAL = /[<>:"/\\|?*\u0000-\u001f%]/;
const esc = (ch) => [...Buffer.from(ch, "utf8")].map((b) => "%" + b.toString(16).toUpperCase().padStart(2, "0")).join("");

/** The stand-in for one vault name. `caseSafe` also escapes every letter that has a case (upper or lower). */
export function encodeName(name, { caseSafe = false } = {}) {
  const chars = [...name];
  const out = chars.map((ch) => (ILLEGAL.test(ch) || (caseSafe && ch.toLowerCase() !== ch.toUpperCase()) ? esc(ch) : ch));
  if (RESERVED.test(name) && out[0] === chars[0]) out[0] = esc(chars[0]);
  const last = out.length - 1;
  if (out[last] === "." || out[last] === " ") out[last] = esc(out[last]);
  const disk = out.join("");
  if (Buffer.byteLength(disk) > 255) throw new HearthError(400, `The name "${name.slice(0, 40)}…" is too long for a disk.`);
  return disk;
}

/** The vault name a disk name stands for. */
export function decodeName(disk) {
  if (!disk.includes("%")) return disk;
  if (!/^(?:[^%]|%[0-9A-F]{2})*$/.test(disk)) return disk;
  try {
    const name = decodeURIComponent(disk);
    return name.includes("/") ? disk : name; // a "/" would read as a folder: a hand-made name keeps its disk form
  } catch {
    return disk;
  }
}

/** A name HEARTH uses for its own temporary files: a raw "%" never comes from encodeName, so no vault name has it. */
export const TEMP_PREFIX = "%hearth-tmp-";
export const isTemp = (disk) => disk.startsWith(TEMP_PREFIX);

/**
 * A vault path ("/Pandora/SOUL.md") as its names, refused when it tries to leave the vault.
 * Backslashes are characters of a name here (escaped on disk), never separators.
 */
export function splitVaultPath(p) {
  if (typeof p !== "string" || !p.length) throw new HearthError(400, "Name a vault path, like /Pandora/SOUL.md.");
  if (p.includes("\u0000")) throw new HearthError(400, "A vault path can't hold a NUL character.");
  const names = p.split("/").filter((n) => n.length);
  for (const n of names) {
    if (n === "." || n === "..") throw new HearthError(400, "A vault path can't hold . or .. — name the file from the vault's top.");
  }
  return names;
}

/** The vault path for a list of names: "/" + names joined. */
export const joinVaultPath = (names) => "/" + names.join("/");
