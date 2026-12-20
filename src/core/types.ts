export const LEDGER_SCHEMA_VERSION = 1 as const;
export const PROFILE_MAX_CHARS = 1500;
export const POINTER_MAX_CHARS = 350;
export const SKILL_MAX_CHARS = 4000;
export const DEFAULT_MAX_INLINE_CHARS = 16000;
export const DEFAULT_HISTORY_LIMIT = 15;
export const MAX_HISTORY_LIMIT = 50;
export const DEFAULT_HISTORY_MAX_CHARS = 4000;
export const DEFAULT_GUARD_THRESHOLDS = [3, 5, 8] as const;
export const DEFAULT_ARG_PREVIEW_CHARS = 500;

export const LEDGER_KINDS = [
  "error",
  "fix",
  "verify",
  "decision",
  "lesson",
  "handoff",
  "note",
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_SCOPES = ["invariant", "domain", "workspace"] as const;
export type LedgerScope = (typeof LEDGER_SCOPES)[number];

export const LEDGER_STATUSES = [
  "open",
  "resolved",
  "verified",
  "superseded",
] as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[number];

export const REFLECTION_VERDICTS = [
  "helped",
  "hurt",
  "no_effect",
  "confounded",
] as const;
export type ReflectionVerdict = (typeof REFLECTION_VERDICTS)[number];

export const REFLECTION_CONFIDENCES = ["high", "medium", "low"] as const;
export type ReflectionConfidence = (typeof REFLECTION_CONFIDENCES)[number];

export const PROFILE_SECTIONS = [
  "Workspace",
  "Invariant",
  "Domain",
  "Triggers",
] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

export const AGENT_IDS = [
  "antigravity",
  "codex",
  "claude",
  "cursor",
  "windsurf",
  "gemini",
] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const HISTORY_SOURCES = [
  "ledger",
  "git",
  "verify",
  "transcripts",
] as const;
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
