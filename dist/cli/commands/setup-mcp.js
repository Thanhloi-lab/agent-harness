import { parseArgs } from "node:util";
import { buildMcpServerEntry, formatCodexTomlSnippet, setupMcpConfigs, } from "../../adapters/mcp-config.js";
import { parseAgentList } from "../../adapters/registry.js";
import { resolveProjectRoot } from "../../core/paths.js";
export async function runSetupMcpCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            agents: { type: "string" },
            print: { type: "boolean", default: false },
            "dry-run": { type: "boolean", default: false },
            "use-npx": { type: "boolean", default: false },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage: agent-harness setup-mcp [--agents antigravity,claude,codex,cursor] [--print] [--dry-run] [--use-npx]",
            "",
            "Opt-in only (OFF by default). Configures the minimal 4-tool stdio Micro-MCP server.",
        ].join("\n"));
        return 0;
    }
    const parsed = parseAgentList(values.agents);
    const agents = parsed.length > 0 ? parsed : ["antigravity"];
    const useNpx = Boolean(values["use-npx"]);
    if (values.print) {
        const entry = buildMcpServerEntry({ useNpx });
        console.log("# JSON (Antigravity / Claude / Cursor / Windsurf / Gemini):");
        console.log(JSON.stringify({ mcpServers: { "agent-harness": entry } }, null, 2));
        console.log("\n# TOML (Codex ~/.codex/config.toml):");
        console.log(formatCodexTomlSnippet(entry));
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    const dryRun = Boolean(values["dry-run"]);
    const res = setupMcpConfigs({ agents, projectRoot, dryRun, useNpx });
    if (values.json) {
        console.log(JSON.stringify({ dryRun, ...res }, null, 2));
        return 0;
    }
    const prefix = dryRun ? "[dry-run] " : "";
    for (const act of res.actions) {
        console.log(`${prefix}${act.action.toUpperCase().padEnd(6)} ${act.target} — ${act.detail}`);
    }
    return 0;
}
