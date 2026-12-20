import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { buildSurfaceRegistry, detectInstalledAgents, } from "../../adapters/registry.js";
import { readLedger } from "../../core/ledger.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { readProfile } from "../../core/profile.js";
export async function runDoctorCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log("Usage: agent-harness doctor [--cwd <dir>] [--json]");
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    const checks = [];
    const major = Number(process.versions.node.split(".")[0]);
    checks.push({
        name: "node",
        status: major >= 20 ? "ok" : "fail",
        detail: `Node.js ${process.versions.node} (requires >= 20.0.0)`,
    });
    const profile = readProfile(projectRoot);
    if (!profile.exists) {
        checks.push({
            name: "profile",
            status: "warn",
            detail: `.agents/HARNESS_PROFILE.md missing (run \`ahar init --project\`)`,
        });
    }
    else if (!profile.validation.ok) {
        checks.push({
            name: "profile",
            status: "fail",
            detail: profile.validation.errors.join("; "),
        });
    }
    else if (profile.validation.warnings.length > 0) {
        checks.push({
            name: "profile",
            status: "warn",
            detail: `${profile.validation.chars}/${profile.validation.maxChars} chars; ${profile.validation.warnings.join("; ")}`,
        });
    }
    else {
        checks.push({
            name: "profile",
            status: "ok",
            detail: `${profile.validation.chars}/${profile.validation.maxChars} chars`,
        });
    }
    const ledger = readLedger(projectRoot);
    if (!ledger.exists) {
        checks.push({
            name: "ledger",
            status: "warn",
            detail: ".agents/harness-ledger.jsonl missing",
        });
    }
    else if (ledger.corruptLines.length > 0) {
        checks.push({
            name: "ledger",
            status: "warn",
            detail: `${ledger.entries.length} valid entries, ${ledger.corruptLines.length} corrupt line(s)`,
        });
    }
    else {
        checks.push({
            name: "ledger",
            status: "ok",
            detail: `${ledger.entries.length} valid entries, 0 corrupt`,
        });
    }
    const gitignorePath = path.join(projectRoot, ".gitignore");
    if (fs.existsSync(gitignorePath)) {
        const gi = fs.readFileSync(gitignorePath, "utf8");
        const hasSpills = gi.includes(".agents/spills/");
        const hasCache = gi.includes(".agents/.cache/");
        checks.push({
            name: "gitignore",
            status: hasSpills && hasCache ? "ok" : "warn",
            detail: hasSpills && hasCache
                ? "Ephemeral .agents/spills/ and .agents/.cache/ ignored"
                : "Missing .agents/spills/ or .agents/.cache/ in .gitignore",
        });
    }
    else {
        checks.push({
            name: "gitignore",
            status: "warn",
            detail: "No .gitignore found in project root",
        });
    }
    const detected = detectInstalledAgents(os.homedir());
    const registry = buildSurfaceRegistry(os.homedir());
    const installedSkills = detected.filter((id) => fs.existsSync(path.join(registry[id].globalSkillDir, "SKILL.md")));
    checks.push({
        name: "global-skills",
        status: installedSkills.length > 0 ? "ok" : "warn",
        detail: detected.length === 0
            ? "No global agent config directories detected"
            : `Installed in ${installedSkills.length}/${detected.length} detected agents (${installedSkills.join(", ") || "none"})`,
    });
    // Check Codex/Claude hooks latency hazard (npx vs direct node binary).
    for (const hookRel of [".codex/hooks.json", ".claude/settings.json"]) {
        const hp = path.join(projectRoot, hookRel);
        if (!fs.existsSync(hp))
            continue;
        const raw = fs.readFileSync(hp, "utf8");
        if (raw.includes("agent-harness") && /\bnpx\b/.test(raw)) {
            checks.push({
                name: `hooks:${hookRel}`,
                status: "warn",
                detail: `Uses \`npx\` inside ${hookRel}; install globally (\`npm i -g\`) and use \`node <abs-path>\` for <30ms hook latency`,
            });
        }
        else if (raw.includes("agent-harness")) {
            checks.push({
                name: `hooks:${hookRel}`,
                status: "ok",
                detail: `Configured in ${hookRel}`,
            });
        }
    }
    const hasFail = checks.some((c) => c.status === "fail");
    if (values.json) {
        console.log(JSON.stringify({ ok: !hasFail, projectRoot, checks }, null, 2));
        return hasFail ? 1 : 0;
    }
    for (const c of checks) {
        const tag = c.status.toUpperCase().padEnd(4);
        console.log(`[${tag}] ${c.name}: ${c.detail}`);
    }
    return hasFail ? 1 : 0;
}
