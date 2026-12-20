import type { SpillRef, SpillResult } from "./types.js";
export declare const SPILL_DIR_REL = ".agents/spills";
/**
 * Save full text verbatim into an owner-only spill file using exclusive `wx`
 * creation so a planted symlink cannot redirect writes.
 */
export declare function saveSpillText(spillRoot: string, options: {
    namespace: string;
    suggestedName: string;
    content: string;
}): SpillRef;
export declare function formatSpillNotice(omittedBytes: number, ref: SpillRef): string;
/**
 * Bound oversized text with an ordered 50/50 head+tail preview and a readable
 * spill locator. Best-effort: storage failures preserve original output with a warning.
 */
export declare function applySpillPolicy(content: string, options: {
    maxInlineChars: number;
    spillRoot: string;
    namespace: string;
    suggestedName: string;
    skip?: boolean;
}): SpillResult;
/**
 * Remove expired files under `dirPath` older than `retentionDays`.
 */
export declare function gcDirectory(dirPath: string, retentionDays?: number, nowMs?: number): {
    removedFiles: number;
    freedBytes: number;
};
