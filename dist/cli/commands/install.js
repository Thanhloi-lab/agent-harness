import os from "node:os";
import { parseArgs } from "node:util";
import { installProjectHooks } from "../../adapters/hooks.js";
import { setupMcpConfigs } from "../../adapters/mcp-config.js";
import { parseAgentList } from "../../adapters/registry.js";
import { initProject, installGlobalSkills, isEphemeralNpxPath, isLikelyProjectDir, } from "../../adapters/skill-installer.js";
import { resolveProjectRoot } from "../../core/paths.js";
export async function runInstallCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            global: { type: "boolean", default: false },
            project: { type: "boolean", default: false },
            all: { type: "boolean", default: false },
            agents: { type: "string" },
            "with-pointer": { type: "boolean", default: false },
            "with-hooks": { type: "boolean", default: false },
            "with-mcp": { type: "boolean", default: false },
            "use-npx": { type: "boolean", default: false },
            "pkg-spec": { type: "string" },
            "dry-run": { type: "boolean", default: false },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log([
            "Usage: npx <repo-or-pkg> install [options]",
            "",
            "Default behavior (zero flags):",
            "  • Installs the Global Skill into all detected agents on this machine.",
            "  • Also initializes .agents/ in the current directory if it looks like a project repo.",
            "",
            "Options:",
            "  --global           Install Global Skill only (skip project files)",
            "  --project          Initialize current project only (skip global skill)",
            "  --all              Force both global + project even outside a git repo",
            "  --agents a,b       Target specific agents (antigravity,codex,claude,cursor,windsurf,gemini,all)",
            "  --with-pointer     Also upsert <=350-char marked pointer block in rule files (.bak saved)",
            "  --with-hooks       Also install Claude Code / Codex PostToolUse repeat-tool guard hooks",
            "  --with-mcp         Also configure opt-in 4-tool Micro-MCP server (OFF by default)",
            "  --pkg-spec <spec>  Package/GitHub spec used when writing npx hook/MCP commands",
            "  --dry-run          Preview every action without modifying disk",
            "  --json             Emit machine-readable JSON summary",
        ].join("\n"));
        return 0;
    }
    const homeDir = process.env.AGENT_HARNESS_HOME || os.homedir();
    const projectRoot = resolveProjectRoot(values.cwd);
    const agents = parseAgentList(values.agents);
    const dryRun = Boolean(values["dry-run"]);
    const withPointer = Boolean(values["with-pointer"]);
    const withHooks = Boolean(values["with-hooks"]);
    const withMcp = Boolean(values["with-mcp"]);
    const explicitGlobal = Boolean(values.global);
    const explicitProject = Boolean(values.project);
    const forceAll = Boolean(values.all);
    const doGlobal = forceAll || explicitGlobal || !explicitProject;
    const doProject = forceAll ||
        explicitProject ||
        (!explicitGlobal && isLikelyProjectDir(projectRoot));
    const actions = [];
    let installedAgents = agents;
    if (doGlobal) {
        const res = installGlobalSkills({
            agents,
            withPointer,
            dryRun,
            homeDir,
        });
        installedAgents = res.agents;
        actions.push(...res.actions);
    }
    if (doProject) {
        const res = initProject({
            projectRoot,
            agents: installedAgents,
            withPointer,
            dryRun,
            homeDir,
        });
        actions.push(...res.actions);
        if (withHooks) {
            actions.push(...installProjectHooks({
                projectRoot,
                agents: agents.length > 0 ? agents : ["claude", "codex"],
                dryRun,
                pkgSpec: values["pkg-spec"],
            }));
        }
    }
    if (withMcp) {
        const mcpAgents = installedAgents.length > 0 ? installedAgents : ["antigravity"];
        const res = setupMcpConfigs({
            agents: [...mcpAgents],
            projectRoot,
            dryRun,
            useNpx: Boolean(values["use-npx"]),
            packageName: values["pkg-spec"],
            homeDir,
        });
        actions.push(...res.actions);
    }
    const ephemeralNpx = isEphemeralNpxPath();
    const warnings = [];
    if (ephemeralNpx && (withHooks || withMcp)) {
        warnings.push("Running from temporary npx cache: hooks/MCP use `npx -y`. For <30ms hook latency, install globally (`npm i -g <repo>`).");
    }
    if (values.json) {
        console.log(JSON.stringify({
            ok: true,
            dryRun,
            scope: { global: doGlobal, project: doProject },
            projectRoot,
            agents: installedAgents,
            actions,
            warnings,
        }, null, 2));
        return 0;
    }
    const prefix = dryRun ? "[dry-run] " : "";
    for (const act of actions) {
        console.log(`${prefix}${act.action.toUpperCase().padEnd(6)} ${act.target} — ${act.detail}`);
    }
    for (const w of warnings) {
        console.warn(`[warn] ${w}`);
    }
    if (!dryRun) {
        console.log(`\nInstalled (${[doGlobal ? "global" : "", doProject ? "project" : ""].filter(Boolean).join(" + ")}). Revert anytime with: \`agent-harness uninstall\` (or \`npx <repo> uninstall\`).`);
    }
    return 0;
}
