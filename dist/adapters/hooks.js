import fs from "node:fs";
import path from "node:path";
import { loadHarnessConfig } from "../core/config.js";
import { guardStatePath, loadGuardState, observeToolCall, saveGuardState, validateGuardConfig, } from "../core/guard.js";
import { atomicWriteFileSync } from "../core/paths.js";
import { isEphemeralNpxPath, resolveDistCliPath, } from "./skill-installer.js";
const VALID_HOOK_EVENTS = new Set([
    "PreToolUse",
    "PostToolUse",
    "UserPromptSubmit",
    "SessionStart",
    "PermissionRequest",
    "PreCompact",
    "PostCompact",
    "SubagentStart",
    "SubagentStop",
    "Stop",
]);
export function validateHooksDocument(doc) {
    const errs = [];
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
        return ["Hooks file must be a top-level JSON object"];
    }
    const hooks = doc.hooks;
    if (!hooks || typeof hooks !== "object" || Array.isArray(hooks)) {
        return ['Hooks file must contain a top-level "hooks" object'];
    }
    for (const [event, entries] of Object.entries(hooks)) {
        if (!VALID_HOOK_EVENTS.has(event)) {
            errs.push(`Unknown hook event "${event}"; expected PascalCase event from: ${[...VALID_HOOK_EVENTS].join(", ")}`);
            continue;
        }
        if (!Array.isArray(entries)) {
            errs.push(`hooks.${event} must be an array of matcher entries`);
            continue;
        }
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i];
            if (!entry || typeof entry !== "object" || !Array.isArray(entry.hooks)) {
                errs.push(`hooks.${event}[${i}] must have a "hooks" array`);
                continue;
            }
            for (const h of entry.hooks) {
                if (!h || typeof h !== "object" || h.type !== "command") {
                    errs.push(`hooks.${event}[${i}] hook entry must have type="command"`);
                }
                else if (typeof h.command !== "string" || !h.command.trim()) {
                    errs.push(`hooks.${event}[${i}] command must be a non-empty string`);
                }
            }
        }
    }
    return errs;
}
function buildHookCommand(agent, options = {}) {
    const cliPath = resolveDistCliPath();
    if (isEphemeralNpxPath(cliPath)) {
        const spec = options.pkgSpec ?? process.env.AGENT_HARNESS_NPX_SPEC ?? "agent-harness";
        return `npx -y ${spec} guard hook --agent ${agent}`;
    }
    const nodeBin = process.execPath;
    return `"${nodeBin}" "${cliPath}" guard hook --agent ${agent}`;
}
function upsertHookEvent(doc, event, command) {
    doc.hooks ??= {};
    const list = (doc.hooks[event] ??= []);
    const marker = "guard hook --agent";
    for (const entry of list) {
        for (const h of entry.hooks ?? []) {
            if (h.command?.includes(marker)) {
                if (h.command === command)
                    return false;
                h.command = command;
                return true;
            }
        }
    }
    list.push({
        matcher: event === "PostToolUse" ? ".*" : undefined,
        hooks: [{ type: "command", command }],
    });
    return true;
}
export function installProjectHooks(options) {
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const targets = [];
    if (options.agents.includes("claude")) {
        targets.push({ agent: "claude", rel: path.join(".claude", "settings.json") });
    }
    if (options.agents.includes("codex")) {
        targets.push({ agent: "codex", rel: path.join(".codex", "hooks.json") });
    }
    for (const t of targets) {
        const absPath = path.join(options.projectRoot, t.rel);
        const existed = fs.existsSync(absPath);
        let doc = {};
        if (existed) {
            doc = JSON.parse(fs.readFileSync(absPath, "utf8"));
        }
        const cmd = buildHookCommand(t.agent, { pkgSpec: options.pkgSpec });
        const changed1 = upsertHookEvent(doc, "PostToolUse", cmd);
        const changed2 = upsertHookEvent(doc, "UserPromptSubmit", cmd);
        const errs = validateHooksDocument(doc);
        if (errs.length > 0) {
            throw new Error(`Invalid generated hooks config for ${t.rel}: ${errs.join("; ")}`);
        }
        if (!changed1 && !changed2) {
            actions.push({
                action: "skip",
                target: absPath,
                detail: `Repeat-tool guard hooks in ${t.rel} (unchanged)`,
            });
            continue;
        }
        const nextJson = `${JSON.stringify(doc, null, 2)}\n`;
        if (!dryRun) {
            atomicWriteFileSync(absPath, nextJson, { backup: existed });
        }
        actions.push({
            action: existed ? "update" : "create",
            target: absPath,
            detail: `Configure PostToolUse + UserPromptSubmit guard hooks in ${t.rel}`,
        });
    }
    return actions;
}
/**
 * Surgically remove only agent-harness guard hook entries from `.claude/settings.json`
 * and `.codex/hooks.json`, preserving any user-defined hooks and settings.
 */
