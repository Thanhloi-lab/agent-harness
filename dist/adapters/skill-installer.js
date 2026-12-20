import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LEDGER_REL } from "../core/ledger.js";
import { atomicWriteFileSync } from "../core/paths.js";
import { DEFAULT_PROFILE_TEMPLATE, PROFILE_REL, removeMarkedBlock, renderCursorMdcRule, renderPointerBlock, upsertMarkedBlock, } from "../core/profile.js";
import { AGENT_IDS } from "../core/types.js";
import { buildSurfaceRegistry, detectInstalledAgents } from "./registry.js";
export function locatePackageRoot() {
    let cur = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 6; i++) {
        if (fs.existsSync(path.join(cur, "assets", "skills", "agent-harness", "SKILL.md"))) {
            return cur;
        }
        const parent = path.dirname(cur);
        if (parent === cur)
            break;
        cur = parent;
    }
    throw new Error("Could not locate bundled assets/skills/agent-harness/SKILL.md");
}
export function resolveDistCliPath() {
    const root = locatePackageRoot();
    return path.join(root, "dist", "cli", "index.js");
}
/**
 * Detect whether the current CLI is running inside an ephemeral npm `_npx` cache directory.
 */
export function isEphemeralNpxPath(filePath = resolveDistCliPath()) {
    return /[/\\]_npx[/\\]/i.test(filePath);
}
/**
 * Check if `dir` looks like a real project directory (rather than `$HOME` or Desktop).
 */
