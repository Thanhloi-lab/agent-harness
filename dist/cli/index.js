#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { installProjectHooks } from "../adapters/hooks.js";
import { coerceBoundaryArgs } from "../core/heal.js";
import { LEDGER_KINDS, LEDGER_SCOPES, LEDGER_STATUSES, } from "../core/types.js";
import { runDoctorCommand } from "./commands/doctor.js";
import { runGcCommand } from "./commands/gc.js";
import { runGuardCommand } from "./commands/guard.js";
import { runHistoryCommand } from "./commands/history.js";
import { runInitCommand } from "./commands/init.js";
import { runInstallCommand } from "./commands/install.js";
import { runLogCommand } from "./commands/log.js";
import { runMcpCommand } from "./commands/mcp.js";
import { runProfileCommand } from "./commands/profile.js";
import { runReflectCommand } from "./commands/reflect.js";
import { runRunCommand } from "./commands/run.js";
import { runSetupMcpCommand } from "./commands/setup-mcp.js";
import { runStatusCommand } from "./commands/status.js";
import { runUninstallCommand } from "./commands/uninstall.js";
import { runVerifyCommand } from "./commands/verify.js";
const LOG_HEAL_SCHEMA = {
    fields: {
        kind: { type: "string", enum: LEDGER_KINDS },
        scope: { type: "string", enum: LEDGER_SCOPES },
        status: { type: "string", enum: LEDGER_STATUSES },
        agent: { type: "string" },
        summary: { type: "string", freeText: true },
        tags: { type: "array", itemsType: "string" },
        files: { type: "array", itemsType: "string" },
        evidence: { type: "object" },
        lesson: { type: "object" },
    },
};
function readVersion() {
    let cur = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 6; i++) {
        const pkg = path.join(cur, "package.json");
        if (fs.existsSync(pkg)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(pkg, "utf8"));
                if (parsed.version)
                    return parsed.version;
            }
            catch {
                break;
            }
        }
        const parent = path.dirname(cur);
        if (parent === cur)
            break;
        cur = parent;
    }
    return "0.1.0";
}
function printHelp() {
    console.log([
        `agent-harness v${readVersion()} — Standalone Global Agent Harness`,
        "",
        "Usage: agent-harness <command> [options]   (alias: ahar)",
        "",
        "Setup & Diagnostics:",
        "  install     1-command setup: Global Skill (+ current project if inside a repo)",
        "  uninstall   1-command clean revert: removes skills, pointers, hooks, MCP & harness files",
        "  init        Granular setup for Global Skill and/or .agents/ project files",
        "  setup-mcp   Configure optional 4-tool stdio Micro-MCP (opt-in)",
        "  doctor      Check Node version, profile cap, ledger integrity, and hooks",
        "  status      Show compact profile budget, open handoffs, overlaps, and spills",
        "",
        "Boundary Hygiene & Verification (Pillar 1):",
        "  run         Run command with spill locator, cooperative timeout, and loop hint",
        "  verify      Run configured/detected verification command(s) and record result",
        "  guard       Lifecycle hook handler for Claude Code / Codex repeat-tool guard",
        "  gc          Remove expired spill and ephemeral cache files",
        "",
        "History & Reflection (Pillars 2 & 3):",
        "  log         Append validated, secret-checked entry to .agents/harness-ledger.jsonl",
        "  history     Bounded multi-source query (ledger, git, verify, opt-in transcripts)",
        "  profile     Show or validate .agents/HARNESS_PROFILE.md (<= 1,500 chars)",
        "  reflect     Collect evidence bundle or validate/promote grounded lessons",
        "  mcp         Start optional stdio Micro-MCP server (4 non-overlapping tools)",
    ].join("\n"));
}
export async function runCli(argv) {
    const [cmd, ...rest] = argv;
    if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") {
        printHelp();
        return 0;
    }
    if (cmd === "--version" || cmd === "-v" || cmd === "version") {
        console.log(readVersion());
        return 0;
    }
    try {
        switch (cmd) {
            case "install":
                return await runInstallCommand(rest);
            case "uninstall":
            case "revert":
                return await runUninstallCommand(rest);
            case "init":
                return await runInitCommand(rest, { installHooks: installProjectHooks });
            case "doctor":
                return await runDoctorCommand(rest);
            case "status":
                return await runStatusCommand(rest);
            case "profile":
                return await runProfileCommand(rest);
            case "log":
                return await runLogCommand(rest, {
                    healPayload: (raw) => coerceBoundaryArgs(raw, LOG_HEAL_SCHEMA).value,
                });
            case "run":
                return await runRunCommand(rest);
            case "verify":
                return await runVerifyCommand(rest);
            case "guard":
                return await runGuardCommand(rest);
            case "gc":
                return await runGcCommand(rest);
            case "history":
                return await runHistoryCommand(rest);
            case "reflect":
                return await runReflectCommand(rest);
            case "setup-mcp":
                return await runSetupMcpCommand(rest);
            case "mcp":
                return await runMcpCommand(rest, readVersion());
            default:
                console.error(`Unknown command "${cmd}". Run \`agent-harness --help\` for available commands.`);
                return 1;
        }
    }
    catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`Error: ${msg}`);
        return 1;
    }
}
function isExecutedDirectly() {
    if (!process.argv[1])
        return false;
    try {
        const argvReal = fs.realpathSync(path.resolve(process.argv[1]));
        const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
        return process.platform === "win32"
            ? argvReal.toLowerCase() === selfReal.toLowerCase()
            : argvReal === selfReal;
    }
    catch {
        return (path.resolve(process.argv[1]) ===
            path.resolve(fileURLToPath(import.meta.url)));
    }
}
if (isExecutedDirectly()) {
    runCli(process.argv.slice(2)).then((code) => {
        process.exitCode = code;
    }, (err) => {
        console.error(err instanceof Error ? err.message : String(err));
        process.exitCode = 1;
    });
}
