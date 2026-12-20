import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { detectAdvisoryFileOverlaps, readLedger, } from "../../core/ledger.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { readProfile } from "../../core/profile.js";
function spillDirStats(projectRoot) {
    const root = path.join(projectRoot, ".agents", "spills");
    if (!fs.existsSync(root))
        return { files: 0, bytes: 0 };
    let files = 0;
    let bytes = 0;
    const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, ent.name);
            if (ent.isDirectory())
                walk(p);
            else if (ent.isFile()) {
                files++;
                bytes += fs.statSync(p).size;
            }
        }
    };
    walk(root);
    return { files, bytes };
}
export async function runStatusCommand(argv) {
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
        console.log("Usage: agent-harness status [--cwd <dir>] [--json]");
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    const profile = readProfile(projectRoot);
    const ledger = readLedger(projectRoot);
    const overlaps = detectAdvisoryFileOverlaps(ledger.entries);
    const spills = spillDirStats(projectRoot);
    const openItems = ledger.entries.filter((e) => (e.kind === "error" || e.kind === "handoff") &&
        e.status !== "resolved" &&
        e.status !== "superseded");
    const lastVerify = [...ledger.entries]
        .reverse()
        .find((e) => e.kind === "verify");
    const lessons = ledger.entries.filter((e) => e.kind === "lesson");
    const payload = {
        projectRoot,
        profile: {
            exists: profile.exists,
            ok: profile.validation.ok,
            chars: profile.validation.chars,
            maxChars: profile.validation.maxChars,
            warnings: profile.validation.warnings.length,
        },
        ledger: {
            exists: ledger.exists,
            total: ledger.entries.length,
            lessons: lessons.length,
            openErrorsOrHandoffs: openItems.length,
            corruptLines: ledger.corruptLines.length,
        },
        lastVerify: lastVerify
            ? {
                id: lastVerify.id,
                ts: lastVerify.ts,
                status: lastVerify.status,
                exitCode: lastVerify.evidence?.exitCode,
                summary: lastVerify.summary,
            }
            : null,
        advisoryOverlaps: overlaps,
        spills,
    };
    if (values.json) {
        console.log(JSON.stringify(payload, null, 2));
        return 0;
    }
    console.log(`Agent Harness Status (${projectRoot})`);
    console.log(`- Profile: ${profile.exists ? (profile.validation.ok ? "OK" : "INVALID") : "MISSING"} (${profile.validation.chars}/${profile.validation.maxChars} chars)`);
    console.log(`- Ledger:  ${ledger.entries.length} entries (${lessons.length} lessons, ${openItems.length} open error/handoff, ${ledger.corruptLines.length} corrupt)`);
    if (lastVerify) {
        console.log(`- Verify:  ${lastVerify.status ?? "unknown"} (exit=${lastVerify.evidence?.exitCode ?? "?"}) at ${lastVerify.ts} — ${lastVerify.summary}`);
    }
    else {
        console.log("- Verify:  no recorded runs yet");
    }
    if (overlaps.length > 0) {
        console.log(`- Advisory file overlaps (${overlaps.length}):`);
        for (const o of overlaps) {
            console.log(`    ${o.file} -> agents: ${o.agents.join(", ")}`);
        }
    }
    console.log(`- Spills:  ${spills.files} file(s), ${(spills.bytes / 1024).toFixed(1)} KiB`);
    return 0;
}
