import fs from "node:fs";
import path from "node:path";
export const HARNESS_CONFIG_REL = ".agents/harness.json";
export function loadHarnessConfig(projectRoot) {
    const cfgPath = path.join(projectRoot, HARNESS_CONFIG_REL);
    if (!fs.existsSync(cfgPath))
        return {};
    const raw = fs.readFileSync(cfgPath, "utf8");
    let parsed;
    try {
        parsed = JSON.parse(raw);
    }
    catch (err) {
        throw new Error(`Invalid JSON in ${HARNESS_CONFIG_REL}: ${err.message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`${HARNESS_CONFIG_REL} must contain a top-level JSON object`);
    }
    return parsed;
}
