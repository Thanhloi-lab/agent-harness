import fs from "node:fs";
import { parseArgs } from "node:util";
import { appendLedgerEntry } from "../../core/ledger.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { LEDGER_KINDS, LEDGER_SCOPES, LEDGER_STATUSES, } from "../../core/types.js";
function parseEvidenceFlag(raw) {
    if (!raw || !raw.trim())
        return undefined;
    const trimmed = raw.trim();
    if (trimmed.startsWith("{")) {
        return JSON.parse(trimmed);
    }
    const ev = {};
    for (const part of trimmed.split(",")) {
        const idx = part.indexOf(":");
        if (idx === -1) {
            ev.ref = part.trim();
            continue;
        }
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (!v)
            continue;
        if (k === "commit")
            ev.commit = v;
        else if (k === "ref")
            ev.ref = v;
        else if (k === "cmd")
            ev.cmd = v;
        else if (k === "spill")
            ev.spill = v;
        else if (k === "excerpt")
            ev.excerpt = v;
        else if (k === "exit" || k === "exitCode") {
            const n = Number(v);
            if (Number.isInteger(n))
                ev.exitCode = n;
        }
    }
    return Object.keys(ev).length > 0 ? ev : undefined;
}
export async function runLogCommand(argv, opts = {}) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            kind: { type: "string" },
            scope: { type: "string", default: "workspace" },
            status: { type: "string" },
            agent: { type: "string", default: process.env.AGENT_HARNESS_AGENT ?? "unknown" },
            summary: { type: "string" },
            tags: { type: "string" },
            files: { type: "string" },
            evidence: { type: "string" },
            json: { type: "string" },
            redact: { type: "boolean", default: false },
            cwd: { type: "string" },
            out: { type: "string", default: "text" },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage: agent-harness log --kind <kind> --summary <text> [options]",
            `  --kind     ${LEDGER_KINDS.join(" | ")}`,
            `  --scope    ${LEDGER_SCOPES.join(" | ")} (default: workspace)`,
            `  --status   ${LEDGER_STATUSES.join(" | ")}`,
            "  --agent    agent id (default: $AGENT_HARNESS_AGENT or unknown)",
            "  --tags     comma-separated tags",
            "  --files    comma-separated repo-relative paths",
            '  --evidence "commit:abc,ref:hl_...,exit:0" or JSON object',
            "  --json     full JSON object or @path/to/file.json",
            "  --redact   automatically redact detected secrets instead of rejecting",
        ].join("\n"));
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    let payload;
    if (values.json) {
        const rawJson = values.json.startsWith("@")
            ? fs.readFileSync(values.json.slice(1), "utf8")
            : values.json;
        payload = JSON.parse(rawJson);
    }
    else {
        payload = {
            kind: values.kind,
            scope: values.scope,
            status: values.status,
            agent: values.agent,
            summary: values.summary,
            tags: values.tags
                ? values.tags.split(",").map((s) => s.trim()).filter(Boolean)
                : undefined,
            files: values.files
                ? values.files.split(",").map((s) => s.trim()).filter(Boolean)
                : undefined,
            evidence: parseEvidenceFlag(values.evidence),
        };
    }
    const prepared = opts.healPayload ? opts.healPayload(payload) : payload;
    const res = appendLedgerEntry(projectRoot, prepared, {
        redactSecrets: Boolean(values.redact),
    });
    if (values.out === "json") {
        console.log(JSON.stringify(res.entry, null, 2));
    }
    else {
        const redNote = res.redactedCount > 0 ? ` (redacted ${res.redactedCount} secret(s))` : "";
        console.log(`Logged ${res.entry.id} [${res.entry.kind}/${res.entry.scope}] ${res.entry.summary}${redNote}`);
    }
    return 0;
}
