import { type HistoryResult, type HistorySource, type LedgerEntry } from "./types.js";
export interface HistoryQueryOptions {
    projectRoot: string;
    query?: string;
    sources?: HistorySource[];
    kind?: string;
    scope?: string;
    agent?: string;
    file?: string;
    since?: string;
    limit?: number;
    maxChars?: number;
    snippetChars?: number;
    cursor?: string;
    transcripts?: string[];
    gitMaxCommits?: number;
}
export declare function queryHistory(opts: HistoryQueryOptions): HistoryResult;
export declare function showHistoryItem(projectRoot: string, id: string, options?: {
    context?: number;
    maxChars?: number;
}): {
    kind: "ledger";
    target: LedgerEntry;
    before: LedgerEntry[];
    after: LedgerEntry[];
} | {
    kind: "git";
    commit: string;
    details: string;
    truncated: boolean;
};
