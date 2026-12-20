import { parseArgs } from "node:util";
import { queryHistory, showHistoryItem } from "../../core/history.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { DEFAULT_HISTORY_LIMIT, DEFAULT_HISTORY_MAX_CHARS, HISTORY_SOURCES, } from "../../core/types.js";
function parseSources(raw) {
    if (!raw || !raw.trim())
        return undefined;
    const out = [];
    for (const part of raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
        if (!HISTORY_SOURCES.includes(part)) {
            throw new Error(`Unknown history source "${part}". Allowed: ${HISTORY_SOURCES.join(", ")}`);
        }
        if (!out.includes(part))
            out.push(part);
    }
    return out;
}
export async function runHistoryCommand(argv) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            query: { type: "string", short: "q" },
            sources: { type: "string" },
            kind: { type: "string" },
            scope: { type: "string" },
            agent: { type: "string" },
            file: { type: "string" },
            since: { type: "string" },
            limit: { type: "string" },
            "max-chars": { type: "string" },
            cursor: { type: "string" },
            transcript: { type: "string", multiple: true },
            context: { type: "string" },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage:",
            "  agent-harness history [--query <text>] [--sources ledger,git,verify] [--kind <k>] [--scope <s>] [--file <f>] [--since 7d] [--limit 15] [--max-chars 4000] [--cursor <tok>] [--transcript <path>] [--json]",
            "  agent-harness history show <id|git:sha> [--context 2] [--json]",
        ].join("\n"));
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    if (positionals[0] === "show") {
        const id = positionals[1];
        if (!id) {
            console.error("Usage: agent-harness history show <id|git:sha> [--context 2]");
            return 1;
        }
        const shown = showHistoryItem(projectRoot, id, {
            context: values.context !== undefined ? Number(values.context) : 2,
            maxChars: values["max-chars"] !== undefined ? Number(values["max-chars"]) : 6000,
        });
        if (values.json) {
            console.log(JSON.stringify(shown, null, 2));
            return 0;
        }
        if (shown.kind === "git") {
            console.log(shown.details);
            return 0;
        }
        for (const b of shown.before) {
            console.log(`  [before] ${b.id} (${b.ts}) [${b.kind}] ${b.summary}`);
        }
        console.log(`> [TARGET] ${JSON.stringify(shown.target, null, 2)}`);
        for (const a of shown.after) {
            console.log(`  [after]  ${a.id} (${a.ts}) [${a.kind}] ${a.summary}`);
        }
        return 0;
    }
    const res = queryHistory({
        projectRoot,
        query: values.query ?? positionals[0],
        sources: parseSources(values.sources),
        kind: values.kind,
        scope: values.scope,
        agent: values.agent,
        file: values.file,
        since: values.since,
        limit: values.limit !== undefined ? Number(values.limit) : DEFAULT_HISTORY_LIMIT,
        maxChars: values["max-chars"] !== undefined
            ? Number(values["max-chars"])
            : DEFAULT_HISTORY_MAX_CHARS,
        cursor: values.cursor,
        transcripts: values.transcript,
    });
    if (values.json) {
        console.log(JSON.stringify(res, null, 2));
        return 0;
    }
    if (res.hits.length === 0) {
        console.log(`No history hits (sources read: ${res.coverage.sourcesRead.join(", ") || "none"}).`);
    }
    else {
        for (const h of res.hits) {
            const ts = h.ts ? h.ts.slice(0, 19).replace("T", " ") : "unknown-time";
            console.log(`[${h.source}:${h.kind}] ${h.id} (${ts}) — ${h.summary}`);
            if (h.snippet && h.snippet !== h.summary) {
                console.log(`    ${h.snippet}`);
            }
        }
    }
    const metaBits = [
        `sources=${res.coverage.sourcesRead.join(",") || "none"}`,
    ];
    if (res.coverage.corruptLines > 0) {
        metaBits.push(`corrupt=${res.coverage.corruptLines}`);
    }
    if (res.coverage.skipped.length > 0) {
        metaBits.push(`skipped=${res.coverage.skipped.join("; ")}`);
    }
    if (res.nextCursor) {
        metaBits.push(`nextCursor=${res.nextCursor}`);
    }
    console.log(`--- ${metaBits.join(" | ")}`);
    return 0;
}
