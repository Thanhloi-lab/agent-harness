export declare const LEDGER_SCHEMA_VERSION: 1;
export declare const PROFILE_MAX_CHARS = 1500;
export declare const POINTER_MAX_CHARS = 350;
export declare const SKILL_MAX_CHARS = 4000;
export declare const DEFAULT_MAX_INLINE_CHARS = 16000;
export declare const DEFAULT_HISTORY_LIMIT = 15;
export declare const MAX_HISTORY_LIMIT = 50;
export declare const DEFAULT_HISTORY_MAX_CHARS = 4000;
export declare const DEFAULT_GUARD_THRESHOLDS: readonly [3, 5, 8];
export declare const DEFAULT_ARG_PREVIEW_CHARS = 500;
export declare const LEDGER_KINDS: readonly ["error", "fix", "verify", "decision", "lesson", "handoff", "note"];
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export declare const LEDGER_SCOPES: readonly ["invariant", "domain", "workspace"];
export type LedgerScope = (typeof LEDGER_SCOPES)[number];
export declare const LEDGER_STATUSES: readonly ["open", "resolved", "verified", "superseded"];
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];
export declare const REFLECTION_VERDICTS: readonly ["helped", "hurt", "no_effect", "confounded"];
export type ReflectionVerdict = (typeof REFLECTION_VERDICTS)[number];
export declare const REFLECTION_CONFIDENCES: readonly ["high", "medium", "low"];
export type ReflectionConfidence = (typeof REFLECTION_CONFIDENCES)[number];
export declare const PROFILE_SECTIONS: readonly ["Workspace", "Invariant", "Domain", "Triggers"];
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];
export declare const AGENT_IDS: readonly ["antigravity", "codex", "claude", "cursor", "windsurf", "gemini"];
export type AgentId = (typeof AGENT_IDS)[number];
export declare const HISTORY_SOURCES: readonly ["ledger", "git", "verify", "transcripts"];
export type HistorySource = (typeof HISTORY_SOURCES)[number];
export interface LedgerEvidence {
    ref?: string;
    cmd?: string;
    exitCode?: number;
    commit?: string;
    spill?: string;
    excerpt?: string;
}
export interface LessonPayload {
    cue: string;
    rule: string;
    verdict: ReflectionVerdict;
    confidence: ReflectionConfidence;
    supersedes?: string;
}
export interface LedgerEntry {
    v: typeof LEDGER_SCHEMA_VERSION;
    id: string;
    ts: string;
    kind: LedgerKind;
    agent: string;
    scope: LedgerScope;
    status?: LedgerStatus;
    summary: string;
    tags?: string[];
    files?: string[];
    evidence?: LedgerEvidence;
    lesson?: LessonPayload;
}
export interface SpillRef {
    locator: string;
    bytes: number;
    retrievalHint: string;
}
export interface SpillResult {
    text: string;
    spilled: boolean;
    ref?: SpillRef;
    omittedBytes: number;
    warning?: string;
}
export interface HistoryHit {
    source: HistorySource;
    id: string;
    ts: string | null;
    kind: string;
    scope?: string;
    files?: string[];
    summary: string;
    snippet: string;
    evidence?: LedgerEvidence;
    refPath?: string;
}
export interface HistoryCoverage {
    sourcesRead: HistorySource[];
    skipped: string[];
    corruptLines: number;
    complete: boolean;
}
export interface HistoryResult {
    hits: HistoryHit[];
    truncated: {
        hits: boolean;
        excerpts: boolean;
        bytes: boolean;
    };
    coverage: HistoryCoverage;
    nextCursor?: string;
}
export interface GuardConfig {
    thresholds?: number[];
    include?: string[];
    exclude?: string[];
    restartCountAfter?: string[];
    argumentsPreviewChars?: number;
}
export interface HarnessConfig {
    verify?: {
        commands?: string[];
        timeoutMs?: number;
        maxInlineChars?: number;
    };
    guard?: GuardConfig;
    spill?: {
        dir?: string;
        maxInlineChars?: number;
        retentionDays?: number;
    };
    transcripts?: string[];
}
export interface SurfaceSpec {
    id: AgentId;
    displayName: string;
    globalSkillDir: string;
    projectSkillDir?: string;
    globalRuleFile?: string;
    projectRuleFile: string;
    ruleCapChars?: number;
    hooksFile?: string;
    hookEvents?: readonly string[];
    mcpConfigPath?: string;
    mcpConfigKey?: string;
    notes?: string;
}
export interface ReflectionDraft {
    noEntry?: boolean;
    reason?: string;
    scope?: LedgerScope;
    summary?: string;
    cue?: string;
    rule?: string;
    evidence?: LedgerEvidence;
    verdict?: ReflectionVerdict;
    confidence?: ReflectionConfidence;
    tags?: string[];
    files?: string[];
    supersedes?: string;
    profileSection?: ProfileSection;
    profileLine?: string;
    replaceLine?: string;
}
