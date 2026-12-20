import { type AgentId } from "../core/types.js";
export interface InstallAction {
    action: "create" | "update" | "remove" | "skip";
    target: string;
    detail: string;
}
export declare function locatePackageRoot(): string;
export declare function resolveDistCliPath(): string;
/**
 * Detect whether the current CLI is running inside an ephemeral npm `_npx` cache directory.
 */
export declare function isEphemeralNpxPath(filePath?: string): boolean;
/**
 * Check if `dir` looks like a real project directory (rather than `$HOME` or Desktop).
 */
export declare function isLikelyProjectDir(dir: string): boolean;
export declare function readBundledSkillAssets(): {
    skillMd: string;
    schemaMd: string;
};
export declare function installGlobalSkills(options: {
    agents?: AgentId[];
    withPointer?: boolean;
    dryRun?: boolean;
    homeDir?: string;
}): {
    agents: AgentId[];
    actions: InstallAction[];
};
export declare function initProject(options: {
    projectRoot: string;
    agents?: AgentId[];
    withPointer?: boolean;
    dryRun?: boolean;
    homeDir?: string;
}): {
    actions: InstallAction[];
};
export declare function uninstallGlobalSkills(options?: {
    agents?: AgentId[];
    dryRun?: boolean;
    homeDir?: string;
}): {
    agents: AgentId[];
    actions: InstallAction[];
};
export declare function uninstallProject(options: {
    projectRoot: string;
    agents?: AgentId[];
    keepData?: boolean;
    dryRun?: boolean;
    homeDir?: string;
}): {
    actions: InstallAction[];
};
