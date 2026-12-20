import { parseArgs } from "node:util";
import { resolveProjectRoot } from "../../core/paths.js";
import { readProfile } from "../../core/profile.js";
export async function runProfileCommand(argv) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            cwd: { type: "string" },
            json: { type: "boolean", default: false },
            help: { type: "boolean", short: "h", default: false },
        },
    });
    if (values.help) {
        console.log("Usage: agent-harness profile [show|check] [--cwd <dir>] [--json]");
        return 0;
    }
    const sub = positionals[0] ?? "show";
    const projectRoot = resolveProjectRoot(values.cwd);
    const res = readProfile(projectRoot);
    if (sub === "show") {
        if (values.json) {
            console.log(JSON.stringify({
                exists: res.exists,
                filePath: res.filePath,
                chars: res.validation.chars,
                maxChars: res.validation.maxChars,
                ok: res.validation.ok,
                content: res.content,
            }, null, 2));
            return res.exists ? 0 : 1;
        }
        if (!res.exists) {
            console.error(res.validation.errors.join("\n"));
            return 1;
        }
        process.stdout.write(res.content);
        if (!res.content.endsWith("\n"))
            process.stdout.write("\n");
        return 0;
    }
    if (sub === "check") {
        if (values.json) {
            console.log(JSON.stringify({ exists: res.exists, filePath: res.filePath, ...res.validation }, null, 2));
            return res.validation.ok ? 0 : 1;
        }
        const status = res.validation.ok ? "OK" : "FAIL";
        console.log(`Profile [${status}] ${res.validation.chars}/${res.validation.maxChars} chars (${res.filePath})`);
        for (const e of res.validation.errors)
            console.error(`  ERROR: ${e}`);
        for (const w of res.validation.warnings)
            console.warn(`  WARN:  ${w}`);
        return res.validation.ok ? 0 : 1;
    }
    console.error(`Unknown profile subcommand "${sub}". Use "show" or "check".`);
    return 1;
}
