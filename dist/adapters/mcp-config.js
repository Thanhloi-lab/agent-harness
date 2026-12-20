import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { atomicWriteFileSync } from "../core/paths.js";
import { AGENT_IDS } from "../core/types.js";
import { buildSurfaceRegistry } from "./registry.js";
import { isEphemeralNpxPath, resolveDistCliPath, } from "./skill-installer.js";
export function buildMcpServerEntry(options = {}) {
    const pkg = options.packageName ??
        process.env.AGENT_HARNESS_NPX_SPEC ??
        "agent-harness";
    const cliPath = resolveDistCliPath();
    const forceNpx = Boolean(options.useNpx) || isEphemeralNpxPath(cliPath);
    if (forceNpx) {
        if (process.platform === "win32") {
            return { command: "cmd", args: ["/c", "npx", "-y", pkg, "mcp"] };
        }
        return { command: "npx", args: ["-y", pkg, "mcp"] };
    }
    return {
        command: process.execPath,
        args: [cliPath, "mcp"],
    };
}
export function formatCodexTomlSnippet(entry) {
    const argsList = entry.args.map((a) => JSON.stringify(a)).join(", ");
    return [
        "[mcp_servers.agent-harness]",
        `command = ${JSON.stringify(entry.command)}`,
        `args = [${argsList}]`,
        "",
    ].join("\n");
}
export function setupMcpConfigs(options) {
    const homeDir = options.homeDir ?? os.homedir();
    const registry = buildSurfaceRegistry(homeDir);
    const entry = buildMcpServerEntry({
        useNpx: options.useNpx,
        packageName: options.packageName,
    });
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const manualSnippets = [];
    for (const id of options.agents) {
        const spec = registry[id];
        if (!spec.mcpConfigPath)
            continue;
        const absTarget = path.isAbsolute(spec.mcpConfigPath)
            ? spec.mcpConfigPath
            : path.join(options.projectRoot, spec.mcpConfigPath);
        if (id === "codex" || absTarget.endsWith(".toml")) {
            const snippet = formatCodexTomlSnippet(entry);
            const existed = fs.existsSync(absTarget);
            const cur = existed ? fs.readFileSync(absTarget, "utf8") : "";
            if (cur.includes("[mcp_servers.agent-harness]")) {
                actions.push({
                    action: "skip",
                    target: absTarget,
                    detail: `Codex MCP entry already present in ${absTarget}`,
                });
            }
            else {
                manualSnippets.push({ agent: id, target: absTarget, snippet });
                if (!dryRun) {
                    const next = `${cur.trimEnd()}${cur.trim() ? "\n\n" : ""}${snippet}`;
                    atomicWriteFileSync(absTarget, next, { backup: existed });
                }
                actions.push({
                    action: existed ? "update" : "create",
                    target: absTarget,
                    detail: `Append [mcp_servers.agent-harness] TOML block`,
                });
            }
            continue;
        }
        const key = spec.mcpConfigKey ?? "mcpServers";
        const existed = fs.existsSync(absTarget);
        let doc = {};
        if (existed) {
            const raw = fs.readFileSync(absTarget, "utf8").trim();
            if (raw) {
                doc = JSON.parse(raw);
            }
        }
        const servers = doc[key] && typeof doc[key] === "object" && !Array.isArray(doc[key])
            ? { ...doc[key] }
            : {};
        const prev = servers["agent-harness"];
        if (JSON.stringify(prev) === JSON.stringify(entry)) {
            actions.push({
                action: "skip",
                target: absTarget,
                detail: `Micro-MCP config for ${spec.displayName} (unchanged)`,
            });
            continue;
        }
        servers["agent-harness"] = entry;
        doc[key] = servers;
        const nextJson = `${JSON.stringify(doc, null, 2)}\n`;
        if (!dryRun) {
            atomicWriteFileSync(absTarget, nextJson, { backup: existed });
        }
        actions.push({
            action: existed ? "update" : "create",
            target: absTarget,
            detail: `Configure opt-in 4-tool Micro-MCP for ${spec.displayName}`,
        });
    }
    return { entry, actions, manualSnippets };
}
function stripCodexTomlSection(raw) {
    const normalized = raw.replace(/\r\n/g, "\n");
    const lines = normalized.split("\n");
    const header = "[mcp_servers.agent-harness]";
    const start = lines.findIndex((l) => l.trim() === header);
    if (start === -1)
        return { content: normalized, changed: false };
    let end = start + 1;
    while (end < lines.length && !/^\s*\[/.test(lines[end])) {
        end++;
    }
    const nextLines = [...lines.slice(0, start), ...lines.slice(end)];
    const collapsed = nextLines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return {
        content: collapsed ? `${collapsed}\n` : "",
        changed: true,
    };
}
/**
 * Surgically remove ONLY the `"agent-harness"` Micro-MCP entry from agent configs,
 * preserving all other configured MCP servers.
 */
export function removeMcpConfigs(options) {
    const homeDir = options.homeDir ?? os.homedir();
    const registry = buildSurfaceRegistry(homeDir);
    const agents = options.agents && options.agents.length > 0 ? options.agents : [...AGENT_IDS];
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const seenTargets = new Set();
    for (const id of agents) {
        const spec = registry[id];
        if (!spec.mcpConfigPath)
            continue;
        const absTarget = path.isAbsolute(spec.mcpConfigPath)
            ? spec.mcpConfigPath
            : path.join(options.projectRoot, spec.mcpConfigPath);
        if (seenTargets.has(absTarget) || !fs.existsSync(absTarget))
            continue;
        seenTargets.add(absTarget);
        if (id === "codex" || absTarget.endsWith(".toml")) {
            const raw = fs.readFileSync(absTarget, "utf8");
            const res = stripCodexTomlSection(raw);
            if (!res.changed)
                continue;
            if (!res.content.trim()) {
                if (!dryRun)
                    fs.unlinkSync(absTarget);
                actions.push({
                    action: "remove",
                    target: absTarget,
                    detail: "Remove Codex config.toml (contained only agent-harness MCP)",
                });
            }
            else {
                if (!dryRun)
                    atomicWriteFileSync(absTarget, res.content, { backup: true });
                actions.push({
                    action: "update",
                    target: absTarget,
                    detail: "Remove [mcp_servers.agent-harness] from Codex config.toml",
                });
            }
            continue;
        }
        const key = spec.mcpConfigKey ?? "mcpServers";
        let doc;
        try {
            doc = JSON.parse(fs.readFileSync(absTarget, "utf8"));
        }
        catch {
            continue;
        }
        const servers = doc[key];
        if (!servers ||
            typeof servers !== "object" ||
            Array.isArray(servers) ||
            !("agent-harness" in servers)) {
            continue;
        }
        const nextServers = { ...servers };
        delete nextServers["agent-harness"];
        const nextDoc = { ...doc };
        if (Object.keys(nextServers).length === 0) {
            delete nextDoc[key];
        }
        else {
            nextDoc[key] = nextServers;
        }
        if (Object.keys(nextDoc).length === 0) {
            if (!dryRun)
                fs.unlinkSync(absTarget);
            actions.push({
                action: "remove",
                target: absTarget,
                detail: `Remove ${path.basename(absTarget)} (contained only agent-harness MCP)`,
            });
        }
        else {
            if (!dryRun) {
                atomicWriteFileSync(absTarget, `${JSON.stringify(nextDoc, null, 2)}\n`, {
                    backup: true,
                });
            }
            actions.push({
                action: "update",
                target: absTarget,
                detail: `Remove agent-harness Micro-MCP from ${spec.displayName}`,
            });
        }
    }
    return { actions };
}
