import path from "node:path";
import { parseArgs } from "node:util";
import { loadHarnessConfig } from "../../core/config.js";
import { resolveProjectRoot } from "../../core/paths.js";
import { gcDirectory } from "../../core/spill.js";
import { resolveSpillRoot } from "../../core/verify.js";
export async function runGcCommand(argv) {
    const { values } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            days: { type: "string" },
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log("Usage: agent-harness gc [--days 14] [--cwd <dir>] [--json]");
        return 0;
    }
    const projectRoot = resolveProjectRoot(values.cwd);
    const cfg = loadHarnessConfig(projectRoot);
    const days = values.days !== undefined
        ? Number(values.days)
        : cfg.spill?.retentionDays ?? 14;
    if (!Number.isFinite(days) || days < 0) {
        console.error(`Invalid --days "${values.days}": must be >= 0`);
        return 1;
    }
    const spillRoot = resolveSpillRoot(projectRoot);
    const cacheRoot = path.join(projectRoot, ".agents", ".cache");
    const spills = gcDirectory(spillRoot, days);
    const cache = gcDirectory(cacheRoot, days);
    const summary = {
        days,
        spills,
        cache,
        totalRemovedFiles: spills.removedFiles + cache.removedFiles,
        totalFreedBytes: spills.freedBytes + cache.freedBytes,
    };
    if (values.json) {
        console.log(JSON.stringify(summary, null, 2));
    }
    else {
        console.log(`GC (>${days}d): removed ${summary.totalRemovedFiles} file(s), freed ${(summary.totalFreedBytes / 1024).toFixed(1)} KiB`);
    }
    return 0;
}
