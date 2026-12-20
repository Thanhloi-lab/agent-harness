import { type ChildProcess } from "node:child_process";
export declare const HARNESS_TIMEOUT: "HARNESS_TIMEOUT";
export declare class HarnessTimeoutError extends Error {
    readonly code: "HARNESS_TIMEOUT";
    readonly timeoutMs: number;
    constructor(timeoutMs: number);
}
export interface ScopedDeadline {
    signal: AbortSignal;
    isOwnTimeout: () => boolean;
    dispose: () => void;
}
/**
 * Cooperative scoped deadline using AbortController.
 * Distinguishes this wrapper's own timeout from any outer/upstream cancellation.
 */
export declare function createScopedDeadline(upstream: AbortSignal | undefined, timeoutMs: number, code?: string): ScopedDeadline;
export declare function runWithTimeout<T>(timeoutMs: number | undefined, upstream: AbortSignal | undefined, fn: (signal: AbortSignal | undefined) => Promise<T>): Promise<T>;
/**
 * Best-effort cross-platform process tree termination for timed-out CLI commands.
 */
export declare function killProcessTree(child: ChildProcess): void;
