import { spawnSync } from "node:child_process";
export const HARNESS_TIMEOUT = "HARNESS_TIMEOUT";
export class HarnessTimeoutError extends Error {
    code = HARNESS_TIMEOUT;
    timeoutMs;
    constructor(timeoutMs) {
        super(`Operation timed out after ${timeoutMs}ms`);
        this.name = "HarnessTimeoutError";
        this.timeoutMs = timeoutMs;
    }
}
/**
 * Cooperative scoped deadline using AbortController.
 * Distinguishes this wrapper's own timeout from any outer/upstream cancellation.
 */
export function createScopedDeadline(upstream, timeoutMs, code = HARNESS_TIMEOUT) {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
        throw new RangeError(`timeoutMs must be a positive number (received ${timeoutMs})`);
    }
    const controller = new AbortController();
    const reasonTag = { code, timeoutMs };
    let firedByUs = false;
    const onUpstreamAbort = () => {
        if (!controller.signal.aborted) {
            controller.abort(upstream?.reason);
        }
    };
    if (upstream) {
        if (upstream.aborted) {
            controller.abort(upstream.reason);
        }
        else {
            upstream.addEventListener("abort", onUpstreamAbort, { once: true });
        }
    }
    const timer = setTimeout(() => {
        if (!controller.signal.aborted) {
            firedByUs = true;
            controller.abort(reasonTag);
        }
    }, timeoutMs);
    timer.unref?.();
    return {
        signal: controller.signal,
        isOwnTimeout: () => firedByUs && controller.signal.reason === reasonTag,
        dispose: () => {
            clearTimeout(timer);
            upstream?.removeEventListener("abort", onUpstreamAbort);
        },
    };
}
export async function runWithTimeout(timeoutMs, upstream, fn) {
    if (timeoutMs === undefined) {
        return fn(upstream);
    }
    const deadline = createScopedDeadline(upstream, timeoutMs);
    try {
        const result = await fn(deadline.signal);
        if (deadline.isOwnTimeout()) {
            throw new HarnessTimeoutError(timeoutMs);
        }
        return result;
    }
    catch (err) {
        if (deadline.isOwnTimeout()) {
            throw new HarnessTimeoutError(timeoutMs);
        }
        throw err;
    }
    finally {
        deadline.dispose();
    }
}
/**
 * Best-effort cross-platform process tree termination for timed-out CLI commands.
 */
export function killProcessTree(child) {
    const pid = child.pid;
    if (!pid)
        return;
    if (process.platform === "win32") {
        try {
            spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
                stdio: "ignore",
                windowsHide: true,
            });
        }
        catch {
            try {
                child.kill();
            }
            catch {
                // already exited
            }
        }
        return;
    }
    try {
        process.kill(-pid, "SIGTERM");
    }
    catch {
        try {
            child.kill("SIGTERM");
        }
        catch {
            // already exited
        }
    }
}
