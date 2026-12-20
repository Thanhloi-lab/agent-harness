import fs from "node:fs";
import { parseArgs } from "node:util";
import { resolveProjectRoot } from "../../core/paths.js";
import { applyReflectionDraft, collectReflectionBundle, } from "../../core/reflect.js";
export async function runReflectCommand(argv) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            since: { type: "string" },
            input: { type: "string" },
            out: { type: "string" },
            promote: { type: "boolean", default: false },
            "dry-run": { type: "boolean", default: false },
            redact: { type: "boolean", default: false },
            agent: { type: "string", default: process.env.AGENT_HARNESS_AGENT ?? "unknown" },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    const sub = positionals[0] ?? "collect";
    if (values.help) {
        console.log([
            "Usage:",
            "  agent-harness reflect collect [--since 7d] [--out <path>] [--json]",
            "  agent-harness reflect apply --input <draft.json | -> [--promote] [--dry-run] [--redact] [--json]",
        ].join("\n"));
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    if (sub === "collect") {
        let sinceDays = 7;
        if (values.since) {
            const m = /^(\d+)d$/i.exec(values.since.trim());
            if (m)
                sinceDays = Number(m[1]);
            else if (Number.isFinite(Number(values.since)))
                sinceDays = Number(values.since);
        }
        const { bundle, cachePath } = collectReflectionBundle(projectRoot, {
            sinceDays,
            saveToCache: true,
        });
        if (values.out) {
            fs.writeFileSync(values.out, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
        }
        if (values.json) {
            console.log(JSON.stringify(bundle, null, 2));
            return 0;
        }
        console.log(`Reflection evidence bundle collected (${cachePath ?? "in-memory"})`);
        console.log(`- Profile: ${bundle.profile.chars}/${bundle.profile.maxChars} chars (${bundle.profile.remainingChars} remaining)`);
        console.log(`- Evidence: ${bundle.recentLedger.length} recent ledger entries, ${bundle.recentCommits.length} recent git commits`);
        console.log(`- Boundary: ${bundle.evidenceBoundary}`);
        return 0;
    }
    if (sub === "apply") {
        if (!values.input) {
            console.error("Missing --input <draft.json | ->");
            return 1;
        }
        const rawText = values.input === "-"
            ? fs.readFileSync(0, "utf8")
            : fs.readFileSync(values.input, "utf8");
        const parsed = JSON.parse(rawText);
        const res = applyReflectionDraft(projectRoot, parsed, {
            promote: Boolean(values.promote),
            dryRun: Boolean(values["dry-run"]),
            agent: values.agent,
            redactSecrets: Boolean(values.redact),
        });
        if (values.json) {
            console.log(JSON.stringify(res, null, 2));
            return 0;
        }
        if (res.action === "no_entry") {
            console.log(`NO_ENTRY: ${res.reason}`);
            return 0;
        }
        if (res.action === "dry_run") {
            console.log(`[dry-run] Valid reflection draft${res.promoted ? ` + promote (${res.profileCharsAfter}/${res.profileMaxChars} chars)` : ""}`);
            if (res.profileDiff) {
                if (res.profileDiff.replacedLine) {
                    console.log(`  - ${res.profileDiff.replacedLine}`);
                }
                console.log(`  + [${res.profileDiff.section}] ${res.profileDiff.addedLine}`);
            }
            return 0;
        }
        console.log(`Recorded lesson ${res.entry?.id} [${res.entry?.lesson?.verdict}/${res.entry?.lesson?.confidence}]${res.promoted ? ` and promoted to HARNESS_PROFILE.md (${res.profileCharsAfter}/${res.profileMaxChars} chars)` : ""}`);
        return 0;
    }
    console.error(`Unknown reflect subcommand "${sub}". Use "collect" or "apply".`);
    return 1;
}
