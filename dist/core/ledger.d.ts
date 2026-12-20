import { type LedgerEntry } from "./types.js";
export declare const LEDGER_REL = ".agents/harness-ledger.jsonl";
export declare const MAX_SUMMARY_CHARS = 240;
export interface LedgerCorruptLine {
    line: number;
    error: string;
}
export interface LedgerReadResult {
    exists: boolean;
    filePath: string;
    entries: LedgerEntry[];
    corruptLines: LedgerCorruptLine[];
}
export interface AdvisoryOverlap {
    file: string;
    agents: string[];
    entryIds: string[];
}
export declare function createLedgerId(now?: Date): string;
export declare function validateLedgerEntryInput(raw: unknown, options?: {
    redactSecrets?: boolean;
}): {
    ok: true;
    entry: LedgerEntry;
    redactedCount: number;
} | {
    ok: false;
    errors: string[];
};
export declare function appendLedgerEntry(projectRoot: string, raw: unknown, options?: {
    redactSecrets?: boolean;
}): {
    entry: LedgerEntry;
    redactedCount: number;
    filePath: string;
};
export declare function readLedger(projectRoot: string): LedgerReadResult;
/**
 * Advisory write-scope overlap detection (non-blocking) across recent open handoff/error records
 * authored by different agents.
 */
export declare function detectAdvisoryFileOverlaps(entries: readonly LedgerEntry[], windowHours?: number, nowMs?: number): AdvisoryOverlap[];
