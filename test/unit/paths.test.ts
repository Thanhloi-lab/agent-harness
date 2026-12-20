import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  assertInsideRoot,
  atomicWriteFileSync,
  normalizeRelPath,
  safeAppendLineSync,
  sanitizeSegment,
} from "../../src/core/paths.js";

describe("paths", () => {
  it("normalizes valid repo-relative paths", () => {
    assert.equal(normalizeRelPath("src\\core\\paths.ts"), "src/core/paths.ts");
    assert.equal(normalizeRelPath("./.agents/HARNESS_PROFILE.md"), ".agents/HARNESS_PROFILE.md");
    assert.equal(normalizeRelPath("a//b/c/"), "a/b/c");
  });

  it("rejects escapes, absolute paths, drive letters, and NUL bytes", () => {
    for (const bad of [
      "",
      "   ",
      "/",
      "/etc/passwd",
      "C:\\Windows\\System32",
      "\\\\server\\share\\x",
      "../outside.txt",
      "a/../../outside.txt",
      "a/\0b",
      ".",
    ]) {
      assert.throws(() => normalizeRelPath(bad), `expected reject for ${JSON.stringify(bad)}`);
    }
  });

  it("checks containment inside root", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-paths-"));
    try {
      const inside = assertInsideRoot(tmp, ".agents/ledger.jsonl");
      assert.equal(inside, path.join(tmp, ".agents", "ledger.jsonl"));
      assert.throws(() => assertInsideRoot(tmp, "../escape.txt"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("writes atomically with optional backup and appends lines", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-atomic-"));
    try {
      const target = path.join(tmp, "sub", "data.txt");
      atomicWriteFileSync(target, "v1\n");
      assert.equal(fs.readFileSync(target, "utf8"), "v1\n");

      atomicWriteFileSync(target, "v2\n", { backup: true });
      assert.equal(fs.readFileSync(target, "utf8"), "v2\n");
      assert.equal(fs.readFileSync(`${target}.bak`, "utf8"), "v1\n");

      const logFile = path.join(tmp, "ledger.jsonl");
      safeAppendLineSync(logFile, '{"a":1}');
      safeAppendLineSync(logFile, '{"a":2}');
      assert.equal(fs.readFileSync(logFile, "utf8"), '{"a":1}\n{"a":2}\n');
      assert.throws(() => safeAppendLineSync(logFile, "bad\nline"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("sanitizes single filename segments", () => {
    assert.equal(sanitizeSegment("../../weird name!.txt"), "weird-name-.txt");
    assert.equal(sanitizeSegment("..."), "artifact");
  });
});
