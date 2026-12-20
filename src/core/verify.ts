import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadHarnessConfig } from "./config.js";
import { applySpillPolicy, SPILL_DIR_REL } from "./spill.js";
import { createScopedDeadline, killProcessTree } from "./timeout.js";
import { DEFAULT_MAX_INLINE_CHARS, type SpillResult } from "./types.js";

export interface DetectedVerify {
  commands: string[];
  source: "config" | "package.json" | "cargo" | "go" | "pyproject" | "none";
}

export function detectVerifyCommands(projectRoot: string): DetectedVerify {
  const cfg = loadHarnessConfig(projectRoot);
  if (cfg.verify?.commands && cfg.verify.commands.length > 0) {
    return { commands: cfg.verify.commands, source: "config" };
  }

  const pkgPath = path.join(projectRoot, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, string>;
      };
      const cmds: string[] = [];
      if (pkg.scripts?.typecheck) cmds.push("npm run typecheck");
      if (
        pkg.scripts?.test &&
        !pkg.scripts.test.includes("no test specified")
      ) {
        cmds.push("npm test");
      }
      if (cmds.length > 0) return { commands: cmds, source: "package.json" };
    } catch {
      // ignore invalid package.json
    }
  }

  if (fs.existsSync(path.join(projectRoot, "Cargo.toml"))) {
    return { commands: ["cargo test"], source: "cargo" };
  }
  if (fs.existsSync(path.join(projectRoot, "go.mod"))) {
    return { commands: ["go test ./..."], source: "go" };
  }
  if (fs.existsSync(path.join(projectRoot, "pyproject.toml"))) {
    return { commands: ["pytest"], source: "pyproject" };
  }

  return { commands: [], source: "none" };
}

export interface CommandRunResult {
  command: string;
  exitCode: number;
  timedOut: boolean;
  durationMs: number;
  rawBytes: number;
  spill: SpillResult;
}

export function resolveSpillRoot(projectRoot: string, overrideDir?: string): string {
  const cfg = loadHarnessConfig(projectRoot);
  const chosen =
    overrideDir ?? process.env.AGENT_HARNESS_SPILL_DIR ?? cfg.spill?.dir;
  if (chosen) return path.resolve(projectRoot, chosen);
  return path.join(projectRoot, SPILL_DIR_REL);
}

/**
 * Execute a shell command with cooperative timeout (plus process-tree kill)
 * and bounded spill retention.
 */
export async function executeBoundedCommand(
  command: string,
  options: {
    cwd: string;
    timeoutMs?: number;
    maxInlineChars?: number;
    spillRoot: string;
    namespace: string;
    suggestedName?: string;
    noSpill?: boolean;
    signal?: AbortSignal;
  },
): Promise<CommandRunResult> {
  const started = Date.now();
  const maxInlineChars = options.maxInlineChars ?? DEFAULT_MAX_INLINE_CHARS;

  const isWin = process.platform === "win32";

  const deadline =
    options.timeoutMs !== undefined
      ? createScopedDeadline(options.signal, options.timeoutMs)
      : null;

  const chunks: Buffer[] = [];
  let timedOut = false;

  const exitCode = await new Promise<number>((resolve) => {
    const child = spawn(command, {
      cwd: options.cwd,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      detached: !isWin,
    });

    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => chunks.push(d));

    const onAbort = (): void => {
      if (deadline?.isOwnTimeout()) timedOut = true;
      killProcessTree(child);
    };

    const sig = deadline?.signal ?? options.signal;
    if (sig) {
      if (sig.aborted) onAbort();
      else sig.addEventListener("abort", onAbort, { once: true });
    }

    child.on("error", (err) => {
      chunks.push(Buffer.from(`\nSpawn error: ${err.message}\n`, "utf8"));
      sig?.removeEventListener("abort", onAbort);
      resolve(127);
    });

    child.on("close", (code) => {
      sig?.removeEventListener("abort", onAbort);
      if (timedOut) resolve(124);
      else resolve(code ?? 1);
    });
  });

  deadline?.dispose();
  const durationMs = Date.now() - started;
  const fullText = Buffer.concat(chunks).toString("utf8");
  const rawBytes = Buffer.byteLength(fullText, "utf8");

  const finalText = timedOut
    ? `${fullText}\n[HARNESS_TIMEOUT] Command timed out after ${options.timeoutMs}ms`
    : fullText;

  const spill = applySpillPolicy(finalText, {
    maxInlineChars,
    spillRoot: options.spillRoot,
    namespace: options.namespace,
    suggestedName: options.suggestedName ?? "cmd-output.log",
    skip: options.noSpill,
  });

  return {
    command,
    exitCode,
    timedOut,
    durationMs,
    rawBytes,
    spill,
  };
}
