import { type GuardConfig } from "./types.js";
export declare const DEFAULT_GUARD_EXCLUDE: readonly ["todo_write", "update_steps", "update_focus", "update_goal", "team_task_update"];
export declare const DEFAULT_GUARD_RESTART_AFTER: readonly ["wait_agent", "job_output", "ask_user_question", "ask_question"];
export interface GuardState {
    key: string;
    count: number;
    updatedAt: number;
}
export interface GuardObservation {
    toolName: string;
    args: unknown;
    isError?: boolean;
}
export interface GuardDecision {
    count: number;
    reminder?: string;
    tier?: "gentle" | "detailed";
}
/**
 * Deterministic canonical JSON representation of tool arguments (property-order independent).
 */
export declare function canonicalizeArgs(value: unknown): string;
export declare function wildcardToRegExp(pattern: string): RegExp;
export declare function previewCanonicalArgs(canonical: string, cap: number): string;
export interface NormalizedGuardConfig {
    thresholds: number[];
    include: RegExp[];
    exclude: RegExp[];
    restartCountAfter: RegExp[];
    argumentsPreviewChars: number;
}
export declare function validateGuardConfig(cfg?: GuardConfig): NormalizedGuardConfig;
/**
 * Pure state-transition observer for advisory repeat-tool reminders.
 * Never vetoes calls.
 */
export declare function observeToolCall(prevState: GuardState | null, obs: GuardObservation, config: NormalizedGuardConfig, nowMs?: number): {
    nextState: GuardState | null;
    decision: GuardDecision;
};
export declare function guardStatePath(projectRoot: string, sessionKey: string): string;
export declare function loadGuardState(statePath: string, ttlMs?: number, nowMs?: number): GuardState | null;
export declare function saveGuardState(statePath: string, state: GuardState | null): void;
