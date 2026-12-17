// Before her runs become training data: keys are always taken out, and (unless she chooses otherwise) the house's
// addresses and this computer's names too, so a tuned model can't learn and repeat them. Patterns harvested from
// pandora-dee host/redact.cjs @ de00390. A backstop, not a guarantee: a paraphrase can't be caught by a pattern.

import os from "node:os";

const KEYS = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bnsec1[02-9ac-hj-np-z]{20,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];
const ADDRESSES = [
  // this computer, home networks, the tailnet
  new RegExp("\\b(?:https?:\\/\\/)?(?:localhost|127(?:\\.\\d{1,3}){3}|10(?:\\.\\d{1,3}){3}|192\\.168(?:\\.\\d{1,3}){2}|" +
    "172\\.(?:1[6-9]|2\\d|3[01])(?:\\.\\d{1,3}){2}|100\\.(?:6[4-9]|[7-9]\\d|1[01]\\d|12[0-7])(?:\\.\\d{1,3}){2})(?::\\d{2,5})?" +
    "(?:\\/[^\\s)\\]>\"']*)?", "gi"),
  /\b(?:https?:\/\/)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.ts\.net(?::\d{2,5})?(?:\/[^\s)\]>"']*)?/gi,
  /\[?\bf[cd][0-9a-f]{2}:[0-9a-f:]{2,}\]?(?::\d{2,5})?/gi,
];

/** A function that hides keys (always) and, with `addresses`, the house's addresses and this computer's names. */
export function createRedactor({ addresses = true, known = [] } = {}) {
  const words = new Set(known.filter((s) => String(s).length >= 4));
  if (addresses) {
    for (const w of [os.hostname(), os.userInfo().username]) if (w && w.length >= 4) words.add(w);
  }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const knownRe = words.size ? new RegExp([...words].sort((a, b) => b.length - a.length).map(esc).join("|"), "gi") : null;
  const one = (text) => {
    let t = String(text);
    for (const re of KEYS) t = t.replace(re, "[key]");
    if (addresses) for (const re of ADDRESSES) t = t.replace(re, "[address]");
    if (knownRe) t = t.replace(knownRe, "[hidden]");
    return t;
  };
  // every string in a run, wherever it sits (contents, tool arguments, thinking)
  const deep = (v) => (typeof v === "string" ? one(v) : Array.isArray(v) ? v.map(deep) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x)])) : v);
  return { text: one, run: (r) => ({ ...r, messages: deep(r.messages || []), tools: r.tools }) };
}
