import { parseArgs } from "node:util";
import { loadHarnessConfig } from "../../core/config.js";
import { guardStatePath, loadGuardState, observeToolCall, saveGuardState, validateGuardConfig, } from "../../core/guard.js";
import { appendLedgerEntry } from "../../core/ledger.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { DEFAULT_MAX_INLINE_CHARS } from "../../core/types.js";
import { executeBoundedCommand, resolveSpillRoot, } from "../../core/verify.js";
function splitDashDash(argv) {
    const idx = argv.indexOf("--");
    if (idx === -1)
        return { flags: argv, cmdParts: [] };
    return {
        flags: argv.slice(0, idx),
        cmdParts: argv.slice(idx + 1),
    };
}
export async function runRunCommand(argv) {
    const { flags, cmdParts } = splitDashDash(argv);
    const { values, positionals } = parseArgs({
        args: flags,
        allowPositionals: true,
        options: {
            timeout: { type: "string" },
            "max-inline-chars": { type: "string" },
            "spill-dir": { type: "string" },
            "no-spill": { type: "boolean", default: false },
            record: { type: "boolean", default: false },
            agent: { type: "string", default: process.env.AGENT_HARNESS_AGENT ?? "unknown" },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage: agent-harness run [options] -- <command...>",
            "  --timeout <ms>            Cooperative timeout + process-tree kill",
            `  --max-inline-chars <n>    Spill output above N chars (default: ${DEFAULT_MAX_INLINE_CHARS})`,
            "  --spill-dir <path>        Override spill directory",
            "  --no-spill                Disable spill truncation",
            "  --record                  Record outcome in .agents/harness-ledger.jsonl",
            "  --json                    Print structured JSON result",
        ].join("\n"));
        return 0;
    }
    const commandTokens = cmdParts.length > 0 ? cmdParts : positionals;
    if (commandTokens.length === 0) {
        console.error("Missing command. Usage: agent-harness run -- <command...>");
        return 1;
    }
    const command = commandTokens.join(" ");
    const projectRoot = resolveProjectRoot(values.cwd);
    const cfg = loadHarnessConfig(projectRoot);
    const timeoutMs = values.timeout !== undefined
        ? Number(values.timeout)
        : cfg.verify?.timeoutMs;
    if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
        console.error(`Invalid --timeout "${values.timeout}": must be positive ms`);
        return 1;
    }
    const maxInlineChars = values["max-inline-chars"] !== undefined
        ? Number(values["max-inline-chars"])
        : cfg.spill?.maxInlineChars ?? DEFAULT_MAX_INLINE_CHARS;
    if (!Number.isInteger(maxInlineChars) || maxInlineChars < 64) {
        console.error(`Invalid --max-inline-chars "${values["max-inline-chars"]}": must be integer >= 64`);
        return 1;
    }
    const spillRoot = resolveSpillRoot(projectRoot, values["spill-dir"]);
    const result = await executeBoundedCommand(command, {
        cwd: projectRoot,
        timeoutMs,
        maxInlineChars,
        spillRoot,
        namespace: projectRoot,
        suggestedName: "run.log",
        noSpill: Boolean(values["no-spill"]),
    });
    // Advisory repeat-command loop guard (tracks identical repeated runs in short TTL cache).
    const guardCfg = validateGuardConfig(cfg.guard);
    const statePath = guardStatePath(projectRoot, "cli:run");
    const prev = loadGuardState(statePath, 15 * 60 * 1000);
    const { nextState, decision } = observeToolCall(prev, {
        toolName: "cli:run",
        args: { command },
        isError: result.exitCode !== 0,
    }, guardCfg);
    saveGuardState(statePath, nextState);
    let ledgerId;
    if (values.record) {
        const rec = appendLedgerEntry(projectRoot, {
            kind: "verify",
            scope: "workspace",
            agent: values.agent,
            status: result.exitCode === 0 ? "verified" : "open",
            summary: `${result.exitCode === 0 ? "PASS" : "FAIL"} (${result.durationMs}ms): ${command}`.slice(0, 240),
            evidence: {
                cmd: command.slice(0, 300),
                exitCode: result.exitCode,
                ...(result.spill.ref ? { spill: result.spill.ref.locator } : {}),
            },
        }, { redactSecrets: true });
        ledgerId = rec.entry.id;
    }
    if (values.json) {
        console.log(JSON.stringify({
            ...result,
            ledgerId,
            repeatCount: decision.count,
            reminder: decision.reminder,
        }, null, 2));
        return result.exitCode;
    }
    if (result.spill.text) {
        process.stdout.write(result.spill.text);
        if (!result.spill.text.endsWith("\n"))
            process.stdout.write("\n");
    }
    if (result.spill.warning) {
        console.error(`[agent-harness warning] ${result.spill.warning}`);
    }
    if (decision.reminder) {
        console.error(`\n[agent-harness repeat-guard]\n${decision.reminder}`);
    }
    return result.exitCode;
}
