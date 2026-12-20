import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { appendLedgerEntry } from "../../src/core/ledger.js";
import { DEFAULT_PROFILE_TEMPLATE, writeProfile } from "../../src/core/profile.js";
import {
  applyReflectionDraft,
  collectReflectionBundle,
} from "../../src/core/reflect.js";

describe("reflect (evidence-backed lesson validation & promotion)", () => {
  it("supports NO_ENTRY, rejects fabricated evidence and platitudes, gates confounded, and enforces 1,500-char profile cap", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-reflect-"));
    try {
      writeProfile(tmp, DEFAULT_PROFILE_TEMPLATE);
      fs.writeFileSync(path.join(tmp, "src-file.ts"), "export {};\n", "utf8");
      const baseEntry = appendLedgerEntry(tmp, {
        kind: "fix",
        scope: "invariant",
        summary: "Switched spawn to shell:true on Windows",
        files: ["src-file.ts"],
      });

      const collected = collectReflectionBundle(tmp);
      assert.ok(collected.bundle.evidenceBoundary.includes("DATA_ONLY"));
      assert.equal(collected.bundle.recentLedger.length, 1);

      // Explicit NO_ENTRY
      const keep = applyReflectionDraft(tmp, {
        noEntry: true,
        reason: "One-off typo, not reusable",
      });
      assert.equal(keep.action, "no_entry");

      // Rejects fabricated ledger ref
      assert.throws(
        () =>
          applyReflectionDraft(tmp, {
            scope: "invariant",
            cue: "Spawning commands on Windows",
            rule: "Use shell:true when passing quoted command strings on win32",
            verdict: "helped",
            confidence: "high",
            evidence: { ref: "hl_nonexistent_0000" },
          }),
        /does not match any recorded entry/,
      );

      // Rejects generic platitude
      assert.throws(
        () =>
          applyReflectionDraft(tmp, {
            scope: "invariant",
            cue: "Any edit",
            rule: "Be thorough",
            verdict: "helped",
            confidence: "high",
            evidence: { ref: baseEntry.entry.id },
          }),
        /too generic/,
      );

      // Confounded lesson: allowed in ledger, BLOCKED from --promote
      assert.throws(
        () =>
          applyReflectionDraft(
            tmp,
            {
              scope: "invariant",
              cue: "Multi-file refactor with flaky tests",
              rule: "Run isolated unit test file before full suite",
              verdict: "confounded",
              confidence: "medium",
              evidence: { ref: baseEntry.entry.id },
            },
            { promote: true },
          ),
        /Cannot promote/,
      );

      const confoundedLogged = applyReflectionDraft(tmp, {
        scope: "invariant",
        cue: "Multi-file refactor with flaky tests",
        rule: "Run isolated unit test file before full suite",
        verdict: "confounded",
        confidence: "medium",
        evidence: { ref: baseEntry.entry.id },
      });
      assert.equal(confoundedLogged.action, "recorded");

      // Valid grounded lesson + promote succeeds and updates HARNESS_PROFILE.md
      const promoted = applyReflectionDraft(
        tmp,
        {
          scope: '"invariant"', // tests argument healing on reflection draft!
          cue: "Spawning quoted commands on Windows",
          rule: "Use spawn(cmd, { shell: true }) on win32 instead of unescaped cmd /c argv",
          verdict: '":helped"',
          confidence: "high",
          files: ["src-file.ts"],
          evidence: { ref: baseEntry.entry.id },
          profileSection: "Invariant",
          profileLine: "- On win32, use spawn(cmd, { shell: true }) for quoted shell strings.",
        },
        { promote: true },
      );
      assert.equal(promoted.action, "recorded_and_promoted");
      assert.equal(promoted.promoted, true);
      assert.ok((promoted.profileCharsAfter ?? 0) <= 1500);

      // Over-budget promote is rejected until caller supplies replaceLine
      const nearFull = `${DEFAULT_PROFILE_TEMPLATE}\n${"a".repeat(1470 - DEFAULT_PROFILE_TEMPLATE.length)}\n`;
      writeProfile(tmp, nearFull);
      assert.throws(
        () =>
          applyReflectionDraft(
            tmp,
            {
              scope: "invariant",
              cue: "Budget test",
              rule: "Always trim old rules before adding long rules to profile",
              verdict: "helped",
              confidence: "high",
              evidence: { ref: baseEntry.entry.id },
              profileSection: "Invariant",
              profileLine: "- This long rule exceeds the remaining 30 characters in HARNESS_PROFILE.md.",
            },
            { promote: true },
          ),
        /Promotion rejected/,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