export function isLikelyProjectDir(dir) {
    const abs = path.resolve(dir);
    const home = path.resolve(os.homedir());
    const sameAsHome = process.platform === "win32"
        ? abs.toLowerCase() === home.toLowerCase()
        : abs === home;
    if (sameAsHome && !fs.existsSync(path.join(abs, ".git"))) {
        return false;
    }
    const markers = [
        ".git",
        "package.json",
        "pyproject.toml",
        "Cargo.toml",
        "go.mod",
        ".agents/HARNESS_PROFILE.md",
        ".agents/harness-ledger.jsonl",
    ];
    return markers.some((m) => fs.existsSync(path.join(abs, m)));
}
export function readBundledSkillAssets() {
    const root = locatePackageRoot();
    const base = path.join(root, "assets", "skills", "agent-harness");
    return {
        skillMd: fs.readFileSync(path.join(base, "SKILL.md"), "utf8"),
        schemaMd: fs.readFileSync(path.join(base, "references", "schema.md"), "utf8"),
    };
}
function writeIfChanged(filePath, nextContent, dryRun, detail, backup = false) {
    const exists = fs.existsSync(filePath);
    if (exists) {
        const cur = fs.readFileSync(filePath, "utf8");
        if (cur.replace(/\r\n/g, "\n") === nextContent.replace(/\r\n/g, "\n")) {
            return { action: "skip", target: filePath, detail: `${detail} (unchanged)` };
        }
        if (!dryRun) {
            atomicWriteFileSync(filePath, nextContent, { backup });
        }
        return { action: "update", target: filePath, detail };
    }
    if (!dryRun) {
        atomicWriteFileSync(filePath, nextContent, { backup: false });
    }
    return { action: "create", target: filePath, detail };
}
export function installGlobalSkills(options) {
    const homeDir = options.homeDir ?? os.homedir();
    const registry = buildSurfaceRegistry(homeDir);
    const agents = options.agents && options.agents.length > 0
        ? options.agents
        : detectInstalledAgents(homeDir);
    const effectiveAgents = agents.length > 0 ? agents : ["antigravity", "codex", "claude"];
    const { skillMd, schemaMd } = readBundledSkillAssets();
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    for (const id of effectiveAgents) {
        const spec = registry[id];
        actions.push(writeIfChanged(path.join(spec.globalSkillDir, "SKILL.md"), skillMd, dryRun, `Install global skill for ${spec.displayName}`));
        actions.push(writeIfChanged(path.join(spec.globalSkillDir, "references", "schema.md"), schemaMd, dryRun, `Install skill schema reference for ${spec.displayName}`));
        if (options.withPointer && spec.globalRuleFile) {
            const existed = fs.existsSync(spec.globalRuleFile);
            const existing = existed
                ? fs.readFileSync(spec.globalRuleFile, "utf8")
                : "";
            const { content, changed } = upsertMarkedBlock(existing, renderPointerBlock());
            if (!changed) {
                actions.push({
                    action: "skip",
                    target: spec.globalRuleFile,
                    detail: `Global pointer for ${spec.displayName} (unchanged)`,
                });
            }
            else {
                if (!dryRun) {
                    atomicWriteFileSync(spec.globalRuleFile, content, { backup: existed });
                }
                actions.push({
                    action: existed ? "update" : "create",
                    target: spec.globalRuleFile,
                    detail: `Upsert marked pointer block for ${spec.displayName}`,
                });
            }
        }
    }
    return { agents: effectiveAgents, actions };
}
function updateGitignore(projectRoot, dryRun) {
    const gitignorePath = path.join(projectRoot, ".gitignore");
    const existed = fs.existsSync(gitignorePath);
    const required = [".agents/spills/", ".agents/.cache/"];
    const existing = existed
        ? fs.readFileSync(gitignorePath, "utf8").replace(/\r\n/g, "\n")
        : "";
    const lines = new Set(existing.split("\n").map((l) => l.trim()));
    const missing = required.filter((r) => !lines.has(r));
    if (missing.length === 0) {
        return {
            action: "skip",
            target: gitignorePath,
            detail: "Update .gitignore for ephemeral spill/cache dirs (unchanged)",
        };
    }
    const block = `${existing.trimEnd()}${existing.trim() ? "\n\n" : ""}# agent-harness ephemeral artifacts\n${missing.join("\n")}\n`;
    if (!dryRun) {
        atomicWriteFileSync(gitignorePath, block);
    }
    return {
        action: existed ? "update" : "create",
        target: gitignorePath,
        detail: `Add ${missing.join(", ")} to .gitignore`,
    };
}
export function initProject(options) {
    const { projectRoot } = options;
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const profilePath = path.join(projectRoot, PROFILE_REL);
    if (fs.existsSync(profilePath)) {
        actions.push({
            action: "skip",
            target: profilePath,
            detail: "Project HARNESS_PROFILE.md (already exists)",
        });
    }
    else {
        if (!dryRun) {
            atomicWriteFileSync(profilePath, DEFAULT_PROFILE_TEMPLATE);
        }
        actions.push({
            action: "create",
            target: profilePath,
            detail: "Create bounded project HARNESS_PROFILE.md (<= 1,500 chars)",
        });
    }
    const ledgerPath = path.join(projectRoot, LEDGER_REL);
    if (fs.existsSync(ledgerPath)) {
        actions.push({
            action: "skip",
            target: ledgerPath,
            detail: "Project harness-ledger.jsonl (already exists)",
        });
    }
    else {
        if (!dryRun) {
            atomicWriteFileSync(ledgerPath, "");
        }
        actions.push({
            action: "create",
            target: ledgerPath,
            detail: "Create append-only harness-ledger.jsonl",
        });
    }
    actions.push(updateGitignore(projectRoot, dryRun));
    if (options.withPointer) {
        const registry = buildSurfaceRegistry(options.homeDir ?? os.homedir());
        const targetAgents = options.agents && options.agents.length > 0
            ? options.agents
            : ["codex"];
        const seenRulePaths = new Set();
        for (const id of targetAgents) {
            const spec = registry[id];
            const rulePath = path.join(projectRoot, spec.projectRuleFile);
            if (seenRulePaths.has(rulePath))
                continue;
            seenRulePaths.add(rulePath);
            if (id === "cursor") {
                actions.push(writeIfChanged(rulePath, renderCursorMdcRule(), dryRun, `Install on-demand Cursor rule (${spec.projectRuleFile})`, true));
            }
            else {
                const existed = fs.existsSync(rulePath);
                const existing = existed
                    ? fs.readFileSync(rulePath, "utf8")
                    : "";
                const { content, changed } = upsertMarkedBlock(existing, renderPointerBlock());
                if (!changed) {
                    actions.push({
                        action: "skip",
                        target: rulePath,
                        detail: `Upsert project pointer in ${spec.projectRuleFile} (unchanged)`,
                    });
                }
                else {
                    if (!dryRun) {
                        atomicWriteFileSync(rulePath, content, { backup: existed });
                    }
                    actions.push({
                        action: existed ? "update" : "create",
                        target: rulePath,
                        detail: `Upsert marked pointer in ${spec.projectRuleFile}`,
                    });
                }
            }
        }
    }
    return { actions };
}
function removeGitignoreHarnessLines(projectRoot, dryRun) {
    const gitignorePath = path.join(projectRoot, ".gitignore");
    if (!fs.existsSync(gitignorePath))
        return null;
    const raw = fs.readFileSync(gitignorePath, "utf8").replace(/\r\n/g, "\n");
    const lines = raw.split("\n");
    const targets = new Set([
        "# agent-harness ephemeral artifacts",
        ".agents/spills/",
        ".agents/.cache/",
    ]);
    const kept = lines.filter((l) => !targets.has(l.trim()));
    if (kept.length === lines.length)
        return null;
    const collapsed = kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (!collapsed) {
        if (!dryRun)
            fs.unlinkSync(gitignorePath);
        return {
            action: "remove",
            target: gitignorePath,
            detail: "Remove .gitignore (contained only agent-harness lines)",
        };
    }
    if (!dryRun) {
        atomicWriteFileSync(gitignorePath, `${collapsed}\n`, { backup: true });
    }
    return {
        action: "update",
        target: gitignorePath,
        detail: "Remove agent-harness spill/cache entries from .gitignore",
    };
}
function stripPointerFromFile(filePath, dryRun, label) {
    if (!fs.existsSync(filePath))
        return null;
    const raw = fs.readFileSync(filePath, "utf8");
    const stripped = removeMarkedBlock(raw);
    if (!stripped.changed)
        return null;
    if (stripped.isEmpty) {
        if (!dryRun)
            fs.unlinkSync(filePath);
        return {
            action: "remove",
            target: filePath,
            detail: `Remove ${label} (contained only agent-harness pointer)`,
        };
    }
    if (!dryRun) {
        atomicWriteFileSync(filePath, stripped.content, { backup: true });
    }
    return {
        action: "update",
        target: filePath,
        detail: `Remove agent-harness marked pointer from ${label}`,
    };
}
export function uninstallGlobalSkills(options = {}) {
    const homeDir = options.homeDir ?? os.homedir();
    const registry = buildSurfaceRegistry(homeDir);
    const agents = options.agents && options.agents.length > 0 ? options.agents : [...AGENT_IDS];
    const dryRun = Boolean(options.dryRun);
    const actions = [];
    const seenRuleFiles = new Set();
    for (const id of agents) {
        const spec = registry[id];
        if (fs.existsSync(spec.globalSkillDir)) {
            if (!dryRun) {
                fs.rmSync(spec.globalSkillDir, { recursive: true, force: true });
            }
            actions.push({
                action: "remove",
                target: spec.globalSkillDir,
                detail: `Remove global skill for ${spec.displayName}`,
            });
        }
        if (spec.globalRuleFile && !seenRuleFiles.has(spec.globalRuleFile)) {
            seenRuleFiles.add(spec.globalRuleFile);
            const act = stripPointerFromFile(spec.globalRuleFile, dryRun, `${spec.displayName} global rule`);
            if (act)
                actions.push(act);
        }
    }
    return { agents, actions };
}
export function uninstallProject(options) {
    const { projectRoot } = options;
    const dryRun = Boolean(options.dryRun);
    const keepData = Boolean(options.keepData);
    const actions = [];
    // 1. Ephemeral runtime dirs
    for (const rel of [
        path.join(".agents", "spills"),
        path.join(".agents", ".cache"),
    ]) {
        const abs = path.join(projectRoot, rel);
        if (fs.existsSync(abs)) {
            if (!dryRun)
                fs.rmSync(abs, { recursive: true, force: true });
            actions.push({
                action: "remove",
                target: abs,
                detail: `Remove ephemeral ${rel}`,
            });
        }
    }
    // 2. Harness data/config files (preserved when --keep-data is set)
    if (!keepData) {
        for (const rel of [
            PROFILE_REL,
            LEDGER_REL,
            path.join(".agents", "harness.json"),
        ]) {
            const abs = path.join(projectRoot, rel);
            if (fs.existsSync(abs)) {
                if (!dryRun)
                    fs.unlinkSync(abs);
                actions.push({
                    action: "remove",
                    target: abs,
                    detail: `Remove project ${rel}`,
                });
            }
        }
    }
    // Remove empty .agents/ directory if nothing else remains inside it
    const agentsDir = path.join(projectRoot, ".agents");
    if (fs.existsSync(agentsDir)) {
        const remaining = fs.readdirSync(agentsDir);
        if (remaining.length === 0) {
            if (!dryRun)
                fs.rmdirSync(agentsDir);
            actions.push({
                action: "remove",
                target: agentsDir,
                detail: "Remove empty .agents directory",
            });
        }
    }
    // 3. Dedicated agent-harness rule files & marked pointer blocks
    const registry = buildSurfaceRegistry(options.homeDir ?? os.homedir());
    const agents = options.agents && options.agents.length > 0 ? options.agents : [...AGENT_IDS];
    const seenRuleFiles = new Set();
    for (const id of agents) {
        const spec = registry[id];
        const rulePath = path.join(projectRoot, spec.projectRuleFile);
        if (seenRuleFiles.has(rulePath))
            continue;
        seenRuleFiles.add(rulePath);
        if (id === "cursor" || id === "windsurf") {
            if (fs.existsSync(rulePath)) {
                if (!dryRun)
                    fs.unlinkSync(rulePath);
                actions.push({
                    action: "remove",
                    target: rulePath,
                    detail: `Remove ${spec.projectRuleFile}`,
                });
            }
        }
        else {
            const act = stripPointerFromFile(rulePath, dryRun, spec.projectRuleFile);
            if (act)
                actions.push(act);
        }
    }
    // 4. Clean .gitignore entries
    const giAct = removeGitignoreHarnessLines(projectRoot, dryRun);
    if (giAct)
        actions.push(giAct);
    return { actions };
}
