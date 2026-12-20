import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AGENT_IDS } from "../core/types.js";
export function buildSurfaceRegistry(homeDir = os.homedir()) {
    return {
        antigravity: {
            id: "antigravity",
            displayName: "Antigravity",
            globalSkillDir: path.join(homeDir, ".gemini", "config", "skills", "agent-harness"),
            projectSkillDir: path.join(".agents", "skills", "agent-harness"),
            globalRuleFile: path.join(homeDir, ".gemini", "config", "GEMINI.md"),
            projectRuleFile: "GEMINI.md",
            mcpConfigPath: path.join(homeDir, ".gemini", "config", "mcp_config.json"),
            mcpConfigKey: "mcpServers",
            notes: "Antigravity 1.5.26+ defaults client MCP servers to lazy loading; Global Skill + CLI works with zero MCP overhead.",
        },
        codex: {
            id: "codex",
            displayName: "Codex CLI",
            globalSkillDir: path.join(homeDir, ".codex", "skills", "agent-harness"),
            projectSkillDir: path.join(".agents", "skills", "agent-harness"),
            globalRuleFile: path.join(homeDir, ".codex", "AGENTS.md"),
            projectRuleFile: "AGENTS.md",
            ruleCapChars: 32768,
            hooksFile: path.join(".codex", "hooks.json"),
            hookEvents: [
                "PreToolUse",
                "PostToolUse",
                "UserPromptSubmit",
                "SessionStart",
                "Stop",
            ],
            mcpConfigPath: path.join(homeDir, ".codex", "config.toml"),
            notes: "Codex truncates AGENTS.md silently at 32,768 bytes; keep pointer block <= 350 chars.",
        },
        claude: {
            id: "claude",
            displayName: "Claude Code",
            globalSkillDir: path.join(homeDir, ".claude", "skills", "agent-harness"),
            projectSkillDir: path.join(".claude", "skills", "agent-harness"),
            globalRuleFile: path.join(homeDir, ".claude", "CLAUDE.md"),
            projectRuleFile: "CLAUDE.md",
            hooksFile: path.join(".claude", "settings.json"),
            hookEvents: [
                "PreToolUse",
                "PostToolUse",
                "UserPromptSubmit",
                "SessionStart",
                "Stop",
            ],
            mcpConfigPath: ".mcp.json",
            mcpConfigKey: "mcpServers",
        },
        cursor: {
            id: "cursor",
            displayName: "Cursor",
            globalSkillDir: path.join(homeDir, ".cursor", "skills", "agent-harness"),
            projectSkillDir: path.join(".cursor", "skills", "agent-harness"),
            projectRuleFile: path.join(".cursor", "rules", "agent-harness.mdc"),
            mcpConfigPath: path.join(".cursor", "mcp.json"),
            mcpConfigKey: "mcpServers",
        },
        windsurf: {
            id: "windsurf",
            displayName: "Windsurf",
            globalSkillDir: path.join(homeDir, ".codeium", "windsurf", "skills", "agent-harness"),
            projectRuleFile: path.join(".windsurf", "rules", "agent-harness.md"),
            mcpConfigPath: path.join(homeDir, ".codeium", "windsurf", "mcp_config.json"),
            mcpConfigKey: "mcpServers",
        },
        gemini: {
            id: "gemini",
            displayName: "Gemini CLI",
            globalSkillDir: path.join(homeDir, ".gemini", "skills", "agent-harness"),
            globalRuleFile: path.join(homeDir, ".gemini", "GEMINI.md"),
            projectRuleFile: "GEMINI.md",
            mcpConfigPath: path.join(homeDir, ".gemini", "settings.json"),
            mcpConfigKey: "mcpServers",
        },
    };
}
export function parseAgentList(raw) {
    if (!raw || !raw.trim())
        return [];
    const items = raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    const out = [];
    for (const item of items) {
        if (item === "all")
            return [...AGENT_IDS];
        if (!AGENT_IDS.includes(item)) {
            throw new Error(`Unknown agent "${item}". Expected one of: ${AGENT_IDS.join(", ")}, all`);
        }
        if (!out.includes(item))
            out.push(item);
    }
    return out;
}
export function detectInstalledAgents(homeDir = os.homedir()) {
    const markers = {
        antigravity: path.join(homeDir, ".gemini", "config"),
        codex: path.join(homeDir, ".codex"),
        claude: path.join(homeDir, ".claude"),
        cursor: path.join(homeDir, ".cursor"),
        windsurf: path.join(homeDir, ".codeium", "windsurf"),
        gemini: path.join(homeDir, ".gemini"),
    };
    return AGENT_IDS.filter((id) => fs.existsSync(markers[id]));
}
