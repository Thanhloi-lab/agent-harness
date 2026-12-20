import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { installGlobalSkills } from "../../src/adapters/skill-installer.js";

const CLI = path.resolve("dist/cli/index.js");

function runAhar(args: string[], cwd: string): string {
  return execFileSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: "utf8",
  });
}

describe("CLI Phase 1 integration (init/profile/log/status/doctor)", () => {
  it("runs init --dry-run without writing, then init idempotently, log, status, profile check, doctor", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-cli-p1-"));
    try {
      const dry = runAhar(["init", "--project", "--with-pointer", "--agents", "codex,cursor", "--dry-run", "--json"], tmp);
      const dryJson = JSON.parse(dry) as { dryRun: boolean; actions: { action: string }[] };
      assert.equal(dryJson.dryRun, true);
      assert.ok(dryJson.actions.length >= 4);
      assert.equal(fs.existsSync(path.join(tmp, ".agents", "HARNESS_PROFILE.md")), false);

      // Actual init
      runAhar(["init", "--project", "--with-pointer", "--agents", "codex,cursor"], tmp);
      assert.equal(fs.existsSync(path.join(tmp, ".agents", "HARNESS_PROFILE.md")), true);
      assert.equal(fs.existsSync(path.join(tmp, ".agents", "harness-ledger.jsonl")), true);
      assert.equal(fs.existsSync(path.join(tmp, "AGENTS.md")), true);
      assert.equal(fs.existsSync(path.join(tmp, ".cursor", "rules", "agent-harness.mdc")), true);

      // Second init is strictly idempotent (all actions skipped)
      const second = JSON.parse(
        runAhar(["init", "--project", "--with-pointer", "--agents", "codex,cursor", "--json"], tmp),
      ) as { actions: { action: string }[] };
      assert.ok(second.actions.every((a) => a.action === "skip"));

      // Profile check passes
      const profOut = runAhar(["profile", "check"], tmp);
      assert.ok(profOut.includes("Profile [OK]"));

      // Log + Status + Doctor
      const logOut = runAhar(
        [
          "log",
          "--kind",
          "fix",
          "--scope",
          "workspace",
          "--agent",
          "antigravity",
          "--summary",
          "Initial setup verified",
          "--files",
          "AGENTS.md",
          "--evidence",
          "exit:0",
        ],
        tmp,
      );
      assert.ok(logOut.includes("Logged hl_"));

      const status = JSON.parse(runAhar(["status", "--json"], tmp)) as {
        profile: { ok: boolean };
        ledger: { total: number };
      };
      assert.equal(status.profile.ok, true);
      assert.equal(status.ledger.total, 1);

      const doctor = JSON.parse(runAhar(["doctor", "--json"], tmp)) as {
        ok: boolean;
      };
      assert.equal(doctor.ok, true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("installs global skills idempotently into isolated fake HOME", () => {
    const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), "ahar-home-"));
    try {
      const first = installGlobalSkills({
        agents: ["antigravity", "codex", "claude"],
        withPointer: true,
        homeDir: fakeHome,
      });
      assert.ok(first.actions.every((a) => a.action === "create"));
      assert.equal(
        fs.existsSync(
          path.join(fakeHome, ".gemini", "config", "skills", "agent-harness", "SKILL.md"),
        ),
        true,
      );

      const second = installGlobalSkills({
        agents: ["antigravity", "codex", "claude"],
        withPointer: true,
        homeDir: fakeHome,
      });
      assert.ok(second.actions.every((a) => a.action === "skip"));
    } finally {
      fs.rmSync(fakeHome, { recursive: true, force: true });
    }
  });
});
