import { type AdvisoryOverlap } from "./ledger.js";
import { type LedgerEntry, type ProfileSection } from "./types.js";
export interface ReflectionBundle {
    generatedAt: string;
    evidenceBoundary: string;
    projectRoot: string;
    profile: {
        exists: boolean;
        chars: number;
        maxChars: number;
        remainingChars: number;
        content: string;
    };
    recentLedger: LedgerEntry[];
    recentCommits: {
        sha: string;
        ts: string;
        subject: string;
    }[];
    advisoryOverlaps: AdvisoryOverlap[];
    corruptLedgerLines: number;
    guidance: string[];
}
export declare function collectReflectionBundle(projectRoot: string, options?: {
    sinceDays?: number;
    maxEntries?: number;
    maxCommits?: number;
    saveToCache?: boolean;
}): {
    bundle: ReflectionBundle;
    cachePath?: string;
};
export interface ReflectionApplyResult {
    action: "no_entry" | "recorded" | "recorded_and_promoted" | "dry_run";
    reason?: string;
    entry?: LedgerEntry;
    promoted?: boolean;
    profileCharsAfter?: number;
    profileMaxChars?: number;
    profileDiff?: {
        section: ProfileSection;
        addedLine: string;
        replacedLine?: string;
    };
}
export declare function applyReflectionDraft(projectRoot: string, rawDraft: unknown, options?: {
    promote?: boolean;
    dryRun?: boolean;
    agent?: string;
    redactSecrets?: boolean;
}): ReflectionApplyResult;
