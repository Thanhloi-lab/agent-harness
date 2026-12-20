import os from "node:os";
import { parseArgs } from "node:util";
import { removeProjectHooks } from "../../adapters/hooks.js";
import { removeMcpConfigs } from "../../adapters/mcp-config.js";
import { parseAgentList } from "../../adapters/registry.js";
import { isEphemeralNpxPath, uninstallGlobalSkills, uninstallProject, } from "../../adapters/skill-installer.js";
import { resolveProjectRoot } from "../../core/paths.js";
export async function runUninstallCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            global: { type: "boolean", default: false },
            project: { type: "boolean", default: false },
            agents: { type: "string" },
            "keep-data": { type: "boolean", default: false },
            "keep-mcp": { type: "boolean", default: false },
            "dry-run": { type: "boolean", default: false },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage: npx <repo-or-pkg> uninstall [options]",
            "",
            "Surgically reverts agent-harness skills, marked pointer blocks, hooks, MCP entries,",
            "and project .agents/ harness files while preserving all user rules and other servers.",
            "",
            "Options:",
            "  --global       Revert global skills, global pointers, and global MCP entries only",
            "  --project      Revert current project files, pointers, hooks, and project MCP only",
            "  --agents a,b   Target specific agents (default: all supported agents)",
            "  --keep-data    Keep .agents/HARNESS_PROFILE.md and .agents/harness-ledger.jsonl",
            "  --keep-mcp     Keep agent-harness Micro-MCP entries in agent configs",
            "  --dry-run      Preview every removal/edit without modifying disk",
            "  --json         Emit machine-readable JSON summary",
        ].join("\n"));
        return 0;
    }
    const homeDir = process.env.AGENT_HARNESS_HOME || os.homedir();
    const projectRoot = resolveProjectRoot(values.cwd);
    const agents = parseAgentList(values.agents);
    const dryRun = Boolean(values["dry-run"]);
    const keepData = Boolean(values["keep-data"]);
    const keepMcp = Boolean(values["keep-mcp"]);
    const explicitGlobal = Boolean(values.global);
    const explicitProject = Boolean(values.project);
    const doGlobal = explicitGlobal || !explicitProject;
    const doProject = explicitProject || !explicitGlobal;
    const actions = [];
    if (doGlobal) {
        const res = uninstallGlobalSkills({ agents, dryRun, homeDir });
        actions.push(...res.actions);
    }
    if (doProject) {
        const proj = uninstallProject({
            projectRoot,
            agents,
            keepData,
            dryRun,
            homeDir,
        });
        actions.push(...proj.actions);
        const hooks = removeProjectHooks({
            projectRoot,
            agents,
            dryRun,
        });
        actions.push(...hooks);
    }
    if (!keepMcp) {
        const mcpAgents = agents.length > 0
            ? agents
            : doGlobal && doProject
                ? undefined
                : doProject
                    ? ["claude", "cursor"]
                    : ["antigravity", "codex", "windsurf", "gemini"];
        const mcp = removeMcpConfigs({
            agents: mcpAgents ? [...mcpAgents] : undefined,
            projectRoot,
            dryRun,
            homeDir,
        });
        actions.push(...mcp.actions);
    }
    const notes = [];
    if (!isEphemeralNpxPath()) {
        notes.push("If installed globally via npm, finish removing the binary with: npm uninstall -g agent-harness");
    }
    if (values.json) {
        console.log(JSON.stringify({
            ok: true,
            dryRun,
            scope: { global: doGlobal, project: doProject },
            projectRoot,
            actions,
            notes,
        }, null, 2));
        return 0;
    }
    if (actions.length === 0) {
        console.log("Nothing to revert — no agent-harness files or entries found.");
    }
    else {
        const prefix = dryRun ? "[dry-run] " : "";
        for (const act of actions) {
            console.log(`${prefix}${act.action.toUpperCase().padEnd(6)} ${act.target} — ${act.detail}`);
        }
    }
    for (const note of notes) {
        console.log(`\nNote: ${note}`);
    }
    return 0;
}
