import readline from "node:readline";
import { validateWithFieldErrors } from "../core/heal.js";
import { queryHistory } from "../core/history.js";
import { appendLedgerEntry } from "../core/ledger.js";
import { resolveProjectRoot } from "../core/paths.js";
import { readProfile } from "../core/profile.js";
import { collectReflectionBundle } from "../core/reflect.js";
import { applySpillPolicy } from "../core/spill.js";
import { runWithTimeout } from "../core/timeout.js";
import { DEFAULT_HISTORY_LIMIT, DEFAULT_HISTORY_MAX_CHARS, DEFAULT_MAX_INLINE_CHARS, HISTORY_SOURCES, LEDGER_KINDS, LEDGER_SCOPES, LEDGER_STATUSES, } from "../core/types.js";
import { resolveSpillRoot } from "../core/verify.js";
/**
 * Strictly 4 non-overlapping tools (zero duplication with native file/edit/shell tools).
 * Total serialized schema budget is kept <= 1,600 chars (~400 tokens).
 */
export const MCP_TOOLS = [
    {
        name: "harness_profile_read",
        description: "Read bounded .agents/HARNESS_PROFILE.md and char budget.",
        inputSchema: {
            type: "object",
            properties: { cwd: { type: "string" } },
        },
    },
    {
        name: "harness_ledger_append",
        description: "Append validated entry to .agents/harness-ledger.jsonl.",
        inputSchema: {
            type: "object",
            required: ["kind", "summary"],
            properties: {
                cwd: { type: "string" },
                kind: { type: "string", enum: [...LEDGER_KINDS] },
                scope: { type: "string", enum: [...LEDGER_SCOPES] },
                status: { type: "string", enum: [...LEDGER_STATUSES] },
                agent: { type: "string" },
                summary: { type: "string" },
                tags: { type: "array", items: { type: "string" } },
                files: { type: "array", items: { type: "string" } },
                evidence: { type: "object" },
                redact: { type: "boolean" },
            },
        },
    },
    {
        name: "harness_history_query",
        description: "Bounded literal query over ledger, git, and verify logs.",
        inputSchema: {
            type: "object",
            properties: {
                cwd: { type: "string" },
                query: { type: "string" },
                sources: { type: "array", items: { type: "string" } },
                kind: { type: "string" },
                file: { type: "string" },
                since: { type: "string" },
                limit: { type: "integer" },
                maxChars: { type: "integer" },
                cursor: { type: "string" },
            },
        },
    },
    {
        name: "harness_reflect_collect",
        description: "Collect read-only evidence bundle for reflection.",
        inputSchema: {
            type: "object",
            properties: {
                cwd: { type: "string" },
                sinceDays: { type: "integer" },
            },
        },
    },
];
const TOOL_VALIDATION_SCHEMAS = {
    harness_profile_read: {
        fields: { cwd: { type: "string" } },
    },
    harness_ledger_append: {
        fields: {
            cwd: { type: "string" },
            kind: { type: "string", enum: LEDGER_KINDS, required: true },
            scope: { type: "string", enum: LEDGER_SCOPES },
            status: { type: "string", enum: LEDGER_STATUSES },
            agent: { type: "string" },
            summary: { type: "string", required: true, freeText: true },
            tags: { type: "array", itemsType: "string" },
            files: { type: "array", itemsType: "string" },
            evidence: { type: "object" },
            redact: { type: "boolean" },
        },
    },
    harness_history_query: {
        fields: {
            cwd: { type: "string" },
            query: { type: "string", freeText: true },
            sources: { type: "array", itemsType: "string" },
            kind: { type: "string" },
            file: { type: "string" },
            since: { type: "string" },
            limit: { type: "integer" },
            maxChars: { type: "integer" },
            cursor: { type: "string" },
        },
    },
    harness_reflect_collect: {
        fields: {
            cwd: { type: "string" },
            sinceDays: { type: "integer" },
        },
    },
};
const TOOL_TIMEOUT_MS = {
    harness_profile_read: 5_000,
    harness_ledger_append: 5_000,
    harness_history_query: 10_000,
    harness_reflect_collect: 10_000,
};
function wrapSpillText(projectRoot, toolName, raw, maxInlineChars = DEFAULT_MAX_INLINE_CHARS) {
    const spill = applySpillPolicy(raw, {
        maxInlineChars,
        spillRoot: resolveSpillRoot(projectRoot),
        namespace: `mcp:${projectRoot}`,
        suggestedName: `${toolName}.json`,
    });
    return spill.text;
}
export async function handleToolCall(name, rawArgs, defaultCwd) {
    const schema = TOOL_VALIDATION_SCHEMAS[name];
    if (!schema) {
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: `Unknown tool "${name}". Available tools: ${MCP_TOOLS.map((t) => t.name).join(", ")}`,
                },
            ],
        };
    }
    const checked = validateWithFieldErrors(rawArgs ?? {}, schema);
    if (!checked.ok) {
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: `Validation error for ${name}: ${checked.errors.join("; ")}`,
                },
            ],
        };
    }
    const args = checked.data;
    const projectRoot = resolveProjectRoot(typeof args.cwd === "string" ? args.cwd : defaultCwd);
    const timeoutMs = TOOL_TIMEOUT_MS[name] ?? 10_000;
    try {
        const payloadText = await runWithTimeout(timeoutMs, undefined, async () => {
            switch (name) {
                case "harness_profile_read": {
                    const p = readProfile(projectRoot);
                    return JSON.stringify({
                        exists: p.exists,
                        ok: p.validation.ok,
                        chars: p.validation.chars,
                        maxChars: p.validation.maxChars,
                        warnings: p.validation.warnings,
                        content: p.content,
                    }, null, 2);
                }
                case "harness_ledger_append": {
                    const res = appendLedgerEntry(projectRoot, {
                        kind: args.kind,
                        scope: args.scope ?? "workspace",
                        status: args.status,
                        agent: args.agent ?? "mcp",
                        summary: args.summary,
                        tags: args.tags,
                        files: args.files,
                        evidence: args.evidence,
                    }, { redactSecrets: Boolean(args.redact) });
                    return JSON.stringify({
                        id: res.entry.id,
                        healedFields: checked.healedFields,
                        redactedCount: res.redactedCount,
                        entry: res.entry,
                    }, null, 2);
                }
                case "harness_history_query": {
                    let sources;
                    if (Array.isArray(args.sources)) {
                        const bad = args.sources.filter((s) => !HISTORY_SOURCES.includes(s));
                        if (bad.length > 0) {
                            throw new Error(`Field "sources" has invalid entries [${bad.join(", ")}]; allowed: ${HISTORY_SOURCES.join(", ")}`);
                        }
                        sources = args.sources;
                    }
                    const res = queryHistory({
                        projectRoot,
                        query: typeof args.query === "string" ? args.query : undefined,
                        sources,
                        kind: typeof args.kind === "string" ? args.kind : undefined,
                        file: typeof args.file === "string" ? args.file : undefined,
                        since: typeof args.since === "string" ? args.since : undefined,
                        limit: typeof args.limit === "number"
                            ? args.limit
                            : DEFAULT_HISTORY_LIMIT,
                        maxChars: typeof args.maxChars === "number"
                            ? args.maxChars
                            : DEFAULT_HISTORY_MAX_CHARS,
                        cursor: typeof args.cursor === "string" ? args.cursor : undefined,
                    });
                    return JSON.stringify(res, null, 2);
                }
                case "harness_reflect_collect": {
                    const { bundle } = collectReflectionBundle(projectRoot, {
                        sinceDays: typeof args.sinceDays === "number" ? args.sinceDays : 7,
                        saveToCache: false,
                    });
                    return JSON.stringify(bundle, null, 2);
                }
                default:
                    throw new Error(`Unhandled tool ${name}`);
            }
        });
        const bounded = wrapSpillText(projectRoot, name, payloadText);
        return { content: [{ type: "text", text: bounded }] };
    }
    catch (err) {
        return {
            isError: true,
            content: [
                {
                    type: "text",
                    text: `Error in ${name}: ${err instanceof Error ? err.message : String(err)}`,
                },
            ],
        };
    }
}
export async function handleJsonRpcMessage(req, options) {
    const id = req.id ?? null;
    const method = req.method;
    // JSON-RPC notifications (no id) require no response.
    if (req.id === undefined) {
        return null;
    }
    if (!method || typeof method !== "string") {
        return {
            jsonrpc: "2.0",
            id,
            error: { code: -32600, message: "Invalid JSON-RPC request: missing method" },
        };
    }
    switch (method) {
        case "initialize": {
            const clientProto = typeof req.params?.protocolVersion === "string"
                ? req.params.protocolVersion
                : "2024-11-05";
            return {
                jsonrpc: "2.0",
                id,
                result: {
                    protocolVersion: clientProto,
                    capabilities: { tools: {} },
                    serverInfo: { name: "agent-harness", version: options.version },
                },
            };
        }
        case "ping":
            return { jsonrpc: "2.0", id, result: {} };
        case "tools/list":
            return {
                jsonrpc: "2.0",
                id,
                result: { tools: MCP_TOOLS },
            };
        case "tools/call": {
            const params = req.params ?? {};
            const name = typeof params.name === "string" ? params.name : "";
            const result = await handleToolCall(name, params.arguments, options.defaultCwd);
            return { jsonrpc: "2.0", id, result };
        }
        default:
            return {
                jsonrpc: "2.0",
                id,
                error: { code: -32601, message: `Method not found: ${method}` },
            };
    }
}
export async function startStdioMcpServer(options) {
    const rl = readline.createInterface({
        input: process.stdin,
        crlfDelay: Infinity,
    });
    const MAX_LINE_BYTES = 4 * 1024 * 1024;
    for await (const line of rl) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        if (Buffer.byteLength(trimmed, "utf8") > MAX_LINE_BYTES) {
            const errResp = {
                jsonrpc: "2.0",
                id: null,
                error: { code: -32600, message: "Request exceeds 4 MiB limit" },
            };
            process.stdout.write(`${JSON.stringify(errResp)}\n`);
            continue;
        }
        let req;
        try {
            req = JSON.parse(trimmed);
        }
        catch {
            const errResp = {
                jsonrpc: "2.0",
                id: null,
                error: { code: -32700, message: "Parse error: invalid JSON" },
            };
            process.stdout.write(`${JSON.stringify(errResp)}\n`);
            continue;
        }
        const resp = await handleJsonRpcMessage(req, options);
        if (resp) {
            process.stdout.write(`${JSON.stringify(resp)}\n`);
        }
    }
}
