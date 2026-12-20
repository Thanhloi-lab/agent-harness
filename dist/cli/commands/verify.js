import { parseArgs } from "node:util";
import { loadHarnessConfig } from "../../core/config.js";
import { appendLedgerEntry } from "../../core/ledger.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { DEFAULT_MAX_INLINE_CHARS } from "../../core/types.js";
import { detectVerifyCommands, executeBoundedCommand, resolveSpillRoot, } from "../../core/verify.js";
export async function runVerifyCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            record: { type: "boolean", default: false },
            timeout: { type: "string" },
            "max-inline-chars": { type: "string" },
            agent: { type: "string", default: process.env.AGENT_HARNESS_AGENT ?? "unknown" },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log("Usage: agent-harness verify [--record] [--timeout <ms>] [--max-inline-chars <n>] [--cwd <dir>] [--json]");
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    const detected = detectVerifyCommands(projectRoot);
    if (detected.commands.length === 0) {
        if (values.json) {
            console.log(JSON.stringify({ ok: false, reason: "no-verify-configured", source: "none", results: [] }));
        }
        else {
            console.error('No verify commands detected. Configure ".agents/harness.json" with { "verify": { "commands": ["..."] } }.');
        }
        return 2;
    }
    const cfg = loadHarnessConfig(projectRoot);
    const timeoutMs = values.timeout !== undefined
        ? Number(values.timeout)
        : cfg.verify?.timeoutMs ?? 120_000;
    const maxInlineChars = values["max-inline-chars"] !== undefined
        ? Number(values["max-inline-chars"])
        : cfg.verify?.maxInlineChars ??
            cfg.spill?.maxInlineChars ??
            DEFAULT_MAX_INLINE_CHARS;
    const spillRoot = resolveSpillRoot(projectRoot);
    const results = [];
    let overallExit = 0;
    for (let i = 0; i < detected.commands.length; i++) {
        const cmd = detected.commands[i];
        const res = await executeBoundedCommand(cmd, {
            cwd: projectRoot,
            timeoutMs,
            maxInlineChars,
            spillRoot,
            namespace: projectRoot,
            suggestedName: `verify-${i + 1}.log`,
        });
        results.push(res);
        if (res.exitCode !== 0) {
            overallExit = res.exitCode;
            break;
        }
    }
    let ledgerId;
    if (values.record) {
        const failed = results.find((r) => r.exitCode !== 0);
        const totalMs = results.reduce((sum, r) => sum + r.durationMs, 0);
        const summaryCmds = results.map((r) => r.command).join(" && ");
        const rec = appendLedgerEntry(projectRoot, {
            kind: "verify",
            scope: "workspace",
            agent: values.agent,
            status: overallExit === 0 ? "verified" : "open",
            summary: `${overallExit === 0 ? "PASS" : "FAIL"} verify (${totalMs}ms): ${summaryCmds}`.slice(0, 240),
            evidence: {
                cmd: (failed?.command ?? summaryCmds).slice(0, 300),
                exitCode: overallExit,
                ...(failed?.spill.ref
                    ? { spill: failed.spill.ref.locator }
                    : results[results.length - 1]?.spill.ref
                        ? { spill: results[results.length - 1].spill.ref.locator }
                        : {}),
            },
        }, { redactSecrets: true });
        ledgerId = rec.entry.id;
    }
    if (values.json) {
        console.log(JSON.stringify({
            ok: overallExit === 0,
            source: detected.source,
            exitCode: overallExit,
            ledgerId,
            results,
        }, null, 2));
        return overallExit;
    }
    for (const r of results) {
        const tag = r.exitCode === 0 ? "PASS" : "FAIL";
        console.log(`[${tag}] ${r.command} (${r.durationMs}ms, exit=${r.exitCode})`);
        if (r.exitCode !== 0 && r.spill.text) {
            process.stdout.write(r.spill.text);
            if (!r.spill.text.endsWith("\n"))
                process.stdout.write("\n");
        }
    }
    if (ledgerId) {
        console.log(`Recorded verify outcome in ledger: ${ledgerId}`);
    }
    return overallExit;
}
