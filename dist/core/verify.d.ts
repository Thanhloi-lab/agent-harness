import { type SpillResult } from "./types.js";
export interface DetectedVerify {
    commands: string[];
    source: "config" | "package.json" | "cargo" | "go" | "pyproject" | "none";
}
export declare function detectVerifyCommands(projectRoot: string): DetectedVerify;
export interface CommandRunResult {
    command: string;
    exitCode: number;
    timedOut: boolean;
    durationMs: number;
    rawBytes: number;
    spill: SpillResult;
}
export declare function resolveSpillRoot(projectRoot: string, overrideDir?: string): string;
/**
 * Execute a shell command with cooperative timeout (plus process-tree kill)
 * and bounded spill retention.
 */
export declare function executeBoundedCommand(command: string, options: {
    cwd: string;
    timeoutMs?: number;
    maxInlineChars?: number;
    spillRoot: string;
    namespace: string;
    suggestedName?: string;
    noSpill?: boolean;
    signal?: AbortSignal;
}): Promise<CommandRunResult>;
