import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { sanitizeSegment } from "./paths.js";
export const SPILL_DIR_REL = ".agents/spills";
/**
 * Save full text verbatim into an owner-only spill file using exclusive `wx`
 * creation so a planted symlink cannot redirect writes.
 */
export function saveSpillText(spillRoot, options) {
    const nsHash = crypto
        .createHash("sha256")
        .update(options.namespace)
        .digest("hex")
        .slice(0, 12);
    const absRoot = path.resolve(spillRoot);
    fs.mkdirSync(absRoot, { recursive: true, mode: 0o700 });
    const bucketDir = path.join(absRoot, `ns-${nsHash}`);
    fs.mkdirSync(bucketDir, { recursive: true, mode: 0o700 });
    const safeName = sanitizeSegment(options.suggestedName, "output.log");
    const bytes = Buffer.byteLength(options.content, "utf8");
    for (let attempt = 0; attempt < 5; attempt++) {
        const rand = crypto.randomBytes(4).toString("hex");
        const filePath = path.join(bucketDir, `${rand}-${safeName}`);
        try {
            const fd = fs.openSync(filePath, "wx", 0o600);
            try {
                fs.writeFileSync(fd, options.content, "utf8");
            }
            finally {
                fs.closeSync(fd);
            }
            return {
                locator: filePath,
                bytes,
                retrievalHint: "Use your native file-read tool with line ranges, or grep this path to inspect omitted output.",
            };
        }
        catch (err) {
            const code = err?.code;
            if (code === "EEXIST" && attempt < 4)
                continue;
            throw err;
        }
    }
    throw new Error("Failed to allocate unique spill filename");
}
export function formatSpillNotice(omittedBytes, ref) {
    return `\n\n(Omitted ${omittedBytes} bytes. Full output saved at: ${ref.locator} [${ref.bytes} bytes]. ${ref.retrievalHint})`;
}
/**
 * Bound oversized text with an ordered 50/50 head+tail preview and a readable
 * spill locator. Best-effort: storage failures preserve original output with a warning.
 */
export function applySpillPolicy(content, options) {
    if (options.skip ||
        !Number.isFinite(options.maxInlineChars) ||
        options.maxInlineChars <= 0 ||
        content.length <= options.maxInlineChars) {
        return { text: content, spilled: false, omittedBytes: 0 };
    }
    let ref;
    try {
        ref = saveSpillText(options.spillRoot, {
            namespace: options.namespace,
            suggestedName: options.suggestedName,
            content,
        });
    }
    catch (err) {
        return {
            text: content,
            spilled: false,
            omittedBytes: 0,
            warning: `Spill write failed (${err.message}); keeping inline output`,
        };
    }
    const sep = "\n\n[... omitted middle ...]\n\n";
    // Estimate notice using worst-case full byte count so final length never exceeds cap.
    const fullNotice = formatSpillNotice(ref.bytes, ref);
    if (fullNotice.length > options.maxInlineChars) {
        return {
            text: content,
            spilled: false,
            ref,
            omittedBytes: 0,
            warning: `maxInlineChars (${options.maxInlineChars}) smaller than spill notice; keeping inline output`,
        };
    }
    const remaining = options.maxInlineChars - fullNotice.length - sep.length;
    if (remaining < 64) {
        const noticeOnly = formatSpillNotice(ref.bytes, ref).trimStart();
        return {
            text: noticeOnly,
            spilled: true,
            ref,
            omittedBytes: ref.bytes,
        };
    }
    const headCap = Math.floor(remaining / 2);
    const tailCap = remaining - headCap;
    const head = content.slice(0, headCap);
    const tail = content.slice(content.length - tailCap);
    const omittedStr = content.slice(headCap, content.length - tailCap);
    const omittedBytes = Buffer.byteLength(omittedStr, "utf8");
    const notice = formatSpillNotice(omittedBytes, ref);
    return {
        text: `${head}${sep}${tail}${notice}`,
        spilled: true,
        ref,
        omittedBytes,
    };
}
/**
 * Remove expired files under `dirPath` older than `retentionDays`.
 */
export function gcDirectory(dirPath, retentionDays = 14, nowMs = Date.now()) {
    const abs = path.resolve(dirPath);
    if (!fs.existsSync(abs))
        return { removedFiles: 0, freedBytes: 0 };
    const cutoff = nowMs - retentionDays * 86_400_000;
    let removedFiles = 0;
    let freedBytes = 0;
    const walk = (cur) => {
        for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
            const p = path.join(cur, ent.name);
            if (ent.isDirectory()) {
                walk(p);
                try {
                    if (fs.readdirSync(p).length === 0)
                        fs.rmdirSync(p);
                }
                catch {
                    // ignore non-empty or permission races
                }
            }
            else if (ent.isFile()) {
                const st = fs.statSync(p);
                if (st.mtimeMs < cutoff) {
                    freedBytes += st.size;
                    fs.unlinkSync(p);
                    removedFiles++;
                }
            }
        }
    };
    walk(abs);
    return { removedFiles, freedBytes };
}
