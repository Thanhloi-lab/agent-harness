/**
 * Expand a leading `~` to the current user's home directory.
 */
export declare function expandHome(inputPath: string): string;
/**
 * Normalize a project-relative path using forward slashes and reject any escape
 * (absolute paths, Windows drive prefixes, UNC paths, NUL bytes, or `..` segments).
 */
export declare function normalizeRelPath(raw: string): string;
/**
 * Resolve `targetPath` relative to `rootDir` and verify it stays inside `rootDir`.
 */
export declare function assertInsideRoot(rootDir: string, targetPath: string): string;
/**
 * Walk upward from `cwd` to locate the project root (`.agents/HARNESS_PROFILE.md`,
 * `.agents/harness-ledger.jsonl`, or `.git`). Never climbs into `os.homedir()`
 * when starting inside a subdirectory (e.g. `%TEMP%` or `~/projects/new-app`).
 * Falls back to `path.resolve(cwd)` if no project marker exists.
 */
export declare function resolveProjectRoot(cwd?: string): string;
/**
 * Sanitize an arbitrary label into a single safe filename segment.
 */
export declare function sanitizeSegment(raw: string, fallback?: string): string;
/**
 * Atomic file write with Windows retry backoff on transient rename locks.
 * Never silently falls back to non-atomic in-place overwrite.
 */
export declare function atomicWriteFileSync(filePath: string, content: string | Uint8Array, options?: {
    mode?: number;
    backup?: boolean;
}): void;
/**
 * Append a single validated line (LF-terminated) with brief Windows lock retries.
 */
export declare function safeAppendLineSync(filePath: string, line: string): void;
