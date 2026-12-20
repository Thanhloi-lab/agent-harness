import fs from "node:fs";
import { parseArgs } from "node:util";
import { handleHookEvent } from "../../adapters/hooks.js";
import { resolveProjectRoot } from "../../core/paths.js";
function readStdinSync() {
    try {
        return fs.readFileSync(0, "utf8");
    }
    catch {
        return "";
    }
}
export async function runGuardCommand(argv) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            agent: { type: "string", default: "claude" },
            cwd: { type: "string" },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help || positionals[0] !== "hook") {
        console.log("Usage: agent-harness guard hook --agent <claude|codex> [--cwd <dir>] < event.json");
        return values.help ? 0 : 1;
    }
    const agent = values.agent === "codex" ? "codex" : "claude";
    const projectRoot = resolveProjectRoot(values.cwd);
    const raw = readStdinSync();
    const res = handleHookEvent(agent, raw, projectRoot);
    process.stdout.write(`${JSON.stringify(res.stdoutJson)}\n`);
    return 0;
}