export function removeProjectHooks(options) {
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const agents = options.agents && options.agents.length > 0 ? options.agents : ["claude", "codex"];
    const marker = "guard hook --agent";
    const targets = [];
    if (agents.includes("claude")) {
        targets.push({ agent: "claude", rel: path.join(".claude", "settings.json") });
    }
    if (agents.includes("codex")) {
        targets.push({ agent: "codex", rel: path.join(".codex", "hooks.json") });
    }
    for (const t of targets) {
        const absPath = path.join(options.projectRoot, t.rel);
        if (!fs.existsSync(absPath))
            continue;
        let doc;
        try {
            doc = JSON.parse(fs.readFileSync(absPath, "utf8"));
        }
        catch {
            continue;
        }
        if (!doc.hooks || typeof doc.hooks !== "object")
            continue;
        let changed = false;
        for (const [event, matchers] of Object.entries(doc.hooks)) {
            if (!Array.isArray(matchers))
                continue;
            const nextMatchers = [];
            for (const m of matchers) {
                if (!m || !Array.isArray(m.hooks)) {
                    nextMatchers.push(m);
                    continue;
                }
                const filtered = m.hooks.filter((h) => !h?.command?.includes(marker));
                if (filtered.length !== m.hooks.length)
                    changed = true;
                if (filtered.length > 0) {
                    nextMatchers.push({ ...m, hooks: filtered });
                }
            }
            if (nextMatchers.length === 0) {
                delete doc.hooks[event];
            }
            else {
                doc.hooks[event] = nextMatchers;
            }
        }
        if (!changed)
            continue;
        if (Object.keys(doc.hooks).length === 0) {
            delete doc.hooks;
        }
        if (Object.keys(doc).length === 0) {
            if (!dryRun)
                fs.unlinkSync(absPath);
            actions.push({
                action: "remove",
                target: absPath,
                detail: `Remove ${t.rel} (contained only agent-harness guard hooks)`,
            });
        }
        else {
            if (!dryRun) {
                atomicWriteFileSync(absPath, `${JSON.stringify(doc, null, 2)}\n`, {
                    backup: true,
                });
            }
            actions.push({
                action: "update",
                target: absPath,
                detail: `Remove agent-harness guard hooks from ${t.rel}`,
            });
        }
    }
    return actions;
}
/**
 * Process one stdin JSON lifecycle event from Claude Code or Codex hooks.
 * Advisory only: returns `{}` on normal calls or `{ systemMessage / additionalContext }`
 * at thresholds [3, 5, 8]. Never blocks a tool call.
 */
export function handleHookEvent(agent, rawStdin, projectRoot, nowMs = Date.now()) {
    const trimmed = rawStdin.trim();
    if (!trimmed)
        return { stdoutJson: {} };
    let payload;
    try {
        payload = JSON.parse(trimmed);
    }
    catch {
        return { stdoutJson: {} };
    }
    const eventName = payload.hook_event_name ?? payload.event ?? "PostToolUse";
    const sessionKey = `${agent}:${payload.session_id ?? "default"}`;
    const stateFile = guardStatePath(projectRoot, sessionKey);
    if (eventName === "UserPromptSubmit") {
        saveGuardState(stateFile, null);
        return { stdoutJson: {} };
    }
    if (!payload.tool_name)
        return { stdoutJson: {} };
    const cfg = loadHarnessConfig(projectRoot);
    const guardCfg = validateGuardConfig(cfg.guard);
    const prev = loadGuardState(stateFile, 30 * 60 * 1000, nowMs);
    const responseIsError = payload.is_error === true ||
        (typeof payload.tool_response === "object" &&
            payload.tool_response !== null &&
            payload.tool_response.is_error === true);
    const { nextState, decision } = observeToolCall(prev, {
        toolName: payload.tool_name,
        args: payload.tool_input ?? {},
        isError: responseIsError,
    }, guardCfg, nowMs);
    saveGuardState(stateFile, nextState);
    if (!decision.reminder)
        return { stdoutJson: {} };
    return {
        reminder: decision.reminder,
        stdoutJson: {
            hookSpecificOutput: {
                hookEventName: "PostToolUse",
                additionalContext: decision.reminder,
            },
        },
    };
}
