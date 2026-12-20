import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import {
  appendLedgerEntry,
  detectAdvisoryFileOverlaps,
  readLedger,
  validateLedgerEntryInput,
} from "../../src/core/ledger.js";

describe("ledger", () => {
  it("validates, appends, and reads entries while counting corrupt lines honestly", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-ledger-"));
    try {
      const appended = appendLedgerEntry(tmp, {
        kind: "fix",
        agent: "antigravity",
        scope: "workspace",
        summary: "Fixed Win32 rename retry",
        files: ["src\\core\\paths.ts"],
        tags: ["Windows", "FS"],
        evidence: { commit: "abc1234", exitCode: 0 },
      });
      assert.equal(appended.entry.v, 1);
      assert.deepEqual(appended.entry.files, ["src/core/paths.ts"]);
      assert.deepEqual(appended.entry.tags, ["windows", "fs"]);

      // Append one corrupt JSON line and one unsupported future schema version.
      fs.appendFileSync(appended.filePath, "{bad json\n", "utf8");
      fs.appendFileSync(
        appended.filePath,
        JSON.stringify({ v: 99, kind: "note", scope: "workspace", summary: "future" }) + "\n",
        "utf8",
      );

      const read = readLedger(tmp);
      assert.equal(read.entries.length, 1);
      assert.equal(read.corruptLines.length, 2);
      assert.ok(read.corruptLines[1]!.error.includes("newer than supported"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("refuses secrets and sensitive file paths unless explicitly redacted", () => {
    const badSecret = validateLedgerEntryInput({
      kind: "note",
      scope: "workspace",
      summary: "Used token ghp_1234567890abcdefghijklmnopqrstuvwxyz",
    });
    assert.equal(badSecret.ok, false);

    const redacted = validateLedgerEntryInput(
      {
        kind: "note",
        scope: "workspace",
        summary: "Used token ghp_1234567890abcdefghijklmnopqrstuvwxyz",
      },
      { redactSecrets: true },
    );
    assert.equal(redacted.ok, true);
    if (redacted.ok) {
      assert.equal(redacted.redactedCount, 1);
      assert.ok(redacted.entry.summary.includes("[REDACTED:github_token]"));
    }

    const badFile = validateLedgerEntryInput({
      kind: "note",
      scope: "workspace",
      summary: "Checked env",
      files: [".env.local"],
    });
    assert.equal(badFile.ok, false);
  });

  it("detects advisory file overlaps across distinct agents on open handoffs", () => {
    const now = new Date().toISOString();
    const overlaps = detectAdvisoryFileOverlaps([
      {
        v: 1,
        id: "hl_1",
        ts: now,
        kind: "handoff",
        agent: "antigravity",
        scope: "workspace",
        status: "open",
        summary: "Editing auth",
        files: ["src/auth.ts", "src/a.ts"],
      },
      {
        v: 1,
        id: "hl_2",
        ts: now,
        kind: "handoff",
        agent: "codex",
        scope: "workspace",
        status: "open",
        summary: "Refactoring auth",
        files: ["src/auth.ts", "src/b.ts"],
      },
    ]);
    assert.equal(overlaps.length, 1);
    assert.equal(overlaps[0]!.file, "src/auth.ts");
    assert.deepEqual(overlaps[0]!.agents, ["antigravity", "codex"]);
  });
});
