import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const RETRY_DELAYS_MS = [15, 30, 60, 100, 150, 220];
const RETRYABLE_WIN_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
function sleepSync(ms) {
    const arr = new Int32Array(new SharedArrayBuffer(4));
    Atomics.wait(arr, 0, 0, ms);
}
/**
 * Expand a leading `~` to the current user's home directory.
 */
export function expandHome(inputPath) {
    if (inputPath === "~")
        return os.homedir();
    if (inputPath.startsWith("~/") || inputPath.startsWith("~\\")) {
        return path.join(os.homedir(), inputPath.slice(2));
    }
    return inputPath;
}
/**
 * Normalize a project-relative path using forward slashes and reject any escape
 * (absolute paths, Windows drive prefixes, UNC paths, NUL bytes, or `..` segments).
 */
export function normalizeRelPath(raw) {
    if (typeof raw !== "string") {
        throw new Error("Path must be a string");
    }
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new Error("Path must not be empty");
    }
    if (trimmed.includes("\0")) {
        throw new Error(`Path contains NUL byte: ${JSON.stringify(raw)}`);
    }
    const unified = trimmed.replaceAll("\\", "/");
    if (unified.startsWith("/") ||
        unified.startsWith("//") ||
        /^[A-Za-z]:/.test(unified)) {
        throw new Error(`Path must be repo-relative, not absolute: ${raw}`);
    }
    let normalized = unified;
    while (normalized.startsWith("./")) {
        normalized = normalized.slice(2);
    }
    normalized = normalized.replace(/\/+/g, "/").replace(/\/$/, "");
    if (!normalized || normalized === ".") {
        throw new Error(`Path must name a file or subdirectory: ${raw}`);
    }
    const segments = normalized.split("/");
    if (segments.some((seg) => seg === ".." || seg === ".")) {
        throw new Error(`Path escapes repository root: ${raw}`);
    }
    return normalized;
}
/**
 * Resolve `targetPath` relative to `rootDir` and verify it stays inside `rootDir`.
 */
export function assertInsideRoot(rootDir, targetPath) {
    const absRoot = path.resolve(rootDir);
    const absTarget = path.resolve(absRoot, targetPath);
    const rootCmp = process.platform === "win32" ? absRoot.toLowerCase() : absRoot;
    const targetCmp = process.platform === "win32" ? absTarget.toLowerCase() : absTarget;
    const rel = path.relative(rootCmp, targetCmp);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new Error(`Resolved path escapes root (${absRoot}): ${targetPath}`);
    }
    return absTarget;
}
/**
 * Walk upward from `cwd` to locate the project root (`.agents/HARNESS_PROFILE.md`,
 * `.agents/harness-ledger.jsonl`, or `.git`). Never climbs into `os.homedir()`
 * when starting inside a subdirectory (e.g. `%TEMP%` or `~/projects/new-app`).
 * Falls back to `path.resolve(cwd)` if no project marker exists.
 */
export function resolveProjectRoot(cwd = process.cwd()) {
    const start = path.resolve(cwd);
    const home = path.resolve(os.homedir());
    const homeCmp = process.platform === "win32" ? home.toLowerCase() : home;
    let cur = start;
    while (true) {
        const curCmp = process.platform === "win32" ? cur.toLowerCase() : cur;
        if (curCmp === homeCmp && cur !== start) {
            return start;
        }
        if (fs.existsSync(path.join(cur, ".agents", "HARNESS_PROFILE.md")) ||
            fs.existsSync(path.join(cur, ".agents", "harness-ledger.jsonl")) ||
            fs.existsSync(path.join(cur, ".git"))) {
            return cur;
        }
        const parent = path.dirname(cur);
        if (parent === cur)
            return start;
        cur = parent;
    }
}
/**
 * Sanitize an arbitrary label into a single safe filename segment.
 */
export function sanitizeSegment(raw, fallback = "artifact") {
    const base = path.basename(String(raw ?? "").replaceAll("\\", "/"));
    const cleaned = base
        .replace(/[^A-Za-z0-9._-]+/g, "-")
        .replace(/^[.-]+/, "")
        .replace(/[.-]+$/, "")
        .slice(0, 64);
    return cleaned || fallback;
}
/**
 * Atomic file write with Windows retry backoff on transient rename locks.
 * Never silently falls back to non-atomic in-place overwrite.
 */
export function atomicWriteFileSync(filePath, content, options = {}) {
    const absPath = path.resolve(filePath);
    const dir = path.dirname(absPath);
    fs.mkdirSync(dir, { recursive: true });
    if (options.backup && fs.existsSync(absPath)) {
        const bakPath = `${absPath}.bak`;
        fs.copyFileSync(absPath, bakPath);
    }
    const rand = crypto.randomBytes(6).toString("hex");
    const tmpPath = path.join(dir, `.${path.basename(absPath)}.${process.pid}.${rand}.tmp`);
    let fd;
    try {
        fd = fs.openSync(tmpPath, "wx", options.mode ?? 0o644);
        if (typeof content === "string") {
            fs.writeFileSync(fd, content, { encoding: "utf8" });
        }
        else {
            fs.writeFileSync(fd, content);
        }
        try {
            fs.fsyncSync(fd);
        }
        catch {
            // Some virtual/network filesystems do not support fsync on regular files.
        }
        fs.closeSync(fd);
        fd = undefined;
        let lastErr;
        for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
            try {
                fs.renameSync(tmpPath, absPath);
                return;
            }
            catch (err) {
                const code = err?.code;
                if (process.platform === "win32" &&
                    code &&
                    RETRYABLE_WIN_CODES.has(code) &&
                    attempt < RETRY_DELAYS_MS.length) {
                    lastErr = err;
                    sleepSync(RETRY_DELAYS_MS[attempt]);
                    continue;
                }
                throw err;
            }
        }
        throw lastErr;
    }
    catch (err) {
        if (fd !== undefined) {
            try {
                fs.closeSync(fd);
            }
            catch {
                // ignore close error during cleanup
            }
        }
        try {
            if (fs.existsSync(tmpPath))
                fs.unlinkSync(tmpPath);
        }
        catch {
            // ignore cleanup error
        }
        throw err;
    }
}
/**
 * Append a single validated line (LF-terminated) with brief Windows lock retries.
 */
export function safeAppendLineSync(filePath, line) {
    if (line.includes("\n") || line.includes("\r")) {
        throw new Error("safeAppendLineSync requires a single line without CR/LF");
    }
    const absPath = path.resolve(filePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    const payload = `${line}\n`;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
        try {
            fs.appendFileSync(absPath, payload, { encoding: "utf8" });
            return;
        }
        catch (err) {
            const code = err?.code;
            if (process.platform === "win32" &&
                code &&
                RETRYABLE_WIN_CODES.has(code) &&
                attempt < RETRY_DELAYS_MS.length) {
                sleepSync(RETRY_DELAYS_MS[attempt]);
                continue;
            }
            throw err;
        }
    }
}
