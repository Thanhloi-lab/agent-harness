export const LEDGER_SCHEMA_VERSION = 1;
export const PROFILE_MAX_CHARS = 1500;
export const POINTER_MAX_CHARS = 350;
export const SKILL_MAX_CHARS = 4000;
export const DEFAULT_MAX_INLINE_CHARS = 16000;
export const DEFAULT_HISTORY_LIMIT = 15;
export const MAX_HISTORY_LIMIT = 50;
export const DEFAULT_HISTORY_MAX_CHARS = 4000;
export const DEFAULT_GUARD_THRESHOLDS = [3, 5, 8];
export const DEFAULT_ARG_PREVIEW_CHARS = 500;
export const LEDGER_KINDS = [
    "error",
    "fix",
    "verify",
    "decision",
    "lesson",
    "handoff",
    "note",
];
export const LEDGER_SCOPES = ["invariant", "domain", "workspace"];
export const LEDGER_STATUSES = [
    "open",
    "resolved",
    "verified",
    "superseded",
];
export const REFLECTION_VERDICTS = [
    "helped",
    "hurt",
    "no_effect",
    "confounded",
];
export const REFLECTION_CONFIDENCES = ["high", "medium", "low"];
export const PROFILE_SECTIONS = [
    "Workspace",
    "Invariant",
    "Domain",
    "Triggers",
];
export const AGENT_IDS = [
    "antigravity",
    "codex",
    "claude",
    "cursor",
    "windsurf",
    "gemini",
];
export const HISTORY_SOURCES = [
    "ledger",
    "git",
    "verify",
    "transcripts",
];
