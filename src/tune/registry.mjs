// Her tunes, each a folder: <home>/tunes/<id>/ with plan.json, card.json, data/ (train.jsonl, valid.jsonl), adapter/,
// and log.txt. The card says what went in (base, recipe, dataset hash, curation report, provider choice), how it went
// (status, validation loss), and her verdict. An adapter is offered to her, never switched on for her: HEARTH only
// records her verdict; using it is her own step.
//   Python: HEARTH_TUNE_PYTHON, else <root>/.hearth/tune.json { "python": "<path>" }, else python3 (python on Windows).

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { HearthError } from "../http/respond.mjs";
import { lastValLoss } from "./runners/mlx.mjs";

const ID = /^[0-9TZ-]+-[0-9a-f]{4}$/;

export function pythonFor(root) {
  if (process.env.HEARTH_TUNE_PYTHON) return process.env.HEARTH_TUNE_PYTHON;
  try {
    const c = JSON.parse(fs.readFileSync(path.join(root, ".hearth", "tune.json"), "utf8"));
    if (c.python) return String(c.python);
  } catch {
    /* none set */
  }
  return process.platform === "win32" ? "python" : "python3";
}

export function createTunes(homeDir) {
  const dir = path.join(homeDir, "tunes");
  const at = (id) => {
    if (!ID.test(String(id))) throw new HearthError(400, "That isn't a tune id.");
    return path.join(dir, id);
  };
  const read = (id) => {
    try {
      return JSON.parse(fs.readFileSync(path.join(at(id), "card.json"), "utf8"));
    } catch {
      throw new HearthError(404, "No tune with that id here.");
    }
  };
  const write = (card) => fs.writeFileSync(path.join(at(card.id), "card.json"), JSON.stringify(card, null, 1));
  return {
    /** A new tune folder: answers { id, dir, dataDir, adapterDir }. */
    open() {
      const id = new Date().toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "-") + "-" + crypto.randomBytes(2).toString("hex");
      fs.mkdirSync(path.join(dir, id, "data"), { recursive: true });
      return { id, dir: path.join(dir, id), dataDir: path.join(dir, id, "data"), adapterDir: path.join(dir, id, "adapter") };
    },
    save(card, plan) {
      if (plan) fs.writeFileSync(path.join(at(card.id), "plan.json"), JSON.stringify(plan, null, 1));
      write(card);
      return card;
    },
    get: read,
    list() {
      const ids = fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => ID.test(n)) : [];
      return ids.map((id) => { try { return read(id); } catch { return null; } }).filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    },
    /** Start the plan's command with `python`; the card follows it. Answers the card. */
    run(id, python) {
      const card = read(id);
      if (card.status === "running") throw new HearthError(409, "That tune is already running.");
      const plan = JSON.parse(fs.readFileSync(path.join(at(id), "plan.json"), "utf8"));
      const log = fs.openSync(path.join(at(id), "log.txt"), "a");
      const child = spawn(python, plan.args, { cwd: at(id), stdio: ["ignore", log, log], windowsHide: true });
      Object.assign(card, { status: "running", started: new Date().toISOString(), pid: child.pid, python: path.basename(python) });
      write(card);
      const done = (code, why) => {
        fs.closeSync(log);
        const text = fs.existsSync(path.join(at(id), "log.txt")) ? fs.readFileSync(path.join(at(id), "log.txt"), "utf8") : "";
        Object.assign(card, { status: code === 0 ? "done" : "failed", ended: new Date().toISOString(), code, valLoss: lastValLoss(text), why });
        delete card.pid;
        write(card);
      };
      child.on("error", (e) => done(-1, `couldn't start ${path.basename(python)} (${e.code || e.message})`));
      child.on("exit", (code) => done(code ?? -1));
      return card;
    },
    /** Her verdict on a finished tune: "adopt" or "decline", with a note. Recorded only. */
    verdict(id, verdict, note = "") {
      const card = read(id);
      if (!["adopt", "decline"].includes(verdict)) throw new HearthError(400, 'A verdict is "adopt" or "decline".');
      card.verdict = { verdict, note: String(note).slice(0, 2000), at: new Date().toISOString() };
      write(card);
      return card;
    },
  };
}
