// The shell tool: a real shell on the host, started in her home's vault folder. Harvested from pandora-dee
// host/home_host.cjs @ de00390 (findShell, shellArgs, runShell, host_shell). The shell runs as HEARTH's own account,
// which can reach every home, so a device may use it only when the house owner has put it in that home's hands
// (tools/hands.mjs); the house owner always may.
//   Which shell: HEARTH_SHELL, else Git Bash on Windows (cmd.exe without it), else bash, else sh.
//   $PANDORA_HOME and $HEARTH_HOME are the vault folder's full path. Output is capped; a time limit stops the whole
//   process tree (on Windows with taskkill, elsewhere by its process group).

import fs from "node:fs";
import { spawn } from "node:child_process";
import { HearthError } from "../http/respond.mjs";
import { splitVaultPath } from "../vault/names.mjs";
import { find } from "../vault/resolve.mjs";

const OUT_MAX = 50 * 1024;
const GIT_BASH = ["C:\\Program Files\\Git\\bin\\bash.exe", "C:\\Program Files (x86)\\Git\\bin\\bash.exe"];

/** The shell to run: the one asked for, else Git Bash on Windows (cmd.exe without it), else bash, else sh. */
export function findShell(asked = process.env.HEARTH_SHELL) {
  if (asked) return asked;
  if (process.platform === "win32") {
    for (const p of GIT_BASH) if (fs.existsSync(p)) return p;
    return process.env.ComSpec || "cmd.exe";
  }
  for (const p of ["/bin/bash", "/usr/bin/bash", "/bin/sh"]) if (fs.existsSync(p)) return p;
  return "sh";
}
export const shellArgs = (shell, command) => (/cmd(\.exe)?$/i.test(shell) ? ["/d", "/s", "/c", command] : ["-c", command]);

function stopTree(p) {
  if (process.platform === "win32") spawn("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true }).on("error", () => p.kill());
  else {
    try {
      process.kill(-p.pid, "SIGKILL");
    } catch {
      p.kill("SIGKILL");
    }
  }
}

/** Run a command in a home. Answers { code, stdout, stderr, ms, shell }. */
export async function runShell(home, { command, cwd = "/", timeout = 120 } = {}) {
  if (typeof command !== "string" || !command.trim()) throw new HearthError(400, "Give the shell a command.");
  const hit = await find(home.vault, splitVaultPath(cwd || "/"));
  if (!hit || !hit.stat.isDirectory()) throw new HearthError(400, `${cwd} isn't a folder in this vault.`);
  const shell = findShell();
  const ms = Math.min(Math.max(1, Number(timeout) || 120), 600) * 1000;
  return new Promise((resolve) => {
    const t0 = Date.now();
    let out = "";
    let err = "";
    let done = false;
    const env = { ...process.env, PANDORA_HOME: home.vault, HEARTH_HOME: home.vault, CHERE_INVOKING: "1" };
    const p = spawn(shell, shellArgs(shell, command), { cwd: hit.file, env, windowsHide: true, detached: process.platform !== "win32" });
    const cap = (s, d) => (s.length < OUT_MAX ? s + d : s);
    p.stdout.on("data", (d) => (out = cap(out, d)));
    p.stderr.on("data", (d) => (err = cap(err, d)));
    const timer = setTimeout(() => {
      err += `\n[stopped after ${ms / 1000} s]`;
      stopTree(p);
    }, ms);
    const finish = (code) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err, ms: Date.now() - t0, shell: shell.split(/[\\/]/).pop() });
    };
    p.on("error", (e) => {
      err += e.message;
      finish(-1);
    });
    p.on("close", (code) => finish(code ?? -1));
  });
}

export const shellTool = {
  description: "Run a command in a real shell on the host, in her vault folder. Relative paths are inside the vault; " +
    "$PANDORA_HOME is its full path. Answers the exit code, stdout and stderr.",
  inputSchema: {
    type: "object",
    properties: {
      command: { type: "string" },
      cwd: { type: "string", description: "a vault folder to start in, e.g. /Pandora (default /)" },
      timeout: { type: "number", description: "seconds, up to 600 (default 120)" },
    },
    required: ["command"],
  },
  hands: true, // a device needs the home's hands on (tools/hands.mjs)
  run: (args, { home }) => runShell(home, args),
};
