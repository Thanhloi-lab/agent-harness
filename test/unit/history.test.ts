import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { queryHistory, showHistoryItem } from "../../src/core/history.js";
import { appendLedgerEntry } from "../../src/core/ledger.js";

describe("history (multi-source bounded query)", () => {
  it("queries ledger + git + opt-in transcript with literal data matching, pagination, and show window", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-hist-"));
    try {
      execFileSync("git", ["init"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["config", "user.name", "Test"], { cwd: tmp, stdio: "ignore" });
      fs.writeFileSync(path.join(tmp, "app.ts"), "export const x = 1;\n", "utf8");
      execFileSync("git", ["add", "app.ts"], { cwd: tmp, stdio: "ignore" });
      execFileSync("git", ["commit", "-m", "Fix [win32] rename lock"], { cwd: tmp, stdio: "ignore" });

      const e1 = appendLedgerEntry(tmp, {
        kind: "error",
        scope: "workspace",
        summary: "Hit [win32] EPERM during rename",
        files: ["app.ts"],
      });
      const e2 = appendLedgerEntry(tmp, {
        kind: "fix",
        scope: "workspace",
        summary: "Added backoff retry for [win32] rename",
        files: ["app.ts"],
        evidence: { ref: e1.entry.id },
      });
      const e3 = appendLedgerEntry(tmp, {
        kind: "verify",
        scope: "workspace",
        summary: "PASS npm test",
        evidence: { exitCode: 0 },
      });

      const transcriptPath = path.join(tmp, "session.jsonl");
      fs.writeFileSync(
        transcriptPath,
        JSON.stringify({ ts: new Date().toISOString(), text: "Confirmed [win32] fix works; key=sk-proj-abc1234567890123456789012345" }) + "\n",
        "utf8",
      );

      // Query contains regex metacharacters `[win32]` -> treated strictly as literal data
      const res = queryHistory({
        projectRoot: tmp,
        query: "[win32]",
        sources: ["ledger", "git", "transcripts"],
        transcripts: ["session.jsonl", ".env"],
        limit: 2,
      });

      assert.equal(res.hits.length, 2);
      assert.ok(res.nextCursor);
      assert.ok(res.coverage.sourcesRead.includes("ledger"));
      assert.ok(res.coverage.sourcesRead.includes("git"));
      assert.ok(res.coverage.sourcesRead.includes("transcripts"));
      assert.ok(res.coverage.skipped.some((s) => s.includes("sensitive")));

      const page2 = queryHistory({
        projectRoot: tmp,
        query: "[win32]",
        sources: ["ledger", "git", "transcripts"],
        transcripts: ["session.jsonl", ".env"],
        limit: 2,
        cursor: res.nextCursor,
      });
      assert.equal(page2.hits.length, 2);
      // Verify secret in transcript hit was redacted
      const allHits = [...res.hits, ...page2.hits];
      const trHit = allHits.find((h) => h.source === "transcripts");
      assert.ok(trHit);
      assert.ok(!trHit.snippet.includes("sk-proj-abc1234567890123456789012345"));

      // Stale cursor detection after ledger mutation
      appendLedgerEntry(tmp, {
        kind: "note",
        scope: "workspace",
        summary: "Another [win32] observation",
      });
      assert.throws(
        () =>
          queryHistory({
            projectRoot: tmp,
            query: "[win32]",
            sources: ["ledger", "git", "transcripts"],
            transcripts: ["session.jsonl", ".env"],
            limit: 2,
            cursor: res.nextCursor,
          }),
        /HISTORY_STALE_CURSOR/,
      );

      // Show bounded window around e2
      const win = showHistoryItem(tmp, e2.entry.id, { context: 1 });
      assert.equal(win.kind, "ledger");
      if (win.kind === "ledger") {
        assert.equal(win.target.id, e2.entry.id);
        assert.equal(win.before[0]?.id, e1.entry.id);
        assert.equal(win.after[0]?.id, e3.entry.id);
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
